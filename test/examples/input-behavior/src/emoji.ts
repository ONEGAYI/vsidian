// 只依赖稳定页面 SDK。旧宿主没有 suggestions 时，其他输入行为仍可用。
import type { VsidianAddonPageSdk } from '../../../../src/shared/addonPage'

/** 仅在公式内部按直达键时打开；不需要 experimental.syntax 或 CM6。 */
export function registerFormulaSymbols(sdk: Pick<VsidianAddonPageSdk, 'suggestions'>) {
  return sdk.suggestions?.register({
    id: 'formulaSymbols', purpose: 'formulaSymbols', name: { en: 'Formula symbols', 'zh-cn': '公式符号' },
    on: [], shortcut: { id: 'formulaSymbols', defaultBindings: ['ctrl+alt+m'] },
    trigger: c => c.field?.kind === 'formula',
    query: () => ['α', 'β'].map(symbol => ({ id: symbol, label: symbol, insertText: symbol })),
  })
}

export function registerEmoji(sdk: Pick<VsidianAddonPageSdk, 'suggestions' | 'locale'>) {
  const symbols = [
    ['smile', '😄', '微笑', 'Smile'],
    ['smirk', '😏', '坏笑', 'Smirk'],
    ['wave', '👋', '挥手', 'Wave'],
  ] as const
  return sdk.suggestions?.register({
    id: 'emoji', name: { en: 'Emoji', 'zh-cn': '表情符号' }, purpose: 'emoji', trigger: ':',
    query({ query }) {
      const zh = sdk.locale?.get() === 'zh-cn'
      const prefix = query.toLowerCase()
      return symbols.filter(([name]) => name.startsWith(prefix)).map(([label, icon, cn, en]) => ({
        id: label, icon, label, subtitle: zh ? cn : en,
        group: label === 'wave' ? (zh ? '手势' : 'Hands') : (zh ? '表情' : 'Faces'),
        badge: 'Emoji', highlights: prefix ? [{ from: 0, to: prefix.length }] : [],
        insertText: icon,
      }))
    },
  })
}
