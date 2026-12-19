import { t } from '../shared/i18n'

export interface SearchableInputOptions<T> {
  triggerLabel: string
  searchLabel: string
  load(): Promise<readonly T[]>
  label(item: T): string
  value(item: T): string
  isCurrent?(item: T): boolean
  renderPreview?(item: T): HTMLElement
  /** 仅供临时预览；取消或提交前传 undefined 恢复已保存的呈现。 */
  onPreview?(value: string | undefined): void
  unavailableText?: string
}

let nextList = 0

/** 独立搜索框不改原输入值。确认复用原输入框的校验和保存，不直接调用设置桥。 */
export function createSearchableInput<T>(input: HTMLInputElement, options: SearchableInputOptions<T>): HTMLElement {
  const picker = document.createElement('div')
  picker.className = 'vsidian-searchable-input'
  const trigger = document.createElement('button')
  trigger.type = 'button'
  trigger.setAttribute('aria-label', options.triggerLabel)
  trigger.setAttribute('aria-expanded', 'false')
  trigger.setAttribute('aria-haspopup', 'listbox')
  picker.append(input, trigger)

  const menu = document.createElement('div')
  menu.className = 'vsidian-searchable-menu'
  const search = document.createElement('input')
  search.type = 'search'
  search.autocomplete = 'off'
  search.placeholder = options.searchLabel
  search.setAttribute('aria-label', search.placeholder)
  search.setAttribute('role', 'combobox')
  search.setAttribute('aria-expanded', 'true')
  search.setAttribute('aria-autocomplete', 'list')
  const list = document.createElement('div')
  list.id = `vsidian-options-${++nextList}`
  list.setAttribute('role', 'listbox')
  list.setAttribute('aria-label', options.triggerLabel)
  search.setAttribute('aria-controls', list.id)
  const status = document.createElement('div')
  status.setAttribute('role', 'status')
  menu.append(search, status, list)

  let entries: readonly T[] | undefined
  let matches: readonly T[] = []
  let generation = 0
  let active = -1
  let opener: HTMLElement
  const close = (restore?: HTMLElement) => {
    // 移除持焦搜索框会同步触发 focusout，此时 parentElement 还未清空。
    if (trigger.getAttribute('aria-expanded') !== 'true') return
    trigger.setAttribute('aria-expanded', 'false')
    generation++
    menu.remove()
    list.replaceChildren()
    options.onPreview?.(undefined)
    restore?.focus({ preventScroll: true })
  }
  const highlight = (index: number, scroll: boolean) => {
    list.children[active]?.setAttribute('aria-selected', 'false')
    active = index
    const row = list.children[index] as HTMLElement | undefined
    if (row) {
      row.setAttribute('aria-selected', 'true')
      search.setAttribute('aria-activedescendant', row.id)
      if (scroll) row.scrollIntoView?.({ block: 'nearest' })
    } else {
      search.removeAttribute('aria-activedescendant')
    }
    options.onPreview?.(row ? options.value(matches[index]!) : undefined)
  }
  const commit = (item: T) => {
    const value = options.value(item)
    if (input.maxLength >= 0 && value.length > input.maxLength) {
      status.textContent = t('settings.dropdownTooLong')
      return
    }
    close(trigger)
    if (input.value === value) return
    input.value = value
    input.dispatchEvent(new Event('input', { bubbles: true }))
    input.dispatchEvent(new Event('change', { bubbles: true }))
  }
  const render = () => {
    const query = search.value.trim().toLowerCase()
    matches = entries?.filter(item => options.label(item).toLowerCase().includes(query)) ?? []
    status.textContent = !entries ? t('settings.dropdownLoading')
      : !entries.length ? options.unavailableText ?? t('settings.dropdownUnavailable')
      : !matches.length ? t('settings.dropdownEmpty') : ''
    const selected = matches.findIndex(item => options.isCurrent?.(item) ?? options.value(item) === input.value)
    const rows = matches.map((item, i) => {
      const row = document.createElement('div')
      row.id = list.id + '-' + i
      row.setAttribute('role', 'option')
      row.setAttribute('aria-selected', 'false')
      const label = document.createElement('span')
      label.textContent = options.label(item)
      row.append(label)
      if (options.renderPreview) row.append(options.renderPreview(item))
      row.addEventListener('mousemove', () => { if (active !== i) highlight(i, false) })
      row.addEventListener('click', () => commit(item))
      return row
    })
    list.replaceChildren(...rows)
    list.scrollTop = 0
    highlight(query && rows.length ? 0 : selected, true)
  }
  const open = (from: HTMLElement) => {
    opener = from
    const rect = picker.getBoundingClientRect()
    const host = picker.closest('.vsidian-settings-main')?.getBoundingClientRect()
    const above = rect.top - Math.max(0, host?.top ?? 0)
    const below = Math.min(window.innerHeight, host?.bottom ?? window.innerHeight) - rect.bottom
    const upward = below < 240 && above > below
    menu.classList.toggle('is-above', upward)
    menu.style.maxHeight = Math.max(0, Math.min(300, (upward ? above : below) - 12)) + 'px'
    search.value = ''
    entries = undefined
    picker.append(menu)
    trigger.setAttribute('aria-expanded', 'true')
    search.focus({ preventScroll: true })
    render()
    const request = ++generation
    void options.load().catch(() => []).then(rows => {
      if (request !== generation || !menu.isConnected) return
      entries = rows
      render()
    })
  }
  trigger.addEventListener('click', () => menu.parentElement ? close(trigger) : open(trigger))
  input.addEventListener('focus', () => close())
  input.addEventListener('keydown', event => {
    if (event.key !== 'ArrowDown' || event.isComposing) return
    event.preventDefault()
    open(input)
  })
  // 查询不是业务输入；外围表单只接收原文本框的编辑与确认。
  search.addEventListener('input', event => { event.stopPropagation(); render() })
  search.addEventListener('change', event => event.stopPropagation())
  search.addEventListener('keydown', event => {
    if (event.isComposing || event.keyCode === 229) return
    if (event.key === 'Tab' && event.shiftKey) {
      event.preventDefault()
      close(trigger)
      return
    }
    const count = list.children.length
    if (event.key === 'Escape') close(opener)
    else if (event.key === 'Enter' && active >= 0) commit(matches[active]!)
    else if (event.key === 'ArrowDown' && count) highlight((active + 1) % count, true)
    else if (event.key === 'ArrowUp' && count) highlight(active <= 0 ? count - 1 : active - 1, true)
    else return
    event.preventDefault()
    event.stopPropagation()
  })
  // 按下候选时焦点留在搜索框，否则先到的 blur 会吞掉 click。
  list.addEventListener('mousedown', event => event.preventDefault())
  picker.addEventListener('focusout', event => {
    if (!(event.relatedTarget instanceof Node && picker.contains(event.relatedTarget))) close()
  })
  return picker
}
