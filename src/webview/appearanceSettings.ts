// 外观分页：主选项卡切换分类，次级选项卡切换视图。搜索和会话恢复只传视图
// id，由同一份分组表确定两层选中态；保留既有 data-tab 和面板类名。
import { t } from '../shared/i18n'
import { mountSettingsTabs } from './settingsTabs'
import { APPEARANCE_EDITOR_THEME_KEY } from '../shared/settings'
import type { SettingsPageSection } from './settingsPageView'
import type { EditorThemeSelectionSection } from './editorThemeSettings'
import { CssSnippetSettingsSection } from './cssSnippetSettings'
import { StyleReferenceSection } from './styleReferenceSettings'
import type { ThemeSelectionSection } from './themeSettings'

const APPEARANCE_GROUPS = [
  { id: 'themes', label: 'appearance.tabThemes', tabs: ['editorTheme', 'presets'] },
  { id: 'css', label: 'cssSnippets.title', tabs: ['cssSnippets', 'overview', 'detail'] },
] as const
type AppearanceGroup = typeof APPEARANCE_GROUPS[number]
export type AppearanceTab = AppearanceGroup['tabs'][number]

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
  readonly bare = true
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
  /** 分类间往返时保留上次视图；宿主仍只保存当前视图 id。 */
  private readonly lastTab = new Map<AppearanceGroup['id'], AppearanceTab>()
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
    const match = APPEARANCE_GROUPS.flatMap(group => [...group.tabs]).find(id => id === tab)
    if (match) this.activeTab = match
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

    const views = {
      editorTheme: { label: t('appearance.tabEditor'), className: 'vsidian-appearance-editor-theme' },
      presets: { label: t('appearance.tabDiagrams'), className: 'vsidian-appearance-presets' },
      cssSnippets: { label: t('appearance.tabManage'), className: 'vsidian-appearance-snippets' },
      overview: { label: t('styleRef.tabOverview'), className: 'vsidian-style-ref-overview' },
      detail: { label: t('styleRef.tabDetail'), className: 'vsidian-style-ref-detail' },
    }
    const panels = new Map<AppearanceTab, HTMLElement>()
    const groups = APPEARANCE_GROUPS.map(group => {
      const card = document.createElement('div')
      card.className = 'vsidian-settings-section-content'
      const label = t(group.label)
      const tabs = group.tabs.map(id => {
        const panel = document.createElement('div')
        panel.className = views[id].className
        panels.set(id, panel)
        return { id, label: views[id].label, panel }
      })
      const select = mountSettingsTabs(card, 'secondary', label, tabs, id => setTab(id))
      return { id: group.id, label, panel: card, tabs: group.tabs, select }
    })
    const selectPrimary = mountSettingsTabs(parent, 'primary', this.title, groups, id => {
      const group = groups.find(group => group.id === id)!
      setTab(this.lastTab.get(id) ?? group.tabs[0])
    })

    const setTab = (selected: AppearanceTab): void => {
      if (selected !== 'editorTheme') this.editorThemes.dismissPreview()
      if (selected !== 'presets') this.themes.dismissPreview()
      const active = groups.find(group => group.tabs.some(id => id === selected))!
      selectPrimary(active.id)
      this.lastTab.set(active.id, selected)
      // 隐藏分类内的面板也要标记 hidden，避免样式查询的 :has 误锁主区滚动。
      for (const group of groups) group.select(group === active ? selected : undefined)
      if (selected === 'overview' || selected === 'detail') this.styleRef.ensureLoaded()
      if (this.activeTab !== selected) {
        this.activeTab = selected
        this.stateSink?.()
      }
    }

    const disposeEditorThemes = this.editorThemes.mount(panels.get('editorTheme')!, focusEntry)
    const disposeThemes = this.themes.mount(panels.get('presets')!, focusEntry)
    const disposeSnippets = this.snippets.mount(panels.get('cssSnippets')!, focusEntry)
    const disposeStyleRef = this.styleRef.mountPanels(panels.get('overview')!, panels.get('detail')!, focusEntry, {
      deferLoad: true,
    })
    setTab(tab)
    return () => {
      disposeEditorThemes?.()
      disposeThemes?.()
      disposeSnippets?.()
      disposeStyleRef?.()
    }
  }
}
