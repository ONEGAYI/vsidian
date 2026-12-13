// 图表弹窗（工单 #111，规格契约 4–5）：webview 内全屏模态浮层，放大浏览
// 图形化代码块的渲染结果。内容为打开时快照（按围栏源码经渲染管线取图，
// 缓存优先），工具条「刷新」按当前源码重取；缩放写 SVG 的 width/height
// （viewBox 矢量重排保清晰），transform 只承担平移——不用 transform:scale
// 光栅化拉伸。键盘（+/-/0/方向/Esc）只在弹窗内生效；关闭恢复先前焦点。
// 导出经 setDiagramExportSender 注入的出站通道交宿主另存为（SVG 矢量、
// PNG 光栅化失败时按规格降级为仅 SVG 并提示）。
import { t } from '../shared/i18n'
import { locateGraphicFenceCode } from '../shared/markdownDoc'
import { GRAPHIC_LANG_ATTR, MERMAID_CLASS_NAMES, MERMAID_CODE_ATTR } from '../shared/mermaid'
import { claimPopup, releasePopup } from './popupMutex'
import { effectiveGraphicRendererFor, effectiveGraphicSvgExport, hasEffectiveGraphicRenderer, renderGraphicBlockInto } from './graphicRenderers'
import { GRAPHIC_CHROME_CLASS_NAMES, wrapGraphicFrame } from './graphicBlockChrome'
import type { RendererFrame, SourceLease } from './rendererSources'
import type { AddonRendererMode } from '../shared/addonRenderers'
import {
  copyDiagram,
  diagramCopyCapabilities,
  type DiagramCopyFormat,
  rasterizeDiagramPng,
  readSvgIntrinsicSize,
  serializeDiagramSvg,
  type IntrinsicSize,
} from './diagramExport'
import {
  POPUP_DRAG_SLOP,
  POPUP_FALLBACK_SIZE,
  containFitTransform,
  panTransform,
  POPUP_PAN_KEY_STEP,
  POPUP_ZOOM_STEP,
  zoomAtTransform,
  type PopupTransform,
} from './diagramPopupGeometry'

export const DIAGRAM_POPUP_CLASS_NAMES = {
  overlay: 'vsidian-diagram-overlay',
  backdrop: 'vsidian-diagram-backdrop',
  stage: 'vsidian-diagram-stage',
  media: 'vsidian-diagram-media',
  error: 'vsidian-diagram-error',
  note: 'vsidian-diagram-note',
  toolbar: 'vsidian-diagram-toolbar',
  zoomOut: 'vsidian-diagram-zoom-out',
  zoomLabel: 'vsidian-diagram-zoom-label',
  zoomIn: 'vsidian-diagram-zoom-in',
  reset: 'vsidian-diagram-reset',
  refresh: 'vsidian-diagram-refresh',
  exportSvg: 'vsidian-diagram-export-svg',
  exportPng: 'vsidian-diagram-export-png',
  close: 'vsidian-diagram-close',
} as const

/** 复用正文菜单命令标记。换语言时，已打开工具条也按同一对命令刷新。 */
export const DIAGRAM_COPY_BUTTONS = [
  { format: 'image', command: 'graphicCopyImage' },
  { format: 'svg', command: 'graphicCopySvg' },
] as const

/** 导出出站消息（宿主侧补 sessionId/docUri 后走 diagram.export） */
export interface DiagramExportRequest {
  kind: 'diagram.export'
  reqId: number
  format: 'svg' | 'png'
  fileName: string
  /** SVG 为文档文本；PNG 为 dataURL 去前缀的 base64 */
  content: string
}

let exportSender: ((req: DiagramExportRequest) => void) | null = null
let exportReqSeq = 0

/** 装配导出通道（syncController.mount 注入；出站时补会话字段） */
export function setDiagramExportSender(sender: ((req: DiagramExportRequest) => void) | null): void {
  exportSender = sender
}

/** 当前文档全文提供者（syncController.mount 注入；刷新语义的源码来源——
 *  live CM6 state 是文本权威，阅读视图只是呈现切换） */
let docSource: (() => string | null) | null = null

/** 装配文档源（syncController.mount 注入；dispose 清空） */
export function setDiagramPopupDocSource(source: (() => string | null) | null): void {
  docSource = source
}

function sendExport(format: 'svg' | 'png', language: string, content: string): void {
  if (!exportSender) {
    return
  }
  exportReqSeq += 1
  exportSender({
    kind: 'diagram.export',
    reqId: exportReqSeq,
    format,
    fileName: `${language.toLowerCase()}-diagram.${format}`,
    content,
  })
}

// ---- 单例浮层状态 ----

interface PopupState {
  source?: RendererFrame
  lease?: SourceLease
  overlay: HTMLElement
  stage: HTMLElement
  media: HTMLElement
  toolbar: HTMLElement
  zoomLabel: HTMLElement
  language: string
  code: string
  /** #358 T09 来源视图模式（弹窗取图走该模式下的生效提供者） */
  mode: AddonRendererMode
  /** P2-10（#287）实例文档源（打开时捕获的调用方编辑器——嵌入内部 Live
   *  的图形块弹窗刷新按 B 全文重定位；缺省回落全局 docSource（主正文）） */
  instanceDocSource: (() => string | null) | null
  /** 当前快照的 SVG 字符串与内在尺寸（导出与缩放基准） */
  svg: string | null
  intrinsic: IntrinsicSize
  transform: PopupTransform
  /** 装载代次：丢弃过期异步结果（刷新连点/关闭后回插） */
  loadSeq: number
  /** 降级提示条（PNG 不可用等）：单例复用，避免连点堆叠 */
  note: HTMLElement | null
  noteTimer: number | null
  prevFocus: HTMLElement | null
  prevBodyOverflow: string
  cleanups: Array<() => void>
}

let popup: PopupState | null = null

export function isDiagramPopupOpen(): boolean {
  return popup !== null
}

export function closeDiagramPopup(): void {
  if (!popup) {
    return
  }
  const p = popup
  popup = null
  p.lease?.release()
  releasePopup(closeDiagramPopup)
  for (const cleanup of p.cleanups) {
    cleanup()
  }
  p.overlay.remove()
  document.body.style.overflow = p.prevBodyOverflow
  if (p.prevFocus && p.prevFocus.isConnected) {
    p.prevFocus.focus()
  }
}

function applyTransform(p: PopupState): void {
  const svg = p.media.querySelector('svg')
  if (svg instanceof SVGSVGElement) {
    svg.style.removeProperty('max-width')
    svg.style.width = `${Math.round(p.intrinsic.w * p.transform.scale)}px`
    svg.style.height = `${Math.round(p.intrinsic.h * p.transform.scale)}px`
  }
  // 缩放写实际尺寸（矢量重排）；transform 只承担平移
  p.media.style.transform = `translate(${p.transform.panX}px, ${p.transform.panY}px)`
  p.zoomLabel.textContent = `${Math.round(p.transform.scale * 100)}%`
}

function zoomBy(p: PopupState, factor: number, anchor?: { x: number; y: number }): void {
  // 缺省锚点 {0,0} = 舞台中心（坐标约定见 diagramPopupGeometry）
  const point = anchor ?? { x: 0, y: 0 }
  p.transform = zoomAtTransform(p.transform, point, factor)
  applyTransform(p)
}

function toolbarButton(
  target: string | { command: string },
  label: string,
  icon: string,
  onClick: () => void,
  disabled = false,
): HTMLButtonElement {
  const btn = document.createElement('button')
  btn.type = 'button'
  if (typeof target === 'string') btn.className = target
  else btn.dataset['vsidianCommand'] = target.command
  btn.setAttribute('aria-label', label)
  btn.setAttribute('data-tooltip', label)

  btn.innerHTML = icon
  btn.disabled = disabled
  btn.addEventListener('click', onClick)
  return btn
}

const TB_ICON = {
  minus:
    '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" aria-hidden="true"><path d="M3.5 8h9"></path></svg>',
  plus:
    '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" aria-hidden="true"><path d="M8 3.5v9M3.5 8h9"></path></svg>',
  reset:
    '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M13 8a5 5 0 1 1-1.6-3.7"></path><path d="M13 2.8v2.4h-2.4"></path></svg>',
  refresh:
    '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2.5 8a5.5 5.5 0 0 1 9.4-3.9L13.5 5.5"></path><path d="M13.5 2.5v3h-3"></path><path d="M13.5 8a5.5 5.5 0 0 1-9.4 3.9L2.5 10.5"></path><path d="M2.5 13.5v-3h3"></path></svg>',
  download:
    '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 2.5v7.5"></path><path d="M5 7.5l3 3 3-3"></path><path d="M2.5 13.5h11"></path></svg>',
  copyImage:
    '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 11V2h9"/><rect x="4.5" y="4.5" width="10" height="9.5" rx="1"/><circle cx="11.5" cy="7.5" r=".7"/><path d="m5 12 3-3 4.5 4.5"/></svg>',
  copySvg:
    '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M2 11V2h9M7 6 4 9.5 7 13M11.5 6l3 3.5-3 3.5M10 5l-1.5 9"/></svg>',
  close:
    '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"></path></svg>',
}

async function loadSnapshot(p: PopupState): Promise<void> {
  const seq = ++p.loadSeq
  for (const button of p.toolbar.querySelectorAll('button[data-vsidian-command]')) button.remove()
  dismissPopupNote(p)
  p.lease?.release()
  p.lease = undefined
  const canvasBackground = getComputedStyle(document.body).getPropertyValue('--vscode-editor-background')
  const renderer = effectiveGraphicRendererFor(p.language, p.mode)
  const result = renderer
    ? await renderer.renderSvg(p.code, {
        frame: p.source,
        retain: lease => { p.lease = lease },
        invalidate: () => { if (popup === p && seq === p.loadSeq) closeDiagramPopup() },
      })
    : { ok: false as const, message: t('decor.mermaidUnavailable') }
  if (popup !== p || seq !== p.loadSeq) {
    return // 已关闭或已有更新的装载在途
  }
  const tpl = document.createElement('template')
  if (result.ok) tpl.innerHTML = result.svg
  // 提供者可能自行处理错误并返回空串或占位文字；没有图就不显示复制入口。
  if (!result.ok || !tpl.content.querySelector('svg')) {
    p.svg = null
    p.media.textContent = ''
    const error = document.createElement('div')
    error.className = DIAGRAM_POPUP_CLASS_NAMES.error
    error.setAttribute('role', 'note')
    error.textContent = result.ok ? t('graphic.popupRenderFailed') : result.message
    p.media.appendChild(error)
    for (const btn of p.toolbar.querySelectorAll('button')) {
      // 错误态保留 close 与 refresh：源码在外部被修好后可原地重取
      // （refresh 语义见 refreshSnapshot），无需关闭重开
      if (
        !btn.classList.contains(DIAGRAM_POPUP_CLASS_NAMES.close) &&
        !btn.classList.contains(DIAGRAM_POPUP_CLASS_NAMES.refresh)
      ) {
        btn.disabled = true
      }
    }
    return
  }
  p.svg = result.svg
  const capabilities = diagramCopyCapabilities()
  const before = p.toolbar.querySelector(`.${DIAGRAM_POPUP_CLASS_NAMES.exportSvg}`)
  for (const { format, command } of DIAGRAM_COPY_BUTTONS) {
    if (!capabilities[format]) continue
    const button = toolbarButton({ command }, t(`contextMenu.${command}`),
      format === 'image' ? TB_ICON.copyImage : TB_ICON.copySvg, () => void copySnapshot(p, format))
    p.toolbar.insertBefore(button, before)
  }
  // 画布与图形配色一起保留为快照，刷新时再按当前宿主主题重取。
  p.media.style.setProperty('--vscode-editor-background', canvasBackground)
  p.intrinsic = readSvgIntrinsicSize(result.svg) ?? POPUP_FALLBACK_SIZE
  p.media.textContent = ''
  p.media.appendChild(tpl.content)
  for (const btn of p.toolbar.querySelectorAll('button')) {
    btn.disabled = false
  }
  p.transform = containFitTransform(
    { w: p.stage.clientWidth, h: p.stage.clientHeight },
    p.intrinsic,
  )
  applyTransform(p)
}

/** 刷新语义（规格契约 4）：按当前文档源码重取——经文档源在当前
 *  全文中重定位该语言围栏的最新内容（外部变更主场景），重定位失败
 *  （文档不可得或歧义）回退打开时快照。P2-10：实例源优先（嵌入内部
 *  Live 的弹窗按 B 全文重定位，不读主正文） */
function refreshSnapshot(p: PopupState): void {
  const doc = (p.instanceDocSource ?? docSource)?.() ?? null
  if (doc !== null) {
    const fresh = locateGraphicFenceCode(doc, p.language, p.code)
    if (fresh !== null && fresh !== p.code) {
      p.code = fresh
    }
  }
  void loadSnapshot(p)
}

/** 弹窗内降级提示条（替代 window.alert——宿主 webview 的 sandbox iframe
 *  无 allow-modals，alert 会被静默吞掉，规格要求的「明确回报」就落空） */
function showPopupNote(p: PopupState, message: string): void {
  dismissPopupNote(p)
  const note = document.createElement('div')
  note.className = DIAGRAM_POPUP_CLASS_NAMES.note
  note.setAttribute('role', 'note')
  note.textContent = message
  p.overlay.appendChild(note)
  const dismiss = () => {
    if (p.noteTimer !== null) {
      window.clearTimeout(p.noteTimer)
      p.noteTimer = null
    }
    note.remove()
    if (p.note === note) {
      p.note = null
    }
  }
  note.addEventListener('click', dismiss)
  p.note = note
  p.noteTimer = window.setTimeout(dismiss, 5000)
}

function dismissPopupNote(p: PopupState): void {
  p.note?.click()
}

async function copySnapshot(p: PopupState, format: DiagramCopyFormat): Promise<void> {
  if (!p.svg) return
  const seq = p.loadSeq
  const current = () => popup === p && seq === p.loadSeq && (!p.lease || p.lease.current())
  const ok = await copyDiagram(format, p.svg, p.intrinsic, current)
  if (current()) {
    showPopupNote(p, t(!ok ? 'graphic.copyFailed' : format === 'image' ? 'graphic.imageCopied' : 'graphic.svgCopied'))
  }
}

async function exportPng(p: PopupState): Promise<void> {
  if (!p.svg) {
    return
  }
  const seq = p.loadSeq
  const serialized = serializeDiagramSvg(p.svg, p.intrinsic)
  const dataUrl = await rasterizeDiagramPng(serialized, p.intrinsic)
  if (popup !== p || seq !== p.loadSeq) {
    return // 光栅化期间弹窗已关闭：放弃在途导出（用户已取消意图）
  }
  if (!dataUrl) {
    // 规格契约 6：PNG 光栅化不可用时降级为仅 SVG，明确提示（不静默砍）
    showPopupNote(p, t('graphic.exportPngUnavailable'))
    return
  }
  sendExport('png', p.language, dataUrl.slice('data:image/png;base64,'.length))
}

/** 打开图表弹窗（单例：再次打开先关闭旧的；#212 起经 popupMutex 与图片
 *  弹窗互斥——同时只允许一个弹窗实例）。P2-10：opts.docSource 为打开时
 *  捕获的实例文档源（嵌入内部 Live 的图形块按 B 全文刷新；缺省回落全局
 *  主正文源——阅读侧与主正文调用方不变）。#358 T09：opts.mode 为来源
 *  视图模式（缺省 reading），取图走该模式的生效提供者；生效提供者无
 *  svg 取图能力时不打开（弹窗按钮在挂载侧同样按能力装配）。 */
export function openGraphicPopup(
  language: string,
  code: string,
  opts: { docSource?: () => string | null; mode?: AddonRendererMode; source?: RendererFrame } = {},
): void {
  closeDiagramPopup()
  const mode: AddonRendererMode = opts.mode ?? 'reading'
  const renderer = effectiveGraphicRendererFor(language, mode)
  if (!renderer || !effectiveGraphicSvgExport(language, mode)) {
    return
  }
  // claim 在管线命中之后：早退路径不占用弹窗互斥位（claim 与弹窗实际
  // 打开同生共死）
  claimPopup(closeDiagramPopup)
  const overlay = document.createElement('div')
  overlay.className = DIAGRAM_POPUP_CLASS_NAMES.overlay
  overlay.setAttribute('role', 'dialog')
  overlay.setAttribute('aria-modal', 'true')
  overlay.setAttribute('aria-label', t('graphic.popup'))
  const backdrop = document.createElement('div')
  backdrop.className = DIAGRAM_POPUP_CLASS_NAMES.backdrop
  const stage = document.createElement('div')
  stage.className = DIAGRAM_POPUP_CLASS_NAMES.stage
  stage.tabIndex = -1
  const media = document.createElement('div')
  media.className = DIAGRAM_POPUP_CLASS_NAMES.media
  stage.appendChild(media)
  const toolbar = document.createElement('div')
  toolbar.className = DIAGRAM_POPUP_CLASS_NAMES.toolbar
  toolbar.setAttribute('role', 'toolbar')
  const zoomLabel = document.createElement('span')
  zoomLabel.className = DIAGRAM_POPUP_CLASS_NAMES.zoomLabel
  zoomLabel.textContent = '100%'
  const state: PopupState = {
    overlay,
    stage,
    media,
    toolbar,
    zoomLabel,
    language: language.trim(),
    code,
    mode,
    instanceDocSource: opts.docSource ?? null,
    source: opts.source,
    svg: null,
    intrinsic: POPUP_FALLBACK_SIZE,
    transform: { scale: 1, panX: 0, panY: 0 },
    loadSeq: 0,
    note: null,
    noteTimer: null,
    prevFocus: document.activeElement instanceof HTMLElement ? document.activeElement : null,
    prevBodyOverflow: document.body.style.overflow,
    cleanups: [],
  }
  toolbar.append(
    toolbarButton(DIAGRAM_POPUP_CLASS_NAMES.zoomOut, t('graphic.popupZoomOut'), TB_ICON.minus, () =>
      zoomBy(state, 1 / POPUP_ZOOM_STEP)),
    zoomLabel,
    toolbarButton(DIAGRAM_POPUP_CLASS_NAMES.zoomIn, t('graphic.popupZoomIn'), TB_ICON.plus, () =>
      zoomBy(state, POPUP_ZOOM_STEP)),
    toolbarButton(DIAGRAM_POPUP_CLASS_NAMES.reset, t('graphic.popupReset'), TB_ICON.reset, () => {
      state.transform = containFitTransform(
        { w: stage.clientWidth, h: stage.clientHeight },
        state.intrinsic,
      )
      applyTransform(state)
    }),
    toolbarButton(DIAGRAM_POPUP_CLASS_NAMES.refresh, t('graphic.popupRefresh'), TB_ICON.refresh, () => {
      refreshSnapshot(state)
    }),
    toolbarButton(DIAGRAM_POPUP_CLASS_NAMES.exportSvg, t('graphic.popupExportSvg'), TB_ICON.download, () => {
      if (state.svg) {
        sendExport('svg', state.language, serializeDiagramSvg(state.svg, state.intrinsic))
      }
    }),
    toolbarButton(DIAGRAM_POPUP_CLASS_NAMES.exportPng, t('graphic.popupExportPng'), TB_ICON.download, () => {
      void exportPng(state)
    }),
    toolbarButton(DIAGRAM_POPUP_CLASS_NAMES.close, t('graphic.popupClose'), TB_ICON.close, () =>
      closeDiagramPopup()),
  )
  overlay.append(backdrop, stage, toolbar)
  document.body.appendChild(overlay)
  document.body.style.overflow = 'hidden'

  // 滚轮缩放（光标锚点；preventDefault 阻止页面滚动）
  const onWheel = (event: WheelEvent) => {
    event.preventDefault()
    const rect = stage.getBoundingClientRect()
    zoomBy(
      state,
      event.deltaY < 0 ? POPUP_ZOOM_STEP : 1 / POPUP_ZOOM_STEP,
      { x: event.clientX - (rect.left + rect.width / 2), y: event.clientY - (rect.top + rect.height / 2) },
    )
  }
  stage.addEventListener('wheel', onWheel, { passive: false })

  // 拖拽平移 + 点空白关闭（拖拽落点不算点击）
  let dragging = false
  let moved = false
  let downX = 0
  let downY = 0
  let downTarget: EventTarget | null = null
  let lastX = 0
  let lastY = 0
  const onPointerDown = (event: PointerEvent) => {
    if (event.button !== 0 || event.target === toolbar || toolbar.contains(event.target as Node)) {
      return
    }
    // 弹窗中的左键拖动只平移，不同时创建 SVG 文字选区。
    event.preventDefault()
    dragging = true
    moved = false
    downTarget = event.target
    downX = event.clientX
    downY = event.clientY
    lastX = event.clientX
    lastY = event.clientY
    stage.setPointerCapture?.(event.pointerId)
    stage.classList.add('vsidian-diagram-stage--dragging')
  }
  const onPointerMove = (event: PointerEvent) => {
    if (!dragging) {
      return
    }
    const dx = event.clientX - lastX
    const dy = event.clientY - lastY
    if (
      !moved &&
      Math.abs(event.clientX - downX) + Math.abs(event.clientY - downY) > POPUP_DRAG_SLOP
    ) {
      moved = true
    }
    lastX = event.clientX
    lastY = event.clientY
    state.transform = panTransform(state.transform, dx, dy)
    applyTransform(state)
  }
  const onPointerUp = (event: PointerEvent) => {
    if (!dragging) {
      return
    }
    dragging = false
    stage.classList.remove('vsidian-diagram-stage--dragging')
    if (stage.hasPointerCapture?.(event.pointerId)) {
      stage.releasePointerCapture?.(event.pointerId)
    }
    // 空白关闭判定用按下时的原始 target：setPointerCapture 会把后续事件
    // target 重定向到 stage，若按 up 时 target 判定，点在图上也会被误判
    // 为空白而关闭
    if (!moved && downTarget === stage) {
      closeDiagramPopup()
    }
  }
  stage.addEventListener('pointerdown', onPointerDown)
  stage.addEventListener('pointermove', onPointerMove)
  stage.addEventListener('pointerup', onPointerUp)
  backdrop.addEventListener('click', () => closeDiagramPopup())

  // 键盘：+/-/0 缩放、方向平移、Esc 关闭；只在弹窗内生效（stopPropagation
  // 不外溢；stage 已夺焦，CM6 正文不参与）
  const onKeyDown = (event: KeyboardEvent) => {
    switch (event.key) {
      case '+':
      case '=':
        event.preventDefault()
        event.stopPropagation()
        zoomBy(state, POPUP_ZOOM_STEP)
        break
      case '-':
        event.preventDefault()
        event.stopPropagation()
        zoomBy(state, 1 / POPUP_ZOOM_STEP)
        break
      case '0':
        event.preventDefault()
        event.stopPropagation()
        state.transform = containFitTransform(
          { w: stage.clientWidth, h: stage.clientHeight },
          state.intrinsic,
        )
        applyTransform(state)
        break
      case 'ArrowLeft':
        event.preventDefault()
        event.stopPropagation()
        state.transform = panTransform(state.transform, POPUP_PAN_KEY_STEP, 0)
        applyTransform(state)
        break
      case 'ArrowRight':
        event.preventDefault()
        event.stopPropagation()
        state.transform = panTransform(state.transform, -POPUP_PAN_KEY_STEP, 0)
        applyTransform(state)
        break
      case 'ArrowUp':
        event.preventDefault()
        event.stopPropagation()
        state.transform = panTransform(state.transform, 0, POPUP_PAN_KEY_STEP)
        applyTransform(state)
        break
      case 'ArrowDown':
        event.preventDefault()
        event.stopPropagation()
        state.transform = panTransform(state.transform, 0, -POPUP_PAN_KEY_STEP)
        applyTransform(state)
        break
      case 'Escape':
        event.preventDefault()
        event.stopPropagation()
        closeDiagramPopup()
        break
      default:
        break
    }
  }
  overlay.addEventListener('keydown', onKeyDown)

  state.cleanups.push(() => {
    stage.removeEventListener('wheel', onWheel)
    stage.removeEventListener('pointerdown', onPointerDown)
    stage.removeEventListener('pointermove', onPointerMove)
    stage.removeEventListener('pointerup', onPointerUp)
    overlay.removeEventListener('keydown', onKeyDown)
    dismissPopupNote(state)
  })

  popup = state
  stage.focus()
  void loadSnapshot(state)
}

/** 主文、引用阅读共用的挂载和弹窗装配；刷新只向打开处取文，不回退到活动面板。 */
export function mountReadingGraphics(el: HTMLElement, source?: RendererFrame): void {
  const frame: RendererFrame | undefined = source && (() => {
    const snapshot = source()
    if (snapshot) return { ...snapshot, position: () => Number(el.dataset['vsidianSrcStart']) }
  })
  renderGraphicBlockInto(el, undefined, 'reading', frame)
  const selector = `.${MERMAID_CLASS_NAMES.diagram}[${MERMAID_CODE_ATTR}]`
  const targets = [...(el.matches(selector) ? [el] : []), ...el.querySelectorAll<HTMLElement>(selector)]
  for (const inner of targets) {
    if (inner.parentElement?.classList.contains(GRAPHIC_CHROME_CLASS_NAMES.frame)) continue
    const language = (inner.getAttribute(GRAPHIC_LANG_ATTR) ?? 'mermaid').trim()
    if (!hasEffectiveGraphicRenderer(language, 'reading')) continue
    const code = inner.getAttribute(MERMAID_CODE_ATTR) ?? ''
    wrapGraphicFrame(inner, {
      onPopup: () => openGraphicPopup(language, code, {
        mode: 'reading', source: frame, ...(frame && { docSource: () => frame()?.text() ?? null }),
      }),
      popupEnabled: effectiveGraphicSvgExport(language, 'reading'),
    })
  }
}
