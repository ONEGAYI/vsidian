import { EditorView } from '@codemirror/view'
import { PLAIN_MENU_LINE } from '../../src/shared/contextMenu'
import type { LiveMenuInput, MenuScope } from '../../src/webview/contextActions'
import { buildMenuDom } from '../../src/webview/contextMenuDom'
import { mountMenuPreview } from '../../src/webview/contextMenuPreview'
import { livePreviewDecorations } from '../../src/webview/liveDecorations'
import { liveCalloutWrap } from '../../src/webview/liveCalloutWrap'
import { splitReadingBlocks } from '../../src/webview/readingBlocks'
import '../../src/webview/main.css'

const doc = 'Intro\n\n| A | B | C |\n| --- | --- | --- |\n| X | Y | Z |\n| a | b | c |\n\n| D | E |\n| --- | --- |\n| f | g |'
const app = document.getElementById('app')!
const readingIcons = ['find', 'editHere', 'foldHeading', 'unfoldHeading']
const commands = ['copyRow', 'copyColumn', 'copyTable', 'deleteRow', 'deleteColumn', 'deleteTable',
  'insertRowAbove', 'insertRowBelow', 'insertColumnLeft', 'insertColumnRight', 'disabled', 'section',
  'copyMarkdown', 'calloutType:note', 'copySubtree', 'copyLinkText', 'heading1', ...readingIcons]
const noop = () => {}
const services = { copy: noop, edit: noop, heading: noop, find: noop, block: noop, documentLink: noop }
let close = noop
let view: EditorView | undefined

function mount(mode: string, selected = false, rowIndex = 1) {
  close()
  view?.destroy()
  view = undefined
  app.replaceChildren()
  let root: HTMLElement
  let target: Element
  let live: LiveMenuInput | undefined
  if (mode === 'list' || mode === 'link') {
    root = document.createElement('div')
    root.className = 'vsidian-view-reading'
    const source = mode === 'link' ? 'See [Guide](guide.md) for details' : '- Main\n  - Sub'
    root.innerHTML = splitReadingBlocks(source).map(block => block.html).join('')
    app.append(root)
    target = root.querySelector(mode === 'link' ? 'a' : 'li')!
  } else if (mode === 'paragraph') {
    view = new EditorView({ parent: app, doc: 'first line\nsecond line', extensions: livePreviewDecorations })
    root = view.dom
    target = root.querySelectorAll('.cm-line')[1]!
    live = { view, target, services,
      snapshot: { zone: 'normal', pos: 13, renderedSelectionAtOpen: false, hasSelection: false,
        blockTarget: { block: { start: 0, end: 1 }, heading: null }, line: PLAIN_MENU_LINE } }
  } else if (mode === 'callout') {
    view = new EditorView({ parent: app, doc: 'Intro\n\n> [!tip] Heading\n> Body\n\nEnd',
      extensions: [livePreviewDecorations, liveCalloutWrap] })
    root = view.dom
    target = root.querySelector('.callout-title')!
    const pos = view.posAtDOM(target, 0)
    live = { view, target, services,
      snapshot: { zone: 'normal', pos, renderedSelectionAtOpen: false, blockTarget: { block: { start: 2, end: 3 }, heading: null },
        line: { ...PLAIN_MENU_LINE, quoted: true }, hasSelection: false,
        callout: { pos, currentType: 'tip', hitTitleLine: true } } }
  } else if (mode === 'live') {
    view = new EditorView({ parent: app, doc, extensions: livePreviewDecorations })
    root = view.dom
    target = root.querySelectorAll('.vsidian-table-grid-row')[rowIndex]!.querySelectorAll('.vsidian-table-grid-cell')[1]!
    const pos = view.posAtDOM(target, 0)
    live = { view, target, services,
      snapshot: { zone: 'table', pos, renderedSelectionAtOpen: false, blockTarget: null,
        hasSelection: false, line: PLAIN_MENU_LINE, table: { pos, columnIndex: 1, rowIndex,
          lines: { start: 2, end: 5 }, rowCount: 3, columnCount: 3, inHeader: rowIndex === 0,
          quoteUniform: true, quoteDepth: 0, hitQuoteDepth: 0 } } }
  } else {
    root = document.createElement('div')
    root.className = 'vsidian-view-reading'
    root.innerHTML = splitReadingBlocks(doc).map(block => block.html).join('')
    app.append(root)
    target = root.querySelectorAll('tr')[rowIndex]!.querySelectorAll('td,th')[1]!
    if (selected) getSelection()!.selectAllChildren(target)
  }
  const menu = buildMenuDom([{ id: 'main', items: commands.map((command, order) => ({
    command, order, id: command, group: 'main', label: command, labelKey: 'contextMenu.copy',
    iconKey: readingIcons.includes(command) ? command : undefined,
    enabled: command !== 'disabled', checked: false, danger: false,
  })) }], { onCommand: noop })
  Object.assign(menu.style, { right: '8px', top: '8px' })
  document.body.append(menu)
  const scopes: Record<string, MenuScope> = { copyRow: 'row', copyColumn: 'column', copyTable: 'table',
    disabled: 'column', section: () => [...root.querySelectorAll('tr')], copyMarkdown: 'hit', copySubtree: () => [target] }
  const dispose = mountMenuPreview({ menu, root: live?.view.contentDOM ?? root, target, selected, live, scope: c => scopes[c] })
  close = () => { dispose(); menu.remove() }
}

Object.assign(window, { mount, unmount: () => close(), selection: () => view?.state.selection.toJSON(),
  replaceDoc: (insert: string) => view!.dispatch({ changes: { from: 0, to: view!.state.doc.length, insert } }) })
