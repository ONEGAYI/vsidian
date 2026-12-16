/** HTML 文本转义（& < > " 四字符；webview 侧阅读渲染的共享实现——
 *  覆盖文本内容位与双引号属性位，单引号不需实体化。进 DOM 前还有净化层
 *  纵深防御） */
export function escapeHtml(s: string): string {
  return s
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}
