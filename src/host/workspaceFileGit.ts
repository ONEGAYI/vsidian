import * as vscode from 'vscode'
import { execFile } from 'node:child_process'
import { dirname } from 'node:path'
import type { WorkspaceFilesSnapshot, WorkspaceGitState } from '../shared/protocol'

// vscode.git API v1 (extensions/git/src/api/git.d.ts)。只读取仓库已有快照，不触发 status/diff。
interface Change { uri: vscode.Uri; renameUri?: vscode.Uri; status: number }
interface Repository {
  rootUri: vscode.Uri
  state: {
    onDidChange: vscode.Event<void>
    indexChanges: readonly Change[]
    workingTreeChanges: readonly Change[]
    untrackedChanges?: readonly Change[]
    mergeChanges: readonly Change[]
  }
  checkIgnore?(paths: string[]): Promise<Set<string>>
}
interface GitApi {
  git?: { path: string }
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
const priority: Record<WorkspaceGitState, number> = {
  ignored: 0, untracked: 1, added: 2, renamed: 3, stagedModified: 4,
  stagedDeleted: 5, modified: 6, deleted: 7, conflict: 8,
}
const key = (path: string) => process.platform === 'win32' || process.platform === 'darwin' ? path.toLowerCase() : path

// 1.82.3 的 Git API 尚未导出 checkIgnore。只在受信任的本地文件系统仓库复用
// 内置扩展已经选择的 Git；NUL 分隔的 stdin 避开参数长度、空格和换行歧义。
function checkIgnored(binary: string, cwd: string, paths: string[]): Promise<Set<string>> {
  return new Promise((resolve, reject) => {
    const child = execFile(binary, ['check-ignore', '-z', '--stdin'], {
      cwd, encoding: 'utf8', timeout: 3000, windowsHide: true, maxBuffer: 8 * 1024 * 1024,
      env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0' },
    }, (error, output) => {
      if (error && error.code !== 1) reject(error)
      else resolve(new Set(output.split('\0').filter(Boolean)))
    })
    child.stdin?.on('error', reject).end(paths.join('\0') + '\0')
  })
}

/** 文件栏打开期间共享一份索引。目录从变更路径向上聚合，和树是否展开无关。 */
export class WorkspaceFileGit implements vscode.Disposable {
  private readonly extensionListener: vscode.Disposable
  private enablement?: vscode.Disposable
  private apiListeners?: vscode.Disposable
  private repositoryListeners?: vscode.Disposable
  private api?: GitApi
  private generation = 0
  private readonly changes = new Map<string, WorkspaceGitState>()
  private ignored = new Map<string, boolean>()

  constructor(private readonly refresh: () => void) {
    this.extensionListener = vscode.extensions.onDidChange(() => this.connect())
    this.connect()
  }

  private connect(): void {
    const generation = ++this.generation
    this.enablement?.dispose()
    this.bind(undefined)
    const extension = vscode.extensions.getExtension<GitExtension>('vscode.git')
    if (!extension) return
    void Promise.resolve(extension.activate()).then(git => {
      if (generation !== this.generation || !git) return
      const update = () => this.bind(git.enabled ? git.getAPI(1) : undefined)
      this.enablement = git.onDidChangeEnablement?.(update)
      update()
    }).catch(() => { /* Git 不可用时保留普通文件树。 */ })
  }

  private bind(api: GitApi | undefined): void {
    this.apiListeners?.dispose()
    this.api = api
    const subscribe = () => {
      this.repositoryListeners?.dispose()
      const repositories = api?.repositories ?? []
      const update = () => this.rebuild(repositories)
      this.repositoryListeners = vscode.Disposable.from(...repositories.map(repo => repo.state.onDidChange(update)))
      update()
    }
    if (api) this.apiListeners = vscode.Disposable.from(api.onDidOpenRepository(subscribe), api.onDidCloseRepository(subscribe))
    subscribe()
  }

  private rebuild(repositories: readonly Repository[]): void {
    const hadChanges = this.changes.size > 0 || this.ignored.size > 0
    this.changes.clear()
    this.ignored = new Map()
    for (const repo of repositories) {
      const { indexChanges, workingTreeChanges, untrackedChanges, mergeChanges } = repo.state
      const record = (change: Change, status = states[change.status]) => {
        const uri = change.renameUri ?? change.uri
        if (!status || uri.scheme !== 'file') return
        let path = key(uri.fsPath)
        // 暂存、工作树、冲突依次覆盖同一文件；忽略项不向父目录传播。
        this.changes.set(path, status)
        if (status === 'ignored') return
        while (dirname(path) !== path) {
          path = dirname(path)
          const prev = this.changes.get(path)
          if (prev && priority[prev] >= priority[status]) break
          this.changes.set(path, status)
        }
      }
      for (const change of indexChanges) record(change)
      for (const change of untrackedChanges ?? []) record(change)
      for (const change of workingTreeChanges) record(change)
      for (const change of mergeChanges) record(change, 'conflict')
    }
    if (hadChanges || repositories.length) this.refresh()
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
      const pending = repo.checkIgnore ? repo.checkIgnore(paths) : checkIgnored(this.api.git!.path, repo.rootUri.fsPath, paths)
      void pending.then(ignored => {
        if (this.ignored !== cache || !ignored.size) return
        for (const path of ignored) cache.set(key(path), true)
        this.refresh()
      }).catch(() => { /* 未完成的忽略查询不影响正常状态，下次仓库事件重试。 */ })
    }
  }

  dispose(): void {
    this.generation++
    this.ignored = new Map()
    this.extensionListener.dispose()
    this.enablement?.dispose()
    this.apiListeners?.dispose()
    this.repositoryListeners?.dispose()
  }
}
