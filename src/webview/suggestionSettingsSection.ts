import { resolveAddonBehaviorName } from '../shared/addonBehaviors'
import { currentLocaleLang, t } from '../shared/i18n'
import { isHostToWebview, type HostToWebview } from '../shared/protocol'
import { suggestionRows, type SuggestionChange } from '../shared/suggestionPreferences'
import { captureSectionRebuildAnchor, REBUILD_FOCUS_ATTR, restoreSectionRebuildAnchor } from './sectionRebuildGuard'
import { groupIcon, type SettingsPageBridge, type SettingsPageSection } from './settingsPageView'

/** 只提交用户本次变更。保存及失败回弹均以宿主的用途偏好为准。 */
export class SuggestionSettingsSection implements SettingsPageSection {
  readonly id = 'input-suggestions'
  readonly bare = true
  readonly icon = 'suggestions' as const
  get title() { return t('settings.suggestions') }
  get description() { return t('settings.suggestions.description') }
  get entries() { return [{ id: 'order', title: this.title, description: this.description }] }

  private parent?: HTMLElement
  private snapshot?: Extract<HostToWebview, { kind: 'addons.suggestions' }>
  private labels = new Map<string, string>()

  constructor(private readonly bridge: SettingsPageBridge) {}

  mount(parent: HTMLElement): () => void {
    this.parent = parent
    this.render()
    return () => { this.parent = undefined }
  }

  handleHostMessage(message: unknown): void {
    if (!isHostToWebview(message)) return
    if (message.kind === 'addons.suggestions') this.snapshot = message
    else if (message.kind === 'addons.state') this.labels = new Map(message.addons.map(a => [a.id, a.label]))
    else return
    this.render()
  }

  private send(change: SuggestionChange): void {
    this.bridge.postMessage({ kind: 'addons.suggestionsUpdate', change })
  }

  private render(): void {
    const { parent, snapshot } = this
    if (!parent || !snapshot) return
    const anchor = captureSectionRebuildAnchor(parent)
    const rows = suggestionRows(snapshot.entries, snapshot.preferences)
    const move = (from: number, to: number) => {
      if (from === to || to < 0 || to >= rows.length) return
      const order = rows.map(row => row.purpose)
      order.splice(to, 0, order.splice(from, 1)[0])
      this.send({ type: 'order', order })
    }
    const group = document.createElement('div')
    group.className = 'vsidian-settings-group'
    const title = document.createElement('h3')
    title.className = 'vsidian-settings-group-title'
    title.append(groupIcon(this.icon), t('settings.suggestions.order'))
    group.append(title)
    let dragging: number | undefined
    let indicator: HTMLElement | undefined
    const clear = () => {
      if (indicator) delete indicator.dataset.drop
      indicator = undefined
    }
    rows.forEach(({ purpose, providers, enabled, key }, index) => {
      const name = purpose === 'wikilink' ? t('settings.suggestions.wikilink') :
        purpose === 'callout' ? t('settings.suggestions.callout') :
          resolveAddonBehaviorName(providers.find(p => p.key === key)!.entry!.name, currentLocaleLang())
      const row = document.createElement('div')
      row.className = 'vsidian-settings-item vsidian-suggestion-row'
      row.dataset.suggestionPurpose = purpose

      const handle = document.createElement('button')
      handle.type = 'button'
      handle.draggable = true
      handle.dataset.tooltip = t('settings.suggestions.move', { name })
      handle.setAttribute('aria-label', handle.dataset.tooltip)
      handle.setAttribute(REBUILD_FOCUS_ATTR, 'move:' + purpose)
      handle.append(groupIcon('grip'))
      handle.addEventListener('keydown', event => {
        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
        event.preventDefault()
        move(index, index + (event.key === 'ArrowDown' ? 1 : -1))
      })
      handle.addEventListener('dragstart', event => {
        dragging = index
        if (event.dataTransfer) {
          event.dataTransfer.effectAllowed = 'move'
          event.dataTransfer.setData('text/plain', name)
        }
      })
      handle.addEventListener('dragend', () => { dragging = undefined; clear() })
      row.addEventListener('dragover', event => {
        if (dragging === undefined) return
        event.preventDefault()
        clear()
        if (dragging === index) return
        indicator = row
        row.dataset.drop = dragging < index ? 'after' : 'before'
      })
      row.addEventListener('drop', event => {
        if (dragging === undefined) return
        event.preventDefault()
        clear()
        move(dragging, index)
        dragging = undefined
      })

      const label = document.createElement('span')
      label.className = 'vsidian-settings-item-title'
      label.textContent = name
      const source = document.createElement('div')
      source.className = 'vsidian-suggestion-provider'
      if (providers.length > 1) {
        const select = document.createElement('select')
        select.className = 'vsidian-settings-select'
        select.setAttribute('aria-label', t('settings.suggestions.provider', { name }))
        select.setAttribute(REBUILD_FOCUS_ATTR, 'source:' + purpose)
        for (const provider of providers) {
          const entry = provider.entry
          const text = entry
            ? resolveAddonBehaviorName(entry.name, currentLocaleLang()) + ' · ' + (this.labels.get(entry.addonId) ?? entry.addonId)
            : t('settings.suggestions.builtin')
          select.add(new Option(text, provider.key))
        }
        select.value = key
        select.addEventListener('change', () => this.send({ type: 'source', purpose, key: select.value }))
        source.append(select)
      } else {
        const owner = providers[0].entry?.addonId
        source.textContent = owner ? this.labels.get(owner) ?? owner : t('settings.suggestions.builtin')
      }
      const toggle = document.createElement('input')
      toggle.type = 'checkbox'
      toggle.className = 'vsidian-settings-checkbox'
      toggle.checked = enabled
      toggle.setAttribute('aria-label', t('settings.suggestions.toggle', { name }))
      toggle.setAttribute(REBUILD_FOCUS_ATTR, 'toggle:' + purpose)
      toggle.addEventListener('change', () => this.send({ type: 'toggle', purpose, enabled: toggle.checked }))
      row.append(handle, label, source, toggle)
      group.append(row)
    })
    if (snapshot.failed) {
      const failure = document.createElement('p')
      failure.setAttribute('role', 'alert')
      failure.textContent = t('settings.suggestions.failed')
      group.append(failure)
    }
    parent.replaceChildren(group)
    restoreSectionRebuildAnchor(parent, anchor)
  }
}
