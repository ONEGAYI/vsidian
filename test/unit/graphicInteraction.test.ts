// 图形化代码块交互契约（工单 #111，控制器级 jsdom）：禁点击进编辑、
// edit 按钮迁移编辑入口、popup 打开/关闭/刷新/导出消息、阅读视图按钮组
// 形态（popup-only）。真实键鼠与观感回归在 test/browser 与集成层。
// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WebviewSyncController, type VsCodeBridge } from '../../src/webview/syncController'
import {
  __resetMermaidRenderStateForTest,
  __setMermaidApiForTest,
  type MermaidApi,
} from '../../src/webview/mermaidRender'
import { closeDiagramPopup, isDiagramPopupOpen, openGraphicPopup } from '../../src/webview/diagramPopup'
import { __registerGraphicRendererForTest } from '../../src/webview/graphicRenderers'
import { mermaidFencesField } from '../../src/webview/liveMermaid'
import type { WebviewToHost } from '../../src/shared/protocol'

const DOC_URI = 'file:///d%3A/notes/g.md'
const DOC = '```mermaid\nA-->B\n```\n'
const MOCK_SVG =
  '<svg id="mmd-r1" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 80">' +
  '<g id="n1"><rect width="120" height="80"></rect></g></svg>'

if (Range.prototype.getClientRects === undefined) {
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList
}

function makeBridge() {
  const sent: WebviewToHost[] = []
  const bridge: VsCodeBridge = {
    postMessage: (m) => sent.push(m as WebviewToHost),
    getState: () => undefined,
    setState: () => undefined,
  }
  return { bridge, sent }
}

function mockMermaid(): MermaidApi & { renders: string[] } {
  const renders: string[] = []
  const api: MermaidApi & { renders: string[] } = {
    renders,
    initialize() {},
    async render(_id, code) {
      renders.push(code)
      return { svg: MOCK_SVG }
    },
  }
  __setMermaidApiForTest(api)
  return api
}

async function settle(times = 14): Promise<void> {
  for (let i = 0; i < times; i++) {
    await Promise.resolve()
  }
}

const mounted: WebviewSyncController[] = []

function mountDoc(bridge: VsCodeBridge, text = DOC): WebviewSyncController {
  const controller = new WebviewSyncController(bridge)
  mounted.push(controller)
  const parent = document.createElement('div')
  document.body.appendChild(parent)
  controller.mount(parent)
  controller.handleHostMessage({
    kind: 'init',
    sessionId: 's1',
    docUri: DOC_URI,
    version: 1,
    text,
  })
  // 光标初始在文档头 = 围栏区间内（源码显形）；移到文末让呈现态 widget 发射
  const view = controller.getView()!
  view.dispatch({ selection: { anchor: view.state.doc.length } })
  return controller
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
})

afterEach(() => {
  const controllers = mounted.splice(0)
  try {
    for (const controller of controllers) controller.dispose()
    closeDiagramPopup()
    // 只走完编辑器当帧的测量/焦点回调，不能把秒级 toast 跑到自然过期。
    vi.advanceTimersByTime(16)
    expect(vi.getTimerCount()).toBe(0)
    expect(controllers.every(c => !c.getView())).toBe(true)
    expect(document.querySelector('.vsidian-toast-container')).toBeNull()
  } finally {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    __resetMermaidRenderStateForTest()
    document.body.textContent = ''
  }
})

describe('Live 视图：按钮组与禁点击（契约 1–3）', () => {
  it('渲染成功后 frame 内有 edit+popup 两枚按钮（仅渲染成功态显示由 CSS 承担）', async () => {
    mockMermaid()
    const { bridge } = makeBridge()
    const c = mountDoc(bridge)
    await settle()
    const frame = c.getView()!.dom.querySelector('.vsidian-graphic-frame')
    expect(frame).not.toBeNull()
    const inner = frame!.querySelector('.vsidian-mermaid')
    expect(inner!.getAttribute('data-vsidian-mermaid-state')).toBe('rendered')
    const buttons = frame!.querySelectorAll('.vsidian-graphic-chrome button')
    expect(buttons).toHaveLength(2)
    expect(frame!.querySelector('.vsidian-graphic-chrome-edit')).not.toBeNull()
    expect(frame!.querySelector('.vsidian-graphic-chrome-popup')).not.toBeNull()
  })

  it('点击图形本体：光标不落位、渲染图不退场（禁点击进编辑）', async () => {
    mockMermaid()
    const { bridge } = makeBridge()
    const c = mountDoc(bridge)
    await settle()
    const view = c.getView()!
    const anchorBefore = view.state.selection.main.anchor
    const frame = view.dom.querySelector('.vsidian-graphic-frame')!
    frame.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    frame.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
    frame.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await settle()
    expect(view.state.selection.main.anchor).toBe(anchorBefore)
    expect(view.dom.querySelector('.vsidian-graphic-frame')).not.toBeNull()
  })

  it('点击 edit 按钮：选中整个围栏区间、源码显形（编辑入口迁移）', async () => {
    mockMermaid()
    const { bridge } = makeBridge()
    const c = mountDoc(bridge)
    await settle()
    const view = c.getView()!
    const edit = view.dom.querySelector('.vsidian-graphic-chrome-edit') as HTMLButtonElement
    edit.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
    edit.click()
    await settle()
    // 非空选区覆盖整个围栏区间（与块级 HTML 的 onEdit 同一执行体形状）：
    // 区间不写死魔数，与围栏表事实源对齐
    const fence = view.state.field(mermaidFencesField).spans[0]!
    const sel = view.state.selection.main
    expect(sel.empty).toBe(false)
    expect(sel.anchor).toBe(fence.from)
    expect(sel.head).toBe(fence.to)
    expect(view.dom.querySelector('.vsidian-graphic-frame')).toBeNull()
    expect(view.state.doc.toString()).toBe(DOC)
  })

  it('同文档两处相同源码围栏：点第二块 edit 选中第二块区间（code+位置消歧，第一块不受影响）', async () => {
    mockMermaid()
    const { bridge } = makeBridge()
    // 尾段保证光标初始位（文末）在两块围栏之外——两块均发射呈现态 widget
    const text = DOC + '\n中间段。\n\n' + DOC + '\n尾段。\n'
    const c = mountDoc(bridge, text)
    await settle()
    const view = c.getView()!
    const edits = view.dom.querySelectorAll('.vsidian-graphic-chrome-edit')
    expect(edits.length).toBe(2)
    const second = edits[1] as HTMLButtonElement
    second.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true }))
    second.click()
    await settle()
    const fence = view.state.field(mermaidFencesField).spans[1]!
    expect(fence.from).toBeGreaterThan(text.indexOf('\n中间段'))
    const sel = view.state.selection.main
    expect(sel.empty).toBe(false)
    expect(sel.anchor).toBe(fence.from)
    expect(sel.head).toBe(fence.to)
    // 第二块显形退场、第一块呈现态保持
    expect(view.dom.querySelectorAll('.vsidian-graphic-frame').length).toBe(1)
    expect(view.state.doc.toString()).toBe(text)
  })
})

describe('图表弹窗（契约 4–6）', () => {
  it('popup 打开装载快照；Esc 关闭并恢复 body overflow', async () => {
    mockMermaid()
    const { bridge } = makeBridge()
    const c = mountDoc(bridge)
    await settle()
    ;(c.getView()!.dom.querySelector('.vsidian-graphic-chrome-popup') as HTMLButtonElement).click()
    await settle()
    expect(isDiagramPopupOpen()).toBe(true)
    const overlay = document.querySelector('.vsidian-diagram-overlay')
    expect(overlay).not.toBeNull()
    expect(overlay!.getAttribute('role')).toBe('dialog')
    expect(overlay!.querySelector('.vsidian-diagram-media svg')).not.toBeNull()
    expect(document.body.style.overflow).toBe('hidden')
    overlay!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    await settle()
    expect(isDiagramPopupOpen()).toBe(false)
    expect(document.querySelector('.vsidian-diagram-overlay')).toBeNull()
    expect(document.body.style.overflow).toBe('')
  })

  it('刷新按当前文档源码重取：围栏被改写后取新图，同源码命中缓存不重复 render', async () => {
    const api = mockMermaid()
    const { bridge } = makeBridge()
    const c = mountDoc(bridge)
    await settle()
    ;(c.getView()!.dom.querySelector('.vsidian-graphic-chrome-popup') as HTMLButtonElement).click()
    await settle()
    expect(api.renders.at(-1)).toBe('A-->B')
    ;(document.querySelector('.vsidian-diagram-refresh') as HTMLButtonElement).click()
    await settle()
    // 同源码命中渲染缓存：不重复 render，弹窗保持（规格契约 4 刷新语义）
    expect(api.renders.filter((code) => code === 'A-->B')).toHaveLength(1)
    expect(isDiagramPopupOpen()).toBe(true)
    // 模拟外部程序改写围栏（文档变化），刷新应取新源码重渲染
    const view = c.getView()!
    const at = view.state.doc.toString().indexOf('A-->B')
    view.dispatch({ changes: { from: at, to: at + 'A-->B'.length, insert: 'C-->D' } })
    ;(document.querySelector('.vsidian-diagram-refresh') as HTMLButtonElement).click()
    await settle()
    expect(api.renders.at(-1)).toBe('C-->D')
    expect(document.querySelector('.vsidian-diagram-media svg')).not.toBeNull()
    expect(isDiagramPopupOpen()).toBe(true)
  })

  it('提供者未交付 SVG 时不出现空白弹窗和无效的复制按钮', async () => {
    vi.stubGlobal('navigator', { clipboard: { writeText: vi.fn() } })
    const dispose = __registerGraphicRendererForTest('empty-diagram', {
      renderInto() {},
      async renderSvg() { return { ok: true, svg: '' } },
    })
    try {
      openGraphicPopup('empty-diagram', 'diagram')
      await settle()
      expect(document.querySelector('.vsidian-diagram-toolbar [data-vsidian-command]')).toBeNull()
      expect(document.querySelector('.vsidian-diagram-error')?.textContent).toBe(t('graphic.popupRenderFailed'))
    } finally {
      dispose()
    }
  })

  it('装载失败错误态：close/refresh 保留可用（外部修好源码可原地重取），导出禁用', async () => {
    const api: MermaidApi = {
      initialize() {},
      async render() {
        throw new Error('syntax error')
      },
    }
    __setMermaidApiForTest(api)
    const { bridge } = makeBridge()
    const c = mountDoc(bridge)
    await settle()
    ;(c.getView()!.dom.querySelector('.vsidian-graphic-chrome-popup') as HTMLButtonElement).click()
    await settle()
    const disabled = (cls: string) =>
      (document.querySelector(cls) as HTMLButtonElement).disabled
    expect(document.querySelector('.vsidian-diagram-error')).not.toBeNull()
    expect(disabled('.vsidian-diagram-close')).toBe(false)
    expect(disabled('.vsidian-diagram-refresh')).toBe(false)
    expect(disabled('.vsidian-diagram-export-svg')).toBe(true)
    expect(disabled('.vsidian-diagram-export-png')).toBe(true)
  })

  it('单击图形本体不关闭弹窗（仅空白区单击关闭）', async () => {
    mockMermaid()
    const { bridge } = makeBridge()
    const c = mountDoc(bridge)
    await settle()
    ;(c.getView()!.dom.querySelector('.vsidian-graphic-chrome-popup') as HTMLButtonElement).click()
    await settle()
    const stage = document.querySelector('.vsidian-diagram-stage') as HTMLElement
    const mk = (type: string) => {
      // jsdom 无 PointerEvent：MouseEvent 冒充（type 决定分派，浏览器层
      // 由真实键鼠回归覆盖）
      const ev = new MouseEvent(type, { bubbles: true, cancelable: true })
      Object.defineProperty(ev, 'pointerId', { value: 1 })
      return ev
    }
    // 点在图上：down 的原始 target 是 SVG 子树，up 因 capture 重定向到
    // stage——不得判为空白关闭
    const svg = document.querySelector('.vsidian-diagram-media svg') as SVGElement
    svg.dispatchEvent(mk('pointerdown'))
    stage.dispatchEvent(mk('pointerup'))
    await settle()
    expect(isDiagramPopupOpen()).toBe(true)
    // 点纯空白（target = stage）：关闭
    stage.dispatchEvent(mk('pointerdown'))
    stage.dispatchEvent(mk('pointerup'))
    await settle()
    expect(isDiagramPopupOpen()).toBe(false)
  })

  it('导出 SVG：经桥发出 diagram.export（含序列化 SVG 文本）', async () => {
    mockMermaid()
    const { bridge, sent } = makeBridge()
    const c = mountDoc(bridge)
    await settle()
    ;(c.getView()!.dom.querySelector('.vsidian-graphic-chrome-popup') as HTMLButtonElement).click()
    await settle()
    ;(document.querySelector('.vsidian-diagram-export-svg') as HTMLButtonElement).click()
    await settle()
    const msg = sent.find((m): m is Extract<WebviewToHost, { kind: 'diagram.export' }> =>
      m.kind === 'diagram.export')
    expect(msg).toBeDefined()
    expect(msg!.format).toBe('svg')
    expect(msg!.fileName).toBe('mermaid-diagram.svg')
    expect(msg!.content).toContain('<svg')
    expect(msg!.sessionId).toBe('s1')
  })

  it('graphic.test.popup 钩子：action 只点工具条导出按钮，不重开弹窗清快照', async () => {
    mockMermaid()
    const { bridge, sent } = makeBridge()
    const c = mountDoc(bridge)
    await settle()
    // 开弹窗并等装载完成（集成用例同款前置）
    c.handleHostMessage({ kind: 'graphic.test.popup', view: 'live', index: 0 })
    await settle(20)
    expect(document.querySelector('.vsidian-diagram-media svg')).not.toBeNull()
    // action 路径：不重新点 popup 按钮（重开会清空快照使导出点击落空）
    c.handleHostMessage({ kind: 'graphic.test.popup', view: 'live', index: 0, action: 'export-svg' })
    await settle()
    const msg = sent.find((m): m is Extract<WebviewToHost, { kind: 'diagram.export' }> =>
      m.kind === 'diagram.export')
    expect(msg).toBeDefined()
    expect(msg!.format).toBe('svg')
  })

  it('PNG 光栅化不可用（jsdom 无 canvas）：弹窗内降级提示条、不发 diagram.export', async () => {
    mockMermaid()
    const { bridge, sent } = makeBridge()
    const c = mountDoc(bridge)
    await settle()
    ;(c.getView()!.dom.querySelector('.vsidian-graphic-chrome-popup') as HTMLButtonElement).click()
    await settle()
    ;(document.querySelector('.vsidian-diagram-export-png') as HTMLButtonElement).click()
    await settle()
    const note = document.querySelector('.vsidian-diagram-note') as HTMLElement | null
    expect(note).not.toBeNull()
    expect(note!.textContent).not.toBe('')
    expect(sent.filter((m) => m.kind === 'diagram.export')).toHaveLength(0)
    // 提示条点击即消失
    note!.click()
    expect(document.querySelector('.vsidian-diagram-note')).toBeNull()
  })
})

describe('阅读视图：按钮组形态（契约 1 的阅读侧）', () => {
  it('渲染容器被包进 frame，按钮组仅 popup 一枚（无 edit）', async () => {
    mockMermaid()
    const { bridge } = makeBridge()
    const c = mountDoc(bridge)
    c.handleHostMessage({ kind: 'view.mode.set', mode: 'reading' })
    await settle()
    const frames = [...document.querySelectorAll('.vsidian-graphic-frame')].filter(
      (el) => el.closest('.vsidian-reading-block') !== null,
    )
    expect(frames.length).toBeGreaterThanOrEqual(1)
    const frame = frames[0]!
    expect(frame.querySelector('.vsidian-mermaid')!.getAttribute('data-vsidian-mermaid-state'))
      .toBe('rendered')
    const buttons = frame.querySelectorAll('.vsidian-graphic-chrome button')
    expect(buttons).toHaveLength(1)
    expect(frame.querySelector('.vsidian-graphic-chrome-edit')).toBeNull()
    expect(frame.querySelector('.vsidian-graphic-chrome-popup')).not.toBeNull()
  })
})

// ---- #438、#805 图形专属簇（graphicOps：呈现 gate 与执行通道）----
// 菜单注入通道（contextMenu.test.*）驱动：渲染态 DOM 探针进快照 → 簇呈现
// 与置灰；命令执行（弹窗单例 / 导出直发出站 / PNG 降级 toast / 复制源码
// 桥写）；执行前锚点重验。导出载荷形态经宿主侧既有校验器复检
// （validateDiagramExportPayload，纯逻辑 node 直驱）。
import { validateDiagramExportPayload } from '../../src/host/diagramExportValidate'
import { t } from '../../src/shared/i18n'

describe('图形专属簇（#438、#805）：渲染态 gate 与命令执行', () => {
  const menuEl = () => document.querySelector<HTMLElement>('.vsidian-context-menu')
  const buttonOf = (command: string) =>
    menuEl()?.querySelector<HTMLButtonElement>(`button[data-vsidian-command="${command}"]`)
  const openMenuAt = (c: ReturnType<typeof mountDoc>, pos: number) =>
    c.handleHostMessage({ kind: 'contextMenu.test.contextMenu', pos })

  it('无 Web 剪贴板时保留四项；快照负载携带 rendered=true（DOM 探针）', async () => {
    mockMermaid()
    const { bridge } = makeBridge()
    const c = mountDoc(bridge)
    await settle()
    openMenuAt(c, DOC.indexOf('A-->B'))
    const snapshot = c.getContextMenuSnapshot()
    expect(snapshot?.zone).toBe('graphic')
    expect(snapshot?.graphic?.rendered).toBe(true)
    expect(buttonOf('graphicCopyImage')).toBeNull()
    expect(buttonOf('graphicCopySvg')).toBeNull()
    for (const command of ['graphicPopup', 'graphicExportSvg', 'graphicExportPng', 'graphicCopySource']) {
      expect(buttonOf(command), `${command} 应在 graphicOps 簇中`).toBeTruthy()
      expect(buttonOf(command)!.disabled, `${command} 渲染成功态应可用`).toBe(false)
    }
    c.handleHostMessage({ kind: 'contextMenu.test.menuClose' })
  })

  it('右键与光标命令都复制独立 SVG；缺少图片剪贴板时不虚设图片操作', async () => {
    const writeText = vi.fn(async (_svg: string) => {})
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    mockMermaid()
    const { bridge, sent } = makeBridge()
    const c = mountDoc(bridge)
    await settle()
    openMenuAt(c, DOC.indexOf('A-->B'))
    expect(buttonOf('graphicCopyImage')).toBeNull()
    expect(buttonOf('graphicCopySvg')?.textContent).toContain(t('contextMenu.graphicCopySvg'))
    buttonOf('graphicCopySvg')!.click()
    await settle()
    const svg = writeText.mock.calls[0]?.[0]
    expect(svg).toContain('width="120"')
    expect(svg).toContain('<g id="n1">')
    const view = c.getView()!
    view.dispatch({ selection: { anchor: DOC.indexOf('A-->B') } })
    c.handleHostMessage({ kind: 'ui.command', op: 'graphicCopySvg' })
    await settle()
    expect(writeText).toHaveBeenCalledTimes(2)
    expect(writeText).toHaveBeenLastCalledWith(svg)
    expect(sent.filter(m => ['edit.request', 'clipboard.write', 'diagram.export'].includes(m.kind))).toHaveLength(0)
    expect(view.state.doc.toString()).toBe(DOC)
  })

  it('剪贴板拒绝写入：菜单原位报错，弹窗内提示；不拿源码或导出来替代', async () => {
    const writeText = vi.fn(async () => { throw new Error('denied') })
    vi.stubGlobal('navigator', { clipboard: { writeText } })
    mockMermaid()
    const { bridge, sent } = makeBridge()
    const c = mountDoc(bridge)
    await settle()
    openMenuAt(c, DOC.indexOf('A-->B'))
    buttonOf('graphicCopySvg')!.click()
    await settle()
    expect(document.querySelector('.vsidian-toast[data-severity="error"]')?.textContent).toBe(t('graphic.copyFailed'))
    c.handleHostMessage({ kind: 'graphic.test.popup', view: 'live', index: 0 })
    await settle()
    const toolbar = document.querySelector('.vsidian-diagram-toolbar')!
    expect(toolbar.querySelector('[data-vsidian-command="graphicCopyImage"]')).toBeNull()
    toolbar.querySelector<HTMLButtonElement>('[data-vsidian-command="graphicCopySvg"]')!.click()
    await settle()
    expect(document.querySelector('.vsidian-diagram-note')?.textContent).toBe(t('graphic.copyFailed'))
    expect(writeText).toHaveBeenCalledTimes(2)
    expect(sent.filter(m => ['clipboard.write', 'diagram.export'].includes(m.kind))).toHaveLength(0)
  })

  it('错误降级块：弹窗/导出三项置灰、复制源码仍亮（探针 rendered=false）', async () => {
    const api: MermaidApi = {
      initialize() {},
      async render() {
        throw new Error('syntax error')
      },
    }
    __setMermaidApiForTest(api)
    const { bridge } = makeBridge()
    const c = mountDoc(bridge)
    await settle()
    openMenuAt(c, DOC.indexOf('A-->B'))
    expect(c.getContextMenuSnapshot()?.graphic?.rendered).toBe(false)
    expect(buttonOf('graphicPopup')!.disabled).toBe(true)
    expect(buttonOf('graphicExportSvg')!.disabled).toBe(true)
    expect(buttonOf('graphicExportPng')!.disabled).toBe(true)
    expect(buttonOf('graphicCopySource')!.disabled, '错误块取源码仍可用').toBe(false)
    c.handleHostMessage({ kind: 'contextMenu.test.menuClose' })
  })

  it('menuClick graphicPopup：弹窗打开（单例）；执行后菜单关闭', async () => {
    mockMermaid()
    const { bridge } = makeBridge()
    const c = mountDoc(bridge)
    await settle()
    openMenuAt(c, DOC.indexOf('A-->B'))
    c.handleHostMessage({ kind: 'contextMenu.test.menuClick', command: 'graphicPopup' })
    await settle()
    expect(isDiagramPopupOpen()).toBe(true)
    expect(menuEl(), '命令执行后菜单应关闭').toBeNull()
    // 单例（openGraphicPopup 内部 closeDiagramPopup + popupMutex 语义继承）
    openMenuAt(c, DOC.indexOf('A-->B'))
    c.handleHostMessage({ kind: 'contextMenu.test.menuClick', command: 'graphicPopup' })
    await settle()
    expect(document.querySelectorAll('.vsidian-diagram-overlay')).toHaveLength(1)
    closeDiagramPopup()
  })

  it('menuClick graphicExportSvg：不经弹窗直发 diagram.export，载荷过宿主校验器', async () => {
    mockMermaid()
    const { bridge, sent } = makeBridge()
    const c = mountDoc(bridge)
    await settle()
    openMenuAt(c, DOC.indexOf('A-->B'))
    c.handleHostMessage({ kind: 'contextMenu.test.menuClick', command: 'graphicExportSvg' })
    await settle()
    expect(isDiagramPopupOpen(), '导出不得开弹窗').toBe(false)
    const msg = sent.find((m): m is Extract<WebviewToHost, { kind: 'diagram.export' }> =>
      m.kind === 'diagram.export')
    expect(msg).toBeDefined()
    expect(msg!.format).toBe('svg')
    expect(msg!.fileName).toBe('mermaid-diagram.svg')
    expect(msg!.content).toContain('<svg')
    expect(msg!.sessionId).toBe('s1')
    expect(typeof msg!.reqId).toBe('number')
    // 载荷形态过宿主侧既有校验（导出直发链路的载荷契约复用）
    expect(validateDiagramExportPayload(msg!)).toBe(true)
    expect(c.getView()!.state.doc.toString()).toBe(DOC)
  })

  it('menuClick graphicExportPng（jsdom 无 canvas）：toast 降级提示、零出站', async () => {
    mockMermaid()
    const { bridge, sent } = makeBridge()
    const c = mountDoc(bridge)
    await settle()
    openMenuAt(c, DOC.indexOf('A-->B'))
    c.handleHostMessage({ kind: 'contextMenu.test.menuClick', command: 'graphicExportPng' })
    await settle()
    expect(sent.filter((m) => m.kind === 'diagram.export')).toHaveLength(0)
    const toast = document.querySelector<HTMLElement>('.vsidian-toast')
    expect(toast, 'PNG 不可用应走 toast 提示（不用 window.alert）').toBeTruthy()
    expect(toast!.getAttribute('data-severity')).toBe('warning')
    expect(toast!.textContent).toBe(t('graphic.exportPngUnavailable'))
  })

  it('menuClick graphicCopySource：围栏源码经宿主剪贴板桥直写，零写回', async () => {
    mockMermaid()
    const { bridge, sent } = makeBridge()
    const c = mountDoc(bridge)
    await settle()
    openMenuAt(c, DOC.indexOf('A-->B'))
    c.handleHostMessage({ kind: 'contextMenu.test.menuClick', command: 'graphicCopySource' })
    await settle()
    expect(sent).toContainEqual({ kind: 'clipboard.write', text: 'A-->B' })
    expect(sent.filter((m) => m.kind === 'edit.request')).toHaveLength(0)
    expect(c.getView()!.state.doc.toString()).toBe(DOC)
  })

  it('执行前重验：菜单打开期间文档被外部改写，graphicCopySource 放弃（零出站）', async () => {
    mockMermaid()
    const { bridge, sent } = makeBridge()
    const c = mountDoc(bridge)
    await settle()
    openMenuAt(c, DOC.indexOf('A-->B'))
    c.handleHostMessage({
      kind: 'doc.changed', version: 2, changes: [{ offset: 0, length: 0, text: 'x' }], origin: 'external',
    })
    sent.length = 0
    c.handleHostMessage({ kind: 'contextMenu.test.menuClick', command: 'graphicCopySource' })
    await settle()
    expect(sent.filter((m) => m.kind === 'clipboard.write')).toHaveLength(0)
    expect(menuEl(), '放弃路径同样关闭菜单').toBeNull()
  })

  it('键位/命令面板入口（ui.command）：光标在图形块执行复制源码；正文光标静默', async () => {
    mockMermaid()
    const { bridge, sent } = makeBridge()
    const c = mountDoc(bridge)
    await settle()
    const view = c.getView()!
    view.dispatch({ selection: { anchor: DOC.indexOf('A-->B'), head: DOC.indexOf('A-->B') } })
    c.handleHostMessage({ kind: 'ui.command', op: 'graphicCopySource' })
    await settle()
    expect(sent).toContainEqual({ kind: 'clipboard.write', text: 'A-->B' })
    sent.length = 0
    view.dispatch({ selection: { anchor: view.state.doc.length, head: view.state.doc.length } })
    c.handleHostMessage({ kind: 'ui.command', op: 'graphicCopySource' })
    await settle()
    expect(sent.filter((m) => m.kind === 'clipboard.write')).toHaveLength(0)
  })
})
