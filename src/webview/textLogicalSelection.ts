import type { ReadingDragScrollSelection } from './readingDragScrollSelection'
import { VirtualSelection, type DomCaret } from './virtualSelection'

interface Point { line: number; column: number }

/** 唯一坐标域为已装载的 LF 载荷；window 只含正文，gutter 是独立的兄弟树。 */
export class TextLogicalSelection extends VirtualSelection<Point> {
  constructor(root: HTMLElement, drag: ReadingDragScrollSelection,
    private readonly first: () => number, private readonly begin: () => number,
    private readonly lines: () => readonly string[], flush: () => void) {
    super(root, drag, flush)
  }

  protected compare(a: Point, b: Point): number {
    return a.line - b.line || a.column - b.column
  }

  protected read({ node, offset }: DomCaret): Point | null {
    if (!this.root.contains(node)) return null
    if (node === this.root) {
      if (offset < this.root.childNodes.length) return { line: this.first() + offset, column: 0 }
      return { line: this.first() + offset - 1, column: this.root.lastChild?.textContent?.length ?? 0 }
    }
    let row = node
    while (row.parentNode !== this.root) row = row.parentNode!
    const prefix = this.root.ownerDocument.createRange()
    prefix.selectNodeContents(row)
    prefix.setEnd(node, offset)
    return { line: this.first() + Array.prototype.indexOf.call(this.root.children, row), column: prefix.toString().length }
  }

  protected clip(point: Point, edge: 'start' | 'end'): DomCaret | null {
    const last = this.root.childElementCount - 1
    const index = point.line - this.first()
    if (last < 0 || (edge === 'start' ? index > last : index < 0)) return null
    const row = this.root.children[Math.min(last, Math.max(0, index))]
    let column = index < 0 ? 0 : index > last ? row.textContent!.length : point.column
    const walker = row.ownerDocument.createTreeWalker(row, NodeFilter.SHOW_TEXT)
    for (let text = walker.nextNode() as Text | null; text; text = walker.nextNode() as Text | null) {
      if (column <= text.length) return { node: text, offset: column }
      column -= text.length
    }
    return { node: row, offset: row.childNodes.length }
  }

  protected serialize(from: Point, to: Point) {
    const lines = this.lines().slice(from.line - this.begin(), to.line - this.begin() + 1)
    lines[lines.length - 1] = lines[lines.length - 1].slice(0, to.column)
    lines[0] = lines[0].slice(from.column)
    return { text: lines.join('\n') }
  }

  /** token 只改 span，不启用逻辑复制。按绝对行列还原被替换文本节点上的短选。 */
  recolor(update: () => void): void {
    const native = this.active ? null : this.nativePoints()
    update()
    if (native) {
      this.project(native)
      if (this.drag.start && !this.root.contains(this.drag.start.node)) this.drag.releaseStart()
    } else this.refresh()
  }
}
