import { cellWithSpacing, escapeCellText, isEscapedAt, parseTableDelimiter, scanCodeSpans, tableRowCellsForColumns, type TableCellRange } from '../shared/tableCells'
import { prefixLenOf, type PlannedTableEdit, type TableRowInfo } from './tableStructure'

/** 表头和数据行使用连续索引；分隔行不计入矩形。端点始终规范化为升序。 */
export interface TableRegion {
  tableFrom: number
  rowFrom: number
  rowTo: number
  columnFrom: number
  columnTo: number
}

export const TABLE_REGION_CLASSES = {
  tableRegionCell: 'vsidian-table-region-cell',
  tableRegionTop: 'vsidian-table-region-top',
  tableRegionBottom: 'vsidian-table-region-bottom',
  tableRegionLeft: 'vsidian-table-region-left',
  tableRegionRight: 'vsidian-table-region-right',
} as const

/** 两种视图共用蒙版与外轮廓的格级标记。 */
export function tableRegionCellClasses(region: TableRegion, row: number, column: number): string[] {
  if (row < region.rowFrom || row > region.rowTo ||
      column < region.columnFrom || column > region.columnTo) return []
  const cls: string[] = [TABLE_REGION_CLASSES.tableRegionCell]
  if (row === region.rowFrom) cls.push(TABLE_REGION_CLASSES.tableRegionTop)
  if (row === region.rowTo) cls.push(TABLE_REGION_CLASSES.tableRegionBottom)
  if (column === region.columnFrom) cls.push(TABLE_REGION_CLASSES.tableRegionLeft)
  if (column === region.columnTo) cls.push(TABLE_REGION_CLASSES.tableRegionRight)
  return cls
}

function tableParts(doc: string, rows: TableRowInfo[]) {
  if (rows[0]?.kind !== 'header' || rows[1]?.kind !== 'delimiter') return null
  // 行解析：前缀感知切分（#296 审查轮：内建 blank + 首格 clamp——无边界行
  // 的前缀不进格值，剪贴板与替换文本干净），坐标以行首为基准（零偏移）
  const columns = parseTableDelimiter(doc.slice(rows[1]!.lineFrom, rows[1]!.lineTo), prefixLenOf(rows[1!]))?.length
  if (!columns) return null
  const content = [rows[0], ...rows.slice(2)]
  const cells = content.map((row) => tableRowCellsForColumns(
    doc.slice(row.lineFrom, row.lineTo), row.lineFrom, columns, prefixLenOf(row)))
  if (cells.some((row) => !row || row.length !== columns)) return null
  return { columns, content, cells: cells as TableCellRange[][] }
}

export function normalizeTableRegion(region: TableRegion): TableRegion {
  return {
    tableFrom: region.tableFrom,
    rowFrom: Math.min(region.rowFrom, region.rowTo),
    rowTo: Math.max(region.rowFrom, region.rowTo),
    columnFrom: Math.min(region.columnFrom, region.columnTo),
    columnTo: Math.max(region.columnFrom, region.columnTo),
  }
}

function validRegion(region: TableRegion, rows: TableRowInfo[], columns: number): boolean {
  return region.tableFrom === rows[0]?.lineFrom && region.rowFrom >= 0 &&
    region.rowTo < rows.length - 1 && region.columnFrom >= 0 && region.columnTo < columns
}

type CellBody = (cell: TableCellRange) => { from: number; to: number }
const parsedBody: CellBody = cell => ({ from: cell.contentFrom, to: cell.contentTo })

function replaceCell(doc: string, cell: TableCellRange, body: ReturnType<CellBody>, text: string,
  leftPipe = true, rightPipe = true) {
  let { from, to } = body
  // 既有空格子的最后一枚空白归右侧；不把两枚格式空格挤到输入的同一侧。
  if (from === to && to === cell.to && rightPipe) from = to = Math.max(cell.from, cell.to - 1)
  return cellWithSpacing(doc.slice(cell.from, from), text, doc.slice(to, cell.to), leftPipe, rightPipe)
}

type CellWrite = { text: string; caret?: number }

/** 尽量原位改格；缺省的行边界仅在列数无法保持时补齐。未选格保留原文区间。 */
function planRowCells(
  doc: string, row: TableRowInfo, cells: TableCellRange[],
  write: (cell: TableCellRange, column: number, leftPipe: boolean, rightPipe: boolean) => CellWrite | null,
  extra: string[] = [],
): PlannedTableEdit | null {
  const first = cells[0]!.from, last = cells.at(-1)!.to
  const prefixLen = prefixLenOf(row)
  const hasLeft = first > row.lineFrom + prefixLen && doc[first - 1] === '|'
  const hasRight = last < row.lineTo && doc[last] === '|'
  const attempt = (addLeft: boolean, addRight: boolean): PlannedTableEdit | null => {
    const changes: PlannedTableEdit['changes'] = []
    if (addLeft) changes.push({ from: first, to: first, insert: '|' })
    let selection = -1, delta = Number(addLeft), lastText = ''
    for (const [column, cell] of cells.entries()) {
      const original = doc.slice(cell.from, cell.to)
      const value = write(cell, column, column > 0 || hasLeft || addLeft,
        column + 1 < cells.length || hasRight || addRight || extra.length > 0)
      lastText = value?.text ?? original
      if (value?.caret !== undefined) selection = cell.from + delta + value.caret
      if (lastText !== original) {
        const opener = column === 0 && addLeft ? changes[0]! : null
        if (opener) {
          opener.to = cell.to
          opener.insert += lastText
        } else changes.push({ from: cell.from, to: cell.to, insert: lastText })
        delta += lastText.length - original.length
      }
    }
    if (extra.length || addRight) {
      // 新邻接的管道不能被未选末格保留的反斜杠吞掉。
      const join = isEscapedAt(lastText, lastText.length) ? ' |' : '|'
      const insert = extra.length ? join + extra.join('|') + (addRight ? '|' : '') : join
      changes.push({ from: last, to: last, insert })
    }
    let edited = '', cursor = row.lineFrom
    for (const change of changes) {
      edited += doc.slice(cursor, change.from) + change.insert
      cursor = change.to
    }
    edited += doc.slice(cursor, row.lineTo)
    return tableRowCellsForColumns(edited, row.lineFrom, cells.length + extra.length, prefixLen)
      ? { changes, selection } : null
  }
  const extendRight = extra.length > 0 && !hasRight
  return attempt(false, extendRight) ??
    (!hasLeft ? attempt(true, extendRight) : null) ??
    (!hasRight && !extendRight ? attempt(false, true) ?? (!hasLeft ? attempt(true, true) : null) : null)
}

function encodeCopiedCell(text: string, reading: boolean): string {
  const code = reading && text.includes('|') && text.includes('`') ? scanCodeSpans(text) : undefined
  let result = ''
  let slashes = 0
  for (let at = 0; at < text.length; at++) {
    const char = text[at]!
    if (char === '|' && !code?.[at] && slashes % 2 === 0) {
      // 阅读解析在普通管道前吞掉紧邻反斜杠。偶数连写少留一个，
      // 可保留显示文字，也避免粘贴到 Live 时被拆格。
      result = reading && slashes > 0 ? result.slice(0, -1) : result + '\\'
    }
    result += char
    slashes = char === '\\' ? slashes + 1 : 0
  }
  // 无尾管道行的末格可以以反斜杠结尾；留空格保护新增的结构管道。
  return slashes === 0 ? result : result + ' '
}

/** 选区第一行成为表头，格值取源码。Live 沿用通用 GFM 转义；Vsidian
 * 阅读解析会先遮蔽代码内的管道，所以阅读复制必须原样保留代码字面量。 */
export function serializeTableRegionCells(
  rows: readonly (readonly string[])[],
  format: 'gfm' | 'reading' = 'gfm',
): string {
  const lines: string[] = []
  for (const [index, cells] of rows.entries()) {
    lines.push('|' + cells.map(cell => encodeCopiedCell(cell, format === 'reading')).join('|') + '|')
    if (index === 0) lines.push('|' + cells.map(() => ' --- ').join('|') + '|')
  }
  return lines.join('\n')
}

/** 直接使用格内源文；已合法转义的管道和内联语法不再做二次转义。 */
export function serializeTableRegion(doc: string, rows: TableRowInfo[], selected: TableRegion): string | null {
  const parts = tableParts(doc, rows)
  const region = normalizeTableRegion(selected)
  if (!parts || !validRegion(region, rows, parts.columns)) return null
  const cells = parts.cells.slice(region.rowFrom, region.rowTo + 1).map(row =>
    row.slice(region.columnFrom, region.columnTo + 1).map(cell => doc.slice(cell.from, cell.to)))
  return serializeTableRegionCells(cells)
}

/** 区域删除：整表 > 完整行 > 完整列 > 局部清格。所有改动作为一次事务派发。 */
export function planTableRegionDelete(doc: string, rows: TableRowInfo[], selected: TableRegion,
  bodyOf: CellBody = parsedBody): PlannedTableEdit | null {
  const parts = tableParts(doc, rows)
  const region = normalizeTableRegion(selected)
  if (!parts || !validRegion(region, rows, parts.columns)) return null
  const allRows = region.rowFrom === 0 && region.rowTo === parts.content.length - 1
  const allColumns = region.columnFrom === 0 && region.columnTo === parts.columns - 1
  const blockFrom = rows[0]!.lineFrom
  const blockTo = rows.at(-1)!.lineTo
  if (allRows && allColumns || allRows && parts.columns === 1) {
    return { changes: [{ from: blockFrom, to: blockTo, insert: '' }], selection: blockFrom }
  }
  if (allColumns) {
    if (region.rowFrom > 0) {
      const previous = region.rowFrom === 1 ? rows[1]! : parts.content[region.rowFrom - 1]!
      const from = previous.lineTo
      // 删除首个数据行时，变更从分隔行尾开始，但光标必须落在可见的表头。
      const selection = bodyOf(parts.cells[region.rowFrom - 1]![0]!).from
      return { changes: [{ from, to: parts.content[region.rowTo]!.lineTo, insert: '' }], selection }
    }
    const promoted = parts.content[region.rowTo + 1]!
    const headerPrefix = doc.slice(blockFrom, blockFrom + prefixLenOf(rows[0]!))
    const delimiter = doc.slice(rows[1]!.lineFrom, rows[1]!.lineTo)
    return { changes: [
      { from: blockFrom, to: promoted.lineFrom + prefixLenOf(promoted), insert: headerPrefix },
      { from: promoted.lineTo, to: promoted.lineTo, insert: '\n' + delimiter },
    ], selection: blockFrom }
  }
  if (allRows) {
    if (region.columnFrom === 0 && region.columnTo === parts.columns - 1) {
      return { changes: [{ from: blockFrom, to: blockTo, insert: '' }], selection: blockFrom }
    }
    const line = (cells: TableCellRange[]) => '|' + cells.map((cell) => doc.slice(cell.from, cell.to)).join('|') + '|'
    const keep = (cells: TableCellRange[]) => cells.filter((_cell, index) =>
      index < region.columnFrom || index > region.columnTo)
    // 列重建整块替换：各行携带自身容器前缀（#296），前缀不参与列运算
    const prefix = (r: TableRowInfo) => doc.slice(r.lineFrom, r.lineFrom + prefixLenOf(r))
    const rebuilt = [prefix(rows[0]!) + line(keep(parts.cells[0]!)),
      prefix(rows[1]!) + line(keep(tableRowCellsForColumns(doc.slice(rows[1]!.lineFrom, rows[1]!.lineTo),
        rows[1]!.lineFrom, parts.columns, prefixLenOf(rows[1!]))!)),
      ...parts.content.slice(1).map((row, index) =>
        prefix(row) + line(keep(parts.cells[index + 1]!)))].join('\n')
    return { changes: [{ from: blockFrom, to: blockTo, insert: rebuilt }], selection: blockFrom }
  }
  const changes: PlannedTableEdit['changes'] = []
  for (let r = region.rowFrom; r <= region.rowTo; r++) {
    const row = parts.content[r]!
    const plan = planRowCells(doc, row, parts.cells[r]!, (cell, column, left, right) => {
      if (column < region.columnFrom || column > region.columnTo) return null
      const body = bodyOf(cell)
      return body.from === body.to ? null : replaceCell(doc, cell, body, '', left, right)
    })
    if (!plan) return null
    changes.push(...plan.changes)
  }
  return changes.length ? { changes, selection: changes[0]!.from } : null
}

/** 普通输入覆盖矩形内容，文本只落左上格；结构行及未选格原样保留。 */
export function planTableRegionReplace(doc: string, rows: TableRowInfo[], selected: TableRegion,
  text: string, bodyOf: CellBody = parsedBody): (PlannedTableEdit & { body: { from: number; to: number } }) | null {
  const parts = tableParts(doc, rows)
  const region = normalizeTableRegion(selected)
  if (!parts || !validRegion(region, rows, parts.columns)) return null
  const changes: PlannedTableEdit['changes'] = []
  let selection = -1
  const inserted = escapeCellText(text)
  for (let r = region.rowFrom; r <= region.rowTo; r++) {
    const row = parts.content[r]!
    const plan = planRowCells(doc, row, parts.cells[r]!, (cell, col, left, right) => {
      if (col < region.columnFrom || col > region.columnTo) return null
      const isAnchor = r === region.rowFrom && col === region.columnFrom
      const body = bodyOf(cell)
      if (!isAnchor && body.from === body.to) return null
      const value = replaceCell(doc, cell, body, isAnchor ? inserted : '', left, right)
      return isAnchor ? { text: value.text, caret: value.bodyOffset + inserted.length } : value
    })
    if (!plan) return null
    if (r === region.rowFrom) selection = plan.selection
    changes.push(...plan.changes)
  }
  return selection >= 0 ? { changes, selection, body: { from: selection - inserted.length, to: selection } } : null
}

/** 解析剪贴板文本为格值矩阵：全部行须构成合法 GFM 表格。复制产物把首行
 *  包装成表头使剪贴板独立成表，粘贴时剥掉包装——首行也是数据；分隔行
 *  不计（2026-09-28 决策）。格值保留原文（含保护空格、既有转义与 <br>
 *  字面；\| 在 GFM 拆分时还原为管道字符）。 */
export function parseTableRegionClipboard(text: string): string[][] | null {
  const lines = text.replace(/\r\n?/g, '\n').split('\n')
  while (lines.length && lines[0]!.trim() === '') lines.shift()
  while (lines.length && lines.at(-1)!.trim() === '') lines.pop()
  if (lines.length < 2) return null
  const columns = parseTableDelimiter(lines[1]!)?.length
  if (!columns) return null
  const matrix: string[][] = []
  for (const [index, line] of lines.entries()) {
    if (index === 1) continue
    const cells = tableRowCellsForColumns(line, 0, columns)
    if (!cells || cells.length !== columns) return null
    matrix.push(cells.map((cell) => line.slice(cell.from, cell.to)))
  }
  return matrix.length ? matrix : null
}

/** 格对格粘贴计划（2026-09-28 决策）：以选区左上为锚铺开源矩阵——源覆盖
 *  到的格逐一替换（含越过选区落入表内的格）；选区内源未覆盖的格清空；
 *  源越出表格时向表格末尾扩行、扩列容纳（扩列的分隔格用默认对齐）；粘贴
 *  永不删行列，只改被覆盖的格、扩展列和新行。 */
export function planTableRegionPaste(doc: string, rows: TableRowInfo[], selected: TableRegion,
  matrix: string[][], bodyOf: CellBody = parsedBody): PlannedTableEdit | null {
  const parts = tableParts(doc, rows)
  const region = normalizeTableRegion(selected)
  if (!parts || !validRegion(region, rows, parts.columns) || !matrix.length ||
      matrix.some((row) => row.length !== matrix[0]!.length)) return null
  const sourceRows = matrix.length
  const sourceCols = matrix[0]!.length
  const totalCols = Math.max(parts.columns, region.columnFrom + sourceCols)
  const sourceCell = (index: number, col: number): string | undefined => {
    const dr = index - region.rowFrom
    const dc = col - region.columnFrom
    return dr >= 0 && dr < sourceRows && dc >= 0 && dc < sourceCols ? matrix[dr]![dc] : undefined
  }
  const pasted = (value: string, left = true, right = true): CellWrite => {
    const text = value.trim()
    const from = text ? value.length - value.trimStart().length : Math.max(0, value.length - 1)
    const spaced = cellWithSpacing(value.slice(0, from), text, value.slice(from + text.length), left, right)
    return { text: spaced.text, caret: spaced.bodyOffset + text.length }
  }
  const newValue = (index: number, col: number) => {
    const value = sourceCell(index, col)
    return value === undefined ? ' ' : pasted(value).text
  }
  // 新行和插入行一样延续表尾；选区在表头时，列表标记不能复制到续行。
  const prefixOf = (row: TableRowInfo) => doc.slice(row.lineFrom, row.lineFrom + prefixLenOf(row))
  const tailRow = rows.at(-1)!
  const tailPrefix = prefixOf(tailRow)
  const changes: PlannedTableEdit['changes'] = []
  let selection = -1, delta = 0
  for (let index = 0; index < parts.content.length; index++) {
    const extra = Array.from({ length: totalCols - parts.columns }, (_unused, col) => newValue(index, parts.columns + col))
    if (!extra.length && (index < region.rowFrom || index > Math.max(region.rowTo, region.rowFrom + sourceRows - 1))) continue
    const plan = planRowCells(doc, parts.content[index]!, parts.cells[index]!, (cell, col, left, right) => {
      const value = sourceCell(index, col)
      if (value !== undefined) {
        const next = pasted(value, left, right)
        return index === region.rowFrom && col === region.columnFrom ? next : { text: next.text }
      }
      if (index < region.rowFrom || index > region.rowTo || col < region.columnFrom || col > region.columnTo) return null
      const body = bodyOf(cell)
      return body.from === body.to ? null : replaceCell(doc, cell, body, '', left, right)
    }, extra)
    if (!plan) return null
    if (index === region.rowFrom) selection = plan.selection + delta
    for (const change of plan.changes) {
      changes.push(change)
      delta += change.insert.length - (change.to - change.from)
    }
    if (index === 0 && extra.length) {
      // 扩列时独立重建对齐声明，保留旧列对齐和原有容器前缀。
      const row = rows[1]!
      const aligns = parseTableDelimiter(doc.slice(row.lineFrom, row.lineTo), prefixLenOf(row))!
      const delimiter = prefixOf(row) + '|' + Array.from({ length: totalCols }, (_unused, col) => {
        const align = aligns[col]
        return align === 'center' ? ' :---: ' : align === 'right' ? ' ---: ' : align === 'left' ? ' :--- ' : ' --- '
      }).join('|') + '|'
      changes.push({ from: row.lineFrom, to: row.lineTo, insert: delimiter })
      delta += delimiter.length - (row.lineTo - row.lineFrom)
    }
  }
  let appended = ''
  for (let index = parts.content.length; index < region.rowFrom + sourceRows; index++) {
    const values = Array.from({ length: totalCols }, (_unused, col) => newValue(index, col))
    appended += '\n' + tailPrefix + '|' + values.join('|') + '|'
  }
  const blockTo = tailRow.lineTo
  if (appended) changes.push({ from: blockTo, to: blockTo, insert: appended })
  return selection < 0 ? null : { changes, selection }
}
