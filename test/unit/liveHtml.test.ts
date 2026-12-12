// Live 块级 HTML 装饰契约（#567/T02）：html 块表（Lezer HTMLBlock 派生、
// 容器/代码/frontmatter 排除）、片段替换装饰（未触及 = inline replace
// widget；触及 = 源码显形，selectionTouchesRange 语义）、纯 <style> 块
// 恒不发射（源码常显不占位，Q6A）、「编辑当前 HTML 源码」操作的目标解析
// （命中当前片段后选中完整源码区间）。真实指针/绘制验证在 browser 与
// 集成层。
// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { Compartment, EditorSelection, EditorState, type SelectionRange } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import {
  LIVE_HTML_CLASS_NAMES,
  LIVE_HTML_FRAME_CLASS_NAMES,
  LiveHtmlWidget,
  domSelectionInHtmlGuard,
  htmlGuardSelection,
  htmlKeyboardGuardAction,
  htmlLinkClickIsClean,
  isHtmlGuardControlTarget,
  isHtmlGuardLinkTarget,
  liveHtml,
  liveHtmlDecorations,
  liveHtmlDocScope,
  liveHtmlSpansField,
  liveHtmlWidgetDeco,
  prepareHtmlWidgetContent,
  revealHtmlSourceAtCursor,
} from '../../src/webview/liveHtml'
import { LiveInlineHtmlWidget } from '../../src/webview/liveInlineHtml'
import {
  HTML_FADED_SOURCE_CLASS,
  liveHtmlFadedSource,
  liveHtmlFadedSourceOf,
} from '../../src/webview/htmlFadedSource'
import { NATIVE_EMBED_SCOPE_ATTR } from '../../src/shared/docStyle'
import { liveDecorationsField } from '../../src/webview/liveDecorations'
import { isPureStyleHtmlBlock } from '../../src/shared/htmlBlock'
import * as htmlLex from '../../src/shared/htmlInline'

function buildState(text: string, selection: EditorSelection) {
  return EditorState.create({
    doc: text,
    extensions: [liveDecorationsField, liveHtml],
    selection,
  })
}

/** 等待一次实际测量，不把 DOM 已获焦当作布局交接结束。 */
function afterEditorMeasure(view: EditorView): Promise<void> {
  return new Promise<void>((resolve) => view.requestMeasure({ read: () => null, write: () => resolve() }))
}

/** 装饰观测：StateField 直驱（跨行 replace 只能来自 StateField 的 CM6 约束）；
 *  便捷接受单 range（EditorSelection.range 产物——内部包成单 range 选区） */
function buildDecos(
  text: string,
  selection: EditorSelection | SelectionRange,
): Array<{ from: number; to: number; widget: LiveHtmlWidget }> {
  const sel = selection instanceof EditorSelection
    ? selection
    : EditorSelection.create([selection], 0)
  const state = buildState(text, sel)
  const decos = state.field(liveHtmlDecorations)
  const out: Array<{ from: number; to: number; widget: LiveHtmlWidget }> = []
  decos.between(0, text.length, (from, to, value) => {
    const spec = value.spec as { widget?: LiveHtmlWidget }
    if (spec.widget) {
      out.push({ from, to, widget: spec.widget })
    }
  })
  return out.sort((a, b) => a.from - b.from)
}

const TABLE_BLOCK = [
  '<table>',
  '  <tr>',
  '    <td colspan="2" rowspan="3">合并</td>',
  '    <td>普通</td>',
  '  </tr>',
  '</table>',
].join('\n')

const DOC = [
  '前文段。',
  '',
  TABLE_BLOCK,
  '',
  '中间段。',
  '',
  '<style>',
  '.x { color: red; }',
  '</style>',
  '',
  '尾段。',
].join('\n')

const HTML_FROM = DOC.indexOf('<table>')
const HTML_TO = HTML_FROM + TABLE_BLOCK.length
const STYLE_FROM = DOC.indexOf('<style>')

describe('Live HTML 块表（Lezer HTMLBlock 派生）', () => {
  it('光标移动复用块表；外部键入不重新词法扫描未变的原生内块', () => {
    const text = 'Outside\n\n<div align="center">\n\n<table><tr><td><div>Native</div></td></tr></table>\n\n# Heading\n\n</div>'
    const state = buildState(text, EditorSelection.single(2))
    const lexer = vi.spyOn(htmlLex, 'matchHtmlTagAt')
    try {
      const moved = state.update({ selection: { anchor: 3 } }).state
      expect(moved.field(liveHtmlSpansField)).toBe(state.field(liveHtmlSpansField))
      const edited = moved.update({ changes: { from: 2, to: 3, insert: 'X' } }).state
      expect(edited.field(liveHtmlSpansField)).toHaveLength(3)
      expect(edited.facet(EditorView.blockWrappers).some((ranges) => typeof ranges !== 'function' && ranges.size === 1)).toBe(true)
      expect(lexer).not.toHaveBeenCalled()
    } finally {
      lexer.mockRestore()
    }
  })
  it('顶层 html 块进入表（from/to 为源文精确区间）', () => {
    const spans = buildState(DOC, EditorSelection.single(0)).field(liveHtmlSpansField)
    const table = spans.find((s) => s.from === HTML_FROM)
    expect(table).toBeDefined()
    expect(table!.to).toBe(HTML_TO)
    expect(table!.source).toBe(TABLE_BLOCK)
  })

  it('纯 <style> 块进入表但恒不发射装饰（源码常显不占位）', () => {
    const spans = buildState(DOC, EditorSelection.single(0)).field(liveHtmlSpansField)
    const style = spans.find((s) => s.from === STYLE_FROM)
    expect(style).toBeDefined()
    expect(isPureStyleHtmlBlock(style!.source)).toBe(true)
    // 光标远离两块：style 块不发射、table 块发射
    const items = buildDecos(DOC, EditorSelection.single(0))
    expect(items).toHaveLength(1)
    expect(items[0]!.from).toBe(HTML_FROM)
  })

  it('围栏代码/引用内不产 html 块表条目', () => {
    const text = '```\n<div>围栏内</div>\n```\n\n> <div>引用内</div>\n'
    const spans = buildState(text, EditorSelection.single(0)).field(liveHtmlSpansField)
    expect(spans).toHaveLength(0)
  })
})

describe('Live HTML 片段替换装饰：显隐切换', () => {
  it.each(['', ' <!-- 尾注 -->'])('闭标签后的相邻折叠区、原生块和 Markdown 标题各自呈现：%j', (tail) => {
    const source = (name: string) => `<details><summary>${name}</summary>\n\n1. **${name}正文**\n\n</details>`
    const text = `前文\n\n${source('甲')}${tail}\n${source('乙')}${tail}\n### 外部标题\n\n<hr>`
    const items = buildDecos(text, EditorSelection.single(0))
    expect(items.map(item => text.slice(item.from, item.to))).toEqual([source('甲') + tail, source('乙') + tail, '<hr>'])
    const tree = buildState(text, EditorSelection.single(0)).field(liveDecorationsField).tree
    expect(tree.topNode.getChild('ATXHeading3')?.from).toBe(text.indexOf('### 外部标题'))
  })

  it('闭标签所在的原生余块即使含前置 HTML，也不吞掉紧随的 Markdown 标题', () => {
    const source = '<details><summary>展开</summary>\n\n1. 正文\n\n<p>原生段落</p>\n</details>'
    const text = `前文\n\n${source}\n### 外部标题`
    const state = buildState(text, EditorSelection.single(0))
    expect(state.field(liveDecorationsField).tree.topNode.getChild('ATXHeading3')?.from).toBe(text.indexOf('### 外部标题'))
    const [item] = buildDecos(text, EditorSelection.single(0))
    expect(text.slice(item!.from, item!.to)).toBe(source)
    expect(item!.widget.toDOM().querySelector('details p')?.textContent).toBe('原生段落')
  })

  it('闭标签同行的原生横线保留，下一行独立成 Markdown 标题', () => {
    const source = '<details><summary>展开</summary>\n\n1. 正文\n\n</details><hr>'
    const text = `前文\n\n${source}\n### 外部标题\n<hr>`
    const state = buildState(text, EditorSelection.single(0))
    expect(state.field(liveDecorationsField).tree.topNode.getChild('ATXHeading3')?.from).toBe(text.indexOf('### 外部标题'))
    expect(buildDecos(text, EditorSelection.single(0)).map(item => text.slice(item.from, item.to))).toEqual([source, '<hr>'])
  })

  it('修改远处开标签使配对失效时，增量解析与重新打开同文一致', () => {
    const text = `前文\n\n<details><summary>展开</summary>\n\n${'一段说明。\n\n'.repeat(80)}<p>原生</p>\n</details>\n### 后文`
    const state = buildState(text, EditorSelection.single(0))
    const start = text.indexOf('<details>')
    const edited = state.update({ changes: { from: start + 1, to: start + 8, insert: 'article' } }).state
    const reopened = buildState(edited.doc.toString(), EditorSelection.single(0))
    expect(edited.field(liveDecorationsField).tree.toString()).toBe(reopened.field(liveDecorationsField).tree.toString())
  })

  it('跨空行的 details 作为一个含 Markdown 正文的片段进入源码', () => {
    const source = '<details>\n<summary>标题</summary>\n\n1. **内容**\n\n</details>'
    const text = `前文\n\n${source}\n后文`
    const [item, ...others] = buildDecos(text, EditorSelection.single(0))
    expect(others).toHaveLength(0)
    expect(text.slice(item!.from, item!.to)).toBe(source)
    expect(item!.widget.toDOM().querySelector('details ol strong')?.textContent).toBe('内容')
    expect(buildDecos(text, EditorSelection.single(text.indexOf('内容')))).toHaveLength(0)
  })

  it.each(['[ref]: guide.md "说明"', '> [ref]:\n> guide.md\n> "说明"'])('配对容器解析文档级引用，任务锚点是全文坐标：%j', (definition) => {
    const source = '<details><summary>展开</summary>\n\n- [ ] [读说明][ref]\n\n</details>'
    const text = `前文 😀\n\n${source}\n\n${definition}`
    const element = buildDecos(text, EditorSelection.single(0))[0]!.widget.toDOM()
    expect(element.querySelector('details li a')?.getAttribute('href')).toBe('guide.md')
    expect(element.querySelector('details li input')?.getAttribute('data-vsidian-src-start')).toBe(String(text.indexOf('[ ]')))
  })

  it('光标在块外 → inline replace widget 覆盖精确区间', () => {
    const items = buildDecos(DOC, EditorSelection.single(0))
    expect(items[0]!.from).toBe(HTML_FROM)
    expect(items[0]!.to).toBe(HTML_TO)
    expect(items[0]!.widget).toBeInstanceOf(LiveHtmlWidget)
  })

  it('折叠光标进入区间（含两端边界）→ 撤下 widget 源码显形', () => {
    for (const pos of [HTML_FROM, HTML_FROM + 3, HTML_TO]) {
      expect(buildDecos(DOC, EditorSelection.single(pos))).toHaveLength(0)
    }
  })

  it('非空选区与区间相交 → 显形（不要求包含）', () => {
    // 从块前选到块中间
    const sel = EditorSelection.range(HTML_FROM - 5, HTML_FROM + 4)
    expect(buildDecos(DOC, sel)).toHaveLength(0)
  })

  it('非空选区横跨整块（跨块选择）→ 显形且区间外端点不扩选', () => {
    const sel = EditorSelection.range(HTML_FROM - 6, HTML_TO + 2)
    expect(buildDecos(DOC, sel)).toHaveLength(0)
    // 选区保持原样由 CM6 selection 语义承担——此处钉装饰不发射即可
  })

  it('光标完全离开 → 恢复渲染（widget 重新在场）', () => {
    const inside = buildDecos(DOC, EditorSelection.single(HTML_FROM + 4))
    expect(inside).toHaveLength(0)
    const outside = buildDecos(DOC, EditorSelection.single(HTML_TO + 10))
    expect(outside).toHaveLength(1)
    expect(outside[0]!.from).toBe(HTML_FROM)
  })

  it('多选区任一 range 命中显形（其他 range 不坍缩——谓词按任一命中判定）', () => {
    const state = EditorState.create({
      doc: DOC,
      extensions: [
        EditorState.allowMultipleSelections.of(true),
        liveDecorationsField,
        liveHtml,
      ],
      selection: EditorSelection.create([
        EditorSelection.range(0, 0),
        EditorSelection.range(HTML_FROM + 2, HTML_FROM + 2),
      ], 1),
    })
    expect(state.field(liveHtmlDecorations).size).toBe(0)
  })

  it('widget eq 语义（source/from/to/docScope 同键复用）', () => {
    const a = new LiveHtmlWidget('<div>x</div>', 10, 20, 'doc')
    const b = new LiveHtmlWidget('<div>x</div>', 10, 20, 'doc')
    const c = new LiveHtmlWidget('<div>x</div>', 10, 20, null)
    expect(a.eq(b)).toBe(true)
    expect(a.eq(c)).toBe(false)
  })

  it('widget toDOM：宿主类名、净化内容、源码区间 dataset（点击拦截的目标面）', () => {
    const view = new EditorView({ state: buildState(DOC, EditorSelection.single(0)), parent: document.body })
    try {
      const host = view.dom.querySelector<HTMLElement>(`.${LIVE_HTML_CLASS_NAMES.host}`)
      expect(host).not.toBeNull()
      expect(host!.dataset['vsidianHtmlFrom']).toBe(String(HTML_FROM))
      expect(host!.dataset['vsidianHtmlTo']).toBe(String(HTML_TO))
      // 净化内容：table 原生语义 DOM（非转义文本）
      expect(host!.querySelector('table')).not.toBeNull()
      expect(host!.querySelector('td[colspan="2"][rowspan="3"]')).not.toBeNull()
      // 右上角编辑按钮（复用图形块按钮族，仅 edit）
      expect(host!.querySelector('.vsidian-graphic-chrome-edit')).not.toBeNull()
      expect(host!.querySelector('.vsidian-graphic-chrome-popup')).toBeNull()
    } finally {
      view.destroy()
    }
  })

  it('#742 渲染区点击保护：渲染内容上的事件一律不进编辑器管线（ignoreEvent=true）', () => {
    const w = new LiveHtmlWidget('<div><details open><summary>标题</summary><p id="p">正文</p></details></div>', 0, 60, 'doc')
    const dom = w.toDOM()
    const on = (el: EventTarget | null): Event => ({ target: el }) as unknown as Event
    expect(w.ignoreEvent(on(dom.querySelector('#p')))).toBe(true)
    expect(w.ignoreEvent(on(dom.querySelector('summary')))).toBe(true)
    // selectionchange 等目标为 document 的事件：锚点落在本 widget 内时同样不进管线
    expect(w.ignoreEvent(on(document))).toBe(true)
    expect(w.ignoreEvent(on(null))).toBe(true)
    expect(w.ignoreEvent()).toBe(true)
  })

  it('#742 编辑按钮组交给编辑器管线（ignoreEvent=false）；嵌入卡内部不进外层管线（ignoreEvent=true——卡片自持交互，#567 起口径）', () => {
    const w = new LiveHtmlWidget('<div>x</div>', 0, 11, 'doc')
    const dom = w.toDOM()
    const on = (el: EventTarget | null): Event => ({ target: el }) as unknown as Event
    expect(w.ignoreEvent(on(dom.querySelector('.vsidian-graphic-chrome-edit')))).toBe(false)
    const embed = document.createElement('div')
    embed.setAttribute(NATIVE_EMBED_SCOPE_ATTR, '')
    embed.innerHTML = '<span>卡片内</span>'
    dom.querySelector(`.${LIVE_HTML_CLASS_NAMES.content}`)!.append(embed)
    expect(w.ignoreEvent(on(embed)), '嵌入卡根元素：事件不进外层编辑器管线').toBe(true)
    expect(w.ignoreEvent(on(embed.firstElementChild)), '嵌入卡内部子元素同样不进').toBe(true)
  })

  it('#742 嵌套三层（块 → 嵌入卡 → 卡内 Live 的块）：卡内块的事件不进外层管线（含卡内块的编辑按钮与淡显副本），后者归卡内自己的编辑器', () => {
    const view = new EditorView({ state: buildState(DOC, EditorSelection.single(0)), parent: document.body })
    try {
      let outer: LiveHtmlWidget | undefined
      view.state.field(liveHtmlDecorations).between(0, view.state.doc.length, (_from, _to, value) => {
        const spec = value.spec as { widget?: LiveHtmlWidget }
        if (spec.widget) outer = spec.widget
      })
      const card = document.createElement('div')
      card.setAttribute(NATIVE_EMBED_SCOPE_ATTR, '')
      // 卡内块取隐身片段（空锚点）且开关开——带淡显副本，编辑按钮组照常在场
      const inner = new LiveHtmlWidget('<a id="fx"></a>', 0, 14, 'doc', false, '', true)
      const innerDom = inner.toDOM()
      card.append(innerDom)
      view.dom.querySelector(`.${LIVE_HTML_CLASS_NAMES.content}`)!.append(card)
      const on = (target: EventTarget | null): Event => ({ target }) as unknown as Event
      const innerChrome = innerDom.querySelector('.vsidian-graphic-chrome-edit')
      const innerFaded = innerDom.querySelector(`.${HTML_FADED_SOURCE_CLASS}`)
      expect(innerFaded, '卡内块（隐身片段、开关开）带淡显副本').not.toBeNull()
      expect(outer!.ignoreEvent(on(innerDom.querySelector('#fx'))), '外层块：卡内渲染内容不进外层管线').toBe(true)
      expect(outer!.ignoreEvent(on(innerChrome)), '外层块：卡内块的编辑按钮同样不进外层管线').toBe(true)
      expect(outer!.ignoreEvent(on(innerFaded)), '外层块：卡内块的淡显副本同样不进外层管线').toBe(true)
      expect(inner.ignoreEvent(on(innerChrome)), '卡内块：自己的编辑按钮交给卡内编辑器管线').toBe(false)
    } finally {
      view.destroy()
    }
  })

  it('#742 卡内 Live 自己渲染的块级 HTML 同样受保护：宿主所在编辑器整体位于嵌入卡内时，按下守卫不豁免', () => {
    const view = new EditorView({ state: buildState(DOC, EditorSelection.single(0)), parent: document.body })
    try {
      // 卡片宿主带嵌入作用域标记、卡内 Live 是它的后代——把编辑器正文整体标成嵌入
      // 作用域即模拟这层包含关系（宿主在卡内，卡不是嵌在宿主里的）
      view.contentDOM.setAttribute(NATIVE_EMBED_SCOPE_ATTR, '')
      const cell = view.dom.querySelector(`.${LIVE_HTML_CLASS_NAMES.host} td`)!
      const modified = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, shiftKey: true })
      cell.dispatchEvent(modified)
      expect(modified.defaultPrevented, '带修饰键的按下被拦（不扩选、不显形）').toBe(true)
      view.contentDOM.blur()
      const first = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 })
      cell.dispatchEvent(first)
      expect(first.defaultPrevented, '未聚焦首次按下被拦并交还焦点').toBe(true)
      expect(view.hasFocus, '焦点交给本（卡内）编辑器').toBe(true)
    } finally {
      view.destroy()
    }
  })

  it('#742 右键菜单剪切/复制项的可用态：渲染区里的折叠 DOM 选区没有可复制的对象（单击之后不算有选区），选中文字才算', () => {
    const view = new EditorView({ state: buildState(DOC, EditorSelection.single(0)), parent: document.body })
    try {
      const cell = view.dom.querySelector(`.${LIVE_HTML_CLASS_NAMES.host} td`)!
      const selection = window.getSelection()!
      selection.removeAllRanges()
      selection.collapse(cell.firstChild!, 0)
      expect(domSelectionInHtmlGuard(view), '折叠在渲染区：键入守卫照常生效').toBe(true)
      expect(htmlGuardSelection(view)?.isCollapsed, '折叠选区没有可复制的对象').toBe(true)
      selection.selectAllChildren(cell)
      expect(htmlGuardSelection(view)?.isCollapsed, '选中渲染文字').toBe(false)
      selection.collapse(view.contentDOM.querySelector('.cm-line')!.firstChild!, 0)
      expect(htmlGuardSelection(view), '正文选区不算渲染区选区').toBeNull()
    } finally {
      view.destroy()
    }
  })

  it('#742 第4轮：右键保选区只认当前 Live，不保留卡内编辑器的渲染选区', () => {
    const outer = new EditorView({ state: buildState(DOC, EditorSelection.single(0)), parent: document.body })
    const card = document.createElement('div')
    outer.dom.querySelector(`.${LIVE_HTML_CLASS_NAMES.content}`)!.append(card)
    const inner = new EditorView({ state: buildState(DOC, EditorSelection.single(0)), parent: card })
    const selection = window.getSelection()!
    try {
      const innerCell = inner.dom.querySelector('td')!
      const outerCell = outer.dom.querySelector('td')!
      selection.selectAllChildren(innerCell)
      expect(selection.toString()).toBe('合并')
      const press = (target: Element) => {
        const event = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 2 })
        target.dispatchEvent(event)
        return event.defaultPrevented
      }
      expect(press(innerCell), '卡内块右键保留本实例选区').toBe(true)
      expect(press(outerCell), '外层块右键不保留卡内实例的选区').toBe(false)
    } finally {
      selection.removeAllRanges()
      inner.destroy()
      outer.destroy()
    }
  })

  it('#742 第4轮：外层块的编辑按钮不把源码选区派发给嵌入实例', () => {
    const outer = new EditorView({ state: buildState(DOC, EditorSelection.single(0)), parent: document.body })
    const edit = outer.dom.querySelector<HTMLButtonElement>('.vsidian-graphic-chrome-edit')!
    const card = document.createElement('div')
    card.setAttribute(NATIVE_EMBED_SCOPE_ATTR, '')
    outer.dom.querySelector(`.${LIVE_HTML_CLASS_NAMES.content}`)!.append(card)
    const inner = new EditorView({ state: buildState(DOC, EditorSelection.single(0)), parent: card })
    try {
      edit.click()
      expect([outer.state.selection.main.from, outer.state.selection.main.to]).toEqual([HTML_FROM, HTML_TO])
      expect(inner.state.selection.main.head).toBe(0)
    } finally {
      inner.destroy()
      outer.destroy()
    }
  })

  it('#742 第4轮：点击卡内正文字段不触发外层的点回正文复位', () => {
    let outerPointerUpdates = 0
    const outer = new EditorView({
      state: EditorState.create({
        doc: DOC,
        extensions: [liveDecorationsField, liveHtml, EditorView.updateListener.of(update => {
          outerPointerUpdates += update.transactions.filter(tr => tr.isUserEvent('select.pointer')).length
        })],
      }),
      parent: document.body,
    })
    const card = document.createElement('div')
    card.setAttribute(NATIVE_EMBED_SCOPE_ATTR, '')
    outer.dom.querySelector(`.${LIVE_HTML_CLASS_NAMES.content}`)!.append(card)
    const inner = new EditorView({ state: buildState(DOC, EditorSelection.single(0)), parent: card })
    const selection = window.getSelection()!
    try {
      outer.focus()
      selection.selectAllChildren(outer.dom.querySelector('td')!)
      expect(domSelectionInHtmlGuard(outer)).toBe(true)
      inner.contentDOM.querySelector('.cm-line')!.dispatchEvent(
        new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }))
      expect(outerPointerUpdates, '点击不属于外层正文，不派发外层选区事务').toBe(0)
    } finally {
      selection.removeAllRanges()
      inner.destroy()
      outer.destroy()
    }
  })

  it('危险内容在 widget DOM 中被净化（负向：script/事件/伪造锚点不进场）', () => {
    const evil = '<div onclick="evil()">x</div><script>bad()</script><span data-vsidian-src-start="1">y</span>'
    const w = new LiveHtmlWidget(evil, 0, evil.length, 'doc')
    const dom = w.toDOM()
    expect(dom.querySelector('script')).toBeNull()
    expect(dom.querySelector('[onclick]')).toBeNull()
    expect(dom.querySelector('[data-vsidian-src-start]')).toBeNull()
    expect(dom.querySelector('div')!.textContent).toContain('x')
    expect(dom.querySelector('span')!.textContent).toBe('y')
  })

  it('#571（T06）widget destroy：媒体立即释放（显形撤下 widget 后无持续播放）+ 资源订阅退订', () => {
    const src = '<video src="https://cdn/v.mp4" controls></video>'
    const w = new LiveHtmlWidget(src, 0, src.length, 'doc')
    const dom = w.toDOM()
    const video = dom.querySelector('video')!
    const pause = vi.spyOn(video, 'pause')
    const load = vi.spyOn(video, 'load')
    w.destroy(dom)
    expect(pause).toHaveBeenCalledTimes(1)
    expect(load).toHaveBeenCalledTimes(1)
    expect(video.getAttribute('src')).toBe(null)
  })

  it('#572→#742 块级 iframe 只去掉命中层：包裹层保留（已公开的样式入口），帧内可交互，沙箱照旧强制', () => {
    const src = '<iframe src="https://example.com/embed"></iframe>'
    const w = new LiveHtmlWidget(src, 0, src.length, 'doc')
    const dom = w.toDOM()
    const iframe = dom.querySelector('iframe')
    expect(iframe, 'iframe 在场（白名单放行）').not.toBeNull()
    expect(iframe!.getAttribute('sandbox')).toBe('allow-scripts')
    expect(dom.querySelector(`.${LIVE_HTML_FRAME_CLASS_NAMES.shield}`), '透明覆盖层不再装配（帧内直接交互）').toBeNull()
    const frame = dom.querySelector(`.${LIVE_HTML_FRAME_CLASS_NAMES.frame}`)
    expect(frame, '定位包裹层保留（.vsidian-live-html-frame 是 #572 起公开的样式入口）').not.toBeNull()
    expect(iframe!.parentElement, '帧是包裹层的子级').toBe(frame)
    expect(frame!.childElementCount, '包裹层内只有帧，没有压顶层').toBe(1)
  })

  it('#572（T07）行内 iframe 仍接管命中（行内 HTML 点击显形不变——外层命中机制保留）', () => {
    const src = '<iframe srcdoc="<b>内嵌文档</b>"></iframe>'
    const dom = new LiveInlineHtmlWidget(src, 0, src.length, 'doc').toDOM()
    expect(dom.querySelector('iframe')!.getAttribute('sandbox')).toBe('')
    const shield = dom.querySelector(`.${LIVE_HTML_FRAME_CLASS_NAMES.shield}`)
    expect(shield, '行内宿主的透明覆盖层在场').not.toBeNull()
    expect(shield!.parentElement!.lastElementChild).toBe(shield)
    expect(shield!.previousElementSibling!.tagName).toBe('IFRAME')
  })

  it('#742 宿主按下守卫：带修饰键的左键按下阻止默认行为（不扩选、不显形）', () => {
    const view = new EditorView({ state: buildState(DOC, EditorSelection.single(0)), parent: document.body })
    try {
      const target = view.dom.querySelector(`.${LIVE_HTML_CLASS_NAMES.host} td`)!
      for (const mods of [{ shiftKey: true }, { ctrlKey: true }, { altKey: true }, { metaKey: true }]) {
        const event = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, ...mods })
        target.dispatchEvent(event)
        expect(event.defaultPrevented, JSON.stringify(mods)).toBe(true)
      }
      // 编辑按钮组不归守卫管（自有 mousedown 处理——以编辑按钮的语义为准）
      view.dom.querySelector('.vsidian-graphic-chrome-edit')!.dispatchEvent(
        new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, shiftKey: true }))
      expect(view.state.selection.main.head, '守卫不触碰编辑按钮组的按下').toBe(0)
    } finally {
      view.destroy()
    }
  })

  it('#742 宿主按下守卫：失焦时首按只交还焦点，已聚焦则放行普通按下', () => {
    const view = new EditorView({ state: buildState(DOC, EditorSelection.single(0)), parent: document.body })
    try {
      const target = view.dom.querySelector(`.${LIVE_HTML_CLASS_NAMES.host} td`)!
      const first = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 })
      target.dispatchEvent(first)
      expect(first.defaultPrevented, '失焦时首按不开始拖选').toBe(true)
      expect(view.hasFocus, '首次按下把焦点交还编辑器').toBe(true)
      expect(view.state.selection.main.head, '选区不变').toBe(0)
      const focused = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 })
      target.dispatchEvent(focused)
      expect(focused.defaultPrevented, '已获焦即可原生拖选').toBe(false)
    } finally {
      view.destroy()
    }
  })

  it('#742 无 href 的占位锚按普通渲染文字处理，失焦时首按只交还焦点', async () => {
    const text = '前文\n\n<div>\n  <a id="spot">占位锚文字</a>\n</div>\n\n后文'
    const view = new EditorView({ state: buildState(text, EditorSelection.single(0)), parent: document.body })
    try {
      const anchor = view.dom.querySelector('#spot')!
      expect(view.hasFocus).toBe(false)
      const press = () => {
        const event = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 })
        anchor.dispatchEvent(event)
        return event.defaultPrevented
      }
      expect(press(), '首次按下不允许起拖').toBe(true)
      expect(view.hasFocus).toBe(true)
      expect(view.state.selection.main.head).toBe(0)
      await afterEditorMeasure(view)
      expect(press(), '焦点交接完成后的普通按下放行').toBe(false)
    } finally {
      view.destroy()
    }
  })

  it('#742 宿主按下守卫：链接上的普通按下不把焦点移到链接上（编辑器保持/获得焦点，激活不受影响）', () => {
    const linkDoc = ['前文', '', '<div>', '  <a id="lnk" href="https://example.com/a">链接</a>', '</div>', '', '后文'].join('\n')
    const view = new EditorView({ state: buildState(linkDoc, EditorSelection.single(0)), parent: document.body })
    try {
      const link = view.dom.querySelector(`.${LIVE_HTML_CLASS_NAMES.host} a#lnk`)!
      expect(link, '链接经净化后在渲染宿主内').not.toBeNull()
      // 未聚焦：首次按下同样只交还焦点（不让浏览器把焦点放到链接上）
      const first = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 })
      link.dispatchEvent(first)
      expect(first.defaultPrevented, '未聚焦时链接上的按下被拦').toBe(true)
      expect(view.hasFocus, '编辑器获得焦点').toBe(true)
      // 已聚焦：阻止默认行为——否则浏览器把焦点移到链接上，编辑器失焦
      const second = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 })
      link.dispatchEvent(second)
      expect(second.defaultPrevented, '已聚焦时链接上的按下仍阻止默认行为').toBe(true)
      expect(view.hasFocus, '编辑器保持焦点').toBe(true)
      expect(view.state.selection.main.head, '选区不变').toBe(0)
    } finally {
      view.destroy()
    }
  })

  it('#742 键入守卫：DOM 选区落在渲染内容内时，编辑键与粘贴不作用于文档，Ctrl+C 放行', () => {
    const view = new EditorView({ state: buildState(DOC, EditorSelection.single(0)), parent: document.body })
    try {
      const cell = view.dom.querySelector(`.${LIVE_HTML_CLASS_NAMES.host} td`)!
      const selection = window.getSelection()!
      selection.removeAllRanges()
      selection.selectAllChildren(cell)
      const key = (init: KeyboardEventInit) => {
        const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init })
        view.contentDOM.dispatchEvent(event)
        return event.defaultPrevented
      }
      expect(key({ key: 'Backspace' }), 'Backspace 拦下').toBe(true)
      expect(key({ key: 'Enter' }), 'Enter 拦下').toBe(true)
      expect(key({ key: 'ArrowLeft' }), '方向键拦下').toBe(true)
      expect(key({ key: 'v', ctrlKey: true }), 'Ctrl+V 拦下').toBe(true)
      expect(key({ key: 'x', ctrlKey: true }), 'Ctrl+X 拦下').toBe(true)
      expect(key({ key: 'c', ctrlKey: true }), 'Ctrl+C 放行（复制选中的渲染文字）').toBe(false)
      expect(key({ key: 'z', ctrlKey: true }), '其余 Ctrl 组合照常').toBe(false)
      expect(key({ key: 'F5' }), '功能键不拦').toBe(false)
      const paste = new Event('paste', { bubbles: true, cancelable: true })
      view.contentDOM.dispatchEvent(paste)
      expect(paste.defaultPrevented, '粘贴拦下').toBe(true)
      expect(view.state.doc.toString(), '文档不变').toBe(DOC)
      // 选区回到正文：守卫不生效
      selection.removeAllRanges()
      selection.collapse(view.contentDOM.querySelector('.cm-line')!.firstChild!, 0)
      expect(key({ key: 'Backspace' }), '选区回到正文后不再拦').toBe(false)
    } finally {
      view.destroy()
    }
  })
})

describe('#742 渲染区点击保护：判定矩阵', () => {
  const act = (key: string, mods: { ctrl?: boolean; meta?: boolean; alt?: boolean; shift?: boolean } = {}): string =>
    htmlKeyboardGuardAction(key, {
      ctrl: mods.ctrl ?? false, meta: mods.meta ?? false, alt: mods.alt ?? false, shift: mods.shift ?? false,
    })
  const el = (html: string): Element => {
    const holder = document.createElement('div')
    holder.innerHTML = html
    return holder.firstElementChild!
  }

  it('键入守卫：普通按键与编辑键拦下；复制放行；剪切与粘贴拦下；其余组合与功能键照常', () => {
    for (const key of ['a', 'A', ' ', 'Backspace', 'Delete', 'Enter', 'Tab', 'ArrowLeft', 'ArrowDown', 'Home', 'End', 'PageUp', 'Insert']) {
      expect(act(key), key).toBe('guard')
    }
    // 复制：Ctrl/Cmd+C 与 Windows 的 Ctrl+Insert
    expect(act('c', { ctrl: true })).toBe('pass')
    expect(act('C', { meta: true })).toBe('pass')
    expect(act('Insert', { ctrl: true }), 'Ctrl+Insert 是复制的替代键位').toBe('pass')
    expect(act('Insert', { meta: true }), 'Cmd+Insert 无标准编辑含义，照常').toBe('pass')
    // 剪切与粘贴：Ctrl/Cmd+X、V 与 Windows 的 Shift+Delete、Shift+Insert
    for (const key of ['v', 'x']) {
      expect(act(key, { ctrl: true }), `ctrl+${key}`).toBe('guard')
      expect(act(key, { meta: true }), `meta+${key}`).toBe('guard')
    }
    expect(act('Delete', { shift: true }), 'Shift+Delete 是剪切的替代键位').toBe('guard')
    expect(act('Insert', { shift: true }), 'Shift+Insert 是粘贴的替代键位').toBe('guard')
    expect(act('Insert', { ctrl: true, shift: true }), 'Ctrl+Shift+Insert 无标准含义，保守拦下').toBe('guard')
    expect(act('z', { ctrl: true })).toBe('pass')
    expect(act('f', { ctrl: true })).toBe('pass')
    expect(act('q', { ctrl: true, alt: true }), 'AltGr 组合放行').toBe('pass')
    expect(act('ArrowLeft', { alt: true })).toBe('pass')
    expect(act('F5')).toBe('pass')
    expect(act('Escape')).toBe('pass')
    expect(act('Shift')).toBe('pass')
  })

  it('未聚焦首次按下的控件豁免：表单控件、链接、summary、label 不拦，普通内容拦', () => {
    for (const html of ['<input>', '<textarea></textarea>', '<select></select>', '<button>b</button>', '<a href="#">l</a>', '<summary>s</summary>', '<label>x</label>']) {
      expect(isHtmlGuardControlTarget(el(html)), html).toBe(true)
    }
    for (const html of ['<span>文字</span>', '<p>段落</p>', '<div></div>', '<img src="a.png">']) {
      expect(isHtmlGuardControlTarget(el(html)), html).toBe(false)
    }
    const link = el('<a href="#">l</a>')
    link.append(el('<b>x</b>'))
    expect(isHtmlGuardControlTarget(link.firstElementChild), '链接内部的子元素同样算控件目标').toBe(true)
    expect(isHtmlGuardControlTarget(null)).toBe(false)
    expect(isHtmlGuardControlTarget(document.createTextNode('文本节点'))).toBe(false)
  })

  it('链接目标判定：受保护渲染内容内的链接算，嵌入卡内部的链接不算', () => {
    const host = el(`<div class="${LIVE_HTML_CLASS_NAMES.host}"><a id="lnk" href="/a">链接<b>粗</b></a>` +
      `<div data-vsidian-native-embed="x"><a id="in" href="/b">内</a></div></div>`)
    expect(isHtmlGuardLinkTarget(host.querySelector('#lnk'))).toBe(true)
    expect(isHtmlGuardLinkTarget(host.querySelector('#lnk b')), '链接内部子元素同样算').toBe(true)
    expect(isHtmlGuardLinkTarget(host.querySelector('#in')), '嵌入卡内部不算').toBe(false)
    expect(isHtmlGuardLinkTarget(host), '链接外的宿主本身不算').toBe(false)
    expect(isHtmlGuardLinkTarget(null)).toBe(false)
  })

  it('链接的干净单击判定：按下到抬起位移不超过 5px 才算点击（拖选不跳转）', () => {
    expect(htmlLinkClickIsClean({ x: 10, y: 10 }, { clientX: 12, clientY: 14 })).toBe(true)
    expect(htmlLinkClickIsClean({ x: 10, y: 10 }, { clientX: 16, clientY: 10 })).toBe(false)
    expect(htmlLinkClickIsClean({ x: 10, y: 10 }, { clientX: 4, clientY: 10 })).toBe(false)
    expect(htmlLinkClickIsClean(null, { clientX: 10, clientY: 10 })).toBe(false)
  })

  it('受保护渲染区内的链接：无拖动的左键单击经激活通道上报，且始终阻断 webview 原生导航', () => {
    const content = document.createElement('div')
    content.innerHTML = '<p><a id="lnk" href="https://example.com/a">链接</a></p>'
    const activated: string[] = []
    prepareHtmlWidgetContent(content, undefined, { protected: true, activateLink: (href) => activated.push(href) })
    const link = content.querySelector('a')!
    const down = (x: number) => link.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, clientX: x, clientY: 10 }))
    const click = (x: number, init: MouseEventInit = {}) => {
      const event = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, clientX: x, clientY: 11, ...init })
      link.dispatchEvent(event)
      return event.defaultPrevented
    }
    expect(down(10)).toBe(true)
    expect(click(13)).toBe(true)
    expect(activated, '干净单击激活一次').toEqual(['https://example.com/a'])
    expect(down(10)).toBe(true)
    expect(click(140)).toBe(true)
    expect(activated, '拖动后落回同一链接不激活').toHaveLength(1)
    expect(down(10)).toBe(true)
    expect(click(12, { ctrlKey: true })).toBe(true)
    expect(activated, 'Ctrl+单击同样激活').toHaveLength(2)
    expect(down(10)).toBe(true)
    expect(click(12, { altKey: true })).toBe(true)
    expect(activated, 'Alt+单击是编辑器手势，不激活').toHaveLength(2)
  })

  it('#816 受保护块级 HTML 链接按住后往返滚屏回原位，松手不得误激活；随后正常单击照常激活', () => {
    const view = new EditorView({ extensions: [liveHtmlDocScope('ref:scroll-roundtrip')] })
    const content = document.createElement('div')
    content.innerHTML = '<div><a id="lnk" href="https://example.org/link">块级链接</a></div>'
    const activated: string[] = []
    try {
      prepareHtmlWidgetContent(content, view, { protected: true, activateLink: (href) => activated.push(href) })
      const link = content.querySelector('a')!
      // 模拟按住链接原地滚出 +180 再滚回 0（净偏移为 0），随后松手触发 click
      link.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, clientX: 20, clientY: 20 }))
      view.scrollDOM.scrollTop = 180
      view.scrollDOM.dispatchEvent(new Event('scroll'))
      view.scrollDOM.scrollTop = 0
      view.scrollDOM.dispatchEvent(new Event('scroll'))
      document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0, clientX: 20, clientY: 20 }))
      const blockedClick = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, clientX: 20, clientY: 20 })
      link.dispatchEvent(blockedClick)
      expect(blockedClick.defaultPrevented).toBe(true)
      expect(activated, '往返滚动回原位后松手不得激活链接').toEqual([])

      // 正向对照：随后干净单击仍正常激活
      link.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, clientX: 20, clientY: 20 }))
      document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0, clientX: 20, clientY: 20 }))
      link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, clientX: 20, clientY: 20 }))
      expect(activated, '随后正常单击应正常激活一次').toEqual(['https://example.org/link'])
    } finally {
      view.destroy()
    }
  })

  it('#816 块级 HTML 链接所属内层滚动口往返滚动阻断激活，不相干兄弟滚动口不误伤正常单击', () => {
    const outer = document.createElement('div')
    const scroller = document.createElement('div')
    const siblingScroller = document.createElement('div')
    const content = document.createElement('div')
    content.innerHTML = '<div><a href="https://example.org/inner">内层链接</a></div>'
    scroller.append(content)
    outer.append(scroller, siblingScroller)
    document.body.append(outer)
    const activated: string[] = []
    try {
      prepareHtmlWidgetContent(content, undefined, { protected: true, activateLink: (href) => activated.push(href) })
      const link = content.querySelector('a')!

      // 内层所属滚动口 0 -> 120 -> 0 往返滚动：应阻断
      link.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, clientX: 16, clientY: 16 }))
      scroller.scrollTop = 120
      scroller.dispatchEvent(new Event('scroll'))
      scroller.scrollTop = 0
      scroller.dispatchEvent(new Event('scroll'))
      document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0, clientX: 16, clientY: 16 }))
      link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, clientX: 16, clientY: 16 }))
      expect(activated, '所属内层滚动口发生往返滚动后不得激活').toEqual([])

      // 不相干兄弟滚动口滚动：不得误拦正常单击
      link.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, clientX: 16, clientY: 16 }))
      siblingScroller.scrollTop = 200
      siblingScroller.dispatchEvent(new Event('scroll'))
      document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, button: 0, clientX: 16, clientY: 16 }))
      link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, clientX: 16, clientY: 16 }))
      expect(activated, '不相干兄弟滚动口滚动不应阻断正常单击').toEqual(['https://example.org/inner'])
    } finally {
      outer.remove()
    }
  })

  it('#742 卡内页内链接把原锚点交给宿主，DOM 仍保留文档作用域', () => {
    const view = new EditorView({ extensions: [liveHtmlDocScope('ref:test')] })
    const content = document.createElement('div')
    content.innerHTML = '<p id="heading"><a href="#heading">本篇</a><a href="./other.md#heading">邻篇</a></p>'
    const activated: string[] = []
    try {
      prepareHtmlWidgetContent(content, view, { protected: true, activateLink: href => activated.push(href) })
      const [sameDoc, relative] = [...content.querySelectorAll('a')]
      const scopedId = content.querySelector('p')!.id
      expect(scopedId).toMatch(/^vsref_.+--heading$/)
      expect(sameDoc!.getAttribute('href')).toBe(`#${scopedId}`)
      for (const link of [sameDoc!, relative!]) {
        link.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0, clientX: 10 }))
        link.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, clientX: 10 }))
      }
      expect(activated).toEqual(['#heading', './other.md#heading'])
    } finally {
      view.destroy()
    }
  })

  it('#742 受保护渲染区内的链接与图片不可拖拽：按下拖动只走文字选区（原生拖拽会把地址落进正文）', () => {
    const content = document.createElement('div')
    content.innerHTML = '<p><a id="lnk" href="https://example.com/a">链接</a><img src="x.png"><span>文字</span></p>'
    prepareHtmlWidgetContent(content, undefined, { protected: true })
    expect(content.querySelector('a')!.getAttribute('draggable')).toBe('false')
    expect(content.querySelector('img')!.getAttribute('draggable')).toBe('false')
    expect(content.querySelector('span')!.hasAttribute('draggable'), '普通元素不置').toBe(false)
    // 行内片段（点击显形）不在保护范围：不置
    const inline = document.createElement('span')
    inline.innerHTML = '<a id="lnk" href="https://example.com/a">链接</a>'
    prepareHtmlWidgetContent(inline, undefined)
    expect(inline.querySelector('a')!.hasAttribute('draggable')).toBe(false)
  })

  it('行内 HTML 片段（点击显形不变）：链接点击只阻断导航，不走激活通道', () => {
    const content = document.createElement('div')
    content.innerHTML = '<a id="lnk" href="https://example.com/a">链接</a>'
    prepareHtmlWidgetContent(content, undefined)
    const link = content.querySelector('a')!
    link.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0, clientX: 10, clientY: 10 }))
    const event = new MouseEvent('click', { bubbles: true, cancelable: true, button: 0, clientX: 11, clientY: 10 })
    link.dispatchEvent(event)
    expect(event.defaultPrevented).toBe(true)
  })
})

describe('revealHtmlSourceAtCursor：编辑当前 HTML 源码（键位/按钮同源执行体）', () => {
  function head(state: EditorState): number {
    return state.selection.main.head
  }

  it('光标在 html 块内 → 选中该片段完整源码区间', () => {
    const state = buildState(DOC, EditorSelection.single(HTML_FROM + 4))
    const next = state.update({ selection: { anchor: HTML_FROM, head: HTML_TO } }).state
    // 通过 view 派发路径验证（与生产执行体同入口）
    const view = new EditorView({ state, parent: document.body })
    try {
      const hit = revealHtmlSourceAtCursor(view)
      expect(hit).toBe(true)
      expect(view.state.selection.main.anchor).toBe(HTML_FROM)
      expect(view.state.selection.main.head).toBe(HTML_TO)
    } finally {
      view.destroy()
    }
    expect(head(next)).toBe(HTML_TO)
  })

  it('光标在块区间端点（含边界）也命中', () => {
    const view = new EditorView({ state: buildState(DOC, EditorSelection.single(HTML_FROM)), parent: document.body })
    try {
      expect(revealHtmlSourceAtCursor(view)).toBe(true)
      expect(view.state.selection.main.from).toBe(HTML_FROM)
      expect(view.state.selection.main.to).toBe(HTML_TO)
    } finally {
      view.destroy()
    }
  })

  it('光标不在任何 html 块 → 静默不动作（选区不变）', () => {
    const view = new EditorView({ state: buildState(DOC, EditorSelection.single(2)), parent: document.body })
    try {
      expect(revealHtmlSourceAtCursor(view)).toBe(false)
      expect(view.state.selection.main.head).toBe(2)
    } finally {
      view.destroy()
    }
  })
})

describe('#576 评审 P2-5：前文语法变化（围栏开闭）使后文块重分类——增量窗口外不残留/不缺失', () => {
  it('文首形成围栏：后文 HTML 块重分类为代码字面，旧块条目不残留（widget 不再渲染）', () => {
    const state = buildState('<div>x</div>\n\n尾段\n', EditorSelection.single(0))
    expect(state.field(liveHtmlSpansField)).toHaveLength(1)
    // 文首插入开围栏（逐字符三反引号 + 换行的最终态，单事务等价）
    const next = state.update({ changes: { from: 0, insert: '```\n' } }).state
    expect(next.field(liveHtmlSpansField)).toHaveLength(0)
  })

  it('拆除文首围栏：HTML 块重新出现（widget 恢复渲染）', () => {
    const state = buildState('```\n<div>x</div>\n\n尾段\n', EditorSelection.single(0))
    expect(state.field(liveHtmlSpansField)).toHaveLength(0)
    const next = state.update({ changes: { from: 0, to: 4 } }).state
    const spans = next.field(liveHtmlSpansField)
    expect(spans).toHaveLength(1)
    expect(next.doc.sliceString(spans[0].from, spans[0].to)).toBe('<div>x</div>')
  })

  it('窗口外结构未变的普通编辑仍走增量（同文档双块只重扫变更区所在块）', () => {
    const text = '<div>a</div>\n\n中间段\n\n<div>b</div>\n'
    const state = buildState(text, EditorSelection.single(0))
    expect(state.field(liveHtmlSpansField)).toHaveLength(2)
    const next = state.update({ changes: { from: 17, insert: 'X' } }).state // 编辑中间段
    const spans = next.field(liveHtmlSpansField)
    expect(spans).toHaveLength(2)
    expect(next.doc.sliceString(spans[1].from, spans[1].to)).toBe('<div>b</div>')
  })
})

describe('#743 源码淡显：淡显副本装配', () => {
  const ANCHOR_BLOCK = '<div id="x"></div>'
  const buildFadedState = (text: string, selection: EditorSelection) =>
    EditorState.create({ doc: text, extensions: [liveDecorationsField, liveHtml, liveHtmlFadedSource(true)], selection })

  it('开关 facet：缺省关；装配后读回开', () => {
    expect(liveHtmlFadedSourceOf(buildState('x', EditorSelection.single(0)))).toBe(false)
    expect(liveHtmlFadedSourceOf(buildFadedState('x', EditorSelection.single(0)))).toBe(true)
  })

  it('块级 widget：开关开且片段隐身 → 宿主内有纯文本副本；开关关或有可见输出 → 无副本', () => {
    const off = new LiveHtmlWidget(ANCHOR_BLOCK, 0, ANCHOR_BLOCK.length, 'doc').toDOM()
    expect(off.querySelector(`.${HTML_FADED_SOURCE_CLASS}`), '开关关：与现状一致').toBeNull()
    const on = new LiveHtmlWidget(ANCHOR_BLOCK, 0, ANCHOR_BLOCK.length, 'doc', false, '', true).toDOM()
    const copy = on.querySelector(`.${HTML_FADED_SOURCE_CLASS}`)!
    expect(copy, '隐身片段有淡显副本').not.toBeNull()
    expect(copy.textContent, '副本即片段源码原文').toBe(ANCHOR_BLOCK)
    expect(copy.closest(`.${LIVE_HTML_CLASS_NAMES.host}`), '副本在渲染宿主内').toBe(on)
    // DOM 关系与样式契约 html-faded-source 条目一致：内容根 → 副本（内容之后）→ 按钮组
    const children = [...on.children]
    expect(children.length, '宿主恰有内容根、副本、按钮组三个子级').toBe(3)
    expect(children[0], '首子级是内容根').toBe(on.querySelector(`.${LIVE_HTML_CLASS_NAMES.content}`))
    expect(children[1], '次子级是淡显副本').toBe(copy)
    expect(children[2]?.classList.contains('vsidian-graphic-chrome'), '末子级是按钮组').toBe(true)
    expect(on.querySelector(`.${LIVE_HTML_CLASS_NAMES.content} #x`), '渲染结果本身不变（空元素照旧在）').not.toBeNull()
    const visible = '<div>文字</div>'
    expect(new LiveHtmlWidget(visible, 0, visible.length, 'doc', false, '', true).toDOM()
      .querySelector(`.${HTML_FADED_SOURCE_CLASS}`), '有可见输出不淡显').toBeNull()
    // eq 与装饰缓存键随开关区分（保证热切换能更新已挂载副本）
    expect(new LiveHtmlWidget(ANCHOR_BLOCK, 0, ANCHOR_BLOCK.length, 'doc', false, '', true)
      .eq(new LiveHtmlWidget(ANCHOR_BLOCK, 0, ANCHOR_BLOCK.length, 'doc', false, '', false))).toBe(false)
    expect(liveHtmlWidgetDeco(ANCHOR_BLOCK, 0, ANCHOR_BLOCK.length, 'doc', false, '', true))
      .not.toBe(liveHtmlWidgetDeco(ANCHOR_BLOCK, 0, ANCHOR_BLOCK.length, 'doc'))
  })

  it('配对容器：Markdown 窗格源文全空白且外壳无可见输出才淡显', () => {
    const withText = ['<details>', '<summary> </summary>', '', '- 列表项', '', '</details>'].join('\n')
    expect(new LiveHtmlWidget(withText, 0, withText.length, 'doc', true, '', true).toDOM()
      .querySelector(`.${HTML_FADED_SOURCE_CLASS}`), '窗格有内容不淡显').toBeNull()
    const blank = ['<details>', '<summary> </summary>', '', '   ', '', '</details>'].join('\n')
    const paired = new LiveHtmlWidget(blank, 0, blank.length, 'doc', true, '', true).toDOM()
    expect(paired.querySelector(`.${HTML_FADED_SOURCE_CLASS}`)?.textContent, '窗格全空白且外壳无输出 → 淡显').toBe(blank)
  })

  it('点击淡显副本与编辑按钮同源：选中完整源码并显形（副本不归点击保护）', () => {
    const text = `前文\n\n${ANCHOR_BLOCK}\n\n后文`
    const from = text.indexOf(ANCHOR_BLOCK)
    const view = new EditorView({ state: buildFadedState(text, EditorSelection.single(0)), parent: document.body })
    try {
      const copy = view.dom.querySelector(`.${HTML_FADED_SOURCE_CLASS}`)!
      expect(copy, '淡显副本在场').toBeTruthy()
      const event = new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 })
      copy.dispatchEvent(event)
      expect(view.state.selection.main.from, '选区起点 = 片段起点').toBe(from)
      expect(view.state.selection.main.to, '选区终点 = 片段终点').toBe(from + ANCHOR_BLOCK.length)
      expect(view.dom.querySelector(`.${LIVE_HTML_CLASS_NAMES.host}`), '显形后 widget 撤下（副本随之退场）').toBeNull()
    } finally {
      view.destroy()
    }
  })

  it('#742 第4轮：笔记内容上的淡显样式类不授予编辑入口', () => {
    const source = '前文\n\n<div class="vsidian-html-faded-source">渲染文字</div>\n\n后文'
    const view = new EditorView({ state: buildState(source, EditorSelection.single(0)), parent: document.body })
    try {
      const text = view.dom.querySelector(`.${LIVE_HTML_CLASS_NAMES.content} .${HTML_FADED_SOURCE_CLASS}`)!
      expect(text.textContent).toBe('渲染文字')
      view.focus()
      text.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }))
      expect(view.state.selection.main.head, '普通渲染内容不显形').toBe(0)
    } finally {
      view.destroy()
    }
  })

  it('#743 第4轮：热切换只增删淡显副本，保留块级内容节点与控件状态', () => {
    const compartment = new Compartment()
    const text = ['前文', '', '<div>', '  <details><summary>标题</summary>正文</details>',
      '  <input value="初始">', '</div>', '', ANCHOR_BLOCK, '', '后文'].join('\n')
    const view = new EditorView({
      state: EditorState.create({ doc: text, extensions: [liveDecorationsField, liveHtml,
        compartment.of(liveHtmlFadedSource(false))] }),
      parent: document.body,
    })
    try {
      const details = view.dom.querySelector('details')!
      const input = view.dom.querySelector('input')!
      const anchor = view.dom.querySelector('#x')!
      details.open = true
      input.value = '已输入'
      for (const on of [true, false]) {
        view.dispatch({ effects: compartment.reconfigure(liveHtmlFadedSource(on)) })
        expect(view.dom.querySelector('details'), '当前视图内仍是已展开的 details').toBe(details)
        expect(details.open).toBe(true)
        expect(view.dom.querySelector('input')).toBe(input)
        expect(input.value).toBe('已输入')
        expect(view.dom.querySelector('#x'), '淡显片段的原生节点也就地保留').toBe(anchor)
        expect(view.dom.querySelectorAll(`.${HTML_FADED_SOURCE_CLASS}`)).toHaveLength(on ? 1 : 0)
      }
    } finally {
      view.destroy()
    }
  })

  it('#742 第5轮：只有实际的按钮组进入编辑管线，笔记中的同名样式类不改变事件归属', () => {
    const source = '<div><span id="authored-chrome" class="vsidian-graphic-chrome">渲染文字</span></div>'
    const widget = new LiveHtmlWidget(source, 0, source.length, 'doc')
    const host = widget.toDOM()
    const decide = (target: Element | null) => widget.ignoreEvent({ target } as unknown as Event)
    expect(decide(host.querySelector('#authored-chrome')), '笔记内容受点击保护').toBe(true)
    expect(decide(host.querySelector('.vsidian-graphic-chrome-edit')), '真实编辑按钮仍由编辑器管线处理').toBe(false)
  })

  it('开关 facet 变化（Compartment 热重配）时块级装饰重建：关 → 无副本，开 → 有副本，再关 → 撤下', () => {
    const text = `前文\n\n${ANCHOR_BLOCK}\n\n后文`
    const compartment = new Compartment()
    const make = (on: boolean) => EditorState.create({
      doc: text,
      extensions: [liveDecorationsField, liveHtml, compartment.of(liveHtmlFadedSource(on))],
      selection: EditorSelection.single(0),
    })
    const fadedWidgets = (state: EditorState) => {
      let count = 0
      state.field(liveHtmlDecorations).between(0, text.length, (_from, _to, value) => {
        if ((value.spec as { widget?: LiveHtmlWidget }).widget?.faded) count += 1
      })
      return count
    }
    const off = make(false)
    expect(fadedWidgets(off)).toBe(0)
    const on = off.update({ effects: compartment.reconfigure(liveHtmlFadedSource(true)) }).state
    expect(liveHtmlFadedSourceOf(on)).toBe(true)
    expect(fadedWidgets(on), '开后装饰重建出带淡显的 widget').toBe(1)
    const offAgain = on.update({ effects: compartment.reconfigure(liveHtmlFadedSource(false)) }).state
    expect(fadedWidgets(offAgain), '再关后撤下').toBe(0)
  })
})
