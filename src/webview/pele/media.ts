import type { IconResolver, MathResolver, ParsedDiagramModel, RenderOptions } from 'pele/core'
import { color } from './theme'

const base64Image = /^data:image\/(?:png|gif|jpe?g|webp|avif|svg\+xml);base64,[a-z0-9+/]+={0,2}$/i

function inlineImage(src: string): string | undefined {
  if (base64Image.test(src)) return src
  // URL 中的冒号、斜杠和等号可以保留原字符。统一转义载荷，绝不将 SVG
  // 源码作为子树插入当前文档。非法转义和其他 MIME 类型仍由 Pele 拒绝。
  const svg = /^data:image\/svg\+xml(?:;charset=utf-8)?,(.+)$/i.exec(src)
  if (!svg) return
  try {
    return 'data:image/svg+xml,' + encodeURIComponent(decodeURIComponent(svg[1]))
  } catch {
    return
  }
}

// 只从旧标签中提取单张图片的数据，不挂载或复制用户提供的 HTML。
function imageLabel(text: string) {
  if (!/^\s*<img\s/i.test(text)) return
  const template = document.createElement('template')
  template.innerHTML = text.trim()
  const img = template.content.firstChild
  if (template.content.childNodes.length !== 1 || !(img instanceof HTMLImageElement)) return
  const src = img.getAttribute('src')?.trim()
  if (!src) return
  const dimension = (name: string) => {
    const value = Number(img.getAttribute(name))
    return value > 0 && value <= 4000 ? value : undefined
  }
  return { src, width: dimension('width'), height: dimension('height') }
}

// 只有本地锁定的图标集可提供 SVG 片段。笔记里的名字仅作键，不拼进标记。
async function loadIcons(): Promise<IconResolver> {
  const { icons } = await import('@iconify-json/fa')
  return name => {
    const key = name.replace(/^fa[rsbl]?:/, '').replace(/^fa-/, '')
    if (!/^[a-z0-9-]+$/.test(key)) return
    const entry = icons.icons[icons.aliases?.[key]?.parent ?? key]
    if (!entry?.body) return
    const w = entry.width ?? icons.width ?? 16
    const h = entry.height ?? icons.height ?? 16
    const scale = 24 / Math.max(w, h)
    return `<g transform="translate(${(24 - w * scale) / 2} ${(24 - h * scale) / 2}) scale(${scale})" stroke="none">${entry.body}</g>`
  }
}

type Formula = { tex: string; markup: string; width: number; height: number; size: number }

// 用 Chromium 的原生 MathML 排版，避免独立 SVG 依赖编辑器的 KaTeX CSS 和字体。
// 不把 TeX 当作 HTML；无效输入交还 Pele 显示原文。
async function loadMath(formulas: Formula[]): Promise<MathResolver> {
  const { default: katex } = await import('katex')
  let pixels = 0
  return (tex, size) => {
    const box = document.createElement('span')
    try {
      box.innerHTML = katex.renderToString(tex, {
        output: 'mathml', displayMode: true, trust: false, throwOnError: true, maxSize: 20, maxExpand: 1000,
      })
      const math = box.querySelector('math')
      if (!math) return
      box.style.cssText = `position:fixed;left:0;top:0;visibility:hidden;font-size:${size}px;white-space:nowrap`
      document.body.append(box)
      const rect = math.getBoundingClientRect()
      if (!rect.width || !rect.height) return
      const width = Math.ceil(rect.width) + 6
      const height = Math.ceil(rect.height) + 6
      // 上限按 2× 导出计，避免病态公式耗尽画布内存。
      if (width > 4096 || height > 2048 || pixels + width * height > 2_000_000) return
      pixels += width * height
      const markup = new XMLSerializer().serializeToString(math)
      const index = formulas.push({ tex, markup, width, height, size }) - 1
      return { svg: `<g data-formula="${index}"/>`, width, height }
    } catch {
      return
    } finally {
      box.remove()
    }
  }
}

// foreignObject 只在离屏解码时使用。将像素嵌入最终 SVG，使快照、PNG、PDF
// 和离线导出共用同一份公式，外部查看器无需支持 HTML 或 MathML。
async function formulaImage(f: Formula, ink: string): Promise<string> {
  const { width, height, markup, size } = f
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width * 2}" height="${height * 2}" viewBox="0 0 ${width} ${height}">` +
    `<foreignObject width="100%" height="100%"><div xmlns="http://www.w3.org/1999/xhtml" ` +
    `style="display:flex;align-items:center;justify-content:center;height:100%;font-size:${size}px;color:${ink}">` +
    markup + '</div></foreignObject></svg>'
  const img = new Image()
  img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg)
  await img.decode()
  const canvas = document.createElement('canvas')
  canvas.width = width * 2
  canvas.height = height * 2
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas unavailable')
  ctx.drawImage(img, 0, 0)
  return canvas.toDataURL()
}

// 图标和公式是 text 的兄弟元素，继承不到 classDef、style 和 themeCSS 的文字填色。
function labelColor(slot: Element): string | undefined {
  const label = slot.parentElement?.querySelector<SVGTextElement>(':scope > text')
  return color(label?.style.fill) ?? color(slot.getAttribute('color')) ?? color(label?.getAttribute('fill'))
    ?? color(slot.parentElement?.getAttribute('fill'))
}

export async function prepareMedia(model: ParsedDiagramModel, source: string) {
  const images = new Map<string, string>()
  const formulas: Formula[] = []
  const options: RenderOptions = {}
  if (model.type === 'flowchart') {
    for (const node of model.nodes.values()) {
      if (node.icon) {
        // Pele 按高度画方形或圆形外框，布局则独立读取宽度。两者须占用同样的空间。
        const height = node.assetHeight
        if (height && height > 0 && height <= 4000) node.assetWidth = height
      } else if (!node.img && node.text) {
        const img = imageLabel(node.text)
        if (img) {
          node.img = img.src
          node.text = ''
          node.assetWidth = img.width
          node.assetHeight = img.height
        }
      }
      // Pele 过滤所有 data:。仅为内联图片保留已测量的原槽位，恢复时用 DOM
      // 赋值。其他地址继续走 Pele 的 URL 校验与 Webview 原有 img-src 策略。
      const data = node.img && inlineImage(node.img)
      if (data) {
        const key = '#inline-image-' + images.size
        images.set(key, data)
        node.img = key
      }
      if (node.text?.includes('**')) node.labelType = 'markdown'
    }
    for (const edge of model.edges) {
      if (edge.text.includes('**')) edge.labelType = 'markdown'
    }
  }
  if (/\bicon["']?\s*:|\bfa[rsbl]?:|\bfa-/.test(source)) options.icons = await loadIcons()
  if (source.includes('$$')) options.math = await loadMath(formulas)
  return {
    options,
    async finish(root: SVGSVGElement, ink: string) {
      for (const image of root.querySelectorAll('image')) {
        const data = images.get(image.getAttribute('href') ?? '')
        if (data) image.setAttribute('href', data)
      }
      for (const icon of root.querySelectorAll('.pele-icon')) {
        const fill = labelColor(icon)
        if (fill) icon.setAttribute('color', fill)
      }
      const rendered = new Map<string, string>()
      for (const slot of root.querySelectorAll('g[data-formula]')) {
        const f = formulas[Number(slot.getAttribute('data-formula'))]
        const fill = labelColor(slot.parentElement!) ?? ink
        const key = JSON.stringify([f.tex, f.size, fill])
        const image = root.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'image')
        try {
          const data = rendered.get(key) ?? await formulaImage(f, fill)
          rendered.set(key, data)
          image.setAttribute('href', data)
          image.setAttribute('width', String(f.width))
          image.setAttribute('height', String(f.height))
          image.setAttribute('aria-label', f.tex)
          slot.replaceWith(image)
        } catch {
          const text = root.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'text')
          text.setAttribute('y', String(f.size))
          text.setAttribute('fill', fill)
          text.textContent = f.tex
          slot.replaceWith(text)
        }
      }
    },
  }
}
