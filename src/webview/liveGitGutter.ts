import { StateEffect, StateField } from '@codemirror/state'
import { BlockType, GutterMarker, gutter, type EditorView } from '@codemirror/view'
import { t } from '../shared/i18n'
import type { GitGutterBar, GitGutterDeletion, GitGutterLayer, GitGutterResult } from '../shared/gitGutterDiff'
import type { GitGutterPaintProbe } from '../shared/protocol'
import { TOOLTIP_ATTR } from './tooltipCard'
import { CodeCardHeaderWidget, codeCardDecorations, foldedCodeCardEndAt } from './liveCodeCard'
import { foldedFrontmatterBody } from './frontmatterDecorations'
import { liveDecorationsField, tableGridLineKindAt } from './liveDecorations'

const EMPTY_LINES: GitGutterResult = []
export const setGitGutterLines = StateEffect.define<GitGutterResult>()
export const gitGutterLines = StateField.define<GitGutterResult>({
  create: () => EMPTY_LINES,
  update(lines, tr) {
    for (const effect of tr.effects) if (effect.is(setGitGutterLines)) return effect.value
    if (lines.length && tr.docChanged) {
      // 键入同一行时继续显示上个有效快照；换行会改变坐标，等宿主按新版本重算。
      let structural = false
      tr.changes.iterChanges((from, to, _fromB, _toB, insert) => {
        if (insert.lines > 1 || tr.startState.doc.lineAt(from).number !== tr.startState.doc.lineAt(to).number) {
          structural = true
        }
      })
      if (structural) return EMPTY_LINES
    }
    return lines
  },
})

type BarKind = GitGutterBar['kind']
interface LayerMarks {
  bars: BarKind[]
  deletedTop: number
  deletedBottom: number
}
interface GitGutterBlock {
  startLine: number
  endLine: number
  unstaged: LayerMarks
  staged: LayerMarks
}
const LAYERS = ['staged', 'unstaged'] as const
const EDGES = ['top', 'bottom'] as const

/** 在稀疏快照中二分定位视口块。每层竖条颜色取最早变更，提示保留全部类别。 */
export function aggregateGitGutter(lines: GitGutterResult, startLine: number, endLine: number): GitGutterBlock | null {
  let lo = 0
  let hi = lines.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (lines[mid]!.line < startLine) lo = mid + 1
    else hi = mid
  }
  if (lo === lines.length || lines[lo]!.line > endLine) return null
  const block: GitGutterBlock = {
    startLine, endLine,
    unstaged: { bars: [], deletedTop: 0, deletedBottom: 0 },
    staged: { bars: [], deletedTop: 0, deletedBottom: 0 },
  }
  const addBar = (bar: GitGutterBar | undefined) => {
    if (bar && !block[bar.layer].bars.includes(bar.kind)) block[bar.layer].bars.push(bar.kind)
  }
  const addDeletion = (edge: 'deletedTop' | 'deletedBottom', deletion: GitGutterDeletion | undefined) => {
    if (deletion) block[deletion.layer][edge] += deletion.deletedCount
  }
  for (let i = lo; i < lines.length && lines[i]!.line <= endLine; i++) {
    const mark = lines[i]!
    addBar(mark.bar)
    addBar(mark.stagedBar)
    addDeletion('deletedTop', mark.deletedTop)
    addDeletion('deletedTop', mark.stagedDeletedTop)
    addDeletion('deletedBottom', mark.deletedBottom)
    addDeletion('deletedBottom', mark.stagedDeletedBottom)
  }
  return block
}

export function formatGitGutterTooltip(block: GitGutterBlock): string {
  const describe = (layer: GitGutterLayer): string => {
    const { bars, deletedTop, deletedBottom } = block[layer]
    const words = bars.map(kind => t(kind === 'added' ? 'gitGutter.added' : 'gitGutter.modified'))
    const count = deletedTop + deletedBottom
    if (count) words.push(t(count === 1 ? 'gitGutter.deletedOne' : 'gitGutter.deletedMany', { count }))
    return words.length ? t(layer === 'staged' ? 'gitGutter.staged' : 'gitGutter.unstaged', {
      changes: words.join(t('gitGutter.changeSeparator')),
    }) : ''
  }
  const unstaged = describe('unstaged')
  const staged = describe('staged')
  return unstaged && staged ? t('gitGutter.combined', { unstaged, staged }) : unstaged || staged
}

const mountedMarkers = new WeakMap<Element, GitGutterBlock>()
const SVG_NS = 'http://www.w3.org/2000/svg'

function deletionTriangle(layer: GitGutterLayer, inset: boolean): SVGSVGElement {
  const svg = document.createElementNS(SVG_NS, 'svg')
  svg.classList.add('vsidian-git-gutter-deletion')
  svg.dataset.layer = layer
  svg.dataset.kind = 'deleted'
  svg.setAttribute('viewBox', '0 0 8 8')
  svg.setAttribute('preserveAspectRatio', 'none')
  const triangle = document.createElementNS(SVG_NS, 'polygon')
  triangle.setAttribute('points', inset ? '2.3,2.7 4.9,4 2.3,5.3' : '1,1 7,4 1,7')
  svg.appendChild(triangle)
  return svg
}

class GitGutterMarker extends GutterMarker {
  constructor(private readonly block: GitGutterBlock) { super() }

  override eq(other: GitGutterMarker): boolean {
    const a = this.block
    const b = other.block
    return a.startLine === b.startLine && a.endLine === b.endLine && LAYERS.every(layer =>
      a[layer].deletedTop === b[layer].deletedTop && a[layer].deletedBottom === b[layer].deletedBottom &&
      a[layer].bars.join() === b[layer].bars.join())
  }

  override toDOM(): HTMLElement {
    const block = this.block
    const marker = document.createElement('div')
    marker.className = 'vsidian-git-gutter-marker'
    marker.dataset.line = String(block.startLine)
    marker.dataset.endLine = String(block.endLine)
    mountedMarkers.set(marker, block)
    const tooltip = formatGitGutterTooltip(block)

    const bothBars = block.staged.bars.length > 0 && block.unstaged.bars.length > 0
    for (const layer of LAYERS) {
      const kind = block[layer].bars[0]
      if (!kind) continue
      const bar = document.createElement('span')
      bar.className = 'vsidian-git-gutter-bar'
      bar.dataset.kind = kind
      bar.dataset.layer = layer
      const underlay = bothBars && layer === 'staged'
      if (underlay) bar.dataset.underlay = ''
      if (!bothBars || underlay) bar.setAttribute(TOOLTIP_ATTR, tooltip)
      marker.appendChild(bar)
    }

    for (const edge of EDGES) {
      const key = edge === 'top' ? 'deletedTop' : 'deletedBottom'
      const staged = block.staged[key] > 0
      const unstaged = block.unstaged[key] > 0
      if (!staged && !unstaged) continue
      if (edge === 'top') marker.dataset.deletedTop = ''
      else marker.dataset.deletedBottom = ''
      const slot = document.createElement('span')
      slot.className = 'vsidian-git-gutter-deletion-slot'
      slot.dataset.edge = edge
      slot.setAttribute(TOOLTIP_ATTR, tooltip)
      if (staged) slot.appendChild(deletionTriangle('staged', false))
      if (unstaged) slot.appendChild(deletionTriangle('unstaged', staged))
      marker.appendChild(slot)
    }
    return marker
  }
}

function markerAt(view: EditorView, from: number, to: number): GitGutterMarker | null {
  const lines = view.state.field(gitGutterLines)
  if (lines.length === 0 || from > to) return null
  const doc = view.state.doc
  const mark = aggregateGitGutter(lines, doc.lineAt(from).number, doc.lineAt(to).number)
  return mark ? new GitGutterMarker(mark) : null
}

export const liveGitGutter = [
  gitGutterLines,
  gutter({
    class: 'vsidian-git-gutter',
    lineMarker(view, block) {
      const { state } = view
      if (!state.field(gitGutterLines).length) return null
      const doc = state.doc
      let { from, to } = block
      const frontmatter = foldedFrontmatterBody(state)
      if (frontmatter) {
        // 标题仍独占首行，CM6 把下方隐藏区间拼进了正文块。
        if (from === 0) return markerAt(view, from, frontmatter.to - 1)
        if (from >= frontmatter.from && from < frontmatter.to) {
          if (frontmatter.to === doc.length) return null
          from = frontmatter.to
        }
      }

      // 普通文本块照常聚合内联替换区；收起的代码卡另由上方头部承接。
      const codeEnd = foldedCodeCardEndAt(state, from)
      if (codeEnd === doc.length) return null
      from = codeEnd ?? from
      if (from > to) return null

      const live = state.field(liveDecorationsField, false)
      if (live?.gridSegments.length) {
        const line = doc.lineAt(from)
        const kind = tableGridLineKindAt(live.decos, line.from)
        if (kind === 'delimiter') return null
        if (kind === 'header' && line.number < doc.lines) {
          const next = doc.line(line.number + 1)
          // 分隔行高度为零，但仍可能承载修改或首数据行删除的锚点。
          if (tableGridLineKindAt(live.decos, next.from) === 'delimiter') to = Math.max(to, next.to)
        }
      }
      return markerAt(view, from, to)
    },
    widgetMarker(view, widget, block) {
      // 块级替换都是半开区间；末端若贴到下一行行首不抢那一行。
      if (block.type === BlockType.WidgetRange) return markerAt(view, block.from, block.to - 1)
      if (widget instanceof CodeCardHeaderWidget && widget.folded) {
        const end = foldedCodeCardEndAt(view.state, block.from)
        if (end !== undefined) return markerAt(view, block.from, end - 1)
      }
      return null
    },
    lineMarkerChange({ startState, state }) {
      const next = state.field(gitGutterLines)
      if (startState.field(gitGutterLines) !== next) return true
      if (!next.length) return false
      if (startState.field(codeCardDecorations, false) !== state.field(codeCardDecorations, false) ||
          startState.field(liveDecorationsField, false)?.gridSegments !== state.field(liveDecorationsField, false)?.gridSegments) {
        return true
      }
      const before = foldedFrontmatterBody(startState)
      const after = foldedFrontmatterBody(state)
      return before?.from !== after?.from || before?.to !== after?.to
    },
  }),
]

function gutterDOM(view: EditorView | undefined): Element | null {
  return view?.scrollDOM.querySelector(':scope > .cm-gutters > .vsidian-git-gutter') ?? null
}

/** 切语言只更新既有锚点，统一 tooltip 的属性观察器能刷新当前浮卡。 */
export function refreshGitGutterLocale(view: EditorView | undefined): void {
  gutterDOM(view)?.querySelectorAll('.vsidian-git-gutter-marker').forEach(marker => {
    const block = mountedMarkers.get(marker)
    if (!block) return
    const text = formatGitGutterTooltip(block)
    for (const anchor of marker.children) {
      if (anchor.hasAttribute(TOOLTIP_ATTR)) anchor.setAttribute(TOOLTIP_ATTR, text)
    }
  })
}

/** 双层竖条共用底条热区，但分别采样左侧实心和右侧露出的斜纹。 */
export function collectGitGutterPaint(view: EditorView | undefined, enabled: boolean): GitGutterPaintProbe {
  const gutter = gutterDOM(view)
  const probe: GitGutterPaintProbe = { enabled, mounted: gutter !== null, items: [] }
  if (!gutter) return probe
  for (const marker of gutter.querySelectorAll<HTMLElement>('.vsidian-git-gutter-marker')) {
    const underlay = marker.querySelector<HTMLElement>(':scope > .vsidian-git-gutter-bar[data-underlay]')
    const overlay = underlay?.nextElementSibling
    for (const ink of marker.querySelectorAll<HTMLElement | SVGSVGElement>('[data-kind][data-layer]')) {
      const kind = ink.dataset.kind as GitGutterPaintProbe['items'][number]['kind']
      const layer = ink.dataset.layer as GitGutterLayer
      const deletion = kind === 'deleted'
      const anchor = deletion ? ink.parentElement! : (underlay ?? ink)
      const rect = ink.getBoundingClientRect()
      const y = rect.top + rect.height / 2
      const visibleLeft = ink === underlay && overlay ? Math.max(rect.left, overlay.getBoundingClientRect().right) : rect.left
      const x = (visibleLeft + rect.right) / 2
      const hit = ink.ownerDocument.elementFromPoint?.(x, y)
      const shape = deletion ? ink.firstElementChild! : ink
      const style = getComputedStyle(shape)
      const pattern = deletion ? (style.fill === 'none' ? 'outline' : 'solid')
        : style.backgroundImage === 'none' ? 'solid' : 'striped'
      const color = deletion ? (pattern === 'outline' ? style.stroke : style.fill)
        : pattern === 'striped' ? style.color : style.backgroundColor
      probe.items.push({
        line: Number(marker.dataset.line), endLine: Number(marker.dataset.endLine),
        kind, layer, pattern,
        ...(deletion ? { edge: anchor.dataset.edge as 'top' | 'bottom' } : {}),
        painted: rect.right > visibleLeft && rect.height > 0 && hit === anchor &&
          style.visibility === 'visible' && Number(style.opacity) > 0 &&
          color !== 'none' && color !== 'transparent' && color !== 'rgba(0, 0, 0, 0)',
      })
    }
  }
  return probe
}
