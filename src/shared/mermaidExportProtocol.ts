import type { AddonExportFormat, AddonExportTheme } from './addonExportApi'
import { t } from './i18n'

/** 离线模块及 Worker 传递错误标识，展示时按当前语言解析，保留第三方解析器的诊断。 */
export function mermaidErrorDetail(message: string): string {
  switch (message) {
    case 'diagram-source-limit': return t('decor.mermaidSourceLimit')
    case 'diagram-output-limit': return t('decor.mermaidOutputLimit')
    case 'diagram-invalid-svg': return t('decor.mermaidInvalidSvg')
    default: return message
  }
}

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
