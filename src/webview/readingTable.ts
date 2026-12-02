import { READING_TABLE_LAYOUT_DEFAULT, type ReadingTableLayoutMode } from '../shared/settings'
import type { ReadingHorizontalScroll } from './readingHorizontalScroll'
import {
  effectiveColumnFloorPx, measureWidestSegment, TABLE_WEIGHT_PADDING_UNITS, type TableReadabilityInput,
} from './tableColumnWidth'
import {
  optimizeTableHeight, resolveTracksPx, tableMetricsSig, TABLE_OPT_TRACKED_TABLES,
  type CellWrapProfile, type HeightRowInput,
} from './tableHeightPlan'
import { READING_TABLE_CELL_SOURCE } from './readingMarkdown'
import { stripHtmlComments } from './htmlComment'

export const READING_TABLE_SELECTOR = 'table[data-vsidian-table-from]'

/** 按已渲染的格身份读取原文；markdown-it 自动填补的空格没有源码区间。 */
export function readReadingTableCells(table: HTMLTableElement, text: string): string[][] {
  return Array.from(table.rows, row => Array.from(row.cells, cell => {
    const range = cell.getAttribute(READING_TABLE_CELL_SOURCE)
    if (!range) return ''
    const [from, to] = range.split(':', 2).map(Number)
    return text.slice(from, to)
  }))
}

interface CachedReadingTablePlan {
  rows: HeightRowInput[]
  samples: number[]
  lastMetricsKey?: string
  lastWidthPcts?: number[]
}

interface ColumnPlan {
  group: HTMLTableColElement
  cols: HTMLTableColElement[]
  data: CachedReadingTablePlan
  metricsKey?: string
}

interface MountedTable {
  text: string
  plan?: ColumnPlan
}

const textEncoder = new TextEncoder()
const textDecoder = new TextDecoder()

/** V8 的长切片可能引用整篇文档；写入长寿命缓存前复制为独立字符串。 */
function detachString(s: string): string {
  return s.length >= 12 ? textDecoder.decode(textEncoder.encode(s)) : s
}

const readingTableLayoutStats = { parses: 0, optimizes: 0, planCacheHits: 0, widthCacheHits: 0, evictions: 0 }

/** 只读快照，供滚动路径做前后差分。 */
export function getReadingTableLayoutStats(): Readonly<typeof readingTableLayoutStats> {
  return { ...readingTableLayoutStats }
}

function writeWidths(cols: readonly HTMLTableColElement[], widthPcts: readonly number[]): void {
  cols.forEach((col, index) => {
    const width = `${widthPcts[index]}%`
    if (col.style.width !== width) col.style.width = width
  })
}

/** 折行复用 Live 列宽计划；单行将表格交给阅读视口底栏。 */
export class ReadingTableLayout {
  private readonly tables = new Map<HTMLTableElement, MountedTable>()
  private readonly planCache = new Map<string, CachedReadingTablePlan>()
  private readonly tokenCache = new Map<string, CellWrapProfile>()
  private readonly observer: ResizeObserver | undefined
  private lastDocText: string | null = null
  private mode: ReadingTableLayoutMode = READING_TABLE_LAYOUT_DEFAULT

  constructor(private readonly horizontalScroll: ReadingHorizontalScroll) {
    if (typeof ResizeObserver === 'function') {
      this.observer = new ResizeObserver(entries => {
        if (this.mode !== 'wrap') return
        for (const { target, contentRect } of entries) {
          const table = target as HTMLTableElement
          const plan = this.tables.get(table)?.plan
          if (plan && contentRect.width > 0) this.resize(table, plan, contentRect.width)
        }
      })
    }
  }

  setMode(mode: ReadingTableLayoutMode): void {
    if (this.mode === mode) return
    this.mode = mode
    for (const [table, model] of this.tables) {
      this.applyMode(table, model)
    }
  }

  setDocument(text: string): void {
    if (this.lastDocText !== text) this.planCache.clear()
    // JS 字符串按值比较。等值新串也更新引用，使后续挂载复用与阅读视图
    // 同一个字符串，而不是每个块都比较两个等值全文。
    this.lastDocText = text
  }

  mountWithin(block: HTMLElement, text: string): void {
    if (!this.observer) return
    this.setDocument(text)
    for (const table of block.querySelectorAll<HTMLTableElement>(READING_TABLE_SELECTOR)) {
      if (table.closest('.vsidian-reading-html')) continue
      const model = { text }
      this.tables.set(table, model)
      this.applyMode(table, model)
    }
  }

  releaseWithin(block: HTMLElement): void {
    if (!this.observer) return
    for (const table of block.querySelectorAll<HTMLTableElement>(READING_TABLE_SELECTOR)) {
      if (this.tables.delete(table)) {
        this.observer.unobserve(table)
        this.horizontalScroll.untrack(table)
      }
    }
  }

  dispose(): void {
    this.observer?.disconnect()
    for (const table of this.tables.keys()) this.horizontalScroll.untrack(table)
    this.tables.clear()
    this.planCache.clear()
    this.tokenCache.clear()
    this.lastDocText = null
  }

  private applyMode(table: HTMLTableElement, model: MountedTable): void {
    const wrap = this.mode === 'wrap'
    table.classList.toggle('vsidian-reading-table-planned', wrap)
    table.classList.toggle('vsidian-reading-table-single-line', !wrap)
    if (!wrap) {
      model.plan?.group.remove()
      this.observer!.unobserve(table)
      this.horizontalScroll.track(table, table)
      return
    }
    this.horizontalScroll.untrack(table)
    if (!model.plan) {
      const data = this.resolvePlan(table, model.text)
      if (!data) return
      const group = table.ownerDocument.createElement('colgroup')
      const cols = data.samples.map(() => table.ownerDocument.createElement('col'))
      if (data.lastWidthPcts?.length === cols.length) writeWidths(cols, data.lastWidthPcts)
      group.append(...cols)
      model.plan = { group, cols, data }
    }
    table.prepend(model.plan.group)
    // 折叠边框的内容盒宽度不能按声明宽度扣减，统一由 RO 提供。
    this.observer!.observe(table)
  }

  private resolvePlan(table: HTMLTableElement, text: string): CachedReadingTablePlan | undefined {
    if (!table.rows[0]?.cells.length) return
    const tableFrom = text === this.lastDocText ? table.getAttribute('data-vsidian-table-from') : null
    if (tableFrom) {
      const cached = this.planCache.get(tableFrom)
      if (cached) {
        this.planCache.delete(tableFrom)
        this.planCache.set(tableFrom, cached)
        readingTableLayoutStats.planCacheHits += 1
        return cached
      }
    }

    readingTableLayoutStats.parses += 1
    const rows = readReadingTableCells(table, text).map((cells, index) => ({
      header: index === 0,
      cells: cells.map(cell => detachString(stripHtmlComments(cell.trim()).trim())),
    }))
    const samples = rows[0]!.cells.map(() => 0)
    for (const { cells } of rows) {
      cells.forEach((cell, index) => {
        samples[index] = Math.max(samples[index]!, measureWidestSegment(cell))
      })
    }
    const data = { rows, samples }
    if (tableFrom) {
      this.planCache.set(tableFrom, data)
      if (this.planCache.size > TABLE_OPT_TRACKED_TABLES) {
        this.planCache.delete(this.planCache.keys().next().value!)
        readingTableLayoutStats.evictions += 1
      }
    }
    return data
  }

  private resize(table: HTMLTableElement, plan: ColumnPlan, availablePx: number): void {
    const firstCell = table.rows[0]?.cells[0]
    if (!firstCell) return
    const { cols, data } = plan
    const { rows, samples, lastMetricsKey, lastWidthPcts } = data
    const style = getComputedStyle(firstCell)
    // 阅读侧按三个全角字的字号估算内容下限；盒占位取当前 th 的实际样式。
    const readability: TableReadabilityInput = {
      availablePx,
      contentPx: 3 * parseFloat(style.fontSize),
      cellBoxPx: parseFloat(style.paddingLeft) + parseFloat(style.paddingRight) +
        parseFloat(style.borderLeftWidth) + parseFloat(style.borderRightWidth),
    }
    const key = tableMetricsSig(readability)
    if (key === plan.metricsKey) return
    plan.metricsKey = key
    if (lastMetricsKey === key && lastWidthPcts?.length === cols.length) {
      readingTableLayoutStats.widthCacheHits += 1
      writeWidths(cols, lastWidthPcts)
      return
    }

    readingTableLayoutStats.optimizes += 1
    const optimized = optimizeTableHeight({ rows, samples, readability }, { tokenCache: this.tokenCache })
    // 和 Live 一样，单列、超列数或超搜索预算仍走同一套轻量列宽分配。
    const widths = optimized.widthsPx ?? resolveTracksPx(
      samples.map(sample => sample + TABLE_WEIGHT_PADDING_UNITS),
      samples.map(() => effectiveColumnFloorPx(samples.length, readability)),
      availablePx,
    )
    const widthPcts = widths.map(width => 100 * width / availablePx)
    data.lastMetricsKey = key
    data.lastWidthPcts = widthPcts
    writeWidths(cols, widthPcts)
  }
}
