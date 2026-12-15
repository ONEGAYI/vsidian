// 表格感知选区背景层（#484）：修复 grid 表格行内跨视觉行选区高亮贯穿整行。
//
// 问题（诊断见 #484）：CM6 drawSelection 的 rectanglesForRange 在折行编辑器
// 中，凡选区 from/to 分属不同视觉行即走「上下双分支」——上段右边界强制取
// 内容区右缘（rightSide）、下段左边界取内容区左缘（leftSide）、中间补满宽
// 竖带。这种满宽形态符合普通正文惯例（边界采样另由 textRangeMarkers 校正）；但表格 grid 行
// 的「视觉行」是单个单元格内的折行（<br> cell break 或窄列换行），满宽高亮
// 因此横穿列分隔线并越出表格右边框。
//
// 方案：自建一个与 CM6 selectionLayer 同形的背景层接管绘制——非表格行为逐
// 复用 RectangleMarker.forRange（保持正文折行满宽的既有惯例），开放边界按
// 实际行校正，避免 CM6 采样首个挂载行的缩进污染后文；命中表格
// grid 行的选区按 tableCells 语义的格区间分段，每段块的横向边界 clamp 到
// 所属格内容盒。CM6 原生 selectionLayer 经 CSS 隐藏（display:none——其测量
// 与 DOM 维持照常运行，行为零风险，仅不再可见），装配随 multicursorExtensions
// 整组进出（多光标关闭时回到原生 ::selection 路径，不装本层）。
import { EditorSelection, Prec } from '@codemirror/state'
import { Decoration, EditorView, getDrawSelectionConfig, layer, RectangleMarker, ViewPlugin } from '@codemirror/view'
import type { DecorationSet, ViewUpdate } from '@codemirror/view'
import { EmptyTableCellWidget, liveDecorationsField, LIVE_CLASS_NAMES } from './liveDecorations'

/** 自建层块类名（与 CM6 的 cm-selectionBackground 同样式，见 main.css） */
const SELECTION_BLOCK_CLASS = 'vsidian-selection-background'

/** 字符级补绘置于内层，避免不透明行/行内底色遮住下层选区。
 *  与背景矩形层同进退；最高装饰优先级使补绘 span 位于表格格容器内。
 *  CSS 只在有底色的语法元素上落色，普通正文仍由原矩形层绘制。 */
export const selectionTextPaint = Prec.highest(ViewPlugin.fromClass(class {
  decorations: DecorationSet
  constructor(view: EditorView) { this.decorations = this.build(view) }
  update(update: ViewUpdate) {
    if (update.docChanged || update.selectionSet || update.viewportChanged) {
      this.decorations = this.build(update.view)
    }
  }
  build(view: EditorView): DecorationSet {
    const ranges = []
    for (const selected of view.state.selection.ranges) {
      if (selected.empty) continue
      for (const visible of view.visibleRanges) {
        const from = Math.max(selected.from, visible.from)
        const to = Math.min(selected.to, visible.to)
        if (from < to) ranges.push(selectionTextMark.range(from, to))
      }
    }
    return Decoration.set(ranges, true)
  }
}, { decorations: plugin => plugin.decorations }))

const selectionTextMark = Decoration.mark({ class: 'vsidian-selection-text' })

/** 表格感知选区背景层：装配在 drawSelection() 旁边（multicursorExtensions） */
export const tableAwareSelectionLayer = layer({
  above: false,
  markers(view) {
    const markers: Array<RectangleMarker> = []
    for (const range of view.state.selection.ranges) {
      if (range.empty) continue
      for (const marker of rangeMarkers(view, range.from, range.to)) markers.push(marker)
    }
    return markers
  },
  update(update) {
    // 与 CM6 selectionLayer 同条件重算（LayerView 外层另有 geometryChanged
    // 兜底）。configChanged（selectionConfig 重配）在原生层有、此处同样
    // 纳入——drawSelection() 全仓唯一调用点且恒默认装配，当前无重配路径，
    // 条件保留是为与原生层语义完全对齐
    const configChanged = getDrawSelectionConfig(update.startState) !== getDrawSelectionConfig(update.state)
    return update.docChanged || update.selectionSet || update.viewportChanged || configChanged
  },
  class: 'vsidian-selection-layer',
})

/** 选区区间 → 背景块：表格 grid 行走格内 clamp；连续非表格行合并为 run
 * 整段交 CM6——run 内跨行/跨软折行命中 CM6 的跨视觉行双分支，首行延伸到
 * 内容区右缘、中间行满宽、末行起内容区左缘（正文惯例保持）。不能逐行
 * 拆分委托：拆分后每段两端落在同一文档行、永远命中单行分支，跨段落选区
 * 的首/中间行高亮会止于行尾文本（审查轮 1 P1）。grid 行打断 run；分隔行
 * （vsidian-table-delimiter-line）非 grid 行、在两段 grid 行间单独成 run，
 * 画文本宽带——比旧的原生满宽横穿收敛，属 #484 台账内口径。 */
function rangeMarkers(view: EditorView, rawFrom: number, rawTo: number): Array<RectangleMarker> {
  // 视口裁剪与 CM6 rectanglesForRange 同口径：视口外行不产出块，裁掉可
  // 避免万行级大范围选区在每次选区/视口变化时全文档逐行 domAtPos 上溯
  const from = Math.max(rawFrom, view.viewport.from)
  const to = Math.min(rawTo, view.viewport.to)
  if (from >= to) return []
  const out: Array<RectangleMarker> = []
  let runStart: number | null = null
  let pos = from
  while (pos < to) {
    const line = view.state.doc.lineAt(pos)
    const lineEl = lineElement(view, line.from)
    if (lineEl?.classList.contains(LIVE_CLASS_NAMES.tableGridRow)) {
      if (runStart != null) {
        closeRunBeforeGrid(view, out, runStart, line.from)
        runStart = null
      }
      const segStart = Math.max(from, line.from)
      const segEnd = Math.min(to, line.to)
      out.push(...tableLineMarkers(view, lineEl, segStart, segEnd, line.from, line.to))
    } else if (runStart == null) {
      runStart = Math.max(from, line.from)
    }
    if (line.to >= to) break
    pos = line.to + 1
  }
  if (runStart != null) {
    out.push(...textRangeMarkers(view, runStart, to))
  }
  return out
}

/** CM6 的开放边界（跨行时延伸到行两侧的背景边界）使用首个 .cm-line 的
 * padding。保留端点与软折行测量，
 * 只把开放边界改为所在行的样式；中间满宽块按文档行分段，避免不同缩进
 * 共用同一左右界。非空 range 的 RectangleMarker.width 恒为数值。 */
function textRangeMarkers(view: EditorView, from: number, to: number): Array<RectangleMarker> {
  const markers = RectangleMarker.forRange(view, SELECTION_BLOCK_CLASS, EditorSelection.range(from, to))
  const sampled = contentSides(view)
  const start = view.coordsAtPos(from, 1)
  const end = view.coordsAtPos(to, -1)
  const out: Array<RectangleMarker> = []
  for (const marker of markers) {
    const left = marker.left + sampled.base.left
    let right = left + marker.width!
    const top = marker.top + sampled.base.top
    const bottom = top + marker.height
    const openLeft = (!start || top >= start.bottom - 0.5) && Math.abs(left - sampled.left) < 0.5
    const openRight = (!end || bottom <= end.top + 0.5) && Math.abs(right - sampled.right) < 0.5
    // CM6 将负宽截为 0：首行缩进越过短续行终点时，不能从 width 还原
    // 闭合右界。终点所在视觉行改用实际端点，避免覆盖其后的未选文字。
    if (openLeft && !openRight && marker.width === 0 && end &&
        top <= end.top + 0.5 && bottom >= end.bottom - 0.5) right = end.right
    if (!openLeft && !openRight) {
      out.push(marker)
      continue
    }
    let pos = view.elementAtHeight(top - view.documentTop).from
    while (pos <= to) {
      const block = view.lineBlockAt(pos)
      const blockTop = block.top + view.documentTop
      if (blockTop >= bottom) break
      const partTop = Math.max(top, blockTop)
      const partBottom = Math.min(bottom, blockTop + block.height)
      if (partTop < partBottom) {
        const sides = contentSides(view, pos)
        // 满宽/开放段左界取内容盒（padding 生效处，不被负 text-indent 拉回
        // 行盒左缘）：代码卡片行（#191 悬挂缩进）行盒左缘含卡内行号 widget
        // 区，满宽块取行盒左缘会横穿行号区（#484 台账外场景）——满宽语义
        // 只应覆盖文本延续区。普通行无 padding/indent，两式同值行为不变。
        const partLeft = openLeft ? sides.contentLeft : left
        const partRight = openRight ? sides.right : right
        out.push(new RectangleMarker(SELECTION_BLOCK_CLASS,
          partLeft - sampled.base.left, partTop - sampled.base.top,
          Math.max(0, partRight - partLeft), partBottom - partTop))
      }
      pos = view.state.doc.lineAt(block.to).to + 1
    }
  }
  return out
}

/**
 * run 在 grid 行前闭合（审查轮 2）：被 grid 打断的 run 内部**全手动分段**，
 * 不再委托 forRange——委托段的 to 落点在哪一行，哪一行就成为「to 所在行」
 * 而退化为文本宽（首版只补末行时倒数第二行同样退化，被 para-into-grid
 * 场景抓回）。形态对齐原生跨行选区：首行（选区起点所在）从起点延伸到
 * 内容区右缘、起点之后的折行视觉行与其余各行（含衔接 grid 的末行）满宽
 * ——它们都是「选区延续行」。
 *
 * 已知边界（审查轮 3 落档）：选区**终止**于分隔行的路径由循环尾部
 * forRange 画文本宽（台账口径）；分隔行被命中显形揭示且选区**穿越**进
 * grid 行的窄路径按延续行画满宽——两口径不一致属已知边界（单光标常态
 * 下覆盖选区使分隔行保持隐藏、coordsAtPos 为 null 提前返回，不触发）。
 * run 首行不可测提前返回依赖「隐藏行必为分隔行且其后必是 grid 行」的
 * 现状；整块替换 widget（如 Mermaid 图形块）作 run 首行时画满内容宽
 * （原生画 widget 盒宽），属形态超集；延续行同理——行内整块 widget 使
 * 一行分多块时只画首块，同型超集（审查轮 4 落档）。
 */
function closeRunBeforeGrid(
  view: EditorView,
  out: Array<RectangleMarker>,
  runStart: number,
  gridLineFrom: number,
): void {
  const sides = contentSides(view, runStart)
  const piece = (left: number, top: number, right: number, bottom: number) =>
    out.push(new RectangleMarker(
      SELECTION_BLOCK_CLASS,
      left - sides.base.left,
      top - sides.base.top,
      Math.max(0, right - left),
      bottom - top,
    ))
  const first = view.state.doc.lineAt(runStart)
  const startCoords = view.coordsAtPos(runStart, 1)
  if (!startCoords) return
  // BlockInfo.top 是相对文档顶的文档坐标，coordsAtPos/getBoundingClientRect 是
  // 屏幕坐标——经 documentTop 统一到屏幕坐标再比较/拼接（CM6 drawForWidget
  // 的 contentRect.top + block.top 同构），否则随编辑器上方工具栏与滚动整体
  // 错位（审查轮 4：真实 webview documentTop 约 34px，混用使延续行背景上移
  // 一行、起点下方折行补段被抑制）
  const blockTop = (block: { top: number }) => block.top + view.documentTop
  const firstBlock = view.lineBlockAt(runStart)
  const firstBottom = blockTop(firstBlock) + firstBlock.height
  // 起点所在视觉行：从起点到内容区右缘；起点下方同文档行的其余视觉行
  // 满宽（起点在软折行中间时存在——审查轮 3：整块画会在起点下方各行
  // 左侧留 [leftSide, 起点左] 缺口）。左界下限用内容盒（contentLeft），
  // 满宽段不进 #191 悬挂缩进行的行号区（与 textRangeMarkers 同口径）
  piece(Math.max(startCoords.left, sides.contentLeft), startCoords.top, sides.right, startCoords.bottom)
  if (firstBottom > startCoords.bottom + 0.5) {
    piece(sides.contentLeft, startCoords.bottom, sides.right, firstBottom)
  }
  let pos = first.to + 1
  while (pos < gridLineFrom) {
    const line = view.state.doc.lineAt(pos)
    const block = view.lineBlockAt(line.from)
    const top = blockTop(block)
    const lineSides = contentSides(view, line.from)
    piece(lineSides.contentLeft, top, lineSides.right, top + block.height)
    pos = line.to + 1
  }
}

/** 指定行的左右界；不传 pos 时仅用于识别 CM6 首行采样产生的开放边界。
 *  left 含负 text-indent 的拉回（悬挂缩进行的行盒左缘），仅与 CM6 开放
 *  边界采样对齐用于**识别**；contentLeft 是 padding 生效后的内容盒左缘，
 *  满宽/开放段的**绘制**左界取它——悬挂缩进行的行盒左缘含卡内行号等
 *  非文本 widget 区，不参与满宽（普通行无 padding/indent，两式同值）。 */
function contentSides(view: EditorView, pos?: number): { left: number; contentLeft: number; right: number; base: { left: number; top: number } } {
  const contentRect = view.contentDOM.getBoundingClientRect()
  const lineElt = pos === undefined ? view.contentDOM.querySelector('.cm-line') : lineElement(view, pos)
  const win = view.dom.ownerDocument.defaultView
  const style = lineElt && win ? win.getComputedStyle(lineElt) : null
  const pad = (v: string | undefined) => (style ? Number.parseInt(v ?? '', 10) || 0 : 0)
  const padding = pad(style?.paddingLeft)
  return {
    left: contentRect.left + padding + Math.min(0, pad(style?.textIndent)),
    contentLeft: contentRect.left + padding,
    right: contentRect.right - pad(style?.paddingRight),
    base: layerBase(view),
  }
}

/** 位置所在 .cm-line 元素（不可得时 null） */
function lineElement(view: EditorView, pos: number): HTMLElement | null {
  const at = view.domAtPos(pos)
  let el = at.node instanceof HTMLElement ? at.node : at.node.parentElement
  while (el && !el.classList.contains('cm-line')) el = el.parentElement
  return el
}

/**
 * 表格 grid 行内选区分段绘制：格区间来自 liveDecorations 的格装饰
 * （tableCells 的 GFM 语义拆分，\| 与行内代码内管道不切格）——非空格走
 * mark 装饰、零宽空格走 EmptyTableCellWidget（spec 无 class），两类都要
 * 收集：空格格区间零宽天然不产段，但缺席会使 cells 与 DOM 格元素索引
 * 错位（其后每格高亮左移一列）；每段块的横向边界 clamp 到所属格元素盒。
 * 一行未产出任何段时（格收集为空或全零宽区间无交）回退 CM6 整行段——
 * 原生层已被隐藏，不回退会使该行选区背景完全消失。
 */
function tableLineMarkers(
  view: EditorView,
  lineEl: HTMLElement,
  from: number,
  to: number,
  lineFrom: number,
  lineTo: number,
): Array<RectangleMarker> {
  const field = view.state.field(liveDecorationsField, false)
  if (!field) return []
  const cells: Array<[number, number]> = []
  field.decos.between(lineFrom, lineTo, (f, t, deco) => {
    const spec = deco.spec as { class?: string; widget?: unknown }
    const isCellMark = typeof spec.class === 'string' && spec.class.split(' ').includes(LIVE_CLASS_NAMES.tableGridCell)
    const isEmptyCell = spec.widget instanceof EmptyTableCellWidget
    if (isCellMark || isEmptyCell) {
      cells.push([f, t])
    }
  })
  const cellEls = lineEl.querySelectorAll<HTMLElement>(':scope > .vsidian-table-grid-cell')
  const base = layerBase(view)
  const out: Array<RectangleMarker> = []
  cells.forEach(([cFrom, cTo], index) => {
    const segStart = Math.max(from, cFrom)
    const segEnd = Math.min(to, cTo)
    if (segStart >= segEnd) return
    const cellEl = cellEls[index]
    if (!cellEl) return
    const borderBox = cellEl.getBoundingClientRect()
    if (borderBox.width === 0 && borderBox.height === 0) return
    out.push(...cellMarkers(view, segStart, segEnd, cellContentBox(view, cellEl, borderBox), base))
  })
  if (out.length === 0) {
    // 未产出任何段（格收集为空或全零宽区间无交）：回退 CM6 整行段，防止
    // 原生层已隐藏的形态下选区背景整行消失
    return textRangeMarkers(view, from, to)
  }
  return out
}

/**
 * 格内容盒的横向边界（屏幕坐标）：border box 扣边框与内边距。选区高亮的
 * 跨视觉行延续带只应铺内容盒——格内留白不计入文本行宽。
 *
 * getBoundingClientRect 返回缩放后的屏幕坐标，而计算样式的边框/内边距是
 * CSS 像素（未缩放）；须按 view.scaleX 换算（与 layerBase 的滚动换算同
 * 口径，CM6 的 scaleX 即 rect.width / offsetWidth）。
 */
function cellContentBox(view: EditorView, cellEl: HTMLElement, box: DOMRect): { left: number; right: number } {
  const win = cellEl.ownerDocument.defaultView
  const style = win ? win.getComputedStyle(cellEl) : null
  const px = (v: string | undefined) => Number.parseFloat(v ?? '') || 0
  const insetLeft = (px(style?.borderLeftWidth) + px(style?.paddingLeft)) * view.scaleX
  const insetRight = (px(style?.borderRightWidth) + px(style?.paddingRight)) * view.scaleX
  return { left: box.left + insetLeft, right: box.right - insetRight }
}

/**
 * 单元格内子区间的块：同视觉行单块；跨视觉行（格内 <br>/窄列折行）时
 * 首段右界与末段左界 clamp 到格**内容盒**、中间满容盒带——与 CM6 在正文
 * 折行中的三段形态同构，只是边界从内容区改为格内容盒。
 *
 * 内容盒而非 border box：格有 `padding: 4px calc(10px + 1ch)` 与 1px 边框，
 * 它们不属于文本行盒（原生 Selection 的行盒宽也只等于内容盒）。取
 * getBoundingClientRect 的 border box 会让首/末段与中间满宽带吃进左右
 * 留白，格内两条 padding 整列披上选中底色（用户报障）。
 */
function cellMarkers(
  view: EditorView,
  from: number,
  to: number,
  box: { left: number; right: number },
  base: { left: number; top: number },
): Array<RectangleMarker> {
  const start = view.coordsAtPos(from, 1)
  const end = view.coordsAtPos(to, -1)
  if (!start || !end) return []
  const sameVisualLine = start.top < end.bottom && end.top < start.bottom
  const piece = (left: number, top: number, right: number, bottom: number) =>
    new RectangleMarker(SELECTION_BLOCK_CLASS, left - base.left, top - base.top, Math.max(0, right - left), bottom - top)
  if (sameVisualLine) {
    return [piece(Math.min(start.left, end.left), Math.min(start.top, end.top), Math.max(start.right, end.right), Math.max(start.bottom, end.bottom))]
  }
  const out = [piece(start.left, start.top, box.right, start.bottom)]
  if (end.top > start.bottom + 0.5) {
    out.push(piece(box.left, start.bottom, box.right, end.top))
  }
  out.push(piece(box.left, end.top, end.right, end.bottom))
  return out
}

/** 层坐标基点（与 CM6 RectangleMarker.forRange 的 getBase 同构，仅 LTR
 * 分支——VSCode webview 编辑器未设 RTL 文本方向；引入 RTL 支持时须补
 * right 锚点分支，与 CM6 getBase 对齐）。注意**整层均为 LTR-only**：
 * cellMarkers 的跨视觉行三段（首段右伸/末段左伸）与 closeRunBeforeGrid
 * 的首段右伸在 RTL 下方向相反，只补本函数锚点不等于 RTL 可用 */
function layerBase(view: EditorView): { left: number; top: number } {
  const rect = view.scrollDOM.getBoundingClientRect()
  return {
    left: rect.left - view.scrollDOM.scrollLeft * view.scaleX,
    top: rect.top - view.scrollDOM.scrollTop * view.scaleY,
  }
}
