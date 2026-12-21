// 实时预览代码块卡片装饰契约测试（工单 #79）：呈现态围栏收起（行内容
// 清空、行槽保留）、头部横带、卡片行类与圆角边行、编辑态/选区相交时
// 围栏源码显形且外壳保留、frontmatter/伪围栏/未闭合排除、渲染型围栏
// （mermaid）编辑态接入与呈现态让位、设置总开关关闭、语言标签映射
// （shared/codeLangs）、增量 == 全量对拍。
// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { installLocale } from '../../src/shared/i18n'
import { zhCn } from '../../src/shared/locales/zh-cn'

// #94 起文案经 t() 取词：装配生产中文包，断言与字典同源
installLocale('zh-cn', zhCn)
import { Compartment, EditorSelection, EditorState, RangeSet, Text, type RangeValue } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { TreeCursor } from '@lezer/common'
import MarkdownIt from 'markdown-it'
import {
  CODE_CARD_CLASS_NAMES,
  CODE_HEADER_DECO_CACHE_LIMIT,
  CodeCardHeaderWidget,
  CodeCardLineNumberWidget,
  buildCodeCardDecorations,
  buildCopyButton,
  codeCardConfigFacet,
  codeCardCopyRequest,
  codeCardDecorations,
  codeCardFoldField,
  codeCardFoldToggle,
  codeHeaderDecoCacheSize,
  headerDeco,
  liveCodeCard,
} from '../../src/webview/liveCodeCard'
import { liveDecorationsField } from '../../src/webview/liveDecorations'
import { mermaidFencesField } from '../../src/webview/liveMermaid'
import { findStateField, setFindMatches } from '../../src/webview/findSession'
import { hitRevealField } from '../../src/webview/hitReveal'
import { migrateSelectionForCodeCardFold } from '../../src/webview/codeCardState'
import { resolveCodeLanguage, codeInfoFirstWord } from '../../src/shared/codeLangs'
import { READY_CODE_LANGUAGE_FIXTURES } from '../fixtures/readyCodeLanguages'
import { DIALECT_CODE_FIXTURES } from '../fixtures/codeDialects'
import { SPECIAL_CODE_LANGUAGE_FIXTURES, SPECIAL_CONTEXT_FIXTURES } from '../fixtures/specialCodeLanguages'
import { markdownTreeParser } from '../../src/shared/markdownDoc'
import { visibleMarkdownFences } from '../../src/webview/codeLanguages/markdown'

interface Item {
  from: number
  to: number
  cls?: string
  block?: boolean
  widget?: CodeCardHeaderWidget
  ln?: { value: number; widthCh: number }
  hide?: boolean
  attrs?: Record<string, string>
}

/** 装饰集合直驱（卡片装饰来自 StateField；围栏表来自 mermaidFencesField） */
function decos(text: string, anchor: number, config?: { card?: boolean; lineNumbers?: boolean; copyButton?: boolean; highlight?: boolean }): Item[] {
  const state = EditorState.create({
    doc: text,
    extensions: [
      liveDecorationsField,
      mermaidFencesField,
      codeCardConfigFacet.of({
        card: config?.card ?? true,
        lineNumbers: config?.lineNumbers ?? true,
        copyButton: config?.copyButton ?? true,
        highlight: config?.highlight ?? true,
      }),
      codeCardFoldField,
      codeCardDecorations,
    ],
    selection: EditorSelection.single(anchor),
  })
  return itemsOf(state.field(codeCardDecorations))
}

/** 折叠态直驱：先建状态再派发折叠切换 effect（foldAt 为围栏起始 offset） */
function decosFolded(text: string, anchor: number, foldAt: number): { items: Item[]; folded: ReadonlySet<number> } {
  let state = EditorState.create({
    doc: text,
    extensions: [
      liveDecorationsField,
      mermaidFencesField,
      codeCardConfigFacet.of({ card: true, lineNumbers: true, copyButton: true, highlight: true }),
      codeCardFoldField,
      codeCardDecorations,
    ],
    selection: EditorSelection.single(anchor),
  })
  state = state.update({ effects: codeCardFoldToggle.of(foldAt) }).state
  return { items: itemsOf(state.field(codeCardDecorations)), folded: state.field(codeCardFoldField) }
}

function itemsOf(set: import('@codemirror/view').DecorationSet): Item[] {
  const out: Item[] = []
  set.between(0, Number.MAX_SAFE_INTEGER, (from, to, value) => {
    const spec = value.spec as { class?: string; widget?: CodeCardHeaderWidget | CodeCardLineNumberWidget; block?: boolean; attributes?: Record<string, string> }
    const widget = spec.widget
    const isHeader = widget instanceof CodeCardHeaderWidget
    const isLn = widget instanceof CodeCardLineNumberWidget
    out.push({
      from,
      to,
      cls: spec['class'],
      block: spec.block,
      widget: isHeader ? (widget as CodeCardHeaderWidget) : undefined,
      ln: isLn
        ? { value: (widget as CodeCardLineNumberWidget).value, widthCh: (widget as CodeCardLineNumberWidget).widthCh }
        : undefined,
      hide: spec['class'] === undefined && spec.widget === undefined && to > from,
      attrs: spec.attributes,
    })
  })
  return out.sort((a, b) => a.from - b.from || a.to - b.to)
}

const DOC = ['intro', '', '```js', 'let a = 1', '', 'const b = 2', '```', '', 'outro'].join('\n')
const FENCE_FROM = DOC.indexOf('```js')
const OPEN_LINE = 3 // ```js
const CLOSE_LINE = 7 // ```

const lineOf = (text: string, n: number): { from: number; to: number } => {
  const lines = text.split('\n')
  const from = lines.slice(0, n - 1).reduce((acc, l) => acc + l.length + 1, 0)
  return { from, to: from + lines[n - 1]!.length }
}

describe('代码块卡片：呈现态外壳', () => {
  it('光标在块外 → 两条围栏行内容清空（replace 不含换行，行槽保留）', () => {
    const items = decos(DOC, 0)
    const hides = items.filter((i) => i.hide)
    const open = lineOf(DOC, OPEN_LINE)
    const close = lineOf(DOC, CLOSE_LINE)
    expect(hides).toHaveLength(2)
    expect(hides[0]).toMatchObject({ from: open.from, to: open.to })
    expect(hides[1]).toMatchObject({ from: close.from, to: close.to })
  })

  it('块首行上方插入头部横带（block widget），标签为语言显示名', () => {
    const items = decos(DOC, 0)
    const header = items.find((i) => i.block && i.widget)
    expect(header).toBeDefined()
    expect(header!.from).toBe(FENCE_FROM)
    expect(header!.to).toBe(FENCE_FROM)
    expect(header!.widget!.label).toBe('JavaScript')
  })

  it('卡片行类覆盖全部块行（含围栏行），首尾行带圆角修饰', () => {
    const items = decos(DOC, 0)
    const cardLines = items.filter((i) => i.cls?.includes(CODE_CARD_CLASS_NAMES.line))
    expect(cardLines).toHaveLength(5) // 行 3..7
    const withTop = cardLines.filter((i) => i.cls!.includes(CODE_CARD_CLASS_NAMES.edgeTop))
    const withBottom = cardLines.filter((i) => i.cls!.includes(CODE_CARD_CLASS_NAMES.edgeBottom))
    expect(withTop).toHaveLength(1)
    expect(withTop[0]!.from).toBe(lineOf(DOC, OPEN_LINE).from)
    expect(withBottom).toHaveLength(1)
    expect(withBottom[0]!.from).toBe(lineOf(DOC, CLOSE_LINE).from)
  })

  it('空代码块（无内容行）仍呈现卡片', () => {
    const text = 'a\n\n```\n```\n\nb'
    const items = decos(text, 0)
    expect(items.filter((i) => i.cls?.includes(CODE_CARD_CLASS_NAMES.line))).toHaveLength(2)
    expect(items.filter((i) => i.hide)).toHaveLength(2)
    expect(items.find((i) => i.widget)?.widget!.label).toBe('Plain text')
  })
})

describe('围栏行与代码文本列真实对齐（#189）', () => {
  const INDENT_2CH = '--vsidian-code-indent: calc(2ch + 24px)'
  const fenceRows = (items: Item[]) =>
    items.filter((i) => i.cls?.includes(CODE_CARD_CLASS_NAMES.edgeTop) || i.cls?.includes(CODE_CARD_CLASS_NAMES.edgeBottom))

  it('围栏行装饰携带 --vsidian-code-indent = 行号列宽 + 24px 间距（块内位数取列宽）', () => {
    const items = decos(DOC, 0)
    const fence = fenceRows(items)
    expect(fence).toHaveLength(2)
    for (const row of fence) {
      expect(row.attrs?.['style'], `${row.cls}`).toBe(INDENT_2CH)
    }
    // ≥100 内容行 → 3 位行号列
    const big = '```js\n' + Array.from({ length: 120 }, (_, i) => `line${i}`).join('\n') + '\n```'
    const bigFence = fenceRows(decos(big, 0))
    expect(bigFence[0]!.attrs?.['style']).toBe('--vsidian-code-indent: calc(3ch + 24px)')
  })

  it('行号子开关关闭 → 缩进归零（无行号列时围栏与代码文本同在 x=0）', () => {
    const fence = fenceRows(decos(DOC, 0, { lineNumbers: false }))
    expect(fence).toHaveLength(2)
    for (const row of fence) {
      expect(row.attrs?.['style']).toBe('--vsidian-code-indent: 0px')
    }
  })

  it('空代码块（无内容行，行号不发射）→ 缩进归零', () => {
    const fence = fenceRows(decos('a\n\n```\n```\n\nb', 0))
    expect(fence).toHaveLength(2)
    for (const row of fence) {
      expect(row.attrs?.['style']).toBe('--vsidian-code-indent: 0px')
    }
  })

  it('编辑态同样携带（围栏源码显形时的对齐不因态切换丢失）', () => {
    const fence = fenceRows(decos(DOC, FENCE_FROM + 4))
    expect(fence).toHaveLength(2)
    for (const row of fence) {
      expect(row.attrs?.['style']).toBe(INDENT_2CH)
    }
  })

  it('同块行共享同一装饰实例语义：不同列宽块产出不同实例（缓存键含缩进）', () => {
    const a = decos(DOC, 0).find((i) => i.cls?.includes(CODE_CARD_CLASS_NAMES.edgeTop))
    const b = decos('```js\n' + Array.from({ length: 120 }, (_, i) => `l${i}`).join('\n') + '\n```', 0)
      .find((i) => i.cls?.includes(CODE_CARD_CLASS_NAMES.edgeTop))
    expect(a!.attrs?.['style']).not.toBe(b!.attrs?.['style'])
  })
})

describe('代码块卡片：编辑态与选区', () => {
  it('光标进入块内（含边界）→ 围栏源码显形，头部与行类保留', () => {
    for (const at of [FENCE_FROM, FENCE_FROM + 5, lineOf(DOC, CLOSE_LINE).from + 1]) {
      const items = decos(DOC, at)
      expect(items.filter((i) => i.hide), `at=${at}`).toHaveLength(0)
      expect(items.find((i) => i.block && i.widget), `at=${at}`).toBeDefined()
      expect(items.filter((i) => i.cls?.includes(CODE_CARD_CLASS_NAMES.line)), `at=${at}`).toHaveLength(5)
    }
  })

  it('非空选区与块相交 → 围栏显形（同单光标语义）', () => {
    const items = decos(DOC, 0)
    void items
    const state = EditorState.create({
      doc: DOC,
      extensions: [
        liveDecorationsField,
        mermaidFencesField,
        codeCardConfigFacet.of({ card: true, lineNumbers: true, copyButton: true, highlight: true }),
        codeCardDecorations,
      ],
      selection: EditorSelection.range(0, FENCE_FROM + 1),
    })
    expect(itemsOf(state.field(codeCardDecorations)).filter((i) => i.hide)).toHaveLength(0)
  })
})

describe('代码块卡片：排除与降级', () => {
  it('mermaid 围栏呈现态不产出卡片装饰（SVG 专属管线接管，让位规则见渲染型围栏组）', () => {
    // anchor 需在围栏区间外——折叠光标落在围栏端点即编辑态（卡片发射）
    const text = 'intro\n\n```mermaid\ngraph TD\nA-->B\n```'
    expect(decos(text, 0)).toHaveLength(0)
  })

  it('frontmatter 内的围栏不产出（源码降级边界）', () => {
    const text = '---\n```js\nlet a\n```\n---\n\n正文'
    expect(decos(text, text.length)).toHaveLength(0)
  })

  it('未闭合围栏不产出（稳定降级为源码）', () => {
    expect(decos('```js\nlet a', 0)).toHaveLength(0)
  })

  it('嵌套伪围栏只产出外层卡片', () => {
    const text = '````md\n```js\nlet a\n```\n````'
    const items = decos(text, 0)
    const headers = items.filter((i) => i.widget)
    expect(headers).toHaveLength(1)
    expect(headers[0]!.widget!.label).toBe('Markdown')
    // 外层卡片覆盖 5 行（````md 到 ````）
    expect(items.filter((i) => i.cls?.includes(CODE_CARD_CLASS_NAMES.line))).toHaveLength(5)
  })

  it('缩进代码块（4 空格）不产出卡片', () => {
    const text = '    let a = 1'
    expect(decos(text, 0)).toHaveLength(0)
  })

  it('卡片总开关关闭且高亮关闭 → 无装饰（仅关卡片 → 只剩高亮，见 #83 节）', () => {
    expect(decos(DOC, 0, { card: false, highlight: false })).toHaveLength(0)
  })
})

describe('语言标签映射（shared/codeLangs）', () => {
  it('注册表语言与别名正确路由', () => {
    expect(resolveCodeLanguage('js')?.displayName).toBe('JavaScript')
    expect(resolveCodeLanguage('JS')?.displayName).toBe('JavaScript')
    expect(resolveCodeLanguage('tsx')?.displayName).toBe('TypeScript')
    expect(resolveCodeLanguage('yml')?.displayName).toBe('YAML')
    expect(resolveCodeLanguage('systemverilog')?.displayName).toBe('Verilog')
    expect(resolveCodeLanguage('sv')?.displayName).toBe('Verilog')
    expect(resolveCodeLanguage('c++')?.displayName).toBe('C++')
    expect(resolveCodeLanguage('text')?.displayName).toBe('Plain text')
    expect(resolveCodeLanguage('  ')?.displayName).toBe('Plain text')
    expect(resolveCodeLanguage('zzz')).toBeNull()
  })

  it('未识别语言的标签回退为 trim 后的原文', () => {
    const text = '```zzz\ncode\n```'
    expect(decos(text, 0).find((i) => i.widget)!.widget!.label).toBe('zzz')
  })

  it('codeInfoFirstWord：提取首个空白分隔词，空白返回空串', () => {
    expect(codeInfoFirstWord('js title=x')).toBe('js')
    expect(codeInfoFirstWord('  python title="x y"  ')).toBe('python')
    expect(codeInfoFirstWord('c++')).toBe('c++')
    expect(codeInfoFirstWord('   ')).toBe('')
    expect(codeInfoFirstWord('')).toBe('')
  })

  it('多词 info string 按首词路由（CommonMark 语义，两视图同路由）', () => {
    expect(resolveCodeLanguage('js title=x')?.id).toBe('javascript')
    expect(resolveCodeLanguage('c++')?.id).toBe('cpp')
    expect(resolveCodeLanguage('python title="x y"')?.id).toBe('python')
    expect(resolveCodeLanguage('mermaid x')).toBeNull()
    // 标签原文仍显示 trim 后全文（未识别不回退任何语言）
    expect(resolveCodeLanguage('zzz opt=1')).toBeNull()
  })

  it('live 标签链：```js title=x 头部标签为 JavaScript（首词路由）', () => {
    const text = '```js title=x\nlet a\n```'
    const header = decos(text, 0).find((i) => i.widget)!.widget!
    expect(header.label).toBe('JavaScript')
    expect(header.languageId).toBe('javascript')
  })

  it('无语言标记显示 Plain text', () => {
    const text = '```\ncode\n```'
    expect(decos(text, 0).find((i) => i.widget)!.widget!.label).toBe('Plain text')
  })
})

describe('卡片装饰：增量一致性', () => {
  function makeState(text: string, anchor: number) {
    const base = [
      liveDecorationsField,
      mermaidFencesField,
      codeCardConfigFacet.of({ card: true, lineNumbers: true, copyButton: true, highlight: true }),
      codeCardDecorations,
    ]
    return EditorState.create({ doc: text, extensions: base, selection: EditorSelection.single(anchor) })
  }

  it('长围栏在块外落光标或块内移动时，不重建未变的整块装饰', () => {
    const body = Array.from({ length: 600 }, (_, i) => `代码行 ${i}`).join('\n')
    const text = `正文段落\n\n\`\`\`text\n${body}\n\`\`\`\n\n另一段正文`
    const outside = makeState(text, 0)
    const outro = text.indexOf('另一段正文')
    expect(outside.update({ selection: { anchor: outro } }).state.field(codeCardDecorations))
      .toBe(outside.field(codeCardDecorations))

    const firstCode = text.indexOf('代码行 0')
    const inside = outside.update({ selection: { anchor: firstCode } }).state
    expect(itemsOf(inside.field(codeCardDecorations)).filter(i => i.hide)).toHaveLength(0)
    expect(inside.update({ selection: { anchor: firstCode + 3 } }).state.field(codeCardDecorations))
      .toBe(inside.field(codeCardDecorations))
  })

  it('查找命中不变时，正文落光标不扫描与围栏无关的命中', () => {
    const text = '前面的正文\n\n~~~text\n代码体\n~~~\n\n外部 needle'
    const state = EditorState.create({ doc: text, extensions: [
      findStateField, hitRevealField, liveDecorationsField, mermaidFencesField, codeCardDecorations,
      codeCardConfigFacet.of({ card: true, lineNumbers: true, copyButton: true, highlight: true }),
    ] })
    const from = text.indexOf('needle')
    const readFrom = vi.fn(() => from)
    const hit = { get from() { return readFrom() }, to: from + 'needle'.length }
    const before = state.update({ effects: setFindMatches.of({ matches: [hit], index: 0 }) }).state
    const beforeDecos = before.field(codeCardDecorations)
    readFrom.mockClear()

    const after = before.update({ selection: { anchor: 1 } }).state
    expect(after.field(codeCardDecorations)).toBe(beforeDecos)
    expect(readFrom).not.toHaveBeenCalled()
  })

  it('在正文与短围栏间落光标、编辑短围栏时，不逐行重建无关长块', () => {
    const rows = Array.from({ length: 600 }, (_, i) => `远处的代码 ${i}`)
    const prefix = ['正文段落', '', '~~~js', 'const n = 1', '~~~', '', '~~~text']
    const text = [...prefix, ...rows, '~~~', '', '尾部正文'].join('\n')
    const shortStart = text.indexOf('~~~js')
    const shortClose = text.indexOf('\n~~~\n') + 1
    const longStart = text.indexOf('~~~text')
    const longClose = text.lastIndexOf('~~~')
    const shortCaret = text.indexOf('const n') + 'const n = '.length
    let state = makeState(text, 0)
    const readLine = vi.spyOn(Text.prototype, 'line')
    const expectUnrelatedRowsUntouched = () => {
      expect(readLine.mock.calls.filter(([n]) => n > prefix.length && n <= prefix.length + rows.length)).toHaveLength(0)
      readLine.mockClear()
    }
    const hiddenStarts = () => itemsOf(state.field(codeCardDecorations)).filter(i => i.hide).map(i => i.from)
    try {
      state = state.update({ selection: { anchor: shortCaret } }).state
      expect(hiddenStarts()).toEqual([longStart, longClose])
      expectUnrelatedRowsUntouched()

      state = state.update({ changes: { from: shortCaret, to: shortCaret + 1, insert: '9' } }).state
      expect(itemsOf(state.field(codeCardDecorations)).some(i => i.cls?.includes('tok-number') &&
        state.doc.sliceString(i.from, i.to) === '9')).toBe(true)
      expectUnrelatedRowsUntouched()

      state = state.update({ selection: { anchor: 1 } }).state
      expect(hiddenStarts()).toEqual([shortStart, shortClose, longStart, longClose])
      expectUnrelatedRowsUntouched()
    } finally {
      readLine.mockRestore()
    }
  })

  it('一次选中多个围栏时，合并装饰更新并保留选区外的围栏', () => {
    const near = '正文\n\n' + Array.from({ length: 24 }, (_, i) => `~~~text\n代码 ${i}\n~~~\n\n`).join('')
    const text = near + '~~~text\n未选中的末尾围栏\n~~~\n\n正文'
    const state = makeState(text, 0)
    const cardSets = new Set<unknown>([state.field(codeCardDecorations)])
    const originalUpdate = RangeSet.prototype.update
    let updates = 0
    const spy = vi.spyOn(RangeSet.prototype, 'update').mockImplementation(function (this: RangeSet<RangeValue>, spec) {
      const next = originalUpdate.call(this, spec)
      if (cardSets.has(this)) {
        updates++
        cardSets.add(next)
      }
      return next
    })
    try {
      const selected = state.update({ selection: EditorSelection.range(0, near.length - 1) }).state
      const items = itemsOf(selected.field(codeCardDecorations))
      expect(items.filter(i => i.hide).map(i => i.from)).toEqual([near.length, text.lastIndexOf('~~~')])
      expect(items.some(i => i.cls === CODE_CARD_CLASS_NAMES.selection)).toBe(true)
      expect(updates).toBeLessThanOrEqual(1)
    } finally {
      spy.mockRestore()
    }
  })

  it('正文插行和纯文本块内单行增删后，行号、边框与围栏显隐等于重新打开', () => {
    let state = makeState('一段正文\n\n```text\n甲\n乙\n```\n\n尾部正文', 0)
    const checkFresh = () => {
      const fresh = makeState(state.doc.toString(), state.selection.main.head)
      expect(itemsOf(state.field(codeCardDecorations))).toEqual(itemsOf(fresh.field(codeCardDecorations)))
    }
    state = state.update({ changes: { from: 1, insert: '\n新增正文' } }).state
    checkFresh()

    const codeFrom = state.doc.toString().indexOf('甲')
    state = state.update({ selection: { anchor: codeFrom } }).state
    state = state.update({ changes: { from: codeFrom, insert: '前缀' }, selection: { anchor: codeFrom + 2 } }).state
    checkFresh()
    state = state.update({ changes: { from: codeFrom, to: codeFrom + 3 }, selection: { anchor: codeFrom } }).state
    checkFresh()

    // 换行改变行号序列，不能沿用旧的行锚点。
    state = state.update({ changes: { from: codeFrom, insert: '新行\n' } }).state
    expect(itemsOf(state.field(codeCardDecorations)).flatMap(i => i.ln?.value ?? [])).toEqual([1, 2, 3])
    checkFresh()
  })

  it('块内编辑后字段值 == 全量重建（增量 == 全量对拍）', () => {
    let state = makeState(DOC, 0)
    const inside = lineOf(DOC, 4).from + 4
    state = state.update({ changes: { from: inside, to: inside, insert: 'x' } }).state
    const fresh = makeState(state.doc.toString(), 0)
    expect(itemsOf(state.field(codeCardDecorations)))
      .toEqual(itemsOf(fresh.field(codeCardDecorations)))
  })

  it('新增整块（开闭围栏）后字段值 == 全量重建', () => {
    let state = makeState(DOC, 0)
    const tail = state.doc.length
    state = state.update({ changes: { from: tail, to: tail, insert: '\n```py\nprint(1)\n```' } }).state
    const fresh = makeState(state.doc.toString(), 0)
    expect(itemsOf(state.field(codeCardDecorations)))
      .toEqual(itemsOf(fresh.field(codeCardDecorations)))
  })

  it('光标移动只切显隐，不产生文档变更', () => {
    let state = makeState(DOC, 0)
    const before = state.doc.toString()
    state = state.update({ selection: EditorSelection.single(FENCE_FROM + 4) }).state
    expect(state.doc.toString()).toBe(before)
    expect(itemsOf(state.field(codeCardDecorations)).filter((i) => i.hide)).toHaveLength(0)
  })
})

describe('卡内行号（#80）', () => {
  it('代码行行首挂行号 widget：每块从 1 起，围栏行不占号', () => {
    const items = decos(DOC, 0)
    const lns = items.filter((i) => i.ln)
    expect(lns.map((i) => i.ln!.value)).toEqual([1, 2, 3])
    // 行号在代码行行首（行 4/5/6）
    expect(lns[0]!.from).toBe(lineOf(DOC, 4).from)
    expect(lns[2]!.from).toBe(lineOf(DOC, 6).from)
  })

  it('编辑态行号保留（两态一致）', () => {
    const items = decos(DOC, FENCE_FROM + 4)
    expect(items.filter((i) => i.ln).map((i) => i.ln!.value)).toEqual([1, 2, 3])
  })

  it('多块独立编号互不串号', () => {
    const text = '```js\na\nb\n```\n\n```py\nx\n```'
    const items = decos(text, 0)
    expect(items.filter((i) => i.ln).map((i) => i.ln!.value)).toEqual([1, 2, 1])
  })

  it('列宽随块内行数位数对齐（<10 行 2ch、≥10 行 2ch、≥100 行 3ch）', () => {
    expect(decos(DOC, 0).find((i) => i.ln)!.ln!.widthCh).toBe(2)
    const ten = '```js\n' + Array.from({ length: 10 }, (_, i) => `l${i}`).join('\n') + '\n```'
    expect(decos(ten, 0).find((i) => i.ln)!.ln!.widthCh).toBe(2)
    const big = '```js\n' + Array.from({ length: 100 }, (_, i) => `line${i}`).join('\n') + '\n```'
    expect(decos(big, 0).find((i) => i.ln)!.ln!.widthCh).toBe(3)
  })

  it('行号子开关关闭 → 无行号 widget，卡片外壳保留', () => {
    const items = decos(DOC, 0, { lineNumbers: false })
    expect(items.filter((i) => i.ln)).toHaveLength(0)
    expect(items.find((i) => i.block && i.widget)).toBeDefined()
    expect(items.filter((i) => i.cls?.includes(CODE_CARD_CLASS_NAMES.line))).toHaveLength(5)
  })

  it('行号 widget 形态：toDOM 产出右对齐文本、忽略事件', () => {
    const w = new CodeCardLineNumberWidget(3, 2)
    expect(w.eq(new CodeCardLineNumberWidget(3, 2))).toBe(true)
    expect(w.eq(new CodeCardLineNumberWidget(4, 2))).toBe(false)
    const dom = w.toDOM()
    expect(dom.className).toBe(CODE_CARD_CLASS_NAMES.linenumber)
    expect(dom.textContent).toBe('3')
    expect(w.ignoreEvent()).toBe(true)
  })
})

describe('复制按钮（#81）', () => {
  it('呈现态点击复制只发代码体原文，保留空行', () => {
    const copy = vi.fn()
    const view = new EditorView({ doc: DOC, extensions: [
      liveDecorationsField, mermaidFencesField, codeCardDecorations,
      codeCardConfigFacet.of({ card: true, lineNumbers: true, copyButton: true, highlight: true }),
      EditorView.updateListener.of(update => {
        for (const tr of update.transactions) {
          for (const effect of tr.effects) if (effect.is(codeCardCopyRequest)) copy(effect.value)
        }
      }),
    ] })
    try {
      view.dom.querySelector<HTMLButtonElement>(`.${CODE_CARD_CLASS_NAMES.copy}`)!.click()
      expect(copy).toHaveBeenCalledExactlyOnceWith('let a = 1\n\nconst b = 2')
      expect(view.state.doc.toString()).toBe(DOC)
    } finally {
      view.destroy()
    }
  })

  it('编辑态（光标在块内）：按钮同样发射（渲染型围栏只有编辑态卡片，复制不能有死角）', () => {
    for (const at of [FENCE_FROM, FENCE_FROM + 5, lineOf(DOC, CLOSE_LINE).from + 1]) {
      expect(decos(DOC, at).find((i) => i.widget)!.widget!.copy, `at=${at}`).toBe(true)
    }
  })

  it('非空选区与块相交：同单光标，按钮发射', () => {
    const state = EditorState.create({
      doc: DOC,
      extensions: [
        liveDecorationsField,
        mermaidFencesField,
        codeCardConfigFacet.of({ card: true, lineNumbers: true, copyButton: true, highlight: true }),
        codeCardDecorations,
      ],
      selection: EditorSelection.range(0, FENCE_FROM + 1),
    })
    expect(itemsOf(state.field(codeCardDecorations)).find((i) => i.widget)!.widget!.copy).toBe(true)
  })

  it('复制子开关关闭：两态均不发射按钮', () => {
    expect(decos(DOC, 0, { copyButton: false }).find((i) => i.widget)!.widget!.copy).toBe(false)
    expect(decos(DOC, FENCE_FROM + 4, { copyButton: false }).find((i) => i.widget)!.widget!.copy).toBe(false)
  })

  it('多块独立：光标在第一块内，两块按钮都在场（编辑态常驻）', () => {
    const text = '```js\na\n```\n\n```py\nx\n```'
    const items = decos(text, text.indexOf('a'))
    const widgets = items.filter((i) => i.widget).map((i) => i.widget!)
    expect(widgets.map((w) => w.copy)).toEqual([true, true])
  })
})

describe('折叠（#82）', () => {
  it('折叠后：整块收起为单个 replace（含闭围栏行换行），行类/行号/围栏清空均不发射，头部保留且收起态无复制按钮', () => {
    const { items, folded } = decosFolded(DOC, 0, FENCE_FROM)
    expect(folded.has(FENCE_FROM)).toBe(true)
    const hides = items.filter((i) => i.hide)
    expect(hides).toHaveLength(1)
    const open = lineOf(DOC, OPEN_LINE)
    const close = lineOf(DOC, CLOSE_LINE)
    expect(hides[0]!.from).toBe(open.from)
    expect(hides[0]!.to).toBe(Math.min(close.to + 1, DOC.length))
    expect(items.filter((i) => i.cls?.includes(CODE_CARD_CLASS_NAMES.line))).toHaveLength(0)
    expect(items.filter((i) => i.ln)).toHaveLength(0)
    const header = items.find((i) => i.widget)!.widget!
    expect(header.folded).toBe(true)
    expect(header.copy).toBe(false)
  })

  it('光标进入已折叠块 → 临时展开（行类/行号/头部恢复，折叠状态保留）', () => {
    const { folded } = decosFolded(DOC, 0, FENCE_FROM)
    void folded
    // 重建一个光标在块内的折叠状态
    let state = EditorState.create({
      doc: DOC,
      extensions: [
        liveDecorationsField, mermaidFencesField,
        codeCardConfigFacet.of({ card: true, lineNumbers: true, copyButton: true, highlight: true }),
        codeCardFoldField, codeCardDecorations,
      ],
      selection: EditorSelection.single(0),
    })
    state = state.update({ effects: codeCardFoldToggle.of(FENCE_FROM) }).state
    state = state.update({ selection: EditorSelection.single(FENCE_FROM + 6) }).state
    const items = itemsOf(state.field(codeCardDecorations))
    expect(items.filter((i) => i.hide)).toHaveLength(0) // 编辑态：围栏显形（未折叠遮挡）
    expect(items.filter((i) => i.cls?.includes(CODE_CARD_CLASS_NAMES.line))).toHaveLength(5)
    expect(items.find((i) => i.widget)!.widget!.folded).toBe(false)
    expect(state.field(codeCardFoldField).has(FENCE_FROM)).toBe(true)
  })

  it('光标离开已折叠块 → 恢复收起', () => {
    let state = EditorState.create({
      doc: DOC,
      extensions: [
        liveDecorationsField, mermaidFencesField,
        codeCardConfigFacet.of({ card: true, lineNumbers: true, copyButton: true, highlight: true }),
        codeCardFoldField, codeCardDecorations,
      ],
      selection: EditorSelection.single(FENCE_FROM + 6),
    })
    state = state.update({ effects: codeCardFoldToggle.of(FENCE_FROM) }).state
    state = state.update({ selection: EditorSelection.single(0) }).state
    const items = itemsOf(state.field(codeCardDecorations))
    expect(items.filter((i) => i.hide)).toHaveLength(1)
    expect(items.find((i) => i.widget)!.widget!.folded).toBe(true)
  })

  it('再次切换（展开）：折叠状态清除，回到常规呈现态', () => {
    let state = EditorState.create({
      doc: DOC,
      extensions: [
        liveDecorationsField, mermaidFencesField,
        codeCardConfigFacet.of({ card: true, lineNumbers: true, copyButton: true, highlight: true }),
        codeCardFoldField, codeCardDecorations,
      ],
      selection: EditorSelection.single(0),
    })
    state = state.update({ effects: codeCardFoldToggle.of(FENCE_FROM) }).state
    state = state.update({ effects: codeCardFoldToggle.of(FENCE_FROM) }).state
    expect(state.field(codeCardFoldField).has(FENCE_FROM)).toBe(false)
    const items = itemsOf(state.field(codeCardDecorations))
    expect(items.filter((i) => i.cls?.includes(CODE_CARD_CLASS_NAMES.line))).toHaveLength(5)
    expect(items.filter((i) => i.hide)).toHaveLength(2) // 回到围栏行清空
  })

  describe('折叠旁落光标（2026-11-01 A87 三轮验收）：光标在卡内点击折叠', () => {
    const FENCE_TO = DOC.lastIndexOf('```') + 3

    it('纯函数：光标在块内 → 迁块上一行行尾（紧贴卡头、隐藏区间外）', () => {
      const migrated = migrateSelectionForCodeCardFold(
        EditorSelection.single(DOC.indexOf('let')), FENCE_FROM, FENCE_TO, DOC.length)
      expect(migrated).not.toBeNull()
      expect(migrated!.ranges[0]!.head).toBe(FENCE_FROM - 1)
    })

    it('纯函数：光标在块外 → null（旁落不越权）', () => {
      expect(migrateSelectionForCodeCardFold(
        EditorSelection.single(0), FENCE_FROM, FENCE_TO, DOC.length)).toBeNull()
    })

    it('纯函数：非空选区跨块该 range 收拢到落点，块外 range 原样保持', () => {
      const sel = EditorSelection.create([
        EditorSelection.range(0, 3),
        EditorSelection.range(DOC.indexOf('let'), DOC.indexOf('const')),
      ])
      const migrated = migrateSelectionForCodeCardFold(sel, FENCE_FROM, FENCE_TO, DOC.length)!
      expect(migrated.ranges[0]!.from).toBe(0)
      expect(migrated.ranges[0]!.to).toBe(3)
      expect(migrated.ranges[1]!.empty).toBe(true)
      expect(migrated.ranges[1]!.head).toBe(FENCE_FROM - 1)
    })

    it('纯函数：文档首行围栏（from=0）→ 落块后（闭围栏行行尾后）', () => {
      const migrated = migrateSelectionForCodeCardFold(EditorSelection.single(4), 0, 7, 20)!
      expect(migrated.ranges[0]!.head).toBe(8)
    })

    it('事务同携折叠与旁落：收起态真实呈现（不再被编辑态压住），光标停块外', () => {
      let state = EditorState.create({
        doc: DOC,
        extensions: [
          liveDecorationsField, mermaidFencesField,
          codeCardConfigFacet.of({ card: true, lineNumbers: true, copyButton: true, highlight: true }),
          codeCardFoldField, codeCardDecorations,
        ],
        selection: EditorSelection.single(DOC.indexOf('let a')),
      })
      const migrated = migrateSelectionForCodeCardFold(state.selection, FENCE_FROM, FENCE_TO, DOC.length)
      expect(migrated).not.toBeNull()
      state = state.update({
        effects: codeCardFoldToggle.of(FENCE_FROM),
        selection: migrated!,
      }).state
      const items = itemsOf(state.field(codeCardDecorations))
      expect(items.filter((i) => i.hide)).toHaveLength(1)
      expect(items.find((i) => i.widget)!.widget!.folded).toBe(true)
      expect(state.selection.main.head).toBe(FENCE_FROM - 1)
    })

    it('PR678-005：整篇围栏无尾换行（块外无合法位置）——光标块尾边界点击折叠照常收起', () => {
      const text = '```js\nx()\n```' // length 13，围栏 [0, 13]，无块外位置
      let state = EditorState.create({
        doc: text,
        extensions: [
          liveDecorationsField, mermaidFencesField,
          codeCardConfigFacet.of({ card: true, lineNumbers: true, copyButton: true, highlight: true }),
          codeCardFoldField, codeCardDecorations,
        ],
        selection: EditorSelection.single(text.indexOf('x()') + 3), // 光标在 x() 后（块内）
      })
      const migrated = migrateSelectionForCodeCardFold(state.selection, 0, 13, text.length)
      expect(migrated).not.toBeNull() // 旁落到 min(14,13)=13（块尾边界）
      state = state.update({
        effects: codeCardFoldToggle.of(0),
        selection: migrated!,
      }).state
      const items = itemsOf(state.field(codeCardDecorations))
      expect(items.filter((i) => i.hide)).toHaveLength(1)
      expect(items.find((i) => i.widget)!.widget!.folded).toBe(true)
    })

    it('PR678-005 对照：同文档补尾换行（块后有位置）——行为不回归', () => {
      const text = '```js\nx()\n```\n'
      let state = EditorState.create({
        doc: text,
        extensions: [
          liveDecorationsField, mermaidFencesField,
          codeCardConfigFacet.of({ card: true, lineNumbers: true, copyButton: true, highlight: true }),
          codeCardFoldField, codeCardDecorations,
        ],
        selection: EditorSelection.single(text.indexOf('x()') + 3),
      })
      const migrated = migrateSelectionForCodeCardFold(state.selection, 0, 13, text.length)
      expect(migrated!.ranges[0]!.head).toBe(14) // 块后（换行处）
      state = state.update({ effects: codeCardFoldToggle.of(0), selection: migrated! }).state
      expect(itemsOf(state.field(codeCardDecorations)).find((i) => i.widget)!.widget!.folded).toBe(true)
    })

    it('PR678-005 打字安全：收起态光标在块尾边界键入——新字符落在收起区间外可见，收起保持', () => {
      const text = '```js\nx()\n```'
      let state = EditorState.create({
        doc: text,
        extensions: [
          liveDecorationsField, mermaidFencesField,
          codeCardConfigFacet.of({ card: true, lineNumbers: true, copyButton: true, highlight: true }),
          codeCardFoldField, codeCardDecorations,
        ],
        selection: EditorSelection.single(13), // 块尾边界（文档末）
      })
      // 光标在块尾边界本身：不算编辑抑制（物理在收起区间右界外）——直接折叠即收起
      state = state.update({ effects: codeCardFoldToggle.of(0) }).state
      expect(itemsOf(state.field(codeCardDecorations)).find((i) => i.widget)!.widget!.folded).toBe(true)
      // 键入发生在边界外（回车起行——直接贴闭围栏行尾打字母会破坏闭合
      // 围栏语法、卡正确退场，那是源文语义而非隐藏输入）：新行内容在收
      // 起区间 [0,13) 之外可见，围栏仍闭合、收起保持
      state = state.update({ changes: { from: 13, insert: '\nnew' }, selection: { anchor: 17 } }).state
      const items = itemsOf(state.field(codeCardDecorations))
      expect(items.find((i) => i.widget)!.widget!.folded).toBe(true)
      // 新行内容从 pos 14 起（hide 收起区间 [0,14) 只含到闭围栏行尾换行）
      expect(items.filter((i) => i.hide).some((i) => i.from <= 14 && i.to > 14)).toBe(false)
    })

    it('PR678-005 五轮（复审转移）：折叠后选中最后闭围栏字符（含 EOF Shift+Left 形态）→ 临时展开，源码选区不被收起遮挡', () => {
      const text = '```js\nx()\n```'
      const foldThenSelect = (selection: EditorSelection) => {
        let state = EditorState.create({
          doc: text,
          extensions: [
            liveDecorationsField, mermaidFencesField,
            codeCardConfigFacet.of({ card: true, lineNumbers: true, copyButton: true, highlight: true }),
            codeCardFoldField, codeCardDecorations,
          ],
          selection: EditorSelection.single(8),
        })
        state = state.update({ effects: codeCardFoldToggle.of(0) }).state
        return state.update({ selection }).state
      }
      // 正向选区 [12,13]：选中最后一个闭围栏反引号
      const forward = foldThenSelect(EditorSelection.single(12, 13))
      expect(itemsOf(forward.field(codeCardDecorations)).find((i) => i.widget)!.widget!.folded).toBe(false)
      // 反向选区 [13,12]（EOF 处 Shift+Left）
      const backward = foldThenSelect(EditorSelection.single(13, 12))
      expect(itemsOf(backward.field(codeCardDecorations)).find((i) => i.widget)!.widget!.folded).toBe(false)
      // 多光标：块外空光标 + 块内空光标 → 展开（块内光标需源码可见）
      const multi = foldThenSelect(EditorSelection.create([EditorSelection.cursor(1), EditorSelection.cursor(13)]))
      expect(itemsOf(multi.field(codeCardDecorations)).find((i) => i.widget)!.widget!.folded).toBe(false)
      // 空光标恰在块尾边界（EOF）单独在场时：收起保持（005 主例不回归）
      const eofOnly = foldThenSelect(EditorSelection.single(13))
      expect(itemsOf(eofOnly.field(codeCardDecorations)).find((i) => i.widget)!.widget!.folded).toBe(true)
    })
  })

  it('折叠随编辑位置映射：块前插入一行后折叠仍生效', () => {
    let state = EditorState.create({
      doc: DOC,
      extensions: [
        liveDecorationsField, mermaidFencesField,
        codeCardConfigFacet.of({ card: true, lineNumbers: true, copyButton: true, highlight: true }),
        codeCardFoldField, codeCardDecorations,
      ],
      selection: EditorSelection.single(0),
    })
    state = state.update({ effects: codeCardFoldToggle.of(FENCE_FROM) }).state
    state = state.update({ changes: { from: 0, to: 0, insert: '新行\n' } }).state
    const newFenceFrom = state.doc.toString().indexOf('```js')
    expect(newFenceFrom).toBeGreaterThan(FENCE_FROM)
    expect(state.field(codeCardFoldField).has(newFenceFrom)).toBe(true)
    expect(itemsOf(state.field(codeCardDecorations)).find((i) => i.widget)!.widget!.folded).toBe(true)
  })

  it('围栏被删除 → 无折叠残留误伤（消费以当前围栏起点查询，非围栏位置查不中）', () => {
    let state = EditorState.create({
      doc: DOC,
      extensions: [
        liveDecorationsField, mermaidFencesField,
        codeCardConfigFacet.of({ card: true, lineNumbers: true, copyButton: true, highlight: true }),
        codeCardFoldField, codeCardDecorations,
      ],
      selection: EditorSelection.single(0),
    })
    state = state.update({ effects: codeCardFoldToggle.of(FENCE_FROM) }).state
    // 删除整个围栏块（开围栏行行首到闭围栏行行尾 + 换行）
    const close = lineOf(DOC, CLOSE_LINE)
    state = state.update({ changes: { from: FENCE_FROM, to: Math.min(close.to + 1, DOC.length), insert: '' } }).state
    // 文档已无围栏：任何折叠形态都不应呈现（field 残留条目落在非围栏
    // 起点位置，两个消费点均以当前围栏起点查询，天然查不中）
    expect(itemsOf(state.field(codeCardDecorations))).toHaveLength(0)
  })

  it('折叠 chevron：toDOM 常驻按钮、收起态类与 aria', () => {
    const expanded = new CodeCardHeaderWidget('JavaScript', 'javascript', false)
    const collapsed = new CodeCardHeaderWidget('JavaScript', 'javascript', false, true)
    expect(expanded.eq(collapsed)).toBe(false)
    const dom = collapsed.toDOM()
    const chevron = dom.querySelector(`button.${CODE_CARD_CLASS_NAMES.fold}`)!
    expect(chevron).not.toBeNull()
    expect(chevron.classList.contains(CODE_CARD_CLASS_NAMES.foldCollapsed)).toBe(true)
    const expandedDom = expanded.toDOM()
    expect(expandedDom.querySelector(`.${CODE_CARD_CLASS_NAMES.fold}`)).not.toBeNull()
    expect(expandedDom.querySelector(`.${CODE_CARD_CLASS_NAMES.fold}`)!.classList.contains(CODE_CARD_CLASS_NAMES.foldCollapsed)).toBe(false)
  })
})

describe('渲染型围栏（mermaid）接入卡片', () => {
  const M_DOC = ['intro', '', '```mermaid', 'graph TD', 'A-->B', '```', '', 'outro'].join('\n')
  const M_FENCE_FROM = M_DOC.indexOf('```mermaid')
  const M_OPEN_LINE = 3 // ```mermaid
  const M_CLOSE_LINE = 6 // ```
  const M_BODY_FROM = M_DOC.indexOf('graph TD')

  it('编辑态（光标在块内）→ 卡片外壳：Mermaid 标签、行类、行号；围栏行不清空且无语法高亮', () => {
    const items = decos(M_DOC, M_BODY_FROM)
    const header = items.find((i) => i.block && i.widget)
    expect(header, '应有头部横带').toBeDefined()
    expect(header!.from).toBe(M_FENCE_FROM)
    expect(header!.widget!.label).toBe('Mermaid')
    expect(header!.widget!.languageId).toBe(null)
    // 编辑态围栏行显形（不清空）
    expect(items.filter((i) => i.hide)).toHaveLength(0)
    // 行类覆盖围栏内全部 4 行
    const lineItems = items.filter((i) => typeof i.cls === 'string' && i.cls.includes(CODE_CARD_CLASS_NAMES.line))
    expect(lineItems).toHaveLength(4)
    // 行号 2 个（内容行，围栏行不占号）
    const lns = items.filter((i) => i.ln)
    expect(lns.map((i) => i.ln!.value)).toEqual([1, 2])
    // mermaid 无语法高亮引擎：零 tok-* mark
    expect(items.filter((i) => i.cls?.includes('tok-'))).toHaveLength(0)
  })

  it('呈现态（光标在块外）→ 卡片零发射（SVG 专属管线接管）', () => {
    expect(decos(M_DOC, 0)).toHaveLength(0)
  })

  it('呈现态折叠 → 整块收起 + 头部收起态（卡片接管，SVG 让位）', () => {
    const { items } = decosFolded(M_DOC, 0, M_FENCE_FROM)
    const header = items.find((i) => i.block && i.widget)
    expect(header?.widget?.folded).toBe(true)
    const hides = items.filter((i) => i.hide)
    expect(hides).toHaveLength(1)
    const open = lineOf(M_DOC, M_OPEN_LINE)
    const close = lineOf(M_DOC, M_CLOSE_LINE)
    expect(hides[0]).toMatchObject({ from: open.from, to: Math.min(close.to + 1, M_DOC.length) })
    // 收起态无复制按钮（规格与普通块一致）
    expect(header!.widget!.copy).toBe(false)
  })

  it('编辑态折叠 → 临时展开（外壳与行结构发射、无整块收起）', () => {
    const { items } = decosFolded(M_DOC, M_BODY_FROM, M_FENCE_FROM)
    const header = items.find((i) => i.block && i.widget)
    expect(header?.widget?.folded).toBe(false)
    expect(items.filter((i) => i.hide)).toHaveLength(0)
    expect(items.filter((i) => typeof i.cls === 'string' && i.cls.includes(CODE_CARD_CLASS_NAMES.line))).toHaveLength(4)
  })

  it('卡片总开关关闭 → 折叠集清空（渲染型围栏呈现态不残留「SVG 与收起同时缺席」的空白）', () => {
    const compartment = new Compartment()
    let state = EditorState.create({
      doc: M_DOC,
      extensions: [
        liveDecorationsField, mermaidFencesField,
        compartment.of(codeCardConfigFacet.of({ card: true, lineNumbers: true, copyButton: true, highlight: true })),
        codeCardFoldField, codeCardDecorations,
      ],
      selection: EditorSelection.single(0),
    })
    state = state.update({ effects: codeCardFoldToggle.of(M_FENCE_FROM) }).state
    expect(state.field(codeCardFoldField).size).toBe(1)
    state = state.update({
      effects: compartment.reconfigure(codeCardConfigFacet.of({ card: false, lineNumbers: true, copyButton: true, highlight: true })),
    }).state
    expect(state.field(codeCardFoldField).size).toBe(0)
  })
})

describe('语法高亮 mark（#83）', () => {
  it('Diff 引用内跨界 Tab 的余列仍属于代码，增删标记与词法区间按原文定位', () => {
    for (const info of ['diff', 'cpp & diff']) {
      const text = ['>   ~~~' + info, '>\t-int x = 127;', '> \t+int x = 256;', '>\t +int y = 512;', '>   ~~~'].join('\n')
      const items = decos(text, 0, { card: false })
      expect(items.filter(i => i.cls?.includes('vsidian-code-diff-')).map(i => i.from))
        .toEqual([text.indexOf('>\t-'), text.indexOf('> \t+')])
      const spans = items.filter(i => i.cls?.match(/tok-(number|inserted|deleted)/))
      expect(spans.map(i => text.slice(i.from, i.to))).toEqual(info === 'diff'
        ? ['-int x = 127;', '+int x = 256;'] : ['127', '256', '512'])
    }
  })

  it.each(['  ', '>   ', '  >   '])('Diff 只抵消开围栏缩进，保留代码空白和原文位置：%j', prefix => {
    for (const info of ['diff', 'cpp & diff']) {
      const lines = ['~~~' + info, '-int x = 1;', '+int x = 2;', ' +ordinary', '~~~']
      const text = lines.map(line => prefix + line).join('\n')
      const items = decos(text, 0)
      expect(items.filter(i => i.cls?.includes('vsidian-code-diff-')).map(i => i.from))
        .toEqual([text.indexOf(prefix + '-int'), text.indexOf(prefix + '+int')])
      const token = info === 'diff' ? 'tok-inserted' : 'tok-number'
      expect(items.filter(i => i.cls?.includes(token)).map(i => text.slice(i.from, i.to)))
        .toEqual(info === 'diff' ? ['+int x = 2;'] : ['1', '2'])
    }
  })

  it('引用内组合 Diff 将底色挂在原文行首、词法挂在标记后，卡片开关不影响高亮', () => {
    const text = ['> ```diff & js', '> -const x = 1', '> +const x = 2', '>  +ordinary', '> ```'].join('\n')
    for (const card of [true, false]) {
      const items = decos(text, text.indexOf('const'), { card })
      expect(items.filter(i => i.cls?.includes('vsidian-code-diff-')).map(i => i.from))
        .toEqual([text.indexOf('> -'), text.indexOf('> +')])
      expect(items.filter(i => i.cls?.includes('tok-keyword')).map(i => text.slice(i.from, i.to)))
        .toEqual(['const', 'const'])
    }
    expect(decos(text, 0, { highlight: false }).some(i => i.cls?.includes('vsidian-code-diff-'))).toBe(false)
  })

  it('呈现态：代码内容携带 tok-* mark，且区间不越过围栏', () => {
    const items = decos(DOC, 0)
    const toks = items.filter((i) => typeof i.cls === 'string' && i.cls.includes('tok-'))
    expect(toks.length).toBeGreaterThan(0)
    expect(toks.some((i) => i.cls!.includes('tok-keyword'))).toBe(true)
    const open = lineOf(DOC, OPEN_LINE)
    const close = lineOf(DOC, CLOSE_LINE)
    for (const t of toks) {
      expect(t.from).toBeGreaterThan(open.to)
      expect(t.to).toBeLessThanOrEqual(close.from)
    }
  })

  it('mark 不跨行（多行 token 逐行切段）', () => {
    const text = '```js\n/* one\ntwo */ let x = 1\n```'
    const items = decos(text, 0)
    const toks = items.filter((i) => typeof i.cls === 'string' && i.cls.includes('tok-comment'))
    expect(toks.length).toBeGreaterThanOrEqual(2)
    for (const t of toks) {
      const line = text.slice(t.from, t.to)
      expect(line.includes('\n')).toBe(false)
    }
  })

  it('编辑态保持高亮（两态一致）', () => {
    const toks = decos(DOC, FENCE_FROM + 4).filter((i) => i.cls?.includes('tok-'))
    expect(toks.length).toBeGreaterThan(0)
  })

  it('未识别语言与 text 不着色（卡片与行号仍在）', () => {
    const zzz = '```zzz\nsome code\n```'
    expect(decos(zzz, 0).filter((i) => i.cls?.includes('tok-'))).toHaveLength(0)
    const plain = '```\nsome code\n```'
    expect(decos(plain, 0).filter((i) => i.cls?.includes('tok-'))).toHaveLength(0)
    expect(decos(plain, 0).find((i) => i.widget)).toBeDefined()
  })

  it('高亮独立于卡片：card=false + highlight=true → 仅 tok mark（无头部/行类）', () => {
    const items = decos(DOC, 0, { card: false })
    expect(items.find((i) => i.block && i.widget)).toBeUndefined()
    expect(items.filter((i) => i.cls?.includes(CODE_CARD_CLASS_NAMES.line))).toHaveLength(0)
    expect(items.filter((i) => i.cls?.includes('tok-')).length).toBeGreaterThan(0)
    // 无围栏清空（朴素源码形态）
    expect(items.filter((i) => i.hide)).toHaveLength(0)
  })

  it('card=false + highlight=false → 无装饰', () => {
    expect(decos(DOC, 0, { card: false, highlight: false })).toHaveLength(0)
  })

  it('高亮开关关闭 → 无 tok mark，卡片其余装饰保留', () => {
    const items = decos(DOC, 0, { highlight: false })
    expect(items.filter((i) => i.cls?.includes('tok-'))).toHaveLength(0)
    expect(items.find((i) => i.block && i.widget)).toBeDefined()
    expect(items.filter((i) => i.cls?.includes(CODE_CARD_CLASS_NAMES.line))).toHaveLength(5)
  })

  it('折叠块不着色（整块不可见）', () => {
    const { items } = decosFolded(DOC, 0, FENCE_FROM)
    expect(items.filter((i) => i.cls?.includes('tok-'))).toHaveLength(0)
  })
})

// #675（T07）：引用内代码卡的 token 逐行前缀感知映射。断言口径是行为级
// 对位——每个 tok mark 覆盖的**原文片段**必须与该 token 的应然文本一致
// （直加映射 openLine.to + 1 + tokenOffset 的错位形态：token 右移每行
// 前缀长、且逐行累积——探针报告 §4.2 实证）。期望值来自已知正确的
// token 文本（keyword='const'、number='1'/'2'），非实现回算。
describe('引用内代码卡 token 逐行前缀映射（#675 T07）', () => {
  /** tok mark → { cls, text }（text = mark 区间覆盖的原文片段） */
  const tokenSlices = (text: string): Array<{ cls: string; text: string }> =>
    decos(text, 0)
      .filter((i) => typeof i.cls === 'string' && i.cls.includes('tok-'))
      .map((i) => ({ cls: i.cls!, text: text.slice(i.from, i.to) }))

  it('一层 `> ` 前缀：两行的 keyword/number 都对准原文（不右移、不累积）', () => {
    const doc = ['> [!note] t', '> ```js', '> const a = 1', '> const bb = 2', '> ```'].join('\n')
    const toks = tokenSlices(doc)
    const keywords = toks.filter((t) => t.cls.includes('tok-keyword'))
    expect(keywords.map((t) => t.text)).toEqual(['const', 'const'])
    const numbers = toks.filter((t) => t.cls.includes('tok-number'))
    expect(numbers.map((t) => t.text).sort()).toEqual(['1', '2'])
  })

  it('不定长前缀：`> > `（两层）与 `>`（无空格）各自对位', () => {
    const nested = ['> > ```js', '> > const a = 1', '> > ```'].join('\n')
    const toksN = tokenSlices(nested)
    expect(toksN.filter((t) => t.cls.includes('tok-keyword')).map((t) => t.text)).toEqual(['const'])
    expect(toksN.filter((t) => t.cls.includes('tok-number')).map((t) => t.text)).toEqual(['1'])

    const tight = '>```js\n>const a = 1\n>```'
    const toksT = tokenSlices(tight)
    expect(toksT.filter((t) => t.cls.includes('tok-keyword')).map((t) => t.text)).toEqual(['const'])
    expect(toksT.filter((t) => t.cls.includes('tok-number')).map((t) => t.text)).toEqual(['1'])
  })

  it('内容行首缩进折算：剥前缀后仍有缩进时 token 对准缩进后的正文', () => {
    // 缩进属于 code 内容（FenceSpan.code 保留），lineMap.prefixLen 只含
    // 引用前缀——token 应越过 `>   ` 落到 const
    const doc = ['> ```js', '>   const a = 1', '> ```'].join('\n')
    const toks = tokenSlices(doc)
    expect(toks.filter((t) => t.cls.includes('tok-keyword')).map((t) => t.text)).toEqual(['const'])
    expect(toks.filter((t) => t.cls.includes('tok-number')).map((t) => t.text)).toEqual(['1'])
  })

  it('顶层围栏对照：既有直加语义不回归（每行 token 仍对准原文）', () => {
    const doc = ['```js', 'const a = 1', 'const bb = 2', '```'].join('\n')
    const toks = tokenSlices(doc)
    expect(toks.filter((t) => t.cls.includes('tok-keyword')).map((t) => t.text)).toEqual(['const', 'const'])
    expect(toks.filter((t) => t.cls.includes('tok-number')).map((t) => t.text).sort()).toEqual(['1', '2'])
  })

  it('引用内空内容行不产生错位段（空行后的行 token 仍对准）', () => {
    // code 含空行（''）：lineMap 有零长段，折算不得落到空段或后移
    const doc = ['> ```js', '> const a = 1', '>', '> const bb = 2', '> ```'].join('\n')
    const toks = tokenSlices(doc)
    expect(toks.filter((t) => t.cls.includes('tok-keyword')).map((t) => t.text)).toEqual(['const', 'const'])
    expect(toks.filter((t) => t.cls.includes('tok-number')).map((t) => t.text).sort()).toEqual(['1', '2'])
  })
})

describe('Markdown 围栏语义缩进', () => {
  it('朴素围栏查询只取视口相交块，非可视代码不读入解析', () => {
    const text = ['- ```md', '  first fence', '  ```', '',
      ...Array.from({ length: 200 }, (_, i) => `paragraph ${i}\n`),
      '- ```md', '  last fence', '  ```'].join('\n')
    const doc = Text.of(text.split('\n'))
    const tree = markdownTreeParser.parse(text)
    const slice = vi.spyOn(doc, 'sliceString')
    const from = text.indexOf('last fence')
    try {
      const plans = visibleMarkdownFences(doc, tree, [{ from, to: from + 1 }], 0, 4096, () => true)
      expect(plans.map(({ code }) => code)).toEqual(['last fence'])
      expect(slice.mock.calls.every(([start]) => start > text.indexOf('first fence'))).toBe(true)
    } finally {
      slice.mockRestore()
    }
  })

  it.each([
    { lines: ['> ```md', ...Array(4200).fill('> fenced content'), '> ```'], result: 0 },
    { lines: ['- Parent', '', ...Array.from({ length: 4200 }, (_, i) => `  paragraph ${i}\n`),
      '  ```md', '  fenced content', '  ```'], result: 1 },
  ])('围栏元数据读取不遍历正文或父列表的子块', ({ lines, result }) => {
    const source = lines.join('\n')
    const doc = Text.of(lines.flatMap((line) => line.split('\n')))
    const tree = markdownTreeParser.parse(source)
    const from = source.lastIndexOf('fenced content')
    const spy = vi.spyOn(TreeCursor.prototype, 'nextSibling')
    try {
      expect(visibleMarkdownFences(doc, tree, [{ from, to: from + 1 }], 0, 4096, () => true)).toHaveLength(result)
      expect(spy.mock.calls.length).toBeLessThan(100)
    } finally {
      spy.mockRestore()
    }
  })

  it('视口仍在同一围栏内时复用规范化结果，不重读代码体', () => {
    const source = ['> ```md', '> first row', '> second row', '> ```'].join('\n')
    const doc = Text.of(source.split('\n'))
    const tree = markdownTreeParser.parse(source)
    const start = source.indexOf('first row')
    const end = source.indexOf('second row') + 1
    expect(visibleMarkdownFences(doc, tree, [{ from: start, to: end }], 0, 4096, () => true)[0]?.code)
      .toBe('first row\nsecond row')
    const slice = vi.spyOn(doc, 'sliceString')
    try {
      expect(visibleMarkdownFences(doc, tree, [{ from: end - 1, to: end }], 0, 4096, () => true)[0]?.code)
        .toBe('first row\nsecond row')
      expect(slice.mock.calls.every(([from, to]) => (to ?? doc.length) - from <= 2)).toBe(true)
    } finally {
      slice.mockRestore()
    }
  })

  it('围栏外的编辑不重新解析未变化的规范化输入', () => {
    const source = ['Intro', '', '> ```md', '> - **unchanged fence**', '> ```'].join('\n')
    const edited = source.replace('Intro', 'Edited outside the fence')
    const project = (text: string) => {
      const doc = Text.of(text.split('\n'))
      const from = text.indexOf('unchanged fence')
      return visibleMarkdownFences(doc, markdownTreeParser.parse(text), [{ from, to: from + 1 }], 0, 4096, () => true)[0]
    }
    expect(project(source)?.code).toBe('- **unchanged fence**')
    const parse = vi.spyOn(MarkdownIt.prototype, 'parse')
    try {
      const plan = project(edited)
      expect(plan?.code).toBe('- **unchanged fence**')
      expect(plan?.start).toBe(edited.indexOf('> - **'))
      expect(parse).not.toHaveBeenCalled()
    } finally {
      parse.mockRestore()
    }
  })

  function bareMarkdownPaint(source: string, selector: string, highlight = true): string[] {
    const view = new EditorView({
      doc: source, parent: document.body,
      extensions: [liveDecorationsField, mermaidFencesField, liveCodeCard,
        codeCardConfigFacet.of({ card: false, lineNumbers: false, copyButton: false, highlight })],
    })
    try {
      return [...view.contentDOM.querySelectorAll(selector)].map((el) => el.textContent!.trim())
    } finally {
      view.destroy()
    }
  }

  it('按开围栏缩进解析标题与 Tab，并把着色和复制保留在原文坐标', () => {
    const raw = '    # Heading after spaces\n\t## Heading after tab\n\n      # Literal code'
    const source = ['正文', '', '  ```md', raw, '  ```'].join('\n')
    const copy = vi.fn()
    const view = new EditorView({ doc: source, parent: document.body, extensions: [
      liveDecorationsField, mermaidFencesField, liveCodeCard,
      codeCardConfigFacet.of({ card: true, lineNumbers: true, copyButton: true, highlight: true }),
      EditorView.updateListener.of(update => {
        for (const tr of update.transactions) {
          for (const effect of tr.effects) if (effect.is(codeCardCopyRequest)) copy(effect.value)
        }
      }),
    ] })
    try {
      const headings = [...view.contentDOM.querySelectorAll('[class*="tok-md-heading-"]')]
        .map(el => el.textContent!.trim())
      expect(headings).toEqual(['Heading after spaces', 'Heading after tab'])
      view.dom.querySelector<HTMLButtonElement>(`.${CODE_CARD_CLASS_NAMES.copy}`)!.click()
      expect(copy).toHaveBeenCalledExactlyOnceWith(raw)
    } finally {
      view.destroy()
    }
  })

  it.each([
    ['- ```md', '  > **inside**', '  continued', '  ```'],
    ['100. Parent', '', '     ```markdown', '     > **inside**', '     continued', '     ```'],
    ['> - ```md', '>   > **inside**', '>   continued', '>   ```'],
  ])('列表中的合法围栏 %j 也应着色，外层标记不参与解析', (...lines) => {
    const source = ['正文', '', ...lines].join('\n')
    expect(bareMarkdownPaint(source, '.tok-md-strong')).toEqual(['inside'])
    // Live hides structural quote marks outside the edited line; the inner
    // Markdown delimiter stays visible in the code sample.
    expect(bareMarkdownPaint(source, '.vsidian-md-code-quote-line').map((line) => line.replace(/^>\s+(?=>)/, '')))
      .toEqual(['> **inside**', 'continued'])
    expect(bareMarkdownPaint(source, '.tok-md-strong', false)).toEqual([])
  })

  it.each([
    { name: '双空格', lines: ['10.  ', '    ```md', '    > **Marked**', '    lazy tail', '    ```'] },
    { name: '引用内 Tab', lines: ['> 1.\t', '>     ```md', '>     > **Marked**', '>     lazy tail', '>     ```'] },
  ])('空列表项后的围栏保留浅渲染（$name）', ({ lines }) => {
    const source = lines.join('\n')
    expect(bareMarkdownPaint(source, '.tok-md-strong')).toEqual(['Marked'])
    expect(bareMarkdownPaint(source, '.vsidian-md-code-quote-line')).toHaveLength(2)
  })

  it.each([
    { name: 'EOF', lines: ['```md', '> **Marked**', 'lazy tail'], end: 3 },
    { name: 'EOF 换行', lines: ['```md', '> **Marked**', 'lazy tail', ''], end: 3 },
    { name: 'EOF 空白', lines: ['```md', '> **Marked**', 'lazy tail', ' \t'], end: 3 },
    { name: '引用末行为空', lines: ['> ```md', '> > **Marked**', '> lazy tail', '>', '', '**Outside**'], end: 4 },
    { name: '列表容器结束', lines: ['- ```md', '  > **Marked**', '  lazy tail', '', '**Outside**'], end: 4 },
  ])('隐式结束的围栏不吞最后一行或外层正文（$name）', ({ lines, end }) => {
    const source = lines.join('\n')
    const doc = Text.of(lines)
    const tree = markdownTreeParser.parse(source)
    const project = (limit: number) => visibleMarkdownFences(doc, tree, [{ from: 0, to: doc.length }], 0, limit, () => true)
    expect(project(end - 2)).toEqual([])
    expect(project(end - 1)).toEqual([{
      start: doc.line(2).from,
      raw: lines.slice(1, end).join('\n'),
      code: '> **Marked**\nlazy tail' + (end === 4 ? '\n' : ''),
    }])
    expect(bareMarkdownPaint(source, '.tok-md-strong')).toEqual(['Marked'])
    expect(bareMarkdownPaint(source, '.vsidian-md-code-quote-line')).toHaveLength(2)
  })

  it.each([
    { lines: ['- ```md', '\t  # Literal code', '  ```'], headings: [] },
    { lines: ['- Parent', '', '     ```md', '\t# First heading', '', '       # Second heading', '     ```'],
      headings: ['First heading', 'Second heading'] },
  ])('列表边界被 Tab 跨过时仍与阅读解析一致', ({ lines, headings }) => {
    const source = ['正文', '', ...lines].join('\n')
    expect(bareMarkdownPaint(source, '.tok-md-heading-1')).toEqual(headings)
  })

  it('普通引用内的围栏也按物理 Tab 列去缩进', () => {
    const source = ['正文', '', '>   ```md', '> \t  ## Quoted tab heading', '>   ```'].join('\n')
    expect(bareMarkdownPaint(source, '.tok-md-heading-2')).toEqual(['Quoted tab heading'])
  })

  it('引用 Tab 使列表在两种解析器中归属不同时，仍沿用阅读的围栏语义', () => {
    const source = ['正文', '', '>\t- List text', '>', '>\t  ```md', '>\t    # Heading after quoted list',
      '>\t  ```', '', '结尾'].join('\n')
    expect(bareMarkdownPaint(source, '.tok-md-heading-1')).toEqual(['Heading after quoted list'])
  })
})

describe('头部装饰缓存有界（LRU，照 mermaidWidgetDeco 形态）', () => {
  it('同 key 复用装饰实例（RangeSet.eq 前提）', () => {
    const a = headerDeco('JavaScript', 'javascript', true, false)
    expect(headerDeco('JavaScript', 'javascript', true, false)).toBe(a)
  })

  it('缓存条目 ≤ CODE_HEADER_DECO_CACHE_LIMIT：超出后最旧被逐出', () => {
    const first = headerDeco('evict-first', null, true, false)
    // 未识别语言的 info string 可任意变化。
    for (let i = 0; i < CODE_HEADER_DECO_CACHE_LIMIT + 8; i++) {
      headerDeco(`evict-${i}`, null, true, false)
    }
    expect(codeHeaderDecoCacheSize()).toBeLessThanOrEqual(CODE_HEADER_DECO_CACHE_LIMIT)
    // 最旧条目被逐出：重建产出新实例（ Decoration.widget 每次新建对象）
    expect(headerDeco('evict-first', null, true, false)).not.toBe(first)
    // 最近插入的仍在缓存（命中复用）
    const lastKey = `evict-${CODE_HEADER_DECO_CACHE_LIMIT + 7}`
    const last = headerDeco(lastKey, null, true, false)
    expect(headerDeco(lastKey, null, true, false)).toBe(last)
  })

  it('命中刷新 LRU 位置：刚访问的条目不被后续插入逐出', () => {
    const anchor = headerDeco('lru-anchor', null, true, false)
    // 比 anchor 晚插入的键（FIFO 语义下 anchor 会先于它被逐出）
    headerDeco('lru-after-anchor', null, true, false)
    // 命中 anchor → 移至最新端
    expect(headerDeco('lru-anchor', null, true, false)).toBe(anchor)
    // 再插入 LIMIT-1 个新键：总逐出数 = 旧容量-1，FIFO 语义下 anchor 会先于
    // lru-after-anchor 被逐出；LRU 刷新后 anchor 是旧条目中最新的，得以保留
    for (let i = 0; i < CODE_HEADER_DECO_CACHE_LIMIT - 1; i++) {
      headerDeco(`lru-fresh-${i}`, null, true, false)
    }
    expect(headerDeco('lru-anchor', null, true, false)).toBe(anchor)
  })
})

describe('复制按钮 ✓ 反馈（#81）', () => {
  it('连点不截短：第二次点击重置复原定时器（1200ms 内 ✓ 类仍在）', () => {
    vi.useFakeTimers()
    try {
      const btn = buildCopyButton('let a', () => {})
      btn.click()
      expect(btn.classList.contains(CODE_CARD_CLASS_NAMES.copyDone)).toBe(true)
      vi.advanceTimersByTime(1000)
      // 第二次点击：旧实现的第一个定时器仍会在 1200ms 处提前复原第二次的 ✓
      btn.click()
      expect(btn.classList.contains(CODE_CARD_CLASS_NAMES.copyDone)).toBe(true)
      vi.advanceTimersByTime(1000)
      expect(btn.classList.contains(CODE_CARD_CLASS_NAMES.copyDone)).toBe(true)
      vi.advanceTimersByTime(200)
      expect(btn.classList.contains(CODE_CARD_CLASS_NAMES.copyDone)).toBe(false)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('头部 widget 形态', () => {
  it('eq 按标签、语言、复制与折叠形态比较；toDOM 保持头部结构与复制按钮', () => {
    const w = new CodeCardHeaderWidget('JavaScript', 'javascript', true)
    expect(w.eq(new CodeCardHeaderWidget('JavaScript', 'javascript', true))).toBe(true)
    expect(w.eq(new CodeCardHeaderWidget('JavaScript', 'javascript', false))).toBe(false)
    expect(w.eq(new CodeCardHeaderWidget('JavaScript', 'javascript', true, true))).toBe(false)
    expect(w.eq(new CodeCardHeaderWidget('Python', 'python', true))).toBe(false)
    const dom = w.toDOM()
    // 2026-10-30 偏移修复：widget 根是挂载层（块顶间距由其 padding 承担，
    // margin 折叠出行盒不进 CM6 高度记账），横带本体是挂载层直接子层
    expect(dom.className).toBe(CODE_CARD_CLASS_NAMES.headerMount)
    const band = dom.querySelector(`:scope > .${CODE_CARD_CLASS_NAMES.header}`)
    expect(band, '挂载层内应有横带本体').not.toBeNull()
    const label = dom.querySelector(`.${CODE_CARD_CLASS_NAMES.headerLabel}`)!
    // #83 语言徽标在标签内（'JS' + 显示名文本节点）
    expect(label.querySelector(`.${CODE_CARD_CLASS_NAMES.headerIcon}`)?.textContent).toBe('JS')
    expect(label.textContent).toContain('JavaScript')
    expect(dom.querySelector(`.${CODE_CARD_CLASS_NAMES.headerActions}`)).not.toBeNull()
    const btn = dom.querySelector(`button.${CODE_CARD_CLASS_NAMES.copy}`)!
    expect(btn).not.toBeNull()
    expect(btn.getAttribute('aria-label')).toBe(zhCn['codeblock.copy'])
    // copy=false 时按钮不渲染
    const noCopy = new CodeCardHeaderWidget('JavaScript', 'javascript', false).toDOM()
    expect(noCopy.querySelector(`.${CODE_CARD_CLASS_NAMES.copy}`)).toBeNull()
  })

  it('纯数据构建可脱离 StateField 直驱（供对拍与阅读侧复用）', () => {
    const state = EditorState.create({
      doc: DOC,
      extensions: [liveDecorationsField, mermaidFencesField],
      selection: EditorSelection.single(0),
    })
    const ranges = buildCodeCardDecorations(
      state.doc,
      state.selection,
      state.field(liveDecorationsField).fm,
      state.field(mermaidFencesField).spans,
    )
    expect(ranges.length).toBeGreaterThan(0)
  })
})

describe('头部按钮区与热区（#190）', () => {
  it('按钮区顺序 [复制] [折叠]：折叠钮固定最右（收起/展开位置恒定，不挪鼠标可连续开合）', () => {
    const dom = new CodeCardHeaderWidget('JavaScript', 'javascript', true).toDOM()
    const actions = dom.querySelector(`.${CODE_CARD_CLASS_NAMES.headerActions}`)!
    const kids = [...actions.children]
    expect(kids[0]!.classList.contains(CODE_CARD_CLASS_NAMES.copy)).toBe(true)
    expect(kids[kids.length - 1]!.classList.contains(CODE_CARD_CLASS_NAMES.fold)).toBe(true)
    expect(kids).toHaveLength(2)
  })

  it('收起态（copy=false）仅渲染折叠钮且仍在最右', () => {
    const dom = new CodeCardHeaderWidget('JavaScript', 'javascript', false, true).toDOM()
    const actions = dom.querySelector(`.${CODE_CARD_CLASS_NAMES.headerActions}`)!
    expect(actions.children).toHaveLength(1)
    expect(actions.children[0]!.classList.contains(CODE_CARD_CLASS_NAMES.fold)).toBe(true)
  })

  it('头部热区：对 header 根 dispatch click 不抛错（折叠派发真实链路交浏览器测试）', () => {
    const dom = new CodeCardHeaderWidget('JavaScript', 'javascript', true).toDOM()
    expect(() => {
      dom.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      dom.querySelector(`.${CODE_CARD_CLASS_NAMES.headerLabel}`)!
        .dispatchEvent(new MouseEvent('click', { bubbles: true }))
    }).not.toThrow()
  })

  it('按钮事件不冒泡到头部热区：click/mousedown 在按钮内被 stopPropagation（折叠仅由按钮自身触发一次）', () => {
    const dom = new CodeCardHeaderWidget('JavaScript', 'javascript', true).toDOM()
    const clicks = vi.fn()
    const mousedowns = vi.fn()
    dom.addEventListener('click', clicks)
    dom.addEventListener('mousedown', mousedowns)
    dom.querySelector(`button.${CODE_CARD_CLASS_NAMES.fold}`)!
      .dispatchEvent(new MouseEvent('click', { bubbles: true }))
    dom.querySelector(`button.${CODE_CARD_CLASS_NAMES.fold}`)!
      .dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    dom.querySelector(`button.${CODE_CARD_CLASS_NAMES.copy}`)!
      .dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(clicks).not.toHaveBeenCalled()
    expect(mousedowns).not.toHaveBeenCalled()
  })
})

describe('ready-language Live headers and marks (#389)', () => {
  it.each([...READY_CODE_LANGUAGE_FIXTURES, ...DIALECT_CODE_FIXTURES, ...SPECIAL_CODE_LANGUAGE_FIXTURES])('$id shows its own badge, label and lexical marks', (fixture) => {
    const text = `intro\n\n\`\`\`${fixture.aliases.at(-1)} title=sample\n${fixture.code}\n\`\`\``
    const items = decos(text, 0)
    const widget = items.find((i) => i.widget)?.widget
    expect(widget?.label).toBe(fixture.label)
    expect(widget?.languageId).toBe(fixture.id)
    const header = widget!.toDOM()
    expect(header.querySelector(`.${CODE_CARD_CLASS_NAMES.headerIcon}`)?.textContent).toBe(fixture.badge)
    for (const [word, cls] of fixture.tokens) {
      expect(items.some((item) => text.slice(item.from, item.to) === word && item.cls?.split(' ').includes(cls)), `${fixture.id}: ${word}`).toBe(true)
    }
  })
})

describe('dialect Live complete-fence budget (#391)', () => {
  it.each(['jsonc', 'json5', 'postgresql'])('%s uses the 4096/4097 guard without changing card or raw text', (language) => {
    for (const count of [4096, 4097]) {
      const code = ['/* live budget', ...Array.from({ length: count - 2 }, (_, i) => `live dialect ${i}`), '*/'].join('\n')
      const source = `intro\n\n\`\`\`${language}\n${code}\n\`\`\``
      const items = decos(source, 0)
      expect(items.some((item) => item.cls?.includes('tok-comment'))).toBe(count === 4096)
      expect(items.find((item) => item.widget)?.widget?.languageId).toBe(language)
    }
  })
})

describe('special-language Live continuity (#390)', () => {
  it.each(SPECIAL_CONTEXT_FIXTURES)('$id retains its complete-fence context beyond line 60', (fixture) => {
    const code = [fixture.first, ...Array.from({ length: 75 }, (_, i) => fixture.body(i)), fixture.last].join('\n')
    const source = `intro\n\n\`\`\`${fixture.id}\n${code}\n\`\`\``
    const position = source.indexOf(fixture.marker)
    const items = decos(source, 0)
    expect(items.some((item) => item.from <= position && item.to >= position + fixture.word.length && item.cls?.split(' ').includes(fixture.cls))).toBe(true)
  })
})

describe('列表缩进代码块卡片（左缩进、容器空白隐藏与深层列表识别）', () => {
  const LIST_L1 = [
    '- **已敏化**：例如：',
    '',
    '  ```verilog',
    '  always @(*) begin',
    "    y = 1'b0;",
    '  end',
    '  ```',
  ].join('\n')

  const LIST_L2 = [
    '- 外层',
    '  - 内层：',
    '',
    '    ```verilog',
    '    always @(*) begin',
    "      y = 1'b0;",
    '    end',
    '    ```',
  ].join('\n')

  const LIST_ORDERED = [
    '10. 有序项：',
    '',
    '    ```js',
    '    const value = 42;',
    '    ```',
  ].join('\n')

  it('一级列表 2 空格缩进围栏：卡片与头部携带偏移变量、隐藏前导列表空白、高亮对准且复制剥离列表缩进', () => {
    const items = decos(LIST_L1, 0)
    const header = items.find((i) => i.block && i.widget)
    expect(header).toBeDefined()
    expect(header!.widget!.label).toBe('Verilog')
    const headerDom = header!.widget!.toDOM()
    expect(headerDom.style.getPropertyValue('--vsidian-code-card-offset')).toBe('1.2em')

    const cardLines = items.filter((i) => i.cls?.includes(CODE_CARD_CLASS_NAMES.line))
    expect(cardLines).toHaveLength(5)
    for (const row of cardLines) {
      expect(row.attrs?.['style']).toContain('--vsidian-code-card-offset: 1.2em')
    }

    // 呈现态：两条围栏行整行隐藏，三条代码行各自隐藏前导 2 空格列表缩进
    const hides = items.filter((i) => i.hide)
    const open = lineOf(LIST_L1, 3)
    const body1 = lineOf(LIST_L1, 4)
    const body2 = lineOf(LIST_L1, 5)
    const body3 = lineOf(LIST_L1, 6)
    const close = lineOf(LIST_L1, 7)
    expect(hides).toEqual([
      expect.objectContaining({ from: open.from, to: open.to }),
      expect.objectContaining({ from: body1.from, to: body1.from + 2 }),
      expect.objectContaining({ from: body2.from, to: body2.from + 2 }),
      expect.objectContaining({ from: body3.from, to: body3.from + 2 }),
      expect.objectContaining({ from: close.from, to: close.to }),
    ])

    // 语法高亮精准落在关键词位置（不被列表前导缩进偏移）
    const alwaysAt = LIST_L1.indexOf('always')
    const endAt = LIST_L1.indexOf('end')
    expect(items.some((i) => i.from === alwaysAt && i.to === alwaysAt + 'always'.length && i.cls?.includes('tok-keyword'))).toBe(true)
    expect(items.some((i) => i.from === endAt && i.to === endAt + 'end'.length && i.cls?.includes('tok-keyword'))).toBe(true)

    // 编辑态：光标落入代码行内部，开闭围栏行显形但同样隐藏前导 2 空格，代码行前导 2 空格保持隐藏
    const editingItems = decos(LIST_L1, alwaysAt + 2)
    expect(editingItems.filter((i) => i.hide)).toEqual([
      expect.objectContaining({ from: open.from, to: open.from + 2 }),
      expect.objectContaining({ from: body1.from, to: body1.from + 2 }),
      expect.objectContaining({ from: body2.from, to: body2.from + 2 }),
      expect.objectContaining({ from: body3.from, to: body3.from + 2 }),
      expect.objectContaining({ from: close.from, to: close.from + 2 }),
    ])

    // 复制按钮产出剥离列表缩进的纯净代码体
    const copy = vi.fn()
    const view = new EditorView({
      doc: LIST_L1,
      parent: document.body,
      extensions: [
        liveDecorationsField,
        mermaidFencesField,
        liveCodeCard,
        codeCardConfigFacet.of({ card: true, lineNumbers: true, copyButton: true, highlight: true }),
        EditorView.updateListener.of((update) => {
          for (const tr of update.transactions) {
            for (const eff of tr.effects) {
              if (eff.is(codeCardCopyRequest)) copy(eff.value)
            }
          }
        }),
      ],
    })
    try {
      view.dom.querySelector<HTMLButtonElement>(`.${CODE_CARD_CLASS_NAMES.copy}`)!.click()
      expect(copy).toHaveBeenCalledExactlyOnceWith("always @(*) begin\n  y = 1'b0;\nend")
    } finally {
      view.destroy()
    }
  })

  it('二级列表与有序列表的 4 空格缩进围栏正常识别为缩进卡片，顶层 4 空格缩进仍排除', () => {
    for (const [doc, label] of [[LIST_L2, 'Verilog'], [LIST_ORDERED, 'JavaScript']] as const) {
      const items = decos(doc, 0)
      const header = items.find((i) => i.block && i.widget)
      expect(header, label).toBeDefined()
      expect(header!.widget!.label).toBe(label)
      expect(header!.widget!.toDOM().style.getPropertyValue('--vsidian-code-card-offset')).toBe('2.4em')
      const cardLines = items.filter((i) => i.cls?.includes(CODE_CARD_CLASS_NAMES.line))
      expect(cardLines.length).toBeGreaterThanOrEqual(3)
      for (const row of cardLines) {
        expect(row.attrs?.['style']).toContain('--vsidian-code-card-offset: 2.4em')
      }
    }
    // 顶层 4 空格仍为缩进代码块，不产出卡片
    expect(decos('    ```verilog\n    always @(*) begin\n    end\n    ```', 0)).toHaveLength(0)
  })

  it('三层列表 6 空格缩进围栏及后续同级子项：正常成卡、缩进 3.6em 且不吞后续列表项', () => {
    const doc = [
      '- 一级',
      '  - 二级',
      '    - 三级：',
      '',
      '      ```verilog',
      '      assign #(2, 5) y = a;',
      '      if (sel) y = a; else #5 y = a;',
      '      ```',
      '',
      '    - 后续同级三级项',
    ].join('\n')
    const items = decos(doc, 0)
    const header = items.find((i) => i.block && i.widget)
    expect(header).toBeDefined()
    expect(header!.widget!.label).toBe('Verilog')
    expect(header!.widget!.toDOM().style.getPropertyValue('--vsidian-code-card-offset')).toBe('3.6em')
    const cardLines = items.filter((i) => i.cls?.includes(CODE_CARD_CLASS_NAMES.line))
    expect(cardLines).toHaveLength(4) // 仅覆盖开围栏 + 2 代码行 + 闭围栏，不吞后续同级项
    const body1 = lineOf(doc, 6)
    expect(items.some((i) => i.hide && i.from === body1.from && i.to === body1.from + 6)).toBe(true)
    const assignAt = doc.indexOf('assign')
    expect(items.some((i) => i.from === assignAt && i.to === assignAt + 6 && i.cls?.includes('tok-keyword'))).toBe(true)
  })

  it('引用内列表缩进围栏：隐藏区间避开 QuoteMark 前缀且高亮精确对齐', () => {
    const doc = [
      '> - 项',
      '>',
      '>   ```js',
      '>   const answer = 1;',
      '>   ```',
    ].join('\n')
    const items = decos(doc, 0)
    const header = items.find((i) => i.block && i.widget)
    expect(header).toBeDefined()
    expect(header!.widget!.toDOM().style.getPropertyValue('--vsidian-code-card-offset')).toBe('1.2em')
    const codeLine = lineOf(doc, 4)
    // `> ` (2 chars) 由 QuoteMark 隐藏；列表缩进 `  ` (2 chars) 从 offset +2 到 +4 隐藏，不重叠
    const bodyHide = items.filter((i) => i.hide && i.from >= codeLine.from && i.to <= codeLine.to)
    expect(bodyHide).toEqual([expect.objectContaining({ from: codeLine.from + 2, to: codeLine.from + 4 })])
    const constAt = doc.indexOf('const')
    expect(items.some((i) => i.from === constAt && i.to === constAt + 5 && i.cls?.includes('tok-keyword'))).toBe(true)
  })

  it('增删列表标记改变围栏归属时，增量维护与全量重建等价', () => {
    const buildState = (doc: string) => EditorState.create({
      doc,
      extensions: [
        liveDecorationsField,
        mermaidFencesField,
        codeCardConfigFacet.of({ card: true, lineNumbers: true, copyButton: true, highlight: true }),
        codeCardFoldField,
        codeCardDecorations,
      ],
      selection: EditorSelection.single(0),
    })
    let state = buildState(LIST_L2)
    expect(state.field(mermaidFencesField).spans).toHaveLength(1)
    // 删除两层标记后变成顶层段落 + 顶层 4 空格缩进代码块 → 不再是围栏
    const stripped = LIST_L2.replace('- 外层\n  - 内层：', '普通段落\n普通行')
    state = state.update({ changes: { from: 0, to: LIST_L2.indexOf('\n\n'), insert: '普通段落\n普通行' } }).state
    expect(state.doc.toString()).toBe(stripped)
    const fullAfterStrip = buildState(stripped)
    expect(state.field(mermaidFencesField).spans).toEqual(fullAfterStrip.field(mermaidFencesField).spans)
    expect(itemsOf(state.field(codeCardDecorations))).toEqual(itemsOf(fullAfterStrip.field(codeCardDecorations)))
    expect(state.field(mermaidFencesField).spans).toHaveLength(0)

    // 再恢复列表结构 → 重新识别为缩进卡片，增量 == 全量
    state = state.update({ changes: { from: 0, to: '普通段落\n普通行'.length, insert: '- 外层\n  - 内层：' } }).state
    const fullRestored = buildState(LIST_L2)
    expect(state.field(mermaidFencesField).spans).toEqual(fullRestored.field(mermaidFencesField).spans)
    expect(itemsOf(state.field(codeCardDecorations))).toEqual(itemsOf(fullRestored.field(codeCardDecorations)))
    expect(state.field(mermaidFencesField).spans).toHaveLength(1)
  })

  it('级联围栏奇偶翻转时，增量重建与全量重建等价且不残留幽灵旧围栏', () => {
    const buildState = (doc: string) => EditorState.create({
      doc,
      extensions: [
        liveDecorationsField,
        mermaidFencesField,
        codeCardConfigFacet.of({ card: true, lineNumbers: true, copyButton: true, highlight: true }),
        codeCardFoldField,
        codeCardDecorations,
      ],
      selection: EditorSelection.single(0),
    })
    const initial = 'X\n\n~~~\nA\n~~~\n\n~~~\nB\n~~~'
    let state = buildState(initial)
    expect(state.field(mermaidFencesField).spans).toHaveLength(2)

    // 将首字符 X 替换为 ~~~：围栏配对沿整篇级联翻转，增量必须与全量完全一致
    state = state.update({ changes: { from: 0, to: 1, insert: '~~~' } }).state
    const flipped = '~~~\n\n~~~\nA\n~~~\n\n~~~\nB\n~~~'
    expect(state.doc.toString()).toBe(flipped)
    const fullFlipped = buildState(flipped)
    expect(state.field(mermaidFencesField).spans).toEqual(fullFlipped.field(mermaidFencesField).spans)
    expect(itemsOf(state.field(codeCardDecorations))).toEqual(itemsOf(fullFlipped.field(codeCardDecorations)))
    expect(state.field(mermaidFencesField).spans).toHaveLength(2)

    // 再改回 X：恢复两张原围栏卡片，增量 == 全量
    state = state.update({ changes: { from: 0, to: 3, insert: 'X' } }).state
    const fullRestored = buildState(initial)
    expect(state.field(mermaidFencesField).spans).toEqual(fullRestored.field(mermaidFencesField).spans)
    expect(itemsOf(state.field(codeCardDecorations))).toEqual(itemsOf(fullRestored.field(codeCardDecorations)))
  })

  it('列表内引用围栏（1 层与 2 层 4 空格缩进）：Live 正常识别卡片、高亮与纯净代码', () => {
    for (const doc of [
      '- 一级项\n\n  > ```js\n  > const q1 = 1;\n  > ```',
      '- 外层\n  - 二级项\n\n    > ```js\n    > const q2 = 2;\n    > ```',
    ]) {
      const items = decos(doc, 0)
      const header = items.find((i) => i.block && i.widget)
      expect(header, doc).toBeDefined()
      expect(header!.widget!.label).toBe('JavaScript')
      const constAt = doc.indexOf('const')
      expect(items.some((i) => i.from === constAt && i.to === constAt + 5 && i.cls?.includes('tok-keyword')), doc).toBe(true)
    }
  })

  it('同行开围栏（无序 `- ~~~js` 与有序 `1. ```js`）：正常成卡、保留列表标记且正文剥离缩进', () => {
    const bullet = '- ~~~js\n  const x = 1;\n  ~~~'
    const ordered = '1. ```js\n   const y = 2;\n   ```'
    for (const [doc, openMarkStart, bodyIndent] of [[bullet, 2, 2], [ordered, 3, 3]] as const) {
      const items = decos(doc, doc.length)
      const header = items.find((i) => i.block && i.widget)
      expect(header, doc).toBeDefined()
      expect(header!.widget!.label).toBe('JavaScript')
      // 呈现态开围栏只隐藏从围栏标记开始的部分，不与 ListMark 装饰重叠
      const openLine = lineOf(doc, 1)
      const openHides = items.filter((i) => i.hide && i.from >= openLine.from && i.to <= openLine.to)
      expect(openHides, doc).toEqual([expect.objectContaining({ from: openLine.from + openMarkStart, to: openLine.to })])
      const bodyLine = lineOf(doc, 2)
      expect(items.some((i) => i.hide && i.from === bodyLine.from && i.to === bodyLine.from + bodyIndent), doc).toBe(true)
      const constAt = doc.indexOf('const')
      expect(items.some((i) => i.from === constAt && i.to === constAt + 5 && i.cls?.includes('tok-keyword')), doc).toBe(true)
    }
  })

  it('2 列列表围栏正文以 Tab 起头：Live 复制按 CommonMark 局部消耗 Tab 展开为 2 个空格', () => {
    const doc = '- item\n\n  ```txt\n\tfoo\n  ```'
    const copy = vi.fn()
    const view = new EditorView({
      doc,
      parent: document.body,
      extensions: [
        liveDecorationsField,
        mermaidFencesField,
        liveCodeCard,
        codeCardConfigFacet.of({ card: true, lineNumbers: true, copyButton: true, highlight: true }),
        EditorView.updateListener.of((update) => {
          for (const tr of update.transactions) {
            for (const eff of tr.effects) {
              if (eff.is(codeCardCopyRequest)) copy(eff.value)
            }
          }
        }),
      ],
    })
    try {
      view.dom.querySelector<HTMLButtonElement>(`.${CODE_CARD_CLASS_NAMES.copy}`)!.click()
      expect(copy).toHaveBeenCalledExactlyOnceWith('  foo')
    } finally {
      view.destroy()
    }
  })
})
