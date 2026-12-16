import { EditorView, keymap } from '@codemirror/view'
import type { EditorSelection } from '@codemirror/state'
import type {
  AddonSuggestionAction, AddonSuggestionContext, AddonSuggestionItem, AddonSuggestionResult,
  AddonSuggestionCause, AddonSuggestionTriggerContext,
} from '../shared/addonSuggestions'
import { resolveAddonBehaviorName } from '../shared/addonBehaviors'
import { currentLocaleLang } from '../shared/i18n'
import { type AddonSuggestionRegistry, snapshotSuggestionItems, type SuggestionProvider } from './addonSuggestions'
import { allowsSuggestion, enteredSuggestion, matchSuggestion, suggestionSnapshot, type SuggestionSource } from './suggestionTrigger'
import { SuggestionList } from './suggestionList'
import type { SuggestionPanel, SuggestionSession } from './suggestionSession'
import type { WikilinkSuggestController } from './wikilinkSuggest'
import { builtinSuggestionKey } from '../shared/suggestionPreferences'

const nativeWiki = builtinSuggestionKey('wikilink')

interface SuggestionState {
  provider: SuggestionProvider
  panel: SuggestionPanel
  list: SuggestionList
  context: AddonSuggestionContext
  selection: EditorSelection
  stage: string
  /** 一次查询独占一个代次；选项或阶段变化时，旧确认不能提交。 */
  request: AbortController
  pending?: AbortController
  manualId?: string
  items: readonly AddonSuggestionItem[]
  active: number
}

interface SuggestionDeps {
  source(): SuggestionSource | null
  onEditFailed(): void
  wikilink?(): WikilinkSuggestController | null
}

/** 只处理本实例的联想。打开和最终确认均从同一实例读取上下文，不从当前全局焦点猜目标。 */
export class SuggestionController {
  private current: SuggestionState | null = null
  private writing = false
  readonly detach: () => void
  private nativeCause: AddonSuggestionCause = 'input'

  constructor(
    private readonly sessions: SuggestionSession,
    private readonly registry: AddonSuggestionRegistry,
    private readonly deps: SuggestionDeps,
  ) {
    this.detach = registry.attach(this)
  }

  /** 内置旧入口仅在未被替代、没有更优先用途、且未临时切走时主动打开。 */
  nativeFirst(): boolean {
    return !this.current && this.registry.resolved()[0]?.key === nativeWiki
  }

  reconcile(): void {
    if (!this.sessions.active) return
    const key = this.current?.provider.key ?? nativeWiki
    if (!this.registry.resolved().some(row => row.key === key)) this.sessions.close()
  }

  cycle(): boolean {
    const view = this.sessions.view
    if (!view || !this.sessions.active || !this.sessions.hasFocus) return false
    const cause = this.current?.context.cause ?? this.nativeCause
    if (cause === 'direct') return false
    return this.choose(view, cause, undefined, undefined, true)
  }

  readonly keymap = [
    keymap.of(['ArrowUp', 'ArrowDown', 'Enter', 'Tab'].map(key => ({ key, run: () => this.handleKey(key) }))),
    EditorView.domEventHandlers({
      keydown: event => {
        if (event.key.length !== 1 || event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return false
        return this.handleKey(event.key)
      },
    }),
  ]

  private source(view: EditorView): SuggestionSource | null {
    const { state } = view
    if (view !== this.sessions.view || !this.sessions.hasFocus || view.compositionStarted ||
      state.readOnly || !state.facet(EditorView.editable) ||
      state.selection.ranges.length !== 1) return null
    return this.deps.source()
  }

  update(view: EditorView, cause: AddonSuggestionCause | null, directKey?: string, previousHead?: number): boolean {
    if (this.writing) return false
    if (this.sessions.active && !this.current && cause !== 'direct' && cause !== 'invoke') {
      if (cause && cause !== 'enter') this.nativeCause = cause
      return false
    }
    return this.choose(view, cause, directKey, previousHead)
  }

  private choose(
    view: EditorView, cause: AddonSuggestionCause | null, directKey?: string, previousHead?: number, cycle = false,
  ): boolean {
    const source = cause && this.source(view)
    if (cause && source) {
      const rows = this.registry.resolved()
      const currentKey = this.current?.provider.key ?? nativeWiki
      const index = this.sessions.active ? rows.findIndex(r => r.key === currentKey) : -1
      // 轮换从下一项起，排除自身。正文继续输入时优先留在当前用途；不改持久顺序。
      const candidates = index < 0 || cause === 'invoke' && !cycle ? rows
        : cycle ? [...rows.slice(index + 1), ...rows.slice(0, index)]
          : [rows[index], ...rows.filter(r => r.key !== currentKey)]
      let snapshot: AddonSuggestionTriggerContext | undefined
      for (const row of candidates) {
        if (cause === 'direct' && row.key !== directKey) continue
        if (row.key === nativeWiki) {
          if (cause === 'enter' || !view.state.selection.main.empty) continue
          // 默认顺序已由双链观察器在本事务先尝试一次，不重复扫描。
          if (cause !== 'invoke' && !cycle && this.nativeFirst()) continue
          if (this.deps.wikilink?.()?.openAtCaret()) {
            this.nativeCause = cause
            return true
          }
          continue
        }
        const provider = this.registry.provider(row.key)
        if (!provider) continue
        const spec = provider.registration
        if (!allowsSuggestion(spec, cause) || !spec.allowSelection && !view.state.selection.main.empty) continue
        snapshot ??= suggestionSnapshot(view.state, source, cause)
        if (row.purpose === 'callout' && snapshot.field?.kind !== 'callout-type') continue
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
        if (row.purpose === 'wikilink') {
          if (this.openWikilink(provider, context.cause, context)) return true
          continue
        }
        if (cycle && !view.hasFocus) view.focus()
        this.query(provider, context)
        return !!this.current
      }
    }
    if (!cycle && cause !== 'invoke' && cause !== 'direct') this.current?.panel.close()
    return false
  }

  /** 仅用于本次已选双链来源；文件、标题、块各自保留当前字段与阶段。 */
  openWikilink(provider: SuggestionProvider, cause: AddonSuggestionCause, context?: AddonSuggestionContext): boolean {
    const view = this.sessions.view
    const source = view && this.source(view)
    if (!view || !source || provider.signal.aborted || provider.registration.purpose !== 'wikilink' ||
      !this.registry.resolved().some(r => r.key === provider.key)) return false
    const snapshot = context ?? suggestionSnapshot(view.state, source, cause)
    const { field, head } = snapshot
    const stage = field?.kind === 'wikilink-file' ? 'file' : field?.kind === 'wikilink-heading' ? 'heading' :
      field?.kind === 'wikilink-block' ? 'block' : undefined
    if (!field || !stage || !view.state.selection.main.empty) return false
    if (!view.hasFocus) view.focus()
    this.query(provider, { ...snapshot, from: field.from, to: field.to, query: view.state.sliceDoc(field.from, head) }, stage)
    return this.current?.provider === provider
  }

  /** 同一面板可多次重查/转阶段；每次都换代，且只复用同字段同查询的手动高亮。 */
  private query(provider: SuggestionProvider, context: AddonSuggestionContext, stage?: string): void {
    const view = this.sessions.view
    if (!view || provider.signal.aborted) return
    const previous = this.current?.provider === provider ? this.current : null
    const sameField = previous && previous.context.from === context.from && previous.context.docUri === context.docUri
    const nextStage = stage ?? (sameField ? previous.stage : 'main')
    const panel = previous?.panel ?? this.sessions.open(() => {
      const state = this.current
      this.current = null
      if (state) this.cancel(state)
    })
    if (!panel) return
    if (!previous) provider.signal.addEventListener('abort', panel.close, { signal: panel.signal })
    const list = previous?.list ?? new SuggestionList(panel,
      resolveAddonBehaviorName(provider.registration.name, currentLocaleLang()), index => this.accept('click', index))
    const state: SuggestionState = {
      provider, panel, list, context, selection: view.state.selection, stage: nextStage,
      request: new AbortController(), items: [], active: -1,
      manualId: sameField && previous.stage === nextStage && previous.context.query === context.query
        ? previous.manualId : undefined,
    }
    this.current = state
    if (previous) this.cancel(previous)
    let published = false
    const publish = (result: AddonSuggestionResult) => {
      if (!this.valid(state)) return
      published = true
      try {
        this.receive(state, result)
      } catch (error) {
        this.fault(state, error)
      }
    }
    try {
      const result = provider.registration.query({ ...context }, { signal: state.request.signal, stage: nextStage, publish })
      if ('then' in result) {
        if (!published) publish({ status: 'loading' })
        void result.then(publish, error => this.fault(state, error))
      } else {
        publish(result)
      }
    } catch (error) {
      this.fault(state, error)
    }
  }

  private receive(state: SuggestionState, result: AddonSuggestionResult): void {
    const frame = 'status' in result ? result : { status: 'ready' as const, items: result }
    const { status } = frame
    if (!['loading', 'failed', 'ready', 'partial'].includes(status)) throw new TypeError('invalid suggestion status')
    const items = status === 'ready' || status === 'partial' ? snapshotSuggestionItems(frame.items) : []
    this.cancelAccept(state)
    state.items = items
    const retained = state.manualId ? items.findIndex(item => item.id === state.manualId) : -1
    if (retained < 0 && status !== 'loading') state.manualId = undefined
    state.active = retained >= 0 ? retained : state.context.query && items.length ? 0 : -1
    state.list.render(items, state.context.from, state.active, status)
  }

  private cancelAccept(state: SuggestionState): void {
    state.pending?.abort()
    state.pending = undefined
  }

  private cancel(state: SuggestionState): void {
    this.cancelAccept(state)
    state.request.abort()
  }

  private fault(state: SuggestionState, error: unknown): void {
    if (this.current !== state || state.request.signal.aborted) return
    state.panel.close()
    state.provider.reportFault(error instanceof Error ? error.message : 'invalid suggestion response')
  }

  /** 本地 revision 覆盖未确认输入；纯 ack 可推进宿主版本，不会改变实际文档。 */
  private valid(state: SuggestionState): boolean {
    if (state !== this.current || state.request.signal.aborted || state.provider.signal.aborted) return false
    const view = this.sessions.view
    const source = view && this.source(view)
    const { context } = state
    if (!view || !source || source.instanceId !== context.instanceId || source.docUri !== context.docUri ||
      source.revision !== context.revision || !view.state.selection.eq(state.selection)) {
      state.panel.close()
      return false
    }
    return true
  }

  private handleKey(key: string): boolean {
    const state = this.current
    if (!state || this.sessions.view?.compositionStarted || !this.valid(state)) return false
    const { registration } = state.provider
    if (registration.onKey) {
      try {
        const item = state.items[state.active]
        const action = registration.onKey({
          context: { ...state.context }, key, stage: state.stage, signal: state.request.signal,
          item: item ? { ...item } : null,
        })
        if (action !== undefined) return this.perform(state, action)
      } catch (error) {
        this.fault(state, error)
        return false
      }
    }
    if (key === 'Tab' || key === 'Enter') return this.accept(key)
    if (key !== 'ArrowDown' && key !== 'ArrowUp') return false
    if (!state.items.length) return false
    this.cancelAccept(state)
    const delta = key === 'ArrowDown' ? 1 : -1
    const last = state.items.length - 1
    state.active = state.active < 0 && delta < 0 ? last : Math.max(0, Math.min(last, state.active + delta))
    state.manualId = state.items[state.active].id
    state.list.select(state.active)
    return true
  }

  private accept(key: 'Enter' | 'Tab' | 'click', index?: number): boolean {
    const state = this.current
    if (!state || this.sessions.view?.compositionStarted || !this.valid(state)) return false
    const item = state.items[index ?? state.active]
    if (!item) return false
    if (state.pending) return true
    const handler = state.provider.registration.onAccept
    if (!handler) return this.perform(state, { kind: 'insert', text: item.insertText, cursorOffset: item.cursorOffset })
    const intent = new AbortController()
    state.pending = intent
    const accept = (action: AddonSuggestionAction) => {
      if (state.pending !== intent || !this.valid(state)) return false
      this.cancelAccept(state)
      return this.perform(state, action)
    }
    try {
      const action = handler({ key, item: { ...item }, stage: state.stage, context: { ...state.context }, signal: intent.signal })
      if (!('then' in action)) return accept(action)
      void action.then(accept, error => {
        if (state.pending === intent) this.fault(state, error)
      })
      return true
    } catch (error) {
      this.fault(state, error)
      return false
    }
  }

  /** 所有明确动作共用该入口，不模拟输入，也不把命令转给别的实例。 */
  private perform(state: SuggestionState, action: AddonSuggestionAction): boolean {
    if (!this.valid(state)) return false
    const { provider, context, panel } = state
    switch (action.kind) {
      case 'close':
        panel.close()
        return true
      case 'refresh':
        this.query(provider, context, state.stage)
        return true
      case 'stage':
        if (!action.stage || typeof action.stage !== 'string' ||
          (action.query !== undefined && typeof action.query !== 'string')) return false
        this.query(provider, { ...context, query: action.query ?? '' }, action.stage)
        return true
      case 'command':
        if (!provider.command(context.instanceId, action.id)) return false
        panel.close()
        return true
      case 'insert':
        return this.insert(state, action)
      default:
        return false
    }
  }

  private insert(state: SuggestionState, action: Extract<AddonSuggestionAction, { kind: 'insert' }>): boolean {
    const view = this.sessions.view
    const { provider, context, panel } = state
    if (!view || typeof action.text !== 'string' || action.text.includes('\r')) return false
    const offset = action.cursorOffset ?? action.text.length
    if (!Number.isInteger(offset) || offset < 0 || offset > action.text.length) return false
    const head = context.from + offset
    if (!action.keepOpen) panel.close()
    let continuation: SuggestionState | null = null
    // apply 在当前实例同步派发，Promise 只等待宿主回执；期间不把 SDK 写回识别为新触发。
    this.writing = true
    try {
      void provider.apply(context.instanceId, {
        revision: context.revision,
        changes: [{ offset: context.from, length: context.to - context.from, text: action.text }],
        selection: { anchor: head, head },
      }).then(result => {
        if (!result.ok && result.reason !== 'view-disposed' && this.sessions.view === view) {
          if (continuation && this.current === continuation) panel.close()
          this.deps.onEditFailed()
        }
      })
    } finally {
      this.writing = false
    }
    if (action.keepOpen && this.current === state) {
      const source = this.source(view)
      if (!source || source.instanceId !== context.instanceId || source.docUri !== context.docUri ||
        source.revision !== context.revision + 1 || view.state.selection.main.head !== head) {
        panel.close()
      } else {
        this.query(provider, {
          ...suggestionSnapshot(view.state, source, context.cause), from: head, to: head, query: '',
        }, state.stage)
        continuation = this.current
      }
    }
    return true
  }
}
