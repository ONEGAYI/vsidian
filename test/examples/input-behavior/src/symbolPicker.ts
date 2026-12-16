// 不需要实验入口。实际组件可从自己的设置读取 autoFocus。
import type { VsidianAddonPageSdk } from '../../../../src/shared/addonPage'

export function registerSymbolPicker(
  sdk: Pick<VsidianAddonPageSdk, 'suggestions' | 'locale'>, autoFocus = true,
) {
  const zh = sdk.locale?.get() === 'zh-cn'
  const symbols = [
    { id: 'star', icon: '★', name: zh ? '星号' : 'Star', category: 'marks' },
    { id: 'sum', icon: '∑', name: zh ? '求和' : 'Sum', category: 'math' },
    ...Array.from('αβγδεζηθικλμνξοπρστυφχψω', (icon, i) => ({
      id: 'greek-' + i, icon, name: zh ? '希腊字母' : 'Greek letter', category: 'math',
    })),
  ]
  return sdk.suggestions?.register({
    id: autoFocus ? 'symbol-picker' : 'symbol-inline',
    purpose: autoFocus ? 'symbols' : 'inline-symbols', trigger: autoFocus ? '@' : '%',
    name: zh ? '符号选择' : 'Symbols',
    controls: {
      search: { label: zh ? '搜索符号' : 'Search symbols', autoFocus },
      filters: [
        { id: 'all', label: zh ? '全部' : 'All' },
        { id: 'math', label: zh ? '数学' : 'Math' },
        { id: 'marks', label: zh ? '标记' : 'Marks' },
      ],
      buttons: [
        { label: zh ? '插入' : 'Insert', action: { kind: 'accept' } },
        { label: zh ? '取消' : 'Cancel', action: { kind: 'close' } },
      ],
      preview: { label: zh ? '预览' : 'Preview' },
      hints: zh ? ['↑ ↓ 选择', 'Enter 插入', 'Esc 退出'] : ['↑ ↓ Select', 'Enter Insert', 'Esc Close'],
    },
    query({ query }, { filter }) {
      return symbols.filter(({ id, name, category }) =>
        (filter === 'all' || category === filter) && (id.includes(query.toLowerCase()) || name.includes(query)))
        .map(({ id, icon, name }) => ({ id, label: id, icon, subtitle: name, insertText: icon, preview: icon + ' · ' + name }))
    },
  })
}
