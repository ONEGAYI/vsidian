import { registerWikilinkBadges } from '../../../examples/input-behavior/src/wikilink'
import { defineAddonPage } from 'vsidian-addon-sdk'
import type { VsidianAddonPageSdk } from '../../../../src/shared/addonPage'
import { registerEmoji, registerFormulaSymbols } from '../../../examples/input-behavior/src/emoji'
import { registerSymbols } from './suggestionSymbols'
import { registerPreviewSample } from './suggestionPreview'

defineAddonPage('vsidian-test-fixture.emoji', (sdk: VsidianAddonPageSdk) => {
  const emoji = registerEmoji(sdk)
  if (!emoji?.ok) throw new Error('suggestions.register failed')
  const duplicate = registerEmoji(sdk)
  if (duplicate?.ok || duplicate?.reason !== 'duplicate-id') throw new Error('duplicate registration accepted')
  registerSymbols(sdk)
  if (!registerWikilinkBadges(sdk)?.ok) throw new Error('missing wikilink badges')
  registerPreviewSample(sdk)
  sdk.experimental.suggestionPreview?.register('symbols', () => ({ kind: 'text' }))
  sdk.experimental.suggestionPreview?.register('emoji', ({ item }) => {
    if (item.id === 'smirk') throw new Error('fault-in-preview')
    return { kind: 'text' }
  })
  if (!registerFormulaSymbols(sdk)?.ok) throw new Error('formula shortcut rejected')
  for (const id of ['alpha', 'beta', 'dedicated']) {
    sdk.suggestions!.register({
      id, name: id, purpose: id,
      ...(id === 'dedicated' ? { on: [], shortcut: { id: 'onlyBeta', defaultBindings: ['ctrl+alt+u'] } } : {}),
      trigger: '&',
      query: c => [{ id, label: id + ':' + c.query, insertText: id }],
    })
  }
  sdk.suggestions!.register({
    id: 'callout', name: 'Callout', purpose: 'callout',
    trigger: c => c.field?.kind === 'callout-type',
    query: () => [{ id: 'external', label: 'External', insertText: 'tip' }],
  })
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

  // #874、#878、#880：组件只重排当前字段的结果，不自己拼路径或补写块 ID。
  sdk.suggestions?.register({
    id: 'reverse', purpose: 'wikilink', name: 'Reverse links',
    trigger: c => c.field?.kind === 'wikilink-file' || c.field?.kind === 'wikilink-heading' || c.field?.kind === 'wikilink-block',
    query(context, { wikilink, stage }) {
      if (!wikilink) return []
      void sdk.channel.request('wikilinkContext', [stage, context.cause, context.field?.kind, context.anchor,
        context.head, context.from, context.to, context.query, context.line?.text])
      if (wikilink.stage === 'block') return wikilink.blocks(items => [...items].reverse())
      if (wikilink.stage === 'heading') return wikilink.headings(items => [...items].reverse())
      return wikilink.files(items => [...items].reverse())
    },
    onAccept() { return { kind: 'wikilink' } },
  })

  sdk.suggestions!.register({
    id: 'fault', name: 'Fault', purpose: 'fault', trigger: '@',
    query() { throw new Error('fault-in-query') },
  })
})
