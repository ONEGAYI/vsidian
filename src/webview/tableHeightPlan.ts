// #372/#373 表格整表高度优化：纯规划层（折行估算 / 评分 / 有界搜索 / 预算）。
//
// 职责边界（与 #371/#142 的纯规划层同族约束）：
// - 本模块零 DOM、零视图依赖：输入是普通数据（行格文本 + 轻量样本 +
//   readability 度量），输出 grid 轨道串；StateField/装饰构建内可直接消费。
// - 评分模型：整表高度 = 逐行「该行各格估算高度最大值」之和（含表头）；
//   统一行高时等价逐行最大折行数之和。**不是**各格折行数相加，也不追求
//   浏览器真实高度的全局最优（不宣称精确最优——图片/公式/嵌入卡内部
//   高度按 #248/#285 有界回退口径，不进精确模型）。
// - 折行估算区分可折行位置与显式换行：中文任意字符间可断、拉丁按词、
//   行内代码内容按词（超长无空格串按宽度硬断——overflow-wrap: anywhere
//   近似）、空格随前词（换行时丢弃）、裸 <br> 是显式行（连续 br 间的
//   空行也计行）。可见文字口径与 #371 采样同源（cellVisibleLines）。
// - 候选集必须含轻量基线候选，同模型评分不劣于基线；同分决胜序：
//   ① 总折行数少 → ② 表头折行 + 短标签超一行折行少 → ③ 距轻量基线
//   的列宽变化小 → ④ 列宽字典序（同输入同输出逐字节确定）。
// - 搜索通道（#373 起统一入口 optimizeTableHeight）：两列 = 粗搜 + 内容
//   锚点 + 细搜（#372）；三列及以上 = 有限候选（基线/等分/内容锚点种子）
//   + 阈值贪心列间转移（把列拓宽到「最高格少折一行」的跨阈值最小宽，
//   差额按各列下限以上余量比例分摊）——不穷举列宽组合。
// - 预算集中定义（候选数 / 单轮格评估量 / 行缓存容量 / 列数上限）；超
//   预算降级保留 T01 可读轻量计划，不反复触发无效搜索（由调度层按签名
//   去重）。
//
// 发布通道：applyTableHeightPlan 携带表格身份（Table 节点 from）、文档
// 引用、列数与度量签名，由 liveDecorations 的字段 update 验证后一次性
// 应用（模板变化 → 行装饰键变 → CM6 重绘；不写回源文本、不新增宿主消息
// 与撤销记录）。
import { StateEffect, type ChangeSet, type Text } from '@codemirror/state'
import {
  TABLE_WEIGHT_PADDING_UNITS,
  TABLE_WIDGET_FALLBACK_UNITS,
  cellVisibleLines,
  defaultCellWidthMeasurer,
  effectiveColumnFloorPx,
  formatNumber,
  isWideChar,
  tableGridTemplate,
  type CellWidthMeasurer,
  type TableReadabilityInput,
} from './tableColumnWidth'

// ---- 预算常量（集中定义；调度层与测试共同消费） ----

/** 粗搜点位数（含区间两端） */
export const TABLE_OPT_COARSE_POINTS = 9
/** 细搜点位数（最优点两侧各半） */
export const TABLE_OPT_FINE_POINTS = 8
/** 候选总数上限（粗搜 + 内容锚点 + 基线 + 细搜的去重结果） */
export const TABLE_OPT_MAX_CANDIDATES = 24
/**
 * #373 多列候选总数上限（种子 + 阈值贪心转移的去重结果）。取 32 的依据：
 * 每层阈值候选 ≤ 3n（n ≥ 6 时 2n），种子 n+2——n=3 可支撑约 3 层局部调整，
 * n=6 支撑约 2 层；单轮格评估上限下 6 列 × 100 行 × 32 = 19200 ≤ 20000
 * （百行六列表仍可搜索），千行表确定性降级（共同规格的大表有界路径）。
 */
export const TABLE_OPT_MAX_CANDIDATES_MULTI = 32
/**
 * #373 参与高度优化的列数上限：超出直接轻量计划（签名登记防重试）。
 * 列数越多单候选评估成本越高而内容异质性收益递减，12 列已覆盖常规
 * GFM 表；超限表仍走 T01 可读计划（有界路径，不是错误）。
 */
export const TABLE_OPT_MAX_COLUMNS = 12
/** 单轮单元格评估量上限（行 × 列 × 候选的折行估算次数） */
export const TABLE_OPT_MAX_CELL_EVALS = 20000
/** 逐格折行指标缓存容量（条目；随视图释放，无持久存储） */
export const TABLE_OPT_CACHE_ROWS = 4096
/** 调度层已优化签名登记容量（表格数） */
export const TABLE_OPT_TRACKED_TABLES = 256
/** 短标签判定（度量单位）：单行自然宽 ≤ 此值视为短标签（约 6 汉字） */
export const TABLE_SHORT_LABEL_UNITS = 12
/**
 * 折行评分安全系数（#372）：评分时内容宽按此比例收缩——字符启发式的
 * 单位宽（contentPx/6）与真实字体 advance 存在约 1–2% 偏差，恰在
 * 「N 字整」的刀口宽度上模型判 2 行而真实渲染折 3 行（README 24px 样例
 * 实证）。收缩使评分对刀口宽度悲观，优化器自然避开这些候选；发布的
 * 轨道宽仍为原始值。
 */
export const TABLE_OPT_WRAP_SAFETY = 0.98

// ---- 折行估算 ----

/** 折行原子：不可断单元（词 / CJK 单字 / widget）宽 + 其后随空格宽（换行时丢弃） */
interface WrapToken {
  units: number
  trailingUnits: number
}

/** 单元格折行指标：逐显式行的 token 序列 + 单行自然宽（短标签判定用） */
export interface CellWrapProfile {
  /** 逐显式行（含空行——空行为空数组） */
  lines: WrapToken[][]
  /** 单行自然宽：各显式行（units + trailing）的最大值 */
  naturalUnits: number
}

/** 文本片 → 折行原子：CJK 单字各为可断原子，拉丁串按词，空格随前词 */
function tokenizeText(text: string, measure: CellWidthMeasurer, out: WrapToken[]): void {
  let wordUnits = 0
  let pendingSpaces = 0
  let hasWord = false
  const flush = (): void => {
    if (hasWord) {
      out.push({ units: wordUnits, trailingUnits: pendingSpaces })
    }
    // 行首无前词的空格不计宽（pre-wrap 悬挂近似的保守侧：少算折行）
    wordUnits = 0
    pendingSpaces = 0
    hasWord = false
  }
  for (const ch of text) {
    if (ch === ' ') {
      if (hasWord) {
        pendingSpaces += 1
      }
      continue
    }
    const cp = ch.codePointAt(0) ?? 0
    if (isWideChar(cp)) {
      // CJK 单字是独立可断原子：先落前词
      flush()
      out.push({ units: measure(ch), trailingUnits: 0 })
      continue
    }
    // 词边界：空格后的新拉丁词另起原子（空格宽归属前词，换行时丢弃）
    if (pendingSpaces > 0 && hasWord) {
      flush()
    }
    hasWord = true
    wordUnits += measure(ch)
  }
  flush()
}

/** 单元格折行指标：可见分片（cellVisibleLines 同源）→ 逐行 token + 自然宽 */
export function cellWrapProfile(content: string, measure: CellWidthMeasurer = defaultCellWidthMeasurer): CellWrapProfile {
  const visibleLines = cellVisibleLines(content)
  const lines: WrapToken[][] = []
  let naturalUnits = 0
  for (const pieces of visibleLines) {
    const tokens: WrapToken[] = []
    for (const piece of pieces) {
      if (piece.kind === 'widget') {
        tokens.push({ units: TABLE_WIDGET_FALLBACK_UNITS, trailingUnits: 0 })
        continue
      }
      tokenizeText(piece.text, measure, tokens)
    }
    let lineUnits = 0
    for (const t of tokens) {
      lineUnits += t.units + t.trailingUnits
    }
    naturalUnits = Math.max(naturalUnits, lineUnits)
    lines.push(tokens)
  }
  return { lines, naturalUnits }
}

/**
 * 贪心折行行数（token 序列按宽度装行）：词边界优先；多字符 token 超宽时按
 * 宽度硬断（ceil(units/width) 行——格内 overflow-wrap: anywhere 近似）；
 * 单字符原子（≤2 单位）不可再分，超宽时独占一行（溢出而非断字）；行尾随
 * 空格在换行时丢弃；空 token 序列占一行。
 */
function countWrappedLines(tokens: readonly WrapToken[], widthUnits: number): number {
  if (tokens.length === 0) {
    return 1
  }
  if (!(widthUnits > 0)) {
    return tokens.length
  }
  const breakable = (t: WrapToken): boolean => t.units > widthUnits && t.units > 2
  const placeFresh = (t: WrapToken, lines: { n: number }): { cur: number; trail: number } => {
    if (breakable(t)) {
      const extra = Math.ceil(t.units / widthUnits) - 1
      lines.n += extra
      return { cur: t.units - extra * widthUnits + t.trailingUnits, trail: t.trailingUnits }
    }
    return { cur: t.units + t.trailingUnits, trail: t.trailingUnits }
  }
  const lines = { n: 1 }
  let placed = placeFresh(tokens[0]!, lines)
  for (let i = 1; i < tokens.length; i++) {
    const t = tokens[i]!
    if (placed.cur + t.units <= widthUnits) {
      placed.cur += t.units + t.trailingUnits
      placed.trail = t.trailingUnits
      continue
    }
    lines.n += 1
    placed = placeFresh(t, lines)
  }
  return lines.n
}

/** 折行指标在某内容宽下的估算行数（含空段与空格占行语义） */
function profileLines(profile: CellWrapProfile, widthUnits: number): number {
  let total = 0
  for (const line of profile.lines) {
    total += countWrappedLines(line, widthUnits)
  }
  return Math.max(1, total)
}

/**
 * 单元格估算折行数（便捷入口，测试与调度层观测口径）：内容按可见口径
 * 分片（br 分段 / 标记剥离 / widget 回退）后贪心折行。
 */
export function estimateCellLines(
  content: string,
  widthUnits: number,
  options: { measure?: CellWidthMeasurer } = {},
): number {
  return profileLines(cellWrapProfile(content, options.measure ?? defaultCellWidthMeasurer), widthUnits)
}

// ---- 评分模型 ----

/** 评分输入行：header 标记 + 逐列格文本（GFM 切格后的原始内容） */
export interface HeightRowInput {
  header: boolean
  cells: readonly string[]
}

/** 候选评分：total = 逐行最大折行数之和；headerLines / shortWrapLines 为同分决胜指标 */
export interface HeightCandidateScore {
  /** 整表估算高度（行数）：逐行各格最大值之和（含表头行） */
  total: number
  /** 表头各格行数之和（短表头优先单行） */
  headerLines: number
  /** 短标签（单行自然宽 ≤ TABLE_SHORT_LABEL_UNITS 的数据格）超一行部分之和 */
  shortWrapLines: number
  /** 第一列内容宽（度量单位）——决胜第三级（距基线变化）与第四级（字典序）用 */
  c1Units: number
  /**
   * #373 多列决胜载体：距基线的列宽距离（Σ|wi − baseline_i|，px）与逐列
   * 宽（px，字典序决胜）。两列路径不设（保持 #372 的 c1Units 语义）；
   * compareHeightScores 在双侧都携带时启用多列决胜分支。
   */
  multi?: { baselineDistPx: number; widthsPx: readonly number[] }
}

/** 已 tokenize 的评分输入（缓存逐格指标后零重 tokenize 评分） */
interface ProfiledRow {
  header: boolean
  profiles: CellWrapProfile[]
}

function profileRows(
  rows: readonly HeightRowInput[],
  measure: CellWidthMeasurer,
  cache?: Map<string, CellWrapProfile>,
): ProfiledRow[] {
  return rows.map((row) => ({
    header: row.header,
    profiles: row.cells.map((cell) => {
      const profile = cache?.get(cell) ?? cellWrapProfile(cell, measure)
      if (cache) {
        cache.delete(cell)
        cache.set(cell, profile)
        while (cache.size > TABLE_OPT_CACHE_ROWS) {
          cache.delete(cache.keys().next().value!)
        }
      }
      return profile
    }),
  }))
}

/** 评分核心：各列内容宽（度量单位）下的整表评分（profile 零重 tokenize）。
 *  #373 起按任意列数评分；colWrapExtras 为逐列最大超行数（阈值目标的
 *  列选择与观测口径），两列包装层（scoreTwoColumnSplit）不向外暴露 */
function scoreProfiledRows(
  rows: readonly ProfiledRow[],
  widthsUnits: readonly number[],
): { total: number; headerLines: number; shortWrapLines: number; colWrapExtras: number[] } {
  let total = 0
  let headerLines = 0
  let shortWrapLines = 0
  const colWrapExtras = new Array<number>(widthsUnits.length).fill(0)
  for (const row of rows) {
    let rowLines = 0
    for (let col = 0; col < row.profiles.length; col++) {
      const width = widthsUnits[col] ?? 0
      const lines = profileLines(row.profiles[col]!, width)
      if (row.header) {
        headerLines += lines
      } else if (row.profiles[col]!.naturalUnits <= TABLE_SHORT_LABEL_UNITS) {
        shortWrapLines += Math.max(0, lines - 1)
      }
      if (lines - 1 > colWrapExtras[col]!) {
        colWrapExtras[col] = lines - 1
      }
      if (lines > rowLines) {
        rowLines = lines
      }
    }
    total += Math.max(1, rowLines)
  }
  return { total, headerLines, shortWrapLines, colWrapExtras }
}

/**
 * 两列切分的整表评分（测试口径入口）：s1Units 为第一列内容宽（度量单位），
 * totalUnits 为两列内容宽之和。逐行取各格最大折行数、含表头。
 */
export function scoreTwoColumnSplit(
  rows: readonly HeightRowInput[],
  s1Units: number,
  totalUnits: number,
  options: { measure?: CellWidthMeasurer } = {},
): HeightCandidateScore {
  const measure = options.measure ?? defaultCellWidthMeasurer
  const scored = scoreProfiledRows(profileRows(rows, measure), [s1Units, totalUnits - s1Units])
  return { total: scored.total, headerLines: scored.headerLines, shortWrapLines: scored.shortWrapLines, c1Units: s1Units }
}

/**
 * 候选全序比较（同分决胜序）：① total 少者优 → ② headerLines+shortWrapLines
 * 少者优 → ③ 距轻量基线第一列宽（度量单位）的变化小者优 → ④ c1Units
 * 字典序小者优（保证全序确定：同输入同输出）。#373 多列分支：双侧携带
 * multi 载荷时 ③/④ 换为 Σ|wi − baseline_i|（px）与逐列宽字典序——决胜
 * 序层级与两列完全同源（先总分、再表头/短标签、再距基线变化、再确定序）。
 */
export function compareHeightScores(
  a: HeightCandidateScore,
  b: HeightCandidateScore,
  baselineC1Units: number,
): number {
  if (a.total !== b.total) {
    return a.total - b.total
  }
  const sa = a.headerLines + a.shortWrapLines
  const sb = b.headerLines + b.shortWrapLines
  if (sa !== sb) {
    return sa - sb
  }
  if (a.multi && b.multi) {
    if (a.multi.baselineDistPx !== b.multi.baselineDistPx) {
      return a.multi.baselineDistPx - b.multi.baselineDistPx
    }
    const wa = a.multi.widthsPx
    const wb = b.multi.widthsPx
    const n = Math.min(wa.length, wb.length)
    for (let i = 0; i < n; i++) {
      const d = wa[i]! - wb[i]!
      if (d !== 0) {
        return d
      }
    }
    return 0
  }
  const da = Math.abs(a.c1Units - baselineC1Units)
  const db = Math.abs(b.c1Units - baselineC1Units)
  if (da !== db) {
    return da - db
  }
  return a.c1Units - b.c1Units
}

// ---- 轨道像素解析（CSS grid minmax(min, fr) 的确定性近似） ----

/**
 * 解析 minmax(floor, w fr) 轨道在可用宽 A 下的实际像素宽：fr 份额低于
 * 下限的轨道钉在下限并作为非弹性参与剩余分配（CSS Grid §12.7 迭代近似，
 * 两列 ≤ 2 轮）。确定性：同输入同输出。
 */
export function resolveTracksPx(
  weights: readonly number[],
  floors: readonly number[],
  availablePx: number,
): number[] {
  const n = weights.length
  const out = new Array<number>(n).fill(0)
  const fixed = new Array<boolean>(n).fill(false)
  let fixedTotal = 0
  let flexWeight = 0
  for (let i = 0; i < n; i++) {
    flexWeight += weights[i]!
  }
  for (let round = 0; round <= n; round++) {
    let clamped = false
    if (flexWeight > 0) {
      const fr = (availablePx - fixedTotal) / flexWeight
      for (let i = 0; i < n; i++) {
        if (fixed[i]) {
          continue
        }
        const share = weights[i]! * fr
        if (share < floors[i]!) {
          fixed[i] = true
          out[i] = floors[i]!
          fixedTotal += floors[i]!
          flexWeight -= weights[i]!
          clamped = true
        }
      }
    }
    if (!clamped || flexWeight <= 0) {
      if (flexWeight > 0) {
        const fr = (availablePx - fixedTotal) / flexWeight
        for (let i = 0; i < n; i++) {
          if (!fixed[i]) {
            out[i] = weights[i]! * fr
          }
        }
      } else {
        // 全部钉下限：等分余量给未钉轨道（权重 0 的空列组不出现于两列场景）
        const free = availablePx - fixedTotal
        const rest = fixed.filter((f) => !f).length
        for (let i = 0; i < n; i++) {
          if (!fixed[i]) {
            out[i] = rest > 0 ? free / rest : floors[i]!
          }
        }
      }
      return out
    }
  }
  return out
}

// ---- 两列有界搜索 ----

export interface TableHeightOptimizeInput {
  /** 表头与数据行（含表头；调度层按解析树行身份构造） */
  rows: readonly HeightRowInput[]
  /** 轻量计划的逐列最大样本（基线候选与锚点用；与 #142/#371 同口径） */
  samples: readonly number[]
  /** 度量输入：availablePx 必须有效（>0）才进入搜索 */
  readability: TableReadabilityInput
}

export interface TableHeightOptimizeResult {
  /** 最终轨道串（optimized=按高度优化的权重；baseline/degraded=轻量计划原样） */
  template: string
  /** optimized：搜索找到严格不劣且不同于基线的布局；baseline：无改进或输入受限；degraded：超预算降级 */
  origin: 'optimized' | 'baseline' | 'degraded'
  /** 赢家布局的整表估算行数（无搜索时为 0） */
  totalLines: number
  /** 轻量基线候选的整表估算行数（无搜索时为 0） */
  baselineLines: number
  /** 实际评估的候选数（去重后） */
  candidates: number
  /** 格折行估算次数（预算记账） */
  cellEvals: number
  /** 解析出的逐列像素宽（无效输入为 null） */
  widthsPx: number[] | null
}

export interface TableHeightOptimizeOptions {
  measure?: CellWidthMeasurer
  /** 逐格折行指标缓存（调度层持有；容量 TABLE_OPT_CACHE_ROWS 由写入侧约束） */
  tokenCache?: Map<string, CellWrapProfile>
}

/**
 * 两列表格整表高度优化（粗搜 + 内容锚点 + 基线 + 细搜的有界候选集）。
 * 缺有效度量或超预算时返回轻量计划；三列及以上经统一入口
 * optimizeTableHeight 走多列通道（本函数保持两列专属语义）。
 */
export function optimizeTwoColumnTable(
  input: TableHeightOptimizeInput,
  options: TableHeightOptimizeOptions = {},
): TableHeightOptimizeResult {
  const { rows, samples, readability } = input
  const measure = options.measure ?? defaultCellWidthMeasurer
  const baselineTemplate = tableGridTemplate(samples, { readability })
  const baselineOnly = (widthsPx: number[] | null): TableHeightOptimizeResult => ({
    template: baselineTemplate,
    origin: 'baseline',
    totalLines: 0,
    baselineLines: 0,
    candidates: 0,
    cellEvals: 0,
    widthsPx,
  })
  if (samples.length !== 2 || rows.length === 0) {
    return baselineOnly(null)
  }
  const validMetrics = Number.isFinite(readability.contentPx) && readability.contentPx > 0 &&
    Number.isFinite(readability.cellBoxPx) && readability.cellBoxPx >= 0 &&
    Number.isFinite(readability.availablePx) && readability.availablePx! > 0
  if (!validMetrics) {
    return baselineOnly(null)
  }
  // 预算预检：行 × 列 × 候选上限超预算 → 降级（不跑搜索、不反复重试）
  const estimatedEvals = rows.length * samples.length * TABLE_OPT_MAX_CANDIDATES
  if (estimatedEvals > TABLE_OPT_MAX_CELL_EVALS) {
    return {
      template: baselineTemplate,
      origin: 'degraded',
      totalLines: 0,
      baselineLines: 0,
      candidates: 0,
      cellEvals: 0,
      widthsPx: null,
    }
  }

  const availablePx = readability.availablePx!
  const cellBoxPx = readability.cellBoxPx
  const unitPx = readability.contentPx / 6
  const floorPx = effectiveColumnFloorPx(2, readability)
  const lo = floorPx
  const hi = availablePx - floorPx
  if (!(hi >= lo - 1e-6)) {
    return baselineOnly(resolveTracksPx(
      samples.map((s) => s + TABLE_WEIGHT_PADDING_UNITS),
      [floorPx, floorPx],
      availablePx,
    ))
  }

  const profiled = profileRows(rows, measure, options.tokenCache)
  const cellEvals = { count: 0 }
  const evalAt = (c1Px: number): { score: HeightCandidateScore; c1Px: number } => {
    // 评分宽带安全系数收缩（刀口宽度悲观化）；决胜第三级的基线距离仍用原始宽
    const s1Units = ((c1Px - cellBoxPx) / unitPx) * TABLE_OPT_WRAP_SAFETY
    const s2Units = ((availablePx - c1Px - cellBoxPx) / unitPx) * TABLE_OPT_WRAP_SAFETY
    const scored = scoreProfiledRows(profiled, [s1Units, s2Units])
    cellEvals.count += rows.length * samples.length
    return { score: { ...scored, c1Units: s1Units }, c1Px }
  }

  // 基线候选（当前轻量分配的像素解析——CSS minmax 迭代近似）
  const baselineWeights = samples.map((s) => Math.max(0, s) + TABLE_WEIGHT_PADDING_UNITS)
  const baselineWidths = resolveTracksPx(baselineWeights, [floorPx, floorPx], availablePx)
  const baselineC1Px = baselineWidths[0]!
  const baselineC1Units = (baselineC1Px - cellBoxPx) / unitPx

  // 候选集：粗搜 + 内容锚点（各列单行宽）+ 基线；细搜围绕当前最优
  const seen = new Set<number>()
  const tryCandidate = (px: number, list: Array<{ score: HeightCandidateScore; c1Px: number }>): void => {
    const clamped = Math.min(hi, Math.max(lo, px))
    const key = Math.round(clamped * 1e6)
    if (seen.has(key)) {
      return
    }
    seen.add(key)
    list.push(evalAt(clamped))
  }
  const coarseStep = (hi - lo) / (TABLE_OPT_COARSE_POINTS - 1)
  const evaluated: Array<{ score: HeightCandidateScore; c1Px: number }> = []
  for (let i = 0; i < TABLE_OPT_COARSE_POINTS; i++) {
    tryCandidate(lo + coarseStep * i, evaluated)
  }
  const anchor1 = samples[0]! * unitPx + cellBoxPx
  const anchor2 = availablePx - (samples[1]! * unitPx + cellBoxPx)
  tryCandidate(anchor1, evaluated)
  tryCandidate(anchor2, evaluated)
  tryCandidate(baselineC1Px, evaluated)

  let best = evaluated[0]!
  for (const cand of evaluated) {
    if (compareHeightScores(cand.score, best.score, baselineC1Units) < 0) {
      best = cand
    }
  }
  // 细搜：最优点两侧各 TABLE_OPT_FINE_POINTS/2 个半步点（局部模式搜索，
  // best 随发现前移——确定性：同输入同候选序）
  const fineStep = coarseStep / 2
  for (let k = 1; k <= TABLE_OPT_FINE_POINTS / 2; k++) {
    for (const offset of [-k, k]) {
      if (evaluated.length >= TABLE_OPT_MAX_CANDIDATES) {
        break
      }
      const lengthBefore = evaluated.length
      tryCandidate(best.c1Px + fineStep * offset, evaluated)
      if (evaluated.length > lengthBefore) {
        const added = evaluated[evaluated.length - 1]!
        if (compareHeightScores(added.score, best.score, baselineC1Units) < 0) {
          best = added
        }
      }
    }
  }

  // 不劣于基线（基线在候选集内）且与基线重合（±0.5px）时不发布：返回轻量
  // 模板原样（字节相同 → 行装饰键不变 → 零重绘）
  const baselineCand = evaluated.find((c) => Math.abs(c.c1Px - baselineC1Px) < 1e-6)
  const baselineLines = baselineCand?.score.total ?? 0
  if (Math.abs(best.c1Px - baselineC1Px) <= 0.5) {
    return {
      template: baselineTemplate,
      origin: 'baseline',
      totalLines: best.score.total,
      baselineLines,
      candidates: evaluated.length,
      cellEvals: cellEvals.count,
      widthsPx: baselineWidths,
    }
  }
  const c1 = Math.min(hi, Math.max(lo, best.c1Px))
  const c2 = availablePx - c1
  const template = `minmax(min(${formatNumber(floorPx)}px, ${formatNumber(50)}%), ${formatNumber(c1)}fr) ` +
    `minmax(min(${formatNumber(floorPx)}px, ${formatNumber(50)}%), ${formatNumber(c2)}fr)`
  return {
    template,
    origin: 'optimized',
    totalLines: best.score.total,
    baselineLines,
    candidates: evaluated.length,
    cellEvals: cellEvals.count,
    widthsPx: [c1, c2],
  }
}

// ---- #373 多列高度优化（有限候选 + 阈值贪心列间转移） ----

/** 多列候选：逐列像素宽 + 评分（multi 载承载决胜序） */
interface MultiCandidate {
  widths: number[]
  score: HeightCandidateScore
}

/**
 * 贪心折行在宽度上的单调性利用：二分找「目标行数 ≤ k」的最小内容宽
 * （度量单位）。profileLines 随宽单调不增 → 40 次对折收敛到亚像素；
 * 不可达（自然宽下仍超 k 行）返回 null。
 */
function minWidthUnitsForLines(profile: CellWrapProfile, targetLines: number): number | null {
  const hi = profile.naturalUnits
  if (profileLines(profile, hi) > targetLines) {
    return null
  }
  let lo = 0
  let best = hi
  for (let iter = 0; iter < 40; iter++) {
    const mid = (lo + best) / 2
    if (profileLines(profile, mid) <= targetLines) {
      best = mid
    } else {
      lo = mid
    }
  }
  return best
}

/** 列 j 的阈值目标（px，升序去重，≤ 每列上限）：从当前最优出发，把该列
 *  拓宽到「最高格少折一行/两行/三行」的最小宽度（跨折行阈值步长）；表头
 *  格非最高格且折行时补一个表头阈值（决胜第二级）。目标须经可行性过滤
 *  （高于当前宽才可能减行；不超 maxFeasible 保其余列可达下限）。 */
function columnThresholdTargets(
  profiled: readonly ProfiledRow[],
  col: number,
  currentPx: number,
  cellBoxPx: number,
  unitPx: number,
  maxFeasiblePx: number,
  perColumnLimit: number,
): number[] {
  const currentUnits = ((currentPx - cellBoxPx) / unitPx) * TABLE_OPT_WRAP_SAFETY
  let tallest: CellWrapProfile | null = null
  let tallestLines = 0
  let tallestIsHeader = false
  let headerProfile: CellWrapProfile | null = null
  let headerLines = 0
  for (const row of profiled) {
    const profile = row.profiles[col]
    if (!profile) {
      continue
    }
    const lines = profileLines(profile, currentUnits)
    if (row.header) {
      headerProfile = profile
      headerLines = lines
    }
    if (lines > tallestLines) {
      tallestLines = lines
      tallest = profile
      tallestIsHeader = row.header
    }
  }
  const raw: number[] = []
  const pushTargets = (profile: CellWrapProfile, fromLines: number): void => {
    for (let k = fromLines - 1; k >= 1 && raw.length < perColumnLimit + 1; k--) {
      const units = minWidthUnitsForLines(profile, k)
      if (units === null) {
        break // 更小 k 更不可达
      }
      // 目标 px 换算回评分域须 ≥ 阈值单位：补 1e-3px 抵消浮点回转误差
      raw.push((units / TABLE_OPT_WRAP_SAFETY) * unitPx + cellBoxPx + 1e-3)
    }
  }
  if (tallest && tallestLines > 1) {
    pushTargets(tallest, tallestLines)
  }
  if (headerProfile && !tallestIsHeader && headerLines > 1) {
    pushTargets(headerProfile, headerLines)
  }
  const seen = new Set<number>()
  const out: number[] = []
  for (const px of raw.sort((a, b) => a - b)) {
    const key = Math.round(px * 1e4)
    if (seen.has(key)) {
      continue
    }
    seen.add(key)
    if (px > currentPx + 0.5 && px <= maxFeasiblePx + 1e-6) {
      out.push(px)
    }
  }
  return out.slice(0, perColumnLimit)
}

/** 贪心列间转移：把列 j 拓宽到 targetPx，差额从其余列按「下限以上余量」
 *  比例扣除（余量不足时扣除全部余量并下调目标）——列宽和恒等于可用宽、
 *  各列不破下限。返回 null 表示无可行转移（目标即当前/余量为零）。 */
function transferTo(
  col: number,
  targetPx: number,
  src: readonly number[],
  floorPx: number,
): number[] | null {
  const need = targetPx - src[col]!
  if (!(need > 0.5)) {
    return null
  }
  let totalSlack = 0
  for (let i = 0; i < src.length; i++) {
    if (i !== col) {
      totalSlack += Math.max(0, src[i]! - floorPx)
    }
  }
  let granted = need
  if (totalSlack < need - 1e-6) {
    granted = totalSlack
    if (!(granted > 0.5)) {
      return null
    }
  }
  // 各 donor 按其下限以上余量的同比例分摊（scale = 授予量 / 总余量）：
  // 列宽和守恒（Σ 扣除 = granted）、各列不破下限
  const scale = totalSlack > 0 ? granted / totalSlack : 0
  const out = [...src]
  out[col] = src[col]! + granted
  for (let i = 0; i < out.length; i++) {
    if (i !== col) {
      out[i] = out[i]! - Math.max(0, src[i]! - floorPx) * scale
    }
  }
  return out
}

/**
 * 多列表格整表高度优化（#373）：固定总宽内的有限候选 + 局部调整，不穷举
 * 列宽组合。候选族：① 轻量基线（必含，同模型评分不劣于基线的保证）；
 * ② 等分；③ 逐列内容锚点（该列单行自然宽，其余按样本比例）；④ 阈值贪
 * 心转移层——逐列把宽拓到「最高格少折一行」的跨阈值最小宽，差额按各列
 * 下限以上余量比例分摊，逐层围绕当前最优迭代直到无改进或候选预算耗尽
 * （耗尽保留迄今最佳，基线在集内故不劣于基线）。评分/下限/安全系数/
 * 同分决胜与两列完全同源（compareHeightScores 多列分支）。
 */
export function optimizeMultiColumnTable(
  input: TableHeightOptimizeInput,
  options: TableHeightOptimizeOptions = {},
): TableHeightOptimizeResult {
  const { rows, samples, readability } = input
  const n = samples.length
  const measure = options.measure ?? defaultCellWidthMeasurer
  const baselineTemplate = tableGridTemplate(samples, { readability })
  const baselineOnly = (widthsPx: number[] | null): TableHeightOptimizeResult => ({
    template: baselineTemplate,
    origin: 'baseline',
    totalLines: 0,
    baselineLines: 0,
    candidates: 0,
    cellEvals: 0,
    widthsPx,
  })
  if (rows.length === 0 || n < 3) {
    return baselineOnly(null)
  }
  if (n > TABLE_OPT_MAX_COLUMNS) {
    return { ...baselineOnly(null), origin: 'degraded' }
  }
  const validMetrics = Number.isFinite(readability.contentPx) && readability.contentPx > 0 &&
    Number.isFinite(readability.cellBoxPx) && readability.cellBoxPx >= 0 &&
    Number.isFinite(readability.availablePx) && readability.availablePx! > 0
  if (!validMetrics) {
    return baselineOnly(null)
  }
  // 预算预检（T02 同式）：行 × 列 × 多列候选上限超评估预算 → 稳定降级
  if (rows.length * n * TABLE_OPT_MAX_CANDIDATES_MULTI > TABLE_OPT_MAX_CELL_EVALS) {
    return { ...baselineOnly(null), origin: 'degraded' }
  }

  const availablePx = readability.availablePx!
  const cellBoxPx = readability.cellBoxPx
  const unitPx = readability.contentPx / 6
  const floorPx = effectiveColumnFloorPx(n, readability)
  const maxFeasiblePx = availablePx - floorPx * (n - 1)
  const baselineWeights = samples.map((s) => Math.max(0, s) + TABLE_WEIGHT_PADDING_UNITS)
  if (!(maxFeasiblePx >= floorPx - 1e-6)) {
    return baselineOnly(resolveTracksPx(baselineWeights, new Array<number>(n).fill(floorPx), availablePx))
  }

  const profiled = profileRows(rows, measure, options.tokenCache)
  // 逐列单行自然宽（px）：最高格的自然内容宽（锚点候选）
  const naturalPx = new Array<number>(n).fill(0)
  for (const row of profiled) {
    for (let c = 0; c < n; c++) {
      const profile = row.profiles[c]
      if (profile) {
        const px = profile.naturalUnits * unitPx + cellBoxPx
        if (px > naturalPx[c]!) {
          naturalPx[c] = px
        }
      }
    }
  }

  const baselineWidths = resolveTracksPx(baselineWeights, new Array<number>(n).fill(floorPx), availablePx)
  const cellEvals = { count: 0 }
  const evalAt = (widths: number[]): MultiCandidate => {
    const widthsUnits = widths.map((w) => ((w - cellBoxPx) / unitPx) * TABLE_OPT_WRAP_SAFETY)
    const scored = scoreProfiledRows(profiled, widthsUnits)
    cellEvals.count += rows.length * n
    let dist = 0
    for (let i = 0; i < n; i++) {
      dist += Math.abs(widths[i]! - baselineWidths[i]!)
    }
    return {
      widths,
      score: {
        total: scored.total,
        headerLines: scored.headerLines,
        shortWrapLines: scored.shortWrapLines,
        c1Units: 0,
        multi: { baselineDistPx: dist, widthsPx: widths },
      },
    }
  }

  // ---- 候选集（种子 + 阈值转移层，去重键 = 逐列宽 1e-6 px 量化） ----
  const seen = new Set<string>()
  const evaluated: MultiCandidate[] = []
  const tryCandidate = (widths: number[] | null): void => {
    if (!widths || evaluated.length >= TABLE_OPT_MAX_CANDIDATES_MULTI) {
      return
    }
    const key = widths.map((w) => Math.round(w * 1e6)).join(',')
    if (seen.has(key)) {
      return
    }
    seen.add(key)
    evaluated.push(evalAt(widths))
  }
  tryCandidate(baselineWidths)
  tryCandidate(new Array<number>(n).fill(availablePx / n))
  for (let c = 0; c < n; c++) {
    const anchor = Math.min(maxFeasiblePx, Math.max(floorPx, naturalPx[c]!))
    const restWeights = baselineWeights.filter((_w, i) => i !== c)
    const rest = resolveTracksPx(restWeights, new Array<number>(n - 1).fill(floorPx), availablePx - anchor)
    const widths: number[] = []
    for (let i = 0; i < n; i++) {
      widths.push(i === c ? anchor : rest[i < c ? i : i - 1]!)
    }
    tryCandidate(widths)
  }
  const better = (a: MultiCandidate, b: MultiCandidate): boolean =>
    compareHeightScores(a.score, b.score, 0) < 0
  let best = evaluated[0]!
  for (const cand of evaluated) {
    if (better(cand, best)) {
      best = cand
    }
  }

  // 阈值贪心转移层：围绕当前最优迭代；一层无严格改进即终止（内容驱动
  // 步长无需 δ 阶梯；全序严格下降 + 候选上限双保险终止）
  const perColumnLimit = n >= 6 ? 2 : 3
  let improved = true
  while (improved && evaluated.length < TABLE_OPT_MAX_CANDIDATES_MULTI) {
    improved = false
    for (let j = 0; j < n && evaluated.length < TABLE_OPT_MAX_CANDIDATES_MULTI; j++) {
      const targets = columnThresholdTargets(
        profiled, j, best.widths[j]!, cellBoxPx, unitPx, maxFeasiblePx, perColumnLimit,
      )
      for (const target of targets) {
        tryCandidate(transferTo(j, target, best.widths, floorPx))
      }
    }
    for (const cand of evaluated) {
      if (better(cand, best)) {
        best = cand
        improved = true
      }
    }
  }

  // 与基线重合（逐列 ±0.5px）时不发布：返回轻量模板原样（字节相同 →
  // 行装饰键不变 → 零重绘）
  const baselineCand = evaluated[0]!
  if (best.widths.every((w, i) => Math.abs(w - baselineWidths[i]!) <= 0.5)) {
    return {
      template: baselineTemplate,
      origin: 'baseline',
      totalLines: best.score.total,
      baselineLines: baselineCand.score.total,
      candidates: evaluated.length,
      cellEvals: cellEvals.count,
      widthsPx: baselineWidths,
    }
  }
  const share = Math.floor((100 / n) * 1000) / 1000
  const template = best.widths
    .map((w) => `minmax(min(${formatNumber(floorPx)}px, ${formatNumber(share)}%), ${formatNumber(w)}fr)`)
    .join(' ')
  return {
    template,
    origin: 'optimized',
    totalLines: best.score.total,
    baselineLines: baselineCand.score.total,
    candidates: evaluated.length,
    cellEvals: cellEvals.count,
    widthsPx: best.widths,
  }
}

/**
 * 整表高度优化统一入口（调度层消费，#373 起）：两列走 #372 的粗搜+细搜
 * 通道；三列至 TABLE_OPT_MAX_COLUMNS 走多列有限候选+阈值转移；超列数上
 * 限或单列/空表回落轻量计划。输入/预算/结果口径与两列完全同源。
 */
export function optimizeTableHeight(
  input: TableHeightOptimizeInput,
  options: TableHeightOptimizeOptions = {},
): TableHeightOptimizeResult {
  const n = input.samples.length
  if (n === 2) {
    return optimizeTwoColumnTable(input, options)
  }
  return optimizeMultiColumnTable(input, options)
}

// ---- 观测口（千行表预算契约同族：差分断言，不提供重置） ----

/** #372 调度层统计：searches=完整搜索次数；publishes=实际应用次数（效果
 *  验证通过）；discards=迟到/无效载荷丢弃；cellEvals/candidates=预算记账；
 *  signatureScans=#373 调度层逐行构造内容指纹的全表扫描次数（doc 未变的
 *  纯滚动 flush 复用缓存指纹，不计入——观测滚动路径零重扫）；
 *  structureScans=调度层 tableGridRowsInfo 结构扫描次数（有效指纹命中可
 *  早退，不计入——纯滚动路径零结构扫描） */
const optimizeStats = { searches: 0, publishes: 0, discards: 0, cellEvals: 0, candidates: 0, signatureScans: 0, structureScans: 0 }

export function getTableOptimizeStats(): Readonly<typeof optimizeStats> {
  return { ...optimizeStats }
}

/** 完整搜索记账（调度层每次调用 optimizeTwoColumnTable 后上报） */
export function noteTableOptimizeSearch(cellEvals: number, candidates: number): void {
  optimizeStats.searches += 1
  optimizeStats.cellEvals += cellEvals
  optimizeStats.candidates = Math.max(optimizeStats.candidates, candidates)
}

/** 发布成功记账（liveDecorations 应用效果时上报） */
export function noteTableOptimizePublish(): void {
  optimizeStats.publishes += 1
}

/** 载荷丢弃记账（验证失败路径上报） */
export function noteTableOptimizeDiscard(): void {
  optimizeStats.discards += 1
}

/** 内容指纹全行扫描记账（调度层每次逐行构造指纹时上报；缓存复用不计） */
export function noteTableSignatureScan(): void {
  optimizeStats.signatureScans += 1
}

/** 结构扫描记账（调度层每次调 tableGridRowsInfo 提取行身份时上报；
 *  指纹缓存命中的零扫描早退不计） */
export function noteTableStructureScan(): void {
  optimizeStats.structureScans += 1
}

/**
 * 度量签名（发布载荷的验证字段）：contentPx/cellBoxPx 捕捉字体族与字号
 * （探针实测「三汉字」宽随两者变化），availablePx 捕捉容器净宽。
 */
export function tableMetricsSig(metrics: TableReadabilityInput): string {
  return `${metrics.contentPx}|${metrics.cellBoxPx}|${metrics.availablePx ?? ''}`
}

// ---- 发布通道（效果定义；liveDecorations 字段验证后应用） ----

/** 跟随存活的旧表头；有旧文档时，保留表头和分隔行的单表原地重写也延续身份。 */
export function resolveMappedTableIdentity(
  changes: ChangeSet,
  changedRanges: ReadonlyArray<{ fromA: number; toA: number; fromB: number; toB: number }>,
  resolveTable: (pos: number) => { from: number; to: number } | null,
  from: number,
  to: number,
  doc: Text,
  oldDoc?: Text,
): { from: number; to: number; rangeChanged: boolean } | null {
  const fullChange = changedRanges.find(r => r.fromA <= from && r.toA >= to)
  if (fullChange) {
    if (!oldDoc || fullChange.fromB >= fullChange.toB) return null
    const oldHeaderLine = oldDoc.lineAt(from)
    if (oldDoc.lineAt(fullChange.fromA).number !== oldHeaderLine.number ||
        oldDoc.lineAt(fullChange.toA).number !== oldDoc.lineAt(to).number) return null

    const newStartLine = doc.lineAt(fullChange.fromB)
    // 粘贴重写从物理行首起，引用或列表的前缀可能不在 Table 节点内。
    const node = resolveTable(fullChange.fromB) ?? resolveTable(newStartLine.to)
    if (!node || node.from < fullChange.fromB || node.to > fullChange.toB) return null
    const newHeaderLine = doc.lineAt(node.from)
    if (newHeaderLine.number !== newStartLine.number) return null

    const oldDelimLine = oldHeaderLine.number < oldDoc.lines ? oldDoc.line(oldHeaderLine.number + 1) : null
    const newDelimLine = newHeaderLine.number < doc.lines ? doc.line(newHeaderLine.number + 1) : null
    if (!oldDelimLine || !newDelimLine || oldHeaderLine.text !== newHeaderLine.text ||
        oldDelimLine.text !== newDelimLine.text) return null
    return { from: node.from, to: node.to, rangeChanged: true }
  }
  const headChange = changedRanges.find(r => r.fromA <= from && r.toA >= from)
  // 从前一行吞入旧表头时，替换末端落在新表头行也不能认领旧身份。
  if (oldDoc && headChange && headChange.fromA < oldDoc.lineAt(from).from && headChange.toA > from) return null
  const startMin = changes.mapPos(from, -1)
  const startMax = changes.mapPos(from, 1)
  // 替换表首时 mapPos 可能停在左端；用替换后的右端追踪旧表头仍存活的部分。
  const anchor = headChange ? headChange.toB : startMax
  const mappedTo = changes.mapPos(to, -1)
  if (anchor >= mappedTo) return null
  const node = resolveTable(anchor)
  // 同行的后半截（如剪接来的 B 表头）不能跨过自己的映射起点认领新表。
  if (!node || node.from < startMin || node.from > anchor || node.to <= anchor) return null
  // 在表首先插入新表头时，旧表头已被推到数据行，也不能继承。
  if (anchor !== node.from && doc.lineAt(anchor).number !== doc.lineAt(node.from).number) return null
  return {
    from: node.from,
    to: node.to,
    rangeChanged: node.from !== anchor || node.to !== mappedTo,
  }
}

/** 高度计划发布载荷：调度层验证后携带，字段 update 逐一复核（过期即丢弃） */
export interface TableHeightPlanPayload {
  /** Table 树节点 from（文档位置——表格身份） */
  tableFrom: number
  /** 调度时的文档引用（应用前必须仍等于当前 doc——区间迁移即过期） */
  doc: Text
  /** 列数（列数变化即过期；降级为源码时清理覆盖用 0） */
  columns: number
  /** 调度时的度量签名（contentPx/cellBoxPx/availablePx——度量变化即过期） */
  metricsSig: string
  /** 规划得到的 grid-template-columns 值 */
  template: string
  /** 撤销优化覆盖；网格表恢复轻量基线，源码表只清登记。 */
  clearOverride?: boolean
}

/** 应用表格高度计划：liveDecorationsField 消费（验证身份/版本/列数/度量） */
export const applyTableHeightPlan = StateEffect.define<TableHeightPlanPayload>()
