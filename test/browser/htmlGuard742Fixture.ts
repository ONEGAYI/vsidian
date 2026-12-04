// #742 渲染区点击保护的浏览器回归装配：生产 webview 控制器 + 伪造宿主桥
// （出站消息观测——link.activate / edit.request 计数；嵌入笔记经共享的最小宿主
// 应答供给）。验证面：点击与修饰键点击不显形、内部拖选与双份格式复制（Ctrl+C
// 与右键菜单同源；菜单的剪切/粘贴与键位同一口径）、键入守卫、未聚焦首次按下、
// 原生控件与帧内交互、链接激活通道、
// 编辑按钮与行内片段不变、HTML 块内与配对容器内的嵌入卡自持交互。
import { defaultKeymap } from '@codemirror/commands'
import { keymap } from '@codemirror/view'
import { WebviewSyncController, type VsCodeBridge } from '../../src/webview/syncController'
import type { WebviewToHost } from '../../src/shared/protocol'
import { bootLocaleFromDocument } from '../../src/webview/localeBoot'
import { fakeEmbedTarget, handleFakeEmbedHost, type FakeEmbedTarget } from './embedFakeHost'
import '../../src/webview/main.css'

bootLocaleFromDocument()

/** 出站消息观测（零写回断言：edit.request 计数；链接通道：link.activate） */
const sent: WebviewToHost[] = []
/** 嵌入笔记权威模型（目标名 → 全文），由测试经 initGuardEmbedDoc 注入 */
const targets = new Map<string, FakeEmbedTarget>()

const bridge: VsCodeBridge = {
  postMessage(message) {
    sent.push(message as WebviewToHost)
    // 宿主回包经微任务延迟（真实 postMessage 异步往返，同步回包会在出站栈内重入）
    queueMicrotask(() => handleFakeEmbedHost(controller, targets, message as WebviewToHost))
  },
  getState() {
    return undefined
  },
  setState() {},
}
const controller = new WebviewSyncController(bridge)
controller.mount(document.getElementById('app')!, [keymap.of(defaultKeymap)])

/** 回归用：挂起页面主世界的 requestAnimationFrame 回调（CodeMirror 的度量靠它调度）。
 *  用来钉死「菜单打开到点击之间没有渲染帧」这类次序——渲染帧的度量会清掉 CodeMirror
 *  的「选区已变」标志，不挂起的话还焦回归只能靠时序碰运气（见 C 组） */
let heldRaf: Map<number, FrameRequestCallback> | null = null
let heldRafHandle = 1e9
const realRequestAnimationFrame = window.requestAnimationFrame.bind(window)
const realCancelAnimationFrame = window.cancelAnimationFrame.bind(window)
window.requestAnimationFrame = ((callback: FrameRequestCallback) => {
  if (heldRaf === null) return realRequestAnimationFrame(callback)
  heldRaf.set(++heldRafHandle, callback)
  return heldRafHandle
}) as typeof window.requestAnimationFrame
window.cancelAnimationFrame = ((handle: number) => {
  if (heldRaf?.delete(handle)) return
  realCancelAnimationFrame(handle)
}) as typeof window.cancelAnimationFrame
Object.assign(window, {
  /** 挂起/恢复 rAF；恢复时按登记顺序补跑挂起期间未取消的回调 */
  holdGuardRaf(on: boolean) {
    const held = heldRaf
    heldRaf = on ? new Map() : null
    if (!on) for (const callback of held?.values() ?? []) realRequestAnimationFrame(callback)
  },
  /** 装载文档（重复调用即替换——各组场景之间复位） */
  initGuardDoc(text: string) {
    sent.length = 0
    targets.clear()
    controller.handleHostMessage({
      kind: 'init',
      sessionId: 'guard-742-itest',
      docUri: 'file:///d%3A/notes/g742-guard.md',
      version: 1,
      text,
    })
  },
  /** 装载含嵌入卡的主文档：先注入嵌入笔记内容，再 init（卡片随 HTML 块渲染创建） */
  initGuardEmbedDoc(text: string, embedText: string) {
    sent.length = 0
    targets.set('目标B', fakeEmbedTarget('目标B', embedText))
    controller.handleHostMessage({
      kind: 'init',
      sessionId: 'guard-742-itest',
      docUri: 'file:///d%3A/notes/g742-embed.md',
      version: 1,
      text,
    })
  },
  /** 把卡内 Live 的折叠光标放到指定位置并聚焦卡内编辑器（经既有测试钩子——与真实聚焦同一语义） */
  focusGuardEmbed(pos: number) {
    controller.handleHostMessage({ kind: 'embed.test.focus', inner: '目标B', pos })
  },
  /** 当前 DOM 选区锚点的落点：[所在文本节点全文, 偏移]（无选区时 null） */
  domSelectionAnchor(): [string, number] | null {
    const selection = window.getSelection()
    const node = selection?.anchorNode
    return node ? [node.textContent ?? '', selection!.anchorOffset] : null
  },
  readGuardSel() {
    const view = controller.getView()!
    const { from, to, empty } = view.state.selection.main
    return { doc: view.state.doc.toString(), from, to, empty, focused: view.hasFocus }
  },
  blurGuardEditor() {
    const active = document.activeElement
    if (active instanceof HTMLElement && active !== document.body) active.blur()
  },
  /** 键盘进入入口：把折叠光标放到指定文档位置（模拟方向键移入） */
  setGuardCursor(pos: number) {
    const view = controller.getView()!
    view.dispatch({ selection: { anchor: pos, head: pos } })
    view.focus()
  },
  /** 复现真实竞态：mouseup 时让 CM6 先测量，再让浏览器发选区通知。 */
  measureGuardBeforeSelectionChange(holdKeyboardAge = false) {
    const view = controller.getView()!
    const pending = new AbortController()
    // 固定 CM6 判定“近期键盘输入”用的时钟；真实键鼠事件和 rAF 的先后照常推进。
    const now = Date.now
    if (holdKeyboardAge) {
      const keyTime = now()
      Date.now = () => keyTime
      pending.signal.addEventListener('abort', () => { Date.now = now }, { once: true })
    }
    document.addEventListener('selectionchange', (event) => event.stopImmediatePropagation(), {
      capture: true, signal: pending.signal,
    })
    view.contentDOM.addEventListener('mouseup', () => {
      try {
        view.requestMeasure()
        const held = heldRaf
        if (held === null) throw new Error('要先挂起帧，才能控制测量与选区通知的先后')
        // 几何查询内部用 measure(false)，不会下刷 DOM 选区。这里推进原本
        // 排队的真实帧，在 mouseup 中完成测量且不提前放行 selectionchange。
        for (const handle of [...held.keys()]) {
          const callback = held.get(handle)
          held.delete(handle)
          callback?.(performance.now())
        }
      } finally {
        pending.abort()
      }
    }, { once: true, signal: pending.signal })
  },
  domSelection() {
    return window.getSelection()?.toString() ?? ''
  },
  sentGuard(): WebviewToHost[] {
    return [...sent]
  },
  /** 宿主剪贴板读桥回包（菜单粘贴的纯文本桥路径——与 contextMenu 套件同款驱动） */
  answerGuardClipboardRead(reqId: number, text: string) {
    controller.handleHostMessage({ kind: 'clipboard.read.result', reqId, ok: true, text })
  },
})
