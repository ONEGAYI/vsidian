import { defineAddonPage } from 'vsidian-addon-sdk'
import type { VsidianAddonPageSdk } from '../../../../src/shared/addonPage'
import { registerEmoji, registerFormulaSymbols } from '../../../examples/input-behavior/src/emoji'
import { registerSymbols } from './suggestionSymbols'

defineAddonPage('vsidian-test-fixture.emoji', (sdk: VsidianAddonPageSdk) => {
  const emoji = registerEmoji(sdk)
  if (!emoji?.ok) throw new Error('suggestions.register failed')
  const duplicate = registerEmoji(sdk)
  if (duplicate?.ok || duplicate?.reason !== 'duplicate-id') throw new Error('duplicate registration accepted')
  registerSymbols(sdk)
  if (!registerFormulaSymbols(sdk)?.ok) throw new Error('formula shortcut rejected')
  for (const id of ['alpha', 'beta', 'dedicated', 'wikilink']) {
    sdk.suggestions!.register({
      id, name: id, purpose: id,
      ...(id === 'dedicated' ? { on: [], shortcut: { id: 'onlyBeta', defaultBindings: ['ctrl+alt+u'] } } : {}),
      trigger: id === 'wikilink' ? c => c.field?.kind === 'wikilink-file' : '&',
      query: c => [{ id, label: id + ':' + c.query, insertText: id }],
    })
  }
  sdk.suggestions!.register({
    id: 'wrap', name: 'Wrap', purpose: 'wrap', on: ['invoke'], allowSelection: true,
    trigger: c => !!c.selectionText,
    query: c => [{ id: 'wrap', label: c.selectionText, insertText: '[[' + c.selectionText + ']]' }],
  })
  sdk.suggestions!.register({
    id: 'tag', name: 'Tag', purpose: 'tag', on: ['enter', 'input', 'commit', 'invoke', 'delete'], trigger: '%',
    query: c => [{ id: 'tag', label: c.cause + ':' + c.query, insertText: '%saved',
      subtitle: [c.instanceId, decodeURIComponent(c.docUri), c.from, c.head, c.to].join('|') }],
  })
  sdk.suggestions!.register({
    id: 'suffix', name: 'Suffix', purpose: 'suffix', on: ['enter'], trigger: /~(\w*)$/,
    query: c => [{ id: 'suffix', label: c.query || 'empty', insertText: 'value' }],
  })
  sdk.suggestions!.register({
    id: 'slot', name: 'Slot', purpose: 'slot',
    trigger: c => c.line.text === '()' && c.head === c.line.from + 1,
    query: c => [{ id: 'slot', label: c.cause, insertText: 'value' }],
  })
  sdk.suggestions!.register({
    id: 'fault', name: 'Fault', purpose: 'fault', trigger: '@',
    query() { throw new Error('fault-in-query') },
  })
})
