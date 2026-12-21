// 阅读视图代码块卡片（工单 #84，规格 docs/specs/code-block-card.md）：
// 挂载钩子内把朴素 `<pre><code class="language-x">` 增强为与 Live 相同的
// 卡片契约——头部横带（徽标 + 语言标签 + 折叠 + 复制）、tok-* 语法着色
// （与 Live 共用 codeHighlight 引擎与色板）。与阅读虚拟化协同：块卸载随
// DOM 丢弃，重挂载从 data 属性的源码原文重新增强（幂等）。
//
// 形态矩阵（与设置开关对齐）：
// - card + highlight：卡片 + token 着色
// - card 仅：卡片（不着色）
// - highlight 仅：朴素 pre/code 内直接注入 token span（无卡片结构）
// - 两者皆关：不触碰（朴素 markdown-it 产物）
// 卡内行号 2026-10 起阅读侧不再发射（codeblock.lineNumbers 仅 Live 生效，
// 与引用内容先例统一——行号/悬挂缩进/sticky 列一并退场）。
// 折叠（card 开启时）：块级类切换隐藏 pre（视图态由调用方持有集合）。
import { resolveCodeLanguage, type ResolvedCodeLanguage } from '../shared/codeLangs'
import { EMPTY_CODE_HIGHLIGHTING, HIGHLIGHT_CACHE_LIMIT, HIGHLIGHT_MAX_LINES, hasHighlightEngine, highlightCode, splitRangeAtLineBreaks, type CodeHighlighting, type CodeTokenRange } from './codeHighlight'
import { MARKDOWN_CODE_QUOTE_LINE } from './codeLanguages/markdown'
import { DIFF_PREFIXES_ATTR, NESTED_FENCE_END_ATTR, NESTED_FENCE_START_ATTR, NESTED_MARKDOWN_FENCE_ATTR } from './readingMarkdown'
import type { ReadingBlock, ReadingCodeFence } from './readingBlocks'
import {
  CODE_CARD_CLASS_NAMES,
  appendLanguageBadge,
  buildCopyButton,
  buildFoldButton,
  buildWrapButton,
} from './liveCodeCard'
import type { CodeCardConfig } from './liveCodeCard'

// DOM bindings are weak: unmounted chunks never keep their document alive.
// Only bounds are copied per chunk. Keep at most 64 complete fence bodies, shared
// across mounts, so later chunks neither parse in isolation nor copy full bodies.
const codeContexts = new WeakMap<HTMLElement, { text: string; slice: NonNullable<ReadingBlock['codeContext']> }>()
const fenceSources = new Map<ReadingCodeFence, string>()

/** Both main reading and Markdown references use createReadingBlockElement. */
export function bindReadingCodeContext(block: HTMLElement, text: string, slice: ReadingBlock['codeContext']): void {
  if (!slice) return
  codeContexts.set(block, { text, slice })
  // 挂载可以从任意片开始，不能按当前 DOM 的相邻节点判断围栏边界。
  if (slice.from !== slice.fence.from) {
    block.setAttribute('data-vsidian-code-prev-chunk', slice.last ? 'tail' : '')
  }
  block.toggleAttribute('data-vsidian-code-next-chunk', !slice.last)
}

function singleFenceHighlighting(codeEl: HTMLElement, language: ResolvedCodeLanguage, code: string): CodeHighlighting {
  return highlightCode(language, code, 0, codeEl.getAttribute(DIFF_PREFIXES_ATTR)?.split(','))
}

function readingCodeHighlighting(block: HTMLElement, codeEl: HTMLElement, language: ResolvedCodeLanguage, code: string): CodeHighlighting {
  const context = codeContexts.get(block)
  if (!context) return singleFenceHighlighting(codeEl, language, code)
  const { text, slice } = context
  const { fence } = slice
  // Check the complete fence before allocating its body, including later-first mounts.
  if (fence.totalLines > HIGHLIGHT_MAX_LINES) return EMPTY_CODE_HIGHLIGHTING
  let source = fenceSources.get(fence)
  if (source === undefined) source = text.slice(fence.from, fence.to)
  fenceSources.delete(fence)
  fenceSources.set(fence, source)
  while (fenceSources.size > HIGHLIGHT_CACHE_LIMIT) {
    fenceSources.delete(fenceSources.keys().next().value!)
  }
  const offset = slice.from - fence.from
  const end = offset + code.length
  const { tokens, quoteLineStarts, diffLines } = highlightCode(language, source, fence.openingIndent)
  return {
    tokens: tokens.filter((token) => token.to > offset && token.from < end)
      .map((token) => ({ from: Math.max(token.from, offset) - offset, to: Math.min(token.to, end) - offset, cls: token.cls })),
    quoteLineStarts: quoteLineStarts.filter((at) => at >= offset && at < end).map((at) => at - offset),
    diffLines: diffLines?.filter(line => line.from >= offset && line.from < end)
      .map(line => ({ from: line.from - offset, kind: line.kind })),
  }
}

/** 首次增强时记录源码原文与 info string（重增强从 data 属性取，避免读
 *  被 token span 改写后的 DOM） */
const CODE_SRC_ATTR = 'data-vsidian-code-src'
const CODE_INFO_ATTR = 'data-vsidian-code-info'
const NESTED_TRAIL_NL_ATTR = 'data-vsidian-nested-trail-nl'

/** 列表/引用内嵌套围栏的动态阅读卡片外壳标记（开启卡片时包壳，关闭时拆壳） */
export const NESTED_CODE_CARD_ATTR = 'data-vsidian-nested-code-card'

/** 阅读卡片块级类（选择器映射表登记：vsidian-reading-code-block 的卡片化外壳） */
export const READING_CODE_CARD_CLASS = 'vsidian-reading-code-card'
/** 阅读卡片收起态块级修饰（pre 隐藏；头部保留） */
export const READING_CODE_CARD_FOLDED_CLASS = 'vsidian-code-card-folded'
/** 阅读代码行（文本，卡片形态的行结构） */
export const READING_CODE_LINE_CLASS = 'vsidian-reading-code-line'
/** #191 阅读关闭折行的容器级状态类（挂在阅读容器上，仅关闭时添加；
 *  内部交互态类，不入公开样式契约——门控 pre 横向滚动） */
export const READING_CODE_NOWRAP_CLASS = 'vsidian-reading-nowrap'
const codeScrollDockClass = 'vsidian-reading-code-scroll-dock'

/** 只有同一个围栏的末片有底部槽，内部分片接缝不是块底。 */
export function readingCodeScrollDock(block: HTMLElement): HTMLElement | null {
  const fence = codeContexts.get(block)?.slice.fence
  for (let chunk: Element | null = block; chunk instanceof HTMLElement; chunk = chunk.nextElementSibling) {
    const slice = codeContexts.get(chunk)?.slice
    if (slice?.fence !== fence) break
    if (!slice || slice.last) return chunk.querySelector<HTMLElement>(`:scope > .${codeScrollDockClass}`)
  }
  return null
}

export interface ReadingCodeCardOptions {
  config: Pick<CodeCardConfig, 'card' | 'copyButton' | 'highlight'>
  folded: boolean
  onCopy: (code: string) => void
  onFoldToggle: () => void
  /** #191 当前折行态（默认 true 折行）；显式关闭时为围栏末尾留横条槽。
   *  pre 滚动仍由容器级 READING_CODE_NOWRAP_CLASS 承担。 */
  wrap?: boolean
  /** #191 折行开关回调（提供即装配折行钮；点击由调用方翻转全局状态并
   *  联动重建全文头部——按钮仅是入口，不持有状态） */
  onWrapToggle?: () => void
}

/** 块是否为可增强的围栏代码块（mermaid 走独立块类，天然不命中） */
export function isReadingCodeBlock(block: HTMLElement): boolean {
  return block.classList.contains('vsidian-reading-code-block') && block.querySelector('pre > code') !== null
}

/** 嵌套元素是否归属当前阅读块所在视图（不穿透进入嵌套的嵌入卡片或悬停浮层）。 */
export function ownedByReadingBlock(block: HTMLElement, target: HTMLElement): boolean {
  const reading = block.closest('.vsidian-view-reading')
  if (target.closest('.vsidian-view-reading') !== reading) return false
  return target.closest('.vsidian-embed-card, .vsidian-hover-popup') ===
    block.closest('.vsidian-embed-card, .vsidian-hover-popup')
}

function captureCodeSnapshot(codeEl: HTMLElement): void {
  if (codeEl.hasAttribute(CODE_SRC_ATTR)) return
  const raw = codeEl.textContent ?? ''
  if ((codeEl.hasAttribute(NESTED_FENCE_START_ATTR) || codeEl.hasAttribute(NESTED_MARKDOWN_FENCE_ATTR)) &&
      raw.endsWith('\n')) {
    codeEl.setAttribute(NESTED_TRAIL_NL_ATTR, '1')
  }
  // markdown-it 的 fence token.content 恒含一个尾随换行（CommonMark 语
  // 义）；剥掉以对齐 Live 侧 FenceSpan.code 的代码体口径（复制逐字节一致）
  codeEl.setAttribute(CODE_SRC_ATTR, raw.replace(/\n$/, ''))
  if (!codeEl.hasAttribute(CODE_INFO_ATTR)) {
    const match = /language-([\w#+.&-]+)/.exec(codeEl.className)
    codeEl.setAttribute(CODE_INFO_ATTR, match?.[1] ?? '')
  }
}

const paintedNestedFences = new WeakMap<HTMLElement, boolean>()

/**
 * 同步列表/引用等容器内嵌套围栏的卡片外壳：
 * - cardEnabled=true：将每个归属本块的 `pre > code[data-vsidian-nested-fence-start]`
 *   包裹在 `.vsidian-reading-code-block[data-vsidian-nested-code-card]` 中供卡片增强；
 * - cardEnabled=false：拆掉动态外壳，使 `<pre>` 还原为容器直接子元素（如 `li > pre`），
 *   并清除旧朴素着色标记以便随后按 highlight 开关就地重绘。
 */
export function syncNestedReadingCodeCardWrappers(
  block: HTMLElement,
  cardEnabled: boolean,
): { wrappers: HTMLElement[]; unwrapped: HTMLElement[] } {
  const wrappers: HTMLElement[] = []
  const unwrapped: HTMLElement[] = []
  if (cardEnabled) {
    for (const codeEl of block.querySelectorAll<HTMLElement>(`pre > code[${NESTED_FENCE_START_ATTR}]`)) {
      const pre = codeEl.parentElement
      if (!(pre instanceof HTMLPreElement) || !ownedByReadingBlock(block, pre)) continue
      captureCodeSnapshot(codeEl)
      paintedNestedFences.delete(codeEl)
      const parent = pre.parentElement
      if (parent instanceof HTMLElement && parent.hasAttribute(NESTED_CODE_CARD_ATTR)) {
        wrappers.push(parent)
        continue
      }
      const wrapper = block.ownerDocument.createElement('div')
      wrapper.className = 'vsidian-reading-code-block'
      wrapper.setAttribute(NESTED_CODE_CARD_ATTR, '')
      wrapper.dataset['vsidianSrcStart'] = codeEl.getAttribute(NESTED_FENCE_START_ATTR) ?? '-1'
      const end = codeEl.getAttribute(NESTED_FENCE_END_ATTR)
      if (end !== null) wrapper.dataset['vsidianSrcEnd'] = end
      pre.replaceWith(wrapper)
      wrapper.appendChild(pre)
      wrappers.push(wrapper)
    }
    return { wrappers, unwrapped }
  }
  for (const wrapper of [...block.querySelectorAll<HTMLElement>(`.vsidian-reading-code-block[${NESTED_CODE_CARD_ATTR}]`)]) {
    if (!ownedByReadingBlock(block, wrapper)) continue
    const pre = wrapper.querySelector<HTMLPreElement>(':scope > pre')
    const codeEl = pre?.querySelector<HTMLElement>(':scope > code')
    if (codeEl) paintedNestedFences.delete(codeEl)
    if (pre) wrapper.replaceWith(pre)
    unwrapped.push(wrapper)
  }
  return { wrappers, unwrapped }
}

/** 列表/引用内未包卡片的嵌套围栏朴素高亮（覆盖全部已注册语言与 Markdown 浅渲染，保留原始尾换行）。 */
export function refreshNestedPlainFences(block: HTMLElement, highlight: boolean): boolean {
  let changed = false
  const selector = `pre > code[${NESTED_FENCE_START_ATTR}], pre > code[${NESTED_MARKDOWN_FENCE_ATTR}]`
  for (const codeEl of block.querySelectorAll<HTMLElement>(selector)) {
    if (!ownedByReadingBlock(block, codeEl)) continue
    if (codeEl.closest(`.${READING_CODE_CARD_CLASS}`) !== null) continue
    if (paintedNestedFences.get(codeEl) === highlight) continue
    captureCodeSnapshot(codeEl)
    const code = codeEl.getAttribute(CODE_SRC_ATTR) ?? ''
    const info = codeEl.getAttribute(CODE_INFO_ATTR) ?? ''
    const trail = codeEl.getAttribute(NESTED_TRAIL_NL_ATTR) === '1'
    const lang = resolveCodeLanguage(info) ?? (codeEl.hasAttribute(NESTED_MARKDOWN_FENCE_ATTR) ? resolveCodeLanguage('markdown') : null)
    if (highlight && lang && hasHighlightEngine(lang.id)) {
      const highlighting = singleFenceHighlighting(codeEl, lang, code)
      rebuildPlainCode(codeEl, code, highlighting)
      if (trail) {
        const target = needsRows(highlighting) ? codeEl.lastElementChild : null
        ;(target ?? codeEl).append('\n')
      }
    } else {
      codeEl.textContent = trail ? `${code}\n` : code
    }
    paintedNestedFences.set(codeEl, highlight)
    changed = true
  }
  return changed
}

/**
 * 增强单个阅读代码块（幂等：重复调用先清旧结构再按当前配置重建）。
 * 纯 DOM 操作 + 回调，node/jsdom 单测直驱；不依赖 CM6。
 */
export function decorateReadingCodeCard(block: HTMLElement, opts: ReadingCodeCardOptions): void {
  const codeEl = block.querySelector<HTMLElement>('pre > code')
  if (!codeEl) {
    return
  }
  captureCodeSnapshot(codeEl)
  const code = codeEl.getAttribute(CODE_SRC_ATTR) ?? ''
  const info = codeEl.getAttribute(CODE_INFO_ATTR) ?? ''
  const lang = resolveCodeLanguage(info)
  const trimmed = info.trim()
  const label = lang?.displayName ?? (trimmed === '' ? 'Plain text' : trimmed)
  const highlighting = opts.config.highlight && lang && hasHighlightEngine(lang.id)
    ? readingCodeHighlighting(block, codeEl, lang, code)
    : EMPTY_CODE_HIGHLIGHTING

  // 清旧结构（重增强幂等）
  block.querySelector(`:scope > .${CODE_CARD_CLASS_NAMES.header}`)?.remove()
  block.querySelector(`:scope > .${codeScrollDockClass}`)?.remove()
  block.classList.remove(READING_CODE_CARD_CLASS, READING_CODE_CARD_FOLDED_CLASS)

  if (!opts.config.card) {
    rebuildPlainCode(codeEl, code, highlighting)
    return
  }

  // 卡片形态：头部 + 行结构（token；卡内行号已随 2026-10 阅读侧退场移除）
  block.classList.add(READING_CODE_CARD_CLASS)
  if (opts.wrap === false && !opts.folded && !block.hasAttribute('data-vsidian-code-next-chunk')) {
    const dock = block.ownerDocument.createElement('span')
    dock.className = codeScrollDockClass
    dock.setAttribute('aria-hidden', 'true')
    block.append(dock)
  }
  const chunk = block.getAttribute('data-vsidian-code-prev-chunk')
  const continuation = chunk !== null
  // 闭围栏恰好落在新片首行时，保留源锚点和卡片底边，但没有可操作的代码。
  if (continuation && code === '') {
    codeEl.textContent = ''
    return
  }
  if (opts.folded) {
    block.classList.add(READING_CODE_CARD_FOLDED_CLASS)
  }
  const header = document.createElement('div')
  header.className = CODE_CARD_CLASS_NAMES.header
  header.setAttribute('data-vsidian-code-lang', lang?.id ?? '')
  const labelEl = document.createElement('span')
  labelEl.className = CODE_CARD_CLASS_NAMES.headerLabel
  appendLanguageBadge(labelEl, lang?.id ?? null)
  labelEl.appendChild(document.createTextNode(label))
  const actions = document.createElement('span')
  actions.className = CODE_CARD_CLASS_NAMES.headerActions
  // #190 按钮区折叠钮固定最右（收起/展开位置恒定）；#191 折行钮插在复制
  // 钮左侧：[折行] [复制] [折叠]。收起态不发射折行钮与复制钮（与 Live 的
  // copy = config.copyButton && !isFolded 同口径，仅留折叠钮）
  if (!opts.folded && opts.onWrapToggle) {
    actions.appendChild(buildWrapButton(opts.wrap !== false, opts.onWrapToggle))
  }
  if (opts.config.copyButton && !opts.folded) {
    const copy = buildCopyButton(code, opts.onCopy)
    if (chunk === 'tail') actions.prepend(copy)
    else actions.appendChild(copy)
  }
  const fold = buildFoldButton(opts.folded, opts.onFoldToggle)
  // 续片从折叠钮起排，固定在右上；尾片从右向左排，不够宽才换行。
  if (continuation) actions.prepend(fold)
  else actions.appendChild(fold)
  // #190 整条折叠热区：头部横带整体可点击切换折叠，排除按钮本身（按钮
  // click 已 stopPropagation，不会走到这里）；阅读侧无 CM6，无需拦 mousedown
  header.addEventListener('click', (event) => {
    if (event.target instanceof Element && event.target.closest('button') !== null) {
      return
    }
    opts.onFoldToggle()
  })
  header.append(labelEl, actions)
  block.insertBefore(header, block.firstChild)

  if (opts.folded) {
    // 收起态：代码体不产出行结构（与 Live 的整块收起同语义——行从 DOM
    // 消失而非 CSS 隐藏，探针计数与视觉一致）；展开时从源码快照重建
    codeEl.textContent = ''
    return
  }
  rebuildCodeRows(codeEl, code, highlighting, true)
}

function needsRows(plan: CodeHighlighting): boolean {
  return plan.quoteLineStarts.length > 0 || !!plan.diffLines?.length
}

function rebuildPlainCode(codeEl: HTMLElement, code: string, highlighting: CodeHighlighting): void {
  // 朴素形态保留真实换行，只有整行底色需要行盒。
  if (needsRows(highlighting)) rebuildCodeRows(codeEl, code, highlighting, false)
  else rebuildCodeText(codeEl, highlighting.tokens, code)
}

function rebuildCodeRows(
  codeEl: HTMLElement, code: string, highlighting: CodeHighlighting, card: boolean,
): void {
  codeEl.textContent = ''
  const quotes = new Set(highlighting.quoteLineStarts)
  let nextDiff = 0
  const lines = code === '' ? [] : code.split('\n')
  let from = 0
  let nextToken = 0
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    const to = from + line.length
    const row = document.createElement('span')
    // 行类与 Live 同名（paint 探针 cardLineCount 跨视图同口径）
    row.className = card ? `${READING_CODE_LINE_CLASS} ${CODE_CARD_CLASS_NAMES.line}` : 'vsidian-md-code-plain-line'
    if (quotes.has(from)) row.classList.add(MARKDOWN_CODE_QUOTE_LINE)
    const diff = highlighting.diffLines?.[nextDiff]
    if (diff?.from === from) {
      row.classList.add('vsidian-code-diff-' + diff.kind)
      nextDiff++
    }
    const text = card ? row.appendChild(document.createElement('span')) : row
    nextToken = appendTokenizedText(text, highlighting.tokens, nextToken, { from, to }, line)
    if (!card && i < lines.length - 1) row.append('\n')
    codeEl.appendChild(row)
    from = to + 1
  }
}

/** 沿有序 token 单向裁剪；留住尚与下行相交的多行 token。 */
function appendTokenizedText(
  target: HTMLElement,
  tokens: readonly CodeTokenRange[],
  nextToken: number,
  line: { from: number; to: number },
  lineText: string,
): number {
  const pieces: Array<{ text: string; cls: string | null }> = []
  let cursor = line.from
  while (nextToken < tokens.length) {
    const token = tokens[nextToken]!
    if (token.from >= line.to) break
    if (token.to <= line.from) {
      nextToken++
      continue
    }
    const from = Math.max(token.from, line.from)
    const to = Math.min(token.to, line.to)
    if (from > cursor) {
      pieces.push({ text: lineText.slice(cursor - line.from, from - line.from), cls: null })
    }
    pieces.push({ text: lineText.slice(from - line.from, to - line.from), cls: token.cls })
    cursor = to
    if (token.to > line.to) break
    nextToken++
  }
  if (cursor < line.to) {
    pieces.push({ text: lineText.slice(cursor - line.from), cls: null })
  }
  for (const piece of pieces) {
    if (piece.cls === null || piece.text === '') {
      if (piece.text !== '') {
        target.appendChild(document.createTextNode(piece.text))
      }
      continue
    }
    const span = document.createElement('span')
    span.className = piece.cls
    span.textContent = piece.text
    target.appendChild(span)
  }
  return nextToken
}

/** 朴素形态的 token 注入（不分行；跨行 token 逐行切段拼接保持文本逐字节一致） */
function rebuildCodeText(
  codeEl: HTMLElement,
  tokens: readonly CodeTokenRange[],
  code: string,
): void {
  codeEl.textContent = ''
  const pieces: Array<{ text: string; cls: string | null }> = []
  let cursor = 0
  for (const token of tokens) {
    for (const seg of splitRangeAtLineBreaks(code, token.from, token.to)) {
      if (seg.from > cursor) {
        pieces.push({ text: code.slice(cursor, seg.from), cls: null })
      }
      pieces.push({ text: code.slice(seg.from, seg.to), cls: token.cls })
      cursor = seg.to
    }
  }
  if (cursor < code.length) {
    pieces.push({ text: code.slice(cursor), cls: null })
  }
  for (const piece of pieces) {
    if (piece.cls === null) {
      codeEl.appendChild(document.createTextNode(piece.text))
      continue
    }
    const span = document.createElement('span')
    span.className = piece.cls
    span.textContent = piece.text
    codeEl.appendChild(span)
  }
}
