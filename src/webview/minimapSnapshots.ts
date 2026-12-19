// 预览地图的双通道缓存。正文从通用 DOM 源锚点取样；离屏只接收窗口内候选。
import type { Text } from '@codemirror/state'
import type { EditorView, ViewUpdate } from '@codemirror/view'
import type { SyntaxNode, Tree } from '@lezer/common'
import { MINIMAP_MAX_COLUMNS, MINIMAP_SNAPSHOT_LIMIT, type MinimapLineProjection } from '../shared/minimapPlan'
import { DOC_STYLE_ELEMENT_ATTR } from './docStyleLoader'
import { splitReadingBlocks } from './readingBlocks'
import { captureMinimapDom, minimapCaptureChrome, minimapFlatBackgroundImage, minimapIdle, type MinimapDomBitmap } from './minimapDomCapture'

export interface MinimapSourceRegion { fromLine: number; toLine: number }
export interface MinimapPreviewSeed extends MinimapSourceRegion { complete: boolean }
export interface MinimapSnapshot extends MinimapSourceRegion, MinimapDomBitmap {
  columnWidth: number
  visibilityKey: string
  origin: 'mounted' | 'preview'
  hasPreviewSource: boolean
}
export interface MinimapPreview {
  root: HTMLElement
  pending(): boolean
  dispose(): void
}
interface MountedRegion extends MinimapSourceRegion { roots: HTMLElement[] }

interface SamplingWindow {
  view: EditorView
  surface: HTMLElement
  reading: boolean
  tree?: Tree
  projection: MinimapLineProjection
  firstRow: number
  lastRow: number
  screenFrom: number
  screenTo: number
  columnWidth: number
  columnWidthKey: string
  bitmapWidth: number
  resizing: boolean
  previews: readonly MinimapPreviewSeed[]
}

interface Entry {
  reading: boolean
  layout: string
  signature: string
  snapshot: MinimapSnapshot
}

interface SourceSpan { from: number; to: number; name?: string }
interface UnchangedSpan extends SourceSpan { offset: number }
export interface MinimapSourceStructure {
  tree: Tree
  frontmatterEnd: number
  math: readonly SourceSpan[]
}

function firstEndingAfter<T extends SourceSpan>(spans: readonly T[], pos: number): T | undefined {
  let lo = 0, hi = spans.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (spans[mid]!.to <= pos) lo = mid + 1
    else hi = mid
  }
  return spans[lo]
}

/** 同一段原文不一定还是同一个块：围栏、松列表或跨行公式可从外部吸收它。 */
function sameSourceStructure(before: MinimapSourceStructure, after: MinimapSourceStructure,
  from: number, to: number, gap: UnchangedSpan): boolean {
  const nextFrom = from + gap.offset, nextTo = to + gap.offset
  const frontmatter = (s: MinimapSourceStructure, start: number) =>
    start < s.frontmatterEnd ? { from: 0, to: s.frontmatterEnd } : undefined
  const math = (s: MinimapSourceStructure, start: number, end: number) => {
    const first = firstEndingAfter(s.math, start)
    return first && first.from < end ? first : undefined
  }
  const first = (tree: Tree, start: number, end: number) => {
    const node = tree.topNode.childAfter(start)
    return node && node.from < end ? node : undefined
  }
  const last = (tree: Tree, start: number, end: number) => {
    const node = tree.topNode.childBefore(end)
    return node && node.to > start ? node : undefined
  }
  const same = (old: SourceSpan | undefined, next: SourceSpan | undefined) => old
    ? next && old.from >= gap.from && old.to <= gap.to && next.name === old.name &&
      next.from === old.from + gap.offset && next.to === old.to + gap.offset
    : !next
  return !!(same(frontmatter(before, from), frontmatter(after, nextFrom)) &&
    same(math(before, from, to), math(after, nextFrom, nextTo)) &&
    same(first(before.tree, from, to), first(after.tree, nextFrom, nextTo)) &&
    same(last(before.tree, from, to), last(after.tree, nextFrom, nextTo)))
}

const regionKey = (reading: boolean, range: MinimapSourceRegion) => `${+reading}:${range.fromLine}:${range.toLine}`

function sourceRegion(view: EditorView, from: number, to: number): MinimapSourceRegion {
  const doc = view.state.doc
  return { fromLine: doc.lineAt(from).number, toLine: doc.lineAt(Math.max(from, to - 1)).number }
}

/** 标准结构/替换元素是信号；未知组件还可以通过自己的盒子样式自然进入。 */
const visualTag = 'canvas, svg, img, video, object, iframe, math, table, pre, blockquote, hr'
const painted = (css: CSSStyleDeclaration): boolean =>
  (css.backgroundColor !== 'rgba(0, 0, 0, 0)' && css.backgroundColor !== 'transparent') ||
  minimapFlatBackgroundImage(css) !== undefined ||
  [css.borderLeftWidth, css.borderRightWidth, css.borderTopWidth, css.borderBottomWidth].some(s => Number.parseFloat(s) > 0)
function hasDecoration(el: Element): boolean {
  const css = getComputedStyle(el)
  return painted(css) || el.hasChildNodes() && (
    css.display === 'grid' || css.display === 'inline-grid' || css.display === 'flex' || css.display === 'inline-flex' ||
    css.display === 'inline-block' && (css.position !== 'static' || css.verticalAlign !== 'baseline') ||
    css.position === 'absolute' || css.transform !== 'none')
}

function hasVisualChild(root: HTMLElement): boolean {
  const walk = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT, {
    acceptNode: n => minimapCaptureChrome(n as Element) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
  })
  for (let count = 0, node = walk.nextNode(); node && count < 48; count++, node = walk.nextNode()) {
    const el = node as Element
    const r = el.getBoundingClientRect()
    if (r.width > 1 && r.height > 1 &&
        (el.matches(visualTag) || el.localName.includes('-') ||
          (el.hasChildNodes() && el.matches('[contenteditable="false"]')) || hasDecoration(el))) return true
  }
  return false
}

/** 找到完整块后才判断是否进入正文。CM6 挂载缓冲内的兄弟行是块的一部分。 */
function mountedRegions(window: SamplingWindow, complete: readonly MinimapSourceRegion[]): MountedRegion[] {
  const { surface, view, reading, projection } = window
  const container = reading ? surface : view.contentDOM
  const viewport = surface.getBoundingClientRect()
  type Group = MountedRegion & { scope?: MinimapSourceRegion; visual: boolean; visualLine: boolean; inView: boolean }
  const groups: Group[] = []
  let prev: Group | undefined
  for (const child of container.children) {
    if (!(child instanceof HTMLElement) || minimapCaptureChrome(child)) continue
    if (child.classList.contains('cm-gap')) { prev = undefined; continue }
    const bareLine = !reading && !child.childElementCount && (child.className === 'cm-line' || child.className === 'cm-line cm-activeLine')
    if (bareLine && !complete.length) continue
    const rect = child.getBoundingClientRect()
    if (!rect.width || !rect.height) continue
    const inView = rect.bottom > viewport.top && rect.top < viewport.bottom
    let range: MinimapSourceRegion
    let scope: MinimapSourceRegion | undefined
    let visual = true
    let visualLine = false
    if (reading) {
      if (!inView) continue
      const { vsidianSrcStart, vsidianSrcEnd } = child.dataset
      if (vsidianSrcStart === undefined || vsidianSrcEnd === undefined) continue
      const plain = child.firstElementChild?.matches('p,h1,h2,h3,h4,h5,h6') && child.childElementCount === 1
      if (plain && !hasVisualChild(child)) continue
      range = sourceRegion(view, Number(vsidianSrcStart), Number(vsidianSrcEnd))
    } else {
      const line = child.classList.contains('cm-line')
      const active = child.classList.contains('cm-activeLine')
      visualLine = line && (child.classList.length > (active ? 2 : 1) || child.hasAttribute('style')) && hasDecoration(child)
      visual = !line || visualLine || child.childElementCount > 0 && hasVisualChild(child)
      if (!visual && !complete.length) continue
      range = sourceRegion(view, view.posAtDOM(child), view.posAtDOM(child, Math.max(1, child.childNodes.length)))
      scope = complete.find(r => contains(r, range))
      // 已知富块的普通行也属于完整快照，例如列表中 Callout 旁边的其他列表项。
      if (!visual && !scope) continue
    }
    if (!includes(window, scope ?? range)) continue
    if (prev && (scope ? scope === prev.scope : !prev.scope &&
        (overlaps(prev, range) || (prev.visualLine && visualLine && prev.toLine + 1 === range.fromLine)))) {
      prev.toLine = Math.max(prev.toLine, range.toLine)
      prev.inView ||= inView
      prev.visual ||= visual
      prev.roots.push(child)
    } else {
      prev = { ...range, scope, visual, visualLine, inView, roots: [child] }
      groups.push(prev)
    }
  }

  const regions: MountedRegion[] = []
  for (const { fromLine, toLine, scope, roots, inView, visual } of groups) {
    if (!inView || !visual || roots.some(root => root.querySelector('.cm-gap'))) continue
    if (!scope && roots.some(root => root.classList.contains('cm-line')) &&
        (roots[0]?.previousElementSibling?.classList.contains('cm-gap') ||
          roots.at(-1)?.nextElementSibling?.classList.contains('cm-gap'))) continue
    // 隐藏的围栏边/表格分隔行可以没有绘制盒；真正滚出挂载缓冲的可见行不行。
    if (scope && (projection.projectBoundary(fromLine - 1) !== projection.projectBoundary(scope.fromLine - 1) ||
        projection.projectBoundary(toLine) !== projection.projectBoundary(scope.toLine))) continue
    regions.push({ fromLine: scope?.fromLine ?? fromLine, toLine: scope?.toLine ?? toLine, roots })
  }
  return regions.slice(0, MINIMAP_SNAPSHOT_LIMIT)
}

const overlaps = (a: MinimapSourceRegion, b: MinimapSourceRegion) => a.fromLine <= b.toLine && b.fromLine <= a.toLine
const contains = (a: MinimapSourceRegion, b: MinimapSourceRegion) => a.fromLine <= b.fromLine && b.toLine <= a.toLine

interface PreviewSlice extends MinimapSourceRegion { regions: MinimapSourceRegion[] }

const withinPreviewBudget = (doc: Text, { fromLine, toLine }: MinimapSourceRegion) =>
  toLine - fromLine + 1 <= 250 && doc.line(toLine).to - doc.line(fromLine).from <= 24_000

/** 松列表可跨空行；借正文的结构树取外层列表，不猜续行属于哪个条目。 */
function listRegion(doc: Text, tree: Tree | undefined, source: number): MinimapSourceRegion | undefined {
  if (!tree) return
  const { from, to } = doc.line(source)
  const indent = /^[ \t]*/.exec(doc.sliceString(from, Math.min(to, from + MINIMAP_MAX_COLUMNS)))![0].length
  let list: SyntaxNode | undefined
  for (let node: SyntaxNode | null = tree.resolve(from + indent, 1); node; node = node.parent) {
    if (node.name === 'BulletList' || node.name === 'OrderedList') list = node
  }
  if (list) return { fromLine: doc.lineAt(list.from).number, toLine: doc.lineAt(Math.max(list.from, list.to - 1)).number }
}

/** 窗口内的单行线索不是可挂载范围：先对齐段边，再由正文的阅读解析器确定整块。 */
function parsePreviewSlice(doc: Text, source: number, list: MinimapSourceRegion | undefined): PreviewSlice {
  const nonBlank = (n: number): boolean => {
    const line = doc.line(n)
    return line.length > 128 || !!doc.sliceString(line.from, line.to).trim()
  }
  let fromLine = list?.fromLine ?? source, toLine = list?.toLine ?? source
  if (!withinPreviewBudget(doc, { fromLine, toLine })) return { fromLine, toLine, regions: [] }
  if (!list) {
    while (fromLine > 1 && nonBlank(fromLine - 1) && withinPreviewBudget(doc, { fromLine: fromLine - 1, toLine })) fromLine--
    while (toLine < doc.lines && nonBlank(toLine + 1) && withinPreviewBudget(doc, { fromLine, toLine: toLine + 1 })) toLine++
  }
  const start = doc.line(fromLine).from
  const stop = doc.line(toLine).to
  // 片段开头的分隔线不是文档头部。
  const preamble = fromLine > 1 ? '\n' : ''
  const regions = splitReadingBlocks(preamble + doc.sliceString(start, stop)).flatMap(block => {
    if (!block.html || block.kind === 'hr') return []
    // 阅读解析器把 Callout 的 blockquote 改为 div；列表包住它时仍是富块。
    if ((block.kind === 'list' || block.kind === 'paragraph' || block.kind === 'heading') &&
        !/<(?:img|svg|canvas|math|table|blockquote|pre|iframe|video|object)\b|<div\b[^>]*\sdata-callout=/i.test(block.html)) return []
    const from = doc.lineAt(start + block.start - preamble.length).number
    const to = doc.lineAt(start + Math.max(block.start, block.end - 1) - preamble.length).number
    if (!list && ((from === fromLine && fromLine > 1 && nonBlank(fromLine - 1)) ||
        (to === toLine && toLine < doc.lines && nonBlank(toLine + 1)))) return []
    return [{ fromLine: from, toLine: to }]
  })
  return { fromLine, toLine, regions }
}

function wholeRegions(ranges: readonly MinimapSourceRegion[]): MinimapSourceRegion[] {
  const result: MinimapSourceRegion[] = []
  for (const range of ranges.slice().sort((a, b) => a.fromLine - b.fromLine || b.toLine - a.toLine)) {
    const previous = result.at(-1)
    if (!previous || !overlaps(previous, range)) result.push(range)
  }
  return result
}

function includes(window: SamplingWindow, range: MinimapSourceRegion): boolean {
  const a = window.projection.projectBoundary(range.fromLine - 1)
  const b = window.projection.projectBoundary(range.toLine)
  return b > a && b >= window.firstRow && a < window.lastRow
}

async function previewReady(preview: MinimapPreview, signal: AbortSignal): Promise<boolean> {
  // 组件没有 Promise 契约：等统一分派状态、图片和已观测的 DOM 安静下来。
  let lastMutation = performance.now()
  const observer = new MutationObserver(() => { lastMutation = performance.now() })
  observer.observe(preview.root, { subtree: true, childList: true, attributes: true, characterData: true })
  const start = lastMutation
  try {
    while (!signal.aborted) {
      const pending = preview.pending() || Array.from(preview.root.querySelectorAll('img')).some(img => !img.complete)
      const now = performance.now()
      if (!pending && now - lastMutation >= 32) return true
      if (now - start > 2400) return !pending
      await new Promise<void>(resolve => setTimeout(resolve, 32))
    }
    return false
  } finally {
    observer.disconnect()
  }
}

export class MinimapDomSnapshots {
  private readonly cache = new Map<string, Entry>()
  private readonly tokens = new WeakMap<Element, number>()
  private readonly heights = new WeakMap<Element, number>()
  private readonly slices = new Map<number, PreviewSlice>()
  private readonly failedPreviews = new Set<string>()
  private readonly truncatedMounted = new Map<string, string>()
  private readonly domObserver: MutationObserver
  private readonly resizeObserver?: ResizeObserver
  private readonly observed = new Set<HTMLElement>()
  private readonly events = new AbortController()
  private context?: SamplingWindow
  private doc?: EditorView['state']['doc']
  private work?: AbortController
  private staged?: MinimapSourceRegion
  private dirty = true
  private serial = 0
  private appearance = 0
  revision = 0
  previewMounts = 0
  mountedCaptures = 0

  constructor(
    private readonly changed: () => void,
    private readonly makePreview: (range: MinimapSourceRegion, width: number, reading: boolean) => MinimapPreview | null,
    live: HTMLElement,
    reading: HTMLElement,
    fontsChanged: () => void,
  ) {
    const head = live.ownerDocument.head
    const documentStyle = (node: Node) => node instanceof HTMLStyleElement && node.hasAttribute(DOC_STYLE_ELEMENT_ATTR)
    this.domObserver = new MutationObserver(records => {
      const scope = this.context?.reading ? reading : live
      let styleChanged = false
      for (const record of records) {
        if (record.target === scope || scope.contains(record.target)) this.mark(record.target, scope)
        else if (documentStyle(record.target) || record.target === head &&
            ([...record.addedNodes].some(documentStyle) || [...record.removedNodes].some(documentStyle))) styleChanged = true
      }
      if (styleChanged) {
        // 笔记内 <style> 实际产物变化会影响未编辑的离屏块；同样先保留上一帧。
        this.refreshAppearance()
        this.changed()
      }
    })
    this.domObserver.observe(head, { childList: true, subtree: true })
    const options = { subtree: true, childList: true, characterData: true, attributes: true }
    for (const scope of [live, reading]) {
      this.domObserver.observe(scope, options)
      scope.addEventListener('load', e => { if (e.target instanceof Node) this.mark(e.target, scope) },
        { capture: true, signal: this.events.signal })
    }
    if (typeof ResizeObserver === 'function') this.resizeObserver = new ResizeObserver(entries => {
      for (const { target, contentRect } of entries) {
        const height = contentRect.height
        const old = this.heights.get(target)
        this.heights.set(target, height)
        if (old !== undefined && Math.abs(old - height) >= 0.5) this.tokens.set(target, ++this.serial)
      }
      this.dirty = true
      this.changed()
    })
    document.fonts?.addEventListener('loadingdone', fontsChanged, { signal: this.events.signal })
  }

  private mark(node: Node, scope: HTMLElement): void {
    const el = node instanceof Element ? node : node.parentElement
    let owner = el
    while (owner?.parentElement && owner.parentElement !== scope && owner !== scope) owner = owner.parentElement
    if (owner && owner !== scope) this.tokens.set(owner, ++this.serial)
    this.dirty = true
    this.changed()
  }

  private token(el: HTMLElement): number {
    const previous = this.tokens.get(el)
    if (previous !== undefined) return previous
    const next = ++this.serial
    this.tokens.set(el, next)
    return next
  }

  private abort(): void {
    this.work?.abort()
  }

  discardWindow(): void {
    this.context = undefined
    this.dirty = true
    this.abort()
  }

  private resetDocument(doc: Text): void {
    this.discardWindow()
    this.doc = doc
    this.slices.clear()
    this.failedPreviews.clear()
    this.truncatedMounted.clear()
    this.revision++
  }

  documentChanged(update: ViewUpdate, before?: MinimapSourceStructure, after?: MinimapSourceStructure): void {
    const oldDoc = update.startState.doc, newDoc = update.state.doc
    const canRemap = this.doc === oldDoc
    this.resetDocument(newDoc)
    if (this.cache.size === 0) return
    if (!canRemap || !before || !after) {
      this.cache.clear()
      return
    }
    const gaps: UnchangedSpan[] = []
    update.changes.iterGaps((from, mappedFrom, length) => {
      gaps.push({ from, to: from + length, offset: mappedFrom - from })
    })
    const oldEntries = [...this.cache.values()]
    this.cache.clear()
    for (const entry of oldEntries) {
      // 阅读块可消费全文的引用定义；Live 的离屏块只渲染这一段源码。
      if (entry.reading) continue
      const { snapshot } = entry
      const from = oldDoc.line(snapshot.fromLine).from, to = oldDoc.line(snapshot.toLine).to
      const gap = firstEndingAfter(gaps, to - 1)
      if (!gap || from < gap.from || !sameSourceStructure(before, after, from, to, gap)) continue
      const start = newDoc.lineAt(from + gap.offset), end = newDoc.lineAt(to + gap.offset)
      if (start.from !== from + gap.offset || end.to !== to + gap.offset ||
          end.number - start.number !== snapshot.toLine - snapshot.fromLine) continue
      const moved = start.number === snapshot.fromLine ? snapshot :
        { ...snapshot, fromLine: start.number, toLine: end.number }
      this.cache.set(regionKey(entry.reading, moved), moved === snapshot ? entry : { ...entry, snapshot: moved })
    }
  }

  pause(): void {
    this.discardWindow()
    this.observe([])
  }

  dispose(): void {
    this.events.abort()
    this.domObserver.disconnect()
    this.pause()
    this.cache.clear()
    this.truncatedMounted.clear()
  }

  /** 视口媒体查询可能只改绘制颜色；旧图继续显示，直到新图替换。 */
  refreshAppearance(): void {
    this.appearance++
    this.failedPreviews.clear()
    this.truncatedMounted.clear()
    this.dirty = true
    this.abort()
  }

  invalidate(): void {
    // readRows 会跳过已缓存的整块。清图后旧窗口的 previews 不再完整，
    // 不能让在途任务的 finally 抢在下一帧重算之前按 DOM 行拆块续拍。
    this.context = undefined
    this.refreshAppearance()
    this.cache.clear()
    this.slices.clear()
    this.revision++
  }

  private observe(regions: MountedRegion[]): void {
    const next = new Set(regions.flatMap(r => r.roots))
    for (const el of this.observed) if (!next.has(el)) this.resizeObserver?.unobserve(el)
    for (const el of next) if (!this.observed.has(el)) this.resizeObserver?.observe(el)
    this.observed.clear()
    for (const el of next) this.observed.add(el)
  }

  entries(reading: boolean, projection: MinimapLineProjection, doc: EditorView['state']['doc']): MinimapSnapshot[] {
    if (doc !== this.doc) return []
    return [...this.cache.values()]
      .filter(e => e.reading === reading && this.matchesProjection(e.snapshot, projection))
      .map(e => e.snapshot).sort((a, b) => a.fromLine - b.fromLine)
  }

  private matchesProjection(snapshot: MinimapSnapshot, projection: MinimapLineProjection): boolean {
    return projection.visibilityKey(snapshot.fromLine, snapshot.toLine) === snapshot.visibilityKey
  }

  update(context: SamplingWindow): void {
    const previous = this.context
    if (this.doc !== context.view.state.doc) {
      this.resetDocument(context.view.state.doc)
      this.cache.clear()
    }
    const layout = !previous || context.reading !== previous.reading || context.projection !== previous.projection ||
      context.bitmapWidth !== previous.bitmapWidth || context.columnWidthKey !== previous.columnWidthKey
    if (layout) {
      this.failedPreviews.clear()
      this.dirty = true
    }
    if (layout || context.resizing || (this.staged && (!includes(context, this.staged) ||
        overlaps(this.staged, { fromLine: context.screenFrom, toLine: context.screenTo })))) this.abort()
    if (previous?.firstRow !== context.firstRow || previous?.lastRow !== context.lastRow ||
        previous?.screenFrom !== context.screenFrom || previous?.screenTo !== context.screenTo) this.dirty = true
    this.context = context
    this.schedule()
  }

  private schedule(): void {
    if (!this.dirty || this.work || !this.context || this.context.resizing || this.events.signal.aborted) return
    const work = this.work = new AbortController()
    this.dirty = false
    void this.sample(work.signal).finally(() => {
      this.work = undefined
      this.schedule()
    })
  }

  private layoutKey(window: SamplingWindow): string {
    return `${this.appearance}:${window.bitmapWidth}:${window.columnWidthKey}`
  }

  private attemptKey(window: SamplingWindow, range: MinimapSourceRegion): string {
    return `${this.layoutKey(window)}:${regionKey(window.reading, range)}:${window.projection.visibilityKey(range.fromLine, range.toLine)}`
  }

  private lookup(window: SamplingWindow, range: MinimapSourceRegion): Entry | undefined {
    const key = regionKey(window.reading, range)
    const entry = this.cache.get(key)
    if (!entry || entry.layout !== this.layoutKey(window) || !this.matchesProjection(entry.snapshot, window.projection)) return
    this.cache.delete(key)
    this.cache.set(key, entry)
    return entry
  }

  private canSave(context: SamplingWindow, range: MinimapSourceRegion): boolean {
    if (context.view.state.doc !== this.doc) return false
    for (const e of this.cache.values()) {
      const previous = e.snapshot
      if (e.reading === context.reading && overlaps(previous, range) && !contains(range, previous) &&
          this.matchesProjection(previous, context.projection)) return false
    }
    return true
  }

  private evictionCandidate(context: SamplingWindow): string | undefined {
    let incompatible: string | undefined
    for (const [key, entry] of this.cache) {
      if (entry.reading !== context.reading || !includes(context, entry.snapshot)) return key
      if (!this.matchesProjection(entry.snapshot, context.projection)) incompatible ??= key
    }
    return incompatible
  }

  private save(context: SamplingWindow, range: MinimapSourceRegion, bitmap: MinimapDomBitmap,
    { origin, signature, hasPreviewSource }: {
      origin: MinimapSnapshot['origin']; signature: string; hasPreviewSource: boolean
    }): void {
    // 普通滚动可能得到同一块的半截，切勿用重叠本身作为替换条件。
    if (!this.canSave(context, range)) return
    for (const [k, e] of this.cache) {
      if (e.reading === context.reading && overlaps(e.snapshot, range)) this.cache.delete(k)
    }
    if (this.cache.size >= MINIMAP_SNAPSHOT_LIMIT) {
      this.cache.delete(this.evictionCandidate(this.context ?? context) ?? this.cache.keys().next().value!)
    }
    const snapshot: MinimapSnapshot = { fromLine: range.fromLine, toLine: range.toLine, ...bitmap,
      columnWidth: context.columnWidth,
      visibilityKey: context.projection.visibilityKey(range.fromLine, range.toLine), origin, hasPreviewSource }
    this.cache.set(regionKey(context.reading, range), { reading: context.reading, layout: this.layoutKey(context), signature, snapshot })
    this.revision++
    this.changed()
  }

  private async resolveRegions(context: SamplingWindow, deadline: number, signal: AbortSignal): Promise<MinimapSourceRegion[]> {
    const doc = context.view.state.doc
    const ranges: MinimapSourceRegion[] = []
    let slice: PreviewSlice | undefined
    for (const seed of context.previews) {
      if (signal.aborted) break
      if (seed.complete) {
        ranges.push(seed)
        continue
      }
      const list = listRegion(doc, context.tree, seed.fromLine)
      const bounds = list ?? seed
      if (!slice || !contains(slice, bounds)) {
        if (performance.now() >= deadline) deadline = await minimapIdle(signal)
        if (!deadline) break
        slice = [...this.slices.values()].find(s => contains(s, bounds))
        if (!slice) slice = parsePreviewSlice(doc, seed.fromLine, list)
        this.slices.delete(slice.fromLine)
        this.slices.set(slice.fromLine, slice)
        if (this.slices.size > MINIMAP_SNAPSHOT_LIMIT) this.slices.delete(this.slices.keys().next().value!)
        ranges.push(...slice.regions.filter(r => includes(context, r)))
      }
    }
    return wholeRegions(ranges)
  }

  private async sample(signal: AbortSignal): Promise<void> {
    let deadline = await minimapIdle(signal)
    const current = this.context
    if (!current || !deadline) return
    const resolved = await this.resolveRegions(current, deadline, signal)
    if (signal.aborted) return
    if (performance.now() >= deadline) deadline = await minimapIdle(signal)
    if (!deadline) return
    const cached = this.entries(current.reading, current.projection, current.view.state.doc)
    // 绘制跳过快照覆盖的行；有完整离屏源区间的块从缓存恢复线索，
    // 不论最近是正文拍的还是离屏拍的。仅正文可见的组件仍由正文取样。
    const available = wholeRegions([...resolved, ...cached.filter(s => s.hasPreviewSource)])
    const complete = wholeRegions([...available, ...cached])
    const mounted = mountedRegions(current, complete)
    this.observe(mounted)
    for (const region of mounted) {
      if (signal.aborted) return
      const key = this.attemptKey(current, region)
      const sig = region.roots.map(root => this.token(root)).join(',')
      if (this.lookup(current, region)?.signature === sig || this.truncatedMounted.get(key) === sig || !this.canSave(current, region)) continue
      if (performance.now() >= deadline) deadline = await minimapIdle(signal)
      if (!deadline || !this.context || !includes(this.context, region)) continue
      const result = await captureMinimapDom(region.roots, current.bitmapWidth, deadline, signal)
      if (!result || signal.aborted || region.roots.some(el => !el.isConnected) ||
          sig !== region.roots.map(root => this.token(root)).join(',')) continue
      if (result.status === 'unstable') {
        // 位置变化不一定有新的 DOM 签名。保留上一张完整图，下个空闲片按最新窗口重采。
        this.dirty = true
        continue
      }
      this.truncatedMounted.delete(key)
      if (result.status === 'truncated') {
        // 不碰现有位图；同一文档、主题和 DOM 签名也不再空跑。
        this.truncatedMounted.set(key, sig)
        if (this.truncatedMounted.size > MINIMAP_SNAPSHOT_LIMIT) {
          this.truncatedMounted.delete(this.truncatedMounted.keys().next().value!)
        }
        continue
      }
      this.mountedCaptures++
      const hasPreviewSource = available.some(r => r.fromLine === region.fromLine && r.toLine === region.toLine)
      this.save(current, region, result.bitmap, { origin: 'mounted', signature: sig, hasPreviewSource })
    }

    const offscreen = (w: SamplingWindow, range: MinimapSourceRegion) => includes(w, range) &&
      !overlaps(range, { fromLine: w.screenFrom, toLine: w.screenTo })
    for (const region of available) {
      const latest = this.context
      if (signal.aborted || !latest) break
      if (!offscreen(latest, region) || !withinPreviewBudget(latest.view.state.doc, region) ||
          mounted.some(m => overlaps(region, m)) || !this.canSave(latest, region)) continue
      const key = this.attemptKey(latest, region)
      if (this.lookup(latest, region) || this.failedPreviews.has(key)) continue
      // 窗口内的缓存占满时不挤掉仍在用的图，但始终允许同一块换图。
      if (this.cache.size >= MINIMAP_SNAPSHOT_LIMIT && !this.evictionCandidate(latest) &&
          ![...this.cache.values()].some(e => e.reading === latest.reading && overlaps(e.snapshot, region))) continue
      deadline = await minimapIdle(signal)
      const stage = this.context
      if (!deadline || !stage || signal.aborted) break
      if (!offscreen(stage, region)) continue
      this.staged = region
      const preview = this.makePreview(region, stage.columnWidth, stage.reading)
      let failed = true
      try {
        if (!preview) continue
        this.previewMounts++
        if (!await previewReady(preview, signal)) continue
        const slot = await minimapIdle(signal)
        if (!slot) continue
        const result = await captureMinimapDom([preview.root], stage.bitmapWidth, slot, signal)
        if (result?.status === 'unstable') {
          failed = false
          this.dirty = true
          continue
        }
        if (result?.status !== 'complete' || signal.aborted) continue
        this.save(stage, region, result.bitmap, { origin: 'preview', signature: '', hasPreviewSource: true })
        failed = false
      } finally {
        preview?.dispose()
        this.staged = undefined
        if (failed && !signal.aborted) {
          this.failedPreviews.add(key)
          if (this.failedPreviews.size > MINIMAP_SNAPSHOT_LIMIT) this.failedPreviews.delete(this.failedPreviews.keys().next().value!)
        }
      }
    }
  }
}
