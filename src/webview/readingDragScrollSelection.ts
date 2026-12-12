// Reading 与只读引用视图的拖选静止滚屏跟随控制器：
//
// Chromium 原生文本选择在按住鼠标左键不动仅滚动时不会更新 Selection，直到
// 下一次 mousemove 才刷新。本模块保持原生 Selection 锚点不变，在滚动与虚拟
// 视口新块挂载后经 caretPositionFromPoint（兼容回退 caretRangeFromPoint，
// 覆盖 VSCode 1.82 / Chromium 114 下界）与 Selection.extend 实时延伸选区，
// 同时排除滚动条轨道、嵌套嵌入卡与已有选区内部的单击按下，并向上层暴露
// consumeDragScrolled 供链接点击防误跳。
import { READING_CLASS_NAMES } from './readingView'

const READING_EXCLUDED_START_SELECTOR = 'input, textarea, button, select, option, summary, [contenteditable="true"]'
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

function caretFromPoint(doc: Document, x: number, y: number): { node: Node; offset: number } | null {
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
  private startCaret: { node: Node; offset: number } | null = null
  private lastPointerType: string | null = null
  private dragScrolled = false
  private pending = false
  private disposed = false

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
    doc.addEventListener('pointerup', this.endActive, { capture: true, signal })
    doc.addEventListener('mouseup', this.endActive, { capture: true, signal })
    doc.addEventListener('pointercancel', this.endActive, { capture: true, signal })
    doc.addEventListener('dragstart', this.endActive, { capture: true, signal })
    win?.addEventListener('blur', this.clear, { signal })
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
    this.active = null
    this.startCaret = null
    this.lastPointerType = null
    this.dragScrolled = false
  }

  private readonly endActive = (): void => {
    this.active = null
    this.startCaret = null
  }

  /** 读取并消费最近一次手势是否发生过滚屏延伸选区，供 Reading 链接 click 防误跳。 */
  consumeDragScrolled(): boolean {
    const hit = this.dragScrolled
    this.dragScrolled = false
    return hit
  }

  /** 虚拟阅读视口完成新块挂载/重排后由宿主回调，使快速长滚下新进视口的块立即跟入选区。 */
  refresh(): void {
    if (this.disposed || !this.active) return
    this.extendNow()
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
      this.active = null
      return
    }
    this.active = { x: event.clientX, y: event.clientY }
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
    const clamped = clampPointToScrollableContent(this.scrollEl, point.x, point.y)
    const caret = caretFromPoint(doc, clamped.x, clamped.y)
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
