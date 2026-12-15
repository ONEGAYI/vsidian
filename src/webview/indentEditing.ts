// Tab/Shift+Tab 实时预览正文通用行缩进（工单 #120）：live 正文中
// 代码正文无选区时在光标处插入；其余按覆盖行缩进。
//
// 行为（缩进单位的单一事实源在 shared/listPrefix.ts）：
// - Tab：每受影响行调整到目标缩进列；Shift+Tab 从落点删除至多一级宽度
//   的连续空白（不足全删）。列表行对齐上方最近列表项标记后的两列
//   （未达补齐、已达再加两列）；同一批连续的同级项
//   沿用首项的目标列，不把一同移动的兄弟项当成父项；没有候选父项时整组不动。
//   单光标的空有序项新建子列表时，从 1 开始。
//   Shift+Tab 删至树父项标记列（顶级删全部缩进）。
//   选中的连续引用行可一起对齐前置同层列表项的正文列；反向退出所属项。
//   代码正文保留列表与引用前缀，选区缩进和反缩进从正文起点算。
//   无列表上下文的引用与其他普通行（含围栏标记及块级公式内）固定 2 空格。
// - 光标/选区随缩进平移（锚点与头均向右关联映射，对齐 CM6 命令）
// - 选区内的续行和子孙项随所属项移动；未选中的行不自动携带
// - 不接管（return false 交默认）：表格行——Tab/Shift+Tab 归
//   tableEditing 的单元格导航，边界放行也不缩进表格行（不破坏表格
//   结构与「表格内导航语义优先」）；成型 frontmatter（卡片态，光标被
//   引导弹出）；IME 组合进行中。降级 frontmatter（源码态）不在其列：
//   可编辑源码按普通行缩进（#420）
// - Shift+Tab 无可删空白时仍吞键（return true）：Tab 族按键一旦在
//   Live 正文消费域内放行到 keydown 默认路径，会被宿主 webview 预加
//   载脚本转发为工作台焦点导航（焦点逃逸），故无变化也不放行
//
// 装配顺序约定：置于 tableEditing 之后、defaultKeymap（extraExtensions）
// 之前——表格上下文优先。变换单笔事务派发（一次撤销整体回退）。
import { countColumn, EditorSelection } from '@codemirror/state'
import type { EditorState, Line } from '@codemirror/state'
import { keymap } from '@codemirror/view'
import type { Command, EditorView } from '@codemirror/view'
import type { SyntaxNode, Tree } from '@lezer/common'
import {
  dedentCutOf,
  indentUnitOf,
  LIST_INDENT_COLUMNS,
  parseLinePrefix,
  tabIndentWidthOf,
  type LinePrefix,
} from '../shared/listPrefix'
import { liveDecorationsField } from './liveDecorations'
import { mathBlocksField } from './liveMath'
import { chainAt, lineHasTableRow } from '../shared/markdownDoc'
import { consumeVisualIndent, fenceOpenIndentCols, quotePrefixOnLine } from '../shared/mermaid'
import { continuePromotedNumbers, listContentCol, MARKDOWN_TAB_SIZE,
  quoteContentEdge, quoteIndentOffset, resizeListIndent } from './listEditing'

/** 表格节点：行落在其中即不接管（单元格导航优先；边界放行不缩进表格行） */
const TABLE_NODES = new Set([
  'Table', 'TableHeader', 'TableRow', 'TableDelimiter', 'TableCell',
])
/** 行号 → 本行折叠光标；null 表示有非空选区覆盖，优先整行处理。 */
type LineTargets = ReadonlyMap<number, readonly number[] | null>
type ClampedCaret = { from: number; advance: number }
type IndentPlan = { offset: number; delta: number; restartNumber?: { from: number; to: number } }
type IndentChange = { from: number; to?: number; insert?: string }
type ContainerMove = { end: number; delta: number; quoteDepth: number } & (
  | { kind: 'list' }
  | { kind: 'quote'; targetColumn: number | null; alignedPrefix?: readonly number[] }
)

/** 引用分隔符只占一列；跟在 > 后的 Tab 多出的列仍属可调整的缩进。 */
function quoteIndentColumn(text: string, offset: number): number {
  return text[offset - 1] === '\t' ? countColumn(text, MARKDOWN_TAB_SIZE, offset - 1) + 1
    : countColumn(text, MARKDOWN_TAB_SIZE, offset)
}

/** 使用实际的语法树标记；一行可以同时容纳外层和内层标记。 */
function listMarkCols(
  state: EditorState,
  mark: SyntaxNode | null,
  basis: 'prefix' | 'quote-indent' = 'prefix',
): { markCol: number; contentCol: number } | null {
  if (!mark) return null
  const line = state.doc.lineAt(mark.from)
  const start = mark.from - line.from
  const edge = quoteContentEdge(line, mark)
  const quoteCol = basis === 'quote-indent' ? quoteIndentColumn(line.text, edge)
    : countColumn(line.text, MARKDOWN_TAB_SIZE, edge)
  return {
    markCol: countColumn(line.text, MARKDOWN_TAB_SIZE, start) - quoteCol,
    contentCol: listContentCol(line.text, mark.to - line.from) - quoteCol,
  }
}

/** 标记不同可形成紧邻的两棵列表，但它们的项仍然同层。 */
function siblingListItem(item: SyntaxNode, dir: 1 | -1): SyntaxNode | null {
  const step = (node: SyntaxNode) => dir === 1 ? node.nextSibling : node.prevSibling
  let sibling = step(item)
  while (sibling && sibling.name !== 'ListItem') sibling = step(sibling)
  if (sibling) return sibling
  let block = step(item.parent!)
  while (block?.name === 'QuoteMark') block = step(block)
  if (block?.name !== 'BulletList' && block?.name !== 'OrderedList') return null
  sibling = dir === 1 ? block.firstChild : block.lastChild
  while (sibling && sibling.name !== 'ListItem') sibling = step(sibling)
  return sibling
}

function precedingQuoteListItem(quote: SyntaxNode): SyntaxNode | null {
  let before = quote.prevSibling
  while (before?.name === 'QuoteMark') before = before.prevSibling
  if (before?.name !== 'BulletList' && before?.name !== 'OrderedList') return null
  let item = before.lastChild
  while (item && item.name !== 'ListItem') item = item.prevSibling
  return item
}

function quoteIndentDelta(line: Line, offset: number, mark: number, targetColumn: number, dir: 1 | -1): number {
  const column = countColumn(line.text, MARKDOWN_TAB_SIZE, mark) - quoteIndentColumn(line.text, offset)
  const delta = targetColumn - column
  return dir > 0 ? delta : Math.min(0, delta)
}

/** 用父项真实的各层引用标记列作为基准，亦保留外围列表所占的列。 */
function quotePrefixAlignment(
  state: EditorState, tree: Tree, mark: SyntaxNode, depth: number, targetColumn: number, dir: 1 | -1,
): number[] | undefined {
  if (!depth) return undefined
  const line = state.doc.lineAt(mark.from)
  const markStart = mark.from - line.from
  const columns: number[] = []
  let before = markStart
  for (let layer = 0; layer < depth; layer++) {
    const at = line.text.lastIndexOf('>', before - 1)
    if (at < 0 || at >= before || tree.resolveInner(line.from + at, 1).name !== 'QuoteMark') return undefined
    columns.push(countColumn(line.text, MARKDOWN_TAB_SIZE, at))
    before = at
  }
  let after = 0
  const gaps = columns.reverse().map(column => {
    const spaces = column - after
    after = column + 1
    return spaces
  })
  const absoluteTarget = dir > 0 ? listContentCol(line.text, mark.to - line.from)
    : countColumn(line.text, MARKDOWN_TAB_SIZE, markStart)
  const physicalGap = absoluteTarget - after
  // 入列时，续行的首格空白会作为引用分隔符被消耗。若父项紧贴 >，
  // 按正文的物理列落位反而会脱出列表，须使用最小的合法子块缩进。
  // 退层不再是列表的续行，直接对齐父项标记，允许两个 > 紧贴。
  gaps.push(dir > 0 ? Math.max(physicalGap, 1 + targetColumn) : physicalGap)
  return gaps
}

/** 只调整各层之间的空白，引用符号与正文留在原来的变更映射中。 */
function alignQuoteGaps(line: Line, mark: number, gaps: readonly number[], changes: IndentChange[]): void {
  let from = 0
  let column = 0
  gaps.forEach((width, i) => {
    const to = i === gaps.length - 1 ? mark : line.text.indexOf('>', from)
    const source = line.text.slice(from, to)
    // Lezer 会吞掉分隔 Tab 的全部列。只保留移动前后都恰占一列的分隔 Tab。
    const wideSeparator = i > 0 && source.startsWith('\t') && (column % MARKDOWN_TAB_SIZE !== MARKDOWN_TAB_SIZE - 1 ||
      countColumn(line.text, MARKDOWN_TAB_SIZE, from) % MARKDOWN_TAB_SIZE !== MARKDOWN_TAB_SIZE - 1)
    let kept = 0
    let used = 0
    while (!wideSeparator && kept < source.length) {
      const step = source[kept] === '\t' ? MARKDOWN_TAB_SIZE - (column + used) % MARKDOWN_TAB_SIZE : 1
      if (used + step > width) break
      used += step
      kept++
    }
    if (kept !== source.length || used !== width) {
      changes.push({ from: line.from + from + kept, to: line.from + to, insert: ' '.repeat(width - used) })
    }
    from = to + 1
    column += width + 1
  })
}

/** 从选中的块首出发，只跨紧邻的列表边界；用真实的引用层保留外围容器。 */
function quoteBlockMove(
  state: EditorState, tree: Tree, line: Line, quotePrefix: string, dir: 1 | -1, selected: LineTargets,
): ContainerMove | null {
  // 用最后一个标记的右边界；紧贴的 >> 在左边界会命中上一个 QuoteMark。
  const path = chainAt(tree, line.from + quotePrefix.lastIndexOf('>') + 1)
  let outside = 0
  for (const quote of path) {
    if (quote.name !== 'Blockquote') continue
    const quoteDepth = outside++
    if (quote.from < line.from || quote.to <= line.to) continue
    const owner = quote.parent?.name === 'ListItem' ? quote.parent : null
    const target = dir > 0 ? precedingQuoteListItem(quote) : owner
    const mark = target?.getChild('ListMark') ?? null
    if (mark && selected.has(state.doc.lineAt(mark.from).number)) continue
    const columns = listMarkCols(state, mark, 'quote-indent')
    if (!columns) {
      if (dir > 0 && owner) return { kind: 'quote', end: quote.to, delta: 0, quoteDepth, targetColumn: null }
      continue
    }
    const offset = quoteIndentOffset(line.text, quoteDepth)
    if (offset < 0) continue
    const targetColumn = dir > 0 ? columns.contentCol : columns.markCol
    const delta = quoteIndentDelta(line, offset, quote.from - line.from, targetColumn, dir)
    const alignedPrefix = mark ? quotePrefixAlignment(state, tree, mark, quoteDepth, targetColumn, dir) : undefined
    return { kind: 'quote', end: quote.to, delta, quoteDepth, targetColumn, alignedPrefix }
  }
  return null
}

/**
 * 列表行按语法树确定前驱：Tab 对齐其标记列之后两列，
 * Shift+Tab 升一级删至父项标记列（顶级删全部缩进）
 */
function listUnitOf(
  state: EditorState,
  line: Line,
  chain: SyntaxNode[],
  prefix: LinePrefix,
  dir: 1 | -1,
  batch: { lines: LineTargets; targets: Map<number, number | null> },
): IndentPlan {
  const mark = chain.at(-1)
  const onItemMark = mark?.name === 'ListMark'
  const offset = onItemMark ? quoteContentEdge(line, mark) : prefix.quote.length
  const cur = countColumn(line.text, MARKDOWN_TAB_SIZE, prefix.quote.length + prefix.indent.length) -
    countColumn(line.text, MARKDOWN_TAB_SIZE, offset)
  const items = chain.filter((node) => node.name === 'ListItem')
  const self = items[items.length - 1]
  if (dir > 0) {
    const prev = self ? siblingListItem(self, -1) : null
    // 只从直接前驱兄弟继承同一批的目标。父子项与未选中的间隔不合组。
    let column = onItemMark && prev ? batch.targets.get(prev.from) : undefined
    let restartNumber
    if (column === undefined && !prev && onItemMark && self) {
      const nextMark = siblingListItem(self, 1)?.getChild('ListMark')
      if (nextMark && batch.lines.has(state.doc.lineAt(nextMark.from).number)) {
        // 没有能成为父项的上一同级项时，整组不移动；继续加空格可能变成代码块。
        column = null
      }
    }
    if (column === undefined) {
      let target: SyntaxNode | null = prev ?? items[items.length - 2] ?? null
      if (!target && self) {
        let node: SyntaxNode | null = chain[0]!.resolveInner(Math.max(0, self.from - 1), -1)
        while (node && node.name !== 'ListItem') node = node.parent
        target = node && node.from !== self.from ? node : null
      }
      const cols = listMarkCols(state, target?.getChild('ListMark') ?? null)
      column = tabIndentWidthOf(cur, cols?.markCol ?? null)
      const list = prefix.list
      if (prev && cols && cur < cols.markCol + LIST_INDENT_COLUMNS && onItemMark && self && self.to <= line.to &&
          list?.digits && list.digits !== '1' && /^[ \t]*$/u.test(state.doc.sliceString(mark.to, line.to)) &&
          state.selection.ranges.length === 1 && state.selection.main.empty) {
        // 空项在当前位置新开有序子列表才从 1 开始，保留已有列表和非空编号。
        const child = prev.lastChild
        const lastMark = child?.name === 'OrderedList' ? child.lastChild?.getChild('ListMark') : null
        if (!lastMark || state.doc.sliceString(lastMark.to - 1, lastMark.to) !== list.delim) {
          restartNumber = { from: mark.from, to: mark.from + list.digits.length }
        }
      }
    }
    if (self && onItemMark) batch.targets.set(self.from, column)
    return { offset, delta: column === null ? 0 : column - cur, restartNumber }
  }
  const parent = self?.parent?.parent
  const parentMark = parent?.name === 'ListItem' ? parent.getChild('ListMark') : null
  const parentCol = listMarkCols(state, parentMark)?.markCol ?? 0
  return { offset, delta: Math.min(0, parentCol - cur) }
}

/** 引用首行的 QuoteMark 可能在代码节点之外。只越过真实标记，不剥代码中字面的 >。 */
function codeBlockOnLine(tree: Tree, line: Line, chain: SyntaxNode[]): SyntaxNode | undefined {
  const isBlock = (node: SyntaxNode) => node.name === 'FencedCode' || node.name === 'CodeBlock'
  const block = chain.find(isBlock)
  const first = chain.at(-1)
  if (block || first?.name !== 'QuoteMark') return block
  let pos = first.to
  while (pos < line.to) {
    const ch = line.text[pos - line.from]!
    if (ch === '>') {
      if (tree.resolveInner(pos, 1).name !== 'QuoteMark') break
    } else if (!/\s/u.test(ch)) break
    pos++
  }
  // chainAt 在两节点接壤时偏左，紧贴 > 的内容从首字符右端查。
  return chainAt(tree, Math.min(pos + 1, line.to)).find(isBlock)
}

/** 沿同行嵌套容器下潜，查找与当前列表标记在同一行起块的缩进代码块。 */
function inlineCodeBlockIn(node: SyntaxNode, line: Line): SyntaxNode | null {
  let cur: SyntaxNode | null = node
  while (cur && cur.from <= line.to) {
    if (cur.name === 'CodeBlock') return cur
    if (cur.name !== 'ListItem' && cur.name !== 'Blockquote' &&
        cur.name !== 'BulletList' && cur.name !== 'OrderedList') return null
    let child: SyntaxNode | null = cur.firstChild
    while (child && (child.name === 'ListMark' || child.name === 'QuoteMark')) child = child.nextSibling
    cur = child
  }
  return null
}

/** 选区触及同行容器前缀或跨入同容器其他子行时，让位给外层容器整块移动。 */
function yieldsCodeToContainerMove(
  state: EditorState, line: Line, block: SyntaxNode, containerEnd: number, bodyStart: number, byLine: LineTargets,
): boolean {
  const blockEndLine = state.doc.lineAt(block.to).number
  const containerEndLine = state.doc.lineAt(containerEnd).number
  for (const n of byLine.keys()) {
    if (n > blockEndLine && n <= containerEndLine) return true
  }
  const edge = line.from + bodyStart
  return state.selection.ranges.some((r) =>
    r.from < edge && r.to >= line.from && (r.empty ? r.from <= line.to : r.to > line.from))
}

/** 仅正文行返回容器边界。围栏行走原有整行逻辑；未闭合围栏不要求有末标记。 */
function codeBodyIndent(state: EditorState, tree: Tree, line: Line, block: SyntaxNode) {
  let quoteDepth = 0
  let inList = false
  let innerItem: SyntaxNode | null = null
  for (let node = block.parent; node; node = node.parent) {
    if (node.name === 'Blockquote') quoteDepth++
    if (node.name === 'ListItem') {
      inList = true
      if (!quoteDepth && !innerItem) innerItem = node
    }
  }
  let q = quotePrefixOnLine(tree, line, quoteDepth) ?? { prefixLen: 0, virtualSpaces: 0 }
  const fenced = block.name === 'FencedCode'
  let containerCols = 0
  if (fenced) {
    const open = block.firstChild
    const last = block.lastChild
    if (open?.name !== 'CodeMark' || open.from >= line.from ||
        (last?.name === 'CodeMark' && last.from > open.from && last.from <= line.to)) return null
    if (inList) {
      const start = state.doc.lineAt(open.from)
      const quote = quotePrefixOnLine(tree, start, quoteDepth)
      if (quote) containerCols = Math.max(0, fenceOpenIndentCols(start.text, open.from - start.from, quote))
    }
  } else if (innerItem) {
    // 最内层 > 之前的列表已包含在引用前缀内。四格代码语法缩进本身可以退回。
    const mark = innerItem.getChild('ListMark')
    if (mark && mark.from >= line.from) {
      // 同行起块（如 "-     foo"）：从标记右端开始，只消费列表分隔空白。
      const end = mark.to - line.from
      q = { prefixLen: end, virtualSpaces: 0 }
      containerCols = listContentCol(line.text, end) - countColumn(line.text, MARKDOWN_TAB_SIZE, end)
    } else {
      containerCols = listMarkCols(state, mark)?.contentCol ?? 0
    }
  }
  const indent = consumeVisualIndent(line.text, q.prefixLen, containerCols, q.virtualSpaces)
  const bodyStart = q.prefixLen + indent.chars
  const missing = fenced ? containerCols - indent.consumedCols : 0
  return { q, containerCols, indent, bodyStart, missing }
}

const CODE_INDENT = indentUnitOf(null).width

function editCodeBody(
  line: Line, body: NonNullable<ReturnType<typeof codeBodyIndent>>, dir: 1 | -1,
  cursors: readonly number[] | null, changes: IndentChange[], clamped: Map<number, ClampedCaret>,
): void {
  const { q, containerCols, indent, bodyStart, missing } = body
  // 两个视觉边界都可能切在 Tab 里面。替换时保留左端的容器列与右端未删的代码列。
  const split = indent.extraSpaces > 0
  const offset = split ? indent.end - 1 : bodyStart
  const from = line.from + offset
  const tabWidth = split
    ? MARKDOWN_TAB_SIZE - countColumn(line.text, MARKDOWN_TAB_SIZE, offset) % MARKDOWN_TAB_SIZE
    : 0
  if (dir < 0) {
    const cut = consumeVisualIndent(line.text, q.prefixLen, containerCols + CODE_INDENT, q.virtualSpaces)
    if (cut.consumedCols <= containerCols) return
    const keep = tabWidth - indent.extraSpaces + cut.extraSpaces
    changes.push({ from, to: line.from + cut.end, insert: ' '.repeat(keep) })
    return
  }

  // 钳位到同一边界的光标共用一次前缀补齐或 Tab 展开，但各插入一级、各保留落点。
  const positions = cursors ?? [from] // 非空选区：本行只缩进一次
  let atStart = 0
  while (atStart < positions.length && positions[atStart]! <= from) atStart++
  if (atStart) {
    const separator = line.text[q.prefixLen - 1] === '>' ? 1 : 0
    const base = split ? tabWidth : separator + missing
    changes.push({ from, to: line.from + indent.end, insert: ' '.repeat(base + atStart * CODE_INDENT) })
    for (let i = 0; cursors && i < atStart; i++) {
      const pos = cursors[i]!
      if (pos < from || split) clamped.set(pos, { from, advance: base + (i + 1) * CODE_INDENT })
    }
  }
  for (let i = atStart; i < positions.length; i++) {
    changes.push({ from: positions[i]!, insert: ' '.repeat(CODE_INDENT) })
  }
}

/** Tab/Shift+Tab 共用主体。dir 为 +1 缩进 / -1 反缩进 */
function indentByDirection(view: EditorView, dir: 1 | -1): boolean {
  if (view.compositionStarted) return false
  const state = view.state
  const field = state.field(liveDecorationsField, false)
  if (!field) return false
  // 受影响行：各 range 覆盖行取并集；选区末端恰在行首不含该行
  // （对齐 CM6 changeBySelectedLine 的选区行口径）
  const byLine = new Map<number, number[] | null>()
  for (const range of state.selection.ranges) {
    for (let pos = range.from; pos <= range.to;) {
      const line = state.doc.lineAt(pos)
      if (range.empty) {
        const positions = byLine.get(line.number)
        if (positions === undefined) byLine.set(line.number, [pos])
        else positions?.push(pos)
      } else if (range.to > line.from) byLine.set(line.number, null)
      pos = line.to + 1
    }
  }
  const changes: IndentChange[] = []
  const clamped = new Map<number, ClampedCaret>()
  const promoted: SyntaxNode[] = []
  const batch = { lines: byLine, targets: new Map<number, number | null>() }
  let moving: ContainerMove | null = null
  const mathBlocks = state.field(mathBlocksField, false)
  // CM6 的 ranges 已按文档位置升序，Map 迭代维持各行首次出现的顺序。
  for (const [num, cursors] of byLine) {
    const line = state.doc.line(num)
    // fm 门控只拦成型卡片态（fmModel 非空——卡片只读、光标被引导弹出）；
    // 降级源码态（fmModel null）是可编辑源码，YAML 嵌套缩进走普通行
    // 2 空格制（#420：此前对 fm range 整体放行，降级头区内 Tab 落穿
    // 默认路径被宿主预加载脚本转发为工作台焦点导航——焦点逃逸）
    const fm = field.fm
    if (fm && field.fmModel && line.from < fm.end && line.to > fm.start) return false
    // 行内首个非空白字符处探测容器链（空行取行首）：缩进代码块的节点
    // 起点在内容列，行首探测永远落在缩进空白上（CodeBlock 成死条目）
    const lead = /^\s*/u.exec(line.text)![0].length
    const chain = chainAt(field.tree, Math.min(line.to, line.from + lead))
    if (chain.some((node) => TABLE_NODES.has(node.name))) return false
    // 块级公式和代码中的列表形态文本不做智能对齐。真实引用首行仍参与整块移动。
    const code = codeBlockOnLine(field.tree, line, chain)
    const plain = (mathBlocks?.some((b) => line.from < b.to && line.to > b.from) ?? false)
      || (code && code.from <= line.from + lead)
    const prefix = plain ? null : parseLinePrefix(line.text)
    // 查标记的右侧，避免 >- 贴在一起时命中左侧的 QuoteMark。
    const quotedListChain = prefix?.mark && prefix.quote
      ? chainAt(field.tree, line.from + prefix.quote.length + prefix.indent.length + 1)
      : null
    const listChain = quotedListChain?.at(-1)?.name === 'ListMark' ? quotedListChain : chain
    const mark = listChain.at(-1)
    const item = mark?.name === 'ListMark' ? mark.parent : null
    if (moving && (line.from >= moving.end || moving.kind === 'quote' && !byLine.has(num - 1))) moving = null
    // 同行起块的缩进代码块可位于外层引用或列表标记之后（含多层列表/引用嵌套）。
    // 纯代码范围优先走代码正文；仅当选区触及同行容器前缀或跨入同容器其他子行时，让位给外层整块移动。
    const inlineBlock = !code && !moving && item ? inlineCodeBlockIn(item, line) : null
    const block = code ?? inlineBlock
    let body = !moving && block ? codeBodyIndent(state, field.tree, line, block) : null
    if (!moving && prefix?.quote && byLine.has(num + 1)) {
      const candidate = quoteBlockMove(state, field.tree, line, prefix.quote, dir, byLine)
      if (candidate &&
          (!body || !block || yieldsCodeToContainerMove(state, line, block, candidate.end, body.bodyStart, byLine))) {
        moving = candidate
        body = null
      }
    }
    if (body && inlineBlock && item && item.to > line.to && byLine.has(num + 1) &&
        yieldsCodeToContainerMove(state, line, inlineBlock, item.to, body.bodyStart, byLine)) {
      body = null
    }
    let unit: IndentPlan
    if (moving) {
      // 表格内容节点在引用前缀之后，不能只看行首的链。
      if (moving.kind === 'quote' && lineHasTableRow(field.tree, line.from, line.to)) return false
      const offset = quoteIndentOffset(line.text, moving.quoteDepth)
      if (offset < 0) continue
      const markOffset = offset + /^[ \t]*/u.exec(line.text.slice(offset))![0].length
      // 空行和省略外层引用前缀的惰性续行不必补缩进。
      if (markOffset === line.length) continue
      // 同一引用的显式标记可以不在同一列。只对齐该层标记；无标记的续行随首行平移。
      unit = { offset, delta: moving.delta }
      if (moving.kind === 'quote' && moving.targetColumn !== null && line.text[markOffset] === '>' &&
        field.tree.resolveInner(line.from + markOffset, 1).name === 'QuoteMark') {
        const prefix = moving.alignedPrefix
        if (prefix) {
          alignQuoteGaps(line, markOffset, prefix, changes)
          continue
        }
        unit.delta = quoteIndentDelta(line, offset, markOffset, moving.targetColumn, dir)
      }
    } else if (body) {
      editCodeBody(line, body, dir, cursors, changes, clamped)
      continue
    } else if (prefix?.mark) {
      unit = listUnitOf(state, line, listChain, prefix, dir, batch)
      if (dir < 0 && unit.delta && item?.parent?.parent?.name === 'ListItem') promoted.push(item)
      if (item && item.to > line.to) {
        moving = { kind: 'list', end: item.to, delta: unit.delta, quoteDepth: prefix.quote.split('>').length - 1 }
      }
    } else {
      const { offset, width } = indentUnitOf(prefix)
      unit = { offset, delta: dir * width }
    }
    const { offset, delta } = unit
    if (!delta) continue
    const indent = /^[ \t]*/u.exec(line.text.slice(offset))![0]
    const structural = !!prefix?.mark || moving !== null
    if (structural && indent.includes('\t')) {
      changes.push(resizeListIndent(line, offset, indent, delta))
    } else if (delta > 0) {
      // 裸 > 新增空白后第一格会成为引用分隔符，不计入列表的缩进量。
      const separator = (item || moving) && line.text[offset - 1] === '>' ? 1 : 0
      changes.push({ from: line.from + offset, insert: ' '.repeat(delta + separator) })
    } else {
      // 列表的位移只消费 Markdown 缩进。惰性续行开头的 NBSP 等仍属正文。
      const width = structural ? Math.min(-delta, indent.length) : -delta
      const cut = dedentCutOf(line.text, { offset, width })
      if (cut) changes.push({ from: line.from + cut.from, to: line.from + cut.to })
    }
    if (unit.restartNumber) changes.push({ ...unit.restartNumber, insert: '1' })
  }
  if (changes.length > 0) {
    const changeSet = continuePromotedNumbers(state, state.changes(changes), promoted)
    const map = (pos: number) => {
      const caret = clamped.get(pos)
      return caret ? changeSet.mapPos(caret.from, -1) + caret.advance : changeSet.mapPos(pos, 1)
    }
    view.dispatch({
      changes: changeSet,
      selection: EditorSelection.create(
        state.selection.ranges.map((range) =>
          EditorSelection.range(map(range.anchor), map(range.head))),
        state.selection.mainIndex,
      ),
      userEvent: dir > 0 ? 'input.indent' : 'delete.dedent',
      scrollIntoView: true,
    })
  }
  return true
}

/** Tab：代码正文无选区时按光标插入，否则整行缩进一级 */
export const indentLine: Command = (view) => indentByDirection(view, 1)

/** Shift+Tab：整行反向缩进一级（至多删一级，不足全删） */
export const dedentLine: Command = (view) => indentByDirection(view, -1)

/** 装配入口：置于 tableEditing 之后、defaultKeymap 之前（顺序约束见头注释） */
export const indentEditing = [
  keymap.of([{ key: 'Tab', run: indentLine, shift: dedentLine }]),
]
