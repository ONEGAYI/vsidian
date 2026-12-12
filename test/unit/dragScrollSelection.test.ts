// @vitest-environment jsdom
// 拖选期间光标静止仅滚动屏幕时的选区跟随契约单测：
// - 钉住 CM6 6.43.13 内部 inputState.mouseSelection 访问面、window.blur 守卫
//   与共享按下快照（captureLivePointerPress / isCleanLivePointerClick）
// - 覆盖 dragging=false（跟随）与 dragging=null/true（不破坏已有选区或拖放）
// - 覆盖 tableRegionScrollSync 接管优先权与交还 CM6 的边界
// - 覆盖 ReadingDragScrollSelection 的 caretRangeFromPoint（VSCode 1.82 下界）
//   回退、滚动条排除、嵌套嵌入卡隔离、已有选区内按下守卫、consumeDragScrolled
//   与 ReadingTableSelection 粘滞表头穿透滚屏跟随
import { describe, it, expect, afterEach, vi } from 'vitest'
import { EditorSelection, EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import {
  captureLivePointerPress,
  isCleanLivePointerClick,
  liveDragScrollSelection,
  registerTableRegionScrollSync,
  unregisterTableRegionScrollSync,
} from '../../src/webview/liveDragScrollSelection'
import { ReadingDragScrollSelection } from '../../src/webview/readingDragScrollSelection'
import { ReadingTableSelection } from '../../src/webview/readingTableSelection'
import { READING_TABLE_HEADER_STUCK_CLASS } from '../../src/webview/readingTableStickyHeader'
import { TABLE_REGION_CLASSES } from '../../src/webview/tableRegion'

const flushMicrotasks = () => new Promise<void>((resolve) => queueMicrotask(() => queueMicrotask(resolve)))

function mountEditor(doc: string, extensions = [liveDragScrollSelection]) {
  const parent = document.createElement('div')
  document.body.appendChild(parent)
  const view = new EditorView({
    state: EditorState.create({ doc, extensions }),
    parent,
  })
  return {
    view,
    parent,
    cleanup() {
      view.destroy()
      parent.remove()
    },
  }
}

function dispatchMouseDown(target: EventTarget, opts: { clientX: number; clientY: number; detail?: number; pointerType?: string }) {
  const pd = new MouseEvent('pointerdown', {
    bubbles: true,
    cancelable: true,
    button: 0,
    buttons: 1,
    clientX: opts.clientX,
    clientY: opts.clientY,
  })
  Object.defineProperty(pd, 'pointerType', { value: opts.pointerType ?? 'mouse' })
  target.dispatchEvent(pd)
  const md = new MouseEvent('mousedown', {
    bubbles: true,
    cancelable: true,
    button: 0,
    buttons: 1,
    detail: opts.detail ?? 1,
    clientX: opts.clientX,
    clientY: opts.clientY,
  })
  target.dispatchEvent(md)
}

describe('liveDragScrollSelection', () => {
  const cleanups: Array<() => void> = []
  afterEach(() => {
    while (cleanups.length) cleanups.pop()!()
    vi.restoreAllMocks()
  })

  it('活跃拖选（dragging=false）期间滚动时重算选区并使干净单击守卫失效', async () => {
    const doc = 'line one\nline two\nline three\nline four'
    const env = mountEditor(doc)
    cleanups.push(env.cleanup)

    let mappedPos = 2
    vi.spyOn(env.view, 'posAndSideAtCoords').mockImplementation(() => ({ pos: mappedPos, assoc: 1 }))

    const press = captureLivePointerPress(env.view, { clientX: 40, clientY: 20 })
    env.view.contentDOM.dispatchEvent(new MouseEvent('mousedown', {
      bubbles: true,
      cancelable: true,
      button: 0,
      buttons: 1,
      detail: 1,
      clientX: 40,
      clientY: 20,
    }))
    expect(env.view.state.selection.main.from).toBe(2)
    expect(env.view.state.selection.main.to).toBe(2)
    expect(isCleanLivePointerClick(env.view, press, { clientX: 40, clientY: 20 })).toBe(true)

    // 模拟滚动后静止光标下对应的文档偏移变化（期间无任何 mousemove）
    mappedPos = 26
    env.view.scrollDOM.dispatchEvent(new Event('scroll'))
    await flushMicrotasks()

    expect(env.view.state.selection.main.anchor).toBe(2)
    expect(env.view.state.selection.main.head).toBe(26)
    // 发生过滚屏延伸选区后，即使原地松手也不再视作干净单击
    expect(isCleanLivePointerClick(env.view, press, { clientX: 40, clientY: 20 })).toBe(false)

    // 松手后再滚动不得继续改写选区
    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0 }))
    mappedPos = 35
    env.view.scrollDOM.dispatchEvent(new Event('scroll'))
    await flushMicrotasks()
    expect(env.view.state.selection.main.head).toBe(26)
  })

  it('窗口失焦（blur）后中止当前 MouseSelection 的滚屏跟随，下次新拖选恢复正常', async () => {
    const doc = 'line one\nline two\nline three\nline four'
    const env = mountEditor(doc)
    cleanups.push(env.cleanup)

    let mappedPos = 2
    vi.spyOn(env.view, 'posAndSideAtCoords').mockImplementation(() => ({ pos: mappedPos, assoc: 1 }))

    env.view.contentDOM.dispatchEvent(new MouseEvent('mousedown', {
      bubbles: true,
      cancelable: true,
      button: 0,
      buttons: 1,
      detail: 1,
      clientX: 20,
      clientY: 10,
    }))
    window.dispatchEvent(new Event('blur'))

    mappedPos = 25
    env.view.scrollDOM.dispatchEvent(new Event('scroll'))
    await flushMicrotasks()
    expect(env.view.state.selection.main.head).toBe(2)

    // 新一轮 mousedown 创建新 MouseSelection，滚屏跟随恢复
    mappedPos = 4
    env.view.contentDOM.dispatchEvent(new MouseEvent('mousedown', {
      bubbles: true,
      cancelable: true,
      button: 0,
      buttons: 1,
      detail: 1,
      clientX: 20,
      clientY: 10,
    }))
    mappedPos = 28
    env.view.scrollDOM.dispatchEvent(new Event('scroll'))
    await flushMicrotasks()
    expect(env.view.state.selection.main.anchor).toBe(4)
    expect(env.view.state.selection.main.head).toBe(28)

    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0 }))
  })

  it('按在已有主选区内（dragging=null）滚动时不干预', async () => {
    const doc = 'alpha beta gamma delta'
    const env = mountEditor(doc)
    cleanups.push(env.cleanup)

    env.view.dispatch({ selection: EditorSelection.range(0, 10) })
    let mappedPos = 5
    vi.spyOn(env.view, 'posAndSideAtCoords').mockImplementation(() => ({ pos: mappedPos, assoc: 1 }))
    document.getSelection()?.removeAllRanges()

    env.view.contentDOM.dispatchEvent(new MouseEvent('mousedown', {
      bubbles: true,
      cancelable: true,
      button: 0,
      buttons: 1,
      detail: 1,
      clientX: 30,
      clientY: 10,
    }))

    mappedPos = 20
    env.view.scrollDOM.dispatchEvent(new Event('scroll'))
    await flushMicrotasks()

    expect(env.view.state.selection.main.from).toBe(0)
    expect(env.view.state.selection.main.to).toBe(10)

    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0 }))
  })

  it('tableRegionScrollSync 接管期间不覆盖格区选区，返回 false 时使用最新捕获坐标交回 CM6', async () => {
    const doc = 'line 0\nline 1\nline 2\nline 3'
    const env = mountEditor(doc)
    cleanups.push(env.cleanup)

    const seenCoords: Array<{ x: number; y: number }> = []
    let mappedPos = 1
    vi.spyOn(env.view, 'posAndSideAtCoords').mockImplementation((coords) => {
      seenCoords.push({ x: coords.x, y: coords.y })
      return { pos: mappedPos, assoc: 1 }
    })

    let claim = true
    const syncCalls: Array<{ x: number; y: number }> = []
    registerTableRegionScrollSync(env.view, (x, y) => {
      syncCalls.push({ x, y })
      return claim
    })
    cleanups.push(() => unregisterTableRegionScrollSync(env.view))

    env.view.contentDOM.dispatchEvent(new MouseEvent('mousedown', {
      bubbles: true,
      cancelable: true,
      button: 0,
      buttons: 1,
      detail: 1,
      clientX: 15,
      clientY: 12,
    }))
    document.dispatchEvent(new MouseEvent('mousemove', {
      bubbles: true,
      buttons: 1,
      clientX: 180,
      clientY: 64,
    }))

    mappedPos = 20
    env.view.scrollDOM.dispatchEvent(new Event('scroll'))
    await flushMicrotasks()
    expect(syncCalls).toEqual([{ x: 180, y: 64 }])
    expect(env.view.state.selection.main.head).not.toBe(20)

    claim = false
    env.view.scrollDOM.dispatchEvent(new Event('scroll'))
    await flushMicrotasks()
    expect(env.view.state.selection.main.head).toBe(20)
    expect(seenCoords.at(-1)).toEqual({ x: 180, y: 64 })

    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0 }))
  })
})

describe('ReadingDragScrollSelection 与 ReadingTableSelection', () => {
  const cleanups: Array<() => void> = []
  afterEach(() => {
    while (cleanups.length) cleanups.pop()!()
    vi.restoreAllMocks()
  })

  it('caretPositionFromPoint 不可用时回退 caretRangeFromPoint 并标记 consumeDragScrolled，排除嵌套嵌入卡', async () => {
    const root = document.createElement('div')
    root.className = 'vsidian-view-reading'
    const p1 = document.createElement('p')
    p1.textContent = 'first paragraph'
    const p2 = document.createElement('p')
    p2.textContent = 'second paragraph'
    root.append(p1, p2)
    document.body.appendChild(root)
    cleanups.push(() => root.remove())

    const ctrl = new ReadingDragScrollSelection(root)
    cleanups.push(() => ctrl.dispose())

    const extend = vi.fn()
    const fakeSel = {
      rangeCount: 1,
      isCollapsed: true,
      anchorNode: p1.firstChild,
      anchorOffset: 2,
      focusNode: p1.firstChild,
      focusOffset: 2,
      extend,
      getRangeAt: () => ({ getClientRects: () => [] }),
    }
    vi.spyOn(document, 'getSelection').mockReturnValue(fakeSel as unknown as Selection)

    const docWithCaret = document as unknown as {
      caretPositionFromPoint?: unknown
      caretRangeFromPoint?: (x: number, y: number) => Range | null
    }
    const origPos = docWithCaret.caretPositionFromPoint
    const origRange = docWithCaret.caretRangeFromPoint
    docWithCaret.caretPositionFromPoint = undefined
    docWithCaret.caretRangeFromPoint = () => ({
      startContainer: p2.firstChild!,
      startOffset: 6,
    } as unknown as Range)
    cleanups.push(() => {
      docWithCaret.caretPositionFromPoint = origPos
      docWithCaret.caretRangeFromPoint = origRange
    })

    dispatchMouseDown(p1, { clientX: 20, clientY: 16 })

    root.dispatchEvent(new Event('scroll'))
    await flushMicrotasks()
    expect(extend).toHaveBeenCalledWith(p2.firstChild, 6)
    expect(ctrl.consumeDragScrolled()).toBe(true)
    expect(ctrl.consumeDragScrolled()).toBe(false)

    // 嵌套嵌入卡内点击不启动父级 Reading 滚选
    extend.mockClear()
    const card = document.createElement('div')
    card.className = 'vsidian-embed-card'
    const innerP = document.createElement('p')
    innerP.textContent = 'nested'
    card.appendChild(innerP)
    root.appendChild(card)
    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
    dispatchMouseDown(innerP, { clientX: 20, clientY: 16 })
    root.dispatchEvent(new Event('scroll'))
    await flushMicrotasks()
    expect(extend).not.toHaveBeenCalled()
  })

  it('Reading 在已有选区内单击（mousedown detail=1）按下滚屏时不得覆盖原选区', async () => {
    const root = document.createElement('div')
    const p1 = document.createElement('p')
    p1.textContent = 'selected text'
    const p2 = document.createElement('p')
    p2.textContent = 'next text'
    root.append(p1, p2)
    document.body.appendChild(root)
    cleanups.push(() => root.remove())

    const ctrl = new ReadingDragScrollSelection(root)
    cleanups.push(() => ctrl.dispose())

    const extend = vi.fn()
    vi.spyOn(document, 'getSelection').mockReturnValue({
      rangeCount: 1,
      isCollapsed: false,
      anchorNode: p1.firstChild,
      anchorOffset: 0,
      focusNode: p1.firstChild,
      focusOffset: 8,
      extend,
      getRangeAt: () => ({
        getClientRects: () => [{ left: 0, right: 100, top: 0, bottom: 24 }],
      }),
    } as unknown as Selection)

    const docWithCaret = document as unknown as {
      caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number }
    }
    const origPos = docWithCaret.caretPositionFromPoint
    docWithCaret.caretPositionFromPoint = () => ({ offsetNode: p2.firstChild!, offset: 3 })
    cleanups.push(() => { docWithCaret.caretPositionFromPoint = origPos })

    // pointerdown.detail 恒 0，但紧随的 mousedown.detail=1 命中选区矩形 → 不启动滚选
    dispatchMouseDown(p1, { clientX: 20, clientY: 12, detail: 1 })
    root.dispatchEvent(new Event('scroll'))
    await flushMicrotasks()
    expect(extend).not.toHaveBeenCalled()
  })

  it('点击滚动条轨道时不启动 Reading 滚选', async () => {
    const root = document.createElement('div')
    const p = document.createElement('p')
    p.textContent = 'hello'
    root.appendChild(p)
    document.body.appendChild(root)
    cleanups.push(() => root.remove())

    Object.defineProperty(root, 'scrollHeight', { value: 1000, configurable: true })
    Object.defineProperty(root, 'clientHeight', { value: 200, configurable: true })
    Object.defineProperty(root, 'clientWidth', { value: 300, configurable: true })
    Object.defineProperty(root, 'clientLeft', { value: 0, configurable: true })
    Object.defineProperty(root, 'clientTop', { value: 0, configurable: true })
    vi.spyOn(root, 'getBoundingClientRect').mockReturnValue({
      left: 0, top: 0, right: 316, bottom: 200, width: 316, height: 200, x: 0, y: 0, toJSON: () => ({}),
    })

    const ctrl = new ReadingDragScrollSelection(root)
    cleanups.push(() => ctrl.dispose())

    const extend = vi.fn()
    vi.spyOn(document, 'getSelection').mockReturnValue({
      rangeCount: 1,
      isCollapsed: true,
      anchorNode: p.firstChild,
      anchorOffset: 0,
      focusNode: p.firstChild,
      focusOffset: 0,
      extend,
      getRangeAt: () => ({ getClientRects: () => [] }),
    } as unknown as Selection)

    dispatchMouseDown(root, { clientX: 310, clientY: 50 })
    root.dispatchEvent(new Event('scroll'))
    await flushMicrotasks()
    expect(extend).not.toHaveBeenCalled()
  })

  it('ReadingTableSelection 滚屏在微任务中命中并穿透粘滞表头扩展矩形格区', async () => {
    const root = document.createElement('div')
    const table = document.createElement('table')
    table.dataset['vsidianTableFrom'] = '0'
    const thead = document.createElement('thead')
    thead.classList.add(READING_TABLE_HEADER_STUCK_CLASS)
    const tbody = document.createElement('tbody')
    const makeRow = (tag: 'th' | 'td', a: string, b: string) => {
      const tr = document.createElement('tr')
      const c0 = document.createElement(tag)
      c0.textContent = a
      const c1 = document.createElement(tag)
      c1.textContent = b
      tr.append(c0, c1)
      return { tr, c0, c1 }
    }
    const r0 = makeRow('th', 'A', 'B')
    const r1 = makeRow('td', '1A', '1B')
    const r2 = makeRow('td', '2A', '2B')
    const r3 = makeRow('td', '3A', '3B')
    thead.appendChild(r0.tr)
    tbody.append(r1.tr, r2.tr, r3.tr)
    table.append(thead, tbody)
    root.appendChild(table)
    document.body.appendChild(root)
    cleanups.push(() => root.remove())

    const sel = new ReadingTableSelection(root, () => '| A | B |\n| --- | --- |\n| 1A | 1B |\n| 2A | 2B |\n| 3A | 3B |')
    cleanups.push(() => sel.dispose())

    const docWithStack = document as unknown as {
      elementsFromPoint?: (x: number, y: number) => Element[]
    }
    const origStack = docWithStack.elementsFromPoint
    let stack: Element[] = [r0.c0, r3.c0]
    docWithStack.elementsFromPoint = () => stack
    cleanups.push(() => { docWithStack.elementsFromPoint = origStack })

    const down = new MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 20, clientY: 16 })
    Object.defineProperty(down, 'pointerType', { value: 'mouse' })
    r0.c0.dispatchEvent(down)

    root.dispatchEvent(new Event('scroll'))
    await flushMicrotasks()
    // 顶部为粘滞表头 r0.c0，应穿透命中其下方的表体格 r3.c0
    expect(r0.c0.classList.contains(TABLE_REGION_CLASSES.tableRegionCell)).toBe(true)
    expect(r1.c0.classList.contains(TABLE_REGION_CLASSES.tableRegionCell)).toBe(true)
    expect(r2.c0.classList.contains(TABLE_REGION_CLASSES.tableRegionCell)).toBe(true)
    expect(r3.c0.classList.contains(TABLE_REGION_CLASSES.tableRegionCell)).toBe(true)
    expect(r3.c1.classList.contains(TABLE_REGION_CLASSES.tableRegionCell)).toBe(false)

    // 滚回仅剩表头自身：清除格区高亮
    stack = [r0.c0]
    root.dispatchEvent(new Event('scroll'))
    await flushMicrotasks()
    expect(r0.c0.classList.contains(TABLE_REGION_CLASSES.tableRegionCell)).toBe(false)

    const up = new MouseEvent('pointerup', { bubbles: true, button: 0 })
    Object.defineProperty(up, 'pointerType', { value: 'mouse' })
    document.dispatchEvent(up)
  })
})
