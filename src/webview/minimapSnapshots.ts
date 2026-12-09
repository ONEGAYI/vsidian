// 预览地图的双通道缓存。正文从通用 DOM 源锚点取样；离屏只接收窗口内候选。
import type { Text } from '@codemirror/state'
import type { EditorView } from '@codemirror/view'
import { MINIMAP_SNAPSHOT_LIMIT, type MinimapLineProjection } from '../shared/minimapPlan'
import { splitReadingBlocks } from './readingBlocks'
import { captureMinimapDom, minimapCaptureChrome, minimapIdle, type MinimapDomBitmap } from './minimapDomCapture'

export interface MinimapSourceRegion { fromLine: number; toLine: number }
export interface MinimapPreviewSeed extends MinimapSourceRegion { complete: boolean }
export interface MinimapSnapshot extends MinimapSourceRegion, MinimapDomBitmap {
  columnWidth: number
  visibleRows: number
  origin: 'mounted' | 'preview'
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
  signature: string
  snapshot: MinimapSnapshot
}

function sourceRegion(view: EditorView, from: number, to: number): MinimapSourceRegion {
  const doc = view.state.doc
  return { fromLine: doc.lineAt(from).number, toLine: doc.lineAt(Math.max(from, to - 1)).number }
}

/** 标准结构/替换元素是信号；未知组件还可以通过自己的盒子样式自然进入。 */
const visualTag = 'canvas, svg, img, video, object, iframe, math, table, pre, blockquote, hr'
const painted = (css: CSSStyleDeclaration): boolean =>
  (css.backgroundColor !== 'rgba(0, 0, 0, 0)' && css.backgroundColor !== 'transparent') ||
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
  type Group = MountedRegion & { scope?: MinimapSourceRegion; visualLine: boolean; inView: boolean }
  const groups: Group[] = []
  let prev: Group | undefined
  for (const child of container.children) {
    if (!(child instanceof HTMLElement) || minimapCaptureChrome(child)) continue
    if (child.classList.contains('cm-gap')) { prev = undefined; continue }
    if (!reading && !child.childElementCount && (child.className === 'cm-line' || child.className === 'cm-line cm-activeLine')) continue
    const rect = child.getBoundingClientRect()
    if (!rect.width || !rect.height) continue
    const inView = rect.bottom > viewport.top && rect.top < viewport.bottom
    let range: MinimapSourceRegion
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
      if (line && !visualLine && (!child.childElementCount || !hasVisualChild(child))) continue
      range = sourceRegion(view, view.posAtDOM(child), view.posAtDOM(child, Math.max(1, child.childNodes.length)))
    }
    const scope = reading ? undefined : complete.find(r => contains(r, range))
    if (!includes(window, scope ?? range)) continue
    if (prev && (scope ? scope === prev.scope : !prev.scope &&
        (overlaps(prev, range) || (prev.visualLine && visualLine && prev.toLine + 1 === range.fromLine)))) {
      prev.toLine = Math.max(prev.toLine, range.toLine)
      prev.inView ||= inView
      prev.roots.push(child)
    } else {
      prev = { ...range, scope, visualLine, inView, roots: [child] }
      groups.push(prev)
    }
  }

  const regions: MountedRegion[] = []
  for (const { fromLine, toLine, scope, roots, inView } of groups) {
    if (!inView || roots.some(root => root.querySelector('.cm-gap'))) continue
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

/** 窗口内的单行线索不是可挂载范围：先对齐段边，再由正文的阅读解析器确定整块。 */
function parsePreviewSlice(doc: Text, source: number): PreviewSlice {
  const nonBlank = (n: number): boolean => {
    const line = doc.line(n)
    return line.length > 128 || !!doc.sliceString(line.from, line.to).trim()
  }
  let fromLine = source, toLine = source
  if (!withinPreviewBudget(doc, { fromLine, toLine })) return { fromLine, toLine, regions: [] }
  while (fromLine > 1 && nonBlank(fromLine - 1) && withinPreviewBudget(doc, { fromLine: fromLine - 1, toLine })) fromLine--
  while (toLine < doc.lines && nonBlank(toLine + 1) && withinPreviewBudget(doc, { fromLine, toLine: toLine + 1 })) toLine++
  const start = doc.line(fromLine).from
  const stop = doc.line(toLine).to
  // 片段开头的分隔线不是文档头部。
  const preamble = fromLine > 1 ? '\n' : ''
  const regions = splitReadingBlocks(preamble + doc.sliceString(start, stop)).flatMap(block => {
    if (!block.html || block.kind === 'hr') return []
    if ((block.kind === 'list' || block.kind === 'paragraph' || block.kind === 'heading') &&
        !/<(?:img|svg|canvas|math|table|blockquote|pre|iframe|video|object)\b/i.test(block.html)) return []
    const from = doc.lineAt(start + block.start - preamble.length).number
    const to = doc.lineAt(start + Math.max(block.start, block.end - 1) - preamble.length).number
    if ((from === fromLine && fromLine > 1 && nonBlank(fromLine - 1)) ||
        (to === toLine && toLine < doc.lines && nonBlank(toLine + 1))) return []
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
  private theme = 0
  private contentGen = 0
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
    this.domObserver = new MutationObserver(records => {
      const scope = this.context?.reading ? reading : live
      for (const record of records) {
        if (record.target === scope || scope.contains(record.target)) this.mark(record.target, scope)
      }
    })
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

  invalidate(): void {
    this.theme++
    this.cache.clear()
    this.slices.clear()
    this.failedPreviews.clear()
    this.truncatedMounted.clear()
    this.dirty = true
    this.revision++
    this.abort()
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
      .filter(e => e.reading === reading && this.visibleRows(e.snapshot, projection) === e.snapshot.visibleRows)
      .map(e => e.snapshot).sort((a, b) => a.fromLine - b.fromLine)
  }

  private visibleRows(region: MinimapSourceRegion, projection: MinimapLineProjection): number {
    return projection.projectBoundary(region.toLine) - projection.projectBoundary(region.fromLine - 1)
  }

  update(context: SamplingWindow): void {
    const previous = this.context
    if (this.doc !== context.view.state.doc) {
      this.doc = context.view.state.doc
      this.contentGen++
      this.cache.clear()
      this.slices.clear()
      this.failedPreviews.clear()
      this.truncatedMounted.clear()
      this.revision++
      this.dirty = true
      this.abort()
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

  private key(window: SamplingWindow, range: MinimapSourceRegion): string {
    return [this.contentGen, this.theme, +window.reading, window.bitmapWidth, window.columnWidthKey, range.fromLine, range.toLine].join(':')
  }

  private lookup(key: string): Entry | undefined {
    const entry = this.cache.get(key)
    if (entry) { this.cache.delete(key); this.cache.set(key, entry) }
    return entry
  }

  private canSave(context: SamplingWindow, range: MinimapSourceRegion): boolean {
    if (context.view.state.doc !== this.doc) return false
    for (const e of this.cache.values()) {
      const previous = e.snapshot
      if (e.reading === context.reading && overlaps(previous, range) && !contains(range, previous) &&
          this.visibleRows(previous, context.projection) === previous.visibleRows) return false
    }
    return true
  }

  private evictionCandidate(context: SamplingWindow): string | undefined {
    for (const [key, entry] of this.cache) {
      if (entry.reading !== context.reading || !includes(context, entry.snapshot)) return key
    }
    return undefined
  }

  private save(context: SamplingWindow, range: MinimapSourceRegion, bitmap: MinimapDomBitmap, origin: MinimapSnapshot['origin'],
    signature: string, key: string): void {
    // 普通滚动可能得到同一块的半截，切勿用重叠本身作为替换条件。
    if (!this.canSave(context, range)) return
    for (const [k, e] of this.cache) {
      if (e.reading === context.reading && overlaps(e.snapshot, range)) this.cache.delete(k)
    }
    if (this.cache.size >= MINIMAP_SNAPSHOT_LIMIT) {
      this.cache.delete(this.evictionCandidate(this.context ?? context) ?? this.cache.keys().next().value!)
    }
    const snapshot: MinimapSnapshot = { fromLine: range.fromLine, toLine: range.toLine, ...bitmap,
      columnWidth: context.columnWidth, visibleRows: this.visibleRows(range, context.projection), origin }
    this.cache.set(key, { reading: context.reading, signature, snapshot })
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
      if (!slice || !contains(slice, seed)) {
        if (performance.now() >= deadline) deadline = await minimapIdle(signal)
        if (!deadline) break
        slice = [...this.slices.values()].find(s => contains(s, seed))
        if (!slice) slice = parsePreviewSlice(doc, seed.fromLine)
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
    const available = await this.resolveRegions(current, deadline, signal)
    if (signal.aborted) return
    if (performance.now() >= deadline) deadline = await minimapIdle(signal)
    if (!deadline) return
    const complete = wholeRegions([...available, ...this.entries(current.reading, current.projection, current.view.state.doc)])
    const mounted = mountedRegions(current, complete)
    this.observe(mounted)
    for (const region of mounted) {
      if (signal.aborted) return
      const key = this.key(current, region)
      const sig = region.roots.map(root => this.token(root)).join(',')
      if (this.lookup(key)?.signature === sig || this.truncatedMounted.get(key) === sig || !this.canSave(current, region)) continue
      if (performance.now() >= deadline) deadline = await minimapIdle(signal)
      if (!deadline || !this.context || !includes(this.context, region)) continue
      const result = await captureMinimapDom(region.roots, current.bitmapWidth, deadline, signal)
      if (!result || signal.aborted || region.roots.some(el => !el.isConnected) ||
          sig !== region.roots.map(root => this.token(root)).join(',')) continue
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
      this.save(current, region, result.bitmap, 'mounted', sig, key)
    }

    const offscreen = (w: SamplingWindow, range: MinimapSourceRegion) => includes(w, range) &&
      !overlaps(range, { fromLine: w.screenFrom, toLine: w.screenTo })
    for (const region of available) {
      const latest = this.context
      if (signal.aborted || !latest) break
      if (!offscreen(latest, region) || !withinPreviewBudget(latest.view.state.doc, region) ||
          mounted.some(m => overlaps(region, m)) || !this.canSave(latest, region)) continue
      const key = this.key(latest, region)
      if (this.lookup(key) || this.failedPreviews.has(key)) continue
      // 只在实际缓存工作集都在窗口内而且满了时停；不是按“已尝试块数”截断。
      if (this.cache.size >= MINIMAP_SNAPSHOT_LIMIT && !this.evictionCandidate(latest)) break
      deadline = await minimapIdle(signal)
      const stage = this.context
      if (!deadline || !stage || signal.aborted) break
      if (!offscreen(stage, region)) continue
      this.staged = region
      const preview = this.makePreview(region, stage.columnWidth, stage.reading)
      let success = false
      try {
        if (!preview) continue
        this.previewMounts++
        if (!await previewReady(preview, signal)) continue
        const slot = await minimapIdle(signal)
        if (!slot) continue
        const result = await captureMinimapDom([preview.root], stage.bitmapWidth, slot, signal)
        if (result?.status !== 'complete' || signal.aborted) continue
        this.save(stage, region, result.bitmap, 'preview', '', key)
        success = true
      } finally {
        preview?.dispose()
        this.staged = undefined
        if (!success && !signal.aborted) {
          this.failedPreviews.add(key)
          if (this.failedPreviews.size > MINIMAP_SNAPSHOT_LIMIT) this.failedPreviews.delete(this.failedPreviews.keys().next().value!)
        }
      }
    }
  }
}
