import type { EditorState, Line } from '@codemirror/state'
import type {
  AddonSuggestionCause, AddonSuggestionContainer, AddonSuggestionContext, AddonSuggestionField,
  AddonSuggestionMatch, AddonSuggestionRegistration, AddonSuggestionTriggerContext,
} from '../shared/addonSuggestions'
import { chainAt, headingLevelOf, scanMathInMarkdownLine } from '../shared/markdownDoc'
import { findWikilinkTargetField } from '../shared/wikilinkField'
import { blockquoteFirstParagraph, calloutOfBlockquote, liveDecorationsField } from './liveDecorations'
import { mathBlocksField } from './liveMath'

export type SuggestionSource = Pick<AddonSuggestionContext, 'instanceId' | 'docUri' | 'version' | 'revision'>

const defaultCauses: NonNullable<AddonSuggestionRegistration['on']> = ['input', 'delete', 'commit', 'invoke']

export function validSuggestionTrigger(spec: AddonSuggestionRegistration): boolean {
  const { trigger, allowSelection, on } = spec
  return (typeof trigger === 'string' && !!trigger && !/\s/.test(trigger) ||
    trigger instanceof RegExp || typeof trigger === 'function') &&
    (allowSelection === undefined || typeof allowSelection === 'boolean') &&
    (on === undefined || Array.isArray(on) && (on.length > 0 || !!spec.shortcut) &&
      on.every(cause => cause === 'enter' || defaultCauses.includes(cause)))
}

export function allowsSuggestion(spec: AddonSuggestionRegistration, cause: AddonSuggestionCause): boolean {
  return cause === 'direct' ? !!spec.shortcut : (spec.on ?? defaultCauses).includes(cause)
}

/** 只对引用直属首段首行识别输入中形态。空槽、中文、未闭合都不进入正式 Callout 解析器。 */
function typeSlot(line: Line, start: number, head: number): AddonSuggestionField | null {
  if (start < line.from || start + 2 > head) return null
  const match = /^\[!([\p{L}\p{M}\p{N}_-]*)(?:\][+-]?(?=\s|$)|$)/u.exec(line.text.slice(start - line.from))
  if (!match) return null
  const from = start + 2, to = from + match[1].length
  return head <= to ? { kind: 'callout-type', from, to } : null
}

function wikilinkField(
  line: Line, head: number, containers: AddonSuggestionContainer[],
): AddonSuggestionField | null {
  const col = head - line.from
  const options = { pipeEscape: containers.some(c => c.kind === 'table') }
  const pipe = options.pipeEscape ? line.text.lastIndexOf('\\|', col - 1) : line.text.lastIndexOf('|', col - 1)
  // 目标识别器有意不认别名；别名内从分隔符复用同一闭合与嵌入校验。
  const link = findWikilinkTargetField(line.text, col, options) ??
    (pipe >= 0 ? findWikilinkTargetField(line.text, pipe, options) : null)
  if (!link || col > link.closeFrom) return null
  const offset = line.from
  containers.push({ kind: 'wikilink', from: offset + link.openFrom, to: offset + link.closeFrom + 2 })
  if (link.pipeAt >= 0 && col >= link.pipeAt + link.pipeWidth) {
    return { kind: 'wikilink-alias', from: offset + link.pipeAt + link.pipeWidth, to: offset + link.closeFrom }
  }
  if (link.stage === 'file') {
    return { kind: 'wikilink-file', from: offset + link.innerFrom, to: offset + link.fileTo }
  }
  return { kind: link.stage === 'block' ? 'wikilink-block' : 'wikilink-heading',
    from: offset + link.anchorFrom, to: offset + link.anchorTo }
}

/** 仅在当前祖先链、当前行和已建好的跨行块表取数。 */
function syntaxAt(
  state: EditorState, line: Line, head: number, containers: AddonSuggestionContainer[],
): AddonSuggestionField | null {
  const deco = state.field(liveDecorationsField, false)
  if (!deco) return null
  const { tree, fm } = deco
  const { doc } = state
  if (fm && head >= fm.start && head <= fm.end) {
    containers.push({ kind: 'frontmatter', from: fm.start, to: fm.end })
    return null
  }
  for (const node of chainAt(tree, head)) {
    const { name, from, to } = node
    if (name === 'BulletList' || name === 'OrderedList') containers.push({ kind: 'list', from, to })
    else if (name === 'Table') containers.push({ kind: 'table', from, to })
    else if (headingLevelOf(name)) containers.push({ kind: 'heading', from, to })
    else if (name === 'Blockquote') {
      const callout = calloutOfBlockquote(doc, node)
      containers.push({ kind: !callout ? 'quote' :
        line.number === callout.titleLineNo ? 'callout-title' : 'callout-body', from, to })
      const start = callout?.markerFrom ?? blockquoteFirstParagraph(node)?.from
      if (start !== undefined) {
        const slot = typeSlot(line, start, head)
        if (slot) return slot
      }
    } else if (name === 'FencedCode' || name === 'CodeBlock' ||
      name === 'InlineCode' && head > from && head < to) {
      containers.push({ kind: name === 'InlineCode' ? 'inline-code' : 'code', from, to })
      return null
    }
  }
  const blocks = state.field(mathBlocksField, false) ?? []
  let low = 0, high = blocks.length
  while (low < high) {
    const mid = (low + high) >>> 1
    if (blocks[mid].to <= head) low = mid + 1
    else high = mid
  }
  const hit = blocks[low]?.from <= head ? blocks[low] :
    scanMathInMarkdownLine(line.text, line.from, { doc, tree, fm }).find(m => m.from < head && head < m.to)
  if (hit) {
    const width = hit.kind === 'block' ? 2 : 1
    const from = hit.from + width, to = hit.to - width
    if (head >= from && head <= to) {
      containers.push({ kind: 'formula', from: hit.from, to: hit.to })
      return { kind: 'formula', from, to }
    }
  }
  return wikilinkField(line, head, containers)
}

/** 所有本地判定共享不可变快照；不把 CM6 文档或内部解析树交给组件。 */
export function suggestionSnapshot(
  state: EditorState, source: SuggestionSource, cause: AddonSuggestionCause,
): AddonSuggestionTriggerContext {
  const { anchor, head, from, to } = state.selection.main
  const line = state.doc.lineAt(head)
  const containers: AddonSuggestionContainer[] = []
  const field = syntaxAt(state, line, head, containers)
  return Object.freeze({
    ...source, cause, anchor, head, docLength: state.doc.length, selectionText: state.sliceDoc(from, to),
    line: Object.freeze({ from: line.from, to: line.to, text: line.text }),
    containers: Object.freeze(containers.map(c => Object.freeze(c))), field: field && Object.freeze(field),
  })
}

/** 字面前缀查光标左侧、换完整字段；正则只查左侧行内后缀，不共享 lastIndex。 */
function matchText(ctx: AddonSuggestionTriggerContext, trigger: string | RegExp): AddonSuggestionMatch | null {
  const { line, head } = ctx
  const col = head - line.from
  const left = line.text.slice(0, col)
  if (trigger instanceof RegExp) {
    const re = new RegExp('(?:' + trigger.source + ')$', trigger.flags.replace(/[gy]/g, ''))
    const m = re.exec(left)
    return m && { from: line.from + m.index, to: head, query: m[1] ?? m[0] }
  }
  const start = left.lastIndexOf(trigger)
  if (start < 0) return null
  const query = line.text.slice(start + trigger.length, col)
  if (!/^[\p{L}\p{M}\p{N}_+-]*$/u.test(query)) return null
  const suffix = /^[\p{L}\p{M}\p{N}_+-]*/u.exec(line.text.slice(col))![0]
  return { from: line.from + start, to: head + suffix.length, query }
}

export function matchSuggestion(
  ctx: AddonSuggestionTriggerContext, spec: AddonSuggestionRegistration,
): AddonSuggestionContext | null {
  const { anchor, head, selectionText } = ctx
  if (!allowsSuggestion(spec, ctx.cause) || (anchor !== head && !spec.allowSelection)) return null
  const result = typeof spec.trigger === 'function' ? spec.trigger(ctx) : matchText(ctx, spec.trigger)
  if (result === false || result === null) return null
  const start = Math.min(anchor, head), end = Math.max(anchor, head)
  if (result === true) return { ...ctx, from: start, to: end, query: selectionText }
  const { from, to, query } = result
  if (typeof spec.trigger !== 'function' && (from > start || to < end)) return null
  if (!Number.isInteger(from) || !Number.isInteger(to) || from < 0 || to > ctx.docLength ||
      from > start || to < end || typeof query !== 'string') throw new TypeError('invalid suggestion match')
  return { ...ctx, from, to, query }
}

/** 光标位包含字段右端。正则只看左侧，向左移动会缩短匹配，故再核对旧位置的起点。 */
export function enteredSuggestion(
  context: AddonSuggestionContext, spec: AddonSuggestionRegistration, previousHead: number,
): boolean {
  const region = context.field ?? context
  if (previousHead >= region.from && previousHead <= region.to) return false
  if (spec.trigger instanceof RegExp && previousHead > context.head && previousHead <= context.line.to) {
    return matchText({ ...context, head: previousHead }, spec.trigger)?.from !== context.from
  }
  return true
}
