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

import { stripQuoteLayers, stripQuotePrefix, type ContentLineMapEntry } from './math'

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
}

/** 窗口末尾仍开放的围栏（增量重建延伸扫描的驱动信息；也作为续扫输入——
 *  下一批行段以它为 initialOpen 传入，开放状态跨批延续） */
export interface OpenFence {
  from: number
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
export function locateGraphicFenceCode(doc: string, language: string, prevCode: string): string | null {
  const spans = scanFenceSpans(doc.split('\n'), 0)
  const lang = language.trim()
  const same = spans.filter((span) => span.rendered && span.info.trim() === lang)
  for (const span of same) {
    if (span.code === prevCode) {
      return prevCode
    }
  }
  return same.length === 1 ? same[0]!.code : null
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
