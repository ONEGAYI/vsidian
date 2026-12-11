// 引用块内表格绘制回归（#296 真机报障「一表拆两块/垂直错位/列序颠倒/
// 引用竖条丢失」）：装配生产控制器的 Playwright Chromium 真实布局断言。
// 根因（隔离实验钉住）：CM6 对行首 Decoration.replace 固有产出
// <span contenteditable="false"> 空占位，grid 行内成为 grid item 抢占
// 第一格位；容器前缀裸空隙同理。断言全部落在「用户看到的布局」：
// 同一行的格子必须落在同一水平带且按源列序横排、行块垂直堆叠、引用
// 竖条计算值真实存在——elementFromPoint 命中类断言抓不住这些错位。
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { readFile } from 'node:fs/promises'
import { build, artifactPath, chromium } from './runtime.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const bundle = artifactPath(root, 'blockquoteTablePaint/blockquoteTablePaint.js')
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
await build({ entryPoints: [path.join(root, 'test/browser/blockquoteTablePaintFixture.ts')],
  bundle: true, outfile: bundle, format: 'iife',
  loader: { '.woff2': 'file', '.svg': 'file' }, assetNames: 'assets/[name]',
  plugins: [katexFontStrip, katexMinJs] })

const scenarios = [
  ['top-control', '前文\n\n| 名称 | 数量 | 备注 |\n| --- | --- | --- |\n| 苹果 | 3 | 新鲜 |\n| 香蕉 | 5 | 特价 |\n\n后文',
    { headers: ['名称', '数量', '备注'], quote: false }],
  ['quote1', '前文\n\n> | 名称 | 数量 | 备注 |\n> | --- | --- | --- |\n> | 苹果 | 3 | 新鲜 |\n> | 香蕉 | 5 | 特价 |\n\n后文',
    { headers: ['名称', '数量', '备注'], quote: true }],
  ['quote2', '前文\n\n> > | 层级 | 深度 | 说明 |\n> > | --- | --- | --- |\n> > | 外层 | 1 | 一层引用 |\n\n后文',
    { headers: ['层级', '深度', '说明'], quote: true }],
  ['quote-list', '前文\n\n> - | 层级 | 说明 |\n>   | --- | --- |\n>   | 一级 | 缩进对齐内容列 |\n\n后文',
    { headers: ['层级', '说明'], quote: true }],
  ['quote-edgeless', '前文\n\n> 名称 | 数量\n> --- | ---\n> 苹果 | 3\n> 香蕉 | 5\n\n后文',
    { headers: ['名称', '数量'], quote: true }],
]

const browser = await chromium.launch({ headless: true,
  channel: process.env.VSIDIAN_TEST_BROWSER_CHANNEL || undefined })
let passed = 0
const failures = []
{
  const page = await browser.newPage({ viewport: { width: 1000, height: 380 } })
  try {
    await page.setContent('<body class="vscode-light"><div id="app"></div></body>')
    await page.addStyleTag({ path: bundle.replace(/\.js$/, '.css') })
    await page.addStyleTag({ content: `#app {
      --vscode-editorWarning-foreground: #1493ff;
      --vscode-editor-foreground: #000000;
      --vscode-editor-background: #ffffff;
      --vscode-editorHoverWidget-background: #f5f5f5;
      --vscode-editorHoverWidget-foreground: #242424;
    }` })
    await page.addScriptTag({ path: bundle })
    const source = [
      '阶段计划', '', '| 阶段 | 说明 |', '| --- | --- |', '| 阶段一 | 这行正常 |',
      '| 阶段三 | [[计划|别名]] ' + '这段说明用来确认折行时色块只盖住行号。'.repeat(6) + ' |',
      '', '后文',
    ].join('\n')
    await page.evaluate(text => {
      window.useTableTooltip()
      window.initTable(text)
    }, source)
    const warning = page.locator('.cm-lineNumbers .vsidian-ln-table-warning')
    assert.equal(await warning.textContent(), '6')
    const paint = () => warning.evaluate(el => {
      const rect = el.getBoundingClientRect()
      const canvas = document.createElement('canvas').getContext('2d')
      const style = getComputedStyle(el)
      const pixel = (...layers) => {
        canvas.clearRect(0, 0, 1, 1)
        for (const layer of layers) {
          canvas.fillStyle = layer
          canvas.fillRect(0, 0, 1, 1)
        }
        return [...canvas.getImageData(0, 0, 1, 1).data]
      }
      const editorBg = style.getPropertyValue('--vscode-editor-background').trim()
      return {
        hit: document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2) === el,
        height: rect.height, gutterHeight: el.parentElement.getBoundingClientRect().height,
        rgba: pixel(editorBg, style.backgroundColor),
        foreground: pixel(editorBg, style.backgroundColor, style.color),
        surface: pixel(editorBg),
        editorLeft: document.querySelector('.cm-content').getBoundingClientRect().left,
      }
    })
    const fallback = await paint()
    assert(fallback.hit && fallback.height > 0 && fallback.gutterHeight > 2 * fallback.height,
      `长行的黄色矩形应在首个视觉行且确实可悬停：${JSON.stringify(fallback)}`)
    const assertYellow = ({ rgba: [r, g, b, a] }) => assert(r > g && g > b && a === 255,
      `警告色应在对应主题绘制为黄色系：${[r, g, b, a]}`)
    assertYellow(fallback)
    const contrast = (first, second) => {
      const luminance = (rgba) => rgba.slice(0, 3).reduce((sum, value, channel) => {
        const s = value / 255
        return sum + [0.2126, 0.7152, 0.0722][channel] * (s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4)
      }, 0)
      const [a, b] = [luminance(first), luminance(second)]
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
    }
    const assertContrast = (palette, colors) => {
      const digits = contrast(colors.foreground, colors.rgba)
      const fill = contrast(colors.rgba, colors.surface)
      assert(digits >= 4.5, `${palette} 行号对比 ${digits.toFixed(2)}:1，应至少为 4.5:1`)
      assert(fill >= 1.5, `${palette} 警告底不能与页面底混同：${fill.toFixed(2)}:1`)
      assertYellow(colors)
      console.log(`[绘制层] ${palette} 警告：数字 ${digits.toFixed(2)}:1、底色 ${fill.toFixed(2)}:1`)
    }
    // VS Code 1.82.3：Light+/Dark+ 继承 light_vs/dark_vs，charts.yellow 默认随各主题警告色。
    await page.evaluate(() => document.querySelector('#app').style.setProperty('--vscode-charts-yellow', '#bf8803'))
    const light = await paint()
    assertContrast('Light+', light)
    await page.evaluate(() => {
      document.body.classList.replace('vscode-light', 'vscode-dark')
      const app = document.querySelector('#app')
      app.style.setProperty('--vscode-editor-background', '#1e1e1e')
      app.style.setProperty('--vscode-editor-foreground', '#d4d4d4')
      app.style.setProperty('--vscode-editorWarning-foreground', 'transparent')
      app.style.setProperty('--vscode-charts-yellow', '#cca700')
    })
    const dark = await paint()
    assertContrast('Dark+', dark)
    assert(dark.rgba[0] < light.rgba[0] && dark.hit, '深色主题底色应变暗，且仍可命中')
    await page.evaluate(() => {
      document.body.classList.replace('vscode-dark', 'vscode-light')
      const app = document.querySelector('#app')
      app.style.removeProperty('--vscode-editor-background')
      app.style.removeProperty('--vscode-editor-foreground')
      app.style.removeProperty('--vscode-editorWarning-foreground')
      app.style.removeProperty('--vscode-charts-yellow')
    })
    await warning.hover()
    const tip = page.locator('.vsidian-tooltip--shown[role="tooltip"]')
    await tip.waitFor({ state: 'visible' })
    assert.match(await tip.textContent(), /3 列.*L4.*2 列.*双链别名.*\\\|/)
    assert(await tip.evaluate(el => {
      const rect = el.getBoundingClientRect()
      return el.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2))
    }), '原因气泡必须实际绘制在鼠标可命中的位置')
    await page.screenshot({ path: artifactPath(root, 'blockquoteTablePaint/table-fallback-tooltip.jpg'), quality: 78 })
    await page.evaluate(() => {
      const view = window.controller.getView()
      const from = view.state.doc.toString().indexOf('|别名')
      view.dispatch({ changes: { from, insert: '\\' } })
    })
    await tip.waitFor({ state: 'hidden' })
    assert.equal(await warning.count(), 0, '修正后提示和色块应同时退场')
    assert.equal(await page.locator('.vsidian-table-grid-row').count(), 3, '修正后恢复完整网格')
    const editorLeft = await page.locator('.cm-content').evaluate(el => el.getBoundingClientRect().left)
    assert(Math.abs(light.editorLeft - editorLeft) <= 0.5, '新增色块不应挤动正文')
    passed++
    console.log('[绘制层][PASS] 表格回退的问题行号明暗着色、真实悬停与修正退场')
  } catch (error) {
    failures.push(error)
    console.error(`[绘制层][FAIL] 表格回退问题行：${error.message}`)
  } finally {
    await page.close()
  }
}

// 向上滚动时，表格底边经过静止指针；旧按钮随后被重建，延迟提示不能留在视口左上角。
{
  const page = await browser.newPage({ viewport: { width: 800, height: 400 } })
  try {
    const delay = 600
    const insertRowSelector = '.vsidian-table-insert-row'
    await page.clock.install()
    await page.setContent('<div id="app"></div>')
    await page.addStyleTag({ path: bundle.replace(/\.js$/, '.css') })
    await page.addStyleTag({ content: `#app { --vsidian-tooltip-show-delay: ${delay}; }` })
    await page.addScriptTag({ path: bundle })
    const filler = Array.from({ length: 16 }, (_, i) => `正文段落 ${i}`).join('\n\n')
    const source = `${filler}\n\n| 甲 | 乙 |\n| --- | --- |\n| 丙 | 丁 |\n\n${filler}`
    await page.evaluate(({ source, insertRowSelector }) => {
      window.useTableTooltip()
      window.initTable(source)
      document.addEventListener('mouseover', event => {
        if (event.target.matches(insertRowSelector)) window.hoveredInsertRow = event.target
      })
    }, { source, insertRowSelector })
    const scroller = page.locator('.cm-scroller')
    const button = page.locator(insertRowSelector)
    await button.waitFor({ state: 'attached' })
    await scroller.evaluate((el, selector) => {
      el.scrollTop += document.querySelector(selector).getBoundingClientRect().top - 140
    }, insertRowSelector)
    await page.waitForFunction(selector =>
      Math.abs(document.querySelector(selector)?.getBoundingClientRect().top - 140) < 2, insertRowSelector)
    const band = await button.boundingBox()
    await page.mouse.move(band.x + band.width / 2, band.y + band.height / 2 + 32)
    assert.equal(await button.evaluate(el => getComputedStyle(el).opacity), '0', '鼠标在表格下方正文，按钮尚未显现')
    // 两次滚轮都是原生输入。冻结页面计时，避免测试机变慢时旧提示先弹出、再被原有滚动逻辑收起。
    await page.clock.pauseAt(Date.now() + 60_000)
    await page.mouse.wheel(0, -32)
    await page.waitForFunction(() => !!window.hoveredInsertRow, undefined, { timeout: 2000 })
    const scrollTop = await scroller.evaluate(el => el.scrollTop)
    await page.mouse.wheel(0, -72)
    await page.waitForFunction(top => document.querySelector('.cm-scroller').scrollTop < top &&
      !window.hoveredInsertRow.isConnected, scrollTop)
    assert.equal(await button.evaluate(el => getComputedStyle(el).opacity), '0', '滚过底边后按钮应隐藏')
    await page.clock.runFor(delay)
    const tip = page.locator('.vsidian-tooltip')
    const paint = await tip.evaluate(el => {
      const { x, y, width, height } = el.getBoundingClientRect()
      return { display: getComputedStyle(el).display, x, y, width, height, text: el.textContent }
    })
    assert.equal(paint.display, 'none', `滚动换掉的按钮不应绘出提示：${JSON.stringify(paint)}`)

    await page.clock.resume()
    await button.hover()
    await tip.waitFor({ state: 'visible', timeout: 2000 })
    assert.equal(await tip.textContent(), '在表格底部新增行')
    assert(await tip.evaluate((el, selector) => {
      const tipBox = el.getBoundingClientRect()
      const buttonBox = document.querySelector(selector).getBoundingClientRect()
      return tipBox.top > buttonBox.bottom &&
        Math.abs(tipBox.x + tipBox.width / 2 - buttonBox.x - buttonBox.width / 2) < 1
    }, insertRowSelector), '重新悬停时提示应贴在实际按钮下方居中')
    await page.screenshot({ path: artifactPath(root, 'blockquoteTablePaint/table-insert-row-tooltip.jpg'), quality: 78 })
    passed++
    console.log('[绘制层][PASS] 向上滚过表格底边时不误弹新增行提示')
  } catch (error) {
    failures.push(error)
    console.error(`[绘制层][FAIL] 表格滚动误弹新增行提示：${error.message}`)
  } finally { await page.close() }
}

// 阅读态跨格拖选与 Live 同为矩形，引用内列表也按真实格坐标与原文复制。
for (const quoted of [false, true]) {
  const page = await browser.newPage()
  try {
    await page.setContent('<div id="app"></div>')
    await page.addStyleTag({ path: bundle.replace(/\.js$/, '.css') })
    await page.addStyleTag({ content: '#app { --vscode-focusBorder: rgb(40, 98, 181); }' })
    await page.addScriptTag({ path: bundle })
    const rows = [
      '| 第一列文字 | **第二列文字** a\\|b | 表头未选 |', '| --- | --- | --- |',
      '| `x|y` + ``m\\|n`` + `p\\\\|q` |  | 行尾未选 |', '| 下方未选 | 下方未选 | 下方未选 |',
    ]
    const source = ['前文', '', ...rows.map((row, index) => !quoted ? row : index === 0 ? `> - ${row}` : `>   ${row}`),
      '', '后文', ...(quoted ? [] : Array.from({ length: 200 }, (_, index) => `\n滚动占位 ${index}`))].join('\n')
    const setMode = mode => page.evaluate(mode =>
      window.controller.handleHostMessage({ kind: 'view.mode.set', mode }), mode)
    await page.evaluate(source => window.initTable(source), source)
    await setMode('reading')
    const reading = page.locator('.vsidian-view-reading').first()
    const table = reading.locator('table').first()
    await table.waitFor()
    const cells = table.locator('th, td')
    // 模拟更具体的主题片段：非矩形状态正常选字，拖选时仍由表格遮罩接管。
    await page.addStyleTag({ content: `
      #app .vsidian-view-reading ::selection,
      #app .vsidian-view-reading table :is(th, td).vsidian-table-region-cell ::selection {
        background-color: rgb(0, 104, 255);
      }
    ` })
    const ordinarySelection = 'rgb(0, 104, 255)'
    const selectionBg = locator => locator.evaluate(el => getComputedStyle(el, '::selection').backgroundColor)
    const strong = cells.nth(1).locator('strong')
    const paragraph = reading.getByText('后文', { exact: true })
    assert.equal(await selectionBg(strong), ordinarySelection)
    const colors = () => cells.evaluateAll(nodes => nodes.map(node => getComputedStyle(node).backgroundColor))
    const base = await colors()
    const center = async index => {
      const { x, y, width, height } = await cells.nth(index).boundingBox()
      return [x + width / 2, y + height / 2]
    }
    const dragRegion = async () => {
      const from = await center(4)
      const to = await center(0)
      await page.mouse.move(...from)
      await page.mouse.down()
      await page.mouse.move(...to, { steps: 8 })
    }
    await dragRegion()
    const during = await colors()
    assert.deepEqual(during.flatMap((color, index) => color === base[index] ? [] : [index]),
      [0, 1, 3, 4], '逆向跨格拖动时，应且只应绘出 2×2 单元格背景')
    const edge = await cells.first().evaluate(cell => {
      const border = getComputedStyle(cell, '::after')
      return [border.borderTopWidth, border.borderLeftColor, border.borderRightWidth, border.borderTopLeftRadius,
        getComputedStyle(cell, '::selection').backgroundColor]
    })
    assert.deepEqual(edge, ['2px', 'rgb(40, 98, 181)', '0px', '6px', 'rgba(0, 0, 0, 0)'],
      '绘制主题色圆角外框，内侧不加粗，拖动中不叠加原生选字高亮')
    assert.equal(await selectionBg(strong), 'rgba(0, 0, 0, 0)', '行内样式不能恢复矩形内的原生高亮')
    assert.equal(await selectionBg(cells.nth(2)), 'rgba(0, 0, 0, 0)', '同表非矩形格不绘制线性选区残余')
    assert.equal(await selectionBg(paragraph), ordinarySelection, '不影响表外正文选字')
    const glyph = await strong.boundingBox()
    const clip = { x: Math.floor(glyph.x + 2), y: Math.floor(glyph.y + 1), width: 1, height: 1 }
    const draggingPixel = await page.screenshot({ clip })
    await page.mouse.up()
    assert.deepEqual(await colors(), during, '松手后保留矩形选区')
    assert.ok(draggingPixel.equals(await page.screenshot({ clip })), '拖动和松手后的文字区实绘一致')
    if (!quoted) await table.screenshot({ path: artifactPath(root, 'reading-table-region.png') })
    await page.evaluate(() => {
      document.addEventListener('copy', event => {
        window.readingTableCopy = event.clipboardData.getData('text/plain')
      }, { once: true })
    })
    await page.keyboard.press('ControlOrMeta+c')
    const copied = await page.evaluate(() => window.readingTableCopy)
    assert.deepEqual(await page.evaluate(text => window.readCopiedTable(text), copied), {
      rows: [['第一列文字', '第二列文字 a|b'], ['x|y + m\\|n + p\\\\|q', '']],
      code: ['x|y', 'm\\|n', 'p\\\\|q'],
    }, '阅读剪贴板经生产解析回读，行内代码的竖线与原有反斜杠不变，普通转义仍在同一格')
    assert.equal(copied,
      '| 第一列文字 | **第二列文字** a\\|b |\n| --- | --- |\n| `x|y` + ``m\\|n`` + `p\\\\|q` |  |',
      '复制只取矩形格区，保留空格、内联 Markdown 和管道转义')

    await setMode('live')
    await setMode('reading')
    await reading.evaluate(el => { el.scrollTop = 0 })
    await table.waitFor()
    assert.deepEqual(await colors(), base, '选区不跨模式保留')
    assert.equal(await selectionBg(strong), ordinarySelection, '切回阅读时应恢复原生选字色')

    if (!quoted) {
      // 先跨格，再拖回起点格；原生选字应接着同一次按下的位置。
      const [start, end] = await cells.first().evaluate(cell => [1, 4].map(offset => {
        const range = document.createRange()
        range.setStart(cell.firstChild, offset)
        range.collapse(true)
        const rect = range.getBoundingClientRect()
        return [rect.left, rect.top + rect.height / 2]
      }))
      const otherCell = await center(4)
      await page.mouse.move(...start)
      await page.mouse.down()
      await page.mouse.move(...otherCell, { steps: 4 })
      await page.mouse.move(...end, { steps: 4 })
      assert.deepEqual(await colors(), base, '拖回起点格撤去矩形')
      assert.equal(await page.evaluate(() => getSelection().toString()), '一列文', '格内仍保留原生选字')
      assert.equal(await selectionBg(cells.first()), ordinarySelection, '拖回起点格应即时恢复原生选字色')
      await page.mouse.move(...otherCell, { steps: 4 })
      const after = await paragraph.boundingBox()
      await page.mouse.move(after.x + 10, after.y + after.height / 2, { steps: 4 })
      await page.mouse.up()
      assert.deepEqual(await colors(), base, '拖出表格时交回普通文本选择')
      assert.match(await page.evaluate(() => getSelection().toString()), /下方未选/)

      await paragraph.click()
      await dragRegion()
      await page.mouse.up()
      assert.deepEqual(await colors(), during, '滚动前存在矩形选区')
      await reading.evaluate(el => { el.scrollTop = el.scrollHeight })
      await table.waitFor({ state: 'detached' })
      await reading.evaluate(el => { el.scrollTop = 0 })
      await table.waitFor()
      assert.deepEqual(await colors(), base, '离屏回收再挂载时不复活旧选区')
      assert.equal(await selectionBg(strong), ordinarySelection, '离屏回收也会撤销原生选字抑制')
    }

    assert.equal(await page.evaluate(() => window.readEditor().text), source, '选取与复制均不改写源文')
    passed++
    console.log(`[引用表格绘制][PASS] 阅读态矩形选区（${quoted ? '引用内列表' : '顶层'}）`)
  } catch (error) {
    failures.push(error)
    console.error(`[引用表格绘制][FAIL] 阅读态矩形选区: ${error.message}`)
  } finally { await page.close() }
}
// 阅读态复制必须取浏览器里实际选中的格，不能用另一套表格语法反推列号。
for (const [name, source, row, from, to, expected, link] of [
  ['含竖线注释', '前<!-- 多行\n注释 -->文\n\n| A | B | C |\n| --- | :---: | --- |\n| x | <!-- note | hidden --> **shown** | end |',
    1, 1, 2, '| <!-- note \\| hidden --> **shown** | end |\n| --- | --- |'],
  ['列表中的引用表头', '- > | a | b | c |\n  > | --- | --- | --- |\n  > | data | k | tail |',
    0, 1, 2, '| b | c |\n| --- | --- |'],
  ['紧贴管道的两个反斜杠', '| A | B | C |\n| --- | --- | --- |\n| first \\\\| pipe | shown | end |',
    1, 0, 2, '| first \\| pipe | shown | end |\n| --- | --- | --- |'],
  ['从链接文字起拖', '| A | B | C |\n| --- | --- | --- |\n| [clickable link](https://example.com/foo) | shown | end |',
    1, 0, 1, '| [clickable link](https://example.com/foo) | shown |\n| --- | --- |', true],
]) {
  const page = await browser.newPage(link ? { viewport: { width: 700, height: 520 } } : {})
  try {
    await page.setContent('<div id="app"></div>')
    await page.addStyleTag({ path: bundle.replace(/\.js$/, '.css') })
    await page.addScriptTag({ path: bundle })
    await page.evaluate(text => {
      window.initTable(text)
      window.controller.handleHostMessage({ kind: 'view.mode.set', mode: 'reading' })
      document.addEventListener('copy', event => {
        window.readingTableCopy = event.clipboardData.getData('text/plain')
      })
    }, source)
    const rowEl = page.locator('.vsidian-view-reading table tr').nth(row)
    const cells = rowEl.locator('th, td')
    const start = await (link ? cells.nth(from).locator('a') : cells.nth(from)).boundingBox()
    const end = await cells.nth(to).boundingBox()
    await page.mouse.move(start.x + start.width / 2, start.y + start.height / 2)
    await page.mouse.down()
    await page.mouse.move(end.x + end.width / 2, end.y + end.height / 2, { steps: 10 })
    await page.mouse.up()
    const tinted = await cells.evaluateAll(nodes => nodes.filter(cell =>
      cell.classList.contains('vsidian-table-region-cell') && getComputedStyle(cell).backgroundColor !== 'rgba(0, 0, 0, 0)').length)
    assert.equal(tinted, to - from + 1, `${name}：拖选的格应实际绘制背景`)
    await page.keyboard.press('ControlOrMeta+c')
    assert.equal(await page.evaluate(() => window.readingTableCopy), expected, `${name}：复制应只包含所选格原文`)
    passed++
    console.log(`[引用表格绘制][PASS] 阅读选区：${name}`)
  } catch (error) {
    failures.push(error)
    console.error(`[引用表格绘制][FAIL] 阅读选区 ${name}：${error.message}`)
  } finally { await page.close() }
}
// ---- #296 二轮真机反馈：拖选蒙版与边界导航（真实键盘/鼠标） ----
{
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  try {
    await page.setContent('<div id="app"></div>')
    await page.addStyleTag({ path: bundle.replace(/\.js$/, '.css') })
    await page.addScriptTag({ path: bundle })
    const source = '前文\n\n> | 甲 | 乙 |\n> | --- | --- |\n> | 丙 | 丁 |\n\n后文'
    await page.evaluate((text) => window.initTable(text), source)
    await page.evaluate(() => new Promise(resolve =>
      requestAnimationFrame(() => requestAnimationFrame(resolve))))
    const read = () => page.evaluate(() => ({ ...window.readEditor(),
      region: document.querySelectorAll('.vsidian-table-region-cell').length }))
    // 1) 跨格拖选：引用表格 2×2 蒙版四格齐备（region 判等行首口径——
    //    修复前蒙版类永不并入、选区折叠钉死在锚格）
    const a = await page.locator('.vsidian-table-grid-row').nth(0)
      .locator('.vsidian-table-grid-cell').nth(0).boundingBox()
    const b = await page.locator('.vsidian-table-grid-row').nth(1)
      .locator('.vsidian-table-grid-cell').nth(1).boundingBox()
    await page.mouse.move(a.x + 14, a.y + a.height / 2)
    await page.mouse.down()
    await page.mouse.move(b.x + b.width - 14, b.y + b.height / 2, { steps: 6 })
    await page.mouse.up()
    const afterDrag = await read()
    assert.equal(afterDrag.region, 4,
      `引用表格跨格拖选须建立 2×2 蒙版: ${JSON.stringify(afterDrag)}`)
    await page.mouse.click(10, 300)
    // 2) 边界出格：首格最左连按 Left 直达表格上一行（此前吞键卡死）
    const cell0 = page.locator('.vsidian-table-grid-row').nth(0)
      .locator('.vsidian-table-grid-cell').nth(0)
    await cell0.click()
    await page.keyboard.press('Home')
    await page.keyboard.press('ArrowLeft')
    assert.ok(await page.locator('.cm-editor').evaluate(el => el.classList.contains('vsidian-table-boundary-active')))
    await page.keyboard.press('ArrowLeft')
    const afterLeft = await read()
    assert(afterLeft.head <= source.indexOf('\n\n> | 甲') + 1,
      `首格最左 Left 应跳出表格到上一行（空行行尾）: ${JSON.stringify(afterLeft)}`)
    // 3) 边界入格：空行行尾 Right 直达首格内容（跳过隐藏前缀与管道）
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('ArrowRight')
    const afterRight = await read()
    assert.equal(afterRight.head, source.indexOf('甲'),
      `表格上方空行行尾 Right 应直达首格内容「甲」: ${JSON.stringify(afterRight)}`)
    // 4) 末格最右 Right 跳出、下方空行行首 Left 回末格内容尾
    const cellLast = page.locator('.vsidian-table-grid-row').nth(1)
      .locator('.vsidian-table-grid-cell').nth(1)
    await cellLast.click()
    await page.keyboard.press('End')
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('ArrowRight')
    const afterExit = await read()
    assert.equal(afterExit.head, source.indexOf('后文') - 1,
      `末格最右 Right 应跳出表格到下一行行首: ${JSON.stringify(afterExit)}`)
    await page.keyboard.press('ArrowLeft')
    await page.keyboard.press('ArrowLeft')
    const backIn = await read()
    assert.equal(backIn.head, source.indexOf('丁') + 1,
      `下方空行行首 Left 应直达末格内容尾「丁」后: ${JSON.stringify(backIn)}`)
    // #552/#666：Home 的浏览器默认动作与 keyup 之间发生度量重配时，
    // 仍须保留原生落点；否则下一次 Left 只退到格首，边界类不会出现。
    await cell0.click()
    await page.keyboard.down('Home')
    await page.evaluate(() => window.refreshTableLayout())
    await page.keyboard.up('Home')
    await page.keyboard.press('ArrowLeft')
    assert.ok(await page.locator('.cm-editor').evaluate(el => el.classList.contains('vsidian-table-boundary-active')),
      'Home 期间度量重配后，Left 仍须进入引用表格前边沿')
    assert.equal((await read()).text, source, '引用表格导航及度量重配不得写回源文')
    assert.deepEqual(errors, [], `导航场景页面异常: ${JSON.stringify(errors)}`)
    passed++
    console.log('[引用表格绘制][PASS] 边界导航与拖选蒙版（二轮）')
  } catch (error) {
    failures.push(error)
    console.error(`[引用表格绘制][FAIL] 边界导航与拖选蒙版（二轮）: ${error.message}`)
  } finally { await page.close() }
}
// ---- #296 三轮真机反馈：拖选跨越前缀不显形 + 右键保选区 ----
{
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  try {
    await page.setContent('<div id="app"></div>')
    await page.addStyleTag({ path: bundle.replace(/\.js$/, '.css') })
    await page.addScriptTag({ path: bundle })
    const source = '前文\n\n> | 甲 | 乙 |\n> | --- | --- |\n> | 丙 | 丁 |\n\n后文'
    await page.evaluate((text) => window.initTable(text), source)
    await page.evaluate(() => new Promise(resolve =>
      requestAnimationFrame(() => requestAnimationFrame(resolve))))
    const read = () => page.evaluate(() => window.readEditor())
    // 1) 格内起点拖选跨格：前缀保持隐藏——视觉口径断言（用户看到的）：
    //    修复前选区区间覆盖前缀触发 QuoteMark 隐藏退场，`>` 进入可见文本
    //    （「引用块符号纳入选区」）；修复后端点语义，`>` 保持被 replace
    //    隐藏。field 层前缀 mark 齐备作伴证（DOM 中该 mark 被 QuoteMark
    //    replace 优先占位，不直接出现在 DOM——断言不查 DOM 存在性）
    const a = await page.locator('.vsidian-table-grid-row').nth(0)
      .locator('.vsidian-table-grid-cell').nth(0).boundingBox()
    const b = await page.locator('.vsidian-table-grid-row').nth(1)
      .locator('.vsidian-table-grid-cell').nth(1).boundingBox()
    await page.mouse.move(a.x + 14, a.y + a.height / 2)
    await page.mouse.down()
    await page.mouse.move(b.x + b.width - 14, b.y + b.height / 2, { steps: 6 })
    await page.mouse.up()
    const afterDrag = await page.evaluate(() => ({
      visibleQuote: [...document.querySelectorAll('.cm-content .vsidian-table-grid-row')]
        .some((row) => row.textContent.includes('>')),
      region: document.querySelectorAll('.vsidian-table-region-cell').length,
      prefixMarks: window.probePrefixMarks(),
    }))
    assert.equal(afterDrag.visibleQuote, false,
      `拖选跨格后引用前缀 > 不得进入可见文本（纳入选区观感）: ${JSON.stringify(afterDrag)}`)
    assert.equal(afterDrag.region, 4, `跨格拖选须建立 2×2 矩形蒙版: ${JSON.stringify(afterDrag)}`)
    assert.equal(afterDrag.prefixMarks, 2,
      `field 层前缀 mark 须齐备 2 条: ${JSON.stringify(afterDrag)}`)
    // 2) 右键落在选区内：蒙版与选区保持——修复前两条链路：右键 mousedown
    //    的 Chrome 默认行为 caret 跳移（蒙版态选区折叠在锚格，guard 按
    //    蒙版表格行区间保）；右键菜单夺焦（focusMenuDom）触发
    //    tableRegionSelection.onBlur 清矩形蒙版（「选中单元格后右键失焦
    //    选区」的字面机制——onBlur 菜单豁免保）
    const before = await read()
    await page.mouse.down({ button: 'right' })
    await page.mouse.up({ button: 'right' })
    const after = await read()
    assert.equal(after.ranges, before.ranges,
      `右键在选区内须保持选区形态（range 数不 collapse）: 前 ${JSON.stringify(before)} 后 ${JSON.stringify(after)}`)
    assert.equal(await page.evaluate(() =>
      document.querySelectorAll('.vsidian-table-region-cell').length), 4,
      '右键打开菜单后矩形蒙版须保持（菜单夺焦不清选区）')
    await page.keyboard.press('Escape')
    await page.evaluate(() => new Promise(resolve =>
      requestAnimationFrame(() => requestAnimationFrame(resolve))))
    // 菜单关闭（Esc）后蒙版仍在——还焦不清
    assert.equal(await page.evaluate(() =>
      document.querySelectorAll('.vsidian-table-region-cell').length), 4,
      '菜单关闭后矩形蒙版须保持')
    assert.deepEqual(errors, [], `三轮场景页面异常: ${JSON.stringify(errors)}`)
    passed++
    console.log('[引用表格绘制][PASS] 拖选前缀保持隐藏与右键保选区（三轮）')
  } catch (error) {
    failures.push(error)
    console.error(`[引用表格绘制][FAIL] 拖选前缀保持隐藏与右键保选区（三轮）: ${error.message}`)
  } finally { await page.close() }
}
// ---- #296 六轮真机反馈：拖拽把手交换列后前缀不显形、光标留在格内容 ----
{
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  try {
    await page.setContent('<div id="app"></div>')
    await page.addStyleTag({ path: bundle.replace(/\.js$/, '.css') })
    await page.addScriptTag({ path: bundle })
    const source = '前文\n\n> | 甲 | 乙 |\n> | --- | --- |\n> | 丙 | 丁 |\n\n后文'
    await page.evaluate((text) => window.initTable(text), source)
    await page.evaluate(() => new Promise(resolve =>
      requestAnimationFrame(() => requestAnimationFrame(resolve))))
    // 光标先落入首格内容（用户点击格内，再抓把手拖列）
    const cellA = await page.locator('.vsidian-table-grid-row').nth(0)
      .locator('.vsidian-table-grid-cell').nth(0).boundingBox()
    await page.mouse.click(cellA.x + 14, cellA.y + cellA.height / 2)
    // 列 0 把手拖到列 1 右半（slot=2，交换列 0/1）——修复前 dispatch 不带
    // selection，CM6 默认映射把格内光标归到替换区间左端（前缀区端点），
    // 前缀显形、网格破裂（真机报障形态）
    const handle = await page.locator('.vsidian-table-column-handle').nth(0).boundingBox()
    const cellB = await page.locator('.vsidian-table-grid-row').nth(0)
      .locator('.vsidian-table-grid-cell').nth(1).boundingBox()
    await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2)
    await page.mouse.down()
    await page.mouse.move(cellB.x + cellB.width * 0.75, cellB.y + cellB.height / 2, { steps: 8 })
    await page.mouse.up()
    await page.evaluate(() => new Promise(resolve =>
      requestAnimationFrame(() => requestAnimationFrame(resolve))))
    const after = await page.evaluate(() => ({
      ...window.readEditor(),
      visibleQuote: [...document.querySelectorAll('.cm-content .vsidian-table-grid-row')]
        .some((row) => row.textContent.includes('>')),
    }))
    assert(after.text.includes('> | 乙 | 甲 |'),
      `拖拽须完成列交换（表头乙甲）: ${JSON.stringify(after.text)}`)
    assert.equal(after.visibleQuote, false,
      `拖拽交换列后引用前缀 > 不得显形（光标落前缀区即破裂）: ${JSON.stringify(after)}`)
    const lineFrom = after.text.indexOf('> | 乙 | 甲 |')
    assert(after.head > lineFrom + 2 && after.head <= lineFrom + 15,
      `光标须留在交换后行内容区（不落 "> " 前缀闭区间）: ${JSON.stringify(after)}`)
    assert.deepEqual(errors, [], `六轮场景页面异常: ${JSON.stringify(errors)}`)
    passed++
    console.log('[引用表格绘制][PASS] 拖拽交换列后前缀保持隐藏（六轮）')
  } catch (error) {
    failures.push(error)
    console.error(`[引用表格绘制][FAIL] 拖拽交换列后前缀保持隐藏（六轮）: ${error.message}`)
  } finally { await page.close() }
}
try {
  for (const [name, source, expect] of scenarios) {
    const page = await browser.newPage()
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    try {
      await page.setContent('<div id="app"></div>')
      await page.addStyleTag({ path: bundle.replace(/\.js$/, '.css') })
      await page.addScriptTag({ path: bundle })
      await page.evaluate((text) => window.initTable(text), source)
      await page.evaluate(() => new Promise(resolve =>
        requestAnimationFrame(() => requestAnimationFrame(resolve))))
      const paint = await page.evaluate(() => {
        const rows = [...document.querySelectorAll('.cm-content .vsidian-table-grid-row')]
        return rows.map((row) => ({
          cls: row.className,
          rect: row.getBoundingClientRect().toJSON(),
          shadow: getComputedStyle(row).boxShadow,
          padding: getComputedStyle(row).paddingLeft,
          display: getComputedStyle(row).display,
          cells: [...row.querySelectorAll(':scope > .vsidian-table-grid-cell')].map((c) => ({
            text: c.textContent.trim(),
            box: c.getBoundingClientRect().toJSON(),
          })),
        }))
      })
      const dataRows = paint.filter((row) => row.cells.length > 0)
      assert(dataRows.length >= 2, `${name}: 可见网格行应有表头与数据行，实际 ${dataRows.length}`)
      // 1) 同一行内所有格子落在同一水平带（±1px），且按 x 递增排列——
      //    前缀占位会把格子挤 wrap 到第二排（真机断裂形态）
      for (const row of dataRows) {
        const tops = row.cells.map((c) => c.box.y)
        assert(Math.max(...tops) - Math.min(...tops) < 1,
          `${name}: 同行格子必须同水平带（列被挤 wrap 即断裂）: ${JSON.stringify(row.cells.map((c) => [c.text, +c.box.x.toFixed(1), +c.box.y.toFixed(1)]))}`)
        const xs = row.cells.map((c) => c.box.x)
        assert(xs.every((x, i) => i === 0 || x > xs[i - 1]),
          `${name}: 同行格子必须从左到右排列: ${JSON.stringify(xs)}`)
      }
      // 2) 列序 = 源列序（首列文本 x 最小）
      const headerTexts = dataRows[0].cells.map((c) => c.text).join('|')
      assert(headerTexts === expect.headers.join('|'),
        `${name}: 表头列序须为 ${JSON.stringify(expect.headers)}，实际 ${JSON.stringify(headerTexts)}`)
      // 3) 行块垂直堆叠：各行首格 x 一致、行 y 严格递增、行高不因格 wrap 翻倍
      const firstX = dataRows.map((r) => r.cells[0].box.x)
      assert(Math.max(...firstX) - Math.min(...firstX) < 1,
        `${name}: 各行首格须左对齐（列边界跨行一致）: ${JSON.stringify(firstX)}`)
      const rowYs = dataRows.map((r) => r.rect.y)
      assert(rowYs.every((y, i) => i === 0 || y > rowYs[i - 1]),
        `${name}: 网格行必须垂直堆叠: ${JSON.stringify(rowYs)}`)
      const rowHeights = dataRows.map((r) => r.rect.height)
      const cellH = Math.max(...dataRows[0].cells.map((c) => c.box.height))
      assert(rowHeights.every((h) => h < cellH * 1.8),
        `${name}: 行高不得因格 wrap 翻倍（应约 ${cellH.toFixed(0)}px）: ${JSON.stringify(rowHeights)}`)
      // 4) 引用竖条与内容缩进（引用表格行与普通引用行同观感）
      if (expect.quote) {
        for (const row of dataRows) {
          assert(row.cls.includes('vsidian-quote-line'), `${name}: 引用表格行须挂引用行类: ${row.cls}`)
          assert(row.cls.includes('HyperMD-quote'), `${name}: 引用表格行须保留 HyperMD-quote 兼容别名: ${row.cls}`)
          assert(row.shadow.includes('125, 126, 127') || /rgb\(/.test(row.shadow) && !row.shadow.includes('none'),
            `${name}: 引用表格行须绘制竖条（computed box-shadow）: ${row.shadow}`)
          assert(parseFloat(row.padding) > 0, `${name}: 引用表格行须保留内容缩进: ${row.padding}`)
        }
      }
      // 5) 格内文字真实可见（elementFromPoint 命中）
      const hit = await page.evaluate(() => {
        const cell = document.querySelectorAll('.cm-content .vsidian-table-grid-row .vsidian-table-grid-cell')[1]
        const box = cell.getBoundingClientRect()
        const el = document.elementFromPoint(box.x + 6, box.y + box.height / 2)
        return el?.textContent.trim() ?? ''
      })
      assert(hit.length > 0, `${name}: 格内文字须经 elementFromPoint 命中`)
      assert.deepEqual(errors, [], `${name}: 页面异常 ${JSON.stringify(errors)}`)
      await page.screenshot({ path: artifactPath(root, `bq-paint-${name}.png`), fullPage: true })
      passed++
      console.log(`[引用表格绘制][PASS] ${name}`)
    } catch (error) {
      failures.push(error)
      console.error(`[引用表格绘制][FAIL] ${name}: ${error.message}`)
    } finally { await page.close() }
  }
} catch { /* 逐页失败已收集到 failures，汇总统一抛出 */ }

// ---- #371 短列可读下限与字号适配（README「引用与反链」两列表冻结为 fixture）----
// 断言全部落在用户可见物：标签列实际内容宽、行折行数、横向溢出与文字
// 命中——不是 DOM 存在性或轨道串文本。字号变化经 --vsidian-content-font-size
// 注入后由 tableMetrics 探针重测驱动（touchEditor 空事务触发签名比较）。
{
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  try {
    await page.setContent('<div id="app"></div>')
    await page.addStyleTag({ path: bundle.replace(/\.js$/, '.css') })
    await page.addScriptTag({ path: bundle })
    // README「引用与反链」表的冻结形态：两列，功能列为六字短标签
    const source = [
      '前文', '',
      '| 功能 | 说明 |',
      '| --- | --- |',
      '| 悬停文档预览 | Ctrl+悬停链接预览目标：笔记显示全文、章节或块引用，浮窗内可直接编辑保存；代码等文本文件按 VSCode 原生着色只读显示；PDF 分页浏览、文字可复制可缩放。 |',
      '| 跳转目标提示 | 悬停链接不弹预览浮层时，短暂停留显示目标路径与锚点的小浮标，双模式与链接面板均可用，可在设置关闭。 |',
      '| 引用自动更新 | 在 VSCode 内重命名或移动文件、文件夹与多文件时，指向它们的双链、链接与图片按新位置自动重算，一步撤销。 |',
      '', '后文',
    ].join('\n')
    await page.evaluate((text) => window.initTable(text), source)
    await page.evaluate(() => window.touchEditor())
    // 探针注入：下限从静态 48px 变为实测可读下限（三汉字内容宽 + 盒占位）
    await page.waitForFunction(() => {
      const row = document.querySelector('.cm-content .vsidian-table-grid-row')
      if (!row) return false
      const m = /min\(([\d.]+)px/.exec(row.style.getPropertyValue('--vsidian-table-col-widths') || '')
      return !!m && Number(m[1]) > 48
    }, undefined, { timeout: 5000 })
    const read = () => page.evaluate(() => {
      const rows = [...document.querySelectorAll('.cm-content .vsidian-table-grid-row')]
      const probe = document.querySelector('.vsidian-table-metrics-probe')
      const plan = rows[0]?.style.getPropertyValue('--vsidian-table-col-widths') || ''
      const minPx = Number(/min\(([\d.]+)px/.exec(plan)?.[1] ?? 0)
      const fontSize = parseFloat(getComputedStyle(rows[0]).fontSize)
      const firstCellOf = (r) => r.querySelector(':scope > .vsidian-table-grid-cell')
      const cellStyle = getComputedStyle(firstCellOf(rows[1]))
      const cellPad = parseFloat(cellStyle.paddingLeft) + parseFloat(cellStyle.paddingRight) +
        parseFloat(cellStyle.borderLeftWidth) + parseFloat(cellStyle.borderRightWidth)
      const lineHeightRaw = getComputedStyle(rows[1]).lineHeight
      const singleLineH = lineHeightRaw === 'normal' ? fontSize * 1.5 : parseFloat(lineHeightRaw)
      // 格高会被 grid stretch 拉到行高（说明列更高时）——折行数观测用
      // 文字 Range 的实际渲染高度（用户看到的文字块）
      const labelRange = document.createRange()
      labelRange.selectNodeContents(firstCellOf(rows[1]))
      const labelTextH = labelRange.getBoundingClientRect().height
      return {
        plan, minPx, fontSize, rowCount: rows.length,
        probeHidden: probe ? getComputedStyle(probe).visibility === 'hidden' : false,
        headerHeight: firstCellOf(rows[0]).getBoundingClientRect().height,
        labelBox: firstCellOf(rows[1]).getBoundingClientRect().toJSON(),
        labelTextH, cellPad, singleLineH,
      }
    })
    // 1) 默认字号：探针隐藏；六字标签列内容宽 ≥ 约三汉字；折两行而非逐字竖排
    const base = await read()
    assert(base.rowCount >= 4, `#371 应有表头与数据行网格: ${base.rowCount}`)
    assert(base.probeHidden, '#371 度量探针必须隐藏（不参与可见呈现）')
    assert(base.minPx > 48, `#371 探针注入后下限应大于 48px 静态值: ${base.minPx}`)
    const baseContent = base.labelBox.width - base.cellPad
    assert(baseContent >= base.fontSize * 2.6,
      `#371 六字标签列内容宽应≥约三汉字: ${baseContent.toFixed(1)}px vs 字号 ${base.fontSize}px`)
    assert(base.labelTextH < base.singleLineH * 3,
      `#371 六字标签应折两行而非逐字竖排: 文字高 ${base.labelTextH.toFixed(1)} vs 单行 ${base.singleLineH.toFixed(1)}`)
    assert(base.headerHeight < base.singleLineH * 1.8, '#371 表头「功能」应保持单行')
    // 2) 字号增大（24px）：探针重测驱动下限变大，标签仍不竖排
    await page.evaluate(() => document.getElementById('app').style.setProperty('--vsidian-content-font-size', '24px'))
    await page.evaluate(() => window.touchEditor())
    await page.waitForFunction((prevMin) => {
      const row = document.querySelector('.cm-content .vsidian-table-grid-row')
      if (!row) return false
      const m = /min\(([\d.]+)px/.exec(row.style.getPropertyValue('--vsidian-table-col-widths') || '')
      return !!m && Number(m[1]) > prevMin
    }, base.minPx, { timeout: 5000 })
    const big = await read()
    assert(big.fontSize >= 23, `#371 24px 注入应生效: ${big.fontSize}`)
    assert(big.minPx > base.minPx, `#371 字号变大下限应变大: ${big.minPx} vs ${base.minPx}`)
    const bigContent = big.labelBox.width - big.cellPad
    assert(bigContent >= big.fontSize * 2.6,
      `#371 大字号下标签列内容宽仍≥约三汉字: ${bigContent.toFixed(1)}px`)
    assert(big.labelTextH < big.singleLineH * 3,
      `#371 大字号下标签仍折两行非竖排: 文字高 ${big.labelTextH.toFixed(1)} vs ${big.singleLineH.toFixed(1)}`)
    // 3) 窄容器（下限放不下）：列宽总和不超网格；恢复宽后可读下限重新生效
    await page.setViewportSize({ width: 360, height: 800 })
    await page.evaluate(() => new Promise((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(resolve))))
    const narrow = await page.evaluate(() => {
      const row = document.querySelector('.cm-content .vsidian-table-grid-row')
      return { scroll: row.scrollWidth, client: row.clientWidth }
    })
    assert(narrow.scroll <= narrow.client + 1,
      `#371 窄容器列宽总和不超网格: scroll ${narrow.scroll} vs client ${narrow.client}`)
    await page.setViewportSize({ width: 1280, height: 800 })
    await page.evaluate(() => window.touchEditor())
    await page.waitForFunction((expectMin) => {
      const row = document.querySelector('.cm-content .vsidian-table-grid-row')
      if (!row) return false
      const m = /min\(([\d.]+)px/.exec(row.style.getPropertyValue('--vsidian-table-col-widths') || '')
      return !!m && Number(m[1]) >= expectMin
    }, big.minPx, { timeout: 5000 })
    const restored = await read()
    const restoredContent = restored.labelBox.width - restored.cellPad
    assert(restoredContent >= restored.fontSize * 2.6,
      `#371 容器恢复宽后可读下限重新生效: ${restoredContent.toFixed(1)}px`)
    // 可见文字不裁切：elementFromPoint 命中标签文字
    const hit = await page.evaluate(() => {
      const cell = document.querySelectorAll('.cm-content .vsidian-table-grid-row')[1]
        .querySelector(':scope > .vsidian-table-grid-cell')
      const box = cell.getBoundingClientRect()
      const el = document.elementFromPoint(box.x + 6, box.y + box.height / 2)
      return el?.textContent.trim() ?? ''
    })
    assert(hit.includes('悬停'), `#371 标签文字必须可见命中: ${hit.slice(0, 20)}`)
    assert.deepEqual(errors, [], `#371 页面异常: ${JSON.stringify(errors)}`)
    await page.screenshot({ path: artifactPath(root, 'bq-paint-371-readability.png'), fullPage: true })
    passed++
    console.log('[引用表格绘制][PASS] #371 短列可读下限与字号适配（README 引用与反链 fixture）')
  } catch (error) {
    failures.push(error)
    console.error(`[引用表格绘制][FAIL] #371 短列可读下限与字号适配: ${error.message}`)
  } finally { await page.close() }
}

// ---- #372 离开编辑后的整表高度优化（README「引用与反链」冻结样例） ----
// 断言落在用户可见物：引用内两列表退出编辑后可见总高度（首末网格行 bbox
// 高差）低于轻量基线；短列内容宽不破 T01 下限；轨道总宽不超行区净宽
// （引用缩进扣除后的可用宽口径）。
{
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  try {
    await page.setContent('<div id="app"></div>')
    await page.addStyleTag({ path: bundle.replace(/\.js$/, '.css') })
    await page.addScriptTag({ path: bundle })
    const source = [
      '前文', '',
      '| 功能 | 说明 |',
      '| --- | --- |',
      '| 悬停文档预览 | Ctrl+悬停链接预览目标：笔记显示全文与章节或块引用，浮窗内可直接编辑保存；代码等文本文件按 VSCode 原生着色只读显示；PDF 分页浏览、文字可复制可缩放。 |',
      '| 跳转目标提示 | 悬停链接不弹预览浮层时，短暂停留显示目标路径与锚点的小浮标，双模式与链接面板均可用，可在设置关闭。 |',
      '| 引用自动更新 | 在 VSCode 内重命名或移动文件、文件夹与多文件时，指向它们的双链、链接与图片按新位置自动重算，一步撤销。 |',
      '', '后文',
    ].map(line => line.startsWith('|') ? `> ${line}` : line).join('\n')
    // 已发布 v1.0.0 的格选择器片段，在真实引用行布局下继续生效。
    await page.addStyleTag({ content: '.vsidian-table-grid-cell { padding: 2px 8px !important; }' })
    await page.evaluate((text) => window.initTable(text), source)
    await page.waitForFunction(() => window.tableMetricsReady().availablePx > 0, undefined, { timeout: 5000 })
    // 引用表初次挂载也须进入优化扫描，不能靠后续进出表才补救。
    await page.waitForFunction(() => window.tableOptimizeStats().searches >= 1, undefined, { timeout: 5000 })
    assert.equal(await page.evaluate(() => window.readEditor().text), source,
      '初次引用表优化不得写回源文')
    assert.equal(await page.locator('.vsidian-table-grid-cell').first()
      .evaluate(el => getComputedStyle(el).paddingLeft), '8px', '旧格选择器片段应实际生效')
    // 进表（活动态）+ 净零编辑：列宽回到轻量基线，作为对照高度
    const cellPos = await page.evaluate(() => {
      const rows = [...document.querySelectorAll('.cm-content .vsidian-table-grid-row')]
      return rows.length ? window.readEditor().text.indexOf('悬停文档预览') + 2 : -1
    })
    await page.evaluate((pos) => window.moveCaret(pos), cellPos)
    // 净非零编辑：内容指纹区别于挂载扫描（否则同版本去重会拦截退出触发）
    await page.evaluate(() => {
      const view = window.controller.getView()
      const pos = view.state.selection.main.head
      view.dispatch({ changes: { from: pos, insert: 'x' }, selection: { anchor: pos + 1 } })
    })
    await page.waitForTimeout(60)
    const read = () => page.evaluate(() => {
      const rows = [...document.querySelectorAll('.cm-content .vsidian-table-grid-row')]
      const first = rows[0].getBoundingClientRect()
      const last = rows[rows.length - 1].getBoundingClientRect()
      const labelBox = rows[1].querySelector(':scope > .vsidian-table-grid-cell').getBoundingClientRect()
      const tracks = getComputedStyle(rows[0]).gridTemplateColumns.split(' ').map(Number.parseFloat)
      const rowArea = rows[0].getBoundingClientRect().width - parseFloat(getComputedStyle(rows[0]).paddingLeft)
      return {
        height: last.bottom - first.top,
        rowCount: rows.length,
        plan: rows[0].style.getPropertyValue('--vsidian-table-col-widths'),
        labelWidth: labelBox.width,
        tracksSum: tracks.reduce((s, v) => s + v, 0),
        rowArea,
      }
    })
    const stats0 = await page.evaluate(() => window.tableOptimizeStats())
    const h0 = await read()
    assert(h0.rowCount >= 4, `#372 引用样例应有表头与数据行网格: ${h0.rowCount}`)
    // 退出整表：光标移到表前正文——恰好一次完整优化（searches 必然计数；
    // 发布与否取决于优化结论：模板与现状相同时合法保留基线、publishes 不增）
    await page.evaluate(() => window.moveCaret(0))
    await page.waitForFunction((n) => window.tableOptimizeStats().searches === n, stats0.searches + 1,
      { timeout: 5000 })
    await page.waitForTimeout(80)
    const after = await page.evaluate(() => ({ ...window.tableOptimizeStats(),
      text: window.readEditor().text }))
    assert.equal(after.searches - stats0.searches, 1, '#372 退出后恰好一次完整搜索')
    const mutated = source.slice(0, cellPos) + 'x' + source.slice(cellPos)
    assert.equal(after.text, mutated, '#372 布局变更不得改源文（仅保留表内净编辑）')
    const h1 = await read()
    // README 冻结样例的契约是「不劣于轻量基线」（完整优化在同模型下不得
    // 返回更差方案）：内容冻结自真实 README，字体度量边缘下改进可能不跨
    // 折行阈值（CI Linux 实证换模板等高）；严格改进由 #373 设计样例钉住。
    assert(h1.height <= h0.height + 1,
      `#372 优化后可见总高度不得高于轻量基线: ${h1.height.toFixed(1)} vs ${h0.height.toFixed(1)}`)
    assert(h1.labelWidth >= h0.labelWidth - 8,
      `#372 短标签列宽不得显著低于轻量基线（T01 下限约束）: ${h1.labelWidth.toFixed(1)} vs ${h0.labelWidth.toFixed(1)}`)
    assert(h1.tracksSum <= h1.rowArea + 1,
      `#372 轨道总宽不超行区净宽（引用缩进扣除）: ${h1.tracksSum.toFixed(1)} vs ${h1.rowArea.toFixed(1)}`)
    // 同版本去重：再进出一次不重复搜索
    await page.evaluate((pos) => window.moveCaret(pos), cellPos)
    await page.evaluate(() => window.moveCaret(0))
    await page.waitForTimeout(80)
    const dedup = await page.evaluate(() => window.tableOptimizeStats())
    assert.equal(dedup.searches, stats0.searches + 1, '#372 同版本再次进出不得重复搜索')
    assert.deepEqual(errors, [], `#372 页面异常: ${JSON.stringify(errors)}`)
    await page.screenshot({ path: artifactPath(root, 'bq-paint-372-height-optimize.png'), fullPage: true })
    passed++
    console.log('[引用表格绘制][PASS] #372 离开编辑后的整表高度优化（README 冻结样例）')
  } catch (error) {
    failures.push(error)
    console.error(`[引用表格绘制][FAIL] #372 整表高度优化: ${error.message}`)
  } finally { await page.close() }
}
// 表首编辑触发增量重建时，不能把已优化的轨道退回轻量模板。
{
  const page = await browser.newPage()
  try {
    await page.setContent('<div id="app"></div>')
    await page.addStyleTag({ path: bundle.replace(/\.js$/, '.css') })
    await page.addStyleTag({ content: '.vsidian-table-grid-row { width: 340px !important; }' })
    await page.addScriptTag({ path: bundle })
    const source = [
      '前文', '', '| 功能 | 说明 |', '| --- | --- |',
      `| ${'汉'.repeat(44)} | ${'汉'.repeat(5)} |`, `| 汉 | ${'汉'.repeat(8)} |`, '', '后文',
    ].join('\n')
    await page.evaluate(text => window.initTable(text), source)
    await page.waitForFunction(() => window.tableOptimizeStats().publishes > 0, undefined, { timeout: 5000 })
    const gridPaint = () => page.locator('.vsidian-table-grid-row').evaluateAll(rows => rows.map(row => ({
      tracks: getComputedStyle(row).gridTemplateColumns.split(' ').map(Number.parseFloat),
      cells: [...row.querySelectorAll(':scope > .vsidian-table-grid-cell')].map(cell => {
        const { left, top, width, height } = cell.getBoundingClientRect()
        return { left, top, width, visible: height > 0 && getComputedStyle(cell).visibility === 'visible' }
      }),
    })))
    const optimized = await gridPaint()
    const checkPaint = (paint, step) => {
      assert.equal(paint.length, 3, step + '：应绘制表头和两条数据行')
      for (const { tracks, cells } of paint) {
        assert.equal(tracks.length, 2, step + '：应绘制两列轨道')
        assert.equal(cells.length, 2, step + '：应绘制两个格盒')
        for (const [col, box] of cells.entries()) {
          const original = optimized[0].cells[col]
          assert(box.visible && box.width > 0 && Math.abs(box.top - cells[0].top) < 0.5 &&
            Math.abs(box.width - tracks[col]) < 0.5 && Math.abs(box.width - original.width) < 0.5 &&
            Math.abs(box.left - original.left) < 0.5,
          `${step}：格盒须与优化轨道和表头同列对齐: ${JSON.stringify({ paint, optimized })}`)
        }
      }
    }
    checkPaint(optimized, '优化后')
    for (const [anchor, insert, step] of [['| 功能', '\n', '表首插入换行后'], ['前文', '追加', '表外编辑后']]) {
      await page.evaluate(({ anchor, insert }) => {
        const view = window.controller.getView()
        const from = view.state.doc.toString().indexOf(anchor)
        view.dispatch({ changes: { from, insert } })
      }, { anchor, insert })
      await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
      checkPaint(await gridPaint(), step)
    }
    await page.screenshot({ path: artifactPath(root, 'live-table-cache-migration.png') })
    passed++
    console.log('[绘制层][PASS] Live 表首与表外编辑后，各行格盒沿用优化轨道并逐列对齐')
  } catch (error) {
    failures.push(error)
    console.error(`[绘制层][FAIL] Live 表格身份迁移: ${error.message}`)
  } finally { await page.close() }
}

// ---- #373 多列表格高度优化（引用内三列：缩进口径 + 窄容器边界） ----
// 断言落在用户可见物：引用内三列表退出编辑后可见总高度下降；轨道总宽不
// 超引用行净宽（缩进扣除后的可用宽口径）；同行格子同水平带、列序不乱；
// 窄容器收缩后仍无 NaN/负宽、总宽不超网格，恢复后回到常规下限。
{
  const page = await browser.newPage()
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  try {
    await page.setContent('<div id="app"></div>')
    await page.addStyleTag({ path: bundle.replace(/\.js$/, '.css') })
    await page.addScriptTag({ path: bundle })
    const labels = ['悬停文档预览', '跳转目标提示', '引用自动更新', '图片粘贴插入']
    const rows = []
    for (let i = 0; i < 9; i++) {
      const label = labels[i % labels.length]
      rows.push(i % 3 === 2
        ? `> | ${label} | 短${i} | 备${i} |`
        : `> | ${label} | 第${i}段说明文字承载较长内容驱动行高，基线下短标签列被压窄逐字折行，优化后宽度回填标签列压缩整表高度。 | 备注内容第${i}条与说明列交替驱动行高。 |`)
    }
    const source = `前文

> | 功能 | 说明 | 备注 |
> | --- | --- | --- |
${rows.join('\n')}

后文`
    await page.evaluate((text) => window.initTable(text), source)
    await page.waitForFunction(() => window.tableMetricsReady().availablePx > 0, undefined, { timeout: 5000 })
    const read = () => page.evaluate(() => {
      const rowsEl = [...document.querySelectorAll('.cm-content .vsidian-table-grid-row')]
      const first = rowsEl[0].getBoundingClientRect()
      const last = rowsEl[rowsEl.length - 1].getBoundingClientRect()
      const tracks = getComputedStyle(rowsEl[0]).gridTemplateColumns.split(' ').map(Number.parseFloat)
      const rowArea = rowsEl[0].getBoundingClientRect().width - parseFloat(getComputedStyle(rowsEl[0]).paddingLeft)
      return {
        height: last.bottom - first.top,
        rowCount: rowsEl.length,
        plan: rowsEl[0].style.getPropertyValue('--vsidian-table-col-widths'),
        tracks, tracksSum: tracks.reduce((s, v) => s + v, 0), rowArea,
        bandOk: rowsEl.every((row) => {
          const boxes = [...row.querySelectorAll(':scope > .vsidian-table-grid-cell')].map((c) => c.getBoundingClientRect())
          return boxes.every((b, i) => i === 0 || b.x > boxes[i - 1].x) &&
            boxes.every((b, i) => Math.abs(b.y - boxes[0].y) < 1)
        }),
      }
    })
    // 进表（活动态）+ 净编辑：内容指纹区别于挂载扫描
    const cellPos = await page.evaluate(() => {
      const rows = [...document.querySelectorAll('.cm-content .vsidian-table-grid-row')]
      return rows.length ? window.readEditor().text.indexOf('悬停文档预览') + 2 : -1
    })
    await page.evaluate((pos) => window.moveCaret(pos), cellPos)
    await page.evaluate(() => {
      const view = window.controller.getView()
      const pos = view.state.selection.main.head
      view.dispatch({ changes: { from: pos, insert: 'x' }, selection: { anchor: pos + 1 } })
    })
    await page.waitForTimeout(60)
    const stats0 = await page.evaluate(() => window.tableOptimizeStats())
    const h0 = await read()
    assert(h0.rowCount === 10, `引用三列表应有 10 行网格（表头 + 9 数据行）: ${h0.rowCount}`)
    assert(h0.bandOk, '引用内多列基线同行格子同水平带且列序不乱')
    // 退出整表：恰好一次完整优化（searches 必然计数；发布与否取决于优化
    // 结论）。高度契约同 #372 README 样例取「不劣于」：CI Linux 字体度量
    // 下该引用样例同样量子化等高（490=490，d9349f74 同型实证）；严格下降
    // 由 tableCaret 顶层三/六列设计样例钉住（周期性全短行杠杆，CI 实证绿）
    await page.evaluate(() => window.moveCaret(0))
    await page.waitForFunction((n) => window.tableOptimizeStats().searches === n, stats0.searches + 1,
      { timeout: 5000 })
    await page.waitForTimeout(80)
    const afterStats = await page.evaluate(() => window.tableOptimizeStats())
    assert.equal(afterStats.searches - stats0.searches, 1, '#373 引用多列表退出后恰好一次完整搜索')
    const h1 = await read()
    assert(h1.height <= h0.height + 1,
      `#373 引用多列表优化后可见总高度不得高于轻量基线: ${h1.height.toFixed(1)} vs ${h0.height.toFixed(1)}`)
    assert(h1.tracksSum <= h1.rowArea + 1,
      `#373 引用多列轨道总宽不超行区净宽（引用缩进扣除）: ${h1.tracksSum.toFixed(1)} vs ${h1.rowArea.toFixed(1)}`)
    assert(h1.tracks.every((t) => Number.isFinite(t) && t > 0), `轨道宽须为正有限值: ${h1.tracks}`)
    assert(h1.bandOk, '引用内多列优化后同行格子同水平带且列序不乱')
    // 窄容器收缩：度量变化触发重扫，仍无 NaN/负宽、总宽不超网格
    await page.evaluate(() => { document.getElementById('app').style.width = '420px' })
    await page.evaluate(() => window.controller.getView().requestMeasure())
    await page.waitForTimeout(250)
    const narrow = await read()
    assert(narrow.tracks.every((t) => Number.isFinite(t) && t > 0), `窄容器轨道宽须为正有限值: ${narrow.tracks}`)
    assert(narrow.tracksSum <= narrow.rowArea + 1,
      `窄容器轨道总宽不超收缩后行区: ${narrow.tracksSum.toFixed(1)} vs ${narrow.rowArea.toFixed(1)}`)
    assert(narrow.bandOk, '窄容器同行格子同水平带且列序不乱')
    // 恢复宽容器：回到常规下限（短标签列宽回升）
    await page.evaluate(() => { document.getElementById('app').style.width = '' })
    await page.evaluate(() => window.controller.getView().requestMeasure())
    await page.waitForTimeout(250)
    const restored = await read()
    assert(restored.tracksSum <= restored.rowArea + 1, '恢复宽容器后轨道总宽不超行区')
    assert(restored.bandOk, '恢复宽容器后同行格子同水平带')
    assert.deepEqual(errors, [], `#373 页面异常 ${JSON.stringify(errors)}`)
    await page.screenshot({ path: artifactPath(root, 'bq-paint-373-multi-height-optimize.png'), fullPage: true })
    passed++
    console.log('[引用表格绘制][PASS] #373 多列高度优化（引用内三列 + 窄容器边界）')
  } catch (error) {
    failures.push(error)
    console.error(`[引用表格绘制][FAIL] #373 多列高度优化: ${error.message}`)
  } finally { await page.close() }
}

// ---- PR #731（vsidianPR731-001）：顶层表就地转入不同净宽引用容器应按表级净宽重算 ----
{
  const quotePrefix = '> '.repeat(6)
  const tableLines = [
    '| Head | Description |',
    '| --- | --- |',
    `| ${'汉'.repeat(44)} | ${'汉'.repeat(5)} |`,
    `| 汉 | ${'汉'.repeat(8)} |`,
  ]
  const topSource = ['前文', '', ...tableLines, '', '后文'].join('\n')
  const quotedSource = ['前文', '', ...tableLines.map((line) => `${quotePrefix}${line}`), '', '后文'].join('\n')
  const narrowCss = [
    '.vsidian-table-grid-row { width: 420px !important; padding-left: 0 !important; padding-right: 0 !important; }',
    '.vsidian-table-grid-row.vsidian-quote-line { width: 330px !important; padding-left: 0 !important; padding-right: 0 !important; }',
  ].join('\n')
  const sameWidthCss = [
    '.vsidian-table-grid-row { width: 420px !important; padding-left: 0 !important; padding-right: 0 !important; }',
    '.vsidian-table-grid-row.vsidian-quote-line { width: 420px !important; padding-left: 0 !important; padding-right: 0 !important; }',
  ].join('\n')
  const readPaint = (page) => page.locator('.vsidian-table-grid-row').evaluateAll((rows) => {
    const header = rows[0]
    const tracks = getComputedStyle(header).gridTemplateColumns.split(' ').map(Number.parseFloat)
    const headerRect = header.getBoundingClientRect()
    return {
      rowCount: rows.length,
      tracks,
      headerHeight: headerRect.height,
      plan: header.style.getPropertyValue('--vsidian-table-col-widths'),
    }
  })

  const coldPage = await browser.newPage()
  const editPage = await browser.newPage()
  const sameWidthPage = await browser.newPage()
  try {
    for (const [p, css, doc] of [
      [coldPage, narrowCss, quotedSource],
      [editPage, narrowCss, topSource],
      [sameWidthPage, sameWidthCss, topSource],
    ]) {
      await p.setContent('<div id="app"></div>')
      await p.addStyleTag({ path: bundle.replace(/\.js$/, '.css') })
      await p.addStyleTag({ content: css })
      await p.addScriptTag({ path: bundle })
      await p.evaluate((text) => window.initTable(text), doc)
      await p.waitForFunction(() => window.tableOptimizeStats().searches > 0, undefined, { timeout: 5000 })
      await p.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    }

    const coldPaint = await readPaint(coldPage)
    const editBeforeStats = await editPage.evaluate(() => window.tableOptimizeStats())
    await editPage.evaluate((prefix) => {
      const view = window.controller.getView()
      const start = view.state.doc.line(3).from
      view.dispatch({ selection: { anchor: start + 2 } })
      const changes = [3, 4, 5, 6].map((lineNo) => ({ from: view.state.doc.line(lineNo).from, insert: prefix }))
      view.dispatch({ changes })
    }, quotePrefix)
    await editPage.evaluate(() => window.moveCaret(0))
    await editPage.waitForFunction(
      (n) => window.tableOptimizeStats().searches === n,
      editBeforeStats.searches + 1,
      { timeout: 5000 },
    )
    await editPage.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    const editedPaint = await readPaint(editPage)
    assert.equal(editedPaint.plan, coldPaint.plan,
      `就地转 330px 引用表后模板须与冷载一致: ${JSON.stringify({ editedPaint, coldPaint })}`)
    for (let col = 0; col < coldPaint.tracks.length; col++) {
      assert(Math.abs(editedPaint.tracks[col] - coldPaint.tracks[col]) < 1,
        `就地转引用表第 ${col} 列实测轨道宽须与冷载一致: ${JSON.stringify({ editedPaint, coldPaint })}`)
    }
    assert(Math.abs(editedPaint.headerHeight - coldPaint.headerHeight) < 2,
      `就地转引用表表头高度须与冷载一致（不多折行）: ${JSON.stringify({ editedPaint, coldPaint })}`)

    // 对照：容器净宽维持 420px 不变时转引用，离表不重复搜索
    const sameBeforeStats = await sameWidthPage.evaluate(() => window.tableOptimizeStats())
    await sameWidthPage.evaluate((prefix) => {
      const view = window.controller.getView()
      const start = view.state.doc.line(3).from
      view.dispatch({ selection: { anchor: start + 2 } })
      const changes = [3, 4, 5, 6].map((lineNo) => ({ from: view.state.doc.line(lineNo).from, insert: prefix }))
      view.dispatch({ changes })
    }, quotePrefix)
    await sameWidthPage.evaluate(() => window.moveCaret(0))
    await sameWidthPage.waitForTimeout(100)
    const sameAfterStats = await sameWidthPage.evaluate(() => window.tableOptimizeStats())
    assert.equal(sameAfterStats.searches, sameBeforeStats.searches,
      `容器净宽不变时转引用不应重复搜索: ${JSON.stringify({ sameBeforeStats, sameAfterStats })}`)

    passed++
    console.log('[绘制层][PASS] PR731-001 顶层表就地转不同净宽引用容器重算对齐冷载，净宽不变零搜索')
  } catch (error) {
    failures.push(error)
    console.error(`[绘制层][FAIL] PR731-001 容器净宽变更重算: ${error.message}`)
  } finally {
    await coldPage.close()
    await editPage.close()
    await sameWidthPage.close()
  }
}

await browser.close()
if (failures.length) throw new AggregateError(failures, '引用块内表格绘制回归失败')
console.log(`[引用表格绘制] ${passed} 场景通过`)
