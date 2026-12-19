import type { AddonSuggestionControls, AddonSuggestionItem } from '../shared/addonSuggestions'
import { SuggestionControls, type ControlActions } from './suggestionControls'
import { t } from '../shared/i18n'
import type { SuggestionPanel } from './suggestionSession'
import './suggestionList.css'
import type { SuggestionProvider } from './addonSuggestions'
import './suggestionLayout.css'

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
  if (item.disabled) {
    row.setAttribute('aria-disabled', 'true')
    if (item.disabledReason) body.append(span('subtitle', item.disabledReason))
  }
  if (item.subtitle) body.append(span('subtitle', item.subtitle))
  row.append(body)
  if (item.badge) row.append(span('badge', item.badge))
  return row
}

export interface CompactList {
  build(stage: string, items: readonly AddonSuggestionItem[], status: 'ready' | 'partial' | 'loading' | 'failed'): HTMLElement[]
  activeClass: string
}

/** 标准列表只操作所属面板。选中项由会话给定，分组、状态等辅助行不参与索引。 */
export class SuggestionList {
  readonly controls?: SuggestionControls
  compact?: CompactList
  private stage = 'main'
  private readonly listbox: HTMLDivElement
  private rows: HTMLElement[] = []
  private items: readonly AddonSuggestionItem[] = []
  private releaseRows?: () => void
  private anchor = 0
  private readonly cell?: SuggestionProvider['cell']
  private readonly layout?: SuggestionProvider['layout']

  constructor(private readonly panel: SuggestionPanel, label: string, accept: (index: number) => void,
    options?: {
      controls: AddonSuggestionControls
      actions: ControlActions
      layout?: SuggestionProvider['layout']
      render?: SuggestionProvider['render']
      cell?: SuggestionProvider['cell']
    }) {
    const { element, signal } = panel
    signal.addEventListener('abort', () => this.releaseRows?.(), { once: true })
    element.className = 'vsidian-suggestion'
    element.setAttribute('aria-label', label)
    if (options) {
      this.controls = new SuggestionControls(panel, options.controls, options.actions, () => panel.show(this.anchor), options.render)
      this.cell = options.cell
      this.cell?.signal.addEventListener('abort', panel.close, { signal })
      this.layout = options.render?.slot === 'panel' ? undefined : options.layout
      this.layout?.signal.addEventListener('abort', panel.close, { signal })
    }
    this.listbox = this.controls?.listbox ?? element
    this.listbox.setAttribute('role', 'listbox')
    this.listbox.setAttribute('aria-label', label)
    element.addEventListener('pointerdown', event => {
      if (panel.composing) {
        // 控件的默认聚焦会先结束组词，随后 click 就可能确认旧高亮。
        if (event.target !== document.activeElement) event.preventDefault()
        return
      }
      if (event.target instanceof Element && event.target.closest('input, button, summary, [data-suggestion-slot]')) return
      event.preventDefault()
      const row = event.target instanceof Element ? event.target.closest<HTMLElement>('[role=option]') : null
      if (event.button === 0 && row) accept(Number(row.dataset.index))
    }, { signal })
  }

  setStage(stage: string): void {
    this.stage = stage
    if (this.layout) this.controls?.arrange(this.layout.stages.get(stage) ?? this.layout.root)
  }

  get grid(): boolean {
    return this.listbox.classList.contains('vsidian-suggestion-grid')
  }

  /** 跨行按实际相邻行找最近一列；分组标题、残行、视口或字号变化都不假设固定步长。 */
  nextIndex(key: string, active: number): number | undefined {
    if (!this.items.length) return undefined
    if (this.grid && key === 'Home') return 0
    if (this.grid && key === 'End') return this.items.length - 1
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(key)) return undefined
    const step = key === 'ArrowUp' || key === 'ArrowLeft' ? -1 : 1
    const last = this.items.length - 1
    if (active < 0) return step < 0 ? last : 0
    if (!this.grid || key === 'ArrowLeft' || key === 'ArrowRight') return Math.max(0, Math.min(last, active + step))
    const row = this.rows[active]
    let index = active + step
    while (this.rows[index]?.offsetTop === row.offsetTop) index += step
    if (!this.rows[index]) return active
    const top = this.rows[index].offsetTop
    let best = index
    for (; this.rows[index]?.offsetTop === top; index += step) {
      if (Math.abs(this.rows[index].offsetLeft - row.offsetLeft) < Math.abs(this.rows[best].offsetLeft - row.offsetLeft)) best = index
    }
    return best
  }

  render(items: readonly AddonSuggestionItem[], anchor: number, active: number,
    status: 'ready' | 'partial' | 'loading' | 'failed' = 'ready',
    decorate?: (rows: readonly HTMLElement[], items: readonly AddonSuggestionItem[]) => () => void): void {
    this.releaseRows?.()
    this.releaseRows = undefined
    this.anchor = anchor
    this.items = items
    const slot = this.controls?.custom?.spec.slot
    if (slot === 'panel' || slot === 'list') {
      this.select(active)
      return
    }
    if (this.compact) {
      this.rows = this.compact.build(this.stage, items, status)
      this.rows.forEach((row, i) => { row.dataset.index = String(i) })
      this.select(active)
      return
    }
    this.rows = items.map(itemRow)
    if (this.grid) {
      this.rows.forEach((row, index) => {
        const { icon, label, subtitle, disabled, disabledReason } = items[index]
        if (icon || disabled) {
          const description = [icon, label, subtitle, disabled && disabledReason].filter(Boolean).join(' · ')
          row.setAttribute('aria-label', description)
          row.dataset.tooltip = description
        }
      })
    }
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
    const release = decorate?.(this.rows, items)
    const cells: AbortController[] = []
    this.releaseRows = () => {
      for (const cell of cells) cell.abort()
      release?.()
    }
    if (this.cell) {
      for (const [index, row] of this.rows.entries()) {
        const item = items[index]
        const host = span('cell')
        host.inert = true
        const root = document.createElement('div')
        host.attachShadow({ mode: 'open' }).append(root)
        const description = [item.label, item.subtitle, item.disabled && item.disabledReason].filter(Boolean).join(' · ')
        row.setAttribute('aria-label', description)
        row.dataset.tooltip = description
        const label = row.querySelector<HTMLElement>('.vsidian-suggestion-label')!
        label.hidden = true
        row.replaceChildren(host, label)
        if (item.disabled && item.disabledReason) row.append(span('subtitle', item.disabledReason))
        const lifetime = new AbortController()
        cells.push(lifetime)
        this.cell.render(root, { ...item, highlights: item.highlights?.map(range => ({ ...range })),
          wikilink: item.wikilink && { ...item.wikilink } }, lifetime.signal)
        if (lifetime.signal.aborted) return
      }
    }
    this.select(active)
  }

  select(active: number): void {
    this.rows.forEach((row, i) => {
      row.setAttribute('aria-selected', String(i === active))
      if (this.compact) row.classList.toggle(this.compact.activeClass, i === active)
    })
    this.controls?.select(this.rows[active], this.items[active])
    // 当前值只作定位；没有键盘高亮时仍不消费 Enter / Tab。
    this.panel.show(this.anchor, this.rows[active] ?? this.rows.find(row => row.getAttribute('aria-current') === 'true'))
  }
}
