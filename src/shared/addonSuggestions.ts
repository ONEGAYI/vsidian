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
  /** 平台发回的双链候选凭据。重排或改标签时保留原对象，不能凭路径重建。 */
  readonly wikilink?: AddonWikilinkFileInfo
  readonly insertText: string
  /** 相对 insertText 起点的 UTF-16 偏移，省略时落在末尾。 */
  readonly cursorOffset?: number
}

export interface AddonWikilinkFileInfo {
  readonly stage: 'file'
  /** 来源工作区根内相对路径，目录分隔符为 /。 */
  readonly path: string
  readonly score: number
  readonly mtimeMs: number
}

export interface AddonWikilinkFile extends AddonSuggestionItem {
  readonly wikilink: AddonWikilinkFileInfo
}

/** 只对实际来源的当前文件字段有效。查询不写文档，提交时重新校验候选。 */
export interface AddonWikilinkQuery {
  readonly stage: 'file'
  readonly embed: boolean
  readonly from: number
  readonly to: number
  readonly query: string
  /** 返回初始加载状态，随后经本次 publish 发布结果。每次刷新都对整份结果重新应用变换。 */
  files(transform?: (items: readonly AddonWikilinkFile[]) => readonly AddonSuggestionItem[]): AddonSuggestionResult
}

/** 数组是完整结果；部分就绪时只有 items 内的真实候选可确认。 */
export type AddonSuggestionResult =
  | readonly AddonSuggestionItem[]
  | { readonly status: 'partial' | 'ready'; readonly items: readonly AddonSuggestionItem[] }
  | { readonly status: 'failed' | 'loading' }

/** 只在本次查询有效。改词、重查、转阶段或释放后 signal 终止，迟到帧被丢弃。 */
export interface AddonSuggestionQuery {
  /** 仅用户选用的双链实现、实际光标在有效双链字段内时提供。 */
  readonly wikilink?: AddonWikilinkQuery
  readonly stage: string
  readonly signal: AbortSignal
  publish(result: AddonSuggestionResult): void
}

/** insert 写入当前字段；keepOpen 时下次从新光标继续。command 仅限自身的 Live 命令局部 ID。 */
export type AddonSuggestionAction =
  | { kind: 'insert'; text: string; cursorOffset?: number; keepOpen?: boolean }
  /** 仅在 onAccept 中委托平台确认此次实际选中的双链候选。 */
  | { kind: 'wikilink' }
  | { kind: 'stage'; stage: string; query?: string }
  | { kind: 'command'; id: string }
  | { kind: 'refresh' }
  | { kind: 'close' }

export interface AddonSuggestionEvent {
  readonly context: AddonSuggestionContext
  readonly stage: string
  readonly key: string
  readonly item: AddonSuggestionItem | null
  readonly signal: AbortSignal
}

export interface AddonSuggestionRegistration {
  /** 组件内唯一的局部 ID；组件身份由装载器注入。 */
  readonly id: string
  readonly name: AddonBehaviorName
  readonly purpose: string
  /** 非空字面前缀，后接字母、组合标记、数字、下划线、加减号。 */
  readonly trigger: string
  /** 初始阶段为 main。可直接返回候选数组，也可分帧或异步提供。 */
  query(context: AddonSuggestionContext, request: AddonSuggestionQuery): AddonSuggestionResult | Promise<AddonSuggestionResult>
  /** 返回 undefined 表示不接管，继续默认候选键或编辑器处理。Esc 保留给平台。 */
  onKey?(event: AddonSuggestionEvent): AddonSuggestionAction | undefined
  /** 缺省按 insertText 和 cursorOffset 替换整个字段；双链候选交由平台确认。 */
  onAccept?(event: AddonSuggestionEvent & { readonly item: AddonSuggestionItem; readonly key: 'Enter' | 'Tab' | 'click' }):
    AddonSuggestionAction | Promise<AddonSuggestionAction>
}

export type AddonSuggestionRegisterResult =
  | { ok: true; dispose(): void }
  | { ok: false; reason: 'invalid-registration' | 'duplicate-id' | 'released' }

export interface AddonSuggestionsFacet {
  register(registration: AddonSuggestionRegistration): AddonSuggestionRegisterResult
}
