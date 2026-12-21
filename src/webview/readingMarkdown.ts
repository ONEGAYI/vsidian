// 阅读视图 markdown-it 渲染层（工单 #8）：安全配置 + 源锚点 + DOM 净化。
//
// 安全边界（规格「不将 Markdown 原文作为可执行 HTML」；#567/T02、#568/T03 改版）：
// - html:true 供块级 HTML 接入（html:false 下 markdown-it 不产 html_block
//   token，15.0.2 实测）；**完整行内片段**（#568/T03）经 vsidian_inline_html
//   规则整段消费、htmlSanitize 净化后原位渲染；不成型行内（未闭合/孤立
//   闭/跨行）仍经 html_inline 渲染规则覆盖为转义字面（降级方向安全）。
//   顶层 html_block 由切块层走专用净化边界（htmlSanitize），容器内
//   html_block 经渲染规则覆盖转义
// - linkify/typographer 关闭：URL 自动发现与排版替换均不启用
// - markdown-it 默认 validateLink 拦截 javascript:/vbscript: 等危险协议
// - sanitizeReadingDom：进入 DOM 后的防御性二次清洗（纵深防御——清洗
//   script/iframe/style、行内事件属性、javascript: 链接）
//
// 源锚点：list_item_open 渲染规则把 token.map 行区间换算为全文 UTF-16
// offset 写入 data-vsidian-src-start/end（与协议坐标同构）；任务项标记的更细
// 锚点在 convertTaskItems 中按 li 首行源文计算（#9 勾选写回的定位依据）。
import MarkdownIt, { type Env, type StateBlock, type StateInline, type Token } from 'markdown-it'
import { LIST_INDENT_COLUMNS, listMarkerEndAt } from '../shared/listPrefix'
import katexPlugin from '@vscode/markdown-it-katex'
import { MATH_CLASS_NAMES, mathCrossesLinkLabel, scanMathInLine, singleDollarMathEnd, stripInlineTexTicks, type MathLinkRanges } from '../shared/math'
import { GRAPHIC_LANG_ATTR, MERMAID_CLASS_NAMES, MERMAID_CODE_ATTR, MERMAID_STATE_ATTR, isRenderedFenceInfo } from '../shared/mermaid'
import { WIKILINK_CLASS_NAMES, embedAtPosition, parseWikilinkInner } from '../shared/wikilink'
import { imageSizeAttrs, splitAliasAndSize, type ImageSize } from '../shared/imageSize'
import { IMAGE_SIZE_PCT_ATTR } from './imageResource'
import { refEmbedTargetIsImage } from '../shared/refContent'
import { parseLooseLinkAt } from '../shared/looseLink'
import { joinObsidianDomAliasForReading } from '../shared/obsidianAlias'
import { escapeHtml } from '../shared/frontmatterTable'
import { renderMathHtml } from './mathRenderCache'
import { highlightFlankOk, mathLinkRanges } from '../shared/markdownDoc'
import { tableCellBreakLength } from '../shared/tableCells'
import { decodeCellView } from '../shared/tableCellEmbed'
import { isStandaloneHtmlClosingLine, matchInlineHtmlFragmentAt } from '../shared/htmlInline'
import { htmlInlineRenderHtml, HTML_SOURCE_FALLBACK_CLASS, IFRAME_APPROVED_ATTR } from './htmlSanitize'
import { calloutDefaultTitle, parseCalloutDecl } from '../shared/calloutSyntax'
import { normalizedDiffInfo, resolveCodeLanguage } from '../shared/codeLangs'

export interface NestedFenceContent {
  /** 仅在需要纠正 markdown-it 的容器缩进时覆盖原显示/复制文本（含尾随 LF）。 */
  content?: string
  diffPrefixes?: readonly string[]
}

/** 渲染环境：行首/行尾 offset 表（lineStarts[i]/lineEnds[i] 为第 i 行界） */
export interface ReadingRenderEnv {
  /** 仅本篇笔记有效的行内脚注槽，值为受信渲染器生成的按钮。 */
  footnotes?: { prefix: string; buttons: string[] }
  /** 仅 PDF 独立装配：真实 fence token 的 LF 行首 → 本轮图形输出序号。 */
  exportFence?: (from: number) => number | undefined
  lineStarts: number[]
  lineEnds: number[]
  /** 渲染相对 body 的 token 时：token.map 行号加上该基值（0 基全文行号） */
  baseLine?: number
  /** 跨空行配对块的末段：相对 body 行号 → 闭标签后的首行。 */
  htmlBlockEnds?: ReadonlyMap<number, number>
  /** 核心解析输入中的字符位置 → 预处理前的全文位置，供表格格界记录。 */
  tableSourceOffset?: (offset: number) => number
  /** 按嵌套围栏源起止偏移查询与 Live 树提取同源的显示文本和词法缩进。 */
  nestedFenceContent?: (start: number, end: number) => NestedFenceContent | undefined
  references?: Record<string, unknown>
}

export const READING_TABLE_CELL_SOURCE = 'data-vsidian-table-cell-source'
export const NESTED_MARKDOWN_FENCE_ATTR = 'data-vsidian-nested-markdown-fence'
export const NESTED_FENCE_START_ATTR = 'data-vsidian-nested-fence-start'
export const NESTED_FENCE_END_ATTR = 'data-vsidian-nested-fence-end'
export const DIFF_PREFIXES_ATTR = 'data-vsidian-diff-prefixes'
export const EXPORT_FENCE_ATTR = 'data-vsidian-export-fence'

/** 读取 stock table 已接受的行。和它的 escapedSplit 同口径：紧邻反斜杠
 * 的 | 不切格；注释、块 id 和代码管道已由实际解析输入处理。 */
function tableCellSources(line: string, start: number, sourceAt: (offset: number) => number): string[] {
  const trimmed = line.trimEnd()
  const first = trimmed.length - trimmed.trimStart().length
  const sources: string[] = []
  let from = sourceAt(start)
  let lastPipe = -1
  for (let pos = first; pos < trimmed.length; pos++) {
    if (trimmed[pos] !== '|' || trimmed[pos - 1] === '\\') continue
    const pipe = sourceAt(start + pos)
    if (pos !== first) sources.push(`${from}:${pipe}`)
    from = pipe + 1
    lastPipe = pos
  }
  if (lastPipe !== trimmed.length - 1) {
    sources.push(`${from}:${sourceAt(start + line.length - 1) + 1}`)
  }
  return sources
}

/** 表格词法规则正处在容器缩进已展开的栈内，此时记录行首和格界。只装配
 * 到本渲染器实例，不替换 stock table 规则，也不更改现有 token 的内容。 */
function installReadingTableSources(md: InstanceType<typeof MarkdownIt>): void {
  md.block.State = class extends md.block.State {
    private row: Token | undefined
    private column = 0
    private sources: string[] | undefined

    override push(type: string, tag: string, nesting: -1 | 0 | 1): Token {
      const token = super.push(type, tag, nesting)
      if (type === 'tr_open') {
        this.row = token
        this.column = 0
        this.sources = undefined
      } else if (type === 'inline') {
        // 到 inline 时，tr.map 与单元格的 text-align 属性均已由 stock rule 写入。
        const cell = this.tokens.at(-2)
        if (cell?.type === 'th_open' || cell?.type === 'td_open') {
          const sourceAt = (this.env as unknown as ReadingRenderEnv).tableSourceOffset
          if (sourceAt) {
            if (!this.sources) {
              const line = this.row!.map![0]
              const start = this.bMarks[line]! + this.tShift[line]!
              this.sources = tableCellSources(this.src.slice(start, this.eMarks[line]!), start, sourceAt)
            }
            const range = this.sources[this.column++]
            if (range !== undefined) cell.attrSet(READING_TABLE_CELL_SOURCE, range)
          }
        }
      }
      return token
    }
  }
}

/** 任务标记行：缩进 + 列表标记 + 空白 + [xX ] + 空白。
 *  导出供 taskToggle 的点击严格再校验共用（同一任务行判定口径） */
export const TASK_ITEM_RE = /^(\s*)(?:[-*+]|\d{1,9}[.)])\s+\[([ xX])\]\s/

/** 阅读视图稳定类名（阅读侧 #8 新增；与 readingView 常量保持一致的方向） */
export const READING_MARKDOWN_CLASS_NAMES = {
  taskItem: 'vsidian-reading-task',
  taskCheckbox: 'vsidian-reading-task-checkbox',
  /** #246 混排嵌入占位（inline 规则产出的 span；升级后由挂载适配替换
   *  为块级卡片宿主，未升级/不可提升时保持行内文本形态） */
  embedSlot: 'vsidian-embed-slot',
} as const

/**
 * KaTeX 渲染（#59）：经共享缓存入口 mathRenderCache.renderMathHtml（live
 * 与阅读两通道同一 LRU，#59 评审 C2）。失败返回 null（调用方降级为
 * 原文 span——不显示英文错误消息，原文可读且源文不丢）。displayMode 的
 * 判定与 @vscode/markdown-it-katex 的 katexInline 一致（align/equation 等
 * 环境强制 display）。
 */

/* HTML 转义收敛至 shared/frontmatterTable 的 escapeHtml（& < > " 覆盖面一致） */

/**
 * Mermaid fence 渲染规则（#60）：覆盖默认 fence 规则——info 为 mermaid 的
 * 围栏渲染为空容器 div（稳定类名 + data 属性携带转义源码 + pending 状态），
 * 真正的渲染在块挂载钩子（mermaidRender.renderMermaidIn）里经 DOM API 完成。
 * 设计使然不走 markdown-it 产物管线：mermaid SVG 内嵌 <style> 子元素会被
 * sanitizeReadingDom 剥除导致配色丢失（净化层语义保持不变），容器路径由
 * mermaid 自产 SVG + securityLevel:'strict' + CSP 兜底安全边界。
 * 规则作用于所有层级的 fence（含列表/引用内嵌套），非 mermaid fence 走默认。
 */
function installMermaidFenceRenderer(md: InstanceType<typeof MarkdownIt>): void {
  const defaultFence = md.renderer.rules.fence
  md.renderer.rules.fence = (tokens, idx, options, env, self) => {
    const token = tokens[idx]!
    const bounds = env as unknown as ReadingRenderEnv | undefined
    if (token.map && bounds?.exportFence) {
      const slot = bounds.exportFence(bounds.lineStarts[token.map[0] + (bounds.baseLine ?? 0)])
      if (slot !== undefined) {
        return '<pre ' + EXPORT_FENCE_ATTR + '="' + slot + '"><code>' + escapeHtml(token.content) + '</code></pre>\n'
      }
    }
    let nestedRange: { start: number; end: number } | undefined
    if (token.level > 0 && token.map && bounds && Array.isArray(bounds.lineStarts)) {
      const base = typeof bounds.baseLine === 'number' ? bounds.baseLine : 0
      const startLine = token.map[0] ?? 0
      const lastLine = Math.max(startLine, (token.map[1] ?? startLine + 1) - 1)
      const start = bounds.lineStarts[startLine + base]
      const end = bounds.lineEnds[lastLine + base] ?? start
      if (typeof start === 'number') {
        nestedRange = { start, end }
      }
    }
    const synced = nestedRange ? bounds?.nestedFenceContent?.(nestedRange.start, nestedRange.end) : undefined
    const syncedContent = synced?.content
    if (!isRenderedFenceInfo(token.info ?? '')) {
      const diffInfo = normalizedDiffInfo(token.info)
      if (diffInfo) token.attrSet('data-vsidian-code-info', diffInfo)
      if (synced?.diffPrefixes) token.attrSet(DIFF_PREFIXES_ATTR, synced.diffPrefixes.join(','))
      // 列表/引用内的围栏代码块保留原始 li > pre > code 结构输出，通过锚点
      // 属性交由主阅读挂载层按 codeblock.card 开关动态包壳卡片或朴素着色；
      // 缩进代码块（code_block）与作者原生 pre 不走本规则，天然排除。
      if (token.level > 0) {
        if (nestedRange) {
          token.attrSet(NESTED_FENCE_START_ATTR, String(nestedRange.start))
          token.attrSet(NESTED_FENCE_END_ATTR, String(nestedRange.end))
        }
        if (resolveCodeLanguage(token.info)?.id === 'markdown') {
          token.attrSet(NESTED_MARKDOWN_FENCE_ATTR, '')
        }
      }
      if (syncedContent !== undefined) {
        const original = token.content
        token.content = syncedContent
        try {
          return defaultFence!(tokens, idx, options, env, self)
        } finally {
          token.content = original
        }
      }
      return defaultFence!(tokens, idx, options, env, self)
    }
    // 去掉尾部换行与 live 侧围栏内容口径对齐（缓存键一致）；属性内换行
    // 转义为 &#10;（innerHTML 解析回 \n，html 字符串本身保持单行可读）
    const code = (syncedContent ?? token.content).replace(/\n$/, '')
    const attr = escapeHtml(code).replaceAll('\n', '&#10;')
    return `<div class="${MERMAID_CLASS_NAMES.diagram}" ${GRAPHIC_LANG_ATTR}="${escapeHtml(token.info.trim())}" ${MERMAID_CODE_ATTR}="${attr}" ${MERMAID_STATE_ATTR}="pending"></div>\n`
  }
}

function renderInlineMath(content: string): string {
  const tex = stripInlineTexTicks(content)
  const displayMode = /\\begin\{(align|equation|gather|cd|alignat)\}/i.test(tex)
  const html = renderMathHtml(content, displayMode)
  return html !== null
    ? `<span class="${MATH_CLASS_NAMES.math}">${html}</span>`
    : `<span class="${MATH_CLASS_NAMES.mathError}" data-tooltip="${escapeHtml(tex)}">${escapeHtml(`$${tex}$`)}</span>`
}

/**
 * 公式渲染规则（#59）：覆盖插件的默认规则——
 * - 成功：KaTeX HTML 包 vsidian-math（/ vsidian-math-block）稳定类名
 *   （cssProbe 与选择器映射表的入口）
 * - 失败：vsidian-math-error span 显示 `$原文$`（可读降级，源文经转义，
 *   悬停提示带原文便于核对）
 * 块级输出对齐插件的 `<p class="katex-block">` 包裹（阅读 CSS 的 display
 * 居中挂在该容器上）。
 */
function installMathRenderers(md: InstanceType<typeof MarkdownIt>): void {
  const block = (tokens: Token[], idx: number): string => {
    const tex = tokens[idx]!.content
    const html = renderMathHtml(tex, true)
    return html !== null
      ? `<p class="katex-block ${MATH_CLASS_NAMES.math} ${MATH_CLASS_NAMES.mathBlock}">${html}</p>\n`
      : `<p class="katex-block ${MATH_CLASS_NAMES.mathError}"><code>${escapeHtml(`$$${tex}$$`)}</code></p>\n`
  }
  md.renderer.rules['math_inline'] = (tokens, idx) => renderInlineMath(tokens[idx]!.content)
  md.renderer.rules['math_inline_block'] = block
  md.renderer.rules['math_inline_bare_block'] = block
  md.renderer.rules['math_block'] = block
}

/** 阅读模式在净化后的行内 HTML 文本节点中排版公式，不重新解析 Markdown 或属性。 */
function renderMathInInlineHtml(html: string): string {
  if (!html.includes('$')) return html
  const template = document.createElement('template')
  template.innerHTML = html
  const walker = document.createTreeWalker(template.content, NodeFilter.SHOW_TEXT)
  const range = document.createRange()
  let changed = false
  for (let node = walker.nextNode() as Text | null; node;) {
    const text = node
    node = walker.nextNode() as Text | null
    if (!text.parentElement ||
        text.parentElement.closest(`code,pre,textarea,select,option,output,svg,math,.${HTML_SOURCE_FALLBACK_CLASS}`)) continue
    const hits = scanMathInLine(text.data).filter(hit => hit.kind === 'inline')
    if (hits.length === 0) continue
    let markup = ''
    let offset = 0
    for (const hit of hits) {
      markup += escapeHtml(text.data.slice(offset, hit.from)) + renderInlineMath(hit.tex)
      offset = hit.to
    }
    range.selectNode(text)
    text.replaceWith(range.createContextualFragment(markup + escapeHtml(text.data.slice(offset))))
    changed = true
  }
  return changed ? template.innerHTML : html
}

/**
 * 双链 inline 规则（#11）：合法 `[[…]]` 渲染为 `<a class="vsidian-wikilink"
 * href="原文target">显示文字</a>`。与 live 装饰、宿主解析共用
 * shared/wikilink 形态学（三处语义逐字节一致）；嵌入 `![[…]]`、块引用 `^`、
 * 残缺形态返回 false——markdown-it 按普通文本渲染，源码保真降级。
 * href 为 `|` 之前的原文（未 trim）：单击经 syncController 的事件委托上报
 * wikilink.activate，规范化在宿主侧。
 */
function vsidianWikilinkInlineRule(state: StateInline, silent: boolean): boolean {
  const src = state.src
  const start = state.pos
  if (start + 1 >= state.posMax || src.charCodeAt(start) !== 0x5b || src.charCodeAt(start + 1) !== 0x5b) {
    return false
  }
  // 前置 !（嵌入）与前置 [（三连括号）不匹配：二期形态按原文降级
  const prev = start > 0 ? src.charCodeAt(start - 1) : -1
  if (prev === 0x21 /* ! */ || prev === 0x5b /* [ */) {
    return false
  }
  const close = src.indexOf(']]', start + 2)
  if (close < 0 || close + 2 > state.posMax) {
    return false
  }
  const inner = src.slice(start + 2, close)
  if (/[\[\]\n]/.test(inner)) {
    return false
  }
  const parsed = parseWikilinkInner(inner)
  if (!parsed) {
    return false
  }
  if (!silent) {
    const pipeAt = inner.indexOf('|')
    const target = pipeAt >= 0 ? inner.slice(0, pipeAt) : inner
    const open = state.push('link_open', 'a', 1)
    open.attrs = [
      ['href', target],
      ['class', joinObsidianDomAliasForReading(WIKILINK_CLASS_NAMES.wikilink)],
    ]
    const text = state.push('text', '', 0)
    text.content = parsed.display
    state.push('link_close', 'a', -1)
  }
  state.pos = close + 2
  return true
}

/**
 * 宽松内联链接/图片规则（#152）：目标含未编码空格的 `[文字](含空格 路径.md)`
 * / `![alt](图片 名字.png)` 渲染为链接/图片。markdown-it 按严格 CommonMark
 * 拒绝裸空格目标（整条按文本渲染），本规则在标准 link/image 之前拦截该形态；
 * 判定与 live 行扫描共用 shared/looseLink 形态学（两视图逐字节一致）：
 * %20 编码、<> 包裹、合法标题等标准可解析形态不接管（标准规则照常处理），
 * 反斜杠/残缺形态按原文降级。href/src 经 normalizeLink 编码（与标准链接
 * 同管线，宿主容错解码）；危险协议经 validateLink 拦截（与标准层同判）。
 * 产出 token 与 markdown-it link/image 规则同构（标签内容递归 tokenify，
 * 嵌套行内标记照常渲染；image 的 children 供 alt 属性渲染）。
 */
function vsidianLooseLinkInlineRule(state: StateInline, silent: boolean): boolean {
  const src = state.src
  const start = state.pos
  const code = src.charCodeAt(start)
  if (code !== 0x5b /* [ */ && code !== 0x21 /* ! */) {
    return false
  }
  // 单行形态：扫描上界取本行行尾（跨行标准形态仍由标准层按其语义处置）
  const nl = src.indexOf('\n', start)
  const limit = nl < 0 ? state.posMax : Math.min(state.posMax, nl)
  const hit = parseLooseLinkAt(src, start, limit)
  if (!hit) {
    return false
  }
  const href = state.md.normalizeLink(hit.dest)
  if (!state.md.validateLink(href)) {
    return false // 危险协议与标准层同判：按普通文本降级
  }
  if (!silent) {
    const max = state.posMax
    if (hit.image) {
      const content = src.slice(hit.labelFrom, hit.labelTo)
      const tokens: Token[] = []
      state.md.inline.parse(content, state.md, state.env, tokens)
      const token = state.push('image', 'img', 0)
      token.attrs = [
        ['src', href],
        ['alt', ''],
      ]
      token.children = tokens
      token.content = content
    } else {
      const open = state.push('link_open', 'a', 1)
      open.attrs = [['href', href]]
      state.linkLevel++
      state.pos = hit.labelFrom
      state.posMax = hit.labelTo
      state.md.inline.tokenize(state)
      state.linkLevel--
      state.push('link_close', 'a', -1)
      state.posMax = max
    }
  }
  state.pos = hit.to
  return true
}

/**
 * 高亮 close 定界符扫描（#105）：从 from 起在 [from, posMax) 内找首个
 * `==`，反引号 run（CommonMark code span：n 反引号开、等长 run 闭）区间
 * 整体跳过——lezer 侧 InlineCode 先消费同样区间，裸 indexOf 会把 close
 * 切进 code span（如 `==use \`a==b\` now==`），造成双视图渲染分叉。未
 * 配对反引号不构成 code span，按普通文本继续扫；每个 run 的闭合搜索只
 * 前进不回退，成本与行内片段长度同阶。
 */
function findHighlightClose(src: string, from: number, posMax: number): number {
  let i = from
  while (i + 1 < posMax) {
    if (src.charCodeAt(i) === 0x60 /* ` */) {
      let runEnd = i
      while (runEnd < posMax && src.charCodeAt(runEnd) === 0x60) {
        runEnd++
      }
      const runLen = runEnd - i
      let scan = runEnd
      let spanEnd = -1
      while (scan < posMax) {
        if (src.charCodeAt(scan) === 0x60) {
          let scanEnd = scan
          while (scanEnd < posMax && src.charCodeAt(scanEnd) === 0x60) {
            scanEnd++
          }
          if (scanEnd - scan === runLen) {
            spanEnd = scanEnd
            break
          }
          scan = scanEnd
        } else {
          scan++
        }
      }
      i = spanEnd >= 0 ? spanEnd : runEnd
      continue
    }
    if (src.charCodeAt(i) === 0x3d /* = */ && src.charCodeAt(i + 1) === 0x3d) {
      return i
    }
    i++
  }
  return -1
}

/**
 * 高亮 inline 规则（#105）：成对 `==` 渲染为 mark 语义元素（html:false 下
 * 输出语义标签）。形态学与 lezer 侧（markdownDoc 的 Highlight 扩展）对齐：
 * 定界符内侧 flanking 经 highlightFlankOk 同源判定（#149 宽松基准：内侧
 * 紧贴空白拒绝、标点不参与），残缺不匹配（普通文本降级，源文保真）；
 * 段内跨行可配对。close 经 findHighlightClose 扫描（code span 区间不参与
 * 配对）；空内容（close 紧贴 open，如 `====`）整条拒绝——与 live 侧「空
 * 区间不发射装饰」口径一致，不产空 mark。已知边界：连续等号开头的形态
 * （如 `====x====`）两侧仍有残余分歧（阅读按源码降级、live 产嵌套高
 * 亮），源码降级是安全侧。规则挂 emphasis 之前——backticks 已先消费，
 * 行内代码内容字面呈现不受影响；内容区间经 tokenize 递归，嵌套行内标
 * 记照常解析。
 */
function vsidianHighlightInlineRule(state: StateInline, silent: boolean): boolean {
  const src = state.src
  const start = state.pos
  if (start + 2 >= state.posMax ||
      src.charCodeAt(start) !== 0x3d /* '=' */ || src.charCodeAt(start + 1) !== 0x3d) {
    return false
  }
  if (!highlightFlankOk(src.charAt(start + 2))) {
    return false
  }
  const close = findHighlightClose(src, start + 2, state.posMax)
  if (close < 0 || close + 2 > state.posMax) {
    return false
  }
  if (close === start + 2) {
    return false
  }
  if (!highlightFlankOk(close > 0 ? src.charAt(close - 1) : '')) {
    return false
  }
  if (!silent) {
    const oldMax = state.posMax
    state.push('mark_open', 'mark', 1)
    state.pos = start + 2
    state.posMax = close
    state.md.inline.tokenize(state)
    state.push('mark_close', 'mark', -1)
    state.pos = close + 2
    state.posMax = oldMax
  } else {
    state.pos = close + 2
  }
  return true
}

/**
 * 混排嵌入 inline 规则（#246）：`![[…]]` 在段落/列表/引用等容器的行内
 * 内容中出现时渲染为**行内占位 span**（携带 data-vsidian-embed-inner 与
 * 显示文本），块挂载后由 embedSlots 提升为块级卡片宿主。识别判定与
 * shared/wikilink 的 scanEmbedsInLine 逐字节同源（embedAtPosition——prev
 * `[`/`!` 守卫与非法形态降级一致；两入口命中集合由对拍测试钉住）。
 *
 * 占位是 span 而非 a：链接文字域内的嵌入（`[文字 ![[B]] 文字](url)`——
 * 行扫描形态学命中）在 a 内嵌 a 属非法 DOM，span 在任何行内上下文合法；
 * 提升层（promoteEmbedSlot）以 a 祖先检查拒绝链接域内升级，占位保持
 * 行内文本（点击走外层链接语义）。代码 span 已由 backticks 规则先行
 * 消费（markdown-it 默认链序），围栏/缩进代码不进 inline 规则——代码
 * 字面量不产占位（不通过删守卫把字面量升级为引用）。表格格内产占位
 * （合法行内），#248 接入前由提升层的 table 祖先检查保持文本形态。
 */
function vsidianEmbedInlineRule(state: StateInline, silent: boolean): boolean {
  const hit = embedAtPosition(state.src, state.pos, state.posMax)
  if (!hit) {
    return false
  }
  if (!silent) {
    if (refEmbedTargetIsImage(hit.inner)) {
      // #336（P3-04）图片嵌入：与 `![](图.png)` 同源呈现——产出 <img>
      // （src = 目标原文、alt = 别名），不产嵌入占位 span、不挂卡片壳；
      // 后续管线（prepareReadingImages 剥 src 绑资源管理器、chrome 装饰）
      // 与普通图片逐字节同路径
      const token = state.push('vsidian_embed_image', 'img', 0)
      token.content = hit.inner
    } else {
      const token = state.push('vsidian_embed_slot', 'span', 0)
      token.content = hit.inner
    }
  }
  state.pos = hit.to
  return true
}

/** #336 图片嵌入的 <img> HTML（inner 随 content 携带——图源与别名的单一
 *  来源）。src 为目标原文（未编码——wikilink 路径天然可含空格；资源管理
 *  器 attach 时 normalizeImgSrc 与 markdown-it 编码形态归一），alt 取别名
 *  （无别名为空串——与 `![]()` 同形态）；属性经 HTML 转义。
 *  #635：尺寸尾缀转 width/height 属性（像素）或内联 style.width（百分比） */
function embedImageHtml(inner: string): string {
  const parsed = parseWikilinkInner(inner, { embed: true })
  if (!parsed) {
    return escapeHtml(`![[${inner}]]`) // 防御：规则判定已过滤非法形态
  }
  const sizeAttrs = parsed.size === null ? '' : sizeAttributeHtml(parsed.size)
  return `<img src="${escapeHtml(parsed.path)}" alt="${escapeHtml(parsed.alias ?? '')}"${sizeAttrs} data-vsidian-markdown-image>`
}

/** #635 尺寸 → HTML 属性串（前导空格；空串表示无尺寸）。
 *  像素走 width/height 属性（浏览器加载前即可预留空间，减少布局跳动），
 *  百分比必须走内联 style——HTML width 属性不接受百分比；装载前保留
 *  `N%` 占位，同时挂 data-vsidian-img-size-pct 标记供装配咽喉在 loaded
 *  后按固有宽折算 px（CSS % 基准是包含块，非规格 §3.1 的固有宽）。 */
function sizeAttributeHtml(size: ImageSize): string {
  const attrs = imageSizeAttrs(size)
  let out = ''
  if (attrs.width !== null) {
    out += ` width="${escapeHtml(attrs.width)}"`
  }
  if (attrs.height !== null) {
    out += ` height="${escapeHtml(attrs.height)}"`
  }
  if (attrs.styleWidth !== null) {
    out += ` style="width:${escapeHtml(attrs.styleWidth)}" ${IMAGE_SIZE_PCT_ATTR}="${escapeHtml(String(attrs.percentWidth))}"`
  }
  return out
}

/** 占位 span 的 HTML（inner 随 data 属性携带——挂载配对的单一来源）。
 *  不挂 vsidian-wikilink 类：双链样式入口是 a 级选择器（span 不命中），
 *  点击委托也以 href 为准——span 的独立呈现入口是 vsidian-embed-slot
 *  （未升级/不可提升时按占位文字形态呈现，链接域内随外层 a 走链接） */
function embedSlotHtml(inner: string): string {
  const parsed = parseWikilinkInner(inner)
  if (!parsed) {
    return escapeHtml(`![[${inner}]]`) // 防御：规则判定已过滤非法形态
  }
  return (
    `<span class="${READING_MARKDOWN_CLASS_NAMES.embedSlot}"` +
    ` data-vsidian-embed-inner="${escapeHtml(inner)}">![[${escapeHtml(parsed.display)}]]</span>`
  )
}

/**
 * Callout token 变换（#653/T02）：core 'inline' 阶段后扫描 token 流，把
 * 「直属首段首行命中声明」的 blockquote 变换为 Obsidian 阅读侧 DOM 结构
 * （div.callout[data-callout] > div.callout-title(.callout-icon +
 * .callout-title-inner) + div.callout-content——严格父子容器选择器仅在
 * 阅读侧承诺，T01 §6.1 矩阵）。识别输入 = 首段 inline content 的首行
 * （markdown-it 已剥引用前缀，与 Live 侧「段起点→行尾」子串同源——识别
 * 器共用 shared/calloutSyntax，两端不各写规则）；嵌套逐层独立判定（内层
 * blockquote_open 在流中同样被扫描）。tag 由 blockquote 改 div：阅读引用
 * 紫条规则选择 blockquote 标签，改形后天然不再命中（callout 替代该层
 * 紫条，T01 边界 3）；内部普通引用保持 blockquote 标签照常呈现。
 * 折叠箭头（.callout-fold）与 is-collapsible/is-collapsed 归 T04。
 */
function installCalloutTransform(md: InstanceType<typeof MarkdownIt>): void {
  md.core.ruler.after('inline', 'vsidian_callout', (state) => {
    const tokens = state.tokens
    for (let i = 0; i < tokens.length; i++) {
      const open = tokens[i]!
      if (open.type !== 'blockquote_open' || open.hidden) {
        continue
      }
      // 直属首段：blockquote_open 紧随的首个子块须为段落（嵌套引用的
      // blockquote_open 紧跟时非直属首段——其首段归属内层判定）
      if (tokens[i + 1]?.type !== 'paragraph_open') {
        continue
      }
      const inlineTok = tokens[i + 2]
      if (!inlineTok || inlineTok.type !== 'inline') {
        continue
      }
      const content = inlineTok.content
      const nl = content.indexOf('\n')
      const decl = parseCalloutDecl(nl < 0 ? content : content.slice(0, nl))
      if (!decl) {
        continue
      }
      // 配对 close（nesting 归零处）
      let depth = 0
      let closeIdx = i
      for (; closeIdx < tokens.length; closeIdx++) {
        depth += tokens[closeIdx]!.nesting
        if (depth === 0) {
          break
        }
      }
      if (closeIdx >= tokens.length) {
        continue
      }
      // 容器改形：blockquote → div.callout（attrs 经默认 renderToken 输出）
      open.tag = 'div'
      open.attrs = [['class', 'callout'], ['data-callout', decl.type]]
      // 源锚点（#655/T04 评审修复 P2，li 的 data-vsidian-src-start 同款
      // 机制）：值 = 标题行行首偏移（全文 doc 坐标）= 折叠键 span.key——
      // 阅读装饰期按键位精确匹配容器，废除按序 zip（不可折叠 callout 无
      // 折叠记录但同样渲染容器，按序配对会错挂箭头与状态类）。行界表或
      // map 缺失（防御）不挂属性，装饰期不匹配即零装饰不崩溃。
      const bounds = state.env as unknown as ReadingRenderEnv | undefined
      if (bounds && Array.isArray(bounds.lineStarts) && open.map) {
        const base = typeof bounds.baseLine === 'number' ? bounds.baseLine : 0
        const key = bounds.lineStarts[open.map[0]! + base]
        if (typeof key === 'number') {
          open.attrs.push(['data-vsidian-src-start', String(key)])
        }
      }
      tokens[closeIdx]!.tag = 'div'
      // 标题 token（content = 显式标题的行内源文；空 = 渲染期派生默认标题）
      const title = new state.Token('vsidian_callout_title', '', 0)
      title.content = decl.title ?? ''
      title.meta = { calloutType: decl.type }
      // 正文包裹 token（默认 renderToken 按 tag/attrs 渲染 div.callout-content）
      const contentOpen = new state.Token('vsidian_callout_content_open', 'div', 1)
      contentOpen.attrs = [['class', 'callout-content']]
      const contentClose = new state.Token('vsidian_callout_content_close', 'div', -1)
      // 首段剩余（lazy 续行，标记后各行的同段内容）保留为正文段；无剩余
      // 则整段移除（标题独占首行，content 内不残留空段落）
      const rest = nl < 0 ? '' : content.slice(nl + 1)
      if (rest.trim() === '') {
        tokens.splice(i + 1, 3, title, contentOpen)
        closeIdx -= 1 // +2 插入 -3 删除
      } else {
        inlineTok.content = rest
        inlineTok.children = []
        md.inline.parse(rest, md, state.env, inlineTok.children)
        tokens.splice(i + 1, 0, title, contentOpen)
        closeIdx += 2
      }
      tokens.splice(closeIdx, 0, contentClose)
      i = i + 2 // 跳过已插入的 title/contentOpen（内层容器随后照常扫描）
    }
  })
  // 标题渲染：真实 .callout-title 子树（icon + inner）；显式标题经行内
  // 渲染（复用既有规则与净化链——文本 token 自动转义），无显式标题按
  // 源文派生默认标题（Obsidian 口径，不写回源文）
  md.renderer.rules['vsidian_callout_title'] = (tokens, idx, options, env, self) => {
    const token = tokens[idx]!
    const calloutType = (token.meta?.calloutType as string | undefined) ?? ''
    const generated = token.content === ''
    let inner: string
    if (generated) {
      inner = escapeHtml(calloutDefaultTitle(calloutType))
    } else {
      const children: Token[] = []
      md.inline.parse(token.content, md, env as unknown as Env, children)
      inner = self.renderInline(children, options, env)
    }
    return (
      `<div class="callout-title"${generated ? ' data-vsidian-generated-title' : ''}><div class="callout-icon"></div>` +
      `<div class="callout-title-inner">${inner}</div></div>\n`
    )
  }
}

/** 只给原生块解析器补足列表标记的列数，不移动源码或改动 block token 的行号。 */
function installReadingListIndent(md: InstanceType<typeof MarkdownIt>): void {
  const tokenizer = md.block.tokenize
  const projections = new WeakMap<StateBlock, { content: number; raisedMarkers: number[] }>()
  const columnsAt = (state: StateBlock, line: number, to: number): number => {
    let col = 0
    for (let i = state.bMarks[line]!; i < to; i++) {
      col += state.src[i] === '\t' ? 4 - (col + state.bsCount[line]!) % 4 : 1
    }
    return col
  }
  md.block.tokenize = function (state, first, end) {
    const item = state.tokens.at(-1)
    if (state.parentType !== 'list' || item?.type !== 'list_item_open' || item.map?.[0] !== first) {
      return tokenizer.call(this, state, first, end)
    }
    // stock list 已将 tShift 推到首行正文，回找本项标记，不从编号推算层级。
    const body = state.bMarks[first]! + state.tShift[first]!
    let markerEnd = body
    while (state.src[markerEnd - 1] === ' ' || state.src[markerEnd - 1] === '\t') markerEnd--
    const marker = columnsAt(state, first, markerEnd - item.info.length - 1)
    const realBody = columnsAt(state, first, body)
    const originalContent = state.blkIndent
    const content = originalContent + realBody - state.sCount[first]!
    const outerProjection = projections.get(state)
    if (!outerProjection && content <= marker + LIST_INDENT_COLUMNS) {
      return tokenizer.call(this, state, first, end)
    }

    const changed: Array<[number, number]> = []
    const raisedMarkers: number[] = []
    const setColumn = (line: number, value: number) => {
      if (state.sCount[line] === value) return
      changed.push([line, state.sCount[line]!])
      state.sCount[line] = value
    }
    setColumn(first, realBody)
    for (let line = first + 1; line < end; line++) {
      if (state.isEmpty(line) || state.sCount[line]! < 0) continue
      const pos = state.bMarks[line]! + state.tShift[line]!
      const isMarker = listMarkerEndAt(state.src, pos, state.eMarks[line]!) >= 0
      const actual = columnsAt(state, line, pos)
      if (actual < marker + LIST_INDENT_COLUMNS) {
        if (isMarker) setColumn(line, actual) // 低于本项的层级，恢复给外层列表识别
        if (isMarker || state.isEmpty(line - 1)) break
      } else if (isMarker) {
        setColumn(line, Math.max(content, actual))
        if (actual < content) raisedMarkers.push(line)
      }
    }

    state.blkIndent = content
    projections.set(state, { content, raisedMarkers })
    try {
      return tokenizer.call(this, state, first, end)
    } finally {
      state.blkIndent = originalContent
      if (outerProjection) projections.set(state, outerProjection)
      else projections.delete(state)
      for (const [line, value] of changed) state.sCount[line] = value
    }
  }

  const ruler = md.block.ruler
  const nativeRule = (name: string) => {
    const withRule = ruler.getRules('')
    ruler.disable(name)
    const withoutRule = ruler.getRules('')
    ruler.enable(name)
    return withRule.find(rule => !withoutRule.includes(rule))!
  }
  const fence = nativeRule('fence')
  ruler.at('fence', (state, start, end, silent) => {
    const projection = projections.get(state)
    if (silent || !projection?.raisedMarkers.length || projection.content !== state.blkIndent) {
      return fence(state, start, end, silent)
    }
    // 列投影只用于识别子列表。围栏仍在第一个未到真实正文列的标记前截止，
    // 并把该行留给块解析器；原生规则负责在此前识别闭合以及保留字面代码。
    const lines = projection.raisedMarkers
    let lo = 0, hi = lines.length
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (lines[mid]! <= start) lo = mid + 1
      else hi = mid
    }
    return fence(state, start, Math.min(end, lines[lo] ?? end), silent)
  }, { alt: ['paragraph', 'reference', 'blockquote', 'list'] })

  ruler.before('paragraph', 'vsidian_list_child_start', (state, start, _end, silent) => {
    if (!silent || state.listIndent < 0 || state.sCount[start]! < state.blkIndent) return false
    const pos = state.bMarks[start]! + state.tShift[start]!
    const end = state.eMarks[start]!
    const mark = listMarkerEndAt(state.src, pos, end)
    return mark >= 0 && (mark < end || state.src[pos] !== '-')
  }, { alt: ['paragraph'] })

  // 让真实的列表规则处理空子项。Setext 只有在列表上下文捕获到明确的
  // 「单减号 + 分隔空白」时退回 paragraph；下一行由列表规则重新消费。
  const setextHeading = nativeRule('lheading')
  ruler.at('lheading', (state, start, end, silent) => {
    const firstToken = state.tokens.length
    if (!setextHeading(state, start, end, silent)) return false
    if (state.parentType !== 'list' || state.tokens[firstToken]?.markup !== '-') return true
    const line = state.line - 1
    const pos = state.bMarks[line]! + state.tShift[line]!
    if (!/^-[ \t]+$/.test(state.src.slice(pos, state.eMarks[line]!))) return true
    state.tokens.length = firstToken
    state.line = start
    return false
  })
}

/** 阅读模式允许空无序项接续紧邻的普通段落，不跨空白行或其他块。 */
function installReadingListContinuations(md: InstanceType<typeof MarkdownIt>): void {
  md.core.ruler.after('block', 'vsidian_list_continuation', (state) => {
    const { tokens } = state
    const output: Token[] = []
    const containers: Token[] = []
    let lines: string[] | undefined
    const sourceLine = (line: number): string => (lines ??= state.src.split('\n'))[line]!
    let empty: { item: Token; owners: Token[]; closesAt: number } | undefined

    for (let i = 0; i < tokens.length; i++) {
      const token = tokens[i]!
      if (empty && token.type === 'paragraph_open' && token.map?.[0] === empty.item.map![0] + 1) {
        // 空项后紧接的正文是该项的首段。只挪动 token，不拼接或重写源文；
        // li 的起点还是标记行，但列表块和条目的结束锚点都延伸到续段末尾。
        const closing = output.splice(empty.closesAt)
        const delta = empty.item.level + 1 - token.level
        for (const part of [token, tokens[i + 1]!, tokens[i + 2]!]) {
          part.level += delta
          part.hidden = false
          output.push(part)
        }
        for (const owner of empty.owners) {
          if (owner.map) owner.map[1] = Math.max(owner.map[1], token.map[1])
        }
        output.push(...closing)
        empty = undefined
        i += 2
        continue
      }

      if (token.type === 'list_item_close') {
        const item = containers.at(-1)!
        if (output.at(-1) === item && /^[-+*]$/.test(item.markup) &&
            /^[ \t>]*[-+*][ \t]*$/.test(sourceLine(item.map![0]))) {
          empty = { item, owners: containers.slice(), closesAt: output.length }
        }
      } else if (token.type !== 'bullet_list_close' && token.type !== 'ordered_list_close') {
        empty = undefined
      }

      if (token.nesting === 1) containers.push(token)
      else if (token.nesting === -1) containers.pop()
      output.push(token)
    }
    state.tokens = output
  })
}

/**
 * 创建阅读渲染器（安全配置锁定；渲染规则一次性装配，实例应复用）。
 * 安全锁定的边界（#423 重协商；#567/T02 块级、#568/T03 行内接入改版）：
 * - **html:true（#567）**：markdown-it 在 html:false 下完全不产 html_block
 *   token（块级 HTML 退化为段落转义文本——15.0.2 实测），块级接入必须
 *   放行块层。**完整行内片段（#568/T03）**：vsidian_inline_html 规则
 *   （html_inline 之前）整段消费 → htmlSanitize 净化原位渲染（span 内联
 *   颜色、br 换行等），片段内不递归 Markdown；不成型行内（未闭合/孤立
 *   闭/跨行标签）维持 html_inline 渲染覆盖转义——字面降级。**非顶层**
 *   （引用/列表容器内）的 html_block 同样经渲染规则覆盖转义——顶层
 *   html_block 在 readingBlocks 切块层走专用净化边界（htmlSanitize
 *   白名单 + sanitizeReadingDom 纵深），容器内维持源码降级（两端一致
 *   边界，容器接入归后续票）。
 * - linkify/typographer 关闭：URL 自动发现与排版替换均不启用（恒锁）。
 * - markdown-it 默认 validateLink 拦截 javascript:/vbscript: 等危险协议。
 * - sanitizeReadingDom：进入 DOM 后的防御性二次清洗（纵深防御——清洗
 *   script/iframe/style、行内事件属性、javascript: 链接）
 */
export function createMarkdownRenderer(opts?: { breaks?: boolean }): InstanceType<typeof MarkdownIt> {
  const md = new MarkdownIt({
    html: true,
    linkify: false,
    typographer: false,
    breaks: opts?.breaks === true,
  })
  installReadingListIndent(md)
  installReadingListContinuations(md)
  // 带闭标签的 HTML 末段只消费到闭标签所在行。普通 HTML 块仍由 stock 规则判断。
  md.block.ruler.before('html_block', 'vsidian_paired_html_end', (state, start, end, silent) => {
    if (state.level !== 0) return false
    const planned = (state.env as unknown as ReadingRenderEnv).htmlBlockEnds?.get(start)
    const next = planned ?? (!silent && isStandaloneHtmlClosingLine(
      state.src.slice(state.bMarks[start]! + state.tShift[start]!, state.eMarks[start]!),
    ) ? start + 1 : undefined)
    if (next === undefined || next > end) return false
    if (!silent) {
      state.line = next
      const token = state.push('html_block', '', 0)
      token.map = [start, next]
      token.content = state.getLines(start, next, state.blkIndent, true)
    }
    return true
  }, { alt: ['paragraph', 'reference', 'blockquote'] })
  const imageAltParse = Symbol('imageAltParse')
  const linkRangesByInlineState = new WeakMap<StateInline, MathLinkRanges>()
  // 三连强调的判定与最终输出共用同一片段；按 token 复用，不重复净化或渲染。
  const htmlPaint = new WeakMap<Token, { html: string; hasMath: boolean }>()
  const paintInlineHtml = (token: Token) => {
    const existing = htmlPaint.get(token)
    if (existing) return existing
    const sanitized = htmlInlineRenderHtml(token.content)
    const html = renderMathInInlineHtml(sanitized)
    const paint = { html, hasMath: html !== sanitized }
    htmlPaint.set(token, paint)
    return paint
  }
  // #567（T02）行内 HTML 字面化：html_inline 渲染覆盖为转义（与 html:false
  // 的呈现逐字节同观感；识别仍由解析层完成，token 边界不进渲染产物）
  md.renderer.rules['html_inline'] = (tokens, idx) => escapeHtml(tokens[idx]!.content)
  // #567（T02）容器内 html_block 字面化：顶层块由切块层消费（不进本渲染
  // 器）；引用/列表等容器内到达本规则的块保持转义源文（降级方向安全）
  md.renderer.rules['html_block'] = (tokens, idx) => escapeHtml(tokens[idx]!.content)
  // 在普通链接之前消费完整槽位，避免与相邻脚注组成引用式链接。
  md.inline.ruler.before('link', 'vsidian_footnote', (state, silent) => {
    const slots = (state.env as unknown as ReadingRenderEnv).footnotes
    if (!slots || !state.src.startsWith(slots.prefix, state.pos)) return false
    const close = state.src.indexOf(']', state.pos + slots.prefix.length)
    if (close < 0 || close >= state.posMax) return false
    const button = slots.buttons[Number(state.src.slice(state.pos + slots.prefix.length, close))]
    if (!button) return false
    if (!silent) state.push('vsidian_footnote', 'button', 0).content = button
    state.pos = close + 1
    return true
  })
  md.renderer.rules['vsidian_footnote'] = (tokens, idx) => tokens[idx]!.content
  // #11 双链规则先于 link（[t](u)）：`[[…]]` 在 CommonMark 中只是普通文本，
  // 必须在文本规则消费前拦截
  md.inline.ruler.before('link', 'vsidian_wikilink', vsidianWikilinkInlineRule)
  // #246 混排嵌入占位：插在标准 link 之前（image 在 link 之后，同被覆盖）；
  // backticks 已先消费（默认链序），代码 span 内不产占位
  md.inline.ruler.before('link', 'vsidian_embed_slot', vsidianEmbedInlineRule)
  // #152 宽松内联链接（目标含未编码空格，Obsidian 兼容）：插在标准 link
  // 之前（image 在 link 之后，同被覆盖）；后插者更靠近 link——双链先判定
  md.inline.ruler.before('link', 'vsidian_loose_link', vsidianLooseLinkInlineRule)
  // #105 高亮：挂 emphasis 之前（backticks 已消费，行内代码内不转换）
  md.inline.ruler.before('emphasis', 'vsidian_highlight', vsidianHighlightInlineRule)
  // #59 公式：保留插件的解析；仅补上被插件当成词字符的外侧下划线。
  md.use(katexPlugin, { throwOnError: true })
  md.inline.ruler.before('math_inline', 'vsidian_math_next_to_underscore', (state, silent) => {
    if (state.env[imageAltParse]) return false
    const { src, pos, posMax } = state
    const end = singleDollarMathEnd(src, pos, posMax)
    if (end < 0 || (src[pos - 1] !== '_' && src[end] !== '_')) return false
    // 沿用插件对未成型 HTML 开标签的降级；完整 HTML 片段走专用 renderer。
    const previous = state.tokens.at(-1)
    if (previous?.type === 'html_inline' && /^<\w+.+[^/]>$/.test(previous.content)) return false
    const content = src.slice(pos + 1, end - 1)
    // 静默探查先确定当前标签，公式内部的 `[` 不能抢成下一条链接的开头。
    if (/[\[\]]/.test(content)) {
      let links = linkRangesByInlineState.get(state)
      if (!links) {
        links = mathLinkRanges(src, 0)
        linkRangesByInlineState.set(state, links)
      }
      const references = state.env.references
      // 正式解析只保护闭括号仍在当前解析域内的标签；与 posMax 共用
      // 闭括号的 Lezer 候选，可能只是 TeX 中未配对的左括号。
      const labels = links.labels.filter(label => label.to < posMax && (!silent || label.from <= pos))
      if (mathCrossesLinkLabel(labels, pos, end, key =>
        references !== undefined && Object.hasOwn(references, key))) return false
    }
    if (!silent) {
      const token = state.push('math_inline', 'math', 0)
      token.markup = '$'
      token.content = content
    }
    state.pos = end
    return true
  })
  installMathRenderers(md)
  // Obsidian 把同符三连的斜体放在内层，公式优先继承斜体色。
  // 只调整包含公式且粗斜范围完全相同的三连；显式嵌套和普通文本沿用原顺序。
  md.inline.ruler2.after('emphasis', 'vsidian_math_triple_emphasis', ({ src, env, tokens, delimiters, tokens_meta }) => {
    if (env[imageAltParse] || (!src.includes('***') && !src.includes('___'))) return
    for (const pairs of [delimiters, ...tokens_meta.flatMap(meta => meta?.delimiters ? [meta.delimiters] : [])]) {
      for (let i = 0; i < pairs.length; i++) {
        const open = pairs[i]!
        if (open.length !== 3 || open.end < 0 || tokens[open.token]!.type !== 'em_open') continue
        const close = pairs[open.end]!
        const inner = pairs[i + 2]
        // 同一组三连产生相邻的 em/strong 定界 token，中间各有一个空 token。
        if (close.length !== 3 || inner?.token !== open.token + 2 || inner.end !== open.end - 2) continue
        const strongEnd = pairs[inner.end]!.token
        if (strongEnd !== close.token - 2 || tokens[inner.token]!.type !== 'strong_open') continue
        if (!tokens.slice(inner.token + 1, strongEnd)
          .some(token => token.type === 'math_inline' ||
            (token.type === 'vsidian_inline_html' && paintInlineHtml(token).hasMath))) continue
        ;[tokens[open.token], tokens[inner.token]] = [tokens[inner.token]!, tokens[open.token]!]
        ;[tokens[strongEnd], tokens[close.token]] = [tokens[close.token]!, tokens[strongEnd]!]
      }
    }
  })
  // 图片标签仍走原有纯文本投影。受下划线公式规则影响的标签先按旧规则
  // 重解析；在 inline 阶段替换 children，转义和实体仍由 core.text_join 接手。
  md.inline.ruler2.push('vsidian_preserve_image_alt', ({ env, tokens }) => {
    if (env[imageAltParse]) return
    for (const token of tokens) {
      if (token.type !== 'image' || (!token.content.includes('_$') && !token.content.includes('$_'))) continue
      token.children = []
      md.inline.parse(token.content, md, { ...env, [imageAltParse]: true }, token.children)
    }
  })
  // #246 混排嵌入占位渲染：token 无 children，inner 存 content 由本规则
  // 产出完整 span（显示文本 + data-inner——挂载配对与未升级降级的同源）
  md.renderer.rules['vsidian_embed_slot'] = (tokens, idx) => embedSlotHtml(tokens[idx]!.content)
  // #336（P3-04）图片嵌入渲染：目标为图片的嵌入直接产出 <img>——与普通
  // Markdown 图片同元素同管线（资源管理器装载与 chrome 装饰按 img 命中）
  md.renderer.rules['vsidian_embed_image'] = (tokens, idx) => embedImageHtml(tokens[idx]!.content)
  // #635 标准图片 token 的尺寸尾缀：markdown-it 把整段标签原文放进
  // token.content（`图注|100`），attrs 只有 src 与空 alt、无独立尺寸字段，
  // 所以剥离必须在 content 层面做。默认规则用 renderInlineAsText(children)
  // 重算 alt——children 里同样含尾缀文本，所以无尺寸形态必须原样走默认
  // 实现（保兼容），有尺寸时才自行设置 alt 与尺寸属性。
  const defaultImageRender = md.renderer.rules['image']
  md.renderer.rules['image'] = (tokens, idx, options, env, self) => {
    const token = tokens[idx]!
    token.attrSet('data-vsidian-markdown-image', '')
    // 无条件分段剥离（含单段 `![250](url)` 官方形态——parts.length 守卫会
    // 挡掉它，Live 侧同口径已支持）；size 为 null 时仍走默认实现分支，
    // 保持无尺寸行为逐字节一致（下方注释声明的兼容承诺）
    const split = splitAliasAndSize(token.content.split('|'))
    if (split.size === null) {
      // 无尺寸：与既有行为逐字节一致（alt 仍由 children 派生，含原后缀）
      if (defaultImageRender) {
        return defaultImageRender(tokens, idx, options, env, self)
      }
      token.attrs![token.attrIndex('alt')]![1] = self.renderInlineAsText(token.children!, options, env)
      return self.renderToken(tokens, idx, options)
    }
    const stripped = split.alias ?? ''
    const altIndex = token.attrIndex('alt')
    if (altIndex >= 0) {
      token.attrs![altIndex]![1] = stripped
    } else {
      token.attrPush(['alt', stripped])
    }
    const attrs = imageSizeAttrs(split.size)
    if (attrs.width !== null) {
      token.attrSet('width', attrs.width)
    }
    if (attrs.height !== null) {
      token.attrSet('height', attrs.height)
    }
    if (attrs.styleWidth !== null) {
      // 占位 % + 折算标记（装载后按固有宽折算 px，见 sizeAttributeHtml 注释）
      token.attrSet('style', `width:${attrs.styleWidth}`)
      token.attrSet(IMAGE_SIZE_PCT_ATTR, String(attrs.percentWidth))
    }
    return self.renderToken(tokens, idx, options)
  }
  // #60 Mermaid：fence 规则覆盖为容器输出（挂载后经 DOM API 渲染 SVG）
  installMermaidFenceRenderer(md)
  // #653/T02 Callout：blockquote 直属首段命中声明 → .callout 容器家族
  installCalloutTransform(md)
  // 编辑态把格内回车存成 br。阅读态只在表格 inline token 里重新解析
  // 无属性 br；#567 起 html:true 下其余 HTML 经 html_inline 渲染覆盖转义
  // （含格内重解析产物——全局字面，代码片段由解析器保留字面值）。
  // #248 格内嵌入：cell 内容含 `![[` 且含 `\|` 时，先按格内语义解码转义
  // 管道（decodeCellView——跳过行内代码 span）再重解析——否则 markdown-it
  // 的 escape 规则先消费 `\|`，把 `![[B\|别名]]` 拆断为 `![[B` + `|` + `别名]]`，
  // 嵌入占位（vsidian_embed_slot）不连续无法命中；解码后占位规则产出的
  // data-vsidian-embed-inner 为解码语义（`B|别名`），与 embedSlots 的
  // occurrence 扫描（scanEmbedsInTableRow 同源解码）配对一致。
  md.inline.ruler.before('html_inline', 'vsidian_table_break', (state, silent) => {
    if (!state.env.vsidianTableCell) return false
    const length = tableCellBreakLength(state.src, state.pos)
    if (!length) return false
    if (!silent) state.push('hardbreak', 'br', 0)
    state.pos += length
    return true
  })
  md.core.ruler.after('inline', 'vsidian_table_breaks', (state) => {
    let inTable = false
    for (const token of state.tokens) {
      if (token.type === 'table_open') inTable = true
      if (token.type === 'table_close') inTable = false
      if (inTable && token.type === 'inline') {
        const content = token.content
        const decode = content.includes('![[') && content.includes('\\|')
        if (decode || /<br/i.test(content)) {
          const reparsed = decode ? decodeCellView(content).text : content
          token.children = []
          md.inline.parse(reparsed, md, { ...state.env, vsidianTableCell: true }, token.children)
        }
        // 标在本格的 Markdown token 上，后续挂入格子的嵌入正文不参与着色。
        for (const child of token.children!) {
          if (child.type === 'code_inline') child.attrJoin('class', 'vsidian-reading-table-code')
        }
      }
    }
  })
  // #568（T03）行内 HTML 混排：插在 html_inline 之前（vsidian_table_break
  // 之后——表格格内 bare <br> 的既有放行优先，片段内的 br 由本规则整段
  // 消费后照常渲染）。完整片段（同行配对/原子标签，shared/htmlInline 单一
  // 事实源——与 Lezer HTMLTag 树派生对拍钉住）消费为单个 token 整段净化
  // 渲染；不成型（未闭合/孤立闭/跨行/非法语法）不命中，留给 html_inline
  // 默认链走 #567 的转义字面降级。片段内不递归 Markdown（规格红线——
  // **bold** 等标记字面呈现）。
  md.inline.ruler.before('html_inline', 'vsidian_inline_html', (state: StateInline, silent: boolean) => {
    if (state.src[state.pos] !== '<') {
      return false
    }
    const end = matchInlineHtmlFragmentAt(state.src, state.pos)
    if (end === null) {
      return false
    }
    if (!silent) {
      const token = state.push('vsidian_inline_html', '', 0)
      token.content = state.src.slice(state.pos, end)
    }
    state.pos = end
    return true
  })
  // #568（T03）行内片段渲染：净化装配（DOMPurify 单一事实源复用，
  // 行内降级回退为转义源码 span）；无包装容器类——原位渲染保持用户
  // DOM 形态（Q4=B：CSS 按实际 DOM 匹配，不引入额外包装干扰选择器语义）
  md.renderer.rules['vsidian_inline_html'] = (tokens, idx) => paintInlineHtml(tokens[idx]!).html
  installReadingTableSources(md)
  md.renderer.rules['table_open'] = (tokens, idx, options, env, self) => {
    const token = tokens[idx]!
    const bounds = env as ReadingRenderEnv | undefined
    if (token.map && bounds?.lineStarts) {
      const base = bounds.baseLine ?? 0
      token.attrSet('data-vsidian-table-from', String(bounds.lineStarts[base + token.map[0]]))
    }
    return self.renderToken(tokens, idx, options)
  }
  md.renderer.rules['list_item_open'] = (tokens, idx, _options, env) => {
    const map = (tokens[idx] as Token).map
    const bounds = env as unknown as ReadingRenderEnv | undefined
    if (!map || !bounds || !Array.isArray(bounds.lineStarts)) {
      return '<li>'
    }
    const { lineStarts, lineEnds, baseLine } = bounds
    const startLine = map[0] ?? 0
    const lastLine = Math.max(startLine, (map[1] ?? startLine + 1) - 1)
    const base = typeof baseLine === 'number' ? baseLine : 0
    const start = lineStarts[startLine + base] ?? 0
    const end = lineEnds[lastLine + base] ?? start
    return `<li data-vsidian-src-start="${start}" data-vsidian-src-end="${end}">`
  }
  return md
}

/** 渲染一段平衡的 token 流为 HTML（env 提供行界表，锚点规则读取） */
export function renderTokenHtml(
  md: InstanceType<typeof MarkdownIt>,
  tokens: Token[],
  env: ReadingRenderEnv,
): string {
  return md.renderer.render(tokens, md.options, env as unknown as Env)
}

/** 由全文构造行界表（lineStarts/lineEnds，0 基行号） */
export function buildLineBounds(text: string): ReadingRenderEnv {
  const lineStarts: number[] = []
  const lineEnds: number[] = []
  let at = 0
  for (const line of text.split('\n')) {
    lineStarts.push(at)
    lineEnds.push(at + line.length)
    at += line.length + 1
  }
  return { lineStarts, lineEnds }
}

/** DOM 纵深净化：移除 script/style/object/embed 元素与**未经白名单的**
 *  iframe、行内事件属性与危险协议链接（#572/T07 起：携带系统标记且
 *  sandbox 在场的 iframe 是 htmlSanitize 白名单产物——第一道闸已强制
 *  sandbox/权限面——豁免移除；其余维持移除，防御纵深语义不变） */
export function sanitizeReadingDom(root: HTMLElement): void {
  for (const el of Array.from(root.querySelectorAll('script, iframe, style, object, embed'))) {
    if (el.tagName === 'IFRAME' &&
      el.hasAttribute(IFRAME_APPROVED_ATTR) && el.hasAttribute('sandbox')) {
      continue
    }
    el.remove()
  }
  for (const el of Array.from(root.querySelectorAll('*'))) {
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase()
      if (name.startsWith('on')) {
        el.removeAttribute(attr.name)
      } else if ((name === 'href' || name === 'src') && isDangerousUrl(attr.value)) {
        el.removeAttribute(attr.name)
      }
    }
  }
}

function isDangerousUrl(value: string): boolean {
  const v = value.trim().toLowerCase()
  return v.startsWith('javascript:') || v.startsWith('vbscript:') || v.startsWith('data:text/html')
}

/**
 * 任务项转换：li 首文本以 `[ ] `/`[x] `/`[X] ` 开头时，替换为启用
 * checkbox（携带 marker 区间锚点与渲染态）并给 li 加 vsidian-reading-task 类。
 * marker 锚点 = li 首行内 `[` 字符起的三字符区间；data-vsidian-checked 记录
 * 渲染时勾选态（#9 点击意图的确定性来源——不受浏览器原生 checkbox
 * 激活时序影响）。点击交互由阅读容器的事件委托处理（syncController）。
 */
export function convertTaskItems(root: HTMLElement, text: string): void {
  for (const li of Array.from(root.querySelectorAll('li'))) {
    const anchorStart = Number(li.dataset['vsidianSrcStart'])
    if (!Number.isInteger(anchorStart) || anchorStart < 0) {
      continue
    }
    const lineEnd = text.indexOf('\n', anchorStart)
    const line = text.slice(anchorStart, lineEnd < 0 ? text.length : lineEnd)
    const m = TASK_ITEM_RE.exec(line)
    if (!m) {
      continue
    }
    const firstText = firstTextNode(li)
    if (!firstText || !firstText.nodeValue!.startsWith(`[${m[2]}] `)) {
      continue
    }
    const markerStart = anchorStart + m[0].indexOf('[')
    const checked = m[2] !== ' '
    const box = document.createElement('input')
    box.type = 'checkbox'
    box.className = READING_MARKDOWN_CLASS_NAMES.taskCheckbox
    box.checked = checked
    box.dataset['vsidianChecked'] = String(checked)
    box.dataset['vsidianSrcStart'] = String(markerStart)
    box.dataset['vsidianSrcEnd'] = String(markerStart + 3)
    firstText.parentNode!.insertBefore(box, firstText)
    firstText.nodeValue = firstText.nodeValue!.slice(4)
    li.classList.add(...joinObsidianDomAliasForReading(READING_MARKDOWN_CLASS_NAMES.taskItem).split(' '))
    if (firstText.nodeValue === '') {
      firstText.remove()
    }
  }
}

/** li 的第一个文本节点。松散列表（条目间空行）markdown-it 输出
 *  `<li><p>[ ] …</p></li>`：首子节点是 P 元素时向内取其首个文本节点
 *  作为复选框插入锚（复选框插到 <p> 内文本之前，marker 区间仍按 li 的
 *  src 锚点计算，不受松紧影响）；其余元素形态（嵌套列表等）仍是
 *  非任务形态，返回 null。 */
function firstTextNode(li: HTMLElement): Text | null {
  for (const node of Array.from(li.childNodes)) {
    if (node.nodeType === Node.TEXT_NODE && (node.nodeValue ?? '').length > 0) {
      return node as Text
    }
    if (node.nodeType === Node.ELEMENT_NODE) {
      return (node as Element).tagName === 'P'
        ? firstTextNode(node as HTMLElement)
        : null
    }
  }
  return null
}
