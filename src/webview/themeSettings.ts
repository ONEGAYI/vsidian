// 「外观 → 主题 → 图表」灯牌保留 appearance.theme 的单选语义。只读预览与生效选择独立。
import { currentLocaleLang, onLocaleChanged, t } from '../shared/i18n'
import { resolveLocalizedText } from '../shared/localizedText'
import {
  DEFAULT_THEME_ID,
  isAddonThemesStatePayload,
  parseAddonThemeRef,
  type AddonThemesStatePayload,
  type DiagramThemePresentation,
} from '../shared/addonThemes'
import { appearanceThemePatch } from '../shared/settings'
import { groupIcon } from './settingsPageView'
import { darkEditorTheme, readEditorThemeFromDocument } from './editorThemeDom'
import { mermaidThemeConfig } from './mermaidTheme'
import { ThemeTiles, drawThemeBadge } from './themeTiles'

/** 页面级主题目录 store（宿主推送权威；设置页与外观分页共用） */
export class AddonThemesStore {
  private state: AddonThemesStatePayload | null = null
  private addonLabels = new Map<string, string>()
  private readonly listeners = new Set<() => void>()

  /** 宿主 addons.themesState 应用（等值跳过） */
  applyThemesState(payload: unknown): boolean {
    if (!isAddonThemesStatePayload(payload)) {
      return false
    }
    if (this.state?.version === payload.version && themesStateEqual(this.state, payload)) {
      return false
    }
    this.state = payload
    this.notifyChanged()
    return true
  }

  /** addons.state 到达时刷新组件显示名表（来源徽章解析） */
  applyAddonLabels(addons: readonly { id: string; label: string }[]): void {
    let changed = false
    for (const entry of addons) {
      if (this.addonLabels.get(entry.id) !== entry.label) {
        this.addonLabels.set(entry.id, entry.label)
        changed = true
      }
    }
    if (changed) {
      this.notifyChanged()
    }
  }

  snapshot(): AddonThemesStatePayload | null {
    return this.state
  }

  addonLabelOf(addonId: string): string | undefined {
    return this.addonLabels.get(addonId)
  }

  onChanged(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  private notifyChanged(): void {
    for (const listener of [...this.listeners]) {
      listener()
    }
  }
}

function themesStateEqual(a: AddonThemesStatePayload, b: AddonThemesStatePayload): boolean {
  return JSON.stringify([a.themes, a.preferred, a.preferredAvailable]) ===
    JSON.stringify([b.themes, b.preferred, b.preferredAvailable])
}

interface ThemeOption extends DiagramThemePresentation {
  languages?: readonly string[]
  /** 单选值（default / 退役裸词 / themeRef 历史形态） */
  value: string
  /** 显示名（组件主题按页面语言解析） */
  title: string
  /** 来源徽章文本（内置主题标「内置」；组件主题标组件显示名） */
  source: string
  /** 组件主题且不可用（radio 禁用 + 徽章） */
  unavailable: boolean
}

/** 目录 + 首选 → 单选选项集（内置 default 置前，目录按 themeRef 稳定序） */
export function themeOptionsOf(state: AddonThemesStatePayload | null, addonLabelOf: (addonId: string) => string | undefined, locale: string): ThemeOption[] {
  const builtin: ThemeOption[] = [
    { value: DEFAULT_THEME_ID, title: t('setting.theme.defaultOption'), source: t('appearance.theme.sourceBuiltin'), unavailable: false },
  ]
  if (!state) {
    return builtin
  }
  const themed = [...state.themes]
    .sort((a, b) => (a.themeRef < b.themeRef ? -1 : 1))
    .map((theme): ThemeOption => ({
      value: theme.themeRef,
      title: resolveLocalizedText(theme.label, locale) || theme.themeId,
      source: addonLabelOf(theme.addonId) ?? theme.addonId,
      unavailable: !theme.available,
      badge: theme.badge, preview: theme.preview, languages: theme.languages,
    }))
  if (!state.preferredAvailable && !themed.some((theme) => theme.value === state.preferred)) {
    const addonId = parseAddonThemeRef(state.preferred)?.addonId ?? state.preferred
    themed.push({ value: state.preferred, title: state.preferred, source: addonLabelOf(addonId) ?? addonId, unavailable: true })
  }
  return [...builtin, ...themed]
}

export interface ThemeSelectionSectionPorts {
  postMessage(message: unknown): void
}

function diagramBadge(option: ThemeOption): HTMLElement {
  const sample = document.createElement('span')
  sample.dataset.diagramSample = option.value
  sample.setAttribute('aria-hidden', 'true')
  if (option.badge) {
    drawThemeBadge(sample, option.badge)
  } else if (option.preview && 'light' in option.preview) {
    const image = document.createElement('img')
    image.src = darkEditorTheme() ? option.preview.dark : option.preview.light
    image.alt = ''
    sample.append(image)
  } else {
    // 小尺寸图形只画拓扑，不在打开设置时启动 Mermaid 或组件取图。
    const ns = 'http://www.w3.org/2000/svg'
    const svg = document.createElementNS(ns, 'svg')
    svg.setAttribute('viewBox', '0 0 160 48')
    svg.classList.add('vsidian-diagram-glyph')
    const path = (d: string, role: string) => {
      const el = document.createElementNS(ns, 'path')
      el.setAttribute('d', d)
      el.classList.add(role)
      svg.append(el)
    }
    if (option.value === DEFAULT_THEME_ID) {
      path('M37 24H62 M57 20L62 24L57 28 M98 24H123 M118 20L123 24L118 28', 'links')
      path('M8 14H37V34H8Z M123 14H152V34H123Z', 'nodes')
      path('M80 7L98 24L80 41L62 24Z', 'choice')
    } else {
      path('M46 24H70V10H110 M70 24V38H110 M105 6L110 10L105 14 M105 34L110 38L105 42', 'links')
      path('M119 2H139Q147 2 147 10T139 18H119Q111 18 111 10T119 2Z M119 30H139Q147 30 147 38T139 46H119Q111 46 111 38T119 30Z', 'nodes')
      path('M14 13H40Q46 13 46 19V29Q46 35 40 35H14Q8 35 8 29V19Q8 13 14 13Z', 'choice')
    }
    sample.append(svg)
  }
  return sample
}

export class ThemeSelectionSection {
  private readonly tiles = new ThemeTiles('vsidian-diagram-theme-preview')
  private serial = 0
  private pending?: { id: string; finish(svg?: string): void }
  private readonly colors = new MutationObserver(() => this.refresh())

  dismissPreview(): void { this.tiles.dismissPreview() }

  /** 保存拒绝时目录可能完全相同，直接纠正原生 radio，不触发第二次写入。 */
  restoreSelection(preferred: unknown): void {
    if (typeof preferred !== 'string') return
    for (const radio of this.hostElements[0]?.querySelectorAll<HTMLInputElement>('input[type=radio]') ?? []) {
      if (radio.value === preferred) radio.checked = true
    }
  }

  acceptPreview(requestId: string, svg?: string): void {
    if (this.pending?.id === requestId) this.pending.finish(svg)
  }

  private requestSvg(themeRef: string, signal: AbortSignal): Promise<string | undefined> {
    return new Promise(resolve => {
      const id = String(++this.serial)
      const finish = (svg?: string) => {
        if (this.pending?.id !== id) return
        window.clearTimeout(deadline)
        this.pending = undefined
        resolve(svg)
      }
      const deadline = window.setTimeout(() => finish(), 5000)
      this.pending = { id, finish }
      signal.addEventListener('abort', () => finish(), { once: true })
      this.ports.postMessage({ kind: 'addons.diagramPreview', themeRef, requestId: id })
    })
  }

  private async renderPreview(popup: HTMLElement, option: ThemeOption, signal: AbortSignal): Promise<number | undefined> {
    // 外部 SVG 仅作 img 资源，绝不放入设置页 DOM。内置与实际编辑器使用同一 Pele 和主题配置。
    const dark = darkEditorTheme()
    const image = document.createElement('img')
    image.alt = option.title
    if (option.preview && 'light' in option.preview) {
      image.src = dark ? option.preview.dark : option.preview.light
    } else {
      let svg: string | undefined
      if (option.value === DEFAULT_THEME_ID) {
        const url = document.getElementById('app')?.dataset.diagramPreview
        if (!url) return
        const { renderDiagram } = await import(url) as typeof import('./mermaidEntry')
        if (signal.aborted) return
        const config = mermaidThemeConfig(readEditorThemeFromDocument(), dark)
        svg = (await renderDiagram('vsidian-theme-preview', t('appearance.diagramTheme.example'), config)).svg
      } else if (option.preview || option.languages?.includes('mermaid')) {
        svg = await this.requestSvg(option.value, signal)
      }
      if (signal.aborted) return
      if (!svg) {
        const message = document.createElement('p')
        message.textContent = option.preview || option.languages?.includes('mermaid')
          ? t('appearance.diagramTheme.noSample') : t('appearance.diagramTheme.noExport')
        popup.append(message)
        return message.getBoundingClientRect().height
      }
      image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
    }
    await image.decode()
    if (signal.aborted) return
    popup.append(image)
    return image.getBoundingClientRect().height
  }

  private hostElements: HTMLElement[] = []

  constructor(
    private readonly store: AddonThemesStore,
    private readonly ports: ThemeSelectionSectionPorts,
  ) {
    store.onChanged(() => this.refresh())
    // 语言切换后就地重渲染（组件主题显示名按新语言解析——H-U08）
    onLocaleChanged(() => this.refresh())
  }

  /** 目录、宿主明暗或语言切换后重新绘制。 */
  refresh(): void {
    this.dismissPreview()
    if (this.hostElements.length === 0) {
      return
    }
    const parent = this.hostElements[0]!.parentElement
    if (!parent) {
      return
    }
    const focused = parent.contains(document.activeElement)
    for (const el of this.hostElements) {
      el.remove()
    }
    this.hostElements = []
    parent.append(...this.buildContent())
    if (focused) parent.querySelector<HTMLInputElement>('input:checked:not(:disabled)')?.focus({ preventScroll: true })
  }

  /** 搜索索引条目（外观分页聚合：主题设置入口 → 路由到本页签） */
  get entries(): readonly { id: string; title: string; description?: string }[] {
    return [{ id: 'appearance.theme', title: t('setting.theme.title'), description: t('setting.theme.description') }]
  }

  mount(parent: HTMLElement, focusEntry?: string): () => void {
    parent.replaceChildren()
    const content = this.buildContent(focusEntry)
    parent.append(...content)
    this.colors.observe(document.body, { attributes: true, attributeFilter: ['class'] })
    return () => {
      this.colors.disconnect()
      this.dismissPreview()
      this.hostElements = []
    }
  }

  /** 当前选中值（宿主目录权威——装载即拉取 addons.themesGet 必达；
   *  未达时回 default，首拍目录到达后对账重渲染） */
  private preferredValue(): string {
    return this.store.snapshot()?.preferred ?? DEFAULT_THEME_ID
  }

  private buildContent(focusEntry?: string): HTMLElement[] {
    const state = this.store.snapshot()
    const options = themeOptionsOf(state, (id) => this.store.addonLabelOf(id), currentLocaleLang())
    const preferred = this.preferredValue()
    const elements: HTMLElement[] = []
    const focused = focusEntry === 'appearance.theme'

    // 外观大卡片承载组头，不在页签面板内再套卡片。
    const group = document.createElement('div')
    group.className = 'vsidian-theme-group'
    const title = document.createElement('h3')
    title.className = 'vsidian-settings-group-title'
    title.append(groupIcon('codeblock'), document.createTextNode(t('appearance.themes')))
    group.append(title)
    if (focused) {
      group.classList.add('vsidian-theme-group-located')
      group.setAttribute('tabindex', '-1')
    }

    const hint = document.createElement('p')
    hint.className = 'vsidian-addons-group-description'
    hint.textContent = t('appearance.diagramTheme.hint')
    group.append(hint)

    // 首选不可用回落提示（保留首选的回显——不静默换主题；#535 后退役的
    // 退役历史值同样按「未知首选不可用」呈现）
    if (state && state.preferred !== DEFAULT_THEME_ID && !state.preferredAvailable) {
      const callout = document.createElement('p')
      callout.className = 'vsidian-settings-callout vsidian-theme-fallback'
      callout.setAttribute('role', 'note')
      callout.textContent = t('appearance.theme.fallbackNotice')
      group.append(callout)
    }

    // 原生 radio 保留方向键、checked、disabled 语义。
    const listbox = document.createElement('div')
    listbox.className = 'vsidian-theme-options'
    listbox.setAttribute('role', 'radiogroup')
    listbox.setAttribute('aria-label', t('appearance.themes'))
    for (const option of options) {
      const row = document.createElement('label')
      row.className = 'vsidian-theme-option'
      const radio = document.createElement('input')
      radio.type = 'radio'
      radio.name = 'vsidian-appearance-theme'
      radio.value = option.value
      radio.checked = option.value === preferred
      radio.disabled = option.unavailable
      radio.addEventListener('change', () => {
        if (!radio.checked) {
          return
        }
        // 单键写入（新键完整主题身份）——保存回执经
        // settings.changed 回推，目录 preferred 随 themesState 对账
        this.ports.postMessage({ kind: 'settings.set', values: appearanceThemePatch(option.value) })
      })
      const nameText = document.createElement('span')
      nameText.className = 'vsidian-theme-option-name'
      nameText.textContent = option.title
      const source = document.createElement('span')
      source.className = 'vsidian-theme-option-source'
      source.textContent = option.source
      row.append(radio, diagramBadge(option), nameText, source)
      this.tiles.bind(row, radio, {
        name: option.title, render: (popup, signal) => this.renderPreview(popup, option, signal),
      })
      if (option.unavailable) {
        const badge = document.createElement('span')
        badge.className = 'vsidian-addons-source-badge vsidian-theme-option-unavailable'
        badge.textContent = t('appearance.theme.unavailable')
        row.append(badge)
      }
      listbox.append(row)
    }
    group.append(listbox)
    elements.push(group)

    this.hostElements = elements
    return elements
  }
}
