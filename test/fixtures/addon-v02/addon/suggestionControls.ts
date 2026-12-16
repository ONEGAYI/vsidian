import { defineAddonPage } from 'vsidian-addon-sdk'
import type { VsidianAddonPageSdk } from '../../../../src/shared/addonPage'
import type { AddonSuggestionAction } from '../../../../src/shared/addonSuggestions'
import { registerSymbolPicker } from '../../../examples/input-behavior/src/symbolPicker'

defineAddonPage('vsidian-test-fixture.controls', (sdk: VsidianAddonPageSdk) => {
  if (!registerSymbolPicker(sdk)?.ok || !registerSymbolPicker(sdk, false)?.ok) throw new Error('controls not registered')
  if (!sdk.suggestions?.register({
    id: 'recent', purpose: 'symbols-recent', name: 'Recent', trigger: '@',
    query: () => [{ id: 'recent', label: 'Recent', insertText: '★' }],
  }).ok) throw new Error('recent symbols not registered')
  // 同一延迟确认分别从平台搜索框、完全自绘的 Shadow DOM 输入框发起。
  sdk.suggestions?.register({
    id: 'delayed', purpose: 'delayed', name: 'Delayed', trigger: 'delay!',
    controls: { search: { label: 'Search', autoFocus: true } },
    query: ({ query }) => [{ id: 'one', label: query || 'All', insertText: 'stale' }],
    onAccept: ({ signal }) => new Promise<AddonSuggestionAction>(resolve => {
      Object.assign(window, {
        pendingSignal: signal,
        finishAccept: (broken: boolean) => resolve({
          kind: 'insert',
          get text() {
            if (broken) throw new Error('invalid action text')
            return 'stale'
          },
        }),
      })
    }),
  })
  sdk.experimental.suggestionRender?.register('delayed', 'panel', root => {
    const input = document.createElement('input')
    root.append(input)
    input.focus()
    return frame => {
      input.onkeydown = event => {
        if (event.key === 'Enter') frame.accept('one')
      }
    }
  })
})
