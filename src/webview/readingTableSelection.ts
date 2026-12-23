import { readReadingTableCells, READING_TABLE_SELECTOR } from './readingTable'
import { READING_TABLE_HEADER_STUCK_CLASS } from './readingTableStickyHeader'
import {
  normalizeTableRegion, serializeTableRegionCells, TABLE_REGION_CLASSES, tableRegionCellClasses, type TableRegion,
} from './tableRegion'

const REGION_CLASSES = Object.values(TABLE_REGION_CLASSES)
const REGION_ACTIVE = 'vsidian-reading-table-region-active'

function inReadingMenu(target: EventTarget | null): boolean {
  return target instanceof Element && !!target.closest('[data-vsidian-body-menu="reading"]')
}

/** 阅读正文的格区只消费真实 GFM 表格。原生选字继续跟随鼠标，以便拖回首格
 *  或拖出表格时无缝恢复；跨格时暂不绘制原生高亮，松手才移除原生范围。 */
export class ReadingTableSelection {
  private readonly listeners = new AbortController()
  private anchor: { cell: HTMLTableCellElement; table: HTMLTableElement } | null = null
  private lastPoint: { x: number; y: number } | null = null
  private scrollPending = false
  private menuActive = false
  private selected: { table: HTMLTableElement; region: TableRegion } | null = null
  private painted: HTMLTableCellElement[] = []

  constructor(private readonly root: HTMLElement, private readonly sourceText: () => string) {
    const { signal } = this.listeners
    const doc = root.ownerDocument
    doc.addEventListener('pointerdown', this.onDown, { capture: true, signal })
    doc.addEventListener('mousemove', this.onMove, { capture: true, signal })
    doc.addEventListener('scroll', this.onScroll, { capture: true, passive: true, signal })
    doc.addEventListener('pointerup', this.onUp, { signal })
    doc.addEventListener('pointercancel', () => { if (this.anchor) this.clear() }, { signal })
    doc.addEventListener('selectionchange', this.onSelectionChange, { signal })
    // 宿主菜单会暂时移走 Webview 焦点；菜单的复制命令在还焦后才到达。
    root.addEventListener('contextmenu', event => {
      this.menuActive = !!this.selected && !this.anchor && !event.defaultPrevented
    }, { signal })
    // 控制器可能在上述监听之后接管菜单，且焦点可能来自 body，不一定有 root.focusout。
    doc.addEventListener('focusin', event => {
      if (this.menuActive && inReadingMenu(event.target)) this.menuActive = false
    }, { signal })
    doc.defaultView!.addEventListener('blur', () => { if (!this.menuActive) this.clear() }, { signal })
    doc.defaultView!.addEventListener('focus', () => { this.menuActive = false }, { signal })
    root.addEventListener('focusout', this.onFocusOut, { signal })
    root.addEventListener('dragstart', this.onDragStart, { signal })
    // 无原生选区时，VS Code 回发的 execCommand('copy') 以 body 为目标；
    // 菜单关闭后焦点也可能停在 body，Esc 必须与复制使用相同的归属判断。
    doc.addEventListener('keydown', this.onKeyDown, { signal })
    doc.addEventListener('copy', this.onCopy, { signal })
  }

  dispose(): void {
    this.listeners.abort()
    this.clear()
  }

  /** 仅暴露已经结束的拖选。菜单闭包保留当次表与坐标，后续 clear 不改写它们。 */
  menuSelection(): { table: HTMLTableElement; region: Readonly<TableRegion> } | null {
    return this.anchor ? null : this.selected
  }

  releaseWithin(block: HTMLElement): void {
    if (block.contains(this.anchor?.table ?? null) || block.contains(this.selected?.table ?? null)) this.clear()
  }

  clear = (): void => {
    this.menuActive = false
    this.anchor = null
    this.lastPoint = null
    this.clearPaint()
  }

  private clearPaint(): void {
    this.selected?.table.classList.remove(REGION_ACTIVE)
    this.selected = null
    this.clearCellPaint()
  }

  private clearCellPaint(): void {
    for (const cell of this.painted) cell.classList.remove(...REGION_CLASSES)
    this.painted = []
  }

  private readonly onDown = (event: PointerEvent): void => {
    if (event.button !== 0 || event.pointerType !== 'mouse' || inReadingMenu(event.target)) return
    this.clear()
    if (!(event.target instanceof Element) || !this.root.contains(event.target) ||
        event.target.closest('.vsidian-embed-card, .vsidian-reading-html, input, textarea, button, select')) return
    const cell = event.target.closest<HTMLTableCellElement>('td, th')
    const table = cell?.closest<HTMLTableElement>('table')
    if (cell && table?.matches(READING_TABLE_SELECTOR)) {
      this.anchor = { cell, table }
      this.lastPoint = { x: event.clientX, y: event.clientY }
    }
  }

  private updateAtTarget(target: EventTarget | null): void {
    if (!this.anchor) return
    const { cell, table } = this.anchor
    if (!(target instanceof Element) || !table.contains(target)) {
      this.clear()
      return
    }
    const end = target.closest<HTMLTableCellElement>('td, th')
    if (end?.closest('table') !== table) return
    if (end === cell) {
      this.clearPaint()
      return
    }
    const region = normalizeTableRegion({
      tableFrom: Number(table.dataset['vsidianTableFrom']),
      rowFrom: (cell.parentElement as HTMLTableRowElement).rowIndex,
      rowTo: (end.parentElement as HTMLTableRowElement).rowIndex,
      columnFrom: cell.cellIndex,
      columnTo: end.cellIndex,
    })
    const previous = this.selected?.region
    if (previous && previous.rowFrom === region.rowFrom && previous.rowTo === region.rowTo &&
        previous.columnFrom === region.columnFrom && previous.columnTo === region.columnTo) return
    this.clearCellPaint()
    this.selected = { table, region }
    // 扩缩矩形时仍是同一张表，不翻转原生选字的抑制状态。
    if (!previous) table.classList.add(REGION_ACTIVE)
    for (let r = region.rowFrom; r <= region.rowTo; r++) {
      const row = table.rows[r]!
      for (let c = region.columnFrom; c <= region.columnTo; c++) {
        const selected = row.cells[c]!
        selected.classList.add(...tableRegionCellClasses(region, r, c))
        this.painted.push(selected)
      }
    }
  }

  private readonly onMove = (event: MouseEvent): void => {
    if (!this.anchor || !(event.buttons & 1)) return
    this.lastPoint = { x: event.clientX, y: event.clientY }
    this.updateAtTarget(event.target)
  }

  private readonly onScroll = (event: Event): void => {
    if (!this.anchor || !this.lastPoint) return
    const doc = this.root.ownerDocument
    const target = event.target
    if (target !== doc && !(target instanceof Node && target.contains(this.anchor.table))) return
    if (this.scrollPending) return
    this.scrollPending = true
    // 等同步 scroll 监听（含 ReadingTableStickyHeader 刷新表头平移）全部落定后再命中。
    queueMicrotask(() => {
      this.scrollPending = false
      if (!this.anchor || !this.lastPoint) return
      const hit = this.hitOnScroll(doc, this.lastPoint.x, this.lastPoint.y, this.anchor.table)
      if (hit) this.updateAtTarget(hit)
    })
  }

  private hitOnScroll(doc: Document, x: number, y: number, table: HTMLTableElement): Element | null {
    if (typeof doc.elementsFromPoint === 'function') {
      const stack = doc.elementsFromPoint(x, y)
      // 冻结表头（thead.vsidian-reading-table-header-stuck）通过平移盖在表体上方，
      // 滚屏拖选穿透它取其下方的真实 tbody 单元格，避免终点被困在表头第 0 行。
      let stuckFallback: Element | null = null
      for (const el of stack) {
        if (!table.contains(el)) continue
        const cell = el.closest<HTMLTableCellElement>('td, th')
        if (!cell || cell.closest('table') !== table) continue
        if (cell.closest(`thead.${READING_TABLE_HEADER_STUCK_CLASS}`)) {
          stuckFallback ??= cell
          continue
        }
        return cell
      }
      if (stuckFallback) return stuckFallback
      return stack[0] ?? null
    }
    return typeof doc.elementFromPoint === 'function' ? doc.elementFromPoint(x, y) : null
  }

  private readonly onUp = (event: PointerEvent): void => {
    if (!this.anchor || event.pointerType !== 'mouse') return
    this.anchor = null
    this.lastPoint = null
    if (this.selected) this.root.ownerDocument.getSelection()?.removeAllRanges()
  }

  private readonly onDragStart = (event: DragEvent): void => {
    // 链接/图片的原生拖放会发送 pointercancel。只抑制表格手势起点的
    // 原生拖放，不拦普通点击、选中文本拖放或表外的链接拖放。
    if (event.target instanceof Element && this.anchor?.cell.contains(event.target) &&
        event.target.matches('a[href], img')) event.preventDefault()
  }

  private readonly onSelectionChange = (): void => {
    if (!this.anchor && this.selected && !this.root.ownerDocument.getSelection()?.isCollapsed) this.clear()
  }

  private readonly onFocusOut = (event: FocusEvent): void => {
    if (inReadingMenu(event.relatedTarget)) return
    if (this.menuActive && !event.relatedTarget) return
    if (!this.root.contains(event.relatedTarget as Node | null)) this.clear()
  }

  private ownsEvent(event: Event): boolean {
    if (!this.selected || event.defaultPrevented) return false
    const { table } = this.selected
    const doc = this.root.ownerDocument
    const ownsTarget = (target: EventTarget | null) => target === doc.body || target === this.root ||
      (event.type === 'copy' && inReadingMenu(target)) ||
      (target instanceof Element && table.contains(target) &&
        !target.closest('input, textarea, button, select, [contenteditable="true"], .vsidian-embed-card'))
    return ownsTarget(event.target) && ownsTarget(doc.activeElement)
  }

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    if (event.key === 'Escape' && this.ownsEvent(event)) {
      this.clear()
      event.preventDefault()
    }
  }

  private readonly onCopy = (event: ClipboardEvent): void => {
    if (!this.selected || !event.clipboardData || !this.ownsEvent(event)) return
    const { table, region } = this.selected
    const doc = this.root.ownerDocument
    // 不覆盖尚未来得及触发 selectionchange 的新选字。
    if (!this.anchor && !doc.getSelection()?.isCollapsed) return
    const rows = readReadingTableCells(table, this.sourceText())
      .slice(region.rowFrom, region.rowTo + 1).map(row => row.slice(region.columnFrom, region.columnTo + 1))
    event.clipboardData.setData('text/plain', serializeTableRegionCells(rows, 'reading'))
    event.preventDefault()
  }
}
