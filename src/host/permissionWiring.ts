import * as vscode from 'vscode'
import { hostname } from 'node:os'
import { t } from '../shared/i18n'
import { formatConsumerLabel, formatHostLabel, type PermissionRow } from '../shared/permissions'
import { PermissionService, permissionStore } from './permissionService'

/** 从宿主扩展清单解析展示名（displayName）；缺失或测试桩未挂载扩展表时返回 undefined。 */
export function resolveAddonDisplayName(addonId: string): string | undefined {
  try {
    const ext = vscode.extensions?.getExtension?.(addonId)
    const displayName = (ext?.packageJSON as { displayName?: unknown } | undefined)?.displayName
    return typeof displayName === 'string' && displayName.trim().length > 0 ? displayName.trim() : undefined
  } catch {
    return undefined
  }
}

/** 安全读取 VS Code 远端名；极简测试桩未导出 vscode.env 时视为本机。 */
export function currentRemoteName(): string | undefined {
  try {
    return vscode.env?.remoteName
  } catch {
    return undefined
  }
}

/** 权限服务在执行宿主创建一次。沿用 V02 记录，不把机器身份交给 Webview 或登记设置同步。 */
export function createPermissionWiring(context: vscode.ExtensionContext) {
  const hostName = hostname()
  const identity = JSON.stringify([vscode.env.machineId, vscode.env.remoteName ?? null, hostName])
  const service = new PermissionService(identity, permissionStore(context.globalState),
    source => vscode.workspace.getWorkspaceFolder(vscode.Uri.file(source))?.uri.fsPath,
    () => { void vscode.window.showErrorMessage(t('permissions.programRecoveryFailed')) })

  const consumerLabel = (consumer: string) => formatConsumerLabel(consumer, resolveAddonDisplayName)
  const hostLabel = () => formatHostLabel(hostName, currentRemoteName())
  const listRows = (): PermissionRow[] => service.list().map(row => ({
    ...row,
    consumerLabel: consumerLabel(row.consumer),
  }))

  let testExpansion = false
  if (process.env.VSIDIAN_TEST_HOOKS === '1') {
    context.subscriptions.push(
      vscode.commands.registerCommand('onegayi.vsidian._test.permissions', () => service.list()),
      vscode.commands.registerCommand('onegayi.vsidian._test.nextPermissionExpansion', (allow: boolean) => { testExpansion = allow === true }),
    )
  }

  const confirmExpansion = async (row: PermissionRow, targets: readonly string[]) => {
    if (process.env.VSIDIAN_TEST_HOOKS === '1') {
      const allow = testExpansion
      testExpansion = false
      return allow
    }
    const accept = t('permissions.accept')
    const scope = [t(`permissions.scope.${row.scope}`), row.scopePath].filter(Boolean).join(' · ')
    const detail = t('permissions.detail', {
      host: hostLabel(),
      scope,
      source: row.source,
      target: targets.join('\n'),
      consumer: consumerLabel(row.consumer),
      operation: t(`permissions.target.${row.kind}`),
    })
    return await vscode.window.showWarningMessage(t('permissions.confirm'), { modal: true, detail }, accept) === accept
  }
  return {
    service,
    get host() { return hostLabel() },
    consumerLabel,
    listRows,
    confirmExpansion,
  }
}

export type PermissionWiring = ReturnType<typeof createPermissionWiring>
