// 语法树驱动的 Live Preview 装饰（工单 #8，取代 #5 的行级正则判定）。
//
// 架构（依据 ADR-0005、mvp.md「MVP 性能契约」，#5 的直接/间接分类沿用）：
// - 语义来源：@codemirror/lang-markdown 的 markdownLanguage 解析器（GFM）。
//   解析树在 StateField 内自持，经 @lezer TreeFragment 做增量解析——
//   正常键入只重解析变更附近（实测 10 万行文档中部键入 ≈1ms），整篇
//   解析仅发生在 create 与全文替换（必要初始化/重同步）
// - 直接装饰（影响块高度）→ StateField 常驻 RangeSet 整篇维护：
//   · 行级类：标题（#5 类名不变）、围栏/缩进代码、引用、列表（含嵌套
//     深度与有序/子弹区分）、水平线、frontmatter
//   · 标记隐藏（replace）：标题标记在标题范围内显形；列表与引用前缀仅在
//     标记及相邻空格附近显形；任务 [x] 在标记范围外显示 checkbox widget；
//     水平线整段源文隐藏并呈现真横线（#106，该行触及时显形源码）
//   · 内容 span：vsidian-header-{n} / vsidian-strong / vsidian-emphasis / vsidian-inline-code
// - 间接装饰（纯视口内）→ ViewPlugin 按直接装饰集合与 visibleRanges 计算
//   光标所在标题行的活动提示（不触碰 view/DOM 测量，防布局循环）；
//   #55 移除了视口内标题行左缘竖线，inview 类保留作 active 背景作用域
// - 增量策略：键入路径的重建区间 = 变更行 ∪ 旧树相交装饰节点（映射后）
//   ∪ 新树相交表格 ∪ 选区旧行/新行；结构编辑（围栏开闭、列表吸收等）经
//   「容器分类差异探测」扩展重建范围至受影响容器边界——正确性优先，触发频率低
// - frontmatter：与阅读视图共用 markdownDoc.frontmatterRange（有界扫描），
//   头块内不产生 Markdown 装饰（伪标题/伪列表按源码呈现）
// - 未支持语法（定义列表等）：无装饰即局部源码降级，不整篇改写
// - #42 表格：安全表格始终以原文区间 mark + CSS grid 呈现，活动单元格
//   通过独立输入面映射回 CM6 源区间；网格 DOM 仍由视口回收
import {
  Annotation,
  EditorSelection,
  Facet,
  Prec,
  RangeSet,
  RangeValue,
  StateEffect,
  StateField,
  Text,
  type ChangeSet,
  type EditorState,
  type Extension,
  type Line,
  type Range,
  type Transaction,
} from '@codemirror/state'
import {
  Decoration,
  EditorView,
  ViewPlugin,
  WidgetType,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view'
import { TreeFragment, type SyntaxNode, type Tree } from '@lezer/common'
import {
  chainAt,
  docInput,
  FM_SCAN_LIMIT,
  frontmatterHeadText,
  frontmatterRange,
  headingLevelOf,
  markdownTreeParser,
  tableNodeOnLine,
  visitRange,
  type SourceRange,
} from '../shared/markdownDoc'
import { resolveTaskToggleAtMarker } from './taskToggle'
import { changedHtmlBoundaries, pairedHtmlBoundaryPlan, type HtmlBlockSpan, type PairedHtmlParseSeed } from '../shared/htmlBlock'
import { t } from '../shared/i18n'
import type { MessageKey } from '../shared/locales/en'
import { applyObsidianDomAlias } from '../shared/obsidianAlias'
import { hitRevealContextOf, hitRevealField, hitRevealTouchesLine, type HitRevealContext } from './hitReveal'
import { collectColumnSamples, tableGridTemplate, type TableReadabilityInput } from './tableColumnWidth'
import { sameTableRegion, tableRegionField } from './tableRegionField'
import { captureLivePointerPress, isCleanLivePointerClick, type LivePointerPress } from './liveDragScrollSelection'
import { tableCellBody, tableCellInputRange, type TableCellBodies } from './tableCellInputState'
import { TABLE_REGION_CLASSES, tableRegionCellClasses, type TableRegion } from './tableRegion'
import { tableMetricsExtension, tableMetricsFacet } from './tableMetrics'
import { tableHeightScheduler } from './tableHeightScheduler'
import {
  applyTableHeightPlan,
  noteTableOptimizeDiscard,
  noteTableOptimizePublish,
  resolveMappedTableIdentity,
  tableMetricsSig,
  TABLE_OPT_TRACKED_TABLES,
  type TableHeightPlanPayload,
} from './tableHeightPlan'
import { parseFrontmatterTable, type FmTableModel } from '../shared/frontmatterTable'
import { buildFrontmatterCardPlan, fmDegradedHintRangeAt, FM_CARD_CLASS_NAMES, fmYamlRanges } from './frontmatterDecorations'
import {
  calloutDefaultTitle,
  parseCalloutDecl,
  type CalloutDecl,
} from '../shared/calloutSyntax'
import { scheduleCalloutIconResolve } from './calloutIconMount'
import {
  barePipeAt,
  blankContainerPrefix,
  containerPrefixLen,
  escapedPipeBackslashes,
  parseTableDelimiter,
  quoteDepthOfLine,
  splitTableRowCells,
  tableRowCellsForColumns,
  tableCellBreaks,
  type TableAlign,
  type TableCellRange,
} from '../shared/tableCells'

/** 标题类名（#5 契约保持不变） */
export const HEADING_CLASS_NAMES = {
  line: 'vsidian-heading-line',
  level: (lv: number) => `vsidian-heading-line-${lv}`,
  inview: 'vsidian-heading-inview',
  active: 'vsidian-heading-active',
} as const

/** #8 新增稳定类名（Obsidian 对应选择器见 docs/design/obsidian-selector-map.md） */
export const LIVE_CLASS_NAMES = {
  /** 标题内容 span（Obsidian `.cm-header-{n}`） */
  headerSpan: (lv: number) => `vsidian-header-${Math.min(6, Math.max(1, lv))}`,
  /** 粗体内容 span（`.cm-strong`） */
  strong: 'vsidian-strong',
  /** 斜体内容 span（`.cm-emphasis`） */
  emphasis: 'vsidian-emphasis',
  /** 行内代码内容 span（`.cm-inline-code`） */
  inlineCode: 'vsidian-inline-code',
  /** 高亮内容 span（#105，`.cm-highlight` 方向；底色变量见 main.css #app） */
  highlight: 'vsidian-highlight',
  /** 删除线内容 span（#483，`.cm-strikethrough`） */
  strikethrough: 'vsidian-strikethrough',
  /** HTML 注释淡化 span（#139，`.cm-comment` 方向；低对比度常显，
   *  不隐藏不折叠；颜色规则由 htmlCommentCssContract 契约钉住） */
  htmlComment: 'vsidian-html-comment',
  /** 引用行（`.HyperMD-quote` / `.cm-quote`） */
  quoteLine: 'vsidian-quote-line',
  /** 同行同时属于列表与引用，且最内层为引用（仅供内部倍率选择）。 */
  innerQuote: 'vsidian-inner-quote',
  /** 语法标记显形弱化 span（A87 验收 2026-11-01）：显形态的 > 与
   *  [!xx] 以转义符式透明度呈现——只包纯语法区间（QuoteMark/callout
   *  声明含吞并的尾空格），标题文字与正文不进区间；透明度规则由
   *  main.css 钉住 */
  syntaxMark: 'vsidian-syntax-mark',
  /** ---- callout（#653/T02，T01 路线 A）：公开契约主类名直接用 Obsidian
   *  原名（.callout 家族即用户片段书写入口——主名即别名，别名桥不适用，
   *  条目见 styleContract callout）---- */
  /** callout 容器行（嵌套时内外层容器行同挂；Live 为行级形态，跨行严格
   *  父子容器选择器仅在阅读侧承诺——既知边界，见 T01 §6.1 矩阵） */
  calloutLine: 'callout',
  /** 标题行（容器声明行） */
  calloutTitle: 'callout-title',
  /** 正文行（容器内非标题行） */
  calloutContent: 'callout-content',
  /** 标题文字 span / 默认标题 widget 元素（真实文本在场，IME/选区原生） */
  calloutTitleInner: 'callout-title-inner',
  /** 标题标记 widget 呈现的图标元素（.callout-icon） */
  calloutIcon: 'callout-icon',
  /** 首末行圆角（内部类：行级形态的容器视觉收边；非公开契约） */
  /** #655（T04）可折叠状态类（T01 固定口径：Obsidian 原名 is-collapsible，
   *  源码 +/- 声明在场的标题行挂；is-collapsed 收起态行类由 calloutFold
   *  装饰发射——两者分属源文派生与视图态消费） */
  calloutCollapsible: 'is-collapsible',
  calloutFirst: 'vsidian-callout-first',
  calloutLast: 'vsidian-callout-last',
  /** 该行最内层引用层为 callout（内部类）：静默该层引用紫条与引用底
   *  （T01 边界 3——callout 替代该层紫条；内部普通引用行不挂，仍显示
   *  自身引用样式） */
  calloutQuiet: 'vsidian-callout-quiet',
  /** 围栏/缩进代码行（`.HyperMD-codeblock`） */
  codeLine: 'vsidian-code-line',
  /** 列表项行（`.HyperMD-list-line`，本项目自有组合形态） */
  listLine: 'vsidian-list-line',
  /** 无序列表行修饰（标记隐藏后以 ::before 呈现圆点） */
  listBullet: 'vsidian-list-bullet',
  /** 无序列表源码标记显形时抑制行首伪圆点，避免重复 */
  listMarkerVisible: 'vsidian-list-marker-visible',
  /** 有序列表行修饰（编号保留可见） */
  listOrdered: 'vsidian-list-ordered',
  /** 任务 checkbox（input，#9 可交互：点击/Enter 切换勾选态） */
  taskCheckbox: 'vsidian-task-checkbox',
  /** 已勾选修饰类（配合 :checked 伪类的稳定类入口） */
  taskChecked: 'vsidian-task-checked',
  /** 水平线行（`.cm-hr`） */
  hrLine: 'vsidian-hr-line',
  /** 水平线渲染 widget 元素（#106：源文隐藏后呈现的真横线 span） */
  hrRule: 'vsidian-hr',
  /** frontmatter 行（`.cm-hmd-frontmatter` 方向） */
  frontmatterLine: 'vsidian-frontmatter-line',
  /** ---- 表格：源文本为唯一编辑面，安全表格保持可编辑网格（#42）---- */
  /** 表格行（表头/分隔/数据行通用；Obsidian 对应 .cm-table 方向） */
  tableLine: 'vsidian-table-line',
  /** 表头行修饰 */
  tableHeaderLine: 'vsidian-table-header-line',
  /** 分隔行修饰 */
  tableDelimiterLine: 'vsidian-table-delimiter-line',
  /** 单元格内容 span（trim 后区间） */
  tableCell: 'vsidian-table-cell',
  /** 表头单元格修饰 */
  tableCellHeader: 'vsidian-table-cell-header',
  /** 管道符 span（含首尾边界管道） */
  tablePipe: 'vsidian-table-pipe',
  /** 容器前缀 span（#296 渲染断裂修复）：网格行的引用/列表前缀区
   *  （QuoteMark/ListMark 隐藏区 + 管道前裸空隙）统一包进本 mark，
   *  随 CSS display:none 排除出 grid 放置——裸前缀在 grid 下是占位
   *  格，会把格子挤 wrap（真机一表拆两块/错位/列序颠倒的根因） */
  tablePrefix: 'vsidian-table-prefix',
  /** 安全表格的网格行和单元格；行身份另见 data-vsidian-table-row */
  tableGridRow: 'vsidian-table-grid-row',
  tableGridCell: 'vsidian-table-grid-cell',
  /** 空格占位 widget 专属标记（#101）：普通格是 mark 装饰共享
   *  tableGridCell 类名，空格物化物（widget span）以此类独立可辨——
   *  localeOnDemand 的换包扫描据此只命中空格占位、不误伤普通格 */
  tableGridEmpty: 'vsidian-table-grid-empty',
  tableGridDelimiter: 'vsidian-table-grid-delimiter',
  tableEscapedPipe: 'vsidian-table-escaped-pipe',
  /** 转义管道的反斜杠在光标/选区触及该行时的显形类（Obsidian 对齐：
   *  默认隐藏渲染为 |，触及行浅色显形暴露源码——与标题 mark 显隐同语义） */
  tableEscapedPipeReveal: 'vsidian-table-escaped-pipe-reveal',
  /** Markdown 转义符的反斜杠（表格外，树驱动 Escape 节点）：默认隐藏
   *  （所见 = 字面字符），光标/选区触及该行浅色显形（Obsidian 转义符
   *  行内源码暴露语义，验收反馈通用化）。表格行内 \| 走上方专用类 */
  escape: 'vsidian-escape',
  /** 转义符反斜杠触及行的显形类（与 escape 成对，语义同上） */
  escapeReveal: 'vsidian-escape-reveal',
  /** 矩形格区蒙版（#73）：并入网格格装饰的 class 托管——外部贴类会与
   *  列把手高亮、CM6 mark 重写互抹（2026-09-28 拖选断裂实测） */
  ...TABLE_REGION_CLASSES,
  tableRowSelected: 'vsidian-table-row-selected',
  tableColumnSelected: 'vsidian-table-column-selected',
  tableColumnFirst: 'vsidian-table-column-first',
  tableColumnLast: 'vsidian-table-column-last',
  /** 列对齐修饰（分隔行声明的对齐落到各单元格） */
  tableAlign: (a: TableAlign) => `vsidian-table-align-${a}`,
} as const

// ---- 装饰实例缓存：增量与全量构建产出相同实例，使 RangeSet.eq 成立 ----

const hideDeco = Decoration.replace({})

/** 语法标记显形弱化（A87 验收 2026-11-01）：显形态的 > 与 [!xx] 以
 *  转义符式透明度呈现（opacity 规则在 main.css）；只包纯语法区间，
 *  标题文字与正文不进区间——「不伤非语法部分」由区间来源保证 */
const syntaxMarkDeco = Decoration.mark({ class: LIVE_CLASS_NAMES.syntaxMark })

const lineDecoCache = new Map<string, ReturnType<typeof Decoration.line>>()
function lineDeco(cls: string): ReturnType<typeof Decoration.line> {
  // #132 别名桥：行级类经别名表加工（vsidian 名 + 承诺的 Obsidian 原名同挂）
  const aliased = applyObsidianDomAlias(cls)
  let deco = lineDecoCache.get(aliased)
  if (!deco) {
    deco = Decoration.line({ class: aliased })
    lineDecoCache.set(aliased, deco)
  }
  return deco
}

const headerSpanDecos = [1, 2, 3, 4, 5, 6].map((lv) =>
  Decoration.mark({ class: applyObsidianDomAlias(LIVE_CLASS_NAMES.headerSpan(lv)) }),
)
const strongDeco = Decoration.mark({ class: applyObsidianDomAlias(LIVE_CLASS_NAMES.strong) })
/** #139 注释淡化：整节点区间（含定界符）常显，无显形切换（内容可见） */
const htmlCommentDeco = Decoration.mark({ class: LIVE_CLASS_NAMES.htmlComment })
const emphasisDeco = Decoration.mark({ class: applyObsidianDomAlias(LIVE_CLASS_NAMES.emphasis) })
const inlineCodeDeco = Decoration.mark({ class: applyObsidianDomAlias(LIVE_CLASS_NAMES.inlineCode) })
const highlightDeco = Decoration.mark({ class: applyObsidianDomAlias(LIVE_CLASS_NAMES.highlight) })
const strikeDeco = Decoration.mark({ class: applyObsidianDomAlias(LIVE_CLASS_NAMES.strikethrough) })

/** 仅占首个视觉行的源码前导空白，不做伪圆点的一部分。 */
class ListMarkerIndentWidget extends WidgetType {
  constructor(readonly prefix: string) { super() }
  eq(other: ListMarkerIndentWidget): boolean { return this.prefix === other.prefix }
  toDOM(): HTMLElement {
    const span = document.createElement('span')
    span.className = 'vsidian-list-marker-indent'
    span.setAttribute('aria-hidden', 'true')
    span.textContent = this.prefix
    return span
  }
}

/**
 * 任务 checkbox widget（#9）：input[type=checkbox] 替换任务标记 [ ]/[x]。
 * 点击/Enter 经 posAtDOM 定位当前文档坐标（装饰随文档同步，位置无过期），
 * 经 taskToggle 校验后派发替换事务——事务走编辑器标准出站链路
 * （syncController updateListener → edit.request），不旁路直改。
 * 空格键依赖浏览器原生激活（checkbox 上按 Space 触发 click），不另行
 * 拦截，避免与原生行为双重切换。
 */
export class TaskCheckboxWidget extends WidgetType {
  constructor(readonly checked: boolean) {
    super()
  }
  eq(other: TaskCheckboxWidget): boolean {
    return other.checked === this.checked
  }
  toDOM(): HTMLElement {
    const box = document.createElement('input')
    box.type = 'checkbox'
    box.checked = this.checked
    box.className = this.checked
      ? `${LIVE_CLASS_NAMES.taskCheckbox} ${LIVE_CLASS_NAMES.taskChecked}`
      : LIVE_CLASS_NAMES.taskCheckbox
    box.setAttribute('aria-label', this.checked ? t('decor.taskUncheck') : t('decor.taskCheck'))
    const toggle = (): void => {
      const view = EditorView.findFromDOM(box)
      if (!view) {
        return
      }
      const doc = view.state.doc.toString()
      const pos = view.posAtDOM(box)
      const target = resolveTaskToggleAtMarker(doc, pos, pos + 3, this.checked)
      if (target) {
        view.dispatch({
          changes: { from: target.from, to: target.to, insert: target.nextText },
        })
      }
    }
    box.addEventListener('click', (event) => {
      // 取消原生翻转：勾选态始终由文档驱动重绘（校验失败时不改显示）
      event.preventDefault()
      toggle()
    })
    box.addEventListener('mousedown', (event) => {
      // 必须在源头终结 mousedown（#116 缺陷二）：CM6 在 contentDOM 的
      // mousedown 冒泡钩子里同步启动 MouseSelection，把光标放进被替换的
      // [ ]/[x] 标记区间 → 装饰规则按「光标入标记显源码」移除 widget →
      // input 在 click 派发前被销毁，勾选永不触发。stopPropagation 让
      // CM6 完全看不到该事件（光标与视图不动）；preventDefault 再阻止
      // mousedown 的默认聚焦，焦点与后续键盘输入留在编辑器。click 的
      // 派发不受影响（浏览器在 mouseup 后照常合成），切换仍走 click 监听。
      // 该拦截只作用于 checkbox 自身：键盘导航、点击标记附近正文进入
      // 标记区间的其他路径不受影响，「光标入标记显源码」语义保持。
      event.preventDefault()
      event.stopPropagation()
    })
    box.addEventListener('keydown', (event) => {
      // Enter 在 checkbox 上无原生激活：手动触发切换；阻断冒泡避免编辑器
      // 把 Enter 解释为插入换行
      if (event.key === 'Enter') {
        event.preventDefault()
        event.stopPropagation()
        toggle()
      }
    })
    return box
  }
  ignoreEvent(): boolean {
    return false
  }
}
const taskCheckboxDecos = [
  Decoration.replace({ widget: new TaskCheckboxWidget(false) }),
  Decoration.replace({ widget: new TaskCheckboxWidget(true) }),
]

/**
 * 分割线渲染 widget（#106）：HorizontalRule 行未触及时源文字符被 replace
 * 隐藏，本 widget 呈现真横线（CSS border-top，颜色与阅读 <hr> 同源变量）。
 * 控制域是该行区间：光标/选区触及（含两端边界）时不发射隐藏装饰，源码
 * 显形可编辑（IME 同路径）——语义沿用 #29 决议，移动光标零写回。
 * 无交互事件；点击落点由 CM6 映射到最近源位置，进入该行即显形。
 */
class HorizontalRuleWidget extends WidgetType {
  eq(): boolean { return true }
  toDOM(): HTMLElement {
    const el = document.createElement('span')
    el.className = LIVE_CLASS_NAMES.hrRule
    return el
  }
}
const hrRuleDeco = Decoration.replace({ widget: new HorizontalRuleWidget() })

// ---- callout 装饰（#653/T02，T01 路线 A）----

/**
 * Callout 标记 widget（#653/T02）：标题行声明 `[!类型]`（含其后折叠符号
 * 与吞并的空格，markerEnd 语义）未触及时被隐藏，本 widget 呈现
 * `.callout-icon`（图标绘制在 CSS mask）。控制域是标题行：光标/选区
 * **端点**触及该行即不发射，源码显形可编辑——与生产 QuoteMark 同款
 * 端点语义（#296 三轮；选区跨越不显形）。无交互事件；折叠箭头归 T04。
 * #657/T06：toDOM 后下一帧解析 --callout-icon 公开自定义（CM6 同步插入
 * 完成后 computed 值可读；显隐重建/视口回收天然重解析——值未设置时零
 * DOM 改动，mask 默认通道不变）。
 */
export class CalloutMarkerWidget extends WidgetType {
  constructor(readonly type: string) {
    super()
  }
  eq(other: CalloutMarkerWidget): boolean {
    return other.type === this.type
  }
  toDOM(): HTMLElement {
    const el = document.createElement('span')
    el.className = LIVE_CLASS_NAMES.calloutIcon
    scheduleCalloutIconResolve(el)
    return el
  }
}

/**
 * Callout 默认标题 widget（#653/T02）：无显式标题时以**零宽** widget 呈现
 * 源文派生的默认标题（calloutDefaultTitle，Obsidian 口径——不写回源文，
 * 零源文对应故零宽）。与标记 widget 同一控制域：标题行端点触及时不发射
 * （显形源码 `[!note]` 时不重复呈现派生标题）。
 */
export class CalloutDefaultTitleWidget extends WidgetType {
  constructor(readonly text: string) {
    super()
  }
  eq(other: CalloutDefaultTitleWidget): boolean {
    return other.text === this.text
  }
  toDOM(): HTMLElement {
    const el = document.createElement('span')
    el.className = LIVE_CLASS_NAMES.calloutTitleInner
    el.textContent = this.text
    return el
  }
}

/** 标记隐藏 widget / 默认标题 widget 实例缓存（type/text 有限组合） */
const calloutMarkerDecos = new Map<string, ReturnType<typeof Decoration.replace>>()
function calloutMarkerDeco(type: string): ReturnType<typeof Decoration.replace> {
  let deco = calloutMarkerDecos.get(type)
  if (!deco) {
    deco = Decoration.replace({ widget: new CalloutMarkerWidget(type) })
    calloutMarkerDecos.set(type, deco)
  }
  return deco
}

const calloutDefaultTitleDecos = new Map<string, ReturnType<typeof Decoration.widget>>()
function calloutDefaultTitleDeco(text: string): ReturnType<typeof Decoration.widget> {
  let deco = calloutDefaultTitleDecos.get(text)
  if (!deco) {
    deco = Decoration.widget({ widget: new CalloutDefaultTitleWidget(text), side: -1 })
    calloutDefaultTitleDecos.set(text, deco)
  }
  return deco
}

/** 标题文字 mark（.callout-title-inner：真实文本在场，IME/选区原生） */
const calloutTitleInnerDeco = Decoration.mark({ class: LIVE_CLASS_NAMES.calloutTitleInner })

/** Blockquote 上的 callout 识别产物（文档坐标；识别单一事实源
 *  shared/calloutSyntax——Live/Reading 不各写规则） */
export interface LiveCalloutInfo {
  readonly decl: CalloutDecl
  /** 段起点（= 首段首行标记首字符位置） */
  readonly markerFrom: number
  /** 标题行（= 首段首行）行号 */
  readonly titleLineNo: number
  readonly firstLineNo: number
  readonly lastLineNo: number
}

/** 引用直属首段：正式声明与输入中的类型槽共用同一容器边界。 */
export function blockquoteFirstParagraph(node: SyntaxNode): SyntaxNode | null {
  let first = node.firstChild
  while (first && first.name === 'QuoteMark') {
    first = first.nextSibling
  }
  return first?.name === 'Paragraph' ? first : null
}

/** 只读首段首行「段起点→行尾」（列表/引用前缀由解析器剥掉）。 */
export function calloutOfBlockquote(doc: Text, node: SyntaxNode): LiveCalloutInfo | null {
  const first = blockquoteFirstParagraph(node)
  if (!first) return null
  const line = doc.lineAt(first.from)
  const decl = parseCalloutDecl(doc.sliceString(first.from, line.to))
  if (!decl) {
    return null
  }
  let endPos = Math.min(node.to, doc.length)
  if (endPos > node.from && doc.sliceString(endPos - 1, endPos) === '\n') {
    endPos -= 1
  }
  return {
    decl,
    markerFrom: first.from,
    titleLineNo: line.number,
    firstLineNo: doc.lineAt(node.from).number,
    lastLineNo: doc.lineAt(endPos).number,
  }
}

/** 能包含 Blockquote 的容器块节点名（块级剪枝遍历白名单；#656/T05 起与
 *  calloutFold.collectCalloutFolds 共用——此前定义在 calloutFold，目标解析
 *  下沉本模块后单一来源） */
export const CALLOUT_CONTAINER_NAMES = new Set(['Blockquote', 'BulletList', 'OrderedList', 'ListItem'])

/** 容器内标题行之后是否存在正文行（剥引用前缀非空白——`>` 空行不算正文；
 *  calloutFold 的「仅标题不产生折叠占位」与规划器「只有声明无正文」共口径） */
export function calloutHasBody(doc: Text, titleLineNo: number, lastLineNo: number): boolean {
  for (let n = titleLineNo + 1; n <= lastLineNo; n++) {
    if (doc.line(n).text.replace(/^(?:\s*>\s?)+/, '').trim() !== '') {
      return true
    }
  }
  return false
}

/** innermostCalloutAt 的产物（规划器 CalloutPlanTarget 的 webview 形态） */
export interface LiveCalloutTarget extends LiveCalloutInfo {
  /** 标题行之后容器内存在正文行（planCalloutRemove 的分支判定输入） */
  readonly hasBody: boolean
}

/**
 * 包含 pos 的最内层 callout（#656/T05 源文操作目标解析）：块级剪枝遍历
 * 消费增量树（省略时全量解析），命中区间最小的 callout 即最内层（嵌套时
 * 内层区间严格更小——applyCalloutToggleAt 同口径）。无命中（普通正文/
 * 普通引用）返回 null。键位入口以焦点主光标、右键以命中位置调用（规格
 * §6.1 的两种目标确定方式）。
 */
export function innermostCalloutAt(
  doc: Text,
  tree: Tree | undefined,
  pos: number,
): LiveCalloutTarget | null {
  const parsed = tree ?? markdownTreeParser.parse(docInput(doc))
  const hits: LiveCalloutInfo[] = []
  const descend = (node: SyntaxNode): void => {
    for (let child = node.firstChild; child; child = child.nextSibling) {
      if (child.name === 'Blockquote') {
        const info = calloutOfBlockquote(doc, child)
        if (info) {
          const from = doc.line(info.titleLineNo).from
          const to = doc.line(info.lastLineNo).to
          if (pos >= from && pos <= to) {
            hits.push(info)
          }
        }
      }
      if (CALLOUT_CONTAINER_NAMES.has(child.name)) {
        descend(child)
      }
    }
  }
  descend(parsed.topNode)
  let best: LiveCalloutInfo | null = null
  let bestSpan = Infinity
  for (const info of hits) {
    const span = doc.line(info.lastLineNo).to - doc.line(info.titleLineNo).from
    if (span < bestSpan) {
      best = info
      bestSpan = span
    }
  }
  return best ? { ...best, hasBody: calloutHasBody(doc, best.titleLineNo, best.lastLineNo) } : null
}

// ---- 表格装饰（#12）：单元格边界来自 tableCells 的 GFM 语义拆分 ----
// （lezer 的 TableCell 节点不识别 \| 与行内代码内管道，不作定位依据）

const tablePipeDeco = Decoration.mark({ class: LIVE_CLASS_NAMES.tablePipe })
const tablePrefixDeco = Decoration.mark({ class: LIVE_CLASS_NAMES.tablePrefix })
const tableEscapedPipeDeco = Decoration.mark({ class: LIVE_CLASS_NAMES.tableEscapedPipe })
const tableEscapedPipeRevealDeco = Decoration.mark({ class: LIVE_CLASS_NAMES.tableEscapedPipeReveal })
// 转义符通用显隐（表格外）：默认隐藏 / 触及行浅色显形，色口径同块 id 淡化
const escapeDeco = Decoration.mark({ class: LIVE_CLASS_NAMES.escape })
const escapeRevealDeco = Decoration.mark({ class: LIVE_CLASS_NAMES.escapeReveal })
// 格缘源码空格保留位置映射；可见留白由格盒承担，换行不另加缩进。
const tableGridPaddingDeco = Decoration.mark({ class: 'vsidian-table-grid-padding' })
class TableCellBreakWidget extends WidgetType {
  eq(): boolean { return true }
  // 文档仍只有一个源行，CM6 必须得知 widget 在视觉上增加一行，
  // 否则格内上下方向键与光标测量会停留在原行。
  get lineBreaks(): number { return 1 }
  toDOM(): HTMLElement {
    const br = document.createElement('br')
    br.className = 'vsidian-table-cell-break'
    return br
  }
}
const tableCellBreakDeco = Decoration.replace({ widget: new TableCellBreakWidget(), tableCellBreak: true })
/** 仅无边界空白格的 IME 候选事务：源文暂变但沿用原网格装饰。 */
export const tableCompositionPreview = Annotation.define<boolean>()
export const tableCompositionSettled = Annotation.define<boolean>()
const tableGridCellDecos = new Map<string, ReturnType<typeof Decoration.mark>>()
function tableGridCellDeco(align: TableAlign | null, regionCls = ''): ReturnType<typeof Decoration.mark> {
  const cls = (align
    ? `${LIVE_CLASS_NAMES.tableGridCell} vsidian-table-grid-align-${align}`
    : LIVE_CLASS_NAMES.tableGridCell) + (regionCls ? ` ${regionCls}` : '')
  let deco = tableGridCellDecos.get(cls)
  if (!deco) {
    // 内容恰好填满单元格区间时，网格 span 仍须包在内容 span 外层；
    // 双端 inclusive 给 CM6 稳定的外层优先级，也让边界输入留在当前格。
    deco = Decoration.mark({ class: cls, inclusiveStart: true, inclusiveEnd: true })
    tableGridCellDecos.set(cls, deco)
  }
  return deco
}

/** 矩形格区在该格上的蒙版类（#73）：区域端点行/列另加边框类（与既有
 *  CSS 联合类选择器同名，仅施加者由外部贴类改为装饰托管）。 */
function tableRegionClassesFor(region: TableRegion, index: number, col: number, rowCount: number): string {
  const cls = tableRegionCellClasses(region, index, col)
  if (cls.length === 0) return ''
  if (region.rowFrom === 0 && region.rowTo === rowCount - 1 && region.columnFrom === region.columnTo) {
    cls.push(LIVE_CLASS_NAMES.tableColumnSelected)
    if (index === 0) cls.push(LIVE_CLASS_NAMES.tableColumnFirst)
    if (index === rowCount - 1) cls.push(LIVE_CLASS_NAMES.tableColumnLast)
  }
  return cls.join(' ')
}

/** 零宽空格仍须占一列；widget 仅在该行进入 CM6 视口时生成 DOM。
 *  导出供 localeRefreshContract 的直构等价形态用例（同 CodeCardHeaderWidget /
 *  LiveMathWidget 先例）；生产侧经下方 emptyTableCellDecoFor 的有限实例
 *  缓存发射（active × 对齐的有限组合）。#142 起携带列对齐类（GFM 列对齐
 *  应用到该列全部单元格，空格占位不例外）。 */
export class EmptyTableCellWidget extends WidgetType {
  constructor(private readonly active = false, private readonly align: TableAlign | null = null,
    private readonly regionCls = '') { super() }
  toDOM(): HTMLElement {
    const span = document.createElement('span')
    // 空格两态都带 tableGridEmpty 标记（换包扫描锚点，#101）；active 态
    // 只是在其上叠加修饰类（CSS 光标呈现用），同词无独立文案；对齐类与
    // 普通格的 tableGridCellDeco 同名（vsidian-table-grid-align-*）
    const align = this.align ? ` vsidian-table-grid-align-${this.align}` : ''
    const region = this.regionCls ? ` ${this.regionCls}` : ''
    span.className = this.active
      ? `${LIVE_CLASS_NAMES.tableGridCell} ${LIVE_CLASS_NAMES.tableGridEmpty} vsidian-table-grid-empty-active${align}${region}`
      : `${LIVE_CLASS_NAMES.tableGridCell} ${LIVE_CLASS_NAMES.tableGridEmpty}${align}${region}`
    span.setAttribute('aria-label', t('decor.emptyCell'))
    span.addEventListener('mousedown', (event) => {
      const view = EditorView.findFromDOM(span)
      if (!view) return
      const pos = view.posAtDOM(span)
      view.dispatch({ selection: EditorSelection.create([EditorSelection.cursor(pos, -1)]), scrollIntoView: true })
      view.focus()
      event.preventDefault()
    })
    return span
  }
  ignoreEvent(): boolean {
    return false
  }
}
/** 空格占位 widget 装饰缓存：active × 对齐的有限组合，增量与全量产出相同实例 */
const emptyCellDecos = new Map<string, ReturnType<typeof Decoration.widget>>()
function emptyTableCellDecoFor(align: TableAlign | null, active: boolean,
  regionCls = ''): ReturnType<typeof Decoration.widget> {
  const key = `${active}\u0000${align ?? ''}\u0000${regionCls}`
  let deco = emptyCellDecos.get(key)
  if (!deco) {
    deco = Decoration.widget({ widget: new EmptyTableCellWidget(active, align, regionCls) })
    emptyCellDecos.set(key, deco)
  }
  return deco
}

type GridRowKind = 'header' | 'row'
/** 网格行条目：行身份 + 该行容器前缀长度（#296——引用/列表内表格各行前缀
 *  独立计算，lazy 延续行为 0；格解析与发射一律以前缀后的内容段为对象） */
interface GridRowEntry {
  kind: GridRowKind
  prefixLen: number
}
interface TableGridPlan {
  columns: number
  rows: Map<number, GridRowEntry>
  delimiterLine: number
  /** #142 列宽计划（grid-template-columns 值）：按表内容比例分配，同表各行共享。
   *  #372 优化发布或 override 采用时为优化轨道串（非轻量口径） */
  template: string
  /** #372 轻量基线轨道串（#142/#371 口径）：template 被优化模板覆盖时必在，
   *  供 IME 定稿快路径做同口径对拍（折叠串与轻量基线比较，不与优化串比）；
   *  纯轻量计划不设（template 即基线） */
  baselineTemplate?: string
  /** #142 缓存逐行样本和逐列最大值；普通输入与 IME 定稿共用单行更新。 */
  rowSamples: Map<number, number[]>
  maxSamples: readonly number[]
}

/** #372 优化模板登记（评审 I-1/I-2/I-4）：表格身份 → 最近一次发布的优化
 *  轨道串及采用条件。与 gridPlans（增量重建的局部缓存——docChanged 后是
 *  只含重建区间的新 Map）生命周期解耦：表外编辑、表内键入、非 metrics 的
 *  facet 全量重建造成的 plan miss 重算不得把已优化表弹回轻量计划（表内
 *  稳定承诺，issue372「表内编辑复用最近可用列宽」）。整表删除或换表不
 *  继承覆盖；表头和分隔行未改的原地重写仍可继承。采用时复核列数和度量签名。 */
export interface TableGridOverride {
  to: number
  columns: number
  metricsSig: string
  template: string
}

const tableGridStats = { planCalls: 0, rowsScanned: 0 }
export function getTableGridStats(): Readonly<typeof tableGridStats> {
  return { ...tableGridStats }
}

/**
 * 仅对源区间与显示格一一对应的表格启用网格。缺列/多列以及无法解析的
 * 分隔行保持源码形态，避免视觉点击落到错误列。
 */
/** #296 三轮「块内表格渲染」设置（experimental.table.blockRender）：容器
 *  前缀行（引用/列表及其组合）内的表格是否网格化。缺省 true（当前落地
 *  行为）；syncController 经 Compartment 热重配，liveDecorationsField 检测
 *  facet 变化走全量重建（gridPlans 缓存随新 Map 丢弃，容器行退回
 *  #296 之前的普通行形态——引用行类照旧、管道按源文可见） */
export const tableContainerRenderFacet = Facet.define<boolean, boolean>({
  combine: (values) => (values.length > 0 ? values[values.length - 1]! : true),
})

/** #372 表格行身份（tableGridPlan 与高度调度层同源消费的结构判定产物） */
export interface GridRowIdentity {
  lineNo: number
  header: boolean
  prefixLen: number
}
export interface TableGridRowsInfo {
  columns: number
  delimiterLine: number
  rows: GridRowIdentity[]
}

type TableGridWarningKey = Extract<MessageKey, `table.fallback.${string}`>

/** 只携带退回原因和参数；文案由行号栏按当前语言生成。 */
export class TableGridWarning extends RangeValue {
  readonly point = true

  constructor(
    readonly key: TableGridWarningKey,
    readonly counts?: { actual: number; expected: number; delimiterLine?: number },
  ) {
    super()
  }

  eq(other: TableGridWarning): boolean {
    return this.key === other.key && this.counts?.actual === other.counts?.actual &&
      this.counts?.expected === other.counts?.expected &&
      this.counts?.delimiterLine === other.counts?.delimiterLine
  }
}

type ReportTableGridWarning = (line: Line, warning: TableGridWarning) => void

/**
 * 表格结构判定（单一事实源）：Table 直接子节点形态（QuoteMark 跳过、未知
 * 直接子节点整体降级）、恰一表头、可解析分隔行、#296 引用
 * 层级一致性与块内渲染设置短路、逐行列数可切分（tableRowCellsForColumns
 * 同源——不可切分的行整表降级）。不可网格化返回 null；绘制侧可收集问题行，
 * 只需判断网格资格的调用方仍在第一个问题处短路。
 */
export function tableGridRowsInfo(
  doc: Text,
  table: SyntaxNode,
  containerRender = true,
  report?: ReportTableGridWarning,
): TableGridRowsInfo | null {
  const rows: GridRowIdentity[] = []
  let delimiterLine = 0
  let columns = 0
  let header: Line | undefined
  const reject = (line: Line, key: TableGridWarningKey): null => {
    report?.(line, new TableGridWarning(key))
    return null
  }
  for (let c = table.firstChild; c; c = c.nextSibling) {
    // 引用块的 `>` 行前缀在 Lezer 树中挂为 Table 直接子节点（#296），
    // 跳过后继续；其余未知直接子节点仍整体降级（不放宽既有安全边界）
    if (c.name === 'QuoteMark') {
      continue
    }
    const line = doc.lineAt(c.from)
    if (c.name !== 'TableHeader' && c.name !== 'TableDelimiter' && c.name !== 'TableRow') {
      return reject(line, 'table.fallback.structure')
    }
    // 行身份节点 from 即内容首：行首至此为容器前缀
    const prefixLen = c.from - line.from
    // 设置关闭（#296 三轮）：容器前缀行不网格化——整表回退源文行（不放宽
    // 既有安全边界，仅按设置短路；顶层表 prefixLen=0 不受影响）
    if (!containerRender && prefixLen > 0) {
      return reject(line, 'table.fallback.containerDisabled')
    }
    if (c.name === 'TableDelimiter') {
      const aligns = parseTableDelimiter(line.text, prefixLen)
      if (!aligns || delimiterLine !== 0) {
        return reject(line, 'table.fallback.delimiter')
      }
      delimiterLine = line.number
      columns = aligns.length
    } else {
      if (c.name === 'TableHeader') {
        if (header) return reject(line, 'table.fallback.header')
        header = line
      }
      rows.push({ lineNo: line.number, header: c.name === 'TableHeader', prefixLen })
    }
  }
  if (!header) return reject(doc.lineAt(table.from), 'table.fallback.header')
  if (delimiterLine === 0 || columns === 0) {
    return reject(delimiterLine ? doc.line(delimiterLine) : header, 'table.fallback.delimiter')
  }
  // #296 二轮：引用前缀一致性——表头与各数据行的引用层级须一致（分隔行
  // 不进 rows，天然豁免：无前缀 lazy 分隔是 GFM 常见合法形态）。残缺行
  // （缺 >/纯缩进/多层级）已脱离引用块语义，网格会把脱离行混进引用表——
  // 受影响部分整表回退源码行（真机反馈「整表回退」）。顶层表层级恒 0
  // 不受影响；Lezer 已把残缺行拆出表外的形态（表内无从判定）不在此列
  const headerDepth = quoteDepthOfLine(header.text)
  let hasWarning = false
  for (const row of rows) {
    const line = doc.line(row.lineNo)
    const depth = row.header ? headerDepth : quoteDepthOfLine(line.text)
    if (depth !== headerDepth) {
      if (!report) return null
      report(line, new TableGridWarning('table.fallback.quoteDepth', { actual: depth, expected: headerDepth }))
      hasWarning = true
      continue
    }
    if (!tableRowCellsForColumns(line.text, 0, columns, row.prefixLen)) {
      if (!report) return null
      const actual = splitTableRowCells(line.text, 0, row.prefixLen).length
      report(line, new TableGridWarning(
        actual > columns ? 'table.fallback.extraColumns' : 'table.fallback.missingColumns',
        { actual, expected: columns, delimiterLine }))
      hasWarning = true
    }
  }
  return hasWarning ? null : { columns, delimiterLine, rows }
}

function tableGridTracks(
  samples: readonly number[],
  metrics: TableReadabilityInput | null,
  override: TableGridOverride | null,
): Pick<TableGridPlan, 'template' | 'baselineTemplate'> {
  const baseline = tableGridTemplate(samples, metrics ? { readability: metrics } : undefined)
  // #372 表内编辑仍沿用最近一次发布的轨道；重新搜索由离表时机承接。
  if (override && metrics && override.columns === samples.length && override.metricsSig === tableMetricsSig(metrics)) {
    return { template: override.template, baselineTemplate: baseline }
  }
  return { template: baseline, baselineTemplate: undefined }
}

function tableGridPlan(
  doc: Text,
  table: SyntaxNode,
  containerRender = true,
  metrics: TableReadabilityInput | null = null,
  override: TableGridOverride | null = null,
  report?: ReportTableGridWarning,
): TableGridPlan | null {
  tableGridStats.planCalls += 1
  // 取舍记录（#372 评审 I-11）：结构判定轮（tableGridRowsInfo）与采样轮
  // （循环内 collectColumnSamples）对同一表做两轮切格（×1.5-2 常数）——
  // 分离是调度层复用所迫（tableGridRowsInfo 是导出的行身份单一事实源，
  // 调度层的指纹与行数据提取只取结构不取样本），不为省一轮而在判定产物里
  // 夹带样本（会污染共享判定口径）。接受常数，不在本函数内合并两轮。
  const info = tableGridRowsInfo(doc, table, containerRender, report)
  if (!info) {
    return null
  }
  const rows = new Map<number, GridRowEntry>()
  const rowSamples = new Map<number, number[]>()
  const samples = new Array<number>(info.columns).fill(0)
  for (const row of info.rows) {
    tableGridStats.rowsScanned += 1
    // 前缀感知拆分（#296 审查轮：内建 blank + 首格 clamp）：列宽样本仍用
    // blank 形态（collectColumnSamples 取 contentFrom/To，不受 clamp 影响）
    rows.set(row.lineNo, { kind: row.header ? 'header' : 'row', prefixLen: row.prefixLen })
    const text = doc.line(row.lineNo).text
    const widths = collectColumnSamples([blankContainerPrefix(text, row.prefixLen)], info.columns)
    rowSamples.set(row.lineNo, widths)
    for (let col = 0; col < info.columns; col++) {
      if (widths[col]! > samples[col]!) {
        samples[col] = widths[col]!
      }
    }
  }
  // #142 列宽计划：表头与数据行的内容宽度样本（分隔行的对齐标记不参与）；
  // #371 可读度量注入时下限随字号/盒模型变化（tableMetricsFacet，缺省回落
  // 静态 48px——两态行为都由 tableColumnWidth 契约测试钉住）
  return {
    columns: info.columns,
    rows,
    delimiterLine: info.delimiterLine,
    ...tableGridTracks(samples, metrics, override),
    rowSamples,
    maxSamples: samples,
  }
}

const gridLineDecos = new Map<string, ReturnType<typeof Decoration.line>>()
/** 行装饰实例缓存上限：列宽计划随内容变化产生新键（同表各行共享同键），
 *  逐键缓存量与「编辑过的表格形态数」同阶——清空仅丢失实例复用（eq 暂时
 *  失配触发一次重绘），不影响正确性；旧文档态不再被引用后条目即死数据 */
const GRID_LINE_DECO_CACHE_LIMIT = 512
/** 行级网格属性（tableGridLineDeco 与 callout 行装饰共用：网格行身份 +
 *  列宽计划内联变量；#142 口径，消费见 main.css 网格行规则） */
function gridLineAttributes(kind: GridRowKind, plan: TableGridPlan): Record<string, string> {
  return {
    'data-vsidian-table-row': kind,
    style: `--vsidian-table-columns: ${plan.columns}; --vsidian-table-col-widths: ${plan.template}`,
  }
}

function tableGridLineDeco(cls: string, kind: GridRowKind, plan: TableGridPlan): ReturnType<typeof Decoration.line> {
  // 网格行同样过别名桥（#296）：引用/列表内表格行保留 .HyperMD-quote 等
  // 兼容别名——样式契约承诺的选择器不得因网格行类丢失命中
  const aliased = applyObsidianDomAlias(cls)
  const key = `${aliased}\u0000${kind}\u0000${plan.columns}\u0000${plan.template}`
  let deco = gridLineDecos.get(key)
  if (!deco) {
    if (gridLineDecos.size >= GRID_LINE_DECO_CACHE_LIMIT) {
      gridLineDecos.clear()
    }
    deco = Decoration.line({ class: aliased, attributes: gridLineAttributes(kind, plan) })
    gridLineDecos.set(key, deco)
  }
  return deco
}

/** callout 行装饰缓存（#653/T02）：data-callout 属性由最内层 callout 容器
 *  胜出（发射前逐行归一，不依赖 CM6 多装饰属性合并序）；网格行组合时
 *  并入网格属性（callout 内表格行）。缓存键含全属性源，容量同网格行缓存 */
const calloutLineDecos = new Map<string, ReturnType<typeof Decoration.line>>()
function calloutLineDeco(
  cls: string,
  type: string,
  grid?: { kind: GridRowKind; plan: TableGridPlan },
): ReturnType<typeof Decoration.line> {
  const aliased = applyObsidianDomAlias(cls)
  const key = `${aliased}\u0000${type}\u0000${grid ? `${grid.kind}\u0000${grid.plan.columns}\u0000${grid.plan.template}` : ''}`
  let deco = calloutLineDecos.get(key)
  if (!deco) {
    if (calloutLineDecos.size >= GRID_LINE_DECO_CACHE_LIMIT) {
      calloutLineDecos.clear()
    }
    deco = Decoration.line({
      class: aliased,
      attributes: {
        'data-callout': type,
        ...(grid ? gridLineAttributes(grid.kind, grid.plan) : {}),
      },
    })
    calloutLineDecos.set(key, deco)
  }
  return deco
}

/** 单元格 mark 实例缓存：header × 对齐的有限组合，增量与全量产出相同实例 */
const tableCellDecos = new Map<string, ReturnType<typeof Decoration.mark>>()

function tableCellDeco(header: boolean, align: TableAlign | null): ReturnType<typeof Decoration.mark> {
  const cls = [
    LIVE_CLASS_NAMES.tableCell,
    header ? LIVE_CLASS_NAMES.tableCellHeader : '',
    align ? LIVE_CLASS_NAMES.tableAlign(align) : '',
  ]
    .filter(Boolean)
    .join(' ')
  // #132 别名桥：单元格类串逐 token 加工（vsidian-table-cell → + cm-table-cell）
  const aliased = applyObsidianDomAlias(cls)
  let deco = tableCellDecos.get(aliased)
  if (!deco) {
    deco = Decoration.mark({ class: aliased })
    tableCellDecos.set(aliased, deco)
  }
  return deco
}

/** 表格祖先（path 反向查找；Table 不可嵌套，命中即唯一） */
function tableAncestor(path: SyntaxNode[]): SyntaxNode | null {
  for (let i = path.length - 1; i >= 0; i--) {
    if (path[i]!.name === 'Table') {
      return path[i]!
    }
  }
  return null
}

/** 自 pos 沿解析树向上找 Table 祖先（#372 高度调度层与效果验证共用；
 *  Table 不可嵌套，命中即唯一；side 决定 pos 恰在边界时取内侧还是外侧） */
export function tableNodeClosest(tree: Tree, pos: number, side: 1 | -1 = 1): SyntaxNode | null {
  let node: SyntaxNode | null = tree.resolveInner(pos, side)
  while (node && node.name !== 'Table') {
    node = node.parent
  }
  return node
}

/** 表格的列对齐：解析 Table 直接子 TableDelimiter 中覆盖整行的那一个（分隔行） */
function tableAlignsOf(doc: Text, table: SyntaxNode | null): Array<TableAlign | null> | null {
  if (!table) {
    return null
  }
  for (let c = table.firstChild; c; c = c.nextSibling) {
    if (c.name !== 'TableDelimiter') {
      continue
    }
    const line = doc.lineAt(c.from)
    if (c.to > line.from && c.to <= line.to) {
      // 分隔行解析：前缀替换空格（#296），坐标零偏移
      const aligns = parseTableDelimiter(blankContainerPrefix(line.text, c.from - line.from))
      if (aligns) {
        return aligns
      }
    }
  }
  return null
}

/** 一行表格行的管道符 mark（全部裸管道：含首尾边界） */
function emitTablePipeMarks(out: Array<Range<Decoration>>, doc: Text, lineFrom: number): void {
  const line = doc.lineAt(lineFrom)
  for (let i = 0; i < line.text.length; i++) {
    // 转义/代码内管道不切分单元格，同样不作为分隔管道呈现
    if (barePipeAt(line.text, i)) {
      out.push(tablePipeDeco.range(lineFrom + i, lineFrom + i + 1))
    }
  }
}

/** 表头/数据行的单元格 mark + 管道 mark（GFM 语义拆分） */
function emitTableRowMarks(
  out: Array<Range<Decoration>>,
  doc: Text,
  node: SyntaxNode,
  path: SyntaxNode[],
  selection: EditorSelection,
  grid: boolean,
  columns?: number,
  region: TableRegion | null = null,
  rowCount = 0,
  inputRange?: TableCellBodies,
): void {
  const line = doc.lineAt(node.from)
  const header = node.name === 'TableHeader'
  const table = tableAncestor(path)
  const aligns = tableAlignsOf(doc, table)
  // 内容行索引（表头 0，数据行跳过分隔行）——与 tableRegionField 的坐标一致。
  // 判等用行首口径（#296 二轮）：region.tableFrom 是拖选锚定的表格首行行首
  //（含容器前缀），Lezer 的 Table 节点 from 跳过前缀落在管道位——引用表格
  // 两者相差 prefixLen，直接比树节点 from 会恒不等、蒙版类永不并入格装饰
  const regionIndex = region && table && region.tableFrom === doc.lineAt(table.from).from
    ? header ? 0 : line.number - doc.lineAt(region.tableFrom).number - 1
    : -1
  // 容器前缀（#296）：行身份节点 from 即内容首。格切分经 prefixLen 参数
  // 内建前缀感知（审查轮：blank + 首格 clamp——无边界行首格 mark 不覆盖
  // 前缀区，前缀隐藏仍由引用装饰负责）；坐标零偏移
  const prefixLen = node.from - line.from
  const cells = grid && columns
    ? tableRowCellsForColumns(line.text, line.from, columns, prefixLen) ?? []
    : splitTableRowCells(line.text, line.from, prefixLen)
  for (let col = 0; col < cells.length; col++) {
    const cell = cells[col]!
    if (grid) {
      const regionCls = regionIndex >= 0 ? tableRegionClassesFor(region!, regionIndex, col, rowCount) : ''
      out.push(cell.to > cell.from
        ? tableGridCellDeco(aligns?.[col] ?? null, regionCls).range(cell.from, cell.to)
        : emptyTableCellDecoFor(aligns?.[col] ?? null,
          selection.ranges.some((range) => range.empty && range.head === cell.from), regionCls).range(cell.from))
      // 同一份正文范围也驱动 textarea；新输入的空格可见，旧格式空白整段零宽。
      const { from, to } = tableCellBody(inputRange, cell)
      if (from > cell.from) out.push(tableGridPaddingDeco.range(cell.from, from))
      if (to < cell.to) out.push(tableGridPaddingDeco.range(to, cell.to))
      // 只替换裸 br；代码片段或转义后的 br 要保持可见字面文本。
      for (const lineBreak of tableCellBreaks(doc.sliceString(cell.from, cell.to))) {
        out.push(tableCellBreakDeco.range(cell.from + lineBreak.from, cell.from + lineBreak.to))
      }
    }
    if (cell.contentTo > cell.contentFrom) {
      const deco = tableCellDeco(header, aligns && col < aligns.length ? aligns[col]! : null)
      out.push(deco.range(cell.contentFrom, cell.contentTo))
    }
  }
  if (grid) {
    // 容器前缀整段包进隐藏 mark（#296 渲染断裂修复）：前缀区（QuoteMark/
    // ListMark 的 replace 隐藏区 + 管道前裸空隙）的 DOM 残留——replace 固有
    // 空占位与裸文本节点——在 grid 行内都是 grid item，会把格子挤 wrap。
    // 触及前缀时退场，与 QuoteMark 显形联动（可编辑层级）。触及是端点
    // 语义（#296 三轮）：拖选跨格的选区区间覆盖前缀不退场——跨越显形
    // 即「引用块符号纳入选区」；端点进入（光标/扩选到行首）才显形
    if (prefixLen > 0 && !selectionEndpointsTouchRange(selection, line.from, line.from + prefixLen)) {
      out.push(tablePrefixDeco.range(line.from, line.from + prefixLen))
    }
    // 转义管道的反斜杠：光标/选区触及该行时浅色显形（暴露源码），离开隐藏。
    // 行级判定与标题 mark 显隐同谓词——折叠光标含行两端，非空选区严格重叠。
    const escapedPipeDeco = selectionTouchesRange(selection, line.from, line.to)
      ? tableEscapedPipeRevealDeco
      : tableEscapedPipeDeco
    for (const pos of escapedPipeBackslashes(blankContainerPrefix(line.text, prefixLen))) {
      out.push(escapedPipeDeco.range(line.from + pos, line.from + pos + 1))
    }
  }
  emitTablePipeMarks(out, doc, line.from)
}

/** 行是否被选区覆盖（仅用于标题行活动背景提示；mark 显形用 selectionTouchesRange）。 */
export function isLineActive(selection: EditorSelection, doc: Text, lineNumber: number): boolean {
  for (const r of selection.ranges) {
    if (doc.lineAt(r.from).number <= lineNumber && lineNumber <= doc.lineAt(r.to).number) {
      return true
    }
  }
  return false
}

/** 光标或非空选区是否触及语法范围；折叠光标包含两端边界，便于在 mark 左右编辑。 */
export function selectionTouchesRange(selection: EditorSelection, from: number, to: number): boolean {
  for (const range of selection.ranges) {
    if (range.empty ? range.head >= from && range.head <= to : range.from < to && range.to > from) {
      return true
    }
  }
  return false
}

export interface InlineCompositionSelection {
  readonly left: EditorSelection
  readonly right: EditorSelection
}

/** 支持 IME 显形保护的行内语法同时看当前选区和组合起点两侧。 */
export function inlineSourceTouchesRange(
  selection: EditorSelection, from: number, to: number, compositionSelection?: InlineCompositionSelection | null,
): boolean {
  return selectionTouchesRange(selection, from, to) ||
    (compositionSelection != null && (
      selectionTouchesRange(compositionSelection.left, from, to) ||
      selectionTouchesRange(compositionSelection.right, from, to)
    ))
}

/** 选区端点（head/anchor）是否落入范围（#296 三轮）：折叠光标与
 *  selectionTouchesRange 同判定（head 即端点）；非空选区只在端点进入
 *  范围时算触及——拖选跨格的选区区间覆盖表格行前缀是拖选常态，区间
 *  重叠语义会把前缀 mark 全线退场显形（「引用块符号纳入选区」观感的
 *  根因）。用于前缀隐藏 mark：跨越不显形，端点进入（扩选到行首编辑
 *  前缀）才显形。 */
export function selectionEndpointsTouchRange(selection: EditorSelection, from: number, to: number): boolean {
  for (const range of selection.ranges) {
    if (range.head >= from && range.head <= to) return true
    if (!range.empty && range.anchor >= from && range.anchor <= to) return true
  }
  return false
}

/** 选区覆盖显形（2026-10-31 A86 验收改判，#296 端点语义在非表格行的
 *  扩展）：空选区（折叠光标）维持端点语义——端点进入标记区才显形，
 *  层级编辑入口不变；非空选区与**所在行**相交即显形该行源文标记
 *  （Obsidian 式——从行中起拖时起点行同样显形，故按行级相交而非
 *  标记区相交）。表格上下文不换用（格内拖选跨格把引用符号纳入选区
 *  是 #296 三轮已修缺陷，表格三处前缀谓词维持端点语义）。 */
export function selectionRevealsLineMarkers(
  selection: EditorSelection,
  markFrom: number, markTo: number, lineFrom: number, lineTo: number,
): boolean {
  for (const range of selection.ranges) {
    if (range.empty) {
      if (range.head >= markFrom && range.head <= markTo) return true
    } else if (range.from < lineTo && range.to > lineFrom) {
      return true
    }
  }
  return false
}

/** 列表内未补分隔空格的单减号仍可作为 Setext，只在编辑该行时暂缓绘制。 */
function listDashUnderlineOf(node: SyntaxNode, doc: Text): number | undefined {
  if (node.name !== 'SetextHeading2' || node.parent?.name !== 'ListItem') return undefined
  const mark = node.getChild('HeaderMark')!
  return doc.sliceString(mark.from, mark.to) === '-' ? doc.lineAt(mark.from).number : undefined
}

/** 名为 name 的直接子节点（mark 查找用） */
function childNamed(node: SyntaxNode, name: string): SyntaxNode | null {
  for (let c = node.firstChild; c; c = c.nextSibling) {
    if (c.name === name) {
      return c
    }
  }
  return null
}

/** 跳过 pos 起的连续空格（ATX 标记后的分隔空格） */
function skipSpaces(doc: Text, pos: number): number {
  let p = pos
  while (p < doc.length) {
    const ch = doc.sliceString(p, p + 1)
    if (ch !== ' ' && ch !== '\t') {
      break
    }
    p += 1
  }
  return p
}

/** 区间行号集合：把节点/区间限制到 [fromLine, toLine] 后逐行回调。
 *  节点结束位置含块尾换行（Lezer 块节点常态），行号按去掉尾换行计算 */
function eachNodeLine(
  doc: Text,
  node: { from: number; to: number },
  fromLine: number,
  toLine: number,
  fn: (lineNo: number) => void,
): void {
  const first = Math.max(fromLine, doc.lineAt(Math.min(node.from, doc.length)).number)
  let endPos = Math.min(node.to, doc.length)
  if (endPos > node.from && doc.sliceString(endPos - 1, endPos) === '\n') {
    endPos -= 1
  }
  const last = Math.min(toLine, doc.lineAt(endPos).number)
  for (let n = first; n <= last; n++) {
    fn(n)
  }
}

/** T05（#673）callout wrapper 承载开关（Facet）：主正文 Live 装配
 *  liveCalloutWrap 时为 true（行级容器视觉让位给 wrapper 元素）；引用嵌入
 *  实例不装配（false）——行级全形态保留，避免「既无 wrapper 又无行级
 *  视觉」的裸形态。定义在发射侧（liveCalloutWrap 单向依赖此处） */
export const calloutWrapFacet = Facet.define<boolean, boolean>({
  combine: (values) => values.some(Boolean),
})

interface TableGridWarningBatch {
  from: number
  to: number
  warnings: Range<TableGridWarning>[]
}

function emitForRange(
  tree: Tree,
  doc: Text,
  selection: EditorSelection,
  fm: SourceRange | null,
  fromLine: number,
  toLine: number,
  gridPlans: Map<number, TableGridPlan | null> = new Map(),
  fmModel: FmTableModel | null = null,
  region: TableRegion | null = null,
  hitReveal: HitRevealContext | null = null,
  fmFolded = false,
  containerRender = true,
  metrics: TableReadabilityInput | null = null,
  overrides: ReadonlyMap<number, TableGridOverride> | null = null,
  compositionSelection: InlineCompositionSelection | null = null,
  calloutWrapped = false,
  tableOptions?: { fallbacks?: TableGridWarningBatch[]; inputRange?: TableCellBodies },
): Array<Range<Decoration>> {
  const out: Array<Range<Decoration>> = []
  const lineCls: Array<Set<string> | undefined> = new Array(toLine - fromLine + 1).fill(undefined)
  const listMarkerPrefixes = new Map<number, string>()
  const gridLines = new Map<number, { kind: GridRowKind; plan: TableGridPlan }>()
  const tableFallbacks = tableOptions?.fallbacks
  // callout 行身份（#653/T02）：visitRange 先序访问（外层 Blockquote 先于
  // 内层），按访问序后写胜出——data-callout 取最内层 callout 容器、quiet
  // 取最内层引用层是否 callout（普通引用层撤销外层静默，T01 边界 3）
  const calloutTypeByLine = new Map<number, string>()
  const quietLines = new Set<number>()
  const addLineCls = (lineNo: number, cls: string): Set<string> => {
    const idx = lineNo - fromLine
    let set = lineCls[idx]
    if (!set) {
      set = new Set()
      lineCls[idx] = set
    }
    set.add(cls)
    return set
  }
  const touches = (from: number, to: number): boolean => selectionTouchesRange(selection, from, to)
  const touchesInlineSource = (from: number, to: number): boolean =>
    inlineSourceTouchesRange(selection, from, to, compositionSelection)
  const endpointTouches = (from: number, to: number): boolean => selectionEndpointsTouchRange(selection, from, to)
  const markerEnd = (node: SyntaxNode): number =>
    node.to < doc.length && doc.sliceString(node.to, node.to + 1) === ' ' ? node.to + 1 : node.to

  // frontmatter：成型（#140）→ 表格卡片行类与结构装饰；降级 → 源码行类
  // （树发射始终裁剪到 fm 之后——头区不产生 Markdown 装饰）
  if (fm) {
    const fmLast = doc.lineAt(Math.min(fm.end, doc.length)).number
    if (fmModel) {
      // 卡片常驻呈现、不随光标位置变化（光标引导在 frontmatterEditing）；
      // 折叠态（视图态 field）决定整块收起形态
      const plan = buildFrontmatterCardPlan(doc, fmModel, fmFolded)
      for (const [lineNo, cls] of plan.lineClasses) {
        if (lineNo >= fromLine && lineNo <= toLine) {
          for (const c of cls) {
            addLineCls(lineNo, c)
          }
        }
      }
      const spanFrom = doc.line(fromLine).from
      const spanTo = doc.line(Math.min(toLine, doc.lines)).to
      for (const range of plan.ranges) {
        if (range.from >= spanFrom && range.from <= spanTo) {
          out.push(range)
        }
      }
    } else if (fromLine <= fmLast) {
      for (let n = fromLine; n <= Math.min(toLine, fmLast); n++) {
        addLineCls(n, LIVE_CLASS_NAMES.frontmatterLine)
        if (n === 1 || n === fmLast) addLineCls(n, FM_CARD_CLASS_NAMES.fenceLine)
      }
      out.push(...fmYamlRanges(doc, fm, doc.line(fromLine).from, doc.line(Math.min(toLine, fmLast)).to))
      // #424 降级源码态轻提示：block widget 挂首围栏行上方（zero-width
      // 挂文档起点，坐标零影响）；发射窗口含第 1 行才发（增量重析窗口
      // 不含首行时旧装饰保留，不重复发射）
      if (fromLine <= 1 && toLine >= 1) {
        out.push(fmDegradedHintRangeAt(doc.line(1).from))
      }
    }
  }

  const emitFrom = Math.max(doc.line(fromLine).from, fm ? fm.end : 0)
  const emitTo = doc.line(toLine).to

  visitRange(tree, emitFrom, emitTo, (node, path) => {
    // frontmatter 区域内的树节点不发射（头块按源码呈现）
    if (fm && node.from < fm.end) {
      return
    }
    const level = headingLevelOf(node.name)
    if (level !== null) {
      const dashLine = listDashUnderlineOf(node, doc)
      if (dashLine !== undefined && selection.ranges.some((range) =>
        range.empty && doc.lineAt(range.head).number === dashLine)) return
      const mark = childNamed(node, 'HeaderMark')
      let contentFrom = node.from
      let contentTo = node.to
      if (mark && mark.from === node.from) {
        // ATX：# 标记在头部（HeaderMark 仅覆盖 # 字符），内容跳过标记后的空格
        contentFrom = skipSpaces(doc, mark.to)
        addLineCls(doc.lineAt(node.from).number, `${HEADING_CLASS_NAMES.line} ${HEADING_CLASS_NAMES.level(level)}`)
      } else {
        // Setext：内容行 = 下划线标记之前的行；下划线行不套标题行级类
        const underlineLine = mark ? doc.lineAt(mark.from).number : doc.lineAt(node.to).number
        contentTo = mark
          ? doc.line(Math.max(1, underlineLine - 1)).to
          : node.to
        eachNodeLine(doc, { from: node.from, to: contentTo }, fromLine, toLine, (n) => {
          if (n < underlineLine) {
            addLineCls(n, `${HEADING_CLASS_NAMES.line} ${HEADING_CLASS_NAMES.level(level)}`)
          }
        })
      }
      if (contentTo > contentFrom && contentFrom >= emitFrom) {
        out.push(headerSpanDecos[level - 1]!.range(contentFrom, contentTo))
      }
      return
    }
    switch (node.name) {
      case 'FencedCode':
      case 'CodeBlock':
        eachNodeLine(doc, node, fromLine, toLine, (n) => addLineCls(n, LIVE_CLASS_NAMES.codeLine))
        return
      case 'Blockquote': {
        // 按树的先序遍历记录内层身份。保留两种公开行类，供标记、缩进和片段使用。
        eachNodeLine(doc, node, fromLine, toLine, (n) => {
          const classes = addLineCls(n, LIVE_CLASS_NAMES.quoteLine)
          if (classes.has(LIVE_CLASS_NAMES.listLine)) classes.add(LIVE_CLASS_NAMES.innerQuote)
        })
        // T05（#673）容器视觉迁移：非列表内 callout 由 BlockWrapper 承载
        // （.callout/data-callout 挂 wrapper 元素，行级让位——底色/左距/
        // 左缘近似上移容器）；列表内 callout（v1 不接 wrapper）维持行级
        // 全形态。判定与 liveCalloutWrap.collectCalloutWrappers 同口径
        //（祖先链含列表容器即行级）
        const wrapped = calloutWrapped && !path.some((p) =>
          p.name === 'BulletList' || p.name === 'OrderedList' || p.name === 'ListItem')
        // #653/T02：直属首段首行命中声明 → 容器行级类 + data-callout +
        // 标题行标记 widget/标题 mark（识别骑增量树、发射骑本增量窗口——
        // T01 性能红线：不做独立视口插件从 topNode 下降重扫）
        const info = calloutOfBlockquote(doc, node)
        if (info) {
          eachNodeLine(doc, node, fromLine, toLine, (n) => {
            if (wrapped) {
              // wrapper 承载：行不挂 .callout 与 data-callout（公开入口迁
              // wrapper 元素，避免片段双命中/双绘制）
            } else {
              addLineCls(n, LIVE_CLASS_NAMES.calloutLine)
              calloutTypeByLine.set(n, info.decl.type)
            }
            addLineCls(n, n === info.titleLineNo
              ? LIVE_CLASS_NAMES.calloutTitle
              : LIVE_CLASS_NAMES.calloutContent)
            // #655（T04）：可折叠声明在场 → 标题行挂 is-collapsible（纯源文
            // 派生；标题-only 也挂——占位与操作目标仍按「有正文」派生过滤）
            if (info.decl.fold && n === info.titleLineNo) {
              addLineCls(n, LIVE_CLASS_NAMES.calloutCollapsible)
            }
            if (n === info.firstLineNo) {
              addLineCls(n, LIVE_CLASS_NAMES.calloutFirst)
            }
            if (n === info.lastLineNo) {
              addLineCls(n, LIVE_CLASS_NAMES.calloutLast)
            }
            quietLines.add(n)
          })
          // 标记与标题装饰仅在标题行落入重建窗口时发射（窗口外行保留
          // 旧装饰，增量路径不自愈区不做无谓重建）
          if (info.titleLineNo >= fromLine && info.titleLineNo <= toLine) {
            const line = doc.line(info.titleLineNo)
            const declEnd = info.markerFrom + info.decl.markerTo
            // markerEnd 语义：吞并标记后一个空格（与 QuoteMark/ListMark
            // 同款，widget 与正文的间距由 CSS margin 表达）
            const markerEnd = declEnd < line.to && doc.sliceString(declEnd, declEnd + 1) === ' '
              ? declEnd + 1
              : declEnd
            // 空选区区间传整行（端点在行内任意处即显形源码——旧整行
            // endpoint 语义保持）；非空选区走行级相交（A86 覆盖显形）
            if (!selectionRevealsLineMarkers(selection, line.from, line.to, line.from, line.to)) {
              out.push(calloutMarkerDeco(info.decl.type).range(info.markerFrom, markerEnd))
              if (info.decl.title === undefined) {
                // 无显式标题：零宽默认标题 widget（源文派生，不写回源文）
                out.push(calloutDefaultTitleDeco(calloutDefaultTitle(info.decl.type)).range(markerEnd))
              }
            } else {
              // 显形态：语法声明灰化（标题区间在下面单独发射，不进灰化）
              out.push(syntaxMarkDeco.range(info.markerFrom, markerEnd))
            }
            if (info.decl.title !== undefined) {
              // 显式标题区间：标记后跳过前导空白到行尾（尾空白不进标题）
              const after = doc.sliceString(markerEnd, line.to)
              const titleFrom = markerEnd + (after.length - after.trimStart().length)
              const titleTo = titleFrom + info.decl.title.length
              if (titleTo > titleFrom) {
                out.push(calloutTitleInnerDeco.range(titleFrom, titleTo))
              }
            }
          }
        } else {
          // 该层是普通引用：撤销外层（若有）在覆盖行上的静默——最内层
          // 引用为普通引用的行仍显示自身引用样式（T01 边界 3）
          eachNodeLine(doc, node, fromLine, toLine, (n) => quietLines.delete(n))
        }
        return
      }
      case 'HorizontalRule': {
        eachNodeLine(doc, node, fromLine, toLine, (n) => addLineCls(n, LIVE_CLASS_NAMES.hrLine))
        // #106 渲染态：控制域是该行区间（含两端边界），未触及时隐藏源文、
        // 呈现真横线；触及则不发射隐藏装饰，源码显形可编辑。隐藏区间严格
        // 取节点范围（CommonMark 全形态含前导缩进外的字符与行尾空格），
        // 引用/列表前缀不随吞——Setext 下划线与 frontmatter 分隔线由解析器
        // 消解为其他节点，天然不进本分支（回归用例钉住）。
        const line = doc.lineAt(node.from)
        if (line.number >= fromLine && line.number <= toLine && !touches(line.from, line.to)) {
          out.push(hrRuleDeco.range(node.from, Math.min(node.to, line.to)))
        }
        return
      }
      // 安全表格在光标进入单元格后仍保留网格；原文编辑由 CM6 承担。
      case 'Table': {
        eachNodeLine(doc, node, fromLine, toLine, (n) => addLineCls(n, LIVE_CLASS_NAMES.tableLine))
        let plan = gridPlans.get(node.from)
        if (plan === undefined && !gridPlans.has(node.from)) {
          // #372 plan miss 重算：优化登记在场且采用条件满足时沿用优化轨道串
          // （表内稳定——增量路径的局部新 Map 缺条目不得弹回轻量计划）
          let warnings: Range<TableGridWarning>[] | undefined
          plan = tableGridPlan(doc, node, containerRender, metrics, overrides?.get(node.from) ?? null,
            tableFallbacks && ((line, warning) => (warnings ??= []).push(warning.range(line.from))))
          if (warnings) {
            tableFallbacks!.push({ from: doc.lineAt(node.from).from, to: doc.lineAt(node.to - 1).to, warnings })
          }
          gridPlans.set(node.from, plan)
        }
        if (plan) {
          const tableLine = doc.lineAt(node.from)
          const first = Math.max(fromLine, tableLine.number)
          const last = Math.min(toLine, doc.lineAt(Math.min(node.to, doc.length)).number)
          for (let lineNo = first; lineNo <= last; lineNo++) {
            const entry = plan.rows.get(lineNo)
            if (!entry) continue
            // #251 命中显形：活跃命中/停驻触界的网格行回源（行不加网格
            // 行类、不进 gridLines——竖线等结构源码可见、命中 mark 可画，
            // 与分隔行光标停驻同款「类缺席」机制）。编辑选区刻意不参与
            // （表格网格核心体验），显形只认命中触界
            if (hitRevealTouchesLine(hitReveal, lineNo, doc.line(lineNo))) {
              continue
            }
            addLineCls(lineNo, LIVE_CLASS_NAMES.tableGridRow)
            if (region?.tableFrom === tableLine.from && region.rowFrom === region.rowTo &&
              region.columnFrom === 0 && region.columnTo === plan.columns - 1 &&
              lineNo === tableLine.number + region.rowFrom + (region.rowFrom > 0 ? 1 : 0)) {
              addLineCls(lineNo, LIVE_CLASS_NAMES.tableRowSelected)
            }
            gridLines.set(lineNo, { kind: entry.kind, plan })
          }
          // 只有光标直接停在分隔行才显露可编辑源码。跨行选区即使覆盖该行，
          // 也继续隐藏结构标记，避免把 `| --- |` 当可选正文显示。
          // #251：命中触界/停驻的分隔行同款显露（命中里的分隔行内容可
          // 见——命中集与停驻是除光标外的第二显形来源）
          const editingDelimiter = selection.ranges.some((range) => range.empty &&
            doc.lineAt(range.head).number === plan.delimiterLine)
          const delimiterLine = doc.line(plan.delimiterLine)
          const delimiterRevealed = !editingDelimiter &&
            hitRevealTouchesLine(hitReveal, plan.delimiterLine, delimiterLine)
          if (plan.delimiterLine >= fromLine && plan.delimiterLine <= toLine &&
              !editingDelimiter && !delimiterRevealed) {
            addLineCls(plan.delimiterLine, LIVE_CLASS_NAMES.tableGridDelimiter)
          }
        }
        return
      }
      case 'TableHeader': {
        const lineNo = doc.lineAt(node.from).number
        if (lineNo >= fromLine && lineNo <= toLine) {
          addLineCls(lineNo, LIVE_CLASS_NAMES.tableHeaderLine)
          const grid = gridPlans.get(tableAncestor(path)?.from ?? -1)
          emitTableRowMarks(out, doc, node, path, selection, Boolean(grid && gridLines.has(lineNo)), grid?.columns,
            region, grid?.rows.size, tableOptions?.inputRange)
        }
        return
      }
      case 'TableRow': {
        const lineNo = doc.lineAt(node.from).number
        if (lineNo >= fromLine && lineNo <= toLine) {
          const grid = gridPlans.get(tableAncestor(path)?.from ?? -1)
          emitTableRowMarks(out, doc, node, path, selection, Boolean(grid && gridLines.has(lineNo)), grid?.columns,
            region, grid?.rows.size, tableOptions?.inputRange)
        }
        return
      }
      case 'TableDelimiter': {
        // 分隔行是覆盖整行的 TableDelimiter 节点；表头/数据行内的单字符
        // 管道节点同名，按区间是否独占整行区分
        const line = doc.lineAt(node.from)
        if (node.from === line.from && node.to === line.to) {
          const lineNo = line.number
          if (lineNo >= fromLine && lineNo <= toLine) {
            addLineCls(lineNo, LIVE_CLASS_NAMES.tableDelimiterLine)
            emitTablePipeMarks(out, doc, line.from)
          }
        }
        return
      }
      case 'TableCell':
        // lezer 的 cell 切分不识别 \| 与代码内管道，装饰用 emitTableRowMarks
        // 的自研拆分；此处跳过（cell 内行内节点经 visitRange 递归照常发射）
        return
      case 'Escape': {
        // Markdown 转义符通用显隐（验收反馈：不限于表格——Obsidian 对齐，
        // 转义符在任何位置语义一致）：反斜杠（Escape 节点首字符）默认隐藏、
        // 光标/选区触及该行浅色显形。表格行内排除——grid 态的 \| 由
        // emitTableRowMarks 走 live-table-escaped-pipe 专用发射（#42 契约），
        // 降级态源文原文呈现，双路径重复发射会以 mark 叠类互抹。
        if (path.some((p) => p.name === 'Table')) {
          return
        }
        const line = doc.lineAt(node.from)
        if (line.number >= fromLine && line.number <= toLine) {
          // #251 触界来源推广：命中触界该行同样显形（与光标/选区触界并集；
          // 行外命中不显形——最小回显）
          out.push(
            (touches(line.from, line.to) ||
              (hitReveal ? hitRevealTouchesLine(hitReveal, line.number, line) : false)
                ? escapeRevealDeco
                : escapeDeco)
              .range(node.from, node.from + 1),
          )
        }
        return
      }
      case 'ListItem': {
        const depth = 1 + path.filter((p) => p.name === 'ListItem').length
        const nearestList = [...path].reverse().find((p) => p.name === 'BulletList' || p.name === 'OrderedList')
        const ordered = nearestList?.name === 'OrderedList'
        // 深度类覆盖项内全部行；bullet/ordered 只给标记所在行。
        // 续行保留列表身份，不补圆点或源码中不存在的缩进。
        const depthClass = `${LIVE_CLASS_NAMES.listLine}-d${Math.min(8, depth)}`
        eachNodeLine(doc, node, fromLine, toLine, (n) => {
          const classes = addLineCls(n, LIVE_CLASS_NAMES.listLine)
          classes.add(depthClass)
          classes.delete(LIVE_CLASS_NAMES.innerQuote)
        })
        const mark = node.getChild('ListMark')
        if (mark) {
          const markLine = doc.lineAt(mark.from).number
          if (markLine >= fromLine && markLine <= toLine) {
            addLineCls(markLine, ordered ? LIVE_CLASS_NAMES.listOrdered : LIVE_CLASS_NAMES.listBullet)
          }
        }
        return
      }
      case 'Emphasis':
        pushInnerSpan(out, node, 'EmphasisMark', emphasisDeco, doc)
        return
      case 'StrongEmphasis':
        pushInnerSpan(out, node, 'EmphasisMark', strongDeco, doc)
        return
      case 'InlineCode':
        pushInnerSpan(out, node, 'CodeMark', inlineCodeDeco)
        return
      case 'Highlight':
        // #105 高亮：内容 span 常显（底色在 CSS；pushInnerSpan 的
        // last.from > first.to 检查天然跳过空内容形态 ====）
        pushInnerSpan(out, node, 'HighlightMark', highlightDeco, doc)
        return
      case 'Strikethrough':
        // #483 删除线：语义对齐其余四种行内围栏（内容 span + 定界符触界显形）
        pushInnerSpan(out, node, 'StrikethroughMark', strikeDeco)
        return
      case 'Comment':
      case 'CommentBlock':
        // #139 注释淡化：整节点（含定界符）低对比度常显——明显非正文
        // 仍可读，不隐藏不折叠、无控制域显形（frontmatter 裁剪在
        // visitRange 回调头部统一拦截头块伪节点）
        out.push(htmlCommentDeco.range(node.from, node.to))
        return
      case 'HeaderMark': {
        const heading = [...path].reverse().find((parent) => headingLevelOf(parent.name) !== null)
        const to = markerEnd(node)
        // 裸标题不隐藏：ATX mark 后到节点尾只有空白（空标题行）时，
        // 隐藏 mark 会使该行无任何可见字符、整行视觉蒸发——与高亮 ====
        // 空形态同口径（定界符保持可见，源码降级，源文不丢）。Setext
        // 下划线标记在内容行之后、无空形态，不进此判定（node.from 在
        // 节点头部的 ATX 判定天然排除它）。
        const bare = heading != null && node.from === heading.from &&
          !doc.sliceString(node.to, heading.to).trim()
        if (!bare && (!heading || !touches(heading.from, heading.to))) {
          out.push(hideDeco.range(node.from, to))
        }
        return
      }
      case 'QuoteMark': {
        const to = markerEnd(node)
        // 表格行维持端点语义（#296 三轮）：格内拖选跨格把引用符号纳入
        // 选区是已修缺陷，不随选区覆盖改判放宽。表格行形态（GFM 树实
        // 测）：表头行 QuoteMark 的 nextSibling 是 Table，后续 lazy 行
        // QuoteMark 的 parent 是 Table——QuoteMark 与 Table 是兄弟而非
        // 祖先，不能走 path 判定
        const inTable = node.parent?.name === 'Table' || node.nextSibling?.name === 'Table'
        if (inTable) {
          if (!endpointTouches(node.from, to)) {
            out.push(hideDeco.range(node.from, to))
          } else {
            out.push(syntaxMarkDeco.range(node.from, to))
          }
        } else {
          const line = doc.lineAt(node.from)
          if (!selectionRevealsLineMarkers(selection, node.from, to, line.from, line.to)) {
            out.push(hideDeco.range(node.from, to))
          } else {
            out.push(syntaxMarkDeco.range(node.from, to))
          }
        }
        return
      }
      case 'ListMark': {
        // 有序列表保留源码编号。无序列表由行级伪元素逐列替换标记，
        // 深度只决定字形；标记后的实际空白仍留在正文流里。
        const ordered =
          [...path].reverse().find((p) => p.name === 'BulletList' || p.name === 'OrderedList')
            ?.name === 'OrderedList'
        if (ordered) {
          return
        }
        const line = doc.lineAt(node.from)
        const to = markerEnd(node)
        // 空项的尾随空格之后已经是正文落点，不应仅因为光标在此就显露减号。
        // 光标进入标记或选区覆盖这一行时仍恢复源码。
        const revealTo = to === line.to ? node.to : to
        const reveals = (s: EditorSelection): boolean =>
          selectionRevealsLineMarkers(s, line.from, revealTo, line.from, line.to)
        // 同 QuoteMark 的 A86 选区覆盖显形：非空选区与所在行相交即显
        // 形（列表不在表格上下文，无需表格分流）
        // IME 在前缀之后移动选区时，CM6 可能暂时保留已经显形的源码标记。
        // 跟随组合起点保持显形态，等定稿后再同时隐藏源码、恢复圆点。
        const revealedAtStart = compositionSelection &&
          (reveals(compositionSelection.left) || reveals(compositionSelection.right))
        if (!revealedAtStart && !reveals(selection)) {
          // 引用标记仍由引用条呈现；保留引用内容区内的实际空白。同行多层
          // 无序标记沿用最内层圆点，前面的标记保留一列占位。
          const prefix = doc.sliceString(line.from, node.from).replace(/> ?/g, '').replace(/[-+*]/g, ' ')
          if (prefix) listMarkerPrefixes.set(line.number, prefix)
          out.push(hideDeco.range(line.from, node.to))
        } else {
          addLineCls(line.number, LIVE_CLASS_NAMES.listMarkerVisible)
        }
        return
      }
      case 'EmphasisMark': {
        const scope = path[path.length - 1]
        if (!scope || !touchesInlineSource(scope.from, scope.to)) {
          out.push(hideDeco.range(node.from, node.to))
        }
        return
      }
      case 'StrikethroughMark': {
        // #483：控制域 = 删除线节点范围，同 EmphasisMark 口径
        const scope = path[path.length - 1]
        if (!scope || !touchesInlineSource(scope.from, scope.to)) {
          out.push(hideDeco.range(node.from, node.to))
        }
        return
      }
      case 'HighlightMark': {
        // #105：控制域 = 高亮范围（含两端边界）；空内容形态（====）无
        // 字面高亮语义，定界符保持可见（源码降级，源文不丢）
        const scope = path[path.length - 1]
        const empty = scope?.firstChild && scope.lastChild &&
          scope.firstChild.to === scope.lastChild.from
        if (empty) {
          return
        }
        if (!scope || !touchesInlineSource(scope.from, scope.to)) {
          out.push(hideDeco.range(node.from, node.to))
        }
        return
      }
      case 'CodeMark': {
        // 仅行内代码的反引号隐藏；围栏 ``` 保留可见
        if (path[path.length - 1]?.name === 'InlineCode') {
          const scope = path[path.length - 1]!
          if (!touchesInlineSource(scope.from, scope.to)) {
            out.push(hideDeco.range(node.from, node.to))
          }
        }
        return
      }
      case 'TaskMarker': {
        if (!touches(node.from, node.to)) {
          const checked = doc.sliceString(node.from + 1, Math.min(node.from + 2, node.to)) !== ' '
          // checkbox 与正文的空隙由 widget margin 表达，不叠加标记后一个空格。
          out.push(taskCheckboxDecos[checked ? 1 : 0]!.range(node.from, markerEnd(node)))
        }
        return
      }
      default:
        return
    }
  })

  for (let i = 0; i < lineCls.length; i++) {
    const set = lineCls[i]
    if (set && set.size > 0) {
      const line = doc.line(fromLine + i)
      // #653/T02：静默类按最内层引用层判定后并入（访问序后写胜出已在
      // quietLines 归一）；callout 行带 data-callout 属性（网格行组合并网
      // 格属性），其余行走既有装饰工厂
      const quiet = quietLines.has(line.number)
      const cls = [...set].sort().join(' ') + (quiet ? ` ${LIVE_CLASS_NAMES.calloutQuiet}` : '')
      const grid = gridLines.get(line.number)
      const calloutType = calloutTypeByLine.get(line.number)
      out.push((calloutType !== undefined
        ? calloutLineDeco(cls, calloutType, grid)
        : grid ? tableGridLineDeco(cls, grid.kind, grid.plan) : lineDeco(cls)).range(line.from))
      const prefix = listMarkerPrefixes.get(line.number)
      // 表格网格行的圆点单独绘制在行缘，源前缀不能额外占一个 grid item。
      if (prefix && !grid) {
        out.push(Decoration.widget({ widget: new ListMarkerIndentWidget(prefix), side: -1 }).range(line.from))
      }
    }
  }
  return out
}

/** 节点首尾 mark 之间的内容 span */
function pushInnerSpan(
  out: Array<Range<Decoration>>,
  node: SyntaxNode,
  markName: string,
  deco: Decoration,
  inlineMathDoc?: Text,
): void {
  let first: SyntaxNode | null = null
  let last: SyntaxNode | null = null
  for (let c = node.firstChild; c; c = c.nextSibling) {
    if (c.name === markName) {
      if (!first) {
        first = c
      }
      last = c
    }
  }
  if (first && last && last.from > first.to) {
    const from = first.to
    const to = last.from
    if (inlineMathDoc) {
      // CM6 的 replace widget 与 mark 共边界时，需要 inclusive 才能被包进来。
      // 只调整单美元侧的排序；公式是否成立仍由 liveMath 判定，$$ 与其他 widget 保持原边界。
      const start = inlineMathDoc.sliceString(from, from + 2)
      const end = inlineMathDoc.sliceString(to - 2, to)
      const inclusiveStart = start[0] === '$' && start[1] !== '$'
      const inclusiveEnd = end[1] === '$' && end[0] !== '$'
      if (inclusiveStart || inclusiveEnd) {
        deco = Decoration.mark({ ...deco.spec, inclusiveStart, inclusiveEnd })
      }
    }
    out.push(deco.range(from, to))
  }
}

// ---- 增量观测（单测与性能探针；字段名沿用 #5 的协议通道） ----

const stats = {
  fullBuildLines: 0,
  lastUpdateScannedLines: 0,
  totalUpdates: 0,
  totalScannedLines: 0,
}

export interface HeadingStats {
  fullBuildLines: number
  lastUpdateScannedLines: number
  totalUpdates: number
  totalScannedLines: number
}

export function getHeadingStats(): HeadingStats {
  return { ...stats }
}

// ---- 解析与装饰状态 ----

/** 网格表格扫描段：行装饰带网格类（tableGridRow / tableGridDelimiter）的
 *  连续行区间（文档位置，升序互不重叠）。行格分类（liveLineNumbers 的
 *  gutterLineClass compute）据此把 decos.between 收窄到表格行段——行装饰
 *  仍是分类的唯一事实源，段只是扫描索引。刻意不用 gridPlans 当索引：它
 *  只是本次局部重建的缓存（doc 变更路径整表换新 Map），未受编辑影响的
 *  表格不在其中（同 formatLiveLineNumber 的口径）。 */
export interface GridTableSegment {
  from: number
  to: number
}

type TableGridLineKind = 'delimiter' | 'header' | 'data'

/** 行号与 Git 装订线共用实际行装饰的表格分类；光标显形时分隔行不再算隐藏。 */
export function tableGridLineKind(specClass: string | undefined): TableGridLineKind | null {
  const classes = specClass?.split(' ') ?? []
  if (classes.includes(LIVE_CLASS_NAMES.tableGridDelimiter)) return 'delimiter'
  if (!classes.includes(LIVE_CLASS_NAMES.tableGridRow)) return null
  return classes.includes(LIVE_CLASS_NAMES.tableHeaderLine) ? 'header' : 'data'
}

export function tableGridLineKindAt(decos: DecorationSet, pos: number): TableGridLineKind | null {
  let kind: TableGridLineKind | null = null
  decos.between(pos, pos, (from, to, deco) => {
    if (from === pos && to === pos) kind = tableGridLineKind(deco.spec.class) ?? kind
  })
  return kind
}

/** 从行装饰提取区间内的网格行段：行首点装饰带网格类的行号聚合成连续段
 *  （段端为该行 Line.to，不含行尾换行；行号连续的行在同一次提取内
 *  已并段）。光标停分隔行时该行
 *  装饰被撤下，段会暂时少这一行——该行本就无类可分类，不影响分类结果；
 *  光标离开后重建区间重提取，段自然并回。 */
function deriveGridSegments(
  decos: DecorationSet,
  ranges: ReadonlyArray<{ from: number; to: number }>,
  doc: Text,
): GridTableSegment[] {
  const lines = new Set<number>()
  for (const range of ranges) {
    decos.between(range.from, range.to, (from, to, deco) => {
      if (to !== from) return // 行装饰为行首点区间
      if (!tableGridLineKind(deco.spec.class)) return
      lines.add(doc.lineAt(from).number)
    })
  }
  if (!lines.size) return []
  const sorted = [...lines].sort((a, b) => a - b)
  const out: GridTableSegment[] = []
  let start = sorted[0]!
  let prev = sorted[0]!
  for (let i = 1; i <= sorted.length; i++) {
    const n = sorted[i]
    if (n === prev + 1) {
      prev = n
      continue
    }
    out.push({ from: doc.line(start).from, to: doc.line(prev).to })
    start = prev = n!
  }
  return out
}

/** 随文本变更映射旧段（无变更或无段时沿用旧引用；整段被删则丢弃） */
function mapGridSegments(segments: readonly GridTableSegment[], changes: ChangeSet): GridTableSegment[] {
  if (changes.empty || segments.length === 0) return segments as GridTableSegment[]
  const out: GridTableSegment[] = []
  for (const seg of segments) {
    const from = changes.mapPos(seg.from, -1)
    const to = changes.mapPos(seg.to, 1)
    if (to > from) out.push({ from, to })
  }
  return out
}

/** 按存活表头迁移覆盖，保留记录的热序。 */
function mapGridOverrides(
  overrides: ReadonlyMap<number, TableGridOverride>,
  changes: ChangeSet,
  tree: Tree,
  doc: Text,
  oldDoc: Text,
): ReadonlyMap<number, TableGridOverride> {
  if (changes.empty || overrides.size === 0) return overrides
  const changedRanges = rebuildChangedRanges(changes)
  const resolveTable = (pos: number) => tableNodeClosest(tree, pos, 1)
  const out = new Map<number, TableGridOverride>()
  for (const [from, entry] of overrides) {
    const mapped = resolveMappedTableIdentity(changes, changedRanges, resolveTable, from, entry.to, doc, oldDoc)
    if (!mapped) continue
    out.set(mapped.from, mapped.to === entry.to ? entry : { ...entry, to: mapped.to })
  }
  return out
}

/** 候选期不按暂态语法删除覆盖；坐标折叠碰撞的记录仍在组合前快照中。 */
function mapGridOverridesPreview(
  overrides: ReadonlyMap<number, TableGridOverride>, changes: ChangeSet,
): ReadonlyMap<number, TableGridOverride> {
  if (changes.empty || overrides.size === 0) return overrides
  const out = new Map<number, TableGridOverride>()
  for (const [from, entry] of overrides) {
    const mappedFrom = changes.mapPos(from, -1)
    if (out.has(mappedFrom)) continue
    const to = changes.mapPos(entry.to, 1)
    out.set(mappedFrom, to === entry.to ? entry : { ...entry, to })
  }
  return out
}

/** 判断表的结构与列数，不受块内表格渲染开关影响。 */
function tableHasValidStructure(doc: Text, tree: Tree, from: number, columns: number): boolean {
  const node = tableNodeClosest(tree, from, 1)
  return node?.from === from && tableGridRowsInfo(doc, node, true)?.columns === columns
}

/** 局部计划未收录未重建的表；已重建但不绘网格的表仍可保留有效覆盖。 */
function pruneGridOverrides(
  overrides: ReadonlyMap<number, TableGridOverride>,
  plans: ReadonlyMap<number, TableGridPlan | null>,
  rebuilt: readonly GridTableSegment[],
  doc: Text,
  tree: Tree,
  containerRender: boolean,
): ReadonlyMap<number, TableGridOverride> {
  let out: Map<number, TableGridOverride> | undefined
  for (const [from, entry] of overrides) {
    const plan = plans.get(from)
    if (plan?.columns === entry.columns) continue
    if (plan === undefined && !rebuilt.some((range) => range.from <= from && from <= range.to)) continue
    if (!containerRender && !plan && tableHasValidStructure(doc, tree, from, entry.columns)) continue
    (out ??= new Map(overrides)).delete(from)
  }
  return out ?? overrides
}

/** 优化登记写入（不可变）：返回淘汰的表身份，调用方同步回退其绘制。 */
function withGridOverride(
  overrides: ReadonlyMap<number, TableGridOverride>,
  tableFrom: number,
  entry: TableGridOverride,
): { overrides: ReadonlyMap<number, TableGridOverride>; evicted: GridTableSegment[] } {
  const next = new Map(overrides)
  const evicted: GridTableSegment[] = []
  next.delete(tableFrom)
  next.set(tableFrom, entry)
  while (next.size > TABLE_OPT_TRACKED_TABLES) {
    const [from, oldest] = next.entries().next().value!
    evicted.push({ from, to: oldest.to })
    next.delete(from)
  }
  return { overrides: next, evicted }
}

/** 排序归并：仅位置重叠（或零隙相接）的段合并；段端不含行尾换行，
 *  行号相邻而来自不同提取的段各自保留——各多一次 between 扫描，
 *  后续任一段被触及重建即重新归并，无正确性影响 */
function mergeGridSegments(list: readonly GridTableSegment[]): GridTableSegment[] {
  const sorted = [...list].sort((a, b) => a.from - b.from || a.to - b.to)
  const out: GridTableSegment[] = []
  for (const seg of sorted) {
    const last = out[out.length - 1]
    if (last && seg.from <= last.to) {
      last.to = Math.max(last.to, seg.to)
    } else {
      out.push({ ...seg })
    }
  }
  return out
}

/** 更新扫描段：旧段随变更映射后保留，重建区间（新坐标）内从**更新后的
 *  装饰集**重提取，两者取并集归并。触及判定用闭端（decos.update 的
 *  filter 对恰在 filterTo 上的点装饰同样生效，边界保守即正确）。
 *  关键不变量：任何可能改动段内装饰的更新路径都返回**新数组引用**
 *  （触及或新增网格行必然归并出新数组；纯映射路径文档引用同步变化兜
 *  底）——liveLineNumbers 的行格分类 memo 以 (doc 引用, 段数组引用) 为
 *  键，据此保证命中时结果必然未变。反之，无触及且无新增时沿用旧引用，
 *  memo 才能命中（表外纯选区移动零重算）。 */
function updateGridSegments(
  oldSegments: readonly GridTableSegment[],
  changes: ChangeSet,
  rebuiltRanges: ReadonlyArray<{ from: number; to: number }>,
  decos: DecorationSet,
  doc: Text,
): GridTableSegment[] {
  const mapped = mapGridSegments(oldSegments, changes)
  const touched = rebuiltRanges.some((range) =>
    mapped.some((seg) => range.from <= seg.to && range.to >= seg.from))
  const found = deriveGridSegments(decos, rebuiltRanges, doc)
  if (!touched && found.length === 0 && mapped === oldSegments) {
    return mapped
  }
  return mergeGridSegments([...mapped, ...found])
}

/** 诊断随源文位置迁移。旧表已移除时靠重建区间清掉旧标记；重判失败的表
 * 按整表替换诊断，即使本次发射只涉及其一行也不漏标、不重叠。选区、查找
 * 显形、轨道重排都不改变退回原因，不走此更新。 */
function replaceTableGridWarnings(
  mapped: RangeSet<TableGridWarning>,
  rebuilt: ReadonlyArray<{ from: number; to: number }>,
  fallbacks: readonly TableGridWarningBatch[],
): RangeSet<TableGridWarning> {
  for (const { from, to } of rebuilt) {
    if (!mapped.size) break
    mapped = mapped.update({ filterFrom: from, filterTo: to, filter: () => false })
  }
  for (const { from, to, warnings } of fallbacks) {
    mapped = mapped.update({ filterFrom: from, filterTo: to, filter: () => false, add: warnings, sort: true })
  }
  return mapped
}

interface LiveRebuildDoc {
  doc: Text
  tree: Tree
  rawTree: Tree
  htmlEnds: ReadonlyMap<number, number>
  fm: SourceRange | null
}

interface LiveCompositionBase extends LiveRebuildDoc {
  changes: ChangeSet
  gridOverrides: ReadonlyMap<number, TableGridOverride>
}

interface LiveDecoState {
  decos: DecorationSet
  tree: Tree
  /** 原树的片段永不带 HTML 裁短；呈现树仅在相同边界下重用。 */
  rawTree: Tree
  htmlEnds: ReadonlyMap<number, number>
  fm: SourceRange | null
  /** #140 成型头区模型（降级 null）；仅 fmTouched 时重析，装饰与 widget 共读 */
  fmModel: FmTableModel | null
  gridPlans: Map<number, TableGridPlan | null>
  /** #372 优化模板登记（跨事务持久，随文本变更映射键——见 TableGridOverride） */
  gridOverrides: ReadonlyMap<number, TableGridOverride>
  gridSegments: GridTableSegment[]
  tableGridWarnings: RangeSet<TableGridWarning>
  compositionPreview: boolean
  /** 装饰与计划冻结在组合前；定稿按净变更映射它们，不拿暂态树当旧结构。 */
  compositionBase: LiveCompositionBase | null
}

function parseTree(doc: Text, fm: SourceRange | null, fragments?: readonly TreeFragment[], htmlSeed?: PairedHtmlParseSeed) {
  const input = docInput(doc)
  const raw = markdownTreeParser.parse(input, fragments)
  const { tree, ends } = pairedHtmlBoundaryPlan(markdownTreeParser, input, raw, fm?.end ?? 0, true, htmlSeed)
  return { tree, raw, htmlEnds: ends }
}

function mapHtmlEnds(ends: ReadonlyMap<number, number>, changes: ChangeSet): ReadonlyMap<number, number> {
  if (ends.size === 0) return ends
  const mapped = new Map<number, number>()
  for (const [from, to] of ends) {
    const start = changes.mapPos(from, 1)
    const end = changes.mapPos(to, -1)
    if (end > start) mapped.set(start, end)
  }
  return mapped
}

/** 裁短变化可能在远离编辑点的闭标签处露出（或吞回）Markdown。重绘范围
 * 覆盖旧、新原树中受影响的整个 HTML 块，不只裁短后的前缀。 */
function htmlBoundaryRebuildRanges(
  previous: Tree, raw: Tree, oldEnds: ReadonlyMap<number, number>, nextEnds: ReadonlyMap<number, number>,
  changes: ChangeSet,
): HtmlBlockSpan[] {
  const inverse = changes.invertedDesc
  return changedHtmlBoundaries(oldEnds, nextEnds).map(({ from, to }) => {
    const old = previous.resolve(inverse.mapPos(from, 1), 1)
    const next = raw.resolve(from, 1)
    return { from, to: Math.max(to, old.name === 'HTMLBlock' ? changes.mapPos(old.to, 1) : to,
      next.name === 'HTMLBlock' ? next.to : to) }
  })
}

function frontmatterOf(doc: Text): SourceRange | null {
  return frontmatterRange(frontmatterHeadText(doc))
}

/** 成型模型只解析已确认的头区，不消费扫描用的边界字符。 */
function frontmatterModelOf(doc: Text, fm: SourceRange | null): FmTableModel | null {
  return fm ? parseFrontmatterTable(doc.sliceString(0, fm.end), fm) : null
}

/** 全量构建（create / 全文替换 / 探针对拍；calloutWrapped 与装配侧
 *  calloutWrapFacet 同值——对拍两侧必须同口径） */
export function buildLivePreviewDecorations(doc: Text, selection: EditorSelection,
  region: TableRegion | null = null, hitReveal: HitRevealContext | null = null, fmFolded = false,
  containerRender = true, metrics: TableReadabilityInput | null = null, calloutWrapped = false): DecorationSet {
  const fm = frontmatterOf(doc)
  const { tree } = parseTree(doc, fm)
  stats.fullBuildLines = doc.lines
  return RangeSet.of(
    emitForRange(tree, doc, selection, fm, 1, doc.lines, new Map(), frontmatterModelOf(doc, fm), region, hitReveal, fmFolded,
      containerRender, metrics, null, null, calloutWrapped),
    true,
  )
}

/** 变更行区间（新文档坐标，行扩展） */
interface LineSpan {
  fromLine: number
  toLine: number
}

interface ChangedRange4 {
  fromA: number
  toA: number
  fromB: number
  toB: number
}

function rebuildChangedRanges(changes: ChangeSet): ChangedRange4[] {
  const changed: ChangedRange4[] = []
  changes.iterChangedRanges((fromA, toA, fromB, toB) => changed.push({ fromA, toA, fromB, toB }))
  return changed
}

const INLINE_SOURCE_SCOPE_NAMES = new Set(['Emphasis', 'StrongEmphasis', 'Strikethrough', 'Highlight', 'InlineCode'])

/** 选区驱动的重建行：旧选区行映射 + 新选区行。from/to 归一防御——
 *  被替换区间整体吞没的选区经 CM6 映射可得 from > to 的反向 Range
 *  （replaceDoc 已归一主路径；此处兜底其余来源），直接建区间会产出
 *  倒置 span 使 emitForRange 分配负长数组。 */
function selectionSpans(tr: Transaction, oldTree: Tree, newTree: Tree = oldTree): LineSpan[] {
  const doc = tr.state.doc
  const spans: LineSpan[] = []
  const push = (from: number, to: number): void => {
    const lo = Math.min(from, to)
    const hi = Math.max(from, to)
    spans.push({ fromLine: doc.lineAt(lo).number, toLine: doc.lineAt(hi).number })
  }
  const pushOld = (from: number, to: number): void =>
    push(tr.changes.mapPos(from, -1), tr.changes.mapPos(to, 1))
  // 单减号行的显隐变化也要重绘其上的父项，选区移动本身不会改变语法树。
  const addDashHeading = (tree: Tree, text: Text, pos: number, add: typeof push): void => {
    const line = text.lineAt(pos)
    if (!line.text.trimEnd().endsWith('-')) return
    for (let node: SyntaxNode | null = tree.resolveInner(line.to, -1); node; node = node.parent) {
      if (listDashUnderlineOf(node, text) === line.number) {
        add(node.from, node.to)
        return
      }
    }
  }
  for (const r of tr.startState.selection.ranges) {
    pushOld(r.from, r.to)
    if (r.empty) addDashHeading(oldTree, tr.startState.doc, r.head, pushOld)
  }
  for (const r of tr.state.selection.ranges) {
    push(r.from, r.to)
    if (r.empty) addDashHeading(newTree, doc, r.head, push)
  }
  const composition = tr.startState.field(inlineCompositionSelection)
  if (composition) {
    const settling = tr.state.field(inlineCompositionSelection) === null
    const origins = composition.left === composition.right ? [composition.left] : [composition.left, composition.right]
    for (const origin of origins) {
      for (const r of origin.ranges) {
        pushOld(r.from, r.to)
        if (!settling) continue
        // 清除起点时，范围中间的标记已由选区行覆盖；向外补齐与端点
        // 相交的格式范围，否则跨行标记只会重绘光标所在的一端。
        for (const [pos, side] of [[r.from, 1], [r.to, -1]] as const) {
          for (let node: SyntaxNode | null = oldTree.resolve(pos, side); node; node = node.parent) {
            if (INLINE_SOURCE_SCOPE_NAMES.has(node.name)) pushOld(node.from, node.to)
          }
        }
      }
    }
    if (settling) mergeSpans(spans, doc.lines)
  }
  return spans
}

/** 矩形格区驱动的重建行：旧/新区域覆盖行（含端点行整段重算——top/bottom
 *  边框类随端点行变化）。蒙版类并入网格格装饰后，区域增删必须同步重刷
 *  受影响行，否则旧类残留（2026-09-28）。 */
function regionSpans(tr: Transaction, doc: Text): LineSpan[] {
  const spans: LineSpan[] = []
  for (const region of [tr.startState.field(tableRegionField, false), tr.state.field(tableRegionField, false)]) {
    if (!region) continue
    const headerNo = doc.lineAt(tr.changes.mapPos(region.tableFrom, -1)).number
    const first = headerNo + region.rowFrom + (region.rowFrom > 0 ? 1 : 0)
    const last = Math.min(headerNo + region.rowTo + (region.rowTo > 0 ? 1 : 0), doc.lines)
    if (last >= first) spans.push({ fromLine: first, toLine: last })
  }
  return spans
}

/** 命中显形驱动的重建行（#251）：hitRevealField 值变化时，新旧命中与
 * 停驻触界的行都要重发射（旧行撤显形/新行上显形；停驻行号在各自事务
 * 坐标系，旧侧经 changes 映射到新坐标）。纯选区事务下 changes 恒等，
 * 映射零成本。
 * 预算钳制（大文档多命中时查找键入路径的成本上界）：
 * - 本 field 只拥有行级类别装饰（grid 行/分隔行/转义符）——命中行文本
 *   无 `|` 与 `\` 时重发射必为空转，按文本过滤（块级公式/Mermaid/代码卡
 *   的回源由各自 StateField、独行图片与行内公式由各自 ViewPlugin 消费，
 *   不经此 span）
 * - span 就地合并（相邻/重叠），合并后总覆盖行数达全文档量级时退为
 *   一次全量重发射（一次 emitForRange 优于数千次逐 span update）
 * - 坐标不可信窗口（docChanged 后 find/occ 来源引用都未刷新——
 *   findStale/occStale 暂态）跳过：装饰随 decos.update 的变更映射自然
 *   移动，重算落位的引用变化事务再按新坐标重发射 */
function hitRevealSpans(tr: Transaction, doc: Text): LineSpan[] {
  const before = tr.startState.field(hitRevealField, false)
  const after = tr.state.field(hitRevealField, false)
  if (!before || !after || before === after) {
    return []
  }
  if (tr.docChanged && after.findSource === before.findSource &&
      after.occSelection === before.occSelection) {
    return []
  }
  const spans: LineSpan[] = []
  const pushHit = (from: number, to: number): void => {
    if (to < from || from > doc.length) {
      return
    }
    const firstLine = doc.lineAt(Math.min(from, doc.length)).number
    const lastLine = doc.lineAt(Math.min(Math.max(to - 1, from), doc.length)).number
    for (let lineNo = firstLine; lineNo <= lastLine; lineNo++) {
      const text = doc.line(lineNo).text
      if (text.includes('|') || text.includes('\\')) {
        spans.push({ fromLine: lineNo, toLine: lineNo })
      }
    }
  }
  for (const hit of after.hits) {
    pushHit(hit.from, hit.to)
  }
  const oldDoc = tr.startState.doc
  // 旧命中坐标可能来自更早的文档（docChanged 后 findStale 漂移窗口内
  // 引用未变，如替换事务后的清空事务）：超出本事务 changeset 覆盖长度
  // （= oldDoc.length）时 mapPos 抛 RangeError，中断整笔 dispatch——
  // 钳到旧文档尾再映射（行级消费语义下无损：该命中即将被重算落位替换）
  const mapOldPos = (pos: number, assoc: number): number =>
    tr.changes.mapPos(Math.min(pos, oldDoc.length), assoc)
  for (const hit of before.hits) {
    pushHit(mapOldPos(hit.from, -1), mapOldPos(hit.to, 1))
  }
  for (const n of after.stickyLines) {
    if (n >= 1 && n <= doc.lines) {
      spans.push({ fromLine: n, toLine: n })
    }
  }
  for (const n of before.stickyLines) {
    if (n >= 1 && n <= oldDoc.lines) {
      const pos = Math.min(tr.changes.mapPos(oldDoc.line(n).from, -1), doc.length)
      spans.push({ fromLine: doc.lineAt(pos).number, toLine: doc.lineAt(pos).number })
    }
  }
  mergeSpans(spans, doc.lines)
  let covered = 0
  for (const s of spans) {
    covered += s.toLine - s.fromLine + 1
  }
  if (covered >= doc.lines) {
    return [{ fromLine: 1, toLine: doc.lines }]
  }
  return spans
}

/** 装饰承载节点名（旧侧种子收集用——不含巨型容器，见模块头注释） */
const SEED_NODE_NAMES = new Set([
  'ATXHeading1', 'ATXHeading2', 'ATXHeading3', 'ATXHeading4', 'ATXHeading5', 'ATXHeading6',
  'SetextHeading1', 'SetextHeading2',
  'HeaderMark', 'EmphasisMark', 'QuoteMark', 'ListMark', 'TaskMarker',
  'Emphasis', 'StrongEmphasis', 'InlineCode', 'HorizontalRule', 'ListItem',
  'Highlight', 'HighlightMark', 'Comment', 'CommentBlock',
  'Table', 'TableHeader', 'TableRow', 'TableCell', 'TableDelimiter',
])

/**
 * 分类容器（尾部差异探测用）。行内节点（InlineCode 等）刻意不入表：
 * 容器探测按块级结构扩展，行内节点高频、纳入会放宽每次重建的扩展面。
 * 已知边界（review 增量轮落档）：在能跨行配对的反引号结构上追加 `
 * 开启跨行 code span 吞掉下方行时，被吞行不进重建区间（变更行与它之间
 * 无种子表节点牵连、InlineCode 非容器分类），行内装饰（转义符等）短暂
 * 残留，选区触及该行即自愈——钉住在 liveEscape.test.ts「已知边界」用例。
 */
const CONTAINER_NAMES = new Set(['FencedCode', 'CodeBlock', 'Blockquote', 'ListItem', 'Table'])

/**
 * 文档变更或组合定稿的重建行区间计算：
 * 1. 种子：变更行（新坐标行扩展）+ 旧树相交装饰节点（映射后的行区间）+
 *    新树相交表格与 Setext 标题 + 选区旧行/新行 + frontmatter 变化时的头块行
 * 2. 容器差异扩展：种子末行的下一行处比较新旧树的容器分类（名字集合与
 *    映射后范围）；分类变化（围栏开闭、列表吸收等）时扩展到容器边界，
 *    迭代至不动点——正常键入在首轮即收敛
 */
function planRebuildSpans(
  before: LiveRebuildDoc,
  after: LiveRebuildDoc,
  changes: ChangeSet,
  changed: readonly ChangedRange4[],
  fmDirty: boolean,
  spans: LineSpan[],
  htmlChanges: readonly HtmlBlockSpan[],
  unchangedTableFrom?: number,
): LineSpan[] {
  const { doc: oldDoc, tree: oldTree, fm: oldFm } = before
  const { doc, tree: newTree, fm: newFm } = after
  const pushSpan = (from: number, to: number): void => {
    if (to < from || from > doc.length) {
      return
    }
    spans.push({
      fromLine: doc.lineAt(Math.min(from, doc.length)).number,
      toLine: doc.lineAt(Math.min(Math.max(to, from), doc.length)).number,
    })
  }
  for (const c of changed) {
    const newFirst = doc.lineAt(c.fromB)
    const newLast = doc.lineAt(c.toB)
    spans.push({ fromLine: newFirst.number, toLine: newLast.number })
    // 旧侧：变更旧行区间内相交的装饰承载节点 → 映射为新坐标
    const oldFrom = oldDoc.lineAt(Math.min(c.fromA, oldDoc.length)).from
    const oldTo = oldDoc.lineAt(Math.min(c.toA, oldDoc.length)).to
    visitRange(oldTree, oldFrom, oldTo, (node) => {
      if (SEED_NODE_NAMES.has(node.name) && !(node.name === 'Table' && node.from === unchangedTableFrom)) {
        pushSpan(changes.mapPos(node.from, -1), changes.mapPos(node.to, 1))
      }
    })
    // 新表可能越过旧种子；Setext 下划线也会向上吸收内容（包括紧邻的
    // 旧表格）。以新树的块为种子，去掉被吸收行上的旧装饰和回退提示。
    visitRange(newTree, newFirst.from, newLast.to, (node) => {
      if ((node.name === 'Table' && node.from !== unchangedTableFrom) ||
          node.name === 'SetextHeading1' || node.name === 'SetextHeading2') {
        pushSpan(node.from, node.to)
      }
    })
  }
  for (const { from, to } of htmlChanges) pushSpan(from, to)
  // callout 身份翻转扩展（#653/T02）：首行声明区间的编辑可翻转容器的
  // callout 身份，容器**全部行**的行类与 data-callout 随之变化——变更
  // 种子只覆盖声明行时其余行会残留旧类。比较受变更影响的 Blockquote 在
  // 新旧树的 callout 身份签名（仅「是否 callout + 类型」——fold/标题变化
  // 只影响声明行自身装饰，该行已在种子内），翻转时扩展重建区间到容器
  // 边界（新旧两侧都进 span）。容器吸收/消失由容器分类差异探测承接，
  // 此处只管「同为 Blockquote 但身份翻转」的窄场景。
  const inverted = changes.invertedDesc
  const identityOf = (treeDoc: Text, node: SyntaxNode | null): string => {
    if (!node || node.name !== 'Blockquote') {
      return 'none'
    }
    const info = calloutOfBlockquote(treeDoc, node)
    return info ? `callout:${info.decl.type}` : 'quote'
  }
  const blockquoteAt = (tree: Tree, pos: number): SyntaxNode | null => {
    for (const node of chainAt(tree, pos)) {
      if (node.name === 'Blockquote') {
        return node
      }
    }
    return null
  }
  for (const c of changed) {
    const nodes: Array<[SyntaxNode, Text]> = [
      ...collectNamedInRange(newTree, c.fromB, c.toB, doc, 'Blockquote'),
      ...collectNamedInRange(oldTree, Math.min(c.fromA, oldDoc.length),
        Math.min(Math.max(c.toA, c.fromA), oldDoc.length), oldDoc, 'Blockquote'),
    ]
    for (const [node, nodeDoc] of nodes) {
      const isNew = nodeDoc === doc
      const identity = identityOf(nodeDoc, node)
      // 对侧树的同位容器（本侧容器首经变更映射到对侧坐标系）
      const otherPos = isNew
        ? Math.min(inverted.mapPos(node.from, -1), oldDoc.length)
        : Math.min(changes.mapPos(node.from, -1), doc.length)
      const otherNode = blockquoteAt(isNew ? oldTree : newTree, otherPos)
      const otherIdentity = identityOf(isNew ? oldDoc : doc, otherNode)
      if (identity === otherIdentity) {
        continue
      }
      pushSpan(node.from, node.to)
      if (otherNode) {
        pushSpan(
          isNew ? changes.mapPos(otherNode.from, -1) : inverted.mapPos(otherNode.from, -1),
          isNew ? changes.mapPos(otherNode.to, 1) : inverted.mapPos(otherNode.to, 1),
        )
      }
    }
  }

  if ((fmDirty && (newFm !== null || oldFm !== null)) || !sameRange(newFm, oldFm)) {
    // 旧 fm 端点映射到新坐标再取行号——fm 前方插入/删除行时旧行号已偏移
    // （#140 外部在头区前插行的场景实测暴露：未映射时清理范围不足，
    // 成型装饰残留在偏移后的行上）
    const oldEndMapped = oldFm
      ? changes.mapPos(Math.min(oldFm.end, oldDoc.length), 1)
      : 0
    const lastLine = Math.max(
      newFm ? doc.lineAt(Math.min(newFm.end, doc.length)).number : 0,
      oldFm ? doc.lineAt(Math.min(oldEndMapped, doc.length)).number : 0,
    )
    spans.push({ fromLine: 1, toLine: Math.max(1, Math.min(lastLine, doc.lines)) })
  }

  mergeSpans(spans, doc.lines)
  expandSpansByContainerDiff(spans, before, after, changes, changed)
  return spans
}

/** 区间内名为 name 的节点（连同所属文档引用返回——新旧树各自坐标系，
 *  #653/T02 callout 身份翻转探测用；不下降进命中节点的子树嵌套同名容器
 *  ——visitRange 会递归，此处按「相交即收」取全部层级的 Blockquote） */
function collectNamedInRange(
  tree: Tree,
  from: number,
  to: number,
  doc: Text,
  name: string,
): Array<[SyntaxNode, Text]> {
  const nodes: Array<[SyntaxNode, Text]> = []
  visitRange(tree, from, to, (node) => {
    if (node.name === name) {
      nodes.push([node, doc])
    }
  })
  return nodes
}

function sameRange(a: SourceRange | null, b: SourceRange | null): boolean {
  if (a === null || b === null) {
    return a === b
  }
  return a.start === b.start && a.end === b.end
}

/** 就地合并重叠/相邻区间并裁剪到文档行界 */
function mergeSpans(spans: LineSpan[], totalLines: number): void {
  for (const s of spans) {
    s.fromLine = Math.max(1, Math.min(s.fromLine, totalLines))
    s.toLine = Math.max(1, Math.min(s.toLine, totalLines))
  }
  spans.sort((a, b) => a.fromLine - b.fromLine || a.toLine - b.toLine)
  const merged: LineSpan[] = []
  for (const s of spans) {
    const last = merged[merged.length - 1]
    if (last && s.fromLine <= last.toLine + 1) {
      last.toLine = Math.max(last.toLine, s.toLine)
    } else {
      merged.push({ ...s })
    }
  }
  spans.length = 0
  spans.push(...merged)
}

function containerProbeChain(tree: Tree, pos: number, line: Line): SyntaxNode[] {
  const chain = chainAt(tree, pos)
  // 探针落在引用标记或列表前缀时不在 Table 节点内。用整条物理行找
  // 实际相交的 Table，否则相邻块的编辑令表格新生/消失时无法扩展到表尾。
  if (!chain.some((node) => node.name === 'Table')) {
    const table = tableNodeOnLine(tree, line.from, line.to)
    if (table) chain.push(table)
  }
  return chain
}

/** 容器分类差异探测：扩展 spans 至受影响容器边界（迭代至不动点） */
function expandSpansByContainerDiff(
  spans: LineSpan[],
  before: LiveRebuildDoc,
  after: LiveRebuildDoc,
  changes: ChangeSet,
  changed: readonly ChangedRange4[],
): void {
  const { doc: oldDoc, tree: oldTree } = before
  const { doc, tree: newTree } = after
  const inverted = changes.invertedDesc
  for (let iter = 0; iter < 128 && spans.length > 0; iter++) {
    let grew = false
    for (const span of spans) {
      if (span.toLine >= doc.lines) {
        continue
      }
      const nextLine = doc.line(span.toLine + 1)
      const newChain = containerProbeChain(newTree, nextLine.from, nextLine)
      const oldPos = Math.min(inverted.mapPos(nextLine.from, -1), oldDoc.length)
      const oldChain = containerProbeChain(oldTree, oldPos, oldDoc.lineAt(oldPos))
      const newKinds = new Set(newChain.filter((c) => CONTAINER_NAMES.has(c.name)).map((c) => c.name))
      const oldKinds = new Set(oldChain.filter((c) => CONTAINER_NAMES.has(c.name)).map((c) => c.name))
      let needExpand = !setEquals(newKinds, oldKinds)
      if (!needExpand) {
        // 同名容器范围差异（列表吸收等）：新范围越过映射旧范围且增量不来自变更
        for (const kind of newKinds) {
          const n = newChain.find((c) => c.name === kind)!
          const o = oldChain.find((c) => c.name === kind)!
          const mappedOFrom = changes.mapPos(o.from, -1)
          const mappedOTo = changes.mapPos(o.to, 1)
          if (n.to > mappedOTo && !changedCovers(changed, mappedOTo, n.to)) {
            needExpand = true
            break
          }
          if (n.from < mappedOFrom && !changedCovers(changed, n.from, mappedOFrom)) {
            needExpand = true
            break
          }
        }
      }
      if (!needExpand) {
        continue
      }
      let fromLine = span.fromLine
      let toLine = span.toLine
      for (const c of newChain) {
        if (CONTAINER_NAMES.has(c.name)) {
          fromLine = Math.min(fromLine, doc.lineAt(c.from).number)
          toLine = Math.max(toLine, doc.lineAt(Math.min(c.to, doc.length)).number)
        }
      }
      for (const c of oldChain) {
        if (CONTAINER_NAMES.has(c.name)) {
          fromLine = Math.min(fromLine, doc.lineAt(changes.mapPos(c.from, -1)).number)
          toLine = Math.max(toLine, doc.lineAt(Math.min(changes.mapPos(c.to, 1), doc.length)).number)
        }
      }
      if (toLine > span.toLine || fromLine < span.fromLine) {
        span.fromLine = Math.max(1, fromLine)
        span.toLine = Math.min(doc.lines, toLine)
        grew = true
      }
    }
    if (!grew) {
      return
    }
    mergeSpans(spans, doc.lines)
  }
}

function setEquals<T>(a: Set<T>, b: Set<T>): boolean {
  if (a.size !== b.size) {
    return false
  }
  for (const v of a) {
    if (!b.has(v)) {
      return false
    }
  }
  return true
}

/** [from, to) 与任一变更区间（新坐标）相交 */
function changedCovers(changed: readonly ChangedRange4[], from: number, to: number): boolean {
  for (const c of changed) {
    if (c.fromB < to && c.toB > from) {
      return true
    }
  }
  return false
}

// ---- StateField ----

const clearInlineCompositionSelection = StateEffect.define<null>()

// IME 的候选选区可能移出已经显形的行内语法。保留组合起点的选区，
// 让消费它的装饰在定稿前继续显示源码，避免 DOM 改动扰动光标。
export const inlineCompositionSelection = StateField.define<InlineCompositionSelection | null>({
  create: () => null,
  update(value, tr) {
    if (tr.effects.some((effect) => effect.is(clearInlineCompositionSelection))) return null
    if (tr.isUserEvent('input.type.compose.start') || (!value && tr.isUserEvent('input.type.compose'))) {
      const selection = tr.startState.selection
      value = { left: selection, right: selection }
    }
    if (!value || !tr.docChanged) return value
    // 空光标可能同时触及左侧闭合标记和右侧开始标记。插入候选后
    // 分别跟随两侧，而不是把候选文字本身变成一段受保护的选区。
    return { left: value.left.map(tr.changes, -1), right: value.right.map(tr.changes, 1) }
  },
})

/** 发布、撤销覆盖和 LRU 淘汰都重发射整表，避免独立网格行各用一套轨道。 */
function reemitHeightPlanRows(
  value: LiveDecoState,
  tr: Transaction,
  node: SyntaxNode,
  metrics: TableReadabilityInput,
): LiveDecoState {
  const state = tr.state
  const doc = state.doc
  const first = doc.lineAt(node.from)
  const last = doc.lineAt(node.to - 1)
  const decos = value.decos.update({
    filterFrom: first.from,
    filterTo: last.to,
    filter: () => false,
    add: emitForRange(value.tree, doc, state.selection, value.fm, first.number, last.number, value.gridPlans, value.fmModel,
      state.field(tableRegionField, false), hitRevealContextOf(state), state.field(fmFoldField, false) ?? false,
      state.facet(tableContainerRenderFacet), metrics, value.gridOverrides, state.field(inlineCompositionSelection),
      state.facet(calloutWrapFacet) === true, { inputRange: state.field(tableCellInputRange, false) }),
    sort: true,
  })
  return {
    ...value,
    decos,
    gridSegments: updateGridSegments(value.gridSegments, tr.changes, [{ from: first.from, to: last.to }], decos, doc),
  }
}

/**
 * #372 高度计划发布（纯效果事务）：逐载荷复核表格身份（Table 节点 from）、
 * 文档引用（区间迁移即过期）、列数与度量签名，验证通过才把优化模板套进
 * 同表共享计划并整表重发射（模板变化 → 行装饰键变 → CM6 重绘；不写回
 * 源文本、不新增宿主消息与撤销记录）。过期载荷记账丢弃。
 */
function applyHeightPlans(
  value: LiveDecoState,
  tr: Transaction,
  payloads: readonly TableHeightPlanPayload[],
): LiveDecoState {
  // 组合期零发布（调度层已守；此处防御深度——组合冻结态不接受列宽重排）
  if (value.compositionPreview) {
    for (let i = 0; i < payloads.length; i++) {
      noteTableOptimizeDiscard()
    }
    return value
  }
  const state = tr.state
  const doc = state.doc
  const metrics = state.facet(tableMetricsFacet)
  let next = value
  for (const payload of payloads) {
    if (!metrics || payload.doc !== doc || payload.metricsSig !== tableMetricsSig(metrics)) {
      noteTableOptimizeDiscard()
      continue
    }
    const node = tableNodeClosest(next.tree, payload.tableFrom, 1)
    if (!node || node.from !== payload.tableFrom) {
      noteTableOptimizeDiscard()
      continue
    }
    const override = next.gridOverrides.get(node.from)
    const cached = next.gridPlans.get(node.from)
    // 表外编辑可能留下不含该表的局部计划缓存；仍须按当前表的列数复核。
    const plan = cached === undefined
      ? tableGridPlan(doc, node, state.facet(tableContainerRenderFacet), metrics, override ?? null)
      : cached
    if (payload.clearOverride === true) {
      // 降级表没有网格计划，但仍持有待清理的优化登记（列数 0）。
      if (!override || (plan?.columns ?? 0) !== payload.columns) {
        noteTableOptimizeDiscard()
        continue
      }
      const gridOverrides = new Map(next.gridOverrides)
      gridOverrides.delete(node.from)
      const gridPlans = new Map(next.gridPlans)
      gridPlans.delete(node.from)
      next = { ...next, gridPlans, gridOverrides }
      if (plan?.baselineTemplate !== undefined && plan.template !== plan.baselineTemplate) {
        next = reemitHeightPlanRows(next, tr, node, metrics)
      }
      noteTableOptimizePublish()
      continue
    }
    if (!plan || plan.columns !== payload.columns) {
      noteTableOptimizeDiscard()
      continue
    }
    if (plan.template === payload.template) {
      // 模板未变：只续热，仍按未重绘记账。
      if (override) {
        const entry = override.to === node.to ? override : { ...override, to: node.to }
        next = { ...next, gridOverrides: withGridOverride(next.gridOverrides, node.from, entry).overrides }
      }
      noteTableOptimizeDiscard()
      continue
    }
    // 轻量基线随计划落缓存（快路径对拍口径）；优化轨道串双写：gridPlans
    // （本事务装饰重建消费）+ gridOverrides（跨事务登记——后续 plan miss
    // 的重算沿用，I-1/I-2/I-4）
    const baseline = plan.baselineTemplate ?? plan.template
    const gridPlans = new Map(next.gridPlans).set(node.from, {
      ...plan, template: payload.template, baselineTemplate: baseline,
    })
    const { overrides: gridOverrides, evicted } = withGridOverride(next.gridOverrides, node.from, {
      to: node.to,
      columns: payload.columns,
      metricsSig: payload.metricsSig,
      template: payload.template,
    })
    next = reemitHeightPlanRows({ ...next, gridPlans, gridOverrides }, tr, node, metrics)
    for (const ev of evicted) {
      const evictedNode = tableNodeClosest(next.tree, ev.from, 1)
      if (!evictedNode) continue
      gridPlans.delete(evictedNode.from)
      next = reemitHeightPlanRows(next, tr, evictedNode, metrics)
    }
    noteTableOptimizePublish()
  }
  return next
}

interface EditedTableRowPlan {
  line: Line
  tableFrom: number
  previous: TableGridPlan
  plan: TableGridPlan
}

/** 同一表的一行数据变了：复用行身份，只重新采样这一行。 */
function planEditedTableRow(
  value: LiveDecoState,
  tr: Transaction,
  before: LiveRebuildDoc,
  tree: Tree,
  changes: ChangeSet,
  changed: readonly ChangedRange4[],
  gridOverrides: ReadonlyMap<number, TableGridOverride>,
): EditedTableRowPlan | null {
  if (value.gridPlans.size === 0) return null
  const state = tr.state
  const doc = state.doc
  const pos = tr.docChanged ? changed[0]?.fromB ?? state.selection.main.head : state.selection.main.head
  const line = doc.lineAt(pos)
  const lineNo = line.number
  if (lineNo > before.doc.lines) return null
  const oldLine = before.doc.line(lineNo)
  if (changed.some((c) => c.fromA < oldLine.from || c.toA > oldLine.to ||
      c.fromB < line.from || c.toB > line.to)) return null

  const pipe = line.text.indexOf('|')
  if (pipe < 0) return null
  const path = chainAt(tree, line.from + pipe + 1)
  const table = path.find((node) => node.name === 'Table')
  const row = path.find((node) => node.name === 'TableRow')
  if (!table || !row) return null
  const oldPlan = value.gridPlans.get(table.from)
  const oldRow = oldPlan?.rows.get(lineNo)
  if (!oldPlan || oldRow?.kind !== 'row' || row.from - line.from !== oldRow.prefixLen ||
      quoteDepthOfLine(oldLine.text) !== quoteDepthOfLine(line.text) ||
      !tableRowCellsForColumns(line.text, line.from, oldPlan.columns, oldRow.prefixLen)) return null
  const oldTable = tableNodeClosest(before.tree, table.from)
  if (oldTable?.from !== table.from || table.to !== changes.mapPos(oldTable.to, 1)) return null

  const oldWidths = oldPlan.rowSamples.get(lineNo)
  if (!oldWidths) return null
  const freshRow = collectColumnSamples([blankContainerPrefix(line.text, oldRow.prefixLen)], oldPlan.columns)
  const maxSamples = oldPlan.maxSamples.map((max, col) => {
    const width = freshRow[col]!
    if (width >= max) return width
    if (oldWidths[col] !== max) return max
    // 只有当前最大样本缩小时才遍历这一列的缓存；遇到同宽样本便可停止。
    let remaining = width
    for (const [n, samples] of oldPlan.rowSamples) {
      if (n === lineNo) continue
      remaining = Math.max(remaining, samples[col]!)
      if (remaining === max) break
    }
    return remaining
  })
  return {
    line, tableFrom: table.from, previous: oldPlan,
    plan: {
      ...oldPlan,
      ...tableGridTracks(maxSamples, state.facet(tableMetricsFacet), gridOverrides.get(table.from) ?? null),
      maxSamples,
      rowSamples: freshRow.some((width, col) => width !== oldWidths[col])
        ? new Map(oldPlan.rowSamples).set(lineNo, freshRow) : oldPlan.rowSamples,
    },
  }
}

/** #142/#372：IME 定稿也复用新行样本，但仅轻量轨道和当前轨道均未变时单行恢复。 */
function settleTableCompositionRow(
  value: LiveDecoState,
  tr: Transaction,
  update: EditedTableRowPlan,
  gridOverrides: ReadonlyMap<number, TableGridOverride>,
): LiveDecoState | null {
  const { line, tableFrom, previous, plan } = update
  if (plan.template !== previous.template ||
      (plan.baselineTemplate ?? plan.template) !== (previous.baselineTemplate ?? previous.template)) return null

  const state = tr.state
  const doc = state.doc
  const lineNo = line.number
  const metrics = state.facet(tableMetricsFacet)
  const gridPlans = new Map(value.gridPlans).set(tableFrom, plan)
  const decos = value.decos.update({
    filterFrom: line.from,
    filterTo: line.to,
    filter: () => false,
    add: emitForRange(value.tree, doc, state.selection, value.fm, lineNo, lineNo, gridPlans, value.fmModel,
      state.field(tableRegionField, false), hitRevealContextOf(state), state.field(fmFoldField, false) ?? false,
      state.facet(tableContainerRenderFacet), metrics, gridOverrides,
      state.field(inlineCompositionSelection), state.facet(calloutWrapFacet) === true,
      { inputRange: state.field(tableCellInputRange, false) }),
    sort: true,
  })
  return {
    ...value,
    decos,
    gridPlans,
    gridOverrides,
    gridSegments: updateGridSegments(value.gridSegments, tr.changes, [line], decos, doc),
    compositionPreview: false,
    compositionBase: null,
  }
}

/** 全量构建（create 与设置热重配共用）：树/头区/网格计划从头解析，
 *  gridPlans 新 Map（容器行 plan 按 facet 当前值重算）。热重配沿用结构完好
 *  的优化登记（gridOverrides）；同事务改写文档时，先迁移再校验结构。
 *  metrics 变化时登记的度量签名自然失配（调度层重新优化后覆盖） */
function buildLiveDecoState(
  state: EditorState,
  prevOverrides: ReadonlyMap<number, TableGridOverride> = new Map(),
  remap?: { changes: ChangeSet; oldDoc: Text },
): LiveDecoState {
  const fm = frontmatterOf(state.doc)
  const { tree, raw, htmlEnds } = parseTree(state.doc, fm)
  let gridOverrides = remap
    ? mapGridOverrides(prevOverrides, remap.changes, tree, state.doc, remap.oldDoc) : prevOverrides
  if (remap && !remap.changes.empty) {
    // 结构校验不受渲染开关影响，关闭时也须清除已损坏表格的覆盖。
    const valid = new Map<number, TableGridOverride>()
    for (const [from, override] of gridOverrides) {
      if (tableHasValidStructure(state.doc, tree, from, override.columns)) {
        valid.set(from, override)
      }
    }
    gridOverrides = valid
  }
  const fmModel = frontmatterModelOf(state.doc, fm)
  stats.fullBuildLines = state.doc.lines
  const gridPlans = new Map<number, TableGridPlan | null>()
  const fallbacks: TableGridWarningBatch[] = []
  const decos = RangeSet.of(
    emitForRange(tree, state.doc, state.selection, fm, 1, state.doc.lines, gridPlans, fmModel,
      state.field(tableRegionField, false), hitRevealContextOf(state), state.field(fmFoldField, false) ?? false,
      state.facet(tableContainerRenderFacet), state.facet(tableMetricsFacet), gridOverrides,
      state.field(inlineCompositionSelection), state.facet(calloutWrapFacet) === true,
      { fallbacks, inputRange: state.field(tableCellInputRange, false) }), true)
  return {
    decos,
    tree,
    rawTree: raw,
    htmlEnds,
    fm,
    fmModel,
    gridPlans,
    gridOverrides,
    gridSegments: deriveGridSegments(decos, [{ from: 0, to: state.doc.length }], state.doc),
    tableGridWarnings: RangeSet.of(fallbacks.flatMap(({ warnings }) => warnings), true),
    compositionPreview: false,
    compositionBase: null,
  }
}

export const liveDecorationsField = StateField.define<LiveDecoState>({
  create: buildLiveDecoState,
  update(value, tr) {
    // #372 高度计划发布：调度层经纯效果事务一次发布（只认纯效果事务——
    // 与 doc/选区混排的事务按过期丢弃，防止坐标竞态）
    const heightPlans = tr.effects.filter((e) => e.is(applyTableHeightPlan))
    if (heightPlans.length > 0) {
      if (tr.docChanged || tr.selection !== undefined) {
        for (let i = 0; i < heightPlans.length; i++) {
          noteTableOptimizeDiscard()
        }
        return value
      }
      return applyHeightPlans(value, tr, heightPlans.map((e) => e.value))
    }
    // #296 三轮「块内表格渲染」热重配：facet 变化走与 create 同构的全量重建——
    // 增量路径不感知 facet，且 gridPlans 缓存的容器行 plan 需按新开关重算。
    // #371 可读度量注入（tableMetricsFacet）同款通道：字号/盒模型度量变化
    // 时全量重算列宽计划（下限随度量变化，行装饰内联值随之更新）
    const base = value.compositionBase
    const containerRender = tr.state.facet(tableContainerRenderFacet)
    if (tr.startState.facet(tableContainerRenderFacet) !== containerRender ||
        tr.startState.facet(tableMetricsFacet) !== tr.state.facet(tableMetricsFacet)) {
      return buildLiveDecoState(tr.state, base?.gridOverrides ?? value.gridOverrides, {
        changes: base ? base.changes.compose(tr.changes) : tr.changes,
        oldDoc: base?.doc ?? tr.startState.doc,
      })
    }
    // #251 命中显形：hitRevealField 值变化（命中集增删/停驻种入收缩）也
    // 是重建触发源——依赖读取（下方 hitRevealSpans）保证该 field 先更新
    const hitRevealChanged = tr.startState.field(hitRevealField, false) !== tr.state.field(hitRevealField, false)
    // 折叠切换检测（零写回 effect 事务）：头区装饰随折叠态重建
    const fmFoldChanged =
      (tr.startState.field(fmFoldField, false) ?? false) !== (tr.state.field(fmFoldField, false) ?? false)
    const compositionChanged = tr.startState.field(inlineCompositionSelection) !== tr.state.field(inlineCompositionSelection)
    const settlingPreview = base !== null && tr.annotation(tableCompositionSettled) === true
    if (!tr.docChanged && !settlingPreview && tr.selection === undefined && !hitRevealChanged &&
        !fmFoldChanged && !compositionChanged &&
        sameTableRegion(tr.startState.field(tableRegionField, false), tr.state.field(tableRegionField, false))) {
      return value
    }
    if (!tr.docChanged && !settlingPreview) {
      // 折叠切换：头区行（1..fm 末行）整体重发射——卡片装饰不随选区变，
      // 但随折叠态变；独立于选区/表格路径，组合预览期间不写文档同样生效。
      // 组合冻结态（compositionPreview）刻意随值保留：折叠重建走本分支的
      // 显式发射，不得因此提前解除组合期「装饰冻结」守卫（解除归
      // settled/正常写事务），否则后续组合期选区事务会以陈旧 fmModel 重算
      if (fmFoldChanged) {
        const doc = tr.state.doc
        const fmLast = doc.lineAt(Math.min(value.fm ? value.fm.end : 0, doc.length)).number
        const fmFolded = tr.state.field(fmFoldField, false) ?? false
        const decos = value.decos.update({
          filterFrom: doc.line(1).from,
          filterTo: doc.line(fmLast).to,
          filter: () => false,
          add: emitForRange(value.tree, doc, tr.state.selection, value.fm, 1, fmLast, value.gridPlans,
            value.fmModel, tr.state.field(tableRegionField, false), hitRevealContextOf(tr.state), fmFolded,
            tr.state.facet(tableContainerRenderFacet), tr.state.facet(tableMetricsFacet), value.gridOverrides,
            tr.state.field(inlineCompositionSelection), tr.state.facet(calloutWrapFacet) === true,
            { inputRange: tr.state.field(tableCellInputRange, false) }),
          sort: true,
        })
        return {
          ...value,
          decos,
          gridSegments: updateGridSegments(value.gridSegments, tr.changes,
            [{ from: doc.line(1).from, to: doc.line(fmLast).to }], decos, doc),
        }
      }
      if (value.compositionPreview) return value
      // 纯选区移动：树不变，仅重建旧/新选区所在行的 mark 显形
      const doc = tr.state.doc
      let decos = value.decos
      let scanned = 0
      const rebuilt: Array<{ from: number; to: number }> = []
      for (const span of [...selectionSpans(tr, value.tree), ...regionSpans(tr, doc), ...hitRevealSpans(tr, doc)]) {
        const from = doc.line(span.fromLine).from
        const to = doc.line(span.toLine).to
        rebuilt.push({ from, to })
        decos = decos.update({
          filterFrom: from,
          filterTo: to,
          filter: () => false,
          add: emitForRange(value.tree, doc, tr.state.selection, value.fm, span.fromLine, span.toLine, value.gridPlans, value.fmModel,
            tr.state.field(tableRegionField, false), hitRevealContextOf(tr.state), tr.state.field(fmFoldField, false) ?? false,
            tr.state.facet(tableContainerRenderFacet), tr.state.facet(tableMetricsFacet), value.gridOverrides,
            tr.state.field(inlineCompositionSelection), tr.state.facet(calloutWrapFacet) === true,
            { inputRange: tr.state.field(tableCellInputRange, false) }),
          sort: true,
        })
        scanned += span.toLine - span.fromLine + 1
      }
      stats.totalUpdates += 1
      stats.lastUpdateScannedLines = scanned
      stats.totalScannedLines += scanned
      return {
        ...value,
        decos,
        gridSegments: updateGridSegments(value.gridSegments, tr.changes, rebuilt, decos, doc),
        compositionPreview: false,
        compositionBase: null,
      }
    }

    const doc = tr.state.doc
    const stepChanged = rebuildChangedRanges(tr.changes)
    const before: LiveRebuildDoc = base ?? {
      doc: tr.startState.doc,
      tree: value.tree,
      rawTree: value.rawTree,
      htmlEnds: value.htmlEnds,
      fm: value.fm,
    }
    const changes = base ? base.changes.compose(tr.changes) : tr.changes
    const changed = base ? rebuildChangedRanges(changes) : stepChanged
    const prevOverrides = base?.gridOverrides ?? value.gridOverrides
    // 闭合围栏的行尾也参与判定：在 fm.end 插入字符或删除换行可使头区失效。
    // 未识别头区或围栏恰止于扫描上限时，还需检查 CRLF 的第二个字符。
    const fmLastRelevantOffset = before.fm && before.fm.end < FM_SCAN_LIMIT ? before.fm.end : FM_SCAN_LIMIT + 1
    const fmTouched = changed.some((c) => c.fromA <= fmLastRelevantOffset)
    const fm = fmTouched ? frontmatterOf(doc) : before.fm
    const parsed = tr.docChanged
      ? parseTree(
        doc,
        fm,
        TreeFragment.applyChanges(TreeFragment.addTree(value.rawTree), stepChanged),
        value.htmlEnds.size > 0
          ? { ends: mapHtmlEnds(value.htmlEnds, tr.changes), fragments: TreeFragment.applyChanges(TreeFragment.addTree(value.tree), stepChanged) }
          : undefined,
      )
      : { tree: value.tree, raw: value.rawTree, htmlEnds: value.htmlEnds }
    const { tree, raw, htmlEnds } = parsed
    if (tr.annotation(tableCompositionPreview)) {
      // 候选文字由 CM6 原生 DOM 管理；只平移网格装饰，避免解析暂态列数
      // 导致整表闪退源码。结束后正常事务或 settled 选区事务重新计算。
      // fmModel 刻意沿用旧值：装饰平移须与模型一致，组合结束再重析。
      return {
        ...value,
        decos: value.decos.map(tr.changes),
        tree,
        rawTree: raw,
        htmlEnds,
        fm,
        fmModel: value.fmModel,
        gridSegments: mapGridSegments(value.gridSegments, tr.changes),
        tableGridWarnings: value.tableGridWarnings.map(tr.changes),
        gridOverrides: mapGridOverridesPreview(prevOverrides, changes),
        compositionPreview: true,
        compositionBase: { ...before, changes, gridOverrides: prevOverrides },
      }
    }
    const gridOverrides = mapGridOverrides(prevOverrides, changes, tree, doc, before.doc)
    const oldEnds = mapHtmlEnds(before.htmlEnds, changes)
    const htmlChanges = htmlBoundaryRebuildRanges(before.rawTree, raw, oldEnds, htmlEnds, changes)
    const rowPlan = (!base || !tr.docChanged) && htmlChanges.length === 0 && sameRange(before.fm, fm)
      ? planEditedTableRow(value, tr, before, tree, changes, changed, gridOverrides) : null
    if (!tr.docChanged && base && rowPlan) {
      const fast = settleTableCompositionRow(value, tr, rowPlan, gridOverrides)
      if (fast) return fast
    }
    // 定稿慢路径和正文变更共用重建。旧表范围先经净变更映射再取行号，
    // 即使候选删行、表头移位或 Table 消失，也不使用冻结计划里的旧行号。
    const selected = tr.selection !== undefined || base ? selectionSpans(tr, value.tree, tree) : []
    const editedRow = base ? null : rowPlan
    const stableTableFrom = editedRow && editedRow.previous.template === editedRow.plan.template
      ? editedRow.tableFrom : undefined
    const spans = [...planRebuildSpans(before, { doc, tree, rawTree: raw, htmlEnds, fm }, changes, changed, fmTouched, selected, htmlChanges,
      stableTableFrom),
      ...regionSpans(tr, doc), ...hitRevealSpans(tr, doc)]
    // #140：头区有净变更才重析成型模型，候选期间仍沿用旧模型。
    const fmModel = fmTouched ? frontmatterModelOf(doc, fm) : value.fmModel
    const gridPlans = new Map<number, TableGridPlan | null>()
    if (editedRow) gridPlans.set(editedRow.tableFrom, editedRow.plan)
    // 优化登记随变更映射键（表格身份迁移），随新值返回——增量路径的局部
    // gridPlans 不含未重建表，plan miss 重算经登记沿用优化轨道串（I-1/I-2）
    let decos = value.decos.map(tr.changes)
    let scanned = 0
    const rebuilt: Array<{ from: number; to: number }> = []
    const fallbacks: TableGridWarningBatch[] = []
    for (const span of spans) {
      const from = doc.line(span.fromLine).from
      const to = doc.line(span.toLine).to
      rebuilt.push({ from, to })
      decos = decos.update({
        filterFrom: from,
        filterTo: to,
        filter: () => false,
        add: emitForRange(tree, doc, tr.state.selection, fm, span.fromLine, span.toLine, gridPlans, fmModel,
          tr.state.field(tableRegionField, false), hitRevealContextOf(tr.state), tr.state.field(fmFoldField, false) ?? false,
          containerRender, tr.state.facet(tableMetricsFacet), gridOverrides,
          tr.state.field(inlineCompositionSelection), tr.state.facet(calloutWrapFacet) === true,
          { fallbacks, inputRange: tr.state.field(tableCellInputRange, false) }),
        sort: true,
      })
      scanned += span.toLine - span.fromLine + 1
    }
    stats.totalUpdates += 1
    stats.lastUpdateScannedLines = scanned
    stats.totalScannedLines += scanned
    if (scanned >= doc.lines) {
      stats.fullBuildLines = doc.lines
    }
    return {
      decos,
      tree,
      rawTree: raw,
      htmlEnds,
      fm,
      fmModel,
      gridPlans,
      gridOverrides: pruneGridOverrides(gridOverrides, gridPlans, rebuilt, doc, tree, containerRender),
      gridSegments: updateGridSegments(value.gridSegments, tr.changes, rebuilt, decos, doc),
      tableGridWarnings: replaceTableGridWarnings(value.tableGridWarnings.map(tr.changes), rebuilt, fallbacks),
      compositionPreview: false,
      compositionBase: null,
    }
  },
  provide: (f) => [
    inlineCompositionSelection,
    // #150 格位共存：mark 装饰源经 Prec.low 排到全部 widget 装饰源之后
    // （decorations facet 的输入序即 RangeSet.spans 的 rank 序）。CM6 构建
    // 行 DOM 时，replace widget 只会被 rank 不低于自己的活跃 mark 嵌套
    // （rangeset activeForPoint 以 rank 过滤覆盖 mark）——默认序下本源先于
    // liveLinks/liveMath 注册，格内双链/图片/公式 widget 便裸露成
    // .cm-line（CSS grid 容器）直接子元素，各自多占一个格位，grid 自动
    // 放置把后续单元格顶到多出的行。降序后 widget 连同其 cm-widgetBuffer
    // 测量缓冲嵌套进覆盖它的 grid-cell mark span 内，含 widget 的行与普通
    // 行的行级子元素构成等价（管道 ×3 + 单元格 span ×N），渲染保留且网格
    // 不再错位。事件处理器与 StateField 本体不参与本调整，装配顺序不变。
    Prec.low(EditorView.decorations.from(f, (s) => s.decos)),
    // `<br>` 的四个源字符是一个可见换行。将其设为原子范围，退格时
    // 一次合行，方向键也不会钻进不可见的 <、b、r、> 中间。
    EditorView.atomicRanges.of((view) => {
      const breaks: Array<Range<Decoration>> = []
      for (const visible of view.visibleRanges) {
        view.state.field(f).decos.between(visible.from, visible.to, (from, to, deco) => {
          if (deco.spec.tableCellBreak) breaks.push(deco.range(from, to))
        })
      }
      return Decoration.set(breaks, true)
    }),
  ],
})

// ---- 间接装饰（视口内纯样式） ----

/**
 * 间接装饰构建（纯数据输入：doc/visibleRanges/selection/直接装饰集）：
 * 视口内标题行挂 inview 类，光标所在行另加 active（行背景强调提示，
 * CSS 见 main.css——#55 已移除左缘竖线，类不再单独绘制任何样式）。
 * 标题行身份来自直接装饰集（树驱动），围栏内伪标题天然不参与。
 */
export function buildViewportLiveDecorations(
  doc: Text,
  visibleRanges: ReadonlyArray<{ from: number; to: number }>,
  selection: EditorSelection,
  direct: DecorationSet,
): DecorationSet {
  const ranges: Array<Range<Decoration>> = []
  for (const range of visibleRanges) {
    direct.between(range.from, range.to, (from, _to, value) => {
      const cls = value.spec['class']
      if (typeof cls !== 'string' || !cls.includes(HEADING_CLASS_NAMES.line) || cls.includes(HEADING_CLASS_NAMES.inview)) {
        return
      }
      const lineNo = doc.lineAt(from).number
      const active = isLineActive(selection, doc, lineNo)
      ranges.push(
        (active ? inviewActiveDeco : inviewDeco).range(doc.line(lineNo).from),
      )
    })
  }
  return RangeSet.of(ranges, true)
}

const inviewDeco = Decoration.line({ class: HEADING_CLASS_NAMES.inview })
const inviewActiveDeco = Decoration.line({
  class: `${HEADING_CLASS_NAMES.inview} ${HEADING_CLASS_NAMES.active}`,
})

/** CSS grid 的留白可能让 CM6 默认点击命中隐藏管道，甚至把中格点击映射
 * 到右格；先按实际点击的格 DOM 约束源位置。mouseup 再核对一次，处理
 * 浏览器默认选区定位晚于 mousedown 的情况，空格也必须可点可编辑。 */
const gridPointerDown = new WeakMap<EditorView, LivePointerPress>()

/**
 * #57：把落在安全表格隐藏结构（管道 / 分隔行 / 格间空白）上的选区端点
 * 收缩到最近的可见内容边界；端点已在可见格内容或表外文本上时返回 null。
 * 方向口径（与 tableEditing 的 protectGridPointerSelection 一致，#57 评审
 * B-5 统一）：forward = 该端点是选区的文档序**右端**——收缩取 ≤pos 的
 * 最近边界（不吞入右前方格）；左端（forward=false）取 ≥pos 的最近边界。
 * 两端各自向选区内侧收缩，选区因此可以跨格、跨行与跨进表格，而删除
 * 防护由 tableEditing 的选区级规划承担。
 */
export function snapGridSelectionHead(state: EditorState, pos: number, forward: boolean): number | null {
  const field = state.field(liveDecorationsField, false)
  if (!field) return null
  const line = state.doc.lineAt(pos)
  const table = chainAt(field.tree, Math.min(line.from + 1, state.doc.length))
    .find((node) => node.name === 'Table')
  if (!table) return null
  // 网格行装饰存在即意味着 plan 已缓存（装饰发射与缓存同源）；未缓存视为
  // 非网格表，不干预（视口外调用理论不可达，posAtCoords 只产生可见位置）。
  const plan = field.gridPlans.get(table.from)
  if (!plan) return null
  const columns = plan.columns
  const bodies = state.field(tableCellInputRange, false)
  const isDelimiter = line.number === plan.delimiterLine
  const contentEntry = plan.rows.get(line.number)
  const isContent = contentEntry !== undefined
  if (!isDelimiter && !isContent) return null
  // 行解析：前缀感知切分（#296 审查轮：内建 blank + 首格 clamp）——坐标零偏移
  const prefixLenOfLine = (lineNo: number): number => plan.rows.get(lineNo)?.prefixLen ?? 0
  const bounds = (cells: TableCellRange[]) => cells.flatMap(cell => {
    const { from, to } = tableCellBody(bodies, cell)
    return [from, to]
  })
  const boundariesOf = (lineNo: number): number[] | null => {
    const target = state.doc.line(lineNo)
    const cells = tableRowCellsForColumns(target.text, target.from, columns, prefixLenOfLine(lineNo))
    return cells ? bounds(cells) : null
  }
  if (isContent) {
    const cells = tableRowCellsForColumns(line.text, line.from, columns, contentEntry.prefixLen)
    if (!cells) return null
    // 格区间（含首尾空白/填充）归属该格：clamp 到内容区间
    for (const cell of cells) {
      if (pos >= cell.from && pos <= cell.to) {
        const { from, to } = tableCellBody(bodies, cell)
        return from === to && cell.from < cell.to
          ? cell.from
          : Math.max(from, Math.min(to, pos))
      }
    }
    // 行首/行间/行尾管道：收缩到本行最近的可见内容边界
    const boundaries = bounds(cells)
    if (forward) {
      const before = boundaries.filter((b) => b <= pos)
      if (before.length) return Math.max(...before)
    } else {
      const after = boundaries.filter((b) => b >= pos)
      if (after.length) return Math.min(...after)
    }
  }
  // 分隔行或行首管道之前：跨行取相邻内容行的末/首内容边界
  const numbers = [...plan.rows.keys()].sort((a, b) => a - b)
  if (forward) {
    for (let i = numbers.length - 1; i >= 0; i--) {
      if (numbers[i]! > line.number) continue
      const boundaries = boundariesOf(numbers[i]!)
      const before = boundaries?.filter((b) => b <= pos) ?? []
      if (before.length) return Math.max(...before)
    }
  } else {
    for (let i = 0; i < numbers.length; i++) {
      if (numbers[i]! < line.number) continue
      const boundaries = boundariesOf(numbers[i]!)
      const after = boundaries?.filter((b) => b >= pos) ?? []
      if (after.length) return Math.min(...after)
    }
  }
  return null
}

/** 鼠标拖选可跨格延伸（#57）；双击和三击仍只在起始格的内容区间内定位。 */
const gridCellMouseSelection = EditorView.mouseSelectionStyle.of((view, event) => {
  if (event.button !== 0 || event.ctrlKey || event.metaKey || event.altKey) return null
  const target = event.target instanceof Element ? event.target : null
  const cell = target?.closest<HTMLElement>('.vsidian-table-grid-row > .vsidian-table-grid-cell')
  const row = cell?.parentElement
  if (!cell || !row) return null
  const cells = [...row.querySelectorAll<HTMLElement>(':scope > .vsidian-table-grid-cell')]
  const line = view.state.doc.lineAt(view.posAtDOM(row, 0))
  // 前缀感知切分（#296 审查轮）：引用行原文不 blank 会多出含 `>` 的首格，
  // 与 DOM 格数不匹配而整体失效；形态学回退与树口径一致
  const range = tableRowCellsForColumns(line.text, line.from, cells.length,
    containerPrefixLen(line.text))?.[cells.indexOf(cell)]
  if (!range) return null
  // 空格子的源码填充不属于用户内容。再次点击时落在填充前，避免把
  // 保留的输入节点变成下一次键入文字的前置空格。
  const body = tableCellBody(view.state.field(tableCellInputRange, false), range)
  const empty = body.from === body.to && range.from < range.to
  let from = empty ? range.from : body.from, to = empty ? range.from : body.to
  // #57：落点在起始格内容上原样使用；越出起始格时收缩到最近的可见
  // 内容边界（隐藏管道 / 分隔行 / 格间空白不作选区端点），表外文本原样。
  const hit = (e: MouseEvent) => {
    const pos = view.posAtCoords({ x: e.clientX, y: e.clientY }, false) ?? from
    if (pos >= from && pos <= to) return pos
    return snapGridSelectionHead(view.state, pos, pos > from) ?? pos
  }
  const start = hit(event)
  const previousAnchor = view.state.selection.main.anchor
  // snap 方向口径（#57 评审 B-5）：forward = 端点是选区的文档序右端
  // （收缩取 ≤pos 的边界、向选区内侧收）；与 tableEditing 的
  // protectGridPointerSelection（anchor<head / head<anchor 判右端）一致。
  // shift+点击时锚点是相对新点击点 start 的另一端：锚点在右侧才传 true。
  let anchor = event.shiftKey
    ? (previousAnchor >= from && previousAnchor <= to ? previousAnchor
      : snapGridSelectionHead(view.state, previousAnchor, previousAnchor > start) ?? previousAnchor)
    : start
  const selection = (head: number) => anchor === head
    ? EditorSelection.create([EditorSelection.cursor(head, empty ? 1 : head === to ? -1 : head === from ? 1 : 0)])
    : EditorSelection.single(anchor, head)
  const word = event.detail === 2 ? view.state.wordAt(start) : null
  let startFrom = event.detail >= 3 ? from : word ? Math.max(from, Math.min(to, word.from)) : start
  let startTo = event.detail >= 3 ? to : word ? Math.max(from, Math.min(to, word.to)) : start
  gridPointerDown.set(view, captureLivePointerPress(view, event))
  return {
    get(current, extend) {
      const end = hit(current)
      if (extend) return selection(end)
      if (event.detail >= 3) return EditorSelection.single(from, to)
      if (word) {
        // 双击的起始词对齐保留；拖动侧按落点收缩（wordAt 的词不跨隐藏管道）
        const currentWord = view.state.wordAt(end)
        return end < startFrom
          ? EditorSelection.single(startTo, currentWord?.from ?? end)
          : EditorSelection.single(startFrom, currentWord?.to ?? end)
      }
      return selection(end)
    },
    update(update) {
      if (!update.docChanged) return
      from = update.changes.mapPos(from, -1)
      to = update.changes.mapPos(to, 1)
      anchor = update.changes.mapPos(anchor)
      startFrom = update.changes.mapPos(startFrom)
      startTo = update.changes.mapPos(startTo)
    },
  }
})

function clampGridCellPointer(event: MouseEvent, view: EditorView): boolean {
  if (event.button !== 0 || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return false
  const target = event.target instanceof Element ? event.target : null
  const cell = target?.closest<HTMLElement>('.vsidian-table-grid-row > .vsidian-table-grid-cell')
  if (!cell) return false
  const down = gridPointerDown.get(view)
  gridPointerDown.delete(view)
  if (!down || event.detail > 1 ||
      !view.state.selection.main.empty ||
      view.state.field(tableRegionField, false) ||
      !isCleanLivePointerClick(view, down, event)) return false
  const row = cell.parentElement
  if (!row) return false
  const column = [...row.querySelectorAll<HTMLElement>(':scope > .vsidian-table-grid-cell')].indexOf(cell)
  if (column < 0) return false
  const line = view.state.doc.lineAt(view.posAtDOM(row, 0))
  const range = tableRowCellsForColumns(line.text, line.from,
    row.querySelectorAll(':scope > .vsidian-table-grid-cell').length,
    containerPrefixLen(line.text))?.[column]
  if (!range) return false
  const body = tableCellBody(view.state.field(tableCellInputRange, false), range)
  const empty = body.from === body.to && range.from < range.to
  const from = empty ? range.from : body.from
  const to = empty ? range.from : body.to
  const hit = view.state.selection.main.head
  if (hit >= from && hit < to) return false
  const pos = hit < from ? from : to
  const assoc = empty ? 1 : pos === to ? -1 : 1
  if (hit === to && view.state.selection.main.assoc === assoc) return false
  view.dispatch({ selection: EditorSelection.create([EditorSelection.cursor(pos, assoc)]) })
  event.preventDefault()
  return true
}

/** 间接装饰 ViewPlugin：仅按 visibleRanges 更新，update 内不触发 DOM 测量 */
const viewportLivePlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet
    compositionTimer: ReturnType<typeof setTimeout> | undefined
    constructor(view: EditorView) {
      this.decorations = buildViewportLiveDecorations(
        view.state.doc,
        view.visibleRanges,
        view.state.selection,
        view.state.field(liveDecorationsField).decos,
      )
    }
    update(update: ViewUpdate) {
      if (update.docChanged || update.selectionSet || update.viewportChanged) {
        this.decorations = buildViewportLiveDecorations(
          update.state.doc,
          update.view.visibleRanges,
          update.state.selection,
          update.state.field(liveDecorationsField).decos,
        )
      }
    }
    destroy() {
      clearTimeout(this.compositionTimer)
    }
  },
  {
    decorations: (plugin) => plugin.decorations,
    eventHandlers: {
      compositionstart() {
        clearTimeout(this.compositionTimer)
      },
      compositionend(_event: CompositionEvent, view: EditorView) {
        // 等 CM6 的组合定稿 flush 完成，再恢复通常的行内语法显隐。
        // 同步 dispatch 会打断组合定稿；销毁时撤销待执行的刷新。
        this.compositionTimer = setTimeout(() => {
          view.dispatch({ effects: clearInlineCompositionSelection.of(null) })
        }, 0)
      },
      mouseup(event: MouseEvent, view: EditorView) {
        return clampGridCellPointer(event, view)
      },
    },
  },
)

// 折叠 field 与消费它的扩展同模块初始化，避免 widget 的反向引用把 field 留到分包末尾。
/**
 * 折叠切换 effect（零写回）：标题栏热区或折叠 chevron 点击 → 携带本
 * effect 的事务由 fmFoldField 消费。不落文档、不产生撤销历史。
 */
export const fmFoldToggle = StateEffect.define<null>()

/**
 * 折叠状态（视图态，不写源文件、不跨会话持久化，重开文档全展开）：
 * frontmatter 单块且恒在文档首，布尔承载即可（代码块按围栏起点存集合
 * 是多块场景）。头区降级瞬间收起态无消费面（模型为 null 零发射），
 * 恢复成型后收起态自然复现。
 */
export const fmFoldField = StateField.define<boolean>({
  create: () => false,
  update(value, tr) {
    for (const eff of tr.effects) {
      if (eff.is(fmFoldToggle)) {
        return !value
      }
    }
    return value
  },
})

/** Live Preview 装饰装配：直接（StateField）+ 间接（ViewPlugin） */
export const livePreviewDecorations: Extension = [
  // #251 命中显形状态源（依赖 findStateField 的 matches——findDecorations
  // 缺席的裸装配场景由 field 读取容错为空集，行为不变）
  hitRevealField,
  fmFoldField,
  liveDecorationsField,
  gridCellMouseSelection,
  viewportLivePlugin,
  // #371 可读度量注入通道（探针测量 + Facet 热重配；缺省 null 保持
  // #142 静态下限行为）
  tableMetricsExtension,
  // #372 离开编辑后的整表高度优化调度（两列；活动期零搜索，离开一次发布）
  tableHeightScheduler,
]
