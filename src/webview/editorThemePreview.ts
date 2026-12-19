// 设置页仅在预览时加载此 ESM 入口；复用生产 Reading 切块、渲染和离屏净化。
import { splitReadingBlocks } from './readingBlocks'
import { createReadingContainer, createReadingSnapshotElement } from './readingView'
import { installLocale, type MessageBundle } from '../shared/i18n'

export function renderThemePreview(markdown: string, lang: string, bundle: MessageBundle): HTMLElement {
  installLocale(lang, bundle)
  const reading = createReadingContainer()
  reading.inert = true
  const text = markdown.replace(/\r\n?/g, '\n')
  for (const block of splitReadingBlocks(text)) {
    if (block.kind === 'html') continue
    // 在惰性模板里去掉原生交互和资源，不能只靠 inert 或等待插入后再过滤。
    const template = document.createElement('template')
    template.innerHTML = block.html
    for (const node of template.content.querySelectorAll('img,iframe,video,audio,object,embed,source,svg,style,link,script,form,meta,base')) node.remove()
    for (const node of template.content.querySelectorAll('*')) {
      for (const key of ['src', 'srcset', 'style', 'autofocus', 'poster', 'background']) node.removeAttribute(key)
    }
    reading.append(createReadingSnapshotElement({ ...block, html: template.innerHTML }, text))
  }
  reading.style.overflow = 'visible'
  reading.style.paddingBottom = '12px'
  return reading
}
