import { Text } from '@codemirror/state'
import { atxHeadingOf, scanBlockIdMarks, standaloneBlockIdOf } from '../shared/blockId'
import { escapeHtml } from '../shared/escapeHtml'
import type { ActionSet, MenuAction, MenuScope, ReadingMenuInput } from './contextActions'
import { htmlToMarkdown } from './htmlToMarkdown'
import { innermostCalloutAt } from './liveDecorations'
import { NESTED_FENCE_END_ATTR, NESTED_FENCE_START_ATTR } from './readingMarkdown'
import { serializeReadingElement } from './readingSelectionSerialize'
import { READING_CLASS_NAMES } from './readingView'
import { readingTableActions } from './tableContextActions'

type Command<K = MenuAction['labelKey']> = K extends `contextMenu.${infer Name}` ? Name : never
type ReadContent = () => { text: string; html: string }

function action(command: Command, run: () => void, scope: MenuScope, iconKey = 'copy'): MenuAction {
  return { command, labelKey: `contextMenu.${command}`, iconKey, scope, run }
}

function mountedRange(root: HTMLElement, from: number, to: number) {
  return () => Array.from(root.children).filter(el => {
    const start = Number(el.getAttribute('data-vsidian-src-start'))
    return el.classList.contains(READING_CLASS_NAMES.block) && start >= from && start < to
  })
}

/** 不写入块 id。只检查当前块末行及其后的首个非空行；未闭合代码里的 ^ 不是锚点。 */
function existingId(source: string, start: number, end: number): string | null {
  const line = source.slice(source.lastIndexOf('\n', end - 1) + 1, end)
  if (line.includes('^')) {
    const lines = source.slice(start, end).split('\n')
    for (const mark of scanBlockIdMarks(lines)) {
      if (mark.line === lines.length - 1) return mark.id
    }
  }
  for (let from = end + 1; from < source.length;) {
    const next = source.indexOf('\n', from)
    const value = source.slice(from, next < 0 ? source.length : next)
    if (value.trim()) return standaloneBlockIdOf(value)
    if (next < 0) break
    from = next + 1
  }
  return null
}

function textActions(
  { services }: ReadingMenuInput, read: ReadContent, scope: MenuScope, markdown: () => string,
  options: { markdownScope?: MenuScope; markdownLabel?: MenuAction['labelKey']; label?: MenuAction['labelKey'] } = {},
) {
  const { markdownScope = scope, markdownLabel = 'contextMenu.copyMarkdown', label = 'contextMenu.copy' } = options
  const primary = action('copy', () => {
    const { text, html } = read()
    services.copy(text, html)
  }, scope)
  return {
    primary: { ...primary, labelKey: label },
    more: [
      action('copyPlain', () => services.copy(read().text), scope, 'normalText'),
      { ...action('copyMarkdown', () => services.copy(markdown()), markdownScope), labelKey: markdownLabel },
      action('copyQuote', () => services.copy(markdown().replace(/^/gm, '> ')), markdownScope, 'quote'),
    ],
  } satisfies ActionSet
}

function codeActions(input: ReadingMenuInput, block: HTMLElement, code: HTMLElement): ActionSet {
  const { reading, root, source } = input
  const nested = code.hasAttribute(NESTED_FENCE_START_ATTR)
  const chunk = !nested && reading.codeFenceAt(Number(block.dataset.vsidianSrcStart))
  const start = chunk ? chunk.start : Number(code.getAttribute(NESTED_FENCE_START_ATTR) ?? block.dataset.vsidianSrcStart)
  const end = chunk ? chunk.end : Number(code.getAttribute(NESTED_FENCE_END_ATTR) ?? block.dataset.vsidianSrcEnd)
  const hit = code.closest('.vsidian-reading-code-block') ?? code.parentElement!
  const scope = chunk ? mountedRange(root, start, end) : () => [hit]
  const read = () => {
    const text = chunk ? source.slice(chunk.fence.from, chunk.fence.to)
      : code.dataset.vsidianCodeSrc ?? (code.textContent ?? '').replace(/\n$/, '')
    return { text, html: '<pre><code>' + escapeHtml(text) + '</code></pre>' }
  }
  return { hit, ...textActions(input, read, scope, () => source.slice(start, end),
    { label: 'contextMenu.copyCode', markdownLabel: 'contextMenu.copyFence' }) }
}

function listActions(input: ReadingMenuInput, item: HTMLElement): ActionSet {
  const { source, services } = input
  const start = Number(item.dataset.vsidianSrcStart)
  const end = Number(item.dataset.vsidianSrcEnd)
  const list = item.parentElement!
  const first = list.firstElementChild as HTMLElement
  const last = list.lastElementChild as HTMLElement
  const children = [...item.querySelectorAll<HTMLElement>(':scope > ul, :scope > ol')]
  const slice = (a: HTMLElement, b: HTMLElement) =>
    source.slice(Number(a.dataset.vsidianSrcStart), Number(b.dataset.vsidianSrcEnd)).replace(/\n+$/, '')
  const current = () => {
    let cursor = start, result = ''
    for (const child of children) {
      result += source.slice(cursor, Number(child.firstElementChild!.getAttribute('data-vsidian-src-start')) - 1)
      cursor = Number(child.lastElementChild!.getAttribute('data-vsidian-src-end'))
    }
    return (result + source.slice(cursor, end)).replace(/\n+$/, '')
  }
  const set = textActions(input, () => serializeReadingElement(item), 'hit', current)
  const more = set.more
  if (children.length) more.push(action('copyWithChildren', () => services.copy(slice(item, item)), () => [item], 'bulletList'))
  more.push(action('copyList', () => services.copy(slice(first, last)), () => [list], 'bulletList'))
  return { ...set, hit: item, more }
}

/** 内层 Callout 和外层引用共享挂载块。只在执行复制时解析这个块，剥掉外层引用前缀。 */
function calloutMarkdown(source: string, start: number, callout: HTMLElement): string {
  const doc = Text.of(source.split('\n'))
  const at = Number(callout.dataset.vsidianSrcStart) - start
  const info = innermostCalloutAt(doc, undefined, at)
  if (!info) return htmlToMarkdown(serializeReadingElement(callout).html).markdown
  const prefix = source.slice(at, info.markerFrom)
  const outer = prefix.slice(0, prefix.lastIndexOf('>'))
  return source.slice(at, doc.line(info.lastLineNo).to).split('\n')
    .map(line => line.startsWith(outer) ? line.slice(outer.length) : line).join('\n')
}

function blockActions(input: ReadingMenuInput, block: HTMLElement): ActionSet {
  const { target, root, reading, services, source } = input
  const start = Number(block.dataset.vsidianSrcStart)
  const end = Number(block.dataset.vsidianSrcEnd)
  const markdown = () => source.slice(start, end)
  const code = target.closest('pre, .vsidian-reading-code-block')?.querySelector<HTMLElement>('pre > code')
  if (code && (block.classList.contains(READING_CLASS_NAMES.codeBlock) || code.hasAttribute(NESTED_FENCE_START_ATTR))) {
    return codeActions(input, block, code)
  }
  const item = target.closest<HTMLElement>('li[data-vsidian-src-start]')
  if (item) return listActions(input, item)
  const heading = block.querySelector<HTMLElement>(':scope > :is(h1,h2,h3,h4,h5,h6)')
  if (heading) {
    const { primary, more } = textActions(input, () => serializeReadingElement(heading), 'hit', markdown,
      { label: 'contextMenu.copyHeadingText' })
    const groups: MenuAction[][] = []
    const title = atxHeadingOf(markdown())?.text
    const link = title && action('copyHeadingLink', () => services.heading(title), 'hit', 'link')
    if (link) more.unshift(primary)
    const section = reading.headingSection(start)
    if (section) {
      const scope = mountedRange(root, start, section.end)
      more.push(action('copySectionContent', () => {
        const { text, html } = section.read()
        services.copy(text, html)
      }, scope))
      more.push(action('copySection', () => services.copy(source.slice(start, section.end).replace(/\n+$/, '')), scope))
      const fold = section.folded ? 'unfoldHeading' : 'foldHeading'
      if (section.toggle) groups.push([action(fold, section.toggle, scope, fold)])
    }
    return { primary: link || primary, hit: heading, more, groups }
  }
  const callout = target.closest<HTMLElement>('.callout') ?? block.querySelector<HTMLElement>(':scope > .callout')
  const body = callout?.querySelector<HTMLElement>(':scope > .callout-content')
  if (callout && body) {
    const content = body.childElementCount ? body : callout
    const visible = body.closest('.is-collapsed') ? callout : content
    const complete = callout.parentElement === block ? markdown : () => calloutMarkdown(markdown(), start, callout)
    return { hit: visible, ...textActions(input, () => serializeReadingElement(content), 'hit', complete,
      { markdownScope: () => [callout], markdownLabel: 'contextMenu.copyCallout' }) }
  }
  const hit = block.querySelector<HTMLElement>(':scope > :is(p,blockquote,ul,ol,hr)') ?? block
  if (hit.localName === 'hr') return { hit, primary: action('copy', () => services.copy(markdown()), 'hit') }
  return { hit, ...textActions(input, () => serializeReadingElement(hit), 'hit', markdown,
    { label: hit.localName === 'p' ? 'contextMenu.copyParagraph' : 'contextMenu.copy' }) }
}

const excluded = 'input,textarea,select,button,[contenteditable]:not([contenteditable=false]),.cm-editor,' +
  '.vsidian-reading-frontmatter,.vsidian-embed-card,[data-vsidian-embed-inner],.vsidian-hover-popup,.vsidian-reading-html'

export function readingActions(input: ReadingMenuInput, media: ActionSet | null): ActionSet | null {
  const { root, target, reading, services, source, tableSelection } = input
  if (!root.contains(target) || target.closest(excluded)) return null
  const block = target.closest<HTMLElement>('.' + READING_CLASS_NAMES.block)
  if (block && block.parentElement !== root) return null

  const table = readingTableActions(input)
  const selected = table?.selected ? null : reading.captureSelectionCopy()
  const docCopy = action('copyDocumentMarkdown', () => services.copy(source), 'none')
  const set: ActionSet = table?.selected ? table
    : selected ? { selected: true, ...textActions(input, selected, 'selection', () => htmlToMarkdown(selected().html).markdown) }
    : media ?? table ?? (block ? blockActions(input, block) : { primary: docCopy, hit: root })

  const more = [...set.more ?? []]
  const commands: MenuAction[] = []
  if (block) {
    const from = Number(block.dataset.vsidianSrcStart)
    const to = Number(block.dataset.vsidianSrcEnd)
    const pos = input.editPos ?? Number(target.closest<HTMLElement>('[data-vsidian-src-start]')?.dataset.vsidianSrcStart ?? from)
    if (!set.selected) {
      const chunk = reading.codeFenceAt(from)
      const id = existingId(source, chunk?.start ?? from, chunk?.end ?? to)
      if (id) more.push(action('copyBlockLink', () => services.block(id),
        chunk ? mountedRange(root, chunk.start, chunk.end) : () => [block], 'link'))
    }
    commands.push(action('editHere', () => services.edit(pos), set.selected ? 'none' : 'hit', 'editHere'))
  }
  if (set.primary !== docCopy) more.push(docCopy)
  more.push(action('copyDocumentLink', () => services.documentLink(), 'none', 'link'))
  commands.push(action('find', () => services.find(selected?.().text ?? ''), selected ? 'selection' : 'none', 'find'))
  commands.push(action('selectAll', () => {
    tableSelection.clear()
    reading.selectAll()
  }, 'none', 'selectAll'))
  return { ...set, more, groups: [...set.groups ?? [], commands] }
}
