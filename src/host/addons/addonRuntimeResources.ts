// #797 资源清单和管理操作归一代 setup。enable 仅获得与本代绑定的按名读取和变化通知。
import { isAbsolute, join } from 'node:path'
import type {
  AddonResourceFile, AddonResourceManager, AddonResourceManifest, AddonResourceReader, AddonResourceResult,
  AddonResourceState, AddonResourceTarget, AddonResourceTask, AddonResourceVersion,
} from '../../shared/addonRuntimeResources'
import {
  RuntimeResourceService, assertResourceSegment, checkedResourceFiles, checkedResourceUrl, runtimeTargetMatches,
  type RuntimeResourcePort, type RuntimeResourceTask,
} from '../runtimeResourceService'
import { MAX_RESOURCE_ZIP_BYTES, packResourceZip, unpackResourceZip } from '../runtimeResourceZip'

export interface ResourcePreferences {
  root?: string
  selected?: Record<string, string>
}

export interface AddonResourcePorts {
  host: string
  remote: boolean
  defaultRoot: string
  preferences: ResourcePreferences
  save(preferences: ResourcePreferences): PromiseLike<void>
  storage(root: string): RuntimeResourcePort
  watch(directory: string, changed: () => void, manifests: readonly AddonResourceManifest[]): {
    refresh?(): Promise<void>
    dispose(): void
  }
  chooseDirectory(): Promise<string | undefined>
  readZip(signal: AbortSignal): Promise<Uint8Array | undefined>
  writeZip(bytes: Uint8Array, signal: AbortSignal): Promise<boolean>
  confirmRemoval(target: AddonResourceTarget): Promise<boolean>
}

type Failure = Extract<AddonResourceResult<never>, { ok: false }>['reason']
type Listener = (state: AddonResourceState) => void
type Source = NonNullable<Parameters<AddonResourceManager['download']>[1]>['source']
type CustomSource = Parameters<NonNullable<AddonResourceManager['setCustomSource']>>[0]
type Version = { manifest: AddonResourceManifest; service?: RuntimeResourceService }

class ResourceError extends Error {
  constructor(readonly reason: Failure) { super(reason) }
}

function checkedManifests(input: readonly AddonResourceManifest[]): AddonResourceManifest[] {
  if (!Array.isArray(input) || !input.length) throw new Error('empty manifests')
  const seen = new Set<string>()
  const resources = new Map<string, string>()
  const snapshot: readonly AddonResourceManifest[] = structuredClone(input)
  return snapshot.map(manifest => {
    const { resource, version, files, sources = [] } = manifest
    assertResourceSegment(resource)
    assertResourceSegment(version)
    const key = resource.toLowerCase()
    const id = key + '/' + version.toLowerCase()
    if ((resources.has(key) && resources.get(key) !== resource) || seen.has(id) ||
        typeof manifest.compatible !== 'boolean' || !manifest.platform || typeof manifest.platform !== 'string' ||
        !manifest.arch || typeof manifest.arch !== 'string' || !Array.isArray(sources)) {
      throw new Error('invalid resource version')
    }
    seen.add(id)
    resources.set(key, resource)
    checkedResourceFiles(files)
    const ids = new Set<string>()
    for (const source of sources) {
      if (typeof source.id !== 'string' || !source.id || ids.has(source.id)) throw new Error('invalid resource source')
      ids.add(source.id)
      for (const file of files) checkedResourceUrl(source.urls[file.name])
    }
    return manifest
  })
}

function downloadSources(manifest: AddonResourceManifest, source: Source) {
  if (source && typeof source === 'object') {
    try {
      const base = new URL(checkedResourceUrl(source.baseUrl))
      base.pathname = base.pathname.replace(/\/+$/, '') + '/'
      return [new Map(manifest.files.map(file => [file.name, new URL(file.name, base).href]))]
    } catch { throw new ResourceError('download-failed') }
  }
  return (manifest.sources ?? []).filter(item => source === undefined || source === item.id)
    .map(item => new Map(Object.entries(item.urls)))
}

export class AddonResourceSession {
  private readonly listeners = new Set<Listener>()
  private readonly sourceListeners = new Set<Listener>()
  private customSource: CustomSource
  private readonly lifetime = new AbortController()
  private readonly relative: string
  private versions: Version[] = []
  private preferences: ResourcePreferences
  private port!: RuntimeResourcePort
  private directory = ''
  private ready = Promise.resolve()
  private watcher?: ReturnType<AddonResourcePorts['watch']>
  private changing = false
  private revision = 0
  private scanId = 0
  private lastState?: AddonResourceState

  constructor(
    private readonly addonId: string,
    private readonly ports: AddonResourcePorts,
    private readonly fault: (error: unknown) => void,
  ) {
    this.relative = 'runtime-resources/' + addonId
    this.preferences = ports.preferences
  }

  /** 自定义目录也不能成为系统工具的来源。 */
  get packageRoot(): string {
    return join(this.preferences.root ?? this.ports.defaultRoot, 'runtime-resources')
  }

  readonly manager: AddonResourceManager = {
    register: manifests => this.register(manifests),
    setCustomSource: source => this.setCustomSource(source),
    check: () => this.result(() => this.scan()),
    onChanged: listener => this.subscribe(listener),
    download: (target, options) => this.change(signal => this.download(target, options?.source, options, signal), options),
    importZip: task => this.change(signal => this.importZip(task, signal), task),
    exportZip: (target, task) => this.change(signal => this.exportZip(target, task, signal), task),
    select: target => this.change(async signal => {
      const { manifest } = await this.verified(target)
      signal.throwIfAborted()
      await this.save({ ...this.preferences, selected: { ...this.preferences.selected, [manifest.resource]: manifest.version } })
    }),
    remove: target => this.remove(target),
    chooseDirectory: mode => this.change(async signal => {
      const root = mode === 'default' ? this.ports.defaultRoot : await this.ports.chooseDirectory()
      if (!root) throw new ResourceError('cancelled')
      if (!isAbsolute(root)) throw new ResourceError('io')
      signal.throwIfAborted()
      const port = this.ports.storage(root)
      await port.mkdirp(this.relative)
      signal.throwIfAborted()
      await this.save({ ...this.preferences, root: mode === 'default' ? undefined : root })
      signal.throwIfAborted()
      this.bind(root, port, this.versions.map(v => v.manifest))
    }),
    openDirectory: target => this.change(async signal => {
      const path = target ? (await this.verified(target)).service.directory : this.relative
      signal.throwIfAborted()
      await this.port.reveal(path)
    }),
  }

  /** 来源只在宿主内存中保留。登记不改清单顺序或已安装状态，不触发阅读器重绘。 */
  private async setCustomSource(source: CustomSource) {
    const next = source === undefined ? undefined : { id: source?.id, baseUrl: source?.baseUrl }
    const previous = this.customSource
    const result = await this.change(async () => {
      if (next) {
        const { id, baseUrl } = next
        if (typeof id !== 'string' || !/^[a-zA-Z0-9_][a-zA-Z0-9_.-]*$/.test(id) ||
            this.versions.some(v => v.manifest.sources?.some(s => s.id === id)) ||
            typeof baseUrl !== 'string' || !/^https:\/\/[^/\\\s]/i.test(baseUrl)) {
          throw new ResourceError('invalid-manifest')
        }
        let root: URL
        try { root = new URL(checkedResourceUrl(baseUrl)) } catch { throw new ResourceError('invalid-manifest') }
        if (root.username || root.password || root.search || root.hash) throw new ResourceError('invalid-manifest')
      }
      this.customSource = next
    })
    if (result.ok && (previous?.id !== next?.id || previous?.baseUrl !== next?.baseUrl)) {
      for (const listener of this.sourceListeners) listener(result.value)
    }
    return result
  }

  get customSourceId(): string | undefined { return this.customSource?.id }

  /** 资源未变而来源变化时也刷新标准控件；不向页面发送 URL 和文件表。 */
  onSettingsChanged(listener: Listener): { dispose(): void } {
    const subscription = this.subscribe(listener)
    this.sourceListeners.add(listener)
    return { dispose: () => { this.sourceListeners.delete(listener); subscription.dispose() } }
  }

  sources(target: AddonResourceTarget): string[] {
    const entry = this.versions.find(v => v.manifest.resource === target.resource && v.manifest.version === target.version)
    return entry?.manifest.sources?.map(source => source.id) ?? []
  }

  /** 设置页在系统确认期间关闭时，批准也不能再删除；setup 旧调用不受影响。 */
  remove(target: AddonResourceTarget, task?: AddonResourceTask) {
    return this.change(async signal => {
      const { manifest, service } = this.find(target)
      if (!await this.ports.confirmRemoval(manifest)) throw new ResourceError('cancelled')
      signal.throwIfAborted()
      if (!await service.remove(signal)) throw new ResourceError('unavailable')
      this.revision++
    }, task)
  }

  reader(active: () => boolean, cleanup: Array<() => void>): AddonResourceReader {
    return {
      check: () => this.result(() => this.scan(), active),
      onChanged: listener => {
        const handle = this.subscribe(listener, active)
        if (active()) cleanup.push(handle.dispose)
        return handle
      },
      read: (resource, name) => this.result(async () => {
        const candidates = this.versions.filter(v => v.manifest.resource === resource && v.service)
        if (!candidates.some(v => v.manifest.files.some(file => file.name === name))) throw new ResourceError('unavailable')
        const preferred = this.preferences.selected?.[resource]
        const ordered = candidates.sort((a, b) => Number(b.manifest.version === preferred) - Number(a.manifest.version === preferred))
        const revision = this.revision
        for (const { manifest, service } of ordered) {
          if (!active() || revision !== this.revision) throw new ResourceError('released')
          // 验读同一批字节，失败仅尝试下一兼容版。当前版本未声明的名称不能借用旧版。
          const files = await service!.readVerified([name]).catch(() => undefined)
          if (!files) continue
          if (revision !== this.revision) throw new ResourceError('released')
          const bytes = files.get(name)
          if (bytes) return { version: manifest.version, bytes: Uint8Array.from(bytes) }
          break
        }
        throw new ResourceError('unavailable')
      }, active),
    }
  }

  dispose(): void {
    this.lifetime.abort()
    this.watcher?.dispose()
    this.watcher = undefined
    this.listeners.clear()
    this.sourceListeners.clear()
    this.customSource = undefined
  }

  private register(input: readonly AddonResourceManifest[]): AddonResourceResult<void> {
    if (this.lifetime.signal.aborted) return { ok: false, reason: 'released' }
    if (this.versions.length) return { ok: false, reason: 'invalid-manifest' }
    try {
      assertResourceSegment(this.addonId)
      const manifests = checkedManifests(input)
      const root = this.preferences.root ?? this.ports.defaultRoot
      if (!isAbsolute(root)) return { ok: false, reason: 'io' }
      this.bind(root, this.ports.storage(root), manifests)
      void this.manager.check()
      return { ok: true, value: undefined }
    } catch {
      return { ok: false, reason: 'invalid-manifest' }
    }
  }

  private bind(root: string, port: RuntimeResourcePort, manifests: AddonResourceManifest[]): void {
    this.watcher?.dispose()
    this.watcher = undefined
    this.port = port
    this.directory = join(root, this.relative)
    this.versions = manifests.map(manifest => ({
      manifest,
      service: manifest.compatible && runtimeTargetMatches(manifest)
        ? new RuntimeResourceService(port, { ...manifest, owner: { addonId: this.addonId } }) : undefined,
    }))
    this.ready = this.startWatching()
  }

  private async startWatching(): Promise<void> {
    // 监听基目录先存在，首批复制和运行期补齐文件均能被发现。
    try { await this.port.mkdirp(this.relative) } catch { return } // 不监听不可信目录，扫描报告不可访问
    if (!this.lifetime.signal.aborted) {
      const manifests = this.versions.filter(v => v.service).map(v => v.manifest)
      this.watcher = this.ports.watch(this.directory, () => { void this.manager.check() }, manifests)
    }
  }

  private subscribe(listener: Listener, active = () => true) {
    const guarded = (state: AddonResourceState) => {
      if (!active()) return
      try { listener(structuredClone(state)) } catch (error) { this.fault(error) }
    }
    if (active() && !this.lifetime.signal.aborted) this.listeners.add(guarded)
    return { dispose: () => { this.listeners.delete(guarded) } }
  }

  private async scan(): Promise<AddonResourceState> {
    const id = ++this.scanId
    const revision = this.revision
    // 整棵目录移入时，先接续监听已落地的子目录，再验读并发布本轮状态。
    if (this.watcher?.refresh) await this.watcher.refresh()
    const selected = new Map<string, string>()
    const rows = []
    for (const { manifest, service } of this.versions) {
      if (revision !== this.revision || this.lifetime.signal.aborted) throw new ResourceError('released')
      const { resource, version } = manifest
      let status: AddonResourceVersion['status'] = 'incompatible'
      if (service) {
        try {
          status = !await this.port.stat(service.directory) ? 'missing' : await service.verify() ? 'ready' : 'invalid'
        } catch { status = 'inaccessible' }
      }
      if (status === 'ready' && (!selected.has(resource) || this.preferences.selected?.[resource] === version)) {
        selected.set(resource, version)
      }
      rows.push({ resource, version, status })
    }
    if (revision !== this.revision || this.lifetime.signal.aborted) throw new ResourceError('released')
    const state = {
      host: this.ports.host, remote: this.ports.remote, directory: this.directory,
      versions: rows.map(row => ({ ...row, selected: selected.get(row.resource) === row.version })),
    }
    if (id === this.scanId && JSON.stringify(this.lastState) !== JSON.stringify(state)) {
      this.lastState = structuredClone(state)
      for (const listener of this.listeners) listener(state)
    }
    return state
  }

  private async result<T>(work: () => Promise<T>, active = () => true): Promise<AddonResourceResult<T>> {
    const live = () => active() && !this.lifetime.signal.aborted
    try {
      if (!live()) throw new ResourceError('released')
      if (!this.versions.length) throw new ResourceError('unavailable')
      await this.ready
      if (!live()) throw new ResourceError('released')
      const value = await work()
      if (!live()) throw new ResourceError('released')
      return { ok: true, value }
    } catch (error) {
      return { ok: false, reason: !live() ? 'released' : error instanceof ResourceError ? error.reason : 'io' }
    }
  }

  private change(work: (signal: AbortSignal) => Promise<void>, task?: AddonResourceTask) {
    return this.result(async () => {
      if (this.changing) throw new ResourceError('busy')
      const operation = new AbortController()
      const cancel = () => operation.abort()
      if (task?.signal?.aborted) throw new ResourceError('cancelled')
      this.lifetime.signal.addEventListener('abort', cancel)
      task?.signal?.addEventListener('abort', cancel)
      this.changing = true
      try {
        await work(operation.signal)
        await this.ready
        return await this.scan()
      } catch (error) {
        if (operation.signal.aborted) throw new ResourceError('cancelled')
        throw error
      } finally {
        this.changing = false
        this.lifetime.signal.removeEventListener('abort', cancel)
        task?.signal?.removeEventListener('abort', cancel)
      }
    })
  }

  private async save(preferences: ResourcePreferences) {
    await this.ports.save(preferences)
    this.preferences = preferences
    this.revision++
  }

  private find(target: AddonResourceTarget) {
    const entry = this.versions.find(v => v.manifest.resource === target.resource && v.manifest.version === target.version)
    if (!entry?.service) throw new ResourceError('unavailable')
    return { service: entry.service, manifest: entry.manifest }
  }

  private async verified(target: AddonResourceTarget) {
    const found = this.find(target)
    if (!await found.service.verify()) throw new ResourceError('unavailable')
    return found
  }

  private progress({ resource, version }: AddonResourceTarget, task: AddonResourceTask | undefined, signal: AbortSignal): RuntimeResourceTask {
    return {
      signal,
      onProgress: progress => {
        if (signal.aborted) return
        try { task?.onProgress?.({ resource, version, ...progress }) } catch (error) { this.fault(error) }
      },
    }
  }

  private async download(target: AddonResourceTarget | undefined, source: Source, task: AddonResourceTask | undefined, signal: AbortSignal) {
    // 只解析显式选择的 ID；不将临时来源追加到默认候选，也不回退至其他来源。
    const resolved = this.customSource && source === this.customSource.id ? this.customSource : source
    // 旧设置页可能在来源被清除后才发出请求。即便本机已装好，也不能把失效的 ID 当作成功。
    if (typeof resolved === 'string' && !this.versions.some(v => v.manifest.sources?.some(s => s.id === resolved))) {
      throw new ResourceError('download-failed')
    }
    const seen = new Set<string>()
    for (const { manifest, service } of target ? [this.find(target)] : this.versions) {
      if (!service || seen.has(manifest.resource)) continue
      seen.add(manifest.resource)
      signal.throwIfAborted()
      if (await service.verify()) continue
      let installed = false
      for (const urls of downloadSources(manifest, resolved)) {
        try {
          await service.download({ kind: 'files', urls }, this.progress(manifest, task, signal))
          this.revision++
          installed = true
          break
        } catch { signal.throwIfAborted() }
      }
      if (!installed) throw new ResourceError('download-failed')
    }
    if (!seen.size) throw new ResourceError('unavailable')
  }

  private async exportZip(target: AddonResourceTarget | undefined, task: AddonResourceTask | undefined, signal: AbortSignal) {
    const entries = new Map<string, Uint8Array>()
    let size = 0
    for (const { manifest, service } of target ? [this.find(target)] : this.versions) {
      signal.throwIfAborted()
      if (!service) continue
      const files = await service.readVerified().catch(() => undefined)
      if (!files) continue
      let completed = 0
      const progress = this.progress(manifest, task, signal)
      for (const [name, bytes] of files) {
        size += bytes.length
        if (size > MAX_RESOURCE_ZIP_BYTES) throw new ResourceError('invalid-package')
        entries.set(service.directory + '/' + name, bytes)
        progress.onProgress?.({ completed: ++completed, total: files.size })
      }
    }
    if (!entries.size) throw new ResourceError('unavailable')
    signal.throwIfAborted()
    if (!await this.ports.writeZip(packResourceZip(entries), signal)) throw new ResourceError('cancelled')
  }

  private async importZip(task: AddonResourceTask | undefined, signal: AbortSignal) {
    const bytes = await this.ports.readZip(signal)
    if (!bytes) throw new ResourceError('cancelled')
    signal.throwIfAborted()
    const plans = []
    try {
      const allowed = new Map<string, AddonResourceFile>()
      for (const { manifest, service } of this.versions) {
        if (!service) continue
        for (const file of manifest.files) allowed.set(service.directory + '/' + file.name, file)
      }
      const entries = unpackResourceZip(bytes, allowed)
      for (const { manifest, service } of this.versions) {
        if (!service) continue
        const files = new Map<string, Uint8Array>()
        for (const { name } of manifest.files) {
          const data = entries.get(service.directory + '/' + name)
          if (data) files.set(name, data)
        }
        if (!files.size) continue
        if (files.size !== manifest.files.length) throw new ResourceError('invalid-package')
        plans.push({ manifest, service, files })
      }
    } catch { throw new ResourceError('invalid-package') }
    // 所有包在写入前完成准入；取消只会留下已完整提交的版本。
    for (const { manifest, service, files } of plans) {
      await service.install(files, this.progress(manifest, task, signal))
      this.revision++
    }
  }
}
