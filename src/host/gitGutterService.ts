import { execFile } from 'node:child_process'
import { watch as watchFs, type FSWatcher } from 'node:fs'
import { readFile, realpath } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import * as vscode from 'vscode'
import { computeGitGutterDiff, type GitGutterResult } from '../shared/gitGutterDiff'

export interface GitBaseline {
  status: 'non-repo' | 'ignored' | 'untracked' | 'tracked'
  repositoryRoot: string | null
  headText: string | null
  indexText: string | null
}

export interface GitBaselineSubscription {
  readBaseline(signal: AbortSignal): Promise<GitBaseline>
  dispose(): void
}

/** 活跃文档的基线读取和失效事件共用一个租期；释放后停止监听。 */
export interface GitBaselinePort {
  subscribe(uri: vscode.Uri, onDidChange: () => void): GitBaselineSubscription
}

interface BuiltinRepository {
  rootUri: vscode.Uri
  state: { onDidChange: vscode.Event<void>; mergeChanges: readonly { uri: vscode.Uri }[] }
  show(ref: string, fsPath: string): Promise<string>
  checkIgnore?(fsPaths: string[]): Promise<Set<string>>
}

interface BuiltinGitApi {
  git?: { path: string }
  getRepository(uri: vscode.Uri): BuiltinRepository | null
  onDidOpenRepository: vscode.Event<BuiltinRepository>
  onDidCloseRepository: vscode.Event<BuiltinRepository>
}

interface BuiltinGitExtension {
  enabled: boolean
  onDidChangeEnablement?: vscode.Event<boolean>
  getAPI(version: 1): BuiltinGitApi
}

const NON_REPO: GitBaseline = { status: 'non-repo', repositoryRoot: null, headText: null, indexText: null }

function tracked(repositoryRoot: string, headText: string | null, indexText: string | null): GitBaseline {
  return { status: 'tracked', repositoryRoot, headText, indexText }
}

function untracked(repositoryRoot: string, ignored: boolean): GitBaseline {
  return { status: ignored ? 'ignored' : 'untracked', repositoryRoot, headText: null, indexText: null }
}

function repoRelativePath(root: string, fsPath: string): string | null {
  const child = relative(root, fsPath)
  return !child || isAbsolute(child) || child === '..' || child.startsWith('..' + sep)
    ? null : child.split(sep).join('/')
}

function samePath(a: string, b: string): boolean {
  return relative(a, b) === ''
}

function git(
  cwd: string, args: string[], signal: AbortSignal, expected?: number, binary = 'git',
): Promise<{ stdout: string; code: number }> {
  signal.throwIfAborted()
  return new Promise((done, reject) => {
    execFile(binary, ['--no-pager', '-c', 'core.quotepath=false', ...args], {
      cwd, signal, encoding: 'utf8', windowsHide: true,
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0' },
      timeout: 3000, maxBuffer: 8 * 1024 * 1024,
    }, (error, stdout) => {
      if (!error) done({ stdout, code: 0 })
      else if (expected !== undefined && error.code === expected) done({ stdout, code: expected })
      else reject(error)
    })
  })
}

async function checkIgnore(root: string, file: string, signal: AbortSignal, binary?: string): Promise<boolean> {
  const { code } = await git(root, ['check-ignore', '--', file], signal, 1, binary)
  return code === 0
}

async function showBuiltin(repo: BuiltinRepository, ref: string, fsPath: string): Promise<string | null> {
  try {
    return await repo.show(ref, fsPath)
  } catch (error) {
    const code = (error as { gitErrorCode?: string } | null)?.gitErrorCode
    if (code === 'UnknownPath' || code === 'BranchNotYetBorn') return null
    throw error
  }
}

interface GitDirs {
  gitDir: string
  commonDir: string
}

/** 监听 Git 元数据的目录而不是文件 inode，避免 Index/引用原子替换后丢监听。 */
class CliRepositoryWatch {
  private readonly watches = new Map<string, { watcher: FSWatcher; files: Set<string> }>()
  private disposed = false

  constructor(private readonly onDidChange: () => void) {}

  async bind({ gitDir, commonDir }: GitDirs, signal: AbortSignal): Promise<void> {
    const head = await readFile(join(gitDir, 'HEAD'), { encoding: 'utf8', signal })
    signal.throwIfAborted()
    if (this.disposed) return
    const targets = new Map<string, Set<string>>()
    function add(dir: string, file: string): void {
      const files = targets.get(dir)
      if (files) files.add(file)
      else targets.set(dir, new Set([file]))
    }
    add(gitDir, 'index')
    add(gitDir, 'HEAD')
    add(commonDir, 'packed-refs')

    const ref = /^ref: (refs\/[^\r\n]+)\r?\n?$/.exec(head)?.[1]
    if (ref) {
      const parts = ref.split('/')
      let dir = commonDir
      // 尚未出生的分支可能连父目录都没有；监听每层的下一段路径，
      // 第一笔提交建目录时能捕获变化，并在下一次读取时补齐监听。
      for (const part of parts) {
        if (!part || part === '.' || part === '..' || part.includes('\\')) break
        add(dir, part)
        dir = join(dir, part)
      }
    }

    for (const [dir, entry] of this.watches) {
      if (!targets.has(dir)) {
        this.watches.delete(dir)
        entry.watcher.close()
      }
    }
    for (const [dir, files] of targets) {
      const existing = this.watches.get(dir)
      if (existing) {
        existing.files = files
        continue
      }
      try {
        const watcher = watchFs(dir, { persistent: false }, (_event, name) => {
          const current = this.watches.get(dir)
          if (current?.watcher === watcher && (name === null || current.files.has(basename(name)))) this.onDidChange()
        })
        const forget = () => {
          if (this.watches.get(dir)?.watcher === watcher) this.watches.delete(dir)
        }
        watcher.on('close', forget)
        watcher.on('error', () => { forget(); watcher.close() })
        this.watches.set(dir, { watcher, files })
      } catch {
        // 目录可能尚不存在或不支持原生 watcher；保存、显式刷新仍可读取。
      }
    }
  }

  clear(): void {
    for (const { watcher } of this.watches.values()) watcher.close()
    this.watches.clear()
  }

  dispose(): void {
    this.disposed = true
    this.clear()
  }
}

class DefaultGitBaselineSubscription implements GitBaselineSubscription {
  private readonly lifetime: vscode.Disposable[]
  private readonly cliWatch: CliRepositoryWatch
  private readonly apiListeners: vscode.Disposable[] = []
  private enablementListener?: vscode.Disposable
  private repositoryListener?: { root: string; listener: vscode.Disposable }
  private gitExtension?: BuiltinGitExtension
  private api?: BuiltinGitApi
  private cliDirs?: { root: string; dirs: GitDirs }
  private disposed = false

  constructor(private readonly uri: vscode.Uri, private readonly onDidChange: () => void) {
    this.cliWatch = new CliRepositoryWatch(onDidChange)
    this.lifetime = [
      vscode.extensions.onDidChange(onDidChange),
      vscode.workspace.onDidSaveTextDocument((document) => {
        if (document.uri.toString() === uri.toString()) onDidChange()
      }),
    ]
  }

  private clearRepository(): void {
    this.repositoryListener?.listener.dispose()
    this.repositoryListener = undefined
  }

  private clearApi(): void {
    this.clearRepository()
    for (const listener of this.apiListeners.splice(0)) listener.dispose()
    this.api = undefined
  }

  private getBuiltinRepository(): BuiltinRepository | null {
    const extension = vscode.extensions.getExtension<BuiltinGitExtension>('vscode.git')
    const exports = extension?.isActive ? extension.exports : undefined
    if (exports !== this.gitExtension) {
      this.clearApi()
      this.enablementListener?.dispose()
      this.gitExtension = exports
      this.enablementListener = exports?.onDidChangeEnablement?.(() => {
        this.clearApi()
        this.onDidChange()
      })
    }
    if (!exports?.enabled) return null
    if (!this.api) {
      this.api = exports.getAPI(1)
      this.apiListeners.push(
        this.api.onDidOpenRepository((repo) => {
          if (repoRelativePath(repo.rootUri.fsPath, this.uri.fsPath)) this.onDidChange()
        }),
        this.api.onDidCloseRepository((repo) => {
          if (this.repositoryListener && samePath(this.repositoryListener.root, repo.rootUri.fsPath)) {
            this.clearRepository()
            this.onDidChange()
          }
        }),
      )
    }

    const repository = this.api.getRepository(this.uri)
    if (!repository) {
      this.clearRepository()
      return null
    }
    const root = repository.rootUri.fsPath
    // API 每次可返回新的包装对象；同仓库按根路径复用事件订阅。
    if (!this.repositoryListener || !samePath(root, this.repositoryListener.root)) {
      this.clearRepository()
      this.repositoryListener = { root, listener: repository.state.onDidChange(this.onDidChange) }
    }
    return repository
  }

  async readBaseline(signal: AbortSignal): Promise<GitBaseline> {
    signal.throwIfAborted()
    if (this.disposed) return NON_REPO
    try {
      const repository = this.getBuiltinRepository()
      if (repository) {
        const result = await this.readBuiltin(repository, signal)
        if (this.disposed) return NON_REPO
        this.cliWatch.clear()
        this.cliDirs = undefined
        return result
      }
    } catch {
      signal.throwIfAborted()
      if (this.disposed) return NON_REPO
      // 内置扩展暂不可用，或对该对象读取失败，仍走同一宿主的 CLI。
    }
    return this.readCli(signal)
  }

  private async readBuiltin(repo: BuiltinRepository, signal: AbortSignal): Promise<GitBaseline> {
    const { fsPath } = this.uri
    const root = repo.rootUri.fsPath
    if (repo.state.mergeChanges.some((change) => samePath(change.uri.fsPath, fsPath))) return tracked(root, null, null)
    const [headText, indexText] = await Promise.all([
      showBuiltin(repo, 'HEAD', fsPath),
      showBuiltin(repo, '', fsPath), // v1 API 中空 ref 是 Index 的 :path。
    ])
    signal.throwIfAborted()
    if (headText !== null || indexText !== null) return tracked(root, headText, indexText)

    // 最低宿主的 v1 声明尚未公开 checkIgnore。借同一 Git 安装补查，避免把
    // 未跟踪与忽略混为一谈；较新的宿主仍完全使用内置 API。
    const path = repoRelativePath(root, fsPath)
    const ignored = repo.checkIgnore ? (await repo.checkIgnore([fsPath])).has(fsPath)
      : path !== null && await checkIgnore(root, path, signal, this.api?.git?.path)
    signal.throwIfAborted()
    return untracked(root, ignored)
  }

  private async readCli(signal: AbortSignal): Promise<GitBaseline> {
    const parent = dirname(this.uri.fsPath)
    let top: string
    try {
      const { stdout, code } = await git(parent, ['rev-parse', '--show-toplevel'], signal, 128)
      top = code === 0 ? stdout.replace(/\r?\n$/, '') : ''
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      top = ''
    }
    signal.throwIfAborted()
    if (this.disposed) return NON_REPO
    if (!top) {
      this.cliWatch.clear()
      this.cliDirs = undefined
      return NON_REPO
    }

    const root = resolve(parent, top)
    const path = repoRelativePath(root, this.uri.fsPath)
      ?? repoRelativePath(root, join(await realpath(parent), basename(this.uri.fsPath)))
    if (path === null) return NON_REPO

    if (!this.cliDirs || !samePath(this.cliDirs.root, root)) {
      const { stdout } = await git(root, ['rev-parse', '--git-dir', '--git-common-dir'], signal)
      const [gitDir, commonDir] = stdout.split(/\r?\n/)
      signal.throwIfAborted()
      if (this.disposed) return NON_REPO
      this.cliDirs = { root, dirs: { gitDir: resolve(root, gitDir), commonDir: resolve(root, commonDir) } }
    }
    await this.cliWatch.bind(this.cliDirs.dirs, signal)
    if (this.disposed) return NON_REPO

    const [entries, tree] = await Promise.all([
      git(root, ['--literal-pathspecs', 'ls-files', '--stage', '-z', '--', path], signal),
      git(root, ['--literal-pathspecs', 'ls-tree', '-z', 'HEAD', '--', path], signal, 128),
    ])
    if (tree.code === 128) {
      // Unborn HEAD 没有树；有 HEAD 时读取错误不能伪装成新建文件。
      const head = await git(root, ['rev-parse', '--verify', '--quiet', 'HEAD'], signal, 1)
      if (head.code === 0) throw new Error('Unable to read the HEAD tree')
    }
    const indexEntries = entries.stdout.split('\0')
    const inIndex = indexEntries.some((entry) => /^[0-7]+ [0-9a-f]+ 0\t/.test(entry))
    if (entries.stdout && !inIndex) return tracked(root, null, null) // 冲突时没有 stage 0。
    const inHead = /^[0-7]+ blob [0-9a-f]+\t/.test(tree.stdout)
    if (!inHead && !inIndex) return untracked(root, await checkIgnore(root, path, signal))
    const [headText, indexText] = await Promise.all([
      inHead ? git(root, ['show', 'HEAD:' + path], signal).then(({ stdout }) => stdout) : null,
      inIndex ? git(root, ['show', ':' + path], signal).then(({ stdout }) => stdout) : null,
    ])
    return tracked(root, headText, indexText)
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.clearApi()
    this.enablementListener?.dispose()
    this.cliWatch.dispose()
    for (const listener of this.lifetime) listener.dispose()
  }
}

/** 工厂本身不解析扩展、不启动 Git，也不注册任何监听。 */
export function createGitBaselinePort(): GitBaselinePort {
  return {
    subscribe(uri, onDidChange) {
      return (uri.scheme === 'file' || uri.scheme === 'vscode-remote') && isAbsolute(uri.fsPath)
        ? new DefaultGitBaselineSubscription(uri, onDidChange)
        : { readBaseline: async () => NON_REPO, dispose: () => {} }
    },
  }
}

export interface GitGutterDocument {
  uri: vscode.Uri
  text: string
  version: number
}

export interface GitGutterUpdate {
  documentVersion: number
  generation: number
  result: GitGutterResult
}

type PushUpdate = (update: GitGutterUpdate) => void

interface WatchedDocument extends GitGutterDocument {
  sessions: Map<string, PushUpdate>
  subscription?: GitBaselineSubscription
  pending?: { generation: number; controller: AbortController }
  refreshTimer?: ReturnType<typeof setTimeout>
  editTimer?: ReturnType<typeof setTimeout>
  baseline?: GitBaseline
  lastUpdate?: GitGutterUpdate
}

export class GitGutterService {
  private readonly documents = new Map<string, WatchedDocument>()
  private readonly debounceMs: number
  private enabled: boolean
  private disposed = false
  private generation = 0

  constructor(
    private readonly port: GitBaselinePort = createGitBaselinePort(),
    options: { enabled?: boolean; debounceMs?: number } = {},
  ) {
    this.enabled = options.enabled ?? false
    this.debounceMs = options.debounceMs ?? 200
  }

  /** 多个 Live 会话可观察同一 URI；每个 URI 只维护一份基线与监听。 */
  watch(document: GitGutterDocument, sessionId: string, push: PushUpdate): void {
    if (this.disposed) return
    const key = document.uri.toString()
    let watched = this.documents.get(key)
    if (!watched) {
      watched = { ...document, sessions: new Map() }
      this.documents.set(key, watched)
    }
    watched.sessions.set(sessionId, push)
    this.updateDocumentContent(document.uri, document.text, document.version)
    if (this.enabled && !watched.subscription) this.start(watched)
    else if (watched.lastUpdate?.documentVersion === watched.version && !watched.pending && !watched.refreshTimer) {
      push(watched.lastUpdate)
    }
  }

  unwatch(uri: vscode.Uri, sessionId: string): void {
    const key = uri.toString()
    const document = this.documents.get(key)
    if (!document || !document.sessions.delete(sessionId) || document.sessions.size) return
    this.documents.delete(key)
    this.stop(document)
  }

  updateDocumentContent(uri: vscode.Uri, text: string, version: number): void {
    const document = this.documents.get(uri.toString())
    if (!document || version <= document.version) return
    document.text = text
    document.version = version
    if (!document.subscription) return
    clearTimeout(document.editTimer)
    document.editTimer = setTimeout(() => {
      document.editTimer = undefined
      this.publish(document)
    }, this.debounceMs)
  }

  setEnabled(enabled: boolean): void {
    if (this.disposed || this.enabled === enabled) return
    this.enabled = enabled
    for (const document of this.documents.values()) {
      if (enabled) this.start(document)
      else this.stop(document)
    }
  }

  /** 显式失效：生产端口已自动处理对应文档保存与仓库状态变化。 */
  async refreshBaseline(uri: vscode.Uri): Promise<void> {
    const document = this.documents.get(uri.toString())
    if (document) await this.read(document)
  }

  dispose(): void {
    if (this.disposed) return
    this.setEnabled(false)
    this.disposed = true
    this.documents.clear()
  }

  private start(document: WatchedDocument): void {
    const subscription = this.port.subscribe(document.uri, () => {
      if (!document.subscription || document.subscription !== subscription) return
      document.pending?.controller.abort()
      clearTimeout(document.refreshTimer)
      document.refreshTimer = setTimeout(() => { void this.read(document) }, this.debounceMs)
    })
    document.subscription = subscription
    void this.read(document)
  }

  private stop(document: WatchedDocument): void {
    const subscription = document.subscription
    document.subscription = undefined
    document.pending?.controller.abort()
    document.pending = undefined
    clearTimeout(document.editTimer)
    clearTimeout(document.refreshTimer)
    document.editTimer = undefined
    document.refreshTimer = undefined
    document.baseline = undefined
    document.lastUpdate = undefined
    subscription?.dispose()
  }

  private async read(document: WatchedDocument): Promise<void> {
    const subscription = document.subscription
    if (!subscription) return
    clearTimeout(document.refreshTimer)
    document.refreshTimer = undefined
    document.pending?.controller.abort()
    const generation = ++this.generation
    const controller = new AbortController()
    document.pending = { controller, generation }

    let baseline: GitBaseline
    try {
      baseline = await subscription.readBaseline(controller.signal)
    } catch {
      baseline = NON_REPO
    }
    if (document.pending?.generation !== generation || controller.signal.aborted) return
    document.pending = undefined
    document.baseline = baseline
    this.publish(document)
  }

  private publish(document: WatchedDocument): void {
    const { baseline } = document
    if (!baseline || document.pending || document.editTimer || document.refreshTimer) return
    const update: GitGutterUpdate = {
      documentVersion: document.version,
      generation: ++this.generation,
      result: baseline.status === 'tracked'
        ? computeGitGutterDiff(baseline.headText, baseline.indexText, document.text)
        : [],
    }
    document.lastUpdate = update
    for (const [session, push] of [...document.sessions]) {
      if (document.lastUpdate !== update) break
      if (document.sessions.get(session) === push) push(update)
    }
  }
}
