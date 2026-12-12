/** 权限页只展示本执行宿主的记录。页面提交记录号，不接收页面指定的来源、目标或身份。 */
export type PermissionScope = 'note' | 'directory' | 'workspace' | 'global'
export type PermissionExpansion = Exclude<PermissionScope, 'note'>
export type PermissionOperation = 'read' | 'execute'
export type PermissionTarget = 'file' | 'directory' | 'program'

export interface PermissionRow {
  id: number
  consumer: string
  operation: PermissionOperation
  source: string
  scope: PermissionScope
  /** 单篇为来源笔记，目录或工作区为已批准的根；全局无路径。 */
  scopePath?: string
  target: string
  kind: PermissionTarget
  options: PermissionExpansion[]
}

export function isPermissionExpansion(value: unknown): value is PermissionExpansion {
  return value === 'directory' || value === 'workspace' || value === 'global'
}

export function isPermissionRow(value: unknown): value is PermissionRow {
  if (!value || typeof value !== 'object') return false
  const row = value as Partial<PermissionRow>
  return typeof row.id === 'number' && Number.isSafeInteger(row.id) && row.id > 0 &&
    typeof row.consumer === 'string' && !!row.consumer &&
    typeof row.source === 'string' && !!row.source && typeof row.target === 'string' && !!row.target &&
    (row.scope === 'note' || isPermissionExpansion(row.scope)) &&
    (row.scope === 'global' ? row.scopePath === undefined : typeof row.scopePath === 'string') &&
    (row.operation === 'read' ? row.kind === 'file' || row.kind === 'directory'
      : row.operation === 'execute' && row.kind === 'program' && row.scope !== 'global') &&
    Array.isArray(row.options) && row.options.every(isPermissionExpansion)
}

/** 组件 ID 只取自宿主已核实的装载记录，始终与内置功能分开。 */
export function addonPermissionConsumer(addonId: string): string {
  return `addon:${addonId}`
}
