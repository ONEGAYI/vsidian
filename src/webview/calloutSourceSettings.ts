import {
  calloutSourceChoices, calloutSourceEntry, type CalloutRegistrySnapshot,
  type CalloutSourceChoice, type RegisteredCallout,
} from '../shared/addonCallouts'
import { t } from '../shared/i18n'
import { decideCalloutIcon } from './calloutIconMount'
import type { SettingsPageDelegateGroup } from './settingsPageView'

/** 显示页展示的是各提供者声明的默认外观，不把某篇笔记的 CSS 带进设置页。 */
function preview(source: RegisteredCallout): HTMLElement {
  const icon = document.createElement('span')
  icon.className = 'vsidian-callout-source-icon'
  icon.setAttribute('aria-hidden', 'true')
  icon.style.color = source.color.includes(',') ? `rgb(${source.color})` : source.color
  // 设置页没有正文 mask；按同一库和净化器取得实体 SVG。
  const value = decideCalloutIcon(source.icon, '')
  const result = value.action === 'inject' ? value : decideCalloutIcon('lucide-pencil', '')
  if (result.action === 'inject') icon.innerHTML = result.svg
  return icon
}

export class CalloutSourceSettings implements SettingsPageDelegateGroup {
  readonly titleKey = 'settings.groupCalloutSources'
  readonly icon = 'callout'
  private labels = new Map<string, string>()
  private choices: CalloutSourceChoice[] = []
  private version = -1
  get ready(): boolean { return this.version >= 0 }
  get visible(): boolean { return this.choices.length > 0 }

  constructor(private readonly select: (id: string, addonId: string) => void) {}

  update(snapshot: CalloutRegistrySnapshot, failed: boolean): boolean {
    if (snapshot.version < this.version || (snapshot.version === this.version && !failed)) return false
    this.version = snapshot.version
    this.choices = calloutSourceChoices(snapshot)
    return true
  }

  updateLabels(addons: readonly { id: string; label: string }[]): boolean {
    const next = new Map(addons.map(addon => [addon.id, addon.label]))
    const changed = this.choices.some(({ sources }) => sources.some(({ addonId }) =>
      this.labels.get(addonId) !== next.get(addonId)))
    this.labels = next
    return changed
  }

  get entries() {
    return this.choices.map(({ current, sources }) => ({
      id: calloutSourceEntry(current.id),
      title: current.id,
      description: [...new Set([t(this.titleKey), ...sources.flatMap(source =>
        [source.nameZh, this.labels.get(source.addonId) || source.addonId]).filter(Boolean)])].join(' · '),
    }))
  }

  mount(parent: HTMLElement, focusEntry?: string): void {
    parent.classList.add('vsidian-callout-sources')
    for (const { current, sources } of this.choices) {
      const entry = calloutSourceEntry(current.id)
      const row = document.createElement('div')
      row.className = 'vsidian-settings-item vsidian-callout-source-row'
      const title = document.createElement('div')
      title.className = 'vsidian-settings-item-title'
      title.id = entry + '-title'
      title.append(preview(current), document.createTextNode(current.id))
      if (current.nameZh) {
        const name = document.createElement('span')
        name.className = 'vsidian-callout-source-name'
        name.textContent = current.nameZh
        title.append(name)
      }
      const names = sources.map(({ addonId }) => this.labels.get(addonId) || addonId)
      // 显示名相同时直接用稳定组件 ID，避免留下两个无法分辨的选项。
      const labels = names.map((name, i) => names.indexOf(name) === names.lastIndexOf(name) ? name : sources[i]!.addonId)
      const picker = sourcePicker(entry, { current, sources }, labels, addonId => this.select(current.id, addonId))
      row.append(title, picker)
      parent.append(row)
      if (focusEntry === entry) {
        row.classList.add('vsidian-settings-item-located')
        picker.querySelector('button')?.focus({ preventScroll: true })
        row.scrollIntoView?.({ block: 'nearest' })
      }
    }
  }
}

/** 收起时只有当前组件。按需挂载预览，键盘浏览不切换来源。 */
function sourcePicker(entry: string, { current, sources }: CalloutSourceChoice,
  labels: readonly string[], select: (addonId: string) => void): HTMLElement {
  const picker = document.createElement('div')
  picker.className = 'vsidian-callout-source-picker'
  const trigger = document.createElement('button')
  trigger.type = 'button'
  trigger.className = 'vsidian-settings-select'
  trigger.id = entry
  trigger.name = entry
  trigger.value = current.addonId
  trigger.setAttribute('aria-labelledby', entry + '-title ' + entry)
  trigger.setAttribute('aria-haspopup', 'menu')
  trigger.setAttribute('aria-expanded', 'false')
  const name = document.createElement('span')
  name.textContent = labels[sources.indexOf(current)]!
  trigger.append(name)
  picker.append(trigger)
  let menu: HTMLElement | undefined

  const close = (restore: boolean): void => {
    // 移除焦点所在行会同步触发 focusout，先解除当前菜单以防重入。
    const closing = menu
    menu = undefined
    trigger.setAttribute('aria-expanded', 'false')
    if (restore) trigger.focus({ preventScroll: true })
    closing?.remove()
  }
  const open = (): void => {
    if (menu) return
    menu = document.createElement('div')
    menu.className = 'vsidian-callout-source-menu'
    menu.setAttribute('role', 'menu')
    menu.setAttribute('aria-labelledby', entry + '-title')
    const items = sources.map((source, i) => {
      const button = document.createElement('button')
      button.type = 'button'
      button.name = entry
      button.value = source.addonId
      button.tabIndex = -1
      button.setAttribute('role', 'menuitemradio')
      button.setAttribute('aria-checked', String(source === current))
      const text = document.createElement('span')
      text.textContent = labels[i]!
      if (source.nameZh) {
        const caption = document.createElement('span')
        caption.className = 'vsidian-callout-source-name'
        caption.textContent = source.nameZh
        text.append(caption)
      }
      button.append(preview(source), text)
      button.addEventListener('click', () => {
        close(true)
        if (source !== current) select(source.addonId)
      })
      return button
    })
    menu.append(...items)
    const rect = trigger.getBoundingClientRect()
    // 窄屏侧栏移至主区上方，视口上缘并非可见滚动口的上缘。
    const host = picker.closest('.vsidian-settings-main')?.getBoundingClientRect()
    const roomAbove = rect.top - (host?.top ?? 0)
    const below = (host?.bottom ?? window.innerHeight) - rect.bottom
    const above = below < 240 && roomAbove > below
    menu.classList.toggle('is-above', above)
    menu.style.maxHeight = `${Math.max(0, Math.min(240, (above ? roomAbove : below) - 12))}px`
    picker.append(menu)
    trigger.setAttribute('aria-expanded', 'true')
    items[sources.indexOf(current)]!.focus()
    menu.addEventListener('keydown', e => {
      const index = items.indexOf(document.activeElement as HTMLButtonElement)
      const target = e.key === 'ArrowDown' ? (index + 1) % items.length
        : e.key === 'ArrowUp' ? (index + items.length - 1) % items.length
        : e.key === 'Home' ? 0 : e.key === 'End' ? items.length - 1 : undefined
      if (target === undefined) return
      e.preventDefault()
      items[target]!.focus()
    })
  }
  trigger.addEventListener('click', () => menu ? close(true) : open())
  trigger.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      open()
    }
  })
  picker.addEventListener('keydown', e => {
    if (menu && (e.key === 'Escape' || e.key === 'Tab')) {
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation() }
      close(true)
    }
  })
  picker.addEventListener('focusout', e => {
    if (menu && !(e.relatedTarget instanceof Node && picker.contains(e.relatedTarget))) close(false)
  })
  return picker
}
