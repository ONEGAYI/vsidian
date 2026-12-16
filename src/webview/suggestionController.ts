import { EditorView, keymap } from '@codemirror/view'
import type { AddonSuggestionContext, AddonSuggestionItem } from '../shared/addonSuggestions'
import { resolveAddonBehaviorName } from '../shared/addonBehaviors'
import { currentLocaleLang } from '../shared/i18n'
import { type AddonSuggestionRegistry, snapshotSuggestionItems, type SuggestionProvider } from './addonSuggestions'
import { matchSuggestion, type SuggestionSource } from './suggestionTrigger'
import { SuggestionList } from './suggestionList'
import type { SuggestionPanel, SuggestionSession } from './suggestionSession'

interface SuggestionState {
  provider: SuggestionProvider
  panel: SuggestionPanel
  list: SuggestionList
  context: AddonSuggestionContext
  items: readonly AddonSuggestionItem[]
  active: number
}

interface SuggestionDeps {
  source(): SuggestionSource | null
  onEditFailed(): void
}

/** 只处理本实例的联想。打开和最终确认均从同一实例读取上下文，不从当前全局焦点猜目标。 */
export class SuggestionController {
  private current: SuggestionState | null = null

  constructor(
    private readonly sessions: SuggestionSession,
    private readonly registry: AddonSuggestionRegistry,
    private readonly deps: SuggestionDeps,
  ) {}

  readonly keymap = keymap.of([
    { key: 'ArrowUp', run: () => this.move(-1) },
    { key: 'ArrowDown', run: () => this.move(1) },
    { key: 'Enter', run: () => this.accept() },
    { key: 'Tab', run: () => this.accept() },
  ])

  private source(view: EditorView): SuggestionSource | null {
    const { state } = view
    if (view !== this.sessions.view || !view.hasFocus || view.compositionStarted ||
      state.readOnly || !state.facet(EditorView.editable) ||
      state.selection.ranges.length !== 1 || !state.selection.main.empty) return null
    return this.deps.source()
  }

  update(view: EditorView, typed: boolean): void {
    // 已有领域会话（双链）在场时不争用面板。
    if (this.sessions.active && !this.current) return
    const source = typed && this.source(view)
    if (source) {
      for (const provider of this.registry.providers()) {
        const context = matchSuggestion(view.state, source, provider.registration)
        if (!context) continue
        this.query(provider, context)
        return
      }
    }
    this.current?.panel.close()
  }

  private query(provider: SuggestionProvider, context: AddonSuggestionContext): void {
    let items: readonly AddonSuggestionItem[]
    try {
      items = snapshotSuggestionItems(provider.registration.query({ ...context }))
    } catch (error) {
      this.current?.panel.close()
      provider.reportFault(error instanceof Error ? error.message : 'invalid suggestion response')
      return
    }
    if (provider.signal.aborted) return
    const active = context.query && items.length ? 0 : -1
    const previous = this.current
    if (previous && previous.provider === provider) {
      this.current = { ...previous, context, items, active }
    } else {
      const panel = this.sessions.open(() => { this.current = null })
      if (!panel) return
      provider.signal.addEventListener('abort', panel.close, { signal: panel.signal })
      const label = resolveAddonBehaviorName(provider.registration.name, currentLocaleLang())
      const list = new SuggestionList(panel, label, index => this.accept(index))
      this.current = { provider, panel, list, context, items, active }
    }
    this.current.list.render(items, context.from, active)
  }

  private move(delta: number): boolean {
    const state = this.current
    if (!state || !state.items.length || this.sessions.view?.compositionStarted) return false
    const last = state.items.length - 1
    state.active = state.active < 0 && delta < 0 ? last : Math.max(0, Math.min(last, state.active + delta))
    state.list.select(state.active)
    return true
  }

  private accept(index?: number): boolean {
    const view = this.sessions.view
    const state = this.current
    if (!view || !state || view.compositionStarted) return false
    const item = state.items[index ?? state.active]
    if (!item) return false
    const { provider, context, panel } = state
    const source = this.source(view)
    if (!source || source.instanceId !== context.instanceId || source.docUri !== context.docUri ||
      source.revision !== context.revision || view.state.selection.main.head !== context.head) {
      panel.close()
      return false
    }
    const head = context.from + (item.cursorOffset ?? item.insertText.length)
    panel.close()
    void provider.apply(source.instanceId, {
      revision: source.revision,
      changes: [{ offset: context.from, length: context.to - context.from, text: item.insertText }],
      selection: { anchor: head, head },
    }).then(result => {
      if (!result.ok && result.reason !== 'view-disposed' && this.sessions.view === view) this.deps.onEditFailed()
    })
    return true
  }
}
