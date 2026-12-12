import { basename, dirname, join, relative } from 'node:path'
import * as vscode from 'vscode'
import { t } from '../shared/i18n'
import { formatConsumerLabel } from '../shared/permissions'
import type { AddonExportConverterService } from './addons/addonExportConverters'
import {
  prepareExportBatch, scanExportFences, type ExportBatchOptions, type ExportFence,
  type ExportPermission, type ExportPreflightServices,
} from './exportPreflight'
import type { PermissionWiring } from './permissionWiring'

/** VS Code 会把 $(…) 当作图标；展示文件名与真实路径时保留原文。 */
const literal = (text: string) => text.replace(/\$\(/g, '\\$(')

async function choose(
  host: string,
  formatConsumer: (consumer: string) => string,
  rows: readonly ExportPermission[],
  signal: AbortSignal,
) {
  const items = rows.map(row => {
    const file = relative(dirname(row.source), row.target)
    const source = join(basename(dirname(row.source)), basename(row.source))
    const operation = row.operation === 'execute'
      ? t('host.exportPreflight.execute', { tool: row.tool! })
      : t('host.exportPreflight.read', { file: file.length <= 42 ? file : basename(row.target) })
    // 执行时把真正运行的程序放在可见区最前，并保留不同的调用名和完整来源供核对。
    const detail = row.operation === 'execute'
      ? (row.path && row.path !== row.target
        ? t('host.exportPreflight.detailExecuteAlias', { target: row.target, path: row.path, source: row.source })
        : t('host.exportPreflight.detailExecute', { target: row.target, source: row.source }))
      : t('host.exportPreflight.detailRead', { source: row.source, target: row.target })
    return {
      row, picked: false,
      label: literal(source + ' · ' + operation),
      description: literal(formatConsumer(row.consumer)),
      detail: literal(detail),
    }
  })
  const token = new vscode.CancellationTokenSource()
  const cancel = () => token.cancel()
  signal.addEventListener('abort', cancel, { once: true })
  try {
    const selected = await vscode.window.showQuickPick(items, {
      title: t('host.exportPreflight.title', { host }),
      placeHolder: t('host.exportPreflight.hint'),
      canPickMany: true, matchOnDetail: true, matchOnDescription: true,
    }, token.token)
    return selected?.map(item => item.row)
  } finally {
    signal.removeEventListener('abort', cancel)
    token.dispose()
  }
}

/** 目录转换与 PDF 共用此入口，传入与编辑器相同的权限、引用和执行服务。 */
export function createExportPreflight(
  permissions: Pick<PermissionWiring, 'service' | 'host'> & Partial<Pick<PermissionWiring, 'consumerLabel'>>,
  rendering: Pick<ExportPreflightServices, 'references' | 'execution'>,
) {
  const formatConsumer = (consumer: string) => permissions.consumerLabel?.(consumer) ?? formatConsumerLabel(consumer)
  const services: ExportPreflightServices = {
    permissions: permissions.service, ...rendering,
    rootOf: source => vscode.workspace.getWorkspaceFolder(vscode.Uri.file(source))?.uri.fsPath ?? dirname(source),
    choose: (rows, signal) => choose(permissions.host, formatConsumer, rows, signal),
  }
  return (fences: readonly ExportFence[], options: ExportBatchOptions) => prepareExportBatch(services, fences, options)
}

/** #806 仅测试宿主：使用在场文档和真实组件登记，不代替系统选择、不发布文件。 */
export function registerPreflightProbe(
  context: vscode.ExtensionContext, converters: AddonExportConverterService, prepare: ReturnType<typeof createExportPreflight>,
) {
  context.subscriptions.push(vscode.commands.registerCommand('onegayi.vsidian._test.exportPreflight', async (files: string[]) => {
    const fences = files.flatMap(file => {
      const doc = vscode.workspace.textDocuments.find(d => d.uri.fsPath === file && !d.isUntitled)
      return doc ? scanExportFences({ fsPath: doc.uri.fsPath, text: doc.getText(), version: doc.version }) : []
    })
    const signal = new AbortController().signal
    const pool = converters.createExecutionPool({ signal })
    try {
      const batch = await prepare(fences, { purpose: 'pdf', theme: 'light', format: 'svg', signal, pool })
      if (!batch) return
      try {
        const results = []
        for (const index of fences.keys()) results.push(await batch.render(index))
        return { results, warnings: batch.warnings }
      } finally { batch.dispose() }
    } finally { await pool.dispose() }
  }))
}
