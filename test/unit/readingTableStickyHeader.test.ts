// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  computeStickyTableHeaderOffset,
  MIN_STICKY_TABLE_BODY_VIEWPORT_PX,
  ReadingTableStickyHeader,
} from '../../src/webview/readingTableStickyHeader'

const inTable = {
  viewportTop: 50, viewportBottom: 500, tableTop: -152,
  tableBottom: 700, naturalHeaderTop: -150, headerHeight: 24, hasBodyRows: true,
}
const inactive = { active: false, offsetPx: 0 }

describe('冻结表头的几何边界', () => {
  it.each([
    ['未滚到表头', { tableTop: 69, naturalHeaderTop: 70 }],
    ['与视口顶对齐', { tableTop: 49, naturalHeaderTop: 50 }],
    ['半像素以内', { tableTop: 49, naturalHeaderTop: 49.75 }],
    ['表尾已经滚出', { tableBottom: 50 }],
    ['表尚未进入视口', { tableTop: 500, naturalHeaderTop: 501 }],
    ['无数据行', { hasBodyRows: false }],
    ['隐藏表头', { headerHeight: 0 }],
    ['空视口', { viewportBottom: 50 }],
    ['表不够高', { tableBottom: -125.5 }],
    ['表头不小于视口', { headerHeight: 450 }],
    ['表头高出视口', { headerHeight: 520 }],
    ['表体剩余可读空间不足门槛', { headerHeight: 450 - MIN_STICKY_TABLE_BODY_VIEWPORT_PX + 1 }],
  ])('%s时不冻结', (_reason, input) => {
    expect(computeStickyTableHeaderOffset({ ...inTable, ...input })).toEqual(inactive)
  })

  it('刚好留出最小可读表体空间时仍可冻结', () => {
    expect(computeStickyTableHeaderOffset({
      ...inTable,
      headerHeight: 450 - MIN_STICKY_TABLE_BODY_VIEWPORT_PX,
    })).toEqual({ active: true, offsetPx: 200 })
  })

  it('表内滚动时贴顶，保留半像素的有效位移', () => {
    expect(computeStickyTableHeaderOffset(inTable)).toEqual({ active: true, offsetPx: 200 })
    expect(computeStickyTableHeaderOffset({ ...inTable, tableTop: 48.5, naturalHeaderTop: 49.5 }))
      .toEqual({ active: true, offsetPx: 0.5 })
  })

  it('表尾托住表头并向下取整，不撑高横向滚动容器', () => {
    const input = { ...inTable, tableBottom: 67.75 }
    const result = computeStickyTableHeaderOffset(input)
    expect(result).toEqual({ active: true, offsetPx: 193 })
    expect(input.naturalHeaderTop + result.offsetPx + input.headerHeight).toBe(67)
  })
})

const stuckClass = 'vsidian-reading-table-header-stuck'
const box = (top: number, height: number) => new DOMRect(0, top, 240, height)

function fixture() {
  const viewport = document.createElement('div')
  viewport.className = 'vsidian-view-reading'
  document.body.append(viewport)
  const viewportRect = vi.spyOn(viewport, 'getBoundingClientRect').mockReturnValue(box(50, 450))
  return { viewport, viewportRect, scroll: () => viewport.dispatchEvent(new Event('scroll')) }
}

function makeTable(block: HTMLElement, hasBodyRows = true) {
  block.insertAdjacentHTML('beforeend', `<table data-vsidian-table-from="0">
    <thead><tr><th>Header</th></tr></thead><tbody>${hasBodyRows ? '<tr><td>Body</td></tr>' : ''}</tbody>
  </table>`)
  const table = block.querySelector<HTMLTableElement>(':scope > table')!
  const header = table.tHead!
  let top = -150
  const tableRect = vi.spyOn(table, 'getBoundingClientRect').mockImplementation(() => box(top - 2, 852))
  const headerRect = vi.spyOn(header, 'getBoundingClientRect').mockImplementation(() => {
    const [, y] = header.style.translate.split(/\s+/)
    const offset = Number.parseFloat(y ?? '') || 0
    return box(top + offset, 24)
  })
  return { table, header, tableRect, headerRect, setTop: (value: number) => { top = value } }
}

function expectStuck(header: HTMLElement, offset: number) {
  expect(header.classList.contains(stuckClass)).toBe(offset > 0)
  expect(header.style.translate).toBe(offset ? `0 ${offset}px` : '')
  expect(header.style.transform).toBe('')
}

afterEach(() => {
  document.body.replaceChildren()
  vi.unstubAllGlobals()
})

describe('ReadingTableStickyHeader', () => {
  it('虚拟块挂入后随滚动同步冻结，反推自然坐标而不振荡，离开表尾后还原', () => {
    const { viewport, scroll } = fixture()
    const sticky = new ReadingTableStickyHeader(viewport)
    const block = document.createElement('div')
    const { header, setTop } = makeTable(block)
    sticky.mountWithin(block) // 虚拟阅读视图先登记、后插入块。
    scroll()
    expectStuck(header, 0)
    viewport.append(block)
    scroll()
    expectStuck(header, 200)
    scroll()
    expectStuck(header, 200)
    setTop(-205.5)
    scroll()
    expectStuck(header, 255.5)
    setTop(-810)
    scroll()
    expectStuck(header, 0)
    sticky.dispose()
  })

  it('只处理主阅读容器内有数据行的 Markdown 表格', () => {
    const { viewport, scroll } = fixture()
    const sticky = new ReadingTableStickyHeader(viewport)
    const block = document.createElement('blockquote')
    const raw = document.createElement('div')
    raw.className = 'vsidian-reading-html'
    const empty = document.createElement('div')
    const embed = document.createElement('div')
    embed.className = 'vsidian-view-reading'
    block.append(raw, empty, embed)
    viewport.append(block)
    const markdown = makeTable(block)
    const html = makeTable(raw)
    const headerOnly = makeTable(empty, false)
    const nested = makeTable(embed)
    sticky.mountWithin(block)
    scroll()
    expectStuck(markdown.header, 200)
    for (const excluded of [html, headerOnly, nested]) {
      expectStuck(excluded.header, 0)
      expect(excluded.tableRect).not.toHaveBeenCalled()
    }
    sticky.releaseWithin(block)
    expectStuck(markdown.header, 0)
    markdown.tableRect.mockClear()
    scroll()
    expect(markdown.tableRect).not.toHaveBeenCalled()
    sticky.dispose()
  })

  it('关闭后立即清理且不测量，重新打开立即恢复，销毁后不再响应滚动', () => {
    const { viewport, viewportRect, scroll } = fixture()
    const { header } = makeTable(viewport)
    const sticky = new ReadingTableStickyHeader(viewport)
    sticky.mountWithin(viewport)
    sticky.refresh()
    expectStuck(header, 200)
    sticky.setEnabled(false)
    expectStuck(header, 0)
    viewportRect.mockClear()
    scroll()
    sticky.refresh()
    expect(viewportRect).not.toHaveBeenCalled()
    sticky.setEnabled(true)
    expectStuck(header, 200)
    sticky.dispose()
    expectStuck(header, 0)
    viewportRect.mockClear()
    scroll()
    expect(viewportRect).not.toHaveBeenCalled()
  })

  it('先读齐几何再更新表头，卸载时解除观察，销毁后忽略迟到调用', () => {
    const { viewport, viewportRect, scroll } = fixture()
    const addListener = vi.spyOn(viewport, 'addEventListener')
    const observe = vi.fn()
    const unobserve = vi.fn()
    const disconnect = vi.fn()
    let resize!: () => void
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: () => void) { resize = callback }
      observe = observe
      unobserve = unobserve
      disconnect = disconnect
    })
    const sticky = new ReadingTableStickyHeader(viewport)
    const a = document.createElement('div')
    const b = document.createElement('div')
    viewport.append(a, b)
    const first = makeTable(a)
    const second = makeTable(b)
    second.headerRect.mockImplementationOnce(() => {
      expectStuck(first.header, 0)
      return box(-150, 24)
    })
    sticky.mountWithin(a)
    sticky.mountWithin(b)
    expect(observe.mock.calls).toEqual([[viewport], [first.table], [second.table]])
    resize()
    expectStuck(first.header, 200)
    expectStuck(second.header, 200)
    sticky.releaseWithin(a)
    expect(unobserve).toHaveBeenCalledWith(first.table)
    sticky.dispose()
    expect(disconnect).toHaveBeenCalledOnce()
    expectStuck(second.header, 0)

    addListener.mockClear()
    observe.mockClear()
    unobserve.mockClear()
    viewportRect.mockClear()
    second.tableRect.mockClear()
    second.headerRect.mockClear()
    sticky.setEnabled(true)
    sticky.mountWithin(b)
    sticky.refresh()
    resize()
    scroll()
    expectStuck(second.header, 0)
    sticky.releaseWithin(b)
    expect(addListener).not.toHaveBeenCalled()
    expect(observe).not.toHaveBeenCalled()
    expect(unobserve).not.toHaveBeenCalled()
    expect(viewportRect).not.toHaveBeenCalled()
    expect(second.tableRect).not.toHaveBeenCalled()
    expect(second.headerRect).not.toHaveBeenCalled()
  })

  it('视口变矮使高表头无可读空间时降级自然滚动，拉高后自动恢复冻结', () => {
    let viewportHeight = 450
    let resize!: () => void
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: () => void) { resize = callback }
      observe = vi.fn()
      unobserve = vi.fn()
      disconnect = vi.fn()
    })
    const viewport = document.createElement('div')
    viewport.className = 'vsidian-view-reading'
    document.body.append(viewport)
    vi.spyOn(viewport, 'getBoundingClientRect').mockImplementation(() => box(50, viewportHeight))
    const block = document.createElement('div')
    viewport.append(block)
    block.insertAdjacentHTML('beforeend', `<table data-vsidian-table-from="0">
      <thead><tr><th>Tall Header</th></tr></thead><tbody><tr><td>Body</td></tr></tbody>
    </table>`)
    const table = block.querySelector<HTMLTableElement>(':scope > table')!
    const header = table.tHead!
    vi.spyOn(table, 'getBoundingClientRect').mockImplementation(() => box(-152, 900))
    vi.spyOn(header, 'getBoundingClientRect').mockImplementation(() => {
      const [, y] = header.style.translate.split(/\s+/)
      const offset = Number.parseFloat(y ?? '') || 0
      return box(-150 + offset, 220)
    })

    const sticky = new ReadingTableStickyHeader(viewport)
    sticky.mountWithin(block)
    sticky.refresh()
    expectStuck(header, 200)

    viewportHeight = 250 // 250 - 220 = 30 < 48：退回自然滚动
    resize()
    expectStuck(header, 0)

    viewportHeight = 450 // 拉高恢复足够表体空间：自动重新冻结
    resize()
    expectStuck(header, 200)
    sticky.dispose()
  })
})
