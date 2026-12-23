// vsidianPR816-001：真实按键、滚轮、浏览器剪贴板和生产控制器。期望值来自夹具和原生命中，不读逻辑端点。
import assert from 'node:assert/strict'
import { chromium } from './runtime.mjs'
import { buildSelectionFixture } from './selectionBuild.mjs'

const bundle = await buildSelectionFixture('readingLongSelection')
const browser = await chromium.launch({ headless: true, channel: process.env.VSIDIAN_TEST_BROWSER_CHANNEL || undefined })
const rows = Array.from({ length: 300 }, (_, i) => 'Paragraph ' + String(i + 1).padStart(3, '0') + ' reading alpha beta gamma.')
const doc = rows.map(row => row.replace('alpha', '**alpha**')).join('\n\n')
const root = '.vsidian-view-reading[tabindex="0"]'
const menu = '[data-vsidian-body-menu="reading"]'
const command = name => menu + ' [data-vsidian-command="' + name + '"]'
const settle = page => page.evaluate(() => new Promise(resolve =>
  requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve)))))
async function scenario(name, run, source = doc) {
  const page = await browser.newPage({ viewport: { width: 800, height: 320 }, permissions: ['clipboard-read', 'clipboard-write'] })
  const errors = []
  page.on('pageerror', err => errors.push(err.message))
  try {
    page.setDefaultTimeout(6000)
    await page.route('http://localhost/**', r => r.fulfill({ contentType: 'text/html', body: '<!doctype html><div id="app"></div>' }))
    await page.goto('http://localhost/')
    await page.addStyleTag({ path: bundle.replace(/\.js$/, '.css') })
    await page.addStyleTag({ content: 'html,body,#app { height:100% } body { --vscode-editor-font-size:14px }' })
    await page.addScriptTag({ path: bundle })
    await page.evaluate(text => {
      window.initDoc(text, 'reading')
      window.copies = []
      window.addEventListener('copy', e => window.copies.push([e.isTrusted, e.defaultPrevented]))
    }, source)
    await settle(page)
    await run(page)
    assert.deepEqual(errors, [])
    assert.equal(await page.evaluate(() => window.readHostMessages().filter(m => m.kind === 'edit.request').length), 0)
    console.log('[PASS]', name)
  } catch (error) {
    console.error('[FAIL]', name, error)
    process.exitCode = 1
  } finally { await page.close() }
}
const state = page => page.evaluate(() => {
  window.controller.handleHostMessage({ kind: 'view.state.request' })
  const s = window.readHostMessages().findLast(m => m.kind === 'view.state')
  return { paint: s.paint.readingSelection, blocks: s.readingMountedBlocks, nodes: s.readingContentDomCount,
    total: s.readingTotalBlocks, parses: s.readingParseCount, top: s.readingScrollTopPx }
})
async function point(locator, offset) {
  return locator.evaluate((el, offset) => {
    const range = document.createRange()
    range.setStart(el.firstChild, offset)
    range.collapse(true)
    const rect = range.getBoundingClientRect()
    return { x: rect.x + 0.5, y: rect.y + rect.height / 2 }
  }, offset)
}
async function down(page, pt) {
  await page.mouse.move(pt.x, pt.y)
  await page.mouse.down()
}
async function wheel(page, amount, selector = root) {
  const el = page.locator(selector).first()
  const before = await el.evaluate(e => e.scrollTop)
  await page.mouse.wheel(0, amount)
  await page.waitForFunction(([s, top]) => document.querySelector(s).scrollTop !== top, [selector, before])
  await settle(page)
}
async function readCopy(page, handled = true, key = 'Control+C') {
  await page.evaluate(() => navigator.clipboard.writeText('sentinel'))
  if (key) await page.keyboard.press(key)
  else await page.evaluate(() => document.execCommand('copy'))
  const result = await page.evaluate(async () => {
    const [item] = await navigator.clipboard.read()
    const text = (await (await item.getType('text/plain')).text()).replace(/\r\n?/g, '\n')
    const html = item.types.includes('text/html') ? await (await item.getType('text/html')).text() : ''
    const t = document.createElement('template')
    t.innerHTML = html
    return { text, html, paragraphs: [...t.content.querySelectorAll('p')].map(p => p.textContent),
      bold: t.content.querySelectorAll('strong').length, event: window.copies.at(-1) }
  })
  assert.deepEqual(result.event, [true, handled])
  return result
}
const hit = (page, pt) => page.evaluate(({x, y}) => {
  const r = document.caretRangeFromPoint(Math.floor(x), Math.floor(y))
  const el = r.startContainer.parentElement.closest('p, .vsidian-text-line')
  const part = document.createRange()
  part.selectNodeContents(el)
  part.setEnd(r.startContainer, r.startOffset)
  return { row: el.textContent, col: part.toString().length }
}, pt)
const scroll = async (page, top, selector = root) => {
  await page.locator(selector).first().evaluate((el, n) => { el.scrollTop = n }, top)
  await settle(page)
}

try {
  await scenario('vsidianPR816-001：短选原生 → 回收 → 双格式复制 → 松手重挂', async page => {
    const start = await point(page.locator(root + ' p').nth(1), 4)
    const initial = await state(page)
    await down(page, start)
    await wheel(page, 230)
    assert.match((await page.evaluate(() => getSelection().toString())), /^graph 002/)
    await wheel(page, 3300)
    assert.equal(await page.locator(root + ' p').filter({ hasText: 'Paragraph 002' }).count(), 0)
    const end = await hit(page, start)
    const last = rows.indexOf(end.row)
    assert(last > 40)
    const expected = rows.slice(1, last + 1)
    expected[0] = expected[0].slice(4)
    expected[last - 1] = end.row.slice(0, end.col)
    const active = await state(page)
    console.log('budget', { initial, active, end })
    assert.equal(active.total, 300)
    assert.equal(active.parses, 1)
    assert(active.blocks < 65 && active.nodes < 200)
    assert(active.paint.visibleRects > 0)
    assert.equal(await page.evaluate(() => getSelection().anchorNode === document.querySelector('.vsidian-view-reading')), false)
    await page.mouse.up()
    await settle(page)
    const copied = await readCopy(page)
    assert.equal(copied.text, expected.join('\n\n'))
    assert.deepEqual(copied.paragraphs, expected)
    assert.equal(copied.bold, expected.length - 1)
    await scroll(page, 9000)
    assert.equal((await state(page)).paint.visibleRects, 0)
    assert.equal((await readCopy(page)).text, copied.text)
    await scroll(page, 0)
    assert((await state(page)).paint.visibleRects > 0)
    assert.match(await page.evaluate(() => getSelection().toString()), /^graph 002/)
    assert.equal((await readCopy(page)).text, copied.text)
    const selectedPoint = await point(page.locator(root + ' p').nth(2), 6)
    await page.mouse.click(selectedPoint.x, selectedPoint.y, { button: 'right' })
    assert.ok(await page.locator(command('copy')).isVisible())
    assert.equal((await readCopy(page)).text, copied.text, '右键按在投影内不丢失原选区')
    await page.keyboard.press('Escape')
    assert.equal(await page.locator(menu).count(), 0)
    assert((await state(page)).paint.visibleRects > 0, '第一次 Esc 只关闭菜单')
    await page.mouse.click(selectedPoint.x, selectedPoint.y, { button: 'right' })
    await page.evaluate(() => navigator.clipboard.writeText('sentinel'))
    await page.locator(command('copy')).click()
    assert.equal((await page.evaluate(() => navigator.clipboard.readText())).replace(/\r\n?/g, '\n'), copied.text)
    assert((await state(page)).paint.visibleRects > 0, '点击菜单复制不能清选')
    assert.equal((await readCopy(page)).text, copied.text)
    const rect = await page.locator(root + ' p').nth(1).boundingBox()
    const selectionClip = { ...rect, width: 155 }
    const ink = await page.screenshot({ clip: selectionClip })
    await page.screenshot({ path: bundle + '.jpg', quality: 72 })
    await page.keyboard.press('Escape')
    assert.equal((await state(page)).paint, undefined)
    const clear = await page.screenshot({ clip: selectionClip })
    assert(!ink.equals(clear), '选区必须改变实际文字像素')
  })
  await scenario('短选右键：用二级菜单复制 Markdown 后仍可原生复制，菜单全选覆盖屏外段落', async page => {
    const p = page.locator(root + ' p').nth(1)
    const start = await point(p, 4)
    const end = await point(p.locator('strong'), 4)
    await down(page, start)
    await page.mouse.move(end.x, end.y, { steps: 5 })
    await page.mouse.up()
    const before = await readCopy(page, false)
    assert.equal(before.text, 'graph 002 reading alph')
    const inside = await point(p, 7)
    await page.mouse.click(inside.x, inside.y, { button: 'right' })
    await page.locator(command('moreCopy')).hover()
    await page.locator(command('copyMarkdown')).click()
    assert.equal(await page.evaluate(() => window.readHostMessages().findLast(m => m.kind === 'clipboard.write').text),
      'graph 002 reading **alph**')
    assert.equal((await readCopy(page, false)).text, before.text)
    await page.mouse.click(inside.x, inside.y, { button: 'right' })
    await page.locator(command('selectAll')).click()
    assert.equal((await readCopy(page)).text, rows.join('\n\n'))
    const selected = await state(page)
    assert(selected.paint.visibleRects > 0 && selected.blocks < 65 && selected.nodes < 200)
  })
  await scenario('首次大跳直接交接；反向越过原锚点，移动鼠标继续延伸', async page => {
    await scroll(page, 4900)
    const p = await page.locator(root + ' p').evaluateAll(ps => ps.findIndex(p => {
      const r = p.getBoundingClientRect()
      return r.top > 100 && r.bottom < 200
    }))
    const start = await point(page.locator(root + ' p').nth(p), 6)
    const anchor = await hit(page, start)
    await down(page, start)
    await wheel(page, 2500)
    assert((await state(page)).paint.visibleRects > 0)
    await wheel(page, -5400)
    await page.mouse.move(start.x + 35, start.y + 25)
    await settle(page)
    const end = await hit(page, { x: start.x + 35, y: start.y + 25 })
    const a = rows.indexOf(anchor.row), b = rows.indexOf(end.row)
    assert(a - b > 40)
    await page.mouse.up()
    await settle(page)
    assert(await page.evaluate(() => getSelection().focusNode === getSelection().getRangeAt(0).startContainer))
    const expected = [end.row.slice(end.col), ...rows.slice(b + 1, a), anchor.row.slice(0, anchor.col)]
    const copy = await readCopy(page)
    assert.deepEqual(copy.paragraphs, expected)
    assert.equal(copy.text, expected.join('\n\n'))
    await scroll(page, 4900)
    assert((await state(page)).paint.visibleRects > 0)
    assert.equal((await readCopy(page)).text, copy.text)
    await page.mouse.click(45, 120)
    assert.equal((await state(page)).paint, undefined)
  })

  await scenario('普通单击/双击/三击和短拖保留浏览器原生复制；松手后才回收也交接', async page => {
    const start = await point(page.locator(root + ' p').nth(1), 4)
    await page.mouse.click(start.x, start.y)
    assert(await page.evaluate(() => getSelection().isCollapsed))
    await page.mouse.dblclick(start.x, start.y)
    assert.match((await readCopy(page, false)).text, /^Paragraph ?$/)
    await page.mouse.click(start.x, start.y, { clickCount: 3 })
    assert.equal((await readCopy(page, false)).text.trim(), rows[1])
    await page.evaluate(() => getSelection().removeAllRanges())
    const end = await point(page.locator(root + ' p').nth(4), 9)
    await down(page, end)
    await page.mouse.move(start.x, start.y, { steps: 4 })
    await page.mouse.up()
    assert.equal((await state(page)).paint, undefined)
    const native = await readCopy(page, false)
    assert.match(native.text, /^graph 002/)
    await scroll(page, 4000)
    assert.equal((await state(page)).paint.visibleRects, 0)
    await scroll(page, 0)
    assert.equal((await readCopy(page)).text, native.text)
  })

  await scenario('边缘自动滚动跨出回收窗，松手停止，模式切换与重同步清理', async page => {
    await down(page, await point(page.locator(root + ' p').nth(1), 3))
    await page.mouse.move(140, 319, { steps: 4 })
    await page.waitForFunction(() => document.querySelector('.vsidian-view-reading').scrollTop > 1550)
    await page.mouse.up()
    await settle(page)
    const end = await state(page)
    assert(end.paint.visibleRects > 0)
    await settle(page)
    assert.equal((await state(page)).top, end.top)
    await page.evaluate(() => window.controller.handleHostMessage({ kind: 'view.mode.set', mode: 'live' }))
    assert(await page.evaluate(() => !document.querySelector('.vsidian-view-reading').contains(getSelection().anchorNode)))
    await page.evaluate(() => window.controller.handleHostMessage({ kind: 'view.mode.set', mode: 'reading' }))
    await scroll(page, 0)
    assert.equal((await state(page)).paint, undefined)
    await down(page, await point(page.locator(root + ' p').nth(2), 4))
    await wheel(page, 2800)
    await page.mouse.up()
    assert((await state(page)).paint.visibleRects > 0)
    await page.evaluate(() => window.controller.handleHostMessage({ kind: 'doc.resync', text: 'new document', version: 2 }))
    await settle(page)
    assert.equal((await state(page)).paint, undefined)
  })

  const table = ['before table', '', '| Name | Value |', '| --- | --- |', '| begin | end |', '', ...rows.slice(0, 200).flatMap(s => [s, ''])].join('\n')
  const selectedRow = '| begin | end |\n| --- | --- |'
  async function dragRow(page) {
    const start = await point(page.locator(root + ' td').first(), 2)
    const end = await point(page.locator(root + ' td').nth(1), 2)
    await down(page, start)
    await page.mouse.move(end.x, end.y, { steps: 4 })
    return end
  }
  async function selectRow(page) {
    const end = await dragRow(page)
    await page.mouse.up()
    await settle(page)
    assert.equal((await page.evaluate(() => window.readReading())).regionCellCount, 2)
    return end
  }
  await scenario('指针取消只撤销进行中的阅读格区拖选', async page => {
    await dragRow(page)
    assert.equal((await page.evaluate(() => window.readReading())).regionCellCount, 2)
    await page.evaluate(() => document.dispatchEvent(new PointerEvent('pointercancel')))
    await page.mouse.up()
    assert.equal((await page.evaluate(() => window.readReading())).regionCellCount, 0)
  }, table)
  await scenario('阅读格区接住 VS Code 拦截 Ctrl/Cmd+C 后回发的复制命令', async page => {
    await selectRow(page)
    await page.evaluate(() => {
      // 桌面版 Webview 预载层阻止浏览器默认复制，宿主异步回发 execCommand。
      window.addEventListener('keydown', e => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') {
          e.preventDefault()
          queueMicrotask(() => document.execCommand('copy'))
        }
      })
    })
    for (const key of ['Control+c', 'Meta+c']) {
      assert.equal((await readCopy(page, true, key)).text, selectedRow)
    }
    assert.equal(await page.evaluate(() => window.copies.length), 2)
    assert.equal(await page.evaluate(() => {
      const input = document.body.appendChild(document.createElement('input'))
      const copy = new ClipboardEvent('copy', { bubbles: true, cancelable: true, clipboardData: new DataTransfer() })
      input.dispatchEvent(copy)
      return copy.defaultPrevented
    }), false, '不接管阅读区外输入框的复制')
    await page.keyboard.press('Escape')
    assert.equal((await page.evaluate(() => window.readReading())).regionCellCount, 0)
  }, table)
  async function openRowMenu(page) {
    const end = await selectRow(page)
    await page.evaluate(({ x, y }) => {
      // 正文右键改用自绘菜单。控件仍走原生回退，在同一命中位置保留原宿主失焦回归。
      const control = document.elementFromPoint(x, y).appendChild(document.createElement('button'))
      control.style.cssText = 'position:fixed;left:' + (x - 5) + 'px;top:' + (y - 5) + 'px;width:12px;height:12px'
      control.addEventListener('mousedown', e => e.preventDefault())
      document.getElementById('app').style.setProperty('--vscode-focusBorder', 'rgb(40, 98, 181)')
      window.addEventListener('contextmenu', e => {
        if (e.defaultPrevented || e.target !== control) return
        e.preventDefault()
        window.menuOpened = true
        control.remove()
        document.dispatchEvent(new PointerEvent('pointercancel'))
        document.activeElement.blur()
        window.dispatchEvent(new Event('blur'))
      }, { once: true })
    }, end)
    await page.mouse.click(end.x, end.y, { button: 'right' })
    await settle(page)
    assert.ok(await page.evaluate(() => window.menuOpened))
    assert.equal((await page.evaluate(() => window.readReading())).regionCellCount, 2)
    assert.deepEqual(await page.locator(root + ' td').first().evaluate(cell => {
      const edge = getComputedStyle(cell, '::after')
      return [edge.borderLeftWidth, edge.borderLeftColor, edge.borderTopWidth]
    }), ['2px', 'rgb(40, 98, 181)', '2px'], '菜单移焦期间仍绘制主题色外框')
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  }
  await scenario('自绘菜单打开、Esc、点击复制后格区继续高亮并可复制', async page => {
    const end = await selectRow(page)
    await page.mouse.click(end.x, end.y, { button: 'right' })
    assert.ok(await page.locator(command('copy')).isVisible())
    assert.equal((await readCopy(page, true, null)).text, selectedRow)
    await page.keyboard.press('Escape')
    assert.equal(await page.locator(menu).count(), 0)
    assert.equal((await page.evaluate(() => window.readReading())).regionCellCount, 2)
    await page.mouse.click(end.x, end.y, { button: 'right' })
    await page.locator(command('copy')).click()
    assert.equal(await page.evaluate(() => window.readHostMessages().findLast(m => m.kind === 'clipboard.write').text), selectedRow)
    assert.equal((await readCopy(page)).text, selectedRow)
    await page.keyboard.press('Escape')
    assert.equal((await page.evaluate(() => window.readReading())).regionCellCount, 0)
  }, table)
  await scenario('右键菜单暂时移走 Webview 焦点，返回的复制命令仍只复制高亮格', async page => {
    await openRowMenu(page)
    assert.equal((await readCopy(page, true, null)).text, selectedRow)
    await page.evaluate(() => window.dispatchEvent(new Event('blur')))
    assert.equal((await page.evaluate(() => window.readReading())).regionCellCount, 0)
  }, table)
  await scenario('右键菜单关闭后焦点留在 body，Esc 仍能清框并归还复制', async page => {
    await openRowMenu(page)
    assert.ok(await page.evaluate(() => document.activeElement === document.body))
    await page.keyboard.press('Escape')
    assert.equal((await page.evaluate(() => window.readReading())).regionCellCount, 0)
    assert.equal((await readCopy(page, false, null)).text, 'sentinel')
  }, table)
  await scenario('跨格交给格区，回首格/拖出转线性，表外扫入不激活，长选不扩大到整表', async page => {
    const start = await point(page.locator(root + ' td').first(), 2)
    const other = await point(page.locator(root + ' td').nth(1), 2)
    await down(page, start)
    await page.mouse.move(other.x, other.y, { steps: 4 })
    assert.equal((await page.evaluate(() => window.readReading())).regionCellCount, 2)
    await page.mouse.move(start.x, start.y)
    assert.equal((await page.evaluate(() => window.readReading())).regionCellCount, 0)
    await page.mouse.move(other.x, other.y)
    await page.mouse.up()
    assert.match((await readCopy(page)).text, /\| begin \| end \|/)
    const before = await point(page.locator(root + ' p').first(), 3)
    await down(page, before)
    await page.mouse.move(other.x, other.y)
    assert.equal((await page.evaluate(() => window.readReading())).regionCellCount, 0)
    await page.mouse.up()
    await page.evaluate(() => getSelection().removeAllRanges())
    await down(page, start)
    await page.mouse.move(other.x, other.y)
    await page.mouse.move(other.x, other.y + 100)
    assert.equal((await page.evaluate(() => window.readReading())).regionCellCount, 0)
    await wheel(page, 2500)
    await page.mouse.up()
    const copy = await readCopy(page)
    assert.match(copy.text, /^gin\tend\n\nParagraph 001/)
    assert.doesNotMatch(copy.html, /Name|Value|begin/)
  }, table)

  await scenario('标题折叠清理，重选不包含隐藏正文；销毁后不拦截', async page => {
    const start = await point(page.locator(root + ' p').first(), 3)
    await down(page, start)
    await wheel(page, 3000)
    await page.mouse.up()
    await scroll(page, 0)
    assert((await state(page)).paint.visibleRects > 0)
    await page.locator(root + ' .vsidian-reading-fold-arrow').first().evaluate(el => el.click())
    await settle(page)
    assert.equal((await state(page)).paint, undefined)
    await down(page, start)
    await wheel(page, 3000)
    await page.mouse.up()
    const copy = await readCopy(page)
    assert.doesNotMatch(copy.html, /secret/)
    assert.match(copy.html, /<h2>visible/)
    await page.evaluate(() => window.controller.dispose())
    await page.keyboard.press('Control+C')
    assert.equal(await page.evaluate(() => window.copies.at(-1)[1]), false)
  }, 'beginning\n\n## folded\n\nsecret\n\n## visible\n\n' + doc)

  await scenario('文本引用：同窗、着色和重叠保留短选，正反向滚选按载荷行列完整复制', async page => {
    const lines = Array.from({ length: 240 }, (_, i) => 'source' + String(i).padStart(3, '0') + ' value 😀')
    await page.evaluate(text => {
      const host = document.body.appendChild(document.createElement('div'))
      host.id = 'ref'
      host.style.cssText = 'position:fixed;inset:0;overflow:auto;background:white;z-index:3000'
      window.textRef = window.mountText(host, text)
    }, lines.join('\n'))
    const first = page.locator('#ref .vsidian-text-line').nth(1).locator('span')
    const pt = await point(first, 3)
    await down(page, pt)
    await page.mouse.move(pt.x + 40, pt.y)
    await page.mouse.up()
    const short = await page.evaluate(() => getSelection().toString())
    assert(short)
    await scroll(page, 2, '#ref')
    await page.evaluate(() => window.textRef.applyTokens('textmate', ['red'], [1, 3, 2, 0, 0]))
    assert.equal(await page.evaluate(() => getSelection().toString()), short)
    assert.equal((await readCopy(page, false)).text, short)
    await page.evaluate(() => getSelection().removeAllRanges())
    await scroll(page, 0, '#ref')
    const anchor = await hit(page, pt)
    await down(page, pt)
    await wheel(page, 3100, '#ref')
    const head = await hit(page, pt)
    await page.mouse.up()
    const expected = lines.slice(1, lines.indexOf(head.row) + 1)
    expected[0] = anchor.row.slice(anchor.col)
    expected[expected.length - 1] = head.row.slice(0, head.col)
    const data = await readCopy(page)
    assert.equal(data.text, expected.join('\n'))
    assert.equal(data.html, '')
    await scroll(page, 0, '#ref')
    assert.equal((await readCopy(page)).text, data.text)
    await page.keyboard.press('Escape')
    await scroll(page, 3100, '#ref')
    await down(page, pt)
    await wheel(page, -3100, '#ref')
    await page.mouse.up()
    assert.equal((await readCopy(page)).text, data.text)
    await page.evaluate(() => window.textRef.dispose())
    assert(await page.evaluate(() => getSelection().isCollapsed))
  })
  await scenario('原子嵌入不复制子正文；回收不重开资源，点击嵌入、代码按钮及输入框由各自接管', async page => {
    const load = async () => page.evaluate(() => {
      const req = window.readHostMessages().findLast(m => m.kind === 'hover.request')
      if (!req) throw new Error('missing hover.request')
      const text = 'nested text'
      window.controller.handleHostMessage({
        kind: 'hover.result', reqId: req.reqId, instanceId: req.instanceId, ok: true, contentKind: 'text',
        target: { fsPath: 'D:/notes/a.txt', relPath: 'a.txt' }, version: 5, text,
        range: { start: 0, end: text.length }, scope: { kind: 'full' },
        textNav: { languageId: 'typescript', hasWindow: false, beginLine: 1, endLine: 1, locateLine: 1,
          jumpLine: 1, totalLines: 1, lineNumbers: true },
      })
    })
    await load()
    const nested = page.locator(root + ' .vsidian-embed-card .vsidian-text-line')
    await nested.waitFor()
    const start = await point(page.locator(root + ' p').first(), 3)
    await down(page, start)
    await wheel(page, 3400)
    await page.mouse.up()
    assert.equal(await nested.count(), 0)
    const requests = () => page.evaluate(() => window.readHostMessages().filter(m =>
      ['hover.request', 'hover.tokens.request', 'image.request', 'graphic.request'].includes(m.kind)).length)
    const before = await requests()
    const copy = await readCopy(page)
    assert.match(copy.text, /^inning\n\n!\[\[a.txt\]\]\n\nconst n = 1/)
    assert.doesNotMatch(copy.html, /nested text|vsidian-|<img|<button|<input/)
    assert.equal(await requests(), before)
    await scroll(page, 0)
    if (await nested.count() === 0) await load()
    await nested.waitFor()
    await page.evaluate(() => {
      for (const target of ['.vsidian-code-card-header button', '.vsidian-embed-card', 'input']) {
        const selector = '.vsidian-view-reading[tabindex="0"] ' + target
        const event = new ClipboardEvent('copy', { bubbles: true, cancelable: true, clipboardData: new DataTransfer() })
        if (!document.querySelector(selector)?.dispatchEvent(event)) throw new Error('copy hijacked: ' + selector)
      }
    })
    assert((await state(page)).paint.visibleRects > 0)
    assert.equal(await nested.evaluate(el => getComputedStyle(el).userSelect), 'none', '长选投影不跨入卡内正文')
    const a = await point(nested.locator('span'), 1)
    const b = await point(nested.locator('span'), 6)
    await down(page, a)
    await page.mouse.move(b.x, b.y, { steps: 4 })
    await page.mouse.up()
    assert.notEqual(await nested.evaluate(el => getComputedStyle(el).userSelect), 'none')
    assert.equal((await readCopy(page, false)).text, 'ested')
    assert.equal((await state(page)).paint, undefined)
    await page.locator(root + ' input').evaluate(input => { input.focus(); input.select() })
    assert.equal((await readCopy(page, false)).text, 'own input')
  }, 'beginning\n\n![[a.txt]]\n\n```js\nconst n = 1\n```\n\n<input value="own input">\n\n' + doc)

  await scenario('按住期间上方图片迟到，补偿后仍以指针实际命中为终点', async page => {
    const pt = await point(page.locator(root + ' p').nth(1), 3)
    await down(page, pt)
    await wheel(page, 3500)
    await page.evaluate(() => {
      const block = document.querySelector('.vsidian-view-reading .vsidian-reading-block:nth-child(10)')
      window.controller.handleHostMessage({ kind: 'reading.test.image', srcStart: Number(block.dataset.vsidianSrcStart),
        initialHeightPx: 20, finalHeightPx: 165, delayMs: 180 })
    })
    await settle(page)
    const before = await hit(page, pt)
    const y = () => page.locator(root + ' p').filter({ hasText: before.row }).evaluate(el => el.getBoundingClientRect().top)
    const top = await y()
    await page.waitForFunction(() => document.querySelector('img[alt="vsidian-perf-test"]')?.height === 165)
    await settle(page)
    const delta = Math.abs(await y() - top)
    console.log('image anchor delta', delta)
    assert(delta <= 2)
    assert.deepEqual(await hit(page, pt), before)
    await page.mouse.up()
    const result = await readCopy(page)
    assert.equal(result.paragraphs.at(-1), before.row.slice(0, before.col))
  })

  await scenario('切换到文字引用内部的真实长选不写入主文档，也不夹带行号', async page => {
    const lines = Array.from({ length: 210 }, (_, i) => 'token' + String(i).padStart(3, '0') + ' body')
    await page.evaluate(text => {
      const req = window.readHostMessages().findLast(m => m.kind === 'hover.request')
      window.controller.handleHostMessage({
        kind: 'hover.result', reqId: req.reqId, instanceId: req.instanceId, ok: true, contentKind: 'text',
        target: { fsPath: 'D:/notes/a.txt', relPath: 'a.txt' }, version: 5, text,
        range: { start: 0, end: text.length }, scope: { kind: 'full' },
        textNav: { languageId: 'typescript', hasWindow: true, beginLine: 501, endLine: 710,
          locateLine: 501, jumpLine: 501, totalLines: 750, lineNumbers: true },
      })
    }, lines.join('\n'))
    const selector = root + ' .vsidian-embed-card-scroll'
    const textRow = page.locator(selector + ' .vsidian-text-line').nth(1)
    await textRow.waitFor()
    const start = await point(textRow.locator('span'), 3)
    await down(page, start)
    await wheel(page, 2600, selector)
    const end = await hit(page, start)
    await page.mouse.up()
    const data = await readCopy(page)
    const i = lines.indexOf(end.row)
    assert(i > 70)
    assert.equal(data.text, [lines[1].slice(3), ...lines.slice(2, i), lines[i].slice(0, end.col)].join('\n'))
    assert.equal(data.html, '')
    assert.equal((await state(page)).paint, undefined)
    await page.evaluate(() => window.controller.handleHostMessage({ kind: 'view.mode.set', mode: 'live' }))
    await settle(page)
    assert(await page.evaluate(() => getSelection().isCollapsed), '切换模式须清掉子文档投影')
    await page.evaluate(() => window.controller.handleHostMessage({ kind: 'view.mode.set', mode: 'reading' }))
    await scroll(page, 4100)
    assert.equal(await textRow.count(), 0)
    assert(await page.evaluate(() => getSelection().isCollapsed))
  }, '![[a.txt#range=501-710]]\n\n' + doc)

  await scenario('vsidianPR816-001：主 Reading 嵌入 Markdown 引用卡内 300 段长滚跨回收，主子隔离且双向/重挂完整复制', async page => {
    const cardRows = Array.from({ length: 300 }, (_, i) => 'CardPara ' + String(i + 1).padStart(3, '0') + ' embed alpha beta.')
    const cardDoc = cardRows.map(row => row.replace('alpha', '**alpha**')).join('\n\n')
    await page.evaluate(text => {
      const req = window.readHostMessages().findLast(m => m.kind === 'hover.request')
      if (!req) throw new Error('missing hover.request for b.md')
      window.controller.handleHostMessage({
        kind: 'hover.result', reqId: req.reqId, instanceId: req.instanceId, ok: true, contentKind: 'markdown',
        target: { fsPath: 'D:/notes/b.md', relPath: 'b.md' }, version: 3, text,
        range: { start: 0, end: text.length }, scope: { kind: 'full' },
      })
    }, cardDoc)
    const cardScroll = root + ' .vsidian-embed-card-scroll'
    const cardP = page.locator(cardScroll + ' p')
    await cardP.nth(1).waitFor()
    const start = await point(cardP.nth(1), 4)
    await down(page, start)
    await wheel(page, 180, cardScroll)
    assert.match(await page.evaluate(() => getSelection().toString()), /^Para 002/)
    await wheel(page, 3300, cardScroll)
    assert.equal(await cardP.filter({ hasText: 'CardPara 002' }).count(), 0, '卡内起始段必须已被回收')
    const end = await hit(page, start)
    const last = cardRows.indexOf(end.row)
    assert(last > 40, `卡内长滚终点应跨出虚拟窗口，实际 last=${last}`)
    const expected = cardRows.slice(1, last + 1)
    expected[0] = expected[0].slice(4)
    expected[last - 1] = end.row.slice(0, end.col)
    // 主 Reading 与子卡片选区严格隔离：主文档 painting 仍为空，且卡内挂载块保持虚拟化上限
    assert.equal((await state(page)).paint, undefined)
    const mountedInCard = await page.locator(cardScroll + ' .vsidian-reading-block').count()
    assert(mountedInCard > 0 && mountedInCard < 65, `卡内挂载块数应受虚拟化约束，实际 ${mountedInCard}`)
    await page.mouse.up()
    await settle(page)
    const copied = await readCopy(page)
    assert.equal(copied.text, expected.join('\n\n'))
    assert.deepEqual(copied.paragraphs, expected)
    assert.equal(copied.bold, expected.length - 1)
    // 滚回卡内顶部重挂：保留起点且不扩选
    await scroll(page, 0, cardScroll)
    assert.match(await page.evaluate(() => getSelection().toString()), /^Para 002/)
    assert.equal((await readCopy(page)).text, copied.text)
    // 切离 Reading 模式清掉卡内子选区，且不留陈旧拦截
    await page.evaluate(() => window.controller.handleHostMessage({ kind: 'view.mode.set', mode: 'live' }))
    await settle(page)
    assert(await page.evaluate(() => getSelection().isCollapsed), '切模式必须清理 Markdown 引用卡子选区')
  }, '![[b.md]]\n\n' + doc)

  await scenario('重挂原本展开的 details 不是折叠变化；实际折叠时才清选', async page => {
    const pt = await point(page.locator(root + ' p').first(), 4)
    await down(page, pt)
    await wheel(page, 2900)
    await page.mouse.up()
    const old = await readCopy(page)
    assert.match(old.text, /inside/)
    await scroll(page, 0)
    assert.equal((await readCopy(page)).text, old.text)
    await page.locator(root + ' details').evaluate(el => { el.open = false })
    await settle(page)
    assert.equal((await state(page)).paint, undefined)
  }, 'beginning\n\n<details open><summary>Detail</summary>\n\ninside\n\n</details>\n\n' + doc)

  const peaks = []
  for (const count of [300, 3000]) {
    await scenario('活跃选区 10 轮整窗往返及 DOM 峰值：' + count, async page => {
      const pt = await point(page.locator(root + ' p').nth(1), 4)
      const initial = await state(page)
      await down(page, pt)
      await wheel(page, 230)
      const peak = { blocks: 0, nodes: 0 }
      await page.evaluate(() => {
        const el = document.querySelector('.vsidian-view-reading')
        window.observe = new MutationObserver(() => {
          window.peakNodes = Math.max(window.peakNodes ?? 0, el.querySelectorAll('*').length)
        })
        window.observe.observe(el, { childList: true, subtree: true })
      })
      for (let i = 0; i < 10; i++) {
        await scroll(page, (i + 1) * count * 2.5)
        const during = await state(page)
        assert(during.paint.visibleRects > 0)
        peak.blocks = Math.max(peak.blocks, during.blocks)
        peak.nodes = Math.max(peak.nodes, during.nodes)
        if (i < 9) await scroll(page, 0)
      }
      await scroll(page, 1e7)
      await settle(page)
      const bottom = await state(page)
      assert(bottom.paint.visibleRects > 0)
      assert.equal(bottom.parses, 1)
      await page.mouse.up()
      const end = await hit(page, pt)
      const started = performance.now()
      const result = await readCopy(page)
      const ms = Math.round(performance.now() - started)
      assert.equal(result.paragraphs.length, parseInt(end.row.slice(10), 10) - 1)
      assert.equal(result.paragraphs.at(-1), end.row.slice(0, end.col))
      assert.equal(result.text, result.paragraphs.join('\n\n'))
      peak.nodes = Math.max(peak.nodes, await page.evaluate(() => { window.observe.disconnect(); return window.peakNodes }))
      peaks.push(peak)
      await page.keyboard.press('Escape')
      await scroll(page, 0)
      const final = await state(page)
      console.log('DOM', { count, peak, initial, final, copyRoundTripMs: ms, copied: result.paragraphs.length })
      assert(peak.blocks < 65 && peak.nodes < 200)
      assert(final.nodes <= initial.nodes * 1.5 && final.blocks <= initial.blocks * 1.5)
      assert.equal(final.parses, 1)
      assert.equal(final.paint, undefined)
      if (count === 3000) {
        assert(peak.blocks <= peaks[0].blocks * 2 && peak.nodes <= peaks[0].nodes * 2)
      }
    }, Array.from({ length: count }, (_, i) =>
      'Paragraph ' + String(i + 1).padStart(3, '0') + ' reading **alpha** beta gamma.').join('\n\n'))
  }
} finally { await browser.close() }
