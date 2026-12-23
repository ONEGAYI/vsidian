import type { EditorView } from '@codemirror/view'
import type { MenuContextSnapshot, RenderedMenuGroup, RenderedMenuItem } from '../shared/contextMenu'
import type { MessageKey } from '../shared/locales/en'
import type { ReadingTableSelection } from './readingTableSelection'
import type { VirtualReadingView } from './readingVirtualView'

export type MenuScope = 'hit' | 'selection' | 'cell' | 'row' | 'column' | 'table' | 'none' | (() => readonly Element[])

export interface MenuAction {
  command: string
  labelKey: MessageKey
  iconKey?: string
  hint?: string
  scope?: MenuScope
  run?: () => void
  children?: readonly MenuAction[]
  disabled?: boolean
  checked?: boolean
  writes?: boolean
}

export interface ActionSet {
  primary?: MenuAction
  more?: readonly MenuAction[]
  groups?: readonly (readonly MenuAction[])[]
  hit?: Element
  selected?: boolean
}

export interface MenuServices {
  exportTable?(format: 'csv' | 'tsv' | 'md', content: string): void
  copy(text: string, html?: string): void
  edit(pos: number): void
  find(text: string): void
  heading(text: string): void
  block(id: string): void
  documentLink(): void
}

export interface ReadingMenuInput {
  editPos?: number
  root: HTMLElement
  target: Element
  source: string
  reading: VirtualReadingView
  tableSelection: ReadingTableSelection
  services: MenuServices
}

export interface LiveMenuInput {
  editable?: boolean
  view: EditorView
  target: Element
  snapshot: MenuContextSnapshot & { renderedSelectionAtOpen: boolean; pos: number }
  services: MenuServices
}

export interface LiveMenuPlan {
  groups: readonly RenderedMenuGroup[]
  actions: readonly MenuAction[]
}

export interface MenuPreviewInput {
  menu: HTMLElement
  root: HTMLElement
  target: Element
  selected: boolean
  scope: (command: string) => MenuScope | undefined
  live?: LiveMenuInput
}

export function renderActions(set: ActionSet): RenderedMenuGroup[] {
  const copy: MenuAction[] = set.primary ? [set.primary] : []
  if (set.more?.length) copy.push({
    command: 'moreCopy', labelKey: 'contextMenu.moreCopy', iconKey: 'copy', children: set.more,
  })
  function item(action: MenuAction, group: string, order: number): RenderedMenuItem {
    const { command, labelKey, iconKey, hint, children } = action
    return {
      id: command, command, group, labelKey, hint, iconKey, order,
      danger: false, enabled: !action.disabled, checked: !!action.checked,
      children: children?.map((child, i) => item(child, command, i)),
    }
  }
  return [copy, ...set.groups ?? []].filter(group => group.length).map((group, index) => {
    const id = 'reading-' + index
    return { id, items: group.map((action, i) => item(action, id, i)) }
  })
}

export function indexActions(items: readonly MenuAction[]): Map<string, MenuAction> {
  const actions = new Map<string, MenuAction>()
  for (const item of items) {
    actions.set(item.command, item)
    for (const child of item.children ?? []) actions.set(child.command, child)
  }
  return actions
}

/** 正文菜单尽量往同一侧展开两面；中间窄列左右都放不下时，改从格子下方或上方打开。 */
export function avoidMenuTarget(target: Element, x: number, y: number, width: number, height: number) {
  const rect = target.closest('td,th,.vsidian-table-grid-cell,a,img,.vsidian-math')?.getBoundingClientRect()
  const box = rect?.width && rect.left <= x && x <= rect.right && rect.top <= y && y <= rect.bottom
    ? rect : { left: x, right: x, top: y, bottom: y }
  const gap = 4
  const right = innerWidth - box.right - gap
  const left = box.left - gap
  const room = Math.max(left, right)
  const twoFaces = width * 2
  const above = box.top - gap - height
  const below = box.bottom + gap
  if (room >= width && (room >= twoFaces || (below + height > innerHeight && above < 0))) {
    return { x: right >= twoFaces || right >= left ? box.right + gap : left - width, y }
  }
  if (below + height <= innerHeight || above >= 0) {
    return { x, y: below + height <= innerHeight ? below : above }
  }
  return { x: x + width + gap <= innerWidth ? x + gap : x - width - gap, y }
}
