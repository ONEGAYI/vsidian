// HEAD → Index → 当前文档；出参坐标始终是当前文档的 1-based 行号。
export type GitGutterLayer = 'staged' | 'unstaged'

export interface GitGutterBar {
  kind: 'added' | 'modified'
  layer: GitGutterLayer
}

export interface GitGutterDeletion {
  layer: GitGutterLayer
  deletedCount: number
}

export interface GitGutterLine {
  line: number
  bar?: GitGutterBar
  /** 只有主竖条为未暂存且此行也有已暂存竖条时才存在。 */
  stagedBar?: GitGutterBar
  deletedTop?: GitGutterDeletion
  deletedBottom?: GitGutterDeletion
  stagedDeletedTop?: GitGutterDeletion
  stagedDeletedBottom?: GitGutterDeletion
}

/** 稀疏、按行号升序的普通对象数组，可直接跨 postMessage。 */
export type GitGutterResult = readonly GitGutterLine[]

const MAX_TEXT_LENGTH = 4 * 1024 * 1024
const MAX_LINES = 100_000
const MAX_EDIT_DISTANCE = 512
const MAX_MATCH_STEPS = 2_000_000

interface Hunk {
  oldStart: number
  newStart: number
  oldCount: number
  newCount: number
}

function splitLines(text: string | null): string[] | null {
  if (!text) return []
  if (text.length > MAX_TEXT_LENGTH) return null
  const lf = text.replace(/\r\n?/g, '\n')
  // 末尾一个 LF 是行分隔符；额外空行仍是有意义的行。
  const lines = (lf.endsWith('\n') ? lf.slice(0, -1) : lf).split('\n', MAX_LINES + 1)
  return lines.length > MAX_LINES ? null : lines
}

function backtrack(trace: Int32Array[], offset: number, start: number, x: number, y: number): Hunk[] {
  const edits: Hunk[] = []
  for (let d = trace.length - 1; d > 0; d--) {
    const previous = trace[d]
    const k = x - y
    const insert = k === -d || (k !== d && previous[offset + k - 1] < previous[offset + k + 1])
    const prevK = insert ? k + 1 : k - 1
    x = previous[offset + prevK]
    y = x - prevK
    edits.push({ oldStart: start + x, newStart: start + y, oldCount: insert ? 0 : 1, newCount: insert ? 1 : 0 })
  }

  const hunks: Hunk[] = []
  for (const edit of edits.reverse()) {
    const last = hunks.at(-1)
    if (last && last.oldStart + last.oldCount === edit.oldStart && last.newStart + last.newCount === edit.newStart) {
      last.oldCount += edit.oldCount
      last.newCount += edit.newCount
    } else {
      hunks.push(edit)
    }
  }
  return hunks
}

/** Myers 最短编辑序列，只保存有界的对角线轨迹，不分配 N×M 矩阵。 */
function myers(oldLines: readonly string[], newLines: readonly string[], hunk: Hunk): Hunk[] | null {
  const { oldStart: start, oldCount, newCount } = hunk
  const limit = Math.min(MAX_EDIT_DISTANCE, oldCount + newCount)
  if (Math.abs(oldCount - newCount) > limit) return null

  const offset = limit + 1
  const furthest = new Int32Array(2 * limit + 3)
  const trace: Int32Array[] = []
  let steps = 0
  for (let d = 0; d <= limit; d++) {
    trace.push(furthest.slice())
    for (let k = -d; k <= d; k += 2) {
      const insert = k === -d || (k !== d && furthest[offset + k - 1] < furthest[offset + k + 1])
      let x = insert ? furthest[offset + k + 1] : furthest[offset + k - 1] + 1
      let y = x - k
      while (x < oldCount && y < newCount) {
        if (++steps > MAX_MATCH_STEPS) return null
        if (oldLines[start + x] !== newLines[start + y]) break
        x++
        y++
      }
      furthest[offset + k] = x
      if (x >= oldCount && y >= newCount) return backtrack(trace, offset, start, x, y)
    }
  }
  return null
}

function diffHunks(oldLines: readonly string[], newLines: readonly string[]): Hunk[] | null {
  let start = 0
  let oldEnd = oldLines.length
  let newEnd = newLines.length
  while (start < oldEnd && start < newEnd && oldLines[start] === newLines[start]) start++
  while (start < oldEnd && start < newEnd && oldLines[oldEnd - 1] === newLines[newEnd - 1]) {
    oldEnd--
    newEnd--
  }
  const hunk = { oldStart: start, newStart: start, oldCount: oldEnd - start, newCount: newEnd - start }
  if (!hunk.oldCount || !hunk.newCount) return hunk.oldCount || hunk.newCount ? [hunk] : []

  const hunks = myers(oldLines, newLines, hunk)
  if (hunks) return hunks

  // 无公共行时整段替换有唯一的 hunk；有公共行但耗尽预算时不猜测其对齐。
  const old = new Set(oldLines.slice(start, oldEnd))
  for (let i = start; i < newEnd; i++) {
    if (old.has(newLines[i])) return null
  }
  return [hunk]
}

/** Index 行 → 当前行。被删行存负的上一对应行，0 代表当前文档的首行前。 */
function projectIndexLines(indexLineCount: number, hunks: readonly Hunk[]): Int32Array | undefined {
  if (!hunks.length) return undefined
  const projected = new Int32Array(indexLineCount + 1)
  let old = 0
  let current = 0
  let previous = 0
  for (const hunk of hunks) {
    while (old < hunk.oldStart) projected[++old] = previous = ++current
    for (let i = 0; i < hunk.oldCount; i++) {
      projected[++old] = i < hunk.newCount ? (previous = ++current) : -previous
    }
    current += Math.max(0, hunk.newCount - hunk.oldCount)
  }
  while (old < indexLineCount) projected[++old] = ++current
  return projected
}

function addLayer(
  marks: Map<number, GitGutterLine>, hunks: readonly Hunk[], layer: GitGutterLayer, projected?: Int32Array,
): void {
  function lineAt(line: number): GitGutterLine {
    const existing = marks.get(line)
    if (existing) return existing
    const mark: GitGutterLine = { line }
    marks.set(line, mark)
    return mark
  }

  for (const { newStart, oldCount, newCount } of hunks) {
    for (let i = 0; i < newCount; i++) {
      const line = projected?.[newStart + i + 1] ?? newStart + i + 1
      if (line <= 0) continue // Index 中有改动，但当前文档已删除该行。
      const mark = lineAt(line)
      const bar: GitGutterBar = { kind: i < oldCount ? 'modified' : 'added', layer }
      if (mark.bar) mark.stagedBar = bar
      else mark.bar = bar
    }

    if (oldCount <= newCount) continue
    const anchor = newStart + newCount
    const boundary = Math.abs(projected?.[anchor] ?? anchor)
    const mark = lineAt(boundary || 1)
    const edge = boundary ? 'deletedBottom' : 'deletedTop'
    const slot = !mark[edge] || mark[edge].layer === layer
      ? edge : boundary ? 'stagedDeletedBottom' : 'stagedDeletedTop'
    const existing = mark[slot]
    if (existing) existing.deletedCount += oldCount - newCount
    else mark[slot] = { layer, deletedCount: oldCount - newCount }
  }
}

/**
 * 先绘制未暂存层，再把已暂存层由 Index 投影到当前坐标。若未暂存差异超出
 * 预算，无法可靠定位任一层；若仅已暂存层超限，仍返回准确的未暂存标记。
 */
export function computeGitGutterDiff(
  headText: string | null, indexText: string | null, currentText: string,
): GitGutterResult {
  if (headText === null && indexText === null) return []
  const index = splitLines(indexText)
  const current = indexText === currentText ? index : splitLines(currentText)
  if (!index || !current) return []

  const unstaged = index === current ? [] : diffHunks(index, current)
  if (!unstaged) return []
  const marks = new Map<number, GitGutterLine>()
  addLayer(marks, unstaged, 'unstaged')

  if (headText !== indexText) {
    const head = splitLines(headText)
    const staged = head && diffHunks(head, index)
    if (staged?.length) addLayer(marks, staged, 'staged', projectIndexLines(index.length, unstaged))
  }

  return [...marks.values()].sort((a, b) => a.line - b.line)
}
