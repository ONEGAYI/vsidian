// 设置页「外观」分页：按作用类型划分为 5 个扁平 pill 页签——
// 1. 编辑器主题（editorTheme）：内置编辑器视觉主题（appearance.editorTheme）
// 2. 图表主题（presets）：代码块与图表渲染主题（appearance.theme，兼容既有
//    data-tab="presets" 与 .vsidian-appearance-presets 定位面及组件主题）
// 3. CSS 片段（cssSnippets）：用户自定义片段（层叠优先级高于内置编辑器主题）
// 4. 样式参考（overview）：公开 CSS 变量与 Obsidian 别名总表
// 5. 详细查询（detail）：按类目查询公开样式契约
//
// 搜索定位路由：按条目归属直达对应页签——无定位（侧栏进入）默认落首签
// 「编辑器主题」；appearance.editorTheme → 编辑器主题；其余 appearance.* →
// 图表主题；directory / snippet:* → CSS 片段；overview → 样式参考；其余契约
// 条目 → 详细查询。
import { t } from '../shared/i18n'
import { APPEARANCE_EDITOR_THEME_KEY } from '../shared/settings'
import type { SettingsPageSection } from './settingsPageView'
import type { EditorThemeSelectionSection } from './editorThemeSettings'
import { CssSnippetSettingsSection } from './cssSnippetSettings'
import { StyleReferenceSection } from './styleReferenceSettings'
import type { ThemeSelectionSection } from './themeSettings'

/** 外观页页签 id（data-tab 值；顺序即呈现顺序，按作用类型从开箱主题到深度定制） */
export type AppearanceTab = 'editorTheme' | 'presets' | 'cssSnippets' | 'overview' | 'detail'

const APPEARANCE_TAB_ORDER: readonly AppearanceTab[] = [
  'editorTheme',
  'presets',
  'cssSnippets',
  'overview',
  'detail',
]

/**
 * 搜索定位路由（纯函数）：focusEntry 按条目归属映射到外观页内页签。
 */
export function routeAppearanceTab(focusEntry?: string): AppearanceTab {
  if (!focusEntry) return 'editorTheme'
  if (focusEntry === APPEARANCE_EDITOR_THEME_KEY) return 'editorTheme'
  if (focusEntry.startsWith('appearance.')) return 'presets'
  if (focusEntry === 'directory' || focusEntry.startsWith('snippet:')) return 'cssSnippets'
  if (focusEntry === 'overview') return 'overview'
  return 'detail'
}

export class AppearanceSection implements SettingsPageSection {
  readonly id = 'appearance'
  readonly icon = 'palette' as const
  get title(): string { return t('appearance.title') }
  get description(): string { return t('appearance.description') }

  constructor(
    private readonly editorThemes: EditorThemeSelectionSection,
    private readonly themes: ThemeSelectionSection,
    private readonly snippets: CssSnippetSettingsSection,
    private readonly styleRef: StyleReferenceSection,
  ) {}

  /** 当前页内页签（会话内恢复）：切页签时记录；无定位时按它呈现 */
  private activeTab: AppearanceTab = 'editorTheme'
  /** 视图注入的输入态变化回调：页签切换时重报 uiState 携带 captureState */
  private stateSink: (() => void) | undefined

  setStateSink(sink: () => void): void {
    this.stateSink = sink
  }

  /** 会话内恢复：捕获当前页签选择 */
  captureState(): unknown {
    return { tab: this.activeTab }
  }

  /** 应用恢复的页签（selectSection 在 mount 前调用）；形态不符整条忽略 */
  restoreState(state: unknown): void {
    if (typeof state !== 'object' || state === null || Array.isArray(state)) return
    const tab = (state as Record<string, unknown>).tab
    if (typeof tab === 'string' && (APPEARANCE_TAB_ORDER as readonly string[]).includes(tab)) {
      this.activeTab = tab as AppearanceTab
    }
  }

  /** 全局搜索索引：按页签作用顺序聚合编辑器主题、图表主题、片段与样式参考条目 */
  get entries() {
    return [
      ...this.editorThemes.entries,
      ...this.themes.entries,
      ...this.snippets.entries,
      ...this.styleRef.entries,
    ]
  }

  /** 设置页顶部搜索输入时按需触发样式参考数据拉取 */
  prepareSearchEntries(): void {
    this.styleRef.ensureLoaded()
  }

  mount(parent: HTMLElement, focusEntry?: string): () => void {
    parent.replaceChildren()
    const tab = focusEntry ? routeAppearanceTab(focusEntry) : this.activeTab

    const tabbar = document.createElement('div')
    tabbar.className = 'vsidian-style-ref-tabs'
    tabbar.setAttribute('role', 'tablist')
    tabbar.setAttribute('aria-label', t('styleRef.tabNav'))

    const editorThemePanel = document.createElement('div')
    editorThemePanel.className = 'vsidian-appearance-editor-theme'
    editorThemePanel.setAttribute('role', 'tabpanel')

    const presetPanel = document.createElement('div')
    presetPanel.className = 'vsidian-appearance-presets'
    presetPanel.setAttribute('role', 'tabpanel')

    const snippetPanel = document.createElement('div')
    snippetPanel.className = 'vsidian-appearance-snippets'
    snippetPanel.setAttribute('role', 'tabpanel')

    const overviewPanel = document.createElement('div')
    overviewPanel.className = 'vsidian-style-ref-overview'
    overviewPanel.setAttribute('role', 'tabpanel')

    const detailPanel = document.createElement('div')
    detailPanel.className = 'vsidian-style-ref-detail'
    detailPanel.setAttribute('role', 'tabpanel')

    const panels: Record<AppearanceTab, HTMLElement> = {
      editorTheme: editorThemePanel,
      presets: presetPanel,
      cssSnippets: snippetPanel,
      overview: overviewPanel,
      detail: detailPanel,
    }
    const tabLabels: Record<AppearanceTab, string> = {
      editorTheme: t('appearance.editorTheme'),
      presets: t('appearance.themes'),
      cssSnippets: t('cssSnippets.title'),
      overview: t('styleRef.tabOverview'),
      detail: t('styleRef.tabDetail'),
    }

    const tabs = new Map<AppearanceTab, HTMLButtonElement>()
    const setTab = (selected: AppearanceTab): void => {
      for (const [id, button] of tabs) {
        button.setAttribute('aria-selected', id === selected ? 'true' : 'false')
      }
      for (const [id, panel] of Object.entries(panels) as Array<[AppearanceTab, HTMLElement]>) {
        panel.toggleAttribute('hidden', id !== selected)
      }
      if (selected === 'overview' || selected === 'detail') {
        this.styleRef.ensureLoaded()
      }
      if (this.activeTab !== selected) {
        this.activeTab = selected
        this.stateSink?.()
      }
    }

    for (const id of APPEARANCE_TAB_ORDER) {
      const button = document.createElement('button')
      button.type = 'button'
      button.className = 'vsidian-style-ref-tab'
      button.dataset['tab'] = id
      button.setAttribute('role', 'tab')
      button.textContent = tabLabels[id]
      button.addEventListener('click', () => setTab(id))
      tabs.set(id, button)
      tabbar.append(button)
    }
    parent.append(tabbar)

    const disposeEditorThemes = this.editorThemes.mount(editorThemePanel, focusEntry)
    const disposeThemes = this.themes.mount(presetPanel, focusEntry)
    const disposeSnippets = this.snippets.mount(snippetPanel, focusEntry)
    const disposeStyleRef = this.styleRef.mountPanels(overviewPanel, detailPanel, focusEntry, {
      deferLoad: tab !== 'overview' && tab !== 'detail',
    })
    parent.append(editorThemePanel, presetPanel, snippetPanel, overviewPanel, detailPanel)
    setTab(tab)
    return () => {
      disposeEditorThemes?.()
      disposeThemes?.()
      disposeSnippets?.()
      disposeStyleRef?.()
    }
  }
}
