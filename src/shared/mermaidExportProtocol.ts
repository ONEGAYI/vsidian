import type { AddonExportFormat, AddonExportTheme } from './addonExportApi'

export interface MermaidExportRender {
  type: 'render'
  id: number
  source: string
  format: AddonExportFormat
  theme: AddonExportTheme
}

export type MermaidExportReply =
  | { type: 'ready' }
  | ({ type: 'render.result'; id: number } & (
    { format: 'svg'; svg: string } | { format: 'png'; base64: string } | { error: string } | { code: 'worker-unavailable' }
  ))
