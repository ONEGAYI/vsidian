// 宿主运行资源（#791）：只有受信清单决定写哪些文件、写到哪里。
// 来源只提供字节；解包适配器不能向安装器传入新的校验依据或落盘路径。
import { createHash, randomUUID } from 'node:crypto'

export interface RuntimeResourceFile {
  readonly name: string
  readonly size: number
  readonly sha256: string
}

export interface RuntimeResourceManifest {
  /** 由宿主绑定，不能取自下载物或页面消息。内置资源保留原 globalStorage 路径。 */
  readonly owner: 'builtin' | { readonly addonId: string }
  readonly resource: string
  readonly version: string
  readonly platform: NodeJS.Platform | 'any'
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
  read(path: string): Promise<Uint8Array>
  write(path: string, bytes: Uint8Array): PromiseLike<void>
  mkdirp(path: string): PromiseLike<void>
  rmdir(path: string): PromiseLike<void>
  rename(from: string, to: string): PromiseLike<void>
  reveal(path: string): PromiseLike<void>
}

export function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex')
}

function verifyFile(file: RuntimeResourceFile, bytes: Uint8Array): void {
  if (bytes.length !== file.size) {
    throw new Error(`${file.name}: size ${bytes.length} != manifest ${file.size}`)
  }
  if (sha256Hex(bytes) !== file.sha256) throw new Error(`${file.name}: sha256 mismatch`)
}

function assertSegment(value: string): void {
  if (!/^[a-zA-Z0-9_@-][a-zA-Z0-9_@.+-]*$/.test(value) || value.endsWith('.') ||
      /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(value)) {
    throw new Error('invalid resource path')
  }
}

function checkedUrl(value: string | undefined): string {
  if (!value || new URL(value).protocol !== 'https:') throw new Error('invalid HTTPS resource source')
  return value
}

/** 不相信 Content-Length（可能缺失、压缩或与响应不一致），按实际输出限流。 */
export async function fetchResourceBytes(url: string, limit: number, signal?: AbortSignal): Promise<Uint8Array> {
  const response = await fetch(checkedUrl(url), { signal })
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

/** 每个实例只负责一个使用方的一份锁版清单；来源、进度与取消属于单次操作。 */
export class RuntimeResourceService {
  readonly directory: string
  private readonly base: string
  private readonly files: readonly RuntimeResourceFile[]
  private readonly version: string

  constructor(private readonly port: RuntimeResourcePort, manifest: RuntimeResourceManifest) {
    const { owner, resource, version, platform, arch } = manifest
    if ((platform !== 'any' && platform !== process.platform) || (arch !== 'any' && arch !== process.arch)) {
      throw new Error('incompatible resource target')
    }
    if (owner !== 'builtin') assertSegment(owner.addonId)
    assertSegment(resource)
    assertSegment(version)
    this.base = owner === 'builtin' ? resource : `runtime-resources/${owner.addonId}/${resource}`
    this.directory = `${this.base}/${version}`
    this.version = version
    // 快照隔离异步下载期间的变动；大小写冲突即使在 Linux 上也拒绝。
    const names = new Set<string>()
    if (!manifest.files.length) throw new Error('empty resource manifest')
    this.files = manifest.files.map(({ name, size, sha256 }) => {
      name.split('/').forEach(assertSegment)
      if (names.has(name.toLowerCase()) || !Number.isSafeInteger(size) || size < 0 || !/^[a-f0-9]{64}$/.test(sha256)) {
        throw new Error('invalid resource manifest')
      }
      names.add(name.toLowerCase())
      return { name, size, sha256 }
    })
  }

  async verify(): Promise<boolean> {
    try {
      for (const file of this.files) {
        verifyFile(file, await this.port.read(`${this.directory}/${file.name}`))
      }
      return true
    } catch {
      return false
    }
  }

  async openDirectory(): Promise<boolean> {
    if (!await this.verify()) return false
    await this.port.reveal(this.directory)
    return true
  }

  async download(source: RuntimeResourceSource, task: RuntimeResourceTask = {}): Promise<string> {
    task.signal?.throwIfAborted()
    if (source.kind === 'archive') {
      const bytes = await this.port.fetchBytes(checkedUrl(source.url), source.maxBytes, task.signal)
      task.signal?.throwIfAborted()
      return this.install(source.extract(bytes), task)
    }
    const urls = this.files.map(file => checkedUrl(source.urls.get(file.name)))
    return this.stage((file, index) => this.port.fetchBytes(urls[index], file.size, task.signal), task)
  }

  /** 目录、归档等已收集的文件也必须经过相同的安装与校验路径。 */
  async install(files: ReadonlyMap<string, Uint8Array>, task: RuntimeResourceTask = {}): Promise<string> {
    if (files.size !== this.files.length || this.files.some(file => !files.has(file.name))) {
      throw new Error('resource files do not match manifest')
    }
    return this.stage(async file => files.get(file.name)!, task)
  }

  private async stage(
    read: (file: RuntimeResourceFile, index: number) => Promise<Uint8Array>,
    { signal, onProgress }: RuntimeResourceTask,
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
        verifyFile(file, bytes)
        const path = `${stage}/${file.name}`
        if (file.name.includes('/')) await this.port.mkdirp(path.slice(0, path.lastIndexOf('/')))
        await this.port.write(path, bytes)
        signal?.throwIfAborted()
        verifyFile(file, await this.port.read(path))
        onProgress?.({ completed: index + 1, total: this.files.length })
      }
      signal?.throwIfAborted()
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
    if (exists) await this.port.rename(this.directory, backup)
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
