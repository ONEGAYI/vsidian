import { t } from './i18n'
import { isToolName } from './addonTools'

/** 权限页只展示本执行宿主的记录。页面提交记录号，不接收页面指定的来源、目标或身份。 */
export type PermissionScope = 'note' | 'directory' | 'workspace' | 'global'
export type PermissionExpansion = Exclude<PermissionScope, 'note'>
export type PermissionOperation = 'read' | 'execute'
export type PermissionTarget = 'file' | 'directory' | 'program'

export interface PermissionRow {
  id: number
  consumer: string
  /** 宿主解析的人类可读展示名（如「显示名 (addonId)」）；省略时页面自动剥离内部前缀。 */
  consumerLabel?: string
  operation: PermissionOperation
  source: string
  scope: PermissionScope
  /** 单篇为来源笔记，目录或工作区为已批准的根；全局无路径。 */
  scopePath?: string
  target: string
  /** 旧授权可能没有调用名；程序身份及其校验信息始终只保留在宿主。 */
  tool?: string
  entryPath?: string
  kind: PermissionTarget
  options: PermissionExpansion[]
}

/** 兼容旧版逐程序记录。只合并同一来源、同一范围的执行许可，读取许可保持逐项。 */
export function permissionGroupKey(row: PermissionRow): string {
  return row.operation === 'execute'
    ? JSON.stringify([row.consumer, row.source, row.scope, row.scopePath])
    : String(row.id)
}

/** 设置页、撤销按钮和扩大确认必须指向同一项。同路径多条授权用当前宿主记录号区分。 */
export function permissionTargets(rows: readonly PermissionRow[]): string[] {
  const seen = new Set<string>()
  const repeated = new Set<string>()
  for (const { target } of rows) {
    if (seen.has(target)) repeated.add(target)
    seen.add(target)
  }
  return rows.map(({ id, target, tool, entryPath }) => {
    const path = entryPath && entryPath !== target ? entryPath + ' → ' + target : target
    if (!repeated.has(target) && path === target) return target
    const record = repeated.has(target) ? t('permissions.record', { id }) : undefined
    return [tool, record, path].filter(Boolean).join(' · ')
  })
}

export type PermissionSelection = { id: number } | { ids: number[] }

export function isPermissionSelection(value: { id?: unknown; ids?: unknown }): boolean {
  const valid = (id: unknown) => typeof id === 'number' && Number.isSafeInteger(id) && id > 0
  if (!('ids' in value)) return valid(value.id)
  const { ids } = value
  return !('id' in value) && Array.isArray(ids) && ids.length > 1 && ids.every(valid) && new Set(ids).size === ids.length
}

export function isPermissionExpansion(value: unknown): value is PermissionExpansion {
  return value === 'directory' || value === 'workspace' || value === 'global'
}

export function isPermissionRow(value: unknown): value is PermissionRow {
  if (!value || typeof value !== 'object') return false
  const row = value as Partial<PermissionRow>
  return typeof row.id === 'number' && Number.isSafeInteger(row.id) && row.id > 0 &&
    typeof row.consumer === 'string' && !!row.consumer &&
    (row.consumerLabel === undefined || (typeof row.consumerLabel === 'string' && row.consumerLabel.length > 0)) &&
    typeof row.source === 'string' && !!row.source && typeof row.target === 'string' && !!row.target &&
    (row.tool === undefined || isToolName(row.tool)) &&
    (row.entryPath === undefined || (typeof row.entryPath === 'string' && !!row.entryPath)) &&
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

const UNSAFE_DISPLAY_TEXT = /[\x00-\x1f\x7f\u2028-\u202e\u2066-\u2069]/

/** 从内部使用方标识剥离 `addon:` 前缀，返回扩展 ID；非组件标识返回 undefined。 */
export function addonIdFromConsumer(consumer: string): string | undefined {
  return consumer.startsWith('addon:') && consumer.length > 6 ? consumer.slice(6) : undefined
}

/** 将扩展显示名与扩展 ID 合成面向用户的名称；保留唯一 ID 防仿冒，过滤控制与双向字符。 */
export function formatAddonDisplayName(addonId: string, displayName?: string): string {
  const clean = typeof displayName === 'string' ? displayName.trim() : ''
  if (clean && clean !== addonId && !UNSAFE_DISPLAY_TEXT.test(clean)) {
    return `${clean} (${addonId})`
  }
  return addonId
}

/** 将内部 consumer 转为面向用户的可读名称（支持自定义扩展显示名解析器）。 */
export function formatConsumerLabel(
  consumer: string,
  resolveAddonName?: (addonId: string) => string | undefined,
): string {
  if (consumer === 'builtin.image') return t('permissions.images')
  const addonId = addonIdFromConsumer(consumer)
  if (addonId) return formatAddonDisplayName(addonId, resolveAddonName?.(addonId))
  return consumer
}

/** 统一格式化本机/远端设备标签，随当前界面语言动态取词。 */
export function formatHostLabel(host: string, remoteName?: string): string {
  if (remoteName) {
    const detail = [remoteName, host].filter(Boolean).join(' · ')
    return t('host.location.remote', { host: detail })
  }
  return t('host.location.local', { host })
}
