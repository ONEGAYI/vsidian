import { html } from '@codemirror/lang-html'
import type { Text } from '@codemirror/state'
import type { SyntaxNode, Tree } from '@lezer/common'
import { parseCode, parser as baseMarkdownParser, Strikethrough, Table, TaskList } from '@lezer/markdown'
import MarkdownIt from 'markdown-it'
import { resolveCodeLanguage } from '../../shared/codeLangs'
import { markdownHighlightExtension } from '../../shared/markdownDoc'
import { normalizeReferenceLabel } from '../../shared/wikilink'
import type { CodeHighlighting, CodeTokenRange } from '../codeHighlight'

// 与 @codemirror/lang-markdown 的 markdown({ extensions }) 解析文法等价
//（CommonMark + 内嵌 HTML 标签解析 + GFM/Highlight 扩展），避免引入
// @codemirror/lang-markdown 对 @codemirror/autocomplete 等编辑依赖。
const htmlTagParser = html({ matchClosingTags: false }).language.parser
export const markdownCodeParser = baseMarkdownParser.configure([
  Strikethrough,
  TaskList,
  Table,
  markdownHighlightExtension,
  parseCode({ htmlParser: htmlTagParser }),
])
export const MARKDOWN_CODE_QUOTE_LINE = 'vsidian-md-code-quote-line'

interface MarkdownFencePaintSource {
  code: string
  raw: string
  start: number
}

const FENCE_CONTAINERS = new Set(['Document', 'Blockquote', 'ListItem', 'BulletList', 'OrderedList'])
let fenceParser: InstanceType<typeof MarkdownIt> | undefined
const FENCE_SOURCE_CACHE_LIMIT = 64
const fenceSources = new WeakMap<Text, Map<number, MarkdownFencePaintSource | null>>()
const normalizedFences = new Map<string, string | null>()

function rememberFence<K, V>(cache: Map<K, V>, key: K, value: V): void {
  cache.delete(key)
  cache.set(key, value)
  if (cache.size > FENCE_SOURCE_CACHE_LIMIT) cache.delete(cache.keys().next().value!)
}

/** Look only in the mounted ranges. The document tree locates Markdown
 * fences; card shells, folding and copy remain with the code-card scanner. */
export function visibleMarkdownFences(
  doc: Text, tree: Tree, visible: readonly { from: number; to: number }[],
  bodyFrom: number, maxLines: number, isVisible: (from: number, to: number, info: string) => boolean,
): readonly MarkdownFencePaintSource[] {
  const out: MarkdownFencePaintSource[] = []
  const seen = new Set<number>()
  let cache = fenceSources.get(doc)
  const visit = (node: SyntaxNode, from: number, to: number): void => {
    if (FENCE_CONTAINERS.has(node.name)) {
      // Jump to the first intersecting child rather than walking preceding siblings.
      for (let child = node.childAfter(from); child && child.from < to; child = child.nextSibling) visit(child, from, to)
      return
    }
    if (node.name !== 'FencedCode' || node.from < bodyFrom) return
    const open = doc.lineAt(node.from)
    if (seen.has(open.from)) return
    seen.add(open.from)
    const infoNode = node.firstChild?.nextSibling
    if (infoNode?.name !== 'CodeInfo') return
    const mark = node.lastChild
    const closed = mark?.name === 'CodeMark'
    let last = doc.lineAt(closed ? mark.from : node.to)
    // Markdown-it does not count an unterminated whitespace-only EOF row.
    if (!closed && node.to === doc.length && /^[ \t]*$/.test(last.text)) last = doc.line(last.number - 1)
    const fenceLines = last.number - open.number + 1
    const bodyLines = fenceLines - (closed ? 2 : 1)
    if (bodyLines <= 0 || bodyLines > maxLines) return
    const info = doc.sliceString(infoNode.from, infoNode.to)
    if (resolveCodeLanguage(info)?.id !== 'markdown' || !isVisible(open.from, last.to, info)) return
    const cached = cache?.get(node.from)
    if (cached !== undefined) {
      rememberFence(cache!, node.from, cached)
      if (cached) out.push(cached)
      return
    }
    const fragment = doc.sliceString(open.from, last.to)
    // Use the same CommonMark fence de-indent rule as Reading, including
    // tabs partially consumed by list or quote indentation.
    const parser = (fenceParser ??= new MarkdownIt('commonmark'))
    const normalized = (context: SyntaxNode | null) => {
      const prefix = listContextLines(doc, context, open.number)
      // Terminate the physical last line so removing the parser's final LF
      // won't discard an empty body row at a container boundary.
      const input = [...prefix, fragment, ''].join('\n')
      // The same fence can move in a new Text version after an unrelated edit.
      // Only the exact fragment and its container prefixes affect normalization.
      const key = `${prefix.length}\0${input}`
      let code = normalizedFences.get(key)
      if (code === undefined) {
        const target = parser.parse(input, {}).find((token) => token.type === 'fence' &&
          token.map?.[0] === prefix.length && token.map[1] === prefix.length + fenceLines)
        code = target?.content.replace(/\n$/, '') ?? null
      }
      rememberFence(normalizedFences, key, code)
      return code
    }
    let code = normalized(node.parent)
    if (code === null) {
      const item = quotedPreviousListItem(node)
      if (item) code = normalized(item)
    }
    const start = open.to + 1
    const bodyEnd = closed ? last.from - 1 : last.to
    const source = code === null ? null : { code, raw: fragment.slice(start - open.from, bodyEnd - open.from), start }
    if (!cache) {
      cache = new Map()
      fenceSources.set(doc, cache)
    }
    rememberFence(cache, node.from, source)
    if (source) out.push(source)
  }
  for (const { from, to } of visible) {
    if (to > bodyFrom) visit(tree.topNode, Math.max(from, bodyFrom), to)
  }
  return out
}

/** After a quote marker, Markdown-it can consume only part of a Tab. It may
 * still be inside the preceding list even when Lezer ended that list. */
function quotedPreviousListItem(fence: SyntaxNode): SyntaxNode | null {
  if (fence.parent?.name !== 'Blockquote') return null
  let before = fence.prevSibling
  while (before?.name === 'QuoteMark') before = before.prevSibling
  if (before?.name !== 'BulletList' && before?.name !== 'OrderedList') return null
  return before.lastChild
}

/** Retain only the structural list openers before this one fence. Ancestor
 * prose or earlier code is unnecessary; the parser gets the actual list
 * numbers, padding and quote prefixes without scanning sibling content. */
function listContextLines(doc: Text, outer: SyntaxNode | null, openingLine: number): string[] {
  const byLine = new Map<number, string[]>()
  for (let parent = outer; parent; parent = parent.parent) {
    if (parent.name !== 'ListItem') continue
    const mark = parent.firstChild
    if (mark?.name !== 'ListMark') continue
    const line = doc.lineAt(mark.from)
    if (line.number === openingLine || byLine.has(line.number)) continue
    const markerEnd = mark.to - line.from
    const tail = line.text.slice(markerEnd)
    const space = /^[ \t]*/.exec(tail)![0]
    if (space.length === tail.length) {
      // An empty item has one column of padding regardless of its trailing
      // whitespace. A placeholder changes that, and a blank can end the list.
      byLine.set(line.number, [line.text])
      continue
    }
    const before = line.text.slice(0, markerEnd)
    const quote = before.lastIndexOf('>')
    // A synthetic blank separates ordered sublists without breaking a
    // containing quote or replaying an ancestor's list marker.
    const blank = before.slice(0, quote + 1).replace(/[^> \t]/g, ' ')
    byLine.set(line.number, [before + (space || ' ') + 'item', blank])
  }
  return [...byLine].sort(([a], [b]) => a - b).flatMap(([, lines]) => lines)
}

// Keep the lexical palette and add only source-coordinate paint ranges. In
// particular a delimiter inside another span (the ** in ==**text**==) stays raw.
const INLINE_STYLES: Readonly<Record<string, string>> = {
  StrongEmphasis: 'tok-md-strong',
  Emphasis: 'tok-md-emphasis',
  Strikethrough: 'tok-md-strike',
  Highlight: 'tok-md-highlight',
  InlineCode: 'tok-md-inline-code',
}
const RAW_NODES = new Set([
  'EmphasisMark', 'StrikethroughMark', 'HighlightMark', 'CodeMark', 'QuoteMark',
  'HeaderMark', 'LinkMark', 'LinkLabel', 'LinkTitle',
  'FencedCode', 'CodeBlock', 'Image', 'Table', 'HTMLBlock', 'HTMLTag',
])

interface Boundary {
  at: number
  cls: string
  delta: 1 | -1
}

export function markdownCodeStyles(tree: Tree, code: string, lexical: CodeTokenRange[]): CodeHighlighting {
  const boundaries: Boundary[] = []
  const quoteLineStarts: number[] = []
  const references = new Set<string>()
  const links: SyntaxNode[] = []
  const add = (from: number, to: number, cls: string) => {
    if (from < to) boundaries.push({ at: from, cls, delta: 1 }, { at: to, cls, delta: -1 })
  }
  const referenceKey = (label: SyntaxNode) => normalizeReferenceLabel(code.slice(label.from + 1, label.to - 1))
  tree.iterate({
    enter(ref) {
      const { name, from, to } = ref
      if (RAW_NODES.has(name)) {
        add(from, to, '') // mask shallow styles, not the existing tok-* colors
        return false
      }
      const cls = INLINE_STYLES[name]
      if (cls) {
        const node = ref.node
        if (node.firstChild && node.lastChild) add(node.firstChild.to, node.lastChild.from, cls)
        return
      }
      const heading = /^(?:ATX|Setext)Heading([1-6])$/.exec(name)
      if (heading) add(from, to, `tok-md-heading-${heading[1]}`)
      switch (name) {
        case 'HorizontalRule':
          add(from, to, 'tok-md-rule')
          break
        case 'ListMark':
        case 'TaskMarker':
          add(from, to, 'tok-md-list')
          break
        case 'Paragraph': {
          // Lezer's TaskMarker requires following whitespace. A lone [x]/[ ]
          // at the start of a real item is also a useful task example.
          if (to - from === 3 && /^\[[ xX]\]$/.test(code.slice(from, to)) &&
              ref.node.prevSibling?.name === 'ListMark') {
            add(from, to, 'tok-md-list')
            // Its optional [x] shortcut-link node must not mask the brackets.
            return false
          }
          break
        }
        case 'Blockquote': {
          let start = from === 0 ? 0 : code.lastIndexOf('\n', from - 1) + 1
          if (start <= (quoteLineStarts.at(-1) ?? -1)) break // nested inside an already covered quote
          while (start < to) {
            quoteLineStarts.push(start)
            const end = code.indexOf('\n', start)
            if (end < 0 || end >= to) break
            start = end + 1
          }
          break
        }
        case 'LinkReference': {
          const label = ref.node.getChild('LinkLabel')
          if (label) references.add(referenceKey(label))
          return false
        }
        case 'Link':
          links.push(ref.node)
          break
        case 'Autolink': {
          const url = ref.node.getChild('URL')
          if (url) add(url.from, url.to, 'tok-md-link')
          break
        }
        case 'URL':
          if (ref.node.parent?.name === 'Link') add(from, to, '')
          break
      }
    },
  })
  // Forward definitions are valid; undefined bracketed text is not a link.
  for (const link of links) {
    const [open, close] = link.getChildren('LinkMark')
    if (!open || !close) continue
    const label = link.getChild('LinkLabel')
    const defined = label && label.to - label.from > 2
      ? references.has(referenceKey(label))
      : references.has(normalizeReferenceLabel(code.slice(open.to, close.from)))
    if ((!label && close.to < link.to) || defined) add(open.to, close.from, 'tok-md-link')
  }
  if (!boundaries.some(({ cls }) => cls !== '')) return { tokens: lexical, quoteLineStarts }
  for (const token of lexical) add(token.from, token.to, token.cls)
  boundaries.sort((a, b) => a.at - b.at)
  const active = new Map<string, number>()
  const tokens: CodeTokenRange[] = []
  let from = 0
  for (const { at, cls, delta } of boundaries) {
    if (from < at && active.size) {
      const masked = active.has('')
      const classes = [...active.keys()].filter((key) => key && (!masked || !key.startsWith('tok-md-'))).join(' ')
      if (classes) tokens.push({ from, to: at, cls: classes })
    }
    const count = (active.get(cls) ?? 0) + delta
    if (count) active.set(cls, count)
    else active.delete(cls)
    from = at
  }
  return { tokens, quoteLineStarts }
}
