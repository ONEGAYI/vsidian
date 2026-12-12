// #799 设置页内部协议。只传清单键和可见状态；不接收下载 URL、文件路径或读取请求。
import type { AddonResourceState, AddonResourceTarget, AddonResourceVersion } from './addonRuntimeResources'

export type SettingsResourceCommand =
  | { action: 'check' }
  | { action: 'cancel'; resource: string; version: string }
  | { action: 'download' | 'import' | 'select' | 'remove' | 'open'; resource: string; version: string; source?: string }

export interface SettingsResourceSnapshot {
  state?: Omit<AddonResourceState, 'versions'> & {
    /** 只供显式选择，不计入各版本可自动尝试的清单来源。 */
    customSourceId?: string
    versions: readonly (AddonResourceVersion & { sources: readonly string[] })[]
  }
  task?: AddonResourceTarget & {
    action: 'download' | 'import' | 'select' | 'remove' | 'open'
    completed?: number
    total?: number
  }
  error?: { reason: string; resource?: string }
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function target(value: unknown): boolean {
  return record(value) && typeof value.resource === 'string' && !!value.resource &&
    typeof value.version === 'string' && !!value.version
}

function action(value: unknown): boolean {
  return value === 'download' || value === 'import' || value === 'select' || value === 'remove' || value === 'open'
}

export function isSettingsResourceCommand(value: unknown): value is SettingsResourceCommand {
  return record(value) && (value.action === 'check' || (target(value) && (action(value.action) ||
    value.action === 'cancel') && (value.source === undefined || typeof value.source === 'string')))
}

export function isSettingsResourceSnapshot(value: unknown): value is SettingsResourceSnapshot {
  if (!record(value)) return false
  const { state, task, error } = value
  return (state === undefined || (record(state) && typeof state.host === 'string' &&
    (state.customSourceId === undefined || typeof state.customSourceId === 'string') &&
    typeof state.remote === 'boolean' && typeof state.directory === 'string' && Array.isArray(state.versions) &&
    state.versions.every(row => record(row) && target(row) && typeof row.selected === 'boolean' &&
      ['missing', 'ready', 'invalid', 'incompatible', 'inaccessible'].some(status => row.status === status) &&
      Array.isArray(row.sources) && row.sources.every(s => typeof s === 'string')))) &&
    (task === undefined || (record(task) && target(task) && action(task.action) &&
      (task.completed === undefined || Number.isSafeInteger(task.completed)) &&
      (task.total === undefined || Number.isSafeInteger(task.total)))) &&
    (error === undefined || (record(error) && typeof error.reason === 'string' &&
      (error.resource === undefined || typeof error.resource === 'string')))
}
