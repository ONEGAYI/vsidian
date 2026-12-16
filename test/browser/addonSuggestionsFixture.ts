// 复用联想编辑器夹具的真实输入、ack 和宿主撤销回流，组件通过生产装载器注册。
import * as state from '@codemirror/state'
import * as view from '@codemirror/view'
import * as language from '@codemirror/language'
import type { AddonPageOutbound } from '../../src/shared/addonPage'
import { installAddonPageLoader, addonCm6LanguageSubset } from '../../src/webview/addonPageLoader'
import { AddonViewRegistry } from '../../src/webview/addonViews'
import { AddonCommandsRuntime } from '../../src/webview/addonCommands'
import { controller, hostMessages } from './wikilinkSuggestFixture'

const addonViews = new AddonViewRegistry()
controller.attachAddonViews(addonViews)
const outbound: AddonPageOutbound[] = []
const loader = installAddonPageLoader({
  page: 'editor', cm6: { state, view, language: addonCm6LanguageSubset(language) },
  attachExtensions: (extensions) => controller.reconfigureAddonExtensions(extensions),
  addonViews, addonSuggestions: controller.addonSuggestions,
  addonCommands: new AddonCommandsRuntime({ report: () => {} }),
  send: (message) => outbound.push(message),
})
const addonId = 'vsidian-test-fixture.emoji'
Object.assign(window, {
  loadEmoji: (scriptUri: string, generation = 1, experimental?: string[]) =>
    loader.load({ addonId, generation, page: 'editor', scriptUri, cssUris: [], experimental }),
  unloadEmoji: (generation = 1) => loader.unload(addonId, generation),
  suggestionEdits: () => hostMessages.filter(m => (m as { kind?: string }).kind === 'edit.request').length,
  switchMode: (mode: 'live' | 'reading') => controller.handleHostMessage({ kind: 'view.mode.set', mode }),
  suggestionFaults: () => outbound.filter(m => m.type === 'addon.faulted'),
  suggestionRequests: (topic: string) => outbound.flatMap(m =>
    m.type === 'addon.channel.request' && m.topic === topic ? [m.payload] : []),
  replySuggestion(topic: string, payload: string, result: string[]) {
    const i = outbound.findIndex(m => m.type === 'addon.channel.request' && m.topic === topic && m.payload === payload)
    if (i < 0) throw new Error('missing request: ' + topic + ' ' + payload)
    const [request] = outbound.splice(i, 1)
    if (request.type !== 'addon.channel.request') throw new Error('wrong request type')
    loader.handleDirective({ type: 'addon.channel.reply', addonId, generation: request.generation,
      requestId: request.requestId, outcome: { ok: true, result } })
  },
  suggestionPaint() {
    controller.handleHostMessage({ kind: 'view.state.request' })
    const message = hostMessages.at(-1) as { paint?: { suggestions?: unknown } }
    return message.paint?.suggestions
  },
  lastEdit: () => [...hostMessages].reverse().find(m => (m as { kind: string }).kind === 'edit.request'),
  disposeEditor: () => controller.dispose(),
})
