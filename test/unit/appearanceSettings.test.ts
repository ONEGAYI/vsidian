// @vitest-environment jsdom
// 设置页「外观」：主选项卡切换分类，次级选项卡切换视图。搜索与会话恢复
// 沿用原视图 id，一步选中两层。
// 断言落在用户可见层（页签切换后的可见面板与文案、定位高亮），不落纯 DOM
// 存在性（PR #37 教训：样式注入失效时 DOM 存在性照样通过）。
import { describe, it, expect, beforeAll } from 'vitest'
import { installLocale } from '../../src/shared/i18n'
import { zhCn } from '../../src/shared/locales/zh-cn'
import { isHostToWebview } from '../../src/shared/protocol'
import { AppearanceSection, routeAppearanceTab } from '../../src/webview/appearanceSettings'
import { EditorThemeSelectionSection } from '../../src/webview/editorThemeSettings'
import { AddonThemesStore, ThemeSelectionSection } from '../../src/webview/themeSettings'
import { CssSnippetSettingsSection } from '../../src/webview/cssSnippetSettings'
import { StyleReferenceSection } from '../../src/webview/styleReferenceSettings'
import {
  STYLE_GUIDE_CATEGORIES,
  STYLE_GUIDE_EN_OVERRIDES,
  STYLE_GUIDE_ENTRIES,
  STYLE_GUIDE_VARIABLE_ALIASES,
  STYLE_GUIDE_VERSION,
} from '../../src/webview/styleGuideData'
import type { StyleReferenceDataPayload } from '../../src/shared/protocol'

const FIXTURE_STYLE_DATA: StyleReferenceDataPayload = {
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

/** 组合装配：snippets + styleRef → 外观分页；返回句柄供用例注入与断言 */
function makeAppearance(focusEntry?: string, withStyleData = true) {
  const sent: unknown[] = []
  const bridge = { postMessage: (m: unknown) => { sent.push(m) } }
  const editorThemes = new EditorThemeSelectionSection(bridge)
  const snippets = new CssSnippetSettingsSection(bridge)
  const styleRef = new StyleReferenceSection(bridge, withStyleData ? FIXTURE_STYLE_DATA : undefined)
  const appearance = new AppearanceSection(
    editorThemes,
    new ThemeSelectionSection(new AddonThemesStore(), { postMessage: () => {} }),
    snippets,
    styleRef,
  )
  const parent = document.createElement('div')
  const dispose = appearance.mount(parent, focusEntry)
  return { appearance, editorThemes, snippets, styleRef, parent, sent, dispose }
}

/** 模拟宿主下发 snippets.state（经协议校验的正式形态，与生产消息同源） */
function pushState(
  section: CssSnippetSettingsSection,
  state: {
    directory: string | null; readError?: boolean; paused?: boolean; version?: number
    entries?: Array<{ name: string; enabled: boolean }>
  },
): void {
  const message = {
    kind: 'snippets.state',
    directory: state.directory,
    readError: state.readError ?? false,
    paused: state.paused ?? false,
    version: state.version ?? 1,
    entries: state.entries ?? [],
  }
  expect(isHostToWebview(message)).toBe(true)
  section.handleHostMessage(message)
}

/** 页签按钮（按 data-tab 定位） */
function tabOf(parent: HTMLElement, id: string): HTMLButtonElement {
  const tab = parent.querySelector<HTMLButtonElement>(`.vsidian-style-ref-tab[data-tab="${id}"]`)
  expect(tab, `页签 ${id} 应已渲染`).toBeTruthy()
  return tab!
}

describe('搜索定位路由（routeAppearanceTab 纯函数）', () => {
  it('按作用类型落页签：无定位与编辑器主题 → 编辑器主题；图表主题 → 图表主题；片段 → CSS 片段；overview → 样式参考；契约条目 → 详细查询', () => {
    expect(routeAppearanceTab(undefined)).toBe('editorTheme')
    expect(routeAppearanceTab('appearance.editorTheme')).toBe('editorTheme')
    expect(routeAppearanceTab('appearance.font.family')).toBe('typography')
    expect(routeAppearanceTab('appearance.spacing.lineHeight')).toBe('typography')
    expect(routeAppearanceTab('appearance.colors.secondary')).toBe('typography')
    expect(routeAppearanceTab('appearance.theme')).toBe('presets')
    expect(routeAppearanceTab('appearance.mermaidTheme')).toBe('presets')
    expect(routeAppearanceTab('directory')).toBe('cssSnippets')
    expect(routeAppearanceTab('snippet:github.css')).toBe('cssSnippets')
    expect(routeAppearanceTab('overview')).toBe('overview')
    expect(routeAppearanceTab('outline-search-hit')).toBe('detail')
    expect(routeAppearanceTab('any-contract-entry')).toBe('detail')
  })
})

function primaryOf(parent: HTMLElement, id: 'themes' | 'typography' | 'css'): HTMLButtonElement {
  return parent.querySelector<HTMLButtonElement>(`[role="tab"][data-primary="${id}"]`)!
}

describe('主选项卡与次级选项卡', () => {
  it('默认主题 → 编辑器；切到 CSS 片段时只显示三个次级选项卡，默认片段管理', () => {
    const { parent } = makeAppearance()
    const visibleTabs = () => [...parent.querySelectorAll<HTMLElement>('[role="tablist"]')]
      .filter(list => !list.closest('[hidden]'))
      .map(list => [...list.querySelectorAll('[role="tab"]')].map(button => button.textContent))
    expect(visibleTabs()).toEqual([['主题', '字体与排版', 'CSS 片段'], ['编辑器', '图表']])
    expect(primaryOf(parent, 'themes').getAttribute('aria-selected')).toBe('true')
    expect(primaryOf(parent, 'css').getAttribute('aria-selected')).toBe('false')
    for (const button of parent.querySelectorAll('[role="tab"]')) {
      const panel = parent.querySelector(`[id="${button.getAttribute('aria-controls')}"]`)!
      expect(panel.getAttribute('role')).toBe('tabpanel')
      expect(panel.getAttribute('aria-labelledby')).toBe(button.id)
    }
    expect(tabOf(parent, 'editorTheme').getAttribute('aria-selected')).toBe('true')
    expect(tabOf(parent, 'presets').getAttribute('aria-selected')).toBe('false')
    expect(tabOf(parent, 'cssSnippets').getAttribute('aria-selected')).toBe('false')
    expect(tabOf(parent, 'overview').getAttribute('aria-selected')).toBe('false')
    expect(tabOf(parent, 'detail').getAttribute('aria-selected')).toBe('false')
    expect(parent.querySelector('[role="tablist"]')!.getAttribute('aria-label')).toBe(zhCn['appearance.title'])
    // 可见面板：编辑器主题默认展示；其余隐藏
    expect(parent.querySelector('.vsidian-appearance-editor-theme')!.hasAttribute('hidden')).toBe(false)
    expect(parent.querySelector('.vsidian-appearance-presets')!.hasAttribute('hidden')).toBe(true)
    expect(parent.querySelector('.vsidian-appearance-snippets')!.hasAttribute('hidden')).toBe(true)
    expect(parent.querySelector('.vsidian-style-ref-overview')!.hasAttribute('hidden')).toBe(true)
    expect(parent.querySelector('.vsidian-style-ref-detail')!.hasAttribute('hidden')).toBe(true)
    primaryOf(parent, 'typography').click()
    expect(visibleTabs()).toEqual([['主题', '字体与排版', 'CSS 片段']])
    expect(parent.querySelector('.vsidian-appearance-typography')!.closest('[hidden]')).toBeNull()
    // 切到 CSS 片段页签可见目录行与动作按钮
    primaryOf(parent, 'css').click()
    expect(visibleTabs()).toEqual([['主题', '字体与排版', 'CSS 片段'], ['片段管理', '变量对照', '样式查询']])
    expect(primaryOf(parent, 'css').getAttribute('aria-selected')).toBe('true')
    expect(tabOf(parent, 'cssSnippets').getAttribute('aria-selected')).toBe('true')
    expect(parent.querySelector('.vsidian-appearance-snippets')!.hasAttribute('hidden')).toBe(false)
    expect(parent.querySelector('.vsidian-css-snippets-actions')!.textContent)
      .toContain(zhCn['cssSnippets.chooseDirectory'])
  })

  it('进入片段管理不拉取样式数据，首次打开变量对照才请求', () => {
    const { parent, sent } = makeAppearance(undefined, false)
    primaryOf(parent, 'css').click()
    expect(sent).toEqual([])
    tabOf(parent, 'overview').click()
    expect(sent).toEqual([{ kind: 'styleRef.get', includeEn: false }])
  })

  it('切到变量对照：总表可见（版本说明 + 变量别名总表），切回片段管理恢复', () => {
    const { parent } = makeAppearance()
    primaryOf(parent, 'css').click()
    tabOf(parent, 'overview').click()
    const overview = parent.querySelector('.vsidian-style-ref-overview')!
    expect(overview.hasAttribute('hidden')).toBe(false)
    expect(overview.textContent)
      .toContain(zhCn['styleRef.versionNote'].replace('{version}', STYLE_GUIDE_VERSION))
    expect(overview.querySelector('.vsidian-style-ref-vars tbody tr')).toBeTruthy()
    expect(parent.querySelector('.vsidian-style-ref-detail')!.hasAttribute('hidden')).toBe(true)
    expect(parent.querySelector('.vsidian-appearance-snippets')!.hasAttribute('hidden')).toBe(true)
    tabOf(parent, 'cssSnippets').click()
    expect(parent.querySelector('.vsidian-appearance-snippets')!.hasAttribute('hidden')).toBe(false)
    expect(overview.hasAttribute('hidden')).toBe(true)
  })

  it('切到样式查询：查询布局可见（类目栏 + 过滤搜索），总表隐藏；往返分类记住各自视图', () => {
    const { parent } = makeAppearance()
    tabOf(parent, 'presets').click()
    primaryOf(parent, 'css').click()
    tabOf(parent, 'detail').click()
    const detail = parent.querySelector('.vsidian-style-ref-detail')!
    expect(detail.hasAttribute('hidden')).toBe(false)
    expect(detail.querySelector('.vsidian-style-ref-cats')).toBeTruthy()
    expect(detail.querySelector('.vsidian-style-ref-search')).toBeTruthy()
    expect(parent.querySelector('.vsidian-style-ref-overview')!.hasAttribute('hidden')).toBe(true)
    primaryOf(parent, 'themes').click()
    expect(detail.hasAttribute('hidden')).toBe(true)
    expect(tabOf(parent, 'presets').getAttribute('aria-selected')).toBe('true')
    primaryOf(parent, 'css').click()
    expect(detail.hasAttribute('hidden')).toBe(false)
    expect(tabOf(parent, 'detail').getAttribute('aria-selected')).toBe('true')
  })
})

describe('全局搜索 entries 与定位路由', () => {
  it('entries 聚合两子分页：片段目录/文件动态并入 + overview + 契约全部条目', () => {
    const { appearance, snippets } = makeAppearance()
    const ids = () => appearance.entries.map((e) => e.id)
    expect(ids()).toContain('directory')
    expect(ids()).toContain('overview')
    expect(ids()).toContain('outline-search-hit')
    pushState(snippets, { directory: 'D:/x', entries: [{ name: 'a.css', enabled: false }] })
    expect(ids()).toContain('snippet:a.css')
  })

  it('focusEntry=契约条目：默认落 CSS 片段 → 样式查询且条目卡片定位高亮', () => {
    const { parent } = makeAppearance('outline-search-hit')
    expect(primaryOf(parent, 'css').getAttribute('aria-selected')).toBe('true')
    expect(tabOf(parent, 'detail').getAttribute('aria-selected')).toBe('true')
    expect(tabOf(parent, 'cssSnippets').getAttribute('aria-selected')).toBe('false')
    const card = parent.querySelector<HTMLElement>('[data-entry="outline-search-hit"]')
    expect(card, '目标条目卡片应已渲染').toBeTruthy()
    expect(card!.classList.contains('vsidian-settings-item-located')).toBe(true)
    expect(parent.querySelector('.vsidian-style-ref-detail')!.hasAttribute('hidden')).toBe(false)
  })

  it('focusEntry=overview：落样式参考页签（总表可见）', () => {
    const { parent } = makeAppearance('overview')
    expect(tabOf(parent, 'overview').getAttribute('aria-selected')).toBe('true')
    expect(parent.querySelector('.vsidian-style-ref-overview')!.hasAttribute('hidden')).toBe(false)
    expect(parent.querySelector('.vsidian-style-ref-detail')!.hasAttribute('hidden')).toBe(true)
  })

  it('focusEntry=directory：落 CSS 片段页签且目录行定位高亮', () => {
    const { parent } = makeAppearance('directory')
    expect(tabOf(parent, 'cssSnippets').getAttribute('aria-selected')).toBe('true')
    const dirRow = parent.querySelector('.vsidian-css-snippets-directory')!
    expect(parent.querySelector('.vsidian-appearance-snippets')!.hasAttribute('hidden')).toBe(false)
    expect(dirRow.classList.contains('vsidian-settings-item-located')).toBe(true)
    expect(parent.querySelector('.vsidian-style-ref-overview')!.hasAttribute('hidden')).toBe(true)
  })
})

describe('组合接线（snippets.state 直连实例不回归）', () => {
  it('主题页签（原预设主题原位更名）可切换并恢复，主题单选为唯一选择入口', () => {
    const { appearance, parent } = makeAppearance()
    tabOf(parent, 'presets').click()
    expect(parent.querySelector('.vsidian-appearance-presets')!.hasAttribute('hidden')).toBe(false)
    expect(parent.querySelector('.vsidian-appearance-snippets')!.hasAttribute('hidden')).toBe(true)
    expect(appearance.captureState()).toEqual({ tab: 'presets' })
    // 两种主题选择仍只用单选列表，标准设置行只供字体与排版使用。
    expect(appearance.defsGroups.flatMap(group => group.prefixes)).toEqual([
      'appearance.font.', 'appearance.spacing.', 'appearance.colors.',
    ])
    expect(appearance.entries.some((entry) => entry.id === 'appearance.theme')).toBe(true)
    // 页签体为主题单选列表（#535 后内置仅 default，目录主题经 store 推送追加）
    const radios = parent.querySelectorAll<HTMLInputElement>('.vsidian-appearance-presets input[type=radio]')
    expect(radios.length).toBeGreaterThanOrEqual(1)
    expect([...radios].some((r) => r.value === 'default')).toBe(true)
    appearance.restoreState({ tab: 'presets' })
    appearance.mount(parent)
    expect(tabOf(parent, 'presets').getAttribute('aria-selected')).toBe('true')
  })
  it('组合形态下宿主状态推送就地回显：CSS 片段页签体目录与开关更新', () => {
    const { snippets, parent } = makeAppearance()
    pushState(snippets, { directory: 'D:/片段', entries: [{ name: 'a.css', enabled: false }] })
    expect(parent.querySelector('.vsidian-css-snippets-directory-path')?.textContent).toBe('D:/片段')
    expect(parent.querySelectorAll<HTMLInputElement>('input[data-snippet-name]')).toHaveLength(1)
    expect(parent.querySelector<HTMLInputElement>('input[data-snippet-name="a.css"]')!.checked).toBe(false)
  })

  it('卸载清理：dispose 后状态推送不再写入面板（页签体 parent 脱管）', () => {
    const { snippets, parent, dispose } = makeAppearance()
    dispose()
    pushState(snippets, { directory: 'D:/y', entries: [{ name: 'z.css', enabled: true }] })
    expect(parent.querySelector('.vsidian-css-snippets-directory-path')?.textContent)
      .toBe(zhCn['cssSnippets.noDirectory'])
    expect(parent.querySelectorAll('input[data-snippet-name]')).toHaveLength(0)
  })
})

describe('会话内恢复：页签选择经 state 载荷 capture/restore', () => {
  it('captureState 记录当前页签；restoreState 在 mount 前应用（重载后页签还原）', () => {
    const first = makeAppearance()
    primaryOf(first.parent, 'css').click()
    tabOf(first.parent, 'overview').click()
    expect(first.appearance.captureState!()).toEqual({ tab: 'overview' })
    // 面板重载：同一实例全新 mount（restore 先于 mount，selectSection 链路时序）
    first.appearance.restoreState!({ tab: 'detail' })
    const second = document.createElement('div')
    document.body.append(second)
    first.appearance.mount(second)
    expect(primaryOf(second, 'css').getAttribute('aria-selected')).toBe('true')
    expect(tabOf(second, 'detail').getAttribute('aria-selected')).toBe('true')
    expect(second.querySelector('.vsidian-style-ref-detail')!.hasAttribute('hidden')).toBe(false)
    second.remove()
    first.dispose()
  })

  it('restoreState 形态不符整条忽略（未知页签 id / 非对象载荷不落地）', () => {
    const { appearance } = makeAppearance()
    appearance.restoreState!('overview')
    appearance.restoreState!({ tab: 'nonsense' })
    appearance.restoreState!({ tab: 3 })
    expect(appearance.captureState!()).toEqual({ tab: 'editorTheme' })
  })

  it('显式定位优先于恢复：mount 带 focusEntry 时按路由落页签，不按 activeTab', () => {
    const { appearance } = makeAppearance()
    appearance.restoreState!({ tab: 'detail' })
    const parent = document.createElement('div')
    document.body.append(parent)
    appearance.mount(parent, 'overview')
    expect(tabOf(parent, 'overview').getAttribute('aria-selected')).toBe('true')
    parent.remove()
  })

  it('setStateSink：页签切换经 sink 通知（视图据此重报 uiState 携带 state）', () => {
    const { appearance, parent } = makeAppearance()
    const calls: unknown[] = []
    appearance.setStateSink?.(() => calls.push(1))
    primaryOf(parent, 'css').click()
    expect(calls.length).toBe(1)
    tabOf(parent, 'overview').click()
    expect(calls.length).toBe(2)
  })
})
