// 设置页 webview 启动入口（#33）：装配 acquireVsCodeApi 与设置页视图。
// 页面装载后立即拉取快照（settings.get）——retainContextWhenHidden 不开，
// 面板隐藏即释放、重开即重载，回显每次都以宿主权威值为准。
// #93 i18n：首帧从数据岛装配语言包（早于视图挂载，框架文案首帧即就绪）；
// locale.changed 换包后视图经订阅重渲染常驻文本。
import { SettingsPageView } from './settingsPageView'
import { APPEARANCE_THEME_KEY, PRODUCTION_SETTING_DEFINITIONS, settingsDefaults, TYPOGRAPHY_SETTINGS } from '../shared/settings'
import { KeybindingSettingsSection } from './keybindingSettings'
import { CssSnippetSettingsSection } from './cssSnippetSettings'
import { StyleReferenceSection } from './styleReferenceSettings'
import { AppearanceSection } from './appearanceSettings'
import { EditorThemeSelectionSection } from './editorThemeSettings'
import { AddonThemesStore, ThemeSelectionSection } from './themeSettings'
import { IndexMaintenanceSection } from './indexMaintenanceSettings'
import { ExportSettingsSection } from './exportSettings'
import { AboutSettingsSection } from './aboutSettings'
import { PermissionSection } from './permissionSettings'
import { WordSegmentSection } from './wordSegmentSettings'
import { DefaultEditorSection } from './defaultEditorSettings'
import { AddonSection } from './addonSettingsSection'
import { InputManagementSection } from './inputManagementSection'
import { AddonSettingsAreaSection, ADDON_SETTINGS_SECTION_ID } from './addonSettingsAreaSection'
import { installAddonPageLoader, type AddonPageLoaderHandle } from './addonPageLoader'
import { AddonBehaviorEnabledStateRuntime } from './addonBehaviorEnabledState'
import { AddonSettingsContextRuntime } from './addonSettingsContext'
import { AddonSettingsControlsRuntime } from './addonSettingsUi'
import { bootLocaleFromDocument, handleLocaleChangedMessage } from './localeBoot'
import { installTooltipCard } from './tooltipCard'
import { ToastChannel } from './toast'
import { isTrustedHostMessageSource } from './untrustedFrame'
import { isHostToWebview } from '../shared/protocol'
import { setRuntimeOperations } from '../shared/keybindings'
import './settingsPage.css'
import './editorThemes.css'

declare function acquireVsCodeApi(): {
  postMessage(message: unknown): void
}

// 语言包首帧装配（数据岛由宿主 HTML 生成点注入；缺失时取词回退键名）
bootLocaleFromDocument()

const vscode = acquireVsCodeApi()

// #300 统一自绘悬停提示：document 级委托监听 [data-tooltip]，设置页常驻控件
// 经 keybindingSettings 等写入 data-tooltip，原生 title 已退役）
installTooltipCard()

// #351 T02 附加组件页面装载器（设置页）：无 CM6 共享运行时（设置页 bundle
// 不含 CM6 与 rendererSources/@lezer/markdown——experimental.cm6 为 undefined，
// 组件设置页不得声明 cm6 入口）。
// 挂载容器为持久 host 元素（不随分页重渲染销毁——AddonSection 按当前打开
// 的组件设置页把它装进分页内容区；面板隐藏即销毁的既有语义不变）
const addonSettingsHost = document.createElement('div')
// #476 行为禁用态 runtime（设置页一份）：SDK behaviorState 面在设置页
// 同样提供（两端点同形——组件规则页灰态消费场景：被停用后设置页不卸载，
// 仍可查询与订阅；广播经 addon.behaviorEnabledState 到达）
const addonBehaviorEnabledState = new AddonBehaviorEnabledStateRuntime()
// #553 设置页上下文 runtime（设置页一份）：作用域标签状态与 #472 搜索
// 定位目标的页面级缓存——AddOn 设置区分节上抛写入，装载器转成 SDK
// settingsContext 面交付自绘页（组件不读平台私有 DOM）
const addonSettingsContext = new AddonSettingsContextRuntime()
const addonSettingsControls = new AddonSettingsControlsRuntime(
  message => vscode.postMessage(message),
  consumer => view.selectSection('permissions', 'consumer:' + consumer),
)
const addonLoader: AddonPageLoaderHandle = installAddonPageLoader({
  page: 'settings',
  mountContainer: addonSettingsHost,
  addonBehaviorEnabledState,
  addonSettingsContext,
  addonSettingsControls,
  send: (outbound) => vscode.postMessage({ kind: 'addonPage.outbound', outbound }),
})

const keybindings = new KeybindingSettingsSection({ postMessage: (message) => vscode.postMessage(message) })
const snippets = new CssSnippetSettingsSection({ postMessage: (message) => vscode.postMessage(message) })
let refreshSearch: () => void = () => {}
// #132 样式参考：按需经宿主读取 media/style-reference/*.json（避免 650 KB
// 文档数据静态打进 settings.js）；数据到达后若处于搜索态则刷新搜索结果。
// #145 契约 JSON 导出：工具区按钮经消息桥请求宿主另存
const styleRef = new StyleReferenceSection(
  { postMessage: (message) => vscode.postMessage(message) },
  undefined,
  () => refreshSearch(),
)
// 外观「编辑器主题」单选页签体（内置视觉主题，authority 在 settings.snapshot/changed）
const editorThemeSelection = new EditorThemeSelectionSection({
  postMessage: (message) => vscode.postMessage(message),
  catalogChanged: () => refreshSearch(),
})
// #546 T07 主题目录 store + 「图表主题」单选页签体（目录权威在宿主，装载即拉取
// addons.themesGet；addons.themesState 推送对账）
const themesStore = new AddonThemesStore()
const themeSelection = new ThemeSelectionSection(themesStore, {
  postMessage: (message) => vscode.postMessage(message),
})
const appearance = new AppearanceSection(editorThemeSelection, themeSelection, snippets, styleRef,
  () => view.saveSettings(settingsDefaults(TYPOGRAPHY_SETTINGS)))
// #198 索引维护：排除模式编辑与清理/重建操作（状态权威在宿主，index.state
// 推送回显）。#332 起分页改名「文件与链接」并承接图片/引用视图两组标准行
// （defsGroups），本分页自有内容降为页内「索引维护」二级组
const indexMaintenance = new IndexMaintenanceSection({ postMessage: (message) => vscode.postMessage(message) })
const exportSection = new ExportSettingsSection()
// #239 中文分词：引擎选择与 jieba 资源下载管理（设置值与资源状态权威
// 都在宿主，settings.* / wordSegment.state 推送回显）。#264 起分词分页
// 退役：以编辑器页尾二级组委托装配（侧栏无分词入口，focusSection
// 'wordSegment' 兼容路由到编辑器页分词组）
const wordSegment = new WordSegmentSection({ postMessage: (message) => vscode.postMessage(message) })
// #323 默认编辑器守护：常规页「默认编辑器」委托组（状态行四形态 +
// 守护开关 + 手动设为默认；判定权威在宿主，defaultEditor.state 推送回显）
const defaultEditor = new DefaultEditorSection({ postMessage: (message) => vscode.postMessage(message) })
// #350 T01 附加组件：状态列表 + 市场搜索 + VSCode 扩展管理入口（状态
// 权威在宿主，addons.state 推送回显；装载即拉取）。#351 T02 起分页含
// 功能开关与组件设置页挂载区（挂载内容进 addonSettingsHost——装载器
// mountRoot 的容器）。#354 T05 起向侧栏贡献核心/第三方两大组（组件状态
// 推送后经 onSidebarChange 触发视图 refreshSidebar 重建侧栏——经中转
// 函数接线，view 构造晚于分页实例）
let refreshSidebar: () => void = () => {}
let navigateToAddonSettings: () => void = () => {}
const addons = new AddonSection(
  { postMessage: (message) => vscode.postMessage(message) },
  () => refreshSidebar(),
  () => navigateToAddonSettings(),
)
// 「输入管理」承载行为与联想；行为定位回落、查询清空撤销复用设置页轻提示。
const toast = new ToastChannel(document.getElementById('app') ?? document.body)
const inputManagement = new InputManagementSection(
  { postMessage: (message) => vscode.postMessage(message) },
  toast,
)
// #465 组件设置独立分页：基础设置区（T04）与组件设置页挂载（T02）的
// 唯一承载方——附加组件页通道堵死后，addons.settingsState /
// openAddonSettingsPage 在此消费（addonSettingsHost 装载器容器随迁）。
// #554 settingsState 推送（当前打开组件切换/关闭）经回调触发侧栏重建；
// #553 详情自绘页优先：作用域/定位目标经 addonSettingsContext 上抛
const addonSettingsArea = new AddonSettingsAreaSection(
  { postMessage: (message) => vscode.postMessage(message) },
  addonSettingsHost,
  () => refreshSidebar(),
  addonSettingsContext,
  toast,
)

const permissions = new PermissionSection({ postMessage: message => vscode.postMessage(message) })
const about = new AboutSettingsSection({ postMessage: message => vscode.postMessage(message) }, toast)
const view = new SettingsPageView(
  { postMessage: (message) => vscode.postMessage(message) },
  PRODUCTION_SETTING_DEFINITIONS,
  [keybindings, appearance, indexMaintenance, exportSection, permissions, addons, inputManagement, addonSettingsArea, about],
  [wordSegment],
  [defaultEditor],
  // #554 组件条目唯一选中：详情分页（addon-settings）下以「组件设置」
  // 分页的权威状态（settingsState.open 派生）为当前条目；其余分页不选中
  // 组件条目（列表/管理页由选项按钮按 active 高亮，不再整组点亮）
  (activeId) => (activeId === ADDON_SETTINGS_SECTION_ID ? addonSettingsArea.currentSidebarEntryId() : undefined),
)
refreshSidebar = () => view.refreshSidebar()
refreshSearch = () => view.refreshSearch()
// 微任务延迟与 ui-patterns §2.1 契约及单测 harness 同口径：AddonSection.mount
// 内触发导航时避免在外层 renderContent 调用栈里嵌套 view.render
navigateToAddonSettings = () => queueMicrotask(() => view.selectSection(ADDON_SETTINGS_SECTION_ID))
view.mount(document.getElementById('app') ?? document.body)
vscode.postMessage({ kind: 'settings.get' })
vscode.postMessage({ kind: 'keybindings.get' })
// #128 CSS 片段管理状态：与 settings.get 同「装载即拉取」模式（retainContext
// WhenHidden 不开，隐藏释放重开重载，回显每次以宿主权威为准）
vscode.postMessage({ kind: 'snippets.get' })
// #198 索引维护状态：同「装载即拉取」模式
vscode.postMessage({ kind: 'index.get' })
// #239 分词资源状态：同「装载即拉取」模式（wordSegment.state 应答，
// 下载/删除完成后宿主经 onStateChanged 推送）
vscode.postMessage({ kind: 'wordSegment.get' })
// #323 默认编辑器守护状态：同「装载即拉取」模式（defaultEditor.state
// 应答；associations 变化与手动改回后宿主经 onStateChanged 推送）
vscode.postMessage({ kind: 'defaultEditor.get' })
// #350 T01 附加组件状态：同「装载即拉取」模式（addons.state 应答；发现/
// 唤醒/注册变化后宿主经协调器 onStateChanged 推送）
vscode.postMessage({ kind: 'addons.get' })
// #353 T04 基础设置区状态：同「装载即拉取」模式（addons.settingsState
// 应答；定义注册/成功保存/设置区开合后宿主推送回显）
vscode.postMessage({ kind: 'addons.settingsGet' })
// #359 T10 组件命令目录：同「装载即拉取」模式（addons.commandCatalog 应
// 答；命令注册/撤销/停用回收后宿主推送）——快捷键分页据此合并展示组件
// 命令（统一快捷键管理），目录更新经 setRuntimeOperations 进合并视图
vscode.postMessage({ kind: 'addons.commandCatalogGet' })
// T08（#357）行为冲突管理载荷：同「装载即拉取」模式（addons.behaviorsGet
// 应答；注册表对账/回收与用户状态写入后宿主推送 addons.behaviors）
vscode.postMessage({ kind: 'addons.behaviorsGet' })
vscode.postMessage({ kind: 'addons.suggestionsGet' })
// #474 行为管理视图状态（页码 + 积木查询树的用户级持久）：同「装载即拉取」
// 模式（addons.behaviorsView 应答一次；写入经 addons.behaviorsViewSet，宿主
// 不推送变化）
vscode.postMessage({ kind: 'addons.behaviorsViewGet' })
// #546 T07 主题目录：同「装载即拉取」模式（addons.themesState 应答；
// 目录注册/回收、主题首选保存与组件可用性变化后宿主推送对账）
vscode.postMessage({ kind: 'addons.themesGet' })
// #351 T02 装载器就绪上报（设置页 webview 安装装载器后与面板重载后各发
// 一次）：宿主按当前期望装载清单幂等推送组件设置页指令（addon.load）
vscode.postMessage({ kind: 'addonPage.ready' })

window.addEventListener('message', (event) => {
  // #344（P3-12 收口）消息桥隔离与主 webview 对齐：来源非真宿主桥的
  // message 一律丢弃（允许清单判据见 untrustedFrame 模块头）。设置页当前
  // 不承载 iframe，无现实注入向量——此为一致性与纵深防御（两个 webview
  // 同一桥形态同一信任规则，未来向设置页引入嵌入内容时不留静默缺口）
  if (!isTrustedHostMessageSource(event.source, event.origin)) {
    return
  }
  if (event.data?.kind === 'addons.editorThemes') {
    editorThemeSelection.handleHostMessage(event.data)
    return
  }
  if (isHostToWebview(event.data) && event.data.kind === 'addons.diagramPreviewResult') {
    themeSelection.acceptPreview(event.data.requestId, event.data.svg)
    return
  }
  // 只有管理列表消费图片，避免每个分页重复校验整批 base64。
  if (event.data?.kind === 'addons.icons') {
    addons.handleHostMessage(event.data)
    return
  }
  // #351 T02 附加组件装载指令（独立于分页视图——装载器是页面级设施，
  // 代次与释放由装载器自持；指令只在 trusted 桥消息内到达）
  if (isHostToWebview(event.data) && event.data.kind === 'addonPage.directive') {
    addonLoader.handleDirective(event.data.directive)
    return
  }
  if (isHostToWebview(event.data) && (event.data.kind === 'addonSettings.resourceState' || event.data.kind === 'addonSettings.toolState')) {
    addonSettingsControls.accept(event.data)
    return
  }
  // #476 行为禁用态广播（页面级 runtime 消费——设置页 SDK behaviorState
  // 面的数据源；组件启停与行为开关落库后即时到达）
  if (isHostToWebview(event.data) && event.data.kind === 'addon.behaviorEnabledState') {
    addonBehaviorEnabledState.applyBroadcast(event.data.state)
    return
  }
  // #359 T10 组件命令目录：合并视图更新 + 快捷键分页重渲染（设置页自身
  // 不执行组件命令——命令回调在编辑器页；此处只承载统一键位管理展示）
  if (isHostToWebview(event.data) && event.data.kind === 'addons.commandCatalog') {
    setRuntimeOperations(event.data.commands.map((report) => ({
      id: report.commandId,
      command: report.commandId,
      titleKey: 'command.find.title',
      titleOverride: report.title,
      addonId: report.addonId,
      mode: report.mode,
      writes: report.writes,
      defaults: [...report.defaults],
    })))
    keybindings.handleCatalogChanged()
    return
  }
  // #546 T07 主题目录对账（等值幂等；推送变化即重渲染页签体）
  if (isHostToWebview(event.data) && event.data.kind === 'addons.themesState') {
    themesStore.applyThemesState(event.data)
    return
  }
  // #546 T07 组件显示名表（主题来源徽章——同名主题按来源区分）
  if (isHostToWebview(event.data) && event.data.kind === 'addons.state') {
    themesStore.applyAddonLabels(event.data.addons.map((entry) => ({ id: entry.id, label: entry.label })))
  }
  view.handleHostMessage(event.data)
  if (isHostToWebview(event.data) && event.data.kind === 'settings.snapshot') {
    themeSelection.restoreSelection(event.data.values[APPEARANCE_THEME_KEY])
  }
  editorThemeSelection.handleHostMessage(event.data)
  keybindings.handleHostMessage(event.data)
  snippets.handleHostMessage(event.data)
  styleRef.handleHostMessage(event.data)
  indexMaintenance.handleHostMessage(event.data)
  permissions.handleHostMessage(event.data)
  wordSegment.handleHostMessage(event.data)
  defaultEditor.handleHostMessage(event.data)
  addons.handleHostMessage(event.data)
  inputManagement.handleHostMessage(event.data)
  // #465 组件设置分页：消费 addons.settingsState（基础设置区）与
  // addons.state（组件清单与挂载回退）
  addonSettingsArea.handleHostMessage(event.data)
  about.handleHostMessage(event.data)
  handleLocaleChangedMessage(event.data)
})
