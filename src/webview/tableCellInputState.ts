import { Annotation, RangeSet, RangeValue, StateField, type ChangeSet, type EditorState, type Text } from '@codemirror/state'
import type { TableCellRange } from '../shared/tableCells'

export interface TableCellContentRange { from: number; to: number }
export interface TableCellSource extends TableCellContentRange { line: { from: number; text: string } }

/** 只补正文与相邻管道之间缺少的隔离，不改容器前缀或省略的边界。 */
export function missingCellSpacing(cell: TableCellSource, body: TableCellContentRange) {
  const { from, text } = cell.line
  return {
    left: body.from === cell.from && text[cell.from - from - 1] === '|',
    right: body.to === cell.to && text[cell.to - from] === '|',
  }
}

/** 编码前的整格文本；空白行首笔规范化据此保留原始输入载荷。 */
export const independentTableInput = Annotation.define<{ text: string; range?: TableCellContentRange; settled?: boolean }>()
/** 活动格的定稿由输入投影提供坐标；源码格式变更不参与 IME 的 replaced 推导。 */
export interface TableCellCompositionCommit {
  state: EditorState
  head: number
  replaced: { from: number; to: number; text: string } | null
}
export const tableCellCompositionCommits = new WeakMap<CompositionEvent, TableCellCompositionCommit>()
/** 本次实际增删；隔离和结构修补不属于附加组件的输入载荷。
 * insertAt 令替换的起点与已排版的输入快照对齐。 */
export const tableLogicalInput = Annotation.define<{ changes: ChangeSet; insertAt?: number }>()
/** 隔离和真实输入一笔写回；输入/绘制用此范围定位排版后的格正文。 */
export const independentTableSpacing = Annotation.define<{
  spacing: ChangeSet
  content: TableCellContentRange
}>()
/** 补左隔离后再替换选区：模型分两笔，宿主把相邻两笔合为一次用户输入。 */
export const tableCellInputPreparation = Annotation.define<TableCellContentRange>()
/** 完整替换格正文后，区分本次输入的边缘空格与格式隔离。 */
export const tableCellBodyAfterEdit = Annotation.define<TableCellContentRange>()
/** 只在构造预排版后的输入时记录原文；过滤器重建事务不会丢掉坐标基准。 */
export const tableCellPreparedInput = new WeakMap<EditorState, { oldDoc: Text; changes: ChangeSet }>()
export const independentTableKey = new WeakMap<EditorState, TableCellContentRange | null>()

class AuthoredCellBody extends RangeValue {}
const authoredBody = new AuthoredCellBody()

export interface TableCellBodies {
  active: TableCellContentRange | null
  /** 只记录确有用户边缘空格的格子；普通单元格没有历史记录。 */
  authored: RangeSet<AuthoredCellBody>
}

/** 格区组合取消或等待引用确认时，找回组合开始前的正文身份。 */
export const restoreTableCellBodies = Annotation.define<TableCellBodies>()

export function tableCellBodyWithin(bodies: TableCellBodies | null | undefined, cell: TableCellContentRange) {
  const active = bodies?.active
  if (active && active.from >= cell.from && active.to <= cell.to) return active
  let result: TableCellContentRange | null = null
  bodies?.authored.between(cell.from, cell.to, (from, to) => {
    if (from >= cell.from && to <= cell.to) { result = { from, to }; return false }
  })
  return result
}

export function tableCellBody(bodies: TableCellBodies | null | undefined, cell: TableCellRange): TableCellContentRange {
  return tableCellBodyWithin(bodies, cell) ?? { from: cell.contentFrom, to: cell.contentTo }
}

export function tableCellBodyOf(state: EditorState) {
  const bodies = state.field(tableCellInputRange, false)
  return (cell: TableCellRange) => tableCellBody(bodies, cell)
}

/** 输入与绘制共用正文范围。只按 Markdown 源文读取时，未记忆的边缘空白仍是格式。 */
export const tableCellInputRange = StateField.define<TableCellBodies>({
  create: () => ({ active: null, authored: RangeSet.empty }),
  update(value, tr) {
    const restored = tr.annotation(restoreTableCellBodies)
    if (restored) return restored
    const prepared = tr.annotation(tableCellInputPreparation) ??
      tr.annotation(tableCellBodyAfterEdit) ?? tr.annotation(independentTableSpacing)?.content
    const input = tr.annotation(independentTableInput)
    if (!tr.docChanged && !prepared && !input) return value
    const stem = tr.startState.selection.main
    const localEdit = tr.isUserEvent('input') || tr.isUserEvent('delete')
    const scope = input?.range ?? (localEdit ? independentTableKey.get(tr.startState) : null)
    let previous = scope ?? value.active
    if (!scope && (!previous || stem.from < previous.from || stem.to > previous.to)) {
      value.authored.between(stem.from, stem.to, (from, to) => {
        if (from <= stem.from && stem.to <= to) { previous = { from, to }; return false }
      })
    }
    let authored = value.authored
    if (tr.docChanged && authored.size) {
      // 移除本次编辑实际影响的旧身份；格外变更只平移其他记录。
      tr.changes.iterChangedRanges((from, to) => {
        authored = authored.update({ filterFrom: from, filterTo: to,
          filter: (start, end) => end < from || start > to })
      })
      authored = authored.map(tr.changes)
    }
    // 外部编辑或结构重建触及本格时重新按新源码分出格式空白与文字；
    // 无关位置的修改仍平移活动范围，保留用户这次键入的格内空格。
    if (!prepared && previous && tr.docChanged && tr.changes.touchesRange(previous.from, previous.to)) {
      const { from: start, to: end } = previous
      let preserve = localEdit
      tr.changes.iterChangedRanges((from, to) => {
        if (from <= end && to >= start && (from < start || to > end)) preserve = false
      })
      if (!preserve) previous = null
    }
    const body = prepared ?? (tr.docChanged && previous ? {
      from: tr.changes.mapPos(previous.from, -1), to: tr.changes.mapPos(previous.to, 1),
    } : previous)
    if (tr.docChanged && body && body.to > body.from && (prepared || input ||
        (previous && tr.changes.touchesRange(previous.from, previous.to)))) {
      const text = tr.newDoc.sliceString(body.from, body.to)
      if (text !== text.trim()) authored = authored.update({ add: [authoredBody.range(body.from, body.to)] })
    }
    return { active: body, authored }
  },
})
