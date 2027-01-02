// 外观分页：主选项卡切换分类，次级选项卡切换视图。搜索和会话恢复只传视图
// id，由同一份分组表确定两层选中态；保留既有 data-tab 和面板类名。
import { t } from '../shared/i18n'
import { mountSettingsTabs } from './settingsTabs'
import { APPEARANCE_EDITOR_THEME_KEY, type SettingsPayload } from '../shared/settings'
import { typographyStyles } from './editorThemeDom'
import { fontScaleDetail, sampleSize } from './fontScaleDetail'
import type { SettingsPageSection } from './settingsPageView'
import type { EditorThemeSelectionSection } from './editorThemeSettings'
import { CssSnippetSettingsSection } from './cssSnippetSettings'
import { StyleReferenceSection } from './styleReferenceSettings'
import type { ThemeSelectionSection } from './themeSettings'

const APPEARANCE_GROUPS = [
  { id: 'themes', label: 'appearance.tabThemes', tabs: ['editorTheme', 'presets'] },
  { id: 'typography', label: 'appearance.typography', tabs: ['typography'] },
  { id: 'css', label: 'cssSnippets.title', tabs: ['cssSnippets', 'overview', 'detail'] },
] as const
type AppearanceGroup = typeof APPEARANCE_GROUPS[number]
export type AppearanceTab = AppearanceGroup['tabs'][number]

const typographyGroups = [
  { id: 'font', titleKey: 'typography.font', icon: 'editing' },
  { id: 'spacing', titleKey: 'typography.spacing', icon: 'sliders' },
  { id: 'colors', titleKey: 'typography.colors', icon: 'palette' },
] as const

export function routeAppearanceTab(focusEntry?: string): AppearanceTab {
  if (!focusEntry) return 'editorTheme'
  if (focusEntry === APPEARANCE_EDITOR_THEME_KEY) return 'editorTheme'
  if (focusEntry === 'typography' || focusEntry.startsWith('appearance.scale.')) return 'typography'
  if (typographyGroups.some(g => focusEntry.startsWith(`appearance.${g.id}.`))) return 'typography'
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
  readonly details = [fontScaleDetail]
  readonly defsGroups = typographyGroups.map(({ id, titleKey, icon }) => ({
    titleKey, icon, prefixes: [`appearance.${id}.`], target: `.vsidian-type-${id}`,
    headerSelectKey: `appearance.${id}.priority`,
    precise: id === 'font',
  }))
  syncControls?: (settings?: SettingsPayload) => void

  constructor(
    private readonly editorThemes: EditorThemeSelectionSection,
    private readonly themes: ThemeSelectionSection,
    private readonly snippets: CssSnippetSettingsSection,
    private readonly styleRef: StyleReferenceSection,
    private readonly resetTypography?: () => void,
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

  private typographyPanel(): HTMLElement {
    const panel = document.createElement('div')
    panel.className = 'vsidian-appearance-typography'
    const actions = document.createElement('div')
    actions.className = 'vsidian-type-actions'
    actions.textContent = t('typography.hint')
    if (this.resetTypography) {
      const reset = document.createElement('button')
      reset.type = 'button'
      reset.textContent = t('typography.reset')
      reset.addEventListener('click', this.resetTypography)
      actions.append(reset)
    }
    const sample = document.createElement('div')
    sample.className = 'vsidian-type-sample'
    sample.setAttribute('role', 'group')
    sample.setAttribute('aria-label', t('typography.preview'))
    const title = document.createElement('strong')
    title.textContent = t('typography.sampleTitle')
    const topic = document.createElement('b')
    topic.textContent = t('typography.sampleTopic')
    const heading = document.createElement('div')
    heading.append(title, ' · ', topic)
    const code = document.createElement('code')
    code.textContent = t('typography.sampleCode')
    sample.append(heading, t('typography.sampleText'), document.createElement('br'), code)
    panel.append(actions, sample)
    for (const { id } of typographyGroups) {
      const section = document.createElement('div')
      section.className = 'vsidian-type-' + id
      panel.append(section)
    }
    // input 阶段仅预览；change 后由标准设置行保存，失败回显同样刷新样张。
    let saved: SettingsPayload = {}
    this.syncControls = (settings) => {
      if (settings) saved = settings
      const values: SettingsPayload = { ...saved }
      for (const input of panel.querySelectorAll<HTMLInputElement>('input[data-setting-key]')) {
        values[input.dataset.settingKey!] = input.type === 'range' ? Number(input.value) : input.dataset.previewFont ?? input.value
      }
      const style = typographyStyles(values)
      sample.style.fontFamily = style.family
      heading.style.fontFamily = style.heading
      code.style.fontFamily = style.code
      sample.style.fontSize = style.size
      const fallback = values['appearance.font.priority'] === 'fallback'
      title.style.fontSize = sampleSize('h1', style, fallback)
      topic.style.fontSize = sampleSize('h3', style, fallback)
      code.style.fontSize = sampleSize('inlineCode', style, fallback)
      sample.style.lineHeight = style.height
      sample.style.letterSpacing = style.tracking
      title.style.color = style.primary
      topic.style.color = style.secondary
    }
    panel.addEventListener('input', () => this.syncControls?.())
    return panel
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
      // 排版只有一个视图，主选项卡直接控制整张卡片，不重复显示同名次级选项卡。
      if (group.id === 'typography') {
        card.append(this.typographyPanel())
        return { id: group.id, label, panel: card, tabs: group.tabs }
      }
      const tabs = group.tabs.map(id => {
        const panel = document.createElement('div')
        panel.className = views[id].className
        panels.set(id, panel)
        return { id, label: views[id].label, panel }
      })
      const select = mountSettingsTabs<AppearanceTab>(card, 'secondary', label, tabs, id => setTab(id))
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
      for (const group of groups) group.select?.(group === active ? selected : undefined)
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
      this.syncControls = undefined
      disposeEditorThemes?.()
      disposeThemes?.()
      disposeSnippets?.()
      disposeStyleRef?.()
    }
  }
}
