// Mermaid 围栏形态学单一事实源（工单 #60）：语言标记为 `mermaid` 的围栏
// 代码块识别 + CommonMark 围栏状态机行扫描。live 装饰（liveMermaid.ts 的
// 增量行扫描）与阅读渲染（readingBlocks/readingMarkdown 的 fence 判定）
// 共用——两处对「什么算 mermaid 围栏」的判定必须一致，否则同一文本在
// 两种视图呈现不同语义。
//
// 判定规则（CommonMark 围栏代码块语义的子集 + mermaid 语言过滤）：
// - info string 精确匹配 `mermaid`（trim 后全等）：前后空白容忍、大小写
//   敏感（CommonMark info 惯例——`Mermaid` 是另一语言）；`mermaid xxx`
//   多词不命中（与 GitHub/Obsidian 口径一致，见 #60 实施记录）。
// - 围栏标记：3 个及以上反引号或波浪线，缩进 0-3 视觉列（≥4 为缩进代码块，
//   不是围栏——伪围栏不误渲染的判定口径；Tab 按 CommonMark 折算到下一 4 倍
//   制表位，行首 Tab 起步即 ≥4 列）。反引号围栏的 info 不得含反引号。
// - 闭合围栏：同字符、run ≥ 开启 run、缩进 0-3 视觉列、行内不得有其他内容。
// - 开启围栏之后、闭合之前的所有行是内容——内层伪围栏（更长外层围栏、
//   或非 mermaid 围栏内的 ```mermaid 文本）不产出（状态机天然抑制）。
// - 未闭合围栏（EOF）不产出：稳定降级为源码显示。
//
// 引用前缀剥离（#674 T06）：识别输入与 code 内容都是剥引用前缀后的裸行
// （每层 `>` + 可选一个空格，层数与剥除长度随行携带），from/to 保持全文
// LF 坐标（from 为开围栏行行首、含前缀）。开闭同容器：内容/闭合行剥
// 「开启行的层数」，层数不足的行是容器断开——未闭合终止（不产出，当前行
// 落回普通重扫），与 CommonMark 核心规则一致（markdown-it 引用内 fence
// 在容器断开处自动闭合）；公式块扫描器（math.ts）是跨容器延续口径，与
// 本模块不同源——各自对齐对应 Reading 引擎：fence=CommonMark 核心、
// math=@vscode/markdown-it-katex 的 src 级贪婪。
//
// 引用前缀工具与 ContentLineMapEntry 的单一事实源在 shared/math.ts（math
// 扫描器同口径消费，两模块不各建一份）。
// 本模块不依赖 vscode/DOM/CM6（node 单测直驱；宿主与 webview 双产物共用）。
// 已知差异（记录于 docs/perf/2026-09-mermaid-rendering.md）：阅读侧由
// markdown-it 解析，列表/引用容器内嵌套围栏会渲染 mermaid；live 侧行扫描
// 同样识别 0-3 缩进围栏（嵌套列表场景对齐）。引用内围栏 #674（T06）起
// 双端都识别（识别输入为剥引用前缀后的裸行）；容器断开（引用内开、顶层
// 闭）时 live 终止降级显源码、阅读侧引用内 fence 以空内容自动闭合——
// 降级方向安全。

import type { SyntaxNode, Tree } from '@lezer/common'
import { stripQuoteLayers, stripQuotePrefix, type ContentLineMapEntry } from './math'
import { HIGHLIGHT_MAX_LINES, resolveCodeLanguage } from './codeLangs'

/** #60 Mermaid 稳定类名（live widget 与阅读 fence 容器共用；Obsidian
 *  对应 `.mermaid`，见选择器映射表） */
export const MERMAID_CLASS_NAMES = {
  /** 渲染容器：live widget 外层与阅读围栏容器（挂载后内含 mermaid SVG 或降级内容） */
  diagram: 'vsidian-mermaid',
  /** 语法/渲染失败的降级态（错误信息 + 源码展示，可读可回到源码编辑） */
  error: 'vsidian-mermaid-error',
} as const

/** 容器 data 属性：围栏源码（转义后随块 html 输出，挂载钩子读取渲染） */
export const MERMAID_CODE_ATTR = 'data-vsidian-mermaid-code'

/** 容器 data 属性：渲染状态（loading/rendered/error；探针与重复渲染防护） */
export const MERMAID_STATE_ATTR = 'data-vsidian-mermaid-state'

/** 容器 data 属性：图形化渲染语言（#111 阅读容器标注，按钮组与弹窗消费） */
export const GRAPHIC_LANG_ATTR = 'data-vsidian-graphic-lang'

/** 容器 data 属性：当前生效渲染提供者（#358 T09——'builtin' 或
 *  `${addonId}/${rendererId}`；容器所有权观测，接管切换的释放与重挂依据；
 *  内部观测属性，非公开样式契约入口） */
export const GRAPHIC_PROVIDER_ATTR = 'data-vsidian-graphic-provider'

/** 容器 data 属性：挂载时的目标视图模式（'live' | 'reading'——热切换
 *  全文档扫描重派发时恢复挂载上下文用；内部观测属性） */
export const GRAPHIC_MODE_ATTR = 'data-vsidian-graphic-mode'

/**
 * #358 T09 动态渲染型围栏语言集：附加组件渲染提供者按生效表声明的语言
 * （webview 侧经 setDynamicRenderedFenceLanguages 维护；默认空 = 仅内置
 * 注册表判定）。默认 trim 后全等、大小写敏感。动态集由 webview 装配层
 * 写入，宿主产物不消费该状态。
 */
export interface RenderedFenceLanguages {
  exact: ReadonlySet<string>
  /** 仅选择加入的提供者；显式不渲染的精确行（如不可用主题）不得被此表绕过。 */
  folded: ReadonlySet<string>
  excluded: ReadonlySet<string>
}

let dynamic: RenderedFenceLanguages = { exact: new Set(), folded: new Set(), excluded: new Set() }

/** 更新动态语言集；返回是否有变化（变化时调用方负责触发 fence 表重扫） */
export function setDynamicRenderedFenceLanguages(languages: Iterable<string> | RenderedFenceLanguages): boolean {
  const next: RenderedFenceLanguages = typeof languages === 'object' && 'exact' in languages ? languages : {
    exact: new Set([...languages].map(l => l.trim()).filter(Boolean)),
    folded: new Set(), excluded: new Set(),
  }
  const same = (a: ReadonlySet<string>, b: ReadonlySet<string>) => a.size === b.size && [...a].every(lang => b.has(lang))
  if (same(dynamic.exact, next.exact) && same(dynamic.folded, next.folded) && same(dynamic.excluded, next.excluded)) {
    return false
  }
  dynamic = next
  return true
}

/** 动态语言集快照（测试与探针） */
export function dynamicRenderedFenceLanguageSnapshot(): ReadonlySet<string> {
  return dynamic.exact
}

/** info string 是否标记渲染型围栏（默认 trim 后全等、大小写敏感；判定源 =
 *  RENDERED_FENCE_LABELS 注册表 ∪ #358 T09 附加组件动态语言集——内置
 *  注册表仍是内置提供者的支持语言事实源，webview 侧管线注册表见
 *  graphicRenderers.ts，两侧键集一致性由契约测试钉住）。当前内置仅
 *  mermaid；附加组件渲染语言经生效表计入动态集 */
export function isRenderedFenceInfo(info: string): boolean {
  const trimmed = info.trim()
  return Object.prototype.hasOwnProperty.call(RENDERED_FENCE_LABELS, trimmed) || dynamic.exact.has(trimmed) ||
    (dynamic.folded.size > 0 && !dynamic.excluded.has(trimmed) && dynamic.folded.has(trimmed.toLowerCase()))
}

/**
 * 渲染型围栏的语言显示名（卡片编辑态的头部标签；键 = trim 后的 info）。
 * 当前仅 mermaid——未来新增「会被渲染成图形的围栏语言」（图表 DSL 等）
 * 时，在此登记显示名，并在围栏标志判定（FenceSpan.rendered 的渲染型
 * 语义）同步扩展；这类围栏编辑态走代码块卡片、呈现态让位专属渲染管线。
 */
export const RENDERED_FENCE_LABELS: Readonly<Record<string, string>> = {
  mermaid: 'Mermaid',
}

/** 一次围栏出现（无论语言；非 mermaid 围栏由增量重建消费以抑制嵌套伪围栏）。
 *  from/to 为 LF 全文 UTF-16 code unit offset：from 含开围栏行行首、
 *  to 含闭围栏行行尾（不含换行），与 MathOccurrence 的映射语义同构 */
export interface FenceSpan {
  from: number
  to: number
  /** 围栏字符（反引号或波浪线） */
  char: '`' | '~'
  /** 开围栏 run 长度（≥3） */
  run: number
  /** 是否渲染型围栏（RENDERED_FENCE_LABELS 命中；#111 起驱动图形化
   *  代码块交互：live widget 发射、卡片让位、阅读容器输出） */
  rendered: boolean
  /** 开围栏 info string 原文（#79 代码块卡片消费：语言路由与标签） */
  info: string
  /** 围栏内容（内容行以 \n 拼接，不含围栏标记行；#674 T06 起为剥引用
   *  前缀后的裸行拼接——KaTeX/Mermaid 干净输入，探针 S3 已验证） */
  code: string
  /** 内容行 → 原文行偏移映射（#674 T06；形状与折算公式见 math.ts 的
   *  ContentLineMapEntry——两扫描产物共用同一映射语义，不建第二份派生） */
  lineMap: ContentLineMapEntry[]
  /** 列表容器内独立缩进围栏的视觉缩进列数（用于卡片左缩进与容器前导空白隐藏；
   *  顶层 0–3 空格围栏与纯引用内围栏均不设，保持既有行为） */
  listIndentCols?: number
  /** 正文与闭围栏行需剥离的列表缩进列数（仅与 listIndentCols 不同时设，如同行 `- ```js`） */
  bodyIndentCols?: number
  /** 代码体仍保留的开围栏缩进列数，用于词法解析；列表已剥离的部分不重复计算。 */
  openingIndent?: number
  /** 引用内 Tab 必须在原文列上展开。逐行记录剥去容器后属于代码的前导空白。 */
  diffPrefixes?: readonly string[]
  /** 同行列表开围栏（如 `- ```js`）中开围栏符号相对开围栏行首的 UTF-16 偏移 */
  openMarkOffset?: number
  /** 围栏所在的引用前缀层数（>0 时区分引用前缀与列表缩进区间） */
  quoteDepth?: number
  /** CommonMark 精确去缩进后的复制/图形源码（仅因跨界 Tab 局部消耗与 code 不同时设） */
  copyCode?: string
}

/** 围栏用于复制或图形渲染的 CommonMark 去缩进源码（无跨界 Tab 时直接复用 code）。 */
export function fenceCopyCode(span: Pick<FenceSpan, 'code' | 'copyCode'>): string {
  return span.copyCode ?? span.code
}

/** 围栏正文与闭围栏行需剥离/隐藏的列表视觉缩进列数。 */
export function fenceBodyIndentCols(span: Pick<FenceSpan, 'listIndentCols' | 'bodyIndentCols'>): number {
  return span.bodyIndentCols ?? span.listIndentCols ?? 0
}

/** 窗口末尾仍开放的围栏（增量重建延伸扫描的驱动信息；也作为续扫输入——
 *  下一批行段以它为 initialOpen 传入，开放状态跨批延续） */
export interface OpenFence {
  from: number
  openingIndent?: number
  char: '`' | '~'
  run: number
  rendered: boolean
  /** 开围栏 info string 原文（闭合时随 FenceSpan 产出） */
  info: string
  /** 已累积的内容行（\n 拼接；剥引用前缀后的裸行） */
  code: string
  /** 开启行的引用前缀层数（#674 T06：续扫批对内容/闭合行做同容器判定） */
  depth: number
  /** 已累积内容行的原文锚定（闭合时随 FenceSpan 产出；跨批延续不重算） */
  lineMap: ContentLineMapEntry[]
}

/** 窗口行扫描结果：已闭合围栏 + 末尾开放状态 */
export interface FenceScanResult {
  spans: FenceSpan[]
  open: OpenFence | null
}

/** 围栏开启/闭合匹配（rest 为剥缩进后的行内容）；返回 run 与 info，无则 null */
function matchFenceOpen(rest: string): { run: number; info: string; char: '`' | '~' } | null {
  const m = /^(`{3,}|~{3,})(.*)$/.exec(rest)
  if (!m) {
    return null
  }
  return { run: m[1]!.length, info: m[2] ?? '', char: m[1]![0]! as '`' | '~' }
}

/** rest 是否为闭合围栏（同字符 run ≥ openRun 且余文全空白） */
function isFenceClose(rest: string, char: '`' | '~', openRun: number): boolean {
  const m = new RegExp(`^(${char === '`' ? '`' : '~'}{${openRun},})(\\s*)$`).exec(rest)
  return m !== null
}

/** 行首缩进的视觉列数与剥除点（CommonMark 口径：Tab 折算到下一 4 倍制表位，
 *  一个 Tab = 推进到下一个 4 列边界——`\t```mermaid` 是 4 列缩进的缩进代码
 *  块，不开启围栏，与阅读侧 markdown-it 一致）；仅空格与 Tab 计入缩进 */
function indentColumns(line: string): { cols: number; restStart: number } {
  let col = 0
  let i = 0
  while (i < line.length) {
    const ch = line[i]!
    if (ch === ' ') {
      col += 1
      i += 1
    } else if (ch === '\t') {
      col += 4 - (col % 4)
      i += 1
    } else {
      break
    }
  }
  return { cols: col, restStart: i }
}

/**
 * 扫描连续行集合中的全部围栏（CommonMark 围栏状态机；含非 mermaid 围栏）。
 * firstLineStart 为首行行首的全文 offset（围栏区间以全文坐标产出）。
 * initialOpen 为窗口起点之前已处的开放围栏（增量续扫时传入上一批的终态
 * open——只扫新行段、开放状态延续，闭合时产出含窗口外前缀的完整 code）。
 * 仅产出已闭合围栏；未闭合（EOF/窗口截断）不产出。
 * 纯函数，node 单测直驱；live 增量与阅读语义对照共用。
 */
export function scanFenceSpans(lines: readonly string[], firstLineStart: number): FenceSpan[] {
  return scanFencesDetailed(lines, firstLineStart).spans
}

/**
 * 图形化围栏源码重定位（#111 弹窗刷新语义）：在当前文档全文中找回该
 * 语言围栏的最新内容。优先精确匹配 prevCode（来源围栏未变，刷新为无
 * 操作）；否则该语言围栏恰好一个时取其内容（单图文档被外部改写的主
 * 场景）；多围栏且旧内容已不在（无法判定弹窗对应哪个）返回 null，
 * 调用方回退打开时快照。纯函数，node 单测直驱。
 */
export function locateGraphicFenceCodeInSpans(
  spans: readonly FenceSpan[],
  language: string,
  prevCode: string,
): string | null {
  const lang = language.trim()
  const same = spans.filter((span) => span.rendered && span.info.trim() === lang)
  for (const span of same) {
    if (fenceCopyCode(span) === prevCode) {
      return prevCode
    }
  }
  return same.length === 1 ? fenceCopyCode(same[0]!) : null
}

/** 同 scanFenceSpans，另回报窗口末尾的开放围栏状态（增量重建延伸用）。
 *  #674（T06）起识别输入为剥引用前缀后的裸行（缩进/围栏判定口径不变），
 *  from/to 保持全文 LF 坐标、code 与 lineMap 为剥前缀后的产物；开闭同
 *  容器判定依赖 OpenFence.depth（跨批续扫时随 initialOpen 携带）。 */
export function scanFencesDetailed(
  lines: readonly string[],
  firstLineStart: number,
  initialOpen: OpenFence | null = null,
): FenceScanResult {
  const spans: FenceSpan[] = []
  // 工作态：code 为裸内容行数组（join('\n') 即产物 code），contentLen 为
  // 已累积长度（含分隔符——下一行的 contentOffset），depth 为开启行层数
  let open: {
    from: number
    openingIndent?: number
    char: '`' | '~'
    run: number
    rendered: boolean
    info: string
    code: string[]
    depth: number
    lineMap: ContentLineMapEntry[]
    contentLen: number
  } | null = initialOpen
    ? {
        from: initialOpen.from,
        openingIndent: initialOpen.openingIndent,
        char: initialOpen.char,
        run: initialOpen.run,
        rendered: initialOpen.rendered,
        info: initialOpen.info,
        // code 空串歧义消解（PR678-002）：零内容行与恰好一个空内容行
        // 都产空串——以 lineMap 条目数区分（多行全空时 code 为 '\n…'
        // 非空不歧义）；续批若丢空行，增量产物与全量分叉、复制载荷
        // 少一个换行
        code: initialOpen.code === '' && initialOpen.lineMap.length === 0
          ? []
          : initialOpen.code.split('\n'),
        depth: initialOpen.depth,
        lineMap: initialOpen.lineMap,
        contentLen: initialOpen.code === '' && initialOpen.lineMap.length === 0
          ? 0
          : initialOpen.code.split('\n').join('\n').length + 1,
      }
    : null
  let lineStart = firstLineStart
  for (const line of lines) {
    const { bare, depth } = stripQuotePrefix(line)
    if (open) {
      if (depth >= open.depth) {
        // 剥开启层数后的行做闭合判定与内容累积（层数更多时剩余的 > 前缀
        // 属嵌套引用内容，原样保留——CommonMark 引用标记逐层消耗语义）
        const consumed = stripQuoteLayers(line, open.depth)!
        const segStart = line.length - consumed.length
        const { cols, restStart } = indentColumns(consumed)
        if (cols <= 3 && isFenceClose(consumed.slice(restStart), open.char, open.run)) {
          spans.push({
            from: open.from,
            ...(open.openingIndent && { openingIndent: open.openingIndent }),
            to: lineStart + line.length,
            char: open.char,
            run: open.run,
            rendered: open.rendered,
            info: open.info,
            code: open.code.join('\n'),
            lineMap: open.lineMap,
          })
          open = null
          lineStart += line.length + 1
          continue
        }
        open.code.push(consumed)
        open.lineMap.push({ contentOffset: open.contentLen, lineStart, prefixLen: segStart })
        open.contentLen += consumed.length + 1
        lineStart += line.length + 1
        continue
      }
      // 容器断开（层数不足）：未闭合终止不产出，当前行落回普通重扫
      // （可能与 markdown-it 的「引用内 fence 自动闭合为空内容」分叉：
      // live 降级显源码，方向安全）
      open = null
    }
    const { cols, restStart } = indentColumns(bare)
    if (cols <= 3) {
      const hit = matchFenceOpen(bare.slice(restStart))
      if (hit && !(hit.char === '`' && hit.info.includes('`'))) {
        open = {
          from: lineStart,
          openingIndent: cols,
          char: hit.char,
          run: hit.run,
          rendered: isRenderedFenceInfo(hit.info),
          info: hit.info,
          code: [],
          depth,
          lineMap: [],
          contentLen: 0,
        }
      }
    }
    lineStart += line.length + 1
  }
  return {
    spans,
    open: open
      ? {
          from: open.from,
          ...(open.openingIndent && { openingIndent: open.openingIndent }),
          char: open.char,
          run: open.run,
          rendered: open.rendered,
          info: open.info,
          code: open.code.join('\n'),
          depth: open.depth,
          lineMap: open.lineMap,
        }
      : null,
  }
}

interface TreeDocLike {
  readonly lines: number
  readonly length: number
  line(n: number): { readonly number: number; readonly from: number; readonly to: number; readonly text: string }
  lineAt(pos: number): { readonly number: number; readonly from: number; readonly to: number; readonly text: string }
  sliceString(from: number, to: number): string
}

const TREE_FENCE_CONTAINERS = new Set(['Document', 'Blockquote', 'BulletList', 'OrderedList', 'ListItem'])

function visualColumnAt(line: string, offset: number): number {
  let col = 0
  for (let i = 0; i < offset && i < line.length; i++) {
    col += line[i] === '\t' ? 4 - (col % 4) : 1
  }
  return col
}

/** 开围栏相对引用内容起点的列数。引用分隔 Tab 只贡献一列给引用。 */
export function fenceOpenIndentCols(
  text: string, markOffset: number, quote: { prefixLen: number; virtualSpaces: number },
): number {
  return visualColumnAt(text, markOffset) - visualColumnAt(text, quote.prefixLen) + quote.virtualSpaces
}

/** 从 line[startIndex] 起消耗至多 maxCols 视觉列的空白：
 *  - chars：仅完整消耗的字符数，保证 lineMap 不劈开跨界 Tab；
 *  - end：包含跨界 Tab 的源码右端；extraSpaces 为该 Tab 剩给正文的列数，
 *    也可能来自 startIndex 前的引用分隔 Tab；
 *  - copyText：按 CommonMark §2.2 展开剩余列后的正文。 */
export function consumeVisualIndent(
  line: string,
  startIndex: number,
  maxCols: number,
  leadingVirtualSpaces = 0,
): { chars: number; consumedCols: number; end: number; extraSpaces: number; copyText: string } {
  let consumed = leadingVirtualSpaces
  const baseCol = consumed < maxCols ? visualColumnAt(line, startIndex) - leadingVirtualSpaces : 0
  let end = startIndex
  while (end < line.length && consumed < maxCols) {
    const ch = line[end]
    if (ch !== ' ' && ch !== '\t') break
    consumed += ch === '\t' ? 4 - ((baseCol + consumed) % 4) : 1
    end++
  }
  const consumedCols = Math.min(consumed, Math.max(0, maxCols))
  const extraSpaces = consumed - consumedCols
  const chars = Math.max(0, end - startIndex - (extraSpaces > 0 ? 1 : 0))
  const copyText = (extraSpaces > 0 ? ' '.repeat(extraSpaces) : '') + line.slice(end)
  return { chars, consumedCols, end, extraSpaces, copyText }
}

/** 单行引用前缀与列表容器前导空白边界（供树提取与 Live 卡片隐藏共用）。 */
export function stripLineIndentChars(
  lineText: string,
  quoteDepth: number,
  listIndentCols: number,
  knownQuotePrefixLen?: number,
): { quotePrefixLen: number; indentEnd: number } {
  let quotePrefixLen: number
  if (knownQuotePrefixLen !== undefined) {
    quotePrefixLen = Math.min(Math.max(knownQuotePrefixLen, 0), lineText.length)
  } else if (quoteDepth > 0) {
    const consumed = stripQuoteLayers(lineText, quoteDepth)
    if (consumed !== null) {
      quotePrefixLen = lineText.length - consumed.length
    } else {
      // 深层列表（≥4 列缩进）内的引用行：先越过外层列表前导空白再剥 quoteDepth 层 >
      const leading = /^[ \t]*/.exec(lineText)?.[0].length ?? 0
      const nested = stripQuoteLayers(lineText.slice(leading), quoteDepth)
      quotePrefixLen = nested === null ? 0 : lineText.length - nested.length
    }
  } else {
    quotePrefixLen = 0
  }
  const listChars = listIndentCols > 0 ? consumeVisualIndent(lineText, quotePrefixLen, listIndentCols).chars : 0
  return { quotePrefixLen, indentEnd: quotePrefixLen + listChars }
}

/** 基于 Lezer 语法树上的真实 QuoteMark 节点计算某行的引用前缀结束位，
 *  统一覆盖顶层引用、引用内列表以及列表内引用（含 4+ 列深层缩进引用）。 */
export function quotePrefixOnLine(
  tree: Tree,
  line: { readonly from: number; readonly to: number; readonly text: string },
  quoteDepth: number,
): { prefixLen: number; virtualSpaces: number } | null {
  if (quoteDepth <= 0) return { prefixLen: 0, virtualSpaces: 0 }
  const marks: number[] = []
  tree.iterate({
    from: line.from,
    to: line.to,
    enter(ref) {
      if (ref.name === 'QuoteMark' && ref.from >= line.from && ref.to <= line.to) {
        marks.push(ref.to - line.from)
      }
    },
  })
  if (marks.length < quoteDepth) return null
  const markEnd = marks[quoteDepth - 1]!
  const next = line.text[markEnd]
  if (next === ' ') {
    return { prefixLen: markEnd + 1, virtualSpaces: 0 }
  }
  if (next === '\t') {
    // CommonMark：> 后紧跟 Tab 时消耗 1 列可选空格，剩余视觉列展开为空格供后续正文使用
    const step = 4 - (visualColumnAt(line.text, markEnd) % 4)
    return { prefixLen: markEnd + 1, virtualSpaces: Math.max(0, step - 1) }
  }
  return { prefixLen: markEnd, virtualSpaces: 0 }
}

/** 检测开围栏行引用前缀与开围栏标记之间是否仅含空白与 ListMark（如 `- ```js` / `1. ```js`）。 */
function inlineListOpenPrefix(
  tree: Tree,
  openLine: { readonly from: number; readonly text: string },
  openQuoteLen: number,
  openMarkOffset: number,
): { firstListMarkOffset: number } | null {
  const startPos = openLine.from + openQuoteLen
  const endPos = openLine.from + openMarkOffset
  const ranges: Array<{ from: number; to: number }> = []
  tree.iterate({
    from: startPos,
    to: endPos,
    enter(ref) {
      if (ref.name === 'ListMark' && ref.from >= startPos && ref.to <= endPos) {
        ranges.push({ from: ref.from - openLine.from, to: ref.to - openLine.from })
      }
    },
  })
  if (ranges.length === 0) return null
  ranges.sort((a, b) => a.from - b.from)
  let cursor = openQuoteLen
  for (const r of ranges) {
    if (r.from < cursor) continue
    if (!/^[ \t]*$/.test(openLine.text.slice(cursor, r.from))) return null
    cursor = r.to
  }
  if (!/^[ \t]*$/.test(openLine.text.slice(cursor, openMarkOffset))) return null
  return { firstListMarkOffset: ranges[0]!.from }
}

/**
 * 从 Lezer 增量语法树提取 [from, to] 内已闭合围栏（含深层列表 ≥4 空格、
 * 列表内引用与同行列表开围栏）：
 * - 只下潜可包含围栏的容器节点，跳过段落/标题/表格等叶块；
 * - 顶层与纯引用内围栏保持与 scanFencesDetailed 一致的坐标、code 与无列表缩进语义；
 * - 列表项内独立缩进围栏记录 listIndentCols 并在正文剥离对应视觉列空白；
 * - 同行开围栏（如 `- ```js` / `1. ```js`）记录 openMarkOffset 与 bodyIndentCols，
 *   保持开围栏行列表标记不受替换冲突、正文正常剥离缩进。
 */
export function extractFenceSpansFromTree(
  doc: TreeDocLike,
  tree: Tree,
  from = 0,
  to = doc.length,
): FenceSpan[] {
  const spans: FenceSpan[] = []
  const visit = (node: SyntaxNode, quoteDepth: number, inList: boolean): void => {
    if (TREE_FENCE_CONTAINERS.has(node.name)) {
      const nextQuote = quoteDepth + (node.name === 'Blockquote' ? 1 : 0)
      const nextList = inList || node.name === 'ListItem'
      for (let child = node.childAfter(from); child && child.from <= to; child = child.nextSibling) {
        visit(child, nextQuote, nextList)
      }
      return
    }
    if (node.name !== 'FencedCode') return
    const first = node.firstChild
    const last = node.lastChild
    if (!first || !last || first === last || first.name !== 'CodeMark' || last.name !== 'CodeMark') return
    const openLine = doc.lineAt(first.from)
    if (openLine.from < from || openLine.from > to) return
    const closeLine = doc.lineAt(last.from)
    if (closeLine.number <= openLine.number) return

    const openQuote = quotePrefixOnLine(tree, openLine, quoteDepth)
    const closeQuote = quotePrefixOnLine(tree, closeLine, quoteDepth)
    if (openQuote === null || closeQuote === null) return

    const openQuoteLen = openQuote.prefixLen
    const openMarkOffset = first.from - openLine.from
    if (openMarkOffset < openQuoteLen) return
    const beforeMark = openLine.text.slice(openQuoteLen, openMarkOffset)
    const openIndentCols = fenceOpenIndentCols(openLine.text, openMarkOffset, openQuote)

    let listIndentCols = 0
    let bodyIndentCols = 0
    let inlineOpenMarkOffset: number | undefined
    if (/^[ \t]*$/.test(beforeMark)) {
      if (inList && openIndentCols > 0) {
        listIndentCols = openIndentCols
        bodyIndentCols = openIndentCols
      }
    } else if (inList) {
      const inlineList = inlineListOpenPrefix(tree, openLine, openQuoteLen, openMarkOffset)
      if (!inlineList) return
      inlineOpenMarkOffset = openMarkOffset
      bodyIndentCols = openIndentCols
      const outerCols = fenceOpenIndentCols(openLine.text, inlineList.firstListMarkOffset, openQuote)
      listIndentCols = Math.max(0, outerCols)
    } else {
      return
    }

    const openMarkText = doc.sliceString(first.from, first.to)
    const ch = openMarkText[0]
    if (ch !== '`' && ch !== '~') return
    const info = doc.sliceString(first.to, openLine.to)

    const codeLines: string[] = []
    const copyLines: string[] = []
    const diffPrefixes: string[] | undefined = (quoteDepth > 0 || inList) &&
      closeLine.number - openLine.number - 1 <= HIGHLIGHT_MAX_LINES &&
      resolveCodeLanguage(info)?.id === 'diff' ? [] : undefined
    let hasTab = openLine.text.includes('\t')
    let copyDiffers = false
    const lineMap: ContentLineMapEntry[] = []
    let contentLen = 0
    for (let n = openLine.number + 1; n < closeLine.number; n++) {
      const line = doc.line(n)
      const q = quotePrefixOnLine(tree, line, quoteDepth)
      if (q === null) return
      const { chars, copyText } = consumeVisualIndent(line.text, q.prefixLen, bodyIndentCols, q.virtualSpaces)
      const indentEnd = q.prefixLen + chars
      const bare = line.text.slice(indentEnd)
      if (diffPrefixes) {
        hasTab ||= line.text.includes('\t')
        // 仅供词法：保留 Tab 跨界余列，不能从剥掉引用后的列 0 重新展开。
        const semantic = openIndentCols === bodyIndentCols ? copyText
          : consumeVisualIndent(line.text, q.prefixLen, openIndentCols, q.virtualSpaces).copyText
        diffPrefixes.push(/^[ \t]*/.exec(semantic)![0])
      }
      codeLines.push(bare)
      copyLines.push(copyText)
      if (copyText !== bare) copyDiffers = true
      lineMap.push({ contentOffset: contentLen, lineStart: line.from, prefixLen: indentEnd })
      contentLen += bare.length + 1
    }

    const span: FenceSpan = {
      from: openLine.from,
      to: closeLine.to,
      char: ch,
      run: openMarkText.length,
      rendered: isRenderedFenceInfo(info),
      info,
      code: codeLines.join('\n'),
      lineMap,
    }
    if (listIndentCols > 0) span.listIndentCols = listIndentCols
    if (openIndentCols > bodyIndentCols) span.openingIndent = openIndentCols - bodyIndentCols
    if (diffPrefixes && hasTab) span.diffPrefixes = diffPrefixes
    if (bodyIndentCols > 0 && bodyIndentCols !== listIndentCols) span.bodyIndentCols = bodyIndentCols
    if (inlineOpenMarkOffset !== undefined) span.openMarkOffset = inlineOpenMarkOffset
    if (quoteDepth > 0) span.quoteDepth = quoteDepth
    if (copyDiffers) span.copyCode = copyLines.join('\n')
    spans.push(span)
  }
  visit(tree.topNode, 0, false)
  return spans
}

/** 基于纯文本与外部传入的 Lezer 树构造轻量文档视图，供无 CM6 场景复用树提取。 */
export function extractFenceSpansFromParsedText(doc: string, tree: Tree): FenceSpan[] {
  const lineTexts = doc.split('\n')
  const lineStarts: number[] = new Array(lineTexts.length)
  const lineEnds: number[] = new Array(lineTexts.length)
  let offset = 0
  for (let i = 0; i < lineTexts.length; i++) {
    lineStarts[i] = offset
    offset += lineTexts[i]!.length
    lineEnds[i] = offset
    offset += 1
  }
  const makeLine = (idx: number) => ({
    number: idx + 1,
    from: lineStarts[idx]!,
    to: lineEnds[idx]!,
    text: lineTexts[idx]!,
  })
  const docLike: TreeDocLike = {
    lines: lineTexts.length,
    length: doc.length,
    line: (n: number) => makeLine(n - 1),
    lineAt(pos: number) {
      const clamped = Math.min(Math.max(pos, 0), doc.length)
      let lo = 0
      let hi = lineTexts.length - 1
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1
        if (lineStarts[mid]! <= clamped) lo = mid
        else hi = mid - 1
      }
      return makeLine(lo)
    },
    sliceString: (from: number, to: number) => doc.slice(from, to),
  }
  return extractFenceSpansFromTree(docLike, tree)
}
