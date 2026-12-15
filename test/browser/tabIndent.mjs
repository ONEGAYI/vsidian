// 使用浏览器原生键盘回归 #120 Tab/Shift+Tab 通用缩进：无选区光标行、
// 选区多行、各类列表两格入列（含宽编号、任务、引用内
// 列表落点）、Shift+Tab 反向与不足全删、表格内导航优先与边界不缩进、
// 代码正文光标插入、容器保护与卡片可见缩进。光标定位走生产 view.locate 链路；多项缩进
// 另检查取消选区后的圆点与缩进。
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { mkdir, readFile } from 'node:fs/promises'
import { build, artifactPath, chromium, startFixtureScriptServer } from './runtime.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const bundle = artifactPath(root, 'tabIndent/tabIndent.js')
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
await build({ entryPoints: [path.join(root, 'test/browser/tabIndentFixture.ts')],
  bundle: true, outfile: bundle, format: 'iife',
  loader: { '.woff2': 'file', '.svg': 'file' }, assetNames: 'assets/[name]', plugins: [katexFontStrip, katexMinJs] })

const TABLE_DOC = '| a | b |\n| --- | --- |\n| 1 | 2 |\npara'
const SIBLINGS = '1. parent\n- first\n- second\n- third\n- untouched'
const NESTED = '1. parent\n  - first\n  - second\n  - third\n- untouched'
const ORDERED_CHILDREN = '1. parent\n   1. first\n   2. second\n2. next\n10. gap\n1. explicit'
const ORDERED_PROMOTED = '1. parent\n2. first\n3. second\n4. next\n10. gap\n1. explicit'
const MISALIGNED = '- parent\n\n10. first\n 11. second\n     - owned'
const ALIGNED = '- parent\n\n  10. first\n  11. second\n      - owned'
const QUOTED_NESTED = '> - parent\n> \n>   10. first\n>    11. second\n> \u00a0lazy\n> \u3000wide'
const QUOTED_PROMOTED = '> - parent\n> \n> 10. first\n> 11. second\n> \u00a0lazy\n> \u3000wide'
const QUOTE_LINES = '10. 项目\n\n> 引用第一行\n> 引用第二行\n\n后续正文'
const QUOTE_IN_ITEM = '10. 项目\n\n    > 引用第一行\n    > 引用第二行\n\n后续正文'
const UNEVEN_QUOTE_LINES = '10. 项目\n\n  > 引用第一行\n> 引用第二行\n\n后续正文'
const MIXED_QUOTE_LINES = '> 10. 项目\n>\n>   > 引用第一行\n>\t> 引用第二行\n\n后续正文'
const MIXED_QUOTE_IN_ITEM = '> 10. 项目\n>\n>     > 引用第一行\n>     > 引用第二行\n\n后续正文'
const MIXED_QUOTE_LIFTED = '> 10. 项目\n>\n> > 引用第一行\n> > 引用第二行\n\n后续正文'
const DEEP_QUOTE_LINES = '> > 10. 项目\n> >\n> >   > 引用第一行\n>\t> > 引用第二行\n\n后续正文'
const DEEP_QUOTE_IN_ITEM = '> > 10. 项目\n> >\n> >     > 引用第一行\n> >     > 引用第二行\n\n后续正文'
const DEEP_QUOTE_LIFTED = '> > 10. 项目\n> >\n> > > 引用第一行\n> > > 引用第二行\n\n后续正文'

// #420 降级 frontmatter 文档对（嵌套 map 源码态；Tab 前后互为镜像）
const DEGRADED_FM = '---\nperm:\n  bash: deny\n---\nbody'
const DEGRADED_FM_TABBED = '---\nperm:\n    bash: deny\n---\nbody'

const LIST_FENCE = '- item\n  ```js\n  foobar\n  ```'
const QUOTE_FENCE = '> ```js\n> foobar\n> ```'
const QUOTED_INLINE_CODE = '- prev\n\n> - >     foo\n>   >     bar'
const QUOTED_INLINE_CODE_TABBED = '- prev\n\n> - >       foo\n>   >       bar'
const QUOTED_INLINE_CODE_NESTED = '- prev\n\n  > - >     foo\n  >   >     bar'
const QUOTED_INLINE_CODE_NESTED_DEDENTED = '- prev\n\n  > - >   foo\n  >   >   bar'
const QUOTED_INLINE_CODE_WITH_PARA = `${QUOTED_INLINE_CODE}\n>\n> para`
const QUOTED_INLINE_CODE_WITH_PARA_NESTED = `${QUOTED_INLINE_CODE_NESTED}\n  >\n  > para`

function tabInCode(name, doc, cardText) {
  const cursor = doc.indexOf('bar')
  return { name, doc, cursor, keys: ['Tab'], cardText,
    text: doc.replace('foobar', 'foo  bar'), head: cursor + 2,
    type: { keys: 'x', text: doc.replace('foobar', 'foo  xbar') } }
}

function shiftInFence(name, text, cardText) {
  const head = text.indexOf('bar')
  return { name, doc: text.replace('foobar', '  foobar'), cursor: head + 2,
    keys: ['Shift+Tab', 'Shift+Tab'], text, head, cardText, focus: 'cm-content',
    type: { keys: 'x', text: text.replace('foobar', 'fooxbar') } }
}

const scenarios = [
  { name: 'tab-plain', doc: 'plain text', cursor: 6, keys: ['Tab'],
    text: '  plain text', head: 8,
    // 光标真实性：后续原生输入落在缩进后的正文
    type: { keys: 'x', text: '  plain xtext' } },
  { name: 'tab-empty-line', doc: 'a\n\nb', cursor: 2, keys: ['Tab'], text: 'a\n  \nb', head: 4 },
  { name: 'tab-bullet', doc: '- p\n- c', cursor: 6, keys: ['Tab'], text: '- p\n  - c', head: 8 },
  { name: 'tab-nested-bullet', doc: '- p\n  - c', cursor: 8, keys: ['Tab'], text: '- p\n    - c', head: 10 },
  { name: 'tab-ordered-wide', doc: '10. p\n11. c', cursor: 10, keys: ['Tab'], text: '10. p\n  11. c', head: 12 },
  { name: 'tab-empty-ordered-start', doc: '1. parent\n2. ', cursor: 13, keys: ['Tab'],
    text: '1. parent\n  1. ', head: 15, type: { keys: 'child', text: '1. parent\n  1. child' } },
  { name: 'tab-task', doc: '- [ ] p\n- [ ] c', cursor: 15, keys: ['Tab'], text: '- [ ] p\n  - [ ] c', head: 17 },
  { name: 'tab-cross-bullet-task', doc: '- a\n- [ ] t', cursor: 11, keys: ['Tab'], text: '- a\n  - [ ] t', head: 13 },
  { name: 'tab-cross-ordered-bullet', doc: '10. a\n- b', cursor: 9, keys: ['Tab'], text: '10. a\n  - b', head: 11 },
  { name: 'tab-quote-list', doc: '> - p\n> - c', cursor: 8, keys: ['Tab'], text: '> - p\n>   - c', head: 10 },
  { name: 'tab-quote-plain', doc: '> q', cursor: 3, keys: ['Tab'], text: '  > q', head: 5 },
  { name: 'tab-code-fence', doc: '```js\n1. code\n```', cursor: 7, keys: ['Tab'],
    text: '```js\n1  . code\n```', head: 9, cardText: '1  . code',
    type: { keys: 'x', text: '```js\n1  x. code\n```' } },
  tabInCode('tab-list-fence', LIST_FENCE, 'foo  bar'),
  { name: 'tab-list-fence-selection', doc: LIST_FENCE, range: [LIST_FENCE.indexOf('foo'), LIST_FENCE.indexOf('bar')],
    keys: ['Tab'], text: LIST_FENCE.replace('foobar', '  foobar'), cardText: '  foobar',
    from: LIST_FENCE.indexOf('foo') + 2, to: LIST_FENCE.indexOf('bar') + 2,
    type: { keys: 'x', text: LIST_FENCE.replace('foobar', '  xbar') } },
  shiftInFence('shift-list-fence-keep-container', LIST_FENCE, 'foobar'),
  { name: 'tab-list-fence-empty', doc: LIST_FENCE.replace('  foobar', ''), cursor: LIST_FENCE.indexOf('  foo'),
    keys: ['Tab'], text: LIST_FENCE.replace('foobar', '  '), head: LIST_FENCE.indexOf('foo') + 2, cardText: '  ',
    type: { keys: 'x', text: LIST_FENCE.replace('foobar', '  x') } },
  tabInCode('tab-list-indented-code', '- item\n\n      foobar'),
  tabInCode('tab-inline-nested-list-code', '- -     foobar'),
  { name: 'shift-inline-nested-list-code', doc: '- -     foobar', cursor: '- -     foobar'.indexOf('bar'),
    keys: ['Shift+Tab'], text: '- -   foobar', head: '- -   foobar'.indexOf('bar'),
    type: { keys: 'x', text: '- -   fooxbar' } },
  tabInCode('tab-inline-list-quote-code', '- >     foobar'),
  tabInCode('tab-inline-quote-nested-list-code', '> - -     foobar'),
  { name: 'shift-inline-indented-list-quote-code', doc: '  - prev\n  - >     foobar',
    cursor: '  - prev\n  - >     foobar'.indexOf('bar'), keys: ['Shift+Tab'],
    text: '  - prev\n  - >   foobar', head: '  - prev\n  - >   foobar'.indexOf('bar'),
    type: { keys: 'x', text: '  - prev\n  - >   fooxbar' } },
  { name: 'tab-quoted-inline-code-selection', doc: QUOTED_INLINE_CODE,
    range: [QUOTED_INLINE_CODE.indexOf('oo'), QUOTED_INLINE_CODE.indexOf('ar')], keys: ['Tab'],
    text: QUOTED_INLINE_CODE_TABBED,
    from: QUOTED_INLINE_CODE_TABBED.indexOf('oo'), to: QUOTED_INLINE_CODE_TABBED.indexOf('ar') },
  { name: 'tab-quoted-inline-code-from-quote-mark', doc: QUOTED_INLINE_CODE,
    range: [QUOTED_INLINE_CODE.indexOf('> - >'), QUOTED_INLINE_CODE.length], keys: ['Tab'],
    text: QUOTED_INLINE_CODE_NESTED,
    from: QUOTED_INLINE_CODE_NESTED.indexOf('> - >'), to: QUOTED_INLINE_CODE_NESTED.length },
  { name: 'tab-quoted-inline-code-span-to-para', doc: QUOTED_INLINE_CODE_WITH_PARA,
    range: [QUOTED_INLINE_CODE_WITH_PARA.indexOf('oo'), QUOTED_INLINE_CODE_WITH_PARA.indexOf('ra')], keys: ['Tab'],
    text: QUOTED_INLINE_CODE_WITH_PARA_NESTED,
    from: QUOTED_INLINE_CODE_WITH_PARA_NESTED.indexOf('oo'), to: QUOTED_INLINE_CODE_WITH_PARA_NESTED.indexOf('ra') },
  { name: 'shift-nested-quoted-inline-code-selection', doc: QUOTED_INLINE_CODE_NESTED,
    range: [QUOTED_INLINE_CODE_NESTED.indexOf('oo'), QUOTED_INLINE_CODE_NESTED.indexOf('ar')], keys: ['Shift+Tab'],
    text: QUOTED_INLINE_CODE_NESTED_DEDENTED,
    from: QUOTED_INLINE_CODE_NESTED_DEDENTED.indexOf('oo'), to: QUOTED_INLINE_CODE_NESTED_DEDENTED.indexOf('ar') },
  tabInCode('tab-quote-fence', QUOTE_FENCE),
  shiftInFence('shift-quote-fence-keep-container', QUOTE_FENCE),
  { name: 'shift-plain', doc: '  plain', cursor: 5, keys: ['Shift+Tab'], text: 'plain', head: 3 },
  { name: 'shift-over-indent', doc: '    plain', cursor: 7, keys: ['Shift+Tab'], text: '  plain', head: 5 },
  { name: 'shift-bullet', doc: '- p\n  - c', cursor: 8, keys: ['Shift+Tab'], text: '- p\n- c', head: 6 },
  { name: 'shift-ordered-wide', doc: '10. p\n    11. c', cursor: 14, keys: ['Shift+Tab'], text: '10. p\n11. c', head: 10 },
  { name: 'shift-insufficient', doc: '- p\n - c', cursor: 7, keys: ['Shift+Tab'], text: '- p\n- c', head: 6 },
  { name: 'shift-nothing-swallows', doc: 'plain', cursor: 2, keys: ['Shift+Tab'], text: 'plain', head: 2 },
  {
    name: 'tab-selection-lines', doc: 'a\nb\nc', range: [0, 3], keys: ['Tab'],
    text: '  a\n  b\nc', from: 2, to: 7,
  },
  {
    name: 'tab-selection-mixed', doc: '- item\nplain', range: [0, 12], keys: ['Tab'],
    text: '  - item\n  plain', from: 2, to: 16,
  },
  {
    name: 'tab-selection-quote-block-into-list', doc: QUOTE_LINES,
    range: [QUOTE_LINES.indexOf('> 引用第一行'), QUOTE_LINES.indexOf('\n\n后续正文')], keys: ['Tab'],
    text: QUOTE_IN_ITEM, from: QUOTE_IN_ITEM.indexOf('> 引用第一行'), to: QUOTE_IN_ITEM.indexOf('\n\n后续正文'),
    listQuote: 'quote-list-indent',
  },
  {
    name: 'tab-selection-uneven-quote-block-into-list', doc: UNEVEN_QUOTE_LINES,
    range: [UNEVEN_QUOTE_LINES.indexOf('> 引用第一行'), UNEVEN_QUOTE_LINES.indexOf('\n\n后续正文')], keys: ['Tab'],
    text: QUOTE_IN_ITEM, from: QUOTE_IN_ITEM.indexOf('> 引用第一行'), to: QUOTE_IN_ITEM.indexOf('\n\n后续正文'),
    listQuote: 'quote-list-indent-uneven',
  },
  {
    name: 'shift-tab-selection-quote-block-out-of-list', doc: QUOTE_IN_ITEM,
    range: [QUOTE_IN_ITEM.indexOf('> 引用第一行'), QUOTE_IN_ITEM.indexOf('\n\n后续正文')], keys: ['Shift+Tab'],
    text: QUOTE_LINES, from: QUOTE_LINES.indexOf('> 引用第一行'), to: QUOTE_LINES.indexOf('\n\n后续正文'),
  },
  {
    name: 'tab-selection-quote-with-mixed-outer-prefix', doc: MIXED_QUOTE_LINES,
    range: [MIXED_QUOTE_LINES.indexOf('> 引用第一行'), MIXED_QUOTE_LINES.indexOf('\n\n后续正文')], keys: ['Tab'],
    text: MIXED_QUOTE_IN_ITEM, from: MIXED_QUOTE_IN_ITEM.indexOf('> 引用第一行'), to: MIXED_QUOTE_IN_ITEM.indexOf('\n\n后续正文'),
    listQuote: 'quote-list-indent-mixed-prefix', outerQuoteDepth: 1,
  },
  {
    name: 'shift-tab-selection-quote-with-mixed-outer-prefix', doc: MIXED_QUOTE_IN_ITEM,
    range: [MIXED_QUOTE_IN_ITEM.indexOf('> 引用第一行'), MIXED_QUOTE_IN_ITEM.indexOf('\n\n后续正文')], keys: ['Shift+Tab'],
    text: MIXED_QUOTE_LIFTED, from: MIXED_QUOTE_LIFTED.indexOf('> 引用第一行'), to: MIXED_QUOTE_LIFTED.indexOf('\n\n后续正文'),
  },
  {
    name: 'tab-selection-quote-with-tab-in-earlier-outer-level', doc: DEEP_QUOTE_LINES,
    range: [DEEP_QUOTE_LINES.indexOf('> 引用第一行'), DEEP_QUOTE_LINES.indexOf('\n\n后续正文')], keys: ['Tab'],
    text: DEEP_QUOTE_IN_ITEM, from: DEEP_QUOTE_IN_ITEM.indexOf('> 引用第一行'), to: DEEP_QUOTE_IN_ITEM.indexOf('\n\n后续正文'),
    listQuote: 'quote-list-indent-mixed-deep-prefix', outerQuoteDepth: 2,
  },
  {
    name: 'shift-tab-selection-quote-with-tab-in-earlier-outer-level', doc: DEEP_QUOTE_IN_ITEM,
    range: [DEEP_QUOTE_IN_ITEM.indexOf('> 引用第一行'), DEEP_QUOTE_IN_ITEM.indexOf('\n\n后续正文')], keys: ['Shift+Tab'],
    text: DEEP_QUOTE_LIFTED, from: DEEP_QUOTE_LIFTED.indexOf('> 引用第一行'), to: DEEP_QUOTE_LIFTED.indexOf('\n\n后续正文'),
  },
  ...['>', '>>'].flatMap(outer => {
    const parent = `${outer}10. 项目\n${outer}`
    const doc = `${parent}\n${outer} > 引用第一行\n${outer} > 引用第二行`
    const nested = `${parent}\n${outer}     > 引用第一行\n${outer}     > 引用第二行`
    const lifted = `${parent}\n${outer}> 引用第一行\n${outer}> 引用第二行`
    const from = text => text.indexOf('> 引用第一行')
    return [
      {
        name: `tab-quote-with-tight-parent-${outer.length}`, doc, range: [from(doc), doc.length],
        keys: ['Tab', 'Shift+Tab', 'Tab'], text: nested, from: from(nested), to: nested.length,
        listQuote: `quote-list-indent-tight-parent-${outer.length}`, outerQuoteDepth: outer.length,
      },
      {
        name: `shift-tab-quote-with-tight-parent-${outer.length}`, doc: nested, range: [from(nested), nested.length],
        keys: ['Shift+Tab'], text: lifted, from: from(lifted), to: lifted.length,
      },
    ]
  }),
  {
    name: 'tab-selection-list-siblings', doc: SIBLINGS,
    range: [SIBLINGS.indexOf('- first'), SIBLINGS.indexOf('- untouched')], keys: ['Tab'],
    text: NESTED, from: NESTED.indexOf('- first'), to: NESTED.indexOf('- untouched'),
    bullets: ['  ◦', '  ◦', '  ◦', '•'],
  },
  {
    name: 'shift-selection-list-siblings', doc: NESTED,
    range: [NESTED.indexOf('- first'), NESTED.indexOf('- untouched')], keys: ['Shift+Tab'],
    text: SIBLINGS, from: SIBLINGS.indexOf('- first'), to: SIBLINGS.indexOf('- untouched'),
    bullets: ['•', '•', '•', '•'],
  },
  {
    name: 'shift-selection-continues-outer-numbering', doc: ORDERED_CHILDREN,
    range: [ORDERED_CHILDREN.indexOf('1. first'), ORDERED_CHILDREN.indexOf('2. next')], keys: ['Shift+Tab'],
    text: ORDERED_PROMOTED, from: ORDERED_PROMOTED.indexOf('2. first'), to: ORDERED_PROMOTED.indexOf('4. next'),
  },
  {
    name: 'tab-selection-list-keeps-child',
    doc: '1.     code\n- first\n  - child\n- second\n- untouched', range: [12, 39], keys: ['Tab'],
    text: '1.     code\n  - first\n    - child\n  - second\n- untouched', from: 14, to: 45,
    bullets: ['  ◦', '    ▪', '  ◦', '•'],
  },
  {
    name: 'tab-selection-aligns-items-from-both-sides', doc: MISALIGNED,
    range: [MISALIGNED.indexOf('10.'), MISALIGNED.length], keys: ['Tab'],
    text: ALIGNED, from: ALIGNED.indexOf('10.'), to: ALIGNED.length,
    bullets: ['•', '      ▪'],
  },
  {
    name: 'shift-selection-preserves-unicode-in-quoted-continuation', doc: QUOTED_NESTED,
    range: [QUOTED_NESTED.indexOf('10.'), QUOTED_NESTED.length], keys: ['Shift+Tab'],
    text: QUOTED_PROMOTED, from: QUOTED_PROMOTED.indexOf('10.'), to: QUOTED_PROMOTED.length,
  },
  {
    name: 'tab-table-nav-priority', doc: TABLE_DOC, cursor: TABLE_DOC.indexOf('1') + 1,
    keys: ['Tab'], text: TABLE_DOC, head: TABLE_DOC.indexOf('2'),
  },
  {
    name: 'shift-table-edge-no-indent', doc: TABLE_DOC, cursor: TABLE_DOC.indexOf('a') + 1,
    keys: ['Shift+Tab'], text: TABLE_DOC, head: TABLE_DOC.indexOf('a') + 1,
  },
  // #420 降级 frontmatter（嵌套 map 源码态）：普通行 2 空格缩进 + 焦点保持
  //（修复前 fm 门控整体放行 → Tab 落穿默认路径 → 焦点逃逸到工作台控件）
  {
    name: 'tab-degraded-fm-blank', doc: '---\nperm:\n\n  bash: deny\n---\nbody', cursor: 10,
    keys: ['Tab'], text: '---\nperm:\n  \n  bash: deny\n---\nbody', head: 12,
    focus: 'cm-content',
  },
  {
    name: 'tab-degraded-fm-nested',
    doc: DEGRADED_FM, cursor: DEGRADED_FM.indexOf('deny') + 4,
    keys: ['Tab'], text: DEGRADED_FM_TABBED, head: DEGRADED_FM_TABBED.indexOf('deny') + 4,
    focus: 'cm-content',
  },
  {
    name: 'shift-degraded-fm-nested',
    doc: DEGRADED_FM_TABBED, cursor: DEGRADED_FM_TABBED.indexOf('deny') + 4,
    keys: ['Shift+Tab'], text: DEGRADED_FM, head: DEGRADED_FM.indexOf('deny') + 4,
    focus: 'cm-content',
  },
  {
    name: 'tab-table-row-selection-no-indent', doc: TABLE_DOC,
    range: [TABLE_DOC.indexOf('| 1'), TABLE_DOC.indexOf('2 |') + 2],
    keys: ['Tab'], text: TABLE_DOC,
    from: TABLE_DOC.indexOf('| 1'), to: TABLE_DOC.indexOf('2 |') + 2,
  },
]

// 两种状态都实拍圆点/减号的墨迹，不能拿 padding 当作源码列的代用品。
async function checkListMarkerColumns(page) {
  const text = '1. 父项\n  - 子项\n  - \n**接续标题**  \n接续正文'
  await page.evaluate(doc => window.initDoc(doc), text)
  const style = await page.addStyleTag({ content: `
    #app .cm-line.vsidian-list-bullet::before,
    #app .cm-line.vsidian-list-ordered,
    #app .cm-line.vsidian-list-marker-visible { color: #f000f0 !important; }
    #app { --vsidian-content-font-family: monospace; }
  ` })
  const markers = page.locator('.cm-line.vsidian-list-bullet')
  async function firstInkX(line, minChroma) {
    const png = await line.screenshot()
    return page.evaluate(async ({ src, minChroma }) => {
      const image = new Image()
      image.src = src
      await image.decode()
      const canvas = document.createElement('canvas')
      canvas.width = image.width
      canvas.height = image.height
      const ctx = canvas.getContext('2d')
      ctx.drawImage(image, 0, 0)
      const pixels = ctx.getImageData(0, 0, image.width, image.height).data
      for (let x = 0; x < image.width; x++) {
        for (let y = 0; y < image.height; y++) {
          const i = (y * image.width + x) * 4
          // 中性底色的 RGB 同升同降；品红墨迹的红、蓝会同时高于绿，
          // 不要求抗锯齿后的绝对绿值仍接近前景色。
          if (Math.min(pixels[i], pixels[i + 2]) - pixels[i + 1] >= minChroma) return x
        }
      }
      return -1
    }, { src: `data:image/png;base64,${png.toString('base64')}`, minChroma })
  }
  async function inkX(line, glyph, minChroma = 64) {
    const x = await firstInkX(line, minChroma)
    assert.ok(x >= 0, `${glyph} 必须真正可见`)
    return x
  }
  const parent = await inkX(page.locator('.cm-line.vsidian-list-ordered').first(), '父项编号')
  const child = await inkX(markers.nth(0), '子项圆点')
  const empty = await inkX(markers.nth(1), '空子项圆点')
  // 让浅色底上的墨迹落在 Linux 细字形抗锯齿会出现的色域，防止误报未绘制。
  const faintInk = await page.addStyleTag({ content: `
    #app .cm-line.vsidian-list-bullet { background-color: white; }
    #app .cm-line.vsidian-list-bullet::before { color: rgba(240, 0, 240, 0.5) !important; }
  ` })
  const faintLine = markers.nth(0)
  // 半透明叠加抗锯齿会进一步稀释色差；同一行关闭字形后不得留下命中。
  const faintMinChroma = 32
  const faint = await inkX(faintLine, '半透明圆点', faintMinChroma)
  assert.ok(Math.abs(faint - child) <= 3, `半透明墨迹仍在同一源码列：${faint} / ${child}`)
  const hideInk = await page.addStyleTag({ content:
    '#app .cm-line.vsidian-list-bullet::before { visibility: hidden !important; }' })
  assert.equal(await firstInkX(faintLine, faintMinChroma), -1, '关闭圆点后同一行没有品红墨迹')
  await hideInk.evaluate(el => el.remove())
  await faintInk.evaluate(el => el.remove())
  const snippet = await page.addStyleTag({ content:
    '.vsidian-list-line.vsidian-list-bullet::before { content: ">" !important; }' })
  assert.equal(await markers.nth(0).evaluate(line => getComputedStyle(line, '::before').content), '">"')
  const stylized = await inkX(markers.nth(0), '旧片段自定义的子项字形')
  assert.ok(Math.abs(stylized - child) <= 3, `旧片段换字形不改变标记的源码列：${stylized} / ${child}`)
  const markerAt = text.indexOf('- 子项')
  await page.evaluate(pos => window.selectRange(pos, pos + 1), markerAt)
  assert.equal(await markers.nth(0).evaluate(line => getComputedStyle(line, '::before').display), 'none',
    '旧片段自定义字形时，选中仍只画源码')
  await page.evaluate(end => window.selectRange(end, end), text.length)
  await snippet.evaluate(el => el.remove())
  const emptyAt = text.indexOf('  - \n') + 2
  await page.evaluate(pos => window.selectRange(pos, pos), emptyAt + 2)
  assert.equal(await inkX(markers.nth(1), '光标在空项正文起点时的圆点'), empty)
  await page.evaluate(pos => window.selectRange(pos, pos + 2), emptyAt)
  assert.equal(await markers.nth(1).evaluate(line => getComputedStyle(line, '::before').content), 'none')
  const emptySource = await inkX(markers.nth(1), '空子项源码减号')
  const space = await markers.nth(1).evaluate(line => {
    const range = document.createRange()
    const leading = line.firstChild
    range.setStart(leading, 0)
    range.setEnd(leading, 2)
    return range.getBoundingClientRect().width / 2
  })
  assert.ok(Math.abs(child - parent - 2 * space) <= 3, `两格源码缩进：${JSON.stringify({ parent, child, space })}`)
  assert.equal(child, empty, '空子项与同级有内容的圆点同列')
  assert.ok(Math.abs(empty - emptySource) <= 3, `显形不横跳：${JSON.stringify({ empty, emptySource })}`)
  assert.equal((await page.evaluate(() => window.readEditor())).text, text)
  await page.evaluate(end => window.selectRange(end, end), text.length)
  await style.evaluate(el => el.remove())
  const liveShot = artifactPath(root, 'screenshots/list-marker-live.png')
  await mkdir(path.dirname(liveShot), { recursive: true })
  await page.screenshot({ path: liveShot })

  await page.evaluate(() => window.showReading())
  const readItem = page.locator('.vsidian-view-reading .vsidian-reading-list ol > li > ul > li:last-child')
  await readItem.locator('strong').waitFor({ state: 'visible' })
  assert.match(await readItem.innerText(), /接续标题\s+接续正文/)
  assert.equal(await readItem.evaluate(li => getComputedStyle(li).listStyleType), 'circle')
  await page.screenshot({ path: artifactPath(root, 'screenshots/list-marker-reading.png') })
  console.log('[缩进键位][PASS] live-list-marker-columns-and-reading')
}

const browser = await chromium.launch({ headless: true,
  channel: process.env.VSIDIAN_TEST_BROWSER_CHANNEL || undefined })
let passed = 0
let fixture
try {
  fixture = await startFixtureScriptServer(bundle)
  const markerPage = await browser.newPage({ viewport: { width: 720, height: 300 } })
  try {
    await markerPage.setContent('<div id="app"></div>')
    await markerPage.addStyleTag({ path: bundle.replace(/\.js$/, '.css') })
    await markerPage.addScriptTag({ url: fixture.url })
    await checkListMarkerColumns(markerPage)
  } finally {
    await markerPage.close()
  }
  for (const s of scenarios) {
    const page = await browser.newPage(s.listQuote ? { viewport: { width: 640, height: 340 } } : undefined)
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
      if (s.range) {
        await page.evaluate(([from, to]) => window.selectRange(from, to), s.range)
      } else {
        await page.evaluate((cursor) => window.locate(cursor), s.cursor)
      }
      for (const key of s.keys) {
        await page.keyboard.press(key)
      }
      const after = await page.evaluate(() => window.readEditor())
      assert.equal(after.text, s.text, `${s.name}: ${JSON.stringify(after)}`)
      if (s.range) {
        assert.equal(after.from, s.from, `${s.name} from: ${JSON.stringify(after)}`)
        assert.equal(after.to, s.to, `${s.name} to: ${JSON.stringify(after)}`)
      } else {
        assert.equal(after.head, s.head, `${s.name} head: ${JSON.stringify(after)}`)
      }
      if (s.cardText !== undefined) {
        const line = page.locator('.cm-line.vsidian-code-card-line:not(.vsidian-code-card-edge-top):not(.vsidian-code-card-edge-bottom)')
        const paint = await line.evaluate(el => {
          const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
          const range = document.createRange()
          let visible = ''
          for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            if (node.parentElement.closest('.vsidian-code-card-linenumber')) continue
            range.selectNodeContents(node)
            const box = range.getBoundingClientRect()
            const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
            if (box.width > 0 && el.contains(hit)) visible += node.textContent
          }
          return visible
        })
        assert.equal(paint, s.cardText, s.name + ' 卡片只显示代码缩进')
        if (s.name === 'tab-list-fence-selection') {
          const file = artifactPath(root, 'screenshots/tab-list-fence.jpg')
          await mkdir(path.dirname(file), { recursive: true })
          await page.locator('.cm-editor').screenshot({ path: file, quality: 80 })
        }
      }
      if (s.bullets) {
        await page.evaluate((end) => window.locate(end), s.text.length)
        const paint = await page.locator('.cm-line.vsidian-list-bullet').evaluateAll((lines) =>
          lines.map(line => (line.querySelector('.vsidian-list-marker-indent')?.textContent ?? '') +
            JSON.parse(getComputedStyle(line, '::before').content)))
        assert.deepEqual(paint, s.bullets,
          `${s.name} 缩进按源码列、字形按列表深度`)
      }
      if (s.focus) {
        const focusClass = await page.evaluate(() => window.readFocus())
        assert.ok(
          typeof focusClass === 'string' && focusClass.includes(s.focus),
          `${s.name} 焦点保持（实际: ${focusClass}）`,
        )
      }
      if (s.type) {
        await page.keyboard.type(s.type.keys)
        const typedState = await page.evaluate(() => window.readEditor())
        assert.equal(typedState.text, s.type.text, `${s.name} 后续输入: ${JSON.stringify(typedState)}`)
      }
      if (s.listQuote) {
        await page.evaluate(() => window.showReading())
        const quote = page.locator(`.vsidian-view-reading ${'blockquote > '.repeat(s.outerQuoteDepth ?? 0)}ol > li > blockquote`)
        await quote.waitFor({ state: 'visible' })
        const painted = await quote.evaluate(el => {
          const box = el.getBoundingClientRect()
          const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)
          return { text: el.innerText, hit: el.contains(hit) }
        })
        assert.ok(painted.hit && painted.text.includes('引用第一行') && painted.text.includes('引用第二行'),
          `${s.name} 两行必须实际绘制在同一列表项的引用块内：${JSON.stringify(painted)}`)
        const screenshot = artifactPath(root, `screenshots/${s.listQuote}.png`)
        await mkdir(path.dirname(screenshot), { recursive: true })
        await page.screenshot({ path: screenshot })
      }
      assert.deepEqual(errors, [], `${s.name} 页面错误`)
      passed++
      console.log(`[缩进键位][PASS] ${s.name}`)
    } finally {
      await page.close()
    }
  }
} finally {
  try { await browser.close() } finally { await fixture?.close() }
}
console.log(`[缩进键位] ${passed}/${scenarios.length} 通过`)
if (passed !== scenarios.length) process.exit(1)
