// 宿主登记的是数据，不是渲染回调。页面和导出消费同一代次的定义；
// 原类型仍由 calloutSyntax 解析，别名不改写源文或 data-callout。
import { calloutIconLibraryKeyOf, parseCalloutIconValue } from './calloutIcon'
import { CALLOUT_TYPES, calloutTypeOf, isValidCalloutTypeInput } from './calloutSyntax'

export interface AddonCalloutDeclaration {
  readonly id: string
  /** 十六进制 CSS 色、0–255 RGB 三元组或 var(--变量名)。 */
  readonly color: string
  /** 随包 Lucide 标识或 SVG 字符串（在显示处净化）。 */
  readonly icon: string
  readonly aliases?: readonly string[]
  readonly nameZh?: string
}

export type AddonCalloutRegistration =
  | { readonly ok: true; dispose(): void }
  | { readonly ok: false; readonly reason: 'invalid-declaration' | 'reserved-name' | 'duplicate-id' | 'alias-conflict' | 'released' }

export interface AddonCalloutsFacet {
  register(declaration: AddonCalloutDeclaration): AddonCalloutRegistration
}

export interface EffectiveCalloutType extends AddonCalloutDeclaration {
  readonly aliases: readonly string[]
  /** 内置类型无组件来源。 */
  readonly addonId?: string
}

export interface RegisteredCallout extends EffectiveCalloutType {
  readonly addonId: string
}

export interface CalloutRegistrySnapshot {
  readonly version: number
  readonly sources: readonly RegisteredCallout[]
  /** 仅动态类型，键为规范化 id，值为当前生效的组件 ID。 */
  readonly selected: Readonly<Record<string, string>>
}

function identifier(value: unknown): string | undefined {
  return typeof value === 'string' && isValidCalloutTypeInput(value) ? value.trim().toLowerCase() : undefined
}

function validColor(value: string): boolean {
  if (/^#(?:[\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/i.test(value) || /^var\(--[\w-]+\)$/.test(value)) return true
  return /^\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}$/.test(value) && value.split(',').every(part => Number(part) <= 255)
}

const KEYS = new Set(['id', 'aliases', 'color', 'icon', 'nameZh'])

export function normalizeCallout(addonId: string, input: unknown): RegisteredCallout | 'invalid-declaration' | 'reserved-name' {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => !KEYS.has(key))) {
    return 'invalid-declaration'
  }
  const { id: raw, aliases: supplied = [], color, icon, nameZh } = input as AddonCalloutDeclaration
  const id = identifier(raw)
  if (!id || !Array.isArray(supplied) || typeof color !== 'string' || !validColor(color.trim()) ||
      typeof icon !== 'string' || (nameZh !== undefined && (typeof nameZh !== 'string' || !nameZh.trim()))) {
    return 'invalid-declaration'
  }
  const parsed = parseCalloutIconValue(icon)
  if (parsed.kind !== 'svg' && !(parsed.kind === 'id' && calloutIconLibraryKeyOf(parsed.id))) return 'invalid-declaration'
  if (calloutTypeOf(id).knownType) return 'reserved-name'
  const aliases = new Set<string>()
  for (const value of supplied) {
    const alias = identifier(value)
    if (!alias || alias === id || aliases.has(alias)) return 'invalid-declaration'
    if (calloutTypeOf(alias).knownType) return 'reserved-name'
    aliases.add(alias)
  }
  return Object.freeze({
    addonId, id, aliases: Object.freeze([...aliases]), color: color.trim(), icon: icon.trim(),
    ...(nameZh !== undefined ? { nameZh: nameZh.trim() } : {}),
  })
}

/** 同一规范类型的多个来源可声明相同别名；不同类型不能互占名称。 */
export function calloutConflict(sources: readonly RegisteredCallout[], next: RegisteredCallout): 'duplicate-id' | 'alias-conflict' | undefined {
  for (const source of sources) {
    if (source.id === next.id) {
      if (source.addonId === next.addonId) return 'duplicate-id'
      continue
    }
    if (source.aliases.includes(next.id) || next.aliases.includes(source.id) ||
        next.aliases.some(alias => source.aliases.includes(alias))) return 'alias-conflict'
  }
  return undefined
}

export const EMPTY_CALLOUT_REGISTRY: CalloutRegistrySnapshot = Object.freeze({
  version: 0, sources: Object.freeze([]), selected: Object.freeze({}),
})

const BUILTINS: readonly EffectiveCalloutType[] = CALLOUT_TYPES.map(({ id, aliases, icon, colorVariable }) => ({
  id, aliases, icon, color: 'var(' + colorVariable + ')',
}))

export function effectiveCalloutTypes(snapshot: CalloutRegistrySnapshot): readonly EffectiveCalloutType[] {
  return [...BUILTINS, ...snapshot.sources.filter(source => snapshot.selected[source.id] === source.addonId)]
}

export interface CalloutSourceChoice {
  current: RegisteredCallout
  sources: readonly RegisteredCallout[]
}

/** 设置、菜单和保存校验只允许选择当前有多个来源的规范类型。 */
export function calloutSourceChoices(snapshot: CalloutRegistrySnapshot): CalloutSourceChoice[] {
  const groups = new Map<string, RegisteredCallout[]>()
  for (const source of snapshot.sources) {
    const group = groups.get(source.id)
    if (group) group.push(source)
    else groups.set(source.id, [source])
  }
  const result: CalloutSourceChoice[] = []
  for (const [id, sources] of groups) {
    if (sources.length < 2) continue
    const current = sources.find(source => source.addonId === snapshot.selected[id])
    if (current) result.push({ current, sources })
  }
  return result
}

export function calloutSourceId(snapshot: CalloutRegistrySnapshot, raw: string | null | undefined): string | undefined {
  if (!raw) return undefined
  const type = raw.toLowerCase()
  return calloutSourceChoices(snapshot).find(({ current }) =>
    current.id === type || current.aliases.includes(type))?.current.id
}

export function calloutSourceEntry(id: string): string {
  return 'callout-source:' + id
}

export function isCalloutId(id: unknown): id is string {
  return typeof id === 'string' && identifier(id) === id
}

/** 入站消息不能绕过注册端的标识、颜色及命名空间校验。 */
export function isCalloutRegistrySnapshot(input: unknown): input is CalloutRegistrySnapshot {
  if (!input || typeof input !== 'object') return false
  const { version, sources, selected } = input as CalloutRegistrySnapshot
  if (!Number.isSafeInteger(version) || version < 0 || !Array.isArray(sources) ||
      !selected || typeof selected !== 'object' || Array.isArray(selected)) return false
  const seen: RegisteredCallout[] = []
  const ids = new Set<string>()
  const active = new Set<string>()
  for (const row of sources) {
    if (!row || typeof row !== 'object' || typeof row.addonId !== 'string' || !row.addonId) return false
    const { addonId, ...declaration } = row
    const normalized = normalizeCallout(addonId, declaration)
    if (typeof normalized === 'string' || normalized.id !== row.id || normalized.color !== row.color ||
        normalized.icon !== row.icon || normalized.nameZh !== row.nameZh || !Array.isArray(row.aliases) ||
        normalized.aliases.some((alias, index) => alias !== row.aliases[index]) ||
        calloutConflict(seen, normalized)) return false
    seen.push(normalized)
    ids.add(row.id)
    if (selected[row.id] === addonId) active.add(row.id)
  }
  return ids.size === active.size && Object.keys(selected).length === active.size
}
