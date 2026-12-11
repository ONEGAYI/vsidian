// Chromium 绘制验收：用截图读真实像素，计算样式/几何与生产 view.state.paint 交叉校验。
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { artifactPath, build, chromium } from './runtime.mjs'
import { buildZhLocaleIsland } from './localeIsland.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const bundle = artifactPath(root, 'gitGutter/gitGutter.js')
await build({ entryPoints: [path.join(root, 'test/browser/gitGutterFixture.ts')],
  bundle: true, outfile: bundle, format: 'iife', loader: { '.woff2': 'file', '.svg': 'file' }, assetNames: 'assets/[name]' })
const { islandHtml } = await buildZhLocaleIsland(root)

const colors = {
  light: { bg: [255, 255, 255], fg: [32, 32, 32],
    main: [[22, 119, 71], [15, 95, 170], [184, 41, 49]], staged: [[40, 118, 30], [42, 88, 168], [156, 46, 98]] },
  dark: { bg: [30, 30, 30], fg: [237, 237, 237],
    main: [[93, 204, 128], [101, 186, 249], [247, 112, 114]], staged: [[171, 220, 94], [166, 160, 254], [255, 164, 117]] },
}
const roles = ['added', 'modified', 'deleted']
const doc = ['# Git changes', 'New text', 'Staged new text', 'Unstaged revision', 'Staged revision',
  'Deletion staged', 'Deletion unstaged', 'Both layers', 'Last line'].join('\n')
const mixed = [
  { line: 1, bar: { kind: 'modified', layer: 'unstaged' },
    deletedTop: { layer: 'unstaged', deletedCount: 2 }, deletedBottom: { layer: 'staged', deletedCount: 1 } },
  { line: 2, bar: { kind: 'added', layer: 'unstaged' } },
  { line: 3, bar: { kind: 'added', layer: 'staged' } },
  { line: 4, bar: { kind: 'modified', layer: 'unstaged' } },
  { line: 5, bar: { kind: 'modified', layer: 'staged' } },
  { line: 6, deletedBottom: { layer: 'staged', deletedCount: 2 } },
  { line: 7, deletedBottom: { layer: 'unstaged', deletedCount: 1 } },
  { line: 8, bar: { kind: 'modified', layer: 'unstaged' }, stagedBar: { kind: 'added', layer: 'staged' },
    deletedBottom: { layer: 'unstaged', deletedCount: 1 }, stagedDeletedBottom: { layer: 'staged', deletedCount: 2 } },
]
const rgba = (c) => 'rgb(' + c.join(', ') + ')'
const samePixel = (a, b, tolerance = 12) => b.every((v, i) => Math.abs(v - a[i]) <= tolerance)
const near = (a, b, label) => assert.ok(Math.abs(a - b) <= 0.35, label + ': ' + a + ' ≈ ' + b)

const browser = await chromium.launch({ headless: true, channel: process.env.VSIDIAN_TEST_BROWSER_CHANNEL || undefined })
try {
  const page = await browser.newPage({ viewport: { width: 1000, height: 800 }, deviceScaleFactor: 2 })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.setContent('<!doctype html><html lang="zh-CN"><body>' + islandHtml + '<div id="app"></div></body></html>')
  await page.addStyleTag({ path: bundle.replace(/\.js$/, '.css') })
  await page.addStyleTag({ content: [
    'html,body{margin:0;height:100%} #app{height:100vh}',
    '#app .cm-editor .cm-scroller .vsidian-fold-gutter:last-child .vsidian-fold-arrow{color:rgb(105,112,122)}',
  ].join('\n') })
  await page.addScriptTag({ path: bundle })
  const send = (method, args) => page.evaluate(([name, value]) => window.gitGutterFixture[name](value), [method, args])
  const probe = () => send('probe')
  const selectors = {
    gutter: '.vsidian-git-gutter',
    marker: '.vsidian-git-gutter-marker',
    bar: '.vsidian-git-gutter-bar',
    cap: '.vsidian-git-gutter-deletion-slot',
    deletion: '.vsidian-git-gutter-deletion',
  }
  const drawer = page.locator('.vsidian-view-live .cm-editor').first()
  const marker = (line, to = line) => drawer.locator(selectors.marker + '[data-line="' + line + '"][data-end-line="' + to + '"]')
  const shape = (line, layer, key = 'bar', edge) => {
    const inBox = edge ? marker(line).locator(selectors.cap + '[data-edge="' + edge + '"]') : marker(line)
    return inBox.locator(selectors[key] + '[data-layer="' + layer + '"]')
  }
  const apply = (lineNumbers, gitGutter) => send('settings', {
    'editor.lineNumbers': lineNumbers, 'editor.gitGutter': gitGutter, 'editor.readableLineWidth': 560,
  })
  const theme = (mode, secondary) => page.evaluate(({ mode, colors, roles, secondary }) => {
    const body = document.body
    body.classList.toggle('vscode-dark', mode === 'dark')
    body.classList.toggle('vscode-light', mode === 'light')
    const rgb = c => 'rgb(' + c.join(',') + ')'
    body.style.setProperty('--vscode-editor-background', rgb(colors.bg))
    body.style.setProperty('--vscode-editor-foreground', rgb(colors.fg))
    body.style.setProperty('--vscode-editorHoverWidget-background', rgb(colors.bg))
    body.style.setProperty('--vscode-editorHoverWidget-foreground', rgb(colors.fg))
    roles.forEach((role, i) => {
      body.style.setProperty('--vscode-editorGutter-' + role + 'Background', rgb(colors.main[i]))
      const token = '--vscode-editorGutter-' + role + 'SecondaryBackground'
      if (secondary) body.style.setProperty(token, rgb(colors.staged[i]))
      else body.style.removeProperty(token)
    })
  }, { mode, colors: colors[mode], roles, secondary })
  const box = async (locator) => {
    const rect = await locator.boundingBox()
    assert.ok(rect && rect.width > 0 && rect.height > 0, '墨迹应有非零尺寸')
    return rect
  }
  const css = (locator, prop) => locator.evaluate((el, key) => getComputedStyle(el).getPropertyValue(key), prop)

  // 从真实浏览器截图截一条墨迹，在同一 Chromium 解码 PNG（不引入图像库）。
  async function raster(locator, at = [0.4, 0.5]) {
    const b = await box(locator)
    const x = Math.floor(b.x), y = Math.floor(b.y)
    const clip = { x, y, width: Math.ceil(b.x + b.width) - x, height: Math.ceil(b.y + b.height) - y }
    const png = await page.screenshot({ clip, animations: 'disabled' })
    return page.evaluate(async ({ png, offset, area }) => {
      const img = new Image()
      img.src = 'data:image/png;base64,' + png
      await img.decode()
      const canvas = document.createElement('canvas')
      canvas.width = img.width
      canvas.height = img.height
      const ctx = canvas.getContext('2d')
      ctx.drawImage(img, 0, 0)
      const { data } = ctx.getImageData(0, 0, img.width, img.height)
      const pixel = (x, y) => Array.from(data.slice(4 * (y * img.width + x), 4 * (y * img.width + x) + 3))
      const pixels = []
      const scale = img.width / area.width
      for (let py = 0; py < img.height; py++) for (let px = 0; px < img.width; px++) pixels.push(pixel(px, py))
      return { pixels, sample: pixel(Math.floor(offset.x * scale), Math.floor(offset.y * scale)) }
    }, { png: png.toString('base64'), area: clip, offset: { x: b.x - x + b.width * at[0], y: b.y - y + b.height * at[1] } })
  }

  await send('init', doc)
  assert.deepEqual(await probe(), { enabled: false, mounted: false, items: [] })
  await apply(true, true)
  await send('update', mixed)
  await page.waitForFunction(() => {
    const items = window.gitGutterFixture.probe()?.items
    return items?.length === 13 && items.every(item => item.painted)
  }, undefined, { timeout: 5000 }).catch(async error => {
    throw Error('基础绘制未就绪：' + JSON.stringify(await probe()), { cause: error })
  })

  for (const [mode, secondary] of [['light', true], ['dark', true], ['dark', false]]) {
    await theme(mode, secondary)
    const { bg, main, staged: secondaryColors } = colors[mode]
    const staged = secondary ? secondaryColors : main
    for (const [i, unstagedLine, stagedLine] of [[0, 2, 3], [1, 4, 5]]) {
      const solid = shape(unstagedLine, 'unstaged')
      const striped = shape(stagedLine, 'staged')
      assert.equal(await css(solid, 'background-color'), rgba(main[i]))
      assert.equal(await css(striped, 'color'), rgba(staged[i]))
      assert.match(await css(striped, 'background-image'), /repeating-linear-gradient\(-45deg/)
      assert.ok(samePixel((await raster(solid)).sample, main[i]), '实心条中心应绘制宿主主色')
      const stripes = (await raster(striped)).pixels
      assert.ok(stripes.filter(px => samePixel(px, staged[i])).length >= 8, '斜纹必须有次级色墨迹')
      assert.ok(stripes.filter(px => samePixel(px, bg)).length >= 8, '斜纹必须保留可见的透明间隔')
    }
    const solidTriangle = shape(7, 'unstaged', 'deletion', 'bottom')
    const outlineTriangle = shape(6, 'staged', 'deletion', 'bottom')
    assert.equal(await css(solidTriangle.locator('polygon'), 'fill'), rgba(main[2]))
    assert.equal(await css(outlineTriangle.locator('polygon'), 'stroke'), rgba(staged[2]))
    assert.equal(await css(outlineTriangle.locator('polygon'), 'fill'), 'none')
    assert.ok(samePixel((await raster(solidTriangle)).sample, main[2]), '实心三角内部应有墨迹')
    const hollow = await raster(outlineTriangle)
    assert.ok(samePixel(hollow.sample, bg), '空心三角中心必须透出背景')
    assert.ok(hollow.pixels.some(px => samePixel(px, staged[2], 55)), '空心三角应有主题色描边')

    const bothBars = await raster(shape(8, 'staged'))
    assert.ok(bothBars.pixels.some(px => samePixel(px, main[1])) &&
      bothBars.pixels.some(px => samePixel(px, staged[0])), '同行未暂存主条与已暂存侧缘都须有墨迹')
    const bothTriangles = await raster(shape(8, 'staged', 'deletion', 'bottom'))
    assert.ok(samePixel(bothTriangles.sample, main[2], 45), '同位双层删除仍有实心内三角')
    assert.equal((await probe()).items.filter(item => item.line === 8 && item.painted).length, 4)
    const firstTop = await box(shape(1, 'unstaged', 'deletion', 'top'))
    const firstBottom = await box(shape(1, 'staged', 'deletion', 'bottom'))
    const firstBar = await box(shape(1, 'unstaged'))
    assert.ok(firstTop.y + firstTop.height <= firstBar.y + 0.02 &&
      firstBar.y + firstBar.height <= firstBottom.y + 0.02, '首行顶部、竖条、底部删除垂直分区')
    console.log('[Git 装订线][PASS] ' + mode + (secondary ? ' 主题实绘' : ' 旧宿主缺省次级变量仍有斜纹和描边'))
    if (secondary) {
      // 在普通行旁点亮折叠箭头，不悬停 Git 墨迹；预览只保留有内容的视口上部。
      const content = await box(drawer.locator('.cm-content'))
      await page.mouse.move(content.x - 8, firstBar.y + firstBar.height + 10)
      await drawer.locator('.vsidian-fold-arrow').first().waitFor({ state: 'visible' })
      await page.screenshot({ path: artifactPath(root, 'gitGutter/' + mode + '-preview.jpg'),
        clip: { x: 0, y: 0, width: page.viewportSize().width, height: 320 }, type: 'jpeg', quality: 78, scale: 'css' })
      await page.mouse.move(750, 60)
    }
  }

  // 用户片段同时覆盖公开颜色与删除轮廓；测的是绘制元素的计算值与墨迹。
  const snippet = await page.addStyleTag({ content: `
    #app .vsidian-git-gutter {
      --vsidian-git-gutter-modified-staged: rgb(211, 178, 255);
      --vsidian-git-gutter-deleted-staged: rgb(255, 195, 141);
    }
    #app .vsidian-git-gutter-marker[data-line="6"] .vsidian-git-gutter-deletion-slot[data-edge="bottom"]
      .vsidian-git-gutter-deletion[data-layer="staged"] polygon { stroke-width: 2px; }
  ` })
  const themedBar = shape(5, 'staged')
  assert.equal(await css(themedBar, 'color'), 'rgb(211, 178, 255)')
  assert.ok((await raster(themedBar)).pixels.some(px => samePixel(px, [211, 178, 255])))
  const themedOutline = shape(6, 'staged', 'deletion', 'bottom').locator('polygon')
  assert.equal(await css(themedOutline, 'stroke'), 'rgb(255, 195, 141)')
  assert.equal(await css(themedOutline, 'stroke-width'), '2px')
  await snippet.evaluate(el => el.remove())
  await snippet.dispose()
  console.log('[Git 装订线][PASS] 公开变量与选择器可由样式片段覆盖')

  const layout = () => drawer.evaluate(el => {
    const rect = selector => el.querySelector(selector)?.getBoundingClientRect().toJSON() ?? null
    const scroller = el.querySelector('.cm-scroller')
    const ruler = el.querySelector('.cm-lineNumbers')
    return {
      scroll: rect('.cm-scroller'), scrollerWidth: scroller.clientWidth, content: rect('.cm-content'),
      gutters: rect('.cm-gutters'), numbers: ruler?.getBoundingClientRect().toJSON() ?? null,
      arrow: rect('.vsidian-fold-arrow'), git: rect('.vsidian-git-gutter'),
    }
  })
  const clearOfNumbersAndArrow = (ink, { numbers, arrow }, label) => {
    if (numbers) assert.ok(ink.x - numbers.right >= 2, label + '：距行号右缘至少 2px')
    const arrowClearance = arrow.left - (ink.x + ink.width)
    assert.ok(arrowClearance >= 0.98, label + '：距折叠箭头命中区至少 1px')
  }
  for (const numbers of [true, false]) {
    await page.mouse.move(800, 60)
    await apply(numbers, false)
    const before = await layout()
    await apply(numbers, true)
    await send('update', mixed)
    const after = await layout()
    for (const key of ['x', 'y', 'width', 'height']) near(after.content[key], before.content[key], '正文零位移 ' + key)
    near(before.gutters.width, after.gutters.width, 'Git 不占 .cm-gutters 流内宽度')
    near(after.git.width, 0, 'Git 列宽为零')
    near(after.content.width, 560, '可读行宽')
    near((after.gutters.left + after.content.right) / 2, after.scroll.left + after.scrollerWidth / 2, '整组居中')
    // 指针进入左缘，保留旧片段使用的折叠列末位关系及真实可见按钮。
    const firstBar = await box(shape(1, 'unstaged'))
    await page.mouse.move(firstBar.x + 1, firstBar.y + firstBar.height / 2)
    const fold = drawer.locator('.vsidian-fold-gutter:last-child .vsidian-fold-arrow').first()
    await fold.waitFor({ state: 'visible' })
    assert.equal(await css(fold, 'color'), 'rgb(105, 112, 122)')
    const arrow = await box(fold)
    near(arrow.width, 16, '标题折叠保留 16px')
    assert.ok(firstBar.x + 5 <= arrow.x + 0.01 && arrow.x + arrow.width <= after.content.left + 0.01)
    clearOfNumbersAndArrow(firstBar, after, '默认指示条')
    clearOfNumbersAndArrow(await box(shape(8, 'staged')), after, '双层斜纹外沿')
    clearOfNumbersAndArrow(await box(shape(1, 'staged', 'deletion', 'bottom')), after, '删除三角')
    if (!numbers) {
      assert.equal(after.numbers, null)
      near(firstBar.x, after.content.left - 24, '关闭行号仍锚定正文留白左缘')
    }
  }
  console.log('[Git 装订线][PASS] 行号两态的零位移、限宽居中、折叠避让与既有折叠片段')

  const tooltip = page.locator('.vsidian-tooltip.vsidian-tooltip--shown')
  const dualTooltip = '未暂存：修改、删除 1 行；已暂存：新增、删除 2 行'
  const solidBar = shape(8, 'unstaged')
  const stripedBar = shape(8, 'staged')
  const waitForDualWidths = (solid, total) => page.waitForFunction(({ solid, total }) => {
    const bar = document.querySelector('.vsidian-git-gutter-marker[data-line="8"] > [data-underlay]')
    return bar?.getBoundingClientRect().width === total && bar.nextElementSibling?.getBoundingClientRect().width === solid
  }, { solid, total }, { timeout: 5000 })
  for (const [mode, numbers] of [['light', true], ['dark', false]]) {
    await page.mouse.move(750, 60)
    await tooltip.waitFor({ state: 'hidden' })
    await theme(mode, true)
    await apply(numbers, true)
    const before = await layout()
    const [solid, total] = await Promise.all([box(solidBar), box(stripedBar)])
    near(solid.width, 2, '默认左侧实心条')
    near(total.width, 4.5, '默认双层总宽')
    near(total.x + total.width - solid.x - solid.width, 2.5, '默认右侧露出的斜纹')
    if (numbers) near(total.x - before.numbers.right, 2, '默认 13px 字号的行号间距')
    near(before.arrow.left - total.x - 1, 7, '默认 13px 字号的可用形变空间')

    const y = total.y + total.height / 2
    const left = solid.x + solid.width / 2
    // 取默认露出的斜纹末端，展开后仍在斜纹区，可分别验证从两侧进入。
    const right = total.x + total.width - 0.5
    const assertExpanded = async label => {
      await waitForDualWidths(3.5, 7)
      const [over, under] = await Promise.all([box(solidBar), box(stripedBar)])
      near(under.x + under.width - over.x - over.width, 3.5, label + '：斜纹露出宽度')
      assert.ok(left < over.x + over.width && right > over.x + over.width && right < under.x + under.width,
        label + '：左右测试点仍分别落在实心与斜纹区域')
      const after = await layout()
      clearOfNumbersAndArrow(under, after, label)
      assert.deepEqual(after.content, before.content, label + '：正文零位移')
    }

    await page.mouse.move(left, y)
    await assertExpanded('从实心区进入')
    await tooltip.waitFor({ state: 'visible' })
    assert.equal(await tooltip.innerText(), dualTooltip)
    // 记录跨色途中每次显隐变化，避免只在停稳后检查，漏掉收起又重弹。
    await tooltip.evaluate(el => {
      let changed = false
      const observer = new MutationObserver(() => { changed = true })
      observer.observe(el, { attributeFilter: ['class'] })
      window.finishGitTooltipObservation = () => {
        const stable = !changed && observer.takeRecords().length === 0
        observer.disconnect()
        return stable
      }
    })
    await page.mouse.move(right, y, { steps: 6 })
    await assertExpanded('平移至斜纹区')
    assert.equal(await page.evaluate(() => window.finishGitTooltipObservation()), true, '跨色时提示未重启')
    assert.equal(await tooltip.isVisible(), true, '跨色后提示仍可见')
    assert.equal(await tooltip.innerText(), dualTooltip)

    await page.mouse.move(750, 60)
    await tooltip.waitFor({ state: 'hidden' })
    await waitForDualWidths(2, 4.5)
    await page.mouse.move(right, y)
    await assertExpanded('从外部直接进入斜纹区')
    await tooltip.waitFor({ state: 'visible' })
    assert.equal(await tooltip.innerText(), dualTooltip)
    assert.ok(samePixel((await raster(solidBar)).sample, colors[mode].main[1]), '加宽后仍有实心主色')
    assert.ok((await raster(stripedBar)).pixels.some(px => samePixel(px, colors[mode].staged[0])), '加宽后仍露出斜纹次级色')
    assert.equal((await probe()).items.filter(item => item.line === 8 && item.kind !== 'deleted' && item.painted).length, 2)
    await page.screenshot({ path: artifactPath(root, 'gitGutter/' + mode + '-dual-hover.jpg'),
      clip: { x: 0, y: 0, width: page.viewportSize().width, height: 320 }, type: 'jpeg', quality: 78, scale: 'css' })
    console.log('[Git 装订线][PASS] ' + mode + ' 双层两侧同步加宽、跨色提示连续，行号' + (numbers ? '开' : '关'))
  }
  await theme('dark', false)

  await page.mouse.move(750, 60)
  await apply(true, true)
  const numberedLayout = await layout()
  const bar = shape(5, 'staged')
  const idle = await box(bar)
  near(idle.width, 3, '默认条宽')
  const beforeClick = await send('writes')
  await page.mouse.move(idle.x + idle.width / 2, idle.y + idle.height / 2)
  await page.waitForFunction(() => {
    const bar = document.querySelector('.vsidian-git-gutter-marker[data-line="5"] span')
    return bar?.getBoundingClientRect().width >= 4.95
  })
  clearOfNumbersAndArrow(await box(bar), numberedLayout, '悬停加宽的指示条')
  await tooltip.waitFor({ state: 'visible' })
  assert.equal(await tooltip.innerText(), '已暂存：修改')
  assert.equal(await bar.getAttribute('title'), null)
  await send('locale', 'en')
  await page.waitForFunction(() => document.querySelector('.vsidian-tooltip--shown')?.textContent === 'Staged: Modified')
  assert.equal(await bar.getAttribute('data-tooltip'), 'Staged: Modified')
  await page.evaluate(() => window.addEventListener('click', e => {
    window.gitClickBubbled = !e.defaultPrevented
  }, { once: true }))
  await page.mouse.click(idle.x + 1, idle.y + idle.height / 2)
  assert.equal(await page.evaluate(() => window.gitClickBubbled), true)
  assert.equal(await send('writes'), beforeClick)
  assert.equal(await send('text'), doc)
  await page.mouse.move(750, 60)
  const combinedSlot = marker(8).locator(selectors.cap)
  const triangle = shape(8, 'staged', 'deletion', 'bottom')
  const triangleIdle = await box(triangle)
  await combinedSlot.hover()
  await page.waitForFunction(({ idle }) => {
    const mark = document.querySelector('.vsidian-git-gutter-marker[data-line="8"] .vsidian-git-gutter-deletion')
    return mark?.getBoundingClientRect().width > idle + 0.8
  }, { idle: triangleIdle.width })
  clearOfNumbersAndArrow(await box(triangle), numberedLayout, '悬停放大的双层三角')
  await tooltip.waitFor({ state: 'visible' })
  assert.equal(await tooltip.innerText(), 'Unstaged: Modified, Deleted 1 line · Staged: Added, Deleted 2 lines')
  console.log('[Git 装订线][PASS] 实际悬停加宽、双层提示、换词与点击不拦截')

  await page.mouse.move(740, 65)
  const fontSize = await page.addStyleTag({ content: 'body { --vscode-font-size: 14px; }' })
  const larger = await layout()
  const largerInk = await box(stripedBar)
  near(largerInk.x - larger.numbers.right, 3, '14px 字号恢复 3px 行号间距')
  near(larger.arrow.left - largerInk.x - 1, 8, '14px 字号为双层条留出 8px 空间')
  await fontSize.evaluate(el => { el.textContent = 'body { --vscode-font-size: 10.5px; }' })
  const narrow = await layout()
  const narrowInk = await box(stripedBar)
  const narrowOffset = narrowInk.x - narrow.numbers.right
  assert.ok(narrowOffset >= 0 && narrowOffset < 2, '窄间距下应优先保留墨迹并缩小行号侧留白')
  const narrowRoom = narrow.arrow.left - narrowInk.x
  assert.ok(narrowInk.width <= narrowRoom - 0.98, `窄间距仍避让折叠槽：墨迹 ${narrowInk.width}px，剩余 ${narrowRoom}px`)
  await fontSize.evaluate(el => el.remove())
  await fontSize.dispose()

  const blocks = ['# Section', '', 'folded note', 'folded deletion', '', '# Next', '',
    '> [!note]- Folded callout', '> hidden callout', '> another hidden line', '',
    '```js', 'const added = 1', 'const modified = 2', '```', '',
    '| Header | Value |', '| --- | --- |', '| First | Row |', '| Second | Row |', '',
    '$$', 'a + b', '+ c', '$$', '', 'Tail'].join('\n')
  await send('init', blocks)
  const blockMarks = [
    { line: 3, bar: { kind: 'modified', layer: 'staged' } },
    { line: 4, bar: { kind: 'added', layer: 'unstaged' }, deletedBottom: { layer: 'unstaged', deletedCount: 1 } },
    { line: 6, bar: { kind: 'modified', layer: 'unstaged' } },
    { line: 9, bar: { kind: 'modified', layer: 'staged' } },
    { line: 10, deletedBottom: { layer: 'staged', deletedCount: 2 } },
    { line: 13, bar: { kind: 'added', layer: 'staged' } },
    { line: 14, bar: { kind: 'modified', layer: 'unstaged' } },
    { line: 19, bar: { kind: 'modified', layer: 'unstaged' } },
    { line: 20, bar: { kind: 'added', layer: 'staged' } },
    { line: 23, bar: { kind: 'modified', layer: 'staged' } },
    { line: 24, bar: { kind: 'added', layer: 'unstaged' } },
  ]
  await send('update', blockMarks)
  const getPaintedBlock = async (line, end, items) => {
    const result = await probe()
    const painted = result.items.filter(item => item.line === line && item.endLine === end && item.painted)
    assert.equal(painted.length, items, JSON.stringify(result))
    return painted
  }
  await getPaintedBlock(8, 10, 2) // 源码 - 符号默认折叠
  await getPaintedBlock(13, 13, 1) // 展开的代码卡正文仍有独立可见行
  await getPaintedBlock(14, 14, 1)
  await getPaintedBlock(22, 25, 2) // 块公式替换多源行
  const codeFold = drawer.locator('.vsidian-code-card-fold')
  await codeFold.click()
  await getPaintedBlock(12, 15, 2)
  const codeHeader = await box(drawer.locator('.vsidian-code-card-header-mount'))
  const codeInk = await box(marker(12, 15).locator(selectors.bar + '[data-layer="unstaged"]'))
  near(codeInk.y, codeHeader.y, '收起代码卡的 Git 标记对齐其可见头部')
  near(codeInk.height, codeHeader.height, '收起代码卡的 Git 标记覆盖其可见头部')
  for (const [line, layer, text] of [[19, 'unstaged', 'First'], [20, 'staged', 'Second']]) {
    const row = drawer.locator('.vsidian-table-grid-row').filter({ hasText: text })
    await getPaintedBlock(line, line, 1)
    const [ink, grid] = await Promise.all([box(shape(line, layer)), box(row)])
    near(ink.y, grid.y, '表格行与 Git 标记纵向起点一致')
    near(ink.height, grid.height, '表格行与 Git 标记高度一致')
  }
  const { content } = await layout()
  await page.mouse.move(content.left - 8, content.top + 10)
  const fold = drawer.locator('.vsidian-fold-arrow').first()
  await fold.click()
  // 标题折叠会把下一标题拼到省略号后；两段文字确实在同一可见块。
  await drawer.locator('.cm-line').filter({ hasText: /Section.*Next/ }).waitFor({ state: 'visible' })
  const folded = await getPaintedBlock(1, 6, 3)
  const foldedBarAnchor = marker(1, 6).locator(':scope > ' + selectors.bar + '[data-tooltip]')
  assert.equal(await foldedBarAnchor.getAttribute('data-tooltip'),
    'Unstaged: Added, Modified, Deleted 1 line · Staged: Modified')
  assert.ok(folded.some(item => item.kind === 'deleted' && item.layer === 'unstaged'))
  assert.equal((await probe()).items.some(item => item.line === 3 || item.line === 4), false)
  await drawer.locator('.callout-fold').first().click()
  await getPaintedBlock(9, 9, 1)
  await getPaintedBlock(10, 10, 1)
  console.log('[Git 装订线][PASS] 标题/Callout 折叠、代码替换与表格源行绘制')

  const tableHeader = '| Fruit | Value |'
  const delimiter = '| --- | --- |'
  const keptRow = '| Kept | Row |'
  await send('init', ['Intro', '', tableHeader, delimiter, keptRow].join('\n'))
  const header = drawer.locator('.vsidian-table-grid-row[data-vsidian-table-row="header"]')
  assert.equal(await css(drawer.locator('.vsidian-table-grid-delimiter'), 'display'), 'none')
  await send('diff', ['Intro', '', tableHeader, delimiter, '| Deleted | Row |', keptRow].join('\n'))
  const [deletion] = await getPaintedBlock(3, 4, 1)
  assert.equal(deletion.kind, 'deleted')
  assert.equal(deletion.edge, 'bottom')
  const deleteInk = marker(3, 4).locator(selectors.deletion)
  const [headerBox, deleteBox] = await Promise.all([box(header), box(deleteInk)])
  near(deleteBox.y + deleteBox.height, headerBox.y + headerBox.height, '首数据行删除应画在可见表头底沿')
  assert.ok(samePixel((await raster(deleteInk)).sample, colors.dark.main[2]), '表头底沿应有删除三角墨迹')
  assert.equal((await probe()).items.length, 1, '隐藏分隔行不再独立出标')

  await send('diff', ['Intro', '', tableHeader, '| :--- | --- |', keptRow].join('\n'))
  const [modification] = await getPaintedBlock(3, 4, 1)
  assert.equal(modification.kind, 'modified')
  const delimiterInk = marker(3, 4).locator(selectors.bar)
  const delimiterBox = await box(delimiterInk)
  near(delimiterBox.y, headerBox.y, '分隔行修改对齐可见表头起点')
  near(delimiterBox.height, headerBox.height, '分隔行修改覆盖可见表头行')
  assert.ok(samePixel((await raster(delimiterInk)).sample, colors.dark.main[1]), '表头应有修改条墨迹')
  assert.equal((await probe()).items.length, 1)
  console.log('[Git 装订线][PASS] 表头承接隐藏分隔行的修改及首数据行删除')

  const bodyText = 'First paragraph'
  await send('init', ['---', 'title: after', 'tags: [demo]', '---', bodyText].join('\n'))
  await send('diff', ['---', 'title: before', 'tags: [demo]', '---', bodyText].join('\n'))
  await getPaintedBlock(2, 2, 1)
  const fmFold = drawer.locator('.vsidian-fm-fold')
  await fmFold.click()
  const [yaml] = await getPaintedBlock(1, 4, 1)
  assert.equal(yaml.kind, 'modified')
  assert.equal((await probe()).items.length, 1, '未改动的正文首行不带 YAML 标记')
  const yamlInk = marker(1, 4).locator(selectors.bar)
  const [yamlBox, cardBox, bodyBox] = await Promise.all([
    box(yamlInk), box(drawer.locator('.vsidian-fm-card-folded')), box(drawer.locator('.cm-line').filter({ hasText: bodyText })),
  ])
  near(yamlBox.y, cardBox.y, 'YAML 标记对齐收起卡片标题行')
  assert.ok(yamlBox.y + yamlBox.height <= bodyBox.y + 0.02, 'YAML 墨迹不得延伸到正文首行')
  assert.ok(samePixel((await raster(yamlInk)).sample, colors.dark.main[1]), '收起卡片标题应有 YAML 修改墨迹')
  await fmFold.click()
  await getPaintedBlock(2, 2, 1)
  console.log('[Git 装订线][PASS] Frontmatter 折叠时标记只绘制于卡片标题，展开还原源行')

  await send('init', '主编辑器\n\n![[目标 B]]\n\n文件末尾')
  await send('update', [{ line: 1, bar: { kind: 'added', layer: 'unstaged' } }])
  const embed = page.locator('.vsidian-embed-card-live .cm-content')
  await embed.waitFor({ state: 'visible' })
  assert.match(await embed.innerText(), /嵌入正文/)
  assert.equal(await page.locator('.vsidian-embed-card-live ' + selectors.gutter).count(), 0)
  await getPaintedBlock(1, 1, 1)
  await send('mode', 'reading')
  await page.locator('#vsidian-minimap-reading-scrollport').waitFor({ state: 'visible' })
  assert.deepEqual(await probe(), { enabled: true, mounted: false, items: [] })
  assert.equal(await page.locator(selectors.gutter).count(), 0)
  await send('mode', 'live')
  await send('update', [{ line: 1, bar: { kind: 'modified', layer: 'staged' } }])
  await getPaintedBlock(1, 1, 1)
  await apply(false, false)
  assert.deepEqual(await probe(), { enabled: false, mounted: false, items: [] })
  assert.deepEqual(errors, [])
  console.log('[Git 装订线][PASS] 仅主 Live 绘制，阅读/嵌入隔离与开关热卸载')
} finally {
  await browser.close()
}
