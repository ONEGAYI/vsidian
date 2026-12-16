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

  // #874：组件只重排当前字段返回的文件，不自己拼路径或覆盖显示文字。
  sdk.suggestions?.register({
    id: 'reverse', purpose: 'wikilink', name: 'Reverse files', trigger: '[[',
    query(_, { wikilink }) {
      if (wikilink?.stage !== 'file') return []
      return wikilink.files(items => [...items].reverse())
    },
    onAccept() { return { kind: 'wikilink' } },
  })

  sdk.suggestions!.register({
    id: 'fault', name: 'Fault', purpose: 'fault', trigger: '@',
    query() { throw new Error('fault-in-query') },
  })
})
