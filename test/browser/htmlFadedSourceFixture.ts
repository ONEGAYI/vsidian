// #743 源码淡显的浏览器回归装配：生产 webview 控制器 + 伪造宿主桥（设置经
// settings.snapshot 消息热应用——与真实宿主同一入口；嵌入笔记经共享的最小宿主
// 应答供给）。验证面：开关关时零副本、开后隐身片段（块级/行内/缩进多行/长行）
// 有淡显副本且绘制层属性正确（计算透明度、编辑器字体、pre-wrap、随可读行宽
// 折行）、有可见输出的片段不淡显、点击副本与编辑按钮同源、键盘移入显形、设置
// 热切换、阅读模式无副本、嵌入卡片内部 Live 与主正文一致生效且开关切换零写回。
import { WebviewSyncController, type VsCodeBridge } from '../../src/webview/syncController'
import type { SettingsPayload } from '../../src/shared/settings'
import type { WebviewToHost } from '../../src/shared/protocol'
import { bootLocaleFromDocument } from '../../src/webview/localeBoot'
import { fakeEmbedTarget, handleFakeEmbedHost, type FakeEmbedTarget } from './embedFakeHost'
import '../../src/webview/main.css'

bootLocaleFromDocument()

const sent: WebviewToHost[] = []
/** 嵌入笔记权威模型（目标名 → 全文），由测试经 initFadedEmbedDoc 注入 */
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
controller.mount(document.getElementById('app')!)

Object.assign(window, {
  /** 装载文档（重复调用即替换——各组场景之间复位） */
  initFadedDoc(text: string) {
    controller.handleHostMessage({
      kind: 'init',
      sessionId: 'faded-743-itest',
      docUri: 'file:///d%3A/notes/f743-faded.md',
      version: 1,
      text,
    })
  },
  /** 装载含嵌入卡的主文档：先注入嵌入笔记内容，再 init 主文档（嵌入卡随后创建） */
  initFadedEmbedDoc(text: string, embedText: string) {
    targets.set('目标B', fakeEmbedTarget('目标B', embedText))
    controller.handleHostMessage({
      kind: 'init',
      sessionId: 'faded-743-itest',
      docUri: 'file:///d%3A/notes/f743-embed.md',
      version: 1,
      text,
    })
  },
  /** 设置热应用（与宿主 settings.snapshot 同一入口：主 Live 与嵌入内部 Live 同批） */
  applyFadedSettings(values: SettingsPayload) {
    controller.handleHostMessage({ kind: 'settings.snapshot', values })
  },
  setFadedMode(mode: 'live' | 'reading') {
    controller.handleHostMessage({ kind: 'view.mode.set', mode })
  },
  readFadedSel() {
    const view = controller.getView()!
    const { from, to, empty } = view.state.selection.main
    return { doc: view.state.doc.toString(), from, to, empty, focused: view.hasFocus }
  },
  setFadedCursor(pos: number) {
    const view = controller.getView()!
    view.dispatch({ selection: { anchor: pos, head: pos } })
    view.focus()
  },
  /** 出站消息观测（零写回断言） */
  sentFaded(): WebviewToHost[] {
    return sent.slice()
  },
})
