// 编辑器页稳定 SDK。所有文档坐标均为全文 LF、UTF-16、左闭右开。
import type { AddonBehaviorName } from './addonBehaviors'

export interface AddonSuggestionContext {
  readonly instanceId: string
  readonly docUri: string
  /** 目标宿主版本与包含尚未确认输入的本地修订。 */
  readonly version: number
  readonly revision: number
  /** 确认替换 [from,to)，含触发前缀及光标右侧的同字段文字。 */
  readonly from: number
  readonly to: number
  readonly head: number
  /** 仅前缀之后、光标之前的文字。 */
  readonly query: string
}

export interface AddonSuggestionItem {
  /** 在本次结果中唯一，刷新后同一候选保持相同身份。 */
  readonly id: string
  readonly label: string
  readonly subtitle?: string
  /** 纯文本图标（如 Emoji），不解析 HTML。 */
  readonly icon?: string
  readonly group?: string
  readonly badge?: string
  /** label 内按位置升序、不重叠的 UTF-16 命中范围。 */
  readonly highlights?: readonly { readonly from: number; readonly to: number }[]
  readonly insertText: string
  /** 相对 insertText 起点的 UTF-16 偏移，省略时落在末尾。 */
  readonly cursorOffset?: number
}

export interface AddonSuggestionRegistration {
  /** 组件内唯一的局部 ID；组件身份由装载器注入。 */
  readonly id: string
  readonly name: AddonBehaviorName
  readonly purpose: string
  /** 非空字面前缀，后接字母、组合标记、数字、下划线、加减号。 */
  readonly trigger: string
  query(context: AddonSuggestionContext): readonly AddonSuggestionItem[]
}

export type AddonSuggestionRegisterResult =
  | { ok: true; dispose(): void }
  | { ok: false; reason: 'invalid-registration' | 'duplicate-id' | 'released' }

export interface AddonSuggestionsFacet {
  register(registration: AddonSuggestionRegistration): AddonSuggestionRegisterResult
}
