// 语法树驱动的 Live Preview 装饰契约（工单 #8，取代 #5 的行级正则判定）：
// - 语义来源：@codemirror/lang-markdown 的解析树（含 GFM），标题/粗斜体/
//   列表（含任务）/引用/行内代码/围栏代码/水平线由树节点判定——代码围栏
//   内的伪语法不再误判（#5 切片限制的解除）
// - mark 显形：标题前缀在标题范围内、列表/引用前缀仅在标记附近；行内标记只在自身语法范围内；
//   同一行其他 mark 保持格式化，选区跨范围时按相交范围显形
// - 直接装饰（StateField）：整篇构建一次 + 事务增量维护；正常键入只重扫
//   受影响行（键入不遍历全文）；结构编辑（围栏开闭等）按需扩展重建范围
// - 增量结果与全量重建对拍一致（固定编辑序列，RangeSet.eq）
// - 间接装饰（ViewPlugin 纯数据输入）：视口内标题行强调与活动提示
// - 未支持语法（脚注等）保留原文：无装饰即局部源码降级，不触发整篇重写
// 依据：docs/adr/0005-viewport-rendering.md、docs/specs/mvp.md「MVP 性能契约」。
import { describe, it, expect, vi } from 'vitest'
import { EditorSelection, EditorState, RangeSet, Text, type Transaction } from '@codemirror/state'
import type { DecorationSet } from '@codemirror/view'
import { markdownTreeParser } from '../../src/shared/markdownDoc'
import {
  HEADING_CLASS_NAMES,
  LIVE_CLASS_NAMES,
  buildLivePreviewDecorations,
  buildViewportLiveDecorations,
  getHeadingStats,
  getTableGridStats,
  liveDecorationsField,
  livePreviewDecorations,
} from '../../src/webview/liveDecorations'
import { fmFoldField, fmFoldToggle } from '../../src/webview/frontmatterDecorations'
import { setTableRegion, tableRegionField } from '../../src/webview/tableRegionField'

// ---- 断言辅助 ----

interface DecoItem {
  from: number
  to: number
  cls?: string
  widget?: string
}

function collect(set: DecorationSet): DecoItem[] {
  const out: DecoItem[] = []
  set.between(0, Infinity, (from, to, value) => {
    const spec = value.spec as { class?: string; widget?: { constructor: { name: string }; checked?: boolean } }
    if (spec['class'] !== undefined) {
      out.push({ from, to, cls: spec['class'] })
    } else if (spec.widget !== undefined) {
      out.push({
        from,
        to,
        widget: `${spec.widget.constructor?.name ?? '?'}:${spec.widget.checked ?? ''}`,
      })
    } else {
      out.push({ from, to }) // 纯隐藏（replace 无 widget）
    }
  })
  return out
}

/** 类名 → 装饰项列表（行级/跨度） */
function byClass(set: DecorationSet): Map<string, DecoItem[]> {
  const map = new Map<string, DecoItem[]>()
  for (const item of collect(set)) {
    if (item.cls !== undefined) {
      for (const cls of item.cls.split(' ')) {
        if (!map.has(cls)) {
          map.set(cls, [])
        }
        map.get(cls)!.push(item)
      }
    }
  }
  return map
}

/** 隐藏（replace 无 widget）区间 */
function hiddenRanges(set: DecorationSet): Array<[number, number]> {
  return collect(set)
    .filter((i) => i.cls === undefined && i.widget === undefined)
    .map((i) => [i.from, i.to] as [number, number])
}

/** 任务 checkbox widget（replace 带 widget）区间与勾选态 */
function taskGlyphs(set: DecorationSet): Array<{ from: number; to: number; checked: boolean }> {
  return collect(set)
    .filter((i) => i.widget !== undefined && i.widget.startsWith('TaskCheckboxWidget:'))
    .map((i) => ({ from: i.from, to: i.to, checked: i.widget!.endsWith('true') }))
}

/** 指定类覆盖的源文本片段集合（跨度取片段；行级装饰零宽 → 取整行文本） */
function coveredTexts(set: DecorationSet, cls: string, doc: string): string[] {
  return (byClass(set).get(cls) ?? []).map((i) => {
    if (i.to > i.from) {
      return doc.slice(i.from, i.to)
    }
    let end = doc.indexOf('\n', i.from)
    if (end < 0) {
      end = doc.length
    }
    return doc.slice(i.from, end)
  })
}

function build(doc: string | Text, selection: { anchor: number; head?: number } = { anchor: 0 }): DecorationSet {
  const text = typeof doc === 'string' ? Text.of(doc.split('\n')) : doc
  return buildLivePreviewDecorations(text, EditorSelection.single(selection.anchor, selection.head ?? selection.anchor))
}

function stateWithDoc(doc: string, selection?: { anchor: number; head?: number }) {
  return EditorState.create({
    doc,
    extensions: [liveDecorationsField],
    selection: selection
      ? EditorSelection.single(selection.anchor, selection.head ?? selection.anchor)
      : undefined,
  })
}

function setsEqual(state: EditorState, full: DecorationSet): boolean {
  return RangeSet.eq([state.field(liveDecorationsField).decos], [full])
}

// ---- 全量构建：覆盖语法的语义 ----

const FULL_DOC = [
  '---',
  'title: 元',
  '# 伪标题',
  '---',
  '# 一级标题',
  '',
  '正文 **粗体** 与 *斜体* 和 `代码` 普通。',
  '',
  '## 二级',
  '',
  '- 普通项',
  '- [ ] 未完成任务',
  '- [x] 已完成任务',
  '1. 有序项',
  '',
  '> 引用第一行',
  '> 引用第二行',
  '',
  '```js',
  'let x = 1 // # 伪标题 [[双链]]',
  '```',
  '',
  '---',
  '',
  '脚注样式 [^1] 文本',
].join('\n')

describe('buildLivePreviewDecorations：全量构建（树驱动语义）', () => {
  // 光标在 0（frontmatter 首行）：frontmatter 外所有行非活动
  const set = build(FULL_DOC)

  it('标题：行级类 + 内容 span 类；#5 类名保持', () => {
    const c = byClass(set)
    expect((c.get(HEADING_CLASS_NAMES.line) ?? []).length).toBe(2)
    expect(coveredTexts(set, HEADING_CLASS_NAMES.level(1), FULL_DOC)).toEqual(['# 一级标题'])
    expect(coveredTexts(set, HEADING_CLASS_NAMES.level(2), FULL_DOC)).toEqual(['## 二级'])
    expect(coveredTexts(set, LIVE_CLASS_NAMES.headerSpan(1), FULL_DOC)).toEqual(['一级标题'])
    expect(coveredTexts(set, LIVE_CLASS_NAMES.headerSpan(2), FULL_DOC)).toEqual(['二级'])
  })

  it('frontmatter：合法头区成型表格卡片（#140）；内部伪标题不判定为标题', () => {
    const c = byClass(set)
    // `# 伪标题` 是 YAML 注释行：头区合法（title: 元 + 注释）→ 成型卡片；
    // 卡片行同时承载 frontmatter-line（别名桥 direct 级承诺，opacity 由
    // fm-card-line 重置）；四行全部纳入卡片行类
    expect((c.get(LIVE_CLASS_NAMES.frontmatterLine) ?? []).length).toBe(4)
    expect((c.get('vsidian-fm-card-line') ?? []).length).toBe(4)
    // 注释行整行淡化呈现（独立注释），伪标题不产生标题类（两视图一致语义）
    expect(coveredTexts(set, 'vsidian-fm-comment-line', FULL_DOC)).toEqual(['# 伪标题'])
    const headingLines = c.get(HEADING_CLASS_NAMES.line) ?? []
    for (const item of headingLines) {
      expect(FULL_DOC.slice(item.from, item.to)).not.toContain('伪标题')
    }
  })

  it('frontmatter 降级：两条围栏和 YAML 正文分别装饰，不给 Markdown 正文着色', () => {
    const doc = '---  \ntitle: 元 # comment\nouter:\n  inner: 12\n...  \n12'
    const degraded = build(doc)
    const cls = byClass(degraded)
    expect(cls.get(LIVE_CLASS_NAMES.frontmatterLine)).toHaveLength(5)
    expect(cls.get('cm-hmd-frontmatter')).toHaveLength(5)
    expect(cls.get('vsidian-fm-card-line')).toBeUndefined()
    expect(coveredTexts(degraded, 'vsidian-fm-fence-line', doc)).toEqual(['---  ', '...  '])
    expect(coveredTexts(degraded, 'tok-number', doc)).toEqual(['12'])
    expect(coveredTexts(degraded, 'tok-comment', doc)).toEqual(['# comment'])
  })

  it('frontmatter 降级：首行上方发射轻提示 block widget（#424：zero-width 挂文档起点，成型与无头区不发射）', () => {
    const hints = (set: DecorationSet) => collect(set)
      .filter((i) => i.widget !== undefined && i.widget.startsWith('FmDegradedHintWidget:'))
      .map((i) => ({ from: i.from, to: i.to }))
    // 降级：提示挂文档起点，zero-width（坐标零影响——不产生文本位置）
    expect(hints(build('---\ntitle: 元\nouter:\n  inner: 1\n---\n正文')))
      .toEqual([{ from: 0, to: 0 }])
    // 成型卡片态与无头区：不发射
    expect(hints(build(FULL_DOC))).toHaveLength(0)
    expect(hints(build('正文无头区'))).toHaveLength(0)
  })

  it('粗斜体：内容 span + 标记隐藏（非活动行）', () => {
    expect(coveredTexts(set, LIVE_CLASS_NAMES.strong, FULL_DOC)).toEqual(['粗体'])
    expect(coveredTexts(set, LIVE_CLASS_NAMES.emphasis, FULL_DOC)).toEqual(['斜体'])
    const hidden = hiddenRanges(set)
    expect(hidden).toContainEqual([FULL_DOC.indexOf('**'), FULL_DOC.indexOf('**') + 2])
    expect(hidden).toContainEqual([FULL_DOC.indexOf('*斜体*') + 3, FULL_DOC.indexOf('*斜体*') + 4])
  })

  it('行内代码：内容 span + 反引号标记隐藏', () => {
    expect(coveredTexts(set, LIVE_CLASS_NAMES.inlineCode, FULL_DOC)).toEqual(['代码'])
    const tick = FULL_DOC.indexOf('`')
    expect(hiddenRanges(set)).toContainEqual([tick, tick + 1])
  })

  it('引用：行级类 + > 标记隐藏（两行各自判定）', () => {
    expect(coveredTexts(set, LIVE_CLASS_NAMES.quoteLine, FULL_DOC)).toEqual(['> 引用第一行', '> 引用第二行'])
    const hidden = hiddenRanges(set)
    expect(hidden).toContainEqual([FULL_DOC.indexOf('>'), FULL_DOC.indexOf('>') + 2])
  })

  it('围栏代码：三行（含围栏行）行级类；围栏内伪语法无任何标题/列表装饰', () => {
    const codeLines = byClass(set).get(LIVE_CLASS_NAMES.codeLine) ?? []
    expect(codeLines.length).toBe(3)
    // 围栏内的 '# 伪标题' 与 '[[双链]]' 不产生标题/任务装饰
    const inFence = FULL_DOC.slice(FULL_DOC.indexOf('```js'), FULL_DOC.indexOf('```js') + 40)
    for (const item of byClass(set).get(HEADING_CLASS_NAMES.line) ?? []) {
      expect(inFence.includes(FULL_DOC.slice(item.from, item.from + 4))).toBe(false)
    }
    expect(taskGlyphs(set)).toHaveLength(2) // 只有正文中的两个任务
  })

  it('列表：项内行级类（含有序/子弹区分与嵌套深度）；子弹标记隐藏、有序标记保留', () => {
    const c = byClass(set)
    const listLines = c.get(LIVE_CLASS_NAMES.listLine) ?? []
    expect(listLines.length).toBe(4) // 三个无序 + 一个有序
    expect((c.get(LIVE_CLASS_NAMES.listBullet) ?? []).length).toBe(3)
    expect((c.get(LIVE_CLASS_NAMES.listOrdered) ?? []).length).toBe(1)
    // '- 普通项' 的 '-' 被隐藏；'1. 有序项' 的 '1.' 不隐藏
    const plain = FULL_DOC.indexOf('- 普通项')
    expect(hiddenRanges(set)).toContainEqual([plain, plain + 1])
    const ordered = FULL_DOC.indexOf('1. 有序项')
    expect(hiddenRanges(set)).not.toContainEqual([ordered, ordered + 2])
  })

  it('任务项：非活动行 marker 替换为字形 widget（勾选态映射；区间吞并标记后一空格）', () => {
    const glyphs = taskGlyphs(set)
    expect(glyphs).toHaveLength(2)
    const unchecked = FULL_DOC.indexOf('[ ]')
    const checked = FULL_DOC.indexOf('[x]')
    // 区间含后随空格：空隙归 widget margin，与普通行「圆点 margin」同口径
    expect(glyphs).toContainEqual({ from: unchecked, to: unchecked + 4, checked: false })
    expect(glyphs).toContainEqual({ from: checked, to: checked + 4, checked: true })
  })

  it('水平线：行级类', () => {
    expect(coveredTexts(set, LIVE_CLASS_NAMES.hrLine, FULL_DOC)).toEqual(['---'])
  })

  it('未支持语法（脚注）保留原文：无装饰、无改写', () => {
    const c = byClass(set)
    const footnotePos = FULL_DOC.indexOf('[^1]')
    // 脚注区间内不存在任何隐藏/替换（源码原样呈现）
    for (const [from, to] of hiddenRanges(set)) {
      expect(from > footnotePos + 4 || to < footnotePos).toBe(true)
    }
    for (const item of c.get(LIVE_CLASS_NAMES.emphasis) ?? []) {
      expect(item.to <= footnotePos).toBe(true)
    }
  })

  it('行尾双空格、行尾空格与末尾无换行：装饰构建不崩且尾部空格不参与隐藏（渲染降级安全）', () => {
    // mvp.md 文档样例清单边角：构建路径必须容忍这些形态（源文呈现，空格原样）
    const trailing = '第一行  \n第二行 \n第三行' // 双空格（硬换行）/ 单空格 / 末尾无换行
    let trailingSet: DecorationSet
    expect(() => {
      trailingSet = build(trailing)
    }).not.toThrow()
    // 行尾空格区间不被隐藏/替换（所见即所键：空格原样呈现）
    for (const [from, to] of hiddenRanges(trailingSet!)) {
      expect(trailing.slice(from, to).trim()).not.toBe('')
    }
    expect(() => build('abc')).not.toThrow() // 单行无换行文档
  })
})

describe('标记作用域：行首及行内语法', () => {
  const doc = '# 标题\n\n**粗** 与 `码`\n\n> 引用\n'

  it.each(['input.type.compose.start', 'input.type.compose'])(
    '行内代码后组合输入（%s）：候选选区离开代码时仍保留原来显形的反引号', (userEvent) => {
      let state = stateWithDoc('`test`', { anchor: 6 })
      state = state.update({
        changes: { from: 6, insert: '。' },
        selection: { anchor: 6, head: 7 },
        userEvent,
      }).state
      expect(state.doc.toString()).toBe('`test`。')
      expect(hiddenRanges(state.field(liveDecorationsField).decos)).not.toContainEqual([0, 1])
      expect(hiddenRanges(state.field(liveDecorationsField).decos)).not.toContainEqual([5, 6])

      // 后续候选替换与选区收缩也不能在组合中移除反引号 DOM。
      state = state.update({
        changes: { from: 6, to: 7, insert: '。' },
        selection: { anchor: 7 },
        userEvent: 'input.type.compose',
      }).state
      expect(hiddenRanges(state.field(liveDecorationsField).decos)).not.toContainEqual([5, 6])
      // 普通非空选区仍按严格相交判定，不能把全局边界放宽来规避 IME 问题。
      expect(hiddenRanges(stateWithDoc('`test`。', { anchor: 6, head: 7 })
        .field(liveDecorationsField).decos)).toEqual([[0, 1], [5, 6]])
    })

  it('光标在 # 附近：标记不隐藏；移出后隐藏', () => {
    const active = build(doc, { anchor: 0 })
    expect(hiddenRanges(active)).not.toContainEqual([0, 2])
    const inactive = build(doc, { anchor: doc.indexOf('粗') })
    expect(hiddenRanges(inactive)).toContainEqual([0, 2])
  })

  it('光标在粗体内容：** 标记显示；其他行标记保持隐藏', () => {
    const pos = doc.indexOf('粗')
    const active = build(doc, { anchor: pos })
    const marks = doc.indexOf('**')
    expect(hiddenRanges(active)).not.toContainEqual([marks, marks + 2])
    // 引用行标记此时隐藏
    const q = doc.indexOf('>')
    expect(hiddenRanges(active)).toContainEqual([q, q + 2])
    // 光标进引用行：反引号与粗体标记隐藏、引用标记显示
    const inQuote = build(doc, { anchor: q })
    expect(hiddenRanges(inQuote)).not.toContainEqual([q, q + 2])
    expect(hiddenRanges(inQuote)).toContainEqual([marks, marks + 2])
  })

  it('光标在任务 marker 内时以源码呈现（无 widget）', () => {
    const taskDoc = '正文行\n- [ ] 任务\n'
    const active = build(taskDoc, { anchor: taskDoc.indexOf('[') })
    expect(taskGlyphs(active)).toHaveLength(0)
    const inactive = build(taskDoc, { anchor: 0 })
    expect(taskGlyphs(inactive)).toHaveLength(1)
  })
})

describe('mark 作用域显形', () => {
  it('父项等宽改动前缀后，Live 增量重新装饰后续子项的深度', () => {
    const tail = 'head\nparent\n    body 0' + ' x'.repeat(14) +
      '\n  - possible child\n  - child 2\n\n' + 'tail long sentence\n'.repeat(150)
    const oldDoc = '  - ' + tail
    const newDoc = '-   ' + tail
    const depthClass = `${LIVE_CLASS_NAMES.listLine}-d2`
    const state = stateWithDoc(oldDoc)
    expect(coveredTexts(state.field(liveDecorationsField).decos, depthClass, oldDoc)).toEqual([])
    const updated = state.update({ changes: { from: 0, to: 4, insert: '-   ' } }).state
    expect(coveredTexts(updated.field(liveDecorationsField).decos, depthClass, newDoc))
      .toEqual(['  - possible child', '  - child 2'])
    expect(setsEqual(updated, build(newDoc))).toBe(true)
  })

  it('列表正文保持 bullet 隐藏；光标贴近 marker 时只显形当前 bullet', () => {
    const doc = '- 第一项 **强调**\n- 第二项\n'
    const first = doc.indexOf('-')
    const second = doc.indexOf('-', first + 1)
    const body = build(doc, { anchor: doc.indexOf('第一项') + 2 })
    expect(hiddenRanges(body)).toContainEqual([first, first + 1])
    expect(hiddenRanges(body)).toContainEqual([second, second + 1])
    expect(byClass(body).get('vsidian-list-marker-visible')).toBeUndefined()

    const atMarker = build(doc, { anchor: first })
    expect(hiddenRanges(atMarker)).not.toContainEqual([first, first + 1])
    expect(hiddenRanges(atMarker)).toContainEqual([second, second + 1])
    expect(byClass(atMarker).get('vsidian-list-marker-visible')).toHaveLength(1)
    expect(hiddenRanges(build(doc, { anchor: first + 2 }))).not.toContainEqual([first, first + 1])
  })

  it('嵌套无序行以实际空白排圆点，保留标记与正文之间的源文分隔', () => {
    const doc = '- a\n  - b\n'
    const at = doc.indexOf('  - b')
    const body = build(doc, { anchor: doc.indexOf('b') + 1 })
    expect(hiddenRanges(body)).toContainEqual([at, at + 3])
    expect(hiddenRanges(body)).toContainEqual([0, 1])
  })

  it('光标进入行首缩进空白即显形整段前缀', () => {
    const doc = '- a\n  - b\n'
    const at = doc.indexOf('  - b')
    const inIndent = build(doc, { anchor: at + 1 })
    expect(hiddenRanges(inIndent)).not.toContainEqual([at, at + 3])
    expect(byClass(inIndent).get('vsidian-list-marker-visible')).toHaveLength(1)
  })

  it('圆点类限定标记所在行：lazy 续行有列表身份但不显圆点', () => {
    const doc = '- a\n      deep\n'
    const c = byClass(build(doc, { anchor: doc.indexOf('deep') + 2 }))
    expect((c.get(LIVE_CLASS_NAMES.listBullet) ?? []).length).toBe(1) // 仅 mark 行
    expect((c.get(LIVE_CLASS_NAMES.listLine) ?? []).length).toBe(2) // 续行仍有行级深度类
  })

  it('合法嵌套任务行样式齐全：bullet 深度类与 checkbox widget 并存（#121 验收修复）', () => {
    const doc = '- [ ] p\n  - [ ] c\n'
    const set = build(doc, { anchor: doc.length })
    const c = byClass(set)
    // 子项行（2 格 = CommonMark 内容列）有自己的 bullet 与 d2 深度类
    expect((c.get(LIVE_CLASS_NAMES.listBullet) ?? []).length).toBe(2)
    expect((c.get('vsidian-list-line-d2') ?? []).length).toBeGreaterThanOrEqual(1)
    expect(taskGlyphs(set)).toHaveLength(2) // 父子两行都有 checkbox
  })

  it('标题行任意位置显形自身的 #；引用仍只在标记附近显形', () => {
    const doc = '# 很长的标题\n## 另一标题\n> 很长的引用\n'
    const heading = doc.indexOf('#')
    const otherHeading = doc.indexOf('##')
    const quote = doc.indexOf('>')
    const inHeading = hiddenRanges(build(doc, { anchor: doc.indexOf('标题') }))
    expect(inHeading).not.toContainEqual([heading, heading + 2])
    expect(inHeading).toContainEqual([otherHeading, otherHeading + 3])
    expect(hiddenRanges(build(doc, { anchor: doc.indexOf('引用') }))).toContainEqual([quote, quote + 2])
    expect(hiddenRanges(build(doc, { anchor: heading }))).not.toContainEqual([heading, heading + 2])
    expect(hiddenRanges(build(doc, { anchor: quote }))).not.toContainEqual([quote, quote + 2])
  })

  it('裸标题 mark 非聚焦保持可见：空标题行（只有 #）隐藏后整行无可见字符，不发射隐藏（与 ==== 空形态同口径）', () => {
    const doc = '#\n## \n# 有内容\n\n普通正文'
    const bare1 = doc.indexOf('#')
    const bare2 = doc.indexOf('##')
    const titled = doc.indexOf('# 有内容')
    const elsewhere = hiddenRanges(build(doc, { anchor: doc.indexOf('普通正文') }))
    // 空标题（无尾随内容 / 尾随空白）mark 不隐藏，源文不丢
    expect(elsewhere).not.toContainEqual([bare1, bare1 + 1])
    expect(elsewhere).not.toContainEqual([bare2, bare2 + 2])
    // 对照：有内容标题非聚焦照常隐藏
    expect(elsewhere).toContainEqual([titled, titled + 2])
    // 聚焦空标题行同样不隐藏（既有显形语义不受影响）
    expect(hiddenRanges(build(doc, { anchor: bare1 }))).not.toContainEqual([bare1, bare1 + 1])
  })

  it('CM6 全替换映射的反向选区不使纯选区事务崩增量重扫（倒置 span 防御）', () => {
    // 跨行选区 → 全文替换为更短文档：CM6 自动映射把 anchor/head 贴到
    // 新文本两缘，产出 from > to 的反向 Range（下方行为钉子）；后续纯
    // 选区事务经 selectionSpans 消费该 Range——修前倒置 span 传入
    // emitForRange 抛 RangeError: Invalid array length
    const long = ['a'.repeat(40), '', '```js', 'const a = 1;', '```'].join('\n')
    let state = EditorState.create({
      doc: long,
      extensions: [liveDecorationsField],
      selection: EditorSelection.single(4, 60),
    })
    state = state.update({ changes: { from: 0, to: long.length, insert: 'b\n\nc\n' } }).state
    const reversed = state.selection.ranges[0]!
    expect(reversed.from).toBeGreaterThan(reversed.to) // 前提：反向 Range 确实发生
    // 纯选区事务消费反向 Range：不抛且增量与全量对拍一致
    const next = state.update({ selection: { anchor: 1 } })
    expect(setsEqual(next.state, build(next.state.doc, { anchor: 1 }))).toBe(true)
  })

  it('标题行内的粗体 mark 仍由粗体自身控制域决定', () => {
    const doc = '# 标题前文 **重点** 标题后文'
    const heading = doc.indexOf('#')
    const strong = doc.indexOf('**')
    const afterStrong = hiddenRanges(build(doc, { anchor: doc.indexOf('标题后文') }))
    expect(afterStrong).not.toContainEqual([heading, heading + 2])
    expect(afterStrong).toContainEqual([strong, strong + 2])
    const inStrong = hiddenRanges(build(doc, { anchor: doc.indexOf('重点') }))
    expect(inStrong).not.toContainEqual([heading, heading + 2])
    expect(inStrong).not.toContainEqual([strong, strong + 2])
  })

  it('Setext 标题正文内的光标也显形下划线标记', () => {
    const doc = '下划线标题\n====\n\n普通正文'
    const underline = doc.indexOf('====')
    const inHeading = hiddenRanges(build(doc, { anchor: doc.indexOf('标题') }))
    expect(inHeading).not.toContainEqual([underline, underline + 4])
    expect(hiddenRanges(build(doc, { anchor: doc.indexOf('普通正文') }))).toContainEqual([underline, underline + 4])
  })

  it('同一行的粗体和行内代码各按自己的内容作用域显形', () => {
    const doc = '前缀 **粗体** 中间 `代码` 尾部 **另一处**'
    const strong = doc.indexOf('**')
    const code = doc.indexOf('`')
    const other = doc.lastIndexOf('**另一处')
    const inStrong = hiddenRanges(build(doc, { anchor: doc.indexOf('粗体') }))
    expect(inStrong).not.toContainEqual([strong, strong + 2])
    expect(inStrong).toContainEqual([code, code + 1])
    expect(inStrong).toContainEqual([other, other + 2])
    const inCode = hiddenRanges(build(doc, { anchor: doc.indexOf('代码') }))
    expect(inCode).toContainEqual([strong, strong + 2])
    expect(inCode).not.toContainEqual([code, code + 1])
    expect(hiddenRanges(build(doc, { anchor: doc.indexOf('中间') }))).toContainEqual([strong, strong + 2])
  })

  it('任务正文保留 checkbox，只有光标进入 [ ] 范围才显示任务源码', () => {
    const doc = '- [ ] 任务正文'
    expect(taskGlyphs(build(doc, { anchor: doc.indexOf('正文') }))).toHaveLength(1)
    expect(taskGlyphs(build(doc, { anchor: doc.indexOf('[') }))).toHaveLength(0)
  })

  it('同一行内移动光标后增量装饰与全量结果一致', () => {
    const doc = '- 正文 **强调** 和 `代码`'
    let state = stateWithDoc(doc, { anchor: doc.indexOf('正文') })
    for (const pos of [0, doc.indexOf('强调'), doc.indexOf('代码'), doc.length]) {
      state = state.update({ selection: EditorSelection.single(pos) }).state
      expect(setsEqual(state, buildLivePreviewDecorations(state.doc, state.selection))).toBe(true)
    }
  })

  it('非空选区只显形相交的格式范围', () => {
    const doc = '前 **甲** 中 **乙** 后'
    const first = doc.indexOf('**')
    const second = doc.indexOf('**', first + 2)
    const state = stateWithDoc(doc, { anchor: doc.indexOf('甲'), head: doc.indexOf('甲') + 1 })
    const hidden = hiddenRanges(state.field(liveDecorationsField).decos)
    expect(hidden).not.toContainEqual([first, first + 2])
    expect(hidden).not.toContainEqual([second, second + 2])
    const otherOpen = doc.indexOf('**乙')
    expect(hidden).toContainEqual([otherOpen, otherOpen + 2])
  })
})

describe('选区覆盖显形（2026-10-31 A86 验收改判）', () => {
  it('非空选区跨越多行引用：覆盖行的 > 全部显形（不再只显端点行）', () => {
    const doc = '> 甲行\n> 乙行\n> 丙行\n'
    const a = doc.indexOf('甲')
    const c = doc.indexOf('丙') + 1
    const body = build(doc, { anchor: a, head: c })
    expect(hiddenRanges(body)).not.toContainEqual([0, 1])
    expect(hiddenRanges(body)).not.toContainEqual([5, 6])
    expect(hiddenRanges(body)).not.toContainEqual([10, 12])
  })

  it('非空选区从行中起拖到下一行：起点行标记同样显形（行级相交，非标记区相交）', () => {
    const doc = '> 甲行甲行\n> 乙行\n'
    const body = build(doc, { anchor: doc.indexOf('甲') + 2, head: doc.indexOf('乙') + 1 })
    expect(hiddenRanges(body)).not.toContainEqual([0, 2])
    expect(hiddenRanges(body)).not.toContainEqual([7, 9])
  })

  it('空选区（折叠光标）在引用行中间：标记仍隐藏（端点语义分寸不动）', () => {
    const doc = '> 甲行甲行\n> 乙行\n'
    const body = build(doc, { anchor: doc.indexOf('甲') + 2 })
    expect(hiddenRanges(body)).toContainEqual([0, 2])
    expect(hiddenRanges(body)).toContainEqual([7, 9])
  })

  it('非空选区覆盖列表行：圆点显形且挂 marker-visible 类', () => {
    const doc = '- 甲项\n- 乙项\n'
    const body = build(doc, { anchor: doc.indexOf('甲'), head: doc.indexOf('乙') + 1 })
    expect(hiddenRanges(body)).not.toContainEqual([0, 2])
    expect(hiddenRanges(body)).not.toContainEqual([5, 7])
    expect(byClass(body).get('vsidian-list-marker-visible')).toHaveLength(2)
  })

  it('非空选区覆盖 callout 标题行：[!type] 标记显形（不发射隐藏 marker）', () => {
    const doc = '> [!note] 标题\n> 正文\n'
    const body = build(doc, { anchor: doc.indexOf('标'), head: doc.indexOf('正文') + 2 })
    const hidden = hiddenRanges(body)
    const markerFrom = doc.indexOf('[!note]')
    const markerTo = markerFrom + '[!note] '.length
    expect(hidden.some(([f, t]) => f <= markerFrom && t >= markerTo)).toBe(false)
  })

  it('表格行的 > 在非空选区跨越时仍隐藏（#296 三轮端点语义在表格内不动）', () => {
    const doc = '> | a | b |\n> | --- | --- |\n> | 1 | 2 |\n'
    // 两端点都放格内容中间（不踩前缀区/格缘），跨越中间行
    const body = build(doc, { anchor: doc.indexOf('a') + 1, head: doc.indexOf('2') })
    expect(hiddenRanges(body)).toContainEqual([0, 2])
    expect(hiddenRanges(body)).toContainEqual([28, 30])
  })
})

describe('语法标记显形灰化（2026-11-01 A87 验收）', () => {
  it('引用行标记显形：> 前缀挂灰化 mark（含吞并的尾空格）', () => {
    const doc = '> 甲行\n> 乙行\n'
    const body = build(doc, { anchor: doc.indexOf('甲'), head: doc.indexOf('乙') + 1 })
    expect(coveredTexts(body, 'vsidian-syntax-mark', doc)).toEqual(['> ', '> '])
  })

  it('callout 标记显形：[!note]+尾空格挂灰化，标题文字不挂（不伤非语法部分）', () => {
    const doc = '> [!note] 标题\n> 正文\n'
    const body = build(doc, { anchor: doc.indexOf('标'), head: doc.indexOf('正文') + 2 })
    // 选区覆盖两行：标题行 > 与 [!note] 、正文行 > 都灰化（纯语法区间）；
    // 标题文字「标题」与正文不进灰化列表
    expect(coveredTexts(body, 'vsidian-syntax-mark', doc)).toEqual(['> ', '[!note] ', '> '])
  })

  it('隐藏态（光标远离）不发射灰化：渲染态 widget 照旧', () => {
    const doc = '> [!note] 标题\n> 正文\n'
    const body = build(doc, { anchor: doc.length })
    expect(byClass(body).has('vsidian-syntax-mark')).toBe(false)
  })

  it('表格行端点显形同样灰化（> 格前缀在端点触及态）', () => {
    const doc = '> | a | b |\n'
    const body = build(doc, { anchor: 0 })
    expect(coveredTexts(body, 'vsidian-syntax-mark', doc)).toEqual(['> '])
  })

  it('普通正文行不发射灰化（类不落在非语法文本上）', () => {
    const doc = '普通正文行\n> 引用行\n'
    const body = build(doc, { anchor: doc.indexOf('普'), head: doc.indexOf('引') })
    expect(coveredTexts(body, 'vsidian-syntax-mark', doc)).toEqual(['> '])
  })
})

describe('高亮 ==text==（#105）：#29 行内标记组语义', () => {
  it('光标离开：内容 span 常显高亮底色类、两端 == 定界符隐藏', () => {
    const doc = '正文 ==高亮== 文本'
    const set = build(doc, { anchor: doc.indexOf('文本') })
    expect(coveredTexts(set, 'vsidian-highlight', doc)).toEqual(['高亮'])
    const first = doc.indexOf('==')
    const second = doc.indexOf('==', first + 2)
    const hidden = hiddenRanges(set)
    expect(hidden).toContainEqual([first, first + 2])
    expect(hidden).toContainEqual([second, second + 2])
  })

  it('光标触及高亮范围（含两端边界）时 == 显形可编辑', () => {
    const doc = '正文 ==高亮== 文本'
    const first = doc.indexOf('==')
    const second = doc.indexOf('==', first + 2)
    // 控制域 = 高亮范围含两端边界：内容、开 mark 前（from）、闭 mark 后（to）
    for (const pos of [first, doc.indexOf('高亮'), second + 2]) {
      const hidden = hiddenRanges(build(doc, { anchor: pos }))
      expect(hidden, `光标在 ${pos}`).not.toContainEqual([first, first + 2])
      expect(hidden, `光标在 ${pos}`).not.toContainEqual([second, second + 2])
    }
  })

  it('同一行不同标记互不连带：高亮显形不影响粗体隐藏，反之亦然', () => {
    const doc = '**粗体** 与 ==高亮== 共行'
    const strong = doc.indexOf('**')
    const hl = doc.indexOf('==')
    const inHighlight = hiddenRanges(build(doc, { anchor: doc.indexOf('高亮') }))
    expect(inHighlight).toContainEqual([strong, strong + 2])
    expect(inHighlight).not.toContainEqual([hl, hl + 2])
    const inStrong = hiddenRanges(build(doc, { anchor: doc.indexOf('粗体') }))
    expect(inStrong).not.toContainEqual([strong, strong + 2])
    expect(inStrong).toContainEqual([hl, hl + 2])
  })

  it('残缺与空格紧贴形态：无装饰无隐藏（源码降级，源文不丢）', () => {
    for (const doc of ['a == b == c', '==未闭合']) {
      const set = build(doc, { anchor: 0 })
      expect(coveredTexts(set, 'vsidian-highlight', doc)).toEqual([])
      expect(hiddenRanges(set)).toEqual([])
    }
  })

  it('空内容 ==== 不隐藏定界符（无字面内容的形态按源码呈现）', () => {
    const doc = 'a ===='
    const set = build(doc, { anchor: 0 })
    expect(hiddenRanges(set)).toEqual([])
    expect(coveredTexts(set, 'vsidian-highlight', doc)).toEqual([])
  })

  it('行内代码内的 == 不产高亮装饰；表格单元格内照常装饰', () => {
    expect(coveredTexts(build('`==x==`', { anchor: 0 }), 'vsidian-highlight', '`==x==`')).toEqual([])
    const table = '| A | B |\n| --- | --- |\n| ==x== | y |'
    expect(coveredTexts(build(table, { anchor: 0 }), 'vsidian-highlight', table)).toEqual(['x'])
  })

  it('光标移动切换显隐：增量装饰与全量对拍一致（零写回）', () => {
    const doc = '- 正文 ==强调== 和 `代码`'
    let state = stateWithDoc(doc, { anchor: doc.indexOf('正文') })
    for (const pos of [doc.indexOf('强调'), doc.indexOf('=='), doc.length, 0]) {
      state = state.update({ selection: EditorSelection.single(pos) }).state
      expect(setsEqual(state, buildLivePreviewDecorations(state.doc, state.selection))).toBe(true)
    }
  })

  it('#149 票内样例：跨格==**建立**==选区后 → 高亮 span 与粗体 span 均发射、四组定界符隐藏', () => {
    const doc = '跨格==**建立**==选区后'
    const set = build(doc, { anchor: 0 })
    expect(coveredTexts(set, 'vsidian-highlight', doc)).toEqual(['**建立**'])
    const hlOpen = doc.indexOf('==')
    const hlClose = doc.indexOf('==', hlOpen + 2)
    const bOpen = doc.indexOf('**')
    const bClose = doc.indexOf('**', bOpen + 2)
    const hidden = hiddenRanges(set)
    expect(hidden).toContainEqual([hlOpen, hlOpen + 2])
    expect(hidden).toContainEqual([hlClose, hlClose + 2])
    expect(hidden).toContainEqual([bOpen, bOpen + 2])
    expect(hidden).toContainEqual([bClose, bClose + 2])
  })

  it('#149 组合矩阵：外层 == × 内层标记 × 紧贴上下文的高亮内容 span 照常覆盖内层源文', () => {
    const samples: Array<[string, string]> = [
      ['看==*词*==的', '*词*'],
      ['看==__词__==的', '__词__'],
      ['看==`词`==的', '`词`'],
      ['word==**bold**==end', '**bold**'],
      ['空 ==**词**== 界', '**词**'],
    ]
    for (const [doc, inner] of samples) {
      expect(coveredTexts(build(doc, { anchor: 0 }), 'vsidian-highlight', doc), doc).toEqual([inner])
    }
  })

  it('#483 删除线内层：外层高亮照常覆盖内层源文，~~ 隐藏、删除线 span 发射', () => {
    const doc = '看==~~词~~==的'
    const set = build(doc, { anchor: 0 })
    expect(coveredTexts(set, 'vsidian-highlight', doc)).toEqual(['~~词~~'])
    expect(coveredTexts(set, 'vsidian-strikethrough', doc)).toEqual(['词'])
    const strike = doc.indexOf('~~')
    const strikeClose = doc.indexOf('~~', strike + 2)
    expect(hiddenRanges(set)).toContainEqual([strike, strike + 2])
    expect(hiddenRanges(set)).toContainEqual([strikeClose, strikeClose + 2])
  })

  it('#149 内侧空格紧贴不发射：嵌套组合不放宽空白边界', () => {
    const doc = 'a == **b** == c'
    const set = build(doc, { anchor: 0 })
    expect(coveredTexts(set, 'vsidian-highlight', doc)).toEqual([])
    for (const at of [doc.indexOf('=='), doc.lastIndexOf('==')]) {
      expect(hiddenRanges(set), doc.slice(at, at + 2)).not.toContainEqual([at, at + 2])
    }
  })
})

describe('删除线 ~~text~~（#483）：行内标记组语义对齐其余四种', () => {
  it('光标离开：内容 span 常显删除线类、两端 ~~ 定界符隐藏', () => {
    const doc = '正文 ~~删除线~~ 文本'
    const set = build(doc, { anchor: doc.indexOf('文本') })
    expect(coveredTexts(set, 'vsidian-strikethrough', doc)).toEqual(['删除线'])
    const first = doc.indexOf('~~')
    const second = doc.indexOf('~~', first + 2)
    const hidden = hiddenRanges(set)
    expect(hidden).toContainEqual([first, first + 2])
    expect(hidden).toContainEqual([second, second + 2])
  })

  it('别名桥：删除线 span 同元素挂 Obsidian 原名类 cm-strikethrough', () => {
    const doc = '正文 ~~删除线~~ 文本'
    const set = build(doc, { anchor: doc.indexOf('文本') })
    expect(coveredTexts(set, 'cm-strikethrough', doc)).toEqual(['删除线'])
  })

  it('光标触及删除线范围（含两端边界）时 ~~ 显形可编辑', () => {
    const doc = '正文 ~~删除线~~ 文本'
    const first = doc.indexOf('~~')
    const second = doc.indexOf('~~', first + 2)
    for (const pos of [first, doc.indexOf('删除线'), second + 2]) {
      const hidden = hiddenRanges(build(doc, { anchor: pos }))
      expect(hidden, `光标在 ${pos}`).not.toContainEqual([first, first + 2])
      expect(hidden, `光标在 ${pos}`).not.toContainEqual([second, second + 2])
    }
  })

  it('同一行不同标记互不连带：删除线显形不影响高亮隐藏，反之亦然', () => {
    const doc = '~~删除线~~ 与 ==高亮== 共行'
    const strike = doc.indexOf('~~')
    const hl = doc.indexOf('==')
    const inStrike = hiddenRanges(build(doc, { anchor: doc.indexOf('删除线') }))
    expect(inStrike).not.toContainEqual([strike, strike + 2])
    expect(inStrike).toContainEqual([hl, hl + 2])
    const inHighlight = hiddenRanges(build(doc, { anchor: doc.indexOf('高亮') }))
    expect(inHighlight).toContainEqual([strike, strike + 2])
    expect(inHighlight).not.toContainEqual([hl, hl + 2])
  })

  it('残缺与空格紧贴形态：无装饰无隐藏（源码降级，源文不丢）', () => {
    for (const doc of ['a ~~ b ~~ c', '~~未闭合']) {
      const set = build(doc, { anchor: 0 })
      expect(coveredTexts(set, 'vsidian-strikethrough', doc)).toEqual([])
      expect(hiddenRanges(set)).toEqual([])
    }
  })

  it('行内代码内的 ~~ 不产删除线装饰；表格单元格内照常装饰', () => {
    expect(coveredTexts(build('`~~x~~`', { anchor: 0 }), 'vsidian-strikethrough', '`~~x~~`')).toEqual([])
    const table = '| A | B |\n| --- | --- |\n| ~~x~~ | y |'
    expect(coveredTexts(build(table, { anchor: 0 }), 'vsidian-strikethrough', table)).toEqual(['x'])
  })

  it('光标移动切换显隐：增量装饰与全量对拍一致（零写回）', () => {
    const doc = '- 正文 ~~强调~~ 和 `代码`'
    let state = stateWithDoc(doc, { anchor: doc.indexOf('正文') })
    for (const pos of [doc.indexOf('强调'), doc.indexOf('~~'), doc.length, 0]) {
      state = state.update({ selection: EditorSelection.single(pos) }).state
      expect(setsEqual(state, buildLivePreviewDecorations(state.doc, state.selection))).toBe(true)
    }
  })
})

describe('边界输入：转义、未闭合、嵌套', () => {
  it('转义标记不产生粗斜体装饰', () => {
    const doc = '转义 \\*不斜体\\* 文本\n'
    const set = build(doc, { anchor: 0 })
    expect(byClass(set).get(LIVE_CLASS_NAMES.emphasis)).toBeUndefined()
    // 反斜杠转义也不是隐藏对象（源码原样）
    expect(hiddenRanges(set)).toEqual([])
  })

  it('未闭合粗体：按字面呈现，无装饰', () => {
    const doc = '未闭合 **粗体没有结束\n'
    const set = build(doc, { anchor: 0 })
    expect(byClass(set).get(LIVE_CLASS_NAMES.strong)).toBeUndefined()
  })

  it('未闭合围栏：后续全部行为代码行，其中伪标题/伪任务不解析', () => {
    const doc = '前文\n\n```\n# 伪标题\n- [ ] 伪任务\n末尾仍围栏内\n'
    const set = build(doc, { anchor: 0 })
    const c = byClass(set)
    const codeLines = c.get(LIVE_CLASS_NAMES.codeLine) ?? []
    expect(codeLines.length).toBe(4) // 围栏开行 + 三内容行
    expect(c.get(HEADING_CLASS_NAMES.line)).toBeUndefined()
    expect(taskGlyphs(set)).toHaveLength(0)
  })

  it('嵌套结构：引用内列表、列表内粗体按语义装饰', () => {
    const doc = '> - 引用内 **粗项**\n>   - 嵌套项\n'
    const set = build(doc, { anchor: 0 })
    const c = byClass(set)
    expect((c.get(LIVE_CLASS_NAMES.quoteLine) ?? []).length).toBe(2)
    const listLines = c.get(LIVE_CLASS_NAMES.listLine) ?? []
    expect(listLines.length).toBe(2)
    expect(coveredTexts(set, LIVE_CLASS_NAMES.strong, doc)).toEqual(['粗项'])
    // 嵌套项（第二行）获得更深一级的缩进类
    expect((c.get(`${LIVE_CLASS_NAMES.listLine}-d2`) ?? []).length).toBe(1)
  })

  it('setext 标题：行级类 + 下划线标记隐藏（非活动）', () => {
    const doc = '主题行\n===\n正文\n'
    const set = build(doc, { anchor: doc.indexOf('正') })
    expect(coveredTexts(set, HEADING_CLASS_NAMES.level(1), doc)).toEqual(['主题行'])
    expect(hiddenRanges(set)).toContainEqual([doc.indexOf('==='), doc.indexOf('===') + 3])
    expect(coveredTexts(set, LIVE_CLASS_NAMES.headerSpan(1), doc)).toEqual(['主题行'])
  })
})

// ---- StateField：增量维护 ----

describe('liveDecorationsField：增量维护与全量对拍', () => {
  it('初始 create 即整篇构建（统计口径）', () => {
    const state = stateWithDoc('# 一\n二\n## 三\n四')
    expect(getHeadingStats().fullBuildLines).toBe(4)
    expect(setsEqual(state, buildLivePreviewDecorations(state.doc, state.selection))).toBe(true)
  })

  it('普通行单字符插入只重扫该行（键入不遍历全文）', () => {
    let state = stateWithDoc('# 一\n正文一行内容\n## 二\n正文二行内容\n# 三\n结尾')
    const pos = state.doc.line(4).from + 2
    state = state.update({ changes: { from: pos, insert: '字' } }).state
    expect(setsEqual(state, buildLivePreviewDecorations(state.doc, state.selection))).toBe(true)
    expect(getHeadingStats().lastUpdateScannedLines).toBe(1)
  })

  it.each(['', '> '])('600 行表格（前缀 %j）列宽不变时只重绘改字的一行', (prefix) => {
    const table = ['| 第一列 | 第二列 |', '| --- | --- |',
      '| 提供两列宽度上限的比较基准文本 | 较长的列宽基准文本 |',
      ...Array.from({ length: 599 }, (_, i) => `| 编辑目标${i} | 就绪 |`)]
    const text = ['正文', '', ...table.map(line => prefix + line), '', '后文'].join('\n')
    const at = text.indexOf('编辑目标298') + '编辑'.length
    const before = stateWithDoc(text, { anchor: at })
    const stats = getTableGridStats()
    const after = before.update({ changes: { from: at, insert: '字' }, selection: { anchor: at + 1 }, userEvent: 'input.type' }).state
    expect(after.doc.sliceString(at, at + 1)).toBe('字')
    expect(getHeadingStats().lastUpdateScannedLines).toBe(1)
    expect(getTableGridStats()).toEqual(stats)
    expect(setsEqual(after, buildLivePreviewDecorations(after.doc, after.selection))).toBe(true)
  })

  it('最宽格缩短后按最新的次宽样本更新整表轨道；缺列时回退源码', () => {
    const text = ['| 左 | 右 |', '| --- | --- |', '| 第一列里最长的宽度样本 | 等待确认的状态 |',
      '| 比较文本 | 状态 |', '| 空 | 待定 |'].join('\n')
    let state = stateWithDoc(text)
    const editedCell = state.doc.toString().indexOf('比较文本')
    state = state.update({ changes: { from: editedCell, insert: '新加' }, selection: { anchor: editedCell + 2 } }).state
    // 前一次选区在表头，切换行时表头显隐也允许重新发射，不能重算整表。
    expect(getHeadingStats().lastUpdateScannedLines).toBeLessThan(state.doc.lines)

    const peak = '第一列里最长的宽度样本'
    const from = state.doc.toString().indexOf(peak)
    const before = getTableGridStats()
    state = state.update({ changes: { from, to: from + peak.length, insert: '短' }, selection: { anchor: from + 1 } }).state
    expect(getHeadingStats().lastUpdateScannedLines).toBe(state.doc.lines)
    expect(getTableGridStats()).toEqual(before)
    expect(setsEqual(state, buildLivePreviewDecorations(state.doc, state.selection))).toBe(true)

    const separator = state.doc.toString().indexOf('|', from + 1)
    state = state.update({ changes: { from: separator, to: separator + 1 } }).state
    expect(byClass(state.field(liveDecorationsField).decos).has(LIVE_CLASS_NAMES.tableGridCell)).toBe(false)
    expect(setsEqual(state, buildLivePreviewDecorations(state.doc, state.selection))).toBe(true)
  })

  it('需要裁短 HTML 闭标签时，块外键入仍复用远端解析片段', () => {
    const text = '前文正文\n\n<details><summary>展开</summary>\n\n正文\n\n<p>原生</p>\n</details>\n### 后文\n\n' +
      '远端普通段落。\n\n'.repeat(350) + '## 远端标题'
    const state = stateWithDoc(text)
    const parse = vi.spyOn(Object.getPrototypeOf(markdownTreeParser) as typeof markdownTreeParser, 'parse')
    try {
      const edited = state.update({ changes: { from: 2, insert: '字' } }).state
      const far = text.indexOf('## 远端标题') + 1
      expect(parse.mock.calls.length).toBeGreaterThan(0)
      for (const [, fragments] of parse.mock.calls) {
        expect(fragments?.some(({ from, to }) => from <= far && to > far)).toBe(true)
      }
      expect(coveredTexts(edited.field(liveDecorationsField).decos, HEADING_CLASS_NAMES.line, edited.doc.toString()))
        .toEqual(['### 后文', '## 远端标题'])
    } finally {
      parse.mockRestore()
    }
  })

  it('远端开标签改变配对时同步增删闭标签之后的 Markdown 装饰', () => {
    const text = `前文\n\n<details><summary>展开</summary>\n\n${'一段说明。\n\n'.repeat(80)}<p>原生</p>\n</details>\n### 后文`
    let state = stateWithDoc(text)
    const tag = text.indexOf('<details>') + 1
    for (const insert of ['article', 'details']) {
      state = state.update({ changes: { from: tag, to: tag + 7, insert } }).state
      expect(coveredTexts(state.field(liveDecorationsField).decos, HEADING_CLASS_NAMES.line, state.doc.toString()))
        .toEqual(insert === 'details' ? ['### 后文'] : [])
    }
  })

  it('普通行改标题 / 标题改普通行：装饰增删且对拍一致', () => {
    let state = stateWithDoc('普通行\n# 标题\n普通行')
    const headingCount = (s: EditorState) =>
      collect(s.field(liveDecorationsField).decos).filter((i) => i.cls?.includes(HEADING_CLASS_NAMES.line)).length
    expect(headingCount(state)).toBe(1)
    state = state.update({ changes: { from: 0, to: 3, insert: '## 新标题' } }).state
    expect(headingCount(state)).toBe(2)
    expect(setsEqual(state, buildLivePreviewDecorations(state.doc, state.selection))).toBe(true)
    state = state.update({ changes: { from: state.doc.line(2).from, to: state.doc.line(2).from + 4, insert: '正文' } }).state
    expect(headingCount(state)).toBe(1)
    expect(setsEqual(state, buildLivePreviewDecorations(state.doc, state.selection))).toBe(true)
  })

  it('选区进出标题行：源码态（标记隐藏）增量更新', () => {
    let state = stateWithDoc('# 甲\n正文\n## 乙\n正文', { anchor: 5 })
    let hidden = hiddenRanges(state.field(liveDecorationsField).decos)
    expect(hidden.map((h) => h[0])).toEqual([0, 7]) // 两标题行都非活动
    state = state.update({ selection: EditorSelection.single(0) }).state
    hidden = hiddenRanges(state.field(liveDecorationsField).decos)
    expect(hidden).toEqual([[7, 10]])
    state = state.update({ selection: EditorSelection.single(8) }).state
    hidden = hiddenRanges(state.field(liveDecorationsField).decos)
    expect(hidden).toEqual([[0, 2]])
    expect(setsEqual(state, buildLivePreviewDecorations(state.doc, state.selection))).toBe(true)
  })

  it('围栏开启编辑：其后内容整体转为代码行（增量 == 全量）', () => {
    // 文档中部把段落行改为围栏开行：其后到文末全部成为代码内容
    const doc = '开头段\n\n中部段落\n\n# 会被吞掉的标题\n\n结尾段\n'
    let state = stateWithDoc(doc, { anchor: 0 })
    const at = doc.indexOf('中部段落')
    state = state
      .update({ changes: { from: at, to: at + 4, insert: '```\n中部段落' } })
      .state
    const set = state.field(liveDecorationsField).decos
    // 增量结果与全量一致（尾部整体重分类正确）
    expect(setsEqual(state, buildLivePreviewDecorations(state.doc, state.selection))).toBe(true)
    const c = byClass(set)
    expect(byClass(set).get(HEADING_CLASS_NAMES.line)).toBeUndefined() // 标题被围栏吞掉
    expect((c.get(LIVE_CLASS_NAMES.codeLine) ?? []).length).toBe(6)
  })

  it('围栏闭合编辑：其后的伪标题恢复标题装饰（增量 == 全量）', () => {
    const doc = '```\n围栏内容\n```\n\n# 被隔离的真标题\n正文\n'
    let state = stateWithDoc(doc, { anchor: 0 })
    expect((byClass(state.field(liveDecorationsField).decos).get(HEADING_CLASS_NAMES.line) ?? []).length).toBe(1)
    // 删除闭围栏行（'```\n\n' → '\n'）：围栏吞到文末
    const closeAt = doc.indexOf('```\n\n#') 
    state = state.update({ changes: { from: closeAt, to: closeAt + 3, insert: 'tmp' } }).state
    expect(byClass(state.field(liveDecorationsField).decos).get(HEADING_CLASS_NAMES.line)).toBeUndefined()
    // 恢复闭围栏：其后标题重新可见，且与全量对拍一致
    state = state.update({ changes: { from: closeAt, to: closeAt + 3, insert: '```' } }).state
    expect(setsEqual(state, buildLivePreviewDecorations(state.doc, state.selection))).toBe(true)
    expect((byClass(state.field(liveDecorationsField).decos).get(HEADING_CLASS_NAMES.line) ?? []).length).toBe(1)
  })

  it('固定编辑序列后增量 == 全量（对拍），且无整篇重扫', () => {
    let state = stateWithDoc(
      '# 起始标题\n第一段 **粗** 文本\n## 二级标题\n第二段\n- [ ] 任务项\n> 引用行\n```js\ncode()\n```\n结尾段\n',
      { anchor: 0 },
    )
    const ops: Array<(s: EditorState) => Transaction> = [
      (s) => s.update({ changes: { from: s.doc.line(2).to, insert: '追加' } }),
      (s) => s.update({ selection: EditorSelection.single(s.doc.line(3).from) }),
      (s) => s.update({ changes: { from: s.doc.line(3).from, to: s.doc.line(3).to, insert: '#### 四级标题' } }),
      (s) => s.update({ selection: EditorSelection.single(s.doc.line(1).from + 2) }),
      (s) => s.update({ changes: { from: s.doc.line(5).from, to: s.doc.line(5).from + 2, insert: '- ' } }),
      (s) => s.update({ selection: EditorSelection.range(0, s.doc.length) }),
      (s) => s.update({ selection: EditorSelection.single(1) }),
      (s) => s.update({ changes: { from: 0, to: s.doc.line(1).to, insert: '# 重写的一级' } }),
    ]
    for (const op of ops) {
      state = op(state).state
    }
    expect(setsEqual(state, buildLivePreviewDecorations(state.doc, state.selection))).toBe(true)
    expect(getHeadingStats().lastUpdateScannedLines).toBeLessThan(state.doc.lines)
  })

  it('10 万行文档：一次键入仍只重扫 1 行（体量无关的键入路径）', () => {
    const lines: string[] = []
    for (let i = 1; i <= 100_000; i++) {
      lines.push(i % 50 === 0 ? `## 第 ${i} 节 标题样本行` : `第 ${i} 行 普通段落样本文本，固定宽度内容，用于体量对比测试。`)
    }
    let state = EditorState.create({ doc: lines.join('\n'), extensions: [liveDecorationsField] })
    expect(getHeadingStats().fullBuildLines).toBe(100_000)
    const mid = state.doc.line(50_001).from + 3
    state = state.update({ changes: { from: mid, insert: '字' } }).state
    expect(setsEqual(state, buildLivePreviewDecorations(state.doc, state.selection))).toBe(true)
    expect(getHeadingStats().lastUpdateScannedLines).toBe(1)
  }, 30_000)
})

// ---- 间接装饰（视口内纯样式） ----

describe('表格格区蒙版并入网格装饰（#73 托管化，2026-09-28）', () => {
  // 蒙版类由网格格 mark 装饰的 class 托管；外部贴类曾与列把手高亮、
  // CM6 mark 重写互抹（满列→整表拖选中第一列整列消失直到松手）。
  const TABLE_DOC = Text.of('| H1 | H2 |\n| --- | --- |\n| B1 | B2 |\n| C1 | C2 |\n'.split('\n'))
  const FULL_REGION = { tableFrom: 0, rowFrom: 0, rowTo: 2, columnFrom: 0, columnTo: 1 }
  const regionCells = (set: DecorationSet) => (byClass(set).get(LIVE_CLASS_NAMES.tableRegionCell) ?? []).length

  it('全量构建携带 region：蒙版类随端点行列落在网格格装饰上', () => {
    const set = buildLivePreviewDecorations(TABLE_DOC, EditorSelection.single(10), FULL_REGION)
    expect(regionCells(set)).toBe(6)
    expect((byClass(set).get(LIVE_CLASS_NAMES.tableRegionTop) ?? []).length).toBe(2)
    expect((byClass(set).get(LIVE_CLASS_NAMES.tableRegionBottom) ?? []).length).toBe(2)
    expect((byClass(set).get(LIVE_CLASS_NAMES.tableRegionLeft) ?? []).length).toBe(3)
    expect((byClass(set).get(LIVE_CLASS_NAMES.tableRegionRight) ?? []).length).toBe(3)
    // 蒙版与网格类同元素（联合类选择器前提）：region-cell 项都是网格格 mark
    const gridCells = byClass(set).get(LIVE_CLASS_NAMES.tableGridCell) ?? []
    expect(gridCells.length).toBeGreaterThanOrEqual(6)
    for (const item of byClass(set).get(LIVE_CLASS_NAMES.tableRegionCell) ?? []) {
      expect(gridCells.some((grid) => grid.from === item.from && grid.to === item.to)).toBe(true)
    }
  })

  it('region=null 不产生任何蒙版类', () => {
    const set = buildLivePreviewDecorations(TABLE_DOC, EditorSelection.single(10), null)
    expect(regionCells(set)).toBe(0)
  })

  it('field 增量：region 建立即重刷，与携带 region 的全量重建对拍一致', () => {
    let state = EditorState.create({ doc: TABLE_DOC, extensions: [liveDecorationsField, tableRegionField] })
    state = state.update({ effects: setTableRegion.of(FULL_REGION) }).state
    expect(regionCells(state.field(liveDecorationsField).decos)).toBe(6)
    expect(RangeSet.eq([state.field(liveDecorationsField).decos],
      [buildLivePreviewDecorations(state.doc, state.selection, FULL_REGION)])).toBe(true)
  })

  it('field 增量：region 清除与区域外编辑都不残留蒙版类', () => {
    let state = EditorState.create({ doc: `正文\n\n${TABLE_DOC}`, extensions: [liveDecorationsField, tableRegionField] })
    const tableFrom = state.doc.line(3).from
    state = state.update({ effects: setTableRegion.of({ ...FULL_REGION, tableFrom }) }).state
    expect(regionCells(state.field(liveDecorationsField).decos)).toBe(6)
    // 表格外编辑：tableRegionField 因 docChanged 清空，蒙版类须随增量重刷消失
    state = state.update({ changes: { from: 0, insert: '改' } }).state
    expect(regionCells(state.field(liveDecorationsField).decos)).toBe(0)
    expect(RangeSet.eq([state.field(liveDecorationsField).decos],
      [buildLivePreviewDecorations(state.doc, state.selection)])).toBe(true)
  })

  it('region 端点变化重刷旧行：top/bottom 边框类随端点行迁移', () => {
    let state = EditorState.create({ doc: TABLE_DOC, extensions: [liveDecorationsField, tableRegionField] })
    state = state.update({ effects: setTableRegion.of(FULL_REGION) }).state
    state = state.update({ effects: setTableRegion.of({ ...FULL_REGION, rowTo: 1 }) }).state
    const set = state.field(liveDecorationsField).decos
    expect(regionCells(set)).toBe(4)
    expect((byClass(set).get(LIVE_CLASS_NAMES.tableRegionBottom) ?? []).length).toBe(2)
    expect(RangeSet.eq([set], [buildLivePreviewDecorations(state.doc, state.selection,
      { ...FULL_REGION, rowTo: 1 })])).toBe(true)
  })
})

describe('buildViewportLiveDecorations：间接装饰（纯数据输入）', () => {
  const doc = '# 标题一\n正文一\n## 标题二\n```js\n# 围栏内伪标题\n```\n### 标题三'

  it('只为视口内标题行生成 inview/active；围栏内伪标题不参与', () => {
    const text = Text.of(doc.split('\n'))
    const set = buildViewportLiveDecorations(
      text,
      [{ from: 0, to: text.length }],
      EditorSelection.single(1),
      buildLivePreviewDecorations(text, EditorSelection.single(1)),
    )
    const items = collect(set)
    expect(items).toEqual([
      { from: 0, to: 0, cls: 'vsidian-heading-inview vsidian-heading-active', widget: undefined },
      { from: text.line(3).from, to: text.line(3).from, cls: 'vsidian-heading-inview', widget: undefined },
      { from: text.line(7).from, to: text.line(7).from, cls: 'vsidian-heading-inview', widget: undefined },
    ])
  })

  it('视口外标题行无装饰；多不连续区间只覆盖区间内', () => {
    const text = Text.of(doc.split('\n'))
    const direct = buildLivePreviewDecorations(text, EditorSelection.single(0))
    const set = buildViewportLiveDecorations(
      text,
      [{ from: text.line(7).from, to: text.length }],
      EditorSelection.single(0),
      direct,
    )
    expect(collect(set).map((i) => i.from)).toEqual([text.line(7).from])
  })

  it('空视口 → 空装饰集', () => {
    const text = Text.of(['# x'])
    const direct = buildLivePreviewDecorations(text, EditorSelection.single(0))
    expect(collect(buildViewportLiveDecorations(text, [], EditorSelection.single(0), direct))).toEqual([])
  })
})

describe('分割线渲染态（#106）：源文隐藏 + 横线 widget + 触及显形', () => {
  /** 分割线渲染 widget（replace 带 widget）的区间 */
  function hrWidgets(set: DecorationSet): Array<{ from: number; to: number }> {
    return collect(set)
      .filter((i) => i.widget !== undefined && i.widget.startsWith('HorizontalRuleWidget:'))
      .map((i) => ({ from: i.from, to: i.to }))
  }

  it('CommonMark 全形态：未触及时源文区间替换为横线 widget（含空格变体与行尾空格）', () => {
    const doc = '前文\n\n---\n\n***\n\n___\n\n * * *\n\n- - -\n\n---   \n\n后文'
    const set = build(doc, { anchor: 0 })
    const widgets = hrWidgets(set)
    expect(widgets).toHaveLength(6)
    for (const marker of ['---', '***', '___', '* * *', '- - -', '---   ']) {
      const at = doc.indexOf(marker)
      expect(widgets).toContainEqual({ from: at, to: at + marker.length })
    }
  })

  it('光标进入该行（含两端边界）源码显形：widget 不发射；相邻行不显形', () => {
    const doc = '前文\n\n---\n\n后文'
    const from = doc.indexOf('---')
    for (const pos of [from, from + 1, from + 2, from + 3]) {
      expect(hrWidgets(build(doc, { anchor: pos })), `光标在 ${pos}`).toHaveLength(0)
      // 行级类保留（源码态着色），不因显形丢行身份
      expect(coveredTexts(build(doc, { anchor: pos }), LIVE_CLASS_NAMES.hrLine, doc)).toEqual(['---'])
    }
    // 相邻空行行尾与后行行首：控制域是该行区间，未进入则保持渲染态
    expect(hrWidgets(build(doc, { anchor: from - 1 }))).toHaveLength(1)
    expect(hrWidgets(build(doc, { anchor: from + 4 }))).toHaveLength(1)
    // 非空选区跨入该行：相交即显形
    expect(hrWidgets(build(doc, { anchor: from - 2, head: from + 1 }))).toHaveLength(0)
  })

  it('光标移入移出分割线行：增量装饰与全量结果一致（零写回路径）', () => {
    const doc = '前文\n\n---\n\n后文'
    let state = stateWithDoc(doc, { anchor: 0 })
    expect(hrWidgets(state.field(liveDecorationsField).decos)).toHaveLength(1)
    for (const pos of [doc.indexOf('-'), doc.indexOf('-') + 3, 0]) {
      state = state.update({ selection: EditorSelection.single(pos) }).state
      expect(setsEqual(state, buildLivePreviewDecorations(state.doc, state.selection))).toBe(true)
    }
  })

  it('解析边界回归：Setext 下划线与 frontmatter 分隔线不判为分割线', () => {
    // 段落下一行的 ---/=== 是 Setext 下划线，不是分割线
    expect(hrWidgets(build('主题行\n---\n正文', { anchor: 0 }))).toHaveLength(0)
    expect(hrWidgets(build('主题行\n===\n正文', { anchor: 0 }))).toHaveLength(0)
    expect(coveredTexts(build('主题行\n---\n正文', { anchor: 0 }), LIVE_CLASS_NAMES.hrLine, '主题行\n---\n正文'))
      .toEqual([])
    // frontmatter 头块的两条 --- 不产生渲染态（按源码呈现）；正文中的真分割线照常
    const fmDoc = '---\ntitle: 元\n---\n\n正文段落\n\n---\n\n尾段'
    const set = build(fmDoc, { anchor: 0 })
    const real = fmDoc.indexOf('\n---', fmDoc.indexOf('正文'))
    expect(hrWidgets(set)).toEqual([{ from: real + 1, to: real + 4 }])
  })

  it('引用与列表内的分割线只隐藏自身节点区间（容器前缀不受影响）', () => {
    const quoteDoc = '> 引用行\n\n> ---\n\n尾段'
    const quoteSet = build(quoteDoc, { anchor: 0 })
    const at = quoteDoc.indexOf('---')
    expect(hrWidgets(quoteSet)).toEqual([{ from: at, to: at + 3 }])
    const listDoc = '- 列表项\n\n  ---\n\n尾段'
    const listSet = build(listDoc, { anchor: 0 })
    const listAt = listDoc.indexOf('---')
    expect(hrWidgets(listSet)).toEqual([{ from: listAt, to: listAt + 3 }])
  })
})

describe('稳定类名常量（#8 样式契约入口）', () => {
  it('live 侧新增类名与既有 #5 标题类名并存', () => {
    expect(HEADING_CLASS_NAMES.line).toBe('vsidian-heading-line')
    expect(LIVE_CLASS_NAMES.headerSpan(3)).toBe('vsidian-header-3')
    expect(LIVE_CLASS_NAMES.strong).toBe('vsidian-strong')
    expect(LIVE_CLASS_NAMES.emphasis).toBe('vsidian-emphasis')
    expect(LIVE_CLASS_NAMES.inlineCode).toBe('vsidian-inline-code')
    expect(LIVE_CLASS_NAMES.quoteLine).toBe('vsidian-quote-line')
    expect(LIVE_CLASS_NAMES.codeLine).toBe('vsidian-code-line')
    expect(LIVE_CLASS_NAMES.listLine).toBe('vsidian-list-line')
    expect(LIVE_CLASS_NAMES.taskCheckbox).toBe('vsidian-task-checkbox')
    expect(LIVE_CLASS_NAMES.taskChecked).toBe('vsidian-task-checked')
    expect(LIVE_CLASS_NAMES.hrLine).toBe('vsidian-hr-line')
    expect(LIVE_CLASS_NAMES.hrRule).toBe('vsidian-hr')
    expect(LIVE_CLASS_NAMES.frontmatterLine).toBe('vsidian-frontmatter-line')
  })
})

describe('livePreviewDecorations：装配导出（field + viewport plugin）', () => {
  it('是可直接装配的扩展数组', () => {
    expect(Array.isArray(livePreviewDecorations)).toBe(true)
    expect((livePreviewDecorations as unknown[]).length).toBeGreaterThanOrEqual(2)
  })
})

describe('B-3：frontmatter 截断口径两视图同源', () => {
  const makeDoc = (fmBodyLen: number): string =>
    `---\n${'x'.repeat(fmBodyLen)}\n---\n\n# 标题\n`

  const frontmatterDecoCount = (doc: string): number =>
    (byClass(build(doc)).get(LIVE_CLASS_NAMES.frontmatterLine) ?? []).length

  it('结束行在扫描上限内：两视图都识别 frontmatter', async () => {
    const { frontmatterRange, FM_SCAN_LIMIT } = await import('../../src/shared/markdownDoc')
    const { splitReadingBlocks } = await import('../../src/webview/readingBlocks')
    const doc = makeDoc(FM_SCAN_LIMIT - 200)
    expect(frontmatterRange(doc)).not.toBeNull()
    expect(splitReadingBlocks(doc)[0]!.kind).toBe('frontmatter')
    expect(frontmatterDecoCount(doc)).toBe(3) // ---/body/--- 三行
  })

  it('结束行超出扫描上限：两视图一致降级（都不识别）', async () => {
    const { frontmatterRange, FM_SCAN_LIMIT } = await import('../../src/shared/markdownDoc')
    const { splitReadingBlocks } = await import('../../src/webview/readingBlocks')
    const doc = makeDoc(FM_SCAN_LIMIT + 200)
    // 截断口径上移进 frontmatterRange：找不到结束行 → null（不视为 frontmatter）
    expect(frontmatterRange(doc)).toBeNull()
    expect(splitReadingBlocks(doc)[0]!.kind).not.toBe('frontmatter')
    expect(frontmatterDecoCount(doc)).toBe(0)
  })

  const headAtLimit = '---\ntitle: before\n# ' + 'a'.repeat(8168) + '\n---'

  it('8192 边界：删掉围栏后缀恢复属性卡，再插回后缀立即撤销卡片装饰', async () => {
    const { splitReadingBlocks } = await import('../../src/webview/readingBlocks')
    const text = headAtLimit + 'suffix\nBody'
    const boundary = 8192
    expect(headAtLimit).toHaveLength(boundary)
    let state = stateWithDoc(text)
    const hasCard = () => collect(state.field(liveDecorationsField).decos)
      .some((item) => item.widget?.startsWith('FmCardHeaderWidget:'))
    const expectNoCard = () => {
      expect(state.field(liveDecorationsField)).toMatchObject({ fm: null, fmModel: null })
      expect(hasCard()).toBe(false)
    }
    expectNoCard()
    expect(splitReadingBlocks(text).map((block) => block.kind)).not.toContain('frontmatter')

    state = state.update({ changes: { from: boundary, to: boundary + 'suffix'.length } }).state
    expect(state.field(liveDecorationsField)).toMatchObject({
      fm: { start: 0, end: boundary }, fmModel: { closeTo: boundary },
    })
    expect(hasCard()).toBe(true)
    expect(splitReadingBlocks(state.doc.toString())[0]).toMatchObject({ kind: 'frontmatter', end: boundary })
    expect(setsEqual(state, buildLivePreviewDecorations(state.doc, state.selection))).toBe(true)

    state = state.update({ changes: { from: boundary, insert: 'suffix' } }).state
    expectNoCard()
    expect(setsEqual(state, buildLivePreviewDecorations(state.doc, state.selection))).toBe(true)
  })

  it('8192 边界：CRLF 的第二个字符发生编辑时也重算头区', () => {
    // Text 直接保留 CR，验证有界扫描依赖的第二个边界字符。
    const doc = Text.of((headAtLimit + '\r\nBody').split('\n'))
    let state = EditorState.create({ doc, extensions: [liveDecorationsField] })
    const lf = 8193
    expect(state.field(liveDecorationsField).fm).toEqual({ start: 0, end: 8192 })

    state = state.update({ changes: { from: lf, to: lf + 1 } }).state
    expect(state.field(liveDecorationsField).fm).toBeNull()
    state = state.update({ changes: { from: lf, insert: '\n' } }).state
    expect(state.field(liveDecorationsField).fm).toEqual({ start: 0, end: 8192 })
  })
})

// ---- HTML 注释淡化装饰（#139）----
// 呈现语义：低对比度、明显非正文、仍可读（不隐藏、不折叠、无显形逻辑——
// 内容本来就可见）。节点形态以 Lezer markdown 实测为准：行内 Comment /
// 块级 CommentBlock（裸解析器对 frontmatter 内伪节点的发射由 fm 裁剪拦截）。

describe('HTML 注释淡化（#139）：Comment / CommentBlock 发淡化 mark', () => {
  it('行内注释：节点整区间（含定界符）发 vsidian-html-comment', () => {
    const doc = '正文 <!-- 注释文字 --> 尾部'
    const set = build(doc)
    expect(coveredTexts(set, LIVE_CLASS_NAMES.htmlComment, doc)).toEqual(['<!-- 注释文字 -->'])
  })

  it('块级注释（CommentBlock，跨行）：整区间发淡化类', () => {
    const doc = '段前\n<!-- 跨行\n注释 -->\n段后'
    const set = build(doc)
    expect(coveredTexts(set, LIVE_CLASS_NAMES.htmlComment, doc)).toEqual(['<!-- 跨行\n注释 -->'])
  })

  it('同行多处注释：各自独立发射', () => {
    const doc = 'a <!-- 一 --> b <!-- 二 --> c'
    const set = build(doc)
    expect(coveredTexts(set, LIVE_CLASS_NAMES.htmlComment, doc)).toEqual(['<!-- 一 -->', '<!-- 二 -->'])
  })

  it('frontmatter 内的伪注释节点不发射（头块按源码呈现）', () => {
    const doc = '---\nnote: <!-- 伪 -->\n---\n正文'
    const set = build(doc)
    expect(coveredTexts(set, LIVE_CLASS_NAMES.htmlComment, doc)).toEqual([])
  })

  it('代码上下文（围栏/行内代码）内的字面 <!-- 无注释节点、无装饰', () => {
    const doc = '```\n<!-- 围栏内 -->\n```\n\n`<!-- 码 -->` 完'
    const set = build(doc)
    expect(coveredTexts(set, LIVE_CLASS_NAMES.htmlComment, doc)).toEqual([])
  })

  it('光标进入注释不隐藏内容（淡化常显，无显形切换）', () => {
    const doc = '正文 <!-- 注释 --> 尾部'
    const inner = doc.indexOf('注')
    const set = build(doc, { anchor: inner })
    expect(coveredTexts(set, LIVE_CLASS_NAMES.htmlComment, doc)).toEqual(['<!-- 注释 -->'])
    expect(hiddenRanges(set)).not.toContainEqual([
      doc.indexOf('<!--'), doc.indexOf('<!--') + 4,
    ])
  })
})

describe('frontmatter 卡片折叠（与代码块同交互）：装饰层语义', () => {
  const FOLD_DOC = ['---', 'title: hello', 'count: 3', '---', '', '正文段落。', ''].join('\n')

  it('折叠态：首行携带收起类、隐藏区覆盖闭合行换行、无键值格装饰；头部 widget 常驻', () => {
    const sel = EditorSelection.single(FOLD_DOC.length)
    const set = buildLivePreviewDecorations(Text.of(FOLD_DOC.split('\n')), sel, null, null, true)
    const cls = byClass(set)
    const foldedLines = cls.get('vsidian-fm-card-folded') ?? []
    expect(foldedLines.length).toBeGreaterThan(0)
    // 首行仍承担卡片顶边
    expect((cls.get('vsidian-fm-card-edge-top') ?? []).length).toBeGreaterThan(0)
    // 收起后无底边行类（闭合行已并入隐藏区）
    expect(cls.get('vsidian-fm-card-edge-bottom') ?? []).toHaveLength(0)
    // 键值格与冒号装饰不再发射
    expect(cls.get('vsidian-fm-cell') ?? []).toHaveLength(0)
    expect(cls.get('vsidian-fm-sep') ?? []).toHaveLength(0)
    // 隐藏区：从首行换行之后（标题栏独占一行）到闭合行行尾含换行（整块收起）
    const closeFrom = FOLD_DOC.indexOf('---', 4)
    const closeEnd = closeFrom + 3 + 1
    const hidden = hiddenRanges(set)
    expect(hidden).toContainEqual([4, closeEnd])
  })

  it('折叠态零写回切换：effect 事务触发增量重建，与全量折叠构建一致', () => {
    const start = EditorState.create({
      doc: FOLD_DOC,
      extensions: [liveDecorationsField, fmFoldField],
    })
    const toggled = start.update({ effects: fmFoldToggle.of(null) })
    const sel = EditorSelection.single(FOLD_DOC.length)
    const fullFolded = buildLivePreviewDecorations(Text.of(FOLD_DOC.split('\n')), sel, null, null, true)
    expect(setsEqual(toggled.state, fullFolded)).toBe(true)
    // 再切回展开：与全量展开构建一致（折叠态装饰无残留）
    const restored = toggled.state.update({ effects: fmFoldToggle.of(null) })
    const fullOpen = buildLivePreviewDecorations(
      Text.of(FOLD_DOC.split('\n')), EditorSelection.single(FOLD_DOC.length), null, null, false)
    expect(setsEqual(restored.state, fullOpen)).toBe(true)
  })

  it('折叠态不暴露源码语义保持：隐藏区即头区主体，正文装饰不受影响', () => {
    const sel = EditorSelection.single(FOLD_DOC.length)
    const set = buildLivePreviewDecorations(Text.of(FOLD_DOC.split('\n')), sel, null, null, true)
    // 正文段落的行内装饰照常在场（折叠只作用于头区）
    expect((byClass(set).get('vsidian-code-line') ?? []).length).toBe(0)
    expect(collect(set).length).toBeGreaterThan(0)
  })
})
