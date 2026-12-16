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
  /** 标准预览区展示的纯文本，不修改文档。 */
  readonly preview?: string
  /** label 内按位置升序、不重叠的 UTF-16 命中范围。 */
  readonly highlights?: readonly { readonly from: number; readonly to: number }[]
  readonly insertText: string
  /** 相对 insertText 起点的 UTF-16 偏移，省略时落在末尾。 */
  readonly cursorOffset?: number
}

/** 数组是完整结果；部分就绪时只有 items 内的真实候选可确认。 */
export type AddonSuggestionResult =
  | readonly AddonSuggestionItem[]
  | { readonly status: 'partial' | 'ready'; readonly items: readonly AddonSuggestionItem[] }
  | { readonly status: 'failed' | 'loading' }

/** 只在本次查询有效。改词、重查、转阶段或释放后 signal 终止，迟到帧被丢弃。 */
export interface AddonSuggestionQuery {
  readonly stage: string
  /** 当前筛选标签 ID，默认第一项。未提供标签时为 undefined。 */
  readonly filter?: string
  readonly signal: AbortSignal
  publish(result: AddonSuggestionResult): void
}

/** insert 写入当前字段；keepOpen 时下次从新光标继续。command 仅限自身的 Live 命令局部 ID。 */
export type AddonSuggestionAction =
  | { kind: 'insert'; text: string; cursorOffset?: number; keepOpen?: boolean }
  | { kind: 'stage'; stage: string; query?: string }
  | { kind: 'command'; id: string }
  | { kind: 'refresh' }
  | { kind: 'close' }

export interface AddonSuggestionEvent {
  readonly context: AddonSuggestionContext
  readonly stage: string
  readonly filter?: string
  readonly key: string
  readonly item: AddonSuggestionItem | null
  readonly signal: AbortSignal
}

/** 仅声明需要的控件。文字由组件按页面语言提供，均作为纯文本显示。 */
export interface AddonSuggestionControls {
  /** 搜索只改变本次查询，默认焦点仍在正文；autoFocus 为真时打开即聚焦。 */
  readonly search?: { readonly label: string; readonly autoFocus?: boolean }
  readonly filters?: readonly { readonly id: string; readonly label: string }[]
  /** accept 复用本次真实高亮的确认路径；无高亮时按钮禁用。 */
  readonly buttons?: readonly {
    readonly label: string
    readonly action: AddonSuggestionAction | { kind: 'accept' }
  }[]
  /** 可收起的预览区，展示当前高亮项的 preview。 */
  readonly preview?: { readonly label: string }
  readonly hints?: readonly string[]
}

export interface AddonSuggestionRegistration {
  /** 组件内唯一的局部 ID；组件身份由装载器注入。 */
  readonly id: string
  readonly name: AddonBehaviorName
  readonly purpose: string
  readonly controls?: AddonSuggestionControls
  /** 非空字面前缀，后接字母、组合标记、数字、下划线、加减号。 */
  readonly trigger: string
  /** 初始阶段为 main。可直接返回候选数组，也可分帧或异步提供。 */
  query(context: AddonSuggestionContext, request: AddonSuggestionQuery): AddonSuggestionResult | Promise<AddonSuggestionResult>
  /** 返回 undefined 表示不接管，继续默认候选键或编辑器处理。Esc 保留给平台。 */
  onKey?(event: AddonSuggestionEvent): AddonSuggestionAction | undefined
  /** 缺省按 insertText 和 cursorOffset 替换整个字段。 */
  onAccept?(event: AddonSuggestionEvent & { readonly item: AddonSuggestionItem; readonly key: 'Enter' | 'Tab' | 'click' }):
    AddonSuggestionAction | Promise<AddonSuggestionAction>
}

export type AddonSuggestionRegisterResult =
  | { ok: true; dispose(): void }
  | { ok: false; reason: 'invalid-registration' | 'duplicate-id' | 'released' }

export interface AddonSuggestionsFacet {
  register(registration: AddonSuggestionRegistration): AddonSuggestionRegisterResult
}
