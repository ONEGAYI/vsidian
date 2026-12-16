// 仅消费页面 SDK：平台接管控件、布局、定位、键盘和插入。缺少实验入口时仍有标准列表。
import type { VsidianAddonPageSdk } from '../../../../src/shared/addonPage'

export function registerSymbolGrid(sdk: Pick<VsidianAddonPageSdk, 'suggestions' | 'experimental' | 'locale'>) {
  const zh = sdk.locale?.get() === 'zh-cn'
  const categories = [
    ['math', '运算', 'Operators', '±×÷√∛∜∑∫∬∏∞∂∆∇∓∝∠⊗⊕⊖⊙⊘⋅∘'],
    ['compare', '关系', 'Relations', '≤≥≠≈≡≜≪≫≲≳≺≻'],
    ['sets', '集合', 'Sets', '∈∉∅∩∪⊂⊃⊆⊇⊊⊋∖'],
    ['logic', '逻辑', 'Logic', '∀∃∄∧∨¬⇒⇔⊤⊥⊨⊢'],
    ['greek', '希腊字母', 'Greek', 'αβγδεζηθικλμνξοπρστυφχψω'],
    ['arrows', '箭头', 'Arrows', '←↑→↓↔↕↖↗↘↙↦⟶'],
    ['shapes', '形状', 'Shapes', '○●□■◇◆△▲▽▼☆★'],
    ['marks', '标点', 'Marks', '·…•※†‡§¶©®°‰'],
  ] as const
  const symbols = categories.flatMap(([category, cn, en, chars]) => Array.from(chars, icon => {
    const code = 'U+' + icon.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')
    const label = zh ? cn : en
    return { category, id: code, icon, label, subtitle: code, insertText: icon, preview: icon + '   ' + label + '  ·  ' + code }
  }))
  const id = 'grid'
  const layout = sdk.experimental.suggestionLayout
  const registered = sdk.suggestions?.register({
    id, name: zh ? '特殊符号' : 'Special characters', purpose: 'symbols', trigger: 'grid!',
    controls: {
      search: { label: zh ? '搜索符号、分类或 Unicode 编码' : 'Find symbols, categories or Unicode codes', autoFocus: true },
      filters: [{ id: 'all', label: zh ? '全部' : 'All' },
        ...categories.map(([id, cn, en]) => ({ id, label: zh ? cn : en }))],
      preview: { label: zh ? '预览' : 'Preview' },
      buttons: [
        { label: zh ? '插入' : 'Insert', action: { kind: 'accept' } },
        { label: zh ? '详情' : 'Details', action: { kind: 'stage', stage: 'details' } },
        { label: zh ? '取消' : 'Cancel', action: { kind: 'close' } },
      ],
      hints: zh ? ['方向键  选择', 'Enter  插入', 'Esc  收起或关闭'] : ['Arrows  Select', 'Enter  Insert', 'Esc  Collapse or close'],
    },
    query({ query }, { filter }) {
      return symbols.filter(({ category, icon, label, id }) => (filter === 'all' || filter === category) &&
        (icon + label + id).toLowerCase().includes(query.toLowerCase()))
    },
  })
  if (!registered?.ok) throw new Error('missing symbol picker')
  return layout?.register(id, {
    kind: 'column', children: [
      { kind: 'search' },
      { kind: 'row', children: [
        { kind: 'column', scroll: true, children: [{ kind: 'filters' }] },
        { kind: 'grid', columns: 8 },
      ] },
      { kind: 'row', children: [{ kind: 'preview' }, { kind: 'buttons' }] },
      { kind: 'hints' },
    ],
  }, {
    details: { kind: 'column', children: [
      { kind: 'search' }, { kind: 'filters' }, { kind: 'list' }, { kind: 'preview' },
      { kind: 'buttons' }, { kind: 'hints' },
    ] },
  })
}
