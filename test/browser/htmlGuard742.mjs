// #742 渲染区点击保护的原生浏览器回归（真实 Chromium + 生产控制器）：块级
// 与配对容器的 HTML 渲染区承载原生交互——未聚焦首次按下只交还焦点、点击与
// 修饰键点击不显形不动光标、内部拖选 + Ctrl+C 剪贴板双份格式（纯文本 +
// HTML），右键菜单的复制/剪切/粘贴与键位同一口径（判定取自菜单关闭之前；
// 只单击未拖选时剪切/复制置灰；正文留有选区时复制仍取渲染文字）、点击后
// 键入/剪切/粘贴/删除不作用于文档、
// 原生控件（details/input/checkbox/帧内按钮）真实可交互、受保护区内链接
// 单击即上报激活（拖选不激活）、外部起拖经过仍相交即显形、编辑按钮选中完整
// 源码与键盘移入显形；行内片段与行内帧维持「点击即显形」。另验：复制与剪切/
// 粘贴的替代键位（Ctrl+Insert 放行、Shift+Delete/Insert 拦下）、双击选词、
// widget 退场后交互状态丢失、帧内滚动，以及绘制层证据（点击后渲染区仍
// 实际绘制、帧可视区无遮挡层）；HTML 块内与配对容器内的嵌入卡自持交互
// （卡内点击聚焦、键入与拖选落在卡内，外层选区不动、不显形），嵌入卡内部
// Live 自己渲染的 HTML 块同样受保护（卡内右键菜单三项同口径）。
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build, artifactPath, chromium } from './runtime.mjs'
import { buildZhLocaleIsland } from './localeIsland.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const bundle = artifactPath(root, 'htmlGuard742/htmlGuard742.js')
await build({ entryPoints: [path.join(root, 'test/browser/htmlGuard742Fixture.ts')],
  bundle: true, outfile: bundle, format: 'iife',
  loader: { '.woff2': 'file', '.svg': 'file' }, assetNames: 'assets/[name]' })

const { islandHtml } = await buildZhLocaleIsland(root)

/** 块级 HTML：折叠标题 / 富文本 / 输入框 / 复选框 / 链接 / srcdoc 帧 */
const BLOCK = [
  '<div id="g-block">',
  '  <details id="g-details"><summary id="g-summary">展开更多</summary><p id="g-hidden">折叠正文</p></details>',
  '  <p id="g-text"><b id="g-authored-chrome" class="vsidian-graphic-chrome" style="display:inline!important;position:static!important;visibility:visible!important;opacity:1!important;pointer-events:auto!important">加粗</b>渲染文字<em>强调</em><a id="g-no-href">结尾</a></p>',
  '  <input id="g-input" type="text" value="初始">',
  '  <input id="g-check" type="checkbox">',
  '  <a id="g-link" href="https://example.com/target">示例链接</a> 链接后缀',
  '  <iframe id="g-frame" height="60" srcdoc="<button id=&quot;inner-btn&quot; type=&quot;button&quot;>帧内按钮</button><p style=&quot;margin:8px 0&quot;>帧内长正文一</p><p style=&quot;margin:8px 0&quot;>帧内长正文二</p><p style=&quot;margin:8px 0&quot;>帧内长正文三</p><p style=&quot;margin:8px 0&quot;>帧内长正文四</p>"></iframe>',
  '</div>',
].join('\n')
/** 配对容器：标签之间夹 Markdown（列表 + 强调） */
const PAIRED = [
  '<details id="g-paired">',
  '<summary>配对容器标题</summary>',
  '',
  '- 列表项 **粗体内容**',
  '',
  '</details>',
].join('\n')
const INLINE_SPAN = '<span id="g-inline">行内片段</span>'
const INLINE_ANCHOR = '<a id="g-inline-link" href="https://example.com/inline">行内锚</a>'
const INLINE_FRAME = '<iframe id="g-inline-frame" srcdoc="<b>帧内</b>" height="40"></iframe>'
const DOC = [
  '开篇段落，第一行正文。',
  '',
  BLOCK,
  '',
  PAIRED,
  '',
  `行内段落 ${INLINE_SPAN} 与 ${INLINE_ANCHOR} 收尾。`,
  '',
  `行内帧 ${INLINE_FRAME} 结束。`,
  '',
  '尾段正文。',
].join('\n')

const BLOCK_FROM = DOC.indexOf(BLOCK)
const BLOCK_TO = BLOCK_FROM + BLOCK.length
const PAIRED_FROM = DOC.indexOf(PAIRED)
const PAIRED_TO = PAIRED_FROM + PAIRED.length
const INLINE_FROM = DOC.indexOf(INLINE_SPAN)
const INLINE_TO = INLINE_FROM + INLINE_SPAN.length
const RENDERED_TEXT = '加粗渲染文字强调结尾'

const browser = await chromium.launch({ headless: true,
  channel: process.env.VSIDIAN_TEST_BROWSER_CHANNEL || undefined })
let passed = 0
try {
  const page = await browser.newPage({ viewport: { width: 900, height: 800 } })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  let navigated = 0
  page.on('framenavigated', (frame) => { if (frame === page.mainFrame()) navigated += 1 })
  await page.setContent(`<html lang="zh-CN"><body>${islandHtml}<div id="app"></div>
<div id="paste-rich" contenteditable="true"></div>
<textarea id="paste-plain"></textarea></body></html>`)
  await page.addStyleTag({ content: 'html, body { margin: 0; height: 100%; } #app { height: 100vh; } ' +
    '#paste-rich, #paste-plain { position: fixed; left: -9999px; top: 0; width: 200px; height: 40px; }' })
  await page.addStyleTag({ path: bundle.replace(/\.js$/, '.css') })
  await page.addScriptTag({ path: bundle })
  await page.bringToFront()

  const settle = (ms = 250) => page.waitForTimeout(ms)
  // 只用于操作后的布局提交；刻意冻结 rAF、验证延迟或否定结果的场景仍走真实时间。
  const painted = () => page.evaluate(() => new Promise(resolve =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()))))
  const sel = () => page.evaluate(() => window.readGuardSel())
  const range = (s) => [Math.min(s.from, s.to), Math.max(s.from, s.to)]
  const domSelection = () => page.evaluate(() => window.domSelection())
  const editCount = () => page.evaluate(() =>
    window.sentGuard().filter((m) => m.kind === 'edit.request' || m.kind === 'conflict.report').length)
  const linkActivations = () => page.evaluate(() =>
    window.sentGuard().filter((m) => m.kind === 'link.activate'))
  const blockHost = page.locator('.vsidian-live-html', { has: page.locator('#g-block') })
  const pairedHost = page.locator('.vsidian-live-html', { has: page.locator('#g-paired') })
  const initDoc = async () => {
    await page.evaluate((text) => window.initGuardDoc(text), DOC)
    // 重新装载保留上一组的正文选区（F 组留下跨块选区会让块保持显形）——统一复位到开篇
    await page.evaluate(() => window.setGuardCursor(0))
    await blockHost.waitFor({ state: 'visible', timeout: 5000 })
    await painted()
    assert.deepEqual(range(await sel()), [0, 0], '重新装载的正文已复位到开篇')
  }
  /** 把焦点与折叠光标放进正文尾段（渲染区之外的常规落点） */
  const focusTail = async () => {
    await page.locator('.cm-line').filter({ hasText: '尾段正文。' }).click()
    await painted()
    assert.ok((await sel()).focused, '尾段真实点击必须将焦点交还正文')
  }
  /** 绘制层观测：目标有面积，且其可视区中心命中点落在自身内部（无遮挡层） */
  const centerHits = (locator) => locator.evaluate((el) => {
    const rect = el.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return false
    return document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2) === el
  })
  /** 渲染区宿主的绘制层观测：有面积，且中心命中点落在宿主或其内容上 */
  const hostPainted = (locator) => locator.evaluate((host) => {
    const rect = host.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) return false
    const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
    return hit !== null && (hit === host || host.contains(hit))
  })
  /** 在元素内从左缘拖到右缘（真实按下—移动—抬起） */
  const dragAcross = async (locator) => {
    const box = await locator.boundingBox()
    assert.ok(box, '拖选目标有边界盒')
    const y = box.y + box.height / 2
    await page.mouse.move(box.x + 1, y)
    await page.mouse.down()
    await page.mouse.move(box.x + box.width - 1, y, { steps: 12 })
    await page.mouse.up()
    await settle(200)
  }
  /** 用粘贴法读回剪贴板两份格式（富文本容器 innerHTML + 纯文本 textarea） */
  const readClipboardByPaste = async () => {
    await page.locator('#paste-rich').focus()
    await page.keyboard.press('Control+A')
    await page.keyboard.press('Control+V')
    await painted()
    const html = await page.locator('#paste-rich').innerHTML()
    await page.locator('#paste-plain').focus()
    await page.keyboard.press('Control+A')
    await page.keyboard.press('Control+V')
    await painted()
    const text = await page.locator('#paste-plain').inputValue()
    return { html, text }
  }
  /** 往剪贴板写入一段哨兵：复制类断言的区分力来源——不先写入，上一步留在剪贴板里的
   *  渲染文字会让「复制成功」空转成立 */
  const seedClipboard = async (text) => {
    await page.locator('#paste-plain').focus()
    await page.keyboard.press('Control+A')
    await page.keyboard.insertText(text)
    await page.keyboard.press('Control+A')
    await page.keyboard.press('Control+C')
    await painted()
  }

  // ---- 0：编辑器刚获焦或已经稳定，测量都可能先于 selectionchange ----
  const focusTable = '<table><tr><td><span id="focus-cell">合并格渲染文字</span></td></tr></table>'
  const focusDoc = ['开篇。', '', focusTable, '', '尾段。'].join('\n')
  await seedClipboard('抢先测量前的剪贴板哨兵')
  await page.evaluate((text) => window.initGuardDoc(text), focusDoc)
  const focusCell = page.locator('.vsidian-live-html #focus-cell')
  await focusCell.waitFor({ state: 'visible', timeout: 5000 })
  const focusBox = await focusCell.boundingBox()
  assert.ok(focusBox, '合并格可点击')
  await page.evaluate(() => {
    window.holdGuardRaf(true)
    window.blurGuardEditor()
    window.setGuardCursor(2)
    window.measureGuardBeforeSelectionChange()
  })
  try {
    assert.equal((await sel()).focused, true, '前置：正文刚获焦')
    await page.mouse.click(focusBox.x + focusBox.width / 2, focusBox.y + focusBox.height / 2)
    assert.deepEqual(range(await sel()), [2, 2], '测量不能把渲染区点击映射为源码选区')
    assert.equal(await focusCell.count(), 1, '刚获焦点击后原生表格仍在渲染')
  } finally {
    await page.evaluate(() => window.holdGuardRaf(false))
  }
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(resolve)))
  const withEarlyMeasure = async (gesture, holdKeyboardAge = false) => {
    await page.evaluate((hold) => {
      window.holdGuardRaf(true)
      window.measureGuardBeforeSelectionChange(hold)
    }, holdKeyboardAge)
    try {
      await gesture()
    } finally {
      await page.evaluate(() => window.holdGuardRaf(false))
    }
  }
  await withEarlyMeasure(() => page.mouse.click(focusBox.x + focusBox.width / 2, focusBox.y + focusBox.height / 2))
  assert.deepEqual(range(await sel()), [2, 2], '已完成首轮测量：后续测量也不能把点击映射为源码选区')
  assert.equal(await hostPainted(focusCell), true, '已获焦点击后原生表格仍绘制')
  await withEarlyMeasure(async () => {
    await page.evaluate(() => window.setGuardCursor(2))
    await page.keyboard.press('Shift')
    await page.mouse.click(focusBox.x + focusBox.width / 2, focusBox.y + focusBox.height / 2)
  }, true)
  assert.deepEqual(range(await sel()), [2, 2], '松开 Shift 后普通点击：有滚动标记的测量事务也不能移动光标')
  assert.equal(await hostPainted(focusCell), true, '松开 Shift 后普通点击仍绘制表格')
  await page.keyboard.type('Q')
  assert.equal((await sel()).doc, focusDoc, '后续测量不能让点击后的键入落到旧光标')
  await withEarlyMeasure(() => dragAcross(focusCell))
  assert.equal(await domSelection(), '合并格渲染文字', '测量早于通知也保留原生拖选')
  assert.deepEqual(range(await sel()), [2, 2], '稳态拖选不修改正文光标')
  await page.keyboard.press('Control+C')
  const earlyMeasureCopy = await readClipboardByPaste()
  assert.equal(earlyMeasureCopy.text, '合并格渲染文字', '稳态拖选后可原生复制纯文本')
  assert.match(earlyMeasureCopy.html, /合并格渲染文字/, '稳态拖选后可原生复制 HTML')

  // 真正的 Ctrl+Home 命令也会派发带滚动标记的折叠选区，位置同样是块首。
  const leadingTableDoc = [focusTable, '', '尾段。'].join('\n')
  await page.evaluate((text) => {
    window.initGuardDoc(text)
    window.setGuardCursor(text.length)
  }, leadingTableDoc)
  await focusCell.waitFor({ state: 'visible', timeout: 5000 })
  const leadingBox = await focusCell.boundingBox()
  assert.ok(leadingBox, '文首表格可点击')
  await withEarlyMeasure(() => page.mouse.click(leadingBox.x + leadingBox.width / 2, leadingBox.y + leadingBox.height / 2))
  assert.deepEqual(range(await sel()), [leadingTableDoc.length, leadingTableDoc.length], '前置：点击未改正文光标')
  assert.equal(await page.evaluate(() => window.domSelectionAnchor()?.[0]), '合并格渲染文字',
    '前置：原生 DOM 选区仍在文首表格内，与命令落点会映射到同一位置')
  await page.keyboard.press('Control+Home')
  assert.deepEqual(range(await sel()), [0, 0], '显式键盘命令应进入文首源码，即使原生选区也映射到块首')
  assert.equal(await focusCell.count(), 0, '真正的 Ctrl+Home 让文首表格显形')
  passed++
  console.log('[HTML 守卫][PASS] 0 刚获焦、稳态及松开 Shift 后点击不显形，原生双格式复制与 Ctrl+Home 入源均保留')

  // 定稿保护还有效时，HTML widget 的真实拖选必须保留原生 DOM 选区。
  const imeDoc = ['- 具体来说穿透', '', focusTable, '', '尾段。'].join('\n')
  const imeAt = imeDoc.indexOf('穿透')
  const imeCommitted = imeDoc.replace('来说穿透', '来说，穿透')
  await seedClipboard('标点定稿后的剪贴板哨兵')
  await page.evaluate(({ text, at }) => {
    window.initGuardDoc(text)
    window.setGuardCursor(at)
  }, { text: imeDoc, at: imeAt })
  await focusCell.waitFor({ state: 'visible', timeout: 5000 })
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('Input.imeSetComposition', { text: '；', selectionStart: 1, selectionEnd: 1 })
  await cdp.send('Input.insertText', { text: '，' })
  assert.equal((await sel()).doc, imeCommitted, '前置：确认列表中定稿逗号')
  assert.deepEqual(range(await sel()), [imeAt + 1, imeAt + 1], '前置：正文光标在逗号后')
  await withEarlyMeasure(() => dragAcross(focusCell))
  assert.equal(await domSelection(), '合并格渲染文字', '定稿保护不清空 HTML 拖选')
  assert.deepEqual(range(await sel()), [imeAt + 1, imeAt + 1], '拖选不移动正文光标')
  await page.keyboard.press('Control+C')
  const imeCopy = await readClipboardByPaste()
  assert.equal(imeCopy.text, '合并格渲染文字', '定稿后仍能复制渲染文字')
  assert.match(imeCopy.html, /合并格渲染文字/, '定稿后仍能复制富文本')
  passed++
  console.log('[HTML 守卫][PASS] 0b 列表定稿标点后，测量先到仍保留 HTML 原生拖选及复制')

  // ---- A：编辑器未聚焦时，渲染区上的首次按下只交还焦点 ----
  await initDoc()
  await page.evaluate(() => window.blurGuardEditor())
  const a0 = await sel()
  assert.equal(a0.focused, false, '前置：编辑器未聚焦')
  await dragAcross(blockHost.locator('#g-text'))
  let a1 = await sel()
  assert.deepEqual(range(a1), range(a0), '首次按下不改正文选区')
  assert.equal(a1.focused, true, '首次按下把焦点交还编辑器')
  assert.equal(await domSelection(), '', '被拦的这次按下不开始拖选')
  assert.equal(await blockHost.count(), 1, '首次按下不显形')
  await dragAcross(blockHost.locator('#g-text'))
  assert.equal(await domSelection(), RENDERED_TEXT, '随后的拖选正常选中渲染文字')
  a1 = await sel()
  assert.deepEqual(range(a1), range(a0), '拖选渲染文字不改正文选区')
  assert.equal(await blockHost.count(), 1, '拖选渲染文字不显形')
  // 无 href 的占位锚是普通渲染文字，不沿用可激活链接的首按规则。
  await focusTail()
  await page.evaluate(() => window.blurGuardEditor())
  const anchorBefore = range(await sel())
  await dragAcross(blockHost.locator('#g-no-href'))
  assert.deepEqual(range(await sel()), anchorBefore, '占位锚未聚焦首按不移动正文选区')
  assert.equal((await sel()).focused, true, '占位锚未聚焦首按只交还焦点')
  assert.equal(await domSelection(), '', '占位锚未聚焦首按不开始拖选')
  assert.equal(await blockHost.count(), 1, '占位锚未聚焦首按不显形')
  passed++
  console.log('[HTML 守卫][PASS] A 未聚焦首按只交还焦点（含无 href 的占位锚），再次拖选才选中渲染文字')

  // ---- B：点击渲染内容不动光标；随后的键入不作用于文档 ----
  await initDoc()
  await focusTail()
  const b0 = await sel()
  await blockHost.locator('#g-authored-chrome').click()
  assert.deepEqual(range(await sel()), range(b0), '笔记中的同名按钮组类不会让普通内容显形')
  assert.equal(await blockHost.count(), 1, '同名样式类不会获得编辑入口')
  await blockHost.locator('#g-text').click()
  await settle(200)
  let b1 = await sel()
  assert.deepEqual(range(b1), range(b0), '点击渲染内容后正文选区不变')
  assert.equal(await blockHost.count(), 1, '点击渲染内容不显形')
  assert.equal(await hostPainted(blockHost), true, '点击后渲染区仍实际绘制（中心命中点落在内容上，无遮挡层）')
  for (const key of ['Backspace', 'Enter', 'ArrowLeft', 'ArrowDown', 'Home', 'Delete']) {
    await page.keyboard.press(key)
  }
  await page.keyboard.type('Q')
  for (const key of ['Control+V', 'Control+X', 'Shift+Delete', 'Shift+Insert']) {
    await page.keyboard.press(key)
  }
  await settle(250)
  b1 = await sel()
  assert.equal(b1.doc, DOC, '点击渲染内容后的键入、粘贴、剪切、删除不修改文档')
  assert.deepEqual(range(b1), range(b0), '上述按键不移动光标')
  assert.equal(await blockHost.count(), 1, '上述按键不显形')
  // 复制的替代键位 Ctrl+Insert 放行：浏览器照常派发 copy 事件，文档不变
  await page.evaluate(() => {
    window.__guardCopyEvents = 0
    document.addEventListener('copy', () => { window.__guardCopyEvents += 1 })
  })
  await page.keyboard.press('Control+Insert')
  await settle(200)
  assert.equal(await page.evaluate(() => window.__guardCopyEvents), 1,
    'Ctrl+Insert（复制替代键位）放行——浏览器派发 copy 事件')
  assert.equal((await sel()).doc, DOC, 'Ctrl+Insert 是复制，不修改文档')
  assert.equal(await editCount(), 0, '零写回（edit.request 计数为 0）')
  // IME 组合定稿（CDP 真实组合事件）同样不作用于文档
  await cdp.send('Input.imeSetComposition', { text: '合', selectionStart: 1, selectionEnd: 1 })
  await cdp.send('Input.imeSetComposition', { text: '组合', selectionStart: 2, selectionEnd: 2 })
  await cdp.send('Input.insertText', { text: '组合' })
  await settle(250)
  assert.equal((await sel()).doc, DOC, '选区落在渲染区时 IME 组合定稿不修改文档')
  await cdp.detach()
  // 点回正文：即使点中的正是光标原位（正文选区不变），也恢复常规键入
  await focusTail()
  assert.equal(await domSelection(), '', '点回正文后 DOM 选区回到正文（不再滞留渲染区）')
  await page.keyboard.type('Z')
  await settle(200)
  assert.notEqual((await sel()).doc, DOC, '点回正文后恢复常规键入')
  passed++
  console.log('[HTML 守卫][PASS] B 点击渲染内容不动光标且仍绘制，键入/粘贴/剪切/删除/IME 定稿不作用于文档，Ctrl+Insert 复制放行，点回正文恢复')

  // ---- C：拖选 + Ctrl+C 剪贴板双份格式；右键菜单的复制/剪切/粘贴与键位同一口径 ----
  await initDoc()
  await focusTail()
  const c0 = await sel()
  // 双击选词：在渲染文字上双击选中一个词（原生行为），正文选区不动、不显形
  await blockHost.locator('#g-text b').dblclick()
  await settle(200)
  const word = await domSelection()
  assert.ok(word.length >= 1 && RENDERED_TEXT.includes(word) && word.length < RENDERED_TEXT.length,
    `双击选中词级的渲染文字（实际 ${JSON.stringify(word)}）`)
  assert.deepEqual(range(await sel()), range(c0), '双击不改正文选区')
  assert.equal(await blockHost.count(), 1, '双击不显形')
  await seedClipboard('哨兵-键位复制之前')
  await focusTail()
  await dragAcross(blockHost.locator('#g-text'))
  assert.equal(await domSelection(), RENDERED_TEXT, '拖选选中渲染文字')
  assert.deepEqual(range(await sel()), range(c0), '拖选不改正文选区')
  await page.keyboard.press('Control+C')
  await settle(200)
  for (const key of ['Control+X', 'Control+V', 'Delete', 'Backspace']) {
    await page.keyboard.press(key)
  }
  await settle(200)
  assert.equal((await sel()).doc, DOC, '选区落在渲染区时剪切、粘贴、删除不修改文档')
  assert.equal(await domSelection(), RENDERED_TEXT, '渲染文字选区保留')
  let clip = await readClipboardByPaste()
  assert.equal(clip.text, RENDERED_TEXT, 'Ctrl+C 的纯文本一份是选中的渲染文字')
  assert.ok(/<b[^>]*>加粗<\/b>/.test(clip.html) && /<em[^>]*>强调<\/em>/.test(clip.html),
    `Ctrl+C 的 HTML 一份保留渲染结构（实际 ${JSON.stringify(clip.html.slice(0, 200))}）`)
  // 右键菜单：复制/剪切/粘贴与键位同一口径。渲染文字选区只是 DOM 选区——菜单关闭还焦
  // 编辑器时会被重写，而命令执行体在关闭之后才运行：判定必须取自关闭之前（否则复制
  // 退化成空操作、粘贴的入口拦截落空）。复制类断言前先写入哨兵——否则上一步留在剪贴
  // 板里的渲染文字会让「复制成功」空转成立
  const textBox = await blockHost.locator('#g-text').boundingBox()
  const rightClickText = () => page.mouse.click(
    textBox.x + textBox.width / 2, textBox.y + textBox.height / 2, { button: 'right' })
  const menuItem = (command) => page.locator(`.vsidian-context-menu button[data-vsidian-command="${command}"]`)
  const menuOpen = () => page.locator('.vsidian-context-menu').count()
  /** 点回正文、重新拖选渲染文字并右键，等指定菜单项出现 */
  const openMenuOnSelection = async (command) => {
    await focusTail()
    await dragAcross(blockHost.locator('#g-text'))
    await rightClickText()
    await menuItem(command).waitFor({ state: 'visible', timeout: 3000 })
  }
  // 只单击渲染文字（没有拖选）：折叠在渲染区的 DOM 选区没有可复制的对象——菜单的
  // 剪切/复制项置灰（键入守卫不受影响，见 B 组）
  await focusTail()
  await blockHost.locator('#g-text').click()
  await settle(200)
  await rightClickText()
  await menuItem('copy').waitFor({ state: 'visible', timeout: 3000 })
  assert.equal(await menuItem('copy').isEnabled(), false, '只单击渲染文字（没有选中文字）：菜单复制项置灰')
  assert.equal(await menuItem('cut').isEnabled(), false, '菜单剪切项置灰')
  await page.keyboard.press('Escape')
  await settle(150)
  assert.equal(await menuOpen(), 0, 'Esc 关闭菜单')
  // 「复制」：结果与 Ctrl+C 同源（纯文本 + HTML）
  await seedClipboard('哨兵-菜单复制之前')
  await openMenuOnSelection('copy')
  assert.equal(await domSelection(), RENDERED_TEXT, '右键保住渲染区选区')
  assert.equal(await menuItem('copy').isEnabled(), true, '渲染区有拖选文字时菜单复制项可用（正文选区折叠也不置灰）')
  await menuItem('copy').click()
  await settle(250)
  assert.equal(await menuOpen(), 0, '菜单关闭')
  assert.equal(await blockHost.count(), 1, '菜单复制不显形')
  clip = await readClipboardByPaste()
  assert.equal(clip.text, RENDERED_TEXT, '右键菜单复制的纯文本与 Ctrl+C 同源')
  assert.ok(/<b[^>]*>加粗<\/b>/.test(clip.html), '右键菜单复制同样带 HTML 一份')
  assert.equal((await sel()).doc, DOC, '菜单复制零写回')
  assert.deepEqual(range(await sel()), range(c0), '菜单复制不动正文选区')
  assert.equal(await editCount(), 0, '零写回（edit.request 计数为 0）')
  // 还焦回归（钉死次序）：渲染文字选区在场时菜单夺焦，CodeMirror 会把它记成「选区已
  // 变」并一直挂到有渲染帧做度量为止；这期间关闭菜单还焦，浏览器把 DOM 选区挪到正文
  // 开头，这个挪动不再被识别成聚焦引起——正文选区跳到文档开头。挂起渲染帧强制这种
  // 次序：点「复制」与 Esc 关闭之后正文选区都必须原地不动
  for (const close of ['copy', 'Escape']) {
    await focusTail()
    const before = range(await sel())
    await page.evaluate(() => window.holdGuardRaf(true))
    try {
      await dragAcross(blockHost.locator('#g-text'))
      await rightClickText()
      await menuItem('copy').waitFor({ state: 'visible', timeout: 3000 })
      await settle(80) // 越过 CodeMirror 的延迟焦点更新（约 10ms）
      if (close === 'copy') await menuItem('copy').click()
      else await page.keyboard.press('Escape')
      await settle(250)
      assert.equal(await menuOpen(), 0, `${close} 关闭菜单`)
      assert.deepEqual(range(await sel()), before,
        `${close} 关闭菜单后正文选区不动（菜单打开到关闭之间没有渲染帧）`)
    } finally {
      await page.evaluate(() => window.holdGuardRaf(false))
    }
    await settle(200)
  }
  // 「剪切」：同样只复制（渲染内容不是键入目标，更不能删掉别处看不见的正文选区）
  await seedClipboard('哨兵-菜单剪切之前')
  await openMenuOnSelection('cut')
  assert.equal(await menuItem('cut').isEnabled(), true, '渲染区有拖选文字时菜单剪切项可用')
  await menuItem('cut').click()
  await settle(250)
  assert.equal(await menuOpen(), 0, '菜单关闭')
  clip = await readClipboardByPaste()
  assert.equal(clip.text, RENDERED_TEXT, '菜单「剪切」只复制选中的渲染文字')
  assert.equal((await sel()).doc, DOC, '菜单剪切不删正文')
  assert.deepEqual(range(await sel()), range(c0), '菜单剪切不动正文选区')
  assert.equal(await editCount(), 0, '零写回（edit.request 计数为 0）')
  // 正文别处留有非空选区时再在渲染区拖选：Ctrl+C 与菜单复制得到的都是选中的渲染
  // 文字，不是旧正文选区
  /** 点回尾行正文（焦点回到编辑器并等还焦稳定），从行尾向左扩选两个字符 */
  const selectBodyTail = async () => {
    await focusTail()
    await page.keyboard.press('Shift+ArrowLeft')
    await page.keyboard.press('Shift+ArrowLeft')
    await settle(200)
    assert.equal((await sel()).empty, false, '前置：正文有非空选区')
  }
  await selectBodyTail()
  await blockHost.locator('#g-text').click()
  await settle(200)
  assert.equal((await sel()).empty, false, '前置：单击后仍保留旧正文选区')
  assert.equal(await domSelection(), '', '前置：渲染区没有选中文字')
  await rightClickText()
  await menuItem('copy').waitFor({ state: 'visible', timeout: 3000 })
  assert.equal(await menuItem('copy').isEnabled(), false, '渲染区只单击时不认旧正文选区：复制置灰')
  assert.equal(await menuItem('cut').isEnabled(), false, '渲染区只单击时不认旧正文选区：剪切置灰')
  await page.keyboard.press('Escape')
  await settle(150)
  await seedClipboard('哨兵-正文留有选区时的键位复制之前')
  await selectBodyTail()
  await dragAcross(blockHost.locator('#g-text'))
  assert.equal(await domSelection(), RENDERED_TEXT, '正文留有非空选区时拖选仍选中渲染文字')
  await page.keyboard.press('Control+C')
  await settle(200)
  clip = await readClipboardByPaste()
  assert.equal(clip.text, RENDERED_TEXT, '正文留有非空选区时，Ctrl+C 复制的是选中的渲染文字')
  assert.equal((await sel()).doc, DOC, '文档不变')
  await seedClipboard('哨兵-正文留有选区时的菜单复制之前')
  await selectBodyTail()
  await dragAcross(blockHost.locator('#g-text'))
  await rightClickText()
  await menuItem('copy').waitFor({ state: 'visible', timeout: 3000 })
  await menuItem('copy').click()
  await settle(250)
  clip = await readClipboardByPaste()
  assert.equal(clip.text, RENDERED_TEXT, '正文留有非空选区时，菜单复制取的也是选中的渲染文字')
  assert.equal((await sel()).doc, DOC, '文档不变')
  assert.equal(await editCount(), 0, '零写回（edit.request 计数为 0）')
  // 「粘贴」「粘贴为纯文本」：菜单粘贴不走 paste 事件（多格式快照由转换管线直接派发
  // 事务，纯文本桥回包后合成派发）——渲染区选区在场时与 Ctrl+V 同样不作用于文档，
  // 且在发起剪贴板读取之前就拦下
  for (const command of ['paste', 'pastePlain']) {
    await openMenuOnSelection(command)
    await menuItem(command).click()
    await settle(250)
    assert.equal(await menuOpen(), 0, `菜单「${command}」执行后关闭`)
    assert.equal(await page.evaluate(() => window.sentGuard().some((m) => m.kind === 'clipboard.read')), false,
      `渲染区选区在场时，菜单「${command}」不发起剪贴板读取`)
    assert.equal((await sel()).doc, DOC, `渲染区选区在场时，菜单「${command}」不作用于文档`)
    assert.deepEqual(range(await sel()), range(c0), '不动正文选区')
    assert.equal(await blockHost.count(), 1, '不显形')
  }
  assert.equal(await editCount(), 0, '零写回（edit.request 计数为 0）')
  // 菜单关闭后渲染文字选区不再保留：编辑器回到常规态，键入作用于正文光标
  assert.equal(await domSelection(), '', '菜单关闭后渲染文字选区不再保留')
  await page.keyboard.type('Z')
  await settle(200)
  assert.notEqual((await sel()).doc, DOC, '菜单关闭后的键入作用于正文光标（常规态，不再被守卫拦下）')
  // 对照：点回正文后菜单粘贴恢复常规（发起剪贴板读取，桥回包后落到正文）
  await focusTail()
  const tailBox = await page.locator('.cm-line').filter({ hasText: '尾段正文。' }).boundingBox()
  await page.mouse.click(tailBox.x + 20, tailBox.y + tailBox.height / 2, { button: 'right' })
  await menuItem('paste').waitFor({ state: 'visible', timeout: 3000 })
  await menuItem('paste').click()
  await settle(250)
  const readMsg = (await page.evaluate(() => window.sentGuard())).findLast((m) => m.kind === 'clipboard.read')
  assert.ok(readMsg, '对照：选区回到正文后菜单粘贴照常发起剪贴板读取')
  await page.evaluate((reqId) => window.answerGuardClipboardRead(reqId, '菜单粘贴内容'), readMsg.reqId)
  await settle(300)
  assert.ok((await sel()).doc.includes('菜单粘贴内容'), '对照：桥回包后粘贴落到正文')
  passed++
  console.log('[HTML 守卫][PASS] C 双击选词、拖选 + Ctrl+C 剪贴板双份格式，右键菜单的复制/剪切/粘贴与键位同一口径（只单击时置灰；正文留有选区时复制仍取渲染文字），菜单关闭回到常规态、还焦不动正文选区')

  // ---- D：原生控件真实可交互（折叠标题 / 输入框 / 复选框）----
  await initDoc()
  await focusTail()
  const d0 = await sel()
  const detailsOpen = () => blockHost.locator('#g-details').evaluate((el) => el.open)
  assert.equal(await detailsOpen(), false, '前置：折叠容器收起')
  await blockHost.locator('#g-summary').click()
  await settle(200)
  assert.equal(await detailsOpen(), true, '点击折叠标题原生展开')
  await blockHost.locator('#g-input').click()
  await page.keyboard.press('End')
  await page.keyboard.type('编辑')
  await settle(150)
  assert.ok((await blockHost.locator('#g-input').inputValue()).endsWith('编辑'), '输入框真实接收键入')
  await blockHost.locator('#g-check').click()
  await settle(150)
  assert.equal(await blockHost.locator('#g-check').isChecked(), true, '复选框真实勾选')
  await blockHost.locator('#g-summary').focus()
  await page.keyboard.press('Enter')
  await settle(200)
  assert.equal(await detailsOpen(), false, '焦点在折叠标题上时 Enter 原生开合')
  const d1 = await sel()
  assert.deepEqual(range(d1), range(d0), '原生控件交互不改正文选区')
  assert.equal(d1.doc, DOC, '原生控件交互不修改文档')
  assert.equal(await editCount(), 0, '零写回（edit.request 计数为 0）')
  assert.equal(await blockHost.count(), 1, '原生控件交互不显形')
  // widget 退场后交互状态丢失（状态只存在于视图）：经编辑按钮显形撤下 widget →
  // 光标离开恢复渲染 → 勾选、输入与展开态都回到初始
  await blockHost.locator('#g-summary').click()
  await settle(150)
  assert.equal(await detailsOpen(), true, '前置：容器已展开')
  await blockHost.hover()
  await blockHost.locator('.vsidian-graphic-chrome-edit').click()
  await settle(250)
  assert.equal(await blockHost.count(), 0, '编辑按钮显形：widget 撤下')
  await page.evaluate(() => window.setGuardCursor(0))
  await blockHost.waitFor({ state: 'visible', timeout: 5000 })
  await settle(300)
  assert.equal(await blockHost.locator('#g-check').isChecked(), false, '退场前的勾选状态不保留')
  assert.equal(await blockHost.locator('#g-input').inputValue(), '初始', '退场前的输入不保留')
  assert.equal(await detailsOpen(), false, '退场前展开的容器回到初始收起态')
  assert.equal((await sel()).doc, DOC, '交互状态零写回')
  passed++
  console.log('[HTML 守卫][PASS] D 折叠标题/输入框/复选框原生交互，正文选区不动、零写回；widget 退场后状态丢失')

  // ---- E：带修饰键点击不扩选 ----
  await initDoc()
  await focusTail()
  const e0 = await sel()
  for (const modifier of ['Shift', 'Control', 'Alt']) {
    await blockHost.locator('#g-text').click({ modifiers: [modifier] })
    await settle(150)
    const e1 = await sel()
    assert.deepEqual(range(e1), range(e0), `${modifier}+点击渲染内容不扩选`)
  }
  assert.equal(await blockHost.count(), 1, '修饰键点击不显形')
  assert.equal((await sel()).doc, DOC, '修饰键点击零写回')
  passed++
  console.log('[HTML 守卫][PASS] E Shift/Ctrl/Alt+点击渲染内容不扩选、不显形')

  // ---- F：从 HTML 外部起拖、选区跨过整块 → 相交即显形（保护只管从渲染区内
  // 起按的路径；外部起拖仍走编辑器选区管线。渲染区内松手的位置由编辑器映射
  // 到块的近侧边缘——止于起点即未选中该块、不显形，故这里在块下方松手）----
  await initDoc()
  await focusTail()
  const firstLine = await page.locator('.cm-line').filter({ hasText: '开篇段落' }).boundingBox()
  const hostBox = await blockHost.boundingBox()
  const crossedFrame = await blockHost.locator('#g-frame').boundingBox()
  assert.ok(firstLine && hostBox && crossedFrame, '前置：首行、HTML 块与块内帧均可测量')
  // 只测试外层编辑器的拖选。沿帧右侧穿过 HTML 块，不把指针送进子文档。
  const frameRight = crossedFrame.x + crossedFrame.width
  const blockRight = hostBox.x + hostBox.width
  assert.ok(blockRight - frameRight > 16, '块内帧右侧有连续的正文通道')
  const laneX = Math.floor((frameRight + blockRight) / 2)
  const startY = firstLine.y + firstLine.height / 2
  await page.mouse.move(firstLine.x + 10, startY)
  await page.mouse.down()
  await page.mouse.move(laneX, startY)
  await page.mouse.move(laneX, hostBox.y + hostBox.height + 6, { steps: 12 })
  await page.mouse.up()
  await settle(300)
  assert.equal(await blockHost.count(), 0, '选区跨过整块 → 相交即显形')
  const f1 = await sel()
  assert.equal(f1.empty, false, '显形后正文选区是拖出的区间')
  assert.ok(range(f1)[0] < BLOCK_FROM && range(f1)[1] > BLOCK_FROM, `拖出的区间与 HTML 块源码相交（实际 ${JSON.stringify(range(f1))}，块 [${BLOCK_FROM}, ${BLOCK_TO}]）`)
  passed++
  console.log('[HTML 守卫][PASS] F 外部起拖、选区跨过整块相交即显形')

  // ---- G：编辑按钮与键盘移入入口 ----
  await initDoc()
  await focusTail()
  await blockHost.hover()
  await blockHost.locator('.vsidian-graphic-chrome-edit').click()
  await settle(250)
  assert.deepEqual(range(await sel()), [BLOCK_FROM, BLOCK_TO], '编辑按钮选中整块源码')
  assert.equal(await blockHost.count(), 0, '编辑按钮显形（widget 撤下）')
  assert.equal(await domSelection(), BLOCK, '显形后 DOM 选区即完整源码')
  assert.equal(await editCount(), 0, '显形零写回')
  // 光标回到块前 → 恢复渲染；方向键移入（先到空行、再到块首行）→ 保留落点的折叠光标
  await page.evaluate((pos) => window.setGuardCursor(pos), '开篇段落，第一行正文。'.length)
  await settle(300)
  assert.equal(await blockHost.count(), 1, '光标离开后恢复渲染')
  await page.keyboard.press('ArrowDown')
  await settle(150)
  assert.equal(await blockHost.count(), 1, '移到块前空行仍保持渲染')
  await page.keyboard.press('ArrowDown')
  await settle(300)
  assert.equal(await blockHost.count(), 0, '键盘移入显形')
  const g1 = await sel()
  assert.equal(g1.empty, true, '键盘移入保留折叠落点')
  assert.equal(range(g1)[0], BLOCK_FROM, '落点即块起点')
  passed++
  console.log('[HTML 守卫][PASS] G 编辑按钮选中整块源码、离开恢复渲染、键盘移入保留落点')

  // ---- H：行内 HTML 维持「点击即选中完整源码」 ----
  await initDoc()
  await focusTail()
  await page.locator(`.vsidian-live-inline-html #g-inline`).click()
  await settle(250)
  assert.deepEqual(range(await sel()), [INLINE_FROM, INLINE_TO], '行内片段点击即选中完整源码')
  assert.equal(await page.locator('.vsidian-live-inline-html #g-inline').count(), 0, '行内片段点击显形')
  await initDoc()
  await focusTail()
  const inlineAnchorFrom = DOC.indexOf(INLINE_ANCHOR)
  await page.locator('.vsidian-live-inline-html #g-inline-link').click()
  await settle(250)
  assert.deepEqual(range(await sel()), [inlineAnchorFrom, inlineAnchorFrom + INLINE_ANCHOR.length], '行内链接点击即选中完整源码')
  assert.equal((await linkActivations()).length, 0, '行内链接点击不走激活通道（行内不在保护范围）')
  passed++
  console.log('[HTML 守卫][PASS] H 行内片段与行内链接维持点击即显形、不走激活通道')

  // ---- I：受保护区内链接点击即跳转（激活通道上报），按下拖动不激活 ----
  await initDoc()
  await focusTail()
  const i0 = await sel()
  await blockHost.locator('#g-link').click()
  await settle(250)
  let acts = await linkActivations()
  assert.equal(acts.length, 1, '单击链接上报一条 link.activate')
  assert.equal(acts[0].href, 'https://example.com/target', '上报的 href 原样')
  assert.deepEqual([acts[0].srcStart, acts[0].srcEnd], [BLOCK_FROM, BLOCK_TO], '上报区间 = 所在片段源码区间')
  assert.deepEqual(range(await sel()), range(i0), '点击链接不动正文选区')
  assert.equal(await blockHost.count(), 1, '点击链接不显形')
  assert.equal(navigated, 0, 'webview 主帧零导航（不被原生跳转接管）')
  await blockHost.locator('#g-link').click({ modifiers: ['Control'] })
  await settle(250)
  acts = await linkActivations()
  assert.equal(acts.length, 2, 'Ctrl+单击同样激活')
  assert.deepEqual(range(await sel()), range(i0), 'Ctrl+单击不扩选')
  // 在链接上按下拖动：Chromium 不在带 href 的链接上起文字选区（任何网页皆然），
  // 原生会改为拖拽链接——这里置为不可拖拽后等于无操作：不激活、不触发 dragstart
  await page.evaluate(() => {
    window.__guardDragstarts = 0
    document.addEventListener('dragstart', () => { window.__guardDragstarts += 1 }, true)
  })
  await dragAcross(blockHost.locator('#g-link'))
  acts = await linkActivations()
  assert.equal(acts.length, 2, '在链接上按下拖动不激活')
  assert.equal(await page.evaluate(() => window.__guardDragstarts), 0, '链接不可拖拽（原生拖拽会把地址落进正文）')
  assert.equal(await domSelection(), '', '链接上按下拖动不形成选区（浏览器规则）')
  // 选中链接文字的路径：从上方段落文字起拖、跨到链接行（按下点离链接太近时
  // 浏览器仍按链接处理，起点须落在别的文字上）
  const linkBox = await blockHost.locator('#g-link').boundingBox()
  const aboveText = await blockHost.locator('#g-text > em').boundingBox()
  await page.mouse.move(aboveText.x + 2, aboveText.y + aboveText.height / 2)
  await page.mouse.down()
  await page.mouse.move(linkBox.x + linkBox.width + 30, linkBox.y + linkBox.height / 2, { steps: 12 })
  await page.mouse.up()
  await settle(200)
  assert.match(await domSelection(), /^强调结尾\s+示例链接 链接$/, '从上方段落文字起拖跨到链接行，链接文字可被选中')
  assert.equal((await linkActivations()).length, 2, '跨链接拖选不激活')
  assert.equal(await editCount(), 0, '零写回（edit.request 计数为 0）')
  assert.equal(navigated, 0, 'webview 主帧零导航')
  passed++
  console.log('[HTML 守卫][PASS] I 受保护区内链接单击/Ctrl+单击上报激活并携源码区间，按下拖动不激活不拖拽，零导航')

  // ---- J：块级帧内真实可交互；行内帧仍由 shield 接管 ----
  await initDoc()
  await focusTail()
  const j0 = await sel()
  assert.equal(await blockHost.locator('.vsidian-live-html-frame-shield').count(), 0, '块级 iframe 不装 shield')
  assert.equal(await centerHits(blockHost.locator('#g-frame')), true,
    '帧可视区中心命中 iframe 本身（帧在最上层，无遮挡层——绘制层证据）')
  // 已公开的定位入口在块级保留（style-contract：使旧选择器无法命中同样属于破坏）
  assert.equal(await blockHost.locator('#g-frame').evaluate((el) => {
    const wrap = el.parentElement
    return wrap !== null && wrap.classList.contains('vsidian-live-html-frame') &&
      getComputedStyle(wrap).position === 'relative'
  }), true, '块级帧仍包在 .vsidian-live-html-frame 内且 position:relative 生效')
  const frame = page.frameLocator('.vsidian-live-html #g-frame')
  await frame.locator('#inner-btn').click()
  await settle(200)
  assert.equal(await frame.locator('#inner-btn').evaluate((el) => el.ownerDocument.activeElement === el), true,
    'Live 块级帧内按钮真实可点（获得焦点）')
  assert.deepEqual(range(await sel()), range(j0), '帧内交互不改正文选区')
  assert.equal(await blockHost.count(), 1, '帧内交互不显形')
  // 帧内滚动：滚轮落在帧上滚动帧文档（父文档选区不动、不显形）
  const frameBox = await blockHost.locator('#g-frame').boundingBox()
  const frameScrollTop = () => frame.locator('body').evaluate((el) => el.ownerDocument.scrollingElement.scrollTop)
  assert.equal(await frameScrollTop(), 0, '前置：帧内未滚动')
  await page.mouse.move(frameBox.x + frameBox.width / 2, frameBox.y + frameBox.height / 2)
  await page.mouse.wheel(0, 120)
  await settle(300)
  assert.ok((await frameScrollTop()) > 0, `帧内可滚动（scrollTop ${await frameScrollTop()}）`)
  assert.deepEqual(range(await sel()), range(j0), '帧内滚动不改正文选区')
  assert.equal(await blockHost.count(), 1, '帧内滚动不显形')
  const inlineShield = page.locator('.vsidian-live-inline-html .vsidian-live-html-frame-shield')
  assert.equal(await inlineShield.count(), 1, '行内帧的 shield 在场')
  await inlineShield.click()
  await settle(250)
  assert.equal(await page.locator('.vsidian-live-inline-html #g-inline-frame').count(), 0, '单击行内帧 shield → 行内片段显形')
  passed++
  console.log('[HTML 守卫][PASS] J 块级帧无遮挡、帧内按钮真实可点、帧内可滚动；行内帧 shield 在场且点击显形')

  // ---- K：配对容器同样受保护 ----
  await initDoc()
  await focusTail()
  const k0 = await sel()
  const pairedOpen = () => pairedHost.locator('#g-paired').evaluate((el) => el.open)
  assert.equal(await pairedOpen(), false, '前置：配对容器收起')
  await pairedHost.locator('#g-paired > summary').click()
  await settle(300)
  assert.equal(await pairedOpen(), true, '配对容器折叠标题原生展开')
  await pairedHost.locator('#g-paired li strong').click()
  await settle(200)
  assert.deepEqual(range(await sel()), range(k0), '点击容器内 Markdown 子块不改正文选区')
  assert.equal(await pairedHost.count(), 1, '配对容器点击不显形')
  assert.equal(await editCount(), 0, '零写回（edit.request 计数为 0）')
  await pairedHost.hover()
  await pairedHost.locator('.vsidian-graphic-chrome-edit').click()
  await settle(250)
  assert.deepEqual(range(await sel()), [PAIRED_FROM, PAIRED_TO], '编辑按钮选中整对标签及其中 Markdown')
  assert.equal(await pairedHost.count(), 0, '配对容器显形')
  passed++
  console.log('[HTML 守卫][PASS] K 配对容器：折叠标题与内部 Markdown 子块点击受保护，编辑按钮选中整对')

  // ---- L：悬停提示文案随新语义更新 ----
  await initDoc()
  assert.equal(await blockHost.getAttribute('data-tooltip'), 'HTML 区块——移入光标或点按钮编辑源码',
    '块级 HTML 悬停提示说明两个入口')
  passed++
  console.log('[HTML 守卫][PASS] L 悬停提示文案与入口一致')

  // ---- M：HTML 块内与配对容器内的嵌入卡——卡片自持交互，外层守卫不介入 ----
  // 回归防线：#742 首版把 ignoreEvent 对卡片内目标的返回值由 true 翻成 false、宿主
  // 按下守卫也没有嵌入豁免——卡内按下会把焦点交给外层编辑器，卡内编辑器拿不到
  // 焦点（#742 之前卡片内点击即进入卡内编辑，#567 起的口径）
  const EMBED_B = ['目标B 开头段落，用于点击。', '', '目标B 结尾'].join('\n')
  const EMBED_BLOCK = ['<div id="g-embed-block">', '', '![[目标B]]', '', '</div>'].join('\n')
  const EMBED_PAIRED = ['<details open id="g-embed-paired">', '<summary>配对容器</summary>', '', '![[目标B]]', '', '</details>'].join('\n')
  const EMBED_DOC = ['开篇段落。', '', EMBED_BLOCK, '', EMBED_PAIRED, '', '尾段正文。'].join('\n')
  const initEmbedDoc = async () => {
    await page.evaluate(([a, b]) => window.initGuardEmbedDoc(a, b), [EMBED_DOC, EMBED_B])
    await page.locator('.vsidian-embed-card-live .cm-content').nth(1).waitFor({ state: 'visible', timeout: 5000 })
    await painted()
  }
  await initEmbedDoc()
  const embedCards = page.locator('.vsidian-embed-card')
  assert.equal(await embedCards.count(), 2, '块级宿主与配对容器里各有一张嵌入卡')
  const embedFocus = (index) => page.evaluate((i) => {
    const content = document.querySelectorAll('.vsidian-embed-card')[i]
      ?.querySelector('.vsidian-embed-card-live .cm-content')
    return content !== undefined && content !== null && content.contains(document.activeElement)
  }, index)
  for (const [index, owner] of [[0, '块级宿主'], [1, '配对容器']]) {
    await initEmbedDoc()
    const m0 = await sel()
    const cardLine = embedCards.nth(index).locator('.cm-line').first()
    const cardText = embedCards.nth(index).locator('.vsidian-embed-card-live .cm-content')
    await page.evaluate(() => window.blurGuardEditor())
    await cardLine.click()
    await settle(250)
    assert.equal(await embedFocus(index), true, `${owner}内的卡片：外层未聚焦时点击卡内文字，焦点进入卡内编辑器`)
    assert.deepEqual(range(await sel()), range(m0), `${owner}内的卡片：点击不移动外层选区`)
    assert.equal(await page.locator('.vsidian-live-html').count(), 2, `${owner}内的卡片：点击不显形（两个宿主都在场）`)
    // 键入落在卡内文档，不落入外层文档
    await page.keyboard.type('键入')
    await settle(200)
    assert.ok((await cardText.innerText()).includes('键入'), `${owner}内的卡片：键入落在卡内文档`)
    assert.equal((await sel()).doc, EMBED_DOC, `${owner}内的卡片：外层文档不变`)
    // 卡内拖选：选中的是卡内文字，外层选区不动，容器不显形
    await dragAcross(cardLine)
    const picked = await domSelection()
    assert.ok(picked.length > 0 && picked.includes('键入'),
      `${owner}内的卡片：拖选选中卡内文字（实际 ${JSON.stringify(picked)}）`)
    assert.deepEqual(range(await sel()), range(m0), `${owner}内的卡片：卡内拖选不移动外层选区`)
    assert.equal(await page.locator('.vsidian-live-html').count(), 2, `${owner}内的卡片：卡内拖选不显形`)
  }
  passed++
  console.log('[HTML 守卫][PASS] M HTML 块内与配对容器内的嵌入卡：卡内点击聚焦、键入与拖选落在卡内，外层选区不动、不显形')

  // ---- N：嵌入卡内部 Live 自己渲染的 HTML 块——保护对每个 Live 实例各自成立 ----
  // 回归防线：宿主按下守卫曾按「目标在任一嵌入作用域内」豁免，而卡片宿主自身带作用域
  // 标记——卡内 Live 的 HTML 块被整个豁免，只剩 ignoreEvent 一层（带修饰键的按下会
  // 扩选、未聚焦首按会落光标）。卡内块的右键菜单以嵌入视图为目标，三项同口径
  const N_TEXT = '卡内加粗渲染文字'
  const N_OUTER = ['开篇段落。', '', '<div><p id="n-outer-text">外层渲染文字</p></div>',
    '', '![[目标B]]', '', '尾段正文。'].join('\n')
  const N_EMBED_TAIL = '目标B 结尾。'
  const N_EMBED = ['目标B 开头。', '', '<div id="n-embed-block">',
    '  <p id="n-embed-text">卡内<b>加粗</b>渲染文字</p>',
    '  <a id="n-embed-link" href="#card-heading">跳到卡内标题</a>',
    '</div>', '', '## card-heading', '', N_EMBED_TAIL].join('\n')
  await page.evaluate(([a, b]) => window.initGuardEmbedDoc(a, b), [N_OUTER, N_EMBED])
  await page.evaluate(() => window.setGuardCursor(0))
  // 嵌入文档的 id 带文档作用域前缀（文档样式隔离给元素 id 加命名空间），按后缀定位
  const nText = '[id$="--n-embed-text"]'
  const cardHost = embedCards.nth(0).locator('.vsidian-live-html', { has: page.locator('[id$="--n-embed-block"]') })
  await cardHost.waitFor({ state: 'visible', timeout: 5000 })
  await painted()
  const cardText = embedCards.nth(0).locator('.vsidian-embed-card-live .cm-content')
  const cardBlocks = embedCards.nth(0).locator('.vsidian-live-html')
  const cardTextBefore = await cardText.innerText()
  assert.equal(await cardBlocks.count(), 1, '前置：卡内 Live 渲染出一个 HTML 块')
  await page.evaluate(() => window.blurGuardEditor())
  await cardHost.locator(nText).click()
  await settle(250)
  assert.equal(await embedFocus(0), true, '卡内块：外层与卡内都未聚焦时，首次按下把焦点交给卡内编辑器（不是外层）')
  assert.equal(await cardBlocks.count(), 1, '卡内块：首次按下不显形')
  await cardHost.locator(nText).click({ modifiers: ['Shift'] })
  await settle(250)
  assert.equal(await domSelection(), '', '卡内块：Shift+点击不扩选（带修饰键的按下被拦）')
  assert.equal(await cardBlocks.count(), 1, '卡内块：Shift+点击不显形')
  assert.equal(await embedFocus(0), true, '卡内块：焦点仍在卡内编辑器')
  /** 点回卡内块（写哨兵后焦点在页外的文本域——首按只交还焦点）再拖选卡内渲染文字 */
  const cardTextEl = cardHost.locator(nText)
  const dragCardText = async () => {
    await cardTextEl.click()
    await settle(150)
    await dragAcross(cardTextEl)
    assert.equal(await domSelection(), N_TEXT, '卡内块：拖选选中卡内渲染文字')
  }
  // Ctrl+C：复制选中的卡内渲染文字
  await seedClipboard('哨兵-卡内键位复制之前')
  await dragCardText()
  await page.keyboard.press('Control+C')
  await settle(200)
  let nClip = await readClipboardByPaste()
  assert.equal(nClip.text, N_TEXT, '卡内块：Ctrl+C 复制选中的卡内渲染文字')
  assert.ok(/<b[^>]*>加粗<\/b>/.test(nClip.html), '卡内块：Ctrl+C 同样带 HTML 一份')
  // 右键菜单以嵌入视图为目标：复制取卡内渲染文字，粘贴不发起剪贴板读取、不动卡内文档
  await seedClipboard('哨兵-卡内菜单复制之前')
  await dragCardText()
  const nBox = await cardTextEl.boundingBox()
  const rightClickCardText = () => page.mouse.click(
    nBox.x + nBox.width / 2, nBox.y + nBox.height / 2, { button: 'right' })
  await rightClickCardText()
  await menuItem('copy').waitFor({ state: 'visible', timeout: 3000 })
  assert.equal(await menuItem('copy').isEnabled(), true, '卡内块：拖选了渲染文字时菜单复制项可用')
  await menuItem('copy').click()
  await settle(250)
  assert.equal(await menuOpen(), 0, '菜单关闭')
  nClip = await readClipboardByPaste()
  assert.equal(nClip.text, N_TEXT, '卡内块：右键菜单复制取卡内渲染文字')
  assert.equal(await cardText.innerText(), cardTextBefore, '卡内块：菜单复制不动卡内文档')
  for (const command of ['paste', 'pastePlain']) {
    await dragCardText()
    await rightClickCardText()
    await menuItem(command).waitFor({ state: 'visible', timeout: 3000 })
    await menuItem(command).click()
    await settle(250)
    assert.equal(await page.evaluate(() => window.sentGuard().some((m) => m.kind === 'clipboard.read')), false,
      `卡内块：渲染区选区在场时，菜单「${command}」不发起剪贴板读取`)
    assert.equal(await cardText.innerText(), cardTextBefore, `卡内块：菜单「${command}」不作用于卡内文档`)
  }
  // 还焦回归（嵌入视图，与 C 组同一次序）：挂起渲染帧后菜单关闭还焦，DOM 选区须同步成
  // 卡内编辑器的正文选区（文末光标）——直接聚焦内容区会让浏览器把它挪到卡内文档开头
  await page.evaluate((pos) => window.focusGuardEmbed(pos), N_EMBED.length)
  await page.evaluate(() => window.holdGuardRaf(true))
  try {
    await dragCardText()
    await rightClickCardText()
    await menuItem('copy').waitFor({ state: 'visible', timeout: 3000 })
    await settle(80)
    await menuItem('copy').click()
    await settle(250)
    assert.equal(await menuOpen(), 0, '卡内块：菜单关闭')
    assert.deepEqual(await page.evaluate(() => window.domSelectionAnchor()), [N_EMBED_TAIL, N_EMBED_TAIL.length],
      '卡内块：菜单关闭还焦后 DOM 选区同步成卡内正文选区（文末光标），没有被挪到卡内文档开头')
  } finally {
    await page.evaluate(() => window.holdGuardRaf(false))
  }
  await settle(200)
  assert.equal((await sel()).doc, N_OUTER, '卡内块的操作不动外层文档')
  // 外层另一个 HTML 块的右键菜单不能拿卡内选区当可复制的对象。
  await dragCardText()
  assert.equal((await sel()).empty, true, '前置：外层自身的正文选区折叠')
  await page.locator('#n-outer-text').click({ button: 'right' })
  await menuItem('copy').waitFor({ state: 'visible', timeout: 3000 })
  assert.equal(await menuItem('copy').isEnabled(), false, '外层菜单不认卡内渲染选区')
  assert.equal(await menuItem('cut').isEnabled(), false, '外层菜单不允许剪切卡内选区')
  await page.keyboard.press('Escape')
  const cardLink = cardHost.locator('[id$="--n-embed-link"]')
  assert.match(await cardLink.getAttribute('href'), /^#vsref_[^#]+--card-heading$/, 'DOM 锚点仍按 B 文档隔离')
  await cardLink.click()
  const cardActivation = await page.evaluate(() => window.sentGuard()
    .find((m) => m.kind === 'refEdit.message' && m.message.kind === 'link.activate'))
  assert.ok(cardActivation?.fsPath.endsWith('目标B.md'), '页内跳转经 B 笔记的端口发送')
  assert.equal(cardActivation.message.href, '#card-heading', '宿主收到 B 源文中的锚点，不含 DOM 前缀')
  assert.equal(await cardBlocks.count(), 1, '卡内块全程不显形')
  passed++
  console.log('[HTML 守卫][PASS] N 卡内 Live 的 HTML 块独立受保护：首按交焦、Shift+点击不扩选、右键复制/粘贴与还焦同口径，外层菜单不消费卡内选区')

  // ---- O：菜单开着时滚出 HTML 的挂载范围，渲染选区失效也不能剪切旧正文 ----
  const oBody = '要保留的正文段。'
  const oDoc = [oBody, '', BLOCK, '', ...Array.from({ length: 240 }, (_, i) => `长文第 ${i + 1} 行。\n`)].join('\n')
  await page.evaluate((text) => window.initGuardDoc(text), oDoc)
  await blockHost.locator('#g-text').waitFor({ state: 'visible', timeout: 5000 })
  await page.evaluate((pos) => window.setGuardCursor(pos), oBody.length)
  await settle(150)
  await page.keyboard.press('Shift+ArrowLeft')
  await settle(150)
  const oRange = range(await sel())
  assert.ok(oRange[0] < oRange[1] && oRange[1] <= oBody.length, '前置：首行有非空正文选区')
  const oText = blockHost.locator('#g-text')
  await dragAcross(oText)
  assert.equal(await domSelection(), RENDERED_TEXT, '前置：原生 DOM 选中了块内渲染文字')
  const oBox = await oText.boundingBox()
  await page.mouse.click(oBox.x + oBox.width / 2, oBox.y + oBox.height / 2, { button: 'right' })
  await menuItem('cut').waitFor({ state: 'visible', timeout: 3000 })
  assert.equal(await menuItem('cut').isEnabled(), true, '剪切从渲染选区打开时可用')
  const viewport = await page.locator('.cm-scroller').first().boundingBox()
  await page.mouse.move(viewport.x + viewport.width - 30, viewport.y + viewport.height - 25)
  await page.mouse.wheel(0, 5100)
  await blockHost.waitFor({ state: 'detached', timeout: 5000 })
  assert.equal(await domSelection(), '', '滚动卸载后，渲染 DOM 选区已经失效')
  assert.deepEqual(range(await sel()), oRange, '此时旧正文选区仍在')
  assert.equal(await menuOpen(), 1, '菜单没有因滚动关闭')
  await menuItem('cut').click()
  await settle(200)
  assert.equal((await sel()).doc, oDoc, '失效的渲染选区不能变成正文剪切')
  assert.equal(await editCount(), 0, '没有写回 Markdown')
  assert.equal(await menuOpen(), 0, '命令完成后菜单关闭')
  passed++
  console.log('[HTML 守卫][PASS] O 滚动卸载渲染选区后，剪切不回落旧正文选区')

  assert.equal(errors.length, 0, `全程零页面异常（实际 ${JSON.stringify(errors)}）`)
} finally {
  await browser.close()
}
console.log(`[HTML 守卫] 全部 ${passed} 组断言通过`)
