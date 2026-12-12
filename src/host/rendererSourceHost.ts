import { randomUUID } from 'node:crypto'
import type { RendererBinding, RendererReply, RendererRequest, ReferenceResult } from '../shared/rendererReferences'
import type { PermissionRequest, PermissionService } from './permissionService'
import type { RendererOrigin, RendererReferences } from './rendererReferences'

interface Lease {
  binding: RendererBinding
  token: string
  origin?: RendererOrigin
  requests: Map<string, PermissionRequest>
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
  ) {}

  private release(id: string): void {
    this.leases.get(id)?.stop?.()
    this.leases.delete(id)
  }

  clear(): void {
    for (const id of this.leases.keys()) this.release(id)
  }

  private async bind(id: string, binding: RendererBinding): Promise<void> {
    if (this.leases.has(id)) return
    const lease: Lease = { binding, token: randomUUID(), requests: new Map(), requesting: 0 }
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
      track: query => lease.requests.set(query.target, query),
    }
    lease.stop = this.permissions.onChange(change => {
      // 新增授权刷新其他在场挂载；申请者自行消费本次结果，撤销则无条件收回。
      if (!change.revoked && lease.requesting > 0) return
      if (![...lease.requests.values()].some(change.affects)) return
      this.release(id)
      this.send({ kind: 'rendererSource.invalidate', id })
    })
    this.send({ kind: 'rendererSource.bound', id, token: lease.token })
  }

  async handle(message: RendererRequest): Promise<void> {
    const { id } = message
    if (message.kind === 'rendererSource.release') return this.release(id)
    if (message.kind === 'rendererSource.bind') return this.bind(id, message.binding)
    const { reqId, action, token, addonId, generation, reference } = message
    const lease = this.leases.get(id)
    let result: ReferenceResult = { status: 'expired' }
    if (lease?.token === token && lease.binding.addonId === addonId &&
        lease.binding.generation === generation && lease.origin?.current()) {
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
