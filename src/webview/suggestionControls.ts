import type { AddonSuggestionAction, AddonSuggestionControls, AddonSuggestionItem } from '../shared/addonSuggestions'
import type { SuggestionPanel } from './suggestionSession'

export interface ControlActions {
  search(query: string): void
  filter(id: string): void
  button(action: AddonSuggestionAction | { kind: 'accept' }): void
  key(key: string): boolean
}

let nextList = 0

/** 搜索框、标签和按钮在查询刷新时保持原 DOM，浏览候选不重置输入法与焦点。 */
export class SuggestionControls {
  readonly listbox = document.createElement('div')
  private input?: HTMLInputElement
  private readonly filters = new Map<string, HTMLButtonElement>()
  private readonly acceptButtons: HTMLButtonElement[] = []
  private preview?: HTMLElement
  private composing = false

  constructor(
    panel: SuggestionPanel,
    config: AddonSuggestionControls,
    actions: ControlActions,
    reposition: () => void,
  ) {
    const { element, signal } = panel
    this.listbox.id = `vsidian-suggestions-${++nextList}`
    this.listbox.className = 'vsidian-suggestion-list'
    element.classList.add('vsidian-suggestion-controls')
    element.setAttribute('role', 'group')

    const search = config.search
    if (search) {
      const input = this.input = document.createElement('input')
      input.className = 'vsidian-suggestion-search'
      input.type = 'text'
      input.autocomplete = 'off'
      input.placeholder = search.label
      input.setAttribute('aria-label', search.label)
      input.setAttribute('role', 'combobox')
      input.setAttribute('aria-controls', this.listbox.id)
      input.setAttribute('aria-expanded', 'true')
      input.addEventListener('compositionstart', () => { this.composing = true }, { signal })
      input.addEventListener('compositionend', () => {
        this.composing = false
        // 有的引擎在 compositionend 后才派发最终 input；控制器按实际查询去重。
        queueMicrotask(() => { if (!signal.aborted && !this.composing) actions.search(input.value) })
      }, { signal })
      input.addEventListener('input', event => {
        if (!this.composing && !(event as InputEvent).isComposing) actions.search(input.value)
      }, { signal })
      input.addEventListener('keydown', event => {
        if (this.composing || event.isComposing || event.keyCode === 229 ||
          event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return
        if (['ArrowUp', 'ArrowDown', 'Enter'].includes(event.key) && actions.key(event.key)) {
          event.preventDefault()
          event.stopPropagation()
        }
      }, { signal })
      element.append(input)
      if (search.autoFocus) queueMicrotask(() => {
        if (!signal.aborted && input.isConnected) input.focus({ preventScroll: true })
      })
    }

    if (config.filters?.length) {
      const filters = document.createElement('div')
      filters.className = 'vsidian-suggestion-filters'
      for (const filter of config.filters) {
        const button = document.createElement('button')
        button.type = 'button'
        button.textContent = filter.label
        button.addEventListener('click', () => actions.filter(filter.id), { signal })
        this.filters.set(filter.id, button)
        filters.append(button)
      }
      element.append(filters)
    }
    element.append(this.listbox)

    if (config.preview) {
      const details = document.createElement('details')
      details.className = 'vsidian-suggestion-preview'
      const summary = document.createElement('summary')
      summary.textContent = config.preview.label
      this.preview = document.createElement('div')
      details.append(summary, this.preview)
      details.addEventListener('toggle', reposition, { signal })
      element.append(details)
      panel.collapse = () => {
        if (!details.open) return false
        details.open = false
        return true
      }
    }
    if (config.buttons?.length) {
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
      element.append(buttons)
    }
    if (config.hints?.length) {
      const hints = document.createElement('div')
      hints.className = 'vsidian-suggestion-hints'
      for (const hint of config.hints) {
        const part = document.createElement('span')
        part.textContent = hint
        hints.append(part)
      }
      element.append(hints)
    }
  }

  sync(query: string, filter?: string): void {
    if (this.input && !this.composing && this.input.value !== query) this.input.value = query
    for (const [id, button] of this.filters) button.setAttribute('aria-pressed', String(id === filter))
  }

  select(row?: HTMLElement, item?: AddonSuggestionItem): void {
    if (row) row.id = this.listbox.id + '-' + row.dataset.index
    if (this.input) {
      if (row) this.input.setAttribute('aria-activedescendant', row.id)
      else this.input.removeAttribute('aria-activedescendant')
    }
    for (const button of this.acceptButtons) button.disabled = !item
    if (this.preview) this.preview.textContent = item?.preview ?? ''
  }
}
