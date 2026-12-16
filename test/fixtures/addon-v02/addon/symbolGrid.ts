// 仅消费页面 SDK：平台接管控件、布局、定位、键盘和插入。缺少实验入口时仍有标准列表。
import type { VsidianAddonPageSdk } from '../../../../src/shared/addonPage'

type PickerSdk = Pick<VsidianAddonPageSdk, 'suggestions' | 'experimental' | 'locale'>

function catalogue(zh: boolean) {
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
  return {
    search: { label: zh ? '搜索符号、分类或 Unicode 编码' : 'Find symbols, categories or Unicode codes', autoFocus: true },
    filters: [{ id: 'all', label: zh ? '全部' : 'All' },
      ...categories.map(([id, cn, en]) => ({ id, label: zh ? cn : en }))],
    find(query: string, filter?: string) {
      return symbols.filter(({ category, icon, label, id }) => (filter === 'all' || filter === category) &&
        (icon + label + id).toLowerCase().includes(query.toLowerCase()))
    },
  }
}

export function registerSymbolGrid(sdk: PickerSdk) {
  const zh = sdk.locale?.get() === 'zh-cn'
  const { search, filters, find } = catalogue(zh)
  const id = 'grid'
  const layout = sdk.experimental.suggestionLayout
  const registered = sdk.suggestions?.register({
    id, name: zh ? '特殊符号' : 'Special characters', purpose: 'symbols', trigger: 'grid!',
    controls: {
      search, filters,
      preview: { label: zh ? '预览' : 'Preview' },
      buttons: [
        { label: zh ? '插入' : 'Insert', action: { kind: 'accept' } },
        { label: zh ? '详情' : 'Details', action: { kind: 'stage', stage: 'details' } },
        { label: zh ? '取消' : 'Cancel', action: { kind: 'close' } },
      ],
      hints: zh ? ['方向键  选择', 'Enter  插入', 'Esc  收起或关闭'] : ['Arrows  Select', 'Enter  Insert', 'Esc  Collapse or close'],
    },
    query: ({ query }, { filter }) => find(query, filter),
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

/** #882：稳定面负责公式直达、查询和连续插入；三个实验入口独立可选。 */
export function registerFormulaGrid(sdk: PickerSdk) {
  const id = 'formulaGrid'
  const zh = sdk.locale?.get() === 'zh-cn'
  const { search, filters, find } = catalogue(zh)
  const registration = sdk.suggestions?.register({
    id, purpose: id, name: zh ? '公式符号网格' : 'Formula symbol grid',
    on: [], shortcut: { id, defaultBindings: ['ctrl+alt+y'] },
    trigger: c => c.field?.kind === 'formula',
    controls: { search, filters },
    query: ({ query }, { filter }) => find(query, filter),
    onAccept: ({ item }) => ({ kind: 'insert', text: item.insertText, keepOpen: true }),
  })
  if (!registration?.ok) throw new Error('missing formula picker')
  const { suggestionLayout, suggestionPreview, suggestionRender } = sdk.experimental
  suggestionPreview?.register(id, () => ({ kind: 'text' }))
  suggestionLayout?.register(id, {
    kind: 'column', children: [
      { kind: 'search' },
      { kind: 'row', children: [
        { kind: 'column', scroll: true, children: [{ kind: 'filters' }] },
        { kind: 'grid', columns: 8 },
      ] },
    ],
  })
  suggestionRender?.register(id, 'list', (root, signal) => {
    const style = document.createElement('style')
    style.textContent = `
      section { display:grid; grid-template-columns:repeat(auto-fill,minmax(2.6em,1fr)); gap:4px;
        max-height:min(15em,44vh); overflow:auto }
      button { color:inherit; font-size:1.4em; border:none; border-radius:6px; height:2em;
        background:color-mix(in srgb,currentColor 5%,transparent); cursor:pointer }
      button:focus-visible, button:hover, button[aria-current=true] {
        background:var(--vscode-list-focusBackground,Highlight);
        outline:1px solid var(--vscode-focusBorder,Highlight); outline-offset:-1px }
    `
    const grid = document.createElement('section')
    grid.setAttribute('aria-label', zh ? '公式符号' : 'Formula symbols')
    root.append(style, grid)
    let accept: (id: string) => boolean
    // 鼠标确认不抢搜索框焦点；键盘聚焦网格时复用按钮，避免连续插入时失焦。
    grid.addEventListener('mousedown', event => event.preventDefault(), { signal })
    grid.addEventListener('click', event => {
      if (event.target instanceof HTMLButtonElement) accept(event.target.value)
    }, { signal })
    return frame => {
      accept = frame.accept
      if (!frame.items.length) {
        grid.textContent = zh ? '无匹配符号' : 'No matching symbols'
        return
      }
      if (!grid.children.length) grid.textContent = ''
      frame.items.forEach((item, index) => {
        const child = grid.children[index]
        const button = child instanceof HTMLButtonElement ? child : document.createElement('button')
        if (!child) grid.append(button)
        if (button.value !== item.id) {
          button.value = item.id
          button.textContent = item.insertText
          button.setAttribute('aria-label', item.preview ?? item.label)
        }
        button.setAttribute('aria-current', String(frame.activeId === item.id))
      })
      while (grid.children.length > frame.items.length) grid.lastElementChild?.remove()
      grid.querySelector('[aria-current=true]')?.scrollIntoView({ block: 'nearest' })
    }
  })
}
