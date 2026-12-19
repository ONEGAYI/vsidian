// 活动格使用独立 textarea 收集原生输入，不依赖源码空格承载文字节点。
// 网格、选区、结构操作和出站同步仍由外层 CM6 负责。
import { EditorSelection, type EditorState } from '@codemirror/state'
import { EditorView, ViewPlugin, type ViewUpdate } from '@codemirror/view'
import { tableBoundaryField, insertOutside } from './tableBoundary'
import { tableRegionField } from './tableRegionField'
import { planTableCellInput, tableCellInputView } from '../shared/tableCellInput'
import { isEscapedAt, tableCellBreaks } from '../shared/tableCells'
import { inheritSuggestionArbitration } from './suggestionKeyboard'
import { bindLocale } from './localeDom'
import { independentTableInput, independentTableKey, missingCellSpacing, tableCellInputPreparation,
  tableCellBodyWithin, tableCellCompositionCommits, tableCellInputRange, tableCellPreparedInput,
  type TableCellContentRange, type TableCellSource } from './tableCellInputState'

export const TABLE_CELL_INPUT_CLASS = 'vsidian-table-cell-input'

function inputSelection(raw: string, plan: ReturnType<typeof planTableCellInput>, offset: number) {
  const next = raw.slice(0, plan.from) + plan.insert + raw.slice(plan.to)
  const assoc = tableCellBreaks(next).some(item => item.to === plan.selection) ? 1 : -1
  return EditorSelection.create([EditorSelection.cursor(offset + plan.selection, assoc)])
}

function dispatchCellInput(view: EditorView, cell: TableCellSource, changes: { from: number; to: number; insert: string } | [],
  selection: EditorSelection, input: { text: string; range: TableCellContentRange; settled?: boolean }, userEvent: string) {
  const spec = { changes, selection, userEvent, annotations: independentTableInput.of(input) }
  const start = view.state
  const { left, right } = missingCellSpacing(cell, input.range)
  // 只有左隔离会把替换触发符推离 replaced.from；纯插入与组合定稿仍走既有路径。
  if (!left || userEvent !== 'input.type' || Array.isArray(changes) || changes.from === changes.to ||
      start.field(tableRegionField, false)) {
    view.dispatch(spec)
    return
  }
  const { from, to } = input.range
  const content = { from: from + 1, to: to + 1 }
  const prepare = start.update({
    changes: [{ from, insert: ' ' }, ...(right ? [{ from: to, insert: ' ' }] : [])],
    selection: EditorSelection.single(start.selection.main.anchor + 1, start.selection.main.head + 1),
    annotations: tableCellInputPreparation.of(content),
    filter: false,
  })
  const prepared = prepare.state
  const typed = (() => {
    tableCellPreparedInput.set(prepared, { oldDoc: start.doc, changes: prepare.changes })
    try {
      return prepared.update({ ...spec,
        changes: { from: changes.from + 1, to: changes.to + 1, insert: changes.insert },
        selection: EditorSelection.create([EditorSelection.cursor(selection.main.head + 1, selection.main.assoc)]),
        annotations: independentTableInput.of({ ...input, range: content }),
      })
    } finally {
      tableCellPreparedInput.delete(prepared)
    }
  })()
  // 过滤器可以拒绝实输入。此时不应用预处理文档，仍保留合法的纯选区动作。
  if (!typed.docChanged) {
    if (typed.selection) view.dispatch({ selection: typed.selection.map(prepare.changes.invertedDesc) })
    return
  }
  view.dispatch([prepare, typed])
}

export function createTableCellInput({ editableGridCellAt, deleteGridCellBreak, willNormalizeBlankRow }: {
  editableGridCellAt: typeof import('./tableEditing').editableGridCellAt
  deleteGridCellBreak: typeof import('./tableEditing').deleteGridCellBreak
  willNormalizeBlankRow: (state: EditorState) => boolean
}) {
  function inputCell(view: EditorView) {
    if (view.state.readOnly || !view.state.facet(EditorView.editable) ||
        view.state.selection.ranges.length !== 1 || view.state.field(tableBoundaryField)) return null
    const range = view.state.selection.main, cell = editableGridCellAt(view.state, range.anchor)
    if (!cell || range.from < cell.from || range.to > cell.to) return null
    const body = tableCellBodyWithin(view.state.field(tableCellInputRange), cell)
    if (body) return { ...cell, contentFrom: body.from, contentTo: body.to }
    if (cell.contentFrom !== cell.contentTo) return cell
    // 两侧已有隔离时，空输入的唯一落点在其间；单个旧空格继续作后侧隔离。
    const padded = cell.to - cell.from >= 2 && cell.line.text[cell.from - cell.line.from - 1] === '|' &&
      cell.line.text[cell.to - cell.line.from] === '|'
    const at = cell.from + Number(padded)
    return { ...cell, contentFrom: at, contentTo: at }
  }
  function projectedPosition(positions: number[], source: number): number {
    let at = 0
    while (at + 1 < positions.length && positions[at + 1]! <= source) at++
    return at
  }
  const inputPlugin = ViewPlugin.fromClass(class {
    readonly input = document.createElement('textarea')
    readonly caret = document.createElement('div')
    composing = false
    private compositionStart: {
      value: string; from: number; to: number; direction: HTMLTextAreaElement['selectionDirection'];
      emptyCell: boolean; region: boolean; ordinary: boolean; replacedText: string | null
    } | null = null
    forwarding = false
    destroyed = false
    pointerSelecting = false
    constructor(readonly view: EditorView) {
      this.input.className = TABLE_CELL_INPUT_CLASS
      bindLocale(this.input, 'aria-label', 'decor.tableCellInput')
      this.input.spellcheck = false
      this.input.wrap = 'off'
      this.caret.className = 'vsidian-table-cell-input-caret'
      this.caret.setAttribute('aria-hidden', 'true')
      view.dom.append(this.input, this.caret)
      this.input.addEventListener('input', event => {
        // 普通文本由 textarea 原生粘贴，不经过转发到正文的富文本路径。
        const paste = event instanceof InputEvent && event.inputType === 'insertFromPaste'
        this.commit(false, paste ? 'input.paste' : undefined)
      })
      this.input.addEventListener('beforeinput', () => this.syncSelection(true))
      this.input.addEventListener('select', () => {
        this.syncSelection()
      })
      this.input.addEventListener('keyup', () => this.syncSelection())
      for (const type of ['copy', 'cut', 'paste'] as const) this.input.addEventListener(type, event => {
        const richPaste = type === 'paste' && !view.state.field(tableBoundaryField) &&
          (event.clipboardData?.types.includes('text/html') || Array.from(event.clipboardData?.items ?? [])
            .some(item => item.kind === 'file' && item.type.startsWith('image/')))
        if (!view.state.field(tableRegionField, false) && !richPaste) return
        this.syncSelection(richPaste)
        const forwarded = new ClipboardEvent(type, { clipboardData: event.clipboardData, bubbles: true, cancelable: true })
        this.withInputRange(() => view.contentDOM.dispatchEvent(forwarded))
        if (forwarded.defaultPrevented) event.preventDefault()
      })
      this.input.addEventListener('keydown', event => {
        event.stopPropagation()
        if (event.isComposing || this.composing) return
        const start = this.input.selectionStart, end = this.input.selectionEnd
        const horizontal = event.key === 'ArrowLeft' || event.key === 'ArrowRight'
        const atBoundary = horizontal && start === end &&
          (event.key === 'ArrowLeft' ? start === 0 : end === this.input.value.length)
        const deletionBoundary = start === end && (event.key === 'Backspace' ? start === 0 : end === this.input.value.length)
        const shortcut = (event.ctrlKey || event.metaKey) && !['a', 'c', 'v', 'x', 'control', 'meta', 'shift', 'alt'].includes(event.key.toLowerCase())
        // Esc 与正文同路：先关联想，下一次才交给引用内部 Live 关闭链。
        const structure = ['Backspace', 'Delete', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Tab', 'Enter', 'Escape'].includes(event.key)
        const regionKey = Boolean(view.state.field(tableRegionField, false)) && structure
        if (event.key === 'Backspace' && !regionKey && !deletionBoundary && !event.ctrlKey && !event.metaKey) {
          this.syncSelection()
          if (this.withInputRange(() => deleteGridCellBreak(view))) { event.preventDefault(); this.refresh(); return }
        }
        const edge = view.state.field(tableBoundaryField)
        if (!edge && !regionKey && horizontal && (event.shiftKey || event.ctrlKey || event.metaKey)) {
          const head = this.input.selectionDirection === 'backward' ? start : end
          // 格缘的扩选和词移动留给 textarea，不能由 CM6 选中隐藏源码。
          if (event.key === 'ArrowLeft' ? head === 0 : head === this.input.value.length) return
        }
        if (edge && !structure && !shortcut) return
        if (!edge && !regionKey && ['Backspace', 'Delete'].includes(event.key) && !deletionBoundary && !shortcut) return
        if (!regionKey && !shortcut && (!structure || (horizontal && !atBoundary))) return
        this.syncSelection(event.key === 'Enter')
        this.forwarding = true
        const forwarded = new KeyboardEvent('keydown', { key: event.key, code: event.code,
          ctrlKey: event.ctrlKey, metaKey: event.metaKey, altKey: event.altKey, shiftKey: event.shiftKey,
          bubbles: true, cancelable: true })
        inheritSuggestionArbitration(event, forwarded)
        this.withInputRange(() => view.contentDOM.dispatchEvent(forwarded))
        this.forwarding = false
        event.preventDefault()
        this.refresh()
      })
      this.input.addEventListener('compositionstart', () => {
        this.syncSelection(true)
        this.composing = true
        const { value, selectionStart, selectionEnd, selectionDirection } = this.input
        const state = view.state
        const region = Boolean(state.field(tableRegionField, false))
        // 是否规范化空白行取组合起点，与实际输入共用同一规划。
        const ordinary = !state.field(tableBoundaryField) && !region && !willNormalizeBlankRow(state)
        const range = state.selection.main
        this.compositionStart = { value, from: selectionStart, to: selectionEnd, direction: selectionDirection,
          emptyCell: !region && value === '' && !!this.cell(), region, ordinary,
          replacedText: range.empty ? null : state.sliceDoc(range.from, range.to) }
        view.contentDOM.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
      })
      this.input.addEventListener('compositionend', ({ data }) => {
        const start = this.compositionStart
        this.compositionStart = null
        if (start?.region) {
          // 预览只占锚点；格区定稿由 Live 实例在原文上校验并提交。
          this.composing = false
          view.contentDOM.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true, data }))
          this.refresh()
          return
        }
        const restore = start && (!data || (start.emptyCell && this.input.value.trim() === ''))
        if (restore) {
          // Chromium 取消替换候选时不恢复被选中的 textarea 文本。
          // 空格子的纯空白定稿也取消；恢复发生在组合缓冲结束之前。
          this.input.value = start.value
          this.input.setSelectionRange(start.from, start.to, start.direction)
          this.commit()
        }
        this.composing = false
        if (restore) this.syncSelection(true)
        else this.commit(start !== null && this.input.value !== start.value, start?.ordinary ? 'input.type.compose' : 'input.type')
        const changed = start?.ordinary && !restore && this.input.value !== start.value
        const cell = changed && data ? this.cell() : null
        const projection = cell && tableCellInputView(view.state.sliceDoc(cell.contentFrom, cell.contentTo))
        const end = this.input.selectionStart, from = end - data.length
        // 只从已接受的正文投影读取落点；补齐的隔离或被拦截的候选不进附加组件载荷。
        const accepted = !!cell && projection?.text === this.input.value && from >= 0 &&
          projection.text.slice(from, end) === data
        const event = new CompositionEvent('compositionend', { bubbles: true, data: accepted ? data : '' })
        if (start && accepted && cell && projection) {
          const at = cell.contentFrom + projection.positions[from]!
          const replaced = start.replacedText
          tableCellCompositionCommits.set(event, { state: view.state,
            head: cell.contentFrom + projection.positions[end]!,
            replaced: replaced === null ? null : { from: at, to: at + replaced.length, text: replaced } })
        }
        view.contentDOM.dispatchEvent(event)
        this.refresh()
      })
      view.dom.addEventListener('focusin', this.onFocus)
      view.dom.addEventListener('focusout', this.onFocus)
      view.contentDOM.addEventListener('pointerdown', this.onPointerDown, true)
      view.dom.ownerDocument.addEventListener('pointerup', this.onPointerUp)
      view.dom.ownerDocument.addEventListener('pointercancel', this.onPointerUp)
      view.scrollDOM.addEventListener('scroll', this.onScroll)
      this.refresh()
    }
    readonly onFocus = () => this.refresh()
    readonly onScroll = () => this.measure()
    readonly onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0) return
      this.pointerSelecting = true
      this.caret.hidden = true
      this.view.dom.classList.remove('vsidian-table-cell-input-active')
    }
    readonly onPointerUp = () => {
      this.pointerSelecting = false
      this.refresh()
    }
    withInputRange<T>(apply: () => T): T {
      const state = this.view.state
      const cell = this.cell()
      independentTableKey.set(state, cell ? { from: cell.contentFrom, to: cell.contentTo } : null)
      try { return apply() }
      finally { independentTableKey.delete(state) }
    }
    syncSelection(forInput = false) {
      if (this.forwarding || this.composing || this.view.dom.ownerDocument.activeElement !== this.input ||
          this.view.state.field(tableRegionField, false)) return
      const cell = this.cell()
      if (!cell) return
      const projection = tableCellInputView(this.view.state.sliceDoc(cell.contentFrom, cell.contentTo))
      const range = this.view.state.selection.main
      const inputAnchor = this.input.selectionDirection === 'backward' ? this.input.selectionEnd : this.input.selectionStart
      const inputHead = this.input.selectionDirection === 'backward' ? this.input.selectionStart : this.input.selectionEnd
      // 程序设置 textarea 选区也会异步触发 select；同一投影落点不改写源坐标。
      if (!forInput && projectedPosition(projection.positions, range.anchor - cell.contentFrom) === inputAnchor &&
          projectedPosition(projection.positions, range.head - cell.contentFrom) === inputHead) return
      const anchor = cell.contentFrom + projection.positions[this.input.selectionStart]!
      const head = cell.contentFrom + projection.positions[this.input.selectionEnd]!
      const backward = this.input.selectionDirection === 'backward'
      const selection = EditorSelection.single(backward ? head : anchor, backward ? anchor : head)
      if (selection.main.anchor !== this.view.state.selection.main.anchor ||
          selection.main.head !== this.view.state.selection.main.head) {
        this.view.dispatch({ selection, userEvent: 'select' })
      }
    }
    commit(settled = false, userEvent = this.composing ? 'input.type.compose' : 'input.type') {
      if (this.view.state.field(tableBoundaryField)) {
        if (!this.composing && this.input.value) { insertOutside(this.view, this.input.value); this.view.focus() }
        return
      }
      const cell = this.cell()
      if (!cell) return
      const raw = this.view.state.sliceDoc(cell.contentFrom, cell.contentTo)
      const region = this.view.state.field(tableRegionField, false)
      const plan = planTableCellInput(raw, this.input.value, this.input.selectionStart)
      const regionText = region ? planTableCellInput('', this.input.value, this.input.selectionStart).insert : null
      if (this.composing && missingCellSpacing(cell, { from: cell.contentFrom, to: cell.contentTo }).right) {
        const next = regionText ?? raw.slice(0, plan.from) + plan.insert + raw.slice(plan.to)
        // 裸反斜杠候选若贴到管道会让网格退场；等定稿与隔离一起提交。
        if (isEscapedAt(next, next.length)) return
      }
      const changed = raw.slice(plan.from, plan.to) !== plan.insert
      if (!region && !changed && !settled) return
      this.forwarding = true
      dispatchCellInput(this.view, cell, region
        ? { from: cell.contentFrom, to: cell.contentTo, insert: regionText! }
        : changed ? { from: cell.contentFrom + plan.from, to: cell.contentFrom + plan.to, insert: plan.insert } : [],
        inputSelection(raw, plan, cell.contentFrom),
        { text: this.input.value, settled, range: { from: cell.contentFrom, to: cell.contentTo } },
        userEvent)
      this.forwarding = false
      if (!this.composing) this.refresh()
      this.measure()
    }
    update(update: ViewUpdate) {
      if (update.state.field(tableRegionField, false)) update.view.dom.ownerDocument.getSelection()?.removeAllRanges()
      if (update.docChanged || update.selectionSet || update.viewportChanged || update.focusChanged ||
          update.transactions.some(tr => tr.reconfigured) ||
          update.startState.field(tableBoundaryField) !== update.state.field(tableBoundaryField)) {
        this.refresh(!update.docChanged && !update.selectionSet &&
          update.startState.field(tableBoundaryField) === update.state.field(tableBoundaryField) &&
          update.startState.field(tableRegionField, false) === update.state.field(tableRegionField, false)
          ? update.state : undefined)
      }
    }
    refresh(nativeSelectionState?: EditorState) {
      queueMicrotask(() => {
        if (this.destroyed || this.forwarding || this.composing || this.view.compositionStarted ||
            (nativeSelectionState && nativeSelectionState !== this.view.state)) return
        const view = this.view, active = view.dom.ownerDocument.activeElement, cell = this.cell()
        const edge = !view.state.readOnly && view.state.facet(EditorView.editable) && view.state.field(tableBoundaryField)
        const focused = active === this.input || view.hasFocus
        this.caret.hidden = this.pointerSelecting || !cell || !focused || Boolean(view.state.field(tableRegionField, false))
        view.dom.classList.toggle('vsidian-table-cell-input-active', Boolean(cell && focused && !this.pointerSelecting))
        // 拖选期间由 CM6 管理原生 selection；松手后再交给独立输入，避免焦点切换打断鼠标选择。
        if (this.pointerSelecting) return
        if ((!cell && !edge) || !focused) { if (active === this.input) view.focus(); return }
        // 纯布局刷新先接回 keyup 前的原生选区；新文档/显式选区事务仍按模型投影。
        if (nativeSelectionState) this.syncSelection()
        const region = view.state.field(tableRegionField, false)
        const projection = tableCellInputView(cell && !region ? view.state.sliceDoc(cell.contentFrom, cell.contentTo) : '')
        const range = view.state.selection.main
        this.forwarding = true
        if (this.input.value !== projection.text) this.input.value = projection.text
        const from = region || !cell ? 0 : projectedPosition(projection.positions, range.from - cell.contentFrom)
        const to = region || !cell ? projection.text.length : projectedPosition(projection.positions, range.to - cell.contentFrom)
        const direction = range.anchor > range.head ? 'backward' : 'forward'
        if (this.input.selectionStart !== from || this.input.selectionEnd !== to || this.input.selectionDirection !== direction) this.input.setSelectionRange(from, to, direction)
        this.input.focus({ preventScroll: true })
        this.forwarding = false
        this.measure()
      })
    }
    cell() {
      return inputCell(this.view)
    }
    measure() {
      this.view.requestMeasure({
        key: this,
        read: view => {
          if (view.dom.ownerDocument.activeElement !== this.input) return null
          const edge = view.state.field(tableBoundaryField), cell = this.cell()
          if (!cell && !edge) return null
          let rect = view.coordsAtPos(view.state.selection.main.head, view.state.selection.main.assoc || 1)
          if (edge) {
            const painted = view.dom.querySelector<HTMLElement>('.vsidian-table-boundary')
            if (painted && !painted.hidden) {
              const box = painted.getBoundingClientRect()
              rect = { left: box.left, right: box.right, top: box.top + box.height / 2, bottom: box.top + box.height / 2 + view.defaultLineHeight }
            }
          } else if (cell && cell.contentFrom === cell.contentTo) {
            const row = [...view.contentDOM.querySelectorAll<HTMLElement>('.vsidian-table-grid-row')]
              .find(el => view.posAtDOM(el, 0) === cell.line.from)
            const column = cell.cells.findIndex(item => item.from === cell.from)
            const element = row?.querySelectorAll<HTMLElement>(':scope > .vsidian-table-grid-cell')[column]
            if (element) {
              const box = element.getBoundingClientRect(), style = getComputedStyle(element)
              const left = box.left + parseFloat(style.paddingLeft) + parseFloat(style.borderLeftWidth)
              const top = box.top + parseFloat(style.paddingTop) + parseFloat(style.borderTopWidth)
              rect = { left, right: left, top, bottom: top + view.defaultLineHeight }
            }
          }
          const root = view.dom.getBoundingClientRect()
          return rect ? { left: rect.left - root.left, top: rect.top - root.top, height: rect.bottom - rect.top } : null
        },
        write: rect => {
          this.caret.hidden = !rect || !this.view.state.selection.main.empty || Boolean(this.view.state.field(tableRegionField, false)) || Boolean(this.view.state.field(tableBoundaryField))
          if (rect) {
            Object.assign(this.caret.style, { left: rect.left + 'px', top: rect.top + 'px', height: rect.height + 'px' })
            Object.assign(this.input.style, { left: rect.left + 'px', top: rect.top + 'px' })
          }
        },
      })
    }
    destroy() {
      this.destroyed = true
      this.view.dom.removeEventListener('focusin', this.onFocus)
      this.view.dom.removeEventListener('focusout', this.onFocus)
      this.view.contentDOM.removeEventListener('pointerdown', this.onPointerDown, true)
      this.view.dom.ownerDocument.removeEventListener('pointerup', this.onPointerUp)
      this.view.dom.ownerDocument.removeEventListener('pointercancel', this.onPointerUp)
      this.view.scrollDOM.removeEventListener('scroll', this.onScroll)
      this.input.remove()
      this.caret.remove()
      this.view.dom.classList.remove('vsidian-table-cell-input-active')
    }
  })

  return [
    tableCellInputRange,
    inputPlugin,
    EditorView.domEventHandlers({
      beforeinput(event, view) {
        if (event.inputType !== 'insertText' || event.data === null || event.isComposing) return false
        const cell = inputCell(view)
        if (!cell) return false
        event.preventDefault()
        const range = view.state.selection.main
        const raw = view.state.sliceDoc(cell.contentFrom, cell.contentTo), projection = tableCellInputView(raw)
        const from = projectedPosition(projection.positions, range.from - cell.contentFrom)
        const to = projectedPosition(projection.positions, range.to - cell.contentFrom)
        const text = projection.text.slice(0, from) + event.data + projection.text.slice(to)
        const plan = planTableCellInput(raw, text, from + event.data.length)
        dispatchCellInput(view, cell, { from: cell.contentFrom + plan.from, to: cell.contentFrom + plan.to, insert: plan.insert },
          inputSelection(raw, plan, cell.contentFrom), { text, range: { from: cell.contentFrom, to: cell.contentTo } }, 'input.type')
        return true
      },
    }),
  ]
}
