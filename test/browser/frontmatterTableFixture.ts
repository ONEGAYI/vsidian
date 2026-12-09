// #140：浏览器使用真实控制器和迷你编辑器；桥仅记录宿主消息。
import { WebviewSyncController } from '../../src/webview/syncController'
import type { WebviewToHost } from '../../src/shared/protocol'
import { fakeEmbedTarget, handleFakeEmbedHost, type FakeEmbedTarget } from './embedFakeHost'
import { installLocale } from '../../src/shared/i18n'
import { zhCn } from '../../src/shared/locales/zh-cn'
import { EditorView, keymap } from '@codemirror/view'
import { defaultKeymap } from '@codemirror/commands'
import '../../src/webview/main.css'

// 装配生产中文包：标题栏/按钮文案与字典同源（t() 断言依据）
installLocale('zh-cn', zhCn)


// 桥接 stub：累计出站消息（edit.request 断言依据；生产链路由宿主消费）
const sent: unknown[] = []
const targets = new Map<string, FakeEmbedTarget>()
const bubbledKeys: string[] = []
window.addEventListener('keydown', (event) => {
  if ((event.ctrlKey || event.metaKey) && ['z', 'y', 's'].includes(event.key.toLowerCase())) {
    bubbledKeys.push(event.key)
  }
})
const controller = new WebviewSyncController({
  postMessage(message) {
    sent.push(message)
    if (targets.size > 0) queueMicrotask(() => handleFakeEmbedHost(controller, targets, message as WebviewToHost))
  },
  getState() {
    return undefined
  },
  setState() {},
})
controller.mount(document.getElementById('app')!, [keymap.of(defaultKeymap)])
Object.assign(window, {
  controller,
  initFmDoc(text: string, mode: 'live' | 'reading') {
    controller.handleHostMessage({ kind: 'init', sessionId: 'fm-table',
      docUri: 'file:///fm.md', version: 1, text })
    if (mode === 'reading') {
      controller.handleHostMessage({ kind: 'view.mode.set', mode: 'reading' })
    }
  },
  fmDoc() {
    return controller.getView()!.state.doc.toString()
  },
  fmHead() {
    return controller.getView()!.state.selection.main.head
  },
  fmSent() {
    return sent
  },
  fmExternal(offset: number, length: number, text: string, version: number) {
    controller.handleHostMessage({ kind: 'doc.changed', version, origin: 'external',
      changes: [{ offset, length, text }] })
  },
  fmDraft() {
    const el = document.querySelector<HTMLElement>('.vsidian-fm-popover .cm-editor')
    const draft = el && EditorView.findFromDOM(el)
    return draft && {
      text: draft.state.doc.toString(),
      line: draft.state.doc.lineAt(draft.state.selection.main.head).number,
    }
  },
  initFmReferences(text: string) {
    targets.set('yaml-target', fakeEmbedTarget('yaml-target', text))
    controller.handleHostMessage({ kind: 'init', sessionId: 'fm-ref', docUri: 'file:///fm.md',
      version: 1, text: '[[yaml-target]]\n\n![[yaml-target]]\n' })
    controller.handleHostMessage({ kind: 'view.mode.set', mode: 'reading' })
  },
  fmReading() {
    controller.handleHostMessage({ kind: 'view.mode.set', mode: 'reading' })
  },
  fmBubbledKeys() {
    return bubbledKeys
  },
  fmTheme(theme: 'light' | 'dark') {
    const dark = theme === 'dark'
    document.body.classList.toggle('vscode-dark', dark)
    document.body.classList.toggle('vscode-light', !dark)
    const variables = {
      '--vscode-editor-foreground': dark ? '#d4d4d4' : '#24292f',
      '--vscode-editor-background': dark ? '#1e1e1e' : '#ffffff',
      '--vscode-descriptionForeground': dark ? '#ababab' : '#59636e',
      '--vscode-panel-border': dark ? '#474747' : '#d0d7de',
      '--vscode-focusBorder': dark ? '#75beff' : '#0969da',
      '--vscode-button-background': dark ? '#0e639c' : '#0969da',
      '--vscode-button-foreground': '#ffffff',
      '--vscode-button-secondaryBackground': dark ? '#3a3d41' : '#eaeef2',
      '--vscode-button-secondaryForeground': dark ? '#dddddd' : '#24292f',
      '--vscode-errorForeground': dark ? '#f48771' : '#cf222e',
    }
    for (const [key, value] of Object.entries(variables)) document.body.style.setProperty(key, value)
  },
  /** Popover 开态（真实 DOM 在场判定） */
  fmPopoverOpen() {
    return document.querySelector('.vsidian-fm-popover') !== null
  },
})
