// #351 T02 附加组件页面 SDK 与装载协议——两端共享的单一契约。
//
// 形状来源：V02 验证票（#349）收敛的提议形状（docs/research/
// vsidian-addons-v02-page-sdk-probe.md），对应设计文档 §4（docs/design/
// vsidian-addon-api.md）。仍是草案：字段与接口名随公开声明冻结，不冒充
// 已发布稳定 API；本模块只承载协议类型与纯守卫（不依赖 vscode/DOM）。
//
// 机制要点（V02 实测放行）：
// - 组件提供独立浏览器 IIFE（chrome114 目标），执行后经构建辅助工具的
//   defineAddonPage 把工厂推入全局登记表；装载器核对入口身份后调用工厂
//   注入页面 SDK；
// - 共享 CM6 运行时位于 sdk.cm6——装载器由页面 bundle 自身构造，
//   注入的模块命名空间与生产控制器同一实例（组件不得重打包 CM6）；
// - 每 webview 资源授权（localResourceRoots + asWebviewUri），隔离由资源
//   服务按请求面板的许可面实现（1.82.3 桌面本地形态 URI 字符串跨面板相同）；
// - 代次硬边界：旧工厂注册、旧消息、迟到结果不能接入新代次。
import type { Extension } from '@codemirror/state'
import type { AddonHeadingFoldFacet } from './addonFoldApi'
import type { AddonHostSettingsFacet } from './addonHostSettingsApi'
import type { AddonSyntaxFacet } from './addonSyntaxApi'
import type { AddonSdkRefViewsFacet } from './addonRefViews'
import type { AddonRenderersFacet } from './addonRenderers'
import type { AddonThemeEnvironmentFacet } from './addonThemes'
import type { AddonSettingsContextFacet, AddonSettingsNavigationFacet } from './addonSettingsContextApi'
import type { AddonSettingsControlsFacet } from './addonSettingsUi'
import type { AddonViewHandle, AddonViewsFacet, AddonViewIdentityFacet } from './addonEditApi'
import type { AddonBehaviorsFacet, AddonBehaviorStateFacet } from './addonBehaviors'
import type { AddonSuggestionCommandContext, AddonSuggestionPreviewFacet, AddonSuggestionsFacet } from './addonSuggestions'
import type { AddonSuggestionCellFacet, AddonSuggestionLayoutFacet, AddonSuggestionRenderFacet } from './addonSuggestionLayout'
import type {
  AddonCommandDefinition,
  AddonCommandRegisterResult,
  AddonMenuItemDefinition,
} from './addonCommands'
import type { AddonUiButtonDefinition, AddonUiPanelDefinition } from './addonUi'
import type { GraphicMenuHit, LinkMenuHit, MenuContextSnapshot, MenuLinkKind, TableMenuHit } from './contextMenu'

/** #406 language 语法树读取子集（@codemirror/language 的最小暴露面）：
 *  只纳入「读树」函数——LRLanguage/foldGutter/indentUnit 等注册类成员不
 *  暴露（addon 不应借实验入口注册语言或改全局语言配置）；树与节点的
 *  类型消费经 type-only 导入（构建桥允许），无需值暴露。 */
export interface AddonCm6LanguageRuntime {
  readonly syntaxTree: (typeof import('@codemirror/language'))['syntaxTree']
  readonly ensureSyntaxTree: (typeof import('@codemirror/language'))['ensureSyntaxTree']
  readonly syntaxTreeAvailable: (typeof import('@codemirror/language'))['syntaxTreeAvailable']
}

/** 页面提供的共享 CM6 运行时（sdk.cm6）。值为本页 bundle
 *  内的模块命名空间对象——装载器由页面产物自身构造，因此与生产控制器
 *  共享同一份实例（构造器身份一致的机制来源）。language 是语法树读取
 *  函数子集（#406），非整模块命名空间。 */
export interface AddonCm6Runtime {
  readonly state: typeof import('@codemirror/state')
  readonly view: typeof import('@codemirror/view')
  readonly language: AddonCm6LanguageRuntime
}

/** T10（#359）SDK 命令面（仅编辑器页）：注册自己的可绑定命令——操作进入
 *  统一快捷键管理（冲突检查/绑定/清空/恢复），命令面板经宿主命令可达。
 *  命名空间由平台注入（`<addonId>.<localId>`）；同名注册与非法形状明确
 *  拒绝（普通 API 拒绝，不算故障）。
 *  #427 起回调携带目标视图句柄：执行时刻由平台解析当前活动视图（焦点
 *  嵌入内部 Live → 该实例，否则主正文；无活动视图 null）——组件无需
 *  自建焦点探针防御链。 */
export interface AddonSdkCommandsFacet {
  register(def: AddonCommandDefinition, handler: (target: AddonViewHandle | null,
    accepted?: AddonSuggestionCommandContext) => void): AddonCommandRegisterResult & { dispose(): void }
}

/** T11（#360）SDK 界面面（仅编辑器页）：往**平台预定义挂载点**新增自己
 *  的工具栏按钮与面板——不把内核容器、内置界面、菜单或设置框架交给作者
 *  接管（按钮槽位白名单、面板 dock 唯一宿主）。按钮动作二选一：挂接 T10
 *  已注册命令或自带回调（携当前活动视图句柄——T06 语义，在引用 B 中操作
 *  归 B 不误改父 A）；面板 mount/unmount 管内容根生命周期。随所属视图
 *  模式切换与组件退出完整回收（停用/故障/代次释放本页闭环）。 */
export interface AddonSdkUiFacet {
  /** 注册工具栏按钮（slot 缺省 toolbar——白名单外值拒绝） */
  registerButton(
    def: AddonUiButtonDefinition,
    onClick?: (target: AddonViewHandle | null) => void,
  ): {
    ok: boolean
    reason?: string
    /** 命名空间按钮 ID（ok 时给出） */
    id?: string
    dispose(): void
  }
  /** 注册面板（默认关闭；返回句柄含开闭控制——dispose 后全部拒绝） */
  registerPanel(def: AddonUiPanelDefinition): {
    ok: boolean
    reason?: string
    /** 命名空间面板 ID（ok 时给出） */
    id?: string
    dispose(): void
    open(): boolean
    close(): boolean
    isOpen(): boolean
  }
}

/** T10（#359）SDK 菜单面（仅编辑器页）：新增自己的右键菜单项——组件簇
 *  （addon.<组件 ID>）追加在内置三簇之后；label 自由文本、iconKey 须在
 *  平台图标 key 表。不提供覆写/隐藏/接管内置菜单项的任何入口（ADR-0012
 *  菜单边界）。 */
export interface AddonSdkMenusFacet {
  registerItem(def: AddonMenuItemDefinition): {
    ok: boolean
    reason?: string
    /** 命名空间菜单项 ID（ok 时给出） */
    id?: string
    dispose(): void
  }
}

/** 菜单谓词输入（when/enable 的结构化快照；与内核 MenuContextSnapshot 同源）。
 *  #436 起快照含三类可选场景命中负载（table/link/graphic），组成类型一并
 *  透出——组件谓词按 zone 消费负载字段（如 ctx.link?.kind） */
export type { MenuContextSnapshot, TableMenuHit, LinkMenuHit, MenuLinkKind, GraphicMenuHit }
// T05（#544）refViews 面 facet 的再导出（公开声明在 addonRefViews 单一
// 事实源；SDK 聚合面按页注入——签名提取与消费样例经本模块可达）
export type { AddonSdkRefViewsFacet } from './addonRefViews'

/** 通道请求结果：普通拒绝与组件异常分开（装载器只报协议性结束态；
 *  rejected = 宿主侧未注册 topic 或业务拒绝；timeout/released 由装载器
 *  本地终结——不依赖宿主存活） */
export type AddonChannelOutcome =
  | { ok: true; result: unknown }
  | { ok: false; reason: 'timeout' | 'released' | 'rejected' }

/** #582 页面生效语言：与平台 UI 共用 general.language 偏好 + 宿主显示
 *  语言解析后的快照，不读取浏览器/操作系统语言。 */
export interface AddonLocaleFacet {
  /** 当前语言代码（现有 en / zh-cn；string 为后续语言留口）。仅平台尚未
   *  成功装配语言包时为空串，与内核快照一致；只读查询不受代次释放影响。 */
  get(): string
  /** 只通知语言代码变化，不立即回放（首值经 get 读取）；回调前快照已
   *  更新。同一回调可独立多次订阅；返回幂等退订，代次释放自动回收，
   *  已释放代次的迟到订阅为 no-op。回调异常按组件运行期故障上报。 */
  onChange(listener: (locale: string) => void): () => void
}

/** 注入组件工厂的页面 SDK（T02 子集：页面装配、共享运行时、资源与通信
 * 生命周期；T06（#355）起编辑器页提供 views 面——统一视图句柄、快照与
 * 文本提交；T07（#356）起编辑器页提供 behaviors 面——可组合输入行为的
 * 注册与观察；T09（#358）起提供 renderers 面——代码块渲染提供者候选
 * 登记；六组稳定能力的其余部分属后续票） */
export interface VsidianAddonPageSdk {
  /** 本次装载身份：组件 ID + 装载代次 + 页面种类 */
  readonly addon: { id: string; generation: number; page: AddonPageKind }
  /** #582 编辑器页与设置页均提供；可选声明兼容旧宿主与既有 SDK 消费方。
   *  随平台语言即时通知，不重载组件工厂或丢失页面状态。 */
  readonly locale?: AddonLocaleFacet
  /** 前五项是 API 1.11.0 转正前的兼容路径，与顶层属性共享实例。
   *  使用旧路径或联想实验入口仍须在清单 experimental 声明对应范围。 */
  readonly experimental: {
    readonly cm6?: AddonCm6Runtime
    readonly headingFold?: AddonHeadingFoldFacet
    readonly viewIdentity?: AddonViewIdentityFacet
    readonly syntax?: AddonSyntaxFacet
    readonly hostSettings?: AddonHostSettingsFacet
    /** #876 仅为已声明该入口的组件提供正文临时预览。 */
    readonly suggestionPreview?: AddonSuggestionPreviewFacet
    /** #877 仅为已声明兼容范围的组件提供；未声明仍可使用稳定列表和常用控件。 */
    readonly suggestionLayout?: AddonSuggestionLayoutFacet
    /** #879 仅在组件清单显式声明兼容范围时提供的联想自绘入口。 */
    readonly suggestionRender?: AddonSuggestionRenderFacet
    /** 原生列表与网格的单项内容自绘，独立声明版本。 */
    readonly suggestionCell?: AddonSuggestionCellFacet
  }
  /** 仅编辑器页：复用本页 CM6 的 state、view 和 language 读树子集。 */
  readonly cm6?: AddonCm6Runtime
  /** 仅编辑器页：按 Live 实例查询与操作标题折叠。 */
  readonly headingFold?: AddonHeadingFoldFacet
  /** 仅编辑器页：从 CM6 EditorView 反查视图实例 ID。 */
  readonly viewIdentity?: AddonViewIdentityFacet
  /** 仅编辑器页：查询 Live 实例的行类型和行内标记。 */
  readonly syntax?: AddonSyntaxFacet
  /** 仅编辑器页：读取白名单内宿主设置的当前值。 */
  readonly hostSettings?: AddonHostSettingsFacet
  /** T06（#355）统一视图面（仅编辑器页；设置页为 undefined）：主正文、
   *  嵌入内部 Live 与悬停引用的句柄列表、快照读取、文本提交（默认原子
   *  或显式 joinPrevious）与选区/定位——来源身份由 SDK 注入 */
  readonly views?: AddonViewsFacet
  /** 仅编辑器页：根据输入结果显示候选，明确确认后由平台提交原子编辑。 */
  readonly suggestions?: AddonSuggestionsFacet
  /** T07（#356）输入行为面（仅编辑器页；设置页为 undefined）：注册可
   *  组合输入行为（按有效序依次修饰同次操作，后续行为读取前序结果，
   *  每次修饰按自己的原子声明提交）与只读输入观察——注册与观察分开，
   *  onChanged 不是原操作的第二写入口 */
  readonly behaviors?: AddonBehaviorsFacet
  /** #476 行为禁用态只读面（编辑器页与设置页**均提供**）：查询本组件
   *  行为启用快照（运行态 + 被禁行为局部 id 集）与订阅变化（宿主落库
   *  后即时通知）。只读——无任何写入宿主状态的成员；与 behaviors 面
   *  分开（register 在设置页无意义，本面只报事实）。组件被停用后设置
   *  页不卸载，本面仍可查询与订阅（灰态消费场景） */
  readonly behaviorState?: AddonBehaviorStateFacet
  /** #553 设置页上下文面（仅设置页提供；编辑器页为 undefined）：「组件
   *  设置」详情的平台侧上下文——作用域标签状态（user/workspace + 工作
   *  区在场）与搜索定位目标（def/group 键）的快照读取与变化订阅。数据
   *  源是设置页的平台外壳（作用域切换与 #472 定位链路），组件经本面
   *  取得这些信息而不读取平台私有 DOM。onLocateTarget 订阅即回放当前
   *  挂起目标（页面装载晚于定位到达的补投；null 表示清除） */
  readonly settingsContext?: AddonSettingsContextFacet
  /** #799 仅自绘设置页：可单独使用，也可继续全部自绘。 */
  readonly settingsControls?: AddonSettingsControlsFacet
  /** #792 仅编辑器页：定位本组件设置，可在目标页提供一次轻提示。 */
  readonly settingsNavigation?: AddonSettingsNavigationFacet
  /** T10（#359）命令面（仅编辑器页；设置页为 undefined） */
  readonly commands?: AddonSdkCommandsFacet
  /** T10（#359）菜单面（仅编辑器页；设置页为 undefined） */
  readonly menus?: AddonSdkMenusFacet
  /** T09（#358）渲染提供者面（仅编辑器页；设置页为 undefined）：登记
   *  代码块渲染候选——可序列化声明上报宿主参与确定性选择，回调留在
   *  本页执行；生效表广播回来后才承担挂载（顺序不靠装载竞速） */
  readonly renderers?: AddonRenderersFacet
  /** T05（#544）只读引用视图面（仅编辑器页；设置页为 undefined）：请求
   *  内核引用浮窗与本次请求关闭句柄（单页单浮窗，新请求替换旧请求）；
   *  T06 起在同一 facet 上扩展组件容器挂载入口 */
  readonly refViews?: AddonSdkRefViewsFacet
  /** #546 T07 主题环境面（仅编辑器页；设置页为 undefined）：VSCode 实际
   *  生效主题的明暗快照与变化订阅（四态两轴投影——亮色高对比不为暗；
   *  重复值不通知；通知在缓存更新后送达——回调中 get 拿新值；代次释放
   *  自动退订）。快照源为宿主事件推送，不由组件自行嗅探样式环境 */
  readonly themeEnvironment?: AddonThemeEnvironmentFacet
  /** T11（#360）界面面（仅编辑器页；设置页为 undefined）：工具栏按钮与
   *  面板的挂载注册（平台预定义挂载点——不接管内核容器） */
  readonly ui?: AddonSdkUiFacet
  /** 编辑器页：登记 CM6 扩展（经页面装配槽挂载；返回是否被接受） */
  registerExtension(extension: Extension): boolean
  /** 设置页：取得本组件的挂载根（编辑器页返回 null；重复调用各建新根） */
  mountRoot(): HTMLElement | null
  /** 取组件安装目录内资源的本页地址（宿主装载时已按本 webview 授权；
   *  字面 `..` 等越界相对路径返回 null——#395 P3 措辞降级：本层只拦字面
   *  形态，是防呆层而非安全边界，编码变形与同 realm 直连不在防线内；
   *  有效边界是 localResourceRoots 包含性 + 宿主 realpath 守卫） */
  resourceUri(relativePath: string): string | null
  /** 页面 → 宿主 JSON 请求（载荷与结果可序列化；结束态见 AddonChannelOutcome） */
  readonly channel: {
    request(topic: string, payload: unknown, opts?: { timeoutMs?: number }): Promise<AddonChannelOutcome>
  }
  /** 登记释放回调（停用/故障/代次回收时执行；重复释放无害） */
  onDispose(callback: () => void): void
}

export type AddonPageKind = 'editor' | 'settings'

/** 组件工厂：由构建辅助工具的 defineAddonPage 登记，装载器注入 SDK 调用 */
export type AddonPageFactory = (sdk: VsidianAddonPageSdk) => void

/** IIFE 执行后的登记形态（构建桥的 defineAddonPage 写入全局登记表） */
export interface AddonPageRegistration {
  addonId: string
  factory: AddonPageFactory
  /** 登记时刻的时间戳（装载器判定迟到注册用） */
  registeredAt: number
}

/** 宿主下发的装载指令载荷（URI 均由宿主经本 webview 的 asWebviewUri 构造） */
export interface AddonLoadManifest {
  addonId: string
  generation: number
  page: AddonPageKind
  /** 本代次经宿主兼容检查的已声明实验入口；缺省不启用新增实验。 */
  experimental?: readonly string[]
  /** 入口脚本的本页地址（须在 localResourceRoots 许可面内，否则资源服务拒绝） */
  scriptUri: string
  /** 随装载注入的样式表地址（逐条独立装载，互不牵连） */
  cssUris?: string[]
  /** 资源子目录的本页基址（resourceUri 的解析锚；缺省时 resourceUri 恒 null） */
  resourceBase?: string
}

/** 装载结果（授权脚本 + 身份核对 + 工厂装配的复合结局） */
export type AddonLoadOutcome =
  | {
      ok: true
      /** 逐条样式的装载结局：authorized = 表已装载可读；denied = 拒绝/失败 */
      css: Array<{ uri: string; status: 'authorized' | 'denied' }>
    }
  | { ok: false; reason: AddonLoadFailureReason; detail?: string }

export type AddonLoadFailureReason =
  /** 同一组件已在装载中（对齐设计 §2.2 的 AlreadyRegistered 语义） */
  | 'already-loaded'
  /** 脚本装载失败：未授权路径被资源服务拒绝、404 或网络失败 */
  | 'script-load-failed'
  /** 登记身份与本次入口身份不符（加载器核对组件 ID） */
  | 'identity-mismatch'
  /** 脚本执行完成但没有登记任何工厂 */
  | 'no-factory-registered'
  /** 工厂或同步装配抛出可归因异常——已按故障释放全部注册 */
  | 'factory-error'

/** 卸载结果（代次核对是硬边界：旧代次指令不生效） */
export type AddonUnloadOutcome =
  | { ok: true }
  | { ok: false; reason: 'not-loaded' | 'stale-generation' | 'already-released' }

/** 宿主 → 页面装载指令 */
export type AddonPageDirective =
  | { type: 'addon.load'; manifest: AddonLoadManifest }
  | { type: 'addon.unload'; addonId: string; generation: number }
  | {
      type: 'addon.channel.reply'
      addonId: string
      generation: number
      requestId: string
      outcome: AddonChannelOutcome
    }
  | { type: 'addon.fault'; addonId: string; generation: number; reason?: string }

/** 页面 → 宿主出站消息 */
export type AddonPageOutbound =
  | {
      type: 'addon.loaded'
      addonId: string
      generation: number
      /** 发出消息的页面种类（宿主按面对比代次——编辑器/设置两计数器独立） */
      page: AddonPageKind
      outcome: AddonLoadOutcome
    }
  | {
      type: 'addon.unloaded'
      addonId: string
      generation: number
      outcome: AddonUnloadOutcome
      /** 释放时已执行的回调数与仍滞留的通道请求数（释放完整性证据） */
      disposals: number
      releasedRequests: number
    }
  | {
      type: 'addon.faulted'
      addonId: string
      generation: number
      page: AddonPageKind
      reason: string
    }
  | {
      type: 'addon.channel.request'
      addonId: string
      generation: number
      page: AddonPageKind
      requestId: string
      topic: string
      payload: unknown
    }

/** 装载器观测快照（宿主断言与测试的序列化面） */
export interface AddonLoaderStats {
  page: AddonPageKind
  /** cm6 共享运行时是否由本页注入（构造器身份一致的装载器侧证据） */
  cm6Shared: boolean
  /** 活跃装载（按组件 ID） */
  active: Array<{ addonId: string; generation: number }>
  /** 活跃装载持有的授权样式表数（释放撤下的观测面） */
  cssLinksActive: number
  /** 历史终结记录（释放/故障/拒绝均留痕） */
  history: Array<{
    addonId: string
    generation: number
    ended: 'released' | 'faulted' | 'load-failed'
    reason?: string
    detail?: string
    disposals?: number
  }>
  counters: {
    staleUnloadRejected: number
    lateChannelRepliesDropped: number
    lateRegistrationsDropped: number
    unsolicitedRegistrationsDropped: number
    releasedChannelRequests: number
    channelTimeouts: number
  }
}

// ---- 协议守卫（消息桥 isHostToWebview/isWebviewToHost 的 addon 分支消费） ----

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isAddonChannelOutcome(value: unknown): value is AddonChannelOutcome {
  if (!isRecord(value)) return false
  if (value.ok === true) return 'result' in value
  return value.ok === false && (value.reason === 'timeout' || value.reason === 'released' || value.reason === 'rejected')
}

function isAddonLoadOutcome(value: unknown): value is AddonLoadOutcome {
  if (!isRecord(value)) return false
  if (value.ok === true) return Array.isArray(value.css)
  return (
    value.ok === false &&
    typeof value.reason === 'string' &&
    ['already-loaded', 'script-load-failed', 'identity-mismatch', 'no-factory-registered', 'factory-error']
      .includes(value.reason) &&
    (value.detail === undefined || typeof value.detail === 'string')
  )
}

function isAddonUnloadOutcome(value: unknown): value is AddonUnloadOutcome {
  if (!isRecord(value)) return false
  if (value.ok === true) return true
  return (
    value.ok === false &&
    (value.reason === 'not-loaded' || value.reason === 'stale-generation' || value.reason === 'already-released')
  )
}

function isAddonLoadManifest(value: unknown): value is AddonLoadManifest {
  if (!isRecord(value)) return false
  if (typeof value.addonId !== 'string' || typeof value.generation !== 'number' ||
    (value.page !== 'editor' && value.page !== 'settings') || typeof value.scriptUri !== 'string') {
    return false
  }
  if (value.cssUris !== undefined &&
    (!Array.isArray(value.cssUris) || !value.cssUris.every((uri) => typeof uri === 'string'))) {
    return false
  }
  if (value.experimental !== undefined &&
    (!Array.isArray(value.experimental) || !value.experimental.every((key) => typeof key === 'string'))) {
    return false
  }
  return value.resourceBase === undefined || typeof value.resourceBase === 'string'
}

/** 宿主 → 页面装载指令守卫（addonPage.directive 消息体内层） */
export function isAddonPageDirective(value: unknown): value is AddonPageDirective {
  if (!isRecord(value) || typeof value.type !== 'string') return false
  switch (value.type) {
    case 'addon.load':
      return isAddonLoadManifest(value.manifest)
    case 'addon.unload':
    case 'addon.fault':
      return typeof value.addonId === 'string' && typeof value.generation === 'number' &&
        (value.reason === undefined || typeof value.reason === 'string')
    case 'addon.channel.reply':
      return typeof value.addonId === 'string' && typeof value.generation === 'number' &&
        typeof value.requestId === 'string' && isAddonChannelOutcome(value.outcome)
    default:
      return false
  }
}

/** 页面 → 宿主出站消息守卫（addonPage.outbound 消息体内层） */
export function isAddonPageOutbound(value: unknown): value is AddonPageOutbound {
  if (!isRecord(value) || typeof value.type !== 'string') return false
  const pageValid = value.page === 'editor' || value.page === 'settings'
  switch (value.type) {
    case 'addon.loaded':
      return pageValid && typeof value.addonId === 'string' && typeof value.generation === 'number' &&
        isAddonLoadOutcome(value.outcome)
    case 'addon.unloaded':
      return typeof value.addonId === 'string' && typeof value.generation === 'number' &&
        isAddonUnloadOutcome(value.outcome) && typeof value.disposals === 'number' &&
        typeof value.releasedRequests === 'number'
    case 'addon.faulted':
      return pageValid && typeof value.addonId === 'string' && typeof value.generation === 'number' &&
        typeof value.reason === 'string'
    case 'addon.channel.request':
      return pageValid && typeof value.addonId === 'string' && typeof value.generation === 'number' &&
        typeof value.requestId === 'string' && typeof value.topic === 'string' && 'payload' in value
    default:
      return false
  }
}

/** 装载器观测快照守卫（view.state.addonPage 探针字段；集成断言面） */
export function isAddonLoaderStats(value: unknown): value is AddonLoaderStats {
  if (!isRecord(value)) return false
  if (value.page !== 'editor' && value.page !== 'settings') return false
  if (typeof value.cm6Shared !== 'boolean' || !Array.isArray(value.active) ||
    typeof value.cssLinksActive !== 'number' || !Array.isArray(value.history) || !isRecord(value.counters)) {
    return false
  }
  if (!value.active.every((entry) => isRecord(entry) && typeof entry.addonId === 'string' && typeof entry.generation === 'number')) {
    return false
  }
  if (!value.history.every((entry) => isRecord(entry) && typeof entry.addonId === 'string' &&
    typeof entry.generation === 'number' &&
    (entry.ended === 'released' || entry.ended === 'faulted' || entry.ended === 'load-failed') &&
    (entry.reason === undefined || typeof entry.reason === 'string') &&
    (entry.detail === undefined || typeof entry.detail === 'string') &&
    (entry.disposals === undefined || typeof entry.disposals === 'number'))) {
    return false
  }
  const counters = value.counters as Record<string, unknown>
  return ['staleUnloadRejected', 'lateChannelRepliesDropped', 'lateRegistrationsDropped',
    'unsolicitedRegistrationsDropped', 'releasedChannelRequests', 'channelTimeouts']
    .every((key) => typeof counters[key] === 'number')
}
