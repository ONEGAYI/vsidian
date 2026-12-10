import { describe, expect, it } from 'vitest'
import {
  estimatePanelRetentionBytes,
  PanelRetentionBudget,
  retentionBudgetFromSettings,
  type HibernateReason,
  type RetentionBudgetConfig,
  type RetentionPanelSnapshot,
} from '../../src/host/panelRetentionBudget'

const MiB = 1024 * 1024
const DEFAULT_BUDGET: RetentionBudgetConfig = {
  enabled: true, ttlMs: 1_800_000, maxRetainedPanels: 8, maxRetainedBytes: 96 * MiB,
}

function fixture(overrides: Partial<RetentionBudgetConfig> = {},
  onHibernate?: (id: string, budget: PanelRetentionBudget) => void) {
  let now = 0
  let nextHandle = 0
  const timers = new Map<number, { at: number; fn: () => void }>()
  const protectedIds = new Set<string>()
  const events: Array<[string, HibernateReason]> = []
  const config = { ...DEFAULT_BUDGET, enabled: true, ttlMs: 0, ...overrides }
  const budget = new PanelRetentionBudget({
    config,
    canHibernate: (id) => !protectedIds.has(id),
    onHibernate: (id, reason) => {
      events.push([id, reason])
      onHibernate?.(id, budget)
    },
    now: () => now,
    setTimer: (fn, ms) => {
      expect(timers.size, '同一时刻最多一个存活的 TTL 定时器').toBe(0)
      const handle = nextHandle++
      timers.set(handle, { at: now + ms, fn })
      return handle
    },
    clearTimer: (handle) => { timers.delete(handle as number) },
  })
  return {
    budget, config, events, protectedIds,
    hide: (id: string, estimatedBytes = MiB) => budget.register(id, { visible: false, estimatedBytes }),
    panel: (id: string) => budget.stats().panels.find((entry) => entry.id === id),
    deadlines: () => [...timers.values()].map((timer) => timer.at),
    advance: (ms: number) => {
      const until = now + ms
      for (let fired = 0; timers.size; fired++) {
        const [handle, timer] = timers.entries().next().value!
        if (timer.at > until) break
        if (fired >= 20) throw new Error('TTL 定时器未向前推进')
        now = timer.at
        timers.delete(handle)
        timer.fn()
      }
      now = until
    },
  }
}

describe('后台保活配置与估算', () => {
  it('默认开启，缺失、类型不符、非有限值或越界时逐键回退', () => {
    expect(retentionBudgetFromSettings(undefined)).toEqual(DEFAULT_BUDGET)
    expect(retentionBudgetFromSettings({
      'experimental.tabRetention.enabled': 'true',
      'experimental.tabRetention.ttlMinutes': -1,
      'experimental.tabRetention.maxPanels': Infinity,
      'experimental.tabRetention.maxMemoryMB': 7,
    })).toEqual(DEFAULT_BUDGET)
    expect(retentionBudgetFromSettings({
      'experimental.tabRetention.enabled': false,
      'experimental.tabRetention.ttlMinutes': 61,
      'experimental.tabRetention.maxPanels': 21,
      'experimental.tabRetention.maxMemoryMB': NaN,
    })).toEqual({ ...DEFAULT_BUDGET, enabled: false })
  })

  it('使用合法值并转换单位，0 分钟是不限时', () => {
    expect(retentionBudgetFromSettings({
      'experimental.tabRetention.enabled': true,
      'experimental.tabRetention.ttlMinutes': 0,
      'experimental.tabRetention.maxPanels': 1,
      'experimental.tabRetention.maxMemoryMB': 8,
    })).toEqual({ enabled: true, ttlMs: 0, maxRetainedPanels: 1, maxRetainedBytes: 8_388_608 })
    expect(retentionBudgetFromSettings({
      'experimental.tabRetention.enabled': false,
      'experimental.tabRetention.ttlMinutes': 60,
      'experimental.tabRetention.maxPanels': 20,
      'experimental.tabRetention.maxMemoryMB': 256,
    })).toEqual({ enabled: false, ttlMs: 3_600_000, maxRetainedPanels: 20, maxRetainedBytes: 268_435_456 })
  })

  it('估算至少 1 MiB，正文按六倍计，每个引用端口加 1 MiB，向上取整', () => {
    expect(estimatePanelRetentionBytes(-1, -5)).toBe(1_048_576)
    expect(estimatePanelRetentionBytes(1_000)).toBe(1_048_576)
    expect(estimatePanelRetentionBytes(400_000)).toBe(2_400_000)
    expect(estimatePanelRetentionBytes(400_000.1, 2)).toBe(4_497_153)
  })

  it('与设置滑块按相同步长归一范围内小数', () => {
    expect(retentionBudgetFromSettings({
      'experimental.tabRetention.ttlMinutes': 2.6,
      'experimental.tabRetention.maxPanels': 1.9,
      'experimental.tabRetention.maxMemoryMB': 19,
    })).toEqual({ ...DEFAULT_BUDGET, ttlMs: 180_000, maxRetainedPanels: 2, maxRetainedBytes: 16 * MiB })
  })
})

describe('PanelRetentionBudget', () => {
  it('异步排空等待保留计数和 LRU，预算放宽时不补淘汰，拒绝才跳过最旧项', () => {
    const answers = new Map<string, boolean | 'pending'>([['a', 'pending'], ['b', true]])
    const events: string[] = []
    const budget = new PanelRetentionBudget({
      config: { ...DEFAULT_BUDGET, enabled: true, ttlMs: 0, maxRetainedPanels: 1 },
      canHibernate: (id) => answers.get(id)!,
      onHibernate: (id) => events.push(id),
    })
    for (const id of ['a', 'b']) budget.register(id, { visible: false, estimatedBytes: MiB })
    expect(events).toEqual([])
    expect(budget.isRetained('a')).toBe(true)
    expect(budget.stats()).toMatchObject({ totalRetainedBytes: 2 * MiB, panels: [
      { id: 'a', state: 'retained', deferredHibernate: true }, { id: 'b', state: 'retained' },
    ] })
    budget.updateConfig({ ...DEFAULT_BUDGET, enabled: true, ttlMs: 0 })
    answers.set('a', true)
    budget.recheck('a')
    expect(events).toEqual([])
    answers.set('a', false)
    budget.updateConfig({ ...DEFAULT_BUDGET, enabled: true, ttlMs: 0, maxRetainedPanels: 1 })
    expect(events).toEqual(['b'])
    expect(budget.isRetained('b')).toBe(false)
  })

  it('可见、保活、休眠三态计数；再次隐藏休眠面板只更新估算，重显才需唤醒', () => {
    const { budget, panel, events, deadlines } = fixture()
    budget.register('a', { visible: true, estimatedBytes: MiB })
    expect(panel('a')).toEqual({
      id: 'a', state: 'visible', estimatedBytes: MiB, hiddenAt: null, deferredHibernate: false,
    })
    budget.markHidden('a', 2 * MiB)
    expect(panel('a')).toMatchObject({ state: 'retained', hiddenAt: 0 })
    expect(budget.stats()).toMatchObject({
      counts: { visible: 0, retained: 1, hibernated: 0 }, totalRetainedBytes: 2 * MiB,
    })
    expect(budget.markVisible('a')).toEqual({ shouldWake: false })
    expect(panel('a')).toMatchObject({ state: 'visible', hiddenAt: null })

    budget.markHidden('a')
    expect(budget.hibernateNow('a')).toBe(true)
    budget.markHidden('a', 3 * MiB)
    expect(panel('a')).toMatchObject({ state: 'hibernated', estimatedBytes: 3 * MiB, hiddenAt: null, deferredHibernate: false })
    expect(events).toEqual([['a', 'manual']])
    expect(budget.stats()).toMatchObject({
      counts: { visible: 0, retained: 0, hibernated: 1 }, totalRetainedBytes: 0,
    })
    expect(budget.markVisible('a')).toEqual({ shouldWake: true })
    expect(budget.markVisible('a')).toEqual({ shouldWake: false })
    expect(budget.stats().counts).toEqual({ visible: 1, retained: 0, hibernated: 0 })
    expect(deadlines()).toEqual([])
  })

  it('只为最近到期项挂一个定时器，再次隐藏刷新期限，重显和注销撤销期限', () => {
    const { budget, hide, advance, deadlines, events } = fixture({ ttlMs: 50 })
    hide('a')
    advance(10)
    hide('b')
    expect(deadlines()).toEqual([50])
    advance(5)
    budget.markHidden('a')
    expect(deadlines()).toEqual([60])
    advance(44)
    expect(events).toEqual([])
    advance(1)
    expect(events).toEqual([['b', 'ttl']])
    expect(deadlines()).toEqual([65])
    budget.markVisible('a')
    expect(deadlines()).toEqual([])
    hide('c')
    expect(deadlines()).toEqual([110])
    budget.unregister('c')
    expect(deadlines()).toEqual([])
  })

  it('受保护项超期后不空转，仍处理后续到期项，解除保护才补休眠', () => {
    const { budget, hide, advance, deadlines, events, protectedIds, panel } = fixture({ ttlMs: 50 })
    protectedIds.add('guarded')
    hide('guarded')
    advance(10)
    hide('free')
    advance(40)
    expect(panel('guarded')).toMatchObject({ state: 'retained', deferredHibernate: true })
    expect(deadlines()).toEqual([60])
    advance(1000)
    expect(events).toEqual([['free', 'ttl']])
    expect(deadlines()).toEqual([])
    protectedIds.delete('guarded')
    budget.recheck('guarded')
    expect(events).toEqual([['free', 'ttl'], ['guarded', 'ttl']])
    expect(panel('guarded')).toMatchObject({ state: 'hibernated', deferredHibernate: false })
    expect(deadlines()).toEqual([])
  })

  it('按实际隐藏顺序淘汰而不是按登记时间或时间戳排序；0 期限不启动定时器', () => {
    const { budget, hide, advance, deadlines, events, panel } = fixture({ maxRetainedPanels: 2 })
    hide('a')
    hide('b')
    budget.markHidden('a') // 同一时刻隐藏多次也必须移到 LRU 尾部
    hide('c')
    expect(events).toEqual([['b', 'panel-limit']])
    advance(600_000)
    expect(panel('a')?.state).toBe('retained')
    expect(panel('c')?.state).toBe('retained')
    expect(deadlines()).toEqual([])
  })

  it('内存预算只算隐藏保活项，更新估算立刻复核但不改变 LRU', () => {
    const { budget, hide, events } = fixture({ maxRetainedBytes: 10 * MiB })
    budget.register('visible', { visible: true, estimatedBytes: 80 * MiB })
    hide('oldest', 2 * MiB)
    hide('newer', 3 * MiB)
    hide('newest', 5 * MiB)
    expect(events).toEqual([])
    budget.updateEstimate('oldest', 4 * MiB)
    expect(events).toEqual([['oldest', 'memory-limit']])
    expect(budget.stats()).toMatchObject({
      counts: { visible: 1, retained: 2, hibernated: 1 }, totalRetainedBytes: 8 * MiB,
    })
  })

  it('空间淘汰跳过并标记受保护的最旧项，预算恢复后复核不多淘汰', () => {
    const { budget, hide, events, protectedIds, panel } = fixture({ maxRetainedPanels: 2 })
    protectedIds.add('oldest')
    hide('oldest')
    hide('next')
    hide('newest')
    expect(events).toEqual([['next', 'panel-limit']])
    expect(panel('oldest')).toMatchObject({ state: 'retained', deferredHibernate: true })
    protectedIds.delete('oldest')
    budget.recheck('oldest')
    expect(panel('oldest')).toMatchObject({ state: 'retained', deferredHibernate: false })
    expect(events).toHaveLength(1)
  })

  it('预算仍超限时，定向复核仍按全局 LRU 补休眠可淘汰项', () => {
    const { budget, hide, events, protectedIds, panel } = fixture({ maxRetainedBytes: 3 * MiB })
    for (const id of ['oldest', 'next', 'newest']) {
      protectedIds.add(id)
      hide(id, 2 * MiB)
    }
    expect(events).toEqual([])
    protectedIds.delete('next')
    protectedIds.delete('newest')
    budget.recheck('newest')
    expect(events).toEqual([['next', 'memory-limit'], ['newest', 'memory-limit']])
    expect(panel('oldest')).toMatchObject({ state: 'retained', deferredHibernate: true })
  })

  it('关闭时立即休眠可休眠项；热开启清理旧延迟但不主动唤醒，热关闭清定时器', () => {
    const { budget, config, hide, events, deadlines, protectedIds, panel, advance } = fixture({ enabled: false, ttlMs: 50 })
    protectedIds.add('guarded')
    hide('guarded')
    hide('initially-off')
    expect(events).toEqual([['initially-off', 'disabled']])
    expect(panel('guarded')).toMatchObject({ state: 'retained', deferredHibernate: true })
    expect(deadlines()).toEqual([])

    advance(20)
    budget.updateConfig({ ...config, enabled: true })
    expect(panel('guarded')).toMatchObject({ state: 'retained', hiddenAt: 0, deferredHibernate: false })
    expect(panel('initially-off')?.state).toBe('hibernated')
    expect(deadlines()).toEqual([50])
    hide('while-on')
    budget.updateConfig(config)
    expect(events).toEqual([['initially-off', 'disabled'], ['while-on', 'disabled']])
    expect(panel('guarded')).toMatchObject({ state: 'retained', deferredHibernate: true })
    expect(deadlines()).toEqual([])
    protectedIds.delete('guarded')
    budget.recheck()
    expect(events.at(-1)).toEqual(['guarded', 'disabled'])
    expect(panel('guarded')?.state).toBe('hibernated')
  })

  it('热收紧先按新期限淘汰，再按数量和空间淘汰；放宽不重建已休眠项', () => {
    const { budget, config, hide, advance, events, deadlines, panel } = fixture({ ttlMs: 100 })
    hide('expired')
    advance(40)
    hide('over-count')
    advance(10)
    hide('over-memory', 3 * MiB)
    advance(10)
    hide('stays')
    budget.updateConfig({ ...config, ttlMs: 50, maxRetainedPanels: 2, maxRetainedBytes: 2 * MiB })
    expect(events).toEqual([['expired', 'ttl'], ['over-count', 'panel-limit'], ['over-memory', 'memory-limit']])
    expect(deadlines()).toEqual([110])
    budget.updateConfig({ ...config, ttlMs: 0 })
    advance(1000)
    expect(deadlines()).toEqual([])
    expect(panel('over-memory')?.state).toBe('hibernated')
    expect(panel('stays')?.state).toBe('retained')
  })

  it('定向复核只补目标面板的关闭休眠，全量复核再处理其余面板', () => {
    const { budget, hide, events, protectedIds } = fixture({ enabled: false })
    for (const id of ['a', 'b']) {
      protectedIds.add(id)
      hide(id)
    }
    protectedIds.clear()
    budget.recheck('b')
    expect(events).toEqual([['b', 'disabled']])
    budget.recheck()
    expect(events).toEqual([['b', 'disabled'], ['a', 'disabled']])
  })

  it('hibernateNow 遵循保护门禁，只处理隐藏保活态并保留显式理由', () => {
    const { budget, hide, events, protectedIds, deadlines } = fixture({ ttlMs: 50 })
    budget.register('visible', { visible: true, estimatedBytes: MiB })
    protectedIds.add('guarded')
    hide('guarded')
    expect(budget.hibernateNow('missing')).toBe(false)
    expect(budget.hibernateNow('visible')).toBe(false)
    expect(budget.hibernateNow('guarded')).toBe(false)
    expect(events).toEqual([])
    expect(deadlines()).toEqual([50])
    protectedIds.delete('guarded')
    expect(budget.hibernateNow('guarded', 'memory-limit')).toBe(true)
    expect(budget.hibernateNow('guarded')).toBe(false)
    expect(events).toEqual([['guarded', 'memory-limit']])
    expect(deadlines()).toEqual([])
  })

  it('回调前已原子进入休眠；同步注销或重显不会重复休眠或被外层覆盖', () => {
    const seen: RetentionPanelSnapshot[] = []
    const { budget, config, hide, events, deadlines, panel } = fixture({ ttlMs: 50 }, (id, reentrant) => {
      seen.push(reentrant.stats().panels.find((entry) => entry.id === id)!)
      expect(reentrant.hibernateNow(id)).toBe(false)
      if (id === 'unregister') reentrant.unregister(id)
      else expect(reentrant.markVisible(id)).toEqual({ shouldWake: true })
    })
    hide('unregister')
    hide('show')
    budget.updateConfig({ ...config, enabled: false })
    expect(seen).toEqual(['unregister', 'show'].map((id) => ({
      id, state: 'hibernated', estimatedBytes: MiB, hiddenAt: null, deferredHibernate: false,
    })))
    expect(events).toEqual([['unregister', 'disabled'], ['show', 'disabled']])
    expect(panel('unregister')).toBeUndefined()
    expect(panel('show')?.state).toBe('visible')
    expect(deadlines()).toEqual([])
  })

  it('stats 返回独立快照，dispose 清理状态和定时器，后续操作静默无害', () => {
    const { budget, config, hide, advance, deadlines, events } = fixture({ ttlMs: 50 })
    hide('a')
    const snapshot = budget.stats()
    snapshot.config.enabled = false
    snapshot.panels[0].estimatedBytes = 0
    expect(budget.stats()).toMatchObject({ config, panels: [{ id: 'a', estimatedBytes: MiB }] })
    expect(deadlines()).toEqual([50])
    budget.dispose()
    budget.dispose()
    hide('a')
    budget.markHidden('a')
    budget.updateEstimate('a', 10)
    budget.updateConfig({ ...config, enabled: false })
    budget.recheck()
    budget.unregister('a')
    expect(budget.markVisible('a')).toEqual({ shouldWake: false })
    expect(budget.hibernateNow('a')).toBe(false)
    advance(500)
    expect(deadlines()).toEqual([])
    expect(events).toEqual([])
    expect(budget.stats()).toEqual({
      config, counts: { visible: 0, retained: 0, hibernated: 0 }, totalRetainedBytes: 0, panels: [],
    })
  })
})
