// Reading 与只读引用视图的拖选静止滚屏跟随控制器：
//
// Chromium 原生文本选择在按住鼠标左键不动仅滚动时不会更新 Selection，直到
// 下一次 mousemove 才刷新。原生阶段保持 Selection 锚点不变，在滚动与虚拟
// 视口新块挂载后经 caretPositionFromPoint（兼容回退 caretRangeFromPoint，
// 覆盖 VSCode 1.82 / Chromium 114 下界）与 Selection.extend 实时延伸选区。
// 回收交接后只报告终点和刷新投影，不再读取原生锚点。
// 同时排除滚动条轨道、嵌套嵌入卡与已有选区内部的单击按下，并向上层暴露
// consumeDragScrolled 供链接点击防误跳。
import type { DomCaret } from './virtualSelection'
import { READING_CLASS_NAMES } from './readingView'

const READING_EXCLUDED_START_SELECTOR = 'input, textarea, button, select, option, summary, [contenteditable="true"], .vsidian-text-gutter'
const READING_ISOLATED_HOST_SELECTOR = '.vsidian-embed-card, .vsidian-hover-popup'
const READING_EXCLUDED_CARET_SELECTOR = [
  `.${READING_CLASS_NAMES.spacer}`,
  `.${READING_CLASS_NAMES.foldArrow}`,
  `.${READING_CLASS_NAMES.foldEllipsis}`,
  '.callout-fold',
  'button',
  'input',
  'textarea',
  'select',
].join(', ')

type CaretPositionDocument = Document & {
  caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node | null; offset: number } | null
  caretRangeFromPoint?: (x: number, y: number) => Range | null
}

export function caretFromPoint(doc: Document, x: number, y: number): { node: Node; offset: number } | null {
  const caretDoc = doc as CaretPositionDocument
  if (typeof caretDoc.caretPositionFromPoint === 'function') {
    const pos = caretDoc.caretPositionFromPoint(x, y)
    if (pos?.offsetNode) return { node: pos.offsetNode, offset: pos.offset }
  }
  if (typeof caretDoc.caretRangeFromPoint === 'function') {
    const range = caretDoc.caretRangeFromPoint(x, y)
    if (range) return { node: range.startContainer, offset: range.startOffset }
  }
  return null
}

function insideNestedIsolatedHost(root: HTMLElement, node: Node): boolean {
  const el = node instanceof Element ? node : node.parentElement
  if (!el) return false
  const host = el.closest(READING_ISOLATED_HOST_SELECTOR)
  return host !== null && host !== root && root.contains(host)
}

function isOnElementScrollbar(el: HTMLElement, x: number, y: number): boolean {
  const hasVertical = el.scrollHeight > el.clientHeight
  const hasHorizontal = el.scrollWidth > el.clientWidth
  if (!hasVertical && !hasHorizontal) return false
  const rect = el.getBoundingClientRect()
  if (rect.width === 0 || rect.height === 0) return false
  const innerLeft = rect.left + el.clientLeft
  const innerTop = rect.top + el.clientTop
  const innerRight = innerLeft + el.clientWidth
  const innerBottom = innerTop + el.clientHeight
  return (hasVertical && (x < innerLeft || x >= innerRight)) ||
    (hasHorizontal && (y < innerTop || y >= innerBottom))
}

function isPointInSelection(sel: Selection | null, x: number, y: number): boolean {
  if (!sel || sel.isCollapsed || sel.rangeCount === 0) return false
  const range = sel.getRangeAt(0)
  if (typeof range.getClientRects !== 'function') return false
  const rects = range.getClientRects()
  for (let i = 0; i < rects.length; i++) {
    const r = rects[i]!
    if (r.left <= x && r.right >= x && r.top <= y && r.bottom >= y) return true
  }
  return false
}

function clampPointToScrollableContent(el: HTMLElement, x: number, y: number): { x: number; y: number } {
  const rect = el.getBoundingClientRect()
  if (rect.width === 0 || rect.height === 0 || el.clientWidth === 0 || el.clientHeight === 0) {
    return { x, y }
  }
  const minX = rect.left + el.clientLeft + 1
  const maxX = Math.max(minX, rect.left + el.clientLeft + el.clientWidth - 2)
  const minY = rect.top + el.clientTop + 1
  const maxY = Math.max(minY, rect.top + el.clientTop + el.clientHeight - 2)
  return {
    x: Math.max(minX, Math.min(maxX, x)),
    y: Math.max(minY, Math.min(maxY, y)),
  }
}

export class ReadingDragScrollSelection {
  private readonly listeners = new AbortController()
  private active: { x: number; y: number } | null = null
  private startCaret: DomCaret | null = null
  private edgeFrame = 0
  private lastScrollTop = 0
  private lastPointerType: string | null = null
  private dragScrolled = false
  private pending = false
  private disposed = false
  logical?: { readonly active: boolean; extend(caret: DomCaret): void; refresh(): void; clear(): void; flush(): void }

  get dragging(): boolean { return this.active !== null }
  get start(): DomCaret | null { return this.startCaret }
  get viewportEl(): HTMLElement { return this.scrollEl }
  releaseStart(): void { this.startCaret = null }

  onScrollbar(event: MouseEvent): boolean {
    return event.target === this.scrollEl && isOnElementScrollbar(this.scrollEl, event.clientX, event.clientY)
  }

  constructor(
    private readonly root: HTMLElement,
    private readonly scrollEl: HTMLElement = root,
  ) {
    const { signal } = this.listeners
    const doc = root.ownerDocument
    const win = doc.defaultView
    // PointerEvent.detail 在 Chromium 中恒为 0：pointerdown 只记设备类型，
    // 真正读取 event.detail（区分单击选区内按下与双击重选）在随后的 mousedown。
    root.addEventListener('pointerdown', this.onPointerDown, { signal })
    root.addEventListener('mousedown', this.onMouseDown, { signal })
    doc.addEventListener('pointermove', this.onMove, { capture: true, signal })
    doc.addEventListener('mousemove', this.onMove, { capture: true, signal })
    doc.addEventListener('pointerup', this.onUp, { capture: true, signal })
    doc.addEventListener('mouseup', this.onUp, { capture: true, signal })
    doc.addEventListener('pointercancel', this.endActive, { capture: true, signal })
    doc.addEventListener('dragstart', this.endActive, { capture: true, signal })
    win?.addEventListener('blur', this.endActive, { signal })
    scrollEl.addEventListener('scroll', this.onScroll, { capture: true, passive: true, signal })
    if (root !== scrollEl) {
      root.addEventListener('scroll', this.onScroll, { capture: true, passive: true, signal })
    }
  }

  dispose(): void {
    this.disposed = true
    this.listeners.abort()
    this.clear()
  }

  clear = (): void => {
    this.endActive()
    this.logical?.clear()
    this.lastPointerType = null
    this.dragScrolled = false
  }

  private readonly onUp = (): void => {
    // 最后一次滚动和松手可在同一帧到达。先交接并完成挂载，再冻结端点。
    if (this.active && this.logical && this.scrollEl.scrollTop !== this.lastScrollTop) {
      this.logical.flush()
      this.extendNow()
    }
    this.endActive()
  }

  private readonly endActive = (): void => {
    this.active = null
    this.startCaret = null
    if (this.edgeFrame) this.root.ownerDocument.defaultView?.cancelAnimationFrame(this.edgeFrame)
    this.edgeFrame = 0
  }

  /** 读取并消费最近一次手势是否发生过滚屏延伸选区，供 Reading 链接 click 防误跳。 */
  consumeDragScrolled(): boolean {
    const hit = this.dragScrolled
    this.dragScrolled = false
    return hit
  }

  /** 虚拟阅读视口完成新块挂载/重排后由宿主回调，使快速长滚下新进视口的块立即跟入选区。 */
  refresh(): void {
    if (this.disposed) return
    if (this.active) {
      this.lastScrollTop = this.scrollEl.scrollTop
      this.extendNow()
    } else this.logical?.refresh()
  }

  private readonly onPointerDown = (event: PointerEvent): void => {
    this.lastPointerType = event.pointerType
    if (event.pointerType !== 'mouse') this.active = null
  }

  private readonly onMouseDown = (event: MouseEvent): void => {
    this.dragScrolled = false
    if (event.button !== 0 || event.defaultPrevented) return
    if (this.lastPointerType !== null && this.lastPointerType !== 'mouse') return
    const target = event.target
    if (!(target instanceof Element) || !this.root.contains(target)) return
    if (insideNestedIsolatedHost(this.root, target)) return
    if (target.closest(READING_EXCLUDED_START_SELECTOR)) return
    if (isOnElementScrollbar(this.scrollEl, event.clientX, event.clientY)) return
    if (target instanceof HTMLElement && target !== this.scrollEl &&
        isOnElementScrollbar(target, event.clientX, event.clientY)) return
    const sel = this.root.ownerDocument.getSelection()
    if (event.detail <= 1 && !event.shiftKey && isPointInSelection(sel, event.clientX, event.clientY)) {
      this.active = null
      this.startCaret = null
      return
    }
    this.active = { x: event.clientX, y: event.clientY }
    this.lastScrollTop = this.scrollEl.scrollTop
    // <a href> 在 Chromium 中默认可拖拽，mousedown 时不会自动落原生 caret；
    // 提前记下起点文本偏移，供滚屏时补锚并阻止滚回松手误触发 click。
    const startCaret = caretFromPoint(this.root.ownerDocument, event.clientX, event.clientY)
    this.startCaret = startCaret && this.root.contains(startCaret.node) &&
      !insideNestedIsolatedHost(this.root, startCaret.node)
      ? startCaret
      : null
  }

  private readonly onMove = (event: MouseEvent): void => {
    if (!this.active) return
    if ((event.buttons & 1) === 0) {
      this.endActive()
      return
    }
    this.active = { x: event.clientX, y: event.clientY }
    if (this.logical?.active) {
      // 交接后鼠标默认动作会从已失效的 DOM 起点重新选字。
      if (event.type === 'mousemove') event.preventDefault()
      this.extendNow()
    }
    if (this.logical && !this.edgeFrame) this.scheduleEdgeScroll()
  }

  private scheduleEdgeScroll(): void {
    const win = this.root.ownerDocument.defaultView
    if (!win?.requestAnimationFrame || !this.active || !this.scrollEl.clientHeight) return
    const rect = this.scrollEl.getBoundingClientRect()
    const y = this.active.y
    const dy = y < rect.top + 16 ? y - rect.top - 16 : Math.max(0, y - rect.bottom + 16)
    if (!dy) return
    this.edgeFrame = win.requestAnimationFrame(() => {
      this.edgeFrame = 0
      if (!this.active) return
      const top = this.scrollEl.scrollTop
      this.scrollEl.scrollTop += Math.sign(dy) * Math.min(40, Math.ceil(Math.abs(dy)))
      if (this.scrollEl.scrollTop !== top) this.scheduleEdgeScroll()
    })
  }

  private readonly onScroll = (event: Event): void => {
    if (!this.active) return
    const target = event.target
    const relevant = target === this.scrollEl || target === this.root ||
      (target instanceof Node && this.root.contains(target) && !insideNestedIsolatedHost(this.root, target))
    if (!relevant) return
    this.dragScrolled = true
    if (this.pending) return
    this.pending = true
    queueMicrotask(() => {
      this.pending = false
      if (!this.disposed && this.active) this.extendNow()
    })
  }

  private extendNow(): void {
    const point = this.active
    if (!point || !this.root.isConnected) return
    const doc = this.root.ownerDocument
    const sel = doc.getSelection()
    if (!sel) return
    const clamped = clampPointToScrollableContent(this.scrollEl, point.x, point.y)
    const caret = caretFromPoint(doc, clamped.x, clamped.y)
    if (this.logical?.active) {
      if (caret && this.root.contains(caret.node)) this.logical.extend(caret)
      this.logical.refresh()
      this.dragScrolled = true
      return
    }
    // DOM 删除把 Range 迁到父容器并不意味着用户在该容器按下。
    if (sel.anchorNode === this.root || (this.startCaret && !this.root.contains(this.startCaret.node))) return
    if (sel.rangeCount === 0 || !sel.anchorNode || !this.root.contains(sel.anchorNode)) {
      const start = this.startCaret
      if (!start || !this.root.contains(start.node)) return
      try {
        sel.collapse(start.node, start.offset)
      } catch {
        return
      }
    }
    if (!sel.anchorNode || insideNestedIsolatedHost(this.root, sel.anchorNode)) return
    if (!caret || !this.root.contains(caret.node)) return
    if (insideNestedIsolatedHost(this.root, caret.node)) return
    const caretEl = caret.node instanceof Element ? caret.node : caret.node.parentElement
    if (caretEl?.closest(READING_EXCLUDED_CARET_SELECTOR)) return
    if (sel.focusNode === caret.node && sel.focusOffset === caret.offset) return
    try {
      sel.extend(caret.node, caret.offset)
      this.dragScrolled = true
    } catch {
      // 跨不可选节点边界或节点已瞬态卸载时静默跳过，等待下一次布局/滚动同步。
    }
  }
}
