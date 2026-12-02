// @vitest-environment jsdom
// 阅读视图表格呈现契约（工单 #12）：
// - 表格是独立块种类（table），携带源锚点，与标题/段落同构
// - 渲染为真实 <table> 语义标签（markdown-it GFM），列对齐以内联样式保留
// - 只读：无输入控件、无 contenteditable（阅读视图除任务勾选外只读）
// - 转义管道 \| 渲染为字面 |（与 live 侧 GFM 拆分一致的单元格里呈单格）
// - 虚拟化下表格块按需挂载/回收（复用 #7 机制），滚动不重复解析
// - 双视图语义对拍：live 表格行装饰数 = reading 挂载表格行数（小文档全挂载）
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { splitReadingBlocks } from '../../src/webview/readingBlocks'
import {
  createReadingBlockElement,
  READING_CLASS_NAMES,
} from '../../src/webview/readingView'
import { VirtualReadingView } from '../../src/webview/readingVirtualView'
import { ReadingHorizontalScroll } from '../../src/webview/readingHorizontalScroll'
import { getReadingTableLayoutStats as layoutStats, ReadingTableLayout } from '../../src/webview/readingTable'
import * as tableHeightPlan from '../../src/webview/tableHeightPlan'
import { buildLivePreviewDecorations } from '../../src/webview/liveDecorations'
import { EditorSelection, Text } from '@codemirror/state'
import { LIVE_CLASS_NAMES } from '../../src/webview/liveDecorations'

const TABLE_DOC = [
  '# 表格样例',
  '',
  '| 名字 | 数量 |',
  '| --- | :---: |',
  '| 苹果 | 3 |',
  '| 香蕉\\|梨 | 4 |',
  '',
  '结尾。',
  '',
].join('\n')

describe('阅读块模型：表格独立成块', () => {
  it('格内换行显示为 br；行内代码字面；带属性的 br 净化后渲染（#568 规格差异改版）', () => {
    // 旧产品约束（带属性 HTML 一律字面）按 #565/#568 规格调整为「允许
    // 合规 HTML、仍拒绝执行与越权」：格内 `<br onclick=...>` 是完整行内
    // 片段（void 单标签）→ 净化渲染为换行，事件属性被第一道闸剥离；
    // 负向证据保留（onclick 不进场）
    const text = '| 上<br>下 | `a<br>b` |\n| --- | --- |\n| 甲<br/>乙<br />丙 | <br onclick="x()"> |'
    const table = splitReadingBlocks(text).find((b) => b.kind === 'table')!
    const el = createReadingBlockElement(table, text)
    expect(el.querySelectorAll('th')[0]!.querySelectorAll('br')).toHaveLength(1)
    expect(el.querySelectorAll('th')[1]!.textContent).toBe('a<br>b')
    expect(el.querySelectorAll('td')[0]!.querySelectorAll('br')).toHaveLength(2)
    // 带属性 br：渲染为换行元素，onclick 剥离（不再字面）
    const attrBr = el.querySelectorAll('td')[1]!.querySelector('br')
    expect(attrBr).not.toBeNull()
    expect(attrBr!.getAttribute('onclick')).toBeNull()
    expect(el.querySelectorAll('td')[1]!.textContent).not.toContain('<br')
  })
  it('表格切为 kind=table 的块，区间覆盖表头到末行，带源锚点', () => {
    const blocks = splitReadingBlocks(TABLE_DOC)
    const table = blocks.find((b) => b.kind === 'table')
    expect(table).toBeDefined()
    expect(table!.start).toBe(TABLE_DOC.indexOf('| 名字'))
    expect(table!.end).toBeGreaterThan(TABLE_DOC.indexOf('| 香蕉'))
    expect(blocks.map((b) => b.kind)).toEqual(['heading', 'table', 'paragraph'])
  })

  it('表格块渲染出真实 table/thead/tbody 语义标签与对齐样式', () => {
    const table = splitReadingBlocks(TABLE_DOC).find((b) => b.kind === 'table')!
    const el = createReadingBlockElement(table, TABLE_DOC)
    expect(el.querySelector('table')).not.toBeNull()
    expect(el.querySelector('thead th')).not.toBeNull()
    expect(el.querySelectorAll('tbody tr')).toHaveLength(2)
    // GFM 列对齐保留在内联样式（markdown-it 默认产物）
    const ths = Array.from(el.querySelectorAll('th'))
    expect(ths[1]!.getAttribute('style')).toContain('text-align:center')
  })

  it('转义管道渲染为字面 |（单格内容，不切列）', () => {
    const table = splitReadingBlocks(TABLE_DOC).find((b) => b.kind === 'table')!
    const el = createReadingBlockElement(table, TABLE_DOC)
    const rows = Array.from(el.querySelectorAll('tbody tr'))
    const escapedRow = rows.find((r) => r.textContent!.includes('香蕉'))
    expect(escapedRow).toBeDefined()
    const tds = Array.from(escapedRow!.querySelectorAll('td'))
    expect(tds[0]!.textContent).toBe('香蕉|梨')
    expect(tds).toHaveLength(2)
  })

  it('行内代码里的管道符不切列，表头与数据行均保留完整内容（#22）', () => {
    const text = [
      '| `键|名` | 普通 |',
      '| --- | --- |',
      '| `x|y` | z |',
      '| ``a|b`` | w |',
      '',
    ].join('\n')
    const table = splitReadingBlocks(text).find((b) => b.kind === 'table')
    expect(table).toBeDefined()
    const el = createReadingBlockElement(table!, text)
    expect(Array.from(el.querySelectorAll('thead th'), (th) => th.textContent)).toEqual(['键|名', '普通'])
    expect(Array.from(el.querySelectorAll('tbody tr'), (tr) =>
      Array.from(tr.querySelectorAll('td'), (td) => td.textContent),
    )).toEqual([['x|y', 'z'], ['a|b', 'w']])
  })

  it('表格块只读：无输入控件、无 contenteditable、无事件属性', () => {
    const table = splitReadingBlocks(TABLE_DOC).find((b) => b.kind === 'table')!
    const el = createReadingBlockElement(table, TABLE_DOC)
    expect(el.querySelectorAll('input, select, textarea, button')).toHaveLength(0)
    expect(el.querySelectorAll('[contenteditable]')).toHaveLength(0)
    expect(el.querySelector('table')!.getAttribute('onclick')).toBeNull()
  })

  it('表格块类名为稳定入口（vsidian-reading-table）', () => {
    const table = splitReadingBlocks(TABLE_DOC).find((b) => b.kind === 'table')!
    const el = createReadingBlockElement(table, TABLE_DOC)
    expect(el.classList.contains(READING_CLASS_NAMES.tableBlock)).toBe(true)
    expect(el.classList.contains(READING_CLASS_NAMES.block)).toBe(true)
  })
})

describe('虚拟化下的表格块', () => {
  let heightSpy: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    heightSpy = vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(36)
  })
  afterEach(() => {
    heightSpy.mockRestore()
  })

  function stubClientHeight(container: HTMLElement, h: number): void {
    Object.defineProperty(container, 'clientHeight', { value: h, configurable: true })
  }

  it('表格块与其他块同窗口挂载；滚动/重算不重复解析', () => {
    const container = document.createElement('div')
    container.className = READING_CLASS_NAMES.view
    document.body.appendChild(container)
    stubClientHeight(container, 400)
    const view = new VirtualReadingView(container, { bufferPx: 600 })
    view.setDocument(TABLE_DOC)
    // 小文档全量窗口内：表格块已挂载
    expect(container.querySelector(`.${READING_CLASS_NAMES.tableBlock} table`)).not.toBeNull()
    const parseBefore = view.getStats().parseCount
    view.handleScroll()
    view.updateNow()
    expect(view.getStats().parseCount).toBe(parseBefore)
    view.dispose()
  })

  it('大文档：表格块进入窗口才挂载，滚出即回收 DOM', () => {
    // 300 段铺垫 + 表格 + 300 段尾部（单行段落估计高 36px）
    const lines: string[] = []
    for (let i = 0; i < 300; i++) {
      lines.push(`第 ${i} 段铺垫文本`, '')
    }
    lines.push('| h1 | h2 |', '| --- | --- |', '| a | b |', '')
    for (let i = 0; i < 300; i++) {
      lines.push(`尾 ${i} 段收尾文本`, '')
    }
    const text = lines.join('\n')
    const container = document.createElement('div')
    container.className = READING_CLASS_NAMES.view
    document.body.appendChild(container)
    stubClientHeight(container, 400)
    const view = new VirtualReadingView(container, { bufferPx: 600 })
    view.setDocument(text)
    // 顶部窗口（约前 28 块）不含表格
    expect(container.querySelector(`.${READING_CLASS_NAMES.tableBlock}`)).toBeNull()
    // 滚到中部（表格附近：约 300*36=10800px）
    container.scrollTop = 10600
    view.updateNow()
    const tableEl = container.querySelector(`.${READING_CLASS_NAMES.tableBlock}`)
    expect(tableEl).not.toBeNull()
    expect((tableEl as HTMLElement).dataset['vsidianSrcStart']).toBe(String(text.indexOf('| h1 |')))
    // 滚回顶部：表格块回收
    container.scrollTop = 0
    view.updateNow()
    expect(container.querySelector(`.${READING_CLASS_NAMES.tableBlock}`)).toBeNull()
    view.dispose()
  })
})

const LONG_CELL = 'alpha beta gamma delta epsilon zeta eta theta iota kappa lambda'
const layoutDoc = (left: string, right: string) => `| 左 | 右 |\n| --- | --- |\n| ${left} | ${right} |`
const LAYOUT_DOC = layoutDoc('短', LONG_CELL)
const TABLE_WIDTH = 420
const widthsOf = (table: HTMLTableElement) => Array.from(table.querySelectorAll('col'), col => col.style.width)

class TableLayoutResizeObserver implements ResizeObserver {
  readonly observe = vi.fn()
  readonly unobserve = vi.fn()
  readonly disconnect = vi.fn()

  constructor(private readonly callback: ResizeObserverCallback) {}

  emit(target: HTMLTableElement, width: number): void {
    this.callback([{
      target, contentRect: new DOMRect(0, 0, width, 0),
      borderBoxSize: [], contentBoxSize: [], devicePixelContentBoxSize: [],
    }], this)
  }
}

function tableLayoutFixture() {
  const viewport = document.createElement('div')
  document.body.append(viewport)
  const scroll = new ReadingHorizontalScroll(viewport)
  const untrack = vi.spyOn(scroll, 'untrack')
  let observer!: TableLayoutResizeObserver
  vi.stubGlobal('ResizeObserver', class extends TableLayoutResizeObserver {
    constructor(callback: ResizeObserverCallback) {
      super(callback)
      observer = this
    }
  })
  const optimize = vi.spyOn(tableHeightPlan, 'optimizeTableHeight')
  const layout = new ReadingTableLayout(scroll)

  function mount(text = LAYOUT_DOC, source = splitReadingBlocks(text).find(b => b.kind === 'table')!, anchor?: string) {
    const block = createReadingBlockElement(source, text)
    const table = block.querySelector('table')!
    if (anchor !== undefined) table.dataset.vsidianTableFrom = anchor
    const firstCell = table.rows[0]!.cells[0]!
    Object.assign(firstCell.style, { fontSize: '16px', padding: '4px 6px', border: '1px solid' })
    viewport.append(block)
    layout.mountWithin(block, text)
    return {
      table, firstCell,
      resize: (width = TABLE_WIDTH) => observer.emit(table, width),
      release: () => { layout.releaseWithin(block); block.remove() },
    }
  }

  return { layout, viewport, scroll, untrack, observer, optimize, mount }
}

describe('阅读表格列宽缓存', () => {
  let f: ReturnType<typeof tableLayoutFixture>

  beforeEach(() => { f = tableLayoutFixture() })
  afterEach(() => {
    f.layout.dispose()
    f.scroll.dispose()
    f.viewport.remove()
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('表格滚出后以新 DOM 滚回：同度量下零解析、零优化并复用原宽度', () => {
    const first = f.mount()
    first.resize()
    expect(f.optimize).toHaveBeenCalledTimes(1)
    const widths = widthsOf(first.table)
    expect(widths.map(parseFloat)).toEqual([expect.any(Number), expect.any(Number)])
    expect(widths.every(width => width.endsWith('%'))).toBe(true)

    first.release()
    expect(first.table.isConnected).toBe(false)
    expect(f.observer.unobserve).toHaveBeenCalledWith(first.table)
    expect(f.untrack).toHaveBeenCalledWith(first.table)
    const before = layoutStats()
    const next = f.mount()
    expect(next.table).not.toBe(first.table)
    expect(widthsOf(next.table)).toEqual(widths)
    next.resize()
    first.resize() // 已回收块的迟到通知不再参与计算。
    expect(f.optimize).toHaveBeenCalledTimes(1)
    expect(widthsOf(next.table)).toEqual(widths)
    expect(layoutStats()).toEqual({
      ...before, planCacheHits: before.planCacheHits + 1, widthCacheHits: before.widthCacheHits + 1,
    })
  })

  it.each([
    ['可用宽度', 280, {}],
    ['字号', TABLE_WIDTH, { fontSize: '26px' }],
    ['格边距', TABLE_WIDTH, { paddingLeft: '38px' }],
  ])('滚回先预填旧宽度，%s变化后重新计算并更新缓存', (_label, width, style) => {
    const first = f.mount()
    first.resize()
    const beforeWidths = widthsOf(first.table)
    first.release()

    const next = f.mount()
    expect(widthsOf(next.table)).toEqual(beforeWidths)
    Object.assign(next.firstCell.style, style)
    const before = layoutStats()
    next.resize(width)
    expect(widthsOf(next.table)).not.toEqual(beforeWidths)
    const updated = widthsOf(next.table)
    next.resize(width)
    expect(f.optimize).toHaveBeenCalledTimes(2)
    expect(layoutStats()).toEqual({ ...before, optimizes: before.optimizes + 1 })
    next.release()

    const remounted = f.mount()
    expect(widthsOf(remounted.table)).toEqual(updated)
    Object.assign(remounted.firstCell.style, style)
    remounted.resize(width)
    expect(f.optimize).toHaveBeenCalledTimes(2)
  })

  it('折行切到单行再切回，已挂载表和单行期间重挂的表都沿用原布局', () => {
    const first = f.mount()
    first.resize()
    const widths = widthsOf(first.table)
    const before = layoutStats()
    f.layout.setMode('single-line')
    expect(widthsOf(first.table)).toEqual([])
    f.layout.setMode('wrap')
    first.resize()
    expect(widthsOf(first.table)).toEqual(widths)
    expect(f.optimize).toHaveBeenCalledTimes(1)
    expect(layoutStats().parses).toBe(before.parses)

    f.layout.setMode('single-line')
    first.release()
    const next = f.mount()
    expect(widthsOf(next.table)).toEqual([])
    f.layout.setMode('wrap')
    expect(widthsOf(next.table)).toEqual(widths)
    next.resize()
    expect(f.optimize).toHaveBeenCalledTimes(1)
    expect(layoutStats().parses).toBe(before.parses)
  })

  it('浮点宽度的表反复切回折行：不以整数 clientWidth 覆写，真正变宽才优化一次', () => {
    const first = f.mount()
    Object.defineProperty(first.table, 'clientWidth', { value: 420 })
    first.resize(419.5)
    const original = widthsOf(first.table)
    f.layout.setMode('single-line')
    f.layout.setMode('wrap')
    expect(widthsOf(first.table)).toEqual(original)
    first.resize(419.5)
    expect(f.optimize).toHaveBeenCalledTimes(1)

    f.layout.setMode('single-line')
    f.layout.setMode('wrap')
    expect(widthsOf(first.table)).toEqual(original)
    first.resize(400.25)
    first.resize(400.25)
    expect(f.optimize).toHaveBeenCalledTimes(2)
    expect(f.optimize.mock.lastCall?.[0].readability.availablePx).toBe(400.25)
  })

  it('折叠边框的冷表等 RO 精确宽度才优化一次，暖回切即时保留列宽', () => {
    f.layout.setMode('single-line')
    const first = f.mount()
    Object.assign(first.table.style, { borderCollapse: 'collapse', border: '1px solid' })
    Object.defineProperty(first.table, 'clientWidth', { value: 420 })
    const measure = vi.spyOn(first.table, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 419.5, 50))
    f.layout.setMode('wrap')
    expect(f.optimize).not.toHaveBeenCalled()
    expect(measure).not.toHaveBeenCalled()
    expect(f.observer.observe).toHaveBeenCalledWith(first.table)
    expect(widthsOf(first.table)).toEqual(['', ''])

    first.resize(418.5)
    expect(f.optimize).toHaveBeenCalledTimes(1)
    expect(f.optimize.mock.lastCall?.[0].readability.availablePx).toBe(418.5)
    const widths = widthsOf(first.table)
    expect(widths.map(parseFloat)).toEqual([expect.any(Number), expect.any(Number)])
    first.resize(418.5)
    expect(f.optimize).toHaveBeenCalledTimes(1)

    f.layout.setMode('single-line')
    f.layout.setMode('wrap')
    expect(widthsOf(first.table)).toEqual(widths)
    first.resize(418.5)
    expect(f.optimize).toHaveBeenCalledTimes(1)
  })

  it('同锚点的空表不命中列宽计划缓存，也不插入 colgroup', () => {
    const first = f.mount()
    first.resize()
    first.release()
    const empty = document.createElement('table')
    empty.dataset.vsidianTableFrom = first.table.dataset.vsidianTableFrom!
    empty.insertRow()
    const block = f.viewport.appendChild(document.createElement('div'))
    block.append(empty)

    const before = layoutStats()
    f.layout.mountWithin(block, LAYOUT_DOC)
    expect({ colgroups: empty.querySelectorAll('colgroup').length, stats: layoutStats() })
      .toEqual({ colgroups: 0, stats: before })
    expect(f.observer.observe).not.toHaveBeenCalledWith(empty)
  })

  it('setDocument 清空时立即使旧规划失效，恢复同文本仍复用格折行指标', () => {
    const first = f.mount()
    first.resize()
    const profile = f.optimize.mock.lastCall?.[1]?.tokenCache?.get(LONG_CELL)
    expect(profile).toBeDefined()
    first.release()
    f.layout.setDocument('')

    const before = layoutStats()
    f.layout.setDocument(LAYOUT_DOC)
    const restored = f.mount()
    expect(widthsOf(restored.table)).toEqual(['', ''])
    restored.resize()
    expect(layoutStats()).toEqual({ ...before, parses: before.parses + 1, optimizes: before.optimizes + 1 })
    expect(f.optimize.mock.lastCall?.[1]?.tokenCache?.get(LONG_CELL)).toBe(profile)
  })

  it('setDocument 收到等值的新全文串，滚回可直接预填列宽且零重算', () => {
    const first = f.mount()
    first.resize()
    const original = widthsOf(first.table)
    first.release()
    const before = layoutStats()
    const restoredText = Text.of(LAYOUT_DOC.split('\n')).toString()
    expect(restoredText).toBe(LAYOUT_DOC)
    f.layout.setDocument(restoredText)
    const restored = f.mount(restoredText)
    expect(widthsOf(restored.table)).toEqual(original)
    restored.resize()
    expect(layoutStats()).toEqual({
      ...before, planCacheHits: before.planCacheHits + 1, widthCacheHits: before.widthCacheHits + 1,
    })
  })

  it('缓存前复制规范化长格文本，不保留全文切片且内容含 CJK 和 Emoji', () => {
    const normalized = '这一列的内容🙂与行内标记🌱完整保留'
    const source = layoutDoc('短', `${normalized.slice(0, 8)}<!-- 注释 -->${normalized.slice(8)}`) +
      `\n\n${'非表格正文'.repeat(4096)}`
    const encode = vi.spyOn(TextEncoder.prototype, 'encode')
    f.mount(source).resize()
    expect(encode).toHaveBeenCalledWith(normalized)
    expect(encode).not.toHaveBeenCalledWith('短')
    expect(f.optimize.mock.lastCall?.[0].rows[1]?.cells).toEqual(['短', normalized])
    expect(f.optimize.mock.lastCall?.[1]?.tokenCache?.has(normalized)).toBe(true)
  })

  it('同一源偏移的新文本不复用旧列宽，但保留相同格文本的折行指标', () => {
    const first = f.mount()
    first.resize()
    const widths = widthsOf(first.table).map(parseFloat)
    expect(widths[0]).toBeLessThan(widths[1]!)
    const tokens = f.optimize.mock.lastCall?.[1]?.tokenCache
    const profile = tokens?.get(LONG_CELL)
    first.release()

    const before = layoutStats()
    const next = f.mount(layoutDoc(LONG_CELL, '短'))
    expect(next.table.getAttribute('data-vsidian-table-from'))
      .toBe(first.table.getAttribute('data-vsidian-table-from'))
    expect(widthsOf(next.table)).toEqual(['', ''])
    next.resize()
    const updated = widthsOf(next.table).map(parseFloat)
    expect(updated[0]).toBeGreaterThan(updated[1]!)
    expect(profile).toBeDefined()
    expect(f.optimize.mock.lastCall?.[1]?.tokenCache?.get(LONG_CELL)).toBe(profile)
    expect(layoutStats()).toEqual({ ...before, parses: before.parses + 1, optimizes: before.optimizes + 1 })
  })

  it('计划缓存满额时只淘汰一张最久未用的表，重访表刷新热序', () => {
    const capacity = tableHeightPlan.TABLE_OPT_TRACKED_TABLES
    const text = Array.from({ length: capacity + 1 }, (_, i) => `| ${i} | b |\n| --- | --- |`).join('\n\n')
    const blocks = splitReadingBlocks(text)
    const visit = (i: number, resize = false) => {
      const mounted = f.mount(text, blocks[i]!)
      if (resize) mounted.resize()
      mounted.release()
    }
    for (let i = 0; i < capacity; i++) visit(i, i === 0)
    const before = layoutStats()

    visit(0, true)
    visit(capacity)
    visit(0, true)
    visit(2)
    expect(f.optimize).toHaveBeenCalledTimes(1)
    expect(layoutStats()).toEqual({
      ...before, parses: before.parses + 1, planCacheHits: before.planCacheHits + 3,
      widthCacheHits: before.widthCacheHits + 2, evictions: before.evictions + 1,
    })
    visit(1)
    expect(layoutStats().parses).toBe(before.parses + 2)
    expect(layoutStats().evictions).toBe(before.evictions + 2)
  })

  it('折行指标缓存满额时只淘汰冷项，保留最近使用的格文本', () => {
    const first = f.mount()
    first.resize()
    const tokens = f.optimize.mock.lastCall?.[1]?.tokenCache
    const profile = tokens?.get('短')
    expect(profile).toBeDefined()
    // 从优化器的公开选项填到上限，后续由真实优化路径访问缓存。
    for (let i = 0; tokens!.size < tableHeightPlan.TABLE_OPT_CACHE_ROWS; i++) {
      tokens!.set(`占位${i}`, profile!)
    }
    // 普通读取不改变 Map 热序；由优化器真实重访格文本时才续热。
    const oldest = tokens!.keys().next().value
    tokens!.get(oldest!)
    expect(tokens!.keys().next().value).toBe(oldest)
    first.resize(TABLE_WIDTH - 1)
    first.release()

    f.mount(layoutDoc('新', LONG_CELL)).resize()
    expect(tokens!.size).toBe(tableHeightPlan.TABLE_OPT_CACHE_ROWS)
    expect(tokens!.has('占位0')).toBe(false)
    expect(tokens!.has('占位1')).toBe(true)
    expect(tokens!.get('短')).toBe(profile)
  })

  it('dispose 断开观察、解绑表格并清空两层缓存', () => {
    const first = f.mount()
    first.resize()
    const tokens = f.optimize.mock.lastCall?.[1]?.tokenCache
    f.layout.setMode('single-line')
    f.untrack.mockClear()
    f.layout.dispose()

    expect(f.observer.disconnect).toHaveBeenCalledTimes(1)
    expect(f.untrack).toHaveBeenCalledWith(first.table)
    expect(tokens?.size).toBe(0)
    f.layout.setMode('wrap')
    expect(widthsOf(first.table)).toEqual([])
    // 用同文档新 DOM 验证 dispose 已丢弃旧计划。
    expect(widthsOf(f.mount().table)).toEqual(['', ''])
  })

  it('无源锚点的表格、没有行或没有列的空表不创建列宽计划', () => {
    const block = document.createElement('div')
    block.innerHTML = '<table><tr><th>原生表格</th></tr></table>' +
      '<table data-vsidian-table-from="0"></table><table data-vsidian-table-from="1"><tr></tr></table>'
    f.viewport.append(block)
    f.layout.mountWithin(block, '')
    expect(block.querySelectorAll('colgroup')).toHaveLength(0)
    expect(f.observer.observe).not.toHaveBeenCalled()
    f.layout.setMode('single-line')
    f.layout.setMode('wrap')
    expect(block.querySelectorAll('colgroup')).toHaveLength(0)
    expect(f.observer.observe).not.toHaveBeenCalled()
    f.layout.releaseWithin(block)
  })

  it('空锚点的不同表不共用计划', () => {
    const text = `${LAYOUT_DOC}\n\n${layoutDoc(LONG_CELL, '短')}`
    const [a, b] = splitReadingBlocks(text).filter(block => block.kind === 'table')
    const first = f.mount(text, a, '')
    first.resize()
    const [short, long] = widthsOf(first.table).map(parseFloat)
    expect(short).toBeLessThan(long!)
    first.release()

    const next = f.mount(text, b, '')
    expect(widthsOf(next.table)).toEqual(['', ''])
    next.resize()
    const [left, right] = widthsOf(next.table).map(parseFloat)
    expect(left).toBeGreaterThan(right!)
  })

  it('已观察的表失去首格后，迟到的尺寸通知不抛错也不再优化', () => {
    const first = f.mount()
    first.resize()
    first.table.deleteRow(0)
    first.table.deleteRow(0)
    expect(() => first.resize(TABLE_WIDTH - 1)).not.toThrow()
    expect(f.optimize).toHaveBeenCalledTimes(1)
  })
})

describe('双视图表格语义对拍（小文档全挂载）', () => {
  it('live 表格行装饰数与 reading 表格行数一致', () => {
    const live = buildLivePreviewDecorations(
      Text.of(TABLE_DOC.split('\n')),
      EditorSelection.single(0),
    )
    let liveTableLines = 0
    live.between(0, TABLE_DOC.length, (_f, _t, value) => {
      const cls = (value.spec as { class?: string })['class'] ?? ''
      if (cls.split(' ').includes(LIVE_CLASS_NAMES.tableLine)) {
        liveTableLines += 1
      }
    })
    const table = splitReadingBlocks(TABLE_DOC).find((b) => b.kind === 'table')!
    const el = createReadingBlockElement(table, TABLE_DOC)
    const readingRows = el.querySelectorAll('tr').length // thead 1 + tbody 2
    expect(liveTableLines).toBe(4)
    expect(readingRows).toBe(3)
    // 4 行 = 表头 + 分隔 + 2 数据行；阅读侧分隔行不渲染为行 → 4-1=3
    expect(liveTableLines - 1).toBe(readingRows)
  })
})

// ---- #296 二轮：引用内表格前缀残缺 → reading 同口径整表回退源码 ----

describe('引用表格前缀残缺的 reading 回退（#296 二轮）', () => {
  it('数据行缺 > 的引用表：不渲染半张表，按源文呈现', () => {
    const text = '前文\n\n> | 甲 | 乙 |\n> | --- | --- |\n| 丙 | 丁 |\n\n后文'
    const blocks = splitReadingBlocks(text)
    const tableBlocks = blocks.filter((b) => b.kind === 'table')
    expect(tableBlocks).toHaveLength(0)
    // 受影响表按源文呈现（markdown-it 会把残缺行踢出留半张表头表）
    const sourceBlock = blocks.find((b) => b.html.includes('| 甲 | 乙 |'))
    expect(sourceBlock).toBeDefined()
    expect(sourceBlock!.html).not.toContain('<table>')
  })

  it('完好引用表与顶层表不受回退判定影响', () => {
    const intact = '前文\n\n> | 甲 | 乙 |\n> | --- | --- |\n> | 丙 | 丁 |\n\n后文'
    // 引用表在 reading 是 blockquote 块（表嵌其内），顶层表是 table 块
    const quote = splitReadingBlocks(intact).find((b) => b.kind === 'blockquote')
    expect(quote).toBeDefined()
    const el = createReadingBlockElement(quote!, intact)
    expect(el.querySelectorAll('th')).toHaveLength(2)
    expect(el.querySelectorAll('td')).toHaveLength(2)
    const top = '前文\n\n| 甲 | 乙 |\n| --- | --- |\n| 丙 | 丁 |\n\n后文'
    const topTable = splitReadingBlocks(top).find((b) => b.kind === 'table')
    expect(topTable).toBeDefined()
    expect(createReadingBlockElement(topTable!, top).querySelectorAll('td'))
      .toHaveLength(2)
  })

  it('lazy 分隔行（合法形态）不触发回退', () => {
    const text = '> | 甲 | 乙 |\n| --- | --- |\n> | 丙 | 丁 |'
    // markdown-it 不认 lazy 分隔行（不成表）——该形态在 reading 天然为
    // 段落，不因回退判定产生额外 table 块
    expect(splitReadingBlocks(text).filter((b) => b.kind === 'table')).toHaveLength(0)
  })
})

describe('「块内表格渲染」设置不影响 reading（#296 六轮用户决策）', () => {
  // 用户口径：reading 模式原行为就是渲染且无风险，设置只管 live 网格化。
  // 通道已拆除（splitReadingBlocks 单参）——经类型擦除传入关闭值，运行时
  // 必须被忽略；若有人重建 containerTableSource 通道本组转红
  const splitWithLegacyOpt = splitReadingBlocks as unknown as (
    text: string, opts?: { containerTableSource?: boolean },
  ) => ReturnType<typeof splitReadingBlocks>

  it('即使传入关闭值，引用内表格仍按 markdown-it 原生渲染', () => {
    const text = '前文\n\n> | 甲 | 乙 |\n> | --- | --- |\n> | 丙 | 丁 |\n\n后文'
    const quote = splitWithLegacyOpt(text, { containerTableSource: false })
      .find((b) => b.kind === 'blockquote')
    expect(quote).toBeDefined()
    const el = createReadingBlockElement(quote!, text)
    expect(el.querySelectorAll('th')).toHaveLength(2)
    expect(el.textContent).not.toContain('| 甲 | 乙 |')
  })

  it('列表内表格同样始终渲染，顶层表不受影响', () => {
    const text = '前文\n\n- | 甲 | 乙 |\n  | --- | --- |\n  | 丙 | 丁 |\n\n| 顶 | 层 |\n| --- | --- |\n| a | b |\n\n后文'
    const blocks = splitWithLegacyOpt(text, { containerTableSource: false })
    const list = blocks.find((b) => b.kind === 'list')
    expect(list).toBeDefined()
    expect(createReadingBlockElement(list!, text).querySelectorAll('th')).toHaveLength(2)
    const top = blocks.find((b) => b.kind === 'table')
    expect(top).toBeDefined()
    expect(createReadingBlockElement(top!, text).querySelectorAll('td')).toHaveLength(2)
  })
})
