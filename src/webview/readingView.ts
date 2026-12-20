// 阅读视图 DOM 构建（工单 #8：markdown-it 渲染的块级 DOM）：
// 从块模型（splitReadingBlocks 产出的 html）构建带源位置锚点的块级元素，
// 供 #7 按需挂载（以块为单位）与 #9 任务勾选（marker 区间）消费。
//
// 结构契约（稳定样式入口 ADR-0004 + 源锚点）：
// <div class="vsidian-view-reading" data-vsidian-mode="reading">
//   <div class="vsidian-reading-block vsidian-reading-heading-1"
//        data-vsidian-src-start="0" data-vsidian-src-end="5"><h1>…</h1></div>
//   <div class="vsidian-reading-block vsidian-reading-paragraph" …><p>…</p></div>
//   <div class="vsidian-reading-block vsidian-reading-list" …>
//     <ul><li data-vsidian-src-start…><input …>…</li></ul>
//   </div>
// </div>
//
// - data-vsidian-src-start/end：LF 全文 UTF-16 offset（协议 SerChange 同构）；
//   li 与 checkbox 另有自身锚点（#9 勾选写回经此构造精确替换）
// - 块内容来自 markdown-it 渲染（html:false）+ DOM 纵深净化 + 任务项转换
//   （checkbox 启用，#9 点击/键盘切换走 syncController 的出站链路）
// - 类名映射 Obsidian 同款选择器，见 docs/design/obsidian-selector-map.md
import { nativeHtmlSourceAttr, nativeHtmlTextPrefix, restoreFootnoteTooltips, splitReadingBlocks, type ReadingBlock } from './readingBlocks'
import { bindReadingCodeContext } from './readingCodeCard'
import { readingBlockKey } from './readingViewport'
import { applyObsidianDomAlias } from '../shared/obsidianAlias'
import { convertTaskItems, sanitizeReadingDom } from './readingMarkdown'
import { htmlBlockRenderHtml } from './htmlSanitize'
import type { ImageResourceManager } from './imageResource'
import { isOwnedLinkIconNode } from './linkIcons'

/** 稳定类名常量：一期 CSS 契约入口（ADR-0004），风格沿 `vsidian-` 前缀 */
export const READING_CLASS_NAMES = {
  view: 'vsidian-view-reading',
  block: 'vsidian-reading-block',
  heading: (lv: number) => `vsidian-reading-heading-${lv}`,
  paragraph: 'vsidian-reading-paragraph',
  list: 'vsidian-reading-list',
  blockquote: 'vsidian-reading-blockquote',
  codeBlock: 'vsidian-reading-code-block',
  hr: 'vsidian-reading-hr',
  frontmatter: 'vsidian-reading-frontmatter',
  listItem: 'vsidian-reading-list-item',
  task: 'vsidian-reading-task',
  taskCheckbox: 'vsidian-reading-task-checkbox',
  /** #12 表格块（内含 markdown-it 渲染的真实 table/thead/tbody 标签） */
  tableBlock: 'vsidian-reading-table',
  /** #59 公式块（行首 $$ 独立成块；内含 KaTeX display 渲染） */
  mathBlock: 'vsidian-reading-math',
  /** #60 Mermaid 围栏块（内含挂载后渲染的 .vsidian-mermaid 容器） */
  mermaidBlock: 'vsidian-reading-mermaid',
  /** #222 嵌入块（独占行；主文档挂载时内含嵌入卡片，嵌入内容/浮层内为
   *  占位引用行） */
  embedBlock: 'vsidian-reading-embed',
  /** #567（T02）块级原生 HTML 块（内含净化后的原生语义 DOM，不加生产
   *  Markdown 块类——Q4=B 口径，样式契约 reading-html-block 条目） */
  html: 'vsidian-reading-html',
  /** #246 混排嵌入宿主修饰类（叠加在 embedBlock 上：块内占位提升产生
   *  的流内卡片宿主——列表/引用容器内跟随缩进与列宽） */
  embedMixed: 'vsidian-reading-embed-mixed',
  /** #7 视口占位 spacer（屏外块的高度占位，非内容节点） */
  spacer: 'vsidian-reading-spacer',
  spacerTop: 'vsidian-reading-spacer-top',
  spacerBottom: 'vsidian-reading-spacer-bottom',
  /** #14 查找当前匹配所在块的高亮（块级；面板关闭即清除） */
  findHit: 'vsidian-reading-find-hit',
  /** #163 验收反馈：跳转目标高亮（块级；用户任意操作后清除）——与 live
   *  行级高亮同类名（跨视图同口径，颜色经 --vsidian-anchor-flash-background） */
  anchorFlash: 'vsidian-anchor-flash',
  /** #419 阅读态标题折叠：可折叠标题块（箭头宿主标记，标题元素为定位
   *  上下文；块 hover 驱动箭头显现） */
  foldTarget: 'vsidian-reading-fold-target',
  /** #419 折叠态标题块修饰类（箭头常显 + 省略号占位在场） */
  foldCollapsed: 'vsidian-reading-fold-collapsed',
  /** #419 标题内折叠箭头按钮（悬停显现/折叠态常显；点击翻转折叠） */
  foldArrow: 'vsidian-reading-fold-arrow',
  /** #419 折叠态标题行尾省略号占位按钮（点击展开） */
  foldEllipsis: 'vsidian-reading-fold-ellipsis',
} as const

/** 创建阅读视图容器（稳定类名 + 模式标记；初始由调用方控制显隐） */
export function createReadingContainer(): HTMLElement {
  const el = document.createElement('div')
  // #132 别名桥：容器同时挂 Obsidian 阅读容器名（.markdown-preview-view），
  // 其后代标签选择器（p/h1/strong/table 等）随之天然命中
  el.className = applyObsidianDomAlias(READING_CLASS_NAMES.view)
  el.dataset['vsidianMode'] = 'reading'
  return el
}

function blockClassNames(block: ReadingBlock): string[] {
  const names: string[] = [READING_CLASS_NAMES.block]
  switch (block.kind) {
    case 'heading':
      names.push(READING_CLASS_NAMES.heading(block.level ?? 1))
      break
    case 'paragraph':
      names.push(READING_CLASS_NAMES.paragraph)
      break
    case 'list':
      names.push(READING_CLASS_NAMES.list)
      break
    case 'blockquote':
      names.push(READING_CLASS_NAMES.blockquote)
      break
    case 'code-block':
      names.push(READING_CLASS_NAMES.codeBlock)
      break
    case 'hr':
      names.push(READING_CLASS_NAMES.hr)
      break
    case 'frontmatter':
      // #132 别名桥：frontmatter 块同时挂 Obsidian 阅读容器名
      names.push(applyObsidianDomAlias(READING_CLASS_NAMES.frontmatter))
      break
    case 'table':
      names.push(READING_CLASS_NAMES.tableBlock)
      break
    case 'math':
      names.push(READING_CLASS_NAMES.mathBlock)
      break
    case 'mermaid':
      names.push(READING_CLASS_NAMES.mermaidBlock)
      break
    case 'embed':
      names.push(READING_CLASS_NAMES.embedBlock)
      break
    case 'html':
      names.push(READING_CLASS_NAMES.html)
      break
  }
  return names
}

/**
 * 创建单个阅读块元素（结构契约：稳定类名 + data-vsidian-src-start/end 锚点；
 * 内部 HTML 为 markdown-it 产物，进 DOM 前净化并转换任务项）。
 * #7 全量渲染与按需挂载共用此构建器，保证两种路径的块结构逐字节一致。
 * #567（T02）起 html 块渲染根挂 data-vsidian-doc-scope 标记（T01 探针
 * b2 隔离路线的基座——值 = 文档身份）；#569（T04）铺开到**全部内容块根**
 * （Markdown 块同挂——b2「逐块标记」纪律：嵌入卡是内容流中的兄弟块而
 * 非后代，标记只挂文档自有内容根才能兑现排除语义；系统 chrome——卡壳/
 * 工具栏/gutter——不挂）。
 */
type MountMarkdownChildren = (host: HTMLElement, blocks: readonly ReadingBlock[], owner: HTMLElement) => void
const nativeDetailsStarts = new WeakMap<HTMLDetailsElement, number>()
const nativeMarkdownBlocks = new WeakSet<Element>()

export function nativeDetailsStart(details: HTMLDetailsElement): number | undefined {
  return nativeDetailsStarts.get(details)
}

export function markNativeMarkdownBlock(block: HTMLElement): void {
  nativeMarkdownBlocks.add(block)
}

export function belongsToNativeMarkdownBlock(el: HTMLElement): boolean {
  const block = el.closest(`.${READING_CLASS_NAMES.block}`)
  return block !== null && nativeMarkdownBlocks.has(block)
}

/** Consume private render-time markers without wrapping or changing the author's DOM. */
export function applyNativeHtmlFolds(root: HTMLElement, body: NonNullable<ReadingBlock['htmlBody']>, slots: HTMLElement[]): void {
  const attr = nativeHtmlSourceAttr(body.marker)
  const hidden = body.hiddenStarts
  const toRemove: Element[] = []
  const keep = new Set<Element>()
  const keepParents = (item: Node): void => {
    for (let parent = item.parentElement; parent && parent !== root && !keep.has(parent); parent = parent.parentElement) {
      keep.add(parent)
    }
  }
  for (const node of root.querySelectorAll(`[${attr}]`)) {
    const pos = Number(node.getAttribute(attr))
    node.removeAttribute(attr)
    if (node instanceof HTMLDetailsElement) nativeDetailsStarts.set(node, pos)
    if (hidden?.has(pos)) toRemove.push(node)
    else if (hidden?.size) keepParents(node)
  }
  // A text anchor is temporary text, not a wrapping element; normal HTML parsing
  // and native child selectors see exactly the same element structure.
  const prefix = nativeHtmlTextPrefix(body.marker)
  const pattern = new RegExp(`${prefix}(\\d+)\uE001`, 'g')
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
    if (!node.data.includes(prefix)) continue
    let prior = 0
    let omit = false
    let rendered = ''
    for (const token of node.data.matchAll(pattern)) {
      if (!omit) rendered += node.data.slice(prior, token.index)
      prior = token.index + token[0].length
      omit = hidden?.has(Number(token[1])) === true
    }
    if (!omit) rendered += node.data.slice(prior)
    node.data = rendered
    if (hidden?.size && rendered.trim() !== '') keepParents(node)
  }
  if (toRemove.length === 0) return
  for (let i = 0; i < slots.length; i++) {
    if (!hidden!.has(body.blocks[i]!.start)) keepParents(slots[i]!)
  }
  // A wrapper may start inside the folded section and also hold the next heading.
  // Keep that wrapper, but still remove its hidden native children.
  for (const node of toRemove) if (!keep.has(node)) node.remove()
}

export function createReadingBlockElement(
  block: ReadingBlock, text: string, docScope?: string, mountChildren?: MountMarkdownChildren,
  snapshot = false,
): HTMLElement {
  const el = document.createElement('div')
  el.className = blockClassNames(block).join(' ')
  if (block.htmlAlign !== undefined) el.setAttribute('align', block.htmlAlign)
  el.dataset['vsidianSrcStart'] = String(block.start)
  el.dataset['vsidianSrcEnd'] = String(block.end)
  if (block.footnotePage) el.dataset.vsidianFootnoteKey = String(readingBlockKey(block))
  if (docScope !== undefined) {
    el.dataset['vsidianDocScope'] = docScope
  }
  populateReadingBlockContent(el, block, text, mountChildren, snapshot)
  bindReadingCodeContext(el, text, block.codeContext)
  if (block.kind === 'list') {
    convertTaskItems(el, text)
  }
  if (block.kind === 'embed' && block.embedInner !== undefined) {
    // #222 嵌入 inner 原文随块元素携带（挂载适配层出站读取的单一来源，
    // 与块模型同源不重复解析）
    el.dataset['vsidianEmbedInner'] = block.embedInner
  }
  return el
}

/** 原生 HTML 外壳先净化，再填入系统已经解析的 Markdown，避免把源文
 * 属性和内部源锚点混进同一次净化。Live 配对 widget 同样复用这条路径。 */
export function populateReadingBlockContent(
  el: HTMLElement, block: ReadingBlock, text: string, mountChildren?: MountMarkdownChildren,
  snapshot = false,
): void {
  const setMarkup = (html: string): void => {
    if (snapshot) {
      // inert 与 Shadow DOM 只隔离交互和选择器，不会阻止 iframe 导航或媒体装载。
      // 在惰性模板内过滤后再移入正文所属 document，连脱树解析也不申请媒体资源。
      const template = el.ownerDocument.createElement('template')
      template.innerHTML = html
      for (const media of template.content.querySelectorAll('iframe, audio, video, object, embed')) media.remove()
      el.replaceChildren(template.content)
    } else {
      el.innerHTML = html
    }
    sanitizeReadingDom(el)
  }
  setMarkup(block.html)
  restoreFootnoteTooltips(el, block)
  if (block.htmlBody) {
    const { marker, blocks, hiddenStarts } = block.htmlBody
    const slots = [...el.querySelectorAll<HTMLElement>(`span[id^="${marker}"]`)]
    if (slots.length !== blocks.length || slots.some((slot, i) => slot.id !== marker + i)) {
      // 浏览器修复不成型 HTML 时可能挪动或丢弃挂载点；保留原生呈现，
      // 不把失去挂载点的 Markdown 送到折叠容器外。
      setMarkup(htmlBlockRenderHtml(text.slice(block.start, block.end)))
      return
    }
    applyNativeHtmlFolds(el, block.htmlBody, slots)
    for (let i = 0; i < blocks.length; i++) {
      const slot = slots[i]!
      if (!el.contains(slot)) continue
      if (mountChildren) {
        let end = i + 1
        while (slots[end] && directlyFollowingSlot(slots[end - 1]!, slots[end]!)) end++
        const host = document.createElement('div')
        slot.replaceWith(host)
        for (let j = i + 1; j < end; j++) slots[j]!.remove()
        mountChildren(host, blocks.slice(i, end), el)
        i = end - 1
        continue
      }
      if (hiddenStarts?.has(blocks[i]!.start)) {
        slot.remove()
        continue
      }
      const child = createReadingBlockElement(blocks[i]!, text, undefined, undefined, snapshot)
      // 保留子块的公开样式类；阅读视口只把直属元素计作挂载单元。
      retainNativeBodyEmbedPlaceholder(child)
      slot.replaceWith(child)
    }
  }
}

/** 原生容器属于本篇 docScope。占位不跨文档挂载，避免 CSS 作用域泄漏。 */
export function retainNativeBodyEmbedPlaceholder(child: HTMLElement): void {
  child.removeAttribute('data-vsidian-embed-inner')
  for (const embed of child.querySelectorAll('[data-vsidian-embed-inner]')) {
    embed.removeAttribute('data-vsidian-embed-inner')
  }
}

/** 离屏位图只借阅读块的净化视觉 DOM，从不启动原生媒体。 */
export function createReadingSnapshotElement(block: ReadingBlock, text: string, docScope?: string): HTMLElement {
  return createReadingBlockElement(block, text, docScope, undefined, true)
}

function directlyFollowingSlot(previous: HTMLElement, following: HTMLElement): boolean {
  let next = previous.nextSibling
  while (next?.nodeType === Node.TEXT_NODE && next.textContent?.trim() === '') next = next.nextSibling
  return next === following
}

/**
 * 全量渲染阅读块：清空容器后按块切分重建。
 * 返回渲染块数。#7 起此函数是无布局环境（jsdom/隐藏容器）的回退路径，
 * 也是虚拟化路径的对拍基线；真实布局可用时由 readingVirtualView 按需挂载。
 */
export function renderReadingBlocks(
  container: HTMLElement,
  text: string,
): number {
  container.textContent = ''
  const blocks = splitReadingBlocks(text)
  for (const block of blocks) {
    container.appendChild(createReadingBlockElement(block, text))
  }
  return blocks.length
}

/**
 * 阅读图片预备（#10）：markdown-it 渲染出的 <img> 剥离原生 src（相对路径
 * 在 webview origin 下不可解析，必须经宿主通道），原始地址转入
 * data-vsidian-img-src 并绑定资源管理器（块挂载即装载；卸载由 detachWithin
 * 释放）。alt 保留（加载前占位与无障碍语义）。
 *
 * owns（可选）：同一容器内嵌套了其他文档根（PDF 导出的嵌入展开）时限定
 * 归属——不属于本根的槽位不剥离不绑定，交给拥有它的根处理；缺省全部。
 */
export function prepareReadingImages(
  root: HTMLElement,
  images: ImageResourceManager,
  owns?: (el: Element) => boolean,
): void {
  for (const img of Array.from(root.querySelectorAll('img'))) {
    if (owns !== undefined && !owns(img)) {
      continue
    }
    // 链接前置图标 img（运行时登记身份，data URI）不是正文图片资源，不剥 src/不接管管理器
    if (isOwnedLinkIconNode(img)) {
      continue
    }
    const raw = img.getAttribute('src') ?? ''
    img.removeAttribute('src')
    images.attach(img, raw)
  }
}

/**
 * 当前阅读锚点：视口内首个可见块的源 start。
 * 判定：首个"块顶到达视口顶"或"块底越过视口顶"的块。
 * 布局不可用（jsdom/初始未排版，offsetTop 全 0）时首块自然命中——
 * 保守但仍是源码位置锚点，不是滚动百分比。
 */
export function findReadingAnchor(container: HTMLElement): number | null {
  const blocks = Array.from(
    container.querySelectorAll<HTMLElement>(`:scope > .${READING_CLASS_NAMES.block}[data-vsidian-src-start]`),
  )
  if (blocks.length === 0) {
    return null
  }
  const scrollTop = container.scrollTop
  for (const el of blocks) {
    if (el.offsetTop >= scrollTop || el.offsetTop + el.offsetHeight > scrollTop) {
      return Number(el.dataset['vsidianSrcStart'])
    }
  }
  return Number(blocks[blocks.length - 1]!.dataset['vsidianSrcStart'])
}

/**
 * 源 offset → 锚点：包含（或前邻）该 offset 的块 start；列表块内按 li
 * 子锚点归位到项级（与虚拟化路径的 anchorStartFor 同语义）。
 * 供 live→reading 切换时把光标 offset 映射为块身份。
 */
export function readingAnchorStartFor(container: HTMLElement, offset: number): number | null {
  const blocks = Array.from(
    container.querySelectorAll<HTMLElement>(`:scope > .${READING_CLASS_NAMES.block}[data-vsidian-src-start]`),
  )
  if (blocks.length === 0) {
    return null
  }
  let last: HTMLElement = blocks[0]!
  for (const el of blocks) {
    const start = Number(el.dataset['vsidianSrcStart'])
    const end = Number(el.dataset['vsidianSrcEnd'])
    if (offset < end) {
      if (start > offset) {
        return Number(last.dataset['vsidianSrcStart'])
      }
      return listItemAnchorFor(el, offset) ?? start
    }
    last = el
  }
  return listItemAnchorFor(last, offset) ?? Number(last.dataset['vsidianSrcStart'])
}

/** 块内 li 子锚点：≤ offset 的最大 li start（无 li 返回 null） */
function listItemAnchorFor(block: HTMLElement, offset: number): number | null {
  const selector = block.classList.contains(READING_CLASS_NAMES.html)
    ? `:is(li, .${READING_CLASS_NAMES.block})[data-vsidian-src-start]`
    : 'li[data-vsidian-src-start]'
  const items = block.querySelectorAll<HTMLElement>(selector)
  let prev: number | null = null
  for (const li of Array.from(items)) {
    const start = Number(li.dataset['vsidianSrcStart'])
    if (start <= offset) {
      prev = start
    } else {
      break
    }
  }
  return prev
}

/** 按源 offset 滚动到对应锚点块（先经 readingAnchorStartFor 映射） */
export function scrollReadingToOffset(container: HTMLElement, offset: number): void {
  const start = readingAnchorStartFor(container, offset)
  if (start !== null) {
    scrollReadingToSrcStart(container, start)
  }
}

/** 按源 start 滚动到对应块（锚点失效时不动作，不抛错） */
export function scrollReadingToSrcStart(container: HTMLElement, srcStart: number): void {
  const el = readingAnchorElement(container, srcStart)
  if (el) {
    container.scrollTop = el.offsetTop
  }
}

/** 导航到原生折叠容器的子锚点时先展开其祖先，再消费真实布局。 */
export function readingAnchorElement(container: HTMLElement, srcStart: number): HTMLElement | null {
  const el = container.querySelector<HTMLElement>(
    `:is(.${READING_CLASS_NAMES.block}, li)[data-vsidian-src-start="${srcStart}"]`,
  )
  if (el) revealReadingDetails(el, container)
  return el
}

export function revealReadingDetails(el: HTMLElement, container: HTMLElement): void {
  for (let details: HTMLDetailsElement | null | undefined = el.closest('details'); details && container.contains(details);
    details = details.parentElement?.closest('details')) {
    details.open = true
  }
}
