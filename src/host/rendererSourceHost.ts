import { randomUUID } from 'node:crypto'
import { addonPermissionConsumer } from '../shared/permissions'
import {
  EXECUTION_LEASE_MS, EXECUTION_PULSE_MS, type RendererBinding, type RendererReply,
  type RendererRequest, type ReferenceResult, type RendererPulse,
} from '../shared/rendererReferences'
import type { PermissionRequest, PermissionService } from './permissionService'
import type { RendererOrigin, RendererReferences } from './rendererReferences'
import { RendererDependencies, type RendererDependency } from './rendererDependencies'
import type { RendererExecution } from './rendererExecution'
import type { ExecutionResult } from '../shared/rendererExecution'

/** 嵌入卡还在场时，VS Code 可能已回收没有独立标签页的目标文档。
 *  只为原来的引用重开宿主确认的 URI；重开后的版本号可能从头计数，故还须核对正文。 */
export function rendererDocument<T extends {
  uri: { toString(): string }; version: number; isClosed: boolean; getText(): string
}>(initial: T, version: number | ((doc: T) => number | undefined), retained: (doc: T) => boolean,
  open?: (doc: T) => PromiseLike<T>) {
  let document = initial
  const expected = typeof version === 'number' ? () => version : version
  // 引用重开后，跟踪区间、语法及资源根必须用同一份在场文档核验。
  const matches = (doc: T) => retained(doc) && doc.version === expected(doc)
  const current = () => !document.isClosed && matches(document)
  if (!open) return { current }
  return { current, reopen: async () => {
    const old = document
    if (!old.isClosed || !matches(old)) return
    let fresh: T
    try {
      fresh = await open(old)
    } catch {
      return // 文件已删除或暂不可访问，旧模型保持失效。
    }
    if (old === document && !fresh.isClosed && fresh.version === old.version &&
        fresh.uri.toString() === old.uri.toString() && matches(fresh) && fresh.getText() === old.getText()) {
      document = fresh
    }
  } }
}

export type BoundRendererOrigin = RendererOrigin & { dispose?(): void }

interface Lease {
  binding: RendererBinding
  token: string
  origin?: BoundRendererOrigin
  requests: Map<string, PermissionRequest>
  reads: Map<string, RendererDependency>
  watches: Map<number, { dispose(): void }>
  runs: Map<number, AbortController>
  approved?: boolean
  requesting: number
  stop?(): void
}

/** 每页独立的宿主凭据表。先占位再等真实来源，退场时连正在打开的凭据一起注销。 */
export class RendererSourceHost {
  private readonly leases = new Map<string, Lease>()
  private readonly monitored = new Set<string>()
  private timer?: ReturnType<typeof setTimeout>
  private pending?: { done: Promise<void>; finish(connected: boolean): void }

  constructor(
    private readonly references: RendererReferences,
    private readonly permissions: PermissionService,
    private readonly resolve: (binding: RendererBinding, invalidate: () => void) => Promise<BoundRendererOrigin | undefined>,
    private readonly send: (reply: RendererReply) => void,
    readonly dependencies = new RendererDependencies(),
    private readonly execution?: Pick<RendererExecution, 'handle'>,
    private readonly probe?: (pulse: RendererPulse) => PromiseLike<boolean>,
  ) {}

  /** SSH 断开后远端扩展宿主仍可能运行。每页至多一个在途 RPC；只要客户端回包就算
   * 可达（false 也可能只是 Webview 隐藏）。成功产物交付前也要过这道检查。 */
  private checkClient(): Promise<void> | undefined {
    if (this.pending) return this.pending.done
    const id = this.monitored.values().next().value
    if (!id || !this.probe) return
    clearTimeout(this.timer)
    let settle!: () => void
    const done = new Promise<void>(resolve => { settle = resolve })
    const finish = (connected: boolean) => {
      if (this.pending?.done !== done) return
      clearTimeout(this.timer)
      this.pending = undefined
      if (connected && this.monitored.size) {
        this.timer = setTimeout(() => this.checkClient(), EXECUTION_PULSE_MS)
      } else {
        for (const id of this.monitored) {
          this.release(id)
          this.send({ kind: 'rendererSource.invalidate', id })
        }
      }
      settle()
    }
    this.pending = { done, finish }
    this.timer = setTimeout(() => finish(false), EXECUTION_LEASE_MS - EXECUTION_PULSE_MS)
    const probe = this.probe
    void Promise.resolve().then(() => probe({ kind: 'rendererSource.pulse', id }))
      .then(() => finish(true), () => finish(false))
    return done
  }

  private stopMonitoring(id: string) {
    if (!this.monitored.delete(id) || this.monitored.size) return
    clearTimeout(this.timer)
    this.pending?.finish(false)
  }

  private release(id: string): void {
    const lease = this.leases.get(id)
    if (!lease) return
    this.leases.delete(id)
    this.stopMonitoring(id)
    lease.stop?.()
    lease.origin?.dispose?.()
    for (const watch of lease.watches.values()) watch.dispose()
    for (const run of lease.runs.values()) run.abort()
  }

  clear(): void {
    for (const id of this.leases.keys()) this.release(id)
  }

  private async bind(id: string, binding: RendererBinding): Promise<void> {
    if (this.leases.has(id)) return
    const lease: Lease = { binding, token: randomUUID(), requests: new Map(), requesting: 0,
      reads: new Map(), watches: new Map(), runs: new Map() }
    this.leases.set(id, lease)
    const invalidate = () => {
      if (this.leases.get(id) !== lease) return
      this.release(id)
      this.send({ kind: 'rendererSource.invalidate', id })
    }
    const origin = await this.resolve(binding, invalidate).catch(() => undefined)
    if (this.leases.get(id) !== lease) return origin?.dispose?.()
    lease.origin = origin
    if (origin && !origin.current() && origin.reopen) {
      await origin.reopen()
      if (this.leases.get(id) !== lease) return
    }
    if (!origin || !origin.current() || origin.addonId !== binding.addonId || !origin.source) {
      this.release(id)
      this.send({ kind: 'rendererSource.bound', id, reason: origin?.source === '' ? 'no-source' : 'expired' })
      return
    }
    lease.origin = {
      ...origin,
      current: () => this.leases.get(id) === lease && origin.current(),
      track: query => lease.requests.set(JSON.stringify([query.operation, query.target, query.program]), query),
      readDependency: (reference, dependency) => lease.reads.set(reference, dependency),
    }
    lease.stop = this.permissions.onChange(change => {
      // 新增授权刷新其他在场挂载；申请者自行消费本次结果，撤销则无条件收回。
      if (!change.revoked && lease.requesting > 0) return
      if (![...lease.requests.values()].some(change.affects)) return
      invalidate()
    })
    const partition = this.permissions.cachePartition(addonPermissionConsumer(origin.addonId), origin.source)
    this.send({ kind: 'rendererSource.bound', id, token: lease.token, partition, ...(this.probe && { remote: true }) })
  }

  async handle(message: RendererRequest): Promise<void> {
    const { id } = message
    if (message.kind === 'rendererSource.release') return this.release(id)
    if (message.kind === 'rendererSource.bind') return this.bind(id, message.binding)
    const { token, addonId, generation } = message
    const lease = this.leases.get(id)
    const matches = lease?.token === token && lease.binding.addonId === addonId && lease.binding.generation === generation
    if (message.kind === 'rendererSource.unwatch') {
      if (matches) {
        lease.watches.get(message.watchId)?.dispose()
        lease.watches.delete(message.watchId)
      }
      return
    }
    if (message.kind === 'rendererSource.watch') {
      const { watchId, reference } = message
      if (!matches || lease.watches.has(watchId)) return
      const dependency = lease.reads.get(reference)
      if (!dependency?.current()) return
      const watch = this.dependencies.listen(dependency, change =>
        this.send({ kind: 'rendererSource.dependency', id, watchId, change }))
      lease.watches.set(watchId, watch)
      return watch.ready
    }
    const { reqId } = message
    if (message.kind === 'rendererSource.cancel') {
      if (matches) lease.runs.get(reqId)?.abort()
      return
    }
    if (message.kind === 'rendererSource.execute') {
      let result: ExecutionResult = { status: 'expired', diagnostics: [] }
      if (matches && lease.origin && this.execution && !lease.runs.has(reqId)) {
        const controller = new AbortController()
        lease.runs.set(reqId, controller)
        if (this.probe) {
          this.monitored.add(id)
          if (this.monitored.size === 1 && !lease.approved) void this.checkClient()
        }
        if (message.command.action === 'request') lease.requesting++
        try {
          if (!lease.origin.current()) await lease.origin.reopen?.()
          if (!controller.signal.aborted && lease.origin.current()) {
            result = await this.execution.handle(lease.origin, message.command, controller.signal)
          }
          if (this.probe && (result.status === 'ok' || result.status === 'allowed') && lease.origin.current()) {
            await this.checkClient()
            if (controller.signal.aborted) result = { status: 'cancelled', diagnostics: [] }
            else lease.approved = true
          }
        } catch {
          result = { status: 'unavailable', diagnostics: [] }
        } finally {
          lease.runs.delete(reqId)
          if (!lease.approved && !lease.runs.size && this.leases.get(id) === lease) this.stopMonitoring(id)
          if (message.command.action === 'request') lease.requesting--
        }
        if (!lease.origin.current()) result = { status: 'expired', diagnostics: [] }
      }
      this.send({ kind: 'rendererSource.executed', id, reqId, result })
      return
    }
    const { action, reference } = message
    let result: ReferenceResult = { status: 'expired' }
    if (matches && lease.origin && !lease.origin.current()) await lease.origin.reopen?.()
    if (matches && lease.origin?.current()) {
      if (action === 'request') lease.requesting++
      try {
        result = await this.references.access(lease.origin, reference, action)
        if (!lease.origin.current()) result = { status: 'expired' }
      } finally {
        if (action === 'request') lease.requesting--
      }
    }
    this.send({ kind: 'rendererSource.result', id, reqId, result })
  }
}
