// 同一个 DOM 基元捕获器服务正文与离屏挂载。坐标和颜色都从实物取，不认识组件。
export interface MinimapDomBitmap {
  canvas: HTMLCanvasElement
  naturalWidth: number
  naturalHeight: number
}

type CaptureResult = { status: 'complete'; bitmap: MinimapDomBitmap } | { status: 'truncated' } | { status: 'unstable' }

export const MINIMAP_CAPTURE_SLICE_MS = 8
const MAX_NODES = 2000
const MAX_TEXT = 12_000
const MAX_BITMAP_HEIGHT = 1536

/** 返回这一批允许工作的截止时间；取消后不继续保留 DOM。 */
export function minimapIdle(signal: AbortSignal): Promise<number> {
  if (signal.aborted) return Promise.resolve(0)
  return new Promise(resolve => {
    const finish = (budget: number): void => {
      signal.removeEventListener('abort', abort)
      resolve(budget > 0 ? performance.now() + Math.min(MINIMAP_CAPTURE_SLICE_MS, budget) : 0)
    }
    const native = typeof requestIdleCallback === 'function'
    const id = native
      ? requestIdleCallback(d => finish(d.didTimeout ? 2 : Math.max(0.25, d.timeRemaining())), { timeout: 150 })
      : window.setTimeout(() => finish(MINIMAP_CAPTURE_SLICE_MS), 16)
    function abort(): void {
      if (native) cancelIdleCallback(id)
      else clearTimeout(id)
      finish(0)
    }
    signal.addEventListener('abort', abort, { once: true })
  })
}

// 这是编辑器的交互层，不是内容组件白名单。不要按 aria-hidden 剔除图形。
const chrome = '.cm-widgetBuffer, .cm-foldPlaceholder, .vsidian-graphic-chrome, .vsidian-code-card-copy, ' +
  '.vsidian-reading-fold-arrow, .vsidian-reading-fold-ellipsis, .vsidian-fold-arrow, .vsidian-fold-ellipsis, ' +
  '.callout-fold, [data-vsidian-minimap-ignore], button[data-tooltip]'

export function minimapCaptureChrome(el: Element): boolean {
  return el.matches(chrome)
}

function invisible(css: CSSStyleDeclaration, box: DOMRect): boolean {
  return css.display === 'none' || css.visibility !== 'visible' || Number(css.opacity) === 0 ||
    /^rect\(0(px)?,\s*0(px)?,\s*0(px)?,\s*0(px)?\)$/.test(css.clip) ||
    (box.width <= 1 && box.height <= 1 && /hidden|clip/.test(css.overflow))
}

type Ctx = CanvasRenderingContext2D
type Work = () => Promise<boolean>
const px = (value: string) => Number.parseFloat(value) || 0
const xhtml = 'http://www.w3.org/1999/xhtml'
const svgNs = 'http://www.w3.org/2000/svg'
const solidGradient = /^linear-gradient\(([\w-]+\([^()]*\)),\s*\1\)$/

/** 只把重复平铺、覆盖整个盒子的同色渐变当底色；局部色条或裁切层不能铺满。 */
export function minimapFlatBackgroundImage(css: CSSStyleDeclaration): string | undefined {
  const color = solidGradient.exec(css.backgroundImage)?.[1]
  if (color && css.backgroundSize === 'auto' && css.backgroundRepeat === 'repeat' && css.backgroundClip === 'border-box') return color
  return undefined
}

function rounded(ctx: Ctx, r: DOMRect, css: CSSStyleDeclaration): void {
  const radii = [css.borderTopLeftRadius, css.borderTopRightRadius, css.borderBottomRightRadius, css.borderBottomLeftRadius]
    .map(v => v.endsWith('%') ? px(v) / 100 * Math.min(r.width, r.height) : px(v))
  ctx.beginPath()
  ctx.roundRect(r.left, r.top, r.width, r.height, radii)
}

function boxDecoration(ctx: Ctx, r: DOMRect, css: CSSStyleDeclaration): void {
  if (r.width <= 0 || r.height <= 0) return
  const [t, ri, b, le] = [css.borderTopWidth, css.borderRightWidth, css.borderBottomWidth, css.borderLeftWidth].map(px) as [number, number, number, number]
  const imageFill = minimapFlatBackgroundImage(css)
  if (css.backgroundColor === 'rgba(0, 0, 0, 0)' && !imageFill && !t && !ri && !b && !le) return
  ctx.save()
  rounded(ctx, r, css)
  ctx.clip()
  ctx.fillStyle = css.backgroundColor
  ctx.fillRect(r.left, r.top, r.width, r.height)
  if (imageFill) {
    ctx.fillStyle = imageFill
    ctx.fillRect(r.left, r.top, r.width, r.height)
  }
  for (const [w, x, y, width, height, color] of [
    [t, r.left, r.top, r.width, t, css.borderTopColor],
    [ri, r.right - ri, r.top, ri, r.height, css.borderRightColor],
    [b, r.left, r.bottom - b, r.width, b, css.borderBottomColor],
    [le, r.left, r.top, le, r.height, css.borderLeftColor],
  ] as const) {
    if (!w) continue
    ctx.fillStyle = color
    ctx.fillRect(x, y, width, height)
  }
  ctx.restore()
}

function drawReplaced(ctx: Ctx, node: HTMLCanvasElement | HTMLImageElement, r: DOMRect, css: CSSStyleDeclaration): void {
  const w = node instanceof HTMLImageElement ? node.naturalWidth : node.width
  const h = node instanceof HTMLImageElement ? node.naturalHeight : node.height
  if (!w || !h || !r.width || !r.height) return
  let dw = r.width, dh = r.height
  if (css.objectFit === 'contain' || css.objectFit === 'cover' || css.objectFit === 'scale-down' || css.objectFit === 'none') {
    const fit = css.objectFit === 'cover' ? Math.max : Math.min
    let scale = fit(dw / w, dh / h)
    if (css.objectFit === 'none') scale = 1
    if (css.objectFit === 'scale-down') scale = Math.min(1, scale)
    dw = w * scale
    dh = h * scale
  }
  ctx.save()
  rounded(ctx, r, css)
  ctx.clip()
  ctx.drawImage(node, r.left + (r.width - dw) / 2, r.top + (r.height - dh) / 2, dw, dh)
  ctx.restore()
}

const svgPaint = ['color', 'fill', 'fill-opacity', 'stroke', 'stroke-width', 'stroke-opacity',
  'stroke-dasharray', 'stroke-linecap', 'stroke-linejoin', 'paint-order', 'stop-color',
  'stop-opacity', 'marker-start', 'marker-mid', 'marker-end', 'text-anchor', 'visibility', 'opacity']
const labelPaint = ['color', 'font-family', 'font-size', 'font-weight', 'font-style', 'line-height',
  'white-space', 'display', 'visibility', 'background-color', 'text-align']
const fontPaint = ['font-family', 'font-size', 'font-style', 'font-weight']

/** 内嵌 style 保留；脱离主题作用域后仍有已计算的绘制属性和本地 fragment。 */
async function captureSvg(original: SVGSVGElement, box: DOMRect, work: Work, signal: AbortSignal): Promise<HTMLImageElement | null> {
  const clone = original.cloneNode(false) as SVGSVGElement
  const page = original.ownerDocument.URL.split('#', 1)[0]!
  const copy = async (src: Element, dst: Element): Promise<boolean> => {
    const css = getComputedStyle(src)
    const style = (dst as SVGElement | HTMLElement).style
    const props = src.namespaceURI === xhtml ? labelPaint : svgPaint
    for (const prop of props) {
      const value = css.getPropertyValue(prop)
      if (value) style.setProperty(prop, value.replaceAll(page + '#', '#'))
    }
    if (src.localName === 'text' || src.localName === 'tspan') {
      for (const prop of fontPaint) style.setProperty(prop, css.getPropertyValue(prop))
    }
    for (const child of src.childNodes) {
      if (!await work()) return false
      if (child instanceof Element && minimapCaptureChrome(child)) continue
      const next = child.cloneNode(false)
      dst.appendChild(next)
      if (child instanceof Element && next instanceof Element && !await copy(child, next)) return false
    }
    return true
  }
  if (!await copy(original, clone) || signal.aborted) return null
  clone.setAttribute('xmlns', svgNs)
  clone.setAttribute('width', String(box.width))
  clone.setAttribute('height', String(box.height))
  clone.style.setProperty('width', box.width + 'px')
  clone.style.setProperty('height', box.height + 'px')
  clone.style.setProperty('max-width', 'none')
  const serialized = new XMLSerializer().serializeToString(clone)
  const image = new Image()
  return new Promise(resolve => {
    const finish = (decoded: HTMLImageElement | null): void => {
      signal.removeEventListener('abort', abort)
      resolve(decoded)
    }
    const abort = () => finish(null)
    signal.addEventListener('abort', abort, { once: true })
    image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(serialized)
    void image.decode().then(() => finish(image), () => finish(null))
  })
}

function textFont(css: CSSStyleDeclaration): string {
  return [css.fontStyle, css.fontWeight, css.fontSize, css.fontFamily].join(' ')
}

/** Range 本身已包含原排版的对齐和折行；逐段测边界，不逐字测量。文字改写时返回 false。 */
async function drawText(ctx: Ctx, text: Text, css: CSSStyleDeclaration, range: Range, work: Work): Promise<boolean> {
  const data = text.data
  ctx.font = textFont(css)
  ctx.fillStyle = css.color
  const metrics = ctx.measureText('Mg')
  const preserve = /^(pre|break-spaces)/.test(css.whiteSpace)
  const rects = (from: number, to: number) => {
    range.setStart(text, from)
    range.setEnd(text, to)
    return range.getClientRects()
  }
  let start = 0
  while (start < data.length && await work()) {
    // 让出执行权后，正文可能复用同一 Text 节点。旧偏移既可能越界，也可能指向另一版内容。
    if (text.data !== data) return false
    let to = data.length
    let boxes = rects(start, to)
    if (boxes.length > 1) {
      let lo = start + 1, hi = to
      while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2)
        if (rects(start, mid).length <= 1) lo = mid
        else hi = mid - 1
      }
      to = lo
      boxes = rects(start, to)
    }
    const r = boxes[0]
    const raw = data.slice(start, to)
    const value = preserve ? raw.replace(/[\r\n]/g, '') : raw.replace(/\s+/g, ' ')
    if (r && r.width > 0 && value.trim()) {
      const y = r.top + (r.height + metrics.fontBoundingBoxAscent - metrics.fontBoundingBoxDescent) / 2
      ctx.fillText(value, r.left, y, r.width)
    }
    start = to
  }
  return true
}

export async function captureMinimapDom(
  roots: readonly HTMLElement[], targetWidth: number, deadline: number, signal: AbortSignal,
): Promise<CaptureResult | null> {
  if (signal.aborted || roots.length === 0 || !roots.every(el => el.isConnected)) return null
  const boxes = roots.map(el => el.getBoundingClientRect())
  // 画布原点固定在首片的视口坐标。前块撑高或滚动可单独移动本块，不触发它的 DOM/尺寸观察器。
  const geometryChanged = () => roots.some((root, i) => {
    const before = boxes[i]!, now = root.getBoundingClientRect()
    return before.left !== now.left || before.top !== now.top || before.width !== now.width || before.height !== now.height
  })
  const left = Math.min(...boxes.map(r => r.left)), top = Math.min(...boxes.map(r => r.top))
  const naturalWidth = Math.max(...boxes.map(r => r.right)) - left
  const naturalHeight = Math.max(...boxes.map(r => r.bottom)) - top
  if (!(naturalWidth > 0 && naturalHeight > 0)) return null
  const owner = roots[0]!.ownerDocument
  const canvas = owner.createElement('canvas')
  const scale = Math.min(targetWidth / naturalWidth, MAX_BITMAP_HEIGHT / naturalHeight, 2)
  canvas.width = Math.max(1, Math.ceil(naturalWidth * scale))
  canvas.height = Math.max(1, Math.ceil(naturalHeight * scale))
  const ctx = canvas.getContext('2d')!
  ctx.scale(scale, scale)
  ctx.translate(-left, -top)
  const range = owner.createRange()
  let remaining = MAX_NODES
  let interrupted: 'truncated' | 'unstable' | undefined
  let textChanged = false
  let chars = MAX_TEXT
  const work: Work = async () => {
    if (signal.aborted) return false
    // 恰好用完预算仍可成功；只有还存在未处理的绘制工作才算截断。
    if (remaining === 0) {
      interrupted = 'truncated'
      return false
    }
    remaining--
    if (performance.now() >= deadline) {
      deadline = await minimapIdle(signal)
      // 每次续拍都检查，避免中途错位、收尾前又移回原处。
      if (deadline && geometryChanged()) {
        interrupted = 'unstable'
        return false
      }
    }
    return deadline > 0
  }
  const visit = async (node: Node, parentStyle?: CSSStyleDeclaration): Promise<void> => {
    if (!await work()) return
    if (node.nodeType === Node.TEXT_NODE && parentStyle) {
      const text = node as Text
      if (!/\S/u.test(text.data)) return
      // 不能只画本节点的前缀，也不能静默跳过恰好用完预算后的文字。
      if (text.length > chars) {
        interrupted = 'truncated'
        return
      }
      chars -= text.length
      textChanged = !await drawText(ctx, text, parentStyle, range, work)
      return
    }
    if (!(node instanceof Element) || minimapCaptureChrome(node)) return
    const css = getComputedStyle(node)
    const r = node.getBoundingClientRect()
    if (invisible(css, r)) return
    ctx.save()
    ctx.globalAlpha *= Number(css.opacity)
    boxDecoration(ctx, r, css)
    if (/hidden|clip|auto|scroll/.test(css.overflow)) {
      rounded(ctx, r, css)
      ctx.clip()
    }
    if (node instanceof SVGSVGElement && r.width > 0 && r.height > 0) {
      const svg = await captureSvg(node, r, work, signal)
      if (!interrupted && !signal.aborted && geometryChanged()) interrupted = 'unstable'
      if (svg && !interrupted) ctx.drawImage(svg, r.left, r.top, r.width, r.height)
    } else if (node instanceof HTMLCanvasElement || (node instanceof HTMLImageElement && node.complete)) {
      drawReplaced(ctx, node, r, css)
    } else {
      const children = node instanceof HTMLSlotElement ? node.assignedNodes({ flatten: true })
        : node.shadowRoot?.childNodes ?? node.childNodes
      for (const child of children) {
        await visit(child, css)
        if (textChanged || interrupted || signal.aborted) break
      }
    }
    ctx.restore()
  }
  for (const root of roots) {
    await visit(root)
    if (textChanged || interrupted || signal.aborted) break
  }
  range.detach()
  if (textChanged || signal.aborted) return null
  if (interrupted) return { status: interrupted }
  // 其余 await 之间的微任务也可能重排正文。
  if (geometryChanged()) return { status: 'unstable' }
  return { status: 'complete', bitmap: { canvas, naturalWidth, naturalHeight } }
}
