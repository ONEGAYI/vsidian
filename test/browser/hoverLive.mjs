// P2-06（#283）悬停浮窗根引用内部 Live 的原生浏览器回归：真实布局
// （Chromium）下以生产 hover.test.pointer 钩子注入悬停、真实键盘（键入/
// Ctrl+S/Esc/选区）驱动浮窗根 B 的完整链路——从阅读切换绑定端口、编辑器
// 绘制层可见、真实输入只写 B（A 零写回）、dirty 圆点绘制层在场、dirty
// 移出/失焦保活与保存后恢复常规关闭、干净 Live 普通关闭、Esc 分层（选区
// 收敛 → 空选区显式退出 → Reading 态关浮窗）、手动模式按引用位置跨开合
// 记忆。宿主回包由脚本注入伪造通道（与真实 handleHostMessage 同入口）。
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build, artifactPath, chromium } from './runtime.mjs'
import { buildZhLocaleIsland } from './localeIsland.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const bundle = artifactPath(root, 'hoverLive/hoverLive.js')
await build({ entryPoints: [path.join(root, 'test/browser/hoverLiveFixture.ts')],
  bundle: true, outfile: bundle, format: 'iife',
  loader: { '.woff2': 'file', '.svg': 'file' }, assetNames: 'assets/[name]' })

const PARENT_DOC = [
  '# 父文档',
  '',
  '指向 [[目标笔记]] 的双链，以及第二条 [[目标笔记|同名链接]]。',
  '',
].join('\n')

const OPEN_WAIT = 700 // 开延迟 300ms + 装载/binding 余量
const CLOSE_WAIT = 800 // 关延迟 350ms + 余量

const { islandHtml } = await buildZhLocaleIsland(root)

const browser = await chromium.launch({ headless: true,
  channel: process.env.VSIDIAN_TEST_BROWSER_CHANNEL || undefined })
let passed = 0
try {
  const page = await browser.newPage({ viewport: { width: 900, height: 640 } })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.setContent(`<html lang="zh-CN"><body>${islandHtml}<div id="app"></div></body></html>`)
  await page.addStyleTag({ content: 'html, body { margin: 0; height: 100%; color: #ddd; --vscode-foreground: #ddd; --vscode-editor-foreground: #ddd; }' })
  await page.addStyleTag({ path: bundle.replace(/\.js$/, '.css') })
  await page.addScriptTag({ path: bundle })
  await page.evaluate((text) => window.initHoverLiveDoc(text, 'live'), PARENT_DOC)
  await page.evaluate(() => window.applyHoverLiveSettings({ 'hover.liveDirect': true }))
  await page.locator('.cm-content .vsidian-wikilink').first().waitFor()

  const sent = () => page.evaluate(() => window.hoverLiveSent())
  const probe = () => page.evaluate(() => window.hoverLiveProbe())
  const popupDom = () => page.evaluate(() => window.readHoverLivePopup())
  const bModel = () => page.evaluate(() => window.hoverLiveBModel())
  const editorText = () => page.evaluate(() => window.hoverEditorText())
  const hoverPtr = (link, action, index = 0) =>
    page.evaluate(({ link, action, index }) => window.hoverPtr(link, action, index), { link, action, index })
  /** 模拟指针离开联合域：先真实移出（Chromium 在指针下 DOM 变更后会
   *  重发边界事件——布局翻转（Live↔Reading 显隐）期间真实指针滞留浮层
   *  内会再触发 mouseenter 抵消离场），再显式派发 mouseleave（与生产
   *  监听同一链路） */
  const mouseLeavePopup = async () => {
    await page.mouse.move(8, 630)
    return page.evaluate(() => {
      const el = document.querySelector('.vsidian-hover-popup')
      if (el) {
        el.dispatchEvent(new MouseEvent('mouseleave', { bubbles: false }))
      }
      return el !== null
    })
  }
  const waitFor = async (desc, fn, check, timeout = 4000) => {
    const start = Date.now()
    for (;;) {
      const v = await fn()
      if (check(v)) {
        return v
      }
      if (Date.now() - start > timeout) {
        throw new Error(`等待超时：${desc}（实际 ${JSON.stringify(v)}）`)
      }
      await page.waitForTimeout(60)
    }
  }

  const toggle = () => page.click('.vsidian-hover-popup-mode')
  const title = () => page.click('.vsidian-hover-popup-title')
  // ---- L1 默认阅读，按钮切换才绑定端口，点顶栏不退出 ----
  await hoverPtr('live-wikilink', 'enter', 0)
  const initial = await waitFor('默认阅读浮窗', probe, v => v.open && v.state === 'content')
  assert.equal(initial.internalMode, 'reading')
  assert.equal(initial.liveBound, false)
  await toggle()
  const bound = await waitFor('浮窗根装载并绑定 Live 端口', probe,
    (v) => v.open === true && v.liveBound === true && v.state === 'content')
  assert.equal(bound.internalMode, 'live')
  await title()
  const dom1 = await waitFor('编辑器挂载并进入绘制', popupDom,
    (v) => v.editorPresent === true && v.editorVisible === true)
  assert.notEqual(dom1.liveDisplay, 'none', 'live 容器在场显示')
  assert.equal(dom1.contentDisplay, 'none', 'Reading 容器随内部 Live 隐藏')
  assert.equal(dom1.modeBtnVisible, true, '模式切换入口可见')
  assert.equal(dom1.saveBtnVisible, false, '干净目标保存入口不在场')
  assert.equal(dom1.closeBtnVisible, true, '端口在场时关闭入口可见')
  const editorBody = await editorText()
  assert.ok(editorBody.includes('目标笔记第 8 段正文。'), '编辑器装载目标全文')
  // bind occurrence = 引用位置语义键（跨开合记忆与来源固定身份）
  const bindMsg = (await sent()).filter((m) => m.kind === 'refEdit.bind').at(-1)
  assert.match(bindMsg.occurrence, /^hover@\d+::目标笔记$/,
    `bind occurrence 应为引用位置语义键（实际 ${bindMsg.occurrence}）`)
  // 浮窗根不进嵌入探针（有自己的 hoverPreview 探针）
  const embeds = await page.evaluate(() => window.hoverLiveEmbeds())
  assert.equal(embeds.length, 0, '浮窗根不污染嵌入卡片探针')
  // 浮窗高度随内部 Live 编辑器内容自适应（视觉验收回归：切 Live 后浮窗
  // 不得停留在 Reading 期测量高度把编辑器裁掉一截——编辑器高度也不得
  // 溢出 live 容器〔max-height:100% 对 auto 父无效的坑，inherit 承接〕）
  const liveGeom = () => page.evaluate(() => {
    const popup = document.querySelector('.vsidian-hover-popup')
    const liveEl = popup ? popup.querySelector('.vsidian-hover-popup-live') : null
    const ed = liveEl ? liveEl.querySelector('.cm-editor') : null
    if (!popup || !liveEl || !ed) return null
    const h = (el) => Math.round(el.getBoundingClientRect().height)
    return { popupH: h(popup), liveH: h(liveEl), edH: h(ed) }
  })
  let geom = null
  {
    const start = Date.now()
    for (;;) {
      geom = await liveGeom()
      if (geom && geom.edH > 0 && geom.edH <= geom.liveH + 2) break
      if (Date.now() - start > 4000) break
      await page.waitForTimeout(60)
    }
  }
  assert.ok(geom, '浮窗 Live 几何可测')
  assert.ok(geom.edH <= geom.liveH + 2,
    `Live 编辑器不得溢出 live 容器被裁（ed ${geom ? geom.edH : '?'} vs live ${geom ? geom.liveH : '?'}）`)
  assert.ok(geom.popupH >= 240 && geom.popupH <= 400,
    `浮窗高度应随 Live 内容自适应（实测 ${geom ? geom.popupH : '?'}，冻结在 Reading 期约 181 即缺陷）`)
  passed++
  console.log('[L1] 浮窗高度随内部 Live 自适应（无裁切、不冻结）通过')

  // ---- L2 真实键盘输入只写 B；dirty 圆点绘制层在场 ----
  await page.click('.vsidian-hover-popup-live .cm-content')
  await page.keyboard.press('End')
  await page.keyboard.type('【浮窗编辑】')
  await waitFor('dirty 推送到达', probe, (v) => v.liveDirty === true)
  const bAfter = await bModel()
  assert.ok(bAfter.content.includes('【浮窗编辑】'), '输入落入 B 权威文本')
  assert.ok(bAfter.dirty, 'B dirty')
  const dom2 = await popupDom()
  assert.equal(dom2.dotPresent, true, '未保存圆点在场')
  assert.equal(dom2.dotText, '·', '圆点为精确字符 ·')
  assert.equal(dom2.dotVisible, true, '圆点绘制层可见（非零盒）')
  assert.ok(typeof dom2.dotColor === 'string' && dom2.dotColor !== '',
    '圆点有计算色（警示色随主题变量）')
  assert.equal(dom2.saveBtnVisible, true, 'dirty 时保存入口在场')
  passed++
  console.log('[L2] 真实输入只写 B + 圆点绘制层通过')

  // 浮窗根的内部 Live 也必须走自己的会话。首个 Esc 不得进入引用关闭链。
  await page.keyboard.type('[[z')
  const popup = page.locator('.vsidian-wikilink-suggest')
  await popup.waitFor()
  const queries = (await sent()).filter(m => m.kind === 'refEdit.message' && m.message.kind === 'wikilink.query')
  assert.deepEqual(queries.map(q => q.message.query), ['', 'z'])
  const lastQuery = queries.at(-1)
  assert.equal(lastQuery.message.sessionId, lastQuery.portId)
  assert.match(decodeURIComponent(lastQuery.message.docUri), /目标笔记\.md$/)
  await page.keyboard.press('Escape')
  assert.equal(await popup.count(), 0)
  assert.equal((await popupDom()).focusInEditor, true)
  assert.equal((await probe()).liveBound, true)

  // ---- L3 dirty 保活：移出/失焦不销毁；保存后再离开正确重算关闭 ----
  await mouseLeavePopup()
  await page.waitForTimeout(CLOSE_WAIT)
  assert.equal((await probe()).open, true, 'dirty Live 移出后保活（Q18）')
  await page.evaluate(() => window.dispatchEvent(new Event('blur')))
  await page.waitForTimeout(120)
  assert.equal((await probe()).open, true, 'dirty Live 失焦后保活（切应用仍在）')
  // 保存（头部入口真实点击；与 Ctrl+S 焦点路由同一出站）
  await page.click('.vsidian-hover-popup .vsidian-hover-popup-save')
  await waitFor('保存落定 dirty 清零', probe, (v) => v.liveDirty !== true)
  const bSaved = await bModel()
  assert.ok(bSaved.savedCount >= 1, '保存出站到达宿主')
  assert.ok(bSaved.content.includes('【浮窗编辑】'), '保存保留编辑内容')
  const dom3 = await popupDom()
  assert.equal(dom3.dotPresent, false, '圆点随 dirty 清零消失')
  // 先输入后保存再离开：干净态恢复常规关闭（P2-A08 重算）
  await mouseLeavePopup()
  await waitFor('保存并离开后浮窗按常规关闭', probe, (v) => v.open !== true, CLOSE_WAIT + 600)
  passed++
  console.log('[L3] dirty 移出/失焦保活 + 保存后恢复常规关闭通过')

  // ---- L4 干净 Live：移出延迟关闭（与 Reading 同规）----
  await hoverPtr('live-wikilink', 'enter', 0)
  await waitFor('干净 Live 重开并绑定', probe, (v) => v.open === true && v.liveBound === true)
  await mouseLeavePopup()
  await page.waitForTimeout(CLOSE_WAIT)
  assert.equal((await probe()).open, false, '干净 Live 移出后按常规关闭（P2-U18）')
  passed++
  console.log('[L4] 干净 Live 普通关闭通过')

  // ---- L5 手动模式切换按引用位置跨开合记忆（第二条链接独立）----
  await hoverPtr('live-wikilink', 'enter', 1)
  await waitFor('第二条链接浮窗打开', probe,
    (v) => v.open === true && v.state === 'content')
  await toggle()
  await waitFor('第二条链接独立进入 Live', probe, v => v.liveBound)
  // 切回 Reading（手动覆盖）：浮窗回内容视图、端口销毁
  await page.click('.vsidian-hover-popup .vsidian-hover-popup-mode')
  await waitFor('手动切回 Reading', probe, (v) => v.internalMode === 'reading' && v.liveBound !== true)
  const domR = await popupDom()
  assert.equal(domR.editorPresent, false, 'Reading 态无编辑器')
  assert.notEqual(domR.contentDisplay, 'none', 'Reading 容器显示')
  await mouseLeavePopup()
  await page.waitForTimeout(CLOSE_WAIT)
  assert.equal((await probe()).open, false, 'Reading 态按常规关闭')
  // 重开同链接：覆盖记忆生效（父 Live 但该位置手动 Reading）
  await hoverPtr('live-wikilink', 'enter', 1)
  const reopened = await waitFor('重开恢复手动 Reading', probe,
    (v) => v.open === true && v.state === 'content')
  assert.equal(reopened.internalMode, 'reading', '手动覆盖跨开合记忆（不随父级联回）')
  passed++
  console.log('[L5] 手动模式按引用位置跨开合记忆通过')

  // ---- L6 Esc 分层：选区收敛 → 空选区显式退出（干净）→ Reading 态关闭 ----
  // 第一条链接记住 L1 的按钮选择
  await hoverPtr('live-wikilink', 'enter', 0)
  await waitFor('第一条链接 Live 绑定', probe, (v) => v.liveBound === true)
  await page.click('.vsidian-hover-popup-live .cm-content')
  await page.keyboard.press('End')
  await page.keyboard.down('Shift')
  await page.keyboard.press('Home')
  await page.keyboard.up('Shift')
  await page.keyboard.press('Escape') // 非空选区：先收敛
  await page.waitForTimeout(150)
  assert.equal((await probe()).open, true, '收选区 Esc 不关浮窗')
  assert.equal((await popupDom()).editorPresent, true, '收选区 Esc 不退出编辑')
  await page.keyboard.press('Escape') // 空选区：显式退出（干净 → 直接完成）
  await waitFor('干净显式退出完成', popupDom, (v) => v.editorPresent === false)
  assert.equal((await probe()).open, true, 'keymap 径退出编辑后浮窗保留（回 Reading）')
  const domAfterEsc = await popupDom()
  assert.notEqual(domAfterEsc.contentDisplay, 'none', '退出编辑后 Reading 内容显示')
  await page.keyboard.press('Escape') // Reading 态：常规关闭浮窗
  await waitFor('Reading 态 Esc 关闭浮窗', probe, (v) => v.open !== true, 1500)
  passed++
  console.log('[L6] Esc 分层（选区收敛/空选区退出/Reading 关闭）通过')

  // ---- L7 焦点现场保活：编辑器聚焦 + 鼠标移出不销毁（IME 打字现场）----
  // 鼠标打开的浮窗（非键盘模态）下，用户点击编辑器开始输入（键盘/IME），
  // 鼠标离开（去够输入法候选窗等）不关闭——规格「焦点在浮层内部时不能仅
  // 因鼠标离开而销毁」的打字现场口径；按钮副作用焦点不算键盘现场（L3
  // 保存后移出仍关闭），外点/失焦语义不受本保活豁免
  await hoverPtr('live-wikilink', 'enter', 0)
  await waitFor('浮窗重开', probe, (v) => v.open === true && v.state === 'content')
  // L6 的 Esc 退出编辑把该位置会话记忆为 Reading——手动切回 Live
  await page.click('.vsidian-hover-popup .vsidian-hover-popup-mode')
  await waitFor('Live 端口绑定', probe, (v) => v.liveBound === true)
  // 程序性聚焦编辑器（不触发 mouseenter——指针保持「已移出」语义）
  await page.evaluate(() => { window.hoverEditorView()?.focus() })
  assert.equal((await popupDom()).focusInEditor, true, '编辑器持有焦点')
  await mouseLeavePopup()
  await page.waitForTimeout(CLOSE_WAIT)
  assert.equal((await probe()).open, true, '编辑器聚焦时鼠标离开不销毁打字现场')
  // 外点 = 明确上下文切换：打字现场不豁免外点关闭
  await page.evaluate(() => document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })))
  await waitFor('外点立即关闭', probe, (v) => v.open !== true, 1500)
  passed++
  console.log('[L7] 编辑器焦点现场移出保活 + 外点关闭通过')

  // ---- L8 关延迟排程后开始输入：到点复查现场，不销毁输入中浮窗 ----
  // 干净浮窗 + 焦点不在编辑器时移出（排 350ms 关延迟），延迟到点前用户
  // 点击编辑器开始输入（组合开始）：已排定的关闭到点时复查保活态——
  // 输入现场（组合/在途/dirty/编辑器焦点）在场则放弃本次关闭
  await hoverPtr('live-wikilink', 'enter', 0)
  await waitFor('浮窗重开', probe, (v) => v.open === true && v.state === 'content')
  if ((await probe()).internalMode !== 'live') {
    await page.click('.vsidian-hover-popup .vsidian-hover-popup-mode')
  }
  await waitFor('Live 端口绑定', probe, (v) => v.liveBound === true)
  await mouseLeavePopup() // 干净 + 无焦点现场：关延迟开始排程
  await page.waitForTimeout(200) // 延迟已排未到点
  await page.evaluate(() => {
    window.hoverEditorView()?.focus()
    document.querySelector('.vsidian-hover-popup-live .cm-content')
      ?.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
  })
  await page.waitForTimeout(CLOSE_WAIT) // 关延迟到点
  assert.equal((await probe()).open, true, '排定的关延迟到点时输入现场在场不关闭')
  // 收尾：结束组合（无文本无 dirty）后外点关闭，恢复常规语义
  await page.evaluate(() => {
    document.querySelector('.vsidian-hover-popup-live .cm-content')
      ?.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '' }))
  })
  await page.waitForTimeout(150)
  await page.evaluate(() => document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })))
  await waitFor('组合结束后外点关闭', probe, (v) => v.open !== true, 1500)
  passed++
  console.log('[L8] 关延迟排程后输入开始不销毁现场通过')

  // ---- L9 同一引用首开、关闭、重开：目标标题须在浮窗内可见 ----
  // 使用此前未打开的引用位置，保证首开确实没有会话选区记忆。
  const anchorAt = await page.evaluate(() => window.setHoverAnchorTarget())
  await page.evaluate(() => window.initHoverLiveDoc('# 锚点回归\n\n[[目标笔记|锚点定位]]\n', 'live'))
  await page.locator('.cm-content .vsidian-wikilink').first().waitFor()
  await hoverPtr('live-wikilink', 'enter', 0)
  await waitFor('阅读定位到章节', () => page.locator('.vsidian-hover-popup-scroll').evaluate(el => el.scrollTop), top => top > 0)
  await toggle()
  await waitFor('长文浮窗装载并绑定', probe, (v) => v.open === true && v.liveBound === true)
  const firstOpen = await waitFor('首开滚动到锚点', () => page.evaluate(() => window.hoverLiveScroll()),
    (v) => v.headingVisible === true && v.scrollTop > 0, 4000)
  await page.locator('.vsidian-hover-popup').screenshot({ path: artifactPath(root, 'hoverLive/anchor-first-open.png') })
  // 光标同步落在锚点（继续输入从引用处接着写）
  const cursorAt = await page.evaluate(() => {
    const view = window.hoverEditorView()
    return view ? view.state.selection.main.head : -1
  })
  assert.equal(cursorAt, anchorAt, `首开光标应落在锚点区间起点（实际 ${cursorAt}，期望 ${anchorAt}）`)
  passed++
  console.log(`[L9] 首开目标标题可见 ${JSON.stringify(firstOpen)}`)

  // 重开（会话选区记忆已在 Editing 期间建立）：仍须定位锚点，不回到首行
  await page.click('.vsidian-hover-popup-live .cm-content')
  await page.evaluate(() => window.hoverEditorView().dispatch({ selection: { anchor: 0 } }))
  await page.evaluate(() => document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })))
  await waitFor('外点关闭浮窗', probe, (v) => v.open !== true, 1500)
  await hoverPtr('live-wikilink', 'enter', 0)
  await waitFor('重开浮窗装载并绑定', probe, (v) => v.open === true && v.liveBound === true)
  const reopenedScroll = await waitFor('重开滚动到锚点', () => page.evaluate(() => window.hoverLiveScroll()),
    (v) => v.headingVisible === true && v.scrollTop > 0, 4000)
  await page.locator('.vsidian-hover-popup').screenshot({ path: artifactPath(root, 'hoverLive/anchor-reopened.png') })
  passed++
  console.log(`[L9] 重开带选区记忆仍定位锚点 ${JSON.stringify(reopenedScroll)}`)

  // L10 不移动光标，滚到另一段。阅读和编辑视图高度不同，但应保留视口中的正文。
  const marker = '后置第 15 段'
  const offset = await page.evaluate(marker => {
    const view = window.hoverEditorView()
    const pos = view.state.doc.toString().indexOf(marker)
    view.scrollDOM.scrollTop = view.lineBlockAt(pos).top - view.scrollDOM.clientHeight / 2
    return pos + marker.length + '**重复'.length
  }, marker)
  const liveLine = page.locator('.vsidian-hover-popup-live .cm-line').filter({ hasText: marker })
  const readingWord = page.locator('.vsidian-hover-popup-scroll .vsidian-reading-block')
    .filter({ hasText: marker }).locator('strong').nth(14)
  const visible = loc => loc.evaluateAll(([el]) => {
    if (!el) return false
    const rect = el.getBoundingClientRect()
    return el.contains(document.elementFromPoint(rect.left + 5, (rect.top + rect.bottom) / 2))
  })
  await waitFor('Live 中间段可见', () => visible(liveLine), Boolean)
  const relativeTop = loc => loc.evaluate(async el => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)))
    const box = el.closest('.cm-scroller, .vsidian-hover-popup-scroll').getBoundingClientRect()
    return el.getBoundingClientRect().top - box.top
  })
  const stable = (label, values) => assert.ok(Math.max(...values) - Math.min(...values) <= 1,
    `${label} 段落相对视口上沿漂移（px）：${values}`)
  const liveTops = [await relativeTop(liveLine)], readingTops = []
  for (let round = 0; round < 6; round++) {
    await toggle()
    await waitFor('切回阅读保留中间段', () => visible(readingWord), Boolean)
    readingTops.push(await relativeTop(readingWord))
    await toggle()
    await waitFor('再切 Live 不跳回章节', async () => ({
      painted: await visible(liveLine), scroll: await page.evaluate(() => window.hoverLiveScroll()), round,
    }), s => s.painted)
    liveTops.push(await relativeTop(liveLine))
  }
  console.log('[L10] 交替切换相对位置 px', { liveTops, readingTops })
  stable('Live', liveTops)
  stable('阅读', readingTops)
  await toggle()
  await waitFor('再次阅读仍可见', () => visible(readingWord), Boolean)
  passed++
  console.log('[L10] 离开引用锚点后的双向滚动进度保持通过')

  // L11 真实指针点击重复加粗文字中间，验证源码落点而非渲染文本偏移。
  const pointInWord = word => word.evaluate(el => {
    const range = document.createRange()
    range.setStart(el.firstChild, 2)
    range.collapse(true)
    const rect = range.getBoundingClientRect()
    return { x: rect.left, y: rect.top + rect.height / 2 }
  })
  const point = await pointInWord(readingWord)
  await page.mouse.move(point.x - 10, point.y)
  await page.mouse.down()
  await page.mouse.move(point.x + 10, point.y, { steps: 4 })
  await page.mouse.up()
  assert.equal((await probe()).internalMode, 'reading', '拖选不进入编辑')
  assert.ok(await page.evaluate(() => window.getSelection().toString().length > 0))
  await page.mouse.click(point.x, point.y)
  await waitFor('临时 Live 取得焦点', popupDom, v => v.focusInEditor)
  assert.equal(await page.evaluate(() => window.hoverEditorView().state.selection.main.head), offset)
  assert.equal(await visible(liveLine), true)
  await page.keyboard.type('T')
  await waitFor('键入落在重复文字的正确位置', bModel, v => v.content[offset] === 'T')
  await liveLine.click()
  assert.equal((await probe()).internalMode, 'live', '编辑器内改落点不退出')
  await title()
  await waitFor('点顶栏回到阅读', probe, v => v.internalMode === 'reading' && !v.liveBound)
  await waitFor('阅读视图显示新内容并保持可见', () => visible(readingWord.filter({ hasText: '重复T正文' })), Boolean)
  assert.equal((await popupDom()).closeBtnVisible, false)
  await page.locator('.vsidian-hover-popup').screenshot({ path: artifactPath(root, 'hoverLive/reading-return.jpg') })
  await page.evaluate(() => document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })))
  await waitFor('复位关闭', probe, (v) => v.open !== true, 1500)
  passed++
  console.log('[L11] 单击加粗正文落光标、点顶栏退出通过')

  // L12 两侧都只挂载部分正文；从阅读区滚动，定位不能依赖目标行已经在 DOM。
  await page.evaluate(() => window.setHoverVirtualTarget())
  await hoverPtr('live-wikilink', 'enter', 0)
  await waitFor('重开仍是阅读', probe, v => v.state === 'content' && v.internalMode === 'reading')
  const reader = page.locator('.vsidian-hover-popup-scroll')
  await reader.hover()
  await page.mouse.wheel(0, await reader.evaluate(el => el.scrollHeight / 2 - el.scrollTop))
  const sample = await waitFor('虚拟阅读窗口到达中段', () => reader.evaluate(el => {
    const rect = el.getBoundingClientRect()
    const block = [...el.querySelectorAll('.vsidian-reading-block')].find(block => {
      const top = block.getBoundingClientRect().top - rect.top
      return top >= 80 && top < 160
    })
    return { text: block?.textContent.trim(), top: el.scrollTop, height: el.scrollHeight }
  }), v => /虚拟段落 [4-6]\d\d。/.test(v.text))
  const middle = sample.text
  const midLine = page.locator('.vsidian-hover-popup-live .cm-line').filter({ hasText: middle })
  const midBlock = reader.locator('.vsidian-reading-block').filter({ hasText: middle })
  const positions = [await relativeTop(midBlock)]
  const virtualLiveTops = []
  for (let round = 0; round < 5; round++) {
    await toggle()
    await waitFor('Live 显示阅读区的中段', () => visible(midLine), Boolean)
    virtualLiveTops.push(await relativeTop(midLine))
    await toggle()
    await waitFor('切回阅读仍在中段', () => visible(midBlock), Boolean)
    positions.push(await relativeTop(midBlock))
  }
  stable('虚拟阅读', positions)
  stable('虚拟 Live', virtualLiveTops)
  console.log('[L12] 虚拟长文相对位置 px', { positions, virtualLiveTops })
  // 配对位置不能盖过用户的新滚动：先在阅读模式滚回开头，再在 Live 滚到文末。
  await reader.evaluate(el => { el.scrollTop = 0 })
  await waitFor('阅读首段可见', () => visible(reader.getByText('虚拟段落 1。', { exact: true })), Boolean)
  await toggle()
  const liveLines = page.locator('.vsidian-hover-popup-live .cm-line')
  await waitFor('按新位置回到 Live 开头', () => visible(liveLines.filter({ hasText: '虚拟段落 1。' })), Boolean)
  await page.evaluate(() => {
    const el = window.hoverEditorView().scrollDOM
    el.scrollTop = el.scrollHeight
  })
  await waitFor('Live 末段可见', () => visible(liveLines.filter({ hasText: '虚拟段落 1000。' })), Boolean)
  await toggle()
  await waitFor('按新位置回到阅读文末', () => visible(reader.getByText('虚拟段落 1000。', { exact: true })), Boolean)
  await page.evaluate(() => document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })))
  await waitFor('关闭长文浮窗', probe, v => !v.open)
  passed++
  console.log(`[L12] 千段虚拟长文双向切换：${middle}`)

  // L13 绑定往返期间另一窗口修改目标；不能在旧偏移上取得输入焦点。
  await page.evaluate(() => window.setHoverVirtualTarget('原来的文字'))
  await hoverPtr('live-wikilink', 'enter', 0)
  await waitFor('阅读原文', probe, v => v.state === 'content')
  await page.evaluate(() => window.prependOnNextBind('新增的段落\n\n'))
  await reader.getByText('原来的文字', { exact: true }).click({ position: { x: 13, y: 10 } })
  await waitFor('绑定后按新文本刷新阅读', () => visible(reader.locator('.vsidian-reading-block').filter({ hasText: '新增的段落' })), Boolean)
  assert.equal((await probe()).liveBound, false)
  await page.evaluate(() => document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })))
  await waitFor('关闭新文本浮窗', probe, v => !v.open)
  passed++

  // L14 同一列表块中，一条很长的隐藏 URL 不应把后面项目的定位拉向开头。
  await page.evaluate(() => window.setHoverVirtualTarget(Array.from({ length: 100 }, (_, i) =>
    i === 1 ? '- [短标签](https://example.com/' + 'a'.repeat(4000) + ')' : `- 列表项 ${i + 1}。`).join('\n')))
  await hoverPtr('live-wikilink', 'enter', 0)
  const item = n => reader.locator('li').filter({ hasText: `列表项 ${n}。` })
  await item(50).evaluate(el => el.scrollIntoView({ block: 'center' }))
  assert.ok(await visible(item(50)))
  await toggle()
  await waitFor('列表切 Live 仍在第 50 项', () => visible(liveLines.filter({ hasText: '列表项 50。' })), Boolean)
  await page.evaluate(() => {
    const view = window.hoverEditorView()
    const pos = view.state.doc.toString().indexOf('列表项 75。')
    view.scrollDOM.scrollTop = view.lineBlockAt(pos).top - 100
  })
  await waitFor('Live 滚至第 75 项', () => visible(liveLines.filter({ hasText: '列表项 75。' })), Boolean)
  await toggle()
  await waitFor('切回阅读保留第 75 项', () => visible(item(75)), Boolean)
  await page.evaluate(() => document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })))
  await waitFor('关闭列表浮窗', probe, v => !v.open)
  passed++

  // L15 自动标题没有源码字符；显式标题、正文同名时都应写到实际命中的文字。
  const repeated = '**Note** **Note** **Note**'
  for (const [label, text, selector, expected] of [
    ['自动标题后的正文', '> [!note]\n> ' + repeated, '.callout-content strong', 16],
    ['显式标题后的正文', '> [!note] Note\n> ' + repeated, '.callout-content strong', 21],
    ['显式标题本身', '> [!note] note\n> ' + repeated, '.callout-title-inner', 12],
    ['普通重复文字', repeated, 'strong', 4],
  ]) {
    await page.evaluate(value => window.setHoverVirtualTarget(value), text)
    await hoverPtr('live-wikilink', 'enter', 0)
    await waitFor('阅读重复文字', probe, v => v.state === 'content')
    if (label === '自动标题后的正文') {
      const heading = await pointInWord(reader.locator('.callout-title-inner'))
      await page.mouse.click(heading.x, heading.y)
      assert.equal((await probe()).internalMode, 'reading', '派生标题不可落光标')
    }
    const hit = await pointInWord(reader.locator(selector).first())
    await page.mouse.click(hit.x, hit.y)
    await waitFor('临时编辑落点', popupDom, v => v.focusInEditor)
    const head = await page.evaluate(() => window.hoverEditorView().state.selection.main.head)
    await page.keyboard.type('T')
    const edited = await waitFor('目标文档接收输入', bModel, v => v.content !== text)
    assert.deepEqual({ head, text: edited.content }, {
      head: expected, text: text.slice(0, expected) + 'T' + text.slice(expected),
    }, label)
    await title()
    await waitFor('退出临时编辑', probe, v => !v.liveBound)
    await page.evaluate(() => document.body.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })))
    await waitFor('关闭重复文字浮窗', probe, v => !v.open)
  }
  passed++

  // ---- 收尾断言：无页面错误、无编辑器泄漏 ----
  assert.deepEqual(errors, [], '页面无未捕获错误')
  const editorCount = await page.evaluate(() => window.hoverLiveEditorCount())
  assert.equal(editorCount, 1, `浮窗关闭后仅剩主编辑器（实际 ${editorCount}）`)
  console.log(`hoverLive 全部通过（${passed} 组）`)
} finally {
  await browser.close()
}
