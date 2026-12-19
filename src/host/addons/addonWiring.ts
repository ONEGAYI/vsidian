// #350 T01 / #351 T02 附加组件宿主装配（vscode 层）：注册表 + 运行生命
// 周期 + 发现协调 + 公开 registerAddon 入口 + 设置页面板接线 + 编辑器面板
// 桥 + 测试钩子。
//
// 装配职责（ADR-0012 Q25/Q26、设计文档第 2/3/4 节）：
// - Vsidian activate() 返回导出 API（apiVersion + registerAddon）——原生
//   激活完成后 VSCode 公布 exports，组件经
//   extensions.getExtension('onegayi.vsidian').exports 访问（同宿主）。
// - 发现协调 start() 在 activate 内 fire-and-forget 启动（先订阅
//   onDidChange 再扫描；不被自身 activate 等待）。
// - 注册入口核对当前宿主身份、API 范围、实验兼容与重复接入；setup/enable
//   生命周期经 hooks 桥由 AddonRuntime 驱动（#351）。
// - 面板桥（#351）：编辑器面板（textEditorProvider 注册）与设置页面板
//  （settingsPage 注册）各自把 addonPage.* 消息路由到 runtime；runtime
//   状态变化时刷新资源许可面（localResourceRoots）并按 desired 幂等推送
//   装载指令——URI 由各面板自己的 asWebviewUri 铸造（隔离由资源服务按
//   请求面板的许可面实现，V02 实测）。
// - 日常安装态日志写入 VSCode 输出通道（标明组件 ID、阶段与原因）。
import * as vscode from 'vscode'
import path from 'node:path'
import { hostname } from 'node:os'
import { realpath as fsRealpath } from 'node:fs/promises'
import {
  ADDON_API_VERSION,
  type AddonRegistrationResult,
  type AddonStatusEntry,
} from '../../shared/addonIdentity'
import { type AddonPageDirective, type AddonLoadManifest } from '../../shared/addonPage'
import { SettingsResourcePanel } from './addonSettingsResources'
import { AddonToolSession, toolLocationStore } from './addonTools'
import {
  addonSettingValueMatches,
  resolveAddonSettingLayer,
} from '../../shared/addonSettings'
import type { AddonSettingsStatePayload, AddonSettingsAreaPayload, WebviewToHost } from '../../shared/protocol'
import { isWebviewToHost } from '../../shared/protocol'
import { AddonCoordinator, type AddonExtensionLike } from './addonCoordinator'
import { AddonRegistry, createDefaultRegistryPorts, type AddonDefinition } from './addonRegistry'
import { AddonRuntime, type AddonPreferenceStore } from './addonRuntime'
import { createAddonResourceSession } from '../runtimeResourceWiring'
import type { AddonExportConverterService } from './addonExportConverters'
import type { CalloutRegistrySnapshot } from '../../shared/addonCallouts'
import {
  createEditorPanelRecord,
  pushEditorPanelDirectives,
  type EditorPanelReconcilePorts,
  type EditorPanelReconcileRecord,
} from './addonEditorPanelReconcile'
import {
  createSettingsPanelRecord,
  pushSettingsPanelDirectives,
  type SettingsPanelReconcilePorts,
  type SettingsPanelReconcileRecord,
} from './addonSettingsPanelReconcile'
import { AddonSettingsService, type AddonSettingsPersistencePort, type AddonSettingsUpdateResult } from './addonSettingsService'
import { AddonStorageService } from './addonStorageService'
import { AddonBehaviorStateService } from './addonBehaviorStateService'
import { SuggestionService } from './suggestionService'
import { AddonBehaviorViewService } from './addonBehaviorViewService'
import { AddonBehaviorCatalogService } from './addonBehaviorCatalogService'
import { mergeBehaviorOrderPreservingUnknown, type AddonBehaviorEnabledStateBroadcast } from '../../shared/addonBehaviors'
import { AddonCommandService } from './addonCommandService'
import { AddonRendererService, type AddonRendererPersistencePort } from './addonRendererService'
import { AddonPasteRuleService } from './addonPasteRuleService'
import { isAddonRenderersRegisteredPayload, rendererSelectionFor, type RendererThemeSelectionContext } from '../../shared/addonRenderers'
import type { RendererBinding } from '../../shared/rendererReferences'
import {
  addonThemeEnvironmentEqual,
  addonThemeEnvironmentOf,
  resolveActiveTheme,
  resolveThemePreferred,
  type AddonThemeEnvironment,
  type AddonThemeEnvironmentKind,
  type AddonThemesStatePayload,
} from '../../shared/addonThemes'
import { AddonThemeService } from './addonThemeService'
import { APPEARANCE_THEME_KEY } from '../../shared/settings'
import type { SettingsService } from '../settingsService'
import { createAddonRealpathGuard } from './addonRealpathGuard'
import { t } from '../../shared/i18n'
import type { AddonCommandReport } from '../../shared/addonCommands'
import { calloutSourceId, calloutSourceEntry } from '../../shared/addonCallouts'

/** 本扩展自身 ID（附加组件建议声明对它的原生依赖） */
export const VSIDIAN_EXTENSION_ID = 'onegayi.vsidian'

/**
 * 公开导出 API（T02 形状；apiVersion 1.0.0 为首个候选版本——草案，未发布，
 * 不冒充已发布稳定契约）。
 */
export interface VsidianAddonExports {
  /** 宿主当前提供的稳定 API 版本 */
  readonly apiVersion: string
  /**
   * 附加组件接入注册入口。owner 为调用者的原生 Extension 身份（至少含
   * id；组件激活中即可调用）。同一接入代次重复注册返回
   * already-registered（不重跑 setup）；手动重试先 dispose 旧句柄（释放
   * 全部贡献）再注册。成功结果的 dispose 即「所属组件释放句柄」（设计
   * §3），重复调用无害。
   */
  registerAddon(
    owner: { id: string },
    definition?: AddonDefinition,
  ): AddonRegistrationResult & { dispose?(): void }
}

/** 编辑器面板桥（textEditorProvider 消费；#351） */
export interface AddonEditorBridge {
  /** 导出准备不依赖编辑器面板在场。 */
  calloutSnapshot(): CalloutRegistrySnapshot
  /** 期望装载组件的资源根（编辑器面板 localResourceRoots 增量；目录去重） */
  editorResourceRoots(): vscode.Uri[]
  /** 面板消息路由（addonPage.* 与 addonCommands.report）；返回是否消费（消费后 provider 不再下发会话） */
  handlePanelMessage(sessionId: string, webview: vscode.Webview, message: unknown, isCurrentPage: () => boolean): boolean
  /** 面板销毁（视图关闭——装载器随 webview 消亡，宿主侧路由回收） */
  panelDisposed(sessionId: string): void
  /** runtime 状态变化订阅（provider 刷新资源根并推送指令 diff） */
  onPanelsChanged(listener: () => void): () => void
  /** 按当前期望装载清单对某面板推送指令（幂等对账：desired 为准） */
  pushDirectives(sessionId: string, webview: vscode.Webview): void
  /** #359 T10 活动面板投递注入（provider 装配后调用：宿主组件命令执行
   *  转发 addonCommand.execute 到活动 Vsidian 编辑器面板；返回是否投递） */
  setActivePanelForwarder(fn: (commandId: string) => boolean): void
  /** #543 T03 编辑器面代次校验（导航请求的代次硬边界：旧代次在途请求
   *  拒收 view-disposed；未接入附加组件时恒 false） */
  isEditorGenerationCurrent(addonId: string, generation: number): boolean
  isRendererCurrent(binding: RendererBinding): boolean
  rendererProgram?(addonId: string, tool: string): ReturnType<AddonToolSession['program']>
}

/** 设置页面板接线（settingsPage 消费） */
export interface AddonPageWiring {
  /** addons.state 消息载荷（宿主权威状态现算；合并运行生命周期状态） */
  getState(): { kind: 'addons.state' } & { apiVersion: string; draft: false; addons: readonly AddonStatusEntry[]; openAddonSettingsPage: string | null; openAddonSettings: string | null }
  /** #353 T04 addons.settingsState 消息载荷（基础设置区权威状态现算） */
  getSettingsState(): { kind: 'addons.settingsState' } & AddonSettingsStatePayload
  /** T08（#357）addons.behaviors 消息载荷（行为冲突管理权威状态现算：
   *  注册目录 + 用户覆盖 + 可选写操作 notice） */
  getBehaviorsState(notice?: { kind: 'saved' | 'save-failed' }): { kind: 'addons.behaviors' } & {
    behaviors: import('../../shared/addonBehaviors').AddonBehaviorInfo[]
    state: import('../../shared/addonBehaviors').AddonBehaviorStateStore | null
    notice?: { kind: 'saved' | 'save-failed' }
  }
  /** #474 addons.behaviorsView 消息载荷（行为管理视图状态：页码 + 积木
   *  查询树的用户级持久快照；view 为 null = 无存储默认态——webview 拉取
   *  应答一次，变化写入经 addons.behaviorsViewSet 走 handleSettingsMessage） */
  getBehaviorsViewState(): { kind: 'addons.behaviorsView'; view: { page: number; query: import('../../shared/behaviorFilterQuery').BehaviorQueryFilter | null } | null }
  /** #546 T07 addons.themesState 消息载荷（主题目录 + 唯一首选与可用性；
   *  设置页拉取应答与变化推送共用） */
  getThemesState(): { kind: 'addons.themesState' } & AddonThemesStatePayload
  /** 保存未获确认时，按当前存储值同步图表提供者和灯牌，不发送保存成功事件。 */
  refreshThemeSelection(): void
  /** 市场搜索（@tag 查询 vsidian-addon——keywords 上架 Marketplace 后被索引为 tag） */
  openSearch(): void
  /** VSCode 扩展管理视图 */
  openExtensionsView(): void
  /** 某组件的 VSCode 扩展详情页 */
  openExtension(extensionId: string): void
  /** #354 T05 打开附加组件日志输出通道（故障排障入口） */
  openLogs(): void
  /** #354 T05 故障手动重试（先释放旧代次再重新唤醒；状态经推送回显） */
  retryFaulted(addonId: string): Promise<'ok' | 'unknown' | 'host-unavailable'>
  // ---- #351 T02 ----
  /** 设置页面板资源根（全部可打开组件的页面目录；面板 open 时并入） */
  settingsResourceRoots(): vscode.Uri[]
  /** 设置页面板已建立（装载器就绪后消息由此路由；重载再挂即再调） */
  attachSettingsPanel(webview: vscode.Webview): void
  /** 设置页面板销毁（隐藏即释放——装载意图终结） */
  settingsPanelDisposed(): void
  /** 设置页面板消息路由（addonPage.* 与 addons.* 设置族） */
  handleSettingsMessage(webview: vscode.Webview, message: unknown): boolean
  /** 手动打开组件设置页（设置页面板不在场时由调用方先 open） */
  openAddonSettingsPage(addonId: string): 'ok' | 'not-registered' | 'faulted' | 'no-settings-page'
  /** #353 T04 手动打开基础设置区（测试钩子与集成的宿主侧等价入口） */
  openSettingsArea(addonId: string): 'ok' | 'not-registered' | 'no-definitions'
  /** #353 T04 设置服务与 #359 T10 命令服务观测（测试钩子与集成的断言面） */
  settingsServiceSnapshot(): {
    definitions: Readonly<Record<string, readonly unknown[]>>
    groups: Readonly<Record<string, readonly unknown[]>>
    userValues: Readonly<Record<string, Readonly<Record<string, unknown>>>>
    workspaceValues: Readonly<Record<string, Readonly<Record<string, unknown>>>> | null
    hasWorkspace: boolean
    settingsAreaOpen: string | undefined
  }
  /** #359 T10 组件命令目录（设置页拉取；全部在场组件命令） */
  commandCatalog(): readonly AddonCommandReport[]
}

export interface AddonWiring {
  /** 原生激活完成后经 activate() 返回值公布的导出 API */
  exports: VsidianAddonExports
  /** 设置页面板接线 */
  page: AddonPageWiring
  /** 编辑器面板桥（extension.ts 传给 createTextEditorProvider；#351） */
  editorBridge: AddonEditorBridge
  /** 通用 Markdown 导出使用的宿主注册表，和 enable 上下文共享实例。 */
  readonly exportConverters: AddonExportConverterService
  /** 启动发现协调（activate 内调用；内部 fire-and-forget 不阻塞） */
  start(): void
  /** 发现/协调状态变化订阅（extension.ts 接 settingsPage.notifyAddonsChanged） */
  onStateChanged(listener: () => void): () => void
  /** 运行生命周期状态变化订阅（启停/故障/注册/代次——同上接 addons.state
   *  推送；#351） */
  onRuntimeChanged(listener: () => void): () => void
  /** #353 T04 设置变化订阅（成功保存后——接设置页 addons.settingsState
   *  常规推送；变化事件只在持久化成功后到达此处） */
  onSettingsChanged(listener: () => void): () => void
  /** 停用收尾（context.subscriptions 驱动） */
  dispose(): void
}

/** 扩展展示名：displayName 缺失或非字符串时回退 Extension.id */
function extensionLabel(packageJSON: unknown, id: string): string {
  const displayName = (packageJSON as { displayName?: unknown } | undefined)?.displayName
  return typeof displayName === 'string' && displayName.length > 0 ? displayName : id
}

/** 启用偏好持久层键（user = globalState / workspace = workspaceState；
 *  #353 T04 起端口显式暴露 hasWorkspace——read().workspace 为 null 只代表
 *  该层无值） */
const PREFERENCE_KEY = 'vsidian.addons.enabled'

/** #353 T04 组件设置值持久层键（结构 version 1 冻结——shared/addonSettings） */
const ADDON_SETTINGS_KEY = 'vsidian.addons.settings'

/** #358 T09 渲染提供者存储持久层键（发现批次与用户首选；结构 version 1
 *  冻结——shared/addonRenderers；globalState 用户层，跨窗口幂等） */
const ADDON_RENDERERS_KEY = 'vsidian.addons.renderers'

/** 当前主题首选的派生语言快照（profile 单记录，不是第二份可写首选）。 */
const ADDON_SELECTED_THEME_LANGUAGES_KEY = 'vsidian.addons.selectedThemeLanguages'

/** #353 T04 无工作区判定：文件夹或多根工作区任一在场（空窗口 false） */
function hostHasWorkspace(): boolean {
  return vscode.workspace.workspaceFolders !== undefined || vscode.workspace.workspaceFile !== undefined
}

function createPreferenceStore(context: vscode.ExtensionContext): AddonPreferenceStore {
  const readScope = (scope: 'user' | 'workspace'): Record<string, boolean> | null => {
    const store = scope === 'user' ? context.globalState : context.workspaceState
    const value = store.get<Record<string, boolean>>(`${PREFERENCE_KEY}.${scope}`)
    return value && typeof value === 'object' ? value : null
  }
  return {
    hasWorkspace: hostHasWorkspace(),
    read: () => ({ user: readScope('user') ?? {}, workspace: readScope('workspace') }),
    write: (scope, values) => {
      const store = scope === 'user' ? context.globalState : context.workspaceState
      const key = `${PREFERENCE_KEY}.${scope}`
      const next = { ...(readScope(scope) ?? {}) }
      for (const [addonId, enabled] of Object.entries(values)) {
        if (enabled === undefined) {
          delete next[addonId]
        } else {
          next[addonId] = enabled
        }
      }
      void store.update(key, next)
    },
  }
}

/** #353 T04 组件设置值持久层（user = globalState / workspace = workspaceState） */
function createSettingsPersistence(context: vscode.ExtensionContext): AddonSettingsPersistencePort {
  return {
    get hasWorkspace() {
      return hostHasWorkspace()
    },
    read: (scope) => (scope === 'user' ? context.globalState : context.workspaceState).get(ADDON_SETTINGS_KEY),
    write: async (scope, value) => {
      try {
        await (scope === 'user' ? context.globalState : context.workspaceState).update(ADDON_SETTINGS_KEY, value)
        return true
      } catch (err) {
        return false
      }
    },
  }
}

/** #546 T07 起接收宿主设置服务（hostSettings——与下方组件设置服务
 * settingsService 是两个服务）：主题唯一首选（appearance.theme）经标准
 * 设置链路持久化，本接线读快照驱动生效表与设置页目录载荷，并订阅变化。 */
export function createAddonWiring(
  context: vscode.ExtensionContext,
  hostSettings: SettingsService,
  navigateSettings?: (message: Extract<WebviewToHost, { kind: 'addonSettings.navigate' }>, isCurrent: () => boolean) => void,
  navigateCallout?: (entry: string) => void,
): AddonWiring {
  const channel = vscode.window.createOutputChannel(t('host.addonsChannelName'))
  const log = (message: string): void => {
    channel.appendLine(`[${new Date().toISOString()}] ${message}`)
  }

  /** 主题唯一首选（宿主设置快照解析：新键权威；#535 后旧键不再参与） */
  const themePreferred = (): string => {
    const snapshot = hostSettings.getSnapshot()
    return resolveThemePreferred(
      typeof snapshot[APPEARANCE_THEME_KEY] === 'string' ? snapshot[APPEARANCE_THEME_KEY] : undefined,
    )
  }

  // 注册表 + 运行生命周期：findExtension 核对「当前扩展宿主注册表中的记录」
  //（查不到 = 当前宿主不可用——不等于未安装或装错侧）；installDirOf 以
  // 扩展安装目录为资源授权锚（extensionUri.fsPath）
  // #353 T04：设置服务（定义注册/按批读写/变化事件）随 runtime 装配
  const preferenceStore = createPreferenceStore(context)
  const suggestionKey = 'vsidian.suggestions.v1'
  const suggestions = new SuggestionService(context.globalState.get(suggestionKey),
    value => context.globalState.update(suggestionKey, value))
  const settingsLog = (stage: string, addonId: string, detail: string): void => {
    log(`addon ${addonId} settings ${stage}: ${detail}`)
  }
  const settingsService = new AddonSettingsService(createSettingsPersistence(context), settingsLog)
  // T07（#356）行为顺序与逐项开关：宿主侧持久化（globalState 单层——存储
  // 决策见 shared/addonBehaviors；变化推送下方 wiring 内接线）
  const ADDON_BEHAVIOR_STATE_KEY = 'vsidian.addonBehaviors.state.v1'
  const behaviorStateService = new AddonBehaviorStateService({
    read: () => context.globalState.get(ADDON_BEHAVIOR_STATE_KEY),
    write: async (value) => {
      try {
        await context.globalState.update(ADDON_BEHAVIOR_STATE_KEY, value)
        return true
      } catch {
        return false
      }
    },
  })
  // #474 行为管理视图状态（当前页码 + 积木查询树）：用户级持久，跨重启
  // 恢复——与行为状态存储同层但独立键（视图偏好 vs 生效语义）；webview
  // 自持权威，宿主只存储不推送（服务说明见模块头注）
  const ADDON_BEHAVIOR_VIEW_KEY = 'vsidian.addonBehaviors.view.v1'
  const behaviorViewService = new AddonBehaviorViewService({
    read: () => context.globalState.get(ADDON_BEHAVIOR_VIEW_KEY),
    write: async (value) => {
      try {
        await context.globalState.update(ADDON_BEHAVIOR_VIEW_KEY, value)
        return true
      } catch {
        return false
      }
    },
  })
  // #358 T09 渲染提供者服务（候选登记/发现批次/用户首选/生效表——可用性
  // 谓词按 runtime 状态在求表时注入，停用与整组件故障即候选不可用）
  const rendererPersistence: AddonRendererPersistencePort = {
    read: () => context.globalState.get(ADDON_RENDERERS_KEY),
    write: async (value) => {
      try {
        await context.globalState.update(ADDON_RENDERERS_KEY, value)
        return true
      } catch {
        return false
      }
    },
  }
  const rendererService = new AddonRendererService({
    persistence: rendererPersistence,
    log: (stage, detail) => log(`addons ${stage}: ${detail}`),
  })
  // #541 T01 粘贴规则服务：enable 生命周期登记（经 runtime 面乙注入身份），
  // 有效快照广播编辑器面板；停用/故障/代次结束随 runtime.releaseRun 撤回
  const pasteRuleService = new AddonPasteRuleService({
    log: (stage, detail) => log(`addons ${stage}: ${detail}`),
  })
  // #546 T07 主题目录按 enable 生命周期注册；只持久化当前首选的派生
  // 语言，使组件冷启动不可用时仍按已知声明范围回落（首选仍在设置键）。
  const themeService = new AddonThemeService({
    log: (stage, addonId, detail) => log(`addon ${addonId} ${stage}: ${detail}`),
    preferred: themePreferred,
    persistence: {
      read: () => context.globalState.get(ADDON_SELECTED_THEME_LANGUAGES_KEY),
      write: async (value) => {
        try {
          await context.globalState.update(ADDON_SELECTED_THEME_LANGUAGES_KEY, value)
          return true
        } catch (error) {
          log(`theme-languages-persist-failed theme=${value?.themeRef ?? themePreferred()}: ${error instanceof Error ? error.stack ?? error.message : String(error)}`)
          return false
        }
      },
    },
  })
  // #404 组件数据目录：base = <globalStorage>/addons（Uri 构造保证跨平台
  // 路径形态；fsPath 正斜杠归一供纯逻辑服务拼接，workspace.fs 经 Uri 回装）
  const storageBaseUri = vscode.Uri.joinPath(context.globalStorageUri, 'addons')
  /** 正斜杠路径 → file Uri（fsPath 归一的逆变换） */
  const toStorageUri = (path: string): vscode.Uri => vscode.Uri.file(path)
  const storageService = new AddonStorageService({
    baseDir: storageBaseUri.fsPath.split('\\').join('/'),
    uriOf: (addonId) => vscode.Uri.joinPath(storageBaseUri, addonId).toString(),
    fs: {
      readFile: async (path) => vscode.workspace.fs.readFile(toStorageUri(path)),
      writeFile: async (path, content) => vscode.workspace.fs.writeFile(toStorageUri(path), content),
      delete: async (path) => vscode.workspace.fs.delete(toStorageUri(path)),
      readDirectory: async (path) => {
        const entries = await vscode.workspace.fs.readDirectory(toStorageUri(path))
        return entries.map(([name, type]) => [name, type as number] as [string, number])
      },
      createDirectory: async (path) => vscode.workspace.fs.createDirectory(toStorageUri(path)),
    },
    createWatcher: (dirPath, onEvent) => {
      const base = toStorageUri(dirPath)
      const watcher = vscode.workspace.createFileSystemWatcher(
        new vscode.RelativePattern(base, '**/*'),
      )
      const rel = (uri: vscode.Uri): string => uri.path.slice(base.path.length + 1)
      // 新建文件归并为 change（组件收到即可读；「删旧建新」式替换两侧
      // 事件齐全，不漏新文件就位）
      watcher.onDidCreate((uri) => onEvent('change', rel(uri)))
      watcher.onDidChange((uri) => onEvent('change', rel(uri)))
      watcher.onDidDelete((uri) => onEvent('delete', rel(uri)))
      return watcher
    },
  })
  const runtime = new AddonRuntime({
    tools: (addonId, fault, resources) => new AddonToolSession(addonId, {
      host: hostname(), remote: Boolean(vscode.env.remoteName),
      identity: JSON.stringify([vscode.env.machineId, vscode.env.remoteName ?? null, hostname()]),
      path: () => process.env.PATH ?? '',
      blockedRoots: () => [
        context.globalStorageUri.fsPath, ...(resources ? [resources.packageRoot] : []),
        ...(vscode.workspace.workspaceFolders ?? []).map(f => f.uri.fsPath),
      ],
      ...toolLocationStore(context.globalStorageUri.fsPath, context.globalState),
      reveal: file => vscode.commands.executeCommand<void>('revealFileInOS', vscode.Uri.file(file)),
    }, fault),
    runtimeResources: (addonId, fault) => createAddonResourceSession(context, addonId, fault),
    apiVersion: ADDON_API_VERSION,
    preferences: preferenceStore,
    settings: settingsService,
    storage: storageService,
    pasteRules: pasteRuleService,
    themes: themeService,
    installDirOf: (addonId) => vscode.extensions.getExtension(addonId)?.extensionUri.fsPath,
    log: (stage, addonId, detail) => log(`addon ${addonId} ${stage}: ${detail}`),
  })
  // 首次发现按稳定 ID 选择。安装新组件或重启前已有的来源优先，不受新组件的 ID 影响。
  const calloutDefaultsKey = 'vsidian.callouts.defaults.v1'
  runtime.callouts.retainDefaults(context.globalState.get(calloutDefaultsKey))
  const calloutPreferredKey = 'vsidian.callouts.preferred.v1'
  runtime.callouts.restorePreferences(context.globalState.get(calloutPreferredKey))
  // T08（#357）行为注册目录：编辑器面板上报对账（runState 门控与 T10 命令
  // 服务同口径）；停用/故障回收经下方 runtime.onChanged reconcile
  const behaviorCatalog = new AddonBehaviorCatalogService({
    runStateOf: (addonId) => runtime.runtimeStatus(addonId)?.runState,
    log: (stage, addonId, detail) => log(`addon ${addonId} ${stage}: ${detail}`),
  })
  const registry = new AddonRegistry(
    createDefaultRegistryPorts((id) => vscode.extensions.getExtension(id)),
    runtime.registryHooks(),
  )

  // ---- #359 T10 组件命令宿主服务：上报门控、命令面板命令注册、目录与
  // 键位运行期表同步、停用/故障回收 ----
  let activePanelForwarder: ((commandId: string) => boolean) | undefined
  const commandService = new AddonCommandService({
    registerHostCommand: (commandId, run) => {
      const disposable = vscode.commands.registerCommand(commandId, run)
      context.subscriptions.push(disposable)
      return disposable
    },
    runStateOf: (addonId) => runtime.runtimeStatus(addonId)?.runState,
    forwardToActivePanel: (commandId) => activePanelForwarder?.(commandId) ?? false,
    log: (stage, addonId, detail) => log(`addon ${addonId} ${stage}: ${detail}`),
  })
  // runtime 状态变化（停用/故障/代次释放）→ 命令目录对账回收：目录内任一
  // 组件 runState 离开 enabled 即整组件回收（VSCode 命令注销 + 目录清空）
  const reconcileCommandService = (): void => {
    for (const report of commandService.catalog()) {
      if (runtime.runtimeStatus(report.addonId)?.runState !== 'enabled') {
        commandService.releaseAddon(report.addonId)
      }
    }
  }

  const toExtensionLike = (extension: vscode.Extension<unknown>): AddonExtensionLike => ({
    id: extension.id,
    label: extensionLabel(extension.packageJSON, extension.id),
    packageJSON: extension.packageJSON,
    isActive: extension.isActive,
    // 1.82.3 的 Extension.activate 返回 Thenable——统一为 Promise（协调器
    // 内按 ID 合并与异常捕获）
    activate: async () => extension.activate(),
  })

  // 发现协调端口：ensureSelfApiPublished 等自身原生激活完成（activate()
  // 幂等——start() 未被自身 activate 等待，此处 await 不构成互等）
  const selfExtension = vscode.extensions.getExtension(VSIDIAN_EXTENSION_ID)
  const coordinator = new AddonCoordinator(
    {
      selfExtensionId: VSIDIAN_EXTENSION_ID,
      ensureSelfApiPublished: async () => {
        if (selfExtension) {
          await selfExtension.activate()
        }
      },
      getAllExtensions: () => vscode.extensions.all.map(toExtensionLike),
      onExtensionsChanged: (listener) => vscode.extensions.onDidChange(() => {
        runtime.callouts.retainDefaults()
        listener()
      }),
    },
    registry,
  )

  // 协调状态进入失败态时留日志（组件 ID + 阶段 + 原因）；正常轮换不打扰
  coordinator.onStateChanged(() => {
    for (const entry of coordinator.stateEntries()) {
      if (entry.status === 'activation-failed') {
        log(`addon ${entry.id} activation failed: ${entry.detail ?? 'unknown error'}`)
      }
    }
  })

  const exportsApi: VsidianAddonExports = {
    apiVersion: ADDON_API_VERSION,
    registerAddon: (owner, definition) => {
      const result = registry.register(owner, definition ?? {})
      if (!result.ok) {
        log(`addon ${owner.id} register rejected: ${result.reason}${result.detail ? ` (${result.detail})` : ''}`)
      }
      // 所属组件释放句柄（设计 §3）：dispose 释放本接入代次的全部贡献；
      // 组件手动重新接入 = dispose 后再次 registerAddon
      return { ...result, ...(result.ok ? { dispose: () => registry.release(owner.id) } : {}) }
    },
  }

  // ---- 状态呈现（合并运行生命周期；设置页 addons.state 载荷） ----
  const mergeRuntimeStatus = (entry: AddonStatusEntry): AddonStatusEntry => {
    const status = runtime.runtimeStatus(entry.id)
    if (!status) {
      return entry
    }
    return {
      ...entry,
      enabled: status.enabled,
      hasSettingsPage: status.hasSettingsPage,
      // #353 T04 定义保留（故障暂停仍在——基础控件可用）
      hasSettingsDefinitions: settingsService.hasDefinitions(entry.id),
      // #472 定义搜索摘要（定义级/组级全局索引数据源；随既有 addons.state 推送）
      ...(settingsService.hasDefinitions(entry.id) ? { settingsSearchIndex: settingsService.searchIndexOf(entry.id) } : {}),
      ...(status.faultReason !== undefined ? { fault: { reason: status.faultReason } } : {}),
    }
  }

  const getState = () => ({
    kind: 'addons.state' as const,
    apiVersion: ADDON_API_VERSION,
    draft: false as const,
    addons: [...coordinator.stateEntries()].map(mergeRuntimeStatus),
    // #351 T02 当前打开的组件设置页（权威在 runtime；设置页分页挂载区依据）
    openAddonSettingsPage: runtime.openSettingsAddonId() ?? null,
    // #353 T04 基础设置区当前打开的组件（定义驱动平台控件区）
    openAddonSettings: runtime.settingsAreaAddonId() ?? null,
  })

  // ---- #353 T04 基础设置区载荷（addons.settingsState） ----

  /** 构造单组件设置区载荷（层显式值仅当通过当前定义校验时下发——UI 不显示漂移值） */
  const buildSettingsArea = (addonId: string): AddonSettingsAreaPayload | null => {
    const entry = coordinator.stateEntries().find((item) => item.id === addonId)
    if (!entry) return null
    const status = runtime.runtimeStatus(addonId)
    const snapshot = settingsService.effectiveSnapshot(addonId)
    const definitions = settingsService.definitionsOf(addonId)
    const values: Record<string, AddonSettingsAreaPayload['values'][string]> = {}
    for (const def of definitions) {
      const userValue = snapshot.userValues[def.key]
      const workspaceValue = snapshot.workspaceValues?.[def.key]
      const resolved = resolveAddonSettingLayer(def, userValue, workspaceValue)
      values[def.key] = {
        effective: resolved.value,
        ...(userValue !== undefined && addonSettingValueMatches(def, userValue) ? { user: userValue } : {}),
        ...(workspaceValue !== undefined && addonSettingValueMatches(def, workspaceValue) ? { workspace: workspaceValue } : {}),
        source: resolved.source,
      }
    }
    const preferences = preferenceStore.read()
    const userExplicit = addonId in preferences.user ? preferences.user[addonId] : null
    const workspaceExplicit = preferences.workspace !== null && addonId in preferences.workspace ? preferences.workspace[addonId] : null
    const source = workspaceExplicit !== null ? 'workspace' : userExplicit !== null ? 'user' : 'default'
    // #472 组声明（声明序随载荷透传；无声明缺省——渲染侧保持既有平铺）
    const groups = settingsService.groupsOf(addonId)
    return {
      addonId,
      label: entry.label,
      faulted: status?.runState === 'faulted',
      ...(status?.faultReason !== undefined ? { faultReason: status.faultReason } : {}),
      hasCustomPage: status?.hasSettingsPage === true,
      enabled: {
        effective: runtime.effectiveEnabled(addonId),
        userExplicit,
        workspaceExplicit,
        source,
      },
      definitions,
      ...(groups.length > 0 ? { groups } : {}),
      values,
    }
  }

  const getSettingsState = (): { kind: 'addons.settingsState' } & AddonSettingsStatePayload => {
    const open = runtime.settingsAreaAddonId() ?? null
    return {
      kind: 'addons.settingsState',
      apiVersion: ADDON_API_VERSION,
      draft: false,
      open,
      hasWorkspace: hostHasWorkspace(),
      addon: open === null ? null : buildSettingsArea(open),
      openAddonSettingsPage: runtime.openSettingsAddonId() ?? null,
    }
  }

  /** T08（#357）addons.behaviors 消息载荷（注册目录 + 用户覆盖 + 可选
   *  写操作 notice；postBehaviorCatalog 推送与 settingsPage 拉取应答共用） */
  const buildBehaviorsState = (notice?: { kind: 'saved' | 'save-failed' }): { kind: 'addons.behaviors' } & {
    behaviors: import('../../shared/addonBehaviors').AddonBehaviorInfo[]
    state: import('../../shared/addonBehaviors').AddonBehaviorStateStore | null
    notice?: { kind: 'saved' | 'save-failed' }
  } => {
    const snapshot = behaviorStateService.snapshot()
    const state = snapshot.order.length === 0 && snapshot.disabled.length === 0
      ? null
      : { version: 1 as const, order: snapshot.order, disabled: snapshot.disabled }
    return {
      kind: 'addons.behaviors',
      behaviors: behaviorCatalog.catalog(),
      state,
      ...(notice !== undefined ? { notice } : {}),
    }
  }

  /** 设置区保存/清除操作的应答推送（带操作结局提示——失败不虚报） */
  const postSettingsState = (webview: vscode.Webview, notice?: AddonSettingsStatePayload['notice']): void => {
    const state = getSettingsState()
    const payload = notice === undefined ? state : { ...state, notice }
    try {
      void webview.postMessage(payload).then(undefined, () => {})
    } catch {
      // 面板已销毁：下次装载经 addons.settingsGet 拉取权威状态
    }
  }

  // ---- 面板桥公共：manifest 铸造（各面板自己的 asWebviewUri）与回执 ----
  const buildManifest = (
    webview: vscode.Webview,
    plan: { addonId: string; generation: number; page: 'editor' | 'settings'; entryFsPath: string; cssFsPaths: readonly string[]; resourceBaseFsPath: string | null },
  ): AddonLoadManifest => ({
    addonId: plan.addonId,
    generation: plan.generation,
    page: plan.page,
    experimental: registry.declaredExperiments(plan.addonId),
    scriptUri: webview.asWebviewUri(vscode.Uri.file(plan.entryFsPath)).toString(),
    cssUris: plan.cssFsPaths.map((fsPath) => webview.asWebviewUri(vscode.Uri.file(fsPath)).toString()),
    ...(plan.resourceBaseFsPath !== null
      ? { resourceBase: webview.asWebviewUri(vscode.Uri.file(plan.resourceBaseFsPath)).toString() }
      : {}),
  })

  /** 出站消息处理（loaded/faulted → runtime 故障；channel.request → 路由回执） */
  const handleOutboundFor = (panel: 'editor' | 'settings', post: (directive: AddonPageDirective) => void) => (message: unknown): void => {
    if (!isWebviewToHost(message) || message.kind !== 'addonPage.outbound') {
      return
    }
    const outbound = message.outbound
    if (outbound.type === 'addon.channel.request') {
      recordEvent(panel, { kind: 'outbound.request', addonId: outbound.addonId, generation: outbound.generation, topic: outbound.topic })
      void runtime
        .dispatchChannelRequest(outbound.addonId, outbound.topic, outbound.payload, { generation: outbound.generation, page: outbound.page })
        .then((outcome) => {
          post({
            type: 'addon.channel.reply',
            addonId: outbound.addonId,
            generation: outbound.generation,
            requestId: outbound.requestId,
            outcome,
          })
        })
      return
    }
    if (outbound.type === 'addon.loaded') {
      recordEvent(panel, {
        kind: 'outbound.loaded',
        addonId: outbound.addonId,
        generation: outbound.generation,
        ok: outbound.outcome.ok,
        ...(outbound.outcome.ok ? {} : { reason: outbound.outcome.reason }),
      })
    } else if (outbound.type === 'addon.unloaded') {
      recordEvent(panel, {
        kind: 'outbound.unloaded',
        addonId: outbound.addonId,
        generation: outbound.generation,
        ok: outbound.outcome.ok,
        ...(outbound.outcome.ok ? {} : { reason: outbound.outcome.reason }),
      })
    } else if (outbound.type === 'addon.faulted') {
      recordEvent(panel, { kind: 'outbound.faulted', addonId: outbound.addonId, generation: outbound.generation, reason: outbound.reason })
    }
    runtime.handleOutbound(outbound)
  }

  const directiveRootsOf = (plans: Iterable<{ entryFsPath: string; cssFsPaths: readonly string[]; resourceBaseFsPath: string | null }>): vscode.Uri[] => {
    const roots = new Set<string>()
    const addFileDir = (fsPath: string): void => {
      roots.add(path.dirname(path.resolve(fsPath)))
    }
    // 入口/样式取所在目录；资源基址本身是目录
    for (const plan of plans) {
      addFileDir(plan.entryFsPath)
      for (const css of plan.cssFsPaths) {
        addFileDir(css)
      }
      if (plan.resourceBaseFsPath !== null) {
        roots.add(path.resolve(plan.resourceBaseFsPath))
      }
    }
    // #354 T05 realpath 逃逸目录不进资源许可面（已判逃逸的计划目录全撤）
    return [...roots]
      .filter((dir) => !realpathEscapeRoots.has(dir))
      .map((dir) => vscode.Uri.file(dir))
  }

  // ---- #354 T05 realpath 符号链接逃逸守卫（V02 未验项收口） ----
  // 词法包含性（addonPageRegistry 第一层）挡不住「安装目录内符号链接指向
  // 目录外」；装载意图（addon.load 推送）前对入口/样式/资源基址取真实
  // 路径复核，任一逃逸整计划拒绝（组件页面代码不装载）。已判逃逸的目录
  // 同步从资源许可面排除。
  const realpathGuard = createAddonRealpathGuard(
    { realpath: (fsPath) => fsRealpath(fsPath) },
    (stage, addonId, detail) => log(`addon ${addonId} ${stage}: ${detail}`),
  )
  /** 已判逃逸计划的目录级排除表（资源根授权排除用；词法路径） */
  const realpathEscapeRoots = new Set<string>()
  const blockEscapePlanRoots = (plan: { entryFsPath: string; cssFsPaths: readonly string[]; resourceBaseFsPath: string | null }): void => {
    realpathEscapeRoots.add(path.dirname(path.resolve(plan.entryFsPath)))
    for (const css of plan.cssFsPaths) {
      realpathEscapeRoots.add(path.dirname(path.resolve(css)))
    }
    if (plan.resourceBaseFsPath !== null) {
      realpathEscapeRoots.add(path.resolve(plan.resourceBaseFsPath))
    }
  }
  /** 面板刷新触发（验证完成/escape 登记后由装载门控链调用） */
  const notifyAddonPanels = (): void => {
    for (const listener of [...panelListeners]) {
      listener()
    }
    if (settingsPanel) {
      pushSettingsDirectives(settingsPanel)
    }
  }

  // ---- #351 T02 面板桥事件观测（集成断言面：指令推送与出站结局留痕；
  //  最近 200 条，_test.addonPageEvents 读取/清空——仅测试钩子消费） ----
  const addonPageEvents: Array<{ panel: 'editor' | 'settings'; kind: string; addonId: string; generation?: number; ok?: boolean; reason?: string; topic?: string }> = []
  const recordEvent = (panel: 'editor' | 'settings', event: { kind: string; addonId: string; generation?: number; ok?: boolean; reason?: string; topic?: string }): void => {
    addonPageEvents.push({ panel, ...event })
    if (addonPageEvents.length > 200) {
      addonPageEvents.splice(0, addonPageEvents.length - 200)
    }
  }
  // directiveEventOf（指令 → 事件留痕）随设置面板对账逻辑移驻
  // addonSettingsPanelReconcile，编辑器侧对账模块（addonEditorPanelReconcile）
  // #557 起同源复用（两面板共用形状）

  /** 面板指令投递（disposed webview 不炸状态机链路——记录后吞掉异常） */
  const postDirective = (webview: vscode.Webview, directive: AddonPageDirective): void => {
    try {
      void webview.postMessage({ kind: 'addonPage.directive', directive }).then(undefined, () => {})
    } catch {
      // 面板已销毁：装载器随 webview 消亡，无需投递
    }
  }

  /** T07（#356）行为状态下发（顺序覆盖 + 逐项开关；面板销毁静默容忍） */
  const postBehaviorState = (webview: vscode.Webview): void => {
    try {
      const snapshot = behaviorStateService.snapshot()
      const state = snapshot.order.length === 0 && snapshot.disabled.length === 0
        ? null
        : { version: 1 as const, order: snapshot.order, disabled: snapshot.disabled }
      void webview.postMessage({ kind: 'addon.behaviors.state', state }).then(undefined, () => {})
    } catch {
      // 面板已销毁：下次对账（ready/状态变化）重推
    }
  }

  /**
   * #476 行为禁用态广播（SDK behaviorState 面的数据源；编辑器面板与设置
   * 面板同拍同形）。disabled 与存储 version 1 同源（完整键集）；addons 只
   * 列 enabled / user-disabled 两态组件——faulted（设置页不装载、编辑器页
   * 整组件回收）与 idle（未激活，页面不存在）对组件页语义不可达，不进表
   * （webview 端缺省回落 enabled）。面板销毁静默容忍（ready/状态变化重推）。
   */
  const buildBehaviorEnabledStateBroadcast = (): AddonBehaviorEnabledStateBroadcast => {
    const addons: Array<{ addonId: string; addonRunState: 'enabled' | 'user-disabled' }> = []
    for (const entry of coordinator.stateEntries()) {
      const runState = runtime.runtimeStatus(entry.id)?.runState
      if (runState === 'enabled') {
        addons.push({ addonId: entry.id, addonRunState: 'enabled' })
      } else if (runState === 'disabled') {
        addons.push({ addonId: entry.id, addonRunState: 'user-disabled' })
      }
    }
    return { disabled: [...behaviorStateService.snapshot().disabled], addons }
  }
  const postBehaviorEnabledState = (webview: vscode.Webview): void => {
    try {
      void webview.postMessage({
        kind: 'addon.behaviorEnabledState',
        state: buildBehaviorEnabledStateBroadcast(),
      }).then(undefined, () => {})
    } catch {
      // 面板已销毁：下次对账（ready/状态变化）重推
    }
  }

  /**
   * T08（#357）行为冲突管理载荷下发（设置页消费：注册目录 + 用户覆盖 +
   * 最近写操作 notice）。常规推送不带 notice（不残留旧结局）；面板销毁
   * 静默容忍（重开经 addons.behaviorsGet 拉取权威态）。
   */
  const postBehaviorCatalog = (webview: vscode.Webview, notice?: { kind: 'saved' | 'save-failed' }, orderRequestId?: string): void => {
    try {
      void webview.postMessage({
        ...buildBehaviorsState(notice),
        ...(orderRequestId !== undefined ? { orderRequestId } : {}),
      }).then(undefined, () => {})
    } catch {
      // 面板已销毁：下次装载经 addons.behaviorsGet 拉取
    }
  }

  // ---- 编辑器面板桥（#351）----
  // 对账逻辑（pushEditorDirectives/postEditorLoadIfVerified）驻留纯模块
  // addonEditorPanelReconcile（#557 起提取——含迟到验证竞态的按组件纪元
  // 失效；desired 为多值集合，失效令牌按 addonId 计），此处注入 webview
  // 绑定端口运行同一实现（单元测试以可控验证 promise 复用）
  interface EditorPanelRecord extends EditorPanelReconcileRecord {
    webview: vscode.Webview
  }
  const editorPanels = new Map<string, EditorPanelRecord>()
  // 设置页只有一个浮窗。组件脚本仍只在已有编辑器里运行，预览不写生效表。
  let previewSerial = 0
  let previewRequest: {
    id: string; panel: EditorPanelRecord; addonId: string; generation: number
    complete(svg?: string): void
  } | undefined
  const postSuggestionPreferences = (webview: vscode.Webview) => {
    void webview.postMessage({ kind: 'addon.suggestions.state', preferences: suggestions.preferences })
      .then(undefined, err => log(`suggestions-state: ${String(err)}`))
  }
  const postSuggestionCatalog = (failed = false, orderRequestId?: string) => {
    if (!settingsPanel) return
    void settingsPanel.webview.postMessage({
      kind: 'addons.suggestions', entries: suggestions.catalog(), preferences: suggestions.preferences, failed,
      ...(orderRequestId !== undefined ? { orderRequestId } : {}),
    }).then(undefined, err => log(`suggestions-catalog: ${String(err)}`))
  }
  const panelListeners = new Set<() => void>()

  /** 编辑器面板对账端口（指令/广播经面板 webview；manifest 地址由其铸造） */
  const editorReconcilePortsOf = (record: EditorPanelRecord): EditorPanelReconcilePorts => ({
    desiredLoads: () => runtime.desiredEditorLoads(),
    isEscapedDir: (fsPath) => realpathGuard.isEscapedDir(fsPath),
    verifyLoadPlan,
    blockEscapePlanRoots,
    buildLoadDirective: (plan) => ({ type: 'addon.load', manifest: buildManifest(record.webview, plan) }),
    postDirective: (directive) => postDirective(record.webview, directive),
    recordEvent: (event) => recordEvent('editor', event),
    postBehaviorState: () => postBehaviorState(record.webview),
    postBehaviorEnabledState: () => postBehaviorEnabledState(record.webview),
  })

  const pushEditorDirectives = (record: EditorPanelRecord): void => {
    pushEditorPanelDirectives(editorReconcilePortsOf(record), record)
  }

  /** realpath 守卫的统一装载计划输入（安装目录锚从扩展注册表解析） */
  const verifyLoadPlan = (plan: { addonId: string; entryFsPath: string; cssFsPaths: readonly string[]; resourceBaseFsPath: string | null }): Promise<'ok' | 'escape'> => {
    const installDir = vscode.extensions.getExtension(plan.addonId)?.extensionUri.fsPath
    if (installDir === undefined) {
      return Promise.resolve('escape')
    }
    return realpathGuard.verifyPlan({
      addonId: plan.addonId,
      installDir,
      fileFsPaths: [plan.entryFsPath, ...plan.cssFsPaths],
      dirFsPaths: [plan.resourceBaseFsPath],
    })
  }

  // ---- #358 T09 渲染提供者生效表广播（编辑器面板全域推送） ----

  /** 可用性谓词：registered 且启用且未故障（runState 'enabled'——页面在途
   *  装载不算不可用，本页未就绪时 webview 侧回内置显示） */
  const rendererAvailability = (addonId: string): boolean => {
    const status = runtime.runtimeStatus(addonId)
    return status !== undefined && status.runState === 'enabled'
  }

  // ---- #546 T07 主题上下文与目录载荷 ----

  /** 主题选择解析（目录 + 首选 + 组件可用性） */
  const themeSelection = () =>
    resolveActiveTheme({
      themes: themeService.catalog(),
      preferred: themePreferred(),
      isThemeAvailable: (theme) => rendererAvailability(theme.addonId),
    })

  /** 渲染选择的主题例外上下文（排除表 + 选中主题提供者） */
  const themeContextOf = (): RendererThemeSelectionContext => {
    const selection = themeSelection()
    return {
      themedProviderIds: themeService.themedProviderIds(),
      ...(selection.activeProviderId !== undefined ? {
        activeThemeProviderId: selection.activeProviderId,
        activeThemeLanguages: selection.activeLanguages,
      } : {
        unavailableThemeLanguages: selection.available ? undefined : themeService.knownLanguages(selection.preferred),
      }),
    }
  }

  /** 主题目录状态载荷（设置页 addons.themesState；version 目录内容变化才递增） */
  const buildThemesState = (): { kind: 'addons.themesState' } & AddonThemesStatePayload => {
    const selection = themeSelection()
    return {
      kind: 'addons.themesState',
      version: themeService.version(),
      themes: themeService.catalog().map((theme) => ({ ...theme, available: rendererAvailability(theme.addonId) })),
      preferred: selection.preferred,
      preferredAvailable: selection.available,
    }
  }

  // 只有设置页需要预设笔记和灯牌，避免向每个文档广播整批 Markdown。
  const availableEditorThemes = () => themeService.editorCatalog().filter(theme => rendererAvailability(theme.addonId))
  const postEditorThemes = (webview: vscode.Webview, settings = false, entries = availableEditorThemes()): void => {
    const themes = settings ? entries : entries.map(({ kind, addonId, themeId, themeRef, label, style }) =>
      ({ kind, addonId, themeId, themeRef, label, style }))
    try {
      void webview.postMessage({ kind: 'addons.editorThemes', themes })
        .then(undefined, error => log(`editor-themes-send: ${String(error)}`))
    } catch (error) {
      log(`editor-themes-send: ${String(error)}`)
    }
  }
  let previousEditorThemes = availableEditorThemes()
  const broadcastEditorThemes = (): void => {
    const entries = availableEditorThemes()
    if (entries.length === previousEditorThemes.length && entries.every((theme, i) => theme === previousEditorThemes[i])) return
    previousEditorThemes = entries
    for (const panel of editorPanels.values()) postEditorThemes(panel.webview, false, entries)
    if (settingsPanel) postEditorThemes(settingsPanel.webview, true, entries)
  }
  const postThemesState = (): void => {
    if (!settingsPanel) {
      return
    }
    try {
      void settingsPanel.webview.postMessage(buildThemesState()).then(undefined, (error) => log(`themes-state-send: ${String(error)}`))
    } catch (error) {
      log(`themes-state-send: ${String(error)}`)
    }
  }

  let lastRendererTableVersion = 0
  /** 重算生效表并按需广播（内容变化才推送——等值幂等；面板 ready 重推
   *  由 pushRendererTableTo 直发承担） */
  const refreshRendererTable = (): void => {
    const table = rendererService.effectiveTable(rendererAvailability, themeContextOf())
    if (table.version === lastRendererTableVersion) {
      return
    }
    lastRendererTableVersion = table.version
    const payload = { kind: 'addonRenderers.table' as const, table }
    for (const record of editorPanels.values()) {
      recordEvent('editor', { kind: 'renderers.table', addonId: '*', generation: table.version })
      try {
        void record.webview.postMessage(payload).then(undefined, () => {})
      } catch {
        // 面板已销毁：随 panelDisposed 回收
      }
    }
  }

  /** 面板 ready / 状态重推时直发当前表（同版本幂等——webview 等值跳过） */
  const pushRendererTableTo = (record: EditorPanelRecord): void => {
    const table = rendererService.effectiveTable(rendererAvailability, themeContextOf())
    try {
      void record.webview.postMessage({ kind: 'addonRenderers.table', table }).then(undefined, () => {})
    } catch {
      // 面板已销毁
    }
  }

  // ---- #546 T07 页面明暗环境（编辑器 webview 快照源与事件推送） ----

  /** 实际生效主题四态 → 两轴投影（亮色高对比不为暗） */
  const themeEnvironmentSnapshot = (): AddonThemeEnvironment => {
    const kind = vscode.window.activeColorTheme.kind
    const mapped: AddonThemeEnvironmentKind =
      kind === vscode.ColorThemeKind.Dark ? 'dark'
        : kind === vscode.ColorThemeKind.HighContrast ? 'high-contrast'
          : kind === vscode.ColorThemeKind.HighContrastLight ? 'high-contrast-light'
            : 'light'
    return addonThemeEnvironmentOf(mapped)
  }

  let lastThemeEnvironment = themeEnvironmentSnapshot()

  /** 明暗快照直发某面板（ready 对账；面板销毁静默容忍） */
  const postThemeEnvironmentTo = (webview: vscode.Webview): void => {
    try {
      void webview.postMessage({ kind: 'addonThemeEnvironment.changed', env: lastThemeEnvironment }).then(undefined, (error) => log(`theme-environment-send: ${String(error)}`))
    } catch (error) {
      log(`theme-environment-send: ${String(error)}`)
    }
  }

  /** VSCode 实际生效主题变化（手动固定/跟随系统同源）：重复值不广播 */
  context.subscriptions.push(
    vscode.window.onDidChangeActiveColorTheme(() => {
      const next = themeEnvironmentSnapshot()
      if (addonThemeEnvironmentEqual(next, lastThemeEnvironment)) {
        return
      }
      lastThemeEnvironment = next
      for (const record of editorPanels.values()) {
        postThemeEnvironmentTo(record.webview)
      }
    }),
  )

  /** webview 候选上报路由（addonRenderers.registered）：按 addonId 整组
   *  替换候选（发现批次幂等分配并持久化），重算广播 */
  const handleRendererRegistered = (message: { payload: unknown }): boolean => {
    if (!isAddonRenderersRegisteredPayload(message.payload)) {
      return false
    }
    rendererService.registerProviders(message.payload.addonId, message.payload.providers)
    refreshRendererTable()
    return true
  }

  // 候选/首选变化与 runtime 状态变化（启停/故障/恢复→可用性变化）都重算表
  rendererService.onChanged(() => refreshRendererTable())
  const offRendererRuntimeChanged = runtime.onChanged(() => refreshRendererTable())
  // #546 T07：主题目录变化（注册/回收）与主题首选变化（设置保存）→ 重算
  // 生效表（主题提供者例外/生效注入）+ 推送设置页目录状态；组件可用性
  // 变化经 runtime.onChanged 的 refreshRendererTable 与 reconcile 覆盖
  themeService.onChanged(() => {
    broadcastEditorThemes()
    refreshRendererTable()
    postThemesState()
  })
  const refreshThemeSelection = () => {
    themeService.refreshPreferred()
    refreshRendererTable()
    postThemesState()
  }
  const offSettingsChangedForThemes = hostSettings.onChange(refreshThemeSelection)

  // ---- #541 T01 粘贴规则有效快照广播（编辑器面板全域推送） ----

  let lastPasteRulesVersion = -1
  /** 重算有效快照并按需广播（内容变化才推送——等值幂等；面板 ready 重推
   *  由 pushPasteRulesTo 直发承担）。面板销毁静默容忍（随 panelDisposed
   *  回收——已结束页面不接受迟到快照） */
  const refreshPasteRulesSnapshot = (): void => {
    const snapshot = pasteRuleService.effectiveSnapshot()
    if (snapshot.version === lastPasteRulesVersion) {
      return
    }
    lastPasteRulesVersion = snapshot.version
    const payload = { kind: 'addonPasteRules.snapshot' as const, snapshot }
    for (const record of editorPanels.values()) {
      try {
        void record.webview.postMessage(payload).then(undefined, () => {})
      } catch {
        // 面板已销毁：随 panelDisposed 回收
      }
    }
  }

  /** 面板 ready / 状态重推时直发当前快照（新开页面拿到当前有效快照） */
  const pushPasteRulesTo = (record: EditorPanelRecord): void => {
    const snapshot = pasteRuleService.effectiveSnapshot()
    lastPasteRulesVersion = snapshot.version
    try {
      void record.webview.postMessage({ kind: 'addonPasteRules.snapshot', snapshot }).then(undefined, () => {})
    } catch {
      // 面板已销毁
    }
  }

  pasteRuleService.onChanged(() => refreshPasteRulesSnapshot())

  const pushCalloutsTo = (record: { webview: vscode.Webview }, saved?: boolean): void => {
    try {
      void record.webview.postMessage({ kind: 'addonCallouts.snapshot', snapshot: runtime.callouts.snapshot(), saved })
        .then(undefined, () => {})
    } catch {
      // 已销毁的面板由 panelDisposed 回收。
    }
  }
  let savedDefaults = runtime.callouts.discoveryDefaults()
  const offCallouts = runtime.callouts.onChanged(() => {
    for (const record of editorPanels.values()) pushCalloutsTo(record)
    if (settingsPanel) pushCalloutsTo(settingsPanel)
    const next = runtime.callouts.discoveryDefaults()
    if (Object.entries(next).some(([id, owner]) => savedDefaults[id] !== owner)) {
      savedDefaults = next
      void context.globalState.update(calloutDefaultsKey, next)
        .then(undefined, error => log(`callout-defaults-save: ${String(error)}`))
    }
  })

  const handleEditorPanelMessage = (record: EditorPanelRecord, message: unknown, isCurrentPage: () => boolean): boolean => {
    if (!isWebviewToHost(message)) {
      return false
    }
    if (message.kind === 'addonRenderers.previewResult') {
      const pending = previewRequest
      if (pending?.id === message.requestId && pending.panel === record) {
        previewRequest = undefined
        const current = record.pushed.get(pending.addonId) === pending.generation &&
          runtime.isEditorGenerationCurrent(pending.addonId, pending.generation)
        pending.complete(current ? message.svg : undefined)
      }
      return true
    }
    if (message.kind === 'addonPage.ready') {
      // webview 重载 = 新装载器生命周期的开始：对账基线归零后全量重推
      //（同代次幂等重发；不归零会把重载误判为「已推送」而永远跳过）
      record.pushed.clear()
      record.pendingVerify.clear()
      postSuggestionPreferences(record.webview)
      pushEditorDirectives(record)
      // #358 T09：渲染生效表随 ready 直发（webview 重载后桥状态归零）
      pushRendererTableTo(record)
      // #541 T01：粘贴规则快照随 ready 直发（新开页面拿到当前有效快照）
      pushPasteRulesTo(record)
      pushCalloutsTo(record)
      postEditorThemes(record.webview)
      // #546 T07：页面明暗环境随 ready 直发（webview 重载后 SDK 缓存归零）
      postThemeEnvironmentTo(record.webview)
      return true
    }
    if (message.kind === 'addonCallouts.locate') {
      if (calloutSourceId(runtime.callouts.snapshot(), message.id) === message.id) {
        navigateCallout?.(calloutSourceEntry(message.id))
      }
      return true
    }
    if (message.kind === 'addonSettings.navigate') {
      const { addonId, generation, target } = message
      // 本面板必须确实下发过这一代；设置页握手可能晚于组件撤销，再验一次。
      const isCurrent = () => runtime.canNavigateSettings(addonId, generation, target)
      if (record.pushed.get(addonId) === generation && isCurrent()) navigateSettings?.(message, isCurrent)
      return true
    }
    if (message.kind === 'addonRenderers.registered') {
      handleRendererRegistered(message)
      return true
    }
    if (message.kind === 'addonPage.outbound') {
      handleOutboundFor('editor', (directive) => {
        if (isCurrentPage()) postDirective(record.webview, directive)
      })(message)
      return true
    }
    // #359 T10 组件命令表全量对账上报（装载器命令注册表驱动；状态门控
    // 与归属复核在服务内——非 enabled 的迟到上报被忽略并留痕）
    if (message.kind === 'addonCommands.report') {
      recordEvent('editor', {
        kind: 'outbound.commandReport',
        addonId: message.addonId,
        generation: message.generation,
        topic: `commands:${message.commands.length}`,
      })
      commandService.syncReport(message.addonId, message.generation, message.commands)
      return true
    }
    // 先验证该编辑页确实收到这一代的装载指令，避免旧页回包撤销新来源。
    if (message.kind === 'addon.suggestions.report') {
      const { addonId, generation, entries } = message
      if (record.pushed.get(addonId) === generation && runtime.isEditorGenerationCurrent(addonId, generation)) {
        const saving = suggestions.report(addonId, generation, entries)
        if (saving) {
          for (const panel of editorPanels.values()) postSuggestionPreferences(panel.webview)
          void saving.then(ok => { if (!ok) log('suggestions: failed to save discovered sources') })
        }
        postSuggestionCatalog()
      }
      return true
    }
    // T08（#357）行为注册表全量对账上报（行为 runtime 驱动；runState 门控
    // 与整组件替换在目录服务内——空表即全撤信号）
    if (message.kind === 'addon.behaviors.report') {
      recordEvent('editor', {
        kind: 'outbound.behaviorReport',
        addonId: message.addonId,
        generation: message.generation,
        topic: `behaviors:${message.behaviors.length}`,
      })
      behaviorCatalog.syncReport(message.addonId, message.generation, message.behaviors)
      return true
    }
    return false
  }

  const editorBridge: AddonEditorBridge = {
    calloutSnapshot: () => runtime.callouts.snapshot(),
    editorResourceRoots: () => directiveRootsOf(runtime.desiredEditorLoads()),
    handlePanelMessage: (sessionId, webview, message, isCurrentPage) => {
      if (!isCurrentPage()) return false
      const record = editorPanels.get(sessionId)
      if (!record) {
        // 未注册面板（首条消息即 addonPage.ready 时就地登记）
        if (isWebviewToHost(message) && message.kind === 'addonPage.ready') {
          const fresh: EditorPanelRecord = { webview, ...createEditorPanelRecord() }
          editorPanels.set(sessionId, fresh)
          return handleEditorPanelMessage(fresh, message, isCurrentPage)
        }
        return false
      }
      return handleEditorPanelMessage(record, message, isCurrentPage)
    },
    panelDisposed: (sessionId) => {
      if (previewRequest && previewRequest.panel === editorPanels.get(sessionId)) {
        previewRequest.complete()
        previewRequest = undefined
      }
      editorPanels.delete(sessionId)
    },
    onPanelsChanged: (listener) => {
      panelListeners.add(listener)
      return () => panelListeners.delete(listener)
    },
    pushDirectives: (sessionId, webview) => {
      const record = editorPanels.get(sessionId) ?? { webview, ...createEditorPanelRecord() }
      if (!editorPanels.has(sessionId)) {
        editorPanels.set(sessionId, record)
      }
      pushEditorDirectives(record)
    },
    // #359 T10：provider 装配后注入活动面板投递（宿主命令执行转发）
    setActivePanelForwarder: (fn) => {
      activePanelForwarder = fn
    },
    // #543 T03：导航请求的代次校验（runtime 硬边界——旧代次拒收）
    isEditorGenerationCurrent: (addonId, generation) => runtime.isEditorGenerationCurrent(addonId, generation),
    rendererProgram: async (addonId, tool) => runtime.rendererTools(addonId)?.program(tool),
    isRendererCurrent: ({ addonId, generation, providerId, mode, language }) => {
      if (!runtime.isEditorGenerationCurrent(addonId, generation)) return false
      const table = rendererService.effectiveTable(rendererAvailability, themeContextOf())
      return rendererSelectionFor(table, language)?.effective === providerId &&
        table.providers.some(provider => provider.providerId === providerId && provider.addonId === addonId &&
          provider.modes.includes(mode))
    },
  }

  // ---- 设置页面板桥（#351；单面板，隐藏即销毁重开重载） ----
  // 对账逻辑（pushSettingsDirectives/postSettingsLoadIfVerified）驻留纯模块
  // addonSettingsPanelReconcile（#555 三轮起——含验证在途竞态的纪元失效），
  // 此处注入 webview 绑定端口运行同一实现（单元测试以可控验证 promise 复用）
  interface SettingsPanelRecord extends SettingsPanelReconcileRecord {
    webview: vscode.Webview
    resources?: SettingsResourcePanel
  }
  let settingsPanel: SettingsPanelRecord | undefined
  const releaseResources = (record = settingsPanel): void => {
    if (!record?.resources) return
    record.resources.dispose()
    record.resources = undefined
  }

  /** 设置面板对账端口（指令/广播经面板 webview；manifest 地址由其铸造） */
  const settingsReconcilePortsOf = (record: SettingsPanelRecord): SettingsPanelReconcilePorts => ({
    desiredLoad: () => runtime.desiredSettingsLoad(),
    isEscapedDir: (fsPath) => realpathGuard.isEscapedDir(fsPath),
    verifyLoadPlan,
    blockEscapePlanRoots,
    buildLoadDirective: (plan) => ({ type: 'addon.load', manifest: buildManifest(record.webview, plan) }),
    postDirective: (directive) => postDirective(record.webview, directive),
    recordEvent: (event) => recordEvent('settings', event),
    postBehaviorEnabledState: () => postBehaviorEnabledState(record.webview),
  })

  const pushSettingsDirectives = (record: SettingsPanelRecord): void => {
    const pushed = record.pushed
    if (pushed && !runtime.settingsResources(pushed.addonId, pushed.generation)) releaseResources(record)
    pushSettingsPanelDirectives(settingsReconcilePortsOf(record), record)
  }

  /** 全部可打开设置页的组件资源根（面板 open 时并入；#792 组件定位前
   *  补入迟注册的页面目录，目录集合只增不减直至重开） */
  const settingsCapableRoots = (): vscode.Uri[] => {
    const plans: Array<{ entryFsPath: string; cssFsPaths: readonly string[]; resourceBaseFsPath: string | null }> = []
    for (const entry of getState().addons) {
      if (entry.hasSettingsPage) {
        const capable = runtime.settingsPagePlanFor(entry.id)
        if (capable) {
          plans.push(capable)
        }
      }
    }
    return directiveRootsOf(plans)
  }

  const handleSettingsMessage = (webview: vscode.Webview, message: unknown): boolean => {
    if (!isWebviewToHost(message)) {
      return false
    }
    const ensureRecord = (): SettingsPanelRecord => {
      if (!settingsPanel || settingsPanel.webview !== webview) {
        releaseResources()
        settingsPanel = { webview, ...createSettingsPanelRecord() }
      }
      return settingsPanel
    }
    switch (message.kind) {
      case 'addonPage.ready': {
        const record = ensureRecord()
        // 面板重载 = 新装载器：对账基线归零后全量重推（同编辑器面板语义）
        releaseResources(record)
        record.pushed = null
        pushSettingsDirectives(record)
        pushCalloutsTo(record)
        return true
      }
      case 'addonCallouts.select': {
        const record = settingsPanel
        if (!record || record.webview !== webview) return true
        void runtime.callouts.choose(message.id, message.addonId, value =>
          context.globalState.update(calloutPreferredKey, value)).then(saved => {
          if (settingsPanel === record) pushCalloutsTo(record, saved)
        })
        return true
      }
      case 'addonSettings.tool': {
        const record = settingsPanel
        const pushed = record?.pushed
        const { addonId, generation, request, command } = message
        if (!record || webview !== record.webview || pushed?.addonId !== addonId || pushed.generation !== generation) return true
        const session = runtime.settingsTools(addonId, generation)
        if (!session) return true
        // 同一组件代次也可能经历设置面板重载。写入前、投递前都核对原装载对象。
        const current = () => record === settingsPanel && record.pushed === pushed &&
          session === runtime.settingsTools(addonId, generation)
        void session.run(command, current).then(async reply => {
          if (current()) await webview.postMessage({ kind: 'addonSettings.toolState', addonId, generation, request, reply })
        }).catch(error => log('settings-tools: ' + String(error)))
        return true
      }
      case 'addonSettings.resources': {
        const record = settingsPanel
        const { addonId, generation } = message
        if (!record || webview !== record.webview || record.pushed?.addonId !== addonId ||
            record.pushed.generation !== generation) return true
        const session = runtime.settingsResources(addonId, generation)
        if (!session) return true
        record.resources ??= new SettingsResourcePanel(session, snapshot => {
          void webview.postMessage({ kind: 'addonSettings.resourceState', addonId, generation, snapshot })
            .then(undefined, error => log(`settings-resources: ${String(error)}`))
        })
        void record.resources.run(message)
        return true
      }
      case 'addonPage.outbound': {
        const record = ensureRecord()
        handleOutboundFor('settings', (directive) => {
          postDirective(record.webview, directive)
        })(message)
        return true
      }
      case 'addons.setEnabled': {
        // #351 T02 功能开关；#353 T04 起可选 scope（缺省 user 保持语义）
        runtime.setEnabledScope(message.addonId, message.scope ?? 'user', message.enabled)
        postSettingsState(webview)
        return true
      }
      case 'addons.clearEnabledOverride': {
        // #353 T04 清除功能开关的工作区覆盖
        runtime.clearEnabledOverride(message.addonId)
        postSettingsState(webview)
        return true
      }
      // ---- #353 T04 基础设置区：开合与按批写入 ----
      case 'addons.settingsOpen': {
        runtime.openSettingsArea(message.addonId)
        postSettingsState(webview)
        return true
      }
      case 'addons.settingsClose': {
        runtime.closeSettingsArea()
        postSettingsState(webview)
        return true
      }
      case 'addons.settingsUpdate': {
        // 按批写入：结果应答推送（失败带原因码——不虚报）；成功后服务
        // onChanged 的常规推送由 extension.ts 接线补发（不带 notice）
        void settingsService.update(message.addonId, message.scope, message.values).then((result: AddonSettingsUpdateResult) => {
          if (result.ok) {
            postSettingsState(webview, { kind: 'saved', scope: message.scope, keys: Object.keys(message.values) })
          } else {
            postSettingsState(webview, {
              kind: 'save-failed',
              reason: result.reason,
              ...(result.invalidKeys !== undefined ? { keys: result.invalidKeys } : {}),
              scope: message.scope,
            })
          }
        })
        return true
      }
      case 'addons.settingsClearOverride': {
        void settingsService.clearWorkspaceOverride(message.addonId, message.key).then((result: AddonSettingsUpdateResult) => {
          if (result.ok) {
            postSettingsState(webview, { kind: 'saved', keys: [message.key] })
          } else {
            postSettingsState(webview, { kind: 'save-failed', ...(result.reason !== 'no-workspace' ? { reason: result.reason } : {}), keys: [message.key] })
          }
        })
        return true
      }
      case 'addons.openAddonPage': {
        runtime.openSettingsPage(message.addonId)
        const record = settingsPanel
        if (record) {
          pushSettingsDirectives(record)
        }
        return true
      }
      case 'addons.closeAddonPage': {
        runtime.closeSettingsPage()
        const record = settingsPanel
        if (record) {
          pushSettingsDirectives(record)
        }
        return true
      }
      // ---- #354 T05 故障排障入口（日志 + 手动重试；状态经推送回显） ----
      case 'addons.openLogs': {
        channel.show()
        return true
      }
      case 'addons.retry': {
        // #555 详情恢复意图先于旧代次释放记录（coordinator.retry 内的
        // registry.release 会清 settingsAreaAddon——重注册成功后据此恢复）
        runtime.preserveSettingsDetailForRetry(message.addonId)
        void coordinator.retry(message.addonId)
        return true
      }
      // ---- #359 T10 组件命令目录（设置页拉取；变化后主动推送同形态） ----
      case 'addons.commandCatalogGet': {
        const record = ensureRecord()
        try {
          void record.webview.postMessage({
            kind: 'addons.commandCatalog',
            commands: commandService.catalog(),
          }).then(undefined, () => {})
        } catch {
          // 面板已销毁：忽略（下次装载再拉取）
        }
        return true
      }
      // ---- #546 T07 主题目录拉取（设置页装载/重载回填；变化后由
      // postThemesState 主动推送，webview 幂等对账） ----
      case 'addons.diagramPreview': {
        if (settingsPanel?.webview !== webview) return true
        const serial = ++previewSerial
        previewRequest = undefined
        const theme = themeService.catalog().find(entry => entry.themeRef === message.themeRef)
        const version = themeService.version()
        const complete = (svg?: string) => {
          if (settingsPanel?.webview !== webview) return
          void webview.postMessage({
            kind: 'addons.diagramPreviewResult', requestId: message.requestId,
            svg: version === themeService.version() ? svg : undefined,
          }).then(undefined, error => log(`theme-preview: ${String(error)}`))
        }
        // 只接受主题身份。源码、语言和提供者始终取宿主登记，不转发页面自填的源码。
        if (theme && rendererAvailability(theme.addonId)) {
          const sample = theme.preview ?? (theme.languages.includes('mermaid')
            ? { language: 'mermaid', code: t('appearance.diagramTheme.example') } : undefined)
          if (sample && 'code' in sample) {
            const { addonId, rendererId } = theme
            const id = String(serial)
            const request = async () => {
              for (const panel of [...editorPanels.values()].reverse()) {
                if (previewSerial !== serial || settingsPanel?.webview !== webview || version !== themeService.version()) return
                const generation = panel.pushed.get(addonId)
                if (generation === undefined || !runtime.isEditorGenerationCurrent(addonId, generation)) continue
                previewRequest = { id, panel, addonId, generation, complete }
                try {
                  if (await panel.webview.postMessage({
                    kind: 'addonRenderers.preview', requestId: id, addonId, rendererId, generation,
                    language: sample.language, code: sample.code,
                  })) return
                } catch {
                  // 面板关闭或页面已释放，继续寻找已装载同一代次的编辑器。
                }
              }
              if (previewSerial === serial) {
                previewRequest = undefined
                complete()
              }
            }
            void request()
            return true
          }
        }
        complete()
        return true
      }
      case 'addons.themesGet': {
        const record = ensureRecord()
        postEditorThemes(record.webview, true)
        try {
          void record.webview.postMessage(buildThemesState()).then(undefined, (error) => log(`themes-state-send: ${String(error)}`))
        } catch (error) {
          log(`themes-state-send: ${String(error)}`)
        }
        return true
      }
      case 'addons.suggestionsGet':
        ensureRecord()
        postSuggestionCatalog()
        return true
      case 'addons.suggestionsUpdate':
        ensureRecord()
        void suggestions.update(message.change).then(ok => {
          if (ok) for (const panel of editorPanels.values()) postSuggestionPreferences(panel.webview)
          postSuggestionCatalog(!ok, message.orderRequestId)
        })
        return true
      // ---- T08（#357）行为冲突管理写入（设置页 UI 的正式通道；拉取由
      // settingsPage 经 page.getBehaviorsState 直接应答，同 addons.get 模式） ----
      case 'addons.behaviorsSetDisabled': {
        // 逐项开关写入（批量只动提及键）：成功/失败都以权威态回推设置页
        //（失败时勾选回弹——不虚报成功）；成功路径 behaviorStateService
        // onChanged 的常规推送已覆盖编辑器面板与设置页
        void behaviorStateService.setDisabled(message.keys, message.disabled).then((result) => {
          postBehaviorCatalog(webview, result.ok ? { kind: 'saved' } : { kind: 'save-failed' })
        })
        return true
      }
      case 'addons.behaviorsSetOrder': {
        // 调序写入：UI 只提交当前可见行为的新序——与存储中不可见键（组件
        // 停用/无面板上报）锚定合并后落库，配置不丢（票面验收）
        const merged = mergeBehaviorOrderPreservingUnknown(
          message.order,
          behaviorStateService.snapshot().order,
        )
        void behaviorStateService.setOrder(merged).then((result) => {
          postBehaviorCatalog(webview, result.ok ? { kind: 'saved' } : { kind: 'save-failed' }, message.orderRequestId)
        })
        return true
      }
      // ---- #474 行为管理视图状态写入（页码 + 查询树整表写；拉取由
      // settingsPage 经 page.getBehaviorsViewState 直接应答，同 behaviorsGet
      // 模式）----
      case 'addons.behaviorsViewSet': {
        // 写失败静默（视图状态丢失非灾难：下次装载回退旧值；不涉行为生效
        // 语义，见服务模块头注）；webview 自持权威，无需回推
        void behaviorViewService.setView(message.view.page, message.view.query)
        return true
      }
      default:
        return false
    }
  }

  const page: AddonPageWiring = {
    getState,
    getSettingsState,
    getBehaviorsState: (notice) => buildBehaviorsState(notice),
    // #474 视图状态快照现算（null = 无存储默认态；装载拉取应答用）
    getBehaviorsViewState: () => ({ kind: 'addons.behaviorsView', view: behaviorViewService.snapshot() }),
    // #546 T07 主题目录状态现算（目录 + 首选 + 可用性）
    getThemesState: () => buildThemesState(),
    refreshThemeSelection,
    openSearch: () => {
      // @tag 修饰符：package.json keywords 上架 Marketplace 后被索引为 tag
      //（@keyword 非法语法，整串按字面搜索恒为空，#579）；仅搜索辅助，
      // 不代表接入协议或官方身份
      void vscode.commands.executeCommand('workbench.extensions.search', '@tag:"vsidian-addon"')
    },
    openExtensionsView: () => {
      void vscode.commands.executeCommand('workbench.view.extensions')
    },
    openExtension: (extensionId) => {
      void vscode.commands.executeCommand('extension.open', extensionId)
    },
    // #354 T05 故障排障入口：日志输出通道（安装态日志标明组件 ID/阶段/原因）
    openLogs: () => {
      channel.show()
    },
    // #354 T05 故障手动重试：释放旧代次 + 重新唤醒（协调器如实呈现结局）；
    // #555 详情恢复意图先于释放记录（同 addons.retry 分支）
    retryFaulted: (addonId) => {
      runtime.preserveSettingsDetailForRetry(addonId)
      return coordinator.retry(addonId)
    },
    settingsResourceRoots: settingsCapableRoots,
    attachSettingsPanel: (webview) => {
      releaseResources()
      settingsPanel = { webview, ...createSettingsPanelRecord() }
    },
    settingsPanelDisposed: () => {
      previewRequest = undefined
      releaseResources()
      settingsPanel = undefined
      runtime.settingsPanelGone()
    },
    handleSettingsMessage,
    openAddonSettingsPage: (addonId) => runtime.openSettingsPage(addonId),
    openSettingsArea: (addonId) => runtime.openSettingsArea(addonId),
    settingsServiceSnapshot: () => {
      const definitions: Record<string, readonly unknown[]> = {}
      const groups: Record<string, readonly unknown[]> = {}
      const userValues: Record<string, Readonly<Record<string, unknown>>> = {}
      const workspaceValues: Record<string, Readonly<Record<string, unknown>>> | null = hostHasWorkspace() ? {} : null
      for (const entry of coordinator.stateEntries()) {
        definitions[entry.id] = settingsService.definitionsOf(entry.id)
        groups[entry.id] = settingsService.groupsOf(entry.id)
        const snapshot = settingsService.effectiveSnapshot(entry.id)
        userValues[entry.id] = snapshot.userValues
        if (workspaceValues !== null) {
          workspaceValues[entry.id] = snapshot.workspaceValues ?? {}
        }
      }
      return {
        definitions,
        groups,
        userValues,
        workspaceValues,
        hasWorkspace: hostHasWorkspace(),
        settingsAreaOpen: runtime.settingsAreaAddonId(),
      }
    },
    // #359 T10 组件命令目录（测试钩子与集成的断言面）
    commandCatalog: () => commandService.catalog(),
  }

  // ---- runtime 状态变化 → 面板刷新（编辑器：provider 订阅 onPanelsChanged
  //  刷新资源根并推送指令；设置页：此处直推 + addons.state 推送经
  //  extension.ts 的 onRuntimeChanged 接线）----
  const offRuntimeChanged = runtime.onChanged(() => {
    // #359 T10：状态变化后对账命令目录（停用/故障/代次释放 → 整组件回收）
    reconcileCommandService()
    if (suggestions.releaseStale((id, generation) => runtime.isEditorGenerationCurrent(id, generation))) {
      postSuggestionCatalog()
    }
    // T08（#357）：状态变化后对账行为目录（停用/故障/代次释放 → 整组件
    // 回收；编辑器面板全部关闭不清目录——设置页仍可管理最后已知注册面）
    for (const addonId of behaviorCatalog.addonIds()) {
      if (runtime.runtimeStatus(addonId)?.runState !== 'enabled') {
        behaviorCatalog.releaseAddon(addonId)
      }
    }
    // T09 候选表对账：非 enabled（停用/故障/代次终结）清空该组件渲染
    // 候选（可用性谓词本就使其不生效，此处清表避免候选残留至会话结束）
    for (const addonId of rendererService.knownProviderAddonIds()) {
      if (runtime.runtimeStatus(addonId)?.runState !== 'enabled') {
        rendererService.clearProviders(addonId)
      }
    }
    // #546 T07 主题目录对账：非 enabled（停用/故障/代次终结）回收该组件
    // 目录（首选保留——组件恢复后重新注册按原首选继续）
    for (const addonId of themeService.registeredAddonIds()) {
      if (runtime.runtimeStatus(addonId)?.runState !== 'enabled') {
        themeService.releaseAddon(addonId)
      }
    }
    notifyAddonPanels()
    postThemesState()
    broadcastEditorThemes()
  })
  // #359 T10：命令目录变化 → 设置页目录推送（快捷键分页合并展示对账）
  const postCommandCatalog = (): void => {
    if (!settingsPanel) {
      return
    }
    try {
      void settingsPanel.webview.postMessage({
        kind: 'addons.commandCatalog',
        commands: commandService.catalog(),
      }).then(undefined, () => {})
    } catch {
      // 面板已销毁：下次装载经 addons.commandCatalogGet 拉取权威目录
    }
  }
  const offCommandCatalogChanged = commandService.onChanged(() => {
    postCommandCatalog()
  })

  // T07（#356）行为状态变化（排序/开关成功落库后）→ 全部活跃编辑器面板
  // 即时推送（webview runtime applyHostState 即时生效——不经 CM6 装配）；
  // T08（#357）起设置页同步回推权威态（管理列表勾选与次序回显）；
  // #476 起禁用态广播两页同拍（SDK behaviorState 订阅者落库后即时收到）
  behaviorStateService.onChanged(() => {
    for (const record of [...editorPanels.values()]) {
      postBehaviorState(record.webview)
      postBehaviorEnabledState(record.webview)
    }
    if (settingsPanel) {
      postBehaviorCatalog(settingsPanel.webview)
      postBehaviorEnabledState(settingsPanel.webview)
    }
  })

  // T08（#357）行为注册目录变化（上报对账/回收）→ 设置页推送（编辑器面板
  // 不消费目录——链执行以本页 runtime 注册表为准）
  const offBehaviorCatalogChanged = behaviorCatalog.onChanged(() => {
    if (settingsPanel) {
      postBehaviorCatalog(settingsPanel.webview)
    }
  })

  // ---- 测试钩子命令：仅集成测试经 runTest.mjs 注入 VSIDIAN_TEST_HOOKS=1
  //  时注册（判据与 textEditorProvider / editorGuardWiring 门控块一致），
  //  生产 VSIX 与常规 F5 开发不暴露 ----
  if (process.env.VSIDIAN_TEST_HOOKS === '1') {
    context.subscriptions.push(
      vscode.commands.registerCommand('onegayi.vsidian._test.getAddonsState', () => getState()),
      // 清单刷新/重复扫描入口（真宿主验证协调幂等：重复请求不重复注册）
      vscode.commands.registerCommand('onegayi.vsidian._test.addonsRescan', () => coordinator.rescan()),
      // #351 功能开关与通道观测（设置页 UI 驱动的宿主侧等价入口）
      vscode.commands.registerCommand('onegayi.vsidian._test.addonSetEnabled', (args: { addonId: string; enabled: boolean }) => {
        runtime.setUserEnabled(args.addonId, args.enabled)
        return getState()
      }),
      vscode.commands.registerCommand('onegayi.vsidian._test.addonChannelRequest', (args: { addonId: string; topic: string; payload?: unknown }) =>
        runtime.dispatchChannelRequest(args.addonId, args.topic, args.payload ?? null)),
      vscode.commands.registerCommand('onegayi.vsidian._test.addonRuntimeStatus', (args: { addonId: string }) =>
        runtime.runtimeStatus(args.addonId) ?? null),
      // 手动重新接入原语：release 旧代次（组件侧随后 re-register；激活
      // 失败过的 activate() 假成功——不自动重试，见 T01 实证）
      vscode.commands.registerCommand('onegayi.vsidian._test.addonReleaseGeneration', (args: { addonId: string }) => {
        registry.release(args.addonId)
        return true
      }),
      // #351 面板桥事件观测（指令推送与出站结局留痕；clear=true 清空）
      vscode.commands.registerCommand('onegayi.vsidian._test.addonPageEvents', (args?: { clear?: boolean }) => {
        const snapshot = [...addonPageEvents]
        if (args?.clear) {
          addonPageEvents.splice(0)
        }
        return snapshot
      }),
      // #351 打开/关闭组件设置页（设置页 UI 的宿主侧等价入口——面板须
      // 已打开，装载意图变化由 runtime.onChanged 驱动推送）
      vscode.commands.registerCommand('onegayi.vsidian._test.addonOpenSettingsPage', (args: { addonId: string }) =>
        runtime.openSettingsPage(args.addonId)),
      vscode.commands.registerCommand('onegayi.vsidian._test.addonCloseSettingsPage', () => {
        runtime.closeSettingsPage()
        return true
      }),
      // #351 启用偏好持久层快照（user/workspace 两层显式值——「停用选择
      // 持久保留」的集成断言面；重启语义由单元测试「同 store 新实例」钉住）
      vscode.commands.registerCommand('onegayi.vsidian._test.addonPreferences', () => {
        const preferences = preferenceStore.read()
        return { user: preferences.user, workspace: preferences.workspace }
      }),
      // ---- #353 T04 设置服务与基础设置区（集成的宿主侧断言面） ----
      vscode.commands.registerCommand('onegayi.vsidian._test.addonSettingsState', () => page.settingsServiceSnapshot()),
      vscode.commands.registerCommand('onegayi.vsidian._test.addonSettingsGet', (args: { addonId: string }) => {
        const snapshot = settingsService.effectiveSnapshot(args.addonId)
        return { values: snapshot.values, sources: snapshot.sources, userValues: snapshot.userValues, workspaceValues: snapshot.workspaceValues }
      }),
      vscode.commands.registerCommand('onegayi.vsidian._test.addonSettingsUpdate', (args: { addonId: string; scope: 'user' | 'workspace'; values: Record<string, unknown> }) =>
        settingsService.update(args.addonId, args.scope, args.values)),
      vscode.commands.registerCommand('onegayi.vsidian._test.addonSettingsClearOverride', (args: { addonId: string; key: string }) =>
        settingsService.clearWorkspaceOverride(args.addonId, args.key)),
      vscode.commands.registerCommand('onegayi.vsidian._test.addonSettingsArea', (args?: { addonId?: string }) => {
        if (args?.addonId !== undefined) {
          return { open: runtime.openSettingsArea(args.addonId), settingsAreaOpen: runtime.settingsAreaAddonId() ?? null }
        }
        return { settingsAreaOpen: runtime.settingsAreaAddonId() ?? null }
      }),
      vscode.commands.registerCommand('onegayi.vsidian._test.addonSettingsCloseArea', () => {
        runtime.closeSettingsArea()
        return true
      }),
      vscode.commands.registerCommand('onegayi.vsidian._test.addonSetEnabledScope', (args: { addonId: string; scope: 'user' | 'workspace'; enabled: boolean }) => {
        const result = runtime.setEnabledScope(args.addonId, args.scope, args.enabled)
        return { result, state: getState() }
      }),
      vscode.commands.registerCommand('onegayi.vsidian._test.addonClearEnabledOverride', (args: { addonId: string }) => {
        const result = runtime.clearEnabledOverride(args.addonId)
        return { result, state: getState() }
      }),
      // #354 T05 故障手动重试（设置页 UI 的宿主侧等价入口——释放旧代次
      // 并重新唤醒；activation-failed 短路被手动意图越过）；#555 详情恢复
      // 意图先于释放记录（与 addons.retry 分支同款接线）
      vscode.commands.registerCommand('onegayi.vsidian._test.addonRetry', (args: { addonId: string }) => {
        runtime.preserveSettingsDetailForRetry(args.addonId)
        return coordinator.retry(args.addonId)
      }),
      // ---- T07（#356）行为状态（排序/开关）的宿主侧读写面：管理 UI 的
      // 等价入口（完整 UI 属 T08）；写入成功即推送全部活跃编辑器面板 ----
      vscode.commands.registerCommand('onegayi.vsidian._test.addonBehaviorState', () => {
        const snapshot = behaviorStateService.snapshot()
        return { order: [...snapshot.order], disabled: [...snapshot.disabled] }
      }),
      vscode.commands.registerCommand('onegayi.vsidian._test.addonBehaviorSetDisabled', (args: { keys: string[]; disabled: boolean }) =>
        behaviorStateService.setDisabled(args.keys, args.disabled)),
      vscode.commands.registerCommand('onegayi.vsidian._test.addonBehaviorSetOrder', (args: { order: string[] }) =>
        behaviorStateService.setOrder(args.order)),
      // T08（#357）行为注册目录快照（集成断言面：上报对账与停用回收）
      vscode.commands.registerCommand('onegayi.vsidian._test.addonBehaviorCatalog', () =>
        behaviorCatalog.catalog()),
      // #359 T10 组件命令目录与宿主命令观测（集成的断言面：目录快照 +
      //  事件留痕，clear=true 清空）
      vscode.commands.registerCommand('onegayi.vsidian._test.addonCommands', (args?: { clear?: boolean }) => {
        const snapshot = [...commandService.catalog()]
        const events = args?.clear ? addonPageEvents.splice(0) : []
        return { catalog: snapshot, ...(args?.clear ? { events } : {}) }
      }),
      // ---- #358 T09 渲染提供者（集成的宿主侧断言面；用户调整 UI 入口归
      //  后续设置页票据——机制面经钩子先行验证） ----
      vscode.commands.registerCommand('onegayi.vsidian._test.addonRendererTable', () =>
        rendererService.effectiveTable(rendererAvailability, themeContextOf())),
      vscode.commands.registerCommand('onegayi.vsidian._test.addonRendererPrefer', (args: { language: string; provider: string | null }) => {
        // #546 T07：主题关联提供者不接受 renderer 按语言首选（主题单选例外）
        const result = rendererService.setPreferred(args.language, args.provider, themeService.themedProviderIds())
        refreshRendererTable()
        return { result, table: rendererService.effectiveTable(rendererAvailability, themeContextOf()) }
      }),
      vscode.commands.registerCommand('onegayi.vsidian._test.addonRendererStore', () =>
        rendererService.snapshot(rendererAvailability).store),
      // ---- #541 T01 粘贴规则（集成的宿主侧断言面：有效快照版本与规则序） ----
      vscode.commands.registerCommand('onegayi.vsidian._test.addonPasteRulesSnapshot', () =>
        pasteRuleService.effectiveSnapshot()),
      // #546 T07 主题目录/生效快照（集成断言面：目录 + 首选解析 + 生效表）
      vscode.commands.registerCommand('onegayi.vsidian._test.addonThemes', () => ({
        ...buildThemesState(),
        selection: themeSelection(),
        table: rendererService.effectiveTable(rendererAvailability, themeContextOf()),
      })),
    )
  }

  context.subscriptions.push(channel)

  return {
    exports: exportsApi,
    page,
    editorBridge,
    exportConverters: runtime.exportConverters,
    start: () => coordinator.start(),
    onStateChanged: (listener) => coordinator.onStateChanged(listener),
    onRuntimeChanged: (listener) => {
      const off = runtime.onChanged(listener)
      // 订阅期与 wiring 同生命周期（extension.ts 均不退订——由 dispose 收口）
      return off
    },
    // #353 T04：设置变化（成功保存后）→ 设置页 addons.settingsState 常规推送
    onSettingsChanged: (listener) => settingsService.onChanged(() => listener()),
    dispose: () => {
      releaseResources()
      offRuntimeChanged()
      offCommandCatalogChanged()
      offBehaviorCatalogChanged()
      commandService.dispose()
      offRendererRuntimeChanged()
      offCallouts()
      offSettingsChangedForThemes()
      runtime.dispose()
      coordinator.dispose()
    },
  }
}
