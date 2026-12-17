// 符号自动补全浏览器回归（#123）：真实键盘/剪贴板/CDP IME 驱动生产控制器，
// 断言最终文本与光标。覆盖：括号引号补全与光标居中、闭合越过（零插入）、
// 星号三连硬契约（| → *|* → **| → ***|）、自动空对退格同删两侧、非自动
// 来源不接管、粘贴保持原文、中文 composition 候选不干预与提交补全/完整对
// 不补、选区经 IME 提交单个起始符号的包裹重建（叠加/弯引号/完整对不补）、
// 代码块内括号照补与强调抑制、转义与撇号防误触、邻接抑制（#151 括号/引号
// 右邻门控、五个 Markdown 符邻字不补、反引号词尾补全、键入与 IME 同口径）、
// 设置开关即时生效、#597 键入路径验收矩阵（未装组件
// 终态与旧 filter 改写逐字一致、补全/包裹单笔出站与单记录撤销、渲染帧
// 间无中间态、多 range 键入包裹）。
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { build } from 'esbuild'
import { chromium, loadFixtureScript } from './runtime.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const bundle = path.join(root, 'out/test/browser/symbolInput.js')
// 与 tableCaret.mjs 同口径：katex 裸导入重定向官方 UMD；css 裁掉 woff/ttf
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
await build({ entryPoints: [path.join(root, 'test/browser/symbolInputFixture.ts')],
  bundle: true, outfile: bundle, format: 'iife',
  loader: { '.woff2': 'file', '.svg': 'file' }, assetNames: 'assets/[name]', plugins: [katexFontStrip, katexMinJs] })

const TABLE_DOC = '| a | b |\n| --- | --- |\n| 1 | 2 |\npara'
const CODE_DOC = '```js\n\n```'

const browser = await chromium.launch({ headless: true,
  channel: process.env.VSIDIAN_TEST_BROWSER_CHANNEL || undefined })
let passed = 0
let total = 0

// 粘贴场景专用：localhost origin 才有 navigator.clipboard（安全上下文），
// 授权后经真实 Control+v 触发 input.paste 事务
const clipboardServer = createServer((_req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/html' })
  res.end('<div id="app"></div>')
})
await new Promise((resolve) => clipboardServer.listen(0, '127.0.0.1', resolve))
const clipboardOrigin = `http://127.0.0.1:${clipboardServer.address().port}`
// 复用页面与脚本；initDoc 每场景销毁并重建控制器，仍隔离设置、输入和选区。
const page = await browser.newPage()
const cdpSession = await page.context().newCDPSession(page)
const errors = []
page.on('pageerror', (error) => errors.push(error.message))

/** 单场景执行器：重建控制器、初始化文档、定位光标、执行步骤、断言终态 */
async function scenario(name, { doc, cursor, grantClipboard }, run) {
  total++
  if (grantClipboard) {
    await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], { origin: clipboardOrigin })
  }
  try {
    await page.evaluate((text) => window.initDoc(text), doc)
    // 先点击聚焦（光标会落到点击处），再经生产 view.locate 链路精确定位
    await page.click('.cm-content')
    if (cursor !== undefined) {
      await page.evaluate((offset) => window.locate(offset), cursor)
    }
    await run(page)
    assert.deepEqual(errors, [], `${name} 页面错误`)
    passed++
    console.log(`[符号输入][PASS] ${name}`)
  } catch (error) {
    console.log(`[符号输入][FAIL] ${name}: ${error.message}`)
    throw error
  }
}

const read = (page) => page.evaluate(() => window.readEditor())
const check = async (page, text, head, name) => {
  const after = await read(page)
  assert.equal(after.text, text, `${name}: ${JSON.stringify(after)}`)
  if (head !== undefined) {
    assert.equal(after.head, head, `${name} head: ${JSON.stringify(after)}`)
  }
}

/** 等待一个渲染帧过去。#597 帧采样场景全程可能快于一个帧周期（~16ms），
 *  rAF 探针零采样会让「length > 0」失据、「every」对空数组恒真——reset
 *  后与读样本前各推一帧，保证初始/终态帧必在样本中（加强而非弱化钉子） */
const nextPaint = (page) => page.evaluate(() =>
  new Promise((resolve) => requestAnimationFrame(() => resolve())))

try {
  await page.goto(clipboardOrigin)
  await page.addStyleTag({ path: bundle.replace(/\.js$/, '.css') })
  await loadFixtureScript(page, bundle)
  await scenario('场景重建隔离设置与未确认输入（#552）', { doc: '', cursor: 0 }, async (page) => {
    await page.evaluate(() => window.setSymbolAutocomplete(false))
    await page.keyboard.type('x')
    await page.waitForFunction(() => window.readHostMessages().some((message) => message.kind === 'edit.request'))
    await page.evaluate(() => window.initDoc(''))
    assert.equal(await page.evaluate(() => window.readHostMessages().filter((message) => message.kind === 'edit.request').length),
      0, '新场景不保留上一场景的未确认编辑')
    await page.click('.cm-content')
    await page.keyboard.type('(')
    await check(page, '()', 1, '新场景恢复默认补全设置')
  })
  // ---- 补全与光标居中（真实键盘；全角符号经 insertText 走真实 input 事件）----
  for (const [ch, pair] of [['(', '()'], ['[', '[]'], ['{', '{}']]) {
    await scenario(`英文括号补全 ${ch}`, { doc: '', cursor: 0 }, async (page) => {
      await page.keyboard.type(ch)
      await check(page, pair, 1, '补全')
    })
  }
  for (const [ch, pair] of [
    ['（', '（）'], ['【', '【】'], ['《', '《》'], ['「', '「」'], ['『', '『』'],
    ['“', '“”'], ['‘', '‘’'],
  ]) {
    await scenario(`全角括号引号补全 ${ch}`, { doc: '', cursor: 0 }, async (page) => {
      await page.keyboard.insertText(ch)
      await check(page, pair, 1, '补全')
    })
  }
  await scenario('英文双引号自反补全', { doc: '', cursor: 0 }, async (page) => {
    await page.keyboard.type('"')
    await check(page, '""', 1, '补全')
  })

  // ---- 闭合越过：零插入、光标跳过、后续输入落在闭合符号之后 ----
  await scenario('括号越过与后续输入', { doc: '', cursor: 0 }, async (page) => {
    await page.keyboard.type('(')
    await page.keyboard.type(')')
    await check(page, '()', 2, '越过')
    await page.keyboard.type('x')
    await check(page, '()x', 3, '越过后输入')
  })
  await scenario('括号/引号手打空对同样支持越过；Markdown 触发符手打不越过', { doc: '()', cursor: 1 }, async (page) => {
    await page.keyboard.type(')')
    await check(page, '()', 2, '手打空括号越过')
  })
  await scenario('Markdown 触发符越过仍仅认自动补出（手打 ** 内键 * 不越过）', { doc: '**', cursor: 1 }, async (page) => {
    await page.keyboard.type('*')
    await check(page, '***', 2, '普通插入')
  })

  // ---- 星号三连硬契约：| → *|* → **| → ***| ----
  await scenario('星号三连硬契约', { doc: '', cursor: 0 }, async (page) => {
    await page.keyboard.type('*')
    await check(page, '**', 1, '第一键 *|*')
    await page.keyboard.type('*')
    await check(page, '**', 2, '第二键 **|（越过，无 **|**）')
    await page.keyboard.type('*')
    await check(page, '***', 3, '第三键 ***|（不补对）')
  })

  // ---- 自动空对退格 ----
  await scenario('自动空对退格同删两侧', { doc: '', cursor: 0 }, async (page) => {
    await page.keyboard.type('（')
    await check(page, '（）', 1, '补全')
    await page.keyboard.press('Backspace')
    await check(page, '', 0, '两侧同删')
  })
  await scenario('手打/粘贴的全角括号与引号空对退格同样同删两侧', { doc: '（）', cursor: 1 }, async (page) => {
    await page.keyboard.press('Backspace')
    await check(page, '', 0, '手打空对两侧同删')
  })
  await scenario('非自动来源 Markdown 空对退格只删起始符号', { doc: '**', cursor: 1 }, async (page) => {
    await page.keyboard.press('Backspace')
    await check(page, '*', 0, '交默认删除')
  })
  await scenario('对内有内容后退格只删内容', { doc: '', cursor: 0 }, async (page) => {
    await page.keyboard.type('(')
    await page.keyboard.type('好')
    await check(page, '(好)', 2, '对内输入')
    await page.keyboard.press('Backspace')
    await check(page, '()', 1, '只删内容')
  })

  // ---- 粘贴保持原文 ----
  await scenario('粘贴（  不触发补全', { doc: '', cursor: 0, grantClipboard: true }, async (page) => {
    await page.evaluate(() => navigator.clipboard.writeText('(('))
    await page.keyboard.press('Control+v')
    await check(page, '((', 2, '粘贴原文')
  })

  // ---- 中文 composition：候选不干预、提交补全、完整对不补 ----
  await scenario('IME 候选期间不干预、提交单个起始符号补全', { doc: '', cursor: 0 }, async (page) => {
    const cdp = cdpSession
    await cdp.send('Input.imeSetComposition', { text: '（', selectionStart: 1, selectionEnd: 1 })
    await check(page, '（', 1, '候选期无补全')
    await cdp.send('Input.insertText', { text: '（' })
    await check(page, '（）', 1, '提交补全')
  })
  await scenario('IME 提交完整符号对不重复补全', { doc: '', cursor: 0 }, async (page) => {
    const cdp = cdpSession
    await cdp.send('Input.imeSetComposition', { text: '（）', selectionStart: 2, selectionEnd: 2 })
    await cdp.send('Input.insertText', { text: '（）' })
    await check(page, '（）', 2, '完整对不补')
  })

  const calloutList = [
    '> [!question] 出行计划',
    '> 需要确认**出发时间**和**集合地点**，请补充以下信息：',
    '> - ',
  ].join('\n')
  await scenario('Callout 段落后的空列表项：更新拼音不重复首字母',
    { doc: calloutList, cursor: calloutList.length }, async (page) => {
      for (const text of ['d', 'da']) {
        await cdpSession.send('Input.imeSetComposition', {
          text, selectionStart: text.length, selectionEnd: text.length,
        })
        await nextPaint(page)
        await check(page, calloutList + text, calloutList.length + text.length, '候选更新')
      }
      const edits = () => page.evaluate(() => window.readHostMessages()
        .filter(({ kind }) => kind === 'edit.request').map(({ changes }) => changes))
      assert.deepEqual(await edits(), [], '候选不写回')
      await cdpSession.send('Input.insertText', { text: '大' })
      await check(page, calloutList + '大', calloutList.length + 1, '定稿不残留拼音')
      const row = page.locator('.callout[data-callout="question"] .vsidian-list-bullet')
      assert.equal((await row.innerText()).trim(), '大', '定稿后恢复 Callout 内的列表显示')
      await page.waitForFunction(() => window.readHostMessages().some(m => m.kind === 'edit.request'))
      assert.deepEqual(await edits(), [[{ offset: calloutList.length, length: 0, text: '大' }]])
    })

  const emptyChild = '1. 父项\n  - \n2. 后项'
  await scenario('子列表候选期不重复绘制源码标记和圆点',
    { doc: emptyChild, cursor: emptyChild.indexOf('- ') + 2 }, async (page) => {
      const child = page.locator('.cm-line').nth(1)
      await cdpSession.send('Input.imeSetComposition', { text: 's', selectionStart: 1, selectionEnd: 1 })
      const candidate = await child.evaluate((line) => ({
        raw: /^\s*- /u.test(line.innerText),
        bullet: getComputedStyle(line, '::before').content === '"◦"',
      }))
      assert.equal(Number(candidate.raw) + Number(candidate.bullet), 1, JSON.stringify(candidate))
      await cdpSession.send('Input.insertText', { text: '是' })
      await page.waitForFunction(() => {
        const row = document.querySelectorAll('.cm-line')[1]
        return row.innerText.trim() === '是' && getComputedStyle(row, '::before').content === '"◦"'
      })
      await check(page, emptyChild.replace('- ', '- 是'), emptyChild.indexOf('- ') + 3, '候选定稿')
    })

  const childLine = '1. 父项\n  \n2. 后项'
  const childStart = childLine.indexOf('  ') + 2
  await scenario('手写裸减号保留标题语义，补空格后在原列绘制空子项',
    { doc: childLine, cursor: childStart }, async (page) => {
      const parent = page.locator('.cm-line').nth(0)
      const child = page.locator('.cm-line').nth(1)
      const next = page.locator('.cm-line').nth(2)
      const fontSize = (row) => row.evaluate((el) => parseFloat(getComputedStyle(el).fontSize))
      const bullet = () => child.evaluate(el => ({
        glyph: getComputedStyle(el, '::before').content,
        indent: el.querySelector('.vsidian-list-marker-indent')?.textContent,
      }))
      const normal = await fontSize(next)
      const bare = emptyChild.replace('- ', '-')
      await page.keyboard.type('-')
      await check(page, bare, childStart + 1, '只写减号不改原文')
      assert.equal(await fontSize(parent), normal, '还在编辑减号行时，父项保持普通列表样式')
      await page.evaluate((end) => window.locate(end), bare.length)
      assert.ok(await fontSize(parent) > normal, '离开裸减号后，单减号标题仍正常显示')
      await page.evaluate((at) => window.locate(at), childStart + 1)
      await page.keyboard.type(' ')
      await check(page, emptyChild, childStart + 2, '分隔空格确认空子项')
      assert.equal(await fontSize(parent), normal)
      assert.deepEqual(await bullet(), { glyph: '"◦"', indent: '  ' }, '空项末尾停留时就画圆点')
      await page.evaluate((end) => window.locate(end), emptyChild.length)
      assert.deepEqual(await bullet(), { glyph: '"◦"', indent: '  ' }, '光标离开后仍为空子项')
      await page.evaluate((at) => window.locate(at), childStart + 2)
      await page.keyboard.type('child')
      await check(page, emptyChild.replace('- ', '- child'), childStart + 7, '写入列表正文')
      assert.deepEqual(await bullet(), { glyph: '"◦"', indent: '  ' })
    })

  // 微信输入法现场：文档已正确插入标点，浏览器选区却留在最后一个「好」前。
  // 真机第二笔组合事务同时携带文本变更和旧选区。用不同预编辑标点让
  // CDP 定稿产生替换，再仅模拟 DOM 选区回退，仍由 CM6 观察并生成事务。
  for (const [phase, mark, tail] of [
    ['input', '：', '：'],
    ['compositionend', '：', '：'],
    ['compositionend', '“', '“”'],
  ]) {
    const doc = '测试\n  - 好还好好'
    await scenario(`IME 定稿恢复行末光标：${phase} ${mark}`,
      { doc, cursor: doc.length }, async (page) => {
        await page.evaluate(({ phase, mark }) => {
          const content = document.querySelector('.cm-content')
          let inputs = 0
          content.addEventListener(phase, (event) => {
            if ((phase === 'input' && ++inputs !== 2) || event.data !== mark) return
            const selection = getSelection()
            selection.collapse(selection.focusNode, 3)
          }, true)
        }, { phase, mark })
        await cdpSession.send('Input.imeSetComposition', {
          text: phase === 'input' ? '；' : mark, selectionStart: 1, selectionEnd: 1,
        })
        await cdpSession.send('Input.insertText', { text: mark })
        await nextPaint(page)
        await check(page, doc + tail, doc.length + 1, '定稿光标应在输入符号后')
        await page.keyboard.press('ArrowLeft')
        await check(page, doc + tail, doc.length, '定稿后仍能主动左移')
      })
  }

  const nestedListDoc = [
    '1. 数字电路：受限于拓扑，扫一遍即可',
    '   - 在经典电路诊断语境中，一个测量点就是「某一根导线的信号值」。',
    '   - 要拿到可测清单，只需要遍历一次网表，拿到所有导线名去重。完全不需要推理或解方程显然是多项式时间。',
  ].join('\n')
  const nestedListCaret = nestedListDoc.indexOf('显然')
  const commaList = '- 上一项\n- 具体来说穿透纯连线\n- 下一项'
  const commaAt = commaList.indexOf('穿透')
  const commaCommitted = '- 上一项\n- 具体来说，穿透纯连线\n- 下一项'
  for (const advance of [1, 3]) {
    await scenario(`列表中定稿中文逗号：定稿时原生光标向右偏 ${advance} 格`,
      { doc: commaList, cursor: commaAt }, async (page) => {
        // 只模拟输入法的 DOM 光标误报；定稿与事务仍走真实 Chromium IME 路径。
        await page.evaluate((advance) => {
          document.querySelector('.cm-content').addEventListener('input', (event) => {
            if (event.data !== '，') return
            const selection = getSelection()
            selection.collapse(selection.focusNode, selection.focusOffset + advance)
          }, true)
        }, advance)
        await cdpSession.send('Input.imeSetComposition', { text: '；', selectionStart: 1, selectionEnd: 1 })
        await cdpSession.send('Input.insertText', { text: '，' })
        await nextPaint(page)
        await check(page, commaCommitted, commaAt + 1, '逗号后仍在「穿透」之前')
        await page.keyboard.type('X')
        await check(page, commaCommitted.replace('，穿透', '，X穿透'), commaAt + 2, '继续输入不拆开「穿透」')
      })
  }
  await scenario('列表中定稿中文逗号：原生选区可连续跨行误报，主动点击仍接管',
    { doc: commaList, cursor: commaAt }, async (page) => {
      await cdpSession.send('Input.imeSetComposition', { text: '；', selectionStart: 1, selectionEnd: 1 })
      await cdpSession.send('Input.insertText', { text: '，' })
      const previousLine = commaCommitted.indexOf('一项')
      const nextLine = commaCommitted.indexOf('一项', commaAt)
      await check(page, commaCommitted, commaAt + 1, '定稿初始落点正确')
      for (const reported of [commaAt + 2, nextLine, previousLine]) {
        const moved = await page.evaluate((at) => {
          const selection = getSelection()
          const { focusNode, focusOffset } = selection
          window.nativeCaretReported = false
          document.addEventListener('selectionchange', () => { window.nativeCaretReported = true }, { once: true })
          window.moveNativeCaret(at)
          return selection.focusNode !== focusNode || selection.focusOffset !== focusOffset
        }, reported)
        assert.ok(moved, `探针已将 DOM 光标移到 ${reported}`)
        await page.waitForFunction(() => window.nativeCaretReported, null, { timeout: 5000 })
        await nextPaint(page)
        await check(page, commaCommitted, commaAt + 1, `原生选区报到 ${reported} 后仍以定稿为准`)
      }
      const click = await page.evaluate((at) => window.posCoords(at), previousLine)
      await page.mouse.click(click.x, click.y)
      await check(page, commaCommitted, previousLine, '真实点击同一跨行落点时交还选区')
    })
  await scenario('列表中定稿中文逗号：宿主原生全选不被折叠',
    { doc: commaList, cursor: commaAt }, async (page) => {
      await cdpSession.send('Input.imeSetComposition', { text: '；', selectionStart: 1, selectionEnd: 1 })
      await cdpSession.send('Input.insertText', { text: '，' })
      await check(page, commaCommitted, commaAt + 1, '定稿后的折叠光标')
      // VS Code Webview 的宿主全选通过预载脚本执行原生命令，而非 CM6 Ctrl+A。
      assert.ok(await page.evaluate(() => document.execCommand('selectAll')), '原生全选命令已执行')
      await nextPaint(page)
      const after = await read(page)
      assert.deepEqual(after.ranges, [{ from: 0, to: commaCommitted.length }], '保留正文的全选范围')
      assert.match(await page.evaluate(() => getSelection().toString()), /来说，穿透/u, '保留原生选择')
    })
  await scenario('行中定稿标点：CM6 在 compositionend 后读取最后一笔原生文本变更',
    { doc: nestedListDoc, cursor: nestedListCaret }, async (page) => {
      await cdpSession.send('Input.imeSetComposition', { text: '；', selectionStart: 1, selectionEnd: 1 })
      try {
        // 将最后一笔 DOM 变更留给 CM6 的 compositionend 后置 flush。
        await page.evaluate((at) => {
          const content = document.querySelector('.cm-content')
          const { focusNode, focusOffset } = getSelection()
          focusNode.replaceData(focusOffset - 1, 1, '，')
          window.moveNativeCaret(at - 2)
          content.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '，' }))
        }, nestedListCaret)
        await nextPaint(page)
        await check(page, nestedListDoc.replace('解方程显然', '解方程，显然'), nestedListCaret + 1, '最终事务落定后恢复光标')
      } finally {
        // CDP 的原生候选并未被合成事件结束，避免留给下一场景。
        await cdpSession.send('Input.imeSetComposition', { text: '', selectionStart: 0, selectionEnd: 0 })
      }
    })
  for (const [phase, staleBy, afterHandler] of [
    ['input', 2, false], ['compositionend', 2, false], ['compositionend', 0, false], ['compositionend', 2, true],
  ]) {
    const at = nestedListCaret
    await scenario(`行中定稿标点光标：${phase}${afterHandler ? ' 处理器之后' : ''} 上报起点偏移 -${staleBy}`,
      { doc: nestedListDoc, cursor: at }, async (page) => {
        await page.evaluate(({ phase, staleAt, afterHandler }) => {
          const content = document.querySelector('.cm-content')
          let inputs = 0
          content.addEventListener(phase, (event) => {
            if ((phase === 'input' && ++inputs !== 2) || event.data !== '，') return
            if (afterHandler) queueMicrotask(() => window.moveNativeCaret(staleAt))
            else window.moveNativeCaret(staleAt)
          }, !afterHandler)
        }, { phase, staleAt: at - staleBy, afterHandler })
        await cdpSession.send('Input.imeSetComposition', { text: '；', selectionStart: 1, selectionEnd: 1 })
        await cdpSession.send('Input.insertText', { text: '，' })
        await nextPaint(page)
        await check(page, nestedListDoc.replace('解方程显然', '解方程，显然'), at + 1, '定稿后光标应在逗号后')
        await page.keyboard.type('X')
        await check(page, nestedListDoc.replace('解方程显然', '解方程，X显然'), at + 2, '后续输入不打断原词')
      })
  }

  for (const [mark, closing, inFrame] of [['，', '', true], ['“', '”', false]]) {
    const doc = '测试\n  - 好还好好'
    await scenario(`IME 独立旧选区：${inFrame ? '动画帧内上报' : '引号补全后上报'}`,
      { doc, cursor: doc.length }, async (page) => {
        await page.evaluate(({ at, mark, inFrame }) => {
          const content = document.querySelector('.cm-content')
          window.lateSelectionReported = new Promise((resolve) => {
            content.addEventListener('compositionend', (event) => {
              if (event.data !== mark) return
              const report = () => {
                window.moveNativeCaret(at - 2)
                document.addEventListener('selectionchange', resolve, { once: true })
              }
              if (inFrame) requestAnimationFrame(report)
              else queueMicrotask(report)
            }, inFrame)
          })
        }, { at: doc.length, mark, inFrame })
        await cdpSession.send('Input.imeSetComposition', { text: '；', selectionStart: 1, selectionEnd: 1 })
        await cdpSession.send('Input.insertText', { text: mark })
        await page.evaluate(() => window.lateSelectionReported)
        await check(page, doc + mark + closing, doc.length + 1, '独立选区不能覆盖定稿落点')
        await page.keyboard.type('X')
        await check(page, doc + mark + 'X' + closing, doc.length + 2, '下一键仍落在定稿之后')
      })
  }

  for (const [name, retainRange] of [['候选范围尚未收起', true], ['连续两次回报旧落点', false]]) {
    const at = nestedListCaret
    await scenario(`IME 定稿光标持续保护：${name}`, { doc: nestedListDoc, cursor: at }, async (page) => {
      if (retainRange) {
        await page.evaluate(() => {
          document.querySelector('.cm-content').addEventListener('input', (event) => {
            if (event.data !== '，') return
            const selection = getSelection()
            const { focusNode, focusOffset } = selection
            selection.setBaseAndExtent(focusNode, focusOffset - 1, focusNode, focusOffset)
          }, true)
        })
      }
      await cdpSession.send('Input.imeSetComposition', { text: '；', selectionStart: 1, selectionEnd: 1 })
      await cdpSession.send('Input.insertText', { text: '，' })
      await nextPaint(page)
      const committed = nestedListDoc.replace('解方程显然', '解方程，显然')
      for (let i = 0; i < (retainRange ? 1 : 2); i++) {
        await page.evaluate((stale) => window.moveNativeCaret(stale), at - 2)
        await nextPaint(page)
        await check(page, committed, at + 1, `第 ${i + 1} 次原生回报后保留定稿落点`)
      }
      await page.keyboard.type('X')
      await check(page, committed.replace('，显然', '，X显然'), at + 2, '下一键仍写在逗号后')
    })
  }

  {
    const doc = '测试\n  - 好还好好'
    await scenario('IME 选中过候选，不视为用户主动移走光标', { doc, cursor: doc.length }, async (page) => {
      await page.evaluate((at) => {
        document.querySelector('.cm-content').addEventListener('input', (event) => {
          if (event.data === '，') window.moveNativeCaret(at - 2)
        }, true)
      }, doc.length)
      await cdpSession.send('Input.imeSetComposition', { text: '；', selectionStart: 1, selectionEnd: 1 })
      await cdpSession.send('Input.imeSetComposition', { text: '；', selectionStart: 0, selectionEnd: 1 })
      await page.waitForFunction((at) => window.readEditor().from === at && window.readEditor().to === at + 1, doc.length)
      await cdpSession.send('Input.insertText', { text: '，' })
      await nextPaint(page)
      await check(page, doc + '，', doc.length + 1, '候选选区收起后应恢复正确落点')
    })
  }

  const html = '  <div>abc\n  more\n  </div>\n\n正文'
  await scenario('块级 HTML 内定稿标点：原生光标误报到缩进时源码不折叠',
    { doc: html, cursor: html.indexOf('c') }, async (page) => {
      await page.evaluate(() => {
        document.querySelector('.cm-content').addEventListener('input', (event) => {
          if (event.data === '，') window.moveNativeCaret(1)
        }, true)
      })
      await cdpSession.send('Input.imeSetComposition', { text: '；', selectionStart: 1, selectionEnd: 1 })
      await cdpSession.send('Input.insertText', { text: '，' })
      await nextPaint(page)
      const committed = '  <div>ab，c\n  more\n  </div>\n\n正文'
      await check(page, committed, html.indexOf('c') + 1, 'HTML 定稿光标应在标点后')
      const paintedLines = (await page.locator('.cm-content').innerText()).split('\n').filter(Boolean)
      assert.deepEqual(paintedLines, committed.split('\n').filter(Boolean), '源码显形时所有非空行均绘制')
      await page.evaluate((at) => window.locate(at), committed.indexOf('正文'))
      const rendered = page.locator('.vsidian-live-html-content > div')
      assert.ok(await rendered.isVisible(), '离开源码后仍绘制原生 HTML')
      assert.equal((await rendered.innerText()).trimEnd(), 'ab，c\n  more', '渲染保留定稿标点和后续行')
    })

  for (const [doc, expectedCalls] of [['> ```language\n> 例子\n> ```', 0], ['> language', 1]]) {
    const at = doc.indexOf('uage')
    await scenario(`IME 定稿行为链：${expectedCalls ? '正文按定稿光标触发一次' : '围栏内不触发'}`,
      { doc, cursor: at }, async (page) => {
        await page.evaluate(() => {
          window.composeAddonInputs = []
          window.attachAddonBehaviorDrive(({ inputText, userEvent, replaced }) => {
            window.composeAddonInputs.push({ inputText, userEvent, replaced, head: window.readEditor().head })
          })
          document.querySelector('.cm-content').addEventListener('input', (event) => {
            if (event.data === '，') window.moveNativeCaret(0)
          }, true)
        })
        await cdpSession.send('Input.imeSetComposition', { text: '；', selectionStart: 1, selectionEnd: 1 })
        await cdpSession.send('Input.insertText', { text: '，' })
        await nextPaint(page)
        await check(page, doc.replace('language', 'lang，uage'), at + 1, '定稿光标')
        assert.deepEqual(await page.evaluate(() => window.composeAddonInputs), expectedCalls === 0 ? [] : [
          { inputText: '，', userEvent: 'input.type.compose', replaced: null, head: at + 1 },
        ])
      })
  }

  for (const [name, doc, kind] of [
    ['保留附加组件显式导航', '汉字推理解方程显然', 'addon-selection'],
    ['保留恰好落在旧原生位置的显式导航', '汉字推理解方程显然', 'same-target-selection'],
    ['定稿载荷不混入其他编辑', '汉字推理解方程显然', 'observer-edit'],
    ['移出围栏不改变定稿的代码上下文', '> ```language\n> 例子\n> ```', 'observer-selection'],
  ]) {
    const at = kind === 'observer-selection' ? doc.indexOf('uage') : doc.indexOf('显然')
    await scenario(`IME 定稿行为链：${name}`, { doc, cursor: at }, async (page) => {
      await page.evaluate(({ at, kind }) => {
        window.composeAddonInputs = []
        window.attachAddonBehaviorDrive(({ inputText, replaced }) => {
          window.composeAddonInputs.push({ inputText, replaced })
          if (kind === 'same-target-selection') window.moveNativeCaret(at - 2)
          if (kind.endsWith('selection') && kind !== 'observer-selection') {
            window.dispatchEditor({ selection: { anchor: at - 2 }, userEvent: 'select' })
          }
        })
        if (kind.startsWith('observer-')) {
          window.observeComposeEnd(() => queueMicrotask(() => window.dispatchEditor(kind === 'observer-edit'
            ? { changes: { from: 0, to: 2, insert: '甲乙' } }
            : { selection: { anchor: 0 }, userEvent: 'select' })))
        }
      }, { at, kind })
      await cdpSession.send('Input.imeSetComposition', { text: '；', selectionStart: 1, selectionEnd: 1 })
      await cdpSession.send('Input.insertText', { text: '，' })
      await nextPaint(page)
      const text = doc.slice(0, at) + '，' + doc.slice(at)
      if (kind === 'observer-edit') await check(page, '甲乙' + text.slice(2), at + 1, name)
      else await check(page, text, kind === 'observer-selection' ? 0 : at - 2, name)
      assert.deepEqual(await page.evaluate(() => window.composeAddonInputs), kind === 'observer-selection' ? [] : [
        { inputText: '，', replaced: null },
      ])
    })
  }

  {
    const fence = '> ```language\n> 例子\n> ```'
    const at = fence.indexOf('uage')
    await scenario('IME 围栏内晚定稿多个字，不按陈旧选区触发行为链', { doc: fence, cursor: at }, async (page) => {
      await page.evaluate(() => {
        window.composeAddonInputs = []
        window.attachAddonBehaviorDrive(({ inputText }) => window.composeAddonInputs.push(inputText))
      })
      await cdpSession.send('Input.imeSetComposition', { text: '；', selectionStart: 1, selectionEnd: 1 })
      try {
        await page.evaluate(() => {
          const { focusNode, focusOffset } = getSelection()
          focusNode.replaceData(focusOffset - 1, 1, '你好')
          window.moveNativeCaret(0)
          document.querySelector('.cm-content').dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '你好' }))
        })
        await nextPaint(page)
        await check(page, fence.replace('language', 'lang你好uage'), undefined, '围栏内正常定稿')
        assert.deepEqual(await page.evaluate(() => window.composeAddonInputs), [], '代码上下文仍不触发行为链')
      } finally {
        await cdpSession.send('Input.imeSetComposition', { text: '', selectionStart: 0, selectionEnd: 0 })
      }
    })
    const multi = fence + '\n\n尾行'
    await scenario('IME 多光标补偿后，行为链仍以围栏内主光标门控', { doc: multi, cursor: at }, async (page) => {
      await page.evaluate((offsets) => window.setCursors(offsets), [at, multi.length])
      const start = await read(page)
      assert.equal(start.head, at, '主光标在围栏内')
      assert.equal(start.ranges.length, 2, '保留第二光标')
      await page.evaluate(() => {
        window.composeAddonInputs = []
        window.attachAddonBehaviorDrive(({ inputText }) => window.composeAddonInputs.push(inputText))
        document.querySelector('.cm-content').addEventListener('input', (event) => {
          if (event.data === '，') window.moveNativeCaret(0)
        }, true)
      })
      await cdpSession.send('Input.imeSetComposition', { text: '；', selectionStart: 1, selectionEnd: 1 })
      await cdpSession.send('Input.insertText', { text: '，' })
      await nextPaint(page)
      const after = await read(page)
      assert.equal(after.text, multi.replace('language', 'lang，uage') + '，')
      assert.equal(after.head, at + 1)
      assert.deepEqual(after.ranges, [{ from: at + 1, to: at + 1 }, { from: multi.length + 2, to: multi.length + 2 }])
      assert.deepEqual(await page.evaluate(() => window.composeAddonInputs), [], '主光标在代码上下文，不触发行为链')
    })
  }

  for (const [name, cursor, inserted, external, baseText, offset, afterEnd] of [
    ['开闭引号一笔写回', 4, '“”', null, '测试正文', 4],
    ['并发前缀平移完整符号对的写回坐标', 4, '“”', { offset: 0, length: 0, text: 'Z' }, 'Z测试正文', 5],
    ['并发前缀不妨碍正文前的单引号', 2, '“', { offset: 0, length: 0, text: 'Z' }, 'Z测试正文', 3],
    ['相邻删除保留新定稿标点', 4, '“”', { offset: 3, length: 1, text: '' }, '测试正', 3],
    ['定稿后发出前收到非重叠增量', 4, '“”', { offset: 0, length: 0, text: 'Z' }, 'Z测试正文', 5, true],
  ]) {
    const doc = '测试正文'
    await scenario(`IME 无候选且定稿文本晚到：${name}`, { doc, cursor }, async (page) => {
      await page.evaluate(({ cursor, external, afterEnd }) => {
        const content = document.querySelector('.cm-content')
        content.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
        if (external && !afterEnd) window.applyExternalChanges(2, [external])
        const { focusNode, focusOffset } = getSelection()
        focusNode.insertData(focusOffset, '“')
        window.moveNativeCaret(cursor - 1)
        content.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '“' }))
        if (afterEnd) queueMicrotask(() => window.applyExternalChanges(2, [external]))
      }, { cursor, external, afterEnd })
      await nextPaint(page)
      await check(page, baseText.slice(0, offset) + inserted + baseText.slice(offset), offset + 1, name)
      await page.waitForFunction(() => window.readHostMessages().some((message) => message.kind === 'edit.request'))
      const reads = await page.evaluate(() => window.readHostMessages().filter((message) => message.kind === 'edit.request')
        .map(({ baseVersion, changes }) => ({ baseVersion, changes })))
      const baseVersion = external ? 2 : 1
      assert.deepEqual(reads, [{ baseVersion, changes: [{ offset, length: 0, text: inserted }] }], '写回一笔且使用当前宿主坐标')
      await page.evaluate(({ offset, inserted, baseVersion }) =>
        window.ackAndExternalUndo([{ offset, length: inserted.length, text: '' }], baseVersion + 1),
      { offset, inserted, baseVersion })
      await check(page, baseText, offset, '一次撤销只恢复本次输入')
    })
  }

  for (const [ackAt, externalAt, replacement, expected] of [
    [2, 3, 'Q', 'XYZQ“乙AB丙丁C'],
    [3, 5, 'QQ', 'XYZ甲“乙QQAB丁C'],
  ]) {
    await scenario(`IME 定稿待发时连续两条外部增量按各自版本合并：${replacement}`,
      { doc: '甲乙丙丁' }, async (page) => {
        await page.evaluate(({ ackAt, externalAt, replacement }) => {
          const content = document.querySelector('.cm-content')
          window.dispatchEditor({ changes: { from: ackAt, insert: 'AB' }, userEvent: 'input.type' })
          window.dispatchEditor({ changes: { from: 6, insert: 'C' }, userEvent: 'input.type' })
          const [first] = window.readHostMessages().filter(({ kind }) => kind === 'edit.request')
          window.ackEdit(first.seq, 2)
          window.locate(1)
          content.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
          const { focusNode, focusOffset } = getSelection()
          focusNode.insertData(focusOffset, '“')
          content.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '“' }))
          queueMicrotask(() => {
            window.applyExternalChanges(3, [{ offset: 0, length: 0, text: 'XYZ' }])
            // 第二条的 offset 以已插入 XYZ 的宿主版本为基准。
            window.applyExternalChanges(4, [{ offset: externalAt, length: 1, text: replacement }])
          })
        }, { ackAt, externalAt, replacement })
        await nextPaint(page)
        await check(page, expected, undefined, '两条外部修改与本地定稿都显示')
        await page.evaluate(() => window.ackLastEdit(5))
        const requests = await page.evaluate(() => window.readHostMessages().filter(({ kind }) => kind === 'edit.request'))
        assert.equal(requests.length, 3, '不误判为冲突，定稿只写回一笔')
        assert.equal(requests[2].baseVersion, 5)
        assert.deepEqual(requests[2].changes, [{ offset: 4, length: 0, text: '“' }])
      })
  }

  for (const [name, atEnd] of [['已确认边界同点插入保留本地快照，不错位写回', true], ['无关确认不让相邻删除吞标点', false]]) {
    await scenario(`IME 组合增量逆穿已确认编辑：${name}`, { doc: '甲乙丙丁' }, async (page) => {
      const remaining = await page.evaluate((atEnd) => {
        const content = document.querySelector('.cm-content')
        window.dispatchEditor({ changes: { from: atEnd ? 4 : 0, insert: 'A' }, userEvent: 'input.type' })
        window.dispatchEditor({ changes: { from: atEnd ? 0 : 5, insert: 'B' }, userEvent: 'input.type' })
        const [first, second] = window.readHostMessages().filter(({ kind }) => kind === 'edit.request')
        window.ackEdit(first.seq, 2)
        window.locate(atEnd ? 6 : 3)
        content.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
        window.applyExternalChanges(3, [atEnd ? { offset: 5, length: 0, text: 'Z' } : { offset: 3, length: 1, text: '' }])
        const { focusNode, focusOffset } = getSelection()
        focusNode.insertData(focusOffset, '“')
        content.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data: '“' }))
        return second.seq
      }, atEnd)
      await nextPaint(page)
      await nextPaint(page)
      await page.evaluate((seq) => window.ackEdit(seq, 4), remaining)
      const messages = await page.evaluate(() => window.readHostMessages())
      const requests = messages.filter(({ kind }) => kind === 'edit.request')
      if (atEnd) {
        assert.equal(requests.length, 2, '归属有歧义时不向宿主写错误偏移')
        await check(page, 'B甲乙丙丁A“”', 7, '保留未发的引号')
        assert.equal(messages.findLast(({ kind }) => kind === 'conflict.report')?.text, 'B甲乙丙丁A“”', '冲突时可以恢复本地输入')
      } else {
        await check(page, 'A甲乙“丁B', undefined, '本地引号和相邻外部删除都生效')
        assert.equal(requests.length, 3, '不重叠时继续写回')
        assert.equal(requests[2].baseVersion, 4)
        assert.deepEqual(requests[2].changes, [{ offset: 3, length: 0, text: '“' }], '宿主写回与画面的字符次序一致')
      }
    })
  }

  for (const formula of ['$OBS$', '$$OBS$$']) {
    const at = formula.length
    await scenario(`同行公式 ${formula} 后 IME 句号：定稿后才恢复渲染`,
      { doc: formula + '是', cursor: at }, async (page) => {
        const source = page.locator('.cm-content .vsidian-math-source')
        const rendered = page.locator('.cm-content .vsidian-math .katex-html')
        assert.equal(await source.innerText(), formula, '闭合定界符后显示源码')
        await cdpSession.send('Input.imeSetComposition', { text: '，', selectionStart: 1, selectionEnd: 1 })
        await check(page, formula + '，是', at + 1, '候选光标已移出公式')
        assert.ok(await source.isVisible(), '候选选区移出公式时源码仍可见')
        assert.equal(await rendered.isVisible(), false, '候选期间不同时渲染公式')
        await cdpSession.send('Input.insertText', { text: '。' })
        await rendered.waitFor({ state: 'visible' })
        await check(page, formula + '。是', at + 1, '定稿光标应在句号后')
        await page.keyboard.type('X')
        await check(page, formula + '。X是', at + 2, '后续输入应落在句号与原文之间')
      })
  }

  for (const [label, definition] of [
    ['[price _$12]', '[Price   _$12]: https://example.test'],
    ['[price _$12][REF]', '[ref]: https://example.test'],
    ['[price _$12][]', '[Price   _$12]: https://example.test'],
  ]) {
    const line = `${label}, currency $ here`
    const body = line + '\n\n后续公式 $x$\n\n'
    await scenario(`引用定义增删后，实时预览重算公式边界：${label}`, { doc: body + definition, cursor: 0 }, async (page) => {
      const painted = page.locator('.cm-content .vsidian-math .katex-html')
      const firstLine = page.locator('.cm-content .cm-line').first()
      assert.equal(await firstLine.innerText(), line, '有定义的引用保持完整字面文本')
      assert.equal(await painted.count(), 1, '仅排版后续的正常公式')

      await page.evaluate((offset) => window.locate(offset), body.length)
      await page.keyboard.press('Shift+End')
      await page.keyboard.press('Backspace')
      await check(page, body, body.length, '清除引用定义')
      assert.equal(await painted.count(), 2, '无定义的方括号不再充当链接边界')

      await cdpSession.send('Input.insertText', { text: definition })
      await check(page, body + definition, body.length + definition.length, '恢复引用定义')
      assert.equal(await firstLine.innerText(), line, '恢复定义后不再跨标签排版')
      assert.equal(await painted.count(), 1, '后续正常公式仍可见')
    })
  }

  for (const [source, rendered] of [
    ['**粗体**', '粗体'],
    ['**粗\n体**', '粗\n体'],
    ['*斜体*', '斜体'],
    ['~~删除线~~', '删除线'],
    ['==高亮==', '高亮'],
    ['[链接](note.md)', '链接'],
    ['[含空格链接](note one.md)', '含空格链接'],
    ['<https://example.com>', 'https://example.com'],
    ['[[目标|别名]]', '别名'],
  ]) {
    const at = source.length
    await scenario(`行内标记 ${source.replaceAll('\n', '↵')} 后 IME 句号：保留源码至定稿`,
      { doc: source + '是', cursor: at }, async (page) => {
        await cdpSession.send('Input.imeSetComposition', { text: '，', selectionStart: 0, selectionEnd: 1 })
        const candidate = await read(page)
        assert.deepEqual([candidate.from, candidate.to], [at, at + 1], '候选选区完全在标记范围外')
        assert.equal(await page.locator('.cm-content').innerText(), source + '，是', '候选期间保持完整源码')
        await cdpSession.send('Input.insertText', { text: '。' })
        await page.waitForFunction((text) => document.querySelector('.cm-content')?.innerText === text, rendered + '。是')
        await check(page, source + '。是', at + 1, '定稿光标应在句号后')
        await page.keyboard.type('X')
        await check(page, source + '。X是', at + 2, '后续输入应落在句号与原文之间')
      })
  }

  await scenario('双链与公式相邻时，定稿前保留两侧源码',
    { doc: '[[目标|别名]]$OBS$是', cursor: 9 }, async (page) => {
      await cdpSession.send('Input.imeSetComposition', { text: '，', selectionStart: 0, selectionEnd: 1 })
      const candidate = await read(page)
      assert.deepEqual([candidate.from, candidate.to], [9, 10], '候选选区在两侧语法范围外')
      assert.equal(await page.locator('.cm-content').innerText(), '[[目标|别名]]，$OBS$是')
      await cdpSession.send('Input.insertText', { text: '。' })
      // 定稿光标仍贴右侧公式，因此只有左侧双链恢复预览。
      await page.waitForFunction(() => document.querySelector('.cm-content')?.innerText === '别名。$OBS$是')
      await check(page, '[[目标|别名]]。$OBS$是', 10, '定稿光标应在句号后')
      await page.keyboard.type('X')
      await check(page, '[[目标|别名]]。X$OBS$是', 11, '后续输入不跳到任一语法内')
    })

  // ---- 代码上下文 ----
  for (const symbols of [true, false]) {
    await scenario(`行内代码后 IME 句号：组合期保留反引号、结束恢复隐藏（符号辅助 ${symbols}）`,
      { doc: '`test`', cursor: 6 }, async (page) => {
        await page.evaluate((on) => {
          window.setSymbolAutocomplete(on)
          window.setSymbolSelectionWrap(on)
        }, symbols)
        const cdp = cdpSession
        await cdp.send('Input.imeSetComposition', { text: '。', selectionStart: 0, selectionEnd: 1 })
        assert.equal(await page.locator('.cm-content').innerText(), '`test`。', '组合期间反引号保持可见')
        await cdp.send('Input.insertText', { text: '。' })
        await page.waitForFunction(() => document.querySelector('.cm-content')?.textContent === 'test。')
        await check(page, '`test`。', 7, '定稿后光标仍在句号后')
        await page.keyboard.type('X')
        await check(page, '`test`。X', 8, '后续输入在代码外')
      })
  }
  await scenario('代码块内括号照补、Markdown 强调抑制', { doc: CODE_DOC, cursor: 6 }, async (page) => {
    await page.keyboard.type('(')
    await check(page, '```js\n()\n```', 7, '括号补全')
    await page.keyboard.type('*')
    await check(page, '```js\n(*)\n```', 8, '强调抑制')
  })

  // ---- 防误触 ----
  await scenario('反斜杠转义后的星号按普通文字处理', { doc: 'a \\', cursor: 3 }, async (page) => {
    await page.keyboard.type('*')
    await check(page, 'a \\*', 4, '不补对')
  })
  await scenario('英文撇号词中不配对', { doc: 'don', cursor: 3 }, async (page) => {
    await page.keyboard.type("'")
    await check(page, "don'", 4, '不配对')
  })

  // ---- #151 右邻抑制（生态口径对齐）：真实键盘与 IME 提交两路径同口径 ----
  await scenario('右邻正文词字符不越界补全：word 前键 [ 原样插入', { doc: 'a word', cursor: 2 }, async (page) => {
    await page.keyboard.type('[')
    await check(page, 'a [word', 3, '不补闭合')
  })
  await scenario('右邻普通标点不越界补全：逗号前键（ 原样插入', { doc: 'a, b', cursor: 1 }, async (page) => {
    await page.keyboard.type('(')
    await check(page, 'a(, b', 2, '不补闭合')
  })
  await scenario('右邻空白照常补全（对照）', { doc: 'a word', cursor: 1 }, async (page) => {
    await page.keyboard.type('[')
    await check(page, 'a[] word', 2, '照常补全')
  })
  await scenario('右邻闭合类照常补全（对照）：) 前键 [ 得 [])b', { doc: 'a )b', cursor: 2 }, async (page) => {
    await page.keyboard.type('[')
    await check(page, 'a [])b', 3, '闭合类放行')
  })
  await scenario('双链骨架两键成型：[|] 内再键 [ 得 [[|]]（右邻 ] 属闭合类，照补保留）', { doc: '', cursor: 0 }, async (page) => {
    await page.keyboard.type('[')
    await check(page, '[]', 1, '第一键补对')
    await page.keyboard.type('[')
    await check(page, '[[]]', 2, '第二键照补（[[|]] 骨架）')
  })
  await scenario('IME 提交路径同口径：右邻词字符提交全角括号不补', { doc: 'word', cursor: 0 }, async (page) => {
    const cdp = cdpSession
    await cdp.send('Input.imeSetComposition', { text: '（', selectionStart: 1, selectionEnd: 1 })
    await cdp.send('Input.insertText', { text: '（' })
    await check(page, '（word', 1, 'IME 提交不补')
  })

  const inputRoutes = [
    ['键入', (page, mark) => page.keyboard.type(mark)],
    ['IME 定稿', async (_page, mark) => {
      await cdpSession.send('Input.imeSetComposition', { text: mark, selectionStart: 1, selectionEnd: 1 })
      await cdpSession.send('Input.insertText', { text: mark })
    }],
  ]
  for (const [route, input] of inputRoutes) {
    for (const [mark, before, after, close = ''] of [
      ['*', 'word', ' '], ['_', '文件', ''], ['~', '7', ''], ['=', '𠮷', ','], ['$', '金额', ''],
      ['=', '', '𠮷'], ['_', 'a', '字'],
      ['=', '3 ', ',字', '='],
      ['`', '中文', '', '`'], ['(', 'func', '', ')'], ['“', '他说', '', '”'],
    ]) {
      await scenario(`${route}邻字：${before}▏${after} 输入 ${mark}`,
        { doc: before + after, cursor: before.length }, async (page) => {
          await input(page, mark)
          await check(page, before + mark + close + after, before.length + 1, '邻接规则')
        })
    }
  }

  // ---- 表格格内补全（格内允许括号；格区语义另有集成覆盖）----
  await scenario('表格格内键入括号照常补全', { doc: TABLE_DOC, cursor: TABLE_DOC.indexOf('1') + 1 }, async (page) => {
    await page.keyboard.type('(')
    const after = await read(page)
    assert.equal(after.text, TABLE_DOC.replace('1', '1()'), `格内补全: ${JSON.stringify(after)}`)
  })

  // ---- #124 选区包裹：真实键盘选择（Shift+方向键）→ 键入符号 ----
  const selectRight = async (page, times) => {
    for (let i = 0; i < times; i++) {
      await page.keyboard.press('Shift+ArrowRight')
    }
  }
  const checkRanges = async (page, text, expectedRanges, name) => {
    const after = await read(page)
    assert.equal(after.text, text, `${name}: ${JSON.stringify(after)}`)
    assert.deepEqual(after.ranges, expectedRanges, `${name} ranges: ${JSON.stringify(after)}`)
  }
  for (const [route, input] of inputRoutes) {
    await scenario(`${route}选区包裹不受两侧紧贴文字影响`, { doc: 'a字7', cursor: 1 }, async (page) => {
      await selectRight(page, 1)
      await input(page, '=')
      await checkRanges(page, 'a=字=7', [{ from: 2, to: 3 }], '原文仍选中')
    })
  }
  await scenario('选区包裹并保持原文选中：真实键盘选择后键入星号', { doc: 'hello text', cursor: 6 }, async (page) => {
    await selectRight(page, 4)
    await page.keyboard.type('*')
    await checkRanges(page, 'hello *text*', [{ from: 7, to: 11 }], '单段包裹')
  })
  await scenario('连续包裹叠加成粗体（不是切换取消）', { doc: 'hello text', cursor: 6 }, async (page) => {
    await selectRight(page, 4)
    await page.keyboard.type('*')
    await page.keyboard.type('*')
    await checkRanges(page, 'hello **text**', [{ from: 8, to: 12 }], '连续包裹')
  })
  for (const route of ['keyboard', 'ime']) {
    await scenario(`包裹撤销后再次包裹：${route}`, { doc: 'hello text', cursor: 6 }, async (page) => {
      const cdp = route === 'ime' ? cdpSession : null
      const open = route === 'ime' ? '（' : '*'
      const close = route === 'ime' ? '）' : '*'
      await selectRight(page, 4)
      for (let cycle = 0; cycle < 2; cycle++) {
        if (cdp) {
          await cdp.send('Input.imeSetComposition', { text: open, selectionStart: 1, selectionEnd: 1 })
          await cdp.send('Input.insertText', { text: open })
        } else {
          await page.keyboard.type(open)
        }
        await checkRanges(page, `hello ${open}text${close}`, [{ from: 7, to: 11 }], `第 ${cycle + 1} 次包裹`)
        await page.waitForFunction((count) => window.readHostMessages().filter((message) => message.kind === 'edit.request').length >= count,
          cycle + 1)
        await page.keyboard.press('Control+z')
        // #148 竞态守卫：包裹编辑在途未确认时撤销意图暂存，确认后才出站
        // ——宿主可见顺序恒为 edit.request 先于 history.request
        assert.equal(await page.evaluate(() => window.readHostMessages().filter((message) => message.kind === 'history.request').length),
          cycle, '#148 守卫：在途包裹请求未确认时 Ctrl+Z 意图应暂存不出站')
        const undoChanges = cdp
          ? [{ offset: 6, length: 6, text: 'text' }]
          : [{ offset: 6, length: 1, text: '' }, { offset: 11, length: 1, text: '' }]
        await page.evaluate(({ changes, version }) => window.ackAndExternalUndo(changes, version),
          { changes: undoChanges, version: 2 + cycle * 2 })
        assert.equal(await page.evaluate(() => window.readHostMessages().filter((message) => message.kind === 'history.request').length),
          cycle + 1, '确认后撤销意图应按序发往宿主')
        await checkRanges(page, 'hello text', [{ from: 6, to: 10 }], `第 ${cycle + 1} 次撤销`)
      }
    })
  }
  await scenario('反向选区（从右往左选）同样包裹', { doc: 'hello text', cursor: 10 }, async (page) => {
    for (let i = 0; i < 4; i++) {
      await page.keyboard.press('Shift+ArrowLeft')
    }
    await page.keyboard.type('*')
    await checkRanges(page, 'hello *text*', [{ from: 7, to: 11 }], '反向选区包裹')
  })
  await scenario('方括号两键形成 [[wikilink]] 类结构', { doc: 'a word b', cursor: 2 }, async (page) => {
    await selectRight(page, 4)
    await page.keyboard.type('[')
    await page.keyboard.type('[')
    await checkRanges(page, 'a [[word]] b', [{ from: 4, to: 8 }], '双链类结构')
  })
  await scenario('跨段包裹：空行保留、各段原文多 range 保持、第二键不包标记', { doc: '甲段\n\n乙段', cursor: 0 }, async (page) => {
    await selectRight(page, 6)
    await page.keyboard.type('*')
    await checkRanges(page, '*甲段*\n\n*乙段*', [
      { from: 1, to: 3 },
      { from: 7, to: 9 },
    ], '跨段第一键')
    await page.keyboard.type('*')
    await checkRanges(page, '**甲段**\n\n**乙段**', [
      { from: 2, to: 4 },
      { from: 10, to: 12 },
    ], '跨段第二键（多 range 真实键盘经 CM6 replaceSelection）')
  })
  await scenario('代码块内 Markdown 强调不包裹、括号照常包裹', { doc: '```js\nconst a\n```', cursor: 6 }, async (page) => {
    await selectRight(page, 5)
    await page.keyboard.type('*')
    await check(page, '```js\n* a\n```', 7, '强调不包裹（普通替换，仅 const 被替换）')
    await page.keyboard.press('Shift+ArrowLeft')
    await page.keyboard.type('(')
    await checkRanges(page, '```js\n(*) a\n```', [{ from: 7, to: 8 }], '代码内括号包裹')
  })
  await scenario('表格格内局部文本选区照常包裹', { doc: TABLE_DOC, cursor: TABLE_DOC.indexOf('1') }, async (page) => {
    await selectRight(page, 1)
    await page.keyboard.type('*')
    const after = await read(page)
    assert.equal(after.text, TABLE_DOC.replace('1', '*1*'), `格内选区包裹: ${JSON.stringify(after)}`)
  })
  await scenario('粘贴替换选区不包裹', { doc: 'hello text', cursor: 6, grantClipboard: true }, async (page) => {
    await selectRight(page, 4)
    await page.evaluate(() => navigator.clipboard.writeText('**'))
    await page.keyboard.press('Control+v')
    await check(page, 'hello **', 8, '粘贴按普通替换语义')
  })
  await scenario('选中文字经 IME 提交单个起始符号：包裹重建并保持原文选中', { doc: 'hello text', cursor: 6 }, async (page) => {
    const cdp = cdpSession
    await selectRight(page, 4)
    await cdp.send('Input.imeSetComposition', { text: '（', selectionStart: 1, selectionEnd: 1 })
    await cdp.send('Input.insertText', { text: '（' })
    // 组合开始时快照选区，定稿提交单个起始符号 → 重建 open+原文+close
    await checkRanges(page, 'hello （text）', [{ from: 7, to: 11 }], 'IME 提交包裹')
  })
  await scenario('IME 包裹后再次 IME 提交继续叠加（（text））', { doc: 'hello text', cursor: 6 }, async (page) => {
    const cdp = cdpSession
    await selectRight(page, 4)
    await cdp.send('Input.imeSetComposition', { text: '（', selectionStart: 1, selectionEnd: 1 })
    await cdp.send('Input.insertText', { text: '（' })
    await cdp.send('Input.imeSetComposition', { text: '（', selectionStart: 1, selectionEnd: 1 })
    await cdp.send('Input.insertText', { text: '（' })
    await checkRanges(page, 'hello （（text））', [{ from: 8, to: 12 }], 'IME 连续叠加')
  })
  await scenario('跨段选区经 IME 提交：各段包裹且空行保留', { doc: '甲段\n\n乙段', cursor: 0 }, async (page) => {
    const cdp = cdpSession
    await selectRight(page, 6)
    await cdp.send('Input.imeSetComposition', { text: '（', selectionStart: 1, selectionEnd: 1 })
    await cdp.send('Input.insertText', { text: '（' })
    await checkRanges(page, '（甲段）\n\n（乙段）', [
      { from: 1, to: 3 },
      { from: 7, to: 9 },
    ], '跨段 IME 包裹')
    // 出站合并是异步 flush：先等至少一笔到位，再严格断言恰一笔（双写回仍会被抓住）
    await page.waitForFunction(() => window.readHostMessages().filter((message) => message.kind === 'edit.request').length >= 1)
    const requests = await page.evaluate(() => window.readHostMessages().filter((message) => message.kind === 'edit.request'))
    assert.equal(requests.length, 1, `跨段 IME 单笔写回: ${JSON.stringify(requests)}`)
    await cdp.send('Input.imeSetComposition', { text: '（', selectionStart: 1, selectionEnd: 1 })
    await cdp.send('Input.insertText', { text: '（' })
    await checkRanges(page, '（（甲段））\n\n（（乙段））', [
      { from: 2, to: 4 },
      { from: 10, to: 12 },
    ], '跨段 IME 连续叠加')
  })
  await scenario('IME 提交弯引号“：得“text”', { doc: 'hello text', cursor: 6 }, async (page) => {
    const cdp = cdpSession
    await selectRight(page, 4)
    await cdp.send('Input.imeSetComposition', { text: '“', selectionStart: 1, selectionEnd: 1 })
    await cdp.send('Input.insertText', { text: '“' })
    await checkRanges(page, 'hello “text”', [{ from: 7, to: 11 }], 'IME 弯引号对')
  })
  await scenario('IME 提交完整符号对（）不包裹不补全', { doc: 'hello text', cursor: 6 }, async (page) => {
    const cdp = cdpSession
    await selectRight(page, 4)
    await cdp.send('Input.imeSetComposition', { text: '（）', selectionStart: 2, selectionEnd: 2 })
    await cdp.send('Input.insertText', { text: '（）' })
    await check(page, 'hello （）', 8, '完整对普通替换语义')
  })
  await scenario('选区包裹设置关闭后停用、重开后恢复', { doc: 'a word b', cursor: 2 }, async (page) => {
    await page.evaluate(() => window.setSymbolSelectionWrap(false))
    await selectRight(page, 4)
    await page.keyboard.type('*')
    await check(page, 'a * b', 3, '关闭后普通替换（word 被键入字符替换）')
    await page.evaluate(() => window.setSymbolSelectionWrap(true))
    await page.evaluate(() => window.locate(0))
    await selectRight(page, 2)
    await page.keyboard.type('(')
    await checkRanges(page, '(a )* b', [{ from: 1, to: 3 }], '重开后包裹恢复')
  })
  await scenario('多光标双 range 表内键入竖线：逐光标转义、不丢字（评审 P2-8 实证）', { doc: TABLE_DOC, cursor: TABLE_DOC.indexOf('a') + 1 }, async (page) => {
    // 多 range 存续依赖 allowMultipleSelections——#237 起由多光标扩展组
    // （multicursor.ts，默认开）装配并配 clickAddsSelectionRange(alt)：
    // 添加光标手势为 **Alt+click**（此前 CM6 默认 Ctrl/Cmd+click 的伴生
    // 行为已退役——Ctrl+点击是 Live 链接跳转，恒 Alt）。表内落点走既有
    // gridCell 指针路径的 altKey 让路。实测纠正评审预判：多 range 键入 |
    // 不经评审引用的单 range filter 门控，而是 keymap 命令
    // tablePipeKeyHandler 在 keydown 阶段逐 range 转义为 \|
    // （任一 range 无需转义才整体交默认，避免多光标语义分裂）——表格
    // 结构不被裸竖线破坏。断言：双光标建立、两处各自 \|、其余文本逐字
    // 保持、键入后仍双光标（选区贴插入点左侧）
    const second = TABLE_DOC.indexOf('1') + 1
    const at = await page.evaluate((offset) => window.posCoords(offset), second)
    // 真实手势：按住 Alt（键盘修饰键）点击；坐标取边界 +1px 落进右侧
    // 字符左半段，posAtCoords 就近取目标边界（钉住第二光标在 '1' 后，
    // 与字体渲染宽度解耦）。page.mouse.click 是低层 API 无 modifiers 参数
    await page.keyboard.down('Alt')
    await page.mouse.click(at.x + 1, at.y)
    await page.keyboard.up('Alt')
    const two = await read(page)
    assert.equal(two.ranges.length, 2, `双光标建立: ${JSON.stringify(two)}`)
    await page.keyboard.type('|')
    const after = await read(page)
    assert.equal(after.text, '| a\\| | b |\n| --- | --- |\n| 1\\| | 2 |\npara', `多光标键入: ${JSON.stringify(after)}`)
    assert.deepEqual(after.ranges, [{ from: 3, to: 3 }, { from: 29, to: 29 }], `键入后光标: ${JSON.stringify(after)}`)
  })

  // ---- #597 键入路径验收矩阵：filter 放行原始事务 → 内置兜底微任务 ----
  // 终态/出站/撤销/中间态/多 range 五面（行为链组件交互面在 T07 套件钉）。
  const editRequestCount = (page) => page.evaluate(() =>
    window.readHostMessages().filter((message) => message.kind === 'edit.request').length)
  const editRequestsOf = (page) => page.evaluate(() =>
    window.readHostMessages().filter((message) => message.kind === 'edit.request'))
  // 出站是异步 flush（symbolRawInput 强制暂缓 → setTimeout(0)）：先等一笔
  // 到位，再留缓冲窗排除迟到的第二笔，然后严格断言恰一笔增量（双写回
  // 仍会被抓住——比「先到位再断言」更强的防竞态形态）
  const awaitSingleOutbound = async (page, before) => {
    await page.waitForFunction((n) =>
      window.readHostMessages().filter((message) => message.kind === 'edit.request').length >= n + 1, before)
    await new Promise((resolve) => setTimeout(resolve, 150))
    return (await editRequestsOf(page)).length
  }
  await scenario('#597 中文后键入 ( ：终态 中() 光标在括号内（与旧改写逐字一致）', { doc: '中', cursor: 1 }, async (page) => {
    await page.keyboard.insertText('(')
    await check(page, '中()', 2, '补全')
  })
  await scenario('#597 选中文本后键入 【 ：【text】 且选区覆盖原文（真实键盘替换路径）', { doc: 'hello text', cursor: 6 }, async (page) => {
    await selectRight(page, 4)
    await page.keyboard.insertText('【')
    await checkRanges(page, 'hello 【text】', [{ from: 7, to: 11 }], '键入包裹')
  })
  await scenario('#597 补全单笔出站：原始 ( 与兜底 ) 合并一笔 edit.request（一条宿主撤销记录）', { doc: '中', cursor: 1 }, async (page) => {
    const before = await editRequestCount(page)
    await page.keyboard.insertText('(')
    await check(page, '中()', 2, '终态')
    const after = await awaitSingleOutbound(page, before)
    assert.equal(after, before + 1, `补全应恰一笔 edit.request（出站拆笔即撤销粒度破坏）：${JSON.stringify(await editRequestsOf(page))}`)
    const last = (await editRequestsOf(page)).at(-1)
    assert.deepEqual(last.changes, [{ offset: 1, length: 0, text: '()' }],
      `单笔净变更应为插入 '()'（原始与兜底同段合并）：${JSON.stringify(last)}`)
  })
  await scenario('#597 包裹单笔出站：原始替换与兜底重建合并一笔 edit.request', { doc: 'hello text', cursor: 6 }, async (page) => {
    const before = await editRequestCount(page)
    await selectRight(page, 4)
    await page.keyboard.insertText('【')
    await checkRanges(page, 'hello 【text】', [{ from: 7, to: 11 }], '终态')
    const after = await awaitSingleOutbound(page, before)
    assert.equal(after, before + 1, `包裹应恰一笔 edit.request：${JSON.stringify(await editRequestsOf(page))}`)
    const last = (await editRequestsOf(page)).at(-1)
    // 原始替换（[6,10)→'【'）与兜底重建（重建段）复合为一条替换语义
    assert.deepEqual(last.changes, [{ offset: 6, length: 4, text: '【text】' }],
      `单笔净变更应等价「原文→open+原文+close」：${JSON.stringify(last)}`)
  })
  await scenario('#597 键入补全撤销：ack 单记录后一次外部撤销整体恢复', { doc: '中', cursor: 1 }, async (page) => {
    await page.keyboard.insertText('(')
    await check(page, '中()', 2, '终态')
    await page.waitForFunction(() =>
      window.readHostMessages().filter((message) => message.kind === 'edit.request').length >= 1)
    // 宿主撤销单条记录 = 撤整笔 '()'（残留悬空 '(' 即单笔契约破坏）
    await page.evaluate(() => window.ackAndExternalUndo([{ offset: 1, length: 2, text: '' }], 2))
    await check(page, '中', 1, '一次撤销整体恢复')
  })
  await scenario('#597 补全无中间态：渲染帧采样只见初始与终态', { doc: '中', cursor: 1 }, async (page) => {
    await page.evaluate(() => window.resetFrameSamples())
    await nextPaint(page)
    await page.keyboard.insertText('(')
    await check(page, '中()', 2, '终态')
    await nextPaint(page)
    const samples = await page.evaluate(() => window.readFrameSamples())
    assert.ok(samples.length > 0, '帧采样探针应运行')
    assert.ok(samples.every((text) => text === '中' || text === '中()'),
      `渲染帧间不得见中间态（如 '中(' 无闭合）：${JSON.stringify(samples)}`)
  })
  await scenario('#597 包裹无中间态：渲染帧采样只见初始与终态', { doc: 'hello text', cursor: 6 }, async (page) => {
    await selectRight(page, 4)
    await page.evaluate(() => window.resetFrameSamples())
    await nextPaint(page)
    await page.keyboard.insertText('【')
    await checkRanges(page, 'hello 【text】', [{ from: 7, to: 11 }], '终态')
    await nextPaint(page)
    const samples = await page.evaluate(() => window.readFrameSamples())
    assert.ok(samples.length > 0, '帧采样探针应运行（空样本不得静默通过）')
    assert.ok(samples.every((text) => text === 'hello text' || text === 'hello 【text】'),
      `渲染帧间不得见包裹中间态（如 'hello 【' 半成品）：${JSON.stringify(samples)}`)
  })
  // ---- #600 表格空白行首笔：规范化接管域的原始输入契约（真实键盘验收；
  // 行为链载荷/组件让位面在 symbolTypedPath 单测与 T07 套件钉）----
  const BLANK_ROW_DOC = 'a|b|c\n---|---|---\n | | '
  await scenario('#600 空白网格行键入 ( ：补齐源码隔离，兜底闭合后光标在闭合符后', { doc: BLANK_ROW_DOC, cursor: 23 }, async (page) => {
    await page.keyboard.insertText('(')
    await check(page, 'a|b|c\n---|---|---\n| | | () |', 26, 'blankRow 补全')
  })
  await scenario('#600 空白网格行补全单笔出站：整行规范化与兜底闭合合并一笔 edit.request', { doc: BLANK_ROW_DOC, cursor: 23 }, async (page) => {
    const before = await editRequestCount(page)
    await page.keyboard.insertText('(')
    await check(page, 'a|b|c\n---|---|---\n| | | () |', 26, '终态')
    const after = await awaitSingleOutbound(page, before)
    assert.equal(after, before + 1, `blankRow 补全应恰一笔 edit.request：${JSON.stringify(await editRequestsOf(page))}`)
    const last = (await editRequestsOf(page)).at(-1)
    assert.deepEqual(last.changes, [{ offset: 18, length: 5, text: '| | | () |' }],
      `单笔净变更应为整行规范化合并闭合：${JSON.stringify(last)}`)
  })
  await scenario('#600 空白网格行补全撤销：ack 单记录后一次外部撤销整体恢复原文行', { doc: BLANK_ROW_DOC, cursor: 23 }, async (page) => {
    await page.keyboard.insertText('(')
    await check(page, 'a|b|c\n---|---|---\n| | | () |', 26, '终态')
    await page.waitForFunction(() =>
      window.readHostMessages().filter((message) => message.kind === 'edit.request').length >= 1)
    // 宿主撤销单条记录 = 撤整笔整行替换（残留 () 或 ( 即单笔契约破坏）；
    // 光标随外部变更钳入空白网格行首格内容位（19）——既有外部钳制语义
    await page.evaluate(() => window.ackAndExternalUndo([{ offset: 18, length: 10, text: ' | | ' }], 2))
    await check(page, BLANK_ROW_DOC, 19, '一次撤销整体恢复')
  })

  await scenario('#597 多 range 键入 【：各段同步包裹、选区回设覆盖各段原文、逐键单笔出站', { doc: '甲段\n\n乙段', cursor: 0 }, async (page) => {
    // 第一键：跨段单 range 选区 → 兜底按段重建，产物为多 range（各段原文）
    let before = await editRequestCount(page)
    await selectRight(page, 6)
    await page.keyboard.insertText('【')
    await checkRanges(page, '【甲段】\n\n【乙段】', [
      { from: 1, to: 3 },
      { from: 7, to: 9 },
    ], '跨段第一键（多 range 产物）')
    let after = await awaitSingleOutbound(page, before)
    assert.equal(after, before + 1, `第一键应恰一笔 edit.request：${JSON.stringify(await editRequestsOf(page))}`)
    // 第二键前确认第一笔：出站串行化（在途未确认时后续段留守暂缓集，
    // ack 收敛点触发依次出站）——与生产行为一致，先给收敛点
    before = after
    await page.evaluate(() => window.ackLastEdit(2))
    // 第二键：真实键盘多 range 键入（CM6 replaceSelection 逐 range 替换）
    // ——SelectKey 管线让位（selections>1 既有门），各段同步包裹由内置
    // 兜底承担，选区回设覆盖各段原文（里层）
    await page.keyboard.insertText('【')
    await checkRanges(page, '【【甲段】】\n\n【【乙段】】', [
      { from: 2, to: 4 },
      { from: 10, to: 12 },
    ], '跨段第二键（多 range 键入包裹）')
    after = await awaitSingleOutbound(page, before)
    assert.equal(after, before + 1, `第二键应恰一笔 edit.request：${JSON.stringify(await editRequestsOf(page))}`)
  })

  // ---- #125 围栏内两步 Tab 越界：真实 Tab 键驱动生产 keymap 链 ----
  // 优先级「越界 → 表格导航 → 缩进」在此实证（生产控制器装配，非注释推断）
  const tab = (page) => page.keyboard.press('Tab')
  await scenario('粗体两步越界：闭合左边界 → 越过整个闭合标记（不停在 ** 中间）', { doc: '**something**', cursor: 6 }, async (page) => {
    await tab(page)
    await check(page, '**something**', 11, '首按到 ** 左边界')
    await tab(page)
    await check(page, '**something**', 13, '再按越过整个 **（零写回）')
  })
  await scenario('目标是闭合边界而非词尾：**some| thing** 首按落在空格后', { doc: '**some thing**', cursor: 6 }, async (page) => {
    await tab(page)
    await check(page, '**some thing**', 12, '闭合左边界，不是词尾')
  })
  await scenario('斜体/行内代码/高亮/删除线（树围栏全类型）两步越界', { doc: '*斜体正文*', cursor: 3 }, async (page) => {
    await tab(page)
    await check(page, '*斜体正文*', 5, 'Emphasis 闭合左边界')
    await tab(page)
    await check(page, '*斜体正文*', 6, '越出')
  })
  await scenario('行内代码两步越出反引号', { doc: 'a `code` b', cursor: 5 }, async (page) => {
    await tab(page)
    await check(page, 'a `code` b', 7, '闭 ` 左边界')
    await tab(page)
    await check(page, 'a `code` b', 8, '越出')
  })
  await scenario('高亮两步越界', { doc: 'a ==高亮== b', cursor: 5 }, async (page) => {
    await tab(page)
    await check(page, 'a ==高亮== b', 6, 'Highlight 闭合左边界')
    await tab(page)
    await check(page, 'a ==高亮== b', 8, '越出 ==')
  })
  await scenario('删除线两步越界', { doc: 'a ~~删除~~ b', cursor: 5 }, async (page) => {
    await tab(page)
    await check(page, 'a ~~删除~~ b', 6, 'Strikethrough 闭合左边界')
    await tab(page)
    await check(page, 'a ~~删除~~ b', 8, '越出 ~~')
  })
  await scenario('全角括号（行内匹配路径）两步越界', { doc: '（全角括号）', cursor: 3 }, async (page) => {
    await tab(page)
    await check(page, '（全角括号）', 5, '）左边界')
    await tab(page)
    await check(page, '（全角括号）', 6, '越出）')
  })
  await scenario('英文引号交替配对两步越界', { doc: 'say "quoted" ok', cursor: 8 }, async (page) => {
    await tab(page)
    await check(page, 'say "quoted" ok', 11, '闭引号左边界')
    await tab(page)
    await check(page, 'say "quoted" ok', 12, '越出闭引号')
  })
  await scenario('嵌套逐层退出（规格样例四步链）', { doc: '(a **bc** d)', cursor: 6 }, async (page) => {
    await tab(page)
    await check(page, '(a **bc** d)', 7, '**bc|**')
    await tab(page)
    await check(page, '(a **bc** d)', 9, '**bc**|')
    await tab(page)
    await check(page, '(a **bc** d)', 11, '(a **bc** d|')
    await tab(page)
    await check(page, '(a **bc** d)', 12, '(a **bc** d)|')
  })
  const TAB_FENCE_DOC = '| a | **bc** |\n| --- | --- |\n| 1 | 2 |'
  const ROW2 = TAB_FENCE_DOC.indexOf('**bc**')
  await scenario('表格格内先两步越界、越出后切格（全程零写回）', { doc: TAB_FENCE_DOC, cursor: ROW2 + 3 }, async (page) => {
    await tab(page)
    await check(page, TAB_FENCE_DOC, ROW2 + 4, '**bc|**')
    await tab(page)
    await check(page, TAB_FENCE_DOC, ROW2 + 6, '**bc**|（仍在格内）')
    await tab(page)
    await check(page, TAB_FENCE_DOC, TAB_FENCE_DOC.indexOf('1'), '越出围栏后切格（跳过分隔行）')
  })
  await scenario('格内无围栏直接切格', { doc: TAB_FENCE_DOC, cursor: TAB_FENCE_DOC.indexOf('a') + 1 }, async (page) => {
    await tab(page)
    await check(page, TAB_FENCE_DOC, ROW2, '下一格内容首')
  })
  await scenario('围栏外不向右搜索：正文沿用既有整行缩进', { doc: 'something **next**', cursor: 2 }, async (page) => {
    await tab(page)
    await check(page, '  something **next**', 4, '缩进回落')
  })
  await scenario('代码块内 Tab 在括号中插入空格而不越界', { doc: '```js\n(ab)\n```', cursor: 8 }, async (page) => {
    await tab(page)
    await check(page, '```js\n(a  b)\n```', 10, '光标处缩进不越界')
  })
  await scenario('Shift+Tab 不新增反向越界：围栏内仍是反向缩进', { doc: '  **bold** rest', cursor: 7 }, async (page) => {
    await page.keyboard.press('Shift+Tab')
    await check(page, '**bold** rest', 5, '反向缩进原行为')
  })
  await scenario('Tab 越界设置关闭回落、重开恢复（即时生效）', { doc: '**something**', cursor: 6 }, async (page) => {
    await page.evaluate(() => window.setSymbolTabEscape(false))
    await tab(page)
    await check(page, '  **something**', 8, '关闭后围栏内 Tab 变整行缩进')
    await page.evaluate(() => window.setSymbolTabEscape(true))
    await page.evaluate(() => window.locate(8))
    await tab(page)
    await check(page, '  **something**', 13, '重开后越界恢复（新文本 ** 左边界 13）')
  })

  // ---- 中文弯引号交替键入兼容（右引号开新对、引文越过与右引号选区包裹） ----
  await scenario('中文引号交替键入：先 “ 开对、再同/新行输入 ” 同样开新对', { doc: '', cursor: 0 }, async (page) => {
    const cdp = cdpSession
    await cdp.send('Input.imeSetComposition', { text: '“', selectionStart: 1, selectionEnd: 1 })
    await cdp.send('Input.insertText', { text: '“' })
    await check(page, '“”', 1, '第一对补全')
    await cdp.send('Input.insertText', { text: '甲' })
    await check(page, '“甲”', 2, '对内输入')
    // 紧贴闭引号按 ” 越过
    await cdp.send('Input.imeSetComposition', { text: '”', selectionStart: 1, selectionEnd: 1 })
    await cdp.send('Input.insertText', { text: '”' })
    await check(page, '“甲”', 3, '越过第一对闭引号')
    // 同一行紧接已闭合引文后输入 ” 开新对（不再出孤儿闭引号）
    await cdp.send('Input.imeSetComposition', { text: '”', selectionStart: 1, selectionEnd: 1 })
    await cdp.send('Input.insertText', { text: '”' })
    await check(page, '“甲”“”', 4, '同行第二对由右引号补全')
  })
  await scenario('未闭合中文引文末尾补右引号保留单个字符', { doc: '“未闭合', cursor: 4 }, async (page) => {
    await page.keyboard.insertText('”')
    await check(page, '“未闭合”', 5, '手动闭合引文')
  })
  await scenario('选中文字输入中文右引号 ” 正向包裹为 “原文”', { doc: '甲段乙文', cursor: 0 }, async (page) => {
    await page.keyboard.press('Shift+ArrowRight')
    await page.keyboard.press('Shift+ArrowRight')
    await page.keyboard.insertText('”')
    await check(page, '“甲段”乙文', 3, '右引号正向包裹')
  })
  await scenario('多光标两段末尾输入中文右引号 ” 各补成一对', { doc: '甲\n\n乙', cursor: 1 }, async (page) => {
    await page.evaluate(() => window.setCursors([1, 4]))
    const before = (await editRequestsOf(page)).length
    await page.keyboard.insertText('”')
    await checkRanges(page, '甲“”\n\n乙“”', [
      { from: 2, to: 2 },
      { from: 7, to: 7 },
    ], '两段末尾各补成一对')
    const after = await awaitSingleOutbound(page, before)
    assert.equal(after, before + 1, '多光标补对应合并单笔 edit.request')
  })
  await scenario('多光标跨段 IME 定稿中文右引号 ” 各补成一对并单笔出站', { doc: '甲\n\n乙', cursor: 1 }, async (page) => {
    await page.evaluate(() => window.setCursors([1, 4]))
    const before = (await editRequestsOf(page)).length
    await cdpSession.send('Input.imeSetComposition', { text: '”', selectionStart: 1, selectionEnd: 1 })
    await cdpSession.send('Input.insertText', { text: '”' })
    await checkRanges(page, '甲“”\n\n乙“”', [
      { from: 2, to: 2 },
      { from: 7, to: 7 },
    ], '跨段双光标 IME 定稿各补一对')
    const after = await awaitSingleOutbound(page, before)
    assert.equal(after, before + 1, '跨段双光标 IME 补对应单笔出站')
  })
  for (const [label, preCandidate] of [['同候选', '”'], ['换候选', 'a']]) {
    await scenario(`同文本节点双光标 IME ${label}定稿 ” 不改写未参与定稿的旧引号`, { doc: '甲   ”  ', cursor: 2 }, async (page) => {
      await page.evaluate(() => window.setCursors([2, 5]))
      const before = (await editRequestsOf(page)).length
      await cdpSession.send('Input.imeSetComposition', { text: preCandidate, selectionStart: 1, selectionEnd: 1 })
      await cdpSession.send('Input.insertText', { text: '”' })
      await check(page, '甲 ”  ”  ', 3, `同节点 ${label}定稿保留旧引号`)
      const after = await awaitSingleOutbound(page, before)
      assert.equal(after, before + 1, '应仅有一笔出站写回')
      const last = (await editRequestsOf(page)).at(-1)
      assert.deepEqual(
        last.changes,
        [{ offset: 2, length: 0, text: '”' }],
        `未参与定稿的 offset 4 旧引号不得被替换写回：${JSON.stringify(last.changes)}`,
      )
    })
  }
  await scenario('非空引文直接键入 ” 先驱动行为链、无接管时越过且零写回', { doc: '“甲”', cursor: 2 }, async (page) => {
    await page.evaluate(() => {
      window.skipAddonInputs = []
      window.attachAddonBehaviorDrive(({ inputText }) => window.skipAddonInputs.push(inputText))
    })
    const before = (await editRequestsOf(page)).length
    await page.keyboard.insertText('”')
    await check(page, '“甲”', 3, '越过闭引号')
    await page.waitForTimeout(40)
    assert.deepEqual(await page.evaluate(() => window.skipAddonInputs), ['”'], '直接键入跳过应驱动行为链一次')
    assert.equal((await editRequestsOf(page)).length, before, '无接管跳过应零宿主写回')
  })

  // ---- 设置开关即时生效 ----
  await scenario('设置关闭后不补全、重开后恢复', { doc: '', cursor: 0 }, async (page) => {
    await page.evaluate(() => window.setSymbolAutocomplete(false))
    await page.keyboard.type('(')
    await check(page, '(', 1, '关闭后原样插入')
    await page.evaluate(() => window.setSymbolAutocomplete(true))
    await page.keyboard.type('[')
    await check(page, '([]', 2, '重开后补全')
  })
} finally {
  await browser.close()
  await new Promise((resolve) => clipboardServer.close(resolve))
}
console.log(`[符号输入] ${passed}/${total} 通过`)
if (passed !== total) process.exit(1)
