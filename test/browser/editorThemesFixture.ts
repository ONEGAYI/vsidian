// 内置编辑器主题（「折光」双态）真实浏览器 fixture：
// 生产 WebviewSyncController + 生产 CSS 顺序（main.css → editorThemes.css），
// 暴露 initThemeDoc / pushSettings / setMode / locate / paint 供 Chromium 绘制层断言。
import { WebviewSyncController } from '../../src/webview/syncController'
import { keymap } from '@codemirror/view'
import { defaultKeymap } from '@codemirror/commands'
import { bootLocaleFromDocument } from '../../src/webview/localeBoot'
import type { WebviewToHost } from '../../src/shared/protocol'
import '../../src/webview/main.css'
import '../../src/webview/editorThemes.css'

bootLocaleFromDocument()
let saved: unknown
const sent: WebviewToHost[] = []
const controller = new WebviewSyncController({
  postMessage(message: WebviewToHost) { sent.push(message) },
  getState<T>() { return saved as T | undefined },
  setState(state) { saved = state },
})
controller.mount(document.getElementById('app')!, [keymap.of(defaultKeymap)])

Object.assign(window, {
  controller,
  initThemeDoc(text: string) {
    controller.handleHostMessage({ kind: 'init', sessionId: 'editor-theme', docUri: 'file:///refraction.md', version: 1, text })
  },
  pushSettings(values: Record<string, unknown>, changed = false) {
    controller.handleHostMessage({ kind: changed ? 'settings.changed' : 'settings.snapshot', values })
  },
  setThemeMode(mode: 'live' | 'reading') {
    controller.handleHostMessage({ kind: 'view.mode.set', mode })
  },
  locateTheme(offset: number) {
    controller.handleHostMessage({ kind: 'view.locate', offset })
  },
  collectThemePaint() {
    const before = sent.length
    controller.handleHostMessage({ kind: 'view.state.request' })
    const state = sent.slice(before).find((m): m is Extract<WebviewToHost, { kind: 'view.state' }> => m.kind === 'view.state')
    return state?.paint ?? null
  },
})
