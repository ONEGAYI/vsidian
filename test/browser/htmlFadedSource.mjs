// #743 源码淡显的原生浏览器回归（真实 Chromium + 生产控制器）：设置
// editor.htmlFadedSource 开启后，渲染后没有任何可见输出的 HTML 片段（隐身
// 片段——块级空元素、行内空锚点、缩进多行、长行）在原位显示淡色只读源码副本；
// 断言落在绘制层（计算透明度 0.55、编辑器字体、white-space pre-wrap、缩进行
// 起点、随可读行宽折行、命中绘制），不是 DOM 存在性。另验：开关关时零副本、
// 有可见输出的片段不淡显、点击副本与编辑按钮同源、键盘移入显形、设置热切换、
// 阅读模式无副本、嵌入卡片内部 Live 与主正文一致生效且开关切换零写回。
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build, artifactPath, chromium } from './runtime.mjs'
import { buildZhLocaleIsland } from './localeIsland.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const bundle = artifactPath(root, 'htmlFadedSource/htmlFadedSource.js')
await build({ entryPoints: [path.join(root, 'test/browser/htmlFadedSourceFixture.ts')],
  bundle: true, outfile: bundle, format: 'iife',
  loader: { '.woff2': 'file', '.svg': 'file' }, assetNames: 'assets/[name]' })

const { islandHtml } = await buildZhLocaleIsland(root)

/** 1x1 PNG（有自带形状的对照块） */
const TINY_PNG =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='
const INLINE_ANCHOR = '<a id="x"></a>'
const BLOCK_EMPTY = '<div id="b"></div>'
const INDENTED = ['<div>', '  <a id="y"></a>', '</div>'].join('\n')
const LONG_ID = 'a'.repeat(90)
const LONG_ANCHOR = `<a id="${LONG_ID}"></a>`
const PAIRED = ['<details>', '<summary>标题</summary>', '', '- 列表项', '', '</details>'].join('\n')
/** 嵌入场景：主文档嵌入笔记 B，两侧各有一个行内空锚点 */
const EMBED_B = ['目标B 开头', '', '<a id="b-anchor"></a>', '', '目标B 结尾'].join('\n')
const EMBED_DOC = ['主文档开篇', '', '![[目标B]]', '', '<a id="main-anchor"></a>', '', '主文档结尾'].join('\n')
const DOC = [
  '开篇段落。',
  '',
  `锚点行 ${INLINE_ANCHOR} 收尾。`,
  '',
  BLOCK_EMPTY,
  '',
  INDENTED,
  '',
  '<span>可见文字</span>',
  '',
  `<img src="${TINY_PNG}">`,
  '',
  PAIRED,
  '',
  `长锚点 ${LONG_ANCHOR}`,
  '',
  '尾段正文。',
].join('\n')

const at = (source) => {
  const from = DOC.indexOf(source)
  return [from, from + source.length]
}
const [INLINE_FROM, INLINE_TO] = at(INLINE_ANCHOR)
const [BLOCK_FROM, BLOCK_TO] = at(BLOCK_EMPTY)
const [INDENTED_FROM, INDENTED_TO] = at(INDENTED)
const [LONG_FROM, LONG_TO] = at(LONG_ANCHOR)
/** 期望淡显的四段：行内锚点、块级空元素、缩进多行、长锚点 */
const EXPECTED_COPIES = 4

const browser = await chromium.launch({ headless: true,
  channel: process.env.VSIDIAN_TEST_BROWSER_CHANNEL || undefined })
let passed = 0
try {
  const page = await browser.newPage({ viewport: { width: 900, height: 800 } })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.setContent(`<html lang="zh-CN"><body>${islandHtml}<div id="app"></div></body></html>`)
  await page.addStyleTag({ content: 'html, body { margin: 0; height: 100%; } #app { height: 100vh; }' })
  await page.addStyleTag({ path: bundle.replace(/\.js$/, '.css') })
  await page.addScriptTag({ path: bundle })
  await page.bringToFront()

  const settle = (ms = 300) => page.waitForTimeout(ms)
  const settings = (values) => page.evaluate((v) => window.applyFadedSettings(v), values)
  const sel = () => page.evaluate(() => window.readFadedSel())
  const rangeOf = (s) => [Math.min(s.from, s.to), Math.max(s.from, s.to)]
  /** 副本绘制观测：计算呈现 + 命中 + 文本行几何（非 DOM 存在性） */
  const copies = () => page.evaluate(() => {
    const editorFont = getComputedStyle(document.querySelector('.cm-content')).fontFamily
    return Array.from(document.querySelectorAll('.vsidian-html-faded-source')).map((el) => {
      const style = getComputedStyle(el)
      const rect = el.getBoundingClientRect()
      // 折行的行内副本有多个绘制片段；整体边界盒的采样点可能落到空白处。
      const painted = [...el.getClientRects()].some((part) => {
        if (part.width <= 0 || part.height <= 0) return false
        const hit = document.elementFromPoint(part.left + Math.min(6, part.width / 2), part.top + part.height / 2)
        return hit === el || el.contains(hit)
      })
      // 逐字符位置的插入符几何（单文本节点）：按 top 去重 = 可视行数；行首与首个
      // 非空白字符的 left 之差 = 保留的缩进宽度
      const node = el.firstChild
      const text = el.textContent ?? ''
      const caret = (offset) => {
        const range = document.createRange()
        range.setStart(node, Math.max(0, Math.min(offset, text.length)))
        range.collapse(true)
        const rects = range.getClientRects()
        return rects.length > 0 ? { left: rects[0].left, top: rects[0].top } : null
      }
      const tops = []
      for (let offset = 0; offset <= text.length; offset += 1) {
        const at = caret(offset)
        if (at && !tops.some((top) => Math.abs(top - at.top) < 2)) tops.push(at.top)
      }
      const lineStarts = [0, ...Array.from(text.matchAll(/\n/g)).map((m) => m.index + 1)]
      const secondLine = lineStarts[1]
      const indentMatch = secondLine === undefined ? null : /^[ \t]+/.exec(text.slice(secondLine))
      const lineStartTops = lineStarts.map((offset) => caret(offset)?.top ?? null)
      const indentPx = indentMatch
        ? Math.round(((caret(secondLine + indentMatch[0].length)?.left ?? 0) - (caret(secondLine)?.left ?? 0)) * 10) / 10
        : null
      return {
        text,
        inBlock: el.closest('.vsidian-live-html') !== null,
        inInline: el.closest('.vsidian-live-inline-html') !== null,
        opacity: style.opacity,
        fontFamily: style.fontFamily,
        whiteSpace: style.whiteSpace,
        display: style.display,
        editorFont,
        painted,
        width: rect.width,
        visualLines: tops.length,
        lineStartTops,
        indentPx,
      }
    })
  })
  const initDoc = async () => {
    await page.evaluate((text) => window.initFadedDoc(text), DOC)
    await page.evaluate(() => window.setFadedCursor(0))
    await settle(500)
  }

  // ---- A：开关关（默认）——隐身片段整行不可见，零副本 ----
  await initDoc()
  assert.equal((await copies()).length, 0, '默认关闭：没有任何淡显副本')
  assert.ok(await page.locator('.vsidian-live-inline-html #x').count() === 1, '空锚点的渲染结果照旧在')
  passed++
  console.log('[源码淡显][PASS] A 默认关闭：零副本，与此前一致')

  // ---- B：开关开——四段隐身片段有副本，绘制层属性 ----
  await settings({ 'editor.htmlFadedSource': true })
  await settle(400)
  let list = await copies()
  assert.equal(list.length, EXPECTED_COPIES, `恰四段隐身片段淡显（实际 ${list.length}：${JSON.stringify(list.map((c) => c.text.slice(0, 24)))}）`)
  assert.deepEqual(list.map((c) => c.text), [INLINE_ANCHOR, BLOCK_EMPTY, INDENTED, LONG_ANCHOR], '副本文本 = 片段源码原文（顺序即文档序）')
  for (const copy of list) {
    assert.equal(copy.opacity, '0.55', `计算透明度 0.55（实际 ${copy.opacity}；${copy.text.slice(0, 20)}）`)
    assert.equal(copy.fontFamily, copy.editorFont, '副本用编辑器字体')
    assert.equal(copy.whiteSpace, 'pre-wrap', 'white-space: pre-wrap（保留缩进并折行）')
    assert.equal(copy.painted, true, `副本实际绘制并命中（宽 ${copy.width}）`)
  }
  assert.equal(list[0].inInline, true, '空锚点是行内片段：副本在行内宿主内')
  assert.equal(list[0].display, 'inline', '行内副本随正文流（inline）')
  assert.equal(list[1].inBlock, true, '空 div 是块级片段：副本在块级宿主内')
  assert.equal(list[1].display, 'block', '块级副本块级呈现')
  assert.equal(list[2].inBlock, true, '缩进多行是块级片段')
  assert.equal(list[3].inInline, true, '长锚点是行内片段')
  assert.ok(await page.locator('.vsidian-live-inline-html #x').count() === 1 &&
    await page.locator('.vsidian-live-html #b').count() === 1, '渲染结果本身不变（空元素照旧在）')
  // 有可见输出的片段不淡显
  assert.equal(await page.locator('.vsidian-live-html').count(), 4, '块级渲染宿主：空 div、缩进块、img、配对容器')
  assert.equal(await page.locator('.vsidian-live-inline-html').count(), 3, '行内渲染宿主：锚点、可见文字、长锚点')
  passed++
  console.log('[源码淡显][PASS] B 开关开：四段隐身片段淡显——透明度 0.55 / 编辑器字体 / pre-wrap / 命中绘制；有可见输出的片段不淡显')

  // ---- C：保留缩进；长行随可读行宽折行 ----
  list = await copies()
  const indented = list[2]
  assert.equal(indented.lineStartTops.length, 3, '缩进块三个源码行')
  assert.ok(indented.lineStartTops[0] < indented.lineStartTops[1] && indented.lineStartTops[1] < indented.lineStartTops[2],
    `三行各自成行（行首 top：${JSON.stringify(indented.lineStartTops)}）`)
  assert.ok(indented.indentPx > 4, `第二行保留两格缩进（实际 ${indented.indentPx}px）`)
  await settings({ 'editor.htmlFadedSource': true, 'editor.readableLineWidth': 240 })
  await settle(500)
  list = await copies()
  const long = list[3]
  assert.ok(long.visualLines >= 2, `长锚点在 240px 可读行宽下折行（实际 ${long.visualLines} 可视行）`)
  assert.ok(long.width <= 240 + 2, `副本宽度不超过可读行宽（实际 ${long.width}）`)
  assert.equal(await page.locator('.vsidian-html-faded-source').count(), EXPECTED_COPIES, '可读行宽变化不丢副本')
  await page.screenshot({ path: artifactPath(root, 'htmlFadedSource/faded-240.png') })
  await settings({ 'editor.htmlFadedSource': true, 'editor.readableLineWidth': 0 })
  await settle(500)
  passed++
  console.log('[源码淡显][PASS] C 缩进保留、长行随可读行宽折行')

  // ---- D：点击副本与编辑按钮同源——选中完整源码并显形 ----
  const inlineCopy = page.locator('.vsidian-live-inline-html .vsidian-html-faded-source').first()
  await inlineCopy.click()
  await settle(300)
  assert.deepEqual(rangeOf(await sel()), [INLINE_FROM, INLINE_TO], '点击行内副本 → 选中该片段完整源码')
  assert.equal(await page.locator('.vsidian-live-inline-html #x').count(), 0, '行内片段显形（副本随之退场）')
  assert.equal(await page.locator('.vsidian-html-faded-source').count(), EXPECTED_COPIES - 1)
  await page.evaluate(() => window.setFadedCursor(0))
  await settle(300)
  const indentedCopy = page.locator('.vsidian-live-html .vsidian-html-faded-source').filter({ hasText: '<a id="y">' })
  await indentedCopy.click()
  await settle(300)
  assert.deepEqual(rangeOf(await sel()), [INDENTED_FROM, INDENTED_TO], '点击块级副本 → 选中该片段完整源码')
  assert.equal((await sel()).doc, DOC, '零写回')
  await page.evaluate(() => window.setFadedCursor(0))
  await settle(300)
  assert.equal(await page.locator('.vsidian-html-faded-source').count(), EXPECTED_COPIES, '光标离开后副本恢复')
  passed++
  console.log('[源码淡显][PASS] D 点击副本 = 选中完整源码并显形，离开恢复')

  // ---- E：键盘移入显形、移出恢复 ----
  await page.evaluate(() => window.setFadedCursor('开篇段落。'.length))
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await settle(300)
  assert.equal(await page.locator('.vsidian-live-inline-html #x').count(), 0, '光标移入锚点行 → 片段显形')
  assert.equal(await page.locator('.vsidian-html-faded-source').count(), EXPECTED_COPIES - 1, '该片段的副本退场')
  await page.keyboard.press('ArrowUp')
  await settle(300)
  assert.equal(await page.locator('.vsidian-html-faded-source').count(), EXPECTED_COPIES, '移出后副本恢复')
  passed++
  console.log('[源码淡显][PASS] E 键盘移入显形、移出恢复')

  // ---- F：设置热切换（同一视图，不重载）----
  await page.evaluate(() => window.setFadedCursor('尾段正文。'.length - 1))
  await settle(200)
  const beforeToggle = await sel()
  await settings({ 'editor.htmlFadedSource': false })
  await settle(400)
  assert.equal(await page.locator('.vsidian-html-faded-source').count(), 0, '关闭后副本撤下')
  assert.deepEqual(await page.locator('.vsidian-live-html').count(), 4, '渲染宿主仍在（关闭只去掉副本）')
  await settings({ 'editor.htmlFadedSource': true })
  await settle(400)
  assert.equal(await page.locator('.vsidian-html-faded-source').count(), EXPECTED_COPIES, '重新开启后副本恢复')
  const afterToggle = await sel()
  assert.deepEqual([afterToggle.doc, ...rangeOf(afterToggle)], [beforeToggle.doc, ...rangeOf(beforeToggle)], '热切换不动文档与光标')
  passed++
  console.log('[源码淡显][PASS] F 设置热切换：关 → 副本撤下，开 → 恢复，文档与光标不动')

  // ---- G：阅读模式无副本（双容器常驻——Live 侧副本随隐藏容器不绘制）----
  await page.evaluate(() => window.setFadedMode('reading'))
  await settle(600)
  const readingFaded = await page.evaluate(() => ({
    inReading: document.querySelector('.vsidian-view-reading')?.querySelectorAll('.vsidian-html-faded-source').length ?? -1,
    livePainted: Array.from(document.querySelectorAll('.vsidian-html-faded-source'))
      .filter((el) => el.checkVisibility()).length,
  }))
  assert.equal(readingFaded.inReading, 0, '阅读容器内不产副本（设置只辖实时预览）')
  assert.equal(readingFaded.livePainted, 0, '隐藏的 Live 容器里的副本不绘制')
  passed++
  console.log('[源码淡显][PASS] G 阅读模式无副本（Live 侧副本随隐藏容器不绘制）')

  // ---- H：嵌入卡片内部 Live 与主正文一致生效；开关切换零写回 ----
  // 前置：设置已开、Live 模式——此时装载含嵌入卡的文档，卡片内部的 Live 实例
  // 是后创建的，必须带上同一开关值
  await settings({ 'editor.htmlFadedSource': true })
  await page.evaluate(() => window.setFadedMode('live'))
  await settle(300)
  const copiesByScope = () => page.evaluate(() => {
    const all = [...document.querySelectorAll('.vsidian-html-faded-source')]
    return {
      main: all.filter((el) => el.closest('.vsidian-embed-card') === null).length,
      card: all.filter((el) => el.closest('.vsidian-embed-card-live') !== null).length,
    }
  })
  await page.evaluate(([a, b]) => window.initFadedEmbedDoc(a, b), [EMBED_DOC, EMBED_B])
  await page.locator('.vsidian-embed-card-live .cm-content').waitFor({ state: 'visible', timeout: 5000 })
  await settle(800)
  assert.deepEqual(await copiesByScope(), { main: 1, card: 1 },
    '设置已开时装载：主正文与嵌入卡内部 Live 的隐身片段都有淡显副本')
  const cardCopy = page.locator('.vsidian-embed-card-live .vsidian-html-faded-source').first()
  assert.equal(await cardCopy.evaluate((el) => getComputedStyle(el).opacity), '0.55', '嵌入卡内副本同为弱化档 0.55')
  assert.equal(await cardCopy.evaluate((el) => el.textContent), '<a id="b-anchor"></a>', '嵌入卡内副本是该片段源码')
  const sentBefore = (await page.evaluate(() => window.sentFaded())).length
  await settings({ 'editor.htmlFadedSource': false })
  await settle(500)
  assert.deepEqual(await copiesByScope(), { main: 0, card: 0 }, '关闭：两侧副本同批撤下')
  await settings({ 'editor.htmlFadedSource': true })
  await settle(500)
  assert.deepEqual(await copiesByScope(), { main: 1, card: 1 }, '重新开启：两侧同批恢复')
  const writes = (await page.evaluate(() => window.sentFaded())).slice(sentBefore)
    .filter((m) => m.kind === 'edit.request' || m.kind === 'conflict.report')
  assert.equal(writes.length, 0, `开关切换零写回（出站消息无 edit.request；实际 ${writes.length} 条）`)
  passed++
  console.log('[源码淡显][PASS] H 嵌入卡内部 Live 与主正文一致生效，开关切换零写回')

  // ---- I：行内声明按 CSS 语义判隐身；热切换不重置可见 HTML 的互动状态 ----
  const visibleBlock = '<div id="i-visible" style="display:none; display:block">可见块</div>'
  const visibleInline = '<span id="i-string" style="--sample: &quot;x; display:none; y&quot;">可见行内</span>'
  const hiddenBlock = '<div id="i-comment" style="display: /* note */ none">隐藏块</div>'
  const hiddenInline = '<span id="i-important" style="color: red; DISPLAY: none !important; display: inline">隐藏行内</span>'
  const styleDoc = ['开篇', '', '<div>', '  <details id="i-details"><summary>展开</summary>内容</details>',
    '  <input id="i-input" value="初始">', '</div>', '', visibleBlock, '', hiddenBlock, '',
    `前文 ${visibleInline} 与 ${hiddenInline} 后文`].join('\n')
  await settings({ 'editor.htmlFadedSource': false })
  await page.evaluate((text) => window.initFadedDoc(text), styleDoc)
  await page.evaluate(() => window.setFadedCursor(0))
  await page.locator('#i-details summary').click()
  const input = page.locator('#i-input')
  await input.fill('保留输入')
  const originalInput = await input.elementHandle()
  assert.equal(await page.locator('#i-details').evaluate((el) => el.open), true, '前置：折叠面板已展开')
  for (const on of [true, false]) {
    await settings({ 'editor.htmlFadedSource': on })
    await settle(250)
    assert.equal(await page.locator('#i-details').evaluate((el) => el.open), true, '切换不重置折叠面板')
    assert.equal(await input.inputValue(), '保留输入', '切换不清空输入内容')
    assert.equal(await input.evaluate((el, original) => el === original, originalInput), true, '保留互动控件的原生节点')
    assert.equal(await page.locator('#i-visible').isVisible(), true, 'display:block 覆盖早先的 none')
    assert.equal(await page.locator('#i-string').isVisible(), true, '自定义属性值的字符串不隐藏元素')
    assert.equal(await page.locator('#i-comment').isVisible(), false, '带注释的 display:none 照样隐藏')
    assert.equal(await page.locator('#i-important').isVisible(), false, '大写属性名和 !important 照常生效')
    const activeCopies = await copies()
    assert.deepEqual(activeCopies.map((item) => item.text), on ? [hiddenBlock, hiddenInline] : [],
      '只给实际隐藏的片段添加淡显副本')
    assert.ok(activeCopies.every((item) => item.painted), '淡显副本实际绘制')
  }
  passed++
  console.log('[源码淡显][PASS] I 行内隐藏声明判定与绘制一致，开关保留原生控件状态')

  assert.equal(errors.length, 0, `全程零页面异常（实际 ${JSON.stringify(errors)}）`)
} finally {
  await browser.close()
}
console.log(`[源码淡显] 全部 ${passed} 组断言通过`)
