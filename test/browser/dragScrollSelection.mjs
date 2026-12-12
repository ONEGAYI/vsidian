// 拖选按住光标不动、只滚动屏幕时选区实时跟随的真实 Chromium 回归：
// 覆盖 Live 正文（单滚/双向折返/跨 CM6 虚拟视口/双击词粒度/Alt 多光标/
// 链接起点不误跳/表格格区扩展与滚出转线性/已有选区点击不破坏/松手后滚轮不扩选）
// 与 Reading 模式（正文原生选区与表格格区矩形拖选）。
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { readFile } from 'node:fs/promises'
import { build, artifactPath, chromium } from './runtime.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const bundle = artifactPath(root, 'dragScrollSelection/dragScrollSelection.js')

const katexFontStrip = {
  name: 'katex-font-fallback-strip',
  setup(b) {
    b.onLoad({ filter: /katex\.min\.css$/ }, async (args) => ({
      contents: (await readFile(args.path, 'utf8')).replace(
        /,\s*url\([^)]+\.(?:woff|ttf)\)\s*format\((["']?)(?:woff|truetype)\1\)/g, ''),
      loader: 'css',
    }))
  },
}
const katexMinJs = {
  name: 'katex-min-js',
  setup(b) {
    b.onResolve({ filter: /^katex$/ }, () => ({
      path: path.resolve(root, 'node_modules/katex/dist/katex.min.js'),
    }))
  },
}

await build({
  entryPoints: [path.join(root, 'test/browser/dragScrollSelectionFixture.ts')],
  bundle: true,
  outfile: bundle,
  format: 'iife',
  loader: { '.woff2': 'file', '.svg': 'file' },
  assetNames: 'assets/[name]',
  plugins: [katexFontStrip, katexMinJs],
})

const LONG_DOC = Array.from({ length: 180 }, (_, i) =>
  `Line ${String(i + 1).padStart(3, '0')} alpha beta gamma delta epsilon`,
).join('\n')

const READING_DOC = Array.from({ length: 60 }, (_, i) =>
  `Paragraph ${String(i + 1).padStart(2, '0')} reading drag scroll selection content here.`,
).join('\n\n')

const TALL_TABLE_DOC = [
  '| ColA | ColB |',
  '| --- | --- |',
  ...Array.from({ length: 30 }, (_, i) => `| Row${String(i + 1).padStart(2, '0')}A | Row${String(i + 1).padStart(2, '0')}B |`),
  '',
  ...Array.from({ length: 20 }, (_, i) => `After table line ${String(i + 1).padStart(2, '0')} tail content`),
].join('\n')

const browser = await chromium.launch({
  headless: true,
  channel: process.env.VSIDIAN_TEST_BROWSER_CHANNEL || undefined,
})

let passed = 0
let total = 0

const settle = (page) => page.evaluate(() => new Promise((resolve) =>
  requestAnimationFrame(() => requestAnimationFrame(resolve))))

async function scenario(name, { doc, mode = 'live', viewport = { width: 800, height: 320 } }, run) {
  total++
  const page = await browser.newPage({ viewport })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  try {
    await page.setContent('<div id="app"></div>')
    await page.addStyleTag({ path: bundle.replace(/\.js$/, '.css') })
    await page.addStyleTag({
      content: 'html, body, #app { height: 100%; } body { --vscode-editor-font-size: 14px; }',
    })
    await page.addScriptTag({ path: bundle })
    await page.evaluate(({ text, viewMode }) => window.initDoc(text, viewMode), { text: doc, viewMode: mode })
    await settle(page)
    await run(page)
    assert.deepEqual(errors, [], `${name} 页面错误`)
    passed++
    console.log(`[拖选滚屏][PASS] ${name}`)
  } catch (error) {
    console.log(`[拖选滚屏][FAIL] ${name}: ${error.message}`)
    throw error
  } finally {
    await page.close()
  }
}

try {
  await scenario('Live 正文按住光标不动直接滚轮向下，选区实时跟随并在松手后保持', { doc: LONG_DOC }, async (page) => {
    const startOffset = LONG_DOC.indexOf('Line 002') + 9
    const pt = await page.evaluate((o) => window.posCoords(o), startOffset)
    assert.ok(pt, '起点坐标必须可得')
    await page.mouse.move(pt.x, pt.y)
    await page.mouse.down()
    await settle(page)
    const before = await page.evaluate(() => window.readEditor())
    assert.equal(before.from, before.to, '刚按下未滚动时应为折叠光标')

    await page.mouse.wheel(0, 320)
    await page.waitForTimeout(120)
    await settle(page)
    const afterWheel = await page.evaluate(() => window.readEditor())
    const expectedLine = await page.evaluate((p) => window.lineAtCoords(p.x, p.y), pt)
    assert.ok(afterWheel.scrollTop >= 200, `滚轮后应真实滚动，实际 scrollTop=${afterWheel.scrollTop}`)
    assert.ok(afterWheel.head > afterWheel.anchor + 100,
      `未挪鼠标仅滚轮时选区 head 必须跟随下移，实际 anchor=${afterWheel.anchor}, head=${afterWheel.head}`)
    assert.ok(Math.abs(afterWheel.head - expectedLine.pos) <= 2,
      `head(${afterWheel.head}) 应落在静止指针当前命中的位置(${expectedLine.pos})`)
    assert.ok(afterWheel.paintedSelectionCount > 0, '选区背景绘制层必须同步更新可见块')

    await page.mouse.up()
    await settle(page)
    const afterUp = await page.evaluate(() => window.readEditor())
    assert.equal(afterUp.anchor, afterWheel.anchor, '松手后锚点保持')
    assert.equal(afterUp.head, afterWheel.head, '松手后终点保持')
  })

  await scenario('Live 正文先微拖再停住光标，向下滚再向上反向越过锚点，选区双向跟随', { doc: LONG_DOC }, async (page) => {
    await page.evaluate(() => window.setScrollTop(600))
    await settle(page)
    const midPos = await page.evaluate(() => window.lineAtCoords(120, 160).pos)
    const pt = await page.evaluate((o) => window.posCoords(o), midPos)
    assert.ok(pt)
    await page.mouse.move(pt.x, pt.y)
    await page.mouse.down()
    await page.mouse.move(pt.x + 24, pt.y)
    await settle(page)
    const afterSmallDrag = await page.evaluate(() => window.readEditor())
    assert.ok(afterSmallDrag.head > afterSmallDrag.anchor)

    await page.mouse.wheel(0, 260)
    await page.waitForTimeout(120)
    await settle(page)
    const afterDown = await page.evaluate(() => window.readEditor())
    assert.ok(afterDown.head > afterSmallDrag.head + 80,
      `向下滚后选区应继续扩展，之前=${afterSmallDrag.head} 之后=${afterDown.head}`)

    await page.mouse.wheel(0, -520)
    await page.waitForTimeout(120)
    await settle(page)
    const afterUpScroll = await page.evaluate(() => window.readEditor())
    assert.ok(afterUpScroll.head < afterUpScroll.anchor,
      `向上滚越过锚点后选区应反向扩展，anchor=${afterUpScroll.anchor} head=${afterUpScroll.head}`)

    await page.mouse.up()
    await settle(page)
    const finalState = await page.evaluate(() => window.readEditor())
    assert.equal(finalState.head, afterUpScroll.head, '松手后保持反向选区')
  })

  await scenario('Live 长文档跨 CM6 视口虚拟边界长滚，锚点出屏仍精确选区并绘出高亮', { doc: LONG_DOC }, async (page) => {
    const startOffset = LONG_DOC.indexOf('Line 002') + 5
    const pt = await page.evaluate((o) => window.posCoords(o), startOffset)
    assert.ok(pt)
    await page.mouse.move(pt.x, pt.y)
    await page.mouse.down()
    await settle(page)
    const startState = await page.evaluate(() => window.readEditor())

    // 分两段大幅滚动超过 CM6 1000px 视口缓冲，使锚点行退出 DOM 视口
    await page.mouse.wheel(0, 1100)
    await page.waitForTimeout(100)
    await page.mouse.wheel(0, 1100)
    await page.waitForTimeout(150)
    await settle(page)

    const scrolled = await page.evaluate(() => window.readEditor())
    assert.ok(scrolled.viewportFrom > startState.anchor,
      `锚点(${startState.anchor})应已滚出 CM6 viewport(${scrolled.viewportFrom}..${scrolled.viewportTo})`)
    assert.equal(scrolled.anchor, startState.anchor, '长滚后锚点必须保持在原起始偏移')
    assert.ok(scrolled.head >= scrolled.viewportFrom && scrolled.head <= scrolled.viewportTo,
      `终点(${scrolled.head})必须落在当前新视口(${scrolled.viewportFrom}..${scrolled.viewportTo})内`)
    assert.ok(scrolled.paintedSelectionCount > 0, '跨视口长滚后选区高亮必须可见')

    await page.mouse.up()
    await settle(page)
    const afterUp = await page.evaluate(() => window.readEditor())
    assert.equal(afterUp.anchor, startState.anchor)
    assert.equal(afterUp.head, scrolled.head)
  })

  await scenario('Live 双击选词拖选 + 静止滚轮，按词粒度扩展', { doc: LONG_DOC }, async (page) => {
    const alphaOffset = LONG_DOC.indexOf('alpha') + 2
    const pt = await page.evaluate((o) => window.posCoords(o), alphaOffset)
    assert.ok(pt)
    await page.mouse.move(pt.x, pt.y)
    await page.mouse.down({ clickCount: 1 })
    await page.mouse.up({ clickCount: 1 })
    await page.mouse.down({ clickCount: 2 })
    await settle(page)
    const initial = await page.evaluate(() => window.readEditor())
    assert.equal(initial.selectedText, 'alpha', '双击应先选中整词 alpha')

    await page.mouse.wheel(0, 220)
    await page.waitForTimeout(120)
    await settle(page)
    const afterWheel = await page.evaluate(() => window.readEditor())
    assert.equal(afterWheel.from, LONG_DOC.indexOf('alpha'), '词选起点保持在 alpha 首字母')
    assert.ok(afterWheel.selectedText.length > 100, '词选拖选随滚动扩展')
    assert.ok(/\w$/.test(afterWheel.selectedText) && !/^\w/.test(LONG_DOC.slice(afterWheel.to, afterWheel.to + 1)),
      `双击滚选终点应停在整词边界，尾部=${JSON.stringify(afterWheel.selectedText.slice(-15))}`)

    await page.mouse.up({ clickCount: 2 })
  })

  await scenario('Live Alt+拖选多光标 + 静止滚轮，保留主选区并扩展新副选区', { doc: LONG_DOC }, async (page) => {
    await page.click('.cm-content')
    await page.evaluate(() => window.selectRange(0, 8))
    const startOffset = LONG_DOC.indexOf('Line 003') + 5
    const pt = await page.evaluate((o) => window.posCoords(o), startOffset)
    assert.ok(pt)
    await page.keyboard.down('Alt')
    await page.mouse.move(pt.x, pt.y)
    await page.mouse.down()
    await page.mouse.wheel(0, 220)
    await page.waitForTimeout(120)
    await settle(page)
    const state = await page.evaluate(() => window.readEditor())
    await page.mouse.up()
    await page.keyboard.up('Alt')

    assert.equal(state.ranges.length, 2, `应保留 2 个选区，实际 ${JSON.stringify(state.ranges)}`)
    assert.deepEqual({ from: state.ranges[0].from, to: state.ranges[0].to }, { from: 0, to: 8 }, '首个选区保持不变')
    assert.ok(state.ranges[1].to - state.ranges[1].from > 80, 'Alt 新增副选区应随滚动扩展')
  })

  await scenario('Live 渲染链接起点静止滚选：选区跟随且松手不误触发链接跳转', {
    doc: `Intro line\n[[TargetNote]] and [example](https://example.com)\n${LONG_DOC}`,
  }, async (page) => {
    const linkRect = await page.evaluate(() => {
      const el = document.querySelector('[data-vsidian-rendered-wikilink="true"]')
      if (!el) return null
      const r = el.getBoundingClientRect()
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
    })
    assert.ok(linkRect, '渲染态双链必须存在')
    await page.mouse.move(linkRect.x, linkRect.y)
    await page.mouse.down()
    await page.mouse.wheel(0, 240)
    await page.waitForTimeout(120)
    await settle(page)
    const during = await page.evaluate(() => window.readEditor())
    await page.mouse.up()
    await settle(page)
    const msgs = await page.evaluate(() => window.readHostMessages())

    assert.ok(during.to - during.from > 80, `双链起点滚选应扩展选区，实际 ${during.from}..${during.to}`)
    assert.equal(
      msgs.filter((m) => m.kind === 'wikilink.activate' || m.kind === 'link.activate').length,
      0,
      `静止滚选后松手不得误触发链接激活，实际消息 ${JSON.stringify(msgs)}`,
    )
  })

  await scenario('Live 长表格内起点静止滚选：表内扩展矩形格区、滚出表格转线性选区且松手不塌缩', {
    doc: TALL_TABLE_DOC,
  }, async (page) => {
    await page.waitForFunction(() => document.querySelectorAll('.vsidian-table-grid-row').length >= 5)
    const startPt = await page.evaluate(() => window.tableCellCoords(1, 0))
    assert.ok(startPt, '第 1 数据行首格坐标可得')

    await page.mouse.move(startPt.x, startPt.y)
    await page.mouse.down()
    await page.mouse.wheel(0, 240)
    await page.waitForTimeout(120)
    await settle(page)
    const inTable = await page.evaluate(() => window.readEditor())
    assert.ok(inTable.tableRegion, '表内向下滚屏应进入并扩展矩形格区')
    assert.equal(inTable.tableRegion.rowFrom, 1)
    assert.ok(inTable.tableRegion.rowTo >= 5, `矩形格区应下延多行，实际 ${JSON.stringify(inTable.tableRegion)}`)
    assert.equal(inTable.tableRegion.columnFrom, 0)
    assert.equal(inTable.tableRegion.columnTo, 0)
    assert.ok(inTable.paintedTableRegionCellCount >= 5, '矩形格区高亮格须同步绘制')

    // 滚回首格：退出矩形格区，恢复格内线性选区
    await page.mouse.wheel(0, -240)
    await page.waitForTimeout(120)
    await settle(page)
    const backInAnchor = await page.evaluate(() => window.readEditor())
    assert.equal(backInAnchor.tableRegion, null, '滚回首格后矩形格区应清除')

    // 继续按住滚出表格底部进入普通正文，转为线性选区并在松手后保持
    await page.mouse.wheel(0, 1440)
    await page.waitForTimeout(150)
    await settle(page)
    const outOfTable = await page.evaluate(() => window.readEditor())
    assert.equal(outOfTable.tableRegion, null, '滚出表格后矩形格区应清除')
    assert.ok(outOfTable.selectedText.includes('After table line'),
      `滚出表格后线性选区应覆盖表外正文，实际尾部=${JSON.stringify(outOfTable.selectedText.slice(-40))}`)

    await page.mouse.up()
    await settle(page)
    const afterUp = await page.evaluate(() => window.readEditor())
    assert.equal(afterUp.from, outOfTable.from, '松手后选区起点不被 clampGridCellPointer 抹除')
    assert.equal(afterUp.to, outOfTable.to, '松手后选区终点保持')
  })

  await scenario('Live 表格跨列拖选已接管后停住光标再滚轮，按真实所在列继续扩展矩形格区', {
    doc: TALL_TABLE_DOC,
  }, async (page) => {
    await page.waitForFunction(() => document.querySelectorAll('.vsidian-table-grid-row').length >= 5)
    const c0 = await page.evaluate(() => window.tableCellCoords(1, 0))
    const c1 = await page.evaluate(() => window.tableCellCoords(2, 1))
    assert.ok(c0 && c1)

    await page.mouse.move(c0.x, c0.y)
    await page.mouse.down()
    await page.mouse.move(c1.x, c1.y)
    await settle(page)
    const before = await page.evaluate(() => window.readEditor())
    assert.deepEqual(
      { r0: before.tableRegion?.rowFrom, r1: before.tableRegion?.rowTo, c0: before.tableRegion?.columnFrom, c1: before.tableRegion?.columnTo },
      { r0: 1, r1: 2, c0: 0, c1: 1 },
    )

    await page.mouse.wheel(0, 240)
    await page.waitForTimeout(120)
    await settle(page)
    const after = await page.evaluate(() => window.readEditor())
    await page.mouse.up()

    assert.ok(after.tableRegion, '滚屏后矩形格区应继续存在')
    assert.equal(after.tableRegion.rowFrom, 1)
    assert.ok(after.tableRegion.rowTo >= 6, `矩形格区行尾应随滚动下延，实际 ${JSON.stringify(after.tableRegion)}`)
    assert.equal(after.tableRegion.columnFrom, 0)
    assert.equal(after.tableRegion.columnTo, 1, '列尾必须保持在真实光标所在的第 1 列')
  })

  await scenario('Live 按下在已有选区内未拖放时滚轮，不破坏原有选区', { doc: LONG_DOC }, async (page) => {
    await page.click('.cm-content')
    const from = LONG_DOC.indexOf('Line 002')
    const to = LONG_DOC.indexOf('Line 005') + 10
    await page.evaluate(({ a, b }) => window.selectRange(a, b), { a: from, b: to })
    await settle(page)
    const midPt = await page.evaluate((o) => window.posCoords(o), LONG_DOC.indexOf('Line 003') + 5)
    assert.ok(midPt)

    await page.mouse.move(midPt.x, midPt.y)
    await page.mouse.down()
    await page.mouse.wheel(0, 200)
    await page.waitForTimeout(120)
    await settle(page)
    const during = await page.evaluate(() => window.readEditor())
    await page.mouse.up()

    assert.equal(during.from, from, '在已有选区内按住滚屏时不得破坏原选区起点')
    assert.equal(during.to, to, '在已有选区内按住滚屏时不得破坏原选区终点')
  })

  await scenario('Live 松手后再滚轮不得误扩选区', { doc: LONG_DOC }, async (page) => {
    const startOffset = LONG_DOC.indexOf('Line 002') + 5
    const pt = await page.evaluate((o) => window.posCoords(o), startOffset)
    assert.ok(pt)
    await page.mouse.move(pt.x, pt.y)
    await page.mouse.down()
    await page.mouse.up()
    await settle(page)
    const before = await page.evaluate(() => window.readEditor())

    await page.mouse.wheel(0, 300)
    await page.waitForTimeout(120)
    await settle(page)
    const after = await page.evaluate(() => window.readEditor())
    assert.equal(after.from, before.from)
    assert.equal(after.to, before.to)
  })

  await scenario('Reading 正文按住光标不动直接滚轮，原生选区实时跟随并在松手后保持', {
    doc: READING_DOC,
    mode: 'reading',
  }, async (page) => {
    const pt = await page.evaluate(() => window.readingBlockCoords(0))
    assert.ok(pt, 'Reading 首段坐标可得')
    await page.mouse.move(pt.x, pt.y)
    await page.mouse.down()
    await page.mouse.wheel(0, 260)
    await page.waitForTimeout(150)
    await settle(page)
    const during = await page.evaluate(() => window.readReading())
    assert.ok(during.scrollTop >= 150, `Reading 应发生滚动，实际 scrollTop=${during.scrollTop}`)
    assert.ok(!during.isCollapsed && during.text.includes('Paragraph 05'),
      `Reading 滚选应覆盖滚过段落，实际文本=${JSON.stringify(during.text.slice(0, 120))}`)

    // 再反向滚回，缩短选区
    await page.mouse.wheel(0, -140)
    await page.waitForTimeout(150)
    await settle(page)
    const shrunk = await page.evaluate(() => window.readReading())
    assert.ok(shrunk.text.length < during.text.length && !shrunk.isCollapsed,
      `Reading 反向滚回时选区应同步收缩，之前=${during.text.length} 之后=${shrunk.text.length}`)

    await page.mouse.up()
    await settle(page)
    const afterUp = await page.evaluate(() => window.readReading())
    assert.equal(afterUp.text, shrunk.text, 'Reading 松手后选区保持')
  })

  await scenario('Reading 长表格按住光标不动直接滚轮，矩形格区高亮跟随扩展', {
    doc: TALL_TABLE_DOC,
    mode: 'reading',
  }, async (page) => {
    const pt = await page.evaluate(() => window.readingTableCellCoords(1, 0))
    assert.ok(pt, 'Reading 表格第 1 数据格坐标可得')
    await page.mouse.move(pt.x, pt.y)
    await page.mouse.down()
    await page.mouse.wheel(0, 240)
    await page.waitForTimeout(150)
    await settle(page)
    const during = await page.evaluate(() => window.readReading())
    await page.mouse.up()
    await settle(page)
    const afterUp = await page.evaluate(() => window.readReading())

    assert.ok(during.regionCellCount >= 5, `Reading 表格滚选应高亮至少 5 格，实际 ${during.regionCellCount}`)
    assert.equal(afterUp.regionCellCount, during.regionCellCount, '松手后保持 Reading 表格矩形选区')
  })

  await scenario('Reading 表格粘滞表头开启时从表头起拖滚轮，穿透冻结表头扩展表体格区', {
    doc: TALL_TABLE_DOC,
    mode: 'reading',
  }, async (page) => {
    const headerPt = await page.evaluate(() => window.readingTableCellCoords(0, 0))
    assert.ok(headerPt, 'Reading 表格表头首格坐标可得')
    await page.mouse.move(headerPt.x, headerPt.y)
    await page.mouse.down()
    await page.mouse.wheel(0, 260)
    await page.waitForTimeout(150)
    await settle(page)
    const during = await page.evaluate(() => window.readReading())
    await page.mouse.up()
    await settle(page)
    assert.ok(during.regionCellCount >= 5,
      `冻结表头开启时从表头滚选应穿透表头并选中至少 5 格，实际 ${during.regionCellCount}`)
  })

  await scenario('Reading 在已有选区内按下不动滚轮，不得破坏原有选区', {
    doc: READING_DOC,
    mode: 'reading',
  }, async (page) => {
    const picked = await page.evaluate(() => window.selectReadingParagraph(0))
    assert.ok(picked && picked.text.includes('Paragraph 01'))
    await page.mouse.move(picked.x, picked.y)
    await page.mouse.down()
    await page.mouse.wheel(0, 240)
    await page.waitForTimeout(150)
    await settle(page)
    const during = await page.evaluate(() => window.readReading())
    await page.mouse.up()
    assert.equal(during.text, picked.text, 'Reading 已有选区内按住滚轮不得覆盖原选区')
  })

  await scenario('Reading 链接起点静止滚出再滚回原链接松手，不得误触发链接跳转', {
    doc: `[[TargetNote]] reading link\n\n${READING_DOC}`,
    mode: 'reading',
  }, async (page) => {
    const linkPt = await page.evaluate(() => window.readingLinkCoords())
    assert.ok(linkPt, 'Reading 双链坐标可得')
    await page.mouse.move(linkPt.x, linkPt.y)
    await page.mouse.down()
    await page.mouse.wheel(0, 240)
    await page.waitForTimeout(120)
    await settle(page)
    await page.mouse.wheel(0, -240)
    await page.waitForTimeout(120)
    await settle(page)
    await page.mouse.up()
    await settle(page)
    const msgs = await page.evaluate(() => window.readHostMessages())
    assert.equal(
      msgs.filter((m) => m.kind === 'wikilink.activate' || m.kind === 'link.activate').length,
      0,
      `Reading 滚选后滚回原链接松手不得误触发跳转，实际消息 ${JSON.stringify(msgs)}`,
    )
  })

  await scenario('Live 按住拖选期间窗口失焦（blur）后再滚轮，不得沿残留状态误扩选区', {
    doc: LONG_DOC,
  }, async (page) => {
    const startOffset = LONG_DOC.indexOf('Line 002') + 5
    const pt = await page.evaluate((o) => window.posCoords(o), startOffset)
    assert.ok(pt)
    await page.mouse.move(pt.x, pt.y)
    await page.mouse.down()
    await settle(page)
    const before = await page.evaluate(() => window.readEditor())

    await page.evaluate(() => window.dispatchEvent(new Event('blur')))
    await page.mouse.wheel(0, 280)
    await page.waitForTimeout(120)
    await settle(page)
    const after = await page.evaluate(() => window.readEditor())
    await page.mouse.up()

    assert.equal(after.from, before.from, 'blur 后滚轮不得移动选区起点')
    assert.equal(after.to, before.to, 'blur 后滚轮不得凭空扩展选区')
  })

  await scenario('Live 受保护块级 HTML 链接按住原地往返滚屏回原位，松手不误激活且随后正常单击照常激活', {
    doc: `<div><a href="https://example.org/link">Protected HTML Link</a></div>\n\n${LONG_DOC}`,
  }, async (page) => {
    // 初始把光标落在下方正文行，确保块级 HTML 以受保护渲染态呈现
    const bodyOffset = (`<div><a href="https://example.org/link">Protected HTML Link</a></div>\n\n`).length + 5
    await page.evaluate((o) => window.selectRange(o, o), bodyOffset)
    await settle(page)
    const pt = await page.evaluate(() => window.liveHtmlLinkCoords())
    assert.ok(pt, '受保护块级 HTML 链接坐标必须可得')

    await page.mouse.move(pt.x, pt.y)
    await page.mouse.down()
    await settle(page)
    await page.mouse.wheel(0, 180)
    await page.waitForTimeout(120)
    await settle(page)
    const mid = await page.evaluate(() => window.readEditor())
    assert.ok(mid.scrollTop >= 80, `向下滚轮后应真实滚动，实际 scrollTop=${mid.scrollTop}`)

    await page.mouse.wheel(0, -180)
    await page.waitForTimeout(120)
    await settle(page)
    const back = await page.evaluate(() => window.readEditor())
    assert.ok(back.scrollTop <= 2, `向上滚回后应回到顶部原位，实际 scrollTop=${back.scrollTop}`)

    await page.mouse.up()
    await settle(page)
    const afterRoundTrip = await page.evaluate(() => window.readHostMessages())
    const roundTripActivations = afterRoundTrip.filter((m) => m.kind === 'link.activate')
    assert.equal(
      roundTripActivations.length,
      0,
      `块级 HTML 链接按住滚出再滚回原位松手不得激活链接，实际消息 ${JSON.stringify(afterRoundTrip)}`,
    )

    // 正向对照：随后正常单击同一链接必须照常激活一次
    const ptAgain = await page.evaluate(() => window.liveHtmlLinkCoords())
    assert.ok(ptAgain, '正向对照时链接坐标必须可得')
    await page.mouse.click(ptAgain.x, ptAgain.y)
    await settle(page)
    const afterCleanClick = await page.evaluate(() => window.readHostMessages())
    const cleanActivations = afterCleanClick.filter((m) => m.kind === 'link.activate')
    assert.equal(
      cleanActivations.length,
      1,
      `正向对照：干净单击块级 HTML 链接必须激活一次，实际消息 ${JSON.stringify(afterCleanClick)}`,
    )
  })

  console.log(`\n[拖选滚屏] ${passed}/${total} 场景全部通过`)
} finally {
  await browser.close()
}
