// 内置编辑器视觉主题 DOM 根属性同步辅助（编辑器 webview 与设置页 webview 共用）：
// 同步读写 html 与 body 上的 data-vsidian-editor-theme 属性，保持两处入口单源一致。
import {
  EDITOR_THEME_ATTR,
  EDITOR_THEME_DEFAULT,
  normalizeEditorTheme,
  type EditorThemeId,
} from '../shared/editorThemes'

/** 从当前文档根/body 播种已应用的内置主题（首帧由宿主 HTML 注入） */
export function readEditorThemeFromDocument(doc: Document = document): EditorThemeId {
  return normalizeEditorTheme(
    doc.body?.getAttribute(EDITOR_THEME_ATTR) ?? doc.documentElement?.getAttribute(EDITOR_THEME_ATTR),
  )
}

/** 将内置主题热应用到 html 与 body；default 移除属性恢复宿主原生变量 */
export function applyEditorThemeToDocument(value: unknown, doc: Document = document): EditorThemeId {
  const theme = normalizeEditorTheme(value)
  if (theme === EDITOR_THEME_DEFAULT) {
    doc.documentElement?.removeAttribute(EDITOR_THEME_ATTR)
    doc.body?.removeAttribute(EDITOR_THEME_ATTR)
  } else {
    doc.documentElement?.setAttribute(EDITOR_THEME_ATTR, theme)
    doc.body?.setAttribute(EDITOR_THEME_ATTR, theme)
  }
  return theme
}
