import { resolveAddonBehaviorName } from '../shared/addonBehaviors'
import { currentLocaleLang, t } from '../shared/i18n'
import { isHostToWebview, type HostToWebview } from '../shared/protocol'
import { suggestionRows, type SuggestionChange } from '../shared/suggestionPreferences'
import { captureSectionRebuildAnchor, REBUILD_FOCUS_ATTR, restoreSectionRebuildAnchor } from './sectionRebuildGuard'
import { createReorderHandle, groupIcon, SettingsReorder, type SettingsPageBridge, type SettingsPageSection } from './settingsPageView'

export const SUGGESTIONS_ORDER_ENTRY = 'order'

/** 只提交用户本次变更。保存及失败回弹均以宿主的用途偏好为准。 */
export class SuggestionSettingsSection implements SettingsPageSection {
  readonly id = 'input-suggestions'
  readonly bare = true
  readonly icon = 'suggestions' as const
  get title() { return t('settings.suggestions') }
  get description() { return t('settings.suggestions.description') }
  get entries() {
    return [{
      id: SUGGESTIONS_ORDER_ENTRY,
      title: this.title,
      description: this.description,
      searchAlias: t('settings.suggestions.searchAlias'),
    }]
  }

  private parent?: HTMLElement
  private snapshot?: Extract<HostToWebview, { kind: 'addons.suggestions' }>
  private labels = new Map<string, string>()
  private readonly reorder = new SettingsReorder((order, id) => this.send({ type: 'order', order }, id))
  private rows: ReturnType<typeof suggestionRows> = []

  constructor(private readonly bridge: SettingsPageBridge) {}

  mount(parent: HTMLElement): () => void {
    this.parent = parent
    this.render()
    return () => { this.parent = undefined }
  }

  handleHostMessage(message: unknown): void {
    if (!isHostToWebview(message)) return
    if (message.kind === 'addons.suggestions') {
      this.snapshot = message
      this.rows = suggestionRows(message.entries, message.preferences)
      this.reorder.reconcile(this.rows.map(row => row.purpose), message.orderRequestId, !!message.failed)
    } else if (message.kind === 'addons.state') this.labels = new Map(message.addons.map(a => [a.id, a.label]))
    else return
    this.render()
  }

  private send(change: SuggestionChange, orderRequestId?: string): void {
    this.bridge.postMessage({ kind: 'addons.suggestionsUpdate', change, ...(orderRequestId ? { orderRequestId } : {}) })
  }

  private render(): void {
    const { parent, snapshot } = this
    if (!parent || !snapshot) return
    const anchor = captureSectionRebuildAnchor(parent)
    const rows = this.rows
    const handleFor = createReorderHandle(rows.map(row => row.purpose), this.reorder)
    const group = document.createElement('div')
    group.className = 'vsidian-settings-group'
    const title = document.createElement('h3')
    title.className = 'vsidian-settings-group-title'
    title.append(groupIcon(this.icon), t('settings.suggestions.order'))
    group.append(title)
    rows.forEach(({ purpose, providers, enabled, key }) => {
      const name = purpose === 'wikilink' ? t('settings.suggestions.wikilink') :
        purpose === 'callout' ? t('settings.suggestions.callout') :
          resolveAddonBehaviorName(providers.find(p => p.key === key)!.entry!.name, currentLocaleLang())
      const row = document.createElement('div')
      row.className = 'vsidian-settings-item vsidian-suggestion-row'
      row.dataset.suggestionPurpose = purpose

      const handle = handleFor(row, purpose, name)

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
