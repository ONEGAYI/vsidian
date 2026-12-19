// 编辑器主题与图表主题共用登记入口，但各自选择，永不自动接管。
import type { MessageKey } from './locales/en'
import { isUsableLocalizedText, type LocalizedText } from './localizedText'
import type { AddonThemesRegistrationFacet } from './addonThemes'

export const EDITOR_THEME_IDS = [
  'default', 'refraction',
  'ricepaper', 'gazette', 'blueprint', 'herbarium', 'signal',
  'sonata', 'carbon', 'sorbet', 'transit', 'letterpress',
] as const

/** 预设提供完整的正文层级、标题装饰、浮层与控件样式。 */
export type EditorThemePreset = (typeof EDITOR_THEME_IDS)[number]
export type EditorThemeId = EditorThemePreset | `${string}/${string}`
export const EDITOR_THEME_DEFAULT = 'default'
export const EDITOR_THEME_ATTR = 'data-vsidian-editor-theme'

/** 各通道为 #RRGGBB，省略时沿用预设。 */
export interface EditorThemePalette {
  paper?: string
  ink?: string
  accent?: string
  secondary?: string
  muted?: string
  rule?: string
  raised?: string
  panel?: string
  marker?: string
}

/** CSS 本地字体列表，字号为相对 VS Code 正文字号的像素增量。 */
export interface EditorThemeTypography {
  font?: string
  display?: string
  mono?: string
  sizeOffset?: number
  weight?: number
  lineHeight?: number
  tracking?: number
}

/** 默认与折光保留原样；其余十套预设可进一步自定义。 */
export interface EditorThemeStyle {
  preset: EditorThemePreset
  light?: EditorThemePalette
  dark?: EditorThemePalette
  typography?: EditorThemeTypography
}

/** 两段排版字样，或 160 × 48 坐标系内以强调色填充的 SVG 路径数据（不接受标记）。 */
export type EditorThemeBadge = { heading: string; text: string } | { path: string }

/** context.themes.register 的编辑器条目；preview 是只读 Markdown 示例。 */
export interface EditorThemeDeclaration {
  kind: 'editor'
  themeId: string
  label: LocalizedText
  style: EditorThemeStyle
  badge?: EditorThemeBadge
  preview?: LocalizedText
  description?: LocalizedText
}

export interface EditorThemeEntry extends EditorThemeDeclaration {
  addonId: string
  themeRef: EditorThemeId
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)
const only = (v: Record<string, unknown>, keys: string[]) => Object.keys(v).every(key => keys.includes(key))
const localId = /^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,63}$/

export function isEditorThemePreset(value: unknown): value is EditorThemePreset {
  return typeof value === 'string' && (EDITOR_THEME_IDS as readonly string[]).includes(value)
}

export function isEditorThemeId(value: unknown): value is EditorThemeId {
  if (isEditorThemePreset(value)) return true
  if (typeof value !== 'string' || value.length > 256) return false
  const [owner, id, extra] = value.split('/')
  return extra === undefined && !!owner && /^[\w-]+\.[\w.-]+$/.test(owner) && !!id && localId.test(id)
}

function isPalette(v: unknown): boolean {
  return isRecord(v) && only(v, ['paper', 'ink', 'accent', 'secondary', 'muted', 'rule', 'raised', 'panel', 'marker']) &&
    Object.values(v).every(c => typeof c === 'string' && /^#[\da-f]{6}$/i.test(c))
}

function isTypography(v: unknown): boolean {
  if (!isRecord(v)) return false
  return Object.entries(v).every(([key, value]) => {
    if (['font', 'display', 'mono'].includes(key)) {
      return typeof value === 'string' && value.trim() !== '' && value.length <= 256 &&
        /^[\p{L}\p{N} '"_,.-]+$/u.test(value)
    }
    if (typeof value !== 'number' || !Number.isFinite(value)) return false
    switch (key) {
      case 'sizeOffset': return value >= 0 && value <= 12
      case 'weight': return value >= 300 && value <= 600
      case 'lineHeight': return value >= 1.3 && value <= 2.5
      case 'tracking': return value >= -0.02 && value <= 0.15
      default: return false
    }
  })
}

export function isEditorThemeStyle(v: unknown): v is EditorThemeStyle {
  if (!isRecord(v) || !isEditorThemePreset(v.preset)) return false
  if (v.preset === 'default' || v.preset === 'refraction') return only(v, ['preset'])
  return only(v, ['preset', 'light', 'dark', 'typography']) &&
    (v.light === undefined || isPalette(v.light)) && (v.dark === undefined || isPalette(v.dark)) &&
    (v.typography === undefined || isTypography(v.typography))
}

export function isThemeBadge(v: unknown): v is EditorThemeBadge {
  if (!isRecord(v)) return false
  if ('path' in v) return only(v, ['path']) && typeof v.path === 'string' && v.path.length <= 2048 &&
    /^[Mm][\dMmZzLlHhVvCcSsQqTtAaEe.,+\s-]+$/.test(v.path)
  return only(v, ['heading', 'text']) && [v.heading, v.text].every(s =>
    typeof s === 'string' && s.trim() !== '' && s.length <= 24)
}

export function isEditorThemeDeclaration(v: unknown): v is EditorThemeDeclaration {
  return isRecord(v) && v.kind === 'editor' && typeof v.themeId === 'string' && localId.test(v.themeId) &&
    isUsableLocalizedText(v.label) && isEditorThemeStyle(v.style) &&
    (v.description === undefined || isUsableLocalizedText(v.description)) &&
    (v.badge === undefined || isThemeBadge(v.badge)) &&
    (v.preview === undefined || isUsableLocalizedText(v.preview, { textLimit: 8192, localesLimit: 4, localeKeyLimit: 64 }))
}

export function isEditorThemeEntry(v: unknown): v is EditorThemeEntry {
  return isRecord(v) && typeof v.addonId === 'string' && typeof v.themeId === 'string' &&
    isEditorThemeId(v.themeRef) && v.themeRef === `${v.addonId}/${v.themeId}` && isEditorThemeDeclaration(v)
}

/** 内置与组件共用的登记边界。只有平台自带的条目可以使用无命名空间的历史 ID。 */
function prepareEditorThemes(addonId: string, declarations: readonly unknown[]):
  | { ok: true; entries: EditorThemeEntry[] }
  | { ok: false; reason: 'invalid-theme' | 'duplicate-theme' } {
  if (declarations.length > 32) return { ok: false, reason: 'invalid-theme' }
  const entries: EditorThemeEntry[] = []
  const seen = new Set<string>()
  for (const raw of declarations) {
    if (!isEditorThemeDeclaration(raw)) return { ok: false, reason: 'invalid-theme' }
    const { themeId, label, style, badge, preview, description } = raw
    const themeRef = addonId ? `${addonId}/${themeId}` : themeId
    if (!isEditorThemeId(themeRef)) return { ok: false, reason: 'invalid-theme' }
    if (seen.has(themeId)) return { ok: false, reason: 'duplicate-theme' }
    seen.add(themeId)
    entries.push(structuredClone({ kind: 'editor' as const, addonId, themeRef, themeId, label, style, badge, preview, description }))
  }
  return { ok: true, entries }
}

export const BUILTIN_EDITOR_THEMES = EDITOR_THEME_IDS.map(id => ({
  id,
  titleKey: `setting.editorTheme.${id}` as const satisfies MessageKey,
  descriptionKey: `setting.editorTheme.${id}Desc` as const satisfies MessageKey,
}))

/** 同一注册面同时供平台自带主题和附加组件使用。调用方持有归属，声明不接受外部身份。 */
export class EditorThemeRegistry {
  private readonly owners = new Map<string, readonly EditorThemeEntry[]>()

  forOwner(addonId: string): AddonThemesRegistrationFacet {
    return {
      register: declarations => {
        const batch = prepareEditorThemes(addonId, declarations)
        if (!batch.ok) return { ...batch, dispose() {} }
        if (batch.entries.length) this.owners.set(addonId, batch.entries)
        else this.owners.delete(addonId)
        return { ok: true, dispose: () => {
          if (this.owners.get(addonId) === batch.entries) this.release(addonId)
        } }
      },
    }
  }

  release(addonId: string): void { this.owners.delete(addonId) }
  entries(addonId?: string): readonly EditorThemeEntry[] {
    return addonId === undefined ? [...this.owners.values()].flat() : this.owners.get(addonId) ?? []
  }
}

export function builtinEditorThemes(t?: (key: MessageKey) => string): readonly EditorThemeEntry[] {
  const registry = new EditorThemeRegistry()
  const themes = registry.forOwner('')
  const declarations: EditorThemeDeclaration[] = BUILTIN_EDITOR_THEMES.map(({ id, titleKey, descriptionKey }) => ({
    kind: 'editor', themeId: id, label: t?.(titleKey) ?? id,
    style: { preset: id },
    description: t?.(descriptionKey),
    preview: t?.('appearance.editorTheme.preview'),
  }))
  const result = themes.register(declarations)
  if (!result.ok) throw new Error(result.reason)
  return registry.entries()
}

export function normalizeEditorTheme(value: unknown): EditorThemeId {
  return isEditorThemeId(value) ? value : EDITOR_THEME_DEFAULT
}

/** 首帧只使用本地已知的预设，外部主题在目录可用后才启用。 */
export function editorThemeHtmlAttr(value: unknown): string {
  return isEditorThemePreset(value) && value !== EDITOR_THEME_DEFAULT ? ` ${EDITOR_THEME_ATTR}="${value}"` : ''
}
