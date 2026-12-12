// Live 块级原生 HTML 装饰（#567/T02，规格「Live 的状态与选区」表）：
// - 块表：Lezer HTMLBlock 节点派生（shared/htmlBlock 的顶层扫描——与
//   Reading 侧 markdown-it html_block token 两端对拍钉住），增量重建
//   （种子 = 变更区间 ∪ 相交旧块，窗口内树扫描、窗口外映射保留）。
// - 片段替换装饰：未触及 = **精确区间 [from, to] inline replace widget**
//   （liveEmbed #247 同款——保持 inline 是键盘垂直导航可进入该行的前提，
//   块级 replace 会被 CM6 跳过整行）；触及（selectionTouchesRange 语义：
//   折叠光标含两端、非空选区严格相交、任一 range 命中）= 撤下 widget
//   源码显形，**不扩大到相邻文字/整行**，兄弟块独立显隐；命中显形
//   （hitIntersectsRange，查找定位/锚点导航抵达源码区间）同列触发。
// - 纯 <style> 块（Q6A）：恒不发射装饰——源码常显可直接编辑，不占位。
// - 渲染区点击保护（#742）：渲染内容 ignoreEvent=true——其上的 mousedown、keydown、
//   copy 不进编辑器管线，内部选区变化被编辑器忽略；渲染内容承载原生交互（折叠、
//   勾选、输入、播放、帧内交互），零写回。进入源码只经两个入口：右上角编辑按钮
//   （onEdit 选中完整源码）与键盘光标移入。宿主按下、键入守卫与选区事务过滤补齐
//   ignoreEvent 的缺口。行内 HTML（liveInlineHtml）不在保护范围，仍点击即选中完整源码。
// - 显隐切换不产生文档修改或独立撤销历史（纯装饰派生，零写回）。
// - IME：复用组合起点的源码显形保护。原生光标回退到 HTML 前的缩进时，
//   不能把仍在定稿的多行源码替换成 widget；定稿后恢复通常的显隐规则。
import { Facet, RangeSet, StateField, Transaction, type ChangeSet, type EditorState, type Extension, type Range, type Text } from '@codemirror/state'
import { BlockWrapper, Decoration, EditorView, WidgetType, type DecorationSet } from '@codemirror/view'
import { ViewPlugin, ViewUpdate } from '@codemirror/view'
import { inlineCompositionSelection, inlineSourceTouchesRange, liveDecorationsField, type InlineCompositionSelection } from './liveDecorations'
import { hitIntersectsRange, hitRangesOf, hitRevealField, type HitRange } from './hitReveal'
import { classifyHtmlDivBlock, htmlBlockTagReader, htmlDivWrappersOf, isPureStyleHtmlBlock, pairedHtmlBlocksOf, topLevelHtmlBlockSpansOfTree, type HtmlBlockSpan, type HtmlDivBlock, type HtmlDivWrapper } from '../shared/htmlBlock'
import { htmlBlockRenderHtml } from './htmlSanitize'
import { splitReadingFragment } from './readingBlocks'
import { markNativeMarkdownBlock, populateReadingBlockContent } from './readingView'
import { refreshNativeMarkdownPanes, VirtualReadingView, type NativeMarkdownPane } from './readingVirtualView'
import { buildGraphicChrome, isGraphicChromeTarget } from './graphicBlockChrome'
import { DocumentStyleBinding, type DocStyleResourcePort } from './docStyleLoader'
import { disposeHtmlResourcesOf, htmlLinkNavigationHref, prepareHtmlResources } from './htmlResourceMount'
import { linkClickIsClean, liveImagesOfView } from './liveLinks'
import {
  htmlFragmentIsInvisible,
  isFadedSourceCopy,
  liveHtmlFadedSourceOf,
  pairedContainerIsInvisible,
  syncFadedSource,
} from './htmlFadedSource'
import { mountLiveHtmlEmbedBlock, unmountLiveHtmlEmbedBlock } from './liveEmbed'
import { NATIVE_EMBED_SCOPE_ATTR } from '../shared/docStyle'
import { t } from '../shared/i18n'
import type { SyntaxNode, Tree } from '@lezer/common'

/** #567 Live HTML 块宿主稳定类名（样式契约 content 域 live-html-widget
 *  条目同源；宿主兼任 hover 边框与编辑按钮的定位包裹层） */
export const LIVE_HTML_CLASS_NAMES = {
  /** widget 根宿主（inline replace 的替换物，块级呈现；携带源码区间
   *  dataset 供点击拦截器定位） */
  host: 'vsidian-live-html',
  /** 净化内容容器（原生语义 DOM 的直接父级——docScope 标记面） */
  content: 'vsidian-live-html-content',
} as const

/** #572（T07）Live widget 内 iframe 的命中区接管结构（外层命中机制）：
 *  沙箱/跨域子文档是独立 document，帧内指针事件**不冒泡到父文档**——
 *  CM6 的 mousedown 拦截器无从命中，无法兑现「单击 iframe 可视区域 →
 *  选中完整源码」。以透明覆盖层（shield）盖住帧可视区，指针事件落在
 *  父文档元素上、正常冒泡到拦截器（结构载体而非事件自监听——「跨域
 *  iframe 不能冒充可直接监听的子 DOM」的落档形态）。Reading 侧不接管
 *  （规格 U13：承载受支持的原生交互）。#742 起 shield 只用于行内 HTML 片段
 *  （行内仍点击显形）；块级渲染区受点击保护、帧内直接交互，不装 shield——定位
 *  包裹层（.vsidian-live-html-frame，已公开的样式入口）两种形态照常装配。 */
export const LIVE_HTML_FRAME_CLASS_NAMES = {
  /** iframe 定位包裹层（shield 的定位上下文；行内宿主内 inline-block） */
  frame: 'vsidian-live-html-frame',
  /** 透明命中接管层（inset:0 覆盖帧——样式契约 live-html-widget 条目） */
  shield: 'vsidian-live-html-frame-shield',
} as const

/** Live widget 内 iframe 装配定位包裹层（幂等——已包裹的帧跳过）；shield 为真时
 *  包裹层内再加透明命中层（仅行内片段） */
function wrapLiveIframes(content: HTMLElement, shield: boolean): void {
  for (const iframe of Array.from(content.querySelectorAll('iframe'))) {
    if (iframe.parentElement?.classList.contains(LIVE_HTML_FRAME_CLASS_NAMES.frame) === true) {
      continue
    }
    const frame = document.createElement('div')
    frame.className = LIVE_HTML_FRAME_CLASS_NAMES.frame
    iframe.replaceWith(frame)
    frame.append(iframe)
    if (shield) {
      const layer = document.createElement('div')
      layer.className = LIVE_HTML_FRAME_CLASS_NAMES.shield
      frame.append(layer)
    }
  }
}

/** 装饰实例缓存上限（键 = 源文 + 区间 + docScope；与 liveEmbed 同量级） */
export const liveHtmlDecoCacheLimit = 64

/** 一个 Live HTML 块（LF 全文 offset，end 不含；source 为源文全量） */
export interface LiveHtmlSpan extends HtmlBlockSpan {
  source: string
  div: HtmlDivBlock
  tags: ReturnType<typeof htmlBlockTagReader>
}

/** 树窗口内顶层 HTMLBlock 扫描（表构建/增量重建共用） */
function scanHtmlSpans(
  doc: Text, tree: Tree | null, from = 0, to = doc.length, previous?: readonly LiveHtmlSpan[],
): LiveHtmlSpan[] {
  if (!tree) return []
  const spans = topLevelHtmlBlockSpansOfTree(tree).filter((span) => span.to > from && span.from < to)
  if (spans.length === 0) return []
  const known = previous && new Map(previous.map((span) => [span.source, span]))
  return spans.map((span) => {
    const source = doc.sliceString(span.from, span.to)
    const prior = known?.get(source)
    return prior ? { ...prior, ...span } : { ...span, source, div: classifyHtmlDivBlock(source), tags: htmlBlockTagReader(source) }
  })
}

/**
 * #576 评审 P2-5：顶层结构签名守卫（块级与行内增量重建共用）。
 * 窗口化增量的安全前提是「变更区之外解析结构不变」；块级结构开关
 * （围栏开闭等）的传播影响会使**变更区之外**的块整体重分类
 * （HTMLBlock ↔ FencedCode——重解析后树是正确的，错的是窗口外保留的
 * 旧条目与缺口）。守卫：旧树顶层块经变更映射后与新树顶层逐一对照
 * （节点名 + 边界），全一致 = 变更区外无重分类（窗口外旧条目可信，
 * 纯增量保持——普通打字的顶层结构通常不变）；任一不一致（含块数增减）
 * = 退全量重扫（树是权威）。树未推进（同引用）由调用方短路。
 * #576 四轮复审 P2-4：顶层名与边界一致**不足以**证明容器内部结构不变
 * ——嵌套引用/列表内的 FencedCode 等重分类不改变顶层 Blockquote 的名
 * 与映射边界。补第二道：变更区间的**新旧两端**（iterChangedRanges 的
 * fromA/toA 旧坐标与 fromB/toB 新坐标——映射会落到删除区起点之前而
 * 看不到旧结构）各取祖先链名序列对照——内部重分类必然改变编辑点所处
 * 的结构路径（如 Blockquote>Blockquote>FencedCode ↔ Blockquote>
 * FencedCode），名序列不同即退全量（每次编辑多付常数次 O(depth) 对照）。
 * #576 五轮复审 P2-3：链上**名序列**相同仍不充分——围栏开串 3→4 个
 * 反引号使 FencedCode 扩张吞后文（编辑点新旧链名同为
 * CodeMark>FencedCode>Blockquote>Document）。签名升级为**名 + 区间**：
 * 旧链区间经变更映射（from 端 assoc -1 / to 端 +1——「节点覆盖或邻接
 * 变更且自身结构不变」时映射区间恰等于新区间，普通打字不误报），与
 * 新链对照；重分类的扩张/收缩必然造成任一层区间失配。
 */
export function topLevelStructureStable(
  changes: ChangeSet,
  oldTree: Tree,
  newTree: Tree,
): boolean {
  let o = oldTree.topNode.firstChild
  let n = newTree.topNode.firstChild
  for (; o !== null && n !== null; o = o.nextSibling, n = n.nextSibling) {
    if (o.name !== n.name) {
      return false
    }
    if (changes.mapPos(o.from, 1) !== n.from || changes.mapPos(o.to, -1) !== n.to) {
      return false
    }
  }
  if (o !== null || n !== null) {
    return false
  }
  const chainSigOf = (tree: Tree, pos: number, changes: ChangeSet | null): string => {
    const clamped = Math.max(0, Math.min(pos, tree.length - 1))
    let node: SyntaxNode | null = tree.resolveInner(clamped, 1)
    const parts: string[] = []
    while (node !== null) {
      const from = changes !== null ? changes.mapPos(node.from, -1) : node.from
      const to = changes !== null ? changes.mapPos(node.to, 1) : node.to
      parts.push(`${node.name}:${from},${to}`)
      node = node.parent
    }
    return parts.join('>')
  }
  let chainsStable = true
  changes.iterChangedRanges((fromA, toA, fromB, toB) => {
    if (!chainsStable) {
      return
    }
    const oldEnd = Math.max(fromA, toA - 1)
    const newEnd = Math.max(fromB, toB - 1)
    if (chainSigOf(oldTree, fromA, changes) !== chainSigOf(newTree, fromB, null) ||
      chainSigOf(oldTree, oldEnd, changes) !== chainSigOf(newTree, newEnd, null)) {
      chainsStable = false
    }
  })
  return chainsStable
}

/**
 * 块表增量重建（liveEmbed.rebuildEmbedSpans 同款纪律）：种子 = 变更区间
 * （新坐标）∪ 映射后与之相交的旧块；窗口内树扫描（树是权威——HTMLBlock
 * 的界定来自解析器，不猜嵌套），窗口外映射保留。坍缩条目（区间倒挂）
 * 丢弃。树缺席（liveDecorationsField 未初始化）时保持旧表——发射层仍有
 * 语法兜底。#576 评审 P2-5：prevTree 在场且顶层结构签名不稳定时退
 * 全量重扫（围栏开闭的传播重分类覆盖窗口外）。
 */
export function rebuildHtmlSpans(
  doc: Text,
  tr: Transaction,
  prev: readonly LiveHtmlSpan[],
  tree: Tree | null,
  prevTree?: Tree | null,
): LiveHtmlSpan[] {
  const changes = tr.changes
  let seedFrom = doc.length + 1
  let seedTo = -1
  changes.iterChangedRanges((_fromA, _toA, fromB, toB) => {
    seedFrom = Math.min(seedFrom, fromB)
    seedTo = Math.max(seedTo, toB)
  })
  if (seedTo < 0) {
    return prev as LiveHtmlSpan[]
  }
  const mapped = prev.map((s) => ({
    ...s,
    from: changes.mapPos(s.from, 1),
    to: changes.mapPos(s.to, -1),
  }))
  for (const m of mapped) {
    if (m.to + 1 >= seedFrom && m.from <= seedTo + 1) {
      seedFrom = Math.min(seedFrom, m.from)
      seedTo = Math.max(seedTo, m.to)
    }
  }
  if (tree === null) {
    // 树缺席（理论不可达——docChanged 时 liveDecorationsField 先行重建）：
    // 保守只做映射，不产新块（降级方向 = 不渲染新 html，源码可见）
    return mapped.filter((m) => m.to > m.from)
  }
  if (prevTree != null && tree !== prevTree && !topLevelStructureStable(changes, prevTree, tree)) {
    // 块级重分类（围栏开闭的传播影响）：窗口策略不安全——全量重扫
    return scanHtmlSpans(doc, tree, 0, doc.length, prev)
  }
  const out: LiveHtmlSpan[] = []
  for (const m of mapped) {
    if (m.to <= m.from) {
      continue // 坍缩产物（整块删除）
    }
    if (m.to < seedFrom || m.from > seedTo) {
      out.push(m) // 窗口外保留（映射语义：未受变更影响的块）
    }
  }
  out.push(...scanHtmlSpans(doc, tree, Math.max(0, seedFrom), Math.min(doc.length, seedTo), prev))
  out.sort((a, b) => a.from - b.from)
  return out
}

/** 全文档 HTML 块表：docChanged 时增量重建；树变化（增量解析推进）同样
 *  重建；纯选区移动零成本。树取自 liveDecorationsField（装配序在其后） */
export const liveHtmlSpansField = StateField.define<readonly LiveHtmlSpan[]>({
  create(state) {
    return scanHtmlSpans(state.doc, state.field(liveDecorationsField, false)?.tree ?? null)
  },
  update(value, tr) {
    const prevTree = tr.startState.field(liveDecorationsField, false)?.tree ?? null
    const tree = tr.state.field(liveDecorationsField, false)?.tree ?? null
    if (!tr.docChanged) {
      // 装饰状态会随光标变动；只有实际语法树推进时才重扫块表。
      return tree === prevTree ? value : scanHtmlSpans(tr.state.doc, tree, 0, tr.state.doc.length, value)
    }
    return rebuildHtmlSpans(tr.state.doc, tr, value, tree, prevTree)
  },
})

type LiveHtmlRenderSpan = HtmlBlockSpan & {
  source: string
  paired?: true
  referenceSource?: string
  styleSources?: readonly HtmlBlockSpan[]
}

function referenceSourceOf(state: EditorState, from: number): string {
  const definitions: string[] = []
  const seen = new Set<number>()
  state.field(liveDecorationsField, false)?.tree.iterate({ enter(node) {
    if (node.to <= from) return false
    if (node.name === 'LinkReference') {
      // 保留定义所在的完整 Markdown 容器。截取 LinkReference 本身会丢掉
      // 首行的列表/引用前缀，却保留续行前缀，导致跨行定义重解析失败。
      let owner = node.node
      while (owner.parent && owner.parent.name !== 'Document') owner = owner.parent
      if (owner.from >= from && !seen.has(owner.from)) {
        definitions.push(state.doc.sliceString(owner.from, owner.to))
        seen.add(owner.from)
      }
      return false
    }
  } })
  return definitions.join('\n\n')
}

function htmlPresentationOf(state: EditorState) {
  const from = state.field(liveDecorationsField, false)?.fm?.end ?? 0
  const chunks = state.field(liveHtmlSpansField).filter((span) => span.from >= from)
  const pairs = pairedHtmlBlocksOf(chunks)
  const spans: LiveHtmlRenderSpan[] = []
  let referenceSource: string | undefined
  let index = 0
  for (const pair of pairs) {
    while (chunks[index] && chunks[index]!.from < pair.from) spans.push(chunks[index++]!)
    const source = state.doc.sliceString(pair.from, pair.to)
    const styleSources: HtmlBlockSpan[] = []
    while (chunks[index] && chunks[index]!.from < pair.to) {
      const chunk = chunks[index++]!
      if (isPureStyleHtmlBlock(chunk.source)) {
        styleSources.push({ from: state.doc.lineAt(chunk.from).from, to: state.doc.lineAt(chunk.to).to })
      }
    }
    spans.push({ from: pair.from, to: pair.to, source, paired: true,
      referenceSource: source.includes('[') ? (referenceSource ??= referenceSourceOf(state, from)) : undefined,
      styleSources })
  }
  spans.push(...chunks.slice(index))
  const looseStarts = new Set(spans.filter(span => !span.paired).map(span => span.from))
  const divs = htmlDivWrappersOf(chunks)
  return { spans, divs: new Map([...divs].filter(([, pair]) => looseStarts.has(pair.open) && looseStarts.has(pair.close))) }
}

const liveHtmlPresentation = StateField.define<ReturnType<typeof htmlPresentationOf>>({
  create: htmlPresentationOf,
  update(value, tr) {
    return tr.startState.field(liveHtmlSpansField) === tr.state.field(liveHtmlSpansField)
      ? value : htmlPresentationOf(tr.state)
  },
  provide: (field) => EditorView.blockWrappers.compute([field, 'doc'], (state) => {
    const ranges: Array<Range<BlockWrapper>> = []
    for (const [pos, wrapper] of state.field(field).divs) {
      if (pos === wrapper.open && wrapper.align !== undefined) {
        ranges.push(BlockWrapper.create({ tagName: 'div', attributes: { align: wrapper.align } }).range(
          state.doc.lineAt(pos).to + 1,
          state.doc.lineAt(wrapper.close).from,
        ))
      }
    }
    return BlockWrapper.set(ranges, true)
  }),
})

const hideHtmlDivTag = Decoration.replace({})

/** 文档身份标记（T01 探针 b2 隔离基座）：根正文注入 'doc'，嵌入内部
 *  Live 的目标身份键随 T04 装载器接线；缺省不挂标记 */
const liveHtmlDocScopeFacet = Facet.define<string | null, string | null>({
  combine: (values) => values[values.length - 1] ?? null,
})

/** 根文档 docScope 身份（主正文装配与各缺省面共用，防字面量双写漂移） */
export const ROOT_DOC_SCOPE = 'doc'

/** docScope 装配扩展（syncController 经 extraExtensions 注入根正文） */
export function liveHtmlDocScope(scope: string): Extension {
  return liveHtmlDocScopeFacet.of(scope)
}

/** docScope 读取面（#568/T03 行内装饰消费同一通道——不新建装载面；
 *  未装配（嵌入实例，随 T04 接线）时为 null） */
export function liveHtmlDocScopeOf(state: import('@codemirror/state').EditorState): string | null {
  return state.facet(liveHtmlDocScopeFacet)
}

/** #570（T05）资源解析的来源文档身份（嵌入内部 Live = B 的 fsPath；主文
 *  缺省 null = 面板自身文档 A）。与 docScope facet 同款注入面——widget
 *  toDOM 按所属视图读取，srcset/媒体属性与 CSS 资源按此身份订阅解析 */
const liveHtmlResourceSourceFacet = Facet.define<string | null, string | null>({
  combine: (values) => values[values.length - 1] ?? null,
})

/** 嵌入内部 Live 的资源来源装配（embedCard createLiveInstance 注入 B 的
 *  fsPath；主文不装配——hub 订阅 sourceDocUri 缺省即面板文档） */
export function liveHtmlResourceSource(fsPath: string | null): Extension {
  return liveHtmlResourceSourceFacet.of(fsPath)
}

/** 视图的资源来源身份读取面（widget toDOM 消费） */
export function liveHtmlResourceSourceOf(state: import('@codemirror/state').EditorState): string | null {
  return state.facet(liveHtmlResourceSourceFacet)
}

// ---- #742 渲染区点击保护：链接激活通道与三道守卫 ----

type HtmlLinkActivate = (href: string, srcStart: number, srcEnd: number) => void

/** #742 受保护渲染区内的链接激活通道——Live 正文链接同一出口（liveInstance 装配
 *  为 link.activate 上报，内部文档与外链由宿主分流）。缺省不激活：单测直驱与无
 *  宿主桥的视图只阻断导航 */
const liveHtmlLinkActivateFacet = Facet.define<HtmlLinkActivate, HtmlLinkActivate>({
  combine: (values) => values[values.length - 1] ?? (() => {}),
})

/** 链接激活通道装配（liveInstance 与 createLinkInteractions 同点注入同一执行体） */
export function liveHtmlLinkActivate(activate: HtmlLinkActivate): Extension {
  return liveHtmlLinkActivateFacet.of(activate)
}

const HTML_GUARD_CONTROL_SELECTOR = 'input, textarea, select, button, a[href], summary, label'

/** 未聚焦首次按下时可作原生交互的目标（含内部子元素）。带 href 的链接走专门的
 *  保焦分支；无 href 的占位锚与普通渲染文字相同，不属于豁免。 */
export function isHtmlGuardControlTarget(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(HTML_GUARD_CONTROL_SELECTOR) !== null
}

/** 渲染宿主内不归点击保护的目标：右上角编辑按钮组（自有 mousedown 处理）与 #743
 *  淡显副本（交给编辑器管线的 mousedown 拦截器——与编辑按钮同源） */
function isHtmlGuardExceptTarget(target: Element): boolean {
  return isGraphicChromeTarget(target) || isFadedSourceCopy(target)
}

/** 目标是否嵌在 host 内的嵌入卡里（卡片自持交互：事件不进 host 所属编辑器的管线、
 *  宿主按下守卫不介入）。host 自身处在更外层的卡片内时不算——那张卡的 Live 自己
 *  渲染的块级 HTML 照常受保护 */
function embedCardWithin(target: Element, host: Element): boolean {
  const embed = target.closest(`[${NATIVE_EMBED_SCOPE_ATTR}]`)
  return embed !== null && host.contains(embed)
}

/** 目标是否落在受保护的块级 HTML 渲染内容内：在块级宿主内，且不在该宿主内嵌的
 *  嵌入卡里（嵌入卡沿用自身交互归属）。链接目标判定与 DOM 选区归属同一判定 */
function htmlGuardHost(target: Element): Element | null {
  const host = target.closest(`.${LIVE_HTML_CLASS_NAMES.host}`)
  return host !== null && !embedCardWithin(target, host) ? host : null
}

function inHtmlGuardProtected(target: Element): boolean {
  return htmlGuardHost(target) !== null
}

/** 目标（含其内部子元素）是否是受保护渲染内容内的链接 */
export function isHtmlGuardLinkTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false
  const link = target.closest('a[href]')
  return link !== null && inHtmlGuardProtected(link)
}

/** 落在渲染区选区内会被拦下的编辑导航键（可打印键另按单字符判定） */
const HTML_GUARD_EDITING_KEYS: ReadonlySet<string> = new Set([
  'Backspace', 'Delete', 'Enter', 'Tab', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown',
  'Home', 'End', 'PageUp', 'PageDown', 'Insert',
])

/** 键盘事件的修饰键状态（键入守卫判定入参） */
export interface HtmlGuardKeyMods {
  ctrl: boolean
  meta: boolean
  alt: boolean
  shift: boolean
}

/**
 * 键入守卫判定（DOM 选区落在受保护渲染内容内、事件目标为正文时）：
 * - 普通按键与编辑键一律拦——此时编辑器选区停在看不见的旧光标处，键入会改到别处；
 * - 复制放行：Ctrl/Cmd+C 与 Ctrl+Insert（Windows 的复制替代键位）；
 * - 剪切与粘贴拦下：Ctrl/Cmd+X、V 与 Shift+Delete、Shift+Insert（Windows 替代键位）；
 * - 其余 Ctrl、Alt 组合与功能键照常（撤销、查找、AltGr 输入、F 键、Escape）。
 */
export function htmlKeyboardGuardAction(key: string, mods: HtmlGuardKeyMods): 'pass' | 'guard' {
  const combo = mods.ctrl || mods.meta
  const lower = key.toLowerCase()
  if (combo) {
    if (lower === 'c' || (lower === 'insert' && !mods.shift)) return 'pass'
    return lower === 'v' || lower === 'x' || lower === 'insert' ? 'guard' : 'pass'
  }
  if (mods.alt) return 'pass'
  return key.length === 1 || HTML_GUARD_EDITING_KEYS.has(key) ? 'guard' : 'pass'
}

/** 最近的真实 Live 编辑器。用编辑器根找实例，不能从任意宿主向下找：
 *  块中若有嵌入编辑器，findFromDOM(宿主) 会先命中内层 .cm-content。 */
export function liveViewAtDom(target: Element): EditorView | null {
  for (let root = target.closest('.cm-editor'); root !== null; root = root.parentElement?.closest('.cm-editor') ?? null) {
    const view = root instanceof HTMLElement ? EditorView.findFromDOM(root) : null
    if (view?.dom === root) return view
  }
  return null
}

function viewOwnsContent(view: EditorView, target: Element): boolean {
  return view.contentDOM.contains(target) &&
    !embedCardWithin(target, view.contentDOM) && liveViewAtDom(target) === view
}

/** 读取本实例受保护块里的 DOM 选区。折叠选区仍受键入保护，但没有可复制文字。 */
export function htmlGuardSelection(view: EditorView): Selection | null {
  const selection = (view.root as Document).getSelection?.() ?? null
  if (selection === null) return null
  return nodeInHtmlGuard(view, selection.anchorNode) || nodeInHtmlGuard(view, selection.focusNode)
    ? selection
    : null
}

export function domSelectionInHtmlGuard(view: EditorView): boolean {
  return htmlGuardSelection(view) !== null
}

function nodeInHtmlGuard(view: EditorView, node: Node | null): boolean {
  return htmlGuardHostOfNode(view, node) !== null
}

function htmlGuardHostOfNode(view: EditorView, node: Node | null): Element | null {
  if (!node) return null
  const element = node.nodeType === 1 ? (node as Element) : node.parentElement
  const host = element && htmlGuardHost(element)
  return host !== null && element !== null && viewOwnsContent(view, element) ? host : null
}

/**
 * CM6 测量也会读取 DOM 选区，不必经过被 widget 忽略的 selectionchange。只有
 * 同一受保护块的原生选区被折叠映射为块首时，才不让这笔选区写进正文模型；正文
 * 起拖、键盘/按钮显形、编辑事务都照常派发。
 */
export function keepNativeHtmlSelection(view: EditorView, transactions: readonly Transaction[]): boolean {
  if (transactions.length !== 1) return false
  const tr = transactions[0]!
  const next = tr.selection
  if (!next || next.ranges.length !== 1 || !next.main.empty ||
      tr.docChanged || tr.effects.length) return false
  const event = tr.annotation(Transaction.userEvent)
  if (event !== 'select' && event !== 'select.pointer') return false
  const selection = (view.root as Document).getSelection?.()
  if (!selection) return false
  const { anchorNode, anchorOffset, focusNode, focusOffset } = selection
  if (!anchorNode || !focusNode) return false
  const host = htmlGuardHostOfNode(view, anchorNode)
  if (host === null || htmlGuardHostOfNode(view, focusNode) !== host ||
      view.posAtDOM(anchorNode, anchorOffset) !== next.main.head ||
      view.posAtDOM(focusNode, focusOffset) !== next.main.head) return false

  // 近期按键也会让 DOM 回读带 scrollIntoView，不能凭它区分动作来源。只有
  // 仍在执行的编辑器键位命令拥有这笔选区（如从文首表格按 Ctrl+Home）。
  if (view.plugin(liveHtmlInputGuard)?.editorKeydown?.currentTarget === view.contentDOM) return false

  // 给 CM6 一笔空更新收下本次 DOM 观测；只丢弃事务会触发 CM6 回写正文选区。
  // 空更新本身也可能回写选区，只在原端点仍在本视图内时恢复原生方向与范围。
  view.update([tr.startState.update()])
  if ((selection.anchorNode !== anchorNode || selection.anchorOffset !== anchorOffset ||
       selection.focusNode !== focusNode || selection.focusOffset !== focusOffset) &&
      view.contentDOM.contains(anchorNode) && view.contentDOM.contains(focusNode)) {
    selection.setBaseAndExtent(anchorNode, anchorOffset, focusNode, focusOffset)
  }
  return true
}

/**
 * 键入守卫（#742）：DOM 选区落在受保护渲染内容内时，键入与粘贴不触及文档。挂在
 * 编辑器根的**捕获阶段**——先于编辑器自身的按键与粘贴处理（真实 Chromium 实证：
 * 晚于编辑器注册的监听拦不住第一下 Backspace）。事件目标不是本视图正文（焦点在
 * 渲染区内的控件上、或在别的编辑器里）时不生效——按键归控件或那个编辑器。
 *
 * 同一插件兼管**点回正文复位**：DOM 选区还留在渲染区时在正文上普通按下，若点中
 * 的正是光标原位，编辑器的鼠标选区处理因选区未变而不派发（且阻止了 mousedown
 * 默认行为），DOM 选区不会被重写，之后的按键仍会被上面的守卫拦下。此时派发一笔
 * select.pointer 事务，让编辑器把 DOM 选区同步回正文选区（点中别处时编辑器自己
 * 会派发，这里不介入）。
 */
const liveHtmlInputGuard = ViewPlugin.fromClass(class {
  editorKeydown?: KeyboardEvent

  constructor(readonly view: EditorView) {
    view.dom.addEventListener('mousedown', this.onMousedown, true)
    view.dom.addEventListener('keydown', this.onKeydown, true)
    view.dom.addEventListener('paste', this.onPaste, true)
  }
  private guarded(event: Event): boolean {
    return event.target === this.view.contentDOM && domSelectionInHtmlGuard(this.view)
  }
  private onMousedown = (event: MouseEvent): void => {
    if (event.button !== 0 || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return
    const target = event.target
    if (!(target instanceof Element) || !viewOwnsContent(this.view, target)) return
    if (inHtmlGuardProtected(target) || !domSelectionInHtmlGuard(this.view)) return
    this.view.dispatch({ selection: this.view.state.selection, userEvent: 'select.pointer' })
  }
  private onKeydown = (event: KeyboardEvent): void => {
    if (!this.guarded(event)) return
    if (htmlKeyboardGuardAction(event.key, {
      ctrl: event.ctrlKey, meta: event.metaKey, alt: event.altKey, shift: event.shiftKey,
    }) === 'guard') {
      event.preventDefault()
    }
  }
  private onPaste = (event: ClipboardEvent): void => {
    if (!this.guarded(event)) return
    event.preventDefault()
    event.stopImmediatePropagation()
  }
  destroy(): void {
    this.view.dom.removeEventListener('mousedown', this.onMousedown, true)
    this.view.dom.removeEventListener('keydown', this.onKeydown, true)
    this.view.dom.removeEventListener('paste', this.onPaste, true)
  }
}, {
  eventObservers: {
    keydown(event) {
      // CM6 自己的 DOM 回读已结束，接下来才是键盘处理器。事件离开内容区监听器后
      // currentTarget 不再是 contentDOM，后续帧不会继承命令的豁免。
      this.editorKeydown = event
    },
  },
})

/**
 * 装饰构建（纯数据输入，可单测直驱）：逐块发射——未触及且非纯 style →
 * 精确区间 inline replace widget；触及（选区或命中显形）或纯 style →
 * 不发射（源码可见）。frontmatter 内不发射（头区不产正文装饰）。
 */
export function buildLiveHtmlDecorationRanges(
  selection: import('@codemirror/state').EditorSelection,
  spans: readonly LiveHtmlRenderSpan[],
  fm: { end: number } | null,
  docScope: string | null,
  hits: readonly HitRange[] = [],
  divs?: ReadonlyMap<number, HtmlDivWrapper>,
  composition?: InlineCompositionSelection | null,
  faded = false,
): Array<Range<Decoration>> {
  const out: Array<Range<Decoration>> = []
  const touched = (from: number, to: number): boolean =>
    inlineSourceTouchesRange(selection, from, to, composition) || hitIntersectsRange(hits, from, to)
  for (const span of spans) {
    if (fm && span.from < fm.end) {
      continue
    }
    if (isPureStyleHtmlBlock(span.source)) {
      continue // Q6A：纯 style 块源码常显，不占位
    }
    // 纯样式块留在原编辑器，不另建编辑实例。预览只挂到第一个替换区，
    // 其他替换区折去原生源码，留下每个 style 的原行和真实编辑坐标。
    const parts: HtmlBlockSpan[] = []
    let from = span.from
    for (const style of span.styleSources ?? []) {
      if (style.from - 1 > from) parts.push({ from, to: style.from - 1 })
      from = style.to
    }
    if (span.to > from) parts.push({ from, to: span.to })
    // 后续替换会吃掉紧挨 style 的换行；style 行尾光标仍属于该源文。
    if (!parts.some((part, i) => touched(part.from + (i > 0 ? 1 : 0), part.to))) {
      const deco = divs?.has(span.from) ? hideHtmlDivTag
        : liveHtmlWidgetDeco(span.source, span.from, span.to, docScope, span.paired, span.referenceSource, faded)
      for (const [i, part] of parts.entries()) {
        out.push((i === 0 ? deco : hideHtmlDivTag).range(part.from, part.to))
      }
    }
  }
  return out
}

// ---- widget 与装饰实例缓存 ----

/**
 * #570（T05）HTML widget 内容的资源装配 + 链接防跳转（块级与行内 widget
 * 共用执行体）：
 * - img/srcset/媒体属性按**所属视图**的资源身份装配（liveImagesOfView——
 *   根正文 = A 面板管理器、嵌入内部 Live = B 实例管理器；srcset/媒体属性
 *   经 hub 订阅，sourceDocUri 取视图的资源来源 facet）。
 * - `<a>` 点击一律 preventDefault：任何情形都不让 webview 原生导航接管（相对
 *   路径在本 origin 必坏 + https 会整页跳走，均为「意外跳转」）。受保护的块级
 *   渲染区（#742）另接激活通道——无拖动的左键单击与 Ctrl+单击走 Live 正文
 *   链接同一出口；行内片段点击显形，不接。
 * - #572（T07）iframe 包裹层与命中区接管：帧各包一层 .vsidian-live-html-frame
 *   （公开样式入口，两种形态都装配）；shield 盖帧（帧事件不冒泡到父文档——外层
 *   命中机制，见 LIVE_HTML_FRAME_CLASS_NAMES 头注释）只在不受点击保护时装配
 *   （行内片段「单击帧 = 显形」；块级渲染区受保护后不装——#742）。
 * - 受点击保护（protectedRegion）时链接与图片置为不可拖拽：原生拖拽会把地址当作
 *   文本落进正文（drop 不经键入守卫），且链接上的按下拖动形成的是拖链接而非文字
 *   选区——按下只走文字选区，单击激活由内容上的 click 监听判定。
 */
function prepareHtmlWidgetResources(
  content: HTMLElement,
  view: import('@codemirror/view').EditorView | undefined,
  protectedRegion: boolean,
): void {
  if (view !== undefined) {
    const sourceDocUri = liveHtmlResourceSourceOf(view.state)
    prepareHtmlResources(content, {
      images: liveImagesOfView(view) ?? null,
      sourceDocUri: sourceDocUri ?? undefined,
      live: true,
      // #573（T08）ID 文档作用域：docScope facet（主文 'doc' 零改写，
      // 嵌入内部 Live = B 的 docScope 键——B 产物 id 前缀化）
      docScope: liveHtmlDocScopeOf(view.state),
    })
  } else {
    // 裸构造（单测直驱无视图）：仅图片管理器绑定面缺席，属性资源照走 hub
    prepareHtmlResources(content, { images: null, live: true })
  }
  // #572（T07）iframe 包裹层：帧各包一层 .vsidian-live-html-frame（公开样式入口，
  // 两种形态都装配）；不受点击保护时包裹层内加透明命中层——mousedown 冒泡到 CM6
  // 拦截器 → 选中完整源码（与内容点击同一执行体）。受点击保护的块级渲染区不装
  // （#742——留着会挡住帧内交互）
  wrapLiveIframes(content, !protectedRegion)
  if (protectedRegion) {
    for (const element of content.querySelectorAll('a[href], img')) {
      element.setAttribute('draggable', 'false')
    }
  }
}

export interface HtmlWidgetContentOptions {
  /** #742 受点击保护（块级宿主与配对容器内的 Markdown 子块；行内 HTML 不受保护）：
   *  帧内直接交互（不装 #572 的 iframe 透明命中层）、链接与图片不可拖拽。缺省不受保护 */
  protected?: boolean
  /** #742 受保护渲染区内的链接激活通道（无拖动的左键单击与 Ctrl+单击） */
  activateLink?: (href: string) => void
}

/** 链接点击是否「干净」：按下点到抬起点位移不超过阈值（与正文链接共用同一判定
 *  linkClickIsClean）。没有记录到左键按下（如键盘触发的 click）不算——键盘激活
 *  链接不经过本通道 */
export function htmlLinkClickIsClean(
  press: { x: number; y: number } | null, click: { clientX: number; clientY: number },
): boolean {
  return press !== null && linkClickIsClean(press, click)
}

interface HtmlPointerPress {
  readonly x: number
  readonly y: number
  scrolled: boolean
  readonly scrollOrigins: Map<Element, { readonly top: number; readonly left: number }>
  guard: AbortController | null
}

function collectHtmlScrollOrigins(
  target: Element,
  content: HTMLElement,
  view: EditorView | undefined,
): Map<Element, { readonly top: number; readonly left: number }> {
  const origins = new Map<Element, { readonly top: number; readonly left: number }>()
  const add = (el: Element | null | undefined): void => {
    if (!el || origins.has(el)) return
    origins.set(el, { top: el.scrollTop, left: el.scrollLeft })
  }
  for (let cur: Element | null = target; cur !== null; cur = cur.parentElement) add(cur)
  for (let cur: Element | null = content; cur !== null; cur = cur.parentElement) add(cur)
  add(content.ownerDocument.scrollingElement)
  add(view?.scrollDOM)
  return origins
}

function scrollOriginMoved(
  el: Element,
  origin: { readonly top: number; readonly left: number },
): boolean {
  return Math.abs(el.scrollTop - origin.top) > 1 || Math.abs(el.scrollLeft - origin.left) > 1
}

function anyHtmlScrollOriginMoved(
  origins: Map<Element, { readonly top: number; readonly left: number }>,
): boolean {
  for (const [el, origin] of origins) {
    if (scrollOriginMoved(el, origin)) return true
  }
  return false
}

export function prepareHtmlWidgetContent(
  content: HTMLElement,
  view: EditorView | undefined,
  opts: HtmlWidgetContentOptions = {},
): void {
  prepareHtmlWidgetResources(content, view, opts.protected === true)
  // #742/#816 干净单击判定：记下左键按下点并在手势期间监听实际所属滚动口，
  // 一旦发生过滚动（含往返滚回原位）即粘住 scrolled，防止松手误激活链接。
  let press: HtmlPointerPress | null = null
  const stopGuard = (current: HtmlPointerPress | null): void => {
    if (!current?.guard) return
    current.guard.abort()
    current.guard = null
  }
  content.addEventListener('mousedown', (event) => {
    stopGuard(press)
    const target = event.target
    if (event.button !== 0 || event.altKey || !(target instanceof Element)) {
      press = null
      return
    }
    const embed = target.closest(`[${NATIVE_EMBED_SCOPE_ATTR}]`)
    if (embed && content.contains(embed)) {
      press = null
      return
    }
    const doc = content.ownerDocument
    const win = doc.defaultView
    const guard = new AbortController()
    const { signal } = guard
    const current: HtmlPointerPress = {
      x: event.clientX,
      y: event.clientY,
      scrolled: false,
      scrollOrigins: collectHtmlScrollOrigins(target, content, view),
      guard,
    }
    press = current
    const onScroll = (scrollEvent: Event): void => {
      if (press !== current || current.scrolled) return
      const scrollTarget = scrollEvent.target === doc
        ? (doc.scrollingElement ?? doc.documentElement)
        : scrollEvent.target instanceof Element ? scrollEvent.target : null
      if (!scrollTarget) return
      const origin = current.scrollOrigins.get(scrollTarget)
      if (!origin || !scrollOriginMoved(scrollTarget, origin)) return
      current.scrolled = true
      stopGuard(current)
    }
    doc.addEventListener('scroll', onScroll, { capture: true, passive: true, signal })
    // 兼容 view.scrollDOM 尚未挂入 document（或独立子树）的场景
    view?.scrollDOM.addEventListener('scroll', onScroll, { passive: true, signal })
    const endTracking = (): void => {
      stopGuard(current)
    }
    doc.addEventListener('mouseup', endTracking, { capture: true, signal })
    doc.addEventListener('pointercancel', endTracking, { capture: true, signal })
    win?.addEventListener('blur', () => {
      stopGuard(current)
      if (press === current) press = null
    }, { signal })
  })
  content.addEventListener('click', (event) => {
    const target = event.target
    if (!(target instanceof Element)) return
    const anchor = target.closest('a[href]')
    if (anchor === null) return
    const embed = target.closest(`[${NATIVE_EMBED_SCOPE_ATTR}]`)
    if (embed && content.contains(embed)) return
    event.preventDefault() // 不意外跳转（任何情形都不让 webview 原生导航接管）
    const current = press
    press = null
    stopGuard(current)
    const href = htmlLinkNavigationHref(anchor)
    const scrolled = current !== null && (current.scrolled || anyHtmlScrollOriginMoved(current.scrollOrigins))
    // Alt+单击是编辑器手势（添加光标），不作链接激活
    if (opts.activateLink && href !== null && !event.altKey && !scrolled && htmlLinkClickIsClean(current, event)) {
      opts.activateLink(href)
    }
  })
}

const nativeMarkdownDisposers = new WeakMap<HTMLElement, () => void>()

function attachLiveMarkdownPanes(
  content: HTMLElement, panes: NativeMarkdownPane[], source: string, from: number, view: EditorView,
): void {
  const refresh = (): void => {
    if (!nativeMarkdownDisposers.has(content)) return
    refreshNativeMarkdownPanes(panes, (pane) => {
      const reading = new VirtualReadingView(pane.host, {
        scrollEl: view.scrollDOM,
        onLayoutChanged: () => view.requestMeasure(),
        onBlockMounted: (el) => {
          offsetReadingAnchors(el, from)
          // 容器内的 Markdown 子块同样位于受保护的渲染区（#742）：帧内可交互，不装 shield
          prepareHtmlWidgetResources(el, view, true)
          markNativeMarkdownBlock(el)
          mountLiveHtmlEmbedBlock(el, view)
        },
        onBlockUnmounted: (el) => {
          unmountLiveHtmlEmbedBlock(el)
          disposeHtmlResourcesOf(el)
        },
      })
      reading.setDocument(source, { blocks: pane.blocks, parsedNow: false })
      return reading
    })
    view.requestMeasure()
  }
  const scroll = (): void => {
    for (const pane of panes) pane.view?.handleScroll()
  }
  content.addEventListener('toggle', refresh, true)
  view.scrollDOM.addEventListener('scroll', scroll, { passive: true })
  nativeMarkdownDisposers.set(content, () => {
    nativeMarkdownDisposers.delete(content)
    content.removeEventListener('toggle', refresh, true)
    view.scrollDOM.removeEventListener('scroll', scroll)
    for (const pane of panes) pane.view?.dispose()
  })
  // CM6 attaches the widget after toDOM returns; local scroll geometry is then available.
  queueMicrotask(refresh)
}

function offsetReadingAnchors(root: HTMLElement, from: number): void {
  for (const attr of ['data-vsidian-src-start', 'data-vsidian-src-end']) {
    for (const node of [root, ...root.querySelectorAll(`[${attr}]`)]) {
      const pos = node.getAttribute(attr)
      if (pos !== null) node.setAttribute(attr, String(Number(pos) + from))
    }
  }
}

/** 配对容器的窗格事实随内容根存活，热切换只需复用，不重新挂载窗格。 */
const fadedMarkdownPanes = new WeakMap<HTMLElement, {
  blocks: readonly { start: number; end: number }[]
  hosts: readonly Element[]
}>()

/**
 * Live HTML 块 widget：宿主 div（块级呈现 + hover 边框 + 右上角编辑按钮
 * ——复用图形块按钮族 DOM/CSS，仅 edit 钮）内挂净化后的原生语义 DOM。
 * #742 渲染区点击保护：渲染内容 ignoreEvent=true（不落父编辑器选区管线、
 * 承载原生交互），进入源码只经编辑按钮与键盘光标移入；宿主上的按下守卫
 * 与编辑器根的键入守卫补齐仅 ignoreEvent 不够的缺口。保护对每个 Live 实例
 * 各自成立——嵌入卡内部 Live 自己渲染的 HTML 块同样受保护。
 * 宿主携带源码区间 dataset（#743 淡显副本的按下拦截器据此定位片段；编辑按钮
 * 走闭包）与 docScope 标记（T04 隔离基座——挂在内容语义根上，系统 chrome 不挂）。
 * #743 源码淡显：开关开且片段隐身（渲染后没有任何可见输出——判定见
 * htmlFadedSource）时，在内容根之后、按钮组之前插入只读源码副本
 * （.vsidian-html-faded-source）；副本不归点击保护，点击与编辑按钮同源（选中完整
 * 源码并显形）。
 */
export class LiveHtmlWidget extends WidgetType {
  constructor(
    readonly source: string,
    readonly from: number,
    readonly to: number,
    readonly docScope: string | null,
    readonly paired = false,
    readonly referenceSource = '',
    /** #743 源码淡显开关（随装饰传入，热切换时只更新已挂载宿主的副本） */
    readonly faded = false,
  ) {
    super()
  }

  /** 本 widget 已渲染出的宿主（toDOM 登记）：ignoreEvent 判定「嵌在本宿主内的嵌入卡」
   *  的参照——目标沿祖先链最近的宿主，可能是嵌在卡里的别的块，而不是本 widget 的 */
  private readonly renderedHosts = new WeakSet<HTMLElement>()

  eq(other: LiveHtmlWidget): boolean {
    return this.sameRenderSource(other) && other.faded === this.faded
  }

  private sameRenderSource(other: LiveHtmlWidget): boolean {
    return other.source === this.source && other.from === this.from &&
      other.to === this.to && other.docScope === this.docScope && other.paired === this.paired &&
      other.referenceSource === this.referenceSource
  }

  updateDOM(host: HTMLElement, _view: EditorView, previous: this): boolean {
    if (!this.sameRenderSource(previous)) return false
    const content = host.firstElementChild
    if (!(content instanceof HTMLElement)) return false
    this.renderedHosts.add(host)
    this.syncFadedCopy(content)
    return true
  }

  private syncFadedCopy(content: HTMLElement): void {
    const panes = fadedMarkdownPanes.get(content)
    const visibleSource = this.faded && (panes
      ? pairedContainerIsInvisible(content, this.source, panes.blocks, panes.hosts)
      : htmlFragmentIsInvisible(content))
    syncFadedSource(content, visibleSource ? this.source : null)
  }

  get lineBreaks(): number {
    return 1
  }

  toDOM(view?: import('@codemirror/view').EditorView): HTMLElement {
    const host = document.createElement('div')
    host.className = LIVE_HTML_CLASS_NAMES.host
    this.renderedHosts.add(host)
    host.dataset['vsidianHtmlFrom'] = String(this.from)
    host.dataset['vsidianHtmlTo'] = String(this.to)
    const content = document.createElement('div')
    content.className = LIVE_HTML_CLASS_NAMES.content
    if (this.docScope !== null) {
      content.dataset['vsidianDocScope'] = this.docScope
    }
    if (this.paired) content.dataset['vsidianHtmlPaired'] = ''
    const pairedBlock = this.paired ? splitReadingFragment(this.source, this.referenceSource)[0] : undefined
    // 配对容器内的 Markdown 窗格（#743 隐身判定的排除面）
    const panes: NativeMarkdownPane[] = []
    if (pairedBlock?.kind === 'html' && pairedBlock.end === this.source.length) {
      if (view) {
        populateReadingBlockContent(content, pairedBlock, this.source, (host, blocks) => panes.push({ host, blocks }))
        if (panes.length > 0) attachLiveMarkdownPanes(content, panes, this.source, this.from, view)
      } else {
        populateReadingBlockContent(content, pairedBlock, this.source)
        offsetReadingAnchors(content, this.from)
      }
      fadedMarkdownPanes.set(content, {
        blocks: pairedBlock.htmlBody?.blocks ?? [],
        hosts: panes.map(pane => pane.host),
      })
    } else {
      content.innerHTML = htmlBlockRenderHtml(this.source)
    }
    prepareHtmlWidgetContent(content, view, {
      // #742：块级渲染区受点击保护——帧内可交互（不装 shield）、链接与图片不可拖拽；
      // 链接的干净单击经激活通道（Live 正文链接同一出口），区间坐标与本编辑按钮同源
      protected: true,
      activateLink: (href) => {
        const owner = view ?? liveViewAtDom(host)
        owner?.state.facet(liveHtmlLinkActivateFacet)(href, this.from, this.to)
      },
    })
    const chrome = buildGraphicChrome({
      // 编辑源码：与键位操作同一执行体——选中完整源码区间（块级内容点击不再
      // 是入口——#742 渲染区点击保护）
      onEdit: () => {
        const editorView = view ?? liveViewAtDom(host)
        if (editorView) {
          editorView.dispatch({ selection: { anchor: this.from, head: this.to } })
          editorView.focus()
        }
      },
    })
    // 子级顺序是样式契约（html-faded-source 条目）承诺的 DOM 关系：
    // 内容根 → 淡显副本（内容之后）→ 按钮组
    host.append(content, chrome)
    this.syncFadedCopy(content)
    // 悬停提示（tooltip 规格接管机制：data-tooltip 唯一承载）
    host.setAttribute('data-tooltip', t('html.blockTooltip'))
    // #742 宿主按下守卫（真实 Chromium 实证的三处缺口，仅 ignoreEvent 不够）：
    // ①带修饰键的按下会把编辑器选区扩到块边缘而触发显形——阻止默认行为；
    // ②未聚焦时普通按下只交还焦点、同步正文选区，不开始拖选；已聚焦时由
    // 浏览器处理。表单控件、summary、label 不拦；
    // ③链接上的按下会被浏览器把焦点移到链接上，编辑器就此失焦（之后渲染区里的
    // 拖选与键入都落空）——阻止默认行为（click 照常触发，激活不受影响），未聚焦
    // 时顺带交还焦点。
    // 右键在渲染区选区在场时保选区（与正文右键保选区同款，contextmenu 照常触发）。
    // 编辑按钮组与 #743 淡显副本有各自归宿（自有 mousedown 处理/编辑器管线）。
    host.addEventListener('mousedown', (event) => {
      const target = event.target
      // 本宿主内嵌的嵌入卡由卡片自持交互（与 ignoreEvent 同口径）：守卫不介入——否则
      // 外层未聚焦时卡片内的首次按下会把焦点交给外层编辑器，卡内编辑器再也拿不到焦点。
      // 宿主自身处在更外层卡片内的情况不算：卡内 Live 自己渲染的 HTML 块照常受保护
      if (!(target instanceof Element) || embedCardWithin(target, host) || isHtmlGuardExceptTarget(target)) {
        return
      }
      const owner = view ?? liveViewAtDom(host)
      if (!owner) return
      if (event.button === 2) {
        if (domSelectionInHtmlGuard(owner)) event.preventDefault()
        return
      }
      if (event.button !== 0) return
      if (event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) {
        event.preventDefault()
        return
      }
      if (isHtmlGuardLinkTarget(target)) {
        event.preventDefault()
        if (!owner.hasFocus) owner.focus()
        return
      }
      if (!owner.hasFocus && !isHtmlGuardControlTarget(target)) {
        event.preventDefault()
        owner.focus()
      }
    })
    return host
  }

  /**
   * #742 渲染区点击保护：渲染内容上的事件一概不进编辑器管线（widget 由 CM6
   * 自动置 contenteditable=false——原生拖选、双击选词、控件交互照常）。
   * 返回 false（交给编辑器管线）的只有两类目标：右上角编辑按钮组（编辑按钮的
   * mousedown 自有处理）与 #743 淡显副本（编辑器管线的 mousedown 拦截器——与
   * 编辑按钮同源：选中完整源码并显形）。
   * 嵌在**本宿主内**的嵌入卡整体返回 true：事件不进**外层**编辑器管线，由卡片自持
   * 交互（#567 起的口径，#742 不改）——进了外层管线，卡片内的按下会移动外层选区、
   * 拆掉容器。反过来，本宿主自身处在更外层的卡片里时（卡内 Live 渲染的 HTML 块）
   * 照常按上面的规则判定：保护对每个 Live 实例各自成立。
   * 目标不是 Element 的事件（selectionchange 的 target 是 document）在锚点落在
   * 本 widget 内时由编辑器询问——同样返回 true，内部选区不被映射成正文选区。
   */
  ignoreEvent(event?: Event): boolean {
    const target = event?.target
    if (!(target instanceof Element)) return true
    const host = this.ownHostOf(target)
    if (host !== null && embedCardWithin(target, host)) return true
    if (isHtmlGuardExceptTarget(target)) return false
    return inHtmlGuardProtected(target)
  }

  /** 目标沿祖先链属于本 widget 的宿主——跳过嵌在嵌入卡里的其他块的宿主（CM6 沿
   *  目标到 contentDOM 的路径逐个询问，问到本 widget 时目标可能在卡内更深的块里）。
   *  本 widget 尚未渲染或目标不在其中时，退回最近的块级宿主 */
  private ownHostOf(target: Element): Element | null {
    const hostClass = `.${LIVE_HTML_CLASS_NAMES.host}`
    for (let host = target.closest(hostClass); host !== null; host = host.parentElement?.closest(hostClass) ?? null) {
      if (this.renderedHosts.has(host as HTMLElement)) return host
    }
    return target.closest(hostClass)
  }

  /**
   * #571（T06）widget 退场（显形撤下/视口移除/视图销毁——CM6 移除 widget
   * DOM 时回调）：释放内容根的资源 binding（其 dispose 即媒体释放——
   * DOM 移除不自动暂停，防「显形后音频仍在播」）+ 订阅即时退订（不等
   * liveLinks 的 sweep 兜底周期）。
   */
  destroy(dom: HTMLElement): void {
    const content = dom.querySelector(`.${LIVE_HTML_CLASS_NAMES.content}`)
    if (content instanceof HTMLElement) {
      nativeMarkdownDisposers.get(content)?.()
      disposeHtmlResourcesOf(content)
    }
  }
}

const decoCache = new Map<string, ReturnType<typeof Decoration.replace>>()

/** widget 装饰实例缓存（同键复用，RangeSet.eq 前提；liveEmbed 同款 LRU） */
export function liveHtmlWidgetDeco(
  source: string,
  from: number,
  to: number,
  docScope: string | null,
  paired = false,
  referenceSource = '',
  faded = false,
): ReturnType<typeof Decoration.replace> {
  const key = `${docScope ?? ''}::${from}::${to}::${paired}::${referenceSource.length}:${referenceSource}${faded ? 1 : 0}${source}`
  const hit = decoCache.get(key)
  if (hit) {
    decoCache.delete(key)
    decoCache.set(key, hit)
    return hit
  }
  const deco = Decoration.replace({ widget: new LiveHtmlWidget(source, from, to, docScope, paired, referenceSource, faded) })
  decoCache.set(key, deco)
  while (decoCache.size > liveHtmlDecoCacheLimit) {
    const oldest = decoCache.keys().next().value
    if (oldest === undefined) {
      break
    }
    decoCache.delete(oldest)
  }
  return deco
}

/** HTML 块装饰（StateField，CM6 硬约束——跨行 replace 只能来自
 *  StateField）；块表/树/选区/命中集/淡显开关任一变化时重建 */
export const liveHtmlDecorations = StateField.define<DecorationSet>({
  create(state) {
    const deco = state.field(liveDecorationsField, false)
    if (!deco) {
      return RangeSet.empty
    }
    return RangeSet.of(
      buildLiveHtmlDecorationRanges(
        state.selection,
        state.field(liveHtmlPresentation).spans,
        deco.fm,
        state.facet(liveHtmlDocScopeFacet),
        hitRangesOf(state),
        state.field(liveHtmlPresentation).divs,
        state.field(inlineCompositionSelection, false),
        liveHtmlFadedSourceOf(state),
      ),
      true,
    )
  },
  update(value, tr) {
    const spansChanged =
      tr.startState.field(liveHtmlSpansField, false) !== tr.state.field(liveHtmlSpansField, false)
    const liveDecoChanged =
      tr.startState.field(liveDecorationsField, false) !== tr.state.field(liveDecorationsField, false)
    const hitsChanged =
      tr.startState.field(hitRevealField, false) !== tr.state.field(hitRevealField, false)
    const composition = tr.state.field(inlineCompositionSelection, false)
    const compositionChanged = tr.startState.field(inlineCompositionSelection, false) !== composition
    const faded = liveHtmlFadedSourceOf(tr.state)
    const fadedChanged = liveHtmlFadedSourceOf(tr.startState) !== faded
    if (!tr.docChanged && tr.selection === undefined && !spansChanged && !liveDecoChanged && !hitsChanged && !compositionChanged && !fadedChanged) {
      return value
    }
    const deco = tr.state.field(liveDecorationsField, false)
    if (!deco) {
      return RangeSet.empty
    }
    return RangeSet.of(
      buildLiveHtmlDecorationRanges(
        tr.state.selection,
        tr.state.field(liveHtmlPresentation).spans,
        deco.fm,
        tr.state.facet(liveHtmlDocScopeFacet),
        hitRangesOf(tr.state),
        tr.state.field(liveHtmlPresentation).divs,
        composition,
        faded,
      ),
      true,
    )
  },
  provide: (f) => EditorView.decorations.from(f),
})

/**
 * HTML widget 的按下拦截器工厂（#568/T03 起块级与行内共用同一执行体形状）：
 * 无修饰左键落在指定宿主类的 widget 内、且事件进了编辑器管线（ignoreEvent 为假）
 * 时 → 选中该片段完整源码并显形（返回 true 吞掉 CM6 默认光标落位）。行内片段的
 * 渲染内容点击即走这里；块级宿主自 #742 起渲染内容受点击保护、事件不进管线，能
 * 走到这里的只剩 #743 淡显副本（与编辑按钮同源）。修饰键（shift 扩选/ctrl/alt/
 * meta）与右键放行默认链——正反向跨片段选择不扩选、上下文菜单不受影响；按钮组
 * 自有 mousedown（preventDefault），先排除避免双发；嵌在本宿主内的嵌入卡归卡片。
 */
export function makeHtmlWidgetMousedown(
  hostClass: string,
): (event: MouseEvent, view: EditorView) => boolean {
  return (event, view) => {
    if (event.button !== 0 || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) {
      return false
    }
    const target = event.target
    if (!(target instanceof Element)) {
      return false
    }
    if (isGraphicChromeTarget(target)) {
      return false // 编辑按钮自有处理（onEdit 同一执行体）
    }
    const host = target.closest<HTMLElement>(`.${hostClass}`)
    if (host === null || liveViewAtDom(host) !== view) {
      return false
    }
    const embed = target.closest(`[${NATIVE_EMBED_SCOPE_ATTR}]`)
    if (embed && host.contains(embed)) return false // a nested card owns its events
    const from = Number(host.dataset['vsidianHtmlFrom'])
    const to = Number(host.dataset['vsidianHtmlTo'])
    if (!Number.isInteger(from) || !Number.isInteger(to) || to <= from || to > view.state.doc.length) {
      return false
    }
    view.dispatch({ selection: { anchor: from, head: to } })
    view.focus()
    return true
  }
}

/** 块级宿主的点击拦截器（行内版由 liveInlineHtml 以本工厂装配） */
const htmlWidgetMousedown = makeHtmlWidgetMousedown(LIVE_HTML_CLASS_NAMES.host)

/**
 * 「编辑当前 HTML 源码」执行体（键位操作、编辑按钮、行内片段内容点击与 #743 淡显
 * 副本点击各入口同源；块级渲染内容的点击自 #742 起受保护，不再进此执行体）：
 * 光标（主 range head）落在任一 html 块区间内（含边界）→ 选中该片段完整
 * 源码；无命中静默不动作（选区不变）。
 */
export function revealHtmlSourceAtCursor(view: EditorView): boolean {
  const spans = view.state.field(liveHtmlPresentation, false)?.spans
  if (!spans || spans.length === 0) {
    return false
  }
  const head = view.state.selection.main.head
  const hit = spans.find((s) => s.from <= head && head <= s.to)
  if (!hit) {
    return false
  }
  view.dispatch({ selection: { anchor: hit.from, head: hit.to } })
  return true
}

/** Live HTML 扩展装配：块表 + 装饰 + 点击拦截 + 键入守卫（纯装饰无键位语义，
 *  装配于 liveEmbed 之后同组；docScope 由视图装配层经 liveHtmlDocScope 注入）。
 *  #742 起块级渲染内容不进点击拦截器（ignoreEvent=true）——拦截器只对不归
 *  编辑器管线管的目标生效（行内片段经 liveInlineHtml 装配同一工厂） */
export const liveHtml: Extension = [
  liveHtmlSpansField,
  liveHtmlPresentation,
  liveHtmlDecorations,
  EditorView.domEventHandlers({ mousedown: htmlWidgetMousedown }),
  liveHtmlInputGuard,
]

/**
 * 文档样式装载 ViewPlugin（#569/T04）：docChanged 或语法树推进（增量解析
 * 换树引用——掩码判定可能更新）时按全文源文重收集并同步产物。装载在
 * ViewPlugin（不进 StateField——DOM 副作用不属编辑器状态）；destroy 随
 * 视图销毁释放（主文 dispose 链、嵌入内部 Live teardown 同一出口）。
 * Reading 主文档与 Live 共享同一 CM6 doc（双模式单一权威文本），本插件
 * 常驻即覆盖两模式。树缺席或与文本长度不符时收集器内部独立全文 parse
 * （坐标安全前提）。
 */
export function liveDocStyle(docScope: string, resourcePort?: DocStyleResourcePort | null): Extension {
  return ViewPlugin.fromClass(class {
    private readonly binding = new DocumentStyleBinding(docScope, resourcePort)

    constructor(view: EditorView) {
      this.syncNow(view)
    }

    update(update: ViewUpdate): void {
      const treeAdvanced =
        update.startState.field(liveDecorationsField, false) !== update.state.field(liveDecorationsField, false)
      if (!update.docChanged && !treeAdvanced) {
        return
      }
      this.syncNow(update.view)
    }

    private syncNow(view: EditorView): void {
      const deco = view.state.field(liveDecorationsField, false)
      this.binding.sync(view.state.doc.toString(), deco?.tree ?? null)
    }

    destroy(): void {
      this.binding.dispose()
    }
  })
}
