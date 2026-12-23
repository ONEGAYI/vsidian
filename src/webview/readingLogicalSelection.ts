import type { ReadingBlock } from './readingBlocks'
import type { ReadingDragScrollSelection } from './readingDragScrollSelection'
import { readingCaret, readingOffset, serializeReadingSelection, type ReadingVisibility } from './readingSelectionSerialize'
import { VirtualSelection, type DomCaret } from './virtualSelection'
import { readingBlockKey } from './readingViewport'

const ACTIVE = 'vsidian-reading-logical-selection'

function selectionKey(el: HTMLElement): number {
  return Number(el.dataset.vsidianFootnoteKey ?? el.dataset.vsidianSrcStart)
}

interface Point { version: number; srcStart: number; offset: number }

/** 块序列只含可见块。每次换文档或有效折叠失效，绝不借用模式定位锚点。 */
export class ReadingLogicalSelection extends VirtualSelection<Point> {
  private version = 0

  constructor(root: HTMLElement, drag: ReadingDragScrollSelection,
    private readonly blocks: () => readonly ReadingBlock[],
    private readonly visibility: () => ReadingVisibility, flush: () => void) {
    super(root, drag, flush)
  }

  override beforeRecycle(leaving: readonly HTMLElement[]): void {
    if (this.active) return
    // 表格矩形格区活跃时由 ReadingTableSelection 持有，离屏按表格契约清除，不劫持为线性逻辑选区。
    if (this.root.querySelector('.vsidian-reading-table-region-active')) return
    super.beforeRecycle(leaving)
  }

  protected override activate(points: { anchor: Point; head: Point }): void {
    super.activate(points)
    this.root.classList.add(ACTIVE)
  }

  protected override ownsMenu(target: EventTarget | null): boolean {
    return target instanceof Element && !!target.closest('[data-vsidian-body-menu="reading"]') &&
      !this.root.closest('.vsidian-embed-card, .vsidian-hover-popup')
  }

  /** 仅捕获值坐标，不把窗口内的原生投影误作完整选区，不在打开菜单时序列化。 */
  captureCopy() {
    if (!this.active && this.root.ownerDocument.getSelection()?.isCollapsed) return null
    const points = this.orderedPoints()
    if (!points) return null
    const blocks = this.blocks()
    const visibility = this.visibility()
    return () => serializeReadingSelection(blocks, points.from, points.to, visibility)
  }

  selectAll(): void {
    const blocks = this.blocks()
    const first = blocks[0], last = blocks.at(-1)
    if (!first || !last) return
    this.activate({
      anchor: { version: this.version, srcStart: readingBlockKey(first), offset: 0 },
      head: { version: this.version, srcStart: readingBlockKey(last), offset: Infinity },
    })
    this.refresh()
  }

  override clear(): void {
    if (this.active) this.root.classList.remove(ACTIVE)
    super.clear()
  }

  invalidate(): void {
    this.version++
    this.drag.clear()
  }

  protected compare(a: Point, b: Point): number {
    return a.srcStart - b.srcStart || a.offset - b.offset
  }

  protected read(caret: DomCaret, anchor?: Point): Point | null {
    let el = caret.node instanceof Element ? caret.node : caret.node.parentElement
    if (!el) return null
    const nestedCard = el.closest('.vsidian-embed-card')
    if (nestedCard && nestedCard !== this.root && this.root.contains(nestedCard)) {
      // 嵌套子卡内起选属于子文档。从当前文档扫入子卡则按方向吸附到最外层引用边界，
      // 不能用子卡当前装载的文字或 UI 长度计算偏移。
      if (!anchor) return null
      let host: Element | null = null
      for (let p: Element | null = el; p && p !== this.root; p = p.parentElement) {
        if (p.hasAttribute('data-vsidian-embed-inner')) host = p
      }
      if (!host) return null
      const before = this.read({ node: host, offset: 0 })
      if (!before || this.compare(anchor, before) > 0) return before
      return this.read({ node: host, offset: host.childNodes.length })
    }
    const nestedPopup = el.closest('.vsidian-hover-popup')
    if ((nestedPopup && nestedPopup !== this.root && this.root.contains(nestedPopup)) ||
        el.closest('input, textarea, button, select')) return null
    if (el === this.root) {
      // selectNode / 三击可在块间落下边界；只在交接前解释，绝不在回收后拿它续选。
      const nodes = [...this.root.childNodes]
      const isBlock = (n: Node): n is HTMLElement => n instanceof HTMLElement && n.hasAttribute('data-vsidian-src-start')
      const next = nodes.slice(caret.offset).find(isBlock)
      const block = next ?? nodes.reverse().find(isBlock)
      if (!block) return null
      el = block
      caret = { node: block, offset: next ? 0 : block.childNodes.length }
    }
    while (el && el.parentElement !== this.root) el = el.parentElement
    if (!(el instanceof HTMLElement) || !el.hasAttribute('data-vsidian-src-start')) return null
    const offset = readingOffset(el, caret)
    return offset === null ? null : { version: this.version, srcStart: selectionKey(el), offset }
  }

  protected clip(point: Point, edge: 'start' | 'end'): DomCaret | null {
    if (point.version !== this.version) return null
    const forward = edge === 'start'
    // 仅扫描当前连续挂载窗，不保留任何屏外节点。
    const children = this.root.children
    for (let i = 0; i < children.length; i++) {
      const el = children[forward ? i : children.length - 1 - i] as HTMLElement
      if (!el.hasAttribute('data-vsidian-src-start')) continue
      const start = selectionKey(el)
      if (start === point.srcStart) return readingCaret(el, point.offset)
      if (forward ? start > point.srcStart : start < point.srcStart) return readingCaret(el, forward ? 0 : Infinity)
    }
    return null
  }

  protected serialize(from: Point, to: Point) {
    return serializeReadingSelection(this.blocks(), from, to, this.visibility())
  }
}
