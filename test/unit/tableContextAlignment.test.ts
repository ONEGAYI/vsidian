// @vitest-environment jsdom
import { Compartment, EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { afterEach, expect, it, vi } from 'vitest'
import { PLAIN_MENU_LINE } from '../../src/shared/contextMenu'
import { renderActions, type LiveMenuInput } from '../../src/webview/contextActions'
import { liveDecorationsField, tableContainerRenderFacet } from '../../src/webview/liveDecorations'
import { liveColumnAlignment } from '../../src/webview/tableContextAlignment'
import { tableEditing } from '../../src/webview/tableEditing'
import { selectTableRegion, tableRegionField } from '../../src/webview/tableRegionSelection'

const doc = 'before\n\n> A | B | C\n> :--- |  -----:   | :---:\n> red | blue | green\n\nafter'
const views: EditorView[] = []
afterEach(() => {
  for (const view of views.splice(0)) view.destroy()
  document.body.replaceChildren()
})

function mount() {
  const settings = new Compartment()
  const write = vi.fn()
  const view = new EditorView({ doc, parent: document.body, extensions: [
    liveDecorationsField, tableEditing, settings.of([]),
    EditorView.updateListener.of(update => { if (update.docChanged) write(update.transactions.length) }),
  ] })
  views.push(view)
  const pos = doc.indexOf('blue')
  const input: LiveMenuInput = {
    editable: true, view, target: view.contentDOM, services: {
      copy: vi.fn(), edit: vi.fn(), find: vi.fn(), heading: vi.fn(), block: vi.fn(), documentLink: vi.fn(),
    },
    snapshot: { pos, zone: 'table', line: PLAIN_MENU_LINE, blockTarget: null, hasSelection: false,
      renderedSelectionAtOpen: false, table: { pos, rowIndex: 1, columnIndex: 1, inHeader: false,
        rowCount: 2, columnCount: 3, lines: { start: 2, end: 4 }, quoteDepth: 1, quoteUniform: true, hitQuoteDepth: 1 } },
  }
  const align = () => liveColumnAlignment(input)
  const command = (id: string) => align()!.children!.find(child => child.command === id)!.run!
  return { view, write, settings, input, align, command }
}

it('仅命中列可对齐，展示当前值，单次写回只改分隔格且保留格区与空白', () => {
  const { align, command, view, write } = mount()
  const region = { tableFrom: doc.indexOf('> A'), rowFrom: 1, rowTo: 1, columnFrom: 0, columnTo: 2 }
  selectTableRegion(view, region)
  const parent = align()!
  expect(parent.command).toBe('columnAlignment')
  expect(parent.children!.every(item => item.scope === 'column')).toBe(true)
  expect(renderActions({ groups: [[parent]] })[0]!.items[0]!.children!.filter(item => item.checked)
    .map(item => item.command)).toEqual(['alignColumnRight'])
  command('alignColumnRight')()
  expect(write).not.toHaveBeenCalled()
  for (const [id, mark] of [['Left', ':-----'], ['Center', ':-----:'], ['Default', '-----'], ['Right', '-----:']]) {
    write.mockClear()
    command('alignColumn' + id)()
    expect(write.mock.calls).toEqual([[1]])
    expect(view.state.doc.toString()).toBe(doc.replace('-----:', mark))
    expect(view.state.field(tableRegionField)).toEqual(region)
    expect(view.state.doc.sliceString(view.state.selection.main.head, view.state.selection.main.head + 3)).toBe('red')
  }
})

it.each(['host', 'readOnly', 'editable', 'fallback', 'composition'])('开菜单后转为 %s 状态禁止写回和再派发', mode => {
  const { input, align, command, settings, view, write } = mount()
  const run = command('alignColumnCenter')
  if (mode === 'host') input.editable = false
  else if (mode === 'composition') Object.defineProperty(view, 'compositionStarted', { value: true })
  else view.dispatch({ effects: settings.reconfigure(mode === 'readOnly' ? EditorState.readOnly.of(true)
    : mode === 'editable' ? EditorView.editable.of(false) : tableContainerRenderFacet.of(false)) })
  expect(align()).toBeNull()
  run()
  expect(write).not.toHaveBeenCalled()
})

it('命中列与位置不符、文档换版均不写回', () => {
  const { view, input, align, command, write } = mount()
  const hit = input.snapshot.table!
  hit.columnIndex = 0
  expect(align()).toBeNull()
  hit.columnIndex = 1
  const run = command('alignColumnCenter')
  view.dispatch({ changes: { from: doc.length, insert: '!' } })
  write.mockClear()
  run()
  expect(write).not.toHaveBeenCalled()
})
