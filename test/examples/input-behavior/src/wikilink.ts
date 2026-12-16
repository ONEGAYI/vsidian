// 只改候选的呈现，不重排、不拼路径、不写块 ID。保留平台签发的候选身份。
import type { VsidianAddonPageSdk } from '../../../../src/shared/addonPage'

export function registerWikilinkBadges(sdk: Pick<VsidianAddonPageSdk, 'suggestions' | 'locale'>) {
  return sdk.suggestions?.register({
    id: 'wikilink', purpose: 'wikilink', name: { en: 'Link badges', 'zh-cn': '双链阶段标签' },
    trigger: c => c.field?.kind === 'wikilink-file' || c.field?.kind === 'wikilink-heading' ||
      c.field?.kind === 'wikilink-block',
    query(_, { wikilink }) {
      if (!wikilink) return []
      const zh = sdk.locale?.get() === 'zh-cn'
      switch (wikilink.stage) {
        case 'file':
          return wikilink.files(items => items.map(item => ({ ...item, badge: zh ? '文件' : 'File' })))
        case 'heading':
          return wikilink.headings(items => items.map(item => ({ ...item, badge: 'H' + item.wikilink.level })))
        case 'block':
          return wikilink.blocks(items => items.map(item => ({ ...item, badge: zh ? '块' : 'Block' })))
      }
    },
    onAccept: () => ({ kind: 'wikilink' }),
  })
}
