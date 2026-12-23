import { escapeHtml } from '../shared/frontmatterTable'
import type { ReadingBlock } from './readingBlocks'
import { NESTED_FENCE_START_ATTR } from './readingMarkdown'
import { readingBlockKey } from './readingViewport'
import { isOwnedLinkIconNode } from './linkIcons'
import { applyNativeHtmlFolds, nativeDetailsStart } from './readingView'
import type { DomCaret } from './virtualSelection'

interface Boundary { srcStart: number; offset: number }
export interface ReadingVisibility {
  callouts?: ReadonlySet<number>
  foldedCodes?: ReadonlySet<number>
  /** 主阅读卡片总开关（默认 true）；用于对齐嵌套围栏在屏/离屏的尾换行口径。 */
  codeCard?: boolean
  hidden?: (block: ReadingBlock) => boolean
  details?: ReadonlyMap<number, boolean>
}

const semantic = new Set('p h1 h2 h3 h4 h5 h6 strong em b i s del u mark sup sub a code pre blockquote ol ul li table thead tbody tfoot tr td th'.split(' '))
const skip = 'script,style,iframe,object,embed,button,input,textarea,select,svg,[hidden],.vsidian-code-card-header,.vsidian-code-card-folded > pre,.callout-icon,.vsidian-reading-spacer'

function shouldSkipElement(el: Element): boolean {
  return el.matches(skip) || isOwnedLinkIconNode(el)
}

function atomic(el: Element): string | undefined {
  const ref = el.getAttribute('data-vsidian-embed-inner')
  if (ref !== null) return '![[' + ref + ']]'
  if (el.localName === 'img') return el.getAttribute('alt') || '\uFFFC'
  if (el.classList.contains('vsidian-math')) return el.querySelector('annotation')?.textContent ?? '\uFFFC'
  if (el.hasAttribute('data-vsidian-mermaid-code')) return '[' + (el.getAttribute('data-vsidian-graphic-lang') || 'mermaid') + ']'
  if (el.localName === 'br') return '\n'
  return undefined
}

function wrap(el: Element, inside: string): string {
  const tag = el.localName
  if (!inside || !semantic.has(tag)) return inside
  let attrs = ''
  if (tag === 'a') {
    // 绝不把卡片、内部属性、事件、样式或活动 URL 透传给粘贴目标。
    const href = el.getAttribute('href')?.trim() ?? ''
    if (!href || (/^[^/?#]*:/.test(href) && !/^(https?|mailto|tel):/i.test(href))) return inside
    attrs = ' href="' + escapeHtml(href) + '"'
  }
  if (tag === 'ol' && /^\d+$/.test(el.getAttribute('start') ?? '')) attrs = ' start="' + el.getAttribute('start') + '"'
  return '<' + tag + attrs + '>' + inside + '</' + tag + '>'
}

/**
 * 同一遍历定义三种操作的 UTF-16 边界：读真实 DOM、重投影和裁剪惰性渲染片段。
 * 不依赖 textContent 的 UI 混排顺序，也不从源文搜索显示字符。分隔符属于
 * 相邻行/格之间，故裁剪第一格时不会带上前一格或多一列。
 */
function scan(root: HTMLElement, request: {
  read?: DomCaret; locate?: number; from?: number; to?: number; itemOnly?: boolean; contentsOnly?: boolean
}) {
  const { read, locate, from = 0, to = Infinity } = request
  const copying = request.from !== undefined
  let cursor = 0
  let offset: number | null = null
  let caret: DomCaret | undefined
  let last: DomCaret | undefined
  let text = ''

  function emit(value: string, node?: Node, trim = 0): string {
    const start = cursor
    cursor += value.length
    if (node && locate !== undefined && !caret) {
      if (node.nodeType === Node.TEXT_NODE) {
        last = { node, offset: value.length + trim }
        if (locate <= cursor) caret = { node, offset: Math.max(0, locate - start) + trim }
      } else if (node === root) {
        last = { node, offset: node.childNodes.length }
        if (locate <= cursor) caret = locate <= start ? { node, offset: 0 } : last
      } else if (node.parentNode) {
        const index = Array.prototype.indexOf.call(node.parentNode.childNodes, node)
        last = { node: node.parentNode, offset: index + 1 }
        if (locate <= cursor) caret = { node: node.parentNode, offset: index + Number(locate > start) }
      }
    }
    if (!copying || start >= to || cursor <= from) return ''
    const slice = value.slice(Math.max(0, from - start), to - start)
    text += slice
    return escapeHtml(slice)
  }

  function visit(node: Node): string {
    if (caret || offset !== null || cursor >= to) return ''
    if (node.nodeType === Node.TEXT_NODE) {
      let raw = node.nodeValue ?? ''
      const parent = node.parentElement!
      if (request.itemOnly && parent === root) {
        // 紧凑列表由 Markdown 渲染器在子列表前后插入排版 LF。
        if (node.nextSibling instanceof Element && node.nextSibling.matches('ul,ol')) raw = raw.replace(/\n$/, '')
        if (node.previousSibling instanceof Element && node.previousSibling.matches('ul,ol')) raw = raw.replace(/^\n/, '')
      }
      // markdown-it 结构标签之间的排版换行不属于正文。<br> 后也有一个排版 LF。
      if (/^\s*\n\s*$/.test(raw) && !parent.closest('pre') && !parent.matches('p,li,td,th')) return ''
      const trim = node.previousSibling?.nodeName === 'BR' && raw.startsWith('\n') ? 1 : 0
      if (read?.node === node) offset = cursor + Math.max(0, read.offset - trim)
      return emit(raw.slice(trim), node, trim)
    }
    if (!(node instanceof Element)) return ''
    const el = node
    if (shouldSkipElement(el)) return ''
    const atom = atomic(el)
    if (atom !== undefined) {
      if (read && el.contains(read.node)) offset = cursor + (read.offset ? atom.length : 0)
      const html = emit(atom, el)
      return html && el.localName === 'br' ? '<br>' : html
    }
    const collapsed = el.classList.contains('is-collapsed')
    const closed = el.localName === 'details' && !el.hasAttribute('open')
    let inside = ''
    let index = 0
    let previous: Element | undefined
    for (const child of el.childNodes) {
      if (read?.node === el && read.offset === index) offset = cursor
      if (offset !== null || caret || cursor >= to) break
      index++
      if (closed && child.nodeName !== 'SUMMARY') continue
      if (child instanceof Element) {
        if (shouldSkipElement(child)) continue
        if (request.itemOnly && el === root && child.matches('ol,ul')) continue
        if (collapsed && child.classList.contains('callout-content')) continue
        if (previous) {
          if (child.matches('th,td') && previous.matches('th,td')) emit('\t')
          else if (child.matches('li,tr,tbody,tfoot,p,ul,ol,blockquote,.callout-content,.vsidian-reading-code-line')) emit('\n')
        }
        previous = child
      }
      inside += visit(child)
    }
    if (read?.node === el && read.offset === index && offset === null) offset = cursor
    if (!copying) return ''
    return request.contentsOnly && el === root ? inside : wrap(el, inside)
  }

  const html = visit(root)
  return { offset, caret: caret ?? last ?? { node: root, offset: 0 }, text, html }
}

export function readingOffset(root: HTMLElement, read: DomCaret): number | null {
  return scan(root, { read }).offset
}

/** 右键独立块沿用选区的富文本白名单；紧凑列表项不把子列表混入当前项。 */
export function serializeReadingElement(root: HTMLElement, contentsOnly = false): { text: string; html: string } {
  const itemOnly = root.localName === 'li' && !contentsOnly
  const { text, html } = scan(root, { from: 0, itemOnly, contentsOnly })
  const list = root.parentElement
  return { text, html: itemOnly && list ? wrap(list, html) : html }
}

export function readingCaret(root: HTMLElement, locate: number): DomCaret {
  return scan(root, { locate }).caret
}

/** 使用模板的惰性 ownerDocument；从不连接页面，不调用挂载、渲染或资源管理器。 */
function fragment(doc: Document, block: ReadingBlock, visibility: ReadingVisibility): HTMLElement {
  const el = doc.createElement('div')
  el.innerHTML = block.html
  if (block.embedInner !== undefined) el.dataset.vsidianEmbedInner = block.embedInner
  if (block.htmlBody) {
    const body = block.htmlBody
    const slots = [...el.querySelectorAll<HTMLElement>('span[id^="' + body.marker + '"]')]
    if (slots.length === body.blocks.length) {
      applyNativeHtmlFolds(el, body, slots)
      for (const details of el.querySelectorAll('details')) {
        const key = nativeDetailsStart(details)
        const open = key !== undefined ? visibility.details?.get(key) : undefined
        if (open !== undefined) details.open = open
      }
      slots.forEach((slot, i) => {
        const child = body.blocks[i]
        if (body.hiddenStarts?.has(child.start) || visibility.hidden?.(child)) slot.remove()
        else slot.replaceWith(fragment(doc, child, visibility))
      })
    }
  }
  if (block.kind === 'list') {
    for (const item of el.querySelectorAll('li')) {
      const text = item.firstElementChild?.localName === 'p' ? item.firstElementChild.firstChild : item.firstChild
      if (text?.nodeType === Node.TEXT_NODE) text.nodeValue = text.nodeValue!.replace(/^\[[ xX]\] /, '')
    }
  }
  if (visibility.callouts?.size) {
    for (const callout of el.querySelectorAll<HTMLElement>('.callout[data-vsidian-src-start]')) {
      if (visibility.callouts.has(Number(callout.dataset.vsidianSrcStart))) callout.classList.add('is-collapsed')
    }
  }
  const cardOn = visibility.codeCard !== false
  for (const code of el.querySelectorAll<HTMLElement>(`pre > code[${NESTED_FENCE_START_ATTR}]`)) {
    const start = Number(code.getAttribute(NESTED_FENCE_START_ATTR))
    if (visibility.foldedCodes?.has(start)) {
      if (code.parentElement) code.parentElement.hidden = true
      continue
    }
    if (cardOn && code.textContent?.endsWith('\n')) {
      // 在屏嵌套代码卡与顶层代码卡一致剥除 markdown-it 的尾 LF，离屏同步剥除以保持端点偏移零错位
      code.textContent = code.textContent.slice(0, -1)
    }
  }
  return el
}

export function serializeReadingSelection(
  blocks: readonly ReadingBlock[], from: Boundary, to: Boundary, visibility: ReadingVisibility = {},
): { text: string; html: string } {
  const doc = document.createElement('template').content.ownerDocument
  const plain: string[] = [], rich: string[] = []
  let previous: ReadingBlock | undefined
  for (const block of blocks) {
    const key = readingBlockKey(block)
    if (key < from.srcStart) continue
    if (key > to.srcStart) break
    if (visibility.hidden?.(block)) continue
    const start = key === from.srcStart ? from.offset : 0
    const end = key === to.srcStart ? to.offset : Infinity
    const el = fragment(doc, block, visibility)
    if (block.kind === 'code-block') {
      // 与卡片增强同样去掉渲染器尾 LF。片间 LF 恰好补一次，不输出分片标题或按钮。
      const raw = el.querySelector('pre > code')?.textContent ?? ''
      // 非尾片本身没有额外尾 LF，末行恰为空行也必须保留。仅闭围栏的片不补 LF。
      if (!raw && block.codeContext?.last) continue
      const full = block.codeContext && !block.codeContext.last ? raw : raw.replace(/\n$/, '')
      // 选区终点恰停在代码块开头（offset=0）或起于非空代码块末尾时，不额外输出空代码块。
      if (start >= end || (full.length > 0 && start >= full.length)) continue
      const code = full.slice(start, end)
      if (block.codeContext && previous?.codeContext?.fence === block.codeContext.fence) {
        plain.push('\n', code)
        rich.push('\n', escapeHtml(code))
        previous = block
        continue
      }
      if (previous?.kind === 'code-block') rich.push('</code></pre>')
      if (previous) plain.push('\n\n')
      plain.push(code)
      rich.push('<pre><code>', escapeHtml(code))
    } else {
      const part = scan(el, { from: start, to: end })
      if (!part.text) continue
      if (previous?.kind === 'code-block') rich.push('</code></pre>')
      if (previous) plain.push('\n\n')
      plain.push(part.text)
      rich.push(part.html)
    }
    previous = block
  }
  if (previous?.kind === 'code-block') rich.push('</code></pre>')
  return { text: plain.join(''), html: rich.join('') }
}
