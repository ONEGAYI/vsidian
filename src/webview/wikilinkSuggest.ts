// 双链领域服务与紧凑候选绘制（工单 #376 T01 + #378 T03 + #379 T04 + #380 T05 +
// #381 T06）：新建闭合双链 `[[]]` / `![[]]`、既有双链目标区重编辑、#／^／|
// 转阶段和受控确认。输入仲裁、按键、高亮和生命周期归 SuggestionController。
//
// 职责与边界（规格 docs/specs/wikilink-completion.md「技术设计与实施边界」）：
// - 识别是**新增局部逻辑**（shared/wikilinkField），只服务联想触发；完整
//   渲染解析器（shared/wikilink.ts）语义不动。代码上下文/前端头区不启用
//   候选（inCodeContext 环境守卫）。#381 T06 起表格格内启用：格内容窗口
//   + `\|` 转义分隔符（pipeEscape），矩形蒙版态（tableRegionField 在场）
//   仍不识别。
// - 会话只认单个折叠光标的可编辑 Live 正文：多 range／非空选区、IME 组合
//   期、暂停、源码模式与 Reading 不接管。纯光标移动不发起新查询；移出
//   目标字段（按阶段：文件字段或锚点字段）、切模式、暂停、外部同步与
//   实例释放关闭候选。
// - 再次触发只认目标区（| 之前）的用户输入／删除；显示文字编辑、纯光标
//   移动与用户以外的正文变更不重开（规格「触发、关闭与再次触发」）。
// - 查询经内部消息协议（wikilink.query / wikilink.query.result 与
//   #379 T04 的 wikilink.heading.query / .result）：reqId 请求配对 +
//   generation 查询代次双守卫，迟到响应一律拒收；宿主不可用时显示真实
//   状态、允许手写、不伪装空结果。同一查询的更新帧按候选身份保留手动
//   高亮；身份消失时空查询回无高亮、非空查询取首项。
// - 转阶段（#378 T03）：#／^ 接受文件阶段高亮并切标题/块阶段；块标记
//   形成现有 `#^` 语法且已有 # 不重复补；| 接受当前阶段真实高亮，进显示
//   文字并关闭候选，无高亮保留原输入。加载/失败状态行只作提示，不可
//   确认、不写正文，Enter/Tab 落穿。
// - 标题阶段（#379 T04）：出站标题查询（宿主按来源相对语义解析为明确
//   Markdown 目标并读当前正文；target 空白＝省略文件名，宿主按当前文档
//   枚举——本文件锚点，2026-10-14 修复）；候选显示标题与层级/行号，重复
//   标题独立身份全部展示不合并，确认/竖线替换整个锚点字段（无手写别名
//   且目标为显式文件名时补文件名默认别名；省略文件名的本文件锚点不补），
//   选中规范化同名项以 toast 提示定位风险并**继续接受**（不改跳转语义）。
// - 键位是**候选会话内的固定控件按键**（↑↓ 移动高亮、Enter/Tab 确认、
//   Esc 关闭、#／^／| 转阶段），仅在会话内消费，未命中一律 return false
//   落穿既有围栏越界/表格切格/缩进/列表延续链；不注册快捷键操作表、
//   不经全局 keybindingRouter（评估记录见 docs/specs/keybindings.md）。
// - 候选浮层锚定实际 EditorView 的目标位置（当前阶段字段起点），不夺
//   正文焦点；行结构为 listbox/option 语义 + 键盘高亮类。
//
import { EditorSelection, EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import {
  findWikilinkTargetField,
  planWikilinkFieldEdit,
  type WikilinkBlockPlanItem,
  type WikilinkPhaseKey,
  type WikilinkPlanItem,
  type WikilinkTargetField as SuggestOrigin,
} from '../shared/wikilinkField'
import type {
  HostToWebview,
  WebviewToHost,
  WikilinkCandidateItem,
  WikilinkHeadingItem,
} from '../shared/protocol'
import type { AddonSuggestionQuery, AddonSuggestionItem } from '../shared/addonSuggestions'
import { WikilinkAnchors, type AnchorFrame } from './wikilinkAnchors'
import { WikilinkFiles, type FileFrame, type WikilinkQueryDeps } from './wikilinkFiles'
import { t } from '../shared/i18n'
import { inCodeContext } from './symbolAutocomplete'
import { tableRegionField } from './tableRegionSelection'
import { liveDecorationsField } from './liveDecorations'
import { tableRowsAt } from './tableEditing'
import type { TableRowInfo } from './tableStructure'
import type { CompactList } from './suggestionList'
import type { SuggestionPanel, SuggestionSession } from './suggestionSession'
import { isEscapedAt, scanCodeSpans } from '../shared/tableCells'
import type { AddonSuggestionRegistry } from './addonSuggestions'
import './wikilinkSuggest.css'

/** 与外部实现同一用途、同一查询及受控确认；区别只在紧凑列表的绘制。 */
export function registerWikilinkSuggestions(registry: AddonSuggestionRegistry): () => void {
  const result = registry.register({
    addonId: '@builtin', generation: 0,
    command: () => false,
    // 只允许向双链服务提交候选，不使用通用文本替换。
    apply: async () => ({ ok: false, reason: 'invalid-request' }),
    reportFault: detail => console.warn('[vsidian] wikilink suggestion:', detail),
  }, {
    id: 'wikilink', purpose: 'wikilink', name: t('wikilinkSuggest.list.ariaLabel'),
    trigger: context => context.field?.kind === 'wikilink-file' ||
      context.field?.kind === 'wikilink-heading' || context.field?.kind === 'wikilink-block',
    query(_context, { wikilink }) {
      if (!wikilink) return []
      if (wikilink.stage === 'file') return wikilink.files()
      if (wikilink.stage === 'heading') return wikilink.headings()
      return wikilink.blocks()
    },
  })
  if (!result.ok) throw new Error('wikilink suggestion: ' + result.reason)
  return result.dispose
}

/** 浮层类名（公开样式契约 chrome 域 wikilink-suggest 类目；单一事实源
 *  src/shared/styleContract.ts） */
export const WIKILINK_SUGGEST_CLASS_NAMES = {
  popup: 'vsidian-wikilink-suggest',
  list: 'vsidian-wikilink-suggest-list',
  item: 'vsidian-wikilink-suggest-item',
  itemActive: 'vsidian-wikilink-suggest-item-active',
  status: 'vsidian-wikilink-suggest-status',
  hints: 'vsidian-wikilink-suggest-hints',
  name: 'vsidian-wikilink-suggest-name',
  dir: 'vsidian-wikilink-suggest-dir',
  highlight: 'vsidian-wikilink-suggest-hl',
} as const

/** 会话外部依赖（实例注入；不出站通道/会话身份不归本模块所有） */
interface WikilinkSuggestDeps {
  suggestions: SuggestionSession
  send(message: WebviewToHost): void
  /** 实例目标会话（未 init 时 null——此时不出站查询） */
  getSession(): { sessionId: string; docUri: string } | null
  isLiveActive(): boolean
  isSuspended(): boolean
  isComposing?(): boolean
  /** 轻提示通道（#379 T04 重复标题风险提示；缺省静默跳过——无 toast 面
   *  的装配环境不阻塞确认） */
  showToast?(text: string, severity: 'neutral' | 'warning' | 'error'): void
  /** 本地是否有**尚未出站**的编辑（IME 组合中/空白组合暂缓/暂缓未发集；
   *  F3——无 ID 块接受出站前核对：sameDoc 回包的宿主系 markerLfOffset
   *  基于权威文本，未出站编辑宿主收不到（whenEditsSettled 也不等），
   *  此窗口内接受会让插入点在本地系错位破坏正文。已出站在途的请求不
   *  在此列——宿主会等其应用后再装载，文本与本地一致。缺省视为无
   *  暂缓（不阻塞确认） */
  hasUnsentLocalEdits?(): boolean
  /** 主动推进暂缓编辑出站（flush 定时提前；F3 与核对配套） */
  scheduleFlush?(): void
}

/** 最近一次接受的查询结果（真实状态面；阶段化——文件/标题/块） */
type SuggestResult = FileFrame | AnchorFrame

/** 无 ID 块接受在途（#380 T05）：reqId 配对 + 接受键语义 + 会话身份快照。
 *  在途期间浮层显示「正在补写块 ID…」；会话重建/关闭时发 cancel 让宿主
 *  守卫撤回已补写的标记（V01 场景 6 收尾） */
interface PendingBlockAccept {
  reqId: number
  generation: number
  signal: AbortSignal
  field: SuggestOrigin
  doc: EditorState['doc']
  close(): void
  /** 接受键（Enter/Tab=confirm、|=进显示文字）——结果到达时按原语义组计划 */
  key: 'confirm' | '|'
  /** 出站时的会话身份（cancel 时可能当前会话已重建，用快照） */
  sessionId: string
  docUri: string
}

/** 字段身份全量比较（去重守卫用）：任何边界变化（如光标右侧闭围栏被删）
 *  都产生新 origin——陈旧边界会让「移出字段关闭」误判在界内 */
function sameOrigin(a: SuggestOrigin, b: SuggestOrigin): boolean {
  return a.stage === b.stage && a.embed === b.embed && a.innerFrom === b.innerFrom &&
    a.fileTo === b.fileTo && a.closeFrom === b.closeFrom && a.hashAt === b.hashAt &&
    a.anchorFrom === b.anchorFrom && a.anchorTo === b.anchorTo && a.pipeAt === b.pipeAt &&
    a.pipeWidth === b.pipeWidth
}

const fileResultFreshByPopup = new WeakMap<HTMLElement, () => boolean>()

/** 诊断快照读取浮层所属实例的文件枚举新鲜度，嵌入实例与主文档同口径。 */
export function wikilinkFileResultFresh(popup: HTMLElement): boolean {
  return fileResultFreshByPopup.get(popup)?.() ?? false
}

export class WikilinkService {
  /** 出站请求序号（实例内单调；应答配对键） */
  private reqSeq = 0
  readonly files: WikilinkFiles
  private readonly anchors: WikilinkAnchors
  /** 仅内置紧凑列表借此重绘补写状态；会话、查询和高亮由 SuggestionController 持有。 */
  private compact?: { panel: SuggestionPanel; refresh(): void }
  /** 无 ID 块接受在途（#380 T05） */
  private pendingBlockAccept: PendingBlockAccept | null = null

  constructor(private readonly deps: WikilinkSuggestDeps) {
    const transport: WikilinkQueryDeps = {
      current: () => deps.isLiveActive() && !deps.isSuspended() ? deps.getSession() : null,
      nextId: () => ++this.reqSeq,
      send: message => deps.send(message),
    }
    this.files = new WikilinkFiles(transport)
    this.anchors = new WikilinkAnchors(transport)
  }

  private get view(): EditorView | null {
    return this.deps.suggestions.view
  }

  /** 测试钩子：等本实例的高亮文件候选变新，再走真实 keymap 派发一次。 */
  testConfirmFile({ name, deadline, key = 'Enter' }: { name: string; deadline: number; key?: 'Enter' | '#' }): void {
    const view = this.view
    if (!view) return
    const classes = WIKILINK_SUGGEST_CLASS_NAMES
    const pressWhenFresh = () => {
      if (this.view !== view || !this.deps.isLiveActive() || Date.now() >= deadline) return
      const popup = this.compact?.panel.element
      const activeName = popup?.querySelector(`.${classes.itemActive} .${classes.name}`)?.textContent
      if (activeName === name && this.files.fresh) {
        view.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
        return
      }
      setTimeout(pressWhenFresh, 25)
    }
    pressWhenFresh()
  }

  handleResult(message: Extract<HostToWebview, { kind: 'wikilink.query.result' }>): void {
    this.files.handleResult(message)
  }

  handleHeadingResult(message: Extract<HostToWebview, { kind: 'wikilink.heading.query.result' }>): void {
    this.anchors.handleResult(message)
  }

  handleBlockResult(message: Extract<HostToWebview, { kind: 'wikilink.block.query.result' }>): void {
    if (!this.pendingBlockAccept) this.anchors.handleResult(message)
  }

  /**
   * 无 ID 块接受结果入站（#380 T05）：pendingBlockAccept 的 reqId 配对 +
   * 会话身份/generation 守卫。ok=true → 复核字段身份后按原接受键组编辑
   * 计划一笔 dispatch（sameDoc 时标记插入并入同一事务——一笔受控操作），
   * 关闭会话并回 linked（因果登记）；字段漂移/守卫不符 → cancel 让宿主守卫
   * 撤回；ok=false → toast 保留输入（会话与候选原样，可重试或 Esc）。
   */
  handleBlockAcceptResult(message: Extract<HostToWebview, { kind: 'wikilink.block.accept.result' }>): void {
    const pending = this.pendingBlockAccept
    if (pending === null || message.reqId !== pending.reqId || message.generation !== pending.generation ||
      pending.docUri !== message.docUri || pending.sessionId !== message.sessionId) {
      return
    }
    const current = this.deps.getSession()
    if (!current || current.sessionId !== message.sessionId || current.docUri !== message.docUri) {
      this.cancelPendingBlockAccept('stale-result')
      return
    }
    if (this.deps.isSuspended() || !this.deps.isLiveActive()) {
      this.cancelPendingBlockAccept('stale-result')
      return
    }
    if (!message.ok) {
      // 失败保留输入并提示（规格：不能先写虚构 ID；目标变化/只读/失败真实分态）。
      // F4：target-changed（目标版本已变——典型为 IME 定稿/暂缓编辑落地
      // 晚于查询结果）不 toast 也不就此了结——重发当前阶段查询刷新 result
      // （含新 targetVersion），用户重按确认即成功；否则过期版本重试恒败
      this.pendingBlockAccept = null
      if (message.reason === 'target-changed') {
        this.anchors.refresh()
      } else {
        this.deps.showToast?.(t('wikilinkSuggest.toast.blockAcceptFailed'), 'warning')
      }
      this.compact?.refresh()
      return
    }
    const blockId = message.blockId ?? ''
    if (blockId === '' || (message.sameDoc === true &&
      (typeof message.markerLfOffset !== 'number' || message.markerLfOffset > pending.doc.length ||
        !message.markerText || !message.markerText.endsWith('^' + blockId)))) {
      this.cancelPendingBlockAccept('stale-result')
      return
    }
    const view = this.view
    const field = this.fieldAtCaret()
    if (!view || !field || pending.signal.aborted || pending.doc !== view.state.doc || !sameOrigin(pending.field, field)) {
      // 字段身份漂移/会话已重建：放弃本地插入，宿主守卫撤回已补写标记
      this.cancelPendingBlockAccept('stale-result')
      return
    }
    const head = view.state.selection.main.head
    // PR648-001：`|` 的接受意图绑定发起时的锚点末位置——回包前纯光标
    // 移动到锚点中部（会话保留、文档未变）说明用户已转入手动编辑，位
    // 置语义下不应引用新 ID：放弃本地插入、宿主守卫撤回已补写标记、不
    // 发 linked。Enter/Tab 的确认语义不受位置限制，回包仍按原路径消费
    if (pending.key !== 'confirm' && head < field.anchorTo) {
      this.cancelPendingBlockAccept('mid-field')
      return
    }
    const blockItem: WikilinkBlockPlanItem = { blockId, alias: message.alias ?? '' }
    const plan = planWikilinkFieldEdit(field, pending.key, head, null, null, blockItem)
    if (!plan) {
      this.cancelPendingBlockAccept('stale-result')
      return
    }
    const changes = [...plan.changes]
    let cursorTo = plan.cursorTo
    if (message.sameDoc === true &&
      typeof message.markerLfOffset === 'number' && typeof message.markerText === 'string') {
      // 同文档合笔：标记插入并入同一事务（一次 undo 同时回退标记与链接，
      // V01 场景 2 验证路径；两段编辑不重叠——标记在块尾行行尾，链接在
      // 当前行字段内；CM6 changes 乱序自动排序）。
      // F8：cursorTo 为字段内编辑后的新坐标，标记插入点在字段上方
      // （markerLfOffset < 字段起点）时，字段整体右移——selection 坐标
      // 按新文档语义需平移 markerText.length，否则光标落链接内部（早
      // markerText.length 处）
      changes.push({ from: message.markerLfOffset, to: message.markerLfOffset, insert: message.markerText })
      if (message.markerLfOffset < field.innerFrom) {
        cursorTo += message.markerText.length
      }
    }
    this.pendingBlockAccept = null
    pending.close()
    // 事务可能被编辑保护器拒绝。只有预期变更确实进入来源时才登记因果。
    const expected = view.state.changes(changes).apply(pending.doc)
    let linked = false
    try {
      this.dispatchPlan(view, changes, cursorTo)
      linked = view.state.doc.eq(expected)
    } finally {
      this.deps.send({
        kind: linked ? 'wikilink.block.linked' : 'wikilink.block.cancel',
        sessionId: pending.sessionId,
        docUri: pending.docUri,
        reqId: pending.reqId,
      })
    }
  }

  /** 确认补写会触发索引失效；在途意图仍以宿主版本核验和确认回包为准。 */
  handleInvalidate(): void {
    this.files.invalidate()
    if (!this.pendingBlockAccept) this.anchors.invalidate()
  }

  hasPendingBlockAccept(): boolean {
    return this.pendingBlockAccept !== null
  }

  /** 组合中只判断目标是否仍存在，不查询、不提交中间输入。 */
  hasTarget(): boolean {
    const state = this.view?.state
    return !!state && !!this.recognizeAt(state, state.selection.main.head)
  }

  /** 组件入口不接受外部来源或路径。打开、出站、确认均重新读取本实例字段。 */
  fieldAtCaret(): SuggestOrigin | undefined {
    const view = this.view
    if (!view || !this.editableNow(view.state) || this.deps.isComposing?.() || view.compositionStarted) return
    const { selection } = view.state
    if (selection.ranges.length !== 1 || !selection.main.empty) return
    const field = this.recognizeAt(view.state, selection.main.head)
    return field ?? undefined
  }

  private bindField(field: SuggestOrigin, target: string, query: string,
    request: AddonSuggestionQuery, fault: (error: unknown) => void) {
    if (field.stage !== request.stage) return
    return field.stage === 'file'
      ? this.files.bind(field, query, request, fault)
      : this.anchors.bind(field, target, query, request, fault)
  }

  bindQuery(request: AddonSuggestionQuery, fault: (error: unknown) => void) {
    const field = this.fieldAtCaret()
    const state = this.view?.state
    if (!field || !state) return
    const target = state.sliceDoc(field.innerFrom, field.fileTo)
    const from = field.stage === 'file' ? field.innerFrom : field.anchorFrom
    return this.bindField(field, target, state.sliceDoc(from, state.selection.main.head), request, fault)
  }

  cancelIntent(): void {
    this.anchors.cancelIntent()
    this.cancelPendingBlockAccept('stale-result')
  }

  /** 内置与组件共用按键意图。只有明确确认或字段末转阶段消费候选，正文写回一次。 */
  perform(
    signal: AbortSignal, stage: string, key: WikilinkPhaseKey, selected: AddonSuggestionItem | undefined,
    close: () => void, continueAtCaret: () => void, highlighted: () => AddonSuggestionItem | undefined,
  ): boolean {
    const view = this.view
    const field = this.fieldAtCaret()
    if (!view || signal.aborted || !field || field.stage !== stage) return false
    if (this.pendingBlockAccept) return true
    this.cancelIntent()
    const head = view.state.selection.main.head
    const target = view.state.sliceDoc(field.innerFrom, field.fileTo)
    let file: WikilinkPlanItem | null = null
    let heading: WikilinkHeadingItem | null = null
    if (selected && field.stage === 'file' && (key === 'confirm' || head === field.fileTo)) {
      // 已手写完整目标时，分隔符不依赖旧枚举；不能用组件提供的 insertText 替代原路径。
      if (key === 'confirm' || this.files.original(selected)?.insertPath !== target) {
        file = this.files.resolve(signal, field, selected) ?? null
        if (!file) return true
      }
    }
    let block: WikilinkBlockPlanItem | null = null
    if (selected && field.stage !== 'file' && (key === 'confirm' || (key === '|' && head === field.anchorTo))) {
      const doc = view.state.doc
      const entry = this.anchors.resolve(signal, field, target, selected, candidate => {
        // 只兑现仍属于同一输入现场的明确意图：重排后也以新帧的实际高亮为准。
        const current = highlighted()
        if (!current || current.id !== candidate.id || current.wikilink !== candidate.wikilink ||
          doc !== view.state.doc || head !== view.state.selection.main.head || !this.deps.suggestions.active) return
        this.perform(signal, stage, key, current, close, continueAtCaret, highlighted)
      })
      if (!entry) return true
      if (entry.stage === 'heading') heading = entry.original
      else if (entry.original.blockId) block = entry.original
      else {
        // 同文补写坐标基于宿主权威文本。本地尚有未出站编辑时先推进刷新，
        // 不让异步返回的标记位置落到未确认的本地修订上。
        if (this.deps.hasUnsentLocalEdits?.()) {
          this.deps.scheduleFlush?.()
          this.anchors.refresh()
          return true
        }
        return this.sendBlockAccept(key, entry.original.line, entry.version, target,
          entry.generation, signal, field, view.state.doc, close)
      }
    }
    const plan = planWikilinkFieldEdit(field, key, head, file, heading, block)
    if (!plan) return false
    if (heading?.duplicate) this.deps.showToast?.(t('wikilinkSuggest.toast.duplicateHeading'), 'warning')
    this.dispatchPlan(view, plan.changes, plan.cursorTo)
    if (plan.nextStage === null) close()
    else continueAtCaret()
    return true
  }

  /** 光标处识别（叠加环境守卫：代码上下文/frontmatter 不启用）。
   *  #381 T06 表格格接入：光标所在行为表格行（live 解析树）时以**格内容
   *  窗口**识别——窗口由两侧最近裸管（格边界，代码 span 与转义语义同
   *  splitTableRowCells）截断，窗口内 `\|` 按转义分隔符识别与写回（不
   *  写裸竖线破坏网格）；矩形蒙版态（tableRegionField 在场）保持不识别
   *  （格区选取归表格语义；蒙版随输入清除后正常识别） */
  private recognizeAt(state: EditorState, pos: number): SuggestOrigin | null {
    const view = this.view
    if (!view) {
      return null
    }
    if (inCodeContext(view.state, pos)) {
      return null
    }
    if (view.state.field(tableRegionField, false)) {
      return null // 矩形蒙版态归表格选取语义（T01 守卫保持）
    }
    const line = state.doc.lineAt(pos)
    const row = tableRowOfCaret(state, pos)
    const win = row && tableCellWindowOf(line.text, pos - line.from, row.prefixLen ?? 0)
    const shift = line.from + (win?.from ?? 0)
    const text = win ? line.text.slice(win.from, win.to) : line.text
    const field = findWikilinkTargetField(text, pos - shift, { pipeEscape: !!win })
    if (!field) return null
    return {
      ...field,
      openFrom: shift + field.openFrom,
      innerFrom: shift + field.innerFrom,
      fileTo: shift + field.fileTo,
      closeFrom: shift + field.closeFrom,
      hashAt: field.hashAt >= 0 ? shift + field.hashAt : -1,
      anchorFrom: field.anchorFrom >= 0 ? shift + field.anchorFrom : -1,
      anchorTo: field.anchorTo >= 0 ? shift + field.anchorTo : -1,
      pipeAt: field.pipeAt >= 0 ? shift + field.pipeAt : -1,
    }
  }

  private editableNow(state: EditorState): boolean {
    return this.deps.isLiveActive() && !this.deps.isSuspended() &&
      !state.readOnly && state.facet(EditorView.editable)
  }

  /** 无 ID 块接受出站（#380 T05）：宿主先按目标写入守卫补写 ^id（V01
   *  放行路径——不能先写虚构 ID），成功回包后本地接受链接 */
  private sendBlockAccept(
    key: 'confirm' | '|',
    line: number,
    targetVersion: number,
    target: string,
    generation: number,
    signal: AbortSignal,
    field: SuggestOrigin,
    doc: EditorState['doc'],
    close: () => void,
  ): boolean {
    const current = this.deps.getSession()
    if (!current) {
      return false
    }
    if (this.pendingBlockAccept !== null) {
      return true // 防重：在途期间重复确认不再出站
    }
    const reqId = ++this.reqSeq
    const pending = { reqId, key, generation, signal, field, doc, close, ...current }
    this.pendingBlockAccept = pending
    signal.addEventListener('abort', () => {
      if (this.pendingBlockAccept === pending) this.cancelPendingBlockAccept('closed')
    }, { once: true })
    this.deps.send({
      kind: 'wikilink.block.accept',
      sessionId: current.sessionId,
      docUri: current.docUri,
      reqId,
      generation,
      target,
      line,
      targetVersion,
    })
    this.compact?.refresh()
    return true
  }

  /** 在途接受放弃（#380 T05）：宿主按撤回守卫尽力移除本次新增标记 */
  private cancelPendingBlockAccept(reason: 'closed' | 'stale-result' | 'mid-field'): void {
    const pending = this.pendingBlockAccept
    if (pending === null) {
      return
    }
    this.pendingBlockAccept = null
    this.deps.send({
      kind: 'wikilink.block.cancel',
      sessionId: pending.sessionId,
      docUri: pending.docUri,
      reqId: pending.reqId,
    })
    void reason
  }

  /** 一笔事务应用计划；无用户输入标记，不二次触发联想。 */
  private dispatchPlan(
    view: EditorView,
    changes: ReadonlyArray<{ from: number; to: number; insert: string }>,
    cursorTo: number,
  ): void {
    view.dispatch({ changes: [...changes], selection: EditorSelection.cursor(cursorTo), scrollIntoView: true })
  }

  // ---- 双链候选内容（面板的定位和生命周期归 SuggestionSession） ----

  /** 保留原有 listbox、命中段、固定提示条及其公开类名，不再持有第二套按键和会话。 */
  compactList(panel: SuggestionPanel, refresh: () => void): CompactList {
    const el = panel.element
    el.className = WIKILINK_SUGGEST_CLASS_NAMES.popup
    this.compact = { panel, refresh }
    fileResultFreshByPopup.set(el, () => this.files.fresh)
    panel.signal.addEventListener('abort', () => {
      this.compact = undefined
      fileResultFreshByPopup.delete(el)
    }, { once: true })
    const build: CompactList['build'] = (stage, items, status) => {
      if (stage !== 'file' && stage !== 'heading' && stage !== 'block') return []
      const frame = status === 'loading' ? null : stage === 'file'
        ? this.files.frame(items, status === 'partial') : this.anchors.frame(stage, items)
      return this.render(panel, stage, frame)
    }
    return { build, activeClass: WIKILINK_SUGGEST_CLASS_NAMES.itemActive }
  }

  private render(panel: SuggestionPanel, stage: SuggestOrigin['stage'], result: SuggestResult | null): HTMLElement[] {
    const popup = panel.element
    popup.replaceChildren()
    // 条目主体收进列表滚动区（与底部键提示条分离，验收反馈 2026-10-06）；
    // 浮层 max-height 留在容器（契约 example 的覆盖形态不变），list 在
    // flex 约束下自行滚动
    const list = document.createElement('div')
    list.className = WIKILINK_SUGGEST_CLASS_NAMES.list
    popup.appendChild(list)
    if (stage === 'block' && this.pendingBlockAccept !== null) {
      // 无 ID 块接受在途（#380 T05）：宿主补写 ^id 中——占位状态行不可确认
      list.appendChild(this.buildStatusRow(t('wikilinkSuggest.status.blockAccepting')))
    } else if (stage === 'block' && result !== null && result.stage === 'block') {
      // 块阶段（#380 T05）：失败真实状态或候选列表（无 ID 块照常列出）
      if (result.status === 'noWorkspace') {
        list.appendChild(this.buildStatusRow(t('wikilinkSuggest.status.noWorkspace')))
      } else if (result.status === 'notFound') {
        list.appendChild(this.buildStatusRow(t('wikilinkSuggest.status.blockNotFound')))
      } else if (result.status === 'notMd') {
        list.appendChild(this.buildStatusRow(t('wikilinkSuggest.status.blockNotMd')))
      } else if (result.status === 'readError') {
        list.appendChild(this.buildStatusRow(t('wikilinkSuggest.status.blockReadError')))
      } else if (result.status === 'targetAmbiguous') {
        list.appendChild(this.buildStatusRow(t('wikilinkSuggest.status.targetAmbiguous')))
      } else if (result.status === 'targetPending') {
        list.appendChild(this.buildStatusRow(t('wikilinkSuggest.status.targetPending')))
      } else {
        for (let i = 0; i < result.items.length; i++) {
          list.appendChild(this.buildAnchorRow(result.items[i]!))
        }
        if (result.items.length === 0) {
          list.appendChild(this.buildStatusRow(t('wikilinkSuggest.status.blockEmpty')))
        }
      }
    } else if (stage === 'heading' && result !== null && result.stage === 'heading') {
      // 标题阶段（#379 T04）：失败真实状态或候选列表（重复标题独立身份
      // 全部展示，层级/行号随行显示）；result 未到（null）显示加载
      if (result.status === 'noWorkspace') {
        list.appendChild(this.buildStatusRow(t('wikilinkSuggest.status.noWorkspace')))
      } else if (result.status === 'notFound') {
        list.appendChild(this.buildStatusRow(t('wikilinkSuggest.status.headingNotFound')))
      } else if (result.status === 'notMd') {
        list.appendChild(this.buildStatusRow(t('wikilinkSuggest.status.headingNotMd')))
      } else if (result.status === 'readError') {
        list.appendChild(this.buildStatusRow(t('wikilinkSuggest.status.headingReadError')))
      } else if (result.status === 'targetAmbiguous') {
        list.appendChild(this.buildStatusRow(t('wikilinkSuggest.status.targetAmbiguous')))
      } else if (result.status === 'targetPending') {
        list.appendChild(this.buildStatusRow(t('wikilinkSuggest.status.targetPending')))
      } else {
        for (let i = 0; i < result.items.length; i++) {
          list.appendChild(this.buildAnchorRow(result.items[i]!))
        }
        if (result.items.length === 0) {
          list.appendChild(this.buildStatusRow(t('wikilinkSuggest.status.headingEmpty')))
        }
      }
    } else if (stage === 'heading' || stage === 'block' || result === null) {
      // 标题/块阶段的查询在途（结果未到）
      list.appendChild(this.buildStatusRow(stage === 'heading'
        ? t('wikilinkSuggest.status.headingLoading')
        : stage === 'block'
          ? t('wikilinkSuggest.status.blockLoading')
          : t('wikilinkSuggest.status.loading')))
    } else if (result.stage !== 'file') {
      // 防御：文件会话的 result 恒为 file 变体（阶段与结果同生不变式）；
      // 形态不符零渲染（不把未知变体当文件候选）
    } else if (result.status === 'noWorkspace') {
      list.appendChild(this.buildStatusRow(t('wikilinkSuggest.status.noWorkspace')))
    } else if (result.status === 'notReady') {
      list.appendChild(this.buildStatusRow(t('wikilinkSuggest.status.notReady')))
    } else {
      for (let i = 0; i < result.items.length; i++) {
        const item = this.files.original(result.items[i]!)
        if (item) list.appendChild(this.buildItemRow(item))
      }
      // F6：remaining 提示以满页终态为口径——不满页即穷尽，不为病态占位
      // 的 total 虚高显示「还有 N 项」
      const remaining = result.remaining
      if (result.items.length === 0 && !result.updating) {
        list.appendChild(this.buildStatusRow(t('wikilinkSuggest.status.empty')))
      }
      if (remaining > 0) {
        // 分页续载提示（#377 T02）：总数未尽时提示按 ↓ 继续（触底加载）
        list.appendChild(this.buildStatusRow(t('wikilinkSuggest.status.more', { count: remaining })))
      }
      if (result.updating) {
        // 部分数据在场：可用项继续候选 + 明确标注仍在构建（不冒充完整）
        list.appendChild(this.buildStatusRow(t('wikilinkSuggest.status.updating')))
      }
    }
    // 底部键提示条（验收反馈 2026-10-06）：与条目主体分离的固定底栏，
    // 顶部 1px 分割线由契约样式提供；按阶段裁剪当前仍可用的进阶键
    popup.appendChild(this.buildHintsRow(stage))
    return Array.from(list.querySelectorAll<HTMLElement>('[role=option]'))
  }

  /** 底部键提示条：file 阶段三段全显；heading 阶段 # 已消费只余 ^ 与 |；
   *  block 阶段只余 |（| 三阶段通用） */
  private buildHintsRow(stage: 'file' | 'heading' | 'block'): HTMLDivElement {
    const row = document.createElement('div')
    row.className = WIKILINK_SUGGEST_CLASS_NAMES.hints
    const parts = stage === 'file'
      ? [
          t('wikilinkSuggest.hint.heading'),
          t('wikilinkSuggest.hint.block'),
          t('wikilinkSuggest.hint.alias'),
        ]
      : stage === 'heading'
        ? [t('wikilinkSuggest.hint.block'), t('wikilinkSuggest.hint.alias')]
        : [t('wikilinkSuggest.hint.alias')]
    for (const part of parts) {
      const seg = document.createElement('span')
      seg.textContent = part
      row.appendChild(seg)
    }
    return row
  }

  private buildStatusRow(text: string): HTMLDivElement {
    const row = document.createElement('div')
    row.className = WIKILINK_SUGGEST_CLASS_NAMES.status
    row.textContent = text
    return row
  }

  /** 标题候选行（#379 T04）：主文字 = 标题原文；右侧弱化段 = 层级/行号
   *  元信息（复用 dir 槽位类——契约描述按「文件阶段=目录、标题阶段=层级
   *  行号」更新，样式规则零新增）。重复标题不合并，各候选独立行 */
  private buildAnchorRow(item: AddonSuggestionItem): HTMLDivElement {
    const row = document.createElement('div')
    row.className = WIKILINK_SUGGEST_CLASS_NAMES.item
    row.setAttribute('role', 'option')
    const name = document.createElement('span')
    name.className = WIKILINK_SUGGEST_CLASS_NAMES.name
    name.textContent = item.label
    row.appendChild(name)
    const meta = document.createElement('span')
    meta.className = WIKILINK_SUGGEST_CLASS_NAMES.dir
    meta.textContent = item.subtitle ?? ''
    row.appendChild(meta)
    return row
  }

  private buildItemRow(item: WikilinkCandidateItem): HTMLDivElement {
    const row = document.createElement('div')
    row.className = WIKILINK_SUGGEST_CLASS_NAMES.item
    row.setAttribute('role', 'option')
    const name = document.createElement('span')
    name.className = WIKILINK_SUGGEST_CLASS_NAMES.name
    this.appendWithHighlights(name, item.name, item.labelHighlights)
    row.appendChild(name)
    if (item.dir !== '') {
      const dir = document.createElement('span')
      dir.className = WIKILINK_SUGGEST_CLASS_NAMES.dir
      this.appendWithHighlights(dir, item.dir, item.dirHighlights)
      row.appendChild(dir)
    }
    return row
  }

  /** 高亮区间渲染（UTF-16 偏移；无区间时整段 textContent） */
  private appendWithHighlights(target: HTMLElement, text: string, highlights: ReadonlyArray<{ start: number; end: number }>): void {
    let at = 0
    for (const range of highlights) {
      const start = Math.min(range.start, text.length)
      const end = Math.min(range.end, text.length)
      if (start < at) {
        continue
      }
      if (start > at) {
        target.appendChild(document.createTextNode(text.slice(at, start)))
      }
      if (end > start) {
        const mark = document.createElement('span')
        mark.className = WIKILINK_SUGGEST_CLASS_NAMES.highlight
        mark.textContent = text.slice(start, end)
        target.appendChild(mark)
      }
      at = Math.max(at, end)
    }
    if (at < text.length) {
      target.appendChild(document.createTextNode(text.slice(at)))
    }
  }
}

/** 光标所在行的表格行身份（#381 T06）：live 解析树中包含光标行的表格行
 *  信息（含 #296 容器前缀宽）；非表格行（或解析树缺席）返回 null */
function tableRowOfCaret(state: EditorState, pos: number): TableRowInfo | null {
  const live = state.field(liveDecorationsField, false)
  if (!live) {
    return null
  }
  const rows = tableRowsAt(state, pos, live.tree)
  if (!rows) {
    return null
  }
  const lineFrom = state.doc.lineAt(pos).from
  return rows.find((row) => row.lineFrom === lineFrom) ?? null
}

/** 格内容窗口（#381 T06）：光标两侧最近的裸管（格边界）截断的行内区间
 *  ——窗口内无裸管（识别不跨格）；前缀区（引用层/缩进/列表标记，#296）
 *  排除在窗口外。裸管判定与 splitTableRowCells 同语义（代码 span 内与
 *  已转义 `\|` 的竖线不是格边界） */
export function tableCellWindowOf(lineText: string, col: number, prefixLen: number): { from: number; to: number } {
  const inSpan = scanCodeSpans(lineText)
  let from = prefixLen
  let to = lineText.length
  for (let i = prefixLen; i < lineText.length; i++) {
    if (lineText[i] === '|' && !inSpan[i] && !isEscapedAt(lineText, i)) {
      if (i < col) {
        from = i + 1
      } else {
        to = i
        break
      }
    }
  }
  return { from, to }
}
