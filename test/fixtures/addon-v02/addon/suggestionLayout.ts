import { defineAddonPage } from 'vsidian-addon-sdk'
import type { VsidianAddonPageSdk } from '../../../../src/shared/addonPage'
import { registerSymbolGrid } from './symbolGrid'

defineAddonPage('vsidian-test-fixture.controls', (sdk: VsidianAddonPageSdk) => {
  const layout = sdk.experimental.suggestionLayout
  const grid = registerSymbolGrid(sdk)
  const preview = sdk.experimental.suggestionPreview
  if (preview && !preview.register('grid', () => ({ kind: 'text' })).ok) throw new Error('preview rejected')
  sdk.suggestions?.register({
    id: 'recent', name: 'Recent', purpose: 'symbols-recent', trigger: 'grid!',
    query: () => [{ id: 'recent', label: 'Recent', insertText: '±' }],
  })
  if (layout) {
    if (!grid?.ok) throw new Error('grid rejected')
    const duplicate = layout.register('grid', { kind: 'list' })
    if (duplicate.ok || duplicate.reason !== 'duplicate-id') throw new Error('duplicate layout')
    const bare = sdk.suggestions?.register({ id: 'bare', name: 'Bare grid', purpose: 'bare', trigger: 'bare!',
      query: () => ['x', 'y'].map(label => ({ id: label, label, insertText: label })) })
    if (!bare?.ok) throw new Error('missing bare picker')
    const cyclic: { kind: 'row'; children: unknown[] } = { kind: 'row', children: [] }
    cyclic.children.push(cyclic)
    for (const bad of [cyclic, { kind: 'grid', columns: 0 }, { kind: 'row', children: [] },
      { kind: 'row', children: [{ kind: 'list' }, { kind: 'grid' }] },
      { kind: 'column', children: [{ kind: 'search' }, { kind: 'list' }] }, { kind: 'html' }]) {
      const invalid = layout.register('bare', bad as Parameters<typeof layout.register>[1])
      if (invalid.ok || invalid.reason !== 'invalid-registration') throw new Error('accepted broken layout')
    }
    if (layout.register('foreign', { kind: 'list' }).ok) throw new Error('accepted unknown picker')
    const declaration = { kind: 'grid' as const, columns: 2 }
    if (!layout.register('bare', declaration).ok) throw new Error('bare grid rejected')
    declaration.columns = 1
  }
  Object.assign(window, {
    hasLayout: !!layout,
    hasPreview: !!preview,
    releaseLayout: grid?.ok ? grid.dispose : undefined,
    staleLayout: () => layout?.register('grid', { kind: 'list' }),
  })
})
