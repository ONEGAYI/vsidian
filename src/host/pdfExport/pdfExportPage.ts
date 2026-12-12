// PDF 导出页骨架装配（T02/#622）：固定输入 payload → 导出页 HTML。
//
// 正文 DOM 不在此装配（宿主侧零 markdown 渲染——T01 的宿主侧 markdown-it
// 简化装配退役；完整 Reading 管线在导出页内跑，见 src/webview/
// pdfExportAssembly.ts）。本模块只装配：
// - 主题与样式：阅读样式快照的 CSS 变量注入（快照缺失时 VSCode 官方默认
//   主题基础值兜底——被真实快照覆盖）、body 主题类、阅读正文字体；
// - 纸张适配：@page（options 同源换算）+ 打印分页友好规则；
// - 片段链：payload.snippets 文本（@page 剥离——T01 防线对片段统一执行）；
// - 装配输入与产物地址：nonce 内联 payload（</script> 防断）+ 产物 script/
//   style 引用 + mermaid 资源 URI。
//
// CSP：script-src self + nonce（payload 内联）；style-src self + inline
//（docStyle 产物为 head 内联 <style>）；img-src 本服务（同源）+ data: +
//  https:（远端直连图源）+ file:（fileLinkOf 的真实本机链接目标是 <a>，
//  img 的 file: 不放——正文图片一律经 /res）；font-src self + https:
//  （片段/文档样式可能引远程字体）；connect-src self；frame/media 禁。

import { randomUUID } from 'node:crypto'
import { cssAtPageRuleOf, type PdfExportOptions } from '../../shared/pdfExportOptions'
import { buildLocaleIslandHtml } from '../../shared/locales/island'
import { LOCALE_MESSAGES } from '../../shared/locales'
import { editorThemeHtmlAttr, normalizeEditorTheme } from '../../shared/editorThemes'
import type { PdfExportPagePayload } from '../../shared/pdfExportPayload'
import { stripAtPageRules } from './pdfExportHtml'

/** 主题基础兜底（VSCode 默认亮/暗主题的公开基础值；快照注入在后覆盖） */
const BASE_VARS_LIGHT: Record<string, string> = {
  '--vscode-editor-background': '#ffffff',
  '--vscode-editor-foreground': '#3b3b3b',
  '--vscode-sideBar-background': '#f3f3f3',
  '--vscode-focusBorder': '#0090f1',
}
const BASE_VARS_DARK: Record<string, string> = {
  '--vscode-editor-background': '#1e1e1e',
  '--vscode-editor-foreground': '#cccccc',
  '--vscode-sideBar-background': '#181818',
  '--vscode-focusBorder': '#0078d4',
}

function cssVarBlockOf(vars: Record<string, string>): string {
  return Object.entries(vars)
    .filter(([name, value]) => name.startsWith('--') && typeof value === 'string' && value !== '')
    .map(([name, value]) => `${name}: ${value.replaceAll(';', '\\3b ')};`)
    .join('\n')
}

export interface PdfExportPageAssemblyInput {
  payload: PdfExportPagePayload
  options: PdfExportOptions
  /** 共享 KaTeX 运行时地址（同源绝对路径，如 /<token>/katex.min.js，先于导出页模块加载） */
  katexSrc?: string
  /** 产物脚本地址（同源绝对路径，如 /<token>/pdfExportPage.js，ESM 模块） */
  scriptSrc: string
  /** 基础阅读与公式样式表地址（同源 main.css；先于导出增量样式加载，与编辑器共用产物） */
  baseStyleHref?: string
  /** 导出增量样式地址（同源绝对路径，如 /<token>/pdfExportPage.css） */
  styleHref: string
}

/** 打印分页友好与导出限定观感（pdfExportPage.css 承载阅读样式复用；此处
 *  仅放骨架级：body 重置、背景、纸张内排版宽、链接可辨识） */
function printAdaptCss(options: PdfExportOptions): string {
  // 纸张内排版宽：@page 边距内铺满（0 = 铺满零干预语义与 #174 一致——
  // 屏幕可读行宽是屏幕布局概念，不照搬到纸张）
  void options
  return `
html, body { margin: 0; padding: 0; }
body {
  background: var(--vscode-editor-background, #ffffff);
  color: var(--vscode-editor-foreground, #1f2328);
}
#app {
  font-family: var(--vsidian-pdf-reading-font, inherit);
}
a { color: inherit; }
h1, h2, h3, h4, h5, h6 { break-after: avoid-page; }
table, pre, figure { break-inside: avoid-page; }
img { max-width: 100%; }
`
}

export function buildPdfExportPageHtml(input: PdfExportPageAssemblyInput): string {
  const { payload, options } = input
  const nonce = randomUUID()
  // 主题开关（theme=light/dark）在此生效：这是把样式快照变成页面变量的
  // **唯一入口**，预览页与最终导出都经它——强制亮/暗时 body 主题类与
  // 基础变量都按目标切换，同时丢弃快照里来自当前编辑器主题的 --vscode-*
  // 值（否则强制亮色仍会带着暗色背景变量）。follow 保持既有跟随语义。
  const forcedTheme = options.theme === 'follow' ? undefined : options.theme
  const dark = forcedTheme === undefined ? payload.style.dark : forcedTheme === 'dark'
  const editorTheme = normalizeEditorTheme(payload.style.editorTheme)
  const editorThemeAttr = editorThemeHtmlAttr(editorTheme)
  const styleVars = forcedTheme === undefined
    ? payload.style.vars
    : Object.fromEntries(
      Object.entries(payload.style.vars).filter(([name]) =>
        !name.startsWith('--vscode-') && !(editorTheme !== 'default' && /^--h[1-6]-color$/.test(name))),
    )
  const varsBlock = [
    cssVarBlockOf(dark ? BASE_VARS_DARK : BASE_VARS_LIGHT),
    cssVarBlockOf(styleVars),
    payload.style.reading.fontFamily !== undefined
      ? `--vsidian-pdf-reading-font: ${payload.style.reading.fontFamily.replaceAll(';', '\\3b ')};`
      : '',
  ].filter((block) => block !== '').join('\n')
  const readingFont = [
    payload.style.reading.fontFamily !== undefined ? `font-family: ${payload.style.reading.fontFamily.replaceAll(';', '\\3b ')};` : '',
    payload.style.reading.fontSize !== undefined ? `font-size: ${payload.style.reading.fontSize};` : '',
    payload.style.reading.lineHeight !== undefined ? `line-height: ${payload.style.reading.lineHeight};` : '',
  ].filter((line) => line !== '').join('')
  const snippetCss = payload.snippets
    .map((snippet) => `/* snippet: ${snippet.name} */\n${stripAtPageRules(snippet.css)}`)
    .join('\n')
  // payload JSON 的 < 转义：防 </script> 提前闭合（标准防断裂手段）
  const payloadJson = JSON.stringify(payload).replace(/</g, '\\u003c')
  const csp = [
    "default-src 'none'",
    `script-src 'self' 'nonce-${nonce}'`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: https: blob:",
    "font-src 'self' data: https:",
    "connect-src 'self'",
  ].join('; ')
  const bodyClass = dark ? 'vscode-dark' : 'vscode-light'
  return `<!DOCTYPE html>
<html lang="${payload.locale}"${editorThemeAttr}>
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<title>${escapeHtmlText(mainDocNameOf(payload))}</title>
${input.baseStyleHref !== undefined ? `<link href="${input.baseStyleHref}" rel="stylesheet">\n` : ''}<link href="${input.styleHref}" rel="stylesheet">
<style>
:root {
${varsBlock}
}
</style>
<style>
${cssAtPageRuleOf(options)}
${printAdaptCss(options)}
</style>
${snippetCss !== '' ? `<style>\n${snippetCss}\n</style>` : ''}
</head>
<body class="${bodyClass}"${editorThemeAttr}>
<div id="app" style="${readingFont}"></div>
${buildLocaleIslandHtml(payload.locale, LOCALE_MESSAGES[payload.locale])}
<script nonce="${nonce}">window.__vsidianPdfExportInput = ${payloadJson};</script>
${input.katexSrc !== undefined ? `<script nonce="${nonce}" src="${input.katexSrc}"></script>\n` : ''}<script type="module" nonce="${nonce}" src="${input.scriptSrc}"></script>
</body>
</html>
`
}

function mainDocNameOf(payload: PdfExportPagePayload): string {
  return payload.docs[0]?.docName ?? 'document'
}

function escapeHtmlText(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}
