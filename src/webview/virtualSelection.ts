import type { ReadingDragScrollSelection } from './readingDragScrollSelection'

export interface DomCaret { node: Node; offset: number }
export interface CopyContent { text: string; html?: string }

const controls = 'input, textarea, select, button, [contenteditable="true"], .cm-editor'

/**
 * 只有回收命中原生范围才接管。接管后唯一真值是有方向的两个值坐标；
 * 浏览器的 Range 仅绘制当前窗口交集，同时保留原生右键复制入口。
 * 不保存已卸载的节点、Range 或跨窗口的逐字映射。
 */
export abstract class VirtualSelection<P> {
  private range?: { anchor: P; head: P }
  private events?: AbortController
  private projection?: Range

  constructor(
    protected readonly root: HTMLElement,
    protected readonly drag: ReadingDragScrollSelection,
    readonly flush: () => void,
  ) {
    drag.logical = this
  }

  protected abstract read(caret: DomCaret, anchor?: P): P | null
  protected abstract clip(point: P, edge: 'start' | 'end'): DomCaret | null
  protected abstract compare(a: P, b: P): number
  protected abstract serialize(from: P, to: P): CopyContent

  get active(): boolean { return !!this.range }

  protected ownsMenu(_target: EventTarget | null): boolean { return false }

  protected orderedPoints(): { from: P; to: P } | null {
    const points = this.range ?? this.nativePoints()
    if (!points) return null
    const { anchor, head } = points
    const order = this.compare(anchor, head)
    if (!order) return null
    return order < 0 ? { from: anchor, to: head } : { from: head, to: anchor }
  }

  protected nativePoints(): { anchor: P; head: P } | null {
    const sel = this.root.ownerDocument.getSelection()
    if (!sel?.anchorNode || !sel.focusNode ||
        !this.root.contains(sel.anchorNode) || !this.root.contains(sel.focusNode)) return null
    const anchor = this.read({ node: sel.anchorNode, offset: sel.anchorOffset })
    if (!anchor) return null
    const head = this.read({ node: sel.focusNode, offset: sel.focusOffset }, anchor)
    return head ? { anchor, head } : null
  }

  beforeRecycle(leaving: readonly HTMLElement[]): void {
    if (this.range) return // 绝不能从局部投影反推逻辑范围
    const doc = this.root.ownerDocument
    const sel = doc.getSelection()
    if (!sel) return
    const start = this.drag.start
    let captured: { anchor: P; head: P } | null = null
    if (sel.rangeCount && (!sel.isCollapsed || this.drag.dragging)) {
      const range = sel.getRangeAt(0)
      if (leaving.some(el => range.intersectsNode(el))) captured = this.nativePoints()
    }
    // 单帧跳过整个窗口时指针下方仍可能只有 spacer，链接甚至还没有原生 caret。
    if (!captured && start && leaving.some(el => el.contains(start.node))) {
      const anchor = this.read(start)
      if (anchor) captured = { anchor, head: anchor }
    }
    if (!captured) return
    this.activate(captured)
  }

  protected activate(captured: { anchor: P; head: P }): void {
    const doc = this.root.ownerDocument
    this.events?.abort()
    this.range = captured
    this.drag.releaseStart()
    doc.getSelection()?.removeAllRanges()
    this.events = new AbortController()
    const { signal } = this.events
    doc.addEventListener('copy', this.onCopy, { signal })
    doc.addEventListener('selectionchange', this.onSelectionChange, { signal })
    doc.addEventListener('pointerdown', this.onDown, { capture: true, signal })
    doc.addEventListener('keydown', this.onKey, { capture: true, signal })
  }

  extend(caret: DomCaret): void {
    if (!this.range) return
    const head = this.read(caret, this.range.anchor)
    if (head) this.range.head = head
  }

  /** 同一原生投影既是绘制层也是系统剪贴板菜单的可用性依据。 */
  protected project({ anchor, head }: { anchor: P; head: P }): void {
    const sel = this.root.ownerDocument.getSelection()
    if (!sel) return
    const reverse = this.compare(anchor, head) > 0
    const from = this.clip(reverse ? head : anchor, 'start')
    const to = this.clip(reverse ? anchor : head, 'end')
    if (!from || !to) {
      if (this.projection && sel.rangeCount && this.root.contains(sel.anchorNode)) sel.removeAllRanges()
      this.projection = undefined
      return
    }
    const [a, b] = reverse ? [to, from] : [from, to]
    if (sel.anchorNode !== a.node || sel.anchorOffset !== a.offset ||
        sel.focusNode !== b.node || sel.focusOffset !== b.offset) {
      sel.setBaseAndExtent(a.node, a.offset, b.node, b.offset)
    }
    this.projection = this.range && sel.rangeCount ? sel.getRangeAt(0) : undefined
  }

  refresh(): void {
    if (this.range) this.project(this.range)
  }

  paint(): { visibleRects: number } | undefined {
    if (!this.range) return undefined
    const rects = this.projection?.getClientRects?.() ?? []
    const viewport = this.drag.viewportEl.getBoundingClientRect()
    return { visibleRects: Array.from(rects).filter(r => r.width > 0 && r.height > 0 &&
      r.bottom > viewport.top && r.top < viewport.bottom && r.right > viewport.left && r.left < viewport.right).length }
  }

  clear(): void {
    this.events?.abort()
    this.events = undefined
    this.range = undefined
    const sel = this.root.ownerDocument.getSelection()
    if (this.projection && sel?.rangeCount && sel.getRangeAt(0) === this.projection) sel.removeAllRanges()
    this.projection = undefined
  }

  dispose(): void {
    this.drag.clear()
    this.drag.logical = undefined
  }

  private readonly onDown = (event: PointerEvent): void => {
    if (event.button === 0 && !this.ownsMenu(event.target) && !this.drag.onScrollbar(event)) this.clear()
  }

  private readonly onKey = (event: KeyboardEvent): void => {
    if (event.key === 'Escape' && !this.ownsMenu(event.target)) this.drag.clear()
  }

  private readonly onSelectionChange = (): void => {
    if (this.drag.dragging) {
      this.refresh()
      return
    }
    const sel = this.root.ownerDocument.getSelection()
    const current = sel?.rangeCount ? sel.getRangeAt(0) : undefined
    // 菜单按钮聚焦可能生成自己的折叠 caret。仍以逻辑端点为准，屏外不留菜单投影。
    if (current !== this.projection && this.ownsMenu(this.root.ownerDocument.activeElement)) {
      if (this.projection) this.refresh()
      else sel?.removeAllRanges()
      return
    }
    if (current !== this.projection) this.clear()
  }

  private readonly onCopy = (event: ClipboardEvent): void => {
    if (!this.range || !event.clipboardData || event.defaultPrevented) return
    const doc = this.root.ownerDocument
    const sel = doc.getSelection()
    if ((sel?.rangeCount ? sel.getRangeAt(0) : undefined) !== this.projection && !this.ownsMenu(doc.activeElement)) return
    const target = event.target
    if (target instanceof Element && target !== doc.body && target !== doc.documentElement && !this.ownsMenu(target)) {
      if (!this.root.contains(target) && !target.contains(this.root)) return
      const control = target.closest(controls)
      if (control && !control.contains(this.root)) return
      const nested = target.closest('.vsidian-embed-card, .vsidian-hover-popup')
      if (nested && nested !== this.root && this.root.contains(nested)) return
    }
    const active = doc.activeElement
    if (active instanceof Element && active !== doc.body && active !== doc.documentElement && !this.ownsMenu(active)) {
      const control = active.closest(controls)
      if (control && !control.contains(this.root)) return
      const nested = active.closest('.vsidian-embed-card, .vsidian-hover-popup')
      if (nested && nested !== this.root && this.root.contains(nested)) return
    }
    const points = this.orderedPoints()
    if (!points) return
    const data = this.serialize(points.from, points.to)
    event.clipboardData.setData('text/plain', data.text)
    if (data.html !== undefined) event.clipboardData.setData('text/html', data.html)
    event.preventDefault()
  }
}
