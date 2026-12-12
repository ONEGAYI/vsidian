// 图表导出序列化与光栅化（工单 #111，webview 侧）：
// - serializeDiagramSvg：SVG 字符串 → 可落盘的独立 SVG 文档（清 max-width、
//   按内在尺寸固化 width/height、补 xmlns）。纯 DOM 操作（jsdom 单测直驱）。
// - rasterizeDiagramPng：SVG → canvas → PNG dataURL。真实浏览器路径；环境
//   不支持（jsdom/画布或 CSP 拦截）返回 null，调用方按规格降级为仅 SVG。
//   已知边界：mermaid htmlLabels 走 foreignObject，SVG-as-image 语境下
//   部分引擎不渲染该内容——PNG 保真度由浏览器回归实测，属规格显式风险项。
import { POPUP_FALLBACK_SIZE } from './diagramPopupGeometry'

export interface IntrinsicSize {
  w: number
  h: number
}

/** viewBox 是内部坐标，不是像素尺寸。只有缺少一对明确宽高时才用它估算。 */
export function readSvgIntrinsicSize(svg: string): IntrinsicSize | null {
  const root = parseSvg(svg)
  if (!root) return null
  const pixels = (name: string) => {
    const value = root.getAttribute(name)?.trim()
    return value && /^\+?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?(?:px)?$/i.test(value) ? parseFloat(value) : NaN
  }
  const w = pixels('width')
  const h = pixels('height')
  if (Number.isFinite(w) && Number.isFinite(h) && w > 0 && h > 0) return { w, h }
  const box = root.getAttribute('viewBox')?.trim().split(/[\s,]+/).map(Number)
  if (!box || box.length !== 4 || !box.every(Number.isFinite) || box[2] <= 0 || box[3] <= 0) return null
  return { w: box[2], h: box[3] }
}

function parseSvg(svg: string): SVGSVGElement | null {
  const doc = new DOMParser().parseFromString(svg, 'image/svg+xml')
  const root = doc.documentElement
  if (!root || root.nodeName.toLowerCase() !== 'svg' || !('setAttribute' in root)) {
    return null
  }
  return root as unknown as SVGSVGElement
}

/**
 * 序列化为独立 SVG 文档：克隆根节点、剥 max-width（useMaxWidth 产物会
 * 自适应容器宽度，落盘后无法自持）、按内在尺寸固化 width/height、确保
 * xmlns 命名空间。根 id 原样保留（mermaid 内嵌 <style> 以 #id 前缀选择）。
 */
export function serializeDiagramSvg(svg: string, intrinsic: IntrinsicSize | null): string {
  return standaloneSvg(svg, intrinsic) ?? svg
}

function standaloneSvg(svg: string, intrinsic: IntrinsicSize | null): string | null {
  const root = parseSvg(svg)
  if (!root) {
    return null
  }
  const size = intrinsic ?? POPUP_FALLBACK_SIZE
  // style 属性级清洗（不依赖 CSSOM：部分引擎对 SVG 根的 .style 惰性构建）
  const styleAttr = root.getAttribute('style')
  if (styleAttr !== null) {
    const cleaned = styleAttr.replace(/(^|;)\s*max-width:[^;]*;?/g, '').replace(/^[;\s]+|[;\s]+$/g, '')
    if (cleaned === '') {
      root.removeAttribute('style')
    } else {
      root.setAttribute('style', cleaned)
    }
  }
  if (!root.hasAttribute('xmlns')) {
    root.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  }
  root.setAttribute('width', String(Math.round(size.w)))
  root.setAttribute('height', String(Math.round(size.h)))
  return new XMLSerializer().serializeToString(root)
}

/**
 * SVG → PNG dataURL（前缀 data:image/png;base64,）。失败返回 null：
 * 环境不支持 canvas/Image（jsdom）或图片解码失败。pixelRatio 控制光栅
 * 分辨率（默认 2×，导出更清晰）。
 */
export async function rasterizeDiagramPng(
  svg: string,
  intrinsic: IntrinsicSize | null,
  pixelRatio = 2,
): Promise<string | null> {
  const canvas = await drawDiagram(svg, intrinsic, pixelRatio)
  if (!canvas) return null
  try {
    const data = canvas.toDataURL('image/png')
    // 画布超限时部分引擎返回 'data:,' 而非抛错。
    return data.startsWith('data:image/png') ? data : null
  } catch {
    return null
  }
}

/** 单图导出和图片剪贴板使用同一张 2× 画布，后者直接取 Blob，避免绕行 base64。 */
async function drawDiagram(
  svg: string, intrinsic: IntrinsicSize | null, pixelRatio: number,
): Promise<HTMLCanvasElement | null> {
  const size = intrinsic ?? POPUP_FALLBACK_SIZE
  // canvas 上下文不可用（jsdom、禁用 canvas 的环境）先于图片装载判定——
  // 否则装载承诺悬挂，导出路径卡死
  const probe = document.createElement('canvas')
  if (typeof probe.getContext !== 'function' || probe.getContext('2d') === null) {
    return null
  }
  const dataUrl = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
  try {
    const img = new Image()
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve()
      img.onerror = () => reject(new Error('svg image decode failed'))
      img.src = dataUrl
    })
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(size.w * pixelRatio))
    canvas.height = Math.max(1, Math.round(size.h * pixelRatio))
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      return null
    }
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    return canvas
  } catch {
    return null
  }
}

export type DiagramCopyFormat = 'image' | 'svg'

/** 仅探测接口，不读取剪贴板、不请求权限。旧版 Chromium 尚无 supports。 */
export function diagramCopyCapabilities(): Record<DiagramCopyFormat, boolean> {
  return {
    svg: typeof navigator.clipboard?.writeText === 'function',
    image: typeof navigator.clipboard?.write === 'function' &&
      typeof ClipboardItem === 'function' && ClipboardItem.supports?.('image/png') !== false &&
      typeof HTMLCanvasElement.prototype.toBlob === 'function',
  }
}

/** 只写明确选择的类型；不把 SVG 文本、围栏或 data URL 冒充图片。 */
export async function copyDiagram(
  format: DiagramCopyFormat, svg: string, intrinsic: IntrinsicSize | null, current: () => boolean,
): Promise<boolean> {
  try {
    const serialized = standaloneSvg(svg, intrinsic)
    if (!serialized || !diagramCopyCapabilities()[format] || !current()) return false
    if (format === 'svg') {
      await navigator.clipboard.writeText(serialized)
    } else {
      const canvas = await drawDiagram(serialized, intrinsic, 2)
      if (!canvas) return false
      const png = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
      if (!png?.size || !current()) return false
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })])
    }
    return true
  } catch {
    return false
  }
}
