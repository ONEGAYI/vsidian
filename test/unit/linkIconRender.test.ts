// @vitest-environment jsdom
// 链接前置图标渲染契约（Live 装饰/widget + Reading 复制序列化/光标偏移）：
// - 渲染态普通/宽松/自动链接与双链生成图标 widget；光标/选区进入链接源码态
//   不生成；纯图片链接与页内锚点不生成；未传选项保持历史行为（向后兼容）。
// - Live 图标节点只带 .vsidian-link-icon + data-vsidian-rendered-link-icon，
//   绝不挂 .vsidian-link / data-vsidian-rendered-link；双链图标在外层 span
//   首位且不改变 span.textContent。
// - 阅读划选复制与偏移计算按运行时节点身份跳过真实图标（绝不产出对象替换符），
//   且不误跳过源文中自带 .vsidian-link-icon 类名的普通正文。
// - Live 渲染态点击图标与点击文字同通道激活跳转意图。
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { EditorState } from '@codemirror/state'
import { liveDecorationsField } from '../../src/webview/liveDecorations'
import {
  LINK_CLASS_NAMES,
  LiveLinkIconWidget,
  LiveWikilinkWidget,
  WIKILINK_CLASS_NAMES,
  buildLinkImageDecorationRanges,
  buildLooseLinkDecorationRanges,
  buildWikilinkDecorationRanges,
} from '../../src/webview/liveLinks'
import { LINK_ICON_CLASS, LINK_ICON_RENDERED_ATTR } from '../../src/shared/linkIcon'
import {
  readingCaret,
  readingOffset,
  serializeReadingSelection,
} from '../../src/webview/readingSelectionSerialize'
import { WebviewSyncController, type VsCodeBridge } from '../../src/webview/syncController'
import { mountTestController } from './mountTestController'
import {
  WEB_ORIGIN_CACHE_LIMIT,
  applyLinkIconSettings,
  handleLinkIconHostMessage,
  hydrateReadingLinkIcons,
  invalidateLinkIcons,
  isOwnedLinkIconNode,
  mountLiveLinkIcon,
  resetLinkIconRuntimeForTests,
} from '../../src/webview/linkIcons'
import type { WebviewToHost } from '../../src/shared/protocol'
import { splitReadingBlocks } from '../../src/webview/readingBlocks'
import { createReadingBlockElement } from '../../src/webview/readingView'
import type { DomCaret } from '../../src/webview/virtualSelection'

if (typeof Range !== 'undefined' && Range.prototype.getClientRects === undefined) {
  ;(Range.prototype as unknown as { getClientRects(): DOMRectList }).getClientRects =
    () => [] as unknown as DOMRectList
  ;(Range.prototype as unknown as { getBoundingClientRect(): DOMRect }).getBoundingClientRect =
    () => new DOMRect(0, 0, 0, 0)
}

beforeEach(() => {
  resetLinkIconRuntimeForTests()
})

type WidgetDeco =
  | { widget?: unknown; class?: string; attributes?: Record<string, string> }

function specOf(range: { value: unknown }): WidgetDeco {
  return (range.value as { spec: WidgetDeco }).spec
}

function stateOf(text: string, anchor?: number) {
  const state = EditorState.create({
    doc: text,
    ...(anchor === undefined ? {} : { selection: { anchor } }),
    extensions: [liveDecorationsField],
  })
  return { state, field: state.field(liveDecorationsField) }
}

describe('Live 链接图标装饰（默认向后兼容）', () => {
  it('普通内联链接 / 自动链接：渲染态用图标 widget 替换首定界符；源码态无图标', () => {
    const text = '前 [文字](./目标.md) 与 <https://example.com/a> 后'
    const { state, field } = stateOf(text)
    const visible = [{ from: 0, to: state.doc.length }]
    // 未传选项：历史行为（hide 装饰，无图标 widget）
    const legacy = buildLinkImageDecorationRanges(state.doc, field.tree, state.selection, visible)
    expect(legacy.some((r) => specOf(r).widget instanceof LiveLinkIconWidget)).toBe(false)
    const iconRanges = buildLinkImageDecorationRanges(
      state.doc, field.tree, state.selection, visible, undefined, [], null, { enabled: true },
    )
    const icons = iconRanges.filter((r) => specOf(r).widget instanceof LiveLinkIconWidget)
    expect(icons).toHaveLength(2)
    const open = text.indexOf('[')
    expect(icons[0]).toMatchObject({ from: open, to: open + 1 })
    expect((specOf(icons[0]!).widget as LiveLinkIconWidget).spec).toMatchObject({
      kind: 'local', mode: 'file', name: '目标.md',
    })
    const autoOpen = text.indexOf('<')
    expect(icons[1]).toMatchObject({ from: autoOpen, to: autoOpen + 1 })
    expect((specOf(icons[1]!).widget as LiveLinkIconWidget).spec).toMatchObject({
      kind: 'web', origin: 'https://example.com',
    })
    // 内容 span 仍各只有一个 .vsidian-link / rendered-link 标记（点击/悬停选择器不变）
    const linkMarks = iconRanges.filter((r) => {
      const spec = specOf(r)
      return spec.widget === undefined && spec.class?.split(' ').includes(LINK_CLASS_NAMES.link)
    })
    expect(linkMarks.length).toBeGreaterThanOrEqual(2)

    // 光标进入普通链接范围：源码态，该链接不再发射图标 widget（自动链接仍在渲染态）
    const inside = stateOf(text, text.indexOf('文字') + 1)
    const inRanges = buildLinkImageDecorationRanges(
      inside.state.doc, inside.field.tree, inside.state.selection, visible, undefined, [], null, { enabled: true },
    )
    const inIcons = inRanges.filter((r) => specOf(r).widget instanceof LiveLinkIconWidget)
    expect(inIcons).toHaveLength(1)
    expect(inIcons[0]!.from).toBe(autoOpen)
    // 活动链接标签内容 span 用源码样式（无 rendered-link 属性）
    const activeLinkMark = inRanges.find((r) => {
      const spec = specOf(r)
      return spec.class?.split(' ').includes(LINK_CLASS_NAMES.link) &&
        spec.attributes?.['data-vsidian-rendered-link'] === undefined &&
        r.from <= text.indexOf('文字') && r.to >= text.indexOf('文字') + 2
    })
    expect(activeLinkMark).toBeDefined()
  })

  it('纯图片链接、页内锚点与邮箱/非 http 自动链不生成图标；普通图片本身仍无图标 widget', () => {
    const text = '前 [![替代](图.png)](https://example.com/pic) 后 [跳转](#标题) 与 ![图](图.png) 与 <user@example.com> 与 <mailto:a@b.com> 与 <ftp://example.com/a>'
    const { state, field } = stateOf(text)
    const ranges = buildLinkImageDecorationRanges(
      state.doc, field.tree, state.selection, [{ from: 0, to: state.doc.length }],
      undefined, [], null, { enabled: true },
    )
    expect(ranges.some((r) => specOf(r).widget instanceof LiveLinkIconWidget)).toBe(false)
  })

  it('宽松链接：渲染态图标替换 `[`；源码态隐藏图标；图片链接不加图标', () => {
    const text = '前 [目标 文档](./目标 文档.md) 后'
    const { state, field } = stateOf(text)
    const ranges = buildLooseLinkDecorationRanges(
      state.doc, field.tree, state.selection, [{ from: 0, to: state.doc.length }],
      field.fm, undefined, [], null, { enabled: true },
    )
    const icon = ranges.find((r) => specOf(r).widget instanceof LiveLinkIconWidget)
    expect(icon).toBeDefined()
    expect(icon).toMatchObject({ from: text.indexOf('['), to: text.indexOf('[') + 1 })
    expect((specOf(icon!).widget as LiveLinkIconWidget).spec).toMatchObject({
      kind: 'local', mode: 'file', name: '目标 文档.md',
    })
    const inside = stateOf(text, text.indexOf('目标') + 1)
    const inRanges = buildLooseLinkDecorationRanges(
      inside.state.doc, inside.field.tree, inside.state.selection, [{ from: 0, to: inside.state.doc.length }],
      inside.field.fm, undefined, [], null, { enabled: true },
    )
    expect(inRanges.some((r) => specOf(r).widget instanceof LiveLinkIconWidget)).toBe(false)
  })

  it('双链：渲染态 widget 带图标（本文件锚点/页内锚点不带）；源码态隐藏图标', () => {
    const text = '前缀 [[目录/笔记|别名]] 与 [[#标题]] 与 [[第二关]]'
    const { state, field } = stateOf(text)
    const ranges = buildWikilinkDecorationRanges(
      state.doc, field.tree, state.selection, [{ from: 0, to: state.doc.length }],
      field.fm, null, { enabled: true },
    )
    const widgets = ranges
      .map((r) => specOf(r).widget)
      .filter((w): w is LiveWikilinkWidget => w instanceof LiveWikilinkWidget)
    expect(widgets).toHaveLength(3)
    expect(widgets[0]!.iconSpec).toMatchObject({ kind: 'local', mode: 'pending', name: '笔记', wikilink: true })
    expect(widgets[1]!.iconSpec).toEqual({ kind: 'none' })
    expect(widgets[2]!.iconSpec).toMatchObject({ kind: 'local', mode: 'pending', name: '第二关', wikilink: true })

    const inside = stateOf(text, text.indexOf('别名'))
    const inRanges = buildWikilinkDecorationRanges(
      inside.state.doc, inside.field.tree, inside.state.selection, [{ from: 0, to: inside.state.doc.length }],
      inside.field.fm, null, { enabled: true },
    )
    const activeWidgets = inRanges
      .map((r) => specOf(r).widget)
      .filter((w): w is LiveWikilinkWidget => w instanceof LiveWikilinkWidget)
    expect(activeWidgets).toHaveLength(2) // 第一个双链进入源码态（mark），其余仍渲染
  })

  it('未传选项时双链 widget 维持旧形态（无图标子节点）', () => {
    const text = '前缀 [[目标|别名]]'
    const { state, field } = stateOf(text)
    const ranges = buildWikilinkDecorationRanges(
      state.doc, field.tree, state.selection, [{ from: 0, to: state.doc.length }], field.fm,
    )
    const widget = ranges.map((r) => specOf(r).widget)
      .find((w): w is LiveWikilinkWidget => w instanceof LiveWikilinkWidget)!
    expect(widget.iconSpec).toEqual({ kind: 'none' })
    expect(widget.toDOM().querySelector(`.${LINK_ICON_CLASS}`)).toBeNull()
  })
})

describe('图标 widget DOM 边界', () => {
  it('普通链接图标：仅 .vsidian-link-icon + data-vsidian-rendered-link-icon，不挂链接类/属性', () => {
    const widget = new LiveLinkIconWidget({
      kind: 'web', origin: 'https://example.com', href: 'https://example.com/a',
    })
    const el = widget.toDOM()
    expect(el.className).toBe(LINK_ICON_CLASS)
    expect(el.getAttribute(LINK_ICON_RENDERED_ATTR)).toBe('true')
    expect(el.hasAttribute('data-vsidian-rendered-link')).toBe(false)
    expect(el.classList.contains(LINK_CLASS_NAMES.link)).toBe(false)
    expect(el.getAttribute('aria-hidden')).toBe('true')
    expect(el.textContent).toBe('')
    expect(el.querySelector('svg')).not.toBeNull()
  })

  it('私网/凭据网络链接（origin 为 null）：就地渲染兜底地球且零外发请求', () => {
    const sent: WebviewToHost[] = []
    applyLinkIconSettings({ 'link.icons': true, 'link.webIcons': true })
    const el = document.createElement('span')
    mountLiveLinkIcon(el, { kind: 'web', origin: null, href: 'http://127.0.0.1:8080/api' }, {
      session: () => ({ sessionId: 's1', docUri: 'file:///a.md' }),
      send: (m) => sent.push(m),
    })
    expect(el.querySelector('svg')).not.toBeNull()
    expect(sent).toEqual([])
  })

  it('invalidateLinkIcons 清除本地 stat 缓存并对在场无后缀图标重新请求宿主', () => {
    const sent: WebviewToHost[] = []
    applyLinkIconSettings({ 'link.icons': true, 'link.webIcons': true })
    const el = document.body.appendChild(document.createElement('span'))
    try {
      mountLiveLinkIcon(el, {
        kind: 'local', href: './第二关', mode: 'pending', name: '第二关', path: './第二关',
      }, {
        session: () => ({ sessionId: 's1', docUri: 'file:///a.md' }),
        send: (m) => sent.push(m),
      })
      expect(sent.filter((m) => m.kind === 'linkIcon.local.resolve')).toHaveLength(1)
      invalidateLinkIcons(document)
      expect(sent.filter((m) => m.kind === 'linkIcon.local.resolve')).toHaveLength(2)
    } finally {
      el.remove()
    }
  })

  it('在途网络站点图标请求超过缓存上限（129+ 并发）时不丢失第 129 个成功回包', () => {
    const sent: WebviewToHost[] = []
    applyLinkIconSettings({ 'link.icons': true, 'link.webIcons': true })
    const host = document.body.appendChild(document.createElement('div'))
    const preloads: Array<{ src: string; onload: (() => void) | null }> = []
    const origImage = globalThis.Image
    class FakeImage {
      onload: (() => void) | null = null
      onerror: (() => void) | null = null
      private _src = ''
      get src(): string { return this._src }
      set src(v: string) {
        this._src = v
        preloads.push(this)
      }
    }
    ;(globalThis as unknown as { Image: typeof Image }).Image = FakeImage as unknown as typeof Image
    try {
      const total = WEB_ORIGIN_CACHE_LIMIT + 3
      const elements: HTMLElement[] = []
      const ctx = {
        session: () => ({ sessionId: 's1', docUri: 'file:///a.md' }),
        send: (m: WebviewToHost) => sent.push(m),
      }
      for (let i = 0; i < total; i++) {
        const el = host.appendChild(document.createElement('span'))
        const origin = `https://site-${i}.example`
        mountLiveLinkIcon(el, { kind: 'web', origin, href: `${origin}/page` }, ctx)
        elements.push(el)
      }
      const reqs = sent.filter((m): m is Extract<WebviewToHost, { kind: 'linkIcon.web.resolve' }> =>
        m.kind === 'linkIcon.web.resolve')
      expect(reqs).toHaveLength(total)
      // 全部 131 个请求仍在途时依次返回成功结果（包含第 1 个与超过 128 边界后的第 129..131 个）
      for (let i = 0; i < reqs.length; i++) {
        const iconSrc = `data:image/svg+xml;base64,${Buffer.from(`<svg id="s${i}"/>`).toString('base64')}`
        expect(handleLinkIconHostMessage({
          kind: 'linkIcon.web.result', reqId: reqs[i]!.reqId, ok: true, iconSrc,
        })).toBe(true)
      }
      expect(preloads).toHaveLength(total)
      for (const p of preloads) {
        p.onload?.()
      }
      // 第 1 个、第 129 个及最后一个全部由地球替换为目标 <img>
      for (const idx of [0, WEB_ORIGIN_CACHE_LIMIT - 1, WEB_ORIGIN_CACHE_LIMIT, total - 1]) {
        const expected = `data:image/svg+xml;base64,${Buffer.from(`<svg id="s${idx}"/>`).toString('base64')}`
        const img = elements[idx]!.querySelector('img')
        expect(img, `index ${idx} 应渲染目标 img 而非地球兜底`).not.toBeNull()
        expect(img?.getAttribute('src')).toBe(expected)
      }
    } finally {
      ;(globalThis as unknown as { Image: typeof Image }).Image = origImage
      host.remove()
    }
  })

  it('双链 widget：图标位于首位且内部无文本，外层 span.textContent 仍精确等于显示文字', () => {
    const widget = new LiveWikilinkWidget('别名', {
      kind: 'web', origin: 'https://example.com', href: 'https://example.com',
    })
    const span = widget.toDOM()
    expect(span.className.split(' ')).toContain(WIKILINK_CLASS_NAMES.wikilink)
    expect(span.textContent).toBe('别名')
    const icon = span.firstElementChild!
    expect(icon.className).toBe(LINK_ICON_CLASS)
    expect(icon.textContent).toBe('')
    expect(icon.getAttribute('aria-hidden')).toBe('true')
    expect(span.childNodes[1]?.nodeType).toBe(Node.TEXT_NODE)
  })
})

describe('Reading 复制序列化与偏移计算按运行时身份跳过真实图标', () => {
  it('实际运行时图标（含 <img>）不计入偏移也不被复制', async () => {
    const source = '[链接文字](./x.md)'
    const blocks = splitReadingBlocks(source)
    const root = createReadingBlockElement(blocks[0]!, source)
    hydrateReadingLinkIcons(root)

    const link = root.querySelector('a')!
    const icon = link.firstElementChild as HTMLElement
    expect(icon).not.toBeNull()
    expect(isOwnedLinkIconNode(icon)).toBe(true)
    await vi.waitFor(() => {
      expect(icon.querySelector('img')).not.toBeNull()
    })
    expect(isOwnedLinkIconNode(icon.querySelector('img'))).toBe(true)

    const textNode = link.lastChild
    expect(textNode?.nodeType).toBe(Node.TEXT_NODE)
    expect(textNode?.nodeValue).toBe('链接文字')
    const startOffset = readingOffset(root, { node: textNode!, offset: 0 } as DomCaret)
    const endOffset = readingOffset(root, { node: textNode!, offset: 4 } as DomCaret)
    expect(startOffset).toBe(0)
    expect(endOffset).toBe(4)

    const caret = readingCaret(root, 2)
    expect(caret.node).toBe(textNode)
    expect(caret.offset).toBe(2)

    const copy = serializeReadingSelection(
      blocks,
      { srcStart: blocks[0]!.start, offset: startOffset! },
      { srcStart: blocks[0]!.start, offset: endOffset! },
    )
    expect(copy.text).toBe('链接文字')
    expect(copy.html).not.toContain('vsidian-link-icon')
    expect(copy.html).not.toContain('\uFFFC')
    expect(copy.html).not.toContain('data:image/')
  })

  it('带同名样式 .vsidian-link-icon 的普通正文：偏移非 null、光标可达、复制完整保留', () => {
    const source = '前<span class="vsidian-link-icon">保留我</span>后'
    const blocks = splitReadingBlocks(source)
    const root = createReadingBlockElement(blocks[0]!, source)
    hydrateReadingLinkIcons(root)

    const fakeSpan = root.querySelector<HTMLElement>(`span.${LINK_ICON_CLASS}`)!
    expect(fakeSpan).not.toBeNull()
    expect(isOwnedLinkIconNode(fakeSpan)).toBe(false)

    const middleText = fakeSpan.firstChild!
    expect(middleText.nodeType).toBe(Node.TEXT_NODE)
    expect(middleText.nodeValue).toBe('保留我')

    expect(readingOffset(root, { node: middleText, offset: 0 } as DomCaret)).toBe(1)
    expect(readingOffset(root, { node: middleText, offset: 2 } as DomCaret)).toBe(3)
    const caret = readingCaret(root, 2)
    expect(caret.node).toBe(middleText)
    expect(caret.offset).toBe(1)

    const copy = serializeReadingSelection(
      blocks,
      { srcStart: blocks[0]!.start, offset: 0 },
      { srcStart: blocks[0]!.start, offset: Infinity },
    )
    expect(copy.text).toBe('前保留我后')
    expect(copy.html).toContain('保留我')
  })

  it('链接内混排同名样式普通正文：跳过前置真实图标，保留同名样式正文偏移与复制', async () => {
    const source = '<a href="./x.md"><span class="vsidian-link-icon">保留我</span>后</a>'
    const blocks = splitReadingBlocks(source)
    const root = createReadingBlockElement(blocks[0]!, source)
    hydrateReadingLinkIcons(root)

    const link = root.querySelector('a')!
    const ownedIcon = link.firstElementChild as HTMLElement
    expect(isOwnedLinkIconNode(ownedIcon)).toBe(true)
    await vi.waitFor(() => {
      expect(ownedIcon.querySelector('img')).not.toBeNull()
    })
    const userSpan = link.children[1] as HTMLElement
    expect(userSpan.classList.contains(LINK_ICON_CLASS)).toBe(true)
    expect(isOwnedLinkIconNode(userSpan)).toBe(false)

    const middleText = userSpan.firstChild!
    const fromOffset = readingOffset(root, { node: middleText, offset: 0 } as DomCaret)
    const toOffset = readingOffset(root, { node: link.lastChild!, offset: 1 } as DomCaret)
    expect(fromOffset).toBe(0)
    expect(toOffset).toBe(4)

    const copy = serializeReadingSelection(
      blocks,
      { srcStart: blocks[0]!.start, offset: fromOffset! },
      { srcStart: blocks[0]!.start, offset: toOffset! },
    )
    expect(copy.text).toBe('保留我后')
    expect(copy.html).not.toContain('\uFFFC')
  })
})

describe('Live 点击图标与点击文字同通道激活链接', () => {
  it('渲染态单击图标上报 link.activate；源码态图标隐藏', () => {
    const sent: WebviewToHost[] = []
    const bridge: VsCodeBridge = {
      postMessage: (m) => sent.push(m as WebviewToHost),
      getState: () => undefined,
      setState: () => undefined,
    }
    const host = document.body.appendChild(document.createElement('div'))
    const controller = new WebviewSyncController(bridge)
    mountTestController(controller, host)
    try {
      const text = '前\n\n[目标](./目标.md)\n'
      controller.handleHostMessage({
        kind: 'init', sessionId: 'icon-live', docUri: 'file:///d%3A/notes/a.md', version: 1, text,
      })
      const view = controller.getView()!
      const icon = host.querySelector<HTMLElement>(`.${LINK_ICON_CLASS}[${LINK_ICON_RENDERED_ATTR}="true"]`)
      expect(icon).not.toBeNull()
      expect(host.querySelector('.vsidian-link')?.contains(icon)).toBe(false)
      expect(host.querySelectorAll('[data-vsidian-rendered-link="true"]').length).toBe(1)
      const hit = vi.spyOn(view, 'posAtCoords').mockReturnValue(text.indexOf('目标'))
      try {
        icon!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }))
        view.contentDOM.dispatchEvent(new MouseEvent('mouseup', { bubbles: true, cancelable: true, clientX: 10, clientY: 10 }))
        expect(sent.filter((m) => m.kind === 'link.activate')).toHaveLength(1)
        expect(sent.find((m) => m.kind === 'link.activate')).toMatchObject({ href: './目标.md' })
      } finally {
        hit.mockRestore()
      }
      // 光标进入链接范围：源码态（首定界符与尾部源码显形，无图标 widget）
      view.dispatch({ selection: { anchor: text.indexOf('目标') + 1 } })
      expect(host.querySelector(`.${LINK_ICON_CLASS}[${LINK_ICON_RENDERED_ATTR}="true"]`)).toBeNull()
    } finally {
      controller.dispose()
      host.remove()
    }
  })

  it('Live 悬停在图标与链接文字间移动不误触发离开', () => {
    const bridge: VsCodeBridge = {
      postMessage: () => undefined,
      getState: () => undefined,
      setState: () => undefined,
    }
    const host = document.body.appendChild(document.createElement('div'))
    const controller = new WebviewSyncController(bridge)
    mountTestController(controller, host)
    try {
      controller.handleHostMessage({
        kind: 'init', sessionId: 'icon-hover', docUri: 'file:///d%3A/notes/a.md', version: 1, text: '前\n\n[目标](./目标.md)\n',
      })
      const icon = host.querySelector<HTMLElement>(`.${LINK_ICON_CLASS}[${LINK_ICON_RENDERED_ATTR}="true"]`)!
      const link = host.querySelector<HTMLElement>('.vsidian-link')!
      expect(icon).not.toBeNull()
      expect(link).not.toBeNull()
      const leaveSpy = vi.spyOn(
        controller as unknown as { leaveHoverAndTip: (...args: unknown[]) => void },
        'leaveHoverAndTip',
      )
      // 文字 → 图标、图标 → 文字均归约到同一锚点，不触发 leaveHoverAndTip
      link.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: icon }))
      icon.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: link }))
      expect(leaveSpy).not.toHaveBeenCalled()
      // 离开到正文外部时正常触发离开
      link.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: host }))
      expect(leaveSpy).toHaveBeenCalledTimes(1)
    } finally {
      controller.dispose()
      host.remove()
    }
  })
})
