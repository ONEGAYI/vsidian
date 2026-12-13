import { t } from '../shared/i18n'
import { formatConsumerLabel, isPermissionExpansion, permissionGroupKey, permissionTargets, type PermissionOperation,
  type PermissionRow, type PermissionSelection } from '../shared/permissions'
import { isHostToWebview } from '../shared/protocol'
import { groupIcon, type SettingsPageBridge, type SettingsPageSection } from './settingsPageView'

function element<T extends keyof HTMLElementTagNameMap>(tag: T, className: string, text?: string) {
  const el = document.createElement(tag)
  el.className = className
  if (text !== undefined) el.textContent = text
  return el
}

function consumerName(row: PermissionRow) {
  return row.consumer === 'builtin.image' ? t('permissions.images') : row.consumerLabel ?? formatConsumerLabel(row.consumer)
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
  private readonly filters = new Map<PermissionOperation, string>()

  constructor(private readonly bridge: SettingsPageBridge) {}

  mount(parent: HTMLElement, focusEntry?: string): () => void {
    this.parent = parent
    this.filters.clear()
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
      const title = element('div', 'vsidian-settings-group-title vsidian-permission-heading')
      const heading = t(`permissions.${operation}`)
      title.append(groupIcon(operation === 'read' ? 'openBook' : 'codeblock'), element('h3', '', heading))
      group.append(title)
      const rows = message.records.filter(row => row.operation === operation)
      if (!rows.length) group.append(element('div', 'vsidian-settings-empty',
        t(operation === 'read' ? 'permissions.emptyRead' : 'permissions.emptyExecute')))
      const consumers = new Map<string, string>()
      const entries = new Map<string, PermissionRow[]>()
      for (const row of rows) {
        consumers.set(row.consumer, consumerName(row))
        const key = permissionGroupKey(row)
        const entry = entries.get(key)
        if (entry) entry.push(row)
        else entries.set(key, [row])
      }
      if (!consumers.has(this.filters.get(operation) ?? '')) this.filters.delete(operation)
      if (rows.length) {
        const filter = element('select', 'vsidian-settings-select vsidian-permission-filter')
        filter.setAttribute('aria-label', t('permissions.filter', { operation: heading }))
        filter.append(new Option(t('permissions.allConsumers'), ''))
        for (const [id, name] of consumers) filter.append(new Option(name, id))
        filter.value = this.filters.get(operation) ?? ''
        title.append(filter)
        const render = () => {
          group.querySelectorAll('.vsidian-permission').forEach(item => item.remove())
          for (const entry of entries.values()) {
            const { consumer } = entry[0]
            if (filter.value && filter.value !== consumer) continue
            const item = this.item(entry)
            group.append(item)
            if (!located && consumer === this.consumer) located = item
          }
        }
        filter.addEventListener('change', () => {
          this.filters.set(operation, filter.value)
          render()
        })
        render()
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

  private item(rows: PermissionRow[]): HTMLElement {
    const row = rows[0]
    const selection: PermissionSelection = rows.length > 1 ? { ids: rows.map(r => r.id) } : { id: row.id }
    const item = element('div', 'vsidian-settings-item vsidian-permission')
    const name = consumerName(row)
    item.append(element('div', 'vsidian-settings-item-title', t('permissions.consumer', { name })))
    const details = element('dl', 'vsidian-permission-details')
    const targets = element('dd', 'vsidian-permission-targets')
    const labels = permissionTargets(rows)
    for (const [index, { id }] of rows.entries()) {
      const target = labels[index]
      const line = element('div', 'vsidian-permission-target')
      line.append(element('span', '', target))
      if (rows.length > 1) {
        const revoke = element('button', '', t('permissions.revoke'))
        revoke.type = 'button'
        revoke.setAttribute('aria-label', t('permissions.revokeProgram', { target }))
        revoke.addEventListener('click', () => this.bridge.postMessage({ kind: 'permissions.revoke', id }))
        line.append(revoke)
      }
      targets.append(line)
    }
    details.append(element('dt', '', t('permissions.target.' + row.kind)), targets)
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
        if (isPermissionExpansion(scope)) this.bridge.postMessage({ kind: 'permissions.expand', ...selection, scope })
      })
      actions.append(select)
    }
    const revoke = element('button', '', t(rows.length > 1 ? 'permissions.revokeGroup' : 'permissions.revoke'))
    revoke.type = 'button'
    revoke.addEventListener('click', () => this.bridge.postMessage({ kind: 'permissions.revoke', ...selection }))
    actions.append(revoke)
    item.append(actions)
    return item
  }
}
