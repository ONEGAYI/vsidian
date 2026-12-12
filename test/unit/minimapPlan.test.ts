import { describe, expect, it } from 'vitest'
import { isWebviewToHost } from '../../src/shared/protocol'
import {
  MINIMAP_BASE_CANVAS_WIDTH, MINIMAP_MAX_COLUMNS, normalizeMinimapWidth, shouldShowMinimap, minimapPrefix, minimapScaleForWidth,
  classifyMinimapLine, planMinimapGit, projectMinimapLines, planMinimapViewport, planMinimapScrollbar,
  minimapProgressAtY, minimapRowAtY, minimapPositionAtY, projectMinimapHeights,
} from '../../src/shared/minimapPlan'

describe('minimapPlan', () => {
  it('uses the shared default and clamps and snaps settings and gestures', () => {
    for (const value of [undefined, null, '190', Infinity, NaN]) expect(normalizeMinimapWidth(value)).toBe(100)
    expect([-4, 60, 64, 65, 145, 200, 600].map(normalizeMinimapWidth)).toEqual([60, 60, 60, 70, 150, 200, 200])
  })

  it('keeps exactly 260px available for the body and zero space when disabled', () => {
    expect(shouldShowMinimap(true, 359.99, 100)).toBe(false)
    expect(shouldShowMinimap(true, 360, 100)).toBe(true)
    expect(shouldShowMinimap(true, 400, 150)).toBe(false)
    expect(shouldShowMinimap(false, 1000, 100)).toBe(false)
  })

  it('accepts only finite, on-step widths over the dedicated editor message', () => {
    for (const width of [60, 100, 200]) expect(isWebviewToHost({ kind: 'minimap.width.set', width })).toBe(true)
    for (const width of [59, 61, 200.5, 210, Infinity, NaN, '100', undefined]) {
      expect(isWebviewToHost({ kind: 'minimap.width.set', width })).toBe(false)
    }
  })

  it('projects overlapping, nested and adjacent folds without enumerating the source', () => {
    const layout = projectMinimapLines(12, [{ from: 5, to: 7 }, { from: 2, to: 5 }, { from: 3, to: 4 }, { from: 11, to: 13 }])
    expect(layout.lines).toBe(5)
    expect([1, 2, 3, 4, 5].map(layout.rowToSource)).toEqual([1, 7, 8, 9, 10])
    expect([1, 2, 6, 7, 10, 11].map(layout.sourceToRow)).toEqual([1, null, null, 2, 5, null])
    expect([0, 0.5, 1, 2.7, 6, 6.5, 12].map(layout.projectBoundary)).toEqual([0, 0.5, 1, 1, 1, 1.5, 5])
    const large = projectMinimapLines(100_000, [{ from: 2, to: 99_999 }])
    expect([large.lines, large.rowToSource(2), large.sourceToRow(100_000)]).toEqual([3, 99_999, 3])
    expect(projectMinimapLines(1, []).rowToSource(1)).toBe(1)
  })

  it('maps Git bars and deletion edges to the same folded rows, preserving both layers', () => {
    const visible = projectMinimapLines(12, [{ from: 3, to: 11 }])
    const box = planMinimapViewport(20, visible.lines, 0, 3, 0)
    const ink = planMinimapGit([
      { line: 1, deletedTop: { layer: 'unstaged', deletedCount: 4 } },
      { line: 5, bar: { kind: 'modified', layer: 'unstaged' }, stagedBar: { kind: 'added', layer: 'staged' } },
      { line: 9, deletedBottom: { layer: 'staged', deletedCount: 1 } },
      { line: 12, deletedBottom: { layer: 'unstaged', deletedCount: 3 } },
    ], visible, box, 2, 40)
    expect(ink.unstaged.slice(0, 2)).toEqual(['deleted', 'deleted'])
    expect(ink.unstaged.slice(4, 8)).toEqual(Array(4).fill('modified'))
    expect(ink.staged.slice(4, 8)).toEqual(['added', 'added', 'deleted', 'deleted'])
    expect(ink.unstaged.slice(14, 16)).toEqual(['deleted', 'deleted'])
    expect(ink.unstaged.filter(Boolean)).toHaveLength(8)
  })

  it('resolves compressed snapshot collisions per layer, with deletion before modification before addition', () => {
    const visible = projectMinimapLines(100_000, [])
    const heights = projectMinimapHeights(visible, 2, [{ fromLine: 2, toLine: 90_001, mapHeight: 10 }])
    const box = planMinimapViewport(20, visible.lines, 0, 4, 0, 1, heights)
    const ink = planMinimapGit([
      { line: 2, bar: { kind: 'added', layer: 'unstaged' } },
      { line: 10, bar: { kind: 'modified', layer: 'unstaged' }, stagedBar: { kind: 'added', layer: 'staged' } },
      { line: 15, deletedBottom: { layer: 'staged', deletedCount: 1 } },
      { line: 90_001, deletedBottom: { layer: 'unstaged', deletedCount: 1 } },
      { line: 100_000, bar: { kind: 'added', layer: 'unstaged' } },
    ], visible, box, 2, 40)
    expect(ink.unstaged[4]).toBe('modified')
    expect(ink.staged[4]).toBe('deleted')
    expect(ink.unstaged[23]).toBe('deleted')
    expect(ink.unstaged.filter(Boolean)).toHaveLength(2)
  })

  it('bounds projection of dense staged changes, including a folded range ending at EOF', () => {
    const visible = projectMinimapLines(100_000, [{ from: 5, to: 100_001 }])
    const heights = projectMinimapHeights(visible, 2, [{ fromLine: 4, toLine: 100_000, mapHeight: 480 }])
    const box = planMinimapViewport(500, visible.lines, 0, 4, 0, 1, heights)
    const bar = { layer: 'staged', kind: 'added' } as const
    const changes = Array.from({ length: 100_000 }, (_, i) => ({ line: i + 1, bar }))
    const project = visible.projectBoundary
    let projections = 0
    visible.projectBoundary = source => { projections++; return project(source) }
    const ink = planMinimapGit(changes, visible, box, 2, 1000)
    expect(ink.staged.filter(Boolean)).toHaveLength(972)
    expect(projections).toBeLessThan(10)
    expect(changes[0]).toEqual({ line: 1, bar })
    const plain = projectMinimapLines(changes.length, [])
    const middle = planMinimapViewport(400, plain.lines, 50_000, 50_020, 0.5)
    expect(planMinimapGit(changes, plain, middle, 2, 800).staged.filter(Boolean)).toHaveLength(800)
  })

  it('clips both ends of a tall rendered row without pinning off-window deletions to the viewport', () => {
    const visible = projectMinimapLines(3, [])
    const heights = projectMinimapHeights(visible, 2, [{ fromLine: 2, toLine: 2, mapHeight: 90 }])
    const box = planMinimapViewport(20, 3, 1.4, 1.6, 0.5, 1, heights)
    const deleted = { layer: 'unstaged', deletedCount: 1 } as const
    const ink = planMinimapGit([
      { line: 1, deletedBottom: deleted },
      { line: 2, deletedTop: deleted, deletedBottom: deleted, bar: { layer: 'staged', kind: 'modified' } },
      { line: 3, deletedBottom: deleted },
    ], visible, box, 2, 40)
    expect(ink.unstaged.filter(Boolean)).toHaveLength(0)
    expect(ink.staged.filter(Boolean)).toHaveLength(40)
  })

  it('identifies the exact visible parts of one block independently of folds elsewhere', () => {
    const first = projectMinimapLines(20, [{ from: 4, to: 6 }])
    const shifted = projectMinimapLines(20, [{ from: 5, to: 7 }])
    const elsewhere = projectMinimapLines(20, [{ from: 4, to: 6 }, { from: 12, to: 20 }])
    const expanded = projectMinimapLines(20, [])
    expect(first.visibilityKey(2, 9)).not.toBe(shifted.visibilityKey(2, 9))
    expect(first.visibilityKey(2, 9)).toBe(elsewhere.visibilityKey(2, 9))
    expect(first.visibilityKey(7, 9)).toBe(expanded.visibilityKey(7, 9))
    expect(first.visibilityKey(4, 5)).not.toBe(expanded.visibilityKey(4, 5))
    const moved = projectMinimapLines(27, [{ from: 11, to: 13 }])
    expect(moved.visibilityKey(9, 16)).toBe(first.visibilityKey(2, 9))
  })

  it('slides a bounded proportional window from beginning to end without stretching short documents', () => {
    const start = planMinimapViewport(800, 100_000, 0, 35, 0)
    const middle = planMinimapViewport(800, 100_000, 49_983, 50_018, 0.5)
    const end = planMinimapViewport(800, 100_000, 99_965, 100_000, 1)
    expect(start.firstRow).toBe(1)
    expect(end.lastRow).toBe(100_000)
    expect(middle.firstRow).toBeLessThan(50_000)
    expect(middle.lastRow).toBeGreaterThan(50_000)
    expect(end.rowPitch).toBe(start.rowPitch)
    for (const p of [start, middle, end, planMinimapViewport(3000, 100_000, 100, 150, 0.1)]) {
      expect(p.lastRow - p.firstRow + 1).toBeLessThanOrEqual(449)
    }
    expect(middle.sliderHeight).toBe(70)
    expect(minimapRowAtY(middle, 400, 100_000)).toBe(50_001)
    const short = planMinimapViewport(800, 7, 0, 7, 0)
    expect([short.lastRow, short.offset, short.sliderHeight]).toEqual([7, 0, 14])
    expect(minimapRowAtY(short, 700, 7)).toBe(7)
  })

  it.each([51, 91, 191])('scales rows and the viewport indicator together at a %ipx canvas', canvasWidth => {
    // 先固定短视口以免单帧行数保护触发，隔离宽度对几何的影响。
    expect(MINIMAP_BASE_CANVAS_WIDTH).toBe(91)
    const zoom = minimapScaleForWidth(canvasWidth)
    expect(zoom).toBeCloseTo(canvasWidth / 91, 10)
    const base = planMinimapViewport(400, 1000, 80, 115, 0.2, 1)
    const box = planMinimapViewport(400, 1000, 80, 115, 0.2, zoom)
    expect(base.rowPitch).toBe(2)
    expect(base.sliderHeight).toBe(70)
    expect(box.rowPitch).toBeCloseTo(base.rowPitch * zoom, 10)
    expect(box.sliderHeight).toBeCloseTo(base.sliderHeight * zoom, 10)
    expect(minimapRowAtY(box, 89.5 * base.rowPitch * zoom - box.offset, 1000)).toBe(90)
  })

  it('scales the minimum slider but keeps the per-frame row budget even in a tall, narrow map', () => {
    const zoom = minimapScaleForWidth(51)
    const narrow = planMinimapViewport(400, 10_000, 80, 81, 0.2, zoom)
    const wide = planMinimapViewport(400, 10_000, 80, 81, 0.2, minimapScaleForWidth(191))
    expect(narrow.sliderHeight).toBeCloseTo(12 * zoom, 10)
    expect(wide.sliderHeight).toBeCloseTo(12 * 191 / 91, 10)
    const tall = planMinimapViewport(3000, 100_000, 100, 150, 0.1, zoom)
    expect(tall.rowPitch).toBe(7)
    expect(tall.lastRow - tall.firstRow + 1).toBeLessThanOrEqual(449)
  })

  it('uses physical block heights and inverts a partially folded block without enumerating rows', () => {
    const visible = projectMinimapLines(100_000, [{ from: 12, to: 14 }, { from: 30, to: 34 }])
    const heights = projectMinimapHeights(visible, 2, [
      { fromLine: 10, toLine: 15, mapHeight: 48 },
      { fromLine: 31, toLine: 32, mapHeight: 999 },
      { fromLine: 40_000, toLine: 40_000, mapHeight: 164 },
    ])
    expect(heights.spans).toHaveLength(2)
    expect(heights.yOfRow(10)).toBe(18)
    expect(heights.heightOfRow(10)).toBe(12)
    expect(heights.yOfRow(14)).toBe(66)
    expect(heights.totalContentHeight).toBe(200_190)
    const box = planMinimapViewport(240, visible.lines, 9.5, 12, 0, 1, heights)
    expect(box.sliderHeight).toBe(30)
    expect(minimapPositionAtY(box, 48 - box.offset, visible.lines)).toMatchObject({
      row: 12, fraction: 0.5, blockFraction: 0.625,
    })
    expect(minimapRowAtY(box, 48 - box.offset, visible.lines)).toBe(12)
    expect(visible.rowToSource(40_000 - 6)).toBe(40_000)
  })

  it('can skip a bitmap spanning a large fraction of a 100k-line document while retaining inverse coordinates', () => {
    const visible = projectMinimapLines(100_000, [])
    const heights = projectMinimapHeights(visible, 2, [{ fromLine: 100, toLine: 90_099, mapHeight: 50 }])
    expect(heights.spans).toHaveLength(1)
    expect(heights.yOfRow(90_100)).toBe(248)
    const box = planMinimapViewport(320, visible.lines, 0, 40, 0, 1, heights)
    expect(minimapPositionAtY(box, 223, visible.lines)).toMatchObject({ row: 45_100, blockFraction: 0.5 })
    expect(minimapRowAtY(box, 249, visible.lines)).toBe(90_100)
  })

  it('inverts the scrollbar with its grab offset, including a non-scrollable surface', () => {
    const rail = planMinimapScrollbar(700, 700, 7000, 0.4)
    expect(rail).toEqual({ top: 252, height: 70, travel: 630 })
    expect(minimapProgressAtY(rail.top + 13, 13, rail.travel)).toBe(0.4)
    expect(minimapProgressAtY(800, 13, rail.travel)).toBe(1)
    expect(minimapProgressAtY(9, 13, rail.travel)).toBe(0)
    expect(planMinimapScrollbar(700, 700, 700, 0)).toEqual({ top: 0, height: 700, travel: 0 })
    expect(minimapProgressAtY(300, 5, 0)).toBe(0)
  })

  it('bounds both UTF-16 reads and display columns without splitting surrogate pairs', () => {
    expect(minimapPrefix('字'.repeat(120_000))).toBe('字'.repeat(50))
    expect(minimapPrefix('x'.repeat(99) + '😀')).toBe('x'.repeat(99))
    expect(minimapPrefix('\t'.repeat(31))).toBe('\t'.repeat(25))
    const prefix = 'a'.repeat(MINIMAP_MAX_COLUMNS)
    expect(classifyMinimapLine(prefix + '==invisible==')).toEqual({ kind: 'text', text: prefix })
  })

  it('classifies Markdown independently of the renderer, giving block context priority', () => {
    for (let level = 1; level <= 6; level++) {
      expect(classifyMinimapLine('#'.repeat(level) + ' Heading')).toMatchObject({ kind: 'heading', level })
    }
    expect(classifyMinimapLine('A Setext heading', { heading: 2 })).toMatchObject({ kind: 'heading', level: 2 })
    expect(classifyMinimapLine('# YAML', { block: 'frontmatter' }).kind).toBe('frontmatter')
    expect(classifyMinimapLine('# code', { block: 'code' }).kind).toBe('code')
    expect(classifyMinimapLine('~~~mermaid').kind).toBe('mermaid')
    expect(classifyMinimapLine('> > ~~~js').kind).toBe('code')
    expect(classifyMinimapLine('> quoted').kind).toBe('quote')
    expect(classifyMinimapLine('> [!note]- Title').kind).toBe('callout')
    expect(classifyMinimapLine('lazy continuation', { callout: true }).kind).toBe('callout')
    expect(classifyMinimapLine('name | value', { table: true }).kind).toBe('table')
    expect(classifyMinimapLine('| --- | --- |').kind).toBe('table')
    expect(classifyMinimapLine('$$').kind).toBe('math')
    expect(classifyMinimapLine('E=mc^2', { block: 'math' }).kind).toBe('math')
    expect(classifyMinimapLine('alt ![name](figure.png)').kind).toBe('image')
    expect(classifyMinimapLine('> ![[figure.svg|64]]').kind).toBe('image')
    expect(classifyMinimapLine('important ==word==')).toMatchObject({ kind: 'text', highlights: [{ from: 10, to: 18 }] })
    expect(classifyMinimapLine('escaped \\==not a mark==')).not.toHaveProperty('highlights')
  })
})
