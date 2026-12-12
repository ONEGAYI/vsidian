import { EditorSelection, StateEffect, StateField } from '@codemirror/state'
import { Decoration, EditorView, WidgetType } from '@codemirror/view'
import { WebviewSyncController } from '../../src/webview/syncController'
import { isWebviewToHost, type WebviewToHost } from '../../src/shared/protocol'
import { computeGitGutterDiff, type GitGutterResult } from '../../src/shared/gitGutterDiff'
import { installLocale } from '../../src/shared/i18n'
import { en } from '../../src/shared/locales/en'
import '../../src/webview/main.css'
import '../../src/webview/editorThemes.css'
import 'katex/dist/katex.min.css'

installLocale('en', en)
const messages: WebviewToHost[] = []
let reported: Extract<WebviewToHost, { kind: 'view.state' }> | undefined
const controller = new WebviewSyncController({
  postMessage(message) {
    if (!isWebviewToHost(message)) return
    if (message.kind === 'view.state') reported = message
    if (message.kind === 'htmlResource.request' || message.kind === 'image.request') messages.push(message)
    if (message.kind === 'htmlResource.request' && message.url === './stage-picture.svg') {
      queueMicrotask(() => controller.handleHostMessage({ kind: 'htmlResource.result', reqId: message.reqId,
        ok: true, url: new URL('/picture.svg', location.href).href }))
    }
    if (message.kind === 'minimap.width.set' || message.kind === 'keybindings.execute') messages.push(message)
  },
  getState: () => undefined,
  setState() {},
})
controller.mount(document.querySelector<HTMLElement>('#app')!)
const host = (message: unknown) => controller.handleHostMessage(message)
const view = controller.getView()!
let settings: Record<string, unknown> = { 'editor.lineNumbers': false }
let gitGeneration = 0
function publishGit(lines: GitGutterResult, sessionId = 'minimap') {
  host({ kind: 'gitGutter.update', sessionId, documentVersion: 1, generation: ++gitGeneration, lines })
}
let snippetVersion = 0
let snippetUrl: string | undefined

// 一个只有测试知道外观的普通 CM6 widget，地图不接收它的类名或种类。
class Specimen extends WidgetType {
  toDOM(): HTMLElement {
    const box = document.createElement('div')
    box.dataset['specimen'] = 'true'
    box.style.cssText = 'box-sizing:border-box;height:216px;padding:12px;background:rgb(25,111,103);color:white'
    const cap = document.createElement('div')
    cap.textContent = 'Signal lab · preview specimen'
    cap.style.cssText = 'height:35px;font-size:23px'
    const canvas = document.createElement('canvas')
    canvas.setAttribute('aria-hidden', 'true')
    canvas.width = 165
    canvas.height = 120
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = 'rgb(247,125,53)'
    ctx.fillRect(0, 0, 165, 120)
    box.append(cap, canvas)
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    svg.setAttribute('viewBox', '0 0 180 120')
    svg.setAttribute('width', '180')
    svg.setAttribute('height', '120')
    svg.style.color = 'rgb(182,97,223)'
    svg.innerHTML = '<rect x="16" y="4" width="150" height="106" rx="13" fill="currentColor"/>'
    box.append(svg)
    return box
  }
}

Object.assign(window, {
  minimapFixture: {
    git: publishGit,
    gitDiff(baseline: string) {
      publishGit(computeGitGutterDiff(baseline, baseline, view.state.doc.toString()))
    },
    init(text: string, sessionId = 'minimap') {
      host({ kind: 'init', sessionId, docUri: 'file:///' + sessionId + '.md', version: 1, text })
      host({ kind: 'settings.snapshot', values: settings })
    },
    settings(patch: Record<string, unknown>) {
      settings = { ...settings, ...patch }
      host({ kind: 'settings.changed', values: settings })
    },
    snippet(css: string | null) {
      if (snippetUrl) URL.revokeObjectURL(snippetUrl)
      snippetUrl = css ? URL.createObjectURL(new Blob([css], { type: 'text/css' })) : undefined
      host({ kind: 'snippets.snapshot', version: ++snippetVersion,
        snippets: snippetUrl ? [{ name: 'Minimap.css', uri: snippetUrl }] : [] })
    },
    paint() {
      host({ kind: 'view.state.request' })
      return reported?.paint?.minimap
    },
    mode(mode: 'live' | 'reading') { host({ kind: 'view.mode.set', mode }) },
    cursor(line: number) {
      view.dispatch({ selection: EditorSelection.cursor(view.state.doc.line(line).from) })
      view.focus()
    },
    replaceLine(line: number, text: string) {
      const { from, to } = view.state.doc.line(line)
      view.dispatch({ changes: { from, to, insert: text } })
    },
    specimen(line: number) {
      const field = StateField.define({
        create(state) {
          const { from, to } = state.doc.line(line)
          return Decoration.set([Decoration.replace({ widget: new Specimen(), block: true }).range(from, to)])
        },
        update(value, tr) { return value.map(tr.changes) },
        provide: field => EditorView.decorations.from(field),
      })
      view.dispatch({ effects: StateEffect.appendConfig.of(field) })
    },
    readingSpecimen(line: number) {
      const el = document.querySelector(
        '.vsidian-editor-row > .vsidian-view-reading > [data-vsidian-src-start="' + view.state.doc.line(line).from + '"]',
      )
      if (!el) return false
      el.replaceChildren(new Specimen().toDOM())
      return true
    },
    focus() { view.focus() },
    foldTitle() { host({ kind: 'ui.command', op: 'headingToggleFold' }) },
    bindToggle() { host({ kind: 'keybindings.changed', overrides: { toggleMinimap: ['ctrl+alt+m'] } }) },
    sent() { return messages },
    docLength() { return view.state.doc.length },
    selection() { return view.state.selection.toJSON() },
    lineTop(line: number) { return view.lineBlockAt(view.state.doc.line(line).from).top },
    lineRect(line: number) {
      const dom = view.domAtPos(view.state.doc.line(line).from).node
      const rect = (dom instanceof Element ? dom : dom.parentElement)?.closest('.cm-line')?.getBoundingClientRect()
      return rect?.toJSON()
    },
  },
})
