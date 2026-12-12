import * as vscode from 'vscode'
import { hostname } from 'node:os'
import { t } from '../shared/i18n'
import type { PermissionRow } from '../shared/permissions'
import { PermissionService, type PermissionGrant } from './permissionService'

/** 权限服务在执行宿主创建一次。沿用 V02 记录，不把机器身份交给 Webview 或登记设置同步。 */
export function createPermissionWiring(context: vscode.ExtensionContext) {
  const key = 'vsidian.imageAccess.v1'
  const host = [vscode.env.remoteName, hostname()].filter(Boolean).join(' · ')
  const identity = JSON.stringify([vscode.env.machineId, vscode.env.remoteName ?? null, hostname()])
  const service = new PermissionService(identity, {
    read: () => context.globalState.get<PermissionGrant[]>(key, []),
    write: records => context.globalState.update(key, records),
  }, source => vscode.workspace.getWorkspaceFolder(vscode.Uri.file(source))?.uri.fsPath)

  let testExpansion = false
  if (process.env.VSIDIAN_TEST_HOOKS === '1') {
    context.subscriptions.push(
      vscode.commands.registerCommand('onegayi.vsidian._test.permissions', () => service.list()),
      vscode.commands.registerCommand('onegayi.vsidian._test.nextPermissionExpansion', (allow: boolean) => { testExpansion = allow === true }),
    )
  }

  const confirmExpansion = async (row: PermissionRow) => {
    if (process.env.VSIDIAN_TEST_HOOKS === '1') {
      const allow = testExpansion
      testExpansion = false
      return allow
    }
    const accept = t('permissions.accept')
    const scope = [t(`permissions.scope.${row.scope}`), row.scopePath].filter(Boolean).join(' · ')
    const detail = t('permissions.detail', { host, scope, source: row.source, target: row.target,
      consumer: row.consumer === 'builtin.image' ? t('permissions.images') : row.consumer,
      operation: t(`permissions.target.${row.kind}`) })
    return await vscode.window.showWarningMessage(t('permissions.confirm'), { modal: true, detail }, accept) === accept
  }
  return { service, host, confirmExpansion }
}

export type PermissionWiring = ReturnType<typeof createPermissionWiring>
