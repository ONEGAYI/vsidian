// 符号自动补全生产链路（工单 #123，jsdom 控制器）：transactionFilter 接入
// 后的真实事务流——补全单笔 edit.request、闭合越过零写回、自动空对退格、
// IME 组合门控、粘贴排除、代码上下文、表格格区语义、设置开关与外部重载
// 失效。与浏览器套件（symbolInput）互补：本层驱动 CM6 事务（userEvent 注解
// 模拟浏览器 input 事件回流），浏览器层用真实键盘/IME 验证同一链路。
// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { EditorSelection, EditorState } from '@codemirror/state'
import { keymap } from '@codemirror/view'
import { defaultKeymap } from '@codemirror/commands'
import { CJK_QUOTE_REVERSE_SCAN_LIMIT } from '../../src/shared/symbols'
import { WebviewSyncController, type VsCodeBridge } from '../../src/webview/syncController'
import { mountTestController } from './mountTestController'
import { addonEditOriginTag } from '../../src/webview/liveInstance'
import { selectTableRegion } from '../../src/webview/tableRegionSelection'
import type { WebviewToHost } from '../../src/shared/protocol'

if (Range.prototype.getClientRects === undefined) {
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList
}

function setup(text: string) {
  const sent: WebviewToHost[] = []
  const bridge: VsCodeBridge = {
    postMessage: (message) => sent.push(message as WebviewToHost),
    getState: () => undefined,
    setState: () => {},
  }
  const controller = new WebviewSyncController(bridge)
  // 生产 main.ts 同款：defaultKeymap 提供 Backspace 默认删除（本套件断言
  // 「非自动来源不接管」时依赖它）
  mountTestController(controller, document.createElement('div'), [keymap.of(defaultKeymap)])
  controller.handleHostMessage({ kind: 'init', sessionId: 'symbol', docUri: 'file:///symbol.md', version: 1, text })
  return { controller, sent, view: controller.getView()! }
}

/** 模拟浏览器 input 事件回流产生的事务（CM6 对普通键入的 userEvent 与
 *  光标形态：插入后光标落在插入文本之后——CM6 domObserver 从 DOM 选区
 *  读出的正是这一形态）。带 to 时模拟选区替换事务。
 *  #597：补全闭合移到微任务兜底（原始事务放行 → 微任务 attempt），await
 *  本 helper 即推平微任务后返回——用例断言与真实键入时序一致 */
async function typeText(
  view: ReturnType<typeof setup>['view'],
  from: number,
  text: string,
  userEvent = 'input.type',
  to?: number,
) {
  view.dispatch({
    changes: { from, to: to ?? from, insert: text },
    selection: { anchor: from + text.length },
    userEvent,
  })
  await Promise.resolve()
  await Promise.resolve()
}

/** 回 ack 确认既有未确认编辑（连续两笔重叠编辑的第二笔会被同步协议暂缓
 *  出站——deferredLocal；回 ack 后下一笔立即出站） */
function ackPending(controller: ReturnType<typeof setup>['controller'], sent: WebviewToHost[]) {
  const pending = sent.filter((m) => m.kind === 'edit.request').at(-1) as { seq: number } | undefined
  if (pending) {
    controller.handleHostMessage({ kind: 'edit.ack', seq: pending.seq, ok: true, version: 99 })
  }
}

function pressBackspace(view: ReturnType<typeof setup>['view']) {
  view.contentDOM.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Backspace', bubbles: true, cancelable: true }),
  )
}

const editRequests = (sent: WebviewToHost[]) => sent.filter((m) => m.kind === 'edit.request')

describe('无选区自动补全：单笔事务、光标居中', () => {
  it('键入起始括号补入闭合符号：单笔 edit.request 携带两侧文本', async () => {
    const { sent, view } = setup('')
    await typeText(view, 0, '(')
    expect(view.state.doc.toString()).toBe('()')
    expect(view.state.selection.main.head).toBe(1)
    // #597：原始 ( 强制暂缓 + 微任务兜底 ) 并入同段——flush 定时后单笔
    await new Promise((resolve) => setTimeout(resolve, 0))
    const reqs = editRequests(sent)
    expect(reqs).toHaveLength(1)
    expect(reqs[0]).toMatchObject({
      kind: 'edit.request',
      changes: [{ offset: 0, length: 0, text: '()' }],
    })
  })

  it.each([
    ['[', '[]'], ['{', '{}'],
    ['（', '（）'], ['【', '【】'], ['《', '《》'], ['「', '「」'], ['『', '『』'],
    ['“', '“”'], ['‘', '‘’'], ['"', '""'], ["'", "''"],
    ['*', '**'], ['_', '__'], ['~', '~~'], ['`', '``'], ['=', '=='], ['$', '$$'],
  ])('键入 %s 得 %s 且光标居中', async (open, wrapped) => {
    const { view } = setup('')
    await typeText(view, 0, open)
    expect(view.state.doc.toString()).toBe(wrapped)
    expect(view.state.selection.main.head).toBe(1)
  })

  it('双链骨架两键成型：[|] 内再键 [ 得 [[|]]（内置兜底补 ] 不被手打空对越过自拦截）', async () => {
    const { view } = setup('')
    await typeText(view, 0, '[')
    expect(view.state.doc.toString()).toBe('[]')
    expect(view.state.selection.main.head).toBe(1)
    await typeText(view, 1, '[')
    expect(view.state.doc.toString()).toBe('[[]]')
    expect(view.state.selection.main.head).toBe(2)
  })

  it('英文尖括号不补全：原样插入', async () => {
    const { view } = setup('')
    await typeText(view, 0, '<')
    expect(view.state.doc.toString()).toBe('<')
    expect(view.state.selection.main.head).toBe(1)
  })

  it('非注册字符与多字符插入不触发补全', async () => {
    const { view } = setup('')
    await typeText(view, 0, 'x')
    expect(view.state.doc.toString()).toBe('x')
    await typeText(view, 1, 'ab')
    expect(view.state.doc.toString()).toBe('xab')
  })
})

describe('闭合越过：紧贴自动补出的闭合符号再键入同一符号', () => {
  it('括号越过零写回：文本不变、光标跳过闭合符号、无新增 edit.request', async () => {
    const { sent, view } = setup('')
    await typeText(view, 0, '(')
    expect(view.state.doc.toString()).toBe('()')
    const before = editRequests(sent).length
    await typeText(view, 1, ')')
    expect(view.state.doc.toString()).toBe('()')
    expect(view.state.selection.main.head).toBe(2)
    expect(editRequests(sent)).toHaveLength(before)
  })

  it('越过同样适用于弯引号与 Markdown 自反符号', async () => {
    const { view } = setup('')
    await typeText(view, 0, '“')
    expect(view.state.doc.toString()).toBe('“”')
    await typeText(view, 1, '”')
    expect(view.state.doc.toString()).toBe('“”')
    expect(view.state.selection.main.head).toBe(2)
  })

  it('括号/引号手打或粘贴的空对同样支持闭合越过（零写回）；Markdown 触发符仍仅认自动补出', async () => {
    const { sent, view } = setup('()')
    view.dispatch({ selection: { anchor: 1 } })
    const before = editRequests(sent).length
    await typeText(view, 1, ')')
    expect(view.state.doc.toString()).toBe('()')
    expect(view.state.selection.main.head).toBe(2)
    expect(editRequests(sent)).toHaveLength(before)

    const zh = setup('（）')
    zh.view.dispatch({ selection: { anchor: 1 } })
    await typeText(zh.view, 1, '）')
    expect(zh.view.state.doc.toString()).toBe('（）')
    expect(zh.view.state.selection.main.head).toBe(2)

    // Markdown 触发符（*）保持仅认自动补出：手打 ** 内部键 * 不越过
    const md = setup('**')
    md.view.dispatch({ selection: { anchor: 1 } })
    await typeText(md.view, 1, '*')
    expect(md.view.state.doc.toString()).toBe('***')
  })

  it('越过消耗后光标已离对：再键入闭合符号为普通插入', async () => {
    const { view } = setup('')
    await typeText(view, 0, '(')
    await typeText(view, 1, ')')
    await typeText(view, 2, ')')
    expect(view.state.doc.toString()).toBe('())')
  })
})

describe('星号连续输入硬契约：| → *|* → **| → ***|', () => {
  it('三连击严格得到空对、越过、单边第三星', async () => {
    const { view } = setup('')
    await typeText(view, 0, '*')
    expect(view.state.doc.toString()).toBe('**')
    expect(view.state.selection.main.head).toBe(1)
    await typeText(view, 1, '*')
    expect(view.state.doc.toString()).toBe('**')
    expect(view.state.selection.main.head).toBe(2)
    await typeText(view, 2, '*')
    expect(view.state.doc.toString()).toBe('***')
    expect(view.state.selection.main.head).toBe(3)
  })

  it('紧贴词尾的粗体闭合逐键插入：**bold| → **bold*| → **bold**|', async () => {
    const { view } = setup('**bold')
    view.dispatch({ selection: { anchor: 6 } })
    await typeText(view, 6, '*')
    expect(view.state.doc.toString()).toBe('**bold*')
    expect(view.state.selection.main.head).toBe(7)
    await typeText(view, 7, '*')
    expect(view.state.doc.toString()).toBe('**bold**')
    expect(view.state.selection.main.head).toBe(8)
  })
})

describe('自动空对退格删除', () => {
  it('自动补出的空符号对内部退格同删两侧（单笔 edit.request）', async () => {
    const { controller, sent, view } = setup('')
    await typeText(view, 0, '（')
    expect(view.state.doc.toString()).toBe('（）')
    // #597：强制暂缓下（与兜底同段）单笔出站需 flush 定时
    await new Promise((resolve) => setTimeout(resolve, 0))
    const before = editRequests(sent).length
    expect(before).toBe(1)
    // 回 ack：连续重叠编辑的第二笔默认暂缓出站（既有同步协议），确认后
    // 删除那笔才能立即出站
    ackPending(controller, sent)
    pressBackspace(view)
    expect(view.state.doc.toString()).toBe('')
    expect(view.state.selection.main.head).toBe(0)
    expect(editRequests(sent)).toHaveLength(before + 1)
    expect(editRequests(sent).at(-1)).toMatchObject({
      kind: 'edit.request',
      changes: [{ offset: 0, length: 2, text: '' }],
    })
  })

  it.each([
    '()', '[]', '{}', '（）', '【】', '《》', '「」', '『』', '“”', '‘’', '""', "''",
  ])('手打/粘贴的括号引号空对 %s 退格同样同删两侧', (pair) => {
    const { view } = setup(pair)
    view.dispatch({ selection: { anchor: 1 } })
    pressBackspace(view)
    expect(view.state.doc.toString()).toBe('')
    expect(view.state.selection.main.head).toBe(0)
  })

  it('非自动来源的 Markdown 触发符空对退格只删起始符号（交默认行为）', () => {
    const { view } = setup('**')
    view.dispatch({ selection: { anchor: 1 } })
    pressBackspace(view)
    expect(view.state.doc.toString()).toBe('*')
  })

  it('对内出现内容后退格不再同删两侧', async () => {
    const { view } = setup('')
    await typeText(view, 0, '(')
    await typeText(view, 1, '好')
    expect(view.state.doc.toString()).toBe('(好)')
    pressBackspace(view)
    expect(view.state.doc.toString()).toBe('()')
  })

  it('外部重载（doc.resync）清空自动状态：Markdown 空对退格不误删，括号空对仍可同删', async () => {
    const { controller, view } = setup('')
    await typeText(view, 0, '*')
    expect(view.state.doc.toString()).toBe('**')
    await new Promise((resolve) => setTimeout(resolve, 0))
    controller.handleHostMessage({ kind: 'doc.resync', version: 5, text: '**' })
    view.dispatch({ selection: { anchor: 1 } })
    pressBackspace(view)
    expect(view.state.doc.toString()).toBe('*')

    const bracketResync = setup('')
    await typeText(bracketResync.view, 0, '(')
    await new Promise((resolve) => setTimeout(resolve, 0))
    bracketResync.controller.handleHostMessage({ kind: 'doc.resync', version: 5, text: '()' })
    bracketResync.view.dispatch({ selection: { anchor: 1 } })
    pressBackspace(bracketResync.view)
    expect(bracketResync.view.state.doc.toString()).toBe('')
  })
})

describe('中文弯引号交替键入兼容（右引号开新对与引文越过，键入与 IME 双路径）', () => {
  it('直接键入右引号：无未闭合开引号时补成一对且合并为单笔 edit.request', async () => {
    const { sent, view } = setup('“甲”')
    view.dispatch({ selection: { anchor: 3 } })
    await typeText(view, 3, '”')
    expect(view.state.doc.toString()).toBe('“甲”“”')
    expect(view.state.selection.main.head).toBe(4)
    await new Promise((resolve) => setTimeout(resolve, 0))
    const reqs = editRequests(sent)
    expect(reqs).toHaveLength(1)
    expect(reqs[0]).toMatchObject({
      kind: 'edit.request',
      changes: [{ offset: 3, length: 0, text: '“”' }],
    })
  })

  it.each([
    ['', 0, '”', '“”', 1],
    ['他说：', 3, '”', '他说：“”', 4],
    ['“甲”\n', 4, '”', '“甲”\n“”', 5],
    ['末尾”\n', 4, '”', '末尾”\n“”', 5],
    ['上一段\n\n  ', 7, '’', '上一段\n\n  ‘’', 8],
    ['前文 `b`', 6, '”', '前文 `b`“”', 7],
    ['前文 `“`\n', 7, '”', '前文 `“`\n“”', 8],
  ])('行内/新行/行内代码后键入右引号：%j pos=%i ch=%s → %j', async (doc, pos, ch, expected, head) => {
    const { view } = setup(doc)
    view.dispatch({ selection: { anchor: pos } })
    await typeText(view, pos, ch)
    expect(view.state.doc.toString()).toBe(expected)
    expect(view.state.selection.main.head).toBe(head)
  })

  it.each([
    ['“甲”', 2, '”', '“甲”', 3],
    ['“甲”', 2, '“', '“甲”', 3],
    ['‘甲’', 2, '’', '‘甲’', 3],
    ['“甲\n乙”', 4, '”', '“甲\n乙”', 5],
    ['“”', 1, '“', '“”', 2],
  ])('未闭合引文紧贴闭引号键入同类任一端越过且零写回：%j pos=%i ch=%s', async (doc, pos, ch, expected, head) => {
    const { sent, view } = setup(doc)
    view.dispatch({ selection: { anchor: pos } })
    const before = editRequests(sent).length
    await typeText(view, pos, ch)
    expect(view.state.doc.toString()).toBe(expected)
    expect(view.state.selection.main.head).toBe(head)
    expect(editRequests(sent)).toHaveLength(before)
  })

  it.each([
    ['“未闭合', 4, '”', '“未闭合”'],
    ['“甲”后文', 3, '”', '“甲””后文'],
    ['“甲”　', 3, '”', '“甲””　'],
    ['```\n“甲”\n\n```', 8, '”', '```\n“甲”\n”\n```'],
    ['| A |\n| --- |\n|  |', 16, '”', '| A |\n| --- |\n| ” |'],
    ['---\na: 1\n---', 12, '”', '---\na: 1\n---”'],
    ['$$a$$', 5, '”', '$$a$$”'],
    ['$a$', 2, '”', '$a”$'],
    ['<div>\ntext\n</div>', 10, '”', '<div>\ntext”\n</div>'],
  ])('未闭合补闭引号/右邻正文/非正文保留原输入：%j pos=%i', async (doc, pos, ch, expected) => {
    const { view } = setup(doc)
    view.dispatch({ selection: { anchor: pos } })
    await typeText(view, pos, ch)
    expect(view.state.doc.toString()).toBe(expected)
  })

  it('IME 定稿路径：右引号开新对、引文末尾越过与未闭合补写闭引号', async () => {
    const openNew = setup('“甲”')
    openNew.view.dispatch({ selection: { anchor: 3 } })
    openNew.controller.handleHostMessage({ kind: 'sync.test.composition', phase: 'start', text: '' })
    openNew.controller.handleHostMessage({ kind: 'sync.test.composition', phase: 'update', text: '“甲””' })
    await new Promise((resolve) => setTimeout(resolve, 0))
    openNew.view.dispatch({ selection: { anchor: 4 } })
    openNew.controller.handleHostMessage({ kind: 'sync.test.composition', phase: 'end', text: '”' })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(openNew.view.state.doc.toString()).toBe('“甲”“”')
    expect(openNew.view.state.selection.main.head).toBe(4)

    const skipQuote = setup('“甲”')
    skipQuote.view.dispatch({ selection: { anchor: 2 } })
    skipQuote.controller.handleHostMessage({ kind: 'sync.test.composition', phase: 'start', text: '' })
    skipQuote.controller.handleHostMessage({ kind: 'sync.test.composition', phase: 'update', text: '“甲””' })
    await new Promise((resolve) => setTimeout(resolve, 0))
    skipQuote.view.dispatch({ selection: { anchor: 3 } })
    skipQuote.controller.handleHostMessage({ kind: 'sync.test.composition', phase: 'end', text: '”' })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(skipQuote.view.state.doc.toString()).toBe('“甲”')
    expect(skipQuote.view.state.selection.main.head).toBe(3)

    const manualClose = setup('“未闭合')
    manualClose.view.dispatch({ selection: { anchor: 4 } })
    manualClose.controller.handleHostMessage({ kind: 'sync.test.composition', phase: 'start', text: '' })
    manualClose.controller.handleHostMessage({ kind: 'sync.test.composition', phase: 'update', text: '“未闭合”' })
    await new Promise((resolve) => setTimeout(resolve, 0))
    manualClose.view.dispatch({ selection: { anchor: 5 } })
    manualClose.controller.handleHostMessage({ kind: 'sync.test.composition', phase: 'end', text: '”' })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(manualClose.view.state.doc.toString()).toBe('“未闭合”')
    expect(manualClose.view.state.selection.main.head).toBe(5)
  })

  it('IME 在 frontmatter 末行与单行块公式尾提交右引号不误判为正文', async () => {
    // 组合前处于 frontmatter 末行 ---|，定稿后变为 ---” 会令 deco.fm 失效，依赖起点快照保住非正文判定
    const fm = setup('---\na: 1\n---')
    fm.view.dispatch({ selection: { anchor: 12 } })
    fm.controller.handleHostMessage({ kind: 'sync.test.composition', phase: 'start', text: '' })
    fm.view.dispatch({ changes: { from: 12, insert: '”' }, selection: { anchor: 13 }, userEvent: 'input.type.compose' })
    fm.controller.handleHostMessage({ kind: 'sync.test.composition', phase: 'end', text: '”' })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(fm.view.state.doc.toString()).toBe('---\na: 1\n---”')

    const math = setup('$$a$$')
    math.view.dispatch({ selection: { anchor: 5 } })
    math.controller.handleHostMessage({ kind: 'sync.test.composition', phase: 'start', text: '' })
    math.view.dispatch({ changes: { from: 5, insert: '”' }, selection: { anchor: 6 }, userEvent: 'input.type.compose' })
    math.controller.handleHostMessage({ kind: 'sync.test.composition', phase: 'end', text: '”' })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(math.view.state.doc.toString()).toBe('$$a$$”')
  })

  it('IME Markdown 自动空对经组合前快照正确越过；行为链同步改写时 IME 兜底让位', async () => {
    const md = setup('')
    await typeText(md.view, 0, '*')
    expect(md.view.state.doc.toString()).toBe('**')
    expect(md.view.state.selection.main.head).toBe(1)
    md.controller.handleHostMessage({ kind: 'sync.test.composition', phase: 'start', text: '' })
    md.view.dispatch({ changes: { from: 1, insert: '*' }, selection: { anchor: 2 }, userEvent: 'input.type.compose' })
    md.controller.handleHostMessage({ kind: 'sync.test.composition', phase: 'end', text: '*' })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(md.view.state.doc.toString()).toBe('**')
    expect(md.view.state.selection.main.head).toBe(2)

    // 同步行为链组件在微任务前改写文档并增加 addonEditEpoch 时，IME 兜底让位不再重复补对
    const yielded = setup('“甲”')
    yielded.controller.attachAddonBehaviorDrive((input) => {
      if (input.inputText === '”') {
        yielded.view.dispatch({
          changes: { from: 0, to: 1, insert: '「' },
          annotations: addonEditOriginTag.of({
            origins: [{ addonId: 'pub.demo', opId: 'op-ime', undo: 'atomic' }],
          }),
        })
      }
    })
    yielded.view.dispatch({ selection: { anchor: 3 } })
    yielded.controller.handleHostMessage({ kind: 'sync.test.composition', phase: 'start', text: '' })
    yielded.view.dispatch({ changes: { from: 3, insert: '”' }, selection: { anchor: 4 }, userEvent: 'input.type.compose' })
    yielded.controller.handleHostMessage({ kind: 'sync.test.composition', phase: 'end', text: '”' })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(yielded.view.state.doc.toString()).toBe('「甲””')
  })

  it('多光标中文右引号键兼容：两段末尾同时直接输入或 IME 提交 ” 均各补成一对且单笔出站', async () => {
    const typed = setup('甲\n\n乙')
    typed.view.dispatch({
      selection: EditorSelection.create([EditorSelection.cursor(1), EditorSelection.cursor(4)], 0),
    })
    typed.view.dispatch({
      changes: [
        { from: 1, insert: '”' },
        { from: 4, insert: '”' },
      ],
      selection: EditorSelection.create([EditorSelection.cursor(2), EditorSelection.cursor(6)], 0),
      userEvent: 'input.type',
    })
    await Promise.resolve()
    await Promise.resolve()
    expect(typed.view.state.doc.toString()).toBe('甲“”\n\n乙“”')
    expect(typed.view.state.selection.ranges.map((r) => r.head)).toEqual([2, 7])
    await new Promise((resolve) => setTimeout(resolve, 0))
    const reqs = editRequests(typed.sent)
    expect(reqs).toHaveLength(1)
    expect(reqs[0]!.changes).toEqual([
      { offset: 1, length: 0, text: '“”' },
      { offset: 4, length: 0, text: '“”' },
    ])

    // 多光标混合场景：首光标紧贴未闭合引文闭引号越过，次光标在段尾开新对
    const mixed = setup('“甲”\n\n乙')
    mixed.view.dispatch({
      selection: EditorSelection.create([EditorSelection.cursor(2), EditorSelection.cursor(6)], 1),
    })
    mixed.view.dispatch({
      changes: [
        { from: 2, insert: '”' },
        { from: 6, insert: '”' },
      ],
      selection: EditorSelection.create([EditorSelection.cursor(3), EditorSelection.cursor(8)], 1),
      userEvent: 'input.type',
    })
    await Promise.resolve()
    await Promise.resolve()
    expect(mixed.view.state.doc.toString()).toBe('“甲”\n\n乙“”')
    expect(mixed.view.state.selection.ranges.map((r) => r.head)).toEqual([3, 7])
    expect(mixed.view.state.selection.mainIndex).toBe(1)

    // 多光标 IME 定稿路径
    const ime = setup('甲\n\n乙')
    ime.view.dispatch({
      selection: EditorSelection.create([EditorSelection.cursor(1), EditorSelection.cursor(4)], 0),
    })
    ime.controller.handleHostMessage({ kind: 'sync.test.composition', phase: 'start', text: '' })
    ime.view.dispatch({
      changes: [
        { from: 1, insert: '”' },
        { from: 4, insert: '”' },
      ],
      selection: EditorSelection.create([EditorSelection.cursor(2), EditorSelection.cursor(6)], 0),
      userEvent: 'input.type.compose',
    })
    ime.controller.handleHostMessage({ kind: 'sync.test.composition', phase: 'end', text: '”' })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(ime.view.state.doc.toString()).toBe('甲“”\n\n乙“”')
    expect(ime.view.state.selection.ranges.map((r) => r.head)).toEqual([2, 7])
  })

  it('多光标 IME 仅主光标收到定稿时，未参与定稿的副光标绝不改写左侧既有旧引号', async () => {
    // 复现 vsidianPR751-001：初始 "甲   ”  " 光标 [2, 5]（主光标 2），同 DOM 文本节点仅主光标收到 ”
    const sameNode = setup('甲   ”  ')
    sameNode.view.dispatch({
      selection: EditorSelection.create([EditorSelection.cursor(2), EditorSelection.cursor(5)], 0),
    })
    sameNode.controller.handleHostMessage({ kind: 'sync.test.composition', phase: 'start', text: '' })
    sameNode.view.dispatch({
      changes: { from: 2, insert: '”' },
      selection: EditorSelection.create([EditorSelection.cursor(3), EditorSelection.cursor(6)], 0),
      userEvent: 'input.type.compose',
    })
    sameNode.controller.handleHostMessage({ kind: 'sync.test.composition', phase: 'end', text: '”' })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(sameNode.view.state.doc.toString()).toBe('甲 ”  ”  ')
    const reqs = editRequests(sameNode.sent)
    expect(reqs).toHaveLength(1)
    expect(reqs[0]!.changes).toEqual([{ offset: 2, length: 0, text: '”' }])

    // 副光标贴旧 ”（位置 5）、主光标在行尾（位置 7）仅主光标定稿：只补行尾新对，不碰旧引号
    const tailOnly = setup('甲   ”  ')
    tailOnly.view.dispatch({
      selection: EditorSelection.create([EditorSelection.cursor(5), EditorSelection.cursor(7)], 1),
    })
    tailOnly.controller.handleHostMessage({ kind: 'sync.test.composition', phase: 'start', text: '' })
    tailOnly.view.dispatch({
      changes: { from: 7, insert: '”' },
      selection: EditorSelection.create([EditorSelection.cursor(5), EditorSelection.cursor(8)], 1),
      userEvent: 'input.type.compose',
    })
    tailOnly.controller.handleHostMessage({ kind: 'sync.test.composition', phase: 'end', text: '”' })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(tailOnly.view.state.doc.toString()).toBe('甲   ”  “”')
    expect(tailOnly.view.state.selection.ranges.map((r) => r.head)).toEqual([5, 8])
    const tailReqs = editRequests(tailOnly.sent)
    expect(tailReqs).toHaveLength(1)
    expect(tailReqs[0]!.changes).toEqual([{ offset: 7, length: 0, text: '“”' }])
  })

  it('65K 单行正文末尾键入右引号不因预算双扣而误放弃', async () => {
    const longLine = '正'.repeat(65_000)
    const { view } = setup(longLine)
    view.dispatch({ selection: { anchor: longLine.length } })
    await typeText(view, longLine.length, '”')
    expect(view.state.doc.toString()).toBe(longLine + '“”')
    expect(view.state.selection.main.head).toBe(longLine.length + 1)
  })

  it('65K 无引号前缀 + 64 处多光标键入与 IME 均共享 128K 字符反扫预算，耗尽后保留未判定输入', async () => {
    const prefix = '正'.repeat(65_000)
    const count = 64
    const doc = `${prefix}\n\n${Array.from({ length: count }, () => '甲').join('\n\n')}`
    const offsets: number[] = []
    let cursor = prefix.length + 2
    for (let i = 0; i < count; i++) {
      offsets.push(cursor + 1)
      cursor += 3
    }

    // 1) 直接键入路径
    const typed = setup(doc)
    typed.view.dispatch({
      selection: EditorSelection.create(offsets.map((p) => EditorSelection.cursor(p)), 0),
    })
    let typedSingleCharReads = 0
    const origSliceDoc = EditorState.prototype.sliceDoc
    const typedSpy = vi.spyOn(EditorState.prototype, 'sliceDoc').mockImplementation(function (this: EditorState, from, to) {
      if (from !== undefined && to !== undefined && to - from === 1) {
        typedSingleCharReads++
      }
      return origSliceDoc.call(this, from, to)
    })
    try {
      typed.view.dispatch({
        changes: offsets.map((from) => ({ from, insert: '”' })),
        selection: EditorSelection.create(offsets.map((p, i) => EditorSelection.cursor(p + i + 1)), 0),
        userEvent: 'input.type',
      })
      await Promise.resolve()
      await Promise.resolve()
    } finally {
      typedSpy.mockRestore()
    }
    expect(typedSingleCharReads).toBeLessThanOrEqual(CJK_QUOTE_REVERSE_SCAN_LIMIT + 512)
    const typedTails = typed.view.state.doc.toString().slice(prefix.length + 2).split('\n\n')
    expect(typedTails.filter((s) => s === '甲“”').length).toBeGreaterThanOrEqual(1)
    expect(typedTails.filter((s) => s === '甲“”').length).toBeLessThan(count)
    expect(typedTails.filter((s) => s === '甲”').length).toBeGreaterThan(0)

    // 2) 多光标 IME 定稿路径
    const ime = setup(doc)
    ime.view.dispatch({
      selection: EditorSelection.create(offsets.map((p) => EditorSelection.cursor(p)), 0),
    })
    ime.controller.handleHostMessage({ kind: 'sync.test.composition', phase: 'start', text: '' })
    ime.view.dispatch({
      changes: offsets.map((from) => ({ from, insert: '”' })),
      selection: EditorSelection.create(offsets.map((p, i) => EditorSelection.cursor(p + i + 1)), 0),
      userEvent: 'input.type.compose',
    })
    let imeSingleCharReads = 0
    const imeSpy = vi.spyOn(EditorState.prototype, 'sliceDoc').mockImplementation(function (this: EditorState, from, to) {
      if (from !== undefined && to !== undefined && to - from === 1) {
        imeSingleCharReads++
      }
      return origSliceDoc.call(this, from, to)
    })
    try {
      ime.controller.handleHostMessage({ kind: 'sync.test.composition', phase: 'end', text: '”' })
      await new Promise((resolve) => setTimeout(resolve, 0))
    } finally {
      imeSpy.mockRestore()
    }
    expect(imeSingleCharReads).toBeLessThanOrEqual(CJK_QUOTE_REVERSE_SCAN_LIMIT + 512)
    const imeTails = ime.view.state.doc.toString().slice(prefix.length + 2).split('\n\n')
    expect(imeTails.filter((s) => s === '甲“”').length).toBeGreaterThanOrEqual(1)
    expect(imeTails.filter((s) => s === '甲“”').length).toBeLessThan(count)
    expect(imeTails.filter((s) => s === '甲”').length).toBeGreaterThan(0)
  })
})

describe('输入法与粘贴', () => {
  it('组合进行中不干预；组合结束点提交单个起始符号补全（端到端）', async () => {
    const { controller, view } = setup('')
    controller.handleHostMessage({ kind: 'sync.test.composition', phase: 'start', text: '' })
    controller.handleHostMessage({ kind: 'sync.test.composition', phase: 'update', text: '（' })
    await new Promise((resolve) => setTimeout(resolve, 0))
    // 候选阶段：只有候选文本本身，无闭合补全
    expect(view.state.doc.toString()).toBe('（')
    // jsdom 无布局，CM6 不从 DOM 选区读回组合光标——手动摆到提交符后
    // （真实浏览器由布局选区自然落位，symbolInput 套件已实证）
    view.dispatch({ selection: { anchor: 1 } })
    controller.handleHostMessage({ kind: 'sync.test.composition', phase: 'end', text: '（' })
    // compositionend 钩子延后微任务主动补全（Chromium 提交==候选时无定稿事务）
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(view.state.doc.toString()).toBe('（）')
    expect(view.state.selection.main.head).toBe(1)
  })

  it('输入法提交完整符号对不重复补全', async () => {
    const { controller, view } = setup('')
    controller.handleHostMessage({ kind: 'sync.test.composition', phase: 'start', text: '' })
    controller.handleHostMessage({ kind: 'sync.test.composition', phase: 'update', text: '（）' })
    await new Promise((resolve) => setTimeout(resolve, 0))
    view.dispatch({ selection: { anchor: 2 } })
    controller.handleHostMessage({ kind: 'sync.test.composition', phase: 'end', text: '（）' })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(view.state.doc.toString()).toBe('（）')
  })

  it('组合结束窗口内的 compose 定稿事务不被 filter 改写（补全由钩子宏任务统一完成）', async () => {
    const { controller, view } = setup('')
    controller.handleHostMessage({ kind: 'sync.test.composition', phase: 'start', text: '' })
    controller.handleHostMessage({ kind: 'sync.test.composition', phase: 'end', text: 'x' })
    // compositionend 后 field 延迟一个宏任务复位：窗口内的 compose 事务
    // （真实链路即 CM6 的定稿 flush）原样放行；补全统一由 compositionend
    // 钩子的 attempt 触发（上一用例端到端覆盖）
    await typeText(view, 0, '（', 'input.type.compose')
    expect(view.state.doc.toString()).toBe('（')
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(view.state.doc.toString()).toBe('（')
  })

  it('粘贴事务（input.paste）不触发补全', async () => {
    const { view } = setup('')
    await typeText(view, 0, '(', 'input.paste')
    expect(view.state.doc.toString()).toBe('(')
  })

  it('拖放事务（input.drop）不触发补全', async () => {
    const { view } = setup('')
    await typeText(view, 0, '*', 'input.drop')
    expect(view.state.doc.toString()).toBe('*')
  })
})

describe('上下文抑制与共存', () => {
  it('围栏代码块内：括号照补、Markdown 强调抑制', async () => {
    const { view } = setup('```js\n\n```')
    // 光标在围栏中间的空行（CodeText 区间）内
    view.dispatch({ selection: { anchor: 6 } })
    await typeText(view, 6, '(')
    expect(view.state.doc.toString()).toBe('```js\n()\n```')
    await typeText(view, 7, '*')
    expect(view.state.doc.toString()).toBe('```js\n(*)\n```')
  })

  it('行内代码内：括号照补、强调抑制', async () => {
    const { view } = setup('a `b` c')
    // 内容首（b 之前）键 [：#151 右邻词字符不补——口径不豁免代码上下文
    view.dispatch({ selection: { anchor: 3 } })
    await typeText(view, 3, '[')
    expect(view.state.doc.toString()).toBe('a `[b` c')
    expect(view.state.selection.main.head).toBe(4)
    // 内容尾（闭反引号前，右邻 ` 属注册表闭合类）键 [：allowInCode 照补
    view.dispatch({ selection: { anchor: 5 } })
    await typeText(view, 5, '[')
    expect(view.state.doc.toString()).toBe('a `[b[]` c')
    expect(view.state.selection.main.head).toBe(6)
    // 同位置再键强调符：行内代码按代码口径抑制（不补对）
    await typeText(view, 6, '~')
    expect(view.state.doc.toString()).toBe('a `[b[~]` c')
  })

  it('降级头区（不可成型）按代码口径：括号照补、强调抑制', async () => {
    // #140 Popover 改版：成型头区光标不可达（编辑收敛到 Popover），代码
    // 口径的可编辑面收敛到降级源码形态（复杂类型）——嵌套键使头区降级
    const { view } = setup('---\nouter:\n  inner: x\n---\n')
    // 光标在 x 之后
    view.dispatch({ selection: { anchor: 21 } })
    await typeText(view, 21, '(')
    expect(view.state.doc.toString()).toBe('---\nouter:\n  inner: x()\n---\n')
    await typeText(view, 22, '=')
    expect(view.state.doc.toString()).toBe('---\nouter:\n  inner: x(=)\n---\n')
  })

  it('反斜杠转义后的符号按普通文字处理', async () => {
    const { view } = setup('a \\')
    view.dispatch({ selection: { anchor: 3 } })
    await typeText(view, 3, '*')
    expect(view.state.doc.toString()).toBe('a \\*')
    // 另一 Markdown 触发符同样只在紧邻 \ 后被抑制
    const second = setup('b \\')
    second.view.dispatch({ selection: { anchor: 3 } })
    await typeText(second.view, 3, '~')
    expect(second.view.state.doc.toString()).toBe('b \\~')
  })

  it('英文撇号词中不配对', async () => {
    const { view } = setup("don")
    view.dispatch({ selection: { anchor: 3 } })
    await typeText(view, 3, "'")
    expect(view.state.doc.toString()).toBe("don'")
  })

  it('表格格区选区替换语义不被改写', async () => {
    const table = '| A | B |\n| --- | --- |\n| x | y |'
    const { view } = setup(table)
    selectTableRegion(view, { tableFrom: 0, rowFrom: 0, rowTo: 1, columnFrom: 0, columnTo: 0 })
    await typeText(view, view.state.selection.main.from, '（')
    // 既有格区替换语义（#72「普通输入覆盖矩形内容，文本只落左上格」）：
    // 左上格替换为（、其余选中格清空；符号补全不得在此追加闭合符号
    expect(view.state.doc.toString()).toBe('| （ | B |\n| --- | --- |\n|  | y |')
  })

  it('表格格区活跃且组合态已置位时，重复 compositionstart 不派发冗余事务', () => {
    const table = '| A | B |\n| --- | --- |\n| x | y |'
    const { view } = setup(table)
    selectTableRegion(view, { tableFrom: 0, rowFrom: 0, rowTo: 1, columnFrom: 0, columnTo: 1 })
    let dispatches = 0
    const orig = view.dispatch.bind(view)
    view.dispatch = ((...args: Parameters<typeof view.dispatch>) => {
      dispatches++
      return orig(...args)
    }) as typeof view.dispatch
    view.contentDOM.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
    expect(dispatches).toBe(1)
    view.contentDOM.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
    expect(dispatches).toBe(1)
  })

  it('有普通文本选区时不补全：选区走 #124 包裹路径（两侧包裹，非空对插入）', async () => {
    const { view } = setup('word')
    view.dispatch({ selection: { anchor: 0, head: 4 } })
    await typeText(view, 0, '(', 'input.type', 4)
    // #124 落地后：非空选区的键入经 symbolWrap 包裹（(word)），补全的
    // 光标居中形态不复现（详见 symbolWrapInteraction 契约）
    expect(view.state.doc.toString()).toBe('(word)')
  })
})

describe('编程式多变更事务（形态门控）', () => {
  it('插、替、插三变更事务放行原事务：不把第三条纯插入误当单条插入接管', () => {
    // 评审 P1-1：singleInsertionOf 曾在「纯插入、替换、纯插入」序列下让
    // 第三条纯插入复活已判废的 found（真实用户路径不可达——单 range 用户
    // 输入恒为一条变更，多 range 另有 ranges 门控；此形态仅编程式
    // view.dispatch 复合变更可达，且三条变更间须隔未变字符——CM6 会把
    // 相邻的替换与插入合并成一条替换，见 ChangeSet 构造）。放行 = 三条
    // 变更照常应用，不得改写为补全形态（缺陷产物会是 abc()d：三条原始
    // 变更全部被丢弃、改写为 at 3 插入 ()）
    const { view } = setup('abcd')
    view.dispatch({ selection: { anchor: 3 } })
    view.dispatch({
      changes: [
        { from: 0, insert: '(' },
        { from: 1, to: 2, insert: 'x' },
        { from: 3, insert: '(' },
      ],
      selection: { anchor: 3 },
      userEvent: 'input.type',
    })
    expect(view.state.doc.toString()).toBe('(axc(d')
  })
})

describe('设置开关（editor.symbolAutocomplete）', () => {
  it('默认开启；关闭后补全、越过、空对删除全部停用', async () => {
    const { controller, sent, view } = setup('')
    controller.handleHostMessage({
      kind: 'settings.changed',
      values: { 'editor.symbolAutocomplete': false },
    })
    await typeText(view, 0, '(')
    expect(view.state.doc.toString()).toBe('(')
    expect(view.state.selection.main.head).toBe(1)
    // 关闭时 filter 不在装配：原始事务无 symbolRawInput 暂缓，立即出站
    expect(editRequests(sent)).toHaveLength(1)
    // 键入 ) 为普通插入（无自动状态可越过）
    await typeText(view, 1, ')')
    expect(view.state.doc.toString()).toBe('()')
    // 退格只删光标前一个字符（不识别空对，无同删两侧）
    pressBackspace(view)
    expect(view.state.doc.toString()).toBe('(')
  })

  it('关闭再开启即时恢复补全', async () => {
    const { controller, view } = setup('')
    controller.handleHostMessage({
      kind: 'settings.changed',
      values: { 'editor.symbolAutocomplete': false },
    })
    controller.handleHostMessage({
      kind: 'settings.changed',
      values: { 'editor.symbolAutocomplete': true },
    })
    await typeText(view, 0, '(')
    expect(view.state.doc.toString()).toBe('()')
  })

  it('阅读模式不接管：正文无 input 事务路径（编辑器隐藏，无补全发生）', () => {
    const { controller, sent, view } = setup('文字')
    const before = editRequests(sent).length
    controller.handleHostMessage({ kind: 'view.mode.set', mode: 'reading' })
    expect(view.state.doc.toString()).toBe('文字')
    expect(editRequests(sent)).toHaveLength(before)
  })
})
