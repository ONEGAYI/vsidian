// 块 id 形态学与块边界判定单一事实源（#159 宿主块定位 / #162 复制块链接
// 入口）：宿主 wikilinkTarget.findBlockOffset 与 webview 统一右键菜单
// （#183 起为 syncController 的 copyBlockLink 链路，前身 blockMenu 已退役
// 并入）同源，两端对「什么算块、块 id 写在哪、已有 id 怎么认」的判定逐字
// 节一致。
//
// 块 id 双形态（#163 验收反馈对齐 Obsidian；识别是增集——两形态并存，
// 不剥夺用户手写任一形态的选择权）：
// - 行尾形态（#159/#162 原生）：正文 + 至少一个空格/制表符 + `^id` + 行尾
// - 独立行形态（#163 起新的默认写入形态）：整行仅 `^id`（容忍前后空白与
//   缩进），Obsidian 语义中归属其上方块（跨空行回溯第一个非空行所属块，
//   紧贴无空行同样归属）
//
// 坐标约定：入参一律为**已剥行尾 \r 的行数组**（webview CM6 全程 LF 坐标
// 天然满足；宿主侧自行剥 \r 后传入——宿主系 offset 的 \r 累计归宿主，
// 本模块只认行索引，不产文本偏移）。
//
// 规则（与 #159 findBlockOffset 的既有矩阵同口径，写入测试固定）：
// - 块 id 行尾标记：见上「双形态」；id 字符集 [A-Za-z0-9-]（Obsidian 官方
//   约束，与 wikilink.ts 的 BLOCK_ID_RE 同集）。跨行行内代码的伪标记由
//   scanBlockIdMarks 按 Markdown 语法排除
// - 围栏代码块内部的标记不是块标记（是代码内容）；闭围栏行行尾标记是
//   围栏代码块自身的块 id（Obsidian 形态）；开围栏行的 `^` 属 info string
// - 块边界 = 空行（含纯空白行）、文件头尾或围栏行（普通块的上下行是
//   围栏行时互不吞并——围栏块自成一块）
// - 未闭合围栏延伸到文件末行（与宿主「其后内容全部跳过」语义对齐）
//
// 本模块不依赖 vscode/DOM/CM6（node 单测直驱；宿主与 webview 双产物共用）。
import type { SyntaxNode, Tree } from '@lezer/common'
import { lineContainerPrefixLength } from './listPrefix'
import { markdownTreeParser } from './markdownDoc'

/** 块 id 行尾标记：正文 + 至少一空格/制表符 + `^id` + 行尾（尾随空白容忍）。
 *  id 全字匹配由捕获组与目标串全等保证（`^abc-def` 不被 `abc` 命中） */
export const BLOCK_ID_LINE_RE = /[ \t]\^([A-Za-z0-9-]+)[ \t]*$/

/** 块 id 独立行标记（#163 验收反馈）：整行仅 `^id`（容忍前后空白与缩进）。
 *  带正文的行不匹配（那是行尾形态的领地）；`^^`、越集字符不匹配 */
export const STANDALONE_BLOCK_ID_RE = /^[ \t]*\^([A-Za-z0-9-]+)[ \t]*$/

/** 行尾块 id 标记：无标记返回 null（围栏语义由调用方判定——本函数只认
 *  行尾形态，闭围栏行的标记是围栏块自身 id 这一判定在调用方） */
export function blockIdOfLine(line: string): string | null {
  const m = BLOCK_ID_LINE_RE.exec(line)
  return m ? m[1]! : null
}

/** 独立行块 id 标记：整行仅 `^id` 返回 id，否则 null（围栏语义同上由
 *  调用方判定——围栏内部的独立 `^id` 是代码内容） */
export function standaloneBlockIdOf(line: string): string | null {
  const m = STANDALONE_BLOCK_ID_RE.exec(line)
  return m ? m[1]! : null
}

/** ATX 标题行（# 形态；setext 不匹配——一期规则，容器内标题因前缀字符
 *  天然不命中）。文本 = 标记后到行尾、剥可选关闭序列与尾随空白——与宿主
 *  findHeadingOffset 的比较口径及大纲 OutlineItem.text 的取文口径同源，
 *  三处不得各写一套 */
export const ATX_HEADING_RE = /^ {0,3}(#{1,6})[ \t]+([^\n]*?)(?:[ \t]+#+)?[ \t\r]*$/

/** ATX 标题行解析：{ level: 1–6, text: 剥标记与关闭序列的标题原文 }；
 *  非标题行返回 null */
export function atxHeadingOf(line: string): { level: number; text: string } | null {
  const m = ATX_HEADING_RE.exec(line)
  return m ? { level: m[1]!.length, text: m[2]! } : null
}

const FENCE_RUN_RE = /^ {0,3}(`{3,}|~{3,})/

/** 完整围栏串（不含缩进、info string）；配对时保留长度，避免示例里的短围栏误闭合。 */
export function fenceRunOf(line: string): string | null {
  const match = FENCE_RUN_RE.exec(line)
  if (!match) return null
  const run = match[1]!
  // 反引号开栏的 info 中不能再有反引号（行首的三反引号行内代码不是围栏）。
  return run[0] === '`' && line.includes('`', match[0].length) ? null : run
}

/** 仅取围栏字符；开闭配对用 fenceRunOf / isFenceClose。 */
export function fenceMarkerOf(line: string): string | null {
  return fenceRunOf(line)?.[0] ?? null
}

/** 同符且不短于开栏，尾部只容空白或兼容的行尾块 id；带语言等 info 的行不是闭栏。 */
export function isFenceClose(line: string, openRun: string): boolean {
  const m = FENCE_RUN_RE.exec(line)
  if (!m || !m[1]!.startsWith(openRun)) return false
  const tail = line.slice(m[0].length)
  return /^[ \t]*$/.test(tail) || (/^[ \t]/.test(tail) && standaloneBlockIdOf(tail) !== null)
}

/** 已切分块的首行：去掉嵌套引用/列表前缀后取开栏串。 */
export function fenceRunOfBlockStart(line: string): string | null {
  return hasRun(line) ? fenceRunOf(line.slice(lineContainerPrefixLength(line))) : null
}

/** 围栏代码块区间（行索引闭区间） */
export interface FenceBlock {
  /** 开围栏行 */
  start: number
  /** 闭围栏行（未闭合围栏 = 所属容器或文件末行） */
  end: number
  /** 围栏字符（` 或 ~） */
  char: string
  /** 末行是否为闭栏；退出容器或到达文件末尾不等于闭合。 */
  closed: boolean
}

function hasRun(line: string): boolean {
  return line.includes('```') || line.includes('~~~')
}

/** 容器可提前终止围栏；跨行代码的闭反引号也可能在标记后若干行。
 *  普通正文与顶层围栏一次行扫描；仅在存在歧义时借助项目语法树。
 *  查重、定位、渲染额外收集行尾仍在代码内的行（literal）。 */
function scanCodeLines(lines: readonly string[], from: number, literal?: Set<number>): FenceBlock[] {
  const out: FenceBlock[] = []
  let tick = false
  let candidate = false
  for (let i = from; i < lines.length; i++) {
    const line = lines[i]!
    if (hasRun(line)) {
      if (/^[ \t>+*\d-]/.test(line)) return parseCodeLines(lines, from, literal)
      const run = fenceRunOf(line)
      if (run !== null) {
        const start = i++
        while (i < lines.length && !isFenceClose(lines[i]!, run)) i++
        out.push({ start, end: Math.min(i, lines.length - 1), char: run[0]!, closed: i < lines.length })
        tick = candidate = false
        continue
      }
    }
    if (!literal) continue
    if (line === '') {
      tick = candidate = false
    } else {
      if (line.includes('`')) {
        if (candidate) return parseCodeLines(lines, from, literal)
        tick = true
      }
      if (tick && line.includes('^')) candidate = true
    }
  }
  return out
}

/** Lezer 不接受闭栏行的兼容 ` ^id` 后缀，仅在解析副本上去掉。 */
function withoutFenceId(line: string): string {
  if (!hasRun(line)) return line
  const marker = BLOCK_ID_LINE_RE.exec(line)
  if (!marker) return line
  const prefix = line.slice(0, marker.index).trimEnd()
  return prefix.endsWith('```') || prefix.endsWith('~~~') ? prefix : line
}

function parseCodeLines(lines: readonly string[], from: number, literal?: Set<number>): FenceBlock[] {
  const body = lines.slice(from).map(withoutFenceId)
  // 语法树按源码顺序遍历互不嵌套的代码节点，行号游标只前进。
  let row = 0
  let offset = 0
  const lineAt = (pos: number): number => {
    while (row < body.length - 1 && offset + body[row]!.length < pos) {
      offset += body[row++]!.length + 1
    }
    return from + row
  }
  const out: FenceBlock[] = []
  const text = body.join('\n')
  markdownTreeParser.parse(text).iterate({
    enter(ref) {
      if (ref.name !== 'FencedCode' && !(literal && ref.name === 'InlineCode')) return
      const start = lineAt(ref.from)
      const end = lineAt(ref.to)
      if (ref.name === 'InlineCode') {
        // 结束行上的行尾标记在闭反引号之后，其余行的行尾都在代码里。
        for (let i = start; i < end; i++) literal!.add(i)
      } else {
        const last = ref.node.lastChild
        const closed = last?.name === 'CodeMark' && last.from !== ref.from
        out.push({ start, end, char: text[ref.from]!, closed })
      }
      return false
    },
  })
  return out
}

/** 从正文起点扫描；未闭合围栏延伸到容器或文件末行。 */
export function scanFenceBlocks(lines: readonly string[], from = 0): FenceBlock[] {
  return scanCodeLines(lines, from)
}

/** 按文档顺序一次枚举块；围栏直接跳至块尾，不为每个段落重扫全文。 */
export function* scanBlockRanges(
  lines: readonly string[],
  from = 0,
): Generator<{ start: number; end: number; unclosed?: boolean }> {
  const fences = scanFenceBlocks(lines, from)
  let next = 0
  let paragraph = -1
  for (let i = from; i < lines.length; i++) {
    const fence = fences[next]
    if (fence?.start !== i && lines[i]!.trim() !== '') {
      if (paragraph < 0) paragraph = i
      continue
    }
    if (paragraph >= 0) {
      yield { start: paragraph, end: i - 1 }
      paragraph = -1
    }
    if (fence?.start === i) {
      yield { start: i, end: fence.end, unclosed: !fence.closed }
      i = fence.end
      next++
    }
  }
  if (paragraph >= 0) yield { start: paragraph, end: lines.length - 1 }
}

/** 行所属块（行索引闭区间）：围栏内部（含开闭围栏行与**围栏内的空行**，
 *  空行在围栏内不是块边界）= 整个围栏块；其余按空行与围栏行分界。围栏外
 *  的空行不属于任何块（返回 null）；越界返回 null */
export function blockRangeOfLine(
  lines: readonly string[],
  lineIndex: number,
  from = 0,
): { start: number; end: number } | null {
  const range = findBlock(lines, lineIndex, from)
  return range ? { start: range.start, end: range.end } : null
}

/** 补写/复用标记必须排除未闭合围栏，不能剥掉容器前缀后猜闭栏。 */
export function referableBlockOfLine(
  lines: readonly string[],
  lineIndex: number,
  from = 0,
): { start: number; end: number } | null {
  const range = findBlock(lines, lineIndex, from)
  return range && !range.unclosed ? { start: range.start, end: range.end } : null
}

function findBlock(
  lines: readonly string[],
  lineIndex: number,
  from: number,
): { start: number; end: number; unclosed?: boolean } | null {
  if (lineIndex < from || lineIndex >= lines.length) {
    return null
  }
  for (const range of scanBlockRanges(lines, from)) {
    if (range.start > lineIndex) return null
    if (range.end >= lineIndex) return range
  }
  return null
}

function insideCode(tree: Tree, pos: number): boolean {
  for (let node: SyntaxNode | null = tree.resolve(pos, 1); node; node = node.parent) {
    if (node.name === 'FencedCode' || node.name === 'InlineCode') return true
  }
  return false
}

/** 可见标记扫描：行号和行内起点均为 0-based，右端恒为行尾。
 *  Live 可传入同一 LF 全文的增量树（含头区），仅对真实候选查询代码祖先。
 *  未装配树、头区代码跨界或兼容闭栏改变代码边界时，按正文规则惰性扫描一次。 */
export function* scanBlockIdMarks(
  lines: readonly string[],
  from = 0,
  tree?: Tree,
): Generator<{ line: number; id: string; start: number; standalone: boolean }> {
  const literal = new Set<number>()
  let fences: FenceBlock[] | undefined
  let next = 0
  let offset = 0
  for (let i = 0; tree && i < from; i++) {
    const line = lines[i]!
    offset += line.length + 1
    // YAML 里的伪开栏可能吞掉正文，全文树与仅解析正文时不等价。
    if (hasRun(line) || line.includes('`')) tree = undefined
  }
  for (let i = from; i < lines.length; i++) {
    const line = lines[i]!
    const lineStart = offset
    offset += line.length + 1
    if (!line.includes('^')) continue
    // 缩进独立行也匹配行尾正则，须优先按整行处理。
    const standalone = STANDALONE_BLOCK_ID_RE.exec(line)
    const match = standalone ?? BLOCK_ID_LINE_RE.exec(line)
    if (!match) continue
    if (tree && withoutFenceId(line) !== line) tree = undefined
    if (tree) {
      if (insideCode(tree, lineStart + line.lastIndexOf('^'))) continue
    } else {
      fences ??= scanCodeLines(lines, from, literal)
      while (next < fences.length && fences[next]!.end < i) next++
      const fence = fences[next]
      if (fence && fence.start <= i && (!fence.closed || i < fence.end)) continue
      if (literal.has(i)) continue
    }
    yield { line: i, id: match[1]!, start: match.index, standalone: standalone !== null }
  }
}

/** 全文已有块 id 集合（id 自动生成的查重域，双形态）。 */
export function collectBlockIds(lines: readonly string[], from = 0): Set<string> {
  const ids = new Set<string>()
  for (const mark of scanBlockIdMarks(lines, from)) ids.add(mark.id)
  return ids
}

/** 6 位随机块 id（#163 验收反馈对齐 Obsidian 六位随机块 hash 观感；字符集
 *  [a-z0-9]）：不用内容 hash——相同内容的不同块会映射到同一 id；改用随机
 *  生成 + 已有 id 集合避让（碰撞即重生成直至唯一）。random 注入点供确定性
 *  单测（缺省 Math.random） */
export function generateBlockId(
  existing: ReadonlySet<string>,
  random: () => number = Math.random,
): string {
  for (;;) {
    let id = ''
    for (let i = 0; i < 6; i++) {
      const n = Math.floor(random() * 36)
      id += n < 26 ? String.fromCharCode(97 + n) : String.fromCharCode(48 + n - 26)
    }
    if (!existing.has(id)) {
      return id
    }
  }
}

/** 块尾之后的独立行已有 id 探查（复制块链接查已有 id 的第三落点）：从块尾
 *  行下一行起跳过空行，首个非空行是独立 `^id` 形态即返回——是正文行即止
 *  （那是下一块的领地，不得越过继续找）。紧贴块尾的独立行已被
 *  blockRangeOfLine 吞进块区间，由调用方对 lastLine 用 standaloneBlockIdOf
 *  覆盖，不经本函数 */
export function standaloneBlockIdAfterBlock(
  lines: readonly string[],
  block: { start: number; end: number },
): string | null {
  let i = block.end + 1
  while (i < lines.length && lines[i]!.trim() === '') {
    i += 1
  }
  return i < lines.length ? standaloneBlockIdOf(lines[i]!) : null
}

/** 块尾行行尾起插入的独立行块 id 文本（#163 验收反馈起的默认写入形态）：
 *  空一行 + `^id` 独立行（Obsidian 语义——块标记写在块后空一行处）。插
 *  入不消耗块尾原有的分隔空行，与后续内容天然保持一个空行间距 */
export function planBlockIdInsertion(id: string): string {
  return '\n\n^' + id
}
