// Vsidian 独立设置页面板（#33）：createWebviewPanel 装配的宿主级 webview
// （非 custom editor——打开设置页不要求任何文档）。
//
// 装配照抄 custom editor 的成熟链路（textEditorProvider.buildWebviewHtml）：
// randomUUID nonce、四段 CSP、asWebviewUri 产物地址、资源根收紧到 out。
// 单例策略：已开着设置面板时再执行命令 reveal 已有面板而非叠加；
// retainContextWhenHidden 不开——隐藏即释放，重开时页面经 settings.get
// 重新拉取权威快照回显（与「重新打开后回显」验收天然对齐）。
//
// 持久化权威在宿主（SettingsService + globalState）：页面只回显与上送，
// 保存成功回 settings.changed、被拒回 settings.snapshot 恢复显示。
// #93 i18n：面板标题经 t() 取词（激活时已按生效语言装配宿主语言包）；
// HTML 生成点同步注入语言数据岛与 <html lang>（首帧文案即就绪）。
import * as vscode from 'vscode'
import { randomUUID } from 'node:crypto'
import { readFile, realpath, stat } from 'node:fs/promises'
import path from 'node:path'
import { ADDON_ICON_MAX_BYTES, isWebviewToHost, type StyleReferenceDataPayload } from '../shared/protocol'
import { isContainedRelative, isWithin } from './addons/addonPageRegistry'
import type { StyleContractCategory, StyleContractEntry } from '../shared/styleContract'
import type { StyleContractEntryOverride } from '../shared/styleContractEn'
import type { ObsidianVariableAlias } from '../shared/obsidianAlias'
import { t } from '../shared/i18n'
import { LOCALE_MESSAGES, type LocaleCode } from '../shared/locales'
import { buildLocaleIslandHtml } from '../shared/locales/island'
import { hostLocale } from './hostLocale'
import type { SettingsService } from './settingsService'
import { systemFontFamilies } from './systemFonts'
import type { PermissionWiring } from './permissionWiring'
import { APPEARANCE_EDITOR_THEME_KEY, APPEARANCE_THEME_KEY, type SettingsPayload } from '../shared/settings'
import { editorThemeHtmlAttr, normalizeEditorTheme, type EditorThemeId } from '../shared/editorThemes'
import type { KeybindingService } from './keybindingService'
import type { CssSnippetState } from '../shared/cssSnippets'
import type { IndexStateMessage } from './vaultIndexMaintenance'
import type { JiebaWiring } from './jiebaResourceWiring'
import type { EditorGuardWiring } from './editorGuardWiring'
import type { AddonPageWiring } from './addons/addonWiring'
import type { AddonSettingsToast } from '../shared/addonSettingsContextApi'
import { ADDON_API_VERSION } from '../shared/addonIdentity'

type AddonNavigation = { toast?: AddonSettingsToast; isCurrent: () => boolean }

/** #128 CSS 片段管理接线（extension.ts 注入）：设置页面板的片段消息处理
 *  与状态推送。目录选择对话框（chooseDirectory）经回调进宿主 vscode 层——
 *  本模块不直接弹窗，测试钩子模式由注入方短路 */
export interface SnippetPageWiring {
  getState(): CssSnippetState
  setDirectory(directory: string | null): Promise<unknown>
  setEnabled(name: string, enabled: boolean): Promise<unknown>
  /** #131 全局暂停/恢复（设置页按钮与宿主命令共用服务入口） */
  setPaused(paused: boolean): Promise<unknown>
  refresh(): Promise<unknown>
  /** 弹文件夹选择器并应用所选目录；返回所选路径（取消为 null） */
  chooseDirectory(): Promise<string | null>
  /** 在系统文件管理器中打开当前片段目录 */
  openDirectory(): void
}

/** #198 索引维护接线（extension.ts 注入）：设置页面板的索引维护消息处理
 *  与状态推送（排除模式/清理/重建/取消）。操作结果经 index.state 推送，
 *  不逐次应答 */
export interface IndexPageWiring {
  getState(): IndexStateMessage
  setPatterns(patterns: string[]): Promise<unknown>
  resetPatterns(): Promise<unknown>
  cleanup(): Promise<unknown>
  rebuild(): Promise<unknown>
  cancel(): void
}

/** 设置页面板 viewType（createWebviewPanel 无需清单声明，customEditors 才要求） */
export const SETTINGS_VIEW_TYPE = 'onegayi.vsidian.settings'

/** 面板标题：界面与标题栏明确归属 Vsidian（#93 起经语言包取词，随装配语言） */
export function settingsPageTitle(): string {
  return t('settings.pageTitle')
}

/** 设置页观测信息（测试钩子与集成断言用） */
export interface SettingsPageInfo {
  open: boolean
  /** webview 已装载并请求过快照（ready 握手完成） */
  ready: boolean
  title: string
  /** 会话内恢复：webview 最近上报的 UI 态（分页 + 主区滚动 + 可选的分页内
   *  输入态载荷）；undefined = 本会话尚无上报。面板关闭/隐藏重载后按它经
   *  focusSection{scroll, state} 恢复（state 透传不解释） */
  uiState?: { section: string; scrollTop: number; state?: unknown }
}

export interface SettingsPageHandle {
  /** 打开（或 reveal 已有面板） */
  open(): void
  close(): void
  isOpen(): boolean
  getInfo(): SettingsPageInfo
  /** 经正式处理入口注入设置页 webview → 宿主消息（测试钩子通道） */
  injectMessage(message: unknown): void
  /**
   * 语言切换通知（#96）：设置页自身面板同步换包（locale.changed 携完整
   * 新语言包）并更新面板标题（宿主侧 t() 已由调用方先换包，标题取词即时
   * 为新语言）。面板未开时为 no-op（下次 open 按新快照语言生成 HTML）
   */
  notifyLocaleChanged(lang: LocaleCode): void
  /** 其他入口的设置写入只刷新值，不作为本页保存的回执。 */
  notifySettingsChanged(values: SettingsPayload, source?: object): void
  /**
   * #128 CSS 片段状态推送：宿主片段状态变更后向已开设置页发 snippets.state
   * （面板未开时 no-op——重开经 snippets.get 重新拉取权威状态回显）
   */
  notifySnippetsChanged(): void
  /**
   * #198 索引维护：宿主维护状态变更后向已开设置页发 index.state
   * （面板未开时 no-op——重开经 index.get 重新拉取权威状态回显）
   */
  notifyIndexChanged(): void
  /**
   * #239 分词资源：宿主下载/删除状态变更后向已开设置页发 wordSegment.state
   * （面板未开时 no-op——重开经 wordSegment.get 重新拉取权威状态回显）
   */
  notifyWordSegmentChanged(): void
  /**
   * #323 默认编辑器守护：宿主生效判定可能变化后（associations 配置变更、
   * 手动改回）向已开设置页发 defaultEditor.state（面板未开时 no-op——重开
   * 经 defaultEditor.get 重新拉取权威状态回显）
   */
  notifyDefaultEditorChanged(): void
  /**
   * #350 T01 附加组件：协调器状态变化后向已开设置页发 addons.state
   * （面板未开时 no-op——重开经 addons.get 重新拉取权威状态回显）
   */
  notifyAddonsChanged(): void
  /**
   * #353 T04 基础设置区：设置区状态变化（成功保存/定义注册/开合）后向
   * 已开设置页发 addons.settingsState（面板未开时 no-op——重开经
   * addons.settingsGet 重新拉取）
   */
  notifyAddonSettingsChanged(): void
  /**
   * #132 样式参考：打开（或 reveal）设置页并定位到指定附加分页。
   * 面板未 ready 时在握手完成后补发（webview 装载是异步的）。
   * #231：entry 可选——分页内进一步定位的条目 id（外观分页按条目归属
   * 路由页内页签），缺省时消息不带该字段（向后兼容）
   */
  openWithSection(section: string, entry?: string, addon?: AddonNavigation): void
}

export function createSettingsPage(
  context: vscode.ExtensionContext,
  service: SettingsService,
  keybindings: KeybindingService,
  snippets?: SnippetPageWiring,
  /** #145 样式契约 JSON 导出（extension.ts 注入 runStyleReferenceExport；
   *  设置页按钮与命令面板命令共用同一入口，测试可短路） */
  styleRefExport?: () => void | Promise<void>,
  /** #198 索引维护接线（extension.ts 注入 createIndexMaintenance 产物） */
  index?: IndexPageWiring,
  /** #239 分词资源接线（extension.ts 注入 createJiebaWiring 产物）：
   *  设置页「中文分词」分页的状态拉取与下载/删除操作 */
  jieba?: JiebaWiring,
  /** #323 默认编辑器守护接线（extension.ts 注入 createEditorGuardWiring
   *  产物）：设置页常规页「默认编辑器」委托组的状态拉取与手动改回 */
  editorGuard?: EditorGuardWiring,
  /** #350 T01 附加组件接线（extension.ts 注入 createAddonWiring 产物）：
   *  设置页「附加组件」分页的状态拉取与 VSCode 管理入口 */
  addons?: AddonPageWiring,
  /** 设置页「样式参考」按需数据读取器（缺省从随包 media/style-reference/ 读取；
   *  测试可注入短路） */
  loadStyleRefData?: (includeEn: boolean) => Promise<StyleReferenceDataPayload | null>,
  permissions?: PermissionWiring,
): SettingsPageHandle {
  let panel: vscode.WebviewPanel | undefined
  let ready = false
  // 状态立即下发。仅装载或图标来源变化时再读图片；旧批次不能覆盖新列表。
  let iconBatch: { key: string } | undefined
  const postAddons = (reload: boolean) => {
    if (!panel || !addons) return
    const current = panel
    const state = addons.getState()
    void current.webview.postMessage(state)
    const sources = state.addons.flatMap(({ id }) => {
      const extension = vscode.extensions.getExtension(id)
      const icon = extension?.packageJSON?.icon
      if (!extension || typeof icon !== 'string' || !isContainedRelative(icon)) return []
      return [{ id, root: extension.extensionUri.fsPath, icon, version: extension.packageJSON.version }]
    })
    const key = JSON.stringify(sources)
    if (!reload && iconBatch?.key === key) return
    const batch = { key }
    iconBatch = batch
    void Promise.all(sources.map(readAddonIcon)).then(results => {
      if (panel !== current || batch !== iconBatch) return
      const icons = results.filter(icon => icon !== undefined)
      void current.webview.postMessage({ kind: 'addons.icons', icons })
    })
  }
  const postPermissions = () => {
    if (panel && ready && permissions) void panel.webview.postMessage({
      kind: 'permissions.state',
      host: permissions.host,
      records: permissions.listRows ? permissions.listRows() : permissions.service.list(),
    })
  }
  if (permissions) context.subscriptions.push({ dispose: permissions.service.onChange(() => {
    if (lastUiState?.section === 'permissions') postPermissions()
  }) })
  let cachedStyleRefBase: Omit<StyleReferenceDataPayload, 'enOverrides' | 'hasEnOverrides'> | undefined
  let cachedStyleRefEn: Readonly<Record<string, StyleContractEntryOverride>> | undefined

  const readStyleRefData = async (includeEn: boolean): Promise<StyleReferenceDataPayload | null> => {
    if (loadStyleRefData) {
      return loadStyleRefData(includeEn)
    }
    try {
      if (!cachedStyleRefBase) {
        const baseUri = vscode.Uri.joinPath(context.extensionUri, 'media', 'style-reference', 'style-reference.json')
        const raw = Buffer.from(await vscode.workspace.fs.readFile(baseUri)).toString('utf8')
        const doc = JSON.parse(raw) as {
          meta?: { vsidianVersion?: string }
          variableAliases?: readonly ObsidianVariableAlias[]
          categories?: readonly StyleContractCategory[]
          entries?: readonly StyleContractEntry[]
        }
        if (!doc.meta?.vsidianVersion || !Array.isArray(doc.variableAliases) || !Array.isArray(doc.categories) || !Array.isArray(doc.entries)) {
          return null
        }
        cachedStyleRefBase = {
          version: doc.meta.vsidianVersion,
          variableAliases: doc.variableAliases,
          categories: doc.categories,
          entries: doc.entries,
        }
      }
      if (includeEn && !cachedStyleRefEn) {
        const enUri = vscode.Uri.joinPath(context.extensionUri, 'media', 'style-reference', 'style-reference-en.json')
        const rawEn = Buffer.from(await vscode.workspace.fs.readFile(enUri)).toString('utf8')
        cachedStyleRefEn = JSON.parse(rawEn) as Readonly<Record<string, StyleContractEntryOverride>>
      }
      return {
        ...cachedStyleRefBase,
        enOverrides: includeEn && cachedStyleRefEn ? cachedStyleRefEn : {},
        hasEnOverrides: Boolean(includeEn && cachedStyleRefEn),
      }
    } catch {
      return null
    }
  }
  // #132：ready 前收到的分页定位请求（settings.get 应答后补发）；
  // #231：定位携带可选 entry（外观分页内页签/条目路由），挂起与补发同形态
  let pendingSection: { section: string; entry?: string; addon?: AddonNavigation } | undefined
  const postFocus = ({ section, entry, addon }: NonNullable<typeof pendingSection>): void => {
    if (addon && !addon.isCurrent()) return
    // 面板可能早于组件注册。只补宿主已核准的组件资源根，不接受页面传路径。
    if (addon && panel && addons) {
      const webview = panel.webview
      const roots = webview.options.localResourceRoots ?? []
      const known = new Set(roots.map((root) => root.toString()))
      const extra = addons.settingsResourceRoots().filter((root) => !known.has(root.toString()))
      if (extra.length) webview.options = { ...webview.options, localResourceRoots: [...roots, ...extra] }
    }
    void panel?.webview.postMessage({
      kind: 'settings.focusSection', section,
      ...(entry !== undefined ? { entry } : {}),
      ...(addon ? { addonToast: addon.toast ?? null } : {}),
    })
  }
  // 会话内恢复：webview 最近上报的 UI 态（settings.uiState）。存活于扩展
  // 宿主内存（会话级，非 workspaceState——跨会话不恢复）；面板关闭不清除，
  // 重开/隐藏重载的 settings.get 握手时按它补发恢复定位。state（PR #346）
  // 为分页内输入态透传载荷（宿主不解释内容，原样记忆与回放）
  let lastUiState: { section: string; scrollTop: number; state?: unknown } | undefined

  /** 设置页 webview 消息处理（onDidReceiveMessage 与测试注入共用入口） */
  const handleMessage = (message: unknown): void => {
    if (!isWebviewToHost(message)) {
      return
    }
    const current = panel
    switch (message.kind) {
      case 'keybindings.get':
        void current?.webview.postMessage({ kind: 'keybindings.snapshot', overrides: keybindings.getSnapshot() })
        return
      case 'keybindings.set':
      case 'keybindings.reset':
      case 'keybindings.resetAll': {
        const result = message.kind === 'keybindings.set'
          ? keybindings.set(message.id, message.bindings, message.replaceConflicts)
          : message.kind === 'keybindings.reset'
            ? keybindings.reset(message.id, message.replaceConflicts)
            : keybindings.resetAll()
        void result.then((saved) => {
          if (!current || panel !== current) return
          void current.webview.postMessage({
            kind: saved.ok ? 'keybindings.changed' : 'keybindings.snapshot',
            overrides: saved.ok ? saved.overrides : keybindings.getSnapshot(),
            requestId: message.requestId, ok: saved.ok,
            ...(!saved.ok ? { reason: saved.reason, conflicts: saved.conflicts } : {}),
          })
        })
        return
      }
      case 'settings.fonts.get': {
        if (!current) return
        if (vscode.env.remoteName || vscode.env.uiKind === vscode.UIKind.Web) {
          void current.webview.postMessage({ kind: 'settings.fonts', families: null })
          return
        }
        void systemFontFamilies().catch(() => []).then(families => {
          if (panel === current) void current.webview.postMessage({ kind: 'settings.fonts', families })
        })
        return
      }
      case 'settings.get':
        ready = true
        void current?.webview.postMessage({
          kind: 'settings.snapshot',
          values: service.getSnapshot(),
        })
        // #132 补发分页定位（openWithSection 先于 ready 到达时）
        if (pendingSection !== undefined) {
          const pending = pendingSection
          pendingSection = undefined
          postFocus(pending)
        } else if (lastUiState) {
          // 会话内恢复：无显式定位请求时按 webview 上报的记忆恢复分页、
          // 滚动与分页内输入态（面板关闭重开与隐藏重载共用 settings.get
          // 握手时机，每次握手都补发——同值幂等；显式 openWithSection
          // 优先于恢复）。state 透传不解释（webview 分页 restoreState 自查
          // 形态，不符整条忽略）
          void current?.webview.postMessage({
            kind: 'settings.focusSection',
            section: lastUiState.section,
            scroll: lastUiState.scrollTop,
            ...(lastUiState.state !== undefined ? { state: lastUiState.state } : {}),
          })
        }
        // #96 R1 ready 即校准（设置页路径）：settings.get 是设置页的 ready
        // 握手——应答链附带当前语言包（幂等补发，复用 locale.changed 消息，
        // 协议零新增）。面板隐藏重载后 HTML 数据岛装回 open() 时的旧语言，
        // 以此对齐当前生效语言；与编辑器面板 ready 补发同一模式
        {
          const locale = hostLocale(service.getSnapshot())
          void current?.webview.postMessage({
            kind: 'locale.changed',
            lang: locale,
            messages: LOCALE_MESSAGES[locale],
          })
        }
        return
      case 'snippets.get':
        // #128 片段管理状态拉取（设置页装载/重载时的 ready 回填）
        if (snippets) {
          ready = true
          const state = snippets.getState()
          void current?.webview.postMessage({ kind: 'snippets.state', directory: state.directory,
            readError: state.readError, paused: state.paused, version: state.version,
            entries: [...state.entries], rejections: state.rejections })
        }
        return
      case 'snippets.chooseDirectory':
        // 选择对话框 + 应用目录（wiring 内完成 setDirectory）；结果经
        // notifySnippetsChanged 的 snippets.state 推送，不逐次应答
        void snippets?.chooseDirectory()
        return
      case 'snippets.setDirectory':
        void snippets?.setDirectory(message.directory)
        return
      case 'snippets.setEnabled':
        void snippets?.setEnabled(message.name, message.enabled)
        return
      case 'snippets.setPaused':
        // #131 暂停/恢复：结果经 notifySnippetsChanged 推送（onChange 广播）
        void snippets?.setPaused(message.paused)
        return
      case 'snippets.refresh':
        void snippets?.refresh()
        return
      case 'snippets.openDirectory':
        snippets?.openDirectory()
        return
      case 'styleRef.export':
        // #145 契约 JSON 导出：结果以宿主通知回报，不逐次应答
        void styleRefExport?.()
        return
      case 'styleRef.get': {
        const includeEn = message.includeEn === true || hostLocale(service.getSnapshot()) === 'en'
        void readStyleRefData(includeEn).then((data) => {
          if (!current || panel !== current) return
          void current.webview.postMessage({ kind: 'styleRef.data', data })
        })
        return
      }
      case 'permissions.get':
        postPermissions()
        return
      case 'permissions.expand':
      case 'permissions.revoke': {
        if (!current || !ready || !permissions || lastUiState?.section !== 'permissions') return
        const ids = 'ids' in message ? message.ids : message.id
        const update = message.kind === 'permissions.revoke' ? permissions.service.revoke(ids)
          : permissions.service.expand(ids, message.scope, async (row, targets) =>
            await permissions.confirmExpansion(row, targets) && panel === current && ready && lastUiState?.section === 'permissions')
        void update.then(changed => {
          if (!changed && current === panel) postPermissions()
        }).catch(() => {
          void vscode.window.showErrorMessage(t('permissions.saveFailed'))
          if (current === panel) postPermissions()
        })
        return
      }
      case 'index.get':
        // #198 索引维护状态拉取（设置页装载/重载的 ready 回填）
        if (index) {
          ready = true
          void current?.webview.postMessage(index.getState())
        }
        return
      case 'wordSegment.get':
        // #239 分词资源状态拉取（设置页装载回填；结果经 notifyWordSegmentChanged
        // 同款推送——下载/删除完成后服务 onStateChanged 广播）
        if (jieba) {
          void current?.webview.postMessage({
            kind: 'wordSegment.state',
            ...jieba.stateFor(current.webview),
          })
        }
        return
      case 'wordSegment.download':
        // 结果经服务 onStateChanged → notifyWordSegmentChanged 推送
        //（#630 local 源档下同消息为「从本地安装」，行为由源档位决定）
        void jieba?.download()
        return
      case 'wordSegment.delete':
        void jieba?.remove()
        return
      case 'wordSegment.openDirectory':
        // #631 打开资源目录（revealFileInOS，无应答）
        jieba?.openInstallDirectory()
        return
      case 'wordSegment.loadResult':
        return // 编辑器面板链路（provider 消费），设置页不会发出
      case 'defaultEditor.get':
        // #323 守护状态拉取（设置页装载/重载的 ready 回填；结果经
        // notifyDefaultEditorChanged 同款推送——associations 变化与手动改回
        // 后服务 onStateChanged 广播）
        if (editorGuard) {
          ready = true
          void current?.webview.postMessage({
            kind: 'defaultEditor.state',
            ...editorGuard.stateFor(),
          })
        }
        return
      case 'defaultEditor.fix':
        // 手动「设为默认」：守护修复链路（合并写回 + 复查 + 失败降级引导）；
        // 结果经 defaultEditor.state 推送与宿主通知呈现，不逐次应答
        void editorGuard?.fixNow()
        return
      case 'addons.get':
        // #350 T01 附加组件状态拉取（设置页装载/重载的 ready 回填）
        if (addons) {
          ready = true
          postAddons(true)
        }
        return
      case 'addons.settingsGet':
        // #353 T04 基础设置区状态拉取（装载/重载的 ready 回填；权威现算）
        if (addons) {
          ready = true
          void current?.webview.postMessage(addons.getSettingsState())
        }
        return
      case 'addons.openSearch':
        // 市场搜索入口（关键词仅搜索辅助）；结果在 VSCode 扩展视图呈现
        addons?.openSearch()
        return
      case 'addons.openExtensionsView':
        // VSCode 扩展管理入口（安装/卸载/整扩展禁用由 VSCode 管理）
        addons?.openExtensionsView()
        return
      case 'addons.openExtension':
        // 打开某组件的 VSCode 扩展详情页
        addons?.openExtension(message.extensionId)
        return
      // ---- #351 T02：附加组件运行生命周期与页面装载 ----
      case 'addons.setEnabled':
        // 用户功能开关（#353 T04 起可选 scope——缺省 user 保持 T02 语义；
        // 两生命周期同步，结果经 addons.state / addons.settingsState 推送回显）
        if (current) {
          addons?.handleSettingsMessage(current.webview, message)
        }
        return
      case 'addons.settingsOpen':
      case 'addons.settingsClose':
      case 'addons.settingsUpdate':
      case 'addons.settingsClearOverride':
      case 'addons.clearEnabledOverride':
      case 'addons.openAddonPage':
      case 'addons.closeAddonPage':
      case 'addons.openLogs':
      case 'addons.retry':
      case 'addons.commandCatalogGet':
      case 'addonCallouts.select':
      case 'addons.diagramPreview':
      case 'addons.themesGet': // #546 T07 装载回填：接线应答 themesState；曾漏转发致主题候选永不出现（2026-10-20 修复）
      case 'addons.behaviorsSetDisabled':
      case 'addons.suggestionsGet':
      case 'addons.suggestionsUpdate':
      case 'addons.behaviorsSetOrder':
      case 'addons.behaviorsViewSet':
      case 'addonPage.ready':
      case 'addonPage.outbound':
      case 'addonSettings.resources':
      case 'addonSettings.tool':
        if (current) {
          addons?.handleSettingsMessage(current.webview, message)
        }
        return
      // ---- T08（#357）行为冲突管理载荷拉取（装载/重载的 ready 回填；权威
      // 现算——目录变化与写操作后由 wiring 主动推送） ----
      case 'addons.behaviorsGet':
        if (addons) {
          ready = true
          void current?.webview.postMessage(addons.getBehaviorsState())
        }
        return
      // ---- #474 行为管理视图状态拉取（页码 + 查询树的用户级持久；装载
      // 应答一次——webview 自持权威，宿主不主动推送）。addons 未就绪也回
      // 默认态（评审 F5：静默无应答会让 webview 的定位挂起条件永不满足） ----
      case 'addons.behaviorsViewGet':
        if (addons) {
          ready = true
          void current?.webview.postMessage(addons.getBehaviorsViewState())
        } else {
          ready = true
          void current?.webview.postMessage({ kind: 'addons.behaviorsView', view: null })
        }
        return
      case 'index.setPatterns':
        // 结果（含被拒项回显）经 notifyIndexChanged 的 index.state 推送
        void index?.setPatterns(message.patterns)
        return
      case 'index.resetPatterns':
        void index?.resetPatterns()
        return
      case 'index.cleanup':
        void index?.cleanup()
        return
      case 'index.rebuild':
        void index?.rebuild()
        return
      case 'index.cancel':
        index?.cancel()
        return
      case 'settings.uiState':
        // 会话内恢复上报：仅面板存活期间的上报才记忆（disposeSub 已清
        // panel，旧面板迟到上报天然拦住）；空 section（尚无激活分页）忽略。
        // state 载荷（PR #346）合并规则：消息带 state 即覆盖；同分页的
        // 无 state 上报（滚动路径省载荷）保留既有记忆；跨分页上报不带
        // state = 目标分页无输入态，记忆随之清除
        if (panel && message.section) {
          const prev = lastUiState?.section === message.section ? lastUiState : undefined
          lastUiState = {
            section: message.section,
            scrollTop: message.scrollTop,
            ...(message.state !== undefined ? { state: message.state }
              : prev?.state !== undefined ? { state: prev.state } : {}),
          }
        }
        return
      case 'settings.set': {
        void service.apply(message.values, current).then((result) => {
          // 回读到其他窗口的选择时也要同步已开文档；不经 settings.changed。
          if (!result.ok && APPEARANCE_THEME_KEY in message.values) addons?.refreshThemeSelection()
          // 持久化期间设置页可能已关闭或重新打开；旧面板的 webview getter
          // 在 dispose 后会抛错，旧保存结果也不应回信给新面板。
          if (!current || panel !== current) return
          // 成功：onChange 广播（provider 层接编辑器面板）之外，直接回发
          // 设置页自身 settings.changed 刷新回显；拒绝：以权威快照恢复显示
          const kind = result.ok ? 'settings.changed' : 'settings.snapshot'
          void current?.webview.postMessage({
            kind,
            values: result.ok ? result.values : service.getSnapshot(),
          })
        })
        return
      }
      case 'about.get': {
        const rawVersion = (context as { extension?: { packageJSON?: { version?: unknown } } }).extension?.packageJSON?.version
        const version = typeof rawVersion === 'string' ? rawVersion : ''
        void current?.webview.postMessage({
          kind: 'about.state',
          version,
          apiVersion: ADDON_API_VERSION,
        })
        return
      }
      case 'about.copySkillPrompt': {
        const prompt = LOCALE_MESSAGES[hostLocale(service.getSnapshot())]['about.agentSkillPrompt']
        const write = vscode.env?.clipboard?.writeText
        const task = typeof write === 'function'
          ? Promise.resolve(write(prompt)).then(() => true, () => false)
          : Promise.resolve(false)
        void task.then((ok) => {
          if (!current || panel !== current) return
          void current.webview.postMessage({ kind: 'about.copySkillPromptResult', ok })
        })
        return
      }
      default:
        return // 设置页不会发出其余消息，忽略
    }
  }

  const disposeSub = () => {
    panel = undefined
    ready = false
    pendingSection = undefined
  }

  const open = (): void => {
    if (panel) {
      panel.reveal()
      return
    }
    const created = vscode.window.createWebviewPanel(
      SETTINGS_VIEW_TYPE,
      settingsPageTitle(),
      vscode.ViewColumn.Active,
      {
        enableScripts: true,
        // C-7 同口径收紧：设置页只加载自身产物（out/webview/settings.js|css）；
        // #351 T02 增补可打开组件设置页的资源目录（入口/样式/资源子目录）
        localResourceRoots: [
          vscode.Uri.joinPath(context.extensionUri, 'out'),
          ...addons?.settingsResourceRoots() ?? [],
        ],
      },
    )
    panel = created
    const initialSnapshot = service.getSnapshot()
    let renderedEditorTheme = normalizeEditorTheme(initialSnapshot[APPEARANCE_EDITOR_THEME_KEY])
    created.webview.html = buildSettingsPageHtml(
      created.webview,
      context.extensionUri,
      hostLocale(initialSnapshot),
      renderedEditorTheme,
    )
    // #351 T02：设置页面板在场标记（装载器就绪消息经 handleSettingsMessage
    // 路由；指令推送由 wiring 的 runtime.onChanged 驱动）
    addons?.attachSettingsPanel(created.webview)
    const messageSub = created.webview.onDidReceiveMessage(handleMessage)
    // retainContextWhenHidden 不开：面板切后台 webview 即释放重载。隐藏即
    // 重置 ready——stale-ready 窗口（webview 已卸载、重载握手未到）内
    // openWithSection 的立即 postMessage 会落入已卸载的 webview 而丢失，
    // 改走 pendingSection 挂起、重载握手补发；重载完成经 settings.get 重新
    // 置位。重置同时让恢复补发不覆盖此期间的显式定位请求。
    // 若面板可见期间切换过内置编辑器主题，趁隐藏时同步刷新缓存 HTML，避免
    // 下次切回标签页重载时首帧闪旧主题。
    const viewStateSub = created.onDidChangeViewState((event) => {
      if (!event.webviewPanel.visible) {
        ready = false
        const snapshot = service.getSnapshot()
        const latestTheme = normalizeEditorTheme(snapshot[APPEARANCE_EDITOR_THEME_KEY])
        if (latestTheme !== renderedEditorTheme) {
          renderedEditorTheme = latestTheme
          created.webview.html = buildSettingsPageHtml(
            created.webview,
            context.extensionUri,
            hostLocale(snapshot),
            renderedEditorTheme,
          )
        }
      }
    })
    created.onDidDispose(() => {
      messageSub.dispose()
      viewStateSub.dispose()
      // 卸载组件页会同步广播状态；先摘除已销毁的面板，避免推送回旧 webview。
      disposeSub()
      addons?.settingsPanelDisposed()
    })
  }

  /**
   * 打开设置页并定位到指定附加分页；entry（#231 外观合并，可选）为分页内
   * 进一步定位的条目 id（外观分页按条目归属路由页内页签）。entry 缺省时
   * 消息不带该字段（#132 起的既有形态，向后兼容）
   */
  const openWithSection = (section: string, entry?: string, addon?: AddonNavigation): void => {
    open()
    const focus = { section, entry, addon }
    pendingSection = ready ? undefined : focus
    if (ready) postFocus(focus)
  }

  return {
    open,
    openWithSection,
    close: () => {
      panel?.dispose()
    },
    isOpen: () => panel !== undefined,
    // #96 title 优先读真实面板标题（面板开着时即用户在 VSCode 标签上看到
    // 的文字）；未开时按当前装配语言计算（与下次 open 的标题一致）；
    // uiState 供测试与诊断观测会话内恢复的记忆值
    getInfo: () => ({
      open: panel !== undefined,
      ready,
      title: panel?.title ?? settingsPageTitle(),
      ...(lastUiState ? { uiState: { ...lastUiState } } : {}),
    }),
    injectMessage: handleMessage,
    notifySettingsChanged: (values, source) => {
      if (panel && ready && panel !== source) {
        void panel.webview.postMessage({ kind: 'settings.changed', values, external: true })
      }
    },
    notifyLocaleChanged: (lang: LocaleCode) => {
      if (!panel) {
        return
      }
      void panel.webview.postMessage({
        kind: 'locale.changed',
        lang,
        messages: LOCALE_MESSAGES[lang],
      })
      panel.title = settingsPageTitle()
    },
    notifySnippetsChanged: () => {
      if (!panel || !snippets) {
        return
      }
      const state = snippets.getState()
      void panel.webview.postMessage({ kind: 'snippets.state', directory: state.directory,
        readError: state.readError, paused: state.paused, version: state.version,
        entries: [...state.entries], rejections: state.rejections })
    },
    notifyIndexChanged: () => {
      if (!panel || !index) {
        return
      }
      void panel.webview.postMessage(index.getState())
    },
    // #239 分词资源状态推送（服务 onStateChanged → extension.ts 接线）：
    // 面板未开时 no-op（重开经 wordSegment.get 重新拉取）
    notifyWordSegmentChanged: () => {
      if (!panel || !jieba) {
        return
      }
      void panel.webview.postMessage({
        kind: 'wordSegment.state',
        ...jieba.stateFor(panel.webview),
      })
    },
    // #323 默认编辑器守护状态推送（服务 onStateChanged → extension.ts 接线）：
    // 面板未开时 no-op（重开经 defaultEditor.get 重新拉取）
    notifyDefaultEditorChanged: () => {
      if (!panel || !editorGuard) {
        return
      }
      void panel.webview.postMessage({
        kind: 'defaultEditor.state',
        ...editorGuard.stateFor(),
      })
    },
    // #350 T01 附加组件状态推送（协调器 onStateChanged → extension.ts 接线）：
    // 面板未开时 no-op（重开经 addons.get 重新拉取）
    notifyAddonsChanged: () => postAddons(false),
    // #353 T04 基础设置区状态推送（设置变化/开合 → extension.ts 接线）
    notifyAddonSettingsChanged: () => {
      if (!panel || !addons) {
        return
      }
      void panel.webview.postMessage(addons.getSettingsState())
    },
  }
}

/** 仅从扩展安装目录读取清单声明的图片，不把第三方目录加入 webview 资源根。 */
async function readAddonIcon({ id, root, icon }: { id: string; root: string; icon: string }) {
  const format = path.extname(icon).slice(1).toLowerCase()
  const mime = format === 'svg' ? 'svg+xml' : format === 'jpg' ? 'jpeg' : format
  if (!['png', 'jpeg', 'webp', 'gif', 'avif', 'svg+xml'].includes(mime)) return
  try {
    const file = path.resolve(root, icon)
    if (!isWithin(root, file)) return
    const [base, target] = await Promise.all([realpath(root), realpath(file)])
    if (!isWithin(base, target)) return
    const info = await stat(target)
    if (!info.isFile() || info.size > ADDON_ICON_MAX_BYTES) return
    const bytes = await readFile(target)
    if (!bytes.length || bytes.length > ADDON_ICON_MAX_BYTES) return
    return { id, src: `data:image/${mime};base64,${bytes.toString('base64')}` }
  } catch {
    // 图标缺失或不可读时仍保留组件行，由页面显示占位。
    return undefined
  }
}

/** 设置页 HTML：CSP 四段与产物地址装配（照抄 buildWebviewHtml 模式）；
 *  #93 同步注入 <html lang> 与语言数据岛（首帧文案即就绪，零字典字节进
 *  settings.js——语言包只经数据岛进入 webview） */
function buildSettingsPageHtml(
  webview: vscode.Webview,
  extensionUri: vscode.Uri,
  locale: LocaleCode,
  editorTheme?: EditorThemeId,
): string {
  const nonce = randomUUID()
  const scriptUri = webview.asWebviewUri(
    vscode.Uri.joinPath(extensionUri, 'out', 'webview', 'settings.js'),
  )
  const styleUri = webview.asWebviewUri(
    vscode.Uri.joinPath(extensionUri, 'out', 'webview', 'settings.css'),
  )
  const csp = [
    `default-src 'none'`,
    // 组件清单图标为宿主读取的内嵌图片，不放行远程图源
    `img-src ${webview.cspSource} data:`,
    `script-src ${webview.cspSource} 'nonce-${nonce}'`,
    `style-src ${webview.cspSource}`,
  ].join('; ')
  const editorThemeAttr = editorThemeHtmlAttr(editorTheme)
  const preview = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'out', 'webview', 'editorThemePreview.js'))
  const mainStyle = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'out', 'webview', 'main.css'))
  const diagram = webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'out', 'webview', 'mermaid.js'))
  return `<!DOCTYPE html>
<html lang="${locale}"${editorThemeAttr}>
<head>
<meta charset="UTF-8">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<link href="${styleUri}" rel="stylesheet">
<title>${settingsPageTitle()}</title>
</head>
<body${editorThemeAttr}>
<div id="app" data-theme-preview="${preview}" data-theme-styles="${mainStyle}" data-diagram-preview="${diagram}"></div>
${buildLocaleIslandHtml(locale, LOCALE_MESSAGES[locale])}
<script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`
}
