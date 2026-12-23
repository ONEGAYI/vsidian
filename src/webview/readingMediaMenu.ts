import { MATH_CLASS_NAMES } from '../shared/math'
import { GRAPHIC_LANG_ATTR, MERMAID_CODE_ATTR, MERMAID_STATE_ATTR } from '../shared/mermaid'
import { WIKILINK_CLASS_NAMES } from '../shared/wikilink'
import type { ActionSet, MenuAction, ReadingMenuInput } from './contextActions'
import { diagramCopyCapabilities } from './diagramExport'
import { effectiveGraphicSvgExport } from './graphicRenderers'
import { exportReadingImage, openImagePopup } from './imagePopup'
import { isDirectImageSrc } from './imageResource'

type GraphicOutput = 'graphicPopup' | 'graphicCopyImage' | 'graphicCopySvg' | 'graphicExportSvg' | 'graphicExportPng'

function markdownLink(label: string, href: string): string {
  const url = /[\s()]/.test(href) ? '<' + href.replaceAll('>', '%3E') + '>' : href
  return '[' + label.replace(/[\\[\]]/g, '\\$&') + '](' + url + ')'
}

async function copyPixels(image: HTMLImageElement): Promise<void> {
  const canvas = document.createElement('canvas')
  canvas.width = image.naturalWidth
  canvas.height = image.naturalHeight
  const ctx = canvas.getContext('2d')
  if (!ctx || !canvas.width || !canvas.height) throw new Error('Image unavailable')
  ctx.drawImage(image, 0, 0)
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'))
  if (!blob) throw new Error('PNG encoding failed')
  await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
}

export function readingMediaActions(
  { target, services: { copy } }: ReadingMenuInput,
  graphic: (op: GraphicOutput, language: string, code: string, pos: number) => void,
  failed: () => void,
): ActionSet | null {
  // 内嵌 SVG 的链接不是 Markdown 链接；先认渲染器的外层容器。
  const diagram = target.closest('[' + MERMAID_CODE_ATTR + ']')
  if (diagram) {
    const code = diagram.getAttribute(MERMAID_CODE_ATTR)!
    const language = diagram.getAttribute(GRAPHIC_LANG_ATTR)?.trim() || 'mermaid'
    const pos = Number(diagram.closest('[data-vsidian-src-start]')?.getAttribute('data-vsidian-src-start') ?? 0)
    const output = (command: GraphicOutput, iconKey: string): MenuAction => ({
      command, labelKey: `contextMenu.${command}`, iconKey, run: () => graphic(command, language, code, pos),
    })
    const source: MenuAction = { command: 'graphicCopySource', iconKey: 'codeBlock',
      labelKey: 'contextMenu.graphicCopySource', run: () => copy(code) }
    if (diagram.getAttribute(MERMAID_STATE_ATTR) !== 'rendered' || !effectiveGraphicSvgExport(language, 'reading')) {
      return { hit: diagram, primary: source }
    }
    const can = diagramCopyCapabilities()
    const copies = [source]
    if (can.image) copies.unshift(output('graphicCopyImage', 'copy'))
    if (can.svg) copies.push(output('graphicCopySvg', 'codeBlock'))
    return { hit: diagram, primary: copies.shift(), more: copies, groups: [[
      output('graphicPopup', 'popupPreview'),
      { command: 'graphicExport', labelKey: 'contextMenu.graphicExport', iconKey: 'exportSvg',
        children: [output('graphicExportSvg', 'exportSvg'), output('graphicExportPng', 'exportPng')] },
    ]] }
  }
  const link = target.closest<HTMLAnchorElement>('a[href]')
  if (link) {
    const href = link.getAttribute('href')!
    const label = link.textContent ?? ''
    const wiki = link.classList.contains(WIKILINK_CLASS_NAMES.wikilink)
    const markdown = wiki ? '[[' + href + (label && label !== href ? '|' + label : '') + ']]' : markdownLink(label, href)
    return { hit: link, primary: { command: 'openLink', labelKey: 'contextMenu.openLink',
      iconKey: 'externalLink', run: () => link.click() }, more: [
      { command: 'copyLinkAddress', labelKey: 'contextMenu.copyLinkAddress', iconKey: 'link', run: () => copy(href) },
      { command: 'copyLinkText', labelKey: 'contextMenu.copyLinkText', iconKey: 'copy', run: () => copy(label) },
      { command: 'copyLinkMarkdown', labelKey: 'contextMenu.copyLinkMarkdown', iconKey: 'codeBlock', run: () => copy(markdown) },
    ] }
  }
  const image = target.closest<HTMLImageElement>('img[data-vsidian-img-src]')
  const src = image?.dataset.vsidianImgSrc
  if (image && src) {
    const copies: MenuAction[] = [
      { command: 'copyImageAddress', labelKey: 'contextMenu.copyImageAddress', iconKey: 'link', run: () => copy(src) },
      { command: 'copyImageMarkdown', labelKey: 'contextMenu.copyImageMarkdown', iconKey: 'codeBlock',
        run: () => copy('!' + markdownLink(image.alt, src)) },
    ]
    if (diagramCopyCapabilities().image && image.naturalWidth && !isDirectImageSrc(src)) {
      copies.unshift({ command: 'copyImage', labelKey: 'contextMenu.graphicCopyImage', iconKey: 'copy',
        run: () => { void copyPixels(image).catch(failed) } })
    }
    const tools: MenuAction[] = [{ command: 'imagePopup', labelKey: 'contextMenu.graphicPopup', iconKey: 'popupPreview',
      run: () => openImagePopup(src, image.alt) }]
    if (!isDirectImageSrc(src)) tools.push({ command: 'saveImage', labelKey: 'graphic.popupExportImage',
      iconKey: 'exportPng', run: () => exportReadingImage(src) })
    return { hit: image, primary: copies.shift(), more: copies, groups: [tools] }
  }
  const math = target.closest('.' + MATH_CLASS_NAMES.math + ', .' + MATH_CLASS_NAMES.mathError)
  if (!math) return null
  const error = math.classList.contains(MATH_CLASS_NAMES.mathError)
  const fence = math.classList.contains(MATH_CLASS_NAMES.mathBlock) || (error && math.tagName === 'P') ? '$$' : '$'
  const tex = error ? math.textContent?.slice(fence.length, -fence.length) : math.querySelector('annotation')?.textContent
  if (!tex) return null
  return { hit: math, primary: { command: 'copyLatex', labelKey: 'contextMenu.copyLatex', iconKey: 'inlineMath',
    run: () => copy(tex) }, more: [
    { command: 'copyFormulaMarkdown', labelKey: 'contextMenu.copyFormulaMarkdown', iconKey: 'copy',
      run: () => copy(fence + tex + fence) },
  ] }
}
