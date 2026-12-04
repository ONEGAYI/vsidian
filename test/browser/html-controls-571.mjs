// #571（T06）表单 details 与音视频双模式行为的原生浏览器回归（真实
// Chromium + 生产控制器 + 合成真实 WAV）：Reading 承载原生交互（表单
// 真实输入/选择/勾选、details 真实展开、媒体真实播放——readyState/
// currentTime 推进），提交不导航、零写回；Live 渲染区受点击保护（#742）——
// 控件与媒体点击为原生交互、不显形，进入源码经编辑按钮；释放与模式切换后无持续播放。
// 选择器纪律：双容器常驻并存（另一侧 display:none），同 id 在两侧各有一
// 份——一切 DOM 断言按活跃容器作用域查询（.vsidian-view-reading /
// .vsidian-live-html），不用 document 级 id 查询。
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build, artifactPath, chromium } from './runtime.mjs'
import { buildZhLocaleIsland } from './localeIsland.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const bundle = artifactPath(root, 'html-controls-571/html-controls-571.js')
await build({ entryPoints: [path.join(root, 'test/browser/html-controls-571Fixture.ts')],
  bundle: true, outfile: bundle, format: 'iife',
  loader: { '.woff2': 'dataurl', '.svg': 'file' }, assetNames: 'assets/[name]' })

const { islandHtml } = await buildZhLocaleIsland(root)

/** 文档：块级 HTML（details + 表单 + video/audio）+ 行内 audio */
const DOC = [
  '开篇段落。',
  '',
  '<div id="t6-block">',
  '  <details id="t6-details"><summary>展开更多</summary><p id="t6-hidden">折叠正文</p></details>',
  '  <form action="https://example.com/submit" method="get">',
  '    <input id="t6-text" type="text" value="初始">',
  '    <select id="t6-sel"><option value="a">甲</option><option value="b">乙</option></select>',
  '    <input id="t6-check" type="checkbox">',
  '    <button id="t6-submit" type="submit">提交</button>',
  '  </form>',
  '  <video id="t6-video" src="t6-tone.wav" controls muted autoplay></video>',
  '  <audio id="t6-audio" src="t6-tone.wav" controls></audio>',
  '</div>',
  '',
  '行内段落 <audio src="t6-tone.wav" controls>（行内音频）</audio> 收尾。',
  '',
  '尾段。',
].join('\n')

const MIXED_DETAILS = [
  '<details id="t6-mixed" style="padding-left: 8px">',
  '<summary>安装说明</summary>',
  '',
  '1. 下载 **离线包**',
  '2. 阅读说明',
  '',
  '```text',
  'install offline',
  '```',
  '',
  '</details>',
].join('\n')
const MIXED_DOC = [
  '前文', '', '<style>', '#t6-mixed li > strong { color: rgb(12, 120, 76); }', '</style>', '',
  MIXED_DETAILS, '# 容器外标题',
].join('\n')

/** Reading 容器作用域内查询（断言不落隐藏的 Live 副本） */
const R = (sel) => `.vsidian-view-reading ${sel}`

const browser = await chromium.launch({ headless: true,
  channel: process.env.VSIDIAN_TEST_BROWSER_CHANNEL || undefined })
let passed = 0
try {
  const page = await browser.newPage({ viewport: { width: 900, height: 640 } })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  let navigated = 0
  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame()) {
      navigated += 1
    }
  })
  await page.setContent(`<html lang="zh-CN"><body>${islandHtml}<div id="app"></div></body></html>`)
  await page.addStyleTag({ content: 'html, body { margin: 0; height: 100%; } #app { height: 100vh; }' })
  await page.addStyleTag({ path: bundle.replace(/\.js$/, '.css') })
  await page.addScriptTag({ path: bundle })

  const settle = (ms = 250) => page.waitForTimeout(ms)
  const media = () => page.evaluate(() => window.grabT6Media())
  const editCount = () => page.evaluate(() =>
    window.sentT6().filter((m) => m.kind === 'edit.request' || m.kind === 'conflict.report').length)

  await page.evaluate((text) => window.initT6Doc(text, { 't6-tone.wav': window.TONE_WAV }), DOC)
  await settle(400)

  // ============ Reading 模式 ============
  await page.evaluate(() => window.setT6Mode('reading'))
  await settle(600)
  const editsBaseline = await editCount()

  // ---- A：details 真实展开（点击 summary → open 属性翻转 + 内容可见性）----
  const summaryBox = await page.locator(R('#t6-details > summary')).first().boundingBox()
  assert.ok(summaryBox, 'Reading 态 details/summary 在场')
  const openBefore = await page.evaluate((sel) => document.querySelector(sel)?.open ?? null, R('#t6-details'))
  const hiddenVisibleBefore = await page.evaluate((sel) => {
    const el = document.querySelector(sel)
    return el ? el.checkVisibility() : null
  }, R('#t6-hidden'))
  assert.equal(openBefore, false, '初始收起')
  assert.equal(hiddenVisibleBefore, false, '收起态正文不可见')
  await page.mouse.click(summaryBox.x + summaryBox.width / 2, summaryBox.y + summaryBox.height / 2)
  await settle(150)
  assert.equal(await page.evaluate((sel) => document.querySelector(sel)?.open ?? null, R('#t6-details')), true,
    '点击 summary 真实展开（open 属性翻转——原生交互不被容器点击委托吞掉）')
  assert.equal(await page.evaluate((sel) => document.querySelector(sel)?.checkVisibility() ?? null, R('#t6-hidden')), true,
    '展开后折叠正文可见（非仅 DOM 存在）')
  passed++
  console.log('[T06 控件][PASS] A Reading details 真实展开（open 翻转 + 可见性）')

  // ---- B：表单真实输入/勾选/选择（无写回）----
  const inputBox = await page.locator(R('#t6-text')).first().boundingBox()
  assert.ok(inputBox, 'Reading 态文本输入在场')
  await page.mouse.click(inputBox.x + inputBox.width / 2, inputBox.y + inputBox.height / 2)
  await settle(100)
  const focusProbe = await page.evaluate((sel) => ({
    activeId: document.activeElement?.id ?? null,
    inReading: document.querySelector(sel) !== null,
  }), R('#t6-text'))
  assert.ok(focusProbe.inReading, 'Reading 态输入框在场（作用域查询命中）')
  assert.equal(focusProbe.activeId, 't6-text', '点击聚焦输入框（原生焦点不被吞）')
  await page.keyboard.type('编辑')
  await settle(100)
  const typed = await page.evaluate((sel) => document.querySelector(sel)?.value ?? '', R('#t6-text'))
  assert.ok(typed.includes('编辑'), `真实键入落到输入框（实际 ${typed}）`)
  await page.keyboard.press('End')

  const checkBox = await page.locator(R('#t6-check')).first().boundingBox()
  await page.mouse.click(checkBox.x + checkBox.width / 2, checkBox.y + checkBox.height / 2)
  await settle(100)
  assert.equal(await page.evaluate((sel) => document.querySelector(sel)?.checked, R('#t6-check')), true,
    'checkbox 真实点击勾选')

  // select：真实键盘选择（focus + ArrowDown——原生选项移动）
  await page.focus(R('#t6-sel'))
  await page.keyboard.press('ArrowDown')
  await settle(100)
  assert.equal(await page.evaluate((sel) => document.querySelector(sel)?.value, R('#t6-sel')), 'b',
    'select 真实键盘选择（ArrowDown 移动选项）')
  passed++
  console.log('[T06 控件][PASS] B Reading 表单真实输入/勾选/选择')

  // ---- C：媒体真实播放（muted autoplay 解码推进）----
  await settle(600)
  const videoState = await page.evaluate((sel) => {
    const el = document.querySelector(sel)
    return el ? { paused: el.paused, currentTime: el.currentTime, readyState: el.readyState, src: el.getAttribute('src') } : null
  }, R('#t6-video'))
  assert.ok(videoState, 'Reading 态 video 在场')
  assert.ok(videoState.src !== null && videoState.src.startsWith('data:audio/wav'),
    `video 装载解析地址（实际 ${JSON.stringify(videoState.src?.slice(0, 40))}）`)
  assert.ok(!videoState.paused && videoState.currentTime > 0,
    `video muted autoplay 真实播放（paused=false 且 currentTime 推进；实际 ${JSON.stringify(videoState)}）`)
  assert.ok(videoState.readyState >= 2, `video 已取得媒体数据（readyState≥2；实际 ${videoState.readyState}）`)
  passed++
  console.log('[T06 控件][PASS] C Reading 媒体真实装载与播放（data: WAV 解码推进）')

  // ---- D：提交不导航（form action 外站 → 点击后 webview 不动）----
  const submitBox = await page.locator(R('#t6-submit')).first().boundingBox()
  assert.ok(submitBox, '提交按钮在场')
  await page.mouse.click(submitBox.x + submitBox.width / 2, submitBox.y + submitBox.height / 2)
  await settle(250)
  assert.equal(navigated, 0, `表单提交不导航 webview（framenavigated 0；实际 ${navigated}）`)
  passed++
  console.log('[T06 控件][PASS] D Reading 表单提交不导航（无表单后端）')

  // ---- E：零写回（表单/媒体交互不产生编辑事务）----
  assert.equal(await editCount(), editsBaseline,
    'Reading 控件交互零写回（edit.request/conflict.report 计数不变）')
  passed++
  console.log('[T06 控件][PASS] E Reading 临时交互零写回（不触 dirty/撤销栈）')

  // ---- F：文档替换释放（旧块卸载 → 媒体释放无持续播放）----
  const refCount = await page.evaluate(() => window.keepT6MediaRefs())
  assert.ok(refCount >= 3, `抓到媒体引用（video/audio/行内 audio；实际 ${refCount}）`)
  await page.evaluate(() => window.initT6Doc('替换后的普通文档。\n\n段落。', {}))
  await settle(400)
  const released = await page.evaluate(() => window.readT6MediaRefs())
  assert.ok(released.length > 0 && released.every((m) => m.paused && m.src === null),
    `文档替换后旧媒体释放（全部 paused 且 src 剥除；实际 ${JSON.stringify(released)}）`)
  passed++
  console.log('[T06 控件][PASS] F 文档替换释放（无持续播放 + 断流）')

  // ---- G：模式切换暂停（reading→live：隐藏容器媒体停；live→reading：widget 媒体停）----
  await page.evaluate((text) => window.initT6Doc(text, { 't6-tone.wav': window.TONE_WAV }), DOC)
  await settle(400)
  await page.evaluate(() => window.setT6Mode('reading'))
  await settle(800)
  const playingVideoBefore = await page.evaluate((sel) => {
    const el = document.querySelector(sel)
    return el ? !el.paused && el.currentTime > 0 : false
  }, R('#t6-video'))
  assert.ok(playingVideoBefore, '切模式前 Reading video 在播放（前置条件）')
  await page.evaluate(() => window.setT6Mode('live'))
  await settle(200)
  const readingVideoAfter = await page.evaluate((sel) => {
    const el = document.querySelector(sel)
    return el ? el.paused : null
  }, R('#t6-video'))
  assert.equal(readingVideoAfter, true, '切到 live 后隐藏阅读容器内的 video 已暂停（双向对称防线）')
  // live 侧 widget 的同源 video（新元素、muted autoplay）播放中 → 切回 reading 应暂停
  await settle(600)
  const livePlaying = await page.evaluate(() => {
    const els = Array.from(document.querySelectorAll('.vsidian-live-html video, .vsidian-live-inline-html audio'))
    return els.some((el) => !el.paused && el.currentTime > 0)
  })
  assert.ok(livePlaying, 'live 侧 widget 媒体在播放（前置条件——新元素 muted autoplay）')
  await page.evaluate(() => window.setT6Mode('reading'))
  await settle(200)
  const livePausedAfter = await page.evaluate(() =>
    Array.from(document.querySelectorAll('.vsidian-live-html video, .vsidian-live-inline-html audio'))
      .every((el) => el.paused))
  assert.ok(livePausedAfter, '切回 reading 后 live widget 媒体全部暂停')
  passed++
  console.log('[T06 控件][PASS] G 模式切换双向暂停（隐藏面媒体即停）')

  // ============ Live 模式（#742 改判）：渲染区受点击保护——控件原生交互、点击不显形 ============
  await page.evaluate(() => window.setT6Mode('live'))
  await settle(600)
  const editsBeforeLive = await editCount()
  // 贴近真实使用：先把焦点与光标放进正文（尾段），再操作渲染区
  await page.locator('.cm-line').filter({ hasText: '尾段。' }).click()
  await settle(150)
  const liveSel = () => page.evaluate(() => {
    const { from, to, empty } = window.readT6Source()
    return { from, to, empty }
  })
  const liveRendered = () => page.locator('.vsidian-live-html').count()
  /** 渲染区可能被前面的正文点击滚出视口：页面级坐标点击前先滚入 */
  const boxInView = async (locator) => {
    await locator.scrollIntoViewIfNeeded()
    return locator.boundingBox()
  }
  const selBeforeClick = await liveSel()
  assert.equal(await liveRendered(), 1, 'Live 块级 widget 在场')

  // ---- H：点击 Live widget 内 select 控件 → 原生聚焦（不显形、选区不变）----
  const liveSelect = await boxInView(page.locator('.vsidian-live-html #t6-sel').first())
  assert.ok(liveSelect, 'Live widget 内 select 在场')
  await page.mouse.click(liveSelect.x + liveSelect.width / 2, liveSelect.y + liveSelect.height / 2)
  await settle(200)
  assert.equal(await page.evaluate(() => document.activeElement?.id ?? ''), 't6-sel',
    '点击聚焦 select（原生控件交互——受点击保护）')
  assert.deepEqual(await liveSel(), selBeforeClick, '编辑器选区不变')
  assert.equal(await liveRendered(), 1, 'widget 仍在场（不显形）')
  passed++
  console.log('[T06 控件][PASS] H Live 点击 select 控件 = 原生聚焦（不显形）')

  // ---- I：点击 Live widget 内 details summary → 原生展开；输入框真实键入、checkbox 勾选 ----
  const liveSummary = await boxInView(page.locator('.vsidian-live-html #t6-details summary').first())
  assert.ok(liveSummary, 'summary 在场')
  await page.mouse.click(liveSummary.x + liveSummary.width / 2, liveSummary.y + liveSummary.height / 2)
  await settle(200)
  assert.equal(await page.evaluate(() => document.querySelector('.vsidian-live-html #t6-details')?.open ?? null), true,
    '点击 summary 原生展开')
  assert.equal(await page.locator('.vsidian-live-html #t6-details').count(), 1, 'details 元素仍在场（不显形）')
  assert.deepEqual(await liveSel(), selBeforeClick, '编辑器选区不变')
  const liveInput = await boxInView(page.locator('.vsidian-live-html #t6-text').first())
  await page.mouse.click(liveInput.x + liveInput.width / 2, liveInput.y + liveInput.height / 2)
  await page.keyboard.press('End')
  await page.keyboard.type('编辑')
  await settle(150)
  const liveTyped = await page.evaluate(() => document.querySelector('.vsidian-live-html #t6-text')?.value ?? '')
  assert.ok(liveTyped.includes('编辑'), `Live 输入框真实键入（实际 ${liveTyped}）`)
  const liveCheck = await boxInView(page.locator('.vsidian-live-html #t6-check').first())
  await page.mouse.click(liveCheck.x + liveCheck.width / 2, liveCheck.y + liveCheck.height / 2)
  await settle(150)
  assert.equal(await page.evaluate(() => document.querySelector('.vsidian-live-html #t6-check')?.checked), true,
    'Live checkbox 真实勾选')
  assert.equal(await liveRendered(), 1, '控件交互全程 widget 在场')
  passed++
  console.log('[T06 控件][PASS] I Live details 展开、输入框键入、勾选均为原生交互（不显形）')

  // ---- J：点击 Live widget 内 video → 原生命中区不显形；零写回 + 不导航；显形后才释放 ----
  const videoRefCount = await page.evaluate(() => window.keepT6MediaRefs('.vsidian-live-html video, .vsidian-live-html audio'))
  assert.ok(videoRefCount >= 1, 'Live 媒体引用已抓取')
  const liveVideo = await boxInView(page.locator('.vsidian-live-html #t6-video').first())
  assert.ok(liveVideo, 'video 命中区在场')
  const liveVideoPaused = () => page.evaluate(() => {
    const el = document.querySelector('.vsidian-live-html #t6-video')
    return el ? el.paused : null
  })
  await page.mouse.click(liveVideo.x + liveVideo.width / 2, Math.min(liveVideo.y + liveVideo.height - 8, liveVideo.y + 30))
  // 媒体控件的原生键盘交互：视频获得焦点后空格切换播放/暂停——渲染区内的媒体可被
  // 用户触发（自动播放见 G 组）。headless 下合成鼠标点击不触发视频画面的切换
  // （Chromium 媒体控件对真实手势的依赖，探针实证），鼠标路径列入人工验证
  await page.locator('.vsidian-live-html #t6-video').first().focus()
  const pausedBefore = await liveVideoPaused()
  assert.notEqual(pausedBefore, null, 'Live video 元素在场')
  await page.keyboard.press('Space')
  await page.waitForFunction((before) => {
    const el = document.querySelector('.vsidian-live-html #t6-video')
    return el ? el.paused !== before : false
  }, pausedBefore, { timeout: 3000 }).catch(() => {})
  assert.notEqual(await liveVideoPaused(), pausedBefore, '焦点在视频上时空格原生切换播放/暂停（媒体播放交互归渲染区）')
  assert.equal(await liveRendered(), 1, '点击媒体命中区不显形')
  assert.equal(await page.evaluate(() => window.readT6MediaRefs().filter((m) => m.connected).length), videoRefCount,
    'widget 未退场，媒体未释放')
  assert.equal(navigated, 0, '全程零导航')
  assert.equal(await editCount(), editsBeforeLive, 'Live 控件交互零写回')
  // 进入源码（编辑按钮）→ widget 退场 → 媒体释放
  await page.locator('.vsidian-live-html .vsidian-graphic-chrome-edit').first().click()
  await settle(200)
  const selText3 = await page.evaluate(() => document.getSelection()?.toString() ?? '')
  assert.ok(selText3.includes('t6-video'), '编辑按钮选中完整源码（含媒体行）')
  assert.equal(await liveRendered(), 0, '显形后 widget 撤下')
  const liveRefs = await page.evaluate(() => window.readT6MediaRefs())
  assert.ok(liveRefs.length > 0 && liveRefs.every((m) => !m.connected && m.paused && m.src === null),
    `widget 退场媒体已释放（paused + 断流；实际 ${JSON.stringify(liveRefs)}）`)
  assert.equal(await editCount(), editsBeforeLive, '进入源码零写回')
  passed++
  console.log('[T06 控件][PASS] J Live 媒体命中区点击不显形、聚焦后空格原生切换播放；显形后释放 + 零写回')

  // ---- K：跨空行的列表、围栏和 authored CSS 与原生折叠一同呈现 ----
  await page.evaluate((text) => {
    window.initT6Doc(text)
    window.setT6Mode('reading')
  }, MIXED_DOC)
  const mixedSummary = page.locator(R('#t6-mixed > summary'))
  const mixedCode = page.locator(R('#t6-mixed pre > code'))
  const mixedItem = page.locator(R('#t6-mixed ol > li > strong'))
  await mixedSummary.waitFor({ state: 'visible' })
  assert.equal(await mixedItem.count(), 0, '收起时列表未挂载')
  assert.equal(await mixedCode.count(), 0, '收起时围栏未挂载')
  assert.equal(await page.locator(R('h1')).textContent(), '容器外标题', '闭标签后的标题正常分块')
  await page.screenshot({ path: artifactPath(root, 'html-controls-571/details-closed.png') })
  await mixedSummary.click()
  assert.equal(await mixedItem.textContent(), '离线包', '列表实际挂在 details 内')
  assert.equal(await mixedItem.evaluate((el) => el.checkVisibility()), true, '展开后列表可见')
  assert.equal(await mixedCode.evaluate((el) => el.checkVisibility()), true, '展开后围栏可见')
  assert.equal((await mixedCode.textContent())?.trim(), 'install offline', '围栏按 Markdown 渲染')
  assert.equal(await page.locator(R('#t6-mixed .vsidian-reading-code-card')).count(), 1, '常规代码卡在容器内仍可用')
  const mixedCodeHeader = page.locator(R('#t6-mixed .vsidian-code-card-header'))
  await mixedCodeHeader.click({ position: { x: 40, y: 10 } })
  assert.equal(await mixedCode.evaluate((el) => el.checkVisibility()), false, '围栏自身的折叠样式在原生容器内也生效')
  await mixedCodeHeader.click({ position: { x: 40, y: 10 } })
  assert.equal(await mixedCode.evaluate((el) => el.checkVisibility()), true, '代码卡能独立展开')
  assert.equal(await mixedItem.evaluate((el) => getComputedStyle(el).color), 'rgb(12, 120, 76)', '容器后代选择器实际着色')
  assert.equal(await mixedSummary.evaluate((el) => getComputedStyle(el.parentElement).paddingLeft), '8px', '容器保留行内样式')
  await page.screenshot({ path: artifactPath(root, 'html-controls-571/details-open.png') })
  await mixedSummary.click()
  await mixedCode.waitFor({ state: 'detached', timeout: 4000 })

  await page.evaluate(() => window.setT6Mode('live'))
  const liveMixedSummary = page.locator('.vsidian-live-html #t6-mixed > summary')
  await liveMixedSummary.waitFor({ state: 'visible' })
  assert.equal(await page.locator('.vsidian-live-html #t6-mixed ol strong').count(), 0)
  // #742：点击 summary 原生展开（受点击保护，不再显形）
  await liveMixedSummary.click()
  assert.equal(await page.locator('.vsidian-live-html #t6-mixed ol strong').textContent({ timeout: 4000 }), '离线包')
  const itemGap = await page.locator('.vsidian-live-html #t6-mixed ol > li').evaluateAll(([first, second]) =>
    second.getBoundingClientRect().top - first.getBoundingClientRect().bottom)
  assert.ok(Math.abs(itemGap) < 6, `HTML 内部的序列化换行不应画成空行，实测间隔 ${itemGap}px`)
  await liveMixedSummary.click()
  await page.locator('.vsidian-live-html #t6-mixed ol strong').waitFor({ state: 'detached', timeout: 4000 })
  // 进入源码：编辑按钮显形整对标签及正文，不包含后文
  await page.locator('.vsidian-live-html .vsidian-graphic-chrome-edit').first().click()
  assert.equal(await page.evaluate(() => document.getSelection()?.toString()), MIXED_DETAILS, '编辑按钮显形整对标签及正文，不包含后文')
  assert.equal(await editCount(), editsBeforeLive, '折叠和进入源码均不改写文档')
  passed++
  console.log('[T06 控件][PASS] K 跨空行 details 的原生展开/收起、样式与编辑按钮精确显形')

  // ---- L：比较同级 Markdown 标题，而不是把不同类型的文字强制拉平 ----
  const typographyDoc = [
    '前言', '', '### 容器外同级标题', '',
    '<details open id="t6-typography">', '<summary>标题与代码</summary>', '',
    '### 容器内同级标题', '', '```text', 'same editor font', '```', '',
    '<h3 style="font-size: 23px">作者指定字号</h3>', '', '</details>',
  ].join('\n')
  await page.evaluate((text) => {
    document.body.style.setProperty('--vscode-editor-font-family', 'Consolas, monospace')
    document.body.style.setProperty('--vscode-editor-font-size', '16px')
    document.getElementById('app').style.setProperty('--vsidian-content-font-family', 'sans-serif')
    window.initT6Doc(text)
    window.setT6Mode('reading')
  }, typographyDoc)
  const textMetrics = (locator) => locator.evaluate((el) => {
    const { fontFamily, fontSize, fontWeight, lineHeight } = getComputedStyle(el)
    return { fontFamily, fontSize, fontWeight, lineHeight }
  })
  const insideHeading = 'h3:has-text("容器内同级标题")'
  const authoredHeading = 'h3:has-text("作者指定字号")'
  assert.deepEqual(await textMetrics(page.locator(R(insideHeading))),
    await textMetrics(page.locator(R('h3:has-text("容器外同级标题")'))), '阅读态内外同级标题排版一致')
  assert.equal((await textMetrics(page.locator(R(authoredHeading)))).fontSize, '23px', '不归一化作者原生 HTML 标题')

  await page.evaluate(() => window.setT6Mode('live'))
  const liveTypography = (sel) => `.vsidian-live-html-content #t6-typography ${sel}`
  assert.deepEqual(await textMetrics(page.locator(liveTypography(insideHeading))),
    await textMetrics(page.locator('.cm-content .vsidian-heading-line-3')), 'Live 内外同级标题排版一致')
  assert.equal((await textMetrics(page.locator(liveTypography('pre > code')))).fontFamily, 'Consolas, monospace',
    'Live 中的 Markdown 围栏用编辑器代码字体，和正文设置互不影响')
  assert.equal((await textMetrics(page.locator(liveTypography(authoredHeading)))).fontSize, '23px', 'Live 也保留作者指定字号')
  passed++
  console.log('[T06 控件][PASS] L 容器内外同级标题及设置字体保持一致')

  const longDoc = [
    '前言', '', '<details open id="t6-long"><summary>长代码</summary>', '', '```text',
    ...Array.from({ length: 480 }, (_, i) => `chunk-line-${i + 1} sample`), '```', '', '</details>', '', '尾段',
  ].join('\n')
  await page.evaluate((text) => {
    window.initT6Doc(text)
    window.setT6Mode('reading')
  }, longDoc)
  const longCode = page.locator(R('#t6-long pre > code'))
  const firstChunk = longCode.filter({ hasText: 'chunk-line-1 sample' })
  const lastChunk = longCode.filter({ hasText: 'chunk-line-480 sample' })
  await firstChunk.waitFor({ state: 'visible', timeout: 4000 })
  assert.equal(await lastChunk.count(), 0, '长围栏尾片最初不挂载')
  await page.locator('.vsidian-view-reading').evaluate((el) => { el.scrollTop = el.scrollHeight })
  await lastChunk.waitFor({ state: 'visible', timeout: 4000 })
  await firstChunk.waitFor({ state: 'detached', timeout: 4000 })
  passed++
  console.log('[T06 控件][PASS] M 折叠容器内的大围栏按视口挂载及回收分片')

  const closedDoc = [
    '前言', '', '<details id="t6-long-prose"><summary>长正文</summary>', '',
    ...Array.from({ length: 240 }, (_, i) => [`段落 ${i + 1} 结束`, '']).flat(), '</details>',
  ].join('\n')
  await page.evaluate(text => window.initT6Doc(text), closedDoc)
  const proseSummary = page.locator(R('#t6-long-prose > summary'))
  const prose = page.locator(R('#t6-long-prose p'))
  await proseSummary.waitFor({ state: 'visible', timeout: 4000 })
  assert.equal(await prose.count(), 0, '原生折叠区关闭时不挂载 240 段正文')
  await proseSummary.click()
  await prose.filter({ hasText: '段落 1 结束' }).waitFor({ state: 'visible', timeout: 4000 })
  assert.equal(await prose.filter({ hasText: '段落 240 结束' }).count(), 0, '长正文打开只挂载视口窗口')
  passed++
  console.log('[T06 控件][PASS] N 长正文折叠时不挂载，打开后按视口挂载')

  await page.evaluate((text) => {
    window.initT6Doc(text)
    window.setT6Mode('live')
  }, closedDoc)
  const liveDetails = page.locator('.vsidian-live-html-content #t6-long-prose')
  const liveLongSummary = liveDetails.locator('summary')
  const liveProse = liveDetails.locator('p')
  await liveLongSummary.waitFor({ state: 'visible', timeout: 4000 })
  assert.equal(await liveProse.count(), 0, 'Live 的关闭容器不预建正文 DOM')
  // Live 的普通鼠标点击仍显形源码；这里直接切换原生状态，检验挂载生命周期。
  await liveDetails.evaluate((el) => { el.open = true })
  const firstLiveProse = liveProse.filter({ hasText: '段落 1 结束' })
  const lastLiveProse = liveProse.filter({ hasText: '段落 240 结束' })
  await firstLiveProse.waitFor({ state: 'visible', timeout: 4000 })
  assert.equal(await lastLiveProse.count(), 0, 'Live 展开后尾段仍按视口挂载')
  await page.locator('.cm-scroller').evaluate((el) => { el.scrollTop = el.scrollHeight })
  await lastLiveProse.waitFor({ state: 'visible', timeout: 4000 })
  await firstLiveProse.waitFor({ state: 'detached', timeout: 4000 })
  await liveDetails.evaluate((el) => { el.open = false })
  await lastLiveProse.waitFor({ state: 'detached', timeout: 4000 })
  // 收起后回到容器顶部，避免下一份短文档继承长文档尾部的待恢复视口。
  await page.locator('.cm-scroller').evaluate((el) => { el.scrollTop = 0 })
  await liveLongSummary.scrollIntoViewIfNeeded()
  passed++
  console.log('[T06 控件][PASS] O Live 展开才创建正文，视口回收及关闭卸载')

  // 窄窗口下 CSS 会换显示行，编辑行为不应取决于 Home/End 的视觉行边界。
  const viewport = page.viewportSize()
  await page.setViewportSize({ ...viewport, width: 380 })
  const styledDoc = [
    '前言', '', '<details open id="t6-nested-style"><summary>正文和样式</summary>', '',
    '<style>', '#t6-nested-style strong { color: rgb(142, 12, 33); }', '</style>',
    '', '**容器内样式颜色**', '', '</details>', '', '容器外仍可编辑',
  ].join('\n')
  await page.evaluate(text => window.initT6Doc(text), styledDoc)
  const styledStrong = page.locator('.vsidian-live-html #t6-nested-style strong')
  await styledStrong.waitFor({ state: 'visible', timeout: 4000 })
  const oldCss = '#t6-nested-style strong { color: rgb(142, 12, 33); }'
  const cssLine = page.locator('.cm-content > .cm-line').filter({ hasText: oldCss })
  assert.equal(await cssLine.count(), 1, '嵌套纯 style 源文是当前编辑器的常显行')
  assert.ok(await cssLine.evaluate(el => el.offsetHeight > parseFloat(getComputedStyle(el).lineHeight)),
    '窄窗口里的 CSS 源行折成多行显示')
  const cssStart = styledDoc.indexOf(oldCss)
  const oldColor = '142, 12, 33'
  const newColor = '12, 96, 32'
  const from = cssStart + oldCss.indexOf(oldColor)
  await cssLine.scrollIntoViewIfNeeded()
  const point = await page.evaluate(pos => window.t6SourcePoint(pos), from + 1)
  assert.ok(point, '颜色值在 Live 中有可点击的源码坐标')
  await page.mouse.click(point.x, point.y)
  await page.waitForFunction(({ start, end }) => {
    const source = window.readT6Source()
    return source.focused && source.empty && source.from >= start && source.to <= end
  }, { start: cssStart, end: cssStart + oldCss.length }, { timeout: 4000 })
  await page.evaluate(({ from, to }) => window.selectT6Source(from, to), { from, to: from + oldColor.length })
  await page.keyboard.insertText(newColor)
  assert.equal(await page.evaluate(() => window.readT6Source().doc), styledDoc.replace(oldColor, newColor),
    '只修改 CSS 颜色值，不改动容器和后文')
  await page.waitForFunction(() => {
    const strong = document.querySelector('.vsidian-live-html #t6-nested-style strong')
    return strong && getComputedStyle(strong).color === 'rgb(12, 96, 32)'
  }, null, { timeout: 4000 })
  await page.evaluate(() => window.setT6Mode('reading'))
  const readingStyledText = page.locator(R('#t6-nested-style strong'))
  assert.equal(await readingStyledText.evaluate(el => getComputedStyle(el).color), 'rgb(12, 96, 32)')
  assert.equal(await page.locator(R('.vsidian-reading-block')).filter({ hasText: 'color: rgb(12, 96, 32)' }).count(), 0)
  await page.setViewportSize(viewport)
  passed++
  console.log('[T06 控件][PASS] P Live 直接编辑嵌套 style，双模式着色、不显示 CSS 源文于阅读态')

  const foldDoc = [
    '前言', '', '<details id="t6-heading-fold"><summary>原生容器</summary>', '',
    '## 容器内第一节', '', '第一节普通段落', '',
    '<section id="t6-native-section">第一节原生裸文本<p id="t6-native-fold">第一节原生段落</p>', '',
    '## 容器内第二节', '', '第二节普通段落', '',
    '<p id="t6-native-keep">第二节原生段落</p></section>', '', '</details>',
    '## 容器外一节', '', '外部正文',
  ].join('\n')
  await page.evaluate(text => window.initT6Doc(text), foldDoc)
  const foldDetailsSummary = page.locator(R('#t6-heading-fold > summary'))
  await foldDetailsSummary.click()
  const nativeFolded = page.locator(R('#t6-native-fold'))
  const nativeKept = page.locator(R('#t6-native-keep'))
  await nativeFolded.waitFor({ state: 'visible', timeout: 4000 })
  const foldHeading = page.locator(R('#t6-heading-fold h2')).filter({ hasText: '容器内第一节' })
  await foldHeading.hover()
  await foldHeading.locator('.vsidian-reading-fold-arrow').click()
  await nativeFolded.waitFor({ state: 'hidden', timeout: 4000 })
  assert.equal(await page.locator(R('#t6-heading-fold[open]')).count(), 1, '折标题不关闭用户打开的原生容器')
  await nativeKept.waitFor({ state: 'visible', timeout: 4000 })
  const section = page.locator(R('#t6-native-section'))
  assert.ok(!(await section.textContent()).includes('第一节原生裸文本'), '跨节外壳保留时也要收起该节裸文本')
  assert.equal(await foldHeading.isVisible(), true)
  assert.equal(await page.locator(R('#t6-heading-fold p')).filter({ hasText: '第一节普通段落' }).count(), 0)
  await foldHeading.locator('.vsidian-reading-fold-ellipsis').click()
  await nativeFolded.waitFor({ state: 'visible', timeout: 4000 })
  assert.ok((await section.textContent()).includes('第一节原生裸文本'), '展开后恢复裸文本')
  await page.screenshot({ path: artifactPath(root, 'html-controls-571/section-expanded.png') })
  passed++
  console.log('[T06 控件][PASS] Q 标题折叠与原生折叠独立，折叠章节同时收起原生和 Markdown 正文')

  // R（vsidianPR730-001）：外壳起点落在被折叠首节内时，保留同一 details 内的下一同级节与 open 状态
  const reverseFoldDoc = [
    '## First section', '',
    '<details open id="t6-shared-shell"><summary>Shared shell</summary>', '',
    'First body', '',
    '## Next section', '',
    'Next body', '',
    '</details>', '',
    'Outside body',
  ].join('\n')
  await page.evaluate(text => window.initT6Doc(text), reverseFoldDoc)
  const sharedDetails = page.locator(R('#t6-shared-shell'))
  const sharedSummary = page.locator(R('#t6-shared-shell > summary'))
  const firstHeading = page.locator(R('h2')).filter({ hasText: 'First section' })
  const firstBody = page.locator(R('#t6-shared-shell p')).filter({ hasText: 'First body' })
  const nextHeading = page.locator(R('#t6-shared-shell h2')).filter({ hasText: 'Next section' })
  const nextBody = page.locator(R('#t6-shared-shell p')).filter({ hasText: 'Next body' })
  const outsideBody = page.locator(R('p')).filter({ hasText: 'Outside body' })
  await nextHeading.waitFor({ state: 'visible', timeout: 4000 })
  await firstBody.waitFor({ state: 'visible', timeout: 4000 })
  await firstHeading.hover()
  await firstHeading.locator('.vsidian-reading-fold-arrow').click()
  await firstBody.waitFor({ state: 'hidden', timeout: 4000 })
  assert.equal(await page.locator(R('#t6-shared-shell[open]')).count(), 1, '外壳起点在首节内时仍保留打开的 details')
  await nextHeading.waitFor({ state: 'visible', timeout: 4000 })
  await nextBody.waitFor({ state: 'visible', timeout: 4000 })
  await outsideBody.waitFor({ state: 'visible', timeout: 4000 })
  assert.equal(await sharedSummary.count(), 0, '首节内 summary 随首节隐藏')
  assert.equal(await firstBody.count(), 0, '首节正文已移除')
  await firstHeading.locator('.vsidian-reading-fold-ellipsis').click()
  await firstBody.waitFor({ state: 'visible', timeout: 4000 })
  await sharedSummary.waitFor({ state: 'visible', timeout: 4000 })
  assert.equal(await sharedDetails.evaluate(el => el.open), true, '展开首节后 details 保持打开')
  passed++
  console.log('[T06 控件][PASS] R 跨节外壳起点在被折叠首节内时保留下一同级节与 open 状态，展开可恢复')

  assert.equal(errors.length, 0, `页面无未捕获异常（实际 ${JSON.stringify(errors)}）`)
  console.log(`[T06 控件] 全部 ${passed} 组断言通过`)
} finally {
  await browser.close()
}
