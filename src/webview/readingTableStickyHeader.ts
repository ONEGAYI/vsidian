import { READING_TABLE_STICKY_HEADER_DEFAULT } from '../shared/settings'
import { READING_TABLE_SELECTOR } from './readingTable'
import { READING_CLASS_NAMES } from './readingView'

export const READING_TABLE_HEADER_STUCK_CLASS = 'vsidian-reading-table-header-stuck'
/** 冻结表头至少为表体保留的可读视口高度，避免高表头占满视口遮挡正文。 */
export const MIN_STICKY_TABLE_BODY_VIEWPORT_PX = 48

interface StickyTableHeaderGeometry {
  viewportTop: number
  viewportBottom: number
  tableTop: number
  tableBottom: number
  naturalHeaderTop: number
  headerHeight: number
  hasBodyRows: boolean
}

export function computeStickyTableHeaderOffset(input: StickyTableHeaderGeometry): { active: boolean; offsetPx: number } {
  const { viewportTop, viewportBottom, tableTop, tableBottom, naturalHeaderTop, headerHeight, hasBodyRows } = input
  const viewportHeight = viewportBottom - viewportTop
  if (!hasBodyRows || headerHeight <= 0 || viewportHeight <= 0 ||
      viewportHeight - headerHeight < MIN_STICKY_TABLE_BODY_VIEWPORT_PX ||
      tableBottom <= viewportTop || tableTop >= viewportBottom) {
    return { active: false, offsetPx: 0 }
  }
  // 向下取整，不能把横滚表格的 scrollHeight 撑高一像素。
  const maxOffset = Math.floor(tableBottom - naturalHeaderTop - headerHeight)
  const desired = viewportTop - naturalHeaderTop
  if (maxOffset < 1 || desired < 0.5) return { active: false, offsetPx: 0 }
  return { active: true, offsetPx: Math.min(maxOffset, desired) }
}

interface MountedHeader {
  thead: HTMLTableSectionElement
  currentOffset: number
}

/** 平移原表头，横滚裁切、列宽与矩形选区都继续由同一张表负责。 */
export class ReadingTableStickyHeader {
  private readonly tables = new Map<HTMLTableElement, MountedHeader>()
  private readonly observer: ResizeObserver | undefined
  private enabled: boolean = READING_TABLE_STICKY_HEADER_DEFAULT
  private disposed = false
  private readonly onScroll = () => this.refresh()

  constructor(private readonly viewport: HTMLElement) {
    if (this.enabled) viewport.addEventListener('scroll', this.onScroll, { passive: true })
    if (typeof ResizeObserver === 'function') {
      this.observer = new ResizeObserver(() => this.refresh())
      this.observer.observe(viewport)
    }
  }

  /** 仅从关闭切到开启并触发同步刷新时返回 true。 */
  setEnabled(enabled: boolean): boolean {
    if (this.disposed || this.enabled === enabled) return false
    this.enabled = enabled
    if (enabled) {
      this.viewport.addEventListener('scroll', this.onScroll, { passive: true })
      this.refresh()
      return true
    }
    this.viewport.removeEventListener('scroll', this.onScroll)
    for (const model of this.tables.values()) this.setOffset(model, 0)
    return false
  }

  mountWithin(block: HTMLElement): void {
    if (this.disposed) return
    const tables = block.matches(READING_TABLE_SELECTOR)
      ? [block as HTMLTableElement]
      : block.querySelectorAll<HTMLTableElement>(READING_TABLE_SELECTOR)
    for (const table of tables) {
      if (this.tables.has(table) || table.closest(`.${READING_CLASS_NAMES.html}`)) continue
      const readingView = table.closest(`.${READING_CLASS_NAMES.view}`)
      if (readingView && readingView !== this.viewport) continue
      if (!table.tHead || !table.tBodies[0]?.rows.length) continue
      // 虚拟块在插入 DOM 之前登记，插入后由 ResizeObserver 或同步刷新接手。
      this.tables.set(table, { thead: table.tHead, currentOffset: 0 })
      this.observer?.observe(table)
    }
  }

  releaseWithin(block: HTMLElement): void {
    if (this.disposed) return
    for (const [table, model] of this.tables) {
      if (!block.contains(table)) continue
      this.setOffset(model, 0)
      this.observer?.unobserve(table)
      this.tables.delete(table)
    }
  }

  refresh(): void {
    if (this.disposed || !this.enabled || this.tables.size === 0) return
    const { top: viewportTop, bottom: viewportBottom } = this.viewport.getBoundingClientRect()
    const updates: Array<{ model: MountedHeader; offsetPx: number }> = []
    for (const [table, model] of this.tables) {
      let offsetPx = 0
      if (viewportBottom > viewportTop && this.viewport.contains(table)) {
        const { top: tableTop, bottom: tableBottom } = table.getBoundingClientRect()
        if (tableBottom > viewportTop && tableTop < viewportBottom) {
          const rect = model.thead.getBoundingClientRect()
          offsetPx = computeStickyTableHeaderOffset({
            viewportTop, viewportBottom, tableTop, tableBottom,
            // rect 已包含上一次平移；从自然坐标重算才能在连续滚动中稳定贴顶。
            naturalHeaderTop: rect.top - model.currentOffset,
            headerHeight: rect.height,
            hasBodyRows: !!table.tBodies[0]?.rows.length,
          }).offsetPx
        }
      }
      if (offsetPx !== model.currentOffset) updates.push({ model, offsetPx })
    }
    // 同一 scroll 事件中先读后写；不等下一帧，也不逐表交错读写布局。
    for (const { model, offsetPx } of updates) this.setOffset(model, offsetPx)
  }

  dispose(): void {
    if (this.disposed) return
    this.setEnabled(false)
    this.observer?.disconnect()
    this.tables.clear()
    this.disposed = true
  }

  private setOffset(model: MountedHeader, offsetPx: number): void {
    if (offsetPx === model.currentOffset) return
    model.currentOffset = offsetPx
    model.thead.style.transform = offsetPx > 0 ? `translate3d(0, ${offsetPx}px, 0)` : ''
    model.thead.classList.toggle(READING_TABLE_HEADER_STUCK_CLASS, offsetPx > 0)
  }
}
