// 图形化代码块右上角按钮组（工单 #111）：edit（编辑源码，仅实时预览）
// 与 popup（弹窗预览，双视图）两枚纯图标按钮，悬停显现由 CSS 承担（规格
// 契约 1）。实时预览 widget 与阅读挂载钩子共用（liveCodeCard.buildCopyButton
// 同款风格：内联 SVG、mousedown preventDefault 防抢焦点、aria-label/title
// 走 t()）。按钮 DOM 是路径级通用件——语言差异只体现在回调，由注册表
// 驱动的调用方注入。
import { t } from '../shared/i18n'
import { IMAGE_CLASS_NAMES } from './imageResource'
import { IMAGE_RESIZE_CLASS_NAMES } from './imageResize'

export const GRAPHIC_CHROME_CLASS_NAMES = {
  /** 渲染容器与按钮组的定位包裹层（position:relative 宿主） */
  frame: 'vsidian-graphic-frame',
  /** 按钮组根（absolute 右上；仅在渲染成功态显示，CSS 兄弟选择器驱动） */
  chrome: 'vsidian-graphic-chrome',
  compact: 'vsidian-graphic-chrome-compact',
  stuck: 'vsidian-graphic-chrome-stuck',
  edit: 'vsidian-graphic-chrome-edit',
  popup: 'vsidian-graphic-chrome-popup',
} as const

const mountedGraphicChrome = new WeakSet<Element>()

/** 样式类可在正文中复用，只有组件实际创建的按钮组参与编辑分流。 */
export function isGraphicChromeTarget(target: Element): boolean {
  const chrome = target.closest(`.${GRAPHIC_CHROME_CLASS_NAMES.chrome}`)
  return chrome !== null && mountedGraphicChrome.has(chrome)
}

export interface GraphicChromeActions {
  /** 编辑源码（仅实时预览装配——派发选区进围栏触发源码显形；阅读视图
   *  不提供该按钮） */
  onEdit?: () => void
  /** 弹窗预览（打开图表弹窗）。#567（T02）起可缺省——仅 edit 的按钮组
   *  （块级 HTML 复用同款按钮族 DOM/CSS，无弹窗语义） */
  onPopup?: () => void
  /** #358 T09 弹窗按钮装配位（缺省 true）：生效提供者声明无 svg 取图
   *  能力时不装 popup 按钮（弹窗内容无从取得——按钮不虚设） */
  popupEnabled?: boolean
}

function buildChromeButton(
  className: string,
  labelKey: 'graphic.editSource' | 'graphic.popup',
  icon: string,
  onClick: () => void,
): HTMLButtonElement {
  const btn = document.createElement('button')
  btn.type = 'button'
  btn.className = className
  const label = t(labelKey)
  btn.setAttribute('aria-label', label)
  btn.setAttribute('data-tooltip', label)

  btn.innerHTML = icon
  // 阻断 CM6 的点击落位（live 侧防误触；阅读侧无副作用），与卡片按钮同款
  btn.addEventListener('mousedown', (event) => {
    event.preventDefault()
  })
  btn.addEventListener('click', () => {
    onClick()
  })
  return btn
}

const EDIT_ICON =
  '<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" ' +
  'stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<path d="M5.5 4L2 8l3.5 4"></path><path d="M10.5 4L14 8l-3.5 4"></path>' +
  '<path d="M8.8 3.5L7.2 12.5"></path></svg>'

const POPUP_ICON =
  '<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" ' +
  'stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
  '<rect x="2.5" y="2.5" width="11" height="11" rx="1.5"></rect>' +
  '<path d="M6 2.5v3M2.5 6h3"></path><path d="M9.5 13.5v-3M13.5 9.5h-3"></path></svg>'

/** 按钮组 DOM：edit（可选，居左）+ popup（可选，居右；popupEnabled=false
 *  或 onPopup 缺省时省略——#567 起支持仅 edit 形态） */
export function buildGraphicChrome(actions: GraphicChromeActions): HTMLElement {
  const chrome = document.createElement('div')
  chrome.className = GRAPHIC_CHROME_CLASS_NAMES.chrome
  mountedGraphicChrome.add(chrome)
  chrome.setAttribute('role', 'group')
  if (actions.onEdit) {
    chrome.appendChild(
      buildChromeButton(GRAPHIC_CHROME_CLASS_NAMES.edit, 'graphic.editSource', EDIT_ICON, actions.onEdit),
    )
  }
  if (actions.onPopup && actions.popupEnabled !== false) {
    chrome.appendChild(
      buildChromeButton(GRAPHIC_CHROME_CLASS_NAMES.popup, 'graphic.popup', POPUP_ICON, actions.onPopup),
    )
  }
  return chrome
}

const scrollPorts = '.cm-scroller, .vsidian-view-reading, .vsidian-hover-popup-scroll, .vsidian-embed-card-scroll'
const releaseChrome = new WeakMap<HTMLElement, () => void>()

/** 浏览器先滚动再派发 focusin，故进入视口就定位，不能等悬停或 Tab 已聚焦。
 *  显隐仍由 CSS 控制；离开视口即解除跟踪，避免监听器持有虚拟化回收的图块。 */
export function buildFrameChrome(frame: HTMLElement, actions: GraphicChromeActions): HTMLElement {
  // Live 资源重取会复用 frame，换掉其内部的图和按钮。
  releaseChrome.get(frame)?.()
  const chrome = buildGraphicChrome(actions)
  if (!chrome.childElementCount || typeof IntersectionObserver === 'undefined') return chrome
  let stop: (() => void) | undefined
  const observer = new IntersectionObserver(entries => {
    if (entries.at(-1)?.isIntersecting && chrome.isConnected) {
      stop ??= trackFrameChrome(frame, chrome)
    } else {
      stop?.()
      stop = undefined
    }
  })
  observer.observe(frame)
  releaseChrome.set(frame, () => {
    observer.disconnect()
    stop?.()
    releaseChrome.delete(frame)
  })
  return chrome
}

/** 原地平移保留兄弟选择器、点击目标和正文高度。 */
function trackFrameChrome(frame: HTMLElement, chrome: HTMLElement): (() => void) | undefined {
  const ports: HTMLElement[] = []
  // 嵌入卡片与悬浮预览可能由阅读容器的外层负责滚动。
  for (let port = frame.closest<HTMLElement>(scrollPorts); port; port = port.parentElement?.closest(scrollPorts) ?? null) {
    ports.push(port)
  }
  if (!ports.length) return
  const handle = frame.querySelector<HTMLElement>(`:scope > .${IMAGE_RESIZE_CLASS_NAMES.handle}`)
  const isImage = frame.classList.contains(IMAGE_CLASS_NAMES.image)
  // 卡片/浮窗的内层阅读区随内容增高，overflow:visible 的盒子不是裁剪口。
  const clips = ports.filter(port => getComputedStyle(port).overflowY !== 'visible')
  let compact = false
  let fitsHeight = false
  let offset = 0
  const move = (next: number) => {
    if (next === offset) return
    chrome.style.translate = next ? `0 ${next}px` : ''
    chrome.classList.toggle(GRAPHIC_CHROME_CLASS_NAMES.stuck, next > 0)
    offset = next
  }
  const update = () => {
    if (!chrome.offsetWidth) return move(0)
    const rect = frame.getBoundingClientRect()
    let top = 0
    let bottom = window.innerHeight
    for (const port of clips) {
      const y = port.getBoundingClientRect().top + port.clientTop
      top = Math.max(top, y)
      bottom = Math.min(bottom, y + port.clientHeight)
    }
    if (bottom <= top || rect.top >= bottom || rect.bottom <= top) return move(0)
    const handleTop = handle?.getBoundingClientRect().top ?? rect.bottom
    if (compact && !placeCompactChrome(chrome, rect, clips, handleTop, bottom, fitsHeight && rect.height > bottom - top)) {
      return move(0)
    }
    const limit = handleTop - rect.top - chrome.offsetHeight - chrome.offsetTop * 2
    move(Math.max(0, Math.min(top - rect.top, limit)))
  }
  const layout = () => {
    if (!chrome.offsetWidth) return move(0)
    if (isImage) {
      chrome.classList.remove(GRAPHIC_CHROME_CLASS_NAMES.compact)
      chrome.style.left = ''
      chrome.style.top = ''
      const image = frame.getBoundingClientRect()
      const toolbar = chrome.getBoundingClientRect()
      const handleTop = handle?.getBoundingClientRect().top ?? image.bottom
      // offsetTop 不含吸顶位移；重排测量无需先把正在显示的按钮移回原位。
      fitsHeight = image.top + chrome.offsetTop + toolbar.height <= handleTop
      compact = toolbar.left < image.left || !fitsHeight
      chrome.classList.toggle(GRAPHIC_CHROME_CLASS_NAMES.compact, compact)
    }
    update()
  }
  const resize = new ResizeObserver(layout)
  resize.observe(frame)
  resize.observe(chrome)
  // 同段前图加载或 Live 上方内容改变会推移当前图，但图本身不一定变高。
  const content = frame.closest('.vsidian-reading-block, .cm-content')
  if (content) resize.observe(content)
  for (const port of ports) {
    port.addEventListener('scroll', update, { passive: true })
    resize.observe(port)
  }
  layout()
  return () => {
    resize.disconnect()
    for (const port of ports) port.removeEventListener('scroll', update)
    move(0)
  }
}

/** 细长图侧边吸顶；矮图仍在图外选边，避免遮住拖动手柄。 */
function placeCompactChrome(
  chrome: HTMLElement, image: DOMRect, clips: HTMLElement[], handleTop: number, bottom: number, side: boolean,
): boolean {
  let left = 0
  let right = window.innerWidth
  for (const port of clips) {
    const x = port.getBoundingClientRect().left + port.clientLeft
    const gutter = port.querySelector(':scope > .cm-gutters')?.getBoundingClientRect().right ?? x
    left = Math.max(left, gutter)
    right = Math.min(right, x + port.clientWidth)
  }
  const width = chrome.offsetWidth
  const preferred = side
    ? (image.right + width <= right ? image.right : image.left - width)
    : (image.width < width ? image.left + (image.width - width) / 2 : image.right - width)
  chrome.style.left = `${Math.max(left, Math.min(preferred, right - width)) - image.left}px`
  if (side) {
    chrome.style.top = ''
    return true
  }
  const top = image.bottom + chrome.offsetHeight <= bottom
    ? image.bottom
    : Math.min(image.top, handleTop) - chrome.offsetHeight
  chrome.style.top = `${top - image.top}px`
  return false
}

/** 阅读侧独行图判定（#212）：img 所在父元素内它是唯一元素子节点，且
 *  前后兄弟文本节点均为纯空白——等价 live 侧 soloImageLine 的「行内除
 *  图片外全是空白」语义。:only-child 伪类只统计元素子节点（文本节点不
 *  参与），「文字+图」混排段会误命中，故在 JS 完成（P1 评审实证）。
 *  强调包裹（*![图]* / **![图]** / ~~![](i)~~）判非独行——live 侧行内
 *  星号/波浪线是非空白文本、同判非独行，两侧口径一致。 */
const EMPHASIS_TAGS = new Set(['EM', 'STRONG', 'DEL'])

function isSoloImageInParent(img: HTMLImageElement): boolean {
  for (let el: HTMLElement | null = img.parentElement; el; el = el.parentElement) {
    if (EMPHASIS_TAGS.has(el.tagName)) {
      return false
    }
  }
  const parent = img.parentElement
  if (!parent) {
    return false
  }
  let elementCount = 0
  for (const child of parent.childNodes) {
    if (child.nodeType === Node.ELEMENT_NODE) {
      elementCount += 1
    } else if (child.nodeType === Node.TEXT_NODE && child.textContent?.trim() !== '') {
      return false
    }
  }
  return elementCount === 1
}

/** 主阅读区与引用卡片共用相框；由调用方决定弹窗的图源身份。 */
export function decorateReadingImage(img: HTMLImageElement, open: (src: string, alt: string) => void): void {
  if (img.closest('a, table') || img.parentElement?.classList.contains(GRAPHIC_CHROME_CLASS_NAMES.frame)) return
  const src = img.dataset['vsidianImgSrc']
  if (!src) return
  const frame = document.createElement('span')
  frame.className = `${GRAPHIC_CHROME_CLASS_NAMES.frame} ${IMAGE_CLASS_NAMES.image}`
  const block = isSoloImageInParent(img)
  if (block) frame.classList.add(IMAGE_CLASS_NAMES.block)
  img.replaceWith(frame)
  frame.append(img, buildFrameChrome(frame, { onPopup: () => open(src, img.alt) }))
  if (block) markImageFrameSized(frame, img)
}

/** 把既有渲染容器包进定位 frame 并挂按钮组（阅读挂载钩子用；幂等——
 *  已是 frame 子节点则原样返回）。frame 上不携带渲染语义，仅承担
 *  position:relative 与按钮宿主，重渲染只清空内层容器。 */
export function wrapGraphicFrame(inner: HTMLElement, actions: GraphicChromeActions): HTMLElement {
  const existing = inner.parentElement
  if (existing && existing.classList.contains(GRAPHIC_CHROME_CLASS_NAMES.frame)) {
    return existing
  }
  const frame = document.createElement('div')
  frame.className = GRAPHIC_CHROME_CLASS_NAMES.frame
  inner.replaceWith(frame)
  frame.append(inner, buildFrameChrome(frame, actions))
  return frame
}

/** 图片 frame 的贴图收缩标记（#212 按钮贴图修复，live/阅读两侧装配处
 *  共用）：loaded 后按「图渲染宽窄于 frame 宽」toggle sized 修饰类——
 *  chrome 是 absolute 右上、贴 frame 右缘，独行块级 frame 撑满行宽时
 *  图窄于行按钮就飞离图面；sized 令 frame 收缩贴图。判定用渲染几何而
 *  非 naturalWidth：百分比宽 SVG（width='100%'）的 naturalWidth 是 300
 *  伪值且渲染宽跟随包含块撑满（撑满即正确），被钳制大图渲染宽也等于
 *  行宽（收缩与否同果）——两者都不满足「窄于」条件天然不挂，前者的
 *  块级撑满基准（塌缩修复语义）因此不被 fit-content 化破坏。load 监听
 *  常驻（invalidate 重取后新 load 重算）随 img 生命周期回收；离屏构建
 *  期（阅读虚拟化）rect 全 0，经 ResizeObserver 等获得布局后首算 */
export function markImageFrameSized(frame: HTMLElement, img: HTMLElement): void {
  // 分母用父级 content 宽（clientWidth 减水平 padding）而非 frame 自身
  // 宽：它是 frame 撑满宽的精确对应（live 父级 .cm-line 带 2px 水平
  // padding，直接取 rect 宽会大出 padding，撑满图被误判「窄于行」），
  // 也不用 frame 当前宽——sized 生效后 frame 收缩贴图，用自身宽重算
  // 「图窄于 frame」自我否定（挂上即翻转的振荡）。content 宽不受
  // fit-content 影响，判定幂等收敛且可逆（重取后换成百分比宽 SVG 时
  // 正确退出收缩、恢复撑满基准）。首算必须等图真装载完成：百分比宽
  // SVG 装载前以 naturalWidth 伪值（如 300）呈现，早算会误挂 sized，
  // fit-content 下其百分比语义随后解析为 0 且 load 后重算 0<可用宽
  // 死锁保持挂（塌缩回归）——装载完成交由 load 监听首算
  const apply = () => {
    const parent = frame.parentElement
    let available = 0
    if (parent) {
      const style = getComputedStyle(parent)
      available = parent.clientWidth
        - Number.parseFloat(style.paddingLeft) - Number.parseFloat(style.paddingRight)
    }
    frame.classList.toggle(
      IMAGE_CLASS_NAMES.sized,
      img.getBoundingClientRect().width < available - 1,
    )
  }
  const ready = img instanceof HTMLImageElement && img.complete && img.naturalWidth > 0
  // load 常驻（invalidate 重取后新 load 重算标记；监听随 img 回收）
  img.addEventListener('load', apply)
  // error 摘除（review-loops P3-4）：成功→失效→重取失败链上没有新
  // load，sized 残留会让 error 呈现（src 已清、内容收缩）从撑满行窄化
  // 成小点、重试点击目标随之缩小——error 态摘类恢复撑满框；重试成功
  // 后随新 load 重挂
  img.addEventListener('error', () => frame.classList.remove(IMAGE_CLASS_NAMES.sized))
  if (frame.getBoundingClientRect().width > 0) {
    if (ready) {
      apply()
    }
    return // 布局就绪但图未装载：等 load 首算
  }
  // 离屏构建期（阅读虚拟化块先构建后插入文档、live widget 插入前的
  // toDOM 期）：rect 全 0，几何判定不可信且此后无触发点——ResizeObserver
  // 等 frame 获得布局后（图已装载才）首算并撤观察（元素退场即撤）；
  // jsdom 等无 RO 环境退化为仅 load 重算（布局后首个 load 事件兜底）
  if (typeof ResizeObserver === 'undefined') {
    return
  }
  const ro = new ResizeObserver(() => {
    if (!frame.isConnected) {
      ro.disconnect()
      return
    }
    if (frame.getBoundingClientRect().width > 0) {
      ro.disconnect()
      if (img instanceof HTMLImageElement && img.complete && img.naturalWidth > 0) {
        apply()
      }
    }
  })
  ro.observe(frame)
}
