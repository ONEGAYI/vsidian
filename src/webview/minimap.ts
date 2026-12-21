// 主编辑器预览地图；文档、折叠和查找的权威状态仍归正文控制器。
import type { EditorState, Text } from '@codemirror/state'
import { EditorView, type ViewUpdate } from '@codemirror/view'
import type { SyntaxNode, Tree } from '@lezer/common'
import { codeInfoFirstWord, resolveCodeLanguage } from '../shared/codeLangs'
import { headingLevelOf } from '../shared/markdownDoc'
import type { FenceSpan } from '../shared/mermaid'
import {
  classifyMinimapLine, isMinimapCalloutTitle, MINIMAP_MAX_COLUMNS, MINIMAP_QUOTE_PREFIX,
  MINIMAP_WIDTH_DEFAULT, MINIMAP_WIDTH_MAX, MINIMAP_WIDTH_MIN, MINIMAP_WIDTH_STEP,
  minimapPositionAtY, minimapProgressAtY, minimapRowPitch, minimapScaleForWidth, normalizeMinimapWidth,
  planMinimapGit, planMinimapScrollbar, planMinimapViewport, projectMinimapHeights,
  projectMinimapLines, shouldShowMinimap, type MinimapLine, type MinimapLineContext, type MinimapLineProjection,
  type MinimapHeightProjection, type MinimapLineRange, type MinimapViewport,
} from '../shared/minimapPlan'
import type { MinimapPaintProbe } from '../shared/protocol'
import { MINIMAP_ENABLED_DEFAULT } from '../shared/settings'
import { calloutFoldField, calloutFoldSpansCached, effectiveCalloutFolds } from './calloutFold'
import { highlightCode, HIGHLIGHT_MAX_LINES } from './codeHighlight'
import type { FindMatch } from './findSession'
import { foldableSpansCached, headingFoldField } from './headingFold'
import { liveDecorationsField } from './liveDecorations'
import { gitGutterLines } from './liveGitGutter'
import { mathBlocksField } from './liveMath'
import { mermaidFencesField } from './liveMermaid'
import { bindLocale } from './localeDom'
import { MinimapGitRaster, MinimapRaster, type MinimapPaintMarker, type MinimapPaintRow } from './minimapRaster'
import { MinimapDomSnapshots, type MinimapPreview, type MinimapPreviewSeed,
  type MinimapSnapshot, type MinimapSourceRegion, type MinimapSourceStructure } from './minimapSnapshots'
import type { VirtualReadingView } from './readingVirtualView'

const clamp = (n: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, n))
const highlightContext = 12
const LIVE_JUMP_MEASURES = 6
const LIVE_JUMP_TIMEOUT_MS = 600
const LIVE_JUMP_EPSILON = 2
const scrollKeys = ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ']
const plainLineContext: MinimapLineContext = {}

function lowerBound<T>(values: readonly T[], before: (value: T) => boolean): number {
  let lo = 0
  let hi = values.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (before(values[mid]!)) lo = mid + 1
    else hi = mid
  }
  return lo
}

function rangeEndAfter<T extends { to: number }>(values: readonly T[], pos: number): T | undefined {
  return values[lowerBound(values, value => value.to < pos)]
}

function linePrefix(doc: Text, from: number, to: number): string {
  return doc.sliceString(from, Math.min(to, from + MINIMAP_MAX_COLUMNS))
}

function snapshotStructure(state: EditorState): MinimapSourceStructure | undefined {
  const decorations = state.field(liveDecorationsField, false)
  return decorations && { tree: decorations.tree, frontmatterEnd: decorations.fm?.end ?? 0,
    math: state.field(mathBlocksField, false) ?? [] }
}

function hiddenLines(state: EditorState, tree: Tree | undefined): MinimapLineRange[] {
  const { doc } = state
  const hidden: MinimapLineRange[] = []
  const headings = state.field(headingFoldField, false)
  if (headings?.size) {
    for (const fold of foldableSpansCached(doc, tree)) {
      if (!headings.has(fold.key)) continue
      hidden.push({ from: doc.lineAt(fold.hideFrom).number + 1,
        to: fold.hideTo === doc.length ? doc.lines + 1 : doc.lineAt(fold.hideTo).number })
    }
  }
  const callouts = state.field(calloutFoldField, false)
  if (callouts) {
    for (const fold of effectiveCalloutFolds(callouts, calloutFoldSpansCached(doc, tree))) {
      hidden.push({ from: doc.lineAt(fold.titleLineTo).number + 1, to: doc.lineAt(fold.contentTo).number + 1 })
    }
  }
  return hidden
}

function treeLineContext(doc: Text, tree: Tree | undefined, from: number, prefix: string,
  quoteKinds: Map<number, boolean>): MinimapLineContext {
  const context: MinimapLineContext = {}
  const quote = MINIMAP_QUOTE_PREFIX.exec(prefix)?.[0] ?? ''
  const start = from + quote.length + (/^\s*/.exec(prefix.slice(quote.length))?.[0].length ?? 0)
  for (let node = tree?.resolve(start, 1); node && node.name !== 'Document'; node = node.parent ?? undefined) {
    if (node.name === 'FencedCode') return { block: 'code' }
    const level = headingLevelOf(node.name)
    if (level) context.heading = level
    if (node.name === 'Table') context.table = true
    if (node.name === 'Blockquote' && !context.callout) {
      let isCallout = quoteKinds.get(node.from)
      if (isCallout === undefined) {
        const title = doc.lineAt(node.from)
        // Blockquote 的起点已越过外层列表标记与缩进，不能再从物理行首猜前缀。
        isCallout = isMinimapCalloutTitle(linePrefix(doc, node.from, title.to))
        quoteKinds.set(node.from, isCallout)
      }
      context.callout = isCallout
    }
  }
  return context
}

function highlightFenceSlice(doc: Text, fence: FenceSpan, rows: readonly MinimapPaintRow[]): void {
  const map = fence.lineMap
  if (!map.length || map.length > HIGHLIGHT_MAX_LINES) return
  const language = resolveCodeLanguage(fence.info.slice(0, MINIMAP_MAX_COLUMNS))
  if (!language || language.id === 'text') return
  const first = lowerBound(map, line => line.lineStart < rows[0]!.from)
  const end = lowerBound(map, line => line.lineStart <= rows[rows.length - 1]!.from)
  if (first === end) return
  const slices: string[] = []
  for (let i = Math.max(0, first - highlightContext); i < end; i++) {
    const entry = map[i]!
    const line = doc.lineAt(entry.lineStart)
    slices.push(linePrefix(doc, line.from, line.to).slice(entry.prefixLen))
  }
  const prefixes = fence.diffPrefixes?.slice(Math.max(0, first - highlightContext), end)
  const tokens = highlightCode(language, slices.join('\n'), fence.openingIndent, prefixes).tokens
  if (!tokens.length) return
  let at = 0
  let token = 0
  let rowIdx = 0
  for (let i = Math.max(0, first - highlightContext); i < end; i++) {
    const entry = map[i]!
    const slice = slices[i - Math.max(0, first - highlightContext)]!
    const next = at + slice.length
    while (rowIdx < rows.length && rows[rowIdx]!.from < entry.lineStart) rowIdx++
    const row = rows[rowIdx]
    if (row?.from === entry.lineStart) {
      while (token < tokens.length && tokens[token]!.to <= at) token++
      for (let t = token; t < tokens.length && tokens[t]!.from < next; t++) {
        const range = tokens[t]!
        ;(row.tokens ??= []).push({ from: Math.max(at, range.from) - at + entry.prefixLen,
          to: Math.min(next, range.to) - at + entry.prefixLen, cls: range.cls })
      }
    }
    at = next + 1
  }
}

interface RowPlan {
  rows: MinimapPaintRow[]
  previews: MinimapPreviewSeed[]
  plainRows: ReadonlyMap<string, MinimapLine>
}

function readRows(state: EditorState, projection: MinimapLineProjection, box: MinimapViewport,
  previousPlain?: RowPlan['plainRows']): RowPlan {
  const { doc } = state
  const decorations = state.field(liveDecorationsField, false)
  const fences = state.field(mermaidFencesField, false)?.spans ?? []
  const math = state.field(mathBlocksField, false) ?? []
  const rows: MinimapPaintRow[] = []
  const previews: MinimapPreviewSeed[] = []
  const plainRows = new Map<string, MinimapLine>()
  const spans = box.heights?.spans ?? []
  let si = lowerBound(spans, span => span.toRow <= box.firstRow)
  const quoteKinds = new Map<number, boolean>()
  const tree = decorations?.tree
  const root = tree?.topNode
  // 源码行单调递增；整个顶层普通段落没有需要逐行解析的块级祖先。
  let topLevel: SyntaxNode | null | undefined
  let activeFence: FenceSpan | undefined
  let activeRows: MinimapPaintRow[] = []
  for (let row = box.firstRow; row <= box.lastRow; row++) {
    const covered = spans[si]
    if (covered && row >= covered.fromRow) {
      row = covered.toRow - 1
      si++
      continue
    }
    const source = projection.rowToSource(row)
    const line = doc.line(source)
    const prefix = linePrefix(doc, line.from, line.to)
    const fence = rangeEndAfter(fences, line.from)
    const insideFence = fence && fence.from <= line.to ? fence : undefined
    const formula = rangeEndAfter(math, line.from + 1)
    const block = line.from < (decorations?.fm?.end ?? 0) ? 'frontmatter'
      : insideFence ? (codeInfoFirstWord(insideFence.info.slice(0, MINIMAP_MAX_COLUMNS)).toLowerCase() === 'mermaid' ? 'mermaid' : 'code')
      : formula && formula.from <= line.to ? 'math' : undefined
    if (topLevel === undefined || (topLevel && line.from >= topLevel.to)) {
      topLevel = root?.childAfter(line.from) ?? null
    }
    const plain = !block && topLevel?.name === 'Paragraph' && topLevel.from <= line.from && line.to <= topLevel.to
    const context: MinimapLineContext = plain ? plainLineContext : block ? { block } : treeLineContext(doc, tree, line.from, prefix, quoteKinds)
    // 只复用上一个窗口的分类，不缓存源码偏移，也不给富块复用纯文本的判断。
    const plan = (plain ? plainRows.get(prefix) ?? previousPlain?.get(prefix) : undefined) ?? classifyMinimapLine(prefix, context)
    if (plain) plainRows.set(prefix, plan)
    const spec = { row, source, from: line.from, to: line.to, ...plan }
    rows.push(spec)

    // 全文结构区间是事实源；剩下的只作富块线索，交空闲帧按阅读语法切整块。
    // 普通列表标记不是富块。表格的管道允许不在行首，亦不依赖实时装饰树的覆盖。
    // 围栏表只产出闭合区间；未闭合围栏里的字面 Callout 不能交给段落预渲染。
    if ((block || context.block !== 'code') && source > (previews.at(-1)?.toLine ?? 0) &&
        (block || (plan.kind !== 'text' && plan.kind !== 'heading') || /[|<]|!\[/.test(prefix))) {
      const htmlEnd = prefix.includes('<')
        ? decorations?.htmlEnds.get(line.from + (prefix.match(/^\s*/)?.[0].length ?? 0)) : undefined
      const range = insideFence ?? (formula && formula.from <= line.to ? formula : undefined) ??
        (block === 'frontmatter' && decorations?.fm ? { from: decorations.fm.start, to: decorations.fm.end } : undefined) ??
        (htmlEnd !== undefined ? { from: line.from, to: htmlEnd } : undefined)
      if (range) {
        previews.push({ fromLine: doc.lineAt(range.from).number,
          toLine: doc.lineAt(Math.max(range.from, range.to - 1)).number, complete: true })
      } else if (prefix.trim()) {
        previews.push({ fromLine: source, toLine: source, complete: false })
      }
    }
    const syntaxFence = block === 'code' ? insideFence : undefined
    if (activeFence && (activeFence !== syntaxFence || activeRows.at(-1)!.source + 1 !== source)) {
      highlightFenceSlice(doc, activeFence, activeRows)
      activeRows = []
    }
    activeFence = syntaxFence
    if (activeFence) activeRows.push(spec)
  }
  if (activeFence) highlightFenceSlice(doc, activeFence, activeRows)
  return { rows, previews, plainRows }
}

/** 视图高度中的一段 → 两个 0 基源码行边界。 */
function sourceEdges(doc: Text, from: number, to: number): [number, number] {
  const start = doc.lineAt(clamp(from, 0, doc.length)).number - 1
  const finish = doc.lineAt(clamp(Math.max(from, to - 1), 0, doc.length)).number
  return [start, finish]
}

type Gesture =
  | { kind: 'resize'; pointer: number; capture: HTMLElement; startX: number; width: number; preview: number }
  | { kind: 'map' | 'rail'; pointer: number; capture: HTMLElement; travel: number; grab: number;
      startY: number; moved: boolean; clickSlider: boolean }

interface LiveJump {
  doc: Text
  offset: number
  rendered?: { from: number; to: number; fraction: number }
  remaining: number
  settled: boolean
  frame?: number
  timeout?: number
}

interface MinimapOptions {
  root: HTMLElement
  row: HTMLElement
  view: EditorView
  reading: { surface: HTMLElement; view: VirtualReadingView }
  hits(): readonly FindMatch[]
  saveWidth(width: number): void
  layoutChanged(): void
  makePreview?(range: MinimapSourceRegion, width: number, reading: boolean): MinimapPreview | null
}

export class EditorMinimap {
  private readonly element = document.createElement('aside')
  private readonly canvas = document.createElement('canvas')
  private readonly slider = document.createElement('div')
  private readonly resizer = document.createElement('div')
  private readonly scrollbar = document.createElement('div')
  private readonly thumb = document.createElement('div')
  private readonly scrollUp = document.createElement('button')
  private readonly scrollDown = document.createElement('button')
  private overviewVisible = false
  private readonly probe = document.createElement('span')
  private readonly events = new AbortController()
  private readonly observer: ResizeObserver | undefined
  private raster?: MinimapRaster
  private gitRaster?: MinimapGitRaster
  private lastGitPaint?: readonly unknown[]
  private box?: MinimapViewport
  private railTravel = 0
  private thumbHeight = 0
  private gesture?: Gesture
  private liveJump?: LiveJump
  private frame?: number
  private reading = false
  private liveEnabled = MINIMAP_ENABLED_DEFAULT
  private readingEnabled = MINIMAP_ENABLED_DEFAULT
  private configuredWidth = MINIMAP_WIDTH_DEFAULT
  private projectionCache?: { key: readonly unknown[]; value: MinimapLineProjection }
  private rowCache?: { key: readonly unknown[]; value: RowPlan }
  private heightCache?: { key: readonly unknown[]; heights?: MinimapHeightProjection; snapshots: MinimapSnapshot[] }
  private readonly snapshots: MinimapDomSnapshots
  private viewportAppearanceChanged = false
  private lastPaint?: readonly unknown[]
  private lastPaintMs = 0

  constructor(private readonly options: MinimapOptions) {
    const { root, row, view, reading } = options
    this.snapshots = new MinimapDomSnapshots(this.schedule,
      (range, width, mode) => options.makePreview?.(range, width, mode) ?? null,
      view.contentDOM, reading.surface, () => this.invalidatePalette())
    this.element.className = 'vsidian-minimap vsidian-minimap-scrollbar-only'
    row.classList.add('vsidian-scrollbar-active')
    this.canvas.hidden = this.slider.hidden = this.resizer.hidden = true
    this.canvas.className = 'vsidian-minimap-canvas'
    this.canvas.setAttribute('aria-hidden', 'true')
    this.slider.className = 'vsidian-minimap-slider'
    this.slider.setAttribute('aria-hidden', 'true')
    this.resizer.className = 'vsidian-minimap-resizer'
    this.resizer.setAttribute('role', 'separator')
    this.resizer.setAttribute('aria-orientation', 'vertical')
    this.resizer.setAttribute('aria-valuemin', String(MINIMAP_WIDTH_MIN))
    this.resizer.setAttribute('aria-valuemax', String(MINIMAP_WIDTH_MAX))
    this.resizer.setAttribute('aria-valuenow', String(MINIMAP_WIDTH_DEFAULT))
    this.resizer.tabIndex = 0
    bindLocale(this.resizer, 'aria-label', 'minimap.resize')
    bindLocale(this.resizer, 'data-tooltip', 'minimap.resizeTooltip')
    this.scrollbar.className = 'vsidian-minimap-scrollbar'
    this.scrollbar.setAttribute('role', 'scrollbar')
    this.scrollbar.setAttribute('aria-orientation', 'vertical')
    this.scrollbar.setAttribute('aria-valuemin', '0')
    this.scrollbar.setAttribute('aria-valuemax', '100')
    this.scrollbar.setAttribute('aria-valuenow', '0')
    this.scrollbar.tabIndex = 0
    bindLocale(this.scrollbar, 'aria-label', 'minimap.scrollbar')
    this.thumb.className = 'vsidian-minimap-scrollbar-thumb'
    this.probe.className = 'vsidian-minimap-palette'
    this.scrollbar.append(this.thumb)
    for (const [button, direction, key] of [
      [this.scrollUp, -1, 'minimap.scrollUp'], [this.scrollDown, 1, 'minimap.scrollDown'],
    ] as const) {
      button.type = 'button'
      button.className = 'vsidian-minimap-scroll-step'
      button.dataset.direction = direction < 0 ? 'up' : 'down'
      bindLocale(button, 'aria-label', key)
      bindLocale(button, 'data-tooltip', key)
      button.addEventListener('click', () => {
        if (button.getAttribute('aria-disabled') === 'true') return
        this.cancelLiveJump()
        this.surface.scrollTop += direction * this.options.view.defaultLineHeight
        this.schedule()
      }, { signal: this.events.signal })
    }
    this.element.append(this.canvas, this.slider, this.resizer, this.scrollbar, this.scrollUp, this.scrollDown, this.probe)
    row.append(this.element)

    view.scrollDOM.id ||= 'vsidian-minimap-live-scrollport'
    reading.surface.id ||= 'vsidian-minimap-reading-scrollport'
    this.setMode(false)
    const { signal } = this.events
    root.addEventListener('pointerdown', this.cancelLiveJump, { capture: true, signal })
    root.addEventListener('wheel', this.cancelLiveJump, { capture: true, passive: true, signal })
    root.addEventListener('keydown', event => {
      if (scrollKeys.includes(event.key)) this.cancelLiveJump()
    }, { capture: true, signal })
    for (const surface of [view.scrollDOM, reading.surface]) {
      surface.addEventListener('scroll', () => { if (surface === this.surface) this.schedule() }, { passive: true, signal })
    }
    this.element.addEventListener('pointerdown', this.pointerDown, { signal })
    this.element.addEventListener('pointermove', this.pointerMove, { signal })
    this.element.addEventListener('pointerup', this.pointerUp, { signal })
    this.element.addEventListener('lostpointercapture', this.pointerCancel, { signal })
    this.element.addEventListener('pointercancel', this.pointerCancel, { signal })
    this.resizer.addEventListener('dblclick', () => this.saveWidth(MINIMAP_WIDTH_DEFAULT), { signal })
    this.element.addEventListener('wheel', this.wheel, { passive: false, signal })
    window.addEventListener('resize', () => {
      this.viewportAppearanceChanged = true
      this.schedule()
    }, { signal })
    window.addEventListener('blur', () => {
      this.cancelLiveJump()
      this.finishGesture(false)
    }, { signal })
    if (typeof ResizeObserver === 'function') {
      this.observer = new ResizeObserver(this.schedule)
      this.observer.observe(row)
      this.observer.observe(this.element)
      this.observer.observe(view.scrollDOM)
      this.observer.observe(reading.surface)
    }
    this.schedule()
  }

  private get surface(): HTMLElement {
    return this.reading ? this.options.reading.surface : this.options.view.scrollDOM
  }

  get visibleRightBoundary(): number {
    return this.overviewVisible ? this.element.getBoundingClientRect().left : Infinity
  }

  private get maxScroll(): number {
    return Math.max(0, this.surface.scrollHeight - this.surface.clientHeight)
  }

  private get modeEnabled(): boolean {
    return this.reading ? this.readingEnabled : this.liveEnabled
  }

  setMode(reading: boolean): void {
    if (this.reading !== reading) {
      this.cancelLiveJump()
      this.finishGesture(false)
      this.snapshots.pause()
      this.box = undefined
      this.reading = reading
      if (reading) this.clearGit()
      // 先更新占位、原生竖条与浮层锚点；画布在下一帧按新正文绘制。
      this.syncVisibility()
    }
    for (const control of [this.scrollbar, this.scrollUp, this.scrollDown]) control.setAttribute('aria-controls', this.surface.id)
    this.schedule()
  }

  applySettings(live: unknown, reading: unknown, width: unknown): void {
    const wasEnabled = this.modeEnabled
    const previousWidth = this.configuredWidth
    this.liveEnabled = typeof live === 'boolean' ? live : MINIMAP_ENABLED_DEFAULT
    this.readingEnabled = typeof reading === 'boolean' ? reading : MINIMAP_ENABLED_DEFAULT
    this.setWidth(normalizeMinimapWidth(width))
    if (!this.modeEnabled) {
      this.cancelLiveJump()
      this.finishGesture(false)
    }
    if (wasEnabled !== this.modeEnabled || previousWidth !== this.configuredWidth) this.syncVisibility()
    this.schedule()
  }

  invalidatePalette(): void {
    this.snapshots.invalidate()
    this.resetRasterPalette()
    this.schedule()
  }

  private clearGit(): void {
    this.gitRaster?.canvas.remove()
    this.gitRaster = undefined
    this.lastGitPaint = undefined
  }

  private resetRasterPalette(): void {
    this.clearGit()
    this.raster?.invalidatePalette()
    this.lastPaint = undefined
  }

  update(update: ViewUpdate): void {
    const foldsChanged = update.startState.field(headingFoldField, false) !== update.state.field(headingFoldField, false) ||
      update.startState.field(calloutFoldField, false) !== update.state.field(calloutFoldField, false)
    const windowChanged = update.docChanged || foldsChanged
    if (windowChanged) {
      // 下一帧才有新窗口；旧行号不能用于离屏采样或点击跳转。
      this.box = undefined
      if (update.docChanged) this.snapshots.documentChanged(update, snapshotStructure(update.startState), snapshotStructure(update.state))
      else this.snapshots.discardWindow()
    }
    if (windowChanged || update.selectionSet) this.cancelLiveJump()
    if (windowChanged || update.selectionSet || update.geometryChanged || update.viewportChanged ||
        (this.overviewVisible && update.startState.field(gitGutterLines, false) !== update.state.field(gitGutterLines, false)) ||
        update.startState.field(liveDecorationsField, false)?.tree !== update.state.field(liveDecorationsField, false)?.tree) {
      this.schedule()
    }
  }

  readonly schedule = (): void => {
    if (this.frame !== undefined || this.events.signal.aborted || typeof requestAnimationFrame !== 'function') return
    this.frame = requestAnimationFrame(() => {
      this.frame = undefined
      this.draw()
    })
  }

  dispose(): void {
    this.cancelLiveJump()
    this.events.abort()
    this.snapshots.dispose()
    this.observer?.disconnect()
    if (this.frame !== undefined) cancelAnimationFrame(this.frame)
    this.finishGesture(false)
    this.options.root.style.removeProperty('--_vsidian-minimap-setting-width')
    this.options.row.classList.remove('vsidian-minimap-visible', 'vsidian-scrollbar-active')
    this.element.remove()
  }

  private projection(state: EditorState, tree = state.field(liveDecorationsField, false)?.tree): MinimapLineProjection {
    const key = [state.doc, tree, state.field(headingFoldField, false), state.field(calloutFoldField, false)]
    if (!same(this.projectionCache?.key, key)) {
      this.projectionCache = { key, value: projectMinimapLines(state.doc.lines, hiddenLines(state, tree)) }
    }
    return this.projectionCache!.value
  }

  private atHeight(y: number, projection: MinimapLineProjection, fallback: number): number {
    const { view, reading } = this.options
    let from: number, to: number, fraction: number
    if (this.reading) {
      const band = reading.view.sourceBandAtY(y)
      if (!band) return fallback
      ;({ from, to, fraction } = band)
    } else {
      const height = y - view.documentTop
      const block = view.elementAtHeight(height)
      from = block.from
      to = block.to
      fraction = clamp((height - block.top) / Math.max(1, block.height), 0, 1)
    }
    const [before, after] = sourceEdges(view.state.doc, from, to)
    const a = projection.projectBoundary(before)
    const b = projection.projectBoundary(after)
    return a + (b - a) * fraction
  }

  private syncVisibility(rect = this.element.getBoundingClientRect()): boolean {
    const { row } = this.options
    const requested = this.gesture?.kind === 'resize' ? this.gesture.width : this.probe.getBoundingClientRect().width
    const shown = rect.height > 0 && shouldShowMinimap(this.modeEnabled, row.getBoundingClientRect().width, requested)
    if (shown !== this.overviewVisible) {
      this.overviewVisible = shown
      this.element.classList.toggle('vsidian-minimap-scrollbar-only', !shown)
      this.canvas.hidden = this.slider.hidden = this.resizer.hidden = !shown
      row.classList.toggle('vsidian-minimap-visible', shown)
      this.options.layoutChanged()
    }
    if (!shown) {
      this.clearGit()
      this.cancelLiveJump()
      if (this.box) this.snapshots.pause()
      this.box = undefined
    }
    return shown
  }

  private syncScrollbar(): void {
    const s = this.surface
    const max = this.maxScroll
    const progress = max > 0 ? clamp(s.scrollTop / max, 0, 1) : 0
    const rail = planMinimapScrollbar(this.scrollbar.clientHeight, s.clientHeight, s.scrollHeight, progress)
    this.railTravel = rail.travel
    this.thumbHeight = rail.height
    this.thumb.style.top = rail.top + 'px'
    this.thumb.style.height = rail.height + 'px'
    this.scrollbar.setAttribute('aria-valuenow', String(Math.round(progress * 100)))
    this.scrollbar.setAttribute('aria-disabled', String(max <= 0))
    this.scrollUp.setAttribute('aria-disabled', String(s.scrollTop <= 0))
    this.scrollDown.setAttribute('aria-disabled', String(s.scrollTop >= max))
  }

  private draw(): void {
    if (this.viewportAppearanceChanged) {
      this.viewportAppearanceChanged = false
      this.resetRasterPalette()
      this.snapshots.refreshAppearance()
    }
    const { view } = this.options
    const rect = this.element.getBoundingClientRect()
    this.syncScrollbar()
    if (!this.syncVisibility(rect)) return
    const scale = Math.max(2, window.devicePixelRatio || 1)
    const canvasRect = this.canvas.getBoundingClientRect()
    const width = Math.round(canvasRect.width * scale)
    const height = Math.round(canvasRect.height * scale)
    if (width <= 0 || height <= 0) return
    const zoom = minimapScaleForWidth(canvasRect.width)

    const s = this.surface
    const state = view.state
    const projection = this.projection(state)
    const max = this.maxScroll
    const progress = max > 0 ? clamp(s.scrollTop / max, 0, 1) : 0
    const top = s.getBoundingClientRect().top + s.clientTop
    const start = this.atHeight(top + 0.5, projection, progress * projection.lines)
    const end = this.atHeight(top + s.clientHeight - 0.5, projection, start + 1)
    const pitch = minimapRowPitch(rect.height, zoom)
    const heightKey = [state.doc, projection, this.reading, pitch, canvasRect.width, this.snapshots.revision]
    if (!same(this.heightCache?.key, heightKey)) {
      const snapshots = this.snapshots.entries(this.reading, projection, state.doc)
      const heights = snapshots.length ? projectMinimapHeights(projection, pitch, snapshots.map(sample => ({
        fromLine: sample.fromLine, toLine: sample.toLine,
        mapHeight: clamp(sample.naturalHeight * canvasRect.width / sample.columnWidth, 0.5, 4096),
      }))) : undefined
      this.heightCache = { key: heightKey, snapshots, heights }
    }
    const { heights, snapshots } = this.heightCache!
    const box = this.box = planMinimapViewport(rect.height, projection.lines, start, Math.max(start + 1, end), progress, zoom, heights)
    if (max <= 0) {
      this.slider.style.top = '0px'
      this.slider.style.height = Math.min(rect.height, heights?.totalContentHeight ?? projection.lines * box.rowPitch) + 'px'
    } else {
      this.slider.style.top = box.sliderTop + 'px'
      this.slider.style.height = box.sliderHeight + 'px'
    }
    this.resizer.setAttribute('aria-valuenow', String(normalizeMinimapWidth(this.probe.getBoundingClientRect().width)))

    const tree = state.field(liveDecorationsField, false)?.tree
    const rowKey = [state.doc, tree, projection, box.firstRow, box.lastRow, this.snapshots.revision, this.reading]
    if (!same(this.rowCache?.key, rowKey)) {
      this.rowCache = { key: rowKey, value: readRows(state, projection, box, this.rowCache?.value.plainRows) }
    }
    const { rows, previews } = this.rowCache!.value
    this.snapshots.update({
      view, surface: s, reading: this.reading, tree, projection, firstRow: box.firstRow, lastRow: box.lastRow,
      screenFrom: projection.rowToSource(Math.floor(start) + 1), screenTo: projection.rowToSource(Math.floor(end) + 1),
      previews, ...this.bodyColumn(),
      bitmapWidth: Math.ceil(canvasRect.width / 10) * 20 * Math.max(1, Math.ceil(scale / 2)),
      resizing: this.gesture?.kind === 'resize',
    })
    const hits = this.options.hits()
    const cursor = this.reading ? 0 : state.doc.lineAt(state.selection.main.head).number
    // 只消费 Live 已校验、按开关装配的快照。单独的 Git 消息不会改变正文行缓存。
    const git = this.reading ? undefined : state.field(gitGutterLines, false)
    if (git?.length) {
      const key = [git, projection, box.rowPitch, box.offset, heights, scale, height]
      if (!same(this.lastGitPaint, key)) {
        this.gitRaster ??= new MinimapGitRaster(this.element)
        this.gitRaster.paint(planMinimapGit(git, projection, box, scale, height), scale)
        this.lastGitPaint = key
      }
    } else this.clearGit()
    const cursorX = this.gitRaster?.canvas.width ?? 1
    const paintKey = [rows, zoom, scale, width, height, cursor, cursorX, hits, box.rowPitch, box.offset, heights]
    if (same(this.lastPaint, paintKey)) return
    this.lastPaint = paintKey
    this.raster ??= new MinimapRaster(this.canvas, this.probe)
    const spans = heights?.spans ?? []
    const byLine = new Map(snapshots.map(sample => [sample.fromLine, sample]))
    const images = []
    for (let i = lowerBound(spans, span => span.bottom <= box.offset); i < spans.length; i++) {
      const span = spans[i]!
      if (span.top >= box.offset + rect.height) break
      images.push({ span, sample: byLine.get(span.fromLine)! })
    }
    const markers: MinimapPaintMarker[] = []
    for (const { span } of images) {
      if (span.bottom <= box.offset || span.top >= box.offset + rect.height) continue
      const low = Math.max(span.fromRow, box.firstRow)
      const high = Math.min(span.toRow - 1, box.lastRow)
      if (hits.length) {
        // 汇总落入同一设备像素行的源码命中；高密、长块不逐行扫描。
        for (let row = low; row <= high;) {
          const y = heights!.yOfRow(row)
          const next = Math.min(high + 1, Math.max(row + 1, heights!.atY(y + 1 / scale).row))
          const a = state.doc.line(projection.rowToSource(row)).from
          const b = state.doc.line(projection.rowToSource(next - 1)).to
          const hit = hits[lowerBound(hits, hit => hit.to <= a)]
          if (hit && hit.from <= b && projection.sourceToRow(state.doc.lineAt(hit.from).number) !== null) {
            markers.push({ y, bottom: heights!.yOfRow(next), cursor: false })
          }
          row = next
        }
      }
      const caret = cursor && projection.sourceToRow(cursor)
      if (caret && caret >= low && caret <= high) {
        markers.push({ y: heights!.yOfRow(caret), bottom: heights!.yOfRow(caret + 1), cursor: true })
      }
    }
    const drawing = performance.now()
    this.raster.paint(rows, box, zoom, scale, width, height, cursor, ({ from, to }) => {
      const hit = hits[lowerBound(hits, hit => hit.to <= from)]
      return !!hit && hit.from <= to
    }, images, markers, cursorX)
    this.lastPaintMs = performance.now() - drawing
  }

  private bodyColumn(): { columnWidth: number; columnWidthKey: string } {
    const el = this.reading ? this.options.reading.surface : this.options.view.contentDOM
    const css = getComputedStyle(el)
    const number = (s: string) => Number.parseFloat(s) || 0
    const available = el.clientWidth - number(css.paddingLeft) - number(css.paddingRight)
    const limit = css.getPropertyValue(this.reading ? '--vsidian-reading-max-width' : '--vsidian-live-preview-max-width').trim()
    const readingWidth = this.reading ? this.options.reading.view.measureColumnWidth() : undefined
    const columnWidth = Math.max(1, Math.round(readingWidth || available))
    // 阅读列宽由 CSS 解析（rem、百分比等）。Live 的行号栏仍不进入缓存身份。
    const columnWidthKey = [Math.round(this.surface.clientWidth / 32),
      this.reading ? Math.round(columnWidth / 32) : '', limit].join(':')
    return { columnWidth, columnWidthKey }
  }

  /** 宿主按需探针读取实际像素，而非把逻辑命中数冒充绘制。 */
  inspect(): MinimapPaintProbe {
    const box = this.box
    const visible = this.overviewVisible && this.element.getBoundingClientRect().width > 0
    const sliderStyle = getComputedStyle(this.slider)
    const sliderPainted = visible && this.slider.getBoundingClientRect().height > 0 &&
      sliderStyle.visibility === 'visible' && sliderStyle.backgroundColor !== 'rgba(0, 0, 0, 0)'
    const pixel = visible && this.raster ? this.raster.inspect() : { inkPixels: 0, findPixels: 0, cursorPixels: 0, sampleInk: 0 }
    const projection = this.projectionCache?.value
    const thumbRect = this.thumb.getBoundingClientRect()
    const thumbStyle = getComputedStyle(this.thumb)
    const scrollbarPainted = Number(getComputedStyle(this.scrollbar).opacity) > 0 && thumbRect.width > 0 && thumbRect.height > 0 &&
      document.elementFromPoint(thumbRect.left + thumbRect.width / 2, thumbRect.top + thumbRect.height / 2) === this.thumb &&
      thumbStyle.visibility === 'visible' && thumbStyle.backgroundColor !== 'rgba(0, 0, 0, 0)'
    const nativeVerticalGutter = this.surface.offsetWidth - this.surface.clientWidth
    return { ...pixel, visible, gitPixels: visible ? this.gitRaster?.inspect() ?? 0 : 0,
      scrollbarPainted, nativeVerticalGutter, sliderPainted, sliderColor: sliderStyle.backgroundColor,
      visibleLines: projection?.lines ?? 0,
      firstSourceLine: box && projection ? projection.rowToSource(box.firstRow) : 0,
      lastSourceLine: box && projection ? projection.rowToSource(box.lastRow) : 0,
      previewMounts: this.snapshots.previewMounts, mountedCaptures: this.snapshots.mountedCaptures,
      rowPitch: box?.rowPitch, offset: box?.offset, rasterMs: this.lastPaintMs,
      renderedSpans: box?.heights?.spans.map(span => {
        const sample = this.heightCache!.snapshots.find(s => s.fromLine === span.fromLine)!
        return { fromLine: span.fromLine, toLine: span.toLine, y: span.top - box.offset, height: span.mapHeight,
          naturalHeight: sample.naturalHeight, columnWidth: sample.columnWidth, origin: sample.origin }
      }) ?? [] }
  }

  private setWidth(width: number): void {
    this.configuredWidth = width
    this.options.root.style.setProperty('--_vsidian-minimap-setting-width', width + 'px')
  }

  private saveWidth(width: number): void {
    this.setWidth(width)
    this.options.saveWidth(width)
    this.schedule()
  }

  private gotoY(y: number): void {
    this.cancelLiveJump()
    const { view, reading } = this.options
    const box = this.box
    if (!box) return
    const projection = this.projection(view.state)
    const { row, fraction, block: rendered, blockFraction } = minimapPositionAtY(box, y, projection.lines)
    const doc = view.state.doc
    const offset = doc.line(projection.rowToSource(row)).from
    if (this.reading) {
      reading.view.centerSourceOffset(offset, (from, to) => {
        const [a, b] = sourceEdges(doc, from, to).map(projection.projectBoundary) as [number, number]
        return clamp((row - 1 + fraction - a) / Math.max(1, b - a), 0, 1)
      })
    } else {
      const jump: LiveJump = {
        doc, offset, remaining: LIVE_JUMP_MEASURES, settled: false,
        rendered: rendered && blockFraction !== undefined ? {
          from: doc.line(rendered.fromLine).from, to: doc.line(rendered.toLine).to, fraction: blockFraction,
        } : undefined,
      }
      this.liveJump = jump
      jump.timeout = window.setTimeout(this.cancelLiveJump, LIVE_JUMP_TIMEOUT_MS)
      const { scrollDOM } = view
      const left = scrollDOM.scrollLeft
      view.dispatch({ effects: EditorView.scrollIntoView(offset, { y: 'center' }) })
      // 立即读一次布局，消化 CM 的初始请求；后续输入只需取消自己的补偿。
      // 同时让拖拽的起始比例取新 scrollTop，并保持地图只滚纵轴。
      view.elementAtHeight(scrollDOM.scrollTop)
      scrollDOM.scrollLeft = left
      this.measureLiveJump(jump)
    }
    this.schedule()
  }

  private readonly cancelLiveJump = (): void => {
    const jump = this.liveJump
    if (!jump) return
    this.liveJump = undefined
    if (jump.frame !== undefined) cancelAnimationFrame(jump.frame)
    if (jump.timeout !== undefined) clearTimeout(jump.timeout)
  }

  private measureLiveJump(jump: LiveJump): void {
    if (this.liveJump !== jump) return
    const { view } = this.options
    const s = view.scrollDOM
    // 每次写入后让 CM 有机会重算视口与行高，不在同一测量循环内来回滚动。
    jump.frame = requestAnimationFrame(() => {
      jump.frame = undefined
      if (this.liveJump !== jump) return
      view.requestMeasure({
        key: this,
        read: () => {
          if (this.liveJump !== jump || view.state.doc !== jump.doc || !s.clientHeight) return
          const from = jump.rendered?.from ?? jump.offset
          const to = jump.rendered?.to ?? jump.offset
          const first = view.lineBlockAt(from)
          const last = to === from ? first : view.lineBlockAt(to)
          const point = first.top + (last.bottom - first.top) * (jump.rendered?.fraction ?? 0.5)
          const center = s.getBoundingClientRect().top + (s.clientTop + s.clientHeight / 2) * view.scaleY
          const top = clamp(s.scrollTop + (view.documentTop + point - center) / view.scaleY,
            0, Math.max(0, s.scrollHeight - s.clientHeight))
          return { top, mounted: from >= view.viewport.from && to <= view.viewport.to }
        },
        write: measured => {
          if (this.liveJump !== jump) return
          if (!measured) {
            this.cancelLiveJump()
            return
          }
          const aligned = Math.abs(s.scrollTop - measured.top) <= LIVE_JUMP_EPSILON
          if (!aligned) {
            s.scrollTop = measured.top
            this.schedule()
          }
          const settled = aligned && measured.mounted
          if (--jump.remaining === 0 || (settled && jump.settled)) this.cancelLiveJump()
          else {
            jump.settled = settled
            this.measureLiveJump(jump)
          }
        },
      })
    })
  }

  private readonly pointerDown = (event: PointerEvent): void => {
    if (event.button !== 0 || this.gesture || !(event.target instanceof HTMLElement)) return
    const capture = event.target
    if (capture === this.scrollUp || capture === this.scrollDown) { event.preventDefault(); return }
    const onRail = this.scrollbar.contains(capture)
    if (!onRail && !this.box) return
    const rect = this.element.getBoundingClientRect()
    const y = event.clientY - (onRail ? this.scrollbar.getBoundingClientRect().top : rect.top)
    if (capture === this.resizer) {
      this.gesture = { kind: 'resize', pointer: event.pointerId, capture,
        startX: event.clientX, width: normalizeMinimapWidth(rect.width), preview: normalizeMinimapWidth(rect.width) }
    } else {
      const clickSlider = capture === this.slider
      const travel = onRail ? this.railTravel : this.box!.sliderTravel || this.railTravel
      if (onRail && capture !== this.thumb) this.scrollTo(minimapProgressAtY(y, this.thumbHeight / 2, travel))
      else if (!onRail && !clickSlider) this.gotoY(y)
      const max = this.maxScroll
      this.gesture = { kind: onRail ? 'rail' : 'map', pointer: event.pointerId, capture, travel,
        grab: y - (max > 0 ? this.surface.scrollTop / max : 0) * travel, startY: y, moved: false, clickSlider }
      event.preventDefault()
    }
    this.element.dataset.dragging = this.gesture.kind
    capture.setPointerCapture(event.pointerId)
  }

  private readonly pointerMove = (event: PointerEvent): void => {
    const held = this.gesture
    if (!held || held.pointer !== event.pointerId) return
    if (held.kind === 'resize') {
      held.preview = normalizeMinimapWidth(held.width + held.startX - event.clientX)
      this.element.style.setProperty('--_vsidian-minimap-preview-width', held.preview + 'px')
      this.schedule()
    } else {
      const y = event.clientY - (held.kind === 'rail' ? this.scrollbar : this.element).getBoundingClientRect().top
      if (Math.abs(y - held.startY) >= 2) held.moved = true
      if (held.moved) {
        this.cancelLiveJump()
        if (held.travel > 0) this.scrollTo(minimapProgressAtY(y, held.grab, held.travel))
      }
    }
  }

  private readonly pointerUp = (event: PointerEvent): void => {
    if (this.gesture?.pointer === event.pointerId) this.finishGesture(event.button === 0)
  }

  private readonly pointerCancel = (event: PointerEvent): void => {
    if (this.gesture?.pointer === event.pointerId) {
      this.cancelLiveJump()
      this.finishGesture(false)
    }
  }

  private finishGesture(commit: boolean): void {
    const held = this.gesture
    if (!held) return
    this.gesture = undefined
    if (held.capture.hasPointerCapture(held.pointer)) held.capture.releasePointerCapture(held.pointer)
    delete this.element.dataset.dragging
    if (held.kind === 'resize') {
      this.element.style.removeProperty('--_vsidian-minimap-preview-width')
      if (commit && held.preview !== held.width) this.saveWidth(held.preview)
      this.schedule()
    } else if (commit && held.clickSlider && !held.moved) {
      this.gotoY(held.startY)
    }
  }

  private scrollTo(progress: number): void {
    this.cancelLiveJump()
    this.surface.scrollTop = progress * this.maxScroll
    this.schedule()
  }

  private readonly wheel = (event: WheelEvent): void => {
    if (event.ctrlKey || event.metaKey || event.shiftKey || !event.deltaY || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return
    const s = this.surface
    const step = event.deltaMode === 1 ? this.options.view.defaultLineHeight : event.deltaMode === 2 ? s.clientHeight : 1
    if (event.deltaY < 0 ? s.scrollTop <= 0 : s.scrollTop >= this.maxScroll) return
    s.scrollTop += event.deltaY * step
    event.preventDefault()
    this.schedule()
  }

  /** 局部方向键不能被全局快捷键路由抢走。 */
  handleKey(event: KeyboardEvent): boolean {
    if (event.key === 'Escape' && this.gesture) {
      this.finishGesture(false)
    } else if (event.target === this.resizer && this.overviewVisible && !event.ctrlKey && !event.metaKey && !event.altKey) {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight' && event.key !== 'Enter') return false
      const sign = event.key === 'ArrowLeft' ? 1 : -1
      this.saveWidth(event.key === 'Enter' ? MINIMAP_WIDTH_DEFAULT
        : normalizeMinimapWidth(this.configuredWidth + sign * MINIMAP_WIDTH_STEP))
    } else if ([this.scrollbar, this.scrollUp, this.scrollDown].some(control => event.target === control) && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const s = this.surface
      const line = this.options.view.defaultLineHeight
      if (event.key === 'Home') this.scrollTo(0)
      else if (event.key === 'End') this.scrollTo(1)
      else if (event.key === 'ArrowUp') s.scrollTop -= line
      else if (event.key === 'ArrowDown') s.scrollTop += line
      else if (event.key === 'PageUp') s.scrollTop -= s.clientHeight
      else if (event.key === 'PageDown') s.scrollTop += s.clientHeight
      else return false
      this.schedule()
    } else {
      return false
    }
    this.cancelLiveJump()
    event.preventDefault()
    event.stopPropagation()
    return true
  }
}

function same(a: readonly unknown[] | undefined, b: readonly unknown[]): boolean {
  return a !== undefined && b.every((value, index) => a[index] === value)
}
