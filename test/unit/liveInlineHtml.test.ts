// Live 行内 HTML 装饰契约（#568/T03）：行内片段表（Lezer HTMLTag 树派生、
// 单行成型、最外层）、片段替换装饰（未触及 = 精确区间 inline replace
// widget；触及 = 源码显形，selectionTouchesRange 语义；查找命中同列）、
// frontmatter 排除、嵌套最外层唯一、兄弟片段独立显隐、widget 净化内容、
// revealInlineHtmlSourceAtCursor 目标解析。真实指针/绘制验证在 browser
// 与集成层。
// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { Compartment, EditorSelection, EditorState, type SelectionRange } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import {
  LIVE_INLINE_HTML_CLASS_NAMES,
  LiveInlineHtmlWidget,
  buildLiveInlineHtmlDecorationRanges,
  liveInlineHtml,
  liveInlineHtmlDecorations,
  liveInlineHtmlSpansField,
  revealInlineHtmlSourceAtCursor,
} from '../../src/webview/liveInlineHtml'
import { liveDecorationsField } from '../../src/webview/liveDecorations'
import { liveHtml, liveHtmlSpansField } from '../../src/webview/liveHtml'
import { HTML_FADED_SOURCE_CLASS, liveHtmlFadedSource } from '../../src/webview/htmlFadedSource'

function buildState(text: string, selection: EditorSelection) {
  return EditorState.create({
    doc: text,
    extensions: [liveDecorationsField, liveHtml, liveInlineHtml],
    selection,
  })
}

function buildDecos(
  text: string,
  selection: EditorSelection | SelectionRange,
): Array<{ from: number; to: number; widget: LiveInlineHtmlWidget }> {
  const sel = selection instanceof EditorSelection
    ? selection
    : EditorSelection.create([selection], 0)
  const state = buildState(text, sel)
  const decos = state.field(liveInlineHtmlDecorations)
  const out: Array<{ from: number; to: number; widget: LiveInlineHtmlWidget }> = []
  decos.between(0, text.length, (from, to, value) => {
    const spec = value.spec as { widget?: LiveInlineHtmlWidget }
    if (spec.widget) {
      out.push({ from, to, widget: spec.widget })
    }
  })
  return out.sort((a, b) => a.from - b.from)
}

const SPAN = '<span style="color:red">红字</span>'
const DOC = [
  '---',
  'title: 头区 <span style="color:gray">不渲染</span>',
  '---',
  '开篇 <u>下划线</u> 段落。',
  '',
  '正文：' + SPAN + ' 与 <span style="color:blue">蓝字</span> 兄弟，嵌套 <span style="color:red">a<b>bi</b>c</span> 片段，未闭合 <span style="color:red">尾巴',
  '',
  '`<span style="color:red">行内代码</span>` 字面。',
  '',
  '> 引用 <span style="color:red">q</span> 尾',
].join('\n')

const RED_FROM = DOC.indexOf(SPAN)
const RED_TO = RED_FROM + SPAN.length
const BLUE_FROM = DOC.indexOf('<span style="color:blue">')
const NESTED_FROM = DOC.indexOf('<span style="color:red">a<b>bi</b>c</span>')
const NESTED_TO = NESTED_FROM + '<span style="color:red">a<b>bi</b>c</span>'.length

describe('Live 行内片段表（Lezer HTMLTag 派生）', () => {
  it('移动光标复用片段索引，进出 HTML 时只切换显隐', () => {
    const fragment = '<u>可编辑</u>'
    const text = ['一段正文。', '', `另一段 ${fragment}。`, '', '| A | B |', '| --- | --- |',
      ...Array.from({ length: 60 }, (_, i) => `| 数据 ${i} | 纯文本 |`)].join('\n')
    const start = buildState(text, EditorSelection.single(0))
    const spans = start.field(liveInlineHtmlSpansField)
    expect(spans.map(span => span.source)).toEqual([fragment])
    expect(start.field(liveInlineHtmlDecorations).size).toBe(1)

    const inside = start.update({ selection: { anchor: text.indexOf('可编辑') } }).state
    expect(inside.field(liveDecorationsField).tree).toBe(start.field(liveDecorationsField).tree)
    expect(inside.field(liveInlineHtmlSpansField)).toBe(spans)
    expect(inside.field(liveInlineHtmlDecorations).size).toBe(0)

    const outside = inside.update({ selection: { anchor: 2 } }).state
    expect(outside.field(liveInlineHtmlSpansField)).toBe(spans)
    expect(outside.field(liveInlineHtmlDecorations).size).toBe(1)
    expect(outside.doc).toBe(start.doc)
  })

  it('成对片段进入表（from/to 为源文精确区间，含完整开闭标签）', () => {
    const spans = buildState(DOC, EditorSelection.single(0)).field(liveInlineHtmlSpansField)
    const red = spans.find((s) => s.from === RED_FROM)
    expect(red).toBeDefined()
    expect(red!.to).toBe(RED_TO)
    expect(red!.source).toBe(SPAN)
  })

  it('未闭合/孤立闭/跨行/行内代码不进表；frontmatter 区域在表但发射层排除（树解析形态）', () => {
    const spans = buildState(DOC, EditorSelection.single(0)).field(liveInlineHtmlSpansField)
    // 未闭合尾巴
    expect(spans.some((s) => s.source.startsWith('<span style="color:red">尾巴'))).toBe(false)
    // 行内代码字面
    expect(spans.some((s) => s.source.includes('行内代码'))).toBe(false)
    // frontmatter 内的 span 是否在表取决于树形态（frontmatter 不产 HTMLTag
    // ——头区按源文呈现）；无论哪种，发射层必须排除（下一条钉）
  })

  it('frontmatter 内不发射装饰（头区不产正文装饰）', () => {
    const text = '---\ntitle: 头区 <span style="color:red">x</span>\n---\n\n正文 <u>u</u>\n'
    // 头区内的 span 位于 frontmatterRange 内——发射层排除
    const fmEnd = text.indexOf('---', 4) + 3
    const items = buildDecos(text, EditorSelection.single(0))
    for (const item of items) {
      expect(item.from >= fmEnd).toBe(true)
    }
    expect(items).toHaveLength(1) // 只有正文 <u>
  })

  it('块级 HTML 区间内无行内片段（块表与行内表不重叠）', () => {
    const text = '段落 <u>x</u>\n\n<div>\n  块内 <span style="color:red">y</span>\n</div>\n'
    const state = buildState(text, EditorSelection.single(0))
    const blocks = state.field(liveHtmlSpansField)
    const inlines = state.field(liveInlineHtmlSpansField)
    expect(blocks).toHaveLength(1)
    for (const f of inlines) {
      const b = blocks[0]!
      expect(f.from < b.to && f.to > b.from).toBe(false)
    }
  })
})

describe('Live 行内片段替换装饰：显隐切换（selectionTouchesRange 语义）', () => {
  it('光标在片段外 → inline replace widget 覆盖精确区间', () => {
    const items = buildDecos(DOC, EditorSelection.single(0))
    const red = items.find((i) => i.from === RED_FROM)
    expect(red).toBeDefined()
    expect(red!.to).toBe(RED_TO)
    expect(red!.widget).toBeInstanceOf(LiveInlineHtmlWidget)
  })

  it('折叠光标进入区间（含两端边界）→ 撤下 widget 源码显形', () => {
    for (const pos of [RED_FROM, RED_FROM + 3, RED_TO]) {
      const items = buildDecos(DOC, EditorSelection.single(pos))
      expect(items.some((i) => i.from === RED_FROM)).toBe(false)
    }
  })

  it('非空选区与区间相交 → 显形（不要求包含）', () => {
    const sel = EditorSelection.range(RED_FROM - 3, RED_FROM + 4)
    expect(buildDecos(DOC, sel).some((i) => i.from === RED_FROM)).toBe(false)
  })

  it('光标完全离开 → 恢复渲染；兄弟片段独立显隐', () => {
    // 光标进入红片段：红撤下、蓝保留
    const insideRed = buildDecos(DOC, EditorSelection.single(RED_FROM + 5))
    expect(insideRed.some((i) => i.from === RED_FROM)).toBe(false)
    expect(insideRed.some((i) => i.from === BLUE_FROM)).toBe(true)
    // 光标离开全部：都恢复
    const outside = buildDecos(DOC, EditorSelection.single(2))
    expect(outside.some((i) => i.from === RED_FROM)).toBe(true)
    expect(outside.some((i) => i.from === BLUE_FROM)).toBe(true)
  })

  it('嵌套片段只发射最外层（确定性区间——内层不独立成装饰）', () => {
    const items = buildDecos(DOC, EditorSelection.single(0))
    const nested = items.find((i) => i.from === NESTED_FROM)
    expect(nested).toBeDefined()
    expect(nested!.to).toBe(NESTED_TO)
    // 内层 <b>…</b> 不独立发射
    const innerB = DOC.indexOf('<b>bi</b>', NESTED_FROM)
    expect(items.some((i) => i.from === innerB)).toBe(false)
  })

  it('多选区任一 range 命中显形（其他 range 不坍缩）', () => {
    const state = EditorState.create({
      doc: DOC,
      extensions: [
        EditorState.allowMultipleSelections.of(true),
        liveDecorationsField,
        liveHtml,
        liveInlineHtml,
      ],
      selection: EditorSelection.create([
        EditorSelection.range(0, 0),
        EditorSelection.range(RED_FROM + 2, RED_FROM + 2),
      ], 1),
    })
    const decos = state.field(liveInlineHtmlDecorations)
    let redPresent = false
    decos.between(0, DOC.length, (from) => {
      if (from === RED_FROM) redPresent = true
    })
    expect(redPresent).toBe(false)
    // 选区本身两 range 保持
    expect(state.selection.ranges).toHaveLength(2)
  })

  it('查找/锚点命中（hitIntersectsRange）驱动显形：命中片段撤下、未命中保留', () => {
    const spans = buildState(DOC, EditorSelection.single(0)).field(liveInlineHtmlSpansField)
    const withHits = buildLiveInlineHtmlDecorationRanges(
      EditorSelection.single(0), spans, null, null,
      [{ from: RED_FROM + 2, to: RED_FROM + 6 }],
    )
    expect(withHits.some((r) => r.from === RED_FROM)).toBe(false)
    expect(withHits.some((r) => r.from === BLUE_FROM)).toBe(true)
    // 零宽命中按点闭端触界（命中起点落在片段边界也算）
    const edgeHits = buildLiveInlineHtmlDecorationRanges(
      EditorSelection.single(0), spans, null, null,
      [{ from: RED_TO, to: RED_TO }],
    )
    expect(edgeHits.some((r) => r.from === RED_FROM)).toBe(false)
  })

  it('widget eq 语义（source/from/to/docScope 同键复用）', () => {
    const a = new LiveInlineHtmlWidget('<u>x</u>', 10, 18, 'doc')
    const b = new LiveInlineHtmlWidget('<u>x</u>', 10, 18, 'doc')
    const c = new LiveInlineHtmlWidget('<u>x</u>', 10, 18, null)
    expect(a.eq(b)).toBe(true)
    expect(a.eq(c)).toBe(false)
  })

  it('widget toDOM：宿主类名、净化内容（行内颜色元素）、源码区间 dataset、docScope', () => {
    const view = new EditorView({ state: buildState(DOC, EditorSelection.single(0)), parent: document.body })
    try {
      // 按 dataset 定位红片段宿主（行内可有多个片段——不假设 DOM 首个）
      const hosts = Array.from(view.dom.querySelectorAll<HTMLElement>(`.${LIVE_INLINE_HTML_CLASS_NAMES.host}`))
      const host = hosts.find((h) => h.dataset['vsidianHtmlFrom'] === String(RED_FROM)) ?? null
      expect(host).not.toBeNull()
      expect(host!.dataset['vsidianHtmlTo']).toBe(String(RED_TO))
      const colored = host!.querySelector<HTMLElement>('span[style*="color:red"]')
      expect(colored).not.toBeNull()
      expect(colored!.textContent).toBe('红字')
      // docScope 消费 T02 通道（facet 注入缺省 null——主文由视图装配层挂 'doc'）
      const bare = new LiveInlineHtmlWidget(SPAN, 0, SPAN.length, null)
      const bareContent = bare.toDOM().querySelector(`.${LIVE_INLINE_HTML_CLASS_NAMES.content}`) as HTMLElement
      expect(bareContent.dataset['vsidianDocScope']).toBeUndefined()
      const scoped = new LiveInlineHtmlWidget(SPAN, 0, SPAN.length, 'doc')
      const scopedContent = scoped.toDOM().querySelector(`.${LIVE_INLINE_HTML_CLASS_NAMES.content}`) as HTMLElement
      expect(scopedContent.dataset['vsidianDocScope']).toBe('doc')
    } finally {
      view.destroy()
    }
  })

  it('widget 不吞事件（ignoreEvent=false——点击进入源码的规格前提）', () => {
    const w = new LiveInlineHtmlWidget('<u>x</u>', 0, 8, 'doc')
    expect(w.ignoreEvent()).toBe(false)
  })

  it('危险内容在 widget DOM 中被净化（负向：script/事件/伪造锚点不进场）', () => {
    const evil = '<span onclick="evil()" style="color:red" data-vsidian-src-start="1">x</span><script>bad()</script>'
    const w = new LiveInlineHtmlWidget(evil, 0, evil.length, 'doc')
    const dom = w.toDOM()
    expect(dom.querySelector('script')).toBeNull()
    expect(dom.querySelector('[onclick]')).toBeNull()
    expect(dom.querySelector('[data-vsidian-src-start]')).toBeNull()
    expect(dom.textContent).toContain('x')
  })

  it('#571（T06）widget destroy：行内媒体立即释放（显形撤下后无持续播放）', () => {
    const src = '<audio src="https://cdn/t.mp3" controls></audio>'
    const w = new LiveInlineHtmlWidget(src, 0, src.length, 'doc')
    const dom = w.toDOM()
    const audio = dom.querySelector('audio')!
    const pause = vi.spyOn(audio, 'pause')
    const load = vi.spyOn(audio, 'load')
    w.destroy(dom)
    expect(pause).toHaveBeenCalledTimes(1)
    expect(load).toHaveBeenCalledTimes(1)
    expect(audio.getAttribute('src')).toBe(null)
  })
})

describe('revealInlineHtmlSourceAtCursor：编辑当前 HTML 源码（行内目标）', () => {
  it('光标在行内片段内 → 选中该片段完整源码区间', () => {
    const view = new EditorView({ state: buildState(DOC, EditorSelection.single(RED_FROM + 4)), parent: document.body })
    try {
      expect(revealInlineHtmlSourceAtCursor(view)).toBe(true)
      expect(view.state.selection.main.anchor).toBe(RED_FROM)
      expect(view.state.selection.main.head).toBe(RED_TO)
    } finally {
      view.destroy()
    }
  })

  it('光标在片段端点（含边界）也命中', () => {
    const view = new EditorView({ state: buildState(DOC, EditorSelection.single(RED_TO)), parent: document.body })
    try {
      expect(revealInlineHtmlSourceAtCursor(view)).toBe(true)
      expect(view.state.selection.main.from).toBe(RED_FROM)
      expect(view.state.selection.main.to).toBe(RED_TO)
    } finally {
      view.destroy()
    }
  })

  it('光标不在任何行内片段 → 静默不动作', () => {
    const view = new EditorView({ state: buildState(DOC, EditorSelection.single(2)), parent: document.body })
    try {
      expect(revealInlineHtmlSourceAtCursor(view)).toBe(false)
      expect(view.state.selection.main.head).toBe(2)
    } finally {
      view.destroy()
    }
  })
})

describe('#576 评审 P2-5：前文语法变化（围栏开闭）使行内片段重分类——增量窗口外不残留/不缺失', () => {
  it('文首形成围栏：行内片段重分类为代码字面，旧片段条目不残留', () => {
    const state = buildState('前 <span style="color:red">x</span> 后\n\n尾段\n', EditorSelection.single(0))
    expect(state.field(liveInlineHtmlSpansField)).toHaveLength(1)
    const next = state.update({ changes: { from: 0, insert: '```\n' } }).state
    expect(next.field(liveInlineHtmlSpansField)).toHaveLength(0)
  })

  it('拆除文首围栏：行内片段重新出现', () => {
    const state = buildState('```\n前 <span style="color:red">x</span> 后\n\n尾段\n', EditorSelection.single(0))
    expect(state.field(liveInlineHtmlSpansField)).toHaveLength(0)
    const next = state.update({ changes: { from: 0, to: 4 } }).state
    expect(next.field(liveInlineHtmlSpansField)).toHaveLength(1)
  })
})

describe('#576 二轮复审：段内上下文变化（InlineCode ↔ HTML 片段）的行级失效', () => {
  it('插入反引号成行内代码吞掉 span——旧片段不残留（顶层签名不变）', () => {
    const text = 'prefix text <span>x</span> `tail'
    const state = buildState(text, EditorSelection.single(7))
    expect(state.field(liveInlineHtmlSpansField)).toHaveLength(1)
    const next = state.update({ changes: { from: 7, insert: '`' } }).state
    expect(next.field(liveInlineHtmlSpansField)).toHaveLength(0)
  })

  it('删除起始反引号：行内代码解体后片段恢复（窗口覆盖新片段位置）', () => {
    const text = 'prefix `text <span>x</span> `tail'
    const state = buildState(text, EditorSelection.single(7))
    expect(state.field(liveInlineHtmlSpansField)).toHaveLength(0)
    const next = state.update({ changes: { from: 7, to: 8 } }).state
    expect(next.field(liveInlineHtmlSpansField)).toHaveLength(1)
  })

  it('嵌套吸收：新外层 span 吸收旧片段——表不产重叠装饰（只留最外层）', () => {
    const text = 'a mid <b>x</b> tail</span>'
    const state = buildState(text, EditorSelection.single(2))
    expect(state.field(liveInlineHtmlSpansField)).toHaveLength(1)
    const next = state.update({ changes: { from: 2, insert: '<span>' } }).state
    const spans = next.field(liveInlineHtmlSpansField)
    expect(spans).toHaveLength(1)
    expect(next.doc.sliceString(spans[0].from, spans[0].to)).toBe('<span>mid <b>x</b> tail</span>')
  })
})

describe('#576 三轮复审：跨行 code span 状态的容器级传播（增量窗口）', () => {
  it('前行插入开串反引号：后行片段被跨行 code span 吞掉（不残留）', () => {
    // 行 2 的孤立闭串反引号不配对 → span 是片段；行 1 加开串后跨行配对吞掉它
    const text = 'a start\n<span>x</span> end` z'
    const state = buildState(text, EditorSelection.single(2))
    expect(state.field(liveInlineHtmlSpansField)).toHaveLength(1)
    const next = state.update({ changes: { from: 2, insert: '`' } }).state
    expect(next.field(liveInlineHtmlSpansField)).toHaveLength(0)
  })

  it('前行删除开串反引号：后行片段恢复（新行文本无相关字符——旧文本判定）', () => {
    const text = 'a `start\n<span>x</span> end` z'
    const state = buildState(text, EditorSelection.single(2))
    expect(state.field(liveInlineHtmlSpansField)).toHaveLength(0)
    const next = state.update({ changes: { from: 2, to: 3 } }).state
    expect(next.field(liveInlineHtmlSpansField)).toHaveLength(1)
  })

  it('删除近闭串：开串改配更远闭串，隔行片段被吞掉（容器前向传播）', () => {
    // 行 2 的闭串先闭；删除它后开串改配行 3 末的闭串 → code span 吞掉行 3 的 span
    const text = 'a `x\ny` tail\n<span>ok</span> end` z'
    const state = buildState(text, EditorSelection.single(4))
    expect(state.field(liveInlineHtmlSpansField)).toHaveLength(1)
    const next = state.update({ changes: { from: 6, to: 7 } }).state
    expect(next.field(liveInlineHtmlSpansField)).toHaveLength(0)
  })
})

describe('#576 三轮复审 P2-2：缩进代码行的增量（行末上下文定位）', () => {
  it('缩进代码行内键入标签：不产片段（块起点在缩进之后，行首点查不到）', () => {
    const state = buildState('    a ', EditorSelection.single(6))
    expect(state.field(liveInlineHtmlSpansField)).toHaveLength(0)
    const next = state.update({ changes: { from: 6, insert: '<span>x</span>' } }).state
    expect(next.field(liveInlineHtmlSpansField)).toHaveLength(0)
  })
})

describe('#576 三轮复审 P3：装饰层引用短路接到生产链（docChanged 不变集返回旧引用）', () => {
  it('纯文尾键击（片段表与触及集均无变化）：装饰集引用不变（等价集保持引用）', () => {
    const state = buildState('a <span>x</span> b\ntail', EditorSelection.single(17))
    expect(state.field(liveInlineHtmlSpansField)).toHaveLength(1)
    const before = state.field(liveInlineHtmlDecorations)
    const next = state.update({ changes: { from: 17, insert: 'z' } }).state
    expect(next.field(liveInlineHtmlSpansField)).toBe(state.field(liveInlineHtmlSpansField))
    const after = next.field(liveInlineHtmlDecorations)
    expect(after).toBe(before)
  })
})

describe('#576 四轮复审 P2-1：闭串编辑对容器前文的反向影响（窗口双向扩）', () => {
  it('删除容器末闭串：code span 解体，前文片段恢复（与新建状态一致）', () => {
    const text = 'a `start\nb <span>x</span>\nend`'
    const state = buildState(text, EditorSelection.single(4))
    expect(state.field(liveInlineHtmlSpansField)).toHaveLength(0)
    const next = state.update({ changes: { from: 29, to: 30 } }).state
    expect(next.field(liveInlineHtmlSpansField)).toHaveLength(1)
  })

  it('末行插入闭反引号（容器末端之内）：前文片段被跨行 code span 吞掉', () => {
    const text = 'a `start\nb <span>x</span> tail\nend'
    const state = buildState(text, EditorSelection.single(28))
    expect(state.field(liveInlineHtmlSpansField)).toHaveLength(1)
    // 插在末字母 d 之前（容器末端之内——不触发顶层边界失配的偶然全扫）
    const next = state.update({ changes: { from: 33, insert: '`' } }).state
    expect(next.field(liveInlineHtmlSpansField)).toHaveLength(0)
  })
})

describe('#576 四轮复审 P2-4：嵌套容器内部块级重分类（编辑点祖先链守卫）', () => {
  it('删除文首 "> "：内层引用解体、span 行进入围栏——旧片段不残留', () => {
    const text = '> > ```html\n> a <span>x</span>\n> ```'
    const state = buildState(text, EditorSelection.single(4))
    expect(state.field(liveInlineHtmlSpansField)).toHaveLength(1)
    const next = state.update({ changes: { from: 0, to: 2 } }).state
    expect(next.field(liveInlineHtmlSpansField)).toHaveLength(0)
  })

  it('文首插入 "> "：围栏内 span 行成为正文段落——片段重新出现', () => {
    const text = '> ```html\n> a <span>x</span>\n> ```'
    const state = buildState(text, EditorSelection.single(4))
    expect(state.field(liveInlineHtmlSpansField)).toHaveLength(0)
    const next = state.update({ changes: { from: 0, insert: '> ' } }).state
    expect(next.field(liveInlineHtmlSpansField)).toHaveLength(1)
  })
})

describe('#576 五轮复审 P2-3：围栏范围扩张（祖先链名同构但块范围改变）', () => {
  it('引用内开围栏 3→4 个反引号：闭围栏失配、FencedCode 扩张吞后文——增量结果与新建状态一致（0 片段）', () => {
    const text = '> ```\n> ```\n> a <span>x</span>'
    const state = buildState(text, EditorSelection.single(4))
    expect(state.field(liveInlineHtmlSpansField)).toHaveLength(1)
    // offset 3 插入反引号：编辑点新旧祖先链名序列相同（CodeMark>FencedCode
    // >Blockquote>Document），但 FencedCode 从 [2,11) 扩张到 [2,31)——
    // 名同构不是窗口外结构不变的充分条件，须对照映射范围
    const next = state.update({ changes: { from: 3, insert: '`' } }).state
    expect(next.field(liveInlineHtmlSpansField)).toHaveLength(0)
    // 新文档全量路径同款结果（增量 = 全量）
    expect(buildState('> ````\n> ```\n> a <span>x</span>', EditorSelection.single(4))
      .field(liveInlineHtmlSpansField)).toHaveLength(0)
  })

  it('反向删除第 4 个反引号：围栏收缩、span 恢复正文——片段重新出现', () => {
    const text = '> ````\n> ```\n> a <span>x</span>'
    const state = buildState(text, EditorSelection.single(4))
    expect(state.field(liveInlineHtmlSpansField)).toHaveLength(0)
    const next = state.update({ changes: { from: 3, to: 4 } }).state
    expect(next.field(liveInlineHtmlSpansField)).toHaveLength(1)
  })
})

describe('#743 源码淡显（行内片段）', () => {
  const ANCHOR = '<a id="x"></a>'

  it('开关开且片段隐身 → 行内宿主内有纯文本副本；开关关或有可见输出 → 无副本；eq 随开关区分', () => {
    expect(new LiveInlineHtmlWidget(ANCHOR, 0, ANCHOR.length, 'doc').toDOM()
      .querySelector(`.${HTML_FADED_SOURCE_CLASS}`), '开关关：与现状一致').toBeNull()
    const on = new LiveInlineHtmlWidget(ANCHOR, 0, ANCHOR.length, 'doc', true).toDOM()
    const copy = on.querySelector(`.${HTML_FADED_SOURCE_CLASS}`)!
    expect(copy, '隐身片段有淡显副本').not.toBeNull()
    expect(copy.textContent, '副本即片段源码原文').toBe(ANCHOR)
    expect(copy.closest(`.${LIVE_INLINE_HTML_CLASS_NAMES.host}`), '副本在行内宿主内').toBe(on)
    expect(on.querySelector('#x'), '渲染结果本身不变（空锚点照旧在）').not.toBeNull()
    const visible = '<span>文字</span>'
    expect(new LiveInlineHtmlWidget(visible, 0, visible.length, 'doc', true).toDOM()
      .querySelector(`.${HTML_FADED_SOURCE_CLASS}`), '有可见输出不淡显').toBeNull()
    expect(new LiveInlineHtmlWidget(ANCHOR, 0, ANCHOR.length, 'doc', true)
      .eq(new LiveInlineHtmlWidget(ANCHOR, 0, ANCHOR.length, 'doc'))).toBe(false)
    expect(new LiveInlineHtmlWidget(ANCHOR, 0, ANCHOR.length, 'doc', true)
      .eq(new LiveInlineHtmlWidget(ANCHOR, 0, ANCHOR.length, 'doc', true))).toBe(true)
  })

  it('点击行内淡显副本 = 选中完整源码并显形（与行内片段普通点击同一执行体）', () => {
    const text = `前文 ${ANCHOR} 后文`
    const from = text.indexOf(ANCHOR)
    const state = EditorState.create({
      doc: text,
      extensions: [liveDecorationsField, liveHtml, liveInlineHtml, liveHtmlFadedSource(true)],
      selection: EditorSelection.single(0),
    })
    const view = new EditorView({ state, parent: document.body })
    try {
      const copy = view.dom.querySelector(`.${HTML_FADED_SOURCE_CLASS}`)!
      expect(copy, '淡显副本在场').toBeTruthy()
      copy.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }))
      expect(view.state.selection.main.from).toBe(from)
      expect(view.state.selection.main.to).toBe(from + ANCHOR.length)
      expect(view.dom.querySelector(`.${LIVE_INLINE_HTML_CLASS_NAMES.host}`), '显形后行内 widget 撤下').toBeNull()
    } finally {
      view.destroy()
    }
  })

  it('#743 第4轮：行内热切换保留可见与隐身片段的原生内容', () => {
    const compartment = new Compartment()
    const view = new EditorView({
      state: EditorState.create({
        doc: `前文 <span id="inline-visible">可见</span> 与 ${ANCHOR} 后文`,
        extensions: [liveDecorationsField, liveHtml, liveInlineHtml, compartment.of(liveHtmlFadedSource(false))],
      }),
      parent: document.body,
    })
    try {
      const visible = view.dom.querySelector('#inline-visible')!
      const anchor = view.dom.querySelector('#x')!
      for (const on of [true, false]) {
        view.dispatch({ effects: compartment.reconfigure(liveHtmlFadedSource(on)) })
        expect(view.dom.querySelector('#inline-visible')).toBe(visible)
        expect(view.dom.querySelector('#x')).toBe(anchor)
        expect(view.dom.querySelectorAll(`.${HTML_FADED_SOURCE_CLASS}`)).toHaveLength(on ? 1 : 0)
      }
    } finally {
      view.destroy()
    }
  })

  it('行内装饰随开关 facet 重建（Compartment 热重配）：关 → 无，开 → 有带淡显的 widget，再关 → 撤下', () => {
    const text = `前文 ${ANCHOR} 后文`
    const compartment = new Compartment()
    const make = (on: boolean) => EditorState.create({
      doc: text,
      extensions: [liveDecorationsField, liveHtml, liveInlineHtml, compartment.of(liveHtmlFadedSource(on))],
      selection: EditorSelection.single(0),
    })
    const fadedCount = (state: EditorState) => {
      let count = 0
      state.field(liveInlineHtmlDecorations).between(0, text.length, (_from, _to, value) => {
        if ((value.spec as { widget?: LiveInlineHtmlWidget }).widget?.faded) count += 1
      })
      return count
    }
    const off = make(false)
    expect(fadedCount(off)).toBe(0)
    const on = off.update({ effects: compartment.reconfigure(liveHtmlFadedSource(true)) }).state
    expect(fadedCount(on), '开后装饰重建出带淡显的 widget').toBe(1)
    const offAgain = on.update({ effects: compartment.reconfigure(liveHtmlFadedSource(false)) }).state
    expect(fadedCount(offAgain), '再关后撤下').toBe(0)
  })
})
