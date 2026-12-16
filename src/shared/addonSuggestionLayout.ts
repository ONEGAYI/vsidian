import type { AddonSuggestionRegisterResult } from './addonSuggestions'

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
