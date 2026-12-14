// Live 视图 Mermaid 装饰（工单 #60）：照 liveMath.ts 的双层模式——
// - mermaidFencesField（StateField）：全文档围栏表（含非 mermaid 围栏，
//   供嵌套伪围栏抑制与增量窗口定位复用），create 全量扫描、update 增量
//   重建（种子 = 变更区间 ∪ 相交旧围栏；窗口起点回溯到变更前最后一个已
//   闭合围栏之后——已知顶层起点，扫描天然精确；无锚点围栏时自种子首行
//   回溯 MERMAID_FENCE_LOOKBACK_LINES 行起步，并以文末开放围栏开启行
//   （trailingOpenStart）为窗口下界——否则窗口可落在长开放围栏中部，
//   内容行的 ``` 被当开启符产出幻影 span；纯选区移动不触发重扫）
// - mermaidDecorations（StateField）：跨行块 replace 装饰（CM6 硬约束：
//   跨行 replace 必须来自 StateField 而非插件装饰集，#59 已踩过）；逐围栏
//   按 selectionTouchesRange 切换——光标/选区触及围栏区间时不发射（源码
//   显形可编辑，既有 code-line 装饰继续生效），离开恢复渲染 widget
//
// 渲染与降级（mermaidRender.ts）：
// - widget toDOM 产出稳定类名容器并携带源码 data 属性，异步渲染（缓存
//   优先）；语法失败进 error 态（错误信息 + 源码可读，光标进入仍可编辑）
// - 普通装饰按源码 LRU 缓存，带来源的组件按围栏区间跟随编辑，不能跨挂点复用
//
// 抑制边界：frontmatter 内围栏不渲染（源码降级）；伪围栏（外层长围栏内、
// 缩进 ≥4 视觉列）由围栏状态机天然不产出。已知差异（shared/mermaid.ts
// 头注释）：引用行（> ```mermaid）live 不识别、阅读渲染——降级方向安全。
import { RangeSet, StateEffect, StateField, type Extension, type Range, type Text, type Transaction } from '@codemirror/state'
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from '@codemirror/view'
import { liveDecorationsField, selectionTouchesRange } from './liveDecorations'
import { hitIntersectsRange, hitRangesOf, hitRevealField, type HitRange } from './hitReveal'
import { codeCardFoldField } from './codeCardState'
import { headingFoldDecorations } from './headingFold'
import {
  effectiveGraphicRendererFor, effectiveGraphicSvgExport, renderGraphicIntoContainer,
  releaseGraphicBlocks, retainGraphicSource,
} from './graphicRenderers'
import { liveRendererFrame } from './rendererSources'
import { buildGraphicChrome, GRAPHIC_CHROME_CLASS_NAMES } from './graphicBlockChrome'
import { openGraphicPopup } from './diagramPopup'
import {
  MERMAID_CLASS_NAMES,
  MERMAID_CODE_ATTR,
  MERMAID_STATE_ATTR,
  extractFenceSpansFromTree,
  fenceCopyCode,
  scanFencesDetailed,
  type FenceSpan,
} from '../shared/mermaid'
import type { Tree } from '@lezer/common'

/** 无锚点围栏时的增量回溯窗口（行）：覆盖绝大多数围栏的开启行；更长围栏
 *  的远端击键按已知限制降级（文档装载/resync 的全量扫描恢复） */
export const MERMAID_FENCE_LOOKBACK_LINES = 2048

/** 未闭合围栏向下延伸的熔断上限（行）：超过后停止延伸（照 #59 公式块表
 *  MATH_BLOCK_EXTEND_LIMIT 形态），超长围栏的增量重建漏配对 → live 显
 *  源码，文档装载/resync 的全量扫描恢复——降级方向安全 */
export const MERMAID_FENCE_EXTEND_LIMIT = 8192

/** 延伸批大小（行）：每批只对新增行段续扫（开放状态延续），不重扫窗口 */
const MERMAID_FENCE_EXTEND_BATCH = 256

/** 最近一次围栏表重建执行的延伸批次数（测试观测面：钉住熔断真实发生且
 *  批次有界——表空结果无法区分「熔断停止」与「从未延伸」） */
export const mermaidFenceExtendStats = { batches: 0 }

/** 装饰实例缓存上限（键是图源码；与渲染缓存同量级） */
export const MERMAID_DECO_CACHE_LIMIT = 64

// ---- widget 与装饰实例缓存 ----

/** #358 T09 生效渲染提供者变化（围栏语言集或语言生效者变更）：围栏表
 *  全量重扫 + 装饰重建 + 装饰实例缓存清空（换 widget DOM → 旧容器脱离
 *  文档，旧提供者迟到结果不回潮）。由 syncController 在生效表热切换时
 *  向主视图与嵌入内部 Live 派发。 */
export const rendererLanguagesChanged = StateEffect.define<null>()

/**
 * live Mermaid widget（#111 起为图形化代码块通用形态）：光标在围栏外时
 * 把整个围栏替换为「frame（定位宿主）+ 内层渲染容器 + 右上角按钮组」。
 * lineBreaks 声明 1 个视觉行（块级折叠的行高估算依据，照表格/公式块先例）。
 * 禁点击进编辑（规格契约 2）：widget 吞掉指向图形的鼠标事件，编辑入口
 * 收敛到 edit 按钮（派发选区进围栏，触发既有源码显形管线）；键盘移入
 * 围栏不受影响（装饰按选区重建，与鼠标事件无关）。
 * #358 T09：渲染分派走生效提供者（附加组件优先、内置兜底），弹窗随
 * 来源视图模式取同一生效者。
 */
export class LiveMermaidWidget extends WidgetType {
  readonly popupEnabled: boolean

  constructor(
    readonly code: string,
    readonly language: string = 'mermaid',
    readonly usesSource = false,
  ) {
    super()
    this.popupEnabled = effectiveGraphicSvgExport(language, 'live')
  }

  eq(other: LiveMermaidWidget): boolean {
    // 带来源的装饰仅在原围栏上复用，不能把同码邻图的容器和权限一起移过来。
    if (this.usesSource || other.usesSource) return this === other
    // 提供者热切换会替换内层渲染容器，但外层按钮由 widget 持有。
    return other.code === this.code && other.language === this.language && other.popupEnabled === this.popupEnabled
  }

  get lineBreaks(): number {
    return 1
  }

  toDOM(editor?: EditorView): HTMLElement {
    const cache = this.usesSource && editor ? editor.plugin(liveGraphicCache) : null
    const saved = cache?.take(this)
    if (saved) return saved
    const inner = document.createElement('div')
    inner.className = MERMAID_CLASS_NAMES.diagram
    // 只读图形承接鼠标焦点，原生文字选区不进入 CM6 正文选区管线。
    inner.tabIndex = -1
    inner.setAttribute(MERMAID_CODE_ATTR, this.code)
    inner.setAttribute(MERMAID_STATE_ATTR, 'pending')
    const frame = document.createElement('div')
    frame.className = GRAPHIC_CHROME_CLASS_NAMES.frame
    if (cache) frameOwners.set(frame, cache)
    const source = editor && liveRendererFrame(editor, () => frame.isConnected ? editor.posAtDOM(frame) : -1,
      cache ? () => cache.position(this, frame) : undefined)
    frame.appendChild(inner)
    frame.appendChild(
      buildGraphicChrome({
        // 编辑源码：findFromDOM 只认携带 cmTile 的节点（本版本 CM6 的
        // Tile.get 语义），从 frame 根查找；posAtDOM 即挂点位置 = 围栏
        // 起始 offset。派发非空选区覆盖整个围栏区间（与块级 HTML 的
        // onEdit 同一执行体形状——一步可复制/替换）：区间不进 widget
        // 构造（装饰 LRU 缓存键不含坐标），点击时反查围栏表；查不到
        // 回退挂点单点（DOM 未变时挂点即围栏起点、仍走显形管线；极端
        // 脱挂时序下落点可在任何围栏外——无害单点，不显形也不误写）
        onEdit: () => {
          const view = EditorView.findFromDOM(frame)
          if (!view) {
            return
          }
          const pos = view.posAtDOM(frame)
          const table = view.state.field(mermaidFencesField, false)
          const fence = table?.spans.find(
            (f) => fenceCopyCode(f) === this.code && f.from <= pos && pos <= f.to,
          )
          if (fence) {
            view.dispatch({ selection: { anchor: fence.from, head: fence.to } })
          } else {
            view.dispatch({ selection: { anchor: pos } })
          }
          view.focus()
        },
        onPopup: () => {
          // P2-10：弹窗按本 widget 所属编辑器的全文刷新（嵌入内部 Live 的
          // 图形块归 B，不读主正文）；视图已脱挂（极端时序）时回落全局源
          const view = EditorView.findFromDOM(frame)
          openGraphicPopup(this.language, this.code, {
            mode: 'live',
            source,
            ...(view ? { docSource: () => view.state.doc.toString() } : {}),
          })
        },
        // #358 T09：生效提供者无 svg 取图能力时不装弹窗按钮
        popupEnabled: this.popupEnabled,
      }),
    )
    renderGraphicIntoContainer(inner, this.code, this.language, 'live', source)
    return frame
  }

  destroy(frame: HTMLElement): void {
    if (frameOwners.get(frame)?.keep(this, frame)) return
    releaseGraphicBlocks(frame)
  }

  ignoreEvent(): boolean {
    return true // #111：吞掉点击——图形本体不再触发光标落位/源码显形
  }
}

// CM6 会回收远离视口的 DOM，即使原装饰仍在。只暂存最近几张有来源的图，
// 不把容器挂在隐藏文档里，也不把视图实例或来源放进全局的同码装饰缓存。
const frameOwners = new WeakMap<HTMLElement, LiveGraphicCache>()
const OFFSCREEN_GRAPHIC_LIMIT = 8

class LiveGraphicCache {
  private readonly saved = new Map<LiveMermaidWidget, HTMLElement>()
  private index?: Map<LiveMermaidWidget, number>
  private disposed = false

  constructor(private readonly view: EditorView) {}

  position(widget: LiveMermaidWidget, frame: HTMLElement): number | undefined {
    return this.saved.get(widget) === frame ? this.positions().get(widget) : undefined
  }

  take(widget: LiveMermaidWidget): HTMLElement | undefined {
    const frame = this.saved.get(widget)
    if (!frame) return
    const current = retainGraphicSource(frame.firstElementChild)
    this.saved.delete(widget)
    if (current) return frame
    releaseGraphicBlocks(frame)
  }

  keep(widget: LiveMermaidWidget, frame: HTMLElement): boolean {
    if (this.disposed || this.saved.has(widget)) return false
    // destroy 时 CM 已解除旧挂点，不能再用 posAtDOM 猜测位置。只有新装饰集
    // 仍包含原实例才是视口回收，编辑、查找显形、折叠等都走正常释放。
    if (!this.positions().has(widget)) return false
    this.saved.set(widget, frame)
    if (!retainGraphicSource(frame.firstElementChild, () => this.saved.delete(widget))) {
      this.saved.delete(widget)
      return false
    }
    if (this.saved.size > OFFSCREEN_GRAPHIC_LIMIT) this.drop(this.saved.keys().next().value!)
    return true
  }

  // 同一帧可能回收多个挂点。按需建立一次索引，不对每张图分别扫描全文。
  private positions(): Map<LiveMermaidWidget, number> {
    if (!this.index) {
      this.index = new Map()
      const ranges = this.view.state.field(mermaidDecorations)
      // 标题折叠用独立的 replace 覆盖整节，原图形装饰本身不会消失。
      const folds = this.view.state.field(headingFoldDecorations, false)?.iter()
      for (const cursor = ranges.iter(); cursor.value; cursor.next()) {
        const widget = cursor.value.spec.widget as LiveMermaidWidget
        if (!widget.usesSource) continue
        while (folds?.value && folds.to <= cursor.from) folds.next()
        if (!folds?.value || folds.from >= cursor.to) this.index.set(widget, cursor.from)
      }
    }
    return this.index
  }

  update({ state, startState }: ViewUpdate): void {
    const changed = state.field(mermaidDecorations) !== startState.field(mermaidDecorations) ||
      state.field(headingFoldDecorations, false) !== startState.field(headingFoldDecorations, false)
    if (changed) this.index = undefined
    if (!this.saved.size) return
    const themeChanged = state.facet(EditorView.darkTheme) !== startState.facet(EditorView.darkTheme)
    if (!themeChanged && !changed) return
    for (const widget of this.saved.keys()) {
      if (themeChanged || !this.positions().has(widget)) this.drop(widget)
    }
  }

  private drop(widget: LiveMermaidWidget): void {
    const frame = this.saved.get(widget)!
    this.saved.delete(widget)
    releaseGraphicBlocks(frame)
  }

  destroy(): void {
    this.disposed = true
    for (const widget of this.saved.keys()) this.drop(widget)
  }
}

const liveGraphicCache = ViewPlugin.fromClass(LiveGraphicCache)

const decoCache = new Map<string, ReturnType<typeof Decoration.replace>>()

/** replace widget 装饰实例缓存（同源码+语言复用，RangeSet.eq 成立） */
export function mermaidWidgetDeco(
  code: string,
  language: string = 'mermaid',
): ReturnType<typeof Decoration.replace> {
  const key = `${language}\u0000${code}`
  const hit = decoCache.get(key)
  if (hit) {
    // LRU：命中重排到 Map 尾部（FIFO 会把热条目淘汰，与渲染缓存口径一致）
    decoCache.delete(key)
    decoCache.set(key, hit)
    return hit
  }
  const deco = Decoration.replace({ widget: new LiveMermaidWidget(code, language) })
  decoCache.set(key, deco)
  while (decoCache.size > MERMAID_DECO_CACHE_LIMIT) {
    const oldest = decoCache.keys().next().value
    if (oldest === undefined) {
      break
    }
    decoCache.delete(oldest)
  }
  return deco
}

/** #358 T09 生效提供者热切换：清空装饰实例缓存（widget 重建换新 DOM——
 *  旧容器的旧提供者内容随 widget 销毁退场，迟到结果写脱离节点） */
export function clearMermaidWidgetDecoCache(): void {
  decoCache.clear()
}

// ---- 围栏表（StateField 增量维护） ----

function docLines(doc: Text): string[] {
  const out: string[] = []
  for (let i = 1; i <= doc.lines; i++) {
    out.push(doc.line(i).text)
  }
  return out
}

/**
 * 全文档围栏表（StateField 值形态）：已闭合围栏列表 + 文末开放围栏的
 * 开启行行首 offset（trailingOpenStart，或 null）。后者是无锚点回溯窗口
 * 的正确性锚——窗口起点可落在长开放围栏中部，若不知晓窗口外的开放
 * 状态，内容行里的 ``` 会被当开启符，产出全量扫描不存在的幻影 span
 * （若 info 为 mermaid 即误渲染为图且随编辑自我稳定）。
 */
export interface MermaidFenceTable {
  spans: readonly FenceSpan[]
  /** 上次扫描记录的未闭合围栏开启行行首 offset（文末开放时非 null；
 *  仅覆盖到文末的扫描（create / 延伸到文末）拥有终态话语权，未覆盖
 *  文末的窗口重建保留映射后的旧值——失效值最坏导致多扫，不产幻影） */
  trailingOpenStart: number | null
}

/**
 * 增量重建围栏表：种子 = 变更区间（新坐标）∪ 映射后与之相交的旧围栏；
 * 扫描起点 = 变更前最后一个已闭合围栏的行尾之后（该处已知为顶层状态，
 * 前向扫描精确）；无锚点时自种子区间首行回溯 MERMAID_FENCE_LOOKBACK_LINES
 * 行起步，且若已知文末开放围栏（trailingOpenStart）在窗口之前，窗口
 * 起点下移到其开启行——从开启行重扫等价于以「已处于开放围栏」状态起步，
 * 幻影围栏不产生且闭合时 code 完整。窗口尾部仍处开放围栏时按批增量续扫
 * （只扫新行段、开放状态延续）到闭合、文末或熔断上限。窗口外的旧围栏
 * 坐标已映射，原样保留。
 */
interface MappedFence {
  from: number
  to: number
  span: FenceSpan
}

function mapFenceSpans(spans: readonly FenceSpan[], changes: Transaction['changes']): MappedFence[] {
  return spans.map((span) => ({
    from: changes.mapPos(span.from, 1),
    to: changes.mapPos(span.to, -1),
    span,
  }))
}

function preserveMappedFence(m: MappedFence, changes: Transaction['changes']): FenceSpan {
  const preserved: FenceSpan = {
    from: m.from,
    to: m.to,
    char: m.span.char,
    run: m.span.run,
    rendered: m.span.rendered,
    info: m.span.info,
    code: m.span.code,
    // 窗口外保留围栏：lineMap 锚点随编辑映射到新坐标（from/to 同源
    // mapPos，assoc 与 from 一致——锚点处无编辑时为恒等映射）
    lineMap: m.span.lineMap.map((e) => ({ ...e, lineStart: changes.mapPos(e.lineStart, 1) })),
  }
  if (m.span.listIndentCols !== undefined) preserved.listIndentCols = m.span.listIndentCols
  if (m.span.bodyIndentCols !== undefined) preserved.bodyIndentCols = m.span.bodyIndentCols
  if (m.span.openMarkOffset !== undefined) preserved.openMarkOffset = m.span.openMarkOffset
  if (m.span.quoteDepth !== undefined) preserved.quoteDepth = m.span.quoteDepth
  if (m.span.copyCode !== undefined) preserved.copyCode = m.span.copyCode
  return preserved
}

function rebuildFences(prev: MermaidFenceTable, tr: Transaction): MermaidFenceTable {
  const changes = tr.changes
  const doc = tr.state.doc
  let seedFrom = doc.length + 1
  let seedTo = -1
  changes.iterChangedRanges((_fromA, _toA, fromB, toB) => {
    seedFrom = Math.min(seedFrom, fromB)
    seedTo = Math.max(seedTo, toB)
  })
  if (seedTo < 0) {
    return prev
  }
  const mapped = mapFenceSpans(prev.spans, changes)
  for (const m of mapped) {
    if (m.to >= seedFrom && m.from <= seedTo) {
      seedFrom = Math.min(seedFrom, m.from)
      seedTo = Math.max(seedTo, m.to)
    }
  }
  // 扫描起点：种子前最后一个已闭合围栏之后（顶层锚点）；无锚点自种子
  // 首行回溯起步，并以已知文末开放围栏的开启行为窗口下界
  let anchorEnd = -1
  for (const m of mapped) {
    if (m.to < seedFrom) {
      anchorEnd = Math.max(anchorEnd, m.to)
    }
  }
  const prevOpenMapped = prev.trailingOpenStart !== null
    ? changes.mapPos(prev.trailingOpenStart, 1)
    : null
  let firstLine: number
  if (anchorEnd >= 0) {
    firstLine = doc.lineAt(Math.min(Math.max(anchorEnd + 1, 0), doc.length)).number
  } else {
    firstLine = Math.max(
      1,
      doc.lineAt(Math.min(Math.max(seedFrom, 0), doc.length)).number - MERMAID_FENCE_LOOKBACK_LINES,
    )
    if (prevOpenMapped !== null && prevOpenMapped < doc.line(firstLine).from) {
      firstLine = doc.lineAt(Math.min(Math.max(prevOpenMapped, 0), doc.length)).number
    }
  }
  let lastLine = doc.lineAt(Math.min(Math.max(seedTo, 0), doc.length)).number
  const collectLines = (fromLine: number, toLine: number): string[] => {
    const out: string[] = []
    for (let i = fromLine; i <= toLine; i++) {
      out.push(doc.line(i).text)
    }
    return out
  }
  let lines = collectLines(firstLine, lastLine)
  let scan = scanFencesDetailed(lines, doc.line(firstLine).from)
  // 尾部开放围栏：按批增量续扫（只扫新行段，开放状态延续——从零重扫
  // 会让未闭合长尾呈平方级成本）到闭合、文末或熔断上限
  let extended = 0
  mermaidFenceExtendStats.batches = 0
  while (scan.open !== null && lastLine < doc.lines && extended < MERMAID_FENCE_EXTEND_LIMIT) {
    const nextLast = Math.min(lastLine + MERMAID_FENCE_EXTEND_BATCH, doc.lines)
    const batch = collectLines(lastLine + 1, nextLast)
    const batchStart = doc.line(lastLine + 1).from
    lastLine = nextLast
    extended += MERMAID_FENCE_EXTEND_BATCH
    mermaidFenceExtendStats.batches += 1
    const more = scanFencesDetailed(batch, batchStart, scan.open)
    scan = { spans: scan.spans.concat(more.spans), open: more.open }
  }
  // 文末开放状态：覆盖到文末（或熔断时保守取当前开放起点——宁多扫不漏记）
  let trailingOpenStart: number | null = prevOpenMapped
  if (scan.open !== null) {
    trailingOpenStart = scan.open.from
  } else if (lastLine >= doc.lines) {
    trailingOpenStart = null
  }
  const windowStart = doc.line(firstLine).from
  const windowEnd = doc.line(lastLine).to
  const out: FenceSpan[] = []
  for (const m of mapped) {
    // 正常围栏 from < to 恒成立；倒挂/零宽必为映射坍缩产物（如 init 全文
    // 替换为异长文本时 mapPos(from,+1)/mapPos(to,-1) 坍缩到替换区间两
    // 端），保留进表会让消费侧对空行发射零宽 Decoration.replace 抛
    // RangeError——直接丢弃（#184 浏览器场景暴露）
    if (m.from >= m.to) {
      continue
    }
    if (m.to <= windowStart || m.from > windowEnd) {
      out.push(preserveMappedFence(m, changes))
    }
  }
  out.push(...scan.spans)
  out.sort((a, b) => a.from - b.from)
  return { spans: out, trailingOpenStart }
}

/** 基于 Lezer 增量树按受影响顶层容器窗口重建围栏表（窗口外旧围栏直接映射复用）。 */
function rebuildFencesFromTree(
  prev: MermaidFenceTable,
  tr: Transaction,
  tree: Tree,
  oldTree: Tree | undefined,
): MermaidFenceTable {
  const changes = tr.changes
  const doc = tr.state.doc
  let windowFrom = doc.length + 1
  let windowTo = -1
  let oldSeedFrom = tr.startState.doc.length + 1
  let oldSeedTo = -1
  changes.iterChangedRanges((fromA, toA, fromB, toB) => {
    oldSeedFrom = Math.min(oldSeedFrom, fromA)
    oldSeedTo = Math.max(oldSeedTo, toA)
    windowFrom = Math.min(windowFrom, fromB)
    windowTo = Math.max(windowTo, toB)
  })
  if (windowTo < 0) return prev

  // 旧顶层容器被拆散时（如删掉列表标记使后续围栏退化为缩进代码块，或删去未闭合围栏符），
  // 须将旧容器映射后的整段区间并入初始重扫窗口以清掉过期围栏。
  if (oldTree && oldSeedTo >= 0) {
    const oldProbe = Math.max(0, oldSeedFrom - 1)
    for (let child = oldTree.topNode.childAfter(oldProbe); child && child.from <= oldSeedTo + 1; child = child.nextSibling) {
      windowFrom = Math.min(windowFrom, changes.mapPos(child.from, 1))
      windowTo = Math.max(windowTo, changes.mapPos(child.to, -1))
    }
  }

  const mapped = mapFenceSpans(prev.spans, changes)

  // 不动点扩展：交替吸收与窗口相交的旧围栏和新顶层节点，直到边界收敛，
  // 确保围栏开闭奇偶级联翻转时不会残留窗口外幽灵旧围栏或漏掉新围栏。
  let expanded = true
  while (expanded) {
    expanded = false
    for (const m of mapped) {
      if (m.to >= windowFrom && m.from <= windowTo) {
        if (m.from < windowFrom) { windowFrom = m.from; expanded = true }
        if (m.to > windowTo) { windowTo = m.to; expanded = true }
      }
    }
    const probeFrom = Math.max(0, windowFrom - 1)
    for (let child = tree.topNode.childAfter(probeFrom); child && child.from <= windowTo + 1; child = child.nextSibling) {
      if (child.from < windowFrom) { windowFrom = child.from; expanded = true }
      if (child.to > windowTo) { windowTo = child.to; expanded = true }
    }
  }
  windowFrom = doc.lineAt(Math.min(Math.max(windowFrom, 0), doc.length)).from
  windowTo = doc.lineAt(Math.min(Math.max(windowTo, 0), doc.length)).to

  const out: FenceSpan[] = []
  for (const m of mapped) {
    if (m.from >= m.to) continue
    if (m.to < windowFrom || m.from > windowTo) {
      out.push(preserveMappedFence(m, changes))
    }
  }
  out.push(...extractFenceSpansFromTree(doc, tree, windowFrom, windowTo))
  out.sort((a, b) => a.from - b.from)
  return { spans: out, trailingOpenStart: null }
}

/** 全文档围栏表（#60）：liveDecorationsField 在场时消费增量 Lezer 树以覆盖
 *  深层列表围栏与容器缩进；独立挂载时回退行扫描器。纯选区/视口变化零成本；
 *  #358 T09 生效提供者变化（渲染型围栏语言集变更）时全量重扫 */
export const mermaidFencesField = StateField.define<MermaidFenceTable>({
  create(state) {
    const deco = state.field(liveDecorationsField, false)
    if (deco) {
      return { spans: extractFenceSpansFromTree(state.doc, deco.tree), trailingOpenStart: null }
    }
    const scan = scanFencesDetailed(docLines(state.doc), 0)
    return { spans: scan.spans, trailingOpenStart: scan.open?.from ?? null }
  },
  update(value, tr) {
    const deco = tr.state.field(liveDecorationsField, false)
    if (tr.effects.some((effect) => effect.is(rendererLanguagesChanged))) {
      if (deco) {
        return { spans: extractFenceSpansFromTree(tr.state.doc, deco.tree), trailingOpenStart: null }
      }
      const scan = scanFencesDetailed(docLines(tr.state.doc), 0)
      return { spans: scan.spans, trailingOpenStart: scan.open?.from ?? null }
    }
    if (!tr.docChanged) {
      return value
    }
    if (deco) {
      const oldDeco = tr.startState.field(liveDecorationsField, false)
      return rebuildFencesFromTree(value, tr, deco.tree, oldDeco?.tree)
    }
    return rebuildFences(value, tr)
  },
})

// ---- 装饰构建 ----

/** 对齐宿主 trackLfRange：只平移完整保留的围栏，起止边界外的插入不影响它。
 *  单看映射后的两端和规范化源码，会把只改了围栏标记的区间当成原挂点。 */
function unchangedSourceDecorations(value: DecorationSet, tr: Transaction): DecorationSet {
  if (!tr.docChanged || !value.size) return value
  const kept: Range<Decoration>[] = []
  const old = value.iter()
  tr.changes.iterGaps((from, mapped, length) => {
    const end = from + length
    while (old.value && old.from < end) {
      if (old.value.spec.widget.usesSource && old.to <= end && tr.startState.doc.lineAt(old.from).from >= from) {
        const shift = mapped - from
        kept.push(old.value.range(old.from + shift, old.to + shift))
      }
      old.next()
    }
  })
  return RangeSet.of(kept)
}

/**
 * mermaid 围栏装饰构建（#60 契约入口；纯数据输入，可单测直驱）：
 * 光标/选区触及围栏区间 → 不发射（源码显形，代码块卡片接管编辑态外壳）；
 * 范围外 → replace widget。#251 命中显形：替换区间与活跃命中相交时
 * 同款不发射（回源码行——widget 上的命中 mark 画不出来）。折叠收起的
 * 围栏不发射（卡片收起形态接管，避免 replace 重叠；card 关闭时折叠集
 * 已清空，不会走到让位分支）。frontmatter 内围栏抑制（源码降级边界）。
 */
export function buildMermaidDecorationRanges(
  selection: import('@codemirror/state').EditorSelection,
  fm: { end: number } | null,
  fences: readonly FenceSpan[],
  folded: ReadonlySet<number> = new Set<number>(),
  hits: readonly HitRange[] = [],
  previous?: DecorationSet,
): Array<Range<Decoration>> {
  const out: Array<Range<Decoration>> = []
  const old = previous?.iter()
  for (const fence of fences) {
    // #111 注册表（#358 T09 起为生效提供者判定）：仅发射当前生效管线
    // 可用的渲染型围栏（内置标签在但无任何可用管线的语言稳定降级为
    // 源码+卡片）
    if (!fence.rendered) continue
    const language = fence.info.trim()
    const renderer = effectiveGraphicRendererFor(language, 'live')
    if (!renderer) {
      continue
    }
    if (fm && fence.from < fm.end) {
      continue
    }
    if (selectionTouchesRange(selection, fence.from, fence.to)) {
      continue
    }
    if (hitIntersectsRange(hits, fence.from, fence.to)) {
      continue
    }
    if (folded.has(fence.from)) {
      continue
    }
    const replaceFrom = fence.from + (fence.openMarkOffset ?? 0)
    const code = fenceCopyCode(fence)
    if (renderer.usesSource) {
      // 光标移动或正文编辑后只沿用映射到原区间、语言与源码都未变的实例。
      while (old?.value && old.from < replaceFrom) old.next()
      const widget = old?.value?.spec.widget as LiveMermaidWidget | undefined
      const same = old?.from === replaceFrom && old.to === fence.to && widget?.usesSource &&
        widget.language === language && widget.code === code && widget.popupEnabled === effectiveGraphicSvgExport(language, 'live')
      const deco = same ? old.value! : Decoration.replace({ widget: new LiveMermaidWidget(code, language, true) })
      out.push(deco.range(replaceFrom, fence.to))
    } else {
      out.push(mermaidWidgetDeco(code, language).range(replaceFrom, fence.to))
    }
  }
  return out
}

/** 跨行块装饰（StateField，#60）：CM6 约束——跨行 replace 只能由 field
 *  提供；widget DOM 由 CM6 按视口惰性创建（屏外不物化）。
 *  折叠态联动（渲染型围栏接入卡片）：codeCardFoldField 变化时重建，
 *  折叠收起的围栏让位给卡片收起形态。#358 T09：生效提供者变化
 *  （rendererLanguagesChanged）或围栏表引用变化时重建——发射 gate 依
 *  赖生效管线，提供者接管/交还即热切换。 */
export const mermaidDecorations = StateField.define<DecorationSet>({
  create(state) {
    const field = state.field(liveDecorationsField, false)
    if (!field) {
      return RangeSet.empty
    }
    return RangeSet.of(
      buildMermaidDecorationRanges(
        state.selection,
        field.fm,
        state.field(mermaidFencesField).spans,
        state.field(codeCardFoldField, false) ?? new Set<number>(),
        hitRangesOf(state),
      ),
      true,
    )
  },
  update(value, tr) {
    // Transaction 没有 selectionSet（那是 ViewUpdate 的属性）：以显式
    // selection 判定选区变化（liveDecorationsField/liveMath 同款口径）；
    // #251 命中集变化（hitRevealField 值引用）同列重建触发
    const foldChanged = tr.startState.field(codeCardFoldField, false) !== tr.state.field(codeCardFoldField, false)
    const renderersChanged = tr.effects.some((effect) => effect.is(rendererLanguagesChanged))
    if (renderersChanged) {
      // 热切换换 widget DOM 的前提：装饰实例缓存清空（否则重建仍引用旧
      // widget 实例，CM6 保留旧 DOM，旧提供者内容滞留）
      clearMermaidWidgetDecoCache()
    }
    const fencesChanged = tr.startState.field(mermaidFencesField, false) !== tr.state.field(mermaidFencesField, false)
    if (!tr.docChanged && tr.selection === undefined && !foldChanged && !renderersChanged && !fencesChanged &&
        tr.startState.field(hitRevealField, false) === tr.state.field(hitRevealField, false)) {
      return value
    }
    const field = tr.state.field(liveDecorationsField, false)
    if (!field) {
      return RangeSet.empty
    }
    return RangeSet.of(
      buildMermaidDecorationRanges(
        tr.state.selection,
        field.fm,
        tr.state.field(mermaidFencesField).spans,
        tr.state.field(codeCardFoldField, false) ?? new Set<number>(),
        hitRangesOf(tr.state),
        unchangedSourceDecorations(value, tr),
      ),
      true,
    )
  },
  provide: (f) => EditorView.decorations.from(f),
})

/** live Mermaid 扩展装配：围栏表 StateField + 跨行块装饰 StateField */
export const liveMermaid: Extension = [mermaidFencesField, mermaidDecorations, liveGraphicCache]
