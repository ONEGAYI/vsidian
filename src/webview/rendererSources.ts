import type { EditorView } from '@codemirror/view'
import { extractFenceSpansFromText } from '../shared/markdownDoc'
import { fenceCopyCode, type FenceSpan } from '../shared/mermaid'
import { mapContentOffsetToDoc } from '../shared/math'
import type { AddonRendererMode, AddonRendererMountContext } from '../shared/addonRenderers'
import type { AddonRendererExecution, ExecutionCommand, ExecutionResult } from '../shared/rendererExecution'
import {
  EXECUTION_LEASE_MS, isRendererRequest, type AddonRendererDependencyChange, type AddonRendererReferences, type AddonRendererSource,
  type ReferenceAction, type ReferenceResult, type RendererBinding,
  type RendererReply, type RendererRequest, type RendererTarget,
} from '../shared/rendererReferences'

/** 在实际视图上取快照。装饰可跨视图共享，快照和挂载句柄不可共享。 */
export type RendererFrame = () => {
  target: RendererTarget
  version: number
  current(): boolean
  text(): string
  position?(): number
  /** 仅在原 Live 装饰仍在、容器由该视图暂存时有值。 */
  offscreenPosition?(): number | undefined
  view?: EditorView
  /** Live 视图已维护的增量围栏表。只用于在场的原挂点，不给取图快照续期。 */
  liveFences?: readonly FenceSpan[]
  /** 不可变的 CM 文档或一次装载的引用正文，允许同一版本共享位置索引。 */
  revision?: object
} | undefined

const liveFrames = new WeakMap<EditorView, RendererFrame>()

export function setRendererFrame(view: EditorView, frame?: RendererFrame): void {
  if (frame) liveFrames.set(view, frame)
  else liveFrames.delete(view)
}

export function liveRendererFrame(
  view: EditorView, position?: () => number, offscreenPosition?: () => number | undefined,
): RendererFrame | undefined {
  const frame = liveFrames.get(view)
  if (!frame) return
  return () => {
    const snapshot = frame()
    if (snapshot) return { ...snapshot, position, offscreenPosition }
  }
}

export interface SourceLease {
  source: AddonRendererSource
  revealLine?: AddonRendererMountContext['revealLine']
  current(): boolean
  release(): void
}

interface ActiveSource extends SourceLease {
  view?: EditorView
  addonId: string
  generation: number
  container?: HTMLElement
  token?: string
  remote?: boolean
  approved?: boolean
  watches: Map<number, DependencyListener>
  intersection?: IntersectionObserver
  visible: boolean
  listeners: Map<() => void, () => void>
  invalidate(): void
  bind(): Promise<{ token?: string; partition?: string; reason?: 'no-source' | 'expired' | 'denied' }>
  access(action: ReferenceAction, reference: string): Promise<ReferenceResult>
  executions: Map<number, (result: ExecutionResult) => void>
  resumeBinding?(): void
  bound?(reply: Extract<RendererReply, { kind: 'rendererSource.bound' }>): void
  pending: Map<number, (result: ReferenceResult) => void>
}

interface DependencyListener {
  notify(change: AddonRendererDependencyChange): void
  deferred?: AddonRendererDependencyChange['kind']
}

/** 阅读和 Live 都会在视口外预挂载。一个围栏的所有依赖共享同一可见性观察。 */
function observeMount(record: ActiveSource): void {
  if (!record.container || record.intersection || typeof IntersectionObserver !== 'function') return
  record.visible = false
  record.intersection = new IntersectionObserver((entries, observer) => {
    if (observer !== record.intersection) return
    record.visible = entries.at(-1)?.isIntersecting === true
    if (!record.visible || !record.container?.isConnected) return
    for (const watch of record.watches.values()) {
      const kind = watch.deferred
      watch.deferred = undefined
      if (kind) watch.notify({ kind, visible: true })
    }
  })
  record.intersection.observe(record.container)
}

const expired = { status: 'expired' } as const

function decode(data: string) {
  const binary = atob(data)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  return bytes
}

function encode(bytes: Uint8Array) {
  if (bytes.length > 12_000_000) throw new RangeError()
  let text = ''
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192))
  return btoa(text)
}

export class RendererSources {
  private readonly fences = new WeakMap<object, readonly FenceSpan[]>()
  private readonly page = crypto.getRandomValues(new Uint32Array(4)).join('-')
  private readonly active = new Map<string, ActiveSource>()
  private readonly monitored = new Set<ActiveSource>()
  private timer?: ReturnType<typeof setTimeout>
  private deadline = 0
  private readonly gestures = new WeakSet<Event>()
  private seq = 0
  private requestSeq = 0

  constructor(private readonly send: (request: RendererRequest) => void) {}

  /** 离线时收不到宿主失效消息。仅有远端执行的页面需要本地期限；隐藏页交给宿主
   * 的传输层探针，避免后台标签计时器节流导致误判。 */
  private readonly renew = (): void => {
    clearTimeout(this.timer)
    this.deadline = 0
    if (!this.monitored.size || document.hidden) return
    this.deadline = Date.now() + EXECUTION_LEASE_MS
    this.timer = setTimeout(() => this.expire(), EXECUTION_LEASE_MS)
  }

  private expire(): void {
    if (!this.deadline || document.hidden || Date.now() < this.deadline) return
    for (const record of [...this.monitored]) record.invalidate()
  }

  private stopMonitoring(record: ActiveSource): void {
    if (!this.monitored.delete(record) || this.monitored.size) return
    document.removeEventListener('visibilitychange', this.renew)
    this.renew()
  }

  /** 由页面在捕获阶段登记浏览器生成的事件；每次主动操作只能触发一次申请。 */
  capture(event: Event): void {
    if (event.isTrusted && (event.type === 'click' ||
        (event instanceof KeyboardEvent && !event.repeat && (event.key === 'Enter' || event.key === ' ')))) {
      this.gestures.add(event)
    }
  }

  private lookup(source: AddonRendererSource, addonId: string, generation: number, active: () => boolean) {
    const record = source && this.active.get(source.id)
    return record && record.source === source && record.addonId === addonId && record.generation === generation && active()
      ? record : undefined
  }

  private consume(record: ActiveSource, event?: Event) {
    return !!event && this.gestures.delete(event) && !!record.container?.isConnected &&
      event.composedPath().includes(record.container)
  }

  executionFor(addonId: string, generation: number, active: () => boolean): AddonRendererExecution {
    const invoke = async (source: AddonRendererSource, command: ExecutionCommand, event?: Event,
      signal?: AbortSignal): Promise<ExecutionResult> => {
      if (!source) return { status: 'no-source', diagnostics: [] }
      const record = this.lookup(source, addonId, generation, active)
      if (!record) return { status: 'expired', diagnostics: [] }
      if (command.action === 'request' && !this.consume(record, event)) return { status: 'denied', diagnostics: [] }
      if (signal?.aborted) return { status: 'cancelled', diagnostics: [] }
      const { token, reason } = await record.bind()
      if (!token || !active() || !record.current()) return { status: reason ?? 'expired', diagnostics: [] }
      if (signal?.aborted) return { status: 'cancelled', diagnostics: [] }
      const reqId = ++this.requestSeq
      const auth = { reqId, token, id: source.id, addonId, generation }
      const message = { kind: 'rendererSource.execute', ...auth, command } as const
      if (!isRendererRequest(message)) return { status: 'denied', diagnostics: [] }
      const cancel = () => this.send({ kind: 'rendererSource.cancel', ...auth })
      const result = await new Promise<ExecutionResult>(resolve => {
        signal?.addEventListener('abort', cancel, { once: true })
        record.executions.set(reqId, resolve)
        if (record.remote && !this.monitored.has(record)) {
          this.monitored.add(record)
          if (this.monitored.size === 1) {
            document.addEventListener('visibilitychange', this.renew)
            this.renew()
          }
        }
        this.send(message)
      })
      signal?.removeEventListener('abort', cancel)
      if (signal?.aborted) return { status: 'cancelled', diagnostics: [] }
      return active() && record.current() ? result : { status: 'expired', diagnostics: [] }
    }
    return {
      query: async (source, tools) => {
        const result = await invoke(source, { action: 'query', tools })
        if (result.status === 'allowed') return { status: 'allowed', ...(result.engineKey && { engineKey: result.engineKey }) }
        if (result.status === 'ok') return { status: 'denied' }
        return { status: result.status, ...(result.tool ? { tool: result.tool } : {}) }
      },
      run: async (source, job, options) => {
        try {
          const inputs = job.inputs.map(input => 'bytes' in input ? { name: input.name, data: encode(input.bytes) } : input)
          const result = await invoke(source, { action: options?.event ? 'request' : 'run', job: { ...job, inputs } },
            options?.event, options?.signal)
          if (result.status === 'allowed') return { status: 'denied', diagnostics: [] }
          if (result.status !== 'ok') return result
          return { ...result, outputs: result.outputs.map(({ name, data }) => ({ name, bytes: decode(data) })) }
        } catch (error) { return { status: error instanceof RangeError ? 'too-large' : 'denied', diagnostics: [] } }
      },
    }
  }

  forAddon(
    addonId: string, generation: number, active: () => boolean,
    reportFault?: (stage: string, error: unknown) => void,
  ): AddonRendererReferences {
    const lookup = (source: AddonRendererSource) => this.lookup(source, addonId, generation, active)
    // 失效通知在来源释放后执行，归因看原装载记录，不查已删除的来源或同 ID 新代。
    const notify = (stage: string, callback: () => void, current?: () => boolean) => {
      const failed = (error: unknown) => {
        if (active() && (!current || current())) reportFault?.(stage, error)
      }
      try {
        void Promise.resolve(callback()).catch(failed)
      } catch (error) {
        failed(error)
      }
    }
    const run = async (source: AddonRendererSource, reference: string, action: ReferenceAction, event?: Event): Promise<ReferenceResult> => {
      if (!source) return { status: 'no-source' }
      const record = lookup(source)
      if (!record) return expired
      if (action === 'request' && !this.consume(record, event)) return { status: 'denied' }
      const result = await record.access(action, reference)
      return active() && record.current() ? result : expired
    }
    const read = async (source: AddonRendererSource, reference: string, action: 'read' | 'request', event?: Event) => {
      const result = await run(source, reference, action, event)
      if (result.status !== 'allowed') return result
      if (result.data === undefined) return { status: 'inaccessible' } as const
      try {
        return { status: 'allowed', bytes: decode(result.data) } as const
      } catch {
        return { status: 'inaccessible' } as const
      }
    }
    return {
      query: async (source, reference) => {
        const { status } = await run(source, reference, 'query')
        return { status }
      },
      read: (source, reference) => read(source, reference, 'read'),
      request: (source, reference, event) => read(source, reference, 'request', event),
      cachePartition: async source => {
        const record = lookup(source)
        if (!record) return
        const bound = await record.bind()
        return bound.token && active() && record.current() ? bound.partition : undefined
      },
      onDidInvalidate: (source, listener) => {
        const record = lookup(source)
        record?.listeners.set(listener, () => notify('renderer-onDidInvalidate', listener))
        return { dispose: () => { record?.listeners.delete(listener) } }
      },
      watch: (source, reference, listener) => {
        const record = lookup(source)
        // 只在已有读取凭据的挂载中订阅。取图用的是独立快照，没有挂载视口。
        if (!record?.container || !record.token || !record.current()) return { dispose() {} }
        const key = { id: source.id, watchId: ++this.requestSeq, token: record.token, addonId, generation }
        const request = { kind: 'rendererSource.watch', ...key, reference } as const
        if (!isRendererRequest(request)) return { dispose() {} }
        record.watches.set(key.watchId, {
          notify(change) {
            if (!active() || !record.current()) return
            notify('renderer-watch', () => listener(change), () => record.watches.has(key.watchId) && record.current())
          },
        })
        observeMount(record)
        this.send(request)
        return { dispose: () => {
          if (!record.watches.delete(key.watchId)) return
          if (!record.watches.size) {
            record.intersection?.disconnect()
            record.intersection = undefined
          }
          this.send({ kind: 'rendererSource.unwatch', ...key })
        } }
      },
    }
  }

  create(
    providerId: string, generation: number, language: string, code: string, mode: AddonRendererMode,
    frame: RendererFrame, container: HTMLElement | undefined, owner: () => boolean, invalidate: () => void,
  ): SourceLease {
    const id = this.page + ':' + ++this.seq
    const addonId = providerId.slice(0, providerId.indexOf('/'))
    let snapshot = frame()
    const view = snapshot?.view
    const liveMount = !!(container && mode === 'live' && view && snapshot?.position && snapshot.liveFences)
    const fence = (exact: boolean, at = snapshot) => {
      if (!at) return
      let index = liveMount ? at.liveFences : at.revision && this.fences.get(at.revision)
      if (!index) {
        index = extractFenceSpansFromText(at.text())
        if (at.revision) this.fences.set(at.revision, index)
      }
      let position: number | undefined
      try { position = (liveMount ? at.offscreenPosition?.() : undefined) ?? at.position?.() } catch { return }
      const matches = (span: FenceSpan) => span.info.trim() === language && fenceCopyCode(span) === code
      const found = index.find(s => s.from + (liveMount ? s.openMarkOffset ?? 0 : 0) === position && matches(s))
      if (found || exact) return found
      const spans = index.filter(matches)
      return spans.length === 1 ? spans[0] : undefined
    }
    let binding: ReturnType<ActiveSource['bind']> | undefined
    let bindingExpired = false
    const currentFrame = () => {
      if (bindingExpired) return false
      if (!snapshot || snapshot.current()) return true
      if (!liveMount) return false
      const next = frame()
      if (!next?.liveFences || next.view !== view || !fence(true, next)) return false
      snapshot = next
      return true
    }
    // 同一挂载的首次请求共用一次等待。输入只移动围栏时，等权威版本确认再绑定，
    // 不能让组件把临时的版本差当作缓存未命中而开始编译、随后又被重挂中断。
    const bindCurrent = async (): ReturnType<ActiveSource['bind']> => {
      let expiredVersion: number | undefined
      while (record.current() && snapshot) {
        if (liveMount && !snapshot.current()) {
          await new Promise<void>(resolve => { record.resumeBinding = resolve })
          record.resumeBinding = undefined
          continue
        }
        // 宿主等待写回时可能已跨版。只对更新后的确认版本重试，同版拒绝不循环。
        if (expiredVersion === snapshot.version) break
        const span = fence(liveMount)
        if (!span) break
        const info: RendererBinding = { addonId, generation, providerId, language, code, mode,
          target: snapshot.target, version: snapshot.version, from: span.from, ...(liveMount && { liveMount }) }
        const request = { kind: 'rendererSource.bind', id, binding: info } as const
        if (!isRendererRequest(request)) return { reason: 'denied' }
        const reply = await new Promise<Extract<RendererReply, { kind: 'rendererSource.bound' }>>(resolve => {
          record.bound = resolve
          this.send(request)
        })
        if (!liveMount || reply.reason !== 'expired') return reply
        expiredVersion = info.version
      }
      // 同版过期或原围栏已消失，缓存的绑定结果不能再用于下一次入场。
      // 等待回包期间可能已滚出视口，此时也要归还暂存名额。
      if (liveMount && this.active.get(id) === record) {
        bindingExpired = true
        if (!container.isConnected) record.invalidate()
      }
      return { reason: 'expired' }
    }
    const record: ActiveSource = {
      source: Object.freeze({ id }), addonId, generation, container, view, listeners: new Map(), pending: new Map(),
      watches: new Map(), visible: true, executions: new Map(),
      current: () => this.active.get(id) === record && owner() &&
        (!container || container.isConnected ||
          (liveMount && snapshot?.offscreenPosition?.() !== undefined && view.dom.isConnected)) && currentFrame(),
      release: () => {
        if (!this.active.delete(id)) return
        this.stopMonitoring(record)
        record.intersection?.disconnect()
        record.intersection = undefined
        record.watches.clear()
        record.resumeBinding?.()
        if (record.bound || record.token) this.send({ kind: 'rendererSource.release', id })
        record.bound?.({ kind: 'rendererSource.bound', id, reason: 'expired' })
        for (const done of record.pending.values()) done(expired)
        for (const done of record.executions.values()) done({ status: 'expired', diagnostics: [] })
        record.executions.clear()
        for (const listener of record.listeners.values()) listener()
        record.listeners.clear()
        record.pending.clear()
      },
      invalidate: () => {
        record.release()
        invalidate()
      },
      bind: async () => {
        // CM 与阅读视口在 mount 返回后才把节点放入文档、设定实时位置。
        await Promise.resolve()
        if (!snapshot) return { reason: 'no-source' }
        if (!record.current()) return { reason: 'expired' }
        return binding ??= bindCurrent()
      },
      access: async (action, reference) => {
        const { token, reason } = await record.bind()
        if (!token || !record.current()) return { status: reason ?? 'expired' }
        const reqId = ++this.requestSeq
        const request = { kind: 'rendererSource.access', id, token, reqId, addonId, generation, action, reference } as const
        if (!isRendererRequest(request)) return { status: 'denied' }
        return new Promise(resolve => { record.pending.set(reqId, resolve); this.send(request) })
      },
    }
    if (view && snapshot?.position && container && mode === 'live') {
      record.revealLine = (line, event) => {
        if (!Number.isSafeInteger(line) || line < 1 || !record.current() || view.composing || !this.consume(record, event)) return false
        // 只能移动挂点所属视图的光标；不能猜测挂点或将越界行钳到闭围栏。
        const span = fence(true)
        const segment = span?.lineMap[line - 1]
        if (!span || !segment) return false
        const anchor = mapContentOffsetToDoc(span.lineMap, segment.contentOffset)
        view.dispatch({ selection: { anchor }, scrollIntoView: true })
        view.focus()
        return true
      }
    }
    this.active.set(id, record)
    return record
  }

  receive(reply: RendererReply): void {
    // 重连时旧结果可能与恢复消息一同排队；先检查本地期限，再查本轮实例。
    this.expire()
    const record = this.active.get(reply.id)
    if (!record) return
    switch (reply.kind) {
      case 'rendererSource.bound':
        record.token = reply.token
        record.remote = reply.remote
        record.bound?.(reply)
        record.bound = undefined
        break
      case 'rendererSource.pulse':
        if (this.monitored.has(record)) this.renew()
        break
      case 'rendererSource.invalidate': record.invalidate(); break
      case 'rendererSource.dependency': {
        const watch = record.watches.get(reply.watchId)
        if (!watch) return
        // 若回收与滚回发生在两次可见性采样之间，观察器可能一直报告可见。
        // 在此期间收到变化时重新观察，保证补送不会漏掉。
        const visible = record.visible && !!record.container?.isConnected
        if (record.visible && !visible && record.intersection) {
          record.intersection.disconnect()
          record.intersection = undefined
          observeMount(record)
        }
        watch.deferred = visible ? undefined : reply.change
        watch.notify({ kind: reply.change, visible })
        break
      }
      case 'rendererSource.executed':
        if (!record.executions.has(reply.reqId)) break
        record.executions.get(reply.reqId)?.(reply.result)
        record.executions.delete(reply.reqId)
        if (reply.result.status === 'allowed' || reply.result.status === 'ok') record.approved = true
        else if (!record.approved && !record.executions.size) this.stopMonitoring(record)
        break
      case 'rendererSource.result':
        record.pending.get(reply.reqId)?.(reply.result)
        record.pending.delete(reply.reqId)
        break
    }
  }

  /** 权威文本落定后让挂载方处理失效，在场的重挂，暂存的立即释放。 */
  settled(view: EditorView): void {
    if (!this.active.size) return
    queueMicrotask(() => {
      for (const record of [...this.active.values()]) {
        if (record.view !== view || !record.container) continue
        if (record.current()) record.resumeBinding?.()
        else record.invalidate()
      }
    })
  }

  ownersChanged(): void {
    for (const record of [...this.active.values()]) {
      if (!record.current()) record.invalidate()
    }
  }
}

export let rendererSources: RendererSources | undefined

export function installRendererSources(send: (request: RendererRequest) => void): RendererSources {
  const runtime = new RendererSources(send)
  document.addEventListener('click', event => runtime.capture(event), true)
  document.addEventListener('keydown', event => runtime.capture(event), true)
  rendererSources = runtime
  return runtime
}
