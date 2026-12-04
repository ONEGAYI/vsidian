// #743 源码淡显：开关 facet、隐身片段判定与淡显副本元素（规格 html-rendering
// 「后续票落档」的「源码淡显」节）。开关是设置 editor.htmlFadedSource，经本模块的
// liveHtmlFadedSource facet 进入编辑器状态——块级（liveHtml）与行内（liveInlineHtml）
// 装饰、实例层（liveInstance 的 Compartment 热重配）共用，判定与副本只依赖本模块。
// - 隐身 = 渲染后没有任何可见输出：没有非空白的可渲染文字，且没有自带形状的
//   元素。文字不计的子树（script/style/template/title/head/noscript）与行内隐藏
//   的元素（hidden 属性、display:none、visibility:hidden）不计入。
// - 按源码形态判定（2026-12-03 访谈 Q13 选 A）：靠类名在本篇 <style> 或 CSS
//   片段里隐藏的内容按有内容处理，不淡显；空元素自带边框或底色时副本照常显示。
// - 配对容器另看 Markdown 窗格源文：任一窗格含非空白字符即不隐身。
import { Facet, type EditorState, type Extension } from '@codemirror/state'

/** 淡显副本类名（样式契约 content 域 html-faded-source 条目同源） */
export const HTML_FADED_SOURCE_CLASS = 'vsidian-html-faded-source'

// ---- 开关 facet（设置 editor.htmlFadedSource 经实例层 Compartment 热重配） ----

/** 缺省关：与此前一致（隐身片段整行不可见）。取最后一个提供者的值——全部 Live
 *  实例由各自 applySettings 装配同一开关值 */
const liveHtmlFadedSourceFacet = Facet.define<boolean, boolean>({
  combine: (values) => values[values.length - 1] ?? false,
})

/** 源码淡显开关装配（liveInstance 的 htmlFadedSourceCompartment） */
export function liveHtmlFadedSource(on: boolean): Extension {
  return liveHtmlFadedSourceFacet.of(on)
}

/** 源码淡显开关读取面（块级与行内装饰构建、widget 淡显副本判定消费） */
export function liveHtmlFadedSourceOf(state: EditorState): boolean {
  return state.facet(liveHtmlFadedSourceFacet)
}

/** 自带形状的元素：在场即有可见输出 */
const SHAPE_TAGS: ReadonlySet<string> = new Set([
  'img', 'picture', 'svg', 'math', 'hr', 'iframe', 'video', 'audio', 'canvas', 'embed', 'object',
  'input', 'button', 'select', 'textarea', 'meter', 'progress',
])

/** 文字不计的子树（其文字内容不渲染） */
const TEXT_EXEMPT_TAGS: ReadonlySet<string> = new Set(['script', 'style', 'template', 'title', 'head', 'noscript'])

/** CSSOM 只解析元素的行内声明，不读文档样式或布局。 */
function elementIsHidden(element: Element): boolean {
  if (element.hasAttribute('hidden')) return true
  const style = (element as Element & Partial<ElementCSSInlineStyle>).style
  return style?.display === 'none' || style?.visibility === 'hidden'
}

function isHiddenInput(element: Element): boolean {
  return element.localName === 'input' && (element.getAttribute('type') ?? '').toLowerCase() === 'hidden'
}

/** 子树整体不计（文字不计、行内隐藏、hidden input、被排除的窗格） */
function subtreeSkipped(element: Element, exclude: readonly Element[]): boolean {
  return exclude.includes(element) || TEXT_EXEMPT_TAGS.has(element.localName) ||
    elementIsHidden(element) || isHiddenInput(element)
}

function scanIsInvisible(element: Element, exclude: readonly Element[]): boolean {
  for (const child of element.childNodes) {
    if (child.nodeType === 3) {
      if (/\S/.test((child as Text).data)) return false // 非空白可渲染文字
      continue
    }
    if (child.nodeType !== 1) continue // 注释等不计
    const childElement = child as Element
    if (subtreeSkipped(childElement, exclude)) continue
    if (SHAPE_TAGS.has(childElement.localName)) return false // 自带形状
    if (!scanIsInvisible(childElement, exclude)) return false
  }
  return true
}

/**
 * 净化产物 DOM（片段内容根）是否隐身。exclude 为不计入的子树——配对容器内的
 * Markdown 窗格由调用方另行判定。
 */
export function htmlFragmentIsInvisible(root: Element, exclude: readonly Element[] = []): boolean {
  if (subtreeSkipped(root, exclude)) return true
  return scanIsInvisible(root, exclude)
}

/**
 * 配对容器是否隐身：任一 Markdown 窗格源文含非空白字符即不隐身；窗格全空白
 * 时看外壳（排除窗格子树）是否隐身。
 */
export function pairedContainerIsInvisible(
  content: Element,
  source: string,
  blocks: readonly { start: number; end: number }[],
  exclude: readonly Element[] = [],
): boolean {
  for (const block of blocks) {
    if (/\S/.test(source.slice(block.start, block.end))) return false
  }
  return htmlFragmentIsInvisible(content, exclude)
}

const fadedCopies = new WeakSet<Element>()

/** 只认本模块创建的副本，笔记里的同名样式类不获得编辑行为。 */
export function isFadedSourceCopy(target: Element): boolean {
  const candidate = target.closest(`.${HTML_FADED_SOURCE_CLASS}`)
  return candidate !== null && fadedCopies.has(candidate)
}

/** 只更新内容根的后继副本。保留内容根，也保留块级副本在按钮组之前的样式契约。 */
export function syncFadedSource(content: HTMLElement, source: string | null): void {
  const next = content.nextElementSibling
  if (next !== null && fadedCopies.has(next)) {
    if (source === null) next.remove()
    else next.textContent = source
  } else if (source !== null) {
    const copy = content.ownerDocument.createElement('code')
    copy.className = HTML_FADED_SOURCE_CLASS
    copy.textContent = source
    fadedCopies.add(copy)
    content.after(copy)
  }
}
