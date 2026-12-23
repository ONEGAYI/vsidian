import { chainAt } from '../shared/markdownDoc'
import type { LiveMenuInput, MenuPreviewInput, MenuScope } from './contextActions'
import { liveDecorationsField } from './liveDecorations'

type Box = Pick<DOMRect, 'left' | 'right' | 'top' | 'bottom'>
type GridScope = 'cell' | 'row' | 'column' | 'table'
type PreviewKind = 'hit' | 'scope' | 'insert' | 'danger'

function bounds(elements: readonly Element[]): Box | null {
  let left = Infinity, right = -Infinity, top = Infinity, bottom = -Infinity
  for (const el of elements) {
    const rect = el.getBoundingClientRect()
    if (!rect.width || !rect.height) continue
    left = Math.min(left, rect.left)
    top = Math.min(top, rect.top)
    right = Math.max(right, rect.right)
    bottom = Math.max(bottom, rect.bottom)
  }
  return left < right ? { left, right, top, bottom } : null
}

// Reading 原生格盒横纵对齐；只量首尾格，不扫描整张长表。
function readingGrid(cell: HTMLTableCellElement, scope: GridScope): Box | null {
  const table = cell.closest('table')
  const row = cell.parentElement
  if (!table || !table.rows.length || !row) return null
  if (scope === 'cell') return bounds([cell])
  if (scope === 'row') return bounds([row])
  const first = table.rows[0]!, last = table.rows[table.rows.length - 1]!
  if (scope === 'table') return bounds([first, last])
  const a = first.cells[cell.cellIndex], b = last.cells[cell.cellIndex]
  return a && b ? bounds([a, b]) : null
}

function readingHit(target: Element, root: HTMLElement): Box | null {
  if (target === root || !root.contains(target) || target.matches('.vsidian-reading-spacer')) return null
  const box = bounds([target])
  if (!box || !target.matches('li')) return box
  // 紧凑列表没有独立段落壳；仅「含子项」的显式范围覆盖整个 li。
  const nested = target.querySelector(':scope > :is(ul, ol)')
  const child = nested?.getBoundingClientRect()
  return child?.height ? { ...box, bottom: child.top } : box
}

// CM6 挂载的可能只是表中间几行；按打开时的源行区间过滤，排除旁表和嵌入实例。
function mountedLines({ view }: LiveMenuInput, lines: { start: number; end: number }, selector: string): Element[] {
  return [...view.contentDOM.querySelectorAll(selector)].filter(row => {
    if (row.closest('.cm-content') !== view.contentDOM) return false
    const index = view.state.doc.lineAt(view.posAtDOM(row, 0)).number - 1
    return index >= lines.start && index <= lines.end
  })
}

function liveGrid(live: LiveMenuInput, scope: GridScope): Box | null {
  const table = live.snapshot.table
  if (!table) return null
  const oneRow = scope === 'cell' || scope === 'row'
  const index = live.view.state.doc.lineAt(table.pos).number - 1
  const lines = oneRow ? { start: index, end: index } : table.lines
  const rows = mountedLines(live, lines, '.vsidian-table-grid-row')
  const cells: Element[] = []
  for (const row of rows) {
    const grid = row.querySelectorAll(':scope > .vsidian-table-grid-cell')
    if (scope === 'cell' || scope === 'column') {
      const cell = table.columnIndex !== null && grid[table.columnIndex]
      if (cell) cells.push(cell)
    } else if (grid.length) {
      cells.push(grid[0]!, grid[grid.length - 1]!)
    }
  }
  return bounds(cells)
}

function liveScope(live: LiveMenuInput, command: string): MenuScope | undefined {
  const { snapshot, view } = live
  // 行格式命令沿用 CM 主选区，不以右键所在段落替代光标行。Setext 标题转换
  // 同时改写标题和下划线；直接复用现有语法树，不在 hover 时重新解析全文。
  if (/^(heading(?:[1-6]|None)|bulletList|orderedList|taskList|quote)$/.test(command)) {
    if (snapshot.hasSelection || snapshot.renderedSelectionAtOpen) return 'selection'
    return () => {
      const { doc, selection } = view.state
      const pos = selection.main.from
      const field = view.state.field(liveDecorationsField, false)
      const heading = field && command.startsWith('heading')
        ? chainAt(field.tree, pos).find(node => /^SetextHeading[12]$/.test(node.name)) : undefined
      return mountedLines(live, {
        start: doc.lineAt(heading?.from ?? pos).number - 1,
        end: doc.lineAt(heading?.to ?? pos).number - 1,
      }, '.cm-line')
    }
  }
  switch (command) {
    case 'deleteRow':
    case 'insertRowAbove':
    case 'insertRowBelow':
    case 'selectTableRow': return 'row'
    case 'deleteColumn':
    case 'insertColumnLeft':
    case 'insertColumnRight':
    case 'selectTableColumn': return 'column'
    case 'tableQuoteRemove':
    case 'tableQuoteAdd':
    case 'deleteTable':
    case 'selectWholeTable':
    case 'copyTableMarkdown': return 'table'
    case 'copyBlockLink':
    case 'copyHeadingLink':
    case 'openLink':
    case 'copyLinkAddress':
    case 'copyLinkText':
    case 'footnoteDelete':
    case 'calloutChangeType':
    case 'calloutInsert': return 'hit'
  }
  if (command.startsWith('calloutType:') || (snapshot.graphic && command.startsWith('graphic'))) return 'hit'
  return undefined
}

function liveHit(live: LiveMenuInput, command: string): Element[] {
  const { view, snapshot, target } = live
  const node = view.domAtPos(snapshot.pos).node
  const anchor = node instanceof Element ? node : node.parentElement
  const line = target.closest('.cm-line') ?? anchor?.closest('.cm-line')
  const block = snapshot.blockTarget?.block
  if (block && ['copyBlockLink', 'copyPlain', 'copyRich', 'copyMarkdown', 'copyQuote'].includes(command)) {
    return mountedLines(live, block, '.cm-line')
  }
  if (command.startsWith('callout') || snapshot.callout?.hitTitleLine) {
    const callout = line?.closest('.callout')
    if (callout) return [callout]
  }
  const inline = target.closest('.vsidian-wikilink,.vsidian-link,.vsidian-image,.vsidian-math,.vsidian-graphic-frame,.vsidian-link-icon,.vsidian-footnote-marker,.vsidian-footnote-source')
  if (inline && command !== 'copyHeadingLink') return [inline]
  if (block && !snapshot.line.headingLevel && !snapshot.line.listKind && !snapshot.line.quoted) {
    return mountedLines(live, block, '.cm-line')
  }
  return line ? [line] : []
}

function insertion(box: Box, command: string, header: boolean): Box {
  // planTableEdit：表头上、下插入均落在数据区首行之前。
  if (command === 'insertRowAbove' || command === 'insertRowBelow') {
    const y = command === 'insertRowAbove' && !header ? box.top : box.bottom
    return { ...box, top: y - 1, bottom: y + 1 }
  }
  const x = command === 'insertColumnLeft' ? box.left : box.right
  return { ...box, left: x - 1, right: x + 1 }
}

function clip(box: Box, viewport: Element): Box {
  const rect = viewport.getBoundingClientRect()
  return {
    left: Math.max(0, rect.left, box.left), top: Math.max(0, rect.top, box.top),
    right: Math.min(window.innerWidth, rect.right, box.right),
    bottom: Math.min(window.innerHeight, rect.bottom, box.bottom),
  }
}

function measure(input: MenuPreviewInput, command: string) {
  const { live, selected, target, root } = input
  // Reading 的媒体操作默认只作用于 hit；文档级命令显式传 none。
  const requested = !command || command === 'moreCopy' ? undefined
    : input.scope(command) ?? (live ? liveScope(live, command) : 'hit')
  if (requested === 'selection' || requested === 'none' || (!requested && selected)) return null
  const cell = target.closest('td,th')
  const grid = live ? live.snapshot.table != null : cell === target
  const scope = requested ?? (grid ? 'cell' : 'hit')
  let box: Box | null
  if (typeof scope === 'function') box = bounds(scope().filter(el => root.contains(el)))
  else if (scope === 'hit') box = live ? bounds(liveHit(live, command)) : readingHit(target, root)
  else if (live) box = liveGrid(live, scope)
  else box = cell instanceof HTMLTableCellElement ? readingGrid(cell, scope) : null
  if (!box) return null

  let kind: PreviewKind = requested ? 'scope' : 'hit'
  if (live && /^(deleteRow|deleteColumn|deleteTable|footnoteDelete)$/.test(command)) kind = 'danger'
  if (live && /^(insertRowAbove|insertRowBelow|insertColumnLeft|insertColumnRight)$/.test(command)) {
    kind = 'insert'
    box = insertion(box, command, !!live.snapshot.table?.inHeader)
  }
  // fixed 浮层不继承正文滚动口裁剪；先算插入位置再裁，避免把屏外落点画在视口边上。
  if (!live && cell && typeof scope !== 'function') {
    const table = cell.closest('table')
    // 单行模式由表本身滚动，规划列宽后由外层块滚动。
    if (table && table.scrollWidth > table.clientWidth) box = clip(box, table)
    const wrapper = table?.closest('.vsidian-reading-table')
    if (wrapper) box = clip(box, wrapper)
  }
  if (live) {
    const outer = live.view.dom.parentElement?.closest('.cm-scroller')
    if (outer) box = clip(box, outer)
  }
  const { left, right, top, bottom } = clip(box, live?.view.scrollDOM ?? root)
  if (right <= left || bottom <= top) return null
  return { kind, scope: typeof scope === 'function' ? 'custom' : scope, left, top, width: right - left, height: bottom - top }
}

/** 只在菜单同层绘制，绝不写正文或 CM6 选区。键盘和鼠标以最近一次输入为准。 */
export function mountMenuPreview(input: MenuPreviewInput): () => void {
  const { menu, root, live } = input
  const doc = menu.ownerDocument
  const source = live?.view.state.doc
  let frame = 0
  let command = ''
  let preview: HTMLElement | undefined
  const paint = () => {
    frame = 0
    // 外部同步或嵌入更新可能先于这一帧落地。快照位置只属于打开时的文档。
    const box = menu.isConnected && root.isConnected && live?.view.state.doc === source && measure(input, command)
    if (!box) {
      preview?.remove()
      preview = undefined
      return
    }
    if (!preview || preview.dataset.kind !== box.kind || preview.dataset.scope !== box.scope) {
      preview?.remove()
      preview = doc.createElement('div')
      preview.className = 'vsidian-menu-preview'
      preview.setAttribute('aria-hidden', 'true')
      preview.dataset.kind = box.kind
      preview.dataset.scope = box.scope
      menu.before(preview)
    }
    Object.assign(preview.style, { left: box.left + 'px', top: box.top + 'px',
      width: box.width + 'px', height: box.height + 'px' })
  }
  const schedule = () => { if (!frame) frame = requestAnimationFrame(paint) }
  const update = (event: Event) => {
    const button = event.target instanceof Element && event.type !== 'pointerleave' && event.type !== 'focusout'
      ? event.target.closest<HTMLButtonElement>('button[data-vsidian-command]') : null
    const next = button && !button.disabled ? button.dataset.vsidianCommand ?? '' : ''
    if (next === command) return
    command = next
    schedule()
  }
  const events = ['pointerover', 'pointerleave', 'focusin', 'focusout']
  for (const type of events) menu.addEventListener(type, update)
  // 主编辑器 scrollDOM 与嵌入滚动口都在 contentDOM 外；表格内的横滚则在其内。
  const scroll = (event: Event) => {
    const el = event.target
    if (el instanceof Element && (el.contains(root) || root.contains(el))) schedule()
  }
  doc.addEventListener('scroll', scroll, true)
  window.addEventListener('resize', schedule)
  schedule()
  return () => {
    for (const type of events) menu.removeEventListener(type, update)
    doc.removeEventListener('scroll', scroll, true)
    window.removeEventListener('resize', schedule)
    cancelAnimationFrame(frame)
    preview?.remove()
  }
}
