// 生产编辑器控制器在 Chromium 原生 keyboard 路径上的键位捕获与旧键释放。
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build, artifactPath, chromium } from './runtime.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const output = artifactPath(root, 'keybindingEditor/keybindingEditor.js')
await build({ entryPoints: [path.join(root, 'test/browser/keybindingEditorFixture.ts')],
  bundle: true, outfile: output, format: 'iife',
  loader: { '.svg': 'file' }, assetNames: 'assets/[name]' })
const browser = await chromium.launch({ headless: true,
  channel: process.env.VSIDIAN_TEST_BROWSER_CHANNEL || undefined })
try {
  const page = await browser.newPage()
  await page.setContent('<html><body><div id="app"></div></body></html>')
  await page.addStyleTag({ path: output.replace(/\.js$/, '.css') })
  await page.addScriptTag({ path: output })
  await page.evaluate(() => window.initKeys('word'))
  await page.locator('.cm-content').focus()
  await page.keyboard.press('Control+b')
  let state = await page.evaluate(() => window.keyState())
  assert.equal(state.text, '**word**')
  assert.equal(state.forwarded, 0, '被 Vsidian 捕获的按键不应到达 window 冒泡转发层')
  await page.evaluate(() => { window.initKeys('word'); window.updateKeys({ bold: [] }) })
  await page.locator('.cm-content').focus()
  await page.keyboard.press('Control+b')
  state = await page.evaluate(() => window.keyState())
  assert.equal(state.text, 'word', '显式清空后旧键不应执行格式操作')
  assert.equal(state.forwarded, 1, '清空后旧键应重新经过 window 层')
  await page.evaluate(() => window.updateKeys({ bold: ['ctrl+shift+b'] }))
  await page.keyboard.press('Control+Shift+b')
  state = await page.evaluate(() => window.keyState())
  assert.equal(state.text, '**word**')
  assert.equal(state.forwarded, 1)
  await page.evaluate(() => window.setMode('reading'))
  await page.keyboard.press('Control+b')
  state = await page.evaluate(() => window.keyState())
  assert.equal(state.text, '**word**', '阅读模式不执行写操作')
  await page.keyboard.press('Control+f')
  state = await page.evaluate(() => window.keyState())
  assert.equal(state.findOpen, true, '阅读模式保留只读查找键位')
  const forwardedBeforeStep = state.forwarded
  await page.keyboard.press('F3')
  state = await page.evaluate(() => window.keyState())
  assert.equal(state.forwarded, forwardedBeforeStep, '查找输入中 F3 被本地路由捕获')
  await page.evaluate(() => window.updateKeys({ findNext: [] }))
  await page.keyboard.press('F3')
  state = await page.evaluate(() => window.keyState())
  assert.equal(state.forwarded, forwardedBeforeStep + 1, '清空后 F3 释放到 window 层')
  await page.evaluate(() => window.setMode('live'))
  await page.evaluate(() => { window.initKeys('word'); window.updateKeys({ bold: ['ctrl+k ctrl+b'] }) })
  await page.locator('.cm-content').focus()
  await page.keyboard.press('Control+k')
  state = await page.evaluate(() => window.keyState())
  assert.equal(state.text, 'word')
  await page.keyboard.press('Control+b')
  state = await page.evaluate(() => window.keyState())
  assert.equal(state.text, '**word**')
  assert.equal(state.forwarded, 3)

  const paragraph = '`type` 末尾的 `.1` 表示事件格式版本，不是第一次更新。`(aggregate_id, seq)` 有唯一约束；不同会话可以各自拥有 `seq = 11`。读取某个会话的持久化历史，应按该会话的 `seq` 排序。[事件表定义](opencode/packages/core/src/event/sql.ts)'
  for (const [op, key, binding, mark, className, property, expected] of [
    ['bold', 'Control+b', 'ctrl+b', '**', 'vsidian-strong', 'fontWeight', '700'],
    ['italic', 'Control+i', 'ctrl+i', '*', 'vsidian-emphasis', 'fontStyle', 'italic'],
    ['strikethrough', 'Control+Shift+s', 'ctrl+shift+s', '~~', 'vsidian-strikethrough', 'textDecorationLine', 'line-through'],
    ['highlight', 'Control+Shift+h', 'ctrl+shift+h', '==', 'vsidian-highlight', 'backgroundColor', 'rgb(255, 230, 0)'],
  ]) {
    await page.evaluate(({ paragraph, op, binding }) => {
      window.initKeys(paragraph)
      window.updateKeys({ [op]: [binding] })
      document.getElementById('app').style.setProperty('--vsidian-highlight-background', 'rgb(255, 230, 0)')
    }, { paragraph, op, binding })
    await page.locator('.cm-content').focus()
    await page.keyboard.press('Control+a')
    const editsBefore = (await page.evaluate(() => window.keyState())).messages
      .filter(message => message.kind === 'edit.request').length
    await page.keyboard.press(key)
    state = await page.evaluate(() => window.keyState())
    assert.equal(state.text, mark + paragraph + mark, `${op} 应包裹含行内代码和链接的整段选区`)
    assert.equal(state.messages.filter(message => message.kind === 'edit.request').length,
      editsBefore + 1, `${op} 应经单笔写回提交`)
    const paint = await page.locator(`.cm-content .${className}`).filter({ hasText: '末尾的' })
      .first().evaluate((node, property) => getComputedStyle(node)[property], property)
    assert.equal(paint, expected, `${op} 应在正文绘制层生效`)
    await page.keyboard.press(key)
    assert.equal((await page.evaluate(() => window.keyState())).text, paragraph,
      `${op} 再次切换应还原整段及代码、链接原文`)
  }
  for (const [op, mark] of [['bold', '**'], ['italic', '*'], ['strikethrough', '~~'], ['highlight', '=='], ['inlineCode', '`']]) {
    await page.evaluate((op) => {
      window.initKeys('> - ## 正文')
      window.updateKeys({ [op]: ['ctrl+i'] })
    }, op)
    await page.locator('.cm-content').focus()
    await page.keyboard.press('Control+a')
    await page.keyboard.press('Control+i')
    assert.equal((await page.evaluate(() => window.keyState())).text, '> - ## ' + mark + '正文' + mark,
      `${op} 快捷键应保留引用、列表和标题的组合前缀`)
    await page.keyboard.press('Control+i')
    assert.equal((await page.evaluate(() => window.keyState())).text, '> - ## 正文')
  }
  const quoteText = '第一行\n\n第三行'
  await page.evaluate((text) => {
    window.initKeys(text)
    window.updateKeys({ quote: ['ctrl+shift+q'] })
  }, quoteText)
  await page.locator('.cm-content').focus()
  await page.keyboard.press('Control+Home')
  await page.keyboard.press('ArrowRight')
  for (let i = 0; i < 5; i++) await page.keyboard.press('Shift+ArrowRight')
  await page.keyboard.press('Control+Shift+q')
  assert.equal((await page.evaluate(() => window.keyState())).text, '> 第一行\n>\n> 第三行')
  const quoteBars = await page.locator('.cm-content > .cm-line').evaluateAll(
    (lines) => lines.map((line) => getComputedStyle(line).boxShadow))
  assert.equal(quoteBars.length, 3)
  assert.notEqual(quoteBars[0], 'none')
  assert.equal(quoteBars[1], quoteBars[0], '中间空行的引用竖条应与正文行一致')
  assert.equal(quoteBars[2], quoteBars[0])
  await page.keyboard.press('Control+Shift+q')
  assert.equal((await page.evaluate(() => window.keyState())).text, quoteText, '再次切换应恢复原文及空行')
  await page.keyboard.press('Control+Shift+q')
  for (const [op, hint] of [
    ['link', 'Links cannot span paragraphs. Select text within one paragraph.'],
    ['inlineMath', 'Inline math cannot span paragraphs. Use a math block instead.'],
  ]) {
    await page.evaluate(op => window.updateKeys({ [op]: ['ctrl+shift+q'] }), op)
    const before = await page.evaluate(() => window.keyState())
    await page.keyboard.press('Control+Shift+q')
    const after = await page.evaluate(() => window.keyState())
    assert.equal(after.text, before.text, `${op} 不应改写刚形成的跨段引用选区`)
    assert.equal(after.cursor, before.cursor)
    assert.equal(after.messages.filter(message => message.kind === 'edit.request').length,
      before.messages.filter(message => message.kind === 'edit.request').length)
    await page.getByText(hint, { exact: true }).waitFor({ state: 'visible' })
  }
  await page.evaluate(() => window.setMode('reading'))
  const quote = page.locator('.vsidian-view-reading blockquote')
  await quote.first().waitFor({ state: 'visible' })
  assert.equal(await quote.count(), 1, '阅读模式应把三行渲染成一个引用块')
  assert.deepEqual(await quote.locator('p').allTextContents(), ['第一行', '第三行'])
  await page.evaluate(() => window.setMode('live'))

  // #638 跳转到行：真实 Ctrl+G 被面板消费（不透传宿主），提交行号后落位行首；
  // 取消不移动；显式清空后旧键释放回 window 层
  const gotoDoc = '第一行\n第二行\n第三行\n'
  await page.evaluate((text) => {
    window.initKeys(text)
    window.updateKeys({})
    window.setGotoLineTarget(3)
  }, gotoDoc)
  await page.locator('.cm-content').focus()
  await page.keyboard.press('Control+Home')
  const forwardedBeforeGoto = (await page.evaluate(() => window.keyState())).forwarded
  await page.keyboard.press('Control+g')
  let gotoState = await page.evaluate(() => window.keyState())
  assert.equal(gotoState.forwarded, forwardedBeforeGoto, 'Ctrl+G 被面板消费，不应到达 window 冒泡转发层')
  assert.deepEqual(gotoState.gotoLineExecutions, [3], 'Ctrl+G 应触发一次宿主输入框链路')
  assert.equal(gotoState.cursor, gotoDoc.indexOf('第三行'), '提交行号后光标应落在该行行首')
  assert.equal(gotoState.text, gotoDoc, '跳转到行不修改正文')
  await page.evaluate(() => window.setGotoLineTarget(null))
  await page.keyboard.press('Control+g')
  gotoState = await page.evaluate(() => window.keyState())
  assert.equal(gotoState.cursor, gotoDoc.indexOf('第三行'), '取消输入框不应移动位置')
  assert.deepEqual(gotoState.gotoLineExecutions, [3, 0], '取消仍触发宿主链路一次（由宿主判定放弃）')
  await page.evaluate(() => window.updateKeys({ gotoLine: [] }))
  await page.keyboard.press('Control+g')
  gotoState = await page.evaluate(() => window.keyState())
  assert.equal(gotoState.forwarded, forwardedBeforeGoto + 1, '显式清空后 Ctrl+G 应释放回 window 层')

  for (const [op, text, hint] of [
    ['link', 'First\n\nSecond', 'Links cannot span paragraphs. Select text within one paragraph.'],
    ['wikilink', 'First\nSecond', 'Wikilinks cannot span lines. Select text on one line.'],
    ['inlineMath', 'a+b\n \t\nc+d', 'Inline math cannot span paragraphs. Use a math block instead.'],
  ]) {
    await page.evaluate(({ op, text }) => {
      window.initKeys(text)
      window.updateKeys({ [op]: ['ctrl+shift+q'] })
    }, { op, text })
    await page.locator('.cm-content').focus()
    await page.keyboard.press('Control+a')
    const before = await page.evaluate(() => window.keyState())
    await page.keyboard.press('Control+Shift+q')
    const after = await page.evaluate(() => window.keyState())
    assert.equal(after.text, text, `${op} 不应写入无效的行内标记`)
    assert.equal(after.messages.filter(message => message.kind === 'edit.request').length,
      before.messages.filter(message => message.kind === 'edit.request').length)
    const toast = page.getByText(hint, { exact: true })
    await toast.waitFor({ state: 'visible' })
    assert.equal(await toast.getAttribute('data-severity'), 'warning')
    await page.keyboard.press('Backspace')
    assert.equal((await page.evaluate(() => window.keyState())).text, '', '提示不抢焦点或收起选区')
  }

  const content = page.locator('.cm-content')
  await page.evaluate(() => window.initKeys('abcd'))
  await content.focus()
  await page.keyboard.press('Control+Home')
  await page.keyboard.press('ArrowRight')
  await page.waitForFunction(() => window.keyState().cursor === 1)
  const replayWindowFocus = () => page.evaluate(() => {
    // 真宿主记录：切出时仍记得正文焦点；切回先自动还焦，随后宿主再把
    // 焦点送回 webview 时只落在 body。这里只重放焦点事件，不改编辑选区。
    window.dispatchEvent(new FocusEvent('blur'))
    window.dispatchEvent(new FocusEvent('focus'))
    document.activeElement.blur()
    window.dispatchEvent(new FocusEvent('blur'))
    window.dispatchEvent(new FocusEvent('focus'))
  })
  await replayWindowFocus()
  assert.equal((await page.evaluate(() => window.keyState())).cursor, 1, '回焦不移动原光标')
  await page.keyboard.type('Q')
  assert.equal((await page.evaluate(() => window.keyState())).text, 'aQbcd',
    '宿主只还焦到 webview 页面时，应在原正文光标处继续输入')

  await page.evaluate(() => {
    window.dispatchEvent(new FocusEvent('blur'))
    window.dispatchEvent(new FocusEvent('focus'))
  })
  await page.keyboard.press('Control+f')
  const search = page.locator('.vsidian-find input').first()
  assert.equal(await search.evaluate(input => input === document.activeElement), true)
  await page.evaluate(() => {
    window.dispatchEvent(new FocusEvent('blur'))
    window.dispatchEvent(new FocusEvent('focus'))
  })
  await page.keyboard.type('needle')
  assert.equal(await search.inputValue(), 'needle', '切回不应抢走查找框的输入焦点')
  assert.equal((await page.evaluate(() => window.keyState())).text, 'aQbcd')

  await content.focus()
  await page.evaluate(() => {
    window.dispatchEvent(new FocusEvent('blur'))
    window.dispatchEvent(new FocusEvent('focus'))
    document.querySelector('.vsidian-find input').focus()
    document.activeElement.blur()
    window.dispatchEvent(new FocusEvent('blur'))
    window.dispatchEvent(new FocusEvent('focus'))
  })
  assert.equal(await page.evaluate(() => document.activeElement === document.body), true,
    '期间已经把焦点交给查找框，即使宿主随后只还焦到页面，也不能再聚焦旧正文')

  await page.keyboard.press('Escape')
  await page.evaluate(() => window.initKeys('| A | B |\n| --- | --- |\n| left | right |'))
  await page.getByText('right', { exact: true }).click()
  await page.waitForFunction(() => document.activeElement.matches('.vsidian-table-cell-input'))
  await page.keyboard.press('End')
  await replayWindowFocus()
  await page.keyboard.type('Q')
  assert.equal((await page.evaluate(() => window.keyState())).text, '| A | B |\n| --- | --- |\n| left | rightQ |',
    '表格的独立输入框也应恢复原焦点，首个字符写入原单元格')

  // VSCode 编辑器操作族：视口按行滚动（Ctrl+方向）与上下插入空行
  // （Ctrl+Enter / Ctrl+Shift+Enter）。滚动断言落在绘制层——首行相对滚动
  // 容器的渲染偏移随按键平移一个行高，光标不动
  const longDoc = Array.from({ length: 80 }, (_, i) => `第 ${i + 1} 行`).join('\n')
  // initKeys 是消息驱动的装载：必须等新正文真正落地再按方向键/Home，
  // 否则按键落在上一场景的旧文档上，装载后光标被映射到新文档中段
  const waitDoc = (text) => page.waitForFunction(
    (expected) => window.keyState().text === expected, text)
  await page.evaluate((text) => {
    // 限高编辑器：长文在 cm-scroller 内产生纵向滚动面
    document.getElementById('app').style.height = '600px'
    window.initKeys(text)
    window.updateKeys({})
    window.enableLineNumbers()
  }, longDoc)
  await waitDoc(longDoc)
  await content.focus()
  await page.evaluate(() => {
    document.addEventListener('keydown', function captureHome(event) {
      if (event.key !== 'Home' || !event.ctrlKey) return
      window.keyEditorHomeEvent = event
      document.removeEventListener('keydown', captureHome, true)
    }, true)
  })
  await page.keyboard.press('Control+Home')
  const home = await page.evaluate(() => {
    const event = window.keyEditorHomeEvent
    return { inEditor: event?.target === document.querySelector('.cm-content'), handled: event?.defaultPrevented }
  })
  assert.deepEqual(home, { inEditor: true, handled: true },
    'Ctrl+Home 应由已聚焦的 CM6 编辑器处理，而不是落入浏览器原生选区移动')
  await page.waitForFunction(() => window.keyState().cursor === 0)
  // 首行相对 cm-scroller 顶缘的布局偏移（像素）。
  const firstLineTop = () => page.evaluate(() => {
    const scrollerTop = document.querySelector('.cm-scroller').getBoundingClientRect().top
    const line = [...document.querySelectorAll('.cm-content .cm-line')]
      .find((node) => node.textContent === '第 1 行')
    return line ? Math.round((line.getBoundingClientRect().top - scrollerTop) * 100) / 100 : null
  })
  const near = (actual, expected, tolerance, message) =>
    assert.ok(Math.abs(actual - expected) <= tolerance, `${message}（实际 ${actual}，期望 ${expected}）`)
  let scroll = await page.evaluate(() => window.keyState())
  assert.ok(scroll.lineHeight > 0, 'CM6 应实测出行高')
  assert.equal(scroll.scrollTop, 0)
  const topBefore = await firstLineTop()
  const paintedBefore = await page.evaluate(() => window.readPaintedLineNumbers())
  assert.ok(paintedBefore.includes('1'), '起始位置应实际绘制首行行号')
  const forwardedBeforeScroll = scroll.forwarded
  await page.keyboard.press('Control+ArrowDown')
  scroll = await page.evaluate(() => window.keyState())
  near(scroll.scrollTop, scroll.lineHeight, 1, 'Ctrl+↓ 应下移一个行高')
  near(await firstLineTop(), topBefore - scroll.lineHeight, 1, '首行应在布局上上移一个行高')
  await page.waitForFunction((before) => {
    const after = window.readPaintedLineNumbers()
    return after.length > 0 && (!after.includes('1') || after.some((line) => !before.includes(line)))
  }, paintedBefore)
  assert.equal(scroll.cursor, 0, '视口滚动不移动光标')
  assert.equal(scroll.forwarded, forwardedBeforeScroll, 'Ctrl+方向被面板消费，不应到达 window 冒泡转发层')
  await page.keyboard.press('Control+ArrowUp')
  scroll = await page.evaluate(() => window.keyState())
  assert.equal(scroll.scrollTop, 0, 'Ctrl+↑ 应回到顶部')
  near(await firstLineTop(), topBefore, 1, '首行应回到原布局位置')
  assert.deepEqual(await page.evaluate(() => window.readPaintedLineNumbers()), paintedBefore,
    '上移一行回顶后，实际绘制的行号应恢复')
  await page.keyboard.press('Control+ArrowUp')
  assert.equal((await page.evaluate(() => window.keyState())).scrollTop, 0, '已在顶部时 Ctrl+↑ 零操作')
  // 慢帧：Home 的光标事务已生效，CM6 还没测量其滚动目标，下一键就到了。
  // 同一个任务派发两键，既检查即时位移，也检查测量完成后没有被旧目标拉回。
  const rapid = await content.evaluate(async el => {
    for (const key of ['Home', 'ArrowDown']) {
      el.dispatchEvent(new KeyboardEvent('keydown', {
        key, code: key, ctrlKey: true, bubbles: true, cancelable: true,
      }))
    }
    const immediate = window.keyState().scrollTop
    await new Promise(resolve => requestAnimationFrame(resolve))
    return { immediate, settled: window.keyState().scrollTop, cursor: window.keyState().cursor }
  })
  near(rapid.immediate, scroll.lineHeight, 1, '连按 Ctrl+Home、Ctrl+↓ 应立即滚动一行')
  near(rapid.settled, scroll.lineHeight, 1, '前一键的定位不能在测量后覆盖后来的滚动')
  near(await firstLineTop(), topBefore - scroll.lineHeight, 1, '连按后首行应保持上移一个行高')
  assert.equal(rapid.cursor, 0)
  for (let i = 0; i < 120; i++) await page.keyboard.press('Control+ArrowDown')
  scroll = await page.evaluate(() => window.keyState())
  near(scroll.scrollTop, scroll.maxScrollTop, 1, '连续 Ctrl+↓ 应停在视口底部')
  await page.keyboard.press('Control+ArrowDown')
  near((await page.evaluate(() => window.keyState())).scrollTop, scroll.maxScrollTop, 1, '已在底部时 Ctrl+↓ 零操作')

  const editsCount = async () => (await page.evaluate(() => window.keyState())).messages
    .filter(message => message.kind === 'edit.request').length
  await page.evaluate(() => { window.initKeys('    - nested item\nnext'); window.updateKeys({}) })
  await waitDoc('    - nested item\nnext')
  await content.focus()
  await page.keyboard.press('Control+Home')
  await page.waitForFunction(() => window.keyState().cursor === 0)
  for (let i = 0; i < 8; i++) await page.keyboard.press('ArrowRight')
  await page.waitForFunction(() => window.keyState().cursor === 8)
  const editsBeforeInsert = await editsCount()
  await page.keyboard.press('Control+Enter')
  let insert = await page.evaluate(() => window.keyState())
  assert.equal(insert.text, '    - nested item\n    \nnext', 'Ctrl+Enter 应在下方插入空行并继承当前行缩进')
  assert.equal(insert.cursor, '    - nested item\n    '.length, '光标应落在新行缩进之后')
  assert.equal(await editsCount(), editsBeforeInsert + 1, '插入空行应经单笔写回提交')
  await page.keyboard.press('Control+Shift+Enter')
  insert = await page.evaluate(() => window.keyState())
  assert.equal(insert.text, '    - nested item\n    \n    \nnext', 'Ctrl+Shift+Enter 应在上方插入空行')
  assert.equal(insert.cursor, '    - nested item\n    '.length, '光标应落在上方的新空行')
  // 夹具假宿主不回执 edit.ack：按同步协议在途未清前暂缓集不出站，第二笔
  // 显示为本地已落、尚未出站。故以「此刻」为基准比较——清空后的按键
  // 既不得改文本，也不得追加写回（含暂缓集中的隐性累积）
  const editsAfterInsert = await editsCount()
  // 显式清空：两条命令都不再执行，defaultKeymap 内建的 Mod-Enter 不复活
  await page.evaluate(() => window.updateKeys({ insertLineBelow: [], insertLineAbove: [] }))
  await page.keyboard.press('Control+Enter')
  await page.keyboard.press('Control+Shift+Enter')
  assert.equal((await page.evaluate(() => window.keyState())).text, '    - nested item\n    \n    \nnext',
    '显式清空后 Ctrl+Enter / Ctrl+Shift+Enter 不应插入（内建绑定不复活）')
  assert.equal(await editsCount(), editsAfterInsert, '清空后的按键不产生写回')

  // VSCode 编辑器操作族：上移/下移当前行（Alt+↑/↓）。真宿主验收报告
  // 「没生效」，故这里必须走真实 Chromium 键盘路径，不能只靠 jsdom 单测
  await page.evaluate(() => {
    window.initKeys('alpha\nbeta\ngamma')
    window.updateKeys({ pdfPagePrev: ['alt+up'], pdfPageNext: ['alt+down'] })
  })
  await waitDoc('alpha\nbeta\ngamma')
  await content.focus()
  await page.keyboard.press('Control+Home')
  await page.waitForFunction(() => window.keyState().cursor === 0)
  const forwardedBeforeMove = (await page.evaluate(() => window.keyState())).forwarded
  const editsBeforeMove = await editsCount()
  await page.keyboard.press('Alt+ArrowDown')
  let moved = await page.evaluate(() => window.keyState())
  assert.equal(moved.text, 'beta\nalpha\ngamma', '无 PDF 浮层时，共用的 Alt+↓ 应下移当前行')
  assert.equal(moved.forwarded, forwardedBeforeMove, 'Alt+方向键应被面板消费，不透传到 window 层')
  assert.equal(await editsCount(), editsBeforeMove + 1, '下移一行应发出一笔写回')
  await page.evaluate(() => window.ackLastEdit())
  await page.keyboard.press('Alt+ArrowUp')
  moved = await page.evaluate(() => window.keyState())
  assert.equal(moved.text, 'alpha\nbeta\ngamma', 'Alt+↑ 应上移当前行')
  assert.equal(await editsCount(), editsBeforeMove + 2, '上移一行应发出下一笔写回')
  await page.evaluate(() => window.ackLastEdit())
  // 首行上移 / 末行下移：零操作、零新增写回
  const editsBeforeBoundary = await editsCount()
  await page.keyboard.press('Alt+ArrowUp')
  await page.keyboard.press('Control+End')
  await page.keyboard.press('Alt+ArrowDown')
  assert.equal((await page.evaluate(() => window.keyState())).text, 'alpha\nbeta\ngamma',
    '首行上移与末行下移都应是零操作')
  // 显式清空后不移动（CM6 内建 moveLine 不复活）
  await page.evaluate(() => window.updateKeys({ moveLineUp: [], moveLineDown: [] }))
  await page.keyboard.press('Control+Home')
  await page.keyboard.press('Alt+ArrowDown')
  assert.equal((await page.evaluate(() => window.keyState())).text, 'alpha\nbeta\ngamma',
    '清空绑定后 Alt+↓ 不应移动（内建 moveLine 不复活）')
  assert.equal(await editsCount(), editsBeforeBoundary, '边界操作和清空后的原键都不得新增写回')
  await page.evaluate(() => window.updateKeys({}))

  await page.evaluate(() => {
    // 附加组件可以在编辑器根节点直接挂载自己的输入框；它不是表格输入。
    const addonInput = document.createElement('textarea')
    document.querySelector('.cm-editor').append(addonInput)
    addonInput.focus()
  })
  await replayWindowFocus()
  assert.equal(await page.evaluate(() => document.activeElement === document.body), true,
    '独立组件输入框失焦时，不能把后续输入重定向到 Markdown')
  await page.close()

  // 在 bundle 加载前设置平台，使实际 CM6 keymap 选中 mac 分支。
  const mac = await browser.newPage()
  await mac.addInitScript(() => Object.defineProperty(navigator, 'platform', { value: 'MacIntel' }))
  await mac.goto('about:blank')
  await mac.setContent('<html><body><div id="app" hidden></div><div id="mac-paging"></div></body></html>')
  await mac.addScriptTag({ path: output })
  for (const [key, direction] of [['ArrowUp', -1], ['ArrowDown', 1]]) {
    const before = await mac.evaluate(() => window.mountMacPagingProbe(false))
    await mac.keyboard.press('Control+' + key)
    assert.ok(((await mac.evaluate(() => window.macPagingHead())) - before) * direction > 0,
      '裸 CM6 键位应在 mac 平台沿对应方向移动光标')
    const takenOver = await mac.evaluate(() => window.mountMacPagingProbe(true))
    await mac.keyboard.press('Control+' + key)
    assert.equal(await mac.evaluate(() => window.macPagingHead()), takenOver,
      '接管后 mac 原键不能触发内建光标翻页')
  }
  await mac.close()
  console.log('[编辑器快捷键][PASS] 原生键盘绑定与转发；行内格式和引用；跳转到行；行内插入提示；窗口还焦与原位输入')
} finally { await browser.close() }
