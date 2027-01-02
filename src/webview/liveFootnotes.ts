import { Facet, StateField, type ChangeSet, type EditorState, type Range } from '@codemirror/state'
import { Decoration, EditorView, keymap, ViewPlugin, WidgetType, type ViewUpdate } from '@codemirror/view'
import { footnoteLiteral, indexFootnotes, type FootnoteIndex } from '../shared/footnotes'
import { escapeCellText, isEscapedAt } from '../shared/tableCells'
import { decodeCellView } from '../shared/tableCellEmbed'
import { scanMathInMarkdownLine } from '../shared/markdownDoc'
import { tableRowsAt } from './tableEditing'
import { TABLE_CELL_INPUT_CLASS } from './tableCellInput'
import { planTooltipPlacement } from './tooltipGeometry'
import { t } from '../shared/i18n'
import { inlineCompositionSelection, inlineSourceTouchesRange, liveDecorationsField } from './liveDecorations'
import { hitIntersectsRange, hitRangesOf, hitRevealField } from './hitReveal'
import { mathBlocksField } from './liveMath'
import { unfoldAround } from './headingFold'
import { unfoldCalloutAround } from './calloutFold'

function scan(state: EditorState, previous?: FootnoteIndex, changes?: ChangeSet) {
  const { tree, fm } = state.field(liveDecorationsField)
  const index = indexFootnotes(state.doc, tree, fm, state.field(mathBlocksField), previous, changes)
  // 倍率改变行高，必须在 CM 计算视口前提供直接行装饰；切换标记源码不影响它。
  const lines: Range<Decoration>[] = []
  // 所有有效定义都参与排版，只有实际引用的 notes 才参与编号与回跳。
  for (const definition of index.definitions) {
    const first = state.doc.lineAt(definition.from).number
    const last = state.doc.lineAt(definition.to).number
    for (let n = first; n <= last; n++) {
      lines.push(definitionLine.range(state.doc.line(n).from))
    }
  }
  return { ...index, lines: Decoration.set(lines, true) }
}

const definitionLine = Decoration.line({ class: 'vsidian-footnote-definition' })
const footnotes = StateField.define<ReturnType<typeof scan>>({
  create: state => scan(state),
  update: (value, tr) => tr.docChanged ? scan(tr.state, value, tr.changes) : value,
  provide: field => EditorView.decorations.from(field, index => index.lines),
})

export const footnoteWarning = Facet.define<(text: string) => void>()

/** 导航仅改变当前 Live 实例的折叠、光标和滚动，不经宿主打开链接。 */
function jump(view: EditorView, pos: number): void {
  unfoldAround(view, pos)
  unfoldCalloutAround(view, pos)
  view.dispatch({ selection: { anchor: pos }, effects: EditorView.scrollIntoView(pos, { y: 'center' }) })
  view.focus()
}

class FootnoteWidget extends WidgetType {
  constructor(
    readonly number: number,
    readonly targets: number[],
    readonly preview?: string,
    readonly inline = false,
    readonly refFrom?: number,
  ) { super() }

  eq(other: FootnoteWidget): boolean {
    return this.refFrom === other.refFrom && this.number === other.number && this.inline === other.inline && this.preview === other.preview &&
      this.targets.length === other.targets.length && this.targets.every((pos, i) => pos === other.targets[i])
  }

  toDOM(view: EditorView): HTMLElement {
    const group = document.createElement('span')
    group.className = 'vsidian-footnote-marker'
    const back = this.preview === undefined
    const number = this.number
    this.targets.forEach((pos, i) => {
      const button = document.createElement('button')
      button.type = 'button'
      button.className = back ? 'vsidian-footnote-back' : 'vsidian-footnote-ref'
      if (this.refFrom !== undefined) button.dataset.vsidianFootnoteRef = String(this.refFrom)
      button.textContent = i ? '↩' + (i + 1) : String(number)
      const target = this.targets.length === 1 ? String(number) : `${number}.${i + 1}`
      const label = back ? t('footnote.back', { target })
        : t(this.inline ? 'footnote.edit' : 'footnote.jump', { number })
      button.setAttribute('aria-label', label)
      button.setAttribute('data-tooltip', this.preview || label)
      button.addEventListener('mousedown', event => event.preventDefault())
      button.addEventListener('click', event => {
        if (!event.altKey && group.isConnected) jump(view, pos)
      })
      group.append(button)
    })
    return group
  }
}

function decorate(view: EditorView) {
  const state = view.state
  const { notes, refs } = state.field(footnotes)
  const hits = hitRangesOf(state)
  const composition = state.field(inlineCompositionSelection)
  const out: Range<Decoration>[] = []
  function show(from: number, to: number, widget: () => FootnoteWidget) {
    if (!view.visibleRanges.some(r => from < r.to && to > r.from)) return
    if (inlineSourceTouchesRange(state.selection, from, to, composition) || hitIntersectsRange(hits, from, to)) {
      out.push(Decoration.mark({ class: 'vsidian-footnote-source' }).range(from, to))
    } else {
      out.push(Decoration.replace({ widget: widget() }).range(from, to))
    }
  }
  for (const { from, to, note } of refs) {
    show(from, to, () => new FootnoteWidget(note.number, [note.definition?.bodyFrom ?? from + 2],
      note.body, !note.definition, from))
  }
  for (const note of notes) {
    const def = note.definition
    if (!def) continue
    show(def.from, def.from + def.label.length + 4, () =>
      new FootnoteWidget(note.number, note.references.map(ref => ref.to)))
  }
  return Decoration.set(out, true)
}

/** 引用位置初筛。联想时 [^ 已在文档中，命令则还没有。 */
export function canInsertFootnote(state: EditorState, from: number, typing = false): boolean {
  const { tree, fm } = state.field(liveDecorationsField)
  const { doc } = state
  const line = doc.lineAt(from)
  const col = from - line.from
  const pos = typing ? from + 1 : from
  if (from < (fm?.end ?? 0) || isEscapedAt(line.text, col) ||
      line.text[col - 1] === '[' || line.text[col - 1] === '!' ||
      footnoteLiteral(tree, pos, scanMathInMarkdownLine(line.text, line.from, { doc, tree, fm })) ||
      state.field(mathBlocksField).some(m => m.from <= pos && pos < m.to)) return false
  const index = state.field(footnotes)
  return !index.definitions.some(d => d.from <= from && from <= d.to) &&
    !index.refs.some(r => r.from < from && from < r.to) && (typing || !tableRowsAt(state, from, tree))
}

/** 只响应单光标当前输入的 [^，不因移动光标或外部同步自动弹出。 */
const suggest = ViewPlugin.fromClass(class {
  popup?: HTMLElement
  active = 0
  update(update: ViewUpdate) {
    if (!update.docChanged && !update.selectionSet && !update.focusChanged) return
    this.close()
    const { view, state } = update
    if (!update.docChanged || state.readOnly || state.selection.ranges.length !== 1 ||
        !state.selection.main.empty || !update.transactions.some(tr => tr.isUserEvent('input.type') || tr.isUserEvent('delete'))) return
    const at = state.selection.main.head
    const line = state.doc.lineAt(at)
    const hit = /\[\^([^\[\]\s]*)$/.exec(line.text.slice(0, at - line.from))
    if (!hit) return
    const input = view.dom.ownerDocument.activeElement
    const cell = input instanceof HTMLTextAreaElement && input.classList.contains(TABLE_CELL_INPUT_CLASS) &&
      view.dom.contains(input)
    if (!view.hasFocus && !cell) return
    const from = line.from + hit.index
    if (!canInsertFootnote(state, from, true)) return
    const inTable = cell || !!tableRowsAt(state, from, state.field(liveDecorationsField).tree)
    const to = at + Number(line.text[at - line.from] === ']')
    const query = hit[1]!
    const key = (inTable ? decodeCellView(query).text : query).toLowerCase()
    const list = document.createElement('div')
    list.className = 'vsidian-footnote-suggest'
    list.setAttribute('role', 'listbox')
    list.setAttribute('aria-label', t('contextMenu.footnote'))
    const add = (label: string, detail: string, apply: () => void) => {
      const row = document.createElement('div')
      row.setAttribute('role', 'option')
      row.setAttribute('aria-selected', String(list.childElementCount === 0))
      const name = document.createElement('b')
      name.textContent = label
      const hint = document.createElement('span')
      hint.textContent = detail
      row.append(name, hint)
      row.onmousedown = event => event.preventDefault()
      row.onclick = () => {
        if (this.popup !== list || view.composing || view.state.readOnly) return
        this.close()
        apply()
      }
      list.append(row)
    }
    const { definitions } = state.field(footnotes)
    for (const { label, body } of definitions) {
      if (!label.toLowerCase().includes(key) && !body.toLowerCase().includes(key)) continue
      const encoded = inTable ? escapeCellText(label) : label
      if (inTable && decodeCellView(encoded).text !== label) continue
      const insert = `[^${encoded}]`
      add(label, body, () => view.dispatch({
        changes: { from, to, insert }, selection: { anchor: from + insert.length }, scrollIntoView: true,
      }))
      if (list.childElementCount >= 30) break
    }
    if (!inTable && !definitions.some(d => d.label === query)) {
      add(t('footnote.new'), query, () => insertFootnote(view, from, to, query))
    }
    if (!list.childElementCount) return
    this.popup = list
    this.active = 0
    // 格内输入框不属于 contentDOM；方向键和确认键已有转发，Esc 留在原控件。
    if (cell) {
      const escape = (event: KeyboardEvent) => {
        if (event.key === 'Escape' && !event.isComposing) {
          event.preventDefault()
          this.close()
        }
      }
      const blur = () => this.close()
      input.addEventListener('keydown', escape)
      input.addEventListener('blur', blur)
      this.detach = () => {
        input.removeEventListener('keydown', escape)
        input.removeEventListener('blur', blur)
      }
    }
    view.dom.append(list)
    this.place(view)
  }
  place(view: EditorView) {
    const list = this.popup
    if (!list) return
    view.requestMeasure({
      read: () => {
        if (this.popup !== list) return null
        const anchor = view.coordsAtPos(view.state.selection.main.head)
        const port = view.scrollDOM.getBoundingClientRect()
        if (!anchor || anchor.bottom < port.top || anchor.top > port.bottom) return null
        return planTooltipPlacement({
          anchor, tip: list.getBoundingClientRect(), viewport: { width: innerWidth, height: innerHeight },
        })
      },
      write: plan => {
        if (this.popup !== list) return
        if (!plan) { this.close(); return }
        list.style.top = plan.top + 'px'
        list.style.left = plan.left + 'px'
        list.style.visibility = 'visible'
      },
    })
  }
  move(delta: number): boolean {
    if (!this.popup) return false
    const rows = this.popup.children
    rows[this.active]!.setAttribute('aria-selected', 'false')
    this.active = (this.active + rows.length + delta) % rows.length
    rows[this.active]!.setAttribute('aria-selected', 'true')
    rows[this.active]!.scrollIntoView({ block: 'nearest' })
    return true
  }
  accept(): boolean {
    if (!this.popup) return false
    ;(this.popup.children[this.active] as HTMLElement).click()
    return true
  }
  detach?: () => void
  close(): boolean {
    if (!this.popup) return false
    this.detach?.()
    this.detach = undefined
    this.popup.remove()
    this.popup = undefined
    return true
  }
  destroy() { this.close() }
}, {
  eventObservers: { scroll(_event, view) { this.place(view) } },
})

export const liveFootnotes = [
  footnotes,
  suggest,
  keymap.of([
    { key: 'ArrowDown', run: view => view.plugin(suggest)?.move(1) ?? false },
    { key: 'ArrowUp', run: view => view.plugin(suggest)?.move(-1) ?? false },
    { key: 'Enter', run: view => view.plugin(suggest)?.accept() ?? false },
    { key: 'Tab', run: view => view.plugin(suggest)?.accept() ?? false },
    { key: 'Escape', run: view => view.plugin(suggest)?.close() ?? false },
  ]),
  ViewPlugin.fromClass(class {
    decorations
    constructor(view: EditorView) { this.decorations = decorate(view) }
    update(update: ViewUpdate) {
      if (update.docChanged || update.selectionSet || update.viewportChanged ||
          update.startState.field(inlineCompositionSelection) !== update.state.field(inlineCompositionSelection) ||
          update.startState.field(hitRevealField) !== update.state.field(hitRevealField)) {
        this.decorations = decorate(update.view)
      }
    }
  }, {
    decorations: plugin => plugin.decorations,
    eventHandlers: {
      mousedown(event, view) {
        if (event.button !== 0 || !(event.ctrlKey || event.metaKey) ||
          !(event.target instanceof Element) || !event.target.closest('.vsidian-footnote-source')) return false
        const pos = view.posAtCoords({ x: event.clientX, y: event.clientY })
        if (pos === null) return false
        const index = view.state.field(footnotes)
        const ref = footnoteAt(view.state, pos)
        const def = index.notes.find(n => n.definition && n.definition.from <= pos && n.definition.bodyFrom >= pos)
        const target = ref ? ref.note.definition?.bodyFrom ?? ref.from + 2 : def?.references[0]?.to
        if (target === undefined) return false
        jump(view, target)
        return true
      },
    },
  }),
]

/** 相邻编号共用一个光标边界。右键以实际控件的标记内部定目标，不猜左右半区。 */
export function footnotePointerPosition(event: MouseEvent): number | undefined {
  const ref = event.target instanceof Element
    ? event.target.closest<HTMLElement>('button.vsidian-footnote-ref[data-vsidian-footnote-ref]') : null
  return ref ? Number(ref.dataset.vsidianFootnoteRef) + 1 : undefined
}

export function footnoteAt(state: EditorState, pos: number) {
  const refs = state.field(footnotes).refs
  return refs.find(r => r.from <= pos && pos < r.to) ?? refs.find(r => r.to === pos)
}

export function deleteFootnote(view: EditorView, pos: number): void {
  const ref = footnoteAt(view.state, pos)
  if (!ref) return
  const { doc } = view.state
  const changes = [{ from: ref.from, to: ref.to }]
  const def = ref.note.definition
  if (def && ref.note.references.length === 1) {
    let from = doc.lineAt(def.from).from
    let to = def.to
    // 只收走定义自身和相邻的分隔空行，不吞前后段落。
    if (to < doc.length) {
      to++
      if (doc.sliceString(to, to + 1) === '\n') to++
    } else if (from > 0) {
      from -= doc.sliceString(Math.max(0, from - 2), from) === '\n\n' ? 2 : 1
    }
    changes.push({ from, to })
  }
  view.dispatch({ changes, scrollIntoView: true })
  view.focus()
}

/** 正文与文末插入在同一笔事务里；保留选中文字，避免把未定义引用误接到新脚注。 */
export function insertFootnote(view: EditorView, pos: number, to = pos, label?: string): void {
  const { state } = view
  const { doc } = state
  const index = state.field(footnotes)
  let id = 1
  while (index.labels.has(String(id))) id++
  const ref = `[^${label || id}]`
  const tail = doc.sliceString(Math.max(0, doc.length - 2))
  const gap = to === doc.length ? '\n\n' : tail.endsWith('\n\n') ? '' : tail.endsWith('\n') ? '\n' : '\n\n'
  const append = gap + ref + ': '
  const anchor = doc.length - (to - pos) + ref.length + append.length
  const tr = state.update({
    changes: [{ from: pos, to, insert: ref }, { from: doc.length, insert: append }],
    selection: { anchor }, scrollIntoView: true,
  })
  // 文末可能仍在代码围栏里。用候选事务自己的索引确认这处引用确实指向新定义，
  // 失败不派发，避免宿主收到半套脚注或多出撤销项。
  if (!tr.state.field(footnotes).refs.some(r => r.from === pos && r.note.definition?.bodyFrom === anchor)) {
    state.facet(footnoteWarning)[0]?.(t('footnote.cannotInsert'))
    return
  }
  view.dispatch(tr)
  view.focus()
}
