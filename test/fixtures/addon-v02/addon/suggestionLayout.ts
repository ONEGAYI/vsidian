import { defineAddonPage } from 'vsidian-addon-sdk'
import type { VsidianAddonPageSdk } from '../../../../src/shared/addonPage'
import { registerColorPicker } from './colorPicker'
import { registerFormulaGrid, registerSymbolGrid } from './symbolGrid'

defineAddonPage('vsidian-test-fixture.controls', (sdk: VsidianAddonPageSdk) => {
  const colors = registerColorPicker(sdk)
  const render = sdk.experimental.suggestionRender
  sdk.suggestions?.register({
    id: 'other', name: 'Other', purpose: 'palette-other', trigger: 'palette!',
    query: () => [{ id: 'other', label: 'Other', insertText: 'other' }],
  })
  if (render) {
    if (!colors?.ok) throw new Error('render rejected')
    const mount = () => () => {}
    if (render.register('foreign', 'panel', mount).ok || render.register('other', 'preview', mount).ok ||
      render.register('palette', 'list', mount).ok) throw new Error('invalid slot accepted')
    sdk.suggestions?.register({
      id: 'tint', name: 'Tint', purpose: 'tint', trigger: 'tint!',
      controls: { search: { label: 'Tint' } },
      query: ({ query }) => [{ id: 'tint', label: query || 'All', insertText: query || 'stale' }],
      onAccept: ({ key, item }) => ({ kind: 'insert', text: key === 'Enter' ? item.insertText : 'wrong key' }),
    })
    sdk.experimental.suggestionLayout?.register('tint', {
      kind: 'column', children: [{ kind: 'search' }, { kind: 'list' }],
    })
    render.register('tint', 'search', (root, signal) => {
      const input = document.createElement('input')
      const style = document.createElement('style')
      style.textContent = '.vsidian-suggestion { display:none !important }'
      root.append(style, input)
      input.focus()
      let search: () => void
      input.addEventListener('compositionend', () => search(), { signal })
      input.addEventListener('input', () => search(), { signal })
      let stale: (() => void) | undefined
      return frame => {
        stale ??= () => frame.accept('tint')
        search = () => frame.search(input.value)
        input.onkeydown = event => {
          if (event.key === 'Enter') frame.accept('tint')
          if (event.key === 'ArrowDown') stale?.()
        }
      }
    })
    sdk.suggestions?.register({
      id: 'broken', name: 'Broken', purpose: 'broken', trigger: 'broken!',
      query: () => [{ id: 'oops', label: 'Oops', insertText: 'oops' }],
    })
    render.register('broken', 'panel', (root, signal) => {
      root.textContent = 'broken'
      signal.addEventListener('abort', () => Object.assign(window, { cleaned: true }))
      return frame => {
        frame.accept('oops')
        throw new Error('render failure')
      }
    })
  }
  Object.assign(window, {
    hasRender: !!render,
    releaseRender: colors?.ok ? colors.dispose : undefined,
    staleRender: () => render?.register('palette', 'panel', () => () => {}),
  })
  const layout = sdk.experimental.suggestionLayout
  const cell = sdk.experimental.suggestionCell
  Object.assign(window, { hasCell: !!cell })
  if (cell) {
    let live = 0
    const history: string[] = []
    Object.assign(window, { liveCells: () => live, cellHistory: history })
    sdk.commands?.register({ id: 'choose', title: 'Choose', mode: 'live' }, (target, accepted) => {
      if (accepted && target?.info.instanceId !== accepted.context.instanceId) throw new Error('wrong suggestion target')
      history.push(accepted ? accepted.key + ':' + accepted.item.id + ':' + accepted.context.instanceId : 'ordinary')
    })
    sdk.suggestions?.register({
      id: 'cells', purpose: 'cells', trigger: 'cells!', name: 'Symbols', initialSelection: 'first',
      controls: { search: { label: 'Symbols', autoFocus: true, gridNavigation: 'afterVertical' },
        preview: { label: 'Preview' } },
      query: () => ['α', 'β', 'γ', 'δ', 'ε', 'ζ'].map((label, i) =>
        ({ id: String(i), label, insertText: label, disabled: i === 0, disabledReason: i === 0 ? 'Locked' : undefined })),
      onAccept: () => ({ kind: 'command', id: 'choose' }),
    })
    layout?.register('cells', { kind: 'column', children: [{ kind: 'search' }, { kind: 'grid', columns: 3 }, { kind: 'preview' }] })
    render?.register('cells', 'preview', root => frame => { root.textContent = 'ID: ' + frame.activeId })
    const mounted = cell.register('cells', (root, item, signal) => {
      live++
      signal.addEventListener('abort', () => { live-- }, { once: true })
      const strong = document.createElement('strong')
      strong.textContent = item.label
      const sup = document.createElement('sup')
      sup.textContent = '2'
      root.append(strong, sup)
    })
    if (!mounted.ok) throw new Error('cell registration failed')
  }
  const grid = registerSymbolGrid(sdk)
  registerFormulaGrid(sdk)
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
