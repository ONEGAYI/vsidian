import { currentLocaleLang, onLocaleChanged, t } from '../shared/i18n'
import { resolveLocalizedText, type LocalizedText } from '../shared/localizedText'
import { addonPermissionConsumer } from '../shared/permissions'
import type { HostToWebview, WebviewToHost } from '../shared/protocol'
import type { SettingsResourceCommand, SettingsResourceSnapshot } from '../shared/addonSettingsResources'
import { isToolName, type AddonToolState, type ToolCommand, type ToolReply } from '../shared/addonTools'
import { openToolPicker } from './addonToolPicker'
import type {
  AddonExpandableControl, AddonExpandableSetting, AddonPermissionItem, AddonResourceItem,
  AddonSettingStatus, AddonSettingsControl, AddonSettingsControlsFacet, AddonToolResourceItem,
} from '../shared/addonSettingsUi'

const copy = (text: LocalizedText) => resolveLocalizedText(text, currentLocaleLang())
const word = (key: string) => t('addons.control.' + key)

function resourceErrorText(reason: string): string {
  switch (reason) {
    case 'download-failed': return t('addons.control.downloadFailed')
    case 'invalid-package': return t('addons.control.invalidPackage')
    case 'busy': return t('addons.control.busy')
    default: return t('addons.control.failed')
  }
}

function node<T extends keyof HTMLElementTagNameMap>(tag: T, cls: string, text?: string) {
  const el = document.createElement(tag)
  el.className = cls
  if (text !== undefined) el.textContent = text
  return el
}

const paths = {
  ready: 'M5 12l4 4L19 6',
  busy: 'M12 3a9 9 0 1 0 9 9 M12 7v5l4 2',
  warning: 'M12 3L2 20h20Z M12 9v4 M12 16v.3',
  error: 'M6 6l12 12 M18 6L6 18',
  neutral: 'M5 12h14',
}

function paintStatus(element: HTMLElement, { tone, text }: AddonSettingStatus) {
  element.setAttribute('role', 'status')
  element.dataset.tone = tone
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('aria-hidden', 'true')
  const path = document.createElementNS(svg.namespaceURI, 'path')
  path.setAttribute('d', paths[tone])
  svg.append(path)
  element.replaceChildren(svg, node('span', '', copy(text)))
}

/** 行内动作刷新时保留键盘落点（例如「下载」→「取消」→「打开目录」）。 */
function replaceRow(element: HTMLElement, ...children: HTMLElement[]) {
  const focus = document.activeElement
  const action = focus instanceof HTMLElement && element.contains(focus) ? focus.dataset.action : undefined
  element.replaceChildren(...children)
  if (action) {
    const buttons = [...element.querySelectorAll<HTMLElement>('[data-action]:not(:disabled)')]
    const next = buttons.find(el => el.dataset.action === action) ?? buttons[0]
    next?.focus({ preventScroll: true })
  }
}

type ResourceMessage = Extract<HostToWebview, { kind: 'addonSettings.resourceState' | 'addonSettings.toolState' }>
type ResourceRequest = Extract<WebviewToHost, { kind: 'addonSettings.resources' | 'addonSettings.tool' }>

export class AddonSettingsControlsRuntime {
  private readonly pages = new Map<string, PageControls>()
  constructor(
    private readonly post: (message: ResourceRequest) => void,
    private readonly manage: (consumer: string) => void,
  ) {}

  attach(addonId: string, generation: number, fault: (error: unknown) => void): AddonSettingsControlsFacet {
    const page = new PageControls(generation, fault,
      command => this.post({ kind: 'addonSettings.resources', addonId, generation, ...command }),
      (request, command) => this.post({ kind: 'addonSettings.tool', addonId, generation, request, command }),
      () => this.manage(addonPermissionConsumer(addonId)))
    this.pages.set(addonId, page)
    return {
      expandable: options => page.expandable(options),
      status: options => page.status(options),
      toolPicker: true,
      managePermissions: () => {
        if (this.pages.get(addonId) === page) this.manage(addonPermissionConsumer(addonId))
      },
      resource: page.resource.bind(page),
      permission: options => page.permission(options),
    }
  }

  accept(message: ResourceMessage): void {
    const page = this.pages.get(message.addonId)
    if (page?.generation !== message.generation) return
    if (message.kind === 'addonSettings.toolState') page.acceptTool(message.request, message.reply)
    else page.refresh(message.snapshot)
  }

  releaseAddon(addonId: string): void {
    this.pages.get(addonId)?.dispose()
    this.pages.delete(addonId)
  }
}

/** 每次装载一份。控件只观察本页与本代资源，不依赖组件启用状态。 */
class PageControls implements AddonSettingsControlsFacet {
  private readonly painters = new Map<HTMLElement, (resources: boolean) => void>()
  private readonly offLocale = onLocaleChanged(() => {
    for (const paint of this.painters.values()) paint(false)
  })
  private disposed = false
  private subscribed = false
  private snapshot?: SettingsResourceSnapshot
  private toolRequest = 0
  private readonly tools = new Map<number, (reply: ToolReply) => void>()
  private picker?: ReturnType<typeof openToolPicker>

  constructor(
    readonly generation: number,
    private readonly fault: (error: unknown) => void,
    private readonly send: (command: SettingsResourceCommand) => void,
    private readonly sendTool: (request: number, command: ToolCommand) => void,
    private readonly manage: () => void,
  ) {}

  refresh(snapshot: SettingsResourceSnapshot): void {
    this.snapshot = snapshot
    for (const paint of [...this.painters.values()]) paint(true)
  }

  acceptTool(request: number, reply: ToolReply): void {
    const receive = this.tools.get(request)
    this.tools.delete(request)
    receive?.(reply)
  }

  dispose(): void {
    this.disposed = true
    this.picker?.close()
    this.tools.clear()
    this.offLocale()
    this.painters.clear()
  }

  private control<T>(element: HTMLElement, initial: T,
    render: (options: T, resources: boolean) => void): AddonSettingsControl<T> {
    let options = initial
    const paint = (resources: boolean) => {
      if (this.painters.has(element)) render(options, resources)
    }
    if (!this.disposed) this.painters.set(element, paint)
    paint(false)
    return {
      element,
      update: next => { options = next; paint(false) },
      dispose: () => { this.painters.delete(element); element.remove() },
    }
  }

  private invoke(element: HTMLElement, action: () => void): void {
    if (!this.painters.has(element)) return
    try {
      void Promise.resolve(action()).catch(this.fault)
    } catch (error) {
      this.fault(error)
    }
  }

  status(initial: AddonSettingStatus) {
    const el = node('span', 'vsidian-control-status')
    return this.control(el, initial, (options, resources) => {
      if (!resources) paintStatus(el, options)
    })
  }

  expandable(initial: AddonExpandableSetting): AddonExpandableControl {
    const element = node('details', 'vsidian-control-section')
    const summary = node('summary', '')
    const name = node('span', 'vsidian-control-name')
    const status = node('span', 'vsidian-control-status')
    const toggle = node('input', 'vsidian-settings-checkbox')
    toggle.type = 'checkbox'
    toggle.setAttribute('role', 'switch')
    // 原生 summary 承担键盘展开与 V08 定位；状态文案和开关不触发展开。
    status.addEventListener('click', e => e.preventDefault())
    summary.append(name, status, toggle)
    const content = node('div', 'vsidian-control-content')
    element.append(summary, content)
    const handle = this.control(element, initial, (options, resources) => {
      if (resources) return
      const label = copy(options.label)
      name.textContent = label
      summary.setAttribute('aria-label', label)
      status.hidden = !options.status
      if (options.status) paintStatus(status, options.status)
      toggle.hidden = !options.toggle
      if (options.toggle) {
        const model = options.toggle
        toggle.checked = model.checked
        toggle.setAttribute('aria-label', model.label ? copy(model.label) : t('addons.control.enable', { name: label }))
        toggle.onchange = () => this.invoke(element, () => model.onChange(toggle.checked))
      } else toggle.onchange = null
    })
    return { ...handle, element, content }
  }

  private button(element: HTMLElement, key: string, action: () => void, label = word(key)) {
    const button = node('button', key === 'download' ? 'vsidian-addons-primary' : '', label)
    button.type = 'button'
    button.dataset.action = key
    button.addEventListener('click', () => {
      if (element.contains(button)) this.invoke(element, action)
    })
    return button
  }

  permission(initial: AddonPermissionItem) {
    const element = node('div', 'vsidian-control-row')
    return this.control(element, initial, (options, resources) => {
      if (resources) return
      const title = node('div', 'vsidian-control-label', t('permissions.' + options.operation))
      title.append(node('div', 'vsidian-control-detail', t('permissions.source', { scope: copy(options.source) })),
        node('div', 'vsidian-control-detail', t('addons.control.target', { target: copy(options.target) })))
      const status = node('span', 'vsidian-control-status')
      paintStatus(status, options.granted ? { tone: 'ready', text: word('granted') } : { tone: 'neutral', text: word('pending') })
      const actions = node('div', 'vsidian-addons-actions')
      if (options.granted && options.revoke) actions.append(this.button(element, 'revoke', options.revoke, t('permissions.revoke')))
      if (!options.granted && options.request) actions.append(this.button(element, 'request', options.request))
      actions.append(this.button(element, 'manage', this.manage, t('permissions.manage')))
      replaceRow(element, title, status, actions)
    })
  }

  private tool(initial: AddonToolResourceItem) {
    const element = node('div', 'vsidian-control-row')
    let tool: string | undefined
    let state: AddonToolState | undefined
    let error: ToolReply['error']
    // 草稿窗口的识别/保存与工具行的复查互不取消；成功保存才使旧检查过期。
    const pending = { row: 0, picker: 0 }
    let notify = initial.onState
    const reset = () => {
      if (this.picker?.owner === element) this.picker.close()
      this.tools.delete(pending.row)
      state = error = undefined
    }
    const request = (command: ToolCommand, receive: (reply: ToolReply) => void) => {
      const kind = command.action === 'save' || command.action === 'detect' ? 'picker' : 'row'
      this.tools.delete(pending[kind])
      const id = pending[kind] = ++this.toolRequest
      this.tools.set(id, receive)
      this.sendTool(id, command)
    }
    const refresh = (reply: ToolReply) => {
      if (reply.state && reply.state.tool !== tool) return
      state = reply.state
      error = reply.error
      this.painters.get(element)?.(false)
      const callback = notify
      const current = state
      if (current && callback) this.invoke(element, () => callback({ ...current }))
    }
    const row = this.control(element, initial, (options, resources) => {
      if (resources) return
      notify = options.onState
      if (tool !== options.tool) {
        reset()
        tool = options.tool
        if (isToolName(tool)) request({ action: 'check', tool }, refresh)
        else error = 'unknown'
      }
      const name = copy(options.label)
      const title = node('div', 'vsidian-control-label', name)
      const status = node('span', 'vsidian-control-status')
      const actions = node('div', 'vsidian-addons-actions')
      if (options.description) title.append(node('div', 'vsidian-control-detail', copy(options.description)))
      if (state) {
        const current = state
        const location = t(state.remote ? 'addons.control.remote' : 'addons.control.local', { host: state.host })
        title.append(node('div', 'vsidian-control-detail', location))
        if (state.path) title.append(node('div', 'vsidian-control-path', state.path))
        if (state.missingRuntime) {
          title.append(node('div', 'vsidian-control-error vsidian-control-path',
            t('addons.tool.missingRuntime', { file: state.missingRuntime })))
        }
        const tone = state.status === 'available' && !state.missingRuntime ? 'ready' : options.required === false ? 'neutral' : 'warning'
        paintStatus(status, { tone, text: state.missingRuntime ? t('addons.tool.incomplete') : t('addons.tool.' + state.status) })
        actions.append(this.button(element, 'configure', () => {
          this.picker?.close()
          this.picker = openToolPicker(element, name, location, current, request, reply => {
            this.tools.delete(pending.row)
            refresh(reply)
          }, () => {
            this.tools.delete(pending.picker)
            this.picker = undefined
          })
        }))
      } else {
        paintStatus(status, error ? { tone: 'error', text: error === 'unknown' ? t('addons.tool.unknown') : word('failed') }
          : { tone: 'busy', text: word('checking') })
      }
      if ((state || error) && isToolName(options.tool)) {
        actions.append(this.button(element, 'recheck', () => {
          paintStatus(status, { tone: 'busy', text: word('checking') })
          request({ action: 'check', tool: options.tool }, refresh)
        }))
        if (state?.status === 'available') {
          actions.append(this.button(element, 'open', () => request({ action: 'open', tool: options.tool }, refresh)))
        }
      }
      if (state && error) title.append(node('div', 'vsidian-control-error', word('failed')))
      replaceRow(element, title, status, actions)
    })
    return { ...row, dispose: () => { reset(); row.dispose() } }
  }

  resource(initial: AddonToolResourceItem): AddonSettingsControl<AddonToolResourceItem>
  resource(initial: AddonResourceItem): AddonSettingsControl<AddonResourceItem>
  resource(initial: AddonResourceItem | AddonToolResourceItem) {
    if (initial.kind === 'tool' && !('configure' in initial)) return this.tool(initial)
    const element = node('div', 'vsidian-control-row')
    let version: string | undefined
    let resource: string | undefined
    return this.control(element, initial, (options, resources) => {
      if (resources && options.kind !== 'package') return
      const title = node('div', 'vsidian-control-label', copy(options.label))
      if (options.description) title.append(node('div', 'vsidian-control-detail', copy(options.description)))
      const status = node('span', 'vsidian-control-status')
      const actions = node('div', 'vsidian-addons-actions')
      if (options.kind !== 'package') {
        resource = undefined
        paintStatus(status, options.kind === 'tool' ? options.status : { tone: 'ready', text: word('bundled') })
        if (options.kind === 'tool') actions.append(this.button(element, 'configure', options.configure))
        if (options.openDirectory) actions.append(this.button(element, 'open', options.openDirectory))
      } else {
        if (!this.subscribed) {
          this.subscribed = true
          this.send({ action: 'check' })
        }
        const changed = options.resource !== resource
        if (changed) version = undefined
        resource = options.resource
        this.paintPackage(element, title, status, actions, options, version, next => {
          version = next
          this.painters.get(element)?.(false)
        })
        const state = this.snapshot?.state
        const notify = options.onState
        if (state && (changed || resources) && !this.snapshot?.task && notify) {
          // 控件先挂好再回调：允许组件在回调内同步 update 本行，且不透传内部来源标识。
          queueMicrotask(() => {
            if (this.snapshot?.state !== state || resource !== options.resource) return
            this.invoke(element, () => notify({
              host: state.host, remote: state.remote, directory: state.directory,
              versions: state.versions.map(({ sources: _, ...v }) => v),
            }))
          })
        }
      }
      replaceRow(element, title, status, actions)
    })
  }

  private paintPackage(element: HTMLElement, title: HTMLElement, status: HTMLElement, actions: HTMLElement,
    options: Extract<AddonResourceItem, { kind: 'package' }>, version: string | undefined, choose: (value: string) => void) {
    const { state, task, error } = this.snapshot ?? {}
    const versions = state?.versions.filter(v => v.resource === options.resource) ?? []
    const current = versions.find(v => v.version === version) ?? versions.find(v => v.selected) ??
      versions.find(v => v.status !== 'incompatible') ?? versions[0]
    if (!state || !current) {
      paintStatus(status, this.snapshot ? { tone: 'error', text: word('unavailable') } : { tone: 'busy', text: word('checking') })
      if (this.snapshot) actions.append(this.button(element, 'check', () => this.send({ action: 'check' })))
      return
    }
    const { resource } = current
    const target = { resource, version: current.version }
    const metadata = [t(state.remote ? 'addons.control.remote' : 'addons.control.local', { host: state.host })]
    if (versions.length === 1) metadata.unshift(current.version)
    title.append(node('div', 'vsidian-control-detail', metadata.join(' · ')))
    if (task?.resource === resource) {
      const key = task.action === 'download' ? 'downloading' : task.action === 'import' ? 'importing' : 'waiting'
      paintStatus(status, { tone: 'busy', text: word(key) })
      if (task.action === 'download' || task.action === 'import') {
        const progress = node('progress', '')
        progress.setAttribute('aria-label', word(key))
        if (task.total) {
          progress.max = task.total
          progress.value = task.completed ?? 0
          progress.setAttribute('aria-valuetext', t('addons.control.progress', { completed: progress.value, total: task.total }))
        }
        actions.append(progress, this.button(element, 'cancel', () =>
          this.send({ action: 'cancel', resource, version: task.version })))
      }
      return
    }
    const ready = current.status === 'ready'
    const tone = ready ? 'ready' : options.required === false ? 'neutral' : current.status === 'missing' ? 'warning' : 'error'
    paintStatus(status, { tone, text: word(current.status) })
    if (error && (!error.resource || error.resource === resource)) {
      title.append(node('div', 'vsidian-control-error', resourceErrorText(error.reason)))
    }
    if (versions.length > 1) {
      const select = node('select', 'vsidian-settings-select')
      select.dataset.action = 'version'
      select.setAttribute('aria-label', t('addons.control.version', { name: copy(options.label) }))
      for (const v of versions) {
        const label = v.selected ? word('current') : word(v.status)
        select.append(new Option(v.version + ' · ' + label, v.version))
      }
      select.value = current.version
      select.onchange = () => { if (element.contains(select)) choose(select.value) }
      actions.append(select)
    }
    if (ready) {
      if (!current.selected) actions.append(this.button(element, 'select', () => this.send({ action: 'select', ...target })))
      actions.append(this.button(element, 'open', () => this.send({ action: 'open', ...target })),
        this.button(element, 'remove', () => this.send({ action: 'remove', ...target })))
    } else if (current.status !== 'incompatible') {
      const available = options.source === undefined ? current.sources.length > 0 :
        current.sources.includes(options.source) || options.source === state.customSourceId
      if (available) {
        actions.append(this.button(element, 'download', () => this.send({ action: 'download', ...target, source: options.source })))
      }
      actions.append(this.button(element, 'import', () => this.send({ action: 'import', ...target })))
    }
    if (task) for (const control of actions.querySelectorAll('button,select')) control.setAttribute('disabled', '')
  }
}
