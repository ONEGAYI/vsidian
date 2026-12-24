// Reading 正文嵌入卡片（工单 #222，ADR-0009「展示容器」层的嵌入侧）：
// 父文档 Reading 正文流中，独占行 `![[…]]` embed 块（readingBlocks 产物）
// 挂载时升级为引用卡片——左侧引用边条 + 顶部文件名 + 右上角打开入口，
// 内容为目标的只读 Reading 视图（独立 VirtualReadingView 实例，经悬停
// 文档访问通道 hover.request/result 装载全文/章节/块）。
//
// 分层契约（#223/#224 的衔接边界）：
// - 本模块做 **Reading 侧挂载适配与容器生命周期**；目标解析与内容服务
//   在 hoverDocAccess（宿主）与 refReadingContent（共享装配）；#224 起
//   未保存变更刷新接入：装载成功登记目标订阅（hover.watch，宿主协调器
//   防抖合并推送），hover.invalidated 到达按分态处理（changed 静默重载、
//   deleted/stale 撤内容显示分态）。接口按容器无关设计（实例身份 = 嵌入
//   行区间 + 目标原文，与容器类型无绑定）。#223 起 Live widget
//   （liveEmbed.ts 的 LiveEmbedWidget）经 mountCardInto 以同一状态库挂载
//   ——语义键同源使模式切换（Live↔Reading）共享装载缓存、fm 展开与
//   滚动状态。#224 起状态库有界（LRU 淘汰死键——父文档文本变更后漂移
//   的旧语义键；仍挂载实例不淘汰），被淘汰条目配对释放订阅。
// - 一层展开：B 内容内的 embed 块**不升级**（readingBlocks 的占位引用行
//   呈现，可点击按 B 身份打开）——不递归装载、不在嵌入内容上叠加悬停
//   浮层（contentEl 停止 mouseover/mouseout 冒泡）。
// - 虚拟化：嵌入块是父文档 VirtualReadingView 的普通块，随窗口挂载/回收
//   ——本模块在回收时释放 B 内容 DOM 与 B 资源管理器、保留 fm 展开与滚动
//   位置（状态库按语义键持有）；重挂优先用装载缓存（会话内零重发，
//   #224 接变更订阅后失效重载）。#243 起卡片内部也按外层
//   .vsidian-embed-card-scroll 的真实视口挂载有限块窗口；未入布局时
//   先由两个 spacer 撑开外壳，随后测量。父视口回收与子窗口回收独立。
// - 只读契约：任务 checkbox 禁用（共享 mountRefContentBlock）、点击不
//   写文档；卡片内点击不冒泡父容器委托（B 内链接按 B 目录解析是唯一
//   正确语义，父容器按 A 解析的委托不得命中）。
import type { HoverPreviewFailReason, HoverPreviewResult, HostToWebview, WebviewToHost } from '../shared/protocol'
import { parseWikilinkInner } from '../shared/wikilink'
import { t } from '../shared/i18n'
import { bindLocale } from './localeDom'
import type { MessageKey } from '../shared/locales/en'
import { HOVER_REFRESH_DEFAULTS } from '../shared/hoverRefresh'
import { REF_EXPANSION_LIMITS, RefExpansionBudget } from '../shared/refExpansion'
import { RELOCATION_SCAN_LIMITS } from '../shared/relocationScan'
import { RefContentInstance, isRefLoadedMarkdown, isRefLoadedPdf, refLoadedContentOfResult, type RefContentMount, type RefLoadedAny, type RefLoadedContent, type RefLoadedTextContent, type RefLoadedPdfContent, type RefMountOptions, type RefSourceContext } from './refContentInstance'
import { PdfHoverView, pdfErrorText, type PdfRenderProbe } from './pdfRender'
import type { AddonMarkdownPreviewProvider, AddonMarkdownPreviewTarget } from '../shared/addonRefViews'
import { promoteEmbedSlotsInBlock, promotedHostsOf } from './embedSlots'
import { applyObsidianDomAlias } from '../shared/obsidianAlias'
import { belongsToNativeMarkdownBlock, createReadingContainer, READING_CLASS_NAMES } from './readingView'
import type { ReadingViewStats } from './readingVirtualView'
import { refErrorText, releaseRefSourceLease } from './refReadingContent'
import { WIKILINK_CLASS_NAMES } from '../shared/wikilink'
import { LiveEditorInstance, externalSync, remapLiveEmbeds } from './liveInstance'
import { independentTableInput, tableCellBodyAfterEdit, tableCellPreparedInput, type TableCellContentRange } from './tableCellInputState'
import { tableRegionField } from './tableRegionField'
import { liveEmbedChildCards } from './liveEmbed'
import { liveDecorationsField } from './liveDecorations'
import {
  calloutFoldField,
  calloutFoldSpansCached,
  pruneCalloutOverrides,
  setCalloutFolds,
  type CalloutFoldOverride,
} from './calloutFold'
import { liveDocStyle, liveHtmlDocScope, liveHtmlResourceSource } from './liveHtml'
import { hubResourcePort } from './htmlResourceHub'
import { docScopeKeyOf } from '../shared/docStyle'
import { mountNativeEmbedStyleBoundary } from './docStyleLoader'
import { ImageResourceManager, isDirectImageSrc, nextSharedImageRequestId } from './imageResource'
import { openImagePopup } from './imagePopup'
import type { SettingsPayload } from '../shared/settings'
import { EditorView, keymap } from '@codemirror/view'
import { Annotation, EditorState, Prec, type ChangeSet, type Extension, type Text, type Transaction } from '@codemirror/state'

/** 装配时刻宿主明暗判定（与 syncController.isVscodeDarkBody 同源逻辑；
 *  不跨模块引用避免 syncController↔embedCard 循环导入——热跟随经
 *  applyDarkTheme 由根转发） */
function embedHostDark(): boolean {
  const cl = document.body.classList
  return cl.contains('vscode-dark') || cl.contains('vscode-high-contrast')
}

/** 右上角打开入口图标（验收反馈：按钮本体空壳无图标——外部跳转形态，
 *  graphicBlockChrome 同款内联 SVG 风格；stroke currentColor 随按钮
 *  --vscode-icon-foreground 着色）。#217 验收跟进：悬停浮层 header 的
 *  跳转按钮同款复用（导出共享） */
export const OPEN_ICON =
  '<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" ' +
  'stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<path d="M9 2.5h4.5V7"></path><path d="M13.5 2.5L7.5 8.5"></path>' +
  '<path d="M11.5 9v3.5a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1H6"></path></svg>'

/** P2-04 内部模式切换：铅笔（当前 Reading → 切 Live 编辑） */
export const MODE_LIVE_ICON =
  '<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" ' +
  'stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<path d="M11.8 2.6a1.6 1.6 0 0 1 2.3 2.3L5.7 13.3H3v-2.7z"></path>' +
  '<path d="M10.6 4z"></path><path d="M2.5 14.8h11"></path></svg>'

/** P2-04 内部模式切换：打开的书（当前 Live → 切回 Reading） */
export const MODE_READING_ICON =
  '<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" ' +
  'stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<path d="M8 4C7 3 5.6 2.5 3.2 2.5v9.6c2.4 0 3.8.5 4.8 1.4 1-.9 2.4-1.4 4.8-1.4V2.5C10.4 2.5 9 3 8 4z"></path>' +
  '<path d="M8 4v9.5"></path></svg>'

/** 模式按钮态反查（localeOnDemand 换包重刷用）：按钮图标是态的唯一 DOM
 *  痕迹（嵌入卡 refreshModeChrome 与浮窗 mkChromeBtn 初值同源写这两枚
 *  常量），按 innerHTML 匹配得悬停词键；未匹配（态未初始化等）返回
 *  null——调用方保持原词不强改 */
export function embedModeTooltipKey(
  btn: HTMLElement,
): 'embed.modeToLive' | 'embed.modeToReading' | null {
  if (btn.innerHTML === MODE_LIVE_ICON) {
    return 'embed.modeToLive'
  }
  if (btn.innerHTML === MODE_READING_ICON) {
    return 'embed.modeToReading'
  }
  return null
}

/** P2-04 保存目标入口：软盘图标 */
export const SAVE_ICON =
  '<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" ' +
  'stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<path d="M2.5 2.5h9L13.5 4.5v9h-11z"></path><path d="M5 2.5v3.2h5V2.5"></path>' +
  '<path d="M5 13.5V9.5h6v4"></path></svg>'

/** P2-05 显式关闭编辑入口：X 图标（内部 Live 在场时显示；点击走脏目标
 *  确认链路——保存并关闭／丢弃修改并关闭／取消） */
export const CLOSE_ICON =
  '<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" ' +
  'stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<path d="M3.5 3.5l9 9"></path><path d="M12.5 3.5l-9 9"></path></svg>'

/** P2-05 关闭确认模态稳定类名（样式契约 ref-close-dialog 条目同源） */
export const REF_CLOSE_DIALOG_CLASS_NAMES = {
  /** 全屏半透明遮罩（body 直接子级；fixed 定位） */
  backdrop: 'vsidian-ref-close-backdrop',
  /** 对话框壳（role=dialog aria-modal） */
  box: 'vsidian-ref-close-dialog',
  /** 标题行 */
  title: 'vsidian-ref-close-title',
  /** 说明行（文件名 + 丢弃影响） */
  message: 'vsidian-ref-close-message',
  /** 就地提示行（stale 重新确认 / 保存失败 / 丢弃失败；缺省隐藏） */
  notice: 'vsidian-ref-close-notice',
  /** 按钮组 */
  actions: 'vsidian-ref-close-actions',
  /** 保存并关闭 */
  save: 'vsidian-ref-close-save',
  /** 丢弃修改并关闭（危险动作；主题警示色） */
  discard: 'vsidian-ref-close-discard',
  /** 取消（默认焦点） */
  cancel: 'vsidian-ref-close-cancel',
} as const

/** 重放只豁免本笔已确认的端口及目标版本。 */
type RefCloseConfirmations = ReadonlyMap<string, number>
const refCloseReplay = Annotation.define<RefCloseConfirmations>()

function hasCurrentCloseConfirmation(confirmed: RefCloseConfirmations | undefined, live: EmbedLiveState): boolean {
  return live.portId !== null && confirmed?.get(live.portId) === live.lastSeenVersion &&
    !live.suspended && live.instance?.hasPendingLocalInput() !== true
}

function scrollEdge(el: HTMLElement): 'start' | 'end' | null {
  if (el.scrollTop <= 0) return 'start'
  return el.scrollTop + el.clientHeight >= el.scrollHeight - 1 ? 'end' : null
}

/** 切模式前从仍可测量的旧视图取位置。光标可能早已滚出视口。 */
function popupLiveTop(view: EditorView | null | undefined): number | 'start' | 'end' | null {
  if (!view || !view.scrollDOM.clientHeight) return null
  const box = view.scrollDOM.getBoundingClientRect()
  return scrollEdge(view.scrollDOM) ?? view.posAtCoords({ x: box.left + box.width / 2, y: box.top + 1 }, false)
}

function embedDeletionSource(tr: Transaction) {
  const prepared = tableCellPreparedInput.get(tr.startState)
  return prepared
    ? { doc: prepared.oldDoc, changes: prepared.changes.compose(tr.changes) }
    : { doc: tr.startState.doc, changes: tr.changes }
}

/** CM6 逆序执行事务过滤器；最高优先级在布局与格区编辑都规划完之后检查。 */
function afterLiveEditFilters(check: (tr: Transaction) => boolean): Extension {
  return Prec.highest(EditorState.transactionFilter.of(tr => check(tr) ? tr : []))
}

function isGridCompositionPreview(tr: Transaction): boolean {
  // 锚点格本身含活跃引用时，先保住它；只有 IME 确定的整片替换才打开确认框。
  return tr.isUserEvent('input.type.compose') && tr.annotation(independentTableInput)?.settled !== true &&
    Boolean(tr.startState.field(tableRegionField, false))
}

/** 嵌入卡片稳定类名（样式契约 content 域 reading-embed-card 条目同源） */
export const EMBED_CARD_CLASS_NAMES = {
  /** 卡片壳（左引用边条 + 边框；挂 Obsidian 别名 .markdown-embed） */
  card: 'vsidian-embed-card',
  /** 顶部栏（文件名 + 打开入口） */
  header: 'vsidian-embed-card-header',
  /** P2-04 顶部栏右侧动作组（保存/模式切换/打开） */
  headerActions: 'vsidian-embed-card-header-actions',
  /** 文件名（成功后为根内相对路径；装载前为目标显示形态） */
  title: 'vsidian-embed-card-title',
  /** 右上角跳转目标文档入口（沿用 Vsidian 打开行为） */
  open: 'vsidian-embed-card-open',
  /** P2-04 内部模式切换入口（Reading ↔ Live） */
  mode: 'vsidian-embed-card-mode',
  /** P2-04 保存目标入口（目标未保存时可见） */
  save: 'vsidian-embed-card-save',
  /** P2-05 显式关闭编辑入口（内部 Live 在场时可见） */
  close: 'vsidian-embed-card-close',
  /** P2-04 目标未保存圆点（`·`，目标 dirty 时在场） */
  dirty: 'vsidian-embed-card-dirty',
  /** P2-04 内部 Live 编辑器容器（承载嵌入实例的 CM6 EditorView） */
  live: 'vsidian-embed-card-live',
  /** 内容滚动区（长内容内部滚动；max-height 由设置驱动内联写入） */
  scroll: 'vsidian-embed-card-scroll',
  /** 就地状态行（loading / 错误分态；P2-12 冲突暂停时内嵌冲突选择条） */
  state: 'vsidian-embed-card-state',
  /** 错误分态修饰（验收反馈：错误文案与普通文字区分——主题错误色；
   *  loading 不挂，与悬停浮层 stateError 同口径） */
  stateError: 'vsidian-embed-card-state-error',
  /** P2-12（#289）冲突三项选择条（状态行内，suspended 时在场） */
  conflict: 'vsidian-embed-card-conflict',
  /** 对比并解决（hover 逐字「在临时副本和冲突版本的对比视图中处理冲突」） */
  conflictCompare: 'vsidian-embed-card-conflict-compare',
  /** 放弃当前版本（只放弃本次未提交输入，非文档级回滚） */
  conflictDiscard: 'vsidian-embed-card-conflict-discard',
  /** 取消（保持暂停与输入，收起选择） */
  conflictCancel: 'vsidian-embed-card-conflict-cancel',
  /** 取消后的重新选择入口（收起态唯一按钮） */
  conflictReopen: 'vsidian-embed-card-conflict-reopen',
  /** 对比打开失败的就地提示行 */
  conflictNotice: 'vsidian-embed-card-conflict-notice',
} as const

/** P2-05（#282）显式退出意图三径：close = 头部关闭按钮／键位操作，
 *  escape = 嵌入内 Esc，delete = 删除活跃引用行（A 事务拦截）。P2-06
 *  起浮窗根的头部关闭与 Esc 消隐同用 close/escape 径 */
type CloseIntent = 'close' | 'escape' | 'delete'

/** P2-06（#283）悬停浮窗根引用挂载参数：DOM 与头部 chrome 元素由
 *  hoverPopup 建造并注入；管理器据此登记 entry（引用位置语义键跨开合
 *  驻留）并接线端口/模式/关闭链路 */
export interface HoverPopupRootMountArgs {
  /** 引用位置语义键（跨开合稳定；refEdit.bind occurrence 与 hover.watch
   *  身份同源——宿主来源固定的校验键） */
  key: string
  /** 目标原文（错误分态等文案取材） */
  inner: string
  sourceStart: number
  sourceEnd: number
  /** 浮窗容器（handle 宿主键与圆点插入根域） */
  container: HTMLElement
  scrollEl: HTMLElement
  stateEl: HTMLElement
  contentEl: HTMLElement
  /** 内部 Live 编辑器容器（与 contentEl 并列；显隐随内部模式） */
  liveEl: HTMLElement
  modeBtn: HTMLButtonElement
  saveBtn: HTMLButtonElement
  closeBtn: HTMLButtonElement
  /** dirty 圆点插入锚（浮窗头部动作组——圆点落在标题与动作组之间） */
  headerActionsEl: HTMLElement
  /** 浮窗头部圆点类名（hover-popup 族；嵌入卡走 EMBED_CARD_CLASS_NAMES） */
  dirtyClass: string
  /** Reading 内容挂载选项（实例归 entry.content——跨开合滚动记忆；
   *  fm 展开按 #220 既有契约在每次挂载时复位） */
  contentMount: RefMountOptions
  /** Live 在场期间目标失效后的 Reading 重载（浮窗自己的请求机械；
   *  restoreReadingDisplay 的 popup 分支） */
  reloadContent(silent: boolean): void
  /** 显式退出链路完成（干净直接退出或三项模态确认后） */
  onExplicitCloseSettled?(intent: CloseIntent): void
  /** 三项模态取消（保留现场；浮窗的消隐意图一并清除） */
  onExplicitCloseCanceled?(): void
  /** 端口态变化信号（bound/dirty/暂停——浮窗保活重估与 chrome 联动） */
  onLiveStateChanged?(): void
}

/** P2-06 悬停浮窗根引用会话：浮窗侧对端口/模式/关闭链路的窄操作面 */
export interface HoverPopupRootSession {
  /** 浮窗缺省阅读；手动选择按位置记忆，单击正文只在本次打开期间生效。 */
  effectiveMode(): 'reading' | 'live'
  /** 手动切换内部模式（头部按钮；按引用位置记忆，父模式切换不回滚） */
  toggleMode(): void
  /** 保存目标（头部入口；端口未绑零操作） */
  save(): void
  /** 显式关闭编辑（复用 P2-05 链路：dirty 弹三项模态、干净直接退出） */
  requestClose(intent?: 'close' | 'escape'): void
  /** 装载成功送达：entry.loaded 填充 + 生效 Live 时绑定端口 */
  contentLoaded(loaded: RefLoadedContent | RefLoadedTextContent): void
  /** Live 在场期间的目标失效标记（切回 Reading 时补一次静默重载） */
  markPendingReadingRefresh(): void
  /** 内部 Live 端口是否在场（Esc 分层等） */
  hasLivePort(): boolean
  /** 端口状态观测（探针数据源；未绑定为缺省值） */
  liveState(): { bound: boolean; dirty: boolean; suspended: boolean }
  /** 普通关闭抵抗判定（Q18）：端口在场且 dirty／输入未落定／冲突暂停 */
  resistsNormalClose(): boolean
  /** 该引用的三项关闭确认模态是否在场 */
  isCloseDialogOpen(): boolean
  /** 浮窗关闭：销毁端口与挂载（occurrence 记忆保留在驻留 entry） */
  close(): void
}

/** 出站上下文（syncController mount 注入；dispose 清空） */
export interface EmbedCardContext {
  markdownPreview?(target: AddonMarkdownPreviewTarget): MarkdownPreviewRegistration | undefined
  /** 会话身份（init 前为 undefined——此时只升级壳不发请求） */
  session(): { sessionId: string | undefined; docUri: string | undefined }
  /** 出站通道（hover.request / image.request / *.activate 只读消息） */
  send(message: WebviewToHost): void
  /** 代码高亮开关（面板 codeCardConfig.highlight 只读投影；缺省开） */
  codeHighlight?(): boolean
  /** 嵌入限高设置（px；设置页 embed.maxHeight 投影） */
  maxHeightPx(): number
  maxDepth?(): number
  /** P2-04 根面板当前模式（未手动选择的根级嵌入跟随它；子卡跟随直接父
   *  嵌入的内部模式）。缺省 reading（保守：不主动建编辑端口） */
  parentMode?(): 'reading' | 'live'
  /** #246 混排占位提升所需的父文档全文（主文档 Reading 块挂载路径注入；
   *  缺省（无注入）时块内占位保持引用行形态不升级——Live 混排 #247）。
   *  卡片/浮层内容的混排不经此口（RefContentMount 用装载结果自带全文） */
  sourceText?(): string | null
  /** #223 Live 挂载的布局通知（view.requestMeasure）：卡片高度异步变动
   *  （内容装载、图片晚到）须唤醒 CM6 视口测量；Reading 侧无需提供 */
  requestMeasure?(): void
  /** P2-10（#287）嵌入内部 Live 的右键菜单入口：编辑器 contentDOM 的
   *  contextmenu 转发根控制器打开统一菜单（根按传入 view 判定区域快照
   *  并捕获目标——执行前重验实例存活与文档一致，见 syncController 的
   *  openContextMenu/runContextMenuCommand）。未提供时保持现状（浏览器
   *  原生菜单，卡片域 stopPropagation 语义不变——Reading 内容不接管） */
  onLiveContextMenu?(inner: string, view: EditorView, event: MouseEvent): void
  /** P2-10 实例事务/选区更新旁路观测（快速操作条等根 chrome 随焦点嵌入
   *  的编辑联动刷新；轻量回调，重活由根自行调度） */
  onLiveUpdate?(update: { docChanged: boolean; selectionSet: boolean }): void
  onHibernateInputChanged?(): void
  isHibernateWriteBlocked?(): boolean
  /** P2-05（#282）主编辑器（A 的 Live 视图）：删除活跃引用的拦截重放在
   *  确认后派发到主编辑器（生产由 syncController 注入；缺省时删除意图
   *  确认后不重放——引用保留，保守路径） */
  mainEditorView?(): EditorView | null
  /** #381 T06 双链联想轻提示通道（重复标题风险/块接受失败等）：内部 Live
   *  实例的候选会话经此把 toast 呈现在宿主面板面（B 嵌入在 A 的 webview
   *  内，A 的 toast 容器即 B 的会话面）；缺省静默跳过（无 toast 面的装配
   *  不阻塞确认） */
  notifyToast?(text: string, severity: 'neutral' | 'warning' | 'error'): void
  /** T06（#355）统一视图注册表：嵌入内部 Live 实例创建/销毁时登记与注销
   *  embed 句柄（函数形式——注册表由根在 attachAddonViews 注入，嵌入管理
   *  器先于它创建；缺省/返回 undefined 时不注册，嵌入功能不受影响） */
  addonViews?(): {
    registerLive(entry: import('./addonViews').AddonLiveViewEntry): void
    unregister(instanceId: string): void
  } | undefined
  addonSuggestions?: import('./addonSuggestions').AddonSuggestionRegistry
  /** T07（#356）输入行为链驱动（根注入页面级 runtime 的窄接口；嵌入内
   *  键入同样驱动——缺省不驱动） */
  driveAddonBehaviors?(input: { instanceId: string; userEvent: string; inputText: string; replaced: import('../shared/addonBehaviors').AddonReplacedRange | null }): void
}

/** 装载结果缓存（父文档会话内；#224 变更订阅推送后按目标失效清除）。
 *  #341（P3-09）起 text 形态入缓存——text 与 markdown 同走 entry 装载/
 *  失效/重挂链路，差异只在渲染分派（RefContentMount.render 的 text 分支）
 *  与只读边界（text 无内部 Live 端口）；#338（P3-06）起联合再收宽：
 *  pdf 载荷的嵌入卡缓存（身份 + 资源 URI + 初始定位页——重挂直接侧挂
 *  PDF 视图，零新请求） */
type EmbedLoaded = RefLoadedContent | RefLoadedTextContent | RefLoadedPdfContent

interface MarkdownPreviewRegistration {
  provider: AddonMarkdownPreviewProvider
  reportFault(error: unknown): void
}

/** #341：装载形态判别（text 只读边界与探针分派；参数收宽到联合——
 *  image/markdown 成员恒 false，refLoadedContentOfResult 出口直接喂入） */
function isTextLoaded(loaded: RefLoadedAny | null | undefined): loaded is RefLoadedTextContent {
  return loaded !== null && loaded !== undefined && 'kind' in loaded && loaded.kind === 'text'
}

/** P2-04 嵌入实例的目标编辑端口状态（entry 级——同一 occurrence 的双容器
 *  挂载共享一份；Reading 态不存在，即「Reading 无写端口」） */
interface EmbedLiveState {
  /** binding = 已发 refEdit.bind 待回执；bound = 端口已确认（init 待达或已装载） */
  status: 'binding' | 'bound'
  reqId: number
  portId: string | null
  fsPath: string
  /** B 的规范 docUri（出站消息目标戳记，宿主 refEdit.bound 回执提供） */
  docUri: string | null
  dirty: boolean
  suspended: boolean
  /** P2-12（#289）冲突选择收起标记（取消 = 收起选择保持暂停；重新选择
   *  入口可再展开；解除暂停时复位） */
  conflictChoiceCollapsed: boolean
  /** P2-12（#289）「对比并解决」在途标记（结果未回期间防重入，按钮禁用） */
  conflictComparePending: boolean
  /** P2-12（#289）对比打开失败的就地提示（null = 无提示；重试清空） */
  conflictNotice: string | null
  instance: LiveEditorInstance | null
  /** P2-05 已知最新 B 版本（bound/init/推送取 max——模态确认基线与 stale
   *  判定的 webview 侧参照；最终防线在宿主执行时比对权威 version） */
  lastSeenVersion: number
  /** 实例的图片管理器（P2-11 起请求经目标端口出站、结果经 refEdit.push
   *  信封定向路由——reqId 只在端口空间内，不与 A 面板或其他 B occurrence
   *  的管理器撞号错插） */
  images: ImageResourceManager | null
  /** P2-11（#288）手动刷新 reqId 计数（refresh.request 经端口进 B 会话，
   *  与 refresh.invalidated 回包配对） */
  refreshReqSeq: number
  /** init 后只定位一次。块引用要等 CM6 测量后才完成内部滚动。 */
  initialLocation: 'pending' | 'block-scroll' | 'done'
}

/** P2-10 嵌入实例的公开目标形状（菜单执行重验与操作分派的观测面） */
export interface EmbedLiveTarget {
  fsPath: string
  portId: string | null
  docUri: string | null
  suspended: boolean
  instance: LiveEditorInstance
}

/** T06（#545）附加组件嵌入挂载的首次装载结局（一次性回调）：content 或
 *  真实失败原因（与 T05 浮窗 settle 同族——运行时据此兑现 mountEmbed 的
 *  promise；预算/深度准入拒绝也经此兑现） */
export type EmbedAddonFirstOutcome = { ok: true } | { ok: false; reason: HoverPreviewFailReason }

/** T06（#545）组件容器挂载选项（mountCardInto 第 7 参——仅附加组件嵌入
 *  路径携带；正文/浮窗嵌入不传，行为零变化） */
export interface EmbedAddonMountOptions {
  /** 来源覆盖（addonSource 随 hover.request 出站；宿主按来源实例解析
   *  相对路径并校验已送达目标资格——与 T05 浮窗同链路） */
  addonSource: { instanceId: string; sourceFsPath: string }
  /** 首次装载结局回调（terminal 显示态一次性兑现；pending 释放后置 null） */
  onFirstOutcome?: (outcome: EmbedAddonFirstOutcome) => void
}

/** 嵌入实例状态（跨挂载保持——视口回收不清除仍可见实例的状态） */
interface EmbedEntry {
  /** 语义键：嵌入行区间 + 目标原文。P2-07 起随 A 的事务映射迁移（平移
   *  稳定——前后文打字不再漂移开新实例）；坍缩（嵌入被改写残缺）不迁移，
   *  死键随 LRU 淘汰回收 */
  key: string
  /** P2-07（#284）稳定宿主身份：面板会话内永不变（键迁移/文本平移均保持）。
   *  对外身份统一走它——hover.watch 的 instanceId、refEdit.bind 的
   *  occurrence、预算 instance 键与 dataKey：宿主 pin 表、来源租约与预算
   *  不随文本编辑失配（若用坐标键，每笔平移都使 pin/退订/重绑失去配对） */
  hostId: string
  inner: string
  sourceStart: number
  sourceEnd: number
  /** P2-06 悬停浮窗根引用宿主标记（entry 驻留状态库跨开合记忆；请求/
   *  订阅由浮窗侧驱动，管理器只持有端口与模式状态机） */
  popupRoot: boolean
  /** P2-06 浮窗根宿主回调（mountPopupRoot 注入、session.close 清空——
   *  浮窗关闭后不得再触达其 DOM/意图） */
  popupHost: {
    temporaryCaret?: { at: number; inset: number; source: string }
    pendingReturn?: boolean
    viewport?: number | 'start' | 'end'
    /** 同一次打开中配对两种排版的精确位置；只有离开此位置才重新跨模式投影。 */
    scrollPair?: {
      version: number
      readingTop: number
      liveTop?: number
      snapshot?: ReturnType<EditorView['scrollSnapshot']>
    }
    reloadContent(silent: boolean): void
    onExplicitCloseSettled?(intent: CloseIntent): void
    onExplicitCloseCanceled?(): void
    onLiveStateChanged?(): void
  } | null
  /** P2-04 内部模式手动覆盖（null = 跟随直接父视图；面板会话内按
   *  occurrence 记忆，父模式切换不回滚——「手动选择在父切换后保留」） */
  modeOverride: 'reading' | 'live' | null
  /** P2-04 目标编辑端口（可见且内部 Live 才在场） */
  live: EmbedLiveState | null
  /** P2-05（#282）挂起的显式退出意图（IME 组合中／写入未 ack 时先保留
   *  实例，输入落定后重入检查最新 dirty；一次性） */
  pendingCloseIntent: 'close' | 'escape' | 'delete' | null
  /** P2-07（#284）坍缩死亡标记：嵌入区间被改写吞没（区间倒挂）后置位——
   *  键保持坍缩时刻原始坐标（原位恢复如 undo/删表回填可命中缓存复用），
   *  后续事务不再平移（死键坐标无语义，平移只会错位）；LRU 淘汰回收 */
  collapsed: boolean
  /** P2-04 会话内选区记忆（端口销毁时保存，重绑 init 后恢复） */
  liveSelection: { anchor: number; head: number } | null
  /** P2-04 Live 在场期间的目标失效标记（切回 Reading 时补一次静默重载） */
  pendingReadingRefresh: boolean
  /** 热接管待输入落定；不缓存旧提供者或旧目标。 */
  pendingMarkdownPreview?: true
  loaded: EmbedLoaded | null
  markdownPreview?: MarkdownPreviewRegistration
  /** P1-2（review 修复）最近已应用的目标版本（fsPath + version；成功应用
   *  时更新，**不随 loaded 清空**——changed 失效清 loaded 后仍作为回包
   *  新鲜度参照，慢响应旧内容不得覆盖已知更新版本）。TextDocument.version
   *  按文档单调，同目标跨 entry 同一版本空间，可比 */
  lastKnown: { fsPath: string; version: number } | null
  /** 在途请求配对（卸载后的迟到回包仍写入缓存） */
  lastReq: { instanceId: string; reqId: number; previewOnly?: boolean } | null
  /** P1-2 循环防护：最近一次自愈重发发出的 reqId（该请求的回包若仍过期，
   *  视为版本谱系断点——如目标文档关闭重开后 TextDocument.version 重置
   *  ——终态落地不再重发，避免无限循环；正常请求路径置回 null） */
  healReqId: number | null
  content: RefContentInstance
  /** #224 已登记订阅的目标（hover.watch；与 loaded 解耦——deleted 清
   *  loaded 后订阅保持以感知恢复，dispose/淘汰时据此配对 unwatch） */
  watchedFsPath: string | null
  watchLeaseId: string | null
  parseBytes: number
  /** #338（P3-06）PDF occurrence 的浏览位置记忆（卸载/刷新前保存当前可
   *  见页；重挂与新版本重载按它恢复——合法钳制口径）。markdown 形态
   *  的滚动记忆沿用 content.scrollTop（PDF 页塔不占该字段） */
  pdfPage: number
  /** T06（#545）附加组件嵌入挂载的来源覆盖（addonSource 随 hover.request
   *  出站，宿主按来源实例解析与校验——与 T05 浮窗同链路）。正文/浮窗
   *  嵌入为 null；携带本字段的 entry 一律 readOnly */
  addonSource: { instanceId: string; sourceFsPath: string } | null
  /** T06 首次装载结局回调（一次性：content 或真实失败原因；pending 期间
   *  整组释放时由释放路径置 null——迟到回包不再兑现） */
  firstOutcome: ((outcome: EmbedAddonFirstOutcome) => void) | null
}

/** 挂载中的卡片实例（DOM 生命周期 = 宿主元素在场期间——Reading 块元素
 *  或 Live widget 根，#223 起两容器同款 handle；P2-06 起悬停浮窗根引用
 *  以 host='hover' 挂载——DOM 归浮窗，chrome 元素经 popupChrome 引用） */
interface EmbedCardHandle {
  entry: EmbedEntry
  instanceId: string
  hostEl: HTMLElement
  cardEl: HTMLElement
  scrollEl: HTMLElement
  stateEl: HTMLElement
  contentEl: HTMLElement
  /** P2-04 内部 Live 编辑器容器（与 contentEl 并列；显隐随内部模式） */
  liveEl: HTMLElement
  modeBtn: HTMLButtonElement
  saveBtn: HTMLButtonElement
  /** P2-05 显式关闭编辑入口（内部 Live 在场时可见） */
  closeBtn: HTMLButtonElement
  content: RefContentMount
  /** #338（P3-06）PDF 视图实例（pdf 载荷装载后非空；挂卡片滚动区内，
   *  与 Reading/Live 容器并列——每容器一份，同 URI 多 occurrence 经共
   *  享文档存储复用文档数据，滚动各自独立） */
  pdfView: PdfHoverView | null
  markdownPreview?: { registration: MarkdownPreviewRegistration; target: AddonMarkdownPreviewTarget; signal: AbortSignal; stop(): void }
  display: 'loading' | 'content' | 'error'
  note: string
  /** 容器来源（探针观测面；行为路径不分叉——两容器共用装配）。P2-06
   *  起 'hover' = 悬停浮窗根引用（浮窗 DOM/生命周期归 hoverPopup） */
  host: 'reading' | 'live' | 'hover'
  /** P2-06 浮窗根 chrome 差异（dirty 圆点类名与插入锚——refreshLiveChrome
   *  的 popup 分支；嵌入卡缺省走 EMBED_CARD_CLASS_NAMES 路径） */
  popupChrome?: { dirtyClass: string; actionsEl: HTMLElement }
}

/** 嵌入卡片观测探针形态（view.state.readingEmbed 数据源） */
export interface EmbedCardProbe {
  inner: string
  state: 'loading' | 'content' | 'error'
  note: string
  blocks: number
  scope: 'full' | 'heading' | 'block' | ''
  fm: 'none' | 'collapsed' | 'expanded'
  maxHeightPx: number
  /** 容器来源（#223 Live 挂载与 Reading 块挂载的观测区分） */
  host: 'reading' | 'live'
  /** #272 顶层正文归属；递归子卡自身 host=reading 仍可处于 Live 根内。
   *  T06（#545）组件容器挂载报 'addon'（面板内容根/渲染容器域） */
  rootHost: 'reading' | 'live' | 'hover' | 'addon'
  /** T06（#545）只读来源标记（组件容器挂载恒 true） */
  readOnly: boolean
  /** #224 内容文本字符数（未保存修改推送后刷新可见性的观测面） */
  textLen: number
  viewStats: ReadingViewStats | null
  /** P2-04 生效内部模式（覆盖优先，缺省跟随直接父） */
  internalMode: 'reading' | 'live'
  /** #341（P3-09）text 视图虚拟化统计（markdown 装载为 null）：
   *  totalLines = 窗口内总行数（#range 硬窗口时即窗口行数——窗口外
   *  不进载荷），renderedLines = 当前 DOM 常驻行数（受视口约束） */
  textStats: { renderedLines: number; totalLines: number } | null
  /** #344（P3-12 收口）text 视图绘制层观测（markdown 装载为 null）：着
   *  色 span 计数与首个着色 span 的**计算色**（rgb(…)；无 token 为 ''）
   *  ——集成层「用户看到的颜色」级断言面（视觉层断言规则欠账补齐） */
  textPaint: { coloredSpans: number; firstSpanColor: string } | null
  /** P2-04 目标编辑端口是否已绑定（可见且内部 Live 才为 true） */
  liveBound: boolean
  livePortId: string | null
  /** P2-11（#288）B 的规范 docUri（端口信封内消息的目标戳记——集成断言
   *  注入资源消息时的身份载体） */
  liveDocUri: string | null
  liveDirty: boolean
  liveSuspended: boolean
  /** P2-04 内部 Live 编辑器文档长度（-1 = 无实例；外部同步/编辑回流观测） */
  liveTextLen: number
  /** P2-11（#288）内部 Live 图片管理器的已应用地址（B 身份解析结果——
   *  「按 B 目录解析才命中」的集成断言面） */
  liveImageSrcs: string[]
  /** #338（P3-06）PDF 视图观测（嵌入卡 pdf 载荷的绘制层断言载体：
   *  phase/page/totalPages/mountedPages/canvasBytes——非 pdf 卡恒 null）。
   *  #339（P3-07）追加 zoom（缩放乘子）/textLayerPages（带 span 文本层
   *  页数）/linkAnnotations（窗口内链接元素数） */
  pdf: {
    phase: PdfRenderProbe['phase']
    page: number
    totalPages: number
    errorReason: PdfRenderProbe['errorReason']
    mountedPages: number
    canvasBytes: number
    nonWhiteRatio: number
    zoom: number
    textLayerPages: number
    linkAnnotations: number
  } | null
  /** P2-05 该嵌入发起的关闭确认模态态（none/open/stale） */
  closeDialog: 'none' | 'open' | 'stale'
  /** P2-05 发起（或挂起）的退出意图径 */
  closeIntent: 'close' | 'escape' | 'delete' | ''
  /** P2-12 冲突选择态（none = 非暂停；open = 三项在场；collapsed = 已取消收起） */
  conflictChoice: 'none' | 'open' | 'collapsed'
  /** P2-12 「对比并解决」在途（防重入观测） */
  conflictComparePending: boolean
  /** P2-12 对比打开失败的就地提示在场 */
  conflictNotice: boolean
  /** P2-09 递归深度（根级 = 1；孙卡起 ≥ 2——集成断言按根级计数不受孙卡
   *  挂载影响；P2-09 起孙卡随直接父进 live 挂载，host=live 的卡不再只含根级） */
  depth: number
  /** P2-09 直接父 hostId（根级 = null；孙卡的来源父身份观测） */
  parentInstanceId: string | null
}

/** 目标原文（`|` 之前——与阅读双链 a 的 href 同口径） */
function targetOfInner(inner: string): string {
  const pipeAt = inner.indexOf('|')
  return pipeAt >= 0 ? inner.slice(0, pipeAt) : inner
}

/** #344 着色 span 绘制观测（共享探针）：过滤有内联色的 span 计数，首个
 *  取 getComputedStyle 计算色（绘制层口径——样式注入失效时与内联值分道，
 *  集成断言据此不虚过，视觉层断言规则）。hoverPopup 的 hoverPreview 探针
 *  与嵌入卡 probeTextPaintOf 同款消费（#344 同批引入的两份重复，
 *  review-loops 三期收敛为单一实现——纯搬移，零行为变化） */
export function probeSpanPaint(contentEl: Element): { coloredSpans: number; firstSpanColor: string } {
  let coloredSpans = 0
  let firstSpanColor = ''
  for (const span of Array.from(contentEl.querySelectorAll<HTMLElement>('span'))) {
    if (span.style.color === '') {
      continue // 无内联着色的 span（无 token 整行/纯字形段）不计
    }
    coloredSpans++
    if (firstSpanColor === '') {
      firstSpanColor = getComputedStyle(span).color
    }
  }
  return { coloredSpans, firstSpanColor }
}

/** P2-08（#285）重定位命中判定：A 的变更使嵌入源区间被覆盖重写时，检查
 *  事务插入文本中是否**逐字保留嵌入源文**（表格行列结构编辑的保文本重写
 *  形态——列/行移动、canonical 整行重写、格区粘贴重建：格值/整行取原 doc
 *  切片搬运，含 `\|` 转义原文；行移动的对换形态下源文落在**另一枚变更**
 *  的插入文本里，故搜索域是事务全部变更而非仅覆盖区间的那枚）。命中返回
 *  嵌入在新文档坐标的区间（fromB 系）；未命中（真实删除/改写）返回 null。
 *  源文取自变更前 doc（原始源码坐标——不混解码偏移）。
 *  claimed：已被先序 entry 占用的命中位（多枚同源文实例按 sourceStart
 *  升序分配出现次序；重排同文实例的身份证互换属可接受边界——同源文实例
 *  目标一致，差异仅在选区/滚动记忆）。
 *  #320 扫描预算：三层上限（源文长度 / 单枚插入文本长度 / 命中扫描次数，
 *  见 RELOCATION_SCAN_LIMITS）把最坏 O(候选数 × 插入文本长度 × 源文长度)
 *  的逐字检索压到数十毫秒量级；任一超限返回 'over-budget'——语义是
 *  「无法判定存活」而非「判定已删」，与 null（真实删除）可区分，调用方
 *  按各自口径分叉（filter 放行不拦、remap 冻结死键）。 */
function relocatedInterval(
  doc: Text,
  changes: ChangeSet,
  sourceStart: number,
  sourceEnd: number,
  claimed: ReadonlyArray<{ start: number; end: number }>,
): { start: number; end: number } | 'over-budget' | null {
  const raw = doc.sliceString(sourceStart, sourceEnd)
  if (raw.length === 0) {
    return null
  }
  if (raw.length > RELOCATION_SCAN_LIMITS.sourceTextLength) {
    return 'over-budget'
  }
  let found: { start: number; end: number } | null = null
  let overBudget = false
  let scans = 0
  changes.iterChanges((_fromA, _toA, fromB, _toB, inserted) => {
    if (found !== null) {
      return
    }
    if (scans >= RELOCATION_SCAN_LIMITS.hitScans) {
      // 命中扫描预算已被先前变更耗尽（miss 扫描同样入账——多枚变更形态
      // 如列移动每行一枚，前方各行先各耗 1 次）：本枚**确实未被检视**，
      // 源文是否存活无法判定——升为超限，不得返回 null 冒充真删除
      overBudget = true
      return
    }
    if (inserted.length > RELOCATION_SCAN_LIMITS.insertTextLength) {
      // 放弃该枚逐字检索：源文可能在其中（存活无法判定）。后续短枚变更
      // 仍可命中（行对换形态）——found 优先于 overBudget 返回。长度检查
      // 先于 toString()——超限场景免整串物化分配（Text.length 与
      // String.length 同为 UTF-16 code unit，可直接比对）
      overBudget = true
      return
    }
    const text = inserted.toString()
    let at = -1
    while (scans < RELOCATION_SCAN_LIMITS.hitScans) {
      at = text.indexOf(raw, at + 1)
      scans++
      if (at < 0) {
        break
      }
      const start = fromB + at
      const end = start + raw.length
      if (!claimed.some((c) => start < c.end && end > c.start)) {
        found = { start, end }
        return
      }
    }
    if (at >= 0 && scans >= RELOCATION_SCAN_LIMITS.hitScans) {
      // 命中扫描预算耗尽且最后一个命中仍被占用：该枚剩余部分未判定
      overBudget = true
    }
  })
  return found ?? (overBudget ? 'over-budget' : null)
}

/**
 * 嵌入卡片管理器：一个 Reading 视图一个实例（syncController mount 创建、
 * dispose 释放）。父文档块挂载/卸载钩子驱动卡片升级与回收；hover.result
 * 按 entry.lastReq 配对（在场渲染 + 卸载后缓存双路径）。
 */
export class EmbedCardManager {
  private readonly context: EmbedCardContext
  /** 父文档会话内状态库（语义键 → 实例状态；dispose 清空） */
  private readonly entries = new Map<string, EmbedEntry>()
  private readonly budget = new RefExpansionBudget()
  /** 挂载中卡片（宿主元素 → handle；宿主卸载即移除。#223 起宿主可为
   *  Reading 块元素或 Live widget 根，同一 entry 可双容器并存（模式切换
   *  期间视图互不销毁），notifyResult 对全部配对 handle 渲染） */
  private readonly active = new Map<HTMLElement, EmbedCardHandle>()
  /** #223 卡片高度观测（Live 挂载的布局联动）：内容装载/图片晚到改变
   *  cardEl 高度时唤醒 CM6 测量；Reading 侧容器滚动自适应无需通知。
   *  requestMeasure 只读测量不写布局，无 RO 自激发循环风险 */
  private readonly heightObserver: ResizeObserver | null
  private seq = 0
  private reqSeq = 0
  /** P2-04 目标端口 bind 请求自增 id（refEdit.bound 按 reqId 配对） */
  private liveReqSeq = 0
  /** P2-07 稳定宿主身份自增序（面板会话内每 occurrence 唯一且永不变） */
  private hostSeq = 0
  /** P2-11 最近一次设置快照（新实例补发；undefined = 从未收到） */
  private lastSettings: SettingsPayload | undefined

  constructor(context: EmbedCardContext) {
    this.context = context
    this.heightObserver = typeof ResizeObserver === 'function'
      ? new ResizeObserver(() => this.context.requestMeasure?.())
      : null
  }

  /** 父文档块挂载钩子：embed 块（data-vsidian-embed-inner 在场）升级为卡片；
   *  #246 混排：块内占位 span（context.sourceText 在场时）提升为流内宿主
   *  并逐个挂载卡片——同一识别/挂载适配与卡片内容/悬停内容（经
   *  RefContentMount 的 onEmbedBlockMounted）三处同源 */
  mountBlock(el: HTMLElement): void {
    const inner = el.dataset['vsidianEmbedInner']
    if (inner !== undefined && !this.active.has(el)) {
      const sourceStart = Number(el.dataset['vsidianSrcStart'] ?? 0)
      const sourceEnd = Number(el.dataset['vsidianSrcEnd'] ?? sourceStart)
      this.mountCardInto(el, inner, sourceStart, sourceEnd, 'reading')
    }
    const text = this.context.sourceText?.()
    if (text !== undefined && text !== null) {
      const start = Number(el.dataset['vsidianSrcStart'])
      const end = Number(el.dataset['vsidianSrcEnd'])
      if (Number.isInteger(start) && Number.isInteger(end) && end >= start) {
        for (const host of promoteEmbedSlotsInBlock(el, text, start, end)) {
          this.mountCardInto(host, host.dataset['vsidianEmbedInner']!,
            Number(host.dataset['vsidianSrcStart']), Number(host.dataset['vsidianSrcEnd']), 'reading')
        }
      }
    }
  }

  /**
   * 容器无关挂载（#223 Live widget 消费）：宿主元素内置卡片壳与交互域，
   * entry 按语义键（行首 offset + 目标原文）取用——Reading 块与 Live
   * widget 对同一嵌入共享装载缓存、fm 展开与滚动状态。装载判定三态：
   * 已装载直接渲染、在途请求显示 loading 等回包（双容器并存不重发）、
   * 其余发起新请求。
   */
  mountCardInto(
    el: HTMLElement,
    inner: string,
    sourceStart: number,
    sourceEnd: number,
    host: 'reading' | 'live',
    source?: RefSourceContext,
    addonOpts?: EmbedAddonMountOptions,
    /** Live 装饰挂载专属（liveEmbed widget 注入）：无修饰左键点击卡片
     *  头部非按钮区 → 选中整个嵌入源码区间（宿主编辑器派发由注入方
     *  闭包承担）。阅读侧与浮窗根不传——头部点击维持无行为 */
    onSelectSource?: () => void,
  ): void {
    if (this.active.has(el)) {
      return
    }
    const key = source?.occurrence ?? `${Number.isInteger(sourceStart) ? sourceStart : 0}::${inner}`
    let entry = this.entries.get(key)
    if (!entry) {
      // P2-07 稳定宿主身份：对外身份（watch/bind/预算/dataKey/父子链）统一
      // 走 hostId——键迁移只动状态库内的坐标键，宿主侧配对不受文本平移影响
      const hostId = `embed-occ-${++this.hostSeq}`
      entry = {
        key,
        hostId,
        inner,
        sourceStart: Number.isInteger(sourceStart) ? sourceStart : 0,
        sourceEnd: Number.isInteger(sourceEnd) ? sourceEnd : sourceStart,
        popupRoot: false,
        popupHost: null,
        modeOverride: null,
        live: null,
        pendingCloseIntent: null,
        collapsed: false,
        liveSelection: null,
        pendingReadingRefresh: false,
        loaded: null,
        lastKnown: null,
        lastReq: null,
        healReqId: null,
        content: new RefContentInstance(source ?? {
          panelDocUri: this.context.session().docUri ?? '',
          sourceDocUri: this.context.session().docUri ?? '',
          range: { start: sourceStart, end: sourceEnd },
          occurrence: hostId,
          depth: 1,
          treeId: hostId,
        }),
        watchedFsPath: null,
        watchLeaseId: null,
        parseBytes: 0,
        pdfPage: 0,
        // T06（#545）组件容器挂载：来源覆盖与首结局回调（仅新键条目携带；
        // 组件嵌入的 occurrence 每挂载唯一，结构性不与既有键撞车）
        addonSource: addonOpts?.addonSource ?? null,
        firstOutcome: addonOpts?.onFirstOutcome ?? null,
      }
      this.entries.set(key, entry)
      const owned = entry
      entry.content.onDispose(() => {
        owned.lastReq = null
        this.unwatchEntry(owned)
      })
    } else {
      this.touchEntry(entry) // LRU 触达（重挂载 = 仍有效实例）
    }
    this.evictEntriesIfNeeded()

    // 卡片壳 DOM（替换块内占位引用行；块元素的源锚点 dataset 保持）
    el.textContent = ''
    const cardEl = document.createElement('div')
    // #222 别名桥：卡片壳同时挂 Obsidian 嵌入容器名（.markdown-embed）
    //——主题片段的嵌入容器规则天然命中
    cardEl.className = applyObsidianDomAlias(EMBED_CARD_CLASS_NAMES.card)
    const header = document.createElement('div')
    header.className = EMBED_CARD_CLASS_NAMES.header
    const titleEl = document.createElement('span')
    titleEl.className = EMBED_CARD_CLASS_NAMES.title
    titleEl.textContent = parseWikilinkInner(inner)?.display ?? inner
    // P2-04 内部模式切换入口（覆盖按 occurrence 记忆；图标/悬停词随当前
    // 生效模式翻转——指向另一态）与保存目标入口（dirty 时可见）
    const modeBtn = document.createElement('button')
    modeBtn.type = 'button'
    modeBtn.className = EMBED_CARD_CLASS_NAMES.mode
    const saveBtn = document.createElement('button')
    saveBtn.type = 'button'
    saveBtn.className = EMBED_CARD_CLASS_NAMES.save
    const saveLabel = t('embed.saveTarget')
    saveBtn.setAttribute('aria-label', saveLabel)
    saveBtn.setAttribute('data-tooltip', saveLabel)
    saveBtn.innerHTML = SAVE_ICON
    saveBtn.style.display = 'none'
    // P2-05 显式关闭编辑入口（内部 Live 在场时可见；dirty 走确认链路）
    const closeBtn = document.createElement('button')
    closeBtn.type = 'button'
    closeBtn.className = EMBED_CARD_CLASS_NAMES.close
    const closeLabel = t('embed.closeEditor')
    closeBtn.setAttribute('aria-label', closeLabel)
    closeBtn.setAttribute('data-tooltip', closeLabel)
    closeBtn.innerHTML = CLOSE_ICON
    closeBtn.style.display = 'none'
    const openBtn = document.createElement('button')
    openBtn.type = 'button'
    openBtn.className = EMBED_CARD_CLASS_NAMES.open
    const openLabel = t('embed.openTarget')
    openBtn.setAttribute('aria-label', openLabel)
    openBtn.setAttribute('data-tooltip', openLabel)

    openBtn.innerHTML = OPEN_ICON
    const headerRight = document.createElement('span')
    headerRight.className = EMBED_CARD_CLASS_NAMES.headerActions
    headerRight.appendChild(saveBtn)
    headerRight.appendChild(modeBtn)
    headerRight.appendChild(closeBtn)
    headerRight.appendChild(openBtn)
    header.appendChild(titleEl)
    header.appendChild(headerRight)
    const scrollEl = document.createElement('div')
    scrollEl.className = EMBED_CARD_CLASS_NAMES.scroll
    scrollEl.style.maxHeight = `${this.context.maxHeightPx()}px`
    const stateEl = document.createElement('div')
    stateEl.className = EMBED_CARD_CLASS_NAMES.state
    const contentEl = createReadingContainer()
    // P2-04 内部 Live 编辑器容器（与 Reading 容器并列；默认隐藏）
    const liveEl = document.createElement('div')
    liveEl.className = EMBED_CARD_CLASS_NAMES.live
    liveEl.style.maxHeight = `${this.context.maxHeightPx()}px`
    liveEl.style.display = 'none'
    scrollEl.appendChild(contentEl)
    scrollEl.appendChild(liveEl)
    cardEl.appendChild(header)
    cardEl.appendChild(scrollEl)
    cardEl.appendChild(stateEl)
    const nativeStyles = belongsToNativeMarkdownBlock(el) ? mountNativeEmbedStyleBoundary(el) : null
    ;(nativeStyles?.root ?? el).appendChild(cardEl)
    if (onSelectSource) {
      // 悬停提示（tooltip 规格接管机制：data-tooltip 唯一承载——块级 HTML
      // host 同款惯例，无 cursor 改动不动样式契约）
      header.setAttribute('data-tooltip', t('embed.selectSource'))
      // 头部点击选中源码：无修饰左键且非按钮命中才触发。修饰键点击
      // 不劫持（widget ignoreEvent 使卡片内事件本就不入父编辑器，修饰键
      // 点击无额外行为、与改动前一致）；动作按钮各有既有处理。内容区
      // （scroll）不挂——点击内容不得影响父文档是引用视图红线
      header.addEventListener('click', (event) => {
        if (event.button !== 0 || event.shiftKey || event.ctrlKey ||
          event.altKey || event.metaKey) {
          return
        }
        if (event.target instanceof Element && event.target.closest('button') !== null) {
          return
        }
        onSelectSource()
      })
    }

    const handle: EmbedCardHandle = {
      entry,
      instanceId: `embed-${++this.seq}`,
      hostEl: el,
      cardEl,
      scrollEl,
      stateEl,
      contentEl,
      liveEl,
      modeBtn,
      saveBtn,
      closeBtn,
      pdfView: null,
      content: entry.content.mount({
        contentEl, scrollEl, strategy: 'virtual',
        openImagePopup,
        session: () => this.context.session(),
        send: (message) => this.context.send(message),
        codeHighlight: () => this.context.codeHighlight?.() ?? true,
        onEmbedBlockMounted: (block, target) => this.mountChildBlock(entry!, block, target),
        onEmbedBlockUnmounted: (block) => this.unmountBlock(block),
        // #659（T08）Reading 侧 callout 折叠翻转 → 内部 Live 在场时同步其
        // StateField（同实例 Live/阅读共享状态；effect 直驱零写回）
        onCalloutFoldChanged: (next) => this.pushCalloutFoldsToLive(entry!, next),
      }),
      display: 'loading',
      note: '',
      host,
    }
    // P2-09（#286）范围锁收窄：仅「来源父不在状态库」（防御——父实例已
    // 淘汰/释放的迟到挂载，无父可跟随、无来源授权）仍锁 Reading；浮窗根
    // 后代（P2-04/P2-06 曾整体锁定）与正文子卡一律解锁——直接父跟随、
    // 手动覆盖与逐层编辑按本票交付。模式按钮恢复 Tab 停留点。
    const parentEntry = source?.parentInstanceId !== undefined
      ? this.entryOfHostId(source.parentInstanceId)
      : undefined
    if (source?.parentInstanceId !== undefined && !parentEntry) {
      modeBtn.style.display = 'none'
      modeBtn.tabIndex = -1
      modeBtn.dataset['locked'] = '1' // refreshModeChrome 恢复分支的豁免标记
      entry.modeOverride = 'reading'
    }
    this.active.set(el, handle)
    if (nativeStyles) handle.content.onDispose(nativeStyles.dispose)
    this.heightObserver?.observe(cardEl)
    handle.content.onDispose(() => this.heightObserver?.unobserve(cardEl))
    handle.content.onDispose(() => handle.markdownPreview?.stop())

    // 引用正文只读：原生右键停在本卡，不让父 Live/Reading 按 A 的坐标
    // 打开写操作菜单；保留浏览器默认选字/复制菜单。
    handle.content.listen(cardEl, 'contextmenu', (event) => event.stopPropagation())
    // 卡片内交互域：点击不冒泡父容器委托（B 内链接按 B 解析）；悬停不
    // 叠加浮层（阻断 readingContainer 的 mouseover/mouseout 委托）
    handle.content.listen(contentEl, 'click', (event) => {
      event.stopPropagation() // 全部点击停在卡片域内（含 fm 按钮冒泡）
      this.handleContentClick(handle, event)
    })
    handle.content.listen(contentEl, 'mouseover', (event) => event.stopPropagation())
    handle.content.listen(contentEl, 'mouseout', (event) => event.stopPropagation())
    handle.content.listen(scrollEl, 'wheel', (event) => {
      // Chromium/VSCode 的嵌套滚动区到边界时不总会原生接续外层。
      // 只由命中的最内层处理；内层仍有余量时交给浏览器正常滚动。
      if ((event.target as HTMLElement).closest(`.${EMBED_CARD_CLASS_NAMES.scroll}`) !== scrollEl) return
      const delta = event.deltaY * (event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? scrollEl.clientHeight : 1)
      if (delta === 0 || (delta > 0 && scrollEl.scrollTop + scrollEl.clientHeight < scrollEl.scrollHeight - 1) ||
        (delta < 0 && scrollEl.scrollTop > 1)) return
      let outer = scrollEl.parentElement?.closest<HTMLElement>(`.${EMBED_CARD_CLASS_NAMES.scroll}`) ?? null
      while (outer) {
        const before = outer.scrollTop
        outer.scrollTop += delta
        if (outer.scrollTop !== before) {
          event.preventDefault()
          return
        }
        outer = outer.parentElement?.closest<HTMLElement>(`.${EMBED_CARD_CLASS_NAMES.scroll}`) ?? null
      }
    })

    // 右上角打开入口：按直接来源身份解析——递归子卡（parentInstanceId 链）
    // 与组件容器嵌入（explicitSourceDoc——评审 P2）带 sourceDocUri（宿主按
    // 直接来源文档解析相对路径，R-U02）；正文/浮窗根卡不带（与正文双链点击
    // 同语义，按面板文档解析）；打开不改写引用原文
    handle.content.listen(openBtn, 'click', (event) => {
      event.stopPropagation()
      const preview = handle.markdownPreview
      if (preview) {
        void Promise.resolve().then(() => {
          if (!preview.signal.aborted) return preview.registration.provider.open(preview.target)
        }).catch(error => {
          if (!preview.signal.aborted) preview.registration.reportFault(error)
        })
        return
      }
      const session = this.context.session()
      if (!session.sessionId || !session.docUri) {
        return
      }
      this.context.send({
        kind: 'wikilink.activate',
        sessionId: session.sessionId,
        docUri: session.docUri,
        target: targetOfInner(entry!.inner),
        srcStart: entry!.sourceStart,
        srcEnd: entry!.sourceEnd,
        ...((entry!.content.source.parentInstanceId !== undefined ||
              entry!.content.source.explicitSourceDoc === true)
          ? { sourceDocUri: entry!.content.source.sourceDocUri } : {}),
      })
    })
    // P2-04 内部模式切换（点击不冒泡父容器）；保存目标（同一出站通道）
    handle.content.listen(modeBtn, 'click', (event) => {
      event.stopPropagation()
      this.toggleMode(entry!)
    })
    handle.content.listen(saveBtn, 'click', (event) => {
      event.stopPropagation()
      this.saveLive(entry!)
    })
    // P2-05 显式关闭（点击不冒泡父容器；dirty 检查与三项模态在 manager）
    handle.content.listen(closeBtn, 'click', (event) => {
      event.stopPropagation()
      this.requestClose(entry!, 'close')
    })
    this.moveLiveDom(entry, handle)
    this.applyInternalDom(handle)
    this.refreshModeChrome(handle)

    if (entry.loaded) {
      // 重挂载：装载缓存直接渲染，恢复 fm/滚动状态（零新请求）
      this.applyLoaded(handle, entry.loaded)
    } else if (entry.lastReq !== null) {
      // 在途请求：显示 loading 等回包（双容器并存不重发——notifyResult
      // 对全部配对 handle 渲染）
      this.applyDisplay(handle, 'loading', t('embed.loading'))
    } else {
      this.requestLoad(handle)
    }
  }

  private mountChildBlock(parent: EmbedEntry, el: HTMLElement, target: RefLoadedContent): void {
    this.mountChildFrom(parent.hostId, parent.content.source.treeId ?? parent.hostId,
      parent.content.source.depth ?? 1, el, target, parent.content.source.readOnly === true)
  }

  /** 浮层根 B 与正文卡片共用同一子卡状态库、来源链和面板预算。 */
  mountPopupChild(parentInstanceId: string, el: HTMLElement, target: RefLoadedContent, readOnly = false): void {
    this.mountChildFrom(parentInstanceId, parentInstanceId, 1, el, target, readOnly)
  }

  // ---- P2-06（#283）悬停浮窗根引用的内部 Live 宿主 ----
  // 浮窗 DOM/头部 chrome/请求与订阅归 hoverPopup；目标编辑端口、内部模式
  // 状态机与显式关闭链路归本管理器（与正文嵌入同款 requestClose/save/
  // dirty 语义——票面「后续浮窗使用同一目标操作和结果」，不另造）。entry
  // 以引用位置语义键驻留状态库：跨开合记忆模式覆盖/选区/滚动/fm，LRU
  // 界内有效；浮窗内子卡（B 的嵌入）仍按 P2-04 范围锁 Reading——直接父
  // 跟随与逐层编辑属 P2-09。

  /** P2-06 浮窗根挂载参数（hoverPopup 组装 DOM 后注入） */
  mountPopupRoot(args: HoverPopupRootMountArgs): { session: HoverPopupRootSession; content: RefContentMount } {
    const key = args.key
    let entry = this.entries.get(key)
    if (!entry) {
      entry = {
        key,
        // P2-06 对外身份即语义键（watch/bind occurrence 与子卡 parentInstanceId
        // 同源）；P2-07 的 collapsed 键迁移不适用浮窗根（见 remapSources 跳过）
        hostId: key,
        collapsed: false,
        inner: args.inner,
        sourceStart: args.sourceStart,
        sourceEnd: args.sourceEnd,
        popupRoot: true,
        popupHost: null,
        modeOverride: null,
        live: null,
        pendingCloseIntent: null,
        liveSelection: null,
        pendingReadingRefresh: false,
        loaded: null,
        lastKnown: null,
        lastReq: null,
        healReqId: null,
        content: new RefContentInstance({
          panelDocUri: this.context.session().docUri ?? '',
          sourceDocUri: this.context.session().docUri ?? '',
          range: { start: args.sourceStart, end: args.sourceEnd },
          occurrence: key,
          depth: 1,
          treeId: key,
        }),
        watchedFsPath: null,
        addonSource: null,
        firstOutcome: null,
        watchLeaseId: null,
        parseBytes: 0,
        pdfPage: 0,
      }
      this.entries.set(key, entry)
      const owned = entry
      entry.content.onDispose(() => {
        owned.lastReq = null
        this.unwatchEntry(owned)
      })
    } else {
      this.touchEntry(entry) // LRU 触达（同位置重开 = 仍有效实例）
    }
    entry.popupRoot = true
    // 每次打开内容按当次请求装载（浮窗总重发 hover.request）；跨开合记忆
    // 的是模式覆盖/选区/滚动（entry.content 驻留），不缓存正文。fm 展开
    // 不在记忆清单——#220 既有契约「重新打开恢复折叠」保持（实例复用仅
    // 为滚动位置记忆，挂载时复位）
    entry.loaded = null
    entry.lastReq = null
    entry.healReqId = null
    entry.content.fmExpanded = false
    this.evictEntriesIfNeeded()
    entry.popupHost = {
      reloadContent: args.reloadContent,
      ...(args.onExplicitCloseSettled ? { onExplicitCloseSettled: args.onExplicitCloseSettled } : {}),
      ...(args.onExplicitCloseCanceled ? { onExplicitCloseCanceled: args.onExplicitCloseCanceled } : {}),
      ...(args.onLiveStateChanged ? { onLiveStateChanged: args.onLiveStateChanged } : {}),
    }
    const content = entry.content.mount({
      ...args.contentMount,
      // #659（T08）浮层根同款注入：Reading 侧折叠翻转同步内部 Live StateField
      onCalloutFoldChanged: (next) => this.pushCalloutFoldsToLive(entry, next),
    })
    const handle: EmbedCardHandle = {
      entry,
      instanceId: `hover-root-${++this.seq}`,
      hostEl: args.container,
      cardEl: args.container,
      scrollEl: args.scrollEl,
      stateEl: args.stateEl,
      contentEl: args.contentEl,
      liveEl: args.liveEl,
      modeBtn: args.modeBtn,
      saveBtn: args.saveBtn,
      closeBtn: args.closeBtn,
      pdfView: null,
      content,
      display: 'loading',
      note: '',
      host: 'hover',
      popupChrome: { dirtyClass: args.dirtyClass, actionsEl: args.headerActionsEl },
    }
    this.active.set(args.container, handle)
    // Chromium 单击已有选区内部时，click 到达时选区可能仍未折叠。
    let press: { x: number; y: number } | null = null
    content.listen(args.contentEl, 'mousedown', event => {
      press = { x: event.clientX, y: event.clientY }
    })
    content.listen(args.container, 'click', event => {
      const start = press
      press = null
      const target = event.target
      if (!(target instanceof Element) || event.defaultPrevented || event.button !== 0 ||
          event.ctrlKey || event.metaKey || event.shiftKey || event.altKey ||
          target.closest('a, button, input, select, textarea, summary, [role="button"], .vsidian-embed-card')) return
      const host = entry.popupHost
      if (!host || !entry.loaded || !isRefLoadedMarkdown(entry.loaded)) return
      if (host.temporaryCaret !== undefined) {
        if (args.liveEl.contains(target)) {
          host.pendingReturn = false
        } else if (!args.contentEl.contains(target)) {
          this.toggleMode(entry)
        }
        return
      }
      if (!args.contentEl.contains(target) || this.effectiveMode(entry) !== 'reading' ||
          (document.getSelection()?.isCollapsed === false &&
            (!start || start.x !== event.clientX || start.y !== event.clientY))) return
      const at = content.sourceCaretAt(event.clientX, event.clientY)
      if (at === null) return
      host.temporaryCaret = { at, inset: event.clientY - args.scrollEl.getBoundingClientRect().top, source: entry.loaded.text }
      this.applyInternalMode(entry)
    })
    this.refreshModeChrome(handle)
    return { session: this.popupRootSessionOf(entry), content }
  }

  /** 浮窗根会话实现（闭包持 entry；close 后各方法零操作/空值） */
  private popupRootSessionOf(entry: EmbedEntry): HoverPopupRootSession {
    return {
      effectiveMode: () => this.effectiveMode(entry),
      toggleMode: () => {
        if (this.isPopupRootOpen(entry)) {
          this.toggleMode(entry)
        }
      },
      save: () => this.saveLive(entry),
      requestClose: (intent) => this.requestClose(entry, intent ?? 'close'),
      contentLoaded: (loaded) => {
        if (!this.isPopupRootOpen(entry)) {
          return
        }
        // #340：text 载荷无内部 Live 语义（只读浮层不走根会话 Live 端口；
        // #341 接入嵌入文本视图时统一登记 entry 形态）
        if ('kind' in loaded) {
          return
        }
        entry.loaded = loaded
        entry.lastKnown = { fsPath: loaded.fsPath, version: loaded.version }
        this.touchEntry(entry)
        if (this.effectiveMode(entry) === 'live') {
          this.ensureLivePort(entry)
        }
      },
      markPendingReadingRefresh: () => {
        entry.pendingReadingRefresh = true
      },
      hasLivePort: () => this.isPopupRootOpen(entry) && !!entry.live?.portId,
      liveState: () => ({
        bound: this.isPopupRootOpen(entry) && !!entry.live?.portId,
        dirty: this.isPopupRootOpen(entry) && entry.live?.dirty === true,
        suspended: this.isPopupRootOpen(entry) && entry.live?.suspended === true,
      }),
      resistsNormalClose: () => {
        if (!this.isPopupRootOpen(entry)) {
          return false
        }
        const live = entry.live
        if (!live || live.status !== 'bound' || !live.portId) {
          return false
        }
        // Q18：dirty 才保活；Q12/Q18 补充——组合/在途输入与冲突暂停不按
        // 「B 干净」销毁（目标 dirty 与未提交输入分开观测）
        return live.dirty || live.suspended || live.instance?.hasPendingLocalInput() === true
      },
      isCloseDialogOpen: () => this.closeDialogBelongsTo(entry),
      close: () => {
        this.teardownLive(entry) // 选区保存 → 实例/图片销毁 → unbind → chrome 清场
        const handle = this.popupHostHandleOf(entry)
        if (handle) {
          this.active.delete(handle.hostEl)
          handle.content.dispose()
        }
        entry.popupHost = null
        entry.loaded = null
        entry.lastReq = null
      },
    }
  }

  /** 浮窗根的在场 handle（active 键 = 浮窗容器；未挂载 undefined） */
  private popupHostHandleOf(entry: EmbedEntry): EmbedCardHandle | undefined {
    for (const handle of this.active.values()) {
      if (handle.entry === entry && handle.host === 'hover') {
        return handle
      }
    }
    return undefined
  }

  /** 浮窗根是否在场挂载（未开/已关的驻留 entry 不建端口、不触达 DOM） */
  private isPopupRootOpen(entry: EmbedEntry): boolean {
    return this.popupHostHandleOf(entry) !== undefined
  }

  private mountChildFrom(parentKey: string, treeId: string, parentDepth: number,
    el: HTMLElement, target: RefLoadedContent, readOnly = false): void {
    const inner = el.dataset['vsidianEmbedInner']
    if (inner === undefined) return
    const start = Number(el.dataset['vsidianSrcStart'] ?? -1)
    const end = Number(el.dataset['vsidianSrcEnd'] ?? -1)
    if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start) return
    const source: RefSourceContext = {
      panelDocUri: this.context.session().docUri ?? '',
      sourceDocUri: target.fsPath,
      range: { start, end },
      occurrence: `${parentKey}/${start}::${inner}`,
      parentInstanceId: parentKey,
      depth: (target.depth ?? parentDepth) + 1,
      treeId,
      ...(readOnly ? { readOnly: true } : {}),
    }
    this.mountCardInto(el, inner, start, end, 'reading', source)
  }

  /** 宿主卸载钩子（Reading 块卸载 / Live widget destroy）：保存状态、释放
   *  B 视图与资源管理器（实例状态保留在 entry 状态库）。#246 混排宿主
   *  （块内提升产物）随所属块卸载——先于块根处理（宿主走同一 active
   *  配对路径，重复调用幂等）。P2-04：编辑器 DOM 随 handle 卸载移动到
   *  并存 handle 或随最后一个 handle 销毁端口（「可见才创建」的回收侧）。 */
  unmountBlock(el: HTMLElement): void {
    for (const host of promotedHostsOf(el)) {
      this.unmountBlock(host)
    }
    const handle = this.active.get(el)
    if (!handle) {
      return
    }
    if (handle.host === 'hover') {
      return // P2-06 浮窗根 handle 只经 session.close 卸载（浮窗生命周期）
    }
    this.active.delete(el)
    handle.content.dispose()
    const remaining = [...this.active.values()].filter((h) => h.entry === handle.entry)
    const live = handle.entry.live
    if (remaining.length > 0) this.moveLiveDom(handle.entry)
    if (handle.entry.content.source.parentInstanceId !== undefined && remaining.length === 0) {
      // 子实例仅随父块在场；回收后保留 occurrence 滚动状态，但释放授权
      // 与旧正文。重挂重新读当前父版本，不复活已退订的缓存快照。
      handle.entry.loaded = null
      handle.entry.lastReq = null
      this.unwatchEntry(handle.entry)
      this.budget.release(handle.entry.hostId)
    } else if (remaining.length > 0 && handle.entry.loaded && handle.entry.parseBytes > 0) {
      this.budget.attachContent(handle.entry.hostId,
        this.dataKey(handle.entry, handle.entry.loaded), handle.entry.parseBytes * remaining.length)
    }
    if (remaining.length === 0 && live) {
      // 最后一个宿主卸载（离屏）：销毁编辑器并释放端口（occurrence 会话
      // 记忆保留——模式覆盖与选区）
      this.teardownLive(handle.entry)
    }
    el.textContent = '' // 卡片 DOM（含 B 内容全量块）随宿主卸载丢弃
  }

  /**
   * T06（#545）组件容器挂载的整组释放：卸载宿主卡片并**彻底终结该 entry**
   * （订阅 unwatch、预算释放、内容实例 dispose、pending 首结局作废）。
   * 与正文/浮窗嵌入的「卸载驻留」语义不同：组件自有挂载不驻留状态库——
   * 释放后重挂同一 occurrence 是全新实例，不复活旧缓存/滚动/订阅。幂等。
   */
  releaseEmbedMount(hostEl: HTMLElement): void {
    const handle = this.active.get(hostEl)
    if (!handle) {
      return
    }
    const entry = handle.entry
    // pending 首结局作废：释放路径先摘回调，迟到回包不再兑现（运行时已按
    // view-disposed 终结其 promise）
    entry.firstOutcome = null
    this.unmountBlock(hostEl)
    this.entries.delete(entry.key)
    this.unwatchEntry(entry)
    this.budget.release(entry.hostId)
    entry.content.dispose()
  }

  /** hover.result 路由（syncController 转发）：按 entry.lastReq 配对——
   *  同一 entry 的全部在场 handle（Reading 块与 Live widget 双容器并存）
   *  逐个渲染（先收集后应用：applyResult/applyError 会清空共享的 lastReq，
   *  边清边配对会漏掉同 entry 的其余容器）；已卸载的迟到回包写入缓存供
   *  重挂使用。#224 版本仲裁（P1-2 改 per-entry）：新鲜度参照 = 全库同目标
   *  已知最新版本（loaded + lastKnown——后者在 changed 失效清 loaded 后
   *  仍持有版本）；回包版本低于参照时**按命中 entry 丢弃并清其 lastReq 后
   *  自愈重发一次**（原全局早退会把同目标其他 entry 的首载回包一并丢弃且
   *  无重试，lastReq 悬挂 → 永久卡 loading；宿主读取缓存按目标失效，重发
   *  读到当前内容，版本单调保证收敛不循环——请求代次守卫之外的第二道
   *  防线） */
  notifyResult(message: HoverPreviewResult): boolean {
    let reference: number | null = null
    if (message.ok) {
      for (const other of this.entries.values()) {
        if (other.loaded !== null && other.loaded.fsPath === message.target.fsPath) {
          reference = Math.max(reference ?? 0, other.loaded.version)
        }
        if (other.lastKnown !== null && other.lastKnown.fsPath === message.target.fsPath) {
          reference = Math.max(reference ?? 0, other.lastKnown.version)
        }
        if (other.live?.fsPath === message.target.fsPath) {
          reference = Math.max(reference ?? 0, other.live.lastSeenVersion)
        }
      }
    }
    const stale = message.ok && reference !== null && message.version < reference
    const matched: EmbedCardHandle[] = []
    const matchedEntries = new Set<EmbedEntry>()
    for (const handle of this.active.values()) {
      if (handle.entry.lastReq !== null &&
          handle.entry.lastReq.instanceId === message.instanceId &&
          handle.entry.lastReq.reqId === message.reqId) {
        matched.push(handle)
        matchedEntries.add(handle.entry)
      }
    }
    if (matchedEntries.size > 0) {
      for (const entry of matchedEntries) {
        const previewOnly = entry.lastReq?.previewOnly === true
        if (stale && entry.healReqId !== message.reqId) {
          if (message.ok) releaseRefSourceLease(this.context, message.sourceLeaseId)
          // 过期回包按 entry 丢弃：清在途配对并自愈重发一次（有已渲染内容
          // 时静默——不闪 loading；首载无内容则如实 loading）。heal 回包若
          // 仍过期（版本谱系断点）走下方终态落地，不无限重发
          entry.lastReq = null
          const first = matched.find((h) => h.entry === entry)!
          this.requestLoad(first, {
            silent: matched.some((h) => h.entry === entry && h.display === 'content'),
            heal: true,
            reload: true,
            previewOnly,
          })
          continue
        }
        if ((entry.live || entry.pendingMarkdownPreview || previewOnly) && (stale || !message.ok)) {
          // 预览重读不是结束编辑：读取失败或仍过期时保留当前现场和待刷新意图。
          if (message.ok) releaseRefSourceLease(this.context, message.sourceLeaseId)
          entry.lastReq = null
          entry.pendingReadingRefresh = true
          continue
        }
        for (const handle of matched) {
          if (handle.entry !== entry) {
            continue
          }
          if (message.ok) {
            this.applyResult(handle, message, previewOnly)
          } else {
            this.applyError(handle, message.reason, message.anchor, message.anchorDetail)
          }
        }
      }
      return true
    }
    // 卸载后在途：同配对写入缓存（重挂直接用）；过期回包只清 lastReq
    //（缓存不得写入旧版本——重挂会绕过仲裁直接渲染）。
    // #333：类型化装载入口分派——kind 与载荷不匹配不缓存（不可应用载荷
    // 复用会绕过宿主修复），仅清配对并释放租约
    const okMessage = message.ok ? message : null
    for (const entry of this.entries.values()) {
      if (entry.lastReq !== null &&
          entry.lastReq.instanceId === message.instanceId &&
          entry.lastReq.reqId === message.reqId) {
        // #336：image 载荷对卡片路径不可应用（嵌入卡片结构上不发图片请求
        // ——图片嵌入在装饰/渲染层分流图片管线；此处为防御性第二道防线）。
        // #341：text 载荷接入卡片装载（窗口正文 + 导航字段）；#338：pdf
        // 载荷可缓存（重挂直接侧挂 PDF 视图，零新请求）；其余不可应用
        // 形态（web）仍按不可应用处理
        const converted = !stale && okMessage !== null ? refLoadedContentOfResult(okMessage) : null
        const loaded = converted !== null && (isRefLoadedMarkdown(converted) || isTextLoaded(converted) || isRefLoadedPdf(converted)) ? converted : null
        if (loaded !== null && okMessage !== null) {
          entry.loaded = loaded
          entry.lastKnown = { fsPath: okMessage.target.fsPath, version: okMessage.version }
          this.watchEntry(entry, okMessage.sourceLeaseId)
        }
        entry.lastReq = null
        if (loaded === null && okMessage !== null) releaseRefSourceLease(this.context, okMessage.sourceLeaseId)
        return true
      }
    }
    return false
  }

  /** image.result 路由（A 面板广播的直发回包）：只作用于在场卡片的 Reading
   *  内容管理器（reqId 由各管理器自守卫）。
   *  P2-11：内部 Live 实例的管理器不在此投递——其请求经目标端口出站，
   *  回包经 refEdit.push 信封定向（notifyPush）；两侧 reqId 空间独立，若
   *  广播投递会在撞号时把 A 的解析结果错插进 B 的槽位（错图） */
  notifyImageResult(msg: { reqId: number; ok: boolean; src?: string; reason?: string }): void {
    for (const handle of this.active.values()) {
      handle.content.notifyImageResult(msg)
    }
  }

  /**
   * #341（P3-09）text token 分层推送路由（syncController 转发 hover.tokens）：
   * 按在场 handle 的内容挂载配对（instanceId = occurrence/hostId；版本与
   * 当前 target 比对在 RefContentMount.applyTextTokens——迟到/过期 token
   * 不覆盖新正文，释放后的挂载拒绝）。任一挂载消费即返回 true（消息非
   * 本管理器消费时返回 false——syncController 据此观测，不发回执）。
   */
  notifyTokens(message: {
    instanceId: string
    reqId: number
    ok: boolean
    layer?: 'textmate' | 'semantic'
    version?: number
    colors?: string[]
    tokens?: number[]
  }): boolean {
    let consumed = false
    for (const handle of this.active.values()) {
      if (handle.content.applyTextTokens(message)) {
        consumed = true
      }
    }
    return consumed
  }

  /**
   * #341（P3-09）外观代次广播路由（appearance.changed——主题/颜色自定义/
   * 语言字体设置/扩展清单变化）：在场 text 嵌入卡静默重载（正文载荷含
   * 语言级字体，token 随 render 重取；重载带 anchorOptional——已打开视图
   * 的窗口与定位合法钳制）。Markdown 卡不重载（CSS 变量自带跟随）。
   */
  notifyAppearanceChanged(): void {
    for (const entry of [...this.entries.values()]) {
      if (!isTextLoaded(entry.loaded) || entry.live) {
        continue // 非 text 装载；Live 在场时 Reading 侧不重载（P2-04 语义——
        // text 无端口，实际不可达，防御性排除）
      }
      const first = [...this.active.values()].find((h) => h.entry === entry)
      if (first) {
        this.requestLoad(first, { silent: true, reload: true })
      }
    }
  }

  /**
   * #224 目标失效推送路由（syncController 转发 hover.invalidated）：命中
   * loaded 目标的全部 entry（同目标多实例一致处理）。
   * - changed：清 loaded（重挂路径重载）+ 在场 handle 静默重发请求（不闪
   *   loading——旧内容保留到新回包重建，滚动位置先保存在场值）。
   * - deleted：撤下内容（清 loaded 与 B 视图 DOM、not-found 分态就地呈现）
   *   ，不无限保留旧内容；订阅保持（恢复 changed 推送可重载）。
   * - stale：读取失败分态（read-failed 文案；权限/断连不等同删除）。
   * fm 展开与滚动状态保留在 entry（有效实例状态不因失效重置）。
   */
  notifyInvalidated(message: {
    fsPath: string
    status: 'changed' | 'deleted' | 'stale'
    generation: number
  }): void {
    // P1-2（review 修复）首载在途前置处理：lastReq 在途但 loaded 与
    // watchedFsPath 皆空的 entry 拿不到下方目标匹配（目标身份要等回包才可
    // 知）——原实现被「未 watch 即 skip」排除，在途回包可能是变更前旧内容
    // 且无重发。失效推送到达时无条件重发一次（幂等读取；新 reqId 覆盖
    // lastReq，旧回包按配对守卫自然丢弃——与本次失效目标无关的在途首载
    // 顶多多一次等价读取）；卸载在途只清 lastReq（重挂路径重载）。
    for (const entry of [...this.entries.values()]) {
      if (entry.lastReq === null || entry.loaded !== null || entry.watchedFsPath !== null) {
        continue
      }
      entry.lastReq = null
      const first = [...this.active.values()].find((h) => h.entry === entry)
      if (first) {
        this.requestLoad(first)
      }
    }
    for (const entry of [...this.entries.values()]) {
      // 目标匹配：装载在场的按 loaded，deleted 已清 loaded 的按订阅记录
      //（watchedFsPath——恢复 changed 推送仍能命中）
      const entryTarget = entry.loaded?.fsPath ?? entry.watchedFsPath
      if (entryTarget !== message.fsPath || entry.watchedFsPath === null) {
        continue
      }
      // P2-04：Live 在场时 Reading 侧不重载——目标变更经端口增量推送驱动
      // 编辑器（B 会话广播），Reading 缓存延迟到切回时静默重载（目标删除
      // 也一样：B 的 TextDocument 驻留，编辑会话继续）
      if (entry.live) {
        entry.pendingReadingRefresh = true
        // 预览接管可在编辑器仍在场时读取新快照。新失效要替换这笔在途读取。
        if (entry.lastReq !== null) this.restoreReadingDisplay(entry, entry.lastReq.previewOnly)
        else if (entry.pendingMarkdownPreview) this.refreshMarkdownPreviews({ added: true, entry })
        continue
      }
      // 在场滚动位置先保存（重建后恢复；离屏 entry 保留旧值）
      for (const handle of this.active.values()) {
        if (handle.entry === entry && handle.pdfView !== null && handle.pdfView.probe().page > 0) {
          // #338 PDF：浏览位置按当前可见页保存（重载后合法钳制恢复）
          entry.pdfPage = handle.pdfView.probe().page
        }
        if (handle.entry === entry && handle.scrollEl.scrollTop > 0) {
          entry.content.scrollTop = handle.scrollEl.scrollTop
        }
      }
      entry.loaded = null
      entry.lastReq = null
      if (message.status !== 'changed') this.budget.clearContent(entry.hostId)
      const handles = [...this.active.values()].filter((h) => h.entry === entry)
      if (message.status === 'changed') {
        // 每 entry 单笔重发（lastReq 是 entry 级共享——同 entry 的双容器
        // handle 不重复请求，回包对全部配对 handle 渲染，与首载同构）。
        // P2-03：已打开实例的重载带 anchorOptional（锚点缺失不切错误页）
        const first = handles[0]
        if (first) {
          this.requestLoad(first, { silent: true, reload: true })
        }
        this.touchEntry(entry) // 刷新中仍是有效实例
      } else {
        const note = refErrorText(
          message.status === 'deleted' ? 'not-found' : 'read-failed',
          targetOfInner(entry.inner),
        )
        for (const handle of handles) {
          handle.content.clear()
          handle.contentEl.textContent = '' // 旧内容撤下（防 display 反转闪现）
          // #338 PDF：旧页一并撤下（不冒充在场内容；视图保留待恢复重载）
          handle.pdfView?.discardContent()
          this.applyDisplay(handle, 'error', note, message.status === 'deleted' ? 'not-found' : 'read-failed')
        }
      }
    }
  }

  /** 宿主拒绝订阅时撤下已送达正文，避免留下无法刷新的在场快照。 */
  notifyWatchRejected(message: { fsPath: string; instanceId: string; reason: 'capacity' | 'source'; sourceLeaseId?: string }): void {
    // instanceId 为 hostId（P2-07 对外身份统一）——宿主 pin/拒绝按它配对
    const entry = this.entryOfHostId(message.instanceId)
    if (!entry || entry.watchedFsPath !== message.fsPath ||
      (message.sourceLeaseId !== undefined && entry.watchLeaseId !== message.sourceLeaseId)) return
    entry.loaded = null
    entry.lastReq = null
    this.unwatchEntry(entry)
    this.budget.release(entry.hostId)
    const note = t(message.reason === 'capacity' ? 'hover.errorWatchCapacity' : 'hover.errorSourceExpired')
    for (const handle of this.active.values()) {
      if (handle.entry !== entry) continue
      handle.content.clear()
      // #338 PDF：页塔与画布一并撤下（与 deleted/stale 失效路径同款——
      // watch 被拒后旧页不冒充在场内容；视图骨架保留待后续装载复用）
      handle.pdfView?.discardContent()
      this.applyDisplay(handle, 'error', note, message.reason === 'capacity' ? 'budget' : 'source-expired')
    }
  }

  /** image.invalidate 路由：全部在场 B 管理器按 srcs 失效重发 */
  notifyImageInvalidate(srcs: readonly string[]): void {
    for (const handle of this.active.values()) {
      handle.content.invalidateImages(srcs)
    }
  }

  /** 手动刷新（refresh.invalidated）：全部在场 B 管理器全量失效重挂 */
  invalidateImages(): void {
    for (const handle of this.active.values()) {
      handle.content.invalidateImages()
    }
  }

  /** 限高设置热更（settings.snapshot / settings.changed）：遍历在场卡片 */
  setMaxHeight(px: number): void {
    for (const handle of this.active.values()) {
      handle.scrollEl.style.maxHeight = `${px}px`
      handle.liveEl.style.maxHeight = `${px}px`
    }
  }

  /** 设置即时生效：缩小时撤销深层来源与正文，放大时重试深度占位。 */
  setMaxDepth(depth: number): void {
    const handles = [...this.active.values()].sort((a, b) =>
      (b.entry.content.source.depth ?? 1) - (a.entry.content.source.depth ?? 1))
    for (const handle of handles) {
      const level = handle.entry.content.source.depth ?? 1
      if (level > depth) {
        handle.entry.lastReq = null
        handle.entry.loaded = null
        handle.content.clear()
        this.unwatchEntry(handle.entry)
        this.budget.release(handle.entry.hostId)
        this.applyDisplay(handle, 'error', t('hover.errorDepth'), 'depth')
      } else if (handle.display === 'error' && handle.note === t('hover.errorDepth') &&
        handle.entry.lastReq === null && handle.entry.loaded === null) {
        this.requestLoad(handle)
      }
    }
  }

  // ---- P2-04（#281）内部模式状态机与目标编辑端口 ----

  /** P2-07（#284）嵌入实例键迁移：A 的事务使嵌入区间平移时，把根级 entry
   *  的状态库键与源区间迁移到新坐标（widget 随后按新坐标重挂，mountCardInto
   *  命中迁移后的 entry——装载缓存、内部 Live 端口、选区与 fm/滚动状态全
   *  保持）。独占行因键取行首本就少漂移，混排/列表/引用容器的键取嵌入精确
   *  区间——前后文打字每键平移，不迁移即卡片重载 + 端口销毁重建风暴。
   *  只迁移根级 entry（子卡坐标在直接父 B 的全文坐标空间，A 的事务不可
   *  映射）；坍缩（嵌入被改写残缺、区间倒挂）不迁移——死键留给 LRU 淘汰。
   *  P2-08（#285）重定位分支：区间被整段覆盖重写（mapPos 倒挂）时，若插入
   *  文本逐字保留嵌入源文（表格行列结构编辑的保文本搬运——列/行移动等，
   *  由 mainDocChangeFilter 的存活检查放行），迁移到插入文本内的命中位
   *  （claimed 占位使同覆盖变更内多枚同源文实例按文档序分配）；源文不存
   *  在才是真删除——冻结死键（原位恢复如 undo/删表回填仍命中缓存）。
   *  #320 扫描预算超限与未命中同待遇：冻结死键（存活无法判定 ≠ 已删，
   *  安全退化）；filter 侧超限放行不拦，两侧口径见 relocatedInterval。
   *  doc 缺省（既有单测直驱）时不做重定位判定，保持 P2-07 纯 mapPos 语义。
   *  调用时序契约：须在 docView 更新（widget toDOM）前——生产经
   *  appendTransaction 装配（被 changeFilter 拒绝的事务不会到达，天然免除
   *  「取消的事务已迁移」错配）。 */
  remapSources(changes: ChangeSet, doc?: Text): void {
    if (this.entries.size === 0) {
      return
    }
    const moves: Array<{ entry: EmbedEntry; newKey: string; start: number; end: number }> = []
    /** 本轮待应用的新键（应用前 entries 未更新——mapPos 路径与重定位路径
     *  之间的撞键守卫） */
    const pendingKeys = new Set<string>()
    /** 重定位占位（同覆盖变更内多枚同源文 entry 按文档序分配命中位） */
    const claimed: Array<{ start: number; end: number }> = []
    /** 坍缩候选（区间倒挂）先收集，按 sourceStart 升序做重定位分配 */
    const collapseCandidates: EmbedEntry[] = []
    for (const entry of this.entries.values()) {
      if (entry.popupRoot) {
        continue // 浮窗根（P2-06）：语义键非文本位键，不随事务迁移；失效由
        // 浮窗自身的 watch/occurrence 生命周期管理
      }
      if (entry.content.source.parentInstanceId !== undefined || entry.collapsed) {
        continue // 子卡：坐标属父 B 全文空间；坍缩死键：不再平移（原位恢复
        // 才命中缓存——删表回填/undo 的坐标语义；漂移后重挂按新实例装载）
      }
      const start = changes.mapPos(entry.sourceStart, 1)
      const end = changes.mapPos(entry.sourceEnd, -1)
      if (start === entry.sourceStart && end === entry.sourceEnd) {
        continue
      }
      if (end <= start) {
        collapseCandidates.push(entry)
        continue
      }
      const newKey = `${start}::${entry.inner}`
      // 键只含起点和原 inner。确认文件或撤销仅改变终点时也要迁移区间，
      // 否则缓存卡片仍握着旧终点，下一次短文档上的 mapPos 会越界。
      if (newKey === entry.key) {
        entry.sourceEnd = end
        entry.content.source.range = { start, end }
        continue
      }
      if (this.entries.has(newKey) || pendingKeys.has(newKey)) {
        continue // 防御：撞键（理论不可达）放弃迁移，保持现状语义
      }
      pendingKeys.add(newKey)
      moves.push({ entry, newKey, start, end })
    }
    collapseCandidates.sort((a, b) => a.sourceStart - b.sourceStart)
    for (const entry of collapseCandidates) {
      const moved = doc
        ? relocatedInterval(doc, changes, entry.sourceStart, entry.sourceEnd, claimed)
        : null
      if (!moved || moved === 'over-budget') {
        // 真实删除/改写（源文不存活），或 #320 扫描预算超限（存活无法判定，
        // 与未命中同待遇——安全退化）：键冻结在原坐标，后续事务不再平移，
        // undo/删表回填仍命中缓存
        entry.collapsed = true
        continue
      }
      const newKey = `${moved.start}::${entry.inner}`
      if (this.entries.has(newKey) || pendingKeys.has(newKey)) {
        entry.collapsed = true // 撞键防御：冻结（新位置已有实例，重挂按新实例装载）
        continue
      }
      pendingKeys.add(newKey)
      claimed.push(moved)
      moves.push({ entry, newKey, start: moved.start, end: moved.end })
    }
    for (const { entry, newKey, start, end } of moves) {
      this.entries.delete(entry.key)
      entry.key = newKey
      entry.sourceStart = start
      entry.sourceEnd = end
      entry.content.source.range = { start, end }
      this.entries.set(newKey, entry)
    }
  }

  /** P2-09 递归补齐（review-loops B-1）：B 自身事务使其内孙卡区间平移时，
   *  迁移孙卡的状态库键与源区间（occurrence 键 = `${直接父 hostId}/${start}::
   *  ${inner}`）——widget 随后按新坐标重挂即命中迁移实例，装载缓存/内部
   *  Live 端口/编辑现场保持。机制与根级 remapSources（P2-07）同构，坐标
   *  空间为直接父 B 的全文（A 的事务不经过此路径——根级键由 remapSources
   *  负责，两层互不重叠）。坍缩（孙卡引用在 B 内被改写/删除，区间倒挂）
   *  冻结死键留给 LRU 淘汰；保文本重定位判定不接（B 内表格重写孙卡行走
   *  重载装载的退化，语义安全）。经 createLiveInstance 的
   *  remapLiveEmbeds 装配（B 实例接受的变更，docView 更新前执行）。 */
  remapChildSources(parentHostId: string, changes: ChangeSet): void {
    if (this.entries.size === 0) {
      return
    }
    const moves: Array<{ entry: EmbedEntry; newKey: string; start: number; end: number }> = []
    const pendingKeys = new Set<string>()
    for (const entry of this.entries.values()) {
      if (entry.popupRoot || entry.collapsed ||
          entry.content.source.parentInstanceId !== parentHostId) {
        continue // 浮窗根非坐标键；冻结死键不再平移；只动本实例的直接子卡
      }
      if (entry.sourceEnd > changes.length) {
        // 坐标域防御：孙卡区间不在该事务的定义域（实例初始化的空文档
        // 全文装载——孙卡 entry 常先于实例存在：Reading 侧块升级先建键，
        // Live 实例后建）。装载后区间以既有键对位（全文即其坐标系），
        // 无从也无需迁移
        continue
      }
      const start = changes.mapPos(entry.sourceStart, 1)
      const end = changes.mapPos(entry.sourceEnd, -1)
      if (start === entry.sourceStart && end === entry.sourceEnd) {
        continue
      }
      if (end <= start) {
        entry.collapsed = true // 真删除/改写：键冻结原坐标（undo 回填仍命中缓存）
        continue
      }
      const newKey = `${parentHostId}/${start}::${entry.inner}`
      // 键只含起点和原 inner。确认文件或撤销仅改变终点时也要迁移区间，
      // 否则缓存卡片仍握着旧终点，下一次短文档上的 mapPos 会越界。
      if (newKey === entry.key) {
        entry.sourceEnd = end
        entry.content.source.range = { start, end }
        continue
      }
      if (this.entries.has(newKey) || pendingKeys.has(newKey)) {
        continue // 防御：撞键放弃迁移，保持现状语义
      }
      pendingKeys.add(newKey)
      moves.push({ entry, newKey, start, end })
    }
    for (const { entry, newKey, start, end } of moves) {
      this.entries.delete(entry.key)
      entry.key = newKey
      entry.sourceStart = start
      entry.sourceEnd = end
      entry.content.source.range = { start, end }
      this.entries.set(newKey, entry)
    }
  }

  /** 生效内部模式：手动覆盖优先；缺省跟随直接父视图（根级嵌入取根面板
   *  模式，子卡取直接父嵌入的内部模式——Q19 语义）。#341（P3-09）：text
   *  装载恒 reading——只读文本不建编辑端口，父模式/覆盖/父切换均不改变
   *  （「父文档模式改变不使 PDF／图片／文本／网页可写」的规格口径） */
  private effectiveMode(entry: EmbedEntry): 'reading' | 'live' {
    if (entry.content.source.readOnly || entry.markdownPreview || isTextLoaded(entry.loaded)) {
      return 'reading'
    }
    if (entry.popupHost?.temporaryCaret !== undefined) return 'live'
    if (entry.modeOverride) {
      return entry.modeOverride
    }
    if (entry.popupRoot) return 'reading'
    const parentId = entry.content.source.parentInstanceId
    if (parentId === undefined) {
      return this.context.parentMode?.() ?? 'reading'
    }
    const parent = this.entryOfHostId(parentId)
    return parent ? this.effectiveMode(parent) : this.context.parentMode?.() ?? 'reading'
  }

  /** 手动切换内部模式（头部按钮 / 焦点嵌入的键位入口）：按 occurrence 记
   *  忆，父模式切换不回滚。#341：text 装载零操作（只读边界——按钮已在
   *  refreshModeChrome 隐藏，此处为调用面防御） */
  private toggleMode(entry: EmbedEntry): void {
    if (entry.content.source.readOnly || entry.markdownPreview || isTextLoaded(entry.loaded)) {
      return
    }
    const host = entry.popupHost
    if (host && this.effectiveMode(entry) === 'live') {
      if (entry.live?.suspended || entry.pendingCloseIntent || this.closePendingQuery?.entry === entry ||
          this.closeDialogBelongsTo(entry)) return
      if (entry.live?.instance?.hasPendingLocalInput()) {
        host.pendingReturn = true
        return
      }
      if (host.temporaryCaret !== undefined) {
        host.temporaryCaret = undefined
        this.applyInternalMode(entry)
        return
      }
    }
    entry.modeOverride = this.effectiveMode(entry) === 'live' ? 'reading' : 'live'
    this.applyInternalMode(entry)
  }

  /** 模式施加与级联：本 entry 的 DOM 显隐与端口增删；无覆盖的子卡跟随
   *  直接父（递归——子树模式继承）。幂等：同态重复调用无副作用 */
  private applyInternalMode(entry: EmbedEntry): void {
    const mode = this.effectiveMode(entry)
    const handles = [...this.active.values()].filter((h) => h.entry === entry)
    const popup = entry.popupHost
    const view = popup && mode === 'reading' ? entry.live?.instance?.getView() : null
    const pair = popup?.scrollPair
    const samePosition = pair && view && (entry.live?.initialLocation === 'pending' ||
      (pair.version === entry.live?.lastSeenVersion && (pair.liveTop === undefined || pair.liveTop === view.scrollDOM.scrollTop)))
    const position = samePosition ? { scrollTop: pair.readingTop } : popupLiveTop(view)
    const snapshot = entry.live?.initialLocation === 'pending' ? undefined : view?.scrollSnapshot()
    for (const handle of handles) {
      if (popup && mode === 'live' && entry.loaded && !entry.live && handle.scrollEl.clientHeight > 0) {
        const readingTop = handle.scrollEl.scrollTop
        const reuse = pair && pair.readingTop === readingTop && pair.version === entry.loaded.version && !popup.temporaryCaret
        popup.scrollPair = { readingTop, version: entry.loaded.version, snapshot: reuse ? pair.snapshot : undefined }
        if (!popup.temporaryCaret) {
          popup.viewport = scrollEdge(handle.scrollEl) ?? handle.content.readingTop() ?? undefined
        }
      }
      this.applyInternalDom(handle, mode)
      this.refreshModeChrome(handle)
    }
    if (mode === 'live') {
      if (entry.loaded) {
        this.ensureLivePort(entry)
      }
      // 未装载：等待装载完成（applyLoaded 的 Live 分支再绑定）
    } else if (entry.live) {
      // 编辑确认可能早于订阅失效通知；不能把过期的阅读快照留在浮窗里。
      if (popup && entry.loaded && entry.live.lastSeenVersion > entry.loaded.version) {
        entry.pendingReadingRefresh = true
      }
      this.teardownLive(entry)
      if (popup) this.refreshLiveChrome(entry)
      const handle = handles[0]
      if (popup && handle && position !== null) {
        handle.content.restoreReadingTop(position)
        popup.scrollPair = entry.loaded && !entry.pendingReadingRefresh
          ? { version: entry.loaded.version, readingTop: handle.scrollEl.scrollTop, snapshot }
          : undefined
      }
      this.restoreReadingDisplay(entry)
    }
    for (const child of this.entries.values()) {
      if (child.content.source.parentInstanceId === entry.hostId && !child.modeOverride) {
        this.applyInternalMode(child)
      }
    }
  }

  /** 根面板模式切换时，无覆盖的嵌入逐层跟随；保留的 Live 编辑器随当前祖先容器迁移。 */
  notifyParentModeChanged(): void {
    for (const entry of this.entries.values()) {
      if (entry.content.source.parentInstanceId === undefined && !entry.modeOverride) {
        this.applyInternalMode(entry)
      }
    }
    for (const entry of this.entries.values()) this.moveLiveDom(entry)
  }

  /** 根面板换模式时父卡的两份壳可以各有同模式子卡。沿当前祖先链选容器，
   *  而不是取第一个 host 匹配的壳；模式通知早于显隐变更，不能读 DOM 可见性。 */
  private liveHomeOf(entry: EmbedEntry, mounting?: EmbedCardHandle): EmbedCardHandle | undefined {
    const parentId = entry.content.source.parentInstanceId
    const parent = parentId === undefined ? undefined : this.entryOfHostId(parentId)
    const mode = parent ? this.effectiveMode(parent) : this.context.parentMode?.() ?? 'reading'
    const parentHome = parent && this.liveHomeOf(parent)
    const branch = parentHome && (mode === 'live' ? parentHome.liveEl : parentHome.contentEl)
    // 虚拟块可以在插入 DOM 前挂载。当前链还没挂好时，仍保留一个可移交的宿主。
    let fallback = mounting
    for (const handle of this.active.values()) {
      if (handle.entry !== entry) continue
      if (handle.host === mode && (!parent || branch?.contains(handle.hostEl))) return handle
      if (!fallback || (fallback.host !== mode && handle.host === mode)) fallback = handle
    }
    return fallback
  }

  private moveLiveDom(entry: EmbedEntry, mounting?: EmbedCardHandle): void {
    const view = entry.live?.instance?.getView()
    if (!view) return
    const handle = this.liveHomeOf(entry, mounting)
    if (handle && !handle.liveEl.contains(view.dom)) {
      handle.liveEl.appendChild(view.dom)
      this.applyInternalDom(handle)
    }
  }

  /** 句柄级内容显隐：Live 态显示编辑器容器（实例已建）并隐藏 Reading
   *  容器；Reading 态反转。mode 传入避免递归重算。#338：pdf 装载的
   *  entry 两容器均让位给 PDF 视图（挂卡片滚动区内，与容器并列）——
   *  只读内容无编辑语义，恒不进 Live 呈现 */
  private applyInternalDom(handle: EmbedCardHandle, mode = this.effectiveMode(handle.entry)): void {
    const pdfLoaded = isRefLoadedPdf(handle.entry.loaded ?? undefined)
    const liveOn = !pdfLoaded && mode === 'live' && handle.entry.live?.instance != null
    handle.contentEl.style.display = liveOn || pdfLoaded ? 'none' : ''
    handle.liveEl.style.display = liveOn ? '' : 'none'
  }

  /** 切回 Reading 的内容恢复：目标失效过（Live 期间挂起）或无缓存时静默
   *  重载；否则从装载缓存直接渲染。P2-06：浮窗根的重载走浮窗自己的
   *  请求机械（reloadContent）——Reading 请求/订阅归浮窗，管理器不代发 */
  private restoreReadingDisplay(entry: EmbedEntry, previewOnly = false): void {
    const handles = [...this.active.values()].filter((h) => h.entry === entry)
    if (handles.length === 0) {
      return
    }
    if (entry.popupHost) {
      if (entry.pendingReadingRefresh) {
        entry.pendingReadingRefresh = false
        entry.popupHost.reloadContent(true)
      }
      // 无挂起失效：Live 期 Reading 容器仅隐藏未清空，applyInternalDom
      // 已切回显示，无需重建
      return
    }
    if (entry.pendingReadingRefresh || !entry.loaded) {
      // 探测可能被撤销或没有匹配者；真正消费刷新的是普通读取或成功接管。
      if (!previewOnly) entry.pendingReadingRefresh = false
      entry.lastReq = null
      this.requestLoad(handles[0]!, { silent: true, reload: true, previewOnly })
      return
    }
    for (const handle of handles) {
      if (handle.display === 'content' && handle.contentEl.childElementCount === 0) {
        this.applyLoaded(handle, entry.loaded)
      }
    }
  }

  /** 绑定目标编辑端口（可见且内部 Live 且已装载——装载完成的 watch 固定
   *  是宿主 bind 校验的前置）。幂等：已有端口或绑定在途直接返回。P2-06：
   *  浮窗根须在场挂载（已关浮窗的驻留 entry 不建端口——重开时按当次
   *  装载重新绑定）。#341：text 装载不绑定（只读文本无编辑端口——
   *  effectiveMode 恒 reading 已挡调用面，此处为调用分支防御）；#338：
   *  pdf 装载同型防御（applyLoaded 已分流 applyPdfLoaded，结构性不可达，
   *  防御一致性） */
  private ensureLivePort(entry: EmbedEntry): void {
    if (entry.live || !entry.loaded || isTextLoaded(entry.loaded) || isRefLoadedPdf(entry.loaded)) {
      return
    }
    if (entry.popupRoot && !this.isPopupRootOpen(entry)) {
      return
    }
    const session = this.context.session()
    if (!session.sessionId || !session.docUri) {
      return
    }
    const reqId = ++this.liveReqSeq
    entry.live = {
      status: 'binding',
      reqId,
      portId: null,
      fsPath: entry.loaded.fsPath,
      docUri: null,
      dirty: false,
      suspended: false,
      conflictChoiceCollapsed: false,
      conflictComparePending: false,
      conflictNotice: null,
      instance: null,
      lastSeenVersion: 0,
      images: null,
      refreshReqSeq: 0,
      initialLocation: 'pending',
    }
    this.context.send({
      kind: 'refEdit.bind',
      panelSessionId: session.sessionId,
      panelDocUri: session.docUri,
      fsPath: entry.loaded.fsPath,
      occurrence: entry.hostId,
      reqId,
    })
  }

  /** refEdit.bound 路由：按 reqId 配对（同 fsPath 校验防串目标） */
  notifyBound(message: Extract<HostToWebview, { kind: 'refEdit.bound' }>): void {
    for (const entry of this.entries.values()) {
      const live = entry.live
      if (!live || live.status !== 'binding' || live.reqId !== message.reqId ||
        (message.ok && live.fsPath !== message.fsPath)) {
        continue
      }
      if (!message.ok) {
        // 绑定失败（来源过期 / 目标不可装载）：回退 Reading 呈现，清除
        // 手动覆盖（避免每次重挂都失败重试的循环），就地提示
        entry.live = null
        entry.modeOverride = null
        if (entry.popupHost) {
          entry.popupHost.temporaryCaret = undefined
          entry.popupHost.viewport = undefined
        }
        this.applyInternalMode(entry)
        const note = t(message.reason === 'source' ? 'hover.errorSourceExpired' : 'embed.liveBindFailed')
        for (const handle of this.active.values()) {
          if (handle.entry === entry && !entry.loaded) {
            this.applyDisplay(handle, 'error', note)
          }
        }
        return
      }
      live.status = 'bound'
      live.portId = message.portId
      live.docUri = message.docUri
      live.dirty = message.dirty
      live.lastSeenVersion = Math.max(live.lastSeenVersion, message.version)
      this.createLiveInstance(entry)
      this.refreshLiveChrome(entry)
      return
    }
    // 例如预览在 bind 回包前接管：宿主已创建端口，取消本地意图不能替代解绑。
    if (message.ok) this.unbindLivePort(message.portId, message.fsPath)
  }

  /** 创建嵌入 Live 实例（portId/docUri 已知后；EditorView 空文档，init
   *  推送装载全文）。P2-11（#288）目标资源接线：图片管理器的请求经目标
   *  端口出站（refEdit.message 信封，B 会话按自身身份解析——不再借 A 的
   *  直发通道）；isLiveActive 真实化（内部模式判定，粘贴拦截随之打开）；
   *  图片弹窗按实例注册 B 身份上下文。
   *  P2-10：contentDOM 的 contextmenu 转发根统一菜单（携带 inner 与实例
   *  view——根打开时捕获目标，执行前重验）；实例事务经 onLiveUpdate
   *  通知根联动（快速操作条状态随焦点嵌入的编辑刷新）。
   *  P2-09（#286）：实例装配孙卡上下文（liveEmbedChildCards）——B 的
   *  编辑器正文中的嵌入以 B 的子引用挂载（直接父跟随与逐层编辑）；容器
   *  归属沿当前祖先容器选择，不建在隐藏的旧壳。 */
  private createLiveInstance(entry: EmbedEntry): void {
    const live = entry.live
    if (!live || !live.portId || !live.docUri || live.instance) {
      return
    }
    const hostHandle = this.liveHomeOf(entry)
    if (!hostHandle) {
      return
    }
    const instanceLive = live
    const entryRef = entry
    live.images = new ImageResourceManager({
      manageAccess: () => this.context.send({ kind: 'settings.open', section: 'permissions' }),
      isDirectSrc: isDirectImageSrc,
      // P2-11：请求经目标端口（refEdit.message 信封内 image.request，docUri
      // = B 规范 URI——B 会话按自身守卫并以 B 目录/根边界解析；sessionId
      // 沿用端口身份戳记）。结果经 refEdit.push 信封定向回本管理器，与 A
      // 面板广播隔离
      allocateRequestId: nextSharedImageRequestId,
      requestHost: (src, reqId, access) => {
        const session = this.context.session()
        if (!session.sessionId || !session.docUri || !instanceLive.docUri) {
          return
        }
        this.sendRefEditOut(entryRef, {
          kind: 'image.request',
          sessionId: session.sessionId,
          docUri: instanceLive.docUri,
          reqId,
          src,
          access,
        })
      },
    })
    // P2-11 实例在场判定：闭包比对实例身份（teardown 置 entry.live = null
    // 或重建实例后，旧闭包不冒充激活态——粘贴守卫/空白格组合规划据此门控）
    const created = new LiveEditorInstance(hostHandle.liveEl, {
      send: (message) => this.sendRefEditOut(entryRef, message),
      persistState: () => undefined, // seq 不跨端口持久化（每次 bind 新面板新 seq 空间）
      images: live.images,
      isLiveActive: (): boolean => entryRef.live?.instance === created,
      initialDark: embedHostDark(),
      // #381 T06 双链联想：内部 Live 与主正文同装配（每实例独立会话/
      //  代次/守卫；查询经 sendRefEditOut → refEdit.message 信封以 B 为
      //  来源，回包经 notifyPush 的 wikilink 分支定向路由）
      enableWikilinkSuggest: true,
      addonSuggestions: this.context.addonSuggestions,
      // #381 T06 轻提示（重复标题风险/块接受失败）：经根 toast 面呈现
      //（B 嵌入在 A 的 webview 内，toast 通道即 B 的会话面）
      notifyToast: (text, severity) => this.context.notifyToast?.(text, severity),
      // T07（#356）输入行为链驱动（嵌入实例经根 context 接页面级 runtime）
      driveAddonBehaviors: (input) => this.context.driveAddonBehaviors?.(input),
      onSuspendedChange: () => {
        if (instanceLive.instance) {
          instanceLive.suspended = instanceLive.instance.isSuspended
          this.refreshLiveChrome(entryRef)
          if (!instanceLive.suspended) this.retryPendingMarkdownPreview(entryRef, instanceLive)
        }
      },
      // P2-10：根 chrome 联动（快速操作条状态刷新）——轻量转发，根自行调度
      onViewUpdate: (update) => this.context.onLiveUpdate?.(update),
      onHibernateInputChanged: () => this.context.onHibernateInputChanged?.(),
      isHibernateWriteBlocked: this.context.isHibernateWriteBlocked,
      // P2-05（#282）输入落定回调：挂起的退出意图重入（检查最新 dirty）；
      // P2-06（#283）兼作保活重估信号（在途落定后 dirty 语义重算——浮窗
      // 侧 reevaluateLiveKeepAlive 恢复常规关闭）
      onLocalInputSettled: () => {
        if (entryRef.popupHost?.pendingReturn) queueMicrotask(() => {
          if (entryRef.live !== instanceLive || !entryRef.popupHost?.pendingReturn) return
          entryRef.popupHost.pendingReturn = false
          this.toggleMode(entryRef)
        })
        this.retryPendingClose(entryRef)
        this.refreshLiveChrome(entryRef)
        this.retryPendingMarkdownPreview(entryRef, instanceLive)
      },
      // P2-11 图片弹窗实例上下文：B 管理器 + B 全文 + B 来源导出（打开弹窗
      // 时经 EditorView 反查捕获；sendExport 守卫 entry.live 仍为本实例——
      // 释放后迟到的弹窗操作不产生孤立出站）
      imagePopupSource: {
        images: live.images,
        docSource: () => instanceLive.instance?.getView()?.state.doc.toString() ?? null,
        sendExport: (req) => {
          const session = this.context.session()
          if (entryRef.live !== instanceLive || !session.sessionId || !session.docUri) {
            return
          }
          this.context.send({
            kind: 'image.export',
            sessionId: session.sessionId,
            docUri: session.docUri,
            reqId: req.reqId,
            src: req.src,
            fileName: req.fileName,
            sourceDocUri: instanceLive.fsPath,
          })
        },
      },
    }, [this.embedEscapeKeymap(entryRef), afterLiveEditFilters((tr) => {
      // #321 孙卡删除拦截（与 A 层 mainDocChangeFilter 同构）：B 内删除
      // 覆盖孙卡引用区间的变更先拦截确认——孙卡 clean 时静默完成删除、
      // dirty 时弹三项确认模态。坐标空间 = B 实例自身 doc；候选 = 本 B
      // 的直接子卡（remapChildSources 同款筛选 + 端口在场——dirty 权威
      // 在宿主侧，同步 filter 拿不到，故与 A 层同因无条件拦再异步分岔）。
      // 重放只豁免已确认的端口；externalSync（外部增量/全文同步）放行：外部变
      // 更静默同步是既有契约——拦截会把宿主同步当本地删除（dirty 弹张冠
      // 李戴的确认），clean 路径重放还会以旧基线把同步变更当本地编辑回声
      // 出站。A 层主 view 的宿主同步由 mainDocChangeFilter 同样放行。
      if (this.context.isHibernateWriteBlocked?.() || !tr.docChanged || tr.annotation(externalSync) === true) {
        return true
      }
      const confirmed = tr.annotation(refCloseReplay)
      const { doc, changes: edit } = embedDeletionSource(tr)
      const actives: EmbedEntry[] = []
      for (const child of this.entries.values()) {
        if (child.live?.portId && !hasCurrentCloseConfirmation(confirmed, child.live) && !child.popupRoot && !child.collapsed &&
            child.content.source.parentInstanceId === entryRef.hostId &&
            child.sourceEnd <= doc.length) {
          actives.push(child)
        }
      }
      if (actives.length === 0) {
        return true
      }
      let hit: EmbedEntry | null = null
      for (const child of actives) {
        let matched = false
        edit.iterChanges((fromA, toA) => {
          if (!matched && fromA <= child.sourceStart && toA >= child.sourceEnd && toA > fromA) {
            matched = true
          }
        })
        if (!matched) {
          continue
        }
        // 保文本重定位放行（P2-08/#320 同口径）：命中（文本在别处存活）
        // 或 'over-budget'（无法判定存活）均非真删除——不拦；null（源文
        // 不存活）才是删除引用
        const relocated = relocatedInterval(doc, edit, child.sourceStart, child.sourceEnd, [])
        if (relocated !== null) {
          continue
        }
        hit = child
        break
      }
      const portId = hit?.live?.portId
      if (!hit || !portId) {
        return true // 不相关变更（未覆盖活跃孙卡区间）：放行
      }
      if (isGridCompositionPreview(tr)) return false
      if (this.closeDialog || this.closePendingDelete) {
        return false // 已有意图在处理：丢弃新命中（先关闭当前模态）
      }
      const parentInstance = instanceLive.instance
      if (!parentInstance) {
        return true // 防御：实例身份缺失（理论不可达——拦截必在自身事务上）
      }
      // 记录被拦事务（变更 spec + B 全文快照守卫 + 父 B 上下文）并发起
      // 孙卡的删除退出意图（requestClose/模态/宿主链以 EmbedEntry 为键，
      // 孙卡有独立 portId/fsPath——零改动复用）
      this.closePendingDelete = {
        entry: hit,
        portId,
        confirmed,
        changes: edit,
        selection: tr.newSelection,
        cellBody: tr.annotation(tableCellBodyAfterEdit),
        docSnapshot: doc.toString(),
        parent: { entry: entryRef, instance: parentInstance },
      }
      this.requestClose(hit, 'delete')
      return false
    }), EditorView.scrollHandler.of((view, range, { y }) => {
      if (instanceLive.initialLocation !== 'block-scroll') return false
      instanceLive.initialLocation = 'done'
      if (y !== 'start') return false // 初始请求已被其他滚动替换
      // 首帧前的编辑可能移动锚点，直接使用 CM6 映射后的 range。
      // 只在内部视口置顶整行块（含代码卡片头），避免带动父文档。
      view.scrollDOM.scrollTop = view.lineBlockAt(range.head).top / view.scaleY
      return true
    }), remapLiveEmbeds.of(changes => {
      // 每个实例只在 docView 更新前迁移自己的直接子卡。
      this.remapChildSources(entryRef.hostId, changes)
    }), liveEmbedChildCards({
      parentHostId: entryRef.hostId,
      panelDocUri: this.context.session().docUri ?? '',
      sourceDocUri: live.fsPath,
      parentDepth: entryRef.content.source.depth ?? 1,
      treeId: entryRef.content.source.treeId ?? entryRef.hostId,
    }),
    // #569（T04）嵌入内部 Live 的文档身份：目标键从 B 的 fsPath 派生
    //（canonicalRefTargetKey 单向派生——与 RefContentMount 的 Reading
    // 装载同键，同一 B 的嵌入卡/浮层/内部 Live 共享产物）；标记注入
    // liveHtml 的 docScope facet + 全文 <style> 装载（teardown 随实例
    // destroy 释放）。#570（T05）：资源来源身份 facet（widget 内
    // srcset/媒体属性以 B 订阅）+ 产物 url()/字体端口（同 B 身份）
    ...(live.fsPath ? [
      liveHtmlDocScope(docScopeKeyOf(live.fsPath)),
      liveHtmlResourceSource(live.fsPath),
      liveDocStyle(docScopeKeyOf(live.fsPath), hubResourcePort(live.fsPath)),
    ] : [])])
    const inst = created
    live.instance = inst
    // T06（#355）embed 句柄注册：目标身份与实例均在场。instanceId 用
    // hostId（稳定宿主身份，面板会话内唯一——同目标多 occurrence 各自
    // 独立句柄；inner 是目标原文，同目标重复不可作身份）
    this.context.addonViews?.()?.registerLive({
      viewType: 'embed',
      instanceId: `embed:${entry.hostId}`,
      targetDocUri: live.docUri!,
      // T05（#544）引用请求来源身份（embed 目标 fsPath——R-U02 解析语境）
      ...(live.fsPath ? { targetFsPath: live.fsPath } : {}),
      mode: () => 'live',
      instance: inst,
    })
    // T07（#356）行为链驱动的实例身份（与 addonViews 句柄同 ID；嵌入内
    // 键入同样驱动行为链——适用输入行为不分实例）
    inst.setAddonBehaviorIdentity(`embed:${entry.hostId}`)
    // P2-11：补发最近设置快照（实例创建晚于面板装载——见 applySettings 注释）
    if (this.lastSettings !== undefined) {
      inst.applySettings(this.lastSettings)
    }
    inst.setSession(live.portId, live.docUri, true)
    hostHandle.liveEl.appendChild(inst.getView()!.dom)
    // P2-10 嵌入内右键菜单：转发根（根打开统一菜单并捕获实例目标）。
    // 监听随 contentDOM 生命周期（view.destroy 移除 DOM，无需解绑）
    const menuView = inst.getView()!
    const innerRef = entry.inner
    menuView.contentDOM.addEventListener('contextmenu', (event) => {
      if (this.context.onLiveContextMenu) {
        this.context.onLiveContextMenu(innerRef, menuView, event)
      }
    })
    this.applyInternalDom(hostHandle)
    this.refreshModeChrome(hostHandle)
  }

  /** 实例出站包装：编辑通道与资源消息（P2-11）→ refEdit.message（目标
   *  身份 = 端口 B——B 会话按自身 docUri 守卫并以 B 目录/根边界解析执行）；
   *  其余面板级消息不经目标端口，丢弃（宿主侧同款白名单冗余防线） */
  private sendRefEditOut(entry: EmbedEntry, message: WebviewToHost): void {
    const live = entry.live
    const session = this.context.session()
    if (!live || !live.portId || !session.sessionId || !session.docUri) {
      return
    }
    switch (message.kind) {
      case 'edit.request':
      case 'conflict.report':
      case 'composition.changed':
      case 'history.request':
      case 'sync.request':
      case 'conflict.action':
      // P2-11（#288）资源消息经目标端口传身份：链接/双链以 B 为解析语境、
      // 图片粘贴按 B 目录落盘、手动刷新清 B 会话缓存
      case 'link.activate':
      case 'wikilink.activate':
      case 'image.request':
      case 'image.paste':
      case 'refresh.request':
      // 链接前置图标：嵌入内 Live 的网络站点图标/本地 stat 请求经目标端口
      // 走 B 会话（B 文档语境 + 宿主门控/受限抓取/缓存）；结果经 refEdit.push
      // 信封定向回推。
      case 'linkIcon.web.resolve':
      case 'linkIcon.local.resolve':
      // P2-14（#291）代码卡复制经目标端口走宿主剪贴板（B 会话按自身
      // docUri 守卫 + B 文档 EOL 归一——与根面板 #81 同语义）
      case 'codeblock.copy':
      // #381 T06 双链联想查询族经目标端口以 B 为来源执行（宿主 provider
      // 层拦截——文件清单、插入相对路径与块 ID 编排都以 B 目录/根为准，
      // 回包经 refEdit.push 信封定向回推本实例）
      case 'wikilink.query':
      case 'wikilink.heading.query':
      case 'wikilink.block.query':
      case 'wikilink.block.accept':
      case 'wikilink.block.linked':
      case 'wikilink.block.cancel':
        this.context.send({
          kind: 'refEdit.message',
          panelSessionId: session.sessionId,
          panelDocUri: session.docUri,
          portId: live.portId,
          fsPath: live.fsPath,
          message,
        })
        break
      default:
        break // 其余面板级消息不经端口，丢弃（宿主侧同款白名单冗余防线）
    }
  }

  /** refEdit.push 路由：按 portId 配对驱动实例（释放后的迟到推送查不到
   *  端口即丢弃——「释放后写入禁止」的行为侧）。P2-05：版本推送更新
   *  lastSeenVersion 并驱动模态 stale（确认期间目标被修改须重新确认）；
   *  冲突暂停推送消费挂起的退出意图（suspended guard 使其 no-op——输入
   *  保留，三项冲突处理归 P2-12）。 */
  notifyPush(message: Extract<HostToWebview, { kind: 'refEdit.push' }>): void {
    for (const entry of this.entries.values()) {
      const live = entry.live
      if (!live || live.portId !== message.portId || live.fsPath !== message.fsPath) {
        continue
      }
      const inst = live.instance
      switch (message.message.kind) {
        case 'init':
          live.lastSeenVersion = Math.max(live.lastSeenVersion, message.message.version)
          if (!inst) {
            continue
          }
          // 阅读点击和绑定之间目标可能被另一个编辑器改写。两端均为 LF 全文，
          // 变更后无可靠的偏移映射，回到最新阅读视图而不把输入焦点交给旧位置。
          if (live.initialLocation === 'pending' && entry.popupHost?.temporaryCaret &&
              entry.popupHost.temporaryCaret.source !== message.message.text) {
            entry.pendingReadingRefresh = true
            this.toggleMode(entry)
            return
          }
          inst.handleFullSync(message.message.version, message.message.text, {
            source: 'init',
            restoreAnchor: true,
          })
          this.locateLiveInstance(entry)
          // #659（T08）实例会话内的 callout 折叠灌入内部 Live（init 全文
          // 就绪后——calloutFoldField 对全文替换显式清空，灌入必须在
          // handleFullSync 之后；同实例 Live/阅读共享状态）
          this.pushCalloutFoldsToLive(entry, entry.content.calloutFoldOverrides)
          break
        case 'edit.ack':
          if (message.message.ok) {
            live.lastSeenVersion = Math.max(live.lastSeenVersion, message.message.version)
            if (this.closeDialogBelongsTo(entry)) {
              this.markCloseStale()
            }
          }
          if (!inst) {
            continue
          }
          inst.handleEditAck(message.message)
          break
        case 'doc.changed':
          live.lastSeenVersion = Math.max(live.lastSeenVersion, message.message.version)
          if (this.closeDialogBelongsTo(entry)) {
            this.markCloseStale()
          }
          if (!inst) {
            continue
          }
          inst.handleDocChanged(message.message)
          break
        case 'doc.resync':
          live.lastSeenVersion = Math.max(live.lastSeenVersion, message.message.version)
          if (!inst) {
            continue
          }
          inst.handleFullSync(message.message.version, message.message.text, { source: 'resync' })
          live.suspended = false
          // P2-12：暂停解除复位冲突选择状态（收起/在途/失败提示不跨暂停）
          live.conflictChoiceCollapsed = false
          live.conflictComparePending = false
          live.conflictNotice = null
          this.refreshLiveChrome(entry)
          break
        case 'session.suspended':
          live.suspended = true
          // P2-12：新一轮冲突 = 新现场——选择重新展开、提示清空
          live.conflictChoiceCollapsed = false
          live.conflictNotice = null
          // 冲突暂停：挂起的退出意图就地消费（suspended guard 使重入 no-op）
          if (entry.pendingCloseIntent !== null) {
            const intent = entry.pendingCloseIntent
            entry.pendingCloseIntent = null
            this.requestClose(entry, intent)
          }
          if (!inst) {
            continue
          }
          inst.handleSessionSuspended()
          this.refreshLiveChrome(entry)
          break
        // ---- P2-11（#288）资源回包：经信封按 portId 定向路由（reqId 由
        // 各管理器/实例自守卫——释放后迟到推送查不到端口即丢弃，不写 A
        // 或另一 B occurrence）----
        case 'image.paste.result':
          if (!inst) {
            continue
          }
          inst.handleImagePasteResult(message.message)
          break
        case 'image.result':
          live.images?.handleResult(message.message)
          break
        case 'image.invalidate':
          live.images?.invalidate(message.message.srcs)
          break
        case 'refresh.invalidated':
          live.images?.invalidateAll()
          break
        // ---- #381 T06 双链联想回包：信封定向回推到本实例（三重守卫在
        //  实例内——reqId/generation/会话；实例已销毁/释放时迟到回包在此
        //  丢弃，不写父 A 或新 B 会话）----
        case 'wikilink.query.result':
          if (!inst) {
            continue
          }
          inst.handleWikilinkQueryResult(message.message)
          break
        case 'wikilink.heading.query.result':
          if (!inst) {
            continue
          }
          inst.handleWikilinkHeadingQueryResult(message.message)
          break
        case 'wikilink.block.query.result':
          if (!inst) {
            continue
          }
          inst.handleWikilinkBlockQueryResult(message.message)
          break
        case 'wikilink.block.accept.result':
          if (!inst) {
            continue
          }
          inst.handleWikilinkBlockAcceptResult(message.message)
          break
        case 'wikilink.invalidate':
          if (!inst) {
            continue
          }
          inst.handleWikilinkInvalidate()
          break
      }
    }
  }

  /** init 后定位：非零引用定位点优先于会话选区记忆，重开仍到引用处。
   *  无定位点时只恢复光标、不强制滚动（2026-10-02 验收反馈：恢复记忆
   *  把浮层拉回上次光标行，预览进度错乱）。 */
  private locateLiveInstance(entry: EmbedEntry): void {
    const live = entry.live
    const view = live?.instance?.getView()
    if (!live || !view || live.initialLocation !== 'pending') {
      return
    }
    live.initialLocation = 'done'
    const loaded = entry.loaded
    const popup = entry.popupHost
    const caret = popup?.temporaryCaret
    const position = popup?.viewport
    if (popup) popup.viewport = undefined
    const pair = popup?.scrollPair
    if (pair && pair.version === live.lastSeenVersion) {
      // CM6 在测量帧尾执行滚动，不能把 init 时尚未滚动的 0 当作用户起点。
      requestAnimationFrame(() => {
        if (entry.live === live && popup?.scrollPair === pair) pair.liveTop = view.scrollDOM.scrollTop
      })
    }
    if (caret) {
      const at = Math.min(caret.at, view.state.doc.length)
      const yMargin = Math.max(0, caret.inset - view.defaultLineHeight / 2)
      view.dispatch({ selection: { anchor: at }, effects: EditorView.scrollIntoView(at, { y: 'start', yMargin }) })
      view.focus()
      return
    }
    // #338/#341：EmbedLoaded 联合收宽后此处只对 markdown 形态定位（text
    // 装载无 Markdown 选择器/端口、PDF 无文本坐标——live 视图本就不为
    // 二者建立，locateLiveInstance 只在 live 端口 init 后到达，结构性
    // 不可达，窄化为防御性跳过）。
    // #534 行号定位：range 驱动（full + 行首 range.start > 0 同样定位；
    // 现状 full 恒 start=0 不受影响）
    if (loaded !== null && isRefLoadedMarkdown(loaded) &&
      loaded.range.start > 0 && loaded.range.start <= view.state.doc.length) {
      const at = loaded.range.start
      // 默认的最近边缘定位可能只露出开围栏。块引用从块首向下展示正文。
      const isBlock = loaded.scope === 'block' && position === undefined
      if (isBlock) live.initialLocation = 'block-scroll'
      view.dispatch({
        selection: { anchor: at },
        effects: position === undefined ? EditorView.scrollIntoView(at, { y: isBlock ? 'start' : 'nearest' }) : [],
      })
    } else if (entry.liveSelection) {
      const { anchor, head } = entry.liveSelection
      if (anchor <= view.state.doc.length && head <= view.state.doc.length) {
        view.dispatch({ selection: { anchor, head } })
      }
    }
    // 新建的编辑器已在顶部；显式滚到 0 反而会滚掉首行上方内边距。
    if (pair?.snapshot && pair.version === live.lastSeenVersion) {
      view.dispatch({ effects: pair.snapshot })
    } else if (position !== undefined && position !== 'start') {
      const at = position === 'end' ? view.state.doc.length : Math.min(position, view.state.doc.length)
      view.dispatch({ effects: EditorView.scrollIntoView(at, { y: position === 'end' ? 'end' : 'start' }) })
    }
  }

  /** refEdit.dirty 路由：按 fsPath 命中全部绑定/绑定中的实例（多
   *  occurrence 一致——目标 dirty 是文档级状态）。P2-05：模态在场时
   *  dirty 翻转 = 确认期间目标被修改（stale 重新确认） */
  notifyDirty(message: Extract<HostToWebview, { kind: 'refEdit.dirty' }>): void {
    for (const entry of this.entries.values()) {
      if (entry.live?.fsPath === message.fsPath) {
        entry.live.dirty = message.dirty
        if (message.dirty && this.closeDialogBelongsTo(entry)) {
          this.markCloseStale()
        }
        this.refreshLiveChrome(entry)
      }
    }
  }

  /** refEdit.save.result 路由：成功清圆点（dirty 推送另发）；失败保留
   *  现场（不误清目标状态） */
  notifySaveResult(message: Extract<HostToWebview, { kind: 'refEdit.save.result' }>): void {
    for (const entry of this.entries.values()) {
      const live = entry.live
      if (!live || live.portId !== message.portId || live.fsPath !== message.fsPath) {
        continue
      }
      if (message.ok) {
        live.dirty = false
        this.refreshLiveChrome(entry)
      }
    }
  }

  /**
   * #659（T08）callout 折叠状态推送进内部 Live（Reading 翻转与 init 灌入
   * 共用）：Live 在场时它承载同实例的折叠 StateField——effect 直驱覆盖
   * 整集（setCalloutFolds，零写回零撤销项）；灌入前按 Live 当前 doc 做
   * prune（键脱靶/声明改写的记录不带入新文本）。Live 不在场（纯 Reading
   * 容器或绑定前）静默 no-op——实例 overrides 已是状态源。
   */
  private pushCalloutFoldsToLive(entry: EmbedEntry, next: ReadonlyMap<number, CalloutFoldOverride>): void {
    const view = entry.live?.instance?.getView()
    if (!view) {
      return
    }
    const spans = calloutFoldSpansCached(
      view.state.doc,
      view.state.field(liveDecorationsField, false)?.tree,
    )
    setCalloutFolds(view, pruneCalloutOverrides(next, spans))
  }

  /** 销毁目标编辑端口：保存选区（occurrence 会话记忆）→ 销毁实例与图片
   *  管理器 → 出站 unbind → 清内容预算（Reading 重渲染时重新计费）。
   *  P2-10：属该实例的 frontmatter Popover 随实例关闭（浮层单例持有
   *  view——实例释放后迟到输入不得经死视图派发）；
   *  P2-05：该 entry 的在场模态随端口取消（端口释放后确认链路无目标；
   *  离屏回收不弹窗契约不受影响——模态取消不是新弹窗）、挂起意图与
   *  拦截 spec 清空 */
  private teardownLive(entry: EmbedEntry, { keepContentBudget = false } = {}): void {
    const live = entry.live
    if (!live) {
      return
    }
    // T06（#355）：embed 句柄注销（先于实例销毁——句柄操作此后拒绝）
    this.context.addonViews?.()?.unregister(`embed:${entry.hostId}`)
    if (this.closeDialogBelongsTo(entry)) {
      this.closePendingDelete = null
      this.closeCloseDialog()
    }
    entry.pendingCloseIntent = null
    if (this.closePendingDelete?.entry === entry) {
      this.closePendingDelete = null
    }
    if (this.closePendingQuery?.entry === entry) {
      this.closePendingQuery = null
    }
    const view = live.instance?.getView()
    if (view) {
      const sel = view.state.selection.main
      entry.liveSelection = { anchor: sel.anchor, head: sel.head }
      // #659（T08）callout 折叠导出回实例（Live 在场期间 field 是状态承载
      // ——含 Reading 期间经 onCalloutFoldChanged 推入的翻转与 Live 内的
      // 行级失效清理；切回 Reading 后实例 overrides 是唯一状态源）
      const folds = view.state.field(calloutFoldField, false)
      entry.content.calloutFoldOverrides.clear()
      if (folds) {
        for (const [key, override] of folds) {
          entry.content.calloutFoldOverrides.set(key, override)
        }
      }
    }
    live.instance?.destroy()
    live.images?.dispose()
    entry.live = null
    entry.pendingMarkdownPreview = undefined
    if (live.portId) this.unbindLivePort(live.portId, live.fsPath)
    this.context.onHibernateInputChanged?.()
    if (!keepContentBudget) this.budget.clearContent(entry.hostId)
    for (const handle of this.active.values()) {
      if (handle.entry !== entry) {
        continue
      }
      handle.liveEl.textContent = ''
      // #659（T08）Reading 侧重装饰消费导出结果（模式往返的开合保持）
      handle.content.applyCalloutFoldOverrides(entry.content.calloutFoldOverrides)
      this.applyInternalDom(handle)
      this.refreshModeChrome(handle)
    }
  }

  private unbindLivePort(portId: string, fsPath: string): void {
    const session = this.context.session()
    if (session.sessionId && session.docUri) {
      this.context.send({ kind: 'refEdit.unbind', panelSessionId: session.sessionId, panelDocUri: session.docUri, portId, fsPath })
    }
  }

  /** 头部 live chrome 刷新：dirty 圆点在场性（物理移除——干净态无节点）、
   *  保存入口显隐、暂停态提示（P2-12：暂停现场内嵌三项冲突选择条）、
   *  P2-05 关闭编辑入口显隐（端口在场时）。P2-06：浮窗根（host='hover'）
   *  走 popupChrome 的圆点类名与插入锚；刷新后向浮窗发端口态变化信号
   *  （保活重估） */
  private refreshLiveChrome(entry: EmbedEntry): void {
    for (const handle of this.active.values()) {
      if (handle.entry !== entry) {
        continue
      }
      const live = entry.live
      const portOn = !!live?.portId
      const dirtyOn = portOn && live!.dirty
      handle.closeBtn.style.display = portOn ? '' : 'none'
      const dirtyClass = handle.popupChrome?.dirtyClass ?? EMBED_CARD_CLASS_NAMES.dirty
      let dot = handle.cardEl.querySelector<HTMLElement>(`.${dirtyClass}`)
      if (dirtyOn) {
        if (!dot) {
          dot = document.createElement('span')
          dot.className = dirtyClass
          dot.textContent = '·'
          const label = t('embed.dirtyDot')
          dot.setAttribute('aria-label', label)
          dot.setAttribute('data-tooltip', label)
          // 圆点紧随文件名（动作组之前）；浮窗根插入锚由 popupChrome 给出
          const anchor = handle.popupChrome?.actionsEl ??
            handle.cardEl.querySelector(`.${EMBED_CARD_CLASS_NAMES.headerActions}`)
          anchor?.parentElement?.insertBefore(dot, anchor)
        }
      } else {
        dot?.remove()
      }
      handle.saveBtn.style.display = dirtyOn ? '' : 'none'
      if (live?.suspended) {
        handle.stateEl.style.display = ''
        this.buildConflictChoices(handle, entry)
      } else {
        // 非暂停：状态行内容交还 loading/错误分态管理（applyState 重设文案）
        if (handle.display === 'content') {
          handle.stateEl.style.display = 'none'
        }
        if (handle.stateEl.querySelector(`.${EMBED_CARD_CLASS_NAMES.conflict}`)) {
          handle.stateEl.textContent = ''
        }
      }
    }
    entry.popupHost?.onLiveStateChanged?.()
  }

  /** P2-12（#289）冲突暂停现场的选择条（状态行内重建——文案经 bindLocale
   *  换语言刷新）：暂停提示文字 + 三项（对比并解决／放弃当前版本／取消；
   *  compare 在途禁用）或收起态的「重新选择」入口；失败提示就地呈现。
   *  自绘呈现（真实 button + data-tooltip），不调用 window.alert */
  private buildConflictChoices(handle: EmbedCardHandle, entry: EmbedEntry): void {
    const live = entry.live
    if (!live) {
      return
    }
    handle.stateEl.replaceChildren()
    const pausedText = document.createElement('span')
    bindLocale(pausedText, 'text', 'embed.livePaused')
    handle.stateEl.appendChild(pausedText)
    if (live.conflictNotice) {
      const notice = document.createElement('div')
      notice.className = EMBED_CARD_CLASS_NAMES.conflictNotice
      notice.textContent = live.conflictNotice
      handle.stateEl.appendChild(notice)
    }
    const box = document.createElement('div')
    box.className = EMBED_CARD_CLASS_NAMES.conflict
    const mkBtn = (
      cls: keyof typeof EMBED_CARD_CLASS_NAMES,
      labelKey: MessageKey,
      hintKey: MessageKey,
      onClick: () => void,
    ): HTMLButtonElement => {
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = EMBED_CARD_CLASS_NAMES[cls]
      bindLocale(btn, 'text', labelKey)
      // 悬停词（tooltip.md 约定：data-tooltip 承载，'title' 目标映射写入）
      bindLocale(btn, 'title', hintKey)
      btn.addEventListener('click', onClick)
      return btn
    }
    if (live.conflictChoiceCollapsed) {
      box.appendChild(mkBtn('conflictReopen', 'embed.conflictReopenLabel', 'embed.conflictReopenHint',
        () => this.onConflictAction(entry, 'reopen')))
    } else {
      const compare = mkBtn('conflictCompare', 'embed.conflictCompareLabel', 'embed.conflictCompareHint',
        () => this.onConflictAction(entry, 'compare'))
      compare.disabled = live.conflictComparePending
      box.appendChild(compare)
      box.appendChild(mkBtn('conflictDiscard', 'embed.conflictDiscardLabel', 'embed.conflictDiscardHint',
        () => this.onConflictAction(entry, 'discard')))
      box.appendChild(mkBtn('conflictCancel', 'embed.conflictCancelLabel', 'embed.conflictCancelHint',
        () => this.onConflictAction(entry, 'cancel')))
    }
    handle.stateEl.appendChild(box)
  }

  /** P2-12（#289）冲突三项动作（选择条按钮 / 键位操作 / 测试钩子同一处理
   *  器）：compare = 出站对比请求（临时副本承载当前输入）；discard = 经端
   *  口出站 sync.request（宿主恢复语义：放弃本次未提交输入并重同步 B，不
   *  回滚整个 B）；cancel = 收起选择（保持暂停与输入）；reopen = 再展开 */
  private onConflictAction(entry: EmbedEntry, action: 'compare' | 'discard' | 'cancel' | 'reopen'): void {
    const live = entry.live
    if (!live || !live.suspended) {
      return // 迟到点击：实例已释放 / 暂停已解除
    }
    switch (action) {
      case 'compare':
        this.conflictCompare(entry)
        break
      case 'discard':
        this.sendRefEditOut(entry, { kind: 'sync.request' })
        break
      case 'cancel':
        live.conflictChoiceCollapsed = true
        this.refreshLiveChrome(entry)
        break
      case 'reopen':
        live.conflictChoiceCollapsed = false
        this.refreshLiveChrome(entry)
        break
    }
  }

  /** P2-12（#289）「对比并解决」：实例当前全文快照（含未提交输入——webview
   *  侧唯一权威来源）经 refEdit.conflictCompare 出站，宿主创建 untitled
   *  临时副本并打开原生对比页（左=临时副本、右=真实 B）。在途防重入；
   *  结果未回/失败前不改变暂停现场 */
  private conflictCompare(entry: EmbedEntry): boolean {
    const live = entry.live
    const session = this.context.session()
    if (!live || !live.suspended || live.conflictComparePending || !live.portId ||
      !session.sessionId || !session.docUri) {
      return false
    }
    const text = live.instance?.getView()?.state.doc.toString()
    if (text === undefined) {
      return false
    }
    live.conflictComparePending = true
    live.conflictNotice = null
    this.refreshLiveChrome(entry)
    this.context.send({
      kind: 'refEdit.conflictCompare',
      panelSessionId: session.sessionId,
      panelDocUri: session.docUri,
      portId: live.portId,
      fsPath: live.fsPath,
      text,
    })
    return true
  }

  /** P2-12（#289）refEdit.conflictCompare.result 路由：ok = 对比页已打开、
   *  输入完成转交 → 恢复由宿主直驱（resumePanel → doc.resync 推送到达时
   *  解除暂停并装载权威全文，旧未提交队列不重放；对比页激活会隐藏本
   *  webview，恢复不依赖 webview 存活，故此处不出站 sync.request——pending
   *  保持到 resync 到达，窗口内防重复对比页）；!ok = 打开/资源失败 → 保
   *  留选择现场并就地提示，可重试 */
  notifyConflictCompareResult(message: Extract<HostToWebview, { kind: 'refEdit.conflictCompare.result' }>): void {
    for (const entry of this.entries.values()) {
      const live = entry.live
      if (!live || live.portId !== message.portId || live.fsPath !== message.fsPath) {
        continue
      }
      if (!message.ok) {
        live.conflictComparePending = false
        live.conflictNotice = t('embed.conflictCompareFailed')
        this.refreshLiveChrome(entry)
      }
      return
    }
  }

  /** 模式按钮 chrome：图标与悬停词指向另一态。#341：text 装载无内部 Live
   *  语义——模式按钮隐藏（Tab 不可达；装载完成前后都经 refreshModeChrome
   *  收敛——装载前按 entry.loaded 判定，重挂路径同样命中）。恢复分支尊重
   *  P2-09 范围锁（dataset['locked']——父不在状态库的锁 Reading 不被本
   *  刷新翻转） */
  private refreshModeChrome(handle: EmbedCardHandle): void {
    if (handle.entry.content.source.readOnly || handle.entry.markdownPreview || isTextLoaded(handle.entry.loaded)) {
      handle.modeBtn.style.display = 'none'
      handle.modeBtn.tabIndex = -1
      return
    }
    if (handle.modeBtn.dataset['locked'] !== '1') {
      handle.modeBtn.style.display = ''
      handle.modeBtn.tabIndex = 0
    }
    const mode = this.effectiveMode(handle.entry)
    const toLive = mode !== 'live'
    const label = t(toLive ? 'embed.modeToLive' : 'embed.modeToReading')
    handle.modeBtn.setAttribute('aria-label', label)
    handle.modeBtn.setAttribute('data-tooltip', label)
    handle.modeBtn.innerHTML = toLive ? MODE_LIVE_ICON : MODE_READING_ICON
  }

  /** P2-04 保存目标（头部入口 / Ctrl+S 焦点路由共用出站） */
  private saveLive(entry: EmbedEntry): void {
    if (this.context.isHibernateWriteBlocked?.()) return
    const live = entry.live
    const session = this.context.session()
    if (!live?.portId || !session.sessionId || !session.docUri) {
      return
    }
    this.context.send({
      kind: 'refEdit.save',
      panelSessionId: session.sessionId,
      panelDocUri: session.docUri,
      portId: live.portId,
      fsPath: live.fsPath,
    })
  }

  /** 焦点所在嵌入的目标保存（Ctrl+S 焦点路由；焦点不在任何嵌入编辑器内
   *  返回 false——宿主默认保存 A 不被拦截） */
  focusedLiveSave(): boolean {
    const entry = this.focusedLiveEntry()
    if (!entry) {
      return false
    }
    this.saveLive(entry)
    return true
  }

  /** P2-10 焦点所在嵌入的内部 Live 实例（操作目标解析：焦点在嵌入编辑器
   *  内返回实例，否则 null——根的格式/表格/多光标等操作据此分派 B） */
  focusedLive(): LiveEditorInstance | null {
    const entry = this.focusedLiveEntry()
    return entry?.live?.instance ?? null
  }

  hasHibernateInput(): boolean {
    for (const entry of this.entries.values()) {
      if (entry.live?.instance?.hasHibernateInput()) return true
    }
    return false
  }

  /** 等输入、目标状态或保存结果；失败后的模态仍可重试，但不再占用门禁。 */
  hasPendingClose(): boolean {
    return this.closePendingQuery !== null || Boolean(this.closeDialog?.execution) ||
      this.closeDialog?.awaitingDeleteDecision === true || this.closePendingDelete?.entry.pendingCloseIntent === 'delete'
  }

  /** P2-10 view → 嵌入实例目标配对（菜单执行前重验：view 仍属于在场端口
   *  才允许执行；实例释放后返回 undefined——已销毁 view 不得接收写事务） */
  liveViewEntry(view: EditorView): EmbedLiveTarget | undefined {
    for (const entry of this.entries.values()) {
      const live = entry.live
      if (live?.instance && live.instance.getView() === view) {
        return {
          fsPath: live.fsPath,
          portId: live.portId,
          docUri: live.docUri,
          suspended: live.suspended,
          instance: live.instance,
        }
      }
    }
    return undefined
  }

  /** #439 链接场景命令的端口出站：view 所属在场端口的实例级客户端消息经
   *  sendRefEditOut → refEdit.message 信封（与嵌入内 Ctrl+单击激活完全同一
   *  通道，B 会话按自身 docUri 守卫并以 B 目录/根边界解析）。view 不属于
   *  任何在场端口返回 false（菜单打开即捕获目标，失配属竞态——按放弃
   *  处理，不回落主正文桥） */
  sendRefEditClientMessage(view: EditorView, message: WebviewToHost): boolean {
    for (const entry of this.entries.values()) {
      const live = entry.live
      if (live?.instance && live.instance.getView() === view) {
        this.sendRefEditOut(entry, message)
        return true
      }
    }
    return false
  }

  /** P2-10 冲突「放弃当前版本」（conflictDiscard 执行体；P2-12 起与选择条
   *  按钮 / 测试钩子同径 onConflictAction）：焦点嵌入处于冲突暂停时经端口
   *  出站 sync.request（宿主回 doc.resync + 清暂停 = 放弃本次未提交输入版本
   *  并重同步 B，不回滚整个 B——与 P2-05 的文档级丢弃分开建模）。无暂停
   *  现场零操作 */
  focusedConflictDiscard(): boolean {
    const entry = this.focusedLiveEntry()
    const live = entry?.live
    if (!entry || !live || !live.suspended) {
      return false
    }
    this.onConflictAction(entry, 'discard')
    return true
  }

  /** P2-12（#289）「对比并解决」（conflictCompare 键位/命令面板入口）：
   *  焦点嵌入处于冲突暂停时出站对比请求；无暂停现场零操作 */
  focusedConflictCompare(): boolean {
    const entry = this.focusedLiveEntry()
    const live = entry?.live
    if (!entry || !live || !live.suspended) {
      return false
    }
    return this.conflictCompare(entry)
  }

  /** P2-12（#289）「取消」（conflictCancel 键位/命令面板入口）：焦点嵌入
   *  处于冲突暂停时收起选择（保持暂停与输入）；无暂停现场零操作 */
  focusedConflictCancel(): boolean {
    const entry = this.focusedLiveEntry()
    const live = entry?.live
    if (!entry || !live || !live.suspended) {
      return false
    }
    this.onConflictAction(entry, 'cancel')
    return true
  }

  // ---- P2-05（#282）显式关闭确认与输入保护 ----
  // 三径统一入口 requestClose（头部关闭按钮 / 嵌入内 Esc / 删除活跃引用
  // 拦截）：IME 组合中或写入未 ack 先保留实例（挂起意图，落定后重入）；
  // 冲突暂停沿用输入保留（不弹三项模态，P2-12 接入冲突三项）；干净目标
  // 直接完成退出；dirty 时自绘三项模态（默认取消）。后续浮窗（P2-06）
  // 复用同一目标操作与结果。

  /** 关闭请求自增 id（close.query / close.execute 按 reqId 配对） */
  private closeReqSeq = 0
  /** 在场模态上下文（单实例：一次只处理一个退出意图） */
  private closeDialog: {
    entry: EmbedEntry
    intent: CloseIntent
    /** 用户确认基线（webview 侧最新已知版本；stale 时更新） */
    version: number
    relPath: string
    /** 保存/丢弃在途时保留实际提交的版本，不能随 stale 提示一起前移。 */
    execution: { reqId: number; version: number } | null
    /** 首次确认前删除仍挂起；失败后保留重试现场但释放休眠门禁。 */
    awaitingDeleteDecision: boolean
    /** 确认期间目标被修改（重新确认提示在场） */
    stale: boolean
    /** DOM 根（backdrop） */
    root: HTMLElement
    /** 就地提示行（stale / 失败） */
    noticeEl: HTMLElement
  } | null = null
  /** 在途 close.query 的配对上下文（reqId → 发起 entry/intent；回包按
   *  reqId 配对后转模态或直接完成退出） */
  private closePendingQuery: { entry: EmbedEntry; intent: CloseIntent; reqId: number } | null = null
  /** 拦截的删除活跃引用事务（确认后重放；取消即丢弃）。快照与重放目标
   *  按拦截来源分上下文：A 主编辑器拦截（parent = null）重放入 A、守卫
   *  比对 A 全文（既有语义）；#321 嵌入实例内删除孙卡引用行的 B 上下文
   *  重放入直接父 B 的编辑器、守卫比对 B 全文 */
  private closePendingDelete: {
    entry: EmbedEntry
    portId: string
    confirmed?: RefCloseConfirmations
    /** 被拦事务的变更 spec（拦截来源文档的 LF 坐标：A 文档或父 B 全文） */
    changes: ChangeSet
    selection: Transaction['newSelection']
    cellBody?: TableCellContentRange
    /** 拦截时刻的重放宿主整篇文本快照（重放守卫：拦截以来宿主文档完全
     *  未变才重放） */
    docSnapshot: string
    /** #321 B 上下文：拦截时刻的直接父 B entry 与其实例引用（重放目标
     *  与守卫基准切到父 B——孙卡 entry.live 在重放时可能已 teardown，父
     *  引用在拦截时刻定格；实例已被销毁/替换则保守放弃重放）。null =
     *  A 主编辑器上下文（既有语义） */
    parent: { entry: EmbedEntry; instance: LiveEditorInstance } | null
  } | null = null

  /** 意图就此死亡（无确认链发起：无会话/暂停/他意图在场/会话身份缺失）
   *  时同步清删除拦截账——closePendingDelete 若滞留，mainDocChangeFilter
   *  对后续一切覆盖活跃引用区间的删除事务静默吞除（零反馈），主编辑器
   *  删除功能失效直至该 entry 离屏回收（review-loops A-1 回归） */
  private clearDeadDeleteIntent(entry: EmbedEntry): void {
    if (this.closePendingDelete?.entry === entry) {
      this.closePendingDelete = null
      this.context.onHibernateInputChanged?.()
    }
  }

  /** 显式退出意图统一入口 */
  requestClose(entry: EmbedEntry, intent: CloseIntent): void {
    if (this.context.isHibernateWriteBlocked?.()) {
      this.clearDeadDeleteIntent(entry)
      return
    }
    const live = entry.live
    if (!live || live.status !== 'bound' || !live.portId) {
      this.clearDeadDeleteIntent(entry) // 意图死亡：删除拦截账不滞留
      return // 无编辑会话（Reading 态）——退出意图无对象
    }
    if (live.suspended) {
      // 冲突暂停沿用输入保留：不弹三项关闭模态（三项冲突处理归 P2-12）；
      // 实例与输入保留（状态行既有暂停提示在场）
      this.clearDeadDeleteIntent(entry) // 意图死亡：删除拦截账不滞留
      entry.pendingCloseIntent = null
      return
    }
    if (this.closeDialog || (this.closePendingQuery && this.closePendingQuery.entry !== entry)) {
      this.clearDeadDeleteIntent(entry) // 意图死亡：删除拦截账不滞留
      return // 已有意图在处理（模态在场 / 他 entry 的 query 在途）；同 entry
      // 的在途 query 允许覆盖重发（宿主目标装载失败等无回包形态可自愈）
    }
    // 显式退出优先于等待同一笔输入落定的模式切换，避免提前解绑吞掉确认。
    if (entry.popupHost) entry.popupHost.pendingReturn = false
    if (live.instance?.hasPendingLocalInput()) {
      // IME 组合中／写入未 ack：先保留实例不吞输入，落定后重入检查最新
      // dirty（不把未提交输入误报已保存）。意图仍活着（pendingCloseIntent
      // 承载重入链），删除拦截账保留——拦截期内的后续删除本就按
      // 「先关闭当前模态」语义丢弃
      entry.pendingCloseIntent = intent
      return
    }
    const session = this.context.session()
    if (!session.sessionId || !session.docUri) {
      this.clearDeadDeleteIntent(entry) // 意图死亡：删除拦截账不滞留
      return
    }
    const reqId = ++this.closeReqSeq
    entry.pendingCloseIntent = null
    this.closePendingQuery = { entry, intent, reqId }
    this.context.onHibernateInputChanged?.()
    this.context.send({
      kind: 'refEdit.close.query',
      panelSessionId: session.sessionId,
      panelDocUri: session.docUri,
      portId: live.portId,
      fsPath: live.fsPath,
      intent,
      reqId,
    })
  }

  /** 输入落定回调（LiveEditorInstance.onLocalInputSettled）：重入挂起意图 */
  private retryPendingClose(entry: EmbedEntry): void {
    const intent = entry.pendingCloseIntent
    if (!intent || entry.pendingCloseIntent === null) {
      return
    }
    entry.pendingCloseIntent = null
    this.requestClose(entry, intent)
  }

  /** refEdit.close.state 路由：按在途 query 的 reqId 配对——dirty 弹模态；
   *  干净直接完成退出（回包是宿主权威快照，不依赖 dirty 推送时序） */
  notifyCloseState(message: Extract<HostToWebview, { kind: 'refEdit.close.state' }>): void {
    const pending = this.closePendingQuery
    if (!pending || pending.reqId !== message.reqId) {
      return
    }
    this.closePendingQuery = null
    const { entry, intent } = pending
    const live = entry.live
    if (live && live.fsPath === message.fsPath) {
      live.lastSeenVersion = Math.max(live.lastSeenVersion, message.version)
    }
    if (!message.dirty) {
      // 干净目标：无未保存修改，直接完成退出（不弹模态）
      entry.pendingCloseIntent = null
      // 宿主无法装载目标时回 version=0；以收到应答时已知的版本结算。
      this.finishClose(entry, intent, message.version || live?.lastSeenVersion || 0)
      this.context.onHibernateInputChanged?.()
      return
    }
    if (!this.isPopupRootOpen(entry) && entry.popupRoot) {
      // P2-06：浮窗已关（query 在途回包迟到）——退出意图无承载现场，
      // 不弹模态（端口已随 session.close 销毁）
      this.context.onHibernateInputChanged?.()
      return
    }
    this.openCloseDialog(entry, intent, message.version, message.relPath)
    this.context.onHibernateInputChanged?.()
  }

  /** refEdit.close.result 路由：closed 完成退出；失败保留现场；stale 重新确认。
   *  #319 按 reqId 配对（与 notifyCloseState 同口径）：模态 1 的 execute
   *  迟到结果不得驱动取消后重开的同目标模态 2（尚未发出 execute）。 */
  notifyCloseResult(message: Extract<HostToWebview, { kind: 'refEdit.close.result' }>): void {
    const dialog = this.closeDialog
    const execution = dialog?.execution
    if (!dialog || execution?.reqId !== message.reqId || dialog.entry.live?.fsPath !== message.fsPath) {
      return
    }
    if (message.outcome === 'closed') {
      const { entry, intent } = dialog
      this.closeCloseDialog()
      this.finishClose(entry, intent, execution.version)
      return
    }
    if (message.outcome === 'stale') {
      this.markCloseStale()
      dialog.execution = null // 模态保持，允许按新版本重新确认
      dialog.awaitingDeleteDecision = false
      this.context.onHibernateInputChanged?.()
      return
    }
    // save-failed / discard-failed：保留现场（模态在场 + 提示行）
    dialog.execution = null // 失败可重试
    dialog.awaitingDeleteDecision = false
    dialog.noticeEl.style.display = ''
    dialog.noticeEl.textContent = t(message.outcome === 'save-failed'
      ? 'embed.closeSaveFailed' : 'embed.closeDiscardFailed')
    this.context.onHibernateInputChanged?.()
  }

  /** 打开三项模态（自绘；默认焦点取消——回车/Enter 不会误触保存或丢弃） */
  private openCloseDialog(entry: EmbedEntry, intent: CloseIntent, version: number, relPath: string): void {
    this.closeCloseDialog() // 防御：前一模态残留
    entry.pendingCloseIntent = null
    const root = document.createElement('div')
    root.className = REF_CLOSE_DIALOG_CLASS_NAMES.backdrop
    const box = document.createElement('div')
    box.className = REF_CLOSE_DIALOG_CLASS_NAMES.box
    const titleId = `vsidian-ref-close-title-${++this.closeReqSeq}`
    box.setAttribute('role', 'dialog')
    box.setAttribute('aria-modal', 'true')
    box.setAttribute('aria-labelledby', titleId)
    const title = document.createElement('div')
    title.className = REF_CLOSE_DIALOG_CLASS_NAMES.title
    title.id = titleId
    title.textContent = t('embed.closeDialogTitle')
    const message = document.createElement('div')
    message.className = REF_CLOSE_DIALOG_CLASS_NAMES.message
    message.textContent = t('embed.closeDialogMessage', { file: relPath })
    const scope = document.createElement('div')
    scope.className = REF_CLOSE_DIALOG_CLASS_NAMES.message
    scope.textContent = t('embed.closeDialogDiscardScope')
    const notice = document.createElement('div')
    notice.className = REF_CLOSE_DIALOG_CLASS_NAMES.notice
    notice.style.display = 'none'
    const actions = document.createElement('div')
    actions.className = REF_CLOSE_DIALOG_CLASS_NAMES.actions
    const mkBtn = (kind: 'save' | 'discard' | 'cancel', labelKey: Parameters<typeof t>[0]) => {
      const btn = document.createElement('button')
      btn.type = 'button'
      btn.className = REF_CLOSE_DIALOG_CLASS_NAMES[kind]
      btn.textContent = t(labelKey)
      btn.addEventListener('click', () => this.onCloseDialogAction(kind))
      return btn
    }
    actions.appendChild(mkBtn('cancel', 'embed.closeCancel'))
    actions.appendChild(mkBtn('save', 'embed.closeSave'))
    actions.appendChild(mkBtn('discard', 'embed.closeDiscard'))
    box.appendChild(title)
    box.appendChild(message)
    box.appendChild(scope)
    box.appendChild(notice)
    box.appendChild(actions)
    root.appendChild(box)
    // 模态键盘语义：Esc = 取消（默认焦点为取消——Enter 落在取消上）
    root.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        this.onCloseDialogAction('cancel')
      }
    })
    document.body.appendChild(root)
    this.closeDialog = {
      entry, intent, version, relPath,
      execution: null,
      awaitingDeleteDecision: intent === 'delete',
      stale: false,
      root,
      noticeEl: notice,
    }
    actions.querySelector<HTMLButtonElement>(`.${REF_CLOSE_DIALOG_CLASS_NAMES.cancel}`)?.focus()
  }

  /** 关闭模态（DOM 移除 + 上下文清空） */
  private closeCloseDialog(): void {
    if (!this.closeDialog) {
      return
    }
    this.closeDialog.root.remove()
    this.closeDialog = null
    this.context.onHibernateInputChanged?.()
  }

  /** 确认期间目标被修改：stale 提示在场（重新确认；旧确认不丢弃新修改） */
  private markCloseStale(): void {
    const dialog = this.closeDialog
    if (!dialog) {
      return
    }
    dialog.stale = true
    // 基线刷新为 webview 侧最新已知版本（用户在看到提示后再次点击 = 重新
    // 确认；宿主执行时仍比对权威版本——双防线）
    dialog.version = dialog.entry.live?.lastSeenVersion ?? dialog.version
    dialog.noticeEl.style.display = ''
    dialog.noticeEl.textContent = t('embed.closeStale')
  }

  /** 模态按钮动作（真实 click 与测试钩子同一处理器） */
  private onCloseDialogAction(action: 'save' | 'discard' | 'cancel'): void {
    const dialog = this.closeDialog
    if (!dialog) {
      return
    }
    if (action === 'cancel') {
      // 取消：保留引用与当前输入；删除意图不完成（拦截 spec 丢弃，A 原
      // 引用保留）；浮窗的消隐意图一并清除（onExplicitCloseCanceled）
      this.closePendingDelete = null
      dialog.entry.pendingCloseIntent = null
      dialog.entry.popupHost?.onExplicitCloseCanceled?.()
      this.closeCloseDialog()
      return
    }
    if (this.context.isHibernateWriteBlocked?.() || dialog.execution) {
      // execute 在途（结果未回）：忽略再次动作——若放行会覆写 reqId，使
      // 首次 closed 回包按配对被丢、第二次 execute 撞版本前移回 stale，
      // 退化为一轮多余的重新确认（取消路径不受此门限制）
      return
    }
    const live = dialog.entry.live
    const session = this.context.session()
    if (!live?.portId || !session.sessionId || !session.docUri) {
      this.clearDeadDeleteIntent(dialog.entry)
      this.closeCloseDialog()
      return
    }
    const { version } = dialog
    const reqId = ++this.closeReqSeq
    dialog.execution = { reqId, version }
    this.context.onHibernateInputChanged?.()
    this.context.send({
      kind: 'refEdit.close.execute',
      panelSessionId: session.sessionId,
      panelDocUri: session.docUri,
      portId: live.portId,
      fsPath: live.fsPath,
      action,
      confirmedVersion: version,
      reqId,
    })
  }

  /** 完成退出：close/escape 切回 Reading（会话记忆——不随父级联回 Live）；
   *  delete 重放被拦的删除事务（A 写入该删除，端口随引用回收）。P2-06：
   *  浮窗根同语义（编辑会话退出、浮窗去留由浮窗侧按意图决定——消隐意图
   *  与删除引用在链路完成后关浮窗，经 onExplicitCloseSettled 通知） */
  private finishClose(entry: EmbedEntry, intent: CloseIntent, version: number): void {
    if (intent !== 'delete') {
      entry.pendingCloseIntent = null
      if (entry.live) {
        if (entry.popupHost) entry.popupHost.temporaryCaret = undefined
        entry.modeOverride = 'reading'
        this.applyInternalMode(entry)
      }
      entry.popupHost?.onExplicitCloseSettled?.(intent)
      return
    }
    this.replayPendingDelete(version)
    entry.popupHost?.onExplicitCloseSettled?.(intent)
  }

  /** 重放被拦的删除事务（守卫：拦截以来重放宿主完全未变才重放——任何
   *  漂移都保守放弃，保持现状由用户重新删除）。A 上下文入 A 主编辑器；
   *  #321 B 上下文入拦截时刻的直接父 B 编辑器（孙卡 entry.live 此时
   *  可能已 teardown——父 entry/实例引用在拦截时刻定格，实例已被销毁
   *  或替换即放弃重放） */
  private replayPendingDelete(version: number): void {
    const pending = this.closePendingDelete
    this.closePendingDelete = null
    if (!pending) {
      return
    }
    pending.entry.pendingCloseIntent = null
    let view: EditorView | null | undefined
    if (pending.parent) {
      if (pending.parent.entry.live?.instance !== pending.parent.instance) {
        return // 父 B 实例已销毁（模式切换/父回收）或重绑替换：保守放弃
      }
      view = pending.parent.instance.getView()
    } else {
      view = this.context.mainEditorView?.()
    }
    if (!view) {
      return
    }
    const current = view.state.doc.toString()
    if (current !== pending.docSnapshot) {
      return // 模态期间宿主文档（A 或父 B）被修改：不重放（保守——引用保留，用户可重删）
    }
    const confirmed = new Map(pending.confirmed).set(pending.portId, version)
    view.dispatch({
      changes: pending.changes,
      selection: pending.selection,
      annotations: [refCloseReplay.of(confirmed),
        ...(pending.cellBody ? [tableCellBodyAfterEdit.of(pending.cellBody)] : [])],
    })
  }

  /** 删除活跃引用拦截：最终变更完整覆盖任一「端口在场的嵌入
   *  引用源区间」时拒绝整笔事务并记录
   *  pendingDelete——所有命中端口确认后才写入 A。宿主外部同步放行。 */
  mainDocChangeFilter(): Extension {
    return afterLiveEditFilters((tr) => {
      if (this.context.isHibernateWriteBlocked?.() || !tr.docChanged || tr.annotation(externalSync) === true) {
        return true
      }
      const confirmed = tr.annotation(refCloseReplay)
      // 活跃端口区间（端口在场 = 引用正在编辑；区间即挂载时的源区间）。
      // P2-06：面板条目（反链/出链）触发的浮窗根是中性区间 [0,0]——引用
      // 不在 A 正文内，删除拦截不适用（否则误吞 A 文档头部的任意编辑）。
      // review-loops A-2：子卡（孙卡等）区间属直接父 B 的全文坐标空间，
      // 与 A 事务坐标不可比较（与 remapSources 的子卡跳过同口径）——数值
      // 巧合覆盖即误拦无关删除，不参与删除拦截
      const actives: EmbedEntry[] = []
      for (const entry of this.entries.values()) {
        if (entry.live?.portId && !hasCurrentCloseConfirmation(confirmed, entry.live) &&
            entry.content.source.parentInstanceId === undefined &&
            !(entry.popupRoot && entry.sourceEnd <= entry.sourceStart)) {
          actives.push(entry)
        }
      }
      if (actives.length === 0) {
        return true
      }
      const { doc, changes: edit } = embedDeletionSource(tr)
      let hit: EmbedEntry | null = null
      for (const entry of actives) {
        let matched = false
        edit.iterChanges((fromA, toA) => {
          if (!matched && fromA <= entry.sourceStart && toA >= entry.sourceEnd && toA > fromA) {
            matched = true
          }
        })
        if (!matched) {
          continue
        }
        // P2-08（#285）保文本重定位放行：覆盖区间、但事务插入文本仍逐字
        // 保留嵌入源文的结构编辑（表格列/行移动——含行对换形态、canonical
        // 整行重写、格区粘贴重建：格值/整行取原 doc 切片搬运）不是删除引用
        // ——不弹确认不吞事务；实例键迁移由 remapSources 的重定位分支承担
        //（拦截与接受后的坐标迁移复用同一重定位判定）。
        // #320 扫描预算超限同放行：超限是「无法判定存活」而非「判定已删」
        //——不命中删除拦截（不打断合法大编辑），remap 侧按超限冻结死键兜底
        const relocated = relocatedInterval(doc, edit, entry.sourceStart, entry.sourceEnd, [])
        if (relocated !== null) {
          continue // 保文本命中或预算超限：均非真删除
        }
        hit = entry
        break
      }
      const portId = hit?.live?.portId
      if (!hit || !portId) {
        return true // 不相关变更（未覆盖活跃引用区间）：放行
      }
      if (isGridCompositionPreview(tr)) return false
      if (this.closeDialog || this.closePendingDelete) {
        return false // 已有意图在处理：丢弃新命中（先关闭当前模态）
      }
      // 记录被拦事务（变更 spec + 全文快照守卫）并发起删除退出意图
      this.closePendingDelete = {
        entry: hit,
        portId,
        confirmed,
        changes: edit,
        selection: tr.newSelection,
        cellBody: tr.annotation(tableCellBodyAfterEdit),
        docSnapshot: doc.toString(),
        parent: null, // A 主编辑器上下文：重放入 A（既有语义）
      }
      this.requestClose(hit, 'delete')
      return false
    })
  }

  /** 模态是否属于该 entry（state 路由配对用） */
  private closeDialogBelongsTo(entry: EmbedEntry): boolean {
    return this.closeDialog?.entry === entry
  }

  /** 焦点所在嵌入的显式关闭（键位操作入口 embedClose；无焦点嵌入零操作） */
  closeFocused(): void {
    const entry = this.focusedLiveEntry()
    if (entry) {
      this.requestClose(entry, 'close')
    }
  }

  /** 嵌入内 Esc：非空选区先收选区（不关闭）；空选区触发显式关闭。
   *  #381 T06：候选会话在场时先豁免（return false 落穿给联想会话的 Esc
   *  ——Prec.high 先尝试，候选先关列表，下一次 Esc 才进入本关闭链） */
  private embedEscapeKeymap(entry: EmbedEntry): Extension {
    return Prec.high(keymap.of([{
      key: 'Escape',
      run: (view) => {
        if (entry.live?.instance?.hasActiveSuggestion() === true) {
          return false // 候选先关（联想会话的 Esc 消费）；本次不关卡片
        }
        const sel = view.state.selection.main
        if (!sel.empty) {
          // 先收选区（标准编辑器语义：Esc 折叠选区到光标）——默认 keymap
          // 无 Escape 绑定，这里显式处理并拦截
          view.dispatch({ selection: { anchor: sel.head } })
          return true
        }
        this.requestClose(entry, 'escape')
        return true
      },
    }]))
  }

  /** 焦点（document.activeElement）所在嵌入的 entry（无焦点嵌入 null）。
   *  P2-09（#286）嵌套结构取**最内层**命中：孙卡编辑器 dom 被父 B 的
   *  编辑器 dom 包含——焦点路由（保存/撤销/关闭/冲突动作）归最具体实例，
   *  contains 判定命中最外层会把孙卡内的 Ctrl+S 误存 B */
  private focusedLiveEntry(): EmbedEntry | null {
    const active = document.activeElement
    if (!(active instanceof Node)) {
      return null
    }
    let best: { entry: EmbedEntry; dom: HTMLElement } | null = null
    for (const entry of this.entries.values()) {
      const dom = entry.live?.instance?.getView()?.dom
      if (!dom || !dom.contains(active)) {
        continue
      }
      if (best === null || best.dom.contains(dom)) {
        best = { entry, dom }
      }
      // 互不包含（兄弟孙卡各自域内）：焦点只会落在一个 dom 内，不可达；
      // 保守保持已命中的首个
    }
    return best?.entry ?? null
  }

  /** 焦点所在嵌入的模式切换（键位入口 embedToggleMode；无焦点嵌入编辑器
   *  零操作——P2-04 评估口径保持，Reading 态切换走头部按钮） */
  toggleFocusedMode(): void {
    const entry = this.focusedLiveEntry()
    if (entry) {
      this.toggleMode(entry)
    }
  }

  /** Recolor existing Reading mounts, including manager-owned popup roots. */
  refreshCodeHighlight(): void {
    for (const handle of this.active.values()) handle.content.refreshCodeHighlight()
  }

  /** 设置热更转发（Live 扩展组 Compartment 重配随实例） */
  applySettings(values: SettingsPayload | undefined): void {
    // P2-11：留存最近快照——实例创建晚于面板装载（settings.snapshot 在
    // init 后拉取，彼时嵌入实例可能尚未 bind），新实例补发一次避免其设置
    // 回退默认值（图片粘贴总开关等实例内守卫的读取源）
    this.lastSettings = values
    for (const entry of this.entries.values()) {
      entry.live?.instance?.applySettings(values)
    }
  }

  /** 宿主明暗热跟随转发 */
  applyDarkTheme(dark: boolean): void {
    for (const entry of this.entries.values()) {
      entry.live?.instance?.applyDarkTheme(dark)
    }
  }

  /** #358 T09 生效渲染提供者变化转发（嵌入内部 Live 各自重扫围栏表并
   *  重建装饰——与明暗热跟随同款传播路径） */
  applyRendererLanguagesChanged(): void {
    for (const entry of this.entries.values()) {
      entry.live?.instance?.applyRendererLanguagesChanged()
    }
  }

  /** probe 的 scope 字段取值：markdown 装载报区间形态，pdf／未装载报空
   *  （#338 联合收宽——pdf 无文本坐标，形态区分走 probe 的 pdf 字段） */
  private probeScopeOf(loaded: EmbedLoaded | null): 'full' | 'heading' | 'block' | '' {
    if (loaded === null || !isRefLoadedMarkdown(loaded)) {
      return ''
    }
    return loaded.scope ?? ''
  }

  /** #344（P3-12 收口）：text 装载的着色 span 观测（markdown/未装载为
   *  null）。span 遍历核心经共享 probeSpanPaint */
  private probeTextPaintOf(handle: EmbedCardHandle): { coloredSpans: number; firstSpanColor: string } | null {
    if (!handle.content.isTextContent) {
      return null
    }
    return probeSpanPaint(handle.contentEl)
  }

  /** 观测探针（view.state.readingEmbed 的数据源；host 区分容器）。P2-06：
   *  浮窗根（host='hover'）不进嵌入探针——它有自己的 hoverPreview 探针，
   *  且驻留 entry 会污染嵌入 occurrence 序号 */
  probe(): EmbedCardProbe[] {
    const out: EmbedCardProbe[] = []
    for (const handle of this.active.values()) {
      if (handle.host === 'hover') {
        continue
      }
      const fmSection = handle.contentEl.querySelector('.vsidian-hover-fm')
      out.push({
        inner: handle.entry.inner,
        state: handle.display,
        note: handle.note,
        blocks: handle.contentEl.querySelectorAll(`.${READING_CLASS_NAMES.block}`).length,
        // #338/#341：text 装载无 Markdown scope 语义（窗口/落点在 textNav
        // ——探针按形态取 textStats 观测）；pdf 装载无文本区间形态（形态
        // 区分走下方 pdf 字段）——probeScopeOf 经 isRefLoadedMarkdown 收窄
        scope: this.probeScopeOf(handle.entry.loaded),
        fm: fmSection ? (handle.entry.content.fmExpanded ? 'expanded' : 'collapsed') : 'none',
        maxHeightPx: Number.parseInt(handle.scrollEl.style.maxHeight, 10) || 0,
        host: handle.host,
        // 浮层包含只读 Reading 子容器，但它的顶层归属不是正文。T06（#545）
        // 组件容器挂载（附加组件面板内容根/渲染提供者容器内）报 'addon'——
        // 与正文/浮窗/Live 三域区分（集成断言面）
        rootHost: handle.cardEl.closest('.vsidian-hover-popup') ? 'hover'
          : handle.cardEl.closest('.vsidian-addon-panel-root, [data-vsidian-graphic-provider]') ? 'addon'
          : handle.cardEl.closest('.vsidian-view-live') ? 'live' : 'reading',
        /** T06（#545）只读来源标记（组件嵌入恒 true——集成断言面） */
        readOnly: handle.entry.content.source.readOnly === true,
        // #224 内容文本字符数（集成断言未保存修改推送后的刷新可见性）
        textLen: (handle.contentEl.textContent ?? '').length,
        viewStats: handle.content.getStats(),
        // #341（P3-09）text 视图虚拟化统计（markdown 为 null）——DOM 常驻
        // 受视口/窗口约束的观测面（renderedLines 远小于 totalLines）
        textStats: handle.content.getTextStats(),
        // #344（P3-12 收口）text 视图绘制层观测（计算色断言面）
        textPaint: this.probeTextPaintOf(handle),
        internalMode: this.effectiveMode(handle.entry),
        liveBound: handle.entry.live?.portId != null,
        livePortId: handle.entry.live?.portId ?? null,
        liveDocUri: handle.entry.live?.docUri ?? null,
        liveDirty: handle.entry.live?.dirty === true,
        liveSuspended: handle.entry.live?.suspended === true,
        liveTextLen: handle.entry.live?.instance?.getView()?.state.doc.length ?? -1,
        liveImageSrcs: (handle.entry.live?.images?.activeEntries() ?? [])
          .filter((e) => e.appliedSrc !== undefined)
          .map((e) => e.appliedSrc!),
        depth: handle.entry.content.source.depth ?? 1,
        parentInstanceId: handle.entry.content.source.parentInstanceId ?? null,
        pdf: handle.pdfView !== null
          ? (() => {
              const p = handle.pdfView!.probe()
              return {
                phase: p.phase,
                page: p.page,
                totalPages: p.totalPages,
                errorReason: p.errorReason,
                mountedPages: p.mountedPages,
                canvasBytes: p.canvasBytes,
                nonWhiteRatio: p.nonWhiteRatio,
                // #339 缩放/文本层/链接层观测（集成断言面）
                zoom: p.zoom,
                textLayerPages: p.textLayerPages,
                linkAnnotations: p.linkAnnotations,
              }
            })()
          : null,
        closeDialog: this.closeDialogBelongsTo(handle.entry)
          ? (this.closeDialog!.stale ? 'stale' : 'open')
          : 'none',
        closeIntent: this.closeDialogBelongsTo(handle.entry)
          ? this.closeDialog!.intent
          : handle.entry.pendingCloseIntent ?? '',
        conflictChoice: handle.entry.live?.suspended
          ? (handle.entry.live.conflictChoiceCollapsed ? 'collapsed' : 'open')
          : 'none',
        conflictComparePending: handle.entry.live?.conflictComparePending === true,
        conflictNotice: handle.entry.live?.conflictNotice != null,
      })
    }
    return out
  }

  budgetStats(): ReturnType<RefExpansionBudget['snapshot']> {
    return this.budget.snapshot()
  }

  /** 悬停根 B 与正文卡树共用面板预算；解析字节在 DOM 挂载前准入。 */
  admitPopupRoot(instanceId: string, loaded: RefLoadedAny, bytes: number): boolean {
    this.budget.setDepthLimit(this.context.maxDepth?.() ?? REF_EXPANSION_LIMITS.defaultDepth)
    if (this.budget.reserve(instanceId, instanceId, 1) !== 'ok' ||
      this.budget.attachContent(instanceId, `${instanceId}\n${loaded.fsPath}\n${loaded.version}`, bytes) !== 'ok') {
      this.budget.release(instanceId)
      return false
    }
    return true
  }

  clearPopupRoot(instanceId: string): void {
    this.budget.clearContent(instanceId)
  }

  releasePopupRoot(instanceId: string): void {
    this.budget.release(instanceId)
  }

  /** 全部释放（syncController dispose）：卡片 DOM、B 视图与状态库。
   *  P2-04：目标端口先于状态库销毁（EditorView 销毁 + unbind 出站） */
  dispose(): void {
    for (const entry of [...this.entries.values()]) {
      if (entry.live) {
        this.teardownLive(entry)
      }
    }
    this.closeCloseDialog()
    this.closePendingDelete = null
    this.closePendingQuery = null
    for (const el of Array.from(this.active.keys())) {
      this.unmountBlock(el)
    }
    // #224 订阅随状态库整体释放（实例订阅计数回落）
    for (const entry of this.entries.values()) {
      entry.content.dispose()
      this.budget.release(entry.hostId)
    }
    this.entries.clear()
    this.heightObserver?.disconnect()
  }

  // ---- P2-04 测试钩子（宿主 embed.test.* 经 syncController 转发；驱动与
  // 用户交互同一处理器链路——模式切换走 toggleMode，输入走实例事务管线）----

  /** 按 inner 与 occurrence 序号切换内部模式（默认第 0 个匹配实例） */
  testSetMode(inner: string, mode: 'reading' | 'live', occurrence = 0): boolean {
    const entry = this.entryOfInner(inner, occurrence)
    if (!entry) {
      return false
    }
    if (this.effectiveMode(entry) !== mode) {
      this.toggleMode(entry)
    }
    return true
  }

  /** 向内部 Live 实例注入一笔输入事务（与真实键入同一管线：
   *  updateListener → recordLocalChangeSet → refEdit.message 出站） */
  typeInEmbed(inner: string, pos: number, text: string, occurrence = 0): boolean {
    const entry = this.entryOfInner(inner, occurrence)
    const view = entry?.live?.instance?.getView()
    if (!entry || !view) {
      return false
    }
    view.dispatch({ changes: { from: pos, to: pos, insert: text } })
    return true
  }

  /** #381 T06 测试钩子：嵌入实例的浏览器输入路径（execCommand——与主面板
   *  table.test.domType 同构；真实 contentEditable 输入驱动 symbol 补全与
   *  候选触发链）。焦点先落嵌入 contentDOM */
  domTypeInEmbed(inner: string, text: string, occurrence = 0): boolean {
    const entry = this.entryOfInner(inner, occurrence)
    const view = entry?.live?.instance?.getView()
    if (!entry || !view) {
      return false
    }
    view.focus()
    if (document.activeElement !== view.contentDOM) {
      return false
    }
    document.execCommand('insertText', false, text)
    return true
  }

  /** #381 T06 测试钩子：嵌入实例派发 keydown（候选会话键走同一 keymap
   *  优先级链——与主面板 table.test.key 同构的键名映射） */
  keyInEmbed(inner: string, key: string, occurrence = 0): boolean {
    const entry = this.entryOfInner(inner, occurrence)
    const view = entry?.live?.instance?.getView()
    if (!entry || !view) {
      return false
    }
    const mapped: Record<string, string> = {
      enter: 'Enter', down: 'ArrowDown', up: 'ArrowUp', escape: 'Escape', tab: 'Tab',
      backspace: 'Backspace', delete: 'Delete',
    }
    view.contentDOM.dispatchEvent(
      new KeyboardEvent('keydown', {
        key: mapped[key] ?? key,
        bubbles: true,
        cancelable: true,
      }),
    )
    return true
  }

  testConfirmWikilinkFile(inner: string, message: Extract<HostToWebview, { kind: 'wikilink.test.confirmFile' }>): void {
    this.entryOfInner(inner, 0)?.live?.instance?.testConfirmWikilinkFile(message)
  }

  /** P2-11（#288）手动刷新广播：向全部活跃目标端口发 refresh.request（经
   *  refEdit.message 信封进 B 会话——宿主清 B 解析缓存并推进资源代次后，
   *  refresh.invalidated 经信封回推驱动 live.images 全量失效重挂）。与 A
   *  面板自身的 refresh.request 同发（工具栏刷新按钮的面板级语义：面板内
   *  全部资源刷新，内部 Live 的 B 图不在 A 会话缓存里，不经端口刷不动） */
  refreshLiveResources(): void {
    const session = this.context.session()
    if (!session.sessionId || !session.docUri) {
      return
    }
    for (const entry of this.entries.values()) {
      const live = entry.live
      if (!live?.portId || !live.docUri) {
        continue
      }
      live.refreshReqSeq += 1
      this.context.send({
        kind: 'refEdit.message',
        panelSessionId: session.sessionId,
        panelDocUri: session.docUri,
        portId: live.portId,
        fsPath: live.fsPath,
        message: {
          kind: 'refresh.request',
          sessionId: live.portId,
          docUri: live.docUri,
          reqId: live.refreshReqSeq,
        },
      })
    }
  }

  /** P2-11（#288）测试钩子：向指定嵌入实例注入图片粘贴载荷（与真实 paste
   *  拦截同一实例管线——reqId 分配/在途登记/refEdit.message 信封出站；宿主
   *  测试无法向 webview 派发真实剪贴板事件） */
  testPasteImage(
    inner: string,
    payload: { mime: string; dataBase64: string; fileNameHint?: string },
    occurrence = 0,
  ): boolean {
    const entry = this.entryOfInner(inner, occurrence)
    const instance = entry?.live?.instance
    if (!entry || !instance) {
      return false
    }
    return instance.pasteImageFromTest(payload)
  }

  /** P2-10 测试钩子配套：聚焦指定嵌入的内部 Live 编辑器（可选设置光标/
   *  选区；焦点目标分派按真实 activeElement 判定——与用户点击编辑器同一
   *  语义） */
  focusEmbed(inner: string, pos?: number, to?: number, occurrence = 0): boolean {
    const entry = this.entryOfInner(inner, occurrence)
    const view = entry?.live?.instance?.getView()
    if (!entry || !view) {
      return false
    }
    const anchor = typeof pos === 'number' ? Math.min(pos, view.state.doc.length) : undefined
    if (anchor !== undefined) {
      const head = typeof to === 'number'
        ? Math.min(Math.max(to, 0), view.state.doc.length)
        : anchor
      view.dispatch({ selection: { anchor, head } })
    }
    view.focus()
    return true
  }

  /** 按 inner 与 occurrence 序号保存目标 */
  testSave(inner: string, occurrence = 0): boolean {
    const entry = this.entryOfInner(inner, occurrence)
    if (!entry?.live?.portId) {
      return false
    }
    this.saveLive(entry)
    return true
  }

  /** 按 inner 与 occurrence 序号转发撤销/重做（实例竞态守卫后出站；
   *  与真实键入 Mod-Z 同一请求管线） */
  testHistory(inner: string, op: 'undo' | 'redo', occurrence = 0): boolean {
    const entry = this.entryOfInner(inner, occurrence)
    const instance = entry?.live?.instance
    if (!instance) {
      return false
    }
    return instance.requestHistory(op)
  }

  /** 以给定端口身份伪造一笔 edit.request 出站（宿主侧去重/拒收/暂停的
   *  目标文本断言载体；repeat 同 seq 重复发送） */
  testPortWrite(spec: {
    portId: string
    fsPath: string
    seq: number
    baseVersion: number
    offset: number
    length: number
    text: string
    repeat?: number
  }): boolean {
    const session = this.context.session()
    if (!session.sessionId || !session.docUri) {
      return false
    }
    const message = {
      kind: 'edit.request' as const,
      sessionId: spec.portId,
      docUri: '',
      seq: spec.seq,
      baseVersion: spec.baseVersion,
      changes: [{ offset: spec.offset, length: spec.length, text: spec.text }],
    }
    // docUri 须为端口 B 的规范身份（宿主按会话校验）：从在场端口取同目标值
    for (const entry of this.entries.values()) {
      if (entry.live?.portId === spec.portId && entry.live.fsPath === spec.fsPath) {
        message.docUri = entry.live.docUri ?? ''
        break
      }
    }
    if (!message.docUri) {
      // 端口已释放（迟到写入场景）：docUri 无法从状态库取——宿主在端口
      // 查找阶段即拒收，空串不构成绕过
      message.docUri = ''
    }
    for (let i = 0; i < Math.max(1, spec.repeat ?? 1); i++) {
      this.context.send({
        kind: 'refEdit.message',
        panelSessionId: session.sessionId,
        panelDocUri: session.docUri,
        portId: spec.portId,
        fsPath: spec.fsPath,
        message,
      })
    }
    return true
  }

  private entryOfInner(inner: string, occurrence: number): EmbedEntry | undefined {
    // 测试钩子的 occurrence 序号 = 文档序（sourceStart 排序）在场的第 N 个：
    // entries 的 Map 插入序随 LRU touchEntry 重排（P2-05 实测翻车），且漂移
    // 死键（父文本变更后旧区间 entry，无在场 handle、无 live）会占序号槽位
    // ——两者都让 occurrence:N 指向错误实例
    const matches = [...this.entries.values()]
      .filter((e) => e.inner === inner && !e.popupRoot)
      .filter((e) => [...this.active.values()].some((h) => h.entry === e && h.host !== 'hover'))
      .sort((a, b) => a.sourceStart - b.sourceStart)
    return matches[occurrence]
  }

  // ---- P2-05（#282）测试钩子（宿主 embed.test.* 经 syncController 转发；
  // 与用户交互同一处理器链路）----

  /** 触发指定嵌入的显式关闭意图（三径同 requestClose） */
  testClose(inner: string, intent: CloseIntent, occurrence = 0): boolean {
    const entry = this.entryOfInner(inner, occurrence)
    if (!entry) {
      return false
    }
    this.requestClose(entry, intent)
    return true
  }

  /** 点击关闭确认模态按钮（真实 click 同一处理器） */
  testDialogAction(action: 'save' | 'discard' | 'cancel'): boolean {
    if (!this.closeDialog) {
      return false
    }
    this.onCloseDialogAction(action)
    return true
  }

  /** P2-12（#289）测试钩子：触发指定嵌入的冲突三项动作（与选择条按钮 /
   *  键位操作同一处理器 onConflictAction；reopen 为收起态的再展开入口） */
  testConflictAction(
    inner: string,
    action: 'compare' | 'discard' | 'cancel' | 'reopen',
    occurrence = 0,
  ): boolean {
    const entry = this.entryOfInner(inner, occurrence)
    if (!entry) {
      return false
    }
    this.onConflictAction(entry, action)
    return true
  }

  /** 在主编辑器派发删除指定引用行的事务（真实事务管线；命中活跃引用
   *  区间走拦截确认链路）。行范围由嵌入源区间所在行推导（整行含换行） */
  testDeleteRef(inner: string, occurrence = 0): boolean {
    const entry = this.entryOfInner(inner, occurrence)
    const view = this.context.mainEditorView?.()
    if (!entry || !view) {
      return false
    }
    const doc = view.state.doc
    if (entry.sourceStart > doc.length || entry.sourceEnd > doc.length) {
      return false
    }
    const line = doc.lineAt(Math.min(entry.sourceStart, doc.length))
    const to = line.number < doc.lines ? line.to + 1 : line.to // 含行尾换行
    view.dispatch({ changes: { from: line.from, to } })
    return true
  }

  /** #321 测试钩子：在指定孙卡的直接父 B 编辑器派发删除其引用行的事务
   *  （真实事务管线；命中活跃孙卡区间走 B 侧拦截确认链路——与
   *  testDeleteRef 同形态，宿主换直接父 B 的内部编辑器） */
  testDeleteChildRef(inner: string, occurrence = 0): boolean {
    const entry = this.entryOfInner(inner, occurrence)
    const parentId = entry?.content.source.parentInstanceId
    if (!entry || parentId === undefined) {
      return false
    }
    const view = this.entryOfHostId(parentId)?.live?.instance?.getView()
    if (!view) {
      return false
    }
    const doc = view.state.doc
    if (entry.sourceStart > doc.length || entry.sourceEnd > doc.length) {
      return false
    }
    const line = doc.lineAt(Math.min(entry.sourceStart, doc.length))
    const to = line.number < doc.lines ? line.to + 1 : line.to // 含行尾换行
    view.dispatch({ changes: { from: line.from, to } })
    return true
  }

  /** 设置指定嵌入内部 Live 实例的选区（Esc 分径测试：非空选区先收选区） */
  testSetSelection(inner: string, anchor: number, head: number, occurrence = 0): boolean {
    const view = this.entryOfInner(inner, occurrence)?.live?.instance?.getView()
    if (!view) {
      return false
    }
    view.dispatch({ selection: { anchor, head } })
    return true
  }

  // ---- 内部 ----

  /** P2-07 按 hostId 查在场/状态库 entry（父子链、宿主拒绝与浮层锁的
   *  身份解析——entries 的 Map 键是坐标键，hostId 需遍历；上限 64 条） */
  private entryOfHostId(hostId: string): EmbedEntry | undefined {
    for (const entry of this.entries.values()) {
      if (entry.hostId === hostId) {
        return entry
      }
    }
    return undefined
  }

  /** LRU 触达：重插到 Map 尾部（插入序 = 淘汰序，hoverSourceFsPaths 先例） */
  private touchEntry(entry: EmbedEntry): void {
    this.entries.delete(entry.key)
    this.entries.set(entry.key, entry)
  }

  /** 物理驻留按 occurrence 分开收费；同目标解析缓存命中只省计算与读。 */
  private dataKey(entry: EmbedEntry, loaded: EmbedLoaded): string {
    return `${entry.key}\n${loaded.fsPath}\n${loaded.version}`
  }

  /**
   * 状态库有界淘汰（#224）：语义键条目超上限时按最近触达淘汰死键——
   * 父文档文本变更后漂移的旧键（无在场 handle、长期未挂载）。**仍有效
   * 实例不淘汰**（在场挂载或最近挂载过的 entry 位于 MRU 端；防御性跳过
   * 仍有在场 handle 的条目——视口内的实例状态不受离屏回收与淘汰影响）。
   * 被淘汰条目的目标订阅配对释放。
   */
  private evictEntriesIfNeeded(): void {
    while (this.entries.size > HOVER_REFRESH_DEFAULTS.embedEntryLimit) {
      const victim = this.entries.keys().next().value
      if (victim === undefined) {
        break
      }
      const entry = this.entries.get(victim)!
      const mounted = [...this.active.values()].some((h) => h.entry === entry)
      if (mounted) {
        // 队首仍挂载（全部条目在场的极端文档）：不淘汰有效实例，容忍
        // 超限（在场卡片数由视口窗口约束，实际上界远低于上限）
        break
      }
      this.entries.delete(victim)
      entry.content.dispose()
      this.budget.release(entry.hostId)
    }
  }

  /** #224 目标订阅登记（幂等；成功装载后调用。目标身份变化先释放旧订阅） */
  private watchEntry(entry: EmbedEntry, sourceLeaseId?: string): void {
    if (!entry.loaded) {
      return
    }
    // 同一回包会应用到 Reading/Live 两个 handle；同一 lease 只交接一次。
    if (entry.watchedFsPath === entry.loaded.fsPath &&
      (sourceLeaseId === undefined || entry.watchLeaseId === sourceLeaseId)) {
      return
    }
    const session = this.context.session()
    if (!session.sessionId || !session.docUri) {
      return
    }
    if (entry.watchedFsPath !== null && entry.watchedFsPath !== entry.loaded.fsPath) {
      this.sendUnwatch(entry.watchedFsPath, entry.hostId)
    }
    entry.watchedFsPath = entry.loaded.fsPath
    entry.watchLeaseId = sourceLeaseId ?? null
    this.context.send({
      kind: 'hover.watch',
      sessionId: session.sessionId,
      docUri: session.docUri,
      fsPath: entry.watchedFsPath,
      instanceId: entry.hostId,
      ...(sourceLeaseId !== undefined ? { sourceLeaseId } : {}),
    })
  }

  /** #224 目标订阅释放（dispose / LRU 淘汰；幂等） */
  private unwatchEntry(entry: EmbedEntry): void {
    if (entry.watchedFsPath === null) {
      return
    }
    const fsPath = entry.watchedFsPath
    entry.watchedFsPath = null
    entry.watchLeaseId = null
    this.sendUnwatch(fsPath, entry.hostId)
  }

  /** #224 订阅释放消息出站 */
  private sendUnwatch(fsPath: string, instanceId: string): void {
    const session = this.context.session()
    if (!session.sessionId || !session.docUri) {
      return
    }
    this.context.send({
      kind: 'hover.unwatch',
      sessionId: session.sessionId,
      docUri: session.docUri,
      fsPath,
      instanceId,
    })
  }

  /** 发起装载请求（复用悬停文档访问通道；只读消息不进 edit.request）。
   *  silent = #224 变更刷新的静默重载：不切 loading 态（旧内容保留到新
   *  回包重建，无闪烁）；heal = P1-2 过期回包的自愈重发（循环防护标记） */
  private requestLoad(
    handle: EmbedCardHandle,
    opts?: { silent?: boolean; heal?: boolean; reload?: boolean; previewOnly?: boolean },
  ): void {
    const session = this.context.session()
    if ((handle.entry.content.source.depth ?? 1) > (this.context.maxDepth?.() ?? REF_EXPANSION_LIMITS.defaultDepth)) {
      this.applyDisplay(handle, 'error', t('hover.errorDepth'), 'depth')
      return
    }
    this.budget.setDepthLimit(this.context.maxDepth?.() ?? REF_EXPANSION_LIMITS.defaultDepth)
    const admission = this.budget.reserve(handle.entry.content.source.treeId ?? handle.entry.hostId,
      handle.entry.hostId, handle.entry.content.source.depth ?? 1)
    if (admission !== 'ok') {
      this.applyDisplay(handle, 'error', t(admission === 'depth' ? 'hover.errorDepth' : 'hover.errorBudget'), admission === 'depth' ? 'depth' : 'budget')
      return
    }
    if (!session.sessionId || !session.docUri) {
      // 会话未就绪：保持壳与 loading 文案（init 后视图重建触发重挂载发请求）
      this.applyDisplay(handle, 'loading', t('embed.loading'))
      return
    }
    const reqId = ++this.reqSeq
    handle.entry.lastReq = { instanceId: handle.instanceId, reqId, previewOnly: opts?.previewOnly }
    handle.entry.healReqId = opts?.heal === true ? reqId : null
    if (!opts?.silent) {
      this.applyDisplay(handle, 'loading', t('embed.loading'))
    }
    this.context.send({
      kind: 'hover.request',
      retainSource: true,
      // P2-03（#280）：changed 失效重载与过期自愈都是已打开实例的重读——
      // 锚点缺失不切成错误页（宿主宽容回全文）；首挂载不带（严格验证）
      ...(opts?.reload === true ? { anchorOptional: true } : {}),
      sessionId: session.sessionId,
      docUri: session.docUri,
      reqId,
      instanceId: handle.instanceId,
      sourceStart: handle.entry.sourceStart,
      sourceEnd: handle.entry.sourceEnd,
      target: handle.entry.inner,
      occurrenceId: handle.entry.hostId,
      ...(handle.entry.content.source.parentInstanceId !== undefined ? { source: {
        parentInstanceId: handle.entry.content.source.parentInstanceId,
        sourceDocUri: handle.entry.content.source.sourceDocUri,
      } } : {}),
      // T06（#545）附加组件嵌入挂载：来源覆盖随请求出站（宿主按来源实例
      // 解析相对路径并校验已送达目标资格——与 T05 浮窗同链路；与 child
      // source 形态互斥，结构上不同时在场）
      ...(handle.entry.addonSource !== null ? { addonSource: handle.entry.addonSource } : {}),
    })
  }

  /** 成功回包：缓存 + 渲染（在场路径）。#333（P3-01）：经
   *  refLoadedContentOfResult 类型化装载入口（contentKind 分派）——kind
   *  与载荷不匹配返回 null，按不可应用回包处理：释放租约、清在途配对、
   *  错误分态（不入装载缓存、不触发 refEdit 写端口——非 markdown 载荷
   *  结构上到不了装载与端口绑定路径）。
   *  #336：image 载荷对卡片路径不可应用（图片嵌入经装饰/渲染层分流图片
   *  管线，不经卡片请求——防御性第二道防线与 #333 同口径）。
   *  #338（P3-06）：pdf 载荷在此分派到 PDF 视图（applyPdfLoaded——嵌入
   *  卡侧挂 PdfHoverView 实例，不进 Markdown Reading 装载链） */
  private applyResult(handle: EmbedCardHandle, message: Extract<HoverPreviewResult, { ok: true }>, previewOnly: boolean): void {
    if ((handle.entry.content.source.depth ?? 1) > (this.context.maxDepth?.() ?? REF_EXPANSION_LIMITS.defaultDepth)) {
      releaseRefSourceLease(this.context, message.sourceLeaseId)
      handle.entry.lastReq = null
      this.applyDisplay(handle, 'error', t('hover.errorDepth'), 'depth')
      return
    }
    const converted = refLoadedContentOfResult(message)
    if (previewOnly && (converted === null || !isRefLoadedMarkdown(converted))) {
      handle.entry.lastReq = null
      handle.entry.pendingMarkdownPreview = undefined
      releaseRefSourceLease(this.context, message.sourceLeaseId)
      return
    }
    // #336：image 载荷对卡片路径不可应用（图片嵌入经装饰/渲染层分流图片
    // 管线，不经卡片请求——防御性第二道防线与 #333 同口径）；#341：text
    // 载荷接入卡片装载（同一 TextRefView 渲染管线）；#338：pdf 载荷接入
    // 卡片装载（侧挂 PDF 视图）；其余不可应用形态（web）释放租约呈现错误分态
    const loaded = converted !== null && (isRefLoadedMarkdown(converted) || isTextLoaded(converted) || isRefLoadedPdf(converted)) ? converted : null
    if (loaded === null) {
      releaseRefSourceLease(this.context, message.sourceLeaseId)
      handle.entry.lastReq = null
      this.applyDisplay(handle, 'error', refErrorText('read-failed', targetOfInner(handle.entry.inner)), 'read-failed')
      return
    }
    handle.entry.lastReq = null
    handle.entry.lastKnown = { fsPath: loaded.fsPath, version: loaded.version }
    if (isRefLoadedPdf(loaded)) {
      this.applyPdfLoaded(handle, loaded, message.sourceLeaseId)
      return
    }
    this.applyLoaded(handle, loaded, message.sourceLeaseId, previewOnly)
  }

  /** 装载结果渲染（首载与缓存重挂共用）：B Reading 视图 + 状态恢复。
   *  #224 刷新路径（在场 handle）：滚动位置先取当前值（重挂路径 scrollEl
   *  新建为 0，保留 entry 旧值），重建后经既有 rAF 恢复；目标订阅登记。
   *  P2-04：Reading 呈现**先于端口绑定保留**——bind 回执到达前内容视图
   *  在场（伪宿主/慢宿主不回 bind 时卡片不空白），绑定成功经
   *  applyInternalDom 切换到编辑器容器；生效内部模式为 Live 时随后发起
   *  端口绑定（装载完成的 watch 固定是宿主 bind 校验的前置）。 */
  private applyLoaded(handle: EmbedCardHandle, loaded: EmbedLoaded, sourceLeaseId?: string, previewOnly = false): void {
    if (isRefLoadedPdf(loaded)) {
      // 防御性入口归一（外部调用点已分流；联合收窄保证下方 render 只见 markdown）
      this.applyPdfLoaded(handle, loaded, sourceLeaseId)
      return
    }
    if (handle.scrollEl.scrollTop > 0) {
      handle.entry.content.scrollTop = handle.scrollEl.scrollTop // 刷新前保存
    }
    const registered = this.markdownPreviewFor(handle, loaded)
    if (previewOnly && !registered && handle.display === 'content') {
      // 提供者撤销或不再匹配：专用探测不能重画原生内容。
      handle.entry.pendingMarkdownPreview = undefined
      releaseRefSourceLease(this.context, sourceLeaseId)
      return
    }
    const waiting = (registered !== undefined || handle.entry.pendingMarkdownPreview === true)
      && this.delayMarkdownPreviewForInput(handle.entry)
    if (waiting && handle.display === 'content') {
      // 读回时仍有人在卡片树内编辑：不重建旧容器，也不迁移来源租约。
      releaseRefSourceLease(this.context, sourceLeaseId)
      return
    }
    handle.entry.loaded = loaded
    this.touchEntry(handle.entry) // LRU 触达（仍有效实例）
    if (!waiting) handle.entry.pendingMarkdownPreview = undefined
    const preview = waiting ? undefined : registered
    handle.entry.markdownPreview = preview?.registration
    handle.markdownPreview?.stop()
    handle.markdownPreview = undefined
    const admit = (bytes: number) => {
      const borrowers = [...this.active.values()].filter((h) => h.entry === handle.entry).length
      if (this.budget.attachContent(handle.entry.hostId, this.dataKey(handle.entry, loaded),
        bytes * Math.max(1, borrowers)) !== 'ok') return false
      handle.entry.parseBytes = bytes
      // 先交接新版本来源，再挂子块；宿主 FIFO 消息中 C 读取不能先于 B 的
      // 新版本关系登记（同 fsPath 未保存刷新尤其需要此顺序）。
      this.watchEntry(handle.entry, sourceLeaseId)
      return true
    }
    const mounted = preview ? admit(loaded.text.length * 2 + 512) : handle.content.render(loaded, admit, () => {
      // 重新核算切块预算；不重复使用首次打开时的临时来源租约。
      if (handle.entry.loaded === loaded) this.applyLoaded(handle, loaded)
    })
    if (!mounted) {
      releaseRefSourceLease(this.context, sourceLeaseId)
      handle.entry.loaded = null
      handle.entry.markdownPreview = undefined
      this.budget.release(handle.entry.hostId)
      this.applyDisplay(handle, 'error', t('hover.errorBudget'), 'budget')
      return
    }
    if (preview) {
      handle.entry.pendingReadingRefresh = false
      if (handle.entry.live) this.teardownLive(handle.entry, { keepContentBudget: true })
      const container = document.createElement('div')
      const abort = new AbortController()
      handle.content.mountCustomContent(container)
      handle.markdownPreview = {
        ...preview,
        signal: abort.signal,
        stop: () => { abort.abort(); container.remove() },
      }
      void Promise.resolve().then(() => {
        if (!abort.signal.aborted) return preview.registration.provider.mount(container, preview.target, abort.signal)
      }).catch(error => {
        if (!abort.signal.aborted) preview.registration.reportFault(error)
      })
      this.applyInternalDom(handle)
    }
    if (this.effectiveMode(handle.entry) === 'live') {
      this.ensureLivePort(handle.entry)
    }
    // #341：装载形态确定后收敛模式 chrome（text 隐藏模式按钮——装载前
    // 未知形态时按钮在场，此处按 loaded 形态收敛；markdown 路径幂等）
    this.refreshModeChrome(handle)
    // 顶部文件名：装载后为目标根内相对路径
    const titleEl = handle.cardEl.querySelector<HTMLElement>(`.${EMBED_CARD_CLASS_NAMES.title}`)
    if (titleEl) {
      titleEl.textContent = loaded.relPath
    }
    this.applyDisplay(handle, 'content', loaded.relPath)
    // #223 布局联动：loading→content 的高度跳变立即唤醒 CM6 测量（Live
    // 挂载的行高/block widget 高度缓存）；后续异步变化（图片晚到）由
    // ResizeObserver 兜底通知
    this.context.requestMeasure?.()
    // 滚动位置恢复（重挂路径；首载 scrollTop 为 0 无操作）。恢复必须延迟
    // 一帧：宿主元素可能尚未进 DOM（Reading 侧块挂载钩子先于 append、
    // Live 侧 widget toDOM 后续才插入），此刻 scrollEl 无布局（scrollHeight
    // 为 0），同步赋值会被浏览器钳到 0——下一帧宿主已入 DOM，布局可用。
    // 刷新路径（在场 handle）本可同步恢复，但内容重建后的布局重排与
    // rAF 同帧完成，统一走延迟一帧保持两路径一致
    handle.content.restoreScroll(true)
    // #224 目标订阅（成功装载后；幂等——目标身份变化时先释放旧订阅）
  }

  private markdownPreviewTarget(handle: EmbedCardHandle, loaded: EmbedLoaded) {
    if (!isRefLoadedMarkdown(loaded) || loaded.scope !== 'full' || loaded.range.start !== 0) return
    // 首行定位（含刷新时钳到首行）也是显式选择，不因偏移为 0 而接管。
    if (loaded.selector?.kind === 'full' && loaded.selector.line !== undefined) return
    const source = handle.entry.content.source
    // 只接管正文嵌入。组件引用的 readOnly 逐层继承；普通浮窗子卡按引用树根识别。
    if (handle.host === 'hover' || source.readOnly) return
    if (source.parentInstanceId !== undefined) {
      const root = source.treeId !== undefined ? this.entryOfHostId(source.treeId) : undefined
      if (!root || root.popupRoot) return
    }
    const { fsPath, relPath, text } = loaded
    return { fsPath, relPath, text }
  }

  private markdownPreviewFor(handle: EmbedCardHandle, loaded: EmbedLoaded) {
    const target = this.markdownPreviewTarget(handle, loaded)
    if (!target) return
    const registration = this.context.markdownPreview?.(target)
    if (registration) return { registration, target }
  }

  private *embedAncestors(entry: EmbedEntry): Iterable<EmbedEntry> {
    for (let current: EmbedEntry | undefined = entry; current !== undefined;) {
      yield current
      const parentId: string | undefined = current.content.source.parentInstanceId
      current = parentId === undefined ? undefined : this.entryOfHostId(parentId)
    }
  }

  private delayMarkdownPreviewForInput(entry: EmbedEntry): boolean {
    // 重画当前卡会卸载整个子树，包括正在编辑的多层正文引用。
    for (const candidate of this.entries.values()) {
      if (candidate.live?.suspended || candidate.live?.instance?.hasPendingLocalInput()) {
        for (const ancestor of this.embedAncestors(candidate)) {
          if (ancestor !== entry) continue
          entry.pendingMarkdownPreview = true
          return true
        }
      }
    }
    return false
  }

  private retryPendingMarkdownPreview(entry: EmbedEntry, live: EmbedLiveState): void {
    const waiting = [...this.embedAncestors(entry)].filter(candidate => candidate.pendingMarkdownPreview).reverse()
    if (waiting.length === 0) return
    // 等本次输入回执栈结束，再决定是否接管并销毁当前编辑器。
    queueMicrotask(() => {
      if (entry.live !== live) return
      for (const candidate of waiting) {
        if (!candidate.pendingMarkdownPreview || this.delayMarkdownPreviewForInput(candidate)) continue
        candidate.pendingReadingRefresh = true
        this.refreshMarkdownPreviews({ added: true, entry: candidate })
      }
    })
  }

  refreshMarkdownPreviews({ added = false, entry: only }: { added?: boolean; entry?: EmbedEntry } = {}): void {
    for (const handle of [...this.active.values()]) {
      const entry = handle.entry
      if (this.active.get(handle.hostEl) !== handle || (only && entry !== only)) continue
      const loaded = entry.loaded
      const preview = handle.markdownPreview
      if (!loaded) {
        // A silent reload leaves the old rendering in place while the host reads again.
        // Revoking its provider must not wait for that response.
        if (preview && this.context.markdownPreview?.(preview.target) !== preview.registration) {
          this.budget.clearContent(handle.entry.hostId)
          this.applyDisplay(handle, 'loading', t('embed.loading'))
          this.refreshModeChrome(handle)
        }
        if (added && entry.pendingMarkdownPreview && entry.lastReq === null && !this.delayMarkdownPreviewForInput(entry)) {
          // 普通失效已清空缓存：等子卡输入落定后重新建立正文快照。
          this.restoreReadingDisplay(entry)
        }
      } else if (entry.lastReq === null) {
        const target = this.markdownPreviewTarget(handle, loaded)
        if (!target) continue
        if (added && (entry.pendingReadingRefresh || (entry.live && entry.live.lastSeenVersion > loaded.version))) {
          entry.pendingMarkdownPreview = true
          if (!this.delayMarkdownPreviewForInput(entry)) {
            entry.pendingReadingRefresh = true
            this.restoreReadingDisplay(entry, true)
          }
          continue
        }
        const registration = this.context.markdownPreview?.(target)
        if (!registration) entry.pendingMarkdownPreview = undefined
        if (registration !== preview?.registration && (!registration || !this.delayMarkdownPreviewForInput(entry))) {
          this.applyLoaded(handle, loaded)
        }
      }
    }
  }

  /**
   * #338（P3-06）PDF 装载渲染：嵌入卡侧挂 PDF 视图实例（PdfHoverView 挂
   * 卡片滚动区内，按页 canvas 池全文滚动——容器只负责尺寸、挂载与焦点；
   * 同 URI 多 occurrence 经共享文档存储复用文档数据，滚动/生命周期各自
   * 独立）。只读卡壳：Reading/Live 容器与模式/保存/关闭入口让位；occurrence
   * 浏览位置（entry.pdfPage）优先于载荷初始页——重挂与文件替换重载按它
   * 恢复（合法钳制），初次装载用双链 #page=N 解析产物。
   */
  private applyPdfLoaded(handle: EmbedCardHandle, loaded: RefLoadedPdfContent, sourceLeaseId?: string): void {
    if (handle.scrollEl.scrollTop > 0) {
      handle.entry.content.scrollTop = handle.scrollEl.scrollTop // 刷新前保存
    }
    handle.entry.loaded = loaded
    this.touchEntry(handle.entry) // LRU 触达（仍有效实例）
    // 预算：源字节逻辑费用（PDF 解码内存不占文本预算——三期「不能用 2MiB
    // 文本预算套作 PDF 解码内存」口径；canvas 费用由 PDF_SCROLL_LIMITS 自持）
    const borrowers = [...this.active.values()].filter((h) => h.entry === handle.entry).length
    if (this.budget.attachContent(handle.entry.hostId, this.dataKey(handle.entry, loaded),
      loaded.bytes * Math.max(1, borrowers)) !== 'ok') {
      releaseRefSourceLease(this.context, sourceLeaseId)
      handle.entry.loaded = null
      this.budget.release(handle.entry.hostId)
      this.applyDisplay(handle, 'error', t('hover.errorBudget'), 'budget')
      return
    }
    handle.entry.parseBytes = loaded.bytes
    // 先交接新版本来源（同 fsPath 未保存刷新需要此顺序），再挂视图
    this.watchEntry(handle.entry, sourceLeaseId)
    // 只读卡壳：容器与编辑入口让位（PDF 无内部模式切换/dirty/关闭语义）
    this.applyInternalDom(handle)
    handle.modeBtn.style.display = 'none'
    handle.modeBtn.tabIndex = -1
    handle.saveBtn.style.display = 'none'
    handle.closeBtn.style.display = 'none'
    if (handle.pdfView === null) {
      // #339 外链通道：PDF 内 http(s) 链接的显式点击经面板会话发
      // link.activate（无 sourceDocUri——PDF 不是文档解析语境；宿主按
      // external 白名单 openExternal，与 #342 web 卡片同款）。卡片保持在场
      handle.pdfView = new PdfHoverView(handle.scrollEl, {
        onExternalUrl: (url) => {
          const ses = this.context.session()
          if (!ses.sessionId || !ses.docUri) {
            return
          }
          this.context.send({
            kind: 'link.activate',
            sessionId: ses.sessionId,
            docUri: ses.docUri,
            href: url,
            srcStart: 0,
            srcEnd: 0,
          })
        },
      })
      // 视图随挂载释放（content.onDispose 链）；occurrence 浏览位置先存
      // entry（重挂与新版本重载的恢复位）
      handle.content.onDispose(() => {
        const view = handle.pdfView
        if (view !== null) {
          const page = view.probe().page
          if (page > 0) handle.entry.pdfPage = page
          view.dispose()
          handle.pdfView = null
        }
      })
    }
    // 先建视口再装载（loading 期滚动区隐藏会取不到内容宽——content 态
    // 建立视口后 ResizeObserver 兜底宽度变化的重排）。评审 P2：这是预布局
    // 可见态而非首载终态——deferFirstOutcome 不兑现首结局（PDF 失败时才
    // 翻得回来；show 完成后按最终 phase 兑现，T05 浮窗 show 后结算同款）
    this.applyDisplay(handle, 'content', loaded.relPath, undefined, { deferFirstOutcome: true })
    const inner = handle.scrollEl.clientWidth
    const width = inner > 0 ? inner - 16 : 400
    // occurrence 浏览位置（entry.pdfPage）优先于载荷初始页——resume 语义
    //（E-2）：记忆路径（重挂/删除恢复链——视图页码已清零）越界钳制而非
    // 报错；双链初始页（loaded.page，用户手写锚点）不传 resume，保持初次
    // 非法就地报错（#337 契约）
    const resume = handle.entry.pdfPage > 0
    const page = resume ? handle.entry.pdfPage : loaded.page
    void handle.pdfView.show(loaded.uri, page, width, resume).then((applied) => {
      const view = handle.pdfView
      if (!applied || view === null) {
        // 被取代/已释放的迟到结果：不兑现（释放路径已作废首结局；新代次
        // show 由自己的回调兑现——既有代次守卫契约）
        if (view === null) releaseRefSourceLease(this.context, sourceLeaseId)
        return
      }
      const probe = view.probe()
      if (probe.phase === 'error') {
        releaseRefSourceLease(this.context, sourceLeaseId)
        this.applyDisplay(handle, 'error',
          pdfErrorText(probe.errorReason === '' ? 'resource' : probe.errorReason, probe.requestedPage, probe.totalPages))
      } else if (probe.phase === 'content') {
        // 首载终态：定位页呈现落定才兑现成功句柄（show 契约：resolve(true)
        // ⟹ phase ∈ {content, error}——取消不解除等待、重排取消由替代绘制
        // 接续、同 URI 重入等待当前绘制，评审 P2。markdown/text 无异步尾巴
        // 不经此路径——时序不被拖慢）
        this.settleFirstOutcomeIfPending(handle.entry, { ok: true })
        if (page !== undefined && page > 1 && probe.page !== page) {
          // #338：loading 期滚动区布局未定（挂载瞬间 clientHeight 不足使
          // scrollToPage 的 scrollTop 写入被钳回 0——页码观感退回第一页）。
          // 内容态建立后重定位到目标页（重定位钳制语义，与浮层 applyHover
          // PdfContent 的 locateTo 同口径，非初次非法页码报错路径）；resume
          // 记忆页越界时 show 已钳制呈现，重定位同样按钳制后目标
          view.locateTo(resume ? Math.min(page, probe.totalPages) : page)
        }
      }
      // phase === 'loading' 不可达（show 契约见上）——若上游契约被破坏，
      // 宁可不兑现也不冒充成功（浮层侧 probe 检查同款形态）
      this.context.requestMeasure?.()
    })
    this.context.requestMeasure?.()
  }

  /** 错误分态：就地 i18n 文案（不弹宿主通知；anchor-missing 与 anchor-invalid
   *  附锚点原文；#341 起 anchor-invalid 的 text 细分（format/range-order/
   *  out-of-bounds/line-outside-window）与浮层同文案面透传） */
  private applyError(
    handle: EmbedCardHandle,
    reason: Extract<HoverPreviewResult, { ok: false }>['reason'],
    anchor?: string,
    anchorDetail?: 'format' | 'range-order' | 'out-of-bounds' | 'line-outside-window',
  ): void {
    handle.entry.lastReq = null
    this.applyDisplay(handle, 'error', refErrorText(reason, targetOfInner(handle.entry.inner), anchor, anchorDetail), reason)
  }

  /** 显示态施加（loading/content 切换与状态行文案）。T06（#545）：terminal
   *  态（content/error）是附加组件嵌入挂载首结局的唯一兑现漏斗——全部
   *  装载路径（回包成功/失败、预算与深度准入、不可应用载荷）都经本方法
   *  落显示态，reason 由各调用点携带（缺省 read-failed）；一次性兑现，
   *  loading 不兑现。评审 P2：PDF 路径的预布局 content 态（视口建立——
   *  装载仍未完成）传 deferFirstOutcome 不兑现，show 按最终 phase 落定后
   *  经 settleFirstOutcomeIfPending 兑现（markdown/text 无异步尾巴不走此路） */
  private applyDisplay(
    handle: EmbedCardHandle,
    display: 'loading' | 'content' | 'error',
    note: string,
    reason?: HoverPreviewFailReason,
    opts?: { deferFirstOutcome?: boolean },
  ): void {
    handle.display = display
    handle.note = note
    if (display !== 'content' && handle.markdownPreview) {
      handle.markdownPreview.stop()
      handle.markdownPreview = undefined
      handle.entry.markdownPreview = undefined
    }
    // 错误分态挂错误修饰类（主题错误色），loading/content 摘除
    handle.stateEl.classList.toggle(EMBED_CARD_CLASS_NAMES.stateError, display === 'error')
    if (display === 'content') {
      handle.stateEl.style.display = 'none'
      handle.scrollEl.style.display = ''
      // loading 期间外层滚动区无视口，内容只放轻量 spacer；显示后
      // 同步建立首屏窗口，保证紧随其后的 view.state 读到实际内容。
      handle.content.updateNow()
    } else {
      handle.stateEl.style.display = ''
      handle.scrollEl.style.display = 'none'
      handle.stateEl.textContent = note
    }
    if (display !== 'loading' && !opts?.deferFirstOutcome) {
      this.settleFirstOutcomeIfPending(handle.entry, display === 'content'
        ? { ok: true }
        : { ok: false, reason: reason ?? 'read-failed' })
    }
  }

  /** 首结局漏斗（applyDisplay 结算段的抽出——PDF 异步终态路径在 show 完成
   *  后单独调用；一次性，pending 已被释放路径作废时 no-op） */
  private settleFirstOutcomeIfPending(entry: EmbedEntry, outcome: EmbedAddonFirstOutcome): void {
    if (entry.firstOutcome !== null) {
      const settle = entry.firstOutcome
      entry.firstOutcome = null
      settle(outcome)
    }
  }

  /** 卡片内容点击：B 内链接经既有 open 通道（附 sourceDocUri=B——宿主按
   *  B 目录解析与分类）；preventDefault 阻断 webview 原生导航 */
  private handleContentClick(handle: EmbedCardHandle, event: Event): void {
    const hit = event.target as HTMLElement | null
    const anchor = hit?.closest?.('a')
    if (!(anchor instanceof HTMLElement) || !handle.contentEl.contains(anchor)) {
      return
    }
    event.preventDefault()
    const href = anchor.getAttribute('href')
    if (href === null) {
      return // 渲染层已净化的危险链接（无 href）
    }
    const session = this.context.session()
    const loaded = handle.entry.loaded
    if (!session.sessionId || !session.docUri || !loaded) {
      return // 无会话或无 B 身份（loading/错误态无内容链接；防御）
    }
    const linkBlock = anchor.closest<HTMLElement>('[data-vsidian-src-start]')
    const srcStart = Number(linkBlock?.dataset['vsidianSrcStart'] ?? 0)
    const srcEnd = Number(linkBlock?.dataset['vsidianSrcEnd'] ?? srcStart)
    const base = {
      sessionId: session.sessionId,
      docUri: session.docUri,
      srcStart: Number.isInteger(srcStart) ? srcStart : 0,
      srcEnd: Number.isInteger(srcEnd) ? srcEnd : srcStart,
      sourceDocUri: loaded.fsPath,
    }
    if (anchor.classList.contains(WIKILINK_CLASS_NAMES.wikilink)) {
      // 双链与嵌入占位（vsidian-embed-ref 同挂 wikilink 类）：target 原文
      this.context.send({ kind: 'wikilink.activate', target: href, ...base })
    } else {
      this.context.send({ kind: 'link.activate', href, ...base })
    }
  }
}
