// #876 只依赖公开 SDK。示范先注册稳定联想，独立绑定正文预览。
import type { VsidianAddonPageSdk } from '../../../../src/shared/addonPage'

export function registerPreviewSample(sdk: VsidianAddonPageSdk): void {
  const id = 'preview-type'
  const registration = sdk.suggestions?.register({
    id, trigger: '%%pv', purpose: 'preview-type', name: { en: 'Example', 'zh-cn': '示例' },
    query() {
      return [
        { id: 'tip', label: 'Tip', insertText: '> [!tip]' },
        { id: 'warning', label: 'Warning', insertText: '> [!warning]' },
        { id: 'text', label: 'Text', insertText: '<b>example</b>' },
        { id: 'lines', label: 'Lines', insertText: 'one\ntwo\nthree' },
      ]
    },
  })
  if (!registration?.ok) return
  sdk.experimental.suggestionPreview?.register(id, ({ item }) =>
    item.id === 'text' || item.id === 'lines' ? { kind: 'text' } : { kind: 'callout', type: item.id })
}
