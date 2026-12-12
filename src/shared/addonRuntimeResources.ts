/** 宿主运行资源稳定接口（#797）。调用者身份由注册代次绑定，不走页面传参。 */
export interface AddonResourceTarget {
  readonly resource: string
  readonly version: string
}

export interface AddonResourceFile {
  readonly name: string
  readonly size: number
  readonly sha256: string
}

export interface AddonResourceManifest extends AddonResourceTarget {
  /** 由组件声明此版与自身是否兼容；平台及架构另由宿主核对，可填 any。 */
  readonly compatible: boolean
  readonly platform: string
  readonly arch: string
  readonly files: readonly AddonResourceFile[]
  /** 每个 HTTPS 来源按文件名列出 URL。未提供时只能离线安装或主动指定自定义源。 */
  readonly sources?: readonly { readonly id: string; readonly urls: Readonly<Record<string, string>> }[]
}

export interface AddonResourceVersion extends AddonResourceTarget {
  readonly status: 'ready' | 'missing' | 'invalid' | 'incompatible' | 'inaccessible'
  readonly selected: boolean
}

export interface AddonResourceState {
  /** 当前执行宿主和组件专属目录，用于显示和定位；不能代替受控读取。 */
  readonly host: string
  readonly remote: boolean
  readonly directory: string
  readonly versions: readonly AddonResourceVersion[]
}

export type AddonResourceResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly reason: 'released' | 'busy' | 'cancelled' | 'invalid-manifest' | 'unavailable'
      | 'invalid-package' | 'download-failed' | 'io' }

export interface AddonResourceTask {
  readonly signal?: AbortSignal
  /** 每个资源包单独计数。 */
  onProgress?(progress: AddonResourceTarget & { completed: number; total: number }): void
}

export interface AddonResourceObserver {
  /** 仅校验本机副本，不触发下载。 */
  check(): Promise<AddonResourceResult<AddonResourceState>>
  onChanged(listener: (state: AddonResourceState) => void): { dispose(): void }
}

export interface AddonResourceManager extends AddonResourceObserver {
  /** setup 内一次登记所有版本，每种资源按推荐顺序排列。 */
  register(manifests: readonly AddonResourceManifest[]): AddonResourceResult<void>
  /** 登记清单后，可在本代 setup 内设置或替换一个显式 HTTPS 来源；undefined 清除。
   *  来源 ID 不能与清单重名。标准控件与批量下载须显式传该 ID，自动选择不使用它。 */
  setCustomSource?(source: { readonly id: string; readonly baseUrl: string } | undefined): Promise<AddonResourceResult<AddonResourceState>>
  /** 不传目标：预下载每种资源的首个兼容版。不传来源：按声明顺序尝试。 */
  download(target?: AddonResourceTarget, options?: AddonResourceTask & {
    readonly source?: string | { readonly baseUrl: string }
  }): Promise<AddonResourceResult<AddonResourceState>>
  /** 两个 ZIP 操作都由用户在执行宿主选择文件；省略导出目标即导出本组件所有可用版本。 */
  importZip(task?: AddonResourceTask): Promise<AddonResourceResult<AddonResourceState>>
  exportZip(target?: AddonResourceTarget, task?: AddonResourceTask): Promise<AddonResourceResult<AddonResourceState>>
  select(target: AddonResourceTarget): Promise<AddonResourceResult<AddonResourceState>>
  /** 由宿主发起二次确认。 */
  remove(target: AddonResourceTarget): Promise<AddonResourceResult<AddonResourceState>>
  /** 在执行宿主选择存储根或恢复默认。不搬动原目录。 */
  chooseDirectory(mode?: 'pick' | 'default'): Promise<AddonResourceResult<AddonResourceState>>
  openDirectory(target?: AddonResourceTarget): Promise<AddonResourceResult<AddonResourceState>>
}

export interface AddonResourceReader extends AddonResourceObserver {
  /** 仅 enable 当代可用。核验整包后只交付所选版本中的指定文件。 */
  read(resource: string, name: string): Promise<AddonResourceResult<{ version: string; bytes: Uint8Array }>>
}
