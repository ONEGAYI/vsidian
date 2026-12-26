import { EditorView } from '@codemirror/view'
import type { EditorSelection } from '@codemirror/state'
import type {
  AddonSuggestionAction, AddonSuggestionContext, AddonSuggestionItem, AddonSuggestionResult,
  AddonSuggestionKeyboard, AddonSuggestionCause, AddonSuggestionTriggerContext,
} from '../shared/addonSuggestions'
import { resolveAddonBehaviorName } from '../shared/addonBehaviors'
import { currentLocaleLang } from '../shared/i18n'
import { type AddonSuggestionRegistry, snapshotSuggestionItems, type SuggestionProvider } from './addonSuggestions'
import { allowsSuggestion, enteredSuggestion, matchSuggestion, suggestionSnapshot, type SuggestionSource } from './suggestionTrigger'
import { SuggestionList } from './suggestionList'
import type { ControlActions } from './suggestionControls'
import type { WikilinkService } from './wikilinkSuggest'
import { suggestionPreviewField, SuggestionPreviewLayer } from './suggestionPreview'
import { isLiveEditorTextInput, type SuggestionPanel, type SuggestionSession } from './suggestionSession'
import { arbitrateSuggestionKey } from './suggestionKeyboard'
import type { KeybindingRouter } from './keybindingRouter'
import { builtinSuggestionKey } from '../shared/suggestionPreferences'

const nativeWiki = builtinSuggestionKey('wikilink')

interface SuggestionState {
  provider: SuggestionProvider
  panel: SuggestionPanel
  list: SuggestionList
  context: AddonSuggestionContext
  selection: EditorSelection
  stage: string
  filter?: string
  /** 一次查询独占一个代次；选项或阶段变化时，旧确认不能提交。 */
  request: AbortController
  pending?: AbortController
  manualId?: string
  items: readonly AddonSuggestionItem[]
  active: number
  status: 'loading' | 'partial' | 'ready' | 'failed'
}

interface SuggestionDeps {
  source(): SuggestionSource | null
  onEditFailed(): void
  wikilink: WikilinkService | null
}

/** 只处理本实例的联想。打开和最终确认均从同一实例读取上下文，不从当前全局焦点猜目标。 */
export class SuggestionController {
  private current: SuggestionState | null = null
  private writing = false
  get writingSuggestion(): boolean { return this.writing }
  /** 只读诊断：取当前双链面板的有效凭据，不从列表文字推断版本。 */
  get blockResultVersion(): number | undefined {
    if (this.current?.provider.registration.purpose === 'wikilink' && this.current.stage === 'block') {
      return this.deps.wikilink?.blockResultVersion
    }
  }
  private readonly preview = new SuggestionPreviewLayer(() => this.sessions.view)
  readonly detach: () => void

  constructor(
    private readonly sessions: SuggestionSession,
    private readonly registry: AddonSuggestionRegistry,
    private readonly deps: SuggestionDeps,
  ) {
    this.detach = registry.attach(this)
  }

  reconcile(): void {
    const key = this.current?.provider.key
    if (key && !this.registry.resolved().some(row => row.key === key)) this.sessions.close()
  }

  /** 双链允许在同一字段内移动，不发起新查询。离开该字段后按通用移入规则重新判定。 */
  moveWithinField(view: EditorView): boolean {
    const state = this.current
    if (state?.provider.registration.purpose !== 'wikilink') return false
    const field = this.deps.wikilink?.fieldAtCaret()
    if (!field || field.stage !== state.stage ||
      (field.stage === 'file' ? field.innerFrom : field.anchorFrom) !== state.context.from) return false
    this.cancelAccept(state)
    if (!view.state.selection.eq(state.selection)) this.deps.wikilink?.cancelVerification()
    state.selection = view.state.selection
    return true
  }

  composing(): void {
    const state = this.current
    if (!state) return
    if (state.provider.registration.purpose === 'wikilink' && this.deps.wikilink?.hasTarget()) {
      // 定稿前保留面板，不重查拼音，不接收旧结果或提交旧高亮。
      this.cancel(state)
    } else state.panel.close()
  }

  cycle(): boolean {
    const view = this.sessions.view
    if (!view || !this.sessions.active || !this.sessions.hasFocus || this.current?.panel.composing) return false
    const cause = this.current?.context.cause
    if (!cause || cause === 'direct') return false
    return this.choose(view, cause, undefined, undefined, true)
  }

  cycleFilter(step: -1 | 1): boolean {
    const state = this.current
    const filters = state?.provider.registration.controls?.filters
    if (!state || !filters || filters.length < 2 || !this.canAct(state)) return false
    const index = filters.findIndex(filter => filter.id === state.filter)
    const next = filters[(index + step + filters.length) % filters.length]
    this.query(state.provider, state.context, state.stage, next.id)
    return true
  }

  owns(target: EventTarget | null): boolean {
    const view = this.sessions.view
    return !!this.current && !!view && (isLiveEditorTextInput(view, target) ||
      target instanceof Node && this.current.panel.element.contains(target))
  }

  keyboard(event: KeyboardEvent, router: KeybindingRouter, allowWrites: boolean): void {
    const state = this.current
    if (!state) return
    const { panel, list } = state
    const search = list.controls?.isSearch(event.target)
    const source = search ? 'search' : event.target instanceof Node && panel.element.contains(event.target) ? 'control' : 'editor'
    arbitrateSuggestionKey(event, {
      source, signal: panel.signal, policy: state.provider.registration.keyPolicy,
      composing: panel.composing || !!this.sessions.view?.compositionStarted,
      gridKey: list.grid && (search ? !!list.controls?.searchGridKey(event) :
        event.key === 'ArrowLeft' || event.key === 'ArrowRight'),
      escape: () => this.sessions.escape(),
      handle: (keyboard, notify, defaults) => this.current === state && this.handleKey(keyboard, notify, defaults),
    }, router, allowWrites)
  }

  readonly extension = suggestionPreviewField

  private source(view: EditorView): SuggestionSource | null {
    const { state } = view
    if (view !== this.sessions.view || !this.sessions.hasFocus || view.compositionStarted ||
      state.readOnly || !state.facet(EditorView.editable) ||
      state.selection.ranges.length !== 1) return null
    return this.deps.source()
  }

  update(view: EditorView, cause: AddonSuggestionCause | null, directKey?: string, previousHead?: number): boolean {
    if (this.writing) return false
    return this.choose(view, cause, directKey, previousHead)
  }

  private choose(
    view: EditorView, cause: AddonSuggestionCause | null, directKey?: string, previousHead?: number, cycle = false,
  ): boolean {
    const source = cause && this.source(view)
    if (cause && source) {
      const rows = this.registry.resolved()
      const currentKey = this.current?.provider.key
      const index = this.sessions.active ? rows.findIndex(r => r.key === currentKey) : -1
      // 轮换从下一项起，排除自身。正文继续输入时优先留在当前用途；不改持久顺序。
      const candidates = index < 0 || cause === 'invoke' && !cycle ? rows
        : cycle ? [...rows.slice(index + 1), ...rows.slice(0, index)]
          : [rows[index], ...rows.filter(r => r.key !== currentKey)]
      let snapshot: AddonSuggestionTriggerContext | undefined
      for (const row of candidates) {
        if (cause === 'direct' && row.key !== directKey) continue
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
          if (this.openWikilink(provider, context.cause)) return true
          continue
        }
        if (cycle && !this.sessions.editorFocused) view.focus()
        this.query(provider, context)
        return !!this.current
      }
    }
    if (!cycle && cause !== 'invoke' && cause !== 'direct') this.current?.panel.close()
    return false
  }

  private controlActions(panel: SuggestionPanel): ControlActions {
    const active = () => {
      const state = this.current
      return state?.panel === panel && this.canAct(state) ? state : null
    }
    return {
      search: query => {
        const state = active()
        if (!state || state.context.query === query) return
        this.query(state.provider, { ...state.context, query }, state.stage)
      },
      filter: id => {
        const state = active()
        if (state && state.filter !== id) this.query(state.provider, state.context, state.stage, id)
      },
      button: action => {
        const state = active()
        if (!state) return
        if (action.kind === 'accept') this.accept('click')
        else this.perform(state, action)
      },
    }
  }

  /** 仅由用途仲裁传入已选的实现；以本实例的实际双链字段重算查询和替换范围。 */
  private openWikilink(provider: SuggestionProvider, cause: AddonSuggestionCause): boolean {
    const view = this.sessions.view
    const source = view && this.source(view)
    if (!view || !source || provider.signal.aborted || provider.registration.purpose !== 'wikilink' ||
      !this.registry.resolved().some(row => row.key === provider.key)) return false
    const domain = this.deps.wikilink
    const field = domain?.fieldAtCaret()
    if (!domain || !field) return false
    if (!this.sessions.editorFocused) view.focus()
    const from = field.stage === 'file' ? field.innerFrom : field.anchorFrom
    const to = field.stage === 'file' ? field.fileTo : field.anchorTo
    const snapshot = suggestionSnapshot(view.state, source, cause)
    this.query(provider, {
      ...snapshot, from, to, query: view.state.sliceDoc(from, snapshot.head),
    }, field.stage)
    return this.current?.provider === provider
  }

  /** 同一面板可多次重查/转阶段；每次都换代，且只复用同字段同查询的手动高亮。 */
  private query(provider: SuggestionProvider, context: AddonSuggestionContext, stage?: string, selectedFilter?: string): void {
    const view = this.sessions.view
    if (!view || provider.signal.aborted) return
    const previous = this.current?.provider === provider ? this.current : null
    const sameField = previous && previous.context.from === context.from && previous.context.docUri === context.docUri
    const nextStage = stage ?? (sameField ? previous.stage : 'main')
    const panel = previous?.panel ?? this.sessions.open(() => {
      const state = this.current
      this.current = null
      if (state) this.cancel(state)
    }, () => {
      // 独立搜索和自绘控件都可能开始组词。即使最终查询未变，旧确认也不能复活。
      const state = this.current
      if (!state) return
      this.cancelAccept(state)
      if (state.provider.registration.purpose === 'wikilink') this.deps.wikilink?.cancelIntent()
    })
    if (!panel) return
    if (!previous) provider.signal.addEventListener('abort', panel.close, { signal: panel.signal })
    const controls = provider.registration.controls
    const filter = selectedFilter ?? previous?.filter ?? controls?.filters?.[0]?.id
    const list = previous?.list ?? new SuggestionList(panel,
      resolveAddonBehaviorName(provider.registration.name, currentLocaleLang()), index => this.accept('click', index),
      controls || provider.layout || provider.render || provider.cell ? {
        controls: controls ?? {}, actions: this.controlActions(panel), layout: provider.layout, render: provider.render, cell: provider.cell,
      } : undefined)
    if (!previous && provider.key === nativeWiki && this.deps.wikilink) {
      list.compact = this.deps.wikilink.compactList(panel, () => {
        const state = this.current
        if (state?.panel === panel) list.render(state.items, state.context.from, state.active, state.status)
      })
    }
    list.setStage(nextStage)
    list.controls?.sync(context.query, filter)
    const state: SuggestionState = {
      provider, panel, list, context, selection: view.state.selection, stage: nextStage, filter,
      request: new AbortController(), items: [], active: -1, status: 'loading',
      manualId: sameField && previous.stage === nextStage && previous.filter === filter && previous.context.query === context.query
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
      const request = { signal: state.request.signal, sessionSignal: panel.signal, stage: nextStage, filter, publish }
      const wikilink = provider.registration.purpose === 'wikilink'
        ? this.deps.wikilink?.bindQuery(request, error => this.fault(state, error)) : undefined
      const result = provider.registration.query({ ...context }, { ...request, wikilink })
      if ('then' in result) {
        if (!published) publish({ status: 'loading' })
        void result.then(publish, error => this.fault(state, error))
      } else if (!published || !('status' in result) || result.status !== 'loading') {
        // 同步传输可能已发布首帧；不能用返回的 loading 倒盖真实结果。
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
    state.status = status
    state.items = items
    const retained = state.manualId ? items.findIndex(item => item.id === state.manualId) : -1
    if (retained < 0 && status !== 'loading') state.manualId = undefined
    const initial = state.provider.registration.initialSelection ?? 'auto'
    state.active = retained >= 0 ? retained : initial === 'first' ? items.findIndex(item => !item.disabled)
      : initial === 'auto' && state.context.query && items.length ? 0 : -1
    state.list.render(items, state.context.from, state.active, status,
      state.provider.decorateList?.bind(state.provider, this.sessions.view!))
    this.paintActive(state)
  }

  private paintActive(state: SuggestionState): void {
    const { preview } = state.provider
    const item = state.items[state.active]
    try {
      const custom = state.list.controls?.custom
      if (custom) {
        const { items, panel, context, stage, filter, status } = state
        custom.draw({
          items, stage, filter, status, query: context.query, activeId: item?.id ?? null,
          search: query => {
            if (this.valid(state) && query !== context.query) {
              this.query(state.provider, { ...context, query }, stage)
            }
          },
          accept: (id, key) => {
            const index = items.findIndex(candidate => candidate.id === id)
            return index >= 0 && this.valid(state) && this.accept(key, index)
          },
        })
        if (!this.valid(state) || state.items !== items || state.items[state.active] !== item) return
        panel.show(context.from)
      }
      if (!preview || !item) return this.preview.clear()
      const description = preview.render({ context: { ...state.context }, item: { ...item }, stage: state.stage })
      // 回调期间也可能主动注销、发布下一帧或关闭联想。
      if (!this.valid(state) || preview.signal.aborted || state.items[state.active] !== item) return
      this.preview.set(description, state.context.to, item.insertText, preview.signal)
    } catch (error) {
      this.fault(state, error)
    }
  }

  private cancelAccept(state: SuggestionState): void {
    const pending = state.pending
    state.pending = undefined
    pending?.abort()
  }

  private cancel(state: SuggestionState): void {
    this.preview.clear()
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

  private canAct(state: SuggestionState): boolean {
    return !state.panel.composing && !this.sessions.view?.compositionStarted && this.valid(state)
  }

  private handleKey(keyboard: AddonSuggestionKeyboard, notify: boolean, defaults: boolean): boolean {
    const { key } = keyboard
    const state = this.current
    if (!state || !this.canAct(state)) return false
    const { registration } = state.provider
    if (state.stage === 'block' && registration.purpose === 'wikilink' && this.deps.wikilink?.hasPendingBlockAccept()) {
      return defaults && ['Enter', 'Tab', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', '|'].includes(key)
    }
    if (notify && registration.onKey) {
      try {
        const item = state.items[state.active]
        const action = registration.onKey({
          context: { ...state.context }, key, keyboard, stage: state.stage, filter: state.filter, signal: state.request.signal,
          item: item ? { ...item } : null,
        })
        if (action !== undefined) {
          const rejectConfirm = defaults && (key === 'Enter' || key === 'Tab') && !this.confirmableItem(state)
          return this.perform(state, action, undefined, undefined, rejectConfirm)
        }
      } catch (error) {
        this.fault(state, error)
        return false
      }
    }
    if (!defaults) return false
    if (key === 'Tab' || key === 'Enter') return this.accept(key)
    if (registration.purpose === 'wikilink' && (key === '#' || key === '^' || key === '|')) {
      return this.performWikilink(state, key, state.items[state.active])
    }
    const next = state.list.nextIndex(key, state.active)
    if (next === undefined) {
      // 双链加载及空态仍归列表导航，不让方向键误移正文光标并关闭面板。
      return registration.purpose === 'wikilink' && (key === 'ArrowDown' || key === 'ArrowUp')
    }
    this.cancelAccept(state)
    if (registration.purpose === 'wikilink') this.deps.wikilink?.cancelIntent()
    const last = state.items.length - 1
    if (key === 'ArrowDown' && state.active === last && state.items[last].wikilink &&
      this.deps.wikilink?.files.more(state.request.signal)) return true
    state.active = next
    state.manualId = state.items[state.active].id
    state.list.select(state.active)
    this.paintActive(state)
    return true
  }

  private confirmableItem(state: SuggestionState, index?: number): AddonSuggestionItem | null {
    const item = state.items[index ?? state.active]
    return item && !item.disabled ? item : null
  }

  private accept(key: 'Enter' | 'Tab' | 'click', index?: number): boolean {
    const state = this.current
    if (!state || !this.canAct(state)) return false
    const item = this.confirmableItem(state, index)
    if (!item) return false
    if (state.pending || (state.stage === 'block' && state.provider.registration.purpose === 'wikilink' &&
      this.deps.wikilink?.hasPendingBlockAccept())) return true
    if (state.provider.registration.purpose === 'wikilink') {
      this.deps.wikilink?.cancelVerification()
      // 鼠标或自绘控件明确点选时，同样只允许重查后仍高亮的那一项兑现。
      if (index !== undefined) {
        state.active = index
        state.manualId = item.id
        state.list.select(index)
      }
    }
    const handler = state.provider.registration.onAccept
    if (!handler) return this.perform(state, item.wikilink ? { kind: 'wikilink' }
      : { kind: 'insert', text: item.insertText, cursorOffset: item.cursorOffset }, item)
    const intent = new AbortController()
    state.pending = intent
    const accept = (action: AddonSuggestionAction) => {
      if (state.pending !== intent) return false
      try {
        return this.perform(state, action, item, key)
      } catch (error) {
        // Promise 的拒绝处理器捕获不到兑现回调读取组件动作时抛出的异常。
        this.fault(state, error)
        return false
      } finally {
        if (state.pending === intent) this.cancelAccept(state)
      }
    }
    try {
      const action = handler({ key, item: { ...item }, stage: state.stage, filter: state.filter,
        context: { ...state.context }, signal: intent.signal })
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

  /** 按实际按键和已显示的候选委托；不接受由组件指定的字段、来源或目标。 */
  private performWikilink(
    state: SuggestionState, key: 'confirm' | '#' | '^' | '|', item?: AddonSuggestionItem,
  ): boolean {
    const domain = this.deps.wikilink
    if (!domain || !this.canAct(state)) return false
    this.writing = true
    try {
      const selection = state.selection
      return domain.perform(state.request.signal, state.stage, key, item, state.panel.close, () => {
        if (!this.openWikilink(state.provider, 'input')) state.panel.close()
      }, verified => {
        // 重查回包先更新列表。旧意图不得移给新高亮，也不能绕开会话的写入门控。
        if (!this.canAct(state) || !selection.eq(state.selection)) return
        const current = state.items[state.active]
        if (current?.id !== verified.id || current.wikilink !== verified.wikilink) return
        this.performWikilink(state, key, current)
      })
    } finally {
      this.writing = false
    }
  }

  /** 所有明确动作共用该入口，不模拟输入，也不把命令转给别的实例。 */
  private perform(state: SuggestionState, action: AddonSuggestionAction, accepted?: AddonSuggestionItem,
    key?: 'Enter' | 'Tab' | 'click', rejectConfirm = false): boolean {
    if (!this.canAct(state)) return false
    const { provider, context, panel } = state
    switch (action.kind) {
      case 'wikilink':
        if (rejectConfirm || !accepted || provider.registration.purpose !== 'wikilink') return false
        return this.performWikilink(state, 'confirm', accepted)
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
      case 'command': {
        if (rejectConfirm) return false
        const id = action.id
        // 组件动作可能含 getter；读取后复核原代次、意图与选区，不采用回调传回的候选。
        if (!this.canAct(state) || (accepted && (!state.pending || !state.items.includes(accepted)))) return false
        const confirmation = accepted && key ? {
          context: { ...context }, item: { ...accepted }, stage: state.stage, filter: state.filter, key,
        } : undefined
        this.writing = true
        try {
          if (!provider.command(context.instanceId, id, confirmation)) return false
        } finally {
          this.writing = false
        }
        panel.close()
        return true
      }
      case 'insert':
        if (rejectConfirm) return false
        return this.insert(state, action)
      default:
        return false
    }
  }

  private insert(state: SuggestionState, action: Extract<AddonSuggestionAction, { kind: 'insert' }>): boolean {
    const view = this.sessions.view
    const { provider, context, panel } = state
    // 在关闭会话前读取完组件对象，校验和提交只使用本次读取的值。
    const { text, cursorOffset, keepOpen } = action
    if (!view || typeof text !== 'string' || text.includes('\r')) return false
    const offset = cursorOffset ?? text.length
    if (!Number.isInteger(offset) || offset < 0 || offset > text.length || !this.canAct(state)) return false
    const head = context.from + offset
    if (!keepOpen) panel.close()
    let continuation: SuggestionState | null = null
    // apply 在当前实例同步派发，Promise 只等待宿主回执；期间不把 SDK 写回识别为新触发。
    this.writing = true
    try {
      void provider.apply(context.instanceId, {
        revision: context.revision,
        changes: [{ offset: context.from, length: context.to - context.from, text }],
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
    if (keepOpen && this.current === state) {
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
