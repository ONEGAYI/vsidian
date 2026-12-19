import type { AddonSuggestionControls, AddonSuggestionItem, AddonSuggestionRegisterResult } from './addonSuggestions'

/** 每棵树须恰好使用一次全部已声明控件，且有一个 list 或 grid 作为候选区。 */
export type AddonSuggestionLayout =
  | {
      readonly kind: 'row' | 'column'
      readonly children: readonly AddonSuggestionLayout[]
      /** 单独滚动此区域。候选区始终可独立滚动。 */
      readonly scroll?: boolean
    }
  | {
      readonly kind: 'grid'
      /** 一行最多几项（1–12，默认 6）。空间不足时平台自动减少列数。 */
      readonly columns?: number
    }
  | { readonly kind: 'list' | 'search' | 'filters' | 'preview' | 'buttons' | 'hints' }

export interface AddonSuggestionLayoutFacet {
  /** 先通过 suggestions.register 注册。stages 可为指定阶段单独设置布局，其余阶段使用 layout。 */
  register(
    id: string,
    layout: AddonSuggestionLayout,
    stages?: Readonly<Record<string, AddonSuggestionLayout>>,
  ): AddonSuggestionRegisterResult
}

/** panel 替换整个内部；其余槽位替换标准列表或已声明的单个控件。 */
export type AddonSuggestionSlot = 'panel' | 'list' | keyof AddonSuggestionControls

export interface AddonSuggestionFrame {
  readonly stage: string
  readonly query: string
  readonly filter?: string
  readonly status: 'loading' | 'partial' | 'ready' | 'failed'
  readonly items: readonly AddonSuggestionItem[]
  readonly activeId: string | null
  /** 只在当前帧的自绘控件交互中调用。更新独立查询，不改正文。 */
  search(query: string): void
  /** 当前帧的点击或按键按 ID 交回原联想的 onAccept；已处理返回 true 并消费事件。 */
  accept(id: string): boolean
}

/** 每次打开挂载一次，返回同步绘制函数。用 signal 清理事件、订阅等资源。 */
export type AddonSuggestionMount = (
  root: HTMLElement, signal: AbortSignal,
) => (frame: AddonSuggestionFrame) => void

export interface AddonSuggestionRenderFacet {
  /** 先注册联想；同一联想仅挂接一处。样式表和 DOM 限于分配的 root 内。 */
  register(id: string, slot: AddonSuggestionSlot, mount: AddonSuggestionMount): AddonSuggestionRegisterResult
}

/** 只在原生候选内部绘制，不能接管焦点和交互。重建该行或关闭面板时 signal 终止。 */
export type AddonSuggestionCellRenderer = (
  root: HTMLElement, item: AddonSuggestionItem, signal: AbortSignal,
) => void

export interface AddonSuggestionCellFacet {
  /** 仅同代次自有联想；不能与 list、panel 槽自绘同时注册。 */
  register(id: string, render: AddonSuggestionCellRenderer): AddonSuggestionRegisterResult
}
