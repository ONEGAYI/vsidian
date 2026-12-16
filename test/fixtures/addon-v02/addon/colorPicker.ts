// 同一份候选，局部替换预览或完全接管面板内部。未声明实验入口时仍能用标准列表。
import type { VsidianAddonPageSdk } from '../../../../src/shared/addonPage'

export function registerColorPicker(sdk: Pick<VsidianAddonPageSdk, 'suggestions' | 'experimental' | 'locale'>) {
  const zh = sdk.locale?.get() === 'zh-cn'
  const colors = [
    ['#007D73', '松石', 'Teal'], ['#3267BC', '靛蓝', 'Indigo'], ['#8351B9', '紫藤', 'Violet'],
    ['#BF4A57', '珊瑚', 'Coral'], ['#CA7121', '琥珀', 'Amber'], ['#708139', '橄榄', 'Olive'],
  ].map(([id, cn, en]) => ({ id, label: zh ? cn : en, subtitle: id, preview: id, insertText: id }))
  const render = sdk.experimental.suggestionRender
  for (const id of ['swatch', 'palette']) {
    const registered = sdk.suggestions?.register({
      id, purpose: id, trigger: id + '!',
      name: id === 'swatch' ? (zh ? '颜色预览' : 'Color preview') : (zh ? '色板' : 'Palette'),
      controls: id === 'swatch' ? { preview: { label: zh ? '预览' : 'Preview' } } : undefined,
      query: () => colors,
    })
    if (!registered?.ok) throw new Error('missing color picker')
  }
  if (!render) return
  const preview = render.register('swatch', 'preview', (root, signal) => {
    const button = document.createElement('button')
    button.style.cssText = 'width:100%;padding:8px;border:0;border-radius:6px;color:white;font:inherit;cursor:pointer'
    root.append(button)
    let insert: () => void
    button.addEventListener('click', () => insert(), { signal })
    return frame => {
      const color = frame.items.find(item => item.id === frame.activeId) ?? frame.items[0]
      button.hidden = !color
      if (!color) return
      button.style.background = color.id
      button.textContent = (zh ? '插入 ' : 'Insert ') + color.id
      insert = () => frame.accept(color.id)
    }
  })
  if (!preview.ok) throw new Error('missing swatch')
  return render.register('palette', 'panel', (root, signal) => {
    const style = document.createElement('style')
    style.textContent = `
      section { display:grid; grid-template-columns:repeat(3, minmax(0,1fr)); gap:6px; padding:4px }
      button { color:inherit; font:inherit; padding:5px; border:none; border-radius:6px;
        background:transparent; cursor:pointer; display:grid; gap:4px }
      button:focus, button:hover { background:var(--vscode-list-focusBackground, Highlight) }
      button:focus { outline:1px solid var(--vscode-focusBorder, Highlight); outline-offset:-1px }
      i { height:32px; border-radius:4px }
      small { color:var(--vscode-descriptionForeground, inherit) }
    `
    const grid = document.createElement('section')
    grid.setAttribute('aria-label', zh ? '选择颜色' : 'Choose a color')
    root.append(style, grid)
    return frame => {
      const buttons = frame.items.map(item => {
        const button = document.createElement('button')
        const chip = document.createElement('i')
        const code = document.createElement('small')
        chip.style.background = item.id
        code.textContent = item.id
        button.append(chip, item.label, code)
        button.addEventListener('click', () => frame.accept(item.id), { signal })
        return button
      })
      grid.replaceChildren(...buttons)
      grid.onkeydown = event => {
        if (event.isComposing || event.keyCode === 229) return
        const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1
          : event.key === 'ArrowDown' ? 3 : event.key === 'ArrowUp' ? -3 : 0
        if (!step) return
        event.preventDefault()
        buttons[buttons.indexOf(event.target as HTMLButtonElement) + step]?.focus()
      }
      buttons[0]?.focus({ preventScroll: true })
    }
  })
}
