// @vitest-environment jsdom
// Tab/Shift+Tab 通用行缩进的 webview 键位契约（工单 #120）。
//
// 核心断言（用户可观察行为，非实现复述）：
// - Tab：光标行（无选区）或选区覆盖的各行整行缩进一级，光标/选区随
//   缩进平移；Shift+Tab 反向（至多删一级，不足全删）
// - 子列表在父项标记后两列；成组引用仍对齐正文列。外围引用保留。
// - 代码正文逐光标插入；有选区或反缩进只改容器内的行首
// - 表格上下文不接管（返回 false）：单元格导航归 tableEditing，表格
//   边界放行也不缩进表格行（不破坏表格结构）
// - frontmatter、IME 组合中不接管；无可删空白时 Shift+Tab 仍吞键
//   （返回 true，避免焦点逃逸到工作台）
// - 多选区各 range 覆盖行取并集；选区末端恰在行首不含该行（对齐
//   CM6 changeBySelectedLine 口径）
// - 单笔事务：一次按键一笔文档变更事务（一次撤销整体回退）
import { describe, it, expect } from 'vitest'
import { EditorSelection, EditorState } from '@codemirror/state'
import type { Extension } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { liveDecorationsField } from '../../src/webview/liveDecorations'
import { mathBlocksField } from '../../src/webview/liveMath'
import { tableEditing } from '../../src/webview/tableEditing'
import {
  indentEditing,
  indentLine,
  dedentLine,
} from '../../src/webview/indentEditing'

if (typeof Range !== 'undefined' && Range.prototype.getClientRects === undefined) {
  ;(Range.prototype as unknown as { getClientRects(): DOMRectList }).getClientRects =
    () => [] as unknown as DOMRectList
  ;(Range.prototype as unknown as { getBoundingClientRect(): DOMRect }).getBoundingClientRect =
    () => new DOMRect(0, 0, 0, 0)
}

function makeEditView(
  doc: string,
  selection: { anchor: number; head?: number } | number,
  extra: Extension[] = [],
): EditorView {
  const parent = document.createElement('div')
  document.body.appendChild(parent)
  const sel = typeof selection === 'number'
    ? EditorSelection.single(selection)
    : EditorSelection.range(selection.anchor, selection.head ?? selection.anchor)
  return new EditorView({
    parent,
    state: EditorState.create({
      doc,
      extensions: [liveDecorationsField, mathBlocksField, tableEditing, indentEditing, ...extra],
      selection: sel,
    }),
  })
}

const pressTab = (view: EditorView, shift = false): void => {
  view.contentDOM.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Tab', shiftKey: shift, bubbles: true, cancelable: true }),
  )
}

/** 按一次 Tab/Shift+Tab 后返回文本与主选区，并销毁视图 */
function typed(
  view: EditorView,
  shift = false,
): { text: string; from: number; to: number } {
  pressTab(view, shift)
  const main = view.state.selection.main
  const out = { text: view.state.doc.toString(), from: main.from, to: main.to }
  view.destroy()
  return out
}

// ---- Tab：光标行缩进 ----

describe('Tab 无选区光标行缩进', () => {
  it('普通行：行首插入 2 空格，光标随缩进右移', () => {
    expect(typed(makeEditView('plain text', 6))).toEqual({ text: '  plain text', from: 8, to: 8 })
  })

  it('光标在行首：缩进后光标落在缩进右端', () => {
    expect(typed(makeEditView('plain', 0))).toEqual({ text: '  plain', from: 2, to: 2 })
  })

  it('空行：同样插入 2 空格', () => {
    const doc = 'a\n\nb'
    expect(typed(makeEditView(doc, 2))).toEqual({ text: 'a\n  \nb', from: 4, to: 4 })
  })

  it('列表行：缩进对齐父项内容起点（`- ` 2 格）', () => {
    const doc = '- p\n- c'
    expect(typed(makeEditView(doc, 5))).toEqual({ text: '- p\n  - c', from: 7, to: 7 })
  })

  it('有序宽编号：Tab 写入两格，不受编号宽度影响', () => {
    const doc = '10. p\n11. c'
    expect(typed(makeEditView(doc, 8))).toEqual({ text: '10. p\n  11. c', from: 10, to: 10 })
  })

  it('空有序项成为新子列表首项时，从 1 开始并保持光标在标记后', () => {
    const doc = '1. 数字电路：受限于拓扑，扫一遍即可\n2. '
    expect(typed(makeEditView(doc, doc.length))).toEqual({
      text: '1. 数字电路：受限于拓扑，扫一遍即可\n  1. ', from: doc.length + 2, to: doc.length + 2,
    })
  })

  it('空有序项进入已有同种子列表时，不重置编号', () => {
    const doc = '1. parent\n   1. existing\n2. '
    expect(typed(makeEditView(doc, doc.length))).toEqual({
      text: '1. parent\n   1. existing\n  2. ', from: doc.length + 2, to: doc.length + 2,
    })
  })

  it('有序项正文即使只有不换行空格，也不重置编号', () => {
    const doc = '1. p\n2. \u00a0'
    expect(typed(makeEditView(doc, doc.length))).toEqual({
      text: '1. p\n  2. \u00a0', from: doc.length + 2, to: doc.length + 2,
    })
  })

  it('任务行：对齐上方项内容列（`- ` 2 格——任务标记属内容不计列宽）', () => {
    const doc = '- [ ] p\n- [ ] c'
    expect(typed(makeEditView(doc, doc.indexOf('c') + 1)))
      .toEqual({ text: '- [ ] p\n  - [ ] c', from: doc.indexOf('c') + 3, to: doc.indexOf('c') + 3 })
  })

  it('引用内列表：缩进落在引用前缀右端', () => {
    const doc = '> - p\n> - c'
    // L2 从 6 起，插入点 8（quote 右端）在光标右侧：光标不动
    expect(typed(makeEditView(doc, 7))).toEqual({ text: '> - p\n>   - c', from: 7, to: 7 })
  })

  it('跨族缩进对齐上方项内容列：无序父 + 任务子得 2 格（不取自身标记宽 6，防结构破坏）', () => {
    const doc = '- a\n- [ ] t'
    expect(typed(makeEditView(doc, doc.indexOf('t') + 1)))
      .toEqual({ text: '- a\n  - [ ] t', from: doc.indexOf('t') + 3, to: doc.indexOf('t') + 3 })
  })

  it('跨族缩进：宽编号有序父 + 无序子仍为两格', () => {
    const doc = '10. a\n- b'
    expect(typed(makeEditView(doc, doc.indexOf('b') + 1)))
      .toEqual({ text: '10. a\n  - b', from: doc.indexOf('b') + 3, to: doc.indexOf('b') + 3 })
  })

  it('任务首项（无上文项）：退普通行 2 空格', () => {
    const doc = '- [ ] t'
    expect(typed(makeEditView(doc, doc.indexOf('t') + 1)))
      .toEqual({ text: '  - [ ] t', from: doc.indexOf('t') + 3, to: doc.indexOf('t') + 3 })
  })

  it('纯引用行：普通行语义（行首 2 空格）', () => {
    expect(typed(makeEditView('> q', 3))).toEqual({ text: '  > q', from: 5, to: 5 })
  })

  it('围栏代码正文里的编号是字面文本，Tab 从光标处插入', () => {
    const doc = '```js\n1. code\n```'
    const at = doc.indexOf('1.') + 1
    expect(typed(makeEditView(doc, at))).toEqual({ text: '```js\n1  . code\n```', from: at + 2, to: at + 2 })
  })

  it('块级公式内：普通行语义，不做列表智能对齐', () => {
    const doc = '$$\n10. a\n$$'
    expect(typed(makeEditView(doc, doc.indexOf('a') + 1)))
      .toEqual({ text: '$$\n  10. a\n$$', from: doc.indexOf('a') + 3, to: doc.indexOf('a') + 3 })
  })

  it('公式块内 Shift+Tab 按普通行删行首空白', () => {
    const doc = '$$\n  10. a\n$$'
    expect(typed(makeEditView(doc, doc.indexOf('a') + 1), true))
      .toEqual({ text: '$$\n10. a\n$$', from: doc.indexOf('a') - 1, to: doc.indexOf('a') - 1 })
  })

  it('缩进代码块里的编号是字面文本，Tab 从光标处插入', () => {
    const doc = 'para\n\n    10. code'
    const at = doc.indexOf('10.')
    expect(typed(makeEditView(doc, at + 3)))
      .toEqual({ text: 'para\n\n    10.   code', from: at + 5, to: at + 5 })
  })

  it('嵌套列表再缩进一级：从 2 格到 4 格', () => {
    const doc = '- p\n  - c'
    expect(typed(makeEditView(doc, 7))).toEqual({ text: '- p\n    - c', from: 9, to: 9 })
  })
})

describe('代码正文：光标处插入，选区与反缩进从容器右端起算', () => {
  // 一个 | 表示光标，两个 | 表示选区边界；同时断言源码和按键后的落点。
  function marked(source: string) {
    const [left, middle, right] = source.split('|')
    return { text: source.replaceAll('|', ''), from: left!.length,
      to: left!.length + (right === undefined ? 0 : middle!.length) }
  }
  function check(before: string, after: string, shift = false) {
    const { text, from, to } = marked(before)
    expect(typed(makeEditView(text, { anchor: from, head: to }), shift)).toEqual(marked(after))
  }

  it.each([
    ['行首', '|foo', '  |foo'],
    ['行中', 'foo|bar', 'foo  |bar'],
    ['行尾', 'foo|', 'foo  |'],
    ['空行', '|', '  |'],
    ['局部选区', 'f|oo|bar', '  f|oo|bar'],
    ['多行选区', 'f|oo\n\nba|r\nbaz', '  f|oo\n  \n  ba|r\nbaz'],
    ['字面 > 不是引用', '>|foo', '>  |foo'],
  ])('顶层围栏 Tab：%s', (_, before, after) => {
    check('```js\n' + before + '\n```', '```js\n' + after + '\n```')
  })

  it('围栏标记行仍整行缩进，未闭合围栏的最后一行仍为正文', () => {
    check('```j|s\nfoo\n```', '  ```j|s\nfoo\n```')
    check('```js\nfoo\n``|`', '```js\nfoo\n  ``|`')
    check('> ```j|s\n> foo\n> ```', '  > ```j|s\n> foo\n> ```')
    check('~~~js\nfo|o', '~~~js\nfo  |o')
    check('- item\n  ```js\n  fo|o', '- item\n  ```js\n  fo  |o')
    check('- item\n  ```js\n|', '- item\n  ```js\n    |')
  })

  it.each([
    ['无序', '- item\n  ', '  '],
    ['嵌套无序', '- parent\n  - item\n    ', '    '],
    ['宽编号', '10. item\n    ', '    '],
    ['任务', '- [ ] item\n  ', '  '],
    ['无序同行', '- ', '  '],
    ['有序同行', '1. ', '   '],
    ['引用', '> ', '> '],
    ['紧贴引用', '>>', '>> '],
    ['引用内列表', '> - item\n>   ', '>   '],
    ['列表内引用', '- item\n  > ', '  > '],
  ])('%s围栏：行中、视觉行首、选区、反缩进与容器保护', (_, open, prefix) => {
    const wrap = (body: string) => open + '```js\n' + prefix + body + '\n' + prefix + '```'
    check(wrap('fo|o'), wrap('fo  |o'))
    check(wrap('|foo'), wrap('  |foo'))
    check(wrap('f|oo|'), wrap('  f|oo|'))
    check(wrap('  f|oo|'), wrap('f|oo|'), true)
    check(wrap('f|oo'), wrap('f|oo'), true)
  })

  it.each([
    ['空行', '|', '    |'],
    ['不足一层', ' |', '    |'],
    ['隐藏缩进内部', ' | foo', '    |foo'],
    ['选区含空行', '  f|oo\n\n  b|ar', '    f|oo\n    \n    b|ar'],
    ['跨界 Tab 前', '|\tfoo', '      |foo'],
    ['跨界 Tab 后', '\tfo|o', '\tfo  |o'],
    ['跨界 Tab 选区', '\tf|oo|', '      f|oo|'],
  ])('列表围栏 Tab：%s', (_, before, after) => {
    const wrap = (body: string) => '- item\n  ```js\n' + body + '\n  ```'
    check(wrap(before), wrap(after))
  })

  it.each([
    ['顶层逐行至多两列', '```\n   f|oo\n bar|\n```', '```\n f|oo\nbar|\n```'],
    ['代码中的完整 Tab', '```\n\tf|oo\n```', '```\n  f|oo\n```'],
    ['跨界 Tab', '- ```\n\tfo|o\n  ```', '- ```\n  fo|o\n  ```'],
    ['跨界前还有空格', '- ```\n \tf|oo\n  ```', '- ```\n  f|oo\n  ```'],
    ['跨界余一列再删一格', '1. ```\n\t foo|\n   ```', '1. ```\n   foo|\n   ```'],
    ['恰好填满容器', '10. item\n    ```\n\tfoo|\n    ```', '10. item\n    ```\n\tfoo|\n    ```'],
    ['引用分隔 Tab', '> ```\n>\tfoo|\n> ```', '> ```\n> foo|\n> ```'],
  ])('Shift+Tab：%s', (_, before, after) => check(before, after, true))

  it('裸 > 后仅在正文起点补分隔空格，前缀内的光标移至安全落点', () => {
    const wrap = (body: string) => '> ```js\n' + body + '\n> ```'
    check(wrap('>|'), wrap('>   |'))
    check(wrap('>|foo'), wrap('>   |foo'))
    check(wrap('>f|oo'), wrap('>f  |oo'))
    check(wrap('>f|oo|'), wrap('>   f|oo|'))
    check(wrap('|> foo'), wrap('>   |foo'))
    check(wrap('> >|foo'), wrap('> >  |foo'))
    check('> - item\n>   ```\n>|\n>   ```', '> - item\n>   ```\n>     |\n>   ```')
  })

  it.each([
    ['顶层', '', ''],
    ['列表', '- item\n\n', '  '],
    ['宽编号', '10. item\n\n', '    '],
    ['引用', '', '> '],
    ['引用内列表', '> - item\n>\n', '>   '],
    ['列表内引用', '- item\n', '  > '],
  ])('%s缩进代码块：首行、续行、选区及可退回的四格语法缩进', (_, lead, prefix) => {
    const start = lead + prefix
    check(start + '    foo| bar', start + '    foo  | bar')
    check(start + '    f|oo| bar', start + '      f|oo| bar')
    check(start + '    foo| bar', start + '  foo| bar', true)
    const next = start + '    foo\n' + prefix
    check(next + '    b|ar', next + '    b  |ar')
    check(next + '    b|ar', next + '  b|ar', true)
    check(next + '|\n' + prefix + '    bar', next + '|\n' + prefix + '    bar', true)
  })

  it('缩进代码块内的空行不补列表缩进，字面 > 不作容器', () => {
    check('- item\n\n      foo\n|\n      bar', '- item\n\n      foo\n  |\n      bar')
    check('    >|foo', '    >  |foo')
  })

  it('缩进代码块首行与列表标记同行，正文操作不挪动标记', () => {
    check('-     fo|o', '-     fo  |o')
    check('> 10.     f|oo|', '> 10.       f|oo|')
    check('-     fo|o', '-   fo|o', true)
  })

  it.each([
    ['双层无序', '- - '],
    ['三层无序', '- - - '],
    ['无序内宽有序', '- 10. '],
    ['列表内引用', '- > '],
    ['列表内双层引用', '- > > '],
    ['列表内紧贴双层引用', '- >> '],
    ['带前项缩进列表内引用', '  - prev\n  - > '],
    ['引用内带前项列表内引用', '> - prev\n> - > '],
    ['引用内双层无序', '> - - '],
    ['引用内列表内引用', '> - > '],
    ['紧贴引用内列表内引用', '>- > '],
    ['列表内引用内列表', '- > - '],
    ['多层交错', '> > - > - '],
  ])('同行多层容器缩进代码块（%s）：光标插入、选区与反缩进保留外层前缀', (_, prefix) => {
    check(prefix + '    foo|bar', prefix + '    foo  |bar')
    check(prefix + '    f|oo|bar', prefix + '      f|oo|bar')
    check(prefix + '    foo|bar', prefix + '  foo|bar', true)
  })

  it('同行多层容器缩进代码块：引用分隔 Tab、多行正文与非代码首行边界', () => {
    check('10. >\t  fo|o', '10. >\t  fo  |o')
    check('10. >\t  fo|o', '10. >   fo|o', true)
    // 多行同行嵌套缩进代码：单行与纯正文选区只改代码正文
    check('- parent\n- >     fo|o\n  >     bar', '- parent\n- >     fo  |o\n  >     bar')
    check('- parent\n- >     foo\n  >     ba|r', '- parent\n- >     foo\n  >     ba  |r')
    check('- parent\n- >     f|oo\n  >     b|ar', '- parent\n- >       f|oo\n  >       b|ar')
    check('- parent\n- >     f|oo\n  >     b|ar', '- parent\n- >   f|oo\n  >   b|ar', true)
    check('- -     foo\n        ba|r', '- -     foo\n        ba  |r')
    check('- -     foo\n        ba|r', '- -     foo\n      ba|r', true)
    check('- -     f|oo\n        b|ar', '- -       f|oo\n          b|ar')
    check('- -     f|oo\n        b|ar', '- -   f|oo\n      b|ar', true)
    check('> - -     f|oo\n>         b|ar', '> - -       f|oo\n>           b|ar')
    check('> - -     f|oo\n>         b|ar', '> - -   f|oo\n>       b|ar', true)
    // 多光标同落同行嵌套多行代码正文内：各光标分别插入，不触发外层列表移动
    const multiDoc = '- parent\n- >     foo\n  >     bar'
    const view = makeEditView(multiDoc, 0, [EditorState.allowMultipleSelections.of(true)])
    view.dispatch({ selection: EditorSelection.create([
      EditorSelection.cursor(multiDoc.indexOf('foo') + 2),
      EditorSelection.cursor(multiDoc.indexOf('bar') + 2),
    ]) })
    pressTab(view)
    expect(view.state.doc.toString()).toBe('- parent\n- >     fo  o\n  >     ba  r')
    view.destroy()
    // 反例：同行多层嵌套开围栏行与空项后次行缩进代码块仍按非正文整行处理
    check('- - ```j|s\n    foo\n    ```', '  - - ```j|s\n    foo\n    ```')
    check('-|\n      foo', '  -|\n      foo')
  })

  it('外层引用可被列表项接纳或退层时，纯代码跨行选区与多光标仍优先改代码正文', () => {
    // 紧邻可接纳列表项：纯代码选区不抢走为外层引用移动
    check('- prev\n\n> - >     f|oo\n>   >     b|ar', '- prev\n\n> - >       f|oo\n>   >       b|ar')
    check('- prev\n\n> - >     f|oo\n>   >     b|ar', '- prev\n\n> - >   f|oo\n>   >   b|ar', true)
    // 已在父列表项内：纯代码选区 Tab 不被 delta=0 吞掉，Shift+Tab 不把整个引用退层
    check('- prev\n\n  > - >     f|oo\n  >   >     b|ar', '- prev\n\n  > - >       f|oo\n  >   >       b|ar')
    check('- prev\n\n  > - >     f|oo\n  >   >     b|ar', '- prev\n\n  > - >   f|oo\n  >   >   b|ar', true)
    // 直接引用缩进代码块同样区分纯代码选区与容器移动
    check('10. parent\n\n>     f|oo\n>     b|ar', '10. parent\n\n>       f|oo\n>       b|ar')
    check('10. parent\n\n>     f|oo\n>     b|ar', '10. parent\n\n>   f|oo\n>   b|ar', true)
    check('10. parent\n\n    >     f|oo\n    >     b|ar', '10. parent\n\n    >       f|oo\n    >       b|ar')
    check('10. parent\n\n    >     f|oo\n    >     b|ar', '10. parent\n\n    >   f|oo\n    >   b|ar', true)
    // 双层外围引用中内层引用可被列表项接纳时，纯代码选区仍只改代码正文
    check('> - prev\n>\n> > - >     f|oo\n> >   >     b|ar', '> - prev\n>\n> > - >       f|oo\n> >   >       b|ar')
    check('> - prev\n>\n> > - >     f|oo\n> >   >     b|ar', '> - prev\n>\n> > - >   f|oo\n> >   >   b|ar', true)
    // 多光标同落引用内同行嵌套代码正文：各光标分别插入，不触发外层引用入列
    const multiDoc = '- prev\n\n> - >     foo\n>   >     bar'
    const view = makeEditView(multiDoc, 0, [EditorState.allowMultipleSelections.of(true)])
    view.dispatch({ selection: EditorSelection.create([
      EditorSelection.cursor(multiDoc.indexOf('foo') + 2),
      EditorSelection.cursor(multiDoc.indexOf('bar') + 2),
    ]) })
    pressTab(view)
    expect(view.state.doc.toString()).toBe('- prev\n\n> - >     fo  o\n>   >     ba  r')
    view.destroy()
    // 独立多光标额外落到同引用后续段落（不选中间空引用行或紧邻行）：代码逐光标插入、普通行缩进一次，不拆散引用
    for (const [doc, expected] of [
      ['- prev\n\n> - >     foo\n>   >     bar\n>\n> para',
        '- prev\n\n> - >     fo  o\n>   >     ba  r\n>\n  > para'],
      ['- prev\n\n> - >     foo\n>   >     bar\n> para',
        '- prev\n\n> - >     fo  o\n>   >     ba  r\n  > para'],
    ] as const) {
      const multi = makeEditView(doc, 0, [EditorState.allowMultipleSelections.of(true)])
      multi.dispatch({ selection: EditorSelection.create([
        EditorSelection.cursor(doc.indexOf('foo') + 2),
        EditorSelection.cursor(doc.indexOf('bar') + 2),
        EditorSelection.cursor(doc.indexOf('para') + 2),
      ]) })
      pressTab(multi)
      expect(multi.state.doc.toString()).toBe(expected)
      multi.destroy()
    }
    // 纯代码跨行选区叠加同引用后续段落的独立光标：代码按选区缩进、后续普通引用行缩进一次
    const mixedDoc = '- prev\n\n> - >     foo\n>   >     bar\n>\n> para'
    const mixedView = makeEditView(mixedDoc, 0, [EditorState.allowMultipleSelections.of(true)])
    mixedView.dispatch({ selection: EditorSelection.create([
      EditorSelection.range(mixedDoc.indexOf('oo'), mixedDoc.indexOf('ar')),
      EditorSelection.cursor(mixedDoc.indexOf('para') + 2),
    ]) })
    pressTab(mixedView)
    expect(mixedView.state.doc.toString()).toBe('- prev\n\n> - >       foo\n>   >       bar\n>\n  > para')
    mixedView.destroy()
    // 同理：外层列表项内同行代码 + 子列表项上的独立多光标不触发整项移动
    const listMultiDoc = '- parent\n- >     foo\n  >     bar\n  - child'
    const listMultiView = makeEditView(listMultiDoc, 0, [EditorState.allowMultipleSelections.of(true)])
    listMultiView.dispatch({ selection: EditorSelection.create([
      EditorSelection.cursor(listMultiDoc.indexOf('foo') + 2),
      EditorSelection.cursor(listMultiDoc.indexOf('bar') + 2),
      EditorSelection.cursor(listMultiDoc.indexOf('child') + 2),
    ]) })
    pressTab(listMultiView)
    expect(listMultiView.state.doc.toString()).toBe('- parent\n- >     fo  o\n  >     ba  r\n    - child')
    listMultiView.destroy()
  })

  it('无代码缩进仍吞键，不删除前缀或写回文档', () => {
    const doc = '- item\n  ```\n  foo\n  ```'
    const view = makeEditView(doc, doc.indexOf('foo'))
    expect(dedentLine(view)).toBe(true)
    expect(view.state.doc.toString()).toBe(doc)
    view.destroy()
  })

  it('选中父项或引用首行时，围栏与缩进代码块按整个容器平移', () => {
    check('- parent\n|- item\n\n      foo|', '- parent\n  |- item\n\n        foo|')
    check('10. parent\n\n|> ```\n> foo\n> ```|', '10. parent\n\n    |> ```\n    > foo\n    > ```|')
    check('10. parent\n\n|>     foo\n>     bar|', '10. parent\n\n    |>     foo\n    >     bar|')
    check('- parent\n|- -     foo\n  - child|', '- parent\n  |- -     foo\n    - child|')
    check('- parent\n- -     f|oo\n  - chi|ld', '- parent\n  - -     f|oo\n    - chi|ld')
    check('- parent\n|- >     foo\n  >     bar|', '- parent\n  |- >     foo\n    >     bar|')
    check('- parent\n- >     f|oo\n  >     bar\n  - chi|ld', '- parent\n  - >     f|oo\n    >     bar\n    - chi|ld')
    check('10. parent\n\n|> - >     foo\n>   >     bar|', '10. parent\n\n    |> - >     foo\n    >   >     bar|')
    check('- prev\n\n|> - >     foo\n>   >     bar|', '- prev\n\n  |> - >     foo\n  >   >     bar|')
    check('- prev\n\n  |> - >     foo\n  >   >     bar|', '- prev\n\n|> - >     foo\n>   >     bar|', true)
    check('> - prev\n>\n> |> - >     foo\n> >   >     bar|', '> - prev\n>\n>   |> - >     foo\n>   >   >     bar|')
    check('- prev\n\n> - >     f|oo\n>   >     bar\n>\n> pa|ra', '- prev\n\n  > - >     f|oo\n  >   >     bar\n  >\n  > pa|ra')
    check('10. parent\n\n>     f|oo\n>     bar\n>\n> pa|ra', '10. parent\n\n    >     f|oo\n    >     bar\n    >\n    > pa|ra')
  })

  it('混合多光标：代码逐光标插入，普通行只缩进一次，主光标与单笔撤销不变', () => {
    const doc = 'plain\n```\nabc\ndef\n```'
    const undo: string[] = []
    const view = makeEditView(doc, 0, [EditorState.allowMultipleSelections.of(true),
      EditorView.updateListener.of(update => {
        for (const tr of update.transactions) {
          if (!tr.docChanged) continue
          expect(tr.isUserEvent('input.indent')).toBe(true)
          expect(tr.scrollIntoView).toBe(true)
          undo.push(tr.changes.invert(tr.startState.doc).apply(tr.newDoc).toString())
        }
      })])
    view.dispatch({ selection: EditorSelection.create(
      [1, 3, 11, 12, 16].map(pos => EditorSelection.cursor(pos)), 3) })
    pressTab(view)
    expect(view.state.doc.toString()).toBe('  plain\n```\na  b  c\nde  f\n```')
    expect(view.state.selection.ranges.map(r => r.head)).toEqual([3, 5, 15, 18, 24])
    expect(view.state.selection.mainIndex).toBe(3)
    expect(undo).toEqual([doc])
    view.destroy()
  })

  it('多个光标落在隐藏缩进内和正文起点时，每个光标各插两格且保留各自落点', () => {
    const doc = '- ```\n  foo\n  ```'
    const at = doc.indexOf('foo')
    const view = makeEditView(doc, at, [EditorState.allowMultipleSelections.of(true)])
    view.dispatch({ selection: EditorSelection.create(
      [at - 1, at, at + 1].map(pos => EditorSelection.cursor(pos))) })
    pressTab(view)
    expect(view.state.doc.toString()).toBe('- ```\n      f  oo\n  ```')
    expect(view.state.selection.ranges.map(r => r.head)).toEqual([at + 2, at + 4, at + 7])
    view.destroy()
  })

  it('非空选区只在覆盖行优先，同一行不再按光标重复插入', () => {
    const view = makeEditView('```\nabcdef\nghi\n```', 0, [EditorState.allowMultipleSelections.of(true)])
    view.dispatch({ selection: EditorSelection.create([
      EditorSelection.cursor(5), EditorSelection.range(9, 7), EditorSelection.cursor(12),
    ]) })
    pressTab(view)
    expect(view.state.doc.toString()).toBe('```\n  abcdef\ng  hi\n```')
    expect(view.state.selection.ranges.map(r => [r.anchor, r.head])).toEqual([[7, 7], [11, 9], [16, 16]])
    view.destroy()
  })
})

// ---- Tab：选区多行 ----

describe('Tab 选区多行缩进', () => {
  it('选区覆盖的各行全部缩进，选区随平移', () => {
    const doc = 'a\nb\nc'
    const out = typed(makeEditView(doc, { anchor: 0, head: 3 }))
    expect(out.text).toBe('  a\n  b\nc')
    expect(out.from).toBe(2)
    expect(out.to).toBe(7)
  })

  it('选区末端恰在行首不含该行（对齐 CM6 选区行口径）', () => {
    const doc = 'a\nb\nc'
    const out = typed(makeEditView(doc, { anchor: 0, head: 2 }))
    expect(out.text).toBe('  a\nb\nc')
  })

  it('选区从行中间开始：该行仍整行缩进', () => {
    const doc = 'aaa\nbbb'
    const out = typed(makeEditView(doc, { anchor: 1, head: 5 }))
    expect(out.text).toBe('  aaa\n  bbb')
    expect(out.from).toBe(3)
    expect(out.to).toBe(9)
  })

  it('列表与普通行混选：各行按自身单位缩进', () => {
    const doc = '- item\nplain'
    const out = typed(makeEditView(doc, { anchor: 0, head: 12 }))
    expect(out.text).toBe('  - item\n  plain')
  })

  it('多行引用对齐上方有序列表项的正文列，Shift+Tab 整块退出', () => {
    const doc = '10. parent\n> first\n> second\n\noutside'
    const nested = '10. parent\n    > first\n    > second\n\noutside'
    const view = makeEditView(doc, { anchor: doc.indexOf('> first'), head: doc.indexOf('\n\noutside') })
    try {
      pressTab(view)
      expect(view.state.doc.toString()).toBe(nested)
      expect(view.state.selection.main.from).toBe(nested.indexOf('> first'))
      expect(view.state.selection.main.to).toBe(nested.indexOf('\n\noutside'))
      pressTab(view)
      expect(view.state.doc.toString()).toBe(nested)

      pressTab(view, true)
      expect(view.state.doc.toString()).toBe(doc)
    } finally {
      view.destroy()
    }
  })

  it.each([
    ['顶层', '10. parent\n\n  > first\n> second\n > > deeper',
      '10. parent\n\n    > first\n    > second\n    > > deeper',
      '10. parent\n\n> first\n> second\n> > deeper'],
    ['外围引用内', '> 10. parent\n>\n>   > first\n> > second\n>  > > deeper',
      '> 10. parent\n>\n>     > first\n>     > second\n>     > > deeper',
      '> 10. parent\n>\n> > first\n> > second\n> > > deeper'],
  ])('同一引用的标记有不同缩进时仍对齐同一列表正文列（%s）', (_, doc, nested, lifted) => {
    const view = makeEditView(doc, { anchor: doc.indexOf('> first'), head: doc.length })
    try {
      pressTab(view)
      expect(view.state.doc.toString()).toBe(nested)
      expect(view.state.selection.main.from).toBe(nested.indexOf('> first'))
      expect(view.state.selection.main.to).toBe(nested.length)
      pressTab(view, true)
      expect(view.state.doc.toString()).toBe(lifted)
    } finally {
      view.destroy()
    }
  })

  it('引用行在列表项内有不同缩进时，Shift+Tab 都退到列表标记列', () => {
    const doc = '10. parent\n\n    > first\n      > second'
    expect(typed(makeEditView(doc, { anchor: doc.indexOf('> first'), head: doc.length }), true).text)
      .toBe('10. parent\n\n> first\n> second')
  })

  it.each([
    ['父项用空格', '> 10. parent\n>\n>   > first\n>\t> second',
      '> 10. parent\n>\n>     > first\n>     > second',
      '> 10. parent\n>\n> > first\n> > second'],
    ['父项的外围引用续行用制表符', '> Intro\n>\n>\t10. parent\n>\n> > first\n>\t> second',
      '> Intro\n>\n>\t10. parent\n>\n>       > first\n>       > second',
      '> Intro\n>\n>\t10. parent\n>\n>   > first\n>   > second'],
    ['两层外围引用中的宽制表符按父项对齐，单列制表符保留',
      '> > 10. parent\n> >\n> >   > first\n>\t> > second\n>  >\t> wider\n> >\t> one-column\n>   > > spaced',
      '> > 10. parent\n> >\n> >     > first\n> >     > second\n> >     > wider\n> >\t    > one-column\n> >     > spaced',
      '> > 10. parent\n> >\n> > > first\n> > > second\n> > > wider\n> >\t> one-column\n> > > spaced'],
    ['父项较外层使用制表符且两行外围标记列不同', '> > Intro\n> >\n>\t> 10. parent\n> >\n> >   > first\n>\t> > second',
      '> > Intro\n> >\n>\t> 10. parent\n> >\n>   >     > first\n>   >     > second',
      '> > Intro\n> >\n>\t> 10. parent\n> >\n>   > > first\n>   > > second'],
  ])('外围引用混用空格与制表符时，按同一 Markdown 列进出列表项（%s）', (_, doc, nested, lifted) => {
    const view = makeEditView(doc, { anchor: doc.indexOf('> first'), head: doc.length })
    try {
      pressTab(view)
      expect(view.state.doc.toString()).toBe(nested)
      expect(view.state.selection.main.from).toBe(nested.indexOf('> first'))
      expect(view.state.selection.main.to).toBe(nested.length)

      pressTab(view, true)
      expect(view.state.doc.toString()).toBe(lifted)
    } finally {
      view.destroy()
    }
  })

  it.each(['>', '>>'])('父项紧贴 %s 时 Tab 取最小合法入列缩进，Shift+Tab 精确退出', outer => {
    const parent = `${outer}10. parent\n${outer}`
    const doc = `${parent}\n${outer} > first\n${outer} > second`
    const nested = `${parent}\n${outer}     > first\n${outer}     > second`
    const lifted = `${parent}\n${outer}> first\n${outer}> second`
    const view = makeEditView(doc, { anchor: doc.indexOf('> first'), head: doc.length })
    try {
      pressTab(view)
      expect(view.state.doc.toString()).toBe(nested)
      pressTab(view, true)
      expect(view.state.doc.toString()).toBe(lifted)
      expect(view.state.selection.main.from).toBe(lifted.indexOf('> first'))
      pressTab(view)
      expect(view.state.doc.toString()).toBe(nested)
    } finally {
      view.destroy()
    }
  })

  it.each([
    [
      '保留外层引用、空引用行、引用内列表和更深的引用',
      '> 10. parent\n>\n> > first\n> >\n> > - child\n> >   continued\n> > > deeper\n\noutside',
      '> 10. parent\n>\n>     > first\n>     >\n>     > - child\n>     >   continued\n>     > > deeper\n\noutside',
    ],
    [
      '保留惰性续行并以父项的真实制表列对齐',
      '1.\tparent\n\n> first\nlazy continuation\n> second\n\noutside',
      '1.\tparent\n\n    > first\n    lazy continuation\n    > second\n\noutside',
    ],
    [
      '成为同层前置子列表项的内容，而不是再缩进外层列表',
      '- outer\n  - parent\n  > first\n  > second\n\noutside',
      '- outer\n  - parent\n    > first\n    > second\n\noutside',
    ],
  ])('多行引用一起移动：%s', (_, doc, nested) => {
    const anchor = doc.indexOf('\n\noutside')
    const head = doc.indexOf('first') + 1
    const view = makeEditView(doc, { anchor, head })
    try {
      pressTab(view)
      expect(view.state.doc.toString()).toBe(nested)
      expect(view.state.selection.main.anchor).toBe(nested.indexOf('\n\noutside'))
      expect(view.state.selection.main.head).toBe(nested.indexOf('first') + 1)

      pressTab(view, true)
      expect(view.state.doc.toString()).toBe(doc)
      expect(view.state.selection.main.anchor).toBe(anchor)
      expect(view.state.selection.main.head).toBe(head)
    } finally {
      view.destroy()
    }
  })

  it('没有紧邻的列表项时仍是普通缩进，不跨过别的段落', () => {
    const doc = '10. parent\n\nseparator\n\n> first\n> second'
    const out = typed(makeEditView(doc, { anchor: doc.indexOf('> first'), head: doc.length }))
    expect(out.text).toBe('10. parent\n\nseparator\n\n  > first\n  > second')
  })

  it('选区中的引用表格不缩进，前面的引用行也不单独移动', () => {
    const doc = '10. parent\n\n> first\n>\n> | a | b |\n> | --- | --- |\n> | c | d |'
    const out = typed(makeEditView(doc, { anchor: doc.indexOf('> first'), head: doc.length }))
    expect(out.text).toBe(doc)
  })

  it('选中有序项下方的多个无序项：一次 Tab 整组嵌套，Shift+Tab 整组退出', () => {
    const doc = '1. parent\n- first\n- second\n- third\n- untouched'
    const nested = '1. parent\n  - first\n  - second\n  - third\n- untouched'
    const view = makeEditView(doc, { anchor: doc.indexOf('- first'), head: doc.indexOf('- untouched') })
    try {
      pressTab(view)
      expect(view.state.doc.toString()).toBe(nested)
      expect(view.state.selection.main.from).toBe(nested.indexOf('- first'))
      expect(view.state.selection.main.to).toBe(nested.indexOf('- untouched'))

      pressTab(view, true)
      expect(view.state.doc.toString()).toBe(doc)
      expect(view.state.selection.main.from).toBe(doc.indexOf('- first'))
      expect(view.state.selection.main.to).toBe(doc.indexOf('- untouched'))
    } finally {
      view.destroy()
    }
  })

  it('引用内不同标记的同级项一起嵌套，Shift+Tab 保留原有外层列表', () => {
    const doc = '> - outer\n>   1. parent\n>   - first\n>   * second'
    const nested = '> - outer\n>   1. parent\n>     - first\n>     * second'
    const view = makeEditView(doc, { anchor: doc.indexOf('- first'), head: doc.length })
    try {
      pressTab(view)
      expect(view.state.doc.toString()).toBe(nested)

      pressTab(view, true)
      expect(view.state.doc.toString()).toBe(doc)
    } finally {
      view.destroy()
    }
  })

  it('成组 Tab 对齐原本相差一列的兄弟项，已选子项随自己的父项移动', () => {
    const doc = '- parent\n\n10. first\n 11. second\n     - owned'
    const expected = '- parent\n\n  10. first\n  11. second\n      - owned'
    let edits = 0
    const view = makeEditView(doc, { anchor: doc.indexOf('10.'), head: doc.length }, [
      EditorView.updateListener.of((update) => { if (update.docChanged) edits++ }),
    ])
    expect(typed(view)).toEqual({ text: expected, from: expected.indexOf('10.'), to: expected.length })
    expect(edits).toBe(1)
  })

  it.each([
    ['普通列表的 NBSP', '', '\u00a0'],
    ['普通列表的全角空格', '', '\u3000'],
    ['引用内列表的 NBSP', '> ', '\u00a0'],
    ['引用内列表的全角空格', '> ', '\u3000'],
  ])('成组 Shift+Tab 左移保留%s续行正文且可一次撤销', (_, quote, space) => {
    const doc = ['- parent', '', '  10. first', '   11. second', `${space}lazy`, ` ${space}continued`]
      .map((line) => quote + line).join('\n')
    const expected = ['- parent', '', '10. first', '11. second', `${space}lazy`, `${space}continued`]
      .map((line) => quote + line).join('\n')
    const undoTexts: string[] = []
    const view = makeEditView(doc, { anchor: doc.indexOf('10.'), head: doc.length }, [
      EditorView.updateListener.of((update) => {
        if (update.docChanged) undoTexts.push(update.changes.invert(update.startState.doc).apply(update.state.doc).toString())
      }),
    ])
    expect(typed(view, true)).toEqual({ text: expected, from: expected.indexOf('10.'), to: expected.length })
    expect(undoTexts).toEqual([doc])
  })

  it('只移动选区内的内容，续段、围栏和子列表跟随各自的列表项', () => {
    const content = '- first\n\n  continued\n\n  \u00a0\n\n  ```txt\n  code\n  ```\n  - child\n- second'
    const doc = `10. parent\n${content}\n- untouched`
    const nested = `10. parent\n${content.replace(/^(?=.)/gm, '  ')}\n- untouched`
    const view = makeEditView(doc, { anchor: doc.indexOf('- first'), head: doc.indexOf('- untouched') })
    try {
      pressTab(view)
      expect(view.state.doc.toString()).toBe(nested)

      pressTab(view, true)
      expect(view.state.doc.toString()).toBe(doc)
    } finally {
      view.destroy()
    }
  })

  it.each([
    ['空父项', '1.', '', '  '],
    ['标记后接制表符', '1.\tparent', '', '  '],
    ['标记后接五个空格', '1.     code', '', '  '],
    ['同一行的内层标记', '- 1. parent', '  ', '    '],
    ['父项和所选项以制表符缩进', '1. outer\n\t1. parent', '\t', '\t  '],
  ])('按标记后的两列处理%s', (_, above, before, after) => {
    const doc = `${above}\n${before}- first\n${before}- second`
    const nested = `${above}\n${after}- first\n${after}- second`
    const view = makeEditView(doc, { anchor: doc.indexOf('- first'), head: doc.length })
    try {
      pressTab(view)
      expect(view.state.doc.toString()).toBe(nested)

      pressTab(view, true)
      expect(view.state.doc.toString()).toBe(doc)
    } finally {
      view.destroy()
    }
  })

  it.each([
    ['裸引用标记', '> 1. p', '>', '> ', '>   '],
    ['续行的引用制表符', '> 10. p', '>\t', '>\t', '>\t  '],
    ['引用开行的额外制表符', '>\t1. p', '>\t', '>\t   ', '>\t     '],
    ['列表行里的引用', '- > 1. p', '  > ', '  > ', '  >   '],
  ])('同级项按实际引用前缀成组：%s', (_, parent, before, afterDedent, nested) => {
    const doc = `${parent}\n${before}- first\n${before}- second`
    const view = makeEditView(doc, { anchor: doc.indexOf('- first'), head: doc.length })
    try {
      pressTab(view)
      expect(view.state.doc.toString()).toBe(`${parent}\n${nested}- first\n${nested}- second`)
      pressTab(view, true)
      expect(view.state.doc.toString()).toBe(`${parent}\n${afterDedent}- first\n${afterDedent}- second`)
    } finally {
      view.destroy()
    }
  })

  it('没有前置同级父候选时，连续按 Tab 不会把整组首批子项变成代码', () => {
    const doc = '10. p\n- first\n- second'
    const nested = '10. p\n  - first\n  - second'
    const view = makeEditView(doc, { anchor: doc.indexOf('- first'), head: doc.length })
    try {
      pressTab(view)
      expect(view.state.doc.toString()).toBe(nested)
      pressTab(view)
      expect(view.state.doc.toString()).toBe(nested)
      pressTab(view, true)
      expect(view.state.doc.toString()).toBe(doc)
    } finally {
      view.destroy()
    }
  })

  it('深层引用中缺一层标记的惰性续行保持原文，按键不被空白匹配拖慢', () => {
    const quote = '> '.repeat(27)
    const lazy = `${quote.slice(2)}lazy`
    const doc = `${quote}1. p\n${quote}- first\n${lazy}\n${quote}- second`
    const view = makeEditView(doc, { anchor: doc.indexOf('- first'), head: doc.length })
    try {
      const start = performance.now()
      pressTab(view)
      // 旧量词回溯约需数秒；线性扫描只处理这四行，阈值不以机器微基准为准。
      expect(performance.now() - start).toBeLessThan(1500)
      expect(view.state.doc.toString()).toBe(`${quote}1. p\n${quote}  - first\n${lazy}\n${quote}  - second`)
    } finally {
      view.destroy()
    }
  })

  it('多光标：各 range 覆盖行取并集', () => {
    const doc = 'a\nb\nc\nd'
    const view = makeEditView(doc, 0, [EditorState.allowMultipleSelections.of(true)])
    view.dispatch({
      selection: EditorSelection.create([EditorSelection.cursor(0), EditorSelection.cursor(4)]),
    })
    pressTab(view)
    expect(view.state.doc.toString()).toBe('  a\nb\n  c\nd')
    expect(view.state.selection.ranges.map((r) => r.head)).toEqual([2, 8])
    view.destroy()
  })
})

// ---- Shift+Tab：反向 ----

describe('Shift+Tab 反向缩进', () => {
  it('普通行删 2 空格，光标左移', () => {
    expect(typed(makeEditView('  plain', 5), true)).toEqual({ text: 'plain', from: 3, to: 3 })
  })

  it('缩进超一级只删一级（4 格 → 2 格）', () => {
    expect(typed(makeEditView('    plain', 7), true)).toEqual({ text: '  plain', from: 5, to: 5 })
  })

  it('列表行删至父项内容对齐列', () => {
    const doc = '- p\n  - c'
    expect(typed(makeEditView(doc, 7), true)).toEqual({ text: '- p\n- c', from: 5, to: 5 })
  })

  it('列表行升一级：4 格子项直接删到父项标记列（顶级 0）', () => {
    const doc = '- p\n    - c'
    expect(typed(makeEditView(doc, doc.indexOf('c') + 1), true))
      .toEqual({ text: '- p\n- c', from: 7, to: 7 })
  })

  it('任务子项升一级：删全部缩进对齐无序父标记列（不按自身标记宽部分删）', () => {
    const doc = '- a\n  - [ ] t'
    expect(typed(makeEditView(doc, doc.indexOf('t') + 1), true))
      .toEqual({ text: '- a\n- [ ] t', from: doc.indexOf('t') - 1, to: doc.indexOf('t') - 1 })
  })

  it('有序宽编号删 4 格', () => {
    const doc = '10. p\n    11. c'
    expect(typed(makeEditView(doc, 12), true)).toEqual({ text: '10. p\n11. c', from: 8, to: 8 })
  })

  it('有序子项整组退一级时接续外层编号，只顺延同一列表的后项', () => {
    const doc = '03. parent\n    1) first\n    2) second\n04. next\n\nseparate\n\n9. other'
    const expected = '03. parent\n04. first\n05. second\n06. next\n\nseparate\n\n9. other'
    let edits = 0
    const view = makeEditView(doc, { anchor: doc.indexOf('1)'), head: doc.indexOf('04.') }, [
      EditorView.updateListener.of((update) => { if (update.docChanged) edits++ }),
    ])
    const out = typed(view, true)
    expect(out).toEqual({ text: expected, from: expected.indexOf('04.'), to: expected.indexOf('06.') })
    expect(edits).toBe(1)
  })

  it('后项编号跨过 9 时，所属子项保持在原后项下面', () => {
    const doc = '8. parent\n   1. child\n9. next\n   - stays nested'
    const expected = '8. parent\n9. child\n10. next\n    - stays nested'
    expect(typed(makeEditView(doc, doc.indexOf('child')), true)).toEqual({
      text: expected, from: expected.indexOf('child'), to: expected.indexOf('child'),
    })
  })

  it('升上来的编号变宽时，不把剩余子项意外抬到外层', () => {
    const doc = '9. p\n   1. moved\n   2. still nested\n10. q'
    const expected = '9. p\n10. moved\n    2. still nested\n11. q'
    expect(typed(makeEditView(doc, doc.indexOf('moved')), true)).toEqual({
      text: expected, from: expected.indexOf('moved'), to: expected.indexOf('moved'),
    })
  })

  it('续号不改被 Markdown 树误认成列表项的公式正文', () => {
    const doc = '1. parent\n   1. child\n2. next\n$$\n1. math\n$$'
    const expected = '1. parent\n2. child\n3. next\n$$\n1. math\n$$'
    expect(typed(makeEditView(doc, doc.indexOf('child')), true)).toEqual({
      text: expected, from: expected.indexOf('child'), to: expected.indexOf('child'),
    })
  })

  it('Shift+Tab 续号遇到足以吸收冲突的跳号即停止', () => {
    const doc = '5. parent\n   1. moved\n6. next\n10. gap\n1. explicit\n11. keep'
    const expected = '5. parent\n6. moved\n7. next\n10. gap\n1. explicit\n11. keep'
    expect(typed(makeEditView(doc, doc.indexOf('moved')), true)).toEqual({
      text: expected, from: expected.indexOf('moved'), to: expected.indexOf('moved'),
    })
  })

  it('同一外层列表可以在跳号后的另一批升格项重新续号', () => {
    const doc = '5. parent\n   1. first\n6. next\n10. gap\n1. explicit\n   1. second\n2. last'
    const view = makeEditView(doc, doc.indexOf('first'), [EditorState.allowMultipleSelections.of(true)])
    view.dispatch({ selection: EditorSelection.create([
      EditorSelection.cursor(doc.indexOf('first')), EditorSelection.cursor(doc.indexOf('second')),
    ]) })
    expect(typed(view, true).text).toBe('5. parent\n6. first\n7. next\n10. gap\n1. explicit\n2. second\n3. last')
  })

  it('引用内列表：删引用前缀右端的缩进', () => {
    const doc = '> - p\n>   - c'
    // 删除 L2 内 [8,10)：光标 9 落在删除区间，坍到区间起点（'-' 前）
    expect(typed(makeEditView(doc, 9), true)).toEqual({ text: '> - p\n> - c', from: 8, to: 8 })
  })

  it('缩进不足一级全删', () => {
    const doc = '- p\n - c'
    expect(typed(makeEditView(doc, 6), true)).toEqual({ text: '- p\n- c', from: 5, to: 5 })
  })

  it('无可删空白：吞键但不产生任何文本与选区变化', () => {
    const view = makeEditView('plain', 2)
    expect(dedentLine(view)).toBe(true)
    expect(view.state.doc.toString()).toBe('plain')
    expect(view.state.selection.main.head).toBe(2)
    view.destroy()
  })

  it('选区多行混合：有缩进的删、无缩进的保持', () => {
    const doc = '  a\nb\n  c'
    const out = typed(makeEditView(doc, { anchor: 0, head: 8 }), true)
    expect(out.text).toBe('a\nb\nc')
    expect(out.from).toBe(0)
    expect(out.to).toBe(4)
  })
})

// ---- 不接管条件 ----

describe('不接管条件（返回 false 交默认）', () => {
  it('表格行：单元格导航归 tableEditing，缩进处理器不接手', () => {
    const doc = '| a | b |\n| --- | --- |\n| 1 | 2 |\n'
    const view = makeEditView(doc, doc.indexOf('1') + 1)
    expect(indentLine(view)).toBe(false)
    expect(dedentLine(view)).toBe(false)
    view.destroy()
  })

  it('表格边界（首格 Shift+Tab 导航放行）：同样不缩进表格行', () => {
    const doc = '| a | b |\n| --- | --- |\n| 1 | 2 |\n'
    const view = makeEditView(doc, doc.indexOf('a') + 1)
    const before = { text: view.state.doc.toString(), head: view.state.selection.main.head }
    pressTab(view, true)
    expect(view.state.doc.toString()).toBe(before.text)
    expect(view.state.selection.main.head).toBe(before.head)
    view.destroy()
  })

  it('选区覆盖表格行：整体不接管（不破坏表格结构）', () => {
    const doc = 'para\n| a | b |\n| --- | --- |\n'
    const view = makeEditView(doc, { anchor: 0, head: doc.length - 1 })
    expect(indentLine(view)).toBe(false)
    view.destroy()
  })

  it('frontmatter 内不接管（成型卡片态）', () => {
    const doc = '---\ntitle: x\n---\nbody'
    const view = makeEditView(doc, doc.indexOf('title'))
    expect(indentLine(view)).toBe(false)
    view.destroy()
  })

  // #420：门控只应保护成型卡片；降级源码态头区是可编辑源码
  // （frontmatterTable「降级后编辑不受限」），YAML 嵌套缩进走普通行 2 空格制
  it('降级 frontmatter（嵌套 map 源码态）内空行：Tab 插 2 空格（#420）', () => {
    const doc = '---\nperm:\n\n  bash: deny\n---\nbody'
    const blankHead = doc.indexOf('\n\n  bash') + 1
    expect(typed(makeEditView(doc, blankHead)))
      .toEqual({ text: '---\nperm:\n  \n  bash: deny\n---\nbody', from: blankHead + 2, to: blankHead + 2 })
  })

  it('降级 frontmatter 内嵌套行：Tab 行首插 2 空格（#420）', () => {
    const doc = '---\nperm:\n  bash: deny\n---\nbody'
    expect(typed(makeEditView(doc, doc.indexOf('deny') + 4)))
      .toEqual({ text: '---\nperm:\n    bash: deny\n---\nbody', from: doc.indexOf('deny') + 6, to: doc.indexOf('deny') + 6 })
  })

  it('降级 frontmatter 内嵌套行：Shift+Tab 删至多 2 空格（#420）', () => {
    const doc = '---\nperm:\n    bash: deny\n---\nbody'
    expect(typed(makeEditView(doc, doc.indexOf('deny') + 4), true))
      .toEqual({ text: '---\nperm:\n  bash: deny\n---\nbody', from: doc.indexOf('deny') + 2, to: doc.indexOf('deny') + 2 })
  })

  it('IME 组合进行中不接管', () => {
    const view = makeEditView('plain', 2)
    view.contentDOM.dispatchEvent(new CompositionEvent('compositionstart'))
    expect(indentLine(view)).toBe(false)
    expect(dedentLine(view)).toBe(false)
    view.contentDOM.dispatchEvent(new CompositionEvent('compositionend'))
    view.destroy()
  })
})

// ---- 表格优先（完整装配） ----

describe('表格上下文优先', () => {
  it('与 tableEditing 同装时表格内 Tab 是单元格导航（文本零变化）', () => {
    const doc = '| a | b |\n| --- | --- |\n| 1 | 2 |\n'
    const view = makeEditView(doc, doc.indexOf('1') + 1)
    pressTab(view)
    expect(view.state.selection.main.head).toBe(doc.indexOf('2'))
    expect(view.state.doc.toString()).toBe(doc)
    view.destroy()
  })
})

// ---- 单笔事务 ----

describe('单笔事务语义', () => {
  it('一次 Tab 多行缩进只产生一笔文档变更事务', () => {
    let docChangedTxs = 0
    const parent = document.createElement('div')
    document.body.appendChild(parent)
    const view = new EditorView({
      parent,
      state: EditorState.create({
        doc: 'a\nb\nc',
        extensions: [
          liveDecorationsField,
          indentEditing,
          EditorView.updateListener.of((update) => {
            if (update.docChanged) docChangedTxs++
          }),
        ],
        selection: EditorSelection.range(0, 3),
      }),
    })
    pressTab(view)
    expect(docChangedTxs).toBe(1)
    expect(view.state.doc.toString()).toBe('  a\n  b\nc')
    view.destroy()
  })
})
