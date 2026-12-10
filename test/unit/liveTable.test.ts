// @vitest-environment jsdom
import { installLocale } from '../../src/shared/i18n'
import { zhCn } from '../../src/shared/locales/zh-cn'

// #94 起文案经 t() 取词：装配生产中文包，断言与字典同源
installLocale('zh-cn', zhCn)
// 表格单元格编辑契约（工单 #12/#42）：live 网格装饰 + 编辑链路 + 权威回读。
//
// 核心断言（用户可观察行为，非实现复述）：
// - 装饰：表格行/单元格/管道符/对齐的稳定类名；安全表格的活动格也保留网格，
//   原文零长度格用定位 widget；编辑清空后保留填充空格承载原生输入
// - 编辑链路：视图单元格输入（CM6 事务）→ edit.request → 宿主权威文档
//   → 保存回读（getText）→ 以权威文本重建装饰与编辑后呈现一致
// - 键入 | 自动转义 \|；代码 span 内不转义；\ 之后不重复转义
// - 撤销一次 = 撤销一次单元格提交（宿主权威栈经 history.request 回流）
// - 外部变更（另一面板改同一表格）经统一 doc.changed 链路应用
// - IME 组合期间外部增量缓冲、组合上屏后对账不丢输入（复用 #3 链路）
// - 真冲突进入暂停并保留输入（conflict.report），不静默丢字
// - 增量装饰与全量重建对拍一致（RangeSet.eq）
// - 千行单表：装饰构建/单格编辑增量在宽松时限内完成且写回正确
import { describe, it, expect, vi } from 'vitest'
import { Compartment, EditorSelection, EditorState, RangeSet, StateEffect, Text, type Extension } from '@codemirror/state'
import { EditorView, keymap } from '@codemirror/view'
import { defaultKeymap, deleteCharBackward, deleteCharForward } from '@codemirror/commands'
import type { DecorationSet } from '@codemirror/view'
import {
  LIVE_CLASS_NAMES,
  buildLivePreviewDecorations,
  getTableGridStats,
  liveDecorationsField,
  livePreviewDecorations,
  tableCompositionPreview,
  tableCompositionSettled,
  tableContainerRenderFacet,
  tableNodeClosest,
} from '../../src/webview/liveDecorations'
import { metricsCompartment, tableMetricsFacet } from '../../src/webview/tableMetrics'
import {
  TABLE_OPT_TRACKED_TABLES,
  applyTableHeightPlan,
  getTableOptimizeStats,
  tableMetricsSig,
  type TableHeightPlanPayload,
} from '../../src/webview/tableHeightPlan'
import { requestTableReworkOptimize, tableHeightScheduler } from '../../src/webview/tableHeightScheduler'
import { setTableRegion, tableRegionField } from '../../src/webview/tableRegionSelection'
import { blankRowInputPlan, tableEditing, tablePipeKeyHandler, tableRowsAt } from '../../src/webview/tableEditing'
import { planTableRegionPaste } from '../../src/webview/tableRegion'
import { splitTableRowCells, tableRowCellsForColumns } from '../../src/shared/tableCells'
import { splitReadingBlocks } from '../../src/webview/readingBlocks'
import { createReadingBlockElement } from '../../src/webview/readingView'
import { WebviewSyncController, type VsCodeBridge } from '../../src/webview/syncController'
import { DocumentSession, type HostDocumentPort, type SessionNotice } from '../../src/host/documentSession'
import type { HostToWebview, SerChange, WebviewToHost } from '../../src/shared/protocol'

if (typeof Range !== 'undefined' && Range.prototype.getClientRects === undefined) {
  ;(Range.prototype as unknown as { getClientRects(): DOMRectList }).getClientRects =
    () => [] as unknown as DOMRectList
  ;(Range.prototype as unknown as { getBoundingClientRect(): DOMRect }).getBoundingClientRect =
    () => new DOMRect(0, 0, 0, 0)
}

const DOC_URI = 'file:///d%3A/notes/table.md'

const TABLE_DOC = [
  '# 表格样例',
  '',
  '| 名字 | 数量 |',
  '| --- | :---: |',
  '| 苹果 | 3 |',
  '| `x|y` | 4 |',
  '',
  '普通段落。',
  '',
].join('\n')

// ---- 断言辅助（集合级读取，同 liveDecorations.test.ts 方向） ----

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

function textsFor(set: DecorationSet, cls: string, doc: string): string[] {
  return collect(set)
    .filter((i) => i.cls?.split(' ').includes(cls))
    .map((i) => (i.to > i.from ? doc.slice(i.from, i.to) : `@${i.from}`))
}

function build(doc: string, selection: { anchor: number; head?: number } = { anchor: 0 }): DecorationSet {
  return buildLivePreviewDecorations(
    Text.of(doc.split('\n')),
    EditorSelection.single(selection.anchor, selection.head ?? selection.anchor),
  )
}

// ---- 装饰契约 ----

describe('live 表格装饰', () => {
  it('跨过安全表格的非空选区不露出分隔行源码标记', () => {
    const doc = '前文\n\n| A | B | C |\n| --- | --- | --- |\n| 带 | s是 | 送 |\n\n后文'
    const selection = EditorSelection.single(1, doc.indexOf('后文') + 1)
    const set = buildLivePreviewDecorations(Text.of(doc.split('\n')), selection)
    expect(textsFor(set, LIVE_CLASS_NAMES.tableGridRow, doc)).toHaveLength(2)
    const delimiterAt = doc.indexOf('| --- | --- | --- |')
    expect(collect(set).some((item) => item.from === delimiterAt &&
      item.cls?.split(' ').includes(LIVE_CLASS_NAMES.tableGridDelimiter))).toBe(true)
  })

  it('表外拖选可横跨表格；端点落在隐藏结构上收缩到最近内容边界（#57）', () => {
    const doc = '前文\n\n| A | B | C |\n| --- | --- | --- |\n| 带 | s是 | 送 |\n\n后文'
    const view = makeEditView(doc, 1)
    // 表外 anchor → 表外 head（视觉跨过整表）：不再截断在表格边界
    view.dispatch({ selection: EditorSelection.single(1, doc.indexOf('后文') + 1),
      userEvent: 'select.pointer' })
    expect(view.state.selection.main.anchor).toBe(1)
    expect(view.state.selection.main.head).toBe(doc.indexOf('后文') + 1)
    // head 落在分隔行（隐藏结构）：前向选区收缩到上一内容行末格内容尾
    const delimiterAt = doc.indexOf('| --- | --- | --- |')
    const headerAt = doc.indexOf('| A | B | C |')
    view.dispatch({ selection: EditorSelection.single(1, delimiterAt + 3),
      userEvent: 'select.pointer' })
    expect(view.state.selection.main.head).toBe(headerAt + '| A | B | C |'.length - 2)
    // 反向（表后 anchor）落在分隔行：收缩到下一内容行首格内容首
    const after = doc.indexOf('后文') + 1
    const rowAt = doc.indexOf('| 带 | s是 | 送 |')
    view.dispatch({ selection: EditorSelection.single(after, delimiterAt + 3),
      userEvent: 'select.pointer' })
    expect(view.state.selection.main.head).toBe(rowAt + 2)
    // head 落在可见格内容上：保持原位（选区反馈与实际内容一致）
    const sentAt = rowAt + doc.slice(rowAt).indexOf('送')
    view.dispatch({ selection: EditorSelection.single(1, sentAt),
      userEvent: 'select.pointer' })
    expect(view.state.selection.main.head).toBe(sentAt)
    view.destroy()
  })

  it('键盘扩选覆盖整表后删除：整表块移除，前后正文按选区保留（#57）', () => {
    const doc = '前文\n\n| A | B | C |\n| --- | --- | --- |\n| 带 | s是 | 送 |\n\n后文'
    const view = makeEditView(doc, 1)
    const head = doc.indexOf('后文') + 1
    view.dispatch({ selection: EditorSelection.single(1, head), userEvent: 'select' })
    deleteCharBackward(view)
    expect(view.state.doc.toString()).toBe(doc.slice(0, 1) + doc.slice(head))
    view.destroy()
  })

  it('中间空格连续退格不删填充（空白透明），再输入仍包在中列网格标记中', () => {
    const doc = '| 带 |  | 送 |\n| --- | --- | --- |\n| 左 | 右 | 末 |'
    const line = doc.split('\n')[0]!
    const middle = splitTableRowCells(line, 0)[1]!
    const view = makeEditView(doc, middle.contentFrom)
    deleteCharBackward(view)
    deleteCharBackward(view)
    // 2026-09-28 语义变更：空内容格的源码填充对用户透明——连续退格不得
    // 删掉填充空白（旧行为删到 | 带 | | 送 | 已被用户报告否定）
    expect(view.state.doc.line(1).text).toBe('| 带 |  | 送 |')
    const at = view.state.selection.main.head
    view.dispatch({ changes: { from: at, insert: '是' },
      selection: { anchor: at + 1 }, userEvent: 'input.type' })
    expect(view.state.doc.line(1).text).toBe('| 带 |  是| 送 |')
    expect(view.state.selection.main.assoc).toBe(-1)
    const rendered = view.state.field(liveDecorationsField).decos
    const rebuilt = buildLivePreviewDecorations(view.state.doc, view.state.selection)
    expect(RangeSet.eq([rendered], [rebuilt])).toBe(true)
    const cells = view.contentDOM.querySelectorAll<HTMLElement>('.vsidian-table-grid-row')[0]!
      .querySelectorAll<HTMLElement>(':scope > .vsidian-table-grid-cell')
    expect(cells).toHaveLength(3)
    expect(cells[1]!.textContent).toContain('是')
    for (let i = 0; i < 8; i++) {
      const at = view.state.selection.main.head
      view.dispatch({ changes: { from: at, insert: 's' },
        selection: { anchor: at + 1 }, userEvent: 'input.type' })
      const current = view.state.doc.line(1)
      const columns = splitTableRowCells(current.text, current.from)
      expect(view.state.selection.main.head).toBeLessThanOrEqual(columns[1]!.contentTo)
      expect(current.text.slice(columns[2]!.contentFrom - current.from,
        columns[2]!.contentTo - current.from)).toBe('送')
    }
    expect(view.state.doc.line(1).text).toBe('| 带 |  是ssssssss| 送 |')
    expect(view.state.selection.main.assoc).toBe(-1)
    view.destroy()
  })

  it('表格各行带稳定行级类：表头/分隔/数据行区分', () => {
    const set = build(TABLE_DOC)
    // 4 行表格（header、delimiter、2 数据行）；行级装饰零宽 → @行首
    expect(textsFor(set, LIVE_CLASS_NAMES.tableLine, TABLE_DOC)).toHaveLength(4)
    expect(textsFor(set, LIVE_CLASS_NAMES.tableHeaderLine, TABLE_DOC)).toHaveLength(1)
    expect(textsFor(set, LIVE_CLASS_NAMES.tableDelimiterLine, TABLE_DOC)).toHaveLength(1)
    // 表格外（标题/段落行首 0 与'普通段落'处）无表格行类
    const tableLineAt = new Set(
      collect(set)
        .filter((i) => i.cls?.split(' ').includes(LIVE_CLASS_NAMES.tableLine))
        .map((i) => i.from),
    )
    expect(tableLineAt.has(0)).toBe(false)
    expect(tableLineAt.has(TABLE_DOC.indexOf('普通段落'))).toBe(false)
  })

  it('单元格内容 mark 覆盖 trim 后内容；GFM 拆分：代码内管道不切分', () => {
    const set = build(TABLE_DOC)
    expect(textsFor(set, LIVE_CLASS_NAMES.tableCell, TABLE_DOC)).toEqual([
      '名字',
      '数量',
      '苹果',
      '3',
      '`x|y`',
      '4',
    ])
    expect(textsFor(set, LIVE_CLASS_NAMES.tableCellHeader, TABLE_DOC)).toEqual(['名字', '数量'])
  })

  it('列对齐：分隔行声明的对齐以稳定类落到各单元格', () => {
    const set = build(TABLE_DOC)
    expect(textsFor(set, LIVE_CLASS_NAMES.tableAlign('center'), TABLE_DOC)).toEqual([
      '数量',
      '3',
      '4',
    ])
    expect(textsFor(set, LIVE_CLASS_NAMES.tableAlign('left'), TABLE_DOC)).toEqual([])
    expect(textsFor(set, LIVE_CLASS_NAMES.tableAlign('right'), TABLE_DOC)).toEqual([])
  })

  it('管道符带分隔样式类：数据行的全部裸管道符（含首尾边界）', () => {
    const set = build(TABLE_DOC)
    const rowFrom = TABLE_DOC.indexOf('| 苹果 | 3 |')
    const pipes = collect(set)
      .filter(
        (i) =>
          i.cls?.split(' ').includes(LIVE_CLASS_NAMES.tablePipe) &&
          i.from >= rowFrom &&
          i.from < rowFrom + 10,
      )
      .sort((a, b) => a.from - b.from)
    expect(pipes.map((p) => TABLE_DOC[p.from])).toEqual(['|', '|', '|'])
  })

  it('非空表格行没有独立输入 widget 或源区间替换', () => {
    const set = build(TABLE_DOC)
    expect(collect(set).some((i) => i.cls === '__widget__' || i.cls === undefined)).toBe(false)
  })

  it('单元格内行内格式装饰照常发射（粗体等）', () => {
    const doc = '| a | b |\n| --- | --- |\n| **粗** | c |\n'
    const set = build(doc)
    expect(textsFor(set, LIVE_CLASS_NAMES.strong, doc)).toEqual(['粗'])
  })

  it('frontmatter 内的管道行不作表格装饰（两视图共用头块边界）', () => {
    const doc = '---\n| a | b |\n| --- | --- |\n---\n\n正文\n'
    const set = build(doc)
    expect(textsFor(set, LIVE_CLASS_NAMES.tableLine, doc)).toHaveLength(0)
  })

  it('活动单元格仍留在完整网格内，原文编辑和选区切换不改其他格', () => {
    const at = TABLE_DOC.indexOf('苹果')
    const view = new EditorView({
      parent: document.body.appendChild(document.createElement('div')),
      state: EditorState.create({ doc: TABLE_DOC, extensions: [livePreviewDecorations] }),
    })
    const rows = [...view.contentDOM.querySelectorAll<HTMLElement>('.vsidian-table-grid-row')]
    expect(rows).toHaveLength(3)
    expect(rows[0]?.dataset['vsidianTableRow']).toBe('header')
    expect(rows[1]?.dataset['vsidianTableRow']).toBe('row')
    expect(rows[0]?.style.getPropertyValue('--vsidian-table-columns')).toBe('2')
    // #142 列宽计划：同表各行内联同一 grid-template-columns（行是独立 grid，
    // 计划必须逐字节一致）；内容比例——「名字/苹果」列样本 4（#371 起 `x|y`
    // 反引号按隐藏计，样本 5→3 不再主导）、「数量」列样本 4，权重 = 样本 +
    // 保底加成 4（8fr vs 8fr），保底 = min(48px, 等分 50%)
    const template0 = rows[0]?.style.getPropertyValue('--vsidian-table-col-widths')
    expect(template0).toBe('minmax(min(48px, 50%), 8fr) minmax(min(48px, 50%), 8fr)')
    for (const row of rows) {
      expect(row?.style.getPropertyValue('--vsidian-table-col-widths')).toBe(template0)
    }
    expect(rows[0]?.querySelectorAll(':scope > .vsidian-table-grid-cell')).toHaveLength(2)
    expect(rows[2]?.querySelectorAll(':scope > .vsidian-table-grid-cell')).toHaveLength(2)
    expect(rows[1]?.querySelector('.vsidian-table-grid-align-center')).not.toBeNull()
    expect(view.contentDOM.querySelector('.vsidian-table-grid-delimiter')).not.toBeNull()
    expect(view.state.doc.toString()).toBe(TABLE_DOC)

    view.dispatch({ selection: EditorSelection.single(at) })
    expect(view.contentDOM.querySelectorAll('.vsidian-table-grid-row')).toHaveLength(3)
    const activeRow = view.contentDOM.querySelectorAll<HTMLElement>('.vsidian-table-grid-row')[1]!
    expect(activeRow.querySelectorAll(':scope > .vsidian-table-grid-cell')).toHaveLength(2)
    expect(view.state.doc.toString()).toBe(TABLE_DOC)
    view.dispatch({ changes: { from: at, to: at + 2, insert: '香蕉' } })
    expect(view.state.doc.toString()).toContain('| 香蕉 | 3 |')
    expect(view.contentDOM.querySelectorAll('.vsidian-table-grid-row')).toHaveLength(3)
    expect(view.contentDOM.querySelectorAll('.vsidian-table-grid-row')[1]
      ?.querySelectorAll(':scope > .vsidian-table-grid-cell')).toHaveLength(2)
    view.destroy()
  })

  it('空格、转义管道与代码管道保留单格；不安全的列数不一致表格退回源码', () => {
    const safe = '| A | B |\n| --- | :---: |\n| | x\\|y |\n| `a|b` | z |\n'
    const safeSet = build(safe, { anchor: safe.length })
    expect(textsFor(safeSet, LIVE_CLASS_NAMES.tableGridRow, safe)).toHaveLength(3)
    expect(textsFor(safeSet, LIVE_CLASS_NAMES.tableGridCell, safe)).toHaveLength(6)
    expect(textsFor(safeSet, LIVE_CLASS_NAMES.tableEscapedPipe, safe)).toEqual(['\\'])
    const safeView = new EditorView({
      parent: document.body.appendChild(document.createElement('div')),
      state: EditorState.create({ doc: safe, extensions: [livePreviewDecorations], selection: EditorSelection.single(safe.length) }),
    })
    expect(safeView.contentDOM.querySelectorAll('.vsidian-table-grid-row')[1]?.querySelectorAll(':scope > .vsidian-table-grid-cell')).toHaveLength(2)
    expect(safeView.contentDOM.querySelectorAll('.vsidian-table-grid-row')[2]?.querySelectorAll(':scope > .vsidian-table-grid-cell')).toHaveLength(2)
    safeView.destroy()
    const empty = '| A | B |\n| --- | --- |\n|| x |\n'
    const emptySet = build(empty, { anchor: empty.length })
    expect(textsFor(emptySet, LIVE_CLASS_NAMES.tableGridRow, empty)).toHaveLength(2)
    expect(collect(emptySet).some((item) => item.cls === '__widget__')).toBe(true)
    const emptyView = new EditorView({
      parent: document.body.appendChild(document.createElement('div')),
      state: EditorState.create({ doc: empty, extensions: [livePreviewDecorations], selection: EditorSelection.single(empty.length) }),
    })
    const slot = emptyView.contentDOM.querySelector<HTMLElement>(
      `[aria-label="${zhCn['decor.emptyCell']}"]`)
    expect(slot).not.toBeNull()
    expect(slot!.parentElement?.classList.contains(LIVE_CLASS_NAMES.tableGridRow)).toBe(true)
    expect(slot!.parentElement?.querySelectorAll(':scope > .cm-widgetBuffer')).toHaveLength(1)
    slot!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
    expect(emptyView.state.selection.main.from).toBe(empty.indexOf('|| x |') + 1)
    expect(emptyView.contentDOM.querySelectorAll('.vsidian-table-grid-row')).toHaveLength(2)
    emptyView.destroy()
    // #142 GFM 列对齐应用到该列全部单元格：空格占位 widget 也携带对齐类
    // （阅读侧 text-align 内联同语义；此前空格占位缺对齐类）。`||` 相邻管道
    // 才是零宽空格 widget（`| |` 是填充空格路径，无 widget）
    const alignedEmpty = '| A | B |\n| :---: | --- |\n|| x |\n'
    const alignedView = new EditorView({
      parent: document.body.appendChild(document.createElement('div')),
      state: EditorState.create({ doc: alignedEmpty, extensions: [livePreviewDecorations],
        selection: EditorSelection.single(alignedEmpty.length) }),
    })
    const emptySlot = alignedView.contentDOM.querySelector<HTMLElement>(
      `[aria-label="${zhCn['decor.emptyCell']}"]`)
    expect(emptySlot?.classList.contains('vsidian-table-grid-align-center')).toBe(true)
    alignedView.destroy()
    const unsafe = '| A | B |\n| --- | --- |\n| only one |\n'
    const unsafeSet = build(unsafe)
    expect(textsFor(unsafeSet, LIVE_CLASS_NAMES.tableGridRow, unsafe)).toHaveLength(0)
    expect(textsFor(unsafeSet, LIVE_CLASS_NAMES.tableLine, unsafe)).toHaveLength(3)
    const trailing = '| A | B |\n| --- | --- |\n| c | d |  \n'
    expect(textsFor(build(trailing, { anchor: trailing.length }), LIVE_CLASS_NAMES.tableGridRow, trailing))
      .toHaveLength(2)
  })

  it('转义管道反斜杠随光标行显隐——触及该行浅色显形，离开隐藏（Obsidian 对齐）', () => {
    const safe = '| A | B |\n| --- | :---: |\n| | x\\|y |\n| `a|b` | z |\n'
    // 光标在文末（不在含 \| 的行）：隐藏版命中、显形版为空
    const away = build(safe, { anchor: safe.length })
    expect(textsFor(away, LIVE_CLASS_NAMES.tableEscapedPipe, safe)).toEqual(['\\'])
    expect(textsFor(away, LIVE_CLASS_NAMES.tableEscapedPipeReveal, safe)).toEqual([])
    // 光标在含 \| 行内：显形版命中同一字符、隐藏版为空
    const caret = safe.indexOf('x\\') + 1
    const touch = build(safe, { anchor: caret })
    expect(textsFor(touch, LIVE_CLASS_NAMES.tableEscapedPipe, safe)).toEqual([])
    expect(textsFor(touch, LIVE_CLASS_NAMES.tableEscapedPipeReveal, safe)).toEqual(['\\'])
    // 非空选区与该行严格重叠：显形（任一 range 命中即可）
    const overlap = buildLivePreviewDecorations(
      Text.of(safe.split('\n')),
      EditorSelection.single(safe.indexOf('x\\'), safe.length),
    )
    expect(textsFor(overlap, LIVE_CLASS_NAMES.tableEscapedPipeReveal, safe)).toEqual(['\\'])
    // 光标在相邻的分隔行：不显形，保持隐藏
    const prev = build(safe, { anchor: safe.indexOf(':---:') })
    expect(textsFor(prev, LIVE_CLASS_NAMES.tableEscapedPipeReveal, safe)).toEqual([])
    expect(textsFor(prev, LIVE_CLASS_NAMES.tableEscapedPipe, safe)).toEqual(['\\'])
  })

  it.each([
    ['a|b', '---|---', ' | ', 2],
    ['a|b|c', '---|---|---', ' | | ', 3],
    ['a|b|c|d', '---|---|---|---', ' | | | ', 4],
    ['| a | b | c |', '| --- | --- | --- |', '| | | |', 3],
  ])('合法表格 %s / %s / %s 保持 %i 格网格', (header, delimiter, row, count) => {
    const doc = `${header}\n${delimiter}\n${row}\n`
    const set = build(doc, { anchor: doc.length })
    expect(textsFor(set, LIVE_CLASS_NAMES.tableGridRow, doc)).toHaveLength(2)
    const view = new EditorView({
      parent: document.body.appendChild(document.createElement('div')),
      state: EditorState.create({ doc, extensions: [livePreviewDecorations], selection: EditorSelection.single(doc.length) }),
    })
    expect(view.contentDOM.querySelectorAll('.vsidian-table-grid-row')[1]
      ?.querySelectorAll(':scope > .vsidian-table-grid-cell')).toHaveLength(count)
    view.destroy()
  })

  it.each([2, 3])('同一无边界空白行在 %i 列表格按列数绘制，点击不写回且首次输入维持网格', (columns) => {
    const header = Array.from({ length: columns }, (_, i) => String.fromCharCode(97 + i)).join('|')
    const delimiter = Array(columns).fill('---').join('|')
    const doc = `${header}\n${delimiter}\n | | \n`
    const view = new EditorView({
      parent: document.body.appendChild(document.createElement('div')),
      state: EditorState.create({ doc, extensions: [livePreviewDecorations, tableEditing] }),
    })
    const table = splitReadingBlocks(doc).find((block) => block.kind === 'table')!
    expect(createReadingBlockElement(table, doc).querySelectorAll('tbody td')).toHaveLength(columns)
    for (let col = 0; col < columns; col++) {
      const cells = view.contentDOM.querySelectorAll<HTMLElement>('.vsidian-table-grid-row')[1]
        ?.querySelectorAll<HTMLElement>(':scope > .vsidian-table-grid-cell')
      expect(cells).toHaveLength(columns)
      cells![col]!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }))
      expect(view.state.doc.toString()).toBe(doc)
      const pos = splitTableRowCells(' | | ', doc.indexOf(' | | '))[col]!.contentFrom
      view.dispatch({ selection: EditorSelection.single(pos) })
      view.dispatch({ changes: { from: pos, insert: 'X' }, userEvent: 'input.type' })
      expect(view.contentDOM.querySelectorAll('.vsidian-table-grid-row')[1]
        ?.querySelectorAll(':scope > .vsidian-table-grid-cell')).toHaveLength(columns)
      expect(view.state.doc.line(3).text).toContain('X')
      view.dispatch({ changes: { from: view.state.doc.line(3).from, to: view.state.doc.line(3).to, insert: ' | | ' } })
    }
    view.destroy()
  })

  it('增量维护：单元格编辑后装饰与全量重建对拍一致', () => {
    const state0 = EditorState.create({
      doc: TABLE_DOC,
      extensions: [liveDecorationsField],
      selection: EditorSelection.single(0),
    })
    const at = TABLE_DOC.indexOf('苹果')
    const tr = state0.update({
      changes: { from: at, to: at + 2, insert: '香蕉芒果' },
      selection: EditorSelection.single(at),
    })
    const after = tr.state.doc.toString()
    const incremental = tr.state.field(liveDecorationsField).decos
    const full = buildLivePreviewDecorations(tr.state.doc, tr.state.selection)
    expect(RangeSet.eq([incremental], [full])).toBe(true)
    expect(textsFor(incremental, LIVE_CLASS_NAMES.tableCell, after)).toContain('香蕉芒果')
  })

  it('结构变化（分隔行破坏 → 表格退化为普通行）重建正确', () => {
    const state0 = EditorState.create({
      doc: TABLE_DOC,
      extensions: [liveDecorationsField],
      selection: EditorSelection.single(0),
    })
    const delimAt = TABLE_DOC.indexOf('| --- | :---: |')
    const tr = state0.update({
      changes: { from: delimAt, to: delimAt + '| --- | :---: |'.length, insert: '不再是分隔行' },
      selection: EditorSelection.single(delimAt),
    })
    const full = buildLivePreviewDecorations(tr.state.doc, tr.state.selection)
    expect(RangeSet.eq([tr.state.field(liveDecorationsField).decos], [full])).toBe(true)
    expect(
      textsFor(full, LIVE_CLASS_NAMES.tableLine, tr.state.doc.toString()),
    ).toHaveLength(0)
  })
})

// ---- 引用块内表格（#296） ----

describe('引用块内表格网格化（#296）', () => {
  it('引用块内表格进入网格形态：网格行、隐藏分隔行、格内容不含引用前缀', () => {
    const doc = '> | a | b |\n> | --- | --- |\n> | 1 | 2 |'
    const set = build(doc)
    expect(textsFor(set, LIVE_CLASS_NAMES.tableGridRow, doc)).toHaveLength(2)
    expect(textsFor(set, LIVE_CLASS_NAMES.tableGridCell, doc)).toEqual([' a ', ' b ', ' 1 ', ' 2 '])
    const delimLineFrom = doc.indexOf('> | --- | --- |')
    expect(collect(set).some((item) => item.from === delimLineFrom &&
      item.cls?.split(' ').includes(LIVE_CLASS_NAMES.tableGridDelimiter))).toBe(true)
  })

  it('多层引用同样网格化，前缀完整剥离', () => {
    const doc = '> > | 甲 | 乙 |\n> > | --- | --- |\n> > | 1 | 2 |'
    const set = build(doc)
    expect(textsFor(set, LIVE_CLASS_NAMES.tableGridRow, doc)).toHaveLength(2)
    expect(textsFor(set, LIVE_CLASS_NAMES.tableGridCell, doc)).toEqual([' 甲 ', ' 乙 ', ' 1 ', ' 2 '])
  })

  it('引用内列表：表头带标记行与缩进续行都按各自前缀解析', () => {
    const doc = '> - | a | b |\n>   | --- | --- |\n>   | 1 | 2 |'
    const set = build(doc)
    expect(textsFor(set, LIVE_CLASS_NAMES.tableGridRow, doc)).toHaveLength(2)
    expect(textsFor(set, LIVE_CLASS_NAMES.tableGridCell, doc)).toEqual([' a ', ' b ', ' 1 ', ' 2 '])
  })

  it('lazy 分隔行（无引用前缀）按该行自身前缀独立解析', () => {
    const doc = '> | a | b |\n| --- | --- |\n> | 1 | 2 |'
    const set = build(doc)
    expect(textsFor(set, LIVE_CLASS_NAMES.tableGridRow, doc)).toHaveLength(2)
    expect(textsFor(set, LIVE_CLASS_NAMES.tableGridCell, doc)).toEqual([' a ', ' b ', ' 1 ', ' 2 '])
  })

  it('网格行与引用行类组合呈现；未触及时引用前缀保持隐藏', () => {
    const doc = '前文\n\n> | a | b |\n> | --- | --- |\n> | 1 | 2 |\n\n后文'
    const set = build(doc)
    // 三行引用行类（表头/分隔/数据）与两行网格行类并存
    expect(textsFor(set, LIVE_CLASS_NAMES.quoteLine, doc)).toHaveLength(3)
    expect(textsFor(set, LIVE_CLASS_NAMES.tableGridRow, doc)).toHaveLength(2)
    // 未触及时 QuoteMark（含后随空格）整段隐藏：行首存在跨 "> " 的替换装饰
    const headerLineFrom = doc.indexOf('> | a | b |')
    expect(collect(set).some((item) => item.from === headerLineFrom &&
      item.to === headerLineFrom + 2 && item.cls === undefined)).toBe(true)
  })

  it('光标停在引用表格内：网格保持；格内编辑前缀隐藏、触及 > 时显形', () => {
    const doc = '> | a | b |\n> | --- | --- |\n> | 1 | 2 |'
    const dataLineFrom = doc.indexOf('> | 1 | 2 |')
    // 格内编辑：网格保持，前缀维持隐藏（QuoteMark 显隐只认触及，与表格
    // 「编辑选区不显形」同口径——网格是核心体验）
    const inCell = build(doc, { anchor: doc.indexOf('1') })
    expect(textsFor(inCell, LIVE_CLASS_NAMES.tableGridRow, doc)).toHaveLength(2)
    expect(collect(inCell).some((item) => item.from === dataLineFrom &&
      item.to === dataLineFrom + 2 && item.cls === undefined)).toBe(true)
    // 光标触及 `>` 本身：前缀显形可编辑，网格不退场
    const onMark = build(doc, { anchor: dataLineFrom + 1 })
    expect(textsFor(onMark, LIVE_CLASS_NAMES.tableGridRow, doc)).toHaveLength(2)
    expect(collect(onMark).some((item) => item.from === dataLineFrom &&
      item.to === dataLineFrom + 2 && item.cls === undefined)).toBe(false)
  })

  it('引用表单格编辑后增量装饰与全量重建对拍一致', () => {
    const doc = '> | a | b |\n> | --- | --- |\n> | 1 | 2 |'
    const view = makeEditView(doc, doc.indexOf('1'))
    const cellAt = doc.indexOf('1')
    view.dispatch({
      changes: { from: cellAt, to: cellAt + 1, insert: '九' },
      selection: EditorSelection.single(cellAt + 1),
    })
    const after = view.state.doc.toString()
    expect(after).toBe('> | a | b |\n> | --- | --- |\n> | 九 | 2 |')
    const full = buildLivePreviewDecorations(view.state.doc, view.state.selection)
    expect(RangeSet.eq([view.state.field(liveDecorationsField).decos], [full])).toBe(true)
    view.destroy()
  })

  it('无边界引用行（> a | b）：首格 mark 不覆盖引用前缀区（#296 审查轮）', () => {
    const doc = '> a | b\n> --- | ---\n> c | d'
    const set = build(doc)
    // 网格成立且格 mark 文本不含引用前缀（前缀隐藏由引用装饰负责）
    expect(textsFor(set, LIVE_CLASS_NAMES.tableGridRow, doc)).toHaveLength(2)
    expect(textsFor(set, LIVE_CLASS_NAMES.tableGridCell, doc)).toEqual(['a ', ' b', 'c ', ' d'])
  })

  // ---- #296 渲染断裂修复（真机验收报障）：前缀占位与别名桥 ----

  it('网格引用行的前缀区包进隐藏 mark（前缀不得占格位）', () => {
    const doc = '> | a | b |\n> | --- | --- |\n> | 1 | 2 |'
    // 光标放文档末尾（不在任何前缀区——触及前缀会触发显形态退场）
    const set = build(doc, { anchor: doc.length })
    // `> ` 前缀（含 QuoteMark 隐藏区）由 vsidian-table-prefix mark 包住：
    // CM6 对行首 replace 固有产出 contenteditable=false 空 span，grid 布局
    // 下成为 grid item 抢占第一格位（真机一表拆两块/垂直错位/列序颠倒的
    // 根因）——mark 化后由 CSS display:none 排除出 grid 放置
    for (const at of [doc.indexOf('> | a | b |'), doc.indexOf('> | 1 | 2 |')]) {
      expect(collect(set).some((i) => i.from === at && i.to === at + 2 &&
        i.cls?.split(' ').includes('vsidian-table-prefix'))).toBe(true)
    }
  })

  it('引用内列表续行的缩进空格也进前缀 mark（裸文本同为占位格）', () => {
    const doc = '> - | a | b |\n>   | --- | --- |\n>   | 1 | 2 |'
    const set = build(doc, { anchor: doc.length })
    const dataFrom = doc.indexOf('>   | 1 | 2 |')
    // 数据行前缀 `>   `（QuoteMark 区 + 管道前裸缩进空格）整段包住；
    // 分隔行整行 display:none 不参与 grid 放置，无需前缀 mark
    expect(collect(set).some((i) => i.from === dataFrom && i.to === dataFrom + 4 &&
      i.cls?.split(' ').includes('vsidian-table-prefix'))).toBe(true)
  })

  it('顶层表格行不发前缀 mark（prefixLen=0 无前缀可包）', () => {
    const doc = '| a | b |\n| --- | --- |\n| 1 | 2 |'
    const set = build(doc)
    expect(textsFor(set, 'vsidian-table-prefix', doc)).toHaveLength(0)
  })

  it('光标触及前缀时前缀 mark 退场（与 QuoteMark 显形联动）', () => {
    const doc = '> | a | b |\n> | --- | --- |\n> | 1 | 2 |'
    const dataFrom = doc.indexOf('> | 1 | 2 |')
    const onMark = build(doc, { anchor: dataFrom + 1 })
    expect(collect(onMark).some((i) => i.from === dataFrom &&
      i.cls?.split(' ').includes('vsidian-table-prefix'))).toBe(false)
  })

  it('格内起点拖选跨格：非空选区跨越前缀不显形（#296 三轮真机反馈）', () => {
    const doc = '> | a | b |\n> | --- | --- |\n> | 1 | 2 |'
    // 先点击首格落光标，再拖选到末格：anchor/head 都在格内容上，选区
    // 区间跨越行 3 的 `> ` 前缀——「纳入选区」观感的根因是区间重叠
    // 语义触发前缀 mark 退场显形；跨越是拖选常态，不得显形。分隔行整行
    // display:none 不发前缀 mark，基线为行 1/行 3 共 2 条
    const set = build(doc, { anchor: doc.indexOf('a') + 1, head: doc.indexOf('2') + 1 })
    expect(textsFor(set, 'vsidian-table-prefix', doc)).toHaveLength(2)
    for (const at of [doc.indexOf('> | a | b |'), doc.indexOf('> | 1 | 2 |')]) {
      expect(collect(set).some((i) => i.from === at &&
        i.cls?.split(' ').includes('vsidian-table-prefix'))).toBe(true)
    }
  })

  it('非空选区端点进入前缀区间才显形（shift+扩选到行首语义）', () => {
    const doc = '> | a | b |\n> | --- | --- |\n> | 1 | 2 |'
    // head 扩到行 1 行首（前缀区内端点）：行 1 前缀显形（mark 退场），
    // 行 3 前缀未被端点触及仍隐藏
    const set = build(doc, { anchor: doc.indexOf('a') + 1, head: 0 })
    expect(collect(set).some((i) => i.from === doc.indexOf('> | a | b |') &&
      i.cls?.split(' ').includes('vsidian-table-prefix'))).toBe(false)
    expect(collect(set).some((i) => i.from === doc.indexOf('> | 1 | 2 |') &&
      i.cls?.split(' ').includes('vsidian-table-prefix'))).toBe(true)
  })

  it('「块内表格渲染」关闭：容器内表格不网格化，顶层表不受影响（#296 三轮设置）', () => {
    const doc = '前文\n\n| 甲 | 乙 |\n| --- | --- |\n| 丙 | 丁 |\n\n> | a | b |\n> | --- | --- |\n> | 1 | 2 |'
    const off = buildLivePreviewDecorations(Text.of(doc.split('\n')),
      EditorSelection.single(doc.length), null, null, false, false)
    // 只剩顶层表两行网格；引用表退回普通引用行（管道按源文可见）
    expect(textsFor(off, LIVE_CLASS_NAMES.tableGridRow, doc)).toHaveLength(2)
    const on = buildLivePreviewDecorations(Text.of(doc.split('\n')),
      EditorSelection.single(doc.length), null, null, false, true)
    expect(textsFor(on, LIVE_CLASS_NAMES.tableGridRow, doc)).toHaveLength(4)
  })

  it('facet 热重配触发装饰全量重建（Compartment reconfigure 纯事务）', () => {
    const doc = '> | a | b |\n> | --- | --- |\n> | 1 | 2 |'
    const compartment = new Compartment()
    const state = EditorState.create({
      doc,
      extensions: [livePreviewDecorations, compartment.of(tableContainerRenderFacet.of(true))],
    })
    expect(collect(state.field(liveDecorationsField).decos).some((i) =>
      i.cls?.split(' ').includes(LIVE_CLASS_NAMES.tableGridRow))).toBe(true)
    const off = state.update({ effects: compartment.reconfigure(tableContainerRenderFacet.of(false)) }).state
    expect(collect(off.field(liveDecorationsField).decos).some((i) =>
      i.cls?.split(' ').includes(LIVE_CLASS_NAMES.tableGridRow))).toBe(false)
  })

  // ---- #371 可读度量注入（字号感知下限） ----

  /** 从 liveDecorationsField.gridPlans 取首个网格计划（同表各行共享） */
  function tableGridPlanOf(state: EditorState): { template: string } {
    const plan = [...state.field(liveDecorationsField).gridPlans.values()].find(Boolean) as
      { template: string } | undefined
    if (!plan) throw new Error('文档应产出网格计划')
    return plan
  }

  it('#371 可读度量注入改变列宽计划下限：缺省 48px → 注入后 contentPx+cellBoxPx（Facet 热重配全量重建）', () => {
    const doc = '| 功能 | 说明 |\n| --- | --- |\n| 悬停文档预览 | 悬停链接预览目标：笔记显示全文与章节 |\n'
    const state = EditorState.create({ doc, extensions: [livePreviewDecorations] })
    const before = tableGridPlanOf(state)
    expect(before.template).toMatch(/minmax\(min\(48px,/)
    const injected = state.update({
      effects: metricsCompartment.reconfigure(tableMetricsFacet.of({ contentPx: 60, cellBoxPx: 22 })),
    }).state
    const after = tableGridPlanOf(injected)
    // 60 + 22 = 82：下限随注入度量变化（字号感知）
    expect(after.template).toMatch(/minmax\(min\(82px,/)
    expect(after.template).not.toBe(before.template)
    // fr 权重不随下限变化（同表样本不变，占比分配与 #142 口径一致）
    const frOf = (t: string) => {
      const m = /, ([\d.]+fr)\)$/.exec(t.trim())
      if (!m) throw new Error(`段无 fr 权重: ${JSON.stringify(t)} / 模板: ${JSON.stringify(after.template)}`)
      return m[1]
    }
    expect(after.template.split(/(?=minmax\()/).map(frOf))
      .toEqual(before.template.split(/(?=minmax\()/).map(frOf))
  })

  it('#371 度量二次变化再次重建：更大字号 → 更大下限（单调）', () => {
    const doc = '| 功能 | 说明 |\n| --- | --- |\n| 跳转目标提示 | 长 |\n'
    const state = EditorState.create({ doc, extensions: [livePreviewDecorations] })
    const mid = state.update({
      effects: metricsCompartment.reconfigure(tableMetricsFacet.of({ contentPx: 24, cellBoxPx: 22 })),
    }).state
    const big = mid.update({
      effects: metricsCompartment.reconfigure(tableMetricsFacet.of({ contentPx: 48, cellBoxPx: 22 })),
    }).state
    expect(tableGridPlanOf(mid).template).toMatch(/minmax\(min\(46px,/)
    expect(tableGridPlanOf(big).template).toMatch(/minmax\(min\(70px,/)
  })

  it('#371 IME 组合期间列宽计划保持冻结（compositionPreview 只平移不重算）', async () => {
    const source = 'a|b|c\n---|---|---\n | | \n'
    const linked = await setupLinked(source)
    const view = linked.controller.getView()!
    view.dispatch({ effects: metricsCompartment.reconfigure(tableMetricsFacet.of({ contentPx: 30, cellBoxPx: 22 })) })
    await settle()
    const before = view.state.field(liveDecorationsField).gridPlans
    const pos = source.indexOf(' | | ') + 5
    view.dispatch({ selection: EditorSelection.single(pos) })
    view.contentDOM.dispatchEvent(new CompositionEvent('compositionstart'))
    view.dispatch({ changes: { from: pos, insert: '汉汉汉' }, userEvent: 'input.type.compose' })
    // 组合进行中：gridPlans 沿用旧计划（平移后的同键或原键），template 不变
    const during = view.state.field(liveDecorationsField).gridPlans
    const beforeTemplates = [...before.values()].map((p) => p?.template ?? '')
    const duringTemplates = [...during.values()].map((p) => p?.template ?? '')
    expect(duringTemplates).toEqual(beforeTemplates)
    view.contentDOM.dispatchEvent(new CompositionEvent('compositionend'))
    await settle()
    expect(linked.doc.getText()).toBe(view.state.doc.toString())
  })

  it('#371 IME 定稿折叠计划与全量重建逐字节一致（含注入度量，两处同源）', async () => {
    const source = '功能|说明\n---|---\n悬停文档预览|目标 |\n'
    const linked = await setupLinked(source)
    const view = linked.controller.getView()!
    const metrics = tableMetricsFacet.of({ contentPx: 36, cellBoxPx: 22 })
    view.dispatch({ effects: metricsCompartment.reconfigure(metrics) })
    await settle()
    const pos = source.indexOf('目标 ') + 2
    view.dispatch({ selection: EditorSelection.single(pos) })
    view.contentDOM.dispatchEvent(new CompositionEvent('compositionstart'))
    view.dispatch({ changes: { from: pos, to: pos + 2, insert: '编辑' }, userEvent: 'input.type.compose' })
    view.contentDOM.dispatchEvent(new CompositionEvent('compositionend'))
    await settle()
    // settled 折叠路径产出的计划 === 同 doc 同 facet 全量重建的计划
    const settledPlan = [...view.state.field(liveDecorationsField).gridPlans.values()].find(Boolean)
    expect(settledPlan).toBeTruthy()
    const full = EditorState.create({
      doc: view.state.doc.toString(),
      extensions: [livePreviewDecorations],
    }).update({ effects: metricsCompartment.reconfigure(metrics) }).state
    const fullPlan = tableGridPlanOf(full)
    expect(settledPlan!.template).toBe(fullPlan.template)
  })

  it('引用表格行保留 HyperMD-quote 别名（别名桥不因网格行丢失）', () => {
    const doc = '> | a | b |\n> | --- | --- |\n> | 1 | 2 |'
    const set = build(doc)
    // 样式契约承诺 .HyperMD-quote 命中引用行：网格行线类同样过别名桥
    expect(textsFor(set, 'HyperMD-quote', doc)).toHaveLength(3)
  })

  it('引用表格的格区蒙版类并入格装饰（region 判等用行首口径，#296 二轮）', () => {
    const doc = '> | a | b |\n> | --- | --- |\n> | 1 | 2 |\n> | 3 | 4 |'
    // region.tableFrom 是拖选锚定的表格首行行首（含 `> ` 前缀）；Lezer 的
    // Table 节点 from 跳过前缀落在管道位——判等若直接比树节点 from，引用
    // 表格恒不等、regionIndex=-1、蒙版类永不并入（真机拖选折叠无蒙版根因）
    const region = { tableFrom: doc.indexOf('> | a | b |'),
      rowFrom: 0, rowTo: 1, columnFrom: 0, columnTo: 1 }
    const set = buildLivePreviewDecorations(
      Text.of(doc.split('\n')), EditorSelection.single(doc.length), region)
    const cells = collect(set).filter((i) =>
      i.cls?.split(' ').includes(LIVE_CLASS_NAMES.tableGridCell))
    expect(cells.length).toBeGreaterThanOrEqual(4)
    const masked = cells.filter((i) => i.cls?.split(' ').includes(LIVE_CLASS_NAMES.tableRegionCell))
    // 2×2 区域：a/b（表头行）与 1/2（首个数据行）四格都须带蒙版类
    expect(masked.map((i) => doc.slice(i.from, i.to))).toEqual([' a ', ' b ', ' 1 ', ' 2 '])
  })

  // ---- #296 二轮反馈 3：引用前缀残缺 → 受影响表格整表回退源码 ----

  it('数据行缺 > 前缀：整表回退源码行（不网格化）', () => {
    const doc = '> | a | b |\n> | --- | --- |\n| 1 | 2 |'
    const set = build(doc, { anchor: doc.length })
    // 残缺行已脱离引用块，网格会把脱离行混进引用表——受影响部分整表回退
    expect(textsFor(set, LIVE_CLASS_NAMES.tableGridRow, doc)).toHaveLength(0)
    expect(textsFor(set, LIVE_CLASS_NAMES.tableGridCell, doc)).toHaveLength(0)
    expect(textsFor(set, LIVE_CLASS_NAMES.tableLine, doc)).toHaveLength(3)
  })

  it('数据行为纯缩进（无 >）：同样整表回退', () => {
    const doc = '> | a | b |\n> | --- | --- |\n  | 1 | 2 |'
    const set = build(doc, { anchor: doc.length })
    expect(textsFor(set, LIVE_CLASS_NAMES.tableGridRow, doc)).toHaveLength(0)
    expect(textsFor(set, LIVE_CLASS_NAMES.tableLine, doc)).toHaveLength(3)
  })

  it('数据行引用层级多于表头：Lezer 已拆出表外，孤儿表头暂保持网格（边界记录）', () => {
    const doc = '> | a | b |\n> | --- | --- |\n> > | 1 | 2 |'
    const set = build(doc, { anchor: doc.length })
    // 多层级数据行被 Lezer 拆出 Table 成独立节点，表内只剩表头+分隔——
    // 前缀一致性无从判定（表内行层级一致），孤儿表头按合法引用内表头
    // 网格化。可判定降级只覆盖残缺行仍在 Table 内的形态；拆散形态待真机
    // 反馈后另行开票
    expect(textsFor(set, LIVE_CLASS_NAMES.tableGridRow, doc)).toHaveLength(1)
  })

  it('lazy 分隔行（合法形态）不触发整表回退', () => {
    const doc = '> | a | b |\n| --- | --- |\n> | 1 | 2 |'
    const set = build(doc, { anchor: doc.length })
    // 分隔行豁免：无前缀的 lazy 分隔是 GFM 常见合法形态（契约 5 保留）
    expect(textsFor(set, LIVE_CLASS_NAMES.tableGridRow, doc)).toHaveLength(2)
    expect(textsFor(set, LIVE_CLASS_NAMES.tableGridCell, doc)).toEqual([' a ', ' b ', ' 1 ', ' 2 '])
  })

  it('顶层表格不受引用前缀一致性校验影响', () => {
    const doc = '| a | b |\n| --- | --- |\n| 1 | 2 |'
    const set = build(doc, { anchor: doc.length })
    expect(textsFor(set, LIVE_CLASS_NAMES.tableGridRow, doc)).toHaveLength(2)
  })

  it('列表内表格的行首列表标记不参与引用层级判定（引用层级一致仍网格化）', () => {
    const doc = '> - | a | b |\n>   | --- | --- |\n>   | 1 | 2 |'
    const set = build(doc, { anchor: doc.length })
    expect(textsFor(set, LIVE_CLASS_NAMES.tableGridRow, doc)).toHaveLength(2)
  })
})

// ---- 输入钩子（| 键转义） ----

function makeEditView(doc: string, anchor: number): EditorView {
  const parent = document.createElement('div')
  document.body.appendChild(parent)
  return new EditorView({
    parent,
    state: EditorState.create({
      doc,
      extensions: [liveDecorationsField, tableEditing],
      selection: EditorSelection.single(anchor),
    }),
  })
}

describe('表格单元格 | 键转义钩子', () => {
  it('省略边界的纯空白行首次键入管道：一笔规范化并转义，网格仍在', () => {
    const doc = 'a|b|c\n---|---|---\n | | '
    const pos = doc.length
    const view = new EditorView({
      parent: document.body.appendChild(document.createElement('div')),
      state: EditorState.create({ doc, extensions: [livePreviewDecorations, tableEditing], selection: EditorSelection.single(pos) }),
    })
    expect(tablePipeKeyHandler(view)).toBe(true)
    expect(view.state.doc.line(3).text).toBe('| | | \\| |')
    expect(view.contentDOM.querySelectorAll('.vsidian-table-grid-row')[1]
      ?.querySelectorAll(':scope > .vsidian-table-grid-cell')).toHaveLength(3)
    view.destroy()
  })
  it('单元格内容中键入 | 写为 \\|（一次 CM6 事务）', () => {
    const view = makeEditView(TABLE_DOC, TABLE_DOC.indexOf('果') + 1)
    expect(tablePipeKeyHandler(view)).toBe(true)
    expect(view.state.doc.toString()).toContain('| 苹果\\| | 3 |')
    view.destroy()
  })

  it('行内代码内键入 | 不转义（返回 false 交默认插入）', () => {
    // 光标放在 `x|y` 内（x 之后）
    const spanAt = TABLE_DOC.indexOf('`x') + 2
    const view = makeEditView(TABLE_DOC, spanAt)
    expect(tablePipeKeyHandler(view)).toBe(false)
    expect(view.state.doc.toString()).toBe(TABLE_DOC)
    view.destroy()
  })

  it('表格外键入 | 不转义', () => {
    const paraAt = TABLE_DOC.indexOf('普通段落')
    const view = makeEditView(TABLE_DOC, paraAt)
    expect(tablePipeKeyHandler(view)).toBe(false)
    view.destroy()
  })

  it('选区替换：选中单元格部分内容键入 | 整体替换为 \\|', () => {
    const at = TABLE_DOC.indexOf('苹')
    const view = makeEditView(TABLE_DOC, at)
    view.dispatch({ selection: EditorSelection.range(at, at + 2) })
    expect(tablePipeKeyHandler(view)).toBe(true)
    expect(view.state.doc.toString()).toContain('| \\| | 3 |')
    view.destroy()
  })

  it('keydown 事件路径：真实按键触发转义', () => {
    const view = makeEditView(TABLE_DOC, TABLE_DOC.indexOf('果') + 1)
    view.contentDOM.dispatchEvent(
      new KeyboardEvent('keydown', { key: '|', bubbles: true, cancelable: true }),
    )
    expect(view.state.doc.toString()).toContain('苹果\\|')
    view.destroy()
  })
})

// ---- 权威链路（视图 → TextDocument → 保存回读 → 再渲染一致） ----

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
      await new Promise<void>(() => undefined) // 在途挂起（冲突场景构造）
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
  notices: SessionNotice[]
}

async function setupLinked(text: string): Promise<LinkedPanel> {
  const doc = new FakeDoc(text)
  const notices: SessionNotice[] = []
  const session = new DocumentSession(doc, { docUri: DOC_URI, onNotice: (notice) => notices.push(notice) })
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
  // 面板通道先就位，再 mount：ready → init 全文往返自动完成
  sessionId = session.attachPanel({
    send: (m: HostToWebview) => controller.handleHostMessage(m),
  })
  controller.mount(document.createElement('div'), [keymap.of(defaultKeymap)])
  await settle()
  return { controller, session, doc, hostSent, sessionId, notices }
}

/** 宿主请求队列串行化后排空（applyChanges async 链） */
const settle = async (): Promise<void> => {
  for (let i = 0; i < 10; i++) {
    await new Promise((r) => setTimeout(r, 5))
  }
}

describe('单元格编辑权威链路', () => {
  it.each(['row', 'column'] as const)('配置重建后保留 %s 选区的轮廓类与完整内容', async (axis) => {
    const linked = await setupLinked(TABLE_DOC)
    try {
      const view = linked.controller.getView()!
      const editable = new Compartment()
      view.dispatch({ effects: StateEffect.appendConfig.of(editable.of(EditorState.readOnly.of(false))) })
      await settle()
      linked.controller.handleHostMessage({ kind: 'table.test.select', axis, index: axis === 'row' ? 1 : 0 })
      await settle()
      const selected = view.state.field(tableRegionField)
      const selector = axis === 'row' ? '.vsidian-table-row-selected' : '.vsidian-table-column-selected'
      const count = axis === 'row' ? 1 : 3
      expect(view.contentDOM.querySelectorAll(selector)).toHaveLength(count)
      for (const readOnly of [true, false]) {
        view.dispatch({ effects: editable.reconfigure(EditorState.readOnly.of(readOnly)) })
        await settle()
        expect(view.state.field(tableRegionField)).toEqual(selected)
        expect(view.contentDOM.querySelectorAll(selector)).toHaveLength(count)
        expect(view.state.doc.toString()).toBe(TABLE_DOC)
      }
    } finally { linked.controller.dispose() }
  })

  it('格内全选再删除只清空当前格，保留管道、分隔行和其他格', async () => {
    const linked = await setupLinked(TABLE_DOC)
    const view = linked.controller.getView()!
    view.dispatch({ selection: EditorSelection.single(TABLE_DOC.indexOf('苹果') + 1) })
    view.contentDOM.dispatchEvent(new KeyboardEvent('keydown', {
      key: 'a', ctrlKey: true, bubbles: true, cancelable: true,
    }))
    expect(view.state.sliceDoc(view.state.selection.main.from, view.state.selection.main.to)).toBe('苹果')
    deleteCharBackward(view)
    await settle()
    expect(linked.doc.getText()).toBe(TABLE_DOC.replace('苹果', ''))
    expect(view.contentDOM.querySelectorAll('.vsidian-table-grid-row')).toHaveLength(3)
    for (let i = 0; i < 3; i++) deleteCharForward(view)
    await settle()
    // 2026-09-28 语义变更：清空后的填充空白透明，forward 删除被守恒拒绝，
    // 不再删到 | |（旧行为已被用户报告否定）
    expect(linked.doc.getText()).toBe(TABLE_DOC.replace('苹果', ''))
    linked.controller.dispose()
  })

  it('从第二格扩选到前格后键入管道：按可见选区替换，列数保持（#57）', () => {
    const at = TABLE_DOC.indexOf('| 3 |') + 2
    const view = makeEditView(TABLE_DOC, at + 1)
    view.dispatch({ selection: EditorSelection.single(at + 1, TABLE_DOC.indexOf('苹果') + 2) })
    expect(tablePipeKeyHandler(view)).toBe(true)
    // 选区可见内容（3）被替换；转义序列落在选区头（苹果格内容尾）
    expect(view.state.doc.line(5).text).toBe('| 苹果\\| |  |')
    expect(view.contentDOM.querySelectorAll('.vsidian-table-grid-row')).toHaveLength(3)
    view.destroy()
  })

  it.each(['text', 'empty', 'zero'] as const)('三列表格点击中间 %s 格后输入保持在第二列', (kind) => {
    const row = kind === 'text' ? '| 带 | sss | 右 |'
      : kind === 'empty' ? '| 带 |  | 右 |' : '| 带 || 右 |'
    const doc = '| A | B | C |\n| --- | --- | --- |\n' + row + '\n'
    const view = new EditorView({
      parent: document.body.appendChild(document.createElement('div')),
      state: EditorState.create({ doc, extensions: [livePreviewDecorations, tableEditing] }),
    })
    const cells = view.contentDOM.querySelectorAll<HTMLElement>('.vsidian-table-grid-row')[1]!
      .querySelectorAll<HTMLElement>(':scope > .vsidian-table-grid-cell')
    expect(cells).toHaveLength(3)
    const middle = cells[1]!
    const ranges = splitTableRowCells(row, doc.indexOf(row))
    const right = ranges[2]!.contentFrom
    const hit = vi.spyOn(view, 'posAtCoords').mockReturnValue(right)
    middle.dispatchEvent(new MouseEvent('mousedown', {
      bubbles: true, cancelable: true, button: 0, buttons: 1, clientX: 440, clientY: 50,
    }))
    middle.dispatchEvent(new MouseEvent('mouseup', {
      bubbles: true, cancelable: true, button: 0, clientX: 440, clientY: 50,
    }))
    const cursor = view.state.selection.main.head
    expect(cursor).toBeGreaterThanOrEqual(kind === 'empty' ? ranges[1]!.from : ranges[1]!.contentFrom)
    expect(cursor).toBeLessThanOrEqual(ranges[1]!.contentTo)
    expect(view.state.selection.main.assoc).toBe(kind === 'empty' ? 1 : -1)
    if (kind === 'zero') {
      expect(view.contentDOM.querySelectorAll<HTMLElement>('.vsidian-table-grid-row')[1]!
        .querySelectorAll<HTMLElement>(':scope > .vsidian-table-grid-cell')[1]!
        .classList.contains('vsidian-table-grid-empty-active')).toBe(true)
    }
    view.dispatch({ changes: { from: cursor, insert: '中' }, userEvent: 'input.type' })
    const editedLine = view.state.doc.line(3)
    const editedCells = splitTableRowCells(editedLine.text, editedLine.from)
    expect(editedLine.text.slice(editedCells[1]!.contentFrom - editedLine.from,
      editedCells[1]!.contentTo - editedLine.from)).toContain('中')
    expect(editedLine.text.slice(editedCells[2]!.contentFrom - editedLine.from,
      editedCells[2]!.contentTo - editedLine.from)).toBe('右')
    hit.mockRestore()
    view.destroy()
  })

  it.each(['backward', 'forward'] as const)('单元格边界 %s 删除保留隔离空格和管道', (direction) => {
    const from = TABLE_DOC.indexOf('苹果')
    const view = makeEditView(TABLE_DOC, direction === 'backward' ? from : from + 2)
    for (let i = 0; i < 5; i++) {
      (direction === 'backward' ? deleteCharBackward : deleteCharForward)(view)
    }
    expect(view.state.doc.toString()).toBe(TABLE_DOC)
    view.destroy()
  })

  it('格内新输入的空格仍可退格删除', () => {
    const text = TABLE_DOC.replace('苹果', '苹 果')
    const view = makeEditView(text, text.indexOf('苹 果') + 2)
    deleteCharBackward(view)
    expect(view.state.doc.toString()).toBe(TABLE_DOC)
    view.destroy()
  })

  it('空单元格不接受空白输入：填充透明，退格也无操作（2026-09-28 语义）', () => {
    const text = TABLE_DOC.replace('苹果', '')
    const view = makeEditView(text, text.indexOf('|  |') + 2)
    const at = view.state.selection.main.head
    view.dispatch({ changes: { from: at, insert: ' ' }, selection: { anchor: at + 1 }, userEvent: 'input.type' })
    deleteCharBackward(view)
    expect(view.state.doc.toString()).toBe(text)
    view.destroy()
  })

  it.each(['backward', 'forward', 'selection', 'native'] as const)('中格以 %s 删光后保留原生输入所需的空文本承载', (method) => {
    const text = '| 左 |middle| 右 |\n| --- | --- | --- |\n| a | b | c |'
    const from = text.indexOf('middle')
    const view = makeEditView(text, method === 'backward' ? from + 6 : from)
    if (method === 'native') {
      view.dispatch({ changes: { from, to: from + 6 }, selection: { anchor: from }, userEvent: 'input.type' })
    } else if (method === 'selection') {
      view.dispatch({ selection: EditorSelection.single(from, from + 6) })
      deleteCharBackward(view)
    } else {
      for (let i = 0; i < 10; i++) (method === 'backward' ? deleteCharBackward : deleteCharForward)(view)
    }
    expect(view.state.doc.line(1).text).toBe('| 左 | | 右 |')
    const middle = view.contentDOM.querySelector('.vsidian-table-grid-row')!
      .querySelectorAll('.vsidian-table-grid-cell')[1]!
    expect(middle.getAttribute('contenteditable')).not.toBe('false')
    expect(middle.textContent).toBe(' ')
    const at = view.state.selection.main.head
    view.dispatch({ changes: { from: at, insert: 'abc' }, selection: { anchor: at + 3 }, userEvent: 'input.type' })
    deleteCharBackward(view)
    expect(view.state.doc.line(1).text).toBe('| 左 |ab | 右 |')
    view.destroy()
  })

  it.each([0, 1])('省略边界管道的表头清空第 %i 格后仍保持两列', (column) => {
    const text = 'a|b\n---|---\nc|d'
    const at = column * 2
    const view = makeEditView(text, at)
    view.dispatch({ selection: EditorSelection.single(at, at + 1) })
    deleteCharBackward(view)
    expect(view.state.doc.toString()).toBe((column === 0 ? '| |b|' : '|a| |') + '\n---|---\nc|d')
    expect(view.contentDOM.querySelectorAll('.vsidian-table-grid-row')).toHaveLength(2)
    view.destroy()
  })

  it('删除隐藏转义符会暴露额外列时保留原文，不破坏安全表格', () => {
    const text = '| a\\|b | c |\n| --- | --- |\n| d | e |'
    const at = text.indexOf('\\')
    const view = makeEditView(text, at + 1)
    deleteCharBackward(view)
    expect(view.state.doc.toString()).toBe(text)
    expect(view.contentDOM.querySelectorAll('.vsidian-table-grid-row')).toHaveLength(2)
    view.destroy()
  })

  it('Home 落到表格源行首后退格不能吞掉前一行分隔声明', () => {
    const view = makeEditView(TABLE_DOC, TABLE_DOC.indexOf('| 苹果 |'))
    deleteCharBackward(view)
    expect(view.state.doc.toString()).toBe(TABLE_DOC)
    view.destroy()
  })

  it('格内拖选可跨格：落点在邻格内容上原样延伸，删除只删两格可见内容（#57）', () => {
    const at = TABLE_DOC.indexOf('苹果')
    const view = new EditorView({
      parent: document.body.appendChild(document.createElement('div')),
      state: EditorState.create({ doc: TABLE_DOC,
        extensions: [livePreviewDecorations, tableEditing, keymap.of(defaultKeymap)] }),
    })
    const cell = view.contentDOM.querySelectorAll('.vsidian-table-grid-row')[1]!
      .querySelector<HTMLElement>('.vsidian-table-grid-cell')!
    // 起始点：苹果格内容首
    const hit = vi.spyOn(view, 'posAtCoords').mockReturnValue(at)
    cell.dispatchEvent(new MouseEvent('mousedown', {
      bubbles: true, cancelable: true, button: 0, buttons: 1, clientX: 80, clientY: 20,
    }))
    // 拖到同行右格（3）内容尾：选区跨过隐藏管道延伸到右格
    const threeTo = TABLE_DOC.indexOf('| 3 |') + 3
    hit.mockReturnValue(threeTo)
    document.dispatchEvent(new MouseEvent('mousemove', {
      bubbles: true, cancelable: true, button: 0, buttons: 1, clientX: 200, clientY: 20,
    }))
    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0 }))
    expect(view.state.selection.main.from).toBe(at)
    expect(view.state.selection.main.to).toBe(threeTo)
    // 删除只作用于选区内两格的可见内容，管道保留、列数不变
    deleteCharBackward(view)
    expect(view.state.doc.line(5).text).toBe('|  |  |')
    expect(view.contentDOM.querySelectorAll('.vsidian-table-grid-row')).toHaveLength(3)
    hit.mockRestore()
    view.destroy()
  })

  it('shift+点击扩选的既有锚点落在分隔行上：右端锚点向选区内侧收缩（B-5 方向口径）', () => {
    const doc = '前文\n\n| A | B |\n| --- | --- |\n| a | b |\n\n后文'
    const view = new EditorView({
      parent: document.body.appendChild(document.createElement('div')),
      state: EditorState.create({ doc,
        extensions: [livePreviewDecorations, tableEditing, keymap.of(defaultKeymap)] }),
    })
    const delimiterAt = doc.indexOf('| --- | --- |')
    // 先把折叠光标放在分隔行上（点击分隔行显源码的等价 selection）
    view.dispatch({ selection: EditorSelection.single(delimiterAt + 3) })
    // shift+点击表头 A 格：锚点（分隔行上）是选区右端，应收缩到表头行
    // 末格内容尾（B 尾）——而不是越过整行吞到数据行 a 的内容首
    const headerAt = doc.indexOf('| A | B |')
    const aAt = doc.indexOf('A')
    const cell = view.contentDOM.querySelectorAll('.vsidian-table-grid-row')[0]!
      .querySelector<HTMLElement>('.vsidian-table-grid-cell')!
    const hit = vi.spyOn(view, 'posAtCoords').mockReturnValue(aAt)
    cell.dispatchEvent(new MouseEvent('mousedown', {
      bubbles: true, cancelable: true, button: 0, shiftKey: true, clientX: 80, clientY: 20,
    }))
    const anchor = view.state.selection.main.anchor
    expect(anchor).toBe(headerAt + '| A | B |'.length - 2)
    expect(view.state.selection.main.head).toBe(aAt)
    hit.mockRestore()
    view.destroy()
  })

  it('格内拖选落点在隐藏管道与分隔行上收缩到最近内容边界，不选入结构（#57）', () => {
    const at = TABLE_DOC.indexOf('名字')
    const view = new EditorView({
      parent: document.body.appendChild(document.createElement('div')),
      state: EditorState.create({ doc: TABLE_DOC,
        extensions: [livePreviewDecorations, tableEditing, keymap.of(defaultKeymap)] }),
    })
    const cell = view.contentDOM.querySelectorAll('.vsidian-table-grid-row')[0]!
      .querySelector<HTMLElement>('.vsidian-table-grid-cell')!
    const hit = vi.spyOn(view, 'posAtCoords').mockReturnValue(at)
    cell.dispatchEvent(new MouseEvent('mousedown', {
      bubbles: true, cancelable: true, button: 0, buttons: 1, clientX: 80, clientY: 20,
    }))
    // 拖到名字格与数量格之间的隐藏管道上：head 收缩到名字格内容尾
    const pipeAt = TABLE_DOC.indexOf('| 名字 | 数量 |') + 5
    hit.mockReturnValue(pipeAt)
    document.dispatchEvent(new MouseEvent('mousemove', {
      bubbles: true, cancelable: true, button: 0, buttons: 1, clientX: 150, clientY: 20,
    }))
    expect(view.state.selection.main.to).toBe(at + 2)
    // 向下拖到分隔行上：head 收缩到表头行末格内容尾，不越过隐藏行
    const delimiterAt = TABLE_DOC.indexOf('| --- | :---: |')
    hit.mockReturnValue(delimiterAt + 3)
    document.dispatchEvent(new MouseEvent('mousemove', {
      bubbles: true, cancelable: true, button: 0, buttons: 1, clientX: 100, clientY: 40,
    }))
    const headerTo = TABLE_DOC.indexOf('| 名字 | 数量 |') + '| 名字 | 数量 |'.length - 2
    expect(view.state.selection.main.to).toBe(headerTo)
    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0 }))
    expect(view.state.doc.toString()).toBe(TABLE_DOC)
    hit.mockRestore()
    view.destroy()
  })

  it.each([2, 3])('格内连续点击 %i 次后删除不包含源码标记', (detail) => {
    const at = TABLE_DOC.indexOf('苹果')
    const view = new EditorView({
      parent: document.body.appendChild(document.createElement('div')),
      state: EditorState.create({ doc: TABLE_DOC,
        extensions: [livePreviewDecorations, tableEditing, keymap.of(defaultKeymap)] }),
    })
    const cell = view.contentDOM.querySelectorAll('.vsidian-table-grid-row')[1]!
      .querySelector<HTMLElement>('.vsidian-table-grid-cell')!
    const hit = vi.spyOn(view, 'posAtCoords').mockReturnValue(at + 1)
    cell.dispatchEvent(new MouseEvent('mousedown', {
      bubbles: true, cancelable: true, button: 0, buttons: 1, detail,
    }))
    cell.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, button: 0, detail }))
    expect(view.state.selection.main.from).toBe(at)
    expect(view.state.selection.main.to).toBe(at + 2)
    deleteCharBackward(view)
    expect(view.state.doc.toString()).toBe(TABLE_DOC.replace('苹果', ''))
    hit.mockRestore()
    view.destroy()
  })

  it('格内反向键盘扩选越过隐藏管道后删除仍保留结构，全文档选区删除放行', () => {
    const at = TABLE_DOC.indexOf('苹果')
    const view = makeEditView(TABLE_DOC, at + 2)
    view.dispatch({ selection: EditorSelection.single(at + 2, at - 2), userEvent: 'select' })
    deleteCharBackward(view)
    expect(view.state.doc.toString()).toBe(TABLE_DOC.replace('苹果', ''))
    view.dispatch({ selection: EditorSelection.single(0, view.state.doc.length), userEvent: 'select' })
    deleteCharBackward(view)
    expect(view.state.doc.toString()).toBe('')
    view.destroy()
  })

  it('从首格内容到末格内容的整表选区一次删除整块，前后正文保留（#57）', () => {
    const view = makeEditView(TABLE_DOC, 0)
    const first = TABLE_DOC.indexOf('名字')
    const last = TABLE_DOC.lastIndexOf('4') + 1
    view.dispatch({ selection: EditorSelection.single(first, last), userEvent: 'select' })
    deleteCharBackward(view)
    // 表格整块移除（与原生选中表格行删除同口径：前后空行相遇）
    expect(view.state.doc.toString()).toBe('# 表格样例\n\n\n\n普通段落。\n')
    view.destroy()
  })

  it('部分跨格选区删除只删可见内容交集，格间空白与管道原样保留（#57）', () => {
    const view = makeEditView(TABLE_DOC, 0)
    const from = TABLE_DOC.indexOf('果')  // 苹果格后半
    const to = TABLE_DOC.indexOf('| 3 |') + 3  // 到 3 格内容尾
    view.dispatch({ selection: EditorSelection.single(from, to), userEvent: 'select' })
    deleteCharBackward(view)
    expect(view.state.doc.line(5).text).toBe('| 苹 |  |')
    expect(view.state.doc.line(6).text).toBe('| `x|y` | 4 |')
    expect(view.state.doc.toString()).toBe(TABLE_DOC.replace('| 苹果 | 3 |', '| 苹 |  |'))
    view.destroy()
  })

  it('跨格选区键入字符只替换两格可见内容，管道与列数不变（#57）', () => {
    const view = makeEditView(TABLE_DOC, 0)
    const from = TABLE_DOC.indexOf('苹果')
    const to = TABLE_DOC.indexOf('| 3 |') + 3
    view.dispatch({ selection: EditorSelection.single(from, to), userEvent: 'select' })
    view.dispatch({ changes: { from, to, insert: 'x' }, userEvent: 'input.type' })
    expect(view.state.doc.line(5).text).toBe('| x |  |')
    view.destroy()
  })

  it('分隔行上的键盘扩选替换输入被丢弃：分隔行原文不动、表格不降级（B-1）', () => {
    const doc = '前文\n\n| A | B |\n| --- | --- |\n| a | b |\n\n后文'
    const delimiterAt = doc.indexOf('| --- | --- |')
    const view = makeEditView(doc, delimiterAt + 2)
    // 点击分隔行进入源码态后 Shift+End 扩选（键盘路径，不经过 pointer snap）
    view.dispatch({ selection: EditorSelection.single(delimiterAt + 2, delimiterAt + '| --- | --- |'.length), userEvent: 'select' })
    view.dispatch({ changes: { from: delimiterAt + 2, to: delimiterAt + '| --- | --- |'.length, insert: 'x' }, userEvent: 'input.type' })
    // 插入落在表内隐藏结构（分隔行）上时丢弃（#57 契约），源文与网格保持
    expect(view.state.doc.toString()).toBe(doc)
    expect(view.contentDOM.querySelectorAll('.vsidian-table-grid-row')).toHaveLength(2)
    view.destroy()
  })

  it('分隔行内的键盘扩选删除被拒绝：按键不改源文、表格不降级（B-2，#57 契约钉子）', () => {
    const doc = '前文\n\n| A | B |\n| --- | --- |\n| a | b |\n\n后文'
    const delimiterAt = doc.indexOf('| --- | --- |')
    const view = makeEditView(doc, delimiterAt + 2)
    // 端点一在分隔行中部、一恰在分隔行行尾：可见内容交集为空 → 删除被拒
    view.dispatch({ selection: EditorSelection.single(delimiterAt + 2, delimiterAt + '| --- | --- |'.length), userEvent: 'select' })
    deleteCharBackward(view)
    expect(view.state.doc.toString()).toBe(doc)
    expect(view.contentDOM.querySelectorAll('.vsidian-table-grid-row')).toHaveLength(2)
    // 选区整体在分隔行内部（两端均不到行尾）同样拒绝：隐藏结构不被选区删除破坏
    view.dispatch({ selection: EditorSelection.single(delimiterAt + 2, delimiterAt + 8), userEvent: 'select' })
    deleteCharBackward(view)
    expect(view.state.doc.toString()).toBe(doc)
    view.destroy()
  })

  it('起点在分隔行、终点覆盖数据行内容的扩选：删除按可见内容规划，插入丢弃（B-1 反向扩选）', () => {
    const doc = '前文\n\n| A | B |\n| --- | --- |\n| a | b |\n\n后文'
    const delimiterAt = doc.indexOf('| --- | --- |')
    const rowAt = doc.indexOf('| a | b |')
    const view = makeEditView(doc, delimiterAt + 4)
    view.dispatch({ selection: EditorSelection.single(delimiterAt + 4, rowAt + 4), userEvent: 'select' })
    deleteCharBackward(view)
    // 可见内容交集只有数据行 a 格：删除其内容，分隔行与表头原样保留
    expect(view.state.doc.toString()).toBe(doc.replace('| a | b |', '|  | b |'))
    expect(view.contentDOM.querySelectorAll('.vsidian-table-grid-row')).toHaveLength(2)
    // 同一选区形态下键入：删除照常、插入（落在分隔行上）丢弃
    const second = makeEditView(doc, delimiterAt + 4)
    second.dispatch({ selection: EditorSelection.single(delimiterAt + 4, rowAt + 4), userEvent: 'select' })
    second.dispatch({ changes: { from: delimiterAt + 4, to: rowAt + 4, insert: 'x' }, userEvent: 'input.type' })
    expect(second.state.doc.toString()).toBe(doc.replace('| a | b |', '|  | b |'))
    second.destroy()
    view.destroy()
  })

  it('跨格选区粘贴含裸管道的文本：转义为 \\| 后保持列结构（B-3）', () => {
    const doc = '| 左 | 右 |\n| --- | --- |\n| a | b |'
    const from = doc.indexOf('a')
    const to = doc.indexOf('b') + 1
    const view = makeEditView(doc, from)
    view.dispatch({ selection: EditorSelection.single(from, to), userEvent: 'select' })
    view.dispatch({ changes: { from, to, insert: 'x|y' }, userEvent: 'input.paste' })
    // 裸管道转义后仍是一格内容，列数与网格不变
    expect(view.state.doc.line(3).text).toBe('| x\\|y |  |')
    expect(view.contentDOM.querySelectorAll('.vsidian-table-grid-row')).toHaveLength(2)
    expect(view.contentDOM.querySelectorAll('.vsidian-table-grid-row')[1]
      ?.querySelectorAll(':scope > .vsidian-table-grid-cell')).toHaveLength(2)
    view.destroy()
  })

  it('跨格选区粘贴含行内代码管道的文本：span 内不转义，与键入口径一致（评审 N-1 统一）', () => {
    const doc = '| 左 | 右 |\n| --- | --- |\n| a | b |'
    const from = doc.indexOf('a')
    const to = doc.indexOf('b') + 1
    const view = makeEditView(doc, from)
    view.dispatch({ selection: EditorSelection.single(from, to), userEvent: 'select' })
    view.dispatch({ changes: { from, to, insert: '`x|y`' }, userEvent: 'input.paste' })
    // span 内管道保留（GFM 渲染为代码内容），列数与网格不变
    expect(view.state.doc.line(3).text).toBe('| `x|y` |  |')
    expect(view.contentDOM.querySelectorAll('.vsidian-table-grid-row')).toHaveLength(2)
    view.destroy()
  })

  it('跨格选区粘贴多行文本：换行持久化为 <br>，表格源行不拆散（B-3 / A7 缺口）', () => {
    const doc = '前文\n\n| 左 | 右 |\n| --- | --- |\n| a | b |\n\n后文'
    const from = doc.indexOf('a')
    const to = doc.indexOf('b') + 1
    const view = makeEditView(doc, from)
    view.dispatch({ selection: EditorSelection.single(from, to), userEvent: 'select' })
    view.dispatch({ changes: { from, to, insert: 'x\r\ny' }, userEvent: 'input.paste' })
    expect(view.state.doc.line(5).text).toBe('| x<br>y |  |')
    expect(view.state.doc.toString().split('\n')).toHaveLength(doc.split('\n').length)
    expect(view.contentDOM.querySelectorAll('.vsidian-table-grid-row')).toHaveLength(2)
    view.destroy()
  })

  it('格内选区粘贴含裸管道与换行的文本：转义与 <br> 持久化同口径（B-3 格内路径）', () => {
    const doc = '| 左 | 右 |\n| --- | --- |\n| a | b |'
    const from = doc.indexOf('a')
    const view = makeEditView(doc, from + 1)
    view.dispatch({ selection: EditorSelection.single(from, from + 1), userEvent: 'select' })
    view.dispatch({ changes: { from, to: from + 1, insert: 'x|y\nz' }, userEvent: 'input.paste' })
    expect(view.state.doc.line(3).text).toBe('| x\\|y<br>z | b |')
    expect(view.contentDOM.querySelectorAll('.vsidian-table-grid-row')).toHaveLength(2)
    view.destroy()
  })

  it('键盘扩选起点落在表头管道上、终点覆盖末格内容尾后直接键入：等于删整表后在起点插入（C8）', () => {
    const view = makeEditView(TABLE_DOC, 0)
    // 起点 = blockFrom < from <= firstBoundary（表头行首管道内侧空白），
    // 终点 = 末格内容尾（4 之后）：「覆盖全部可见内容」分支与插入重叠
    const from = TABLE_DOC.indexOf('| 名字') + 1
    const to = TABLE_DOC.lastIndexOf('4') + 1
    view.dispatch({ selection: EditorSelection.single(from, to), userEvent: 'select' })
    view.dispatch({ changes: { from, to, insert: 'x' }, userEvent: 'input.type' })
    // ChangeSet.of 对重叠变更 flush+compose：删整块后插入落在删除区间起点之后
    expect(view.state.doc.toString()).toBe('# 表格样例\n\nx\n\n普通段落。\n')
    view.destroy()
  })

  it('选区从格内延伸到表外文本：格内容与表外文本按选区删除（#57）', () => {
    const view = makeEditView(TABLE_DOC, 0)
    const from = TABLE_DOC.indexOf('苹果')
    const head = TABLE_DOC.indexOf('普通段落') + 2
    view.dispatch({ selection: EditorSelection.single(from, head), userEvent: 'select' })
    deleteCharBackward(view)
    // 选区覆盖表内全部格内容与表后文本：格清空、表后「普通段」删除
    expect(view.state.doc.line(5).text).toBe('|  |  |')
    expect(view.state.doc.line(6).text).toBe('|  |  |')
    expect(view.state.doc.toString().endsWith('落。\n')).toBe(true)
    expect(view.contentDOM.querySelectorAll('.vsidian-table-grid-row')).toHaveLength(3)
    view.destroy()
  })

  it('删空整个表头行的跨格选区删除被拒绝，表格不静默消失（#57）', () => {
    const doc = 'a|b\n---|---\nc|d\n'
    const view = makeEditView(doc, 0)
    const from = doc.indexOf('a')
    const to = doc.indexOf('b') + 1
    view.dispatch({ selection: EditorSelection.single(from, to), userEvent: 'select' })
    deleteCharBackward(view)
    // 表头全部格内容为空白时 lezer 不再解析为表格；删除被拒绝，结构保持
    expect(view.state.doc.toString()).toBe(doc)
    expect(view.contentDOM.querySelectorAll('.vsidian-table-grid-row')).toHaveLength(2)
    view.destroy()
  })

  it('整表选区删除经权威链路写回，一次撤销整表恢复（#57）', async () => {
    const linked = await setupLinked(TABLE_DOC)
    const view = linked.controller.getView()!
    const first = TABLE_DOC.indexOf('名字')
    const last = TABLE_DOC.lastIndexOf('4') + 1
    view.dispatch({ selection: EditorSelection.single(first, last), userEvent: 'select' })
    deleteCharBackward(view)
    await settle()
    expect(linked.doc.getText()).toBe('# 表格样例\n\n\n\n普通段落。\n')
    expect(linked.hostSent.filter((msg) => msg.kind === 'edit.request')).toHaveLength(1)
    await linked.session.handleWebviewMessage(
      { kind: 'history.request', op: 'undo' },
      linked.sessionId,
    )
    await settle()
    expect(linked.doc.getText()).toBe(TABLE_DOC)
    expect(view.state.doc.toString()).toBe(TABLE_DOC)
    expect(view.contentDOM.querySelectorAll('.vsidian-table-grid-row')).toHaveLength(3)
    linked.controller.dispose()
  })

  it('数据行跨格删空保留填充与管道，网格结构不变（#57）', () => {
    const doc = 'a|b\n---|---\nc|d\n'
    const view = makeEditView(doc, 0)
    const from = doc.indexOf('c')
    const to = doc.indexOf('d') + 1
    view.dispatch({ selection: EditorSelection.single(from, to), userEvent: 'select' })
    deleteCharBackward(view)
    // c|d 两格删空各保留一个填充空格，分隔管道仍在，两列网格保持
    expect(view.state.doc.line(3).text).toBe(' | ')
    expect(view.contentDOM.querySelectorAll('.vsidian-table-grid-row')).toHaveLength(2)
    view.destroy()
  })

  it('特殊空白格组合提交遇全文重同步时保留本地净输入并暂停，不能静默覆盖', async () => {
    const source = 'a|b|c\n---|---|---\n | | \n'
    const linked = await setupLinked(source)
    const view = linked.controller.getView()!
    const pos = source.indexOf(' | | ') + 5
    view.dispatch({ selection: EditorSelection.single(pos) })
    view.contentDOM.dispatchEvent(new CompositionEvent('compositionstart'))
    view.dispatch({ changes: { from: pos, insert: '你' }, userEvent: 'input.type.compose' })
    linked.controller.handleHostMessage({ kind: 'doc.resync', version: 2, text: '远端全文\n' })
    view.contentDOM.dispatchEvent(new CompositionEvent('compositionend'))
    await settle()
    expect(view.state.doc.toString()).toContain('| | | 你 |')
    expect(view.state.doc.toString()).not.toBe('远端全文\n')
    expect(linked.hostSent.some((msg) => msg.kind === 'conflict.report')).toBe(true)
    expect((view.dom.closest('.vsidian-main')?.querySelector(':scope > .vsidian-suspend-banner') as HTMLElement)?.style.display)
      .toBe('flex')
    expect(linked.session.getConflictState(linked.sessionId)?.webviewText).toBe(view.state.doc.toString())
    linked.session.detachPanel(linked.sessionId)
    expect(linked.notices).toMatchObject([{ type: 'panel-closed-with-input', webviewText: view.state.doc.toString() }])
  })

  it.each(['doc.resync', 'suspendPanel'] as const)(
    'R10-S1：%s 挂起后，空白格 IME 提交及后续普通输入均可取回', async (trigger) => {
      const source = '原稿\n\na|b|c\n---|---|---\n | | \n'
      const linked = await setupLinked(source)
      const { controller, doc, session, sessionId } = linked
      const hostSuspends = trigger === 'suspendPanel'
      try {
        const view = controller.getView()!
        if (hostSuspends) {
          // 先入队本地写回，再让外部写入覆盖同一区间，走真实的冲突 ACK。
          view.dispatch({ changes: { from: 0, to: 1, insert: '新' }, userEvent: 'input.type' })
        }
        const pos = source.indexOf(' | | ') + 5
        view.dispatch({ selection: EditorSelection.single(pos) })
        view.contentDOM.dispatchEvent(new CompositionEvent('compositionstart'))
        view.dispatch({ changes: { from: pos, insert: '你' }, userEvent: 'input.type.compose' })
        await doc.applyChanges([{ offset: 0, length: 1, text: '远' }])
        if (hostSuspends) {
          await session.settleEdits()
        } else {
          await session.handleWebviewMessage({ kind: 'sync.request' }, sessionId)
        }
        expect(session.getConflictState(sessionId)?.suspended).toBe(hostSuspends)
        view.contentDOM.dispatchEvent(new CompositionEvent('compositionend'))
        await settle()

        const committed = `${hostSuspends ? '新' : '原'}稿\n\na|b|c\n---|---|---\n| | | 你 |\n`
        expect(view.state.doc.toString()).toBe(committed)
        expect(session.getConflictState(sessionId)?.webviewText).toBe(committed)

        const at = view.state.selection.main.head
        view.dispatch({ changes: { from: at, insert: 'x' }, selection: { anchor: at + 1 }, userEvent: 'input.type' })
        const latest = committed.replace('你 ', '你x ')
        expect(view.state.doc.toString()).toBe(latest)
        const report = linked.hostSent.filter((msg) => msg.kind === 'conflict.report').at(-1)
        expect(report?.text).toBe(latest)
        expect(report).not.toHaveProperty('compositionPending')
        expect(session.canHibernatePanel(sessionId)).toBe(false)

        expect.soft(session.getConflictState(sessionId)?.webviewText).toBe(latest)
        session.detachPanel(sessionId)
        expect(linked.notices.filter((notice) => notice.type === 'panel-closed-with-input'))
          .toMatchObject([{ sessionId, webviewText: latest }])
      } finally {
        controller.dispose()
      }
    },
  )

  it.each([
    ['!net', 'panel-closed-with-input'],
    ['!net', 'retired-composition'],
    ['!effective', 'panel-closed-with-input'],
    ['!effective', 'retired-composition'],
  ] as const)('R11-S1：仅页面挂起时，取消下一格 IME（%s）后仍可从 %s 取回', async (cancel, outcome) => {
    const source = '原稿\n\na|b|c\n---|---|---\n | | \n | | \n'
    const { controller, doc, session, sessionId, hostSent, notices } = await setupLinked(source)
    try {
      const view = controller.getView()!
      const pos = source.indexOf(' | | ') + 5
      view.dispatch({ selection: { anchor: pos } })
      view.contentDOM.dispatchEvent(new CompositionEvent('compositionstart'))
      view.dispatch({ changes: { from: pos, insert: '你' }, userEvent: 'input.type.compose' })
      await doc.applyChanges([{ offset: 0, length: 1, text: '远' }])
      await session.handleWebviewMessage({ kind: 'sync.request' }, sessionId)
      view.contentDOM.dispatchEvent(new CompositionEvent('compositionend'))
      await settle()

      const at = view.state.selection.main.head
      view.dispatch({ changes: { from: at, insert: 'x' }, selection: { anchor: at + 1 }, userEvent: 'input.type' })
      const latest = '原稿\n\na|b|c\n---|---|---\n| | | 你x |\n | | \n'
      expect(session.getConflictState(sessionId)).toMatchObject({ suspended: false, webviewText: latest })
      expect(session.canHibernatePanel(sessionId)).toBe(false)

      const other = latest.lastIndexOf(' | | ') + 5
      const beforeCancel = hostSent.length
      view.dispatch({ selection: { anchor: other } })
      view.contentDOM.dispatchEvent(new CompositionEvent('compositionstart'))
      if (cancel === '!effective') {
        view.dispatch({ changes: { from: other, insert: 'n' }, userEvent: 'input.type.compose' })
        view.dispatch({ changes: { from: other, to: other + 1 }, userEvent: 'input.type.compose' })
      }
      view.contentDOM.dispatchEvent(new CompositionEvent('compositionend'))
      await settle()

      expect(view.state.doc.toString()).toBe(latest)
      const cancelMessages = hostSent.slice(beforeCancel)
      expect(cancelMessages.filter((m) => m.kind === 'composition.changed')).toHaveLength(cancel === '!net' ? 0 : 2)
      const reports = cancelMessages.filter((m) => m.kind === 'conflict.report')
      expect(reports).toHaveLength(2)
      expect.soft(reports.at(-1)).toMatchObject({ text: latest, compositionPending: true })
      expect.soft(session.canHibernatePanel(sessionId)).toBe(false)

      if (outcome === 'panel-closed-with-input') session.detachPanel(sessionId)
      else await session.handleWebviewMessage({ kind: 'ready' }, sessionId)
      expect(notices).toMatchObject([{ type: outcome, sessionId, webviewText: latest }])
    } finally {
      controller.dispose()
    }
  })

  it('特殊空白格组合净结果替换了原空白时重建装饰，不保留预编辑旧格位', async () => {
    const source = 'a|b|c\n---|---|---\n | | \n'
    const linked = await setupLinked(source)
    const view = linked.controller.getView()!
    const pos = source.indexOf(' | | ') + 5
    view.dispatch({ selection: EditorSelection.single(pos) })
    view.contentDOM.dispatchEvent(new CompositionEvent('compositionstart'))
    view.dispatch({ changes: { from: pos - 1, to: pos, insert: '你' }, userEvent: 'input.type.compose' })
    view.contentDOM.dispatchEvent(new CompositionEvent('compositionend'))
    await settle()
    const actual = view.state.field(liveDecorationsField).decos
    const rebuilt = buildLivePreviewDecorations(view.state.doc, view.state.selection)
    expect(collect(actual)).toEqual(collect(rebuilt))
    expect(RangeSet.eq([actual], [rebuilt])).toBe(true)
    expect(view.contentDOM.querySelectorAll('.vsidian-table-grid-row')).toHaveLength(0)
    expect(linked.doc.getText()).toBe(view.state.doc.toString())
  })

  it('千行安全表格的组合取消仅重建当前行，不再全表扫描', async () => {
    const source = 'a|b|c\n---|---|---\n' +
      Array.from({ length: 1000 }, (_, i) => `a${i}|b${i}|c${i}\n`).join('') + ' | | \n'
    const linked = await setupLinked(source)
    const view = linked.controller.getView()!
    const pos = source.lastIndexOf(' | | ') + 5
    view.dispatch({ selection: EditorSelection.single(pos) })
    view.contentDOM.dispatchEvent(new CompositionEvent('compositionstart'))
    view.dispatch({ changes: { from: pos, insert: 'n' }, userEvent: 'input.type.compose' })
    view.dispatch({ changes: { from: pos, to: pos + 1, insert: '' }, userEvent: 'input.type.compose' })
    const before = getTableGridStats().rowsScanned
    view.contentDOM.dispatchEvent(new CompositionEvent('compositionend'))
    await settle()
    expect(getTableGridStats().rowsScanned - before).toBeLessThan(20)
    expect(view.contentDOM.querySelectorAll('.vsidian-table-grid-row').length).toBeGreaterThan(0)
  })

  it('长文档连续候选只发一次全文基线，后续候选桥消息随编辑量增长', async () => {
    const prefix = '```\n' + ('x'.repeat(1000) + '\n').repeat(1000) + '```\n\n'
    const source = prefix + 'a|b|c\n---|---|---\n | | \n'
    const linked = await setupLinked(source)
    const view = linked.controller.getView()!
    const pos = source.indexOf(' | | ') + 5
    view.dispatch({ selection: EditorSelection.single(pos) })
    view.contentDOM.dispatchEvent(new CompositionEvent('compositionstart'))
    let length = 0
    for (let i = 1; i <= 12; i++) {
      view.dispatch({ changes: { from: pos, to: pos + length, insert: 'n'.repeat(i) }, userEvent: 'input.type.compose' })
      length = i
    }
    const full = linked.hostSent.filter((msg) => msg.kind === 'conflict.report' && msg.compositionPending)
    const patches = linked.hostSent.filter((msg) => msg.kind === 'composition.changed')
    expect(full).toHaveLength(1)
    expect(patches).toHaveLength(12)
    expect(JSON.stringify(patches).length).toBeLessThan(12000)
    expect(linked.hostSent.filter((msg) => msg.kind === 'edit.request')).toHaveLength(0)
    view.contentDOM.dispatchEvent(new CompositionEvent('compositionend'))
    await settle()
    expect(linked.doc.getText()).toBe(view.state.doc.toString())
  })
  it('纯空白格 IME 组合预编辑与取消不规范化源行，也不向宿主写回', async () => {
    const source = 'a|b|c\n---|---|---\n | | \n'
    const linked = await setupLinked(source)
    const view = linked.controller.getView()!
    const pos = source.indexOf(' | | ') + 5
    view.dispatch({ selection: EditorSelection.single(pos) })
    view.contentDOM.dispatchEvent(new CompositionEvent('compositionstart'))
    view.contentDOM.dispatchEvent(new CompositionEvent('compositionupdate'))
    view.dispatch({ changes: { from: pos, insert: 'n' }, userEvent: 'input.type.compose' })
    expect(view.state.doc.line(3).text).toBe(' | | n')
    expect(view.contentDOM.querySelectorAll('.vsidian-table-grid-row')).toHaveLength(2)
    expect(view.contentDOM.querySelectorAll('.vsidian-table-grid-row')[1]
      ?.querySelectorAll(':scope > .vsidian-table-grid-cell')[2]?.textContent).toContain('n')
    expect(linked.hostSent.filter((msg) => msg.kind === 'edit.request')).toHaveLength(0)
    view.dispatch({ changes: { from: pos, to: pos + 1, insert: '' }, userEvent: 'input.type.compose' })
    view.contentDOM.dispatchEvent(new CompositionEvent('compositionend'))
    await settle()
    expect(view.state.doc.toString()).toBe(source)
    expect(view.contentDOM.querySelectorAll('.vsidian-table-grid-row')).toHaveLength(2)
    expect(linked.doc.getText()).toBe(source)
    expect(linked.hostSent.filter((msg) => msg.kind === 'edit.request')).toHaveLength(0)
    linked.session.detachPanel(linked.sessionId)
    expect(linked.notices.filter((notice) => notice.type === 'panel-closed-with-input')).toHaveLength(0)
  })

  it('纯空白格 IME 组合提交后补边界，只向宿主写一笔并维持目标列', async () => {
    const source = 'a|b|c\n---|---|---\n | | \n'
    const linked = await setupLinked(source)
    const view = linked.controller.getView()!
    const pos = source.indexOf(' | | ') + 5
    view.dispatch({ selection: EditorSelection.single(pos) })
    view.contentDOM.dispatchEvent(new CompositionEvent('compositionstart'))
    view.contentDOM.dispatchEvent(new CompositionEvent('compositionupdate'))
    view.dispatch({ changes: { from: pos, insert: 'ni' }, userEvent: 'input.type.compose' })
    expect(linked.hostSent.filter((msg) => msg.kind === 'edit.request')).toHaveLength(0)
    view.dispatch({ changes: { from: pos, to: pos + 2, insert: '你' }, userEvent: 'input.type.compose' })
    view.contentDOM.dispatchEvent(new CompositionEvent('compositionend'))
    await settle()
    expect(linked.hostSent.filter((msg) => msg.kind === 'edit.request')).toHaveLength(1)
    expect(linked.doc.getText()).toBe(view.state.doc.toString())
    expect(view.state.doc.line(3).text).toBe('| | | 你 |')
    expect(view.contentDOM.querySelectorAll('.vsidian-table-grid-row')[1]
      ?.querySelectorAll(':scope > .vsidian-table-grid-cell')).toHaveLength(3)
    const table = splitReadingBlocks(linked.doc.getText()).find((block) => block.kind === 'table')!
    expect(Array.from(createReadingBlockElement(table, linked.doc.getText()).querySelectorAll('tbody td'),
      (cell) => cell.textContent)).toEqual(['', '', '你'])
  })

  it('纯空白格组合中面板关闭：未写回的候选文本通过宿主快照可取回', async () => {
    const source = 'a|b|c\n---|---|---\n | | \n'
    const linked = await setupLinked(source)
    const view = linked.controller.getView()!
    const pos = source.indexOf(' | | ') + 5
    view.dispatch({ selection: EditorSelection.single(pos) })
    view.contentDOM.dispatchEvent(new CompositionEvent('compositionstart'))
    view.dispatch({ changes: { from: pos, insert: 'ni' }, userEvent: 'input.type.compose' })
    await settle()
    expect(linked.hostSent.filter((msg) => msg.kind === 'edit.request')).toHaveLength(0)
    linked.session.detachPanel(linked.sessionId)
    expect(linked.notices).toMatchObject([{ type: 'panel-closed-with-input', webviewText: view.state.doc.toString() }])
  })

  it('另一面板占住宿主队列时，空白格组合提交后立即关闭仍取回完整候选', async () => {
    const source = 'a|b|c\n---|---|---\n | | \n'
    const linked = await setupLinked(source)
    const blocker = linked.session.attachPanel({ send: () => undefined })
    await linked.session.handleWebviewMessage({ kind: 'ready' }, blocker)
    linked.doc.holdApply = true
    void linked.session.handleWebviewMessage({ kind: 'edit.request', sessionId: blocker, docUri: DOC_URI,
      seq: 1, baseVersion: 1, changes: [{ offset: 0, length: 0, text: 'X' }] }, blocker)
    await new Promise((resolve) => setTimeout(resolve, 0))
    const view = linked.controller.getView()!
    const pos = source.indexOf(' | | ') + 5
    view.dispatch({ selection: EditorSelection.single(pos) })
    view.contentDOM.dispatchEvent(new CompositionEvent('compositionstart'))
    view.dispatch({ changes: { from: pos, insert: '你' }, userEvent: 'input.type.compose' })
    view.contentDOM.dispatchEvent(new CompositionEvent('compositionend'))
    await settle()
    expect(linked.hostSent.filter((msg) => msg.kind === 'edit.request')).toHaveLength(1)
    expect(linked.hostSent.some((msg) => msg.kind === 'conflict.report' && msg.compositionPending === false)).toBe(true)
    linked.session.detachPanel(linked.sessionId)
    expect(linked.notices).toMatchObject([{ type: 'panel-closed-with-input', webviewText: view.state.doc.toString() }])
    expect(view.state.doc.line(3).text).toBe('| | | 你 |')
  })

  it.each([false, true])('纯空白格组合提交时外部%s增量按原有规则重定位或暂停', async (overlap) => {
    const source = 'a|b|c\n---|---|---\n | | \n'
    const linked = await setupLinked(source)
    const view = linked.controller.getView()!
    const pos = source.indexOf(' | | ') + 5
    view.dispatch({ selection: EditorSelection.single(pos) })
    view.contentDOM.dispatchEvent(new CompositionEvent('compositionstart'))
    view.dispatch({ changes: { from: pos, insert: 'ni' }, userEvent: 'input.type.compose' })
    const offset = overlap ? pos - 1 : 0
    linked.doc.content = source.slice(0, offset) + 'X' + source.slice(offset + 1)
    linked.doc.ver++
    linked.session.handleDocChanged([{ offset, length: 1, text: 'X' }], linked.doc.ver)
    view.dispatch({ changes: { from: pos, to: pos + 2, insert: '你' }, userEvent: 'input.type.compose' })
    view.contentDOM.dispatchEvent(new CompositionEvent('compositionend'))
    await settle()
    if (overlap) {
      expect(view.state.doc.toString()).toContain('你')
      expect(linked.hostSent.some((msg) => msg.kind === 'conflict.report')).toBe(true)
      expect(linked.notices.some((notice) => notice.type === 'conflict')).toBe(true)
    } else {
      expect(view.state.doc.toString()).toBe(linked.doc.getText())
      expect(linked.doc.getText()).toContain('X|b|c')
      expect(linked.doc.getText()).toContain('| | | 你 |')
    }
  })
  it.each([
    [2, 'input.paste'],
    [3, 'input.type.compose'],
  ])('%i 列纯空白行末格首次 %s 输入：单笔权威写回并在阅读视图保持目标列', async (columns, userEvent) => {
    const header = Array.from({ length: columns }, (_, i) => String.fromCharCode(97 + i)).join('|')
    const delimiter = Array(columns).fill('---').join('|')
    const source = `${header}\n${delimiter}\n | | \n`
    const linked = await setupLinked(source)
    const view = linked.controller.getView()!
    const pos = tableRowCellsForColumns(' | | ', source.indexOf(' | | '), columns)![columns - 1]!.contentFrom
    view.dispatch({ selection: EditorSelection.single(pos) })
    view.dispatch({ changes: { from: pos, insert: 'X' }, userEvent })
    await settle()
    expect(linked.doc.getText()).toBe(view.state.doc.toString())
    expect(linked.hostSent.filter((msg) => msg.kind === 'edit.request')).toHaveLength(1)
    expect(view.contentDOM.querySelectorAll('.vsidian-table-grid-row')[1]
      ?.querySelectorAll(':scope > .vsidian-table-grid-cell')).toHaveLength(columns)
    const table = splitReadingBlocks(linked.doc.getText()).find((block) => block.kind === 'table')!
    const reading = createReadingBlockElement(table, linked.doc.getText())
    expect(Array.from(reading.querySelectorAll('tbody td'), (cell) => cell.textContent))
      .toEqual(Array.from({ length: columns }, (_, i) => i === columns - 1 ? 'X' : ''))
  })
  it('视图单元格替换 → 权威文档更新 → 保存回读一致 → 再渲染一致', async () => {
    const linked = await setupLinked(TABLE_DOC)
    const view = linked.controller.getView()!
    const at = TABLE_DOC.indexOf('苹果')
    view.dispatch({ changes: { from: at, to: at + 2, insert: '香蕉' } })
    await settle()
    // 权威文档（保存回读语义）逐字一致：行内其余部分不动
    expect(linked.doc.getText()).toBe(TABLE_DOC.replace('苹果', '香蕉'))
    // 权威文本重建装饰与编辑后视图渲染一致（单元格内容更新、结构不变）
    const rebuilt = buildLivePreviewDecorations(view.state.doc, view.state.selection)
    expect(textsFor(rebuilt, LIVE_CLASS_NAMES.tableCell, view.state.doc.toString())).toContain('香蕉')
    expect(textsFor(rebuilt, LIVE_CLASS_NAMES.tableLine, view.state.doc.toString())).toHaveLength(4)
  })

  it('键入 | 转义经完整链路：权威文档落为 \\|（保存回读正确）', async () => {
    const linked = await setupLinked(TABLE_DOC)
    const view = linked.controller.getView()!
    view.dispatch({ selection: EditorSelection.single(TABLE_DOC.indexOf('果') + 1) })
    expect(tablePipeKeyHandler(view)).toBe(true)
    await settle()
    expect(linked.doc.getText()).toBe(TABLE_DOC.replace('| 苹果 | 3 |', '| 苹果\\| | 3 |'))
  })

  it.each([
    ['替换选区', true],
    ['纯插入', false],
  ])('格内粘贴多行文本（%s）：换行持久化为格内换行标记，表格源行不拆散', async (_name, asReplace) => {
    const linked = await setupLinked(TABLE_DOC)
    const view = linked.controller.getView()!
    const at = TABLE_DOC.indexOf('苹果')
    view.dispatch({ selection: EditorSelection.single(asReplace ? at : at) })
    view.dispatch({
      changes: asReplace ? { from: at, to: at + 2, insert: 'a\r\nb\nc' } : { from: at, insert: 'x\ny' },
      userEvent: 'input.paste',
    })
    await settle()
    const pasted = asReplace ? 'a<br>b<br>c' : 'x<br>y苹果'
    const expected = TABLE_DOC.replace('| 苹果 | 3 |', `| ${pasted} | 3 |`)
    expect(linked.doc.getText()).toBe(expected)
    // live 网格保持完整：表格四行未被拆散降级为源码
    expect(textsFor(buildLivePreviewDecorations(view.state.doc, view.state.selection),
      LIVE_CLASS_NAMES.tableLine, view.state.doc.toString())).toHaveLength(4)
    // 阅读视图仍是表格块，粘贴的换行渲染为 <br>
    const table = splitReadingBlocks(linked.doc.getText()).find((block) => block.kind === 'table')!
    const reading = createReadingBlockElement(table, linked.doc.getText())
    const firstBodyCell = reading.querySelectorAll('tbody td')[0]!
    expect(firstBodyCell.querySelectorAll('br')).toHaveLength(asReplace ? 2 : 1)
  })

  it('撤销一次 = 撤销一次单元格提交（宿主权威栈回流）', async () => {
    const linked = await setupLinked(TABLE_DOC)
    const view = linked.controller.getView()!
    const at = TABLE_DOC.indexOf('苹果')
    view.dispatch({ changes: { from: at, to: at + 2, insert: '香蕉' } })
    await settle()
    expect(linked.doc.getText()).toContain('香蕉')
    await linked.session.handleWebviewMessage(
      { kind: 'history.request', op: 'undo' },
      linked.sessionId,
    )
    await settle()
    expect(linked.doc.getText()).toBe(TABLE_DOC)
    expect(view.state.doc.toString()).toBe(TABLE_DOC)
  })

  it('外部变更（另一面板改同一表格）经统一 doc.changed 链路应用', async () => {
    const linked = await setupLinked(TABLE_DOC)
    const view = linked.controller.getView()!
    const at = TABLE_DOC.indexOf('苹果')
    view.dispatch({ changes: { from: at, to: at + 2, insert: '芒果' } })
    await settle() // 本地编辑确认（权威已含芒果）
    // 另一面板把数量 3 → 30（权威系坐标基于已确认文本）
    const three = TABLE_DOC.indexOf('| 3 |') + 2
    const externalText = linked.doc.getText().replace('| 3 |', '| 30 |')
    linked.doc.content = externalText
    linked.doc.ver++
    linked.session.handleDocChanged([{ offset: three, length: 1, text: '30' }], linked.doc.ver)
    await settle()
    expect(view.state.doc.toString()).toContain('芒果')
    expect(view.state.doc.toString()).toContain('| 30 |')
    expect(linked.doc.getText()).toContain('芒果')
    expect(linked.doc.getText()).toContain('| 30 |')
  })

  it('IME 组合期间外部增量缓冲；组合上屏后对账不丢输入', async () => {
    const linked = await setupLinked(TABLE_DOC)
    const view = linked.controller.getView()!
    const at = TABLE_DOC.indexOf('苹果') + 2
    view.dispatch({ selection: EditorSelection.single(at) })
    view.contentDOM.dispatchEvent(new CompositionEvent('compositionstart'))
    // 组合期间外部把 4 → 40
    const four = TABLE_DOC.indexOf('| 4 |') + 2
    linked.doc.content = TABLE_DOC.replace('| 4 |', '| 40 |')
    linked.doc.ver++
    linked.session.handleDocChanged([{ offset: four, length: 1, text: '40' }], linked.doc.ver)
    // 组合文本上屏（CM6 在 compositionend 后的最终事务形态）
    view.dispatch({ changes: { from: at, insert: '汁' }, userEvent: 'input.type.compose' })
    view.contentDOM.dispatchEvent(new CompositionEvent('compositionend'))
    await settle()
    expect(view.state.doc.toString()).toContain('苹果汁')
    expect(view.state.doc.toString()).toContain('| 40 |')
    expect(linked.doc.getText()).toContain('苹果汁')
    expect(linked.doc.getText()).toContain('| 40 |')
    expect(view.contentDOM.querySelectorAll('.vsidian-table-grid-row')).toHaveLength(3)
  })

  it('网格边框附近点击被约束在被点击的单元格源区间，不落到隐藏管道符', () => {
    const view = new EditorView({
      parent: document.body.appendChild(document.createElement('div')),
      state: EditorState.create({ doc: TABLE_DOC, extensions: [livePreviewDecorations] }),
    })
    const first = view.contentDOM.querySelectorAll<HTMLElement>('.vsidian-table-grid-row')[1]!
      .querySelector<HTMLElement>('.vsidian-table-grid-cell')!
    const pipe = TABLE_DOC.indexOf('| 苹果 |')
    const hit = vi.spyOn(view, 'posAtCoords').mockReturnValue(pipe)
    const originalPosAtDOM = view.posAtDOM.bind(view)
    const domMap = vi.spyOn(view, 'posAtDOM').mockImplementation((node, offset) =>
      node === first ? pipe : originalPosAtDOM(node, offset))
    first.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }))
    expect(view.state.selection.main.from).toBe(pipe + 2)
    view.dispatch({ selection: EditorSelection.single(pipe) }) // 浏览器默认定位若晚于装饰处理
    first.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0 }))
    expect(view.state.selection.main.from).toBe(pipe + 2)
    expect(view.contentDOM.querySelectorAll('.vsidian-table-grid-row')).toHaveLength(3)
    hit.mockRestore()
    domMap.mockRestore()
    view.destroy()
  })

  it('活动格粘贴经同一 CM6 事务写回，网格和邻格不变', async () => {
    const linked = await setupLinked(TABLE_DOC)
    const view = linked.controller.getView()!
    const at = TABLE_DOC.indexOf('苹果') + 2
    view.dispatch({ selection: EditorSelection.single(at) })
    view.dispatch({ changes: { from: at, insert: '汁' }, userEvent: 'input.paste' })
    await settle()
    expect(linked.doc.getText()).toBe(TABLE_DOC.replace('苹果', '苹果汁'))
    expect(view.contentDOM.querySelectorAll('.vsidian-table-grid-row')).toHaveLength(3)
    expect(view.contentDOM.querySelectorAll('.vsidian-table-grid-row')[1]
      ?.querySelectorAll(':scope > .vsidian-table-grid-cell')).toHaveLength(2)
  })

  it('单元格在途编辑与外部变更真重叠：暂停并保留输入（不静默丢字）', async () => {
    const linked = await setupLinked(TABLE_DOC)
    const view = linked.controller.getView()!
    linked.doc.holdApply = true // 写回在途挂起（未确认状态）
    const at = TABLE_DOC.indexOf('苹果')
    view.dispatch({ changes: { from: at, to: at + 2, insert: '梨' } })
    // 外部直接覆盖同一区间（权威系）——与未确认编辑真重叠
    linked.doc.content = TABLE_DOC.replace('苹果', '外部改')
    linked.doc.ver++
    linked.session.handleDocChanged(
      [{ offset: at, length: 2, text: '外部改' }],
      linked.doc.ver,
    )
    await settle()
    // 本地输入保留、写回暂停（conflict.report 上报）
    expect(view.state.doc.toString()).toContain('梨')
    expect(linked.hostSent.some((m) => m.kind === 'conflict.report')).toBe(true)
  })
})

// ---- 大表性能边界 ----

function bigTableDoc(rows: number): string {
  const lines = ['| 名字 | 数量 | 备注 |', '| --- | :---: | --- |']
  for (let i = 1; i <= rows; i++) {
    lines.push(`| 第${i}项 | ${i} | 备注内容 ${i} |`)
  }
  lines.push('')
  return lines.join('\n')
}

it('千行表纯空白格首键资格判断只触及有界行数', () => {
  const doc = 'a|b|c\n---|---|---\n' + Array.from({ length: 1000 }, (_, i) => `a${i}|b${i}|c${i}\n`).join('') + ' | | \n'
  const state = EditorState.create({ doc, extensions: [livePreviewDecorations] })
  const line = state.doc.line(state.doc.lines - 1)
  const spy = vi.spyOn(state.doc, 'lineAt')
  expect(blankRowInputPlan(state, line.from + 5, line.from + 5, 'X')).not.toBeNull()
  expect(spy.mock.calls.length).toBeLessThan(16)
  spy.mockRestore()
})

describe('千行单表性能边界', () => {
  it('光标跨行仅重建局部装饰，不重复遍历整张表规划网格', () => {
    const doc = bigTableDoc(1000)
    const state0 = EditorState.create({ doc, extensions: [liveDecorationsField] })
    const before = getTableGridStats()
    const at = state0.doc.line(502).from + 3
    const state1 = state0.update({ selection: EditorSelection.single(at) }).state
    const after = getTableGridStats()
    expect(state1.doc.toString()).toBe(doc)
    expect(after.rowsScanned - before.rowsScanned).toBeLessThan(20)
  })
  it('网格 DOM 仍由 CM6 视口裁剪，千行表不常驻全部单元格节点', () => {
    const doc = bigTableDoc(1000)
    const view = new EditorView({
      parent: document.body.appendChild(document.createElement('div')),
      state: EditorState.create({ doc, extensions: [livePreviewDecorations] }),
    })
    expect(view.contentDOM.querySelectorAll('.vsidian-table-grid-cell').length).toBeLessThan(150)
    view.destroy()
  })

  it('装饰全量构建在时限内完成且行数正确', () => {
    const doc = bigTableDoc(1000)
    const text = Text.of(doc.split('\n'))
    const t0 = performance.now()
    const set = buildLivePreviewDecorations(text, EditorSelection.single(0))
    const elapsed = performance.now() - t0
    expect(textsFor(set, LIVE_CLASS_NAMES.tableLine, doc)).toHaveLength(1002)
    // 宽松上限（CI 抖动余量）；具体数值记录于 docs/perf
    expect(elapsed).toBeLessThan(2000)
  })

  it('单格编辑的增量装饰更新与全量重建对拍一致（时限内）', () => {
    const doc = bigTableDoc(1000)
    const state0 = EditorState.create({
      doc,
      extensions: [liveDecorationsField],
      selection: EditorSelection.single(0),
    })
    // 第 500 数据行（全文行号 502）的单元格内容替换
    const line = state0.doc.line(502)
    const cellAt = line.from + line.text.indexOf('500') // 数量列内容
    const t0 = performance.now()
    const tr = state0.update({
      changes: { from: cellAt, to: cellAt + 3, insert: '五百' },
      selection: EditorSelection.single(cellAt),
    })
    const elapsed = performance.now() - t0
    const full = buildLivePreviewDecorations(tr.state.doc, tr.state.selection)
    expect(RangeSet.eq([tr.state.field(liveDecorationsField).decos], [full])).toBe(true)
    expect(elapsed).toBeLessThan(500)
  })

  it('千行表单元格编辑写回链路正确（首尾行编辑均落盘正确）', async () => {
    const doc = bigTableDoc(1000)
    const linked = await setupLinked(doc)
    const view = linked.controller.getView()!
    const first = view.state.doc.line(3) // 首个数据行
    const last = view.state.doc.line(1002) // 末个数据行
    view.dispatch({
      changes: [
        { from: first.from + 2, to: first.from + 5, insert: '首行政' },
        { from: last.from + 2, to: last.from + 8, insert: '末行政' },
      ],
    })
    await settle()
    const saved = linked.doc.getText()
    expect(saved).toContain('| 首行政 | 1 | 备注内容 1 |')
    expect(saved).toContain('| 末行政 | 1000 | 备注内容 1000 |')
    expect(saved.split('\n')).toHaveLength(1003)
  })
})


// ---- #372 离开编辑后的整表高度优化（调度层契约） ----

describe('#372 离开编辑后的整表高度优化（调度层）', () => {
  const cjk = (n: number): string => '汉'.repeat(n)
  /** 可优化两列表：与纯函数契约的可改进表同构（d1 A=44 汉字/B=5 汉字，
   *  d2 A=1 汉字/B=8 汉字）——轻量基线把宽度过度分给 A 列，最优布局下
   *  d1/d2 的 B 列各少折一行，整表估算高度更低 */
  const OPT_TABLE = [
    '前文', '',
    '| 功能 | 说明 |',
    '| --- | --- |',
    `| ${cjk(44)} | ${cjk(5)} |`,
    `| ${cjk(1)} | ${cjk(8)} |`,
    '', '后文', '',
  ].join('\n')
  const RIGHT_HEAVY_CELLS = [[` ${cjk(5)} `, ` ${cjk(26)} `], [` ${cjk(8)} `, ` ${cjk(1)} `]]
  const RIGHT_HEAVY_ROWS = RIGHT_HEAVY_CELLS.map(cells => `|${cells.join('|')}|`).join('\n')
  const QUOTED_OPT_TABLE = OPT_TABLE.replace(/^\|/gm, '> |')
  /** 度量注入（含 availablePx——确定性像素轨道输入；unitPx=10） */
  const OPT_METRICS = { contentPx: 60, cellBoxPx: 0, availablePx: 340 }
  /** 表头行号（OPT_TABLE 内）：3=表头 4=分隔 5/6=数据 */
  const HEADER_LINE = 3

  /** 表格行内第一个数据格内容位（lineNo 行，跳过行首 `| `） */
  const firstCellPos = (view: EditorView, lineNo: number): number => {
    const line = view.state.doc.line(lineNo)
    return line.from + line.text.indexOf('|') + 2
  }

  /** 光标先进表再注入度量：扫描跳过活动表，仍可优化其他可见表。 */
  async function setupActive(text = OPT_TABLE, activeLine = 5): Promise<LinkedPanel & { view: EditorView }> {
    const linked = await setupLinked(text)
    const view = linked.controller.getView()!
    view.dispatch({ selection: EditorSelection.single(firstCellPos(view, activeLine)) })
    view.dispatch({ effects: metricsCompartment.reconfigure(tableMetricsFacet.of(OPT_METRICS)) })
    await settle()
    return { ...linked, view }
  }

  /** 当前视图首表的网格计划模板（无计划时报错） */
  const templateOf = (view: EditorView): string => {
    const plans = view.state.field(liveDecorationsField).gridPlans
    for (const plan of plans.values()) {
      if (plan) return plan.template
    }
    throw new Error('应存在网格计划')
  }

  /** 同 doc 同度量的轻量基线模板（#142/#371 口径全量重建） */
  const lightweightTemplate = (doc: string): string => {
    const state = EditorState.create({ doc, extensions: [livePreviewDecorations] })
      .update({ effects: metricsCompartment.reconfigure(tableMetricsFacet.of(OPT_METRICS)) }).state
    for (const plan of state.field(liveDecorationsField).gridPlans.values()) {
      if (plan) return plan.template
    }
    throw new Error('应存在网格计划')
  }

  it('表内连续编辑/切格/多光标/矩形选区/composition 期间完整搜索调用为零', async () => {
    const { view } = await setupActive()
    const before = getTableOptimizeStats()
    // 表内切格（纯选区事务）
    view.dispatch({ selection: EditorSelection.single(firstCellPos(view, 6)) })
    // 多光标：跨行两格
    view.dispatch({ selection: EditorSelection.create([
      EditorSelection.cursor(firstCellPos(view, 5)),
      EditorSelection.cursor(firstCellPos(view, 6) + 10),
    ]) })
    // 表内键入（doc 变更）
    const pos = firstCellPos(view, 6)
    view.dispatch({ changes: { from: pos, insert: '字' }, selection: EditorSelection.single(pos + 1) })
    await settle()
    // composition：组合期输入 + 定稿（仍在表内）
    const cpos = firstCellPos(view, 5) + 2
    view.dispatch({ selection: EditorSelection.single(cpos) })
    view.contentDOM.dispatchEvent(new CompositionEvent('compositionstart'))
    view.dispatch({ changes: { from: cpos, to: cpos + 1, insert: '词' }, userEvent: 'input.type.compose' })
    view.contentDOM.dispatchEvent(new CompositionEvent('compositionend'))
    // 矩形格区属于该表（region 活动定义）
    const headerLine = view.state.doc.line(HEADER_LINE)
    view.dispatch({ effects: setTableRegion.of({
      tableFrom: headerLine.from, rowFrom: 0, rowTo: 1, columnFrom: 0, columnTo: 1 }) })
    await settle()
    const after = getTableOptimizeStats()
    expect(after.searches - before.searches).toBe(0)
    expect(after.publishes - before.publishes).toBe(0)
  })

  it('离开最后一个表内选区后恰好一次完整优化并发布；同版本去重；零写回', async () => {
    const linked = await setupActive()
    const view = linked.view
    const before = getTableOptimizeStats()
    const editRequestsBefore = linked.hostSent.filter((m) => m.kind === 'edit.request').length
    const docTextBefore = linked.doc.getText()
    // 离开：光标移到表外正文
    view.dispatch({ selection: EditorSelection.single(view.state.doc.line(9).from) })
    await settle()
    const once = getTableOptimizeStats()
    expect(once.searches - before.searches).toBe(1)
    expect(once.publishes - before.publishes).toBe(1)
    // 发布的是优化模板（≠ 轻量基线）——高度更低的重排经既有装饰通道生效
    const optimized = templateOf(view)
    expect(optimized).not.toBe(lightweightTemplate(view.state.doc.toString()))
    // 零写回：无 edit.request、宿主文本不变、视图文本不变（纯效果事务）
    expect(linked.hostSent.filter((m) => m.kind === 'edit.request').length).toBe(editRequestsBefore)
    expect(linked.doc.getText()).toBe(docTextBefore)
    expect(view.state.doc.toString()).toBe(docTextBefore)
    // 同版本去重：再进出一次（无内容变化）不重复搜索
    view.dispatch({ selection: EditorSelection.single(firstCellPos(view, 5)) })
    view.dispatch({ selection: EditorSelection.single(view.state.doc.line(9).from) })
    await settle()
    const again = getTableOptimizeStats()
    expect(again.searches - once.searches).toBe(0)
    expect(again.publishes - once.publishes).toBe(0)
    expect(templateOf(view)).toBe(optimized)
  })

  async function withPaddedTable(
    run: (view: EditorView, headerLine: number, optimized: string) => Promise<void>,
    extraTables = '',
  ): Promise<void> {
    // 直连 body 的视图（setupLinked 的宿主挂在 detached div，CM6 无法测量，
    // viewport 恒全覆盖、scrollIntoView 恒 no-op——无法触达滚动路径）；长文
    // 档垫前后文使表居于中部，scrollIntoView 才有真实视口位移（jsdom 探针
    // 实证：连接态下 scrollIntoView 产生 viewportChanged=true 的 update）
    const pad = (n: number, tag: string): string =>
      Array.from({ length: n }, (_, i) => `${tag}垫行${i}`).join('\n')
    const text = `${pad(150, '前')}\n${OPT_TABLE}\n${pad(150, '后')}\n${extraTables ? `\n${extraTables}` : ''}`
    const host = document.body.appendChild(document.createElement('div'))
    const view = new EditorView({
      parent: host,
      state: EditorState.create({ doc: text, extensions: [livePreviewDecorations] }),
    })
    try {
      const headerLine = 150 + HEADER_LINE
      // 就绪链路（同 setupActive）：先进表（活动态）再注入度量——挂载/度量
      // 扫描不提前优化该表
      view.dispatch({ selection: EditorSelection.single(firstCellPos(view, headerLine)) })
      view.dispatch({ effects: metricsCompartment.reconfigure(tableMetricsFacet.of(OPT_METRICS)) })
      await settle()
      const lightweight = templateOf(view)
      const before = getTableOptimizeStats()
      view.dispatch({ selection: EditorSelection.single(0) })
      await settle()
      expectOptimizeDelta(before, { scans: 1, searches: 1, publishes: 1 })
      const optimized = templateOf(view)
      expect(optimized).not.toBe(lightweight)
      await run(view, headerLine, optimized)
    } finally {
      view.destroy()
      host.remove()
    }
  }

  async function scrollAwayAndBack(view: EditorView, pos: number): Promise<void> {
    const visible = () => view.visibleRanges.some(({ from, to }) => from <= pos && pos <= to)
    view.dispatch({ effects: EditorView.scrollIntoView(0, { y: 'start' }) })
    await settle()
    expect(visible()).toBe(false)
    view.dispatch({ effects: EditorView.scrollIntoView(pos, { y: 'center' }) })
    await settle()
    expect(visible()).toBe(true)
  }

  function expectOptimizeDelta(
    before: ReturnType<typeof getTableOptimizeStats>,
    { scans = 0, searches = 0, publishes = 0 } = {},
  ): void {
    const after = getTableOptimizeStats()
    expect({
      structureScans: after.structureScans - before.structureScans,
      signatureScans: after.signatureScans - before.signatureScans,
      searches: after.searches - before.searches,
      publishes: after.publishes - before.publishes,
    }).toEqual({ structureScans: scans, signatureScans: scans, searches, publishes })
  }

  it('纯滚动或表后正文编辑后多次滚回：零重扫、零搜索、零发布', async () => {
    await withPaddedTable(async (view, headerLine) => {
      const tablePos = firstCellPos(view, headerLine)
      const before = getTableOptimizeStats()
      await scrollAwayAndBack(view, tablePos)
      expectOptimizeDelta(before)

      const tail = view.state.doc.line(view.state.doc.lines - 1)
      view.dispatch({ changes: { from: tail.from, insert: '增' }, selection: EditorSelection.single(tail.from + 1) })
      await scrollAwayAndBack(view, tablePos)
      await scrollAwayAndBack(view, tablePos)
      expectOptimizeDelta(before)
    })
  })

  it('表前正文增删迁移表格坐标：滚回不重扫，保留已优化轨道串', async () => {
    await withPaddedTable(async (view, headerLine, optimized) => {
      const tablePos = firstCellPos(view, headerLine)
      const before = getTableOptimizeStats()
      // 两次事务在同一轮 flush 前发生，净增一字并平移下方表格。
      view.dispatch({ changes: { from: 0, insert: '插入' } })
      view.dispatch({ changes: { from: 1, to: 2 } })
      expect(firstCellPos(view, headerLine)).toBe(tablePos + 1)
      await scrollAwayAndBack(view, tablePos + 1)
      expectOptimizeDelta(before)
      // 回表后局部重发行装饰也不得从优化模板回落为轻量模板。
      view.dispatch({ selection: EditorSelection.single(tablePos + 1) })
      expectUniformTracks(view, optimized)
    })
  })

  it.each(['表内替换后恢复原文', '表尾邻行行尾插入空格'])('%s：离开时只核验一次指纹', async (edit) => {
    await withPaddedTable(async (view, headerLine) => {
      const tablePos = firstCellPos(view, headerLine)
      const before = getTableOptimizeStats()
      const cell = firstCellPos(view, headerLine + 2)
      view.dispatch({ selection: EditorSelection.single(cell) })
      if (edit === '表内替换后恢复原文') {
        // 恢复的是原字符，合成的变更仍包含一次替换，必须核验内容指纹。
        view.dispatch({ changes: { from: cell, to: cell + 1, insert: '山' } })
        view.dispatch({ changes: { from: cell, to: cell + 1, insert: '汉' } })
      } else {
        const guardTo = view.state.doc.line(headerLine + 4).to
        view.dispatch({ changes: { from: guardTo, insert: ' ' } })
      }
      view.dispatch({ selection: EditorSelection.single(0) })
      await settle()
      expectOptimizeDelta(before, { scans: 1 })
      const checked = getTableOptimizeStats()

      await scrollAwayAndBack(view, tablePos)
      await scrollAwayAndBack(view, tablePos)
      expectOptimizeDelta(checked)
    })
  })

  it('同一 flush 窗口内插入再删除：净空变更，滚回仍零扫描', async () => {
    await withPaddedTable(async (view, headerLine) => {
      const cell = firstCellPos(view, headerLine + 2)
      const before = getTableOptimizeStats()
      view.dispatch({ changes: { from: cell, insert: '字' } })
      view.dispatch({ changes: { from: cell, to: cell + 1 } })
      await scrollAwayAndBack(view, firstCellPos(view, headerLine))
      expectOptimizeDelta(before)
    })
  })

  it('跨 flush 还原表内内容：离表只补一次指纹，之后滚回零扫描', async () => {
    await withPaddedTable(async (view, headerLine) => {
      const tablePos = firstCellPos(view, headerLine)
      const cell = firstCellPos(view, headerLine + 2)
      view.dispatch({ selection: EditorSelection.single(cell) })
      const before = getTableOptimizeStats()
      view.dispatch({ changes: { from: cell, insert: '字' } })
      // 视口确实离开再进入，触发 flush 结算坐标；光标仍在表内，不搜也不重建指纹。
      await scrollAwayAndBack(view, tablePos)
      expectOptimizeDelta(before)
      view.dispatch({ changes: { from: cell, to: cell + 1 } })
      view.dispatch({ selection: EditorSelection.single(0) })
      await settle()
      expectOptimizeDelta(before, { scans: 1 })
      const checked = getTableOptimizeStats()
      await scrollAwayAndBack(view, tablePos)
      expectOptimizeDelta(checked)
    })
  })

  it('整表删除不保留旧签名：原位置重建同内容或不同内容都重新优化', async () => {
    await withPaddedTable(async (view, headerLine, optimized) => {
      const from = view.state.doc.line(headerLine).from
      const to = view.state.doc.line(headerLine + 3).to
      const original = view.state.sliceDoc(from, to)
      const paragraph = '普通段落'
      view.dispatch({ changes: { from, to, insert: paragraph } })
      await scrollAwayAndBack(view, from)

      const reinsert = async (insert: string, replacedLength = 0) => {
        const before = getTableOptimizeStats()
        view.dispatch({
          changes: { from, to: from + replacedLength, insert },
          selection: EditorSelection.single(from + 2),
        })
        view.dispatch({ selection: EditorSelection.single(0) })
        await settle()
        // 同内容也应重新搜索，不能命中已删除表格留下的旧签名。
        expect(getTableOptimizeStats().searches - before.searches).toBe(1)
        return templateOf(view)
      }
      expect(await reinsert(original, paragraph.length)).toBe(optimized)

      view.dispatch({ changes: { from, to } })
      await scrollAwayAndBack(view, from)
      const mirrored = [
        '| 功能 | 说明 |', '| --- | --- |',
        `| ${cjk(5)} | ${cjk(44)} |`, `| ${cjk(8)} | ${cjk(1)} |`,
      ].join('\n')
      const template = await reinsert(mirrored)
      expect(template).not.toBe(optimized)
      expect(template).not.toBe(lightweightTemplate(view.state.doc.toString()))
    })
  })

  // 小表的轻量模板已经最优，缓存淘汰可通过重扫/搜索次数独立观测。
  const CACHE_TABLE = '| 甲 | 乙 |\n| --- | --- |\n| 一 | 二 |\n\n'
  const cacheTableOffsets = Array.from({ length: TABLE_OPT_TRACKED_TABLES + 1 }, (_, i) => i * CACHE_TABLE.length)
  const cacheTableState = (selectAll = false): EditorState => {
    const doc = CACHE_TABLE.repeat(cacheTableOffsets.length)
    return EditorState.create({
      doc,
      selection: EditorSelection.single(0, selectAll ? doc.length : 0),
      extensions: [livePreviewDecorations],
    }).update({ effects: metricsCompartment.reconfigure(tableMetricsFacet.of(OPT_METRICS)) }).state
  }

  it('调度缓存满容量：命中刷新热序，新增时只淘汰下一张最久未用的表', async () => {
    // 全选让可见扫描跳过所有表；只通过结构重算效果控制缓存访问顺序。
    const view = new EditorView({ state: cacheTableState(true), parent: document.createElement('div') })
    try {
      const request = async (offsets: readonly number[]) => {
        view.dispatch({ effects: offsets.map((from) => requestTableReworkOptimize.of(from)) })
        await settle()
      }
      const [hot, cold, survivor] = cacheTableOffsets
      const before = getTableOptimizeStats()
      await request(cacheTableOffsets.slice(0, TABLE_OPT_TRACKED_TABLES))
      expectOptimizeDelta(before, { scans: TABLE_OPT_TRACKED_TABLES, searches: TABLE_OPT_TRACKED_TABLES })

      const full = getTableOptimizeStats()
      await request([hot!])
      expectOptimizeDelta(full)
      await request([cacheTableOffsets[TABLE_OPT_TRACKED_TABLES]!])
      expectOptimizeDelta(full, { scans: 1, searches: 1 })

      const evicted = getTableOptimizeStats()
      await request([hot!, survivor!])
      expectOptimizeDelta(evicted)
      await request([cold!])
      expectOptimizeDelta(evicted, { scans: 1, searches: 1 })
    } finally {
      view.destroy()
    }
  })

  it.each(['新模板', '同模板'])('优化模板登记满容量：%s续热，不淘汰刚发布的表', (mode) => {
    const [hot, cold, survivor] = cacheTableOffsets
    const first = 'minmax(min(60px, 50%), 220fr) minmax(min(60px, 50%), 120fr)'
    const refreshed = mode === '同模板' ? first : 'minmax(min(60px, 50%), 120fr) minmax(min(60px, 50%), 220fr)'
    let state = cacheTableState()
    const publish = (offsets: readonly number[], template: string) => {
      state = state.update({
        effects: offsets.map((tableFrom) => applyTableHeightPlan.of({
          doc: state.doc, tableFrom, columns: 2, metricsSig: tableMetricsSig(OPT_METRICS), template,
        })),
      }).state
    }
    publish(cacheTableOffsets.slice(0, TABLE_OPT_TRACKED_TABLES), first)
    const before = getTableOptimizeStats()
    publish([hot!], refreshed)
    const after = getTableOptimizeStats()
    expect(after.discards - before.discards).toBe(mode === '同模板' ? 1 : 0)
    expect(after.publishes - before.publishes).toBe(mode === '同模板' ? 0 : 1)
    expect(state.field(liveDecorationsField).gridOverrides.size).toBe(TABLE_OPT_TRACKED_TABLES)
    const newest = cacheTableOffsets[TABLE_OPT_TRACKED_TABLES]!
    publish([newest], first)

    const overrides = state.field(liveDecorationsField).gridOverrides
    expect(overrides.size).toBe(TABLE_OPT_TRACKED_TABLES)
    expect(overrides.has(cold!)).toBe(false)
    expect(overrides.get(hot!)?.template).toBe(refreshed)
    expect(overrides.get(survivor!)?.template).toBe(first)
    expect(overrides.get(newest)?.template).toBe(first)
    const baseline = lightweightTemplate(CACHE_TABLE)
    expect(inlineTrackTemplates(state, cold!, survivor! - 1)).toEqual([baseline, baseline])
    state = state.update({ selection: EditorSelection.single(cold! + 2) }).state
    expect(inlineTrackTemplates(state, cold!, survivor! - 1)).toEqual([baseline, baseline])
  })

  it('优化模板被独立淘汰时，滚回仍能重新优化并发布', async () => {
    const tail = CACHE_TABLE.repeat(TABLE_OPT_TRACKED_TABLES)
    await withPaddedTable(async (view, headerLine, optimized) => {
      const { doc } = view.state
      const tableFrom = doc.line(headerLine).from
      const to = doc.line(headerLine + 3).to
      view.dispatch({
        effects: cacheTableOffsets.slice(0, TABLE_OPT_TRACKED_TABLES).map(offset => applyTableHeightPlan.of({
          doc, tableFrom: doc.length - tail.length + offset, columns: 2, metricsSig: tableMetricsSig(OPT_METRICS),
          template: 'minmax(min(60px, 50%), 220fr) minmax(min(60px, 50%), 120fr)',
        })),
      })
      expect(view.state.field(liveDecorationsField).gridOverrides.has(tableFrom)).toBe(false)
      const before = getTableOptimizeStats()
      await scrollAwayAndBack(view, firstCellPos(view, headerLine))
      expectOptimizeDelta(before, { scans: 1, searches: 1, publishes: 1 })
      expect(view.state.field(liveDecorationsField).gridOverrides.get(tableFrom)?.template).toBe(optimized)
      expect(inlineTrackTemplates(view.state, tableFrom, to)).toEqual([optimized, optimized, optimized])
    }, tail)
  })

  it('待执行期间重新入表取消：同版本不触发搜索', async () => {
    const { view } = await setupActive()
    const before = getTableOptimizeStats()
    // 同一同步块内离开又回表（flush 前取消）
    view.dispatch({ selection: EditorSelection.single(view.state.doc.line(9).from) })
    view.dispatch({ selection: EditorSelection.single(firstCellPos(view, 5)) })
    await settle()
    expect(getTableOptimizeStats().searches - before.searches).toBe(0)
  })

  it('表前编辑导致区间迁移：待执行任务取消，过期结果不发布', async () => {
    const { view } = await setupActive()
    const before = getTableOptimizeStats()
    const beforeTemplate = templateOf(view)
    view.dispatch({ selection: EditorSelection.single(view.state.doc.line(9).from) })
    // flush 前在表前插入文本（Table 节点区间迁移）
    view.dispatch({ changes: { from: view.state.doc.line(1).to, insert: '\n插入段落' } })
    await settle()
    expect(getTableOptimizeStats().searches - before.searches).toBe(0)
    expect(getTableOptimizeStats().publishes - before.publishes).toBe(0)
    // 装饰仍一致可用：表格照常网格化（doc 变更路径的 gridPlans 是局部重建
    // 缓存，未受影响的表不在其中——以网格行装饰在场为准）
    const gridRows = collect(view.state.field(liveDecorationsField).decos)
      .filter((i) => i.cls?.split(' ').includes(LIVE_CLASS_NAMES.tableGridRow)).length
    expect(gridRows).toBeGreaterThan(0)
    expect(beforeTemplate).toMatch(/minmax\(min\(/)
  })

  it('删除表格：待执行任务取消且不崩溃', async () => {
    const { view } = await setupActive()
    const before = getTableOptimizeStats()
    view.dispatch({ selection: EditorSelection.single(view.state.doc.line(9).from) })
    const from = view.state.doc.line(HEADER_LINE).from
    const to = view.state.doc.line(6).to
    view.dispatch({ changes: { from, to, insert: '普通段落' } })
    await settle()
    expect(getTableOptimizeStats().searches - before.searches).toBe(0)
    expect(getTableOptimizeStats().publishes - before.publishes).toBe(0)
  })

  it('视图隐藏（模式切换 liveWrapper display:none）：待执行任务丢弃', async () => {
    const { view } = await setupActive()
    const before = getTableOptimizeStats()
    view.dispatch({ selection: EditorSelection.single(view.state.doc.line(9).from) })
    // 隐藏编辑器宿主（applyModeDom 的机制：liveWrapper display:none）
    const host = view.dom.parentElement
    host!.style.display = 'none'
    await settle()
    expect(getTableOptimizeStats().searches - before.searches).toBe(0)
    host!.style.display = ''
  })

  it('availablePx 缺位不搜索（测量未就绪时保持轻量计划）', async () => {
    const linked = await setupLinked(OPT_TABLE)
    const view = linked.controller.getView()!
    view.dispatch({ selection: EditorSelection.single(firstCellPos(view, 5)) })
    // 只注入 contentPx/cellBoxPx（无 availablePx——jsdom 探针无布局的常态）
    view.dispatch({ effects: metricsCompartment.reconfigure(
      tableMetricsFacet.of({ contentPx: 60, cellBoxPx: 22 })) })
    await settle()
    const before = getTableOptimizeStats()
    view.dispatch({ selection: EditorSelection.single(view.state.doc.line(9).from) })
    await settle()
    expect(getTableOptimizeStats().searches - before.searches).toBe(0)
  })

  it('非最长行改变换行分布且列最大值不变：IME 定稿走轻量快路径，退出后仍按新数据优化', async () => {
    const linked = await setupActive()
    const view = linked.view
    const before = getTableOptimizeStats()
    // d1 的 B 列（5 汉字，非列最大者——列最大在 d2 的 8 汉字）经组合输入改写，
    // 逐列最大样本不变 → 轻量模板不变（快路径），但换行分布已变
    const gridBefore = getTableGridStats()
    const d1 = view.state.doc.line(5)
    const bStart = d1.from + d1.text.indexOf('|', 2) + 2
    view.dispatch({ selection: EditorSelection.single(bStart) })
    view.contentDOM.dispatchEvent(new CompositionEvent('compositionstart'))
    view.dispatch({ changes: { from: bStart, to: bStart + 2, insert: '词词' }, userEvent: 'input.type.compose' })
    view.contentDOM.dispatchEvent(new CompositionEvent('compositionend'))
    await settle()
    // 定稿仍在表内：零完整搜索，且走单行折叠快路径（千行表扫描红线口径）
    const midStats = getTableOptimizeStats()
    expect(midStats.searches - before.searches).toBe(0)
    expect(getTableGridStats().rowsScanned - gridBefore.rowsScanned).toBeLessThan(20)
    // 退出：按新行数据（换行分布变化）重新优化——指纹失效不依赖列最大样本
    view.dispatch({ selection: EditorSelection.single(view.state.doc.line(9).from) })
    await settle()
    expect(getTableOptimizeStats().searches - midStats.searches).toBe(1)
  })

  it('两表隔离：离开 A 表只优化 A，B 表（三列）不被 A 的离开波及', async () => {
    const twoTables = [
      '前文', '',
      '| 功能 | 说明 |',
      '| --- | --- |',
      `| ${cjk(44)} | ${cjk(5)} |`,
      `| ${cjk(1)} | ${cjk(8)} |`,
      '', '间隔', '',
      '| 功能 | 说明 | 备注 |',
      '| --- | --- | --- |',
      `| ${cjk(6)} | ${cjk(30)} | 短 |`,
      `| ${cjk(6)} | 示 | ${cjk(30)} |`,
      `| ${cjk(6)} | 一 | 二 |`,
      '', '后文', '',
    ].join('\n')
    const linked = await setupActive(twoTables)
    const view = linked.view
    const plansOf = (): Map<number, string> => {
      const out = new Map<number, string>()
      view.state.field(liveDecorationsField).gridPlans.forEach((plan, key) => {
        if (plan) out.set(key, plan.template)
      })
      return out
    }
    const before = getTableOptimizeStats()
    // B（三列，非活动可见）可能已在度量注入的挂载扫描中优化——记录离开前基线
    const beforePlans = [...plansOf().entries()].sort((a, b) => a[0] - b[0])
    expect(beforePlans).toHaveLength(2)
    view.dispatch({ selection: EditorSelection.single(view.state.doc.line(15).from) })
    await settle()
    const afterStats = getTableOptimizeStats()
    expect(afterStats.searches - before.searches).toBe(1)
    expect(afterStats.publishes - before.publishes).toBe(1)
    const entries = [...plansOf().entries()].sort((a, b) => a[0] - b[0])
    // A 表（两列，小 from）发布优化模板——不与 B 计划混淆（表格身份隔离）
    expect(entries[0]![1]).not.toBe(entries[1]![1])
    // B 表计划不被「离开 A」波及：与离开前逐字节一致
    expect(entries[1]![1]).toBe(beforePlans[1]![1])
  })

  it('预算降级：两列大表保留轻量计划且一次降级不重试', async () => {
    const bigRows = Array.from({ length: 600 }, (_v, i) => `| 行${i} | 内容${i} |`)
    const bigTable = ['| 功能 | 说明 |', '| --- | --- |', ...bigRows, ''].join('\n')
    const linked = await setupActive(bigTable)
    const view = linked.view
    const before = getTableOptimizeStats()
    const lightweight = lightweightTemplate(bigTable)
    view.dispatch({ selection: EditorSelection.single(view.state.doc.line(view.state.doc.lines).from) })
    await settle()
    const degraded = getTableOptimizeStats()
    expect(degraded.searches - before.searches).toBe(1)
    expect(degraded.publishes - before.publishes).toBe(0)
    expect(templateOf(view)).toBe(lightweight)
    // 同条件再进出不重试（一次降级不反复触发无效搜索）
    view.dispatch({ selection: EditorSelection.single(firstCellPos(view, 2)) })
    view.dispatch({ selection: EditorSelection.single(view.state.doc.line(view.state.doc.lines).from) })
    await settle()
    expect(getTableOptimizeStats().searches - degraded.searches).toBe(0)
  })

  it('发布不触碰千行扫描红线：纯效果事务 rowsScanned 增量为零', async () => {
    const { view } = await setupActive()
    const gridBefore = getTableGridStats()
    const optBefore = getTableOptimizeStats()
    view.dispatch({ selection: EditorSelection.single(view.state.doc.line(9).from) })
    await settle()
    expect(getTableOptimizeStats().publishes - optBefore.publishes).toBe(1)
    expect(getTableGridStats().rowsScanned - gridBefore.rowsScanned).toBe(0)
  })

  it('视图销毁：待执行任务与计时器回收，销毁后零搜索零崩溃', async () => {
    const before = getTableOptimizeStats()
    const state = EditorState.create({
      doc: OPT_TABLE,
      extensions: [livePreviewDecorations],
      selection: EditorSelection.single(OPT_TABLE.indexOf(cjk(44)) + 1),
    }).update({ effects: metricsCompartment.reconfigure(tableMetricsFacet.of(OPT_METRICS)) }).state
    const view = new EditorView({ parent: document.createElement('div'), state })
    // 表内（活动）→ 离开（入队 0ms 冲量）→ 立即销毁（计时器/缓存随 destroy 回收）
    view.dispatch({ selection: EditorSelection.single(view.state.doc.line(9).from) })
    view.destroy()
    await settle()
    expect(getTableOptimizeStats().searches - before.searches).toBe(0)
    expect(getTableOptimizeStats().publishes - before.publishes).toBe(0)
  })

  /** 全部网格行装饰内联的列宽轨道串（--vsidian-table-col-widths 值，文档序） */
  const inlineTrackTemplates = (state: EditorState, from = 0, to = state.doc.length): string[] => {
    const out: string[] = []
    state.field(liveDecorationsField).decos.between(from, to, (_from, _to, value) => {
      const cls = (value.spec as { class?: string }).class
      if (typeof cls === 'string' && cls.split(' ').includes(LIVE_CLASS_NAMES.tableGridRow)) {
        const style = (value.spec as { attributes?: Record<string, string> }).attributes?.style ?? ''
        const m = /--vsidian-table-col-widths: (.+)$/.exec(style)
        out.push(m ? m[1]! : '')
      }
    })
    return out
  }

  /** 断言全表各行内联轨道串非空、逐字节一致且等于期望模板 */
  const expectUniformTracks = (view: EditorView, expected: string): void => {
    const tracks = inlineTrackTemplates(view.state)
    expect(tracks.length).toBeGreaterThan(1)
    expect(new Set(tracks).size).toBe(1)
    expect(tracks[0]).toBe(expected)
  }

  const measuredState = (doc: string, extensions: Extension = []): EditorState => EditorState.create({
    doc, extensions: [livePreviewDecorations, extensions],
  })
    .update({ effects: metricsCompartment.reconfigure(tableMetricsFacet.of(OPT_METRICS)) }).state

  const publishTemplate = (state: EditorState, tableFrom: number, template: string): EditorState =>
    state.update({ effects: applyTableHeightPlan.of({
      tableFrom, template, doc: state.doc, columns: 2, metricsSig: tableMetricsSig(OPT_METRICS),
    }) }).state

  async function withOptimizedActiveTable(
    text: string,
    run: (view: EditorView, optimized: string, setContainerRender: (enabled: boolean) => void) => Promise<void>,
  ): Promise<void> {
    const container = new Compartment()
    const state = measuredState(text, container.of(tableContainerRenderFacet.of(true)))
      .update({ selection: EditorSelection.single(text.indexOf(cjk(44)) + 1) }).state
    const view = new EditorView({ state, parent: document.createElement('div') })
    try {
      view.dispatch({ selection: EditorSelection.single(0) })
      await settle()
      const optimized = templateOf(view)
      expect(optimized).not.toBe(lightweightTemplate(text))
      expectUniformTracks(view, optimized)
      view.dispatch({ selection: EditorSelection.single(firstCellPos(view, 5)) })
      await run(view, optimized, (enabled) =>
        view.dispatch({ effects: container.reconfigure(tableContainerRenderFacet.of(enabled)) }))
    } finally {
      view.destroy()
    }
  }

  const pasteIntoData = (state: EditorState, matrix: string[][]) => {
    const header = state.doc.line(HEADER_LINE)
    const rows = tableRowsAt(state, header.to, state.field(liveDecorationsField).tree)!
    const plan = planTableRegionPaste(state.doc.toString(), rows, {
      tableFrom: header.from, rowFrom: 1, rowTo: 1, columnFrom: 0, columnTo: 0,
    }, matrix)!
    return { changes: plan.changes, selection: EditorSelection.single(plan.selection) }
  }

  it.each([['顶层', OPT_TABLE], ['引用内', QUOTED_OPT_TABLE]] as const)(
    '%s表格对格粘贴：逐格更新保留优化列宽，离表按新内容重算', async (_label, text) => {
      await withOptimizedActiveTable(text, async (view, optimized) => {
        const before = getTableOptimizeStats()
        const header = view.state.doc.line(HEADER_LINE)
        const from = header.from + header.text.indexOf('|')
        const paste = pasteIntoData(view.state, RIGHT_HEAVY_CELLS)
        expect(paste.changes).toHaveLength(4)
        const firstData = view.state.doc.line(5).from, lastData = view.state.doc.line(6).to
        expect(paste.changes.every(change => change.from >= firstData && change.to <= lastData)).toBe(true)
        view.dispatch({ ...paste, userEvent: 'input.paste' })
        expect(view.state.doc.line(5).text).toContain(RIGHT_HEAVY_ROWS.split('\n')[0]!)
        const baseline = lightweightTemplate(view.state.doc.toString())
        expect(baseline).not.toBe(optimized)
        expect(inlineTrackTemplates(view.state)).toEqual([optimized, optimized, optimized])
        expect(view.state.field(liveDecorationsField).gridOverrides.get(from)?.to).toBe(view.state.doc.line(6).to)
        await settle()
        expectOptimizeDelta(before)

        view.dispatch({ selection: EditorSelection.single(0) })
        await settle()
        expectOptimizeDelta(before, { scans: 1, searches: 1, publishes: 1 })
        const updated = templateOf(view)
        expect([baseline, optimized]).not.toContain(updated)
        expectUniformTracks(view, updated)
      })
    })

  it('数据格原样格对格粘回：零改动，离表不重复扫描、搜索或发布', async () => {
    await withOptimizedActiveTable(OPT_TABLE, async (view, optimized) => {
      const beforeText = view.state.doc.toString()
      const before = getTableOptimizeStats()
      const paste = pasteIntoData(view.state, [[` ${cjk(44)} `]])
      expect(paste.changes).toEqual([])
      view.dispatch({ ...paste, userEvent: 'input.paste' })
      expect(view.state.doc.toString()).toBe(beforeText)
      expectUniformTracks(view, optimized)

      view.dispatch({ selection: EditorSelection.single(0) })
      await settle()
      expectOptimizeDelta(before)
      expectUniformTracks(view, optimized)
    })
  })

  it.each(['更换表头', '格对格粘贴扩列'] as const)('整表重写（%s）后立即清除旧优化列宽', (kind) => {
    const measured = measuredState(OPT_TABLE)
    const { from } = measured.doc.line(HEADER_LINE)
    const state = publishTemplate(measured, from, '220fr 120fr')
    const expand = kind === '格对格粘贴扩列'
    const next = state.update(expand ? pasteIntoData(state, [[' 新 ', ' 数据 ', ' 第三列 ']]) : {
      changes: { from, to: state.doc.line(6).to, insert: `| 新表 | 列名 |\n| --- | --- |\n${RIGHT_HEAVY_ROWS}` },
    }).state
    const { gridPlans, gridOverrides } = next.field(liveDecorationsField)
    expect(gridPlans.get(from)?.columns).toBe(expand ? 3 : 2)
    expect(gridOverrides.has(from)).toBe(false)
    const baseline = lightweightTemplate(next.doc.toString())
    expect(inlineTrackTemplates(next)).toEqual([baseline, baseline, baseline])
  })

  it('在表首插入换行：表身份同向迁移，所有行保留优化模板', async () => {
    await withPaddedTable(async (view, headerLine, optimized) => {
      const from = view.state.doc.line(headerLine).from
      view.dispatch({ changes: { from, insert: '\n' } })
      const { gridOverrides } = view.state.field(liveDecorationsField)
      expect(gridOverrides.get(from + 1)?.template).toBe(optimized)
      expect(gridOverrides.has(from)).toBe(false)
      expectUniformTracks(view, optimized)
      const before = getTableOptimizeStats()
      // 表首与邻行变了，只核验一遍指纹，不重新搜索或发布。
      await scrollAwayAndBack(view, from + 3)
      expectOptimizeDelta(before, { scans: 1 })
      expectUniformTracks(view, optimized)
    })
  })

  it('无首管道的表头在表首补字：覆盖仍挂在新表头起点，所有行保留优化模板', async () => {
    const text = OPT_TABLE.replace('| 功能 | 说明 |', 'left | right')
    const { view } = await setupActive(text)
    view.dispatch({ selection: EditorSelection.single(0) })
    await settle()
    const optimized = templateOf(view)
    expect(optimized).not.toBe(lightweightTemplate(text))

    view.dispatch({ selection: EditorSelection.single(firstCellPos(view, 5)) })
    const from = view.state.doc.line(HEADER_LINE).from
    view.dispatch({ changes: { from, insert: 'a' } })
    expect(view.state.doc.line(HEADER_LINE).text).toBe('aleft | right')
    const { gridOverrides } = view.state.field(liveDecorationsField)
    expect([...gridOverrides.keys()]).toEqual([from])
    expectUniformTracks(view, optimized)
  })

  it('拆表后发布 B、用同模板续热 A 再删除 A：B 保留自己的优化模板', () => {
    const delimiter = '| --- | --- |'
    const state = measuredState(['| a | b |', delimiter, '| A | row |', '| B | row |'].join('\n'))
    const planA = '220fr 120fr'
    const planB = '120fr 220fr'
    const original = publishTemplate(state, 0, planA)
    const split = original.update({
      changes: { from: original.doc.line(4).from, insert: `\n| c | d |\n${delimiter}\n` },
    }).state
    const bFrom = split.doc.line(5).from
    const renewed = publishTemplate(publishTemplate(split, bFrom, planB), 0, planA)
    expect(inlineTrackTemplates(renewed)).toEqual([planA, planA, planB, planB])

    const remaining = renewed.update({ changes: { from: 0, to: bFrom } }).state
    expect(inlineTrackTemplates(remaining)).toEqual([planB, planB])
    expect(remaining.field(liveDecorationsField).gridOverrides.get(0)?.template).toBe(planB)
    expect(renewed.field(liveDecorationsField).gridOverrides.get(0)?.to).toBe(split.doc.line(3).to)
  })

  it.each([['顶层', ''], ['引用内', '> ']] as const)('%s表：跨表替换吞掉 B 表头不继承覆盖，仅删除 A 则保留 B', (_label, prefix) => {
    const table = CACHE_TABLE.trimEnd().replace(/^/gm, prefix)
    const state = measuredState(`${table}\n\n${table}`)
    const b = state.doc.line(5)
    const planA = '220fr 120fr'
    const planB = '120fr 220fr'
    const optimized = publishTemplate(publishTemplate(state, prefix.length, planA), b.from + prefix.length, planB)
    expect(inlineTrackTemplates(optimized)).toEqual([planA, planA, planB, planB])

    const remaining = optimized.update({ changes: { from: 0, to: b.from } }).state
    expect(remaining.doc.toString()).toBe(table)
    expect(inlineTrackTemplates(remaining)).toEqual([planB, planB])

    const header = `${prefix}| 新表 | 列名 |`
    const replaced = optimized.update({ changes: { from: 0, to: b.to, insert: header } }).state
    expect(replaced.doc.toString()).toBe(header + state.doc.sliceString(b.to))
    const baseline = lightweightTemplate(replaced.doc.toString())
    expect(baseline).not.toBe(planB)
    expect(inlineTrackTemplates(replaced)).toEqual([baseline, baseline])
    expect(replaced.field(liveDecorationsField).gridOverrides.size).toBe(0)
  })

  it('删空行合并两张优化表：较热的 B 不夺取表头，全部行沿用 A 的模板', () => {
    const state = measuredState(CACHE_TABLE.repeat(2).trimEnd())
    const bFrom = state.doc.line(5).from
    const planA = '220fr 120fr'
    const planB = '120fr 220fr'
    const optimized = publishTemplate(publishTemplate(state, 0, planA), bFrom, planB)
    expect([...optimized.field(liveDecorationsField).gridOverrides.keys()]).toEqual([0, bFrom])
    expect(inlineTrackTemplates(optimized)).toEqual([planA, planA, planB, planB])

    const merged = optimized.update({ changes: { from: bFrom - 1, to: bFrom } }).state
    const { tree, gridOverrides } = merged.field(liveDecorationsField)
    expect(tableNodeClosest(tree, bFrom - 1, 1)?.from).toBe(0)
    expect([...gridOverrides]).toEqual([[0, expect.objectContaining({ to: merged.doc.length, template: planA })]])
    expect(inlineTrackTemplates(merged)).toEqual(Array<string>(5).fill(planA))
  })

  it.each([
    ['A 冷 B 热', false, true], ['A 热 B 热', true, true],
    ['A 热 B 冷', true, false], ['A 冷 B 冷', false, false],
  ] as const)('双表头剪接（%s）：只有 A 的覆盖可延续', (_label, warmA, warmB) => {
    const state = measuredState(['| a | b |', '| --- | --- |', '| 1 | 2 |', '',
      '| c | d |', '| --- | --- |', '| 3 | 4 |'].join('\n'))
    const bFrom = state.doc.line(5).from
    const planA = '220fr 120fr'
    const planB = '120fr 220fr'
    let optimized = warmA ? publishTemplate(state, 0, planA) : state
    if (warmB) optimized = publishTemplate(optimized, bFrom, planB)
    const spliced = optimized.update({ changes: { from: 3, to: bFrom + 3 } }).state
    expect(spliced.doc.line(1).text).toBe('| a | d |')
    const { gridOverrides, tree } = spliced.field(liveDecorationsField)
    expect(tableNodeClosest(tree, 0, 1)?.to).toBe(spliced.doc.length)
    expect([...gridOverrides]).toEqual(warmA
      ? [[0, expect.objectContaining({ to: spliced.doc.length, template: planA })]] : [])
    const expected = warmA ? planA : lightweightTemplate(spliced.doc.toString())
    expect(inlineTrackTemplates(spliced)).toEqual([expected, expected])
  })

  it('表首用纯插入或替换插入新表头和分隔行：产物相同，均不继承旧覆盖', () => {
    const state = publishTemplate(measuredState(CACHE_TABLE.trimEnd()), 0, '220fr 120fr')
    const insert = '| x | y |\n| - | - |\n'
    const inserted = state.update({ changes: { from: 0, insert } }).state
    const replaced = state.update({ changes: { from: 0, to: 1, insert: `${insert}|` } }).state
    expect(replaced.doc.eq(inserted.doc)).toBe(true)
    const tracks = Array<string>(4).fill(lightweightTemplate(inserted.doc.toString()))
    for (const next of [inserted, replaced]) {
      const { tree, gridOverrides } = next.field(liveDecorationsField)
      expect(tableNodeClosest(tree, insert.length, 1)?.from).toBe(0)
      expect(tree.resolveInner(insert.length + 2, 1).parent?.name).toBe('TableRow')
      expect(gridOverrides.size).toBe(0)
      expect(inlineTrackTemplates(next)).toEqual(tracks)
    }
  })

  it.each(['x', '  |'])('表首同一行替换首管道为 %j：保留原表覆盖', (insert) => {
    const template = '220fr 120fr'
    const state = publishTemplate(measuredState(CACHE_TABLE.trimEnd()), 0, template)
    const next = state.update({ changes: { from: 0, to: 1, insert } }).state
    expect([...next.field(liveDecorationsField).gridOverrides.keys()]).toEqual([insert === 'x' ? 0 : 2])
    expect(inlineTrackTemplates(next)).toEqual([template, template])
  })

  it('双表头剪接后表内保留 A 的宽度，离表按新内容重做一次优化', async () => {
    const text = [...OPT_TABLE.split('\n').slice(0, 7),
      '| 次表 | 右列 |', '| --- | --- |', RIGHT_HEAVY_ROWS].join('\n')
    const { view, controller } = await setupActive(text, 10)
    try {
      view.dispatch({ selection: EditorSelection.single(firstCellPos(view, 5)) })
      await settle()
      const a = view.state.doc.line(HEADER_LINE)
      const b = view.state.doc.line(8)
      const { gridOverrides } = view.state.field(liveDecorationsField)
      expect([...gridOverrides.keys()]).toEqual([a.from, b.from])
      const template = gridOverrides.get(a.from)!.template
      const before = getTableOptimizeStats()
      view.dispatch({ changes: { from: a.from + a.text.indexOf('|', 1), to: b.from + b.text.indexOf('|', 1) },
        selection: EditorSelection.single(a.from + 2) })
      expect(view.state.doc.line(HEADER_LINE).text).toBe('| 功能 | 右列 |')
      await settle()
      expectOptimizeDelta(before)
      expectUniformTracks(view, template)

      view.dispatch({ selection: EditorSelection.single(0) })
      await settle()
      expectOptimizeDelta(before, { scans: 1, searches: 1, publishes: 1 })
      expect(templateOf(view)).not.toBe(template)
      expectUniformTracks(view, templateOf(view))
    } finally {
      controller.dispose()
    }
  })

  it.each([['冷表', false], ['已优化表', true]] as const)(
    '%s吞并末尾优化表时整表采用同一计划，离表后按新范围重算', async (_label, warm) => {
      const rows = OPT_TABLE.split('\n')
      const text = [...rows.slice(0, 7), ...rows.slice(2, 4), RIGHT_HEAVY_ROWS].join('\n')
      const { view } = await setupActive(text, warm ? 10 : 5)
      const aFrom = view.state.doc.line(HEADER_LINE).from
      const bFrom = view.state.doc.line(8).from
      if (warm) {
        view.dispatch({ selection: EditorSelection.single(firstCellPos(view, 5)) })
        await settle()
      }
      const originalOverrides = view.state.field(liveDecorationsField).gridOverrides
      expect([...originalOverrides.keys()]).toEqual(warm ? [aFrom, bFrom] : [bFrom])
      const originalTemplate = inlineTrackTemplates(view.state)[0]
      const before = getTableOptimizeStats()
      view.dispatch({ changes: { from: bFrom - 1, to: bFrom } })

      const merged = view.state.field(liveDecorationsField)
      expect(tableNodeClosest(merged.tree, bFrom - 1, 1)?.from).toBe(aFrom)
      const baseline = lightweightTemplate(view.state.doc.toString())
      expect(baseline).not.toBe(originalTemplate)
      const activeTemplate = originalOverrides.get(aFrom)?.template ?? baseline
      expect(inlineTrackTemplates(view.state)).toEqual(Array<string>(7).fill(activeTemplate))
      expect([...merged.gridOverrides.keys()]).toEqual(warm ? [aFrom] : [])
      await settle()
      expectOptimizeDelta(before)

      view.dispatch({ selection: EditorSelection.single(0) })
      await settle()
      expectOptimizeDelta(before, { scans: 1, searches: 1, publishes: 1 })
      const optimized = templateOf(view)
      expect([baseline, activeTemplate, originalOverrides.get(bFrom)?.template]).not.toContain(optimized)
      expect(inlineTrackTemplates(view.state)).toEqual(Array<string>(7).fill(optimized))
    })

  it('表内降级当下清除覆盖，原地恢复后先走新基线、离表再优化', async () => {
    const { view } = await setupActive()
    view.dispatch({ selection: EditorSelection.single(0) })
    await settle()
    const optimized = templateOf(view)
    const from = view.state.doc.line(HEADER_LINE).from
    expect(view.state.field(liveDecorationsField).gridOverrides.get(from)?.template).toBe(optimized)

    view.dispatch({ selection: EditorSelection.single(firstCellPos(view, 5)) })
    const before = getTableOptimizeStats()
    const row = view.state.doc.line(6)
    view.dispatch({ changes: { from: row.from, to: row.to, insert: '| 多 | 出 | 一列 |' } })
    const degraded = view.state.field(liveDecorationsField)
    expect(tableNodeClosest(degraded.tree, from, 1)?.from).toBe(from)
    expect(degraded.gridPlans.get(from)).toBeNull()
    expect(inlineTrackTemplates(view.state)).toEqual([])
    expect(degraded.gridOverrides.has(from)).toBe(false)

    const first = view.state.doc.line(5)
    view.dispatch({
      changes: { from: first.from, to: view.state.doc.line(6).to, insert: RIGHT_HEAVY_ROWS },
      selection: EditorSelection.single(first.from + 2),
    })
    const baseline = lightweightTemplate(view.state.doc.toString())
    expect(baseline).not.toBe(optimized)
    expectUniformTracks(view, baseline)
    expect(view.state.field(liveDecorationsField).gridOverrides.has(from)).toBe(false)
    await settle()
    expectOptimizeDelta(before)

    view.dispatch({ selection: EditorSelection.single(0) })
    await settle()
    expectOptimizeDelta(before, { scans: 1, searches: 1, publishes: 1 })
    const updated = templateOf(view)
    expect(updated).not.toBe(optimized)
    expect(updated).not.toBe(baseline)
    expectUniformTracks(view, updated)
  })

  it('合法的列数变化也即时失效旧覆盖', () => {
    const state = publishTemplate(measuredState(CACHE_TABLE.trimEnd()), 0, '220fr 120fr')
    const threeColumns = state.update({ changes: [1, 2, 3].map(line => ({
      from: state.doc.line(line).to, insert: line === 2 ? ' --- |' : ' 三 |',
    })) }).state.field(liveDecorationsField)
    expect(threeColumns.gridPlans.get(0)?.columns).toBe(3)
    expect(threeColumns.gridOverrides.has(0)).toBe(false)
    expect(state.field(liveDecorationsField).gridOverrides.get(0)?.template).toBe('220fr 120fr')
  })

  it('IME 预览暂时破坏列数时只平移装饰，不清优化覆盖', () => {
    const template = '220fr 120fr'
    const state = publishTemplate(measuredState(CACHE_TABLE.trimEnd()), 0, template)
    const row = state.doc.line(3)
    const changes = { from: row.to, insert: ' 三 |' }
    expect(state.update({ changes }).state.field(liveDecorationsField).gridPlans.get(0)).toBeNull()

    const preview = state.update({ changes, annotations: tableCompositionPreview.of(true) }).state
    const { compositionPreview, gridOverrides } = preview.field(liveDecorationsField)
    expect(compositionPreview).toBe(true)
    expect(gridOverrides.get(0)?.template).toBe(template)
    expect(inlineTrackTemplates(preview)).toEqual([template, template])
  })

  const quotedCacheTable = CACHE_TABLE.trimEnd().replace(/^/gm, '> ')

  it('IME 候选整表重写后热切块内渲染：按候选前文档保留同一张表的优化列宽', () => {
    const compartment = new Compartment()
    const measured = measuredState(QUOTED_OPT_TABLE, compartment.of(tableContainerRenderFacet.of(true)))
    const from = measured.doc.line(HEADER_LINE).from + 2
    const template = '220fr 120fr'
    const state = publishTemplate(measured, from, template)
    const preview = state.update({ ...pasteIntoData(state, RIGHT_HEAVY_CELLS),
      annotations: tableCompositionPreview.of(true) }).state
    const off = preview.update({ effects: compartment.reconfigure(tableContainerRenderFacet.of(false)) }).state
    expect(inlineTrackTemplates(off)).toEqual([])
    expect(off.field(liveDecorationsField).gridOverrides.get(from)?.template).toBe(template)
    const on = off.update({ effects: compartment.reconfigure(tableContainerRenderFacet.of(true)) }).state
    expect(inlineTrackTemplates(on)).toEqual([template, template, template])
  })

  it.each(['分隔行损坏', '列数不齐'] as const)(
    'IME 候选期热切块内表格渲染（%s）：只清除损坏表的覆盖，恢复后采用新基线', (kind) => {
      const compartment = new Compartment()
      const template = '220fr 120fr'
      const measured = measuredState(`${CACHE_TABLE}${quotedCacheTable}`, compartment.of(tableContainerRenderFacet.of(true)))
      const state = publishTemplate(publishTemplate(measured, 0, template), measured.doc.line(5).from + 2, template)
      const delimiterBroken = kind === '分隔行损坏'
      const changes = delimiterBroken ? { from: state.doc.line(2).from + 2, insert: '候选' }
        : { from: state.doc.line(3).to, insert: ' 三 |' }
      const preview = state.update({ changes, annotations: tableCompositionPreview.of(true) }).state
      const candidate = preview.field(liveDecorationsField)
      expect(candidate.compositionPreview).toBe(true)
      expect(candidate.gridOverrides.get(0)?.template).toBe(template)
      expect(tableNodeClosest(candidate.tree, 0, 1)?.from ?? null).toBe(delimiterBroken ? null : 0)

      const off = preview.update({ effects: compartment.reconfigure(tableContainerRenderFacet.of(false)) }).state
      const rebuilt = off.field(liveDecorationsField)
      expect(rebuilt.compositionPreview).toBe(false)
      expect(rebuilt.compositionBase).toBeNull()
      expect([...rebuilt.gridOverrides.keys()]).toEqual([off.doc.line(5).from + 2])
      expect(inlineTrackTemplates(off)).toEqual([])

      const settled = off.update({ annotations: tableCompositionSettled.of(true) }).state
      const restored = settled.update({ changes: {
        from: settled.doc.line(2).from, to: settled.doc.line(3).to, insert: `| --- | --- |\n${RIGHT_HEAVY_ROWS}`,
      } }).state
      const baseline = lightweightTemplate(restored.doc.toString())
      expect(baseline).not.toBe(template)
      expect(restored.field(liveDecorationsField).gridOverrides.has(0)).toBe(false)
      expect(inlineTrackTemplates(restored)).toEqual([baseline, baseline, baseline])
    })

  it('非候选期热切块内表格渲染：引用内表格关闭再开启后保留原优化覆盖', () => {
    const compartment = new Compartment()
    const template = '220fr 120fr'
    const state = publishTemplate(measuredState(quotedCacheTable, compartment.of(tableContainerRenderFacet.of(true))), 2, template)
    expect(inlineTrackTemplates(state)).toEqual([template, template])

    const off = state.update({ effects: compartment.reconfigure(tableContainerRenderFacet.of(false)) }).state
    expect(off.field(liveDecorationsField).gridOverrides.get(2)?.template).toBe(template)
    expect(inlineTrackTemplates(off)).toEqual([])

    const on = off.update({ effects: compartment.reconfigure(tableContainerRenderFacet.of(true)) }).state
    expect(inlineTrackTemplates(on)).toEqual([template, template])
  })

  it('同一事务关闭块内渲染并破坏引用表列数：立即清除覆盖，修复重开后不复活', () => {
    const compartment = new Compartment()
    const template = '220fr 120fr'
    const state = publishTemplate(measuredState(quotedCacheTable, compartment.of(tableContainerRenderFacet.of(true))), 2, template)
    expect(inlineTrackTemplates(state)).toEqual([template, template])

    const { to } = state.doc.line(3)
    const off = state.update({
      changes: { from: to, insert: ' 三 |' },
      effects: compartment.reconfigure(tableContainerRenderFacet.of(false)),
    }).state
    expect(inlineTrackTemplates(off)).toEqual([])
    expect(off.field(liveDecorationsField).gridOverrides.size).toBe(0)

    const on = off.update({
      changes: { from: to, to: off.doc.line(3).to },
      effects: compartment.reconfigure(tableContainerRenderFacet.of(true)),
    }).state
    expect(on.doc.eq(state.doc)).toBe(true)
    const baseline = lightweightTemplate(on.doc.toString())
    expect(baseline).not.toBe(template)
    expect(inlineTrackTemplates(on)).toEqual([baseline, baseline])
    expect(on.field(liveDecorationsField).gridOverrides.size).toBe(0)
  })

  it.each(['普通编辑', 'IME 定稿'] as const)('关闭块内渲染期间%s：引用表结构完好则保留优化列宽', (kind) => {
    const compartment = new Compartment()
    const template = '220fr 120fr'
    const state = publishTemplate(measuredState(quotedCacheTable, compartment.of(tableContainerRenderFacet.of(true))), 2, template)
    const cell = state.doc.line(3).from + state.doc.line(3).text.indexOf('一')
    const off = state.update({ effects: compartment.reconfigure(tableContainerRenderFacet.of(false)),
      selection: EditorSelection.single(cell) }).state
    const edit = { changes: { from: cell, to: cell + 1, insert: '改写的数据' } }
    const edited = kind === '普通编辑' ? off.update(edit).state
      : off.update({ ...edit, annotations: tableCompositionPreview.of(true) }).state
        .update({ annotations: tableCompositionSettled.of(true) }).state
    expect(inlineTrackTemplates(edited)).toEqual([])
    expect(edited.field(liveDecorationsField).gridOverrides.get(2)?.template).toBe(template)

    const on = edited.update({ effects: compartment.reconfigure(tableContainerRenderFacet.of(true)) }).state
    expect(lightweightTemplate(on.doc.toString())).not.toBe(template)
    expect(inlineTrackTemplates(on)).toEqual([template, template])
  })

  it('指纹失效后关闭块内渲染再离表：保留引用表优化列宽，重新开启后可再次优化', async () => {
    await withOptimizedActiveTable(QUOTED_OPT_TABLE, async (view, optimized, setContainerRender) => {
      const cell = firstCellPos(view, 5)
      view.dispatch({ changes: { from: cell, to: cell + 1, insert: '字' } })
      expectUniformTracks(view, optimized)
      const before = getTableOptimizeStats()
      setContainerRender(false)
      view.dispatch({ selection: EditorSelection.single(0) })
      await settle()
      const off = getTableOptimizeStats()
      expect(off.structureScans).toBeGreaterThan(before.structureScans) // 确实经过离表调度
      expect(off.searches).toBe(before.searches)

      setContainerRender(true)
      expect(inlineTrackTemplates(view.state)).toEqual([optimized, optimized, optimized])
      expect(off.publishes).toBe(before.publishes)
      const first = view.state.doc.line(5)
      view.dispatch({ changes: { from: first.from, to: view.state.doc.line(6).to, insert: RIGHT_HEAVY_ROWS.replace(/^/gm, '> ') },
        selection: EditorSelection.single(first.from + 4) })
      expectUniformTracks(view, optimized)
      view.dispatch({ selection: EditorSelection.single(0) })
      await settle()
      expectOptimizeDelta(off, { scans: 1, searches: 1, publishes: 1 })
      const updated = templateOf(view)
      expect([optimized, lightweightTemplate(view.state.doc.toString())]).not.toContain(updated)
      expectUniformTracks(view, updated)
    })
  })

  it.each(['分隔行损坏', '列数不齐'] as const)('关闭块内渲染期间%s：立即清除覆盖，修复后采用新轻量基线', (kind) => {
    const compartment = new Compartment()
    const template = '220fr 120fr'
    const state = publishTemplate(measuredState(quotedCacheTable, compartment.of(tableContainerRenderFacet.of(true))), 2, template)
    const off = state.update({ effects: compartment.reconfigure(tableContainerRenderFacet.of(false)) }).state
    expect(off.field(liveDecorationsField).gridOverrides.get(2)?.template).toBe(template)
    const broken = off.update({ changes: kind === '分隔行损坏'
      ? { from: off.doc.line(2).from + 2, insert: '损坏' }
      : { from: off.doc.line(3).to, insert: ' 三 |' } }).state
    expect(broken.field(liveDecorationsField).gridOverrides.size).toBe(0)

    const restored = broken.update({ changes: { from: broken.doc.line(2).from, to: broken.doc.line(3).to,
      insert: `> | --- | --- |\n${RIGHT_HEAVY_ROWS.replace(/^/gm, '> ')}` } }).state
    const on = restored.update({ effects: compartment.reconfigure(tableContainerRenderFacet.of(true)) }).state
    const baseline = lightweightTemplate(on.doc.toString())
    expect(baseline).not.toBe(template)
    expect(inlineTrackTemplates(on)).toEqual([baseline, baseline, baseline])
  })

  async function startOptimizedComposition() {
    // 表尾的无边界空白格走真实 compositionstart → preview → compositionend 通道。
    const text = `${OPT_TABLE.split('\n').slice(0, 6).join('\n')}\n | | `
    const linked = await setupActive(text, 7)
    const { view } = linked
    view.dispatch({ selection: EditorSelection.single(0) })
    await settle()
    const template = templateOf(view)
    expect(template).not.toBe(lightweightTemplate(text))
    const row = view.state.doc.line(view.state.doc.lines)
    const cell = tableRowCellsForColumns(row.text, row.from, 2)![1]!
    view.dispatch({ selection: EditorSelection.single(cell.contentFrom) })
    view.contentDOM.dispatchEvent(new CompositionEvent('compositionstart'))
    return { ...linked, template }
  }

  it('IME 预览使 Table 节点暂时消失：撤回候选并定稿后保留原优化列宽', async () => {
    const { view, template, controller } = await startOptimizedComposition()
    try {
      const original = view.state.doc
      const from = original.line(HEADER_LINE).from
      const delimiter = original.line(HEADER_LINE + 1).from + 2
      const candidate = '候选'
      // 模拟结构受损的原始候选事务，不经键盘的格内裁剪；仍由真实组合扩展标注预览。
      view.dispatch({ changes: { from: delimiter, insert: candidate }, userEvent: 'input.type.compose', filter: false })
      const preview = view.state.field(liveDecorationsField)
      expect(preview.compositionPreview).toBe(true)
      expect(tableNodeClosest(preview.tree, from, 1)).toBeNull()
      expect(preview.gridOverrides.get(from)).toMatchObject({ template, to: view.state.doc.length })

      view.dispatch({ changes: { from: delimiter, to: delimiter + candidate.length },
        userEvent: 'input.type.compose', filter: false })
      view.contentDOM.dispatchEvent(new CompositionEvent('compositionend'))
      await settle()
      const settled = view.state.field(liveDecorationsField)
      expect(view.state.doc.eq(original)).toBe(true)
      expect(settled.compositionPreview).toBe(false)
      expect(settled.gridOverrides.get(from)).toMatchObject({ template, to: original.length })
      expectUniformTracks(view, template)
    } finally {
      controller.dispose()
    }
  })

  it.each(['列数不齐', 'Table 节点消失'] as const)(
    'IME 定稿降级（%s）：当下清除覆盖，原地恢复不同内容时用新基线', async (kind) => {
      const { view, template, controller } = await startOptimizedComposition()
      try {
        const doc = view.state.doc
        const header = doc.line(HEADER_LINE)
        const last = doc.line(doc.lines)
        const noTable = kind === 'Table 节点消失'
        const prefix = '新行\n'
        const changes = noTable ? [
          { from: 0, insert: prefix }, { from: header.to, to: last.to, insert: '候选' },
        ] : [{ from: last.from, to: last.to, insert: '| 多 | 出 | 一列 |' }]
        const from = header.from + (noTable ? prefix.length : 0)
        view.dispatch({ changes, userEvent: 'input.type.compose', filter: false,
          selection: EditorSelection.single((noTable ? from : last.from) + 2) })
        const preview = view.state.field(liveDecorationsField)
        expect(preview.compositionPreview).toBe(true)
        expect(tableNodeClosest(preview.tree, from, 1)?.from ?? null).toBe(noTable ? null : from)
        expect(preview.gridOverrides.get(from)).toMatchObject({ template, to: view.state.doc.length })

        view.contentDOM.dispatchEvent(new CompositionEvent('compositionend'))
        await settle()
        const settled = view.state.field(liveDecorationsField)
        expect(settled.compositionPreview).toBe(false)
        expect(settled.gridPlans.get(from)).toBe(noTable ? undefined : null)
        expect(settled.gridOverrides.size).toBe(0)
        expect(inlineTrackTemplates(view.state)).toEqual([])

        const bodyFrom = noTable ? header.to + prefix.length : view.state.doc.line(HEADER_LINE + 2).from
        const insert = noTable ? `\n| --- | --- |\n${RIGHT_HEAVY_ROWS}` : RIGHT_HEAVY_ROWS
        view.dispatch({ changes: { from: bodyFrom, to: view.state.doc.length, insert },
          selection: EditorSelection.single(bodyFrom + insert.length - 2) })
        const baseline = lightweightTemplate(view.state.doc.toString())
        expect(baseline).not.toBe(template)
        expectUniformTracks(view, baseline)
      } finally {
        controller.dispose()
      }
    })

  it('IME 定稿变成合法三列表时清除原两列覆盖，即使光标所在行原来的格数仍可切分', async () => {
    const { view, template, controller } = await startOptimizedComposition()
    try {
      const doc = view.state.doc
      const from = doc.line(HEADER_LINE).from
      const last = doc.line(doc.lines)
      // 其他行改成三列；末行全空，仍可按旧列数解释，不能仅凭末行复用旧计划。
      const changes = [3, 4, 5, 6].map((line) => ({
        from: doc.line(line).to, insert: line === 4 ? ' --- |' : ' 新列 |',
      }))
      view.dispatch({ changes, userEvent: 'input.type.compose', filter: false })
      const preview = view.state.field(liveDecorationsField)
      expect(preview.compositionPreview).toBe(true)
      expect(preview.gridOverrides.get(from)?.template).toBe(template)
      expect(tableRowCellsForColumns(last.text, last.from, 2)).not.toBeNull()
      expect(tableRowCellsForColumns(last.text, last.from, 3)).not.toBeNull()
      view.contentDOM.dispatchEvent(new CompositionEvent('compositionend'))
      await settle()
      const settled = view.state.field(liveDecorationsField)
      expect(settled.compositionPreview).toBe(false)
      expect(settled.gridPlans.get(from)?.columns).toBe(3)
      expect(settled.gridOverrides.size).toBe(0)
      expectUniformTracks(view, lightweightTemplate(view.state.doc.toString()))
    } finally {
      controller.dispose()
    }
  })

  it('删表 A 到表 B 首部：即使 A 较热，留下的全部行仍使用 B 的模板', () => {
    const [a, b] = cacheTableOffsets
    const state = EditorState.create({
      doc: CACHE_TABLE.repeat(2), extensions: [livePreviewDecorations],
    }).update({ effects: metricsCompartment.reconfigure(tableMetricsFacet.of(OPT_METRICS)) }).state
    const planA = 'minmax(min(60px, 50%), 220fr) minmax(min(60px, 50%), 120fr)'
    const planB = 'minmax(min(60px, 50%), 120fr) minmax(min(60px, 50%), 220fr)'
    const withOverrides = state.update({
      effects: [{ tableFrom: b!, template: planB }, { tableFrom: a!, template: planA }].map(plan => applyTableHeightPlan.of({
        ...plan,
        doc: state.doc, columns: 2, metricsSig: tableMetricsSig(OPT_METRICS),
      })),
    }).state
    const after = withOverrides.update({ changes: { from: a!, to: b! } }).state
    expect([...after.field(liveDecorationsField).gridOverrides.keys()]).toEqual([0])
    expect(inlineTrackTemplates(after)).toEqual([planB, planB])
  })

  it.each([2, 420])('同位同列替换为 %i 条均衡数据行：离表撤销优化覆盖，全部行恢复轻量模板', async (rows) => {
    const { view } = await setupActive()
    view.dispatch({ selection: EditorSelection.single(0) })
    await settle()
    const from = view.state.doc.line(HEADER_LINE).from
    const optimized = templateOf(view)
    expect(optimized).not.toBe(lightweightTemplate(OPT_TABLE))
    view.dispatch({ selection: EditorSelection.single(firstCellPos(view, HEADER_LINE)) })
    view.dispatch({ changes: {
      from: view.state.doc.line(5).from, to: view.state.doc.line(6).to,
      insert: Array<string>(rows).fill('| 甲 | 乙 |').join('\n'),
    } })
    expectUniformTracks(view, optimized)
    const before = getTableOptimizeStats()
    view.dispatch({ selection: EditorSelection.single(0) })
    await settle()
    expectOptimizeDelta(before, { scans: 1, searches: 1, publishes: 1 })
    expect(view.state.field(liveDecorationsField).gridOverrides.has(from)).toBe(false)
    expectUniformTracks(view, lightweightTemplate(view.state.doc.toString()))
    const cleared = getTableOptimizeStats()
    view.dispatch({ effects: requestTableReworkOptimize.of(from) })
    await settle()
    expectOptimizeDelta(cleared)
  })

  it.each(['合并', '转为围栏'])('当前语法树变动（%s）结算后，恢复的表不复用消失表的签名', async (edit) => {
    const block = CACHE_TABLE.trimEnd()
    const text = `${block}\n\n${block}`
    const b = block.length + 2
    const state = EditorState.create({
      doc: text, selection: EditorSelection.single(0, text.length), extensions: [livePreviewDecorations],
    }).update({ effects: metricsCompartment.reconfigure(tableMetricsFacet.of(OPT_METRICS)) }).state
    const view = new EditorView({ state, parent: document.createElement('div') })
    const lookup = (pos: number) => tableNodeClosest(view.state.field(liveDecorationsField).tree, pos, 1)?.from
    const request = async (from: number) => {
      view.dispatch({ effects: requestTableReworkOptimize.of(from) })
      await settle()
    }
    try {
      await request(b)
      const before = getTableOptimizeStats()
      await request(b)
      expectOptimizeDelta(before)
      if (edit === '合并') {
        view.dispatch({ changes: { from: b - 1, to: b } })
        expect(lookup(b - 1)).toBe(0)
        await request(0) // 结算合并后的语法树，B 的原起点已是 A 内部行。
        view.dispatch({ changes: { from: b - 1, insert: '\n' } })
      } else {
        view.dispatch({ changes: { from: b, insert: '```\n' } })
        expect(lookup(b + 4)).toBeUndefined()
        await request(0) // 利用 A 的合法任务结算 B 已不再是表格。
        view.dispatch({ changes: { from: b, to: b + 4 } })
      }
      expect(view.state.doc.toString()).toBe(text)
      expect(lookup(b)).toBe(b)
      const restored = getTableOptimizeStats()
      await request(b)
      expectOptimizeDelta(restored, { scans: 1, searches: 1 })
      const checked = getTableOptimizeStats()
      await request(b)
      expectOptimizeDelta(checked)
    } finally {
      view.destroy()
    }
  })

  it('优化发布后表外编辑再回表：全表各行内联轨道串逐字节一致（优化模板不因局部重建丢失）', async () => {
    const linked = await setupActive()
    const view = linked.view
    // 离开：发布优化模板（发布后基线本身一致）
    view.dispatch({ selection: EditorSelection.single(view.state.doc.line(9).from) })
    await settle()
    const optimized = templateOf(view)
    expect(optimized).not.toBe(lightweightTemplate(view.state.doc.toString()))
    expectUniformTracks(view, optimized)
    // 表外编辑（docChanged、非表格行）：增量路径的 gridPlans 是局部重建新
    // Map，不含该表——优化条目在此丢失（回归点）
    view.dispatch({
      changes: { from: view.state.doc.line(9).to, insert: '追加' },
      selection: EditorSelection.single(view.state.doc.line(9).to + 2),
    })
    await settle()
    // 选区回表（纯选区移动，单行重发射）：plan miss 的行不得回落轻量计划
    view.dispatch({ selection: EditorSelection.single(firstCellPos(view, 5)) })
    await settle()
    expectUniformTracks(view, optimized)
    expect(templateOf(view)).toBe(optimized)
  })

  it('优化发布后表内键入：模板不变零跳变（表内编辑复用最近可用列宽）', async () => {
    const linked = await setupActive()
    const view = linked.view
    view.dispatch({ selection: EditorSelection.single(view.state.doc.line(9).from) })
    await settle()
    const optimized = templateOf(view)
    expect(optimized).not.toBe(lightweightTemplate(view.state.doc.toString()))
    // 回表键入（docChanged：变更行重建走新 Map，plan miss 不得回轻量）
    view.dispatch({ selection: EditorSelection.single(firstCellPos(view, 5)) })
    view.dispatch({
      changes: { from: firstCellPos(view, 5), insert: '字' },
      selection: EditorSelection.single(firstCellPos(view, 5) + 1),
    })
    await settle()
    expectUniformTracks(view, optimized)
    expect(templateOf(view)).toBe(optimized)
  })

  it('优化发布后 containerRender 开关切换：模板保持优化（非 metrics 的 facet 全量重建携带旧优化）', async () => {
    const compartment = new Compartment()
    const state = EditorState.create({
      doc: OPT_TABLE,
      extensions: [livePreviewDecorations, compartment.of(tableContainerRenderFacet.of(true))],
    }).update({ effects: metricsCompartment.reconfigure(tableMetricsFacet.of(OPT_METRICS)) }).state
    const host = document.body.appendChild(document.createElement('div'))
    const view = new EditorView({ parent: host, state })
    try {
      // 进表（活动）→ 离开：发布优化
      view.dispatch({ selection: EditorSelection.single(firstCellPos(view, 5)) })
      await settle()
      view.dispatch({ selection: EditorSelection.single(view.state.doc.line(9).from) })
      await settle()
      const optimized = templateOf(view)
      expect(optimized).not.toBe(lightweightTemplate(OPT_TABLE))
      expectUniformTracks(view, optimized)
      // 切开关（非 metrics 的 facet 变化 → 全量重建）：顶层表不受开关影响，
      // 优化模板不得被轻量计划覆盖
      view.dispatch({ effects: compartment.reconfigure(tableContainerRenderFacet.of(false)) })
      await settle()
      expect(templateOf(view)).toBe(optimized)
      expectUniformTracks(view, optimized)
      // 切回：仍保持
      view.dispatch({ effects: compartment.reconfigure(tableContainerRenderFacet.of(true)) })
      await settle()
      expect(templateOf(view)).toBe(optimized)
      expectUniformTracks(view, optimized)
    } finally {
      view.destroy()
      host.remove()
    }
  })

  it('已优化表 IME 定稿（空白格组合取消）：单行恢复且全表模板保持优化串', async () => {
    // 40 数据行（预算内可优化）+ 尾部空白格行——整表重发射的 rowsScanned
    // 远超 20，快路径（单行恢复）与否可由扫描增量区分。空白行取省略首尾
    // 管道形态（' | '）：空白格组合通道（planBlankRowCellInput/表内
    // tableComposition）只认该形态，组合期 preview 平移与 settled 定稿才走通
    const rows = Array.from({ length: 40 }, (_v, i) =>
      i % 2 === 0 ? `| ${cjk(44)} | ${cjk(5)} |` : `| ${cjk(1)} | ${cjk(8)} |`)
    const bigOpt = [
      '前文', '',
      '| 功能 | 说明 |',
      '| --- | --- |',
      ...rows,
      ' | ',
      '', '后文', '',
    ].join('\n')
    const linked = await setupActive(bigOpt)
    const view = linked.view
    // 离开：发布优化
    view.dispatch({ selection: EditorSelection.single(view.state.doc.line(47).from) })
    await settle()
    const optimized = templateOf(view)
    expect(optimized).not.toBe(lightweightTemplate(view.state.doc.toString()))
    expectUniformTracks(view, optimized)
    // 回表到空白格行（line 45 末格内容首 = 行尾），组合先插后删（净结果复原）
    const blankLine = view.state.doc.line(45)
    const cpos = blankLine.to
    view.dispatch({ selection: EditorSelection.single(cpos) })
    const gridBefore = getTableGridStats()
    view.contentDOM.dispatchEvent(new CompositionEvent('compositionstart'))
    view.dispatch({ changes: { from: cpos, insert: '词词' }, userEvent: 'input.type.compose' })
    view.dispatch({ changes: { from: cpos, to: cpos + 2, insert: '' }, userEvent: 'input.type.compose' })
    view.contentDOM.dispatchEvent(new CompositionEvent('compositionend'))
    await settle()
    // 定稿走单行恢复快路径（千行表扫描红线口径），全表模板仍为优化串
    expect(getTableGridStats().rowsScanned - gridBefore.rowsScanned).toBeLessThan(20)
    expect(templateOf(view)).toBe(optimized)
    expectUniformTracks(view, optimized)
  })

  it('迟到结果按身份/版本/列数/度量签名验证：过期载荷全部拒绝（纯状态层）', () => {
    const state = EditorState.create({ doc: OPT_TABLE, extensions: [livePreviewDecorations] })
      .update({ effects: metricsCompartment.reconfigure(tableMetricsFacet.of(OPT_METRICS)) }).state
    const field = state.field(liveDecorationsField)
    const tableFrom = [...field.gridPlans.keys()].find((k) => field.gridPlans.get(k) !== null)!
    const planTemplate = field.gridPlans.get(tableFrom)!.template
    const otherTemplate = 'minmax(min(60px, 50%), 200fr) minmax(min(60px, 50%), 140fr)'
    const dispatch = (payload: Partial<TableHeightPlanPayload> & { template: string }) =>
      state.update({ effects: applyTableHeightPlan.of({
        tableFrom, doc: state.doc, columns: 2,
        metricsSig: tableMetricsSig(OPT_METRICS), ...payload,
      } as TableHeightPlanPayload) }).state

    // 文档引用过期（区间已迁移）
    expect(dispatch({ doc: Text.of(['x']), template: otherTemplate })
      .field(liveDecorationsField).gridPlans.get(tableFrom)!.template).toBe(planTemplate)
    // 列数不符
    expect(dispatch({ columns: 3, template: otherTemplate })
      .field(liveDecorationsField).gridPlans.get(tableFrom)!.template).toBe(planTemplate)
    // 度量签名过期
    expect(dispatch({ metricsSig: 'stale', template: otherTemplate })
      .field(liveDecorationsField).gridPlans.get(tableFrom)!.template).toBe(planTemplate)
    // 表格身份不符（普通段落位置不是表格起点）
    expect(dispatch({ tableFrom: 0, template: otherTemplate })
      .field(liveDecorationsField).gridPlans.get(tableFrom)!.template).toBe(planTemplate)
    // 合法载荷：模板应用到同表（装饰行内联值随之更新）
    const applied = dispatch({ template: otherTemplate })
    const appliedPlan = applied.field(liveDecorationsField).gridPlans.get(tableFrom)!
    expect(appliedPlan.template).toBe(otherTemplate)
    // 行装饰内联消费同一计划（模板变化 → 行装饰键变 → CM6 重绘）
    const inline = collect(applied.field(liveDecorationsField).decos)
      .find((i) => i.cls?.split(' ').includes(LIVE_CLASS_NAMES.tableGridRow))
    expect(inline).toBeTruthy()
  })
})


// ---- #373 多列表格高度优化（调度层契约：同源机制扩展到三列及以上） ----

describe('#373 多列高度优化（调度层）', () => {
  const cjk = (n: number): string => '汉'.repeat(n)
  /** 三列可改进表（与纯函数 multi3 冻结样例同构）：列 1 六字短标签、列 2/3
   *  长段落交替驱动 + 末行全短——轻量基线 16 行，优化后 14 行 */
  const MULTI3_TABLE = [
    '前文', '',
    '| 功能 | 说明 | 备注 |',
    '| --- | --- | --- |',
    `| ${cjk(6)} | ${cjk(30)} | 短 |`,
    `| ${cjk(6)} | 示 | ${cjk(30)} |`,
    `| ${cjk(6)} | 一 | 二 |`,
    '', '后文', '',
  ].join('\n')
  const MULTI_METRICS = { contentPx: 60, cellBoxPx: 0, availablePx: 340 }
  /** 表头行号（MULTI3_TABLE）：3=表头 4=分隔 5–7=数据 */
  const HEADER_LINE = 3

  const firstCellPos = (view: EditorView, lineNo: number): number => {
    const line = view.state.doc.line(lineNo)
    return line.from + line.text.indexOf('|') + 2
  }

  async function setupActive(text = MULTI3_TABLE): Promise<LinkedPanel & { view: EditorView }> {
    const linked = await setupLinked(text)
    const view = linked.controller.getView()!
    view.dispatch({ selection: EditorSelection.single(firstCellPos(view, 5)) })
    view.dispatch({ effects: metricsCompartment.reconfigure(tableMetricsFacet.of(MULTI_METRICS)) })
    await settle()
    return { ...linked, view }
  }

  const templateOf = (view: EditorView): string => {
    const plans = view.state.field(liveDecorationsField).gridPlans
    for (const plan of plans.values()) {
      if (plan) return plan.template
    }
    throw new Error('应存在网格计划')
  }

  const lightweightTemplate = (doc: string): string => {
    const state = EditorState.create({ doc, extensions: [livePreviewDecorations] })
      .update({ effects: metricsCompartment.reconfigure(tableMetricsFacet.of(MULTI_METRICS)) }).state
    for (const plan of state.field(liveDecorationsField).gridPlans.values()) {
      if (plan) return plan.template
    }
    throw new Error('应存在网格计划')
  }

  it('多列表内切格/键入/多光标/组合期/矩形格区：完整搜索与发布为零', async () => {
    const { view } = await setupActive()
    const before = getTableOptimizeStats()
    view.dispatch({ selection: EditorSelection.single(firstCellPos(view, 6)) })
    view.dispatch({ selection: EditorSelection.create([
      EditorSelection.cursor(firstCellPos(view, 5)),
      EditorSelection.cursor(firstCellPos(view, 6) + 10),
    ]) })
    const pos = firstCellPos(view, 6)
    view.dispatch({ changes: { from: pos, insert: '字' }, selection: EditorSelection.single(pos + 1) })
    await settle()
    const cpos = firstCellPos(view, 5) + 2
    view.dispatch({ selection: EditorSelection.single(cpos) })
    view.contentDOM.dispatchEvent(new CompositionEvent('compositionstart'))
    view.dispatch({ changes: { from: cpos, to: cpos + 1, insert: '词' }, userEvent: 'input.type.compose' })
    view.contentDOM.dispatchEvent(new CompositionEvent('compositionend'))
    const headerLine = view.state.doc.line(HEADER_LINE)
    view.dispatch({ effects: setTableRegion.of({
      tableFrom: headerLine.from, rowFrom: 0, rowTo: 1, columnFrom: 0, columnTo: 2 }) })
    await settle()
    const after = getTableOptimizeStats()
    expect(after.searches - before.searches).toBe(0)
    expect(after.publishes - before.publishes).toBe(0)
  })

  it('多列表离开后恰好一次搜索并发布优化模板；零写回；同版本去重', async () => {
    const linked = await setupActive()
    const view = linked.view
    const before = getTableOptimizeStats()
    const editRequestsBefore = linked.hostSent.filter((m) => m.kind === 'edit.request').length
    const docTextBefore = linked.doc.getText()
    view.dispatch({ selection: EditorSelection.single(view.state.doc.line(9).from) })
    await settle()
    const once = getTableOptimizeStats()
    expect(once.searches - before.searches).toBe(1)
    expect(once.publishes - before.publishes).toBe(1)
    // 发布的是优化模板（≠ 轻量基线）；零写回（纯效果事务）
    expect(templateOf(view)).not.toBe(lightweightTemplate(view.state.doc.toString()))
    expect(linked.hostSent.filter((m) => m.kind === 'edit.request').length).toBe(editRequestsBefore)
    expect(linked.doc.getText()).toBe(docTextBefore)
    expect(view.state.doc.toString()).toBe(docTextBefore)
    // 同版本去重：再进出一次（无内容变化）不重复搜索
    view.dispatch({ selection: EditorSelection.single(firstCellPos(view, 5)) })
    view.dispatch({ selection: EditorSelection.single(view.state.doc.line(9).from) })
    await settle()
    expect(getTableOptimizeStats().searches - once.searches).toBe(0)
  })

  it('多列大表超预算：稳定降级保留轻量计划，一次降级不自动重试', async () => {
    const bigRows = Array.from({ length: 700 }, (_v, i) => `| 行${i} | 内容${i} | 备${i} |`)
    const bigTable = ['| 功能 | 说明 | 备注 |', '| --- | --- | --- |', ...bigRows, ''].join('\n')
    const linked = await setupActive(bigTable)
    const view = linked.view
    const before = getTableOptimizeStats()
    const lightweight = lightweightTemplate(bigTable)
    view.dispatch({ selection: EditorSelection.single(view.state.doc.line(view.state.doc.lines).from) })
    await settle()
    const degraded = getTableOptimizeStats()
    expect(degraded.searches - before.searches).toBe(1)
    expect(degraded.publishes - before.publishes).toBe(0)
    expect(templateOf(view)).toBe(lightweight)
    view.dispatch({ selection: EditorSelection.single(firstCellPos(view, 2)) })
    view.dispatch({ selection: EditorSelection.single(view.state.doc.line(view.state.doc.lines).from) })
    await settle()
    expect(getTableOptimizeStats().searches - degraded.searches).toBe(0)
  })

  it('多列千行表：纯选区移动与组合取消扫描 <20 行、网格 DOM 视口裁剪', async () => {
    const rows = Array.from({ length: 1000 }, (_v, i) => `| 行${i} | 内容${i} | 备${i} |`)
    // 尾行全空白格（边缘形态 ` | | `——组合预览 tableComposition 只在空白格
    // 置位，与既有千行契约同口径；组合取消走 preview→settled 快路径）
    const bigTable = ['| 功能 | 说明 | 备注 |', '| --- | --- | --- |', ...rows, ' | | ', ''].join('\n')
    const linked = await setupLinked(bigTable)
    const view = linked.controller.getView()!
    await settle()
    const gridBefore = getTableGridStats()
    view.dispatch({ selection: EditorSelection.single(firstCellPos(view, 500)) })
    view.dispatch({ selection: EditorSelection.single(firstCellPos(view, 501)) })
    await settle()
    expect(getTableGridStats().rowsScanned - gridBefore.rowsScanned).toBeLessThan(20)
    // 组合取消（净结果不变，空白格路径）：单行折叠快路径，不全表扫描
    const blankLine = view.state.doc.line(view.state.doc.lines - 1)
    const cpos = blankLine.to // 末空白格内容首（contentFrom）
    view.dispatch({ selection: EditorSelection.single(cpos) })
    view.contentDOM.dispatchEvent(new CompositionEvent('compositionstart'))
    view.dispatch({ changes: { from: cpos, insert: '字' }, userEvent: 'input.type.compose' })
    view.dispatch({ changes: { from: cpos, to: cpos + 1, insert: '' }, userEvent: 'input.type.compose' })
    view.contentDOM.dispatchEvent(new CompositionEvent('compositionend'))
    await settle()
    expect(getTableGridStats().rowsScanned - gridBefore.rowsScanned).toBeLessThan(20)
    // 视口 DOM 有界（CM6 视口裁剪，不随全表线性常驻）
    expect(view.dom.querySelectorAll('.vsidian-table-grid-cell').length).toBeLessThan(150)
  })

  it('多列表发布为纯效果事务：rowsScanned 增量为零', async () => {
    const { view } = await setupActive()
    const gridBefore = getTableGridStats()
    const optBefore = getTableOptimizeStats()
    view.dispatch({ selection: EditorSelection.single(view.state.doc.line(9).from) })
    await settle()
    expect(getTableOptimizeStats().publishes - optBefore.publishes).toBe(1)
    expect(getTableGridStats().rowsScanned - gridBefore.rowsScanned).toBe(0)
  })

  it('格内嵌入编辑期间父表暂停：离表任务挂起零搜索，焦点归还后进出执行一次', async () => {
    const linked = await setupActive()
    const view = linked.view
    // jsdom 无法在 CM6 调和下维持 contentDOM 内的焦点（装饰更新会移除外来
    // 节点；真实浏览器中嵌入卡是 CM6 widget 不受影响）——离开派发后以
    // activeElement getter 覆盖钉住「焦点在 contentDOM 内的嵌入卡上」前提，
    // 直接检验调度层 embedEditing 的判定口径（closest('.vsidian-live-embed')）。
    // 代理元素取第 6 行格 span（离开只重建旧/新选区行 5/9，第 6 行稳定）。
    const host = document.createElement('div')
    document.body.appendChild(host)
    host.appendChild(view.dom)
    const before = getTableOptimizeStats()
    try {
      // 表内活动 + 嵌入编辑 → 离开：任务入队但 flush 挂起（父表暂停）
      view.dispatch({ selection: EditorSelection.single(view.state.doc.line(9).from) })
      const standIn = view.domAtPos(firstCellPos(view, 6)).node.parentElement!
      standIn.classList.add('vsidian-live-embed')
      Object.defineProperty(document, 'activeElement', {
        configurable: true,
        get: () => standIn,
      })
      await settle()
      expect(getTableOptimizeStats().searches - before.searches).toBe(0)
      expect(getTableOptimizeStats().publishes - before.publishes).toBe(0)
      // 嵌入失焦退场后再进出：挂起任务被回表取消，再次离表执行恰好一次
      delete (document as unknown as { activeElement?: Element }).activeElement
      standIn.classList.remove('vsidian-live-embed')
      view.dispatch({ selection: EditorSelection.single(firstCellPos(view, 5)) })
      view.dispatch({ selection: EditorSelection.single(view.state.doc.line(9).from) })
      await settle()
      expect(getTableOptimizeStats().searches - before.searches).toBe(1)
      expect(getTableOptimizeStats().publishes - before.publishes).toBe(1)
    } finally {
      delete (document as unknown as { activeElement?: Element }).activeElement
      host.remove()
    }
  })

  it('视图销毁：多列表待执行任务与计时器回收，销毁后零搜索零崩溃', async () => {
    const before = getTableOptimizeStats()
    const state = EditorState.create({
      doc: MULTI3_TABLE,
      extensions: [livePreviewDecorations],
      selection: EditorSelection.single(MULTI3_TABLE.indexOf(cjk(6)) + 1),
    }).update({ effects: metricsCompartment.reconfigure(tableMetricsFacet.of(MULTI_METRICS)) }).state
    const view = new EditorView({ parent: document.createElement('div'), state })
    view.dispatch({ selection: EditorSelection.single(view.state.doc.line(9).from) })
    view.destroy()
    await settle()
    expect(getTableOptimizeStats().searches - before.searches).toBe(0)
    expect(getTableOptimizeStats().publishes - before.publishes).toBe(0)
  })
})

// ---- #372 评审修复：调度挂起重排与度量通道行为 ----

describe('#372 评审 I-8：嵌入编辑挂起的离开任务重排', () => {
  const cjk = (n: number): string => '汉'.repeat(n)
  const OPT_TABLE = [
    '前文', '',
    '| 功能 | 说明 |',
    '| --- | --- |',
    `| ${cjk(44)} | ${cjk(5)} |`,
    `| ${cjk(1)} | ${cjk(8)} |`,
    '', '后文', '',
  ].join('\n')
  const OPT_METRICS = { contentPx: 60, cellBoxPx: 0, availablePx: 340 }

  const firstCellPos = (view: EditorView, lineNo: number): number => {
    const line = view.state.doc.line(lineNo)
    return line.from + line.text.indexOf('|') + 2
  }

  it('嵌入退出后仅一笔表外事务即重排执行挂起任务（无需重新进表离开）', async () => {
    const linked = await setupLinked(OPT_TABLE)
    const view = linked.controller.getView()!
    view.dispatch({ selection: EditorSelection.single(firstCellPos(view, 5)) })
    view.dispatch({ effects: metricsCompartment.reconfigure(tableMetricsFacet.of(OPT_METRICS)) })
    await settle()
    const host = document.createElement('div')
    document.body.appendChild(host)
    host.appendChild(view.dom)
    const before = getTableOptimizeStats()
    try {
      // 表内活动 + 嵌入编辑（activeElement 钉在 contentDOM 内的嵌入宿主上）
      // → 离开：任务入队但 flush 挂起（父表暂停，同既有嵌入暂停测试口径）
      view.dispatch({ selection: EditorSelection.single(view.state.doc.line(9).from) })
      const standIn = view.domAtPos(firstCellPos(view, 6)).node.parentElement!
      standIn.classList.add('vsidian-live-embed')
      Object.defineProperty(document, 'activeElement', {
        configurable: true,
        get: () => standIn,
      })
      await settle()
      expect(getTableOptimizeStats().searches - before.searches).toBe(0)
      // 嵌入退出（activeElement 还原）：仅一笔表外选区事务 → update 重排
      // flush → 挂起任务执行（一次搜索一次发布）
      delete (document as unknown as { activeElement?: Element }).activeElement
      standIn.classList.remove('vsidian-live-embed')
      view.dispatch({ selection: EditorSelection.single(view.state.doc.line(8).from + 2) })
      await settle()
      expect(getTableOptimizeStats().searches - before.searches).toBe(1)
      expect(getTableOptimizeStats().publishes - before.publishes).toBe(1)
    } finally {
      delete (document as unknown as { activeElement?: Element }).activeElement
      host.remove()
      view.destroy()
    }
  })
})

describe('#372 评审 I-6/I-9：度量通道 ViewPlugin 行为（resize 去抖 / 纯滚动零重测）', () => {
  const DOC = [
    '| 功能 | 说明 |',
    '| --- | --- |',
    '| 悬停文档预览 | 悬停链接预览目标：笔记显示全文与章节 |',
    '',
    '正文段落。',
    '',
  ].join('\n')
  /** 探针内容宽（px）：固定 60（字体度量全程不变的驱动前提） */
  const PROBE_PX = 60

  /** mock rect：探针恒 PROBE_PX、网格行取 rowWidth（可变）、其余 0 */
  function mockRects(rowWidthRef: { value: number }, probeCalls: { count: number } | null): ReturnType<typeof vi.spyOn> {
    return vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const width = this.classList.contains('vsidian-table-metrics-probe') ? PROBE_PX
        : this.classList.contains('vsidian-table-grid-row') ? rowWidthRef.value
        : 0
      if (probeCalls && this.classList.contains('vsidian-table-metrics-probe')) {
        probeCalls.count += 1
      }
      return { width, height: 0, x: 0, y: 0, top: 0, left: 0, right: width, bottom: 0 } as DOMRect
    })
  }

  /** 直连 body 的视图 + facet 变化收集器（度量注入次数即 reconfigure 次数） */
  function makeView(): { view: EditorView; host: HTMLElement; seen: Array<Record<string, number | undefined>> } {
    const host = document.body.appendChild(document.createElement('div'))
    const seen: Array<Record<string, number | undefined>> = []
    const view = new EditorView({
      parent: host,
      state: EditorState.create({
        doc: DOC,
        extensions: [
          livePreviewDecorations,
          EditorView.updateListener.of((u) => {
            if (u.startState.facet(tableMetricsFacet) !== u.state.facet(tableMetricsFacet)) {
              const m = u.state.facet(tableMetricsFacet)
              seen.push(m ? { ...m } : {})
            }
          }),
        ],
      }),
    })
    return { view, host, seen }
  }

  it('I-6 resize 拖拽逐档仅 availablePx 变化：尾随去抖合并为一次 reconfigure', async () => {
    vi.useFakeTimers()
    const rowWidth = { value: 340 }
    const gbcr = mockRects(rowWidth, null)
    const { view, host, seen } = makeView()
    try {
      // 初测（挂载 0ms 宏任务）：字体度量首注入立即 reconfigure。行盒
      // padding/border 合计由首测动态推算（jsdom 计算样式的常量差不入断言）
      await vi.advanceTimersByTimeAsync(1)
      expect(seen).toHaveLength(1)
      expect(seen[0]).toMatchObject({ contentPx: PROBE_PX, cellBoxPx: 0 })
      expect(seen[0]!.availablePx).toBeGreaterThan(0)
      const padK = 340 - seen[0]!.availablePx!
      // resize 拖拽：连续三档行区宽变化（字体度量不变），每档一笔补测回调
      for (const w of [320, 300, 280]) {
        rowWidth.value = w
        view.dispatch({ changes: { from: view.state.doc.line(5).from, insert: 'x' } })
        await vi.advanceTimersByTimeAsync(1)
      }
      // 去抖窗口内（150ms 未满）：零 reconfigure（100ms 处仍在窗内）
      await vi.advanceTimersByTimeAsync(100)
      expect(seen).toHaveLength(1)
      // 静止满窗：恰一次 reconfigure，值为最后一档
      await vi.advanceTimersByTimeAsync(60)
      expect(seen).toHaveLength(2)
      expect(seen[1]).toEqual({ contentPx: PROBE_PX, cellBoxPx: 0, availablePx: 280 - padK })
    } finally {
      view.destroy()
      host.remove()
      gbcr.mockRestore()
      vi.useRealTimers()
    }
  })

  it('I-9 纯纵向滚动（scroller 宽度未变）：跳过整轮重测，探针 rect 读取计数不增', async () => {
    vi.useFakeTimers()
    const rowWidth = { value: 340 }
    const probeCalls = { count: 0 }
    const gbcr = mockRects(rowWidth, probeCalls)
    const { view, host, seen } = makeView()
    try {
      // scroller 宽度注入（jsdom clientWidth 恒 0，实例级 defineProperty）
      const scroller = view.contentDOM.parentElement!
      let scrollerW = 800
      Object.defineProperty(scroller, 'clientWidth', { configurable: true, get: () => scrollerW })
      // 初测：行区宽就绪注入（早退条件尚未成立——lastScrollerWidth 未记）
      await vi.advanceTimersByTimeAsync(1)
      expect(seen).toHaveLength(1)
      expect(seen[0]).toMatchObject({ contentPx: PROBE_PX, cellBoxPx: 0 })
      expect(seen[0]!.availablePx).toBeGreaterThan(0)
      expect(probeCalls.count).toBeGreaterThan(0)
      const baseCalls = probeCalls.count
      // 纵向滚动（宽度不变的 update 触发——以表后编辑代理 update 路径）：
      // 早退，零 rect 读取、零 reconfigure
      view.dispatch({ changes: { from: view.state.doc.line(5).from, insert: 'y' } })
      await vi.advanceTimersByTimeAsync(1)
      view.dispatch({ changes: { from: view.state.doc.line(5).from, insert: 'z' } })
      await vi.advanceTimersByTimeAsync(1)
      expect(probeCalls.count).toBe(baseCalls)
      expect(seen).toHaveLength(1)
      // scroller 宽度变化（横向 resize）：不早退，重测（rect 读取恢复）
      scrollerW = 820
      view.dispatch({ changes: { from: view.state.doc.line(5).from, insert: 'w' } })
      await vi.advanceTimersByTimeAsync(1)
      expect(probeCalls.count).toBe(baseCalls + 1)
    } finally {
      view.destroy()
      host.remove()
      gbcr.mockRestore()
      vi.useRealTimers()
    }
  })
})

describe('#372 评审 I-7：availablePx 按表实测行区宽', () => {
  const cjk = (n: number): string => '汉'.repeat(n)
  /** 顶层表 + 引用表同内容形态（同列样本）：同 availablePx 下优化模板应相同，
   *  模板互异即证明两表按各自行区宽分别取值 */
  const TWO_TABLES = [
    '前文', '',
    '| 功能 | 说明 |',
    '| --- | --- |',
    `| ${cjk(44)} | ${cjk(5)} |`,
    `| ${cjk(1)} | ${cjk(8)} |`,
    '',
    '> | 功能 | 说明 |',
    '> | --- | --- |',
    `> | ${cjk(44)} | ${cjk(5)} |`,
    `> | ${cjk(1)} | ${cjk(8)} |`,
    '',
  ].join('\n')
  const OPT_METRICS = { contentPx: 60, cellBoxPx: 0, availablePx: 400 }

  describe.each(['非活动', '跨越选区', '矩形选区'] as const)('%s', (activity) => {
    it.each([
      ['单层引用', '> ', '> ', false],
      ['多层引用', '> > ', '> > ', false],
      ['引用内列表', '> - ', '>   ', false],
      ['lazy 分隔行', '> ', '> ', true],
    ] as const)('顶层表与%s表遵循行区宽及活动态约束', async (_name, headerPrefix, rowPrefix, lazyDelimiter) => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      const source = TWO_TABLES.split('\n').map(line => line.startsWith('> ')
        ? (line.includes('| --- |') && lazyDelimiter ? ''
          : line.includes('| 功能 |') ? headerPrefix : rowPrefix) + line.slice(2)
        : line).join('\n')
      const host = document.body.appendChild(document.createElement('div'))
      const gbcr = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
        const width = this.classList.contains('vsidian-table-metrics-probe') ? 60
          : this.classList.contains('vsidian-table-grid-row')
            // CM 行盒左右各 4px padding，border-box 比轨道净宽多 8px。
            ? (this.classList.contains('vsidian-quote-line') ? 308 : 408) : 0
        return { width, height: 0, x: 0, y: 0, top: 0, left: 0, right: width, bottom: 0 } as DOMRect
      })
      const before = getTableOptimizeStats()
      const view = new EditorView({
        parent: host,
        state: EditorState.create({ doc: source,
          selection: activity === '跨越选区' ? { anchor: 0, head: source.length }
            : { anchor: activity === '矩形选区' ? source.indexOf('| 功能 |') + 2 : 0 },
          extensions: [livePreviewDecorations, tableRegionField] }),
      })
      try {
        if (activity === '矩形选区') {
          // 光标只在顶层表内，引用表仅靠矩形区域成为活动表。
          view.dispatch({ effects: setTableRegion.of({ tableFrom: view.state.doc.line(8).from,
            rowFrom: 0, rowTo: 1, columnFrom: 0, columnTo: 1 }) })
        }
        // 测量插件和按表优化查询同一批真实网格行；不以脱离 DOM 的替身行
        // 报宽度。推进时钟跨过 150ms 尾随测量，覆盖原夹具的退回轻量窗口。
        view.dispatch({ effects: metricsCompartment.reconfigure(tableMetricsFacet.of(OPT_METRICS)) })
        await vi.advanceTimersByTimeAsync(200)
        expect(view.state.facet(tableMetricsFacet)?.availablePx).toBe(400)
        expect(view.state.facet(tableMetricsFacet)?.contentPx).toBe(60)
        expect(view.state.facet(tableMetricsFacet)?.cellBoxPx).toBe(0)
        const after = getTableOptimizeStats()
        if (activity !== '非活动') {
          // 覆盖网格行的选区或矩形区域使整表活动，禁止完整搜索。
          expect(after.searches - before.searches).toBe(0)
          expect(after.publishes - before.publishes).toBe(0)
        } else {
          // 模板互异不能由“一张优化、一张仍轻量”凑数，两表都须实际发布。
          expect(after.publishes - before.publishes).toBe(2)
        }
        const plans = view.state.field(liveDecorationsField).gridPlans
        const templates = [...plans.entries()]
          .sort((a, b) => a[0] - b[0])
          .map(([, p]) => p?.template)
        expect(templates).toHaveLength(2)
        expect(templates[0]).toBeTruthy()
        expect(templates[1]).toBeTruthy()
        if (activity === '非活动') expect(templates[0]).not.toBe(templates[1])
        if (activity === '矩形选区') expect(view.state.field(tableRegionField)?.tableFrom).toBe(view.state.doc.line(8).from)
        expect(view.state.doc.toString()).toBe(source)
      } finally {
        view.destroy()
        host.remove()
        gbcr.mockRestore()
        vi.useRealTimers()
      }
    })
  })

  it.each([
    ['容器收窄到 330px 时离表重算并与冷载一致', 330, 1],
    ['容器净宽维持 420px 不变时离表零重搜', 420, 0],
  ] as const)('顶层表就地转引用：%s（vsidianPR731-001）', async (_label, quoteAvailPx, extraSearches) => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const topLines = [
      '前文',
      '',
      '| Head | Description |',
      '| --- | --- |',
      `| ${cjk(44)} | ${cjk(5)} |`,
      `| ${cjk(1)} | ${cjk(8)} |`,
      '',
    ]
    const topDoc = topLines.join('\n')
    const quotePrefix = '> '.repeat(6)
    const quotedDoc = topLines.map((line, index) => (index >= 2 && index <= 5 ? `${quotePrefix}${line}` : line)).join('\n')
    const TOP_METRICS = { contentPx: 60, cellBoxPx: 0, availablePx: 420 }
    let rowRectCalls = 0
    const makeGbcr = () => vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      const isRow = this.classList.contains('vsidian-table-grid-row')
      if (isRow) rowRectCalls += 1
      const width = this.classList.contains('vsidian-table-metrics-probe') ? 60
        : isRow
          ? (this.classList.contains('vsidian-quote-line') ? quoteAvailPx + 8 : 428) : 0
      return { width, height: 0, x: 0, y: 0, top: 0, left: 0, right: width, bottom: 0 } as DOMRect
    })

    // 保持全局 tableMetricsFacet 恒定 420px（与真实浏览器中 scroller/字体不变时
    // tableMetrics 不因容器变化重配一致），独立验证 tableHeightScheduler 的表级净宽仲裁。
    const makeExtensions = () => [liveDecorationsField, tableRegionField, tableHeightScheduler, tableMetricsFacet.of(TOP_METRICS)]

    // 冷载引用表对照基线
    const coldHost = document.body.appendChild(document.createElement('div'))
    const gbcr = makeGbcr()
    let coldTemplate: string | undefined
    const coldView = new EditorView({
      parent: coldHost,
      state: EditorState.create({ doc: quotedDoc, selection: { anchor: 0 }, extensions: makeExtensions() }),
    })
    try {
      await vi.advanceTimersByTimeAsync(200)
      const coldFrom = coldView.state.doc.line(3).from + quotePrefix.length
      coldTemplate = coldView.state.field(liveDecorationsField).gridOverrides.get(coldFrom)?.template
    } finally {
      coldView.destroy()
      coldHost.remove()
    }

    const host = document.body.appendChild(document.createElement('div'))
    const view = new EditorView({
      parent: host,
      state: EditorState.create({ doc: topDoc, selection: { anchor: 0 }, extensions: makeExtensions() }),
    })
    try {
      const s0 = getTableOptimizeStats()
      await vi.advanceTimersByTimeAsync(200)
      const s1 = getTableOptimizeStats()
      expect(s1.searches - s0.searches).toBe(1)
      expect(view.state.facet(tableMetricsFacet)?.availablePx).toBe(420)
      const topTemplate = view.state.field(liveDecorationsField).gridOverrides.get(view.state.doc.line(3).from)?.template
      expect(topTemplate).toBeTruthy()

      // 表外无关编辑：走 fingerprint 快路径，零网格行测量、零结构扫描、零指纹扫描、零搜索
      rowRectCalls = 0
      view.dispatch({ changes: { from: 0, insert: '补' } })
      await vi.advanceTimersByTimeAsync(200)
      const sUnrelated = getTableOptimizeStats()
      expect(sUnrelated.searches).toBe(s1.searches)
      expect(sUnrelated.structureScans).toBe(s1.structureScans)
      expect(sUnrelated.signatureScans).toBe(s1.signatureScans)
      expect(rowRectCalls).toBe(0)

      // 进表将每行转为 6 层引用（单元格文本与全局 facet 度量均不变），再离表
      const tableStart = view.state.doc.line(3).from
      view.dispatch({ selection: { anchor: tableStart + 2 } })
      const changes = [3, 4, 5, 6].map((lineNo) => ({ from: view.state.doc.line(lineNo).from, insert: quotePrefix }))
      view.dispatch({ changes })
      await vi.advanceTimersByTimeAsync(200)
      expect(getTableOptimizeStats().searches).toBe(s1.searches)

      view.dispatch({ selection: { anchor: 0 } })
      await vi.advanceTimersByTimeAsync(200)
      expect(view.state.facet(tableMetricsFacet)?.availablePx).toBe(420)
      const s2 = getTableOptimizeStats()
      expect(s2.searches - s1.searches).toBe(extraSearches)
      const quotedFrom = view.state.doc.line(3).from + quotePrefix.length
      const afterTemplate = view.state.field(liveDecorationsField).gridOverrides.get(quotedFrom)?.template
      expect(afterTemplate).toBeTruthy()
      if (quoteAvailPx !== 420) {
        expect(afterTemplate).toBe(coldTemplate)
        expect(afterTemplate).not.toBe(topTemplate)
      } else {
        expect(afterTemplate).toBe(topTemplate)
      }
    } finally {
      view.destroy()
      host.remove()
      gbcr.mockRestore()
      vi.useRealTimers()
    }
  })
})
