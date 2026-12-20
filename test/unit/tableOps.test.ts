// @vitest-environment jsdom
// 表格键盘导航与增删行列的 webview 链路契约（工单 #13）。
//
// 核心断言（用户可观察行为，非实现复述）：
// - Tab/Shift+Tab：表格行内移动单元格光标（keydown 直驱 keymap 链路）；
//   纯选区事务——零写回、零编辑历史、文本逐字节不变
// - 非表格上下文表格处理器返回 false、自身不改文本：Live 正文内的 Tab
//   由 #120 通用行缩进（indentEditing，装配在本扩展之后）接手消费；
//   表格边界放行同样不缩进表格行（见 indentEditing.test.ts）
// - IME 组合进行中不劫持 Tab（组合态键导航拒绝）
// - 增删行列：视图命令 → CM6 事务 → edit.request（一笔）→ 宿主权威文档
//   → 保存回读（getText）逐字一致；撤销一次回原
// - 表头/分隔行语义：删表头 = 数据行升格；分隔行拒绝删除；表头上插行
//   落到分隔行后
// - 增删后装饰的源映射正确：增量装饰与全量重建对拍一致（RangeSet.eq）
// - 阅读模式只读：表格命令零写回
import { describe, it, expect, vi } from 'vitest'
import { EditorSelection, EditorState, RangeSet } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import type { DecorationSet } from '@codemirror/view'
import { buildLivePreviewDecorations, liveDecorationsField, LIVE_CLASS_NAMES } from '../../src/webview/liveDecorations'
import { createTableControls } from '../../src/webview/tableControls'
import { selectTableRegion, tableRegionField } from '../../src/webview/tableRegionSelection'
import { tableBoundaryField } from '../../src/webview/tableBoundary'
import {
  editableGridCellAt,
  tableEditing,
  tableTabForward,
  tableTabBackward,
  runTableEdit,
  runTableEditAt,
  runTableRowMove,
  runTableColumnMove,
  tableRowsAt,
} from '../../src/webview/tableEditing'
import { WebviewSyncController, type VsCodeBridge } from '../../src/webview/syncController'
import { mountTestController } from './mountTestController'
import { DocumentSession, type HostDocumentPort } from '../../src/host/documentSession'
import type { HostToWebview, SerChange, WebviewToHost } from '../../src/shared/protocol'

if (typeof Range !== 'undefined' && Range.prototype.getClientRects === undefined) {
  ;(Range.prototype as unknown as { getClientRects(): DOMRectList }).getClientRects =
    () => [] as unknown as DOMRectList
  ;(Range.prototype as unknown as { getBoundingClientRect(): DOMRect }).getBoundingClientRect =
    () => new DOMRect(0, 0, 0, 0)
}

const DOC_URI = 'file:///d%3A/notes/table13.md'

const TABLE_DOC = [
  '前导段落。',
  '',
  '| 名字 | 数量 |',
  '| --- | :---: |',
  '| 苹果 | 3 |',
  '| `x|y` | 4 |',
  '',
  '结尾段落。',
  '',
].join('\n')

const QUOTE_TABLE_DOC = [
  '前导段落。',
  '',
  '> | a | b | c |',
  '> | --- | --- | --- |',
  '> | 1 | 2 | 3 |',
  '> | 4 | 5 | 6 |',
  '',
  '结尾段落。',
  '',
].join('\n')

/** 光标端点落在 "> " 前缀闭区间 [line.from, line.from+2] 即触发前缀显形
 *  （与 liveDecorations 的端点触及语义同口径）。 */
function headInQuotePrefix(view: EditorView, pos: number): boolean {
  const line = view.state.doc.lineAt(pos)
  return line.text.startsWith('> ') && pos >= line.from && pos <= line.from + 2
}

interface DecoItem {
  from: number
  to: number
  cls?: string
}

function collect(set: DecorationSet): DecoItem[] {
  const out: DecoItem[] = []
  set.between(0, Infinity, (from, to, value) => {
    const spec = value.spec as { class?: string; widget?: unknown }
    if (spec['class'] !== undefined) {
      out.push({ from, to, cls: spec['class'] })
    } else if (spec.widget !== undefined) {
      out.push({ from, to, cls: '__widget__' })
    } else {
      out.push({ from, to })
    }
  })
  return out
}

function cellTexts(set: DecorationSet, doc: string): string[] {
  return collect(set)
    .filter((i) => i.cls?.split(' ').includes(LIVE_CLASS_NAMES.tableCell))
    .map((i) => (i.to > i.from ? doc.slice(i.from, i.to) : ''))
}

// ---- Tab 导航（keymap 链路） ----

function makeEditView(doc: string, anchor: number): EditorView {
  const parent = document.createElement('div')
  document.body.appendChild(parent)
  return new EditorView({
    parent,
    state: EditorState.create({
      doc,
      // 多光标用例需显式开启（真实装配未提供多光标创建入口，导航语义
      // 仍按多 range 全有或全无处理）
      extensions: [liveDecorationsField, tableEditing, EditorState.allowMultipleSelections.of(true)],
      selection: EditorSelection.single(anchor),
    }),
  })
}

const tabKeydown = (view: EditorView, shift = false): void => {
  view.contentDOM.dispatchEvent(
    new KeyboardEvent('keydown', { key: 'Tab', shiftKey: shift, bubbles: true, cancelable: true }),
  )
}

describe('引用内列表表格的结构编辑', () => {
  // 数据行多一格缩进，验证光标按正文而非整行的偏移跟随。
  const source = '> - | a | b |\n>   | --- | ---: |\n>    | 111 | 2 |'

  function expectListTable(view: EditorView, expected: string, caret: number) {
    expect(view.state.doc.toString()).toBe(expected)
    const tree = view.state.field(liveDecorationsField).tree
    const table = tree.topNode.getChild('Blockquote')?.getChild('BulletList')?.getChild('ListItem')?.getChild('Table')
    expect(table?.to).toBe(expected.length)
    expect(table?.getChildren('TableRow')).toHaveLength(expected.split('\n').length - 2)
    expect(view.state.selection.main.head).toBe(caret)
  }

  it.each(['111', 'b'])('数据行拖到表头，列表标记留在首行，光标跟随 %s', (value) => {
    const view = makeEditView(source, source.indexOf(value) + 1)
    try {
      expect(runTableRowMove(view, source.indexOf('111'), 0)).toBe(true)
      const expected = '> - | 111 | 2 |\n>   | --- | ---: |\n>    | a | b |'
      expectListTable(view, expected, expected.indexOf(value) + 1)
    } finally {
      view.destroy()
    }
  })

  it('菜单删表头后保留列表标记，光标落在升格行的同列', () => {
    const view = makeEditView(source, source.indexOf('111'))
    try {
      expect(runTableEditAt(view, source.indexOf('b'), 'deleteRow')).toBe(true)
      const expected = '> - | 111 | 2 |\n>   | --- | ---: |'
      expectListTable(view, expected, expected.indexOf('2'))
    } finally {
      view.destroy()
    }
  })

  it('格区删表头后光标落在升格行首格，不进入列表前缀', () => {
    const view = makeEditView(source, source.indexOf('a'))
    try {
      selectTableRegion(view, { tableFrom: 0, rowFrom: 0, rowTo: 0, columnFrom: 0, columnTo: 1 })
      view.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true }))
      const expected = '> - | 111 | 2 |\n>   | --- | ---: |'
      expectListTable(view, expected, expected.indexOf('111'))
    } finally {
      view.destroy()
    }
  })

  it.each(['b', 'b\\'])('格区删首列，单列表保留末格 %s 和列表层级，光标落在剩余格', (value) => {
    const doc = '> - a | ' + value + '\n>   --- | ---:\n>    1 | 2'
    const view = makeEditView(doc, doc.indexOf('a'))
    try {
      selectTableRegion(view, { tableFrom: 0, rowFrom: 0, rowTo: 1, columnFrom: 0, columnTo: 0 })
      view.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true, cancelable: true }))
      const expected = (value === 'b' ? '> - | b|' : '> - | b\\ |') + '\n>   | ---:|\n>    | 2|'
      expectListTable(view, expected, expected.indexOf('b'))
    } finally {
      view.destroy()
    }
  })

  it.each([
    ['1', '> - | b\\ |\n>   | ---:|\n>    | 2\\ |', '2'],
    ['2', '> - |a |\n>   |:--- |\n>    |1 |', '1'],
  ])('菜单删 %s 所在列，单列表保留对齐、格值与列表层级', (target, expected, value) => {
    const doc = '> - a | b\\\n>   :--- | ---:\n>    1 | 2\\'
    const view = makeEditView(doc, doc.indexOf('a'))
    try {
      expect(runTableEditAt(view, doc.indexOf(target), 'deleteColumn')).toBe(true)
      expectListTable(view, expected, expected.indexOf(value))
    } finally {
      view.destroy()
    }
  })

  it('菜单删列时，无边界空白行也保留一个可编辑格', () => {
    const doc = '> - a | b\n>   --- | ---\n>    | | '
    const view = makeEditView(doc, doc.indexOf('a'))
    try {
      expect(editableGridCellAt(view.state, doc.lastIndexOf('|'))?.cells).toHaveLength(2)
      expect(runTableEditAt(view, doc.indexOf('a'), 'deleteColumn')).toBe(true)
      const expected = '> - | b|\n>   | ---|\n>    | |'
      expect(editableGridCellAt(view.state, expected.lastIndexOf('|'))?.cells).toHaveLength(1)
      expectListTable(view, expected, expected.indexOf('b'))
    } finally {
      view.destroy()
    }
  })
})

describe('格区状态退出', () => {
  it('程序化定位到表外时取消旧区域，复制和删除不再指向旧表格', () => {
    const view = makeEditView(TABLE_DOC, TABLE_DOC.indexOf('苹果'))
    selectTableRegion(view, { tableFrom: TABLE_DOC.indexOf('| 名字'), rowFrom: 1,
      rowTo: 2, columnFrom: 0, columnTo: 1 })
    expect(view.state.field(tableRegionField)).not.toBeNull()
    view.dispatch({ selection: EditorSelection.single(TABLE_DOC.indexOf('结尾段落')) })
    expect(view.state.field(tableRegionField)).toBeNull()
    expect(view.state.doc.toString()).toBe(TABLE_DOC)
    view.destroy()
  })
  it('右键/大纲菜单夺焦不清蒙版（#186 关键 bug 1）；真实外部失焦照常清除', async () => {
    const view = makeEditView(TABLE_DOC, TABLE_DOC.indexOf('苹果'))
    selectTableRegion(view, { tableFrom: TABLE_DOC.indexOf('| 名字'), rowFrom: 1,
      rowTo: 2, columnFrom: 0, columnTo: 1 })
    expect(view.state.field(tableRegionField)).not.toBeNull()
    const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0))
    // 菜单夺焦：focusout 的 relatedTarget 是菜单容器（focusMenuDom 聚焦
    // body 下的 .vsidian-context-menu）——此前 onBlur 直接清蒙版，用户
    // 看到「选中单元格后右键失焦选区」；豁免后菜单操作期间蒙版保持
    const menu = document.createElement('div')
    menu.className = 'vsidian-context-menu'
    document.body.appendChild(menu)
    view.dom.dispatchEvent(new FocusEvent('focusout', { relatedTarget: menu, bubbles: true }))
    await settle()
    expect(view.state.field(tableRegionField)).not.toBeNull()
    // 真实外部失焦（焦点移出编辑器且不在菜单内）：蒙版照常清除
    const outside = document.createElement('div')
    document.body.appendChild(outside)
    view.dom.dispatchEvent(new FocusEvent('focusout', { relatedTarget: outside, bubbles: true }))
    await settle()
    expect(view.state.field(tableRegionField)).toBeNull()
    menu.remove()
    outside.remove()
    view.destroy()
  })
  it('阅读与实时预览切换清除矩形格区', async () => {
    const linked = await setupLinked(TABLE_DOC)
    const view = linked.controller.getView()!
    selectTableRegion(view, { tableFrom: TABLE_DOC.indexOf('| 名字'), rowFrom: 1,
      rowTo: 2, columnFrom: 0, columnTo: 1 })
    linked.controller.handleHostMessage({ kind: 'view.mode.set', mode: 'reading' })
    expect(view.state.field(tableRegionField)).toBeNull()
    linked.controller.handleHostMessage({ kind: 'view.mode.set', mode: 'live' })
    expect(view.state.field(tableRegionField)).toBeNull()
  })
  it('主动定位到旧矩形内部也取消区域，避免后续复制删除误指旧范围', async () => {
    const linked = await setupLinked(TABLE_DOC)
    const view = linked.controller.getView()!
    selectTableRegion(view, { tableFrom: TABLE_DOC.indexOf('| 名字'), rowFrom: 1,
      rowTo: 2, columnFrom: 0, columnTo: 1 })
    linked.controller.handleHostMessage({ kind: 'view.locate', offset: TABLE_DOC.indexOf('苹果') + 1 })
    expect(view.state.field(tableRegionField)).toBeNull()
  })
})

describe('表格 Tab/Shift+Tab 导航', () => {
  it('Tab：单元格内 → 下一单元格内容首（keydown 直驱，文本零变化）', () => {
    const view = makeEditView(TABLE_DOC, TABLE_DOC.indexOf('苹果') + 1)
    tabKeydown(view)
    expect(view.state.selection.main.from).toBe(TABLE_DOC.indexOf('| 3 |') + 2)
    expect(view.state.doc.toString()).toBe(TABLE_DOC)
    view.destroy()
  })

  it('Tab：行末单元格 → 下一表格行首格', () => {
    const view = makeEditView(TABLE_DOC, TABLE_DOC.indexOf('3') + 1)
    tabKeydown(view)
    expect(view.state.selection.main.from).toBe(TABLE_DOC.indexOf('| `x|y` |') + 2)
    view.destroy()
  })

  it('Shift+Tab：单元格内 → 上一单元格内容尾', () => {
    const view = makeEditView(TABLE_DOC, TABLE_DOC.indexOf('4') + 1)
    tabKeydown(view, true)
    expect(view.state.selection.main.from).toBe(TABLE_DOC.indexOf('`x|y`') + 5)
    expect(view.state.doc.toString()).toBe(TABLE_DOC)
    view.destroy()
  })

  it('表头末格 Tab：跳过隐藏分隔行直达首个数据行首格（网格导航不显形分隔行）', () => {
    const view = makeEditView(TABLE_DOC, TABLE_DOC.indexOf('数量') + 2)
    expect(tableTabForward(view)).toBe(true)
    expect(view.state.selection.main.from).toBe(TABLE_DOC.indexOf('| 苹果 |') + 2)
    expect(view.state.doc.toString()).toBe(TABLE_DOC)
    view.destroy()
  })

  it('首个数据行首格 Shift+Tab：跳过隐藏分隔行回表头末格内容尾', () => {
    const view = makeEditView(TABLE_DOC, TABLE_DOC.indexOf('苹果') + 1)
    expect(tableTabBackward(view)).toBe(true)
    expect(view.state.selection.main.from).toBe(TABLE_DOC.indexOf('数量') + 2)
    expect(view.state.doc.toString()).toBe(TABLE_DOC)
    view.destroy()
  })

  it('表头首格 Shift+Tab 与末行末格 Tab：表格处理器返回 false 放行（本视图未装通用缩进，文本不变）', () => {
    const first = makeEditView(TABLE_DOC, TABLE_DOC.indexOf('名字') + 1)
    expect(tableTabBackward(first)).toBe(false)
    tabKeydown(first, true)
    expect(first.state.doc.toString()).toBe(TABLE_DOC)
    first.destroy()

    const last = makeEditView(TABLE_DOC, TABLE_DOC.indexOf('4') + 1)
    expect(tableTabForward(last)).toBe(false)
    last.destroy()
  })

  it('非表格上下文：表格处理器返回 false 且自身零改（接手方为 #120 通用行缩进，见 indentEditing.test.ts）', () => {
    const view = makeEditView(TABLE_DOC, TABLE_DOC.indexOf('前导段落') + 2)
    expect(tableTabForward(view)).toBe(false)
    expect(tableTabBackward(view)).toBe(false)
    expect(view.state.doc.toString()).toBe(TABLE_DOC)
    view.destroy()
  })

  it('导航是纯选区事务：零出站消息、零编辑历史语义（不产生 edit.request）', async () => {
    const linked = await setupLinked(TABLE_DOC)
    const view = linked.controller.getView()!
    view.dispatch({ selection: EditorSelection.single(TABLE_DOC.indexOf('苹果') + 1) })
    const sentBefore = linked.hostSent.length
    expect(tableTabForward(view)).toBe(true)
    await settle()
    expect(view.state.selection.main.from).toBe(TABLE_DOC.indexOf('| 3 |') + 2)
    expect(linked.hostSent.length).toBe(sentBefore) // 无任何新出站消息
    expect(linked.doc.getText()).toBe(TABLE_DOC)
  })

  it('多光标：全部 range 命中表格单元格才整体移动', () => {
    const view = makeEditView(TABLE_DOC, 0)
    const a = TABLE_DOC.indexOf('苹果') + 1
    const b = TABLE_DOC.indexOf('`x|y`') + 2
    view.dispatch({ selection: EditorSelection.create([EditorSelection.range(a, a), EditorSelection.range(b, b)]) })
    expect(tableTabForward(view)).toBe(true)
    const froms = view.state.selection.ranges.map((r) => r.from)
    expect(froms).toContain(TABLE_DOC.indexOf('| 3 |') + 2)
    expect(froms).toContain(TABLE_DOC.indexOf('| 4 |') + 2)
    view.destroy()
  })

  it('多光标任一 range 在表格外 → 整体返回 false（与 | 键口径一致）', () => {
    const view = makeEditView(TABLE_DOC, 0)
    const a = TABLE_DOC.indexOf('苹果') + 1
    const outside = TABLE_DOC.indexOf('结尾段落')
    view.dispatch({ selection: EditorSelection.create([EditorSelection.range(a, a), EditorSelection.range(outside, outside)]) })
    expect(tableTabForward(view)).toBe(false)
    view.destroy()
  })

  it('选区（非空 range）不作单元格导航，交默认行为', () => {
    const view = makeEditView(TABLE_DOC, 0)
    const a = TABLE_DOC.indexOf('苹')
    view.dispatch({ selection: EditorSelection.range(a, a + 2) })
    expect(tableTabForward(view)).toBe(false)
    view.destroy()
  })

  it('IME 组合进行中不劫持 Tab（组合态导航拒绝）', () => {
    const view = makeEditView(TABLE_DOC, TABLE_DOC.indexOf('苹果') + 1)
    view.contentDOM.dispatchEvent(new CompositionEvent('compositionstart'))
    expect(tableTabForward(view)).toBe(false)
    expect(tableTabBackward(view)).toBe(false)
    view.contentDOM.dispatchEvent(new CompositionEvent('compositionend'))
    view.destroy()
  })
})

// ---- 增删行列（命令 → 出站 → 权威文档） ----

class FakeDoc implements HostDocumentPort {
  content: string
  ver: number
  applyCalls: SerChange[][] = []
  holdApply = false
  private undoStack: { changes: SerChange[]; before: string }[] = []
  private listener: ((changes: SerChange[], version: number) => void) | undefined

  constructor(text: string) {
    this.content = text
    this.ver = 1
  }

  get version(): number {
    return this.ver
  }

  getText(): string {
    return this.content
  }

  onDocChanged(cb: (changes: SerChange[], version: number) => void): void {
    this.listener = cb
  }

  async applyChanges(changes: SerChange[]): Promise<boolean> {
    this.applyCalls.push(changes)
    if (this.holdApply) {
      await new Promise<void>(() => undefined)
      return false
    }
    this.undoStack.push({ changes, before: this.content })
    this.content = applyToText(this.content, changes)
    this.ver++
    this.listener?.(changes, this.ver)
    return true
  }

  async undo(): Promise<boolean> {
    const top = this.undoStack.pop()
    if (!top) {
      return false
    }
    const inverse: SerChange[] = top.changes.map((c) => ({
      offset: c.offset,
      length: c.text.length,
      text: top.before.slice(c.offset, c.offset + c.length),
    }))
    this.content = top.before
    this.ver++
    this.listener?.(inverse, this.ver)
    return true
  }

  async redo(): Promise<boolean> {
    return false
  }
}

function applyToText(text: string, changes: SerChange[]): string {
  const sorted = [...changes].sort((a, b) => a.offset - b.offset)
  let out = text
  let shift = 0
  for (const c of sorted) {
    out = out.slice(0, c.offset + shift) + c.text + out.slice(c.offset + shift + c.length)
    shift += c.text.length - c.length
  }
  return out
}

interface LinkedPanel {
  controller: WebviewSyncController
  session: DocumentSession
  doc: FakeDoc
  hostSent: WebviewToHost[]
  sessionId: string
}

async function setupLinked(text: string): Promise<LinkedPanel> {
  const doc = new FakeDoc(text)
  const session = new DocumentSession(doc, { docUri: DOC_URI })
  doc.onDocChanged((changes, version) => session.handleDocChanged(changes, version))
  const hostSent: WebviewToHost[] = []
  let sessionId = ''
  const bridge: VsCodeBridge = {
    postMessage: (m) => {
      const msg = m as WebviewToHost
      hostSent.push(msg)
      if (sessionId) {
        void session.handleWebviewMessage(msg, sessionId)
      }
    },
    getState: () => undefined,
    setState: () => undefined,
  }
  const controller = new WebviewSyncController(bridge)
  sessionId = session.attachPanel({
    send: (m: HostToWebview) => controller.handleHostMessage(m),
  })
  mountTestController(controller, document.createElement('div'))
  await settle()
  return { controller, session, doc, hostSent, sessionId }
}

const settle = async (): Promise<void> => {
  for (let i = 0; i < 10; i++) {
    await new Promise((r) => setTimeout(r, 5))
  }
}

describe('表格点阵与悬停控件', () => {
  it('首次绘制与格内键入都将边沿按钮作为完整批次挂载', async () => {
    const view = makeEditView(TABLE_DOC, TABLE_DOC.indexOf('苹果') + 1)
    const layer = view.dom.querySelector('.vsidian-table-controls')!
    const records: MutationRecord[] = []
    const observer = new MutationObserver(entries => records.push(...entries))
    observer.observe(layer, { childList: true })
    const addedCounts = () => [...records.splice(0), ...observer.takeRecords()]
      .filter(record => record.addedNodes.length > 0)
      .map(record => record.addedNodes.length)
    try {
      // 三行、两列、两个新增入口；同一个 DOM 提交中完整可用。
      await Promise.resolve()
      expect(addedCounts()).toEqual([7])
      const at = view.state.selection.main.head
      view.dispatch({ changes: { from: at, insert: 'x' }, selection: { anchor: at + 1 }, userEvent: 'input.type' })
      await Promise.resolve()
      expect(view.state.doc.toString()).toContain('苹x果')
      expect(addedCounts()).toEqual([7])
      expect(layer.children).toHaveLength(7)
    } finally {
      observer.disconnect()
      view.destroy()
    }
  })

  it('新增带重建按当前边界恢复悬停，边界移开或指针离开后保持隐藏（#446 条目 13）', async () => {
    let right = 100
    const geometry = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return this.classList.contains('vsidian-table-grid-row')
        ? new DOMRect(0, 0, right, 90) : new DOMRect(0, 0, 0, 0)
    })
    const view = makeEditView(TABLE_DOC, 0)
    try {
      await Promise.resolve()
      const row = view.contentDOM.querySelector<HTMLElement>('.vsidian-table-grid-row')!
      row.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: 98, clientY: 30 }))
      const columnVisible = () => view.dom.querySelector('.vsidian-table-insert-column')!
        .classList.contains('vsidian-table-control-hover')
      expect(columnVisible()).toBe(true)
      view.dispatch({ selection: EditorSelection.single(TABLE_DOC.indexOf('苹果')) })
      await Promise.resolve()
      expect(columnVisible()).toBe(true)

      right = 200
      view.dispatch({ selection: EditorSelection.single(TABLE_DOC.indexOf('苹果') + 1) })
      await Promise.resolve()
      expect(columnVisible()).toBe(false)

      const band = view.dom.querySelector('.vsidian-table-insert-column')!
      band.dispatchEvent(new MouseEvent('pointermove', { bubbles: true, clientX: 206, clientY: 30 }))
      view.dispatch({ selection: EditorSelection.single(TABLE_DOC.indexOf('苹果') + 2) })
      await Promise.resolve()
      expect(columnVisible()).toBe(true)

      view.dom.querySelector('.vsidian-table-controls')!.dispatchEvent(
        new MouseEvent('pointerleave', { relatedTarget: document.body }))
      view.dispatch({ selection: EditorSelection.single(0) })
      await Promise.resolve()
      expect(columnVisible()).toBe(false)
      expect(view.state.doc.toString()).toBe(TABLE_DOC)
    } finally {
      view.destroy()
      geometry.mockRestore()
    }
  })

  it('只给安全网格的可见内容行提供抓手、选列与新增入口；状态反馈零写回', async () => {
    const view = makeEditView(TABLE_DOC, 0)
    await Promise.resolve()
    const grips = view.dom.querySelectorAll<HTMLButtonElement>('.vsidian-table-row-handle')
    const columns = view.dom.querySelectorAll<HTMLButtonElement>('.vsidian-table-column-handle')
    expect(grips).toHaveLength(3)
    expect(columns).toHaveLength(2)
    expect(view.dom.querySelectorAll('.vsidian-table-insert-row')).toHaveLength(1)
    expect(view.dom.querySelectorAll('.vsidian-table-insert-column')).toHaveLength(1)
    const hovered = view.contentDOM.querySelector<HTMLElement>('.vsidian-table-grid-row')!
    hovered.dispatchEvent(new MouseEvent('pointermove', { bubbles: true }))
    expect(grips[0]!.classList.contains('vsidian-table-control-hover')).toBe(true)
    expect(view.dom.querySelector('.vsidian-table-insert-column')?.classList.contains('vsidian-table-control-hover')).toBe(true)
    grips[1]!.click()
    expect(view.dom.querySelectorAll('.vsidian-table-row-selected')).toHaveLength(1)
    columns[0]!.click()
    expect(view.dom.querySelectorAll('.vsidian-table-column-selected')).toHaveLength(3)
    expect(view.state.doc.toString()).toBe(TABLE_DOC)
    view.dispatch({ selection: EditorSelection.single(TABLE_DOC.indexOf('苹果') + 1) })
    await Promise.resolve()
    expect(view.contentDOM.querySelectorAll('.vsidian-table-grid-row')).toHaveLength(3)
    expect(view.dom.querySelectorAll('.vsidian-table-row-handle')).toHaveLength(3)
    view.destroy()

    const unsafe = '| a | b |\n| --- | --- |\n| one |\n'
    const fallback = makeEditView(unsafe, unsafe.length)
    await Promise.resolve()
    expect(fallback.dom.querySelectorAll('.vsidian-table-row-handle')).toHaveLength(0)
    fallback.destroy()
  })

  it('长表滚动复用行结构，控件不按可见行数重复扫描整表', async () => {
    const doc = ['| a | b |', '| --- | --- |', ...Array.from({ length: 1000 }, (_, i) => `| ${i} | x |`), ''].join('\n')
    let scans = 0
    let rowIndexReads = 0
    const controls = createTableControls({
      tableRowsAt: (state, pos, tree) => {
        scans++
        const rows = tableRowsAt(state, pos, tree)
        return rows && new Proxy(rows, {
          get(target, key, receiver) {
            if (typeof key === 'string' && /^\d+$/.test(key)) rowIndexReads++
            return Reflect.get(target, key, receiver)
          },
        })
      },
      runTableEditAt: () => false,
      runTableRowMove: () => false,
      runTableColumnMove: () => false,
    })
    const view = new EditorView({
      parent: document.body.appendChild(document.createElement('div')),
      state: EditorState.create({ doc, extensions: [liveDecorationsField, controls], selection: EditorSelection.single(doc.length) }),
    })
    await Promise.resolve()
    expect(scans).toBe(1)
    const first = scans
    const firstReads = rowIndexReads
    // 红态每个可见行 slice 千行表，首轮实测 36073 次索引读取；二分定位
    // 后只随可见行数与 log(总行数) 增长。
    expect(firstReads).toBeLessThan(500)
    for (let i = 0; i < 4; i++) {
      view.scrollDOM.dispatchEvent(new Event('scroll'))
      await Promise.resolve()
    }
    expect(scans - first).toBe(0)
    expect(rowIndexReads - firstReads).toBeLessThan(2000)
    view.destroy()
  })

  it('底部与右侧入口复用结构命令并经宿主权威文档落盘', async () => {
    const linked = await setupLinked(TABLE_DOC)
    const view = linked.controller.getView()!
    const oldAddRow = view.dom.querySelector<HTMLButtonElement>('.vsidian-table-insert-row')!
    oldAddRow.click()
    await settle()
    expect(linked.doc.getText()).toContain('| `x|y` | 4 |\n| | |')
    expect(linked.doc.applyCalls).toHaveLength(1)
    oldAddRow.click() // 视口/文档更新后旧 DOM 控件已回收，不能再次写回
    await settle()
    expect(linked.doc.applyCalls).toHaveLength(1)
    view.dom.querySelector<HTMLButtonElement>('.vsidian-table-insert-column')!.click()
    await settle()
    expect(linked.doc.getText()).toContain('| 名字 | 数量 | |')
    expect(linked.doc.getText()).toContain('| --- | :---: | --- |')
    expect(linked.doc.applyCalls).toHaveLength(2)
  })

  it('拖末行至表头只发一次文本事务，可一次撤销；IME 中拒绝拖动', async () => {
    const linked = await setupLinked(TABLE_DOC)
    const view = linked.controller.getView()!
    expect(runTableRowMove(view, TABLE_DOC.indexOf('`x|y`'), 0)).toBe(true)
    await settle()
    expect(linked.doc.getText()).toContain('| `x|y` | 4 |\n| --- | :---: |\n| 名字 | 数量 |')
    expect(linked.doc.applyCalls).toHaveLength(1)
    await linked.doc.undo()
    await settle()
    expect(linked.doc.getText()).toBe(TABLE_DOC)

    view.contentDOM.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
    expect(runTableRowMove(view, TABLE_DOC.indexOf('`x|y`'), 0)).toBe(false)
    view.contentDOM.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))
    await new Promise(resolve => setTimeout(resolve, 0)) // 组合状态下一拍复位
    expect(linked.doc.getText()).toBe(TABLE_DOC)
  })

  it('引用表拖拽交换列后光标跟随原格内容，不落入引用前缀区（#296 六轮）', () => {
    const view = makeEditView(QUOTE_TABLE_DOC, QUOTE_TABLE_DOC.indexOf('1') + 1)
    // slot=2：列 0 拖到列 1 右半（交换列 0、1）；slot=1 是插回原位（无操作）
    expect(runTableColumnMove(view, QUOTE_TABLE_DOC.indexOf('> | a'), 0, 2)).toBe(true)
    const head = view.state.selection.main.head
    // 新行 "> | 2 | 1 | 3 |"：原 "1" 内容已随列交换到第二格
    const movedOne = view.state.doc.toString().indexOf('1')
    expect(head).toBe(movedOne + 1)
    expect(headInQuotePrefix(view, head)).toBe(false)
    view.destroy()
  })

  it('引用表拖拽移动行后光标跟随原行内容，不落入引用前缀区（#296 六轮）', () => {
    const view = makeEditView(QUOTE_TABLE_DOC, QUOTE_TABLE_DOC.indexOf('1') + 1)
    expect(runTableRowMove(view, QUOTE_TABLE_DOC.indexOf('1'), 0)).toBe(true)
    const head = view.state.selection.main.head
    // 该行成为表头后，光标仍在 "1" 之后
    const movedOne = view.state.doc.toString().indexOf('1')
    expect(head).toBe(movedOne + 1)
    expect(headInQuotePrefix(view, head)).toBe(false)
    view.destroy()
  })

  it('引用表拖拽交换列后撤销，光标不落入引用前缀区（#296 六轮）', async () => {
    const linked = await setupLinked(QUOTE_TABLE_DOC)
    const view = linked.controller.getView()!
    view.dispatch({ selection: { anchor: QUOTE_TABLE_DOC.indexOf('1') + 1 } })
    expect(runTableColumnMove(view, QUOTE_TABLE_DOC.indexOf('> | a'), 0, 2)).toBe(true)
    await settle()
    await linked.doc.undo()
    await settle()
    expect(linked.doc.getText()).toBe(QUOTE_TABLE_DOC)
    expect(headInQuotePrefix(view, view.state.selection.main.head)).toBe(false)
  })

  // ---- 审查轮（review-loops 第二次，2026-10-02）：六轮修复的缺陷补正 ----

  const QUOTE_TABLE_RAGGED = [
    '前文',
    '',
    '> | a | 乙乙乙乙 |',
    '> | --- | --- |',
    '> | 1111111 | 2 |',
    '> | 短 | 行 |',
    '',
    '后文',
    '',
  ].join('\n')

  it('不等长行移动后光标精确跟随原内容（行首按置换后文本累计，审查轮 P1）', () => {
    // 光标在最长行（17 字）的 "1111111" 后，该行下移到末尾——前方槽位
    // 装入更短文本，后续行起点左移；修复前用旧目标行 lineFrom 加偏移，
    // 光标跨格漂移（探针实证偏 6-8 字符）
    const one = QUOTE_TABLE_RAGGED.indexOf('1111111')
    const oldLineFrom = QUOTE_TABLE_RAGGED.indexOf('> | 1111111')
    const view = makeEditView(QUOTE_TABLE_RAGGED, one + 7)
    expect(runTableRowMove(view, one, 3)).toBe(true)
    const head = view.state.selection.main.head
    const newLineFrom = view.state.doc.lineAt(view.state.doc.toString().indexOf('1111111')).from
    // 精确断言：行内偏移保留（"1111111" 后 = 新行首 + 原行内偏移）
    expect(head).toBe(newLineFrom + (one + 7 - oldLineFrom))
    expect(headInQuotePrefix(view, head)).toBe(false)
    view.destroy()
  })

  it('不等长行行尾光标下移后落新行尾，不落前缀区（审查轮 P1 极端位）', () => {
    const lineFrom = QUOTE_TABLE_RAGGED.indexOf('> | 1111111')
    const lineTo = lineFrom + 17
    const view = makeEditView(QUOTE_TABLE_RAGGED, lineTo)
    expect(runTableRowMove(view, QUOTE_TABLE_RAGGED.indexOf('1111111'), 3)).toBe(true)
    const head = view.state.selection.main.head
    expect(headInQuotePrefix(view, head)).toBe(false)
    const movedOne = view.state.doc.toString().indexOf('1111111')
    const newLine = view.state.doc.lineAt(movedOne)
    expect(head).toBe(newLine.to)
    view.destroy()
  })

  it('多光标下场 undo 不坍缩为单光标（审查轮 P2）', async () => {
    const linked = await setupLinked(QUOTE_TABLE_DOC)
    const view = linked.controller.getView()!
    const inTable = QUOTE_TABLE_DOC.indexOf('1') + 1
    const outside = QUOTE_TABLE_DOC.indexOf('结尾段落')
    view.dispatch({ selection: EditorSelection.create(
      [EditorSelection.cursor(inTable), EditorSelection.cursor(outside)], 0) })
    expect(runTableColumnMove(view, QUOTE_TABLE_DOC.indexOf('> | a'), 0, 2)).toBe(true)
    await settle()
    expect(view.state.selection.ranges.length).toBe(2)
    await linked.doc.undo()
    await settle()
    expect(view.state.selection.ranges.length).toBe(2)
    expect(headInQuotePrefix(view, view.state.selection.main.head)).toBe(false)
  })

  it('外部变更不动远处网格行前缀区的光标（审查轮：钳制仅限本笔替换区间内）', async () => {
    // 光标在表格 A 行首前缀区（网格行前缀、显形编辑态），外部变更落在
    // 表格 B——钳制只应作用于被替换区间内的光标，不得拽走远处的显形态
    const doc = [
      '> | 甲 | 乙 |',
      '> | --- | --- |',
      '> | 丙 | 丁 |',
      '',
      '| 戊 | 己 |',
      '| --- | --- |',
      '| 庚 | 辛 |',
      '',
      '结尾。',
      '',
    ].join('\n')
    const linked = await setupLinked(doc)
    const view = linked.controller.getView()!
    const prefixPos = doc.indexOf('> | 甲') + 1 // 表格 A 首行前缀区内
    view.dispatch({ selection: { anchor: prefixPos } })
    const cellFrom = doc.indexOf('庚')
    await linked.doc.applyChanges([{ offset: cellFrom, length: 1, text: '庚庚' }])
    await settle()
    expect(view.state.selection.main.head).toBe(prefixPos)
  })

  it('净删除型外部变更不把区间外光标拽进格内容（审查轮二：坐标系自洽）', async () => {
    // 光标在数据行行尾（替换区间外）；表头长格被大幅净删除（> 跨行距离：
    // 同行剩余 + 分隔行整行）。修复后判定在 dispatch 前（旧 selection 对旧
    // 区间，坐标系自洽），区间外光标保持跟随本行的映射位。
    // 验证缺口如实记录：jsdom 全链路未能构造出误钳的完整触发交集（映射后
    // 数值落旧区间 × 落点恰在新文档隐藏结构），「修复前误钳」由第 2 轮
    // 复核的裸 CM6 映射探针实证（净删 11/插 5 时区间外光标映射后数值落入
    // 旧区间）；本例锁定修复后的正向语义（区间外光标跟随本行、不被拽走）
    const doc = [
      '> | ' + '甲'.repeat(30) + ' | 乙 |',
      '> | --- | --- |',
      '> | 丙 | 丁 |',
      '',
      '结尾。',
      '',
    ].join('\n')
    const linked = await setupLinked(doc)
    const view = linked.controller.getView()!
    const dataLineFrom = doc.indexOf('> | 丙')
    const dataLineTo = dataLineFrom + '> | 丙 | 丁 |'.length
    view.dispatch({ selection: { anchor: dataLineTo } }) // 数据行行尾（区间外）
    // 表头长格净删除：30 个甲 → 1 个（净删 29，跨行距离 16）
    const cellFrom = doc.indexOf('甲')
    await linked.doc.applyChanges([{ offset: cellFrom, length: 30, text: '甲' }])
    await settle()
    const head = view.state.selection.main.head
    const line = view.state.doc.lineAt(head)
    // 光标仍在数据行行尾（跟随本行左移），不被拽进表头行格内容
    expect(line.text).toBe('> | 丙 | 丁 |')
    expect(head).toBe(line.to)
  })

  it('多 range 拖拽交换列不折叠选区，main 跟随原格内容（审查轮 P3）', () => {
    const view = makeEditView(QUOTE_TABLE_DOC, QUOTE_TABLE_DOC.indexOf('1') + 1)
    const inTable = QUOTE_TABLE_DOC.indexOf('1') + 1
    const outside = QUOTE_TABLE_DOC.indexOf('结尾段落')
    view.dispatch({ selection: EditorSelection.create(
      [EditorSelection.cursor(inTable), EditorSelection.cursor(outside)], 0) })
    expect(runTableColumnMove(view, QUOTE_TABLE_DOC.indexOf('> | a'), 0, 2)).toBe(true)
    expect(view.state.selection.ranges.length).toBe(2)
    const movedOne = view.state.doc.toString().indexOf('1')
    expect(view.state.selection.main.head).toBe(movedOne + 1)
    view.destroy()
  })

  it('光标在引用前缀区拖拽交换列，前缀内偏移保留（显形守恒，审查轮 P3）', () => {
    const lineFrom = QUOTE_TABLE_DOC.indexOf('> | a | b | c |')
    const view = makeEditView(QUOTE_TABLE_DOC, lineFrom + 1)
    expect(runTableColumnMove(view, lineFrom, 0, 2)).toBe(true)
    const head = view.state.selection.main.head
    const newLineFrom = view.state.doc.toString().indexOf('> | b | a | c |')
    expect(head).toBe(newLineFrom + 1)
    expect(headInQuotePrefix(view, head)).toBe(true) // 前缀编辑态保持，不被吸进格内容
    view.destroy()
  })

  it('千行表仅为视口中已挂载的网格行建立抓手，滚动回收时同步更新', async () => {
    const doc = ['| a | b |', '| --- | --- |', ...Array.from({ length: 1000 }, (_, i) => `| ${i} | x |`), ''].join('\n')
    const view = makeEditView(doc, 0)
    await Promise.resolve()
    const count = view.dom.querySelectorAll('.vsidian-table-row-handle').length
    expect(count).toBeGreaterThan(0)
    expect(count).toBeLessThan(100)
    view.destroy()
  })

  it('仅有表头和分隔行的最小表格仍提供底部新增行及完整的单列选中边界', async () => {
    const view = makeEditView('| a |\n| --- |\n', '| a |\n| --- |\n'.length)
    await Promise.resolve()
    expect(view.dom.querySelectorAll('.vsidian-table-row-handle')).toHaveLength(1)
    expect(view.dom.querySelectorAll('.vsidian-table-insert-row')).toHaveLength(1)
    view.dom.querySelector<HTMLButtonElement>('.vsidian-table-column-handle')!.click()
    const selected = view.dom.querySelector<HTMLElement>('.vsidian-table-column-selected')!
    expect(selected.classList.contains('vsidian-table-column-first')).toBe(true)
    expect(selected.classList.contains('vsidian-table-column-last')).toBe(true)
    view.destroy()
  })

  it('表头滚出视口后右侧新增列与列选择仍锚定首个可见数据行', async () => {
    const view = makeEditView(TABLE_DOC, 0)
    await Promise.resolve()
    const querySelectorAll = view.contentDOM.querySelectorAll.bind(view.contentDOM)
    view.contentDOM.querySelectorAll = ((selector: string) => selector === '.vsidian-table-grid-row'
      ? [...querySelectorAll(selector)].slice(1) as unknown as NodeListOf<Element>
      : querySelectorAll(selector)) as typeof view.contentDOM.querySelectorAll
    view.scrollDOM.dispatchEvent(new Event('scroll'))
    await Promise.resolve()
    expect(view.dom.querySelectorAll('.vsidian-table-column-handle')).toHaveLength(2)
    const add = view.dom.querySelector<HTMLButtonElement>('.vsidian-table-insert-column')
    expect(add).not.toBeNull()
    view.dom.querySelector<HTMLButtonElement>('.vsidian-table-column-handle')!.click()
    const visibleRows = [...view.contentDOM.querySelectorAll('.vsidian-table-grid-row')]
    expect(visibleRows).toHaveLength(2)
    expect(visibleRows.every(row => row.querySelectorAll('.vsidian-table-column-selected').length === 1)).toBe(true)
    // 本用例仅过滤控件查询，没有真的卸载表头；装饰层仍应覆盖所有已挂载格。
    expect(view.dom.querySelectorAll('.vsidian-table-column-selected')).toHaveLength(3)
    expect(view.state.field(tableRegionField)).toEqual({ tableFrom: TABLE_DOC.indexOf('| 名字'),
      rowFrom: 0, rowTo: 2, columnFrom: 0, columnTo: 0 })
    add!.click()
    expect(view.state.doc.toString()).toContain('| 名字 | 数量 | |')
    expect(view.state.doc.toString()).toContain('| --- | :---: | --- |')
    view.destroy()
  })
})

describe('表格增删行列权威链路', () => {
  it('创建表格命令：行中文字拆开隔行，单笔写回且一次撤销', async () => {
    const original = '左文右文\n尾段'
    const linked = await setupLinked(original)
    const view = linked.controller.getView()!
    view.dispatch({ selection: EditorSelection.single(2) })
    linked.controller.handleHostMessage({ kind: 'table.create' })
    await settle()
    const expected = '左文\n\n|  |  |\n| --- | --- |\n|  |  |\n\n右文\n尾段'
    expect(linked.doc.getText()).toBe(expected)
    expect(linked.doc.applyCalls).toHaveLength(1)
    expect(view.state.selection.main.from).toBe(expected.indexOf('|  |') + 2)
    await linked.session.handleWebviewMessage(
      { kind: 'history.request', op: 'undo' },
      linked.sessionId,
    )
    await settle()
    expect(linked.doc.getText()).toBe(original)
  })

  it('插入行（命令路径）：一笔 edit.request，权威文档与保存回读一致，焦点落新行首格', async () => {
    const linked = await setupLinked(TABLE_DOC)
    const view = linked.controller.getView()!
    view.dispatch({ selection: EditorSelection.single(TABLE_DOC.indexOf('苹果') + 1) })
    linked.controller.handleHostMessage({ kind: 'table.command', op: 'insertRowBelow' })
    await settle()
    const expected = TABLE_DOC.replace(
      '| 苹果 | 3 |\n| `x|y` | 4 |',
      '| 苹果 | 3 |\n| | |\n| `x|y` | 4 |',
    )
    expect(linked.doc.getText()).toBe(expected)
    // 一笔请求 = 宿主撤销一次
    expect(linked.doc.applyCalls).toHaveLength(1)
    // 焦点：新行首格内容首
    const newRowAt = view.state.doc.toString().indexOf('| | |')
    expect(view.state.selection.main.from).toBe(newRowAt + 2)
    // 表格外区域逐字节不变
    expect(linked.doc.getText().startsWith('前导段落。\n\n| 名字 | 数量 |\n| --- | :---: |\n| 苹果 | 3 |\n')).toBe(true)
    expect(linked.doc.getText().endsWith('\n\n结尾段落。\n')).toBe(true)
  })

  it('删除行：撤销一次完整回原（含转义管道与代码单元格保真）', async () => {
    const linked = await setupLinked(TABLE_DOC)
    const view = linked.controller.getView()!
    view.dispatch({ selection: EditorSelection.single(TABLE_DOC.indexOf('苹果') + 1) })
    linked.controller.handleHostMessage({ kind: 'table.command', op: 'deleteRow' })
    await settle()
    expect(linked.doc.getText()).toBe(TABLE_DOC.replace('| 苹果 | 3 |\n', ''))
    await linked.session.handleWebviewMessage(
      { kind: 'history.request', op: 'undo' },
      linked.sessionId,
    )
    await settle()
    expect(linked.doc.getText()).toBe(TABLE_DOC)
    expect(view.state.doc.toString()).toBe(TABLE_DOC)
  })

  it('删表头：数据行升格为新表头、分隔行随移；分隔行单独删除拒绝', async () => {
    const linked = await setupLinked(TABLE_DOC)
    const view = linked.controller.getView()!
    view.dispatch({ selection: EditorSelection.single(TABLE_DOC.indexOf('名字') + 1) })
    linked.controller.handleHostMessage({ kind: 'table.command', op: 'deleteRow' })
    await settle()
    const expected = TABLE_DOC.replace(
      '| 名字 | 数量 |\n| --- | :---: |\n| 苹果 | 3 |\n',
      '| 苹果 | 3 |\n| --- | :---: |\n',
    )
    expect(linked.doc.getText()).toBe(expected)
    expect(linked.doc.getText()).toContain('| 苹果 | 3 |\n| --- | :---: |\n| `x|y` | 4 |')

    // 分隔行删除拒绝：零写回
    const applyBefore = linked.doc.applyCalls.length
    view.dispatch({ selection: EditorSelection.single(linked.doc.getText().indexOf(':---:')) })
    linked.controller.handleHostMessage({ kind: 'table.command', op: 'deleteRow' })
    await settle()
    expect(linked.doc.applyCalls).toHaveLength(applyBefore)
  })

  it('插入列：表头/分隔/数据行同步，分隔行对齐段补齐，装饰增量与全量对拍一致', async () => {
    const linked = await setupLinked(TABLE_DOC)
    const view = linked.controller.getView()!
    view.dispatch({ selection: EditorSelection.single(TABLE_DOC.indexOf('苹果') + 1) })
    linked.controller.handleHostMessage({ kind: 'table.command', op: 'insertColumnRight' })
    await settle()
    const after = linked.doc.getText()
    expect(after).toContain('| 名字 | | 数量 |')
    expect(after).toContain('| --- | --- | :---: |')
    expect(after).toContain('| `x|y` | | 4 |')
    // 增量装饰与全量重建对拍（tableCells 边界随文档变更正确平移）
    const incremental = view.state.field(liveDecorationsField).decos
    const full = buildLivePreviewDecorations(view.state.doc, view.state.selection)
    expect(RangeSet.eq([incremental], [full])).toBe(true)
    expect(cellTexts(incremental, view.state.doc.toString())).toContain('`x|y`')
  })

  it('删除列：对齐信息同步删除，撤销一次回原', async () => {
    const linked = await setupLinked(TABLE_DOC)
    const view = linked.controller.getView()!
    view.dispatch({ selection: EditorSelection.single(TABLE_DOC.indexOf('数量') + 1) })
    linked.controller.handleHostMessage({ kind: 'table.command', op: 'deleteColumn' })
    await settle()
    const after = linked.doc.getText()
    expect(after).toContain('| 名字 |')
    expect(after).toContain('| --- |')
    // 光标列（数量，列 1）在各行同步删除：代码行的 4 属列 1 一并移除
    expect(after).toContain('| `x|y` |')
    const incremental = view.state.field(liveDecorationsField).decos
    const full = buildLivePreviewDecorations(view.state.doc, view.state.selection)
    expect(RangeSet.eq([incremental], [full])).toBe(true)
    await linked.session.handleWebviewMessage(
      { kind: 'history.request', op: 'undo' },
      linked.sessionId,
    )
    await settle()
    expect(linked.doc.getText()).toBe(TABLE_DOC)
  })

  it('非表格上下文命令：零写回', async () => {
    const linked = await setupLinked(TABLE_DOC)
    const view = linked.controller.getView()!
    view.dispatch({ selection: EditorSelection.single(TABLE_DOC.indexOf('结尾段落')) })
    linked.controller.handleHostMessage({ kind: 'table.command', op: 'insertRowBelow' })
    await settle()
    expect(linked.doc.getText()).toBe(TABLE_DOC)
    expect(linked.doc.applyCalls).toHaveLength(0)
  })

  it('阅读模式只读：表格命令忽略，零写回', async () => {
    const linked = await setupLinked(TABLE_DOC)
    const view = linked.controller.getView()!
    linked.controller.handleHostMessage({ kind: 'view.mode.set', mode: 'reading' })
    view.dispatch({ selection: EditorSelection.single(TABLE_DOC.indexOf('苹果') + 1) })
    linked.controller.handleHostMessage({ kind: 'table.command', op: 'insertRowBelow' })
    await settle()
    expect(linked.doc.getText()).toBe(TABLE_DOC)
    expect(linked.doc.applyCalls).toHaveLength(0)
  })

  it('结构变更只触碰表格行：表格外文本逐字节不变（含 frontmatter/标题等区域）', async () => {
    const doc = [
      '---',
      'title: 表格',
      '---',
      '',
      '| a | b |',
      '| --- | --- |',
      '| 1 | 2 |',
      '',
      '尾部段落。',
      '',
    ].join('\n')
    const linked = await setupLinked(doc)
    const view = linked.controller.getView()!
    view.dispatch({ selection: EditorSelection.single(doc.indexOf('1') + 1) })
    linked.controller.handleHostMessage({ kind: 'table.command', op: 'insertRowBelow' })
    await settle()
    const after = linked.doc.getText()
    expect(after.startsWith('---\ntitle: 表格\n---\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n')).toBe(true)
    expect(after.endsWith('\n\n尾部段落。\n')).toBe(true)
  })

  it('runTableEdit 返回值：成功 true / 上下文不符 false', async () => {
    const linked = await setupLinked(TABLE_DOC)
    const view = linked.controller.getView()!
    view.dispatch({ selection: EditorSelection.single(TABLE_DOC.indexOf('苹果') + 1) })
    expect(runTableEdit(view, 'insertRowAbove')).toBe(true)
    view.dispatch({ selection: EditorSelection.single(0) })
    expect(runTableEdit(view, 'insertRowAbove')).toBe(false)
    await settle()
  })
})

// ---- 性能边界 ----

describe('千行表结构操作性能边界', () => {
  it('千行表中段插行/删列的装饰增量与全量对拍一致（时限内）', async () => {
    const lines = ['| 名字 | 数量 | 备注 |', '| --- | :---: | --- |']
    for (let i = 1; i <= 1000; i++) {
      lines.push(`| 第${i}项 | ${i} | 备注内容 ${i} |`)
    }
    const doc = lines.join('\n') + '\n'
    const linked = await setupLinked(doc)
    const view = linked.controller.getView()!
    view.dispatch({ selection: EditorSelection.single(doc.indexOf('第500项') + 1) })
    const t0 = performance.now()
    linked.controller.handleHostMessage({ kind: 'table.command', op: 'insertRowAbove' })
    await settle()
    const elapsed = performance.now() - t0
    const incremental = view.state.field(liveDecorationsField).decos
    const full = buildLivePreviewDecorations(view.state.doc, view.state.selection)
    expect(RangeSet.eq([incremental], [full])).toBe(true)
    // 1002 行表格 + 尾随空段 = 1003；插行后 1004
    expect(linked.doc.getText().split('\n')).toHaveLength(1004)
    expect(elapsed).toBeLessThan(2000)
  })
})

// ---- 引用块内表格的格内编辑链路（#296 审查轮） ----

describe('引用块内表格的格内编辑防护（#296 审查轮）', () => {
  const QDOC = '> | 名字 | 数量 |\n> | --- | --- |\n> | 苹果 | 3 |'

  const keydown = (view: EditorView, init: KeyboardEventInit): void => {
    view.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }))
  }

  it('格内 Enter 持久化为 <br>，不把引用表格行真实拆散', () => {
    const view = makeEditView(QDOC, QDOC.indexOf('苹') + 1)
    keydown(view, { key: 'Enter' })
    expect(view.state.doc.toString())
      .toBe('> | 名字 | 数量 |\n> | --- | --- |\n> | 苹<br>果 | 3 |')
    view.destroy()
  })

  it('Mod-a 在引用表格格内选中该格内容区间（不退化为全选）', () => {
    const view = makeEditView(QDOC, QDOC.indexOf('苹果') + 1)
    keydown(view, { key: 'a', ctrlKey: true })
    const sel = view.state.selection.main
    expect(sel.from).toBe(QDOC.indexOf('苹果'))
    expect(sel.to).toBe(QDOC.indexOf('苹果') + 2)
    view.destroy()
  })

  it('跨格选区键入：删除照常、文字落入格内不被丢弃', () => {
    const view = makeEditView(QDOC, QDOC.indexOf('苹果'))
    const from = QDOC.indexOf('苹果')
    const to = QDOC.indexOf('3') + 1
    view.dispatch({
      changes: { from, to, insert: 'X' },
      selection: { anchor: from + 1 },
      userEvent: 'input.type.text',
    })
    const text = view.state.doc.toString()
    expect(text).toContain('X')
    // 引用表格行不被拆散：行数与引用前缀保持
    expect(text.split('\n')).toHaveLength(3)
    expect(text.split('\n').every((line) => line.startsWith('> ') || line === '')).toBe(true)
    view.destroy()
  })

  it('线性跨行选区只补齐实际改动单元格的隔离，保留邻格和表外文字', () => {
    const doc = '|a|b|c|\n|---|---|---|\n|ab|cd|ef|\n|ghi|jk|lm|\n\n正文'
    const from = doc.indexOf('ab')
    const to = doc.indexOf('ghi') + 1
    for (const [insert, lines] of [['', '|  |  |  |\n| hi |jk|lm|'], ['Z', '| Z |  |  |\n| hi |jk|lm|']]) {
      const view = makeEditView(doc, from)
      view.dispatch({ selection: EditorSelection.single(from, to) })
      view.dispatch({ changes: { from, to, insert }, userEvent: insert ? 'input.type' : 'delete.selection' })
      expect(view.state.doc.toString()).toBe(doc.replace('|ab|cd|ef|\n|ghi|jk|lm|', lines))
      if (insert) expect(view.state.sliceDoc(view.state.selection.main.head - 1, view.state.selection.main.head)).toBe(insert)
      view.destroy()
    }
  })

  it('单光标格内退格清空首格后不再吞引用前缀与隐藏管道', () => {
    const view = makeEditView(QDOC, QDOC.indexOf('苹果') + 2)
    const rowFrom = QDOC.indexOf('> | 苹果')
    // jsdom 无浏览器退格默认行为，按过滤器真实入口派发 delete 事务：
    // 一次清空 '苹果'（保留填充空格）；随后删填充空格的事务被拒绝
    view.dispatch({
      changes: { from: QDOC.indexOf('苹果'), to: QDOC.indexOf('苹果') + 2, insert: '' },
      userEvent: 'delete.backward',
    })
    const cleared = view.state.doc.toString()
    expect(cleared.split('\n')).toHaveLength(3)
    expect(cleared.split('\n')[2]).toBe('> |  | 3 |')
    expect(cleared.split('\n')[0]).toBe('> | 名字 | 数量 |')
    // 填充空格守恒：删除被拒绝，引用前缀与隐藏管道原样
    view.dispatch({
      changes: { from: rowFrom + 3, to: rowFrom + 4, insert: '' },
      selection: { anchor: rowFrom + 3 },
      userEvent: 'delete.backward',
    })
    expect(view.state.doc.toString()).toBe(cleared)
    view.destroy()
  })
})

describe('表外落点', () => {
  it('独立空格输入仍规范化省略边界的空白表格行', () => {
    const source = 'a|b|c\n---|---|---\n | | '
    const view = makeEditView(source, source.length)
    view.contentDOM.dispatchEvent(new InputEvent('beforeinput', {
      inputType: 'insertText', data: '字', bubbles: true, cancelable: true,
    }))
    expect(view.state.doc.toString()).toBe('a|b|c\n---|---|---\n| | | 字 |')
    view.destroy()
  })
  it('独立格输入的代码内管道经过生产过滤器后不重复转义', () => {
    const source = '| A | B |\n| --- | --- |\n|`ab`| y |'
    const view = makeEditView(source, source.indexOf('ab') + 1)
    view.contentDOM.dispatchEvent(new InputEvent('beforeinput', {
      inputType: 'insertText', data: '|', bubbles: true, cancelable: true,
    }))
    expect(view.state.doc.toString()).toBe(source.replace('`ab`', ' `a|b` '))
    view.destroy()
  })
  it('独立格内输入经宿主写回，撤销一次恢复零宽格', async () => {
    const original = '| A | B |\n| --- | --- |\n|| y |'
    const linked = await setupLinked(original)
    const view = linked.controller.getView()!
    view.dispatch({ selection: EditorSelection.single(original.indexOf('||') + 1) })
    view.contentDOM.dispatchEvent(new InputEvent('beforeinput', {
      inputType: 'insertText', data: '字', bubbles: true, cancelable: true,
    }))
    await settle()
    expect(linked.doc.getText()).toBe('| A | B |\n| --- | --- |\n| 字 | y |')
    expect(linked.doc.applyCalls).toHaveLength(1)
    await linked.session.handleWebviewMessage({ kind: 'history.request', op: 'undo' }, linked.sessionId)
    await settle()
    expect(linked.doc.getText()).toBe(original)
    expect(view.state.doc.toString()).toBe(original)
  })
  it('边沿插行只写回一笔，删除和撤销不误伤表格', async () => {
    const original = '| A | B |\n| --- | --- |\n| x | y |'
    const linked = await setupLinked(original)
    const view = linked.controller.getView()!
    view.dispatch({ selection: EditorSelection.single(original.indexOf('A')) })
    const press = (key: string) => view.contentDOM.dispatchEvent(
      new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
    press('ArrowLeft')
    expect(linked.doc.applyCalls).toHaveLength(0)
    press('Enter')
    await settle()
    expect(linked.doc.getText()).toBe('\n' + original)
    expect(linked.doc.applyCalls).toHaveLength(1)
    press('Delete')
    await settle()
    expect(linked.doc.getText()).toBe(original)
    await linked.session.handleWebviewMessage({ kind: 'history.request', op: 'undo' }, linked.sessionId)
    await settle()
    expect(linked.doc.getText()).toBe('\n' + original)
  })
  it('零宽格只在输入时补齐两侧隔离空格', () => {
    const source = '| A | B |\n| --- | --- |\n|| y |'
    const view = makeEditView(source, source.indexOf('||') + 1)
    view.focus()
    expect(view.state.doc.toString()).toBe(source)
    view.contentDOM.dispatchEvent(new InputEvent('beforeinput', {
      inputType: 'insertText', data: '字', bubbles: true, cancelable: true,
    }))
    expect(view.state.doc.toString()).toBe('| A | B |\n| --- | --- |\n| 字 | y |')
    view.destroy()
  })
  it('首行表格 Left 停在边沿，再 Enter 插入真实前空行', () => {
    const source = '| A | B |\n| --- | --- |\n| x | y |'
    const view = makeEditView(source, source.indexOf('A'))
    const press = (key: string) => view.contentDOM.dispatchEvent(
      new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
    press('ArrowLeft')
    expect(view.state.doc.toString()).toBe(source)
    press('Enter')
    expect(view.state.doc.toString()).toBe('\n' + source)
    expect(view.state.selection.main.head).toBe(0)
    view.destroy()
  })
})

describe('表格边界水平进出导航（#296 二轮真机反馈）', () => {
  // 表格与紧邻普通行之间必经边沿；边沿状态与同源码位置的格内光标不同。
  const DOC = '前文段落\n\n> | 名字 | 数量 |\n> | --- | --- |\n> | 苹果 | 3 |\n\n后文段落'
  const TOP_DOC = '前文段落\n\n| 名字 | 数量 |\n| --- | --- |\n| 苹果 | 3 |\n\n后文段落'

  const keydown = (view: EditorView, init: KeyboardEventInit): void => {
    view.contentDOM.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }))
  }

  it('引用表首格最左 Left：跳出表格到上一行行尾（不再吞键卡死）', () => {
    const view = makeEditView(DOC, DOC.indexOf('名字'))
    keydown(view, { key: 'ArrowLeft' })
    keydown(view, { key: 'ArrowLeft' })
    expect(view.state.selection.main.head)
      .toBe(DOC.indexOf('\n\n> | 名字') + 1) // 表格上一行（空行）行尾
    view.destroy()
  })

  it('引用表末格最右 Right：跳出表格到下一行（空行）行首', () => {
    const view = makeEditView(DOC, DOC.indexOf('3') + 1)
    keydown(view, { key: 'ArrowRight' })
    keydown(view, { key: 'ArrowRight' })
    expect(view.state.selection.main.head)
      .toBe(DOC.indexOf('后文段落') - 1) // 表格下一行（空行）行首
    view.destroy()
  })

  it('表格上方紧邻行行尾 Right：先停左沿，再进入引用表首格', () => {
    const blankTo = DOC.indexOf('\n\n> | 名字') + 1
    const view = makeEditView(DOC, blankTo)
    keydown(view, { key: 'ArrowRight' })
    expect(view.state.field(tableBoundaryField)?.side).toBe('before')
    keydown(view, { key: 'ArrowRight' })
    expect(view.state.field(tableBoundaryField)).toBeNull()
    expect(view.state.selection.main.head).toBe(DOC.indexOf('名字'))
    view.destroy()
  })

  it('表格下方紧邻行行首 Left：先停右沿，再进入引用表末格', () => {
    // 紧邻表格末行的是空行（from = to）：光标落在空行行首
    const blankFrom = DOC.indexOf('后文段落') - 1
    const view = makeEditView(DOC, blankFrom)
    keydown(view, { key: 'ArrowLeft' })
    expect(view.state.field(tableBoundaryField)?.side).toBe('after')
    keydown(view, { key: 'ArrowLeft' })
    expect(view.state.field(tableBoundaryField)).toBeNull()
    expect(view.state.selection.main.head).toBe(DOC.indexOf('3') + 1)
    view.destroy()
  })

  it('顶层表边界同样进出（新契约对两形态一致）', () => {
    const view = makeEditView(TOP_DOC, TOP_DOC.indexOf('名字'))
    keydown(view, { key: 'ArrowLeft' })
    keydown(view, { key: 'ArrowLeft' })
    expect(view.state.selection.main.head)
      .toBe(TOP_DOC.indexOf('\n\n| 名字') + 1)
    const view2 = makeEditView(TOP_DOC, TOP_DOC.indexOf('\n\n| 名字') + 1)
    keydown(view2, { key: 'ArrowRight' })
    expect(view2.state.field(tableBoundaryField)?.side).toBe('before')
    expect(view2.state.selection.main.head).toBe(TOP_DOC.indexOf('名字'))
    view.destroy()
    view2.destroy()
  })

  it('文档首表格首格最左 Left：停靠左沿，源文与源坐标不变', () => {
    const head = '> | 名字 | 数量 |\n> | --- | --- |\n> | 苹果 | 3 |'
    const view = makeEditView(head, head.indexOf('名字'))
    keydown(view, { key: 'ArrowLeft' })
    expect(view.state.field(tableBoundaryField)?.side).toBe('before')
    expect(view.state.doc.toString()).toBe(head)
    expect(view.state.selection.main.head).toBe(head.indexOf('名字'))
    view.destroy()
  })

  it('非贴边位置不接管：表格上一段正文行尾（隔空行）Right 走原生', () => {
    const view = makeEditView(DOC, DOC.indexOf('前文段落') + 4)
    keydown(view, { key: 'ArrowRight' })
    // 紧邻行是空行而非表格行：不接管，光标交默认链（此处无 defaultKeymap
    // 装配，keymap 返回 false 即无位移——断言位移未发生即证明未接管）
    expect(view.state.selection.main.head).toBe(DOC.indexOf('前文段落') + 4)
    view.destroy()
  })
})
