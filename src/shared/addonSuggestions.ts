// 编辑器页稳定 SDK。所有文档坐标均为全文 LF、UTF-16、左闭右开。
import type { AddonBehaviorName } from './addonBehaviors'

export type AddonSuggestionCause = 'input' | 'delete' | 'commit' | 'enter' | 'invoke' | 'direct'

/** 容器从外向内排列，范围含标记；不公开解析树节点。 */
export interface AddonSuggestionContainer {
  readonly kind: 'list' | 'quote' | 'callout-title' | 'callout-body' | 'table' | 'heading' |
    'frontmatter' | 'code' | 'inline-code' | 'formula' | 'wikilink'
  readonly from: number
  readonly to: number
}

/** 可编辑内容范围，不含成对标记、折叠声明、锚点或别名分隔符。 */
export interface AddonSuggestionField {
  readonly kind: 'callout-type' | 'wikilink-file' | 'wikilink-heading' | 'wikilink-block' | 'wikilink-alias' | 'formula'
  readonly from: number
  readonly to: number
}

export interface AddonSuggestionTriggerContext {
  readonly instanceId: string
  readonly docUri: string
  /** 目标宿主版本与包含尚未确认输入的本地修订。 */
  readonly version: number
  readonly revision: number
  readonly cause: AddonSuggestionCause
  readonly anchor: number
  readonly head: number
  readonly selectionText: string
  readonly docLength: number
  readonly line: { readonly from: number; readonly to: number; readonly text: string }
  readonly containers: readonly AddonSuggestionContainer[]
  readonly field: AddonSuggestionField | null
}

export interface AddonSuggestionMatch {
  /** 确认替换 [from,to)，须覆盖光标或选区。 */
  readonly from: number
  readonly to: number
  readonly query: string
}

export type AddonSuggestionContext = AddonSuggestionTriggerContext & AddonSuggestionMatch

export interface AddonSuggestionItem {
  /** 仍可高亮与预览，但不允许确认。 */
  readonly disabled?: boolean
  readonly disabledReason?: string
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
  /** 平台发回的双链候选凭据。重排或改标签时保留原对象，不能凭路径重建。 */
  readonly wikilink?: AddonWikilinkFileInfo | AddonWikilinkHeadingInfo | AddonWikilinkBlockInfo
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

export interface AddonWikilinkHeadingInfo {
  readonly stage: 'heading'
  readonly level: number
  /** 目标文档中的 1 基行号。 */
  readonly line: number
  readonly duplicate: boolean
}

export interface AddonWikilinkHeading extends AddonSuggestionItem {
  readonly wikilink: AddonWikilinkHeadingInfo
}

/** 仅由当前链接的标题字段提供；目标与版本由平台解析。 */
export interface AddonWikilinkHeadingQuery {
  readonly stage: 'heading'
  readonly embed: boolean
  readonly from: number
  readonly to: number
  readonly query: string
  /** 文件字段原文；空串表示来源笔记自身。 */
  readonly target: string
  headings(transform?: (items: readonly AddonWikilinkHeading[]) => readonly AddonSuggestionItem[]): AddonSuggestionResult
}

export interface AddonWikilinkBlockInfo {
  readonly stage: 'block'
  /** 已有块 ID；空串表示仅在明确确认后才会申请补写。 */
  readonly blockId: string
  /** 目标文档内 1 基首行及连续行数。 */
  readonly line: number
  readonly lineCount: number
}

export interface AddonWikilinkBlock extends AddonSuggestionItem {
  readonly wikilink: AddonWikilinkBlockInfo
}

export interface AddonWikilinkBlockQuery {
  readonly stage: 'block'
  readonly embed: boolean
  readonly from: number
  readonly to: number
  readonly query: string
  /** 实际文件字段，省略文件名时为空。 */
  readonly target: string
  /** 查询不补写块 ID。返回的候选由平台绑定来源、目标和版本。 */
  blocks(transform?: (items: readonly AddonWikilinkBlock[]) => readonly AddonSuggestionItem[]): AddonSuggestionResult
}

/** 数组是完整结果；部分就绪时只有 items 内的真实候选可确认。 */
export type AddonSuggestionResult =
  | readonly AddonSuggestionItem[]
  | { readonly status: 'partial' | 'ready'; readonly items: readonly AddonSuggestionItem[] }
  | { readonly status: 'failed' | 'loading' }

/** 只在本次查询有效。改词、重查、转阶段或释放后 signal 终止，迟到帧被丢弃。 */
export interface AddonSuggestionQuery {
  /** 同一面板跨查询、切签和阶段复用，直到关闭或释放。 */
  readonly sessionSignal?: AbortSignal
  /** 仅用户选用的双链实现、实际光标在有效双链字段内时提供。 */
  readonly wikilink?: AddonWikilinkQuery | AddonWikilinkHeadingQuery | AddonWikilinkBlockQuery
  readonly stage: string
  /** 当前筛选标签 ID，默认第一项。未提供标签时为 undefined。 */
  readonly filter?: string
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

/** 只读值快照，不向提供者暴露 DOM 事件或焦点元素。 */
export interface AddonSuggestionKeyboard {
  /** 当前按键的规范单段键名；无法绑定的字符为 null。 */
  readonly chord: string | null
  readonly key: string
  readonly code: string
  readonly ctrlKey: boolean
  readonly altKey: boolean
  readonly shiftKey: boolean
  readonly metaKey: boolean
  readonly repeat: boolean
  readonly source: 'editor' | 'search' | 'control'
}

/** 仅 onAccept 返回自有命令时传递给该命令，取自确认时的平台快照。 */
export interface AddonSuggestionCommandContext {
  readonly context: AddonSuggestionContext
  readonly item: AddonSuggestionItem
  readonly stage: string
  readonly filter?: string
  readonly key: 'Enter' | 'Tab' | 'click'
}

export interface AddonSuggestionEvent {
  readonly keyboard?: AddonSuggestionKeyboard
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
  readonly search?: {
    readonly label: string
    readonly autoFocus?: boolean
    /** afterVertical：上下键进入网格导航，编辑搜索词时复位。 */
    readonly gridNavigation?: 'auto' | 'afterVertical'
  }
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
  /** auto 沿用非空查询预选首行；first 始终选首个可确认项；none 不预选。 */
  readonly initialSelection?: 'auto' | 'first' | 'none'
  /** 组合键、搜索框扩展按键与其他控件分别显式订阅；跨类别时须同时允许。 */
  readonly keyPolicy?: { readonly modified?: boolean; readonly search?: boolean; readonly control?: boolean }
  /** 非空字面前缀；或在光标左侧本行末尾匹配的正则（首组为查询，缺省用整个匹配）；
   * 或本页同步判定，true 表示替换当前选区，亦可指定查询及替换范围。 */
  readonly trigger: string | RegExp | ((context: AddonSuggestionTriggerContext) => boolean | AddonSuggestionMatch | null)
  /** 默认 input、delete、commit、invoke。enter 须显式声明；[] 仅用专用键。 */
  readonly on?: readonly Exclude<AddonSuggestionCause, 'direct'>[]
  readonly allowSelection?: boolean
  /** 直达快捷键，id 与本组件命令共用局部命名空间。默认未绑定。 */
  readonly shortcut?: { readonly id: string; readonly defaultBindings?: readonly string[] }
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

/** experimental.suggestionPreview 1.0.0：纯视图描述；text 取候选的 insertText。 */
export type AddonSuggestionPreview =
  | { readonly kind: 'text' }
  | { readonly kind: 'callout'; readonly type: string }

/** 高亮变化时同步调用，返回 null 取消本项预览。 */
export type AddonSuggestionPreviewRenderer = (event: {
  readonly context: AddonSuggestionContext
  readonly item: AddonSuggestionItem
  readonly stage: string
}) => AddonSuggestionPreview | null

export interface AddonSuggestionPreviewFacet {
  /** 绑定自身已注册的联想局部 ID。单独释放仅撤下预览；联想释放时自动回收。 */
  register(id: string, render: AddonSuggestionPreviewRenderer): AddonSuggestionRegisterResult
}
