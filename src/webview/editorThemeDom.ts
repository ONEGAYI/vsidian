// 同一份登记样式供正文、灯牌、阅读预览和离线 PDF 使用。只写私有排版变量，
// 保留 --vscode-*、--h1-color 等入口给用户 CSS 片段覆盖。
import {
  EDITOR_THEME_ATTR, EDITOR_THEME_DEFAULT, builtinEditorThemes, normalizeEditorTheme,
  type EditorThemeEntry, type EditorThemeId, type EditorThemeStyle,
} from '../shared/editorThemes'
import { FONT_SCALE_SETTINGS, sanitizeStoredSettings, TYPOGRAPHY_SETTINGS, type SettingsPayload } from '../shared/settings'

const overrides = new WeakMap<HTMLElement, string[]>()

export function readEditorThemeFromDocument(doc: Document = document): EditorThemeId {
  return normalizeEditorTheme(doc.body?.getAttribute(EDITOR_THEME_ATTR) ?? doc.documentElement?.getAttribute(EDITOR_THEME_ATTR))
}

export function darkEditorTheme(body = document.body): boolean {
  return body.matches('.vscode-dark, .vscode-high-contrast:not(.vscode-light, .vscode-high-contrast-light)')
}

export function paintThemeTokens(target: HTMLElement, style: EditorThemeStyle, dark: boolean): void {
  for (const key of overrides.get(target) ?? []) target.style.removeProperty(key)
  const props: string[] = []
  const put = (key: string, value: string | number | undefined) => {
    if (value === undefined) return
    const property = '--vt-' + key
    target.style.setProperty(property, String(value))
    props.push(property)
  }
  for (const [key, value] of Object.entries((dark ? style.dark : style.light) ?? {})) put(key, value)
  const type = style.typography
  if (type) {
    put('font', type.font)
    put('display', type.display)
    put('mono', type.mono)
    put('weight', type.weight)
    put('leading', type.lineHeight)
    if (type.sizeOffset !== undefined) put('size', `calc(var(--vscode-editor-font-size, 14px) + ${type.sizeOffset}px)`)
    if (type.tracking !== undefined) put('tracking', `${type.tracking}em`)
  }
  overrides.set(target, props)
}

export function paintEditorTheme(root: HTMLElement, body: HTMLElement, style: EditorThemeStyle): void {
  for (const element of [root, body]) {
    if (style.preset === EDITOR_THEME_DEFAULT) element.removeAttribute(EDITOR_THEME_ATTR)
    else element.setAttribute(EDITOR_THEME_ATTR, style.preset)
  }
  paintThemeTokens(root, style, darkEditorTheme(body))
}

let builtins: readonly EditorThemeEntry[] | undefined
export function resolveEditorTheme(value: unknown, entries: readonly EditorThemeEntry[]): EditorThemeEntry {
  builtins ??= builtinEditorThemes()
  return entries.find(entry => entry.themeRef === value) ??
    builtins.find(entry => entry.themeRef === value) ?? builtins[0]!
}

export function applyEditorThemeToDocument(value: unknown, doc: Document = document, entries: readonly EditorThemeEntry[] = []): EditorThemeId {
  const theme = resolveEditorTheme(value, entries)
  paintEditorTheme(doc.documentElement, doc.body, theme.style)
  return theme.themeRef
}

/** 设置页样张与两种编辑视图取同一组值。首档/空值不声明属性，保留原有继承链。 */
export function typographyStyles(values: SettingsPayload) {
  const settings = sanitizeStoredSettings(TYPOGRAPHY_SETTINGS, values)
  const styles: Record<string, string> = {}
  for (const def of TYPOGRAPHY_SETTINGS) {
    const value = settings[def.key]
    if (value === def.default || def.type === 'string' && 'enum' in def) continue
    styles[def.key] = String(value) + (def.type === 'number' && def.unit === 'px' ? 'px' : '')
  }
  return {
    scales: Object.fromEntries(FONT_SCALE_SETTINGS.map(({ role, key }) => [role, styles[key] ?? ''])),
    family: styles['appearance.font.family'] ?? '',
    heading: styles['appearance.font.headingFamily'] ?? '',
    code: styles['appearance.font.codeFamily'] ?? '',
    size: styles['appearance.font.size'] ?? '',
    height: styles['appearance.spacing.lineHeight'] ?? '',
    tracking: styles['appearance.spacing.letterSpacing'] ?? '',
    primary: styles['appearance.colors.primary'] ?? '',
    secondary: styles['appearance.colors.secondary'] ?? '',
  }
}

/** 只写私有值与开关，层叠由 main.css 负责，不生成含用户输入的 CSS 规则。 */
export function applyTypography(values: SettingsPayload, root = document.documentElement): boolean {
  const styles = typographyStyles(values)
  let changed = false
  const apply = (name: string, group: string, value: string) => {
    const variable = '--_vsidian-type-' + name
    const attr = 'data-vsidian-type-' + name
    const priority = values['appearance.' + group + '.priority'] === 'fallback' ? 'fallback' : 'override'
    if (!value) {
      if (!root.hasAttribute(attr)) return
      root.removeAttribute(attr)
      root.style.removeProperty(variable)
    } else {
      if (root.getAttribute(attr) === priority && root.style.getPropertyValue(variable) === value) return
      root.style.setProperty(variable, value)
      root.setAttribute(attr, priority)
    }
    changed = true
  }
  for (const name of ['family', 'heading', 'code', 'size'] as const) apply(name, 'font', styles[name])
  for (const [role, value] of Object.entries(styles.scales)) apply('scale-' + role.toLowerCase(), 'font', value)
  for (const name of ['height', 'tracking'] as const) apply(name, 'spacing', styles[name])
  for (const name of ['primary', 'secondary'] as const) apply(name, 'colors', styles[name])
  return changed
}
