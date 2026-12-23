import type { EditorState } from '@codemirror/state'
import { escapeHtml } from '../shared/escapeHtml'
import { decodeCellView } from '../shared/tableCellEmbed'
import { parseTableDelimiter, tableRowCellsForColumns, type TableAlign } from '../shared/tableCells'
import type { ActionSet, LiveMenuInput, MenuAction, MenuServices, ReadingMenuInput } from './contextActions'
import { stripHtmlComments } from './htmlComment'
import { LIVE_CLASS_NAMES, liveDecorationsField } from './liveDecorations'
import { createMarkdownRenderer } from './readingMarkdown'
import { serializeReadingElement } from './readingSelectionSerialize'
import { readReadingTableCells, READING_TABLE_SELECTOR } from './readingTable'
import { editableGridCellAt, tableRowsAt } from './tableEditing'
import { serializeTableRegionCells, type TableRegion } from './tableRegion'
import { tableRegionField } from './tableRegionField'

type Region = Partial<Pick<TableRegion, 'rowFrom' | 'rowTo' | 'columnFrom' | 'columnTo'>>
interface Slice {
  /** 是否包含原表头。仅 Markdown 输出会把纯数据选区的首行升为表头。 */
  header: boolean
  alignments(): (TableAlign | null)[]
  source(): string[][]
  display(): Cell[][]
}
type ReadCells = (region?: Region) => Slice
interface Hit {
  element?: Element
  read: ReadCells
  row: number
  column: number
}

function readingCells(table: HTMLTableElement, source: string): ReadCells {
  return (region = {}) => ({
    header: !region.rowFrom,
    // 读取 markdown-it 生成的表头声明，不用主题或用户片段的计算样式。
    alignments: () => Array.from(table.rows[0]!.cells, cell => {
      const align = cell.style.textAlign
      return align === 'left' || align === 'right' || align === 'center' ? align : null
    }),
    source: () => readReadingTableCells(table, source)
      .slice(region.rowFrom, end(region.rowTo))
      .map(row => row.slice(region.columnFrom, end(region.columnTo))),
    // 已挂载格的引用式链接等依赖全文解析结果；只读命令涉及的格，不能重解孤立源码。
    display: () => {
      const result: Cell[][] = []
      for (let r = region.rowFrom ?? 0; r < (end(region.rowTo) ?? table.rows.length); r++) {
        const row = table.rows[r]!
        const cells: Cell[] = []
        for (let c = region.columnFrom ?? 0; c < (end(region.columnTo) ?? row.cells.length); c++) {
          cells.push(serializeReadingElement(row.cells[c]!, true))
        }
        result.push(cells)
      }
      return result
    },
  })
}

function end(inclusive: number | undefined): number | undefined {
  return inclusive === undefined ? undefined : inclusive + 1
}

/** 先捕获不可变的 CM 状态，再按命令需要读取源格。不能只遍历当前挂载的行。 */
function liveCells(state: EditorState, pos: number, columns: number): ReadCells {
  function read(region: Region) {
    const rows = tableRowsAt(state, pos, state.field(liveDecorationsField).tree)
    if (!rows) return []
    const result: string[][] = []
    for (const row of rows.filter(r => r.kind !== 'delimiter').slice(region.rowFrom, end(region.rowTo))) {
      const line = state.doc.lineAt(row.lineFrom)
      const cells = tableRowCellsForColumns(line.text, line.from, columns, row.prefixLen)
      if (!cells) return []
      result.push(cells.slice(region.columnFrom, end(region.columnTo))
        .map(cell => line.text.slice(cell.from - line.from, cell.to - line.from)))
    }
    return result
  }
  return (region = {}) => ({
    header: !region.rowFrom,
    alignments: () => {
      const delimiter = tableRowsAt(state, pos, state.field(liveDecorationsField).tree)?.[1]
      return delimiter ? parseTableDelimiter(state.doc.lineAt(delimiter.lineFrom).text, delimiter.prefixLen) ?? [] : []
    },
    source: () => read(region),
    display: () => read(region).map(row => row.map(displayCell)),
  })
}

export function readingTableActions({ root, target, source, tableSelection, services }: ReadingMenuInput): ActionSet | null {
  const selected = tableSelection.menuSelection()
  const cell = target.closest<HTMLTableCellElement>('th,td')
  const table = cell?.closest('table')
  const hit = cell && table?.matches(READING_TABLE_SELECTOR) && root.contains(table) &&
    !target.closest('.vsidian-embed-card, .vsidian-reading-html')
    ? { element: cell, read: readingCells(table, source), row: (cell.parentElement as HTMLTableRowElement).rowIndex,
      column: cell.cellIndex } : null
  return tableActions(services, 'reading', hit, selected && readingCells(selected.table, source)(selected.region))
}

export function liveTableActions({ view, target, snapshot, services }: LiveMenuInput): ActionSet | null {
  if (snapshot.renderedSelectionAtOpen) return null
  const { state } = view
  const region = state.field(tableRegionField, false)
  const active = region && editableGridCellAt(state, region.tableFrom)
  const table = snapshot.table
  const hit = table && table.rowIndex != null && table.columnIndex != null && editableGridCellAt(state, table.pos)
    ? { element: target.closest('.' + LIVE_CLASS_NAMES.tableGridCell) ?? undefined,
      read: liveCells(state, table.pos, table.columnCount), row: table.rowIndex, column: table.columnIndex } : null
  return tableActions(services, 'gfm', hit, region && active
    ? liveCells(state, region.tableFrom, active.cells.length)(region) : null)
}

interface Cell { text: string; html: string }
let renderer: ReturnType<typeof createMarkdownRenderer> | undefined

/** 从本篇源码恢复格内可见文字。用惰性文档与阅读选区的白名单，避免加载图片、复制嵌入正文。 */
function displayCell(raw: string): Cell {
  const source = stripHtmlComments(raw.trim())
  if (!/[\\*`_~\[<&$=]/.test(source)) return { text: source, html: escapeHtml(source) }
  const el = document.createElement('template').content.ownerDocument.createElement('span')
  renderer ??= createMarkdownRenderer()
  const text = source.includes('\\|') ? decodeCellView(source).text : source
  el.innerHTML = renderer.renderInline(text, { vsidianTableCell: true })
  return serializeReadingElement(el)
}

function separated(rows: Cell[][], csv: boolean): string {
  return rows.map(row => row.map(({ text }) => {
    const quote = csv ? /[,"\r\n]/.test(text) : /[\t\r\n]|^"/.test(text)
    return quote ? '"' + text.replaceAll('"', '""') + '"' : text
  }).join(csv ? ',' : '\t')).join('\n')
}

function richTable(rows: Cell[][], header: boolean): string {
  const rowHtml = (row: Cell[], tag: 'th' | 'td') =>
    '<tr>' + row.map(cell => '<' + tag + '>' + cell.html + '</' + tag + '>').join('') + '</tr>'
  const head = header ? '<thead>' + rowHtml(rows[0]!, 'th') + '</thead>' : ''
  return '<table>' + head + '<tbody>' +
    rows.slice(header ? 1 : 0).map(row => rowHtml(row, 'td')).join('') + '</tbody></table>'
}

/** 文件导出始终使用右键命中整表；与复制共用格式规则，不经过剪贴板。 */
function exportMenu(whole: Slice, format: 'reading' | 'gfm', save: NonNullable<MenuServices['exportTable']>): MenuAction {
  const options = [['exportCsv', 'csv'], ['exportTsv', 'tsv'], ['exportTableMarkdown', 'md']] as const
  return {
    command: 'exportTable', labelKey: 'contextMenu.exportTable', iconKey: 'table', scope: 'table',
    children: options.map(([command, type]): MenuAction => ({
      command, labelKey: `contextMenu.${command}`, scope: 'table',
      run: () => {
        if (type === 'md') {
          const rows = whole.source()
          if (rows.length) save(type, serializeTableRegionCells(rows, format, whole.alignments()))
        } else {
          const rows = whole.display()
          if (rows.length) save(type, separated(rows, type === 'csv'))
        }
      },
    })),
  }
}

function tableActions(services: MenuServices, format: 'reading' | 'gfm', hit: Hit | null,
  selected: Slice | null): ActionSet | null {
  const whole = hit?.read()
  const target = selected ?? whole
  if (!target) return null
  const more: MenuAction[] = []
  const action = (command: string, labelKey: MenuAction['labelKey'], scope: MenuAction['scope'], run: () => void): MenuAction =>
    ({ command, labelKey, iconKey: 'copy', scope, run })
  const markdown = (slice: Slice) => {
    const rows = slice.source()
    if (rows.length) services.copy(serializeTableRegionCells(rows, format))
  }
  const copyAs = (slice: Slice, type: 'plain' | 'rich' | 'csv' | 'cell' = 'plain') => {
    const values = slice.display()
    if (!values.length) return
    if (type === 'cell') services.copy(values[0]![0]!.text)
    else if (type === 'rich') services.copy(separated(values, false), richTable(values, slice.header))
    else services.copy(separated(values, type === 'csv'))
  }
  let primary: MenuAction | undefined
  if (selected) {
    primary = { ...action('copy', 'contextMenu.copy', 'selection', () => markdown(selected)), hint: 'Ctrl+C' }
    more.push(action('copyMarkdown', 'contextMenu.copySelectedMarkdown', 'selection', () => markdown(selected)))
  }
  if (hit && whole) {
    const row = { rowFrom: hit.row, rowTo: hit.row }
    const column = { columnFrom: hit.column, columnTo: hit.column }
    const cell = action('copyCell', 'contextMenu.copyCell', 'cell', () => copyAs(hit.read({ ...row, ...column }), 'cell'))
    if (primary) more.push(cell)
    else primary = cell
    more.push(
      action('copyRow', 'contextMenu.copyRow', 'row', () => copyAs(hit.read(row))),
      action('copyColumn', 'contextMenu.copyColumn', 'column', () => copyAs(hit.read(column))),
      action('copyWholeTable', 'contextMenu.copyWholeTable', 'table', () => markdown(whole)),
    )
  }
  const scope = selected ? 'selection' : 'table'
  more.push(
    action('copyPlain', selected ? 'contextMenu.copySelectedPlain' : 'contextMenu.copyTablePlain', scope, () => copyAs(target)),
    action('copyRich', selected ? 'contextMenu.copySelectedRich' : 'contextMenu.copyTableRich', scope, () => copyAs(target, 'rich')),
    action('copyCsv', selected ? 'contextMenu.copySelectedCsv' : 'contextMenu.copyCsv', scope, () => copyAs(target, 'csv')),
  )
  const groups = whole && services.exportTable ? [[exportMenu(whole, format, services.exportTable)]] : undefined
  return { primary, more, groups, hit: hit?.element, selected: !!selected }
}
