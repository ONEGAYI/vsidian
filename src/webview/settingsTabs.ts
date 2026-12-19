/** 设置分页内的主选项卡与次级选项卡。只管理展示、焦点和键盘，
 *  由分页决定何时装载视图、选中哪个值以及如何恢复状态。 */
export function mountSettingsTabs<Id extends string>(
  parent: HTMLElement,
  level: 'primary' | 'secondary',
  label: string,
  tabs: readonly { id: Id; label: string; panel: HTMLElement }[],
  onSelect: (id: Id) => void,
): (selected: Id | undefined) => void {
  const list = document.createElement('div')
  const primary = level === 'primary'
  const tabClass = primary ? 'vsidian-settings-primary-tab' : 'vsidian-style-ref-tab'
  list.className = tabClass + 's'
  list.setAttribute('role', 'tablist')
  list.setAttribute('aria-label', label)
  parent.append(list)

  const buttons = tabs.map(({ id, label, panel }, index) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.className = tabClass
    button.dataset[primary ? 'primary' : 'tab'] = id
    button.textContent = label
    button.id = `vsidian-settings-tab-${id}`
    panel.id = `vsidian-settings-panel-${id}`
    button.setAttribute('role', 'tab')
    button.setAttribute('aria-controls', panel.id)
    panel.setAttribute('role', 'tabpanel')
    panel.setAttribute('aria-labelledby', button.id)
    button.addEventListener('click', () => onSelect(id))
    button.addEventListener('keydown', event => {
      if (event.altKey || event.ctrlKey || event.metaKey) return
      let next: number
      switch (event.key) {
        case 'ArrowLeft': next = (index + tabs.length - 1) % tabs.length; break
        case 'ArrowRight': next = (index + 1) % tabs.length; break
        case 'Home': next = 0; break
        case 'End': next = tabs.length - 1; break
        default: return
      }
      event.preventDefault()
      buttons[next]!.focus()
      onSelect(tabs[next]!.id)
    })
    list.append(button)
    parent.append(panel)
    return button
  })

  return selected => {
    tabs.forEach(({ id, panel }, index) => {
      const active = id === selected
      const button = buttons[index]!
      button.setAttribute('aria-selected', String(active))
      button.tabIndex = active ? 0 : -1
      panel.hidden = !active
    })
  }
}
