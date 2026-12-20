// #351 T02 附加组件运行生命周期管理器（宿主侧纯逻辑，vscode 经端口注入）。
//
// 职责（票面 #351 / ADR-0012「运行与作用范围」）：
// - 两生命周期：setup（设置定义 + 自己的设置入口 + 设置通信）在注册代次
//   内常驻；enable（编辑器页面入口 + 运行通道 + 清理回调）按用户功能
//   开关装配。普通关闭释放运行贡献但保留设置能力；偏好独立持久
//  （用户默认 + 工作区覆盖读优先序；存储格式与 T04 对齐预留——本票钉住
//   持久行为：停用选择跨代次保留，重启后停用状态保持）。
// - 可归因注册（setup）/初始化（enable）/回调（通道 handler）异常 →
//   暂停该组件**全部**注册贡献（运行贡献释放、设置页代码撤下、setup
//   通道注销），保留设置定义、启用偏好与故障原因（状态可观察；完整
//   诊断形态归 T12）。页面侧故障（装载器 factory-error/faulted 上报）
//   同样触发暂停。T12（#361）补全：webview 运行期回调异常（行为/命令/
//   界面/渲染挂载）经装载器 addon.faulted 上报进 faultRecord；设置变化
//   监听器异常在宿主侧就地捕获升级；故障日志带阶段（fault/<stage>，
//   组件 + 阶段 + 行为或视图标识 + 原因——OutputChannel 单一通道）。
// - 通道只传 JSON：回执经结构化克隆防线（函数/DOM 引用拒绝并归因）；
//   未注册 topic 协议性拒绝（不算故障）；同名 topic 重复注册拒绝。
// - 装载意图（面板桥消费）：desiredEditorLoads / desiredSettingsLoad 输出
//   fsPath 层计划（URI 由 vscode 层按各面板铸造）；停用/故障/释放的
//   unload 意图携带最后装载代次。代次在「停用→再启用」时递增；面板
//   重载不递增（同代次幂等重发）。
import type {
  AddonChannelHandler,
  AddonDefinition,
  AddonEnableContext,
  AddonRegistrationHandle,
  AddonRegistryHooks,
  AddonSetupContext,
} from './addonRegistry'
import { resolveAddonPageEntry } from './addonPageRegistry'
import type { AddonSettingsService } from './addonSettingsService'
import type { AddonSettingsLocateTarget } from '../../shared/addonSettingsContextApi'
import { AddonStorageService } from './addonStorageService'
import type { AddonPasteRuleService } from './addonPasteRuleService'
import { AddonExportConverterService } from './addonExportConverters'
import { AddonCalloutService } from './addonCalloutService'
import type { AddonResourceSession } from './addonRuntimeResources'
import type { AddonToolSession } from './addonTools'
import type { AddonThemeRegisterOutcome } from '../../shared/addonThemes'

/** 登记成功的解析臂（settingsPages/editorPages 只收成功条目） */
type ResolvedPageEntry = import('./addonPageRegistry').AddonPageEntryResolution & { ok: true }
import type { AddonChannelOutcome, AddonPageDirective, AddonPageKind, AddonPageOutbound } from '../../shared/addonPage'

/** 启用偏好持久层（vscode 层实现：user 层 = globalState，workspace 层 =
 *  workspaceState；#353 T04 起显式暴露 hasWorkspace——read().workspace 为
 *  null 只代表「无层值」，不再兼作无工作区判据） */
export interface AddonPreferenceStore {
  /** 是否存在工作区（文件夹或多根工作区；空窗口为 false） */
  readonly hasWorkspace: boolean
  /** 两层显式偏好快照（workspace 为 null = 该层无值） */
  read(): { user: Record<string, boolean>; workspace: Record<string, boolean> | null }
  /** 覆写一层（值 undefined 表示移除该键——恢复默认） */
  write(scope: 'user' | 'workspace', values: Record<string, boolean | undefined>): void
}

export interface AddonRuntimePorts {
  tools?(addonId: string, fault: (error: unknown) => void, resources?: AddonResourceSession): AddonToolSession
  runtimeResources?(addonId: string, fault: (error: unknown) => void): AddonResourceSession
  apiVersion: string
  preferences: AddonPreferenceStore
  /** #353 T04 设置服务（定义注册/按批读写/变化事件——平台权威） */
  settings: AddonSettingsService
  /** #404 组件数据目录服务（隔离可写目录 + 文件监听） */
  storage: AddonStorageService
  /** #541 T01 粘贴规则服务（enable 生命周期登记；运行贡献释放时撤回） */
  pasteRules: AddonPasteRuleService
  /** #546 T07 主题目录登记面（enable 注册按组件转发宿主主题服务——
   *  runtime 注入 addonId；登记录校验在服务内，普通 API 拒绝不算故障） */
  themes: { register(addonId: string, declarations: readonly unknown[]): AddonThemeRegisterOutcome }
  /** 组件安装目录（fsPath；解析不到时页面入口登记拒绝——资源授权无锚） */
  installDirOf(addonId: string): string | undefined
  /** 归因日志（写 VSCode 输出通道：组件 ID + 阶段 + 原因） */
  log(stage: string, addonId: string, detail: string): void
}

/** 编辑器页装载计划（fsPath 层；面板桥按各 webview 的 asWebviewUri 铸造 manifest） */
export interface AddonEditorLoadPlan {
  addonId: string
  generation: number
  page: 'editor'
  entryFsPath: string
  cssFsPaths: readonly string[]
  resourceBaseFsPath: string | null
}

/** 设置页装载计划（同上；设置页面板单例） */
export interface AddonSettingsLoadPlan {
  addonId: string
  generation: number
  page: 'settings'
  entryFsPath: string
  cssFsPaths: readonly string[]
  resourceBaseFsPath: string | null
}

/** 运行状态观测（合并进 addons.state 的呈现载荷） */
export interface AddonRuntimeStatus {
  /** 用户偏好生效值（workspace 显式 > user 显式 > 默认启用） */
  enabled: boolean
  runState: 'idle' | 'enabled' | 'disabled' | 'faulted'
  /** 故障原因（可归因异常原文；基础可观察，完整诊断归 T12） */
  faultReason?: string
  /** 设置页入口当前可装载（fault 暂停时撤下） */
  hasSettingsPage: boolean
}

type RunState = AddonRuntimeStatus['runState']

interface RunContributions {
  editorPages: ResolvedPageEntry[]
  handlers: Map<string, AddonChannelHandler>
  disposeCallbacks: Array<() => void>
}

interface RuntimeRecord {
  tools?: AddonToolSession
  resources?: AddonResourceSession
  definition: AddonDefinition
  installDir: string | undefined
  settingsPages: ResolvedPageEntry[]
  collectedDefinitions: unknown[]
  setupHandlers: Map<string, AddonChannelHandler>
  run: RunContributions | null
  runState: RunState
  faultReason: string | undefined
  /** 最近一次 enable 分配的编辑器装载代次（0 = 从未装载） */
  editorGeneration: number
  /** 设置页装载代次（openSettingsPage 时分配） */
  settingsGeneration: number
}

const NOOP_HANDLE: AddonRegistrationHandle = { dispose: () => {} }

export class AddonRuntime {
  readonly callouts = new AddonCalloutService()
  private readonly records = new Map<string, RuntimeRecord>()
  readonly exportConverters = new AddonExportConverterService((addonId, phase, error) => {
    const record = this.records.get(addonId)
    if (record?.run) this.faultRecord(record, String(error), `export-converter/${phase}`)
  })
  /** 组件代次高水位（release 后保留）：重注册不回卷——代次在组件历史内
   *  单调，旧代次在途消息（fault/factory-error）不与新 record 撞号 */
  private readonly generationHighWater = new Map<string, { editor: number; settings: number }>()
  private readonly listeners = new Set<() => void>()
  /** 当前打开的组件设置页（单设置页面板） */
  private settingsOpenAddon: string | undefined
  /** #353 T04 基础设置区当前打开的组件（定义驱动的平台控件区） */
  private settingsAreaAddon: string | undefined
  /** #555 重试窗口期的详情恢复意图：手动重试先释放旧注册（release 清
   *  settingsAreaAddon），重新注册成功前记住「重试发起时详情在场」——
   *  重注册成功恢复（settingsState 推送回显详情，自绘页经 webview 渲染
   *  对账自动重开，见 docs/specs/addon-settings-detail.md §2 故障行）；
   *  显式关闭丢弃；重试失败保留（重试可再发起——再次成功仍恢复） */
  private pendingDetailRestore: string | undefined

  constructor(private readonly ports: AddonRuntimePorts) {}

  /** registry hooks（构造 AddonRegistry 时注入；异常在此捕获为故障） */
  registryHooks(): AddonRegistryHooks {
    return {
      onAccepted: (addonId, definition) => this.attachRegistration(addonId, definition),
      onReleased: (addonId) => this.releaseGeneration(addonId),
    }
  }

  // ---- 用户功能开关（普通关闭：释放运行贡献、保留设置能力） ----

  /** 写入启用偏好（user 层；T02 语义保持）并同步运行态 */
  setUserEnabled(addonId: string, enabled: boolean): void {
    this.setEnabledScope(addonId, 'user', enabled)
  }

  /**
   * #353 T04 分层开关写入（ADR Q21：功能开关同样支持两层作用范围）。
   * 返回 'no-workspace' = 无工作区时写 workspace 层被拒（其余路径写入
   * 并同步运行态）。
   */
  setEnabledScope(addonId: string, scope: 'user' | 'workspace', enabled: boolean): 'ok' | 'no-workspace' {
    if (scope === 'workspace' && !this.ports.preferences.hasWorkspace) {
      return 'no-workspace'
    }
    const current = this.ports.preferences.read()
    if (scope === 'workspace') {
      this.ports.preferences.write('workspace', { ...(current.workspace ?? {}), [addonId]: enabled })
    } else {
      this.ports.preferences.write('user', { ...current.user, [addonId]: enabled })
    }
    const record = this.records.get(addonId)
    if (record) {
      this.syncRunState(record)
    }
    this.notify()
    return 'ok'
  }

  /** #353 T04 清除工作区对功能开关的覆盖（恢复继承用户默认层） */
  clearEnabledOverride(addonId: string): 'ok' | 'no-workspace' {
    if (!this.ports.preferences.hasWorkspace) {
      return 'no-workspace'
    }
    this.ports.preferences.write('workspace', { [addonId]: undefined })
    const record = this.records.get(addonId)
    if (record) {
      this.syncRunState(record)
    }
    this.notify()
    return 'ok'
  }

  /** 生效启用判定：workspace 显式 > user 显式 > 默认启用（ADR 默认状态） */
  effectiveEnabled(addonId: string): boolean {
    const { user, workspace } = this.ports.preferences.read()
    if (workspace && addonId in workspace) return workspace[addonId]
    if (addonId in user) return user[addonId]
    return true
  }

  // ---- 装载意图（面板桥消费） ----

  /** 期望装载的编辑器页计划（每启用组件一个入口；面板 ready 与状态变化时拉取） */
  desiredEditorLoads(): readonly AddonEditorLoadPlan[] {
    const plans: AddonEditorLoadPlan[] = []
    for (const [addonId, record] of this.records) {
      if (record.runState !== 'enabled' || !record.run || record.editorGeneration === 0) continue
      for (const page of record.run.editorPages) {
        plans.push({
          addonId,
          generation: record.editorGeneration,
          page: 'editor',
          entryFsPath: page.entryFsPath,
          cssFsPaths: page.cssFsPaths,
          resourceBaseFsPath: page.resourceBaseFsPath,
        })
      }
    }
    return plans
  }

  /** 停用/故障/释放时的编辑器 unload 意图（携带最后装载代次；从未装载
   *  为 null）。观测/测试面：生产 unload 不消费此方法——由面板桥按
   *  record.pushed 与 desired 的对账驱动推送（addonWiring 的
   *  pushEditorDirectives）。高水位恢复后未再装载的 record 其代次非 0
   *  但不代表本 record 生命周期内装载过，据此下发会是空 unload */
  lastEditorUnloadDirective(addonId: string): AddonPageDirective | null {
    const record = this.records.get(addonId)
    if (!record || record.editorGeneration === 0) return null
    return { type: 'addon.unload', addonId, generation: record.editorGeneration }
  }

  /** 打开某组件自己的设置页（设置页面板装载其页面产物） */
  openSettingsPage(addonId: string): 'ok' | 'not-registered' | 'faulted' | 'no-settings-page' {
    const record = this.records.get(addonId)
    if (!record) return 'not-registered'
    if (record.runState === 'faulted') return 'faulted'
    if (record.settingsPages.length === 0) return 'no-settings-page'
    record.settingsGeneration++
    this.settingsOpenAddon = addonId
    this.notify()
    return 'ok'
  }

  /** 关闭当前组件设置页（分页切换/用户关闭；重复关闭无害） */
  closeSettingsPage(): void {
    if (this.settingsOpenAddon === undefined) return
    this.settingsOpenAddon = undefined
    this.notify()
  }

  // ---- #353 T04 基础设置区（平台定义驱动；停用与故障后保留） ----

  /**
   * #353 T04 打开某组件的基础设置区（双标签作用范围 + 平台基础控件 + 自定义页
   * 入口）。有设置定义或有设置页入口即可打开；故障暂停时定义仍在
   * （ADR Q23：已有定义时平台供基础控件供用户修正参数）——仅「无定义
   * 且无自定义页」或未注册拒绝。
   */
  openSettingsArea(addonId: string): 'ok' | 'not-registered' | 'no-definitions' {
    const record = this.records.get(addonId)
    if (!record) return 'not-registered'
    const hasDefinitions = this.ports.settings.hasDefinitions(addonId)
    if (!hasDefinitions && record.settingsPages.length === 0) return 'no-definitions'
    this.settingsAreaAddon = addonId
    this.notify()
    return 'ok'
  }

  /** 关闭基础设置区（重复关闭无害）。#555：显式关闭同时丢弃重试详情恢复
   *  意图（用户已表明不要这个详情——重试成功也不再自动打开） */
  closeSettingsArea(): void {
    this.pendingDetailRestore = undefined
    if (this.settingsAreaAddon === undefined) return
    this.settingsAreaAddon = undefined
    this.notify()
  }

  /** #555 手动重试发起（wiring 的 retry 入口在释放旧注册前调用）：详情
   *  打开指向该组件时记录恢复意图。重试失败（无重注册到达）意图保留
   *  ——用户再次发起重试成功后仍恢复；详情已撤（上次 release 已清空，
   *  settingsAreaAddon 不再指向该组件）时不覆盖既有意图 */
  preserveSettingsDetailForRetry(addonId: string): void {
    if (this.settingsAreaAddon === addonId) {
      this.pendingDetailRestore = addonId
    }
  }

  /** 基础设置区当前打开的组件 ID（无打开项为 undefined） */
  settingsAreaAddonId(): string | undefined {
    return this.settingsAreaAddon
  }

  /** 设置页面板销毁（retainContextWhenHidden 关闭——隐藏即释放）：终结装载意图 */
  settingsPanelGone(): void {
    this.closeSettingsPage()
  }

  /** 当前打开的组件设置页 ID（无打开项为 undefined；addons.state 呈现） */
  openSettingsAddonId(): string | undefined {
    return this.settingsOpenAddon
  }

  /** 仅设置页本代装载可操作 setup 资源；普通停用不影响，故障或切页即失效。 */
  settingsResources(addonId: string, generation: number): AddonResourceSession | undefined {
    const load = this.desiredSettingsLoad()
    if (load?.addonId === addonId && load.generation === generation) return this.records.get(addonId)?.resources
  }

  settingsTools(addonId: string, generation: number): AddonToolSession | undefined {
    const load = this.desiredSettingsLoad()
    if (load?.addonId === addonId && load.generation === generation) return this.records.get(addonId)?.tools
  }

  rendererTools(addonId: string): AddonToolSession | undefined {
    const record = this.records.get(addonId)
    if (record?.runState === 'enabled') return record.tools
  }

  /** 期望装载的设置页计划（无打开项为 null） */
  desiredSettingsLoad(): AddonSettingsLoadPlan | null {
    const addonId = this.settingsOpenAddon
    if (addonId === undefined) return null
    const record = this.records.get(addonId)
    if (!record || record.runState === 'faulted' || record.settingsPages.length === 0 || record.settingsGeneration === 0) {
      return null
    }
    const page = record.settingsPages[0]
    if (!page.ok) return null
    return {
      addonId,
      generation: record.settingsGeneration,
      page: 'settings',
      entryFsPath: page.entryFsPath,
      cssFsPaths: page.cssFsPaths,
      resourceBaseFsPath: page.resourceBaseFsPath,
    }
  }

  /** #543 T03 编辑器面代次校验：请求携带的代次是否仍是该组件编辑器页
   *  当前代次（未注册/换代/故障均 false——旧代次在途导航请求在宿主侧
   *  拒收，与 dispatchChannelRequest 的 from 校验同一硬边界） */
  isEditorGenerationCurrent(addonId: string, generation: number): boolean {
    const record = this.records.get(addonId)
    if (!record || record.runState !== 'enabled') {
      return false
    }
    return record.editorGeneration === generation
  }

  canNavigateSettings(addonId: string, generation: number, target: AddonSettingsLocateTarget): boolean {
    if (!this.isEditorGenerationCurrent(addonId, generation)) return false
    const entries = target.kind === 'def' ? this.ports.settings.definitionsOf(addonId) : this.ports.settings.groupsOf(addonId)
    return entries.some((entry) => entry.key === target.key)
  }

  // ---- webview 出站消息（面板桥转发） ----

  handleOutbound(message: AddonPageOutbound): void {
    // 代次硬边界：故障与工厂异常记账须消息代次与其**所属面**（编辑器/
    // 设置——消息自带 page）的当前代次一致。停用再启用换代后，在途旧
    // 代次消息到达时不得把无辜新代次打成 faulted（对齐装载器「迟到消息
    // 不接入新代次」的声明）。按面比对：跨面 OR 比对会让高水位恢复的
    // 幽灵计数器（重注册后设置面恢复旧值而设置页未开）重新撞号。
    const generationCurrentOnPage = (addonId: string, generation: number, page: AddonPageKind): boolean => {
      const record = this.records.get(addonId)
      if (!record) return false
      return page === 'editor' ? generation === record.editorGeneration : generation === record.settingsGeneration
    }
    if (message.type === 'addon.loaded' && !message.outcome.ok && message.outcome.reason === 'factory-error') {
      if (generationCurrentOnPage(message.addonId, message.generation, message.page)) {
        const record = this.records.get(message.addonId)!
        this.faultRecord(record, `页面工厂异常：${message.outcome.detail ?? 'unknown'}`, 'page-factory')
      }
      return
    }
    if (message.type === 'addon.faulted') {
      if (generationCurrentOnPage(message.addonId, message.generation, message.page)) {
        const record = this.records.get(message.addonId)!
        this.faultRecord(record, message.reason, 'page-reported')
      }
      return
    }
    // addon.loaded（成功/其余失败）与 addon.unloaded 的权威在装载器侧，
    // 宿主不重复记账（面板桥按 desired 幂等刷新）
  }

  // ---- 通道（页面 → 宿主 JSON 请求的路由） ----

  /** 路由通道请求：run scope 优先、setup scope 兜底（停用后仍服务设置页）。
   *  from 提供时（页面桥转发的 webview 请求）先校验代次：旧代次页面的
   *  在途请求不得在新 record 上执行 handler 副作用；宿主内部直调
   *  （设置页面板通道）不经页面消息，无代次可比，省略 from。 */
  async dispatchChannelRequest(
    addonId: string,
    topic: string,
    payload: unknown,
    from?: { generation: number; page: AddonPageKind },
  ): Promise<AddonChannelOutcome> {
    const record = this.records.get(addonId)
    if (!record || record.runState === 'faulted') {
      return { ok: false, reason: 'rejected' }
    }
    if (from !== undefined) {
      const current = from.page === 'editor' ? record.editorGeneration : record.settingsGeneration
      if (from.generation !== current) {
        return { ok: false, reason: 'rejected' }
      }
    }
    const run = record.run
    const runHandler = run?.handlers.get(topic)
    const handler = runHandler ?? record.setupHandlers.get(topic)
    if (!handler) {
      return { ok: false, reason: 'rejected' }
    }
    // 等待期间可能停用再启用（复用 record）或重注册。按命中的通道归属
    // 核对生命周期：setup 跨开关保留，run 必须仍是派发时的实例。
    const isCurrent = () => this.isLive(record, addonId) && (!runHandler || record.run === run)
    let result: unknown
    try {
      result = await handler(payload)
    } catch (err) {
      if (isCurrent()) {
        this.faultRecord(record, `通道回调异常（${topic}）：${String(err)}`, 'channel-callback')
      }
      return { ok: false, reason: 'rejected' }
    }
    if (!isCurrent()) {
      return { ok: false, reason: 'rejected' }
    }
    try {
      // JSON 防线：函数/DOM/内部控制器不可结构化克隆——拒绝回执并归因
      return { ok: true, result: structuredClone(result) }
    } catch {
      this.faultRecord(record, `通道回执不可序列化（${topic}）——通信只传 JSON 数据`, 'channel-serialization')
      return { ok: false, reason: 'rejected' }
    }
  }

  // ---- 观测 ----

  /** 运行状态（未注册为 undefined；合并进 addons.state 呈现） */
  runtimeStatus(addonId: string): AddonRuntimeStatus | undefined {
    const record = this.records.get(addonId)
    if (!record) return undefined
    return {
      enabled: this.effectiveEnabled(addonId),
      runState: record.runState,
      ...(record.faultReason !== undefined ? { faultReason: record.faultReason } : {}),
      hasSettingsPage: record.runState !== 'faulted' && record.settingsPages.length > 0,
    }
  }

  /** setup 收集的设置定义（故障后保留——平台基础控件呈现属 T04/T06） */
  collectedDefinitions(addonId: string): readonly unknown[] {
    return this.records.get(addonId)?.collectedDefinitions ?? []
  }

  /** 某组件已登记的设置页入口解析（设置页面板许可面预先授权用；未登记
   *  或故障暂停时为 null） */
  settingsPagePlanFor(addonId: string): { entryFsPath: string; cssFsPaths: readonly string[]; resourceBaseFsPath: string | null } | null {
    const record = this.records.get(addonId)
    if (!record || record.runState === 'faulted' || record.settingsPages.length === 0) return null
    const page = record.settingsPages[0]
    return { entryFsPath: page.entryFsPath, cssFsPaths: page.cssFsPaths, resourceBaseFsPath: page.resourceBaseFsPath }
  }

  /** 状态/装载意图变化订阅（面板桥与设置页桥刷新）；返回退订函数 */
  onChanged(listener: () => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /** 全量释放（扩展停用收尾） */
  dispose(): void {
    for (const addonId of [...this.records.keys()]) {
      this.releaseGeneration(addonId)
    }
    this.pendingDetailRestore = undefined
    this.listeners.clear()
  }

  // ---- 内部：注册装配与状态机 ----

  private attachRegistration(addonId: string, definition: AddonDefinition): void {
    const record: RuntimeRecord = {
      definition,
      installDir: this.ports.installDirOf(addonId),
      settingsPages: [],
      collectedDefinitions: [],
      setupHandlers: new Map(),
      run: null,
      runState: 'idle',
      faultReason: undefined,
      editorGeneration: this.generationHighWater.get(addonId)?.editor ?? 0,
      settingsGeneration: this.generationHighWater.get(addonId)?.settings ?? 0,
    }
    this.records.set(addonId, record)
    // #353 T04 新 setup 代次：定义集先清空（setup 内 registerDefinitions 重新
    // 收集；普通升级不重置存储值——服务侧仅替换定义表）
    this.ports.settings.clearDefinitions(addonId)
    try {
      record.resources = this.ports.runtimeResources?.(addonId, error => {
        if (this.isLive(record, addonId)) this.faultRecord(record, String(error), 'runtime-resources')
      })
      record.tools = this.ports.tools?.(addonId, error => {
        if (this.isLive(record, addonId)) this.faultRecord(record, String(error), 'tools')
      }, record.resources)
      definition.setup?.(this.buildSetupContext(addonId, record))
    } catch (err) {
      this.faultRecord(record, `setup 异常：${String(err)}`, 'setup')
      return
    }
    this.syncRunState(record)
    // #555 重试成功重新注册：消费详情恢复意图——重试发起时详情在场则恢复
    // 打开态（openSettingsArea 语义：有定义或有页才可打开；新注册形态变化
    // 为无设置能力时空壳详情不恢复）。故障中的恢复与正常路径一致（faulted
    // 期间定义保留——排障块与基础控件可承接，ADR Q23）
    if (this.pendingDetailRestore === addonId) {
      this.pendingDetailRestore = undefined
      const capable = this.ports.settings.hasDefinitions(addonId) || record.settingsPages.length > 0
      if (this.settingsAreaAddon === undefined && capable) {
        this.settingsAreaAddon = addonId
      }
    }
    this.notify()
  }

  private isLive(record: RuntimeRecord, addonId: string): boolean {
    return this.records.get(addonId) === record && record.runState !== 'faulted'
  }

  private buildSetupContext(addonId: string, record: RuntimeRecord): AddonSetupContext {
    const settings = this.ports.settings
    return {
      addonId,
      apiVersion: this.ports.apiVersion,
      tools: record.tools?.manager,
      runtimeResources: record.resources?.manager,
      storage: this.ports.storage.storageFor(addonId),
      settings: {
        registerPage: (entry) => {
          if (!this.isLive(record, addonId)) {
            this.ports.log('late-registration-rejected', addonId, 'settings-page')
            return NOOP_HANDLE
          }
          const resolved = this.resolveEntry(addonId, record, entry, 'settings.registerPage')
          if (!resolved.ok) return NOOP_HANDLE
          record.settingsPages.push(resolved)
          this.notify()
          return {
            dispose: () => {
              const index = record.settingsPages.indexOf(resolved)
              if (index >= 0) {
                record.settingsPages.splice(index, 1)
                this.notify()
              }
            },
          }
        },
        registerDefinitions: (defs, groups) => {
          if (!this.isLive(record, addonId)) {
            this.ports.log('late-registration-rejected', addonId, 'definitions')
            return NOOP_HANDLE
          }
          const stored = safeClone(defs)
          if (stored === CLONE_FAILED) {
            this.ports.log('definitions-rejected', addonId, 'definitions not serializable')
            return NOOP_HANDLE
          }
          // #472 组声明与定义同批可序列化防线（组元数据同样过克隆校验）
          let storedGroups: unknown[] | undefined
          if (groups !== undefined) {
            const clonedGroups = safeClone(groups)
            if (clonedGroups === CLONE_FAILED) {
              this.ports.log('definitions-rejected', addonId, 'groups not serializable')
              return NOOP_HANDLE
            }
            storedGroups = clonedGroups as unknown[]
          }
          // #353 T04：可序列化防线后进服务形状校验（非法整批拒绝并归因）
          const registered = settings.registerDefinitions(addonId, stored as unknown[], storedGroups)
          if (!registered.ok) {
            this.ports.log('definitions-rejected', addonId, registered.detail ?? registered.reason)
            return NOOP_HANDLE
          }
          record.collectedDefinitions.push(...(stored as unknown[]))
          this.notify()
          let released = false
          return {
            dispose: () => {
              if (released || this.records.get(addonId) !== record) return
              released = true
              settings.releaseDefinitions(addonId, stored as unknown[], storedGroups ?? [])
              record.collectedDefinitions = record.collectedDefinitions.filter((def) => !(stored as unknown[]).includes(def))
              this.notify()
            },
          }
        },
        // ---- #353 T04 读写与事件（技术方案 5.5；平台权威在服务） ----
        get: () => {
          const snapshot = settings.effectiveSnapshot(addonId)
          return { values: snapshot.values, sources: snapshot.sources, userValues: snapshot.userValues, workspaceValues: snapshot.workspaceValues }
        },
        getSource: (key) => settings.sourceOf(addonId, key),
        update: (scope, patch) => {
          if (!this.isLive(record, addonId)) {
            // 迟到调用（已释放/故障暂停的代次）：协议性拒绝，不算故障
            return Promise.resolve({ ok: false, reason: 'rejected' } as const)
          }
          return settings.update(addonId, scope, patch)
        },
        clearWorkspaceOverride: (key) => {
          if (!this.isLive(record, addonId)) {
            return Promise.resolve({ ok: false, reason: 'rejected' } as const)
          }
          return settings.clearWorkspaceOverride(addonId, key)
        },
        onChanged: (listener) => {
          const off = settings.onChanged((change) => {
            // 只投递本组件的变化；组件代码暂停/释放后停投（订阅随代次失效）
            if (change.addonId !== addonId || !this.isLive(record, addonId)) return
            try {
              listener({ scope: change.scope, keys: change.keys })
            } catch (err) {
              // T12（#361）：设置变化回调异常升级为全组件故障（可归因）；
              // 就地捕获保证设置服务通知循环不炸（其他监听者继续投递）
              this.faultRecord(record, `设置变化回调异常：${String(err)}`, 'settings-listener')
            }
          })
          return { dispose: off }
        },
      },
      channel: this.buildChannelRegistry(addonId, record, 'setup', record.setupHandlers),
    }
  }

  private buildChannelRegistry(
    addonId: string,
    record: RuntimeRecord,
    scope: 'setup' | 'run',
    table: Map<string, AddonChannelHandler>,
  ): { handle(topic: string, handler: AddonChannelHandler): AddonRegistrationHandle } {
    return {
      handle: (topic, handler) => {
        if (!this.isLive(record, addonId)) {
          this.ports.log('late-registration-rejected', addonId, `${scope}-channel:${topic}`)
          return NOOP_HANDLE
        }
        if (table.has(topic)) {
          // 同名 topic 重复注册：拒绝（普通 API 拒绝，不算故障；首个继续服务）
          this.ports.log('channel-duplicate-rejected', addonId, `${scope}:${topic}`)
          return NOOP_HANDLE
        }
        table.set(topic, handler)
        return {
          dispose: () => {
            if (table.get(topic) === handler) {
              table.delete(topic)
            }
          },
        }
      },
    }
  }

  private buildEnableContext(addonId: string, record: RuntimeRecord, run: RunContributions): AddonEnableContext {
    return {
      addonId,
      apiVersion: this.ports.apiVersion,
      runtimeResources: record.resources?.reader(() => this.isLive(record, addonId) && record.run === run, run.disposeCallbacks),
      storage: this.ports.storage.storageFor(addonId),
      pages: {
        registerEditor: (entry) => {
          if (!this.isLive(record, addonId) || record.run !== run) {
            this.ports.log('late-registration-rejected', addonId, 'editor-page')
            return NOOP_HANDLE
          }
          if (run.editorPages.length > 0) {
            // 每组件一个编辑器入口（一次装载一个工厂）；第二个拒绝
            this.ports.log('editor-page-duplicate-rejected', addonId, entry.entry)
            return NOOP_HANDLE
          }
          const resolved = this.resolveEntry(addonId, record, entry, 'pages.registerEditor')
          if (!resolved.ok) return NOOP_HANDLE
          run.editorPages.push(resolved)
          this.notify()
          return {
            dispose: () => {
              const index = run.editorPages.indexOf(resolved)
              if (index >= 0) {
                run.editorPages.splice(index, 1)
                this.notify()
              }
            },
          }
        },
      },
      channel: this.buildChannelRegistry(addonId, record, 'run', run.handlers),
      callouts: {
        register: (declaration) => {
          if (!this.isLive(record, addonId) || record.run !== run) return { ok: false, reason: 'released' }
          return this.callouts.register(addonId, declaration)
        },
      },
      // #541 T01 粘贴规则：enable 生命周期登记面（身份注入 + 代次守卫；
      // 运行贡献释放时整组件撤回——见 releaseRun）
      paste: {
        registerRules: (declarations) => {
          if (!this.isLive(record, addonId) || record.run !== run) {
            this.ports.log('late-registration-rejected', addonId, 'paste-rules')
            return { ok: false, reason: 'released' }
          }
          return this.ports.pasteRules.registerRules(addonId, declarations)
        },
      },
      exportConverters: {
        supportsPreflight: true,
        register: (declaration) => {
          if (!this.isLive(record, addonId) || record.run !== run) {
            this.ports.log('late-registration-rejected', addonId, 'export-converters')
            return NOOP_HANDLE
          }
          return this.exportConverters.registerAddonConverter(addonId, declaration)
        },
      },
      themes: {
        register: (declarations: readonly unknown[]): AddonThemeRegisterOutcome => {
          if (!this.isLive(record, addonId) || record.run !== run) {
            this.ports.log('late-registration-rejected', addonId, 'themes')
            return { ok: false, reason: 'invalid-theme', dispose: () => {} }
          }
          return this.ports.themes.register(addonId, declarations)
        },
      },
      onDispose: (callback) => {
        if (!this.isLive(record, addonId) || record.run !== run) {
          // 已终结代次的迟到登记：立即执行（重复释放无害，对齐页面侧语义）
          try {
            callback()
          } catch {
            // 清理回调异常不升级为新故障
          }
          return
        }
        run.disposeCallbacks.push(callback)
      },
    }
  }

  private resolveEntry(
    addonId: string,
    record: RuntimeRecord,
    entry: { entry: string; css?: readonly string[]; resources?: readonly string[] },
    stage: string,
  ): ResolvedPageEntry | { ok: false } {
    if (record.installDir === undefined) {
      this.ports.log('page-entry-rejected', addonId, `${stage}: 安装目录不可解析`)
      return { ok: false }
    }
    const resolved = resolveAddonPageEntry(record.installDir, entry)
    if (!resolved.ok) {
      this.ports.log('page-entry-rejected', addonId, `${stage}: ${resolved.reason} ${resolved.detail ?? ''}`)
      return { ok: false }
    }
    return resolved
  }

  /** 期望（偏好）与现状对齐：faulted 吸持（手动重试先 release 旧代次） */
  private syncRunState(record: RuntimeRecord): void {
    const addonId = this.entryOf(record)
    if (record.runState === 'faulted') return
    const want = this.effectiveEnabled(addonId) && typeof record.definition.enable === 'function'
    if (want && record.runState !== 'enabled') {
      this.enableAddon(addonId, record)
    } else if (!want && record.runState === 'enabled') {
      this.disableAddon(record)
    }
  }

  private enableAddon(addonId: string, record: RuntimeRecord): void {
    const run: RunContributions = { editorPages: [], handlers: new Map(), disposeCallbacks: [] }
    record.run = run
    record.runState = 'enabled'
    record.faultReason = undefined
    try {
      record.definition.enable?.(this.buildEnableContext(addonId, record, run))
    } catch (err) {
      // 半初始化回收：已收集贡献（含清理回调）释放后转故障
      this.releaseRun(record)
      this.faultRecord(record, `enable 异常：${String(err)}`, 'enable')
      return
    }
    if (run.editorPages.length > 0) {
      record.editorGeneration++
    }
    this.notify()
  }

  private disableAddon(record: RuntimeRecord): void {
    this.releaseRun(record)
    // #404 停用注销数据目录 watcher：组件代码不受平台约束（订阅后可能不
    // dispose），不注销则停用后回调仍被触发、重启用后新旧回调重复派发；
    // release 幂等，重订阅自动重建 watcher
    this.ports.storage.release(this.entryOf(record))
    record.runState = 'disabled'
    this.notify()
  }

  private faultRecord(record: RuntimeRecord, reason: string, stage = 'fault'): void {
    // 全部注册贡献暂停：运行贡献释放 + setup 通道注销 + 设置页装载撤下；
    // 保留设置定义、启用偏好与故障原因（状态可观察）。日志带阶段
    //（T12 诊断：fault/<stage>——组件 + 阶段 + 原因，OutputChannel 单一通道）
    this.releaseRun(record)
    record.tools?.dispose()
    record.resources?.dispose()
    record.setupHandlers.clear()
    // #404 故障同停用口径注销数据目录 watcher（见 disableAddon 注释）
    this.ports.storage.release(this.entryOf(record))
    record.runState = 'faulted'
    record.faultReason = reason
    if (this.settingsOpenAddon !== undefined && this.records.get(this.settingsOpenAddon) === record) {
      this.settingsOpenAddon = undefined
    }
    this.ports.log(`fault/${stage}`, this.entryOf(record), reason)
    this.notify()
  }

  private releaseRun(record: RuntimeRecord): void {
    const run = record.run
    if (!run) return
    record.run = null
    this.exportConverters.clearAddon(this.entryOf(record))
    this.callouts.releaseAddon(this.entryOf(record))
    // #541 T01 粘贴规则随运行贡献释放整组件撤回（停用/故障/代次结束与
    // enable 半初始化回收共用本收口；幂等——releaseAddon 对无规则组件无操作）
    this.ports.pasteRules.releaseAddon(this.entryOf(record))
    for (const callback of run.disposeCallbacks.splice(0)) {
      try {
        callback()
      } catch (err) {
        this.ports.log('dispose-callback-error', this.entryOf(record), String(err))
      }
    }
  }

  /** 代次终结（registry.release / 手动重试入口）：全部贡献释放，记录移除 */
  private releaseGeneration(addonId: string): void {
    const record = this.records.get(addonId)
    if (!record) return
    this.releaseRun(record)
    record.tools?.dispose()
    record.resources?.dispose()
    // #404 组件记录移除：注销数据目录 watcher（文件数据保留——卸载
    // 清理策略见 shared/addonStorage.ts 头注释）
    this.ports.storage.release(addonId)
    if (this.settingsOpenAddon === addonId) {
      this.settingsOpenAddon = undefined
    }
    // #353 T04 设置区随代次关闭（数据面由 addons.settingsState 推送对齐）
    if (this.settingsAreaAddon === addonId) {
      this.settingsAreaAddon = undefined
    }
    this.generationHighWater.set(addonId, { editor: record.editorGeneration, settings: record.settingsGeneration })
    this.records.delete(addonId)
    this.notify()
  }

  private entryOf(record: RuntimeRecord): string {
    for (const [addonId, candidate] of this.records) {
      if (candidate === record) return addonId
    }
    return '<released>'
  }

  private notify(): void {
    for (const listener of [...this.listeners]) {
      listener()
    }
  }
}

const CLONE_FAILED = Symbol('clone-failed')

/** 结构化克隆防线（设置定义入参同样只收 JSON 数据） */
function safeClone(value: unknown): unknown | typeof CLONE_FAILED {
  try {
    return structuredClone(value)
  } catch {
    return CLONE_FAILED
  }
}
