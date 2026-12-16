import { defineAddonPage } from 'vsidian-addon-sdk'
import type { VsidianAddonPageSdk } from '../../../../src/shared/addonPage'
import { registerSymbolPicker } from '../../../examples/input-behavior/src/symbolPicker'

defineAddonPage('vsidian-test-fixture.controls', (sdk: VsidianAddonPageSdk) => {
  if (!registerSymbolPicker(sdk)?.ok || !registerSymbolPicker(sdk, false)?.ok) throw new Error('controls not registered')
  if (!sdk.suggestions?.register({
    id: 'recent', purpose: 'symbols-recent', name: 'Recent', trigger: '@',
    query: () => [{ id: 'recent', label: 'Recent', insertText: '★' }],
  }).ok) throw new Error('recent symbols not registered')
})
