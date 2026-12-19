// Live 实例上下文（P2-02 / #279，规格 docs/specs/hover-preview-embed.md
// 「架构责任与迁移」）：从主控制器提炼的最小可复用 Live 编辑器入口——
// 正文 EditorView 创建、目标文本同步（增量/全文/ack/冲突暂停）、编辑
// 意图（本地出站、IME 组合缓冲、撤销分段、历史转发）与实例拥有的
// CM6 扩展装配（设置 Compartment 热重配）。
//
// 实例不持有侧栏/顶栏/设置页等根 chrome，也不接管全局消息接收；全部
// 外部依赖（出站通道、持久化时机、资源来源、Live 激活态、装配时刻的
// 明暗态）经构造 deps 注入——不默认读取 this.view 之外的唯一全局编辑器
// 或桥状态。根特性（横幅、阅读刷新、模式锚点恢复、事务旁路观测）经
// 可选 hook 随实例内部时机联动；hook 未提供时实例行为自洽（jsdom 契约
// 用例直接以裸实例驱动）。
//
// 同步语义头注释（乐观回显/外部增量映射/冲突暂停/撤销分段/IME 组合
// 缓冲）随本模块自 syncController 迁入，正文见各方法内注释；协议约定
// webview 全程 LF 坐标。本票为准备性 expand 改造：不接入引用目标 B 的
// 生产写端口，不引入独立 history（撤销权威仍在宿主 TextDocument）。
import { Annotation, ChangeSet, Compartment, EditorSelection, EditorState, Facet, Prec, StateField, Transaction, type Extension, type Text } from '@codemirror/state'
import { EditorView, ViewPlugin, dropCursor, keymap, type ViewUpdate } from '@codemirror/view'
import { contextMenuClickWithinSelection } from '../shared/contextMenu'
import { findAutocloseEntry, findSelectionWrapEntry, isBracketOrQuotePair } from '../shared/symbols'
import { addonInstanceIdField, setAddonInstanceId } from './addonViewIdentity'
import { gitGutterLines, liveGitGutter, setGitGutterLines } from './liveGitGutter'
import type { DocumentChangeReason, GitGutterUpdateMessage, HostToWebview, PasteHistory, PasteSelection, PasteStage, SerChange, WebviewToHost } from '../shared/protocol'
import type { AddonApplyEditsResult, AddonEditorSnapshot, AddonSelectionRange } from '../shared/addonEditApi'
import type {
  AddonHeadingFoldApplyOptions,
  AddonHeadingFoldOperation,
  AddonHeadingFoldSpan,
} from '../shared/addonFoldApi'
import { addonSyntaxInlineAt, addonSyntaxLineTypeAt, type AddonSyntaxInlineJudge, type AddonSyntaxLineJudge } from '../shared/addonSyntaxApi'
import type { EditOriginMeta } from '../shared/editOrigin'
import {
  CODEBLOCK_CARD_DEFAULT,
  CODEBLOCK_CARD_KEY,
  CODEBLOCK_COPY_BUTTON_DEFAULT,
  CODEBLOCK_COPY_BUTTON_KEY,
  CODEBLOCK_HIGHLIGHT_DEFAULT,
  CODEBLOCK_HIGHLIGHT_KEY,
  CODEBLOCK_LINE_NUMBERS_DEFAULT,
  CODEBLOCK_LINE_NUMBERS_KEY,
  IMAGE_PASTE_DEFAULT,
  IMAGE_PASTE_KEY,
  MULTI_CURSOR_DEFAULT,
  MULTI_CURSOR_KEY,
  SHOW_LINE_NUMBERS_DEFAULT,
  GIT_GUTTER_KEY,
  SHOW_LINE_NUMBERS_KEY,
  SYMBOL_AUTOCOMPLETE_DEFAULT,
  SYMBOL_AUTOCOMPLETE_KEY,
  SYMBOL_SELECTION_WRAP_DEFAULT,
  SYMBOL_SELECTION_WRAP_KEY,
  SYMBOL_TAB_ESCAPE_DEFAULT,
  SYMBOL_TAB_ESCAPE_KEY,
  TABLE_BLOCK_RENDER_DEFAULT,
  TABLE_BLOCK_RENDER_KEY,
  HTML_FADED_SOURCE_DEFAULT,
  HTML_FADED_SOURCE_KEY,
  LINK_ICONS_DEFAULT,
  LINK_ICONS_KEY,
  type SettingsPayload,
} from '../shared/settings'
import { liveDecorationsField, livePreviewDecorations, snapGridSelectionHead, tableCompositionSettled, tableContainerRenderFacet } from './liveDecorations'
import { createLinkInteractions, liveLinkIconConfigExtension, type LiveLinkIconConfig } from './liveLinks'
import { footnoteWarning, liveFootnotes } from './liveFootnotes'
import { liveMath, mathBlocksField } from './liveMath'
import { liveEntities } from './liveEntities'
import { liveMermaid, mermaidFencesField, rendererLanguagesChanged } from './liveMermaid'
import {
  applyHeadingFoldOperation,
  clampSelectionOutOfFolds,
  foldableSpansCached,
  headingFoldExtension,
  headingFoldField,
  setHeadingFolds,
  type HeadingFoldOperationId,
} from './headingFold'
import { calloutFoldExtension, clampSelectionOutOfCalloutFolds } from './calloutFold'
import { liveEmbed } from './liveEmbed'
import { keepNativeHtmlSelection, liveHtml, liveHtmlLinkActivate, liveViewAtDom } from './liveHtml'
import { liveHtmlFadedSource } from './htmlFadedSource'
import { liveInlineHtml } from './liveInlineHtml'
import { liveBlockId } from './liveBlockId'
import { anchorFlash } from './anchorFlash'
import { codeCardConfigFacet, codeCardCopyRequest, codeCardFoldField, codeCardHoverReveal, liveCodeCard, type CodeCardConfig } from './liveCodeCard'
import { frontmatterEditing } from './frontmatterEditing'
import { announceTableWarnings, liveLineNumbers } from './liveLineNumbers'
import { hasTypedAutoclosePending, inBlockCodeContext, symbolAutocomplete, typedAutocloseScheduler } from './symbolAutocomplete'
import { symbolSelectionWrap, typedWrapScheduler } from './symbolWrap'
import { multicursorExtensions } from './multicursor'
import { liveDragScrollSelection } from './liveDragScrollSelection'
import { registryLineTakeover } from './lineCommands'
import { listEditing } from './listEditing'
import { indentEditing } from './indentEditing'
import { fenceEscape } from './fenceEscape'
import { findDecorations } from './findSession'
import { blankRowInputPlan, blankRowRawInput, clampExternalCursor, gridBreakEdit, planIndependentBlankRowInput, tableEditing, tableRowsAt } from './tableEditing'
import { TABLE_CELL_INPUT_CLASS } from './tableCellInput'
import { restoreTableCellBodies, tableCellBodyAfterEdit, tableCellBodyOf, tableCellCompositionCommits, tableCellInputPreparation, tableCellInputRange, tableLogicalInput, type TableCellCompositionCommit } from './tableCellInputState'
import { tableRegionField } from './tableRegionSelection'
import { planTableRegionReplace, type TableRegion } from './tableRegion'
import { IMAGE_CLASS_NAMES, ImageResourceManager } from './imageResource'
import { GRAPHIC_CHROME_CLASS_NAMES } from './graphicBlockChrome'
import { MERMAID_CLASS_NAMES } from '../shared/mermaid'
import { createImagePaste, imagePasteCanInsertAt, imagePasteTargetCurrent, type ImagePasteTarget } from './imagePaste'
import { registerImagePopupSource, unregisterImagePopupSource, type ImagePopupSource } from './imagePopup'
import { setRendererFrame, rendererSources } from './rendererSources'
import { closeFmPopoverForView, hasDirtyFmPopoverDraft, registerFmPopoverLifecycle, unregisterFmPopoverLifecycle } from './frontmatterPopover'
import { SuggestionSession } from './suggestionSession'
import { t } from '../shared/i18n'
import { SuggestionController } from './suggestionController'
import { WikilinkService } from './wikilinkSuggest'

/** 外部同步事务标记：updateListener 见到它即跳过（不回发）。
 *  性能探针（#5）复用同一注解——探针编辑走渲染路径但不写回宿主。
 *  P2-02 起随同步机制本体迁入本模块；symbolAutocomplete /
 *  frontmatterEditing / perfProbe 经 re-export 或直连消费同一实例 */
export const externalSync = Annotation.define<boolean>()

/** T06（#355）附加组件修饰事务标记：applyAddonEdit 派发的事务携带，
 *  出站管线（recordLocalChangeSet）读它把来源元数据附加到 edit.request
 *  的 origin 字段（单笔单值 / 同组未提交合并数组）。来源身份由 SDK 注入
 *  （addonId/opId），作者请求不可携带——不能冒充其他组件 */
export const addonEditOriginTag = Annotation.define<{ origins: EditOriginMeta[] }>()

/** #595 内置程序化符号事务标记：#123 提交补全 / #124 包裹重建在
 *  compositionend 后微任务 attempt 派发的事务携带（#597 起键入路径的
 *  兜底 attempt 同款——见 symbolRawInput 注释）。这些事务是输入的内置
 *  加工——行为链已由原始形态事务（IME 路径 #593 补驱动 / 键入路径
 *  #597 放行原始键入）以干净载荷（原始 inputText/replaced）驱动过，
 *  内置加工事务不重复驱动（防双驱动：包裹展开形态 inputText='【ord】' /
 *  补全闭合 inputText='】' / '()' 不作为二次驱动外泄给组件）。语义与
 *  另两个注解互不复用：externalSync
 *  会抑制出站回发（打破「一次补全/包裹与组合净输入合并单笔出站」），
 *  addonEditOriginTag 向外发请求注入 origin 元数据并强制开新撤销段——
 *  本注解只退出行为链驱动面，出站合并与撤销分段语义均不变 */
export const builtinEditOrigin = Annotation.define<boolean>()
const suggestionWrite = Annotation.define<true>()
const imeNativeSelectionReport = Annotation.define<true>()

/** #597 键入路径符号原始事务标记：#123 补全 / #124 包裹的
 *  transactionFilter 放行原始单字符键入时以重指定（同形事务，变更/选区
 *  从 tr 重建）携带。出站管线（recordLocalChangeSet）见此注解即**强制
 *  暂缓**（等同触碰暂缓路径，不立即出站）——同一事件循环微任务内的
 *  内置兜底 attempt 触碰暂缓集自然并入同段，flush 定时（宏任务，晚于
 *  全部微任务）单笔出站，维持「一次补全/包裹 = 一笔 edit.request = 一条
 *  宿主撤销记录」（朴素两笔在孤立按键下退化为两条撤销记录，#597 探针
 *  第二节实证）。不得复用另两个注解：externalSync 抑制出站回发（符号
 *  输入必须出站，只是延后合并）、addonEditOriginTag 注入组件 origin
 *  元数据并强制开新撤销段（用户键入不带组件来源）；与
 *  builtinEditOrigin 的分界：那是内置程序化加工事务（退出链驱动面），
 *  本注解的事务恰是链驱动面本身——#597 起键入路径以原始单字符形态
 *  驱动（inputText='('，不再是展开形态 '()'）。本注解只改出站时点，
 *  驱动、撤销分段与未确认追踪语义均不变 */
export const symbolRawInput = Annotation.define<boolean>()

/** #597 键入路径兜底让位的组件修饰纪元（评审 001 续修）：组件事务
 *  （addonEditOriginTag）使纪元 +1；符号 pending 载体携带创建时纪元，
 *  attempt 校验纪元未变——组件任何改写（含净长度为零的等长替换，
 *  docLength 基准拦不住的形态）都失效让位。StateField 而非注解：
 *  attempt 在微任务时点要回看「自 filter 放行以来」的窗口，注解只
 *  在当笔事务上。与 docLength 双基准并存：纪元管「组件是否动过」，
 *  长度管「文档是否被动过」（非组件路径） */
export const addonEditEpoch = StateField.define<number>({
  create: () => 0,
  update: (value, tr) => (tr.annotation(addonEditOriginTag) !== undefined ? value + 1 : value),
})

/** 已接受的源码变更在 widget 重挂前迁移嵌入坐标；事务规划/重写不执行副作用。 */
export const remapLiveEmbeds = Facet.define<(changes: ChangeSet, oldDoc: Text) => void>()

/** #400 行为链驱动的 delete userEvent 白名单：字符/选区/行删除（用户
 *  删除意图）；delete.dedent（Shift+Tab 降缩进）属缩进命令族、Tab 家族
 *  情境链语义（不新增可绑定命令绕过），不纳入 */
const ADDON_BEHAVIOR_DELETE_USER_EVENTS: ReadonlySet<string> = new Set([
  'delete.backward',
  'delete.forward',
  'delete.selection',
  'delete.cut',
  'delete.line',
])

/** #410 API 操作字面量 → 本体五操作 id（headingFold.ts 执行体词表）：
 *  编程触发与用户触发共用同一执行体（effect 直驱） */
const ADDON_HEADING_FOLD_OP_BY_ID: Readonly<Record<AddonHeadingFoldOperation, HeadingFoldOperationId>> = {
  fold: 'headingFold',
  unfold: 'headingUnfold',
  toggle: 'headingToggleFold',
  foldAll: 'headingFoldAll',
  unfoldAll: 'headingUnfoldAll',
}

/** #410 折叠命令的 applied 计数：前后有效折叠键集的对称差大小（派生
 *  口径——脱靶键不产生行为也不计数） */
function countChanged(before: ReadonlySet<number>, after: ReadonlySet<number>): number {
  let changed = 0
  for (const key of after) {
    if (!before.has(key)) changed++
  }
  for (const key of before) {
    if (!after.has(key)) changed++
  }
  return changed
}

/** T06（#355）SDK applyEdits 实例侧实现——事务净插入长度（选区边界校验） */
function totalInserted(changes: readonly { text: string }[]): number {
  return changes.reduce((sum, c) => sum + c.text.length, 0)
}

/** T06（#355）SDK applyEdits 的提交凭据路由：opId → 结算回调。出站请求
 *  确认（ack ok / 业务拒绝 / 失败 / 释放）时逐 opId 恰好结算一次 */
type AddonPendingResolver = (result: AddonApplyEditsResult) => void

interface AddonEditInput {
  request: { revision: number; changes: SerChange[]; selection?: AddonSelectionRange | AddonSelectionRange[] }
  origins: EditOriginMeta[]
}

/** 内部写回状态；公开 SDK 只接收宿主确认后的凭据。 */
export interface AddonEditSubmission {
  receipt: Promise<AddonApplyEditsResult>
  /** 这笔文本并组独立过宿主历史闸门，可能因 history-boundary 被回滚。 */
  needsHistoryAck: boolean
}

/** #153 撤销分段停顿阈值（ms）：连续输入停顿达到该时长，或用户主动移
 *  光标（点击 / 方向键选区移动），下一笔输入即开新撤销段。段号随即时和
 *  暂缓两条路径出站，让宿主把已确认的多笔键入作为同一撤销单位。验收阶段
 *  按真实手感校准仅调此常量；如需暴露为用户设置另开工单。IME 组合进行
 *  中不切段（一次组合的提交永不跨段，切分点最早落在组合提交之后）；
 *  触碰暂缓/组合攒批继续承担传输合并，但不再决定撤销分段（分段边界以
 *  切分点记录，ack 收敛后的出站按切分点拆多笔依次发出）。
 *  判定用 Date.now（fake timers 的 Date 可驱动，测试见 undoSegmentation） */
const UNDO_SEGMENT_PAUSE_MS = 500

/** #153 主动移光标的导航键集合（不含修改键差异——Shift+方向键选区移动
 *  同样开新段）：这些键的 keydown 意味着用户主动移动了插入点/选区；纯
 *  输入导致的光标后移不触发分段 */
const UNDO_SEGMENT_NAV_KEYS = new Set([
  'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown',
  'Home', 'End', 'PageUp', 'PageDown',
])

function nativeCaretOf(view: EditorView, selection: Selection | null): number | null {
  if (!selection?.isCollapsed || !selection.focusNode || !view.contentDOM.contains(selection.focusNode)) return null
  return view.posAtDOM(selection.focusNode, selection.focusOffset)
}

/** CM6 6.43.13 的 DOMObserver 在派发原生选区前设置此快照，DocView.update
 *  消费并清除。测量也能触发 observer.flush，不能只监听 selectionchange；
 *  userEvent=select 也可能来自命令。这里只读来源，升级时由 symbolInput 验证。 */
function isNativeSelectionReport(view: EditorView, selection: EditorSelection): boolean {
  const { docView } = view as unknown as {
    readonly docView: { readonly domChanged: { readonly newSel: EditorSelection['main'] | null } | null }
  }
  const native = docView.domChanged?.newSel
  return native?.anchor === selection.main.anchor && native.head === selection.main.head
}

/** 隐藏态（!inView）视口高度上限（4 * CM6 VP.Margin = 4000px，对齐可见态
 *  上下各 2 * VP.Margin 的收敛边界）。 */
const HIDDEN_VIEWPORT_MAX_HEIGHT_PX = 4000
/** CM6 6.43.13 HeightMap QueryType.ByPos 枚举值。 */
const CM6_QUERY_TYPE_BY_POS = 0

interface Cm6ViewportRange {
  readonly from: number
  readonly to: number
}

interface Cm6HiddenViewState {
  readonly inView: boolean
  readonly printing?: boolean
  readonly heightOracle: unknown
  readonly heightMap: {
    lineAt(pos: number, type: number, oracle: unknown, top: number, offset: number): {
      readonly top: number
      readonly bottom: number
    }
  }
  viewportIsAppropriate(range: Cm6ViewportRange, bias?: number): boolean
}

/** CM6 6.43.13 的 ViewState.viewportIsAppropriate 在 !inView 时无条件返回
 *  true：当 Live 处于隐藏（如阅读模式 display:none 或嵌入卡离屏）且发生全文
 *  替换或大范围外部变更时，mapViewport 会把旧视口膨胀为整篇文档并同步挂载
 *  全部 .cm-line / .cm-gutterElement，切回可见时触发整树布局与数千次
 *  removeChild 卡顿。仅在 !inView 且非打印态、且映射视口高度超过可见态同等
 *  上限时返回 false，交给 CM6 既有 getViewport() 收敛回有界窗口；常规小幅
 *  变更与可见态行为不变。升级 CM6 时由 liveInstance 单测与 codeCardChrome 校验。 */
function guardHiddenViewport(view: EditorView): void {
  const viewState = (view as unknown as { readonly viewState?: Cm6HiddenViewState }).viewState
  if (
    !viewState ||
    typeof viewState.viewportIsAppropriate !== 'function' ||
    typeof viewState.heightMap?.lineAt !== 'function'
  ) {
    return
  }
  const original = viewState.viewportIsAppropriate
  viewState.viewportIsAppropriate = function guardedViewportIsAppropriate(
    this: Cm6HiddenViewState,
    range: Cm6ViewportRange,
    bias = 0,
  ): boolean {
    if (!this.inView && !this.printing) {
      const fromLine = this.heightMap.lineAt(range.from, CM6_QUERY_TYPE_BY_POS, this.heightOracle, 0, 0)
      const toLine = this.heightMap.lineAt(range.to, CM6_QUERY_TYPE_BY_POS, this.heightOracle, 0, 0)
      return toLine.bottom - fromLine.top <= HIDDEN_VIEWPORT_MAX_HEIGHT_PX
    }
    return original.call(this, range, bias)
  }
}

/** ChangeSet 展开的段表（定义域系坐标）：fromA/toA 为定义域区间，insLen 插入长度 */
interface ChainSection {
  fromA: number
  toA: number
  insLen: number
}

function chainSections(cs: ChangeSet): ChainSection[] {
  const out: ChainSection[] = []
  cs.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
    out.push({ fromA, toA, insLen: inserted.length })
  })
  return out
}

/**
 * 本地系坐标逆穿段表回定义域（baseVersion）系（C-2 出站方向）。
 * 插入/替换内容内部塌缩到段起点。调用方须先暂缓与插入内容相交的
 * 出站编辑；协议 offset/length 无法表达其内部位置或同点关联侧。
 */
function localPosToBase(p: number, sections: readonly ChainSection[]): number {
  let delta = 0
  for (const s of sections) {
    const afterStart = s.fromA + delta
    const afterEnd = afterStart + s.insLen
    if (p <= afterStart) {
      return p - delta
    }
    if (p >= afterEnd) {
      delta += s.insLen - (s.toA - s.fromA)
      continue
    }
    return s.fromA
  }
  return p - delta
}

/** 新编辑触及未确认变更的插入内容或纯删除塌缩点时，无法安全逆投影。
 *  纯删除虽无插入内容，紧接着在原位置补字（IME 替换选区的常见顺序）
 *  仍依赖前笔删除；若立即发旧基线坐标，宿主会与自己的删除判为冲突。 */
function touchesUnconfirmedChange(
  changes: readonly SerChange[],
  sections: readonly ChainSection[],
): boolean {
  let delta = 0
  for (const s of sections) {
    const afterStart = s.fromA + delta
    const afterEnd = afterStart + s.insLen
    if (changes.some((c) => {
      if (s.insLen > 0) {
        return c.length === 0
          ? c.offset >= afterStart && c.offset <= afterEnd
          : c.offset < afterEnd && c.offset + c.length > afterStart
      }
      return s.fromA < s.toA && (c.length === 0
        ? c.offset === afterStart
        : c.offset <= afterStart && c.offset + c.length > afterStart)
    })) {
      return true
    }
    delta += s.insLen - (s.toA - s.fromA)
  }
  return false
}

/** 逆穿已确认链后的变更：端点携带关联语义（正穿未确认集时保持前后次序） */
interface UnmappedChange extends SerChange {
  fromAssoc?: 1 | -1
  toAssoc?: 1 | -1
}

/**
 * 把一组「权威系（已含已确认事务）」增量逆平移回 unconfirmed 定义域
 * （baseVersion）系（C-2 入站方向）：外部增量坐标已含已确认编辑，
 * 直接穿未确认集会多平移已确认部分。端点落在已确认段的插入内容
 * 严格内部、或纯删除段的塌缩点上时归属二义，返回 null（冲突暂停）。
 */
function unmapSerGroupThroughAcked(
  changes: readonly SerChange[],
  chain: ChangeSet,
): UnmappedChange[] | null {
  const sections = chainSections(chain)
  const unmapPos = (p: number): { pos: number; assoc?: 1 | -1 } | null => {
    let delta = 0
    for (const s of sections) {
      const afterStart = s.fromA + delta
      const afterEnd = afterStart + s.insLen
      if (s.insLen === 0 && p === afterStart) {
        return null // 纯删除段塌缩点：原被删区间内归属二义
      }
      if (p < afterStart) {
        return { pos: p - delta }
      }
      if (p === afterStart) {
        return { pos: s.fromA, assoc: -1 }
      }
      if (p === afterEnd) {
        delta += s.insLen - (s.toA - s.fromA)
        return { pos: p - delta, assoc: 1 }
      }
      if (p > afterEnd) {
        delta += s.insLen - (s.toA - s.fromA)
        continue
      }
      return null // 已确认段插入内容严格内部：与已确认内容冲突
    }
    // 只有碰到已确认修改的边界才有已知的关联方向。
    return { pos: p - delta }
  }
  const out: UnmappedChange[] = []
  for (const c of changes) {
    const from = unmapPos(c.offset)
    const to = unmapPos(c.offset + c.length)
    if (!from || !to || from.pos > to.pos) {
      return null
    }
    out.push({
      offset: from.pos,
      length: to.pos - from.pos,
      text: c.text,
      fromAssoc: from.assoc,
      toAssoc: to.assoc,
    })
  }
  return out
}

/**
 * 把一组外部增量（坐标基于缓冲开始前的文档）映射穿过缓冲挂起期间累积的
 * 本地变更（通常为组合上屏事务）。真重叠（区间相交、同点双插入或区间
 * 跨过插入点——归属/顺序二义）返回 null，保守交由冲突暂停处理；
 * 端点仅相邻时按关联语义平移（C-3：CM6 touchesRange 对相邻也返回 true，
 * 不能直接用它判定冲突）。
 */
function mapSerGroupThroughCm(
  changes: readonly (SerChange & Partial<UnmappedChange>)[],
  local: ChangeSet,
): SerChange[] | null {
  const out: SerChange[] = []
  for (const c of changes) {
    const from = c.offset
    const to = c.offset + c.length
    if (conflictsWithLocal(from, to, c.fromAssoc ?? -1, local)) {
      return null
    }
    // 非空外部区间的默认端点向内贴：相邻但不相交的本地插入不属于外部删除。
    const fromAssoc = c.fromAssoc ?? (from === to ? -1 : 1)
    const mappedFrom = local.mapPos(from, fromAssoc)
    const mappedTo = from === to ? mappedFrom : local.mapPos(to, c.toAssoc ?? -1)
    out.push({ offset: mappedFrom, length: mappedTo - mappedFrom, text: c.text })
  }
  return out
}

/** 外部区间与本地变更段是否真重叠（C-3）。
 *  fromAssoc=1 表示外部插入点语义在段插入内容之后（顺序已由逆穿确定），
 *  同点不再视为顺序二义；默认 -1（无上下文）时同点双插入仍判冲突。 */
function conflictsWithLocal(
  from: number,
  to: number,
  fromAssoc: 1 | -1,
  local: ChangeSet,
): boolean {
  let conflict = false
  local.iterChanges((fromA, toA) => {
    if (fromA === toA) {
      if (from === to) {
        if (from === fromA && fromAssoc !== 1) {
          conflict = true // 同点双插入且顺序未定：二义
        }
      } else if (from < fromA && to > fromA) {
        conflict = true // 外部区间跨过插入点：本地插入内容归属二义
      }
    } else if (from < toA && to > fromA) {
      conflict = true // 标准区间相交（端点相邻不算）
    }
  })
  return conflict
}

interface BufferedIncremental {
  /** #314 分步撤销：doc.changed 的来源与粘贴归属（flush 收敛时随末组
   *  回调根做撤销选区恢复；缓冲期间不丢失） */
  reason?: DocumentChangeReason
  paste?: PasteHistory
  version: number
  /** 增量（权威变更前系；入队时点的参考系） */
  changes: SerChange[]
  /** 本组之后、下一组之前收到的确认。回放时先推进本组坐标，再纳入确认链。 */
  ackSeqsAfter: number[]
}

// 图形围栏的外边距和独行图片的光标缓冲落在 CM 行上，不经过 widget.ignoreEvent。
// 只认该行直接承载的块级图形，行内图片、链接和按钮仍走各自的交互路径。
function inGraphicGap(line: Element | null, y: number): boolean {
  const frame = line?.querySelector(`:scope > .${GRAPHIC_CHROME_CLASS_NAMES.frame}`)
  if (!frame) return false
  if (frame.firstElementChild?.classList.contains(MERMAID_CLASS_NAMES.diagram)) return true
  if (!frame.classList.contains(IMAGE_CLASS_NAMES.block)) return false
  const rect = frame.getBoundingClientRect()
  return y < rect.top || y >= rect.bottom
}

const graphicLineGuard = EditorView.domEventHandlers({
  mousedown(event) {
    const line = event.target
    if (!(line instanceof HTMLElement) || !line.classList.contains('cm-line')) return false
    // 边界落在半像素时，浏览器可能命中下一行，但 CM 按整数坐标仍落在上一行。
    const protectedGap = inGraphicGap(line, event.clientY) ||
      (inGraphicGap(line.previousElementSibling, event.clientY) && event.clientY < line.getBoundingClientRect().top)
    if (!protectedGap) return false
    event.preventDefault()
    return true
  },
})

/** 右键保选区（#186 关键 bug 1）：Chrome contenteditable 上右键 mousedown
 *  的默认行为会把选区折叠/重定位到点击处——选好的单元格/文本选区被右键
 *  清掉。两类命中都 preventDefault（VSCode 原生编辑器同款），contextmenu
 *  事件不受影响照常触发：右键落在 CM6 选区内（含端点）；或落在活跃表格
 *  矩形蒙版的表格行区间内（蒙版态 CM6 选区折叠在锚格，选区判定不覆盖，
 *  而 caret 跳移会经选区变化清掉蒙版）。点在选区与蒙版外放行默认（右键
 *  前光标落到点击处，菜单作用于右键点） */
const contextMenuSelectionGuard = EditorView.domEventHandlers({
  mousedown(event: MouseEvent, view: EditorView): boolean {
    if (event.button !== 2) return false
    const pos = view.posAtCoords({ x: event.clientX, y: event.clientY })
    if (pos === null) return false
    let keep = contextMenuClickWithinSelection(view.state.selection.ranges, pos)
    if (!keep) {
      const region = view.state.field(tableRegionField, false)
      if (region) {
        // 蒙版行区间：rowTo 是内容行索引（表头 0），分隔行在表头之后——
        // 内容行 n>0 的源行号 = 首行 + n + 1（跳过分隔行）
        const doc = view.state.doc
        const first = doc.lineAt(region.tableFrom).number
        const last = first + region.rowTo + (region.rowTo > 0 ? 1 : 0)
        const lineNo = doc.lineAt(pos).number
        keep = lineNo >= first && lineNo <= last
      }
    }
    if (keep) event.preventDefault()
    return false
  },
})

/** 实例外部依赖：全部经构造注入，实例不自建出站通道/持久化/资源来源，
 *  也不读取唯一全局编辑器（焦点与操作目标由此闭合在实例内） */
export interface LiveEditorInstanceDeps {
  /** 出站通道：edit.request / conflict.report / composition.changed /
   *  history.request / link.activate / wikilink.activate / image.paste /
   *  codeblock.copy 等实例消息（根包装桥或测试采集器） */
  send(message: WebviewToHost): void
  /** seq / conflictRevision 变更后的持久化时机（根合并进面板持久状态） */
  persistState(): void
  /** 图片资源来源（链接/图片装饰消费；生命周期归调用方，P2-11 迁移接线） */
  images: ImageResourceManager
  /** Live 激活态（根模式状态机投影；reading 下编辑意图按既有口径门控） */
  isLiveActive(): boolean
  /** 只有主正文构造入口拥有 Git 装订线。 */
  enableGitGutter?: boolean
  /** 装配时刻的宿主明暗态（darkCompartment 初始值；热跟随经 applyDarkTheme） */
  initialDark: boolean
  /** webview 重载恢复的持久化初值（seq / conflictRevision） */
  initialSeq?: number
  initialConflictRevision?: number
  /** 冲突暂停横幅等根 chrome 联动（未提供时实例自身状态机照常运转） */
  onSuspendedChange?(active: boolean): void
  /** 外部增量/缓冲应用后（根刷新阅读视图等跟随动作） */
  onExternalTextApplied?(): void
  /** 全文装载完成（根刷新阅读、恢复模式锚点与骨架撤除；restoreAnchor
   *  仅 init 路径为 true——缓冲路径吞掉的锚点恢复是既有行为，不在本票扩面） */
  onFullSyncApplied?(opts: { restoreAnchor: boolean }): void
  /** 根特性的事务旁路观测（快速操作条刷新/模式锚点/查找/大纲随事务联动；
   *  在实例同步簿记之前调用，保持原 updateListener 内的先后次序） */
  onViewUpdate?(update: ViewUpdate): void
  /** P2-05（#282）本地输入从「在途/组合中」翻转到「全部落定」的一次性通知
   *  （关闭/退出意图的输入保护：挂起的意图在此时重新检查最新 dirty）。
   *  只在 pending → idle 翻转时触发；持续 idle 不重复通知 */
  onLocalInputSettled?(): void
  /** 页面排空观察：进入、结束输入或冲突暂停时重读当前实例状态。 */
  onHibernateInputChanged?(): void
  /** 最终休眠 ACK 已发出。本页所有 Live 实例共用同一个同步写入门禁。 */
  isHibernateWriteBlocked?(): boolean
  /** P2-11（#288）图片弹窗实例上下文：编辑器内图片弹窗打开时捕获实例
   *  资源身份（B 管理器 / B 全文 / B 来源导出）。生命周期随实例——
   *  构造注册、destroy 注销；缺省不注册（主正文回落全局上下文） */
  imagePopupSource?: ImagePopupSource
  /** #314 粘贴事务 ack 落定（ok 分支、剥离已确认队列**之前**回读）：
   *  根据此标记 pasteFeedback 的 landed；粘贴/纯图粘贴反馈的释放时机
   *  由根在 ack 代理后统一驱动 */
  onPasteTxnAcked?(meta: { paste: PasteStage | null; plainPasteFeedback: string | null }): void
  /** #314 doc.changed 过版本单调防线后回调（对齐 main 版在暂停判定前
   *  作废未落定 rich 反馈的时机；空变更不触发） */
  onExternalDocArrived?(): void
  /** #314 外部增量应用落定后回调（直发路径每组一次；组合 flush 收敛时
   *  对末组一次）：根做分步撤销选区恢复（finishPasteHistory）与粘贴
   *  反馈释放。引用实例只处理通用的历史定位，不接粘贴反馈回调。 */
  onExternalDocSettled?(message: Pick<Extract<HostToWebview, { kind: 'doc.changed' }>, 'reason' | 'paste' | 'revealHistory'>): void
  /** #314 撤销/重做意图进入（requestHistory 守卫前）：根作废未落定
   *  rich 反馈——撤销会回流重写粘贴历史，不再提示「已保留格式」 */
  onHistoryIntent?(): void
  /** #314 原生 paste 事件带 text/html 且无图片文件时的接管钩子（实例
   *  的 paste domEventHandler 拦截后交根：html→markdown 转换、弹窗
   *  决策与快照管线在根）。返回 true = 根接管（实例 preventDefault）；
   *  未提供或返回 false 放行默认粘贴链（嵌入实例缺省回落原生粘贴） */
  onRichPasteHtml?(payload: { view: EditorView; html: string; text?: string }): boolean
  /** #376 T01 双链联想会话启用（#381 T06 起主正文与内部 Live 实例都启用
   *  ——内部 B 的查询经 refEdit.message 信封出站、回包经 refEdit.push 信封
   *  定向回推，接线在 embedCard 侧；缺省 false 供测试等环境显式关闭） */
  enableWikilinkSuggest?: boolean
  addonSuggestions?: import('./addonSuggestions').AddonSuggestionRegistry
  /** #379 T04 双链联想的轻提示通道（重复标题风险提示等）：根 toast 面的
   *  注入点；缺省静默跳过（无 toast 面的装配不阻塞确认） */
  notifyToast?(text: string, severity: 'neutral' | 'warning' | 'error'): void
  /** T07（#356）输入行为链驱动（页面级 runtime 的窄接口）：本实例检测到
   *  通过内核情境门控的用户键入/删除事务时调用（#400 起纳入 delete 白
   *  名单事务；#401 起携带替换/删除侧）；缺省不驱动（未装配行为面的
   *  环境零开销）。instanceId 由注册方 setAddonBehaviorIdentity 告知 */
  driveAddonBehaviors?(input: {
    instanceId: string
    userEvent: string
    inputText: string
    replaced: import('../shared/addonBehaviors').AddonReplacedRange | null
  }): void
}

/**
 * Live 编辑器实例：一个目标文档正文的可写 CM6 实例及其同步/编辑意图。
 * 主正文由根 WebviewSyncController 经本入口创建（P2-02 起主面板唯一创建
 * 路径）；引用视图实例（悬停/嵌入）由后续切片按同一入口接入。
 */
export class LiveEditorInstance {
  /** 实例编辑器视图（创建后到 destroy 前非空） */
  view: EditorView | undefined
  /** 目标会话身份（init 时由根 setSession；出站消息的目标戳记） */
  private sessionId = ''
  private docUri = ''
  private baseVersion = 0
  private seq: number
  private readonly deps: LiveEditorInstanceDeps

  // ---- 设置状态（Live 扩展组的 Compartment 热重配；快照归实例自持）----
  private settings: SettingsPayload | undefined
  private lineNumbersOn = SHOW_LINE_NUMBERS_DEFAULT
  private readonly lineNumbersCompartment = new Compartment()
  private readonly gitGutterCompartment = new Compartment()
  private gitGutterGeneration = 0
  private gitGutterPending?: GitGutterUpdateMessage
  private tableBlockRenderOn = TABLE_BLOCK_RENDER_DEFAULT
  private readonly tableRenderCompartment = new Compartment()
  /** #743 源码淡显开关（editor.htmlFadedSource；隐身 HTML 片段原位显示淡色只读源码） */
  private htmlFadedSourceOn = HTML_FADED_SOURCE_DEFAULT
  private readonly htmlFadedSourceCompartment = new Compartment()
  /** 链接前置图标总开关（link.icons；装饰热重配；link.webIcons 由运行时原地切图） */
  private linkIconConfig: LiveLinkIconConfig = {
    icons: LINK_ICONS_DEFAULT,
  }
  private readonly linkIconSettingsCompartment = new Compartment()
  private codeCardConfig: CodeCardConfig = {
    card: CODEBLOCK_CARD_DEFAULT,
    lineNumbers: true,
    copyButton: true,
    highlight: true,
  }
  private readonly codeCardCompartment = new Compartment()
  private symbolAutocompleteOn = SYMBOL_AUTOCOMPLETE_DEFAULT
  private readonly symbolAutocloseCompartment = new Compartment()
  private symbolSelectionWrapOn = SYMBOL_SELECTION_WRAP_DEFAULT
  private readonly symbolSelectionWrapCompartment = new Compartment()
  private multicursorOn = MULTI_CURSOR_DEFAULT
  private readonly multicursorCompartment = new Compartment()
  private tabEscapeOn = SYMBOL_TAB_ESCAPE_DEFAULT
  private readonly tabEscapeCompartment = new Compartment()
  private readonly darkCompartment = new Compartment()
  /** #351 T02 附加组件扩展槽：V02 放行结论的生产缺口——附加组件的
   *  CM6 扩展经本 Compartment 空槽接入（装载器 registerExtension →
   *  reconfigureAddonExtensions 驱动；null 摘除）。置于扩展数组末尾：
   *  附加组件扩展不参与内置 keymap/filter 的顺序竞争（keymap 正序、
   *  filter 逆序——组件扩展靠后装配即不先于内置看到事务） */
  private readonly addonExtensionCompartment = new Compartment()
  private hostDarkApplied: boolean | undefined
  private readonly suggestions = new SuggestionSession()
  private readonly addonSuggestions?: SuggestionController
  /** #376 T01 双链领域服务（#381 T06 起主正文与内部 Live 实例都按
   *  deps.enableWikilinkSuggest 装配；关闭时为 null） */
  private readonly wikilinkSuggest: WikilinkService | null
  /** #161 图片粘贴：面板内自增 reqId 与在途集合（结果按 reqId 路由，
   *  陈旧/未知 reqId 的回包丢弃，防止重复插入）；总开关运行时读设置
   *  快照（handler 每次事件自取，无需 Compartment——未命中直接放行） */
  private imagePasteReqId = 0
  private readonly imagePastePending = new Map<number, ImagePasteTarget>()
  private pendingImageReads = 0
  /** #314 粘贴元数据通道（随实例）：withPasteMeta 包裹的同步执行期间，
   *  实例内 dispatch 触发的出站（recordLocalChangeSet 直发与暂缓段）附上
   *  这份元数据——edit.request 的 paste 协议字段、sentTxns/deferredSegments
   *  的回读源。P2-02 后出站管线随实例，main 版根级 recordingPasteStage
   *  瞬时标记的职责由此承接（根级同名标记仍存，用于 onViewUpdate 豁免
   *  与反馈释放守卫，不再参与出站） */
  private currentPasteMeta: { paste?: PasteStage; plainPasteFeedback?: string } | undefined

  // ---- 冲突暂停状态（#4）----
  /** 暂停写回：保留本地文本、忽略外部增量、不再发送 edit.request */
  private suspended = false
  private conflictRevision: number
  /** T06（#355）快照修订标记：页面文档代次计数——本地输入与外部同步
   *  （增量/全文重置）都推进。getSnapshot 返回当前值；applyEdits 请求
   *  携带快照值，执行时点失配即拒绝 stale-snapshot（覆盖「宿主版本未变
   *  但页面有未确认输入」窗口——设计 §5.1 修订标记不能只看宿主版本） */
  private docRevision = 0
  /** T06（#355）SDK applyEdits 凭据路由（opId → 结算回调）：出站请求终态
   *  （ack ok/业务拒绝/失败）或释放（destroy/暂停）时逐 opId 恰好一次 */
  private readonly addonPending = new Map<string, AddonPendingResolver>()
  /** T07（#356）行为链驱动的本实例身份（注册进 addonViews 时由注册方
   *  告知；undefined = 未注册/未装配行为面，不驱动） */
  private addonBehaviorInstanceId: string | undefined
  /** 发出后未收 ok ack 的请求 seq 集合（全部确认后未确认集清空） */
  private inFlight = new Set<number>()
  /** 未确认变更集：本地文档相对 baseVersion 权威文本的累积变更；
   *  外部增量到达时必须平移穿过它（否则静默错位） */
  private unconfirmed: ChangeSet | null = null
  /** 已发出未确认事务（FIFO）：坐标为发出时逆穿未确认集的 baseVersion 系
   *  投影（C-2），ack ok 后按序剥离复合进已确认链。#314 粘贴元数据
   *  （paste 协议字段 / plainPasteFeedback 本地反馈 ID）随事务携带：
   *  ack 剥离前回读驱动根的反馈落定。T06（#355）origins：SDK applyEdits
   *  事务的来源列表（凭据路由按 opId 结算） */
  private sentTxns: { seq: number; changes: SerChange[]; paste?: PasteStage; plainPasteFeedback?: string; origins?: EditOriginMeta[] }[] = []
  /** 首笔无法安全逆投影的事务起，后续本地事务合并在同一待发 ChangeSet。
   *  定义域是所有已发送事务之后的本地文档，全部 ack 后可直接作为新请求。 */
  private deferredLocal: ChangeSet | null = null
  /** #153 撤销分段：暂缓集按撤销段切分的 ChangeSet 序列（与 deferredLocal
   *  平行维护，恒满足 composeAll(段序列) === deferredLocal）。每段定义域为
   *  该段开始时的本地文档；sendDeferredLocal 每次只出站队首段（余段留守
   *  暂缓集），队首段 ack 收敛后依次出站——每段一笔 edit.request = 一条
   *  宿主 undo 记录。重置与 deferredLocal 同步。#314 粘贴元数据随段携带
   *  （段出站时附到 sentTxns 与 edit.request）。T06（#355）origins 随段
   *  携带；同组段在此合并（原子段 + 并入的 joinPrevious 段拼接来源列表
   *  出站 = 一条宿主历史项，逐次来源保留） */
  private deferredSegments: { changes: ChangeSet; typingSegment?: number; paste?: PasteStage; plainPasteFeedback?: string; origins?: EditOriginMeta[] }[] = []
  /** 键入段跨 ACK 延续；粘贴、命令、组件修饰都不参与。 */
  private nextTypingSegment = 1
  private typingSegment?: number
  /** #153 撤销分段：最近一笔本地输入（含组合候选事务）的时间戳；null
   *  表示尚无本地输入（不启动停顿计时）。停顿判定是惰性的——只在下一笔
   *  输入/组合开始时回看间隔，不设分段定时器 */
  private lastLocalInputAt: number | null = null
  /** #153 撤销分段：用户主动移过光标（点击/导航键）的一次性边界标记，
   *  由 markUndoSegmentBoundary 置位、recordLocalChangeSet 消费；组合
   *  进行中不置位（组合原子性优先），组合开始时刻的停顿由
   *  markPauseBoundary 单独判定 */
  private undoCursorBoundary = false
  /** deferredLocal 的来源标志（#123）：组合期间暂缓的净输入为 true（外部
   *  增量并存时经 base 系映射应用，不走触碰式保守暂停）；触碰未确认区间
   *  的暂缓为 false（与外部并存时保留 #4 的暂停口径）。出站/清空同步复位 */
  private deferredFromComposition = false
  /** #148 undo 竞态守卫：本地存在未落地宿主的编辑时暂存的撤销/重做意图，
   *  按按下序累积（键盘重复/连按不折叠）。此态下宿主撤销栈顶还不是这些
   *  编辑，先发 history.request 会撤到更早的操作，迟到的本地编辑再经重定位
   *  静默应用。待本地编辑全部落地确认后经 releasePendingHistory 按序发出；
   *  进入冲突暂停时随 B-4 口径丢弃（暂停面板的撤销忽略，不补发） */
  private pendingHistoryOps: ('undo' | 'redo')[] = []
  /** 已确认事务复合（定义域 = unconfirmed 定义域 = baseVersion 系）：
   *  外部增量（权威系坐标）先逆穿它平移回 base 系再穿未确认集（C-2），
   *  避免把「已含已确认编辑」的坐标当 base 系多平移 */
  private ackedChain: ChangeSet | null = null

  // ---- IME 组合缓冲状态 ----
  /** 组合进行中（DOM compositionstart..compositionend） */
  private composing = false
  /** 空白格或矩形区域的组合暂缓：宿主只接收结束后的净变更。 */
  private blankComposition: { startState: EditorState; changes: ChangeSet | null; independent: boolean; region?: TableRegion } | null = null
  private compositionCommittedText: string | null = null
  /** 组合开始点处于表格格区（#124 口径：格区归表格管线，行为链不驱动）。
   *  定稿 compose 事务会清空 tableRegionField，compositionend 时刻事后查
   *  在场状态恒为空——须在组合开始（compositionstart）时刻留存，键入路径
   *  用 tr.startState 同基准。 */
  private compositionInTableRegion = false
  /** #495 多选区组合定稿的光标补偿材料（组合外为 null）：组合起点选区
   *  快照 + 组合期净变更累积。CM6 广播分支（applyDefaultInsert 的
   *  composition 多光标路径）把定稿文本复制插入每个塌缩光标，但光标映射对
   *  mainSel 缺席的主 range 与全部副 range 都停在插入点前（SelectionRange.map
   *  默认 assoc=-1）——定稿文本落光标右侧、光标不前进。组合结束时刻
   *  （compositionend 钩子内、DOM 组合已结束）以「起点选区 + 净变更
   *  assoc=1 映射」回设前进后的选区。仅全塌缩多光标建立（CM6 广播分支
   *  的实际作用面）；单选区与非塌缩选区（replaceSelection 路径，选区
   *  归 #107 重建等既有链路）不建立——保守收窄干预面。 */
  private multiCursorCompose: { startSelection: EditorSelection; netChanges: ChangeSet } | null = null
  /** #593 组合净变更：在 CM6 删除跨行选区前记下起点，定稿时用净变更
   *  推导行为链的 replaced。迟入组合没看到起点，不能补记。
   *  lastEditState 不随之后的编辑或导航更新；单个折叠光标另留起点做校正。 */
  private composeNetChanges: {
    startDoc: Text
    net: ChangeSet
    startCaret: number | null
    lastEditState: EditorState
    ending: boolean
    selectionTaken: boolean
  } | null = null
  /** 由实际定稿变更确定的落点；用户接管或下一笔编辑前，不接受原生折叠光标覆盖。 */
  private committedPunctuationCaret: { doc: Text; readonly after: number } | null = null
  /** 组合期间到达、待 flush 的外部增量（按到达序） */
  private pendingExternal: BufferedIncremental[] = []
  /** 组合期间到达、待 flush 的全文消息（覆盖增量形态）。source 记录来源
   *  （B-1）：resync 对暂停面板兼作恢复信号，flush 的暂停分支据此解除暂停；
   *  ack 失败附文与 init 只重置文本、不解除暂停 */
  private pendingFull:
    | { version: number; text: string; source: 'resync' | 'init' | 'ack-fail'; localDoc: Text | undefined }
    | undefined
  /** 缓冲挂起期间收到的 ack 版本（flush 时与缓冲版本取 max） */
  private pendingVersionAck: number | undefined
  private flushTimer: ReturnType<typeof setTimeout> | undefined
  /** 最近一次接受的 doc.changed 版本（C-4 单调防线：重复/迟到广播直接
   *  丢弃，覆盖直发与组合排队两条路径，防止同版本增量重复应用） */
  private lastDocChangedVersion = 0

  constructor(parent: HTMLElement, deps: LiveEditorInstanceDeps, extraExtensions: Extension[] = []) {
    this.deps = deps
    this.seq = typeof deps.initialSeq === 'number' && deps.initialSeq >= 0 ? Math.floor(deps.initialSeq) : 0
    this.conflictRevision = typeof deps.initialConflictRevision === 'number' && deps.initialConflictRevision >= 0
      ? Math.floor(deps.initialConflictRevision) : 0
    this.hostDarkApplied = deps.initialDark
    this.wikilinkSuggest = deps.enableWikilinkSuggest === true
      ? new WikilinkService({
        suggestions: this.suggestions,
        send: (message) => {
          this.deps.send(message)
          if (message.kind === 'wikilink.block.accept' || message.kind === 'wikilink.block.cancel') {
            this.deps.onHibernateInputChanged?.()
          }
        },
        getSession: () => this.sessionId ? { sessionId: this.sessionId, docUri: this.docUri } : null,
        isLiveActive: () => this.deps.isLiveActive(),
        isSuspended: () => this.suspended || this.isHibernateWriteBlocked(),
        isComposing: () => this.composing,
        // #379 T04 重复标题风险提示（根 toast 面经 deps 注入；缺省静默）
        showToast: (text, severity) => this.deps.notifyToast?.(text, severity),
        // F3 无 ID 块接受的未出站编辑核对：宿主系 markerLfOffset 基于权威
        // 文本，本地有未出站编辑时先推进出站并刷新查询，落定后重按确认
        hasUnsentLocalEdits: () => this.hasUnsentLocalEditsNow(),
        scheduleFlush: () => this.requestFlushNow(),
      })
      : null
    if (deps.addonSuggestions) {
      this.addonSuggestions = new SuggestionController(this.suggestions, deps.addonSuggestions, {
        source: () => {
          const instanceId = this.addonInstanceId()
          if (!instanceId || !this.docUri || !this.deps.isLiveActive() || this.isHibernateWriteBlocked() ||
            this.suspended || this.composing || this.blankComposition) return null
          return { instanceId, docUri: this.docUri, version: this.baseVersion, revision: this.docRevision }
        },
        wikilink: this.wikilinkSuggest,
        onEditFailed: () => this.deps.notifyToast?.(t('suggestions.editFailed'), 'warning'),
      })
    }
    this.view = new EditorView({
      parent,
      state: EditorState.create({ doc: '', extensions: this.extensions(extraExtensions) }),
      dispatchTransactions: (transactions, view) => {
        if (keepNativeHtmlSelection(view, transactions)) return
        // 已构造的 Transaction 或 filter:false 不经过 state 的过滤器。
        if (!this.isHibernateWriteBlocked() || !transactions.some((tr) => tr.docChanged)) {
          const remap = view.state.facet(remapLiveEmbeds)
          if (remap.length && transactions.some(tr => tr.docChanged)) {
            const oldDoc = view.state.doc
            const changes = transactions.reduce((net, tr) => net.compose(tr.changes), ChangeSet.empty(oldDoc.length))
            if (!changes.empty) for (const move of remap) move(changes, oldDoc)
          }
          view.update(transactions)
        }
      },
    })
    guardHiddenViewport(this.view)
    registerFmPopoverLifecycle(this.view, {
      onHibernateInputChanged: () => this.deps.onHibernateInputChanged?.(),
      isHibernateWriteBlocked: () => this.isHibernateWriteBlocked(),
    })
    this.suggestions.attach(this.view)
    // P2-11：图片弹窗实例上下文随实例注册（按 EditorView 反查——widget
    // 的 popup 按钮打开弹窗时捕获所属实例的资源身份，不读主正文）
    if (deps.imagePopupSource && this.view) {
      registerImagePopupSource(this.view, deps.imagePopupSource)
    }
  }

  // ---- 会话身份与观测（根 chrome / 探针消费；只读透出）----

  /** 目标会话身份（init 时由根设置；未初始化返回空串） */
  get targetSessionId(): string {
    return this.sessionId
  }

  get targetDocUri(): string {
    return this.docUri
  }

  /** 撤销分段持久化字段（根合并进面板 PersistedState） */
  get seqNow(): number {
    return this.seq
  }

  get conflictRevisionNow(): number {
    return this.conflictRevision
  }

  /** 冲突暂停态（根命令门控/探针消费） */
  get isSuspended(): boolean {
    return this.suspended
  }

  /** P2-05（#282）本地输入是否在途/组合中：IME 组合、空白格组合暂缓、
   *  未 ack 的 edit.request、暂缓未发集任一在场即 true——显式退出意图
   *  在此态下先保留实例，落定后重新检查最新 dirty（不吞输入、不把未
   *  提交输入误报已保存） */
  hasPendingLocalInput(): boolean {
    return this.composing || this.blankComposition !== null ||
      this.inFlight.size > 0 || this.deferredLocal !== null
  }

  hasHibernateInput(): boolean {
    return this.suspended || this.hasPendingLocalInput() || this.view?.composing === true ||
      this.composeNetChanges?.ending === true || this.pendingImageReads > 0 ||
      this.imagePastePending.size > 0 || this.wikilinkSuggest?.hasPendingBlockAccept() === true ||
      (this.view !== undefined && hasDirtyFmPopoverDraft(this.view))
  }

  private isHibernateWriteBlocked(): boolean {
    return this.deps.isHibernateWriteBlocked?.() === true
  }

  /** P2-05：pending → idle 翻转检测（翻转时一次性通知 deps） */
  private pendingInputNotified = false

  private notifyInputSettle(): void {
    this.deps.onHibernateInputChanged?.()
    if (this.hasPendingLocalInput()) {
      this.pendingInputNotified = true
      return
    }
    if (this.gitGutterPending?.documentVersion === this.baseVersion) {
      // 此入口也被 CM6 updateListener 调用；不能在更新栈内再 dispatch。
      queueMicrotask(() => this.flushGitGutterUpdate())
    }
    if (this.view) rendererSources?.settled(this.view)
    if (this.pendingInputNotified) {
      this.pendingInputNotified = false
      this.deps.onLocalInputSettled?.()
    }
  }

  /** 行号开关生效态（行号探针消费） */
  get lineNumbersEnabled(): boolean {
    return this.lineNumbersOn
  }

  /** 多光标开关生效态（上下加光标命令门控消费） */
  get multicursorEnabled(): boolean {
    return this.multicursorOn
  }

  /** 代码块卡片高亮开关（悬停/嵌入投影面板的浮层朴素高亮消费） */
  get codeCardHighlightEnabled(): boolean {
    return this.codeCardConfig.highlight
  }

  /** 代码块卡片配置快照（阅读侧卡片增强消费；live 权威配置的唯一来源） */
  get codeCardConfigSnapshot(): CodeCardConfig {
    return this.codeCardConfig
  }

  getView(): EditorView | undefined {
    return this.view
  }

  /** 目标会话身份（根在收到 init 时设置；出站消息自此携带实例目标） */
  setSession(sessionId: string, docUri: string, reference = false): void {
    if (this.deps.enableGitGutter && (sessionId !== this.sessionId || docUri !== this.docUri)) {
      this.gitGutterGeneration = 0
      this.gitGutterPending = undefined
      if (this.view?.state.field(gitGutterLines, false)?.length) {
        this.view.dispatch({ effects: setGitGutterLines.of([]) })
      }
    }
    this.sessionId = sessionId
    this.docUri = docUri
    const view = this.view
    if (view) setRendererFrame(view, () => {
      if (view !== this.view || this.sessionId !== sessionId || this.docUri !== docUri) return
      const doc = view.state.doc
      const version = this.baseVersion
      return {
        view, version, revision: doc, text: () => doc.toString(),
        liveFences: this.suspended ? undefined : view.state.field(mermaidFencesField, false)?.spans,
        target: reference ? { kind: 'live', portId: sessionId } : { kind: 'main' },
        current: () => this.view === view && this.sessionId === sessionId && this.docUri === docUri && this.baseVersion === version &&
          view.state.doc === doc && !this.suspended && !this.hasPendingLocalInput(),
      }
    })
  }

  /** 真实粘贴沿用读图前的目标；宿主测试注入绕过拦截时以登记时刻为准。 */
  noteImagePastePending(reqId: number, target?: ImagePasteTarget): void {
    if (this.isHibernateWriteBlocked() || !this.view) return
    this.imagePastePending.set(reqId, target ?? {
      sessionId: this.sessionId, docUri: this.docUri,
      doc: this.view.state.doc, selection: this.view.state.selection,
    })
    this.deps.onHibernateInputChanged?.()
  }

  /** #161 粘贴总开关 + Live 激活 + 非暂停（createImagePaste 的 isEnabled
   *  与测试注入共用同一守卫口径；设置快照运行时读取）。阅读模式不接管
   *  （只读语义）；暂停面板不产生新写回链路 */
  private imagePasteEnabledNow(): boolean {
    const raw = this.settings?.[IMAGE_PASTE_KEY]
    const enabled = typeof raw === 'boolean' ? raw : IMAGE_PASTE_DEFAULT
    return enabled && this.deps.isLiveActive() && !this.suspended && !this.isHibernateWriteBlocked()
  }

  /** P2-11（#288）测试钩子配套：以实例真实管线注入粘贴载荷（宿主测试无法
   *  向 webview 派发真实剪贴板事件）——守卫与 createImagePaste 拦截同口径，
   *  reqId 分配与在途登记同实例空间（结果路由的配对守卫由此成立） */
  pasteImageFromTest(payload: { mime: string; dataBase64: string; fileNameHint?: string }): boolean {
    const view = this.view
    if (!view || !this.sessionId || !this.imagePasteEnabledNow() ||
      view.state.readOnly || !view.state.facet(EditorView.editable)) {
      return false
    }
    const reqId = ++this.imagePasteReqId
    this.noteImagePastePending(reqId)
    this.deps.send({
      kind: 'image.paste',
      sessionId: this.sessionId,
      docUri: this.docUri,
      reqId,
      mime: payload.mime,
      dataBase64: payload.dataBase64,
      ...(payload.fileNameHint !== undefined ? { fileNameHint: payload.fileNameHint } : {}),
    })
    return true
  }

  /** 实例释放：flush 计时清零 + EditorView 销毁（DOM 随 destroy 移除）+
   *  图片弹窗实例上下文注销（P2-11——释放后的弹窗操作回落全局上下文，
   *  不持死实例资源）。不触碰根 chrome 与其他实例 */
  destroy(): void {
    if (this.flushTimer !== undefined) {
      clearTimeout(this.flushTimer)
      this.flushTimer = undefined
    }
    // T06（#355）实例销毁：全部在途 SDK 凭据以 view-disposed 终结（不泄漏
    // pending Promise；之后到达的 ack 无可结算对象）
    this.settleAllAddonPending('view-disposed')
    this.addonSuggestions?.detach()
    this.suggestions.destroy()
    if (this.view) {
      closeFmPopoverForView(this.view)
      unregisterFmPopoverLifecycle(this.view)
      unregisterImagePopupSource(this.view)
      setRendererFrame(this.view)
      this.view.destroy()
    }
    this.view = undefined
  }

  // ---- T06（#355）附加组件统一视图编辑面（SDK views 的实例侧实现） ----

  /** seq → 来源列表（ack 结算路由；仅 SDK 事务携带。暂停清理后查不到，
   *  对应凭据已在 enterSuspended 以 suspended 结算——幂等不重复） */
  private originsOfSeq(seq: number): EditOriginMeta[] | undefined {
    return this.sentTxns.find((t) => t.seq === seq)?.origins
  }

  /** 逐 opId 恰好一次结算（重复/未知 opId 静默丢弃） */
  private settleAddonOrigin(opId: string, result: AddonApplyEditsResult): void {
    const resolve = this.addonPending.get(opId)
    if (resolve !== undefined) {
      this.addonPending.delete(opId)
      resolve(result)
    }
  }

  /** 全部在途凭据终结（destroy / 暂停） */
  private settleAllAddonPending(reason: 'view-disposed' | 'suspended' | 'conflict'): void {
    for (const opId of [...this.addonPending.keys()]) {
      this.settleAddonOrigin(opId, { ok: false, reason })
    }
  }

  /** 快照修订标记（getSnapshot 的 revision 源） */
  addonDocRevision(): number {
    return this.docRevision
  }

  /** SDK getSnapshot：文本（含页面未确认输入）、多选区、权威版本与修订
   *  标记（UTF-16/LF）。视图不在场（reading/销毁）返回 null */
  snapshotForAddon(): AddonEditorSnapshot | null {
    const view = this.view
    if (!view) {
      return null
    }
    return {
      text: view.state.doc.toString(),
      selections: view.state.selection.ranges.map((r) => ({ anchor: r.anchor, head: r.head })),
      version: this.baseVersion,
      revision: this.docRevision,
    }
  }

  /** SDK applyEdits 实例侧执行：快照校验 → 本地原子事务（changes + 可选
   *  selection + 来源标记）→ 出站管线携带 origin → 凭据在 ack 终态结算。
   *  来源列表由 SDK 层构造注入（首项 = 本次提交声明：atomic 或单笔
   *  joinPrevious；合并并入发生在暂缓窗口的段拼接）。 */
  applyAddonEdit(input: AddonEditInput): Promise<AddonApplyEditsResult> {
    const view = this.view
    if (!view) {
      return Promise.resolve({ ok: false, reason: 'view-disposed' })
    }
    if (this.isHibernateWriteBlocked()) {
      return Promise.resolve({ ok: false, reason: 'read-only' })
    }
    if (this.suspended) {
      return Promise.resolve({ ok: false, reason: 'suspended' })
    }
    // 空白格组合缓冲在场：程序化写入会被组合缓冲吸收（来源丢失）——
    // 保守拒绝（组合结束后可重试；已知边界，不静默错位）
    if (this.blankComposition !== null) {
      return Promise.resolve({ ok: false, reason: 'suspended' })
    }
    // 快照修订失配（旧快照）：明确拒绝，不自动重定位重试（设计 §5.1：
    // 内核输入重定位与 API 旧快照拒绝是两件事，不混成任意自动重试）
    if (input.request.revision !== this.docRevision) {
      return Promise.resolve({ ok: false, reason: 'stale-snapshot' })
    }
    // 变更边界校验（非法请求不进 CM6 事务——dispatch 会抛出而非拒绝）
    const docLength = view.state.doc.length
    for (const c of input.request.changes) {
      if (c.offset < 0 || c.length < 0 || c.offset + c.length > docLength) {
        return Promise.resolve({ ok: false, reason: 'invalid-request' })
      }
    }
    if (input.request.selection !== undefined) {
      const growth = totalInserted(input.request.changes) - input.request.changes.reduce((sum, c) => sum + c.length, 0)
      // #498 逐 range 覆盖（数组形态不坍缩校验面）；空数组拒绝（create 要求非空）
      const positions = Array.isArray(input.request.selection)
        ? input.request.selection.flatMap((r) => [r.anchor, r.head])
        : [input.request.selection.anchor, input.request.selection.head]
      // reduce 而非展开传参：数万 ranges 的展开受调用栈深限制（会抛而非拒绝）
      if (positions.length === 0 || positions.reduce((a, b) => Math.max(a, b), 0) > docLength + growth) {
        return Promise.resolve({ ok: false, reason: 'invalid-request' })
      }
    }
    // selection 形态归一：单对象旧形态 EditorSelection.single；数组走
    // EditorSelection.create（mainIndex=0，对齐 setSelectionForAddon 语义）
    const selection = input.request.selection === undefined
      ? undefined
      : Array.isArray(input.request.selection)
        ? EditorSelection.create(
          input.request.selection.map((r) => EditorSelection.range(r.anchor, r.head)),
          0,
        )
        : EditorSelection.single(input.request.selection.anchor, input.request.selection.head)
    const netChanged = input.request.changes.some((c) => c.length > 0 || c.text.length > 0)
    if (!netChanged) {
      // 零文本变更：选区类操作——本地原子应用（可选 selection 事务）、不
      // 出站、不造文本撤销项，凭据以当前基线签发（宿主无对应条目）
      if (selection !== undefined) {
        view.dispatch({
          selection,
          annotations: addonEditOriginTag.of({ origins: input.origins }),
        })
      }
      return Promise.resolve({
        ok: true,
        credential: { opId: input.origins[0]!.opId, version: this.baseVersion },
      })
    }
    return new Promise<AddonApplyEditsResult>((resolve) => {
      for (const o of input.origins) {
        this.addonPending.set(o.opId, resolve)
      }
      const changes = input.request.changes.map((c) => ({ from: c.offset, to: c.offset + c.length, insert: c.text }))
      view.dispatch({
        changes,
        ...(selection !== undefined ? { selection } : {}),
        annotations: addonEditOriginTag.of({ origins: input.origins }),
      })
    })
  }

  /** 派发完成后读取实际出站分段，不用本地修订或组件 ID 猜测是否合批。 */
  submitAddonEdit(input: AddonEditInput): AddonEditSubmission {
    const receipt = this.applyAddonEdit(input)
    const origin = input.origins[0]!
    const tail = this.deferredSegments.at(-1)?.origins
    const joinedAtomicSegment = tail?.[0]?.undo === 'atomic' && tail.at(-1) === origin
    return {
      receipt,
      needsHistoryAck: origin.undo === 'joinPrevious' && this.addonPending.has(origin.opId) && !joinedAtomicSegment,
    }
  }

  /** SDK setSelection：本地选区事务（零文本变更，不出发站、不造撤销项）；
   *  返回是否接受（视图不在场或暂停拒绝） */
  setSelectionForAddon(ranges: AddonSelectionRange[]): boolean {
    const view = this.view
    if (!view || this.suspended || ranges.length === 0) {
      return false
    }
    const docLength = view.state.doc.length
    for (const r of ranges) {
      if (Math.max(r.anchor, r.head) > docLength) {
        return false
      }
    }
    view.dispatch({ selection: EditorSelection.create(
      ranges.map((r) => EditorSelection.range(r.anchor, r.head)),
      0,
    ) })
    return true
  }

  /** SDK reveal：滚动定位（零文本变更；不移动光标——只读定位语义） */
  revealForAddon(offset: number): boolean {
    const view = this.view
    if (!view) {
      return false
    }
    if (offset < 0 || offset > view.state.doc.length) {
      return false
    }
    view.dispatch({ effects: EditorView.scrollIntoView(offset, { y: 'center' }) })
    return true
  }

  // ---- #410 附加组件标题折叠面（experimental.headingFold 的实例侧实现） ----
  // 查询消费 headingFold 纯函数族（headingSpansOf 的缓存入口
  // foldableSpansCached——#426 起查询与计数统一走共享缓存，不复制逻辑）；
  // 命令消费 effect 驱动操作
  // （applyHeadingFoldOperation / setHeadingFolds——编程触发与用户触发
  // 同链路，无 DOM-only 路径）。Live-only 门控（mode/只读/句柄存活）由
  // addonViews 层承担，本层只认 view 在场。全程零写回（折叠是视图态）。

  /** 实例侧有效折叠派生视图（LF 偏移；视图不在场 null → 调用方折 view-disposed）。
   *  #426 起走 foldableSpansCached 共享缓存按折叠键过滤（folds = 可折叠
   *  全集 ∩ 折叠键，语义与 effectiveHeadingFolds 直查等价）——同一 doc
   *  版本内按键热路径的重复查询不再全文档重扫，调用成本 O(标题数) 过滤；
   *  返回前逐项拷贝（附加组件侧变异不得污染共享缓存，对齐 foldable 口径） */
  headingFoldsForAddon(): readonly AddonHeadingFoldSpan[] | null {
    const view = this.view
    if (!view) {
      return null
    }
    const keys = view.state.field(headingFoldField, false) ?? new Set<number>()
    const tree = view.state.field(liveDecorationsField, false)?.tree
    return foldableSpansCached(view.state.doc, tree)
      .filter((span) => keys.has(span.key))
      .map((span) => ({ ...span }))
  }

  /** 实例侧全部可折叠标题区间（空节/纯空白节排除；共享缓存路径——与
   *  箭头插件/foldAll 同一 doc 版本共享一次派生）。返回前逐项拷贝：
   *  附加组件侧变异不得污染 foldableCache（同 doc 版本内箭头/foldAll
   *  连带消费脏数据，rl2 第 2 轮复核 P1） */
  foldableHeadingSpansForAddon(): readonly AddonHeadingFoldSpan[] | null {
    const view = this.view
    if (!view) {
      return null
    }
    const tree = view.state.field(liveDecorationsField, false)?.tree
    return foldableSpansCached(view.state.doc, tree).map((span) => ({ ...span }))
  }

  /** 五操作执行：直传本体执行体（选区驱动三操作 + 全文档两操作）；
   *  upToLevel 参数化 = foldableHeadingSpans 过滤后并入（既有 effect 的
   *  批量组合）。applied = 有效折叠区间前后变化数（派生口径） */
  applyHeadingFoldForAddon(
    operation: AddonHeadingFoldOperation,
    options?: AddonHeadingFoldApplyOptions,
  ): { applied: number } | 'view-disposed' {
    const view = this.view
    if (!view) {
      return 'view-disposed'
    }
    const before = this.effectiveFoldKeys(view)
    if (operation === 'foldAll' && options?.upToLevel !== undefined) {
      const keys = view.state.field(headingFoldField, false) ?? new Set<number>()
      const tree = view.state.field(liveDecorationsField, false)?.tree
      const spans = foldableSpansCached(view.state.doc, tree)
        .filter((s) => s.level <= options.upToLevel!)
      if (spans.length > 0) {
        const next = new Set(keys)
        for (const span of spans) {
          next.add(span.key)
        }
        setHeadingFolds(view, next)
      }
    } else {
      const opId: HeadingFoldOperationId = ADDON_HEADING_FOLD_OP_BY_ID[operation]
      applyHeadingFoldOperation(view, opId)
    }
    return { applied: countChanged(before, this.effectiveFoldKeys(view)) }
  }

  /** 按区间键批量组合：fold = 并入可折叠键集、unfold = 差集当前有效折叠；
   *  键集先过滤到对应键集（脱靶键静默忽略——派生过滤语义，不进键集） */
  foldAtForAddon(keys: readonly number[], fold: boolean): { applied: number } | 'view-disposed' {
    const view = this.view
    if (!view) {
      return 'view-disposed'
    }
    const current = view.state.field(headingFoldField, false) ?? new Set<number>()
    const tree = view.state.field(liveDecorationsField, false)?.tree
    const valid = fold
      ? new Set(foldableSpansCached(view.state.doc, tree).map((s) => s.key))
      : this.effectiveFoldKeys(view)
    const next = new Set(current)
    let hit = false
    for (const key of keys) {
      if (!valid.has(key)) {
        continue // 脱靶键：无行为（不进键集——原始键集语义的 API 侧守卫）
      }
      if (fold ? !next.has(key) : next.has(key)) {
        if (fold) {
          next.add(key)
        } else {
          next.delete(key)
        }
        hit = true
      }
    }
    const before = this.effectiveFoldKeys(view)
    if (hit) {
      setHeadingFolds(view, next)
    }
    return { applied: countChanged(before, this.effectiveFoldKeys(view)) }
  }

  /** 当前有效折叠键集（派生口径——原始键集不出本类）。#426 起走
   *  foldableSpansCached 共享缓存过滤（apply/foldAt/unfoldAt 的前后
   *  计数路径同享缓存，语义与 effectiveHeadingFolds 直查等价） */
  private effectiveFoldKeys(view: EditorView): ReadonlySet<number> {
    const keys = view.state.field(headingFoldField, false) ?? new Set<number>()
    const tree = view.state.field(liveDecorationsField, false)?.tree
    return new Set(foldableSpansCached(view.state.doc, tree)
      .filter((span) => keys.has(span.key))
      .map((span) => span.key))
  }

  // ---- #433 附加组件语法查询面（experimental.syntax 的实例侧装配） ----
  // addonViews 层承担拒绝分层（三值），本层只认 view 在场。取数 = 三条
  // 常驻管线快照（liveDecorationsField 的 tree/fm + mathBlocksField 跨行
  // 块表），判定在 shared addonSyntaxApi 纯函数——本层不复制判定逻辑。

  /** 光标处行类型（块级维度）。pos 钳制到文档长度（行尾是合法光标位）；
   *  视图不在场 'view-disposed' → 调用方折拒绝 */
  syntaxLineTypeForAddon(pos: number): AddonSyntaxLineJudge | 'view-disposed' {
    const view = this.view
    if (!view) {
      return 'view-disposed'
    }
    const deco = view.state.field(liveDecorationsField, false)
    return addonSyntaxLineTypeAt({
      doc: view.state.doc,
      tree: deco?.tree,
      fm: deco?.fm ?? null,
      mathBlocks: view.state.field(mathBlocksField, false) ?? [],
    }, Math.min(pos, view.state.doc.length))
  }

  /** 位置级行内标记（code/formula/none；取数与钳制口径同上） */
  syntaxInlineForAddon(pos: number): AddonSyntaxInlineJudge | 'view-disposed' {
    const view = this.view
    if (!view) {
      return 'view-disposed'
    }
    const deco = view.state.field(liveDecorationsField, false)
    return addonSyntaxInlineAt({
      doc: view.state.doc,
      tree: deco?.tree,
      fm: deco?.fm ?? null,
      mathBlocks: view.state.field(mathBlocksField, false) ?? [],
    }, Math.min(pos, view.state.doc.length))
  }

  // ---- T07（#356）附加组件输入行为链（内核情境门控后的驱动点） ----

  /** 行为链驱动的实例身份（注册进 addonViews 时由注册方告知）。同一
   *  入口也是 #426 身份 field 的写入点——view 在场即同步写入 state，
   *  SDK 反查面（experimental.viewIdentity）据此取值 */
  setAddonBehaviorIdentity(instanceId: string): void {
    this.addonBehaviorInstanceId = instanceId
    if (this.view) {
      this.view.dispatch({ effects: setAddonInstanceId.of(instanceId) })
    }
  }

  /** 实例的 addonViews 句柄键（注册前 undefined；#360 T11 界面回调的
   *  目标路由经此把焦点嵌入解析为可寻址句柄 ID） */
  addonInstanceId(): string | undefined {
    return this.addonBehaviorInstanceId
  }

  /**
   * 用户键入事务的链驱动检测（updateListener 逐事务调用）。门控次序与
   * 口径（票面：内核只读、IME、表格、Tab 等既有情境门控先于行为链）：
   * - 只读：非 Live/已销毁实例没有输入事务，天然不达此路径；
   * - IME（#399）：组合进行期（composing/空白格组合缓冲在场）与组合
   *   中间态事务不驱动——候选中间态不是行为输入（symbol-input「IME
   *   组合期时序」同口径）；定稿由 compositionend 后的微任务单独驱动，
   *   不靠定稿 compose 事务再次触发；
   * - 表格：tableRegionField 格区内的键入不驱动（格区归 tableEditing，
   *   结构不被行为改写——#124「表格格区不接管」同口径）；
   * - Tab：Tab 是 keymap 命令（fenceEscape/tableEditing/indentEditing
   *   三段优先级），不是 input.type 事务，天然不驱动——不新增可绑定
   *   命令绕过固定情境链；
   * - 代码上下文：frontmatter/块级代码/块级 HTML（inBlockCodeContext，
   *   #649 拆分自 #123/#124 符号口径——不含行内代码，附加组件输入规则
   *   对齐上游可触达面：`·` 升级代码块类规则的触发形态就在行内代码内）
   *   排除——行为只作用于正文，行内代码内的键入照常驱动；
   * - 程序化事务排除：外部同步（externalSync）与 SDK 修饰
   *   （addonEditOriginTag）不触发（防第二写入口/递归）；内置程序化符号
   *   事务（builtinEditOrigin，#595——#123 补全/#124 包裹在 compositionend
   *   或键入放行后微任务派发的兜底 attempt）同样不触发：IME 定稿的驱动
   *   已由 #593 补驱动、键入路径已由 #597 放行的原始键入事务以干净形态
   *   （原始 inputText/replaced）完成，内置加工事务不重复驱动（展开/
   *   闭合形态不作为二次驱动外泄）。
   * 触发面：userEvent 以 input.type 开头（普通键入；paste/drop/undo 不
   * 驱动）+ delete 白名单（backward/forward/selection/cut/line——#400；
   * paste/drop/undo 与 dedent 等命令族删除仍不驱动）。
   */
  private maybeDriveAddonBehaviors(tr: Transaction, state: EditorState): void {
    if (this.deps.driveAddonBehaviors === undefined || this.addonBehaviorInstanceId === undefined || !tr.docChanged) {
      return
    }
    if (tr.annotation(externalSync) || tr.annotation(addonEditOriginTag) || tr.annotation(builtinEditOrigin)) {
      return
    }
    const userEvent = tr.annotation(Transaction.userEvent)
    if (userEvent === undefined || !(userEvent.startsWith('input.type') || ADDON_BEHAVIOR_DELETE_USER_EVENTS.has(userEvent)) || userEvent.includes('.compose')) {
      return
    }
    if (this.composing || this.blankComposition !== null) {
      return
    }
    // 网格编辑态判定用事务前状态：键入事务（docChanged）本身会把
    // tableRegionField 清空（region 只跨非文档事务存活），updateListener
    // 读当前 state 恒为空——「键入发生在网格内」的基准是键入前的 region
    //（#123/#124 的 filter 阶段同基准：tr.startState）
    if (tr.startState.field(tableRegionField, false)) {
      return
    }
    if (state.selection.ranges.some((range) => inBlockCodeContext(state, range.from) || inBlockCodeContext(state, range.to))) {
      return
    }
    // #600 blankRow 规范化接管域：整行重建事务携带原始键入载荷（该路径
    // 恒纯插入，replaced 为 null）——行为链以原始输入驱动，规范化对组
    // 件透明；快照仍为当前（规范化后）文档，组件编辑计划即当前坐标
    const rawInput = tr.annotation(blankRowRawInput)
    const logical = tr.annotation(tableLogicalInput)
    let inputText = rawInput?.inputText ?? ''
    let replacedFrom = -1
    let replacedTo = -1
    let replacedText = ''
    if (!rawInput) {
      const inputChanges = logical?.changes ?? tr.changes
      inputChanges.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
        inputText += inserted.sliceString(0)
        if (toA > fromA) {
          replacedFrom = replacedFrom < 0 ? fromA : Math.min(replacedFrom, fromA)
          replacedTo = Math.max(replacedTo, toA)
          replacedText += tr.startState.doc.sliceString(fromA, toA)
        }
      })
    }
    // 跨格输入的旧选中文字不变，但组件据 replaced.from 查快照中的触发符。
    const offset = logical?.insertAt !== undefined ? logical.insertAt - replacedFrom : 0
    const replaced = rawInput || replacedFrom < 0 ? null
      : { from: replacedFrom + offset, to: replacedTo + offset, text: replacedText }
    // 微任务延迟：链执行的首次 applyEdits 会在其 await 求值时**同步**
    // dispatch 修饰事务（Promise executor 同步语义）——若在此处（键入
    // 事务的 updateListener 同步段内）直接驱动，修饰事务会嵌套 dispatch
    // 并**先于本次输入**进入出站管线（输入被 touches 暂缓、修饰以基态
    // 坐标直发——反序错位，集成 diag1 实证）。微任务时点在当前 update
    // flush 收尾之后：输入先记账出站，修饰按正确时序暂缓/投影。
    const instanceId = this.addonBehaviorInstanceId
    const userEventRef = userEvent
    const inputTextRef = inputText
    const replacedRef = replaced
    queueMicrotask(() => {
      this.deps.driveAddonBehaviors?.({ instanceId, userEvent: userEventRef, inputText: inputTextRef, replaced: replacedRef })
    })
  }

  /**
   * #495 多选区组合定稿的选区补偿（compositionend 钩子内调用——DOM 组合
   * 已结束，写回选区不再中断 IME）。以「组合起点选区 + 组合期净变更
   * assoc=1 映射」推导前进后的选区；与现状一致（CM6 自身映射已前进——
   * mainSel 在场的形态，或取消组合回退原位）不派发。
   * 门控：空白格/表格组合缓冲在场时选区归表格管线（finishBlankComposition
   * 规范化），不补偿；选区 range 数与起点不一致（组合中被程序化变更）
   * 保守跳过。纯选区事务：零文本变更、不出站、不进撤销栈。
   * 残余边界：若定稿 DOM 变异晚于 compositionend 交付（CM6 走微任务
   * 后补 flush 的形态），本补偿在净变更缺席下推导——零候选轮的单发组合
   * 会退化为未补偿形态（不会更糟）；VS Code webview（Chromium）经 CDP
   * 实证为定稿先于 compositionend（#399 注释），本补偿按先序形态设计。
   */
  private compensateMultiCursorCompose(): number | undefined {
    const compose = this.multiCursorCompose
    this.multiCursorCompose = null
    const view = this.view
    if (!compose || !view || this.blankComposition !== null) {
      return
    }
    const current = view.state.selection
    if (current.ranges.length !== compose.startSelection.ranges.length) {
      return
    }
    const derived = EditorSelection.create(
      compose.startSelection.ranges.map((r) => EditorSelection.range(
        compose.netChanges.mapPos(r.anchor, 1),
        compose.netChanges.mapPos(r.head, 1),
      )),
      compose.startSelection.mainIndex,
    )
    const settled = current.mainIndex === derived.mainIndex &&
      current.ranges.every((r, i) =>
        r.anchor === derived.ranges[i]!.anchor && r.head === derived.ranges[i]!.head)
    if (!settled) {
      view.dispatch({ selection: derived })
    }
    return view.state.selection.main.head
  }

  /** 标点净插入已验证：落点取文本变更的末端，不从原生选区推断。 */
  private settleComposePunctuationCaret(view: EditorView, after: number): void {
    const { doc, selection } = view.state
    const { main } = selection
    if (view.compositionStarted || !view.hasFocus || selection.ranges.length !== 1) return
    const native = nativeCaretOf(view, view.contentDOM.ownerDocument.getSelection())
    if (!main.empty || main.head !== after || native !== after) {
      view.dispatch({ selection: { anchor: after } })
    }
    this.committedPunctuationCaret = { doc, after }
  }

  /**
   * 定稿微任务：先校正单标点光标，再以实际定稿位置驱动附加组件（#399/#649）。
   * replaced 来自组合起点文档（#593），而不是后续可能改过的文本或选区。
   */
  private finishComposeCommit(
    view: EditorView,
    data: string,
    compose: LiveEditorInstance['composeNetChanges'],
    multi: { doc: Text; head: number } | null,
    cellCommit?: TableCellCompositionCommit,
  ): void {
    const state = cellCommit?.state ?? compose?.lastEditState ?? view.state
    let changeCount = 0
    let insertedEnd: number | undefined
    let replacedFrom = -1
    let replacedTo = -1
    let replacedText = ''
    if (!cellCommit && compose) {
      compose.net.iterChanges((fromA, toA, _fromB, toB, inserted) => {
        if (++changeCount === 1 && inserted.toString() === data) insertedEnd = toB
        if (toA > fromA) {
          replacedFrom = replacedFrom < 0 ? fromA : Math.min(replacedFrom, fromA)
          replacedTo = Math.max(replacedTo, toA)
          replacedText += compose.startDoc.sliceString(fromA, toA)
        }
      })
      if (changeCount !== 1) insertedEnd = undefined
      const at = compose.startCaret
      if (at !== null && !compose.selectionTaken && view.state.doc === state.doc && replacedFrom < 0 &&
          insertedEnd === at + 1 && data.length === 1 && /\p{P}/u.test(data)) {
        this.settleComposePunctuationCaret(view, insertedEnd)
      }
    }
    const instanceId = this.addonBehaviorInstanceId
    if (this.deps.driveAddonBehaviors === undefined || instanceId === undefined) return
    const head = cellCommit?.head ?? (multi?.doc === state.doc ? multi.head : insertedEnd ?? state.selection.main.head)
    if (inBlockCodeContext(state, head - 1) || inBlockCodeContext(state, head)) return
    const replaced = cellCommit ? cellCommit.replaced
      : replacedFrom < 0 ? null : { from: replacedFrom, to: replacedTo, text: replacedText }
    this.deps.driveAddonBehaviors({ instanceId, userEvent: 'input.type.compose', inputText: data, replaced })
  }

  // ---- #376 T01 双链联想会话（根路由与模式切换消费） ----

  /** 查询结果入站（根按实例路由；控制器内 reqId/generation/会话三重守卫） */
  handleWikilinkQueryResult(message: Extract<HostToWebview, { kind: 'wikilink.query.result' }>): void {
    this.wikilinkSuggest?.handleResult(message)
  }

  /** 标题查询结果入站（#379 T04；根按实例路由，控制器内同构守卫） */
  handleWikilinkHeadingQueryResult(
    message: Extract<HostToWebview, { kind: 'wikilink.heading.query.result' }>,
  ): void {
    this.wikilinkSuggest?.handleHeadingResult(message)
  }

  /** 块查询结果入站（#380 T05；根按实例路由，控制器内同构守卫） */
  handleWikilinkBlockQueryResult(
    message: Extract<HostToWebview, { kind: 'wikilink.block.query.result' }>,
  ): void {
    this.wikilinkSuggest?.handleBlockResult(message)
  }

  /** 无 ID 块接受结果入站（#380 T05；控制器内 reqId/会话守卫与字段复核） */
  handleWikilinkBlockAcceptResult(
    message: Extract<HostToWebview, { kind: 'wikilink.block.accept.result' }>,
  ): void {
    this.wikilinkSuggest?.handleBlockAcceptResult(message)
    this.deps.onHibernateInputChanged?.()
  }

  /** 候选失效信号（#377 T02）：索引/清单变更——控制器去抖后重发当前查询 */
  handleWikilinkInvalidate(): void {
    this.wikilinkSuggest?.handleInvalidate()
  }

  testConfirmWikilinkFile(message: Extract<HostToWebview, { kind: 'wikilink.test.confirmFile' }>): void {
    this.wikilinkSuggest?.testConfirmFile(message)
  }

  /** 候选会话是否在场（#381 T06：嵌入 Esc 链的豁免判定——候选先关一次，
   *  下一次 Esc 才走引用关闭链路；未装配联想的实例恒 false） */
  hasActiveSuggestion(): boolean {
    return this.suggestions.active
  }

  invokeSuggestions(directKey?: string): boolean {
    return !!this.view && !!this.addonSuggestions?.update(this.view, directKey ? 'direct' : 'invoke', directKey)
  }

  /** 显式关闭候选（模式切换等根时机；幂等） */
  closeSuggestions(): void {
    this.suggestions.close()
  }

  /** 链接激活意图上报（#10：执行归宿主）——正文链接（createLinkInteractions）
   *  与受保护 HTML 渲染区内的链接（#742）同一出口 */
  private sendLinkActivate(href: string, srcStart: number, srcEnd: number): void {
    if (!this.sessionId) return
    this.deps.send({
      kind: 'link.activate',
      sessionId: this.sessionId,
      docUri: this.docUri,
      href,
      srcStart,
      srcEnd,
    })
  }

  // ---- 设置热重配（Live 扩展组；快照由根在 settings 消息到达时传入）----

  /** 应用 Live 侧设置（行号/表格网格/代码卡片/符号三组/多光标/HTML 源码淡显）：
   *  缺键回定义默认（向后兼容）；非布尔形态忽略（协议是宽标量容器，
   *  类型语义校验归宿主，webview 侧防御）。经 Compartment.reconfigure
   *  增删扩展组，EditorView 不重建 */
  applySettings(values: SettingsPayload | undefined): void {
    this.settings = values
    this.applyLineNumbersSetting()
    this.syncGitGutterMode()
    this.applyTableBlockRenderSetting()
    this.applyCodeCardSetting()
    this.applySymbolAutocompleteSetting()
    this.applySymbolSelectionWrapSetting()
    this.applyMulticursorSetting()
    this.applyTabEscapeSetting()
    this.applyHtmlFadedSourceSetting()
    this.applyLinkIconSetting()
  }

  /** 宿主明暗热跟随（body class 判定在根；等值跳过——初始值取装配时刻） */
  applyDarkTheme(dark: boolean): void {
    if (dark === this.hostDarkApplied || !this.view) {
      return
    }
    this.hostDarkApplied = dark
    this.view.dispatch({
      effects: this.darkCompartment.reconfigure(EditorView.darkTheme.of(dark)),
    })
  }

  /** #358 T09 生效渲染提供者变化（附加组件接管/交还）：派发围栏表全量
   *  重扫 + 装饰重建效应（装饰实例缓存在字段更新路径清空——widget 换新
   *  DOM，旧提供者容器随旧 widget 退场，迟到结果写脱离节点不回潮） */
  applyRendererLanguagesChanged(): void {
    this.view?.dispatch({ effects: rendererLanguagesChanged.of(null) })
  }

  /** 设置和模式共用同一装配门；Reading 保留 EditorView 但不保留 Git 状态。 */
  syncGitGutterMode(): void {
    const view = this.view
    if (!view || !this.deps.enableGitGutter) return
    const active = this.deps.isLiveActive() && this.settings?.[GIT_GUTTER_KEY] === true
    if (!active && (this.settings || !this.deps.isLiveActive())) this.gitGutterPending = undefined
    if (active !== (view.state.field(gitGutterLines, false) !== undefined)) {
      view.dispatch({ effects: this.gitGutterCompartment.reconfigure(active ? liveGitGutter : []) })
    }
    if (active) this.flushGitGutterUpdate()
  }

  handleGitGutterUpdate(message: GitGutterUpdateMessage): void {
    if (!this.deps.enableGitGutter || !this.deps.isLiveActive() || message.sessionId !== this.sessionId ||
      (this.settings && this.settings[GIT_GUTTER_KEY] !== true) ||
      message.generation <= this.gitGutterGeneration || message.documentVersion < this.baseVersion) return
    this.gitGutterGeneration = message.generation
    this.gitGutterPending = message
    this.flushGitGutterUpdate()
  }

  private flushGitGutterUpdate(): void {
    const next = this.gitGutterPending
    const view = this.view
    if (!next || !view || view.state.field(gitGutterLines, false) === undefined) return
    if (next.documentVersion < this.baseVersion) {
      this.gitGutterPending = undefined
      return
    }
    if (next.documentVersion !== this.baseVersion || this.suspended || this.hasUnlandedLocalEdits()) return
    this.gitGutterPending = undefined
    view.dispatch({ effects: setGitGutterLines.of(next.lines) })
  }

  private applyLineNumbersSetting(): void {
    const raw = this.settings?.[SHOW_LINE_NUMBERS_KEY]
    const on = typeof raw === 'boolean' ? raw : SHOW_LINE_NUMBERS_DEFAULT
    if (on === this.lineNumbersOn) {
      return
    }
    this.lineNumbersOn = on
    this.view?.dispatch({
      effects: this.lineNumbersCompartment.reconfigure(on ? liveLineNumbers() : []),
    })
  }

  private applyTableBlockRenderSetting(): void {
    const raw = this.settings?.[TABLE_BLOCK_RENDER_KEY]
    const on = typeof raw === 'boolean' ? raw : TABLE_BLOCK_RENDER_DEFAULT
    if (on === this.tableBlockRenderOn) {
      return
    }
    this.tableBlockRenderOn = on
    this.view?.dispatch({
      effects: this.tableRenderCompartment.reconfigure(tableContainerRenderFacet.of(on)),
    })
  }

  private applyCodeCardSetting(): void {
    const bool = (raw: unknown, fallback: boolean): boolean =>
      typeof raw === 'boolean' ? raw : fallback
    const next: CodeCardConfig = {
      card: bool(this.settings?.[CODEBLOCK_CARD_KEY], CODEBLOCK_CARD_DEFAULT),
      lineNumbers: bool(this.settings?.[CODEBLOCK_LINE_NUMBERS_KEY], CODEBLOCK_LINE_NUMBERS_DEFAULT),
      copyButton: bool(this.settings?.[CODEBLOCK_COPY_BUTTON_KEY], CODEBLOCK_COPY_BUTTON_DEFAULT),
      highlight: bool(this.settings?.[CODEBLOCK_HIGHLIGHT_KEY], CODEBLOCK_HIGHLIGHT_DEFAULT),
    }
    if (
      next.card === this.codeCardConfig.card &&
      next.lineNumbers === this.codeCardConfig.lineNumbers &&
      next.copyButton === this.codeCardConfig.copyButton &&
      next.highlight === this.codeCardConfig.highlight
    ) {
      return
    }
    this.codeCardConfig = next
    this.view?.dispatch({
      effects: this.codeCardCompartment.reconfigure(this.codeCardExtension()),
    })
  }

  private applySymbolAutocompleteSetting(): void {
    const raw = this.settings?.[SYMBOL_AUTOCOMPLETE_KEY]
    const on = typeof raw === 'boolean' ? raw : SYMBOL_AUTOCOMPLETE_DEFAULT
    if (on === this.symbolAutocompleteOn) {
      return
    }
    this.symbolAutocompleteOn = on
    this.view?.dispatch({
      effects: this.symbolAutocloseCompartment.reconfigure(on ? symbolAutocomplete : []),
    })
  }

  private applySymbolSelectionWrapSetting(): void {
    const raw = this.settings?.[SYMBOL_SELECTION_WRAP_KEY]
    const on = typeof raw === 'boolean' ? raw : SYMBOL_SELECTION_WRAP_DEFAULT
    if (on === this.symbolSelectionWrapOn) {
      return
    }
    this.symbolSelectionWrapOn = on
    this.view?.dispatch({
      effects: this.symbolSelectionWrapCompartment.reconfigure(on ? symbolSelectionWrap : []),
    })
  }

  private applyMulticursorSetting(): void {
    const raw = this.settings?.[MULTI_CURSOR_KEY]
    const on = typeof raw === 'boolean' ? raw : MULTI_CURSOR_DEFAULT
    if (on === this.multicursorOn) {
      return
    }
    this.multicursorOn = on
    this.view?.dispatch({
      effects: this.multicursorCompartment.reconfigure(on ? multicursorExtensions : []),
    })
  }

  private applyHtmlFadedSourceSetting(): void {
    const raw = this.settings?.[HTML_FADED_SOURCE_KEY]
    const on = typeof raw === 'boolean' ? raw : HTML_FADED_SOURCE_DEFAULT
    if (on === this.htmlFadedSourceOn) {
      return
    }
    this.htmlFadedSourceOn = on
    this.view?.dispatch({
      effects: this.htmlFadedSourceCompartment.reconfigure(liveHtmlFadedSource(on)),
    })
  }

  private applyTabEscapeSetting(): void {
    const raw = this.settings?.[SYMBOL_TAB_ESCAPE_KEY]
    const on = typeof raw === 'boolean' ? raw : SYMBOL_TAB_ESCAPE_DEFAULT
    if (on === this.tabEscapeOn) {
      return
    }
    this.tabEscapeOn = on
    this.view?.dispatch({
      effects: this.tabEscapeCompartment.reconfigure(on ? fenceEscape : []),
    })
  }

  /** 链接前置图标总开关热重配（link.icons；关闭时不发射图标 widget）。 */
  private applyLinkIconSetting(): void {
    const iconsRaw = this.settings?.[LINK_ICONS_KEY]
    const next: LiveLinkIconConfig = {
      icons: typeof iconsRaw === 'boolean' ? iconsRaw : LINK_ICONS_DEFAULT,
    }
    if (next.icons === this.linkIconConfig.icons) {
      return
    }
    this.linkIconConfig = next
    this.view?.dispatch({
      effects: this.linkIconSettingsCompartment.reconfigure(liveLinkIconConfigExtension(next)),
    })
  }

  // ---- 宿主消息入口（根路由到实例；全局接收仍归根单份）----

  /** 全文同步（init / doc.resync）：组合中缓冲，否则立即重置。
   *  doc.resync 对暂停面板兼作恢复信号：重置文本并解除暂停（#4）。
   *  组合中的恢复（含暂停解除）延后到 flush。装载完成经
   *  deps.onFullSyncApplied 通知根做阅读刷新/锚点恢复/骨架撤除；
   *  restoreAnchor 的具体恢复动作归根（模式状态机与阅读视图在根）。 */
  handleFullSync(
    version: number,
    text: string,
    opts: { restoreAnchor?: boolean; source?: 'resync' | 'init' | 'ack-fail' } = {},
  ): void {
    if (!this.composing) this.typingSegment = undefined
    if (opts.source === 'resync' && this.deferredLocal && !this.suspended) {
      // 主动全文与尚未发送的本地输入无法自动合并；保留本地快照供恢复。
      this.enterSuspended()
      return
    }
    if (this.composing || this.blankComposition || this.hasBufferedSync()) {
      if (!this.pendingFull || version >= this.pendingFull.version) {
        // 只保留最早的本地基准：更新的全文也不能抹掉等待期间才上屏的输入。
        const localDoc = this.pendingFull?.localDoc ?? this.view?.state.doc
        this.pendingFull = { version, text, source: opts.source ?? 'init', localDoc }
      }
      this.pendingExternal = this.pendingExternal.filter((group) => group.version > version)
      return
    }
    this.baseVersion = version
    // 全文重置即权威基线（C-4）：早于该版本的迟到增量一律丢弃
    this.lastDocChangedVersion = Math.max(this.lastDocChangedVersion, version)
    this.replaceDoc(text)
    this.exitSuspended()
    this.deps.onFullSyncApplied?.({ restoreAnchor: opts.restoreAnchor === true })
    // #148：全文落地即权威基线（本地未落地编辑已被权威文本取代）——
    // 撤销意图此刻发出，撤销的是宿主栈上最后已完成的操作
    this.releasePendingHistory()
    // P2-05：全文落地可能清空输入挂起态（resync 恢复等），通知 settle
    this.notifyInputSettle()
  }

  /** edit.ack 只结算在途事务；孤儿 ACK 既不能推进基线，也不能覆盖正文。 */
  handleEditAck(message: Extract<HostToWebview, { kind: 'edit.ack' }>): void {
    if (this.suspended || !this.inFlight.has(message.seq)) return
    // T06（#355）SDK 凭据按 ACK 的失败原因结算，再处理其他输入的暂停。
    if (!message.ok) {
      const originsOfSeq = this.originsOfSeq(message.seq)
      if (originsOfSeq !== undefined) {
        const reason: 'history-boundary' | 'error' | 'conflict' =
          message.originRejection === 'history-boundary' ? 'history-boundary' :
          message.reason === 'error' ? 'error' : 'conflict'
        for (const o of originsOfSeq) {
          this.settleAddonOrigin(o.opId, { ok: false, reason })
        }
      }
    }
    if (message.ok) {
      this.inFlight.delete(message.seq)
      const txn = this.sentTxns.find((t) => t.seq === message.seq)
      // T06（#355）SDK 凭据结算：version 与 ack 同源（宿主确认后的凭据）
      for (const o of txn?.origins ?? []) {
        this.settleAddonOrigin(o.opId, { ok: true, credential: { opId: o.opId, version: message.version } })
      }
      // #314 粘贴元数据回读：剥离已确认队列**之前**找本事务（confirmSentTxn
      //  会 splice 掉），根据此标记 pasteFeedback 落定（时机对齐 main 版
      //  ok 分支开头；无元数据的事务零回调）
      if (txn && (txn.paste || txn.plainPasteFeedback)) {
        this.deps.onPasteTxnAcked?.({
          paste: txn.paste ?? null,
          plainPasteFeedback: txn.plainPasteFeedback ?? null,
        })
      }
      // ACK 的结算照常；若外部增量还没回放，只延后把这笔纳入坐标链。
      // 否则旧增量会逆穿它尚未见到的确认，或者新增量会用到尚未推进的坐标。
      if (txn) {
        const preceding = this.pendingExternal.at(-1)
        if (preceding) preceding.ackSeqsAfter.push(message.seq)
        else this.confirmSentTxn(message.seq)
      }
      // 未确认集的清空延后到缓冲 flush（组合输入映射仍需它）；
      // 全部确认且无缓冲挂起时本地与权威一致
      if (this.inFlight.size === 0 && !this.hasBufferedSync() && !this.deferredLocal) {
        this.unconfirmed = null
        this.ackedChain = null
        this.sentTxns = []
      }
      if (this.hasBufferedSync()) {
        this.pendingVersionAck = Math.max(this.pendingVersionAck ?? 0, message.version)
      } else if (this.inFlight.size === 0) {
        // 全部确认：基线推进到最新确认版本（C-2：部分确认时保持
        // unconfirmed 定义域版本，出站坐标经逆穿统一参考系）
        this.baseVersion = Math.max(this.baseVersion, message.version)
      }
      if (this.inFlight.size === 0 && !this.hasBufferedSync()) {
        this.sendDeferredLocal()
      }
      // #148：在途编辑全部确认且暂缓集已出站（sendDeferredLocal 发出的
      // 新请求会留在 inFlight，下方释放自会判定继续等待）——此刻撤销
      // 意图可安全发出
      this.releasePendingHistory()
      // P2-05：ack 收敛可能清空在途输入（触发挂起意图重新检查 dirty）
      this.notifyInputSettle()
      return
    }
    // T06（#355）业务拒绝（joinPrevious 无可确认前项）：面板不进冲突暂停
    // ——业务声明错误 ≠ 同步冲突。无其他叠加输入时以权威全文重置（回滚
    // 被拒事务的本地效果）；有叠加输入（其他在途/暂缓/组合）时保留输入
    // 走暂停（用户输入优先）
    if (message.originRejection === 'history-boundary') {
      this.inFlight.delete(message.seq)
      this.sentTxns = this.sentTxns.filter((t) => t.seq !== message.seq)
      const hasOther =
        this.inFlight.size > 0 || this.deferredLocal !== null || this.composing ||
        this.blankComposition !== null || this.hasBufferedSync()
      if (!hasOther) {
        this.unconfirmed = null
        this.ackedChain = null
        this.sentTxns = []
        if (typeof message.text === 'string') {
          this.handleFullSync(message.version, message.text, { source: 'ack-fail' })
        }
        this.notifyInputSettle()
        return
      }
      this.enterSuspended()
      return
    }
    // ok:false（conflict/error）：保留仍在途的输入并暂停，恢复走 doc.resync。
    this.enterSuspended()
  }

  /** doc.changed（外部增量）：版本单调、组合缓冲、在途映射与冲突暂停 */
  handleDocChanged(message: Extract<HostToWebview, { kind: 'doc.changed' }>): void {
    if (message.version <= this.lastDocChangedVersion ||
        (this.pendingFull && message.version <= this.pendingFull.version)) {
      // 版本单调防线（C-4）：同版本重复/迟到广播（宿主兜底确认竞态等）
      // 直接丢弃。组合中尚未落地的全文也已包含该版本及之前的增量。
      return
    }
    if (message.changes.length === 0) {
      // 无内容变更（#44：宿主侧已过滤空 dirty 事件，此处为第二道防线）。
      // 直接丢弃且不占用版本号：若空事件与真实增量同版本，后者仍须应用；
      // 也不得让暂缓态把它当成外部修改而升级为暂停。
      return
    }
    this.lastDocChangedVersion = message.version
    // 组合中的外部变更会缓冲到上屏后；不能把候选和定稿拆成两笔。
    if (!this.composing) this.typingSegment = undefined
    // #314：外部增量过版本防线即作废未落定的 rich 粘贴反馈（对齐 main
    // 版在暂停判定前的时机；暂停/暂缓分支同样先作废再退出）
    this.deps.onExternalDocArrived?.()
    if (this.suspended && this.pendingFull?.source !== 'resync') {
      // 宿主发出恢复全文后已经解除暂停，本地若仍在等组合结束，
      // 后续增量须排在全文之后回放。普通暂停（含 init）仍忽略增量。
      return
    }
    const buffer = this.composing || this.blankComposition !== null || this.hasBufferedSync()
    if (this.deferredLocal && !buffer && !this.deferredFromComposition) {
      // 非组合的触碰式暂缓沿用 #4：暂停并保留本地快照，不冒险写旧坐标。
      this.enterSuspended()
      return
    }
    if (buffer) {
      // 组合中不打断输入；缓冲挂起期间到达的增量一并对齐到 flush。
      // 保留宿主版本坐标：回放时每组先推进确认链，再解释下一组。
      // #314 分步撤销的 reason/paste 随组缓冲（flush 收敛时随末组回调根）
      this.pendingExternal.push({
        version: message.version,
        changes: message.changes,
        ackSeqsAfter: [],
        ...(message.reason !== undefined ? { reason: message.reason } : {}),
        ...(message.paste !== undefined ? { paste: message.paste } : {}),
      })
      if (!this.composing) this.scheduleFlush()
    } else if (this.unconfirmed || this.ackedChain) {
      // 定稿已结束但尚未写回时，也逐条应用外部增量。每条推进确认链坐标，
      // 不能把连续宿主版本的增量都逆穿同一份旧确认链（C-2）。
      const mapped = this.applyExternalGroup(message.changes)
      if (!mapped) {
        this.enterSuspended()
        return
      }
      this.dispatchExternal(mapped)
      this.baseVersion = message.version
      this.deps.onExternalDocSettled?.({ reason: message.reason, paste: message.paste })
    } else {
      this.baseVersion = message.version
      // 只有落定的历史回流才主动跳转。组合与在途输入仍只走外部映射，
      // 不把正在输入的光标拉走。粘贴同会话的精确选区优先于改动区间。
      const revealHistory = message.revealHistory === true && this.deps.isLiveActive() && !this.hasUnlandedLocalEdits()
      const restoresPasteSelection = message.paste?.sessionId === this.sessionId && this.deps.onExternalDocSettled !== undefined
      this.dispatchExternal(message.changes, revealHistory && !restoresPasteSelection)
      this.deps.onExternalDocSettled?.({ reason: message.reason, paste: message.paste, revealHistory: revealHistory ? true : undefined })
    }
    this.flushGitGutterUpdate()
    if (this.view && !this.hasPendingLocalInput()) rendererSources?.settled(this.view)
  }

  /** session.suspended（宿主通知：面板处于暂停状态，典型为 webview
   *  重载后的状态恢复） */
  handleSessionSuspended(): void {
    this.enterSuspended()
  }

  /** #161 图片粘贴落盘结果：reqId 在途校验（陈旧/未知回包丢弃）；
   *  成功在光标处单事务插入宿主计算好的 markdown（守卫对齐格式操作
   *  ——live、非暂停、可编辑；单笔 dispatch = 一笔 edit.request =
   *  撤销一步还原）；失败不插入文本（宿主已弹 i18n 通知） */
  handleImagePasteResult(message: Extract<HostToWebview, { kind: 'image.paste.result' }>): void {
    const target = this.imagePastePending.get(message.reqId)
    if (!target) return
    this.imagePastePending.delete(message.reqId)
    this.deps.onHibernateInputChanged?.() // idle 在微任务复核；下方插入产生的编辑同样须 ACK。
    if (!message.ok) {
      return
    }
    const view = this.view
    if (!view) return
    if (
      !imagePasteTargetCurrent(target, view, { sessionId: this.sessionId, docUri: this.docUri }) ||
      !imagePasteCanInsertAt({
        live: this.deps.isLiveActive(),
        suspended: this.suspended,
        editable: !view.state.readOnly && view.state.facet(EditorView.editable),
      })
    ) {
      this.deps.notifyToast?.(t('toast.imagePasteSaved', { markdown: message.markdown }), 'warning')
      return
    }
    const range = target.selection.main
    view.dispatch({
      changes: { from: range.from, to: range.to, insert: message.markdown },
      selection: { anchor: range.from + message.markdown.length },
      scrollIntoView: true,
    })
  }

  // ---- 冲突暂停 ----

  /**
   * 进入冲突暂停：保留本地文本，上报快照（有未确认输入时），根横幅经
   * hook 联动，停止一切写回与外部同步；恢复唯一途径是 doc.resync。
   */
  private enterSuspended(): void {
    if (this.suspended) {
      return
    }
    const hasUnconfirmed =
      this.unconfirmed !== null || this.inFlight.size > 0 || this.deferredLocal !== null || this.composing
    this.suspended = true
    this.deps.onHibernateInputChanged?.()
    // T06（#355）在途 SDK 凭据以 suspended 终结（暂停后 ack 结果不再改变
    // 本地状态；宿主的拒绝 ack 到达时幂等不重复结算）
    this.settleAllAddonPending('suspended')
    this.closeSuggestions()
    this.deps.onSuspendedChange?.(true)
    if (hasUnconfirmed) {
      this.reportConflictSnapshot()
    }
    // 暂停后这些状态不再参与同步；恢复时由 doc.resync 全量对齐。
    // pendingFull 保留：暂停前的全文重置（恢复内容）在 flush 时仍应用
    this.unconfirmed = null
    this.ackedChain = null
    this.sentTxns = []
    this.deferredLocal = null
    this.deferredSegments = []
    this.undoCursorBoundary = false
    this.deferredFromComposition = false
    this.inFlight.clear()
    this.pendingExternal = []
    // #148：持有的撤销/重做意图随之丢弃——暂停面板的撤销忽略（B-4），
    // 恢复后不补发（补发会撤到用户无法预期的操作）
    this.pendingHistoryOps = []
  }

  /** 解除暂停（doc.resync / init 全文装载后调用）：状态全量对齐 */
  private exitSuspended(): void {
    if (!this.suspended && !this.inFlight.size && this.unconfirmed === null) {
      return
    }
    this.suspended = false
    this.inFlight.clear()
    this.unconfirmed = null
    this.ackedChain = null
    this.sentTxns = []
    this.deferredLocal = null
    this.deferredSegments = []
    this.undoCursorBoundary = false
    this.deferredFromComposition = false
    this.pendingExternal = []
    this.pendingFull = undefined
    this.pendingVersionAck = undefined
    this.deps.onSuspendedChange?.(false)
    this.deps.onHibernateInputChanged?.()
  }

  private hasBufferedSync(): boolean {
    return this.pendingExternal.length > 0 || this.pendingFull !== undefined
  }

  /**
   * 暂停/暂缓态每笔输入立即刷新宿主快照。两种状态的输入不在宿主 pending
   * 内，延后发送会在快速关闭或断连时留下无法取回的窗口。正常输入仍走
   * 增量 edit.request，不发送全文。
   *
   * #49 唯一例外：组合期间的暂缓输入不逐笔上报（见 recordLocalChangeSet
   * 暂缓分支注释）。暂停态（enterSuspended 进入时与暂停中的每笔输入）不受
   * 该例外影响，仍立即快照——暂停非高频路径，且组合中进入暂停时本地文本
   * 已脱离正常出站链路（inFlight/deferredLocal 均被清空），快照是此时唯一
   * 的取回通道，不放宽。
   */
  private reportConflictSnapshot(): void {
    if (!this.sessionId || (!this.suspended && !this.deferredLocal)) {
      return
    }
    this.conflictRevision += 1
    this.deps.persistState()
    this.deps.send({
      kind: 'conflict.report',
      sessionId: this.sessionId,
      docUri: this.docUri,
      version: this.baseVersion,
      revision: this.conflictRevision,
      text: this.view?.state.doc.toString() ?? '',
    })
  }

  // ---- 外部增量应用 ----

  /** 把 SerChange 组转为 clamp 到当前文档长度的 CM change spec */
  private clampedSpec(changes: readonly SerChange[]) {
    const len = this.view?.state.doc.length ?? 0
    return changes.map((c) => ({
      from: Math.min(c.offset, len),
      to: Math.min(c.offset + c.length, len),
      insert: c.text,
    }))
  }

  /**
   * 外部增量以单事务应用（externalSync 注解，不回发）；
   * 区间 clamp 到当前文档长度（宿主与本地状态的毫秒级竞态防御，
   * 避免超范围坐标抛错）。应用后经 hook 通知根（阅读视图刷新）。
   */
  private dispatchExternal(changes: readonly SerChange[], revealHistory = false): void {
    const view = this.view
    if (!view) {
      return
    }
    this.dispatchExternalChanges(view, changes, revealHistory)
    this.deps.onExternalTextApplied?.()
  }

  /** CM6 把非空选区映射穿过覆盖整段的宿主替换时，可能产生 from > to
   *  的 SelectionRange（两端分别映到替换后区间的右、左边界）。视觉上仍
   *  高亮，但下一次输入会用反向 change range。须在同一笔外部事务内
   *  指定规范化选区，避免先渲染无效 range 后被 DOM 观察器折叠。 */
  private dispatchExternalChanges(view: EditorView, changes: readonly SerChange[], revealHistory = false): void {
    const specs = this.clampedSpec(changes)
    // #296 审查轮二：钳制命中判定在 dispatch 前做（旧 selection 对旧区间
    // [from,to]，坐标系自洽）——dispatch 后的 head 已映射到新文档，与旧
    // 区间比较会在「净删除 + 区间外右侧近处光标」时误钳（映射后数值恰落
    // 旧区间，但字符身份仍是区间外内容——远处前缀显形光标被拽走）、
    // 「净插入 + 区间右端点光标」时漏钳
    const hitMask = view.state.selection.ranges.map((range) =>
      range.empty && specs.some((c) => range.head >= c.from && range.head <= c.to))
    const cs = ChangeSet.of(specs, view.state.doc.length)
    let historyHead: number | undefined
    if (revealHistory) {
      const main = view.state.selection.main
      let nearest = Infinity
      // 用变更前坐标找最近的一段，以变更后的结束位置落点。纯删除的
      // 结束位置就是原删除点。仅当非空选区的活动端已经在改动处时保留映射，
      // 不能因选区覆盖改动而把远处的活动端留在原位。
      cs.iterChangedRanges((from, to, _fromB, toB) => {
        const distance = Math.max(from - main.head, main.head - to, 0)
        if (distance < nearest) {
          nearest = distance
          historyHead = distance === 0 && !main.empty ? undefined : toB
        }
      })
    }
    const mapped = view.state.selection.map(cs)
    // 评审 004（PR #599）：整段替换把区间**内部**的原文字标/选区端点
    // 坍缩到区间边界（CM6 映射语义）。旧文本是新文本的子串（#597 键入
    // 路径符号包裹/补全的净变更保序保留原文：ord→【ord】）时按子串锚定
    // 补偿——原文内字符位置逐字保留（另一实例 wo|rd 平移到【o|rd】而非
    // 坍到段首）；非子串（真替换，无字符身份可锚）维持 CM6 映射行为。
    // R4 续修（v2）：selection.map 会把同区间多光标**归并去重**且丢主
    // 选区身份——锚定改基于原始 ranges 逐个处理（无锚端用单 range 的
    // old.map(cs)，不经归并集）；位移累计按位置序（specs 到达序不保证
    // 升序，降序数组直接累计会漏左侧位移）；端点在替换段边界上归
    // CM6 端点映射（段首身份在插入前缀下两义，不锚）
    const sortedSpecs = [...specs].sort((a, b) => a.from - b.from)
    const anchorPos = (pos: number): number | null => {
      let shift = 0
      for (const c of sortedSpecs) {
        if (c.from !== c.to && pos > c.from && pos < c.to) {
          const oldText = view.state.doc.sliceString(c.from, c.to)
          const subAt = c.insert.indexOf(oldText)
          return subAt < 0 ? null : c.from + subAt + (pos - c.from) + shift
        }
        if (c.to <= pos) {
          shift += c.insert.length - (c.to - c.from)
        }
      }
      return null
    }
    const originRanges = view.state.selection.ranges
    const anchoredRanges = originRanges.map((old) => {
      const anchor = anchorPos(old.anchor)
      const head = anchorPos(old.head)
      if (anchor === null && head === null) {
        return null
      }
      const solo = old.map(cs)
      return EditorSelection.range(anchor ?? solo.anchor, head ?? solo.head)
    })
    const anchored = anchoredRanges.some((range) => range !== null)
    const mergedAway = mapped.ranges.length !== originRanges.length
    const selection = anchored || mergedAway || mapped.ranges.some((range) => range.from > range.to)
      ? EditorSelection.create(anchoredRanges.map((range, i) => {
        const resolved = range ?? originRanges[i]!.map(cs)
        return resolved.from > resolved.to
          ? EditorSelection.range(resolved.to, resolved.from)
          : resolved
      }), view.state.selection.mainIndex)
      : undefined
    view.dispatch({
      changes: specs,
      selection,
      annotations: externalSync.of(true),
    })
    // #296 六轮 + 审查轮：undo/外部整行替换会把格内容里的光标归到区间左端
    // （前缀或隐藏管道端点），触发前缀显形、网格破裂。用变更后 state 的
    // 网格信息钳回最近格内容；只处理 dispatch 前命中（端点在被替换文本上）
    // 的折叠光标——区间内光标才会被映射重定位，区间外（用户主动放置的
    // 远处光标，如前缀显形编辑态）不动（审查轮 F4）；逐 range 钳制、其余
    // range 保留（单 anchor spec 会整体替换选区、坍缩多光标——审查轮 F2）。
    // selection-only 补事务与上一笔同步连发，浏览器只渲染最终态。
    const sel = view.state.selection
    let ranges: ReturnType<typeof EditorSelection.cursor>[] | null = null
    for (let i = 0; i < sel.ranges.length; i++) {
      if (!hitMask[i]) {
        continue
      }
      const clamped = clampExternalCursor(view.state, sel.ranges[i]!.head)
      if (clamped === null || clamped === sel.ranges[i]!.head) {
        continue
      }
      if (!ranges) {
        ranges = sel.ranges.slice()
      }
      ranges[i] = EditorSelection.cursor(clamped)
    }
    if (ranges) {
      view.dispatch({ selection: EditorSelection.create(ranges, sel.mainIndex) })
    }
    // T04（#415）外部同步光标钳制：增量映射把光标带进折叠隐藏区（运行期
    // 进入隐藏区的漏网路径——正常进入已被落点展开接住）时钳到辖域标题行
    // 行尾；与上笔表格钳制同为 selection-only 补事务，连发只渲染最终态。
    const foldClamped = clampSelectionOutOfFolds(view)
    if (foldClamped) {
      view.dispatch({ selection: foldClamped })
    }
    // #655（T04）外部同步光标钳制的 callout 面：增量映射把光标带进收起
    // callout 的正文区时钳到标题行行尾（与标题折叠同款 selection-only
    // 补事务；正常进入已被落点展开链接住）
    const calloutClamped = clampSelectionOutOfCalloutFolds(view)
    if (calloutClamped) {
      view.dispatch({ selection: calloutClamped })
    }
    if (revealHistory) this.revealHistoryChange(view, historyHead)
  }

  /** 历史回流不改变折叠。标题和 Callout 可嵌套，每次钳制都向上移到标题行。 */
  private historyScrollAnchor(view: EditorView, head: number): number {
    for (;;) {
      const target = EditorSelection.single(head)
      const visible = clampSelectionOutOfFolds(view, target) ?? clampSelectionOutOfCalloutFolds(view, target)
      if (!visible) return head
      head = visible.main.head
    }
  }

  private revealHistoryChange(view: EditorView, historyHead: number | undefined): void {
    const head = historyHead ?? view.state.selection.main.head
    // 分隔行等隐藏结构复用表格端点规则，向前一可编辑格收缩。
    const cell = snapGridSelectionHead(view.state, head, true) ?? clampExternalCursor(view.state, head) ?? head
    const target = this.historyScrollAnchor(view, cell)
    const { ranges, mainIndex } = view.state.selection
    view.dispatch({
      selection: historyHead === undefined ? undefined : EditorSelection.create(ranges.map((range, i) =>
        i === mainIndex ? EditorSelection.cursor(target) : range,
      ), mainIndex),
      effects: EditorView.scrollIntoView(target),
      annotations: externalSync.of(true),
    })
  }

  /** 粘贴按记录恢复精确选区，滚动目标可以是选区所在折叠的可见标题。 */
  restorePasteHistorySelection(saved: PasteSelection, reveal: boolean): void {
    const view = this.view
    if (!view) return
    const clamp = (pos: number) => Math.min(view.state.doc.length, pos)
    const selection = EditorSelection.create(
      saved.ranges.map(r => EditorSelection.range(clamp(r.anchor), clamp(r.head))),
      saved.mainIndex,
    )
    view.dispatch({
      selection,
      effects: reveal ? EditorView.scrollIntoView(this.historyScrollAnchor(view, selection.main.head)) : undefined,
      annotations: externalSync.of(true),
    })
  }

  /**
   * 外部增量组（坐标 = 权威当前系）应用的统一入口：
   * 1. 有已确认事务时先逆穿已确认链，平移回 unconfirmed 定义域（baseVersion
   *    系）——外部坐标已含已确认编辑，直接穿未确认集会多平移已确认部分（C-2）
   * 2. 再穿未确认集映射到本地系；两阶段任一二义（真重叠）返回 null（冲突暂停）
   * 3. 应用成功后，未确认集与已确认链都以 base 系增量 rebase（定义域推进，
   *    CM6 mapDesc 精确保持段语义），baseVersion 由调用方推进
   */
  private applyExternalGroup(changes: readonly SerChange[]): SerChange[] | null {
    const baseChanges: readonly UnmappedChange[] | null = this.ackedChain
      ? unmapSerGroupThroughAcked(changes, this.ackedChain)
      : changes
    if (!baseChanges) return null
    if (!this.unconfirmed) {
      // 已确认链非空时未确认集必非空（同源清空）；异常态自愈
      this.ackedChain = null
      this.sentTxns = []
      return [...baseChanges]
    }
    const mapped = mapSerGroupThroughCm(baseChanges, this.unconfirmed)
    if (!mapped) {
      return null
    }
    const externalInBase = ChangeSet.of(
      [...baseChanges]
        .sort((a, b) => a.offset - b.offset)
        .map((c) => ({ from: c.offset, to: c.offset + c.length, insert: c.text })),
      this.unconfirmed.length,
    ).desc
    const insertsAfterAck = baseChanges.some((c) => c.length === 0 && c.fromAssoc === 1)
    let localFirst = false
    if (insertsAfterAck || this.deferredLocal) {
      const externalInView = ChangeSet.of(mapped.map((c) => ({
        from: c.offset, to: c.offset + c.length, insert: c.text,
      })), this.unconfirmed.newLength).desc
      const visible = externalInView.toJSON()
      const agreesWithView = (desc: typeof externalInView) => {
        const sections = desc.toJSON()
        return sections.length === visible.length && sections.every((n, i) => n === visible[i])
      }
      if (insertsAfterAck && !agreesWithView(externalInBase.mapDesc(this.unconfirmed, true))) {
        // 正文中外部字符排在已确认插入之后，推进坐标链也要保留这个次序。
        // 若同一批的端点不能用同一顺序表达，暂停而不是留下错位的坐标链。
        if (!agreesWithView(externalInBase.mapDesc(this.unconfirmed, false))) return null
        localFirst = true
      }
      if (this.deferredLocal) {
        // 逆穿未发队列得到队首坐标；已确认写入的同点关联不能套给未发输入。
        const externalAtHead = externalInView.mapDesc(this.deferredLocal.invertedDesc)
        if (!agreesWithView(externalAtHead.mapDesc(this.deferredLocal, true))) return null
        let externalAtSegment = externalAtHead
        this.deferredSegments = this.deferredSegments.map((segment) => {
          const changes = segment.changes.map(externalAtSegment)
          externalAtSegment = externalAtSegment.mapDesc(segment.changes, true)
          return { ...segment, changes }
        })
        this.deferredLocal = this.deferredLocal.map(externalAtHead)
      }
    }
    // 待确认事务与 unconfirmed/ackedChain 共用定义域；外部增量推进定义域时
    // 也要同步平移其坐标，否则稍后 ack 会把旧位置复合进 ackedChain。
    this.sentTxns = this.sentTxns.map((txn) => {
      const cs = ChangeSet.of(
        txn.changes.map((c) => ({ from: c.offset, to: c.offset + c.length, insert: c.text })),
        this.unconfirmed!.length,
      ).map(externalInBase, localFirst)
      const rebased: SerChange[] = []
      cs.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
        rebased.push({
          offset: fromA,
          length: toA - fromA,
          text: inserted.sliceString(0, inserted.length),
        })
      })
      // #314：rebase 只重算坐标，粘贴元数据原样随事务保留
      return { ...txn, changes: rebased }
    })
    this.unconfirmed = this.unconfirmed.map(externalInBase, localFirst)
    if (this.ackedChain) {
      this.ackedChain = this.ackedChain.map(externalInBase, localFirst)
    }
    return mapped
  }

  /** ack ok(seq)：把该事务从待确认队列剥离并复合进已确认链（C-2）。
   *  事务坐标为 base 系投影，与已确认链同定义域，经 mapDesc rebase 后
   *  compose（该事务发出晚于已确认事务，mapDesc before=false） */
  private confirmSentTxn(seq: number): void {
    const idx = this.sentTxns.findIndex((t) => t.seq === seq)
    if (idx < 0) {
      return // 未知 seq（暂停清理后的迟到 ack）：忽略
    }
    const [txn] = this.sentTxns.splice(idx, 1)
    if (!txn) {
      return
    }
    const baseLen = this.ackedChain ? this.ackedChain.length : this.unconfirmed?.length
    if (baseLen === undefined) {
      return
    }
    const cs = ChangeSet.of(
      [...txn.changes]
        .sort((a, b) => a.offset - b.offset)
        .map((c) => ({ from: c.offset, to: c.offset + c.length, insert: c.text })),
      baseLen,
    )
    this.ackedChain = this.ackedChain
      ? (this.ackedChain.compose(cs.mapDesc(this.ackedChain, false) as ChangeSet))
      : cs
  }

  // ---- 本地编辑意图（出站链）----

  /** #314 粘贴元数据通道：包裹 fn 的同步执行期间，实例内 dispatch 触发
   *  的出站与暂缓段都附上这份元数据（edit.request 的 paste 字段 +
   *  sentTxns/deferredSegments 的回读源）。根的 applyRichPaste /
   *  applyPlainPasteWithImageFeedback 经此包裹粘贴事务（替代 main 版
   *  根级瞬时标记直接读出站管线的机制；嵌套包裹内层胜出、退出恢复） */
  withPasteMeta<T>(meta: { paste?: PasteStage; plainPasteFeedback?: string }, fn: () => T): T {
    const prev = this.currentPasteMeta
    this.currentPasteMeta = meta
    try {
      return fn()
    } finally {
      this.currentPasteMeta = prev
    }
  }

  /** 普通事务与空白格组合净变更共用同一出站/未确认坐标链。
   *  T06（#355）origins：SDK applyEdits 事务（addonEditOriginTag）的来源
   *  列表随事务传入；暂缓窗口内 joinPrevious 并入同组队尾段（合并笔），
   *  正常路径逐笔出站（各自成条目、同组连续撤回）。
   *  符号原始键入（#597）、晚到的起始符及格内定稿都暂缓，让内置加工合并进同一写回。 */
  private recordLocalChangeSet(
    changeSet: ChangeSet, changes: SerChange[],
    { typed, origins, defer }: {
      typed: boolean
      origins?: EditOriginMeta[]
      defer?: 'typed-symbol' | 'compose-commit'
    },
  ): void {
    if (changes.length === 0 || !this.sessionId) {
      if (origins !== undefined) {
        // 无净文本变更的 SDK 请求不进文本管线（纯选区语义，不造文本
        // 历史）：逐 opId 以当前基线版本签发凭据；本地派发时 selection-only
        // 事务本就不触发本方法，此为防御分支
        for (const o of origins) {
          this.settleAddonOrigin(o.opId, { ok: true, credential: { opId: o.opId, version: this.baseVersion } })
        }
      }
      this.unconfirmed = this.unconfirmed ? this.unconfirmed.compose(changeSet) : changeSet
      return
    }
    // #314：粘贴事务（withPasteMeta 包裹的 dispatch）强制开新撤销段——
    // 每个粘贴阶段独立一笔 edit.request = 一条宿主 undo 记录
    const paste = this.currentPasteMeta?.paste
    const plainPasteFeedback = this.currentPasteMeta?.plainPasteFeedback
    // #153 撤销段边界判定（先于本笔累积，比较用上一笔时间戳）：光标边界
    // 标记来自用户主动移光标（或组合开始时刻的停顿回看）；时间停顿仅在
    // 非组合态回看——组合进行中不切段（原子性），组合间停顿已在
    // compositionstart 的 markPauseBoundary 判定过
    const composingInput = this.composing || defer === 'compose-commit'
    const segmentBoundary = !!paste || !!plainPasteFeedback || this.undoCursorBoundary ||
      (!composingInput && this.lastLocalInputAt !== null &&
        Date.now() - this.lastLocalInputAt >= UNDO_SEGMENT_PAUSE_MS)
    const typing = (typed || this.composing || defer) && !origins && !paste && !plainPasteFeedback
    if (!typing) {
      this.typingSegment = undefined
    } else if (segmentBoundary || this.typingSegment === undefined) {
      this.typingSegment = this.nextTypingSegment++
    }
    const typingSegment = this.typingSegment
    this.undoCursorBoundary = false
    this.lastLocalInputAt = Date.now()
    // 全文待落地时，compositionend 后才到的定稿也不能按旧坐标直接出站。
    if (defer || this.composing || this.pendingFull || this.deferredLocal || (
      this.unconfirmed && touchesUnconfirmedChange(changes, chainSections(this.unconfirmed))
    )) {
      // T06（#355）同组未提交合并（技术方案 §6 表格第一行）：joinPrevious
      // 事务在暂缓窗口并入队尾同组段（组首 atomic 段未被外来写入打断的
      // 本地镜像 = 段仍在暂缓集且带组首来源），合成一笔出站 = 一条宿主
      // 历史项；组首 atomic 事务开新段
      // 并入前提：队尾段带组首来源且与本次提交者同组件——跨组件
      // joinPrevious 不并入（共享层「合并笔全部同组件」是传输形态约束：
      // 组件无权把他人来源打包进自己的一笔），走下方逐笔出站。宿主闸门
      // 不按组件拒绝：按 Q29「非原子修饰与同一目标文档的上次原子操作
      // 一起撤回」不限同组件，跨组件单笔归组是规格语义（协调器
      // classifyAddonEntry 归入栈顶组，见 addonHistoryCoordinator 正向
      // 钉住用例）
      const lastSegment = this.deferredSegments.length > 0 ? this.deferredSegments[this.deferredSegments.length - 1] : undefined
      const lastOrigin = lastSegment?.origins?.[0]
      const mergedChanges =
        origins !== undefined && origins.length === 1 && origins[0]!.undo === 'joinPrevious' &&
        lastSegment !== undefined && lastOrigin?.undo === 'atomic' && lastOrigin.addonId === origins[0]!.addonId
          ? lastSegment.changes.compose(changeSet) : undefined
      // 抵消时逐笔落地，保留两笔来源与回执，仍由宿主归入同一组。
      const mergeIntoPreviousSegment = mergedChanges !== undefined && !mergedChanges.empty
      // SDK 修饰与用户输入是不同撤回单位，双向都不合并；joinPrevious
      // 仅并入同组队尾 SDK 段（上方合并判定）。
      const startsNewSegment = segmentBoundary || origins !== undefined || lastSegment?.origins !== undefined ||
        lastSegment?.typingSegment !== typingSegment
      if (!lastSegment || (startsNewSegment && !mergeIntoPreviousSegment)) {
        // 段号在输入时确定，不能在 ACK 到达时从实例上取最新段号。
        this.deferredSegments.push({ changes: changeSet, typingSegment, paste, plainPasteFeedback, origins })
      } else {
        const last = this.deferredSegments.length - 1
        const segment = this.deferredSegments[last]!
        if (mergeIntoPreviousSegment && segment.origins !== undefined) {
          // 并入：来源列表拼接（首项仍为组首 atomic）；变更复合
          this.deferredSegments[last] = {
            ...segment,
            changes: mergedChanges,
            origins: [...segment.origins, ...origins!],
          }
        } else {
          this.deferredSegments[last] = { ...segment, changes: segment.changes.compose(changeSet) }
        }
      }
      // 独立的晚到定稿与组合候选同样允许映射非重叠外部增量；如果已经有
      // #4 的非组合暂缓队列，不能仅凭这次定稿就改变整队的冲突口径。
      if (this.composing || (composingInput && !this.deferredLocal)) this.deferredFromComposition = true
      this.deferredLocal = this.deferredLocal
        ? this.deferredLocal.compose(changeSet)
        : changeSet
      this.unconfirmed = this.unconfirmed ? this.unconfirmed.compose(changeSet) : changeSet
      // 组合期间不逐笔上报全文快照（#49）：组合中的候选事务一律暂缓
      //（#123 起含首笔——首笔立即出站会让组合结束点的符号补全成为第二
      // 笔，破坏「一次补全一笔事务」），逐笔 conflict.report 意味着大文档
      // 下每个候选都全文序列化 + postMessage。组合结束 flush 后
      // deferredLocal 经 sendDeferredLocal 以单笔 edit.request 出站、文本
      // 进入宿主权威文档，取回语义由 VSCode 文本管线兜底；丢失窗口仅限
      // 组合进行中（候选未上屏）快速关闭/断连，与 VSCode 原生编辑器同类
      // 行为一致。组合外（composing === false）的暂缓输入保持逐笔快照，
      // 取回兜底不放宽。
      if (!this.composing) {
        this.reportConflictSnapshot()
      }
      // P2-05：暂缓集增长 = 输入挂起态（组合/触碰暂缓）——置位 settle 检测
      this.notifyInputSettle()
      if (defer) {
        // #597：强制暂缓自带 flush 定时兜底——孤立按键（无在途请求、无
        // 既有暂缓集）没有 ack 收敛点触发 sendDeferredLocal；setTimeout(0)
        // 宏任务晚于链驱动/内置兜底全部微任务，段在出站前已完整
        this.scheduleFlush()
      }
      return
    }
    const baseChanges = this.toBaseChanges(changes)
    this.unconfirmed = this.unconfirmed ? this.unconfirmed.compose(changeSet) : changeSet
    this.seq += 1
    this.deps.persistState()
    this.inFlight.add(this.seq)
    const originField = origins === undefined ? {} :
      origins.length === 1 ? { origin: origins[0] } : { origin: origins }
    this.sentTxns.push({ seq: this.seq, changes: baseChanges, ...(paste ? { paste } : {}), ...(plainPasteFeedback ? { plainPasteFeedback } : {}), ...(origins ? { origins } : {}) })
    this.notifyInputSettle()
    this.deps.send({
      kind: 'edit.request', sessionId: this.sessionId, docUri: this.docUri,
      seq: this.seq, baseVersion: this.baseVersion, changes: baseChanges,
      ...(typingSegment !== undefined ? { typingSegment } : {}),
      ...(paste ? { paste } : {}),
      ...originField,
    })
  }

  private reportBlankCompositionSnapshot(pending: boolean): void {
    if (!this.sessionId) return
    this.conflictRevision += 1
    this.deps.persistState()
    this.deps.send({
      kind: 'conflict.report', sessionId: this.sessionId, docUri: this.docUri,
      version: this.baseVersion, revision: this.conflictRevision,
      text: this.view?.state.doc.toString() ?? '', compositionPending: pending,
    })
  }

  /** 候选期间只跨桥传变更片段；宿主以组合开始时的全文快照为基线增量应用。 */
  private reportBlankCompositionChanges(changeSet: ChangeSet): void {
    if (!this.sessionId) return
    const changes: SerChange[] = []
    changeSet.iterChanges((from, to, _fromB, _toB, inserted) => {
      changes.push({ offset: from, length: to - from, text: inserted.sliceString(0, inserted.length) })
    })
    if (changes.length === 0) return
    this.conflictRevision += 1
    this.deps.persistState()
    this.deps.send({
      kind: 'composition.changed', sessionId: this.sessionId, docUri: this.docUri,
      revision: this.conflictRevision, changes,
    })
  }

  /** 已发请求全部确认后，以确认后的权威版本发送待发本地净变更。
   *  #153 撤销分段：暂缓集按撤销段切分出站——队首段即本笔 edit.request
   *  （一条宿主 undo 记录），余段留守暂缓集；队首段 ack 收敛后本方法再次
   *  被调用，依次出站下一笔。分段只改撤销粒度：传输合并语义不变（段内
   *  仍单笔传输），暂缓/冲突/缓冲守卫全部沿用。 */
  private sendDeferredLocal(): void {
    // 队首段净抵消时余段继续出站：连续多段恒净抵消以循环处理（原递归
    // 深度 = 段数，行为等价；每轮迭代重新评估出站守卫）
    // 上一笔的迟到 ACK 也会走这里；本轮候选必须留到 compositionend。
    while (this.deferredSegments.length > 0 && !this.suspended && !this.composing && !this.blankComposition &&
        this.inFlight.size === 0 && !this.hasBufferedSync()) {
      const segment = this.deferredSegments[0]!
      const head = segment.changes
      const rest = this.deferredSegments.slice(1)
      const restComposed = rest.length > 0
        ? rest.map((seg) => seg.changes).reduce((acc, seg) => acc.compose(seg))
        : null
      const changes: SerChange[] = []
      head.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
        changes.push({
          offset: fromA,
          length: toA - fromA,
          text: inserted.sliceString(0, inserted.length),
        })
      })
      this.deferredSegments = rest
      this.deferredLocal = restComposed
      if (!restComposed) {
        this.deferredFromComposition = false
      }
      // 进入出站流程即清已确认链（先于净抵消判定，对齐分段改造前语义）：
      // 净抵消段跳过出站时同样清空——否则段耗尽路径遗留 ackedChain，
      // hasUnlandedLocalEdits 恒真且无收敛点释放，Ctrl+Z 被无限期暂缓
      this.ackedChain = null
      this.sentTxns = []
      if (changes.length === 0) {
        // 队首段净变更完全抵消（段内输入自相抵消）：跳过出站，余段继续
        this.unconfirmed = restComposed
        continue
      }
      // 未确认集重挂到「全部已确认 + 暂缓集」复合：发送段计入在途、余段
      // 留守，整体仍等于原复合（队首段 ∘ 余段）；末段出站时退化为旧语义
      // （unconfirmed = 该段本身）
      this.unconfirmed = restComposed ? head.compose(restComposed) : head
      this.seq += 1
      this.deps.persistState()
      this.inFlight.add(this.seq)
      this.sentTxns.push({ seq: this.seq, changes, ...(segment.paste ? { paste: segment.paste } : {}), ...(segment.plainPasteFeedback ? { plainPasteFeedback: segment.plainPasteFeedback } : {}), ...(segment.origins ? { origins: segment.origins } : {}) })
      const originField = segment.origins === undefined ? {} :
        segment.origins.length === 1 ? { origin: segment.origins[0] } : { origin: segment.origins }
      this.deps.send({
        kind: 'edit.request',
        sessionId: this.sessionId,
        docUri: this.docUri,
        seq: this.seq,
        baseVersion: this.baseVersion,
        changes,
        ...(segment.typingSegment !== undefined ? { typingSegment: segment.typingSegment } : {}),
        ...(segment.paste ? { paste: segment.paste } : {}),
        ...originField,
      })
      return
    }
  }

  /** #153 撤销分段：组合开始时刻回看与上一笔本地输入的停顿——停顿达阈值
   *  即置位段边界（本组合的净输入落到新段）。组合间分段只能在此判定：
   *  组合进行中的候选事务不回看停顿（原子性），组合结束后再输入则由
   *  recordLocalChangeSet 的常规判定覆盖 */
  private markPauseBoundary(): void {
    if (this.lastLocalInputAt !== null &&
        Date.now() - this.lastLocalInputAt >= UNDO_SEGMENT_PAUSE_MS) {
      this.undoCursorBoundary = true
    }
  }

  /** #153 撤销分段：用户主动移光标（点击 / 导航键）开新段。组合进行中
   *  不置位——真实浏览器里点击通常直接取消组合（触发 compositionend），
   *  新一轮组合开始时由 markPauseBoundary 重新判定。
   *  #314 起公开：根的粘贴分步落段（applyRichPaste 每阶段前置边界，
   *  对齐 main 版根级同名方法的调用面——边界标记随实例，经实例 API
   *  显式置位） */
  markUndoSegmentBoundary(): void {
    if (!this.composing) {
      this.undoCursorBoundary = true
    }
  }

  /**
   * 出站请求坐标转换：本地系 → baseVersion 系（C-2）。宿主重定位把请求
   * 坐标解释为 baseVersion 系，有未确认编辑时本地系与其不一致（多笔在途
   * 的连续输入会被静默错位），必须先逆穿未确认集。未确认集为空时本地系
   * 即 base 系，原样返回。
   */
  private toBaseChanges(changes: SerChange[]): SerChange[] {
    const u = this.unconfirmed
    if (!u || changes.length === 0) {
      return changes
    }
    const sections = chainSections(u)
    return changes.map((c) => {
      const from = localPosToBase(c.offset, sections)
      const to = localPosToBase(c.offset + c.length, sections)
      return { offset: from, length: to - from, text: c.text }
    })
  }

  private beginBlankComposition(): void {
    if (this.blankComposition || !this.deps.isLiveActive() || !this.view) return
    const state = this.view.state
    const selection = state.selection.main
    const active = this.view.dom.ownerDocument.activeElement
    const independent = Boolean(this.view.dom.contains(active) && active?.classList.contains(TABLE_CELL_INPUT_CLASS))
    const plan = independent ? planIndependentBlankRowInput : blankRowInputPlan
    if (!(independent && !selection.empty) && (!selection.empty || (!plan(state, selection.from, selection.to, 'x') &&
        !state.field(tableRegionField, false)))) return
    this.blankComposition = { startState: state, changes: null, independent,
      region: state.field(tableRegionField, false) ?? undefined }
    this.compositionCommittedText = null
    this.reportBlankCompositionSnapshot(true)
  }

  private cancelBlankComposition(view: EditorView): false {
    this.blankComposition = null
    view.dispatch({ selection: view.state.selection, annotations: tableCompositionSettled.of(true) })
    // 本轮取消不等于之前的暂停输入已写回；宿主可能只靠快照保护它。
    this.reportBlankCompositionSnapshot(this.suspended)
    return false
  }

  /** 表格组合取净输入，规范化空白行或替换格区；取消格内替换没有净变更。 */
  private finishBlankComposition(): boolean {
    const pending = this.blankComposition
    const view = this.view
    if (!pending || !view) return false
    let net = pending.changes
    if (!net && !pending.region) return this.cancelBlankComposition(view)
    net ??= ChangeSet.empty(pending.startState.doc.length)
    const initial: SerChange[] = []
    net.iterChanges((from, to, _fromB, _toB, inserted) => {
      initial.push({ offset: from, length: to - from, text: inserted.sliceString(0, inserted.length) })
    })
    let normalized = false
    if (pending.region) {
      const start = pending.startState
      const field = start.field(liveDecorationsField, false)
      const rows = field && tableRowsAt(start, pending.region.tableFrom, field.tree)
      const typed = this.compositionCommittedText
      const plan = rows && typed
        ? planTableRegionReplace(start.doc.toString(), rows, pending.region, typed, tableCellBodyOf(start)) : null
      // 先还原锚点格预览；关闭确认只看到原文和已规划的矩形，不可能写回半笔候选。
      if (!net.empty) {
        view.dispatch({ changes: net.invert(start.doc), selection: start.selection, filter: false,
          annotations: [externalSync.of(true), restoreTableCellBodies.of(start.field(tableCellInputRange)),
            tableCompositionSettled.of(true)] })
      }
      if (!plan) {
        this.compositionCommittedText = null
        return this.cancelBlankComposition(view)
      }
      const wanted = start.changes(plan.changes)
      pending.changes = null
      view.dispatch({ changes: wanted, selection: { anchor: plan.selection },
        annotations: [tableCompositionSettled.of(true), tableCellBodyAfterEdit.of(plan.body)] })
      normalized = view.state.doc.eq(wanted.apply(start.doc))
      if (!normalized) {
        this.compositionCommittedText = null
        return this.cancelBlankComposition(view)
      }
      net = wanted
    }
    if (!pending.region && initial.length === 1 && initial[0]!.length === 0 && initial[0]!.text) {
      const edit = initial[0]!
      const planInput = pending.independent ? planIndependentBlankRowInput : blankRowInputPlan
      const plan = planInput(pending.startState, edit.offset, edit.offset, edit.text)
      if (plan) {
        const line = view.state.doc.lineAt(plan.from)
        view.dispatch({
          changes: { from: line.from, to: line.to, insert: plan.insert },
          selection: { anchor: plan.selection },
        })
        net = pending.changes
        normalized = true
      }
    }
    this.compositionCommittedText = null
    const changes: SerChange[] = []
    net!.iterChanges((from, to, _fromB, _toB, inserted) => {
      changes.push({ offset: from, length: to - from, text: inserted.sliceString(0, inserted.length) })
    })
    // 组合取消可能先插后删；ChangeSet 仍可包含文本相同的替换。
    const effective = changes.some((change) =>
      pending.startState.doc.sliceString(change.offset, change.offset + change.length) !== change.text)
    if (!effective) return this.cancelBlankComposition(view)
    this.blankComposition = null
    if (!normalized) {
      view.dispatch({ selection: view.state.selection, annotations: tableCompositionSettled.of(true) })
    }
    // 并发全文没有可证明的局部重定位，留给暂停态取回，不能覆盖候选。
    if (this.pendingFull) {
      this.reportBlankCompositionSnapshot(true)
      return true
    }
    if (this.suspended) {
      this.reportConflictSnapshot()
      this.reportBlankCompositionSnapshot(true)
      return true
    }
    // 单格在 compositionend 当场结清候选，但出站仍等行为链与符号兜底，
    // 让后续组件事务有独立的来源和撤销段，不被当作本轮候选吸收。
    this.recordLocalChangeSet(net!, changes, {
      typed: true,
      defer: pending.independent && !pending.region ? 'compose-commit' : undefined,
    })
    this.reportBlankCompositionSnapshot(false)
    return true
  }

  /**
   * 应用缓冲的外部同步。compositionend 后宏任务晚于 CM6 最终上屏微任务；
   * 空白网格组合先提交净本地变更，再将外部变更穿过它做重定位。
   */
  private flushBufferedExternal(): void {
    this.flushTimer = undefined
    if (this.composing || !this.view) {
      // 新一轮组合进行中：缓冲保持，待下一轮 compositionend 重新调度
      return
    }
    const blankInput = this.finishBlankComposition()
    // 普通候选可能在收到全文之后才上屏；暂停态不维护 deferredLocal，
    // 因此以实际文本判断，候选插入又撤回时仍可安全采用全文。
    const localDoc = this.pendingFull?.localDoc
    if (this.pendingFull && (blankInput || (localDoc && !localDoc.eq(this.view.state.doc)))) {
      this.pendingFull = undefined
      this.pendingExternal = []
      this.pendingVersionAck = undefined
      this.enterSuspended()
      // 普通输入由 enterSuspended 上报，已暂停时则每笔都已上报。
      if (blankInput) this.reportConflictSnapshot()
      return
    }
    const ackVersion = this.pendingVersionAck
    this.pendingVersionAck = undefined
    const full = this.pendingFull
    if (full) {
      const { version, text } = full
      this.pendingFull = undefined
      this.unconfirmed = null
      this.ackedChain = null
      this.sentTxns = []
      this.deferredLocal = null
      this.deferredSegments = []
      this.undoCursorBoundary = false
      this.deferredFromComposition = false
      this.replaceDoc(text)
      this.baseVersion = Math.max(version, ackVersion ?? version)
      this.lastDocChangedVersion = Math.max(this.lastDocChangedVersion, version)
    }
    const groups = this.pendingExternal
    this.pendingExternal = []
    if (this.suspended) {
      // 暂停前缓冲的 init 只装载全文；只有 resync 兼作恢复信号（B-1）。
      // 先取出增量再解除暂停（exitSuspended 会清空队列），共用下方回放
      // 和末组粘贴历史恢复，避免每一组都单独刷新阅读视图。
      if (full?.source !== 'resync') return
      this.exitSuspended()
    }
    let lastVersion = this.baseVersion
    for (const group of groups) {
      if (this.deferredLocal && !this.deferredFromComposition) {
        // 非组合的触碰式暂缓与外部并存：保留输入并暂停（#4 既有保守
        // 口径，suspendResume/compositionBuffer 钉住）。组合暂缓净输入
        // （#123 起含首笔）不在此列——它与 unconfirmed 同步复合、定义域
        // 一致，经下方 base 系映射应用，真重叠由 mapped 判定兜底
        this.enterSuspended()
        return
      }
      // 以前一组和两组之间的 ACK 推进确认链，再解释本组的宿主坐标。
      const mapped = this.applyExternalGroup(group.changes)
      if (!mapped) {
        // 外部区间与本地未确认编辑真重叠：无法安全映射。保留本地输入、
        // 暂停写回并上报冲突（#4；不再 sync.request 全文覆盖丢组合输入）
        this.enterSuspended()
        return
      }
      this.dispatchExternalChanges(this.view, mapped)
      for (const seq of group.ackSeqsAfter) this.confirmSentTxn(seq)
      lastVersion = group.version
    }
    if (this.inFlight.size === 0) {
      // 缓冲应用完且无在途请求：本地与权威一致
      this.unconfirmed = null
      this.ackedChain = null
      this.sentTxns = []
    }
    this.deps.onExternalTextApplied?.()
    this.baseVersion = Math.max(lastVersion, ackVersion ?? lastVersion)
    this.sendDeferredLocal()
    // #314 分步撤销：缓冲收敛时对末组回放 doc.changed 的 reason/paste
    // （对齐 main 版 flush 末尾的 finishPasteHistory 时机——根做撤销
    // 选区恢复与反馈释放）
    if (groups.length) {
      const last = groups[groups.length - 1]!
      this.deps.onExternalDocSettled?.({ reason: last.reason, paste: last.paste })
    }
    // #148：缓冲收敛且暂缓集已出站（或本就无暂缓输入）——撤销意图可
    // 安全发出（若 sendDeferredLocal 刚发出新请求，释放判定继续等待其 ack）
    this.releasePendingHistory()
    // P2-05：组合 flush 完成可能清空输入挂起态（触发挂起意图重新检查）
    this.notifyInputSettle()
  }

  private scheduleFlush(): void {
    // deferredLocal 计入（#123）：组合期间一律暂缓的本地净输入在
    // compositionend 后也由 flush 定时出站（原先仅靠 edit.ack 到达兜底）
    if (this.flushTimer === undefined && (this.deferredLocal || this.hasBufferedSync() || this.blankComposition)) {
      this.flushTimer = setTimeout(() => this.flushBufferedExternal(), 0)
    }
  }

  /** 撤销/重做转发：宿主持有唯一权威栈，本地不装 history 扩展。
   *  #148 竞态守卫：本地还有未落地宿主的编辑时（在途未确认请求、IME/触碰
   *  暂缓集、未确认坐标链任一非空）不立即发出——宿主队列按到达序串行，
   *  此刻 undo/redo 撤到的是更早的操作，迟到的本地编辑再经重定位静默应用。
   *  意图按下序暂存，待全部落地后由 releasePendingHistory 发出；暂停面板
   *  不持有（B-4 口径不变：照发由宿主忽略）。 */
  requestHistory(op: 'undo' | 'redo'): boolean {
    if (this.isHibernateWriteBlocked()) return true // 消费按键，不交给宿主撤销。
    if (!this.sessionId) {
      return false // 未初始化：让事件继续传播（defaultKeymap 的本地 no-op undo）
    }
    // #314：撤销意图进入即作废未落定的 rich 反馈（对齐 main 版时机——
    // 撤销回流会重写粘贴历史，不再提示「已保留格式」）
    this.deps.onHistoryIntent?.()
    if (!this.composing) this.typingSegment = undefined
    if (!this.suspended && this.hasUnlandedLocalEdits()) {
      this.pendingHistoryOps.push(op)
      // 主动推进出站（暂缓集/缓冲有 flush 定时兜底，这里确保已调度）
      this.scheduleFlush()
      return true
    }
    this.deps.send({ kind: 'history.request', op })
    return true
  }

  /** #148：本地是否存在尚未落地宿主的编辑。在途未确认请求（inFlight/
   *  sentTxns）、IME/触碰暂缓集（deferredLocal）、未确认坐标链（unconfirmed/
   *  ackedChain）、组合中未定稿输入或待 flush 的缓冲任一非空即真。 */
  private hasUnlandedLocalEdits(): boolean {
    return this.inFlight.size > 0 ||
      this.sentTxns.length > 0 ||
      this.deferredLocal !== null ||
      this.unconfirmed !== null ||
      this.ackedChain !== null ||
      this.composing ||
      this.blankComposition !== null ||
      this.hasBufferedSync()
  }

  /** #314 粘贴反馈守卫的只读投影（根 releasePasteFeedback /
   *  finishPasteHistory 的「本地全部落定」判定随目标实例） */
  hasUnlandedLocalEditsNow(): boolean {
    return this.hasUnlandedLocalEdits()
  }

  /** F3（双链联想无 ID 块接受）：本地是否有**尚未出站**的编辑——组合中
   *  （composition 文本不出站）、空白组合暂缓、暂缓未发集任一在场。已
   *  出站在途的请求不在此列：宿主 whenEditsSettled 会等其应用后再装载
   *  文本，权威文本与本地一致、宿主系坐标可直接使用 */
  hasUnsentLocalEditsNow(): boolean {
    return this.composing || this.blankComposition !== null || this.deferredLocal !== null
  }

  /** F3（双链联想无 ID 块接受）：主动推进暂缓编辑出站——联想确认前
   *  核对到未出站编辑时由建议会话触发（宿主系坐标须待权威文本收敛） */
  requestFlushNow(): void {
    this.scheduleFlush()
  }

  private releasePendingHistory(): void {
    if (this.pendingHistoryOps.length === 0) {
      return
    }
    if (this.suspended || this.hasUnlandedLocalEdits()) {
      return
    }
    const ops = this.pendingHistoryOps
    this.pendingHistoryOps = []
    for (const op of ops) {
      this.deps.send({ kind: 'history.request', op })
    }
  }

  private replaceDoc(text: string): void {
    const view = this.view
    if (!view) {
      return
    }
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: text },
      annotations: externalSync.of(true),
    })
    // 选区归一（按需翻转）：被替换区间整体吞没的选区，CM6 自动映射把
    // anchor/head 贴到新文本两缘，产出 from > to 的反向 Range 滞留到下
    // 一个纯选区事务——增量重扫按 from/to 建区间会拿到倒置行区间。
    // 仅在确实反向时补一笔翻转事务：常态（映射正向）零额外事务，init
    // 事务不带显式 selection——dispatch 显式 selection 会改变事务形态
    // （selectionSet），实测扰动浮窗 Live 的定位滚动（embedLiveCloseout
    // S6 前置自检 5/6 挂）。
    const sel = view.state.selection
    if (sel.ranges.some((r) => r.from > r.to)) {
      view.dispatch({
        selection: EditorSelection.create(
          sel.ranges.map((r) => (r.from > r.to ? EditorSelection.range(r.to, r.from) : r)),
          sel.mainIndex,
        ),
        annotations: externalSync.of(true),
      })
    }
  }

  // ---- 扩展装配 ----

  /** #81/#84 复制出站（Live effect 转发；阅读侧直连由根自带） */
  private postCodeCopy(text: string): void {
    if (this.sessionId) {
      this.deps.send({
        kind: 'codeblock.copy',
        sessionId: this.sessionId,
        docUri: this.docUri,
        text,
      })
    }
  }

  /** 卡片扩展装配（#79–#82/#190 实例侧）：facet + 折叠状态 + 装饰
   *  StateField + 复制请求转发监听 + 整卡悬停显现追踪（#190：头部与
   *  卡片行无公共 DOM 祖先，reveal 类经 JS 指针追踪挂载）。初次装配与
   *  设置热重配共用，保证监听器在默认配置下同样在场。根特性的浮层
   *  锚点/查找选区/选词会话监听不在此组（由根经 extraExtensions 注入，
   *  不随卡片设置热重配重建） */
  private codeCardExtension() {
    return [
      codeCardConfigFacet.of(this.codeCardConfig),
      codeCardFoldField,
      liveCodeCard,
      codeCardHoverReveal(),
      // #81 复制请求转发：零写回事务携带 effect → codeblock.copy 出站
      EditorView.updateListener.of((update) => {
        for (const tr of update.transactions) {
          for (const eff of tr.effects) {
            if (eff.is(codeCardCopyRequest)) {
              this.postCodeCopy(eff.value)
            }
          }
        }
      }),
    ]
  }

  /** 实例扩展装配：与主正文原 extensions() 同序迁移（P2-02 等价搬运；
   *  顺序语义见 symbol-input.md「装配顺序陷阱」——keymap 正序拼接、
   *  filter 逆序应用，fenceEscape 必须在 tableEditing 之前）。 */
  private extensions(extraExtensions: Extension[]) {
    const giveSelectionToUser = () => {
      this.committedPunctuationCaret = null
      if (this.composeNetChanges) this.composeNetChanges.selectionTaken = true
    }
    const captureSelectionGesture = (event: Event) => {
      if (!this.committedPunctuationCaret && !this.composeNetChanges) return
      const { target } = event
      // HTML 等部件可让 CM6 忽略鼠标事件。按实际所属实例交还选区，不能等 CM6 的冒泡处理器。
      if (this.view && target instanceof Element && liveViewAtDom(target) === this.view) giveSelectionToUser()
    }
    // 格内左右键、Home/End 等由独立 textarea 原生处理，不会冒泡到正文。
    const captureCellNavigation = (event: KeyboardEvent) => {
      const target = event.target
      if (!event.isComposing && target instanceof Element && target.parentElement === this.view?.dom &&
          target.classList.contains(TABLE_CELL_INPUT_CLASS)) {
        if (UNDO_SEGMENT_NAV_KEYS.has(event.key) || event.key === 'Tab') this.markUndoSegmentBoundary()
      }
    }
    const captureCompositionStart = () => {
      if (this.isHibernateWriteBlocked()) return
      // #153：组合开始时刻（捕获阶段、置组合态之前）回看与上一笔本地
      // 输入的停顿——组合间分段的唯一判定点。必须在 composing 置 true 前
      // 判定（ViewPlugin 捕获阶段先于 domEventHandlers 冒泡运行）；组合
      // 进行中的候选更新不再回看，否则组合中长停顿后继续选候选会把一次
      // 组合拆成两段（违反原子性）
      this.markPauseBoundary()
      // CM6 的内建 observer 在冒泡阶段会先删除跨行选区；必须在捕获
      // 阶段标记组合，首笔删除才能进入 deferredLocal 与定稿重建合并。
      // #593 净变更材料同款时序：起点文档必须在删除发生前抓取，跨行
      // 选区的首笔删除才能进累积（replaced 保留组合开始时刻的原始文本，
      // R1 审查实证）
      this.committedPunctuationCaret = null
      this.composing = true
      if (this.view) {
        const state = this.view.state
        const { doc, selection } = state
        this.composeNetChanges = {
          startDoc: doc,
          net: ChangeSet.empty(doc.length),
          startCaret: selection.ranges.length === 1 && selection.main.empty ? selection.main.head : null,
          lastEditState: state,
          ending: false,
          selectionTaken: false,
        }
      }
      this.beginBlankComposition()
      // P2-05：组合开始 = 输入挂起态——置位 settle 检测
      this.notifyInputSettle()
    }
    const captureCompositionEnd = () => {
      if (this.composeNetChanges) this.composeNetChanges.ending = true
    }
    // 等行为链及配对兜底先运行（ADR-0020）。原始输入与内置补闭合只观察一次；
    // 非内置的新事务会撤销待处理项，组件写回和外部同步都不能冒充输入。
    let pendingSuggestion: object | null = null
    const afterInput = (view: EditorView, cause: 'input' | 'commit') => {
      if (!this.addonSuggestions) return
      const ticket = pendingSuggestion = {}
      queueMicrotask(() => {
        if (pendingSuggestion !== ticket || this.view !== view) return
        pendingSuggestion = null
        this.addonSuggestions?.update(view, cause)
      })
    }
    return [
      // 事务过滤器逆序运行；最高优先级在装饰/编辑扩展改写后拒绝整笔变更。
      Prec.highest(EditorState.transactionFilter.of((tr) =>
        tr.docChanged && this.isHibernateWriteBlocked() ? [] : tr)),
      EditorView.lineWrapping,
      // #426 实例身份 field（view → instanceId 反查基座）：注册进 addonViews
      // 时经 setAddonBehaviorIdentity 写入值（main / embed:<hostId>）——
      // SDK experimental.viewIdentity.instanceIdOf 据此反查
      addonInstanceIdField,
      // 宿主明暗主题声明：初始按装配时刻 deps.initialDark，切换时热重配
      // （applyDarkTheme）。baseTheme 内建变体接管 caret 等颜色——不硬编码
      this.darkCompartment.of(EditorView.darkTheme.of(this.hostDarkApplied === true)),
      // 行号栏（#34）：源文件行号经 Compartment 装配（设置开关热重配，
      // 装配时按定义默认开）；列在流内、与正文以固定间距相隔的布局
      // 见 main.css 的 #34 段（行号列宽随位数自适应，无降级机制）
      this.lineNumbersCompartment.of(this.lineNumbersOn ? liveLineNumbers() : []),
      ...(this.deps.enableGitGutter ? [this.gitGutterCompartment.of([])] : []),
      // #296 三轮「块内表格渲染」：容器内表格网格化开关（默认开，设置
      // 快照/变更到达后热重配；liveDecorationsField 检测 facet 变化全量重建）
      this.tableRenderCompartment.of(tableContainerRenderFacet.of(this.tableBlockRenderOn)),
      // #743 源码淡显开关（块级与行内 HTML 装饰共用同一 facet；设置热重配）
      this.htmlFadedSourceCompartment.of(liveHtmlFadedSource(this.htmlFadedSourceOn)),
      // 链接前置图标开关 facet（link.icons / link.webIcons；设置热重配）
      this.linkIconSettingsCompartment.of(liveLinkIconConfigExtension(this.linkIconConfig)),
      // 标题实时预览装饰（#5 切片）：直接装饰（StateField）+ 间接装饰
      // （ViewPlugin 按 visibleRanges），见 liveDecorations.ts 头注释
      livePreviewDecorations,
      // 正文诊断播报独立于行号栏，隐藏行号也能听到问题原因。
      announceTableWarnings,
      // 右键保选区（#186 bug 1）：右键 mousedown 在选区内 preventDefault
      contextMenuSelectionGuard,
      graphicLineGuard,
      liveFootnotes,
      footnoteWarning.of(text => this.deps.notifyToast?.(text, 'warning')),
      // #10 链接/图片：视口间接装饰（链接 span、图片 widget）+ Ctrl/Cmd
      // 单击跳转意图上报（执行归宿主）；#11 双链同通道（原始 target 上报）
      createLinkInteractions({
        postActivate: (href, srcStart, srcEnd) => this.sendLinkActivate(href, srcStart, srcEnd),
        postActivateWikilink: (target, srcStart, srcEnd) => {
          if (this.sessionId) {
            this.deps.send({
              kind: 'wikilink.activate',
              sessionId: this.sessionId,
              docUri: this.docUri,
              target,
              srcStart,
              srcEnd,
            })
          }
        },
        images: this.deps.images,
        // 链接前置图标上下文：会话身份 + 实例出站通道（主正文直发；嵌入
        // 内部 Live 经目标端口信封——B 目录/宿主门控与回包路由经该身份）
        linkIconContext: () => ({
          session: () => ({ sessionId: this.sessionId, docUri: this.docUri }),
          send: (message) => this.deps.send(message),
        }),
        // #636 图片拖动手柄的 Shift 提示（复用根 toast 面；缺省静默）
        ...(this.deps.notifyToast
          ? { toast: (text, severity) => this.deps.notifyToast!(text, severity) }
          : {}),
      }),
      // #59 公式：跨行块表（StateField 增量）+ 视口装饰（光标进入显源码、
      // 离开恢复 KaTeX 排版；渲染与装饰实例均按源文缓存）
      liveMath,
      // #60 Mermaid：围栏表 + 跨行块 replace 装饰（光标进入围栏显源码、
      // 离开恢复渲染图；渲染容器与阅读侧共用 mermaidRender 管线）
      liveMermaid,
      // #412 T01 标题折叠本体：折叠键 StateField + 隐藏 replace 装饰
      // （消费点经上方 liveDecorationsField 增量树直查派生区间；effect
      // 驱动无键位——T02/T03 在其上生长，#410 API 只消费派生视图）
      headingFoldExtension,
      // #655（T04）Callout 折叠本体：手动翻转 StateField + 跨行隐藏 replace
      // + 标题行箭头 widget（区间派生消费点直查 calloutOfBlockquote 同源
      // 识别；effect 驱动，键位经 syncController 的 calloutToggleFold 汇入
      // applyCalloutToggleAt；主文/嵌入实例统一装配——视图态随实例独立）
      calloutFoldExtension,
      // #223/#247 Live 正文嵌入：嵌入表 + 双形态装饰（隐形态只替换嵌入
      // 精确区间 [from, to] 呈卡片——#247 起不再整行替换，前后文与父结构
      // 保留 / 显形态源文可见 + 行下方卡片；光标/选区触及源码区间显形，
      // 离开隐藏）。纯装饰 StateField 无键位语义；卡片内容经 embedCards
      // （EmbedCardManager）与 Reading 侧同状态库装载（接线归根，
      // P2-11 迁移实例化）
      liveEmbed,
      // #567（T02）块级原生 HTML：块表（Lezer HTMLBlock 派生）+ 片段替换
      // 装饰（未触及 = 精确区间 inline replace 渲染净化 HTML；触及 =
      // 源码显形，selectionTouchesRange 语义）。纯 <style> 块恒源码常显不占位
      // （Q6A）；净化经 htmlSanitize（与 Reading 同一规则）。主文/嵌入
      // 实例统一装配（B 的 html 块同渲染）；docScope 标记由视图装配层
      // 注入（T04 隔离基座）。#742：块级渲染内容受点击保护（点击不落选区、
      // 承载原生交互；进入源码经编辑按钮或键盘移入），其内链接的干净单击经
      // 下方激活通道上报
      liveHtml,
      // #742 受保护渲染区内的链接点击：与正文链接同一出口（link.activate——
      // 执行归宿主，内部文档与外链由宿主分流）
      liveHtmlLinkActivate((href, srcStart, srcEnd) => this.sendLinkActivate(href, srcStart, srcEnd)),
      // #568（T03）行内原生 HTML 混排：片段表（Lezer HTMLTag 树派生 +
      // shared/htmlInline 配对）+ 行内片段替换装饰（未触及 = 行内
      // inline replace 渲染净化 HTML——前后正文同行流不断行；触及 =
      // 源码显形，selectionTouchesRange 语义；查找命中同列）+ 点击拦截
      // 与块级共用工厂（选中该片段完整源码）。主文/嵌入实例统一装配
      liveInlineHtml,
      liveEntities,
      // #163 验收反馈：块 id 标记淡化（行尾 ` ^id` 与独立行 `^id` 双形态
      // mark 装饰；围栏内部不命中；docChanged 全量行扫描重建）
      liveBlockId,
      // #163 验收反馈：跳转目标高亮（行级 line 装饰，effect 驱动）
      anchorFlash,
      // #79 代码块卡片：呈现态围栏收起 + 头部横带 + 卡片行类（配置经
      // Compartment 热重配，围栏表复用上方 mermaidFencesField）
      this.codeCardCompartment.of(this.codeCardExtension()),
      // #140 frontmatter 光标引导：成型头区不暴露源码——选区进入被弹到
      // 闭合行后（filter 硬拦 + updateListener 兜底），编辑收敛到标题栏
      // 「修改」按钮的 Popover；文档变更同时驱动浮层按最新模型重建
      frontmatterEditing,
      // 联想在 document 捕获层先于组件 keymap 仲裁；CM6 只挂视图预览。
      ...(this.addonSuggestions ? [this.addonSuggestions.extension] : []),
      // #125 围栏内两步 Tab 越界：必须置于 tableEditing **之前**——CM6
      // keymap 与 transactionFilter 的顺序语义相反：keymap 把全部绑定按
      // 扩展数组顺序正序拼接后依序尝试（@codemirror/view buildKeymap/
      // runHandlers 正序遍历，靠前者先匹配、return false 落穿给后者；
      // filter 是逆序应用——#123/#124 排在 tableEditing 之后即彼故）。
      // 靠前装配使「格内有效围栏先越界、越出后 Tab 切格、正文未命中落
      // 缩进」三段优先级无需改 tableEditing/indentEditing 一行代码；
      // 未命中 return false 自然落穿。关闭时经 tabEscapeCompartment
      // 整组退出装配
      this.tabEscapeCompartment.of(this.tabEscapeOn ? fenceEscape : []),
      // 拖选期间光标静止仅滚屏时实时跟随选区（须早于 tableEditing，确保
      // capture 阶段指针坐标记录先于 tableRegionSelection 的 mousemove 截断）
      liveDragScrollSelection,
      // 表格单元格输入钩子（#12）：表格行内键入 | 转义写回 \|；
      // 编辑面即 CM6 源文本行，同步链路复用本实例的标准出站路径
      tableEditing,
      // #123 符号自动补全：置于 tableEditing 之后（扩展数组靠后者先
      // 过滤/先匹配）——符号补全先于表格的空白行规范化与格区替换看到
      // 事务（无选区单字符场景与它们互斥），Backspace 链先于表格删除
      // 命令（自动空对是更具体的编辑器状态）；设置关闭时经
      // symbolAutocloseCompartment 整组退出装配
      this.symbolAutocloseCompartment.of(this.symbolAutocompleteOn ? symbolAutocomplete : []),
      // #124 选区包裹：置于 symbolAutocomplete 之后（靠后者先过滤）——
      // 包裹只认非空选区（与补全分支互斥），改写后补全 filter 按
      // startState 选区门控自然放行；多 range 原文选区的存续依赖
      // #237 多光标组的 allowMultipleSelections（独立设置，默认开）；
      // 关闭时经 compartment 整组退出
      this.symbolSelectionWrapCompartment.of(this.symbolSelectionWrapOn ? symbolSelectionWrap : []),
      // #237 多光标：allowMultipleSelections + drawSelection（副光标/多选区
      // 可见）+ alt+click 添加选区 + defaultKeymap 内建 Ctrl+Alt+方向键接管
      // （键位所有权归操作注册表）。组内无 keymap/filter 顺序语义（facet/
      // 绘制层/吞键 keymap 与其他扩展不竞争事务），关闭时整组退出装配
      this.multicursorCompartment.of(this.multicursorOn ? multicursorExtensions : []),
      // VSCode 编辑器操作族（按行滚动/插入空行/移动当前行）的键位接管：
      // 吞掉 defaultKeymap 内建的 Mod-Enter（insertBlankLine）、
      // Alt-ArrowUp/Down（moveLineUp/Down）与 mac 的 Ctrl-ArrowUp/Down
      // （cursorPageUp/Down）——三者与注册表默认同键，键位所有权归注册表，
      // 用户清空/改绑后内建绑定不得复活。须先于 extraExtensions 末位的
      // defaultKeymap（keymap 正序尝试）；不随设置门控（注册表恒持有这些
      // 键），详见 lineCommands 模块头
      registryLineTakeover,
      // 拖放落点光标（2026-10 修复）：拖动选中文本悬停时在落点画出插入
      // 指示（CM6 dropCursor 扩展；落位本身由 @codemirror/view 核心 drop
      // 处理，此处只补可视化）。绘制层 eventObservers、无 keymap/filter
      // 顺序语义，不随多光标设置门控——单选区拖放同样需要落点指示；
      // 浏览器层断言在 dropCursorPaint 套件
      dropCursor(),
      // 主题层补 CM6 baseTheme 漏掉的 dropCursor 明暗变体：上游 dark
      // 变体只提亮 .cm-cursor（&dark #ddd），.cm-dropCursor 暗色轮保持
      // 黑线深底不可见。&dark 变体选择器只在 baseTheme 编译器支持
      // （EditorView.theme 会抛 Unsupported selector，CI unit 实证），
      // 用户 baseTheme 晚于内建主题挂载、同特异性源序在后，覆盖口径与
      // 上游 &dark .cm-cursor 提亮同构；darkCompartment 热重配驱动
      // （宿主 body.vscode-dark 经 hostThemeObserver）。颜色语义归 CM6
      // 主题层——main.css 不得落光标颜色（editorChromeCssContract
      // 「绘制光标颜色归 baseTheme」契约）。亮色维持 baseTheme 黑线；
      // 跟随宿主 caret 色板，缺省回退上游暗色取值 #ddd
      EditorView.baseTheme({
        '&dark .cm-dropCursor': {
          borderLeftColor: 'var(--vscode-editorCursor-foreground, #ddd)',
        },
      }),
      // #119 列表/引用 Enter 前缀延续与退格清层：必须排在 tableEditing
      // 之后（表格上下文优先，格内 Enter 仍为 <br>）、extraExtensions 的
      // defaultKeymap 之前（先于通用键位拦截）
      listEditing,
      // #120 Tab/Shift+Tab 通用行缩进：排在 tableEditing 之后（表格
      // 单元格导航优先，表格行不缩进）、defaultKeymap 之前
      indentEditing,
      // #314 富文本粘贴接管（paste domEventHandler）：带 text/html 且无
      // 图片文件的原生粘贴交根钩子（html→markdown 转换、弹窗决策与
      // clipboardReadTarget 在途登记在根，见 WebviewSyncController.
      // handleRichPasteHtml）；根未接管（含嵌入实例未提供钩子——组合
      // 边界）放行默认粘贴链。无 keymap/filter 顺序语义（paste 与其他
      // DOM handler 互不竞争），置于 createImagePaste 之前仅作分组
      EditorView.domEventHandlers({ paste: (event, view) => {
        if (!this.deps.isLiveActive() || this.suspended || this.isHibernateWriteBlocked() || view.compositionStarted ||
            view.state.readOnly || !view.state.facet(EditorView.editable)) return false
        const data = event.clipboardData
        if (!data || Array.from(data.items).some((item) => item.kind === 'file' && item.type.startsWith('image/'))) return false
        const html = data.getData('text/html')
        if (!html) return false
        const text = Array.from(data.types).includes('text/plain')
          ? data.getData('text/plain')
          : undefined
        if (this.deps.onRichPasteHtml?.({ view, html, text }) !== true) return false
        event.preventDefault()
        return true
      } }),
      // #161 图片粘贴拦截（paste domEventHandler）：无 keymap/filter 顺序
      // 语义（paste 与其他 DOM handler 互不竞争），置于装饰与编辑钩子之后
      // 仅作分组；命中 image/* 剪贴板项即出站宿主落盘，未命中放行默认粘贴
      createImagePaste({
        isEnabled: () => this.imagePasteEnabledNow(),
        getSession: () => (this.view && this.sessionId ? { sessionId: this.sessionId, docUri: this.docUri } : null),
        nextReqId: () => ++this.imagePasteReqId,
        beginRead: () => {
          this.pendingImageReads += 1
          this.deps.onHibernateInputChanged?.()
          return () => {
            this.pendingImageReads -= 1
            this.deps.onHibernateInputChanged?.()
          }
        },
        onTargetChanged: () => this.deps.notifyToast?.(t('toast.imagePasteChanged'), 'warning'),
        post: (message, target) => {
          this.noteImagePastePending(message.reqId, target)
          this.deps.send(message)
        },
      }),
      // 查找装饰（#14）：当前匹配（直接）+ 全部匹配（视口内间接）。
      // #236 引擎：@codemirror/search 的 SearchQuery 作匹配引擎（findSession
      // 内构造，官方面板与 searchKeymap 不装——高亮自绘）；#241 评审修复
      // 起官方 replaceNext/replaceAll 命令与 search() query 状态整体退役，
      // 替换走 computeFindReplaceMatches/planReplaceNext 自研路径（头区
      // 排除，见 runFindReplace）
      findDecorations,
      ...extraExtensions,
      Prec.highest(EditorState.transactionFilter.of((tr) => {
        const committed = this.committedPunctuationCaret
        const view = this.view
        if ((!committed && !this.composeNetChanges?.ending) || !view || tr.startState !== view.state ||
            tr.docChanged || !tr.selection || !tr.isUserEvent('select') || !isNativeSelectionReport(view, tr.selection)) return tr
        const annotations = imeNativeSelectionReport.of(true)
        // 独立非空选区可能是宿主选择命令（如全选）；它不是本轮仍在定稿的候选范围。
        if (!committed || !tr.selection.main.empty || tr.selection.ranges.length !== 1 ||
            tr.startState.doc !== committed.doc || tr.startState.selection.main.head !== committed.after) {
          return [tr, { annotations }]
        }
        // 只消费 DOM 回报；键盘、点击和显式选区命令会先接管。原生位置不参与落点判定。
        return [tr, { selection: { anchor: committed.after }, annotations, sequential: true }]
      })),
      EditorView.updateListener.of((update) => {
        // 根特性的事务旁路观测先行（快速操作条/模式锚点/查找/大纲），
        // 与原 updateListener 内「根联动在前、同步簿记在后」的次序一致
        this.deps.onViewUpdate?.(update)
        let cellPreparation: ChangeSet | null = null
        for (const tr of update.transactions) {
          if (tr.annotation(tableCellInputPreparation)) {
            cellPreparation = tr.changes
            continue
          }
          // 只让实际键入通知行为链；宿主仍收到从批次开始到终态的一笔变更。
          const localChanges = cellPreparation ? cellPreparation.compose(tr.changes) : tr.changes
          cellPreparation = null
          // T06（#355）快照修订标记：文档代次推进（本地输入与外部同步
          // 都算——页面文本任何变化都让旧快照失效）
          if (tr.docChanged) {
            this.docRevision += 1
          }
          // #495 多选区组合光标补偿：组合期净变更逐笔累积（含广播插入的
          // 副选区变更；取消组合的回退事务同样进累积——映射结果回到原位，
          // 与最终选区一致时不派发）
          if (this.multiCursorCompose && tr.docChanged) {
            this.multiCursorCompose.netChanges = this.multiCursorCompose.netChanges.compose(tr.changes)
          }
          // #593 只组合 CM6 的候选/定稿事务及组合开始时跨行选区的首笔删除。
          // compositionend 后还可能有独立的编辑；它们不是 IME 的 replaced。
          const compose = this.composeNetChanges
          const composeInput = tr.isUserEvent('input.type.compose')
          if (compose && tr.docChanged && tr.startState.doc === compose.lastEditState.doc &&
              (composeInput || (!compose.ending && tr.annotation(Transaction.userEvent) === 'input'))) {
            compose.net = compose.net.compose(tr.changes)
            compose.lastEditState = tr.state
          }
          const nativeSelection = tr.annotation(imeNativeSelectionReport) === true
          const committed = this.committedPunctuationCaret
          if (committed) {
            const { main, ranges } = tr.newSelection
            const atCommit = ranges.length === 1 && main.empty && main.head === committed.after
            if (tr.annotation(builtinEditOrigin) && tr.startState.doc === committed.doc && atCommit) {
              // 自动补闭合符仍属于本次提交，包含闭合符的文档继续等原生选区。
              committed.doc = tr.newDoc
            } else if (tr.docChanged || (tr.selection && !(nativeSelection && atCommit))) {
              // 用户或新编辑接管后，不再保留上一次的定稿落点。
              this.committedPunctuationCaret = null
            }
          }
          if (compose?.ending && tr.selection && !composeInput && !nativeSelection) {
            // 定稿后的显式导航让位；候选高亮（包括原生非空选区）不取消校正。
            compose.selectionTaken = true
          }
          // T07（#356）输入行为链驱动检测（内核情境门控在检测内先行）
          this.maybeDriveAddonBehaviors(tr, update.state)
          if (!tr.docChanged || tr.annotation(externalSync)) {
            continue
          }
          if (this.blankComposition) {
            const buffered = this.blankComposition
            buffered.changes = buffered.changes ? buffered.changes.compose(tr.changes) : tr.changes
            // #153：空白格组合候选也是本地输入——刷新停顿计时的基准
            this.lastLocalInputAt = Date.now()
            this.reportBlankCompositionChanges(tr.changes)
            continue
          }
          if (this.suspended) {
            // 暂停写回：本地文本继续保留累积，但不回传、不追踪同步状态；
            // 立即刷新宿主全文快照，快速关闭时也能取回这笔输入。
            this.reportConflictSnapshot()
            continue
          }
          const changes: SerChange[] = []
          localChanges.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
            changes.push({
              offset: fromA,
              length: toA - fromA,
              text: inserted.sliceString(0, inserted.length),
            })
          })
          // T06（#355）SDK 修饰事务：来源列表随事务透传出站
          const addonTag = tr.annotation(addonEditOriginTag)
          // #597：符号原始键入事务（filter 放行重指定）强制暂缓出站；
          // #600：blankRow 规范化重建丢 symbolRawInput 注解——pending
          // effect 在场即同一键入路径（两载体恒同现），等价触发暂缓
          // 晚到的符号定稿也要等内置补全/越过/包裹；普通定稿不另改出站时机。
          // 待应用的全文会统一暂缓输入并在 flush 检查冲突。
          const committedText = this.compositionCommittedText
          const committedAutoclose = committedText !== null ? findAutocloseEntry(committedText) : null
          const lateSymbolCommit = composeInput && !this.composing && compose?.ending === true &&
            !this.pendingFull && committedText !== null && (
            (this.symbolAutocompleteOn && committedAutoclose !== null && (
              committedAutoclose.open === committedText ||
              isBracketOrQuotePair(committedAutoclose)
            )) ||
            (this.symbolSelectionWrapOn && findSelectionWrapEntry(committedText) !== null)
          )
          // 上屏后、组合 flush 前的无事件微任务仍可能是符号配对的后半笔。
          // 只在原组合段仍待发时沿用它，不能把普通命令并到已确认的键入。
          const finishingComposition = this.deferredFromComposition && this.flushTimer !== undefined &&
            this.typingSegment !== undefined && tr.annotation(Transaction.userEvent) === undefined
          // #124 每次包裹独立撤销。只在原始选区替换之前和内置重建之后
          // 切段，不拆开一次包裹里的两笔事务。
          const cellBreak = tr.annotation(gridBreakEdit)
          if (cellBreak || (tr.annotation(symbolRawInput) && !tr.startState.selection.main.empty)) this.markUndoSegmentBoundary()
          this.recordLocalChangeSet(localChanges, changes, {
            typed: !cellBreak && (finishingComposition || tr.isUserEvent('input.type') ||
              tr.isUserEvent('delete.backward') || tr.isUserEvent('delete.forward')),
            origins: addonTag?.origins,
            defer: lateSymbolCommit ? 'compose-commit'
              : tr.annotation(symbolRawInput) === true || hasTypedAutoclosePending(tr) ? 'typed-symbol' : undefined,
          })
          if (cellBreak || (tr.annotation(builtinEditOrigin) && !tr.newSelection.main.empty)) this.markUndoSegmentBoundary()
        }
      }),
      // #597 键入路径兜底入队点（typedAutocloseScheduler/typedWrapScheduler）：
      // updateListener 按扩展数组**正序**执行（靠前者先——裸 CM6 与本装配
      // 双重实验钉住，原「靠后者先执行」假设不成立），故置于上方主簿记
      // listener 之后（数组更后 = 更晚执行）——主簿记先入队链驱动微任务
      // （M1），此二者后入队兜底微任务（M3），微任务 FIFO 保证 M1→M3
      // （ADR-0020 裁决一；symbolTypedPath 测试钉住）。常驻装配（不随
      // 设置 Compartment 退出）：filter 关闭时无 pending effect 在途，零
      // 成本；两组 filter 互斥，同一时刻至多一个 attempt 在途。
      // filter/keymap/domHandler 的装配序不受影响（仍在符号组内，符号组
      // 与 tableEditing 的相对顺序未动）。
      addonEditEpoch,
      typedAutocloseScheduler,
      typedWrapScheduler,
      // 同步命令可直接派发 input.type；事务发生时标记来源，不等 afterInput 微任务猜测。
      EditorState.transactionExtender.of(() => this.addonSuggestions?.writingSuggestion
        ? { annotations: suggestionWrite.of(true) } : null),
      EditorView.updateListener.of(update => {
        if (!this.addonSuggestions || !(update.docChanged || update.selectionSet)) return
        const { transactions, view } = update
        if (transactions.some(tr => tr.annotation(suggestionWrite))) {
          pendingSuggestion = null
          return
        }
        if (pendingSuggestion && transactions.every(tr => tr.annotation(builtinEditOrigin))) return
        pendingSuggestion = null
        if (!update.docChanged && this.addonSuggestions.moveWithinField(view)) return
        if (this.composing && !transactions.some(tr => tr.annotation(externalSync))) {
          this.addonSuggestions.composing()
          return
        }
        const user = !transactions.some(tr => tr.annotation(externalSync) || tr.annotation(addonEditOriginTag) ||
          tr.annotation(builtinEditOrigin) || tr.isUserEvent('input.type.compose'))
        if (user && update.docChanged && transactions.some(tr => tr.isUserEvent('input.type'))) {
          afterInput(view, 'input')
        } else if (user && update.docChanged && transactions.some(tr => tr.isUserEvent('delete'))) {
          this.addonSuggestions.update(view, 'delete')
        } else if (user && !update.docChanged && transactions.some(tr => tr.isUserEvent('select'))) {
          this.addonSuggestions.update(view, 'enter', undefined, update.startState.selection.main.head)
        } else {
          this.addonSuggestions.update(view, null)
        }
      }),
      // 撤销/重做转发 keymap（#402 起提升为 Prec.highest 保留键闸）：
      // 撤销/重做归宿主文本管线，是附加组件按键拦截的**保留键面**——
      // addon keymap 即使用 Prec.highest 抢占也不得越过（同为 highest 时
      // 本闸在扩展序上先于附加组件槽，先者先匹配）。#314 起
      // stopPropagation：撤销意图不得落穿到 webview 预载脚本的宿主键位
      // 转发（宿主 undo 会绕开本实例的粘贴历史回流语义）；defaultKeymap
      // 的本地 undo/redo 绑定在未装 history 扩展时返回 false，先试无害
      Prec.highest(keymap.of([
        { key: 'Mod-z', run: () => this.requestHistory('undo'), stopPropagation: true },
        { key: 'Shift-Mod-z', run: () => this.requestHistory('redo'), stopPropagation: true },
        { key: 'Mod-y', run: () => this.requestHistory('redo'), stopPropagation: true },
      ])),
      ViewPlugin.fromClass(class {
        constructor(private readonly view: EditorView) {
          view.dom.addEventListener('keydown', captureCellNavigation, true)
          view.contentDOM.addEventListener('compositionstart', captureCompositionStart, true)
          view.contentDOM.addEventListener('compositionend', captureCompositionEnd, true)
          view.contentDOM.addEventListener('mousedown', captureSelectionGesture, true)
          view.contentDOM.addEventListener('touchstart', captureSelectionGesture, true)
        }

        destroy() {
          this.view.dom.removeEventListener('keydown', captureCellNavigation, true)
          this.view.contentDOM.removeEventListener('compositionstart', captureCompositionStart, true)
          this.view.contentDOM.removeEventListener('compositionend', captureCompositionEnd, true)
          this.view.contentDOM.removeEventListener('mousedown', captureSelectionGesture, true)
          this.view.contentDOM.removeEventListener('touchstart', captureSelectionGesture, true)
        }
      }),
      // IME 组合状态跟踪：compositionend 后调度缓冲 flush
      Prec.highest(EditorView.domEventHandlers({
        compositionstart: () => {
          if (this.isHibernateWriteBlocked()) return true
          // 停顿回看在 captureCompositionStart（捕获阶段）已完成——到达
          // 冒泡 handler 时 composing 已置 true，此处只保留既有标记逻辑
          this.composing = true
          // 组合开始点的格区标记（定稿补驱动门控用，见字段注释；初始值
          // 为 null 非.undefined，用真值判定与键入路径同口径）
          this.compositionInTableRegion = Boolean(this.view?.state.field(tableRegionField, false))
          // #495 多选区组合的光标补偿材料：组合起点选区快照（净变更在
          // updateListener 逐笔累积）。仅全塌缩光标建立——CM6 广播分支
          // 只对塌缩光标复制插入（副 range 处 sliceDoc 相同才广播）；
          // 非塌缩选区走 replaceSelection 替换路径，选区语义归选区包裹
          // 重建（#107）等既有链路，补偿介入会破坏其组合后选区形态
          if (this.view && this.view.state.selection.ranges.length > 1 &&
              this.view.state.selection.ranges.every((r) => r.empty)) {
            this.multiCursorCompose = {
              startSelection: this.view.state.selection,
              netChanges: ChangeSet.empty(this.view.state.doc.length),
            }
          }
          // #593 组合期通用净变更材料在 captureCompositionStart（捕获
          // 阶段）建立——CM6 内建 observer 在冒泡阶段会先删除跨行选区，
          // 此处再初始化会把已含首笔删除的净变更重置为空；此处不重复
          //（迟入 compositionupdate 兜底同样不建，材料缺席退 null）
          this.beginBlankComposition()
        },
        compositionupdate: () => {
          if (this.isHibernateWriteBlocked()) return true
          // 未观察到 start 的迟入组合（missed start 兜底）：捕获阶段未回看
          // 停顿，这里在置组合态前补判；组合中的候选更新不再回看（原子性）。
          // #495 补偿不覆盖迟入组合：快照须在组合起点建立，迟入时组合前
          // 的事务可能已入账，此时补建会漏记净变更——该形态放弃补偿
          //（退化为此前行为，不引入新错位）
          if (!this.composing) {
            this.markPauseBoundary()
            this.committedPunctuationCaret = null
            this.composing = true
            this.compositionInTableRegion = Boolean(this.view?.state.field(tableRegionField, false))
          }
          this.beginBlankComposition()
          // P2-05：组合开始 = 输入挂起态——置位 settle 检测
          this.notifyInputSettle()
        },
        compositionend: (event, view) => {
          if (this.isHibernateWriteBlocked()) return true
          const data = event.data
          this.compositionCommittedText = data || null
          this.composing = false
          // 组合间的停顿从上屏算起，而非最后一次候选变化。
          if (this.typingSegment !== undefined) this.lastLocalInputAt = Date.now()
          // #495 多选区组合定稿的光标补偿：DOM 组合已结束，写回选区不再
          // 中断 IME（组合进行中改选区会被浏览器当作取消组合——这是补偿
          // 放在 compositionend 而非事务过滤器的缘故）
          const multiHead = this.compensateMultiCursorCompose()
          const multi = multiHead === undefined ? null : { doc: view.state.doc, head: multiHead }
          this.scheduleFlush()
          const compose = this.composeNetChanges
          const cellCommit = tableCellCompositionCommits.get(event)
          const fromTable = this.blankComposition !== null || this.compositionInTableRegion
          this.compositionInTableRegion = false
          // 独立输入框已将最终正文和选区写入 CM6 才转发 compositionend。
          // 此处关闭本轮单格缓冲，否则定稿修饰或下一轮输入可能抢在 flush
          // 定时器前到达。矩形替换、并发全文冲突仍由原来的 flush 路径处理。
          if (this.blankComposition?.independent && !this.blankComposition.region && !this.pendingFull) {
            this.finishBlankComposition()
          }
          // CM6 可能到 compositionend 后置 flush 才派发定稿事务。保留净变更
          // 到这个微任务再读取；Prec.highest 保证本任务仍先于内置补全/包裹。
          queueMicrotask(() => {
            if (this.view !== view || this.composing || this.composeNetChanges !== compose) return
            this.composeNetChanges = null
            if (data && (cellCommit ? cellCommit.state.doc === view.state.doc : !fromTable)) {
              this.finishComposeCommit(view, data, compose, multi, cellCommit)
              if (cellCommit || (compose && !compose.net.empty && !compose.selectionTaken &&
                  compose.lastEditState.doc === view.state.doc)) afterInput(view, 'commit')
            }
            if (!data) this.suggestions.close()
            // 普通正文取消组合时可能没有编辑或 flush；也要回报输入收尾。
            this.notifyInputSettle()
          })
        },
        // #153：用户主动移光标开新撤销段（点击 / 导航键选区移动）；纯输入
        // 导致的光标后移不在此列（不派发 DOM 事件信号）
        mousedown: () => {
          this.markUndoSegmentBoundary()
        },
        keydown: (event) => {
          if (UNDO_SEGMENT_NAV_KEYS.has(event.key)) {
            giveSelectionToUser()
            this.markUndoSegmentBoundary()
          }
        },
        blur: () => {
          giveSelectionToUser()
          this.markUndoSegmentBoundary()
        },
      })),
      // #351 T02 附加组件扩展槽（数组末尾，见 addonExtensionCompartment 注释）
      this.addonExtensionCompartment.of([]),
    ]
  }

  /** #351 T02：附加组件扩展槽重配（装载器 registerExtensions/释放驱动；
   *  null = 摘除全部组件扩展。文档状态跨 reconfigure 保留——输入不落格
   *  （V02 浏览器套件钉住的硬边界），未初始化实例为无操作） */
  reconfigureAddonExtensions(extensions: Extension[] | null): void {
    this.view?.dispatch({ effects: this.addonExtensionCompartment.reconfigure(extensions ?? []) })
  }
}
