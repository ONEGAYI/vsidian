// 命令注册和设置页只需图标白名单，不应经菜单的正文判定引入 Markdown 解析器。
/** 图标 key 表：40 枚菜单接线 key + 3 枚备用记账 key。#441 已补齐
 *  表格簇 10 枚与图形簇 3 枚的明暗资产及 CSS 接线；KEYS 另服务快速
 *  操作条/查找面板等非菜单消费方，两表保持包含关系。未接线的备用
 *  key 沿 data-icon 透明遮罩留空降级。 */
export const CONTEXT_MENU_ICON_KEYS = [
  // 复用现有快速操作图标资产
  'link', 'bold', 'italic', 'strikethrough', 'highlight', 'inlineCode', 'inlineMath',
  'clearInline', 'bulletList', 'orderedList', 'taskList', 'quote', 'table',
  'horizontalRule', 'codeBlock', 'blockMath',
  // 需 AI 新生成（接线）
  'externalLink', 'textFormat', 'paragraphStyle', 'insertPlus', 'normalText',
  'cut', 'copy', 'paste', 'pastePlain', 'selectAll', 'comment',
  // #438 图形专属簇新登记（资产生成与 CSS 接线归图标票 #441——渲染层
  // 无规则时留空降级，资产后补即生效）
  'popupPreview', 'exportSvg', 'exportPng',
  // media 备用，脚注与 Callout 已接线
  'media', 'footnote', 'callout',
  // #437 表格专属簇（资产归 #441 后补；渲染层无规则时留空降级）
  'insertRowAbove', 'insertRowBelow', 'insertColumnLeft', 'insertColumnRight',
  'deleteRow', 'deleteColumn', 'deleteTable', 'selectRow', 'selectColumn', 'removeQuote',
] as const
