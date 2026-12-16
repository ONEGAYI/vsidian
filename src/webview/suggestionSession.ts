// 每个 Live 实例（含引用内部 Live）仅持有一个联想浮层。领域控制器提供
// 锚点和内容；切模式、暂停、失焦与 Esc 都经同一入口撤下面板和领域资源。
import type { Extension } from '@codemirror/state'
import { EditorView, keymap } from '@codemirror/view'
import { TABLE_CELL_INPUT_CLASS } from './tableCellInput'

/** 表格单格输入框是所属 Live 的另一条正文输入通道，不等于嵌入子实例。 */
export function isLiveEditorTextInput(view: EditorView, target: EventTarget | null): boolean {
  return target === view.contentDOM || (target instanceof HTMLTextAreaElement &&
    target.parentElement === view.dom && target.classList.contains(TABLE_CELL_INPUT_CLASS))
}

const panelOwners = new WeakMap<Element, EditorView>()

/** 只认平台挂载的当前面板。文档捕获层据此把面板按键与正文快捷键分开。 */
export function suggestionViewFor(target: EventTarget | null): EditorView | undefined {
  const root = target instanceof Element ? target.closest('.vsidian-suggestion') : null
  return root ? panelOwners.get(root) : undefined
}

/** 只在本次打开期间有效。面板自己的 DOM 监听也应绑定 signal。 */
export interface SuggestionPanel {
  readonly element: HTMLDivElement
  readonly signal: AbortSignal
  readonly composing: boolean
  /** 平台控件可先收起展开内容，不能拦截后续 Esc。 */
  collapse?(): boolean
  /** 更新内容后按字段起点定位，并让当前高亮项可见。 */
  show(anchor: number, active?: Element | null): void
  close(): void
}

export class SuggestionSession {
  private editor: EditorView | null = null
  private current: SuggestionPanel | null = null

  get view(): EditorView | null {
    return this.editor
  }

  get active(): boolean {
    return this.current !== null
  }

  get editorFocused(): boolean {
    return !!this.editor && (this.editor.hasFocus || isLiveEditorTextInput(this.editor, document.activeElement))
  }

  get hasFocus(): boolean {
    return !!(this.editorFocused || this.current?.element.contains(document.activeElement))
  }

  private escape(): void {
    if (!this.current?.collapse?.()) this.close()
  }

  private onFocusOut(event: FocusEvent): void {
    const panel = this.current
    const view = this.editor
    if (!panel || !view) return
    const stillHere = (target: Node | null) => panel.element.contains(target) || isLiveEditorTextInput(view, target) ||
      (target instanceof HTMLElement && view.contentDOM.contains(target) && EditorView.findFromDOM(target) === view)
    if (event.relatedTarget instanceof Node) {
      if (!stillHere(event.relatedTarget)) panel.close()
    } else {
      // 无 relatedTarget 时只复核原面板；切换实例后不能关闭新会话。
      queueMicrotask(() => {
        if (!stillHere(document.activeElement)) panel.close()
      })
    }
  }

  attach(view: EditorView): void {
    this.editor = view
  }

  readonly extension: Extension = [
    keymap.of([{
      key: 'Escape',
      run: (view) => {
        if (!this.current || view.compositionStarted) return false
        this.escape()
        return true
      },
    }]),
  ]

  open(onClose: () => void, onCompositionStart: () => void): SuggestionPanel | null {
    const view = this.editor
    if (!view) return null
    this.close()
    const element = document.createElement('div')
    const events = new AbortController()
    const { signal } = events
    let anchor = view.state.selection.main.head
    const reposition = () => placePopup(element, view, anchor)
    let composing = false
    const panel: SuggestionPanel = {
      get composing() { return composing },
      element,
      signal,
      show: (pos, active) => {
        if (signal.aborted) return
        anchor = pos
        reposition()
        active?.scrollIntoView({ block: 'nearest' })
      },
      close: () => {
        if (this.current !== panel) return
        const restore = element.contains(document.activeElement)
        this.current = null
        panelOwners.delete(element)
        events.abort()
        element.remove()
        onClose()
        // 等确认写入和模式切换落定。不要抢走用户刚移到外部控件或另一个实例的焦点。
        if (restore) queueMicrotask(() => {
          if (!this.current && this.editor === view && document.activeElement === document.body &&
            view.dom.isConnected && view.dom.getClientRects().length && !view.state.readOnly &&
            view.state.facet(EditorView.editable)) view.focus()
        })
      },
    }
    this.current = panel
    panelOwners.set(element, view)
    document.body.appendChild(element)
    view.dom.addEventListener('focusout', event => this.onFocusOut(event), { signal })
    element.addEventListener('focusout', event => this.onFocusOut(event), { signal })
    element.addEventListener('compositionstart', () => {
      composing = true
      onCompositionStart()
    }, { capture: true, signal })
    element.addEventListener('compositionend', () => { composing = false }, { capture: true, signal })
    element.addEventListener('keydown', event => {
      if (event.key !== 'Escape' || composing || event.isComposing || event.keyCode === 229) return
      event.preventDefault()
      event.stopPropagation()
      this.escape()
    }, { capture: true, signal })
    // 不转发给 webview 预载脚本；未处理的文本、Tab 和原生撤销仍归当前控件。
    element.addEventListener('keydown', event => event.stopPropagation(), { signal })
    // 固定定位：编辑器本身和外层滚动都会移动字段，候选列表内部滚动则不参与。
    document.addEventListener('scroll', (event) => {
      if (event.target instanceof Node && event.target.contains(view.scrollDOM)) reposition()
    }, { capture: true, passive: true, signal })
    const fit = () => {
      if (signal.aborted) return
      reposition()
      element.querySelector('[aria-selected=true]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    }
    window.addEventListener('resize', fit, { signal })
    if (typeof ResizeObserver === 'function') {
      const bounds = new ResizeObserver(fit)
      bounds.observe(view.dom)
      signal.addEventListener('abort', () => bounds.disconnect(), { once: true })
    }
    return panel
  }

  close(): void {
    this.current?.close()
  }

  destroy(): void {
    this.editor = null
    this.close()
  }
}

function placePopup(popup: HTMLElement, view: EditorView, anchorPos: number): void {
  let coords: { left: number; top: number; bottom: number } | null = null
  try {
    coords = view.coordsAtPos(anchorPos)
  } catch {
    coords = null // 字段越出视口（滚动中）：隐藏，滚动停止后经 scroll 事件复位
  }
  if (!coords || coords.top < 0 || coords.top > window.innerHeight) {
    popup.style.display = 'none'
    return
  }
  // 测量时不切换 visibility，避免浏览器使正在编辑的搜索框失焦。
  popup.style.display = 'flex'
  // coordsAtPos 返回视口坐标；祖先 CSS zoom 还会缩放 fixed 元素的尺寸和 left/top。
  // 用同一视口坐标系决定夹位和翻边，只在写回样式时还原为布局像素。
  const zoom = popup.currentCSSZoom || 1
  popup.style.maxWidth = zoom > 1 ? `${(window.innerWidth - 16) / zoom}px` : ''
  popup.style.maxHeight = ''
  if (zoom > 1 && popup.getBoundingClientRect().height > window.innerHeight - 16) {
    popup.style.maxHeight = `${(window.innerHeight - 16) / zoom}px`
  }
  const { height, width } = popup.getBoundingClientRect()
  let top = coords.bottom + 4
  if (top + height > window.innerHeight - 8) {
    top = Math.max(8, coords.top - height - 4)
  }
  // 水平锚点 = 光标（用户输入处）且浮层居中对齐（验收反馈 2026-10-06，
  // 原左对齐字段起点）；光标坐标不可得（组合/滚动边缘）回退字段起点。
  // 垂直仍以字段行坐标为准（光标与字段同行）
  let anchorLeft = coords.left
  try {
    const caret = view.coordsAtPos(view.state.selection.main.head)
    if (caret) {
      anchorLeft = caret.left
    }
  } catch {
    // 光标越视口：回退字段起点
  }
  const left = Math.min(Math.max(8, anchorLeft - width / 2), Math.max(8, window.innerWidth - width - 8))
  popup.style.left = `${Math.round(left) / zoom}px`
  popup.style.top = `${Math.round(top) / zoom}px`
  popup.style.visibility = 'visible'
}
