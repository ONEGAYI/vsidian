// 预览地图的行与滚动几何。这里不读 DOM/CM6；源码行与地图行均为 1 基。
import type { GitGutterBar, GitGutterLayer, GitGutterLine, GitGutterResult } from './gitGutterDiff'

export const MINIMAP_WIDTH_MIN = 60
export const MINIMAP_WIDTH_MAX = 200
export const MINIMAP_WIDTH_STEP = 10
export const MINIMAP_WIDTH_DEFAULT = 100
export const MINIMAP_BASE_CANVAS_WIDTH = MINIMAP_WIDTH_DEFAULT - 9 // 留出右端竖轨，左边线不占宽
export const MINIMAP_BODY_MIN_WIDTH = 260
export const MINIMAP_MAX_COLUMNS = 100
export const MINIMAP_SNAPSHOT_LIMIT = 192

const clamp = (n: number, low: number, high: number): number => Math.min(high, Math.max(low, n))

export function normalizeMinimapWidth(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) return MINIMAP_WIDTH_DEFAULT
  return clamp(Math.round(value / MINIMAP_WIDTH_STEP) * MINIMAP_WIDTH_STEP, MINIMAP_WIDTH_MIN, MINIMAP_WIDTH_MAX)
}

export function isMinimapWidth(value: unknown): value is number {
  return typeof value === 'number' && normalizeMinimapWidth(value) === value
}

export function shouldShowMinimap(enabled: boolean, availableWidth: number, mapWidth: number): boolean {
  return enabled && availableWidth - mapWidth >= MINIMAP_BODY_MIN_WIDTH
}

export function minimapScaleForWidth(canvasWidth: number): number {
  return canvasWidth / MINIMAP_BASE_CANVAS_WIDTH
}

/** 源码或地图中连续的行边界：[from, to)，均为 1 基。 */
export interface MinimapLineRange { from: number; to: number }

interface VisibleRun extends MinimapLineRange {
  /** 此连续片段之前的可见行数。 */
  before: number
}

export interface MinimapLineProjection {
  sourceLines: number
  lines: number
  rowToSource(row: number): number
  sourceToRow(line: number): number | null
  /** 0 基连续源码位置 → 0 基连续地图位置；落入折叠区间时贴到接缝。 */
  projectBoundary(source: number): number
  /** 相对于块首行的可见分段身份，不受块整体平移或区间外的折叠影响。 */
  visibilityKey(fromLine: number, toLine: number): string
}

/** 只按折叠段建立索引，而非扫描/分配每个源码行。嵌套段自然而然被并入。 */
export function projectMinimapLines(lines: number, hidden: readonly MinimapLineRange[]): MinimapLineProjection {
  const sorted = hidden.slice().sort((a, b) => a.from - b.from)
  const visible: VisibleRun[] = []
  let next = 1
  let count = 0
  const add = (to: number): void => {
    if (to <= next) return
    visible.push({ from: next, to, before: count })
    count += to - next
  }
  for (const range of sorted) {
    const from = clamp(range.from, 1, lines + 1)
    const to = clamp(range.to, 1, lines + 1)
    if (to <= from || to <= next) continue
    add(from)
    next = to
  }
  add(lines + 1)

  const indexAt = (key: number, by: 'before' | 'from'): number => {
    let lo = 0
    let hi = visible.length
    while (lo < hi) {
      const mid = (lo + hi) >>> 1
      if (visible[mid]![by] <= key) lo = mid + 1
      else hi = mid
    }
    return lo - 1
  }
  return {
    sourceLines: lines, lines: count,
    rowToSource(row) {
      const index = clamp(row, 1, count) - 1
      const run = visible[indexAt(index, 'before')]
      return run ? run.from + index - run.before : 1
    },
    sourceToRow(line) {
      const run = visible[indexAt(line, 'from')]
      return run && line < run.to ? run.before + line - run.from + 1 : null
    },
    projectBoundary(source) {
      const run = visible[indexAt(source + 1, 'from')]
      return run ? run.before + clamp(source - (run.from - 1), 0, run.to - run.from) : 0
    },
    visibilityKey(fromLine, toLine) {
      if (count === lines) return 'all'
      const start = Math.max(0, indexAt(fromLine, 'from'))
      const first = visible[start]
      if (first && first.from <= fromLine && first.to > toLine) return 'all'
      const parts: string[] = []
      for (let i = start; i < visible.length; i++) {
        const run = visible[i]!
        if (run.from > toLine) break
        const from = Math.max(fromLine, run.from)
        const to = Math.min(toLine + 1, run.to)
        if (from < to) parts.push(`${from - fromLine}-${to - fromLine}`)
      }
      return parts.join(',')
    },
  }
}

/** 闭区间：[fromLine, toLine] 内的可见源码行共享真实渲染高度。 */
export interface MinimapRenderedSpan { fromLine: number; toLine: number; mapHeight: number }

export interface MinimapMappedSpan extends MinimapRenderedSpan {
  fromRow: number
  /** 1 基右开边界。 */
  toRow: number
  top: number
  bottom: number
}

export interface MinimapPosition {
  row: number
  fraction: number
  block?: MinimapMappedSpan
  blockFraction?: number
}

export interface MinimapHeightProjection {
  spans: readonly MinimapMappedSpan[]
  totalContentHeight: number
  /** 连续的 1 基行坐标；lines + 1 是内容底边。 */
  yOfRow(row: number): number
  heightOfRow(row: number): number
  atY(y: number): MinimapPosition
}

function lastAt<T>(items: readonly T[], value: number, coordinate: (item: T) => number): T | undefined {
  let lo = 0
  let hi = items.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (coordinate(items[mid]!) <= value) lo = mid + 1
    else hi = mid
  }
  return items[lo - 1]
}

/** 按已排序的非重叠区间建段前缀和；每次取坐标/反算只二分这些段。 */
export function projectMinimapHeights(
  projection: MinimapLineProjection, rowPitch: number, rendered: readonly MinimapRenderedSpan[],
): MinimapHeightProjection {
  const spans: MinimapMappedSpan[] = []
  let delta = 0
  for (const s of rendered) {
    const fromRow = projection.projectBoundary(s.fromLine - 1) + 1
    const toRow = projection.projectBoundary(s.toLine) + 1
    if (fromRow >= toRow || s.mapHeight <= 0 || fromRow < (spans.at(-1)?.toRow ?? 1)) continue
    const top = (fromRow - 1) * rowPitch + delta
    spans.push({ ...s, fromRow, toRow, top, bottom: top + s.mapHeight })
    delta += s.mapHeight - (toRow - fromRow) * rowPitch
  }
  const totalContentHeight = projection.lines * rowPitch + delta
  const yOfRow = (row: number): number => {
    const r = clamp(row, 1, projection.lines + 1)
    const span = lastAt(spans, r, s => s.fromRow)
    if (!span) return (r - 1) * rowPitch
    return r < span.toRow
      ? span.top + (r - span.fromRow) / (span.toRow - span.fromRow) * span.mapHeight
      : span.bottom + (r - span.toRow) * rowPitch
  }
  return {
    spans, totalContentHeight, yOfRow,
    heightOfRow: row => yOfRow(row + 1) - yOfRow(row),
    atY(y) {
      const target = clamp(y, 0, totalContentHeight)
      const span = lastAt(spans, target, s => s.top)
      const block = span && (target < span.bottom || (target === totalContentHeight && target === span.bottom)) ? span : undefined
      const blockFraction = block ? clamp((target - block.top) / block.mapHeight, 0, 1) : undefined
      const r = block && blockFraction !== undefined ? block.fromRow + blockFraction * (block.toRow - block.fromRow)
        : span ? span.toRow + (target - span.bottom) / rowPitch : 1 + target / rowPitch
      const row = clamp(Math.floor(r), 1, projection.lines)
      return { row, fraction: clamp(r - row, 0, 1), block, blockFraction }
    },
  }
}

export interface MinimapViewport {
  heights?: MinimapHeightProjection
  rowPitch: number
  offset: number
  firstRow: number
  lastRow: number
  sliderTop: number
  sliderHeight: number
  sliderTravel: number
}

/** 字形与行距共享 zoom；只限制普通行的单帧预算（448 + 一行裁切）。 */
export function minimapRowPitch(height: number, zoom: number): number {
  return Math.max(2 * zoom, Math.ceil(height * 2 / 448) / 2)
}

export function planMinimapViewport(
  height: number, lines: number, top: number, bottom: number, progress: number, zoom = 1,
  heights?: MinimapHeightProjection,
): MinimapViewport {
  const rowPitch = minimapRowPitch(height, zoom)
  const content = heights?.totalContentHeight ?? lines * rowPitch
  const visibleHeight = Math.min(height, content)
  const topY = heights ? heights.yOfRow(top + 1) : top * rowPitch
  const bottomY = heights ? heights.yOfRow(bottom + 1) : bottom * rowPitch
  const sliderHeight = clamp(bottomY - topY, Math.min(6 * rowPitch, visibleHeight), visibleHeight)
  const sliderTravel = visibleHeight - sliderHeight
  const offset = clamp(topY - clamp(progress, 0, 1) * sliderTravel, 0, Math.max(0, content - height))
  const end = heights?.atY(offset + height)
  return {
    heights, rowPitch, offset,
    firstRow: heights?.atY(offset).row ?? Math.floor(offset / rowPitch) + 1,
    lastRow: end ? Math.max(1, end.row - (end.fraction === 0 ? 1 : 0)) : Math.min(lines, Math.ceil((offset + height) / rowPitch)),
    sliderTop: clamp(topY - offset, 0, sliderTravel),
    sliderHeight, sliderTravel,
  }
}

export function minimapPositionAtY(viewport: MinimapViewport, y: number, lines: number): MinimapPosition {
  const target = y + viewport.offset
  if (viewport.heights) return viewport.heights.atY(target)
  const r = 1 + target / viewport.rowPitch
  const row = clamp(Math.floor(r), 1, lines)
  return { row, fraction: clamp(r - row, 0, 1) }
}

export function minimapRowAtY(viewport: MinimapViewport, y: number, lines: number): number {
  return minimapPositionAtY(viewport, y, lines).row
}

type GitInk = GitGutterBar['kind'] | 'deleted'
export type MinimapGitPixels = Record<GitGutterLayer, (GitInk | undefined)[]>

interface GitRun extends GitGutterLine { endLine?: number }
const gitRuns = new WeakMap<GitGutterResult, readonly GitRun[]>()

// 整篇新增或粗粒度 hunk 可能有十万条。仅在窗口含密集变更时按快照合并一次，
// 避免每帧逐条给同一折叠标题/缩印着色。删除锚点必须独占一行，不能随连续段移动。
function compactGitRuns(changes: GitGutterResult): readonly GitRun[] {
  const cached = gitRuns.get(changes)
  if (cached) return cached
  const runs: GitRun[] = []
  for (const mark of changes) {
    if (!mark.bar || mark.deletedTop || mark.deletedBottom) {
      runs.push(mark)
      continue
    }
    const prev = runs.at(-1)
    if (prev?.endLine === mark.line - 1 && prev.bar?.kind === mark.bar.kind &&
        prev.bar.layer === mark.bar.layer && prev.stagedBar?.kind === mark.stagedBar?.kind) {
      prev.endLine = mark.line
    } else {
      runs.push({ ...mark, endLine: mark.line })
    }
  }
  gitRuns.set(changes, runs)
  return runs
}

function firstGitRun(runs: readonly GitRun[], first: number): number {
  let lo = 0, hi = runs.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    const mark = runs[mid]!
    if ((mark.endLine ?? mark.line) < first) lo = mid + 1
    else hi = mid
  }
  return lo
}

/** 二分定位落入地图窗口的稀疏变更。折叠行投给折叠标题，富块沿用点击的分段高度。
 * 每层按设备像素合并：删除 > 修改 > 新增，未暂存和已暂存互不覆盖。 */
export function planMinimapGit(
  changes: GitGutterResult, projection: MinimapLineProjection, box: MinimapViewport, scale: number, height: number,
): MinimapGitPixels {
  const pixels: MinimapGitPixels = { unstaged: new Array(height), staged: new Array(height) }
  const first = projection.rowToSource(box.firstRow)
  const last = box.lastRow < projection.lines ? projection.rowToSource(box.lastRow + 1) - 1 : projection.sourceLines
  const y = (row: number) => ((box.heights?.yOfRow(row) ?? (row - 1) * box.rowPitch) - box.offset) * scale
  const edge = Math.max(1, Math.round(scale))
  const paint = (layer: GitGutterLayer, kind: GitInk, from: number, to: number) => {
    const rows = pixels[layer]
    for (let i = Math.max(0, from); i < Math.min(to, height); i++) {
      if (!rows[i] || rows[i] === 'added' || kind === 'deleted') rows[i] = kind
    }
  }

  const index = firstGitRun(changes, first)
  const dense = (changes[index + height]?.line ?? Infinity) <= last
  const runs: readonly GitRun[] = dense ? compactGitRuns(changes) : changes
  for (let i = dense ? firstGitRun(runs, first) : index; i < runs.length; i++) {
    const mark = runs[i]!
    if (mark.line > last) break
    const start = y(projection.projectBoundary(mark.line))
    const end = y(projection.projectBoundary(mark.endLine ?? mark.line) + 1)
    if (end <= 0 || start >= height) continue
    // 压缩到不足一个像素时保留中心所在像素；文末删除向行内画，不能丢在画布外。
    const top = Math.round(start) < Math.round(end) ? Math.round(start) : Math.floor((start + end) / 2)
    const bottom = Math.max(top + 1, Math.round(end))
    if (mark.bar) paint(mark.bar.layer, mark.bar.kind, top, bottom)
    if (mark.stagedBar) paint('staged', mark.stagedBar.kind, top, bottom)
    for (const deletion of [mark.deletedTop, mark.stagedDeletedTop]) {
      if (deletion) paint(deletion.layer, 'deleted', top, Math.min(bottom, top + edge))
    }
    for (const deletion of [mark.deletedBottom, mark.stagedDeletedBottom]) {
      if (deletion) paint(deletion.layer, 'deleted', Math.max(top, bottom - edge), bottom)
    }
  }
  return pixels
}

export function minimapProgressAtY(y: number, grabOffset: number, travel: number): number {
  return travel > 0 ? clamp((y - grabOffset) / travel, 0, 1) : 0
}

export function planMinimapScrollbar(
  track: number, viewport: number, content: number, progress: number,
): { top: number; height: number; travel: number } {
  const height = clamp(track * viewport / Math.max(1, viewport, content), Math.min(22, track), track)
  const travel = track - height
  return { top: clamp(progress, 0, 1) * travel, height, travel }
}

export function minimapColumnWidth(char: string, column: number): number {
  if (char === '\t') return 4 - column % 4
  const cp = char.codePointAt(0)!
  if (cp < 0x80) return 1
  if (/\p{Mark}/u.test(char) || cp === 0x200d) return 0
  return cp >= 0x1100 && (cp <= 0x115f || cp >= 0x2e80 && cp <= 0xa4cf ||
    cp >= 0xac00 && cp <= 0xd7a3 || cp >= 0xf900 && cp <= 0xfaff ||
    cp >= 0xfe10 && cp <= 0xfe6f || cp >= 0xff01 && cp <= 0xff60 ||
    cp >= 0xffe0 && cp <= 0xffe6 || cp >= 0x1f300 && cp <= 0x1faff ||
    cp >= 0x20000 && cp <= 0x3fffd) ? 2 : 1
}

/** 同时约束 UTF-16 单元和显示列；超长单行不进入 regex 或代码高亮。 */
export function minimapPrefix(value: string): string {
  const prefix = value.slice(0, MINIMAP_MAX_COLUMNS)
  if (/^[\x20-\x7e]*$/.test(prefix)) return prefix
  let units = 0
  let columns = 0
  for (const char of prefix) {
    if (char.length === 1 && /^[\ud800-\udbff]$/.test(char)) break
    columns += minimapColumnWidth(char, columns)
    if (columns > MINIMAP_MAX_COLUMNS) break
    units += char.length
  }
  return prefix.slice(0, units)
}

type BlockKind = 'frontmatter' | 'mermaid' | 'code' | 'math'
export type MinimapLineKind = BlockKind | 'heading' | 'quote' | 'callout' | 'table' | 'image' | 'text'
export interface MinimapLine {
  text: string
  kind: MinimapLineKind
  level?: number
  highlights?: readonly { from: number; to: number }[]
}
export interface MinimapLineContext {
  block?: BlockKind
  heading?: number
  callout?: boolean
  table?: boolean
}

export const MINIMAP_QUOTE_PREFIX = /^(?: {0,3}>[ \t]?)+/
const callout = /^\[![\w-]+\]/

export function isMinimapCalloutTitle(text: string): boolean {
  return callout.test(text.replace(MINIMAP_QUOTE_PREFIX, ''))
}

export function classifyMinimapLine(value: string, context: MinimapLineContext = {}): MinimapLine {
  const text = minimapPrefix(value)
  if (context.block) return { kind: context.block, text }
  const prefix = MINIMAP_QUOTE_PREFIX.exec(text)?.[0]
  const body = prefix ? text.slice(prefix.length) : text
  const fence = /^ {0,3}(?:~{3,}|`{3,})[ \t]*([^\s]*)/.exec(body)
  if (fence) return { kind: fence[1]?.toLowerCase() === 'mermaid' ? 'mermaid' : 'code', text }
  if (/^\s*\$\$(?!\$)/.test(body)) return { kind: 'math', text }
  const level = context.heading ?? /^ {0,3}(#{1,6})(?:[ \t]|$)/.exec(body)?.[1]?.length
  const kind = level ? 'heading'
    : context.table || /^\s*\|.*\|/.test(body) ? 'table'
    : /!\[[^\]]*\]\(|!\[\[[^\]]+\.(?:png|jpe?g|webp|svg|gif|bmp|avif)\b/i.test(body) ? 'image'
    : context.callout || (prefix && callout.test(body)) ? 'callout'
    : prefix ? 'quote' : 'text'
  const highlights = Array.from(text.matchAll(/(?<!\\)==(?![=\s])[^=]*?[^=\s]==|(?<!\\)==[^=\s]==/g),
    match => ({ from: match.index, to: match.index + match[0].length }))
  return { kind, text, ...(level && { level }), ...(highlights.length && { highlights }) }
}
