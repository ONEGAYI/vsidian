// 生产控制器的表外落点与独立格内输入，使用真实浏览器键盘。
import assert from 'node:assert/strict'
import http from 'node:http'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { readFile } from 'node:fs/promises'
import { build, artifactPath, chromium } from './runtime.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const bundle = artifactPath(root, 'tableInput/fixture.js')
await build({ entryPoints: [path.join(root, 'test/browser/tableCaretFixture.ts')], bundle: true,
  outfile: bundle, format: 'iife', loader: { '.woff2': 'file', '.woff': 'file', '.ttf': 'file', '.svg': 'file' } })
const server = http.createServer(async (req, res) => {
  if (req.url === '/') {
    res.setHeader('content-type', 'text/html')
    res.end('<!doctype html><style>:root{--vscode-focusBorder:rgb(0,120,212);--vscode-editor-foreground:rgb(35,35,35);--vscode-editor-background:white;--vscode-editorCursor-foreground:black}#app{height:600px}</style><link rel="stylesheet" href="/fixture.css"><div id="app"></div><script src="/fixture.js"></script>')
  } else if (req.url === '/fixture.js' || req.url === '/fixture.css') {
    res.setHeader('content-type', req.url.endsWith('.js') ? 'text/javascript' : 'text/css')
    res.end(await readFile(req.url.endsWith('.js') ? bundle : bundle.replace(/\.js$/, '.css')))
  } else { res.statusCode = 404; res.end() }
})
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
const browser = await chromium.launch({ headless: true, ...(process.env.VSIDIAN_TEST_BROWSER_CHANNEL ? { channel: process.env.VSIDIAN_TEST_BROWSER_CHANNEL } : {}) })
const errors = []
const page = await browser.newPage({ viewport: { width: 1100, height: 760 } })
page.on('pageerror', error => errors.push(error.message))
const source = '| A | B |\n| --- | --- |\n|| y |'
const read = () => page.evaluate(() => window.readEditor())
async function init(text = source) {
  await page.goto(`http://127.0.0.1:${server.address().port}`)
  await page.evaluate(text => window.initTable(text), text)
  await page.locator('.vsidian-table-grid-cell').first().click()
}
try {
  await init('| A | B |\n| --- | --- |\n|| x |\n|尾|  |')
  const paddedCell = page.locator('.vsidian-table-grid-row').nth(1).locator('.vsidian-table-grid-cell').first()
  const input = page.locator('.vsidian-table-cell-input')
  await paddedCell.click()
  await page.keyboard.insertText('中文')
  const padded = '| A | B |\n| --- | --- |\n| 中文 | x |\n|尾|  |'
  assert.equal((await read()).text, padded, '在紧贴管道的空格里写入时补齐两侧源码隔离')
  assert.equal(await input.inputValue(), '中文', '独立输入只包含用户文字')
  await page.keyboard.press('Delete')
  assert.equal((await read()).text, padded, '在内容末尾 Delete 不得删除右侧隔离空格')
  await page.keyboard.press('ArrowRight')
  assert.equal((await read()).head, padded.indexOf('x'), '在内容末尾向右一步直接进入下一格')
  await page.keyboard.press('ArrowLeft')
  assert.equal((await read()).head, padded.indexOf('中文') + 2, '向左切格直接落在内容末尾')
  await page.keyboard.press('Home')
  await page.keyboard.press('Backspace')
  assert.equal((await read()).text, padded, '在内容起点 Backspace 不得删除左侧隔离空格')
  for (const [position, arrow, expected] of [
    ['Home', 'ArrowLeft', padded.indexOf('中文')],
    ['End', 'ArrowRight', padded.indexOf('中文') + 2],
  ]) {
    for (const prefix of ['Shift+', 'Control+Shift+', 'Control+']) {
      await page.keyboard.press(position)
      await page.keyboard.press(prefix + arrow)
      const { from, to } = await read()
      assert.deepEqual([from, to], [expected, expected], `${prefix}${arrow} 不得进入源码空格`)
    }
  }
  await page.keyboard.press('Control+a')
  await page.keyboard.press('Backspace')
  await page.keyboard.press('Backspace')
  await page.keyboard.press('Delete')
  assert.equal((await read()).text, padded.replace(' 中文 ', '  '), '删光后保留两侧隔离，非空行仍在')
  const lastRow = page.locator('.vsidian-table-grid-row').last().locator('.vsidian-table-grid-cell')
  await lastRow.last().click()
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('Backspace')
  const emptied = padded.replace(' 中文 ', '  ').replace('|尾|  |', '|  |  |')
  assert.equal((await read()).text, emptied, '首列删掉最后一个字后留下两侧隔离')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Backspace')
  assert.equal((await read()).text, emptied, '非首格退格不删空行')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('Backspace')
  assert.equal((await read()).text, emptied.replace('\n|  |  |', ''), '首格退格直接删空行')
  console.log('PASS 源码两侧隔离、方向键与删除保护、空行首列退格')

  await init()
  await page.locator('.vsidian-table-grid-row').last().locator('.vsidian-table-grid-cell').first().click()
  const ack = async () => page.evaluate(() => {
    const edit = window.__lastHostMessage
    if (edit.kind !== 'edit.request') throw new Error('预期格内写回，收到 ' + edit.kind)
    window.ackEdit(edit.seq)
    return edit.typingSegment
  })
  await page.keyboard.insertText('ab')
  const firstSegment = await ack()
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.insertText('c')
  const secondSegment = await ack()
  await input.evaluate(el => {
    el.setRangeText('贴', el.selectionStart, el.selectionEnd, 'end')
    el.dispatchEvent(new InputEvent('input', { inputType: 'insertFromPaste', data: '贴', bubbles: true }))
  })
  const pasteSegment = await ack()
  await page.keyboard.insertText('d')
  const lastSegment = await ack()
  assert.equal(await input.inputValue(), 'ac贴db')
  assert.deepEqual([firstSegment !== secondSegment, pasteSegment, secondSegment !== lastSegment],
    [true, undefined, true], '格内左右键断段，纯文本粘贴不并入前后键入')
  console.log('PASS 格内移动与纯文本粘贴撤销边界')

  const actualSpace = source.replace('|| y |', '|a|  |')
  await init(actualSpace)
  await page.locator('.vsidian-table-grid-row').last().locator('.vsidian-table-grid-cell').first().click()
  await page.keyboard.press('End')
  await page.keyboard.insertText(' ')
  await page.keyboard.press('Home')
  await page.keyboard.press('Delete')
  assert.equal(await input.inputValue(), ' ', '正文只剩一枚真正键入的空格')
  await page.keyboard.press('Backspace')
  assert.equal((await read()).text, actualSpace.replace('|a|  |', '|   |  |'), '有正文空格的行不是全空行')
  await page.keyboard.press('End')
  await page.keyboard.press('Backspace')
  assert.equal((await read()).text, actualSpace.replace('|a|  |', '|  |  |'), '先删正文空格，再成为全空行')
  await page.keyboard.press('Backspace')
  assert.equal((await read()).text, actualSpace.replace('\n|a|  |', ''), '仅剩隔离的全空行可一步删掉')
  console.log('PASS 只有隔离的全空行与尚有正文空格的行区分')

  const prefilled = source.replace('|| y |', '| x |  |')
  for (const key of ['Enter', 'Shift+Enter']) {
    await init(prefilled)
    await page.locator('.vsidian-table-grid-row').last().locator('.vsidian-table-grid-cell').first().click()
    await page.keyboard.press('End')
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press(key)
    assert.equal((await read()).text, prefilled.replace('| x |  |', '| x | <br> |'), `切到空格后 ${key} 须写入两侧隔离之间`)
    await page.keyboard.press('Backspace')
    assert.equal((await read()).text, prefilled, '换行回退不得吃掉任一侧隔离')
  }
  console.log('PASS 方向键切到已留白的空格后换行、退格')

  const words = source.replace('|| y |', '|hello world| y |')
  for (const [at, key, expected] of [['End', 'Control+Backspace', '| hello  | y |'],
    ['Home', 'Control+Delete', '|  world | y |']]) {
    await init(words)
    await page.locator('.vsidian-table-grid-row').last().locator('.vsidian-table-grid-cell').first().click()
    await page.keyboard.press(at)
    await page.keyboard.press(key)
    assert.equal((await read()).text, words.replace('|hello world| y |', expected), '按词删除时补齐隔离并保留正文中的空格')
  }
  console.log('PASS 按词删除仍保留两侧源码隔离')
  const paddedWords = source.replace('|| y |', '| hello world | y |')
  for (const [at, wordKey, charKey, afterWord, afterChar] of [
    ['End', 'Control+Backspace', 'Backspace', 'hello ', 'hello'],
    ['Home', 'Control+Delete', 'Delete', ' world', 'world'],
  ]) {
    await init(paddedWords)
    await page.locator('.vsidian-table-grid-row').last().locator('.vsidian-table-grid-cell').first().click()
    await page.keyboard.press(at)
    await page.keyboard.press(wordKey)
    assert.equal(await input.inputValue(), afterWord, '按词删到正文空格后，该空格仍可编辑')
    await page.keyboard.press(charKey)
    assert.equal((await read()).text, paddedWords.replace('hello world', afterChar), '下一次单字符删除只删正文空格')
  }
  console.log('PASS 具有两侧隔离的格子按词删后保留正文空格')

  for (const [raw, expected] of [['ab', ' abHello '], ['', ' Hello '], [' ', ' Hello '], ['  ', ' Hello ']]) {
    const compactPaste = source.replace('|| y |', `|${raw}| y |`)
    await init(compactPaste)
    await page.locator('.vsidian-table-grid-row').last().locator('.vsidian-table-grid-cell').first().click()
    await page.keyboard.press('End')
    await page.evaluate(() => {
      const data = new DataTransfer()
      data.setData('text/plain', 'Hello')
      data.setData('text/html', '<p>Hello</p>')
      document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }))
    })
    assert.equal((await read()).text, source.replace('|| y |', `|${expected}| y |`), '富剪贴板回落到格内文本时同样补齐隔离')
  }
  console.log('PASS 富剪贴板回落到格内文本时补齐隔离')

  for (const row of ['hello|world', 'hello |world']) {
    const compactEdges = source.replace('|| y |', row)
    await init(compactEdges)
    await page.locator('.vsidian-table-grid-row').last().locator('.vsidian-table-grid-cell').first().click()
    await page.keyboard.press('Control+a')
    await page.keyboard.press('Backspace')
    assert.equal((await read()).text, compactEdges.replace(row, '|  |world|'), '清空省略边界的首格，须保留两列网格')
    assert.equal(await page.locator('.vsidian-table-grid-row').last().locator('.vsidian-table-grid-cell').count(), 2)
  }

  const splitCode = source.replace('|| y |', '|`a`<br>`b`| y |')
  await init(splitCode)
  await page.evaluate(pos => window.moveCaret(pos), splitCode.indexOf('`b`') + 1)
  await page.keyboard.press('Backspace')
  assert.equal((await read()).text, splitCode.replace('|`a`<br>`b`|', '| `ab` |'))
  console.log('PASS 省略边界的空格保留网格，代码换行合并补齐隔离')

  const authored = source.replace('|| y |', '| ab | y |')
  await init(authored)
  const firstBodyCell = page.locator('.vsidian-table-grid-row').last().locator('.vsidian-table-grid-cell').first()
  await firstBodyCell.click()
  await page.keyboard.press('Home')
  await page.keyboard.insertText(' ')
  await page.keyboard.press('Tab')
  await page.keyboard.press('End')
  await page.keyboard.insertText('!')
  await page.keyboard.press('Shift+Tab')
  assert.equal(await input.inputValue(), ' ab', '改过相邻格再切回来，用户输入的前导空格仍属正文')
  await page.evaluate(() => {
    const view = window.controller.getView()
    const at = view.state.doc.toString().indexOf(' ab')
    view.dispatch({ changes: { from: at, insert: '  ' } })
  })
  assert.equal(await input.inputValue(), 'ab', '外部改写后按新源码识别格式空白')
  await page.keyboard.press('Control+a')
  await page.keyboard.press('Backspace')
  assert.equal((await read()).text, authored.replace('| ab | y |', '|     | y! |'), '清空只删正文，不删外部增加的空格')
  for (const [column, edge, enterEdge, key, body, caret, after] of [
    [0, 'End', 'Home', 'ArrowLeft', 'ab ', 3, '| ab | y! |'],
    [1, 'Home', 'End', 'ArrowRight', ' y', 0, '| ab! | y |'],
  ]) {
    await init(authored)
    const cells = page.locator('.vsidian-table-grid-row').last().locator('.vsidian-table-grid-cell')
    await cells.nth(column).click()
    await page.keyboard.press(edge)
    await page.keyboard.insertText(' ')
    await page.keyboard.press(column === 0 ? 'Tab' : 'Shift+Tab')
    await page.keyboard.press('End')
    await page.keyboard.insertText('!')
    await page.keyboard.press(enterEdge)
    await page.keyboard.press(key)
    assert.equal(await input.inputValue(), body)
    assert.equal(await input.evaluate(el => el.selectionStart), caret, '横向切格不得跳过用户空格')
    await page.keyboard.press(column === 0 ? 'Backspace' : 'Delete')
    assert.equal((await read()).text, authored.replace('| ab | y |', after))
  }
  await init(authored)
  await firstBodyCell.click()
  await page.keyboard.press('Home')
  await page.keyboard.insertText(' ')
  const coords = await firstBodyCell.evaluate(cell => {
    const view = window.controller.getView()
    const from = view.state.doc.toString().lastIndexOf('  ab') + 1
    const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT)
    const range = document.createRange()
    let space
    while (walker.nextNode()) {
      const node = walker.currentNode
      const start = view.posAtDOM(node, 0)
      if (start <= from && from < start + node.length) {
        range.setStart(node, from - start)
        range.setEnd(node, from - start + 1)
        space = range.getBoundingClientRect()
      }
      if (space?.width && start < from + 3 && from + 3 <= start + node.length) {
        range.setEnd(node, from + 3 - start)
        return { x: space.left + space.width / 4, y: space.top + space.height / 2, end: range.getBoundingClientRect().right }
      }
    }
    return null
  })
  assert.ok(coords, '找到绘制出来的正文空格')
  await page.mouse.move(coords.x, coords.y)
  await page.mouse.down()
  await page.mouse.move(coords.end - 1, coords.y, { steps: 5 })
  await page.mouse.up()
  assert.equal(await input.evaluate(el => el.value.slice(el.selectionStart, el.selectionEnd)), ' ab', '鼠标拖选包含可见正文空格')
  console.log('PASS 横向切格和拖选保留真正的正文空格')
  console.log('PASS 格内文字记忆与外部格式重新划分')

  const compactRegion = '|a|b|c|\n|---|---|---|\n|ab|cd|ef|\n\n正文'
  for (const [key, expected] of [['Delete', '|  |  |ef|'], ['Z', '| Z |  |ef|']]) {
    await init(compactRegion)
    const dataCells = page.locator('.vsidian-table-grid-row').last().locator('.vsidian-table-grid-cell')
    const start = await dataCells.first().boundingBox()
    const end = await dataCells.nth(1).boundingBox()
    await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2)
    await page.mouse.down()
    await page.mouse.move(end.x + end.width / 2, end.y + end.height / 2, { steps: 6 })
    await page.mouse.up()
    assert.equal(await page.locator('.vsidian-table-region-cell').count(), 2, '真实鼠标拖选前两格')
    await page.keyboard.press(key)
    assert.equal((await read()).text, compactRegion.replace('|ab|cd|ef|', expected), '只给改动的两格补齐隔离')
    assert.equal(await page.evaluate(() => window.__editRequests), 1, '跨格编辑只写回一次')
  }
  console.log('PASS 矩形拖选清空和输入补齐改动格的两侧隔离')

  const regionWhitespace = '| A | B | C |\n| --- | --- | --- |\n| ab | cd | ef |\n| gh | ij | kl |'
  for (const [method, written] of [['type', 'Z'], ['paste', 'X'], ['ime', '你好']]) {
    await init(regionWhitespace)
    const rows = page.locator('.vsidian-table-grid-row')
    const cellsOf = row => rows.nth(row).locator('.vsidian-table-grid-cell')
    const cells = cellsOf(1)
    for (const [cell, edge] of [[cells.first(), 'Home'], [cells.last(), 'Home'], [cellsOf(2).last(), 'End']]) {
      await cell.click()
      await page.keyboard.press(edge)
      await page.keyboard.insertText(' ')
    }
    const start = await cells.first().boundingBox()
    const end = await (method === 'ime' ? cellsOf(2) : cells).nth(1).boundingBox()
    await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2)
    await page.mouse.down()
    await page.mouse.move(end.x + end.width / 2, end.y + end.height / 2, { steps: 6 })
    await page.mouse.up()
    assert.equal(await page.locator('.vsidian-table-region-cell').count(), method === 'ime' ? 4 : 2)
    if (method === 'type') await page.keyboard.type(written)
    else if (method === 'paste') await page.evaluate(() => {
      const data = new DataTransfer()
      data.setData('text/plain', '|X|\n|---|')
      document.activeElement.dispatchEvent(new ClipboardEvent('paste',
        { clipboardData: data, bubbles: true, cancelable: true }))
    })
    else {
      const cdp = await page.context().newCDPSession(page)
      for (const text of ['ni', 'nihao']) await cdp.send('Input.imeSetComposition', {
        text, selectionStart: text.length, selectionEnd: text.length,
      })
      await cdp.send('Input.insertText', { text: written })
      await cdp.detach()
    }
    const expected = regionWhitespace.replace('| ab | cd | ef |', `| ${written} |  |  ef |`).replace('| kl |', '| kl  |')
      .replace('| gh | ij |', method === 'ime' ? '|  |  |' : '| gh | ij |')
    await page.waitForFunction(text => window.readEditor().text === text, expected, { timeout: 2000 })
    await cells.last().click()
    assert.equal(await input.inputValue(), ' ef', `${method}：同一行未选格的正文空格仍可编辑`)
    await cellsOf(2).last().click()
    assert.equal(await input.inputValue(), 'kl ', `${method}：未选行的正文空格仍可编辑`)
  }
  console.log('PASS 格区键入、表格粘贴和 IME 使用同一正文范围，未选格保持')

  await init(regionWhitespace)
  const bodyRows = page.locator('.vsidian-table-grid-row')
  const editCells = bodyRows.nth(1).locator('.vsidian-table-grid-cell')
  const fromCell = await editCells.first().boundingBox(), toCell = await editCells.nth(1).boundingBox()
  await page.mouse.move(fromCell.x + 12, fromCell.y + 9)
  await page.mouse.down()
  await page.mouse.move(toCell.x + 12, toCell.y + 9, { steps: 6 })
  await page.mouse.up()
  assert.equal(await page.locator('.vsidian-table-region-cell').count(), 2)
  await page.keyboard.insertText(' Z ')
  assert.equal(await input.inputValue(), ' Z ', '格区键入的两枚正文空格不得变成格式')
  await page.keyboard.press('Control+a')
  await page.keyboard.press('Backspace')
  assert.equal((await read()).text, regionWhitespace.replace('| ab | cd | ef |', '|  |  | ef |'))
  await editCells.last().click()
  await page.keyboard.press('Home')
  await page.keyboard.insertText(' ')
  await page.locator('.vsidian-table-row-handle').nth(2).click()
  await page.keyboard.press('Delete')
  assert.equal((await read()).text, regionWhitespace.replace('| ab | cd | ef |', '|  |  |  ef |').replace('\n| gh | ij | kl |', ''))
  await editCells.last().click()
  assert.equal(await input.inputValue(), ' ef', '删除其他数据行后保留正文空格身份')
  console.log('PASS 矩形输入和删除其他行均保留真正的正文空格')

  await init([
    '| 左列 | 右列 |', '| :--- | ---: |', '|  X<br>X  |  X  |', '|X|X|',
    ...['\t', '\u00a0', '\u3000'].map(pad => `|${pad}X${pad}|${pad}X${pad}|`),
  ].join('\n'))
  const paintCells = () => page.locator('.vsidian-table-grid-row').evaluateAll(rows => rows.slice(1).map(row =>
    [...row.querySelectorAll(':scope > .vsidian-table-grid-cell')].map(cell => {
      const walker = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT)
      const glyphs = []
      while (walker.nextNode()) {
        const text = walker.currentNode
        for (let at = text.data.indexOf('X'); at >= 0; at = text.data.indexOf('X', at + 1)) {
          const range = document.createRange()
          range.setStart(text, at)
          range.setEnd(text, at + 1)
          const { left, right, width, height } = range.getBoundingClientRect()
          const box = cell.getBoundingClientRect()
          glyphs.push({ left: left - box.left, right: box.right - right, width, height })
        }
      }
      return glyphs
    })))
  await page.evaluate(() => document.fonts.ready)
  const [[paddedLeft, paddedRight], [compactLeft, compactRight], ...otherFormatting] = await paintCells()
  assert.equal(paddedLeft.length, 2)
  for (const glyph of [...paddedLeft, ...paddedRight, ...compactLeft, ...compactRight]) {
    assert.ok(glyph.width > 0 && glyph.height > 0, '检查实际绘制的文字')
  }
  for (const glyph of paddedLeft) {
    assert.ok(Math.abs(glyph.left - compactLeft[0].left) < 0.5, '左侧留白不因源码空格或换行改变')
  }
  assert.ok(Math.abs(paddedRight[0].right - compactRight[0].right) < 0.5, '右侧留白不因源码空格改变')
  for (const [left, right] of otherFormatting) {
    assert.ok(Math.abs(left[0].left - compactLeft[0].left) < 0.5, '制表符、全角和不换行空格作为格式时不额外撑宽左侧')
    assert.ok(Math.abs(right[0].right - compactRight[0].right) < 0.5, '右侧同样按统一留白对齐')
  }
  assert.ok(compactLeft[0].left > 12 && compactRight[0].right > 12, '两侧都画出额外隔离留白')
  const lastBox = await page.locator('.vsidian-table-grid-row').last().boundingBox()
  await page.screenshot({ path: artifactPath(root, 'tableInput/spacing.jpg'), type: 'jpeg', quality: 78,
    clip: { x: 0, y: 0, width: 960, height: Math.ceil(lastBox.y + lastBox.height + 24) } })
  console.log('PASS 两侧留白对齐，不随源码空格和格内换行变化')

  const blankRowSource = 'a|b|c\n---|---|---\n | | '
  await init(blankRowSource)
  await page.evaluate(() => window.moveCaret(23))
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  assert.equal((await read()).head, 23, '只定位与聚焦不得改写透明格式空白内的源坐标')
  await page.keyboard.insertText('(')
  assert.equal((await read()).text, 'a|b|c\n---|---|---\n| | | () |')
  console.log('PASS 定位保留源坐标，实际键入时对齐独立输入落点')

  await init(blankRowSource)
  await page.evaluate(() => {
    window.registerTableInlineCodeRule()
    window.moveCaret(23)
  })
  const blankRowIme = await page.context().newCDPSession(page)
  async function commitMiddleDot() {
    await blankRowIme.send('Input.imeSetComposition', { text: '·', selectionStart: 1, selectionEnd: 1 })
    await blankRowIme.send('Input.insertText', { text: '·' })
  }
  await commitMiddleDot()
  assert.equal((await read()).text, 'a|b|c\n---|---|---\n| | | · |', '首笔定稿保留规范化后的行边界及两侧隔离')
  assert.deepEqual(await page.evaluate(() => window.tableRuleInputs()), [], '整行规范化不应被当作用户替换了选区')
  await commitMiddleDot()
  assert.equal((await read()).text, 'a|b|c\n---|---|---\n| | | `` |', '规范化后再次定稿恢复格内行为链')
  assert.deepEqual(await page.evaluate(() => window.tableRuleInputs()), [['input.type.compose', '·']])
  await blankRowIme.detach()
  console.log('PASS 空白行规范化不触发规则、后续格内定稿照常触发')

  const compactReplacement = source.replace('|| y |', '|旧| y |')
  await init(compactReplacement)
  await page.evaluate(() => window.registerTableInlineCodeRule())
  await page.locator('.vsidian-table-grid-row').last().locator('.vsidian-table-grid-cell').first().click()
  await page.keyboard.press('Control+a')
  const selectedIme = await page.context().newCDPSession(page)
  for (const text of ['ni', 'xin']) await selectedIme.send('Input.imeSetComposition',
    { text, selectionStart: text.length, selectionEnd: text.length })
  await selectedIme.send('Input.insertText', { text: '新' })
  const committedTable = compactReplacement.replace('|旧|', '| 新 |')
  await page.waitForFunction(text => window.readEditor().text === text &&
    window.tableRuleInputs().length === 1, committedTable)
  assert.deepEqual(await page.evaluate(() => window.tableRuleInputs()), [['input.type.compose', '新']])
  const typedAt = committedTable.indexOf('新')
  assert.deepEqual(await page.evaluate(() => window.tableRuleReplacements()),
    [{ from: typedAt, to: typedAt + 1, text: '旧' }], '格内 IME 的替换坐标随排版落在定稿处')
  await selectedIme.detach()
  console.log('PASS 紧凑格补齐隔离后仍以选中正文驱动一次定稿行为')

  await init()
  await page.evaluate(() => window.moveCaret(window.readEditor().text.indexOf('y')))
  await page.evaluate(() => window.controller.handleHostMessage({ kind: 'table.command', op: 'insertRowBelow' }))
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  const inserted = await read()
  assert.equal(inserted.head, inserted.text.indexOf('| | |') + 2, '插行后的内容落点须在异步 select 后保持')
  console.log('PASS 结构命令的空格落点不被独立输入的异步选区事件改写')

  for (const [key, from, to] of [['Home', 1, 0], ['End', 0, 1], ['ArrowLeft', 1, 0], ['ArrowRight', 0, 1]]) {
    await init()
    const start = source.indexOf('A')
    await page.evaluate(pos => window.moveCaret(pos), start + from)
    await page.keyboard.down(key)
    // 原生默认动作已改 textarea 选区，keyup 尚未到达；此时允许既有异步度量重配。
    await page.evaluate(() => window.refreshTableLayout())
    await page.keyboard.up(key)
    assert.equal((await read()).head, start + to, `${key} 的原生落点不得被度量重配恢复成旧落点`)
    assert.equal((await read()).text, source, '导航与度量重配不得写入源文')
    assert.equal(await page.evaluate(() => window.__editRequests), 0)
  }
  console.log('PASS 原生 Home/End 与格内方向键的落点跨度量重配保持')

  await init()
  await page.keyboard.down('Shift')
  await page.keyboard.down('ArrowLeft')
  await page.evaluate(() => window.refreshTableLayout())
  await page.keyboard.up('ArrowLeft')
  await page.keyboard.up('Shift')
  const selected = await read()
  assert.equal(selected.from, source.indexOf('A'))
  assert.equal(selected.to, source.indexOf('A') + 1, '原生 Shift 选字跨度量重配保持范围')
  await page.keyboard.insertText('X')
  assert.equal((await read()).text, source.replace('A', 'X'), '重配后的选区替换仍只写原格')
  console.log('PASS 原生选区同步后保持真实替换落点')

  await init()
  await page.locator('.vsidian-table-grid-cell').last().click()
  await page.keyboard.press('End')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowLeft')
  assert.equal((await read()).head, source.indexOf('y') + 1, '从后边沿回格仍落在末格内容尾')
  assert.equal((await read()).text, source, '边沿返格只改变模型选区，不写入源文')
  console.log('PASS 边沿空输入投影不覆盖模型驱动的返格落点')

  await init()
  await page.keyboard.press('Home')
  await page.keyboard.press('ArrowLeft')
  const edge = page.locator('.vsidian-table-boundary')
  await edge.waitFor({ state: 'visible' })
  assert.equal((await read()).text, source)
  assert.equal(await page.evaluate(() => window.__editRequests), 0)
  const paint = await edge.evaluate(el => {
    const style = getComputedStyle(el), caret = getComputedStyle(el, '::after')
    return { color: style.backgroundColor, caret: caret.backgroundColor, top: caret.top, height: el.getBoundingClientRect().height }
  })
  assert.equal(paint.color, 'rgb(0, 120, 212)')
  assert.equal(paint.caret, 'rgb(0, 0, 0)')
  assert.ok(Math.abs(Number.parseFloat(paint.top) - paint.height / 2) < 1)
  await page.keyboard.press('Enter')
  assert.equal((await read()).text, '\n' + source)
  await page.keyboard.press('Delete')
  assert.equal((await read()).text, source)
  console.log('PASS 首行停靠、绘制层中央光标、真实插行及前行 Delete')

  await init('\n\n' + source + '\n\n')
  await page.keyboard.press('Home')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('Backspace')
  await page.keyboard.press('Backspace')
  assert.equal((await read()).text, source + '\n\n')
  await page.keyboard.press('ArrowRight')
  await page.evaluate(() => window.moveCaret(window.readEditor().text.indexOf('y') + 1))
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('Delete')
  await page.keyboard.press('Delete')
  assert.equal((await read()).text, source)
  console.log('PASS 已有普通行仍停靠，两边沿连续删除空行')

  await init('前文\n' + source)
  await page.keyboard.press('Home')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('Delete')
  assert.equal((await read()).text, '前文\n' + source)
  await page.keyboard.press('Backspace')
  assert.equal((await read()).text, '前文\n' + source)
  assert.equal((await read()).head, 2)
  console.log('PASS 朝表格删除不删表，朝正文退格只进入前行末尾')

  await init()
  await page.locator('.vsidian-table-grid-row').last().locator('.vsidian-table-grid-cell').first().click()
  await page.waitForFunction(() => document.activeElement?.classList.contains('vsidian-table-cell-input'))
  assert.equal(await page.locator('.vsidian-table-cell-input').inputValue(), '')
  for (let i = 0; i < 5; i++) { await page.keyboard.press('Backspace'); await page.keyboard.press('Delete') }
  // 空数据行的既有结构删除语义只在整行全空时触发，此处第二格非空。
  assert.equal((await read()).text, source)
  await page.keyboard.insertText('中文')
  assert.equal((await read()).text, '| A | B |\n| --- | --- |\n| 中文 | y |')
  await page.keyboard.press('Control+a')
  await page.keyboard.press('Backspace')
  assert.equal((await read()).text, source.replace('|| y |', '|  | y |'))
  await page.keyboard.insertText('再次')
  assert.ok((await read()).text.includes('| 再次 |'))
  console.log('PASS 零宽格输入、清空和再次输入')
  await page.keyboard.press('Control+a')
  await page.keyboard.insertText('a b ')
  await page.keyboard.insertText('c')
  assert.equal((await read()).text, '| A | B |\n| --- | --- |\n| a b c | y |')
  console.log('PASS 连续输入保留用户空格')

  await init('| 左 | sss | 右 |\n| --- | --- | --- |\n| 带 |  | 末 |')
  const middle = page.locator('.vsidian-table-grid-cell').nth(1)
  const middleBox = await middle.boundingBox()
  await middle.click({ position: { x: middleBox.width - 2, y: middleBox.height / 2 } })
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  assert.equal(await middle.evaluate(el => window.tableCaretInside(el)), true)
  console.log('PASS 从格子右边缘点击后光标仍绘在当前格内')

  for (const mode of [[true, true], [false, false]]) {
    await init('\n' + source + '\n')
    await page.keyboard.press('Home')
    await page.keyboard.press('ArrowLeft')
    await page.evaluate(([readOnly, editable]) => window.setTableInputMode(readOnly, editable), mode)
    for (const key of ['Enter', 'Backspace', 'Delete']) await page.keyboard.press(key)
    await page.keyboard.insertText('X')
    assert.equal((await read()).text, '\n' + source + '\n')
  }
  console.log('PASS 边沿停靠后切为只读或不可编辑时禁止写入')

  await init(source.replace('|| y |', '|`ab`| y |'))
  await page.locator('.vsidian-table-grid-row').last().locator('.vsidian-table-grid-cell').first().click()
  await page.keyboard.press('Home')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.press('ArrowRight')
  await page.keyboard.insertText('|')
  assert.equal((await read()).text, source.replace('|| y |', '| `a|b` | y |'))
  console.log('PASS 代码片段中的管道不重复转义')

  await init()
  await page.locator('.vsidian-table-grid-cell').nth(1).click({ position: { x: 200, y: 10 } })
  await page.keyboard.press('Enter')
  await page.keyboard.type('next')
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press('ArrowUp')
    await page.keyboard.press('ArrowDown')
    assert.equal((await read()).head, (await read()).text.indexOf('next') + 4)
  }
  for (let i = 0; i < 5; i++) await page.keyboard.press('Backspace')
  assert.equal((await read()).text, source)
  console.log('PASS 格内换行上下移动保留水平落点')

  const wordEdge = source.replace('|| y |', '| ab | y |')
  for (const [edge, back, direction, caret, prefix] of [
    ['End', 'ArrowLeft', 'ArrowRight', 3, 'ab '],
    ['Home', 'ArrowRight', 'ArrowLeft', 0, ' ab'],
  ]) {
    await init(wordEdge)
    await page.locator('.vsidian-table-grid-row').last().locator('.vsidian-table-grid-cell').first().click()
    await page.keyboard.press(edge)
    await page.keyboard.insertText(' ')
    if (direction === 'ArrowRight') await page.keyboard.press(back)
    await page.keyboard.press('Control+' + direction)
    assert.equal(await input.inputValue(), prefix, '词移动不应跨入邻格')
    assert.equal(await input.evaluate(el => el.selectionStart), caret)
    await page.keyboard.press(back)
    await page.keyboard.press('Control+Shift+' + direction)
    assert.equal(await input.evaluate(el => el.value.slice(el.selectionStart, el.selectionEnd)), ' ', '按词扩选只选真正键入的空格')
  }
  const multiVisual = source.replace('|| y |', '| ab<br>cd | NEIGHBOR |\n| ef | SAME |')
  await init(multiVisual)
  await page.evaluate(pos => window.moveCaret(pos), multiVisual.indexOf('ab'))
  await page.keyboard.press('Shift+ArrowDown')
  assert.equal(await input.evaluate(el => el.value.slice(el.selectionStart, el.selectionEnd)), 'ab\n', 'Shift+下先扩到格内下一视觉行')
  await page.keyboard.press('Backspace')
  assert.equal((await read()).text, multiVisual.replace('ab<br>cd', 'cd'), '跨视觉行选区不得删除相邻格或行')
  console.log('PASS 词移动与视觉行扩选跳过隔离，不吞相邻内容')

  for (const key of ['Backspace', 'Delete']) {
    await init(source.replace('|| y |', '|a\\|b| y |'))
    await page.locator('.vsidian-table-grid-row').last().locator('.vsidian-table-grid-cell').first().click()
    await page.keyboard.press('Home')
    await page.keyboard.press('ArrowRight')
    if (key === 'Backspace') await page.keyboard.press('ArrowRight')
    await page.keyboard.press(key)
    assert.equal((await read()).text, source.replace('|| y |', '| ab | y |'))
  }
  console.log('PASS 双向删除字面管道不遗留转义符')

  await init(source.replace('|| y |', '|abc| y |'))
  await page.locator('.vsidian-table-grid-row').last().locator('.vsidian-table-grid-cell').first().click()
  await page.keyboard.press('End')
  await page.keyboard.press('Shift+ArrowLeft')
  await page.keyboard.press('Shift+ArrowLeft')
  await page.keyboard.press('Shift+ArrowRight')
  await page.keyboard.insertText('X')
  assert.equal((await read()).text, source.replace('|| y |', '| abX | y |'))
  console.log('PASS 反向选字缩小选区后替换')

  await init(source.replace('|| y |', '| abc | xyz |'))
  const body = page.locator('.vsidian-table-grid-row').last()
  const first = await body.locator('.vsidian-table-grid-cell').first().boundingBox()
  const last = await body.locator('.vsidian-table-grid-cell').last().boundingBox()
  await page.mouse.move(first.x + 20, first.y + 10)
  await page.mouse.down()
  await page.mouse.move(last.x + 20, last.y + 10, { steps: 6 })
  await page.mouse.up()
  await page.keyboard.type('a')
  assert.equal((await read()).text, source.replace('|| y |', '| a |  |'))
  console.log('PASS 格区输入保留完整载荷并清除其余格')

  await init()
  await page.locator('.vsidian-table-grid-row').last().locator('.vsidian-table-grid-cell').first().click()
  await page.evaluate(() => {
    const clipboardData = new DataTransfer()
    clipboardData.items.add(new File([new Uint8Array([1, 2, 3])], 'paste.png', { type: 'image/png' }))
    document.activeElement.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }))
  })
  await page.waitForFunction(() => window.__lastHostMessage?.kind === 'image.paste', null, { timeout: 3000 })
  assert.equal((await read()).text, source)
  console.log('PASS 独立输入仍将图片粘贴交给既有宿主通道')

  await init()
  await page.locator('.vsidian-table-grid-row').last().locator('.vsidian-table-grid-cell').first().click()
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Input.imeSetComposition', { text: 'ni', selectionStart: 2, selectionEnd: 2 })
  await cdp.send('Input.insertText', { text: '你' })
  await page.waitForFunction(() => window.readEditor().text.includes('| 你 |'))
  assert.equal((await read()).text, '| A | B |\n| --- | --- |\n| 你 | y |')
  await cdp.detach()
  console.log('PASS 原生组合输入定稿落在零宽格')

  for (const select of [false, true]) {
    const unchanged = select ? source.replace('|| y |', '|abc| y |') : source
    await init(unchanged)
    await page.locator('.vsidian-table-grid-row').last().locator('.vsidian-table-grid-cell').first().click()
    if (select) await page.keyboard.press('Control+a')
    const before = await read()
    const cancelled = await page.context().newCDPSession(page)
    await cancelled.send('Input.imeSetComposition', { text: 'ni', selectionStart: 2, selectionEnd: 2 })
    await cancelled.send('Input.imeSetComposition', { text: '', selectionStart: 0, selectionEnd: 0 })
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    assert.equal((await read()).text, unchanged, '取消候选须保留原文、不新增隔离空格')
    assert.equal(await page.evaluate(() => window.__editRequests), 0, '取消候选不写回')
    if (select) assert.deepEqual(await read(), before, '取消候选后恢复被替换的选区')
    await cancelled.detach()
  }
  console.log('PASS 取消组合输入不留下隔离空格')

  for (const value of [' ', '　']) {
    await init()
    await page.locator('.vsidian-table-grid-row').last().locator('.vsidian-table-grid-cell').first().click()
    const whitespace = await page.context().newCDPSession(page)
    await whitespace.send('Input.imeSetComposition', { text: value, selectionStart: 1, selectionEnd: 1 })
    await whitespace.send('Input.insertText', { text: value })
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    assert.equal((await read()).text, source, '空格子不接受纯空白定稿')
    assert.equal(await page.evaluate(() => window.__editRequests), 0)
    await whitespace.detach()
  }
  await page.keyboard.insertText(' \n ')
  assert.equal((await read()).text, source, '纯空白输入不因编码为 br 而写入空格子')
  console.log('PASS 半角／全角空白定稿与纯空白多行输入零写回')

  const compactSlash = source.replace('|| y |', '|abc| y |')
  for (const confirm of [false, true]) {
    await init(compactSlash)
    await page.locator('.vsidian-table-grid-row').last().locator('.vsidian-table-grid-cell').first().click()
    await page.keyboard.press('End')
    const cdp = await page.context().newCDPSession(page)
    for (const text of ['ni', '\\']) await cdp.send('Input.imeSetComposition',
      { text, selectionStart: text.length, selectionEnd: text.length })
    assert.equal(await page.locator('.vsidian-table-grid-row').count(), 2, '反斜杠候选不得吞掉管道')
    if (confirm) await cdp.send('Input.insertText', { text: '\\' })
    else await cdp.send('Input.imeSetComposition', { text: '', selectionStart: 0, selectionEnd: 0 })
    await cdp.detach()
    const expected = confirm ? compactSlash.replace('|abc|', '| abc\\ |') : compactSlash
    await page.waitForFunction(text => window.readEditor().text === text, expected, { timeout: 2000 })
    assert.equal(await page.locator('.vsidian-table-grid-row').count(), 2)
    assert.equal(await page.evaluate(() => window.__editRequests), Number(confirm), '取消零写回，定稿一笔保留隔离')
  }
  console.log('PASS 紧凑格尾反斜杠候选不拆表，取消零写回、定稿保留隔离')

  const sameTextSource = source.replace('|| y |', '| ·· | y |')
  const secondDot = sameTextSource.indexOf('··') + 1
  for (const preview of ['·', '候选']) {
    await init(sameTextSource)
    await page.evaluate(() => window.registerTableInlineCodeRule())
    await page.locator('.vsidian-table-grid-row').last().locator('.vsidian-table-grid-cell').first().click()
    await page.keyboard.press('End')
    await page.keyboard.press('Shift+ArrowLeft')
    const { from, to } = await read()
    assert.deepEqual([from, to], [secondDot, secondDot + 1], '只选中第二个间隔号')
    const sameTextIme = await page.context().newCDPSession(page)
    await sameTextIme.send('Input.imeSetComposition', { text: preview, selectionStart: preview.length, selectionEnd: preview.length })
    assert.equal((await read()).text, sameTextSource.slice(0, from) + preview + sameTextSource.slice(to))
    assert.deepEqual(await page.evaluate(() => window.tableRuleInputs()), [], '候选期不驱动行为链')
    await sameTextIme.send('Input.insertText', { text: '·' })
    assert.equal((await read()).text, sameTextSource, '同文定稿不得误触发连击替换')
    assert.deepEqual(await page.evaluate(() => window.tableRuleInputs()), [], '格内文本无净变化时不驱动行为链')
    await sameTextIme.detach()
  }
  console.log('PASS 格内选区同文定稿不触发规则，候选改写后恢复原文同样不触发')

  for (const committed of ['你', '(']) {
    await init()
    await page.evaluate(() => window.registerTableInlineCodeRule())
    await page.keyboard.press('Home')
    await page.keyboard.press('ArrowLeft')
    await page.locator('.vsidian-table-boundary').waitFor({ state: 'visible' })
    const boundaryIme = await page.context().newCDPSession(page)
    await boundaryIme.send('Input.imeSetComposition', { text: 'ni', selectionStart: 2, selectionEnd: 2 })
    await boundaryIme.send('Input.insertText', { text: committed })
    await page.waitForFunction(text => window.readEditor().text.startsWith(text), committed)
    assert.equal((await read()).text, committed + '\n' + source, '边沿定稿只插入原始文本，不残留候选或补全符号')
    assert.deepEqual(await page.evaluate(() => window.tableRuleInputs()), [], '表外边沿定稿不驱动格内行为链')
    await boundaryIme.detach()
  }
  console.log('PASS 边沿定稿不残留候选、不驱动行为链或补全符号')

  await init()
  await page.keyboard.press('Home')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('Enter')
  await page.keyboard.insertText('前文')
  assert.equal((await read()).text, '前文\n' + source)
  console.log('PASS 紧邻行输入不自动增加空行')
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
  server.closeAllConnections()
  await new Promise(resolve => server.close(resolve))
}
