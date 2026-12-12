import type { EditorView } from '@codemirror/view'
import { scanFenceSpans } from '../shared/mermaid'
import type { AddonRendererMode } from '../shared/addonRenderers'
import type { AddonRendererExecution, ExecutionCommand, ExecutionResult } from '../shared/rendererExecution'
import {
  isRendererRequest, type AddonRendererReferences, type AddonRendererSource,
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
  view?: EditorView
  /** 不可变的 CM 文档或一次装载的引用正文，允许同一版本共享位置索引。 */
  revision?: object
} | undefined

const liveFrames = new WeakMap<EditorView, RendererFrame>()

export function setRendererFrame(view: EditorView, frame?: RendererFrame): void {
  if (frame) liveFrames.set(view, frame)
  else liveFrames.delete(view)
}

export function liveRendererFrame(view: EditorView, position?: () => number): RendererFrame | undefined {
  const frame = liveFrames.get(view)
  if (!frame) return
  return () => {
    const snapshot = frame()
    if (snapshot) return { ...snapshot, position }
  }
}

export interface SourceLease {
  source: AddonRendererSource
  current(): boolean
  release(): void
}

interface ActiveSource extends SourceLease {
  view?: EditorView
  addonId: string
  generation: number
  container?: HTMLElement
  listeners: Set<() => void>
  invalidate(): void
  access(action: ReferenceAction, reference: string): Promise<ReferenceResult>
  token(): Promise<{ token: string } | { status: 'no-source' | 'expired' | 'denied' }>
  executions: Map<number, (result: ExecutionResult) => void>
  bound?(reply: Extract<RendererReply, { kind: 'rendererSource.bound' }>): void
  pending: Map<number, (result: ReferenceResult) => void>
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
  private readonly fences = new WeakMap<object, ReturnType<typeof scanFenceSpans>>()
  private readonly page = crypto.getRandomValues(new Uint32Array(4)).join('-')
  private readonly active = new Map<string, ActiveSource>()
  private readonly gestures = new WeakSet<Event>()
  private seq = 0
  private requestSeq = 0

  constructor(private readonly send: (request: RendererRequest) => void) {}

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
    return !!event && this.gestures.delete(event) && !!record.container && event.composedPath().includes(record.container)
  }

  executionFor(addonId: string, generation: number, active: () => boolean): AddonRendererExecution {
    const invoke = async (source: AddonRendererSource, command: ExecutionCommand, event?: Event,
      signal?: AbortSignal): Promise<ExecutionResult> => {
      if (!source) return { status: 'no-source', diagnostics: [] }
      const record = this.lookup(source, addonId, generation, active)
      if (!record) return { status: 'expired', diagnostics: [] }
      if (command.action === 'request' && !this.consume(record, event)) return { status: 'denied', diagnostics: [] }
      if (signal?.aborted) return { status: 'cancelled', diagnostics: [] }
      const bound = await record.token()
      if ('status' in bound) return { ...bound, diagnostics: [] }
      if (signal?.aborted) return { status: 'cancelled', diagnostics: [] }
      const reqId = ++this.requestSeq
      const auth = { reqId, token: bound.token, id: source.id, addonId, generation }
      const message = { kind: 'rendererSource.execute', ...auth, command } as const
      if (!isRendererRequest(message)) return { status: 'denied', diagnostics: [] }
      const cancel = () => this.send({ kind: 'rendererSource.cancel', ...auth })
      const result = await new Promise<ExecutionResult>(resolve => {
        signal?.addEventListener('abort', cancel, { once: true })
        record.executions.set(reqId, resolve)
        this.send(message)
      })
      signal?.removeEventListener('abort', cancel)
      if (signal?.aborted) return { status: 'cancelled', diagnostics: [] }
      return active() && record.current() ? result : { status: 'expired', diagnostics: [] }
    }
    return {
      query: async (source, tools) => {
        const result = await invoke(source, { action: 'query', tools })
        if (result.status === 'allowed') return { status: 'allowed' }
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

  forAddon(addonId: string, generation: number, active: () => boolean): AddonRendererReferences {
    const lookup = (source: AddonRendererSource) => this.lookup(source, addonId, generation, active)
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
      onDidInvalidate: (source, listener) => {
        const record = lookup(source)
        record?.listeners.add(listener)
        return { dispose: () => { record?.listeners.delete(listener) } }
      },
    }
  }

  create(
    providerId: string, generation: number, language: string, code: string, mode: AddonRendererMode,
    frame: RendererFrame, container: HTMLElement | undefined, owner: () => boolean, invalidate: () => void,
  ): SourceLease {
    const id = this.page + ':' + ++this.seq
    const addonId = providerId.slice(0, providerId.indexOf('/'))
    const snapshot = frame()
    let binding: Promise<Extract<RendererReply, { kind: 'rendererSource.bound' }>> | undefined
    const record: ActiveSource = {
      source: Object.freeze({ id }), addonId, generation, container, view: snapshot?.view, listeners: new Set(), pending: new Map(),
      executions: new Map(),
      current: () => this.active.get(id) === record && owner() &&
        (!container || container.isConnected) && (!snapshot || snapshot.current()),
      release: () => {
        if (!this.active.delete(id)) return
        if (binding) this.send({ kind: 'rendererSource.release', id })
        record.bound?.({ kind: 'rendererSource.bound', id, reason: 'expired' })
        for (const done of record.pending.values()) done(expired)
        for (const done of record.executions.values()) done({ status: 'expired', diagnostics: [] })
        record.executions.clear()
        for (const listener of record.listeners) {
          try { listener() } catch { /* 观察回调不干扰其他实例的释放。 */ }
        }
        record.listeners.clear()
        record.pending.clear()
      },
      invalidate: () => {
        record.release()
        invalidate()
      },
      token: async () => {
        // CM 与阅读视口在 mount 返回后才把节点放入文档、设定实时位置。
        await Promise.resolve()
        if (!snapshot) return { status: 'no-source' }
        if (!record.current()) return expired
        if (!binding) {
          let index = snapshot.revision && this.fences.get(snapshot.revision)
          if (!index) {
            index = scanFenceSpans(snapshot.text().split('\n'), 0)
            if (snapshot.revision) this.fences.set(snapshot.revision, index)
          }
          const spans = index.filter(span => span.info.trim() === language && span.code === code)
          let position: number | undefined
          try { position = snapshot.position?.() } catch { return expired }
          const span = spans.find(s => s.from === position) ?? (spans.length === 1 ? spans[0] : undefined)
          if (!span) return expired
          const info: RendererBinding = { addonId, generation, providerId, language, code, mode,
            target: snapshot.target, version: snapshot.version, from: span.from }
          const request = { kind: 'rendererSource.bind', id, binding: info } as const
          if (!isRendererRequest(request)) return { status: 'denied' }
          binding = new Promise(resolve => { record.bound = resolve; this.send(request) })
        }
        const { token, reason } = await binding
        if (!token || !record.current()) return { status: reason ?? 'expired' }
        return { token }
      },
      access: async (action, reference) => {
        const bound = await record.token()
        if ('status' in bound) return bound
        const { token } = bound
        const reqId = ++this.requestSeq
        const request = { kind: 'rendererSource.access', id, token, reqId, addonId, generation, action, reference } as const
        if (!isRendererRequest(request)) return { status: 'denied' }
        return new Promise(resolve => { record.pending.set(reqId, resolve); this.send(request) })
      },
    }
    this.active.set(id, record)
    return record
  }

  receive(reply: RendererReply): void {
    const record = this.active.get(reply.id)
    if (!record) return
    switch (reply.kind) {
      case 'rendererSource.bound': record.bound?.(reply); break
      case 'rendererSource.invalidate': record.invalidate(); break
      case 'rendererSource.executed':
        record.executions.get(reply.reqId)?.(reply.result)
        record.executions.delete(reply.reqId)
        break
      case 'rendererSource.result':
        record.pending.get(reply.reqId)?.(reply.result)
        record.pending.delete(reply.reqId)
        break
    }
  }

  /** CM 可以跨事务复用同一个装饰。只在权威文本落定后重挂仍在场的过期实例。 */
  settled(view: EditorView): void {
    if (!this.active.size) return
    queueMicrotask(() => {
      for (const record of [...this.active.values()]) {
        if (record.view !== view || !record.container || record.current()) continue
        if (record.container.isConnected) record.invalidate()
        else record.release()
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
