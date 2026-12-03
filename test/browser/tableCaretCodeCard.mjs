import assert from 'node:assert/strict'
import { chromium } from './runtime.mjs'
import { bundle, startFixtureScriptServer } from './tableCaretFixtureRuntime.mjs'

// ---- #79 代码块卡片：光标进出围栏的原生点击与键盘路径（独立浏览器实例） ----
{
  const cardBrowser = await chromium.launch({ headless: true,
    channel: process.env.VSIDIAN_TEST_BROWSER_CHANNEL || undefined })
  const cardFailures = []
  let cardPassed = 0
  let cardFixtureScript
  try {
    cardFixtureScript = await startFixtureScriptServer()
    const page = await cardBrowser.newPage()
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    try {
      await page.setContent('<div id="app"></div>')
      await page.addStyleTag({ path: bundle.replace(/\.js$/, '.css') })
      await page.addScriptTag({ url: cardFixtureScript.url })
      const CODE_DOC = ['前文', '', '```js', 'const a = 1;', '```', '', '后文', ''].join('\n')
      await page.evaluate((text) => window.initTable(text), CODE_DOC)
      const states = () => page.evaluate(() => ({
        text: window.readEditor().text,
        headers: [...document.querySelectorAll('.vsidian-code-card-header')].map((h) => h.textContent),
        fenceVisible: [...document.querySelectorAll('.cm-content .cm-line')]
          .some((l) => l.textContent.includes('```')),
        cardLines: document.querySelectorAll('.cm-line.vsidian-code-card-line').length,
      }))

      // 1) 呈现态（光标在围栏外）：头部横带 + 围栏文本从行内容清空、行槽保留
      await page.waitForFunction(() => document.querySelectorAll('.vsidian-code-card-header').length === 1)
      let s = await states()
      assert.equal(s.headers.length, 1, `应恰有一张卡片: ${JSON.stringify(s.headers)}`)
      assert(s.headers[0].includes('JavaScript'), `标签应为 JavaScript: ${s.headers[0]}`)
      assert(!s.fenceVisible, `呈现态围栏文本必须清空（DOM 行内不残留）: ${s.text}`)
      assert.equal(s.cardLines, 3, `卡片行类应覆盖开围栏/代码/闭围栏 3 行，实际 ${s.cardLines}`)
      // #80 卡内行号：单行代码块恰有一个行号 1（右对齐文本、不随输入漂移）
      const lnTexts = await page.evaluate(() =>
        [...document.querySelectorAll('.vsidian-code-card-linenumber')].map((el) => el.textContent))
      assert.deepEqual(lnTexts, ['1'], `卡内行号应为 ['1']，实际 ${JSON.stringify(lnTexts)}`)
      // #83 语法高亮：呈现态代码内容有 tok-* 着色 span
      const tokCount = await page.evaluate(() =>
        document.querySelectorAll('.cm-content [class*="tok-"]').length)
      assert(tokCount > 0, `呈现态代码应有着色 token，实际 ${tokCount}`)

      // 2) 原生点击代码行 → 编辑态：围栏显形、头部保留
      await page.locator('.cm-line.vsidian-code-card-line').nth(1).click()
      await page.waitForFunction(() =>
        [...document.querySelectorAll('.cm-content .cm-line')].some((l) => l.textContent.includes('```')))
      s = await states()
      assert.equal(s.headers.length, 1, '编辑态头部横带保留')

      // 3) 原生键盘：行尾键入 → 精确写回代码体
      await page.keyboard.press('End')
      await page.keyboard.type('x')
      s = await states()
      assert(s.text.includes('const a = 1;x'), `围栏内输入应精确写回: ${s.text}`)

      // 4) 点击开围栏行（呈现态被清空的行槽）→ 光标进入，围栏显形可编辑 info
      await page.locator('.cm-line.vsidian-code-card-line').nth(0).click()
      await page.waitForFunction(() =>
        [...document.querySelectorAll('.cm-content .cm-line')].some((l) => l.textContent.includes('```')))
      await page.keyboard.press('End')
      await page.keyboard.type('s')
      s = await states()
      assert(s.text.includes('```jss'), `围栏 info 应可编辑: ${s.text}`)
      await page.waitForFunction(() => {
        const h = document.querySelector('.vsidian-code-card-header')
        return h && h.textContent.includes('jss')
      }, null, { timeout: 5000 })
      await page.keyboard.press('Backspace')

      // 5) 鼠标离开（点击后文行）→ 恢复呈现态
      await page.locator('.cm-content .cm-line', { hasText: '后文' }).first().click()
      await page.waitForFunction(() =>
        ![...document.querySelectorAll('.cm-content .cm-line')].some((l) => l.textContent.includes('```')))
      s = await states()
      assert.equal(s.headers.length, 1, '离开围栏后头部保留')
      assert.equal(s.cardLines, 3, '离开围栏后卡片行类保留')
      const lnAfter = await page.evaluate(() =>
        [...document.querySelectorAll('.vsidian-code-card-linenumber')].map((el) => el.textContent))
      assert.deepEqual(lnAfter, ['1'], '离开围栏后行号保留')

      // 5b) 键盘离开：重新进入代码行，ArrowDown 逐行穿出围栏（代码行→空行→
      //     闭围栏行→后文）——穿越期间保持编辑态，越界后恢复呈现
      await page.locator('.cm-line.vsidian-code-card-line').nth(1).click()
      await page.waitForFunction(() =>
        [...document.querySelectorAll('.cm-content .cm-line')].some((l) => l.textContent.includes('```')))
      for (let i = 0; i < 4; i++) {
        await page.keyboard.press('ArrowDown')
        await page.waitForTimeout(60)
      }
      await page.waitForFunction(() =>
        ![...document.querySelectorAll('.cm-content .cm-line')].some((l) => l.textContent.includes('```')))
      s = await states()
      assert.equal(s.headers.length, 1, '键盘离开围栏后头部保留')

      // 5c) 复制按钮（#81）：悬停卡片显现 → 点击经宿主通道复制代码体（不含
      //     围栏与本次输入的 x 前改动？含 x：代码体即当前源文），✓ 反馈落类，
      //     点击不得把光标带进围栏（保持呈现态）
      const header = page.locator('.vsidian-code-card-header').first()
      await header.hover()
      const copyBtn = header.locator('.vsidian-code-card-copy')
      await copyBtn.click()
      await page.waitForFunction(() => {
        const m = window.__lastHostMessage
        return m && m.kind === 'codeblock.copy' && m.text === 'const a = 1;x'
      })
      const copyState = await page.evaluate(() => {
        const b = document.querySelector('.vsidian-code-card-copy')
        return {
          done: b?.classList.contains('vsidian-code-card-copy-done') ?? false,
          fenceVisible: [...document.querySelectorAll('.cm-content .cm-line')]
            .some((l) => l.textContent.includes('```')),
          head: window.readEditor().head,
        }
      })
      assert(copyState.done, '点击后按钮应带 ✓ 反馈类')
      assert(!copyState.fenceVisible, '点击复制不得把光标带进围栏（保持呈现态）')
      await page.waitForFunction(() => {
        const b = document.querySelector('.vsidian-code-card-copy')
        return b && !b.classList.contains('vsidian-code-card-copy-done')
      }, null, { timeout: 4000 })

      // 5d) 折叠（#82）：点击 chevron → 整块收起（行消失、头部保留、
      //     收起态 chevron 转向）；再点展开恢复
      const chevron = header.locator('.vsidian-code-card-fold')
      await chevron.click()
      await page.waitForFunction(() =>
        document.querySelectorAll('.cm-line.vsidian-code-card-line').length === 0)
      const collapsedState = await page.evaluate(() => ({
        headers: document.querySelectorAll('.vsidian-code-card-header').length,
        collapsed: document.querySelector('.vsidian-code-card-fold')?.classList.contains('vsidian-code-card-fold-collapsed'),
      }))
      assert.equal(collapsedState.headers, 1, '收起后头部横带保留')
      assert.equal(collapsedState.collapsed, true, '收起态 chevron 应带转向类')
      await chevron.click()
      await page.waitForFunction(() =>
        document.querySelectorAll('.cm-line.vsidian-code-card-line').length === 3)

      // 5e) 键盘进入已折叠块 → 临时展开；离开后恢复收起
      await chevron.click()
      await page.waitForFunction(() =>
        document.querySelectorAll('.cm-line.vsidian-code-card-line').length === 0)
      await page.locator('.cm-content .cm-line', { hasText: '前文' }).first().click()
      await page.keyboard.press('End')
      // Down 只到块前空行；继续 Down 会跨过隐藏块。Right 才进入围栏起点。
      await page.keyboard.press('ArrowDown')
      await page.keyboard.press('ArrowRight')
      const enteredFold = await page.evaluate(() => window.readEditor())
      assert.equal(enteredFold.head, CODE_DOC.indexOf('```js'), '键盘进入折叠块须到开围栏源位置')
      assert.equal(enteredFold.line, 3, '键盘进入折叠块须到第 3 行开围栏')
      await page.waitForFunction(() =>
        document.querySelectorAll('.cm-line.vsidian-code-card-line').length === 3,
        null, { timeout: 5000 })
      for (let i = 0; i < 6; i++) await page.keyboard.press('ArrowDown')
      await page.waitForFunction(() =>
        document.querySelectorAll('.cm-line.vsidian-code-card-line').length === 0,
        null, { timeout: 5000 })
      const leftFold = await page.evaluate(() => window.readEditor())
      assert.equal(leftFold.head, CODE_DOC.length + 1, '键盘离开折叠块须到文末（含新增的 x）')
      assert.equal(leftFold.line, 8, '键盘离开折叠块须到第 8 行末尾空行')
      const finalFold = await states()
      assert.equal(finalFold.headers.length, 1, '折叠往返后头部保留')

      // 6) 最终文本与手工构造逐字节一致；无页面异常
      const expected = ['前文', '', '```js', 'const a = 1;x', '```', '', '后文', ''].join('\n')
      assert.equal((await states()).text, expected, '全部交互后文本必须逐字节一致')
      assert.deepEqual(errors, [], `页面异常: ${JSON.stringify(errors)}`)
      cardPassed++
      console.log('[原生输入][PASS] code-card/caret-in-out')
    } finally {
      await page.close()
    }
  } catch (error) {
    cardFailures.push(error)
    console.error(`[原生输入][FAIL] code-card/caret-in-out: ${error.message}`)
  } finally {
    try { await cardBrowser.close() } finally { await cardFixtureScript?.close() }
  }
  if (cardFailures.length) throw new AggregateError(cardFailures, '代码块卡片回归失败')
  console.log(`[原生输入] code-card ${cardPassed} 项通过`)
}
