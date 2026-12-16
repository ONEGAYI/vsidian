import { defineAddonPage } from 'vsidian-addon-sdk'
import type { VsidianAddonPageSdk } from '../../../../src/shared/addonPage'
import { registerEmoji } from '../../../examples/input-behavior/src/emoji'
import { registerSymbols } from './suggestionSymbols'
import { registerPreviewSample } from './suggestionPreview'

defineAddonPage('vsidian-test-fixture.emoji', (sdk: VsidianAddonPageSdk) => {
  const emoji = registerEmoji(sdk)
  if (!emoji?.ok) throw new Error('suggestions.register failed')
  const duplicate = registerEmoji(sdk)
  if (duplicate?.ok || duplicate?.reason !== 'duplicate-id') throw new Error('duplicate registration accepted')
  registerSymbols(sdk)
  registerPreviewSample(sdk)
  sdk.experimental.suggestionPreview?.register('symbols', () => ({ kind: 'text' }))
  sdk.experimental.suggestionPreview?.register('emoji', ({ item }) => {
    if (item.id === 'smirk') throw new Error('fault-in-preview')
    return { kind: 'text' }
  })
  sdk.suggestions!.register({
    id: 'fault', name: 'Fault', purpose: 'fault', trigger: '@',
    query() { throw new Error('fault-in-query') },
  })
})
