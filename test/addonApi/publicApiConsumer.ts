// #362 T13 附加组件公开声明的编译期消费者（消费编译验证）。
//
// 职责（票面验收：「六组已实现接口有公开声明……消费编译不导入内部
// 控制器」）：本文件只从公开事实源模块导入声明并做类型级钉住断言——
// 删除公开成员、收窄枚举或改 facet 形状会让 `npm run compile` 失败。
// 纪律由 test/unit/addonApiSurface.test.ts 钉住：
// - 导入模块白名单 = src/shared 的 addon 公开模块 + 宿主导出面
//   （addonWiring / addonRegistry，仅 type-only——它们 import vscode，
//   值导入会引入内部装配依赖）；
// - 禁止导入 src/webview、src/host 其余模块（内部控制器不作 SDK）。
//
// 本文件不是运行时测试（vitest 不收集；无 .test 后缀）——它是「三类公开
// 消费样例可编译」的最小常驻形态，与 test/fixtures/addon-v02/ 的行为样例
// 互补：这里钉签名形状，夹具钉行为。
import {
  ADDON_API_VERSION,
  ADDON_IDENTITY_MANIFEST_VERSION,
  ADDON_MANIFEST_FIELD,
  type AddonDeclarationParseResult,
  type AddonIdentityDeclaration,
  type AddonRegisterRejection,
  type AddonStatusKind,
} from '../../src/shared/addonIdentity'
import type { AddonApiEntry, AddonApiGroup, AddonApiReleaseRecord } from '../../src/shared/addonApiCatalog'
import type { AddonResourceManager, AddonResourceManifest, AddonResourceReader } from '../../src/shared/addonRuntimeResources'
import type { AddonDocNavRequest, AddonDocNavResult, AddonDocNavLocate, AddonDocNavRejection } from '../../src/shared/addonNavApi'
import type {
  AddonChannelOutcome,
  AddonCm6Runtime,
  AddonLoadFailureReason,
  AddonLocaleFacet,
  AddonPageFactory,
  AddonPageKind,
  AddonSdkCommandsFacet,
  GraphicMenuHit,
  LinkMenuHit,
  MenuContextSnapshot,
  MenuLinkKind,
  TableMenuHit,
  VsidianAddonPageSdk,
} from '../../src/shared/addonPage'
import type {
  AddonSettingsContextFacet,
  AddonSettingsLocateTarget,
  AddonSettingsNavigationFacet,
  AddonSettingsScopeSnapshot,
  AddonSettingsToast,
} from '../../src/shared/addonSettingsContextApi'
import type {
  AddonMarkdownPreviewProvider,
  AddonRefAnchor,
  AddonRefEmbedHandle,
  AddonRefEmbedOutcome,
  AddonRefEmbedRejection,
  AddonRefEmbedRequest,
  AddonRefPopupHandle,
  AddonRefPopupOutcome,
  AddonRefPopupRejection,
  AddonRefPopupRequest,
  AddonRefTargetSpec,
  AddonSdkRefViewsFacet,
} from '../../src/shared/addonRefViews'
import type {
  AddonApplyEditsRequest,
  AddonApplyEditsResult,
  AddonEditCredential,
  AddonEditHistory,
  AddonEditRejection,
  AddonEditorSnapshot,
  AddonSelectionRange,
  AddonViewHandle,
  AddonViewIdentityFacet,
  AddonViewInfo,
  AddonViewType,
  AddonViewsFacet,
} from '../../src/shared/addonEditApi'
import type {
  AddonHeadingFoldApplyOptions,
  AddonHeadingFoldCommandResult,
  AddonHeadingFoldFacet,
  AddonHeadingFoldOperation,
  AddonHeadingFoldQueryResult,
  AddonHeadingFoldRejection,
  AddonHeadingFoldSpan,
} from '../../src/shared/addonFoldApi'
import type {
  AddonSyntaxFacet,
  AddonSyntaxInlineKind,
  AddonSyntaxInlineResult,
  AddonSyntaxLineKind,
  AddonSyntaxLineTypeResult,
  AddonSyntaxRejection,
} from '../../src/shared/addonSyntaxApi'
import {
  ADDON_HOST_SETTING_KEYS,
  type AddonHostSettingGetResult,
  type AddonHostSettingsFacet,
  type AddonHostSettingKey,
  type AddonHostSettingsRejection,
  type AddonHostSettingValue,
} from '../../src/shared/addonHostSettingsApi'
import {
  resolveAddonBehaviorName,
  type AddonBehaviorChangeEvent,
  type AddonBehaviorEnabledState,
  type AddonBehaviorInputPlan,
  type AddonBehaviorName,
  type AddonBehaviorRegistration,
  type AddonBehaviorsFacet,
  type AddonBehaviorRegisterResult,
  type AddonBehaviorRunState,
  type AddonBehaviorStateFacet,
} from '../../src/shared/addonBehaviors'
import type {
  AddonLocalizedText,
  AddonSettingDefinition,
  AddonSettingGroup,
  AddonSettingSearchEntry,
  AddonSettingSource,
  AddonSettingValue,
} from '../../src/shared/addonSettings'
import type { AddonStorageFacet, AddonStorageRejection } from '../../src/shared/addonStorage'
import {
  ADDON_PASTE_RULES_CONDITION_NODES_LIMIT,
  ADDON_PASTE_RULES_EVAL_STEP_BUDGET,
  ADDON_PASTE_RULES_MAX_DEPTH,
  ADDON_PASTE_RULES_MAX_PER_ADDON,
  ADDON_PASTE_RULES_REGEX_INPUT_LIMIT,
  ADDON_PASTE_RULES_REGEX_PATTERN_LIMIT,
  type AddonPasteCondition,
  type AddonPasteConditionNode,
  type AddonPasteNestedRule,
  type AddonPastePredicate,
  type AddonPasteRuleDeclaration,
  type AddonPasteRuleOutput,
  type AddonPasteRulesRegisterResult,
  type AddonPasteRulesSnapshot,
} from '../../src/shared/addonPasteRules'
import type {
  AddonCalloutDeclaration, AddonCalloutRegistration, AddonCalloutsFacet,
} from '../../src/shared/addonCallouts'
import type {
  AddonRendererRegistration,
  AddonRenderersFacet,
} from '../../src/shared/addonRenderers'
import {
  CODEX_THEME_ID,
  addonThemeEnvironmentEqual,
  addonThemeEnvironmentOf,
  addonThemeRefOf,
  isAddonThemeEnvironmentPayload,
  isAddonThemesStatePayload,
  resolveActiveTheme,
  resolveThemePreferred,
  validateAddonThemeBatch,
  type AddonThemeCandidate,
  type EditorThemeDeclaration,
  type DiagramThemeDeclaration,
  type AddonThemeDeclaration,
  type AddonThemeEnvironment,
  type AddonThemeEnvironmentFacet,
  type AddonThemeEnvironmentKind,
  type AddonThemeRegisterOutcome,
  type AddonThemesRegistrationFacet,
  type AddonThemesStatePayload,
} from '../../src/shared/addonThemes'
import type {
  AddonCommandDefinition,
  AddonMenuItemDefinition,
} from '../../src/shared/addonCommands'
import type {
  AddonUiButtonDefinition,
  AddonUiPanelDefinition,
} from '../../src/shared/addonUi'
import {
  validateAddonExportConverterDeclaration,
  type AddonExportConverterDeclaration,
  type AddonExportConvertersContextApi,
  type AddonExportFormat,
  type AddonExportTheme,
} from '../../src/shared/addonExportApi'
import type {
  AddonDefinition,
  AddonEnableContext,
  AddonSettingsContextApi,
  AddonSettingsGetSnapshot,
  AddonSetupContext,
} from '../../src/host/addons/addonRegistry'
import type { VsidianAddonExports } from '../../src/host/addons/addonWiring'

/** 双向可赋值 = 类型相等（钉 union 成员集：多一个、少一个成员都失败） */
type Equals<T, U> = [T] extends [U] ? ([U] extends [T] ? true : false) : false

/** 从结果 union 提取失败分支的 reason 成员（naked 泛型参数触发分配：逐
 *  成员匹配 { ok: false } 分支，成功分支归 never） */
type FailureReason<T> = T extends { ok: false; reason: infer R } ? R : never

// ---- 值消费（shared 公开常量可被组件作者导入） ----

/** 宿主当前候选稳定 API 版本（「1.0.0」——候选，未发布） */
export const consumedApiVersion: string = ADDON_API_VERSION
/** 私有身份声明字段名（「vsidianAddon」） */
export const consumedManifestField: string = ADDON_MANIFEST_FIELD
/** 身份声明格式版本（1，与 API 版本分开） */
export const consumedManifestVersion: number = ADDON_IDENTITY_MANIFEST_VERSION

// ---- 枚举钉住（可辨认拒绝/状态是接口冻结面：新增或删除成员都是契约变更） ----

/** T06 八种可辨认编辑拒绝 */
export type PinnedEditRejections =
  | 'view-disposed'
  | 'read-only'
  | 'suspended'
  | 'stale-snapshot'
  | 'history-boundary'
  | 'conflict'
  | 'error'
  | 'invalid-request'
export const editRejectionsPinned: Equals<AddonEditRejection, PinnedEditRejections> = true

/** T01 四种注册拒绝 */
export type PinnedRegisterRejections =
  | 'not-addon-extension'
  | 'extension-not-in-host'
  | 'incompatible-api'
  | 'already-registered'
export const registerRejectionsPinned: Equals<AddonRegisterRejection, PinnedRegisterRejections> = true

/** 七种组件状态（设置页呈现面） */
export type PinnedStatusKinds =
  | 'registered'
  | 'activating'
  | 'awaiting-registration'
  | 'incompatible'
  | 'activation-failed'
  | 'host-unavailable'
  | 'invalid-declaration'
export const statusKindsPinned: Equals<AddonStatusKind, PinnedStatusKinds> = true

/** 页面文本坐标与撤回边界声明（LF/UTF-16；atomic|joinPrevious） */
export const viewTypesPinned: Equals<AddonViewType, 'main' | 'embed' | 'hover'> = true
export const editHistoryPinned: Equals<AddonEditHistory, 'atomic' | 'joinPrevious'> = true
export const settingSourcesPinned: Equals<AddonSettingSource, 'default' | 'user' | 'workspace'> = true

/** #590 设置读取快照的两层显式值成员（可选：字段缺席编译合法 = 旧形态
 *  消费不受影响；workspaceValues 的 null 表无工作区）。样例即编译期钉住：
 *  字段名或类型收窄会让 compile 失败；扩态是契约变更，须同步台账/文档 */
export const settingsGetSnapshotSample: AddonSettingsGetSnapshot = {
  values: { theme: 'compact' },
  sources: { theme: 'user' },
  userValues: { theme: 'default' },
  workspaceValues: { theme: 'compact' },
}
export const settingsGetSnapshotLayerless: AddonSettingsGetSnapshot = {
  values: { theme: 'default' },
  sources: { theme: 'default' },
  userValues: {},
  workspaceValues: null,
}
/** 旧形状样例（#590 前仅 values/sources 两字段）：两新字段全体缺席仍可
 *  赋值——把「可选」钉在实例上，误改必填（去掉 `?`）即本样例编译失败 */
export const settingsGetSnapshotLegacyShape: AddonSettingsGetSnapshot = {
  values: { theme: 'light' },
  sources: { theme: 'default' },
}

/** 通道结束态（timeout/released 本地终结；rejected 宿主侧拒绝） */
export type PinnedChannelReasons = 'timeout' | 'released' | 'rejected'
export const channelOutcomePinned: Equals<FailureReason<AddonChannelOutcome>, PinnedChannelReasons> = true

/** T07 行为注册拒绝码 */
export type PinnedBehaviorReasons = 'invalid-registration' | 'duplicate-id' | 'not-editor-page' | 'released'
export const behaviorReasonsPinned: Equals<FailureReason<AddonBehaviorRegisterResult>, PinnedBehaviorReasons> = true

/** #541 T01 粘贴规则注册拒绝码 */
export type PinnedPasteRulesReasons = 'invalid-declaration' | 'duplicate-id' | 'too-many' | 'released'
export const pasteRulesReasonsPinned: Equals<FailureReason<AddonPasteRulesRegisterResult>, PinnedPasteRulesReasons> = true
/** 粘贴规则预算常量（规格 §4.4 集中定义——宿主与页面同源） */
export const pasteRulesBudgetsPinned: [
  number, number, number, number, number, number,
] = [
  ADDON_PASTE_RULES_MAX_PER_ADDON, ADDON_PASTE_RULES_MAX_DEPTH, ADDON_PASTE_RULES_EVAL_STEP_BUDGET,
  ADDON_PASTE_RULES_REGEX_PATTERN_LIMIT, ADDON_PASTE_RULES_REGEX_INPUT_LIMIT, ADDON_PASTE_RULES_CONDITION_NODES_LIMIT,
]
/** 声明与快照形态的编译期消费（作者提交声明 / 平台广播快照） */
export const pasteRuleDeclarationSample: AddonPasteRuleDeclaration = {
  id: 'sample-link',
  match: { tag: 'span', attributes: [{ name: 'data-sample-url' }] },
  output: {
    kind: 'template',
    template: '[{{label}}]({{url}})',
    slots: {
      label: { source: { kind: 'text' } },
      url: { source: { kind: 'attribute', name: 'data-sample-url' }, url: true },
    },
  },
}
export const pasteRulesSnapshotSample: AddonPasteRulesSnapshot = { version: 1, rules: [] }
export const pasteRuleInlineMathSample: AddonPasteRuleDeclaration = {
  id: 'sample-inline-math',
  match: { tag: 'SPAN', attributes: [{ name: 'class', value: 'katex' }] },
  output: { kind: 'template', template: '{{tex}}', slots: { tex: { source: { kind: 'text' }, inlineMath: true } } },
}
export const pasteRuleBlockMathSample: AddonPasteRuleDeclaration = {
  id: 'sample-block-math',
  match: { tag: 'SPAN', attributes: [{ name: 'class', value: 'katex-display' }] },
  output: { kind: 'template', template: '{{tex}}', slots: { tex: { source: { kind: 'text' }, blockMath: true } } },
}
// 既有消费者仍只需区分 discard 与 template。
export const pasteRuleTemplate = (output: AddonPasteRuleOutput): string =>
  output.kind === 'discard' ? '' : output.template

/** #542 T02 高级声明的编译期消费：条件树、正则谓词与捕获组、嵌套子规则 */
export const pasteRuleConditionSample: AddonPasteCondition = {
  all: [
    { kind: 'attribute', name: 'data-kind', value: 'card' },
    {
      any: [
        { kind: 'attribute-regex', name: 'data-src', regex: { pattern: '^https://', flags: 'i' } },
        { not: { kind: 'text-regex', regex: { pattern: '^\s*$' } } },
      ],
    },
  ],
}
export const pasteRuleConditionNodeSample: AddonPasteConditionNode = { kind: 'attribute', name: 'data-x' }
export const pasteRulePredicateSample: AddonPastePredicate = { kind: 'text-regex', regex: { pattern: 'a+', flags: 'm' } }
export const pasteRuleRegexSlotDeclaration: AddonPasteRuleDeclaration = {
  id: 'sample-regex-slot',
  match: {
    tag: 'span',
    condition: { all: [{ kind: 'attribute-regex', name: 'data-sample-ref', regex: { pattern: '^refs?/' } }] },
  },
  output: {
    kind: 'template',
    template: '§{{no}}',
    slots: {
      no: { source: { kind: 'attribute-regex', name: 'data-sample-ref', regex: { pattern: '^refs/(?<no>\d+)$' }, group: 'no' } },
    },
  },
}
export const pasteRuleNestedDeclaration: AddonPasteRuleDeclaration = {
  id: 'sample-nested-card',
  match: { tag: 'div', attributes: [{ name: 'data-sample-card' }] },
  output: {
    kind: 'template',
    template: '> {{body}}',
    slots: {
      body: {
        source: {
          kind: 'children',
          rules: [{
            id: 'inner-link',
            match: { tag: 'span', attributes: [{ name: 'data-sample-inner-url' }] },
            output: {
              kind: 'template',
              template: '[{{t}}]({{u}})',
              slots: {
                t: { source: { kind: 'text-regex', regex: { pattern: '^\S+$' }, group: 0 } },
                u: { source: { kind: 'attribute', name: 'data-sample-inner-url' }, url: true },
              },
            },
          }],
        },
      },
    },
  },
}
export const pasteRuleNestedRuleSample: AddonPasteNestedRule = {
  id: 'inner-standalone',
  priority: 1,
  match: { tag: 'span' },
  output: { kind: 'discard' },
}

/** T02 五种装载失败原因 */
export type PinnedLoadFailureReasons =
  | 'already-loaded'
  | 'script-load-failed'
  | 'identity-mismatch'
  | 'no-factory-registered'
  | 'factory-error'
export const loadFailureReasonsPinned: Equals<AddonLoadFailureReason, PinnedLoadFailureReasons> = true

// ---- facet 形状钉住（Pick 键不存在即编译失败——删除/改名公开成员被发现） ----

/** 页面 SDK 公开面（含 behaviorState 与 refViews 只读面）。 */
export type SdkSurface = Pick<
  VsidianAddonPageSdk,
  | 'addon'
  | 'locale'
  | 'experimental'
  | 'views'
  | 'suggestions'
  | 'behaviors'
  | 'behaviorState'
  | 'settingsContext'
  | 'settingsNavigation'
  | 'settingsControls'
  | 'commands'
  | 'menus'
  | 'renderers'
  | 'refViews'
  | 'ui'
  | 'registerExtension'
  | 'mountRoot'
  | 'resourceUri'
  | 'channel'
  | 'onDispose'
>

/** #582 页面语言：两方法只读面，string 为后续语言留口。 */
export type LocaleSurface = Pick<AddonLocaleFacet, 'get' | 'onChange'>
export const localeSnapshotPinned: Equals<ReturnType<AddonLocaleFacet['get']>, string> = true
export const localeCallbackPinned: Equals<Parameters<Parameters<AddonLocaleFacet['onChange']>[0]>, [string]> = true
export const localeUnsubscribePinned: Equals<ReturnType<AddonLocaleFacet['onChange']>, () => void> = true
export const localeOptionalPinned: Equals<VsidianAddonPageSdk['locale'], AddonLocaleFacet | undefined> = true
/** 旧 SDK 结构不提供 locale 仍可赋给新声明；误改必填成员会使本消费编译失败。 */
export const sdkWithoutLocaleCompatible = (sdk: Omit<VsidianAddonPageSdk, 'locale'>): VsidianAddonPageSdk => sdk
/** 特性检测后先取首值，再观察变化；旧宿主不猜测浏览器/系统语言。 */
export const consumePageLocale = (
  sdk: VsidianAddonPageSdk,
  renderLabels: (locale: string) => void,
): (() => void) | undefined => {
  const locale = sdk.locale
  if (!locale) return undefined
  renderLabels(locale.get())
  const off = locale.onChange(renderLabels)
  sdk.onDispose(off)
  return off
}

/** views 面（枚举/获取/创建/销毁订阅） */
export type ViewsSurface = Pick<AddonViewsFacet, 'list' | 'get' | 'onCreated' | 'onDisposed' | 'openDocument'>
export type DocumentNavigationShapes = { request: AddonDocNavRequest; result: AddonDocNavResult; locate: AddonDocNavLocate; rejection: AddonDocNavRejection }
export const documentNavigationSample: AddonDocNavRequest = { sourceInstanceId: 'main', target: 'notes/target.md', locate: { kind: 'line', line: 3 } }
export const documentNavigationConsume = (views: AddonViewsFacet, request: AddonDocNavRequest): Promise<AddonDocNavResult> => views.openDocument(request)
/** 实验入口 cm6 运行时（state/view 整命名空间 + #406 language 语法树子集） */
export type Cm6RuntimeSurface = Pick<AddonCm6Runtime, 'state' | 'view' | 'language'>
export type Cm6LanguageSurface = Pick<
  AddonCm6Runtime['language'],
  'syntaxTree' | 'ensureSyntaxTree' | 'syntaxTreeAvailable'
>
export type SuggestionsSurface = Pick<NonNullable<VsidianAddonPageSdk['suggestions']>, 'register'>
type Registration = Parameters<SuggestionsSurface['register']>[0]
type Confirmation = {
  readonly context: Parameters<Registration['query']>[0]
  readonly item: Parameters<NonNullable<Registration['onAccept']>>[0]['item']
  readonly stage: string
  readonly filter?: string
  readonly key: 'Enter' | 'Tab' | 'click'
}
export const legacyCommand: Parameters<AddonSdkCommandsFacet['register']>[1] = (target: AddonViewHandle | null) => {
  if (target) target.editor.getSnapshot()
}
export const legacyExperiments = (old: Omit<Experiments, 'suggestionCell'>): Experiments => old
export const consumeCell = (sdk: VsidianAddonPageSdk) =>
  sdk.experimental.suggestionCell?.register('emoji', (root, item, signal) => {
    root.textContent = item.label
    signal.addEventListener('abort', () => root.replaceChildren(), { once: true })
  })
export const gridSample: Registration = {
  id: 'grid', purpose: 'grid', name: 'Grid', trigger: ':', initialSelection: 'first',
  controls: { search: { label: 'Grid', gridNavigation: 'afterVertical' } },
  query: (_, { sessionSignal }) => sessionSignal?.aborted ? [] :
    [{ id: 'a', label: 'A', disabled: true, disabledReason: 'Unavailable', insertText: '' }],
}
export type SuggestionRenderSurface = Pick<NonNullable<VsidianAddonPageSdk['experimental']['suggestionRender']>, 'register'>
export type SuggestionLayoutSurface = Pick<NonNullable<VsidianAddonPageSdk['experimental']['suggestionLayout']>, 'register'>
export type SuggestionControlsSurface = Pick<NonNullable<Parameters<SuggestionsSurface['register']>[0]['controls']>,
  'search' | 'filters' | 'buttons' | 'preview' | 'hints'>
export type SuggestionHooks = Pick<Parameters<SuggestionsSurface['register']>[0], 'query' | 'onKey' | 'onAccept' | 'keyPolicy'>
/** 单参数同步回调继续可注册；新组件可使用第二参数分批发布候选。 */
export const syncSuggestionSample: SuggestionHooks = { query: ({ query }) => [{ id: 'copy', label: 'Copy', insertText: query }] }
export const stagedSuggestionSample: SuggestionHooks = {
  async query({ query }, { stage, publish }) {
    publish({ status: 'partial', items: [] })
    return [{ id: stage, label: stage, insertText: query }]
  },
  onKey: ({ key }) => key === '#' ? { kind: 'stage', stage: 'symbols' } : undefined,
  onAccept: ({ item }) => ({ kind: 'insert', text: item.insertText, keepOpen: true }),
}
export const keyboardSuggestionSample: SuggestionHooks = {
  query: () => [],
  keyPolicy: { modified: true, search: true },
  onKey: ({ key, keyboard }) => key === 'Enter' && keyboard?.chord === 'ctrl+enter' && keyboard.source === 'search'
    ? { kind: 'refresh' } : undefined,
}
export const sdkWithoutSuggestionsCompatible = (sdk: Omit<VsidianAddonPageSdk, 'suggestions'>): VsidianAddonPageSdk => sdk
type Experiments = VsidianAddonPageSdk['experimental']
// 1.10.0 宿主无三个联想实验入口，旧装配仍能整体赋值。
export const experimentsWithoutSuggestionsCompatible = (
  sdk: Omit<Experiments, 'suggestionPreview' | 'suggestionLayout' | 'suggestionRender'>,
): Experiments => sdk
export const consumePreview = (sdk: VsidianAddonPageSdk) =>
  sdk.experimental.suggestionPreview?.register('emoji', ({ item }) => item.insertText ? { kind: 'text' } : null)

export const wrapSelectedNote = (suggestions: SuggestionsSurface) => suggestions.register({
  id: 'note', name: { en: 'Link selection', 'zh-cn': '将选区转为双链' }, purpose: 'note',
  on: ['invoke'], allowSelection: true,
  trigger: ({ selectionText, containers }) => !!selectionText && !containers.some(c => c.kind === 'wikilink'),
  query: ({ selectionText }) => [{ id: 'link', label: selectionText, insertText: '[[' + selectionText + ']]' }],
})

/** behaviors 面（注册与只读观察分开） */
export type BehaviorsSurface = Pick<AddonBehaviorsFacet, 'register' | 'onChanged'>
/** #476 行为禁用态只读面（查询 + 订阅双件——无写入成员） */
export type BehaviorStateSurface = Pick<AddonBehaviorStateFacet, 'enabledState' | 'onEnabledChange'>

/** #553 设置页上下文面（查询 + 订阅双件——作用域快照与定位目标） */
export type SettingsPageContextSurface = Pick<
  AddonSettingsContextFacet,
  'scopeState' | 'onScopeChange' | 'locateTarget' | 'onLocateTarget'
>
/** 作用域快照与定位目标的消费样例（scope union 与 kind union 钉住——
 *  扩态是契约变更，须同步台账/文档后在此放宽钉住） */
export type PinnedSettingsScopeKinds = 'user' | 'workspace'
export const settingsScopeKindsPinned: Equals<AddonSettingsScopeSnapshot['scope'], PinnedSettingsScopeKinds> = true
export type PinnedSettingsLocateKinds = 'def' | 'group'
export const settingsLocateKindsPinned: Equals<AddonSettingsLocateTarget['kind'], PinnedSettingsLocateKinds> = true
export const settingsScopeSample: AddonSettingsScopeSnapshot = { scope: 'workspace', hasWorkspace: true }
export const settingsLocateSample: AddonSettingsLocateTarget = { kind: 'def', key: 'theme' }
/** #792 旧页面结构仍可赋值；定位用的是组件自己的注册键，不传组件 ID。 */
export const sdkWithoutNavigationCompatible = (sdk: Omit<VsidianAddonPageSdk, 'settingsNavigation'>): VsidianAddonPageSdk => sdk
/** #799 只经公开 SDK 组合。不提供控件的宿主与不使用控件的旧组件无需改动。 */
export const sdkWithoutControlsCompatible = (sdk: Omit<VsidianAddonPageSdk, 'settingsControls'>): VsidianAddonPageSdk => sdk
export const setupWithoutToolsCompatible = (setup: Omit<AddonSetupContext, 'tools'>): AddonSetupContext => setup
export function registerTool(setup: AddonSetupContext, refresh: (available: boolean) => void) {
  if (!setup.tools?.register('draw')) return
  setup.tools.onChanged(({ tool, status, missingRuntime }) => {
    if (tool === 'draw') refresh(status === 'available' && !missingRuntime)
  })
  return setup.tools.check('draw')
}
export function toolRow(sdk: VsidianAddonPageSdk, configure: () => void) {
  const ui = sdk.settingsControls
  if (!ui) return
  if (ui.toolPicker) return ui.resource({ kind: 'tool', tool: 'draw', label: 'Draw', required: false })
  return ui.resource({ kind: 'tool', label: 'Draw', status: { tone: 'neutral', text: 'Draw' }, configure })
}
export const openOwnPermissions = (sdk: VsidianAddonPageSdk) => sdk.settingsControls?.managePermissions?.()
export function mountSettingsControls(sdk: VsidianAddonPageSdk, onChange: (checked: boolean) => void) {
  const ui = sdk.settingsControls
  if (!ui) return
  const group = ui.expandable({ label: 'Chart', toggle: { checked: false, onChange } })
  const status = ui.status({ tone: 'neutral', text: { zh: '已关闭', en: 'Off' } })
  const pack = ui.resource({ kind: 'package', resource: 'engine', label: 'Engine' })
  const access = ui.permission({ operation: 'read', source: 'A.md', target: '../data.csv', granted: false })
  group.content.append(status.element, pack.element, access.element)
  sdk.mountRoot()?.append(group.element)
  return group
}
export const contextWithoutRevealCompatible = (context: Omit<AddonSettingsContextFacet, 'revealTarget'>): AddonSettingsContextFacet => context
export const navigationOptionalPinned: Equals<VsidianAddonPageSdk['settingsNavigation'], AddonSettingsNavigationFacet | undefined> = true
export const settingsToastSample: AddonSettingsToast = { severity: 'warning', text: { zh: '请先配置路径', en: 'Set the path' } }
export const openSettingsSample = (sdk: VsidianAddonPageSdk): boolean =>
  sdk.settingsNavigation?.open({ kind: 'group', key: 'tools' }, settingsToastSample) ?? false
export const revealSettingsSample = (context: AddonSettingsContextFacet, tools: HTMLElement): (() => void) =>
  context.onLocateTarget((target) => {
    if (target?.kind === 'group' && target.key === 'tools') context.revealTarget?.(target, tools)
  })
/** 订阅回退签名（返回退订函数——两面同形） */
export type SettingsContextShapes = {
  scopeCallbackParam: Parameters<Parameters<AddonSettingsContextFacet['onScopeChange']>[0]>[0]
  locateCallbackParam: Parameters<Parameters<AddonSettingsContextFacet['onLocateTarget']>[0]>[0]
  unsubscribeReturn: ReturnType<AddonSettingsContextFacet['onLocateTarget']>
}
/** renderers 面 */
export type RenderersSurface = Pick<AddonRenderersFacet, 'register' | 'references'>
export async function sameProgram(sdk: VsidianAddonPageSdk,
  source: Parameters<NonNullable<AddonRenderersFacet['execution']>['run']>[0], previousKey?: string) {
  const check = await sdk.renderers?.execution?.query(source, ['draw'])
  return !!previousKey && check?.status === 'allowed' && previousKey === check.engineKey
}
export const registerProgram = (setup: AddonSetupContext) => setup.tools?.register('draw', {
  args: ['--input', 'main.txt', '--output', 'out.svg'], runtime: ['core.dat'],
  runtimePaths: { RESOURCE_ROOT: ['.'] }, windowsRuntimeAlias: true,
})
export const registerInstalledProgram = (setup: AddonSetupContext,
  discover: (path: string, refresh: boolean) => Promise<readonly string[]>) =>
  setup.tools?.registerDynamic?.('draw', { args: [], runtime: ['engine.dat'] }, discover)
export async function runProgram(sdk: VsidianAddonPageSdk,
  source: Parameters<NonNullable<AddonRenderersFacet['execution']>['run']>[0], event?: Event) {
  const execution = sdk.renderers?.execution
  if (!execution) return
  if (!event && (await execution.query(source, ['draw'])).status !== 'allowed') return
  const result = await execution.run(source, {
    inputs: [{ name: 'main.txt', text: 'example' }], steps: [{ tool: 'draw', outputs: ['out.svg'] }],
  }, { event })
  if (result.status === 'ok') return new TextDecoder().decode(result.outputs[0].bytes)
  return result.tool ?? result.status
}
export type RendererReferenceSurface = Pick<NonNullable<AddonRenderersFacet['references']>,
  'query' | 'read' | 'request' | 'onDidInvalidate' | 'watch' | 'cachePartition'>
export const referencesWithoutDependenciesCompatible = (
  refs: Omit<RendererReferenceSurface, 'watch' | 'cachePartition'>,
): NonNullable<AddonRenderersFacet['references']> => refs
export const partitionOptionalPinned: Equals<ReturnType<NonNullable<RendererReferenceSurface['cachePartition']>>,
  Promise<string | undefined>> = true

/** #800 旧的精确注册形状仍可用，新句柄按能力检测。 */
export const legacyRendererFacet: AddonRenderersFacet = { register: () => ({ dispose() {} }) }
export function aliasRenderer(sdk: VsidianAddonPageSdk, aliases: readonly string[]) {
  const renderer = sdk.renderers?.register({
    rendererId: 'signal', label: 'Signal', languages: ['signal'], aliases: ['sig'], caseInsensitive: true,
    modes: ['live', 'reading'], exportFormats: [],
    mount(container, code, { language }) { container.textContent = language + ': ' + code },
  })
  return renderer?.updateAliases?.(aliases) ?? false
}

export function sourceRenderer(sdk: VsidianAddonPageSdk): void {
  const refs = sdk.renderers?.references
  if (!refs) return
  sdk.renderers?.register({
    rendererId: 'external', label: 'External data', languages: ['external-data'],
    modes: ['live', 'reading'], exportFormats: [], usesSource: true,
    mount(container, code, { source, revealLine }) {
      if (!source) return
      if (code.includes('\n') && revealLine) {
        const button = document.createElement('button')
        button.textContent = 'Unexpected second line'
        button.onclick = event => { revealLine(2, event) }
        container.replaceChildren(button)
        return
      }
      let revision = 0
      let watch: { dispose(): void } | undefined
      const read = async (event?: Event) => {
        const current = ++revision
        const result = event ? await refs.request(source, code, event) : await refs.read(source, code)
        if (current !== revision) return
        if (result.status === 'allowed') {
          watch ??= refs.watch?.(source, code, ({ kind, visible }) => {
            ++revision
            container.textContent = code
            if (visible && kind === 'changed') void read()
          })
          container.textContent = new TextDecoder().decode(result.bytes)
        }
        if (result.status === 'permission-required') {
          const button = document.createElement('button')
          button.textContent = 'Allow access'
          button.onclick = e => { void read(e) }
          container.replaceChildren(button)
        }
      }
      refs.onDidInvalidate(source, () => {
        ++revision
        watch?.dispose()
        container.replaceChildren()
      })
      void read()
    },
  })
}
/** 宿主导出 API */
export type ExportsSurface = Pick<VsidianAddonExports, 'apiVersion' | 'registerAddon'>
/** 注册定义两段生命周期 */
export type DefinitionSurface = Pick<AddonDefinition, 'setup' | 'enable'>
/** setup 上下文的设置能力面 */
export type SettingsContextSurface = Pick<
  AddonSettingsContextApi,
  'registerPage' | 'registerDefinitions' | 'get' | 'getSource' | 'update' | 'clearWorkspaceOverride' | 'onChanged'
>

// ---- 组合消费（公开形状可以组装出一次完整接入——证明声明互相咬合） ----

/** 一次编辑提交的可组装链路：句柄 → 快照 → 请求 → 结果/凭据 */
export type EditFlowShapes = {
  handle: AddonViewHandle
  info: AddonViewInfo
  snapshot: AddonEditorSnapshot
  selection: AddonSelectionRange
  request: AddonApplyEditsRequest
  result: AddonApplyEditsResult
  credential: AddonEditCredential
}

/** #498 applyEdits selection 多形态：单对象旧形态零迁移 + 数组 = 多光标
 *  回设（多 ranges 随文本事务同笔生效）——收窄回单形态或数组形态消失
 *  即编译失败 */
export type PinnedApplyEditsSelection = AddonSelectionRange | AddonSelectionRange[]
export const applyEditsSelectionPinned: Equals<NonNullable<AddonApplyEditsRequest['selection']>, PinnedApplyEditsSelection> = true
/** 行为修饰计划同形态透传（行为回调返回的 plan.selection 流入 applyEdits
 *  请求——通道前提对 TS 组件作者同样可表达） */
export const behaviorPlanSelectionPinned: Equals<NonNullable<AddonBehaviorInputPlan['selection']>, PinnedApplyEditsSelection> = true
/** 数组形态组合消费样例（多 ranges 提交链路可直接组装） */
export const multiCursorSelectionSample: AddonSelectionRange[] = [{ anchor: 1, head: 1 }, { anchor: 4, head: 4 }]

/** 页面工厂形态（构建桥 defineAddonPage 的第二参数） */
export type PageFactoryShape = AddonPageFactory
export type PageKinds = AddonPageKind

/** 菜单谓词输入的场景命中负载消费（#436：快照三类可选负载组成类型互相
 *  咬合——字段收回/形状收窄使 compile 失败，即钉住） */
export type MenuScenePayloadShapes = {
  snapshot: MenuContextSnapshot
  table: TableMenuHit
  link: LinkMenuHit
  graphic: GraphicMenuHit
  linkKinds: MenuLinkKind
  /** 负载是快照可选字段（zone 限定在场，缺省合法） */
  payloadFields: Pick<MenuContextSnapshot, 'table' | 'link' | 'graphic'>
}

/** 行为注册到事件的组合 */
export type BehaviorShapes = {
  registration: AddonBehaviorRegistration
  changeEvent: AddonBehaviorChangeEvent
}

/** #476 行为禁用态：运行态 union 钉住（接口冻结面——扩态是契约变更）；
 *  快照形状与订阅回调参数同源（消费组合证明声明互相咬合） */
export type PinnedBehaviorRunStates = 'enabled' | 'user-disabled'
export const behaviorRunStatesPinned: Equals<AddonBehaviorRunState, PinnedBehaviorRunStates> = true
export type BehaviorEnabledStateShapes = {
  snapshot: AddonBehaviorEnabledState
  changeCallbackParam: Parameters<Parameters<AddonBehaviorStateFacet['onEnabledChange']>[0]>[0]
  unsubscribeReturn: ReturnType<AddonBehaviorStateFacet['onEnabledChange']>
}

/** #464 多语言行为名：union 形状钉住（string | 语言键映射）——收窄或
 *  放宽（如 any）都编译失败 */
export const behaviorNamePinned: Equals<
  AddonBehaviorName,
  string | { readonly [locale: string]: string }
> = true
/** 注册样例：多语言映射形态（推荐键形小写 BCP47 连字符，如 zh-cn/en） */
export const multilanguageBehaviorName: AddonBehaviorName = { en: 'Auto pairs', 'zh-cn': '括号补全' }
/** 选值函数可被组件作者值导入消费（渲染/上报前按页面语言求显示文本） */
export const resolvedBehaviorNameInZh: string = resolveAddonBehaviorName(multilanguageBehaviorName, 'zh-cn')
export const resolvedBehaviorNameInEn: string = resolveAddonBehaviorName(multilanguageBehaviorName, 'en')

/** #410 标题折叠实验入口：三种拒绝码与五操作字面量（接口冻结面） */
export type PinnedHeadingFoldRejections = 'view-disposed' | 'read-only' | 'invalid-request'
export const headingFoldRejectionsPinned: Equals<AddonHeadingFoldRejection, PinnedHeadingFoldRejections> = true
export type PinnedHeadingFoldOperations = 'fold' | 'unfold' | 'toggle' | 'foldAll' | 'unfoldAll'
export const headingFoldOperationsPinned: Equals<AddonHeadingFoldOperation, PinnedHeadingFoldOperations> = true

/** #410 折叠面（查询二入口 + 命令三入口）与结果形状 */
export type HeadingFoldSurface = Pick<
  AddonHeadingFoldFacet,
  'folds' | 'foldable' | 'apply' | 'foldAt' | 'unfoldAt'
>
export type HeadingFoldShapes = {
  span: AddonHeadingFoldSpan
  applyOptions: AddonHeadingFoldApplyOptions
  queryResult: AddonHeadingFoldQueryResult
  commandResult: AddonHeadingFoldCommandResult
}

/** 稳定面保留原函数与拒绝类型；组件不需要在清单中声明实验版本。 */
type PromotedPageFacet = 'cm6' | 'headingFold' | 'viewIdentity' | 'syntax' | 'hostSettings'
export const promotedPageFacetsPinned: Equals<
  Pick<VsidianAddonPageSdk, PromotedPageFacet>,
  Pick<VsidianAddonPageSdk['experimental'], PromotedPageFacet>
> = true

export function readEditingContext(sdk: VsidianAddonPageSdk, view: Parameters<AddonViewIdentityFacet['instanceIdOf']>[0]) {
  const id = sdk.viewIdentity?.instanceIdOf(view)
  if (!id || !sdk.cm6 || !sdk.syntax || !sdk.headingFold || !sdk.hostSettings) return
  return {
    state: sdk.cm6.state.EditorState,
    folds: sdk.headingFold.folds(id),
    line: sdk.syntax.lineTypeAt(id, view.state.selection.main.head),
    breaks: sdk.hostSettings.get('editor.readingBreaks'),
  }
}

/** #426 视图身份反查面（experimental.viewIdentity 的内容） */
export type ViewIdentitySurface = Pick<AddonViewIdentityFacet, 'instanceIdOf'>
/** 反查输入是共享 CM6 运行时的 EditorView（组件 keymap/扩展回调的 view） */
export type ViewIdentityParam = Parameters<AddonViewIdentityFacet['instanceIdOf']>[0]

/** #433 行类型与行内标记查询面：枚举与拒绝码钉住（接口冻结面） */
export type PinnedSyntaxLineKinds =
  | 'frontmatter'
  | 'code'
  | 'formula'
  | 'table'
  | 'heading'
  | 'quote'
  | 'list'
  | 'text'
export const syntaxLineKindsPinned: Equals<AddonSyntaxLineKind, PinnedSyntaxLineKinds> = true
export type PinnedSyntaxInlineKinds = 'code' | 'formula' | 'none'
export const syntaxInlineKindsPinned: Equals<AddonSyntaxInlineKind, PinnedSyntaxInlineKinds> = true
export type PinnedSyntaxRejections = 'view-disposed' | 'read-only' | 'invalid-request'
export const syntaxRejectionsPinned: Equals<AddonSyntaxRejection, PinnedSyntaxRejections> = true
/** 查询面（两方法）与结果形状（nodeNames 诊断载荷非稳定，形状钉住） */
export type SyntaxSurface = Pick<AddonSyntaxFacet, 'lineTypeAt' | 'inlineAt'>
export type SyntaxShapes = {
  lineResult: AddonSyntaxLineTypeResult
  inlineResult: AddonSyntaxInlineResult
}

/** #457 宿主设置白名单读取面：白名单键集与拒绝码钉住（接口冻结面——
 *  新增白名单项是 minor 扩展，须同步台账/文档后在此放宽钉住） */
export type PinnedHostSettingKeys = 'editor.readingBreaks'
export const hostSettingKeysPinned: Equals<AddonHostSettingKey, PinnedHostSettingKeys> = true
export type PinnedHostSettingsRejections = 'invalid-key' | 'view-disposed'
export const hostSettingsRejectionsPinned: Equals<AddonHostSettingsRejection, PinnedHostSettingsRejections> = true
/** 白名单常量可被组件作者值导入（运行时校验自己的 key 集合） */
export const consumedHostSettingKeys: readonly string[] = ADDON_HOST_SETTING_KEYS
/** 读取面（单方法）与结果形状 */
export type HostSettingsSurface = Pick<AddonHostSettingsFacet, 'get'>
export type HostSettingsShapes = {
  getResult: AddonHostSettingGetResult
  value: AddonHostSettingValue
}

/** #427 命令回调签名：携带目标视图句柄（无活动视图 null）——删参/改形即编译失败 */
export const commandsHandlerParamPinned: Equals<
  Parameters<Parameters<AddonSdkCommandsFacet['register']>[1]>,
  [AddonViewHandle | null, Confirmation?]
> = true

/** #404 组件数据目录面（读写监听六入口 + 拒绝码钉住） */
export type StorageSurface = Pick<
  AddonStorageFacet,
  'uri' | 'readFile' | 'writeFile' | 'list' | 'deleteFile' | 'onDidChangeFile'
>
export const storageRejectionsPinned: Equals<AddonStorageRejection, 'invalid-path' | 'too-large' | 'error'> = true
/** onDidChangeFile 回调两参契约（相对路径, 变化类型）——删参/收窄 kind 即编译失败 */
export const storageWatchKindPinned: Equals<Parameters<Parameters<AddonStorageFacet['onDidChangeFile']>[0]>[1], 'change' | 'delete'> = true

/** 设置定义到值的组合 */
export type SettingShapes = {
  definition: AddonSettingDefinition
  value: AddonSettingValue
}

/** #473/#475 string 定义呈现形态字段：enumLabels（枚举档位标签，直值或
 *  多语言映射）与 multiline（多行文本声明）——字段改名/删除/形态收窄即
 *  编译失败（AddonLocalizedText 是标签值形态的公开别名） */
export const presentationSettingDefinitions: readonly AddonSettingDefinition[] = [
  {
    key: 'strategy', title: '空格策略', type: 'string',
    enum: ['none', 'soft', 'strict'], default: 'soft',
    enumLabels: {
      none: { 'zh-cn': '不要求空格', en: 'No spaces' },
      soft: '软空格',
    },
  },
  { key: 'prefixes', title: '前缀词典', type: 'string', multiline: true, default: '' },
]
export type EnumLabelText = AddonLocalizedText

/** #472 设置定义分组（引用式）：定义 group 字段引用组声明键，组元数据
 *  （title/description 为 AddonLocalizedText）经注册载荷声明一次、声明
 *  序即呈现序——字段/类型改名或形态收窄即编译失败 */
export const groupedSettingDefinitions: readonly AddonSettingDefinition[] = [
  { key: 'theme', title: '主题', type: 'string', default: 'light', group: 'appearance' },
  { key: 'legacy', title: '兼容项', type: 'boolean', default: true },
]
export const settingGroupDeclarations: readonly AddonSettingGroup[] = [
  { key: 'appearance', title: { 'zh-cn': '外观', en: 'Appearance' }, description: '观感相关' },
]
/** #472 搜索摘要条目（definitions 的元素形状）：title 非空直值、可选说明 */
export const settingSearchEntries: readonly AddonSettingSearchEntry[] = [
  { key: 'theme', title: '主题', description: '配色主题' },
  { key: 'flag', title: '开关项' },
]

/** T05（#544）只读引用浮窗请求形状：目标（路径 + 互斥锚点）与请求/句柄/
 *  结局联合——字段改名、锚点 kind 收窄或拒绝枚举收缩即编译失败 */
export type RefViewShapes = {
  anchor: AddonRefAnchor
  target: AddonRefTargetSpec
  request: AddonRefPopupRequest
  outcome: AddonRefPopupOutcome
  rejection: AddonRefPopupRejection
  handle: AddonRefPopupHandle
}
/** T06（#545）组件容器嵌入挂载形状：请求（来源/目标/容器）与句柄/结局
 *  联合——容器字段改名、拒绝枚举（含 duplicate-mount）收缩即编译失败 */
export type RefEmbedShapes = {
  request: AddonRefEmbedRequest
  outcome: AddonRefEmbedOutcome
  rejection: AddonRefEmbedRejection
  handle: AddonRefEmbedHandle
}
/** refViews 面方法形状（编辑器页 facet——设置页为 undefined；T05 浮窗 +
 *  T06 嵌入挂载两成员） */
export type RefViewsFacetShape = Pick<AddonSdkRefViewsFacet, 'requestPopup' | 'mountEmbed'>
export const refPopupTargetSample: AddonRefTargetSpec = {
  path: 'notes/ref.md', anchor: { kind: 'heading', heading: '第二章' },
}
/** T06 消费样例：面板内容根内挂载只读引用（结局联合两臂的消费面） */
export const refEmbedConsume = (
  facet: AddonSdkRefViewsFacet,
  container: HTMLElement,
): Promise<AddonRefEmbedOutcome> => facet.mountEmbed({ source: 'main', target: { path: 'notes/ref.md' }, container })
export const markdownEmbedPreviewConsume = (facet: AddonSdkRefViewsFacet, provider: AddonMarkdownPreviewProvider) =>
  facet.registerMarkdownPreview?.(provider)
/** 嵌入挂载自有拒绝成员钉住（HoverPreviewFailReason 透传族之外的四个自有
 *  成员在场——移除即编译失败；扩态须同步台账/文档） */
export type RefEmbedOwnRejectionsPresent = ['invalid-request', 'view-disposed', 'duplicate-mount', 'released'] extends
  Array<AddonRefEmbedRejection> ? true : false
export const refEmbedOwnRejectionsPinned: RefEmbedOwnRejectionsPresent = true

/** 渲染与界面注册形状 */
export type RendererShapes = { registration: AddonRendererRegistration }

// ---- #546 T07 主题注册与主题环境的编译期消费（签名形状钉住） ----

/** enable 上下文 themes 面的消费形态（组件作者视角） */
export type ThemeRegistrationSurface = Pick<AddonThemesRegistrationFacet, 'register'>
export function registerDiagramTheme(context: AddonEnableContext): AddonThemeRegisterOutcome {
  return context.themes.register([{
    themeId: 'river', label: 'River', languages: ['mermaid'], rendererId: 'river-renderer',
    badge: { path: 'M12 24L42 3L72 24L42 45Z M90 7H148V41H90Z' },
    preview: { language: 'mermaid', code: 'flowchart LR\n A --> B --> C' },
  } satisfies DiagramThemeDeclaration])
}
export function registerNotesTheme(context: AddonEnableContext): AddonThemeRegisterOutcome {
  return context.themes.register([{
    kind: 'editor', themeId: 'lagoon', label: { zh: '潟湖', en: 'Lagoon' },
    badge: { heading: 'Aa', text: 'Lagoon' },
    style: { preset: 'blueprint', light: { paper: '#e4fff9' }, dark: { paper: '#082d31' }, typography: { sizeOffset: 5 } },
    preview: '# Lagoon\n\n**Tidal** notes',
  } satisfies EditorThemeDeclaration])
}
/** 注册结果两臂（普通 API 拒绝不算故障） */
export type ThemeRegisterOutcomeArms = AddonThemeRegisterOutcome
/** 组件作者提交的声明形状 */
export const themeDeclarations: readonly AddonThemeDeclaration[] = [
  {
    themeId: 'aqua',
    label: { 'zh-cn': '水青', en: 'Aqua' },
    rendererId: 'aqua-renderer',
    languages: ['mermaid'],
  },
]
/** 声明 → 稳定身份/校验/选择的同源纯函数消费。首选解析两形态并存
 *  （PR #581 评审发现 3）：现行单参（新键权威）与 v1.1.0 双参调用形状
 *  （legacyMermaidValue 已退役、传任何值不再影响结果——deprecated 兼容） */
export const themePipeline = {
  ref: addonThemeRefOf('pub.pack', 'aqua'),
  batchVerdict: validateAddonThemeBatch(themeDeclarations),
  preferred: resolveThemePreferred('pub.pack/aqua'),
  preferredLegacyShape: resolveThemePreferred('pub.pack/aqua', 'codex'),
  /** v1.1.0 已发行常量兼容保留（deprecated）：值恒为 'codex'，仅历史
   *  调用形状编译通过；作为未知首选走目录不命中回落 */
  retiredCodexIdentity: CODEX_THEME_ID,
  active: resolveActiveTheme({
    themes: [] as readonly AddonThemeCandidate[],
    preferred: 'default',
    isThemeAvailable: () => true,
  }),
}
/** SDK themeEnvironment 面的消费形态（编辑器页） */
export type ThemeEnvironmentSurface = Pick<AddonThemeEnvironmentFacet, 'get' | 'onChange'>
/** 四态映射与等值判据（页面缓存先更新后通知、重复值不广播的判据源） */
export const themeEnvironmentFacts: Record<AddonThemeEnvironmentKind, AddonThemeEnvironment> = {
  light: addonThemeEnvironmentOf('light'),
  dark: addonThemeEnvironmentOf('dark'),
  'high-contrast': addonThemeEnvironmentOf('high-contrast'),
  'high-contrast-light': addonThemeEnvironmentOf('high-contrast-light'),
}
export const themeEnvironmentEqualProbe = addonThemeEnvironmentEqual(
  addonThemeEnvironmentOf('light'),
  addonThemeEnvironmentOf('high-contrast-light'),
)
export const themeEnvironmentPayloadGuard = isAddonThemeEnvironmentPayload({ dark: false, highContrast: true })
export const themesStatePayloadGuard = isAddonThemesStatePayload({
  version: 1,
  themes: [],
  preferred: 'default',
  preferredAvailable: true,
} satisfies Pick<AddonThemesStatePayload, 'version' | 'themes' | 'preferred' | 'preferredAvailable'>)
export type CommandShapes = { definition: AddonCommandDefinition; menuItem: AddonMenuItemDefinition }
export type UiShapes = { button: AddonUiButtonDefinition; panel: AddonUiPanelDefinition }

/** 宿主上下文组合 */
export type HostContextShapes = {
  setup: AddonSetupContext
  enable: AddonEnableContext
}

export const calloutsPinned: Equals<AddonEnableContext['callouts'], AddonCalloutsFacet | undefined> = true
export const calloutReasonsPinned: Equals<FailureReason<AddonCalloutRegistration>,
  'invalid-declaration' | 'reserved-name' | 'duplicate-id' | 'alias-conflict' | 'released'> = true

/** #862 只用宿主运行上下文即可为 [!review] 和 [!rv] 提供默认外观。 */
export function registerReview(context: AddonEnableContext) {
  const review: AddonCalloutDeclaration = {
    id: 'review', color: '#df389e', icon: 'lucide-check', aliases: ['rv'], nameZh: '审阅',
  }
  const result = context.callouts?.register(review)
  if (!result) return
  if (!result.ok) return result.reason
  return () => result.dispose()
}

export const resourceManagerPinned: Equals<AddonSetupContext['runtimeResources'], AddonResourceManager | undefined> = true
export const legacyResourceManager = (manager: Omit<AddonResourceManager, 'setCustomSource'>): AddonResourceManager => manager
/** #799 HTTPS 根来自组件在执行机保存的配置；页面及批量下载仅按 ID 选择。 */
export async function configureResourceMirror(resources: AddonResourceManager, baseUrl: string | undefined) {
  if (!resources.setCustomSource) return
  const result = await resources.setCustomSource(baseUrl === undefined ? undefined : { id: 'custom', baseUrl })
  if (!result.ok || baseUrl === undefined) return
  return () => resources.download(undefined, { source: 'custom' })
}
export const resourceReaderPinned: Equals<AddonEnableContext['runtimeResources'], AddonResourceReader | undefined> = true

export function manageResources(context: AddonSetupContext, manifests: readonly AddonResourceManifest[]) {
  const resources = context.runtimeResources
  if (!resources?.register(manifests).ok) return
  context.channel.handle('resources.check', () => resources.check())
  context.channel.handle('resources.prepare', () => resources.download())
  context.channel.handle('resources.import', () => resources.importZip())
  context.channel.handle('resources.export', () => resources.exportZip())
}

export async function consumeModel(context: AddonEnableContext): Promise<Uint8Array | undefined> {
  const result = await context.runtimeResources?.read('model', 'data.bin')
  return result?.ok ? result.value.bytes : undefined
}

export const exportConvertersPinned: Equals<AddonEnableContext['exportConverters'], AddonExportConvertersContextApi> = true
export const exportFormatsPinned: Equals<AddonExportFormat, 'svg' | 'png'> = true
export const exportThemesPinned: Equals<AddonExportTheme, 'light' | 'dark'> = true
export const exportEmbedExtensionsPinned: Equals<AddonExportConverterDeclaration['extensions'], readonly string[] | undefined> = true

export function consumeExportConverters(
  context: AddonEnableContext,
  render: (source: string, theme: AddonExportTheme, signal: AbortSignal) => Promise<Uint8Array>,
): { dispose(): void } {
  const declaration: AddonExportConverterDeclaration = {
    id: 'sample.mermaid',
    title: 'Sample renderer',
    kind: 'code-fence',
    languages: ['mermaid'],
    formats: ['svg'],
    createSession(sessionSignal) {
      sessionSignal.throwIfAborted()
      return {
        async convert({ target, format, theme }, signal) {
          if (target.kind !== 'code-fence') return { ok: false, reason: 'unsupported target' }
          return { ok: true, format, bytes: await render(target.source, theme, signal) }
        },
        dispose() {},
      }
    },
  }
  if (!validateAddonExportConverterDeclaration(declaration)) throw new Error('invalid declaration')
  return context.exportConverters.register(declaration)
}

/** #806：兼容旧宿主。只声明原文和登记名；来源、程序位置、参数与用户选择均由平台核实。 */
export function consumeExportPreflight(context: AddonEnableContext) {
  if (!context.exportConverters?.supportsPreflight) return
  return context.exportConverters.register({
    id: 'sample.plot', title: 'Plot', kind: 'code-fence', languages: ['plot'], formats: ['svg'],
    preflight: ({ target }) => ({ reads: [target.source], tools: ['plot'] }),
    createSession: () => ({
      async convert({ target, format, location, output }, signal) {
        if (target.kind !== 'code-fence' || !output || !location) return { ok: false, reason: 'missing snapshot' }
        const data = await output.read(target.source)
        if (data.status !== 'allowed') return { ok: false, reason: data.status }
        signal.throwIfAborted()
        const result = await output.run({
          inputs: [{ name: 'data.csv', bytes: data.bytes }],
          steps: [{ tool: 'plot', outputs: ['plot.svg'] }],
        })
        if (result.status !== 'ok') return { ok: false, reason: result.status }
        const chart = result.outputs.find(file => file.name === 'plot.svg')
        return chart ? { ok: true, format, bytes: chart.bytes } : { ok: false, reason: 'missing output' }
      },
      dispose() {},
    }),
  })
}

/** 语义清单与台账的公开数据形状（生成器消费的同一份） */
export type CatalogShapes = {
  group: AddonApiGroup
  entry: AddonApiEntry
  release: AddonApiReleaseRecord
}

// ---- 声明解析结果可辨形状（发现面） ----
export type DeclarationParseShapes = AddonIdentityDeclaration | AddonDeclarationParseResult
