import * as state from '@codemirror/state'
import * as view from '@codemirror/view'
import * as language from '@codemirror/language'
import { installAddonPageLoader, addonCm6LanguageSubset } from '../../src/webview/addonPageLoader'
import { AddonViewRegistry } from '../../src/webview/addonViews'
import { AddonCommandsRuntime } from '../../src/webview/addonCommands'
import { controller } from './embedLiveFixture'

const addonViews = new AddonViewRegistry()
controller.attachAddonViews(addonViews)
const addonCommands = new AddonCommandsRuntime({ report: () => {} })
controller.attachAddonCommands(addonCommands)
const loader = installAddonPageLoader({
  page: 'editor', cm6: { state, view, language: addonCm6LanguageSubset(language) },
  attachExtensions: (extensions) => controller.reconfigureAddonExtensions(extensions),
  addonViews, addonCommands, addonSuggestions: controller.addonSuggestions,
  send: (message) => {
    if (message.type !== 'addon.faulted') return
    const expected = (window as Window & { expectedFaults?: string[] }).expectedFaults
    if (expected) expected.push(message.reason)
    else throw new Error(message.reason)
  },
})
const addonId = 'vsidian-test-fixture.controls'
Object.assign(window, {
  loadControls: (scriptUri: string, generation = 1, experimental?: string[]) =>
    loader.load({ addonId, generation, experimental, page: 'editor', scriptUri, cssUris: [] }),
  unloadControls: (generation = 1) => loader.unload(addonId, generation),
})
