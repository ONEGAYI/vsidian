/** 同一扩展宿主中的导出转换提供者契约。 */
export type AddonExportFormat = 'svg' | 'png'
export type AddonExportTheme = 'light' | 'dark'

export interface AddonExportEmbedTarget {
  readonly kind: 'embed-file'
  readonly fsPath: string
  readonly relPath: string
  readonly ext: string
  readonly text: string
  /** 平台已知类型提示（例如 'excalidraw'）。 */
  readonly detectedKind?: string
}

export interface AddonExportCodeFenceTarget {
  readonly kind: 'code-fence'
  readonly language: string
  readonly info: string
  readonly source: string
  readonly notePath: string
}

export type AddonExportTarget = AddonExportEmbedTarget | AddonExportCodeFenceTarget

export interface AddonExportConvertRequest {
  readonly target: AddonExportTarget
  readonly format: AddonExportFormat
  readonly theme: AddonExportTheme
}

export type AddonExportConvertResult =
  | { readonly ok: true; readonly format: AddonExportFormat; readonly bytes: Uint8Array; readonly alt?: string }
  | { readonly ok: false; readonly reason: string }

export interface AddonExportConverterSession {
  convert(request: AddonExportConvertRequest, signal: AbortSignal): Promise<AddonExportConvertResult>
  dispose(): void | Promise<void>
}

export interface AddonExportConverterDeclaration {
  readonly id: string
  readonly title: string
  readonly kind: 'embed-file' | 'code-fence'
  readonly languages?: readonly string[]
  /** 仅供 embed-file：小写、带点的文件后缀，可包含多段（如 '.excalidraw.md'）。 */
  readonly extensions?: readonly string[]
  matches?(target: AddonExportEmbedTarget): boolean
  readonly formats: readonly AddonExportFormat[]
  createSession(signal: AbortSignal): Promise<AddonExportConverterSession> | AddonExportConverterSession
}

export interface AddonExportConvertersContextApi {
  register(declaration: AddonExportConverterDeclaration): { dispose(): void }
}

export function isValidAddonExportConverterId(id: string): boolean {
  return /^[a-z0-9][a-z0-9._-]{0,63}$/.test(id)
}

function isUniqueList(value: unknown, isItem: (item: unknown) => boolean): boolean {
  if (!Array.isArray(value) || value.length === 0) return false
  const seen = new Set()
  for (const item of value) {
    if (!isItem(item) || seen.has(item)) return false
    seen.add(item)
  }
  return true
}

export function validateAddonExportConverterDeclaration(decl: unknown): decl is AddonExportConverterDeclaration {
  if (typeof decl !== 'object' || decl === null || Array.isArray(decl)) return false
  const { id, title, kind, languages, extensions, matches, formats, createSession } = decl as Record<string, unknown>
  if (typeof id !== 'string' || !isValidAddonExportConverterId(id) ||
      typeof title !== 'string' || title.trim() === '' ||
      !isUniqueList(formats, (value) => value === 'svg' || value === 'png') ||
      typeof createSession !== 'function') return false
  if (kind === 'embed-file') {
    return typeof matches === 'function' && (extensions === undefined || isUniqueList(extensions, value =>
      typeof value === 'string' && value.toLowerCase() === value && /^\.[^.\s/\\]+(?:\.[^.\s/\\]+)*$/u.test(value)))
  }
  return kind === 'code-fence' && !('extensions' in decl) && isUniqueList(languages, (value) =>
    typeof value === 'string' && value !== '' && value.trim() === value && value.toLowerCase() === value)
}
