import { t } from '../shared/i18n'
import type { MessageKey } from '../shared/locales/en'
import type { NumberSettingDefinition, SettingsPayload } from '../shared/settings'
import type { SettingsGroupIcon } from './settingsPageView'

interface DetailGroup {
  titleKey: MessageKey
  icon: SettingsGroupIcon
  keys: readonly string[]
}

/** 详情不另占侧栏。keys 决定搜索归属；renderRows 也可复用父页的设置，不重复索引。 */
export interface SettingsDetail {
  id: string
  titleKey: MessageKey
  /** 自绘区传挂载点选择器；标准设置组按标题键定位。 */
  target: string | { group: MessageKey }
  parent?: { titleKey: MessageKey; entry: string; rootEntry: string }
  keys: readonly string[]
  summary(values: SettingsPayload): string
  mount(context: {
    container: HTMLElement
    renderRows(target: HTMLElement, keys: readonly string[], precise?: boolean): void
    renderGroups(groups: readonly DetailGroup[]): void
    save(values: SettingsPayload): void
  }): { sync?(values: SettingsPayload): void; dispose?(): void }
}

/** 标准表单只登记一次行键，归属、搜索和详情内分组共用这份清单。 */
export function groupedDetail({ groups, ...entry }: Omit<SettingsDetail, 'keys' | 'mount'> & {
  groups: readonly DetailGroup[]
}): SettingsDetail {
  return {
    ...entry,
    keys: groups.flatMap(group => group.keys),
    mount({ container, renderGroups }) {
      container.classList.add('vsidian-settings-form-detail')
      renderGroups(groups)
      return {}
    },
  }
}

export function detailLink(detail: SettingsDetail, open: () => void) {
  const link = document.createElement('button')
  link.type = 'button'
  link.className = 'vsidian-settings-detail-link'
  link.dataset.settingsDetail = detail.id
  const summary = document.createElement('span')
  link.append(t(detail.titleKey), summary)
  link.addEventListener('click', open)
  return { link, sync: (values: SettingsPayload) => { summary.textContent = detail.summary(values) } }
}

export function detailHeader(section: string, detail: SettingsDetail, back: (root: boolean) => void) {
  const nav = document.createElement('nav')
  nav.className = 'vsidian-settings-breadcrumb'
  nav.setAttribute('aria-label', t('settings.breadcrumb'))
  const crumb = (title: string, root: boolean) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = title
    button.addEventListener('click', () => back(root))
    nav.append(button)
  }
  crumb(section, !!detail.parent)
  if (detail.parent) crumb(t(detail.parent.titleKey), false)
  const heading = document.createElement('h2')
  heading.textContent = t(detail.titleKey)
  heading.setAttribute('aria-current', 'page')
  heading.tabIndex = -1
  nav.append(heading)
  return { nav, heading }
}

/** 滑条是唯一提交入口；数值框共享它的预览、异步回显保护与失败回滚。 */
export function preciseRange(def: NumberSettingDefinition, range: HTMLInputElement) {
  const box = document.createElement('input')
  box.type = 'number'
  box.min = String(def.minLabelKey ? def.min + def.step : def.min)
  box.max = String(def.max)
  box.step = String(def.step)
  box.dataset.numberFor = def.key
  box.placeholder = def.minLabelKey ? t(def.minLabelKey) : ''
  box.setAttribute('aria-label', t('settings.precise', { field: t(def.titleKey) }))
  const unit = document.createElement('span')
  unit.textContent = def.unit ?? ''
  const reset = document.createElement('button')
  reset.type = 'button'
  reset.dataset.resetKey = def.key
  reset.setAttribute('aria-label', t('settings.resetField', { field: t(def.titleKey) }))
  reset.textContent = '↺'
  let original = range.value
  const sync = () => {
    const value = range.valueAsNumber
    const automatic = def.minLabelKey && value === def.min
    box.value = automatic ? '' : def.step === 0.01 ? value.toFixed(2) : range.value
    unit.style.visibility = automatic ? 'hidden' : ''
    reset.disabled = value === def.default || range.disabled
    box.disabled = range.disabled
  }
  const emit = (type: string) => range.dispatchEvent(new Event(type, { bubbles: true }))
  box.addEventListener('focus', () => { original = range.value })
  box.addEventListener('input', () => {
    if (!box.validity.valid || (!box.value && !def.minLabelKey)) {
      range.value = original
      emit('input')
      return
    }
    range.value = box.value || String(def.min)
    emit('input')
  })
  box.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      event.preventDefault()
      range.value = original
      sync()
      emit('input')
      box.blur()
    } else if (event.key === 'Enter') box.blur()
  })
  box.addEventListener('blur', () => {
    sync()
    if (range.value !== original) emit('change')
  })
  reset.addEventListener('click', () => {
    range.value = String(def.default)
    emit('input')
    emit('change')
    range.focus({ preventScroll: true })
  })
  // 数值输入中的小数点与尾零不可在逐键预览时被格式化掉。
  range.addEventListener('input', () => { if (document.activeElement !== box) sync() })
  sync()
  return { controls: [box, unit, reset], sync() { original = range.value; sync() } }
}
