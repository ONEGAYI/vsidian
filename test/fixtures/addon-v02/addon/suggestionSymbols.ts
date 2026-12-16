// #870 只使用稳定 SDK。第一阶段从宿主取分组，第二阶段在原面板内连续插入符号。
import type { VsidianAddonPageSdk } from '../../../../src/shared/addonPage'
import type { AddonSuggestionAction, AddonSuggestionItem } from '../../../../src/shared/addonSuggestions'

export function registerSymbols(sdk: Pick<VsidianAddonPageSdk, 'commands' | 'suggestions' | 'channel'>): void {
  sdk.commands?.register({ id: 'favorites', title: 'Favorites', mode: 'live' }, target => {
    void sdk.channel.request('favorites', target?.info.instanceId)
  })
  const groups = (names: string[]): AddonSuggestionItem[] =>
    names.map(label => ({ id: label, label, insertText: label }))
  sdk.suggestions?.register({
    id: 'symbols', purpose: 'symbols', name: 'Symbols', trigger: ';',
    query({ query, line, anchor, head, docLength }, { stage, signal, publish }) {
      if (stage === 'symbols') return [
        { id: 'star', label: 'Star', insertText: '★', subtitle: [line.text, anchor, head, docLength].join('|') },
        { id: 'pair', label: 'Pair', insertText: '〈〉', cursorOffset: 1 },
      ]
      if (!query) return []
      if (query === 'x') return { status: 'failed' }
      if (query === 'ab') publish({ status: 'partial', items: groups(['faces', 'stars']) })
      signal.addEventListener('abort', () => { void sdk.channel.request('cancelled', query) })
      return sdk.channel.request('groups', query).then(response =>
        response.ok ? groups(response.result as string[]) : { status: 'failed' as const })
    },
    onKey({ key }) {
      if (key === '#') return { kind: 'stage', stage: 'symbols', query: '' }
      if (key === '!') return { kind: 'command', id: 'favorites' }
      if (key === '?') return { kind: 'refresh' }
      if (key === '/') return { kind: 'command', id: 'other.addon.command' }
      return undefined
    },
    onAccept({ stage, item }) {
      if (stage === 'symbols') return {
        kind: 'insert', text: item.insertText, cursorOffset: item.cursorOffset, keepOpen: true,
      }
      if (item.id === 'slow') {
        return sdk.channel.request('accept', item.id).then((): AddonSuggestionAction =>
          ({ kind: 'insert', text: 'stale' }))
      }
      return { kind: 'stage', stage: 'symbols', query: item.id }
    },
  })
}
