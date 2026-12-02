import type { MermaidExportRender, MermaidExportReply } from '../shared/mermaidExportProtocol'
import { rasterizeDiagramPng, readSvgIntrinsicSize, serializeDiagramSvg } from './diagramExport'
import type { MermaidApi } from './mermaidRender'
import { buildDarkMermaidThemeVariables, resolveVscodeMermaidPalette } from './mermaidTheme'

declare function acquireVsCodeApi(): { postMessage(message: MermaidExportReply): void }

const host = acquireVsCodeApi()
let queue = Promise.resolve()

async function render({ id, source, format, theme }: MermaidExportRender): Promise<void> {
  const api = (globalThis as { mermaid?: MermaidApi }).mermaid
  if (!api) {
    host.postMessage({ type: 'render.result', id, code: 'worker-unavailable' })
    return
  }
  try {
    const dark = theme === 'dark'
    const ambientDark = document.body.matches('.vscode-dark, .vscode-high-contrast:not(.vscode-high-contrast-light)')
    api.initialize({
      startOnLoad: false, securityLevel: 'strict', suppressErrorRendering: true,
      // SVG-as-image 必须用原生 SVG 文本，避免 PNG 丢失 foreignObject 标签。
      htmlLabels: false, flowchart: { htmlLabels: false },
      theme: dark ? 'dark' : 'default',
      ...(dark ? { themeVariables: buildDarkMermaidThemeVariables(ambientDark ? resolveVscodeMermaidPalette() : {}) } : {}),
    })
    const { svg } = await api.render('export-diagram-' + id, source)
    const intrinsic = readSvgIntrinsicSize(svg)
    const standalone = serializeDiagramSvg(svg, intrinsic)
    if (format === 'png') {
      const png = await rasterizeDiagramPng(standalone, intrinsic)
      if (png) {
        host.postMessage({ type: 'render.result', id, format: 'png', base64: png.slice('data:image/png;base64,'.length) })
        return
      }
    }
    host.postMessage({ type: 'render.result', id, format: 'svg', svg: standalone })
  } catch (error) {
    host.postMessage({ type: 'render.result', id, error: error instanceof Error ? error.message : String(error) })
  }
}

window.addEventListener('message', ({ data }: MessageEvent<MermaidExportRender>) => {
  if (data?.type !== 'render') return
  // 库使用全局站点配置；顺序渲染以免并发请求的主题互串。
  queue = queue.then(() => render(data))
})
host.postMessage({ type: 'ready' })
