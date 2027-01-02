// 复用插入菜单的生产控制器 / edit.ack 宿主。跨屏用例不能依赖两端 DOM 同时在场。
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build, artifactPath, chromium } from './runtime.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const output = artifactPath(root, 'footnotes/footnotes.js')
await build({ entryPoints: [path.join(root, 'test/browser/calloutPlanFixture.ts')],
  bundle: true, outfile: output, format: 'iife',
  loader: { '.svg': 'file' }, assetNames: 'assets/[name]' })
const dict = artifactPath(root, 'footnotes/zh-cn.mjs')
await build({ entryPoints: [path.join(root, 'src/shared/locales/zh-cn.ts')], bundle: true, outfile: dict, format: 'esm' })
const { zhCn } = await import(pathToFileURL(dict).href)

const browser = await chromium.launch({ headless: true, channel: process.env.VSIDIAN_TEST_BROWSER_CHANNEL || undefined })
try {
  const page = await browser.newPage({ viewport: { width: 760, height: 490 } })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  const island = JSON.stringify({ lang: 'zh-cn', messages: zhCn }).replace(/</g, '\\u003c')
  await page.setContent(`<div id="app"></div><script type="application/json" id="vsidian-locale">${island}</script>`)
  await page.addStyleTag({ path: output.replace(/\.js$/, '.css') })
  await page.addScriptTag({ path: output })
  const text = '第一处[^甲]，第二处[^甲]。^[行内 **补注**] 尾。\n\n' +
    '跨屏段落。\n\n'.repeat(320) + '[^甲]: 一条**注释**\n  与续行'
  await page.evaluate(text => { window.installTooltipCard(); window.initCalloutPlan(text) }, text)
  const live = page.locator('.cm-content .vsidian-footnote-ref')
  const read = page.locator('.vsidian-view-reading .vsidian-footnote-ref')
  const selection = () => page.evaluate(() => window.readMenu().selection.from)
  const mode = mode => page.evaluate(mode => window.post({ kind: 'view.mode.set', mode }), mode)
  const edits = () => page.evaluate(() => window.sent().filter(m => m.kind === 'edit.request').length)
  const preview = page.locator('.vsidian-tooltip--shown')
  async function replaceDoc(text) {
    await page.evaluate(text => {
      const view = window.controller.getView()
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text }, selection: { anchor: 0 } })
      window.locate(0)
    }, text)
  }
  await live.first().waitFor({ timeout: 3000 })
  assert.deepEqual(await live.allTextContents(), ['1', '1', '2'])
  await live.first().hover()
  await preview.waitFor({ timeout: 2000 })
  assert.match(await preview.innerText(), /续行/)
  assert.equal(await preview.locator('strong').textContent({ timeout: 1000 }), '注释')
  await live.nth(1).click()
  assert.equal(await selection(), text.indexOf('一条'))
  assert.equal(await page.locator('.cm-content .vsidian-strong').innerText({ timeout: 1000 }), '注释')
  await page.locator('.cm-content .vsidian-footnote-back').last().click()
  assert.equal(await selection(), text.indexOf('。^['))
  assert.match(await page.locator('.cm-content').innerText(), /第二处\[\^甲\]/)
  await live.last().click()
  assert.equal(await selection(), text.indexOf('行内'))
  await page.evaluate(() => window.locate(0))
  await mode('reading')
  await read.first().waitFor()
  assert.deepEqual(await read.allTextContents(), ['1', '1', '2'])
  assert.equal(await page.locator('.vsidian-footnotes').count(), 0)
  await read.last().hover()
  await preview.waitFor({ timeout: 2000 })
  assert.match(await preview.innerText(), /补注/)
  await read.first().click()
  const notes = page.locator('.vsidian-footnotes')
  await notes.waitFor({ timeout: 3000 })
  assert.deepEqual(await notes.locator('strong').allTextContents(), ['注释', '补注'])
  await notes.locator('.vsidian-footnote-back').nth(1).click()
  await read.nth(1).waitFor()
  assert.equal(await read.nth(1).evaluate(el => document.activeElement === el), true)
  assert.equal(await edits(), 0)
  await mode('live')
  await page.evaluate(() => {
    window.setSelection(0, 3)
    window.post({ kind: 'ui.command', op: 'footnoteInsert' })
  })
  const result = await page.evaluate(() => window.readMenu())
  assert.equal(result.text, '第一处[^1]' + text.slice(3) + '\n\n[^1]: ')
  assert.equal(result.selection.from, result.text.length)
  assert.equal(await edits(), 1)
  await page.evaluate(() => window.locate(0))
  await page.keyboard.type('[^')
  const suggest = page.locator('.vsidian-footnote-suggest')
  // 远距离定位触发的滚动通知可能晚于首键，不能关掉已出现在视口内的候选。
  await page.evaluate(() => window.controller.getView().scrollDOM.dispatchEvent(new Event('scroll')))
  await suggest.waitFor({ timeout: 2000 })
  await page.keyboard.insertText('甲')
  await page.keyboard.press('Enter')
  assert.ok((await page.evaluate(() => window.readMenu().text)).startsWith('[^甲]第一处'))
  await page.evaluate(() => window.locate(0))
  await page.keyboard.type('[^')
  await page.keyboard.press('Escape')
  assert.equal(await suggest.count(), 0)
  await page.evaluate(() => window.locate(window.readMenu().text.indexOf('一处')))
  await page.keyboard.type('[^new')
  await page.keyboard.press('Enter')
  const fresh = await page.evaluate(() => window.readMenu())
  assert.ok(fresh.text.includes('[^new]一处') && fresh.text.endsWith('\n\n[^new]: '), fresh.text.slice(-45))
  assert.equal(fresh.selection.from, fresh.text.length)
  // 修改定义立即更新屏外引用；重挂载后右键命中的仍是这一处。
  await page.keyboard.insertText('新正文')
  await page.evaluate(() => window.locate(0))
  const added = page.locator('.cm-content .vsidian-footnote-ref[data-tooltip="新正文"]')
  await added.click({ button: 'right', timeout: 3000 })
  await page.locator('[data-vsidian-command="footnoteDelete"]').click({ timeout: 2000 })
  assert.ok(!(await page.evaluate(() => window.readMenu().text)).includes('[^new]'))
  for (const fraction of [0.5, 0.2, 0.8]) {
    await replaceDoc('正文[^a][^b]。\n\n[^a]: 甲\n[^b]: 乙')
    const second = live.nth(1)
    const box = await second.boundingBox()
    await second.click({ button: 'right', position: { x: box.width * fraction, y: box.height / 2 } })
    await page.locator('[data-vsidian-command="footnoteDelete"]').click({ timeout: 2000 })
    assert.equal(await page.evaluate(() => window.readMenu().text), '正文[^a]。\n\n[^a]: 甲')
  }
  await replaceDoc('$x$')
  await page.evaluate(() => window.locate(2))
  await page.keyboard.type('[^')
  assert.equal(await suggest.count(), 0, '行内公式不能生成脚注候选')
  // 两个入口共用同一笔插入。先等手输内容已确认，避免把它的出站算在操作上。
  const idle = () => page.waitForFunction(() => !window.controller.hasPendingLocalInput())
  for (const fromSuggest of [false, true]) {
    for (const closed of [true, false]) {
      const source = 'Sentence here.\n\n```text\nsample' + (closed ? '\n```' : '')
      await replaceDoc(source)
      await page.evaluate(() => window.locate(8))
      if (fromSuggest) {
        await page.keyboard.type('[^new')
        await suggest.waitFor({ timeout: 2000 })
      }
      await idle()
      const before = await page.evaluate(() => window.readMenu())
      const count = await edits()
      if (fromSuggest) await page.keyboard.press('Enter')
      else await page.evaluate(() => window.post({ kind: 'ui.command', op: 'footnoteInsert' }))
      await idle()
      const after = await page.evaluate(() => window.readMenu())
      if (!closed) {
        assert.equal(after.text, before.text, '未闭合的围栏不能吞掉脚注定义')
        assert.deepEqual(after.selection, before.selection)
        assert.equal(await edits(), count)
        const warning = page.locator('.vsidian-toast[data-severity=warning]')
        assert.equal(await warning.innerText({ timeout: 1000 }), zhCn['footnote.cannotInsert'])
      } else {
        const ref = fromSuggest ? '[^new]' : '[^1]'
        assert.equal(after.text, 'Sentence' + ref + source.slice(8) + '\n\n' + ref + ': ')
        assert.equal(after.selection.from, after.text.length)
        assert.equal(await edits(), count + 1)
        await mode('reading')
        await read.first().waitFor({ timeout: 2000 })
        assert.deepEqual(await read.allTextContents(), ['1'])
        await mode('live')
      }
    }
  }
  const mixed = '| 章节 | 位置 |\n| --- | --- |\n| 序言[^s] | ^[表格注] |\n\n> [!tip]\n> 详见[^s]\n\n尾注[^s]\n\n[^s]: 见**目录**。\n[^a|b]: 带管道'
  await replaceDoc(mixed)
  await page.locator('.vsidian-table-grid-cell .vsidian-footnote-ref').first().waitFor({ timeout: 2000 })
  assert.deepEqual(await live.allTextContents(), ['1', '2', '1', '1'])
  await page.evaluate(at => window.locate(at), mixed.indexOf('言'))
  await page.locator('.vsidian-table-cell-input:focus').waitFor({ state: 'attached', timeout: 2000 })
  await page.keyboard.type('[^')
  await suggest.waitFor({ timeout: 2000 })
  assert.deepEqual(await suggest.locator('b').allTextContents(), ['s', 'a|b'])
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  const escaped = '[^a\\|b]'
  assert.ok((await page.evaluate(() => window.readMenu().text)).includes('序' + escaped + '言'))
  await page.evaluate(() => window.locate(0))
  assert.equal(await page.locator('.vsidian-table-grid-cell').count(), 4)
  assert.deepEqual(await live.allTextContents(), ['1', '2', '3', '2', '2'])
  await live.first().click()
  assert.equal(await selection(), mixed.indexOf('带管道') + escaped.length)
  await page.locator('.cm-content .vsidian-footnote-back').last().click()
  assert.equal(await selection(), mixed.indexOf('言') + escaped.length)
  await page.evaluate(at => window.locate(at), mixed.indexOf('a|b') + escaped.length)
  await page.locator('.cm-content .vsidian-footnote-source').click({ modifiers: ['Control'] })
  assert.equal(await selection(), mixed.indexOf('言') + escaped.length)
  await mode('reading')
  await read.first().waitFor()
  assert.deepEqual(await read.allTextContents(), ['1', '2', '3', '2', '2'])
  await read.first().click()
  await notes.locator('.vsidian-footnote-back').first().click()
  assert.equal(await read.first().evaluate(el => document.activeElement === el), true)
  const counts = []
  for (const count of [200, 2000]) {
    await mode('live')
    const doc = Array.from({ length: count }, (_, i) => `段${i + 1}^[注释${i + 1}]`).join('\n\n')
    await replaceDoc(doc)
    await mode('reading')
    await read.first().waitFor()
    for (const n of [1, Math.floor(count / 2), count]) {
      await page.evaluate(offset => window.locate(offset), doc.indexOf('段' + n + '^'))
      const ref = read.filter({ hasText: new RegExp('^' + n + '$') })
      await ref.click({ timeout: 3000 })
      const target = page.locator('.vsidian-footnotes li:focus')
      assert.ok((await target.innerText({ timeout: 3000 })).startsWith('注释' + n + ' '))
      if (n === count) counts.push(await notes.locator('li').count())
      await target.locator('button').first().click()
      assert.ok(await ref.evaluate(el => document.activeElement === el && el.getBoundingClientRect().top < innerHeight))
    }
  }
  assert.ok(counts[1] <= counts[0] * 2 && counts[1] < 200, '固定视口脚注数：' + counts)
  console.log('脚注规模 200 / 2000，文末实际挂载：', counts)
  // 定义与续行的排版不依赖是否生成了引用编号；编辑引用只改变回跳按钮。
  await mode('live')
  await replaceDoc('正文[^a]\n\n[^a]: 已引用\n  已引用续行\n\n[^unused]: 暂未引用\n  未引用续行\n\n普通段落')
  const notePaint = () => page.evaluate(() => {
    const rows = [...document.querySelectorAll('.cm-content .cm-line')].filter(el => el.textContent.trim())
    return {
      sizes: rows.map(row => parseFloat(getComputedStyle(row).fontSize)),
      backs: document.querySelectorAll('.cm-content .vsidian-footnote-back').length,
    }
  })
  for (const priority of ['override', 'fallback']) for (const scale of [0.6, undefined]) {
    await page.evaluate(values => window.post({ kind: 'settings.changed', values }), {
      'appearance.font.size': 20, 'appearance.font.priority': priority,
      ...(scale ? { 'appearance.scale.footnote': scale } : {}),
    })
    const size = scale ? 12 : 18
    const sizes = [20, size, size, size, size, 20]
    assert.deepEqual(await notePaint(), { sizes, backs: 1 }, `${priority} / ${size}px：所有有效脚注定义及续行`)
    for (const add of [true, false]) {
      await page.evaluate(add => {
        const view = window.controller.getView()
        const ref = '[^unused]'
        const end = view.state.doc.line(1).to
        view.dispatch({ changes: add ? { from: end, insert: ref } : { from: end - ref.length, to: end } })
      }, add)
      assert.deepEqual(await notePaint(), { sizes, backs: add ? 2 : 1 })
    }
  }
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}
