// Jieba 适配层：保留旧设置与 npm 包布局。安装、存量复核、目录定位均走
// 运行资源服务；内置资源以原目录为准，接管不搬文件、不写迁移标记（#798）。
import {
  JIEBA_MANIFEST_FILES,
  JIEBA_WASM_PACKAGE,
  JIEBA_WASM_VERSION,
  planJiebaDownload,
  planJiebaLocalInstall,
  type JiebaManifestFile,
  type JiebaSourceMode,
} from '../shared/jiebaManifest'
import { extractTarEntries } from './jiebaTar'
import { t } from '../shared/i18n'
import {
  RuntimeResourceService, type RuntimeResourcePort, type RuntimeResourceTask,
} from './runtimeResourceService'

const LEGACY_STAGING_DIR = `${JIEBA_WASM_PACKAGE}/.staging`

/** #630 评审 C1：local 源单文件读取上限。锁定清单两文件合计约 4 MB，
 *  上限留两个数量级余量；超限（误指大文件/恶意构造）在读取前拒绝，
 *  防宿主进程内存被离线包输入耗尽 */
export const JIEBA_LOCAL_READ_LIMIT_BYTES = 64 * 1024 * 1024

/** 文件系统/下载端口（vscode 层用 vscode.workspace.fs + 全局 fetch 实现；
 *  relative path 相对 globalStorage 根；vscode.workspace.fs 返回
 *  Thenable，端口契约放宽为 PromiseLike（服务内 await 消费） */
export interface JiebaResourcePort extends RuntimeResourcePort {
  /** #630 local 源外部路径形态探测：file=普通文件（tarball）、
   *  directory=目录（内含清单同名文件）、null=不存在；size 供读取前
   *  上限检查（评审 C1）。非 FileNotFound 的错误（权限/卷离线等）由
   *  实现透传，detail 携带原因（评审 C3） */
  statExternal(path: string): Promise<JiebaExternalStat | null>
  /** #630 local 源外部路径文件读取（绝对路径，与 globalStorage 相对
   *  路径命名空间隔离） */
  readExternal(path: string): Promise<Uint8Array>
}

export interface JiebaExternalStat {
  kind: 'file' | 'directory'
  size: number
}

export type JiebaNotice =
  | { kind: 'downloaded'; version: string }
  | { kind: 'download-failed'; detail: string }
  | { kind: 'installed'; version: string }
  | { kind: 'install-failed'; detail: string }
  | { kind: 'deleted' }
  | { kind: 'delete-failed'; detail: string }
  | { kind: 'load-failed'; detail?: string }

export interface JiebaResourceState {
  installed: boolean
  version: string
  status: 'idle' | 'downloading'
  notice: JiebaNotice | null
}

export type JiebaSourceReader = () => { mode: JiebaSourceMode; customUrl: string; localPath: string }

export class JiebaResourceService {
  private state: JiebaResourceState = {
    installed: false,
    version: JIEBA_WASM_VERSION,
    status: 'idle',
    notice: null,
  }
  private readonly listeners = new Set<() => void>()
  private readonly resource: RuntimeResourceService
  private revision = 0
  private removing = false

  constructor(
    private readonly port: JiebaResourcePort,
    private readonly sourceOf: JiebaSourceReader,
    /** 清单注入（测试用小清单；生产缺省用锁定清单） */
    private readonly manifest: readonly JiebaManifestFile[] = JIEBA_MANIFEST_FILES,
  ) {
    this.resource = new RuntimeResourceService(port, {
      owner: 'builtin', resource: JIEBA_WASM_PACKAGE, version: JIEBA_WASM_VERSION,
      platform: 'any', arch: 'any', files: manifest,
    })
  }

  get directory(): string {
    return this.resource.directory
  }

  getState(): JiebaResourceState {
    return { ...this.state }
  }

  onStateChanged(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private changed(): void {
    for (const listener of this.listeners) listener()
  }

  /** 启动、复制监听、打开目录可能重叠。只接收最新一轮，安装完成时另行裁决。 */
  private async checkInstalled(check: () => Promise<boolean>): Promise<boolean> {
    if (this.removing || this.state.status === 'downloading') return this.state.installed
    const revision = ++this.revision
    const installed = await check()
    if (revision !== this.revision) return this.state.installed
    if (installed !== this.state.installed) {
      this.state = { ...this.state, installed, notice: null }
      this.changed()
    }
    return installed
  }

  verifyInstalled(): Promise<boolean> {
    return this.checkInstalled(() => this.resource.verify())
  }

  async openInstallDirectory(): Promise<void> {
    if (this.state.installed) await this.checkInstalled(() => this.resource.openDirectory())
  }

  /**
   * 下载/离线安装（设置页按钮驱动）：入口读一次源设置快照（评审 C2——
   * 采集中途用户切档不改变本次操作的采集源与 notice 归类）→ 收集文件
   * （网络档取 URL 集下载、local 档读本地路径）→ 通用资源服务完成安装。
   * 失败或取消均复核已有副本，取消不报错。并发下载直接忽略。
   */
  async download(task: RuntimeResourceTask = {}): Promise<void> {
    if (this.removing || this.state.status === 'downloading') return
    this.revision++
    this.state = { ...this.state, status: 'downloading', notice: null }
    this.changed()
    let local = false
    try {
      task.signal?.throwIfAborted()
      const source = this.sourceOf()
      local = source.mode === 'local'
      const version = local
        ? await this.installLocal(source.localPath, task)
        : await this.downloadRemote(source, task)
      // #239 旧固定暂存目录的孤儿文件不能混入新安装；仅成功后尽力清理。
      try {
        if (await this.port.stat(LEGACY_STAGING_DIR)) await this.port.rmdir(LEGACY_STAGING_DIR)
      } catch { /* 旧版暂存清理失败不改变本次提交结果。 */ }
      this.state = {
        ...this.state,
        installed: true,
        notice: local ? { kind: 'installed', version } : { kind: 'downloaded', version },
      }
    } catch (error) {
      this.state = {
        ...this.state,
        installed: await this.resource.verify(),
        notice: task.signal?.aborted ? null : local
          ? { kind: 'install-failed', detail: errorMessage(error) }
          : { kind: 'download-failed', detail: errorMessage(error) },
      }
    } finally {
      this.state = { ...this.state, status: 'idle' }
      this.changed()
    }
  }

  /** 外部目录只取清单名；npm 原包与 npmmirror 共用提取器。 */
  private async installLocal(localPath: string, task: RuntimeResourceTask): Promise<string> {
    const plan = planJiebaLocalInstall(localPath)
    if (!plan.ok) {
      throw new Error(`invalid local path: ${plan.reason}`)
    }
    // 尾斜杠/反斜杠先归一（目录路径常见带尾分隔符），stat 与读取共用同一路径；
    // 归一后为空或裸盘符（`/`、`C:\`）无法指向确定目录，按无效路径拒绝（评审 C4）
    const base = plan.path.replace(/[\\/]+$/, '')
    if (base === '' || /^[A-Za-z]:$/.test(base)) {
      throw new Error(`invalid local path: ${plan.path}`)
    }
    const rootStat = await this.port.statExternal(base)
    task.signal?.throwIfAborted()
    if (rootStat === null) {
      throw new Error(`local path not accessible: ${plan.path}`)
    }
    if (rootStat.kind === 'directory') {
      return this.resource.installFiles(async file => {
        const filePath = `${base}/${file.name}`
        const fileStat = await this.port.statExternal(filePath)
        task.signal?.throwIfAborted()
        if (fileStat === null || fileStat.kind !== 'file') {
          throw new Error(`local directory missing file: ${filePath}`)
        }
        assertWithinLocalLimit(file.name, fileStat.size)
        return this.port.readExternal(filePath)
      }, task)
    }
    assertWithinLocalLimit(base, rootStat.size)
    const bytes = await this.port.readExternal(base)
    task.signal?.throwIfAborted()
    return this.resource.install(this.collectFromTarball(bytes), task)
  }

  private async downloadRemote(
    source: { mode: JiebaSourceMode; customUrl: string },
    task: RuntimeResourceTask,
  ): Promise<string> {
    const plan = planJiebaDownload(source.mode, source.customUrl, this.manifest)
    if (!plan.ok) {
      throw new Error(`invalid download source: ${plan.reason}`)
    }
    if (plan.kind === 'files') {
      const urls = new Map(plan.files.map(({ file, url }) => [file.name, url]))
      return this.resource.download({ kind: 'files', urls }, task)
    }
    return this.resource.download({
      kind: 'archive', url: plan.tarballUrl, maxBytes: JIEBA_LOCAL_READ_LIMIT_BYTES,
      extract: bytes => this.collectFromTarball(bytes),
    }, task)
  }

  /** tarball 提取（npmmirror 网络档与 local tgz 档共用，
   *  两处语义要求严格同构——评审 A2；解压输出上限见 jiebaTar C1 防御） */
  private collectFromTarball(gzipped: Uint8Array): Map<string, Uint8Array> {
    const entries = extractTarEntries(gzipped)
    const files = new Map<string, Uint8Array>()
    for (const file of this.manifest) {
      const bytes = entries.get(`package/${file.npmPath}`)
      if (!bytes) {
        throw new Error(`tarball missing entry: package/${file.npmPath}`)
      }
      files.set(file.name, bytes)
    }
    return files
  }

  /** 删除已下载资源（引擎回退 builtin 由编辑器侧按 installed=false 处理） */
  async delete(): Promise<void> {
    if (this.removing || this.state.status === 'downloading') return
    this.removing = true
    this.revision++
    try {
      if (await this.port.stat(this.directory) && !await this.resource.remove()) {
        this.state = { ...this.state, installed: false }
        throw new Error(t('host.jiebaDirectoryChanged'))
      }
      this.state = { ...this.state, installed: false, notice: { kind: 'deleted' } }
    } catch (error) {
      this.state = { ...this.state, notice: { kind: 'delete-failed', detail: errorMessage(error) } }
    } finally {
      this.removing = false
    }
    this.changed()
  }

  /** 编辑器侧加载失败回报（wordSegment.loadResult）：宿主转发用户提示并
   *  记入 notice（资源在宿主侧校验通过、webview 运行时不兼容的场景） */
  reportLoadFailed(detail?: string): void {
    // notice 会随着 state 再送到所有编辑器，不能把同次失败回报再次广播。
    if (!this.state.installed || this.state.notice?.kind === 'load-failed') return
    this.state = { ...this.state, notice: { kind: 'load-failed', detail } }
    this.changed()
  }
}

function assertWithinLocalLimit(label: string, size: number): void {
  if (size > JIEBA_LOCAL_READ_LIMIT_BYTES) {
    throw new Error(`${label}: ${size} bytes exceeds local read limit ${JIEBA_LOCAL_READ_LIMIT_BYTES}`)
  }
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  return String(error)
}
