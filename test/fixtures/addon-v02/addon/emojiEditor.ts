import { defineAddonPage } from 'vsidian-addon-sdk'
import type { VsidianAddonPageSdk } from '../../../../src/shared/addonPage'
import { registerEmoji } from '../../../examples/input-behavior/src/emoji'
import { registerSymbols } from './suggestionSymbols'

defineAddonPage('vsidian-test-fixture.emoji', (sdk: VsidianAddonPageSdk) => {
  const emoji = registerEmoji(sdk)
  if (!emoji?.ok) throw new Error('suggestions.register failed')
  const duplicate = registerEmoji(sdk)
  if (duplicate?.ok || duplicate?.reason !== 'duplicate-id') throw new Error('duplicate registration accepted')
  registerSymbols(sdk)
  sdk.suggestions!.register({
    id: 'fault', name: 'Fault', purpose: 'fault', trigger: '@',
    query() { throw new Error('fault-in-query') },
  })
})
