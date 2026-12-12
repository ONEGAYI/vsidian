// 内置编辑器视觉主题单一事实源（两端共享，零 vscode/DOM 依赖）：
// - 与图表/代码块渲染主题（appearance.theme / shared/addonThemes.ts）解耦：
//   本模块只管编辑器整体配色、排版、侧栏/浮窗/地图/Callout/表格/代码块与
//   默认 Mermaid 联动，不干涉附加组件渲染提供者的注册、选择或公开 API 门禁。
// - 明暗极性始终跟随当前 VS Code 生效主题（body.vscode-light / vscode-dark）：
//   refraction 在浅色态呈现暖纸（Ember Paper），深色态呈现暗金（Dark Folio）。
import type { MessageKey } from './locales/en'

/** 合法内置编辑器主题 ID（按设置页呈现顺序） */
export const EDITOR_THEME_IDS = ['default', 'refraction'] as const

export type EditorThemeId = (typeof EDITOR_THEME_IDS)[number]

/** 默认值：跟随 VS Code 颜色主题，不做内置覆写 */
export const EDITOR_THEME_DEFAULT: EditorThemeId = 'default'

/** 编辑器 webview 与 PDF 导出页挂载的根属性名（缺省或移除即 default） */
export const EDITOR_THEME_ATTR = 'data-vsidian-editor-theme'

export interface BuiltinEditorThemeSpec {
  readonly id: EditorThemeId
  readonly titleKey: MessageKey
  readonly descriptionKey: MessageKey
}

/** 内置编辑器主题清单（设置页「外观 → 编辑器主题」单选列表事实源） */
export const BUILTIN_EDITOR_THEMES: readonly BuiltinEditorThemeSpec[] = [
  {
    id: 'default',
    titleKey: 'setting.editorTheme.default',
    descriptionKey: 'setting.editorTheme.defaultDesc',
  },
  {
    id: 'refraction',
    titleKey: 'setting.editorTheme.refraction',
    descriptionKey: 'setting.editorTheme.refractionDesc',
  },
]

export function isEditorThemeId(value: unknown): value is EditorThemeId {
  return typeof value === 'string' && (EDITOR_THEME_IDS as readonly string[]).includes(value)
}

/** 未知或非法值安全回退默认（跟随 VS Code） */
export function normalizeEditorTheme(value: unknown): EditorThemeId {
  return isEditorThemeId(value) ? value : EDITOR_THEME_DEFAULT
}

/** 宿主首帧 HTML 属性片段（编辑器 / 设置页 / PDF 导出页共用单一事实源） */
export function editorThemeHtmlAttr(value: unknown): string {
  const theme = normalizeEditorTheme(value)
  return theme === EDITOR_THEME_DEFAULT ? '' : ` ${EDITOR_THEME_ATTR}="${theme}"`
}
