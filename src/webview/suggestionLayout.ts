import type { AddonSuggestionLayout } from '../shared/addonSuggestionLayout'
import type { AddonSuggestionControls } from '../shared/addonSuggestions'

export interface SuggestionLayouts {
  root: AddonSuggestionLayout
  stages: ReadonlyMap<string, AddonSuggestionLayout>
}

type Slot = 'list' | keyof AddonSuggestionControls

export function controlSlots(config?: AddonSuggestionControls): Set<Slot> {
  const slots = new Set<Slot>(['list'])
  if (config?.search) slots.add('search')
  if (config?.filters?.length) slots.add('filters')
  if (config?.preview) slots.add('preview')
  if (config?.buttons?.length) slots.add('buttons')
  if (config?.hints?.length) slots.add('hints')
  return slots
}

/** 只复制可识别节点。每棵树都必须容纳整个控件集，不能遗失搜索焦点或复制可确认的候选。 */
export function snapshotLayouts(config: AddonSuggestionControls | undefined, root: AddonSuggestionLayout,
  stages: Readonly<Record<string, AddonSuggestionLayout>> = {}): SuggestionLayouts | null {
  const copy = (tree: AddonSuggestionLayout): AddonSuggestionLayout => {
    const remaining = controlSlots(config)
    const seen = new WeakSet<object>()
    const visit = (node: AddonSuggestionLayout): AddonSuggestionLayout => {
      if (seen.has(node)) throw new TypeError('cyclic layout')
      seen.add(node)
      const { kind } = node
      if (kind === 'row' || kind === 'column') {
        const { scroll, children } = node
        if ((scroll !== undefined && typeof scroll !== 'boolean') || !Array.isArray(children) || !children.length) {
          throw new TypeError('invalid layout group')
        }
        return { kind, scroll, children: Array.from(children, visit) }
      }
      if (!remaining.delete(kind === 'grid' ? 'list' : kind)) throw new TypeError('invalid layout slot')
      if (kind === 'grid') {
        const { columns = 6 } = node
        if (!Number.isInteger(columns) || columns < 1 || columns > 12) throw new TypeError('invalid columns')
        return { kind, columns }
      }
      return { kind }
    }
    const result = visit(tree)
    if (remaining.size) throw new TypeError('missing layout slot')
    return result
  }
  try {
    if (!stages || typeof stages !== 'object' || Array.isArray(stages)) return null
    const layouts = new Map<string, AddonSuggestionLayout>()
    for (const [stage, tree] of Object.entries(stages)) {
      if (!stage.trim()) return null
      layouts.set(stage, copy(tree))
    }
    return { root: copy(root), stages: layouts }
  } catch {
    return null
  }
}

/** 只移动平台槽位，不重建控件或自绘内容；树序同时决定 Tab 顺序。 */
export function arrangeLayout(element: HTMLElement, slots: ReadonlyMap<Slot, HTMLElement>, layout: AddonSuggestionLayout): void {
  const focused = document.activeElement
  const restore = focused && element.contains(focused) ? focused.shadowRoot?.activeElement ?? focused : null
  const render = (node: AddonSuggestionLayout): HTMLElement => {
    const { kind } = node
    if (kind === 'row' || kind === 'column') {
      const region = document.createElement('div')
      region.className = 'vsidian-suggestion-' + kind
      if (node.scroll) region.classList.add('vsidian-suggestion-scroll')
      for (const child of node.children) region.append(render(child))
      return region
    }
    const slot = slots.get(kind === 'grid' ? 'list' : kind)!
    if (!slot.dataset.suggestionSlot && (kind === 'list' || kind === 'grid')) {
      slot.classList.toggle('vsidian-suggestion-grid', kind === 'grid')
      // 固定 4px 槽距，最大列数和由字号决定的最小格宽共同限制实际列数。
      const count = kind === 'grid' ? node.columns ?? 6 : 1
      slot.style.gridTemplateColumns = kind === 'grid'
        ? `repeat(auto-fill, minmax(min(100%, max(3em, calc((100% - ${(count - 1) * 4}px) / ${count}))), 1fr))` : ''
    }
    return slot
  }
  element.classList.add('vsidian-suggestion-layout')
  element.replaceChildren(render(layout))
  if (restore instanceof HTMLElement) restore.focus({ preventScroll: true })
}
