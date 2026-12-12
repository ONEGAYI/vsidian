// 拖选期间静止光标滚屏跟随选区的真实浏览器回归夹具：装配生产
// WebviewSyncController（Live 与 Reading 双模式共用），暴露坐标、选区、
// 表格格区、绘制层与出站消息读数；输入完全由真实鼠标按键与滚轮驱动。
import 'katex/dist/katex.min.css'
import { TextRefView } from '../../src/webview/textRefView'
import { EditorView, keymap } from '@codemirror/view'
import { defaultKeymap } from '@codemirror/commands'
import { WebviewSyncController } from '../../src/webview/syncController'
import { tableRegionField } from '../../src/webview/tableRegionSelection'
import { TABLE_REGION_CLASSES } from '../../src/webview/tableRegion'
import { LIVE_HTML_CLASS_NAMES } from '../../src/webview/liveHtml'
import '../../src/webview/main.css'

const hostMessages: unknown[] = []
const controller = new WebviewSyncController({
  postMessage(message) {
    hostMessages.push(message)
  },
  getState() {
    return undefined
  },
  setState() {},
})
controller.mount(document.getElementById('app')!, [keymap.of(defaultKeymap)])

function editorView(): EditorView {
  return EditorView.findFromDOM(document.querySelector('.cm-editor')!)!
}

Object.assign(window, {
  controller,
  mountText(scroll: HTMLElement, text: string) {
    const content = scroll.appendChild(document.createElement('div'))
    const v = new TextRefView(content, scroll)
    v.setDocument({ text, font: {}, lineNumbers: true, languageId: 'ts', hasWindow: true,
      beginLine: 501, endLine: 500 + text.split('\n').length, locateLine: 501 })
    return v
  },
  initDoc(text: string, mode: 'live' | 'reading' = 'live') {
    hostMessages.length = 0
    controller.handleHostMessage({
      kind: 'init',
      sessionId: 'drag-scroll',
      docUri: 'file:///drag-scroll.md',
      version: 1,
      text,
      viewMode: mode,
    })
  },
  selectRange(anchor: number, head: number) {
    editorView().dispatch({ selection: { anchor, head } })
  },
  setScrollTop(top: number) {
    const view = editorView()
    view.scrollDOM.scrollTop = top
  },
  readEditor() {
    const view = editorView()
    const main = view.state.selection.main
    const region = view.state.field(tableRegionField, false) ?? null
    const selectionBlocks = [...document.querySelectorAll<HTMLElement>(
      '.cm-selectionLayer .cm-selectionBackground, .vsidian-selection-layer .vsidian-selection-background',
    )].filter((el) => el.getClientRects().length > 0)
    const regionCells = [...document.querySelectorAll<HTMLElement>(`.${TABLE_REGION_CLASSES.tableRegionCell}`)]
      .filter((el) => el.getClientRects().length > 0)
    return {
      anchor: main.anchor,
      head: main.head,
      from: main.from,
      to: main.to,
      selectedText: view.state.sliceDoc(main.from, main.to),
      ranges: view.state.selection.ranges.map((r) => ({ anchor: r.anchor, head: r.head, from: r.from, to: r.to })),
      scrollTop: view.scrollDOM.scrollTop,
      scrollLeft: view.scrollDOM.scrollLeft,
      viewportFrom: view.viewport.from,
      viewportTo: view.viewport.to,
      tableRegion: region,
      paintedSelectionCount: selectionBlocks.length,
      paintedTableRegionCellCount: regionCells.length,
    }
  },
  posCoords(offset: number) {
    const view = editorView()
    const rect = view.coordsAtPos(offset, 1) ?? view.coordsAtPos(offset)
    if (!rect) return null
    return { x: rect.left + 2, y: (rect.top + rect.bottom) / 2 }
  },
  lineAtCoords(x: number, y: number) {
    const view = editorView()
    const pos = view.posAtCoords({ x, y }, false)
    const line = view.state.doc.lineAt(pos)
    return { pos, lineNumber: line.number, lineText: line.text }
  },
  tableCellCoords(rowIndex: number, colIndex: number) {
    const rows = document.querySelectorAll<HTMLElement>('.vsidian-table-grid-row')
    const row = rows[rowIndex]
    const cell = row?.querySelectorAll<HTMLElement>(':scope > .vsidian-table-grid-cell')[colIndex]
    if (!cell) return null
    const rect = cell.getBoundingClientRect()
    return { x: rect.left + Math.min(20, rect.width / 2), y: rect.top + rect.height / 2 }
  },
  readReading() {
    const container = document.querySelector<HTMLElement>('.vsidian-view-reading')!
    const sel = document.getSelection()
    const regionCells = [...container.querySelectorAll<HTMLElement>(`.${TABLE_REGION_CLASSES.tableRegionCell}`)]
      .filter((el) => el.getClientRects().length > 0)
    return {
      scrollTop: container.scrollTop,
      text: sel ? sel.toString() : '',
      isCollapsed: sel ? sel.isCollapsed : true,
      regionCellCount: regionCells.length,
    }
  },
  readingBlockCoords(index: number) {
    const blocks = document.querySelectorAll<HTMLElement>('.vsidian-view-reading .vsidian-reading-block')
    const el = blocks[index]
    if (!el) return null
    const rect = el.getBoundingClientRect()
    return { x: rect.left + 24, y: rect.top + rect.height / 2 }
  },
  readingTableCellCoords(rowIndex: number, colIndex: number) {
    const table = document.querySelector<HTMLTableElement>('.vsidian-view-reading table')
    const cell = table?.rows[rowIndex]?.cells[colIndex]
    if (!cell) return null
    const rect = cell.getBoundingClientRect()
    return { x: rect.left + Math.min(20, rect.width / 2), y: rect.top + rect.height / 2 }
  },
  readingLinkCoords() {
    const link = document.querySelector<HTMLElement>('.vsidian-view-reading a[href]')
    if (!link) return null
    const rect = link.getBoundingClientRect()
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
  },
  liveHtmlLinkCoords() {
    const link = document.querySelector<HTMLElement>(`.${LIVE_HTML_CLASS_NAMES.host} a[href]`)
    if (!link) return null
    const rect = link.getBoundingClientRect()
    return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
  },
  selectReadingParagraph(index: number) {
    const blocks = document.querySelectorAll<HTMLElement>('.vsidian-view-reading .vsidian-reading-block')
    const el = blocks[index]
    if (!el) return null
    const range = document.createRange()
    range.selectNodeContents(el)
    const sel = document.getSelection()!
    sel.removeAllRanges()
    sel.addRange(range)
    const rect = range.getBoundingClientRect()
    return { text: sel.toString(), x: rect.left + Math.min(30, rect.width / 2), y: rect.top + rect.height / 2 }
  },
  readHostMessages() {
    return hostMessages
  },
})
