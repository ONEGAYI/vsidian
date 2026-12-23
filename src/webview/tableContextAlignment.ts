import { EditorView } from '@codemirror/view'
import { parseTableDelimiter, splitTableRowCells } from '../shared/tableCells'
import type { LiveMenuInput, MenuAction } from './contextActions'
import { liveDecorationsField } from './liveDecorations'
import { editableGridCellAt, tableRowsAt } from './tableEditing'
import { setTableRegion, tableRegionField } from './tableRegionField'

/** 右键命中列可以与当前光标、格区完全无关。只接受仍有网格身份的真实内容格。 */
function resolveColumn({ editable, snapshot, view }: LiveMenuInput) {
  const { state, compositionStarted } = view
  const hit = snapshot.table
  if (editable !== true || compositionStarted || state.readOnly || !state.facet(EditorView.editable) ||
      snapshot.zone !== 'table' || snapshot.renderedSelectionAtOpen || !hit ||
      hit.rowIndex === null || hit.columnIndex === null || hit.pos !== snapshot.pos ||
      hit.pos < 0 || hit.pos > state.doc.length) return null
  const grid = editableGridCellAt(state, hit.pos)
  if (!grid || grid.cells.length !== hit.columnCount || grid.cells[hit.columnIndex]?.from !== grid.from) return null
  const rows = tableRowsAt(state, hit.pos, state.field(liveDecorationsField).tree)
  if (!rows || rows[1]?.kind !== 'delimiter' || rows.length !== hit.rowCount + 1 ||
      rows[hit.rowIndex ? hit.rowIndex + 1 : 0]?.lineFrom !== grid.line.from ||
      state.doc.lineAt(rows[0]!.lineFrom).number !== hit.lines.start + 1 ||
      state.doc.lineAt(rows.at(-1)!.lineFrom).number !== hit.lines.end + 1) return null
  const delimiter = rows[1]
  const line = state.doc.lineAt(delimiter.lineFrom)
  const aligns = parseTableDelimiter(line.text, delimiter.prefixLen)
  if (aligns?.length !== hit.columnCount) return null
  const cell = splitTableRowCells(line.text, line.from, delimiter.prefixLen)[hit.columnIndex]!
  return { from: cell.contentFrom, to: cell.contentTo, align: aligns[hit.columnIndex] }
}

const choices = [
  ['alignColumnLeft', 'left'], ['alignColumnCenter', 'center'],
  ['alignColumnRight', 'right'], ['alignColumnDefault', null],
] as const

export function liveColumnAlignment(input: LiveMenuInput): MenuAction | null {
  const column = resolveColumn(input)
  if (!column) return null
  const { view } = input
  const { doc } = view.state
  return {
    command: 'columnAlignment', labelKey: 'contextMenu.columnAlignment', scope: 'column', iconKey: 'selectColumn',
    children: choices.map(([command, align]): MenuAction => ({
      command, labelKey: `contextMenu.${command}`, scope: 'column', writes: true, checked: column.align === align,
      run: () => {
        const { state } = view
        if (state.doc !== doc || column.align === align) return
        const current = resolveColumn(input)
        if (!current || current.from !== column.from || current.to !== column.to) return
        // 分隔格只改两端冒号。与 runTableEditAt 同样走单笔结构事务，保留 CM 过滤器与宿主撤销链。
        const { from, to } = column
        const dashes = doc.sliceString(from, to).replaceAll(':', '')
        const insert = (align === 'left' || align === 'center' ? ':' : '') + dashes +
          (align === 'right' || align === 'center' ? ':' : '')
        const changes = state.changes({ from, to, insert })
        const region = state.field(tableRegionField, false)
        view.dispatch({
          changes,
          effects: region ? setTableRegion.of({ ...region, tableFrom: changes.mapPos(region.tableFrom) }) : undefined,
        })
      },
    })),
  }
}
