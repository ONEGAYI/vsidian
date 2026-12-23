// Markdown 文档工具（工单 #8）：live 装饰与阅读视图共用的文档级判定与
// 语法树查询。
//
// 职责：
// - frontmatterRange：`---` 头块的边界判定。live 装饰与阅读切块必须用同
//   一判定——frontmatter 内的 `#`、列表等不作为 Markdown 语法呈现（两视
//   图语义一致的边界来源），frontmatter 本体按源码呈现（局部降级语义）
// - markdownTreeParser：直接基于 @lezer/markdown 的 GFM/Subscript/Superscript/
//   Emoji 解析器配置（与 @codemirror/lang-markdown 的 markdownLanguage.parser
//   文法等价，但不拉入 @codemirror/view 等 DOM 视图库），live 装饰与宿主解析
//   的唯一语义来源；#105 起追加 Highlight 扩展（`==高亮==`）
// - docInput：CM6 Text → @lezer Input（lineChunks 形态）。解析直接读
//   Text 的行结构，不为每次解析复制整篇字符串
// - visitRange / chainAt：语法树区间查询，基于 childAfter（TreeBuffer 上
//   为二分查找）的下降遍历——查询成本与区间大小和树深度相关，不随文档
//   体量线性增长（装饰增量维护的性能前提，见 ADR-0005）
import type { Text } from '@codemirror/state'
import {
  Emoji,
  GFM,
  parser as baseMarkdownParser,
  Subscript,
  Superscript,
  type BlockContext,
  type InlineContext,
  type Line,
  type MarkdownConfig,
  type MarkdownParser,
} from '@lezer/markdown'
import { NodeProp, type Input, type SyntaxNode, type Tree } from '@lezer/common'
import { scanMathInLine, type MathLinkLabel, type MathLinkRanges, type QuoteMarkAt } from './math'
import { normalizeReferenceLabel } from './wikilink'
import { isStandaloneHtmlClosingLine } from './htmlInline'
import { childListContentColumn, LIST_INDENT_COLUMNS, listMarkerEndAt } from './listPrefix'
import { extractFenceSpansFromParsedText, locateGraphicFenceCodeInSpans, type FenceSpan } from './mermaid'

/** 源文本区间（UTF-16 offset，end 不含）——与协议 SerChange 坐标同构 */
export interface SourceRange {
  start: number
  end: number
}

/** 区分缩进中的真实引用标记和代码中的字面 `>`。 */
export function parsedQuoteMarks(tree: Tree | undefined): QuoteMarkAt | undefined {
  return tree && (pos => tree.resolve(pos, 1).name === 'QuoteMark')
}

/** 高亮定界符（#105）：配对解析为 Highlight 节点、定界符转 HighlightMark。
 *  形态为结构化字面量（DelimiterType 兼容），避免为本扩展引入未声明的
 *  @lezer/markdown 直接依赖 */
const HighlightDelim = { resolve: 'Highlight', mark: 'HighlightMark' }

/**
 * 高亮定界符宽松 flanking 判定（#149）：定界符内侧（内容侧）紧贴字符非
 * 空白即放行——标点附着性与外侧字符不参与判定。基准取 Obsidian 的宽松
 * 侧（用户已确认 `跨格==**建立**==选区后` 正常渲染高亮+粗体）：外贴汉
 * 字/字母、内贴另一行内标记符号（`*` `=` `~` `` ` `` 均为标点）的外层
 * 照常配对，不再按 CommonMark 标点 flanking 拒配。空串（定界符贴块边
 * 界）按空白拒绝。live 侧（Highlight 扩展的 canOpen/canClose）与阅读侧
 * （markdown-it 高亮规则的 open/close 内侧检查）共用本函数——两端判定
 * 同源，对拍一致性由 readingMarkdown 单测钉住；残缺、空格紧贴、代码上
 * 下文等拒绝项在各自配对逻辑里，不经此函数。
 */
export function highlightFlankOk(inner: string): boolean {
  return inner !== '' && !/\s/u.test(inner)
}

/**
 * 正文与 Markdown 围栏共用的 `==高亮==` 行内扩展（#105）。
 * 照 GFM Strikethrough 的 delimiter 机制，连续两个
 * `=` 按 highlightFlankOk 的宽松 flanking 判定 open/close（#149 起从
 * CommonMark 标点口径放宽为 Obsidian 基准：内侧紧贴空白禁配、标点不参
 * 与判定），配对产 Highlight 节点（首末 HighlightMark 夹内容区间）。残
 * 缺与空格紧贴形态不配对（普通文本降级）；`=` 的块级语义（Setext 下划
 * 线）在块层先行解析，不受 inline 扩展影响；代码上下文（行内/围栏）内
 * 容为字面文本天然不产节点。live 装饰、大纲透传与 webview/formatOperations
 * 的两态切换共用本语义来源（docs/specs/symbol-input.md 行内围栏扩展约定
 * 的 node 登记）。
 */
export const markdownHighlightExtension: MarkdownConfig = {
  defineNodes: [
    { name: 'Highlight' },
    { name: 'HighlightMark' },
  ],
  parseInline: [
    {
      name: 'Highlight',
      parse(cx: InlineContext, next: number, pos: number) {
        if (next !== 61 /* '=' */ || cx.char(pos + 1) !== 61) {
          return -1
        }
        // #149 宽松 flanking（Obsidian 基准）：内侧紧贴空白禁配、标点
        // 附着性不参与判定——经 highlightFlankOk 与阅读侧 markdown-it
        // 高亮规则同源（canOpen 查开后字符、canClose 查开前字符）
        return cx.addDelimiter(HighlightDelim, pos, pos + 2,
          highlightFlankOk(cx.slice(pos + 2, pos + 3)),
          highlightFlankOk(pos > 0 ? cx.slice(pos - 1, pos) : ''))
      },
      after: 'Emphasis',
    },
  ],
}

interface ListItemFrame {
  value: number
  hash: number
  hashProp: [[NodeProp<number>, number]]
}
type ListContext = BlockContext & { block: ListItemFrame; stack: ListItemFrame[]; readLine(): void }
type ContextLine = Line & { depth: number }
type ContainerSkip = (frame: ListItemFrame, cx: ListContext, line: ContextLine) => boolean
type NativeListParser = MarkdownParser & {
  blockNames: readonly string[]
  blockParsers: readonly ((cx: BlockContext, line: Line) => boolean | null)[]
  skipContextMarkup: Record<number, ContainerSkip>
}

/**
 * Lezer 1.7.2 没有覆盖内置 ListItem 续行判定的公开扩展点。仅在本解析器上
 * 修正两个列表容器读取的内容列，标记、分组、树节点和增量解析仍由原规则负责。
 */
function withTwoColumnListChildren(parser: MarkdownParser): MarkdownParser {
  const base = parser as NativeListParser
  const columns = new WeakMap<ListItemFrame, { marker: number; content: number }>()
  const inFence = new WeakSet<BlockContext>()
  const quoteColumn = (line: Line): number => {
    const quote = line.pos > 0 ? line.text.lastIndexOf('>', line.pos - 1) : -1
    return quote < 0 ? 0 : line.countIndent(quote + (/[ \t]/.test(line.text[quote + 1] ?? '') ? 2 : 1))
  }
  const lists = ['BulletList', 'OrderedList']
  const listParsers = lists.map(name => {
    const parse = base.blockParsers[base.blockNames.indexOf(name)]!
    return { name, parse(cx: BlockContext, line: Line) {
      const marker = line.indent
      const baseColumn = line.baseIndent
      const quote = quoteColumn(line)
      const result = parse(cx, line)
      if (result === null) {
        const item = (cx as ListContext).block
        const plan = { marker: marker - quote, content: baseColumn + item.value - quote }
        columns.set(item, plan)
        // 原上下文键只含相对正文列。等宽地改动缩进和标记后空白时，正文
        // 列可以不变，但能入列的子项已变；后续块的旧 fragment 不能复用。
        item.hash = (Math.imul(Math.imul(item.hash, 31) + plan.marker, 31) + plan.content) | 0
        item.hashProp = [[NodeProp.contextHash, item.hash]]
      }
      return result
    } }
  })
  const parseFence = base.blockParsers[base.blockNames.indexOf('FencedCode')]!
  const configured = base.configure({ parseBlock: [...listParsers, {
    name: 'FencedCode',
    parse(cx, line) {
      if (cx.depth === 1 || (line.next !== 96 && line.next !== 126)) return parseFence(cx, line)
      inFence.add(cx)
      let result: boolean | null
      try { result = parseFence(cx, line) } finally { inFence.delete(cx) }
      // 原生围栏在正文列退缩进时结束，但留在当前行。重新解析该行的容器
      // 前缀，使围栏外的两格子项仍能归入父列表；围栏内不按标记放宽。
      if (result && (line as ContextLine).depth < cx.depth && listMarkerEndAt(line.text, line.pos) >= 0) {
        (cx as ListContext).readLine()
      }
      return result
    },
  }] }) as NativeListParser

  const skips = { ...configured.skipContextMarkup }
  const withContentColumn = (cx: ListContext, itemDepth: number, line: Line, read: () => boolean): boolean => {
    const item = cx.stack[itemDepth]
    if (!item) return read()
    const original = item.value
    const plan = columns.get(item)
    if (!plan) return read()
    const quote = quoteColumn(line)
    const indent = line.indent - quote
    // 只有仍够到实际后代正文列的行才继承其较窄的内容列。按 List → Item
    // 两层步进，遇到引用等其它容器停下；独立围栏和引用不被外层列表吞掉。
    let ordinary = plan.content
    for (let depth = itemDepth + 2; depth < cx.depth; depth += 2) {
      const child = columns.get(cx.stack[depth]!)
      if (!child || child.marker + LIST_INDENT_COLUMNS >= ordinary) break
      if (indent >= child.content) ordinary = Math.min(ordinary, child.content)
    }
    const content = indent < ordinary && !inFence.has(cx) && listMarkerEndAt(line.text, line.pos) >= 0
      ? childListContentColumn(plan.marker, ordinary, indent)
      : ordinary
    item.value = Math.max(0, quote + content - line.baseIndent)
    try { return read() } finally { item.value = original }
  }
  for (const name of [...lists, 'ListItem']) {
    const id = configured.nodeSet.types.find(type => type.name === name)!.id
    const skip = skips[id]!
    skips[id] = (frame, cx, line) => {
      const itemDepth = line.depth + (name === 'ListItem' ? 0 : 1)
      return withContentColumn(cx, itemDepth, line, () => skip(frame, cx, line))
    }
  }
  configured.skipContextMarkup = skips
  return configured
}

export const FOOTNOTE_DEFINITION = /^( {0,3})\[\^([^\s\[\]]+)\]:[ \t]*/

export const markdownTreeParser: MarkdownParser = withTwoColumnListChildren(baseMarkdownParser.configure([
  GFM,
  Subscript,
  Superscript,
  Emoji,
  markdownHighlightExtension,
  {
    parseBlock: [{
      name: 'VsidianListChild',
      endLeaf(cx, line) {
        // 已匹配父项内允许不同编号起步；有空白的减号也是显式子项。
        // 不把有序父项内尚未补空格的单减号从 Setext 抢走。
        return cx.parentType().name === 'ListItem' &&
          (line as ContextLine).depth === cx.depth &&
          listMarkerEndAt(line.text, line.pos) >= 0 && line.text.slice(line.pos) !== '-'
      },
    }, {
      // 「[^名]: 无空格的中文正文」也符合 CommonMark 引用定义。只把正文
      // 交给行内语法，避免整段成为 URL；普通 [ref]: 地址仍走原规则。
      name: 'VsidianFootnoteDefinition',
      before: 'HTMLBlock',
      endLeaf(cx, line) {
        return line.next === 91 && cx.parentType().name === 'Document' && FOOTNOTE_DEFINITION.test(line.text)
      },
      parse(cx, line) {
        if (line.next !== 91 || cx.parentType().name !== 'Document') return false
        const match = FOOTNOTE_DEFINITION.exec(line.text)
        if (!match) return false
        const start = cx.lineStart
        const children = cx.parser.parseInline(line.text.slice(match[0].length), start + match[0].length)
        cx.nextLine()
        cx.addElement(cx.elt('Paragraph', start, cx.prevLineEnd(), children))
        return true
      },
    }, {
      name: 'VsidianHtmlClosingLine',
      before: 'HTMLBlock',
      parse(cx, line) {
        if (cx.parentType().name !== 'Document' || !isStandaloneHtmlClosingLine(line.text.slice(line.pos))) return false
        const from = cx.lineStart + line.pos
        cx.nextLine()
        cx.addElement(cx.elt('HTMLBlock', from, cx.prevLineEnd()))
        return true
      },
    }],
  },
]))

/** frontmatter 判定的有界扫描长度（B-3 截断口径单一事实源：live 装饰与
 *  阅读切块共用——结束行落在界限外时不识别，两视图一致降级为普通 Markdown） */
export const FM_SCAN_LIMIT = 8192

/** 读取待扫描的头部，多取两个 UTF-16 单元只用于确认 LF 或 CRLF 行尾。 */
export function frontmatterHeadText(doc: { length: number; sliceString(from: number, to: number): string }): string {
  return doc.sliceString(0, Math.min(doc.length, FM_SCAN_LIMIT + 2))
}

export function isFrontmatterOpenLine(line: string): boolean {
  return /^-{3}\s*$/.test(line)
}

export function isFrontmatterFenceLine(line: string): boolean {
  return /^(-{3}|\.{3})\s*$/.test(line)
}

/**
 * frontmatter 边界：文档首行恰为 `---`（容许行尾空格），且从第 2 行起
 * 存在 `---` 或 `...` 结束行时，返回 [0, 结束行行尾) 区间；否则 null
 * （未闭合不视为 frontmatter，按普通 Markdown 处理——两视图同判定）。
 * 扫描有界（FM_SCAN_LIMIT）：超长头块按未识别降级，两视图同源同判定。
 */
export function frontmatterRange(text: string): SourceRange | null {
  const lines = text.slice(0, FM_SCAN_LIMIT).split('\n')
  if (lines.length < 2 || !isFrontmatterOpenLine(lines[0]!)) {
    return null
  }
  let end = -1
  for (let i = 1; i < lines.length; i++) {
    if (isFrontmatterFenceLine(lines[i]!)) {
      end = i
      break
    }
  }
  if (end < 0) {
    return null
  }
  // 切片尾不是文档尾。命中最后一行时，须确认下一个字符确实开始换行；
  // 同行还有字母、空格等字符，说明闭合行未在扫描上限内完整结束。
  if (end === lines.length - 1 && text.length > FM_SCAN_LIMIT && text[FM_SCAN_LIMIT] !== '\n' &&
    !(text[FM_SCAN_LIMIT] === '\r' && text[FM_SCAN_LIMIT + 1] === '\n')) {
    return null
  }
  let offset = 0
  for (let i = 0; i < end; i++) {
    offset += lines[i]!.length + 1
  }
  return { start: 0, end: offset + lines[end]!.length }
}

/**
 * CM6 Text 的 @lezer Input 适配（lineChunks 契约）：chunk 返回
 * [pos, 行尾) 的内容（不含换行），pos 恰在换行处时返回单个 "\n"。
 */
export function docInput(doc: Text): Input {
  return {
    length: doc.length,
    lineChunks: true,
    chunk(pos: number): string {
      const line = doc.lineAt(pos)
      if (pos < line.to) {
        return doc.sliceString(pos, line.to)
      }
      return pos < doc.length ? '\n' : ''
    },
    read(from: number, to: number): string {
      return doc.sliceString(from, to)
    },
  }
}

/** [from, to] 相交的命名节点（前序访问，path 为不含自身的祖先链） */
export function visitRange(
  tree: Tree,
  from: number,
  to: number,
  visit: (node: SyntaxNode, path: SyntaxNode[]) => void,
): void {
  const rec = (node: SyntaxNode, path: SyntaxNode[]): void => {
    visit(node, path)
    const children = intersectingChildren(node, from, to)
    const nextPath = [...path, node]
    for (const child of children) {
      rec(child, nextPath)
    }
  }
  rec(tree.topNode, [])
}

/**
 * 行内链接 / 图片的标签边界，供正文、大纲和出链提取共用。
 * Lezer 也会把 `[fixed]` 解析为 Link。仅当 `]` 后跟目标起始标记 `(` 时
 * 才是行内形态；不能用 URL 节点判断，因为 `[文字]()` 的目标可以为空。
 */
export function inlineLinkLabelMarks(node: SyntaxNode, source: Text | string): {
  opener: SyntaxNode
  closer: SyntaxNode
} | null {
  const [opener, closer] = node.getChildren('LinkMark')
  const next = closer?.nextSibling
  if (!opener || !closer || next?.name !== 'LinkMark') {
    return null
  }
  const mark = typeof source === 'string' ? source.slice(next.from, next.to) : source.sliceString(next.from, next.to)
  return mark.startsWith('(') ? { opener, closer } : null
}

export interface MarkdownMathSource {
  doc: Text
  tree: Tree | undefined
  fm: SourceRange | null
}

const referenceLabelsByTree = new WeakMap<Tree, { doc: Text; labels: ReadonlySet<string> }>()

/** 只在公式确实尝试跨过引用标签候选时查询，不为每条视口行扫描全文。 */
function referenceLabelsOf(doc: Text, tree: Tree, bodyStart: number): ReadonlySet<string> {
  const cached = referenceLabelsByTree.get(tree)
  if (cached?.doc === doc) return cached.labels
  const labels = new Set<string>()
  tree.iterate({ from: bodyStart, enter(node) {
    if (node.name !== 'LinkReference' || node.from < bodyStart) return
    const label = node.node.getChild('LinkLabel')!
    labels.add(normalizeReferenceLabel(doc.sliceString(label.from + 1, label.to - 1)))
  } })
  referenceLabelsByTree.set(tree, { doc, labels })
  return labels
}

/** 供公式扫描使用的链接目标和标签坐标，含无 URL 的空目标与引用形式。 */
export function mathLinkRanges(line: string, base: number, source?: MarkdownMathSource): MathLinkRanges {
  const tree = source?.tree
  const targets: Array<{ from: number; to: number }> = []
  const labels: MathLinkLabel[] = []
  if (!line.includes('$') || (!tree && !line.includes('[') && !line.includes('<'))) return { targets, labels }
  const offset = tree ? base : 0
  visitRange(tree ?? markdownTreeParser.parse(line), offset, offset + line.length, (node, path) => {
    if (node.name === 'Link' || node.name === 'Image') {
      const [open, close] = node.getChildren('LinkMark')
      if (open && close) {
        const ref = node.getChild('LinkLabel')
        let referenceKey: string | null = null
        if (ref || close.to === node.to) {
          // 完整引用用第二组括号；折叠和快捷引用用第一组括号。
          const fullRef = ref && ref.to - ref.from > 2
          const from = fullRef ? ref.from + 1 : open.to
          const to = fullRef ? ref.to - 1 : close.from
          referenceKey = normalizeReferenceLabel(source && tree ? source.doc.sliceString(from, to) : line.slice(from, to))
        }
        labels.push({ from: base + open.to - offset, to: base + close.from - offset, referenceKey })
      }
    }
    const owner = path.at(-1)?.name
    if (node.name === 'URL' && (owner === 'Link' || owner === 'Image' || owner === 'Autolink')) {
      targets.push({ from: base + Math.max(node.from - offset, 0), to: base + Math.min(node.to - offset, line.length) })
    }
  })
  const hasReference = source && tree ? (key: string) =>
    referenceLabelsOf(source.doc, tree, source.fm?.end ?? 0).has(key) : undefined
  return { targets, labels, hasReference }
}

export function scanMathInMarkdownLine(line: string, base: number, source?: MarkdownMathSource) {
  return scanMathInLine(line, base, mathLinkRanges(line, base, source))
}

/**
 * ATXHeading{1..6} / SetextHeading{1..2} → 级别；其余 null。标题级判定的
 * 单一事实源（live 装饰与大纲共用，两处语义须一致——曾为两份重复实现，
 * 漂移会造成装饰与大纲的层级判定分叉）。
 */
export function headingLevelOf(name: string): number | null {
  let m = /^ATXHeading([1-6])$/.exec(name)
  if (m) {
    return Number(m[1])
  }
  m = /^SetextHeading([1-2])$/.exec(name)
  if (m) {
    return Number(m[1])
  }
  return null
}

/** node 的子节点中与 [from, to] 相交者（升序） */
function intersectingChildren(node: SyntaxNode, from: number, to: number): SyntaxNode[] {
  const out: SyntaxNode[] = []
  // childAfter：首个结束位置越过 from 的子节点（TreeBuffer 上为二分查找）
  let cur = node.childAfter(from)
  while (cur && cur.from <= to) {
    out.push(cur)
    cur = cur.nextSibling
  }
  return out
}

/** pos 处的命名节点链（根→叶） */
export function chainAt(tree: Tree, pos: number): SyntaxNode[] {
  const chain: SyntaxNode[] = []
  let node = tree.topNode
  for (;;) {
    const child = node.childAfter(pos - 1)
    if (!child || child.from > pos || child.to < pos) {
      break
    }
    chain.push(child)
    node = child
  }
  return chain
}

/** 表格内容行节点名（lezer GFM：TableHeader/TableRow）——行级表格判定的
 *  单一事实源（vaultLinkExtract / liveEmbed / embedSlots 的行扫描准入
 *  共用；#610 审查起三处私有副本归并于此） */
export const TABLE_ROW_NODE_NAMES = new Set(['TableRow', 'TableHeader'])

/** Table 或表格行的合法祖先节点名（相交判定下潜剪枝：表格只出现在
 *  这些容器下，集外节点不含表格行。若解析器新增容器名导致误漏，判定
 *  退化为原文字面行扫描——本判定引入前的既有行为，不会误判为表格行） */
const TABLE_ROW_ANCESTOR_NAMES = new Set([
  'Document', 'Table', 'Blockquote', 'BulletList', 'OrderedList', 'ListItem',
])

function findInTableContainers(
  node: SyntaxNode, from: number, to: number, matches: (name: string) => boolean,
): SyntaxNode | null {
  if (matches(node.name)) return node
  if (!TABLE_ROW_ANCESTOR_NAMES.has(node.name)) return null
  for (const child of intersectingChildren(node, from, to)) {
    const found = findInTableContainers(child, from, to, matches)
    if (found) return found
  }
  return null
}

/** 与物理行相交的表格，含分隔行；不把行首引用或列表标记当成表格内容。 */
export function tableNodeOnLine(tree: Tree, from: number, to: number): SyntaxNode | null {
  return findInTableContainers(tree.topNode, from, to, (name) => name === 'Table')
}

/** 物理行区间 [from, to) 内是否出现表格内容行节点（TableHeader/TableRow）：
 *  按「节点区间与行区间相交」而非行首节点链判定——缩进/引用/列表内表格
 *  的 TableRow 从容器前缀之后才开始，chainAt(行首) 查不到行节点（#610
 *  审查：vaultLinkExtract 与 liveEmbed/embedSlots 的行首假设同源缺陷）。 */
export function lineHasTableRow(tree: Tree, from: number, to: number): boolean {
  return findInTableContainers(tree.topNode, from, to, (name) => TABLE_ROW_NODE_NAMES.has(name)) !== null
}

/** 基于 markdownTreeParser 提取纯文本文档中全部已闭合围栏（含深层列表与引用嵌套）。 */
export function extractFenceSpansFromText(doc: string): FenceSpan[] {
  return extractFenceSpansFromParsedText(doc, markdownTreeParser.parse(doc))
}

/** 图形化围栏源码重定位（#111 弹窗刷新语义）：复用语法树围栏提取以同步覆盖深层列表围栏。 */
export function locateGraphicFenceCode(doc: string, language: string, prevCode: string): string | null {
  return locateGraphicFenceCodeInSpans(extractFenceSpansFromText(doc), language, prevCode)
}
