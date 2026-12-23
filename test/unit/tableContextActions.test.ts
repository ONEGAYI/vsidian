// @vitest-environment jsdom
import { EditorView } from '@codemirror/view'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { PLAIN_MENU_LINE } from '../../src/shared/contextMenu'
import type { ActionSet, LiveMenuInput, MenuServices } from '../../src/webview/contextActions'
import { liveDecorationsField } from '../../src/webview/liveDecorations'
import { ReadingTableSelection } from '../../src/webview/readingTableSelection'
import { VirtualReadingView } from '../../src/webview/readingVirtualView'
import { liveTableActions, readingTableActions } from '../../src/webview/tableContextActions'
import { tableEditing } from '../../src/webview/tableEditing'
import { selectTableRegion } from '../../src/webview/tableRegionSelection'

const source = '前文\n\n| A | B | C |\n| --- | --- | --- |\n| **one** | a\\|b | 3 |\n| x,"y" | [link](https://example.org) | 6 |\n\n后文'
const selection = '| a\\|b | 3 |\n| --- | --- |\n| [link](https://example.org) | 6 |'
const copy = vi.fn<MenuServices['copy']>()
const services: MenuServices = { copy, edit: vi.fn(), find: vi.fn(), heading: vi.fn(), block: vi.fn(), documentLink: vi.fn() }
const cleanup: (() => void)[] = []
afterEach(() => {
  for (const destroy of cleanup.splice(0)) destroy()
  document.body.replaceChildren()
  document.getSelection()?.removeAllRanges()
  copy.mockClear()
  delete services.exportTable
})

function mountReading(text = source) {
  const root = document.createElement('div')
  root.tabIndex = -1
  document.body.append(root)
  Object.defineProperty(root, 'clientHeight', { value: 500 })
  const reading = new VirtualReadingView(root)
  reading.setDocument(text)
  const tableSelection = new ReadingTableSelection(root, () => text)
  cleanup.push(() => { tableSelection.dispose(); reading.dispose() })
  const cell = (r: number, c: number) => root.querySelector('table')!.rows[r]!.cells[c]!
  const actions = (target: Element = cell(1, 0)) =>
    readingTableActions({ root, target, source: text, reading, tableSelection, services })
  const select = () => {
    root.focus()
    cell(2, 2).dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'mouse' }))
    cell(1, 1).dispatchEvent(new MouseEvent('mousemove', { bubbles: true, buttons: 1 }))
    cell(1, 1).dispatchEvent(new PointerEvent('pointerup', { bubbles: true, pointerType: 'mouse' }))
  }
  return { actions, select, root, cell, clear: tableSelection.clear }
}

function mountLive(text = source) {
  const view = new EditorView({ doc: text, extensions: [liveDecorationsField, tableEditing], parent: document.body })
  cleanup.push(() => view.destroy())
  const pos = text.indexOf('one')
  const snapshot: LiveMenuInput['snapshot'] = {
    pos, zone: 'table', line: PLAIN_MENU_LINE, blockTarget: null, hasSelection: false, renderedSelectionAtOpen: false,
    table: { pos, rowIndex: 1, columnIndex: 0, inHeader: false, rowCount: 3, columnCount: 3, lines: { start: 2, end: 5 },
      quoteDepth: 0, quoteUniform: true, hitQuoteDepth: 0 },
  }
  const actions = () => liveTableActions({ view, snapshot, target: view.contentDOM, services })
  const select = () => selectTableRegion(view, {
    tableFrom: text.indexOf('| A'), rowFrom: 1, rowTo: 2, columnFrom: 1, columnTo: 2,
  })
  return { actions, select, clear: () => selectTableRegion(view, null), view, snapshot }
}

function run(set: ActionSet, command: string, scope: string) {
  const action = [set.primary, ...set.more ?? []].find(item => item?.command === command)!
  expect(action.scope).toBe(scope)
  copy.mockClear()
  action.run!()
  expect(copy).toHaveBeenCalledTimes(1)
  return copy.mock.calls[0]!
}

describe.each([['Reading', mountReading], ['Live', mountLive]] as const)('%s 表格菜单', (_name, mount) => {
  it('另存整表 Markdown 保留列对齐，不套用格区复制的空白分隔行', () => {
    const aligned = source.replace('| --- | --- | --- |', '| :--- | :---: | ---: |')
    const save = services.exportTable = vi.fn()
    const { actions } = mount(aligned)
    const entry = actions()!.groups!.flat().find(item => item.command === 'exportTable')!
    entry.children!.find(item => item.command === 'exportTableMarkdown')!.run!()
    expect(save).toHaveBeenCalledWith('md', aligned.split('\n\n')[1])
  })

  it('独立导出菜单：即使有格区，也只导出右键命中整表，不写剪贴板', () => {
    const { actions, select } = mount()
    expect(actions()?.groups?.flat().some(item => item.command === 'exportTable')).not.toBeTruthy()
    const save = vi.fn()
    services.exportTable = save
    select()
    const set = actions()!
    expect(set.more!.some(item => item.command === 'exportTable')).toBe(false)
    const parent = set.groups!.flat().find(item => item.command === 'exportTable')!
    expect(parent.scope).toBe('table')
    expect(parent.children!.map(item => item.command)).toEqual(['exportCsv', 'exportTsv', 'exportTableMarkdown'])
    expect(save).not.toHaveBeenCalled()
    for (const child of parent.children!) {
      expect(child.scope).toBe('table')
      child.run!()
    }
    expect(save.mock.calls).toEqual([
      ['csv', 'A,B,C\none,a|b,3\n"x,""y""",link,6'],
      ['tsv', 'A\tB\tC\none\ta|b\t3\nx,"y"\tlink\t6'],
      ['md', source.split('\n\n')[1]],
    ])
    expect(copy).not.toHaveBeenCalled()
    expect(run(set, 'copyCsv', 'selection')).toEqual(['a|b,3\nlink,6'])
  })

  it('无格区复制命中单元格；整表的 TSV、CSV、富文本都按格转义并保留表头', () => {
    const set = mount().actions()!
    expect(set.selected).toBe(false)
    expect(set.primary?.command).toBe('copyCell')
    expect(run(set, 'copyCell', 'cell')).toEqual(['one'])
    const plain = 'A\tB\tC\none\ta|b\t3\nx,"y"\tlink\t6'
    expect(run(set, 'copyPlain', 'table')).toEqual([plain])
    expect(run(set, 'copyCsv', 'table')).toEqual(['A,B,C\none,a|b,3\n"x,""y""",link,6'])
    const [text, html] = run(set, 'copyRich', 'table')
    expect(text).toBe(plain)
    const table = new DOMParser().parseFromString(html!, 'text/html').querySelector('table')!
    expect(table.tHead?.rows[0]?.cells).toHaveLength(3)
    expect(table.rows[1]?.cells[0]?.querySelector('strong')?.textContent).toBe('one')
    expect(table.rows[2]?.cells[1]?.textContent).toBe('link')
  })

  it('格区优先且关闭还焦后仍复制原选区；复制当前行列则以右键落点为准', () => {
    const { actions, select, clear } = mount()
    select()
    const set = actions()!
    expect(set.selected).toBe(true)
    expect(set.primary?.command).toBe('copy')
    clear()
    expect(run(set, 'copy', 'selection')).toEqual([selection])
    expect(run(set, 'copyMarkdown', 'selection')).toEqual([selection])
    expect(run(set, 'copyPlain', 'selection')).toEqual(['a|b\t3\nlink\t6'])
    expect(run(set, 'copyCsv', 'selection')).toEqual(['a|b,3\nlink,6'])
    const [, html] = run(set, 'copyRich', 'selection')
    expect(html).not.toContain('one')
    expect(html).not.toContain('<th')
    expect(html).toContain('<a href="https://example.org">link</a>')
    expect(run(set, 'copyCell', 'cell')).toEqual(['one'])
    expect(run(set, 'copyRow', 'row')).toEqual(['one\ta|b\t3'])
    expect(run(set, 'copyColumn', 'column')).toEqual(['A\none\nx,"y"'])
    expect(run(set, 'copyWholeTable', 'table')).toEqual([source.split('\n\n')[1]])
  })
})

it('Reading 纯文本与富文本取实际格内显示，引用式链接不退回未解析源文', () => {
  const { actions } = mountReading('| h | v |\n| --- | --- |\n| [Doc][x] | 3 |\n\n[x]: https://example.org/docs')
  const set = actions()!
  expect(run(set, 'copyCell', 'cell')).toEqual(['Doc'])
  expect(run(set, 'copyRich', 'table')[1]).toContain('<a href="https://example.org/docs">Doc</a>')
})

it('Reading 自绘菜单移焦、点击、复制和第一次 Esc 不清格区，回正文再 Esc 清空', () => {
  const { select, actions, root, cell } = mountReading()
  select()
  cell(1, 0).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }))
  const menu = document.createElement('div')
  menu.dataset.vsidianBodyMenu = 'reading'
  const button = document.createElement('button')
  menu.append(button)
  document.body.append(menu)
  button.focus()
  button.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'mouse' }))
  const setData = vi.fn()
  const event = new Event('copy', { bubbles: true, cancelable: true })
  Object.defineProperty(event, 'clipboardData', { value: { setData } })
  button.dispatchEvent(event)
  expect(setData).toHaveBeenCalledWith('text/plain', selection)
  button.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Escape' }))
  menu.remove()
  root.focus()
  expect(actions()?.selected).toBe(true)
  root.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Escape' }))
  expect(actions()?.selected).toBe(false)
})

it('Reading 引用内表格沿用格源码，缺格补空，代码管道不二次转义，富文本不带控件或事件属性', () => {
  const { actions, cell } = mountReading('> | H | V |\n> | --- | --- |\n> | `a|b` |\n> | x<br>y | <b onclick="bad()">A &amp; B</b> |')
  const set = actions(cell(1, 0).querySelector('code')!)!
  expect(set.hit).toBe(cell(1, 0))
  expect(run(set, 'copyWholeTable', 'table')[0]).toBe('| H | V |\n| --- | --- |\n| `a|b` ||\n| x<br>y | <b onclick="bad()">A &amp; B</b> |')
  expect(run(set, 'copyCsv', 'table')[0]).toBe('H,V\na|b,\n"x\ny",A & B')
  const [, html] = run(set, 'copyRich', 'table')
  expect(html).toContain('x<br>y')
  expect(html).toContain('<td></td>')
  expect(html).not.toMatch(/onclick|vsidian|button/)
})

it('Reading 从 body 打开自绘菜单不等待宿主还焦，真正失焦时仍清框', () => {
  const { actions, select, root, cell } = mountReading()
  select()
  root.addEventListener('contextmenu', event => event.preventDefault())
  cell(1, 0).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }))
  root.blur()
  const menu = document.createElement('button')
  menu.dataset.vsidianBodyMenu = 'reading'
  document.body.append(menu)
  menu.focus()
  expect(actions()?.selected).toBe(true)
  window.dispatchEvent(new Event('blur'))
  expect(actions()?.selected).toBe(false)
})

it('Live 表格负载缺失且无格区时不接管；命中表外仍保留格区复制', () => {
  services.exportTable = vi.fn()
  const { snapshot, actions, select } = mountLive()
  snapshot.table = undefined
  snapshot.zone = 'normal'
  expect(actions()).toBeNull()
  select()
  expect(run(actions()!, 'copy', 'selection')).toEqual([selection])
  expect(actions()?.groups?.flat().some(item => item.command === 'exportTable')).not.toBeTruthy()
  snapshot.renderedSelectionAtOpen = true
  expect(actions()).toBeNull()
})
