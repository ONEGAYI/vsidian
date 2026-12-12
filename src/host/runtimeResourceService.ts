// 宿主运行资源（#791）：只有受信清单决定写哪些文件、写到哪里。
// 来源只提供字节；解包适配器不能向安装器传入新的校验依据或落盘路径。
import { createHash, randomUUID } from 'node:crypto'
import type { AddonResourceFile } from '../shared/addonRuntimeResources'

export type RuntimeResourceFile = AddonResourceFile

export interface RuntimeResourceManifest {
  /** 由宿主绑定，不能取自下载物或页面消息。内置资源保留原 globalStorage 路径。 */
  readonly owner: 'builtin' | { readonly addonId: string }
  readonly resource: string
  readonly version: string
  readonly platform: string
  readonly arch: string
  readonly files: readonly RuntimeResourceFile[]
}

export type RuntimeResourceSource =
  | { kind: 'files'; urls: ReadonlyMap<string, string> }
  | {
      kind: 'archive'
      url: string
      maxBytes: number
      /** 只提取清单声明的产物；不向文件系统解包。 */
      extract(bytes: Uint8Array): ReadonlyMap<string, Uint8Array>
    }

export interface RuntimeResourceTask {
  signal?: AbortSignal
  /** 已写入暂存区并通过校验的文件数。 */
  onProgress?(progress: { completed: number; total: number }): void
}

/** 路径相对执行宿主的资源根。rename 不得覆盖已有目标。 */
export interface RuntimeResourcePort {
  fetchBytes(url: string, limit: number, signal?: AbortSignal): Promise<Uint8Array>
  stat(path: string): Promise<boolean>
  read(path: string, expectedSize?: number): Promise<Uint8Array>
  /** 从目录自动发现资源时，还需排除清单外文件和链接。 */
  inspect?(directory: string, files: readonly RuntimeResourceFile[], mode?: 'repair'): Promise<void>
  write(path: string, bytes: Uint8Array): PromiseLike<void>
  mkdirp(path: string): PromiseLike<void>
  rmdir(path: string): PromiseLike<void>
  rename(from: string, to: string): PromiseLike<void>
  reveal(path: string): PromiseLike<void>
}

export function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex')
}

export function verifyResourceFile(file: RuntimeResourceFile, bytes: Uint8Array): void {
  if (bytes.length !== file.size) {
    throw new Error(`${file.name}: size ${bytes.length} != manifest ${file.size}`)
  }
  if (sha256Hex(bytes) !== file.sha256) throw new Error(`${file.name}: sha256 mismatch`)
}

export function assertResourceSegment(value: string): void {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9_@-][a-zA-Z0-9_@.+-]*$/.test(value) || value.endsWith('.') ||
      /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(value)) {
    throw new Error('invalid resource path')
  }
}

export function checkedResourceUrl(value: string | undefined): string {
  if (!value || new URL(value).protocol !== 'https:') throw new Error('invalid HTTPS resource source')
  return value
}

/** 不相信 Content-Length（可能缺失、压缩或与响应不一致），按实际输出限流。 */
export async function fetchResourceBytes(url: string, limit: number, signal?: AbortSignal): Promise<Uint8Array> {
  const response = await fetch(checkedResourceUrl(url), { signal })
  if (!response.ok || !response.body || (response.url && new URL(response.url).protocol !== 'https:')) {
    await response.body?.cancel()
    throw new Error(`HTTP ${response.status}`)
  }
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let length = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    length += value.length
    if (length > limit) {
      await reader.cancel()
      throw new Error(`resource size exceeds ${limit}`)
    }
    chunks.push(value)
  }
  return Buffer.concat(chunks, length)
}

export function runtimeTargetMatches({ platform, arch }: Pick<RuntimeResourceManifest, 'platform' | 'arch'>): boolean {
  return (platform === 'any' || platform === process.platform) && (arch === 'any' || arch === process.arch)
}

/** 大小写冲突和同名文件/目录即使在 Linux 上也拒绝，保证目录可搬运。 */
export function checkedResourceFiles(files: readonly RuntimeResourceFile[]): RuntimeResourceFile[] {
  const names = new Set<string>()
  const paths = new Map<string, string>()
  if (!Array.isArray(files) || !files.length) throw new Error('empty resource manifest')
  return files.map(({ name, size, sha256 }) => {
    let path = ''
    for (const segment of name.split('/')) {
      assertResourceSegment(segment)
      path = path ? path + '/' + segment : segment
      const key = path.toLowerCase()
      if (names.has(key) || (paths.has(key) && (paths.get(key) !== path || path === name))) {
        throw new Error('conflicting resource paths')
      }
      paths.set(key, path)
    }
    if (!Number.isSafeInteger(size) || size < 0 || typeof sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(sha256)) {
      throw new Error('invalid resource manifest')
    }
    names.add(name.toLowerCase())
    return { name, size, sha256 }
  })
}

/** 每个实例只负责一个使用方的一份锁版清单；来源、进度与取消属于单次操作。 */
export class RuntimeResourceService {
  readonly directory: string
  private readonly base: string
  private readonly files: readonly RuntimeResourceFile[]
  private readonly version: string

  constructor(private readonly port: RuntimeResourcePort, manifest: RuntimeResourceManifest) {
    const { owner, resource, version } = manifest
    if (!runtimeTargetMatches(manifest)) {
      throw new Error('incompatible resource target')
    }
    if (owner !== 'builtin') assertResourceSegment(owner.addonId)
    assertResourceSegment(resource)
    assertResourceSegment(version)
    this.base = owner === 'builtin' ? resource : `runtime-resources/${owner.addonId}/${resource}`
    this.directory = `${this.base}/${version}`
    this.version = version
    this.files = checkedResourceFiles(manifest.files)
  }

  async verify(): Promise<boolean> {
    try {
      await this.readVerified([])
      return true
    } catch {
      return false
    }
  }

  /** 精确读取时重新验证整份清单，只保留要求的字节，不发放路径或长期句柄。 */
  async readVerified(names?: readonly string[]): Promise<Map<string, Uint8Array>> {
    const result = new Map<string, Uint8Array>()
    await this.port.inspect?.(this.directory, this.files)
    for (const file of this.files) {
      const bytes = await this.port.read(`${this.directory}/${file.name}`, file.size)
      verifyResourceFile(file, bytes)
      if (names === undefined || names.includes(file.name)) result.set(file.name, bytes)
    }
    return result
  }

  async openDirectory(): Promise<boolean> {
    if (!await this.verify()) return false
    await this.port.reveal(this.directory)
    return true
  }

  /** 确认后重新核对整版，不能递归删除期间混入的未登记文件。 */
  async remove(signal?: AbortSignal): Promise<boolean> {
    if (!await this.verify()) return false
    signal?.throwIfAborted()
    await this.port.rmdir(this.directory)
    return true
  }

  async download(source: RuntimeResourceSource, task: RuntimeResourceTask = {}): Promise<string> {
    task.signal?.throwIfAborted()
    if (source.kind === 'archive') {
      const bytes = await this.port.fetchBytes(checkedResourceUrl(source.url), source.maxBytes, task.signal)
      task.signal?.throwIfAborted()
      return this.install(source.extract(bytes), task)
    }
    const urls = this.files.map(file => checkedResourceUrl(source.urls.get(file.name)))
    return this.installFiles((file, index) => this.port.fetchBytes(urls[index], file.size, task.signal), task)
  }

  /** 目录、归档等已收集的文件也必须经过相同的安装与校验路径。 */
  async install(files: ReadonlyMap<string, Uint8Array>, task: RuntimeResourceTask = {}): Promise<string> {
    if (files.size !== this.files.length || this.files.some(file => !files.has(file.name))) {
      throw new Error('resource files do not match manifest')
    }
    return this.installFiles(async file => files.get(file.name)!, task)
  }

  /** 本地目录和逐文件下载逐项供给字节，统一在采集前后检查取消，校验失败即停止。 */
  async installFiles(
    read: (file: RuntimeResourceFile, index: number) => Promise<Uint8Array>,
    { signal, onProgress }: RuntimeResourceTask = {},
  ): Promise<string> {
    signal?.throwIfAborted()
    // 独立目录避免多个窗口并行写到或清理对方的暂存文件。
    const stage = `${this.base}/.staging-${randomUUID()}`
    await this.port.mkdirp(stage)
    try {
      for (const [index, file] of this.files.entries()) {
        signal?.throwIfAborted()
        const bytes = await read(file, index)
        signal?.throwIfAborted()
        verifyResourceFile(file, bytes)
        const path = `${stage}/${file.name}`
        if (file.name.includes('/')) await this.port.mkdirp(path.slice(0, path.lastIndexOf('/')))
        await this.port.write(path, bytes)
        signal?.throwIfAborted()
        verifyResourceFile(file, await this.port.read(path, file.size))
        onProgress?.({ completed: index + 1, total: this.files.length })
      }
      signal?.throwIfAborted()
      await this.port.inspect?.(stage, this.files)
      await this.commit(stage, signal)
      return this.version
    } finally {
      await this.cleanup(stage)
    }
  }

  private async commit(stage: string, signal?: AbortSignal): Promise<void> {
    const exists = await this.port.stat(this.directory)
    // 同一锁版的合格副本必然与下载物相同，不搬动正在使用的目录。
    const reusable = exists && await this.verify()
    signal?.throwIfAborted()
    if (reusable) return
    const backup = `${this.base}/.previous-${randomUUID()}`
    if (exists) {
      // 可修补缺文件的半包，但清单外文件不能随旧目录被递归清理。
      await this.port.inspect?.(this.directory, this.files, 'repair')
      signal?.throwIfAborted()
      await this.port.rename(this.directory, backup)
    }
    try {
      signal?.throwIfAborted()
      // 唯一提交点。之后到达的取消不改变已提交的结果。
      await this.port.rename(stage, this.directory)
    } catch (error) {
      if (exists) await this.port.rename(backup, this.directory)
      throw error
    }
    if (exists) await this.cleanup(backup)
  }

  private async cleanup(path: string): Promise<void> {
    try {
      if (await this.port.stat(path)) await this.port.rmdir(path)
    } catch {
      // 清理失败不能掩盖安装失败或将已成功提交的版本误报成失败。
    }
  }
}
