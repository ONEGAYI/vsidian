// 离屏预渲染只借主视图的样式语境，不加入它的 DOM 查询或运行时服务。
import { buildSrcsetValue, needsDocumentBaseResolution, parseSrcsetCandidates } from '../shared/htmlResource'
import { graphicBlocksPending, releaseGraphicBlocks, renderGraphicBlockInto } from './graphicRenderers'
import { mountCalloutIcons } from './calloutIconMount'
import { subscribeHtmlResource } from './htmlResourceHub'
import { applyPercentWidthOnImageLoad, IMAGE_CLASS_NAMES, IMAGE_SIZE_PCT_DATASET_KEY, normalizeImgSrc } from './imageResource'

function mountPreviewImages(root: HTMLElement): { pending(): boolean; dispose(): void } {
  let pending = 0
  const release: Array<() => void> = []
  const resolve = (raw: string, apply: (url: string | null) => void): void => {
    if (!needsDocumentBaseResolution(raw)) {
      apply(raw)
      return
    }
    pending++
    let first = true
    release.push(subscribeHtmlResource(normalizeImgSrc(raw), result => {
      if (first) { first = false; pending-- }
      apply(result.ok ? result.url : null)
    }))
  }

  for (const el of root.querySelectorAll('img[srcset], picture > source[srcset]')) {
    const candidates = parseSrcsetCandidates(el.getAttribute('srcset')!)
    if (!candidates.some(candidate => needsDocumentBaseResolution(candidate.url))) continue
    el.removeAttribute('srcset')
    const urls: Array<string | null | undefined> = Array.from({ length: candidates.length })
    candidates.forEach((candidate, i) => resolve(candidate.url, url => {
      urls[i] = url
      if (urls.includes(undefined)) return
      const srcset = buildSrcsetValue(candidates.flatMap((c, n) => urls[n] ? [{ ...c, url: urls[n]! }] : []))
      if (srcset) el.setAttribute('srcset', srcset)
      else el.removeAttribute('srcset')
    }))
  }
  for (const img of root.querySelectorAll('img')) {
    img.loading = 'eager'
    img.classList.add(IMAGE_CLASS_NAMES.image)
    applyPercentWidthOnImageLoad(img, Number(img.dataset[IMAGE_SIZE_PCT_DATASET_KEY]))
    const raw = img.getAttribute('src')
    if (raw === null || !needsDocumentBaseResolution(raw)) continue
    img.removeAttribute('src')
    resolve(raw, url => {
      if (url) img.src = url
      else img.removeAttribute('src')
    })
  }
  return {
    pending: () => pending > 0,
    dispose: () => { for (const unsubscribe of release) unsubscribe() },
  }
}

function mirrorReaderAncestors(reader: HTMLElement, content: HTMLElement): HTMLElement {
  const owner = reader.ownerDocument
  // 真实的 html/body 标签与祖先关系：保留 body.vscode-* #app 和片段的
  // 层级选择器，不改写样式文本。浅拷贝不引入任何主视图节点。
  for (let parent = reader.parentElement; parent; parent = parent.parentElement) {
    const mirror = parent.cloneNode(false) as HTMLElement
    mirror.append(content)
    content = mirror
  }
  // :root 仍指实际文档根；补齐那里解析出的主题变量。
  const rootStyle = getComputedStyle(owner.documentElement)
  for (let i = 0; i < rootStyle.length; i++) {
    const property = rootStyle.item(i)
    if (property.startsWith('--')) content.style.setProperty(property, rootStyle.getPropertyValue(property))
  }
  return content
}

export function mountMinimapStage(
  reader: HTMLElement, shell: HTMLElement, width: number, mode: 'live' | 'reading',
): { pending(): boolean; dispose(): void } {
  const owner = reader.ownerDocument
  const host = owner.createElement('div')
  host.dataset['vsidianMinimapStage'] = ''
  host.inert = true
  host.style.cssText = 'position:fixed;left:-100000px;top:0;pointer-events:none;width:' + width + 'px'
  const privateHost = owner.createElement('div')
  host.attachShadow({ mode: 'open' }).append(privateHost)
  // CSS 定位器（Playwright 等）会穿透开放 shadow。业务选择器不能看到只用于绘制的镜像。
  const shadow = privateHost.attachShadow({ mode: 'closed' })
  const loadingStyles = new Set<HTMLLinkElement>()
  for (const source of owner.querySelectorAll('style, link[rel~="stylesheet"]')) {
    if (!(source instanceof HTMLStyleElement || source instanceof HTMLLinkElement) || source.sheet?.disabled) continue
    const clone = source.cloneNode(true) as HTMLStyleElement | HTMLLinkElement
    clone.nonce = source.nonce
    if (clone instanceof HTMLLinkElement) {
      if (clone.disabled) continue
      const settled = () => loadingStyles.delete(clone)
      loadingStyles.add(clone)
      clone.addEventListener('load', settled, { once: true })
      clone.addEventListener('error', settled, { once: true })
    } else if (!clone.textContent && source.sheet?.cssRules.length) {
      // 样式也可能经 insertRule 装配（没有可克隆的文本节点）。
      clone.textContent = Array.from(source.sheet.cssRules, rule => rule.cssText).join('\n')
    }
    shadow.append(clone)
  }
  if (owner.adoptedStyleSheets?.length) shadow.adoptedStyleSheets = owner.adoptedStyleSheets
  shell.style.cssText = 'flex:none;overflow:visible;height:auto;margin:0;padding:0;display:flow-root;width:' + width + 'px'
  shadow.append(mirrorReaderAncestors(reader, shell))

  const images = mountPreviewImages(shell)
  owner.body.append(host)
  let mounted = false
  return {
    pending: () => {
      if (loadingStyles.size) return true
      if (!mounted) {
        mounted = true
        mountCalloutIcons(shell)
        renderGraphicBlockInto(shell, undefined, mode)
      }
      return images.pending() || graphicBlocksPending(shell)
    },
    dispose: () => {
      try {
        releaseGraphicBlocks(shell)
      } finally {
        images.dispose()
        host.remove()
      }
    },
  }
}
