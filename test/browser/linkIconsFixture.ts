// 链接前置图标浏览器夹具：装配生产 webview 控制器 + 真实 main.css；
// 宿主门控/受限抓取由单元测试钉住，此处模拟宿主回包（本地 stat 自动应答、
// 网络站点图标由用例显式回包）以验证真实 Chromium 下的绘制层、点击、右键
// 菜单、设置热切换与阅读复制。
import { WebviewSyncController, type VsCodeBridge } from '../../src/webview/syncController'
import type { LinkIconsPaintProbe, WebviewToHost } from '../../src/shared/protocol'
import { isHostToWebview } from '../../src/shared/protocol'
import type { SettingsPayload } from '../../src/shared/settings'
import { bootLocaleFromDocument } from '../../src/webview/localeBoot'
import { installTooltipCard } from '../../src/webview/tooltipCard'
import { keymap } from '@codemirror/view'
import { defaultKeymap } from '@codemirror/commands'
import '../../src/webview/main.css'

bootLocaleFromDocument()
installTooltipCard()

const DOC_URI = 'file:///d%3A/notes/%E9%93%BE%E6%8E%A5.md'
const sent: WebviewToHost[] = []
type LocalResponse =
  | { ok: true; targetKind: 'file' | 'dir'; name: string }
  | { ok: false }

let currentSettings: SettingsPayload = {
  'link.icons': true,
  'link.webIcons': true,
  'hover.enabled': false,
  'hover.liveDirect': false,
}
let localResponses: Record<string, LocalResponse> = {}
let imageResponseSrc: string | undefined
let lastLinkIconsPaint: LinkIconsPaintProbe | undefined

const controller = new WebviewSyncController({
  getState: () => undefined,
  setState: () => {},
  postMessage(message) {
    const outbound = message as WebviewToHost
    sent.push(outbound)
    if (outbound.kind === 'view.state') {
      lastLinkIconsPaint = outbound.paint?.linkIcons
    }
    if (outbound.kind === 'settings.get') {
      queueMicrotask(() => controller.handleHostMessage({
        kind: 'settings.snapshot', values: { ...currentSettings },
      }))
    } else if (outbound.kind === 'linkIcon.local.resolve') {
      const response = localResponses[outbound.href] ?? { ok: false as const }
      queueMicrotask(() => controller.handleHostMessage({
        kind: 'linkIcon.local.result', reqId: outbound.reqId, ...response,
      }))
    } else if (outbound.kind === 'image.request' && imageResponseSrc !== undefined) {
      const src = imageResponseSrc
      queueMicrotask(() => controller.handleHostMessage({
        kind: 'image.result', reqId: outbound.reqId, ok: true, src,
      }))
    }
  },
} satisfies VsCodeBridge)

controller.mount(document.getElementById('app')!, [keymap.of(defaultKeymap)])

Object.assign(window, {
  initLinkIconDoc(text: string, mode: 'live' | 'reading' = 'live') {
    controller.handleHostMessage({
      kind: 'init', sessionId: 'link-icon', docUri: DOC_URI, version: 1, text,
    })
    if (mode !== 'live') {
      controller.handleHostMessage({ kind: 'view.mode.set', mode })
    }
  },
  setLinkIconMode(mode: 'live' | 'reading') {
    controller.handleHostMessage({ kind: 'view.mode.set', mode })
  },
  setLinkIconSettings(values: SettingsPayload) {
    currentSettings = { ...currentSettings, ...values }
    controller.handleHostMessage({ kind: 'settings.changed', values: { ...currentSettings } })
  },
  setLocalIconResponses(values: Record<string, LocalResponse>) {
    localResponses = { ...values }
  },
  setImageResponseSrc(src: string | undefined) {
    imageResponseSrc = src
  },
  respondLinkIconWeb(reqId: number, result: { ok: true; iconSrc: string } | { ok: false }) {
    controller.handleHostMessage({ kind: 'linkIcon.web.result', reqId, ...result })
  },
  linkIconSent(): WebviewToHost[] {
    return [...sent]
  },
  setLiveCursor(pos: number) {
    const view = controller.getView()
    if (view) {
      view.dispatch({ selection: { anchor: pos } })
    }
  },
  debugValidateHostMessage(message: unknown): boolean {
    return isHostToWebview(message)
  },
  probeLinkIconPaint(): LinkIconsPaintProbe | undefined {
    lastLinkIconsPaint = undefined
    controller.handleHostMessage({ kind: 'view.state.request' })
    return lastLinkIconsPaint
  },
  resetLinkIconSent() {
    sent.length = 0
  },
})
