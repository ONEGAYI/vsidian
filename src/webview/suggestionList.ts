import type { AddonSuggestionItem } from '../shared/addonSuggestions'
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
  private rows: HTMLElement[] = []
  private releaseRows?: () => void
  private anchor = 0

  constructor(private readonly panel: SuggestionPanel, label: string, accept: (index: number) => void) {
    const { element, signal } = panel
    signal.addEventListener('abort', () => this.releaseRows?.(), { once: true })
    element.className = 'vsidian-suggestion'
    element.setAttribute('role', 'listbox')
    element.setAttribute('aria-label', label)
    element.addEventListener('pointerdown', event => {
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
    this.panel.element.replaceChildren(list)
    this.releaseRows = decorate?.(this.rows, items)
    this.select(active)
  }

  select(active: number): void {
    this.rows.forEach((row, i) => row.setAttribute('aria-selected', String(i === active)))
    // 当前值只作定位；没有键盘高亮时仍不消费 Enter / Tab。
    this.panel.show(this.anchor, this.rows[active] ?? this.rows.find(row => row.getAttribute('aria-current') === 'true'))
  }
}
