import {
  calloutConflict, EMPTY_CALLOUT_REGISTRY, normalizeCallout,
  type AddonCalloutDeclaration, type AddonCalloutRegistration,
  type CalloutRegistrySnapshot, type RegisteredCallout,
} from '../../shared/addonCallouts'

/** 保留同名来源，便于来源失效时回退。快照与登记句柄都不跨代次复用。 */
export class AddonCalloutService {
  private current = EMPTY_CALLOUT_REGISTRY
  private readonly listeners = new Set<() => void>()
  private readonly defaults = new Map<string, string>()
  /** 当前发现批次中已见过的最小来源；停用、重启不丢失首次默认值。 */
  private readonly discovered = new Map<string, string>()

  snapshot(): CalloutRegistrySnapshot { return this.current }

  onChanged(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /** 首次发现的一批组件按稳定 ID 决胜；下次安装前记住已有来源，不以激活先后抢占。 */
  retainDefaults(previous: unknown = this.discoveryDefaults()): void {
    if (!previous || typeof previous !== 'object' || Array.isArray(previous)) return
    for (const [id, addonId] of Object.entries(previous)) {
      if (typeof addonId === 'string' && addonId) this.defaults.set(id, addonId)
    }
  }

  discoveryDefaults(): Record<string, string> {
    return Object.fromEntries([...this.discovered, ...this.defaults])
  }

  register(addonId: string, declaration: AddonCalloutDeclaration): AddonCalloutRegistration {
    const source = normalizeCallout(addonId, declaration)
    if (typeof source === 'string') return { ok: false, reason: source }
    const reason = calloutConflict(this.current.sources, source)
    if (reason) return { ok: false, reason }
    const first = this.discovered.get(source.id)
    if (!first || addonId < first) this.discovered.set(source.id, addonId)
    this.replace([...this.current.sources, source])
    return { ok: true, dispose: () => this.removeWhere(entry => entry === source) }
  }

  releaseAddon(addonId: string): void {
    this.removeWhere(source => source.addonId === addonId)
  }

  private removeWhere(matches: (source: RegisteredCallout) => boolean): void {
    const remaining = this.current.sources.filter(entry => !matches(entry))
    if (remaining.length !== this.current.sources.length) this.replace(remaining)
  }

  private replace(sources: RegisteredCallout[]): void {
    sources.sort((a, b) => compare(a.id, b.id) || compare(a.addonId, b.addonId))
    const selected = new Map<string, string>()
    for (const { id, addonId } of sources) {
      if (!selected.has(id) || this.defaults.get(id) === addonId) selected.set(id, addonId)
    }
    this.current = Object.freeze({
      version: this.current.version + 1,
      sources: Object.freeze(sources),
      selected: Object.freeze(Object.fromEntries(selected)),
    })
    for (const listener of this.listeners) listener()
  }
}

function compare(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}
