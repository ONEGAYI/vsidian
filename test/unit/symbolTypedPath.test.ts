// @vitest-environment jsdom
// #597 方案 3 键入路径核心语义（原始输入 → 行为链 → 内置兜底）：
//
// - 键入符号字符经 transactionFilter **放行原始单字符事务**（不再原子
//   改写），链驱动（maybeDriveAddonBehaviors）以原始形态驱动恰一次
//   （inputText='('，现状为展开形态 '()'）；同一事件循环微任务时点的
//   内置兜底 attempt 补闭合/按段重建，终态与现行改写一致；
// - 装配序（ADR-0020 裁决一）：主簿记 listener（数组后段，链驱动入队点）
//   先于符号组 listener 执行 → 链驱动微任务（M1）先于内置兜底（M3）——
//   行为收到的快照不含内置兜底产物；不得从 filter 入队（会抢在链前）；
// - 同步行为改写区间时内置兜底形态校验让位（组件产出为终态、零重复）；
// - 出站强制暂缓：原始符号事务进暂缓段、兜底并入同段 → flush 单笔
//   edit.request（'()'），宿主撤销一次整体恢复（探针基线用例形态）；
// - 多 range 键入包裹由内置兜底按段重建，终态与选区覆盖文本和现行
//   filter 改写逐字一致（数学原型见 plan3Probe.test.ts 第 5 例）。
import { afterEach, describe, expect, it, vi } from 'vitest'
import { EditorSelection, EditorState, StateEffect } from '@codemirror/state'
import { WebviewSyncController, type VsCodeBridge } from '../../src/webview/syncController'
import { mountTestController } from './mountTestController'
import { addonEditOriginTag } from '../../src/webview/liveInstance'
import { planSelectionWrap } from '../../src/shared/symbolWrap'
import { containerPrefixLen, splitTableRowCells } from '../../src/shared/tableCells'
import { tablePipeKeyHandler } from '../../src/webview/tableEditing'
import { independentTableInput } from '../../src/webview/tableCellInputState'
import { findSelectionWrapEntry } from '../../src/shared/symbols'
import type { SerChange, WebviewToHost } from '../../src/shared/protocol'

if (typeof Range !== 'undefined' && Range.prototype.getClientRects === undefined) {
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList
  ;(Range.prototype as unknown as { getBoundingClientRect(): DOMRect }).getBoundingClientRect =
    () => new DOMRect(0, 0, 0, 0)
}

const DOC_URI = 'file:///d%3A/notes/u.md'

interface DriveCall {
  instanceId: string
  userEvent: string
  inputText: string
  replaced: { from: number; to: number; text: string } | null
}

type DriveHook = (input: DriveCall, view: NonNullable<ReturnType<WebviewSyncController['getView']>>) => void

function setup(text: string, onDrive?: DriveHook) {
  const sent: WebviewToHost[] = []
  const drives: DriveCall[] = []
  /** 每次 M1 链驱动时点读到的文档（钉 M1→M3 微任务序：不含兜底产物） */
  const docAtDrive: string[] = []
  const bridge: VsCodeBridge = {
    postMessage: (m) => sent.push(m as WebviewToHost),
    getState: () => undefined,
    setState: () => {},
  }
  const controller = new WebviewSyncController(bridge)
  mountTestController(controller, document.createElement('div'))
  controller.handleHostMessage({ kind: 'init', sessionId: 's1', docUri: DOC_URI, version: 1, text })
  if (onDrive) {
    controller.attachAddonBehaviorDrive((input) => {
      drives.push(input as DriveCall)
      docAtDrive.push(controller.getView()!.state.doc.toString())
      onDrive(input as DriveCall, controller.getView()!)
    })
  } else {
    controller.attachAddonBehaviorDrive((input) => {
      drives.push(input as DriveCall)
      docAtDrive.push(controller.getView()!.state.doc.toString())
    })
  }
  return { controller, sent, drives, docAtDrive, view: controller.getView()! }
}

/** 微任务推平：链驱动（M1）→ 其内同步修饰 → 内置兜底（M3）全部落地 */
async function settleMicrotasks(): Promise<void> {
  await Promise.resolve()
  await Promise.resolve()
  await Promise.resolve()
}

function useSegmentClock() {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
}

afterEach(() => {
  vi.useRealTimers()
})

type EditReq = Extract<WebviewToHost, { kind: 'edit.request' }>
const editRequests = (sent: WebviewToHost[]) =>
  sent.filter((m): m is EditReq => m.kind === 'edit.request')

function applySer(text: string, changes: SerChange[]): string {
  let out = text
  for (const c of [...changes].sort((a, b) => b.offset - a.offset)) {
    out = out.slice(0, c.offset) + c.text + out.slice(c.offset + c.length)
  }
  return out
}

/** 一次 Ctrl+Z 后的权威文本（栈顶 = 最后一条 edit.request） */
function undoOnceOver(reqs: EditReq[], base: string): string {
  const states = [base]
  for (const r of reqs) {
    states.push(applySer(states[states.length - 1], r.changes))
  }
  return states[states.length - 2]
}

describe('#597 键入路径：原始输入 → 链驱动 → 内置兜底', () => {
  it('真实键入 ( ：驱动恰一次且 inputText 为原始单字符；行为快照不含兜底产物（M1→M3）', async () => {
    const { drives, docAtDrive, view } = setup('word\n')
    view.dispatch({ selection: { anchor: 4 } })
    // 真实键入事务总带显式选区（CM6 domObserver 从 DOM 读回光标——插入
    // 后落在插入文本之后），模拟形态与其对齐
    view.dispatch({ changes: { from: 4, insert: '(' }, selection: { anchor: 5 }, userEvent: 'input.type' })
    await settleMicrotasks()
    expect(drives).toEqual([
      { instanceId: 'main', userEvent: 'input.type', inputText: '(', replaced: null },
    ])
    // 链驱动时点文档为原始形态（无闭合）——兜底不得抢在链前落地
    expect(docAtDrive).toEqual(['word(\n'])
    // 兜底微任务落地后终态与现行改写一致：() 且光标居中
    expect(view.state.doc.toString()).toBe('word()\n')
    expect(view.state.selection.main.head).toBe(5)
  })

  it('出站强制暂缓：原始 ( 与兜底 ) 合并单笔 edit.request，一次 Ctrl+Z 整体恢复', async () => {
    const { sent, view } = setup('中')
    useSegmentClock()
    view.dispatch({ selection: { anchor: 1 } })
    view.dispatch({ changes: { from: 1, insert: '(' }, selection: { anchor: 2 }, userEvent: 'input.type' })
    await vi.advanceTimersByTimeAsync(20)
    expect(view.state.doc.toString()).toBe('中()')
    const reqs = editRequests(sent)
    expect(reqs).toHaveLength(1)
    expect(reqs[0]!.changes).toEqual([{ offset: 1, length: 0, text: '()' }])
    expect(undoOnceOver(reqs, '中')).toBe('中')
  })

  it('兜底落地后闭合越过照常：键入 ) 零写回、光标跳过闭合符号', async () => {
    const { sent, view } = setup('')
    view.dispatch({ changes: { from: 0, insert: '(' }, selection: { anchor: 1 }, userEvent: 'input.type' })
    await settleMicrotasks()
    expect(view.state.doc.toString()).toBe('()')
    const before = editRequests(sent).length
    view.dispatch({ changes: { from: 1, insert: ')' }, selection: { anchor: 2 }, userEvent: 'input.type' })
    expect(view.state.doc.toString()).toBe('()')
    expect(view.state.selection.main.head).toBe(2)
    expect(editRequests(sent)).toHaveLength(before)
  })

  it('同步行为改写区间时内置兜底让位：组件产出为终态、零重复内容', async () => {
    const { view } = setup('中\n', (input, v) => {
      // 模拟同步行为（如全角转换）：M1 微任务时点同步 dispatch 修饰事务
      if (input.inputText === '(') {
        v.dispatch({
          changes: { from: 1, to: 2, insert: '（' },
          annotations: addonEditOriginTag.of({
            origins: [{ addonId: 'pub.demo', opId: 'op-1', undo: 'atomic' }],
          }),
        })
      }
    })
    view.dispatch({ selection: { anchor: 1 } })
    view.dispatch({ changes: { from: 1, insert: '(' }, userEvent: 'input.type' })
    await settleMicrotasks()
    // 追加式校验失败（光标左侧已被链改为全角（）：内置不再补 ）
    expect(view.state.doc.toString()).toBe('中（\n')
  })

  // ---- #600 表格空白行首笔：原始输入语义进入规范化接管域 ----

  it('紧凑单元格补齐隔离时，行为链仍收到 ( ，闭合与排版单笔写回', async () => {
    const text = '| A | B |\n| --- | --- |\n| | y |'
    const { drives, docAtDrive, sent, view } = setup(text)
    useSegmentClock()
    const at = text.indexOf('| | y |') + 1
    view.dispatch({ selection: { anchor: at } })
    view.contentDOM.dispatchEvent(new InputEvent('beforeinput', {
      inputType: 'insertText', data: '(', bubbles: true, cancelable: true,
    }))
    await vi.advanceTimersByTimeAsync(20)
    const final = text.replace('| | y |', '| () | y |')
    expect(docAtDrive).toEqual([text.replace('| | y |', '| ( | y |')])
    expect(drives).toEqual([{ instanceId: 'main', userEvent: 'input.type', inputText: '(', replaced: null }])
    expect(view.state.doc.toString()).toBe(final)
    expect(view.state.selection.main.head).toBe(final.indexOf('(') + 1)
    const reqs = editRequests(sent)
    expect(reqs).toHaveLength(1)
    expect(applySer(text, reqs[0]!.changes)).toBe(final)
  })

  it('紧凑单元格的选区包裹保留正文选区及两侧隔离', async () => {
    const text = '| A | B |\n| --- | --- |\n|字| y |'
    const { drives, sent, view } = setup(text)
    useSegmentClock()
    const from = text.indexOf('字')
    view.dispatch({ selection: { anchor: from, head: from + 1 } })
    view.contentDOM.dispatchEvent(new InputEvent('beforeinput', {
      inputType: 'insertText', data: '【', bubbles: true, cancelable: true,
    }))
    await vi.advanceTimersByTimeAsync(20)
    expect(drives).toEqual([{ instanceId: 'main', userEvent: 'input.type', inputText: '【',
      replaced: { from: from + 1, to: from + 2, text: '字' } }])
    const expected = text.replace('|字|', '| 【字】 |')
    expect(view.state.doc.toString()).toBe(expected)
    expect(view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to)).toBe('字')
    const reqs = editRequests(sent)
    expect(reqs).toHaveLength(1)
    expect(applySer(text, reqs[0]!.changes)).toBe(expected)
    expect(undoOnceOver(reqs, text)).toBe(text)
  })

  it.each(['', 'Z'])('线性跨格编辑 %j 不把隔离或未选正文报给行为链，也不锁住未选文字', async (insert) => {
    const text = '| A | B |\n| --- | --- |\n| aAx | bBy |'
    const { view, drives, controller, sent } = setup(text)
    const from = text.indexOf('Ax')
    const second = text.indexOf('bB')
    const to = second + 2
    const userEvent = insert ? 'input.type' : 'delete.selection'
    view.dispatch({ selection: { anchor: from, head: to } })
    view.dispatch({ changes: { from, to, insert }, userEvent })
    await settleMicrotasks()
    expect(drives).toEqual([{ instanceId: 'main', userEvent, inputText: insert, replaced: { from, to, text: 'AxbB' } }])
    expect(editRequests(sent).map(req => req.changes)).toEqual([[
      { offset: from, length: 2, text: insert }, { offset: second, length: 2, text: '' },
    ]])
    controller.handleHostMessage({
      kind: 'doc.changed', version: 2, origin: 'external',
      changes: [{ offset: from - 1, length: 1, text: 'U' }],
    })
    expect(view.state.doc.toString()).toBe(text.replace('| aAx | bBy |', `| U${insert} | y |`))
    expect(sent.some(message => message.kind === 'conflict.report')).toBe(false)
  })

  it('线性跨格删除实际补齐隔离，行为链的插入载荷仍为空串', async () => {
    const text = '| A | B |\n| --- | --- |\n|aAx|bBy|'
    const { view, drives, sent } = setup(text)
    const from = text.indexOf('Ax')
    const to = text.indexOf('bB') + 2
    view.dispatch({ selection: { anchor: from, head: to } })
    view.dispatch({ changes: { from, to }, userEvent: 'delete.selection' })
    await settleMicrotasks()
    expect(drives).toEqual([{ instanceId: 'main', userEvent: 'delete.selection', inputText: '',
      replaced: { from, to, text: 'AxbB' } }])
    expect(view.state.doc.toString()).toBe(text.replace('|aAx|bBy|', '| a | y |'))
    expect(editRequests(sent)).toHaveLength(1)
  })

  it('紧凑跨格替换从行为快照按坐标改写触发符，不覆盖未选文字', async () => {
    const text = '| A | B |\n| --- | --- |\n|aAx|bBy|'
    const { view, drives } = setup(text, ({ inputText, replaced }, v) => {
      if (!replaced || v.state.sliceDoc(replaced.from, replaced.from + inputText.length) !== inputText) return
      v.dispatch({ changes: { from: replaced.from, to: replaced.from + inputText.length, insert: '新' },
        annotations: addonEditOriginTag.of({ origins: [{ addonId: 'pub.demo', opId: 'grid-trigger', undo: 'atomic' }] }) })
    })
    const from = text.indexOf('Ax')
    const to = text.indexOf('bB') + 2
    view.dispatch({ selection: { anchor: from, head: to } })
    view.dispatch({ changes: { from, to, insert: 'Z' }, userEvent: 'input.type' })
    await settleMicrotasks()
    expect(drives[0]?.replaced?.text).toBe('AxbB')
    expect(view.state.doc.toString()).toBe(text.replace('|aAx|bBy|', '| a新 | y |'))
  })

  it('紧凑单元格的键入替换保持行为链快照中触发符坐标可用', async () => {
    const text = '| A | B |\n| --- | --- |\n|字| y |'
    const consumed: string[] = []
    const { view, drives } = setup(text, (input, v) => {
      if (!input.replaced) return
      const at = input.replaced.from
      const end = at + input.inputText.length
      consumed.push(v.state.sliceDoc(at, end))
      if (consumed.at(-1) !== input.inputText) return
      // 模拟 SelectKey：按公开快照坐标替换触发符并放回原选区文字。
      const insert = `「${input.replaced.text}」`
      v.dispatch({ changes: { from: at, to: end, insert }, selection: { anchor: at + insert.length },
        annotations: addonEditOriginTag.of({ origins: [{ addonId: 'pub.demo', opId: 'table-replace', undo: 'atomic' }] }) })
    })
    const from = text.indexOf('字')
    view.dispatch({ selection: { anchor: from, head: from + 1 } })
    view.contentDOM.dispatchEvent(new InputEvent('beforeinput', {
      inputType: 'insertText', data: '【', bubbles: true, cancelable: true,
    }))
    await settleMicrotasks()
    expect(consumed).toEqual(['【'])
    expect(drives[0]?.replaced?.text).toBe('字')
    expect(view.state.doc.toString()).toBe(text.replace('|字|', '| 「字」 |'))
  })

  it('组件拒绝紧凑格的替换时，隔离空格也不写入本地或宿主', async () => {
    const text = '| A | B |\n| --- | --- |\n|字| y |'
    const { view, sent } = setup(text)
    const at = text.indexOf('字')
    view.dispatch({ selection: { anchor: at, head: at + 1 }, effects: StateEffect.appendConfig.of(
      EditorState.transactionFilter.of(tr =>
        tr.isUserEvent('input.type') && tr.startState.doc.line(3).text === '| 字 | y |' ? [] : tr),
    ) })
    view.contentDOM.dispatchEvent(new InputEvent('beforeinput', {
      inputType: 'insertText', data: '新', bubbles: true, cancelable: true,
    }))
    await settleMicrotasks()
    expect(view.state.doc.toString()).toBe(text)
    expect(editRequests(sent)).toHaveLength(0)
  })

  it.each([false, true])('表格空白行首笔 ( ：原始输入驱动恰一次、规范化与兜底落点不变（独立输入 %s）', async (independent) => {
    const text = 'a|b|c\n---|---|---\n | | \n'
    const { drives, docAtDrive, view } = setup(text)
    const at = independent ? 22 : 23
    view.dispatch({ selection: { anchor: at } })
    view.dispatch({ changes: { from: at, insert: '(' }, selection: { anchor: at + 1 },
      annotations: independent ? independentTableInput.of({ text: '(' }) : [], userEvent: 'input.type' })
    await settleMicrotasks()
    // 原始输入契约（#600）：inputText 为原始单字符、纯插入 replaced 为
    // null——不再是规范化整行载荷（红形态：inputText='| | | ()|'、
    // replaced={from:18,to:23,text:' | | '}）
    expect(drives).toEqual([
      { instanceId: 'main', userEvent: 'input.type', inputText: '(', replaced: null },
    ])
    // M1 时点快照：规范化整行已落、内置闭合未落（M1→M3 微任务序不变）
    expect(docAtDrive).toEqual(['a|b|c\n---|---|---\n| | | ( |\n'])
    // 光标仍停在闭合符后、隔离空格前。
    expect(view.state.doc.toString()).toBe('a|b|c\n---|---|---\n| | | () |\n')
    expect(view.state.selection.main.head).toBe(26)
  })

  it.each([false, true])('表格空白行首笔：规范化与闭合单笔出站、一次撤销恢复（独立输入 %s）', async (independent) => {
    const text = 'a|b|c\n---|---|---\n | | \n'
    const { sent, view } = setup(text)
    useSegmentClock()
    const at = independent ? 22 : 23
    view.dispatch({ selection: { anchor: at } })
    view.dispatch({ changes: { from: at, insert: '(' }, selection: { anchor: at + 1 },
      annotations: independent ? independentTableInput.of({ text: '(' }) : [], userEvent: 'input.type' })
    await vi.advanceTimersByTimeAsync(20)
    expect(view.state.doc.toString()).toBe('a|b|c\n---|---|---\n| | | () |\n')
    const reqs = editRequests(sent)
    // 恰一笔出站（symbolRawInput 强制暂缓 + 兜底触碰并入同段）
    expect(reqs).toHaveLength(1)
    expect(applySer(text, reqs[0]!.changes)).toBe('a|b|c\n---|---|---\n| | | () |\n')
    expect(undoOnceOver(reqs, text)).toBe(text)
  })

  it('表格空白行首笔非符号字符：同样以原始输入驱动，载荷为原字符而非规范化整行', async () => {
    const text = 'a|b|c\n---|---|---\n | | \n'
    const { drives, docAtDrive, view } = setup(text)
    view.dispatch({ selection: { anchor: 23 } })
    view.dispatch({ changes: { from: 23, insert: 'x' }, selection: { anchor: 24 }, userEvent: 'input.type' })
    await settleMicrotasks()
    expect(drives).toEqual([
      { instanceId: 'main', userEvent: 'input.type', inputText: 'x', replaced: null },
    ])
    expect(docAtDrive).toEqual(['a|b|c\n---|---|---\n| | | x |\n'])
    expect(view.state.doc.toString()).toBe('a|b|c\n---|---|---\n| | | x |\n')
  })

  it('表格空白行首笔：同步组件在规范化后快照上改写开符号，内置兜底让位不重复闭合', async () => {
    const text = 'a|b|c\n---|---|---\n | | \n'
    const { view } = setup(text, (input, v) => {
      if (input.inputText === '(') {
        // 组件按快照（规范化后文档）坐标改写：(| → （；纪元守卫令兜底让位
        const open = v.state.doc.toString().indexOf('(')
        v.dispatch({
          changes: { from: open, to: open + 1, insert: '（' },
          annotations: addonEditOriginTag.of({
            origins: [{ addonId: 'pub.demo', opId: 'op-t1', undo: 'atomic' }],
          }),
        })
      }
    })
    view.dispatch({ selection: { anchor: 23 } })
    view.dispatch({ changes: { from: 23, insert: '(' }, selection: { anchor: 24 }, userEvent: 'input.type' })
    await settleMicrotasks()
    // 组件产出为终态：兜底不得再补 )（红形态：| | | （)|）
    expect(view.state.doc.toString()).toBe('a|b|c\n---|---|---\n| | | （ |\n')
  })

  it('表格空白行键入 | 经管道键入口：恰一次原始驱动（inputText 为原字符），转义与规范化终态不变（评审 001）', async () => {
    const text = 'a|b|c\n---|---|---\n | | \n'
    const { drives, sent, view } = setup(text)
    view.dispatch({ selection: { anchor: 23 } })
    expect(tablePipeKeyHandler(view)).toBe(true)
    await settleMicrotasks()
    // 红形态：生产 handler 事务无 userEvent/载体，行为回调 0 次
    expect(drives).toEqual([
      { instanceId: 'main', userEvent: 'input.type', inputText: '|', replaced: null },
    ])
    // 原字符 | 转义入末格并留出隔离、单笔出站
    expect(view.state.doc.toString()).toBe('a|b|c\n---|---|---\n| | | \\| |\n')
    expect(editRequests(sent)).toHaveLength(1)
  })

  it('表格空白行多字符含管道输入：载荷为转义前原文（x|y 与 x\|y 可区分），结构转义保持（评审 002）', async () => {
    const text = 'a|b|c\n---|---|---\n | | \n'
    const a = setup(text)
    a.view.dispatch({ selection: { anchor: 23 } })
    a.view.dispatch({ changes: { from: 23, insert: 'x|y' }, selection: { anchor: 26 }, userEvent: 'input.type' })
    await settleMicrotasks()
    // 红形态：protectGridCellContent 先转义，载荷成四字符 x\|y
    expect(a.drives).toEqual([
      { instanceId: 'main', userEvent: 'input.type', inputText: 'x|y', replaced: null },
    ])
    expect(a.view.state.doc.toString()).toBe('a|b|c\n---|---|---\n| | | x\\|y |\n')
    // 原文 x\|y（用户已手动转义）：载荷四字符，两者可区分
    const b = setup(text)
    b.view.dispatch({ selection: { anchor: 23 } })
    b.view.dispatch({ changes: { from: 23, insert: 'x\\|y' }, selection: { anchor: 27 }, userEvent: 'input.type' })
    await settleMicrotasks()
    expect(b.drives[0]!.inputText).toBe('x\\|y')
    expect(b.view.state.doc.toString()).toBe('a|b|c\n---|---|---\n| | | x\\|y |\n')
  })

  it('表格空白行单字符 | 经事务入口：载荷为原字符，格内转义与规范化终态不变（评审 002 覆盖面）', async () => {
    const text = 'a|b|c\n---|---|---\n | | \n'
    const { drives, view } = setup(text)
    view.dispatch({ selection: { anchor: 23 } })
    view.dispatch({ changes: { from: 23, insert: '|' }, selection: { anchor: 24 }, userEvent: 'input.type' })
    await settleMicrotasks()
    expect(drives).toEqual([
      { instanceId: 'main', userEvent: 'input.type', inputText: '|', replaced: null },
    ])
    expect(view.state.doc.toString()).toBe('a|b|c\n---|---|---\n| | | \\| |\n')
  })

  it.each([
    ['|', String.raw`\|`],
    ['x|y', String.raw`x\|y`],
    [String.raw`x\|y`, String.raw`x\\\|y`],
    ['<br>', '<br>'],
    ['x\ny', 'x<br>y'],
  ])('独立输入规范化后仍以原文 %s 驱动，源码为 %s', async (input, encoded) => {
    const text = 'a|b|c\n---|---|---\n | | \n'
    const { drives, view } = setup(text)
    view.dispatch({ selection: { anchor: 23 } })
    view.contentDOM.dispatchEvent(new InputEvent('beforeinput', {
      inputType: 'insertText', data: input, bubbles: true, cancelable: true,
    }))
    await settleMicrotasks()
    expect(drives).toEqual([
      { instanceId: 'main', userEvent: 'input.type', inputText: input, replaced: null },
    ])
    expect(view.state.doc.toString()).toBe(`a|b|c\n---|---|---\n| | | ${encoded} |\n`)
  })

  it('独立空白格的纯空白换行输入不驱动行为也不触发规范化', async () => {
    const text = 'a|b|c\n---|---|---\n | | \n'
    const { drives, sent, view } = setup(text)
    view.dispatch({ selection: { anchor: 23 } })
    view.contentDOM.dispatchEvent(new InputEvent('beforeinput', {
      inputType: 'insertText', data: ' \n ', bubbles: true, cancelable: true,
    }))
    await settleMicrotasks()
    expect(view.state.doc.toString()).toBe(text)
    expect(drives).toHaveLength(0)
    expect(editRequests(sent)).toHaveLength(0)
  })

  it('表格空白行首笔：异步组件后至覆盖内置兜底产物（内置先落地、修饰后至覆盖）', async () => {
    const text = 'a|b|c\n---|---|---\n | | \n'
    const { view } = setup(text, async (input, v) => {
      if (input.inputText === '(') {
        // 异步行为（await 后至）：内置兜底已先落地 ()，组件按快照坐标
        // 后至改写 open——（组件产出为终态（既有微任务序契约同型继承）
        await new Promise((resolve) => setTimeout(resolve, 10))
        const open = v.state.doc.toString().indexOf('(')
        v.dispatch({
          changes: { from: open, to: open + 1, insert: '（' },
          annotations: addonEditOriginTag.of({
            origins: [{ addonId: 'pub.demo', opId: 'op-t2', undo: 'atomic' }],
          }),
        })
      }
    })
    view.dispatch({ selection: { anchor: 23 } })
    view.dispatch({ changes: { from: 23, insert: '(' }, selection: { anchor: 24 }, userEvent: 'input.type' })
    await settleMicrotasks()
    await new Promise((resolve) => setTimeout(resolve, 30))
    // 兜底先落地；异步改写 open 后终态为组件产出，无二次闭合
    expect(view.state.doc.toString()).toBe('a|b|c\n---|---|---\n| | | （) |\n')
  })

  it('多光标含空白网格行：不进 blankRow 规范化（既有边界），驱动载荷为逐 range 拼接原字符', async () => {
    const text = 'a|b|c\n---|---|---\n | | \n'
    const { drives, view } = setup(text)
    view.dispatch({ selection: EditorSelection.create([EditorSelection.cursor(1), EditorSelection.cursor(23)], 1) })
    view.dispatch({
      changes: [{ from: 1, insert: '(' }, { from: 23, insert: '(' }],
      selection: EditorSelection.create([EditorSelection.cursor(2), EditorSelection.cursor(24)], 1),
      userEvent: 'input.type',
    })
    await settleMicrotasks()
    // 既有边界（#600 支持面）：normalizeBlankRowInput 只接管单变更事务，
    // 多 range 键入直通不规范化；载荷与现行多 range 拼接语义一致
    expect(view.state.doc.toString()).toBe('a(|b|c\n---|---|---\n | | (\n')
    expect(drives).toHaveLength(1)
    expect(drives[0]!.inputText).toBe('((')
    expect(drives[0]!.replaced).toBeNull()
  })

  it('引用容器表格空白行首笔：前缀随行规范化，原始输入驱动与兜底重映射同构', async () => {
    const text = '> a|b|c\n> ---|---|---\n>  | | \n'
    const { drives, view } = setup(text)
    const blank = view.state.doc.line(3)
    // 前缀感知切分取目标格内容起点（#296 口径，前缀长度与生产同源）
    const prefixLen = containerPrefixLen(blank.text)
    const pos = splitTableRowCells(blank.text, blank.from, prefixLen)[2]!.contentFrom
    view.dispatch({ selection: { anchor: pos } })
    view.dispatch({ changes: { from: pos, insert: '(' }, selection: { anchor: pos + 1 }, userEvent: 'input.type' })
    await settleMicrotasks()
    expect(drives).toEqual([
      { instanceId: 'main', userEvent: 'input.type', inputText: '(', replaced: null },
    ])
    expect(view.state.doc.toString()).toBe('> a|b|c\n> ---|---|---\n>  | | | () |\n')
    // 光标在闭合符后（与 base 同构）：head 左邻字符是 ) 而非 (
    expect(view.state.sliceDoc(view.state.selection.main.head - 1, view.state.selection.main.head)).toBe(')')
  })

  it('同步行为产出保留同开符号与光标时补全兜底让位：不重复补闭合（评审 001）', async () => {
    const { view } = setup('中\n', (input, v) => {
      // 同步行为产出保留开符号与光标位置（如智能括号组件补上闭合）：
      // 追加式校验的「光标紧邻 open 后 + 左邻字符」两项都仍满足，仅凭
      // 它们无法分辨组件改写——长度基准（原始事务后文档长度）被组件
      // 净改写破坏才让位
      if (input.inputText === '(') {
        v.dispatch({
          changes: { from: 2, insert: ')' },
          annotations: addonEditOriginTag.of({
            origins: [{ addonId: 'pub.demo', opId: 'op-3', undo: 'atomic' }],
          }),
        })
      }
    })
    view.dispatch({ selection: { anchor: 1 } })
    view.dispatch({ changes: { from: 1, insert: '(' }, selection: { anchor: 2 }, userEvent: 'input.type' })
    await settleMicrotasks()
    // 组件产出 () 为终态：内置不得再补 )（红：当前实得中())）
    expect(view.state.doc.toString()).toBe('中()\n')
  })

  it('同步 SelectKey 行为包裹选区时内置兜底让位：终态为组件产出（原文选中）', async () => {
    const { view } = setup('word\n', (input, v) => {
      if (input.inputText === '【' && input.replaced?.text === 'ord') {
        v.dispatch({
          changes: { from: 1, to: 2, insert: '【ord】' },
          selection: EditorSelection.range(2, 5),
          annotations: addonEditOriginTag.of({
            origins: [{ addonId: 'pub.demo', opId: 'op-2', undo: 'atomic' }],
          }),
        })
      }
    })
    view.dispatch({ selection: { anchor: 1, head: 4 } })
    view.dispatch({
      changes: { from: 1, to: 4, insert: '【' },
      selection: { anchor: 2 },
      userEvent: 'input.type',
    })
    await settleMicrotasks()
    expect(view.state.doc.toString()).toBe('w【ord】\n')
    const sel = view.state.selection
    expect(sel.ranges).toHaveLength(1)
    expect(view.state.doc.sliceString(sel.main.anchor, sel.main.head)).toBe('ord')
  })

  it('同步行为等长改写时补全兜底让位：净长度为零不等于未修改（评审 001 续）', async () => {
    const { view } = setup('中 \n', (input, v) => {
      // 组件把 ( 后的空格等长替换为闭符）：docLength 基准不破坏——
      // 「净长度为零」不等于「未修改」，组件修饰纪元（addonEditEpoch）
      // 是唯一可辨证据
      if (input.inputText === '(') {
        v.dispatch({
          changes: { from: 2, to: 3, insert: ')' },
          annotations: addonEditOriginTag.of({
            origins: [{ addonId: 'pub.demo', opId: 'op-5', undo: 'atomic' }],
          }),
        })
      }
    })
    view.dispatch({ selection: { anchor: 1 } })
    view.dispatch({ changes: { from: 1, insert: '(' }, selection: { anchor: 2 }, userEvent: 'input.type' })
    await settleMicrotasks()
    // 组件产出中() 为终态：内置不得再补 )（红：当前实得中())）
    expect(view.state.doc.toString()).toBe('中()\n')
  })

  it('同步行为产出同前缀重建时包裹兜底让位：不回退组件已取代的原文（评审 001）', async () => {
    const { view } = setup('word\n', (input, v) => {
      // 同步行为以「同前缀改写」重建（区间首字符仍是 【、光标仍在 2）：
      // 占据校验与选区校验都仍满足——长度基准被净改写破坏才让位
      if (input.inputText === '【' && input.replaced?.text === 'ord') {
        v.dispatch({
          changes: { from: 1, to: 2, insert: '【word】' },
          selection: EditorSelection.cursor(2),
          annotations: addonEditOriginTag.of({
            origins: [{ addonId: 'pub.demo', opId: 'op-4', undo: 'atomic' }],
          }),
        })
      }
    })
    view.dispatch({ selection: { anchor: 1, head: 4 } })
    view.dispatch({ changes: { from: 1, to: 4, insert: '【' }, selection: { anchor: 2 }, userEvent: 'input.type' })
    await settleMicrotasks()
    // 组件产出 【word】 为终态：内置不得以快照旧原文 ord 回退重建
    expect(view.state.doc.toString()).toBe('w【word】\n')
  })
})

describe('#597 键入路径：选区包裹（单/多 range）', () => {
  it('单 range 键入 【 ：驱动 replaced 携带原文，微任务兜底重建 w【ord】且原文选中', async () => {
    const { drives, view } = setup('word\n')
    view.dispatch({ selection: { anchor: 1, head: 4 } })
    view.dispatch({
      changes: { from: 1, to: 4, insert: '【' },
      selection: { anchor: 2 },
      userEvent: 'input.type',
    })
    await settleMicrotasks()
    expect(drives).toEqual([
      {
        instanceId: 'main', userEvent: 'input.type', inputText: '【',
        replaced: { from: 1, to: 4, text: 'ord' },
      },
    ])
    expect(view.state.doc.toString()).toBe('w【ord】\n')
    const sel = view.state.selection
    expect(sel.ranges).toHaveLength(1)
    expect(view.state.doc.sliceString(sel.main.anchor, sel.main.head)).toBe('ord')
  })

  it('多 range 键入包裹：终态与选区覆盖文本 = 现行 filter 改写（逐字一致，端到端）', async () => {
    const text = 'x ord y zwei z'
    const ranges = [
      { from: 2, to: 5 },
      { from: 8, to: 12 },
    ]
    const entry = findSelectionWrapEntry('【')!
    expect(entry).not.toBeNull()
    // 对照基准：现行 filter 改写（planSelectionWrap 在原文档上直算）
    const plan = planSelectionWrap(text, ranges, entry)!
    expect(plan).not.toBeNull()
    const terminal = applySer(
      text,
      plan.changes.map((c) => ({ offset: c.from, length: c.to - c.from, text: c.insert })),
    )
    const covered = plan.selection.map((s) => terminal.slice(s.anchor, s.head))
    expect(covered).toEqual(['ord', 'zwei'])

    const { view } = setup(text)
    view.dispatch({
      selection: EditorSelection.create(
        ranges.map((r) => EditorSelection.range(r.from, r.to)),
        0,
      ),
    })
    // applyDefaultInsert 的多 range 键入形态：每 range 一条单字符替换、
    // 光标各落在插入字符后（第二段平移 = 首段净长差 1-3 = -2）
    view.dispatch({
      changes: [
        { from: 2, to: 5, insert: '【' },
        { from: 8, to: 12, insert: '【' },
      ],
      selection: EditorSelection.create(
        [EditorSelection.cursor(3), EditorSelection.cursor(7)],
        0,
      ),
      userEvent: 'input.type',
    })
    await settleMicrotasks()
    expect(view.state.doc.toString()).toBe(terminal)
    const sel = view.state.selection
    expect(sel.ranges.map((r) => view.state.doc.sliceString(r.anchor, r.head))).toEqual(covered)
  })

  it('多 range 混合纯空白段：空白段换回原文、选区只含非空段（与现行改写逐字一致）', async () => {
    const text = 'x ord y  z'
    const ranges = [
      { from: 2, to: 5 },
      { from: 7, to: 9 },
    ]
    const entry = findSelectionWrapEntry('【')!
    // 对照基准：现行 filter 改写跳过纯空白块——changes 与 selection 均
    // 不含空白段（该段选区消失是旧形态既有行为，不得顺手改）
    const plan = planSelectionWrap(text, ranges, entry)!
    expect(plan.selection).toHaveLength(1)
    const terminal = applySer(
      text,
      plan.changes.map((c) => ({ offset: c.from, length: c.to - c.from, text: c.insert })),
    )
    const covered = plan.selection.map((s) => terminal.slice(s.anchor, s.head))
    expect(covered).toEqual(['ord'])

    const { view } = setup(text)
    view.dispatch({
      selection: EditorSelection.create(
        ranges.map((r) => EditorSelection.range(r.from, r.to)),
        0,
      ),
    })
    // 多 range 键入形态：每 range 一条单字符替换，第二段平移 = 首段净长差 -2
    view.dispatch({
      changes: [
        { from: 2, to: 5, insert: '【' },
        { from: 7, to: 9, insert: '【' },
      ],
      selection: EditorSelection.create(
        [EditorSelection.cursor(3), EditorSelection.cursor(6)],
        0,
      ),
      userEvent: 'input.type',
    })
    await settleMicrotasks()
    expect(view.state.doc.toString()).toBe(terminal)
    const sel = view.state.selection
    expect(sel.ranges.map((r) => view.state.doc.sliceString(r.anchor, r.head))).toEqual(covered)
  })

  it('多 range 键入包裹出站单笔合并：open/原文/close 同段一笔 edit.request', async () => {
    const { sent, view } = setup('x ord y zwei z')
    useSegmentClock()
    view.dispatch({
      selection: EditorSelection.create(
        [EditorSelection.range(2, 5), EditorSelection.range(8, 12)],
        0,
      ),
    })
    view.dispatch({
      changes: [
        { from: 2, to: 5, insert: '【' },
        { from: 8, to: 12, insert: '【' },
      ],
      selection: EditorSelection.create(
        [EditorSelection.cursor(3), EditorSelection.cursor(7)],
        0,
      ),
      userEvent: 'input.type',
    })
    await vi.advanceTimersByTimeAsync(20)
    const reqs = editRequests(sent)
    expect(reqs).toHaveLength(1)
    // 单笔净变更 = 原始替换（原文→键入字符）与兜底重建（键入字符→
    // open+原文+close）的 ChangeSet 复合——SerChange 呈现为「替换」形态
    // （删原文插重建串），与现行 filter 改写的「纯插入」形态不同但文档
    // 应用结果逐字等价（SerChange 是替换语义序列）；撤销一次回到原文
    const entry = findSelectionWrapEntry('【')!
    const plan = planSelectionWrap('x ord y zwei z', [
      { from: 2, to: 5 },
      { from: 8, to: 12 },
    ], entry)!
    const expectedTerminal = applySer(
      'x ord y zwei z',
      plan.changes.map((c) => ({ offset: c.from, length: c.to - c.from, text: c.insert })),
    )
    expect(applySer('x ord y zwei z', reqs[0]!.changes)).toBe(expectedTerminal)
    expect(undoOnceOver(reqs, 'x ord y zwei z')).toBe('x ord y zwei z')
  })

  it('纯空白选区不接管：键入 【 保持普通替换语义（无兜底重建）', async () => {
    const { view } = setup('a   b\n')
    view.dispatch({ selection: { anchor: 1, head: 4 } })
    view.dispatch({
      changes: { from: 1, to: 4, insert: '【' },
      selection: { anchor: 2 },
      userEvent: 'input.type',
    })
    await settleMicrotasks()
    expect(view.state.doc.toString()).toBe('a【b\n')
    expect(view.state.selection.main.head).toBe(2)
  })
})

describe('中文弯引号键（#749 审查修复）：非空跳过让位行为链与多光标单笔出站', () => {
  it('“甲|” 直接键入 ” 先驱动同步行为链，无接管时兜底越过且零宿主写回', async () => {
    const { drives, docAtDrive, sent, view } = setup('“甲”')
    useSegmentClock()
    view.dispatch({ selection: { anchor: 2 } })
    view.dispatch({ changes: { from: 2, insert: '”' }, selection: { anchor: 3 }, userEvent: 'input.type' })
    await settleMicrotasks()
    expect(drives).toEqual([
      { instanceId: 'main', userEvent: 'input.type', inputText: '”', replaced: null },
    ])
    // M1 驱动时点为原始键入快照，兜底尚未撤回
    expect(docAtDrive).toEqual(['“甲””'])
    // M3 兜底撤回重复字符并越过原有闭引号
    expect(view.state.doc.toString()).toBe('“甲”')
    expect(view.state.selection.main.head).toBe(3)
    // 暂缓队列净抵消为空，flush 后严格零 edit.request 写回
    await vi.advanceTimersByTimeAsync(20)
    expect(editRequests(sent)).toHaveLength(0)
  })

  it('“甲|” 直接键入 ” 与 IME 定稿均驱动行为链一次；组件接管时内置跳过让位', async () => {
    // 直接键入：同步组件改写，内置跳过让位
    const typed = setup('“甲”', (input, view) => {
      if (input.inputText === '”') {
        view.dispatch({
          changes: { from: 2, to: 4, insert: '」' },
          selection: { anchor: 3 },
          annotations: addonEditOriginTag.of({
            origins: [{ addonId: 'pub.demo', opId: 'op-typed-skip', undo: 'atomic' }],
          }),
        })
      }
    })
    typed.view.dispatch({ selection: { anchor: 2 } })
    typed.view.dispatch({ changes: { from: 2, insert: '”' }, selection: { anchor: 3 }, userEvent: 'input.type' })
    await settleMicrotasks()
    expect(typed.drives).toHaveLength(1)
    expect(typed.drives[0]!.inputText).toBe('”')
    expect(typed.view.state.doc.toString()).toBe('“甲」')
    expect(typed.view.state.selection.main.head).toBe(3)

    // IME 定稿对照组：同位置同样驱动行为链一次且组件产出为终态
    const ime = setup('“甲”', (input, view) => {
      if (input.inputText === '”') {
        view.dispatch({
          changes: { from: 2, to: 4, insert: '」' },
          selection: { anchor: 3 },
          annotations: addonEditOriginTag.of({
            origins: [{ addonId: 'pub.demo', opId: 'op-ime-skip', undo: 'atomic' }],
          }),
        })
      }
    })
    ime.view.dispatch({ selection: { anchor: 2 } })
    ime.controller.handleHostMessage({ kind: 'sync.test.composition', phase: 'start', text: '' })
    ime.view.dispatch({ changes: { from: 2, insert: '”' }, selection: { anchor: 3 }, userEvent: 'input.type.compose' })
    ime.controller.handleHostMessage({ kind: 'sync.test.composition', phase: 'end', text: '”' })
    await settleMicrotasks()
    expect(ime.drives).toHaveLength(1)
    expect(ime.drives[0]!.inputText).toBe('”')
    expect(ime.view.state.doc.toString()).toBe('“甲」')
    expect(ime.view.state.selection.main.head).toBe(3)
    await new Promise(resolve => setTimeout(resolve, 0)) // 组合状态复位不能重复驱动
    expect(ime.drives).toHaveLength(1)
  })

  it('多光标甲|\\n\\n乙| 直接键入 ” 先驱动行为链、无接管单笔出站可一次撤销，有接管则让位', async () => {
    const plain = setup('甲\n\n乙')
    useSegmentClock()
    plain.view.dispatch({
      selection: EditorSelection.create([EditorSelection.cursor(1), EditorSelection.cursor(4)], 0),
    })
    plain.view.dispatch({
      changes: [
        { from: 1, insert: '”' },
        { from: 4, insert: '”' },
      ],
      selection: EditorSelection.create([EditorSelection.cursor(2), EditorSelection.cursor(6)], 0),
      userEvent: 'input.type',
    })
    await settleMicrotasks()
    expect(plain.drives).toHaveLength(1)
    expect(plain.docAtDrive).toEqual(['甲”\n\n乙”'])
    expect(plain.view.state.doc.toString()).toBe('甲“”\n\n乙“”')
    await vi.advanceTimersByTimeAsync(20)
    const reqs = editRequests(plain.sent)
    expect(reqs).toHaveLength(1)
    expect(undoOnceOver(reqs, '甲\n\n乙')).toBe('甲\n\n乙')

    const yielded = setup('甲\n\n乙', (_input, view) => {
      view.dispatch({
        changes: { from: 1, to: 2, insert: '「」' },
        annotations: addonEditOriginTag.of({
          origins: [{ addonId: 'pub.demo', opId: 'op-multi-yield', undo: 'atomic' }],
        }),
      })
    })
    yielded.view.dispatch({
      selection: EditorSelection.create([EditorSelection.cursor(1), EditorSelection.cursor(4)], 0),
    })
    yielded.view.dispatch({
      changes: [
        { from: 1, insert: '”' },
        { from: 4, insert: '”' },
      ],
      selection: EditorSelection.create([EditorSelection.cursor(2), EditorSelection.cursor(6)], 0),
      userEvent: 'input.type',
    })
    await settleMicrotasks()
    expect(yielded.view.state.doc.toString()).toBe('甲「」\n\n乙”')
  })
})
