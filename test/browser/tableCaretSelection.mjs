import assert from 'node:assert/strict'
import { chromium } from './runtime.mjs'
import { bundle, startFixtureScriptServer } from './tableCaretFixtureRuntime.mjs'

// ---- #484 表格格内跨视觉行选区：高亮不得贯穿整行（绘制层几何断言，独立浏览器实例） ----
// 复现链：格内容含 <br>（cell break）时选区跨视觉行，CM6 rectanglesForRange
// 的双分支把 top 段右界强制取内容区右缘——grid 行中表现为高亮横穿列边界
// 并越出表格右缘。断言对象是用户看到的高亮几何（可见选区块 vs 格盒），
// 不是 DOM 存在性。触发与围栏无关（普通跨行文字同样贯穿），围栏是用户
// 形成跨行格内容的常见载体，三种形态一并钉住。
{
  const selBrowser = await chromium.launch({ headless: true,
    channel: process.env.VSIDIAN_TEST_BROWSER_CHANNEL || undefined })
  let selFixtureScript
  const selFailures = []
  try {
    selFixtureScript = await startFixtureScriptServer()
    for (const scenario of [
      { id: 'bold-fence', cell: '**V2 会话内容<br>**<br>**' },
      { id: 'strike-fence', cell: '~~V2 会话内容<br>~~<br>~~' },
      { id: 'plain-break', cell: 'V2 会话内容<br>第二行<br>第三行' },
    ]) {
      const page = await selBrowser.newPage()
      const errors = []
      page.on('pageerror', (error) => errors.push(error.message))
      try {
        await page.setContent('<div id="app"></div>')
        await page.addStyleTag({ path: bundle.replace(/\.js$/, '.css') })
        await page.addScriptTag({ url: selFixtureScript.url })
        await page.evaluate((cell) => window.initTable(`| a | b | c |\n| --- | --- | --- |\n| ${cell} | y | z |\n`), scenario.cell)
        await page.waitForFunction(() => document.querySelectorAll('.vsidian-table-grid-row').length >= 2, null, { timeout: 20000 })
        // 数据行第一格点击后 Ctrl+A 格内全选（用户复现路径）
        const cell = page.locator('.vsidian-table-grid-row').nth(1).locator('.vsidian-table-grid-cell').nth(0)
        await cell.click()
        await page.keyboard.press('Control+a')
        await page.waitForTimeout(300)
        const paint = await page.evaluate(() => {
          const rect = (el) => {
            const r = el.getBoundingClientRect()
            return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }
          }
          const dataRow = document.querySelectorAll('.vsidian-table-grid-row')[1]
          const cellRect = rect(dataRow.querySelectorAll(':scope > .vsidian-table-grid-cell')[0])
          // display:none 的元素无盒（client rects 为空），天然不进可见集合
          const blocks = [...document.querySelectorAll(
            '.cm-selectionLayer .cm-selectionBackground, .vsidian-selection-layer .vsidian-selection-background',
          )].filter((el) => el.getClientRects().length > 0).map(rect)
          const sel = window.readEditor()
          return { cellRect, blocks, selFrom: sel.from, selTo: sel.to }
        })
        assert.ok(paint.blocks.length > 0, `应有可见选区块，实际 ${JSON.stringify(paint)}`)
        assert.ok(paint.selTo > paint.selFrom, `格内全选应形成非空选区，实际 ${JSON.stringify(paint)}`)
        for (const block of paint.blocks) {
          assert.ok(block.right <= paint.cellRect.right + 2,
            `选区块右界 ${block.right.toFixed(1)} 不得越出所在格右缘 ${paint.cellRect.right.toFixed(1)}（贯穿整行回归，场景 ${scenario.id}）`)
          assert.ok(block.left >= paint.cellRect.left - 2,
            `选区块左界 ${block.left.toFixed(1)} 不得越出所在格左缘 ${paint.cellRect.left.toFixed(1)}（场景 ${scenario.id}）`)
        }
        assert.deepEqual(errors, [], `页面异常: ${JSON.stringify(errors)}`)
        console.log(`[原生输入][PASS] table-selection/${scenario.id}`)
      } catch (error) {
        selFailures.push(error)
        console.error(`[原生输入][FAIL] table-selection/${scenario.id}: ${error.message}`)
      } finally {
        await page.close()
      }
    }
  } finally {
    await selBrowser.close()
    selFixtureScript?.close()
  }
  if (selFailures.length) throw new AggregateError(selFailures, '表格跨视觉行选区回归失败')
}

// ---- #484 审查轮补充：零宽格不错位、全零宽行不丢背景、正文跨段满宽保持 ----
// 空格格发射 EmptyTableCellWidget（spec 无 class），若格收集漏掉它，cells
// 与 DOM 格元素索引错位——其后每格高亮左移一列；全零宽行收集为空时若不
// 回退 CM6 整行段，该行选区背景消失（原生层已被隐藏）。另钉正文契约：
// 跨文档行（跨段落）选区的首/中间行高亮须延伸到内容区右缘（CM6 跨视觉行
// 双分支的满宽惯例）——逐行拆分委托会使高亮止于行尾文本（审查轮 1 P1）。
// 源文本精确选区驱动（键盘无法覆盖零宽区间）。
{
  const selBrowser = await chromium.launch({ headless: true,
    channel: process.env.VSIDIAN_TEST_BROWSER_CHANNEL || undefined })
  let selFixtureScript
  const selFailures = []
  try {
    selFixtureScript = await startFixtureScriptServer()
    for (const scenario of [
      { id: 'empty-cell-index', kind: 'cell-clamp', doc: '| a | b | c |\n| --- | --- | --- |\n| x | | 目<br>标格 |\n', pick: '目标格', cellIndex: 2 },
      { id: 'all-empty-row', kind: 'blocks-only', doc: '| a | b | c |\n| --- | --- | --- |\n| x | y | z |\n| | | |\n', pick: '| | |', cellIndex: null },
      { id: 'para-cross-fullwidth', kind: 'para-fullwidth', doc: '短段甲一句话。\n\n短段乙一句话。\n', fromPick: '短段甲', toPick: '短段乙' },
      // 审查轮 2：run 末行衔接 grid 行的满宽——选区从段落延续进表格首格，
      // 段落行是「选区延续行」，高亮须延伸到内容区右缘（不得止于行尾文本）
      { id: 'para-into-grid-fullwidth', kind: 'para-grid', doc: '段落延续一行。\n\n| a | b |\n| --- | --- |\n| x | y |\n', fromPick: '段落延续', toPick: 'x' },
      // 审查轮 4：真实 webview 编辑器上方有工具栏，documentTop 非零——
      // lineBlockAt（文档坐标）与 coordsAtPos（屏幕坐标）混用会使延续行
      // 背景整体上移 documentTop。fixture 无工具栏故人为加 padding-top，
      // 断言延续行（空行）选区块与该行行盒纵向对位
      { id: 'para-into-grid-offset', kind: 'para-grid', doc: '段落延续一行。\n\n| a | b |\n| --- | --- |\n| x | y |\n', fromPick: '段落延续', toPick: 'x', offsetPadding: 64 },
      // 格内跨视觉行选区：原生行盒宽是格**内容盒**宽（左右内边距不进行进
      // 宽度），折行延续带的横向边界须同口径。用格 border box 会让首/末段
      // 与中间满宽带吃进 padding，格的左右留白整条披上选中底色（用户报障：
      // 选中的蓝带盖住格内留白）。同时钉住「确是满容盒宽」——收得过紧会
      // 让延续带缩到文字宽度。
      { id: 'cell-cross-line-padding', kind: 'cell-cross-line',
        doc: '前文\n\n| 列甲 | 列乙 |\n| --- | --- |\n| 单 `always` 块默认赋值唤醒判定 `formed_here` 后**直接收口不拆单沿**，多路同刻竞争判 `no_global_order`，允许放开 ≤ 3 路 `edge` 排查同源重汇聚或同拍双寄存器切换 | y |\n',
        pick: '块默认赋值', tail: '寄存器切换' },
    ]) {
      const page = await selBrowser.newPage()
      const errors = []
      page.on('pageerror', (error) => errors.push(error.message))
      try {
        await page.setContent('<div id="app"></div>')
        await page.addStyleTag({ path: bundle.replace(/\.js$/, '.css') })
        if (scenario.offsetPadding) {
          await page.addStyleTag({ content: `#app { padding-top: ${scenario.offsetPadding}px; }` })
        }
        await page.addScriptTag({ url: selFixtureScript.url })
        await page.evaluate((doc) => window.initTable(doc), scenario.doc)
        await page.waitForFunction((needGrid) =>
          !needGrid || document.querySelectorAll('.vsidian-table-grid-row').length >= 2, scenario.kind !== 'para-fullwidth', { timeout: 20000 })
        await page.waitForTimeout(300)
        const range = await page.evaluate((sc) => {
          const text = [...document.querySelectorAll('.cm-line')].map((el) => el.textContent ?? '')
          if (sc.kind === 'para-fullwidth' || sc.kind === 'para-grid') {
            const i1 = text.findIndex((t) => t.includes(sc.fromPick))
            const i2 = text.findIndex((t, i) => i > i1 && t.includes(sc.toPick))
            if (i1 < 0 || i2 < 0) return null
            let at1 = 0
            for (const t of text.slice(0, i1)) at1 += t.length + 1
            let at2 = at1 + text[i1].length + 1
            for (const t of text.slice(i1 + 1, i2)) at2 += t.length + 1
            if (sc.kind === 'para-grid') {
              // to 落在目标行文本中部（进入表格后的延续选区）
              return { from: at1, to: at2 + Math.floor(text[i2].length / 2), paraLineIndex: i1 }
            }
            return { from: at1, to: at2 + Math.floor(text[i2].length / 2) }
          }
          const lineIdx = text.findIndex((t) => t.includes(sc.pick))
          if (lineIdx < 0) return null
          let before = 0
          for (const t of text.slice(0, lineIdx)) before += t.length + 1
          const at = text[lineIdx].indexOf(sc.pick)
          if (sc.kind === 'cell-cross-line') {
            const tailAt = text[lineIdx].indexOf(sc.tail, at)
            if (tailAt < 0) return null
            return { from: before + at, to: before + tailAt + sc.tail.length }
          }
          return { from: before + at, to: before + at + sc.pick.length }
        }, scenario)
        assert.ok(range && range.to > range.from,
          `场景 ${scenario.id}：目标文本（含首尾标记）应在行内且形成正向选区`)
        await page.evaluate((r) => window.selectRange(r.from, r.to), range)
        await page.waitForTimeout(300)
        const paint = await page.evaluate((ctx) => {
          const rect = (el) => {
            const r = el.getBoundingClientRect()
            return { left: r.left, right: r.right, top: r.top, bottom: r.bottom }
          }
          const rows = document.querySelectorAll('.vsidian-table-grid-row')
          const dataRow = rows[rows.length - 1]
          const cellRect = ctx.cellIndex != null && dataRow
            ? rect(dataRow.querySelectorAll(':scope > .vsidian-table-grid-cell')[ctx.cellIndex])
            : null
          const blocks = [...document.querySelectorAll(
            '.cm-selectionLayer .cm-selectionBackground, .vsidian-selection-layer .vsidian-selection-background',
          )].filter((el) => el.getClientRects().length > 0).map(rect)
          const content = document.querySelector('.cm-content')
          const lines = [...document.querySelectorAll('.cm-content .cm-line')]
          const paraRect = ctx.paraLineIndex != null && lines[ctx.paraLineIndex] ? rect(lines[ctx.paraLineIndex]) : null
          const blankRect = ctx.blankLineIndex != null && lines[ctx.blankLineIndex] ? rect(lines[ctx.blankLineIndex]) : null
          // 格内跨视觉行：取格的内容盒（border box 扣内边距），选区折行延续
          // 带的横向边界须落在此盒内——越界即格左右留白被涂上选中底色。
          // 计算样式的边框/内边距是 CSS 像素，须按 CM6 的 scaleX 换算到屏幕坐标。
          const crossCell = ctx.crossCellIndex != null && dataRow
            ? dataRow.querySelectorAll(':scope > .vsidian-table-grid-cell')[ctx.crossCellIndex] : null
          const cellContentRect = crossCell ? (() => {
            const box = rect(crossCell)
            const cs = getComputedStyle(crossCell)
            const content = document.querySelector('.cm-content')
            const scaleX = content && content.offsetWidth > 0
              ? content.getBoundingClientRect().width / content.offsetWidth : 1
            const px = (v) => Number.parseFloat(v) || 0
            return { left: box.left + (px(cs.paddingLeft) + px(cs.borderLeftWidth)) * scaleX,
              right: box.right - (px(cs.paddingRight) + px(cs.borderRightWidth)) * scaleX }
          })() : null
          return { cellRect, blocks, contentRect: content ? rect(content) : null, paraRect, blankRect, cellContentRect }
        }, { cellIndex: scenario.cellIndex,
          crossCellIndex: scenario.kind === 'cell-cross-line' ? 0 : null,
          paraLineIndex: scenario.kind === 'para-grid' ? range.paraLineIndex : null,
          blankLineIndex: scenario.kind === 'para-grid' ? range.paraLineIndex + 1 : null })
        assert.ok(paint.blocks.length > 0, `场景 ${scenario.id}：应有可见选区块（全零宽行回退/格分段不得丢背景）`)
        if (scenario.kind === 'cell-clamp' && paint.cellRect) {
          for (const block of paint.blocks) {
            assert.ok(block.right <= paint.cellRect.right + 2,
              `场景 ${scenario.id}：选区块右界 ${block.right.toFixed(1)} 不得越出目标格右缘 ${paint.cellRect.right.toFixed(1)}（零宽格索引错位回归）`)
            assert.ok(block.left >= paint.cellRect.left - 2,
              `场景 ${scenario.id}：选区块左界 ${block.left.toFixed(1)} 不得越出目标格左缘 ${paint.cellRect.left.toFixed(1)}`)
          }
        }
        if (scenario.kind === 'para-fullwidth' && paint.contentRect) {
          const worst = Math.max(...paint.blocks.map((b) => b.right))
          assert.ok(worst >= paint.contentRect.right - 4,
            `场景 ${scenario.id}：跨段落选区首行高亮应延伸到内容区右缘（实际 ${worst.toFixed(1)} vs ${paint.contentRect.right.toFixed(1)}——逐行拆分回归）`)
        }
        if (scenario.kind === 'para-grid' && paint.contentRect && paint.paraRect) {
          // 与段落行 y 带重叠的块，其右界须达内容区右缘（选区延续行满宽）
          const overlapped = paint.blocks.filter((b) => b.top < paint.paraRect.bottom && paint.paraRect.top < b.bottom)
          assert.ok(overlapped.length > 0, `场景 ${scenario.id}：段落行上应有选区块`)
          const worst = Math.max(...overlapped.map((b) => b.right))
          assert.ok(worst >= paint.contentRect.right - 4,
            `场景 ${scenario.id}：延续进表格的段落行高亮应满宽到内容区右缘（实际 ${worst.toFixed(1)} vs ${paint.contentRect.right.toFixed(1)}——run 末行退化回归）`)
        }
        if (scenario.kind === 'cell-cross-line') {
          // 先守夹具前提：目标格里找不到格元素时几何断言会整体跳过，场景
          // 假绿（复审 R2 指出的测试缺口），故先显式断言内容盒可测。
          assert.ok(paint.cellContentRect,
            `场景 ${scenario.id}：应能测到目标格内容盒（目标格缺失，几何断言将失效）`)
          // 两侧留白都不得被选中色覆盖：下限不低于内容盒左缘、上限不高过
          // 内容盒右缘；同时至少一块必须真的达到内容盒右缘（完整覆盖正文
          // 宽——只把块收窄到文字宽同样不对）
          for (const block of paint.blocks) {
            assert.ok(block.left >= paint.cellContentRect.left - 1.5,
              `场景 ${scenario.id}：选区块左界 ${block.left.toFixed(1)} 越过格内容盒左缘 ${paint.cellContentRect.left.toFixed(1)}（格内左边距被涂色）`)
            assert.ok(block.right <= paint.cellContentRect.right + 1.5,
              `场景 ${scenario.id}：选区块右界 ${block.right.toFixed(1)} 越过格内容盒右缘 ${paint.cellContentRect.right.toFixed(1)}（格内右边距被涂色）`)
          }
          const widest = Math.max(...paint.blocks.map((b) => b.right))
          assert.ok(widest >= paint.cellContentRect.right - 2,
            `场景 ${scenario.id}：折行延续带须铺满格内容盒（实际右界 ${widest.toFixed(1)} vs 内容盒右缘 ${paint.cellContentRect.right.toFixed(1)}）`)
        }
        if (scenario.offsetPadding && paint.blankRect) {
          // documentTop 偏移下的纵向对位：延续行（空行）选区块须落在该行行盒
          // y 带内——lineBlockAt（文档坐标）漏加 documentTop 会整体上移偏移量
          const band = paint.blocks.filter((b) => b.top < paint.blankRect.bottom - 2 && paint.blankRect.top + 2 < b.bottom)
          assert.ok(band.length > 0,
            `场景 ${scenario.id}：偏移下延续行（空行）选区背景应与该行行盒纵向对位——空行盒 y ${paint.blankRect.top.toFixed(1)}~${paint.blankRect.bottom.toFixed(1)}，实际块 y ${paint.blocks.map((b) => `${b.top.toFixed(1)}~${b.bottom.toFixed(1)}`).join('、')}（坐标系混用回归）`)
          for (const b of band) {
            assert.ok(b.bottom <= paint.blankRect.bottom + 2 && b.top >= paint.blankRect.top - 2,
              `场景 ${scenario.id}：延续行选区块 ${b.top.toFixed(1)}~${b.bottom.toFixed(1)} 不得越出空行盒 ${paint.blankRect.top.toFixed(1)}~${paint.blankRect.bottom.toFixed(1)} ±2`)
          }
        }
        assert.deepEqual(errors, [], `页面异常: ${JSON.stringify(errors)}`)
        console.log(`[原生输入][PASS] table-selection/${scenario.id}`)
      } catch (error) {
        selFailures.push(error)
        console.error(`[原生输入][FAIL] table-selection/${scenario.id}: ${error.message}`)
      } finally {
        await page.close()
      }
    }
  } finally {
    await selBrowser.close()
    selFixtureScript?.close()
  }
  if (selFailures.length) throw new AggregateError(selFailures, '审查轮选区回归失败')
}
