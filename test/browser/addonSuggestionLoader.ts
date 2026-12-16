// 主文与嵌入夹具共用生产页面入口；只替换宿主消息收集器。
import * as state from '@codemirror/state'
import * as view from '@codemirror/view'
import * as language from '@codemirror/language'
import type { AddonPageOutbound } from '../../src/shared/addonPage'
import { installAddonPageLoader, addonCm6LanguageSubset } from '../../src/webview/addonPageLoader'
import { AddonViewRegistry } from '../../src/webview/addonViews'
import { AddonCommandsRuntime } from '../../src/webview/addonCommands'
import type { WebviewSyncController } from '../../src/webview/syncController'

export function installSuggestionFixture(controller: WebviewSyncController) {
  const addonViews = new AddonViewRegistry()
  controller.attachAddonViews(addonViews)
  const addonCommands = new AddonCommandsRuntime({ report: () => {} })
  controller.attachAddonCommands(addonCommands)
  const outbound: AddonPageOutbound[] = []
  const loader = installAddonPageLoader({
    page: 'editor', cm6: { state, view, language: addonCm6LanguageSubset(language) },
    attachExtensions: extensions => controller.reconfigureAddonExtensions(extensions),
    addonViews, addonSuggestions: controller.addonSuggestions, addonCommands,
    send: message => outbound.push(message),
  })
  const addonId = 'vsidian-test-fixture.emoji'
  return {
    suggestionCommands: () => addonCommands.reports(),
    loadEmoji: (scriptUri: string, generation = 1, experimental?: string[]) =>
      loader.load({ addonId, generation, page: 'editor', scriptUri, cssUris: [], experimental }),
    unloadEmoji: (generation = 1) => loader.unload(addonId, generation),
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
  }
}
