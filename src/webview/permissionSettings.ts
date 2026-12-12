import { t } from '../shared/i18n'
import { formatConsumerLabel, isPermissionExpansion, type PermissionRow } from '../shared/permissions'
import { isHostToWebview } from '../shared/protocol'
import { groupIcon, type SettingsPageBridge, type SettingsPageSection } from './settingsPageView'

function element<T extends keyof HTMLElementTagNameMap>(tag: T, className: string, text?: string) {
  const el = document.createElement(tag)
  el.className = className
  if (text !== undefined) el.textContent = text
  return el
}

/** 权限不是可同步的设置值。进入本页才按当前宿主拉取，变更只按宿主快照回显。 */
export class PermissionSection implements SettingsPageSection {
  readonly id = 'permissions'
  readonly icon = 'shield'
  readonly bare = true
  get title() { return t('permissions.title') }
  get description() { return t('permissions.description') }
  get entries() {
    return [{ id: this.id, title: this.title, description: [t('permissions.read'), t('permissions.execute')].join(' · ') }]
  }

  private parent?: HTMLElement
  private consumer?: string

  constructor(private readonly bridge: SettingsPageBridge) {}

  mount(parent: HTMLElement, focusEntry?: string): () => void {
    this.parent = parent
    this.consumer = focusEntry?.startsWith('consumer:') ? focusEntry.slice('consumer:'.length) : undefined
    this.bridge.postMessage({ kind: 'permissions.get' })
    return () => { this.parent = undefined }
  }

  handleHostMessage(message: unknown): void {
    const parent = this.parent
    if (!parent || !isHostToWebview(message) || message.kind !== 'permissions.state') return
    const focus = parent.contains(document.activeElement) ? document.activeElement as HTMLElement : undefined
    const focusIndex = Array.from(parent.querySelectorAll('button,select')).findIndex(el => el === focus)
    parent.replaceChildren(element('div', 'vsidian-permissions-host', t('permissions.host', { host: message.host })))
    let located: HTMLElement | undefined
    for (const operation of ['read', 'execute'] as const) {
      const group = element('div', 'vsidian-settings-group')
      const title = element('h3', 'vsidian-settings-group-title')
      title.append(groupIcon(operation === 'read' ? 'openBook' : 'codeblock'), t(`permissions.${operation}`))
      group.append(title)
      const rows = message.records.filter(row => row.operation === operation)
      if (!rows.length) group.append(element('div', 'vsidian-settings-empty',
        t(operation === 'read' ? 'permissions.emptyRead' : 'permissions.emptyExecute')))
      for (const row of rows) {
        const item = this.item(row)
        group.append(item)
        if (!located && row.consumer === this.consumer) located = item
      }
      parent.append(group)
    }
    this.consumer = undefined
    if (located) {
      located.scrollIntoView?.({ block: 'nearest' })
      located.classList.add('vsidian-settings-item-located')
      setTimeout(() => located?.classList.remove('vsidian-settings-item-located'), 1500)
    } else if (focusIndex >= 0) {
      const controls = parent.querySelectorAll<HTMLElement>('button,select')
      controls[Math.min(focusIndex, controls.length - 1)]?.focus({ preventScroll: true })
    }
  }

  private item(row: PermissionRow): HTMLElement {
    const item = element('div', 'vsidian-settings-item vsidian-permission')
    const name = row.consumer === 'builtin.image'
      ? t('permissions.images')
      : (row.consumerLabel ?? formatConsumerLabel(row.consumer))
    item.append(element('div', 'vsidian-settings-item-title', t('permissions.consumer', { name })))
    const details = element('dl', 'vsidian-permission-details')
    details.append(element('dt', '', t('permissions.target.' + row.kind)), element('dd', '', row.target))
    if (row.scopePath) {
      details.append(element('dt', '', t('permissions.source', { scope: t('permissions.scope.' + row.scope) })),
        element('dd', '', row.scopePath))
    } else {
      details.append(element('dt', '', t('permissions.scopeLabel')),
        element('dd', '', t('permissions.scope.' + row.scope)))
    }
    if (row.scope !== 'note') details.append(element('dt', '', t('permissions.original')), element('dd', '', row.source))
    item.append(details)

    const actions = element('div', 'vsidian-permission-actions')
    if (row.options.length) {
      const select = element('select', 'vsidian-settings-select')
      select.setAttribute('aria-label', t('permissions.expand'))
      select.append(new Option(t('permissions.expand'), ''))
      for (const scope of row.options) select.append(new Option(t('permissions.scope.' + scope), scope))
      select.addEventListener('change', () => {
        const scope = select.value
        select.value = ''
        if (isPermissionExpansion(scope)) this.bridge.postMessage({ kind: 'permissions.expand', id: row.id, scope })
      })
      actions.append(select)
    }
    const revoke = element('button', '', t('permissions.revoke'))
    revoke.type = 'button'
    revoke.addEventListener('click', () => this.bridge.postMessage({ kind: 'permissions.revoke', id: row.id }))
    actions.append(revoke)
    item.append(actions)
    return item
  }
}
