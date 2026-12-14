// webview 启动入口：装配 acquireVsCodeApi、同步控制器与基础编辑键。
// CM6 扩展装配在 syncController 内（不含 history/basicSetup——撤销栈归宿主，
// 探索笔记 03 §3；撤销/重做转发 keymap 亦在 syncController 内装配，
// 优先于 defaultKeymap 的本地 no-op undo/redo 绑定）。
// #93 i18n：首帧从 HTML 数据岛装配语言包（早于任何视图挂载，t() 首帧即
// 就绪）；locale.changed 原子换包，编辑器文案消费方随 #94 迁移接入重渲染。
// #351 T02：安装附加组件页面装载器（编辑器页）——共享 CM6 运行时注入本
// 页 bundle 的模块命名空间（esbuild 单 bundle 去重，与生产控制器同一实例），
// 扩展挂载槽为 liveInstance 的附加组件 Compartment 空槽；宿主装载指令经
// addonPage.directive 到达，出站经 addonPage.outbound 桥回宿主。
// #358 T09：渲染提供者桥与装载器同页装配——SDK renderers 面的候选经桥
// 上报宿主（addonRenderers.registered），宿主生效表广播（addonRenderers.
// table）到达即热切换已开文档；控制器订阅生效表变化执行正文重派发。
import { keymap } from '@codemirror/view'
import * as cmState from '@codemirror/state'
import * as cmView from '@codemirror/view'
import * as cmLanguage from '@codemirror/language'
import { defaultKeymap } from '@codemirror/commands'
import { WebviewSyncController } from './syncController'
import { AddonViewRegistry } from './addonViews'
import { AddonBehaviorRuntime } from './addonBehaviors'
import { AddonBehaviorEnabledStateRuntime } from './addonBehaviorEnabledState'
import { AddonCommandsRuntime } from './addonCommands'
import { AddonUiRuntime } from './addonUi'
import { AddonRefViewsRuntime } from './addonRefViews'
import { addonCm6LanguageSubset, installAddonPageLoader } from './addonPageLoader'
import { createAddonViewIdentityFacet } from './addonViewIdentity'
import { setAddonRenderersBridge } from './addonRenderers'
import { installRendererSources } from './rendererSources'
import { isRendererReply } from '../shared/rendererReferences'
import { setThemeEnvironmentHub } from './addonThemeEnvironment'
import { isVscodeDarkBody } from './syncController'
import { bindAddonFaultReporter, graphicProviderAddonOwnerOf } from './graphicRenderers'
import {
  closeHoverPopup,
  currentHoverPopupInstanceId,
  openHoverPopupForAddonRef,
} from './hoverPopup'
import { bootLocaleFromDocument, handleLocaleChangedMessage } from './localeBoot'
import { t } from '../shared/i18n'
import { installTooltipCard } from './tooltipCard'
import { footnotePreview } from './readingBlocks'
import { isTrustedHostMessageSource } from './untrustedFrame'
import { isHostToWebview, isWebviewToHost } from '../shared/protocol'
import './main.css'
import './editorThemes.css'
// #59 KaTeX 基础样式：esbuild 合并进 main.css，字体（仅 woff2）经 CSS url()
// 产物化到 out/webview/assets/（CSP font-src 已放行 cspSource 域）
import 'katex/dist/katex.min.css'

declare function acquireVsCodeApi(): {
  postMessage(message: unknown): void
  getState<T>(): T | undefined
  setState(state: unknown): void
}

// 语言包首帧装配（数据岛由宿主 HTML 生成点注入；缺失时取词回退键名）
bootLocaleFromDocument()

const vscode = acquireVsCodeApi()
// 换壳会改变 HTML 身份，显式重载却复用 HTML；每次执行脚本都要有自己的身份。
const pageId = document.querySelector('meta[name="vsidian-page-id"]')?.getAttribute('content') ?? undefined
const bootId = crypto.getRandomValues(new Uint32Array(4)).join('-')

// HTML 头部并行预取，正文挂载前以 link 的 load/error 为准。Chromium
// 在请求失败时也可能留下空的 sheet，跨源 sheet 又不能读取规则。
const startupStyles = [...document.head.querySelectorAll<HTMLLinkElement>('link[data-vsidian-startup-style]')]
if (startupStyles.length > 0) {
  // 两张表的首读和重取共用一份预算，探针挂起也不能一直挡住 ready。
  const startupStyleBudgetMs = 2000
  const deadline = new AbortController()
  const timer = window.setTimeout(() => deadline.abort(), startupStyleBudgetMs)
  const loadStyle = (preload: HTMLLinkElement, href: string): Promise<boolean> => new Promise((resolve) => {
    const link = document.createElement('link')
    link.rel = 'stylesheet'
    link.href = href
    const finish = (loaded: boolean): void => {
      link.onload = null
      link.onerror = null
      deadline.signal.removeEventListener('abort', fail)
      if (!loaded) link.remove()
      resolve(loaded)
    }
    const fail = (): void => finish(false)
    link.onload = () => finish(true)
    link.onerror = fail
    deadline.signal.addEventListener('abort', fail, { once: true })
    // 每张表都留在原预取声明的位置，加载完成顺序不改变层叠顺序。
    preload.before(link)
  })
  try {
    await Promise.all(startupStyles.map(async (preload) => {
      const url = new URL(preload.href)
      let loaded = await loadStyle(preload, url.href)
      if (!loaded && !deadline.signal.aborted) {
        url.searchParams.set('vsidian-style-retry', bootId)
        loaded = await loadStyle(preload, url.href)
      }
      preload.remove()
      if (!loaded) {
        const reason = deadline.signal.aborted ? 'timed out' : 'failed to load'
        console.error(`[vsidian] editor stylesheet ${reason}:`, url.pathname.split('/').pop())
      }
    }))
  } finally {
    window.clearTimeout(timer)
  }
}

const postMessage = (message: unknown): void =>
  vscode.postMessage({ ...(message as object), pageId, bootId })

// #300 统一自绘悬停提示：document 级委托监听 [data-tooltip]，独立于
// 控制器生命周期（webview 存续期常驻）
installTooltipCard({ footnotePreview })

const controller = new WebviewSyncController({
  postMessage,
  getState: <T,>() => vscode.getState<T>(),
  setState: (state) => vscode.setState(state),
})
// 基础编辑键（光标移动、删除、换行等）；撤销/重做绑定被 syncController
// 内更高优先级的转发 keymap（Mod-Z / Mod-Shift-Z / Mod-Y → history.request）
// 截获，权威撤销栈归宿主文本管线
controller.mount(document.getElementById('app') ?? document.body, [
  keymap.of(defaultKeymap),
])

// #351 T02 附加组件页面装载器（编辑器页）：mount 完成后安装——扩展挂载槽
// 经 controller.reconfigureAddonExtensions 驱动 liveInstance 的 Compartment；
// 出站消息（loaded/unloaded/faulted/channel.request）经消息桥回宿主路由。
// T06（#355）：统一视图注册表（页面级一份）同时注入装载器（SDK views 面
// 的操作后端）与控制器（主正文句柄随 init 注册/注销）。
// T07（#356）：输入行为 runtime（页面级一份）——behaviors 面的操作后端
// （快照/提交走统一视图注册表；链驱动经 controller 注入主正文与嵌入实例），
// 宿主状态（顺序覆盖/逐项开关）经 addon.behaviors.state 到达。
// T08（#357）：注册表变化后全量对账上报宿主（行为冲突管理目录的数据源）
// T12（#361）：各 runtime 的可归因回调异常经 faultReporter 槽升级上报
// （构造先于装载器——闭包转发到装载器安装后绑定的目标，沿 bindHandleFactory
// 先例解装配环；上报只经宿主裁决，本页回收由 unload 指令对账）
let reportAddonRuntimeFault: (addonId: string, stage: string, detail: string) => boolean = () => false
const addonViews = new AddonViewRegistry()
// #476 行为禁用态 runtime（页面级一份）：SDK behaviorState 面的缓存与
// 订阅分发后端（只读——无写回宿主的成员）
const addonBehaviorEnabledState = new AddonBehaviorEnabledStateRuntime()
const addonBehaviors = new AddonBehaviorRuntime({
  snapshotOf: (instanceId) => addonViews.snapshotOf(instanceId),
  docUriOf: (instanceId) => addonViews.infoOf(instanceId)?.targetDocUri,
  submitEdit: (addonId, opId, instanceId, request) => addonViews.submitEdits({ addonId, opId, instanceId, request }),
  log: (stage, addonId, detail) => console.warn(`[vsidian-addon-behavior] ${stage} ${addonId}: ${detail}`),
  report: (payload) => postMessage({ kind: 'addon.behaviors.report', ...payload }),
  reportFault: (addonId, stage, detail) => reportAddonRuntimeFault(addonId, stage, detail),
})

// #359 T10 组件命令/菜单注册表（页面级一份）：SDK commands/menus 面的操作
// 后端；注册/撤销后全量对账上报宿主（宿主注册命令面板命令并推设置页目录）
const addonCommands = new AddonCommandsRuntime({
  report: (payload) => postMessage({ kind: 'addonCommands.report', ...payload }),
  reportFault: (addonId, stage, detail) => reportAddonRuntimeFault(addonId, stage, detail),
})

// T09（#358）：渲染提供者桥先于装载器装配（SDK renderers 面后端），候选
// 上报与控制器热切换订阅同一桥实例
const addonRenderers = setAddonRenderersBridge((message) => {
  if (isWebviewToHost(message)) {
    postMessage(message)
  }
})
const rendererSources = installRendererSources(postMessage)
// #546 T07 页面明暗环境 hub（SDK themeEnvironment 面的数据源）：初始值
// 按 body class 就地播种（宿主 ready/事件推送到达前 SDK get 可用），
// 权威值随 addonThemeEnvironment.changed 消息更新（等值跳过）
const themeEnvironment = setThemeEnvironmentHub({
  dark: isVscodeDarkBody(),
  highContrast: document.body.classList.contains('vscode-high-contrast') || document.body.classList.contains('vscode-high-contrast-light'),
})
// #360 T11 附加组件界面运行时（页面级一份）：SDK ui 面的操作后端——按钮/
// 面板挂载、目标路由（当前活动视图句柄经装载器同源构造——bindHandleFactory
// 在装载器安装后绑定，沿 bindOpIdAllocator 先例解装配环）与回收矩阵
const addonUi = new AddonUiRuntime({
  toolbarSlot: controller.addonToolbarSlot() ?? document.body,
  panelDock: controller.addonPanelDock() ?? document.body,
  currentMode: () => controller.viewModeNow(),
  activeInstanceId: () => controller.addonActiveInstanceId(),
  executeCommand: (commandId) => controller.runAddonCommand(commandId),
  bindingHints: (commandId) => controller.addonEffectiveBindings(commandId),
  panelCloseLabel: () => t('addonUi.panelClose'),
  log: (detail) => console.warn(`[vsidian-addon-ui] ${detail}`),
  reportFault: (addonId, stage, detail) => reportAddonRuntimeFault(addonId, stage, detail),
})
// T05（#544）只读引用视图运行时：来源解析走 views 注册表（main 面板正文
// / embed 与 hover 引用目标），浮窗本体复用 hoverPopup 既有入口（几何/
// 互斥/保活/Esc/键盘焦点/watch 与租约同链路）。T06（#545）组件容器嵌入：
// 容器归属 = T11 面板内容根（addonUi）或 T09 渲染容器（graphicRenderers
// 所有权标记）；卡片挂载/整组释放经 syncController 的 EmbedCardManager
// 只读端口（readOnly 来源 + addonSource 覆盖同链路）
const addonRefViews = new AddonRefViewsRuntime({
  resolveSource: (instanceId) => {
    const info = addonViews.infoOf(instanceId)
    if (!info) {
      return undefined
    }
    if (info.viewType === 'main') {
      return { viewType: 'main' }
    }
    const fsPath = addonViews.targetFsPathOf(instanceId)
    return fsPath ? { viewType: info.viewType === 'embed' ? 'embed' : 'hover', fsPath } : undefined
  },
  openPopup: ({ trigger, spec, keyboard, addonSource, onSettled }) =>
    openHoverPopupForAddonRef(trigger, spec, { keyboard, addonSource, onSettled }),
  currentPopupInstanceId: () => currentHoverPopupInstanceId(),
  closePopup: () => closeHoverPopup(),
  ownsContainer: (addonId, el) =>
    addonUi.panelAddonOwnerOf(el) === addonId ||
    graphicProviderAddonOwnerOf(el) === addonId,
  mountEmbedCard: (input) => controller.mountAddonRefEmbed(input),
  releaseEmbedCard: (subRoot) => controller.releaseAddonRefEmbed(subRoot),
})
addonViews.onDisposed((info) => addonRefViews.releaseSource(info.instanceId))
const addonLoader = installAddonPageLoader({
  page: 'editor',
  cm6: { state: cmState, view: cmView, language: addonCm6LanguageSubset(cmLanguage) },
  viewIdentity: createAddonViewIdentityFacet(),
  attachExtensions: (extensions) => controller.reconfigureAddonExtensions(extensions),
  addonViews,
  addonBehaviors,
  // #476 行为禁用态只读面：SDK behaviorState 的操作后端（广播经
  // addon.behaviorEnabledState 到达——宿主在装载指令同拍或之前推送）
  addonBehaviorEnabledState: addonBehaviorEnabledState,
  addonCommands,
  addonRenderers,
  rendererSources,
  addonUi,
  addonRefViews,
  registerMarkdownPreview: (addonId, provider, reportFault) =>
    controller.registerAddonMarkdownPreview(addonId, provider, reportFault),
  // #457 宿主设置白名单读取面：SDK experimental.hostSettings 的数据源
  //（controller 设置快照缓存——settings.snapshot/changed 到达即更新，
  //  保存热更后组件下次 get 即新值，无需重开面板）
  hostSettingsSnapshot: () => controller.settingsSnapshotNow(),
  // #546 T07 主题环境面：SDK themeEnvironment 的后端（hub 页面级一份）
  themeEnvironment,
  navigateSettings: postMessage,
  send: (outbound) => postMessage({ kind: 'addonPage.outbound', outbound }),
})
// T12（#361）：故障上报槽接线（装载器在场后升级生效）——各 runtime 与
// 渲染提供者挂载异常统一经装载器上报宿主裁决
reportAddonRuntimeFault = (addonId, stage, detail) => addonLoader.reportRuntimeFault(addonId, stage, detail)
bindAddonFaultReporter(reportAddonRuntimeFault)
addonUi.bindHandleFactory((addonId, instanceId) => addonLoader.buildViewHandle(addonId, instanceId))
// #427 命令回调目标视图句柄：与 addonUi 同款「装载器安装后绑定」先例
// ——execute 时把当前活动视图（焦点嵌入 → 该实例，否则主正文）解析为
// 句柄传给组件回调（组件侧焦点探针防御链拆除）
addonCommands.bindActiveTarget((addonId) => {
  const instanceId = controller.addonActiveInstanceId()
  return instanceId === null ? null : addonLoader.buildViewHandle(addonId, instanceId)
})
controller.attachAddonUi(addonUi)
controller.attachAddonViews(addonViews)
// #543 T03 导航出站端口：面板身份取控制器 init 握手后的会话（未握手时
// 注册表侧按来源无法归属拒绝）；回执经下方消息监听路由进注册表
addonViews.attachDocNavPort({
  send: postMessage,
  panelIdentity: () => controller.sessionIdentityNow(),
})
controller.attachAddonBehaviorDrive((input) => {
  void addonBehaviors.driveInput(input.instanceId, {
    userEvent: input.userEvent,
    inputText: input.inputText,
    replaced: input.replaced,
  })
})
controller.attachAddonCommands(addonCommands)
// T09（#358）：控制器订阅生效表变化（已开文档热切换：动态语言集、容器
// 所有权扫描、live 效应派发、阅读整篇重渲染）
controller.attachAddonRenderers()
// 装载器观测挂进 view.state 探针（集成断言面：活跃代次/授权样式表/释放
// 历史与拒收计数；宿主经 view.state.request 拉取）
controller.attachAddonPageProbe(() => addonLoader.stats())
// 行为 runtime 观测挂进 view.state 探针（T07 集成断言面：注册清单/宿主
// 状态/链执行轨迹与计数；与装载器探针同面并列返回）
controller.attachAddonBehaviorProbe(() => addonBehaviors.stats())
// 就绪上报（webview 重载后亦发）：宿主按期望装载清单幂等推送指令
postMessage({ kind: 'addonPage.ready' })

window.addEventListener('message', (event) => {
  // #343（P3-11）消息桥隔离：允许清单——来源非真宿主桥的 message 一律
  // 丢弃。原网页沙箱 iframe 及其嵌套帧、移除竞态的旧窗口引用全部落选
  //（判定依据与边界见 untrustedFrame 模块头）
  if (!isTrustedHostMessageSource(event.source, event.origin)) {
    return
  }
  // #351 T02：附加组件装载指令（独立于控制器消息管线——装载器是页面级
  // 设施，代次与释放由装载器自持）
  if (isHostToWebview(event.data) && event.data.kind === 'addonPage.directive') {
    addonLoader.handleDirective(event.data.directive)
    return
  }
  // T07（#356）：输入行为状态下发（页面级 runtime 消费；null = 无用户
  // 覆盖——默认序全开启）
  if (isHostToWebview(event.data) && event.data.kind === 'addon.behaviors.state') {
    addonBehaviors.applyHostState(event.data.state)
    return
  }
  // #476：行为禁用态广播（页面级 runtime 消费——SDK behaviorState 面
  // 的数据源；组件启停与行为开关落库后即时到达）
  if (isHostToWebview(event.data) && event.data.kind === 'addon.behaviorEnabledState') {
    addonBehaviorEnabledState.applyBroadcast(event.data.state)
    return
  }
  // T09（#358）：宿主渲染提供者生效表广播（等值跳过；变化即热切换）
  if (isRendererReply(event.data)) {
    rendererSources.receive(event.data)
    return
  }
  if (isHostToWebview(event.data) && event.data.kind === 'addonRenderers.table') {
    addonRenderers.applyTable(event.data.table)
    return
  }
  // #543 T03：附加组件文档导航回执（页面级——注册表在途表配对终结，
  // 迟到/换代回包在注册表侧拒收）
  if (isHostToWebview(event.data) && event.data.kind === 'addonDocNav.result') {
    addonViews.handleDocNavResult(event.data)
    return
  }
  // #546 T07 宿主明暗环境推送（等值跳过；缓存先更新再分发 SDK 订阅）
  if (isHostToWebview(event.data) && event.data.kind === 'addonThemeEnvironment.changed') {
    themeEnvironment.applyEnvironment(event.data.env)
    return
  }
  controller.handleHostMessage(event.data)
  // 语言切换：换包 + <html lang> 同步；常驻文本重渲染订阅方各自处理
  handleLocaleChangedMessage(event.data)
})
