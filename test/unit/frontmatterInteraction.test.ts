// @vitest-environment jsdom
import { installLocale } from '../../src/shared/i18n'
import { zhCn } from '../../src/shared/locales/zh-cn'

// #94 起文案经 t() 取词：装配生产中文包，断言与字典同源
installLocale('zh-cn', zhCn)

// #140：只读 YAML 表格、隔离草稿、单事务写回与折叠/焦点契约。
import { afterEach, describe, it, expect, vi } from 'vitest'
import { EditorSelection, EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { WebviewSyncController, type VsCodeBridge } from '../../src/webview/syncController'
import { DocumentSession, type HostDocumentPort, type SessionNotice } from '../../src/host/documentSession'
import { livePreviewDecorations, tableCompositionPreview, tableCompositionSettled } from '../../src/webview/liveDecorations'
import { frontmatterEditing } from '../../src/webview/frontmatterEditing'
import { closeFmPopover, FM_POPOVER_CLASS_NAMES } from '../../src/webview/frontmatterPopover'
import type { HostToWebview, SerChange, WebviewToHost } from '../../src/shared/protocol'

if (typeof Range !== 'undefined' && Range.prototype.getClientRects === undefined) {
  ;(Range.prototype as unknown as { getClientRects(): DOMRectList }).getClientRects =
    () => [] as unknown as DOMRectList
  ;(Range.prototype as unknown as { getBoundingClientRect(): DOMRect }).getBoundingClientRect =
    () => new DOMRect(0, 0, 0, 0)
}

const DOC_URI = 'file:///d%3A/notes/fm.md'

const FM_DOC = ['---', 'title: hello', 'count: 3', '---', '', '正文段落。', ''].join('\n')

const ARRAY_DOC = ['---', 'tags:', '  - alpha', '  - beta', '---', '', '正文。', ''].join('\n')

/** 闭合行行尾与 body 起点（光标引导目标：闭合行后的换行之后的行首） */
const BODY_START = FM_DOC.indexOf('---', 4) + 3 + 1

/** 宿主文档桩（liveTable 同款形态：applyChanges 记账 + undo 栈） */
class FakeDoc implements HostDocumentPort {
  content: string
  ver: number
  applyCalls: SerChange[][] = []
  private undoStack: { changes: SerChange[]; before: string }[] = []
  private listener: ((changes: SerChange[], version: number) => void) | undefined

  constructor(text: string) {
    this.content = text
    this.ver = 1
  }

  get version(): number {
    return this.ver
  }

  getText(): string {
    return this.content
  }

  onDocChanged(cb: (changes: SerChange[], version: number) => void): void {
    this.listener = cb
  }

  async applyChanges(changes: SerChange[]): Promise<boolean> {
    this.applyCalls.push(changes)
    this.undoStack.push({ changes, before: this.content })
    let out = this.content
    for (const c of [...changes].sort((a, b) => b.offset - a.offset)) {
      out = out.slice(0, c.offset) + c.text + out.slice(c.offset + c.length)
    }
    this.content = out
    this.ver++
    this.listener?.(changes, this.ver)
    return true
  }

  async undo(): Promise<boolean> {
    const top = this.undoStack.pop()
    if (!top) {
      return false
    }
    const inverse: SerChange[] = top.changes.map((c) => ({
      offset: c.offset,
      length: c.text.length,
      text: top.before.slice(c.offset, c.offset + c.length),
    }))
    this.content = top.before
    this.ver++
    this.listener?.(inverse, this.ver)
    return true
  }

  async redo(): Promise<boolean> {
    return false
  }

  isDirty(): boolean {
    return false
  }
}

/** 宿主请求队列串行化后排空 */
const settle = async (): Promise<void> => {
  for (let i = 0; i < 10; i++) {
    await new Promise((r) => setTimeout(r, 5))
  }
}

interface LinkedPanel {
  controller: WebviewSyncController
  session: DocumentSession
  doc: FakeDoc
}

async function setupLinked(text: string): Promise<LinkedPanel> {
  const doc = new FakeDoc(text)
  const notices: SessionNotice[] = []
  const session = new DocumentSession(doc, { docUri: DOC_URI, onNotice: (n) => notices.push(n) })
  doc.onDocChanged((changes, version) => session.handleDocChanged(changes, version))
  let sessionId = ''
  const bridge: VsCodeBridge = {
    postMessage: (m) => {
      const msg = m as WebviewToHost
      if (sessionId) {
        void session.handleWebviewMessage(msg, sessionId)
      }
    },
    getState: () => undefined,
    setState: () => undefined,
  }
  const controller = new WebviewSyncController(bridge)
  sessionId = session.attachPanel({
    send: (m: HostToWebview) => controller.handleHostMessage(m),
  })
  controller.mount(document.body.appendChild(document.createElement('div')), [])
  await settle()
  return { controller, session, doc }
}

/** 编辑器级直驱视图（装饰 + 光标引导；Popover 经标题栏按钮打开） */
function makeFmView(doc: string, anchor = doc.length): EditorView {
  return new EditorView({
    parent: document.body.appendChild(document.createElement('div')),
    state: EditorState.create({
      doc,
      extensions: [livePreviewDecorations, frontmatterEditing],
      selection: EditorSelection.single(anchor),
    }),
  })
}

function popoverEl(): HTMLElement | null {
  return document.querySelector<HTMLElement>(`.${FM_POPOVER_CLASS_NAMES.popover}`)
}

function clickEditButton(view: EditorView): void {
  const btn = view.contentDOM.querySelector<HTMLButtonElement>('.vsidian-fm-edit')
  if (!btn) throw new Error('修改按钮不在场')
  btn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
}

function draft(): EditorView {
  const editor = popoverEl()?.querySelector<HTMLElement>('.vsidian-fm-pop-source .cm-editor')
  const view = editor && EditorView.findFromDOM(editor)
  if (!view) throw new Error('源码编辑器不在场')
  return view
}

function setDraft(text: string): void {
  const view = draft()
  view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } })
}

function clickPopoverButton(action: string): void {
  const button = popoverEl()?.querySelector<HTMLButtonElement>('.vsidian-fm-pop-' + action)
  if (!button) throw new Error('Popover 按钮不在场：' + action)
  button.click()
}

function confirmIsOpen(): boolean {
  return popoverEl()?.querySelector('.vsidian-fm-pop-confirm-overlay:not([hidden])') != null
}

function pressKey(key: string, mods: KeyboardEventInit = {}, target: Element = draft().contentDOM): void {
  target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...mods }))
}

function outside(): void {
  document.body.dispatchEvent(new Event('pointerdown', { bubbles: true, cancelable: true }))
}

afterEach(() => closeFmPopover())

describe('成型与降级切换（只读表格）', () => {
  it('合法头区渲染标题栏与两列网格：修改按钮在场，行内无结构按钮', () => {
    const view = makeFmView(FM_DOC)
    const root = view.contentDOM
    expect(root.querySelectorAll('.vsidian-fm-row')).toHaveLength(2)
    const first = root.querySelectorAll('.vsidian-fm-row')[0]!
    expect(first.querySelector('.vsidian-fm-key')?.textContent).toBe('title')
    expect(first.querySelector('.vsidian-fm-value')?.textContent).toBe('hello')
    // 标题栏：图标 + Properties 标题 + 修改按钮
    expect(root.querySelector('.vsidian-fm-header-title')?.textContent).toBe('属性')
    expect(root.querySelector('.vsidian-fm-header-icon')).not.toBeNull()
    expect(root.querySelector<HTMLButtonElement>('.vsidian-fm-edit')?.getAttribute('aria-label')).toBe('修改')
    // 格内编辑时代的三类控件全部退役
    expect(root.querySelectorAll('.vsidian-fm-remove')).toHaveLength(0)
    expect(root.querySelectorAll('.vsidian-fm-add-item')).toHaveLength(0)
    expect(root.querySelectorAll('.vsidian-fm-add-entry')).toHaveLength(0)
    expect(root.querySelectorAll('.vsidian-fm-empty-value')).toHaveLength(0)
    expect(root.querySelectorAll('.vsidian-fm-card-line').length).toBe(4)
    view.destroy()
  })

  it('数组 block 形态：项行占位键列与项文本呈现，行内无按钮', () => {
    const view = makeFmView(ARRAY_DOC)
    const rows = view.contentDOM.querySelectorAll('.vsidian-fm-row')
    expect(rows).toHaveLength(3) // 宿主行 + 两项行
    expect(rows[1]?.classList.contains('vsidian-fm-item-row')).toBe(true)
    expect(rows[1]?.querySelector('.vsidian-fm-value')?.textContent).toBe('alpha')
    expect(view.contentDOM.querySelectorAll('.vsidian-fm-remove')).toHaveLength(0)
    expect(view.contentDOM.querySelectorAll('.vsidian-fm-add-item')).toHaveLength(0)
    view.destroy()
  })

  it('编辑致非法实时降级源码，修复后实时恢复（成型切换零丢失）', () => {
    const view = makeFmView(FM_DOC)
    expect(view.contentDOM.querySelectorAll('.vsidian-fm-row')).toHaveLength(2)
    // 在 title 行后插入嵌套行 → 头区非法 → 降级源码行类
    const insertAt = FM_DOC.indexOf('\ncount')
    view.dispatch({ changes: { from: insertAt, insert: '\nouter:\n  inner: 1' } })
    expect(view.contentDOM.querySelectorAll('.vsidian-fm-row')).toHaveLength(0)
    expect(view.contentDOM.querySelectorAll('.vsidian-fm-card-line')).toHaveLength(0)
    // 撤销嵌套行 → 恢复成型
    view.dispatch({ changes: { from: insertAt, to: insertAt + '\nouter:\n  inner: 1'.length, insert: '' } })
    expect(view.contentDOM.querySelectorAll('.vsidian-fm-row')).toHaveLength(2)
    view.destroy()
  })
})

describe('光标引导（成型态不暴露源码）', () => {
  it('光标进入头区被弹到闭合行后（正文起点），文档字节不变', () => {
    const view = makeFmView(FM_DOC, FM_DOC.length)
    view.dispatch({ selection: EditorSelection.cursor(FM_DOC.indexOf('hello')) })
    expect(view.state.selection.main.head).toBe(BODY_START)
    expect(view.state.doc.toString()).toBe(FM_DOC) // 零写回
    // 闭合围栏行本体也拦截（标题栏替换区点击落位场景）
    view.dispatch({ selection: EditorSelection.cursor(FM_DOC.indexOf('---', 4) + 1) })
    expect(view.state.selection.main.head).toBe(BODY_START)
    view.destroy()
  })

  it('完全落入头区的选区被收敛；跨头区选区（含全选）放行——#183 两端都在口径', () => {
    const view = makeFmView(FM_DOC, FM_DOC.length)
    // 头区内选区（双击选词形态）：两端都在头区 → 收敛为正文单光标
    const titleAt = FM_DOC.indexOf('title')
    view.dispatch({ selection: EditorSelection.range(titleAt, titleAt + 5) })
    const sel = view.state.selection.main
    expect(sel.head).toBe(BODY_START)
    expect(sel.empty).toBe(true)
    // 跨头区选区（一端头区一端正文）：放行（全选/跨区拖选的语义前提）
    view.dispatch({ selection: EditorSelection.range(titleAt, FM_DOC.indexOf('正文段落。') + 2) })
    const cross = view.state.selection.main
    expect(cross.anchor).toBe(titleAt)
    expect(cross.head).toBe(FM_DOC.indexOf('正文段落。') + 2)
    // 全选（#183 菜单项 Ctrl+A 同语义）：全文选区保持，不被弹回
    view.dispatch({ selection: EditorSelection.range(0, FM_DOC.length) })
    const all = view.state.selection.main
    expect(all.from).toBe(0)
    expect(all.to).toBe(FM_DOC.length)
    // 头区首字符（打开文档默认光标 0 场景）：单光标两端同点在头区 → 仍拦
    view.dispatch({ selection: EditorSelection.cursor(0) })
    expect(view.state.selection.main.head).toBe(BODY_START)
    view.destroy()
  })

  it('Popover 式写回（头区变更 + 无选区）不受拦截；undo 恢复的选区被兜底弹出', async () => {
    const view = makeFmView(FM_DOC, FM_DOC.length)
    // 头区写回不带选区（Popover dispatchPlan 口径）→ 照常落文档
    const worldAt = FM_DOC.indexOf('hello')
    view.dispatch({ changes: { from: worldAt, to: worldAt + 5, insert: 'world' } })
    expect(view.state.doc.toString()).toContain('title: world')
    // 撤销恢复（userEvent undo 豁免 filter）；恢复后的选区若落头区由兜底
    // 弹出（update 途中不得 dispatch,兜底在微任务重读最新状态后执行）
    view.dispatch({
      changes: { from: worldAt, to: worldAt + 5, insert: 'hello' },
      selection: { anchor: worldAt + 2 },
      userEvent: 'undo',
    })
    expect(view.state.doc.toString()).toBe(FM_DOC)
    await new Promise((r) => setTimeout(r, 0))
    expect(view.state.selection.main.head).toBe(BODY_START)
    view.destroy()
  })

  it('降级形态不引导：光标可入源码头区编辑', () => {
    const degraded = '---\nouter:\n  inner: 1\n---\n\n正文'
    const view = makeFmView(degraded, degraded.length)
    view.dispatch({ selection: EditorSelection.cursor(degraded.indexOf('inner')) })
    expect(view.state.selection.main.head).toBe(degraded.indexOf('inner'))
    view.destroy()
  })
})

describe('YAML 源码浮层', () => {
  it('只打开围栏之间的正文，并在外点、Esc、再点编辑钮时关闭干净草稿和返焦', () => {
    const view = makeFmView(FM_DOC)
    const anchor = view.contentDOM.querySelector<HTMLButtonElement>('.vsidian-fm-edit')!
    anchor.focus()
    for (const dismiss of [() => pressKey('Escape'), () => outside(), () => anchor.click()]) {
      clickEditButton(view)
      expect(draft().state.doc.toString()).toBe('title: hello\ncount: 3')
      expect(document.activeElement).toBe(draft().contentDOM)
      expect(popoverEl()!.parentElement).toBe(document.body)
      expect(popoverEl()!.querySelector('input')).toBeNull()
      expect(popoverEl()!.querySelector('.cm-lineNumbers')).not.toBeNull()
      dismiss()
      expect(popoverEl()).toBeNull()
      expect(document.activeElement).toBe(anchor)
    }
    view.destroy()
  })

  it('草稿不写回，保存后保留围栏文字与 Markdown，合法复杂 YAML 允许降级', () => {
    const view = makeFmView(FM_DOC.replace('\n---\n', '\n...  \n'))
    clickEditButton(view)
    const text = 'outer:\n  value: 12\nnote: |\n  ---'
    setDraft(text)
    expect(view.state.doc.toString()).toBe(FM_DOC.replace('\n---\n', '\n...  \n'))
    clickPopoverButton('save')
    expect(popoverEl()).toBeNull()
    expect(view.state.doc.toString()).toBe('---\n' + text + '\n...  \n\n正文段落。\n')
    expect(view.contentDOM.querySelector('.vsidian-fm-edit')).toBeNull()
    expect(view.contentDOM.querySelector('.vsidian-fm-degraded-hint')).not.toBeNull()
    view.destroy()
  })

  it('保存错误保留草稿、收起确认框、聚焦 YAML 出错行；取消直接丢弃', () => {
    const text = 'title: hello\ntitle: duplicate'
    const view = makeFmView(FM_DOC)
    clickEditButton(view)
    setDraft(text)
    outside()
    clickPopoverButton('confirm-save')
    const error = popoverEl()!.querySelector('.vsidian-fm-pop-error')!
    expect(error.textContent).toMatch(/第 2 行.*unique/i)
    expect(error.hasAttribute('hidden')).toBe(false)
    expect(confirmIsOpen()).toBe(false)
    expect(document.activeElement).toBe(draft().contentDOM)
    expect(draft().state.doc.lineAt(draft().state.selection.main.head).number).toBe(2)
    expect(draft().state.doc.toString()).toBe(text)
    expect(view.state.doc.toString()).toBe(FM_DOC)
    setDraft('title: later')
    expect(error.hasAttribute('hidden')).toBe(true)
    clickPopoverButton('cancel')
    expect(popoverEl()).toBeNull()
    expect(view.state.doc.toString()).toBe(FM_DOC)
    view.destroy()
  })

  it('点外部、Esc、再点编辑钮都确认；取消和遮罩返编辑，放弃和保存分别关闭', () => {
    const view = makeFmView(FM_DOC)
    clickEditButton(view)
    setDraft('count: 8')
    outside()
    expect(confirmIsOpen()).toBe(true)
    pressKey('Escape', {}, document.activeElement!)
    expect(confirmIsOpen()).toBe(false)
    pressKey('Escape')
    expect(confirmIsOpen()).toBe(true)
    popoverEl()!.querySelector<HTMLElement>('.vsidian-fm-pop-confirm-overlay')!.click()
    expect(confirmIsOpen()).toBe(false)
    clickEditButton(view)
    expect(confirmIsOpen()).toBe(true)
    clickPopoverButton('confirm-cancel')
    expect(draft().state.doc.toString()).toBe('count: 8')
    expect(document.activeElement).toBe(draft().contentDOM)
    pressKey('Escape')
    clickPopoverButton('confirm-discard')
    expect(popoverEl()).toBeNull()
    expect(view.state.doc.toString()).toBe(FM_DOC)

    clickEditButton(view)
    setDraft('count: 9')
    pressKey('Escape')
    clickPopoverButton('confirm-save')
    expect(popoverEl()).toBeNull()
    expect(view.state.doc.toString()).toBe('---\ncount: 9\n---\n\n正文段落。\n')
    view.destroy()
  })

  it.each([
    ['confirm-cancel', { ctrlKey: true }],
    ['confirm-discard', { metaKey: true }],
    ['confirm-cancel', { ctrlKey: true, shiftKey: true }],
    ['confirm-discard', { ctrlKey: true, altKey: true }],
    ['cancel', { ctrlKey: true, shiftKey: true }],
    ['cancel', { metaKey: true, altKey: true }],
  ] as const)('在 %s 只吞指定的修饰 Enter，不保存草稿（%j）', (action, mods) => {
    const view = makeFmView(FM_DOC)
    try {
      clickEditButton(view)
      setDraft('count: 8')
      const confirming = action !== 'cancel'
      if (confirming) pressKey('Escape')
      const target = popoverEl()!.querySelector<HTMLButtonElement>('.vsidian-fm-pop-' + action)!
      target.focus()
      const key = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, ...mods })
      const bubble = vi.fn()
      window.addEventListener('keydown', bubble, { once: true })
      try {
        target.dispatchEvent(key)
        expect(key.defaultPrevented).toBe(true)
        expect(bubble).not.toHaveBeenCalled()
        expect(view.state.doc.toString()).toBe(FM_DOC)
        expect(confirmIsOpen()).toBe(confirming)
        expect(document.activeElement).toBe(target)
        expect(draft().state.doc.toString()).toBe('count: 8')
      } finally {
        window.removeEventListener('keydown', bubble)
      }
    } finally {
      closeFmPopover()
      view.destroy()
    }
  })

  it('Tab 与 Shift-Tab 使用两空格，Enter 延续缩进；快捷键不会落穿宿主', () => {
    const view = makeFmView(ARRAY_DOC)
    const bubbled: string[] = []
    const onKey = (e: KeyboardEvent) => bubbled.push(e.key)
    window.addEventListener('keydown', onKey)
    clickEditButton(view)
    pressKey('Tab')
    expect(draft().state.doc.line(1).text).toBe('  tags:')
    pressKey('Tab', { shiftKey: true })
    expect(draft().state.doc.line(1).text).toBe('tags:')
    const end = draft().state.doc.line(2).to
    draft().dispatch({ selection: { anchor: end } })
    pressKey('Enter')
    expect(draft().state.doc.line(3).text).toBe('  ')
    setDraft('tags:\n  - updated')
    pressKey('s', { ctrlKey: true })
    expect(view.state.doc.toString()).toBe(ARRAY_DOC)
    pressKey('Enter', { ctrlKey: true })
    expect(popoverEl()).toBeNull()
    expect(view.state.doc.toString()).toBe('---\ntags:\n  - updated\n---\n\n正文。\n')
    expect(bubbled).not.toContain('s')
    window.removeEventListener('keydown', onKey)
    view.destroy()
  })

  it('撤销回基线算未修改；无撤销记录时 Mod-Z/Mod-Y 也不冒泡', () => {
    const view = makeFmView(FM_DOC)
    clickEditButton(view)
    const bubble = vi.fn()
    window.addEventListener('keydown', bubble)
    pressKey('z', { ctrlKey: true })
    pressKey('y', { ctrlKey: true })
    setDraft('count: 8')
    pressKey('z', { ctrlKey: true })
    expect(draft().state.doc.toString()).toBe('title: hello\ncount: 3')
    pressKey('z', { ctrlKey: true, shiftKey: true })
    expect(draft().state.doc.toString()).toBe('count: 8')
    pressKey('z', { ctrlKey: true })
    expect(bubble).not.toHaveBeenCalled()
    window.removeEventListener('keydown', bubble)
    outside()
    expect(popoverEl()).toBeNull()
    expect(view.state.doc.toString()).toBe(FM_DOC)
    view.destroy()
  })

  it('有改动时外部变更不覆写草稿，重载重设正文、基线与撤销栈', () => {
    const view = makeFmView(FM_DOC)
    clickEditButton(view)
    setDraft('title: draft')
    view.dispatch({ changes: { from: FM_DOC.indexOf('hello'), insert: 'new ' } })
    expect(draft().state.doc.toString()).toBe('title: draft')
    expect(popoverEl()!.querySelector('.vsidian-fm-pop-conflict')!.textContent).toContain('文档已在外部变更')
    clickPopoverButton('save')
    expect(popoverEl()).not.toBeNull()
    expect(view.state.doc.toString()).toContain('title: new hello')
    clickPopoverButton('reload')
    expect(draft().state.doc.toString()).toBe('title: new hello\ncount: 3')
    pressKey('z', { ctrlKey: true })
    expect(draft().state.doc.toString()).toBe('title: new hello\ncount: 3')
    expect(popoverEl()!.querySelector('.vsidian-fm-pop-conflict')!.hasAttribute('hidden')).toBe(true)
    pressKey('Escape')
    expect(popoverEl()).toBeNull()
    view.destroy()
  })

  it('外部只改 Markdown 正文时可保留并保存草稿，不覆写正文', () => {
    const view = makeFmView(FM_DOC)
    clickEditButton(view)
    setDraft('title: draft')
    view.dispatch({ changes: { from: FM_DOC.length, insert: '外部正文' } })
    expect(popoverEl()!.querySelector('.vsidian-fm-pop-conflict')!.hasAttribute('hidden')).toBe(false)
    clickPopoverButton('save')
    expect(popoverEl()).toBeNull()
    expect(view.state.doc.toString()).toBe('---\ntitle: draft\n---\n\n正文段落。\n外部正文')
    view.destroy()
  })

  it.each([true, false])('外部降级丢失锚点：仅未保存草稿保留；头区删除则关闭（dirty=%s）', (dirty) => {
    const view = makeFmView(FM_DOC)
    clickEditButton(view)
    if (dirty) setDraft('title: draft')
    view.dispatch({ changes: { from: FM_DOC.indexOf('count'), insert: 'outer:\n  child: 4\n' } })
    expect(view.contentDOM.querySelector('.vsidian-fm-edit')).toBeNull()
    expect(popoverEl() !== null).toBe(dirty)
    if (dirty) {
      expect(draft().state.doc.toString()).toBe('title: draft')
      expect(popoverEl()!.querySelector('.vsidian-fm-pop-conflict')!.hasAttribute('hidden')).toBe(false)
    }
    view.dispatch({ changes: { from: 0, to: view.state.doc.toString().indexOf('\n\n正文') + 1 } })
    expect(popoverEl()).toBeNull()
    view.destroy()
  })

  it('头部删除按钮 2.5 秒退回图标；确认删除时无需确认草稿', () => {
    const view = makeFmView('---\ncount: 3\n---\n正文')
    const remove = view.contentDOM.querySelector<HTMLButtonElement>('.vsidian-fm-delete')!
    expect(remove.nextElementSibling?.className).toBe('vsidian-fm-edit')
    vi.useFakeTimers()
    try {
      remove.click()
      expect(remove.classList.contains('vsidian-fm-delete-armed')).toBe(true)
      expect(remove.textContent).toBe('确认删除')
      expect(view.state.doc.toString()).toContain('count: 3')
      vi.advanceTimersByTime(2500)
      expect(remove.classList.contains('vsidian-fm-delete-armed')).toBe(false)
      expect(remove.querySelector('svg')).not.toBeNull()
      clickEditButton(view)
      setDraft('count: 7')
      remove.click()
      expect(confirmIsOpen()).toBe(false)
      remove.click()
      expect(popoverEl()).toBeNull()
      expect(view.state.doc.toString()).toBe('正文')
    } finally {
      vi.useRealTimers()
      view.destroy()
    }
  })

  it('删除闭合行后的换行（fromA === fm.end）当笔降级，卡片不残留', () => {
    const view = makeFmView(FM_DOC, FM_DOC.length)
    expect(view.contentDOM.querySelectorAll('.vsidian-fm-row').length).toBeGreaterThan(0)
    const closeMark = FM_DOC.indexOf('---\n\n正文段落')
    expect(closeMark).toBeGreaterThan(0)
    // 删闭合行行尾起两个换行（fromA === fm.end）：正文直接贴上 ---，头区
    // 失效——边界差一曾使该笔不触发头区重析，卡片按过期区间残留
    view.dispatch({ changes: { from: closeMark + 3, to: closeMark + 5 } })
    expect(view.contentDOM.querySelectorAll('.vsidian-fm-row')).toHaveLength(0)
    expect(view.contentDOM.querySelectorAll('.vsidian-fm-card-line')).toHaveLength(0)
    view.destroy()
  })

})

describe('出站链路（控制器级）', () => {
  it('仅保存与删除触发写回，分别一笔宿主编辑且可撤销', async () => {
    const linked = await setupLinked(FM_DOC)
    const view = linked.controller.getView()!
    clickEditButton(view)
    setDraft('title: hello world\ncount: 3')
    expect(linked.doc.applyCalls).toHaveLength(0)
    clickPopoverButton('save')
    await settle()
    expect(linked.doc.getText()).toContain('title: hello world')
    expect(linked.doc.applyCalls).toHaveLength(1)
    expect(linked.doc.applyCalls[0]).toHaveLength(1)
    expect(view.contentDOM.querySelectorAll('.vsidian-fm-row')).toHaveLength(2)
    const remove = view.contentDOM.querySelector<HTMLButtonElement>('.vsidian-fm-delete')!
    remove.click()
    expect(linked.doc.applyCalls).toHaveLength(1)
    remove.click()
    await settle()
    expect(linked.doc.getText()).toBe('\n正文段落。\n')
    expect(linked.doc.applyCalls).toHaveLength(2)
    expect(linked.doc.applyCalls[1]).toHaveLength(1)
    await linked.doc.undo()
    await settle()
    expect(view.state.doc.toString()).toContain('title: hello world')
    linked.controller.dispose()
  })

  it('外部变更同步：宿主侧改头区值，webview 卡片与打开中的浮层同步刷新', async () => {
    const linked = await setupLinked(FM_DOC)
    const view = linked.controller.getView()!
    clickEditButton(view)
    expect(draft().state.doc.line(1).text).toBe('title: hello')
    linked.doc.content = FM_DOC.replace('hello', 'changed')
    linked.doc.ver++
    linked.session.handleDocChanged(
      [{ offset: FM_DOC.indexOf('hello'), length: 5, text: 'changed' }],
      linked.doc.ver,
    )
    await settle()
    expect(view.state.doc.toString()).toContain('title: changed')
    expect(view.contentDOM.querySelector('.vsidian-fm-value')?.textContent).toBe('changed')
    expect(view.contentDOM.querySelectorAll('.vsidian-fm-row')).toHaveLength(2)
    // 无草稿时保留浮层，源码与基线跟随外部变更。
    expect(popoverEl()).not.toBeNull()
    expect(draft().state.doc.line(1).text).toBe('title: changed')
    pressKey('Escape')
    expect(popoverEl()).toBeNull()
    linked.controller.dispose()
  })
})

describe('卡片折叠（与代码块同交互：整卡头部热区 + 右上折叠按钮）', () => {
  it('展开态：标题栏带折叠 chevron（可收起提示、aria-expanded）；修改按钮在场', () => {
    const view = makeFmView(FM_DOC)
    const fold = view.contentDOM.querySelector<HTMLButtonElement>('.vsidian-fm-fold')
    if (!fold) throw new Error('折叠 chevron 不在场')
    expect(fold.classList.contains('vsidian-fm-fold-collapsed')).toBe(false)
    expect(fold.getAttribute('aria-expanded')).toBe('true')
    expect(fold.getAttribute('data-tooltip')).toContain('折叠')
    expect(view.contentDOM.querySelector('.vsidian-fm-edit')).not.toBeNull()
    expect(view.contentDOM.querySelectorAll('.vsidian-fm-row').length).toBeGreaterThan(0)
    view.destroy()
  })

  it('点 chevron 折叠：行级收起类上首行、键值行从 DOM 消失、修改按钮让位、文档字节不变', () => {
    const view = makeFmView(FM_DOC)
    const fold = view.contentDOM.querySelector<HTMLButtonElement>('.vsidian-fm-fold')!
    fold.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    const line = view.contentDOM.querySelector('.vsidian-fm-card-folded')
    expect(line, '首围栏行应携带收起类').not.toBeNull()
    expect(view.contentDOM.querySelectorAll('.vsidian-fm-row')).toHaveLength(0)
    expect(view.contentDOM.querySelector('.vsidian-fm-edit')).toBeNull()
    const collapsedBtn = view.contentDOM.querySelector<HTMLButtonElement>('.vsidian-fm-fold')!
    expect(collapsedBtn.classList.contains('vsidian-fm-fold-collapsed')).toBe(true)
    expect(collapsedBtn.getAttribute('aria-expanded')).toBe('false')
    expect(collapsedBtn.getAttribute('data-tooltip')).toContain('展开')
    // 折叠是视图态：零写回
    expect(view.state.doc.toString()).toBe(FM_DOC)
    // 标题栏仍在场（折叠的承载面）
    expect(view.contentDOM.querySelector('.vsidian-fm-header')).not.toBeNull()
    view.destroy()
  })

  it('再点展开：键值行恢复、收起类消失', () => {
    const view = makeFmView(FM_DOC)
    const fold = view.contentDOM.querySelector<HTMLButtonElement>('.vsidian-fm-fold')!
    fold.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    view.contentDOM.querySelector<HTMLButtonElement>('.vsidian-fm-fold')!
      .dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    expect(view.contentDOM.querySelector('.vsidian-fm-card-folded')).toBeNull()
    expect(view.contentDOM.querySelectorAll('.vsidian-fm-row').length).toBeGreaterThan(0)
    expect(view.contentDOM.querySelector('.vsidian-fm-edit')).not.toBeNull()
    view.destroy()
  })

  it('标题栏空白热区点击切换折叠；按钮点击不冒泡触发热区', () => {
    const view = makeFmView(FM_DOC)
    // 热区：点击标题文字（非按钮）同样折叠
    const title = view.contentDOM.querySelector<HTMLElement>('.vsidian-fm-header-title')!
    title.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    expect(view.contentDOM.querySelector('.vsidian-fm-card-folded')).not.toBeNull()
    // 展开：热区再点一次
    view.contentDOM.querySelector<HTMLElement>('.vsidian-fm-header-title')!
      .dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    expect(view.contentDOM.querySelector('.vsidian-fm-card-folded')).toBeNull()
    // 修改按钮点击只开浮层，不折叠（按钮 stopPropagation 不冒泡到热区）
    clickEditButton(view)
    expect(popoverEl()).not.toBeNull()
    expect(view.contentDOM.querySelector('.vsidian-fm-card-folded')).toBeNull()
    view.destroy()
  })

  it('折叠时打开中的 Popover 自动关闭', () => {
    const view = makeFmView(FM_DOC)
    clickEditButton(view)
    expect(popoverEl()).not.toBeNull()
    view.contentDOM.querySelector<HTMLButtonElement>('.vsidian-fm-fold')!
      .dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    expect(popoverEl()).toBeNull()
    view.destroy()
  })

  it('折叠态下外部同步改头区：卡片随新值重建（fmTouched 区间覆盖旧收起装饰），折叠视图态保持', async () => {
    const linked = await setupLinked(FM_DOC)
    const view = linked.controller.getView()!
    view.contentDOM.querySelector<HTMLButtonElement>('.vsidian-fm-fold')!
      .dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    expect(view.contentDOM.querySelector('.vsidian-fm-card-folded')).not.toBeNull()
    linked.doc.content = FM_DOC.replace('hello', 'changed')
    linked.doc.ver++
    linked.session.handleDocChanged(
      [{ offset: FM_DOC.indexOf('hello'), length: 5, text: 'changed' }],
      linked.doc.ver,
    )
    await settle()
    // 外部同步走 docChanged 路径重建头区装饰——若该路径漏传折叠态，
    // 卡片会被重建展开（rows 复现），此处钉住「重建仍收起」
    expect(view.state.doc.toString()).toContain('title: changed')
    expect(view.contentDOM.querySelector('.vsidian-fm-card-folded')).not.toBeNull()
    expect(view.contentDOM.querySelectorAll('.vsidian-fm-row')).toHaveLength(0)
    linked.controller.dispose()
  })

  it('折叠态下编辑致降级再恢复：卡片回归且收起态自然复现（fmFoldField 不随降级重置）', () => {
    const view = makeFmView(FM_DOC)
    view.contentDOM.querySelector<HTMLButtonElement>('.vsidian-fm-fold')!
      .dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    // 改坏头区（嵌套块值）→ 降级源码，无卡片可折叠
    const bad = 'nested:\n  k: 1\n'
    view.dispatch({ changes: { from: 4, to: 4, insert: bad } })
    expect(view.contentDOM.querySelector('.vsidian-fm-header')).toBeNull()
    expect(view.contentDOM.querySelectorAll('.vsidian-fm-row')).toHaveLength(0)
    // 恢复合法 → 卡片回归且仍收起
    view.dispatch({ changes: { from: 4, to: 4 + bad.length, insert: '' } })
    expect(view.contentDOM.querySelector('.vsidian-fm-header')).not.toBeNull()
    expect(view.contentDOM.querySelector('.vsidian-fm-card-folded')).not.toBeNull()
    expect(view.contentDOM.querySelectorAll('.vsidian-fm-row')).toHaveLength(0)
    view.destroy()
  })

  it('折叠态下 undo 恢复的选区落头区被兜底弹出（折叠不影响引导兜底）', async () => {
    const view = makeFmView(FM_DOC, FM_DOC.length)
    const worldAt = FM_DOC.indexOf('hello')
    // Popover 式写回（无选区）后折叠
    view.dispatch({ changes: { from: worldAt, to: worldAt + 5, insert: 'world' } })
    view.contentDOM.querySelector<HTMLButtonElement>('.vsidian-fm-fold')!
      .dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    // undo 恢复（豁免 filter），恢复选区落头区 → 微任务兜底弹出闭合行后
    view.dispatch({
      changes: { from: worldAt, to: worldAt + 5, insert: 'hello' },
      selection: { anchor: worldAt + 2 },
      userEvent: 'undo',
    })
    expect(view.state.doc.toString()).toBe(FM_DOC)
    await new Promise((r) => setTimeout(r, 0))
    expect(view.state.selection.main.head).toBe(BODY_START)
    // 弹出后折叠态保持
    expect(view.contentDOM.querySelector('.vsidian-fm-card-folded')).not.toBeNull()
    view.destroy()
  })

  it('表格组合预览期间折叠：折叠态即时物化，settled 后展开路径正常收敛', () => {
    const doc = ['---', 'title: hello', 'count: 3', '---', '', '| a | b |', '| --- | --- |', '| 1 | 2 |', ''].join('\n')
    const view = makeFmView(doc, doc.length)
    // 模拟单元格 IME 组合期候选插入（tableEditing 组合路径同款注解事务）：
    // 装饰平移 + 组合冻结（compositionPreview 置位）
    const cellAt = doc.indexOf('| 1')
    view.dispatch({
      changes: { from: cellAt + 2, insert: 'x' },
      annotations: tableCompositionPreview.of(true),
    })
    // 组合未结算时折叠（热区 effect 事务）：收起态即时物化，且冻结标志
    // 不得被折叠分支提前解除（解除归 settled/正常写事务）
    view.contentDOM.querySelector<HTMLButtonElement>('.vsidian-fm-fold')!
      .dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    expect(view.contentDOM.querySelector('.vsidian-fm-card-folded')).not.toBeNull()
    expect(view.contentDOM.querySelectorAll('.vsidian-fm-row')).toHaveLength(0)
    // 组合结算（settled 选区事务）：以最终文档重算，折叠态保持
    view.dispatch({
      selection: EditorSelection.cursor(doc.length + 1),
      annotations: tableCompositionSettled.of(true),
    })
    expect(view.contentDOM.querySelector('.vsidian-fm-card-folded')).not.toBeNull()
    // 结算后展开：正常路径完全收敛
    view.contentDOM.querySelector<HTMLButtonElement>('.vsidian-fm-fold')!
      .dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    expect(view.contentDOM.querySelector('.vsidian-fm-card-folded')).toBeNull()
    expect(view.contentDOM.querySelectorAll('.vsidian-fm-row').length).toBeGreaterThan(0)
    view.destroy()
  })
})
