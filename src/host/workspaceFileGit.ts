import * as vscode from 'vscode'
import { execFile } from 'node:child_process'
import { dirname, join } from 'node:path'
import { t } from '../shared/i18n'
import { readStagedTypeChanges } from './gitHistory'
import type { WorkspaceFilesSnapshot, WorkspaceGitState } from '../shared/protocol'

// vscode.git API v1，取两个宿主版本共用的子集。文件树只读快照，写操作仅由源代码管理页发起。
export interface Change { uri: vscode.Uri; originalUri?: vscode.Uri; renameUri?: vscode.Uri; status: number }
export interface GitRef { name?: string; commit?: string; type: number; remote?: string }
export interface Repository {
  rootUri: vscode.Uri
  inputBox: { value: string }
  state: {
    HEAD?: GitRef & { upstream?: { name: string; remote: string }; ahead?: number; behind?: number }
    remotes: { name: string; fetchUrl?: string }[]
    rebaseCommit?: unknown
    onDidChange: vscode.Event<void>
    indexChanges: readonly Change[]
    workingTreeChanges: readonly Change[]
    untrackedChanges?: readonly Change[]
    mergeChanges: readonly Change[]
  }
  checkIgnore?(paths: string[]): Promise<Set<string>>
  status(): Promise<void>
  add(paths: string[]): Promise<void>
  revert(paths: string[]): Promise<void>
  clean(paths: string[]): Promise<void>
  commit(message: string, options: { all?: boolean | 'tracked'; amend?: boolean; signoff?: boolean; signCommit?: boolean; postCommitCommand: null }): Promise<void>
  createBranch(name: string, checkout: boolean): Promise<void>
  checkout(name: string): Promise<void>
  getRefs(query: { pattern?: string }): Promise<GitRef[]>
  fetch(): Promise<void>
  pull(): Promise<void>
  push(remote?: string, branch?: string, upstream?: boolean): Promise<void>
}
export interface GitApi {
  git?: { path: string }
  state?: 'uninitialized' | 'initialized'
  onDidChangeState?: vscode.Event<string>
  toGitUri(uri: vscode.Uri, ref: string): vscode.Uri
  init(root: vscode.Uri): Promise<Repository | null>
  repositories: readonly Repository[]
  onDidOpenRepository: vscode.Event<Repository>
  onDidCloseRepository: vscode.Event<Repository>
  getRepository(uri: vscode.Uri): Repository | null
}
interface GitExtension {
  enabled: boolean
  onDidChangeEnablement?: vscode.Event<boolean>
  getAPI(version: 1): GitApi
}

// Status 数值按 v1 的声明顺序；冲突由 mergeChanges 单独处理。
const states: readonly WorkspaceGitState[] = [
  'stagedModified', 'added', 'stagedDeleted', 'renamed', 'renamed',
  'modified', 'deleted', 'untracked', 'ignored', 'added', 'renamed',
  'modified', // TYPE_CHANGED (11)：工作树条目类型改变也用 M，冲突仍由 mergeChanges 覆盖。
]
// 与 vscode.git 的 resourceDecoration.propagate 一致，删除和忽略只装饰条目本身。
const folderPriority: Record<WorkspaceGitState, number> = {
  ignored: 0, deleted: 0, stagedDeleted: 0,
  untracked: 1, added: 2, renamed: 3, stagedModified: 4, modified: 5, conflict: 6,
}
const key = (path: string) => process.platform === 'win32' || process.platform === 'darwin' ? path.toLowerCase() : path

// 仅在受信任的 file 仓库复用内置扩展选定的 Git。旧 API 的两处缺口都按仓库
// 批查，用 NUL 分隔保留空格、中文与换行；不为单个文件启动进程。
function gitPaths(binary: string, cwd: string, query: { ignore: string[] } | { untracked: AbortSignal; path?: string }): Promise<Set<string>> {
  return new Promise((resolve, reject) => {
    const args = 'ignore' in query ? ['check-ignore', '-z', '--stdin'] :
      ['--literal-pathspecs', 'ls-files', '-z', '--others', '--exclude-standard', ...(query.path ? ['--', query.path] : [])]
    const child = execFile(binary, args, {
      signal: 'untracked' in query ? query.untracked : undefined,
      cwd, encoding: 'utf8', timeout: 3000, windowsHide: true, maxBuffer: 8 * 1024 * 1024,
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0' },
    }, (error, output) => {
      if (error && !('ignore' in query && error.code === 1)) reject(error)
      else resolve(new Set(output.split('\0').filter(Boolean)))
    })
    if ('ignore' in query) child.stdin?.on('error', reject).end(query.ignore.join('\0') + '\0')
  })
}

/** 旧版 separate 无实时 API。回收前必须有该路径仍是未跟踪项的正面证据，不能靠排除法。 */
export async function stillUntracked(api: GitApi, repo: Repository, path: string) {
  const binary = api.git?.path
  if (!binary || !vscode.workspace.isTrusted || repo.rootUri.scheme !== 'file') return false
  const paths = await gitPaths(binary, repo.rootUri.fsPath, { untracked: new AbortController().signal, path })
  return paths.has(path)
}

// Git 在拆分分组之前截断。MM、RM 各是一条，D 与同名 ?? 却是两条；
// API v1 不公开 didHitLimit，恰好达到上限也不能证明状态完整。
export function atStatusLimit(repo: Repository, separateCount = repo.state.untrackedChanges?.length ?? 0) {
  const limit = vscode.workspace.getConfiguration('git', repo.rootUri).get<number>('statusLimit', 10000)
  if (limit <= 0) return false
  const { indexChanges, workingTreeChanges, mergeChanges } = repo.state
  let count = indexChanges.length + mergeChanges.length + separateCount
  if (count + workingTreeChanges.length < limit) return false
  const path = (c: Change) => (c.renameUri ?? c.uri).toString()
  const staged = new Set(indexChanges.map(path))
  for (const change of workingTreeChanges) {
    if (change.status === 7 || change.status === 8 || !staged.has(path(change))) count++
  }
  return count >= limit
}

// 旧宿主 separate 组不在 API 中。提交前重新读取，不能复用确认弹窗之前的补查结果。
export async function legacySeparateCount(api: GitApi, repo: Repository) {
  const config = vscode.workspace.getConfiguration('git', repo.rootUri)
  if (repo.state.untrackedChanges !== undefined || config.get('untrackedChanges') !== 'separate' ||
      config.get<number>('statusLimit', 10000) <= 0) return
  if (!api.git?.path || !vscode.workspace.isTrusted || repo.rootUri.scheme !== 'file') throw new Error(t('scm.incomplete'))
  const paths = await gitPaths(api.git.path, repo.rootUri.fsPath, { untracked: new AbortController().signal })
  return paths.size
}

/** 文件栏打开期间共享一份索引。目录从变更路径向上聚合，和树是否展开无关。 */
export class WorkspaceFileGit implements vscode.Disposable {
  private readonly extensionListener: vscode.Disposable
  private enablement?: vscode.Disposable
  private apiListeners?: vscode.Disposable
  private repositoryListeners?: vscode.Disposable
  private api?: GitApi
  // API.repositories 每次访问都重建包装对象。让快照、未跟踪补查和操作校验共用订阅时的同一组。
  private subscribed: readonly Repository[] = []
  private readonly versions = new WeakMap<Repository, number>()
  version(repo: Repository) { return this.versions.get(repo) ?? 0 }
  get repositories() { return this.subscribed }
  private pending = true
  private readonly extra = new Map<Repository, Change[]>()
  private readonly totals = new Map<Repository, number | undefined>()
  private readonly verifiedTypes = new WeakSet<Repository>()
  incomplete(repo: Repository) { return !this.verifiedTypes.has(repo) || this.totals.get(repo) === undefined }
  get changeCount(): number | undefined {
    let count = 0
    for (const [repo, total] of this.totals) {
      if (total === undefined || !this.verifiedTypes.has(repo)) return undefined
      count += total
    }
    return count
  }
  get source() { return this.api }
  get loading() { return this.pending || this.api?.state === 'uninitialized' }
  separate(repo: Repository) { return repo.state.untrackedChanges ?? this.extra.get(repo) }
  private generation = 0
  private readonly changes = new Map<string, WorkspaceGitState>()
  private ignored = new Map<string, boolean>()
  private untrackedScan?: AbortController

  constructor(private readonly refresh: () => void) {
    this.extensionListener = vscode.extensions.onDidChange(() => this.connect())
    this.connect()
  }

  private connect(): void {
    const generation = ++this.generation
    this.pending = true
    this.enablement?.dispose()
    this.bind(undefined)
    const extension = vscode.extensions.getExtension<GitExtension>('vscode.git')
    if (!extension) { this.pending = false; this.refresh(); return }
    void Promise.resolve(extension.activate()).then(git => {
      if (generation !== this.generation) return
      this.pending = false
      if (!git) { this.refresh(); return }
      const update = () => this.bind(git.enabled ? git.getAPI(1) : undefined)
      this.enablement = git.onDidChangeEnablement?.(update)
      update()
    }).catch(() => {
      if (generation === this.generation) { this.pending = false; this.refresh() }
    })
  }

  private bind(api: GitApi | undefined): void {
    this.apiListeners?.dispose()
    this.api = api
    const subscribe = () => {
      this.repositoryListeners?.dispose()
      const repositories = api?.repositories ?? []
      this.subscribed = repositories
      this.repositoryListeners = vscode.Disposable.from(...repositories.map(repo => this.watchRepository(repo)))
      this.rebuild(repositories)
    }
    if (api) this.apiListeners = vscode.Disposable.from(api.onDidOpenRepository(subscribe), api.onDidCloseRepository(subscribe),
      ...(api.onDidChangeState ? [api.onDidChangeState(subscribe)] : []))
    subscribe()
  }

  private watchRepository(repo: Repository): vscode.Disposable {
    // 1.82.3 先按原始状态截断，再漏掉暂存 T；即使 API 只剩一行也不能据此确认完整。
    // 每个仓库只在自身状态更新时批查一次，页签切换、其他仓库刷新不重复查询。
    let check: AbortController | undefined
    const verifyTypes = () => {
      check?.abort()
      this.verifiedTypes.delete(repo)
      const binary = this.api?.git?.path
      if (!binary || repo.rootUri.scheme !== 'file' || !vscode.workspace.isTrusted || atStatusLimit(repo)) return
      check = new AbortController()
      const { signal } = check
      void readStagedTypeChanges(binary, repo.rootUri.fsPath, signal).then(paths => {
        if (signal.aborted) return
        if (paths.length) {
          const reported = new Set(repo.state.indexChanges.filter(c => c.status === 11).map(c => c.uri.fsPath))
          if (paths.some(path => !reported.has(path))) return
        }
        this.verifiedTypes.add(repo)
        this.refresh()
      }).catch(() => { /* 无法证明完整时保留可见分组，但不显示部分总数。 */ })
    }
    verifyTypes()
    const listener = repo.state.onDidChange(() => {
      this.versions.set(repo, this.version(repo) + 1)
      verifyTypes()
      this.rebuild(this.subscribed)
    })
    return { dispose: () => { check?.abort(); listener.dispose() } }
  }

  private rebuild(repositories: readonly Repository[]): void {
    this.untrackedScan?.abort()
    this.untrackedScan = undefined
    this.extra.clear()
    this.totals.clear()
    this.changes.clear()
    this.ignored = new Map()
    for (const repo of repositories) {
      const { indexChanges, workingTreeChanges, untrackedChanges, mergeChanges } = repo.state
      const mode = vscode.workspace.getConfiguration('git', repo.rootUri).get<string>('untrackedChanges', 'mixed')
      const files = new Set<string>()
      const record = (change: Change, status = states[change.status]) => {
        const uri = change.renameUri ?? change.uri
        if (!status || uri.scheme !== 'file' || (status === 'untracked' && mode === 'hidden')) return
        const path = key(uri.fsPath)
        if (status !== 'ignored') files.add(path)
        this.changes.set(path, status)
      }
      for (const change of indexChanges) record(change)
      for (const change of untrackedChanges ?? []) record(change)
      for (const change of workingTreeChanges) record(change)
      for (const change of mergeChanges) record(change, 'conflict')
      // 先处理同一路径的覆盖关系，否则已暂存修改、工作树删除时目录会残留修改色。
      for (const path of files) this.markParents(path)
      this.totals.set(repo, (mode === 'separate' && untrackedChanges === undefined) ||
        atStatusLimit(repo) ? undefined : files.size)
      // 1.82.3 的 separate 组既不在 workingTreeChanges 中，也未暴露给 API v1。
      // 新 API 的空数组是权威结果。不要用「不在变更列表」猜测 U。
      const binary = this.api?.git?.path
      if (mode === 'separate' && untrackedChanges === undefined && binary &&
          repo.rootUri.scheme === 'file' && vscode.workspace.isTrusted) {
        const { signal } = this.untrackedScan ??= new AbortController()
        const root = repo.rootUri.fsPath
        void gitPaths(binary, root, { untracked: signal }).then(paths => {
          if (signal.aborted) return
          const entries: Change[] = []
          for (const relative of paths) {
            const path = key(join(root, relative))
            files.add(path)
            entries.push({ uri: vscode.Uri.file(join(root, relative)), status: 7 })
            if (!this.changes.has(path) || this.changes.get(path) === 'stagedDeleted') {
              this.changes.set(path, 'untracked')
              this.markParents(path)
            }
          }
          this.extra.set(repo, entries)
          this.totals.set(repo, atStatusLimit(repo, entries.length) ? undefined : files.size)
          this.refresh()
        }).catch(() => { /* 旧查询被替换或 Git 不可用时，保留内置快照中的确定状态。 */ })
      }
    }
    if (!this.pending) this.refresh()
  }

  private markParents(path: string): void {
    const status = this.changes.get(path)
    if (!status || !folderPriority[status]) return
    while (dirname(path) !== path) {
      path = dirname(path)
      const prev = this.changes.get(path)
      if (prev && folderPriority[prev] >= folderPriority[status]) break
      this.changes.set(path, status)
    }
  }

  decorate(snapshot: WorkspaceFilesSnapshot, targets: ReadonlyMap<string, { uri: vscode.Uri }>): void {
    if (!this.api) return
    const cache = this.ignored
    const batches = new Map<string, { repo: Repository; paths: string[] }>()
    for (const row of [...snapshot.tabs, ...snapshot.entries]) {
      const uri = targets.get(row.id)?.uri
      if (uri?.scheme !== 'file') continue
      const path = key(uri.fsPath)
      const status = this.changes.get(path)
      if (status) row.git = status
      else if (cache.get(path)) row.git = 'ignored'
      else if (!cache.has(path)) {
        const repo = this.api.getRepository(uri)
        if (!repo || repo.rootUri.scheme !== 'file' || key(repo.rootUri.fsPath) === path) continue
        if (!repo.checkIgnore && (!this.api.git?.path || !vscode.workspace.isTrusted)) continue
        const root = repo.rootUri.toString()
        if (!batches.has(root)) batches.set(root, { repo, paths: [] })
        batches.get(root)!.paths.push(uri.fsPath)
        cache.set(path, false)
      }
    }
    // 未改动与忽略项都不一定在状态列表。按仓库批查可见路径，不阻塞目录首绘。
    for (const { repo, paths } of batches.values()) {
      const pending = repo.checkIgnore ? repo.checkIgnore(paths) : gitPaths(this.api.git!.path, repo.rootUri.fsPath, { ignore: paths })
      void pending.then(ignored => {
        if (this.ignored !== cache || !ignored.size) return
        for (const path of ignored) cache.set(key(path), true)
        this.refresh()
      }).catch(() => { /* 未完成的忽略查询不影响正常状态，下次仓库事件重试。 */ })
    }
  }

  dispose(): void {
    this.generation++
    this.untrackedScan?.abort()
    this.ignored = new Map()
    this.extensionListener.dispose()
    this.enablement?.dispose()
    this.apiListeners?.dispose()
    this.repositoryListeners?.dispose()
  }
}
