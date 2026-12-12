import { randomUUID } from 'node:crypto'
import { addonPermissionConsumer } from '../shared/permissions'
import type { RendererBinding, RendererReply, RendererRequest, ReferenceResult } from '../shared/rendererReferences'
import type { PermissionRequest, PermissionService } from './permissionService'
import type { RendererOrigin, RendererReferences } from './rendererReferences'
import { RendererDependencies, type RendererDependency } from './rendererDependencies'
import type { RendererExecution } from './rendererExecution'
import type { ExecutionResult } from '../shared/rendererExecution'

interface Lease {
  binding: RendererBinding
  token: string
  origin?: RendererOrigin
  requests: Map<string, PermissionRequest>
  reads: Map<string, RendererDependency>
  watches: Map<number, { dispose(): void }>
  runs: Map<number, AbortController>
  requesting: number
  stop?(): void
}

/** 每页独立的宿主凭据表。先占位再等真实来源，退场时连正在打开的凭据一起注销。 */
export class RendererSourceHost {
  private readonly leases = new Map<string, Lease>()

  constructor(
    private readonly references: RendererReferences,
    private readonly permissions: PermissionService,
    private readonly resolve: (binding: RendererBinding) => Promise<RendererOrigin | undefined>,
    private readonly send: (reply: RendererReply) => void,
    readonly dependencies = new RendererDependencies(),
    private readonly execution?: Pick<RendererExecution, 'handle'>,
  ) {}

  private release(id: string): void {
    const lease = this.leases.get(id)
    if (!lease) return
    this.leases.delete(id)
    lease.stop?.()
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
    const origin = await this.resolve(binding).catch(() => undefined)
    if (this.leases.get(id) !== lease) return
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
      this.release(id)
      this.send({ kind: 'rendererSource.invalidate', id })
    })
    const partition = this.permissions.cachePartition(addonPermissionConsumer(origin.addonId), origin.source)
    this.send({ kind: 'rendererSource.bound', id, token: lease.token, partition })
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
      if (matches && lease.origin?.current() && this.execution && !lease.runs.has(reqId)) {
        const controller = new AbortController()
        lease.runs.set(reqId, controller)
        if (message.command.action === 'request') lease.requesting++
        try {
          result = await this.execution.handle(lease.origin, message.command, controller.signal)
        } catch {
          result = { status: 'unavailable', diagnostics: [] }
        } finally {
          lease.runs.delete(reqId)
          if (message.command.action === 'request') lease.requesting--
        }
        if (!lease.origin.current()) result = { status: 'expired', diagnostics: [] }
      }
      this.send({ kind: 'rendererSource.executed', id, reqId, result })
      return
    }
    const { action, reference } = message
    let result: ReferenceResult = { status: 'expired' }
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
