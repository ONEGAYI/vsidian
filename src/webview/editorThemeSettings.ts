// 外观「编辑器主题」页签体：管理内置编辑器视觉主题（appearance.editorTheme）。
// 与「图表主题」（appearance.theme，承载组件渲染主题如 Codex）按作用类型分立，
// 不触碰组件主题目录与公开 API 契约。
//
// 呈现形态（ui-patterns §2.2/§2.3）：外观大卡片内 h3 组头（palette 16px 字形）
// + 组说明句 + 标准 radio 单选行（16px 原生 radio + 名称 + 来源徽章 + 副文案）。
import { onLocaleChanged, t } from '../shared/i18n'
import { isHostToWebview } from '../shared/protocol'
import {
  BUILTIN_EDITOR_THEMES,
  type EditorThemeId,
} from '../shared/editorThemes'
import { applyEditorThemeToDocument, readEditorThemeFromDocument } from './editorThemeDom'
import {
  APPEARANCE_EDITOR_THEME_KEY,
  appearanceEditorThemePatch,
} from '../shared/settings'
import { groupIcon } from './settingsPageView'

export interface EditorThemeSelectionSectionPorts {
  postMessage(message: unknown): void
}

export class EditorThemeSelectionSection {
  private selected: EditorThemeId = readEditorThemeFromDocument()
  private hostElements: HTMLElement[] = []
  private lastFocusEntry: string | undefined

  constructor(private readonly ports: EditorThemeSelectionSectionPorts) {
    onLocaleChanged(() => this.refresh())
  }

  /** 搜索索引条目（外观分页聚合：编辑器主题入口 → 路由到本页签） */
  get entries(): readonly { id: string; title: string; description?: string }[] {
    return [{
      id: APPEARANCE_EDITOR_THEME_KEY,
      title: t('setting.editorTheme.title'),
      description: t('setting.editorTheme.description'),
    }]
  }

  /** 消费宿主设置快照与变更广播，权威回显单选状态并同步设置页根主题属性 */
  handleHostMessage(message: unknown): void {
    if (!isHostToWebview(message)) {
      return
    }
    if (message.kind !== 'settings.snapshot' && message.kind !== 'settings.changed') {
      return
    }
    if (!(APPEARANCE_EDITOR_THEME_KEY in message.values)) {
      return
    }
    const next = applyEditorThemeToDocument(message.values[APPEARANCE_EDITOR_THEME_KEY])
    if (next === this.selected) {
      return
    }
    this.selected = next
    this.syncRadios()
  }

  refresh(): void {
    if (this.hostElements.length === 0) {
      return
    }
    const parent = this.hostElements[0]!.parentElement
    if (!parent) {
      return
    }
    for (const el of this.hostElements) {
      el.remove()
    }
    this.hostElements = []
    parent.append(...this.buildContent(this.lastFocusEntry))
  }

  mount(parent: HTMLElement, focusEntry?: string): () => void {
    parent.replaceChildren()
    this.lastFocusEntry = focusEntry
    const content = this.buildContent(focusEntry)
    parent.append(...content)
    if (focusEntry === APPEARANCE_EDITOR_THEME_KEY) {
      const target = content[0]
      target?.focus?.()
      target?.scrollIntoView?.({ block: 'nearest' })
    }
    return () => {
      this.hostElements = []
      this.lastFocusEntry = undefined
    }
  }

  private syncRadios(): void {
    for (const host of this.hostElements) {
      for (const radio of host.querySelectorAll<HTMLInputElement>('input[type=radio]')) {
        radio.checked = radio.value === this.selected
      }
    }
  }

  private buildContent(focusEntry?: string): HTMLElement[] {
    const focused = focusEntry === APPEARANCE_EDITOR_THEME_KEY
    const group = document.createElement('div')
    group.className = 'vsidian-editor-theme-group'
    const title = document.createElement('h3')
    title.className = 'vsidian-settings-group-title'
    title.append(groupIcon('palette'), document.createTextNode(t('appearance.editorTheme')))
    group.append(title)
    if (focused) {
      group.classList.add('vsidian-theme-group-located')
      group.setAttribute('tabindex', '-1')
    }

    const hint = document.createElement('p')
    hint.className = 'vsidian-addons-group-description'
    hint.textContent = t('appearance.editorTheme.hint')
    group.append(hint)

    const listbox = document.createElement('div')
    listbox.className = 'vsidian-editor-theme-options'
    listbox.setAttribute('role', 'radiogroup')
    listbox.setAttribute('aria-label', t('appearance.editorTheme'))

    for (const spec of BUILTIN_EDITOR_THEMES) {
      const row = document.createElement('label')
      row.className = 'vsidian-editor-theme-option'
      const radio = document.createElement('input')
      radio.type = 'radio'
      radio.name = 'vsidian-appearance-editor-theme'
      radio.value = spec.id
      radio.checked = spec.id === this.selected
      radio.addEventListener('change', () => {
        if (!radio.checked) {
          return
        }
        this.selected = spec.id
        applyEditorThemeToDocument(spec.id)
        this.ports.postMessage({
          kind: 'settings.set',
          values: appearanceEditorThemePatch(spec.id),
        })
      })

      const body = document.createElement('span')
      body.className = 'vsidian-editor-theme-option-body'
      const head = document.createElement('span')
      head.className = 'vsidian-editor-theme-option-head'
      const nameText = document.createElement('span')
      nameText.className = 'vsidian-editor-theme-option-name'
      nameText.textContent = t(spec.titleKey)
      const source = document.createElement('span')
      source.className = 'vsidian-addons-source-badge vsidian-editor-theme-option-source'
      source.textContent = t('appearance.theme.sourceBuiltin')
      head.append(nameText, source)

      const desc = document.createElement('span')
      desc.className = 'vsidian-settings-item-description'
      desc.textContent = t(spec.descriptionKey)
      body.append(head, desc)

      row.append(radio, body)
      listbox.append(row)
    }

    group.append(listbox)
    this.hostElements = [group]
    return this.hostElements
  }
}
