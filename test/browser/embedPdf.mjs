// #338（P3-06）PDF 全文滚动与正文嵌入的原生浏览器回归：真实 Chromium
// 内生产装配链路——父文档 Reading 正文中的 ![[资料.pdf]] 经真实挂载
// 链路升级为引用卡片，宿主 pdf 载荷回包注入后卡片侧挂生产 PdfHoverView
//（真实 pdfMain.js/pdfWorker.js 装配 + 真实 PDF.js 绘制）。容器矩阵
//（独占行/混排/引用/表格格内/递归孙卡）各至少一条绘制层断言（canvas
// 实际像素：页身份色），加双 occurrence 共享文档与独立滚动、父 Live
// 源码显隐、changed 失效重载与零写回。
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build, artifactPath, chromium, ensurePdfArtifacts } from './runtime.mjs'
import { buildZhLocaleIsland } from './localeIsland.mjs'
import { buildMultiPageColorPdf } from '../pdfSample.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const bundle = artifactPath(root, 'embedPdf/embedPdf.js')
await build({ entryPoints: [path.join(root, 'test/browser/embedPdfFixture.ts')],
  bundle: true, outfile: bundle, format: 'iife',
  loader: { '.woff2': 'file', '.svg': 'file' }, assetNames: 'assets/[name]' })

const PARENT_DOC = [
  '# PDF 嵌入矩阵',
  '',
  '![[资料.pdf]]',
  '',
  '混排开头 ![[资料.pdf#page=2]] 混排结尾。',
  '',
  '> 引用内 ![[资料.pdf#page=3]]',
  '',
  '| 列一 | 列二 |',
  '| --- | --- |',
  '| ![[资料.pdf]] | 普通格 |',
  '',
  '递归见 ![[子文档.md]]',
  '',
].join('\n')

const CHILD_DOC = ['# 子文档', '', '内层 ![[资料.pdf]]', '', '结尾。', ''].join('\n')

const { islandHtml } = await buildZhLocaleIsland(root)

// 12 页样本（红绿蓝循环）与 3 页锚点页（1红/2绿/3蓝 一致）
const samplePdf = await buildMultiPageColorPdf(12)
// PDF 产物先确保在场再读取（CI 无预构建产物时按需构建，#346 修复轮 2）
const { pdfMainJs, pdfWorkerJs } = await ensurePdfArtifacts(root)
const PDF_URI = 'https://files.local/%E8%B5%84%E6%96%99.pdf'

const browser = await chromium.launch({ headless: true,
  channel: process.env.VSIDIAN_TEST_BROWSER_CHANNEL || undefined })
let passed = 0
try {
  const page = await browser.newPage({ viewport: { width: 1000, height: 900 } })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.route('https://assets.local/**', (route) =>
    route.fulfill({ status: 404, body: '' }))
  await page.route('https://assets.local/pdfMain.js', (route) =>
    route.fulfill({ body: pdfMainJs, contentType: 'application/javascript' }))
  await page.route('https://assets.local/pdfWorker.js', (route) =>
    route.fulfill({ body: pdfWorkerJs, contentType: 'application/javascript' }))
  await page.route(`${PDF_URI}**`, (route) =>
    route.fulfill({ body: samplePdf, contentType: 'application/pdf' }))
  await page.route('https://app.local/', (route) =>
    route.fulfill({ contentType: 'text/html', body: `<!DOCTYPE html><html lang="zh-CN"><body>${islandHtml}<div id="app"></div></body></html>` }))
  await page.goto('https://app.local/')
  await page.addStyleTag({ content: 'html, body { margin: 0; height: 100%; }' })
  await page.addStyleTag({ path: bundle.replace(/\.js$/, '.css') })
  await page.addScriptTag({ path: bundle })
  await page.evaluate(() => window.applyPdfAssets({
    mainJs: 'https://assets.local/pdfMain.js',
    workerJs: 'https://assets.local/pdfWorker.js',
    cMapUrl: 'https://assets.local/cmaps',
    fontUrl: 'https://assets.local/fonts',
    wasmUrl: 'https://assets.local/wasm',
    iccUrl: 'https://assets.local/iccs',
  }))
  await page.evaluate(input => window.initEmbedPdfDoc(input),
    { text: PARENT_DOC, childText: CHILD_DOC, pdfUri: PDF_URI })

  const hoverReqs = () => page.evaluate(() => window.embedPdfSent().filter((m) => m.kind === 'hover.request'))
  // 卡快照按 reading 子序列过滤（fixture 像素采样只查 reading 容器——
  // probe 数组 live 侧卡在前，下标与 reading 容器内 DOM 序不对应）
  const cards = () => page.evaluate(() => window.readEmbedCards()).then((all) => all.filter((c) => c.host === 'reading'))
  const pixels = (index, pageNo) => page.evaluate(({ index, pageNo }) =>
    window.readCardPdfPixels(index, pageNo), { index, pageNo })
  /** 页色就绪采样：滚入窗口后渲染异步追上——轮询到画布非白取该帧采样
   *  （竞态下首次采样可能是已挂载未完成的白画布；页色判定由返回值断言） */
  const pixelsWhen = (index, pageNo) => page.waitForFunction(
    ({ index, pageNo }) => {
      const p = window.readCardPdfPixels(index, pageNo)
      return p !== null && p.center.some((v) => v < 245)
    }, { index, pageNo }, { timeout: 10000 })
    .then(() => page.evaluate(({ index, pageNo }) =>
      window.readCardPdfPixels(index, pageNo), { index, pageNo }))

  // ---- 场景 A：独占行卡装载与首页绘制（红） ----
  await page.waitForFunction(() => {
    const cs = window.readEmbedCards().filter((c) => c.host === 'reading')
    return cs.filter((c) => c.depth === 1 && c.pdf?.phase === 'content').length >= 4
  }, null, { timeout: 15000 })
  let cs = await cards()
  assert.equal(cs[0].pdf.phase, 'content', '独占行卡进入绘制态')
  assert.equal(cs[0].pdf.page, 1, '无锚点从第一页开始')
  assert.equal(cs[0].pdf.totalPages, 12, '总页数来自真实 PDF.js 装载')
  let px = await pixelsWhen(0, 1)
  assert.ok(px, '独占行卡画布在场')
  assert.ok(px.nonWhiteRatio > 0.5, `非白比例过半（实测 ${px.nonWhiteRatio}）`)
  assert.ok(px.center[0] > 180 && px.center[1] < 100, `第一页中心应为红色（实测 ${px.center}）`)
  // 挂载有界：窗口画布数远小于总页数
  assert.ok(cs[0].pdf.mountedPages < 12, `画布挂载有界（实测 ${cs[0].pdf.mountedPages}/12）`)
  passed++

  // ---- 场景 B：混排 #page=2 → 绿页绘制 ----
  cs = await cards()
  const mixed = cs.find((c) => c.host === 'reading' && c.inner.includes('#page=2'))
  assert.ok(mixed.pdf?.phase === 'content', '混排卡绘制态')
  assert.equal(mixed.pdf.page, 2, '混排卡初始定位第 2 页')
  const mixedIndex = cs.indexOf(mixed)
  px = await pixelsWhen(mixedIndex, 2)
  assert.ok(px && px.center[1] > 180 && px.center[0] < 100, `混排卡第 2 页中心应为绿色（实测 ${px?.center}）`)
  passed++

  // ---- 场景 C：引用内与表格格内卡在场且绘制 ----
  cs = await cards()
  const quote = cs.find((c) => c.host === 'reading' && c.inner.includes('#page=3'))
  assert.ok(quote && quote.pdf?.phase === 'content', '引用内嵌入卡绘制态')
  assert.equal(quote.pdf.page, 3, '引用内卡初始定位第 3 页')
  const quoteIndex = cs.indexOf(quote)
  px = await pixelsWhen(quoteIndex, 3)
  assert.ok(px && px.center[2] > 180 && px.center[1] < 100, `引用内卡第 3 页中心应为蓝色（实测 ${px?.center}）`)

  // #684：页塔按宽度切换挂载窗口。只改卡片宽度，不滚动或重新定位；
  // 第 3 页不能被浏览器对占位元素的滚动补偿推到窗口外。
  const quoteScroll = page.locator('.vsidian-view-reading blockquote .vsidian-embed-card-scroll')
  const beforeResize = await quoteScroll.locator('.vsidian-hover-pdf-page[data-page="3"] canvas').elementHandle()
  const positions = await quoteScroll.evaluate(async el => {
    // 第一帧交给 ResizeObserver 重排，第二帧读回浏览器补偿后的实际滚动位置。
    const frame = () => new Promise(resolve => requestAnimationFrame(resolve))
    const samples = []
    for (const width of ['', '358px', '']) {
      el.style.width = width
      await frame()
      await frame()
      const slot = el.querySelector('.vsidian-hover-pdf-page[data-page="3"]')
      samples.push({ width: el.clientWidth, top: el.scrollTop, height: slot?.offsetHeight })
    }
    return samples
  })
  assert.ok(positions[1].width < positions[0].width && positions[2].width === positions[0].width &&
    positions[1].height < positions[0].height && positions[2].height > positions[1].height,
    '缩窄和恢复都必须触发 PDF 重排：' + JSON.stringify(positions))
  assert.ok(positions.every(p => p.height > 0 && Math.abs(p.top - 2 * p.height) <= 1),
    '等高样本缩窄再恢复应始终停在第 3 页页首：' + JSON.stringify(positions))
  assert.equal((await cards())[quoteIndex].pdf.page, 3, '重排后页码仍为 3')
  // 重绘完成前保留旧画布。等恢复宽度对应的新画布换入，在同一帧取色，
  // 不能把原有蓝页或缩窄时的过渡帧当作重排成功。
  px = await page.waitForFunction(({ before, height, index }) => {
    const canvas = document.querySelector(
      '.vsidian-view-reading blockquote .vsidian-embed-card-scroll .vsidian-hover-pdf-page[data-page="3"] canvas')
    if (!canvas || canvas === before || canvas.offsetHeight !== height) return false
    return window.readCardPdfPixels(index, 3)
  }, { before: beforeResize, height: positions[2].height, index: quoteIndex }, { timeout: 10000 })
    .then(result => result.jsonValue())
  await beforeResize.dispose()
  assert.ok(px.center[2] > 180 && px.center[1] < 100, `恢复宽度后第 3 页中心应为蓝色（实测 ${px.center}）`)

  const tableCard = cs.find((c) => c.host === 'reading' && c.inner === '资料.pdf' && cs.indexOf(c) !== 0)
  assert.ok(tableCard && tableCard.pdf?.phase === 'content', '表格格内嵌入卡绘制态')
  const tableIndex = cs.indexOf(tableCard)
  px = await pixelsWhen(tableIndex, tableCard.pdf.page)
  assert.ok(px && px.nonWhiteRatio > 0.5, '表格格内卡非白比例过半（绘制层证据）')
  passed++

  // ---- 场景 D：双 occurrence 独立滚动 + 共享文档 ----
  const storeBefore = await page.evaluate(() => window.pdfDocumentStoreStats())
  assert.ok(storeBefore.length >= 1 && storeBefore[0].refs >= 4,
    `同 URI 多卡共享一份文档（refs=${storeBefore[0]?.refs}）`)
  // 卡 0 滚到第 4 页（红）：页高按实测推（12 页均高 = scrollHeight/12）
  cs = await cards()
  // 用页码驱动：直接滚到卡片滚动区最大值的 3/12（第 4 页区间）。
  // .mjs 无 TS 转译——泛型写法会退化为链式比较（布尔），必须裸调用
  const maxScroll = await page.evaluate(() => {
    const root = [...document.querySelectorAll('.vsidian-view-reading')].find((el) => el.querySelector('.vsidian-embed-card') !== null) ?? document
    const scroll = root.querySelectorAll('.vsidian-embed-card')[0]
      ?.querySelector('.vsidian-embed-card-scroll')
    return scroll ? scroll.scrollHeight - scroll.clientHeight : 0
  })
  await page.evaluate((top) => window.scrollCardPdf(0, top), Math.round(maxScroll * 3 / 11))
  await page.waitForFunction(() => {
    const cs = window.readEmbedCards().filter((c) => c.host === 'reading')
    return cs[0]?.pdf?.page !== undefined && cs[0].pdf.page >= 4
  }, null, { timeout: 10000 })
  cs = await cards()
  assert.ok(cs[0].pdf.page >= 4, `卡 0 滚动到中段（实际第 ${cs[0].pdf.page} 页）`)
  assert.equal(cs[tableIndex].pdf.page, 1, `另一 occurrence 滚动独立（表格卡仍第 ${cs[tableIndex].pdf.page} 页）`)
  px = await pixels(0, cs[0].pdf.page)
  if (px) {
    // 页 4 = 红（(4-1)%3=0）；页 5 = 绿——按实际页断言身份色
    const pageNo = cs[0].pdf.page
    const expectGreen = (pageNo - 1) % 3 === 1
    const okColor = expectGreen
      ? px.center[1] > 180 && px.center[0] < 100
      : px.center[0] > 180 && px.center[1] < 100
    assert.ok(okColor, `卡 0 中段页 ${pageNo} 身份色正确（实测 ${px.center}）`)
  }
  passed++

  // ---- 场景 E：父 Live 源码显隐（切 Live 卡片在场、切回不炸） ----
  await page.evaluate(() => window.setEmbedPdfMode('live'))
  await page.waitForTimeout(400)
  cs = await cards()
  assert.ok(cs.length > 0 && cs.some((c) => c.pdf !== null), 'Live 模式下嵌入卡（含 PDF）在场')
  await page.evaluate(() => window.setEmbedPdfMode('reading'))
  await page.waitForTimeout(400)
  cs = await cards()
  assert.ok(cs.some((c) => c.pdf?.phase === 'content'), '切回 Reading 后 PDF 卡恢复绘制态')
  passed++

  // ---- 场景 F：changed 失效 → 静默重发 → 新版本 uri 重载 ----
  const reqCountBefore = (await hoverReqs()).length
  await page.evaluate(() => window.postEmbedInvalidated({
    fsPath: 'D:\\notes\\资料.pdf', status: 'changed', generation: 1,
  }, 4))
  await page.waitForFunction((before) =>
    window.embedPdfSent().filter((m) => m.kind === 'hover.request').length > before, reqCountBefore, { timeout: 8000 })
  await page.waitForFunction(() => {
    const cs = window.readEmbedCards().filter((c) => c.host === 'reading')
    const store = window.pdfDocumentStoreStats()
    return cs[0]?.pdf?.phase === 'content' && store.length > 0 && store.every(e => e.uri.includes('v=4'))
  }, null, { timeout: 10000 })
  cs = await cards()
  assert.equal(cs[0].pdf.phase, 'content', 'changed 重载后恢复内容态')
  const storeAfter = await page.evaluate(() => window.pdfDocumentStoreStats())
  assert.ok(storeAfter.every((e) => e.uri.includes('v=4')), `新代次 URI 生效（实测 ${JSON.stringify(storeAfter)}）`)
  passed++

  // ---- 场景 G：递归孙卡（子文档 md → 内层资料.pdf 卡） ----
  // 顶部卡片的断言先做完：滚动整篇文档会回收并重建卡片，探针索引随之变化。
  const pane = page.locator('.vsidian-editor-row > .vsidian-view-reading')
  const waitForGrandchildUnmount = () => page.waitForFunction(() =>
    !window.readEmbedCards().some(c => c.rootHost === 'reading' && c.depth >= 2),
  null, { timeout: 10000 })
  await pane.evaluate(el => { el.scrollTop = 0 })
  await waitForGrandchildUnmount()
  // 孙卡离屏释放；滚回真实阅读视口后必须发新请求并重新绘制。
  const reqsBeforeScroll = (await hoverReqs()).length
  await pane.evaluate(el => { el.scrollTop = el.scrollHeight })
  await page.waitForFunction(before => window.embedPdfSent().filter(m => m.kind === 'hover.request')
    .slice(before).some(m => m.target === '资料.pdf' && m.source?.sourceDocUri.endsWith('子文档.md')),
  reqsBeforeScroll, { timeout: 10000 })
  await page.waitForFunction(() => window.readEmbedCards().some(c =>
    c.rootHost === 'reading' && c.depth >= 2 && c.pdf?.phase === 'content' && c.pdf.nonWhiteRatio > 0.5),
  null, { timeout: 10000 })
  const grandchild = (await cards()).find((c) => c.rootHost === 'reading' && c.depth >= 2 && c.pdf != null)
  assert.ok(grandchild?.pdf?.phase === 'content', '递归孙卡（depth≥2）PDF 绘制态')
  assert.ok(grandchild.pdf.nonWhiteRatio > 0.5, `孙卡画布非白比例过半（实测 ${grandchild.pdf.nonWhiteRatio}）`)
  assert.ok(grandchild.pdf.mountedPages < 12, `孙卡画布挂载有界（实测 ${grandchild.pdf.mountedPages}/12）`)
  await pane.evaluate(el => { el.scrollTop = 0 })
  await waitForGrandchildUnmount()
  passed++

  // ---- 场景 H：零写回与装配无页面错误 ----
  const editCount = await page.evaluate(() =>
    window.embedPdfSent().filter((m) => m.kind === 'edit.request').length)
  assert.equal(editCount, 0, '嵌入 PDF 全程零写回（edit.request 通道零调用）')
  assert.deepEqual(errors, [], '页面零未捕获错误')
  passed++

  console.log(`embedPdf: ${passed} 场景通过`)
} finally {
  await browser.close()
}
