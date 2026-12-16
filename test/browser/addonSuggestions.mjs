// #865：真实稳定 SDK 消费组件 → 生产装载器、Live、键盘与宿主历史通道。
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build, artifactPath, chromium, startFixtureScriptServer } from './runtime.mjs'
import { buildZhLocaleIsland } from './localeIsland.mjs'
import { createSdkBridgePlugin } from '../fixtures/addon-v02/sdk/sdkBridge.mjs'
import { checkStages } from './suggestionStages.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const bundle = artifactPath(root, 'addonSuggestions/editor.js')
const emoji = artifactPath(root, 'addonSuggestions/emoji.js')
await build({ entryPoints: [path.join(root, 'test/browser/addonSuggestionsFixture.ts')],
  bundle: true, outfile: bundle, format: 'iife',
  loader: { '.woff': 'file', '.woff2': 'file', '.ttf': 'file', '.svg': 'file' }, assetNames: 'assets/[name]' })
await build({ entryPoints: [path.join(root, 'test/fixtures/addon-v02/addon/emojiEditor.ts')],
  bundle: true, outfile: emoji, format: 'iife', plugins: [createSdkBridgePlugin()] })
const { islandHtml, zhCnMessages } = await buildZhLocaleIsland(root)
const browser = await chromium.launch({ headless: true, channel: process.env.VSIDIAN_TEST_BROWSER_CHANNEL || undefined })
const addon = await startFixtureScriptServer(emoji)
const errors = []
const page = await browser.newPage({ viewport: { width: 760, height: 480 } })
page.on('pageerror', (error) => errors.push(error.message))
const panel = page.locator('.vsidian-suggestion')
const active = panel.locator('[aria-selected=true] .vsidian-suggestion-label')
const read = () => page.evaluate(() => window.readEditor())
const reset = async (text = '', pos = text.length) => {
  await page.evaluate(({ text, pos }) => { window.initDoc(text); window.locate(pos) }, { text, pos })
  await page.locator('.cm-content').focus()
}
try {
  await page.setContent('<!doctype html><html><body>' + islandHtml + '<div id="app"></div></body></html>')
  await page.addStyleTag({ path: bundle.replace(/\.js$/, '.css') })
  await page.addScriptTag({ path: bundle })
  await reset()
  assert.deepEqual(await page.evaluate((url) => window.loadEmoji(url), addon.url), { ok: true, css: [] })
  await page.keyboard.type(':')
  assert.equal(await panel.count(), 1)
  assert.equal(await active.count(), 0, '空查询不预选')
  assert.equal(await panel.locator('[role=option]').count(), 3)
  assert.equal(await panel.locator('.vsidian-suggestion-group').count(), 2)
  await page.keyboard.press('ArrowUp')
  assert.equal(await active.textContent(), 'wave')
  await page.keyboard.press('Escape')
  assert.equal(await panel.count(), 0)
  assert.equal((await read()).text, ':')
  await page.keyboard.type('sm')
  assert.equal(await active.textContent(), 'smile')
  assert.deepEqual(await page.evaluate(() => window.suggestionPaint()), { visible: true, activeLabel: 'smile', itemCount: 2 })
  const paint = await panel.evaluate(el => {
    const row = el.querySelector('[aria-selected=true]')
    const visible = node => {
      const rect = node.getBoundingClientRect()
      return rect.width > 0 && rect.height > 0 &&
        node.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2))
    }
    const parts = ['icon', 'label', 'subtitle', 'badge', 'highlight'].map(name => row.querySelector('.vsidian-suggestion-' + name))
    return { painted: parts.every(visible) && visible(el.querySelector('.vsidian-suggestion-group')),
      text: parts.map(node => node.textContent), focus: document.activeElement.matches('.cm-content'),
      highlight: getComputedStyle(parts.at(-1)).textDecorationLine,
      distinct: getComputedStyle(row).backgroundColor !== getComputedStyle(row.nextElementSibling).backgroundColor }
  })
  assert.deepEqual(paint, { painted: true, text: ['😄', 'smile', '微笑', 'Emoji', 'sm'], focus: true,
    highlight: 'underline', distinct: true })
  await page.screenshot({ path: artifactPath(root, 'addonSuggestions/emoji.jpg'), quality: 78 })
  await page.keyboard.press('ArrowDown')
  assert.equal(await active.textContent(), 'smirk')
  await page.keyboard.press('Enter')
  assert.equal((await read()).text, '😏')
  assert.equal((await read()).head, 2)
  assert.equal(await panel.count(), 0)
  const { origin } = await page.evaluate(() => window.lastEdit())
  assert.equal(origin.addonId, 'vsidian-test-fixture.emoji')
  assert.equal(origin.undo, 'atomic')
  await page.keyboard.press('Control+z')
  await page.waitForFunction(() => window.readEditor().text === ':sm')
  assert.equal(await panel.count(), 0, '撤销回流不自动重开')
  console.log('[PASS] 图标、分组、主副标题、徽章与命中绘制；方向键、Esc、Enter、一次撤销')

  await reset('Hi :ile!', 4)
  await page.keyboard.type('sm')
  await page.keyboard.press('Tab')
  assert.equal((await read()).text, 'Hi 😄!')
  assert.equal((await read()).head, 5, '查左侧、替换全字段，光标落在插入文本之后')
  await reset()
  await page.keyboard.type(':')
  await panel.locator('[role=option]').nth(2).click()
  assert.equal((await read()).text, '👋')
  assert.ok(await page.evaluate(() => document.activeElement.matches('.cm-content')))
  await reset()
  await page.keyboard.type(':xyz')
  assert.equal(await panel.locator('[role=option]').count(), 0)
  await page.keyboard.press('Enter')
  assert.equal((await read()).text, ':xyz\n', '无候选 Enter 落穿')
  await reset()
  await page.keyboard.type(':')
  await page.keyboard.press('Tab')
  assert.notEqual((await read()).text, ':', '无高亮 Tab 交还编辑器')
  console.log('[PASS] Tab、点击与真实高亮；无可确认项不吞键')
  await checkStages({ page, panel, active, read, reset, messages: zhCnMessages,
    preview: artifactPath(root, 'addonSuggestions/partial.jpg') })

  await reset()
  await page.keyboard.type(':s')
  assert.equal(await panel.count(), 1)
  await page.evaluate(() => window.unloadEmoji())
  assert.equal(await panel.count(), 0)
  await page.keyboard.type('m')
  assert.equal(await panel.count(), 0)
  await page.evaluate((url) => window.loadEmoji(url, 2), addon.url)
  await page.keyboard.type(' :s')
  assert.equal(await panel.count(), 1)
  await page.keyboard.type('@')
  assert.equal(await panel.count(), 0)
  const faults = await page.evaluate(() => window.suggestionFaults())
  assert.equal(faults.length, 1)
  assert.match(faults[0].reason, /fault-in-query/)
  await page.keyboard.type(' :s')
  assert.equal(await panel.count(), 0, '故障后同组件其他联想也撤下')
  await page.evaluate((url) => window.loadEmoji(url, 3), addon.url)
  await page.keyboard.type(' :s')
  assert.equal(await panel.count(), 1)
  await page.evaluate(() => window.disposeEditor())
  assert.equal(await panel.count(), 0)
  assert.deepEqual(errors, [])
  console.log('[PASS] 停用、代次重载、运行期故障及实例销毁')
} finally {
  await browser.close()
  await addon.close()
}
