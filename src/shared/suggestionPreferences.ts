// 只管理联想用途与来源；不复用输入行为的开关、执行链或存储。
import { isUsableBehaviorName, isUsableLocalId, type AddonBehaviorName } from './addonBehaviors'

export const builtinSuggestions = ['wikilink', 'callout'] as const
export const builtinSuggestionKey = (purpose: string) => '@builtin#' + purpose

export interface SuggestionDescriptor {
  addonId: string
  id: string
  purpose: string
  name: AddonBehaviorName
}
export interface SuggestionPreferences {
  order: string[]
  disabled: string[]
  sources: { purpose: string; key: string }[]
  /** 自定义用途按首次发现记录来源，独立于显式选择；旧快照没有此字段。 */
  discovered?: { purpose: string; key: string }[]
}
export const defaultSuggestionPreferences: SuggestionPreferences = { order: [], disabled: [], sources: [] }
export type SuggestionChange =
  | { type: 'order'; order: string[] }
  | { type: 'toggle'; purpose: string; enabled: boolean }
  | { type: 'source'; purpose: string; key: string }

function purposes(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(isUsableLocalId) && new Set(value).size === value.length
}

function validSource(value: unknown): boolean {
  const item = value as { purpose: string; key: string }
  return !!item && isUsableLocalId(item.purpose) && typeof item.key === 'string' &&
    (item.key === builtinSuggestionKey(item.purpose) || /^[a-zA-Z0-9_.-]+#[a-zA-Z0-9_.-]+$/.test(item.key))
}

export function isSuggestionPreferences(value: unknown): value is SuggestionPreferences {
  const prefs = value as SuggestionPreferences
  return !!prefs && purposes(prefs.disabled) && purposes(prefs.order) &&
    Array.isArray(prefs.sources) && prefs.sources.every(validSource) && purposes(prefs.sources.map(s => s.purpose)) &&
    (prefs.discovered === undefined || Array.isArray(prefs.discovered) && prefs.discovered.every(validSource))
}

export function isSuggestionChange(value: unknown): value is SuggestionChange {
  const change = value as SuggestionChange
  return !!change && (change.type === 'order' && purposes(change.order) ||
    change.type === 'source' && validSource(change) ||
    change.type === 'toggle' && isUsableLocalId(change.purpose) && typeof change.enabled === 'boolean')
}

export function isSuggestionCatalog(entries: unknown, owner?: string): entries is SuggestionDescriptor[] {
  if (!Array.isArray(entries)) return false
  const keys = new Set<string>()
  for (const entry of entries) {
    if (!entry || typeof entry.addonId !== 'string' || !/^[a-zA-Z0-9_.-]+$/.test(entry.addonId) ||
      (owner !== undefined && owner !== entry.addonId) || !isUsableLocalId(entry.id) ||
      !isUsableLocalId(entry.purpose) || !isUsableBehaviorName(entry.name)) return false
    const key = entry.addonId + '#' + entry.id
    if (keys.has(key)) return false
    keys.add(key)
  }
  return true
}

/** 只追加未见过的来源。停用、故障与启动时的局部目录都不能重排或删除已有记录。 */
export function rememberSuggestionSources(prefs: SuggestionPreferences, entries: readonly SuggestionDescriptor[]) {
  const discovered = prefs.discovered ?? []
  const known = new Set(discovered.map(s => s.purpose + '/' + s.key))
  const added = entries.filter(e => !builtinSuggestions.some(p => p === e.purpose))
    .map(e => ({ purpose: e.purpose, key: e.addonId + '#' + e.id }))
    .filter(s => !known.has(s.purpose + '/' + s.key))
  return added.length ? { ...prefs, discovered: [...discovered, ...added] } : prefs
}

/** 同一纯函数供设置与各 Live 实例使用。内置选项只由平台派生，不从上报读取。 */
export function suggestionRows(entries: readonly SuggestionDescriptor[], prefs: SuggestionPreferences) {
  const groups = new Map<string, { key: string; entry?: SuggestionDescriptor }[]>()
  for (const purpose of builtinSuggestions) groups.set(purpose, [{ key: builtinSuggestionKey(purpose) }])
  for (const entry of entries) {
    const group = groups.get(entry.purpose) ?? []
    group.push({ key: entry.addonId + '#' + entry.id, entry })
    groups.set(entry.purpose, group)
  }
  const order = new Set([...prefs.order, ...builtinSuggestions, ...[...groups.keys()].sort()])
  const preferred = new Map(prefs.sources.map(s => [s.purpose, s.key]))
  const defaults = new Map<string, string>()
  for (const { purpose, key } of prefs.discovered ?? []) {
    if (!defaults.has(purpose) && groups.get(purpose)?.some(p => p.key === key)) defaults.set(purpose, key)
  }
  const disabled = new Set(prefs.disabled)
  return [...order].filter(purpose => groups.has(purpose)).map(purpose => {
    const providers = groups.get(purpose)!
    providers.sort((a, b) => a.key === b.key ? 0 : !a.entry ? -1 : !b.entry ? 1 : a.key < b.key ? -1 : 1)
    const key = providers.find(p => p.key === preferred.get(purpose))?.key ??
      (providers[0].entry && defaults.get(purpose)) ?? providers[0].key
    return { purpose, key, providers, enabled: !disabled.has(purpose) }
  })
}
