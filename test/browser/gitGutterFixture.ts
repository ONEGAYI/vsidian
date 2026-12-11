// 生产 SyncController、CM6、统一 tooltip 与真实嵌入装配；仅宿主消息由夹具代发。
import { en } from '../../src/shared/locales/en'
import { zhCn } from '../../src/shared/locales/zh-cn'
import { computeGitGutterDiff, type GitGutterResult } from '../../src/shared/gitGutterDiff'
import type { GitGutterPaintProbe, WebviewToHost } from '../../src/shared/protocol'
import type { SettingsPayload } from '../../src/shared/settings'
import { bootLocaleFromDocument, handleLocaleChangedMessage } from '../../src/webview/localeBoot'
import { WebviewSyncController } from '../../src/webview/syncController'
import { installTooltipCard } from '../../src/webview/tooltipCard'
import { fakeEmbedTarget, handleFakeEmbedHost } from './embedFakeHost'
import '../../src/webview/main.css'

bootLocaleFromDocument()
installTooltipCard()
let lastPaint: GitGutterPaintProbe | undefined
let writes = 0
const targets = new Map([['目标 B', fakeEmbedTarget('目标 B', '嵌入正文\n第二行')]])
const controller = new WebviewSyncController({
  postMessage(message) {
    const outgoing = message as WebviewToHost
    if (outgoing.kind === 'view.state') lastPaint = outgoing.paint?.gitGutter
    if (outgoing.kind === 'edit.request') writes++
    queueMicrotask(() => handleFakeEmbedHost(controller, targets, outgoing))
  },
  getState: () => undefined,
  setState() {},
})
controller.mount(document.getElementById('app')!)
let generation = 0
function publish(lines: GitGutterResult) {
  controller.handleHostMessage({ kind: 'gitGutter.update', sessionId: 'git-fixture', documentVersion: 1,
    generation: ++generation, lines })
}
Object.assign(window, {
  gitGutterFixture: {
    init(text: string) {
      controller.handleHostMessage({ kind: 'init', sessionId: 'git-fixture', version: 1,
        docUri: 'file:///d%3A/notes/main.md', text })
    },
    settings(values: SettingsPayload) {
      controller.handleHostMessage({ kind: 'settings.snapshot', values })
    },
    update: publish,
    diff(baseline: string) {
      publish(computeGitGutterDiff(baseline, baseline, controller.getView()!.state.doc.toString()))
    },
    mode(mode: 'live' | 'reading') {
      controller.handleHostMessage({ kind: 'view.mode.set', mode })
    },
    locale(lang: 'en' | 'zh-cn') {
      handleLocaleChangedMessage({ kind: 'locale.changed', lang, messages: lang === 'en' ? en : zhCn })
    },
    probe() {
      controller.handleHostMessage({ kind: 'view.state.request' })
      return lastPaint
    },
    text() { return controller.getView()?.state.doc.toString() },
    writes: () => writes,
  },
})
