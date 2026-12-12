import * as vscode from 'vscode'
import { t } from '../shared/i18n'
import type { AddonEditorBridge } from './addons/addonWiring'
import type { PermissionWiring } from './permissionWiring'
import { RendererExecution, type ExecutionChoice } from './rendererExecution'
import { RendererReferences } from './rendererReferences'

/** 编辑器和导出使用同一个宿主权限实例。只有主动申请才进入系统确认框。 */
export function createRendererExecution(permissions: PermissionWiring, addons?: AddonEditorBridge) {
  const references = new RendererReferences(permissions.service, async paths => {
    const options = (['once', 'file', 'directory'] as const).map(kind => ({ title: t(`imageAccess.${kind}`), kind }))
    const chosen = await vscode.window.showWarningMessage(t('rendererAccess.confirm', { consumer: paths.consumer }), {
      modal: true, detail: t('rendererAccess.detail', { host: permissions.host, ...paths }),
    }, ...options)
    return chosen?.kind
  })
  const execution = new RendererExecution(permissions.service, references,
    async (addonId, tool) => addons?.rendererProgram?.(addonId, tool), () => vscode.workspace.isTrusted,
    async paths => {
      const { workspace, consumer, tool, ...details } = paths
      const choices: ExecutionChoice[] = ['once', 'note', 'directory']
      let detail = t('rendererExecution.detail', { host: permissions.host, ...details })
      if (workspace) {
        choices.push('workspace')
        detail += '\n' + t('rendererExecution.workspace', { workspace })
      }
      const options = choices.map(kind => ({ kind, title: kind === 'once' ? t('imageAccess.once') : t(`permissions.scope.${kind}`) }))
      const chosen = await vscode.window.showWarningMessage(t('rendererExecution.confirm', { consumer, tool }),
        { modal: true, detail }, ...options)
      return chosen?.kind
    })
  return { references, execution }
}
