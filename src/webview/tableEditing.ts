// 表格单元格输入钩子与键盘导航/结构命令（工单 #12 + #13 + #43）：live 视图中
// 表格编辑面的 CM6 扩展。
//
// 形态（架构约定：单元格编辑完全跑在既有出站同步链路上）：
// - 安全表格保持源码 mark 网格（#42），活动格由独立 textarea 接收输入，
//   通过源码投影提交 CM6 事务。IME 组合、出站暂缓、
//   冲突暂停全部复用既有链路
//   （syncController），无旁路直改文档
// - #12 输入语义：在表格行内（非行内代码、非已转义后）键入 | 时自动写为
//   \|——保证「单元格输入含管道符 → 保存回读 → 再渲染」仍是单格语义；
//   其余位置返回 false 走默认插入
// - #13 键盘导航：Tab/Shift+Tab 在表格行内定位相邻单元格（语义见
//   tableStructure.ts 头注释；纯选区事务——零写回、零编辑历史）；IME
//   组合中不劫持（view.compositionStarted）；非表格上下文返回 false 交默认行为
// - #13 结构命令（宿主 table.command → syncController 调 runTableEdit）：
//   增删行列以单笔 CM6 事务派发 = 单笔 edit.request = 宿主撤销一次
// - #43 悬停控件由 tableControls.ts 只按可见 DOM 行构建；拖排行的纯规划
//   在 tableStructure.ts，松手时仍经本模块单笔 CM6 事务写回
import { Annotation, ChangeSet, EditorSelection, EditorState, StateEffect, StateField, Transaction, type TransactionSpec } from '@codemirror/state'
import { EditorView, ViewPlugin, keymap, type ViewUpdate } from '@codemirror/view'
import type { Command } from '@codemirror/view'
import { createTableBoundary } from './tableBoundary'
import { createTableCellInput } from './tableCellInput'
import { independentTableInput, independentTableKey, independentTableSpacing, missingCellSpacing, tableCellBody, tableCellBodyAfterEdit, tableCellBodyOf, tableCellInputRange, tableLogicalInput } from './tableCellInputState'
import type { SyntaxNode, Tree } from '@lezer/common'
import type { TableEditOp } from '../shared/protocol'
import { liveDecorationsField, LIVE_CLASS_NAMES, snapGridSelectionHead, tableCompositionPreview } from './liveDecorations'
import { chainAt } from '../shared/markdownDoc'
import { blankContainerPrefix, cellWithSpacing, containerPrefixLen, escapeCellText, needsPipeEscapeAt, parseTableDelimiter, planBlankRowCellInput, tableRowCellsForColumns, tableCellBreaks } from '../shared/tableCells'
import { planTableColumnMove, planTableEdit, planTableRowMove, prefixLenOf, tableCellNavTarget, type TableRowInfo } from './tableStructure'
import { createTableControls } from './tableControls'
import { planCreateTable } from './tableCreate'
import { parseTableRegionClipboard, planTableRegionDelete, planTableRegionPaste, planTableRegionReplace, serializeTableRegion } from './tableRegion'
import { createTableRegionPointer, tableRegionField } from './tableRegionSelection'
import { requestTableReworkOptimize } from './tableHeightScheduler'

/** 表格行身份的解析树节点名（分隔行整体是一个 TableDelimiter 节点） */
const TABLE_LINE_NODE_NAMES = new Set(['TableHeader', 'TableRow', 'TableDelimiter'])
const tableRegionReplacement = Annotation.define<boolean>()

/** 判定 pos 所在行是否为表格行（表头/数据/分隔行；依据解析树，前序下降） */
function isTableRowLine(state: EditorState, pos: number, tree: Tree): boolean {
  const line = state.doc.lineAt(pos)
  const walk = (node: SyntaxNode): boolean => {
    if (node.from > line.to || node.to < line.from) {
      return false
    }
    if (TABLE_LINE_NODE_NAMES.has(node.name)) {
      // Lezer 块节点区间含尾换行：按去掉尾换行后的行界判定相交
      let end = node.to
      if (end > node.from && state.doc.sliceString(end - 1, end) === '\n') {
        end -= 1
      }
      if (node.from <= line.to && end >= line.from) {
        return true
      }
    }
    for (let c = node.firstChild; c; c = c.nextSibling) {
      if (walk(c)) {
        return true
      }
    }
    return false
  }
  return walk(tree.topNode)
}

/**
 * | 键处理：光标各 range 所在位置若需转义，则以一个事务插入 \|；
 * 任一 range 无需转义即整体返回 false（交默认行为，避免多光标语义分裂）。
 */
export const tablePipeKeyHandler: Command = (view: EditorView): boolean => {
  if (view.compositionStarted) return false
  const state = view.state
  const field = state.field(liveDecorationsField, false)
  if (!field) {
    return false
  }
  if (state.selection.ranges.length === 1) {
    const range = state.selection.main
    const plan = blankRowInputPlan(state, range.from, range.to, '\\|')
    if (plan) {
      // #600 评审 001：专用入口同样纳入「原始输入 → 行为链」——携带原始
      // | 载体（blankRowRawInput 兼作 protectGridCellContent 的终态放行标
      // 记，见其首行门）+ userEvent 补齐驱动门；转义、规范化后坐标与一
      // 次出站保持（无 pending，不进暂缓）
      view.dispatch({
        changes: plan,
        selection: { anchor: plan.selection },
        userEvent: 'input.type',
        annotations: blankRowRawInput.of({ inputText: '|', insertAt: plan.insertAt }),
      })
      return true
    }
  }
  const changes: Array<{ from: number; to?: number; insert: string }> = []
  for (const range of state.selection.ranges) {
    const line = state.doc.lineAt(range.from)
    if (!isTableRowLine(state, range.from, field.tree)) {
      return false
    }
    if (needsPipeEscapeAt(line.text, range.from - line.from)) {
      changes.push(
        range.empty
          ? { from: range.from, insert: '\\|' }
          : { from: range.from, to: range.to, insert: '\\|' },
      )
    } else {
      return false
    }
  }
  if (changes.length === 0) {
    return false
  }
  view.dispatch({ changes, userEvent: 'input.type' })
  return true
}

// ---- 键盘导航与结构命令（工单 #13） ----

/** Table 直接子行节点名 → 行身份（表头/数据行内的单字符管道节点不是直接子节点） */
const ROW_KIND_BY_NODE: Partial<Record<string, TableRowInfo['kind']>> = {
  TableHeader: 'header',
  TableDelimiter: 'delimiter',
  TableRow: 'row',
}

/**
 * 提取包含 pos 的 Table 的行结构（Table 不可嵌套，前序下降命中即唯一）。
 * 行身份依据解析树；返回 null = pos 不在表格行上。
 */
export function tableRowsAt(state: EditorState, pos: number, tree: Tree): TableRowInfo[] | null {
  const line = state.doc.lineAt(pos)
  const findTable = (node: SyntaxNode): SyntaxNode | null => {
    if (node.from > line.to || node.to < line.from) {
      return null
    }
    if (node.name === 'Table') {
      // Lezer 块节点区间含尾换行：按去掉尾换行后的行界判定相交
      let end = node.to
      if (end > node.from && state.doc.sliceString(end - 1, end) === '\n') {
        end -= 1
      }
      if (node.from <= line.to && end >= line.from) {
        return node
      }
    }
    for (let c = node.firstChild; c; c = c.nextSibling) {
      const hit = findTable(c)
      if (hit) {
        return hit
      }
    }
    return null
  }
  const table = findTable(tree.topNode)
  if (!table) {
    return null
  }
  const rows: TableRowInfo[] = []
  for (let c = table.firstChild; c; c = c.nextSibling) {
    const kind = ROW_KIND_BY_NODE[c.name]
    if (!kind) {
      continue
    }
    const l = state.doc.lineAt(c.from)
    // 行身份节点 from 即内容首：行首到该点的距离是容器前缀（引用/列表，
    // #296；lazy 行为 0）。QuoteMark 混在 Table 直接子节点中，无行身份跳过
    rows.push({ kind, lineFrom: l.from, lineTo: l.to, prefixLen: c.from - l.from })
  }
  return rows.length >= 2 ? rows.sort((a, b) => a.lineFrom - b.lineFrom) : null
}

export function blankRowInputPlan(state: EditorState, from: number, to: number, text: string) {
  const line = state.doc.lineAt(from)
  if (!line.text.includes('|')) return null
  const field = state.field(liveDecorationsField, false)
  if (!field) return null
  // 纯空白判定在 blank 形态上做（#296 审查轮）：引用前缀替换后仍是空白行
  const prefixLen = containerPrefixLen(line.text)
  if (!/^[\s|]+$/.test(blankContainerPrefix(line.text, prefixLen))) return null
  const path = chainAt(field.tree, line.from + line.text.indexOf('|') + 1)
  const table = path.find((node) => node.name === 'Table')
  if (!table || !path.some((node) => node.name === 'TableRow')) return null
  let inGrid = false
  field.decos.between(line.from, line.from + 1, (start, end, value) => {
    const cls = (value.spec as { class?: string }).class
    if (start === line.from && end === line.from && cls?.split(' ').includes(LIVE_CLASS_NAMES.tableGridRow)) {
      inGrid = true
    }
  })
  if (!inGrid) return null
  const cached = field.gridPlans.get(table.from)
  let columns = cached?.columns
  if (!columns) {
    // 分隔行按名遍历查找：引用容器表的 Table 直接子节点混有 QuoteMark，
    // firstChild.nextSibling 不保证是 TableDelimiter（#296 审查轮）
    const delimiter = firstDelimiterOf(table)
    if (!delimiter) return null
    const delimLine = state.doc.lineAt(delimiter.from)
    columns = parseTableDelimiter(delimLine.text, delimiter.from - delimLine.from)?.length
  }
  if (!columns) return null
  return planBlankRowCellInput(line.text, line.from, columns, from, to, text, prefixLen)
}

/** 空 textarea 锚在格首；规范化规划器使用去除格式空白后的内容落点。 */
export function planIndependentBlankRowInput(state: EditorState, from: number, to: number, text: string) {
  if (from !== to) return null
  const cell = editableGridCellAt(state, from)
  const parsed = cell?.cells.find(candidate => candidate.from === cell.from)
  const at = cell && parsed && cell.contentFrom === cell.contentTo ? parsed.contentFrom : from
  return blankRowInputPlan(state, at, at, text)
}

/** 表内首个 TableDelimiter 直接子节点（引用容器表混有 QuoteMark，不能
 *  用兄弟步进假设分隔行位置；#296 审查轮） */
function firstDelimiterOf(table: SyntaxNode): SyntaxNode | null {
  for (let child = table.firstChild; child; child = child.nextSibling) {
    if (child.name === 'TableDelimiter') return child
  }
  return null
}

const setTableComposition = StateEffect.define<boolean>()
const tableComposition = StateField.define<boolean>({
  create: () => false,
  update(value, tr) {
    for (const effect of tr.effects) if (effect.is(setTableComposition)) value = effect.value
    return value
  },
})
const tableCompositionTimers = new WeakMap<EditorView, ReturnType<typeof setTimeout>>()
const tableCompositionCleanup = ViewPlugin.fromClass(class {
  constructor(private readonly view: EditorView) {}
  destroy() {
    const timer = tableCompositionTimers.get(this.view)
    if (timer !== undefined) clearTimeout(timer)
    tableCompositionTimers.delete(this.view)
  }
})

const markTableCompositionInput = EditorState.transactionExtender.of((tr) =>
  // IME 候选阶段的临时文本可能暂时改变列数；通知装饰层只平移原网格，
  // 等候选落定再重算，避免整表在候选期间闪成源码。
  tr.docChanged && tr.startState.field(tableComposition) && tr.isUserEvent('input')
    ? { annotations: tableCompositionPreview.of(true) }
    : null)

/** 外部变更（undo/重做/宿主操作）把光标映射进网格行隐藏结构（容器前缀、
 *  管道、格缘空白）时，钳到最近格内容；已在格内容内或非网格行返回 null。
 *  #296 六轮：undo 反推的整行替换会把格内容里的光标归到区间左端——引用表
 *  上恰落前缀区端点，触发前缀显形、网格破裂。用户主动定位（本地选区事务）
 *  不经过本函数，「点击前缀编辑引用层级」的显形语义不受影响。 */
export function clampExternalCursor(state: EditorState, pos: number): number | null {
  const cell = editableGridCellAt(state, pos)
  if (!cell) return null
  if (pos >= cell.contentFrom && pos <= cell.contentTo) return null
  return pos < cell.contentFrom ? cell.contentFrom : cell.contentTo
}

/** 仅渲染为网格的行才限制编辑范围；源码降级行保留原生编辑能力。 */
export function editableGridCellAt(state: EditorState, pos: number) {
  const field = state.field(liveDecorationsField, false)
  if (!field) return null
  const line = state.doc.lineAt(pos)
  let inGrid = false
  field.decos.between(line.from, line.from + 1, (from, to, deco) => {
    if (from === line.from && to === from &&
        deco.spec.class?.split(' ').includes(LIVE_CLASS_NAMES.tableGridRow)) inGrid = true
  })
  if (!inGrid) return null
  const table = chainAt(field.tree, line.from + line.text.indexOf('|') + 1)
    .find((node) => node.name === 'Table')
  // 分隔行按名遍历查找（引用容器表混有 QuoteMark，#296 审查轮）
  const delimiter = table ? firstDelimiterOf(table) : null
  if (!table || !delimiter) return null
  const plan = field.gridPlans.get(table.from)
  // 前缀口径：网格计划的行身份优先，无缓存时形态学回退（与树口径一致）
  const prefixLen = plan?.rows.get(line.number)?.prefixLen ?? containerPrefixLen(line.text)
  const delimLine = state.doc.lineAt(delimiter.from)
  const columns = plan?.columns ??
    parseTableDelimiter(delimLine.text, delimiter.from - delimLine.from)?.length
  if (!columns) return null
  const cells = tableRowCellsForColumns(line.text, line.from, columns, prefixLen)
  if (!cells?.length) return null
  const cell = cells.find((cell) => pos >= cell.from && pos <= cell.to) ??
    (pos < cells[0]!.from ? cells[0]! : cells[cells.length - 1]!)
  const body = tableCellBody(state.field(tableCellInputRange, false), cell)
  return { ...cell, contentFrom: body.from, contentTo: body.to, cells, line, prefixLen }
}

/** 选区（或其越格部分）覆盖的安全表格全集，按文档序去重。
 *  行级装饰在行首零宽放置：扫描从选区首行的行首起（选区整体落在
 *  某表格行内部时也要命中该行），再按与选区区间相交过滤。内容行行首
 *  挂 tableGridRow、分隔行行首挂 tableGridDelimiter——两者都认：选区
 *  两端都在分隔行内时不触及任何内容行行首装饰，漏判会放行原生删除
 *  直接破坏分隔声明（#57 评审 B-2）。 */
function gridTablesUnder(state: EditorState, from: number, to: number): SyntaxNode[] {
  const field = state.field(liveDecorationsField, false)
  if (!field || from >= to) return []
  const tables: SyntaxNode[] = []
  let lastTableEnd = -1
  const scanFrom = state.doc.lineAt(from).from
  field.decos.between(scanFrom, Math.min(to + 1, state.doc.length), (at, next, deco) => {
    if (at < lastTableEnd || at !== next) return
    const cls = deco.spec.class?.split(' ') ?? []
    if (!cls.includes(LIVE_CLASS_NAMES.tableGridRow) && !cls.includes(LIVE_CLASS_NAMES.tableGridDelimiter)) {
      return
    }
    const table = chainAt(field.tree, Math.min(at + 1, state.doc.length))
      .find((node) => node.name === 'Table')
    if (table && table.from > lastTableEnd && table.from <= to && table.to >= from) {
      tables.push(table)
      lastTableEnd = table.to
    }
  })
  return tables
}

interface GridSelectionPlan {
  changes: Array<{ from: number; to: number; insert: string }>
  input: GridSelectionPlan['changes']
  selection: number
}

/** 应用同一行内按列排序的变更，用于校验编辑后的网格。 */
function applyRowChanges(text: string, base: number, changes: GridSelectionPlan['changes']): string {
  let out = ''
  let cursor = 0
  for (const change of changes) {
    out += text.slice(cursor, change.from - base) + change.insert
    cursor = change.to - base
  }
  return out + text.slice(cursor)
}

/**
 * #57 跨格 / 整表选区的编辑规划：删除作用范围与可见选区解耦。
 * - 选区完整包含表格块（首行首 .. 末行尾）：作为普通段删除，整表随选区
 *   一次移除（与原生「选中即所删」同口径）；
 * - 选区覆盖表格全部可见内容（首格内容首 .. 末格内容尾）：删除扩展到
 *   表格块边界——从首格拖到末格的一次删除即可移除整张表；
 * - 部分覆盖：只删选区与各格可见内容的交集（改动格保留两侧隔离；
 *   省略边界管道的行经 canonical 重写保列数，仍不能保持则拒绝），
 *   表块前后的换行区受保护，避免表前/后文本并进行破坏解析；
 * - 插入文本（键入 / 粘贴替换选区）落在格内时换行持久化为 `<br>`，
 *   落在表内隐藏结构上时丢弃（防结构破坏）。
 * 返回 null = 选区不触及安全表格（透传）；'reject' = 结构无法保持。
 */
function planGridSelectionEdit(
  state: EditorState,
  range: { from: number; to: number },
  insert: string,
): GridSelectionPlan | null | 'reject' {
  const tables = gridTablesUnder(state, range.from, range.to)
  if (!tables.length) return null
  const doc = state.doc
  const field = state.field(liveDecorationsField)!
  const bodies = state.field(tableCellInputRange, false)
  const changes: GridSelectionPlan['changes'] = []
  const input: GridSelectionPlan['input'] = []
  const editBoth = (from: number, to: number, text: string) => {
    const change = { from, to, insert: text }
    changes.push(change)
    input.push(change)
  }
  let selection = range.from
  let cursor = range.from
  const startsInTable = tables.some(table => range.from >= table.from && range.from <= table.to)
  const cellInsert = escapeCellText(insert)
  for (const table of tables) {
    const rows = tableRowsAt(state, table.from, field.tree)
    if (!rows) continue
    const columns = field.gridPlans.get(table.from)?.columns
    if (!columns) continue
    const contentRows = rows.filter((row) => row.kind !== 'delimiter')
    if (!contentRows.length) continue
    const blockFrom = rows[0]!.lineFrom
    const blockTo = rows[rows.length - 1]!.lineTo
    const firstCells = tableRowCellsForColumns(doc.lineAt(contentRows[0]!.lineFrom).text,
      contentRows[0]!.lineFrom, columns, prefixLenOf(contentRows[0]!))
    const lastCells = tableRowCellsForColumns(doc.lineAt(contentRows[contentRows.length - 1]!.lineFrom).text,
      contentRows[contentRows.length - 1]!.lineFrom, columns, prefixLenOf(contentRows[contentRows.length - 1]!))
    if (!firstCells?.length || !lastCells?.length) continue
    const firstBoundary = tableCellBody(bodies, firstCells[0]!).from
    const lastBoundary = tableCellBody(bodies, lastCells[lastCells.length - 1]!).to
    if (range.from <= blockFrom && range.to >= blockTo) {
      // 整块在选区内：源字符全在选区中，并入普通段删除（整表随选区移除）
      const replacement = range.from === blockFrom ? insert : ''
      editBoth(cursor, blockTo, replacement)
      if (replacement) selection = cursor + replacement.length
      cursor = blockTo
      continue
    }
    if (range.from <= firstBoundary && range.to >= lastBoundary) {
      // 覆盖全部可见内容：删除扩展到表格块边界，一次移除整张表
      if (cursor < blockFrom) editBoth(cursor, blockFrom, '')
      const replacement = range.from >= blockFrom ? insert : ''
      editBoth(blockFrom, blockTo, replacement)
      if (replacement) selection = blockFrom + replacement.length
      cursor = blockTo
      continue
    }
    // 部分覆盖：表前换行区保护（表格解析需要表首前的完整空行）
    let padStart = blockFrom
    while (padStart > 0 && doc.sliceString(padStart - 1, padStart) === '\n') padStart -= 1
    if (cursor < padStart) editBoth(cursor, padStart, '')
    for (const row of contentRows) {
      if (row.lineTo < range.from || row.lineFrom > range.to) continue
      const line = doc.lineAt(row.lineFrom)
      const cells = tableRowCellsForColumns(line.text, row.lineFrom, columns, prefixLenOf(row))
      if (!cells?.length) continue
      let rowChanges: GridSelectionPlan['changes'] = []
      const edits = cells.map(cell => {
        const body = tableCellBody(bodies, cell)
        const atStart = range.from >= cell.from && range.from <= cell.to
        const from = Math.min(Math.max(range.from, body.from), body.to)
        const to = Math.max(from, Math.min(range.to, body.to))
        const text = atStart ? cellInsert : ''
        if (to === from && !text) return null
        input.push({ from, to, insert: text })
        const { left, right } = missingCellSpacing({ ...cell, line }, body)
        // 把隔离插在边上，不替换选区外正文。远端写回的冲突判断也依赖真实改动范围。
        if (left && body.from < from) rowChanges.push({ from: body.from, to: body.from, insert: ' ' })
        rowChanges.push({ from, to, insert: (left && body.from === from ? ' ' : '') + text +
          (right && body.to === to ? ' ' : '') })
        if (right && body.to > to) rowChanges.push({ from: body.to, to: body.to, insert: ' ' })
        if (atStart) selection = from + Number(left) + text.length
        return { body, from, to, text, atStart }
      })
      if (!rowChanges.length) continue
      // 表头全部格内容删空后 lezer 不再将其解析为表格（全空白表头行），
      // 整表会静默降级为源码——拒绝这笔删除，保持防护语义（前缀 blank 后
      // 判定，引用行不因 `>` 逃过检查；#296 审查轮）
      const editedLine = applyRowChanges(line.text, row.lineFrom, rowChanges)
      if (row.kind === 'header' && !/[^\s|]/.test(blankContainerPrefix(editedLine, prefixLenOf(row)))) return 'reject'
      // 删除转义符等暴露格内管道时，canonical 重写保列数；仍失败则拒绝
      // （canonical 保留行首容器前缀，引用行不因重建丢层级）
      if (!tableRowCellsForColumns(editedLine, row.lineFrom, columns, prefixLenOf(row))) {
        let canonical = line.text.slice(0, prefixLenOf(row)) + '|'
        for (const [index, cell] of cells.entries()) {
          const edit = edits[index]
          if (edit) {
            const before = doc.sliceString(edit.body.from, edit.from) + edit.text
            const value = cellWithSpacing(doc.sliceString(cell.from, edit.body.from), before + doc.sliceString(edit.to, edit.body.to),
              doc.sliceString(edit.body.to, cell.to))
            if (edit.atStart) selection = row.lineFrom + canonical.length + value.bodyOffset + before.length
            canonical += value.text + '|'
          } else canonical += doc.sliceString(cell.from, cell.to) + '|'
        }
        if (!tableRowCellsForColumns(canonical, row.lineFrom, columns, prefixLenOf(row))) return 'reject'
        rowChanges = [{ from: row.lineFrom, to: row.lineTo, insert: canonical }]
      }
      changes.push(...rowChanges)
    }
    // 表后换行区保护：删掉末行换行会把后文并进表格行；表内交集删除不
    // 推进 cursor——表外末段只从换行区之后（或选区尾，取更小者）开始
    let padEndEnd = blockTo
    while (padEndEnd < doc.length && doc.sliceString(padEndEnd, padEndEnd + 1) === '\n') padEndEnd += 1
    cursor = Math.max(cursor, Math.min(padEndEnd, range.to))
  }
  if (cursor < range.to) editBoth(cursor, range.to, '')
  if (insert && !startsInTable) {
    const merged = changes.find(change => change.from === range.from)
    if (merged) merged.insert = insert
    else {
      const prefix = { from: range.from, to: range.from, insert }
      changes.unshift(prefix)
      input.unshift(prefix)
    }
    selection = range.from + insert.length
  }
  return { changes, input, selection }
}

/** 选区级事务重写：单 change 事务（选区替换 / 删除的常态）按规划重写，
 *  多段变更（理论不可达）与结构无法保持的规划一律拒绝，保持防护语义。
 *  拒绝时 console.warn 记录原因与选区范围（#57 评审 C9：最小观测面，
 *  不引入 UI 打扰）。 */
function warnDroppedSelectionEdit(tr: Transaction, range: { from: number; to: number }, reason: string): void {
  console.warn(`[vsidian] 跨格选区编辑被拒绝（${reason}）: ` + JSON.stringify({
    from: range.from,
    to: range.to,
    event: tr.annotation(Transaction.userEvent) ?? 'unknown',
  }))
}

function planSelectionRewrite(tr: Transaction, range: { from: number; to: number }): TransactionSpec | 'skip' | 'drop' {
  let insert = ''
  let count = 0
  tr.changes.iterChanges((_from, _to, _fromB, _toB, text) => {
    count += 1
    insert = text.toString()
  })
  if (count > 1) {
    warnDroppedSelectionEdit(tr, range, '多段变更')
    return 'drop'
  }
  const plan = planGridSelectionEdit(tr.startState, range, insert)
  if (plan === null) return 'skip'
  if (plan === 'reject' || !plan.changes.length) {
    warnDroppedSelectionEdit(tr, range, plan === 'reject' ? '结构无法保持' : '选区无可见表格内容交集')
    return 'drop'
  }
  const event = tr.annotation(Transaction.userEvent)
  const inserted = plan.input.find(change => change.insert)?.insert
  return {
    changes: plan.changes,
    selection: { anchor: plan.selection },
    annotations: [
      ...(event ? [Transaction.userEvent.of(event)] : []),
      tableLogicalInput.of({
        changes: ChangeSet.of(plan.input, tr.startState.doc.length),
        insertAt: inserted ? plan.selection - inserted.length : undefined,
      }),
    ],
    scrollIntoView: tr.scrollIntoView,
  }
}

/** pointer 选区的端点落在安全表格的隐藏结构（管道 / 分隔行 / 格间空白）
 * 上时收缩到最近的可见内容边界（#57）：表外发起的拖选由此可以进入表格，
 * 选区反馈与实际可见内容一致；折叠选区透传（点击分隔行进入源码编辑态
 * 的既有入口不受影响）。跨格选区的删除防护由 protectGridCellContent
 * 的选区级规划承担，隐藏的 `| --- |` 不会被选区删除破坏。 */
const protectGridPointerSelection = EditorState.transactionFilter.of((tr) => {
  if (tr.docChanged || tr.selection === undefined || !tr.isUserEvent('select.pointer') ||
      tr.newSelection.ranges.length !== 1) return tr
  const range = tr.newSelection.main
  if (range.empty) return tr
  // snap 方向口径（#57 评审 B-5，与 snapGridSelectionHead 注释一致）：
  // forward = 端点是选区的文档序右端（head 在 anchor 右 → head 右端；
  // anchor 在 head 右 → anchor 右端），两端各自向选区内侧收缩
  const head = snapGridSelectionHead(tr.startState, range.head, range.anchor < range.head) ?? range.head
  const anchor = snapGridSelectionHead(tr.startState, range.anchor, range.head < range.anchor) ?? range.anchor
  if (head === range.head && anchor === range.anchor) return tr
  return {
    selection: EditorSelection.single(anchor, head),
    annotations: Transaction.userEvent.of('select.pointer'),
    scrollIntoView: tr.scrollIntoView,
  }
})

/** #600 评审 002：格内转义改写的插入原文。protectGridCellContent 在
 *  normalizeBlankRowInput 之前执行（扩展数组靠后者先过滤），含管道的
 *  插入先被 escapeCellText 改写、blankRowRawInput 再捕获就成了转义后
 *  形态——本注解携带转义前原文供其回溯；位置/结构改写（截断、格界
 *  钳制）不附（原文与事务形状不再对应），此时载荷与 base 同形态 */
const cellInputEscaped = Annotation.define<string>()

/** 原生删除命令可跨过隐藏源码。格内开始的编辑只修改这一格的可见内容；
 * 过滤器同时覆盖键盘删除与浏览器 DOM observer 回报的输入事务。
 * #57：跨格 / 整表选区的删除与替换经 planGridSelectionEdit 与可见选区
 * 解耦——整表覆盖删整块，部分覆盖只删各格内容交集，隐藏结构始终保留。 */
const protectGridCellContent = EditorState.transactionFilter.of((tr) => {
  if (tr.annotation(tableRegionReplacement)) return tr
  // #600 评审 001：已带 blankRowRawInput 的事务是规范化终态（管道键入口
  //  整行计划直发）——格内防护按区间截断会把它塞回单格，放行
  if (tr.annotation(blankRowRawInput)) return tr
  if (!tr.docChanged || (!tr.isUserEvent('delete') && !tr.isUserEvent('input'))) return tr
  const ranges = tr.startState.selection.ranges
  if (ranges.length !== 1) return tr
  const range = ranges[0]!
  const cell = editableGridCellAt(tr.startState, range.anchor)
  // 空选区（单光标编辑）不属选区级规划，保持既有格内/透传语义
  const crossing = !range.empty && (cell
    ? range.from < cell.from || range.to > cell.to
    : !(range.from === 0 && range.to === tr.startState.doc.length) &&
      gridTablesUnder(tr.startState, range.from, range.to).length > 0)
  if (crossing) {
    const rewrite = planSelectionRewrite(tr, range)
    if (rewrite === 'drop') return []
    if (rewrite !== 'skip') return rewrite
    return tr
  }
  if (!cell) return tr
  // 空内容格不接受纯空白输入（2026-09-28 语义：空白是结构承载，对用户
  // 透明）：空格里键入/粘贴空格不产生可见效果，也不留下可被退格发现的
  // 痕迹。独立输入面同样遵循此空白输入规则；
  // 含非空白字符的输入（如 "a b"）照常进入。
  if (cell.contentFrom === cell.contentTo && tr.isUserEvent('input') &&
      !tr.isUserEvent('input.type.compose')) {
    const inputText = tr.annotation(independentTableInput)?.text
    let blank = false
    let inside = true
    tr.changes.iterChanges((from, to, _fromB, _toB, inserted) => {
      if (inserted.length !== 0 && (inputText ?? inserted.toString()).trim().length === 0) blank = true
      if (from < cell.from || to > cell.to) inside = false
    })
    if (blank && inside) return []
  }
  // 删除和替换只能触及可编辑文本，不能碰到结构空白。空行首列退格
  // 走结构命令（无 delete 注解），不经过这里。
  const inputRange = tr.annotation(independentTableInput)?.range ?? independentTableKey.get(tr.startState)
  // CM6 原生组合回报的是候选替换区间；不可把替换改判成空白行首笔插入。
  const nativeComposition = !inputRange && tr.isUserEvent('input.type.compose')
  // 格内粘贴的多行文本持久化为格内换行标记（与 Enter 的格内换行同一
  // 语义）：换行原样入源文会拆散表格源行、整表降级为源码；裸管道同样
  // 转义（B-3：与键入 | 的 tablePipeKeyHandler 同防护，粘贴路径补齐）。
  const cellInsert = escapeCellText
  const changes: Array<{ from: number; to: number; insert: string }> = []
  let clipped = false
  let escapedRaw: string | null = null // #600 评审 002：转义前插入原文（跨 iterChanges 累积）
  tr.changes.iterChanges((from, to, _fromB, _toB, insert) => {
    // 空白行首笔规范化属于结构补全，不应被本过滤器截断。
    const normalize = (text: string): string => {
      // 独立输入已按完整格上下文编码；差分不可再次独立转义，否则会改写代码内管道。
      const out = tr.annotation(independentTableInput) ? text : cellInsert(text)
      if (out !== text) {
        clipped = true // insert 被改写也必须重写事务
        escapedRaw = (escapedRaw ?? '') + text // 保留转义前原文（见声明处）
      }
      return out
    }
    if (from === to) {
      const at = Math.max(cell.from, Math.min(cell.to, from))
      if (at !== from) clipped = true
      changes.push({ from: at, to: at, insert: normalize(insert.toString()) })
      return
    }
    const start = nativeComposition && from >= cell.from ? from : Math.max(inputRange?.from ?? cell.contentFrom, from)
    const end = nativeComposition && to <= cell.to ? to : Math.min(inputRange?.to ?? cell.contentTo, to)
    if (start !== from || end !== to) clipped = true
    if (end >= start && (end > start || insert.length)) {
      changes.push({ from: start, to: end, insert: normalize(insert.toString()) })
    }
  })
  let clearedCell = false
  // Chromium 原生 Backspace 经 DOM observer 回来时标为 input.type，
  // 不能仅按 delete 事件判断；组合中间态不改写，避免打断候选区间。
  if (!tr.isUserEvent('input.type.compose') && changes.length) {
    let remaining = tr.startState.sliceDoc(cell.from, cell.to)
    for (const change of [...changes].reverse()) {
      remaining = remaining.slice(0, change.from - cell.from) + change.insert +
        remaining.slice(change.to - cell.from)
    }
    clearedCell = remaining.trim().length === 0
    if (remaining.length === 0) {
      if (!tr.annotation(independentTableInput) && !independentTableKey.has(tr.startState)) {
        changes.splice(0, changes.length, { from: cell.from, to: cell.to, insert: ' ' })
        clipped = true
      }
    }
  }
  // 省略首尾管道的行在边缘格清空后可能丢列（a|b → |b）。只有此时
  // 才补显式边界，在同一笔事务中保留原列数及其余格内容。
  if ((clearedCell || tr.isUserEvent('delete')) && changes.length) {
    let editedLine = cell.line.text
    for (const change of [...changes].reverse()) {
      editedLine = editedLine.slice(0, change.from - cell.line.from) + change.insert +
        editedLine.slice(change.to - cell.line.from)
    }
    if (!tableRowCellsForColumns(editedLine, cell.line.from, cell.cells.length, cell.prefixLen)) {
      const column = cell.cells.findIndex((item) => item.from === cell.from)
      const parts = cell.cells.map((item) => tr.startState.sliceDoc(item.from, item.to))
      for (const change of [...changes].reverse()) {
        parts[column] = parts[column]!.slice(0, change.from - cell.from) + change.insert +
          parts[column]!.slice(change.to - cell.from)
      }
      // 清空省略边界的首/末格时，补管道的同时留下两侧隔离。
      if (clearedCell && inputRange) parts[column] = parts[column]!.padEnd(2, ' ')
      // canonical 保留行首容器前缀（#296 审查轮）：引用行重建不丢层级
      const canonical = cell.line.text.slice(0, cell.prefixLen) + '|' + parts.join('|') + '|'
      // 删除转义符或代码定界符可能暴露格内管道。补边界仍不能保持列数时
      // 拒绝这笔删除，避免把当前格拆成额外列。
      if (!tableRowCellsForColumns(canonical, cell.line.from, cell.cells.length, cell.prefixLen)) return []
      const caret = clearedCell ? inputRange ? 1 : 0
        : Math.min(parts[column]!.length, changes[0]!.from - cell.from + changes[0]!.insert.length)
      return {
        changes: { from: cell.line.from, to: cell.line.to, insert: canonical },
        selection: { anchor: cell.line.from + cell.prefixLen + 1 + parts.slice(0, column).reduce((n, part) => n + part.length + 1, 0) + caret },
        annotations: Transaction.userEvent.of(tr.annotation(Transaction.userEvent)!),
        scrollIntoView: tr.scrollIntoView,
      }
    }
  }
  // 空内容格的源码填充不属于用户内容（与 gridCellMouseSelection 同语义）：
  // 删除它只会改变透明空白的数量，无可见效果——拒绝，保持填充守恒。
  // 覆盖键盘 delete 与 DOM observer 回报的 input 删除；插入类事务不受影响。
  if (cell.contentFrom === cell.contentTo && (!inputRange || inputRange.from === inputRange.to) &&
      changes.some((change) => change.to > change.from && change.insert === '' &&
        change.from >= cell.from && change.to <= cell.to)) return []
  if (!clipped) return tr
  if (!changes.length) return []
  const event = tr.annotation(Transaction.userEvent)
  return {
    changes,
    selection: { anchor: changes[0]!.from + (clearedCell ? 0 : changes[0]!.insert.length) },
    annotations: [
      ...(event ? [Transaction.userEvent.of(event)] : []),
      ...(escapedRaw !== null ? [cellInputEscaped.of(escapedRaw)] : []),
    ],
    scrollIntoView: tr.scrollIntoView,
  }
})

/** 原生键入、粘贴与 IME 候选的首笔输入均替换整片格区。
 * 后续 IME 候选只更新左上格；宿主组合缓冲将全过程合成一次写回。 */
const replaceTableRegionInput = EditorState.transactionFilter.of((tr) => {
  // 事件层格对格粘贴派发的事务（input.paste + tableRegionReplacement）已
  // 是最终形态，不得按「文本落左上格」再重写一遍（表头会重复铺开）
  if (tr.annotation(tableRegionReplacement)) return tr
  if (!tr.docChanged || !tr.isUserEvent('input') || tr.isUserEvent('input.type.compose')) return tr
  const region = tr.startState.field(tableRegionField, false)
  const field = tr.startState.field(liveDecorationsField, false)
  if (!region || !field) return tr
  const rows = tableRowsAt(tr.startState, region.tableFrom, field.tree)
  if (!rows?.length) return tr
  let text = ''
  let count = 0
  tr.changes.iterChanges((_from, _to, _fromB, _toB, inserted) => {
    count++
    text = inserted.toString()
  })
  if (count !== 1 || !text) return tr
  // 剪贴板是合法表格（如格区复制产物）时格对格铺开（2026-09-28 决策：
  // 剥产物表头包装、扩表容纳、永不删行列）；普通文本仍落左上格
  const matrix = parseTableRegionClipboard(text)
  const bodyOf = tableCellBodyOf(tr.startState)
  const replacement = !matrix ? planTableRegionReplace(tr.startState.doc.toString(), rows, region, text, bodyOf) : null
  const plan = matrix
    ? planTableRegionPaste(tr.startState.doc.toString(), rows, region, matrix, bodyOf)
    : replacement
  if (!plan) return tr
  return { changes: plan.changes, selection: { anchor: plan.selection },
    annotations: [tableRegionReplacement.of(true), ...(replacement ? [tableCellBodyAfterEdit.of(replacement.body)] : []),
      Transaction.userEvent.of(tr.annotation(Transaction.userEvent) ?? 'input.type')],
    scrollIntoView: tr.scrollIntoView }
})

/** 浏览器输入默认生成 assoc=0 的光标。格尾紧邻隐藏管道时，这会把原生
 * caret 锚在网格行边界，视觉上落到下一列；向当前格关联以保持可继续退格。
 * br 后例外：下一视觉行必须向右关联，才不会显示在 br 之前。 */
const keepGridInputCaretInsideCell = EditorState.transactionFilter.of((tr) => {
  // 独立输入自绘光标，无需重建原生选区；重建会让事务扩展器重复迁移嵌入坐标。
  if (tr.annotation(independentTableInput)) return tr
  if (!tr.docChanged || !tr.isUserEvent('input') || tr.newSelection.ranges.length !== 1 ||
      !tr.newSelection.main.empty) return tr
  const cell = editableGridCellAt(tr.startState, tr.startState.selection.main.anchor)
  if (!cell) return tr
  const head = tr.newSelection.main.head
  const line = tr.newDoc.lineAt(head)
  if (line.number !== cell.line.number) return tr
  const cells = tableRowCellsForColumns(line.text, line.from, cell.cells.length, cell.prefixLen)
  const column = cell.cells.findIndex((candidate) => candidate.from === cell.from)
  const target = cells?.[column]
  if (!target || head < target.from || head > target.to) return tr
  const afterBreak = tableCellBreaks(tr.newDoc.sliceString(target.from, target.to))
    .some((item) => target.from + item.to === head)
  const assoc = afterBreak ? 1 : -1
  if (tr.newSelection.main.assoc === assoc) return tr
  return [tr, {
    selection: EditorSelection.create([EditorSelection.cursor(head, assoc)]),
    sequential: true,
  }]
})

/** 原生 DOM 输入会在 CM6 事务后再次同步浏览器选区，并把格尾 assoc
 * 复位为 0。仅修事务选择不足以阻止光标跑到右列；DOM 更新后还需把
 * 原生 Selection 锚回目标格的文字节点，br 改行高后再经过测量阶段复核。 */
const stabilizeGridCaretAfterInput = ViewPlugin.fromClass(class {
  update(update: ViewUpdate): void {
    if ((!update.docChanged && !update.selectionSet) || update.view.compositionStarted) return
    const view = update.view
    queueMicrotask(() => {
      if (view.compositionStarted) return
      const selection = view.state.selection
      if (selection.ranges.length !== 1 || !selection.main.empty) return
      const head = selection.main.head
      const cell = editableGridCellAt(view.state, head)
      if (!cell) return
      const atEmptyStart = cell.contentFrom === cell.contentTo && head === cell.from
      const afterBreak = tableCellBreaks(view.state.sliceDoc(cell.from, cell.to)).some((item) => cell.from + item.to === head)
      if (!atEmptyStart && !afterBreak && head !== cell.contentTo) return
      const assoc = atEmptyStart || afterBreak ? 1 : -1
      if (selection.main.assoc !== assoc) {
        view.dispatch({ selection: EditorSelection.create([EditorSelection.cursor(head, assoc)]) })
      }
      const column = cell.cells.findIndex((candidate) => candidate.from === cell.from)
      const row = [...view.contentDOM.querySelectorAll<HTMLElement>('.vsidian-table-grid-row')]
        .find((candidate) => view.posAtDOM(candidate, 0) === cell.line.from)
      const target = row?.querySelectorAll<HTMLElement>(':scope > .vsidian-table-grid-cell')[column]
      if (!target || document.activeElement !== view.contentDOM) return
      const nativeSelection = window.getSelection()
      const nativeNode = nativeSelection?.focusNode
      const nativeRect = nativeSelection?.rangeCount
        ? nativeSelection.getRangeAt(0).getBoundingClientRect() : null
      if (!afterBreak && nativeNode && target.contains(nativeNode) && (nativeRect?.height ?? 0) > 0) return
      const mapped = view.domAtPos(head, assoc)
      let textNode = mapped.node.nodeType === Node.TEXT_NODE && target.contains(mapped.node)
        ? mapped.node as globalThis.Text : null
      let offset = mapped.offset
      if (!textNode) {
        const walker = document.createTreeWalker(target, NodeFilter.SHOW_TEXT)
        while (walker.nextNode()) {
          const candidate = walker.currentNode as globalThis.Text
          const start = view.posAtDOM(candidate, 0)
          if (candidate.data.length > 0 && start <= head && head <= start + candidate.data.length) {
            textNode = candidate
            offset = head - start
            break
          }
        }
      }
      if (textNode) {
        const at = Math.max(0, Math.min(offset, textNode.data.length))
        nativeSelection?.setBaseAndExtent(textNode, at, textNode, at)
        if (afterBreak) {
          // 换行 widget 改变行高后 CM6 会在测量阶段再次同步选区；测量结束
          // 仍锚到实际文字节点，避免退回 br 邻接的零尺寸 widgetBuffer。
          const node = textNode
          view.requestMeasure({ read: () => null, write: () => {
            if (!view.compositionStarted && document.activeElement === view.contentDOM &&
                view.state.selection.main.empty && view.state.selection.main.head === head &&
                target.contains(node) && view.posAtDOM(node, at) === head) {
              window.getSelection()?.setBaseAndExtent(node, at, node, at)
            }
          } })
        }
      }
    })
  }
})

const selectGridCell: Command = (view) => {
  if (view.compositionStarted || view.state.selection.ranges.length !== 1) return false
  const cell = editableGridCellAt(view.state, view.state.selection.main.anchor)
  if (!cell) return false
  view.dispatch({ selection: EditorSelection.single(cell.contentFrom, cell.contentTo),
    userEvent: 'select', scrollIntoView: true })
  return true
}

/** 格内换行是独立操作；保留 input.type 供格内保护与输入行为链识别。 */
export const gridBreakEdit = Annotation.define<boolean>()

/** 回车在格内写 `<br>`，维持 Markdown 表格的一格一源行；真实 `\n`
 * 会把此格后半段变成下一源行，下一次解析便丢失原表格形状。
 * 光标放在 br 之后，交给装饰层的原生 br 显示为下一视觉行。 */
const insertGridCellBreak: Command = (view) => {
  if (view.compositionStarted || view.state.selection.ranges.length !== 1) return false
  const range = view.state.selection.main
  const cell = editableGridCellAt(view.state, range.anchor)
  if (!cell) return false
  const native = independentTableKey.get(view.state)
  const from = Math.max(native?.from ?? cell.from, range.from)
  const to = Math.min(native?.to ?? cell.to, range.to)
  const tree = view.state.field(liveDecorationsField).tree
  const code = chainAt(tree, from).find((node) => node.name === 'InlineCode' &&
    node.firstChild && node.lastChild && from >= node.firstChild.to && to <= node.lastChild.from)
  if (code?.firstChild && code.lastChild) {
    // 换行应在代码片段外序列化；否则 <br> 会变成代码中的可见字面文本。
    // 左右有内容才各自补全反引号：在片段首尾回车也必须得到可解析的代码。
    const ticks = view.state.sliceDoc(code.from, code.firstChild.to)
    const before = view.state.sliceDoc(code.firstChild.to, from)
    const after = view.state.sliceDoc(to, code.lastChild.from)
    const left = before ? ticks + before + ticks : ''
    const right = after ? ticks + after + ticks : ''
    view.dispatch({ changes: { from: code.from, to: code.to, insert: left + '<br>' + right + (!native && code.to === cell.to ? ' ' : '') },
      selection: EditorSelection.create([EditorSelection.cursor(code.from + left.length + 4 + (after ? ticks.length : 0), 1)]),
      annotations: gridBreakEdit.of(true), userEvent: 'input.type', scrollIntoView: true })
    return true
  }
  // 非独立输入仍需文字节点锚定格尾 br；独立输入由统一隔离规则补空格。
  const padding = !native && to === cell.to ? ' ' : ''
  view.dispatch({ changes: { from, to, insert: '<br>' + padding },
    selection: EditorSelection.create([EditorSelection.cursor(from + 4, 1)]),
    annotations: gridBreakEdit.of(true), userEvent: 'input.type', scrollIntoView: true })
  return true
}

/** 代码片段被格内换行分开后，从后一段开头退格合回原片段。
 * 不能只删除 `<br>`：两侧临时补的反引号也要成对去掉，否则原代码
 * 被拆成两个相邻 span，退格后的源码与回车前不一致。 */
export const deleteGridCellBreak: Command = (view) => {
  const range = view.state.selection.main
  if (view.compositionStarted || view.state.selection.ranges.length !== 1 || !range.empty) return false
  const cell = editableGridCellAt(view.state, range.head)
  if (!cell) return false
  const tree = view.state.field(liveDecorationsField).tree
  const code = chainAt(tree, range.head).find((node) => node.name === 'InlineCode' && node.firstChild?.to === range.head)
  if (!code?.firstChild) return false
  const lineBreak = tableCellBreaks(view.state.sliceDoc(cell.from, cell.to)).find((item) => cell.from + item.to === code.from)
  if (!lineBreak) return false
  const start = cell.from + lineBreak.from
  const previous = chainAt(tree, start - 1).find((node) => node.name === 'InlineCode' && node.to === start)
  const sameTicks = previous?.firstChild && previous.lastChild &&
    view.state.sliceDoc(previous.from, previous.firstChild.to) === view.state.sliceDoc(code.from, code.firstChild.to)
  const from = sameTicks ? previous!.lastChild!.from : start
  const to = sameTicks ? code.firstChild.to : code.from
  view.dispatch({ changes: { from, to },
    selection: { anchor: sameTicks ? from : range.head - (to - from) }, userEvent: 'delete.backward' })
  return true
}

/** 在可编辑边界直接导航到相邻格，跳过透明填充和隐藏管道。
 * 格内仍交给原生左右移动；若无条件拦截，光标将无法逐字移动。
 * 空内容格的填充空白对用户透明：格内无可见内容可逐字行走，方向键
 * 一律直接切格，不得逐位经过空白（否则按键会"发现"隐藏空格）。
 * 格尾返回 true 还用于阻止原生右移进入隐藏的分隔符。 */
function moveAcrossGridCell(view: EditorView, forward: boolean): boolean {
  if (view.compositionStarted || view.state.selection.ranges.length !== 1 || !view.state.selection.main.empty) return false
  const head = view.state.selection.main.head
  const cell = editableGridCellAt(view.state, head)
  const line = view.state.doc.lineAt(head)
  if (!cell) {
    // 表格边界的进入一步（#296 二轮真机反馈）：紧邻表格的外部行尾/行首按
    // 方向键直达首/末格内容——跳过隐藏前缀与管道（所见即所得：下一个可见
    // 位置就是格内容）。前缀的层级编辑入口保留（点击显形区、出格后回走）。
    const nextNumber = line.number + (forward ? 1 : -1)
    if (nextNumber < 1 || nextNumber > view.state.doc.lines) return false
    if (forward ? head !== line.to : head !== line.from) return false
    const rowCells = editableGridCellAt(view.state, view.state.doc.line(nextNumber).from)
    if (!rowCells || rowCells.cells.length === 0) return false
    const entry = forward ? rowCells.cells[0]! : rowCells.cells[rowCells.cells.length - 1]!
    const body = tableCellBody(view.state.field(tableCellInputRange, false), entry)
    const entryEmpty = body.from === body.to
    const entryAt = entryEmpty ? entry.from : forward ? body.from : body.to
    view.dispatch({ selection: EditorSelection.create([
      EditorSelection.cursor(entryAt, entryEmpty || forward ? 1 : -1)]),
      scrollIntoView: true, userEvent: 'select' })
    return true
  }
  const emptyContent = cell.contentFrom === cell.contentTo
  if (!emptyContent && (forward ? head < cell.contentTo : head > cell.contentFrom)) return false
  const target = navTargetsOf(view, forward, true)?.[0]
  if (target === undefined) {
    return boundaryEditing.stopAtTableBoundary(view, forward)
  }
  const next = editableGridCellAt(view.state, target)
  if (!next) return false
  const empty = next.contentFrom === next.contentTo
  const at = empty ? next.from : forward ? next.contentFrom : next.contentTo
  view.dispatch({ selection: EditorSelection.create([EditorSelection.cursor(at, empty || forward ? 1 : -1)]),
    scrollIntoView: true, userEvent: 'select' })
  return true
}

/** 网格视觉行不等于 CM6 源行：上下导航按内容行定位，绕过隐藏分隔行。
 * 格内 `<br>` 与自动折行先尝试同格视觉行；跨源行时保留列和水平目标。
 * 进入/离开表格的相邻一步也须接管，否则 CM6 会按块测量跨过整张表。 */
function moveVerticallyAcrossGrid(view: EditorView, forward: boolean, extend = false): boolean {
  const state = view.state
  const range = state.selection.main
  if (view.compositionStarted || state.selection.ranges.length !== 1 || (!extend && !range.empty)) return false
  const field = state.field(liveDecorationsField, false)
  if (!field) return false
  const cell = editableGridCellAt(state, range.head)
  if (extend && (!cell || range.from < cell.from || range.to > cell.to)) return false
  const direction = forward ? 1 : -1
  const line = state.doc.lineAt(range.head)
  const nativeSelection = view.contentDOM.ownerDocument.getSelection()
  const nativeRect = nativeSelection?.rangeCount && nativeSelection.focusNode &&
    view.contentDOM.contains(nativeSelection.focusNode) &&
    view.posAtDOM(nativeSelection.focusNode, nativeSelection.focusOffset) === range.head
    ? nativeSelection.getRangeAt(0).getBoundingClientRect() : null
  const origin = nativeRect && nativeRect.height > 0 ? nativeRect : view.coordsAtPos(range.head, range.assoc || 1)
  const contentLeft = view.contentDOM.getBoundingClientRect().left
  const goal = range.goalColumn ?? ((origin?.left ?? contentLeft) - contentLeft)
  const select = (at: number, assoc: number) => {
    view.dispatch({ selection: EditorSelection.create([extend
      ? EditorSelection.range(range.anchor, at, goal, undefined, assoc)
      : EditorSelection.cursor(at, assoc, undefined, goal)]),
      scrollIntoView: true, userEvent: 'select' })
    return true
  }
  if (cell) {
    // CM6 的源行测量会将 CSS grid 看成一个块；格内软换行用浏览器文字
    // 命中定位，但仅接受仍落在当前格、且确实前进一个视觉行的结果。
    const visual = origin ? view.contentDOM.ownerDocument.caretRangeFromPoint?.(
      contentLeft + goal, (origin.top + origin.bottom) / 2 + direction * view.defaultLineHeight) : null
    if (visual && view.contentDOM.contains(visual.startContainer)) {
      const at = view.posAtDOM(visual.startContainer, visual.startOffset)
      const rect = view.coordsAtPos(at, forward ? 1 : -1) ?? visual.getBoundingClientRect()
      if (at !== range.head && at >= cell.contentFrom && at <= cell.contentTo && origin && rect.bottom > rect.top &&
          (forward ? rect.top > origin.top + 1 : rect.top < origin.top - 1)) {
        return select(at, forward ? 1 : -1)
      }
    }
    // 有格内视觉行时先在同一格扩选；需要跨格的线性扩选仍沿用 CM6。
    if (extend) return false
    const rows = tableRowsAt(state, range.head, field.tree)
    if (!rows) return false
    const visible = rows.filter((row) => row.kind !== 'delimiter')
    const index = visible.findIndex((row) => row.lineFrom === line.from)
    const nextRow = visible[index + direction]
    if (!nextRow) {
      return boundaryEditing.stopAtTableBoundary(view, forward, true)
    }
    const cells = tableRowCellsForColumns(state.sliceDoc(nextRow.lineFrom, nextRow.lineTo),
      nextRow.lineFrom, cell.cells.length, prefixLenOf(nextRow))
    const column = cell.cells.findIndex((entry) => entry.from === cell.from)
    const next = cells?.[column]
    if (!next || !editableGridCellAt(state, next.from)) return false
    const body = tableCellBody(state.field(tableCellInputRange, false), next)
    const empty = body.from === body.to
    const at = empty ? next.from : Math.min(body.to, body.from + Math.max(0, range.head - cell.contentFrom))
    return select(at, empty || at === body.from ? 1 : -1)
  }
  // 表格外仅接管紧邻可见网格的那一步；普通段落导航保持原有行为。
  const nextNumber = line.number + direction
  if (nextNumber < 1 || nextNumber > state.doc.lines) return false
  const nextLine = state.doc.line(nextNumber)
  const first = editableGridCellAt(state, nextLine.from)
  if (!first) return false
  const rowDOM = [...view.contentDOM.querySelectorAll<HTMLElement>('.vsidian-table-grid-row')]
    .find((row) => view.posAtDOM(row, 0) === nextLine.from)
  const domCells = rowDOM?.querySelectorAll<HTMLElement>(':scope > .vsidian-table-grid-cell')
  const x = contentLeft + goal
  let column = 0
  if (domCells) {
    while (column + 1 < domCells.length && x >= domCells[column]!.getBoundingClientRect().right) column++
  }
  const next = first.cells[column]!
  const body = tableCellBody(state.field(tableCellInputRange, false), next)
  const empty = body.from === body.to
  const rect = domCells?.[column]?.getBoundingClientRect()
  const hit = rect ? view.posAtCoords({ x, y: forward ? rect.top + 5 : rect.bottom - 5 }) : null
  const at = empty ? next.from : Math.max(body.from, Math.min(body.to, hit ?? body.from))
  const rows = tableRowsAt(state, nextLine.from, field.tree)
  return rows ? boundaryEditing.enterBoundary(view, rows, forward ? 'before' : 'after', at) : false
}
/** #600 空白行规范化的原始输入载体：normalizeBlankRowInput 整行重建事
 *  务时附上——inputText 为规范化前的原始键入文本（该路径恒 from===to
 *  纯插入，replaced 语义即 null），insertAt 为用户文本在规范化后文档
 *  中的落点（plan.insertAt 同源）。链驱动（maybeDriveAddonBehaviors）
 *  据此以原始载荷驱动；符号兜底（typedAutocloseScheduler）据此把 pending
 *  坐标重映射到规范化后文档——规范化对行为链与符号兜底透明 */
export const blankRowRawInput = Annotation.define<{ inputText: string; insertAt: number }>()

/** 普通键入、粘贴在空白行首笔规范化；IME 候选过程可能多次替换同一区间，
 * 此处不能逐笔改整行，否则宿主收到的变更坐标与候选终态不一致。 */
const normalizeBlankRowInput = EditorState.transactionFilter.of((tr) => {
  if (!tr.isUserEvent('input') || tr.changes.empty || tr.startState.field(tableComposition)) return tr
  let change: { from: number; to: number; text: string } | null = null
  let multiple = false
  tr.changes.iterChanges((from, to, _fromB, _toB, insert) => {
    if (change) multiple = true
    change = { from, to, text: insert.toString() }
  })
  if (multiple || !change) return tr
  const { from, to, text } = change
  const independent = tr.annotation(independentTableInput)
  const planInput = independent ? planIndependentBlankRowInput : blankRowInputPlan
  const plan = planInput(tr.startState, from, to, text)
  if (!plan) return tr
  // #600 载体保全：userEvent 显式重挂（Transaction 注解无公开枚举面，
  // 逐字转发做不到公开 API 内）；symbolRawInput 不在此转发——出站暂缓
  // 由 liveInstance 按 pending effect 在场等价判定（pending 与该注解在
  // 原始事务上恒同现）。effect 经公开 tr.effects 原样携带（坐标类 effect
  // 的重映射由消费方按 blankRowRawInput.insertAt 补偿——本 filter 无从
  // 知晓各 effect 的语义，不建第二份映射表）；原始键入载荷随重建事务
  // 外发，规范化对行为链透明
  const event = tr.annotation(Transaction.userEvent)
  return {
    changes: plan,
    selection: { anchor: plan.selection },
    annotations: [
      ...(event ? [Transaction.userEvent.of(event)] : []),
      ...(tr.annotation(gridBreakEdit) ? [gridBreakEdit.of(true)] : []),
      ...(independent ? [independentTableInput.of(independent)] : []),
      blankRowRawInput.of({ inputText: independent?.text ?? tr.annotation(cellInputEscaped) ?? text, insertAt: plan.insertAt }),
    ],
    effects: tr.effects,
  }
})

/** 计算与管道相邻的隔离，不改写实际输入。引用删除确认重放也用这份规划。 */
function planGridCellSpacing(tr: Transaction) {
  const input = tr.annotation(independentTableInput)
  if ((!tr.docChanged && !input?.settled) || tr.annotation(blankRowRawInput) ||
      tr.annotation(tableRegionReplacement) || tr.startState.field(tableComposition, false) ||
      (tr.isUserEvent('input.type.compose') && !input?.settled)) return null
  const scope = tr.isUserEvent('input') || tr.isUserEvent('delete') ? independentTableKey.get(tr.startState) : null
  const selection = tr.startState.selection
  if (!input?.range && !scope && !tr.isUserEvent('input.paste')) return null
  const cell = editableGridCellAt(tr.startState, selection.main.anchor)
  if (!cell || selection.ranges.length !== 1) return null
  const body = input?.range ?? scope ?? { from: cell.contentFrom, to: cell.contentTo }
  let inside = true
  tr.changes.iterChangedRanges((from, to) => { if (from < body.from || to > body.to) inside = false })
  if (!inside) return null
  const { left, right } = missingCellSpacing(cell, body)
  if (!left && !right) return null
  const from = tr.changes.mapPos(body.from, -1), to = tr.changes.mapPos(body.to, 1)
  const spacing = ChangeSet.of([
    ...(left ? [{ from, insert: ' ' }] : []),
    ...(right ? [{ from: to, insert: ' ' }] : []),
  ], tr.newDoc.length)
  // 光标位于内容侧；清空时两个新增空格写在同一坐标，光标仍在中间。
  const shift = (pos: number) => pos + (left && pos >= from ? 1 : 0) + (right && pos > to ? 1 : 0)
  return { spacing, shift, content: { from: from + Number(left), to: to + Number(left) } }
}

/** 跑在格内保护、空白行规范化和符号判定之后：这些规则只看真实输入。 */
const spaceIndependentCell = EditorState.transactionFilter.of((tr) => {
  const plan = planGridCellSpacing(tr)
  if (!plan) return tr
  const { spacing, content, shift } = plan
  const caret = tr.newSelection.main
  return [tr, { changes: spacing,
    selection: EditorSelection.create([caret.empty ? EditorSelection.cursor(shift(caret.head), caret.assoc)
      : EditorSelection.range(shift(caret.anchor), shift(caret.head))]),
    annotations: [independentTableSpacing.of({ spacing, content }), tableLogicalInput.of({ changes: tr.changes })],
    sequential: true }]
})

/** 导航前置解析：全部 range（须为空光标）都在表格单元格序列上时返回目标数组 */
function navTargetsOf(view: EditorView, forward: boolean, visibleOnly = false): number[] | null {
  if (view.compositionStarted) {
    return null // IME 组合中不劫持 Tab（组合文本由既有链路上屏）
  }
  const state = view.state
  const field = state.field(liveDecorationsField, false)
  if (!field) {
    return null
  }
  const targets: number[] = []
  for (const range of state.selection.ranges) {
    if (!range.empty) {
      return null // 选区不作单元格导航（交默认行为）
    }
    const rows = tableRowsAt(state, range.from, field.tree)
    if (!rows) {
      return null
    }
    const source = state.doc.toString()
    let target = tableCellNavTarget(source, rows, range.from, forward)
    if (visibleOnly && target !== null) {
      const delimiter = rows.find((row) => row.kind === 'delimiter' && target! >= row.lineFrom && target! <= row.lineTo)
      if (delimiter) {
        // 保留声明行的列数信息供纯空白行解析，但不让光标停在声明行内。
        target = tableCellNavTarget(source, rows, forward ? delimiter.lineTo : delimiter.lineFrom, forward)
      }
    }
    if (target === null) {
      return null // 边界（首行首格回退/末行末格前进）与非表格上下文：交默认
    }
    // 纯定位仍由表格结构决定列号；可编辑落点与独立输入、绘制使用同一正文。
    const cell = editableGridCellAt(state, target)
    if (cell) target = forward ? cell.contentFrom : cell.contentTo
    targets.push(target)
  }
  return targets.length > 0 ? targets : null
}

/** Tab：定位下一单元格内容首（行末环绕到下一表格行首格；分隔行只提供
 *  列数信息，光标不停留其中——与方向键同一可见行导航语义） */
export const tableTabForward: Command = (view: EditorView): boolean => {
  const targets = navTargetsOf(view, true, true)
  if (!targets) {
    return false
  }
  view.dispatch({
    selection: EditorSelection.create(
      targets.map((t) => EditorSelection.range(t, t)),
      view.state.selection.ranges.length - 1,
    ),
  })
  return true
}

/** Shift+Tab：定位上一单元格内容尾（行首回退到上一表格行末格；同样
 *  跳过隐藏分隔行） */
export const tableTabBackward: Command = (view: EditorView): boolean => {
  const targets = navTargetsOf(view, false, true)
  if (!targets) {
    return false
  }
  view.dispatch({
    selection: EditorSelection.create(
      targets.map((t) => EditorSelection.range(t, t)),
      view.state.selection.ranges.length - 1,
    ),
  })
  return true
}

/** 建表命令只派发一笔 CM6 事务；宿主负责 LF/CRLF 转换与撤销历史。 */
export function runCreateTable(view: EditorView): boolean {
  if (view.compositionStarted) return false
  const selection = view.state.selection.main
  const plan = planCreateTable(view.state.doc.toString(), selection.from, selection.to)
  view.dispatch({ changes: plan.changes, selection: { anchor: plan.selection }, scrollIntoView: true })
  return true
}

/**
 * 执行一次表格结构操作（增删行列；宿主 table.command 命令与测试共用）。
 * 单笔 CM6 事务（多行变更合一）→ 单笔 edit.request → 宿主撤销一次；
 * 光标落点由 planTableEdit 给出（新行首格 / 相邻行同列格）。
 * 上下文不符（表格外、单独删分隔行、选区中）返回 false 零变更。
 */
export function runTableEdit(view: EditorView, op: TableEditOp): boolean {
  const sel = view.state.selection.main
  return sel.empty && runTableEditAt(view, sel.from, op)
}

/** 悬停控件的定位入口：不先移动 CM6 光标，结构变更仍只派发一次事务。 */
export function runTableEditAt(view: EditorView, pos: number, op: TableEditOp): boolean {
  if (view.compositionStarted) {
    return false
  }
  const state = view.state
  const field = state.field(liveDecorationsField, false)
  if (!field) {
    return false
  }
  const rows = tableRowsAt(state, pos, field.tree)
  if (!rows) {
    return false
  }
  const plan = planTableEdit(state.doc.toString(), rows, pos, op)
  if (!plan) {
    return false
  }
  view.dispatch({
    changes: plan.changes,
    selection: { anchor: plan.selection },
    scrollIntoView: true,
    // 删整行/删整列：事务自带立即重算（插入类不携带——操作后通常继续在
    // 表内输入，立即重算会在空结构上定格；把手重排同款语义见 move 两入口）
    effects: op === 'deleteRow' || op === 'deleteColumn'
      ? [requestTableReworkOptimize.of(rows[0]!.lineFrom)]
      : undefined,
  })
  return true
}

/** 移动类操作的选区 spec：main 为折叠光标且 plan 给出跟随点时——其余
 *  range 先按 changes 默认映射（保多光标，单 anchor spec 会整体替换选区——
 *  审查轮 F5），main 替换为 plan 的跟随点；main 非空（选区态）或 plan 未给
 *  跟随点时返回 undefined，走 CM6 默认映射。 */
function moveSelectionSpec(
  view: EditorView,
  plan: { changes: Array<{ from: number; to: number; insert: string }>; selection?: number },
): { selection: EditorSelection } | undefined {
  if (plan.selection === undefined || !view.state.selection.main.empty) {
    return undefined
  }
  const mapped = view.state.selection.map(ChangeSet.of(plan.changes, view.state.doc.length))
  const ranges = mapped.ranges.map((range, i) =>
    i === mapped.mainIndex ? EditorSelection.cursor(plan.selection!) : range)
  return { selection: EditorSelection.create(ranges, mapped.mainIndex) }
}

/** 行位置属于表头或数据行；目标 slot 不计分隔行。 */
export function runTableRowMove(view: EditorView, sourcePos: number, slot: number): boolean {
  if (view.compositionStarted) {
    return false
  }
  const state = view.state
  const field = state.field(liveDecorationsField, false)
  if (!field || sourcePos < 0 || sourcePos > state.doc.length) {
    return false
  }
  const rows = tableRowsAt(state, sourcePos, field.tree)
  if (!rows) {
    return false
  }
  const sourceLine = state.doc.lineAt(sourcePos).from
  const source = [rows[0]!, ...rows.slice(2)].findIndex((r) => r.lineFrom === sourceLine)
  const plan = planTableRowMove(state.doc.toString(), rows, source, slot,
    state.selection.main.head)
  if (!plan) {
    return false
  }
  // #296 六轮：光标随行搬移——不带 selection 的默认映射会把替换区间内部的
  // 光标归到区间左端，引用表上恰落前缀区端点（显形、网格破裂）
  view.dispatch({ changes: plan.changes, ...moveSelectionSpec(view, plan),
    effects: requestTableReworkOptimize.of(rows[0]!.lineFrom) })
  return true
}

export function runTableColumnMove(view: EditorView, tableFrom: number, source: number, slot: number): boolean {
  if (view.compositionStarted) return false
  const field = view.state.field(liveDecorationsField, false)
  if (!field) return false
  const rows = tableRowsAt(view.state, tableFrom, field.tree)
  if (rows?.[0]?.lineFrom !== tableFrom) return false
  const plan = planTableColumnMove(view.state.doc.toString(), rows, source, slot,
    view.state.selection.main.head)
  if (!plan) return false
  view.dispatch({ changes: plan.changes, ...moveSelectionSpec(view, plan),
    effects: requestTableReworkOptimize.of(rows[0]!.lineFrom) })
  return true
}

const tableControls = createTableControls({ tableRowsAt, runTableEditAt, runTableRowMove, runTableColumnMove })
const boundaryEditing = createTableBoundary({ editableGridCellAt, tableRowsAt })
const tableCellInput = createTableCellInput({
  editableGridCellAt,
  deleteGridCellBreak,
  willNormalizeBlankRow(state) {
    const { from, to } = state.selection.main
    return planIndependentBlankRowInput(state, from, to, 'x') !== null
  },
})

const tableRegionPointer = createTableRegionPointer((view, pos, tree) => tableRowsAt(view.state, pos, tree))

function selectedRegionRows(state: EditorState) {
  const region = state.field(tableRegionField, false)
  const tree = state.field(liveDecorationsField, false)?.tree
  if (!region || !tree) return null
  const rows = tableRowsAt(state, region.tableFrom, tree)
  return rows?.[0]?.lineFrom === region.tableFrom ? { region, rows } : null
}

/** 逻辑格区可以留在源码降级表上；复制只承认仍渲染为网格的表。 */
export function hasCopyableTableRegion(state: EditorState): boolean {
  const region = state.field(tableRegionField, false)
  return region != null && editableGridCellAt(state, region.tableFrom) !== null
}

/** 当前网格选区的复制内容；与右键命中格无关，不扩大到整表。 */
export function selectedTableRegionMarkdown(state: EditorState): string | null {
  if (!hasCopyableTableRegion(state)) return null
  const selected = selectedRegionRows(state)
  return selected ? serializeTableRegion(state.doc.toString(), selected.rows, selected.region) : null
}

/** 空内容行首格起点退格按结构删行，单笔事务走宿主撤销链路。
 *  光标可落在首格区间任意透明空白位（gridCellMouseSelection 空格锚 from），
 *  不必恰好压在 contentFrom 上——透明空白内所有位置同语义。 */
const deleteEmptyGridRow: Command = (view) => {
  if (view.compositionStarted || !view.state.selection.main.empty) return false
  const head = view.state.selection.main.head
  const cell = editableGridCellAt(view.state, head)
  if (!cell || cell.from !== cell.cells[0]?.from || head < cell.from || head > cell.to) return false
  const bodyOf = tableCellBodyOf(view.state)
  if (cell.cells.some((entry) => {
    const body = bodyOf(entry)
    return body.from < body.to
  })) return false
  const field = view.state.field(liveDecorationsField, false)
  const rows = field && tableRowsAt(view.state, head, field.tree)
  if (!rows) return false
  const plan = planTableEdit(view.state.doc.toString(), rows, head, 'deleteRow')
  if (!plan) return false
  view.dispatch({ changes: plan.changes, selection: { anchor: plan.selection }, scrollIntoView: true })
  return true
}

const deleteSelectedRegion: Command = (view) => {
  if (view.compositionStarted) return false
  const selected = selectedRegionRows(view.state)
  if (!selected) return false
  const plan = planTableRegionDelete(view.state.doc.toString(), selected.rows, selected.region, tableCellBodyOf(view.state))
  if (plan) view.dispatch({ changes: plan.changes, selection: { anchor: plan.selection }, scrollIntoView: true })
  return true
}

/** 装配扩展：键盘编辑、导航及可见表格控件共用 CM6 文本事务 */
export const tableEditing = [
  boundaryEditing.extension,
  tableCellInput,
  tableComposition,
  tableCompositionCleanup,
  tableRegionField,
  tableRegionPointer,
  EditorView.domEventHandlers({
    copy: (event, view) => {
      if (!event.clipboardData) return false
      const text = selectedTableRegionMarkdown(view.state)
      if (text === null) return false
      event.clipboardData.setData('text/plain', text)
      event.preventDefault()
      return true
    },
    // 格区剪切：复制语义（serializeTableRegion）与删除语义（planTableRegionDelete，
    // 与 Delete/Backspace 的 deleteSelectedRegion 同源）一次完成。序列化必须抢在
    // 删除事务之前取文；dispatch 不带 userEvent 注解（protectGridCellContent 对
    // delete/input 事务会钳制回单格），region field 随 docChanged 自行清除。
    // 无可删内容（选中格全空，plan 为 null）时退化为纯复制。不拦截则落回
    // CM6 内建空选区兜底：按行复制原文 + 删除被钳成清空左上格。
    cut: (event, view) => {
      if (view.compositionStarted) return false
      const selected = selectedRegionRows(view.state)
      if (!selected || !event.clipboardData) return false
      const doc = view.state.doc.toString()
      const text = serializeTableRegion(doc, selected.rows, selected.region)
      if (text === null) return false
      const plan = planTableRegionDelete(doc, selected.rows, selected.region, tableCellBodyOf(view.state))
      event.clipboardData.setData('text/plain', text)
      event.preventDefault()
      if (plan) view.dispatch({ changes: plan.changes, selection: { anchor: plan.selection }, scrollIntoView: true })
      return true
    },
    // 格对格粘贴（2026-09-28 决策）：格区选区 + 合法表格剪贴板在事件层
    // 截获直发单事务——事务层的格内粘贴转义（protectGridPointerSelection
    // 的 escapeCellText）会把管道/换行预转义，表格判定必须抢在它之前。
    // 普通文本粘贴不拦截，落回左上格现状链路（region-paste 场景钉住）。
    paste: (event, view) => {
      if (view.compositionStarted) return false
      const selected = selectedRegionRows(view.state)
      const text = event.clipboardData?.getData('text/plain')
      if (!selected || !text) return false
      const matrix = parseTableRegionClipboard(text)
      if (!matrix) return false
      const plan = planTableRegionPaste(view.state.doc.toString(), selected.rows, selected.region, matrix, tableCellBodyOf(view.state))
      if (!plan) return false
      view.dispatch({ changes: plan.changes, selection: { anchor: plan.selection },
        annotations: [tableRegionReplacement.of(true), Transaction.userEvent.of('input.paste')],
        scrollIntoView: true })
      event.preventDefault()
      return true
    },
    compositionstart: (_event, view) => {
      // 既有文件可能含 || 零宽格。候选开始前提供文字节点，避免浏览器
      // 把组合区间附着在不可编辑 widget 外；普通点击仍不修改源文。
      const timer = tableCompositionTimers.get(view)
      if (timer !== undefined) clearTimeout(timer)
      tableCompositionTimers.delete(view)
      const selection = view.state.selection.main
      if (!view.state.field(tableComposition) && selection.empty &&
          blankRowInputPlan(view.state, selection.from, selection.to, 'x')) {
        view.dispatch({ effects: setTableComposition.of(true) })
      }
    },
    compositionupdate: (_event, view) => {
      const selection = view.state.selection.main
      if (!view.state.field(tableComposition) && selection.empty &&
          blankRowInputPlan(view.state, selection.from, selection.to, 'x')) {
        view.dispatch({ effects: setTableComposition.of(true) })
      }
    },
    compositionend: (_event, view) => {
      if (view.state.field(tableComposition)) {
        tableCompositionTimers.set(view, setTimeout(() => {
          tableCompositionTimers.delete(view)
          if (view.state.field(tableComposition)) view.dispatch({ effects: setTableComposition.of(false) })
        }, 0))
      }
    },
  }),
  markTableCompositionInput,
  spaceIndependentCell,
  normalizeBlankRowInput,
  protectGridPointerSelection,
  replaceTableRegionInput,
  protectGridCellContent,
  keepGridInputCaretInsideCell,
  stabilizeGridCaretAfterInput,
  keymap.of([{ key: 'Backspace', run: deleteSelectedRegion }, { key: 'Delete', run: deleteSelectedRegion }]),
  keymap.of([{ key: 'Backspace', run: deleteEmptyGridRow }]),
  keymap.of([
    { key: 'Enter', run: insertGridCellBreak, shift: insertGridCellBreak },
    { key: 'ArrowLeft', run: (view) => moveAcrossGridCell(view, false) },
    { key: 'ArrowRight', run: (view) => moveAcrossGridCell(view, true) },
    { key: 'ArrowUp', run: (view) => moveVerticallyAcrossGrid(view, false),
      shift: (view) => moveVerticallyAcrossGrid(view, false, true) },
    { key: 'ArrowDown', run: (view) => moveVerticallyAcrossGrid(view, true),
      shift: (view) => moveVerticallyAcrossGrid(view, true, true) },
    { key: 'Backspace', run: deleteGridCellBreak },
  ]),
  keymap.of([{ key: 'Mod-a', run: selectGridCell }]),
  keymap.of([{ key: '|', run: tablePipeKeyHandler }]),
  keymap.of([{ key: 'Tab', run: tableTabForward, shift: tableTabBackward }]),
  tableControls,
]
