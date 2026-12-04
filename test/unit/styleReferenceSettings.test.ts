// 设置页「样式参考」分页契约（#132/#145）：离线渲染生成数据模块
// （styleGuideData.ts ← scripts/genStyleGuide.mjs ← src/shared/styleContract.ts），
// 钉住：#145 小类分栏（类目栏含域分组与计数）、分页（每页 15 条、页码导航、
// 类目切换重置）、跨类目聚合搜索（来源类目标注）、支持等级过滤、
// focusEntry 跳页定位、导出按钮经消息桥请求宿主。
// #155 小改：总分页签（总表/详细查询，aria-selected 单选，focusEntry 路由）
// 与「直接兼容」说明 callout 形态。
// UI 文案经 t()；条目内容为文档数据。
// @vitest-environment jsdom
import { describe, expect, it, beforeAll } from 'vitest'
import { installLocale } from '../../src/shared/i18n'
import { en } from '../../src/shared/locales/en'
import { zhCn } from '../../src/shared/locales/zh-cn'
import { StyleReferenceSection, categoryEntryCounts } from '../../src/webview/styleReferenceSettings'
import {
  STYLE_GUIDE_CATEGORIES,
  STYLE_GUIDE_EN_OVERRIDES,
  STYLE_GUIDE_ENTRIES,
  STYLE_GUIDE_VARIABLE_ALIASES,
  STYLE_GUIDE_VERSION,
} from '../../src/webview/styleGuideData'
import type { StyleReferenceDataPayload } from '../../src/shared/protocol'

const FIXTURE_DATA: StyleReferenceDataPayload = {
  version: STYLE_GUIDE_VERSION,
  variableAliases: STYLE_GUIDE_VARIABLE_ALIASES,
  categories: STYLE_GUIDE_CATEGORIES,
  entries: STYLE_GUIDE_ENTRIES,
  enOverrides: STYLE_GUIDE_EN_OVERRIDES,
  hasEnOverrides: true,
}

beforeAll(() => {
  installLocale('zh-cn', zhCn)
})

interface Sent { messages: unknown[] }

function mount(focusEntry?: string): { parent: HTMLElement; section: StyleReferenceSection; sent: Sent } {
  const parent = document.createElement('div')
  const sent: Sent = { messages: [] }
  const section = new StyleReferenceSection({ postMessage: (message) => sent.messages.push(message) }, FIXTURE_DATA)
  section.mount(parent, focusEntry)
  return { parent, section, sent }
}

function cardIds(parent: HTMLElement): string[] {
  return [...parent.querySelectorAll('.vsidian-style-ref-entry')].map((el) => (el as HTMLElement).dataset['entry']!)
}

function catButton(parent: HTMLElement, categoryId: string): HTMLButtonElement {
  const button = parent.querySelector<HTMLButtonElement>(`.vsidian-style-ref-cat[data-category="${categoryId}"]`)
  expect(button, `类目按钮 ${categoryId}`).toBeTruthy()
  return button!
}

describe('样式参考分页（#145 小类分栏与分页）', () => {
  it('挂载即渲染：版本说明、变量别名总表、类目栏（域分组 + 计数）与默认类目首页', () => {
    const { parent } = mount()
    expect(parent.textContent).toContain(STYLE_GUIDE_VERSION)
    expect(parent.querySelectorAll('.vsidian-style-ref-vars tbody tr').length).toBeGreaterThanOrEqual(12)
    // 类目栏：两域分组标题 + 全部类目按钮 + 计数与实际条目数一致
    expect(parent.querySelectorAll('.vsidian-style-ref-cats-domain').length).toBe(2)
    const counts = categoryEntryCounts(STYLE_GUIDE_ENTRIES)
    const buttons = parent.querySelectorAll<HTMLButtonElement>('.vsidian-style-ref-cat')
    expect(buttons.length).toBe(STYLE_GUIDE_CATEGORIES.length)
    for (const button of buttons) {
      const id = button.dataset['category']!
      expect(button.querySelector('.vsidian-style-ref-cat-count')!.textContent).toBe(String(counts.get(id)))
    }
    expect([...counts.values()].reduce((a, b) => a + b, 0)).toBe(STYLE_GUIDE_ENTRIES.length)
    // 默认选中首个类目（content 域 order 1）：其条目渲染且不超过每页上限
    const firstCat = STYLE_GUIDE_CATEGORIES.find((c) => c.domain === 'content' && c.order === 1)!
    expect(catButton(parent, firstCat.id).getAttribute('aria-current')).toBe('true')
    const ids = cardIds(parent)
    expect(ids.length).toBe(Math.min(15, counts.get(firstCat.id)!))
    // 卡片内容不空洞：direct 条目含别名承诺与示例
    const strongCard = parent.querySelector('[data-entry="inline-strong"]')
    if (ids.includes('inline-strong')) {
      expect(strongCard!.textContent).toContain('cm-strong')
      expect(strongCard!.querySelector('pre code')?.textContent).toContain('.cm-strong')
    }
  })

  it('类目切换渲染该类目条目并重置到第一页；大纲类目分页导航可用', () => {
    const { parent } = mount()
    const outline = catButton(parent, 'outline')
    outline.click()
    let ids = cardIds(parent)
    expect(ids.length).toBe(15)
    expect(ids.every((id) => STYLE_GUIDE_ENTRIES.find((e) => e.id === id)!.category === 'outline')).toBe(true)
    expect(outline.getAttribute('aria-current')).toBe('true')
    // 19 条 → 2 页：指示「第 1 / 2 页」，下一页切换内容变化，上一页在首页禁用
    expect(parent.querySelector('.vsidian-style-ref-page-indicator')!.textContent).toBe('第 1 / 2 页')
    expect(parent.querySelector<HTMLButtonElement>('.vsidian-style-ref-pager button')!.disabled).toBe(true)
    parent.querySelectorAll<HTMLButtonElement>('.vsidian-style-ref-pager button')[1]!.click()
    // 翻页后 pager 由 render 重建，重新查询断言
    ids = cardIds(parent)
    expect(ids.length).toBe(4)
    expect(parent.querySelector('.vsidian-style-ref-page-indicator')!.textContent).toBe('第 2 / 2 页')
    expect(parent.querySelector<HTMLButtonElement>('.vsidian-style-ref-pager button')!.disabled).toBe(false)
    expect(parent.querySelectorAll<HTMLButtonElement>('.vsidian-style-ref-pager button')[1]!.disabled).toBe(true)
    // 切换到小类目（单页）：分页导航收起、页码重置（toolbar-banner 8 条 =
    // toolbar / toolbar-refresh / view-toggle / mode-body / suspend-banner /
    // addon-toolbar-slot / addon-panel-dock（#360 T11）与
    // mode-toggle 历史条）
    catButton(parent, 'toolbar-banner').click()
    expect(cardIds(parent).length).toBe(8)
    expect(parent.querySelector('.vsidian-style-ref-pager')!.children.length).toBe(0)
  })

  it('支持等级过滤在当前类目内生效', () => {
    const { parent } = mount()
    catButton(parent, 'heading').click()
    const supportSel = parent.querySelector<HTMLSelectElement>('select[aria-label="按支持等级筛选"]')!
    supportSel.value = 'none'
    supportSel.dispatchEvent(new Event('change'))
    const ids = cardIds(parent)
    expect(ids.length).toBe(
      STYLE_GUIDE_ENTRIES.filter((e) => e.category === 'heading' && e.obsidian.support === 'none').length,
    )
  })

  it('文本搜索跨类目聚合：命中计数、来源类目标注、等级过滤仍生效', () => {
    const { parent } = mount()
    const search = parent.querySelector<HTMLInputElement>('input[aria-label="搜索条目（ID / 选择器 / 用途）"]')!
    search.value = 'wikilink'
    search.dispatchEvent(new Event('input'))
    let ids = cardIds(parent)
    expect(ids).toContain('live-wikilink')
    expect(ids).toContain('reading-wikilink')
    // 跨类目标注（live-wikilink 属 link-image-wikilink 类目；命中数与全集一致）
    expect(parent.querySelector('[data-entry="live-wikilink"] .vsidian-style-ref-cat-chip')!.textContent)
      .toBe(zhCn['styleRef.category.linkImageWikilink'])
    const expected = STYLE_GUIDE_ENTRIES.filter((e) =>
      `${e.id} ${e.target} ${e.purpose}`.toLowerCase().includes('wikilink')).length
    expect(parent.querySelector('.vsidian-style-ref-search-count')!.textContent)
      .toBe(`全部类目命中 ${expected} 条`)
    // 搜索结果分页：上一页/下一页按聚合全集计算
    // 等级过滤叠加
    const supportSel = parent.querySelector<HTMLSelectElement>('select[aria-label="按支持等级筛选"]')!
    supportSel.value = 'direct'
    supportSel.dispatchEvent(new Event('change'))
    ids = cardIds(parent)
    const expectedDirect = STYLE_GUIDE_ENTRIES.filter((e) =>
      `${e.id} ${e.target} ${e.purpose}`.toLowerCase().includes('wikilink') && e.obsidian.support === 'direct').length
    expect(ids.length + (parent.querySelector('.vsidian-style-ref-page-indicator') ? 0 : 0))
      .toBe(Math.min(15, expectedDirect))
  })

  it('无命中显示空态；focusEntry 定位跨页目标（跳到所在类目与页）', () => {
    const { parent } = mount()
    const search = parent.querySelector<HTMLInputElement>('input[aria-label="搜索条目（ID / 选择器 / 用途）"]')!
    search.value = '不存在的词条 xyz'
    search.dispatchEvent(new Event('input'))
    expect(parent.querySelector('.vsidian-settings-empty')!.textContent).toContain('没有条目')

    const parent2 = document.createElement('div')
    const section2 = new StyleReferenceSection({ postMessage: () => undefined }, FIXTURE_DATA)
    // outline-search-hit 落在 outline 类目（19 条）内，跨页目标按类目内序号定位
    const target = STYLE_GUIDE_ENTRIES.find((e) => e.id === 'outline-search-hit')!
    const categorySize = STYLE_GUIDE_ENTRIES.filter((e) => e.category === target.category).length
    const indexInCategory = STYLE_GUIDE_ENTRIES.filter((e) => e.category === target.category).indexOf(target)
    section2.mount(parent2, 'outline-search-hit')
    const el = parent2.querySelector('[data-entry="outline-search-hit"]')
    expect(el).not.toBeNull()
    expect(el!.classList.contains('vsidian-settings-item-located')).toBe(true)
    expect(parent2.querySelector('.vsidian-style-ref-page-indicator')!.textContent)
      .toBe(`第 ${Math.floor(indexInCategory / 15) + 1} / ${Math.ceil(categorySize / 15)} 页`)
  })

  it('导出按钮经消息桥请求宿主（styleRef.export）', () => {
    const { parent, sent } = mount()
    const button = parent.querySelector<HTMLButtonElement>('.vsidian-style-ref-export')!
    expect(button.textContent).toBe(zhCn['styleRef.exportJson'])
    expect(sent.messages.length).toBe(0)
    button.click()
    expect(sent.messages).toEqual([{ kind: 'styleRef.export' }])
  })

  it('全局搜索 entries 覆盖全部条目（设置页搜索可定位）', () => {
    const section = new StyleReferenceSection({ postMessage: () => undefined }, FIXTURE_DATA)
    expect(section.entries.length).toBe(STYLE_GUIDE_ENTRIES.length + 1)
  })
})

describe('总分页签与 callout（#155 小改）', () => {
  it('默认总表页签激活：详细查询面板隐藏，总表含版本说明与别名总表', () => {
    const { parent } = mount()
    const tabs = parent.querySelectorAll<HTMLButtonElement>('.vsidian-style-ref-tab')
    expect([...tabs].map((b) => b.textContent)).toEqual([
      zhCn['styleRef.tabOverview'], zhCn['styleRef.tabDetail'],
    ])
    const [overviewTab, detailTab] = tabs
    expect(overviewTab!.getAttribute('aria-selected')).toBe('true')
    expect(detailTab!.getAttribute('aria-selected')).toBe('false')
    expect(parent.querySelector('[role="tablist"]')!.getAttribute('aria-label'))
      .toBe(zhCn['styleRef.tabNav'])
    // 面板显隐：总表可见（无 hidden），详细查询隐藏但结构在
    expect(parent.querySelector('.vsidian-style-ref-overview')!.hasAttribute('hidden')).toBe(false)
    expect(parent.querySelector('.vsidian-style-ref-detail')!.hasAttribute('hidden')).toBe(true)
    expect(parent.querySelector('.vsidian-style-ref-overview')!.textContent)
      .toContain(zhCn['styleRef.versionNote'].replace('{version}', STYLE_GUIDE_VERSION))
    expect(parent.querySelector('.vsidian-style-ref-overview .vsidian-style-ref-vars tbody tr'))
      .toBeTruthy()
    expect(parent.querySelector('.vsidian-style-ref-detail .vsidian-style-ref-cats')).toBeTruthy()
  })

  it('点击「详细查询」页签切面板：查询布局可见、总表隐藏，aria-selected 单选', () => {
    const { parent } = mount()
    const tabs = parent.querySelectorAll<HTMLButtonElement>('.vsidian-style-ref-tab')
    tabs[1]!.click()
    expect(tabs[1]!.getAttribute('aria-selected')).toBe('true')
    expect(tabs[0]!.getAttribute('aria-selected')).toBe('false')
    expect(parent.querySelector('.vsidian-style-ref-overview')!.hasAttribute('hidden')).toBe(true)
    expect(parent.querySelector('.vsidian-style-ref-detail')!.hasAttribute('hidden')).toBe(false)
    // 切回总表同样生效（两态互斥）
    tabs[0]!.click()
    expect(parent.querySelector('.vsidian-style-ref-overview')!.hasAttribute('hidden')).toBe(false)
    expect(parent.querySelector('.vsidian-style-ref-detail')!.hasAttribute('hidden')).toBe(true)
  })

  it('focusEntry 路由页签：条目定位落详细查询并跳页，overview 落总表', () => {
    const parent2 = document.createElement('div')
    const section2 = new StyleReferenceSection({ postMessage: () => undefined }, FIXTURE_DATA)
    section2.mount(parent2, 'outline-search-hit')
    const tabOf = (root: HTMLElement, id: string) =>
      root.querySelector<HTMLButtonElement>(`.vsidian-style-ref-tab[data-tab="${id}"]`)!
    expect(tabOf(parent2, 'detail').getAttribute('aria-selected')).toBe('true')
    expect(parent2.querySelector('.vsidian-style-ref-detail')!.hasAttribute('hidden')).toBe(false)
    expect(parent2.querySelector('[data-entry="outline-search-hit"]')).not.toBeNull()

    const parent3 = document.createElement('div')
    const section3 = new StyleReferenceSection({ postMessage: () => undefined }, FIXTURE_DATA)
    section3.mount(parent3, 'overview')
    expect(tabOf(parent3, 'overview').getAttribute('aria-selected')).toBe('true')
    expect(parent3.querySelector('.vsidian-style-ref-overview')!.hasAttribute('hidden')).toBe(false)
  })

  it('「直接兼容」说明以 callout 形态呈现（共享 vsidian-settings-callout）', () => {
    const { parent } = mount()
    const bridge = parent.querySelector('.vsidian-style-ref-bridge')!
    expect(bridge.classList.contains('vsidian-settings-callout')).toBe(true)
    expect(bridge.textContent).toBe(zhCn['styleRef.bridgeNote'])
  })
})

describe('按需数据拉取与加载状态', () => {
  it('无初始数据时先渲染加载态并发出 styleRef.get，数据到达后就地重绘并完成延迟 focusEntry 定位', () => {
    const sent: unknown[] = []
    let loadedCallbacks = 0
    const section = new StyleReferenceSection(
      { postMessage: (m) => sent.push(m) },
      undefined,
      () => { loadedCallbacks += 1 },
    )
    const parent = document.createElement('div')
    section.mount(parent, 'outline-search-hit')
    expect(sent).toEqual([{ kind: 'styleRef.get', includeEn: false }])
    expect(parent.textContent).toContain(zhCn['styleRef.loading'])
    expect(section.entries.length).toBe(1)

    section.handleHostMessage({ kind: 'styleRef.data', data: { ...FIXTURE_DATA, enOverrides: {}, hasEnOverrides: false } })
    expect(loadedCallbacks).toBe(1)
    expect(section.entries.length).toBe(STYLE_GUIDE_ENTRIES.length + 1)
    const card = parent.querySelector('[data-entry="outline-search-hit"]')
    expect(card).not.toBeNull()
    expect(card!.classList.contains('vsidian-settings-item-located')).toBe(true)
  })

  it('宿主返回 null 时展示失败提示与重试按钮，点击重试再次请求 styleRef.get', () => {
    const sent: unknown[] = []
    const section = new StyleReferenceSection({ postMessage: (m) => sent.push(m) })
    const parent = document.createElement('div')
    section.mount(parent)
    expect(sent).toHaveLength(1)
    section.handleHostMessage({ kind: 'styleRef.data', data: null })
    expect(parent.textContent).toContain(zhCn['styleRef.loadFailed'])
    const retry = parent.querySelector<HTMLButtonElement>('.vsidian-style-ref-overview button')!
    expect(retry.textContent).toBe(zhCn['styleRef.retry'])
    retry.click()
    expect(sent).toHaveLength(2)
  })

  it('中文缓存后切英文且英文资产持续失败：不自动无限重读，保留中文数据并展示手动重试，重试成功后切为英文', () => {
    const sent: unknown[] = []
    const section = new StyleReferenceSection({ postMessage: (m) => sent.push(m) })
    const parent = document.createElement('div')
    section.mount(parent, 'container-live')
    expect(sent).toEqual([{ kind: 'styleRef.get', includeEn: false }])

    // 1. 中文成功加载（hasEnOverrides=false）
    section.handleHostMessage({ kind: 'styleRef.data', data: { ...FIXTURE_DATA, enOverrides: {}, hasEnOverrides: false } })
    expect(parent.querySelector('[data-entry="container-live"]')?.textContent).toContain('实时预览）视图容器')

    // 2. 切到英文并重新挂载（壳层 applyLocale 重建路径）：自动补拉一次英文覆盖
    installLocale('en', en)
    try {
      section.mount(parent, 'container-live')
      expect(sent).toEqual([
        { kind: 'styleRef.get', includeEn: false },
        { kind: 'styleRef.get', includeEn: true },
      ])

      // 3. 英文资产持久读失败：宿主回 null 后不得触发额外自动重读，保留中文缓存并展示失败提示与手动重试按钮
      section.handleHostMessage({ kind: 'styleRef.data', data: null })
      expect(sent).toHaveLength(2)
      // 再次模拟意外迟到 null 也不触发自动重读
      section.handleHostMessage({ kind: 'styleRef.data', data: null })
      expect(sent).toHaveLength(2)
      const detailBanner = parent.querySelector('.vsidian-style-ref-detail .vsidian-style-ref-load-error')!
      expect(detailBanner).not.toBeNull()
      expect(detailBanner.textContent).toContain(en['styleRef.loadFailed'])
      expect(parent.querySelector('[data-entry="container-live"]')?.textContent).toContain('实时预览）视图容器')

      // 4. 点击手动重试 → 发出一次新请求；宿主成功回传英文覆盖后切为英文且移除失败横幅
      const retry = detailBanner.querySelector<HTMLButtonElement>('button')!
      expect(retry.textContent).toBe(en['styleRef.retry'])
      retry.click()
      expect(sent).toHaveLength(3)
      expect(sent[2]).toEqual({ kind: 'styleRef.get', includeEn: true })

      section.handleHostMessage({ kind: 'styleRef.data', data: FIXTURE_DATA })
      expect(parent.querySelector('.vsidian-style-ref-load-error')).toBeNull()
      expect(parent.querySelector('[data-entry="container-live"]')?.textContent).toContain(
        STYLE_GUIDE_EN_OVERRIDES['container-live']!.purpose!,
      )
    } finally {
      installLocale('zh-cn', zhCn)
    }
  })

  it('首次英文打开仅英文资产失败后切中文：不命中英文失败锁，无需手动重试即自动请求并渲染中文；再切英文仍阻断自动重读', () => {
    const sent: unknown[] = []
    const section = new StyleReferenceSection({ postMessage: (m) => sent.push(m) })
    const parent = document.createElement('div')

    installLocale('en', en)
    try {
      // 1. 首次在英文 UI 下打开，发出 includeEn: true
      section.mount(parent, 'container-live')
      expect(sent).toEqual([{ kind: 'styleRef.get', includeEn: true }])

      // 2. 英文 JSON 损坏导致宿主返回 null：展示失败提示与重试按钮，且不自动无限重读
      section.handleHostMessage({ kind: 'styleRef.data', data: null })
      expect(sent).toHaveLength(1)
      expect(parent.textContent).toContain(en['styleRef.loadFailed'])

      // 3. 切到中文并重新挂载：不得被英文失败锁阻断，直接自动发 includeEn: false
      installLocale('zh-cn', zhCn)
      section.mount(parent, 'container-live')
      expect(sent).toEqual([
        { kind: 'styleRef.get', includeEn: true },
        { kind: 'styleRef.get', includeEn: false },
      ])
      expect(parent.textContent).toContain(zhCn['styleRef.loading'])

      // 4. 宿主返回健康中文基础数据：无需点击重试，直接呈现中文条目
      section.handleHostMessage({ kind: 'styleRef.data', data: { ...FIXTURE_DATA, enOverrides: {}, hasEnOverrides: false } })
      expect(parent.querySelector('[data-entry="container-live"]')?.textContent).toContain('实时预览）视图容器')
      expect(parent.querySelector('.vsidian-style-ref-load-error')).toBeNull()

      // 5. 再切回英文：沿用英文失败锁不自动重读，保留中文并显示手动重试；点重试成功后切英文
      installLocale('en', en)
      section.mount(parent, 'container-live')
      expect(sent).toHaveLength(2)
      const detailBanner = parent.querySelector('.vsidian-style-ref-detail .vsidian-style-ref-load-error')!
      expect(detailBanner).not.toBeNull()
      detailBanner.querySelector<HTMLButtonElement>('button')!.click()
      expect(sent).toHaveLength(3)
      expect(sent[2]).toEqual({ kind: 'styleRef.get', includeEn: true })

      section.handleHostMessage({ kind: 'styleRef.data', data: FIXTURE_DATA })
      expect(parent.querySelector('.vsidian-style-ref-load-error')).toBeNull()
      expect(parent.querySelector('[data-entry="container-live"]')?.textContent).toContain(
        STYLE_GUIDE_EN_OVERRIDES['container-live']!.purpose!,
      )
    } finally {
      installLocale('zh-cn', zhCn)
    }
  })

  it('首次英文请求在途期间切回中文：英文失败响应返回后自动补发中文请求并恢复呈现', () => {
    const sent: unknown[] = []
    const section = new StyleReferenceSection({ postMessage: (m) => sent.push(m) })
    const parent = document.createElement('div')

    installLocale('en', en)
    try {
      section.mount(parent, 'container-live')
      expect(sent).toEqual([{ kind: 'styleRef.get', includeEn: true }])

      // 响应到达前切回中文
      installLocale('zh-cn', zhCn)
      section.mount(parent, 'container-live')
      expect(sent).toHaveLength(1)

      // 英文请求失败返回 null：只记录英文失败，随即自动补发中文请求
      section.handleHostMessage({ kind: 'styleRef.data', data: null })
      expect(sent).toEqual([
        { kind: 'styleRef.get', includeEn: true },
        { kind: 'styleRef.get', includeEn: false },
      ])

      section.handleHostMessage({ kind: 'styleRef.data', data: { ...FIXTURE_DATA, enOverrides: {}, hasEnOverrides: false } })
      expect(parent.querySelector('[data-entry="container-live"]')?.textContent).toContain('实时预览）视图容器')
    } finally {
      installLocale('zh-cn', zhCn)
    }
  })
})
