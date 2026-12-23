import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { artifactPath, build, chromium, loadFixtureScript } from './runtime.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const bundle = artifactPath(root, 'menuPreview/preview.js')
await build({ entryPoints: [path.join(root, 'test/browser/menuPreviewFixture.ts')],
  bundle: true, outfile: bundle, format: 'iife', loader: { '.svg': 'file' } })
const browser = await chromium.launch({ headless: true, channel: process.env.VSIDIAN_TEST_BROWSER_CHANNEL || undefined })
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, reducedMotion: 'reduce' })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.setContent('<body style="--vscode-focusBorder: blue; --vscode-errorForeground: red"><div id="app"></div></body>')
  await page.addStyleTag({ path: bundle.replace(/\.js$/, '.css') })
  await loadFixtureScript(page, bundle)
  const box = page.locator('.vsidian-menu-preview')
  const button = c => page.locator('[data-vsidian-command="' + c + '"]')
  const settle = () => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
  const check = async (kind, scope, { x, y, width, height }) => {
    await settle()
    assert.equal(await box.count(), 1, kind + ':' + scope)
    const paint = await box.evaluate(node => {
      const style = getComputedStyle(node)
      // color-mix 的 CSSOM 序列化在浏览器间有差异，直接比较实际 RGBA。
      const ctx = document.createElement('canvas').getContext('2d')
      ctx.fillStyle = style.backgroundColor
      ctx.fillRect(0, 0, 1, 1)
      return [node.dataset.kind, node.dataset.scope, style.pointerEvents, [...ctx.getImageData(0, 0, 1, 1).data],
        style.borderTopWidth, style.animationName]
    })
    // 10% 对应 25.5；Chromium 的浮点颜色转换可能落在相邻的任一整数。
    const alpha = paint[3][3]
    assert.ok(Math.abs(alpha - (kind === 'hit' ? 0.06 : kind === 'insert' ? 1 : 0.10) * 255) <= 0.5, JSON.stringify(paint))
    assert.deepEqual(paint, [kind, scope, 'none', kind === 'danger' ? [255, 0, 0, alpha] : [0, 0, 255, alpha],
    kind === 'insert' ? '0px' : '1px', 'none'])
    const actual = await box.boundingBox()
    for (const [key, expected] of Object.entries({ x, y, width, height })) {
      assert.ok(Math.abs(actual[key] - expected) < 1, kind + ':' + scope + ' ' + key + ' ' + actual[key] + ' != ' + expected)
    }
  }
  for (const mode of ['reading', 'live']) {
    await page.mouse.move(0, 0)
    await page.evaluate(m => window.mount(m), mode)
    await settle()
    const rows = page.locator(mode === 'live' ? '.vsidian-table-grid-row' : 'tr')
    const cell = (r, c) => rows.nth(r).locator(mode === 'live' ? '.vsidian-table-grid-cell' : 'th,td').nth(c).boundingBox()
    const hit = await cell(1, 1)
    const start = await cell(0, 0), end = await cell(2, 2)
    const table = { x: start.x, y: start.y, width: end.x + end.width - start.x, height: end.y + end.height - start.y }
    const row = { ...hit, x: table.x, width: table.width }
    const column = { ...hit, y: table.y, height: table.height }
    const before = await page.evaluate(() => window.selection())
    await check('hit', 'cell', hit)
    await button('copyRow').hover()
    await check('scope', 'row', row)
    await button('copyRow').focus()
    await page.keyboard.press('ArrowDown')
    await check('scope', 'column', column)
    await button('copyTable').hover()
    await check('scope', 'table', table)
    await button('disabled').hover()
    await check('hit', 'cell', hit)
    if (mode === 'live') {
      for (const [command, scope, rect] of [['deleteRow', 'row', row], ['deleteColumn', 'column', column], ['deleteTable', 'table', table]]) {
        await button(command).hover()
        await check('danger', scope, rect)
      }
      for (const [command, y] of [['insertRowAbove', row.y], ['insertRowBelow', row.y + row.height]]) {
        await button(command).hover()
        await check('insert', 'row', { ...row, y: y - 1, height: 2 })
      }
      for (const [command, x] of [['insertColumnLeft', column.x], ['insertColumnRight', column.x + column.width]]) {
        await button(command).hover()
        await check('insert', 'column', { ...column, x: x - 1, width: 2 })
      }
    } else {
      await button('section').hover()
      await check('scope', 'custom', { ...table, height: (await cell(4, 1)).y + (await cell(4, 1)).height - start.y })
    }
    await page.mouse.move(0, 0)
    await check('hit', 'cell', hit)
    assert.deepEqual(await cell(1, 1), hit)
    assert.deepEqual(await page.evaluate(() => window.selection()), before)
    if (mode === 'live') {
      await page.evaluate(() => window.mount('live', false, 0))
      await button('insertRowAbove').hover()
      await check('insert', 'row', { ...row, y: start.y + start.height - 1, height: 2 })
      await page.locator('.cm-scroller').evaluate(scroller => {
        scroller.style.height = '150px'
        scroller.scrollTop = 24
      })
      await page.waitForFunction(() => document.querySelector('.cm-scroller').scrollTop === 24)
      await check('insert', 'row', { ...row, y: start.y + start.height - 25, height: 2 })
    } else {
      const port = page.locator('table').first()
      await port.evaluate(table => {
        table.classList.add('vsidian-reading-table-single-line')
        table.style.width = '64px'
        table.scrollLeft = 16
      })
      const visible = await port.boundingBox()
      await button('copyRow').hover()
      await check('scope', 'row', { ...row, x: visible.x, width: visible.width })
    }
    await page.evaluate(() => window.unmount())
    await settle()
    assert.equal(await box.count(), 0)
  }
  await page.mouse.move(0, 0)
  // 预览已经排帧、菜单控制器尚未回收的窗口：不得用旧位置读取新文档。
  await page.evaluate(() => window.mount('live'))
  await button('copyColumn').hover()
  await settle()
  assert.equal(await box.getAttribute('data-scope'), 'column')
  await button('copyRow').evaluate(button => {
    button.focus()
    window.replaceDoc('新版本')
  })
  await settle()
  assert.deepEqual(errors, [])
  assert.equal(await box.count(), 0)
  await page.mouse.move(0, 0)
  await settle()
  assert.equal(await box.count(), 0)
  await page.evaluate(() => window.mount('reading', true))
  await settle()
  assert.equal(await box.count(), 0)
  assert.equal(await page.evaluate(() => getSelection().toString()), 'Y')
  await page.evaluate(() => window.mount('list'))
  const li = await page.locator('li').first().boundingBox()
  const children = await page.locator('li > ul').boundingBox()
  await check('hit', 'hit', { ...li, height: children.y - li.y })
  await button('copySubtree').hover()
  await check('scope', 'custom', li)
  await page.mouse.move(0, 0)
  await page.evaluate(() => window.mount('paragraph'))
  const cursorLine = await page.locator('.cm-line').first().boundingBox()
  await button('heading1').hover()
  await check('scope', 'custom', cursorLine)
  await page.mouse.move(0, 0)
  await page.evaluate(() => window.mount('callout'))
  const callout = await page.locator('.callout').boundingBox()
  await check('hit', 'hit', callout)
  await button('calloutType:note').hover()
  await check('scope', 'hit', callout)
  await button('copyMarkdown').hover()
  const title = await page.locator('.callout-title').boundingBox()
  const body = await page.locator('.callout-content').boundingBox()
  await check('scope', 'hit', { ...title, height: body.y + body.height - title.y })
  await page.mouse.move(0, 0)
  await page.evaluate(() => window.mount('link'))
  const link = await page.locator('#app a').boundingBox()
  await check('hit', 'hit', link)
  await button('copyLinkText').hover()
  await check('scope', 'hit', link)
  await page.mouse.move(0, 0)
  for (const dark of [false, true]) {
    await page.evaluate(dark => {
      document.body.className = dark ? 'vscode-dark' : 'vscode-light'
      document.body.style.setProperty('--vscode-menu-background', dark ? 'black' : 'white')
      document.body.style.setProperty('--vscode-menu-foreground', dark ? 'white' : 'black')
    }, dark)
    const masks = new Set()
    for (const key of ['find', 'editHere', 'foldHeading', 'unfoldHeading']) {
      const icon = button(key).locator('[data-icon="' + key + '"]')
      const png = await icon.screenshot()
      const ink = await page.evaluate(async ({ data, dark }) => {
        const bitmap = await createImageBitmap(await (await fetch('data:image/png;base64,' + data)).blob())
        const ctx = document.createElement('canvas').getContext('2d')
        ctx.drawImage(bitmap, 0, 0)
        const rgba = ctx.getImageData(0, 0, bitmap.width, bitmap.height).data
        return Array.from(rgba).filter((v, i) => i % 4 === 0 && (dark ? v > 96 : v < 159)).length
      }, { data: png.toString('base64'), dark })
      assert.ok(ink >= 16 && ink < 128, key + ' visible ink: ' + ink)
      masks.add(await icon.evaluate(el => getComputedStyle(el).maskImage))
    }
    assert.equal(masks.size, 4)
  }
  assert.deepEqual(errors, [])
  console.log('menuPreview: reading/live geometry, commands, selection and cleanup passed')
} finally {
  await browser.close()
}
