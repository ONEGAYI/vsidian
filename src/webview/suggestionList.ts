import type { AddonSuggestionControls, AddonSuggestionItem } from '../shared/addonSuggestions'
import { SuggestionControls, type ControlActions } from './suggestionControls'
import { t } from '../shared/i18n'
import type { SuggestionPanel } from './suggestionSession'
import './suggestionList.css'

function span(part: string, text?: string): HTMLSpanElement {
  const el = document.createElement('span')
  el.className = 'vsidian-suggestion-' + part
  if (text !== undefined) el.textContent = text
  return el
}

function itemRow(item: AddonSuggestionItem, index: number): HTMLElement {
  const row = document.createElement('div')
  row.className = 'vsidian-suggestion-item'
  row.setAttribute('role', 'option')
  row.dataset.index = String(index)
  if (item.icon) row.append(span('icon', item.icon))
  const body = span('text')
  const label = span('label')
  let offset = 0
  for (const { from, to } of item.highlights ?? []) {
    label.append(item.label.slice(offset, from), span('highlight', item.label.slice(from, to)))
    offset = to
  }
  label.append(item.label.slice(offset))
  body.append(label)
  if (item.subtitle) body.append(span('subtitle', item.subtitle))
  row.append(body)
  if (item.badge) row.append(span('badge', item.badge))
  return row
}

/** 标准列表只操作所属面板。选中项由会话给定，分组、状态等辅助行不参与索引。 */
export class SuggestionList {
  readonly controls?: SuggestionControls
  private readonly listbox: HTMLDivElement
  private rows: HTMLElement[] = []
  private items: readonly AddonSuggestionItem[] = []
  private releaseRows?: () => void
  private anchor = 0

  constructor(private readonly panel: SuggestionPanel, label: string, accept: (index: number) => void,
    options?: { controls: AddonSuggestionControls; actions: ControlActions }) {
    const { element, signal } = panel
    signal.addEventListener('abort', () => this.releaseRows?.(), { once: true })
    element.className = 'vsidian-suggestion'
    element.setAttribute('aria-label', label)
    if (options) {
      this.controls = new SuggestionControls(panel, options.controls, options.actions, () => panel.show(this.anchor))
    }
    this.listbox = this.controls?.listbox ?? element
    this.listbox.setAttribute('role', 'listbox')
    this.listbox.setAttribute('aria-label', label)
    element.addEventListener('pointerdown', event => {
      if (event.target instanceof Element && event.target.closest('input, button, summary')) return
      event.preventDefault()
      const row = event.target instanceof Element ? event.target.closest<HTMLElement>('[role=option]') : null
      if (event.button === 0 && row) accept(Number(row.dataset.index))
    }, { signal })
  }

  render(items: readonly AddonSuggestionItem[], anchor: number, active: number,
    status: 'ready' | 'partial' | 'loading' | 'failed' = 'ready',
    decorate?: (rows: readonly HTMLElement[], items: readonly AddonSuggestionItem[]) => () => void): void {
    this.releaseRows?.()
    this.anchor = anchor
    this.items = items
    this.rows = items.map(itemRow)
    const list = document.createDocumentFragment()
    if (status !== 'ready' || !items.length) {
      const row = span('status', t(status === 'ready' ? 'suggestions.empty' : `suggestions.${status}`))
      row.setAttribute('role', 'status')
      list.append(row)
    }
    let group: string | undefined
    items.forEach((item, index) => {
      if (item.group && item.group !== group) list.append(span('group', item.group))
      group = item.group
      list.append(this.rows[index])
    })
    this.listbox.replaceChildren(list)
    this.releaseRows = decorate?.(this.rows, items)
    this.select(active)
  }

  select(active: number): void {
    this.rows.forEach((row, i) => row.setAttribute('aria-selected', String(i === active)))
    this.controls?.select(this.rows[active], this.items[active])
    // 当前值只作定位；没有键盘高亮时仍不消费 Enter / Tab。
    this.panel.show(this.anchor, this.rows[active] ?? this.rows.find(row => row.getAttribute('aria-current') === 'true'))
  }
}
