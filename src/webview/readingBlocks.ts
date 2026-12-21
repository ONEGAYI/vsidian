// 阅读块切分（工单 #8）：markdown-it token 流驱动的块模型。
//
// 坐标契约（#6 确立，#7/#9 依赖，本票保持不变）：
// - start/end 为 LF 全文 UTF-16 code unit offset（与协议 SerChange、
//   CodeMirror 文档定位同构），end 不含块尾换行符
// - 每个块元素携带 data-vsidian-src-start/end；#7 按需挂载以块为最小单位，
//   #9 任务勾选经 li/checkbox 的 marker 区间锚点构造精确 edit.request
//
// #8 语义升级（取代 #6 的手工行切分）：
// - 语义来源换成 markdown-it token 流（规格「阅读渲染用 markdown-it」）：
//   嵌套引用/列表、setext 标题、围栏语言等按真实 Markdown 语义切块渲染；
//   行内粗斜体/行内代码经渲染器输出语义标签（em/strong/code）
// - 安全：html:false（行内 HTML 转义、表格 br 局部放行——T03 前行内混排
//   不变）+ 块级 HTML 专用净化边界（#567/T02：htmlSanitize 白名单第一道
//   闸）+ 渲染后 DOM 纵深净化（sanitizeReadingDom 第二道闸，见
//   readingMarkdown.ts）；frontmatter 手工提取为源码块（两视图共用
//   markdownDoc.frontmatterRange，头块内 `#` 等不作为 Markdown 解析——
//   语义一致的边界）
// - 大围栏按行细分：超过 FENCE_CHUNK_LINES 行的围栏按块切分为多个挂载
//   单位（#7「超大单块」限制的缓解；细分后仍按 #7 机制挂载/回收）
// - 未定义的脚注及未支持语法（定义列表等）由 markdown-it 按普通段落文本
//   渲染——保留原文的局部源码降级，不触发整篇改写
import { Text } from '@codemirror/state'
import { frontmatterRange, markdownTreeParser, parsedQuoteMarks, type SourceRange } from '../shared/markdownDoc'
import { indexFootnotes, type Footnote } from '../shared/footnotes'
import { scanMathRanges } from '../shared/math'
import { classifyHtmlDivBlock, htmlDivWrappersOf, isPureStyleHtmlBlock, nativeHtmlContentTokens, pairedHtmlBoundaryPlan, standaloneHtmlDivTag, topLevelHtmlBlockSpansOfTree, type PairedHtmlBlock } from '../shared/htmlBlock'
import { htmlBlockRenderHtml } from './htmlSanitize'
import { maskCodeSpanPipes, quoteTableRowsDegraded } from '../shared/tableCells'
import { stripHtmlComments } from './htmlComment'
// #163 验收反馈：块 id 标记阅读隐藏（渲染前剥离，行数不变保锚点坐标系）
import { stripBlockIdMarks } from './blockIdStrip'
import { parseWikilinkInner, soleEmbedOfLine } from '../shared/wikilink'
import { refEmbedTargetIsImage } from '../shared/refContent'
import { extractFenceSpansFromParsedText, fenceBodyIndentCols, fenceCopyCode, isRenderedFenceInfo } from '../shared/mermaid'
import { codeInfoFirstWord, normalizedDiffInfo } from '../shared/codeLangs'
import { buildFrontmatterTableHtml, escapeHtml, frontmatterFencedSpans, parseFrontmatterTable } from '../shared/frontmatterTable'
import { highlightCode } from './codeHighlight'
import { t } from '../shared/i18n'
import {
  buildLineBounds,
  createMarkdownRenderer,
  renderTokenHtml,
  type NestedFenceContent,
  type ReadingRenderEnv,
} from './readingMarkdown'
import type { Env, Token } from 'markdown-it'

/** 阅读块种类（#8：完整 Markdown 语义；#12 表格独立成块；#59 公式块；
 *  #60 Mermaid 围栏整块成块；#222 嵌入独占行成块；#567（T02）块级原生
 *  HTML 成块——html_block token 不再跳过，净化后渲染） */
export type ReadingBlockKind =
  | 'frontmatter'
  | 'heading'
  | 'paragraph'
  | 'footnotes'
  | 'list'
  | 'blockquote'
  | 'code-block'
  | 'hr'
  | 'table'
  | 'math'
  | 'mermaid'
  | 'embed'
  | 'html'

/** 完整围栏的代码体坐标；同一围栏的所有分片共享，不存逐片全文。 */
export interface ReadingCodeFence {
  from: number
  to: number
  totalLines: number
  /** Markdown-it removes up to this opening indentation from each body line. */
  openingIndent?: number
}

/** 一个阅读块：源文本的 [start, end) 区间、渲染身份与内部 HTML */
export interface ReadingBlock {
  kind: ReadingBlockKind
  start: number
  end: number
  /** 该块的内部 HTML（markdown-it 渲染产物或转义源码；进 DOM 前再净化） */
  html: string
  /** 已净化的原生外壳内预留的挂载点。Markdown 子块保留源锚点和常规块渲染。 */
  htmlBody?: {
    marker: string
    blocks: ReadingBlock[]
    nativeStarts: readonly number[]
    hiddenStarts?: ReadonlySet<number>
  }
  /** 配对的独立 div 外壳向内容块传递的对齐属性。块仍是独立的虚拟化单位。 */
  htmlAlign?: string
  /** heading 专用：1-6 */
  level?: 1 | 2 | 3 | 4 | 5 | 6
  /** 块内子锚点（升序；列表块为各 li 的源 start）：锚点映射按最细粒度
   *  归位（live↔reading 光标恢复到项级），挂载单位仍是整块（#7 语义） */
  itemAnchors?: number[]
  /** #222 embed 专用：`![[` 与 `]]` 之间的原文（挂载适配层出站读取用） */
  embedInner?: string
  /** 文档级有效引用标签（markdown-it 归一化；全体块共用同一集合）。 */
  references?: ReadonlySet<string>
  /** 渲染器接受且隐藏的引用定义区间；同名非法定义不在其中。 */
  referenceDefinitions?: readonly { from: number; to: number }[]
  /** 文末所有分片的真实源码锚点都是 EOF；index 仅区分展示顺序，绝不写回源码。 */
  footnotePage?: { index: number; first: number; last: number; rows: number }
  /** 重复引用的脚注原文，按文档共享；挂载时再给按钮设置提示。 */
  footnoteTooltips?: ReadonlyMap<number, string>
  /** 分片上下文：完整围栏界限、本片正文首字符（全文坐标）与是否最后一片。 */
  codeContext?: { fence: ReadingCodeFence; from: number; last: boolean }
}

/** 超过该行数的围栏代码块按行细分为多个挂载单位（#7 超大单块缓解） */
export const FENCE_CHUNK_LINES = 60

/**
 * 单例渲染器（规则链一次装配；渲染是同步纯函数，实例可安全复用）。
 * #423 宽松换行：单例随 breaks 设置经 applyReadingRendererBreaks 重建
 * （splitReadingBlocks 的无参调用方——虚拟阅读视图/引用内容实例——经此
 * 全局生效；值未变时不重建，滚动路径零额外装配成本）
 */
let md = createMarkdownRenderer()

/**
 * #423 应用宽松换行设置到切块渲染器单例：值变化时重建实例并返回 true，
 * 同值应用返回 false（调用方据此决定是否重切块/清缓存）。设置语义与
 * 默认值（false = CommonMark 严格软换行）单一事实源在 shared/settings
 * 的 READING_BREAKS_* 常量，此处只接受已解析的布尔值。
 */
export function applyReadingRendererBreaks(breaks: boolean): boolean {
  if (md.options.breaks === breaks) {
    return false
  }
  md = createMarkdownRenderer({ breaks })
  return true
}

export function hasReadingReference(block: ReadingBlock, label: string): boolean {
  return block.references?.has(md.utils.normalizeReference(label)) ?? false
}

/** 表格块规则早于 inline code 切格；等长替身避免改变 token.map 与源锚点。 */
function protectCodePipes(body: string): { parseText: string; marker: string | null } {
  if (!body.includes('|') || !body.includes('`')) {
    return { parseText: body, marker: null }
  }
  let code = 0xe000
  while (code <= 0xf8ff && (
    body.includes(String.fromCharCode(code)) ||
    body.toLowerCase().includes(encodeURIComponent(String.fromCharCode(code)).toLowerCase())
  )) {
    code += 1
  }
  if (code > 0xf8ff) {
    return { parseText: body, marker: null }
  }
  const marker = String.fromCharCode(code)
  const parseText = body.split('\n').map((line) => maskCodeSpanPipes(line, marker)).join('\n')
  return { parseText, marker: parseText === body ? null : marker }
}

function restoreCodePipes(tokens: Token[], marker: string): void {
  const encodedMarker = new RegExp(encodeURIComponent(marker), 'gi')
  for (const token of tokens) {
    if (token.content.includes(marker)) {
      token.content = token.content.replaceAll(marker, '|')
    }
    if (token.attrs) {
      for (const attr of token.attrs) {
        if (typeof attr[1] === 'string') {
          attr[1] = attr[1].replaceAll(marker, '|').replace(encodedMarker, '%7C')
        }
      }
    }
    if (token.children) {
      restoreCodePipes(token.children, marker)
    }
  }
}

/** HTML 文本转义：统一引用 shared/frontmatterTable 的实现（& < > "）——
 *  与 markdown-it 的 escapeHtml 相比不再实体化单引号，本函数只服务文本
 *  内容位（双引号属性位已含 " 转义），等价安全 */

/** heading_open 的 tag（h1..h6）→ 级别；其他返回 null */
function headingLevelOfTag(tag: string): 1 | 2 | 3 | 4 | 5 | 6 | null {
  const m = /^h([1-6])$/.exec(tag)
  return m ? (Number(m[1]) as 1 | 2 | 3 | 4 | 5 | 6) : null
}

/** #296 二轮：引用表残缺降级——把渲染 HTML 中的 <table> 替换为源文
 *  <pre>（文本经 textContent 赋值天然转义）；块内其余内容（引用段落等）
 *  保持原渲染。 */
function degradeQuoteTableHtml(html: string, sourceText: string): string {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  const table = doc.querySelector('table')
  if (!table) return html
  const pre = doc.createElement('pre')
  pre.className = 'vsidian-reading-table-source'
  pre.textContent = sourceText
  table.replaceWith(pre)
  return doc.body.innerHTML
}

/**
 * 围栏 chunk 的内部 HTML（转义源码 + 语言类）。
 * 语言类取 info 首词（codeInfoFirstWord——与 resolveCodeLanguage 同语义，
 * 两视图同路由：```js title=x → language-js），再剔除类名不安全字符
 * （保持 readingCodeCard 的 language-([\w#+.-]+) 正则可提取，如 c++）。
 */
function fenceChunkHtml(
  text: string,
  from: number,
  to: number,
  info: string,
): string {
  const lang = codeInfoFirstWord(info).replace(/[^\w#+.-]/g, '')
  const cls = lang ? ` class="language-${lang}"` : ''
  const diffInfo = normalizedDiffInfo(info)
  const attr = diffInfo ? ` data-vsidian-code-info="${escapeHtml(diffInfo)}"` : ''
  return (
    `<pre><code${cls}${attr}>${escapeHtml(text.slice(from, to))}</code></pre>`
  )
}

/** #222 嵌入占位引用行类名（稳定样式入口）：主文档挂载时整块替换为嵌入
 *  卡片；嵌入内容/悬停浮层内（一层展开）保留本占位行为可点击引用入口 */
const EMBED_REF_CLASS = 'vsidian-embed-ref'

/** #222 嵌入占位引用行 HTML：与阅读双链 a 同构（wikilink 类 + href 为 `|`
 *  前目标原文），文本保留 `![[显示]]` 形态可辨识；点击语义由所在容器的
 *  链接委托承接（主文档按 A 目录、嵌入内容/浮层内按来源文档） */
function embedRefHtml(inner: string): string {
  const parsed = parseWikilinkInner(inner)
  if (!parsed) {
    return escapeHtml(`![[${inner}]]`) // 防御：切块判定已过滤非法形态
  }
  const pipeAt = inner.indexOf('|')
  const target = pipeAt >= 0 ? inner.slice(0, pipeAt) : inner
  return (
    `<a class="vsidian-wikilink ${EMBED_REF_CLASS}" href="${escapeHtml(target)}">` +
    `![[${escapeHtml(parsed.display)}]]</a>`
  )
}

/** #222 段落内逐行嵌入块定位（inner + 行区间） */
interface EmbedLine {
  inner: string
  start: number
  end: number
}

/**
 * 段落区间是否全由独占行嵌入组成（#222 挂载适配判定），命中返回逐行定位：
 * - 单行段落整行为单个嵌入 → 一块（常见形态）
 * - 连续多行嵌入（`![[A]]\n![[B]]`，markdown-it 合并为一个段落 token）逐行
 *   成块——Obsidian 同款行级替换语义
 * - 混排/懒续行（部分行非嵌入）不命中：整段保留段落源文（1.5 期接入；
 *   不做部分拆分——避免破坏跨行 inline 语义）
 * 列表/引用/表格/围栏内的嵌入不进入本判定（它们不是顶层 paragraph 块）。
 */
function embedLinesOfParagraph(text: string, start: number, end: number): EmbedLine[] | null {
  const slice = text.slice(start, end)
  if (!slice.includes('![')) {
    return null
  }
  const lines = slice.split('\n')
  let lineStart = start
  const out: EmbedLine[] = []
  for (const line of lines) {
    const sole = soleEmbedOfLine(line)
    if (sole === null) {
      return null
    }
    // #336（P3-04）图片嵌入不升级嵌入卡片块（不新增文件名引用卡片壳）：
    // 整段保持普通段落（inline 规则产出 <img>，与独行 `![](x)` 段落同块
    // 形态）；同段 markdown 嵌入经 #246 占位提升路径挂卡，不丢卡片
    if (refEmbedTargetIsImage(sole.inner)) {
      return null
    }
    out.push({ inner: sole.inner, start: lineStart, end: lineStart + line.length })
    lineStart += line.length + 1
  }
  return out
}

/**
 * 把 LF 全文切分为阅读块序列（单调有序、互不重叠）。
 * 解析与渲染在切块时一次完成（块携带 html），#7 挂载路径不再解析。
 */
export function splitReadingBlocks(text: string, exportFence?: ReadingRenderEnv['exportFence']): ReadingBlock[] {
  const env = buildLineBounds(text)
  if (exportFence) env.exportFence = exportFence
  return splitBlocks(text, env)
}

/** Live 的配对 HTML 只渲染文档片段，但仍可借用全文的 Markdown 引用定义。 */
export function splitReadingFragment(text: string, referenceSource: string): ReadingBlock[] {
  if (!referenceSource) return splitReadingBlocks(text)
  const env = buildLineBounds(text)
  const refEnv = buildLineBounds(referenceSource)
  md.parse(stripBlockIdMarks(stripHtmlComments(referenceSource)), refEnv as unknown as Env)
  env.references = refEnv.references
  return splitBlocks(text, env)
}

function splitBlocks(text: string, env: ReadingRenderEnv): ReadingBlock[] {
  const blocks: ReadingBlock[] = []
  const fm = frontmatterRange(text)

  if (fm) {
    const fmEndLine = lineNumberOfOffset(env, fm.end)
    // #140：合法简单头区成型为表格（值全转义，进 DOM 前再净化）；降级
    // （复杂类型/解析失败）保留转义源码块——两形态随内容实时切换
    const fmModel = parseFrontmatterTable(text, fm)
    blocks.push({
      kind: 'frontmatter',
      start: 0,
      end: fm.end,
      html: fmModel
        ? buildFrontmatterTableHtml(fmModel, text, {
          emptyLabel: t('frontmatter.empty'),
          titleLabel: t('frontmatter.title'),
        })
        : buildFrontmatterSourceHtml(text, fm),
    })
    return splitBody(text, env, fmEndLine + 1, blocks)
  }
  return splitBody(text, env, 0, blocks)
}

/** 转义所有源码片段，标签只用于围栏和高亮，不改动 pre 的文本。 */
function buildFrontmatterSourceHtml(text: string, fm: SourceRange): string {
  const { open, body, bodySlot, close } = frontmatterFencedSpans(text, fm)
  const inner = text.slice(body.from, body.to)
  let html = '<pre class="vsidian-reading-frontmatter-text">' +
    '<span class="vsidian-fm-fence">' + escapeHtml(text.slice(open.from, open.to)) + '</span>\n'
  let offset = 0
  for (const token of highlightCode('yaml', inner).tokens) {
    html += escapeHtml(inner.slice(offset, token.from)) +
      '<span class="' + escapeHtml(token.cls) + '">' + escapeHtml(inner.slice(token.from, token.to)) + '</span>'
    offset = token.to
  }
  return html + escapeHtml(inner.slice(offset) + text.slice(body.to, bodySlot.to)) +
    '<span class="vsidian-fm-fence">' + escapeHtml(text.slice(close.from, close.to)) + '</span></pre>'
}

/** offset → 0 基行号（env.lineEnds 上的线性定位；仅 frontmatter 边界用） */
function lineNumberOfOffset(env: ReadingRenderEnv, offset: number): number {
  let lo = 0
  let hi = env.lineStarts.length
  while (lo + 1 < hi) {
    const mid = (lo + hi) >>> 1
    if (env.lineStarts[mid]! <= offset) lo = mid
    else hi = mid
  }
  return lo
}

/** 记录删除点在处理后文本里的位置。查到删除点时右偏，定位仍在场的字符。 */
function readingOmissions() {
  const points: Array<{ offset: number; removed: number }> = []
  let removed = 0
  return {
    add(from: number, to: number, replacementLength = 0) {
      if (from === to) return
      const offset = from - removed + replacementLength
      removed += to - from - replacementLength
      points.push({ offset, removed })
    },
    sourceAt(offset: number): number {
      let lo = 0
      let hi = points.length
      while (lo < hi) {
        const mid = (lo + hi) >>> 1
        if (points[mid]!.offset <= offset) lo = mid + 1
        else hi = mid
      }
      return offset + (points[lo - 1]?.removed ?? 0)
    },
  }
}

/** 定义迁至文末，但原位保留换行。行内注可能含链接、代码和表格管道，
 * 在分块前一次替换成文档私有的槽，表格格界经 sourceAt 反投真实位置。 */
function prepareFootnotes(text: string, lines: string[], bodyStart: number, env: ReadingRenderEnv) {
  const offsets = readingOmissions()
  const body = text.slice(bodyStart)
  if (!/\[\^|\^\[/.test(body)) return { body, offsets, notes: [] }
  const tree = markdownTreeParser.parse(text)
  const math = scanMathRanges(lines, 0, undefined, parsedQuoteMarks(tree)).filter(hit =>
    text.indexOf('\n', hit.from) >= 0 && text.indexOf('\n', hit.from) < hit.to)
  const { definitions, refs, notes } = indexFootnotes(Text.of(lines), tree, frontmatterRange(text), math)
  let prefix = '[\ue001'
  while (body.includes(prefix)) prefix += '\ue001'
  const buttons: string[] = []
  env.footnotes = { prefix, buttons }
  let source = '', cursor = bodyStart
  for (const span of [...definitions, ...refs].sort((a, b) => a.from - b.from)) {
    source += text.slice(cursor, span.from)
    if ('note' in span) {
      const { number, body } = span.note
      const label = escapeHtml(t('footnote.jump', { number }))
      const slot = prefix + buttons.length + ']'
      const tooltip = span.note.references.length > 1 ? '' : ` data-tooltip="${escapeHtml(body)}"`
      buttons.push(`<button type="button" class="vsidian-footnote-ref" data-vsidian-footnote-ref="${span.from}" data-vsidian-footnote-number="${number}" aria-label="${label}"${tooltip}>${number}</button>`)
      source += slot
      offsets.add(span.from - bodyStart, span.to - bodyStart, slot.length)
    } else {
      const breaks = text.slice(span.from, span.to).match(/\n/g)?.length ?? 0
      source += '\n'.repeat(breaks)
      offsets.add(span.from - bodyStart, span.to - bodyStart, breaks)
    }
    cursor = span.to
  }
  return { body: source + text.slice(cursor), offsets, notes }
}

/** 仅给当前块内生成的脚注按钮写入原文，不将正文拼进 HTML。 */
export function restoreFootnoteTooltips(el: HTMLElement, block: ReadingBlock): void {
  if (!block.footnoteTooltips) return
  for (const ref of el.querySelectorAll<HTMLButtonElement>('button[data-vsidian-footnote-number]')) {
    const body = block.footnoteTooltips.get(Number(ref.dataset.vsidianFootnoteNumber))
    if (body !== undefined) ref.setAttribute('data-tooltip', body)
  }
}

/** 悬停只保留排版，不挂载资源、交互控件或来自文档的属性。 */
export function footnotePreview(value: string): DocumentFragment {
  const template = document.createElement('template')
  template.innerHTML = md.renderInline(stripHtmlComments(value))
  for (const el of Array.from(template.content.querySelectorAll('*')).reverse()) {
    if (el.tagName === 'IMG') el.replaceWith(el.getAttribute('alt') ?? '')
    else if (/^(STRONG|EM|S|CODE|MARK|BR|SUP|SUB)$/.test(el.tagName)) {
      for (const attr of el.getAttributeNames()) el.removeAttribute(attr)
    } else el.replaceWith(...el.childNodes)
  }
  return template.content
}

function footnoteBacklink(note: Footnote, index: number): string {
  const repeated = note.references.length > 1
  const target = repeated ? `${note.number}.${index + 1}` : String(note.number)
  const label = escapeHtml(t('footnote.back', { target }))
  return `<button type="button" class="vsidian-footnote-back" data-vsidian-footnote-back="${note.references[index]!.from}" aria-label="${label}" data-tooltip="${label}">↩${repeated ? `<sup>${index + 1}</sup>` : ''}</button>`
}

/** 按回链而非定义数切片，一条注释被引用上千次时也不整组挂载。 */
const FOOTNOTE_PAGE_SIZE = 24
function appendFootnotes(blocks: ReadingBlock[], notes: Footnote[], eof: number, env: ReadingRenderEnv): void {
  let index = 0, first = 0, last = 0, links = 0
  const items: string[] = []
  const flush = () => {
    if (!items.length) return
    blocks.push({
      kind: 'footnotes', start: eof, end: eof,
      footnotePage: { index: index++, first, last, rows: items.length },
      html: `<ol class="vsidian-footnotes" start="${first}">${items.join('')}</ol>`,
    })
    items.length = links = 0
  }
  for (const note of notes) {
    for (let i = 0; i < note.references.length;) {
      if (links === FOOTNOTE_PAGE_SIZE) flush()
      if (!items.length) first = note.number
      last = note.number
      const opening = i === 0
        ? `<li tabindex="-1" data-vsidian-footnote-item="${note.number}">${md.renderInline(stripHtmlComments(note.body), { references: env.references } as Env)}`
        : '<li class="vsidian-footnote-continuation">'
      const count = Math.min(FOOTNOTE_PAGE_SIZE - links, note.references.length - i)
      const back = Array.from({ length: count }, (_, k) => footnoteBacklink(note, i + k))
      items.push(`${opening} ${back.join(' ')}</li>`)
      i += count
      links += count
    }
  }
  flush()
}

/** body 切分：baseLine 为 body 首行的 0 基行号（token.map 加该基值） */
function splitBody(
  text: string,
  env: ReadingRenderEnv,
  baseLine: number,
  blocks: ReadingBlock[],
): ReadingBlock[] {
  const bodyStart = env.lineStarts[baseLine] ?? text.length
  const body = text.slice(bodyStart)
  // 全文行数组只切一次，逐块复用（残缺判定的行级访问用，审查轮 F12——
  // 逐块全文 split 是 O(块数×全文行数)，引用表密集的大文档可感知）
  const lines = text.split('\n')
  // 渲染规则的 li 锚点换算需要 body 基行（渲染是同步的，env 变更不外泄）
  env.baseLine = baseLine
  if (body.trim() === '') {
    return blocks
  }
  // 没有开、闭标签之间的空行时无需为原生块额外解析 Lezer 树。
  const firstTag = body.indexOf('<')
  const lastClose = body.lastIndexOf('</')
  const htmlPlan = firstTag >= 0 && lastClose > firstTag && /\n[ \t]*\n/.test(body.slice(firstTag, lastClose))
    ? pairedHtmlBoundaryPlan(markdownTreeParser, text, markdownTreeParser.parse(text), bodyStart)
    : undefined
  const paired = htmlPlan?.pairs ?? []
  if (htmlPlan && htmlPlan.ends.size > 0) {
    env.htmlBlockEnds = new Map([...htmlPlan.ends].map(([from, to]) => [
      lineNumberOfOffset(env, from) - baseLine,
      lineNumberOfOffset(env, to) - baseLine + 1,
    ]))
  }
  // 剥离注释和块 ID 保留行号，但会缩短行内偏移；表格格界需要回投到原文。
  const comments = readingOmissions()
  const footnotes = prepareFootnotes(text, lines, bodyStart, env)
  const withoutComments = stripHtmlComments(footnotes.body, (from, to) => {
    for (let start = from; start < to;) {
      const nextLine = footnotes.body.indexOf('\n', start)
      const end = nextLine >= 0 && nextLine < to ? nextLine : to
      comments.add(start, end)
      start = end + 1
    }
  })
  const ids = readingOmissions()
  const stripped = stripBlockIdMarks(withoutComments, ids.add)
  env.tableSourceOffset = offset => bodyStart + footnotes.offsets.sourceAt(comments.sourceAt(ids.sourceAt(offset)))
  // 嵌套围栏含 Tab 时（如引用→列表→引用、或引用标记 `>` 紧跟 Tab 半消费制表位），
  // markdown-it 15 的制表位展开在嵌套容器里可能偏错；按源码起止锚点懒复用与
  // Live 同源的树提取去缩进口径（放行带额外缩进或引用消费产出 copyCode 的候选），
  // 保证双视图渲染与复制逐字节一致。
  let nestedFenceContents: Map<string, NestedFenceContent> | undefined
  env.nestedFenceContent = (start, end) => {
    if (!text.slice(start, end).includes('\t')) return undefined
    if (!nestedFenceContents) {
      nestedFenceContents = new Map()
      const tree = htmlPlan?.tree ?? markdownTreeParser.parse(text)
      for (const span of extractFenceSpansFromParsedText(text, tree)) {
        const syncText = fenceBodyIndentCols(span) > 0 || span.copyCode !== undefined
        if (!syncText && !span.diffPrefixes) continue
        const nested: NestedFenceContent = { diffPrefixes: span.diffPrefixes }
        if (syncText) nested.content = span.lineMap.length > 0 ? `${fenceCopyCode(span)}\n` : ''
        nestedFenceContents.set(`${span.from}:${span.to}`, nested)
      }
    }
    return nestedFenceContents.get(`${start}:${end}`)
  }
  const { parseText, marker } = protectCodePipes(stripped)
  const tokens = md.parse(parseText, env as unknown as Env)
  if (marker) {
    restoreCodePipes(tokens, marker)
  }
  for (let i = 0; i < tokens.length; ) {
    const token = tokens[i]!
    if (token.level !== 0 || token.hidden) {
      i += 1
      continue
    }
    if (token.nesting === 1) {
      // 复合块：找到配对的 close（nesting 归零）
      let depth = 0
      let j = i
      for (; j < tokens.length; j++) {
        depth += tokens[j]!.nesting
        if (depth === 0) {
          break
        }
      }
      const group = tokens.slice(i, j + 1)
      const map = token.map
      if (map) {
        pushBlock(text, env, baseLine, blocks, lines, group, map, token)
      }
      i = j + 1
      continue
    }
    // 叶子块（fence / hr / code_block / html_block …）
    const map = token.map
    if (map) {
      pushBlock(text, env, baseLine, blocks, lines, [token], map, token)
    }
    i += 1
  }
  // 在配对原生容器收拢子块前关联，确保嵌套挂载也能独立取到提示。
  if (footnotes.notes.length) {
    const tooltips = new Map<number, string>()
    for (const note of footnotes.notes) {
      if (note.references.length > 1) tooltips.set(note.number, note.body)
    }
    if (tooltips.size) for (const block of blocks) {
      if (block.html.includes('data-vsidian-footnote-number=')) block.footnoteTooltips = tooltips
    }
  }
  if (paired.length > 0) blocks = joinPairedHtmlBlocks(text, blocks, paired, env)
  // 已有阅读块提供廉价预筛；仅存在可能的首尾端点时，再以原文树确认边界。
  const htmlStarts = new Set<number>()
  let seenOpen = false
  let hasPairCandidate = false
  for (const block of blocks) {
    if (block.kind !== 'html') continue
    const tag = standaloneHtmlDivTag(text.slice(block.start, block.end))
    if (tag === null) continue
    htmlStarts.add(block.start)
    if (tag === 'close') hasPairCandidate ||= seenOpen
    else if (tag.align !== null) seenOpen = true
  }
  if (hasPairCandidate) {
    const divWrappers = htmlDivWrappersOf(topLevelHtmlBlockSpansOfTree(htmlPlan?.tree ?? markdownTreeParser.parse(text))
      .filter(({ from }) => from >= bodyStart)
      .map(({ from, to }) => ({
        from: text.lastIndexOf('\n', from - 1) + 1,
        div: classifyHtmlDivBlock(text.slice(from, to)),
      })))
    const alignments: Array<string | undefined> = []
    blocks = blocks.filter((block) => {
      const wrapper = divWrappers.get(block.start)
      if (wrapper && htmlStarts.has(wrapper.open) && htmlStarts.has(wrapper.close)) {
        if (block.start === wrapper.open) alignments.push(wrapper.align ?? alignments.at(-1))
        else alignments.pop()
        return false
      }
      const align = alignments.at(-1)
      if (align !== undefined) block.htmlAlign = align
      return true
    })
  }
  const references = new Set(Object.keys(env.references ?? {}))
  if (references.size) for (const block of blocks) block.references = references
  const definitions = tokens.filter(token => token.type === 'reference_definition' && token.map).map(token => ({
    from: env.lineStarts[token.map![0] + baseLine]!,
    to: env.lineEnds[token.map![1] - 1 + baseLine]!,
  }))
  if (definitions.length) for (const block of blocks) block.referenceDefinitions = definitions
  if (footnotes.notes.length) appendFootnotes(blocks, footnotes.notes, text.length, env)
  return blocks
}

export function nativeHtmlSourceAttr(marker: string): string {
  // The temporary marker traverses the ordinary data-* allowlist and is removed at mount.
  return `data-native-${marker}source`
}

export function nativeHtmlTextPrefix(marker: string): string {
  return `\uE000${marker}:`
}

function joinPairedHtmlBlocks(
  text: string, blocks: ReadingBlock[], pairs: PairedHtmlBlock[], env: ReadingRenderEnv,
): ReadingBlock[] {
  const out: ReadingBlock[] = []
  let index = 0
  for (const pair of pairs) {
    const start = env.lineStarts[lineNumberOfOffset(env, pair.from)]!
    while (index < blocks.length && blocks[index]!.start < start) out.push(blocks[index++]!)
    if (blocks[index]?.start !== start || blocks[index]?.kind !== 'html' ||
        blocks[index]?.end !== pair.openingChunk.to) continue
    let endIndex = index
    while (endIndex < blocks.length && blocks[endIndex]!.start < pair.to) endIndex++
    if (blocks[endIndex - 1]?.end !== pair.to) continue
    const source = text.slice(start, pair.to)
    let marker = 'vsidian-html-body-slot-'
    const lower = source.toLowerCase()
    while (lower.includes(marker)) marker += '_'
    const nativeAttr = nativeHtmlSourceAttr(marker)
    const nativeStarts: number[] = []
    const children: ReadingBlock[] = []
    const chunks: string[] = []
    const appendNative = (from: number, to: number): void => {
      const html = text.slice(from, to)
      let prev = 0
      for (const tag of nativeHtmlContentTokens(html)) {
        const pos = from + tag.from
        if (tag.kind === 'text') {
          chunks.push(html.slice(prev, tag.from), `${nativeHtmlTextPrefix(marker)}${pos}\uE001`)
          nativeStarts.push(pos)
          prev = tag.from
          continue
        }
        if (tag.kind !== 'open' && tag.kind !== 'atomic') continue
        // 插到标签名之后，不改写作者的引号、空白、自闭合和原生子元素关系。
        const attrAt = tag.from + 1 + tag.name.length
        chunks.push(html.slice(prev, attrAt), ` ${nativeAttr}="${pos}"`)
        nativeStarts.push(pos)
        prev = attrAt
      }
      chunks.push(html.slice(prev))
    }
    let at = start
    let childIndex = index + 1
    for (const gap of pair.markdownGaps) {
      if (text.slice(gap.from, gap.to).trim() === '') continue
      appendNative(at, gap.from)
      chunks.push('\n')
      while (childIndex < endIndex && blocks[childIndex]!.start < gap.from) childIndex++
      while (childIndex < endIndex && blocks[childIndex]!.end <= gap.to) {
        chunks.push(`<span id="${marker}${children.length}"></span>\n`)
        children.push(blocks[childIndex++]!)
      }
      at = gap.to
    }
    appendNative(at, pair.to)
    const html = htmlBlockRenderHtml(stripBlockIdMarks(stripHtmlComments(children.length > 0 ? chunks.join('') : source)))
    const itemAnchors = children.flatMap((child) => [child.start, ...(child.itemAnchors ?? [])])
    out.push({ kind: 'html', start, end: pair.to, html,
      htmlBody: children.length > 0 ? { marker, blocks: children, nativeStarts } : undefined,
      itemAnchors: itemAnchors.length > 0 ? itemAnchors : undefined })
    index = endIndex
  }
  while (index < blocks.length) out.push(blocks[index++]!)
  return out
}

/** 按块种类落块（围栏超过阈值时按行细分） */
function pushBlock(
  text: string,
  env: ReadingRenderEnv,
  baseLine: number,
  blocks: ReadingBlock[],
  lines: readonly string[],
  group: Token[],
  map: [number, number],
  opener: Token,
): void {
  const startLine = baseLine + map[0]
  let endLine = baseLine + map[1] - 1 // map 的 end 为下一块首行
  // 列表等复合块的 map 可能吞并尾随空行：锚点收缩到内容末行
  while (endLine > startLine && (env.lineStarts[endLine] ?? 0) === (env.lineEnds[endLine] ?? 0)) {
    endLine -= 1
  }
  const start = env.lineStarts[startLine] ?? 0
  const end = env.lineEnds[endLine] ?? Math.max(start, text.length - 1)

  if (opener.type === 'html_block') {
    // #567（T02）块级原生 HTML：不再跳过——token.content 是 html:false 下
    // 未转义的原块源文（Reading 的解析前注释剥离已在 splitBody 先行，此
    // 处内容即注释已剥离的形态——两端差异按既有基线钉住）；渲染走专用
    // 净化边界（htmlSanitize，白名单第一道闸 + 挂载层 sanitizeReadingDom
    // 第二道闸），纯 <style> 块隐藏（Q6A，T04 从源文装载）。html:false
    // 维持锁定：行内 HTML 转义与表格 br 局部放行语义不因块级接入改变
    // （行内混排归 T03）
    blocks.push({
      kind: 'html',
      start,
      end,
      html: isPureStyleHtmlBlock(opener.content ?? '')
        ? ''
        : htmlBlockRenderHtml(opener.content ?? ''),
    })
    return
  }

  if (opener.type === 'fence') {
    if (env.exportFence?.(start) !== undefined) {
      // 整图及其源码回退共用同一个槽，不能切成多片或另行启动内置渲染。
      blocks.push({ kind: 'code-block', start, end, html: renderTokenHtml(md, group, env) })
      return
    }
    // #60：mermaid 围栏整块成块（html 为挂载后渲染的容器，见 fence 渲染
    // 规则）——豁免 60 行切片（大图不得拆碎）与代码块语义
    if (isRenderedFenceInfo(opener.info ?? '')) {
      blocks.push({ kind: 'mermaid', start, end, html: renderTokenHtml(md, group, env) })
      return
    }
    const fenceLines = endLine - startLine + 1
    if (fenceLines > FENCE_CHUNK_LINES) {
      // 按行细分：每片 ≤ FENCE_CHUNK_LINES 行；首片含开围栏行、末片含闭围栏行
      const info = opener.info ?? ''
      const hasClose = text.slice(env.lineStarts[endLine] ?? 0, end).trimStart().startsWith(opener.markup)
      // Highlighting budgets use the original token extent, not the generic
      // rendered-block trim above: empty lines at an unclosed fence's EOF still
      // count. Keep the existing chunk and copy boundaries intact.
      const sourceEndLine = baseLine + map[1] - 1
      const fence: ReadingCodeFence = {
        from: (env.lineEnds[startLine] ?? start) + 1,
        to: hasClose ? Math.max(start, (env.lineStarts[endLine] ?? end) - 1) : (env.lineEnds[sourceEndLine] ?? end),
        totalLines: sourceEndLine - startLine - (hasClose ? 1 : 0),
      }
      const indent = /^ {1,3}(?=[`~])/.exec(text.slice(start, env.lineEnds[startLine] ?? start))?.[0].length
      if (indent) fence.openingIndent = indent
      for (let l = startLine; l <= endLine; l += FENCE_CHUNK_LINES) {
        const chunkEnd = Math.min(l + FENCE_CHUNK_LINES - 1, endLine)
        const cs = env.lineStarts[l] ?? start
        const ce = env.lineEnds[chunkEnd] ?? end
        // 内容行去掉围栏标记行（首片去首行、末片去尾行）
        const contentFrom = l === startLine ? (env.lineEnds[l] ?? cs) + 1 : cs
        const contentTo = chunkEnd === endLine && hasClose ? (env.lineStarts[chunkEnd] ?? ce) : ce
        blocks.push({
          kind: 'code-block',
          start: cs,
          end: ce,
          html: fenceChunkHtml(text, contentFrom, contentTo, info),
          codeContext: { fence, from: contentFrom, last: chunkEnd === endLine },
        })
      }
      return
    }
    blocks.push({ kind: 'code-block', start, end, html: renderTokenHtml(md, group, env) })
    return
  }

  switch (opener.type) {
    case 'heading_open': {
      const level = headingLevelOfTag(opener.tag)
      blocks.push({ kind: 'heading', start, end, level: level ?? 1, html: renderTokenHtml(md, group, env) })
      return
    }
    case 'paragraph_open': {
      // #222 独占行嵌入优先于段落（挂载适配限制：混排/容器内不在此路径）
      const embedLines = embedLinesOfParagraph(text, start, end)
      if (embedLines !== null) {
        for (const line of embedLines) {
          blocks.push({
            kind: 'embed',
            start: line.start,
            end: line.end,
            html: embedRefHtml(line.inner),
            embedInner: line.inner,
          })
        }
        return
      }
      blocks.push({ kind: 'paragraph', start, end, html: renderTokenHtml(md, group, env) })
      return
    }
    case 'blockquote_open': {
      let html = renderTokenHtml(md, group, env)
      // #296 二轮：引用内表格前缀残缺 → 表格部分回退源文（与 live 同口径，
      // 形态学判定共享自 tableCells）。markdown-it 会把残缺引用行踢出表、
      // 留下半张表头表——受影响表按源文呈现，残缺行本身已是相邻段落块
      // （#296 六轮：「块内表格渲染」设置只管 live，reading 始终渲染）
      const tableToken = group.find((t) => t.type === 'table_open' && t.map)
      if (tableToken?.map) {
        const headerIdx = (env.baseLine ?? 0) + tableToken.map[0]
        if (quoteTableRowsDegraded(lines, headerIdx)) {
          const from = env.lineStarts[headerIdx] ?? start
          const to = env.lineEnds[(env.baseLine ?? 0) + tableToken.map[1] - 1] ?? end
          html = degradeQuoteTableHtml(html, text.slice(from, to))
        }
      }
      blocks.push({ kind: 'blockquote', start, end, html })
      return
    }
    case 'bullet_list_open':
    case 'ordered_list_open': {
      const itemAnchors: number[] = []
      for (const t of group) {
        if (t.type === 'list_item_open' && t.map) {
          const s = env.lineStarts[(env.baseLine ?? 0) + t.map[0]]
          if (typeof s === 'number' && s >= start) {
            itemAnchors.push(s)
          }
        }
      }
      let html = renderTokenHtml(md, group, env)
      // （#296 六轮：「块内表格渲染」设置只管 live——列表内表格在 reading
      //  始终按 markdown-it 原生渲染；列表内残缺无形态学判定——markdown-it
      //  不成表即天然源文）
      blocks.push({ kind: 'list', start, end, html, itemAnchors })
      return
    }
    case 'hr':
      blocks.push({ kind: 'hr', start, end, html: renderTokenHtml(md, group, env) })
      return
    case 'table_open':
      // #12：表格独立成块（markdown-it GFM 渲染真实 <table>，列对齐保留在
      // th/td 的内联 style；块整体只读，与挂载/回收机制同构）
      blocks.push({ kind: 'table', start, end, html: renderTokenHtml(md, group, env) })
      return
    case 'math_block':
      // #59：行首 $$ 块独立成块（@vscode/markdown-it-katex 的 math_block
      // 叶子 token；锚点含定界符行，段内 $$ 由所在段落块渲染）
      blocks.push({ kind: 'math', start, end, html: renderTokenHtml(md, group, env) })
      return
    default:
      // code_block（缩进代码）与其他形态：按段落语义渲染（局部降级）
      blocks.push({ kind: 'paragraph', start, end, html: renderTokenHtml(md, group, env) })
      return
  }
}

/**
 * 源 offset → 块身份（#6 语义保持）：
 * - offset 落在块区间内返回该块
 * - 落在块间缝隙（换行/空行）返回其前最近的内容块（floor 语义）
 * - 超出块序列范围取最近的首块或末块；空列表返回 null
 */
export function blockForOffset(
  blocks: ReadingBlock[],
  offset: number,
): ReadingBlock | null {
  if (blocks.length === 0) {
    return null
  }
  let result: ReadingBlock | null = null
  for (const b of blocks) {
    if (b.start <= offset && offset < b.end) {
      return b
    }
    if (offset >= b.end) {
      result = b // 记录最后越过的块
    } else {
      break // 已到 offset 之前的缝隙
    }
  }
  return result ?? blocks[0]!
}
