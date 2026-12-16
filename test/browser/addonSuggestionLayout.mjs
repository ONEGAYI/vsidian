// #877 同一 SDK 消费者在声明前后的实际渲染、键盘与回收。
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build, artifactPath, chromium, startFixtureScriptServer } from './runtime.mjs'
import { buildZhLocaleIsland } from './localeIsland.mjs'
import { createSdkBridgePlugin } from '../fixtures/addon-v02/sdk/sdkBridge.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const file = name => artifactPath(root, 'addonSuggestionLayout/' + name)
const bundle = file('editor.js')
const script = file('layout.js')
await build({ entryPoints: [path.join(root, 'test/browser/addonSuggestionControlsFixture.ts')],
  bundle: true, outfile: bundle, format: 'iife',
  loader: { '.woff2': 'file', '.svg': 'file' }, assetNames: 'assets/[name]' })
await build({ entryPoints: [path.join(root, 'test/fixtures/addon-v02/addon/suggestionLayout.ts')],
  bundle: true, outfile: script, format: 'iife', plugins: [createSdkBridgePlugin()] })
const { islandHtml } = await buildZhLocaleIsland(root)
const browser = await chromium.launch({ headless: true, channel: process.env.VSIDIAN_TEST_BROWSER_CHANNEL || undefined })
const addon = await startFixtureScriptServer(script)
try {
  const page = await browser.newPage({ viewport: { width: 760, height: 580 } })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.setContent('<html lang="zh-CN"><body>' + islandHtml + '<div id="app"></div></body></html>')
  await page.addStyleTag({ content: `
    html,body,#app { height:100%; margin:0 }
    body {
      --vscode-font-family: "Segoe UI", "Microsoft YaHei", sans-serif;
      --vscode-widget-border: #d9dee6; --vscode-button-background: #1268b3;
      --vscode-button-foreground: white; --vscode-list-focusBackground: #deefff;
      --vscode-focusBorder: #1268b3; --vscode-descriptionForeground: #536276;
    }
  ` })
  await page.addStyleTag({ path: bundle.replace(/\.js$/, '.css') })
  await page.addScriptTag({ path: bundle })
  const load = (generation, experimental) => page.evaluate(({ url, generation, experimental }) =>
    window.loadControls(url, generation, experimental), { url: addon.url, generation, experimental })
  assert.deepEqual(await load(1), { ok: true, css: [] })
  assert.equal(await page.evaluate(() => window.hasLayout), false)
  assert.equal(await page.evaluate(() => window.hasPreview), false)
  const main = '# 函数与极限\n\n计算表达式的极限时，我们需要以下符号。\n\n![[目标笔记]]\n\n'
  const before = '公式：'
  await page.evaluate(({ main, before }) => window.initEmbedLiveDoc(main, before), { main, before })
  await page.waitForFunction(() => window.embedCardEditorCount() === 1)
  const panel = page.locator('.vsidian-suggestion')
  const input = panel.locator('input')
  const options = panel.locator('[role=option]')
  const selected = panel.locator('[role=option][aria-selected=true]')
  const button = name => panel.getByRole('button', { name, exact: true })
  const focused = el => el.evaluate(node => node === document.activeElement)
  const text = () => page.evaluate(() => window.embedEditorText())
  const key = k => page.keyboard.press(k)
  const type = value => page.keyboard.type(value)
  const grid = () => panel.locator('[role=listbox]').evaluate(el => getComputedStyle(el).display === 'grid')
  const firstLine = () => options.evaluateAll(nodes => nodes.filter(node => node.offsetTop === nodes[0].offsetTop).length)
  const checkVisible = el => el.evaluate(node => {
    const r = node.getBoundingClientRect()
    return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight &&
      node.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))
  })
  const shot = async name => {
    assert.ok(await checkVisible(panel), '整个浮层在可见区域')
    assert.ok(await checkVisible(input))
    assert.ok(await checkVisible(button('插入')))
    await page.screenshot({ path: file(name + '.jpg'), quality: 80 })
  }
  await page.evaluate(n => { window.focusEmbedEditor(); window.selectEmbedRange(n, n) }, before.length)
  await type('grid!')
  assert.ok(await focused(input))
  assert.equal(await grid(), false)
  await key('Escape')
  await page.evaluate(() => window.unloadControls())
  assert.deepEqual(await load(2, ['suggestionLayout']), { ok: true, css: [] })
  assert.equal(await page.evaluate(() => window.hasLayout), true)
  assert.equal(await page.evaluate(() => window.hasPreview), false)
  await page.evaluate(n => window.selectEmbedRange(n, n + 5), before.length)
  await type('grid!')
  assert.ok(await focused(input))
  assert.equal(await grid(), true)
  assert.equal(await firstLine(), 8)
  await key('ArrowRight')
  await key('ArrowRight')
  await key('ArrowDown')
  assert.equal(await selected.getAttribute('data-index'), '9')
  assert.equal(await selected.getAttribute('id'), await input.getAttribute('aria-activedescendant'))
  assert.ok((await panel.locator('details[open]').textContent()).includes('U+220F'))
  await shot('wide')
  await key('Tab')
  assert.ok(await focused(button('全部')))
  await button('标点').click()
  assert.equal(await options.count(), 12)
  assert.ok(await checkVisible(button('标点')), '分类栏独立滚动到最后一项')
  await button('全部').click()
  await input.click()
  await type('221e')
  assert.equal(await options.count(), 1)
  await key('ArrowLeft')
  assert.equal(await input.evaluate(el => el.selectionStart), 3, '非空搜索框不拦截左右键')
  await button('详情').click()
  assert.equal(await grid(), false, '同会话转阶段切回常规行')
  assert.ok(await focused(button('详情')))
  assert.equal(await input.inputValue(), '', '沿用阶段动作的缺省清空查询语义')
  await input.fill('221e')
  assert.equal(await options.count(), 1)
  await button('插入').click()
  assert.equal(await text(), before + '∞')
  console.log('[PASS] 稳定降级、实验装载、真实分栏、网格、预览、独立滚动、键盘与转阶段')

  await type(' grid!')
  await page.setViewportSize({ width: 304, height: 402 })
  assert.ok(await focused(input))
  const columns = await firstLine()
  assert.ok(columns >= 2 && columns < 8)
  await key('ArrowUp')
  assert.equal(Number(await selected.getAttribute('data-index')), await options.count() - 1)
  assert.ok(await checkVisible(selected), '窄窗可见末项')
  await shot('narrow')
  await key('ArrowUp')
  assert.equal(Number(await selected.getAttribute('data-index')), await options.count() - 1 - columns)
  await key('Escape')
  assert.equal(await panel.count(), 1)
  await key('Escape')
  await page.setViewportSize({ width: 850, height: 650 })
  await page.addStyleTag({ content: `
    body {
      color-scheme: dark;
      --vscode-editorHoverWidget-background:#24282f; --vscode-editorHoverWidget-foreground:#e3e6ed;
      --vscode-list-focusBackground:#194776; --vscode-input-background:#161a20;
      --vscode-input-foreground:#e3e6ed; --vscode-descriptionForeground:#b3c0d0;
      --vscode-widget-border:#434853; --vscode-focusBorder:#66aeea;
    }
  ` })
  await page.evaluate(() => { document.body.style.zoom = '1.25' })
  await type(' grid!')
  await key('ArrowUp')
  assert.ok(await checkVisible(selected))
  await shot('zoom')
  await page.setViewportSize({ width: 412, height: 494 })
  await page.waitForFunction(() => {
    const node = document.querySelector('.vsidian-suggestion [aria-selected=true]')
    const r = node.getBoundingClientRect()
    return node.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))
  }, undefined, { timeout: 3000 })
  await shot('edge')
  await page.evaluate(() => window.releaseLayout())
  assert.equal(await panel.count(), 0)
  await type(' grid!')
  assert.equal(await grid(), false, '释放布局不撤销稳定注册')
  await key('Escape')
  await type(' bare!')
  assert.equal(await firstLine(), 2, '不声明控件也能单独布置网格，注册后不引用外部声明')
  await key('ArrowRight')
  await key('ArrowRight')
  await key('Enter')
  assert.ok((await text()).endsWith(' y'))
  await page.evaluate(() => { window.oldLayout = window.staleLayout; return window.unloadControls(2) })
  assert.deepEqual(await load(3, ['suggestionLayout', 'suggestionPreview']), { ok: true, css: [] })
  assert.equal(await page.evaluate(() => window.hasPreview), true)
  assert.deepEqual(await page.evaluate(() => window.oldLayout()), { ok: false, reason: 'released' })
  await type(' grid!')
  assert.equal(await grid(), true)
  const inline = page.locator('.vsidian-suggestion-inline-preview')
  const beforeCycle = await text()
  await key('ArrowRight')
  assert.deepEqual(await inline.allTextContents(), ['±'])
  await key('Control+Alt+Space')
  assert.equal(await inline.count(), 0)
  assert.deepEqual(await options.allTextContents(), ['Recent'])
  await key('Control+Alt+Space')
  assert.equal(await grid(), true)
  assert.ok(await focused(input))
  await key('ArrowRight')
  assert.deepEqual(await inline.allTextContents(), ['±'])
  await page.evaluate(() => window.unloadControls(3))
  assert.equal(await inline.count(), 0)
  assert.equal(await text(), beforeCycle)
  assert.equal(await panel.count(), 0)
  assert.equal(await page.evaluate(() => window.mainEditorText()), main)
  assert.deepEqual(errors, [])
  console.log('[PASS] 窄窗、缩放、独立释放、纯网格、代次隔离和停用回收')
} finally {
  await browser.close()
  await addon.close()
}
