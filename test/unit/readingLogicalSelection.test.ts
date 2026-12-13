// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest'
import { createReadingContainer, createReadingBlockElement } from '../../src/webview/readingView'
import { VirtualReadingView } from '../../src/webview/readingVirtualView'
import { ReadingDragScrollSelection } from '../../src/webview/readingDragScrollSelection'
import { decorateReadingCodeCard, refreshNestedPlainFences, syncNestedReadingCodeCardWrappers } from '../../src/webview/readingCodeCard'
import { splitReadingBlocks } from '../../src/webview/readingBlocks'
import { readingOffset, readingCaret, serializeReadingSelection } from '../../src/webview/readingSelectionSerialize'

const root = createReadingContainer()
afterEach(() => { root.remove(); root.scrollTop = 0 })

it('同一 EOF 的脚注分片选区只复制起止两片之间的正文', () => {
  const text = Array.from({ length: 98 }, (_, n) => '段^[注释' + (n + 1) + ']').join('\n\n')
  const pages = splitReadingBlocks(text).filter(block => block.footnotePage)
  const parts = pages.slice(1, 3).map(block => createReadingBlockElement(block, text))
  const start = Number(parts[0]!.dataset.vsidianFootnoteKey)
  const end = Number(parts[1]!.dataset.vsidianFootnoteKey)
  const copy = serializeReadingSelection(pages, { srcStart: start, offset: 0 }, { srcStart: end, offset: 3 })
  const first = pages[1]!.footnotePage!.first
  expect(copy.text.startsWith('注释' + first)).toBe(true)
  expect(copy.text.endsWith(('注释' + pages[2]!.footnotePage!.first).slice(0, 3))).toBe(true)
  expect(copy.text.match(/注释/g)).toHaveLength(pages[1]!.footnotePage!.rows + 1)
})

it('实际渲染端点往返：实体、代理对、元素边界、强调和链接', () => {
  const source = 'a&amp;😀**bold** [link](https://example.org/)'
  const blocks = splitReadingBlocks(source)
  const el = createReadingBlockElement(blocks[0], source)
  const strong = el.querySelector('strong')!
  const link = el.querySelector('a')!
  expect(readingOffset(el, { node: strong.firstChild!, offset: 2 })).toBe(6)
  expect(readingOffset(el, { node: el.querySelector('p')!, offset: 1 })).toBe(4)
  expect(readingCaret(el, 11)).toEqual({ node: link.firstChild, offset: 2 })
  const result = serializeReadingSelection(blocks, { srcStart: 0, offset: 1 }, { srcStart: 0, offset: 11 })
  expect(result.text).toBe('&😀bold li')
  expect(result.html).toBe('<p>&amp;😀<strong>bold</strong> <a href="https://example.org/">li</a></p>')
})

it('表格仅裁选中格内字符，跨分片围栏只拼一个代码体，原子节点不解析或启动资源', () => {
  const lines = Array.from({ length: 129 }, (_, i) => 'L' + i + ' <&>')
  const source = ['| abc | def |', '| --- | --- |', '| ghi | jkl |', '', '```ts', ...lines, '```',
    '', '![[Note|alias]]', '', '![ALT](x.png) $x^2$', '', '```mermaid', 'graph TD', '```', '', 'finish'].join('\n')
  const blocks = splitReadingBlocks(source)
  const copy = serializeReadingSelection(blocks, { srcStart: 0, offset: 5 }, { srcStart: blocks.at(-1)!.start, offset: 3 })
  expect(copy.text).toBe(['ef\nghi\tjkl', lines.join('\n'), '![[Note|alias]]', 'ALT x^2', '[mermaid]', 'fin'].join('\n\n'))
  expect(copy.html).not.toMatch(/<img|katex|svg|script|abc|graph TD/)
  expect(copy.html).toContain('<th>ef</th>')
  expect(copy.html.match(/<pre>/g)).toHaveLength(1)
  const code = blocks.filter(b => b.kind === 'code-block')
  const part = serializeReadingSelection(blocks, { srcStart: code[0].start, offset: 2 }, { srcStart: code[1].start, offset: 3 })
  expect(part.text).toBe(lines.slice(0, 59).join('\n').slice(2) + '\nL59')
})

it('分片代码的实际行和 token 边界计入换行，排除标题、操作按钮和闭围栏空片', () => {
  const body = Array.from({ length: 119 }, (_, i) => 'const x = ' + i).join('\n')
  const source = '```ts\n' + body + '\n```\n\nafter'
  const blocks = splitReadingBlocks(source)
  const el = createReadingBlockElement(blocks[0], source)
  decorateReadingCodeCard(el, { config: { card: true, copyButton: true, highlight: true },
    folded: false, onCopy() {}, onFoldToggle() {} })
  const row = el.querySelectorAll('.vsidian-reading-code-line')[1]
  const first = document.createTreeWalker(row, NodeFilter.SHOW_TEXT).nextNode()!
  expect(readingOffset(el, { node: first, offset: 2 })).toBe(body.indexOf('\n') + 3)
  expect(readingCaret(el, body.indexOf('\n') + 3)).toEqual({ node: first, offset: 2 })
  expect(serializeReadingSelection(blocks, { srcStart: 0, offset: 0 },
    { srcStart: blocks.at(-1)!.start, offset: 3 }).text).toBe(body + '\n\naft')
})

it('同一渲染序列中任务框、软硬换行、混排卡和行内公式在端点往返时不计入 UI', () => {
  const source = '- [ ] item ![[N]] $x$ **tail**  \n  next'
  const blocks = splitReadingBlocks(source)
  const el = createReadingBlockElement(blocks[0], source)
  el.querySelector('[data-vsidian-embed-inner]')!.innerHTML = '<div class="vsidian-embed-card">UI</div>'
  const node = el.querySelector('strong')!.firstChild!
  const offset = readingOffset(el, { node, offset: 2 })!
  expect(readingCaret(el, offset)).toEqual({ node, offset: 2 })
  const data = serializeReadingSelection(blocks, { srcStart: 0, offset }, { srcStart: 0, offset: Infinity })
  expect(data.text).toBe('il\nnext')
  expect(data.html).toBe('<ul><li><strong>il</strong><br>next</li></ul>')
})

it('折叠的 callout 正文和收起代码不输出；不输出原生 HTML 的隐藏节点或危险属性', () => {
  const blocks = splitReadingBlocks('> [!note]- Title\n> secret\n\n```\nHIDDEN\n```\n\nlast')
  const copy = serializeReadingSelection(blocks, { srcStart: 0, offset: 0 }, { srcStart: blocks.at(-1)!.start, offset: 4 },
    { callouts: new Set([0]), hidden: b => b.kind === 'code-block' })
  expect(copy.text).toContain('Title')
  expect(copy.html).not.toMatch(/secret|HIDDEN/)
  const html = serializeReadingSelection([{ kind: 'html', start: 0, end: 10,
    html: '<details><summary>ok</summary>hidden</details><a href="javascript:x" onclick="y()">link</a>' }],
  { srcStart: 0, offset: 0 }, { srcStart: 0, offset: 100 })
  expect(html.html).not.toMatch(/hidden|javascript|onclick/)
})

it('选择整个挂载容器时跨过 spacer 解释两个边界，不把回收后的容器位置当原始锚点', () => {
  document.body.append(root)
  Object.defineProperty(root, 'clientHeight', { value: 200, configurable: true })
  const view = new VirtualReadingView(root, { bufferPx: 0 })
  try {
    view.setDocument(Array.from({ length: 200 }, (_, i) => 'part' + i).join('\n\n'))
    const expected = [...root.querySelectorAll('p')].map(p => p.textContent).join('\n\n')
    document.getSelection()!.setBaseAndExtent(root, 0, root, root.childNodes.length)
    root.scrollTop = 2300
    view.updateNow()
    const event = new Event('copy', { bubbles: true, cancelable: true })
    const data = new Map<string, string>()
    Object.defineProperty(event, 'clipboardData', { value: { setData: data.set.bind(data) } })
    root.dispatchEvent(event)
    expect(data.get('text/plain')).toBe(expected)
  } finally { view.dispose() }
})

it('长围栏分片边界上的空行原样保留', () => {
  const lines = Array.from({ length: 121 }, (_, i) => i === 58 || i === 120 ? '' : 'L' + i)
  const blocks = splitReadingBlocks('```ts\n' + lines.join('\n') + '\n```\n\ntail')
  expect(serializeReadingSelection(blocks, { srcStart: 0, offset: 0 },
    { srcStart: blocks.at(-1)!.start, offset: 4 }).text).toBe(lines.join('\n') + '\n\ntail')
})

it('从主文扫入嵌入卡后松手才回收，终点吸附引用边界，不复制卡内文字；从卡内起选不接管', () => {
  document.body.append(root)
  Object.defineProperty(root, 'clientHeight', { value: 200, configurable: true })
  const view = new VirtualReadingView(root, { bufferPx: 0, onBlockMounted(el) {
    if (el.dataset.vsidianEmbedInner) el.innerHTML = '<div class="vsidian-embed-card"><span>Private</span></div>'
  } })
  try {
    view.setDocument('first\n\n![[B]]\n\n' + 'next\n\n'.repeat(100))
    const select = (inner: boolean) => {
      root.scrollTop = 0
      view.updateNow()
      const card = root.querySelector('.vsidian-embed-card span')!.firstChild!
      document.getSelection()!.setBaseAndExtent(inner ? card : root.querySelector('p')!.firstChild!, 1, card, 3)
      root.scrollTop = 1800
      view.updateNow()
    }
    select(true)
    expect(view.selectionPaint()).toBeUndefined()
    select(false)
    const event = new Event('copy', { bubbles: true, cancelable: true })
    const data = new Map<string, string>()
    Object.defineProperty(event, 'clipboardData', { value: { setData: data.set.bind(data) } })
    root.dispatchEvent(event)
    expect(data.get('text/plain')).toBe('irst\n\n![[B]]')
  } finally { view.dispose() }
})

it('反向短选松手后仅 focus 块回收，在首个卸载钩子之前交接，折叠/重建/销毁均清空', () => {
  document.body.append(root)
  Object.defineProperty(root, 'clientHeight', { value: 200, configurable: true })
  let probe: boolean | undefined
  const view = new VirtualReadingView(root, { bufferPx: 0, onBlockUnmounted() {
    probe ??= !!view.selectionPaint()
  } })
  const source = Array.from({ length: 200 }, (_, i) => 'part' + i).join('\n\n')
  function handoff() {
    root.scrollTop = 0
    view.updateNow()
    const p = root.querySelectorAll('p')
    document.getSelection()!.setBaseAndExtent(p[5].firstChild!, 2, p[0].firstChild!, 1)
    root.scrollTop = 90
    view.updateNow()
    expect(p[0].isConnected).toBe(false)
    expect(p[5].isConnected).toBe(true)
    expect(view.selectionPaint()).toBeDefined()
  }
  try {
    view.setDocument(source)
    handoff()
    expect(probe).toBe(true)
    view.setFoldState([], new Set())
    expect(view.selectionPaint()).toBeDefined()
    view.setDocument(source)
    expect(view.selectionPaint()).toBeUndefined()
    handoff()
    view.setFoldState([{ key: 0, level: 1, hideFrom: 5, hideTo: 20 }], new Set([0]))
    expect(view.selectionPaint()).toBeUndefined()
    view.setFoldState([], new Set())
    handoff()
  } finally { view.dispose() }
  expect(view.selectionPaint()).toBeUndefined()
})

it('选区终点恰停在代码块开头或起于代码块末尾时，不拼出多余空代码块和空行', () => {
  const source = 'before\n\n```ts\nconst a = 1\n```\n\nafter'
  const blocks = splitReadingBlocks(source)
  const codeBlock = blocks.find(b => b.kind === 'code-block')!
  const endAtCodeStart = serializeReadingSelection(blocks, { srcStart: 0, offset: 0 }, { srcStart: codeBlock.start, offset: 0 })
  expect(endAtCodeStart.text).toBe('before')
  expect(endAtCodeStart.html).toBe('<p>before</p>')
  const startAtCodeEnd = serializeReadingSelection(
    blocks,
    { srcStart: codeBlock.start, offset: 'const a = 1'.length },
    { srcStart: blocks.at(-1)!.start, offset: 5 },
  )
  expect(startAtCodeEnd.text).toBe('after')
  expect(startAtCodeEnd.html).toBe('<p>after</p>')
})

it('表格矩形格区活跃期间发生回收时，不劫持原生表内选区为线性逻辑选区', () => {
  document.body.append(root)
  Object.defineProperty(root, 'clientHeight', { value: 200, configurable: true })
  const view = new VirtualReadingView(root, { bufferPx: 0 })
  try {
    view.setDocument('| A | B |\n| --- | --- |\n| 1 | 2 |\n\n' + Array.from({ length: 120 }, (_, i) => 'row ' + i).join('\n\n'))
    const table = root.querySelector('table')!
    const cell = table.querySelector('td')!
    table.classList.add('vsidian-reading-table-region-active')
    document.getSelection()!.setBaseAndExtent(cell.firstChild!, 0, cell.firstChild!, 1)
    root.scrollTop = 2400
    view.updateNow()
    expect(view.selectionPaint()).toBeUndefined()
  } finally { view.dispose() }
})

it('嵌入卡与悬停浮层内的外部 scrollEl 虚拟阅读视图支持回收前交接且与外层/子卡隔离', () => {
  for (const hostClass of ['vsidian-embed-card', 'vsidian-hover-popup']) {
    const host = document.createElement('div')
    host.className = hostClass
    const scrollEl = document.createElement('div')
    const contentEl = document.createElement('div')
    scrollEl.append(contentEl)
    host.append(scrollEl)
    document.body.append(host)
    Object.defineProperty(scrollEl, 'clientHeight', { value: 200, configurable: true })
    const sharedDrag = new ReadingDragScrollSelection(contentEl, scrollEl)
    const view = new VirtualReadingView(contentEl, { scrollEl, dragScroll: sharedDrag, bufferPx: 0 })
    try {
      view.setDocument(Array.from({ length: 180 }, (_, i) => `CardPara ${String(i + 1).padStart(3, '0')} body`).join('\n\n'))
      const p = contentEl.querySelectorAll('p')
      document.getSelection()!.setBaseAndExtent(p[1].firstChild!, 4, p[4].firstChild!, 8)
      scrollEl.scrollTop = 2400
      view.updateNow()
      expect(p[1].isConnected).toBe(false)
      expect(view.selectionPaint()).toBeDefined()
      const event = new Event('copy', { bubbles: true, cancelable: true })
      const data = new Map<string, string>()
      Object.defineProperty(event, 'clipboardData', { value: { setData: data.set.bind(data) } })
      contentEl.dispatchEvent(event)
      expect(data.get('text/plain')).toBe([
        'Para 002 body',
        'CardPara 003 body',
        'CardPara 004 body',
        'CardPara',
      ].join('\n\n'))
    } finally {
      view.dispose()
      // 共享 dragScroll 由宿主拥有，view.dispose() 后应清除 logical 而不破坏宿主 dragScroll 清理
      expect(sharedDrag.logical).toBeUndefined()
      sharedDrag.dispose()
      host.remove()
    }
  }
})

it('松散列表嵌套代码块：卡片开启/关闭态在屏偏移与离屏序列化一致，折叠过滤跳过收起代码', () => {
  const source = [
    '- item',
    '',
    '  ```js',
    '  AB',
    '  ```',
    '',
    '- next',
  ].join('\n')
  const blocks = splitReadingBlocks(source)
  const listBlock = blocks[0]!

  // 卡片开启态：在屏包壳增强后，选至 A 后（offset）再经离屏 serializeReadingSelection 必须精确停在 A，不多出 B
  const cardEl = createReadingBlockElement(listBlock, source)
  const { wrappers } = syncNestedReadingCodeCardWrappers(cardEl, true)
  expect(wrappers).toHaveLength(1)
  decorateReadingCodeCard(wrappers[0]!, {
    config: { card: true, copyButton: true, highlight: true },
    folded: false,
    onCopy() {},
    onFoldToggle() {},
  })
  const codeText = wrappers[0]!.querySelector('.vsidian-reading-code-line')!
  const textNode = document.createTreeWalker(codeText, NodeFilter.SHOW_TEXT).nextNode()!
  const offsetAfterA = readingOffset(cardEl, { node: textNode, offset: 1 })!
  expect(offsetAfterA).toBe('item\nA'.length)
  expect(readingCaret(cardEl, offsetAfterA)).toEqual({ node: textNode, offset: 1 })
  expect(serializeReadingSelection(blocks, { srcStart: listBlock.start, offset: 0 }, { srcStart: listBlock.start, offset: offsetAfterA }).text)
    .toBe('item\nA')
  const nextText = cardEl.querySelectorAll('li > p')[1]!.firstChild!
  const offsetAfterNext = readingOffset(cardEl, { node: nextText, offset: 4 })!
  expect(serializeReadingSelection(blocks, { srcStart: listBlock.start, offset: 0 }, { srcStart: listBlock.start, offset: offsetAfterNext }).text)
    .toBe('item\nAB\n\nnext')

  // 卡片关闭态（朴素 pre）：离屏按 codeCard: false 对齐，同样不丢不偏
  const bareEl = createReadingBlockElement(listBlock, source)
  refreshNestedPlainFences(bareEl, true)
  const bareText = document.createTreeWalker(bareEl.querySelector('pre > code')!, NodeFilter.SHOW_TEXT).nextNode()!
  const bareAfterA = readingOffset(bareEl, { node: bareText, offset: 1 })!
  expect(bareAfterA).toBe('item\nA'.length)
  expect(serializeReadingSelection(
    blocks,
    { srcStart: listBlock.start, offset: 0 },
    { srcStart: listBlock.start, offset: bareAfterA },
    { codeCard: false },
  ).text).toBe('item\nA')

  // 折叠嵌套代码卡：在屏折叠态偏移与离屏 foldedCodes 序列化完全对齐，且不输出代码体
  const nestedStart = Number(wrappers[0]!.dataset['vsidianSrcStart'])
  decorateReadingCodeCard(wrappers[0]!, {
    config: { card: true, copyButton: true, highlight: true },
    folded: true,
    onCopy() {},
    onFoldToggle() {},
  })
  const foldedNextOffset = readingOffset(cardEl, { node: nextText, offset: 4 })!
  expect(readingCaret(cardEl, foldedNextOffset)).toEqual({ node: nextText, offset: 4 })
  const foldedCopy = serializeReadingSelection(
    blocks,
    { srcStart: listBlock.start, offset: 0 },
    { srcStart: listBlock.start, offset: foldedNextOffset },
    { foldedCodes: new Set([nestedStart]) },
  )
  expect(foldedCopy.text).toBe('item\n\n\nnext')
  expect(foldedCopy.text.length).toBe(foldedNextOffset)
  expect(foldedCopy.html).not.toContain('AB')
})
