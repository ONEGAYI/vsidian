// 使用浏览器原生键盘回归 #119 列表/引用键位：Enter 前缀延续（各族标记、
// 有序 +1 保宽、任务重置、引用内列表、空项退出）与 Backspace 分层清层
// （顶级清整段、任务单元、嵌套升级、引用剥层）。光标定位走生产
// view.locate 链路；断言只看文本与光标（readEditor）。
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { readFile } from 'node:fs/promises'
import { build, artifactPath, chromium, startFixtureScriptServer } from './runtime.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const bundle = artifactPath(root, 'listEditing/listEditing.js')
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
await build({ entryPoints: [path.join(root, 'test/browser/listEditingFixture.ts')],
  bundle: true, outfile: bundle, format: 'iife',
  loader: { '.woff2': 'file', '.svg': 'file' }, assetNames: 'assets/[name]', plugins: [katexFontStrip, katexMinJs] })

const scenarios = [
  {
    name: 'enter-bullet',
    doc: '- one', cursor: 5, keys: ['Enter'],
    text: '- one\n- ', head: 8,
    // 光标真实性：后续原生输入必须落在新项正文
    type: { keys: 'two', text: '- one\n- two' },
  },
  { name: 'enter-bullet-star', doc: '* one', cursor: 5, keys: ['Enter'], text: '* one\n* ', head: 8 },
  { name: 'enter-ordered', doc: '1. one', cursor: 6, keys: ['Enter'], text: '1. one\n2. ', head: 10 },
  { name: 'enter-ordered-width', doc: '9. one', cursor: 6, keys: ['Enter'], text: '9. one\n10. ', head: 11 },
  { name: 'enter-ordered-pad', doc: '01. one', cursor: 7, keys: ['Enter'], text: '01. one\n02. ', head: 12 },
  { name: 'enter-task-reset', doc: '- [x] one', cursor: 9, keys: ['Enter'], text: '- [x] one\n- [ ] ', head: 16 },
  { name: 'enter-quote', doc: '> one', cursor: 5, keys: ['Enter'], text: '> one\n> ', head: 8 },
  { name: 'enter-quote-nested', doc: '> > one', cursor: 7, keys: ['Enter'], text: '> > one\n> > ', head: 12 },
  { name: 'enter-quote-list', doc: '> - one', cursor: 7, keys: ['Enter'], text: '> - one\n> - ', head: 12 },
  { name: 'enter-list-nested', doc: '- p\n  - sub', cursor: 10, keys: ['Enter'], text: '- p\n  - su\n  - b', head: 15 },
  { name: 'enter-split', doc: '- item', cursor: 4, keys: ['Enter'], text: '- it\n- em', head: 7 },
  { name: 'enter-blank-exit', doc: '- \nnext', cursor: 2, keys: ['Enter'], text: '\nnext', head: 0 },
  { name: 'enter-blank-task-exit', doc: '- [ ] \nnext', cursor: 6, keys: ['Enter'], text: '\nnext', head: 0 },
  { name: 'enter-blank-quote-exit', doc: '> \nnext', cursor: 2, keys: ['Enter'], text: '\nnext', head: 0 },
  { name: 'enter-blank-quote-list', doc: '> - \nnext', cursor: 4, keys: ['Enter'], text: '> \nnext', head: 2 },
  { name: 'enter-blank-nested-quote', doc: '> > \nnext', cursor: 4, keys: ['Enter'], text: '> \nnext', head: 2 },
  { name: 'enter-ordered-paren', doc: '1) one', cursor: 6, keys: ['Enter'], text: '1) one\n2) ', head: 10 },
  { name: 'enter-blank-bare-task-exit', doc: '- [x]', cursor: 5, keys: ['Enter'], text: '', head: 0 },
  { name: 'enter-blank-with-child-default', doc: '- \n  child', cursor: 2, keys: ['Enter'], text: '- \n\n  child', head: 3 },
  { name: 'backspace-clear', doc: '- item', cursor: 2, keys: ['Backspace'], text: 'item', head: 0 },
  { name: 'backspace-ordered', doc: '1. item', cursor: 3, keys: ['Backspace'], text: 'item', head: 0 },
  { name: 'backspace-empty-keep-line', doc: '1. a', cursor: 4, keys: ['Enter', 'Backspace'],
    text: '1. a\n', head: 5, type: { keys: 'b', text: '1. a\nb' } },
  { name: 'backspace-empty-join-on-second', doc: '1. a\n2. ', cursor: 8, keys: ['Backspace', 'Backspace'],
    text: '1. a', head: 4 },
  { name: 'backspace-task-unit', doc: '- [ ] item', cursor: 6, keys: ['Backspace'], text: 'item', head: 0 },
  { name: 'backspace-task-done-unit', doc: '- [x] item', cursor: 6, keys: ['Backspace'], text: 'item', head: 0 },
  { name: 'backspace-quote', doc: '> item', cursor: 2, keys: ['Backspace'], text: 'item', head: 0 },
  { name: 'backspace-quote-layer', doc: '> > item', cursor: 4, keys: ['Backspace'], text: '> item', head: 2 },
  { name: 'backspace-quote-list', doc: '> - item', cursor: 4, keys: ['Backspace'], text: '> item', head: 2 },
  { name: 'backspace-nested-promote', doc: '- p\n  - c', cursor: 8, keys: ['Backspace'], text: '- p\n- c', head: 6 },
  { name: 'backspace-promote-stops-at-number-gap', doc: '5. parent\n   1. moved\n6. next\n10. gap\n1. explicit\n11. keep',
    cursor: 16, keys: ['Backspace'], text: '5. parent\n6. moved\n7. next\n10. gap\n1. explicit\n11. keep', head: 13 },
  { name: 'backspace-inside-mark', doc: '1. item', cursor: 1, keys: ['Backspace'], text: '. item', head: 0 },
  { name: 'backspace-plain-default', doc: 'plain', cursor: 2, keys: ['Backspace'], text: 'pain', head: 1 },
  // #512/#513：多行选区格式化——Shift+End 到行尾后 Shift+ArrowDown 逐行
  // 扩展（原生键盘建选区），操作经 format.command 生产链路触发。多行产物
  // 光标由 CM6 变更映射（不携带独立 selection），只断言文本不锁 head
  // Shift+ArrowDown 的 goal 列使两次下移实际选到文末（三行全选）：
  // 空行跳过不加 `- `、选区内真实行（含尾行）都加——一场景钉两语义
  { name: 'format-blank-skip-bullet', doc: '正文\n\n尾', cursor: 0,
    selectKeys: ['Shift+End', 'Shift+ArrowDown', 'Shift+ArrowDown'], format: 'bulletList',
    text: '- 正文\n\n- 尾' },
  { name: 'format-blank-single-cursor', doc: '', cursor: 0,
    selectKeys: [], format: 'bulletList', text: '- ', head: 2 },
  { name: 'format-ordered-after-children', doc: '1. a\n2. b\n  - c\n  - d\n', cursor: 22,
    format: 'orderedList', text: '1. a\n2. b\n  - c\n  - d\n3. ', head: 25,
    type: { keys: 'e', text: '1. a\n2. b\n  - c\n  - d\n3. e' } },
  { name: 'format-ordered-increment', doc: '甲\n乙\n丙', cursor: 0,
    selectKeys: ['Shift+End', 'Shift+ArrowDown', 'Shift+ArrowDown'], format: 'orderedList',
    text: '1. 甲\n2. 乙\n3. 丙' },
  { name: 'format-ordered-carry', doc: '1. x\n\n甲\n乙', cursor: 6,
    selectKeys: ['Shift+End', 'Shift+ArrowDown'], format: 'orderedList',
    text: '1. x\n\n2. 甲\n3. 乙' },
  { name: 'format-ordered-cancel-with-blank', doc: '1. 甲\n\n2. 乙', cursor: 0,
    selectKeys: ['Shift+End', 'Shift+ArrowDown', 'Shift+ArrowDown'], format: 'orderedList',
    text: '甲\n\n乙' },
  { name: 'format-bullet-cancel', doc: '- 甲\n- 乙', cursor: 0,
    selectKeys: ['Shift+End', 'Shift+ArrowDown'], format: 'bulletList', text: '甲\n乙' },
]

const browser = await chromium.launch({ headless: true,
  channel: process.env.VSIDIAN_TEST_BROWSER_CHANNEL || undefined })
let passed = 0
let fixture
try {
  fixture = await startFixtureScriptServer(bundle)
  for (const s of scenarios) {
    const page = await browser.newPage()
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    try {
      await page.setContent('<div id="app"></div>')
      await page.addStyleTag({ path: bundle.replace(/\.js$/, '.css') })
      await page.addScriptTag({ url: fixture.url })
      await page.evaluate((text) => {
        window.initDoc(text)
      }, s.doc)
      // 先点击聚焦（光标会落到点击处），再经生产 view.locate 链路精确定位
      await page.click('.cm-content')
      await page.evaluate((cursor) => window.locate(cursor), s.cursor)
      for (const key of s.keys ?? []) {
        await page.keyboard.press(key)
      }
      for (const key of s.selectKeys ?? []) {
        await page.keyboard.press(key)
      }
      if (s.format) await page.evaluate((op) => window.formatCommand(op), s.format)
      const after = await page.evaluate(() => window.readEditor())
      assert.equal(after.text, s.text, `${s.name}: ${JSON.stringify(after)}`)
      if (s.head !== undefined) {
        assert.equal(after.head, s.head, `${s.name} head: ${JSON.stringify(after)}`)
      }
      if (s.type) {
        await page.keyboard.type(s.type.keys)
        const typedState = await page.evaluate(() => window.readEditor())
        assert.equal(typedState.text, s.type.text, `${s.name} 后续输入: ${JSON.stringify(typedState)}`)
      }
      assert.deepEqual(errors, [], `${s.name} 页面错误`)
      passed++
      console.log(`[列表键位][PASS] ${s.name}`)
    } finally {
      await page.close()
    }
  }
} finally {
  try { await browser.close() } finally { await fixture?.close() }
}
console.log(`[列表键位] ${passed}/${scenarios.length} 通过`)
if (passed !== scenarios.length) process.exit(1)
