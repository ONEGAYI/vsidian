// 编辑器主题灯牌：选中才写入设置，预览只在自己的 ShadowRoot 内应用主题。
import { currentLocaleBundle, currentLocaleLang, onLocaleChanged, t } from '../shared/i18n'
import { resolveLocalizedText } from '../shared/localizedText'
import { isHostToWebview } from '../shared/protocol'
import { builtinEditorThemes, normalizeEditorTheme, type EditorThemeEntry, type EditorThemeId } from '../shared/editorThemes'
import {
  applyEditorThemeToDocument, darkEditorTheme, paintEditorTheme, paintThemeTokens, readEditorThemeFromDocument,
} from './editorThemeDom'
import { APPEARANCE_EDITOR_THEME_KEY, appearanceEditorThemePatch } from '../shared/settings'
import { ThemeTiles, drawThemeBadge } from './themeTiles'
import { groupIcon } from './settingsPageView'

export interface EditorThemeSelectionSectionPorts {
  postMessage(message: unknown): void
  catalogChanged?(): void
}

function nameOf(entry: EditorThemeEntry): string {
  return resolveLocalizedText(entry.label, currentLocaleLang())
}

function makeBadge(entry: EditorThemeEntry): HTMLElement {
  const badge = document.createElement('span')
  badge.dataset.themeSample = entry.themeRef
  badge.dataset.themePreset = entry.style.preset
  badge.setAttribute('aria-hidden', 'true')
  const sample = entry.badge ?? {
    heading: t('appearance.editorTheme.sampleHeading'), text: t('appearance.editorTheme.sampleText'),
  }
  drawThemeBadge(badge, sample)
  paintThemeTokens(badge, entry.style, darkEditorTheme())
  return badge
}

async function renderNote(popup: HTMLElement, theme: EditorThemeEntry, signal: AbortSignal): Promise<number | undefined> {
  const assets = document.getElementById('app')?.dataset
  if (!assets?.themePreview || !assets.themeStyles) return
  // 隔离设置页已选配色，默认灯牌只继承 VS Code 注入在 html 上的宿主变量。
  const host = getComputedStyle(document.documentElement)
  for (let i = 0; i < host.length; i++) {
    const key = host.item(i)
    if (key.startsWith('--vscode-')) popup.style.setProperty(key, host.getPropertyValue(key))
    else if (/^--(vt-|h[1-6]-color|code-background|table-background|text-highlight-bg)/.test(key)) popup.style.setProperty(key, 'initial')
  }
  const shadow = popup.attachShadow({ mode: 'open' })
  const css = document.createElement('link')
  css.rel = 'stylesheet'
  css.href = assets.themeStyles
  const ready = new Promise<void>((resolve, reject) => { css.onload = () => resolve(); css.onerror = reject })
  shadow.append(css)
  const [renderer] = await Promise.all([import(assets.themePreview) as Promise<typeof import('./editorThemePreview')>, ready])
  if (signal.aborted) return
  const html = document.createElement('html')
  const body = document.createElement('body')
  body.className = document.body.className
  const app = document.createElement('div')
  app.id = 'app'
  const text = theme.preview ? resolveLocalizedText(theme.preview, currentLocaleLang()) : t('appearance.editorTheme.preview')
  app.append(renderer.renderThemePreview(text, currentLocaleLang(), currentLocaleBundle()))
  body.append(app)
  html.append(body)
  paintEditorTheme(html, body, theme.style)
  body.style.overflow = 'auto'
  body.style.overscrollBehavior = 'contain'
  shadow.append(html)
  return app.firstElementChild!.getBoundingClientRect().height
}

export class EditorThemeSelectionSection {
  private selected: EditorThemeId = readEditorThemeFromDocument()
  private builtins = builtinEditorThemes(t)
  private addons: readonly EditorThemeEntry[] = []
  private group?: HTMLElement
  private readonly tiles = new ThemeTiles('vsidian-editor-theme-preview')
  private lastFocusEntry?: string
  private readonly colors = new MutationObserver(() => {
    this.dismissPreview()
    applyEditorThemeToDocument(this.selected, document, this.addons)
    for (const badge of this.group?.querySelectorAll<HTMLElement>('[data-theme-sample]') ?? []) {
      const entry = this.addons.find(e => e.themeRef === badge.dataset.themeSample)
      if (entry) paintThemeTokens(badge, entry.style, darkEditorTheme())
    }
  })

  constructor(private readonly ports: EditorThemeSelectionSectionPorts) {
    onLocaleChanged(() => {
      this.builtins = builtinEditorThemes(t)
      this.refresh()
    })
    this.colors.observe(document.body, { attributes: true, attributeFilter: ['class'] })
  }

  private get themes(): EditorThemeEntry[] {
    return [...this.builtins, ...this.addons]
  }

  get entries(): readonly { id: string; title: string; description?: string }[] {
    return [{
      id: APPEARANCE_EDITOR_THEME_KEY,
      title: t('setting.editorTheme.title'),
      description: [t('setting.editorTheme.description'), ...this.themes.map(nameOf)].join(' · '),
    }]
  }

  handleHostMessage(message: unknown): void {
    if (!isHostToWebview(message)) return
    if (message.kind === 'addons.editorThemes') {
      if (JSON.stringify(this.addons) === JSON.stringify(message.themes)) return
      this.addons = message.themes
      applyEditorThemeToDocument(this.selected, document, this.addons)
      this.refresh()
      this.ports.catalogChanged?.()
      return
    }
    if (message.kind !== 'settings.snapshot' && message.kind !== 'settings.changed') return
    if (!(APPEARANCE_EDITOR_THEME_KEY in message.values)) return
    const next = normalizeEditorTheme(message.values[APPEARANCE_EDITOR_THEME_KEY])
    applyEditorThemeToDocument(next, document, this.addons)
    if (this.selected === next) return
    this.selected = next
    this.refresh()
  }

  refresh(): void {
    this.dismissPreview()
    if (!this.group?.parentElement) return
    const focused = this.group.contains(document.activeElement)
    const next = this.buildContent()
    this.group.replaceWith(next)
    this.group = next
    if (focused) next.querySelector<HTMLInputElement>('input:checked:not(:disabled)')?.focus({ preventScroll: true })
  }

  mount(parent: HTMLElement, focusEntry?: string): () => void {
    this.lastFocusEntry = focusEntry
    this.group = this.buildContent()
    parent.replaceChildren(this.group)
    if (focusEntry === APPEARANCE_EDITOR_THEME_KEY) {
      this.group.focus()
      this.group.scrollIntoView?.({ block: 'nearest' })
    }
    return () => {
      this.dismissPreview()
      this.group = undefined
    }
  }

  dismissPreview(): void { this.tiles.dismissPreview() }

  private buildContent(): HTMLElement {
    const group = document.createElement('div')
    group.className = 'vsidian-editor-theme-group'
    const title = document.createElement('h3')
    title.className = 'vsidian-settings-group-title'
    title.append(groupIcon('palette'), document.createTextNode(t('appearance.editorTheme')))
    const hint = document.createElement('p')
    hint.className = 'vsidian-addons-group-description'
    hint.textContent = t('appearance.editorTheme.hint')
    group.append(title, hint)
    if (this.lastFocusEntry === APPEARANCE_EDITOR_THEME_KEY) {
      group.classList.add('vsidian-theme-group-located')
      group.tabIndex = -1
    }
    const list = document.createElement('div')
    list.className = 'vsidian-editor-theme-options'
    list.setAttribute('role', 'radiogroup')
    list.setAttribute('aria-label', t('appearance.editorTheme'))
    const themes = this.themes
    const missing = !themes.some(theme => theme.themeRef === this.selected)
    if (missing) {
      hint.textContent = t('appearance.editorTheme.unavailable')
      themes.push({ kind: 'editor', addonId: this.selected.split('/')[0]!, themeId: this.selected,
        themeRef: this.selected, label: this.selected, style: { preset: 'default' } })
    }
    for (const theme of themes) {
      const row = document.createElement('label')
      row.className = 'vsidian-editor-theme-option'
      const radio = document.createElement('input')
      radio.type = 'radio'
      radio.name = 'vsidian-appearance-editor-theme'
      radio.value = theme.themeRef
      radio.checked = this.selected === theme.themeRef
      radio.disabled = missing && radio.checked
      const name = document.createElement('span')
      name.className = 'vsidian-editor-theme-option-name'
      name.textContent = nameOf(theme)
      if (theme.description) radio.setAttribute('aria-description', resolveLocalizedText(theme.description, currentLocaleLang()))
      const sample = makeBadge(theme)
      row.append(radio, sample, name)
      if (theme.addonId) {
        const source = document.createElement('small')
        source.textContent = radio.disabled ? t('appearance.theme.unavailable') : theme.addonId
        row.append(source)
      }
      if (!radio.disabled) {
        this.tiles.bind(row, radio, {
          name: nameOf(theme),
          render: (popup, signal) => renderNote(popup, theme, signal),
        })
        radio.addEventListener('change', () => {
          if (!radio.checked) return
          this.selected = theme.themeRef
          applyEditorThemeToDocument(this.selected, document, this.addons)
          this.ports.postMessage({ kind: 'settings.set', values: appearanceEditorThemePatch(this.selected) })
          if (missing) this.refresh()
        })
      }
      list.append(row)
    }
    group.append(list)
    return group
  }
}
