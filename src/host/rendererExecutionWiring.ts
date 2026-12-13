import * as vscode from 'vscode'
import { t } from '../shared/i18n'
import { formatConsumerLabel } from '../shared/permissions'
import type { AddonEditorBridge } from './addons/addonWiring'
import type { PermissionWiring } from './permissionWiring'
import { RendererExecution, type ExecutionChoice } from './rendererExecution'
import { RendererReferences } from './rendererReferences'

const EXECUTION_BUTTON_KEY: Record<ExecutionChoice, Parameters<typeof t>[0]> = {
  once: 'rendererExecution.once',
  note: 'rendererExecution.note',
  directory: 'rendererExecution.directory',
  workspace: 'rendererExecution.allowWorkspace',
}

/** 编辑器和导出使用同一个宿主权限实例。只有主动申请才进入系统确认框。 */
export function createRendererExecution(permissions: PermissionWiring, addons?: AddonEditorBridge) {
  const formatConsumer = (consumer: string) => permissions.consumerLabel?.(consumer) ?? formatConsumerLabel(consumer)
  const references = new RendererReferences(permissions.service, async paths => {
    const options = (['once', 'file', 'directory'] as const).map(kind => ({ title: t(`imageAccess.${kind}`), kind }))
    const consumer = formatConsumer(paths.consumer)
    const chosen = await vscode.window.showWarningMessage(t('rendererAccess.confirm', { consumer }), {
      modal: true, detail: t('rendererAccess.detail', { host: permissions.host, ...paths, consumer }),
    }, ...options)
    return chosen?.kind
  })
  const execution = new RendererExecution(permissions.service, references,
    async (addonId, tool) => addons?.rendererProgram?.(addonId, tool), () => vscode.workspace.isTrusted,
    async paths => {
      const { workspace, consumer, programs, source, directory } = paths
      const choices: ExecutionChoice[] = ['once', 'note', 'directory']
      const lines = [t('rendererExecution.detail', { host: permissions.host, source })]
      for (const { tool, path, target, count, runtimeRoot } of programs) {
        lines.push('', t('rendererExecution.program', { tool, target }))
        if (path !== target) lines.push(t('rendererExecution.entryPath', { path }))
        if (count === 1) lines.push(t('rendererExecution.runtimeFileOne', { runtimeRoot }))
        else if (count > 1) lines.push(t('rendererExecution.runtimeFiles', { count, runtimeRoot }))
      }
      lines.push('', t('rendererExecution.scopeHint', { directory }))
      if (workspace) {
        choices.push('workspace')
        lines.push(t('rendererExecution.workspace', { workspace }))
      }
      const options = choices.map(kind => ({ kind, title: t(EXECUTION_BUTTON_KEY[kind]) }))
      const chosen = await vscode.window.showWarningMessage(
        t('rendererExecution.confirm', { consumer: formatConsumer(consumer), tool: programs.map(p => p.tool).join(' → ') }),
        { modal: true, detail: lines.join('\n') },
        ...options,
      )
      return chosen?.kind
    })
  return { references, execution }
}
