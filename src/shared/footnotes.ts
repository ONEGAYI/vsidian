// 两种视图共用源坐标、首次引用顺序和回跳列表；编号永远不写回笔记。
import type { ChangeSet, Text } from '@codemirror/state'
import type { Tree } from '@lezer/common'
import { chainAt, FOOTNOTE_DEFINITION, lineHasTableRow, scanMathInMarkdownLine, type SourceRange } from './markdownDoc'
import { MATH_CODE_CONTEXTS } from './math'
import { isEscapedAt } from './tableCells'
import { decodeCellView } from './tableCellEmbed'

interface Span { from: number; to: number }

export interface FootnoteDefinition {
  label: string
  from: number
  to: number
  bodyFrom: number
  body: string
}

export interface Footnote {
  number: number
  body: string
  definition?: FootnoteDefinition
  /** 每处保留真实源码终点：同一标签在表格中可能多出转义字符。 */
  references: Span[]
}

export interface FootnoteRef {
  from: number
  to: number
  note: Footnote
}

export interface FootnoteIndex {
  candidates: number[]
  definitions: FootnoteDefinition[]
  labels: Set<string>
  notes: Footnote[]
  refs: FootnoteRef[]
}

const candidate = /\[\^|\^\[/

// 保留所有候选行（包括暂处代码围栏里的行）。开闭围栏、缩进、续行或远处
// 定义的变化都可能改变归属；每次只重读候选及续行，不为普通键入复制全文。
function candidateLines(doc: Text, previous?: FootnoteIndex, changes?: ChangeSet): number[] {
  if (!previous || !changes) {
    const lines: number[] = []
    let from = 0
    for (const line of doc.iterLines()) {
      if (candidate.test(line)) lines.push(from)
      from += line.length + 1
    }
    return lines
  }
  const starts = new Set<number>()
  for (const old of previous.candidates) {
    const line = doc.lineAt(changes.mapPos(old))
    if (candidate.test(line.text)) starts.add(line.from)
  }
  changes.iterChangedRanges((_a, _b, from, to) => {
    for (let line = doc.lineAt(from); ; line = doc.line(line.number + 1)) {
      if (candidate.test(line.text)) starts.add(line.from)
      if (line.to >= to) break
    }
  })
  return [...starts].sort((a, b) => a - b)
}

/** 扫描已输入的标记取标记内部位置；命令插入取两字符间隙，不排除紧邻公式的正文。 */
export function footnoteLiteral(tree: Tree, pos: number, formulas: readonly Span[] = []): boolean {
  return formulas.some(f => f.from < pos && pos < f.to) ||
    chainAt(tree, pos).some(node => node.from < pos && node.to > pos && (
    MATH_CODE_CONTEXTS.has(node.name) || node.name === 'HTMLBlock' || node.name === 'HTMLTag' ||
    node.name === 'Comment' || node.name === 'CommentBlock' || node.name === 'URL' ||
    node.name === 'Image' || node.name === 'Autolink'))
}

function readDefinition(doc: Text, from: number, match: RegExpExecArray): FootnoteDefinition {
  const first = doc.lineAt(from)
  const bodyFrom = from + match[0].length
  const parts = [first.text.slice(match[0].length)]
  let to = first.to
  for (let n = first.number + 1; n <= doc.lines; n++) {
    const line = doc.line(n)
    if (!/^(?:  |\t)/.test(line.text) || FOOTNOTE_DEFINITION.test(line.text)) break
    parts.push(line.text.replace(/^(?: {2,4}|\t)/, ''))
    to = line.to
  }
  return { label: match[2]!, from: from + match[1]!.length, to, bodyFrom, body: parts.join('\n') }
}

// 行内脚注允许嵌套 Markdown 链接、双链、转义括号和代码中的方括号。
function inlineEnd(line: string, at: number, base: number, tree: Tree): number {
  let depth = 1
  for (let i = at + 2; i < line.length; i++) {
    if (line[i] === '\\') { i++; continue }
    if (line[i] === '`') {
      const code = chainAt(tree, base + i + 1).find(node => node.name === 'InlineCode')
      if (code) { i = code.to - base - 1; continue }
    }
    if (line[i] === '[') depth++
    if (line[i] === ']' && --depth === 0) return i + 1
  }
  return -1
}

export function indexFootnotes(
  doc: Text, tree: Tree, fm: SourceRange | null,
  mathBlocks: readonly { from: number; to: number }[],
  previous?: FootnoteIndex, changes?: ChangeSet,
): FootnoteIndex {
  const candidates = candidateLines(doc, previous, changes)
  const definitions: FootnoteDefinition[] = []
  const labels = new Set<string>()
  const notes: Footnote[] = []
  const refs: FootnoteRef[] = []
  const byLabel = new Map<string, FootnoteDefinition>()
  const pending: { from: number; to: number; label?: string; body?: string }[] = []
  let math = 0
  for (const from of candidates) {
    if (from < (fm?.end ?? 0) || from < (definitions.at(-1)?.to ?? 0)) continue
    while (mathBlocks[math] && mathBlocks[math]!.to <= from) math++
    const block = mathBlocks[math]
    if (block && block.from <= from) continue
    const row = doc.lineAt(from)
    const line = row.text
    const def = FOOTNOTE_DEFINITION.exec(line)
    if (def && !footnoteLiteral(tree, from + def[1]!.length + 1)) {
      const entry = readDefinition(doc, from, def)
      definitions.push(entry)
      labels.add(entry.label)
      if (!byLabel.has(entry.label)) byLabel.set(entry.label, entry)
      continue
    }
    const formulas = scanMathInMarkdownLine(line, from, { doc, tree, fm })
    const starts = /\[\^|\^\[/g
    for (let hit; (hit = starts.exec(line)); ) {
      const at = hit.index, pos = from + at
      if (isEscapedAt(line, at) || footnoteLiteral(tree, pos + 1, formulas)) continue
      if (hit[0] === '[^') {
        const end = line.indexOf(']', at + 2)
        if (end < 0) break
        const raw = line.slice(at + 2, end)
        const label = raw.includes('\\|') && lineHasTableRow(tree, from, row.to) ? decodeCellView(raw).text : raw
        if (!label || /[\s\[]/.test(label) || line[at - 1] === '[' || line[at - 1] === '!' ||
            line[end + 1] === '(') continue
        labels.add(label)
        pending.push({ from: pos, to: from + end + 1, label })
        starts.lastIndex = end + 1
      } else {
        const end = inlineEnd(line, at, from, tree)
        if (end < 0) continue
        const body = line.slice(at + 2, end - 1)
        if (body.trim()) pending.push({ from: pos, to: from + end, body })
        starts.lastIndex = end
      }
    }
  }
  const used = new Map<string, Footnote>()
  for (const { from, to, body, label } of pending) {
    const def = label && byLabel.get(label)
    if (label && !def) continue
    let note = label ? used.get(label) : undefined
    if (!note) {
      note = { number: notes.length + 1, body: def ? def.body : body!, references: [] }
      if (def) {
        note.definition = def
        used.set(def.label, note)
      }
      notes.push(note)
    }
    note.references.push({ from, to })
    refs.push({ from, to, note })
  }
  return { candidates, definitions, labels, notes, refs }
}
