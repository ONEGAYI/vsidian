// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { readingActions } from '../../src/webview/readingContextMenu'
import { createReadingContainer } from '../../src/webview/readingView'
import { VirtualReadingView } from '../../src/webview/readingVirtualView'
import { ReadingTableSelection } from '../../src/webview/readingTableSelection'
import { serializeReadingElement } from '../../src/webview/readingSelectionSerialize'
import type { ActionSet } from '../../src/webview/contextActions'

const cleanup: (() => void)[] = []
afterEach(() => { while (cleanup.length) cleanup.pop()!() })

function fixture(source: string, height = 0) {
  const root = document.body.appendChild(createReadingContainer())
  Object.defineProperty(root, 'clientHeight', { value: height })
  const toggle = vi.fn()
  const reading = new VirtualReadingView(root, { bufferPx: 0, onFoldToggle: toggle })
  const tableSelection = new ReadingTableSelection(root, () => source)
  const services = { copy: vi.fn(), edit: vi.fn(), heading: vi.fn(), block: vi.fn(), find: vi.fn(), documentLink: vi.fn() }
  cleanup.push(() => { reading.dispose(); tableSelection.dispose(); root.remove() })
  reading.setDocument(source)
  function menu(target: Element = root, media: ActionSet | null = null) {
    return readingActions({ root, target, reading, source, services, tableSelection }, media)
  }
  return { menu, root, reading, services, toggle }
}

function action(plan: ActionSet | null, command: string) {
  const item = [plan?.primary, ...plan?.more ?? [], ...plan?.groups?.flat() ?? []].find(a => a?.command === command)
  expect(item?.run, command).toBeTypeOf('function')
  return item!
}

function scope(plan: ActionSet | null, command: string) {
  const read = action(plan, command).scope
  return typeof read === 'function' ? read() : read
}

it('原生反向选区先于链接，打开后换焦仍复制原内容，保留强调但不带菜单 DOM', () => {
  const { root, menu, services } = fixture('before **bold** text\n\n[link](https://example.org)')
  const strong = root.querySelector('strong')!, link = root.querySelector('a')!
  getSelection()!.setBaseAndExtent(link.firstChild!, 2, strong.firstChild!, 1)
  const plan = menu(link, { hit: link, primary: { command: 'openLink', labelKey: 'contextMenu.openLink' } })
  expect(plan?.selected).toBe(true)
  getSelection()!.removeAllRanges()
  action(plan, 'copy').run!()
  expect(services.copy).toHaveBeenCalledWith('old text\n\nli', expect.stringContaining('<strong>old</strong>'))
  action(plan, 'copyMarkdown').run!()
  expect(services.copy).toHaveBeenLastCalledWith(expect.stringContaining('**old** text'))
  action(plan, 'find').run!()
  expect(services.find).toHaveBeenCalledWith('old text\n\nli')
  expect(menu(link, { hit: link })?.hit).toBe(link)
})

it('普通段落按逻辑块复制，已有块 id 不改文档，空白处提供全文命令', () => {
  const source = 'first **bold**\nend\n\n^block-1\n\nnext'
  const { menu, root, services } = fixture(source)
  const plan = menu(root.querySelector('strong')!)
  expect(plan?.hit).toBe(root.querySelector('p'))
  expect(plan?.primary?.labelKey).toBe('contextMenu.copyParagraph')
  action(plan, 'copyMarkdown').run!()
  expect(services.copy).toHaveBeenCalledWith('first **bold**\nend')
  action(plan, 'copyBlockLink').run!()
  expect(services.block).toHaveBeenCalledWith('block-1')
  action(plan, 'copyQuote').run!()
  expect(services.copy).toHaveBeenCalledWith('> first **bold**\n> end')
  const blank = menu()
  action(blank, 'copyDocumentMarkdown').run!()
  expect(services.copy).toHaveBeenLastCalledWith(source)
  action(blank, 'copyDocumentLink').run!()
  expect(services.documentLink).toHaveBeenCalled()
})

it('标题链接取原文，节范围跨子标题止于下一同级；已折叠也可复制、展开', () => {
  const section = '# A **B**\n\nbody\n\n## Sub\n\ninner'
  const { menu, root, reading, services, toggle } = fixture(section + '\n\n# Other')
  const span = { key: 0, level: 1, hideFrom: section.indexOf('\n'), hideTo: section.length + 2 }
  reading.setFoldState([span], new Set())
  const plan = menu(root.querySelector('strong')!)
  expect(plan?.primary?.command).toBe('copyHeadingLink')
  expect(plan?.more?.[0]?.labelKey).toBe('contextMenu.copyHeadingText')
  plan?.more?.[0]?.run?.()
  expect(services.copy).toHaveBeenCalledWith('A B', expect.stringContaining('<strong>B</strong>'))
  expect(scope(plan, 'copySection')).toHaveLength(4)
  action(plan, 'copyHeadingLink').run!()
  expect(services.heading).toHaveBeenCalledWith('A **B**')
  action(plan, 'foldHeading').run!()
  expect(toggle).toHaveBeenCalledWith(0)
  reading.setFoldState([span], new Set([0]))
  const folded = menu(root.querySelector('h1')!)
  expect(scope(folded, 'copySection')).toHaveLength(1)
  action(folded, 'copySection').run!()
  expect(services.copy).toHaveBeenCalledWith(section)
  action(folded, 'unfoldHeading').run!()
  expect(toggle).toHaveBeenCalledTimes(2)
})

it('长代码续片复制完整代码正文与原围栏，普通行不因切片丢失', () => {
  const body = Array.from({ length: 131 }, (_, i) => 'line ' + i).join('\n')
  const fence = '~~~js\n' + body + '\n~~~'
  const { menu, services, root } = fixture('intro\n\n' + fence + '\n\nafter')
  const plan = menu(root.querySelectorAll('pre code')[1]!)
  expect(plan?.primary?.labelKey).toBe('contextMenu.copyCode')
  expect(scope(plan, 'copyMarkdown')).toHaveLength(3)
  action(plan, 'copy').run!()
  expect(services.copy.mock.calls[0]![0]).toBe(body)
  action(plan, 'copyMarkdown').run!()
  expect(services.copy).toHaveBeenLastCalledWith(fence)
})

it('跨回收复制整节：含标题、子标题和折叠内容，不含下一节；预览只取当前挂载块', () => {
  const paragraphs = Array.from({ length: 150 }, (_, i) => 'p' + i)
  const section = ['# A', '## nested', ...paragraphs.map(x => '**' + x + '**')].join('\n\n')
  const { root, menu, reading, services } = fixture(section + '\n\n# Other\n\nnot here', 180)
  const span = { key: 0, level: 1, hideFrom: 3, hideTo: section.length + 2 }
  for (const folded of [false, true]) {
    reading.setFoldState([span], new Set(folded ? [0] : []))
    const plan = menu(root.querySelector('h1')!)
    const mounted = root.querySelectorAll('.vsidian-reading-block').length
    expect(mounted).toBeLessThan(15)
    expect(scope(plan, 'copySectionContent')).toHaveLength(folded ? 1 : mounted)
    action(plan, 'copySectionContent').run!()
    expect(services.copy).toHaveBeenLastCalledWith(['A', 'nested', ...paragraphs].join('\n\n'),
      expect.stringContaining('<strong>p149</strong>'))
    expect(root.querySelectorAll('.vsidian-reading-block')).toHaveLength(mounted)
  }
})

it('列表项、含子项、整表三种范围独立，编辑定位子项', () => {
  const source = '- first\n  - child\n- second'
  const { root, menu, services } = fixture(source)
  const parent = root.querySelector('li')!
  const plan = menu(parent)
  action(plan, 'copy').run!()
  expect(services.copy.mock.calls[0]![0]).toBe('first')
  action(plan, 'copyMarkdown').run!()
  expect(services.copy).toHaveBeenLastCalledWith('- first')
  action(plan, 'copyWithChildren').run!()
  expect(services.copy).toHaveBeenLastCalledWith('- first\n  - child')
  action(plan, 'copyList').run!()
  expect(services.copy).toHaveBeenLastCalledWith(source)
  expect(scope(plan, 'copyList')).toEqual([root.querySelector('ul')])
  action(menu(parent.querySelector('li')!), 'editHere').run!()
  expect(services.edit).toHaveBeenCalledWith(source.indexOf('  - child'))
})

it('Callout 正文和完整源码分开，排除任务控件、头区和内嵌文档', () => {
  const callout = '> [!warning] Caution\n> **text**'
  const { menu, root, services } = fixture('---\na: b\n---\n\n' + callout + '\n\n- [ ] task')
  const plan = menu(root.querySelector('strong')!)
  action(plan, 'copy').run!()
  expect(services.copy).toHaveBeenCalledWith('text', expect.stringContaining('<strong>text</strong>'))
  action(plan, 'copyMarkdown').run!()
  expect(services.copy).toHaveBeenLastCalledWith(callout)
  expect(scope(plan, 'copyMarkdown')).toEqual([root.querySelector('.callout')])
  expect(menu(root.querySelector('.vsidian-reading-frontmatter')!)).toBeNull()
  expect(menu(root.querySelector('input')!)).toBeNull()
  const nested = root.appendChild(document.createElement('div'))
  nested.className = 'vsidian-embed-card'
  expect(menu(nested)).toBeNull()
})

it('全选投影不挂载全文，菜单指针和 Esc 不清选，下一次 Esc 释放，快照仍可复制', () => {
  const source = Array.from({ length: 300 }, (_, i) => 'p' + i).join('\n\n')
  const { menu, root, services, reading } = fixture(source, 180)
  action(menu(), 'selectAll').run!()
  expect(root.querySelectorAll('p').length).toBeLessThan(20)
  const plan = menu(root.querySelector('p')!)
  expect(plan?.selected).toBe(true)
  const button = document.body.appendChild(document.createElement('button'))
  button.dataset.vsidianBodyMenu = 'reading'
  button.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }))
  button.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Escape' }))
  button.remove()
  expect(reading.selectionPaint()).toBeDefined()
  root.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'Escape' }))
  expect(reading.selectionPaint()).toBeUndefined()
  action(plan, 'copyPlain').run!()
  expect(services.copy).toHaveBeenCalledWith(source)
})

it('表格复制单元格内部的安全链接，不嵌套外层 td', () => {
  const { root } = fixture('| h |\n|---|\n| [link][ref] |\n\n[ref]: https://example.org')
  const cell = root.querySelector('td')!
  expect(serializeReadingElement(cell, true)).toEqual({ text: 'link', html: '<a href="https://example.org">link</a>' })
})

it('嵌套 Callout 不复制外层无关段落；嵌套围栏按代码而非引用处理', () => {
  const source = '> before\n>\n> > [!tip] Note\n> > inner\n>\n> after\n\n> ~~~js\n> body\n> ~~~'
  const { root, menu, services } = fixture(source)
  const callout = menu(root.querySelector('.callout-content')!)
  action(callout, 'copyMarkdown').run!()
  expect(services.copy).toHaveBeenCalledWith('> [!tip] Note\n> inner')
  action(menu(root.querySelector('pre')!), 'copy').run!()
  expect(services.copy.mock.calls.at(-1)?.[0]).toBe('body')
})

it('虚拟占位空白不预览整块；从只含闭围栏的尾片也能复制原围栏和已有块链接', () => {
  const body = Array.from({ length: 119 }, (_, i) => 'line' + i).join('\n')
  const fence = '~~~ts\n' + body + '\n~~~'
  const { root, menu, services, reading } = fixture(fence + '\n\n^sample', 200)
  const blank = menu(root.querySelector('.vsidian-reading-spacer')!)
  expect(blank?.hit).toBe(root)
  root.scrollTop = 3000
  reading.updateNow()
  const tail = root.querySelector('[data-vsidian-code-prev-chunk="tail"]')!
  expect(tail.querySelector('code')?.textContent).toBe('')
  const plan = menu(tail)
  action(plan, 'copyMarkdown').run!()
  expect(services.copy).toHaveBeenCalledWith(fence)
  action(plan, 'copyBlockLink').run!()
  expect(services.block).toHaveBeenCalledWith('sample')
})
