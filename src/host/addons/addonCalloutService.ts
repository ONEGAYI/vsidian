import {
  calloutConflict, calloutSourceChoices, EMPTY_CALLOUT_REGISTRY, isCalloutId, normalizeCallout,
  type AddonCalloutDeclaration, type AddonCalloutRegistration,
  type CalloutRegistrySnapshot, type RegisteredCallout,
} from '../../shared/addonCallouts'

/** 保留同名来源，便于来源失效时回退。快照与登记句柄都不跨代次复用。 */
export class AddonCalloutService {
  private current = EMPTY_CALLOUT_REGISTRY
  private readonly listeners = new Set<() => void>()
  private readonly defaults = new Map<string, string>()
  private readonly preferred = new Map<string, string>()
  private saves = Promise.resolve(true)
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

  /** 启动时载入，组件尚未激活不是删除偏好的依据。 */
  restorePreferences(previous: unknown): void {
    if (!previous || typeof previous !== 'object' || Array.isArray(previous)) return
    for (const [id, addonId] of Object.entries(previous)) {
      if (isCalloutId(id) && typeof addonId === 'string' && addonId) this.preferred.set(id, addonId)
    }
  }

  /** 同一持久化对象中的多行串行合并；保存成功后才切换和广播。 */
  choose(id: string, addonId: string, save: (value: Record<string, string>) => PromiseLike<void>): Promise<boolean> {
    this.saves = this.saves.then(async () => {
      const choice = calloutSourceChoices(this.current).find(row => row.current.id === id)
      if (!choice?.sources.some(source => source.addonId === addonId)) return false
      try {
        await save({ ...Object.fromEntries(this.preferred), [id]: addonId })
      } catch {
        return false
      }
      this.preferred.set(id, addonId)
      this.replace([...this.current.sources])
      return true
    })
    return this.saves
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
      const preferred = this.preferred.get(id)
      if (!selected.has(id) || preferred === addonId ||
          (this.defaults.get(id) === addonId && selected.get(id) !== preferred)) selected.set(id, addonId)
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
