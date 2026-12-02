// 块级 HTML 边界共享事实源（#567/T02，规格「HTML 范围与源文」）：
// - 以原文 Lezer HTMLBlock 为候选。独立 div 外壳和跨空行的显式闭合区间
//   两端同源，均不消费 Markdown 代码、容器或阅读预处理产生的伪候选。
// - 容器排除（引用/列表内的 html 块两端一致降级为源码呈现）：Lezer 侧
//   按祖先链排除；markdown-it 侧天然只消费顶层 token（readingBlocks 的
//   level-0 token 循环）。该边界移入容器属后续票，不随本票顺手放宽。
// - 纯 <style> 块（Q6A）：Live 源码常显不占位、Reading 隐藏（T04 收集器
//   从源文装载）。判定是解析器已界定块内的形态检查，不是嵌套猜测。
import { TreeFragment, type Input, type SyntaxNode, type Tree } from '@lezer/common'
import type { MarkdownParser } from '@lezer/markdown'
import { matchHtmlTagAt, matchRawHtmlNonElementAt } from './htmlInline'

/** 一个顶层 HTML 块的源文区间（LF 全文 UTF-16 offset，end 不含） */
export interface HtmlBlockSpan {
  from: number
  to: number
}

export interface HtmlDivWrapper {
  open: number
  close: number
  align: string | undefined
}

/** null 开标签对齐值表示属性不受支持，但仍占用相应的闭标签。 */
type HtmlDivTag = { align: string | undefined | null } | 'close'
export type HtmlDivBlock = HtmlDivTag | { hasUnpairedDiv: () => boolean } | null

const DIV_TAG_START = /<\/?div(?=[\s/>]|$)/i
const DIV_TAG_AT = new RegExp(DIV_TAG_START.source, 'iy')

// HTML 的原始文本及 RCDATA 元素：其中看似 div 的字符串不是标签。
const RAW_TEXT_END: Readonly<Record<string, RegExp>> = Object.fromEntries(
  ['script', 'style', 'title', 'textarea', 'iframe', 'xmp', 'noembed', 'noframes']
    .map((name) => [name, new RegExp(`</${name}[\\t\\n\\r\\f ]*>`, 'gi')]),
)

/** 只有整个块恰为一行 div 标签时，才可能成为外壳端点。 */
export function standaloneHtmlDivTag(source: string): HtmlDivTag | null {
  const text = source.trim()
  DIV_TAG_AT.lastIndex = 0
  if (!DIV_TAG_AT.test(text) || text.includes('\n')) return null
  const tag = matchHtmlTagAt(text, 0, text.length)
  if (tag?.end !== text.length || tag.kind === 'atomic') return null
  if (tag.kind === 'close') return 'close'
  const attrs = /^<div(?:[ \t]+align[ \t]*=[ \t]*(["']?)(left|center|right|justify)\1)?[ \t]*>$/i.exec(text)
  return { align: attrs ? attrs[2]?.toLowerCase() : null }
}

/** 分类一个原文 HTML 块。不完整的 div 可能占用块外闭标签，阻断跨块配对。 */
export function classifyHtmlDivBlock(source: string): HtmlDivBlock {
  const tag = standaloneHtmlDivTag(source)
  if (tag !== null || !DIV_TAG_START.test(source)) return tag
  // 只有前面已有待配对的外壳才扫描原生内块；坐标映射保留这份源文分类。
  let unpaired: boolean | undefined
  return { hasUnpairedDiv: () => unpaired ??= hasUnpairedDiv(source) }
}

function hasUnpairedDiv(text: string): boolean {
  const end = text.length
  const foreign: string[] = []
  let depth = 0
  for (let at = text.indexOf('<'); at !== -1;) {
    const rawEnd = matchRawHtmlNonElementAt(text, at, end)
    if (rawEnd !== null) {
      at = text.indexOf('<', rawEnd)
      continue
    }
    const tag = matchHtmlTagAt(text, at, end)
    if (tag === null) {
      if (text.startsWith('<!--', at)) break // 未闭注释的余部仍是字面内容
      DIV_TAG_AT.lastIndex = at
      if (DIV_TAG_AT.test(text)) return true // 半截 div 标签可能是正在编辑的开界
      at = text.indexOf('<', at + 1)
      continue
    }
    if (tag.name === 'div') {
      // div 不是 void 元素，HTML 中的 <div/> 也不会闭合它。
      depth += tag.kind === 'close' ? -1 : 1
      if (depth < 0) return true
    }
    if (tag.name === 'svg' || tag.name === 'math') {
      if (tag.kind === 'open') foreign.push(tag.name)
      if (tag.kind === 'close' && foreign.at(-1) === tag.name) foreign.pop()
    }
    let next = tag.end
    // HTML 的 <title/> 不闭合；SVG/MathML 中的自闭合标签不消费后续块内容。
    if ((tag.kind === 'open' || (tag.kind === 'atomic' && foreign.length === 0)) && Object.hasOwn(RAW_TEXT_END, tag.name)) {
      const close = RAW_TEXT_END[tag.name]!
      close.lastIndex = next
      next = close.test(text) ? close.lastIndex : end
    }
    at = text.indexOf('<', next)
  }
  return depth !== 0
}

/** 配对已经由 Markdown 解析器切开的独立 div 标签。索引用首尾块起点，正文仍由原解析器处理。 */
export function htmlDivWrappersOf(
  blocks: Iterable<{ from: number; div: HtmlDivBlock }>,
): ReadonlyMap<number, HtmlDivWrapper> {
  const wrappers = new Map<number, HtmlDivWrapper>()
  const stack: Array<{ from: number; align: string | undefined | null }> = []
  for (const { from, div } of blocks) {
    if (div === 'close') {
      const open = stack.pop()
      if (open && open.align !== null) {
        const pair = { open: open.from, close: from, align: open.align }
        wrappers.set(pair.open, pair)
        wrappers.set(pair.close, pair)
      }
    } else if (div !== null) {
      if ('align' in div) stack.push({ from, align: div.align })
      else if (stack.length > 0 && div.hasUnpairedDiv()) stack.length = 0
    }
  }
  return wrappers
}

interface BlockTag {
  from: number
  end: number
  name: string
  kind: 'open' | 'close' | 'atomic' | 'opaque-tail' | 'text'
}

/** 块内标签坐标可随源文分类复用，不因 Live 光标移动或块外编辑重新词法扫描。 */
export function htmlBlockTagReader(source: string): () => readonly BlockTag[] {
  let tags: BlockTag[] | undefined
  return () => tags ??= scanBlockTags(source)
}

/** 同一词法边界加上可绘制原生文字；raw text 的值、注释、声明不加标记。 */
export function nativeHtmlContentTokens(source: string): readonly BlockTag[] {
  return scanBlockTags(source, true)
}

function scanBlockTags(source: string, withText = false): BlockTag[] {
  const tags: BlockTag[] = []
  let textFrom = 0
  const addText = (end: number): void => {
    if (!withText) return
    const firstContent = source.slice(textFrom, end).search(/\S/)
    if (firstContent >= 0) tags.push({ name: '', kind: 'text', from: textFrom + firstContent, end })
  }
  for (let at = source.indexOf('<'); at !== -1;) {
    const rawEnd = matchRawHtmlNonElementAt(source, at, source.length)
    if (rawEnd !== null) {
      addText(at)
      textFrom = rawEnd
      at = source.indexOf('<', rawEnd)
      continue
    }
    const tag = matchHtmlTagAt(source, at, source.length)
    if (!tag) {
      if (source.startsWith('<!--', at)) {
        addText(at)
        tags.push({ from: at, end: source.length, name: '', kind: 'opaque-tail' })
        return tags
      }
      at = source.indexOf('<', at + 1)
      continue
    }
    addText(at)
    tags.push({ from: at, ...tag })
    let next = tag.end
    if (tag.kind === 'open' && Object.hasOwn(RAW_TEXT_END, tag.name)) {
      const close = RAW_TEXT_END[tag.name]!
      close.lastIndex = next
      const match = close.exec(source)
      if (!match) return tags // 活跃的原始文本元素由跨块配对栈接续
      next = close.lastIndex
      tags.push({ from: match.index, end: next, name: tag.name, kind: 'close' })
    }
    textFrom = next
    at = source.indexOf('<', next)
  }
  addText(source.length)
  return tags
}

/** Markdown 产生的是流内容。结构化或字面容器（如 table、svg、p、summary）里的空行保持原生。 */
const MARKDOWN_HTML_PARENTS = new Set([
  'article', 'aside', 'blockquote', 'dd', 'details', 'div', 'fieldset', 'figcaption', 'figure',
  'footer', 'form', 'header', 'li', 'main', 'nav', 'section', 'td', 'th',
])

export interface PairedHtmlBlock extends HtmlBlockSpan {
  openingChunk: HtmlBlockSpan
  closingChunk: HtmlBlockSpan
  markdownGaps: readonly HtmlBlockSpan[]
}

/** 只合并有实际闭标签的组，保留外层 HTML 自己的语法。空行从此只是
 * 子内容的 Markdown 边界，不再是这对标签的边界。纯 div / align 外壳
 * 仍走独立块继承对齐的既有路径。 */
export function pairedHtmlBlocksOf(chunks: readonly (HtmlBlockSpan & {
  source: string
  div: HtmlDivBlock
  tags: () => readonly BlockTag[]
})[]): PairedHtmlBlock[] {
  if (chunks.length < 2) return []
  const stack: Array<{ name: string; chunk: typeof chunks[number]; candidate: boolean; firstGap: number }> = []
  const gaps: HtmlBlockSpan[] = []
  const pairs: Array<Omit<PairedHtmlBlock, 'markdownGaps'> & { firstGap: number; lastGap: number }> = []
  let previous: HtmlBlockSpan | undefined
  for (const chunk of chunks) {
    const legacyDiv = chunk.div !== null && chunk.div !== 'close' &&
      'align' in chunk.div && chunk.div.align !== null
    const parent = stack.at(-1)
    if (previous && parent && MARKDOWN_HTML_PARENTS.has(parent.name)) {
      gaps.push({ from: previous.to, to: chunk.from })
    }
    for (const tag of chunk.tags()) {
      const raw = stack.at(-1)
      if (raw && Object.hasOwn(RAW_TEXT_END, raw.name) &&
          (tag.kind !== 'close' || tag.name !== raw.name)) continue
      if (tag.kind === 'opaque-tail') {
        stack.length = 0
      } else if (tag.kind === 'open') {
        stack.push({ name: tag.name, chunk, candidate: stack.at(-1)?.chunk !== chunk && !legacyDiv, firstGap: gaps.length })
      } else if (tag.kind === 'close') {
        let index = stack.length - 1
        while (index >= 0 && stack[index]!.name !== tag.name) index--
        if (index < 0) continue
        const open = stack[index]!
        stack.length = index
        if (!open.candidate || open.chunk === chunk) continue
        // 结束行的原生兄弟节点仍属于本块；下一行恢复各自的 Markdown 分块。
        const newline = chunk.source.indexOf('\n', tag.end)
        pairs.push({
          from: open.chunk.from, to: newline < 0 ? chunk.to : chunk.from + newline,
          openingChunk: open.chunk, closingChunk: chunk, firstGap: open.firstGap, lastGap: gaps.length,
        })
      }
    }
    previous = chunk
  }
  // 外层一次净化并装配，内层标签继续由同一 DOM 解析；绝不发射交叠替换。
  const out: PairedHtmlBlock[] = []
  for (const pair of pairs.sort((a, b) => a.from - b.from || b.to - a.to)) {
    if (pair.from < (out.at(-1)?.to ?? 0)) continue
    out.push({ from: pair.from, to: pair.to, openingChunk: pair.openingChunk, closingChunk: pair.closingChunk,
      markdownGaps: gaps.slice(pair.firstGap, pair.lastGap) })
  }
  return out
}

/** 找出解析边界而非文本改变的区间；两个端点集都已映射到同一份新文档。 */
export function changedHtmlBoundaries(
  before: ReadonlyMap<number, number>, after: ReadonlyMap<number, number>,
): HtmlBlockSpan[] {
  const changed: HtmlBlockSpan[] = []
  for (const [from, end] of before) {
    const next = after.get(from)
    if (end !== next) changed.push({ from, to: Math.max(end, next ?? from) })
  }
  for (const [from, to] of after) {
    if (!before.has(from)) changed.push({ from, to })
  }
  return changed
}

export interface PairedHtmlParseSeed {
  fragments: readonly TreeFragment[]
  ends: ReadonlyMap<number, number>
}

/** 先以 stock 块为候选，再让两端按已匹配的闭标签行重切尾部。
 * 重切后可能露出相邻容器的开标签；每轮只新增或收短已证实的 HTML 块终点，
 * 不预先把任何未验证的尾部当作 HTML。只有同边界的呈现片段才能重用。 */
export function pairedHtmlBoundaryPlan(
  parser: MarkdownParser, input: Input | string, raw: Tree, bodyStart: number, tailOnly = false,
  seed?: PairedHtmlParseSeed,
): { tree: Tree; pairs: PairedHtmlBlock[]; ends: ReadonlyMap<number, number> } {
  const read = typeof input === 'string' ? (from: number, to: number) => input.slice(from, to)
    : (from: number, to: number) => input.read(from, to)
  const ends = new Map<number, number>()
  let tree = raw
  let reuse = seed
  for (;;) {
    const nodes = tree.topNode.getChildren('HTMLBlock').filter(({ from }) => from >= bodyStart)
    const chunks = nodes.map(({ from, to }) => ({ from, to, source: read(from, to) }))
    if (chunks.length < 2 || (tailOnly && ends.size === 0 &&
        !chunks.some(chunk => /<\/[A-Za-z][^\n]*\n/.test(chunk.source)))) {
      return { tree, pairs: [], ends }
    }
    const pairs = pairedHtmlBlocksOf(chunks.map(chunk => ({ ...chunk,
      div: classifyHtmlDivBlock(chunk.source), tags: htmlBlockTagReader(chunk.source) })))
    let changed = false
    for (const pair of pairs) {
      const from = pair.closingChunk.from
      if (pair.to < pair.closingChunk.to && pair.to < (ends.get(from) ?? Infinity)) {
        ends.set(from, pair.to)
        changed = true
      }
    }
    if (!changed) return { tree, pairs, ends }
    const invalidations: HtmlBlockSpan[] = []
    for (const span of changedHtmlBoundaries(reuse?.ends ?? new Map(), ends).sort((a, b) => a.from - b.from)) {
      const previous = invalidations.at(-1)
      if (previous && span.from <= previous.to) previous.to = Math.max(previous.to, span.to)
      else invalidations.push(span)
    }
    const fragments = TreeFragment.applyChanges(reuse?.fragments ?? TreeFragment.addTree(raw),
      invalidations.map(({ from, to }) => ({ fromA: from, toA: to, fromB: from, toB: to })), 0)
    tree = parser.configure({ parseBlock: [{
      name: 'VsidianPairedHtmlEnd',
      before: 'VsidianHtmlClosingLine',
      parse(cx, line) {
        const from = cx.lineStart + line.pos
        const to = ends.get(from)
        if (cx.parentType().name !== 'Document' || to === undefined) return false
        while (cx.nextLine() && cx.prevLineEnd() < to) { /* 保留原生块的有效前缀 */ }
        cx.addElement(cx.elt('HTMLBlock', from, to))
        return true
      },
    }] }).parse(input, fragments)
    reuse = { ends: new Map(ends), fragments: TreeFragment.addTree(tree) }
  }
}

/** 容器节点名：其内的 HTMLBlock 不属于「顶层 HTML 块」（两端一致边界） */
const CONTAINER_NODE_NAMES = new Set(['Blockquote', 'ListItem'])

/**
 * Lezer 树的顶层 HTMLBlock 节点区间（升序）：跳过引用/列表容器内的
 * HTMLBlock（容器内 html 降级为源码——Reading 侧 markdown-it 只在顶层
 * token 循环消费 html_block，两端同边界）。Comment/CommentBlock 是独立
 * 节点名，天然不进本扫描（HTML 注释沿用既有规则）。
 */
export function topLevelHtmlBlockSpansOfTree(tree: Tree): HtmlBlockSpan[] {
  const out: HtmlBlockSpan[] = []
  const visit = (node: SyntaxNode, inContainer: boolean): void => {
    const nextInContainer = inContainer || CONTAINER_NODE_NAMES.has(node.name)
    if (!inContainer && node.name === 'HTMLBlock') {
      out.push({ from: node.from, to: node.to })
      return // HTMLBlock 内部无子 Markdown 节点，不递归
    }
    for (let child = node.firstChild; child; child = child.nextSibling) {
      visit(child, nextInContainer)
    }
  }
  visit(tree.topNode, false)
  return out
}

/**
 * 纯 `<style>` 块判定（Q6A，ADR-0019 决定 7）：块源文（解析器已界定）
 * 整体恰为一个 style 元素（允许首尾空白与属性）。多元素、混排其他内容
 * 或未闭合形态不命中——按普通 html 块走渲染降级路径（保守方向：不把
 * 混排块误判为纯样式块而隐藏内容）。形态检查不递归——style 元素内容
 * 不含 `<style` 即视为单个元素。
 */
export function isPureStyleHtmlBlock(source: string): boolean {
  if (!/^\s*<style\b/i.test(source) || !/<\/style\s*>\s*$/i.test(source)) {
    return false
  }
  // 去掉首尾的 <style …> 开标签与 </style> 闭标签后，体内不得再有 <style
  const openEnd = source.indexOf('>', source.indexOf('<style'))
  const closeStart = source.toLowerCase().lastIndexOf('</style')
  if (openEnd < 0 || closeStart < 0 || openEnd >= closeStart) {
    return false
  }
  return !/<style\b/i.test(source.slice(openEnd + 1, closeStart))
}
