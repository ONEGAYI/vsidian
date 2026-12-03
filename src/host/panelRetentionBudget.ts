// 编辑器面板保活策略。宿主提供保护判断与休眠操作，本模块只维护状态和预算。
import {
  normalizeTabRetentionNumber,
  TAB_RETENTION_ENABLED_DEFAULT,
  TAB_RETENTION_ENABLED_KEY,
  TAB_RETENTION_MAX_MEMORY_MB_DEFAULT,
  TAB_RETENTION_MAX_MEMORY_MB_KEY,
  TAB_RETENTION_MAX_PANELS_DEFAULT,
  TAB_RETENTION_MAX_PANELS_KEY,
  TAB_RETENTION_TTL_MINUTES_DEFAULT,
  TAB_RETENTION_TTL_MINUTES_KEY,
  type SettingsPayload,
} from '../shared/settings'

export type PanelRetentionState = 'visible' | 'retained' | 'hibernated'
export type HibernateReason = 'disabled' | 'ttl' | 'panel-limit' | 'memory-limit' | 'manual'

export interface RetentionBudgetConfig {
  enabled: boolean
  ttlMs: number
  maxRetainedPanels: number
  maxRetainedBytes: number
}

export interface RetentionPanelSnapshot {
  id: string
  state: PanelRetentionState
  estimatedBytes: number
  hiddenAt: number | null
  deferredHibernate: boolean
}

export interface RetentionBudgetStats {
  config: RetentionBudgetConfig
  counts: Record<PanelRetentionState, number>
  totalRetainedBytes: number
  panels: RetentionPanelSnapshot[]
}

const MIB = 1024 * 1024

export function retentionBudgetFromSettings(snapshot: SettingsPayload | undefined): RetentionBudgetConfig {
  const enabled = snapshot?.[TAB_RETENTION_ENABLED_KEY]
  const ttlMinutes = normalizeTabRetentionNumber(TAB_RETENTION_TTL_MINUTES_KEY,
    snapshot?.[TAB_RETENTION_TTL_MINUTES_KEY]) ?? TAB_RETENTION_TTL_MINUTES_DEFAULT
  return {
    enabled: typeof enabled === 'boolean' ? enabled : TAB_RETENTION_ENABLED_DEFAULT,
    ttlMs: ttlMinutes * 60_000,
    maxRetainedPanels: normalizeTabRetentionNumber(TAB_RETENTION_MAX_PANELS_KEY,
      snapshot?.[TAB_RETENTION_MAX_PANELS_KEY]) ?? TAB_RETENTION_MAX_PANELS_DEFAULT,
    maxRetainedBytes: MIB * (normalizeTabRetentionNumber(TAB_RETENTION_MAX_MEMORY_MB_KEY,
      snapshot?.[TAB_RETENTION_MAX_MEMORY_MB_KEY]) ?? TAB_RETENTION_MAX_MEMORY_MB_DEFAULT),
  }
}

export function estimatePanelRetentionBytes(docBytes: number, refPortCount?: number): number {
  return Math.max(MIB, Math.ceil(Math.max(0, docBytes) * 6 + Math.max(0, refPortCount ?? 0) * MIB))
}

interface PanelRetentionBudgetOptions {
  config: RetentionBudgetConfig
  /** pending 表示正在向页面确认，仍计入预算；false 表示应跳过的受保护项。 */
  canHibernate: (id: string) => boolean | 'pending'
  onHibernate: (id: string, reason: HibernateReason) => void
  now?: () => number
  setTimer?: (fn: () => void, ms: number) => unknown
  clearTimer?: (handle: unknown) => void
}

type BudgetHibernateReason = Exclude<HibernateReason, 'manual'>
type RetentionPanel = Omit<RetentionPanelSnapshot, 'deferredHibernate'> & {
  deferredReason: BudgetHibernateReason | null
}

export class PanelRetentionBudget {
  private readonly panels = new Map<string, RetentionPanel>()
  /** 插入顺序是隐藏 LRU，不依赖时钟分辨率；只对集合中的面板计空间预算。 */
  private readonly retained = new Set<RetentionPanel>()
  private retainedBytes = 0
  private timer: { at: number; handle: unknown } | undefined
  private config: RetentionBudgetConfig
  private disposed = false
  private readonly canHibernate: PanelRetentionBudgetOptions['canHibernate']
  private readonly onHibernate: PanelRetentionBudgetOptions['onHibernate']
  private readonly now: () => number
  private readonly setTimer: NonNullable<PanelRetentionBudgetOptions['setTimer']>
  private readonly clearTimer: NonNullable<PanelRetentionBudgetOptions['clearTimer']>

  constructor(options: PanelRetentionBudgetOptions) {
    this.config = { ...options.config }
    this.canHibernate = options.canHibernate
    this.onHibernate = options.onHibernate
    this.now = options.now ?? Date.now
    this.setTimer = options.setTimer ?? setTimeout
    this.clearTimer = options.clearTimer ?? ((handle) => clearTimeout(handle as ReturnType<typeof setTimeout>))
  }

  register(id: string, opts: { visible: boolean; estimatedBytes: number }): void {
    if (this.disposed || this.panels.has(id)) return
    this.panels.set(id, { id, state: 'visible', estimatedBytes: opts.estimatedBytes, hiddenAt: null, deferredReason: null })
    if (!opts.visible) this.markHidden(id)
  }

  markVisible(id: string): { shouldWake: boolean } {
    const panel = this.panels.get(id)
    if (!panel) return { shouldWake: false }
    const shouldWake = panel.state === 'hibernated'
    this.leaveHiddenPool(panel, 'visible')
    this.enforceSpace()
    this.scheduleTtl()
    return { shouldWake }
  }

  markHidden(id: string, estimatedBytes?: number): void {
    const panel = this.panels.get(id)
    if (!panel) return
    if (estimatedBytes !== undefined) this.setEstimate(panel, estimatedBytes)
    if (panel.state === 'hibernated') return

    // 已在池中只移动顺序，不能重复计入估算。
    if (!this.retained.delete(panel)) this.retainedBytes += panel.estimatedBytes
    panel.state = 'retained'
    panel.hiddenAt = this.now()
    panel.deferredReason = null
    this.retained.add(panel)

    if (this.config.enabled) this.enforceSpace()
    else this.tryBudgetHibernate(panel, 'disabled')
    this.scheduleTtl()
  }

  updateEstimate(id: string, estimatedBytes: number): void {
    const panel = this.panels.get(id)
    if (!panel) return
    this.setEstimate(panel, estimatedBytes)
    if (panel.state !== 'retained') return
    this.enforceSpace()
    this.scheduleTtl()
  }

  isRetained(id: string): boolean {
    return this.panels.get(id)?.state === 'retained'
  }

  isEnabled(): boolean {
    return this.config.enabled
  }

  updateConfig(nextConfig: RetentionBudgetConfig): void {
    if (this.disposed) return
    this.config = { ...nextConfig }
    if (!nextConfig.enabled) this.cancelTtl()
    this.recheck()
  }

  recheck(id?: string): void {
    if (this.disposed) return
    const target = id === undefined ? undefined : this.panels.get(id)
    const candidates = id === undefined ? [...this.retained] : target ? [target] : []
    const now = this.now()
    for (const panel of candidates) {
      if (!this.retained.has(panel)) continue
      panel.deferredReason = null
      if (!this.config.enabled) {
        this.tryBudgetHibernate(panel, 'disabled')
      } else if (this.config.ttlMs > 0 && panel.hiddenAt! + this.config.ttlMs <= now) {
        this.tryBudgetHibernate(panel, 'ttl')
      }
    }
    // 时间预算可按面板复核；空间预算是整个隐藏池的约束。
    this.enforceSpace()
    this.scheduleTtl()
  }

  hibernateNow(id: string, reason: HibernateReason = 'manual'): boolean {
    const panel = this.panels.get(id)
    if (!panel || panel.state !== 'retained' || this.canHibernate(id) !== true) return false
    this.hibernate(panel, reason)
    this.scheduleTtl()
    return true
  }

  unregister(id: string): void {
    const panel = this.panels.get(id)
    if (!panel) return
    this.removeFromPool(panel)
    this.panels.delete(id)
    this.enforceSpace()
    this.scheduleTtl()
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.cancelTtl()
    this.panels.clear()
    this.retained.clear()
    this.retainedBytes = 0
  }

  stats(): RetentionBudgetStats {
    const counts = { visible: 0, retained: 0, hibernated: 0 }
    const panels: RetentionPanelSnapshot[] = []
    for (const { deferredReason, ...panel } of this.panels.values()) {
      counts[panel.state]++
      panels.push({ ...panel, deferredHibernate: deferredReason !== null })
    }
    return { config: { ...this.config }, counts, totalRetainedBytes: this.retainedBytes, panels }
  }

  private setEstimate(panel: RetentionPanel, estimatedBytes: number): void {
    if (panel.state === 'retained') this.retainedBytes += estimatedBytes - panel.estimatedBytes
    panel.estimatedBytes = estimatedBytes
  }

  private removeFromPool(panel: RetentionPanel): void {
    if (this.retained.delete(panel)) this.retainedBytes -= panel.estimatedBytes
  }

  private leaveHiddenPool(panel: RetentionPanel, next: 'visible' | 'hibernated'): void {
    this.removeFromPool(panel)
    panel.state = next
    panel.hiddenAt = null
    panel.deferredReason = null
  }

  private hibernate(panel: RetentionPanel, reason: HibernateReason): void {
    // 回调可能在同一调用栈内重显或注销面板，此前必须已经提交状态与空间计数。
    this.leaveHiddenPool(panel, 'hibernated')
    this.onHibernate(panel.id, reason)
  }

  private tryBudgetHibernate(panel: RetentionPanel, reason: BudgetHibernateReason): 'pending' | undefined {
    if (!this.retained.has(panel)) return
    const admission = this.canHibernate(panel.id)
    if (admission === true) {
      this.hibernate(panel, reason)
    } else if (panel.deferredReason !== 'ttl') {
      // 空间淘汰不得覆盖已超期的保护标记，否则会重新挂到期定时器。
      panel.deferredReason = reason
    }
    if (admission === 'pending') return admission
  }

  private enforceSpace(): void {
    // 快照只固定本轮扫描顺序；回调重入后，池成员、计数与预算均读当前值。
    for (const panel of [...this.retained]) {
      if (!this.config.enabled) break
      if (this.retained.size > this.config.maxRetainedPanels) {
        // 这一项还可能释放所需预算：等回执再决定是否需要淘汰后一项。
        if (this.tryBudgetHibernate(panel, 'panel-limit') === 'pending') break
      } else if (this.retainedBytes > this.config.maxRetainedBytes) {
        if (this.tryBudgetHibernate(panel, 'memory-limit') === 'pending') break
      } else {
        break
      }
    }
  }

  private cancelTtl(): void {
    const timer = this.timer
    this.timer = undefined
    if (timer) this.clearTimer(timer.handle)
  }

  private scheduleTtl(): void {
    if (!this.config.enabled || this.config.ttlMs <= 0 || this.retained.size === 0) {
      this.cancelTtl()
      return
    }
    const now = this.now()
    let at = Infinity
    for (const panel of this.retained) {
      const expiresAt = panel.hiddenAt! + this.config.ttlMs
      // 已超期且受保护：待宿主 recheck；其他尚未到期的面板照常计时。
      if (expiresAt <= now && panel.deferredReason === 'ttl') continue
      at = Math.min(at, expiresAt)
    }
    if (this.timer?.at === at) return
    this.cancelTtl()
    if (at === Infinity) return
    const timer = { at, handle: undefined as unknown }
    this.timer = timer
    timer.handle = this.setTimer(() => {
      if (this.timer !== timer) return
      this.timer = undefined
      this.recheck()
    }, Math.max(0, at - now))
  }
}
