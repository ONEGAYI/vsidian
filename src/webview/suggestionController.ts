import { EditorView, keymap } from '@codemirror/view'
import type {
  AddonSuggestionCause, AddonSuggestionContext, AddonSuggestionItem, AddonSuggestionTriggerContext,
} from '../shared/addonSuggestions'
import { resolveAddonBehaviorName } from '../shared/addonBehaviors'
import { currentLocaleLang } from '../shared/i18n'
import { type AddonSuggestionRegistry, snapshotSuggestionItems, type SuggestionProvider } from './addonSuggestions'
import { allowsSuggestion, enteredSuggestion, matchSuggestion, suggestionSnapshot, type SuggestionSource } from './suggestionTrigger'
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
      state.selection.ranges.length !== 1) return null
    return this.deps.source()
  }

  update(view: EditorView, cause: AddonSuggestionCause | null, directKey?: string, previousHead?: number): boolean {
    // 已有领域会话（双链）在场时不争用面板。
    if (this.sessions.active && !this.current) return false
    const source = cause && this.source(view)
    if (cause && source) {
      let snapshot: AddonSuggestionTriggerContext | undefined
      for (const provider of this.registry.providers()) {
        if (cause === 'direct' && provider.key !== directKey) continue
        const spec = provider.registration
        if (!allowsSuggestion(spec, cause) || !spec.allowSelection && !view.state.selection.main.empty) continue
        snapshot ??= suggestionSnapshot(view.state, source, cause)
        let context: AddonSuggestionContext | null
        try {
          context = matchSuggestion(snapshot, spec)
        } catch (error) {
          provider.reportFault(error instanceof Error ? error.message : 'invalid suggestion trigger')
          continue
        }
        if (!context || provider.signal.aborted) continue
        if (cause === 'enter' && previousHead !== undefined && this.current?.provider !== provider &&
          !enteredSuggestion(context, spec, previousHead)) continue
        this.query(provider, context)
        return !!this.current
      }
    }
    if (cause !== 'invoke' && cause !== 'direct') this.current?.panel.close()
    return false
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
      source.revision !== context.revision || view.state.selection.main.head !== context.head ||
      view.state.selection.main.anchor !== context.anchor) {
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
