// #140：Live 属性卡片的独立 YAML 草稿。正文编辑器只收到保存时的一笔事务。
import { EditorState } from '@codemirror/state'
import { EditorView, keymap, lineNumbers } from '@codemirror/view'
import { defaultKeymap, history, historyKeymap, indentLess, indentMore, insertNewlineAndIndent, redo } from '@codemirror/commands'
import { indentUnit, StreamLanguage, syntaxHighlighting } from '@codemirror/language'
import { yaml } from '@codemirror/legacy-modes/mode/yaml'
import { classHighlighter } from '@lezer/highlight'
import {
  frontmatterFencedSpans, planReplaceFrontmatterBody, validateFrontmatterYamlSource, type FmYamlDiagnostic,
} from '../shared/frontmatterTable'
import { t } from '../shared/i18n'
import { FM_SCAN_LIMIT, type SourceRange } from '../shared/markdownDoc'
import { FM_CARD_CLASS_NAMES } from './frontmatterDecorations'
// 与装饰模块互引，仅在打开或回流时读取 field。
import { liveDecorationsField } from './liveDecorations'
import { liveDragScrollSelection } from './liveDragScrollSelection'

export const FM_POPOVER_CLASS_NAMES = {
  popover: 'vsidian-fm-popover',
  source: 'vsidian-fm-pop-source',
  error: 'vsidian-fm-pop-error',
  conflict: 'vsidian-fm-pop-conflict',
  save: 'vsidian-fm-pop-save',
  cancel: 'vsidian-fm-pop-cancel',
  reload: 'vsidian-fm-pop-reload',
  confirmSave: 'vsidian-fm-pop-confirm-save',
  confirmDiscard: 'vsidian-fm-pop-confirm-discard',
  confirmCancel: 'vsidian-fm-pop-confirm-cancel',
} as const

const cls = FM_POPOVER_CLASS_NAMES
const yamlLanguage = StreamLanguage.define(yaml)
const margin = 8
const gap = 6

interface FmHead {
  range: SourceRange
  source: string
  body: string
  open: string
  close: string
}

function headOf(view: EditorView): FmHead | null {
  const range = view.state.field(liveDecorationsField, false)?.fm
  if (!range) return null
  const source = view.state.doc.sliceString(0, range.end)
  const { open, body, close } = frontmatterFencedSpans(source, range)
  return {
    range,
    source,
    body: source.slice(body.from, body.to),
    open: source.slice(open.from, open.to),
    close: source.slice(close.from, close.to),
  }
}

interface FmPopoverState {
  view: EditorView
  anchor: HTMLElement
  prevFocus: HTMLElement | null
  base: FmHead
  draft: EditorView
  draftState: (doc: string) => EditorState
  container: HTMLElement
  form: HTMLElement
  source: HTMLElement
  title: HTMLElement
  error: HTMLElement
  conflict: HTMLElement
  conflictText: HTMLElement
  reload: HTMLButtonElement
  save: HTMLButtonElement
  cancel: HTMLButtonElement
  overlay: HTMLElement
  confirmTitle: HTMLElement
  confirmDetail: HTMLElement
  confirm: { save: HTMLButtonElement; discard: HTMLButtonElement; cancel: HTMLButtonElement }
  diagnostic: FmYamlDiagnostic | null
  notice: 'document' | 'head' | null
  committing: boolean
  draftComposing: boolean
  cleanup: () => void
  customHeight: number | null
  pinnedTop: number | null
  drag: { id: number; y: number; height: number; top: number; pinTop: boolean } | null
}

interface FmPopoverLifecycle {
  onHibernateInputChanged?: () => void
  isHibernateWriteBlocked?: () => boolean
}

// 主正文和引用 Live 以各自的 EditorView 注册；浮层不反向依赖实例模块。
const viewLifecycles = new WeakMap<EditorView, FmPopoverLifecycle>()

export function registerFmPopoverLifecycle(view: EditorView, lifecycle: FmPopoverLifecycle): void {
  viewLifecycles.set(view, lifecycle)
}

export function unregisterFmPopoverLifecycle(view: EditorView): void {
  viewLifecycles.delete(view)
}

function notifyHibernateInputChanged(view: EditorView): void {
  viewLifecycles.get(view)?.onHibernateInputChanged?.()
}

function isHibernateWriteBlocked(view: EditorView): boolean {
  return viewLifecycles.get(view)?.isHibernateWriteBlocked?.() === true
}

let popover: FmPopoverState | null = null
export function isFmPopoverOpen(): boolean {
  return popover !== null
}

function isDirty(p: FmPopoverState): boolean {
  return p.draft.state.doc.toString() !== p.base.body
}

export function hasDirtyFmPopoverDraft(view: EditorView): boolean {
  const p = popover
  return p !== null && p.view === view && !p.committing && (isDirty(p) || p.draftComposing || p.draft.composing)
}

function createEl<K extends keyof HTMLElementTagNameMap>(tag: K, className?: string): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag)
  if (className) el.className = className
  return el
}

function createButton(className: string, action: () => void, primary = false): HTMLButtonElement {
  const el = createEl('button', className + ' vsidian-fm-pop-button' + (primary ? ' vsidian-fm-pop-primary' : ''))
  el.type = 'button'
  el.addEventListener('click', action)
  return el
}

function setDiagnostic(p: FmPopoverState, diagnostic: FmYamlDiagnostic | null): void {
  p.diagnostic = diagnostic
  p.error.hidden = diagnostic === null
  p.draft.dom.classList.toggle('vsidian-fm-pop-invalid', diagnostic !== null)
  if (!diagnostic) {
    p.draft.contentDOM.removeAttribute('aria-invalid')
    p.draft.contentDOM.removeAttribute('aria-describedby')
    return
  }
  const reason = diagnostic.code === 'syntax' ? diagnostic.reason
    : diagnostic.code === 'tooLong' ? t('frontmatter.errorTooLong', { limit: diagnostic.limit })
    : diagnostic.code === 'fence' ? t('frontmatter.errorFence') : t('frontmatter.errorRoot')
  p.error.textContent = t('frontmatter.errorAt', { line: diagnostic.line, column: diagnostic.column, reason })
  p.draft.contentDOM.setAttribute('aria-invalid', 'true')
  p.draft.contentDOM.setAttribute('aria-describedby', p.error.id)
}

function setNotice(p: FmPopoverState, notice: FmPopoverState['notice']): void {
  p.notice = notice
  p.conflict.hidden = notice === null
  p.conflictText.textContent = notice === 'head' ? t('frontmatter.externalHeadChanged') : t('frontmatter.externalChanged')
}

export function refreshFmPopoverLocale(): void {
  const p = popover
  if (!p) return
  p.container.setAttribute('aria-label', t('frontmatter.popoverAriaLabel'))
  p.title.textContent = t('frontmatter.sourceLabel')
  p.draft.contentDOM.setAttribute('aria-label', t('frontmatter.sourceLabel'))
  p.save.textContent = p.confirm.save.textContent = t('frontmatter.save')
  p.cancel.textContent = p.confirm.cancel.textContent = t('frontmatter.cancel')
  p.confirm.discard.textContent = t('frontmatter.discard')
  p.reload.textContent = t('frontmatter.reload')
  p.confirmTitle.textContent = t('frontmatter.unsaved')
  p.confirmDetail.textContent = t('frontmatter.unsavedDetail')
  setDiagnostic(p, p.diagnostic)
  setNotice(p, p.notice)
  layout(p)
}

function getAnchor(p: FmPopoverState): HTMLElement | null {
  if (p.view.dom.contains(p.anchor) && p.anchor.isConnected) return p.anchor
  // 换了 widget 或重新挂载时只找同一个 view 的按钮，不能借用嵌入或主文档的锚点。
  for (const button of p.view.contentDOM.querySelectorAll<HTMLButtonElement>('.' + FM_CARD_CLASS_NAMES.edit)) {
    if (button.isConnected && button.parentElement && EditorView.findFromDOM(button.parentElement) === p.view) {
      p.anchor = button
      return button
    }
  }
  return null
}

function layout(p: FmPopoverState): void {
  const { container, source, draft } = p
  source.style.setProperty('--vsidian-fm-source-lines', String(Math.max(3, Math.min(14, draft.state.doc.lines))))
  if (p.customHeight === null) source.style.removeProperty('--vsidian-fm-source-height')
  else source.style.setProperty('--vsidian-fm-source-height', p.customHeight + 'px')
  const rect = getAnchor(p)?.getBoundingClientRect()
  const width = container.offsetWidth
  const height = container.offsetHeight
  const below = rect ? rect.bottom + gap : 0
  const above = rect ? rect.top - gap : 0
  const fitsBelow = below + height <= window.innerHeight - margin || window.innerHeight - below >= above
  const top = p.pinnedTop ?? (rect ? (fitsBelow ? below : above - height) : parseFloat(container.style.top))
  const left = rect ? rect.right - width : parseFloat(container.style.left)
  container.style.top = Math.round(Math.max(margin, Math.min(top || margin, window.innerHeight - margin - height))) + 'px'
  container.style.left = Math.round(Math.max(margin, Math.min(left || margin, window.innerWidth - margin - width))) + 'px'
  draft.requestMeasure()
}

function bindResize(p: FmPopoverState, handle: HTMLElement): void {
  handle.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || p.drag) return
    e.preventDefault()
    handle.setPointerCapture(e.pointerId)
    const top = p.container.offsetTop
    const anchor = getAnchor(p)?.getBoundingClientRect()
    p.drag = {
      id: e.pointerId, y: e.clientY, height: p.source.getBoundingClientRect().height, top,
      pinTop: p.pinnedTop !== null || !anchor || top < anchor.top,
    }
  })
  handle.addEventListener('pointermove', (e) => {
    const drag = p.drag
    if (!drag || e.pointerId !== drag.id) return
    const delta = e.clientY - drag.y
    const requested = drag.height + delta
    const minHeight = parseFloat(getComputedStyle(p.source).minHeight)
    if (delta < 0 && requested <= minHeight) {
      // 回到三行下限即退出手动模式，之后仍随草稿行数撑高。
      p.customHeight = null
      p.pinnedTop = null
    } else {
      const chrome = p.container.offsetHeight - p.source.offsetHeight
      const maxHeight = Math.max(minHeight, window.innerHeight - margin - drag.top - chrome)
      p.customHeight = Math.max(minHeight, Math.min(maxHeight, requested))
      // 上方浮层的下缘脱离锚点，保留拖动起点而非再次用「锚点 - 新高度」定位。
      p.pinnedTop = drag.pinTop ? drag.top : null
    }
    layout(p)
  })
  handle.addEventListener('lostpointercapture', (e) => {
    if (p.drag?.id === e.pointerId) p.drag = null
  })
}

function reloadDraft(p: FmPopoverState, head: FmHead): void {
  p.base = head
  p.customHeight = null
  p.pinnedTop = null
  // 重载的是新文档快照；本地撤销不能回到上个快照的草稿。
  p.draft.setState(p.draftState(head.body))
  notifyHibernateInputChanged(p.view)
  setNotice(p, null)
  setDiagnostic(p, null)
  layout(p)
}

export function fmPopoverNotifyDocChanged(view: EditorView): void {
  const p = popover
  if (p?.view !== view || p.committing) return
  const head = headOf(view)
  if (!head) {
    closeFmPopover()
  } else if (isDirty(p)) {
    setNotice(p, head.source === p.base.source ? 'document' : 'head')
    layout(p)
  } else if (!getAnchor(p)) {
    closeFmPopover()
  } else if (head.source !== p.base.source) {
    reloadDraft(p, head)
  } else {
    setNotice(p, null)
    layout(p)
  }
}

function hideConfirm(p: FmPopoverState): void {
  p.overlay.hidden = true
  p.form.inert = false
}

function cancelConfirm(p: FmPopoverState): void {
  hideConfirm(p)
  p.draft.focus()
}

/** 外部点击、Esc、再点铅笔共用此入口。显式取消、删除和实例释放直接关闭。 */
export function requestFmPopoverClose(): void {
  const p = popover
  if (!p) return
  if (!isDirty(p)) {
    closeFmPopover()
  } else if (p.overlay.hidden) {
    p.overlay.hidden = false
    p.form.inert = true
    p.confirm.cancel.focus()
  }
}

function saveDraft(p: FmPopoverState): void {
  if (isHibernateWriteBlocked(p.view)) return
  hideConfirm(p)
  if (!isDirty(p)) {
    closeFmPopover()
    return
  }
  const head = headOf(p.view)
  if (!head) {
    closeFmPopover()
    return
  }
  // 只改了 Markdown 正文时可安全提交；YAML 已变则要求显式重载，不覆盖外部修改。
  if (head.source !== p.base.source) {
    setNotice(p, 'head')
    layout(p)
    p.reload.focus()
    return
  }
  const body = p.draft.state.doc.toString()
  const diagnostic = validateFrontmatterYamlSource(body, FM_SCAN_LIMIT, head)
  if (diagnostic) {
    setDiagnostic(p, diagnostic)
    layout(p)
    const line = p.draft.state.doc.line(diagnostic.line)
    const anchor = Math.min(line.to, line.from + diagnostic.column - 1)
    p.draft.dispatch({ selection: { anchor }, scrollIntoView: true })
    p.draft.focus()
    return
  }
  p.committing = true
  try {
    p.view.dispatch({ changes: planReplaceFrontmatterBody(head.source, head.range, body).changes })
  } finally {
    p.committing = false
  }
  closeFmPopover()
}

function openFmPopover(view: EditorView, anchor: HTMLElement): void {
  const head = headOf(view)
  if (!head || !view.state.field(liveDecorationsField, false)?.fmModel ||
    view.state.readOnly || !view.state.facet(EditorView.editable)) return

  const prevFocus = document.activeElement instanceof HTMLElement && document.activeElement !== document.body
    ? document.activeElement : anchor
  const container = createEl('div', cls.popover)
  container.setAttribute('role', 'dialog')
  const form = createEl('div', 'vsidian-fm-pop-form')
  const source = createEl('div', cls.source + ' vsidian-fm-pop-rows')
  const title = createEl('div', 'vsidian-fm-pop-title')
  const resize = createEl('div', 'vsidian-fm-pop-resize')
  resize.setAttribute('aria-hidden', 'true')
  const error = createEl('div', cls.error)
  error.id = 'vsidian-fm-pop-error'
  error.setAttribute('role', 'alert')
  const conflict = createEl('div', cls.conflict)
  const conflictText = createEl('span')
  conflictText.setAttribute('role', 'status')
  const reload = createButton(cls.reload, () => {
    const latest = headOf(view)
    if (!latest) {
      closeFmPopover()
      return
    }
    reloadDraft(p, latest)
    p.draft.focus()
  })
  conflict.append(conflictText, reload)

  const footer = createEl('div', 'vsidian-fm-pop-footer')
  const cancel = createButton(cls.cancel, closeFmPopover)
  const save = createButton(cls.save + ' vsidian-fm-pop-add', () => saveDraft(p), true)
  footer.append(cancel, save)
  form.append(title, source, error, conflict, footer, resize)

  const overlay = createEl('div', 'vsidian-fm-pop-confirm-overlay')
  overlay.hidden = true
  const dialog = createEl('div', 'vsidian-fm-pop-confirm')
  dialog.setAttribute('role', 'alertdialog')
  dialog.setAttribute('aria-modal', 'true')
  const confirmTitle = createEl('div', 'vsidian-fm-pop-title')
  confirmTitle.id = 'vsidian-fm-pop-confirm-title'
  const confirmDetail = createEl('p')
  confirmDetail.id = 'vsidian-fm-pop-confirm-detail'
  dialog.setAttribute('aria-labelledby', confirmTitle.id)
  dialog.setAttribute('aria-describedby', confirmDetail.id)
  const confirmFooter = createEl('div', 'vsidian-fm-pop-footer')
  const confirm = {
    save: createButton(cls.confirmSave, () => saveDraft(p), true),
    discard: createButton(cls.confirmDiscard, closeFmPopover),
    cancel: createButton(cls.confirmCancel, () => cancelConfirm(p)),
  }
  const confirmTabOrder = [confirm.cancel, confirm.discard, confirm.save]
  confirmFooter.append(...confirmTabOrder)
  dialog.append(confirmTitle, confirmDetail, confirmFooter)
  overlay.append(dialog)
  overlay.addEventListener('click', (e) => {
    if (e.target === overlay) cancelConfirm(p)
  })
  container.append(form, overlay)
  document.body.appendChild(container)

  const startDraftComposition = (): void => {
    if (p.draftComposing) return
    p.draftComposing = true
    notifyHibernateInputChanged(view)
  }
  const draftState = (doc: string) => EditorState.create({
    doc,
    extensions: [
      yamlLanguage, syntaxHighlighting(classHighlighter), lineNumbers(), indentUnit.of('  '), history(),
      liveDragScrollSelection,
      EditorView.editorAttributes.of({ class: 'vsidian-fm-pop-input' }),
      EditorView.contentAttributes.of({ 'aria-label': t('frontmatter.sourceLabel') }),
      keymap.of([
        { key: 'Mod-Enter', run: () => { if (overlay.hidden) saveDraft(p); return true }, stopPropagation: true },
        { key: 'Tab', run: indentMore, shift: indentLess },
        { key: 'Enter', run: insertNewlineAndIndent },
        { key: 'Shift-Mod-z', run: redo, stopPropagation: true, preventDefault: true },
        ...historyKeymap.map((binding) => ({ ...binding, stopPropagation: true, preventDefault: true })),
        ...defaultKeymap,
      ]),
      EditorView.domEventHandlers({
        compositionstart: startDraftComposition,
        compositionupdate: startDraftComposition,
        compositionend: () => {
          p.draftComposing = false
          notifyHibernateInputChanged(view)
        },
      }),
      EditorView.updateListener.of((u) => {
        if (!u.docChanged) return
        // 探针 ACK 与最终 commit 之间的输入必须当场撤销旧许可。
        notifyHibernateInputChanged(view)
        setDiagnostic(p, null)
        layout(p)
        if (p.notice && !isDirty(p)) {
          // 在草稿 update 之后再同步，否则重设 state 会重入迷你编辑器。
          queueMicrotask(() => {
            if (popover === p && !isDirty(p)) fmPopoverNotifyDocChanged(view)
          })
        }
      }),
    ],
  })
  const draft = new EditorView({
    parent: source,
    state: draftState(head.body),
    dispatchTransactions: (transactions, draftView) => {
      if (!isHibernateWriteBlocked(view) || !transactions.some((tr) => tr.docChanged)) {
        draftView.update(transactions)
      }
    },
  })
  // 在捕获阶段挡住 IME，早于 CM6 会尝试修改跨行选区的内置 observer。
  for (const type of ['compositionstart', 'compositionupdate', 'compositionend'] as const) {
    source.addEventListener(type, (event) => {
      if (!isHibernateWriteBlocked(view)) return
      event.preventDefault()
      event.stopImmediatePropagation()
    }, true)
  }

  const onKeydown = (e: KeyboardEvent): void => {
    if (e.key !== 'Escape' || e.isComposing || e.defaultPrevented) return
    e.preventDefault()
    e.stopPropagation()
    if (overlay.hidden) requestFmPopoverClose()
    else cancelConfirm(p)
  }
  const onOutside = (e: Event): void => {
    const target = e.target
    const anchor = getAnchor(p)
    const remove = anchor?.closest('.' + FM_CARD_CLASS_NAMES.header)?.querySelector('.' + FM_CARD_CLASS_NAMES.delete)
    if (target instanceof Node && (container.contains(target) || anchor?.contains(target) ||
      remove?.contains(target))) return
    if (isDirty(p)) {
      // pointerdown 显示确认，click 也要拦住，避免点透触发外部按钮。
      e.preventDefault()
      e.stopPropagation()
    }
    requestFmPopoverClose()
  }
  container.addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.isComposing) {
      const key = e.key.toLowerCase()
      if (key === 's' || key === 'z' || key === 'y' || key === 'enter') {
        // 历史键由草稿 keymap 先消费；按钮获得焦点时也不能落穿到 VS Code。
        e.preventDefault()
        e.stopPropagation()
        if (key === 'enter' && overlay.hidden && !e.shiftKey && !e.altKey) saveDraft(p)
      }
    }
    if (!overlay.hidden && e.key === 'Tab') {
      e.preventDefault()
      const i = confirmTabOrder.findIndex((el) => el === document.activeElement)
      const step = e.shiftKey ? -1 : 1
      confirmTabOrder[(i + step + confirmTabOrder.length) % confirmTabOrder.length]?.focus()
    }
  })
  const onLayout = (): void => layout(p)
  const onScroll = (event: Event): void => {
    if (event.target instanceof Node && !container.contains(event.target)) onLayout()
  }
  document.addEventListener('keydown', onKeydown, true)
  document.addEventListener('pointerdown', onOutside, true)
  document.addEventListener('click', onOutside, true)
  document.addEventListener('scroll', onScroll, true)
  window.addEventListener('resize', onLayout)
  const p: FmPopoverState = {
    view, anchor, prevFocus, base: head, draft, draftState, container, form, source, title,
    error, conflict, conflictText, reload, save, cancel, overlay, confirmTitle, confirmDetail, confirm,
    diagnostic: null, notice: null, committing: false, draftComposing: false, customHeight: null, pinnedTop: null, drag: null,
    cleanup: () => {
      document.removeEventListener('keydown', onKeydown, true)
      document.removeEventListener('pointerdown', onOutside, true)
      document.removeEventListener('click', onOutside, true)
      document.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', onLayout)
    },
  }
  popover = p
  bindResize(p, resize)
  refreshFmPopoverLocale()
  draft.focus()
}

export function toggleFmPopover(view: EditorView, anchor: HTMLElement): void {
  if (popover) requestFmPopoverClose()
  else openFmPopover(view, anchor)
}

export function closeFmPopover(): void {
  const p = popover
  if (!p) return
  popover = null
  notifyHibernateInputChanged(p.view)
  p.cleanup()
  p.draft.destroy()
  p.container.remove()
  const restore = p.prevFocus?.isConnected ? p.prevFocus : getAnchor(p) ?? p.view.contentDOM
  if (restore.isConnected) restore.focus({ preventScroll: true })
}

/** 主文档和嵌入各持有写回视图；实例释放时不允许迟到草稿再写。 */
export function closeFmPopoverForView(view: EditorView): void {
  if (popover?.view === view) closeFmPopover()
}
