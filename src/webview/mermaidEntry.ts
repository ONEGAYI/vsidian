// 保留编辑器、PDF 与 Markdown 导出共用的离线模块协议。图型、图标按需加载。
import type { MermaidApi } from './mermaidRender'
import { renderDiagram } from './pele/runtime'
export { renderDiagram }

let site: Record<string, unknown> = {}
const api: MermaidApi = {
  initialize(config) { site = config },
  render(id, code) { return renderDiagram(id, code, site) },
}
;(globalThis as { mermaid?: unknown }).mermaid = api
