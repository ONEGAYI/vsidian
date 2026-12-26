// 代码块卡片绘制层回归（#189/#190/#191/#389）：真实 Chromium + 生产控制器 +
// 产物 CSS，断言用户看到的几何与按钮态（AGENTS 视觉层断言，不做 DOM
// 存在性检查）：
// - #189：编辑态围栏符号与代码文本列同 x（真实对齐，2ch/3ch 两档列宽）；
//   代码行行号列起点不位移（用户决议「不动代码文本行」）。
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build, artifactPath, chromium, loadFixtureScript } from './runtime.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const output = artifactPath(root, 'codeCardChrome/codeCardChrome.js')
await build({ entryPoints: [path.join(root, 'test/browser/codeCardChromeFixture.ts')],
  bundle: true, outfile: output, format: 'iife',
  loader: { '.svg': 'file' }, assetNames: 'assets/[name]' })

const browser = await chromium.launch({ headless: true,
  channel: process.env.VSIDIAN_TEST_BROWSER_CHANNEL || undefined })
try {
  const page = await browser.newPage({ viewport: { width: 760, height: 640 } })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.setContent('<div id="app"></div>')
  await page.addStyleTag({ path: output.replace(/\.js$/, '.css') })
  await loadFixtureScript(page, output)

  // 文档：小 js 块（2ch 列宽）+ 长行块（#191 折行/窜行观测，~127 字符
  // 在 760px 视口必然折出续行）+ 120 行 js 块（3ch 列宽）
  const BIG = Array.from({ length: 120 }, (_, i) => `console.log(${i})`).join('\n')
  const LONG_LINE = `const wrapLongLine = '${'x'.repeat(100)}';`
  const DOC = [
    '正文段落。', '',
    '```js', 'const a = 1;', 'let b = 2;', '```', '',
    '```js', LONG_LINE, 'let b = 2;', '```', '',
    '```js', BIG, '```', '',
  ].join('\n')
  await page.evaluate((text) => window.initCode(text), DOC)
  await page.waitForSelector('.vsidian-code-card-header')

  // 页内纯 JS 助手：行内首个非行号文本的首字符屏幕 x（Range 矩形）
  await page.evaluate(() => {
    window.textX = (line) => {
      const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT)
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (node.parentElement.closest('.vsidian-code-card-linenumber') !== null) {
          continue
        }
        if (node.textContent === '') {
          continue
        }
        const range = document.createRange()
        range.setStart(node, 0)
        range.setEnd(node, Math.min(1, node.textContent.length))
        return range.getBoundingClientRect().left
      }
      return null
    }
  })

  const visibleFences = () => page.evaluate(() =>
    [...document.querySelectorAll('.cm-line.vsidian-code-card-edge-top')]
      .filter((el) => el.textContent.includes('```')))
  const codeLines = () => page.evaluate(() =>
    [...document.querySelectorAll('.cm-line.vsidian-code-card-line:not(.vsidian-code-card-edge-top):not(.vsidian-code-card-edge-bottom)')])

  // 真实点击进入编辑态（光标进块 → 围栏源码显形），先测小块（2ch 档）
  await page.locator('.cm-line.vsidian-code-card-line:not(.vsidian-code-card-edge-top):not(.vsidian-code-card-edge-bottom)').first().click()
  await page.waitForFunction(() =>
    [...document.querySelectorAll('.cm-line.vsidian-code-card-edge-top')]
      .some((el) => el.textContent.includes('```')))
  let fences = await visibleFences()
  assert.equal(fences.length, 1, `编辑态应只有当前块围栏显形，实际 ${fences.length}`)
  const small = await page.evaluate(() => {
    const fence = document.querySelector('.cm-line.vsidian-code-card-edge-top')
    const lines = [...document.querySelectorAll('.cm-line.vsidian-code-card-line:not(.vsidian-code-card-edge-top):not(.vsidian-code-card-edge-bottom)')]
    const code = lines[0]
    const number = code.querySelector('.vsidian-code-card-linenumber')
    // 数字文字右缘（Range 全量矩形）：右对齐锚定须抵消行级负 text-indent 的
    // 继承——盒内文字不因悬挂缩进移位（评审 A 疑点的回归钉）
    let numberTextRight = null
    if (number) {
      const range = document.createRange()
      range.selectNodeContents(number)
      numberTextRight = range.getBoundingClientRect().right
    }
    return {
      fenceTopX: window.textX(fence),
      glyphX: window.textX(code),
      numberX: number ? number.getBoundingClientRect().left : null,
      numberTextRight,
      numberBoxRight: number ? number.getBoundingClientRect().right : null,
      codeLineX: code.getBoundingClientRect().left,
      fencePad: getComputedStyle(fence).paddingLeft,
    }
  })
  assert(Math.abs((small.fenceTopX ?? -1) - (small.glyphX ?? -2)) < 1,
    `#189 开围栏符号应与代码文本列同 x：围栏 ${small.fenceTopX} vs 文本 ${small.glyphX}`)
  // 行号边距 8+16 重分配：行号左缘让出 8px（数字右移，列总占与代码列 x 不变）
  assert(Math.abs(((small.numberX ?? -1) - (small.codeLineX ?? -2)) - 8) < 1,
    `#189 代码行行号左缘应距行左缘 8px：行号 ${small.numberX} vs 行左缘 ${small.codeLineX}`)
  assert(Math.abs((small.numberTextRight ?? -1) - (small.numberBoxRight ?? -2)) < 1,
    `#189 行号数字应右对齐贴盒右缘（负 text-indent 继承不致文字移位）：文字 ${small.numberTextRight} vs 盒 ${small.numberBoxRight}`)
  const smallPad = Number.parseFloat(small.fencePad ?? '')
  assert.ok(Number.isFinite(smallPad) && smallPad > 0, `首块围栏左内边距应 > 0（2ch 档）：${small.fencePad}`)

  // 120 行块（3ch 档）：点击其首条内容行（唯一文本 console.log(0)）→ 仅
  // 该块编辑态且围栏行保持在视口内（CM6 视口虚拟化：滚出视口的行不在 DOM）
  await page.locator('.cm-line.vsidian-code-card-line', { hasText: 'console.log(0)' }).first().click()
  await page.waitForFunction(() => {
    const fences = [...document.querySelectorAll('.cm-line.vsidian-code-card-edge-top')]
      .filter((el) => el.textContent.includes('```'))
    return fences.length === 1 && fences[0].nextElementSibling?.querySelector('.vsidian-code-card-linenumber')?.textContent === '1'
  })
  const big = await page.evaluate(() => {
    // 编辑中的块才有围栏文本；上方小块此时退回清空态（无文本节点）
    const fence = [...document.querySelectorAll('.cm-line.vsidian-code-card-edge-top')]
      .find((el) => el.textContent.includes('```'))
    const code = fence.nextElementSibling
    return {
      fenceX: window.textX(fence),
      glyphX: window.textX(code),
      fencePad: getComputedStyle(fence).paddingLeft,
    }
  })
  assert(Math.abs((big.fenceX ?? -1) - (big.glyphX ?? -2)) < 1,
    `#189 120 行块（3ch）围栏与代码文本同 x：${big.fenceX} vs ${big.glyphX}`)
  const bigPad = Number.parseFloat(big.fencePad ?? '')
  assert.ok(Number.isFinite(bigPad) && bigPad > smallPad,
    `3ch 档围栏缩进应大于 2ch 档（对齐公式随块）：${big.fencePad} vs ${small.fencePad}`)

  // ---- #190：按钮区换位 / 整卡悬停恒显 / 整条折叠热区 ----
  // 光标移回正文（退出编辑态：全部块回到呈现态）
  await page.locator('.cm-line', { hasText: '正文段落。' }).click()
  await page.waitForFunction(() =>
    [...document.querySelectorAll('.cm-line.vsidian-code-card-edge-top')]
      .every((el) => !el.textContent.includes('```')))

  const boxX = (box) => { assert.ok(box, '元素应有 boundingBox'); return box.x }
  // (a) 折叠钮位置恒定：收起/展开两态 x 差 < 1px（连续开合不挪鼠标）；
  // 收起态 DOM 无复制按钮
  const smallHeader = page.locator('.vsidian-code-card-header').first()
  const smallFold = smallHeader.locator('button.vsidian-code-card-fold')
  const collapsedCount = () => page.evaluate(() =>
    document.querySelectorAll('.vsidian-code-card-fold-collapsed').length)
  const xExpanded = boxX(await smallFold.boundingBox())
  await smallFold.click()
  await page.waitForFunction(() => document.querySelectorAll('.vsidian-code-card-fold-collapsed').length === 1)
  assert.equal(
    await page.evaluate(() => document.querySelectorAll('.vsidian-code-card-header')[0]
      .querySelector('.vsidian-code-card-copy')),
    null, '#190 收起态 DOM 无复制按钮')
  const xCollapsed = boxX(await smallFold.boundingBox())
  assert(Math.abs(xCollapsed - xExpanded) < 1,
    `#190 收起/展开两态折叠钮 x 应恒定：${xCollapsed} vs ${xExpanded}`)
  await smallFold.click()
  await page.waitForFunction(() => document.querySelectorAll('.vsidian-code-card-fold-collapsed').length === 0)
  const xReExpanded = boxX(await smallFold.boundingBox())
  assert(Math.abs(xReExpanded - xExpanded) < 1,
    `#190 再展开后折叠钮 x 应回到原位：${xReExpanded} vs ${xExpanded}`)

  // (b) Live 整卡悬停恒显：hover 代码区（非头部）→ 复制钮 computed opacity 1；
  // 移出到块外 → 回 0（头部与卡片行无公共 DOM 祖先，reveal 类经 JS 指针追踪）
  const codeLine = page.locator('.cm-line.vsidian-code-card-line', { hasText: 'const a = 1;' })
  const codeBox = await codeLine.boundingBox()
  assert.ok(codeBox, '代码行应有 boundingBox')
  await page.mouse.move(codeBox.x + codeBox.width / 2, codeBox.y + codeBox.height / 2)
  await page.waitForFunction(() => {
    const btn = document.querySelectorAll('.vsidian-code-card-header')[0]
      .querySelector('.vsidian-code-card-copy')
    return btn !== null && getComputedStyle(btn).opacity === '1'
  })
  const paraBox = await page.locator('.cm-line', { hasText: '正文段落。' }).boundingBox()
  assert.ok(paraBox, '正文行应有 boundingBox')
  await page.mouse.move(paraBox.x + 20, paraBox.y + paraBox.height / 2)
  await page.waitForFunction(() => {
    const btn = document.querySelectorAll('.vsidian-code-card-header')[0]
      .querySelector('.vsidian-code-card-copy')
    return btn !== null && getComputedStyle(btn).opacity === '0'
  })

  // (d-live) 整条折叠热区：点击头部语言标签区坐标触发折叠；点击复制钮不触发折叠
  await smallHeader.locator('.vsidian-code-card-header-label').click()
  await page.waitForFunction(() => document.querySelectorAll('.vsidian-code-card-fold-collapsed').length === 1)
  // 热区展开回呈现态，hover 头部让复制钮可点，点击它不触发折叠
  await smallHeader.locator('.vsidian-code-card-header-label').click()
  await page.waitForFunction(() => document.querySelectorAll('.vsidian-code-card-fold-collapsed').length === 0)
  await smallHeader.hover()
  await page.waitForFunction(() => {
    const btn = document.querySelectorAll('.vsidian-code-card-header')[0]
      .querySelector('.vsidian-code-card-copy')
    return btn !== null && getComputedStyle(btn).opacity === '1'
  })
  await smallHeader.locator('button.vsidian-code-card-copy').click()
  await page.waitForTimeout(150)
  assert.equal(await collapsedCount(), 0, '#190 Live 点击复制钮不得触发折叠')

  // Live 块内键入：标题无需因代码正文变化而重挂，复制仍取当前文档。
  const semicolon = DOC.indexOf(';', DOC.indexOf('const a = 1;'))
  await page.evaluate((offset) => window.locateCode(offset), semicolon)
  await smallHeader.evaluate((el) => { window.headerBeforeCodeEdit = el })
  await page.keyboard.insertText('1')
  await page.waitForFunction(() => window.codePaint('.cm-line .tok-number', '11')?.visible === true)
  await smallHeader.hover()
  await smallHeader.locator('button.vsidian-code-card-copy').click()
  assert.equal(await page.evaluate(() => window.readCodeCopy()), 'const a = 11;\nlet b = 2;',
    'Live 复制必须取键入后的代码体')
  assert.ok(await smallHeader.evaluate((el) => el === window.headerBeforeCodeEdit),
    '行内编辑不应重新挂载语言标签和按钮')
  await page.keyboard.press('Backspace')
  await page.waitForFunction((text) => window.controller.getView().state.doc.toString() === text, DOC)

  // (e-live) A87 三轮（2026-11-01）：光标在卡内点击折叠 → 收起真实呈现
  // （editing 判定不再压住收起形态）+ 光标旁落块外（与 calloutFold 折叠
  // 旁落一致）
  const blockSel = () => page.evaluate(() => {
    const view = window.controller.getView()
    const doc = view.state.doc.toString()
    const open = doc.indexOf('```js')
    const close = doc.indexOf('\n```', open) + 4
    const head = view.state.selection.main.head
    return { open, close, head, inBlock: head >= open && head <= close }
  })
  await page.locator('.cm-line.vsidian-code-card-line', { hasText: 'const a = 1;' }).click()
  const beforeFold = await blockSel()
  assert.ok(beforeFold.inBlock, `点击代码行后光标应在卡内: ${JSON.stringify(beforeFold)}`)
  await smallFold.click()
  await page.waitForFunction(() => document.querySelectorAll('.vsidian-code-card-fold-collapsed').length === 1)
  const afterFold = await blockSel()
  assert.equal(afterFold.inBlock, false, `光标应旁落到块外（紧贴卡头）: ${JSON.stringify(afterFold)}`)
  assert.equal(await collapsedCount(), 1, '光标旁落后收起态应真实保持（不被编辑态压回）')
  // 复位（后续阅读断言自理前置状态）
  await smallFold.click()
  await page.waitForFunction(() => document.querySelectorAll('.vsidian-code-card-fold-collapsed').length === 0)

  // (c) 阅读视图同口径：纯 CSS 整卡悬停 + 折叠钮 x 恒定 + 热区
  await page.evaluate(() => window.setCodeMode('reading'))
  await page.waitForSelector('.vsidian-reading-block.vsidian-reading-code-card')
  const readCard = page.locator('.vsidian-reading-block.vsidian-reading-code-card').first()
  // A87 四轮：阅读卡壳 1px 边线（callout 容器底色上的可辨性，与 Live
  // 行级/header 边线同源变量 --vsidian-code-card-border）
  const readCardEdge = await readCard.evaluate((el) => ({
    width: getComputedStyle(el).borderTopWidth,
    color: getComputedStyle(el).borderTopColor,
  }))
  assert.equal(readCardEdge.width, '1px', `阅读卡壳 1px 边线在场: ${JSON.stringify(readCardEdge)}`)
  assert.ok(readCardEdge.color.includes('rgb(127, 127, 127)'), `阅读卡壳边线为不透明中灰: ${JSON.stringify(readCardEdge)}`)
  const readHeader = readCard.locator('.vsidian-code-card-header')
  const readFold = readHeader.locator('button.vsidian-code-card-fold')
  // 折叠钮 x 恒定（收起态复制钮不渲染，同口径）
  const readXExpanded = boxX(await readFold.boundingBox())
  await readFold.click()
  await page.waitForFunction(() =>
    document.querySelector('.vsidian-reading-code-card')?.classList.contains('vsidian-code-card-folded'))
  const readXCollapsed = boxX(await readFold.boundingBox())
  assert(Math.abs(readXCollapsed - readXExpanded) < 1,
    `#190 阅读收起/展开折叠钮 x 应恒定：${readXCollapsed} vs ${readXExpanded}`)
  await readFold.click()
  await page.waitForFunction(() =>
    !document.querySelector('.vsidian-reading-code-card')?.classList.contains('vsidian-code-card-folded'))
  // hover 代码区（pre 内）→ 复制钮 opacity 1（块容器 :hover 纯 CSS 路径）；移出 → 0
  const readPreBox = await readCard.locator('pre').boundingBox()
  assert.ok(readPreBox, '阅读代码区应有 boundingBox')
  await page.mouse.move(readPreBox.x + readPreBox.width / 2, readPreBox.y + Math.min(readPreBox.height / 2, 30))
  await page.waitForFunction(() => {
    const btn = document.querySelector('.vsidian-reading-code-card .vsidian-code-card-copy')
    return btn !== null && getComputedStyle(btn).opacity === '1'
  })
  const readParaBox = await page.locator('.vsidian-reading-block', { hasText: '正文段落。' }).boundingBox()
  assert.ok(readParaBox, '阅读正文块应有 boundingBox')
  await page.mouse.move(readParaBox.x + 20, readParaBox.y + readParaBox.height / 2)
  await page.waitForFunction(() => {
    const btn = document.querySelector('.vsidian-reading-code-card .vsidian-code-card-copy')
    return btn !== null && getComputedStyle(btn).opacity === '0'
  })
  // 热区：点击头部语言标签区触发 onFoldToggle（收起类出现）；点击复制钮不触发
  await readHeader.locator('.vsidian-code-card-header-label').click()
  await page.waitForFunction(() =>
    document.querySelector('.vsidian-reading-code-card')?.classList.contains('vsidian-code-card-folded'))
  await readHeader.locator('.vsidian-code-card-header-label').click()
  await page.waitForFunction(() =>
    !document.querySelector('.vsidian-reading-code-card')?.classList.contains('vsidian-code-card-folded'))
  await readCard.hover()
  await page.waitForFunction(() => {
    const btn = document.querySelector('.vsidian-reading-code-card .vsidian-code-card-copy')
    return btn !== null && getComputedStyle(btn).opacity === '1'
  })
  await readCard.locator('button.vsidian-code-card-copy').click()
  await page.waitForTimeout(150)
  assert.equal(
    await page.evaluate(() => document.querySelector('.vsidian-reading-code-card')
      ?.classList.contains('vsidian-code-card-folded')),
    false, '#190 阅读点击复制钮不得触发折叠')

  // ---- #191：折行开关与两视图续行窜行修复 ----
  // 页内助手：行内逐字符扫描折行几何——首字符矩形定首行基线，扫出第一
  // 个落在下方视觉行的字符（续行首字符）；返回首行/续行 x、行号盒两缘
  // 与行左缘（两视图通用，行号选择器同类名）
  await page.evaluate(() => {
    window.lineWrapMetrics = (lineEl) => {
      const walker = document.createTreeWalker(lineEl, NodeFilter.SHOW_TEXT)
      const texts = []
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (node.parentElement.closest('.vsidian-code-card-linenumber') !== null) {
          continue
        }
        if (node.textContent === '') {
          continue
        }
        texts.push(node)
      }
      if (texts.length === 0) {
        return null
      }
      const rectOf = (node, offset) => {
        const range = document.createRange()
        range.setStart(node, offset)
        range.setEnd(node, Math.min(offset + 1, node.textContent.length))
        return range.getBoundingClientRect()
      }
      const first = rectOf(texts[0], 0)
      for (const node of texts) {
        for (let i = 0; i < node.textContent.length; i++) {
          const rect = rectOf(node, i)
          if (rect.top > first.top + first.height * 0.6) {
            const ln = lineEl.querySelector('.vsidian-code-card-linenumber')
            return {
              firstX: first.left,
              contX: rect.left,
              lnRight: ln ? ln.getBoundingClientRect().right : null,
              lnLeft: ln ? ln.getBoundingClientRect().left : null,
              lineLeft: lineEl.getBoundingClientRect().left,
            }
          }
        }
      }
      return null // 未折行
    }
  })
  const longLineMetrics = (scope) => page.evaluate((sel) => {
    const line = [...document.querySelectorAll(sel)]
      .find((el) => el.textContent.includes('wrapLongLine'))
    return line ? window.lineWrapMetrics(line) : null
  }, scope)

  // (a-reading) 折行态（默认）：卡内行号 2026-10 起阅读侧不再发射——续行与
  // 首行同 x 顶格对齐（无行号区可窜、无悬挂缩进），全文无行号节点
  const readWrap = await longLineMetrics('.vsidian-reading-code-line')
  assert.ok(readWrap, '阅读长行应折出续行（127 字符 > 视口可用宽）')
  assert(Math.abs(readWrap.contX - readWrap.firstX) < 1,
    `#191 阅读续行首字符应与首行同 x（行号退场后顶格对齐）：续行 ${readWrap.contX} vs 首行 ${readWrap.firstX}`)
  assert.equal(await page.evaluate(() =>
    document.querySelectorAll('.vsidian-view-reading .vsidian-code-card-linenumber').length),
  0, '阅读侧不得发射卡内行号（2026-10 退场，codeblock.lineNumbers 仅 Live）')

  // (b/d) 阅读关闭折行：点击任一块折行钮 → 容器类 + 全部已挂载块（含
  // 大围栏各片）pre 同时进入 nowrap；不触发热区折叠。折行钮与复制钮同口径
  // 进卡即显（#190 决议）：未悬停隐藏，hover 卡片显现后方可点击
  const wrapBtn = page.locator('.vsidian-reading-block.vsidian-reading-code-card').first()
    .locator('button.vsidian-code-card-wrap')
  // 指针停在正文而不是卡上：透明按钮不接受鼠标命中，但不能从键盘顺序消失。
  await page.locator('.vsidian-reading-block', { hasText: '正文段落' }).first().hover()
  await page.waitForFunction(() => {
    const btn = document.querySelector('.vsidian-reading-code-card button.vsidian-code-card-wrap')
    return btn !== null && getComputedStyle(btn).opacity === '0'
  }, undefined, { timeout: 2000 })
  const firstReadCard = page.locator('.vsidian-reading-block.vsidian-reading-code-card').first()
  assert.equal(await wrapBtn.evaluate(btn => {
    const box = btn.getBoundingClientRect()
    return btn.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2))
  }), false, '未悬停也未聚焦的透明折行按钮不应截获鼠标')
  await firstReadCard.locator('.vsidian-code-card-fold').focus()
  await page.keyboard.press('Shift+Tab')
  assert.ok(await firstReadCard.locator('.vsidian-code-card-copy').evaluate(btn => btn === document.activeElement),
    '卡外无悬停时，Shift+Tab 从折叠钮进入复制钮')
  await page.keyboard.press('Shift+Tab')
  assert.ok(await wrapBtn.evaluate(btn => btn === document.activeElement), 'Shift+Tab 接着进入折行钮')
  await page.waitForFunction(() => {
    const btn = document.activeElement
    return btn?.classList.contains('vsidian-code-card-wrap') && getComputedStyle(btn).opacity === '1'
  })
  for (const pressed of ['false', 'true']) {
    await page.keyboard.press('Enter')
    assert.deepEqual(await wrapBtn.evaluate(btn => [btn === document.activeElement, btn.getAttribute('aria-pressed')]),
      [true, pressed], 'Enter 切换折行后应留在同一按钮，可继续用键盘切换')
  }
  await wrapBtn.evaluate(btn => btn.blur())
  await firstReadCard.hover()
  await page.waitForFunction(() => {
    const btn = document.querySelector('.vsidian-reading-code-card button.vsidian-code-card-wrap')
    return btn !== null && getComputedStyle(btn).opacity === '1'
  })
  const paintTheme = await page.addStyleTag({ content: `#app {
    --vscode-editor-foreground: rgb(216, 221, 225);
    --vscode-descriptionForeground: rgb(131, 134, 140);
    --vscode-toolbar-activeBackground: rgb(68, 73, 84);
  }` })
  const buttonPaint = () => wrapBtn.evaluate(async btn => {
    await Promise.all(btn.getAnimations().map(animation => animation.finished))
    const copy = btn.parentElement.querySelector('.vsidian-code-card-copy')
    const box = btn.getBoundingClientRect()
    const style = getComputedStyle(btn)
    return {
      hit: btn.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)),
      stroke: getComputedStyle(btn.querySelector('svg')).stroke,
      copyStroke: getComputedStyle(copy.querySelector('svg')).stroke,
      opacity: style.opacity, copyOpacity: getComputedStyle(copy).opacity,
      filter: style.filter, background: style.backgroundColor,
    }
  })
  const wrapOnPaint = await buttonPaint()
  const longCardLineCount = () => page.evaluate(() => {
    const line = [...document.querySelectorAll('.vsidian-reading-code-line')]
      .find((el) => el.textContent.includes('wrapLongLine'))
    const pre = line ? line.closest('pre') : null
    return pre ? pre.querySelectorAll('.vsidian-reading-code-line').length : 0
  })
  assert.equal(await longCardLineCount(), 2, '长行块应有两行内容')
  const linesBefore = await longCardLineCount()
  await wrapBtn.click()
  await page.waitForFunction(() =>
    document.querySelector('.vsidian-view-reading')?.classList.contains('vsidian-reading-nowrap') === true)
  await page.waitForFunction(() =>
    document.querySelector('.vsidian-reading-code-card button.vsidian-code-card-wrap')
      ?.classList.contains('vsidian-code-card-wrap-off') === true)
  await firstReadCard.locator('pre').hover()
  const wrapOffPaint = await buttonPaint()
  assert.ok([wrapOnPaint, wrapOffPaint].every(paint => paint.hit &&
    paint.stroke === paint.copyStroke && paint.opacity === paint.copyOpacity && paint.filter === 'none'),
  `折行开关两态字形须与复制按钮同色、同透明度：${JSON.stringify({ wrapOnPaint, wrapOffPaint })}`)
  assert.notEqual(wrapOffPaint.background, wrapOnPaint.background, '开关状态由底色区分，不压暗字形')
  // v1.13.0 样式指南示例；旧片段仍可按原选择器自行压暗关闭态。
  const wrapSnippet = await page.addStyleTag({ content: '.vsidian-code-card-wrap-off { filter: opacity(0.4); }' })
  assert.equal((await buttonPaint()).filter, 'opacity(0.4)', '历史 -off 片段仍须命中关闭态按钮')
  await wrapSnippet.evaluate(style => style.remove())
  await paintTheme.evaluate(style => style.remove())
  const nowrapStates = await page.evaluate(() =>
    [...document.querySelectorAll('.vsidian-reading-code-card > pre')]
      .map((pre) => getComputedStyle(pre).whiteSpace))
  assert.ok(nowrapStates.length >= 3, `联动应覆盖全部已挂载卡片（实际 ${nowrapStates.length} 片）`)
  assert(nowrapStates.every((v) => v === 'pre'),
    `#191 联动：点击任一开关全部块进入 nowrap，实际 ${nowrapStates.join(',')}`)
  assert.equal(
    await page.evaluate(() => document.querySelectorAll('.vsidian-code-card-folded').length),
    0, '#191 点击折行钮不得触发热区折叠')
  assert.equal(await longCardLineCount(), linesBefore, '#191 折行切换不改卡片行数')

  // (b-geometry) 长行卡片横向滚动：scrollWidth > clientWidth；头部不随滚动。
  // 行号 sticky 钉左与遮罩已随 2026-10 阅读侧行号退场移除（无行号可钉）
  const scrollGeom = await page.evaluate(() => {
    const line = [...document.querySelectorAll('.vsidian-reading-code-line')]
      .find((el) => el.textContent.includes('wrapLongLine'))
    const pre = line ? line.closest('pre') : null
    const card = line ? line.closest('.vsidian-reading-code-card') : null
    const header = card ? card.querySelector('.vsidian-code-card-header') : null
    if (!pre || !header) {
      return null
    }
    const headerX0 = header.getBoundingClientRect().x
    const before = { scrollWidth: pre.scrollWidth, clientWidth: pre.clientWidth, overflowX: getComputedStyle(pre).overflowX }
    pre.scrollLeft = 9999
    return {
      ...before,
      scrolled: pre.scrollLeft,
      headerX1: header.getBoundingClientRect().x,
      headerX0,
    }
  })
  assert.ok(scrollGeom, '长行卡片几何应可采样')
  assert.equal(scrollGeom.overflowX, 'auto', '#191 nowrap pre 应 overflow-x auto')
  assert.ok(scrollGeom.scrollWidth > scrollGeom.clientWidth,
    `#191 长行应出现横向滚动（scrollWidth ${scrollGeom.scrollWidth} > clientWidth ${scrollGeom.clientWidth}）`)
  assert.ok(scrollGeom.scrolled > 0, '横向滚动应已发生位移')
  assert(Math.abs(scrollGeom.headerX1 - scrollGeom.headerX0) < 1,
    `#191 头部横带不随横向滚动：${scrollGeom.headerX0} → ${scrollGeom.headerX1}`)

  // (c-restore) 再点恢复折行：全部块回 pre-wrap；恢复后长行续行仍对齐
  // （验收「再开启恢复折行且续行对齐」）；折行钮进卡即显——鼠标仍在卡内，
  // 显现态延续，点击前确保 hover 在场
  await firstReadCard.hover()
  await wrapBtn.click()
  await page.waitForFunction(() =>
    !document.querySelector('.vsidian-view-reading')?.classList.contains('vsidian-reading-nowrap'))
  const wrapStates = await page.evaluate(() =>
    [...document.querySelectorAll('.vsidian-reading-code-card > pre')]
      .map((pre) => getComputedStyle(pre).whiteSpace))
  assert(wrapStates.every((v) => v === 'pre-wrap'),
    `#191 再点开关应全文恢复折行，实际 ${wrapStates.join(',')}`)
  const readRewrap = await longLineMetrics('.vsidian-reading-code-line')
  assert.ok(readRewrap, '恢复折行后长行应有续行')
  assert(Math.abs(readRewrap.contX - readRewrap.firstX) < 1,
    `#191 恢复折行后续行仍与文本列对齐：${readRewrap.contX} vs ${readRewrap.firstX}`)

  // (a-live) Live 恒折行：卡片不放折行钮（CM6 lineWrapping 是编辑器级
  // facet 无法按块关）；长行续行对齐（窜行修复）+ 首行零位移
  await page.evaluate(() => window.setCodeMode('live'))
  await page.waitForSelector('.cm-line.vsidian-code-card-line')
  assert.equal(await page.evaluate(() => document.querySelectorAll('#app .vsidian-view-live .vsidian-code-card-wrap').length),
    0, '#191 Live 卡片不装配折行钮（阅读容器隐藏未销毁，选择器须限定 live 容器）')
  const liveWrap = await longLineMetrics('.cm-line.vsidian-code-card-line')
  assert.ok(liveWrap, 'live 长行应折出续行（lineWrapping 全局折行）')
  assert(Math.abs(liveWrap.contX - liveWrap.firstX) < 1,
    `#191 Live 续行首字符应与文本列对齐：续行 ${liveWrap.contX} vs 首行 ${liveWrap.firstX}`)
  assert.ok(liveWrap.lnRight !== null && liveWrap.contX > liveWrap.lnRight + 15,
    `#191 Live 续行不得窜入行号区：续行 x ${liveWrap.contX} 应 > 行号右缘+15（${liveWrap.lnRight}）`)
  assert(Math.abs(((liveWrap.lnLeft ?? -1) - liveWrap.lineLeft) - 8) < 1,
    `#191 Live 首行行号左缘应距行左缘 8px：${liveWrap.lnLeft} vs ${liveWrap.lineLeft}`)

  // ---- 跨行代码选区不越界卡内行号（#484 满宽块左界的台账外场景） ----
  // 代码卡片行的悬挂缩进（#191 padding-left + 负 text-indent）把行盒左缘
  // 留在卡内行号区：跨行选区的中间/末行满宽块左界若取行盒左缘，高亮会
  // 横穿行号 widget 区。检查矩形层几何与真实像素：字符层补绘也不得染到
  // 行号；正文折行满宽惯例保持（满宽块左界 ≈ 正文行盒左缘）。
  {
    const SEL_DOC = [
      '正文' + '长文折行观测'.repeat(28) + '段落', '',
      '```js', 'const aa = 1;', 'let bb = 2;', 'var cc = 3;', '```', '',
    ].join('\n')
    await page.evaluate((text) => window.initCode(text), SEL_DOC)
    await page.waitForSelector('.cm-line.vsidian-code-card-line')
    const codeLine1From = SEL_DOC.indexOf('const aa')
    const codeLine3From = SEL_DOC.indexOf('var cc')
    const visibleBlocks = () => page.evaluate(() =>
      [...document.querySelectorAll('.vsidian-selection-layer .vsidian-selection-background')]
        .filter((el) => el.getClientRects().length > 0)
        .map((el) => el.getBoundingClientRect().toJSON()))
    const setSelection = (anchor, head) => page.evaluate(({ anchor, head }) => {
      window.controller.getView().dispatch({ selection: { anchor, head } })
    }, { anchor, head })

    // (a) 代码跨行选区：中行满宽块不进行号区
    await page.evaluate(() => window.controller.getView().focus())
    // 先进入编辑态显出围栏，避免前后截图取到行号的不同纵坐标。
    await setSelection(codeLine1From + 6, codeLine1From + 6)
    const number = await page.locator('.cm-line', { hasText: 'let bb' })
      .locator('.vsidian-code-card-linenumber').boundingBox()
    assert.ok(number, '中间代码行的行号应可见')
    const clip = { x: Math.ceil(number.x), y: Math.floor(number.y + number.height / 2),
      width: Math.floor(number.width), height: 1 }
    const gutterBefore = await page.screenshot({ clip })
    await setSelection(codeLine1From + 6, codeLine3From + 6)
    await page.waitForFunction(() =>
      document.querySelectorAll('.vsidian-selection-layer .vsidian-selection-background:not([style*="display: none"])').length >= 3)
    const codeGeom = await page.evaluate(() => {
      const line = [...document.querySelectorAll('.cm-line.vsidian-code-card-line')]
        .find((el) => el.textContent.includes('let bb'))
      const ln = line?.querySelector('.vsidian-code-card-linenumber')
      let textX = null
      if (line) {
        const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT)
        for (let node = walker.nextNode(); node; node = walker.nextNode()) {
          if (node.parentElement.closest('.vsidian-code-card-linenumber') !== null || node.textContent === '') {
            continue
          }
          const range = document.createRange()
          range.setStart(node, 0)
          range.setEnd(node, 1)
          textX = range.getBoundingClientRect().left
          break
        }
      }
      return {
        lnLeft: ln ? ln.getBoundingClientRect().left : null,
        lnRight: ln ? ln.getBoundingClientRect().right : null,
        lineLeft: line ? line.getBoundingClientRect().left : null,
        textX,
      }
    })
    const blocks = await visibleBlocks()
    assert.ok(blocks.length >= 3, `跨行代码选区应有首/满宽/末段至少 3 块，实际 ${blocks.length}`)
    const offenders = blocks.filter((b) => codeGeom.lnLeft !== null && b.right > codeGeom.lnLeft + 0.5 && b.left < codeGeom.lnRight - 0.5)
    assert.equal(offenders.length, 0,
      `选区块不得伸入卡内行号区 [${codeGeom.lnLeft},${codeGeom.lnRight}]：${JSON.stringify(offenders)}`)
    const fullWidth = blocks.filter((b) => codeGeom.textX !== null && b.left >= codeGeom.textX - 1)
    assert.ok(fullWidth.length >= 1, `中间满宽块左界应不小于代码文本列 x（${codeGeom.textX}）：${JSON.stringify(blocks)}`)
    assert.ok((await page.screenshot({ clip })).equals(gutterBefore),
      '跨行选中代码时，中间行的行号绘制不得随选区染色')

    // (b) 正文折行满宽惯例保持：满宽块左界 ≈ 正文行盒左缘（无悬挂缩进）
    const plainFrom = SEL_DOC.indexOf('正文')
    const plainTo = SEL_DOC.indexOf('段落') + '段落'.length
    await setSelection(plainFrom + 2, plainTo)
    const plainLine = page.locator('.cm-line', { hasText: '长文折行观测' })
    const plainBox = await plainLine.boundingBox()
    assert.ok(plainBox, '正文长行应有 boundingBox')
    // 等待层更新出与正文行垂直相交的新块（旧块残留期间不得采信）
    await page.waitForFunction(({ top, bottom }) =>
      [...document.querySelectorAll('.vsidian-selection-layer .vsidian-selection-background')]
        .some((el) => {
          const r = el.getBoundingClientRect()
          return r.bottom > top + 1 && r.top < bottom - 1
        }), { top: plainBox.y, bottom: plainBox.y + plainBox.height })
    const plainGeom = plainBox.x
    const plainBlocks = await visibleBlocks()
    const inPlain = plainBlocks.filter((b) => b.bottom > plainBox.y + 1 && b.top < plainBox.y + plainBox.height - 1)
    const fullPlain = inPlain.filter((b) => Math.abs(b.left - plainGeom) < 1.5)
    assert.ok(fullPlain.length >= 1,
      `正文折行跨视觉行选区的满宽块左界应仍取行盒左缘 ${plainGeom}：${JSON.stringify(inPlain)}`)
    // 收场清选区（光标归一点）：保持场景间状态干净——跨行选区残留态
    // 曾触发换文档时反向 Range 的倒置 span 崩溃（已在 liveInstance 归一
    // 与 liveDecorations 防御两层修复，单测钉住），此处不再依赖该规避
    await setSelection(plainTo, plainTo)
  }

  // ---- #389：语言扩展的真实文字绘制（生产色板，无测试 CSS 改写） ----
  const paintColors = {
    light: { string: 'rgb(10, 48, 105)', string2: 'rgb(129, 31, 63)', number: 'rgb(9, 134, 88)', keyword: 'rgb(175, 0, 219)',
      function: 'rgb(128, 96, 0)', variableName2: 'rgb(5, 80, 174)', macroName: 'rgb(130, 80, 223)',
      comment: 'rgb(110, 119, 129)', meta: 'rgb(5, 80, 174)',
      inserted: 'rgb(34, 134, 58)', deleted: 'rgb(179, 29, 40)' },
    dark: { string: 'rgb(165, 214, 255)', string2: 'rgb(209, 105, 105)', number: 'rgb(181, 206, 168)', keyword: 'rgb(197, 134, 192)',
      function: 'rgb(220, 220, 170)', variableName2: 'rgb(121, 192, 255)', macroName: 'rgb(210, 168, 255)',
      comment: 'rgb(139, 148, 158)', meta: 'rgb(121, 192, 255)',
      inserted: 'rgb(133, 232, 157)', deleted: 'rgb(249, 117, 131)' },
  }
  const assertTokenPaint = async (scope, tokenClass, text, color, label) => {
    const selector = `${scope} .${tokenClass}`
    await page.waitForFunction(({ selector, text, color }) => {
      const paint = window.codePaint(selector, text)
      return paint?.visible === true && paint.color === color
    }, { selector, text, color })
    const paint = await page.evaluate(({ selector, text }) => window.codePaint(selector, text), { selector, text })
    assert.equal(paint?.visible, true, `${label}：目标文字应实际可见并命中绘制层`)
    assert.equal(paint?.color, color, `${label}：目标文字应使用生产词类色`)
    return paint
  }
  const languageCases = [
    { info: 'bash', id: 'shell', label: 'Shell', badge: 'SH', badgeColor: 'rgb(137, 224, 81)',
      code: 'git -C "$ROOT" status --short', text: 'git', kind: 'function' },
    { info: 'ngspice title=paint', id: 'spice', label: 'SPICE', badge: 'SP', badgeColor: 'rgb(45, 140, 140)',
      code: '.param gain=2', text: '.param', kind: 'keyword' },
    { info: 'mk', id: 'makefile', label: 'Makefile', badge: 'MK', badgeColor: 'rgb(109, 128, 134)',
      code: 'all:\n\t@echo "make recipe paint"', text: 'make recipe paint', kind: 'string' },
    { info: 'php', id: 'php', label: 'PHP', badge: 'PHP', badgeColor: 'rgb(119, 123, 180)',
      code: '$label = "plain PHP paint";', text: 'plain PHP paint', kind: 'string' },
    { info: 'gql', id: 'graphql', label: 'GraphQL', badge: 'GQL', badgeColor: 'rgb(225, 0, 152)',
      code: 'query PaintChip { chip { id } }', text: 'query', kind: 'keyword' },
    { info: 'TCL title=paint', id: 'tcl', label: 'Tcl', badge: 'Tcl', badgeColor: 'rgb(228, 204, 152)',
      code: 'set message "quoted Tcl paint"', text: 'quoted Tcl paint', kind: 'string' },
    { info: 'VHD', id: 'vhdl', label: 'VHDL', badge: 'VHD', badgeColor: 'rgb(173, 178, 203)',
      code: 'entity PaintChip is\nend entity;', text: 'entity', kind: 'keyword' },
    { info: 'properties', id: 'ini', label: 'INI', badge: 'INI', badgeColor: 'rgb(109, 128, 134)',
      code: '[paint_section]\ncolor=blue', text: '[paint_section]', kind: 'meta' },
    { info: 'patch', id: 'diff', label: 'Diff', badge: '+−', badgeColor: 'rgb(86, 138, 53)',
      code: '-removed_paint\n+added_paint', text: '+added_paint', kind: 'inserted' },
    ...['diff&cpp', 'C++ & DIFF title=paint'].map(info => ({
      info, id: 'diff', label: 'Diff & C++', badge: '+−', badgeColor: 'rgb(86, 138, 53)',
      code: '-int x = 127;\n+int x = 256;\n return x;', text: '256', kind: 'number',
    })),
    { info: 'PGSQL title=paint', id: 'postgresql', label: 'PostgreSQL', badge: 'PG', badgeColor: 'rgb(227, 140, 0)',
      code: 'SELECT $tag$postgres -- paint$tag$;', text: 'postgres -- paint', kind: 'string' },
    { info: 'MYSQL', id: 'mysql', label: 'MySQL', badge: 'My', badgeColor: 'rgb(227, 140, 0)',
      code: 'SELECT `paint name`; # mysql paint', text: '# mysql paint', kind: 'comment' },
    { info: 'SQLITE', id: 'sqlite', label: 'SQLite', badge: 'Lite', badgeColor: 'rgb(227, 140, 0)',
      code: 'SELECT [sqlite paint] FROM records;', text: '[sqlite paint]', kind: 'string2' },
    { info: 'JSONC', id: 'jsonc', label: 'JSONC', badge: '{c}', badgeColor: 'rgb(168, 185, 204)',
      code: '{"key": 1, /* jsonc paint */}', text: 'jsonc paint', kind: 'comment' },
    { info: 'JSON5', id: 'json5', label: 'JSON5', badge: '{5}', badgeColor: 'rgb(168, 185, 204)',
      code: "{unquoted: +.5, label: 'json5 paint',}", text: '+.5', kind: 'number' },
  ]
  for (const theme of ['light', 'dark']) {
    await page.evaluate((theme) => {
      document.body.classList.toggle('vscode-dark', theme === 'dark')
      document.body.classList.toggle('vscode-light', theme === 'light')
      document.body.style.setProperty('--vscode-editor-foreground', theme === 'dark' ? '#d4d4d4' : '#1f2328')
      document.body.style.setProperty('--vscode-editor-background', theme === 'dark' ? '#1e1e1e' : '#ffffff')
    }, theme)
    for (const language of languageCases) {
      const source = ['Language paint.', '', `\`\`\`${language.info}`, language.code, '```', '', 'Tail.'].join('\n')
      await page.evaluate((source) => window.initCode(source), source)
      for (const mode of ['live', 'reading', 'live']) {
        await page.evaluate((mode) => window.setCodeMode(mode), mode)
        await page.evaluate((offset) => window.locateCode(offset), source.indexOf(language.text))
        const scope = `#app .vsidian-view-${mode}`
        const label = `#389/#391 ${theme}/${mode}/${language.id}`
        await assertTokenPaint(scope, `tok-${language.kind}`, language.text, paintColors[theme][language.kind], label)
        if (language.id === 'shell') {
          await assertTokenPaint(scope, 'tok-variableName2', '$ROOT', paintColors[theme].variableName2, label)
          await assertTokenPaint(scope, 'tok-macroName', '--short', paintColors[theme].macroName, label)
        }
        const header = `${scope} .vsidian-code-card-header[data-vsidian-code-lang="${language.id}"]`
        await page.locator(header).scrollIntoViewIfNeeded()
        const badge = await page.evaluate(({ header, badge }) =>
          window.codePaint(`${header} .vsidian-code-card-header-icon`, badge), { header, badge: language.badge })
        assert.equal(badge?.visible, true, `${label}：语言字形徽标应实际绘制`)
        assert.equal(badge?.color, language.badgeColor, `${label}：徽标应使用对应语言色`)
        assert.equal(await page.locator(`${header} .vsidian-code-card-header-label`).evaluate((el) =>
          el.lastChild?.textContent), language.label, `${label}：首词/别名应显示规范标签`)
        if (language.label === 'Diff') {
          const removed = await assertTokenPaint(scope, 'tok-deleted', '-removed_paint', paintColors[theme].deleted, label)
          const added = await assertTokenPaint(scope, 'tok-inserted', '+added_paint', paintColors[theme].inserted, label)
          assert.notEqual(removed.color, added.color, `${label}：增删文本必须肉眼可区分`)
        }
        if (language.id === 'diff') {
          if (language.kind === 'number') {
            await assertTokenPaint(scope, 'tok-number', '127', paintColors[theme].number, label)
            assert.equal(await page.locator(`${scope} :is(.tok-inserted, .tok-deleted)`).count(), 0)
          }
          const rows = await page.locator(`${scope} .vsidian-code-card-line:not(.vsidian-code-card-edge-top, .vsidian-code-card-edge-bottom)`)
            .evaluateAll(lines => lines.map(line => ({
              background: getComputedStyle(line).backgroundImage,
              width: line.getBoundingClientRect().width,
              textWidth: line.querySelector('[class*="tok-"]')?.getBoundingClientRect().width,
            })))
          assert.equal(rows.length, language.code.split('\n').length, label)
          for (const row of rows.slice(0, 2)) {
            assert.match(row.background, /linear-gradient/, label)
            assert.ok(row.width > row.textWidth + 100, `${label}：底色应延伸至短行文字以外`)
          }
          assert.notEqual(rows[0].background, rows[1].background, label)
          if (rows[2]) assert.equal(rows[2].background, 'none', label)
        }
      }
    }
  }

  // 新语言仍遵守既有两个独立开关：禁高亮仍可读，关卡片仍保留高亮。
  const settingsSource = '```tcl\nset message "settings Tcl paint"\n```'
  await page.evaluate((source) => window.initCode(source), settingsSource)
  for (const mode of ['live', 'reading']) {
    await page.evaluate((mode) => window.setCodeMode(mode), mode)
    await page.evaluate((offset) => window.locateCode(offset), settingsSource.indexOf('settings Tcl paint'))
    const scope = `#app .vsidian-view-${mode}`
    await page.evaluate(() => window.controller.handleHostMessage({ kind: 'settings.snapshot',
      values: { 'codeblock.card': true, 'codeblock.highlight': false } }))
    const rawSelector = `${scope} ${mode === 'live' ? '.cm-line' : '.vsidian-reading-code-line'}`
    await page.waitForFunction(({ rawSelector, scope }) =>
      window.codePaint(rawSelector, 'settings Tcl paint')?.visible === true &&
      document.querySelectorAll(`${scope} [class*="tok-"]`).length === 0, { rawSelector, scope })
    await page.evaluate(() => window.controller.handleHostMessage({ kind: 'settings.snapshot',
      values: { 'codeblock.card': false, 'codeblock.highlight': true } }))
    await assertTokenPaint(scope, 'tok-string', 'settings Tcl paint', paintColors.dark.string,
      `#389 ${mode} 关闭卡片仍真实高亮`)
    assert.equal(await page.locator(`${scope} .vsidian-code-card-header`).count(), 0,
      '#389 关闭卡片后不得残留工具条')
    await page.evaluate(() => window.controller.handleHostMessage({ kind: 'settings.snapshot',
      values: { 'codeblock.card': true, 'codeblock.highlight': true } }))
    await assertTokenPaint(scope, 'tok-string', 'settings Tcl paint', paintColors.dark.string,
      `#389 ${mode} 设置恢复后真实高亮`)
  }

  // 完整围栏上下文：第 65 行在第二片，首片开头的多行状态必须仍在。
  // 末尾加入足够多的段落，使定位离开后目标 DOM 确实卸载（不是隐藏）。
  const chunkCases = [
    { info: 'gql', open: '"""paint_open', close: '"""\ntype Chip { id: ID! }',
      marker: 'paint_graphql_after_sixty', kind: 'string' },
    { info: 'php', open: '<?php /* paint_open', close: '*/ echo 1; ?>',
      marker: 'paint_php_after_sixty', kind: 'comment' },
    { info: 'kotlin', open: '/* paint_open', close: '*/\nval after = 7',
      marker: 'paint_comment_after_sixty', kind: 'comment' },
    { info: 'toml', open: 'message = """paint_open', close: '"""',
      marker: 'paint_string_after_sixty', kind: 'string' },
    { info: 'jsonc', open: '{ /* paint_open', close: '*/ "after": 2}',
      marker: 'paint_jsonc_after_sixty', kind: 'comment' },
    { info: 'json5', open: '{key: "paint_open\\', fill: '\\', close: 'closing", after: 2}',
      marker: 'paint_json5_after_sixty', kind: 'string' },
    { info: 'postgresql', open: 'SELECT $tag$paint_open', close: 'closing$tag$;',
      marker: 'paint_postgres_after_sixty', kind: 'string' },
  ]
  for (const sample of chunkCases) {
    const source = ['Cross-chunk paint.', '', `\`\`\`${sample.info}`, sample.open,
      ...Array.from({ length: 63 }, (_, i) => `context filler ${i + 2}${sample.fill ?? ""}`),
      sample.marker + (sample.fill ?? ''), sample.close, '```', '',
      ...Array.from({ length: 160 }, (_, i) => `Distant paragraph ${i}.\n`),
      'far_remount_anchor'].join('\n')
    await page.evaluate((source) => window.initCode(source), source)
    for (const mode of ['live', 'reading', 'live']) {
      await page.evaluate((mode) => window.setCodeMode(mode), mode)
      await page.evaluate((offset) => window.locateCode(offset), source.indexOf(sample.marker))
      const paint = await assertTokenPaint(`#app .vsidian-view-${mode}`, `tok-${sample.kind}`,
        sample.marker, paintColors.dark[sample.kind], `#389 ${mode} 跨片 ${sample.info}`)
      // 卡内行号 2026-10 起仅 Live：跨片定位以行号锚定时只在 live 断言，
      // reading 侧断言行号缺席（跨片上下文本身由 token 着色验证）
      if (mode === 'live') {
        assert.equal(paint.lineNumber, '65', '#389 跨片仍保持原文第 65 行行号')
      } else {
        assert.equal(paint.lineNumber, null, '#389 阅读侧无卡内行号（2026-10 退场）')
      }
      if (mode === 'reading') {
        await page.evaluate((marker) => {
          window.previousCodeToken = [...document.querySelectorAll('.vsidian-view-reading [class*="tok-"]')]
            .find((el) => el.textContent.includes(marker))
        }, sample.marker)
        await page.evaluate((offset) => window.locateCode(offset), source.indexOf('far_remount_anchor'))
        await page.waitForFunction(() => window.previousCodeToken && !window.previousCodeToken.isConnected)
        await page.evaluate((offset) => window.locateCode(offset), source.indexOf(sample.marker))
        const remounted = await assertTokenPaint('#app .vsidian-view-reading', `tok-${sample.kind}`,
          sample.marker, paintColors.dark[sample.kind], `#389 重挂 ${sample.info}`)
        assert.equal(remounted.lineNumber, null, '#389 阅读侧重挂后同样无卡内行号')
      }
    }
    assert.equal(await page.evaluate(() => window.controller.getView().state.doc.toString()), source,
      '#389 模式切换与视口回收不得改写围栏源码')
  }

  // 整块 4096/4097 边界：第二片不得因仅看到 60 行而绕过降级。
  for (const lineCount of [4096, 4097]) {
    const body = Array.from({ length: lineCount }, (_, i) =>
      i === 64 ? 'set message "paint_limit_after_sixty"' : `# limit filler ${i + 1}`)
    const source = ['```tcl', ...body, '```'].join('\n')
    await page.evaluate((source) => window.initCode(source), source)
    // 4096 轮结束于 reading 隐藏态：4097 全文装载时隐藏 Live 容器不得因 !inView 整篇挂载数千行
    const mountedLiveLines = await page.evaluate(() => document.querySelectorAll('#app .vsidian-view-live .cm-line').length)
    assert.ok(mountedLiveLines < 300,
      `#389 ${lineCount} 行全文装载后 Live 视口应保持虚拟化有界（实际挂载 ${mountedLiveLines} 行）`)
    for (const mode of ['live', 'reading']) {
      await page.evaluate((mode) => window.setCodeMode(mode), mode)
      await page.evaluate((offset) => window.locateCode(offset), source.indexOf('paint_limit_after_sixty'))
      const scope = `#app .vsidian-view-${mode}`
      if (lineCount === 4096) {
        const paint = await assertTokenPaint(scope, 'tok-string', 'paint_limit_after_sixty',
          paintColors.dark.string, `#389 ${mode} 4096 行边界`)
        if (mode === 'live') {
          assert.equal(paint.lineNumber, '65', '#389 边界内着色保持原行号')
        } else {
          assert.equal(paint.lineNumber, null, '#389 阅读侧边界内无卡内行号')
        }
      } else {
        const selector = `${scope} ${mode === 'live' ? '.cm-line' : '.vsidian-reading-code-line'}`
        await page.waitForFunction(({ selector, scope }) => {
          const raw = window.codePaint(selector, 'paint_limit_after_sixty')
          return raw?.visible === true && raw.color === 'rgb(212, 212, 212)' &&
            document.querySelectorAll(`${scope} [class*="tok-"]`).length === 0
        }, { selector, scope })
        const raw = await page.evaluate((selector) =>
          window.codePaint(selector, 'paint_limit_after_sixty'), selector)
        if (mode === 'live') {
          assert.equal(raw.lineNumber, '65', '#389 降级仍显示原文与原行号')
        } else {
          assert.equal(raw.lineNumber, null, '#389 阅读侧降级同样无卡内行号')
        }
      }
    }
    assert.equal(await page.evaluate(() => window.controller.getView().state.doc.toString()), source,
      '#389 超大围栏高亮降级不得删改源码')
  }

  // #389：窄窗中同一 token 折成两行，整体包围盒中心落在行间空隙。
  // 实际文字仍着色；宿主收到的 view.state.paint 也必须报它可见。
  const recipe = 'make recipe paint'
  const recipeSource = ['Makefile', '', '```mk', 'all:', '\t@echo "make recipe paint"', '```'].join('\n')
  await page.setViewportSize({ width: 302, height: 640 })
  await page.evaluate(({ text, offset }) => {
    window.initCode(text)
    window.setCodeMode('live')
    window.locateCode(offset)
  }, { text: recipeSource, offset: recipeSource.indexOf(recipe) })
  await assertTokenPaint('#app .vsidian-view-live', 'tok-string', recipe, paintColors.dark.string, '#389 折行 Makefile')
  const wrappedRecipe = await page.evaluate(marker => {
    const token = [...document.querySelectorAll('.cm-content .tok-string')].find(el => el.textContent.includes(marker))
    const box = token.getBoundingClientRect()
    return {
      lines: token.getClientRects().length,
      centerHit: token.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)),
      sample: window.reportCodePaint()?.find(sample => sample.text.includes(marker)),
    }
  }, recipe)
  assert.equal(wrappedRecipe.lines, 2, '#389 夹具必须恰好折成两段')
  assert.equal(wrappedRecipe.centerHit, false, '#389 夹具的整体中心必须落空')
  assert.deepEqual(wrappedRecipe.sample,
    { text: `"${recipe}"`, classes: 'tok-string', color: paintColors.dark.string, visible: true },
    '#389 真正绘制的折行 token 不得报不可见')
  await page.setViewportSize({ width: 760, height: 640 })

  // 同一围栏的续片不占额外行高：切片前后的两行应像同片相邻行一样贴合。
  const seamRows = Array.from({ length: 1200 }, (_, i) =>
    `console.log("SCROLL-${String(i + 1).padStart(4, '0')}");`)
  const seamSource = ['```js', ...seamRows, '```', '',
    '```js', 'console.log("下一段代码");', '```', '', '## 已到达代码块后正文'].join('\n')
  await page.evaluate((source) => {
    window.initCode(source)
    window.setCodeMode('reading')
  }, seamSource)
  const readingLine = '.vsidian-view-reading .vsidian-reading-code-line'
  const beforeSeam = page.locator(readingLine, { hasText: 'SCROLL-0059' })
  const afterSeam = page.locator(readingLine, { hasText: 'SCROLL-0060' })
  const assertSeam = async () => {
    await beforeSeam.scrollIntoViewIfNeeded()
    await page.waitForFunction((selector) => window.codePaint(selector, 'SCROLL-0060')?.visible, readingLine)
    const before = await beforeSeam.boundingBox()
    const after = await afterSeam.boundingBox()
    const gap = after.y - (before.y + before.height)
    assert.ok(Math.abs(gap) < 1, `同一围栏的第 59/60 行之间不应有留白或标题栏，实际间隔 ${gap}px`)
    return after
  }
  const seamBox = await assertSeam()
  const continuationStart = seamSource.indexOf(seamRows[59])
  const continuation = page.locator(`.vsidian-view-reading .vsidian-reading-code-card[data-vsidian-src-start="${continuationStart}"]`)
  const label = continuation.locator('.vsidian-code-card-header-label')
  const fold = continuation.locator('button.vsidian-code-card-fold')
  const wrap = continuation.locator('button.vsidian-code-card-wrap')
  await page.mouse.move(0, 0)
  // 验证 v1.10.0 的卡壳变量仍能真正上色。扫描接缝两侧，左右竖边与内侧底色
  // 连续，排除只移除卡间距却留下横线或圆角缺口的实现。
  const oldSnippet = await page.addStyleTag({ content: `
    #app .vsidian-reading-code-card {
      --vsidian-code-card-background: rgb(37, 48, 59);
      --vsidian-code-card-border: rgb(108, 127, 145);
    }` })
  const shell = await continuation.boundingBox()
  const strip = await page.screenshot({ clip: {
    x: Math.round(shell.x), y: Math.floor(seamBox.y) - 3, width: Math.round(shell.width), height: 7,
  } })
  const seamPixels = await page.evaluate(async (base64) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${base64}`)).blob())
    const canvas = document.createElement('canvas')
    canvas.width = bitmap.width
    canvas.height = bitmap.height
    const ctx = canvas.getContext('2d')
    ctx.drawImage(bitmap, 0, 0)
    return Array.from({ length: canvas.height }, (_, y) =>
      [0, 8, canvas.width - 9, canvas.width - 1].map((x) => [...ctx.getImageData(x, y, 1, 1).data.slice(0, 3)]))
  }, strip.toString('base64'))
  assert.ok(seamPixels.every(([left, leftInside, rightInside, right]) =>
    [left, right].every(rgb => rgb.join() === '108,127,145') &&
    [leftInside, rightInside].every(rgb => rgb.join() === '37,48,59')),
    `切片边界的两条竖边与底色应连续：${JSON.stringify(seamPixels)}`)
  await oldSnippet.evaluate((style) => style.remove())
  await page.screenshot({ path: artifactPath(root, 'codeCardChrome/reading-seam.png'), clip: {
    x: Math.round(shell.x), y: Math.floor(seamBox.y - seamBox.height * 4),
    width: Math.round(shell.width), height: Math.round(seamBox.height * 8),
  } })

  await afterSeam.hover()
  assert.equal(await label.isVisible(), false, '悬停续片也不应重复绘制语言标题')
  await continuation.locator('button.vsidian-code-card-copy').click()
  assert.equal(await page.evaluate(() => window.readCodeCopy()), seamRows.slice(59, 119).join('\n'),
    '续片复制仍只取该片，不应误复制首片或整段')
  const toggleBox = await fold.boundingBox()
  await fold.click()
  assert.equal(await afterSeam.isVisible(), false, '折叠续片后代码应隐藏')
  assert.equal(await beforeSeam.isVisible(), true, '折叠续片不得隐藏前一片')
  assert.equal(await label.isVisible(), true, '折叠的续片应保留可辨认的展开入口')
  await page.mouse.click(toggleBox.x + toggleBox.width / 2, toggleBox.y + toggleBox.height / 2)
  await afterSeam.waitFor({ state: 'visible' })
  await page.mouse.move(0, 0)
  await wrap.focus()
  assert.equal(await wrap.evaluate((button) => {
    const box = button.getBoundingClientRect()
    return button.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2))
  }), true, '键盘聚焦续片按钮后，浮条应真实显示且可命中')
  await wrap.press('Enter')
  assert.equal(await page.locator('.vsidian-view-reading.vsidian-reading-nowrap').count(), 1,
    '从续片仍可关闭全文代码块折行')
  await afterSeam.hover()
  await wrap.click()

  // 用实际滚轮跨过全部切片；独立围栏仍有自己的标题，返回首片重挂后接缝不复发。
  await page.mouse.move(seamBox.x + 32, seamBox.y)
  const reachedCodeTail = () => page.evaluate(() =>
    window.codePaint('.vsidian-view-reading h2', '已到达代码块后正文')?.visible === true)
  for (let step = 0; step < 45 && !await reachedCodeTail(); step++) {
    await page.mouse.wheel(0, 900)
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  }
  assert.equal(await reachedCodeTail(), true, '在 1200 行代码块上滚动应能到达后续正文')
  const lastCodeLine = page.locator(readingLine, { hasText: 'SCROLL-1200' })
  const paddingAfterCode = (locator) => locator.evaluate((line) => {
    const card = line.closest('.vsidian-reading-code-card')
    return card.getBoundingClientRect().bottom - line.getBoundingClientRect().bottom -
      parseFloat(getComputedStyle(card).borderBottomWidth)
  })
  const shortTailPadding = await paddingAfterCode(lastCodeLine)
  await lastCodeLine.hover()
  const shortTailActions = await lastCodeLine.evaluate((line) => {
    const card = line.closest('.vsidian-reading-code-card')
    const pre = line.closest('pre').getBoundingClientRect()
    const buttons = [...card.querySelectorAll('button')]
    return buttons.length === 3 && buttons.every((button) => {
      const r = button.getBoundingClientRect()
      return r.left >= pre.right && r.bottom <= card.getBoundingClientRect().bottom &&
        button.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
    })
  })
  assert.equal(await page.locator('.vsidian-view-reading .vsidian-reading-code-card', { hasText: '下一段代码' })
    .locator('.vsidian-code-card-header-label').isVisible(), true, '独立围栏仍应有标题栏')
  assert.equal(await beforeSeam.count(), 0, '滚出视口后首片应真的卸载')
  await page.evaluate((offset) => window.locateCode(offset), seamSource.indexOf('SCROLL-0059'))
  await assertSeam()

  // 窄窗长行、复制反馈及只有闭围栏的尾片：不能用无接缝换取文字失去命中。
  await page.setViewportSize({ width: 302, height: 640 })
  const longToken = 'abcdefghijklmnopqrstuvwxyz'.repeat(7)
  const shortTail = ['```js', ...Array.from({ length: 119 }, (_, i) =>
    i === 59 ? `console.log("${longToken}");` : `console.log(${i + 1});`), '```', '', '## 代码块后正文'].join('\n')
  await page.evaluate(source => window.initCode(source), shortTail)
  const narrowLine = page.locator(readingLine, { hasText: longToken })
  await narrowLine.hover({ position: { x: 8, y: 10 } })
  const textHittable = await narrowLine.evaluate((line) => {
    const token = line.querySelector('.tok-string')
    const rect = token.getClientRects()[0]
    const y = rect.top + rect.height / 2
    for (let x = rect.left + 1; x < rect.right - 1; x += 4) {
      if (!line.contains(document.elementFromPoint(x, y))) return false
    }
    return true
  })
  const narrowCard = page.locator('.vsidian-reading-code-card', { hasText: longToken })
  const narrowWrap = narrowCard.locator('button.vsidian-code-card-wrap')
  await narrowWrap.click()
  const nowrapSeparated = await narrowCard.evaluate((card) => {
    const pre = card.querySelector('pre')
    const header = card.querySelector('.vsidian-code-card-header')
    return getComputedStyle(pre).whiteSpace === 'pre' && pre.scrollWidth > pre.clientWidth &&
      pre.getBoundingClientRect().right <= header.getBoundingClientRect().left
  })
  await narrowWrap.click()
  const narrowCopy = narrowCard.locator('button.vsidian-code-card-copy')
  await narrowCopy.click()
  await page.mouse.move(0, 0)
  const copyFeedbackVisible = await narrowCopy.evaluate((button) =>
    getComputedStyle(button.closest('.vsidian-code-card-header')).opacity !== '0' &&
    getComputedStyle(button.querySelector('.vsidian-code-card-copy-icon-check')).display !== 'none')
  await page.evaluate((offset) => window.locateCode(offset), shortTail.indexOf('代码块后正文'))
  const closeOnly = page.locator(`.vsidian-reading-code-card[data-vsidian-src-start="${shortTail.lastIndexOf('```')}"]`)
  await closeOnly.waitFor({ state: 'attached' })
  assert.deepEqual({ textHittable, nowrapSeparated, copyFeedbackVisible, emptyTailButtons: await closeOnly.locator('button').count() },
    { textHittable: true, nowrapSeparated: true, copyFeedbackVisible: true, emptyTailButtons: 0 },
    '窄窗文字仍可命中，退出悬停后仍绘制已复制反馈，只含闭围栏的尾片不放置按钮')
  const tallLineTheme = await page.addStyleTag({ content: '#app .vsidian-view-reading { --vsidian-reading-line-height: 48px; }' })
  await page.evaluate((offset) => window.locateCode(offset), shortTail.indexOf(longToken))
  await narrowLine.hover({ position: { x: 8, y: 10 } })
  const tallFold = page.locator(`.vsidian-reading-code-card[data-vsidian-src-start="${shortTail.indexOf(`console.log("${longToken}");`)}"]`)
    .locator('button.vsidian-code-card-fold')
  const foldOffset = (locator) => locator.evaluate((button) => {
    const r = button.getBoundingClientRect()
    const card = button.closest('.vsidian-reading-code-card').getBoundingClientRect()
    return { x: r.left - card.left, y: r.top - card.top }
  })
  const expandedOffset = await foldOffset(tallFold)
  await tallFold.click()
  const foldedOffset = await foldOffset(tallFold)
  await tallFold.click()
  await tallLineTheme.evaluate((style) => style.remove())
  assert.deepEqual({ shortTailPadding, shortTailActions, foldShift: foldedOffset.y - expandedOffset.y },
    { shortTailPadding: 8, shortTailActions: true, foldShift: 0 },
    '一行尾片不被按钮撑高且按钮不越界；自定义行高不改变折叠钮的位置')

  await page.evaluate((source) => {
    window.initCode(source)
    window.controller.handleHostMessage({ kind: 'settings.snapshot', values: { 'editor.readableLineWidth': 80 } })
    window.locateCode(source.indexOf('SCROLL-1200'))
  }, seamSource)
  await page.locator('.vsidian-reading-code-card', { hasText: 'SCROLL-1200' }).hover({ position: { x: 4, y: 8 } })
  const readableAt80 = await lastCodeLine.evaluate((line) => {
    const pre = line.closest('pre')
    const card = pre.parentElement
    const toolbar = card.querySelector('.vsidian-code-card-header')
    const range = document.createRange()
    const firstText = document.createTreeWalker(line, NodeFilter.SHOW_TEXT).nextNode()
    range.setStart(firstText, 0)
    range.setEnd(firstText, 1)
    const glyph = range.getBoundingClientRect()
    return pre.getBoundingClientRect().right <= toolbar.getBoundingClientRect().left &&
      line.contains(document.elementFromPoint(glyph.x + glyph.width / 2, glyph.y + glyph.height / 2))
  })
  const narrowTailFold = page.locator(`.vsidian-reading-code-card[data-vsidian-src-start="${seamSource.indexOf(seamRows.at(-1))}"]`)
    .locator('button.vsidian-code-card-fold')
  const narrowExpanded = await foldOffset(narrowTailFold)
  await narrowTailFold.click()
  assert.deepEqual(await foldOffset(narrowTailFold), narrowExpanded, '80px 阅读列中标题不应挤走折叠钮')
  await narrowTailFold.click()
  const smallFontTheme = await page.addStyleTag({ content:
    '#app .vsidian-view-reading { --vsidian-reading-font-size: 8px; --vsidian-reading-line-height: 1.5; }' })
  const smallFontSource = ['```js', ...Array.from({ length: 123 }, (_, i) => `console.log(${i + 1});`), '```'].join('\n')
  await page.evaluate((source) => {
    window.initCode(source)
    window.controller.handleHostMessage({ kind: 'settings.snapshot', values: { 'editor.readableLineWidth': 0 } })
    window.locateCode(source.indexOf('console.log(123)'))
  }, smallFontSource)
  const smallFontTailPadding = await paddingAfterCode(page.locator(readingLine, { hasText: 'console.log(123)' }))
  await smallFontTheme.evaluate((style) => style.remove())
  assert.deepEqual({ readableAt80, smallFontTailPadding }, { readableAt80: true, smallFontTailPadding: 8 },
    '80px 阅读列中代码与工具不可相交；8px 字号的四行尾片仍不被按钮撑高')
  await page.setViewportSize({ width: 760, height: 640 })

  // Markdown hover/embed 的共用 RefContentInstance 装配：朴素 code 路径也
  // 必须读取整块上下文。这里不伪造 token DOM，也不复制阅读增强逻辑。
  const refSource = ['```toml', 'message = """paint_open',
    ...Array.from({ length: 63 }, (_, i) => `reference filler ${i + 2}`),
    'paint_reference_after_sixty', '"""', '```'].join('\n')
  for (let mount = 0; mount < 2; mount++) {
    await page.evaluate(({ source, offset }) => window.mountCodeReference(source, offset),
      { source: refSource, offset: refSource.indexOf('paint_reference_after_sixty') })
    await assertTokenPaint('#code-reference-surface', 'tok-string', 'paint_reference_after_sixty',
      paintColors.dark.string, `#389 Markdown 引用 ${mount === 0 ? '首次挂载' : '重新挂载'}`)
  }

  // 已挂载引用的高亮开关：只改变 token 子节点，不能用重挂整篇恢复颜色。
  // 控制器到 hover/embed 的路由由控制器单测覆盖；这里直驱同一 mount 刷新口，
  // 验证生产朴素 code 的实际绘制，以及用户正在阅读的位置和节点不变。
  const referenceBefore = await page.evaluate(() => {
    const surface = document.getElementById('code-reference-surface')
    const code = [...surface.querySelectorAll('pre > code')]
      .find((el) => el.textContent.includes('paint_reference_after_sixty'))
    const block = code.closest('.vsidian-reading-block')
    window.referencePaintBefore = { surface, code, block, pre: code.parentElement,
      text: code.textContent, scrollTop: surface.scrollTop }
    return { scrollTop: surface.scrollTop,
      color: window.codePaint('#code-reference-surface .tok-string', 'paint_reference_after_sixty')?.color }
  })
  assert.ok(referenceBefore.scrollTop > 0, '#389 引用热切换必须覆盖已滚动到后片的阅读位置')
  for (const enabled of [false, true]) {
    await page.evaluate((enabled) => window.setCodeReferenceHighlight(enabled), enabled)
    if (enabled) {
      await assertTokenPaint('#code-reference-surface', 'tok-string', 'paint_reference_after_sixty',
        referenceBefore.color, '#389 引用原地恢复高亮应还原原词类色')
    } else {
      await page.waitForFunction(() => {
        const paint = window.codePaint('#code-reference-surface pre > code', 'paint_reference_after_sixty')
        return paint?.visible === true && paint.color === 'rgb(212, 212, 212)' &&
          document.querySelectorAll('#code-reference-surface [class*="tok-"]').length === 0
      })
    }
    const after = await page.evaluate(() => {
      const before = window.referencePaintBefore
      const surface = document.getElementById('code-reference-surface')
      const code = [...surface.querySelectorAll('pre > code')]
        .find((el) => el.textContent.includes('paint_reference_after_sixty'))
      return { sameSurface: surface === before.surface, sameCode: code === before.code,
        samePre: code?.parentElement === before.pre,
        sameBlock: code?.closest('.vsidian-reading-block') === before.block,
        sameText: code?.textContent === before.text, scrollDelta: surface.scrollTop - before.scrollTop,
        headers: surface.querySelectorAll('.vsidian-code-card-header').length }
    })
    assert.ok(after.sameSurface && after.sameBlock && after.samePre && after.sameCode,
      `#389 引用开关不得重挂 surface/block/pre/code：${JSON.stringify(after)}`)
    assert.ok(after.sameText, '#389 引用开关不得改写朴素代码原文')
    assert.ok(Math.abs(after.scrollDelta) < 1, `#389 引用开关不得改变滚动位置：${after.scrollDelta}`)
    assert.equal(after.headers, 0, '#389 引用高亮切换仍保留无卡片工具条的原形态')
  }

  for (const language of languageCases.filter((sample) => ['postgresql', 'mysql', 'sqlite', 'jsonc', 'json5'].includes(sample.id))) {
    const source = `\`\`\`${language.info}\n${language.code}\n\`\`\``
    await page.evaluate((source) => window.mountCodeReference(source, 0), source)
    await assertTokenPaint('#code-reference-surface', `tok-${language.kind}`, language.text,
      paintColors.dark[language.kind], `#391 Markdown reference/${language.id}`)
  }

  // 释放首张测试页，避免多页同时驻留后台观察器与画布
  await page.close()

  // Markdown remains executable by neither the link handler nor the task
  // widget. Observe actual glyphs and pixels, including a lazy quote row.
  const mdPage = await browser.newPage({ viewport: { width: 760, height: 640 } })
  mdPage.on('pageerror', (error) => errors.push(error.message))
  await mdPage.setContent('<div id="app"></div>')
  await mdPage.addStyleTag({ path: output.replace(/\.js$/, '.css') })
  await loadFixtureScript(mdPage, output)
  const mdBody = [
    '## Keep the source', '', '> Quote with **bold text**', 'Lazy quote line', '',
    '***Combined style*** with ~~deletion~~ and ==highlight==.',
    'Inline code: `**literal**`.', '', '- [x] Task example', '', '1. List example', '',
    '[Link label](https://example.test) and <https://example.test/demo>', '', '---',
  ].join('\n')
  const mdSource = ['Before Markdown.', '', '```MD title=example', mdBody, '```', '', 'After Markdown.'].join('\n')
  await mdPage.evaluate((source) => window.initCode(source), mdSource)
  const samplePaint = (scope, sel, word) => mdPage.evaluate(({ selector, word }) =>
    window.codePaint(selector, word), { selector: `${scope} ${sel}`, word })
  const setMdSettings = (values) => mdPage.evaluate((values) =>
    window.controller.handleHostMessage({ kind: 'settings.snapshot', values }), values)
  const quotePaint = (data) => mdPage.evaluate(async (data) => {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${data}`)).blob())
    const canvas = document.createElement('canvas')
    canvas.width = bitmap.width
    canvas.height = bitmap.height
    const ctx = canvas.getContext('2d')
    ctx.drawImage(bitmap, 0, 0)
    return [...ctx.getImageData(bitmap.width - 12, Math.floor(bitmap.height / 2), 1, 1).data.slice(0, 3)]
  }, data.toString('base64'))
  for (const theme of ['dark', 'light']) {
    const dark = theme === 'dark'
    const tints = dark
      ? { foreground: '#d4d4d4', background: '#1e1e1e', card: '32, 37, 45', quote: '54, 65, 82', heading: '134, 185, 241',
        mark: '110, 88, 27', inline: '58, 66, 79', link: '129, 193, 255', list: '169, 180, 201', rule: '120, 128, 148' }
      : { foreground: '#262b33', background: '#ffffff', card: '246, 248, 250', quote: '231, 238, 248', heading: '31, 85, 145',
        mark: '255, 225, 137', inline: '224, 231, 240', link: '11, 92, 173', list: '77, 90, 111', rule: '105, 115, 134' }
    await mdPage.evaluate(({ dark, tints }) => {
      document.body.classList.toggle('vscode-dark', dark)
      document.body.classList.toggle('vscode-light', !dark)
      document.body.style.setProperty('--vscode-editor-background', tints.background)
      document.body.style.setProperty('--vscode-editor-foreground', tints.foreground)
    }, { dark, tints })
    const snippet = await mdPage.addStyleTag({ content: `#app {
      --vsidian-code-card-background: rgb(${tints.card});
      --vscode-textBlockQuote-background: rgb(${tints.quote});
      --h2-color: rgb(${tints.heading});
      --text-highlight-bg: rgb(${tints.mark});
      --vsidian-live-code-background: rgb(${tints.inline});
      --vscode-textLink-foreground: rgb(${tints.link});
      --vscode-descriptionForeground: rgb(${tints.list});
      --vsidian-hr-color: rgb(${tints.rule});
    }` })
    for (const mode of ['live', 'reading']) {
      const scope = `.vsidian-view-${mode}`
      await mdPage.evaluate((mode) => window.setCodeMode(mode), mode)
      await mdPage.waitForFunction((scope) => window.codePaint(`${scope} .tok-md-strong`, 'Combined style')?.visible, scope)
      const assertPaint = async (kind, word, properties) => {
        const paint = await samplePaint(scope, `.tok-md-${kind}`, word)
        assert.ok(paint?.visible, `${mode}/${theme} should paint ${word}`)
        for (const [prop, expected] of Object.entries(properties)) assert.equal(paint[prop], expected, `${mode}/${theme}: ${word} ${prop}`)
        return paint
      }
      const heading = await assertPaint('heading-2', 'Keep the source', { color: `rgb(${tints.heading})`, fontWeight: '600' })
      const emphasis = await assertPaint('emphasis', 'Combined style', { fontStyle: 'italic', fontWeight: '700' })
      assert.equal(heading.fontSize, emphasis.fontSize)
      await assertPaint('strike', 'deletion', { textDecorationLine: 'line-through' })
      await assertPaint('highlight', 'highlight', { backgroundColor: `rgb(${tints.mark})` })
      await assertPaint('inline-code', '**literal**', { backgroundColor: `rgb(${tints.inline})`, fontWeight: '400' })
      await assertPaint('list', '[x]', { color: `rgb(${tints.list})` })
      await assertPaint('list', '1.', { color: `rgb(${tints.list})` })
      await assertPaint('link', 'Link label', { color: `rgb(${tints.link})` })
      await assertPaint('link', 'https://example.test/demo', { color: `rgb(${tints.link})` })
      await assertPaint('rule', '---', { color: `rgb(${tints.rule})` })
      const row = mdPage.locator(`${scope} .vsidian-md-code-quote-line`, { hasText: 'Lazy quote line' })
      assert.deepEqual(await quotePaint(await row.screenshot()), tints.quote.split(', ').map(Number))
      if (mode === 'live') {
        await mdPage.locator(`${scope} .tok-md-strong`, { hasText: 'Combined style' }).click()
        assert.equal((await samplePaint(scope, '.vsidian-code-card-line', '=='))?.visible, true)
        await assertPaint('strong', 'Combined style', { fontWeight: '700' })
        await mdPage.locator(`${scope} .cm-line`, { hasText: 'Before Markdown.' }).click()
        await assertPaint('strong', 'Combined style', { fontWeight: '700' })
      } else {
        const card = mdPage.locator(`${scope} .vsidian-reading-code-card`)
        assert.equal(await card.locator('pre a, pre input, pre img, pre h2, pre blockquote').count(), 0)
        await card.hover()
        await card.locator('button.vsidian-code-card-copy').click()
        assert.equal(await mdPage.evaluate(() => window.readCodeCopy()), mdBody)
        await mdPage.mouse.move(0, 0)
        await card.screenshot({ path: artifactPath(root, `codeCardChrome/markdown-${theme}.png`) })
      }
    }
    await snippet.evaluate((node) => node.remove())
  }
  // Bare reading keeps the exact LF text and the same number of painted rows.
  await setMdSettings({ 'codeblock.card': false, 'codeblock.highlight': true })
  const mdCode = mdPage.locator('.vsidian-view-reading pre > code')
  assert.equal(await mdCode.textContent(), mdBody)
  const heights = await mdCode.locator('.vsidian-md-code-plain-line').evaluateAll((rows) =>
    rows.map((row) => row.getBoundingClientRect().height))
  assert.equal(heights.length, mdBody.split('\n').length)
  assert.ok(heights[0] > 0 && heights.every((height) => Math.abs(height - heights[0]) < 1),
    `Markdown bare row heights should agree, found ${heights}`)
  await setMdSettings({ 'codeblock.card': false, 'codeblock.highlight': false })
  assert.equal(await mdCode.textContent(), mdBody)
  assert.equal(await mdCode.locator('[class*="tok-md-"], .vsidian-md-code-quote-line').count(), 0)

  // A quote tint survives a containing Callout in bare Live mode, and
  // paints the visible right end of its row when Reading scrolls horizontally.
  await mdPage.addStyleTag({ content: '#app { --vscode-textBlockQuote-background: rgb(112, 73, 142); }' })
  const expectedQuote = [112, 73, 142]
  const assertBareMarked = async (mode, label) => {
    const scope = `.vsidian-view-${mode}`
    await mdPage.waitForFunction((scope) => window.codePaint(`${scope} .tok-md-strong`, 'Marked')?.visible, scope)
    assert.equal((await samplePaint(scope, '.tok-md-strong', 'Marked'))?.fontWeight, '700', `${mode}/${label}`)
    for (const phrase of ['Marked', 'lazy tail']) {
      const row = mdPage.locator(`${scope} .vsidian-md-code-quote-line`, { hasText: phrase })
      assert.deepEqual(await quotePaint(await row.screenshot()), expectedQuote, `${mode}/${label}/${phrase}`)
    }
  }
  for (const [label, lines] of [
    ['space', ['10.  ', '    ```md', '    > **Marked**', '    lazy tail', '    ```']],
    ['tab', ['> 1.\t', '>     ```md', '>     > **Marked**', '>     lazy tail', '>     ```']],
  ]) {
    const source = lines.join('\n')
    const raw = lines.slice(2, 4).join('\n')
    const anchor = source.indexOf(raw)
    await mdPage.evaluate((text) => window.initCode(text), source)
    for (const mode of ['live', 'reading']) {
      await mdPage.evaluate((mode) => window.setCodeMode(mode), mode)
      for (const highlight of [true, false]) {
        await setMdSettings({ 'codeblock.card': false, 'codeblock.highlight': highlight })
        if (highlight) {
          await assertBareMarked(mode, label)
        } else {
          assert.equal(await mdPage.locator(`.vsidian-view-${mode} .tok-md-strong, .vsidian-view-${mode} .vsidian-md-code-quote-line`).count(), 0)
        }
        const copied = await mdPage.evaluate(({ mode, anchor, head }) => {
          if (mode === 'live') {
            const view = window.controller.getView()
            view.focus()
            view.dispatch({ selection: { anchor, head } })
            const clipboardData = new DataTransfer()
            view.contentDOM.dispatchEvent(new ClipboardEvent('copy', { clipboardData, bubbles: true, cancelable: true }))
            return clipboardData.getData('text/plain')
          }
          const code = document.querySelector('.vsidian-view-reading pre > code')
          const range = document.createRange()
          range.selectNodeContents(code)
          const selection = window.getSelection()
          selection.removeAllRanges()
          selection.addRange(range)
          const text = selection.toString()
          selection.removeAllRanges()
          return text
        }, { mode, anchor, head: anchor + raw.length })
        assert.equal(copied, mode === 'live' ? raw : '> **Marked**\nlazy tail', `${mode}/${label}/highlight=${highlight}`)
      }
    }
  }
  for (const [label, lines] of [
    ['EOF', ['```md', '> **Marked**', 'lazy tail']],
    ['quote end', ['> ```md', '> > **Marked**', '> lazy tail', '', '**Outside**']],
  ]) {
    const source = lines.join('\n')
    await mdPage.evaluate((text) => window.initCode(text), source)
    await setMdSettings({ 'codeblock.card': false, 'codeblock.highlight': true })
    for (const mode of ['reading', 'live']) {
      const scope = `.vsidian-view-${mode}`
      await mdPage.evaluate((mode) => window.setCodeMode(mode), mode)
      await assertBareMarked(mode, label)
      if (label === 'quote end') {
        assert.equal((await samplePaint(scope, mode === 'live' ? '.cm-line' : 'p', 'Outside'))?.visible, true)
        assert.equal(await mdPage.locator(`${scope} .tok-md-strong`, { hasText: 'Outside' }).count(), 0)
      }
    }
    if (label === 'EOF') {
      await mdPage.evaluate(() => {
        const view = window.controller.getView()
        view.focus()
        view.dispatch({ selection: { anchor: view.state.doc.length } })
      })
      await mdPage.keyboard.press('Enter')
      await mdPage.keyboard.insertText('```')
      assert.equal(await mdPage.evaluate(() => window.controller.getView().state.doc.toString()), source + '\n```')
      await assertBareMarked('live', 'typed closing fence')
    }
  }
  const listFence = ['10. parent', '    ~~~text', '    - literal', '  - child', '  - sibling'].join('\n')
  await mdPage.evaluate((text) => window.initCode(text), listFence)
  await setMdSettings({ 'codeblock.card': false, 'codeblock.highlight': true })
  for (const mode of ['live', 'reading']) {
    const scope = `.vsidian-view-${mode}`
    await mdPage.evaluate((mode) => window.setCodeMode(mode), mode)
    const code = mode === 'live' ? '.cm-line.vsidian-code-line' : 'ol > li > pre > code'
    const children = mode === 'live' ? '.cm-line.vsidian-list-bullet' : 'ol > li > ul > li'
    assert.equal((await samplePaint(scope, code, 'literal'))?.visible, true, `${mode} literal stays in code`)
    for (const text of ['child', 'sibling']) {
      assert.equal((await samplePaint(scope, children, text))?.visible, true, `${mode} ${text} paints as a child`)
      assert.notEqual((await samplePaint(scope, code, text))?.visible, true, `${mode} ${text} stays out of code`)
    }
    await mdPage.screenshot({ path: artifactPath(root, `codeCardChrome/list-fence-${mode}.jpg`), quality: 78 })
  }
  const quoteFailures = []
  for (const outer of ['wrapper', 'list']) {
    const plain = ['> [!note]', '>', '> ```md', '> > **quoted text**', '> lazy quote line', '> ```']
    const lines = outer === 'wrapper' ? plain : plain.map((line, index) => `${index === 0 ? '- ' : '  '}${line}`)
    await mdPage.evaluate((text) => {
      window.initCode(text)
      window.setCodeMode('live')
    }, lines.join('\n'))
    await setMdSettings({ 'codeblock.card': false, 'codeblock.highlight': true })
    const selector = outer === 'wrapper'
      ? '.vsidian-callout-wrap .vsidian-md-code-quote-line'
      : '.callout.vsidian-md-code-quote-line'
    const bareCallout = mdPage.locator(`.vsidian-view-live ${selector}`)
    for (const phrase of ['quoted text', 'lazy quote line']) {
      const row = bareCallout.filter({ hasText: phrase })
      const pixel = await quotePaint(await row.screenshot())
      if (pixel.join() !== expectedQuote.join()) quoteFailures.push(new Error(`bare Callout/${outer}/${phrase}: ${pixel}`))
    }
  }
  // 列表内 Callout 与差异行共用行盒。用上下文行作底色参照，在文字外验证红绿叠色。
  const diffSnippet = await mdPage.addStyleTag({ content: '#app { --vscode-charts-red: rgb(240, 20, 30); --vscode-charts-green: rgb(20, 210, 40); }' })
  const diffCallout = ['- > [!note]', '  >', '  > ```cpp & diff', '  >  int unchanged;', '  > -int before = 1;', '  > +int after = 2;', '  > ```'].join('\n')
  await mdPage.evaluate(text => window.initCode(text), diffCallout)
  for (const [mode, locate] of [['live', false], ['reading', false], ['live', true]]) {
    await mdPage.evaluate(mode => window.setCodeMode(mode), mode)
    if (locate) await mdPage.evaluate(offset => window.locateCode(offset), diffCallout.indexOf('after'))
    const selector = mode === 'live' ? '.cm-line.callout' : '.vsidian-md-code-plain-line'
    const pixel = async phrase => quotePaint(await mdPage.locator(`.vsidian-view-${mode} ${selector}`, { hasText: phrase }).screenshot())
    const base = await pixel('unchanged')
    for (const [phrase, color] of [['before', [240, 20, 30]], ['after', [20, 210, 40]]]) {
      const actual = await pixel(phrase)
      const expected = base.map((value, channel) => Math.round(value * 0.86 + color[channel] * 0.14))
      assert.ok(actual.every((value, channel) => Math.abs(value - expected[channel]) <= 2),
        `${mode}/Diff/${phrase}/locate=${locate}：底色 ${base} 应叠为 ${expected}，实测 ${actual}`)
    }
  }
  await diffSnippet.evaluate(el => el.remove())
  const wideMd = ['```md', '> ' + 'long quote '.repeat(45) + ' '.repeat(12), '```'].join('\n')
  await mdPage.evaluate((text) => {
    window.initCode(text)
    window.setCodeMode('reading')
  }, wideMd)
  await setMdSettings({ 'codeblock.card': true, 'codeblock.highlight': true })
  const wideCard = mdPage.locator('.vsidian-view-reading .vsidian-reading-code-card')
  await wideCard.hover()
  await wideCard.locator('button.vsidian-code-card-wrap').click()
  const preBox = await wideCard.locator('pre').evaluate((pre) => {
    pre.scrollLeft = pre.scrollWidth
    const rect = pre.getBoundingClientRect()
    const row = pre.querySelector('.vsidian-md-code-quote-line').getBoundingClientRect()
    return { x: rect.right - 29, y: row.bottom - 3, scroll: pre.scrollLeft }
  })
  assert.ok(preBox.scroll > 100, 'Markdown nowrap must horizontally overflow')
  // The pixel reader samples twelve pixels from the right in this text-free strip.
  const tail = await mdPage.screenshot({ clip: { x: preBox.x - 10, y: preBox.y, width: 18, height: 1 } })
  const tailPixel = await quotePaint(tail)
  if (tailPixel.join() !== expectedQuote.join()) quoteFailures.push(new Error(`quote tail: ${tailPixel}`))
  if (quoteFailures.length) throw new AggregateError(quoteFailures, 'Markdown quote background must paint in every visible state')
  await mdPage.close()

  // 列表缩进代码块（一级 2 空格 / 二级 4 空格 / 有序 4 空格）双视图绘制层回归：
  // - Live：卡片左边线随列表缩进，头部与代码行左右缘对齐，行号与代码首字保持 16px（无多余列表空格），
  //   编辑态点击不跳动且围栏符号对齐代码首字，复制剥离列表缩进。
  // - Reading：列表内围栏完整渲染为卡片（边线、语言头、语法高亮、缩进层级、复制、折叠与拆壳还原）。
  const listPage = await browser.newPage({ viewport: { width: 900, height: 760 } })
  listPage.on('pageerror', (error) => errors.push(error.message))
  await listPage.setContent('<div id="app"></div>')
  await listPage.addStyleTag({ path: output.replace(/\.js$/, '.css') })
  await loadFixtureScript(listPage, output)
  await listPage.evaluate(() => {
    document.body.classList.add('vscode-dark')
    document.body.style.setProperty('--vscode-editor-background', '#1e1e1e')
    document.body.style.setProperty('--vscode-editor-foreground', '#d4d4d4')
    document.body.style.setProperty('--vscode-textCodeBlock-background', '#252526')
    document.body.style.setProperty('--vscode-editorLineNumber-foreground', '#858585')
  })
  const listCodeDoc = [
    '顶层对照：',
    '',
    '```verilog',
    'assign top_sig = a & b;',
    '```',
    '',
    '- **已敏化**（一级列表 2 空格缩进）：例如：',
    '',
    '  ```verilog',
    '  always @(*) begin // 敏感列表含 sel、a、b',
    "    y = 1'b0;       // 先赋默认值 0",
    '    if (sel) y = a;',
    '    else     y = b;',
    '  end',
    '  ```',
    '  - **判定条件**（二级列表 4 空格缩进）：',
    '',
    '    ```verilog',
    '    assign sub_sig = en & a;',
    '    ```',
    '',
    '10. 有序列表项（4 空格缩进）：',
    '',
    '    ```js',
    '    const orderedItem = 1;',
    '    ```',
  ].join('\n')
  await listPage.evaluate((text) => {
    window.initCode(text)
    window.controller.handleHostMessage({
      kind: 'settings.snapshot',
      values: { 'codeblock.card': true, 'codeblock.lineNumbers': true, 'codeblock.copyButton': true, 'codeblock.highlight': true, 'editor.lineNumbers': true },
    })
  }, listCodeDoc)
  await listPage.waitForFunction(() => document.querySelectorAll('.vsidian-view-live .vsidian-code-card-header').length === 4)
  await listPage.screenshot({ path: artifactPath(root, 'codeCardChrome/list-code-card-live.jpg'), quality: 80 })

  const liveListMetrics = await listPage.evaluate(() => {
    const headers = [...document.querySelectorAll('.vsidian-view-live .vsidian-code-card-header')]
    const readCard = (idx) => {
      const header = headers[idx]
      const mount = header.parentElement
      const openLine = mount.nextElementSibling
      const firstCode = openLine.nextElementSibling
      const ln = firstCode.querySelector('.vsidian-code-card-linenumber')
      const headerRect = header.getBoundingClientRect()
      const lineRect = firstCode.getBoundingClientRect()
      const lnRect = ln.getBoundingClientRect()
      return {
        label: header.querySelector('.vsidian-code-card-header-label')?.textContent,
        headerLeft: headerRect.left,
        headerRight: headerRect.right,
        lineLeft: lineRect.left,
        lineRight: lineRect.right,
        lnLeft: lnRect.left,
        lnRight: lnRect.right,
        textLeft: window.firstCodeTextX(firstCode),
      }
    }
    const endLine = [...document.querySelectorAll('.vsidian-view-live .cm-line.vsidian-code-card-line')]
      .find((el) => el.textContent?.includes('end') && !el.textContent?.includes('always'))
    const secondLine = [...document.querySelectorAll('.vsidian-view-live .cm-line.vsidian-code-card-line')]
      .find((el) => el.textContent?.includes("y = 1'b0;"))
    const cards = [0, 1, 2, 3].map(readCard)
    // 定位第二行非空首字 `y`（跳过 2 空格代码内缩进），验证代码内缩进被完整保留
    const secondNonSpaceX = (() => {
      if (!secondLine) return null
      const walker = document.createTreeWalker(secondLine, NodeFilter.SHOW_TEXT)
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        if (node.parentElement?.closest('.vsidian-code-card-linenumber') !== null) continue
        const idx = (node.textContent ?? '').search(/\S/)
        if (idx < 0) continue
        const range = document.createRange()
        range.setStart(node, idx)
        range.setEnd(node, idx + 1)
        return range.getBoundingClientRect().left
      }
      return null
    })()
    return {
      cards,
      paint: window.reportCodePaintSummary(),
      endLeft: endLine ? window.firstCodeTextX(endLine) : null,
      yIndentDelta: secondNonSpaceX !== null && cards[1].textLeft !== null ? secondNonSpaceX - cards[1].textLeft : null,
    }
  })
  assert.equal(liveListMetrics.paint?.visible, true, 'Live 列表代码卡片 paint.code 应可见')
  assert.equal(liveListMetrics.paint?.headerCount, 4, 'Live 列表代码卡片 paint.code.headerCount 应为 4')
  assert.deepEqual(liveListMetrics.paint?.labels, ['Verilog', 'Verilog', 'Verilog', 'JavaScript'])
  assert.ok((liveListMetrics.paint?.tokenCount ?? 0) > 0, 'Live 列表代码卡片 paint.code.tokenCount 应 > 0')
  const [liveTop, liveL1, liveL2, liveOrd] = liveListMetrics.cards
  assert.ok(liveL1.headerLeft > liveTop.headerLeft + 10,
    `Live 一级列表卡片左边线应向右缩进：L1=${liveL1.headerLeft} vs top=${liveTop.headerLeft}`)
  assert.ok(liveL2.headerLeft > liveL1.headerLeft + 10,
    `Live 二级列表卡片左边线应进一步缩进：L2=${liveL2.headerLeft} vs L1=${liveL1.headerLeft}`)
  assert.ok(Math.abs(liveOrd.headerLeft - liveL2.headerLeft) < 1,
    `Live 有序列表 4 空格卡片应与二级列表 4 空格左缘一致：ord=${liveOrd.headerLeft} vs L2=${liveL2.headerLeft}`)
  for (const [name, card] of [['top', liveTop], ['L1', liveL1], ['L2', liveL2], ['ord', liveOrd]]) {
    assert.ok(Math.abs(card.headerLeft - card.lineLeft) < 1,
      `Live ${name} 卡片头部左缘与代码行左缘须对齐：${card.headerLeft} vs ${card.lineLeft}`)
    assert.ok(Math.abs(card.headerRight - card.lineRight) < 1,
      `Live ${name} 卡片头部右缘与代码行右缘须对齐：${card.headerRight} vs ${card.lineRight}`)
    assert.ok(Math.abs((card.lnLeft - card.lineLeft) - 8) < 1,
      `Live ${name} 行号距卡片左缘应为 8px：${card.lnLeft - card.lineLeft}`)
    assert.ok(Math.abs((card.textLeft - card.lnRight) - 16) < 1.5,
      `Live ${name} 代码首字距行号右缘应为 16px（无多余列表前导空白）：${card.textLeft - card.lnRight}`)
  }
  assert.ok(Math.abs((liveListMetrics.endLeft ?? -1) - liveL1.textLeft) < 1,
    `Live 一级列表代码末行 end 应与首行 always 同列：${liveListMetrics.endLeft} vs ${liveL1.textLeft}`)
  assert.ok((liveListMetrics.yIndentDelta ?? 0) > 8,
    `Live 一级列表代码内部 2 空格缩进应被保留（y 应右移于 always）：delta=${liveListMetrics.yIndentDelta}`)

  // 点击进入一级列表代码行编辑态：文字不跳动且显形开围栏与 always 对齐；点击复制按钮产出纯净代码
  await listPage.locator('.vsidian-view-live .cm-line.vsidian-code-card-line', { hasText: 'always @(*) begin' }).click()
  await listPage.waitForFunction(() =>
    [...document.querySelectorAll('.vsidian-view-live .cm-line.vsidian-code-card-edge-top')]
      .some((el) => el.textContent?.includes('```verilog')))
  const liveL1Edit = await listPage.evaluate(() => {
    const open = [...document.querySelectorAll('.vsidian-view-live .cm-line.vsidian-code-card-edge-top')]
      .find((el) => el.textContent?.includes('```verilog'))
    const code = open.nextElementSibling
    return { fenceX: window.firstCodeTextX(open), codeX: window.firstCodeTextX(code) }
  })
  assert.ok(Math.abs(liveL1Edit.codeX - liveL1.textLeft) < 1,
    `Live 列表卡片进编辑态代码列不得跳动：编辑=${liveL1Edit.codeX} vs 呈现=${liveL1.textLeft}`)
  assert.ok(Math.abs(liveL1Edit.fenceX - liveL1Edit.codeX) < 1,
    `Live 列表卡片编辑态开围栏应与代码首字对齐：围栏=${liveL1Edit.fenceX} vs 代码=${liveL1Edit.codeX}`)
  const l1HeaderLoc = listPage.locator('.vsidian-view-live .vsidian-code-card-header').nth(1)
  await listPage.evaluate(() => window.clearCodeCopy())
  await l1HeaderLoc.hover()
  await l1HeaderLoc.locator('button.vsidian-code-card-copy').click()
  assert.equal(await listPage.evaluate(() => window.readCodeCopy()),
    "always @(*) begin // 敏感列表含 sel、a、b\n  y = 1'b0;       // 先赋默认值 0\n  if (sel) y = a;\n  else     y = b;\nend",
    'Live 列表卡片复制应剥离列表缩进')

  // 切换到 Reading 视图：全部 4 处代码块渲染为完整卡片并逐级缩进
  await listPage.evaluate(() => window.setCodeMode('reading'))
  await listPage.waitForFunction(() => document.querySelectorAll('.vsidian-view-reading .vsidian-reading-code-card').length === 4)
  await listPage.screenshot({ path: artifactPath(root, 'codeCardChrome/list-code-card-reading.jpg'), quality: 80 })
  const readingListProbe = await listPage.evaluate(() => {
    const cards = [...document.querySelectorAll('.vsidian-view-reading .vsidian-reading-code-card')]
    return {
      paint: window.reportCodePaintSummary(),
      cards: cards.map((card) => {
        const rect = card.getBoundingClientRect()
        const style = getComputedStyle(card)
        const header = card.querySelector('.vsidian-code-card-header')
        const kw = card.querySelector('.tok-keyword')
        return {
          label: header?.querySelector('.vsidian-code-card-header-label')?.textContent,
          left: rect.left,
          borderTopWidth: style.borderTopWidth,
          hasKeyword: !!kw,
          kwColor: kw ? getComputedStyle(kw).color : null,
        }
      }),
    }
  })
  assert.equal(readingListProbe.paint?.visible, true, 'Reading 列表代码卡片 paint.code 应可见')
  assert.equal(readingListProbe.paint?.headerCount, 4, 'Reading 列表代码卡片 paint.code.headerCount 应为 4')
  assert.deepEqual(readingListProbe.paint?.labels, ['Verilog', 'Verilog', 'Verilog', 'JavaScript'])
  assert.equal(readingListProbe.paint?.cardLineCount, 8, 'Reading 4 张卡片总代码行应为 1+5+1+1=8')
  assert.ok((readingListProbe.paint?.tokenCount ?? 0) > 0, 'Reading 列表代码卡片 paint.code.tokenCount 应 > 0')
  const readingListMetrics = readingListProbe.cards
  const [readTop, readL1, readL2, readOrd] = readingListMetrics
  assert.deepEqual(readingListMetrics.map((c) => c.label), ['VVerilog', 'VVerilog', 'VVerilog', 'JSJavaScript'])
  assert.ok(readL1.left > readTop.left + 10, `Reading 一级列表卡片应缩进：L1=${readL1.left} vs top=${readTop.left}`)
  assert.ok(readL2.left > readL1.left + 10, `Reading 二级列表卡片应进一步缩进：L2=${readL2.left} vs L1=${readL1.left}`)
  assert.ok(readOrd.left > readTop.left + 10, `Reading 有序列表卡片应缩进：ord=${readOrd.left} vs top=${readTop.left}`)
  for (const card of readingListMetrics) {
    assert.equal(card.borderTopWidth, '1px', `Reading 卡片应绘制 1px 外边框：${JSON.stringify(card)}`)
    assert.ok(card.hasKeyword && card.kwColor === 'rgb(197, 134, 192)', `Reading 列表卡片关键词应高亮：${JSON.stringify(card)}`)
  }
  const readL1Card = listPage.locator('.vsidian-view-reading .vsidian-reading-code-card').nth(1)
  await listPage.evaluate(() => window.clearCodeCopy())
  await readL1Card.hover()
  await readL1Card.locator('button.vsidian-code-card-copy').click()
  assert.equal(await listPage.evaluate(() => window.readCodeCopy()),
    "always @(*) begin // 敏感列表含 sel、a、b\n  y = 1'b0;       // 先赋默认值 0\n  if (sel) y = a;\n  else     y = b;\nend",
    'Reading 列表卡片复制应与 Live 逐字节一致（新消息实发）')
  await readL1Card.locator('button.vsidian-code-card-fold').click()
  await listPage.waitForFunction(() =>
    document.querySelectorAll('.vsidian-view-reading .vsidian-reading-code-card')[1]?.classList.contains('vsidian-code-card-folded'))
  await readL1Card.locator('button.vsidian-code-card-fold').click()
  await listPage.waitForFunction(() =>
    !document.querySelectorAll('.vsidian-view-reading .vsidian-reading-code-card')[1]?.classList.contains('vsidian-code-card-folded'))

  // 引用→列表→引用嵌套围栏（含额外缩进 Tab 与零额外缩进 `>Tab` 边界及纯空格对照）：
  // 双视图实际点击复制按钮的出站消息逐字节一致且原文不被改写（vsidianPR826-001）
  for (const [label, tabDoc, expected] of [
    ['真实 Tab（3 列额外缩进）', ['> - x', '>   > y', '>   >    ~~~python', '>   > \tprint(1)', '>   >    ~~~'].join('\n'), 'print(1)'],
    ['纯空格对照（3 列额外缩进）', ['> - x', '>   > y', '>   >    ~~~python', '>   >    print(1)', '>   >    ~~~'].join('\n'), 'print(1)'],
    ['零额外缩进紧跟 >Tab', ['> - x', '>   > y', '>   > ~~~python', '>   > if True:', '>   >\tprint(1)', '>   >   print(2)', '>   > ~~~'].join('\n'), 'if True:\n  print(1)\n  print(2)'],
    ['零额外缩进纯空格对照', ['> - x', '>   > y', '>   > ~~~python', '>   > if True:', '>   >   print(1)', '>   >   print(2)', '>   > ~~~'].join('\n'), 'if True:\n  print(1)\n  print(2)'],
  ]) {
    await listPage.evaluate((text) => {
      window.initCode(text)
      window.setCodeMode('live')
    }, tabDoc)
    await listPage.waitForFunction(() => document.querySelectorAll('.vsidian-view-live .vsidian-code-card-header').length === 1)
    await listPage.evaluate(() => window.clearCodeCopy())
    const liveHdr = listPage.locator('.vsidian-view-live .vsidian-code-card-header').first()
    await liveHdr.hover()
    await liveHdr.locator('button.vsidian-code-card-copy').click()
    const liveCopied = await listPage.evaluate(() => window.readCodeCopy())

    await listPage.evaluate(() => window.setCodeMode('reading'))
    await listPage.waitForFunction(() => document.querySelectorAll('.vsidian-view-reading .vsidian-reading-code-card').length === 1)
    await listPage.evaluate(() => window.clearCodeCopy())
    const readCard = listPage.locator('.vsidian-view-reading .vsidian-reading-code-card').first()
    await readCard.hover()
    await readCard.locator('button.vsidian-code-card-copy').click()
    const readCopied = await listPage.evaluate(() => window.readCodeCopy())
    const docAfter = await listPage.evaluate(() => window.controller.getView().state.doc.toString())

    assert.equal(liveCopied, expected, `Live ${label} 复制内容不符`)
    assert.equal(readCopied, expected, `Reading ${label} 复制内容不符`)
    assert.equal(readCopied, liveCopied, `两视图 ${label} 实际按钮复制消息应逐字节一致`)
    assert.equal(docAfter, tabDoc, `${label} 双视图切换与复制不得改写源码`)
  }
  // vsidianPR909-001：引用前缀和 Tab 共用绝对制表位，行色按结构缩进，
  // 复制仍按两视图各自原有的文本契约，不把词法输入写回。
  for (const [prefix, liveSpace, readingSpace] of [['>\t', '  ', '  '], ['> \t', '\t', ''], ['>   ', '  ', '']]) {
    const body = ['-int x = 127;', '+int x = 256;', ' +int y = 512;']
    const withPrefix = p => body.map(line => p + line).join('\n')
    const doc = ['>   ~~~diff&cpp', withPrefix(prefix), '>   ~~~'].join('\n')
    await listPage.evaluate(text => window.initCode(text), doc)
    for (const mode of ['live', 'reading']) {
      await listPage.evaluate(mode => { window.setCodeMode(mode); window.clearCodeCopy() }, mode)
      const scope = listPage.locator('.vsidian-view-' + mode)
      const header = scope.locator('.vsidian-code-card-header')
      await header.hover()
      await header.locator('button.vsidian-code-card-copy').click()
      const label = `${mode}/${JSON.stringify(prefix)}`
      assert.equal(await listPage.evaluate(() => window.readCodeCopy()), withPrefix(mode === 'live' ? liveSpace : readingSpace), label)
      const paint = await scope.locator('.vsidian-code-card-line .tok-number').evaluateAll(tokens => tokens.map(el => {
        const row = el.closest('.vsidian-code-card-line')
        return [el.textContent, getComputedStyle(row).backgroundImage]
      }))
      assert.deepEqual(paint.map(([number]) => number), ['127', '256', '512'], label)
      assert.match(paint[0][1], /linear-gradient/, label)
      assert.match(paint[1][1], /linear-gradient/, label)
      assert.notEqual(paint[0][1], paint[1][1], label)
      assert.equal(paint[2][1], 'none', label)
      assert.equal(await listPage.evaluate(() => window.controller.getView().state.doc.toString()), doc, label)
    }
  }
  await listPage.close()

  assert.deepEqual(errors, [], '页面不得有脚本错误')
  console.log('codeCardChrome: 断言通过（围栏对齐、折叠与折行、文字着色、Markdown 浅渲染、长围栏跨片无接缝、列表缩进双视图卡片及末尾可达）')
} finally {
  await browser.close()
}
