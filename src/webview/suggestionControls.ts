import type { AddonSuggestionAction, AddonSuggestionControls, AddonSuggestionItem } from '../shared/addonSuggestions'
import type { SuggestionPanel } from './suggestionSession'
import type { AddonSuggestionLayout } from '../shared/addonSuggestionLayout'
import { arrangeLayout } from './suggestionLayout'
import { SuggestionRender } from './suggestionRender'
import type { SuggestionProvider } from './addonSuggestions'

export interface ControlActions {
  search(query: string): void
  filter(id: string): void
  button(action: AddonSuggestionAction | { kind: 'accept' }): void
}

let nextList = 0

/** 搜索框、标签和按钮在查询刷新时保持原 DOM，浏览候选不重置输入法与焦点。 */
export class SuggestionControls {
  readonly listbox = document.createElement('div')
  readonly custom?: SuggestionRender
  private input?: HTMLInputElement
  private readonly filters = new Map<string, HTMLButtonElement>()
  private readonly acceptButtons: HTMLButtonElement[] = []
  private preview?: HTMLElement
  private composing = false
  private afterVertical = false
  private navigating = false
  private readonly slots = new Map<'list' | keyof AddonSuggestionControls, HTMLElement>()
  private layout?: AddonSuggestionLayout

  constructor(
    private readonly panel: SuggestionPanel,
    config: AddonSuggestionControls,
    actions: ControlActions,
    reposition: () => void,
    render?: SuggestionProvider['render'],
  ) {
    const { element, signal } = panel
    this.listbox.id = `vsidian-suggestions-${++nextList}`
    this.listbox.className = 'vsidian-suggestion-list'
    element.classList.add('vsidian-suggestion-controls')
    element.setAttribute('role', 'group')

    if (render) {
      this.custom = new SuggestionRender(panel, render)
      if (typeof ResizeObserver === 'function') {
        const bounds = new ResizeObserver(reposition)
        bounds.observe(this.custom.region)
        signal.addEventListener('abort', () => bounds.disconnect(), { once: true })
      }
      if (render.slot === 'panel') {
        element.append(this.custom.region)
        return
      }
    }
    const search = config.search
    const replace = (slot: 'list' | keyof AddonSuggestionControls) => {
      if (this.custom?.spec.slot !== slot) return false
      this.slots.set(slot, this.custom.region)
      return true
    }
    if (!replace('search') && search) {
      const input = this.input = document.createElement('input')
      input.className = 'vsidian-suggestion-search'
      input.type = 'text'
      input.autocomplete = 'off'
      input.placeholder = search.label
      input.setAttribute('aria-label', search.label)
      if (render?.slot !== 'list') {
        input.setAttribute('role', 'combobox')
        input.setAttribute('aria-controls', this.listbox.id)
        input.setAttribute('aria-expanded', 'true')
      }
      this.afterVertical = search.gridNavigation === 'afterVertical'
      input.addEventListener('pointerdown', () => { this.navigating = false }, { signal })
      input.addEventListener('compositionstart', () => {
        this.navigating = false
        this.composing = true
      }, { signal })
      input.addEventListener('compositionend', () => {
        this.composing = false
        // 有的引擎在 compositionend 后才派发最终 input；控制器按实际查询去重。
        queueMicrotask(() => { if (!signal.aborted && !this.composing) actions.search(input.value) })
      }, { signal })
      input.addEventListener('input', event => {
        this.navigating = false
        if (!this.composing && !(event as InputEvent).isComposing) actions.search(input.value)
      }, { signal })
      this.slots.set('search', input)
      if (search.autoFocus) queueMicrotask(() => {
        if (!signal.aborted && input.isConnected) input.focus({ preventScroll: true })
      })
    }

    if (!replace('filters') && config.filters?.length) {
      const filters = document.createElement('div')
      filters.className = 'vsidian-suggestion-filters'
      filters.setAttribute('role', 'group')
      filters.addEventListener('keydown', event => {
        if (event.defaultPrevented || event.isComposing || panel.composing || event.keyCode === 229 ||
          event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return
        const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
        if (!step || this.filters.size < 2) return
        const buttons = [...this.filters.values()]
        const index = buttons.findIndex(button => button === event.target)
        if (index < 0) return
        event.preventDefault()
        const next = buttons[(index + step + buttons.length) % buttons.length]
        next.focus({ preventScroll: true })
        next.click()
      }, { signal })
      for (const filter of config.filters) {
        const button = document.createElement('button')
        button.type = 'button'
        button.textContent = filter.label
        button.addEventListener('click', () => actions.filter(filter.id), { signal })
        this.filters.set(filter.id, button)
        filters.append(button)
      }
      this.slots.set('filters', filters)
    }
    if (!replace('list')) this.slots.set('list', this.listbox)

    if (!replace('preview') && config.preview) {
      const details = document.createElement('details')
      details.className = 'vsidian-suggestion-preview'
      const summary = document.createElement('summary')
      summary.textContent = config.preview.label
      this.preview = document.createElement('div')
      details.append(summary, this.preview)
      details.addEventListener('toggle', reposition, { signal })
      this.slots.set('preview', details)
      panel.collapse = () => {
        if (!details.open) return false
        details.open = false
        return true
      }
    }
    if (!replace('buttons') && config.buttons?.length) {
      const buttons = document.createElement('div')
      buttons.className = 'vsidian-suggestion-buttons'
      for (const spec of config.buttons) {
        const button = document.createElement('button')
        button.type = 'button'
        button.textContent = spec.label
        const action = { ...spec.action }
        button.addEventListener('click', () => actions.button(action), { signal })
        if (action.kind === 'accept') this.acceptButtons.push(button)
        buttons.append(button)
      }
      this.slots.set('buttons', buttons)
    }
    if (!replace('hints') && config.hints?.length) {
      const hints = document.createElement('div')
      hints.className = 'vsidian-suggestion-hints'
      for (const hint of config.hints) {
        const part = document.createElement('span')
        part.textContent = hint
        hints.append(part)
      }
      this.slots.set('hints', hints)
    }
    element.append(...this.slots.values())
  }

  arrange(layout: AddonSuggestionLayout): void {
    if (layout === this.layout) return
    const preview = this.slots.get('preview')
    if (!this.layout && preview instanceof HTMLDetailsElement) preview.open = true
    arrangeLayout(this.panel.element, this.slots, layout)
    this.layout = layout
  }

  isSearch(target: EventTarget | null): boolean {
    return !!this.input && target === this.input
  }

  searchGridKey(event: KeyboardEvent): boolean {
    const { key } = event
    const horizontal = key === 'ArrowLeft' || key === 'ArrowRight'
    if (!this.afterVertical) return horizontal && !this.input?.value
    if (event.isComposing || event.keyCode === 229 || event.ctrlKey || event.altKey || event.metaKey) return false
    if (key.length === 1 || key === 'Backspace' || key === 'Delete') this.navigating = false
    if (!event.shiftKey && (key === 'ArrowUp' || key === 'ArrowDown')) this.navigating = true
    return this.navigating && (horizontal || key === 'Home' || key === 'End')
  }

  sync(query: string, filter?: string): void {
    if (this.input && !this.composing && this.input.value !== query) this.input.value = query
    for (const [id, button] of this.filters) {
      const selected = id === filter
      button.tabIndex = selected ? 0 : -1
      if (selected && button.getAttribute('aria-pressed') !== 'true') {
        button.scrollIntoView?.({ inline: 'nearest', block: 'nearest' })
      }
      button.setAttribute('aria-pressed', String(selected))
    }
  }

  select(row?: HTMLElement, item?: AddonSuggestionItem): void {
    if (row) row.id = this.listbox.id + '-' + row.dataset.index
    if (this.input) {
      if (row) this.input.setAttribute('aria-activedescendant', row.id)
      else this.input.removeAttribute('aria-activedescendant')
    }
    for (const button of this.acceptButtons) button.disabled = !item || !!item.disabled
    if (this.preview) this.preview.textContent = item?.preview ?? ''
  }
}
