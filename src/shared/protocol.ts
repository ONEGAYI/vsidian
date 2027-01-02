// 消息协议单一事实源：宿主（extension host）与 webview 两端共享的消息类型
// 与结构校验。两端不依赖 vscode / DOM，位置一律使用全文 UTF-16 code unit
// offset（与 TextDocument.contentChanges 的 rangeOffset/rangeLength 及
// CodeMirror 的文档定位同构）。
//
// 设计依据：探索笔记 02 §5（协议设计建议）、§6（陷阱清单）。

import type { SettingsPayload } from './settings'
import { isCommitPreviewReply, isScmRequest, isScmSnapshot, type CommitPreviewReply, type ScmSnapshot, type ScmRequest } from './sourceControl'
import type { ImageAccess } from './imageRefresh'
import { isPermissionExpansion, isPermissionRow, isPermissionSelection, type PermissionExpansion, type PermissionRow, type PermissionSelection } from './permissions'
import type { GitGutterLayer, GitGutterResult } from './gitGutterDiff'
import { isMinimapWidth, MINIMAP_SNAPSHOT_LIMIT } from './minimapPlan'
import { isFormatOperationId, type FormatOperationId } from './formatOperations'
import { isKeybindingOperationId, isUiOperationId, type KeybindingOverrides, type UiOperationId } from './keybindings'
import { sanitizeFindOptions, type FindOptions } from './findOptions'
import { isDiagnosticSnapshot, type DiagnosticSnapshot } from './testDiagnostics'
import { isRefContentKind, type LocalRefContentKind, type RefContentKind, type RefPdfNavSelector, type RefPlainNavSelector } from './refContent'
import type { DefaultEditorDisplayState, DefaultEditorDisplayStatus } from './editorGuard'
import type { AddonStatusEntry, AddonStatusKind } from './addonIdentity'
import { isEditOriginMeta, type EditOriginList, type EditOriginMeta } from './editOrigin'
import { isAddonLoaderStats, isAddonPageDirective, isAddonPageOutbound } from './addonPage'
import { isAddonSettingsLocateTarget, isAddonSettingsToast, type AddonSettingsLocateTarget, type AddonSettingsToast } from './addonSettingsContextApi'
import { isSettingsResourceCommand, isSettingsResourceSnapshot, type SettingsResourceCommand, type SettingsResourceSnapshot } from './addonSettingsResources'
import { isToolCommand, isToolReply, type ToolCommand, type ToolReply } from './addonTools'
import { isAddonBehaviorEnabledStateBroadcast, isAddonBehaviorInfo, parseAddonBehaviorStateStore } from './addonBehaviors'
import {
  isSuggestionCatalog, isSuggestionChange, isSuggestionPreferences,
  type SuggestionChange, type SuggestionDescriptor, type SuggestionPreferences,
} from './suggestionPreferences'
import { parseBehaviorQueryFilter, type BehaviorQueryFilter } from './behaviorFilterQuery'
import { isAddonRenderersRegisteredPayload, isAddonRenderersTablePayload } from './addonRenderers'
import { isRendererRequest, isRendererReply, type RendererRequest, type RendererReply } from './rendererReferences'
import { isAddonPasteRulesSnapshot } from './addonPasteRules'
import { isCalloutId, isCalloutRegistrySnapshot, type CalloutRegistrySnapshot } from './addonCallouts'
import { isAddonThemeEnvironmentPayload, isAddonThemesStatePayload } from './addonThemes'
import { isAddonSettingDefinition, isAddonSettingGroupDeclaration, isAddonSettingSearchEntry, isAddonSettingStoredValue } from './addonSettings'
import { ADDON_DEFAULT_BINDINGS_MAX } from './addonCommands'
import { isAddonDocNavLocate, isAddonDocNavResult, type AddonDocNavLocate, type AddonDocNavResult } from './addonNavApi'
import type { PdfExportOptions } from './pdfExportOptions'
import type { PdfBatchResultEntry } from './pdfExportBatch'
import { isEditorThemeId, isEditorThemeEntry, isEditorThemeStyle, type EditorThemeStyle, type EditorThemeEntry, type EditorThemeId } from './editorThemes'
import { isWebPreviewImageSrc } from './webLink'
import type { StyleContractCategory, StyleContractEntry } from './styleContract'
import type { StyleContractEntryOverride } from './styleContractEn'
import type { ObsidianVariableAlias } from './obsidianAlias'

/** 设置页「样式参考」按需读取载荷：宿主从随包的 style-reference.json（中文基准）
 *  与按需读取的 style-reference-en.json（英文覆盖）装配，避免 650 KB 文档数据
 *  静态打进 settings.js。 */
export interface StyleReferenceDataPayload {
  version: string
  variableAliases: readonly ObsidianVariableAlias[]
  categories: readonly StyleContractCategory[]
  entries: readonly StyleContractEntry[]
  enOverrides: Readonly<Record<string, StyleContractEntryOverride>>
  hasEnOverrides: boolean
}

/** 工具栏导出菜单的四个入口：与命令面板四个 PDF 命令一一对应（同一实现，
 *  不新增导出语义）。currentDocument/selection 需活动文档与有效选区，
 *  batch/merge 不依赖活动文档 */
export const PDF_EXPORT_ENTRY_MODES = ['currentDocument', 'selection', 'batch', 'merge'] as const
export type PdfExportEntryMode = (typeof PDF_EXPORT_ENTRY_MODES)[number]
export function isPdfExportEntryMode(value: unknown): value is PdfExportEntryMode {
  return typeof value === 'string' && (PDF_EXPORT_ENTRY_MODES as readonly string[]).includes(value)
}

/** 设置快照类型随协议消息透出（载荷单一事实源仍在 shared/settings） */
export type { SettingsPayload }
export type { FindOptions }

/** 一次变更：把全文 [offset, offset+length) 替换为 text（与 contentChanges 同构） */
export interface SerChange {
  offset: number
  length: number
  text: string
}

/** 粘贴阶段只为真实宿主历史提供归属和选区解释，不执行替代撤销。 */
export interface PasteSelection {
  ranges: { anchor: number; head: number }[]
  mainIndex: number
}
export interface PasteStage {
  group: string
  stage: 'text' | 'format' | 'single'
  hasTextStep: boolean
  before: PasteSelection
  after: PasteSelection
}
export type DocumentChangeReason = 'undo' | 'redo'
export interface PasteHistory extends PasteStage { sessionId: string }

/** 表格结构操作（#13）：宿主命令面板命令 → webview 在光标处执行（live 模式） */
export type TableEditOp =
  | 'insertRowAbove'
  | 'insertRowBelow'
  | 'deleteRow'
  | 'insertColumnLeft'
  | 'insertColumnRight'
  | 'deleteColumn'

export const WORKSPACE_FILE_ACTIONS = ['createFile', 'createFolder', 'exportMarkdown', 'rename', 'trash'] as const
export type WorkspaceFileAction = (typeof WORKSPACE_FILE_ACTIONS)[number]
export function isWorkspaceFileAction(value: unknown): value is WorkspaceFileAction {
  return WORKSPACE_FILE_ACTIONS.some(action => action === value)
}

export const WORKSPACE_FILES_DIMENSIONS = {
  width: { min: 200, max: 720, default: 280 },
  openedHeight: { min: 24, max: 480, default: null },
} as const
export type WorkspaceFilesDimension = keyof typeof WORKSPACE_FILES_DIMENSIONS
export interface WorkspaceFilesLayout {
  width: number
  /** 已打开列表的像素高度；null 表示按内容自动布局。 */
  openedHeight: number | null
}

function isWorkspaceFilesSize(dimension: WorkspaceFilesDimension, value: unknown): boolean {
  const { min, max } = WORKSPACE_FILES_DIMENSIONS[dimension]
  return (dimension === 'openedHeight' && value === null) ||
    (typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max)
}

export function isWorkspaceFilesLayout(value: unknown): value is WorkspaceFilesLayout {
  return isObject(value) && isWorkspaceFilesSize('width', value.width) && isWorkspaceFilesSize('openedHeight', value.openedHeight)
}

/** 左侧栏只回传本面板快照中的条目 ID；一切文件操作由宿主解析。 */
export type WorkspaceFilesRequest =
  | ScmRequest
  | { kind: 'workspaceFiles.toggle' }
  | { kind: 'workspaceFiles.fold'; section: 'opened' | 'workspace'; collapsed: boolean }
  | { kind: 'workspaceFiles.editorAction'; action: 'new' | 'save' | 'close'; id: string }
  | { kind: 'workspaceFiles.refresh' }
  | { kind: 'workspaceFiles.collapseAll' }
  | { kind: 'workspaceFiles.resize'; dimension: WorkspaceFilesDimension; value: number | null }
  | { kind: 'workspaceFiles.activate'; id: string; expanded?: boolean; mode?: 'preview' | 'keep' }
  | { kind: 'workspaceFiles.closeTab'; id: string }
  | { kind: 'workspaceFiles.move'; id: string; directoryId: string }
  | { kind: 'workspaceFiles.manage'; id: string }
  | { kind: 'workspaceFiles.action'; id: string; action: WorkspaceFileAction }
  | { kind: 'workspaceFiles.create'; entry: 'file' | 'folder' }

export const WORKSPACE_GIT_STATES = [
  'modified', 'added', 'deleted', 'renamed', 'stagedModified', 'stagedDeleted', 'untracked', 'ignored', 'conflict',
] as const
export type WorkspaceGitState = typeof WORKSPACE_GIT_STATES[number]

export interface WorkspaceFileTab {
  id: string
  name: string
  git?: WorkspaceGitState
  detail?: string
  current?: boolean
  isPreview?: boolean
  /** 缺省表示此行不是现有本地引用读取器可处理的文件身份（如未命名标签）。 */
  previewKind?: LocalRefContentKind
}

export interface WorkspaceFileEntry extends WorkspaceFileTab {
  kind: 'root' | 'folder' | 'file'
  level: number
  expanded?: boolean
  unreadable?: boolean
  actions: WorkspaceFileAction[]
  /** 同源的规范路径只供判断落点；文件取父目录，目录取自身。操作仍只接受快照 ID。 */
  move?: { scope: string; directory: string }
}

export interface WorkspaceFilesSnapshot {
  kind: 'workspaceFiles.snapshot'
  scm?: ScmSnapshot
  folded?: { opened: boolean; workspace: boolean }
  open: boolean
  loading: boolean
  canCreate: boolean
  revealCurrent?: boolean
  entries: WorkspaceFileEntry[]
  tabs: WorkspaceFileTab[]
}

/** 宿主 → webview 消息 */
const FM_TEST_CLICK_ACTIONS = [
  'edit-button', 'popover-close', 'fold-button', 'fold-hotspot', 'delete-button',
  'popover-save', 'popover-cancel', 'popover-reload', 'popover-confirm-save',
  'popover-confirm-discard', 'popover-confirm-cancel', 'popover-set-source',
] as const

/** 快照行号只对该会话的 LF 正文版本有效。同版本的暂存区刷新以 generation 仲裁。 */
export interface GitGutterUpdateMessage {
  kind: 'gitGutter.update'
  sessionId: string
  documentVersion: number
  generation: number
  lines: GitGutterResult
}

export type HostToWebview =
  | RendererReply
  | GitGutterUpdateMessage
  | { kind: 'paste.preferences.result'; reqId: number; ok: boolean }
  | WorkspaceFilesSnapshot
  | CommitPreviewReply
  | { kind: 'workspaceFiles.layout'; layout: WorkspaceFilesLayout }
  /** ready 后首发：全文 + 当前权威版本。fsPath（#577，可选）：当前文档的
   *  宿主权威 fsPath——webview 无法从 docUri 自行无歧义转换（盘符/UNC 的
   *  平台形态只有宿主知道），面板条目组装 directTarget（悬停预览直接目标）
   *  时取用；缺省（旧宿主/测试装配）时消费方安全降级不弹 */
  | { kind: 'init'; sessionId: string; docUri: string; fsPath?: string; viewMode?: 'live' | 'reading'; version: number; text: string }
  | { kind: 'panel.hibernate.probe'; probeId: number }
  | { kind: 'panel.hibernate.commit'; probeId: number }
  | { kind: 'panel.hibernate.cancel'; probeId: number }
  /** 编辑请求的结算。没有匹配在途事务的孤儿 ACK 会被忽略，不改变正文、同步基线版本或暂停态。
   *  匹配的失败 ACK（conflict = 无法安全应用，error = 写回失败）保留本地未确认输入并暂停。
   *  重载后已无本地输入时，由 init 装载权威全文，再由 session.suspended 恢复暂停。
   *  history-boundary 是业务拒绝：无其他未确认输入时按附带的权威全文回滚、不暂停；
   *  仍有叠加输入时保留现场并暂停。 */
  | { kind: 'edit.ack'; seq: number; ok: true; version: number }
  | { kind: 'edit.ack'; seq: number; ok: false; reason: 'conflict' | 'error'; version: number; text?: string
      /** T06（#355）来源提交的业务拒绝标记：origin 携带 joinPrevious 但宿主
       *  无法确认同目标前项（HistoryBoundaryUnavailable——空日志/仅外来
       *  写入/组顶被打断/映射失配）时随 conflict ack 附带；reason 保持
       *  既有枚举（旧 webview 忽略附加字段），webview 侧 applyEdits 凭据
       *  路由据此映射为 history-boundary 拒绝 */
      originRejection?: 'history-boundary' }
  /** 增量以变更前文档为基准；revealHistory 只发给本次撤销或重做所在的编辑实例。 */
  | { kind: 'doc.changed'; version: number; changes: SerChange[]; origin: 'external'; reason?: DocumentChangeReason; paste?: PasteHistory; revealHistory?: true }
  /** 全文重同步（应 sync.request 或宿主主动）：webview 以全文重置本地文档；
   *  对暂停中的面板兼作恢复信号（重置并解除暂停） */
  | { kind: 'doc.resync'; version: number; text: string }
  /** 面板处于暂停写回状态（webview 重载后由 init 后跟随下发，恢复暂停提示） */
  | { kind: 'session.suspended'; version: number; reason: 'conflict' | 'host-error' }
  // ---- P2-04（#281）目标编辑端口（宿主 → webview）：B 会话的虚拟面板
  // 推送经 refEdit.push 信封回来源面板，webview 按 portId 路由到嵌入实例
  // ——B 的 ack/dirty/资源结果不落到根面板或另一 occurrence。
  /** refEdit.bind 的结果：成功携带 portId（B 会话虚拟面板身份）、B 的
   *  规范 docUri（出站消息目标戳记——webview 无法从 fsPath 自行构造）、
   *  当前版本与 dirty；失败原因：source=未固定来源/occurrence 不符，
   *  open-failed=目标文档无法装载，not-markdown=非 Markdown 目标 */
  | {
      kind: 'refEdit.bound'
      reqId: number
      ok: true
      portId: string
      fsPath: string
      docUri: string
      version: number
      dirty: boolean
    }
  | { kind: 'refEdit.bound'; reqId: number; ok: false; reason: 'source' | 'open-failed' | 'not-markdown' }
  /** B 会话编辑通道事件（init / edit.ack / doc.changed / doc.resync /
   *  session.suspended）——B 的 DocumentSession 经虚拟面板 send 出站的
   *  全部形态；其他消息（locale/settings 等）不进本信封 */
  | { kind: 'refEdit.push'; portId: string; fsPath: string; message: RefEditHostEvent }
  /** 目标 B 的未保存状态推送（dirty 变化时，面板级广播——按 fsPath 命中
   *  该目标的全部嵌入实例；不携带 portId，多 occurrence 一致） */
  | { kind: 'refEdit.dirty'; fsPath: string; dirty: boolean }
  /** refEdit.save 的结果（保存失败保留现场，dirty 推送另行对齐） */
  | { kind: 'refEdit.save.result'; portId: string; fsPath: string; ok: boolean }
  /** P2-05（#282）refEdit.close.query 的应答：B 的最新权威状态（dirty /
   *  version / 根内相对路径）——模态呈现与确认基线的单一事实源（宿主回包
   *  而非 webview 缓存的 dirty 推送，规避推送时序下的旧值） */
  | {
      kind: 'refEdit.close.state'
      reqId: number
      fsPath: string
      dirty: boolean
      version: number
      relPath: string
    }
  /** P2-05（#282）refEdit.close.execute 的结果：closed = 关闭动作完成（B 已
   *  保存/回滚，webview 可收尾退出）；save-failed / discard-failed = 动作
   *  失败保留现场；stale = 确认基线已过期（B 在确认期间被修改或保存后又有
   *  新修改），须重新确认，不得用旧确认丢弃新修改 */
  | {
      kind: 'refEdit.close.result'
      reqId: number
      fsPath: string
      outcome: 'closed' | 'save-failed' | 'discard-failed' | 'stale'
    }
  /** P2-12（#289）「对比并解决」结果：ok = 原生对比页已打开（临时资源完整
   *  就绪并成功转交；webview 随即出站 sync.request 重同步解除暂停——旧
   *  未提交队列不重放）；!ok = 打开/资源失败，暂停现场与输入保留，可重试 */
  | { kind: 'refEdit.conflictCompare.result'; portId: string; fsPath: string; ok: boolean }
  /** P2-04 测试钩子：切换指定嵌入（inner + occurrence 序号）的内部模式
   *  （与用户点击头部模式按钮同一处理器链路）；宿主测试无法向 webview
   *  派发真实点击 */
  | { kind: 'embed.test.mode'; inner: string; mode: 'reading' | 'live'; occurrence?: number }
  /** P2-04 测试钩子：向指定嵌入的内部 Live 实例注入一笔输入事务（与真实
   *  键入同一事务管线 → refEdit.message 出站） */
  | { kind: 'embed.test.type'; inner: string; pos: number; text: string; occurrence?: number }
  /** P2-04 测试钩子：触发指定嵌入的目标保存（与头部保存入口同一出站） */
  | { kind: 'embed.test.save'; inner: string; occurrence?: number }
  /** P2-10 测试钩子：聚焦指定嵌入的内部 Live 编辑器（可选设置光标/选区
   *  ——真实 focus 语义；后续 format/table 等命令按焦点目标分派到 B） */
  | { kind: 'embed.test.focus'; inner: string; pos?: number; to?: number; occurrence?: number }
  /** P2-04 测试钩子：向指定嵌入实例转发撤销/重做（与真实键入 Mod-Z 同一
   *  请求管线——实例竞态守卫后经 refEdit.message 出站 history.request） */
  | { kind: 'embed.test.history'; inner: string; op: 'undo' | 'redo'; occurrence?: number }
  /** #381 T06 测试钩子：向嵌入实例的 contentDOM 走浏览器输入路径注入文本
   *  （execCommand insertText——与 table.test.domType 同构；驱动 symbol
   *  补全/候选触发的真实输入链）；宿主测试无法向 webview 派发真实键入 */
  | { kind: 'embed.test.domType'; inner: string; text: string; occurrence?: number }
  /** #381 T06 测试钩子：向嵌入实例派发 keydown（候选会话键走同一 keymap
   *  优先级链——enter/down/escape 等；与 table.test.key 同构的映射） */
  | { kind: 'embed.test.key'; inner: string; key: string; occurrence?: number }
  /** P2-11 测试钩子：向指定嵌入实例注入图片粘贴载荷（与真实 paste 拦截
   *  同一实例管线——实例 reqId 分配 + 在途登记 + refEdit.message 信封
   *  出站；宿主测试无法向 webview 派发真实剪贴板事件） */
  | {
      kind: 'embed.test.pasteImage'
      inner: string
      mime: string
      dataBase64: string
      fileNameHint?: string
      occurrence?: number
    }
  /** P2-04 测试钩子：以给定端口身份伪造一笔 edit.request 出站（宿主侧
   *  重复 seq 去重 / 释放后迟到写入拒收 / 不可安全写回暂停的目标文本
   *  断言载体；repeat 控制重复发送次数——同 seq 幂等） */
  | {
      kind: 'embed.test.portWrite'
      portId: string
      fsPath: string
      seq: number
      baseVersion: number
      offset: number
      length: number
      text: string
      repeat?: number
    }
  /** P2-05（#282）测试钩子：触发指定嵌入的显式关闭意图（与头部关闭按钮 /
   *  嵌入内 Esc / 删除拦截同一处理器链路；intent 三径同参数） */
  | {
      kind: 'embed.test.close'
      inner: string
      intent: 'close' | 'escape' | 'delete'
      occurrence?: number
    }
  /** P2-05（#282）测试钩子：点击关闭确认模态的按钮（真实 click 链路；
   *  宿主测试无法向 webview 派发真实点击） */
  | { kind: 'embed.test.dialogAction'; action: 'save' | 'discard' | 'cancel' }
  /** P2-05（#282）测试钩子：在主编辑器派发删除指定引用行的事务（真实
   *  事务管线——命中活跃引用区间的删除走拦截确认链路） */
  | { kind: 'embed.test.deleteRef'; inner: string; occurrence?: number }
  /** #321 测试钩子：在指定孙卡的直接父 B 编辑器派发删除其引用行的事务
   *  （真实事务管线——命中活跃孙卡区间的删除走 B 侧拦截确认链路） */
  | { kind: 'embed.test.deleteChildRef'; inner: string; occurrence?: number }
  /** P2-12（#289）测试钩子：触发指定嵌入的冲突三项动作（与选择条按钮 /
   *  键位操作同一处理器链路；reopen 为收起态的再展开入口） */
  | {
      kind: 'embed.test.conflictAction'
      inner: string
      action: 'compare' | 'discard' | 'cancel' | 'reopen'
      occurrence?: number
    }
  /** 请求 webview 回报视图诊断（文本与渲染行数，供测试与性能观测） */
  | { kind: 'view.state.request' }
  /** T03（#623）选区导出：请求面板当前选区（live 模式 CM6 多选区，LF 坐标；
   *  回报经 pdfExport.selection.report 以 requestId 对账——locateAndWait
   *  同模式的挂起意图 + 超时兜底）。只读观测：不写文档、不改选区 */
  | { kind: 'pdfExport.selection.request'; requestId: number }
  /** 测试钩子：把 live 编辑器选区设置为给定多区间（纯 selection 事务，
   *  无 changes——不产生编辑历史、不写回宿主）。集成测试驱动多选区
   *  导入路径用（宿主侧经 _test.postToPanel 注入） */
  | { kind: 'sync.test.setSelection'; ranges: Array<{ anchor: number; head: number }> }
  /** #272 测试钩子门控的观测开关；只记录传播身份，不改变调度。 */
  | { kind: 'diagnostics.test.set'; enabled: boolean }
  /** 性能探针（#5）：webview 测量输入延迟/长任务/滚动回收并回报 perf.report。
   *  探针编辑带 externalSync 注解，不产生写回（测量不污染宿主文档） */
  | { kind: 'perf.probe'; typingRounds: number; scrollRounds: number }
  /** #292 骨架屏专项测试：release
   *  解除宿主 HTML 嵌入的撤除冻结并立即撤除。状态观测走 getLastSkeletonReport
   *  轮询（adopt/hold/release 路径均主动回报，无需独立查询消息） */
  | { kind: '_test.skeleton.release' }
  /** 模式切换指令（#6）：live=实时预览，reading=阅读，toggle=翻转当前。
   *  模式是 webview 视图状态：不写 TextDocument、不入撤销栈。#38 起切换
   *  入口迁移宿主标题栏三态命令与命令面板命令（宿主推导显式目标后经
   *  此消息驱动）；'toggle' 保留兼容，新链路不再使用 */
  | { kind: 'view.mode.set'; mode: 'live' | 'reading' | 'toggle' }
  /** 定位请求（#6 起，为 #10 查找/跳转预留的宿主 → webview 入口）：
   *  把光标移动到源 offset 并滚动到可见（live）；reading 模式滚动到
   *  对应锚点块。纯视图操作：不写文档、不产生编辑历史。
   *  head（#318）：选区右端（LF 坐标），携带时 live 落位为
   *  区间选区 [offset, head)——外部搜索导航恢复匹配选区用；缺省单点，
   *  既有单点语义不变 */
  | { kind: 'view.locate'; offset: number; head?: number; locateId?: number }
  /** #543 T03 附加组件文档导航回执（addonDocNav.request 的应答；reqId 与
   *  请求配对，addonId+generation 供 webview 在途表拒收迟到/换代回包）。
   *  result 区分 opened 与 located——打开成功但锚点未命中/越界/未送达
   *  不谎称完整成功（形状守卫 isAddonDocNavResult） */
  | {
      kind: 'addonDocNav.result'
      reqId: number
      addonId: string
      generation: number
      result: AddonDocNavResult
    }
  /** 阅读视图性能探针（#7）：reading 模式下对阅读容器往返滚动并回报
   *  挂载/回收/解析次数。要求当前处于 reading 模式，否则回报失败态 */
  | { kind: 'reading.perf'; scrollRounds: number }
  /** 测试钩子（#7）：向包含 srcStart 的挂载块注入无网络图片并延迟改高，
   * 模拟图片加载后的布局变化（动态尺寸变化机制的验证载体） */
  | {
      kind: 'reading.test.image'
      srcStart: number
      initialHeightPx: number
      finalHeightPx: number
      delayMs: number
    }
  /** 测试钩子（#9）：按视图与序号点击真实任务 checkbox，驱动与用户点击
   *  完全相同的处理器链路（校验 → 出站 edit.request）。宿主测试无法向
   *  webview 派发真实鼠标事件，以此通道验证真实宿主内的勾选写回 */
  | { kind: 'task.test.click'; view: 'live' | 'reading'; index: number }
  /** 测试钩子（#81）：按序号点击卡片头部复制按钮（驱动与用户点击相同的
   *  处理器链路：effect → codeblock.copy 出站 → 宿主剪贴板写入） */
  | { kind: 'codecard.test.copy'; index: number }
  /** 测试钩子（#111）：按序号点击图形化代码块的 popup 按钮（驱动与用户
   *  点击相同的处理器链路：打开图表弹窗）。宿主测试无法向 webview 派发
   *  真实鼠标事件，以此通道验证真实宿主内的弹窗打开；action 存在时改为
   *  点击弹窗工具条按钮（export-svg/export-png 驱动导出链路的消息形态
   *  ——宿主测试钩子模式下短路真实另存为对话框；refresh 驱动弹窗原地
   *  重取源码刷新——#133 样式保持验证） */
  | {
      kind: 'graphic.test.popup'
      view: 'live' | 'reading'
      index: number
      visibleOnly?: boolean
      action?: 'export-svg' | 'export-png' | 'refresh' | 'close'
    }
  /** 测试钩子（#212）：按序号点击图片 popup 按钮（驱动与用户点击相同的
   *  处理器链路：打开图片弹窗）；action 存在时改为点击弹窗工具条按钮
   *  （export 驱动导出链路的消息形态——宿主测试钩子模式下短路真实另存
   *  为对话框；refresh 驱动弹窗按当前文档重定位重取；close 关闭）。
   *  action 路径不重开弹窗（单例重开会清空快照） */
  | {
      kind: 'image.test.popup'
      view: 'live' | 'reading'
      index: number
      action?: 'export' | 'refresh' | 'close'
    }
  /** 测试钩子（#82）：按序号点击卡片头部折叠 chevron（驱动与用户点击相同
   *  的处理器链路：effect → codeCardFoldField 视图态切换） */
  | { kind: 'codecard.test.fold'; index: number }
  | { kind: 'codecard.test.wrap'; index: number }
  /** #794 测试钩子：按绘制顺序点击真实的允许访问按钮。 */
  | { kind: 'image.test.access'; index: number; manage?: boolean }
  /** 权限变化只向编辑器发失效标记；完整路径和身份仅送设置页。 */
  | { kind: 'image.permissions'; revokedId?: number }
  | { kind: 'permissions.state'; host: string; records: PermissionRow[] }
  /** 设置页「关于」分页：版本与附加组件 API 版本快照 + 复制提示词回执 */
  | { kind: 'about.state'; version: string; apiVersion: string }
  | { kind: 'about.copySkillPromptResult'; ok: boolean }
  /** 图片解析结果（#10）：reqId 对应 image.request。ok 时 src 为可直接作
   *  img.src 的地址——工作区文件经 asWebviewUri 的 webview 资源 URI
   *  （本地与远程工作区同通道；#201 起拼 ?v=<代次> 缓存击穿参数）；失败
   *  附原因码供错误态与重试呈现（#201 新增 inaccessible：SSH 断连/权限
   *  错误等不可访问，不得冒充 not-found） */
  | { kind: 'image.result'; reqId: number; ok: true; src: string; access?: ImageAccess }
  | {
      kind: 'image.result'
      reqId: number
      ok: false
      access?: ImageAccess
      reason: 'blocked' | 'outside-workspace' | 'not-found' | 'read-error' | 'inaccessible'
      detail?: string
    }
  /** 图片失效通知（#201）：目标文件已观测变更（watcher 事件 / 索引
   *  onTargetChange / 周期核验 refresh 决策）——作废宿主解析缓存后广播到
   *  会话全部面板（多面板一致）。webview 对命中条目撤下旧图、作废重发
   *  image.request（新版本 URL）；旧 reqId 在途结果被代次守卫丢弃 */
  | { kind: 'image.invalidate'; srcs: string[] }
  /** #570（T05）HTML/CSS 资源 URL 解析结果：reqId 对应 htmlResource.request。
   *  独立消息种（不并入 image.result——webview 侧 reqId 路由空间按消息种
   *  隔离，杜绝与各 ImageResourceManager 自增 reqId 的误配对）。ok 时 url
   *  为可直接进属性/产物文本的 webview 资源 URI；失败附原因码（语义与
   *  image.result 对齐），调用侧保持原文不编造地址 */
  | { kind: 'htmlResource.result'; reqId: number; ok: true; url: string }
  | {
      kind: 'htmlResource.result'
      reqId: number
      ok: false
      reason: 'blocked' | 'outside-workspace' | 'not-found' | 'read-error' | 'inaccessible'
      detail?: string
    }
  /** 图片核验唤醒（#201）：窗口焦点回归/远程重连后由宿主广播，webview
   *  有活跃图源时立即触发一轮周期核验（及时核验，不等下一周期） */
  | { kind: 'image.wake' }
  /** 图片粘贴落盘结果（#161）：ok 时 markdown 为宿主计算好的完整插入文本
   *  （格式随 image.pasteLinkFormat：markdown 档为 ![stem](percent-encode
   *  相对路径)，与渲染端 normalizeImgSrc 的 decode 对偶；wikilink 档为
   *  ![[相对路径]]，路径原样、空格不转义，路径含双链不可表达字符时该次
   *  回退直链），webview 在光标处单事务插入（一笔撤销）；失败附原因码
   *  （invalid-location=子路径越界/绝对路径；write-failed=建目录或写盘
   *  失败；invalid=载荷校验失败），webview 不插入文本 */
  | { kind: 'image.paste.result'; reqId: number; ok: true; markdown: string }
  | {
      kind: 'image.paste.result'
      reqId: number
      ok: false
      reason: 'invalid-location' | 'write-failed' | 'invalid'
    }
  /** #208 刷新失效通知（refresh.request 的应答，reqId 配对）：webview 收到
   *  后全量失效图片条目并对活跃槽位重新解析（image.request 新 reqId，宿主
   *  缓存已清、新 URI 带 ?v=<generation> 代次戳）+ 重置 Mermaid 懒加载失败
   *  终态。generation 为自增后的资源代次（恒 ≥ 1，观测面——webview 的失效
   *  动作无条件执行，不依赖其值做判定） */
  | { kind: 'refresh.invalidated'; reqId: number; generation: number }
  /** 测试钩子（#161）：登记图片粘贴在途 reqId。集成测试经宿主注入
   *  image.paste（绕过 webview 的 paste 拦截，拦截侧的在途登记不会发生），
   *  以此补登记同 reqId，使结果回包能通过陈旧回包校验、走完插入往返
   *  （与真实粘贴同一在途表同一插入路径） */
  | { kind: 'image.test.pending'; reqId: number }
  /** 查找会话指令（#14；#236 起三开关/替换栏）：open 打开 webview 内浮动
   *  查找面板（可预置查询词，焦点进输入框；replace=true 同时展开替换栏
   *  ——仅 Live；阅读模式整体禁用替换（2026-10）：带 replace 指令不打开
   *  面板静默忽略，替换是 Live 编辑能力；replacement 随
   *  replace 预置替换词——与预置查询词同语义，宿主命令与测试注入共用）；
   *  close 关闭并归还焦点；step 循环定位上一/下一匹配。open/step/close
   *  为纯只读视图操作：不写文档、不产生编辑历史。replace（#236）执行
   *  替换——next 替换当前匹配并移到下一处、all 全部替换，经 webview 的
   *  CM6 事务走标准出站链路（一笔 edit.request = 宿主撤销一次），仅
   *  live 模式执行 */
  | { kind: 'view.find.open'; query?: string; replace?: boolean; replacement?: string }
  | { kind: 'view.find.close' }
  | { kind: 'view.find.step'; direction: 'next' | 'prev' }
  | { kind: 'view.find.replace'; op: 'next' | 'all' }
  /** 表格结构操作（#13）：在面板光标处执行增删行列（仅 live 模式；阅读
   *  模式只读忽略）。变更经 webview 的 CM6 事务走标准出站链路
   *  （edit.request 一笔 = 宿主撤销一次） */
  | { kind: 'table.command'; op: TableEditOp }
  /** 在当前光标/选区建立两列两内容行的空表格，仍走 CM6 文本事务。 */
  | { kind: 'table.create' }
  /** 格式命令在 Live 光标/选区处执行，单个 CM6 事务经宿主写回。 */
  | { kind: 'format.command'; op: FormatOperationId }
  /** #162 复制块链接命令（快捷键/命令面板入口）：面板在 Live 光标所在块
   *  执行与右键菜单同款的复制（标题行=复制标题链接；无块 id 先自动补写
   *  ——一笔标准编辑事务，可撤销）。阅读模式只读忽略 */
  | { kind: 'blockLink.copy' }
  | { kind: 'ui.command'; op: UiOperationId }
  /** 测试钩子（#13）：向真实编辑器派发 Tab/Shift+Tab keydown（与用户按键
   *  同一 keymap 链路；纯选区导航，零写回）。宿主测试无法向 webview 派发
   *  真实键盘事件，以此通道验证导航装配。#378 T03 起另接受任意**单字符**
   *  key（'#'／'^'／'|' 等字符键，驱动候选会话转阶段按键） */
  | { kind: 'table.test.key'; key: 'tab' | 'shift-tab' | 'select-all' | 'backspace' | 'delete' | 'enter' | 'down' | 'up' | 'escape' | (string & {}) }
  /** 测试钩子：在同一 webview 任务中核对新鲜文件候选并派发一次 Enter 或 #。 */
  | { kind: 'wikilink.test.confirmFile'; name: string; deadline: number; key?: 'Enter' | '#'; embedInner?: string }
  /** 测试钩子：模拟 Live 纯光标移动和纯滚动；空载荷仅启用绘制探针。 */
  | { kind: 'viewport.test.position'; cursorLine?: number; scrollNearLine?: number; scrollBiasPx?: number }
  /** 测试钩子（#42）：在真实 webview 网格单元格派发鼠标点击及当前位置输入。 */
  | { kind: 'table.test.cellClick'; rowIndex: number; columnIndex: number; point?: 'edge' | 'middle' | 'right-edge' }
  | { kind: 'table.test.crossSelect'; anchor: number; head: number }
  /** 测试钩子：在阅读正文的首张表格拖选左上 2×2 格区。 */
  | { kind: 'table.test.readingDrag' }
  | { kind: 'table.test.type'; text: string }
  | { kind: 'table.test.domType'; text: string }
  /** 测试钩子（#148）：直调撤销/重做转发入口 requestHistory（keymap 绑定
   *  由单元测试钉住）。不派发 keydown——真宿主内 webview 会把按键事件
   *  转发给宿主键绑定服务，合成 Ctrl+Z 会额外触发一次全局 undo，与转发
   *  意图叠加成双撤销 */
  | { kind: 'table.test.history'; op: 'undo' | 'redo' }
  /** 测试钩子（#148）：派发合成 IME 组合序列（compositionstart → 组合事务
   *  → compositionend），组合净输入经 deferredLocal 暂缓出站——驱动真实
   *  webview 的组合竞态窗口（宿主测试无法驱动真实 IME） */
  | { kind: 'table.test.compose'; from: number; text: string }
  /** 测试钩子（#43）：点击真实行/列抓手，验证选中态实际绘制。 */
  | { kind: 'table.test.select'; axis: 'row' | 'column'; index: number }
  /** 测试钩子（#43）：真实 webview DOM 的点阵抓手拖动事件。 */
  | { kind: 'table.test.drag'; sourceIndex: number; targetSlot: number }
  /** 测试钩子（#53）：点击主编辑区顶栏的侧栏切换按钮，驱动与用户点击同一
   *  处理器（纯视图状态翻转，零写回）。宿主测试无法向 webview 派发真实鼠标
   *  事件，以此通道验证真实宿主内的布局切换与绘制 */
  | { kind: 'sidebar.test.click' }
  /** 测试钩子：向真实拖宽句柄派发 pointer 事件序列（pointerdown → 超阈值
   *  move 进入拖拽态 → 左移 delta px 的 move → pointerup 落定），驱动与
   *  用户拖拽同一处理器链。delta 为水平位移（正=向左=增宽，负=向右=收窄，
   *  均受钳制）。宿主测试无法向 webview 派发真实鼠标事件，以此通道验证
   *  真实宿主内的拖宽链路 */
  | { kind: 'sidebar.test.resize'; delta: number }
  /** #89 测试钩子：点击真实快速操作控件，走用户同一路径。 */
  | { kind: 'quick.test.click'; action: 'toggle' | 'heading' | 'bold' | 'heading1' | 'headingNone' }
  /** 测试钩子（#54）：点击侧栏顶栏的大纲按钮，驱动与用户点击同一处理器
   *  （纯视图状态翻转，零写回）。与 sidebar.test.click 同通道形态 */
  | { kind: 'outline.test.click' }
  /** 测试钩子（#66）：点击第 index 个真实大纲条目，驱动与用户点击同一
   *  委托处理器（纯视图跳转：live 落光标居中 / reading 滚动到块，零写回） */
  | { kind: 'outline.test.itemClick'; index: number }
  /** 测试钩子（#67）：点击第 level 档（0–5）的真实滑块圆点，驱动与用户
   *  点击同一处理器（档位整体替换展开集，纯视图状态零写回） */
  | { kind: 'outline.test.expandClick'; level: number }
  /** 测试钩子（#67）：点击第 index 个真实条目的折叠箭头，驱动与用户点击
   *  同一委托处理器（单条折叠/展开，不触发跳转） */
  | { kind: 'outline.test.chevronClick'; index: number }
  /** 测试钩子（#68）：向真实搜索输入框设值并派发 input 事件，驱动与用户
   *  输入同一处理器（搜索过滤与片段高亮即时重算，纯视图零写回） */
  | { kind: 'outline.test.searchInput'; text: string }
  /** 测试钩子（#68）：点击工具条真实按钮（跳转到末尾 / 重置），驱动与
   *  用户点击同一处理器（纯视图滚动 / 三合一重置，零写回） */
  | { kind: 'outline.test.toolbarClick'; action: 'jump-bottom' | 'reset' }
  /** 测试钩子（#69）：对第 index 个真实条目派发 contextmenu（与用户右键
   *  同一面板委托处理器，弹出右键菜单）；宿主测试无法向 webview 派发真实
   *  鼠标事件，以此通道验证真实宿主内的菜单装配 */
  | { kind: 'outline.test.contextMenu'; index: number }
  /** 测试钩子（#69）：点击菜单中 command 对应的真实按钮（与用户点击同一
   *  处理器；command 取 outlineMenu 的 OutlineMenuCommand） */
  | { kind: 'outline.test.menuClick'; command: string }
  /** 测试钩子（#69）：关闭当前右键菜单（等价 Esc/外点关闭路径） */
  | { kind: 'outline.test.menuClose' }
  /** 测试钩子（#14/#236）：点击查找面板三开关（Aa/ab/.*）中 key 对应的
   *  真实按钮，驱动与用户点击同一处理器（本地翻转 + 重算 + findOptions.set
   *  上送宿主持久化，snapshot 广播回流）；宿主测试无法向 webview 派发真实
   *  鼠标事件，以此通道驱动真实宿主内的选项链路 */
  | { kind: 'find.test.toggle'; key: 'matchCase' | 'wholeWord' | 'regexp' }
  /** 剪贴板读结果（#183）：ok 时 text 为 LF 归一后的剪贴板文本；失败附
   *  原因码（read-failed = 环境读失败）。陈旧回包由 webview 按 reqId
   *  丢弃（在途表先例见 image.paste） */
  | { kind: 'clipboard.read.result'; reqId: number; ok: true; text: string }
  | { kind: 'clipboard.read.result'; reqId: number; ok: false; reason: 'read-failed' }
  /** 测试钩子（#183 统一右键菜单）：在正文 doc 偏移 pos 处打开统一右键
   *  菜单（与用户右键同一命中判定与装配链路——posAtCoords 的替代注入点；
   *  frontmatter 头区等不接管位同样不开菜单；空行与表格/围栏/图形块均
   *  接管）。宿主测试无法向 webview 派发真实鼠标事件，以此通道验证真实
   *  宿主内的菜单装配 */
  | { kind: 'contextMenu.test.contextMenu'; pos: number }
  | { kind: 'workspaceFiles.test.contextMenu'; id: string }
  | { kind: 'workspaceFiles.test.scm'; action: 'stage' | 'unstage' | 'draft' | 'commit' | 'publish' | 'pull' | 'pickRepo' | 'pickBranch' | 'preview' | 'details'; repo: string }
  | { kind: 'workspaceFiles.test.scm'; action: 'diff'; repo: string; name: string; beside: boolean }
  | { kind: 'region.test.focus'; control: 'scrollbar' | 'treeAction' | 'readingScrollbar' | 'imagePopup' }
  | { kind: 'workspaceFiles.test.tab'; id: string; action: 'activate' | 'close' }
  /** 测试钩子（#183）：点击菜单中 command 对应的真实按钮（与用户点击同一
   *  处理器；command 取菜单项描述符的 command——含运行期注册项，通道为
   *  非空字符串校验） */
  | { kind: 'contextMenu.test.menuClick'; command: string }
  /** 测试钩子（#183）：关闭当前统一右键菜单（等价 Esc/外点关闭路径） */
  | { kind: 'contextMenu.test.menuClose' }
  /** 测试钩子（#360 T11）：点击工具栏中 buttonId（data-addon-button 命名
   *  空间 ID）对应的组件真实按钮（与用户点击同一处理器；宿主测试无法向
   *  webview 派发真实鼠标事件，以此通道验证真实宿主内的按钮执行链） */
  | { kind: 'addonUi.test.buttonClick'; buttonId: string }
  /** 测试钩子（#360 T11）：点击面板 chrome 的关闭按钮（panelId 为
   *  data-addon-panel 命名空间 ID；与用户点击同一处理器——平台回收路径） */
  | { kind: 'addonUi.test.panelClose'; panelId: string }
  /** 测试钩子（#69）：向重命名输入框注入文本并以 Enter/Esc 收尾（真实
   *  keydown 链路；须先经 menuClick command='rename' 进入重命名态） */
  | { kind: 'outline.test.renameKey'; text: string; key: 'enter' | 'escape' }
  /** 测试钩子（#70）：向真实大纲条目派发 pointer 事件序列（pointerdown →
   *  超阈值 pointermove 进入拖拽态 → pointermove 到目标条目的三态落点区
   *  域），驱动与用户拖拽同一处理器链。action=hover 停在悬停态（供 probe
   *  观测拖拽态与落点指示），drop 以 pointerup 收尾执行写回，escape 悬停
   *  后按 Esc 取消（零写回）。宿主测试无法向 webview 派发真实鼠标事件，
   *  以此通道验证真实宿主内的拖拽链路 */
  | {
      kind: 'outline.test.drag'
      from: number
      to: number
      position: 'before' | 'after' | 'inside'
      action: 'hover' | 'drop' | 'escape'
    }
  /** #140：按钮走真实 click 处理器；popover-close 模拟 Esc，
   *  popover-set-source 只修改迷你编辑器草稿。index 按 DOM 文档序定位外层按钮。 */
  | {
      kind: 'fm.test.click'
      action: (typeof FM_TEST_CLICK_ACTIONS)[number]
      index?: number
      text?: string
    }
  /** 测试钩子（#141）：点击顶栏双态视图切换真实按钮（与用户点击同一处理器：
   *  出站 view.switch.request，切换由宿主 runViewSwitch 编排回流驱动）。 */
  | { kind: 'view.test.click' }
  /** 测试钩子（#197）：点击侧栏顶栏的反链按钮（与用户点击同一处理器；纯
   *  视图状态翻转 + 面板互斥切换，零写回） */
  | { kind: 'backlinks.test.click' }
  /** 测试钩子（#197）：点击第 index 个真实反链条目（与用户点击同一委托
   *  处理器；出站 backlink.activate 跳转意图，由宿主打开来源文档并定位） */
  | { kind: 'backlinks.test.itemClick'; index: number }
  /** 测试钩子（形态改版批次）：点击工具栏四按钮之一（与用户点击同一委托
   *  处理器；action 与按钮 data-action 一一对应） */
  | { kind: 'backlinks.test.toolbarClick'; action: 'sort' | 'search' | 'collapse' | 'context' }
  /** 测试钩子（形态改版批次）：设置搜索词（真实 input 事件链——值写入 +
   *  input 事件派发，与用户键入同一处理器） */
  | { kind: 'backlinks.test.searchInput'; value: string }
  /** 测试钩子（形态改版批次）：选择排序项（与用户路径同链：开菜单 → 点
   *  对应菜单项；mode 合法性经协议守卫） */
  | { kind: 'backlinks.test.sortSelect'; mode: 'name-asc' | 'name-desc' | 'mtime-desc' | 'mtime-asc' | 'birth-desc' | 'birth-asc' }
  /** 测试钩子（出链面板批次）：点击侧栏顶栏的出链按钮（与用户点击同一
   *  处理器；纯视图状态翻转 + 三面板互斥切换，零写回） */
  | { kind: 'outlinks.test.click' }
  /** 测试钩子（出链面板批次）：点击第 index 个真实出链条目（与用户点击
   *  同一委托处理器；出站 outlink.activate 跳转意图，断链条目不可点） */
  | { kind: 'outlinks.test.itemClick'; index: number }
  /** 测试钩子（#208）：点击顶栏刷新嵌入资源真实按钮（与用户点击同一
   *  处理器：出站 refresh.request，失效重挂由宿主 refresh.invalidated
   *  回流驱动）。 */
  | { kind: 'refresh.test.click' }
  /** 测试钩子（#218）：对阅读视图第 index 个真实双链派发悬停进入/离开
   * （mouseover/mmouseout 经容器委托——与用户悬停同一处理器链路；宿主
   * 测试无法向 webview 派发真实鼠标事件，以此通道验证真实宿主内的
   * 悬停读取与浮层开闭）。#219 起 link='md' 对第 index 个普通 Markdown
   * 链接（非双链 `<a>`）派发——缺省仍为双链；#221 起 link 枚举扩展
   * Live 与面板入口：'live-wikilink' / 'live-md' 对 Live 正文第 index
   * 个双链/普通链接装饰派发（ctrlKey 模拟 Ctrl+悬停修饰位，缺省不带
   * = 直接悬停口径），'backlink' / 'outlink' 对面板第 index 个条目
   * 派发（面板直接悬停，无修饰语义）。#577 起 'outline' 对大纲面板第
   * index 个条目派发（Ctrl+悬停语义——ctrlKey 修饰位透传，缺省不带
   * 不触发）。action='modkey' 对 document 派发真实 keydown Control
   * （先 enter 后 modkey 走「悬停后再按 Ctrl」的补触发路径；index/link
   * 忽略；大纲补触发同样经此通道——悬停现场按面板入口记录） */
  | {
      kind: 'hover.test.pointer'
      action: 'enter' | 'leave' | 'modkey'
      index: number
      link?: 'wikilink' | 'md' | 'live-wikilink' | 'live-md' | 'backlink' | 'outlink' | 'outline' | 'file-tree' | 'file-tab'
      fileId?: string
      /** Live/大纲入口的 Ctrl 修饰位（派发 mouseover 时透传） */
      ctrlKey?: boolean
    }
  /** P2-06（#283）测试钩子：悬停浮窗根引用内部 Live 的操作族——与浮窗
   *  头部按钮（mode/save/close）/编辑器事务管线同一处理器链路（宿主测试
   *  无法向 webview 派发真实点击或键入）。type 向浮窗内编辑器注入一笔
   *  输入事务；focus 聚焦浮窗内编辑器（可选设置选区）；close 携带
   *  intent（close/escape 与头部按钮/Esc 隐退同径）。#577 增 action='open'：
   *  点击浮窗标题条「打开」按钮（真实 click 同一监听——面板形态经
   *  spec.openAction 闭包、纯 Reading 浮窗无内部 Live 同样可用） */
  | {
      kind: 'hover.test.live'
      action: 'mode' | 'type' | 'focus' | 'save' | 'close' | 'open'
      intent?: 'close' | 'escape'
      pos?: number
      to?: number
      text?: string
    }
  /** 测试钩子（#21）：在真实 webview 的 CM6 中输入，验证暂停态即时留存。 */
  | { kind: 'sync.test.edit'; offset: number; text: string; closeAfter?: boolean }
  /** 测试钩子：组合候选写入首行 DOM，经过 CM6 MutationObserver 的真实输入链。 */
  | { kind: 'sync.test.composition'; phase: 'start' | 'update' | 'end'; text: string }
  /** 测试钩子：真实 webview DOM 的渲染链接 mousedown。 */
  | { kind: 'link.test.mousedown'; target: 'wikilink' | 'link'; index: number; ctrlKey?: boolean }
  /** 设置快照（#33）：当前生效设置的全量键值对。两个消费方向——设置页
   *  ready 后请求-响应回填（settings.get）；编辑器面板 init 后主动拉取。
   *  values 整体下发而非逐项布尔：#34 起新增设置项不需要改协议形态 */
  /** 图表导出结果（#111）：ok=false 时 reason 区分用户取消（cancelled）、
   *  载荷校验失败（invalid）与写盘失败（writeFailed） */
  | { kind: 'diagram.export.result'; reqId: number; ok: boolean; reason?: 'cancelled' | 'invalid' | 'writeFailed' }
  /** 图片导出结果（#212）：ok=false 时 reason 区分用户取消（cancelled）、
   *  载荷校验失败（invalid）、目标图不可寻址（not-found）、读字节失败
   *  （read-failed）与写盘失败（writeFailed）；失败通知由宿主呈现 */
  | {
      kind: 'image.export.result'
      reqId: number
      ok: boolean
      reason?: 'cancelled' | 'invalid' | 'not-found' | 'read-failed' | 'writeFailed'
    }
  | { kind: 'settings.snapshot'; values: SettingsPayload }
  /** 一行一个字体族，首名用于 CSS，其余为搜索别名；null 表示由 UI 端自行查询。 */
  | { kind: 'settings.fonts'; families: string[][] | null }
  /** T01（#621）PDF 导出模态状态推送：任务阶段/代次/失败分态与当前默认
   *  参数（设置页持久值经宿主 normalize 后的权威形态）。模态 webview 装
   *  载（pdfExportModal.get）与每次任务状态变化时推送 */
  | {
      kind: 'pdfExportModal.state'
      phase: 'idle' | 'generating' | 'awaiting-resources' | 'saving' | 'done' | 'failed' | 'cancelled'
      generation: number
      docName: string
      capturedVersion: number
      defaults: PdfExportOptions
      browserPath: string
      savedPath?: string
      failReason?: string
      failDetail?: string
      cancelKind?: 'user' | 'save-dialog'
      /** T02（#622）awaiting-resources 阶段的失败清单（kind/item/reason——
       *  item/reason 为机器值，词条映射在 webview 侧） */
      resourceIssues?: ReadonlyArray<{ kind: string; item: string; reason: string }>
      /** T04（#624）批量 / T06（#626）合并模式状态（清单模态打开时在场；
       *  单文档模式缺省——既有字段零改动，清单状态整体为可选追加字段，
       *  按 mode 判别：批量携带映射面与逐文件结果；合并为单产物观测） */
      batch?:
        | {
            mode: 'batch'
            phase: 'editing' | 'confirm' | 'running' | 'awaiting-resources' | 'done' | 'cancelled' | 'failed'
            /** 可编辑清单（顺序即执行顺序） */
            items: ReadonlyArray<{ id: string; fsPath: string; rootFsPath: string; relPath: string }>
            /** confirm 阶段的映射预览（真实输出映射 + 冲突标注） */
            mapping?: ReadonlyArray<{
              id: string
              fsPath: string
              targetPath: string
              /** 名义路径（无覆盖碰撞重试的命名锚） */
              nominalPath: string
              action: 'export' | 'skip'
              conflict: 'none' | 'duplicate' | 'exists' | 'both'
              renamed: boolean
              /** 白名单策略的无覆盖落位标记 */
              exclusive: boolean
              skipReason?: 'duplicate' | 'exists'
            }>
            targetDir?: string
            strategy: 'skip' | 'overwrite' | 'rename'
            currentIndex: number
            total: number
            currentName?: string
            results: readonly PdfBatchResultEntry[]
            /** awaiting-resources 阶段当前文件的失败清单 */
            resourceIssues?: ReadonlyArray<{ kind: string; item: string; reason: string }>
            /** 整批环境性失败分态（resolveBrowser 失败） */
            failReason?: string
          }
        | {
            mode: 'merge'
            /** T06（#626）合并单产物阶段（capturing = 逐篇固定输入；
             *  saving = 保存对话框与写盘——批量模式不产生这两个阶段） */
            phase: 'editing' | 'capturing' | 'running' | 'awaiting-resources' | 'saving' | 'done' | 'cancelled' | 'failed'
            /** 可编辑清单（顺序即合篇顺序——与批量同一数据面） */
            items: ReadonlyArray<{ id: string; fsPath: string; rootFsPath: string; relPath: string }>
            currentIndex: number
            total: number
            currentName?: string
            /** awaiting-resources 阶段的失败清单（合并产物整体面） */
            resourceIssues?: ReadonlyArray<{ kind: string; item: string; reason: string }>
            failReason?: string
            /** 失败的原始诊断（观测面，不进用户文案；capture-failed 携带篇名） */
            failDetail?: string
            savedPath?: string
            bookmarks?: { written: boolean; total: number; skipped: number; reason?: string }
          }
      /** T07（#627）预览状态：phase/generation 与就绪产物指纹（webview 以
       *  previewTarget + 本地参数合成指纹比较——过期判定；宿主导出复用
       *  核对同一函数）。batchItemId = 批量模式生效中的预览条目 */
      preview?: {
        phase: 'idle' | 'generating' | 'ready' | 'failed'
        generation: number
        fingerprint?: string
        failReason?: string
        bookmarks?: { written: boolean; total: number; skipped: number; reason?: string }
        failures?: ReadonlyArray<{ kind: string; item: string; reason: string }>
        batchItemId?: string
      }
      /** T07（#627）当前预览目标身份（宿主权威——document/batchItem/merge；
       *  webview 与本地参数合成指纹做过期比较，批量选中条目被移除时宿主
       *  回退首条） */
      previewTarget?: {
        kind: 'document'
        doc: { docName: string; capturedVersion: number; fragments?: ReadonlyArray<readonly [number, number]> }
      } | {
        kind: 'batchItem'
        fsPath: string
        doc: { docName: string; capturedVersion: number; fragments?: ReadonlyArray<readonly [number, number]> }
      } | {
        kind: 'merge'
        fsPaths: ReadonlyArray<string>
        versions: ReadonlyArray<number>
      }
      /** T07（#627）宿主侧当日日期（页眉日期开启时指纹成分——两侧同源，
       *  远端时区不使过期判定漂移） */
      hostToday: string
      /** 验收统一页：当前模式的导出清单——单文档模式只有「当前文档」一行
       *  （与批量/合并共用同一清单 UI；批量/合并的清单仍走 batch.items）。
       *  selectedId = 正在预览的条目（单文档恒为当前文档）。 */
      list?: {
        mode: 'document'
        items: ReadonlyArray<{ id: string; fsPath: string; rootFsPath: string; relPath: string }>
        selectedId?: string
      }
    }
  /** T07（#627）预览产物字节推送（base64）：就绪时一次 + 模态 webview 会话
   *  内重挂载（get）时重推；webview 按当前 state.preview.generation 配对
   *  消费——迟到/旧会话产物丢弃 */
  | { kind: 'pdfExportModal.previewArtifact'; generation: number; base64: string }
  /** T07（#627）测试钩子：参数控件置值（宿主 _test.postPdfExportModalWebviewMessage
   *  转发，VSIDIAN_TEST_HOOKS 门控链路——webview 仅 __vsidianTestHooks 标志
   *  下消费；驱动 paramsTouched 真实路径供过期徽章断言） */
  | { kind: 'pdfExportModal._test.setParam'; field: string; value?: unknown }
  /** T02（#622）阅读样式快照请求（面板级只读交互）：编辑器 webview 枚举
   *  主题变量计算值回包 pdfExport.styleSnapshot.report（PDF 导出准备阶段
   *  的主题跟随数据源；模态经 provider 发起，超时降级空快照） */
  | { kind: 'pdfExport.styleSnapshot.request'; requestId: number }
  /**
   * #132 样式参考：打开设置页后定位到指定附加分页（section id）。
   * 面板未加载完成时由宿主在 ready 握手后补发；未知分页 id 时 webview 忽略。
   * entry（#231 外观合并，可选）：分页内进一步定位的条目 id——外观分页按
   * 条目归属路由到页内页签（片段目录/文件 → CSS 片段；overview → 样式参考；
   * 契约条目 → 详细查询）。缺省时目标分页按自身默认形态呈现（向后兼容）。
   * scroll（可选，会话内恢复）：定位后应用的主区滚动位置——面板关闭/隐藏
   *  重载后按宿主记忆的 UI 态恢复分页与滚动；缺省 = 顶部（既有定位语义），
   *  与 entry 不同时使用（恢复消息只带 scroll）。state（可选，PR #346）：
   *  随恢复回放的分页内输入态载荷——webview 分页 captureState 的产物，
   *  宿主不解释内容、原样记忆与回放；与 entry 不同时使用（显式定位语义
   *  优先，恢复消息只带 scroll+state）
   */
  | {
      kind: 'settings.focusSection'
      section: string
      entry?: string
      /** #792 组件主动定位：null 表示不提示。搜索与恢复消息不携带此字段。 */
      addonToast?: AddonSettingsToast | null
      scroll?: number
      state?: unknown
    }
  /** 设置变更通知（#33）：任一设置项保存成功后广播到全部已打开 Vsidian
   *  编辑器面板与设置页（含变更发起页面）。values 仍为全量快照；消费方按
   *  需读取关心的键（#34 场景：editor.lineNumbers 触发 CM6 扩展热重配） */
  | { kind: 'settings.changed'; values: SettingsPayload; external?: true }
  /** 查找选项快照（#236，请求-响应与推送共用形态）：三开关完整对象
   *  （matchCase/wholeWord/regexp）。findOptions.get 的应答与 set 保存后的
   *  广播共用；编辑器面板据此装配查找面板开关态与引擎匹配语义（#238
   *  「选下一处相同词」同源消费） */
  | { kind: 'findOptions.snapshot'; options: FindOptions }
  /** 语言包切换（#93 i18n）：携带新语言代码与完整新语言包，host→webview。
   *  语言变化不走 settings.changed 附带（语言包体积大，随每次设置变更附带
   *  是浪费）；宿主检测到 general.language 变化时发送。webview 收到后原子
   *  换包（shared/i18n.installLocale）、重渲染常驻文本节点并同步
   *  <html lang>；按需创建的控件自然取新词 */
  | { kind: 'locale.changed'; lang: string; messages: Record<string, string> }
  | { kind: 'keybindings.snapshot' | 'keybindings.changed'; overrides: KeybindingOverrides; requestId?: number; ok?: boolean; reason?: 'invalid' | 'conflict' | 'storage'; conflicts?: string[] }
  /** CSS 片段装载清单（#128/#129，编辑器面板消费）：宿主权威扫描 × 开关
   *  映射 × 依赖分析（越界条目排除）→ 启用片段的 webview 资源 URI（含
   *  ?v=版本 缓存击穿参数），按确定性文件名顺序排列（后者覆盖）。编辑器
   *  面板 init 后经 snippets.get 拉取，状态变更后由宿主广播；空清单即撤下
   *  全部已装片段。
   *  v（#129）：入口级缓存击穿版本——入口自身或其 @import 依赖闭包变更时
   *  推进该入口（装载回报的关联键）；缺省回退列表版本（仅列表级语义） */
  | {
      kind: 'snippets.snapshot'
      version: number
      snippets: Array<{ name: string; uri: string; v?: number }>
    }
  /** CSS 片段管理状态（#128/#129/#131，设置页消费）：目录、读取失败标志、
   *  全局暂停标志（#131，设置页回显暂停状态条）、全部第一层条目（含未启
   *  用）与版本。设置页经 snippets.get 拉取；宿主状态变更后推送（含编辑
   *  器侧片段变更）。不携带 URI——设置页不加载用户 CSS。rejections（#129）：
   *  被拒启用条目（越界/符号链接逃逸，清单装配排除），设置页行内提示；
   *  缺省视为无拒绝 */
  | {
      kind: 'snippets.state'
      directory: string | null
      readError: boolean
      paused: boolean
      version: number
      entries: Array<{ name: string; enabled: boolean }>
      rejections?: Record<string, { reason: 'path-escape' | 'symlink-escape'; path: string }>
    }
  /** 设置页「样式参考」按需数据应答：宿主从 media/style-reference/ 读入并下发；
   *  data 为 null 表示资产读取失败（前端展示可重试降级提示）。 */
  | { kind: 'styleRef.data'; data: StyleReferenceDataPayload | null }
  /** 反链快照（#197，请求-响应与推送共用形态）：面板经 backlinks.get 拉取，
   *  宿主索引变更（覆盖层更新/重扫/重建完成）后按面板文档广播。state 四态：
   *  loading（索引未就绪/首扫中）、ready（items 为反链列表，空列表=无引用；
   *  updating=true 表示索引重建中当前为旧数据）、error（读取失败，含索引
   *  不可用；reason 区分无工作区）。items 按来源路径/位置稳定排序（宿主
   *  queryBacklinks 序）；offset 为来源正文的 LF 偏移（跳转定位用）。
   *  seq（review-loops #16）：宿主按文档单调递增的广播序号——快照应答为
   *  异步 fire-and-forget，乱序到达时 webview 丢弃降序帧；缺省不丢弃
   *  （兼容无序号的发送方） */
  | {
      kind: 'backlinks.snapshot'
      docUri: string
      state: 'loading' | 'ready' | 'error'
      updating?: boolean
      reason?: 'no-workspace' | 'read-error'
      items?: BacklinkItemPayload[]
      seq?: number
    }
  /** 出链快照（出链面板批次，请求-响应与推送共用形态；语义与
   *  backlinks.snapshot 镜像）：面板经 outlinks.get 拉取，宿主索引变更后
   *  与 backlinks 同点广播。items 为当前文档的出链（含覆盖层未保存态，
   *  外部 scheme 边不进面板），按 resolved → 目标 → 区间稳定排序；seq
   *  为宿主按文档单调递增的广播序号（乱序到达时 webview 丢弃降序帧） */
  | {
      kind: 'outlinks.snapshot'
      docUri: string
      state: 'loading' | 'ready' | 'error'
      updating?: boolean
      reason?: 'no-workspace' | 'read-error'
      items?: OutlinkItemPayload[]
      seq?: number
    }
  /** 双链联想查询结果（#376 T01，wikilink.query 的应答）：reqId 为请求
   *  配对（webview 只接受最新在途请求的回包，陈旧回包丢弃）；generation
   *  为查询代次回显（webview 以自身代次守卫迟到响应）。status=unavailable
   *  时附真实原因（no-workspace=来源文档不在任何工作区根内；
   *  not-ready=所属根索引尚未就绪），webview 显示真实状态、允许手写，
   *  不伪装为空结果。status=ready 时 items 为已排序候选（宿主侧全量排序
   *  后限量回传），updating=true 表示所属根仍在构建（当前为部分数据）。
   *  主正文经原会话；查询职责边界见 docs/specs/wikilink-completion.md */
  | {
      kind: 'wikilink.query.result'
      sessionId: string
      docUri: string
      reqId: number
      generation: number
      status: 'ready' | 'unavailable'
      updating?: boolean
      reason?: 'no-workspace' | 'not-ready'
      items?: WikilinkCandidateItem[]
      total?: number
      /** 清单代次（#377 T02）：本次查询所见的全文件清单代次——webview 拒收
       *  跨代次的迟到追加页（清单已变时重新取首页，不拼接错位页） */
      catalogGen?: number
    }
  /** 双链联想候选失效信号（#377 T02）：索引/全文件清单变更（文件增删改名、
   *  排除变化、清单代次推进）后宿主广播；候选会话在场的 webview 自行重新
   *  发起当前查询（同查询新 reqId——结果按既有守卫整体替换）。无载荷，
   *  触发即失效——与 backlinks/outlinks 快照推送同一 onChange 广播点；
   *  #379 T04 起标题会话同样消费（覆盖层冲刷含目标正文未保存变化） */
  | { kind: 'wikilink.invalidate' }
  /** 双链联想标题查询结果（#379 T04，wikilink.heading.query 的应答）：
   *  reqId+generation+会话守卫与 wikilink.query.result 同构（webview 拒收
   *  迟到响应）。status=unavailable 附真实原因：no-workspace=来源文档不在
   *  任何工作区根内；target-not-found=目标按来源相对语义不可定位（含越界
   *  ——不按部分文件名猜目标）；target-not-md=目标非 Markdown（标题联想仅
   *  用于 Markdown）；read-error=目标读取失败（删除竞态/权限）。ready 时
   *  items 为 ATX 口径枚举 + 前缀过滤后的候选（重复标题独立身份全部展示），
   *  targetVersion 为所依据目标 TextDocument.version（磁盘读取为 0——观测
   *  用，webview 不消费做乱序丢弃） */
  | {
      kind: 'wikilink.heading.query.result'
      sessionId: string
      docUri: string
      reqId: number
      generation: number
      status: 'ready' | 'unavailable'
      reason?: 'no-workspace' | 'target-not-found' | 'target-not-md' | 'read-error' | 'target-ambiguous' | 'target-pending'
      targetVersion?: number
      items?: WikilinkHeadingItem[]
    }
  /** 双链联想块查询结果（#380 T05，wikilink.block.query 的应答）：
   *  reqId+generation+会话守卫与 wikilink.query.result 同构（webview 拒收
   *  迟到响应）。status=unavailable 附真实原因（与标题查询同枚举——目标
   *  不可定位/非 Markdown/读取失败）。ready 时 items 为块边界枚举 + 片段
   *  过滤后的候选（无 ID 块照常列出，blockId 为空串；已有 ID 块带
   *  blockId），targetVersion 为所依据目标 TextDocument.version（磁盘读取
   *  为 0）——webview 接受无 ID 块时原样回传，宿主按版本核对淘汰「目标
   *  正文在请求中改动」的旧候选 */
  | {
      kind: 'wikilink.block.query.result'
      sessionId: string
      docUri: string
      reqId: number
      generation: number
      status: 'ready' | 'unavailable'
      reason?: 'no-workspace' | 'target-not-found' | 'target-not-md' | 'read-error' | 'target-ambiguous' | 'target-pending'
      targetVersion?: number
      items?: WikilinkBlockItem[]
    }
  /** 双链联想无 ID 块接受结果（#380 T05，wikilink.block.accept 的应答）：
   *  宿主按 V01 放行路径先在目标文档补写 ^id 再回包。ok=true 时 blockId
   *  为最终 id（复用或新生成）；跨文档时宿主已写入目标（webview 随后本地
   *  接受链接）；sameDoc=true（源与目标同一文档）时宿主只**计划**未写入
   *  ——markerLfOffset（webview LF 系插入点）与 markerText（LF 形态）由
   *  webview 并入同一笔编辑（一笔受控操作 = 一次 undo 同时含标记与链接，
   *  V01 场景 2 验证路径）。ok=false 附 reason：真实状态分态（与查询同
   *  枚举）+ target-changed（目标版本/块身份已变，淘汰本次接受）+
   *  apply-failed（补写 WorkspaceEdit 失败——含只读/权限） */
  | {
      kind: 'wikilink.block.accept.result'
      sessionId: string
      docUri: string
      reqId: number
      generation: number
      ok: boolean
      reason?: 'no-workspace' | 'target-not-found' | 'target-not-md' | 'read-error' |
        'target-changed' | 'apply-failed' | 'target-ambiguous' | 'target-pending'
      /** 最终块 id（ok=true 在场；复用或新生成） */
      blockId?: string
      /** 源与目标同一文档（ok=true 在场）：宿主未写入，标记由 webview 合笔 */
      sameDoc?: boolean
      /** 标记插入点（webview LF 系；sameDoc=true 在场） */
      markerLfOffset?: number
      /** 标记插入文本（LF 形态 '\n\n^id'；sameDoc=true 在场） */
      markerText?: string
      /** 默认显示文字（ok=true 在场；无手写别名时 webview 补用；空目标（本文件锚点）时为空串——确认不补默认别名） */
      alias?: string
    }
  /** 悬停文档预览结果（#218，hover.request 的应答，reqId+instanceId 双配对）：
   *  成功携带规范目标身份（fsPath + 所属根内相对路径）、目标版本
   *  （TextDocument.version，#224 变更刷新的版本基准）与 LF UTF-16 全文。
   *  P2-03（#280，ADR-0011）起内容范围恒为目标全文；range 语义改为**初始
   *  定位区间**（锚点命中的 LF 区间，heading/block 首开定位到 start；full
   *  或刷新宽容锚点缺失时为全文区间 [0, length]），scope 保留语义选择器
   *  （引用身份与观测探针用），两者均不再是内容或编辑边界。失败附原因码
   *  （错误分态见 HoverPreviewFailReason；anchor-missing 附锚点原文）
   *  ——webview 就地 i18n 呈现，不弹宿主通知。只读消息：宿主不写任何文档 */
  | {
      kind: 'hover.result'
      reqId: number
      instanceId: string
      ok: true
      /** #333（P3-01）内容类型分派标记：宿主类型化读取入口（readRefContent
       *  Target）成功时显式携带；缺省 = markdown（旧合法 Markdown 消息兼容
       *  识别）。#336（P3-04）起 'image' 登记：图片载荷（imageSrc 在场，
       *  Markdown 专属字段为退化形态——空文本 / 零区间 / plain 选择器）；
       *  #337（P3-05）起 'pdf' 登记载荷形态（pdf 字段 + 空 text + pdf
       *  选择器 scope，页码定位由 scope.page 承载）；#342（P3-10）起 'web'
       *  登记：外链卡片载荷（web 字段在场，Markdown 专属字段为占位值——
       *  target 空身份 / version 0 / 空文本 / 全文区间 / full 选择器，
       *  字段形态仍须合法）；#340（P3-08）起 'text' 登记：文本载荷
       *  （contentKind === 'text' 的成功形态必须携带 textNav，窗口正文
       *  与导航由其承载）。四通道载荷形态均已登记——携带未知 kind 或
       *  类型与载荷不匹配的整体拒绝。失败形态无载荷，不带本字段。类型学
       *  单一事实源：shared/refContent */
      contentKind?: RefContentKind
      /** #342（P3-10）外链卡片载荷（contentKind === 'web' 时在场，与
       *  Markdown 载荷互斥）：宿主受限抓取提取的元信息——url 为最终归一
       *  地址（重定向后）、domain/title/description 为展示面（title/
       *  description 缺席为空串，webview 以域名兜底显示）。封面在场时
       *  仅携带已下载的位图数据，不触发新的网络请求。
       *  #343（P3-11）：frame 为 page 形态抓取附带的 iframe 嵌入预检
       *  （card 形态缺席）——embeddable=false 携带真实退回原因（denied =
       *  站点以 X-Frame-Options/frame-ancestors 明确拒绝；http = 最终
       *  地址非 https 无法安全内嵌），消费端不挂 iframe 就地退回卡片 */
      web?: {
        url: string
        domain: string
        title: string
        description: string
        coverSrc?: string
        iconSrc?: string
        frame?: { embeddable: boolean; reason?: 'denied' | 'http' }
      }
      target: HoverPreviewTargetIdentity
      version: number
      text: string
      /** #336（P3-04）image 载荷（contentKind === 'image' 必带）：来源文档
       *  相对图源——webview 经 image.request（面板文档身份）解析装载，宿主
       *  不经本消息回传字节或资源 URI（图片资源通道单一）；markdown 形态
       *  不得携带（校验器按类型与载荷匹配拒绝） */
      imageSrc?: string
      /** 初始定位区间（LF 坐标；锚点命中的锚定区间，full/宽容退化为全文区间；
       *  image 形态恒为零区间——图片无锚点定位语义；PDF 无 LF 坐标语义
       *  （#337）：恒零区间占位（[0,0]），初始定位由 scope 的 page 字段承载；
       *  text 通道 = locateLine 行首起的窗口正文区间（#340） */
      range: { start: number; end: number }
      /** Markdown 导航选择器（full/heading/block）；image 形态为 plain
       *  （RefPlainNavSelector——图片无锚点定位语义）；#337 起 pdf =
       *  RefPdfNavSelector（{kind:'pdf', page?}——双链 #page=N 解析产物，
       *  类型与载荷匹配由校验器钉住） */
      scope: HoverPreviewScope | RefPlainNavSelector | RefPdfNavSelector
      /** #337（P3-05）PDF 资源载荷（contentKind === 'pdf' 时必带）：PDF 源
       *  经 webview 资源域按需 fetch——uri 含 `?v=` 文件状态代次戳（缓存
       *  击穿；version 字段同源），bytes 为源文件字节（逻辑预算费用）。
       *  宿主不装载正文字节（Node 侧零 PDF 渲染代码），损坏/加密分态由
       *  webview 装载后如实回报 */
      pdf?: { uri: string; bytes: number }
      /** #340（P3-08）text 通道导航载荷（contentKind === 'text' 时必带）：
       *  窗口/落点（1-based 绝对行）、语言身份、语言级生效字体与行号开关。
       *  行号语义见 shared/refContent 的 RefTextContent */
      textNav?: HoverTextNavPayload
      /** #244 Host-authenticated expansion ancestry, including root A. */
      expansionPath?: string[]
      depth?: number
      /** #242 每次成功送达的来源租约；不能作为共享内容缓存身份。 */
      sourceLeaseId?: string
    }
  | {
      kind: 'hover.result'
      reqId: number
      instanceId: string
      ok: false
      reason: HoverPreviewFailReason
      /** anchor-missing / anchor-invalid 时的锚点原文（块 id 带 ^ 前缀），
       *  供就地提示 */
      anchor?: string
      /** #340 anchor-invalid 的细分原因（错误分态文案参数） */
      anchorDetail?: HoverAnchorInvalidDetail
    }
  /** 链接前置图标：网络站点图标抓取结果（linkIcon.web.resolve 的应答，
   *  reqId 配对）。成功携带宿主已校验/编码的 data URI（仅允许
   *  WEB_PREVIEW_IMAGES.icon 白名单 MIME、≤32 KiB base64 与合法载荷——webview
   *  只以 <img src> 预加载，不注入远程 SVG/DOM）。失败保持线框地球兜底。 */
  | { kind: 'linkIcon.web.result'; reqId: number; ok: true; iconSrc: string }
  | { kind: 'linkIcon.web.result'; reqId: number; ok: false }
  /** 链接前置图标：本地无后缀目标 stat 结果（linkIcon.local.resolve 的应答，
   *  reqId 配对）。成功返回真实文件/目录与名称（图标按名称匹配）；失败保持
   *  `.md` 默认兜底。 */
  | { kind: 'linkIcon.local.result'; reqId: number; ok: true; targetKind: 'file' | 'dir'; name: string }
  | { kind: 'linkIcon.local.result'; reqId: number; ok: false }
  /** 悬停目标失效推送（#224 引用视图同步）：宿主观测到被订阅目标（hover.watch
   *  登记）的内容或磁盘状态变化后，向订阅该目标的全部面板推送——webview
   *  据此对在场浮层/嵌入卡片撤旧重载（changed）、撤下内容显示缺失态
   *  （deleted，不无限保留旧内容）或呈现读取失败（stale：权限/断连，不等同
   *  删除）。status 三态与 vaultIndex onTargetChange 同口径；generation 为
   *  同一目标的失效代次（单调递增，首观测为 1）。P3-1（review 修订）：当前
   *  单面板消息通道为 FIFO 保序，webview **不消费 generation 做乱序丢弃**
   *  ——代次仅作观测与单调性事实保留（跨通道/多宿主场景若引入再启用）。
   *  未保存修改经短暂合并（防抖窗）后以 changed 推送；deleted/stale 直通。
   *  只读推送：不携带正文（webview 重发 hover.request 读取），宿主不写文档 */
  | {
      kind: 'hover.invalidated'
      fsPath: string
      status: 'changed' | 'deleted' | 'stale'
      generation: number
    }
  | { kind: 'hover.watch.rejected'; fsPath: string; instanceId: string; reason: 'capacity' | 'source'; sourceLeaseId?: string }
  /** #340（P3-08）文本 token 分层推送（hover.tokens.request 的应答，
   *  reqId+instanceId 双配对）：宿主外观服务计算的窗口内着色数据——
   *  - layer 'textmate'：语法层（vscode-textmate 同版同算法），先到先染；
   *  - layer 'semantic'：语义层（公开命令 + 主题/自定义解析），后到按
   *    字符区间覆盖语法层（原生同构叠加）；无 provider 的语言不推送该层
   *    （不算降级——原生同样无）。
   *  tokens 为 5 元组增量编码（deltaLine/deltaStart/length/colorIdx/
   *  fontStyleBits，**窗口内 0-based 行坐标、UTF-16 列**），colors 为颜色
   *  表（#rrggbb(aa)，colorIdx 索引）。version 为计算时的目标 TextDocument
   *  .version——与 webview 已装载正文版本不匹配即整体丢弃（迟到/过期
   *  token 不覆盖新正文）。失败形态：stale=版本不配（webview 丢弃等重载）、
   *  unavailable=引擎不可用（纯文本呈现）。只读消息 */
  | {
      kind: 'hover.tokens'
      reqId: number
      instanceId: string
      ok: true
      fsPath: string
      version: number
      layer: 'textmate' | 'semantic'
      colors: string[]
      tokens: number[]
    }
  | {
      kind: 'hover.tokens'
      reqId: number
      instanceId: string
      ok: false
      reason: 'stale' | 'unavailable'
    }
  /** #340（P3-08）外观代次广播（主题/颜色自定义/语言字体设置/扩展清单
   *  变化）：webview 在场文本视图据此重发 hover.tokens.request（generation
   *  单调递增，仅观测——单面板 FIFO 保序，不做乱序丢弃）。Markdown 侧
   *  CSS 变量自带跟随，无消费方则忽略 */
  | { kind: 'appearance.changed'; generation: number }
  /** #299 跳转目标提示解析结果（hover.target.resolve 的应答，reqId 配对）：
   *  成功携带所属根内相对路径（`/` 分隔、含扩展名）与源码形态锚点
   *  （`#标题` / `#^块id`；无锚点缺省）；webview 侧拼接 `relPath + anchor`
   *  作为提示内容。失败仅 ok:false（无原因码——提示失败即静默不出，
   *  不需要就地错误文案）。只读消息 */
  | { kind: 'hover.target.resolved'; reqId: number; ok: true; relPath: string; anchor?: string }
  | { kind: 'hover.target.resolved'; reqId: number; ok: false }
  /** 索引维护状态（#198，设置页消费）：排除模式（当前生效 + 默认值）、
   *  维护操作状态与进度、最近一次操作结果反馈。设置页经 index.get 拉取；
   *  宿主状态变更（模式保存/进度推进/操作完成）后推送。available=false
   *  表示当前窗口无工作区（索引服务未建——操作按钮禁用，模式仍可编辑
   *  持久化，打开工作区后生效）。notice 保留至下一次操作覆盖（页面不
   *  自行清除）；detail 为补充信息（如被拒的非法模式列表） */
  | {
      kind: 'index.state'
      available: boolean
      patterns: string[]
      defaults: string[]
      status: 'idle' | 'cleaning' | 'rebuilding'
      progress: { done: number; total: number } | null
      roots: number
      notice: {
        kind: 'patterns-saved' | 'patterns-invalid' | 'rebuild-done' | 'rebuild-cancelled'
          | 'rebuild-failed' | 'cleanup-done' | 'cleanup-failed'
        detail?: string
      } | null
    }
  /** #239 分词资源状态（jieba-wasm 按需下载，宿主权威）：设置页「中文
   *  分词」分页与编辑器面板消费。installed = 锁定版本资源在场且 sha256
   *  校验通过；resources 仅在 installed 时携带（globalStorage 文件经
   *  asWebviewUri 的 webview 资源 URI，编辑器侧按需动态 import 加载，
   *  逐面板 URI 前缀私有故不缓存在宿主）。status:downloading 期间按钮
   *  禁用；notice 保留至下一次操作覆盖（页面不自行清除）。 */
  | {
      kind: 'wordSegment.state'
      installed: boolean
      version: string
      status: 'idle' | 'downloading'
      notice: {
        kind: 'downloaded' | 'download-failed' | 'installed' | 'install-failed' | 'deleted' | 'delete-failed' | 'load-failed'
        detail?: string
      } | null
      // 注：downloaded/installed 变体的运行时载荷另携带 version 字段
      //（宿主通知取词用；guard 放行额外属性，webview 不消费——自 #239 延续）
      resources: { js: string; wasm: string } | null
    }
  /** #323 默认编辑器守护状态（设置页常规页「默认编辑器」委托组消费）：
   *  当前默认编辑器四形态判定（vsidian 已是我 / builtin 内置文本编辑器 /
   *  other 其他扩展（label 为可读名，反查失败回退关联值原文）/ none 无记
   *  录）。设置页经 defaultEditor.get 拉取；宿主在生效判定可能变化的链路
   *  （associations 配置变更、fixNow 修复）后经 notifyDefaultEditorChanged
   *  推送。守护开关值不经本消息（随 settings.snapshot/changed 回显）。 */
  | { kind: 'defaultEditor.state' } & DefaultEditorDisplayState
  /** #350 T01 附加组件状态（宿主权威）：设置页「附加组件」分页消费；
   *  apiVersion 为宿主当前提供的稳定 API 版本（1.1.0 起随本体发行）；
   *  draft 恒为 false——API 已发行并提供兼容承诺。设置页经 addons.get
   *  拉取；协调器状态变化后经 notifyAddonsChanged 推送 */
  | { kind: 'addons.state' } & AddonsStatePayload
  /** 设置页组件清单图标快照；与频繁变化的启停状态分开发送。 */
  | { kind: 'addons.icons'; icons: readonly { id: string; src: string }[] }
  /** #353 T04 附加组件基础设置区载荷（宿主权威）：设置页经
   *  addons.settingsGet 拉取；定义注册/成功保存/设置区开合后推送 */
  | { kind: 'addons.settingsState' } & AddonSettingsStatePayload
  /** #351 T02 附加组件装载指令（宿主 → 编辑器/设置页 webview）：内层为
   *  AddonPageDirective（addon.load/unload/fault/channel.reply）；URI 已按
   *  目标面板的 asWebviewUri 铸造，资源许可面随指令同步刷新。webview 侧
   *  装载器安装后经 addonPage.ready 上报，宿主按 desired 幂等推送 */
  | { kind: 'addonPage.directive'; directive: import('./addonPage').AddonPageDirective }
  | { kind: 'addonSettings.resourceState'; addonId: string; generation: number; snapshot: SettingsResourceSnapshot }
  | { kind: 'addonSettings.toolState'; addonId: string; generation: number; request: number; reply: ToolReply }
  /** T07（#356）输入行为状态下发（宿主 → 编辑器 webview）：行为顺序
   *  覆盖与逐项开关的持久状态（shared/addonBehaviors 的 state 形态）。
   *  webview 重载（addonPage.ready）与宿主状态变化时推送；null = 无
   *  用户覆盖（全新默认态） */
  | { kind: 'addon.behaviors.state'; state: import('./addonBehaviors').AddonBehaviorStateStore | null }
  | { kind: 'addon.suggestions.state'; preferences: SuggestionPreferences }
  | { kind: 'addons.suggestions'; entries: SuggestionDescriptor[]; preferences: SuggestionPreferences; failed?: boolean; orderRequestId?: string }
  /** #476 行为禁用态广播（宿主 → 编辑器与设置 webview）：SDK
   *  behaviorState 面的数据源（disabled 完整键集 + 组件运行态表——
   *  AddonBehaviorEnabledStateBroadcast）。面板 ready 对账、组件启停与
   *  行为开关落库后推送；编辑器面板与设置面板同拍同形 */
  | { kind: 'addon.behaviorEnabledState'; state: import('./addonBehaviors').AddonBehaviorEnabledStateBroadcast }
  /** #359 T10 组件命令目录（宿主 → webview）：当前全部在场组件命令表
   *  （设置页快捷键分页合并展示与冲突检查的消费面；编辑器面板不消费）。
   *  设置页经 addons.commandCatalogGet 拉取，宿主目录变化后主动推送 */
  | { kind: 'addons.commandCatalog'; commands: import('./addonCommands').AddonCommandReport[] }
  /** T08（#357）行为冲突管理载荷（宿主 → 设置页 webview）：behaviors 为
   *  全部在场组件上报的注册行为表（AddonBehaviorInfo 数组，按完整键稳定
   *  排序）；state 为用户覆盖（order/disabled，null = 无覆盖默认态）——
   *  有效序由两端共用纯函数计算。notice 为最近一次写操作的结局提示（无
   *  待呈现提示时缺省，常规推送不残留） */
  | {
    kind: 'addons.behaviors'
    /** 仅调序写入应答回传；旧调用、开关及常规广播缺省。 */
    orderRequestId?: string
    behaviors: import('./addonBehaviors').AddonBehaviorInfo[]
    state: import('./addonBehaviors').AddonBehaviorStateStore | null
    notice?: { kind: 'saved' | 'save-failed' }
  }
  /** #474 行为管理视图状态（宿主 → 设置页 webview）：当前页码与积木查询树
   *  的用户级持久快照（跨重启 globalState；view 为 null = 无存储默认态）。
   *  设置页装载经 addons.behaviorsViewGet 拉取一次；写入经
   *  addons.behaviorsViewSet——webview 自持权威，宿主不推送变化 */
  | { kind: 'addons.behaviorsView'; view: { page: number; query: BehaviorQueryFilter | null } | null }
  /** #359 T10 组件命令执行指令（宿主 → 编辑器 webview）：命令面板/宿主
   *  侧命令入口转发到活动面板执行（webview 按命令声明的生效模式复核后
   *  调组件回调；快捷键入口在 webview 本地分支直接执行不经本消息） */
  | { kind: 'addonCommand.execute'; commandId: string }
  /** #358 T09 渲染提供者生效表（宿主 → 编辑器 webview，广播）：候选与
   *  逐语言生效提供者的权威判定（确定性默认序 + 用户首选；形态与守卫
   *  的单一事实源在 shared/addonRenderers）。面板 ready 与表内容变化时
   *  幂等推送；webview 等值跳过 */
  | { kind: 'addonRenderers.table'; table: import('./addonRenderers').AddonRenderersTablePayload }
  /** #541 T01 附加组件粘贴规则有效快照（宿主 → 编辑器 webview，广播）：
   *  enable 生命周期登记的规则经确定性排序后的当前有效集（version 单调、
   *  内容等值不递增；形态与守卫的单一事实源在 shared/addonPasteRules）。
   *  面板 ready 与快照变化时推送；停用/故障/代次结束的撤回同样经新快照
   *  广播——webview 侧旧版本快照迟到不回退 */
  | { kind: 'addonPasteRules.snapshot'; snapshot: import('./addonPasteRules').AddonPasteRulesSnapshot }
  | { kind: 'addonCallouts.snapshot'; snapshot: CalloutRegistrySnapshot; saved?: boolean }
  /** #546 T07 主题目录状态（宿主 → 设置页 webview）：组件主题目录 + 唯一
   *  首选与可用性（形态与守卫的单一事实源在 shared/addonThemes）。设置页
   *  经 addons.themesGet 拉取；目录/首选/可用性变化后主动推送，webview 等
   *  值跳过 */
  | { kind: 'addons.themesState' } & import('./addonThemes').AddonThemesStatePayload
  | { kind: 'addons.editorThemes'; themes: readonly EditorThemeEntry[] }
  | { kind: 'addonRenderers.preview'; requestId: string; addonId: string; rendererId: string; generation: number; language: string; code: string }
  | { kind: 'addons.diagramPreviewResult'; requestId: string; svg?: string }
  /** #546 T07 页面明暗环境（宿主 → 编辑器 webview）：VSCode 实际生效主题
   *  四态的两轴投影（亮色高对比不为暗）。宿主事件驱动推送（重复值不广播）
   *  + 面板 ready 直发；webview 侧先更新缓存再分发 SDK 订阅 */
  | { kind: 'addonThemeEnvironment.changed'; env: import('./addonThemes').AddonThemeEnvironment }
  /** #656（T05）Callout 自定义类型输入回执：type 为规范化小写标识；
   *  取消输入 = null（webview 侧零编辑）。reqId 与
   *  callout.typeInput.request 配对（webview 侧重验执行上下文后消费） */
  | { kind: 'callout.typeInput.result'; sessionId: string; reqId: number; type: string | null }

export const ADDON_ICON_MAX_BYTES = 512 * 1024

/** #350 T01 附加组件状态载荷（addons.state 消息体；形态与守卫的单一
 * 事实源在 shared/addonIdentity 的 AddonStatusEntry） */
export interface AddonsStatePayload {
  /** 宿主当前提供的稳定 API 版本（1.1.0 起随本体发行） */
  apiVersion: string
  /** API 是否仍处草案期（未发行、无兼容承诺）——1.1.0（2026-10-16）起随本体发行，恒为 false */
  draft: false
  /** 发现/注册协调合并后的组件状态列表（官方在前，其余按 ID 排序） */
  addons: readonly AddonStatusEntry[]
  /** #351 T02 当前打开的组件设置页（组件 ID；无打开项为 null——权威在
   *  宿主 runtime，面板销毁/关闭/故障后终结；设置页分页据此渲染挂载区） */
  openAddonSettingsPage?: string | null
  /** #353 T04 基础设置区当前打开的组件（组件 ID；无打开项为 null——
   *  定义驱动的平台控件区，停用与故障后保留） */
  openAddonSettings?: string | null
}

/** #353 T04 单组件设置区载荷（定义 + 两层值与来源 + 开关两层） */
export interface AddonSettingsAreaPayload {
  addonId: string
  /** 展示名（displayName 回退 id） */
  label: string
  /** 故障暂停（自定义页撤下；定义与基础控件保留） */
  faulted: boolean
  faultReason?: string
  /** 自定义设置页可装载（已登记入口且非 faulted） */
  hasCustomPage: boolean
  /** 功能开关两层显式与生效（ADR Q21：开关同样支持两层） */
  enabled: {
    effective: boolean
    /** 用户默认层显式值（null = 未写过） */
    userExplicit: boolean | null
    /** 工作区层显式值（null = 未覆盖）；无工作区恒 null */
    workspaceExplicit: boolean | null
    /** 生效来源（default = 无显式偏好，默认启用） */
    source: 'default' | 'user' | 'workspace'
  }
  /** 平台基础控件数据源（注册序；shape 单一事实源 shared/addonSettings） */
  definitions: readonly import('./addonSettings').AddonSettingDefinition[]
  /** #472 组声明（声明序；定义的 group 字段引用此表键。可选——无组声明
   *  的旧载荷缺省容忍，渲染侧保持既有平铺） */
  groups?: readonly import('./addonSettings').AddonSettingGroup[]
  /** 定义键 → 生效值 / 两层显式值（仅当显式且通过当前定义校验时下发）/
   *  生效来源 */
  values: Readonly<Record<string, {
    effective: import('./addonSettings').AddonSettingValue
    user?: import('./addonSettings').AddonSettingValue
    workspace?: import('./addonSettings').AddonSettingValue
    source: import('./addonSettings').AddonSettingSource
  }>>
}

/** #353 T04 附加组件基础设置区载荷（addons.settingsState 消息体） */
export interface AddonSettingsStatePayload {
  /** 宿主当前提供的稳定 API 版本（1.1.0 起随本体发行） */
  apiVersion: string
  /** API 是否仍处草案期（未发行、无兼容承诺）——1.1.0（2026-10-16）起随本体发行，恒为 false */
  draft: false
  /** 设置区当前打开的组件（无打开项为 null） */
  open: string | null
  /** 是否存在工作区（无工作区时「当前工作区」标签禁用） */
  hasWorkspace: boolean
  /** 打开组件的设置区载荷（open 非 null 且组件在场；已注销为 null） */
  addon: AddonSettingsAreaPayload | null
  /** #351 T02 当前装载的组件自定义设置页（挂载区可见性——设置区内） */
  openAddonSettingsPage?: string | null
  /**
   * 操作结局提示：保存/清除的应答推送携带（失败不虚报的 UI 依据——
   * 页面据 kind 组句显示）；常规状态推送不带（页面清空提示）
   */
  notice?: {
    kind: 'saved' | 'save-failed'
    /** save-failed 的原因码（页面 i18n 组句；rejected = 代次已终结的迟到调用） */
    reason?: 'unknown-key' | 'invalid-value' | 'no-workspace' | 'store-write-failed' | 'rejected'
    keys?: readonly string[]
    scope?: 'user' | 'workspace'
  }
}

/** P2-04（#281）目标编辑端口推送事件（refEdit.push 载荷）：B 会话对虚拟
 *  面板 send 出站的编辑通道子集——与根面板同构的同步语义（init 装载 /
 *  ack 确认 / 外部增量 / 全文重同步 / 暂停通知），不含 locale/settings 等
 *  面板级消息。P2-11（#288）起资源回包同信封定向回推（image.result /
 *  image.invalidate / image.paste.result / refresh.invalidated）——B 会话
 *  的资源结果按 portId 路由到嵌入实例，不广播根面板（reqId 空间隔离，
 *  不与 A 面板或其他 B occurrence 的管理器撞号）。#381 T06 起双链联想
 *  回包与失效信号同信封（wikilink.query.result / heading / block /
 *  block.accept.result 与 wikilink.invalidate）——B 内候选会话的迟到守卫
 *  （reqId+generation+会话三重）在 webview 实例侧，信封只保证定向回推
 *  到来源端口。 */
export type RefEditHostEvent = Extract<
  HostToWebview,
  | { kind: 'init' }
  | { kind: 'edit.ack' }
  | { kind: 'doc.changed' }
  | { kind: 'doc.resync' }
  | { kind: 'session.suspended' }
  | { kind: 'image.result' }
  | { kind: 'image.invalidate' }
  | { kind: 'image.paste.result' }
  | { kind: 'refresh.invalidated' }
  | { kind: 'wikilink.query.result' }
  | { kind: 'wikilink.heading.query.result' }
  | { kind: 'wikilink.block.query.result' }
  | { kind: 'wikilink.block.accept.result' }
  | { kind: 'wikilink.invalidate' }
  | { kind: 'linkIcon.web.result' }
  | { kind: 'linkIcon.local.result' }
>

/** webview → 宿主消息；真实编辑器的页面桥填入 HTML 装载和脚本启动身份。 */
export type WebviewToHost = WebviewMessage & { pageId?: string; bootId?: string }

type WebviewMessage =
  | RendererRequest
  | { kind: 'paste.preferences.set'; reqId: number; preserveFormatting: boolean }
  | WorkspaceFilesRequest
  /** #543 T03 附加组件文档打开与定位请求（页面级——views 面 openDocument
   *  的宿主投递形态）：来源实例文档 URI 由 webview 视图注册表按
   *  sourceInstanceId 解析（组件请求不携带来源身份——不按宿主活动标签
   *  猜测来源，也不接受作者伪造）；面板身份（sessionId/docUri）由
   *  webview 侧传输层注入，宿主按本面板校验。宿主解析目标
   *  （vaultLink 同一解析器）、打开（md=openWith 重显 / text=原生编辑器）
   *  与定位（view.locate 管线），以 addonDocNav.result 回执 */
  | {
      kind: 'addonDocNav.request'
      sessionId: string
      docUri: string
      /** 面板内请求序号（回执配对；webview 侧在途表键） */
      reqId: number
      addonId: string
      generation: number
      /** 来源实例目标文档 URI（注册表值——非作者载荷） */
      sourceDocUri: string
      sourceInstanceId: string
      /** 目标路径（来源文档目录相对；空串 = 同文件锚点） */
      target: string
      /** 定位描述（互斥三形态；缺省仅打开） */
      locate?: AddonDocNavLocate
    }
  | { kind: 'addonDocNav.cancel'; sessionId: string; docUri: string; reqId: number }
  /** webview 脚本加载完成，请求 init。
   *  已知限制（C-8）：ready 与 init 之间的毫秒级窗口内到达的 doc.changed
   *  会被未 ready 面板丢弃——装载以 init 全文为准，内容不丢；仅当窗口内
   *  版本推进且 init 竞态落后时理论可见，宿主按事件序串行发送可缓解 */
  | { kind: 'ready' }
  | { kind: 'panel.hibernate.probe.ack'; probeId: number; canHibernate: boolean }
  | { kind: 'panel.hibernate.commit.ack'; probeId: number }
  | { kind: 'panel.hibernate.cancel.ack'; probeId: number }
  | { kind: 'panel.input.busy'; probeId: number }
  | { kind: 'panel.input.idle'; probeId: number }
  | { kind: 'keybindings.get' }
  | { kind: 'keybindings.set'; id: string; bindings: string[]; replaceConflicts: boolean; requestId: number }
  | { kind: 'keybindings.reset'; id: string; replaceConflicts: boolean; requestId: number }
  | { kind: 'keybindings.resetAll'; requestId: number }
  | { kind: 'keybindings.execute'; id: string }
  /** #141 工具栏双态切换按钮：请求宿主切换到目标模式（live↔reading，
   *  宿主复用 runViewSwitch 的编排与模式记忆；源码路径不经本消息——
   *  右上角三态命令是源码唯一入口）。target=另一态由 webview 按当前
   *  viewMode 求值，宿主不再推导（多面板场景活动面板与本面板一致时
   *  按钮才可点，显式目标消除歧义） */
  | { kind: 'view.switch.request'; target: 'live' | 'reading' }
  /** 编辑请求：seq 会话内单调递增；baseVersion 为发送方自认的权威版本 */
  | {
      kind: 'edit.request'
      sessionId: string
      docUri: string
      seq: number
      baseVersion: number
      changes: SerChange[]
      paste?: PasteStage
      /** 同一页面代次内的键入段号。只标记键入，不携带宿主历史步数。 */
      typingSegment?: number
      /** T03（#352）可选来源与原子操作归属元数据：公开编辑 API（T06）的
       *  提交通道携带；旧调用缺省不携带，行为不变。经真实写回/回流确认后
       *  由宿主按 ack version 对位归属（DocumentSession.onEditAttributed）。
       *  T06（#355）起接受数组形态（EditOriginList）：仅「同组未提交合并」
       *  ——原子修饰与随后并入的 joinPrevious 修饰在页面出站层合成一笔
       *  WorkspaceEdit 时出现，首项恒为组首原子操作，逐次来源记录保留 */
      origin?: EditOriginMeta | EditOriginList
    }
  /** 撤销/重做请求：作用于宿主 TextDocument 权威历史（探索笔记 03 §4） */
  | { kind: 'history.request'; op: 'undo' | 'redo' }
  /** #656（T05）Callout 自定义类型输入请求（宿主 showInputBox 现有输入
   *  框架的 webview 发起形态）：宿主弹输入框（空白/非单标识符给本地化
   *  提示，不写半个声明），以 callout.typeInput.result 回执（取消 =
   *  type:null 零编辑）。current 为当前类型预填值（普通正文缺省空串） */
  | { kind: 'callout.typeInput.request'; sessionId: string; docUri: string; reqId: number; current: string }
  /** 请求宿主回发全文重同步（外部变更与本地状态无法安全对齐时） */
  | { kind: 'sync.request' }
  /** 冲突/暂停时的本地全文快照上报：宿主保存供用户取回未确认输入 */
  | { kind: 'conflict.report'; sessionId: string; docUri: string; version: number; revision: number; text: string;
      /** 仅空白表格格 IME 暂缓：快照仍含未提交候选文本；结束时显式清除。 */
      compositionPending?: boolean }
  /** 空白格组合候选的 LF 增量：首笔 conflict.report 已提供全文基线。 */
  | { kind: 'composition.changed'; sessionId: string; docUri: string; revision: number; changes: SerChange[] }
  /** 测试钩子（#21）：编辑事务结束后立即关闭面板，检验快照与关闭竞争。 */
  | { kind: 'sync.test.close'; sessionId: string; docUri: string }
  /** 暂停横幅按钮动作：copy = 请求宿主复制未确认输入；resume = 请求恢复（重新同步） */
  | { kind: 'conflict.action'; sessionId: string; docUri: string; action: 'copy' | 'resume' }
  // ---- P2-04（#281）目标编辑端口：嵌入内部 Live 与宿主 B 会话的绑定与
  // 编辑通道。根面板身份（panelSessionId/panelDocUri = A 的会话）用于认证
  // 与生命周期；portId 是 B 会话上的虚拟面板身份（出站消息的目标戳记）。
  // 宿主从已确认的来源租约绑定 B：fsPath 必须是该面板成功送达且被该
  // occurrence watch 固定的目标——拒绝前端自报任意 URI 与释放后的迟到
  // 消息（portId 失配即丢弃）。
  /** 请求绑定目标编辑端口（可见且内部 Live 的嵌入实例） */
  | {
      kind: 'refEdit.bind'
      panelSessionId: string
      panelDocUri: string
      fsPath: string
      occurrence: string
      reqId: number
    }
  /** 释放目标编辑端口（切回 Reading / 嵌入离屏 / 实例销毁） */
  | {
      kind: 'refEdit.unbind'
      panelSessionId: string
      panelDocUri: string
      portId: string
      fsPath: string
    }
  /** 编辑通道出站：edit.request / conflict.report / composition.changed /
   *  history.request / sync.request / conflict.action（资源与双链联想消息
   *  经同通道入站——形态见 RefEditClientMessage） */
  | {
      kind: 'refEdit.message'
      panelSessionId: string
      panelDocUri: string
      portId: string
      fsPath: string
      message: RefEditClientMessage
    }
  /** 保存目标 B（焦点在嵌入内时的 Ctrl+S 与头部保存入口共用） */
  | {
      kind: 'refEdit.save'
      panelSessionId: string
      panelDocUri: string
      portId: string
      fsPath: string
    }
  /** P2-05（#282）显式关闭意图开始：统一检查目标 B 最新状态（关闭按钮 /
   *  Esc / 删除活跃引用三径共用；intent 为观测与收尾分派用）。宿主回
   *  refEdit.close.state */
  | {
      kind: 'refEdit.close.query'
      panelSessionId: string
      panelDocUri: string
      portId: string
      fsPath: string
      intent: 'close' | 'escape' | 'delete'
      reqId: number
    }
  /** P2-05（#282）用户确认后的关闭动作执行：save = 保存并关闭；discard =
   *  丢弃修改并关闭（文档级回滚）。confirmedVersion 为用户确认基线（模态
   *  最新已知版本）——宿主执行前比对 B 当前版本，不一致回 stale 重新确认，
   *  不得用旧确认丢弃新修改。宿主回 refEdit.close.result */
  | {
      kind: 'refEdit.close.execute'
      panelSessionId: string
      panelDocUri: string
      portId: string
      fsPath: string
      action: 'save' | 'discard'
      confirmedVersion: number
      reqId: number
    }
  /** P2-12（#289）冲突三项「对比并解决」：请求宿主创建承载当前未提交
   *  输入的临时副本（untitled）并打开 VSCode 原生对比页（左=临时副本、
   *  右=真实 B）。text 为嵌入实例当前全文快照（webview 侧唯一权威来源，
   *  宿主不回查）。宿主回 refEdit.conflictCompare.result；对比页交互由
   *  宿主管理，扩展不自建解决界面 */
  | {
      kind: 'refEdit.conflictCompare'
      panelSessionId: string
      panelDocUri: string
      portId: string
      fsPath: string
      text: string
    }
  /** view.locate 送达确认（#163 验收反馈）：webview 应用定位后原样回发
   *  消息 offset——宿主只补发「从未送达」的定位意图（面板重载竞态兜底），
   *  已送达的定位交给 webview 持久化锚点恢复，历史程序定位不再重播 */
  | { kind: 'view.locate.ack'; offset: number; locateId?: number }
  /** T03（#623）选区回报（pdfExport.selection.request 的应答；requestId
   *  对账）。ranges 为归一化非空选区（from<to，LF 坐标，按文档顺序）；
   *  阅读模式恒空——阅读无选区交互语义（宿主按 viewMode 给出对应提示） */
  | {
      kind: 'pdfExport.selection.report'
      requestId: number
      viewMode: 'live' | 'reading'
      ranges: Array<{ from: number; to: number }>
    }
  /** 视图诊断回报 */
  | {
      kind: 'view.state'
      diagnostics?: DiagnosticSnapshot
      text: string
      docLength: number
      lineCount: number
      renderedLines: number
      /** 面板是否处于暂停写回状态（#4；可选字段向后兼容） */
      suspended?: boolean
      /** .cm-content 内全部元素数（#5 视口渲染 DOM 有界性观测） */
      contentDomCount?: number
      /** DOM 中标题行数（直接装饰渲染结果） */
      headingLineCount?: number
      /** 第一个源码态（活动）标题行的 DOM 文本 */
      headingActiveText?: string
      /** 第一个隐藏标记态（非活动）标题行的 DOM 文本 */
      headingHiddenText?: string
      /** 当前视图首个一级标题的实际字号（px；真实宿主样式回归观测） */
      headingFontPx?: number
      /** 当前视图模式（#6；缺省 live，向后兼容） */
      viewMode?: 'live' | 'reading'
      /** live 光标主位置（UTF-16 offset；#6 锚点恢复观测） */
      selectionOffset?: number
      selectionHead?: number
      selectionAssoc?: number
      /** Live 绘制视口中心对应的源码行号（真布局时可用）。 */
      liveViewportCenterLine?: number
      /** Live 实际滚动像素；与中心源码行对拍，暴露重排后像素坐标失真。 */
      liveScrollTopPx?: number
      /** webview 实际运行时能否使用词级分段器（#88）。 */
      wordSegmenter?: boolean
      /** webview 实际运行时 CSP 是否放行 WebAssembly 编译（#241 评审修复：
       *  8 字节空模块同步编译探针——jieba wasm 实例化的 CSP 前置条件，
       *  在真实宿主 webview 内验证，词法断言之外的行为级证据） */
      wasmCompile?: boolean
      /** webview 实际生效的词级分词引擎（#239 端到端观测）：engine=jieba
       *  且 globalStorage 资源在 webview 内动态装载成功后为 'jieba'；未装
       *  /装载中/装载失败回退时恒 'builtin'——真宿主 webview 资源服务
       *  （localResourceRoots 许可面）覆盖 globalStorage 的回归断言证据 */
      jiebaEngine?: 'builtin' | 'jieba'
      /** 阅读容器内块元素数（#6；#7 起为挂载块数，屏外块不创建） */
      readingBlockCount?: number
      /** 当前阅读锚点块的源 start（源码位置锚点，非滚动百分比） */
      readingAnchorStart?: number
      /** 阅读块模型总数（#7：全文切块结果，与挂载无关） */
      readingTotalBlocks?: number
      /** 阅读挂载块数（#7：当前窗口内真实创建的块） */
      readingMountedBlocks?: number
      /** 阅读容器内全部元素数（#7 DOM 有界性观测，含 spacer） */
      readingContentDomCount?: number
      /** 阅读全文解析累计次数（#7：滚动不得使其增长） */
      readingParseCount?: number
      /** 阅读视图是否虚拟化（#7：false 为无布局回退全量渲染） */
      readingVirtualized?: boolean
      /** 锚点块元素顶部位置（#7：px；锚点块未挂载时为估计位置） */
      readingAnchorTopPx?: number
      /** 阅读容器滚动位置与内容总高（#7：px） */
      readingScrollTopPx?: number
      readingScrollHeightPx?: number
      /** 阅读容器内查找命中块元素数（#241 验收回归观测：块级命中高亮的
       *  绘制层证据——状态级 total 不保证 DOM 类落地；仅 reading 模式上报，
       *  旧 webview 缺省） */
      readingFindHitBlocks?: number
      /** 阅读容器内 <br> 元素数（#423 宽松换行的绘制层证据：段内单换行
       *  渲染为 br 与否的直接 DOM 观测——渲染语义正确不保证换行可见；
       *  仅 reading 模式上报，旧 webview 缺省） */
      readingBrCount?: number
      /** 稳定样式契约探针（#6 内部测试 CSS 验证入口）：目标元素不存在时字段为 null */
      cssProbe?: CssProbeReport
      /** live 侧语法装饰统计（#8 双视图语义一致性观测；装饰集合级计数，非 DOM） */
      liveSyntax?: LiveSyntaxProbe
      /** #42：网格 DOM 与活动格、#43 抓手的真实宿主观测 */
      tableGrid?: { visibleRows: number; selectedRowIsGrid: boolean; selectedRowCells: string[]; rowHandles: number }
      /** reading 侧渲染语义统计（#8 双视图语义一致性观测；小文档全量挂载时有效） */
      readingSyntax?: ReadingSyntaxProbe
      /** live 视口内链接 span 数（#10；间接装饰渲染结果，限于视口） */
      liveLinkCount?: number
      /** live 视口内图片 widget 数（#10） */
      liveImageCount?: number
      /** live 视口内双链数（#11；范围外 widget 与范围内 mark 共用类名） */
      liveWikilinkCount?: number
      /** #59：live 视口内公式渲染数（范围外 KaTeX widget 与降级 span 共用类名） */
      liveMathCount?: number
      /** #59：阅读挂载块内公式数（KaTeX span / 降级 span） */
      readingMathCount?: number
      /** #60：live 视口内 mermaid 容器数（渲染 widget 与降级态共用类名） */
      liveMermaidCount?: number
      /** #60：阅读挂载块内 mermaid 容器数（渲染 / 降级态共用类名） */
      readingMermaidCount?: number
      /** 阅读挂载块内链接数（#10；屏外块不创建，无 DOM） */
      readingLinkCount?: number
      /** 阅读挂载块内图片数（#10） */
      readingImageCount?: number
      /** 阅读挂载块内双链数（#11；markdown-it 渲染的 a.vsidian-wikilink） */
      readingWikilinkCount?: number
      /** 图片槽位状态计数（#10：当前视图内 loading/loaded/error） */
      imageStates?: ImageStateCounts
      /** 图片条目明细（#201：失效/版本刷新链路断言载体，直连外链除外） */
      imageEntries?: ImageEntryProbe[]
      /** 图片槽位探针（#208）：当前视图内活跃槽位的最终 src 与解码尺寸
       *  ——同名图片外部替换后刷新是否真换字节的绘制层证据（src 换新 +
       *  naturalWidth 变化 = 浏览器实际解码了新地址的字节；旧 webview 缺省） */
      imageProbe?: ImageSlotProbe[]
      /** 查找会话观测（#14）：首次打开后回报（未打开过时缺省） */
      find?: FindSessionProbe
      /** #238 选词会话观测（选项条在场态与三开关；旧 webview 缺省） */
      occurrence?: OccurrenceProbe
      /** 当前生效设置快照（#33 起缓存宿主下发的值；#34 行号等设置的观测面） */
      settings?: SettingsPayload
      /** #34 行号栏观测（设置开关态与视口内渲染结果；旧 webview 缺省） */
      lineGutter?: LineGutterProbe
      /** #32 排版一致性探针（两模式基础排版对照采样；旧 webview 缺省） */
      typography?: TypographyProbe
      /** 绘制层探针（P0 回归）：正文可见性与 CM6 注入样式存活观测 */
      paint?: PaintProbe
      /** 右侧栏观测（#53；布局态与绘制层证据，旧 webview 缺省） */
      sidebar?: SidebarProbe
      /** 大纲观测（#54；面板态、绘制层证据与标题序列，旧 webview 缺省） */
      outline?: OutlineProbe
      /** 反链面板观测（#197；面板态、四态实值与绘制层证据，旧 webview 缺省） */
      backlinks?: BacklinksProbe
      /** 出链面板观测（出链面板批次；面板态、四态实值与绘制层证据，旧 webview 缺省） */
      outlinks?: OutlinksProbe
      /** #140 Popover 改版：frontmatter 属性编辑浮层是否打开（旧 webview 缺省） */
      fmPopoverOpen?: boolean
      /** #218 悬停预览观测：浮层开闭、内容态（loading/content/error）、
       *  目标标识（成功为根内相对路径）与内容块数（旧 webview 缺省）。
       *  #220 新增：fm 属性区三态（none=无属性区/非全文范围，collapsed/
       *  expanded=全文引用的折叠态）与 imageSrcs（浮层内已应用 src 的图片
       *  地址——B 身份资源解析的观测面；字段可选，旧 webview 缺省） */
      hoverPreview?: {
        open: boolean
        state: 'loading' | 'content' | 'error'
        note: string
        blocks: number
        /** #337 起 'pdf' 标记 PDF 载荷形态（导航选择器 kind） */
        scope: 'full' | 'heading' | 'block' | 'pdf' | ''
        fm?: 'none' | 'collapsed' | 'expanded'
        imageSrcs?: string[]
        /** #243 引用内部虚拟窗口与解析观测；旧 webview 缺省。 */
        viewStats?: {
          totalBlocks: number; mountedBlocks: number; contentDomCount: number
          parseCount: number; virtualized: boolean; maxMountedBlocks: number
          mountedEver: number; unmountedEver: number
        } | null
        /** #337（P3-05）PDF 渲染观测：phase（idle=非 PDF 形态或未装载）、
         *  当前页/总页数、canvas 实际绘制尺寸（绘制层断言面——非 DOM
         *  存在性）、错误分态与请求页码；旧 webview 缺省 */
        pdf?: HoverPreviewPdfProbe
        /** #344（P3-12 收口）text 视图观测（null = 非 text 形态/未装载）：
         *  textStats（DOM 常驻受视口约束）与首个内联着色 span 的计算色
         *  （rgb(…)；无 token 为 ''）——「用户看到的颜色」级集成断言面；
         *  旧 webview 缺省 */
        text?: {
          renderedLines: number
          totalLines: number
          coloredSpans: number
          firstSpanColor: string
        } | null
      }
      /** #299 跳转目标提示观测：在场与路径文本（旧 webview 缺省）。 */
      targetTip?: {
        open: boolean
        text: string
      }
      /** #222 嵌入卡片观测：在场卡片逐枚的嵌入目标原文、状态
       *  （loading/content/error）、目标标识（成功为根内相对路径/失败为
       *  错误文案）、内容块数、语义范围、属性区三态与限高（旧 webview 缺省）。
       *  #223 起 host 区分容器（reading 块挂载 / live widget 挂载） */
      readingEmbed?: Array<{
        inner: string
        state: 'loading' | 'content' | 'error'
        note: string
        blocks: number
        scope: 'full' | 'heading' | 'block' | ''
        fm: 'none' | 'collapsed' | 'expanded'
        maxHeightPx: number
        host?: 'reading' | 'live'
        rootHost?: 'reading' | 'live' | 'hover' | 'addon'
        /** T06（#545）只读来源标记（组件容器挂载恒 true；旧 webview 缺省） */
        readOnly?: boolean
        /** #224 内容文本字符数（未保存修改推送后刷新可见性的观测面：
         *  目标内容变化 → textLen 变化；旧 webview 缺省） */
        textLen?: number
        /** P2-04 生效内部模式与编辑端口绑定态（#341 起 text 装载恒
         *  'reading'/false——只读边界；协议类型补记 probe 自 P2-04 起
         *  已携带的线上形态） */
        internalMode?: 'reading' | 'live'
        liveBound?: boolean
        /** #341（P3-09）text 视图虚拟化统计（markdown 装载为 null）：
         *  totalLines = 窗口内总行数（#range 硬窗口时即窗口行数——窗口外
         *  不进载荷），renderedLines = 当前 DOM 常驻行数（受视口约束）；
         *  旧 webview 缺省 */
        textStats?: { renderedLines: number; totalLines: number } | null
        /** #344（P3-12 收口）text 视图绘制层观测（markdown 装载为 null）：
         *  着色 span 计数与首个着色 span 的计算色（rgb(…)；无 token 为
         *  ''）——「用户看到的颜色」级集成断言面；旧 webview 缺省 */
        textPaint?: { coloredSpans: number; firstSpanColor: string } | null
        /** #243 引用内部虚拟窗口与解析观测；旧 webview 缺省。 */
        viewStats?: {
          totalBlocks: number; mountedBlocks: number; contentDomCount: number
          parseCount: number; virtualized: boolean; maxMountedBlocks: number
          mountedEver: number; unmountedEver: number
        } | null
        /** P2-05 关闭确认模态观测（该嵌入发起的退出意图）：none = 无模态 /
         *  open = 模态在场 / stale = 确认期间目标被修改需重新确认；旧
         *  webview 缺省。 */
        closeDialog?: 'none' | 'open' | 'stale'
        /** P2-05 发起退出意图的径（模态/挂起期间观测）；旧 webview 缺省。 */
        closeIntent?: 'close' | 'escape' | 'delete' | ''
        /** P2-12 冲突选择态（none = 非暂停 / open = 三项在场 / collapsed =
         *  已取消收起）；旧 webview 缺省。 */
        conflictChoice?: 'none' | 'open' | 'collapsed'
        /** P2-12 「对比并解决」在途（防重入观测）；旧 webview 缺省。 */
        conflictComparePending?: boolean
        /** P2-12 对比打开失败的就地提示在场；旧 webview 缺省。 */
        conflictNotice?: boolean
        /** #338（P3-06）PDF 视图观测（pdf 载荷卡）：phase/page/totalPages/
         *  mountedPages/canvasBytes/nonWhiteRatio——非 pdf 卡缺省。
         *  #339 追加 zoom/textLayerPages/linkAnnotations（旧 webview 缺省）。 */
        pdf?: ReadingEmbedPdfProbe | null
      }>
      /** #223 Live 嵌入显隐观测：嵌入表逐枚的源码显形态（目标原文、行号、
       *  光标/选区是否触及源码区间——selectionTouchesRange 语义；旧 webview
       *  缺省为空数组） */
      liveEmbedReveal?: Array<{ inner: string; line: number; revealed: boolean }>
      /** #351 T02 附加组件页面装载器观测（编辑器页装载器安装后才有值；
       *  活跃代次/授权样式表/释放历史与拒收计数——旧 webview 缺省） */
      addonPage?: import('./addonPage').AddonLoaderStats
      /** T07（#356）输入行为 runtime 观测（编辑器页装配后才有值）：
       *  注册清单/宿主状态/链执行轨迹与计数——旧 webview 缺省 */
      addonBehaviors?: import('./addonBehaviors').AddonBehaviorRuntimeStats
    }
      /** 阅读视图性能探针回报（#7）：滚动往返期间的挂载/回收与解析观测 */
  | {
      kind: 'reading.perf.report'
      scrollRounds: number
      totalBlocks: number
      baseline: ReadingPerfSnapshot
      afterScroll: ReadingPerfSnapshot
      /** 探针全程的全文解析次数（滚动不得使其增长；装载时为 1 起） */
      parseCount: number
      /** 探针期间出现过的最大挂载块数（窗口有界性） */
      maxMountedBlocks: number
      /** 非阅读模式下执行探针时为 false（探针未执行） */
      ok: boolean
    }
  /** 链接前置图标：网络站点图标请求（只读交互，不进 edit.request 通道）。
   *  只上报归一 origin（协议//主机[:端口]——不含笔记内路径/查询/锚点），宿主
   *  按站点 origin 根页 HTML 发现站点图标并抓取，受 link.icons 与
   *  link.webIcons 门控（关闭态拒绝且中止在途，零 HTTP/DNS）。结果经
   *  linkIcon.web.result 回来源面板。 */
  | {
      kind: 'linkIcon.web.resolve'
      sessionId: string
      docUri: string
      reqId: number
      /** 站点 origin（不含 path/query；宿主仍仅取 origin 作为抓取/缓存键） */
      url: string
      /** 请求时的明暗主题极性（缺省时由宿主按当前 VS Code 主题兜底） */
      theme?: 'light' | 'dark'
    }
  /** 链接前置图标：本地无后缀目标 stat 请求（只读交互）。宿主按既有
   *  classifyLinkTarget / planVaultLinkPath 语境解析并 stat 区分真实目录/文件
   *  （仅返回 kind + 文件名）。sourceDocUri 为悬停浮层/嵌入只读内容来源 B
   *  （宿主按 documentSession 已授权来源集合校验，不接受任意路径）。结果经
   *  linkIcon.local.result 回来源面板。 */
  | {
      kind: 'linkIcon.local.resolve'
      sessionId: string
      docUri: string
      reqId: number
      href: string
      wikilink?: boolean
      sourceDocUri?: string
    }
  /** #10 链接跳转意图（#10）：webview 只上报原始 URI 与源位置，执行归宿主——
   *  URI 解析与路径拼接（含 Windows/远程语义）只在宿主侧进行。阅读视图
   *  单击、实时预览 Ctrl/Cmd+单击产生；href 为源文原样（未解码/未规范化）。
   *  #220 来源资源：悬停浮层内（B 文档 Reading 内容）点击的链接附
   *  sourceDocUri（B 的 fsPath，hover.result 成功回包送达过的目标）——宿主
   *  按 B 目录解析并执行；缺省 = 面板自身文档（主视图点击，向后兼容） */
  | {
      kind: 'link.activate'
      sessionId: string
      docUri: string
      href: string
      srcStart: number
      srcEnd: number
      /** #220 来源文档（悬停浮层内链接）；宿主侧与面板已送达的悬停目标比对，不匹配即丢弃 */
      sourceDocUri?: string
    }
  /** 双链跳转意图（#11）：与 link.activate 同通道语义，但目标是 Obsidian
   *  双链（按名/按路径在工作区内解析，非 URI）——分类走 wikilinkTarget
   *  而非 #10 的 URI 白名单。target 为 `[[` 与 `]]` 之间、`|` 之前的原文
   *  （未 trim；宿主解析自带规范化）。阅读视图单击、实时预览
   *  Ctrl/Cmd+单击产生；srcStart/srcEnd 覆盖整个 `[[…]]` 出现（阅读视图
   *  为所在块源锚点）。#220 sourceDocUri 语义与 link.activate 同（浮层内
   *  双链以 B 为来源解析） */
  | {
      kind: 'wikilink.activate'
      sessionId: string
      docUri: string
      target: string
      srcStart: number
      srcEnd: number
      /** #220 来源文档（悬停浮层内双链）；宿主侧与面板已送达的悬停目标比对，不匹配即丢弃 */
      sourceDocUri?: string
    }
  /** 图片资源解析请求（#10）：非 http(s) 直连的工作区图源经宿主解析为
   *  webview 可加载地址（reqId 会话面板内自增，对应 image.result）。
   *  #220 来源资源：悬停浮层内 B 文档的图片附 sourceDocUri（B 的 fsPath）
   *  ——宿主按 B 目录走同一 classifyImageTarget 白名单与 asWebviewUri 机制
   *  （会话守卫字段仍为面板自身文档；sourceDocUri 与已送达悬停目标比对，
   *  不匹配即丢弃）；缺省 = 面板自身文档。来源化请求不进会话解析缓存/
   *  在途去重表（浮层短生命周期；跨开缓存属 #224 有界缓存） */
  | {
      kind: 'image.request'
      sessionId: string
      docUri: string
      reqId: number
      src: string
      /** #220 来源文档（悬停浮层内图片） */
      sourceDocUri?: string
      /** 越界申请只来自 Markdown 图片。普通挂载只能查询，主动操作仍须宿主确认。 */
      access?: 'check' | 'request'
      /** 引用阅读的真实挂载实例，宿主用活动来源租约复核。 */
      occurrence?: string
    }
  /** #570（T05）HTML/CSS 资源 URL 解析请求：原生 HTML 的 srcset/媒体属性
   *  与文档样式 url()/@import/@font-face 的相对目标按**来源文档**解析为
   *  webview 可装载地址。会话守卫与 image.request 同款（就绪且 docUri 匹
   *  配）；sourceDocUri 语义同款（嵌入 B/C 身份，宿主与已读取的悬停/嵌入
   *  目标比对，不匹配即丢弃——不信任前端任意 URI）。reqId 为 webview 侧
   *  本消息种独立自增空间（路由按消息种隔离）。宿主侧解析复用同一
   *  classifyImageTarget 白名单与 asWebviewUri 机制（路径规则不建第二份） */
  | {
      kind: 'htmlResource.request'
      sessionId: string
      docUri: string
      reqId: number
      url: string
      /** 来源文档（嵌入/悬停 B/C 身份；缺省 = 面板自身文档） */
      sourceDocUri?: string
    }
  /** 图片周期核验（#201）：webview 活跃挂载图源（非直连）合并上报，宿主
   *  stat 对比版本表后对变化目标回发 image.invalidate（维持目标不响应）。
   *  由 webview 调度器驱动：间隔约 30 秒、无活跃槽位停止、面板恢复可见/
   *  收到 image.wake 立即触发 */
  | {
      kind: 'image.verify'
      sessionId: string
      docUri: string
      items: Array<{ src: string; state: 'loaded' | 'loading' | 'error'; reason?: string }>
    }
  /** 图片粘贴落盘（#161）：webview paste 拦截命中 image/* 剪贴板项后出站；
   *  mime 为 image/*、dataBase64 为严格 base64（上限见 IMAGE_PASTE_LIMITS），
   *  fileNameHint 可选（剪贴板文件的原始名，宿主判定合成名后决定沿用或
   *  时间戳命名）。宿主按设置解析目录 → 建目录 → 写盘，结果经
   *  image.paste.result 回来源面板（载荷形态照 diagram.export 的 base64
   *  先例） */
  | {
      kind: 'image.paste'
      sessionId: string
      docUri: string
      reqId: number
      mime: string
      dataBase64: string
      fileNameHint?: string
    }
  /** #208 手动刷新请求（工具栏刷新按钮/快捷键入口）：宿主清图片解析缓存、
   *  推进资源代次后以 refresh.invalidated 应答（reqId 配对）。会话守卫与
   *  image.request 同款（就绪且 docUri 匹配才放行）；只读交互，不写文档、
   *  不入撤销栈，暂停态同样放行 */
  | { kind: 'refresh.request'; sessionId: string; docUri: string; reqId: number }
  /** 悬停文档预览请求（#218，只读引用消息——**不进 edit.request 通道**）：
   *  webview 悬停 Reading 双链时请求宿主无副作用读取目标并以 hover.result
   *  回包（reqId 配对）。会话守卫字段（sessionId/docUri）与其余请求同款；
   *  请求身份契约：instanceId 为 webview 侧浮层视图实例标识（一次打开一个
   *  实例，重开换新 id——迟到回包据此丢弃）、sourceStart/sourceEnd 为父
   *  文档内引用区间的 LF 偏移（Reading 侧为所在块源锚点）、target 为 `[[`
   *  与 `]]` 之间 `|` 之前的原文（未 trim；宿主解析自带规范化）。#219 起
   *  普通本地 Markdown 链接接入：linkHref 存在时为 `<a>` 的 href 原文
   *  （阅读侧可能经 markdown-it normalizeLink 编码——宿主容错解码），宿主
   *  走普通链接解析（外部网页 webview 侧已预滤，宿主复核兜底）。只读交互：
   *  宿主只 openTextDocument+getText，不写文档、不建面板 */
  | {
      kind: 'hover.request'
      sessionId: string
      docUri: string
      reqId: number
      instanceId: string
      sourceStart: number
      sourceEnd: number
      target: string
      /** Stable card occurrence; request instanceId may change on remount. */
      occurrenceId?: string
      /** Child references use the delivered, still-watched parent occurrence. */
      source?: { parentInstanceId: string; sourceDocUri: string }
      /** #242 成功送达后保留来源，直到 watch 转交或显式 release。 */
      retainSource?: boolean
      /** 普通链接形态的 href 原文（#219；缺省 = 双链形态） */
      linkHref?: string
      /** #221 面板直接目标（反链/出链条目）：宿主快照携带的绝对 fsPath
       *  （± 锚点——标题原文或 ^块id，与 OutlinkItemPayload.anchor 同口径），
       *  存在时宿主不走 target/linkHref 文本解析与根内路径探测，直接按
       *  fsPath 读取并按锚点收窄范围。空串 fsPath = 断链出链条目（宿主回
       *  not-found 分态——条目仍可悬停显示失效占位）。target 字段此时为
       *  条目显示名（错误分态文案的取材） */
      directTarget?: { fsPath: string; anchor?: string }
      /** 左侧文件栏条目须由当前面板的宿主快照复核；不接受前端传路径。 */
      workspaceFileId?: string
      /** P2-03（#280，ADR-0011）刷新宽容：已打开实例重载（hover.invalidated
       *  changed 驱动的同实例重发 / 版本仲裁自愈重发）置 true——宿主锚点
       *  缺失不构成失败，回成功全文（range 退化为全文区间，无初始定位点）。
       *  首开不带本字段：锚点缺失仍 anchor-missing 分态（重开再验证原锚点） */
      anchorOptional?: boolean
      /** T05（#544）附加组件只读引用请求的来源覆盖：以来源实例（views 面
       *  instanceId）的目标文档为解析语境——R-U02：embed B 内的请求不误用
       *  父文档 A 的目录。sourceFsPath 为 webview 侧注册表记录的目标 fsPath
       *  （'main' 恒空串 = 面板文档自身，宿主按常规根请求处理）；宿主校验
       *  成员资格（本会话已送达目标集合），不接受任意 URI 接入无来源读取。
       *  与 source（子引用链）/linkHref/directTarget 互斥 */
      addonSource?: { instanceId: string; sourceFsPath: string }
    }
  /** 悬停目标订阅（#224 引用视图同步，只读消息）：webview 侧视图实例
   *  （浮层/嵌入卡片）成功装载目标后登记——宿主对该目标的文档修改与磁盘
   *  变化经 hover.invalidated 推送。fsPath 恒为 hover.result 成功回包送达
   *  的目标身份（webview 不自行解析路径）；instanceId 为视图实例标识
   *  （浮层 instanceId / 嵌入 entry 语义键）——同一目标多实例合并订阅
   *  （目标级推送），各实例独立释放（hover.unwatch 归零才退订） */
  | {
      kind: 'hover.watch'
      sessionId: string
      docUri: string
      fsPath: string
      instanceId: string
      sourceLeaseId?: string
    }
  /** 悬停目标订阅释放（hover.watch 的配对消息）：实例关闭/回收时释放其
   *  订阅；面板销毁由宿主侧整体释放（releaseSession），不依赖逐实例消息 */
  | {
      kind: 'hover.unwatch'
      sessionId: string
      docUri: string
      fsPath: string
      instanceId: string
    }
  | { kind: 'hover.source.release'; sessionId: string; docUri: string; sourceLeaseId: string }
  /** #340（P3-08）文本 token 请求（只读消息，**不进 edit.request 通道**）：
   *  webview 侧文本视图装载正文（或收到 appearance.changed 广播）后请求
   *  窗口内着色数据，应答经 hover.tokens（reqId+instanceId 双配对）。
   *  fsPath 必须为宿主已成功送达的目标（宿主按来源集合守卫——被攻陷
   *  webview 不能借本通道探测任意文件的内容侧信道）；version 为请求方
   *  当前装载正文版本——宿主按此配对，目标已推进则回 stale。beginLine/
   *  endLine 为 1-based 闭区间窗口（与装载载荷 textNav 一致），token 行
   *  坐标按窗口内相对行返回 */
  | {
      kind: 'hover.tokens.request'
      sessionId: string
      docUri: string
      reqId: number
      instanceId: string
      fsPath: string
      version: number
      beginLine: number
      endLine: number
    }
  /** #299 跳转目标提示轻量解析（只读消息，**不进 edit.request 通道**）：
   *  webview 侧「浮层不将现」的悬停场景请求宿主把目标解析为所属根内
   *  相对路径，应答经 hover.target.resolved（reqId 配对）。载荷三形态与
   *  hover.request 的目标解析口径同源（target 双链原文 / linkHref 普通
   *  链接 href / directTarget 面板直接目标）择一；**只解析不读正文**——
   *  宿主仅做路径解析与存在性探测（stat 级），不 openTextDocument、不
   *  建立 hover.request/watch 的文档读取与租约链路（提示只报位置不展
   *  内容，轻量是硬边界）。解析失败（not-found/escape/不支持形态）回
   *  ok:false，webview 侧不出提示 */
  | {
      kind: 'hover.target.resolve'
      sessionId: string
      docUri: string
      reqId: number
      /** 双链目标原文（`|` 之前；缺省取其余两形态之一） */
      target?: string
      /** 普通链接 href 原文 */
      linkHref?: string
      /** 面板直接目标（反链/出链条目；空串 fsPath = 断链条目） */
      directTarget?: { fsPath: string; anchor?: string }
    }
  /** #342（P3-10）悬停请求取消（只读消息，**不进 edit.request 通道**）：
   *  webview 浮层关闭/换目标时对在途 hover.request 的消费者取消——宿主
   *  中止外链元信息抓取（同 URL 合并的最后消费者离开即断开底层连接；
   *  markdown 读取不可中止，迟到回包由既有 reqId/instanceId 配对守卫
   *  丢弃，行为不变）。reqId/instanceId 与被取消的 hover.request 配对 */
  | {
      kind: 'hover.cancel'
      sessionId: string
      docUri: string
      instanceId: string
      reqId: number
    }
  /** 代码块复制请求（#81）：卡片头部复制按钮点击 → 宿主剪贴板 API 写入。
   *  text 为代码体原文（两条围栏行之间，不含围栏与 info string），恒为
   *  LF（CM6 LF 模型）；宿主按文档 EOL 归一后写剪贴板（webview 不触碰
   *  剪贴板权限） */
  | { kind: 'codeblock.copy'; sessionId: string; docUri: string; text: string }
  /** 表格另存：页面只提供格式和内容，保存位置由宿主对话框选定。 */
  | { kind: 'table.export'; sessionId: string; docUri: string; format: 'csv' | 'tsv' | 'md'; content: string;
      /** 嵌入表格的来源由宿主按面板绑定反查，不接收页面指定的路径。 */
      sourcePortId?: string }
  /** 图表导出（#111）：图表弹窗工具条 → 宿主另存为对话框落盘。content：
   *  SVG 为文档文本，PNG 为 dataURL 去前缀的 base64；宿主按上限校验后
   *  showSaveDialog + writeFile，结果经 diagram.export.result 回报来源面板 */
  | { kind: 'diagram.export'; sessionId: string; docUri: string; reqId: number; format: 'svg' | 'png'; fileName: string; content: string }
  /** 图片导出（#212）：图片弹窗工具条「另存原图副本」→ 宿主定位工作区
   *  文件读字节 → showSaveDialog → writeFile。字节级拷贝、保持原格式，
   *  不经 canvas 光栅化；src 为文档内图片原始地址（外链图 webview 侧
   *  按钮已禁用，不发本消息），fileName 为建议名（basename 清洗后）；
   *  结果经 image.export.result 回报来源面板 */
  | {
      kind: 'image.export'
      sessionId: string
      docUri: string
      reqId: number
      src: string
      fileName: string
      /** 文件栏图片的显示 URL 不参与文件定位，宿主复核此条目后按真实文件另存。 */
      workspaceFileId?: string
      /** P2-11（#288）来源文档（嵌入内部 Live 的图片弹窗导出）：宿主按 B
       *  目录/根边界定位导出文件；与已送达来源比对，不匹配即丢弃（不回落
       *  面板自身目录——B 内图片按 A 目录导出是错误文件）。缺省 = 面板自身 */
      sourceDocUri?: string
    }
  /** 打开 Vsidian 设置页（#33）：编辑器工具栏「设置」按钮 → 宿主
   *  createWebviewPanel。无 sessionId/docUri——打开设置页不依赖任何文档
   *  会话（无文档打开时同样可用） */
  | { kind: 'settings.open'; section?: 'permissions' }
  | { kind: 'permissions.get' }
  | ({ kind: 'permissions.revoke' } & PermissionSelection)
  | ({ kind: 'permissions.expand'; scope: PermissionExpansion } & PermissionSelection)
  /** T01（#621）PDF 导出模态状态拉取（装载/重载 ready 回填）：宿主以
   *  pdfExportModal.state 应答（阶段、默认参数与浏览器路径设置回显） */
  | { kind: 'pdfExportModal.get' }
  /** 编辑器工具栏「导出」按钮的下拉菜单入口：按 mode 打开 PDF 导出模态 */
  | { kind: 'pdfExport.open'; mode: PdfExportEntryMode }
  /** 编辑器工具栏「导出」下拉菜单：通用 Markdown 导出（复用对应宿主命令） */
  | { kind: 'markdownExport.currentDocument' }
  | { kind: 'markdownExport.workspace' }
  | { kind: 'markdownExport.folder' }
  /** T01（#621）发起导出：params 为模态当前参数（宿主 normalize 后使用） */
  | { kind: 'pdfExportModal.run'; params: unknown }
  /** T01（#621）取消进行中的导出任务 */
  | { kind: 'pdfExportModal.cancel' }
  /** T02（#622）缺资源选择——继续导出（正文保留可见降级说明） */
  | { kind: 'pdfExportModal.resume' }
  /** T04（#624）批量清单：请求添加文件（宿主 showOpenDialog 多选后收集，
   *  清单经 state.batch 推回；paths 仅 VSIDIAN_TEST_HOOKS 宿主门控下消费
   *  ——生产实现忽略该字段，对话框是唯一入口） */
  | { kind: 'pdfExportModal.batch.addFiles'; paths?: string[] }
  /** T04（#624）批量清单：请求添加目录（宿主目录选择后递归收集 Markdown，
   *  非 Markdown 不入清单；path 同为测试钩子注入字段） */
  | { kind: 'pdfExportModal.batch.addDir'; path?: string }
  /** T04（#624）批量清单：删除条目（id 锚点） */
  | { kind: 'pdfExportModal.batch.remove'; id: string }
  /** T04（#624）批量清单：上移/下移调序（清单顺序即执行顺序） */
  | { kind: 'pdfExportModal.batch.move'; id: string; direction: 'up' | 'down' }
  /** T04（#624）发起批量导出：宿主选目标目录 → 探测磁盘已有 → 推送映射
   *  预览进入 confirm 阶段（测试钩子短路目标目录；targetDir 仅钩子门控
   *  下消费——用例预置已有文件后注入同目录探测，生产对话框是唯一入口） */
  | { kind: 'pdfExportModal.batch.run'; targetDir?: string }
  /** T04（#624）confirm 阶段选择重名策略（宿主重算映射推回预览） */
  | { kind: 'pdfExportModal.batch.setStrategy'; strategy: 'skip' | 'overwrite' | 'rename' }
  /** T04（#624）确认映射与策略，开始执行（params 为模态当前参数原样载荷，
   *  宿主 normalize 后使用——同 pdfExportModal.run 口径） */
  | { kind: 'pdfExportModal.batch.confirm'; params: unknown }
  /** T04（#624）取消批量任务或退出确认（已完成文件保留，未完成不落盘） */
  | { kind: 'pdfExportModal.batch.cancel' }
  /** T04（#624）缺资源选择：继续当前文件（all=true 时本批后续缺资源自动
   *  继续——正文保留可见降级说明，T02 语义） */
  | { kind: 'pdfExportModal.batch.resume'; all?: boolean }
  /** 双轴评审 P3（规格 §2.5「失败项可据清单重新发起」）：终态结果表的
   *  失败项单项重试——id = 结果表失败条目；params 为模态当前参数原样
   *  载荷（同 confirm 口径，宿主 normalize 后使用） */
  | { kind: 'pdfExportModal.batch.retryItem'; id: string; params?: unknown }
  /** T06（#626）发起合并导出：清单顺序即合篇顺序，单产物（保存对话框在
   *  生成后弹出——同单文档时序）；params 为模态当前参数原样载荷（宿主
   *  normalize 后使用），pageBreak = 每篇另起一页（视图本地态） */
  | { kind: 'pdfExportModal.merge.run'; params: unknown; pageBreak?: boolean }
  /** T07（#627）手动刷新预览：宿主新一轮固定输入捕获 + 同管线生成；params
   *  为模态当前参数原样载荷（宿主 normalize 后使用），pageBreak = 合并
   *  模式的每篇另起一页（非合并模式忽略）。生成在途/导出运行中时宿主
   *  忽略（不因重复输入反复启动生成任务） */
  | { kind: 'pdfExportModal.preview.refresh'; params: unknown; pageBreak?: boolean }
  /** T07（#627）切换预览条目（清单内 id 锚点；目标身份变化经
   *  state.previewTarget 推回——webview 过期判定就地失配）。
   *  验收统一页：点击清单条目即选中该条并**自动加载预览**（幂等——同一
   *  条目重复点击不重复生成，已就绪且未过期时零动作）；params/pageBreak
   *  为该次点击时的模态参数原样载荷（同 refresh 口径）。 */
  | { kind: 'pdfExportModal.preview.select'; itemId: string; params?: unknown; pageBreak?: boolean }
  /** T02（#622）阅读样式快照上报（宿主 pdfExport.styleSnapshot.request 的
   *  回包——面板级只读交互：编辑器 webview 枚举主题变量计算值，供导出页
   *  主题跟随；不进文档会话消息管线，provider 层拦截分发） */
  | {
      kind: 'pdfExport.styleSnapshot.report'
      requestId: number
      dark: boolean
      editorTheme?: EditorThemeId
      editorThemeStyle?: EditorThemeStyle
      vars: Record<string, string>
      fontFamily?: string
      fontSize?: string
      lineHeight?: string
    }
  /** T01（#621）绘制层探针上报（测试钩子通道：控件可见性与计算样式摘要，
   *  webview 侧仅在宿主 init 载荷携带 testHooks 时发送；宿主在
   *  VSIDIAN_TEST_HOOKS=1 时经 _test.* 命令暴露给集成断言） */
  | { kind: '_test.pdfExportModal.report'; paint: unknown }
  /** 请求设置快照（#33）：设置页 ready 后与编辑器面板 init 后拉取当前值，
   *  宿主以 settings.snapshot 响应（webview 不持久化设置，权威在宿主） */
  | { kind: 'settings.get' }
  | { kind: 'settings.fonts.get' }
  /** 保存设置（#33）：设置页上送变更键值对（批，原子生效）。宿主按定义
   *  校验：通过才持久化并广播 settings.changed；拒绝时向来源设置页回
   *  settings.snapshot 以权威值恢复显示 */
  | { kind: 'settings.set'; values: SettingsPayload }
  /** 正文地图只获准写这一项，设置页的通用补丁不在此端口开放。 */
  | { kind: 'minimap.width.set'; width: number }
  /** 设置页 UI 态上报（会话内恢复）：当前分页 id、主区滚动位置与可选的
   *  分页内输入态载荷。webview 在分页切换与主区滚动时上送，宿主记忆于
   *  扩展宿主内存（会话内存活）；面板关闭/隐藏重载后按记忆经
   *  settings.focusSection{scroll, state} 恢复。section 为空字符串时宿主
   *  忽略（尚无激活分页——如首帧默认页未回落）。state（可选，PR #346）：
   *  分页内输入态透传载荷（分页 captureState 的产物，宿主不解释内容）——
   *  输入态变化与分页切换的上报携带；滚动上报不重报（输入态未变省载荷），
   *  宿主对同分页的无 state 上报保留既有记忆，跨分页上报不带即清除 */
  | {
      kind: 'settings.uiState'
      section: string
      scrollTop: number
      state?: unknown
    }
  /** 请求查找选项快照（#236）：编辑器面板 init 后拉取当前三开关状态，
   *  宿主以 findOptions.snapshot 响应（workspace 级记忆权威在宿主） */
  | { kind: 'findOptions.get' }
  /** 保存查找选项（#236）：查找面板切换开关后上送完整三开关。宿主清洗
   *  校验后持久化（workspaceState）并广播 findOptions.snapshot 到全部
   *  编辑器面板（多面板一致；选项是共享状态，非面板私有） */
  | { kind: 'findOptions.set'; options: FindOptions }
  /** #69 剪贴板写（直写）：webview 环境无 navigator.clipboard 权限面，
   *  经宿主 env.clipboard.writeText。只读交互，暂停态同样放行 */
  | { kind: 'clipboard.write'; text: string }
  /** #69 剪贴板写（标题链接）：`[[笔记名#标题]]` 的拼接在宿主侧——
   *  webview 只上报 docUri（宿主取笔记名 = 文件名去扩展名）与标题原文
   *  （含行内标记，与宿主 findHeadingOffset 的字面匹配同源；剥标记可见
   *  文本只用于 text 直写变体的「复制标题」纯文本场景） */
  | { kind: 'clipboard.write'; linkHeading: { docUri: string; heading: string } }
  /** #162 剪贴板写（块链接）：`[[笔记名#^块id]]` 的拼接在宿主侧——
   *  blockId 为 webview 侧块尾行既有 id 或刚自动写入的新 id（写入先经
   *  标准 edit.request 落权威文档，本消息只携最终 id；与 linkHeading
   *  同一只读交互端口） */
  | { kind: 'clipboard.write'; linkBlock: { docUri: string; blockId: string } }
  /** 剪贴板读（#183 统一右键菜单粘贴项）：webview 无 navigator.clipboard
   *  权限面，经宿主 env.clipboard.readText 读回（沿 clipboard.write 消息
   *  桥先例）；结果经 clipboard.read.result 回来源面板。宿主读回文本按
   *  LF 归一（webview 全程 LF 坐标） */
  | { kind: 'clipboard.read'; reqId: number }
  /** 性能探针回报（#5）：快照为 DOM 计数，输入延迟含 rAF 稳定等待 */
  | {
      kind: 'perf.report'
      typingRounds: number
      scrollRounds: number
      docLines: number
      /** 首次探针输入 dispatch 且完成两个 rAF 后的 wall clock 时间 */
      firstInputSettledEpochMs: number
      baseline: PerfSnapshot
      afterTyping: PerfSnapshot
      afterScroll: PerfSnapshot
      inputDelayMs: { samples: number[]; avgMs: number; maxMs: number }
      /** 宿主不支持 PerformanceObserver('longtask') 时为 null */
      longTasks: { count: number; maxMs: number; totalMs: number } | null
      headingStats: { totalUpdates: number; lastUpdateScannedLines: number; fullBuildLines: number }
    }
  /** #292 骨架屏状态回报（测试钩子）：present 为骨架元素在场，container 为
   *  挂载收编落点；仅在宿主嵌入 hold 全局（测试装配）时回报，生产零消息 */
  | {
      kind: '_test.skeleton.report'
      present: boolean
      container: 'live' | 'reading' | null
      shownAt: number | null
    }
  /** CSS 片段快照拉取（#128）：编辑器面板 init 后与设置页 ready 后请求；
   *  宿主分别以 snippets.snapshot（编辑器，含 URI 清单）与 snippets.state
   *  （设置页，含开关列表）应答 */
  | { kind: 'snippets.get' }
  /** CSS 片段 <link> 装载结果回报（#128，编辑器面板）：入口级加载成败——
   *  失败时 webview 保留最近成功样式（装新链成功后才摘旧链），宿主据此
   *  给用户提示与诊断；version 对应触发装载的清单版本 */
  | { kind: 'snippets.loadResult'; name: string; version: number; ok: boolean }
  /** CSS 片段目录选择对话框（#128，设置页）：宿主弹文件夹选择器并按结果
   *  应用目录（snippets.chooseOpenLabel 取词作确认按钮文案）；结果经
   *  snippets.state 推送，不逐次应答 */
  | { kind: 'snippets.chooseDirectory' }
  /** 直接设置片段目录（#128，设置页/测试注入通道）：null = 取消配置 */
  | { kind: 'snippets.setDirectory'; directory: string | null }
  /** 逐片段开关（#128，设置页）：文件名键 + 显式开关 */
  | { kind: 'snippets.setEnabled'; name: string; enabled: boolean }
  /** #131 暂停/恢复全部片段（设置页「暂停全部」按钮与暂停状态条的恢复
   *  入口）。宿主持久化全局标志；命令面板命令（cssSnippets.pause /
   *  cssSnippets.resume）与设置页按钮共用同一服务入口——即使 webview
   *  异常，命令仍独立可用 */
  | { kind: 'snippets.setPaused'; paused: boolean }
  /** 手动刷新片段（#128，设置页按钮；命令面板走宿主命令同链路） */
  | { kind: 'snippets.refresh' }
  /** 在系统文件管理器中打开片段目录（#128，设置页） */
  | { kind: 'snippets.openDirectory' }
  /** 导出样式契约 JSON（#145，设置页「样式参考」分页工具区）：宿主读
   *  VSIX 内 media/style-reference/style-reference.json（与分发的机器可读
   *  清单同一字节），经 showSaveDialog 另存到用户路径；成功/失败以宿主
   *  通知回报，不逐次应答（命令面板 exportStyleReference 同一实现） */
  | { kind: 'styleRef.export' }
  /** 设置页「样式参考」按需拉取数据（进入总览/详细查询或发起全局搜索时触发；
   *  includeEn=true 时附带英文条目覆盖） */
  | { kind: 'styleRef.get'; includeEn?: boolean }
  /** 设置页「关于」分页：拉取版本信息 / 经宿主剪贴板写入 Agent Skill 安装提示词 */
  | { kind: 'about.get' }
  | { kind: 'about.copySkillPrompt' }
  /** 反链快照拉取（#197）：面板 init 后与文档切换后请求当前文档的反链；
   *  宿主以 backlinks.snapshot 响应（索引变更后主动推送，不逐次应答） */
  | { kind: 'backlinks.get'; sessionId: string; docUri: string }
  /** 双链联想查询（#376 T01）：光标进入新建闭合双链 `[[]]`/`![[]]` 的文件
   *  字段时由 webview 发起。query 为目标区光标左侧前缀（再触发时自动取
   *  左侧文本，不并右侧）；reqId 为实例内单调请求序号（应答配对），
   *  generation 为查询代次（查询文本或字段身份变化即递增——宿主原样回显，
   *  webview 借此拒收迟到响应）。#377 T02 起 offset 为分页起点（缺省 0，
   *  首屏后继续加载——宿主按已定排序取 [offset, offset+limit)）。#381
   *  T06 起全部 Live 实例接线（主正文经原会话；嵌入 B 经 refEdit.message
   *  信封——docUri 为 B 规范 URI，宿主以 B 为来源执行） */
  | {
      kind: 'wikilink.query'
      sessionId: string
      docUri: string
      reqId: number
      generation: number
      query: string
      /** 分页起点（#377 T02；缺省 0 = 首屏） */
      offset?: number
    }
  /** 双链联想标题查询（#379 T04）：光标进入闭合双链的**标题锚点字段**
   *  （`[[目标#前缀…]]`）时由 webview 发起。target 为文件字段原文（非空时
   *  宿主按来源相对语义解析——与跳转同一 resolveVaultLinkFile，不按部分
   *  文件名猜目标；空白＝省略文件名，宿主按当前文档枚举——本文件锚点，
   *  2026-10-14 修复）；query 为锚点字段光标左侧前缀；reqId/generation
   *  守卫与 wikilink.query 同构。#381 T06 起嵌入 B 同通道出站（来源 = B） */
  | {
      kind: 'wikilink.heading.query'
      sessionId: string
      docUri: string
      reqId: number
      generation: number
      query: string
      /** 文件目标原文（文件字段当前文本；宿主解析为明确 Markdown 目标；空白=当前文档） */
      target: string
    }
  /** 双链联想块查询（#380 T05）：光标进入闭合双链的**块锚点字段**
   *  （`[[目标#^前缀…]]`）时由 webview 发起。target 为文件字段原文（宿主
   *  按来源相对语义解析，不按部分文件名猜目标）；query 为块锚点字段光标
   *  左侧前缀（按显示片段与已有 id 搜索）；reqId/generation 守卫与
   *  wikilink.query 同构。#381 T06 起嵌入 B 同通道出站（来源 = B） */
  | {
      kind: 'wikilink.block.query'
      sessionId: string
      docUri: string
      reqId: number
      generation: number
      query: string
      /** 文件目标原文（文件字段当前文本；宿主解析为明确 Markdown 目标；空白=当前文档） */
      target: string
    }
  /** 双链联想无 ID 块接受（#380 T05）：webview 选定无 ID 块时发起——宿主
   *  先按目标写入守卫在目标文档补写 ^id（blockId 查重/生成/插入计划，
   *  V01 放行路径），成功后回 wikilink.block.accept.result，webview 再本地
   *  接受来源链接。line 为查询结果携带的块首行（1-based）；
   *  targetVersion 为查询结果的版本基准（宿主核对：目标正文在请求中改动
   *  即淘汰）。target 空白＝省略文件名，宿主按当前文档（本文件锚点，
   *  2026-10-14 修复）。reqId/generation 守卫与查询族同构。已有 ID 块不走
   *  本消息（webview 本地直接确认） */
  | {
      kind: 'wikilink.block.accept'
      sessionId: string
      docUri: string
      reqId: number
      generation: number
      /** 文件目标原文（宿主解析为明确 Markdown 目标；空白=当前文档） */
      target: string
      /** 块首行（1-based；查询结果身份回传） */
      line: number
      /** 查询结果的版本基准（目标版本核对） */
      targetVersion: number
    }
  /** 双链联想块链接落地确认（#380 T05）：webview 在来源链接实际进入本地
   *  文本（确认 dispatch 完成）后发出——宿主据此把「补 ID 记录」标记为
   *  因果成立（撤销撤回协调只针对已落地的链接；reqId 与 accept 配对） */
  | {
      kind: 'wikilink.block.linked'
      sessionId: string
      docUri: string
      reqId: number
    }
  /** 双链联想块接受放弃（#380 T05）：宿主补 ID 已成功但 webview 侧最终
   *  未能插入链接（会话已变/字段漂移/确认失败）——宿主按撤回守卫尽力
   *  移除本次新增标记（V01 场景 6 收尾），风险时保留 */
  | {
      kind: 'wikilink.block.cancel'
      sessionId: string
      docUri: string
      reqId: number
    }
  /** 反链条目跳转意图（#197）：点击面板条目 → 宿主打开来源文档（Vsidian
   *  面板）并定位到出链标记处。offset 为来源正文的 LF 偏移（宿主打开后
   *  经 NewlineCoordinator 换算发 view.locate，与双链跳转同链路） */
  | { kind: 'backlink.activate'; sessionId: string; docUri: string; sourceUri: string; offset: number }
  /** 出链快照拉取（出链面板批次）：面板 init 后请求当前文档的出链；宿主
   *  以 outlinks.snapshot 响应（索引变更后与 backlinks 同点主动推送） */
  | { kind: 'outlinks.get'; sessionId: string; docUri: string }
  /** 出链条目跳转意图（出链面板批次）：点击面板条目 → 宿主打开目标文档
   *  （Vsidian 面板）并按该链接的实际锚点定位（标题/块 id，复用双链跳转
   *  的锚点定位器；无锚点或锚点未命中回落文档顶）。targetUri 为目标绝对
   *  fsPath（快照载荷原样回传）；anchor 空串表示无锚点 */
  | { kind: 'outlink.activate'; sessionId: string; docUri: string; targetUri: string; anchor: string }
  /** 索引维护状态拉取（#198，设置页）：宿主以 index.state 应答；状态变更
   *  后由宿主推送（onStateChanged → settingsPage.notifyIndexChanged） */
  | { kind: 'index.get' }
  /** 保存排除模式（#198，设置页）：宿主清洗（shared/vaultIndexExclude 规
   *  则）后持久化并触发覆盖范围重算；结果经 index.state 推送（非法项在
   *  notice.patterns-invalid 回显，合法项照常生效） */
  | { kind: 'index.setPatterns'; patterns: string[] }
  /** 恢复默认排除模式（#198，设置页）：等价保存默认值清单 */
  | { kind: 'index.resetPatterns' }
  /** 清理当前工作区索引缓存（#198，设置页）：安全回收旧代际（进度/结果
   *  经 index.state 推送） */
  | { kind: 'index.cleanup' }
  /** 完整重建索引（#198，设置页）：全根重扫 + 资源核验，进度经 index.state
   *  推送；index.cancel 可中止 */
  | { kind: 'index.rebuild' }
  /** 取消在途维护操作（#198，设置页，重建/清理期间可用） */
  | { kind: 'index.cancel' }
  /** 分词资源状态拉取（#239，设置页与编辑器面板装载时）：宿主以
   *  wordSegment.state 应答（含已安装资源的 webview URI——逐面板私有） */
  | { kind: 'wordSegment.get' }
  /** 请求下载 jieba 资源（#239，设置页）：宿主按当前下载源设置执行——
   *  下载 → sha256 校验 → 落 globalStorage，失败清理不留半成品文件；
   *  全程经 wordSegment.state 推送（downloading → idle/notice）。
   *  #630 起 local 源档下同消息语义为「从本地路径安装」（零网络请求），
   *  notice 用 installed/install-failed 区分于网络档 */
  | { kind: 'wordSegment.download' }
  /** 删除已下载 jieba 资源（#239，设置页）：删除后引擎回退 builtin，
   *  结果经 wordSegment.state 推送 */
  | { kind: 'wordSegment.delete' }
  /** 打开资源目录（#631，设置页）：宿主在系统文件管理器中 reveal
   *  globalStorage/jieba-wasm/<version>（installed 时按钮才可用）；无应答 */
  | { kind: 'wordSegment.openDirectory' }
  /** 编辑器侧 jieba 加载结果回报（#239）：宿主已确认资源就绪但 webview
   *  动态 import/init 失败时上报（CSP/运行时不兼容等宿主不可见场景），
   *  宿主通知用户并记录 notice.load-failed；成功不回报 */
  | { kind: 'wordSegment.loadResult'; ok: boolean; detail?: string }
  /** 默认编辑器守护状态拉取（#323，设置页装载/重载时）：宿主以
   *  defaultEditor.state 应答（四形态判定现算） */
  | { kind: 'defaultEditor.get' }
  /** 手动「设为默认」（#323，设置页「默认编辑器」组）：走守护修复链路
   *  同一逻辑（inspect().globalValue 基底合并写回 + 复查生效值 + 失败降级
   *  引导）；结果经 defaultEditor.state 推送（状态行更新为 Vsidian）与宿主
   *  通知呈现，不逐次应答 */
  | { kind: 'defaultEditor.fix' }
  /** #350 T01 附加组件状态拉取（设置页「附加组件」分页装载/重载时）：
   *  宿主以 addons.state 应答；协调器状态变化后亦经同款消息推送 */
  | { kind: 'addons.get' }
  /** #353 T04 附加组件基础设置区状态拉取（装载/重载时）：宿主以
   *  addons.settingsState 应答；定义注册与成功保存后亦推送 */
  | { kind: 'addons.settingsGet' }
  /** #353 T04 打开某组件的基础设置区（平台定义驱动；停用与故障保留） */
  | { kind: 'addons.settingsOpen'; addonId: string }
  /** #353 T04 关闭基础设置区 */
  | { kind: 'addons.settingsClose' }
  /** #353 T04 设置按批写入（scope = 标签选中的作用范围；批内任一键
   *  非法整批拒绝——结果经 addons.settingsState 推送回显，失败带原因） */
  | { kind: 'addons.settingsUpdate'; addonId: string; scope: 'user' | 'workspace'; values: Record<string, unknown> }
  /** #353 T04 清除工作区对某设置键的覆盖（恢复继承用户默认） */
  | { kind: 'addons.settingsClearOverride'; addonId: string; key: string }
  /** #351 T02 用户功能开关（设置页「附加组件」分页）：写用户默认层并按
   *  两生命周期同步——关闭释放运行贡献但保留设置能力；持久保留用户选择。
   *  #353 T04 起可选 scope：写入哪一层（缺省 'user' 保持 T02 语义；
   *  设置区内的开关行随当前作用范围标签发送） */
  | { kind: 'addons.setEnabled'; addonId: string; enabled: boolean; scope?: 'user' | 'workspace' }
  /** #353 T04 清除工作区对功能开关的覆盖（恢复继承用户默认层） */
  | { kind: 'addons.clearEnabledOverride'; addonId: string }
  /** #351 T02 打开某组件自己的设置页（设置面板装载其页面产物） */
  | { kind: 'addons.openAddonPage'; addonId: string }
  /** #351 T02 关闭当前组件设置页（分页切换；面板销毁另有销毁路径） */
  | { kind: 'addons.closeAddonPage' }
  /** #350 T01 在 VSCode 市场搜索附加组件（关键词 vsidian-addon 仅搜索
   *  辅助）：宿主执行 workbench.extensions.search 打开扩展视图搜索 */
  | { kind: 'addons.openSearch' }
  /** #350 T01 打开 VSCode 扩展管理视图（安装/卸载/整扩展禁用继续由
   *  VSCode 管理——本插件不建内部安装器） */
  | { kind: 'addons.openExtensionsView' }
  /** #350 T01 打开某组件在 VSCode 的扩展详情页（VSCode 管理入口） */
  | { kind: 'addons.openExtension'; extensionId: string }
  /** #354 T05 打开附加组件日志输出通道（故障排障入口——安装态日志标明
   *  组件 ID、阶段与原因；完整诊断形态归 T12） */
  | { kind: 'addons.openLogs' }
  /** #354 T05 故障手动重试（先释放旧代次再重新唤醒；结果经 addons.state
   *  推送回显——激活失败过的 activate 假成功时如实呈现等待注册） */
  | { kind: 'addons.retry'; addonId: string }
  /** #351 T02 页面装载器就绪上报（编辑器/设置页 webview 安装装载器后与
   *  webview 重载后各发一次）：宿主按当前期望装载清单幂等推送指令 */
  | { kind: 'addonPage.ready' }
  /** #792 编辑器装载器注入所属组件与代次；目标不能指定其他组件。 */
  | { kind: 'addonSettings.navigate'; addonId: string; generation: number; target: AddonSettingsLocateTarget; toast?: AddonSettingsToast }
  | ({ kind: 'addonSettings.resources'; addonId: string; generation: number } & SettingsResourceCommand)
  | { kind: 'addonSettings.tool'; addonId: string; generation: number; request: number; command: ToolCommand }
  /** #351 T02 页面装载器出站消息（内层为 AddonPageOutbound：loaded/
   *  unloaded/faulted/channel.request）；宿主路由通道请求并回执 */
  | { kind: 'addonPage.outbound'; outbound: import('./addonPage').AddonPageOutbound }
  /** #359 T10 组件命令表全量对账上报（编辑器 webview → 宿主）：sdk.commands
   *  注册/撤销/整组件回收后各发一次该组件当前全表（空表 = 全撤）；宿主据
   *  此注册命令面板命令并推送设置页目录。commands 为序列化安全的
   *  AddonCommandReport 数组（无函数） */
  | { kind: 'addonCommands.report'; addonId: string; generation: number; commands: import('./addonCommands').AddonCommandReport[] }
  /** #359 T10 设置页拉取组件命令目录（宿主以 addons.commandCatalog 应答；
   *  宿主目录变化时亦主动推送，webview 幂等对账） */
  | { kind: 'addons.commandCatalogGet' }
  /** #358 T09 渲染提供者候选上报（编辑器 webview → 宿主）：某组件当前
   *  装载代次内注册的可序列化声明集（空数组 = 全部撤销）；宿主按 addonId
   *  整组替换并重算生效表广播 */
  | { kind: 'addonRenderers.registered'; payload: import('./addonRenderers').AddonRenderersRegisteredPayload }
  /** T08（#357）行为注册表全量对账上报（编辑器 webview → 宿主）：behaviors
   *  注册成功与整组件注销（releaseLoad）后各发一次该组件当前全表（空表 =
   *  全撤信号）；宿主据此构建行为冲突管理目录并推送设置页。behaviors 为
   *  AddonBehaviorInfo 数组（序列化安全，无回调）。 */
  | { kind: 'addon.behaviors.report'; addonId: string; generation: number; behaviors: import('./addonBehaviors').AddonBehaviorInfo[] }
  /** T08（#357）设置页拉取行为冲突管理载荷（宿主以 addons.behaviors 应答；
   *  注册表或用户状态变化时亦主动推送，webview 幂等对账） */
  | { kind: 'addons.behaviorsGet' }
  | { kind: 'addon.suggestions.report'; addonId: string; generation: number; entries: SuggestionDescriptor[] }
  | { kind: 'addons.suggestionsGet' }
  | { kind: 'addons.suggestionsUpdate'; change: SuggestionChange; orderRequestId?: string }
  /** T08（#357）行为逐项开关写入（设置页 → 宿主；批量只动提及键）；写入
   *  成功即推送全部活跃编辑器面板（热生效）并回推设置页权威态 */
  | { kind: 'addons.behaviorsSetDisabled'; keys: string[]; disabled: boolean }
  /** T08（#357）行为调序写入（设置页 → 宿主；order 为当前可见行为的完整
   *  键新序——宿主与存储中不可见键锚定合并，配置不丢） */
  | { kind: 'addons.behaviorsSetOrder'; order: string[]; orderRequestId?: string }
  /** #474 行为管理视图状态拉取（设置页 → 宿主；宿主以 addons.behaviorsView
   *  应答一次——装载即拉取，与 addons.behaviorsGet 同模式） */
  | { kind: 'addons.behaviorsViewGet' }
  /** #474 行为管理视图状态写入（设置页 → 宿主；页码 + 查询树整表写——
   *  用户级持久跨重启恢复；查询树形态由 shared 守卫把关，页码越界由
   *  webview 渲染时静默回落第 1 页，宿主不裁决） */
  | { kind: 'addons.behaviorsViewSet'; view: { page: number; query: BehaviorQueryFilter | null } }
  /** #546 T07 主题目录拉取（设置页 → 宿主；宿主以 addons.themesState 应答
   *  一次；目录/首选/可用性变化时亦主动推送，webview 幂等对账） */
  | { kind: 'addons.themesGet' }
  | { kind: 'addons.diagramPreview'; requestId: string; themeRef: string }
  | { kind: 'addonRenderers.previewResult'; requestId: string; svg?: string }
  | { kind: 'addonCallouts.select'; id: string; addonId: string }
  | { kind: 'addonCallouts.locate'; id: string }

/** P2-04（#281）目标编辑端口的编辑通道内消息（refEdit.message 载荷）：
 *  与根面板编辑通道同构——B 会话按同一 DocumentSession 管线处理（seq 去重、
 *  版本重定位、CRLF、ack、外部增量）。
 *  P2-11（#288）起资源消息同通道入站：链接/双链/图片解析/图片粘贴/手动刷新
 *  经宿主验证的目标端口传递 B 身份（B 会话按自身 docUri 守卫并以 B 目录/
 *  根边界解析执行）——与 #220 悬停浮层的 sourceDocUri 直发是两条并行路径
 *  （直发按面板已送达目标比对，端口按 portId 绑定比对；后者即「经过宿主
 *  验证的目标绑定」）。P2-14（#291）起 codeblock.copy 同通道：嵌入内代码
 *  卡复制经端口进 B 会话走宿主剪贴板（webview 不触碰剪贴板权限；B 会话
 *  按自身 docUri 守卫 + B 文档 EOL 归一）。#381 T06 起双链联想查询族同
 *  通道（wikilink.query / heading.query / block.query / block.accept /
 *  block.linked / block.cancel）——宿主在 provider 层以 B 为来源文档执行
 *  （文件清单、插入相对路径与块 ID 编排都以 B 目录/根为准），回包经
 *  refEdit.push 信封定向回推。面板级消息（locale/settings/view 族）仍
 *  不得混入。 */
export type RefEditClientMessage = Extract<
  WebviewToHost,
  | { kind: 'edit.request' }
  | { kind: 'conflict.report' }
  | { kind: 'composition.changed' }
  | { kind: 'history.request' }
  | { kind: 'sync.request' }
  | { kind: 'conflict.action' }
  | { kind: 'link.activate' }
  | { kind: 'wikilink.activate' }
  | { kind: 'image.request' }
  | { kind: 'image.paste' }
  | { kind: 'refresh.request' }
  | { kind: 'codeblock.copy' }
  | { kind: 'linkIcon.web.resolve' }
  | { kind: 'linkIcon.local.resolve' }
  | { kind: 'wikilink.query' }
  | { kind: 'wikilink.heading.query' }
  | { kind: 'wikilink.block.query' }
  | { kind: 'wikilink.block.accept' }
  | { kind: 'wikilink.block.linked' }
  | { kind: 'wikilink.block.cancel' }
>

/** 反链面板条目载荷（#197 backlinks.snapshot.items；形态与宿主
 *  BacklinkItem 同构——本接口为协议层稳定契约） */
export interface BacklinkItemPayload {
  /** 来源文档根内相对路径（`/` 分隔） */
  sourceRelPath: string
  /** 来源文档绝对 fsPath（跳转与打开用） */
  sourceFsPath: string
  /** 边类型（双链/内联链接/图片/引用式定义/嵌入——#222 embed 与双链同构） */
  kind: 'wikilink' | 'mdlink' | 'image' | 'refdef' | 'embed'
  /** 标题/块锚点文本（空串无） */
  anchor: string
  /** 出链标记在来源正文中的 LF 偏移区间 */
  start: number
  end: number
  /** 来源行号（1 基） */
  line: number
  /** 引用片段（来源行文本，超长已截断） */
  snippet: string
  /** 短片段起点（LF 全文偏移；卡片命中高亮的区间切分基准。可选：旧宿主
   *  快照缺省，webview 侧缺省不高亮） */
  snippetStart?: number
  /** 来源文件 mtime（毫秒；未知 0）——面板分组排序键 */
  sourceMtimeMs?: number
  /** 来源文件创建时间（毫秒；未知 0——POSIX 宿主 birthtime 常不可得，
   *  排序沉底）。可选：旧宿主快照缺省按 0 处理 */
  sourceBirthtimeMs?: number
  /** 长片段（「更多上下文」态：引用行 ±2 行，总长上限约 300 字符，首尾
   *  按截断加「…」；切换纯显示层）。可选：旧宿主快照缺省回退短片段 */
  snippetLong?: string
  /** 长片段起点（LF 全文偏移；同 snippetStart 语义） */
  snippetLongStart?: number
}

/** 出链面板条目载荷（outlinks.snapshot.items；形态与宿主 OutlinkItem
 *  同构——本接口为协议层稳定契约） */
export interface OutlinkItemPayload {
  /** 目标显示名：解析命中取 basename 去扩展名（目录段不保留——与目标
   *  路径行分工）；断链用 target 原文 */
  targetDisplay: string
  /** 解析命中的根内相对路径（`/` 分隔）；断链 null */
  targetRelPath: string | null
  /** 目标绝对 fsPath（跳转与打开用）；断链 null */
  targetFsPath: string | null
  /** 边类型（双链/内联链接/图片/引用式定义/嵌入——#222 embed 与双链同构） */
  kind: 'wikilink' | 'mdlink' | 'image' | 'refdef' | 'embed'
  /** 标题/块锚点文本（空串无；#^块id 形态保留 ^ 前缀） */
  anchor: string
  /** 是否解析命中（断链条目弱化呈现且不可点） */
  resolved: boolean
  /** 出链标记在当前正文中的 LF 偏移区间 */
  start: number
  end: number
}

/** 双链联想候选条目载荷（#376 T01 wikilink.query.result.items；宿主排序
 *  后限量回传的稳定契约）。高亮区间对应原始文字的 UTF-16 偏移 */
/** 双链联想候选分页页大小（规格「首屏默认最多 50 项，可继续加载」；
 *  宿主侧排序在截取前全量完成。webview 以「回包 items 数 < 页大小」为
 *  穷尽信号（code-review F6 终态判据），两端共用同一常量） */
export const WIKILINK_QUERY_LIMIT = 50

export interface WikilinkCandidateItem {
  /** 候选身份：目标绝对 fsPath（宿主真实磁盘形态） */
  id: string
  /** 文件名（含扩展名；候选主显示文字） */
  name: string
  /** 根内目录（`/` 分隔；根直下为空串——目录用于区分同名文件） */
  dir: string
  /** 根内相对路径（`/` 分隔） */
  relPath: string
  /** 来源文档相对插入路径（`/` 分隔、含扩展名；宿主已经 vaultLink
   *  往返核对为所选目标身份，webview 确认时原样插入） */
  insertPath: string
  /** 默认显示文字（Markdown 去尾 .md，其余完整文件名） */
  alias: string
  /** 文件修改时间（毫秒；未知 0——已按排序契约消费，回传作观测） */
  mtimeMs: number
  /** 匹配分数（空查询恒 0；排序已在宿主完成，回传作观测） */
  score: number
  /** 文件名匹配高亮区间（空查询为空数组） */
  labelHighlights: Array<{ start: number; end: number }>
  /** 目录匹配高亮区间（空查询为空数组） */
  dirHighlights: Array<{ start: number; end: number }>
}

/** 双链联想标题候选条目载荷（#379 T04 wikilink.heading.query.result.items；
 *  宿主按 ATX 口径枚举、前缀过滤后回传的稳定契约——重复标题独立身份全部
 *  展示不合并，duplicate 为规范化同名标记） */
export interface WikilinkHeadingItem {
  /** 候选身份：目标绝对 fsPath + '#' + 1-based 行号（同目标内行号唯一） */
  id: string
  /** 标题原文（写入 #锚点 的形态） */
  heading: string
  /** ATX 层级（1-6） */
  level: number
  /** 1-based 行号（「层级／位置」显示） */
  line: number
  /** 规范化同名项在场（选中时 toast 提示定位风险的依据；不改变跳转语义） */
  duplicate: boolean
  /** 默认显示文字（Markdown 文件名去尾 .md；无用户手写别名时使用；空目标（本文件锚点）时为空串——确认不补默认别名） */
  alias: string
}

/** 双链联想块候选条目载荷（#380 T05 wikilink.block.query.result.items；
 *  宿主按 shared/blockId 块边界枚举、片段过滤后回传的稳定契约——无 ID
 *  块照常列出（blockId 空串），接受时经 wikilink.block.accept 先补写） */
export interface WikilinkBlockItem {
  /** 候选身份：目标绝对 fsPath + '#^' + 1-based 块首行行号（同目标内唯一） */
  id: string
  /** 已有块 id（三落点判定；无 ID 块为空串——确认走宿主补写通道） */
  blockId: string
  /** 显示文本片段（块首行 trim 后截断；搜索内容之一） */
  snippet: string
  /** 块首行（1-based；无 ID 块接受时的块身份核对键） */
  line: number
  /** 块行数（「位置」元信息显示） */
  lineCount: number
  /** 默认显示文字（Markdown 文件名去尾 .md；无用户手写别名时使用；空目标（本文件锚点）时为空串——确认不补默认别名） */
  alias: string
}

/** 悬停预览规范目标身份（#218 hover.result.ok）：fsPath 为宿主侧真实
 *  路径（大小写归正后形态），relPath 为所属根内相对路径（`/` 分隔） */
export interface HoverPreviewTargetIdentity {
  fsPath: string
  relPath: string
}

/** 悬停预览语义范围选择器（#218 一期全文；#219 扩展标题章节与块——
 *  锚点语义与链接形态无关：双链 `[[笔记#锚]]` 与普通链接 `[x](笔记.md#锚)`
 *  归同一选择器。anchor：标题原文或带 ^ 前缀的块 id（与
 *  OutlinkItemPayload.anchor 同口径）。P2-03（#280）起只作初始定位与
 *  引用身份标识，不再是内容、授权或编辑边界——内容范围恒为目标全文） */
export type HoverPreviewScope =
  | { kind: 'full'; line?: number } // 显式行号仍返回全文；line 区分无定位与定位到首行。
  | { kind: 'heading'; anchor: string }
  | { kind: 'block'; anchor: string }

/** #337/#339 悬停 PDF 渲染观测（view.state hoverPreview.pdf 的消息形态；
 *  旧 webview 缺省整块缺席）。导出供集成测试读侧共享——观测形状的单一
 *  事实源（cases.ts 曾维护本地镜像导致漂移，review-loops 三期收敛） */
export interface HoverPreviewPdfProbe {
  phase: 'idle' | 'loading' | 'content' | 'error'
  page: number
  totalPages: number
  canvasWidth: number
  canvasHeight: number
  errorReason: 'corrupt' | 'encrypted' | 'page-range' | 'resource' | 'load-failed' | ''
  requestedPage: number
  /** content 态的 canvas 非白像素比例（绘制层证据；其他态 -1） */
  nonWhiteRatio: number
  /** #339 用户缩放乘子（1 = 适合宽度缺省态；旧 webview 缺省） */
  zoom?: number
  /** #339 当前窗口内实际带 span 的文本层页数（旧 webview 缺省） */
  textLayerPages?: number
  /** #339 当前窗口内已挂载的链接注解元素数（旧 webview 缺省） */
  linkAnnotations?: number
}

/** #338/#339 嵌入卡 PDF 视图观测（view.state readingEmbed 条目的 pdf 字段
 *  消息形态；非 pdf 卡为 null、旧 webview 缺省）。导出理由同上 */
export interface ReadingEmbedPdfProbe {
  phase: 'idle' | 'loading' | 'content' | 'error'
  page: number
  totalPages: number
  errorReason: 'corrupt' | 'encrypted' | 'page-range' | 'resource' | 'load-failed' | ''
  mountedPages: number
  canvasBytes: number
  nonWhiteRatio: number
  /** 用户缩放乘子（1 = 适合宽度缺省态） */
  zoom?: number
  /** 当前窗口内实际带 span 的文本层页数 */
  textLayerPages?: number
  /** 当前窗口内已挂载的链接注解元素数 */
  linkAnnotations?: number
}

/** #340（P3-08）text 通道导航载荷（hover.result 成功形态的 textNav 字段；
 *  载荷语义单一事实源在 shared/refContent 的 RefTextContent，此处为消息
 *  形态）。行号全部 1-based 绝对行（宿主 LF 权威正文） */
export interface HoverTextNavPayload {
  languageId: string
  /** 是否显式 #range 硬展示窗口（false = 全文可滚） */
  hasWindow: boolean
  /** 当前正文覆盖窗口（闭区间；无 range 即 [1, totalLines]） */
  beginLine: number
  endLine: number
  /** 初始展示起点（= #line ?? 窗口起点） */
  locateLine: number
  /** 跳转锚点（规范：line 决定；仅 range 落窗口起点 B；无锚点落文件顶部） */
  jumpLine: number
  /** 宿主 LF 权威正文总行数 */
  totalLines: number
  fontFamily?: string
  fontSize?: number
  fontLigatures?: boolean
  lineNumbers: boolean
}

/** 悬停预览失败原因（#218 错误分态，就地 i18n 呈现；#219 增锚点缺失）：
 *  unsupported=目标形态非法/外部网页不接入；no-workspace=来源不在工作区；
 *  escape=目标越出所属根；not-found=目标文件不存在；non-markdown=目标非
 *  Markdown（本扩展暂未接入的类型分派）；read-failed=打开/读取目标失败；
 *  anchor-missing=目标文件在但标题/块锚点不存在（不以全文替代，附锚点
 *  原文）；anchor-invalid=非 Markdown 目标的锚点语法非法（#337 PDF
 *  #page=0/非数字/未知键/重复键等——不静默回落第一页，附锚点原文，
 *  修正后可重试）。
 *  #340（P3-08）text 通道准入与锚点分态：binary-file=二进制（头部探测
 *  含 NUL，不读完整无界内容）；invalid-encoding=严格 UTF-8 探测失败
 *  （编码以宿主打开文档的解码结果为准——探测只拦宿主解码必然无意义的
 *  形态）；file-too-large=超单文件准入上限；line-too-long=单行超上限
 *  （不悄悄截断）；text 锚点段非法细分见 anchor-detail，附锚点原文。
 *  #556（T3）短名补查分态：ambiguous=根内多个同名候选（不归任一候选，
 *  提示补路径）；pending=清单未就绪且只发现一个候选（不声明唯一，显示
 *  更新中状态）。两态不冒充 not-found。
 *  #534（T04）anchor-conflict=普通链接同时带冒号行号与非空 fragment 的
 *  混合定位（整次语法非法，附定位冲突原文）。
 *  失败均提供原生打开入口继续 */
export type HoverPreviewFailReason =
  | 'unsupported' | 'no-workspace' | 'escape' | 'not-found' | 'non-markdown' | 'read-failed' | 'anchor-missing' | 'anchor-invalid'
  | 'source-expired' | 'cycle' | 'depth' | 'budget'
  // #340（P3-08）text 通道准入分态（见上方注释）
  | 'binary-file' | 'invalid-encoding' | 'file-too-large' | 'line-too-long'
  // #342（P3-10）外链卡片失败分态族：真实网络失败如实呈现（就地 i18n），
  // 不伪装成文件缺失；语义与矩阵见 shared/webLink 的 WebLinkFailReason
  | 'web-disabled' | 'web-invalid-address' | 'web-timeout' | 'web-too-large' | 'web-not-html' | 'web-redirects' | 'web-unreachable'
  // #556（T3）短名补查分态（见上方注释）
  | 'ambiguous' | 'pending'
  // #534（T04）普通链接混合定位分态（行号 + fragment，见上方注释）
  | 'anchor-conflict'

/** #340 anchor-invalid 的细分原因（错误分态文案参数；shared/refText 的
 *  TextAnchorInvalidCode 同源——协议侧为消息形态单一事实源） */
export type HoverAnchorInvalidDetail = 'format' | 'range-order' | 'out-of-bounds' | 'line-outside-window'

/** #218 悬停预览请求载荷（宿主侧消费形态） */
export type HoverPreviewRequestPayload = Extract<WebviewToHost, { kind: 'hover.request' }>

/** #218 悬停预览结果消息（webview 侧消费形态） */
export type HoverPreviewResult = Extract<HostToWebview, { kind: 'hover.result' }>

/** #299 跳转目标提示解析结果消息（webview 侧消费形态） */
export type TargetTipResolved = Extract<HostToWebview, { kind: 'hover.target.resolved' }>

/** 性能快照（#5）：一次观测时点的 DOM 计数 */
export interface PerfSnapshot {
  /** .cm-line 行元素数 */
  renderedLines: number
  /** .cm-content 内全部元素数 */
  contentDomCount: number
  /** .vsidian-heading-line 元素数 */
  headingLineCount: number
  /** .vsidian-heading-inview 元素数（间接装饰渲染结果） */
  inviewHeadingCount: number
  /** #15：webview JS 堆已用字节数（Chromium performance.memory）；环境不支持为 null */
  jsHeapBytes?: number | null
}

/** 阅读视图性能快照（#7）：一次观测时点的挂载与滚动状态 */
export interface ReadingPerfSnapshot {
  /** 挂载块数 */
  mountedBlocks: number
  /** 容器内全部元素数（含 spacer） */
  contentDomCount: number
  /** 容器 scrollTop（px） */
  scrollTopPx: number
  /** 容器 scrollHeight（px） */
  scrollHeightPx: number
  /** #15：webview JS 堆已用字节数（Chromium performance.memory）；环境不支持为 null */
  jsHeapBytes?: number | null
}

/** 图片槽位状态计数（#10：图片生命周期观测，当前视图内计数） */
export interface ImageStateCounts {
  loading: number
  loaded: number
  error: number
}

/** 图片条目明细观测（#201）：view.state 的 imageEntries 数据形态——失效
 *  与版本刷新链路的细粒度断言载体（appliedSrc 含 ?v= 代次可直接断言） */
export interface ImageEntryProbe {
  src: string
  state: 'loaded' | 'loading' | 'error'
  reason?: string
  appliedSrc?: string
}

function isImageEntryProbe(v: unknown): v is ImageEntryProbe {
  return (
    isObject(v) &&
    isString(v.src) &&
    (v.state === 'loaded' || v.state === 'loading' || v.state === 'error') &&
    (v.reason === undefined || isString(v.reason)) &&
    (v.appliedSrc === undefined || isString(v.appliedSrc))
  )
}

/** 图片槽位探针（#208：当前视图内活跃槽位的最终地址与解码观测） */
export interface ImageSlotProbe {
  /** img 元素最终应用的 src 属性（宿主 webview URI 含 ?v= 代次戳；
   *  槽位尚无 img（未解析）为 null） */
  src: string | null
  /** 浏览器实际解码宽度（load 后为位图宽；img 未创建/未解码为 null，
   *  jsdom 无解码环境为 0） */
  naturalWidth: number | null
  /** 槽位状态（与 data-vsidian-img-state 同步） */
  state: 'loading' | 'loaded' | 'error'
}

/** CSS 契约探针回报（#6）：一段仅经稳定类名定位的内部测试 CSS 是否生效 */
export interface CssProbeReport {
  /** live 一级标题行经 `.vsidian-heading-line-1` 命中的属性值；无目标元素为 null */
  liveHeadingDecorationColor: string | null
  /** 阅读一级标题块经 `.vsidian-reading-heading-1` 命中的属性值；无目标元素为 null */
  readingHeadingDecorationColor: string | null
  /** `.vsidian-view-reading` 上被外部片段覆盖的探针变量值；未覆盖为空（null） */
  readingVarProbe: string | null
  /** #8：live 粗体 span 经 `.vsidian-strong` 命中的属性值；无目标为 null */
  liveStrongDecorationColor: string | null
  /** #8：live 行内代码 span 经 `.vsidian-inline-code` 命中的属性值；无目标为 null */
  liveInlineCodeDecorationColor: string | null
  /** #139：live HTML 注释 span 经 `.vsidian-html-comment` 命中的属性值；无目标为 null */
  liveHtmlCommentDecorationColor: string | null
  /** #8：live 代码行经 `.vsidian-code-line` 命中的属性值；无目标为 null */
  liveCodeLineDecorationColor: string | null
  /** #8：阅读视图内语义 strong 经 `.vsidian-view-reading strong` 命中的属性值 */
  readingStrongDecorationColor: string | null
  /** #9：live 任务 checkbox 经 `.vsidian-task-checkbox` 命中的属性值；无目标为 null */
  liveTaskCheckboxDecorationColor: string | null
  /** #9：阅读任务 checkbox 经 `.vsidian-reading-task-checkbox` 命中的属性值 */
  readingTaskCheckboxDecorationColor: string | null
  /** #10：live 链接 span 经 `.vsidian-link` 命中的属性值；无目标为 null */
  liveLinkDecorationColor: string | null
  /** #10：阅读链接经 `.vsidian-reading-block a` 命中的属性值；无目标为 null */
  readingLinkDecorationColor: string | null
  /** #10：阅读图片经 `.vsidian-reading-block img.vsidian-image` 命中的属性值 */
  readingImageDecorationColor: string | null
  /** #12：live 表格管道符经 `.vsidian-table-pipe` 命中的属性值；无目标为 null */
  liveTablePipeDecorationColor: string | null
  /** #12：阅读表格经 `.vsidian-reading-block table` 命中的属性值；无目标为 null */
  readingTableDecorationColor: string | null
  /** #11：live 双链经 `.vsidian-wikilink` 命中的属性值；无目标为 null */
  liveWikilinkDecorationColor: string | null
  /** #11：阅读双链经 `.vsidian-reading-block a.vsidian-wikilink` 命中的属性值 */
  readingWikilinkDecorationColor: string | null
  /** #59：live 公式内层 `.katex` 的 computed font-family（katex.min.css 生效
   *  时含 KaTeX 字体族；样式/CSP 失效时回落 body 字体——字体管线观测位） */
  liveMathFontFamily?: string | null
  /** #59：阅读公式内层 `.katex` 的 computed font-family（同上） */
  readingMathFontFamily?: string | null
  /** #129：@font-face 装载观测（document.fonts 总数与已裂数）——片段
   *  相对字体按各自 CSS 文件路径解析可用的字节级证据；FontFaceSet 不可
   *  用（旧环境/jsdom）为 null */
  documentFonts?: { total: number; loaded: number } | null
  /** #129：阅读容器 computed background-image（'none' → null）——片段
   *  相对图片的解析锚点观测（URL 按引用它的 CSS 文件路径解析） */
  readingBackgroundImage?: string | null
  /**
   * #132 Obsidian 原名别名桥探针：键 = 清单条目 ID（或「条目 ID-reading」
   * 视图消歧后缀），值 = 按 **Obsidian 原名选择器** 定位目标元素的
   * text-decoration-color（media/css-contract-probe.css 以原名写探针规则；
   * 别名类未挂上/挂错节点即 null，断言端逐项核对期望 rgb）。选择器表
   * 单一事实源：src/shared/obsidianAlias.ts 的 OBSIDIAN_ALIAS_PROBES。
   */
  obsidianAliases?: Record<string, string | null>
  /**
   * #132 变量别名桥观测：一级标题的 computed color（经 --h1-color 驱动的
   * 可见效果——变量桥生效则随片段设置的 Obsidian 原名变量变化；无目标
   * 元素为 null）。真实片段链路验证：集成用例「Obsidian 变量别名桥」
   */
  obsidianVarProbe?: { liveHeadingColor: string | null; readingHeadingColor: string | null }
  /**
   * #133 界面域样式契约探针：键 = 清单条目 ID（或「条目 ID-视图」消歧
   * 后缀），值 = 按 **vsidian 稳定类名选择器** 在 document 域（界面域目标
   * 不全在两视图容器内——大纲面板挂侧栏）定位目标元素的 computed 自定义属性
   * --vsidian-chrome-probe 的 computed 值（不可见探针，与 outline-color /
   * text-decoration-color 两套既有探针正交；media/css-contract-probe.css 同源
   * 探针规则；类未挂上/
   * 挂错节点即 null）。选择器表单一事实源：src/shared/chromeContract.ts
   * 的 CHROME_CONTRACT_PROBES。
   */
  chromeSelectors?: Record<string, string | null>
  /**
   * #133 界面域可见颜色观测：各区域代表元素的 computed color（随当前
   * viewMode 取对应侧目标；无目标元素为 null）。真实片段链路验证：
   * 集成用例「界面域样式契约」——片段改写这些可见属性即被观测到。
   */
  chromePaint?: {
    mathKatexColor: string | null
    codeCardLabelColor: string | null
    tokKeywordColor: string | null
    mermaidContainerColor: string | null
    outlineLevel1Color: string | null
  }
  /**
   * #133 图表弹窗样式观测：浮层在场时的 computed color（toolbar 与
   * stage 两区）；浮层不在场为 null（弹窗 DOM 只在打开期间存在）。
   * 打开与刷新后样式保持的验证：集成用例「界面域样式契约」。
   */
  chromePopup?: { toolbarColor: string | null; stageColor: string | null } | null
}

/** #34 行号栏观测（view.state 扩展字段）：开关生效态与视口内渲染结果。
 *  口径注意：采集不判 viewMode——reading 态 liveWrapper 仅 display:none
 *  而 DOM 仍在，count/first/last 仍统计隐藏的 live gutter（与 TypographyProbe
 *  对隐藏侧的显式声明同理），不得据此断言"reading 态行号在渲染"。 */
export interface LineGutterProbe {
  /** 设置开关生效态（快照缺键时为定义默认 true） */
  on: boolean
  /** `.cm-lineNumbers .cm-gutterElement` 数（CM6 原生视口有界，远小于全文行数） */
  count: number
  /** 首个行号单元格文本（源行编号起点观测；栏未装配为 null） */
  first: string | null
  /** 末个行号单元格文本（视口尾行号观测；栏未装配为 null） */
  last: string | null
  /** #116 行号几何对齐采样：每条可见行号与所属正文行首可见文本的偏差
   *  采样，主口径为基线差 deltaBaseline（光学对齐看基线；绘制稳定后
   *  采集）。无布局环境（jsdom，含无 canvas 2D 实现）或视口内无可见
   *  文本行时为 null（旧 webview 缺省容忍）。 */
  alignment?: LineGutterAlignment[] | null
}

/** #116 行号对齐采样条目 */
export interface LineGutterAlignment {
  /** 行号文本（源行号） */
  num: string
  /** 基线差（主断言口径，|值| ≤ 1 视为对齐）：数字基线 − 正文行首可见
   *  文本基线的像素差（负 = 行号偏上）。由底边差按两侧各自 computed
   *  font 的 canvas measureText fontBoundingBox descent 换算——行号字号
   *  小于正文（0.75×），两侧 descent 不同，底边重合 ≠ 基线重合。 */
  deltaBaseline: number
  /** 次要上报：数字文本底边 − 正文行首可见文本底边的像素差（旧基线
   *  代理口径，负 = 行号偏上）。保留用于诊断对照，不作断言口径。 */
  deltaBottom: number
}

/**
 * 绘制层探针（view.state 扩展字段）：守护"正文真的可见"这一用户级事实。
 * 由来（P0）：CSP `style-src` 未放行内联样式时，CM6（style-mod）注入的
 * baseTheme 样式表被浏览器拒绝（el.sheet 为 null），.cm-scroller 退化
 * block——无行号时与 flex 视觉等价从未暴露，行号栏加入后 gutter 与正文
 * 上下堆叠、正文被推出视口。既有用例只断言 DOM 数量与几何 x 坐标，均
 * 存活于该缺陷之上，故补此探针断言绘制层。
 * jsdom 无布局能力（rect 恒 0），textVisible 恒 false，不作单测断言依据。
 */
/** #414 T03 标题折叠 UI 绘制观测（采集实体 src/webview/headingFold.ts
 *  的 collectHeadingFoldPaint）：折叠区间数、省略号占位与常显箭头的
 *  绘制态、可折叠行箭头计数与悬停武装态。jsdom 无布局（rect 恒 0），
 *  visible 类字段恒 false，只作真宿主/浏览器断言依据。 */
export interface HeadingFoldPaintProbe {
  /** 有效折叠区间数（派生视图口径） */
  foldCount: number
  /** 首折叠区间省略号占位绘制态（中心点 elementFromPoint 命中） */
  ellipsisVisible: boolean
  /** 省略号文字（'⋯'；不在场为 null） */
  ellipsisText: string | null
  /** 首折叠区间常显箭头绘制态（中心点命中；无折叠箭头为 false） */
  arrowVisible: boolean
  /** 首折叠区间箭头是否在场（折叠态常显右向；无折叠为 false） */
  arrowCollapsed: boolean
  /** 可折叠标题行箭头计数（悬停显现族总量，marker 恒构建） */
  foldableArrowCount: number
  /** 悬停武装态（指针位于正文列左缘以左时编辑器挂 vsidian-fold-hover 类） */
  hoverArmed: boolean
  /** 首折叠区间隐藏区首个非空行文本是否仍被绘制（不可见断言面：折叠后
   *  应 false；无折叠为 null） */
  hiddenLinePainted: boolean | null
}

/** #655（T04）Callout 折叠 UI 绘制观测（采集实体 src/webview/calloutFold.ts
 *  的 collectCalloutFoldPaint）：可折叠箭头计数、收起区间数、首收起
 *  callout 的箭头绘制态/标题可见、隐藏正文行是否仍被绘制。结构性字段
 *  （计数/类判定）jsdom 可断言；visible 类字段只作真宿主/浏览器断言依据。 */
export interface CalloutFoldPaintProbe {
  /** 可折叠 callout 区间总数（派生视图口径——无符号与标题-only 不计） */
  foldableCount: number
  /** 收起中的区间数（默认 `-` + 手动收起） */
  foldCount: number
  /** 视口内已绘制箭头控件计数（.callout-fold DOM 实测；触及标题行的退场） */
  arrowCount: number
  /** 首收起 callout 箭头绘制态（中心点 elementFromPoint 命中） */
  firstArrowVisible: boolean
  /** 首收起箭头是否携带 is-collapsed 类（T01 固定口径） */
  firstArrowCollapsedClass: boolean
  /** 首收起 callout 标题文字是否可见（收起只隐正文；无收起为 null） */
  titleVisible: boolean | null
  /** 首收起区间隐藏正文行是否仍被绘制（不可见断言面：收起后应 false；
   *  无收起为 null） */
  hiddenBodyPainted: boolean | null
}

/** #655（T04）阅读态 callout 折叠绘制观测（采集实体 src/webview/
 *  readingVirtualView.ts 的 collectCalloutFoldPaint）：阅读视图消费折叠
 *  视图后的箭头/收起呈现——箭头计数、收起 callout 的 content 是否仍
 *  绘制（CSS display:none 断言面）与标题可见。 */
export interface ReadingCalloutFoldPaintProbe {
  /** 已挂载块内注入的箭头控件计数 */
  arrowCount: number
  /** 收起中的 callout 计数（is-collapsed 类实测） */
  foldCount: number
  /** 首收起 callout 的 .callout-content 是否已隐藏（display:none 实测；
   *  无收起为 null） */
  contentHidden: boolean | null
  /** 首收起 callout 标题元素是否可见（无收起为 null） */
  titleVisible: boolean | null
}

/** #419 阅读态标题折叠绘制观测（采集实体 src/webview/readingVirtualView.ts
 *  的 collectFoldPaint）：阅读视图消费 Live 折叠状态集后的折叠呈现观测
 *  ——折叠区间数、可折叠标题箭头计数、首折叠标题的省略号/箭头绘制态、
 *  隐藏内容是否仍被绘制（结构性文本采样 + elementFromPoint 绘制层双
 *  口径）。jsdom 无布局（rect 恒 0），visible 类字段恒 false，只作真
 *  宿主/浏览器断言依据。 */
export interface ReadingFoldPaintProbe {
  /** 有效折叠区间数（与 Live 派生同口径——同一状态集） */
  foldCount: number
  /** 可折叠标题区间总数（与 Live 派生同口径的 span 计数；阅读侧箭头
   *  只装于 heading 块——列表/引用内标题可折叠但无阅读箭头身份，此计数
   *  含之，可大于实际箭头数，见规格已知边界） */
  foldableArrowCount: number
  /** 首折叠标题省略号占位绘制态（中心点 elementFromPoint 命中） */
  ellipsisVisible: boolean
  /** 省略号文字（'⋯'；不在场为 null） */
  ellipsisText: string | null
  /** 首折叠标题箭头绘制态（折叠态常显右向） */
  arrowVisible: boolean
  /** 首折叠标题箭头是否在场（无折叠为 false） */
  arrowCollapsed: boolean
  /** 首折叠区间隐藏文本采样是否仍在容器 DOM（结构性「不可见」断言面：
   *  块被移出可见序列即 false；无折叠为 null） */
  hiddenTextInDom: boolean | null
  /** 首折叠区间隐藏文本是否仍被绘制（elementFromPoint 命中含该文本；
   *  jsdom 恒 false，真宿主/浏览器断言依据；无折叠为 null） */
  hiddenLinePainted: boolean | null
}

/** #743 单个淡显副本（.vsidian-html-faded-source）的计算呈现：命中绘制 + computed
 *  值。无副本时 visible=false、其余 null */
export interface HtmlFadedPaint {
  /** rect 有面积且 elementFromPoint 命中（真宿主集成断言依据） */
  visible: boolean
  /** computed opacity（弱化档 0.55） */
  opacity: string | null
  /** computed font-family（编辑器字体） */
  fontFamily: string | null
  /** computed white-space（pre-wrap——保留缩进并折行） */
  whiteSpace: string | null
  /** 副本文本（= 片段源码原文） */
  text: string | null
}

export interface MinimapPaintProbe {
  /** 预览地图左缘变更条实际非透明像素数。 */
  gitPixels?: number
  scrollbarPainted?: boolean
  nativeVerticalGutter?: number
  visible: boolean
  sliderPainted: boolean
  sliderColor: string
  inkPixels: number
  findPixels: number
  cursorPixels: number
  sampleInk: number
  visibleLines: number
  firstSourceLine: number
  lastSourceLine: number
  previewMounts?: number
  mountedCaptures?: number
  rowPitch?: number
  offset?: number
  rasterMs?: number
  renderedSpans?: readonly { fromLine: number; toLine: number; y: number; height: number;
    naturalHeight: number; columnWidth: number; origin: 'mounted' | 'preview' }[]
}

export interface GitGutterPaintProbe {
  enabled: boolean
  mounted: boolean
  items: {
    line: number
    endLine: number
    kind: 'added' | 'modified' | 'deleted'
    layer: GitGutterLayer
    edge?: 'top' | 'bottom'
    pattern: 'solid' | 'striped' | 'outline'
    painted: boolean
  }[]
}

/** 链接前置图标绘制层观测（视口/当前活动视图内实际可见的图标计数）。 */
export interface LinkIconsPaintProbe {
  visible: number
  localImages: number
  webImages: number
  webFallbacks: number
}

export interface PaintProbe {
  footnotes?: { labels: string; raised: boolean; tinted: boolean; backs: number }
  imageAccess?: { count: number; file: string; reason: string; button: string; manage: string; background: string; widths: number[] }
  /** 主 Live 装订线的真实尺寸、计算样式与视口内命中（不枚举隐藏源码行）。 */
  gitGutter?: GitGutterPaintProbe
  /** 链接前置图标在当前活动视图中的实际绘制计数（Live/Reading 同口径）。 */
  linkIcons?: LinkIconsPaintProbe
  /** 当前编辑器主题、真实计算色与字体。 */
  editorTheme?: { id: string; backgroundColor: string; color: string; heading1Color: string;
    headingFont?: string; inlineCodeFont?: string; heading1Size?: string; inlineCodeSize?: string }
  /** 显式 view.state 请求才读回地图 Canvas 像素。 */
  minimap?: MinimapPaintProbe
  /** 工具栏文件夹导出项在菜单打开时可命中，关闭时不可见。 */
  exportMenuFolderPainted?: boolean
  /** 左侧栏的交互面命中与临时标签斜体。 */
  workspaceFiles?: {
    /** 最近应用的宿主开合快照；首次快照到达前缺省，不能视为已收起。 */
    snapshotOpen?: boolean
    togglePainted: boolean; panelPainted: boolean; currentFilePainted: boolean; treeActionsPainted?: boolean; menuPainted?: boolean
    menuExportPainted?: boolean
    widthHandlePainted?: boolean; heightHandlePainted?: boolean; previewTabPainted?: boolean
    currentIconPainted?: boolean; currentGitBadge?: string; neutralRootPainted?: boolean
    /** 当前文件行内容区末端到左栏外缘的距离，含边线与操作预留。 */
    currentFileEndInset?: number
    scmSelected?: boolean; scmBadgePainted?: boolean; scmFilePainted?: boolean; scmGraphPainted?: boolean
    scmUpstreamGapPainted?: boolean
    scmHashCopyPainted?: boolean; scmCodePainted?: boolean; scmHistoryFilePainted?: boolean
    /** 当前图表仓库已结束写入和暂存检查，实际可命中的远程操作。 */
    scmRemoteReady?: 'publish' | 'sync'
    scmPinned?: boolean; scmFiltered?: boolean; scmConflict?: boolean
  }
  /** Live 文末：真实行盒、文字命中与下方留白（按需视口探针）。 */
  liveEnd?: { lineTopPx: number; endGapPx: number; textPainted: boolean; blankBelow: boolean }
  /** Live 首个可见无序项的字形与独立缩进（源码态 content 为 none）。 */
  liveListMarker?: { content: string; color: string; indentPx: number }
  /** #305 本地轻提示：不拦截命中，文字范围与样式确认实际可见。 */
  toast?: { visible: boolean; text: string; severity: string; background: string; foreground: string; pointerEvents: string }
  /** T05（#544）悬停引用浮窗绘制观测（无浮窗时缺省）：elementFromPoint
   *  命中浮窗容器（真实布局可见，非 DOM 存在性）+ computed 背景/边框
   *  （hover-popup 历史样式命中证据——样式注入失效时任一失守） */
  hoverPopup?: {
    hit: boolean
    background: string | null
    borderWidth: string | null
    errorState: boolean
    imageWidth?: number
    nestedPdfPainted?: boolean
  }
  /** #414 T03 标题折叠 UI 绘制观测（无 Live 视图时缺省） */
  headingFold?: HeadingFoldPaintProbe
  /** #419 阅读态标题折叠绘制观测（仅 reading 模式采集；无折叠交互装配
   *  时缺省） */
  readingFold?: ReadingFoldPaintProbe
  /** #655（T04）Callout 折叠绘制观测（无 Live 视图时缺省） */
  calloutFold?: CalloutFoldPaintProbe
  /** 当前模式可见的 Callout 标识、标题计算色与自定义图标的实际宽度。 */
  calloutAppearance?: Array<{ id: string; color: string; svgWidth: number }>
  /** #655（T04）阅读态 callout 折叠绘制观测（仅 reading 模式采集） */
  readingCalloutFold?: ReadingCalloutFoldPaintProbe
  /** #358 T09 渲染提供者接管绘制观测：文档内图形容器的生效提供者与
   *  绘制层证据（组件容器计算色/几何；SVG 在场数按容器所有权分桶）——
   *  「实际选中内容」的断言面（非 DOM 存在性）。无图形容器为空数组
   *  （graphic 名已被 #111 图形交互探针占用，此处命名 renderers） */
  renderers?: {
    containers: Array<{
      language: string
      /** 生效提供者（'builtin' 或 `${addonId}/${rendererId}`） */
      provider: string
      /** 挂载目标模式（live widget / 阅读块） */
      mode: string
      state: string | null
      /** 组件渲染内容代表元素的 computed backgroundColor（选择序见
       *  graphicRendererContentEl；无代表内容时 null。内置容器命中 svg 本体，
       *  色值通常透明，无组件样式语义） */
      color: string | null
      /** 组件渲染内容宽度（px；非零 = 真实布局。代表元素选择序见
       *  graphicRendererContentEl：断言锚 → svg → 已解码 img → 可见文本叶子） */
      width: number
      /** 已解码的组件图像固有宽度（px），与布局宽度一起区分出图和错误占位。 */
      imageWidth?: number
    }>
    /** 内置容器内的 SVG 在场数（无所有权标记的历史容器一并计入；组件
     *  接管容器渲染出的 SVG 不计入——#629 前按类名全量计数会误计） */
    builtinSvg: number
    /** 组件接管容器内的 SVG 在场数（#629）：真渲染 SVG 的组件 ≥1，
     *  error 占位/纯文本组件为 0——组件渲染成败的可区分信号 */
    addonSvg: number
    /** #361 T12 诊断观测：webview 桥生效表版本（null = 桥侧无表） */
    tableVersion?: number | null
    /** #361 T12 诊断观测：动态渲染型围栏语言集快照（发射判定的输入面） */
    dynamicLanguages?: string[]
  }
  /** 首个含文本行：首字符 rect 在视口内且 elementFromPoint 命中内容区。
   *  覆盖物（冲突暂停横幅、查找面板等绝对定位元素）遮挡首 8 行文本时同样
   *  返回 false——失败排障时先排除覆盖物再怀疑 CSP 样式失效 */
  textVisible: boolean
  /** `.cm-scroller` computed display：CM6 baseTheme 存活时为 'flex' */
  scrollerDisplay: string | null
  /** 行号栏 computed user-select（'none' = 禁选；栏未装配为 null） */
  gutterUserSelect: string | null
  /** 真宿主中通过文字可见性、面积与命中检查的行号文本。 */
  visibleLineNumbers?: string[]
  /** 确实绘制了警告色背景的表格问题行号。 */
  tableFallbackWarningLines?: string[]
  /** CM6 明暗声明当前激活态（EditorView.darkTheme facet 实值）。随宿主
   *  body 主题 class 动态跟随；激活后 baseTheme 内建变体接管 caret 等
   *  颜色——本扩展不硬编码光标色（深色主题黑底黑光标回归的观测位） */
  darkTheme: boolean
  /** `.cm-content` computed caret-color（'rgb(...)' 文本）。#237 多光标
   *  开启时 drawSelection 隐藏原生 caret（恒 transparent），光标颜色证据
   *  移至 drawnCursorColor；关闭多光标时 CM6 光标即原生 caret，颜色由
   *  baseTheme 明暗变体决定（light=black / dark=white）；jsdom 无 CSS
   *  引擎为 null */
  caretColor: string | null
  /** #237 绘制光标 `.cm-cursor` 的 computed borderLeftColor（'rgb(...)'
   *  文本；多光标开→drawSelection 绘制，baseTheme 明暗变体 light=black /
   *  dark=#ddd）。元素不在场（多光标关、未聚焦或 jsdom）为 null */
  drawnCursorColor?: string | null
  /** 阅读查找隐藏源码反馈：当前文字真实命中且有背景才视为 visible。 */
  readingFindSource?: { visible: boolean; text: string; current: string; background: string | null }
  /** #42/#43 表格绘制：真宿主文本命中与计算样式；无表格/未选中为 null。 */
  table?: {
    cellVisible: boolean
    /** 真宿主光标（零宽格使用格内绘制指示）的命中列；无可见光标时为 null。 */
    caretGridColumn?: number | null
    delimiterDisplay?: string | null
    headerCellBackgrounds?: string[]
    caretDomColumn?: number | null
    caretNativeRectHeight?: number | null
    caretInputRectHeight?: number | null
    cellBreakDisplay?: string | null
    /** #213 数据行/分隔行行级 computed background-color（取首个网格数据行
     *  [data-vsidian-table-row="row"]；无表格为 null）。默认透明断言依据。 */
    dataRowLineBackground?: string | null
    gridDisplay: string | null
    cellBorderWidth: string | null
    cellInlinePadding?: { start: string; end: string }
    rowOutlineColor: string | null
    rowOutlineWidth: string | null
    rowBackgroundColor: string | null
    columnBorderColor: string | null
    columnBorderWidth: string | null
    columnRightBorderWidth: string | null
    columnTopBorderWidth: string | null
    columnBottomBorderWidth: string | null
    columnBackgroundColor: string | null
    regionCellCount?: number
    regionBackgroundColor?: string | null
    regionBorderColor?: string | null
    regionTopBorderWidth?: string | null
    regionLeftBorderWidth?: string | null
    readingColumnWidths?: number[]
    readingScrollbarAtBottom?: boolean
    /** 阅读表头相对主视口的绘制与命中（优先选取冻结表头）。 */
    readingStickyHeader?: {
      active: boolean
      topDeltaPx: number
      opaqueBg: boolean
      hitIsHeader: boolean
    }
  }
  /** #59 公式绘制：当前激活视图内首个公式的实际可见性与计数。
   *  jsdom 无布局（rect 恒 0），visible 恒 false，只作真宿主集成断言依据；
   *  live 态探 live 侧 .vsidian-math，reading 态探阅读容器（另一侧
   *  display:none 的 rect 全 0，不作依据）。无公式时整个字段缺省。 */
  math?: {
    /** 首个公式的 rect 有面积且 elementFromPoint 命中其所在容器 */
    visible: boolean
    /** 该公式外层 computed display（'none' = 未绘制） */
    display: string | null
    /** 当前激活视图内 .vsidian-math / .vsidian-math-error 元素数 */
    count: number
  }
  /** #60 Mermaid 图绘制：当前激活视图内图表容器的实际可见性与分态计数。
   *  jsdom 无布局（rect 恒 0），visible 恒 false，只作真宿主集成断言依据；
   *  live 态探 live 侧 .vsidian-mermaid，reading 态探阅读容器。无图时缺省。 */
  mermaid?: {
    /** 视口与裁切祖先交集内，至少一张 SVG 的可见图形子节点被命中 */
    visible: boolean
    /** 首个图表容器 computed display（'none' = 未绘制） */
    display: string | null
    /** state=rendered（内含 SVG）的容器数 */
    rendered: number
    /** state=error（降级态）的容器数 */
    error: number
    /** 当前激活视图内 .vsidian-mermaid 容器总数 */
    count: number
  }
  /** #106 分割线绘制：当前激活视图内渲染态横线的实际可见性与计数。可见性
   *  口径 = 任一候选命中（首个候选可能滚出视口，取首条会把「新分割线已
   *  绘制」误判为不可见，hr.md 插入用例实测）；display/backgroundImage/
   *  borderTopWidth 取该命中元素，全不命中时取首条供字段观测。jsdom 无
   *  布局（rect 恒 0），visible 恒 false，只作真宿主集成断言依据；live
   *  态探渲染 widget .vsidian-hr（光标触及该行时源码显形、计数归零），
   *  reading 态探阅读容器内原生 <hr>。无分割线时整个字段缺省。 */
  hr?: {
    /** 任一横线元素的 rect 有面积且 elementFromPoint 命中 */
    visible: boolean
    /** 该横线元素 computed display（'none' = 未绘制） */
    display: string | null
    /** computed background-image（live 态横线以居中渐变落笔，'none' = 未绘制） */
    backgroundImage: string | null
    /** computed border-top-width（reading 态原生 <hr> 以 border-top 落笔） */
    borderTopWidth: string | null
    /** 当前激活视图内横线元素总数 */
    count: number
  }
  /** #105 高亮绘制：当前激活视图内高亮元素的实际可见性与计数（可见性
   *  口径 = 任一候选命中，同 hr 探针；字段取该命中元素，全不命中时取
   *  首条供观测）。live 态探 .vsidian-highlight span，reading 态探 mark。
   *  backgroundColor 证明底色真实画出（'rgba(0, 0, 0, 0)' = 透明，样式
   *  注入失效的信号）；delimitersHidden 为 live 态 == 定界符隐藏观测
   *  （激活视口文本不含 == 且高亮 span 存在——文本口径不依赖布局，
   *  jsdom 同样成立），reading 态该字段 null（定界符天然不进渲染产物）。
   *  无高亮时整个字段缺省。 */
  highlight?: {
    /** 任一高亮元素的 rect 有面积且 elementFromPoint 命中 */
    visible: boolean
    /** 该元素 computed display（'none' = 未绘制） */
    display: string | null
    /** 该元素 computed background-color */
    backgroundColor: string | null
    /** 当前激活视图内高亮元素数 */
    count: number
    /** live 态：视口内源文 == 已被隐藏装饰移除（false = 光标触及显形中） */
    delimitersHidden: boolean | null
  }
  /** #111 图形化代码块按钮组与图表弹窗绘制：当前激活视图内 frame/按钮
   *  计数与浮层状态（按钮显隐由 CSS 悬停承担，此处观测 DOM 在场与
   *  渲染成功态联动；浮层覆盖为真实绘制断言依据）。无图形块时缺省。 */
  graphic?: {
    /** 当前激活视图内 .vsidian-graphic-frame 数 */
    frames: number
    /** edit 按钮数（仅 live 视图发射；阅读恒 0） */
    editButtons: number
    /** popup 按钮数（两视图均发射） */
    popupButtons: number
    /** 图表弹窗浮层在场（document 级单例） */
    overlay: boolean
    /** 浮层实际遮蔽正文：backdrop 几何中心被浮层子树占据且可见（jsdom
     *  无布局恒 false，真宿主集成断言依据，与 mermaid.visible 同口径） */
    overlayVisible: boolean
    /** 浮层内 SVG 已装载 */
    overlaySvg: boolean
  }
  /** #212 图片按钮组与图片弹窗绘制：图片挂载的同款 chrome（live 槽位内
   *  与阅读 frame 内，排除链接内嵌/表格内不发射形态）与图片弹窗浮层
   *  状态（document 级单例，与图表弹窗互斥）。计数只统计 loaded 态图片
   *  （规格语义「loaded 态才有按钮」；loading/error 的 frame 类在场但
   *  不计）。无图片时缺省。 */
  imageChrome?: {
    /** 聚焦时工具栏与图片相对滚动口顶边的距离，以及预览按钮中心是否可点。 */
    focusedToolbar?: { frameTop: number; top: number; popupHit: boolean }
    /** 当前激活视图内 loaded 图片的按钮组宿主数 */
    frames: number
    /** edit 按钮数（仅 live 视图发射；阅读恒 0） */
    editButtons: number
    /** popup 按钮数（两视图均发射） */
    popupButtons: number
    /** 图片弹窗浮层在场 */
    overlay: boolean
    /** 浮层实际遮蔽正文（jsdom 无布局恒 false，真宿主集成断言依据） */
    overlayVisible: boolean
    /** 浮层内图片已装载（img 元素在场且 loaded 态） */
    overlayImgLoaded: boolean
  }
  /** #569（T04）文档样式绘制观测：head 产物元素键集（装载面在场）与
   *  Reading 主容器直接子块的计算色（文档样式命中的绘制层证据——
   *  「仅产物元素在场不通过」的验收口径）。无产物时整个字段缺省。 */
  docStyle?: {
    /** head 内全部产物元素的 docScope 键（主文档 'doc' + 嵌入派生键） */
    scopes: string[]
    /** 主文档产物规则数 */
    mainRules: number
    /** Reading 主容器直接子首个段落的计算色（无 Reading 视图为 null） */
    readingParagraphColor: string | null
    /** Reading 主容器直接子首个标题的计算色（无 Reading 视图为 null） */
    readingHeadingColor: string | null
    /** 工具栏计算色（排除面基线对照——定向规则不得改写它） */
    toolbarColor: string | null
    /** 原生 HTML 内嵌入卡首段的实际绘制与计算色。 */
    nativeEmbed?: { visible: boolean; color: string; background: string }
  }
  /** #567（T02）块级原生 HTML 绘制观测：当前激活视图内 html 块渲染根的
   *  计数与真实可见性（elementFromPoint 命中——jsdom 无布局恒 false，
   *  只作真宿主集成断言依据）。mergedCell 是合并单元格的绘制层证据
   *  （colspan/rowspan 格命中 + computed 边框宽——「仅元素数量不通过」
   *  的验收口径）；scripts/eventAttrs 为净化负向证据（渲染根内 script
   *  元素与 on* 属性残留计数，期望恒 0）。无 html 块时整个字段缺省。 */
  html?: {
    /** 当前激活视图内渲染根数（live：.vsidian-live-html / reading：
     *  .vsidian-reading-html） */
    roots: number
    /** 任一渲染根 rect 有面积且 elementFromPoint 命中自身子树 */
    visible: boolean
    /** 首个带 colspan/rowspan 的表格格命中证据（无合并单元格为 null） */
    mergedCell: { hit: boolean; borderWidth: string | null } | null
    /** 净化负向：渲染根内 script 元素数（期望 0） */
    scripts: number
    /** 净化负向：渲染根内 on* 事件属性数（期望 0） */
    eventAttrs: number
    /** #568（T03）行内原生 HTML 绘制面：live 行内宿主 / reading 原位
     *  渲染的行内颜色元素观测（无包装类——按 [style*=color] 圈定） */
    inline: {
      /** live：.vsidian-live-inline-html 宿主数；reading：容器内带行内
       *  颜色样式且不在块级 html 块内的原生元素数 */
      roots: number
      /** 任一观测元素 rect 有面积且 elementFromPoint 命中自身子树 */
      visible: boolean
      /** 首个观测元素 computed color（span 内联颜色绘制证据；无则 null） */
      color: string | null
      /** br 换行绘制证据：live = 行内宿主子树 br 数；reading = 容器内
       *  非代码块 br 数（原子 br 片段无颜色元素，颜色圈定不到） */
      brs: number
      /** 净化负向：观测面子树内 script 元素数（期望 0） */
      scripts: number
      /** 净化负向：观测面子树内 on* 事件属性数（期望 0） */
      eventAttrs: number
    }
    /** #570（T05）HTML/CSS 资源绘制面：图片装载态（管理器回包应用 +
     *  loaded 确认）、srcset 重组、媒体属性改写（成功解析后属性为绝对
     *  地址）与文档样式产物 url() 解析应用计数 */
    resources: {
      imgs: number
      imgLoaded: number
      imgAppliedSrc: string | null
      /** 全部已应用地址（A/B 归属断言——按路径段区分来源文档） */
      imgAppliedSrcs: string[]
      srcsetApplied: number
      srcsetPending: number
      mediaResolved: number
      /** 各 docScope 产物的 url() 解析计数（归属断言按 scope 分别检） */
      docStyleProducts: Array<{ scope: string; resolvedUrls: number; totalUrls: number }>
      /** 首个已解析 CSS URL（失效重取的地址变化断言） */
      firstResolvedCssUrl: string | null
    }
    /** #571（T06）表单与媒体交互面：控件计数、details 展开态（真实 open
     *  属性）与媒体真实装载/播放态（readyState/currentTime——非标签存在
     *  断言）。作用域 = 当前模式内容域（含行内片段与嵌入卡内容）。 */
    interact: {
      /** input/select/textarea/button 控件计数 */
      controls: number
      detailsTotal: number
      /** 展开（open 属性真实翻转）的 details 数 */
      detailsOpen: number
      /** 至少一个非 summary 子元素实际绘制在视口内的 details 数 */
      detailsBodiesPainted: number
      mediaTotal: number
      /** 未暂停且未结束的媒体数（真实播放中） */
      mediaPlaying: number
      mediaPaused: number
      /** 首个媒体就绪态（0 无数据 … 4 可播；≥2 = 已有当前帧数据） */
      mediaReadyState: number | null
      /** 首个媒体播放进度（秒；>0 即解码器真实推进） */
      mediaCurrentTime: number | null
      /** 首个媒体网络状态（0 空 / 1 空闲 / 2 装载中 / 3 无来源） */
      mediaNetworkState: number | null
      /** 首个媒体错误码（MediaError.code；无错误 null——不可用格式的真实
       *  状态证据，不将不支持编码声明为已支持） */
      mediaError: number | null
      /** 全部媒体就绪态（多元素矩阵断言） */
      mediaReadyStates: number[]
    }
    /** #573（T08）SVG/MathML 与混合命名空间绘制面：实际绘制证据（真宿主
     *  /浏览器断言面——可见且 rect 有面积即真实排版；jsdom 无布局恒
     *  false 只作计数回归）+ foreignObject/渐变引用/ID 作用域前缀观测
     *  与隐藏负向对照（#576 Standards：探针不恒真的钉子） */
    svgMath: {
      /** 渲染根内 svg 元素数 */
      svgs: number
      /** 任一 svg 可见且 rect 有面积（实际绘制，非 DOM 存在性；可见 =
       *  visibility 非 hidden 且 opacity 非 0——隐藏元素 rect 仍可能有
       *  面积，不当作绘制证据） */
      svgPainted: boolean
      /** 可见且绘制的 svg 计数（量化面） */
      svgPaintedCount: number
      /** 渲染根内 math 元素数 */
      maths: number
      /** 任一 math 可见且 rect 有面积（MathML 结构实际绘制） */
      mathPainted: boolean
      /** 可见且绘制的 math 计数 */
      mathPaintedCount: number
      /** 隐藏对照元素计数（display:none 或 visibility:hidden 的 svg/math
       *  ——集成用例负向控制在场面） */
      hiddenControls: number
      /** 隐藏对照中被误判绘制的计数（**应恒 0**——探针不恒真的钉子） */
      hiddenPainted: number
      /** foreignObject 混合内容计数 */
      foreignObjects: number
      /** fill/stroke/filter/clip-path 属性含 url(#id) 的渐变/引用计数 */
      gradientRefs: number
      /** 带作用域前缀的 url(#…) 引用计数（B 域引用不指向 A 的证据） */
      scopedGradientRefs: number
      /** 带 ID 作用域前缀（vs<scope>--）的产物 id 计数（B/C 前缀化证据） */
      scopedIds: number
      /** 带前缀 id 元素中 computed stroke 非 none 的计数（B 的 CSS #id
       *  选择器协同命中并绘制的证据） */
      scopedStrokePainted: number
    }
    /** #572（T07）iframe 绘制面：当前激活内容域内白名单帧的装配属性
     *  （sandbox 系统强制面）、src 归属改写与 Live 命中接管层计数。
     *  **帧内内容可见性不在此断言**（沙箱/跨域帧对父文档不可读——
     *  「load 事件或 DOM 存在不当作可见证据」的口径），内容可见证据
     *  在 browser 层经 CDP 帧读取。 */
    iframes?: {
      /** 白名单帧数（data-vsidian-iframe 标记） */
      frames: number
      /** 各帧 sandbox 属性值序列（装配面钉住：https=allow-scripts、其余空） */
      sandboxes: string[]
      /** 各帧 src 属性值序列（本地解析改写断言；srcdoc 帧为 null 形态缺省） */
      srcs: Array<string | null>
      /** srcdoc 在场帧数（内容形态矩阵） */
      srcdocFrames: number
      /** Live 命中接管层数（Reading 恒 0——不接管原生交互） */
      shields: number
      /** 任一帧（或其 wrapper）rect 有面积且 elementFromPoint 命中
       *  （jsdom 无布局恒 false，真宿主集成断言依据） */
      visible: boolean
    }
    /** #742 渲染区点击保护面：恒产出（Reading 下没有块级 Live 宿主——hosts 与
     *  shields 为 0、interactive 与 uneditable 为 false，不构成断言依据）。
     *  可交互面是否在最上层、宿主是否不可键入——集成绘制层断言依据（命中观测，
     *  非 DOM 存在性） */
    guard?: {
      /** 块级 Live 宿主数 */
      hosts: number
      /** 宿主内全部控件与帧的可视区中心命中其自身（遮挡层在场时命中落到遮挡层） */
      interactive: boolean
      /** 全部宿主 contenteditable=false（CM6 对 widget DOM 的自动置位——渲染内容不是键入目标） */
      uneditable: boolean
      /** 块级宿主内的命中层数（#742 后期望 0） */
      shields: number
      /** 未命中自身的目标清单（诊断面；为空即全部命中） */
      misses: string[]
    }
    /** #743 源码淡显绘制面：当前激活内容域内淡显副本（.vsidian-html-faded-source）
     *  的在场数与各形态首个副本的计算呈现——设置开且片段隐身时 Live 侧 > 0，Reading
     *  恒 0。绘制层证据（computed opacity + 命中），非 DOM 存在性。 */
    faded?: {
      /** 淡显副本数 */
      copies: number
      /** 任一副本 rect 有面积且 elementFromPoint 命中（真宿主集成断言依据） */
      visible: boolean
      /** 行内宿主内首个副本的呈现 */
      inline: HtmlFadedPaint
      /** 块级宿主内首个副本的呈现 */
      block: HtmlFadedPaint
    }
  }
  /** #89 快速操作条的真实绘制、流内布局与已应用态。 */
  quickActions?: {
    open: boolean
    togglePainted: boolean
    barPainted: boolean
    boldPainted: boolean
    activePainted: boolean
    menuPainted: boolean
    barBelowToolbar: boolean
    editorBelowBar: boolean
  }
  /** #79 代码块卡片绘制：当前激活视图内卡片头部横带的实际可见性与计数。
   *  jsdom 无布局（rect 恒 0），visible 恒 false，只作真宿主集成断言依据；
   *  live 态探 live 侧头部 widget，reading 态探阅读容器（#84 起同源类名）。
   *  无卡片（设置关闭/无围栏）时整个字段缺省。 */
  code?: {
    /** 首个头部横带的 rect 有面积且 elementFromPoint 命中 */
    visible: boolean
    /** 首个头部横带 computed display（'none' = 未绘制） */
    display: string | null
    /** 首个头部语言标签文本（如 'JavaScript'；无头部时 null） */
    label: string | null
    /** 当前激活视图内 .vsidian-code-card-header 头部数 */
    headerCount: number
    /** 当前激活视图内 .vsidian-code-card-line 行数（含被清空的围栏行） */
    cardLineCount: number
    /** #80 视口内卡内行号文本序列（如 ['1','2','3']；关闭或无行为 null） */
    lineNumberTexts?: string[] | null
    /** #81 呈现态复制按钮在场数（编辑态同样常驻，收起态不发射） */
    copyCount?: number
    /** #82 视口内收起态头部数（chevron -collapsed 计数） */
    foldedCount?: number
    /** #83 视口内 tok-* token 元素数（高亮关闭或无引擎语言为 0） */
    tokenCount?: number
    /** #389 bounded paint observation on the existing passive view-state snapshot. */
    tokenPaint?: Array<{
      text: string; classes: string; color: string; visible: boolean
      diffBackground?: string
      markdownStyle?: { fontWeight: string; fontStyle: string; backgroundColor: string }
    }>
    /** 阅读视口底栏画在底边且当前操作代码块。 */
    readingScrollbarAtBottom?: boolean
    /** 横条真实绘制于当前代码块末尾。 */
    readingScrollbarAtCodeBottom?: boolean
    /** 嵌套代码横条真实绘制于其滚动容器底边。 */
    readingScrollbarAtContainerBottom?: boolean
    /** 全部头部语言标签序列（DOM 顺序；渲染型围栏接入后断言 Mermaid 标签在场） */
    labels?: string[]
  }
  /** frontmatter 卡片绘制观测（折叠链路）：当前激活视图内标题栏在场时
   *  提供——rowCount 键值行数（收起态归零）、foldedCount 收起态 chevron
   *  数、editCount 修改按钮数（收起态不发射）、cardFoldedCount live
   *  收起首行类数、tableFoldedCount 阅读收起表格类数 */
  fm?: {
    rowCount: number
    foldedCount: number
    editCount: number
    cardFoldedCount: number
    tableFoldedCount: number
    deleteVisible?: boolean
    deleteArmed?: boolean
    yamlHighlight?: boolean
    fencesDimmed?: boolean
    popoverVisible?: boolean
    popoverErrorVisible?: boolean
    /** 在场浮层的独立 CM6 草稿；不代表宿主文档已写入。 */
    popoverSource?: string
  }
  /** #55 标题行绘制观测：视口内已挂载的 .vsidian-heading-inview 行的
   *  distinct 计算值（box-shadow 应为 'none'、border-left-width 应为
   *  '0px'——标题行不得绘制左缘竖线）；无挂载标题行为 null。
   *  jsdom 无 CSS 引擎，值不可作单测断言依据（同 textVisible 口径） */
  heading?: {
    inviewCount: number
    boxShadowValues: string[]
    borderLeftWidthValues: string[]
  } | null
  /** 大纲菜单打开时，递归折叠图标有实际遮罩且中心点可命中。 */
  outlineMenuIconPainted?: boolean
  /** #183 统一右键菜单绘制：浮层在场（瞬态挂载）时的实际可见性
   *  （elementFromPoint 命中——样式注入失效时 DOM 在场但命中失败）、
   *  分组线与置灰计数（安全降级矩阵的绘制层证据）；菜单关闭时缺省。
   *  jsdom 无布局恒 false，只作真宿主集成断言依据 */
  contextMenu?: {
    visible: boolean
    display: string | null
    separatorCount: number
    disabledCount: number
    /** #438 图形专属簇观测：菜单内 graphicOps 组在场项与置灰项的命令集
     *  （注册表驱动派生）。簇不在场（zone≠graphic）为 null——集成绘制层
     *  断言钉簇呈现与置灰态（渲染失败/无 svg 能力三项置灰） */
    graphicOps?: { commands: string[]; disabled: string[] } | null
    /** #439 场景命令呈现证据：全部菜单按钮的 command 集（含子菜单叶命令
     *  ——「场景三项在不在菜单里」的绘制层断言输入） */
    commands?: string[]
    /** #359 T10 组件菜单项观测（data-vsidian-command 含点 = 命名空间
     *  运行期项——集成断言组件簇在场/回收的绘制层证据） */
    addonCommands?: string[]
    /** #437 表格专属簇命令清单（以结构操作首项锚定组容器列出组内全部命令；
     *  簇不在场时缺省——集成绘制层断言簇渲染证据） */
    tableCommands?: string[]
  }
  /** #865 标准联想列表绘制命中与当前键盘高亮。 */
  suggestions?: {
    visible: boolean; activeLabel: string | null; itemCount: number
    searchFocused?: boolean; preview?: string; gridColumns?: number; customSlot?: string; cellPainted?: boolean
    /** 双链替代列表与内置列表同口径：失效待重查时不报旧凭据的版本。 */
    blockResultVersion?: number
  }
  /** #376 T01 双链联想候选绘制：浮层在场（会话开启）时的实际可见性
   *  （elementFromPoint 命中——样式注入失效时 DOM 在场但命中失败）、
   *  候选行计数与键盘高亮行/状态行文本（会话关闭时缺省）。jsdom 无布局
   *  恒 false，只作真宿主集成断言依据 */
  wikilinkSuggest?: {
    /** 文件枚举已回包且未被 invalidate 作废；有高亮不等于可确认。 */
    fileResultFresh?: boolean
    /** 可确认的块候选所依据的目标文档版本；失效待核验时不报旧版本。 */
    blockResultVersion?: number
    visible: boolean
    display: string | null
    itemCount: number
    activeIndex: number | null
    activeText: string | null
    statusText: string | null
    /** 候选文件名文本序列（#377 T02——集成断言按名核对候选集合；与
     *  itemCount 同源，顺序一致；浮层不在场为 null） */
    names: string[] | null
  }
  /** #360 T11 附加组件界面绘制：组件按钮/面板的注册态、挂载态（DOM
   *  在场）与实际可见性（elementFromPoint 命中——样式注入失效时 DOM
   *  在场但命中失败）。jsdom 无布局恒 false；无任何注册时缺省 */
  addonUi?: {
    /** 注册态按钮的命名空间 ID 全集（含模式不符撤挂的——回收断言面） */
    toolbarButtonIds: string[]
    /** 挂载态（DOM 在槽内）按钮 ID */
    mountedToolbarButtonIds: string[]
    /** 打开态面板 ID */
    openPanelIds: string[]
    /** 首个挂载按钮的绘制命中（无挂载按钮 null） */
    buttonVisible: boolean | null
    /** 首个打开面板内容根的绘制命中（无打开面板 null） */
    panelBodyVisible: boolean | null
  }
}

/** #32 排版一致性探针：正文基础排版四项样本（null = 元素缺失/不可读） */
export interface TypographySample {
  /** computed font-family（浏览器归一化串） */
  fontFamily: string | null
  fontSizePx: number | null
  /** computed line-height 换算 px；'normal'（未解析为长度）为 null */
  lineHeightPx: number | null
  /** 正文文本左缘相对滚动容器左缘（几何口径，含中间层 padding/border；
   *  display:none 侧 rect 全 0，不可作断言依据——各模式态取各自激活侧） */
  textInsetPx: number | null
}

/** #32 排版一致性探针：继承型元素样本（列表/引用/表格——行高与缩进属
 *  各自语义，只对照字体族与字号） */
export interface TypographyInheritSample {
  fontFamily: string | null
  fontSizePx: number | null
}

/** #32 排版一致性探针（view.state 可选字段）：两模式基础排版对照采样。
 *  各侧样本只在对应模式激活态断言（隐藏侧几何口径 textInsetPx 无意义）。 */
export interface TypographyProbe {
  /** live 正文：.cm-content（scroller 基线字体作用面，视口常驻） */
  live: TypographySample | null
  /** reading 正文：首个阅读块内段落（虚拟化下须已挂载） */
  reading: TypographySample | null
  liveList: TypographyInheritSample | null
  readingList: TypographyInheritSample | null
  liveQuote: TypographyInheritSample | null
  readingQuote: TypographyInheritSample | null
  liveTable: TypographyInheritSample | null
  readingTable: TypographyInheritSample | null
}

/** live 侧语法装饰统计（#8：装饰集合计数，覆盖标题/行内/块级/任务/降级观测） */
export interface LiveSyntaxProbe {
  /** 标题行数（#5 类） */
  headingLines: number
  /** 标题内容 span 数 */
  headerSpans: number
  strongSpans: number
  emphasisSpans: number
  inlineCodeSpans: number
  quoteLines: number
  codeLines: number
  listLines: number
  hrLines: number
  frontmatterLines: number
  /** 任务字形数与其中勾选数 */
  taskGlyphs: number
  taskChecked: number
  /** #12：表格行装饰数（表头+分隔+数据行） */
  tableLines: number
  /** #12：单元格内容 mark 数 */
  tableCells: number
}

/** reading 侧渲染语义统计（#8：DOM 级计数，用于双视图一致性对拍） */
export interface ReadingSyntaxProbe {
  headings: number
  strongCount: number
  emphasisCount: number
  inlineCodeCount: number
  blockquoteBlocks: number
  codeBlocks: number
  hrCount: number
  listItems: number
  taskCheckboxes: number
  taskChecked: number
  /** #12：表格元素数（块级 table 标签；虚拟化下仅统计已挂载块） */
  tables: number
}

/** 查找会话观测（#14；#236 起三开关与替换栏）：匹配集来自 webview 全文
 *  文本模型（屏外内容同样计数）；三开关与替换栏展开态随会话回报 */
export interface FindSessionProbe {
  /** 面板当前是否打开（关闭后仍回报 open:false） */
  open: boolean
  query: string
  /** 三开关（#236，单一事实源见 shared/findOptions）：matchCase 区分大小写 */
  matchCase: boolean
  wholeWord: boolean
  regexp: boolean
  /** 查询有效性（正则语法；非法时无匹配，面板有可见反馈） */
  valid: boolean
  /** 在选定内容中查找开启态（#241 资产接线：面板局部、非持久化，关闭
   *  面板或进入阅读即复位；旧 webview 缺省） */
  inSelection?: boolean
  /** 替换栏展开态（替换为 Live 编辑能力，阅读模式恒 false） */
  replaceOpen: boolean
  /** 匹配总数（文本模型全量计算） */
  total: number
  /** 当前匹配序号（1 基；无匹配为 0） */
  index: number
  /** 当前匹配区间（UTF-16 offset；无匹配为 null） */
  currentFrom: number | null
  currentTo: number | null
}

/** #238「选下一处相同词」会话观测：查找选项条在场态（= 会话在场）与
 *  三开关按钮态（与 findOptions 单一事实源同源——显示的是面板开关记忆
 *  档，会话 override 档不在此暴露） */
export interface OccurrenceProbe {
  /** 查找选项条是否在场（会话存续；主面板打开时恒 false——面板开关闪烁
   *  承担选项提示） */
  barOpen: boolean
  matchCase: boolean
  wholeWord: boolean
  regexp: boolean
}

/**
 * 右侧栏观测（#53）：布局态与绘制层证据。命中类字段（*Painted）走
 * elementFromPoint——侧栏/按钮只有真实绘制（非 display:none、非零尺寸、
 * 无覆盖遮挡）时才可能命中。图标的竖线与填色块常驻 DOM，需结合计算样式
 * 和实绘尺寸区分两态；保留线宽字段，兼容旧版探针。
 */
export interface SidebarProbe {
  /** 侧栏展开态（状态机实值） */
  open: boolean
  /** 侧栏顶栏中心点 elementFromPoint 命中侧栏容器（展开态的绘制证据） */
  sidebarToolbarPainted: boolean
  /** 侧栏切换按钮中心点命中按钮自身（按钮真实可见且可点） */
  togglePainted: boolean
  /** 齿轮设置按钮中心点命中自身（图标化入口真实可见） */
  settingsPainted: boolean
  /** 切换图标竖线 computed stroke-width（收起 1.5px，展开时隐藏） */
  toggleBarStrokeWidth: string | null
  /** 切换图标外框 computed stroke-width（两态恒定对照） */
  toggleFrameStrokeWidth: string | null
  /** 竖线未被 display 隐藏且有实际高度 */
  toggleBarVisible?: boolean
  /** 有实际宽度的可见色块的计算填色；隐藏、无填色或无布局时为 null */
  toggleFillColor?: string | null
  /** 主编辑区内容宽度 px（收起=全宽；展开=随侧栏收缩）；无布局为 null */
  mainWidthPx: number | null
  /** 侧栏宽度 px（收起时元素不占位为 0）；无布局为 null */
  sidebarWidthPx: number | null
  /** 拖宽句柄中心点命中自身（左缘热区真实可见可拖；收起态被裁切时命中失败） */
  resizerPainted: boolean
  /** 切换按钮可访问名称（状态一致性观测：随收起/展开变化） */
  toggleAriaLabel: string | null
  /** 齿轮设置按钮可访问名称 */
  settingsAriaLabel: string | null
}

/** #65 大纲条目行内标记类型（白名单 = 正文已支持的行内标记子集；
 *  #105 起高亮接入；公式/行内颜色待正文支持后按同一机制接入） */
export type OutlineSpanKind = 'strong' | 'emphasis' | 'code' | 'strike' | 'highlight'

/** #65 大纲条目行内标记区间：kind + plainText 内偏移（start 含、end 不含） */
export interface OutlineSpanInfo {
  kind: OutlineSpanKind
  start: number
  end: number
}

/**
 * 大纲观测（#54）：面板态与绘制层证据。命中类字段（*Painted）走
 * elementFromPoint——面板只有真实绘制（侧栏展开 + 面板 active + 样式表
 * 显隐规则生效）时才可能命中，样式失效（如 CSP 拦截注入）时 DOM 存在但
 * 命中失败。items 是全文标题序列（数据源 = CM6 全文解析，含未保存编辑；
 * 与视口渲染和 live/reading 模式无关）。#65 起 items 携带行内样式透传
 * 信息（plainText 剥标记可见文本 + spans 白名单标记区间），style 为
 * 条目与标记 span 的 computed 字重/字体族/颜色（绘制层证据；jsdom 无
 * CSS 引擎时字段为 null，真宿主断言见集成）。jsdom 无布局与 CSS 引擎：
 * 命中恒 false，名称容错为 null（probe 未装配时字段缺省）。
 */
export interface OutlineProbe {
  /** 大纲面板 active 态（状态机实值；侧栏收起时面板同样不可见） */
  active: boolean
  /** 大纲按钮中心点 elementFromPoint 命中自身（侧栏展开 + 按钮真实绘制） */
  togglePainted: boolean
  /** 大纲面板容器中心点命中面板内（面板内容真实绘制，非 display:none） */
  panelPainted: boolean
  /** 大纲按钮图标 computed 宽度 px（预期 16px：选择器写错或样式失效时
   *  SVG 回退默认尺寸溢出按钮盒，可测出死选择器回归） */
  toggleIconSizePx: number | null
  /** 大纲面板 scrollHeight px（内容总高；无布局环境为 0 或 null） */
  panelScrollHeightPx: number | null
  /** 大纲面板 clientHeight px（可视高；scrollHeight > clientHeight 即
   *  面板高度被宿主约束且内容溢出——overflow-y:auto 由此激活滚动） */
  panelClientHeightPx: number | null
  /** 全文标题序列（级别 1–6 / 原文 / 剥标记可见文本 / 标记区间 / 起始行 1 基） */
  items: Array<{
    level: number
    text: string
    plainText: string
    spans: OutlineSpanInfo[]
    line: number
  }>
  /** 大纲按钮可访问名称 */
  toggleAriaLabel: string | null
  /** 大纲面板可访问名称（role=region + aria-label） */
  panelAriaLabel: string | null
  /** #65 样式透传绘制证据（computed）：条目常规字重与显式标记加重的对照、
   *  行内代码等宽字体族、条目层级色与正文标题层级色的同源对照 */
  style?: {
    itemFontWeight: string | null
    strongFontWeight: string | null
    codeFontFamily: string | null
    itemFontFamily: string | null
    itemColor: string | null
    headingColor: string | null
  }
  /** #66 当前控制域条目索引（items 下标；null = 无标题、首标题之前或
   *  无布局环境）。以视口顶部行向上最近标题为准（locateOutlineIndex）。
   *  #67 起条目可能被折叠遮蔽：本字段仍回报真实控制域索引，高亮实际
   *  施加在可见代表上（被遮蔽时为第一个可见祖先） */
  locatedItemIndex: number | null
  /** located 条目的文字（locatedItemIndex 的冗余可读形态；null 同上） */
  locatedText: string | null
  /** 高亮横条绘制证据（#66）：located 条目中心点 elementFromPoint 命中
   *  自身且 computed background-color 非全透明（半透明横条真实绘制；
   *  条目在面板可视区外或 jsdom 无布局时为 false） */
  locatedPainted: boolean
  /** #67 展开档位实值（0=No-Expand、1–5=展开到 H1–H5；经 bridge state
   *  全局记忆，跨文档共享） */
  expandLevel: number
  /** #67 当前可见条目索引序列（折叠遮蔽后的用户实际可见集；空文档为空
   *  数组——折叠可见性断言的权威口径） */
  visibleIndices: number[]
  /** #67 滑块行绘制证据：elementFromPoint 命中滑块容器（侧栏展开 +
   *  面板 active + 样式表显隐规则生效；jsdom 无布局恒 false） */
  sliderPainted: boolean
  /** #67 当前档圆点绘制证据：命中 active 圆点且 computed 背景非全透明
   *  （实心珠真实绘制——串珠两态差异来源的绘制层验证） */
  sliderActiveDotPainted: boolean
  /** #67 折叠箭头绘制证据：首个箭头中心点命中自身（有子项条目的箭头
   *  真实绘制；无标题/无子项文档或 jsdom 无布局时为 false） */
  chevronPainted: boolean
  /** #68 当前搜索词（工具条输入框实值；空串 = 无过滤） */
  searchQuery: string
  /** #68 搜索态（searchQuery 非空；搜索关闭时过滤口径为恒真） */
  searchActive: boolean
  /** #68 组合可见口径的条目索引序列（折叠可见 ∩ 搜索保留；搜索关闭时
   *  与 visibleIndices 同值——用户实际可见集的权威口径） */
  filteredVisibleIndices: number[]
  /** #68 工具条行绘制证据：elementFromPoint 命中工具条容器（侧栏展开 +
   *  面板 active + 样式表显隐规则生效；jsdom 无布局恒 false） */
  toolbarPainted: boolean
  /** #68 跳转到末尾按钮可访问名称 */
  jumpBottomAriaLabel: string | null
  /** #68 重置按钮可访问名称 */
  resetAriaLabel: string | null
  /** #68 搜索框 placeholder 文案（「输入以搜索」） */
  searchPlaceholder: string | null
  /** #68 命中片段绘制证据：首个可见条目内的 mark 中心点命中自身且
   *  computed 背景非全透明（片段高亮真实绘制；无搜索/无命中或 jsdom
   *  无布局时为 false） */
  searchHitPainted: boolean
  /** #68 无匹配占位绘制证据：占位元素中心点命中自身（有词条零命中的
   *  「无匹配」真实可见；无占位或 jsdom 无布局时为 false） */
  nomatchPainted: boolean
  /** #69 右键菜单打开态（菜单容器在侧栏内挂载） */
  menuOpen: boolean
  /** #69 菜单目标条目索引（items 下标；未打开为 null） */
  menuTargetIndex: number | null
  /** #69 菜单容器中心点 elementFromPoint 命中自身（菜单真实绘制；
   *  jsdom 无布局恒 false，真宿主断言见集成） */
  menuPainted: boolean
  /** #69 级联子菜单可见证据：任一子菜单 computed display 非 none
   *  （hover/focus-within 展开；未展开或 jsdom 恒 false） */
  submenuVisible: boolean
  /** #69 重命名编辑态：正在行内编辑的条目索引（null = 无编辑态） */
  renamingIndex: number | null
  /** #70 拖拽态：正在拖拽的源条目索引（null = 无拖拽） */
  draggingIndex: number | null
  /** #70 当前有效落点目标索引（null = 未悬停在条目上或落点无效——
   *  拖入自身控制域内部不显示落点） */
  dropTargetIndex: number | null
  /** #70 落点三态（dropTargetIndex 非空时的位置语义；null = 无有效落点） */
  dropPosition: 'before' | 'after' | 'inside' | null
  /** #70 落点指示绘制证据：带指示类的条目中心点命中自身且 computed
   *  插入线（box-shadow）或包裹高亮（outline/背景）可读（真实绘制；
   *  无拖拽或 jsdom 无布局时 false，真宿主断言见集成） */
  dropHintPainted: boolean
}

/**
 * 反链面板观测（#197）：面板态、四态实值与绘制层证据。命中类字段
 * （*Painted）走 elementFromPoint——面板只有真实绘制（侧栏展开 + 面板
 * active + 显隐样式规则生效）时才可能命中，DOM 存在性探不出样式失效。
 * items 为面板当前条目的可观测摘要（来源 + 行号 + 片段），与
 * backlinks.snapshot 的载荷对齐；jsdom 无布局与 CSS 引擎：命中恒 false，
 * 真宿主断言见集成。
 */
export interface BacklinksProbe {
  /** 反链面板 active 态（状态机实值；与大纲面板互斥） */
  active: boolean
  /** 反链按钮中心点 elementFromPoint 命中自身（侧栏展开 + 按钮真实绘制） */
  togglePainted: boolean
  /** 反链面板容器中心点命中面板内（面板内容真实绘制，非 display:none） */
  panelPainted: boolean
  /** 面板当前四态实值（loading/ready/error 由最近 snapshot 决定） */
  state: 'loading' | 'ready' | 'error' | 'none'
  /** ready 态的更新中标记（索引重建中，当前为旧数据） */
  updating: boolean
  /** 条目序列摘要（与渲染 DOM 同序；空列表 = 无引用或非 ready 态） */
  items: Array<{ sourceRelPath: string; kind: BacklinkItemPayload['kind']; line: number; snippet: string }>
  /** 首个条目中心点命中自身（条目真实绘制且可点击） */
  itemPainted: boolean
  /** 空态占位中心点命中自身（「没有反向链接」真实可见） */
  emptyPainted: boolean
  /** 反链按钮可访问名称 */
  toggleAriaLabel: string | null
  /** 反链面板可访问名称（role=region + aria-label） */
  panelAriaLabel: string | null
  /** 面板视图状态摘要（形态改版批次：排序/搜索/折叠/更多上下文；旧
   *  webview 缺省） */
  view?: {
    sortMode: string
    query: string
    searchOpen: boolean
    contextLong: boolean
    collapsedCount: number
    /** 当前渲染的卡片数（DOM 层计数——搜索过滤的直接证据；旧 webview 缺省） */
    domCards: number
  }
  /** 工具栏中心点命中自身（形态改版批次；旧 webview 缺省） */
  toolbarPainted?: boolean
  /** 首个命中高亮 mark 中心点命中自身（形态改版批次；旧 webview 缺省） */
  hitPainted?: boolean
  /** 首个命中高亮 mark 的 computed 背景色（形态改版批次；无高亮或 jsdom
   *  无 CSS 引擎为 null）——黄底变量失效（明暗两值）在此暴露 */
  hitBg?: string | null
}

/**
 * 出链面板观测（出链面板批次）：面板态、四态实值与绘制层证据。语义与
 * BacklinksProbe 镜像（elementFromPoint 命中类字段、jsdom 恒 false 等
 * 口径同源，见 BacklinksProbe 注释）；items 为面板当前条目摘要。
 */
export interface OutlinksProbe {
  /** 出链面板 active 态（状态机实值；与大纲/反链面板互斥） */
  active: boolean
  /** 出链按钮中心点 elementFromPoint 命中自身（侧栏展开 + 按钮真实绘制） */
  togglePainted: boolean
  /** 出链面板容器中心点命中面板内（面板内容真实绘制，非 display:none） */
  panelPainted: boolean
  /** 面板当前四态实值（loading/ready/error 由最近 snapshot 决定） */
  state: 'loading' | 'ready' | 'error' | 'none'
  /** ready 态的更新中标记（索引重建中，当前为旧数据） */
  updating: boolean
  /** 条目序列摘要（与渲染 DOM 同序；空列表 = 无出链或非 ready 态） */
  items: Array<{
    targetDisplay: string
    targetRelPath: string | null
    kind: OutlinkItemPayload['kind']
    anchor: string
    resolved: boolean
    /** 路径行 DOM 文本（#556 收口：跨根/外部目标为绝对身份文本的断言
     *  载体——用户看到的行 2 文字；面板未渲染/条目未挂载为 null） */
    pathText: string | null
  }>
  /** 首个条目中心点命中自身（条目真实绘制且可点击） */
  itemPainted: boolean
  /** 空态占位中心点命中自身（「无链接」真实可见） */
  emptyPainted: boolean
  /** 出链按钮可访问名称 */
  toggleAriaLabel: string | null
  /** 出链面板可访问名称（role=region + aria-label） */
  panelAriaLabel: string | null
}

/** 表格结构操作码校验（#13） */
function isTableEditOp(v: unknown): v is TableEditOp {
  return (
    v === 'insertRowAbove' ||
    v === 'insertRowBelow' ||
    v === 'deleteRow' ||
    v === 'insertColumnLeft' ||
    v === 'insertColumnRight' ||
    v === 'deleteColumn'
  )
}

function isFindSessionProbe(v: unknown): v is FindSessionProbe {
  return (
    isObject(v) &&
    typeof v.open === 'boolean' &&
    isString(v.query) &&
    typeof v.matchCase === 'boolean' &&
    typeof v.wholeWord === 'boolean' &&
    typeof v.regexp === 'boolean' &&
    (v.inSelection === undefined || typeof v.inSelection === 'boolean') &&
    typeof v.valid === 'boolean' &&
    typeof v.replaceOpen === 'boolean' &&
    isNonNegativeInt(v.total) &&
    isNonNegativeInt(v.index) &&
    (v.currentFrom === null || isNonNegativeInt(v.currentFrom)) &&
    (v.currentTo === null || isNonNegativeInt(v.currentTo))
  )
}

/** #236 查找选项载荷校验：sanitize 后仍是原值（三布尔齐全）才放行——
 *  set/snapshot 拒绝缺字段或类型不符的载荷（宿主侧持久化前同样清洗） */
function isFindOptions(v: unknown): v is FindOptions {
  if (!isObject(v)) {
    return false
  }
  const cleaned = sanitizeFindOptions(v)
  return (
    typeof v.matchCase === 'boolean' && cleaned.matchCase === v.matchCase &&
    typeof v.wholeWord === 'boolean' && cleaned.wholeWord === v.wholeWord &&
    typeof v.regexp === 'boolean' && cleaned.regexp === v.regexp
  )
}

function isTableGridProbe(v: unknown): boolean {
  return isObject(v) && isNonNegativeInt(v.visibleRows) &&
    typeof v.selectedRowIsGrid === 'boolean' &&
    Array.isArray(v.selectedRowCells) && v.selectedRowCells.every(isString) &&
    isNonNegativeInt(v.rowHandles)
}

/** #342（P3-10）外链卡片载荷校验：四字段全字符串（title/description 允许
 *  空串——消费端以域名兜底；url/domain 为展示与身份，空串无意义，但不
 *  在校验层收紧——宿主装配层保证非空） */
function isWebLinkMetaPayload(v: unknown): boolean {
  return (
    isObject(v) &&
    isString(v.url) &&
    isString(v.domain) &&
    isString(v.title) &&
    isString(v.description) &&
    (v.coverSrc === undefined || isWebPreviewImageSrc(v.coverSrc, 'cover')) &&
    (v.iconSrc === undefined || isWebPreviewImageSrc(v.iconSrc, 'icon')) &&
    // #343（P3-11）frame 嵌入预检：缺席（card 形态）或形态合法——
    // embeddable=false 必带已知退回原因；embeddable=true 不携带原因
    // （语义矛盾形态整体拒绝，防伪造「可内嵌」以外的歧义状态）
    (v.frame === undefined ||
      (isObject(v.frame) &&
        typeof v.frame.embeddable === 'boolean' &&
        (v.frame.embeddable
          ? v.frame.reason === undefined
          : v.frame.reason === 'denied' || v.frame.reason === 'http')))
  )
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

/** 会话内恢复的 state 载荷（settings.uiState / settings.focusSection 透传，
 *  PR #346）：宿主不解释内容——分页内输入态的内部形态由捕获方（分页的
 *  captureState）自负，协议层只拦 postMessage 不可序列化的值（函数等），
 *  嵌套内部同样由捕获方保证可序列化。已知边界（review-loops #346 增量轮
 *  落档）：本校验只查顶层形态，循环引用/嵌套 Map 等不可序列化纯对象会
 *  通过——若此类载荷进入宿主记忆（lastUiState），此后每次重开面板的
 *  恢复补发在宿主侧序列化失败、中断该次恢复链（不崩宿主）；当前两个
 *  捕获方均为纯标量对象，新增分页钩子时捕获方须自守 */
function isOpaqueStatePayload(v: unknown): boolean {
  return v === null || typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean'
    || Array.isArray(v) || isObject(v)
}

/** #33 设置载荷校验：键 → 标量值（boolean/number/string）。协议层只约束
 *  形态（键值对可序列化）；键是否已定义、值是否符合类型语义由
 *  shared/settings 的定义校验判定——两层职责分离 */
function isSettingsPayload(v: unknown): v is SettingsPayload {
  if (!isObject(v)) {
    return false
  }
  for (const key of Object.keys(v)) {
    const value = v[key]
    if (typeof value !== 'boolean' && typeof value !== 'number' && typeof value !== 'string') {
      return false
    }
  }
  return true
}

function isNonNegativeInt(v: unknown): boolean {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0
}

/** #34 行号栏观测校验：on 布尔、count 非负整数、first/last 字符串或 null；
 *  #116 alignment 可缺省（旧 webview）、null 或条目数组（num 字符串 +
 *  deltaBaseline/deltaBottom 数字） */
function isLineGutterProbe(v: unknown): v is LineGutterProbe {
  return (
    isObject(v) &&
    typeof v.on === 'boolean' &&
    isNonNegativeInt(v.count) &&
    (v.first === null || isString(v.first)) &&
    (v.last === null || isString(v.last)) &&
    (v.alignment === undefined || v.alignment === null ||
      (Array.isArray(v.alignment) && v.alignment.every((item) =>
        isObject(item) && isString(item.num) &&
        typeof item.deltaBaseline === 'number' && typeof item.deltaBottom === 'number')))
  )
}

/** #53 右侧栏观测校验：兼容未回报竖线可见性与填色的旧 webview */
function isSidebarProbe(v: unknown): v is SidebarProbe {
  return (
    isObject(v) &&
    typeof v.open === 'boolean' &&
    typeof v.sidebarToolbarPainted === 'boolean' &&
    typeof v.togglePainted === 'boolean' &&
    typeof v.settingsPainted === 'boolean' &&
    isNullOrString(v.toggleBarStrokeWidth) &&
    isNullOrString(v.toggleFrameStrokeWidth) &&
    (v.toggleBarVisible === undefined || typeof v.toggleBarVisible === 'boolean') &&
    (v.toggleFillColor === undefined || isNullOrString(v.toggleFillColor)) &&
    (v.mainWidthPx === null || isNonNegativeNumber(v.mainWidthPx)) &&
    (v.sidebarWidthPx === null || isNonNegativeNumber(v.sidebarWidthPx)) &&
    isNullOrString(v.toggleAriaLabel) &&
    isNullOrString(v.settingsAriaLabel)
  )
}

/** #65 大纲标记区间校验：白名单 kind + 非负整数偏移 + 区间不倒置 */
function isOutlineSpan(v: unknown): v is OutlineSpanInfo {
  return (
    isObject(v) &&
    (v.kind === 'strong' || v.kind === 'emphasis' || v.kind === 'code' || v.kind === 'strike' ||
      v.kind === 'highlight') &&
    isNonNegativeInt(v.start) &&
    isNonNegativeInt(v.end) &&
    (v.start as number) <= (v.end as number)
  )
}

/** #54/#65 大纲条目序列校验：level 1–6 整数、text/plainText 字符串（可为
 *  空）、spans 白名单区间数组、line 正整数 */
function isOutlineItems(v: unknown): v is OutlineProbe['items'] {
  return (
    Array.isArray(v) &&
    v.every(
      (item) =>
        isObject(item) &&
        typeof item.level === 'number' && Number.isInteger(item.level) &&
        item.level >= 1 && item.level <= 6 &&
        isString(item.text) &&
        isString(item.plainText) &&
        Array.isArray(item.spans) && item.spans.every(isOutlineSpan) &&
        typeof item.line === 'number' && Number.isInteger(item.line) && item.line >= 1,
    )
  )
}

/** #54/#65/#66/#67/#68/#69/#70 大纲观测校验：active/命中布尔、图标尺寸与滚动几何（null 或
 *  非负数）、items 序列、名称字符串或 null、style 绘制证据（缺省或字段字符
 *  串或 null）、located 索引（null 或非负整数）/文字（字符串或 null）/绘制
 *  命中布尔、#67 档位（0–5 整数）/可见索引序列（非负整数数组）/滑块与箭头
 *  绘制命中布尔、#68 搜索词（字符串）/搜索态布尔/组合可见索引序列/工具条
 *  绘制命中布尔/按钮与占位文案（字符串或 null）/命中片段与占位绘制命中布
 *  尔、#69 菜单开合布尔/目标索引（null 或非负整数）/菜单与子菜单绘制布尔/
 *  重命名索引（null 或非负整数）、#70 拖拽源索引与落点目标索引（null 或
 *  非负整数）/落点三态（null 或 before/after/inside）/落点指示绘制布尔 */
function isOutlineProbe(v: unknown): v is OutlineProbe {
  return (
    isObject(v) &&
    typeof v.active === 'boolean' &&
    typeof v.togglePainted === 'boolean' &&
    typeof v.panelPainted === 'boolean' &&
    (v.toggleIconSizePx === null || isNonNegativeNumber(v.toggleIconSizePx)) &&
    (v.panelScrollHeightPx === null || isNonNegativeNumber(v.panelScrollHeightPx)) &&
    (v.panelClientHeightPx === null || isNonNegativeNumber(v.panelClientHeightPx)) &&
    isOutlineItems(v.items) &&
    isNullOrString(v.toggleAriaLabel) &&
    isNullOrString(v.panelAriaLabel) &&
    (v.style === undefined || (
      isObject(v.style) &&
      isNullOrString(v.style.itemFontWeight) &&
      isNullOrString(v.style.strongFontWeight) &&
      isNullOrString(v.style.codeFontFamily) &&
      isNullOrString(v.style.itemFontFamily) &&
      isNullOrString(v.style.itemColor) &&
      isNullOrString(v.style.headingColor)
    )) &&
    (v.locatedItemIndex === null || isNonNegativeInt(v.locatedItemIndex)) &&
    isNullOrString(v.locatedText) &&
    typeof v.locatedPainted === 'boolean' &&
    typeof v.expandLevel === 'number' && Number.isInteger(v.expandLevel) &&
    v.expandLevel >= 0 && v.expandLevel <= 5 &&
    Array.isArray(v.visibleIndices) && v.visibleIndices.every(isNonNegativeInt) &&
    typeof v.sliderPainted === 'boolean' &&
    typeof v.sliderActiveDotPainted === 'boolean' &&
    typeof v.chevronPainted === 'boolean' &&
    isString(v.searchQuery) &&
    typeof v.searchActive === 'boolean' &&
    Array.isArray(v.filteredVisibleIndices) && v.filteredVisibleIndices.every(isNonNegativeInt) &&
    typeof v.toolbarPainted === 'boolean' &&
    isNullOrString(v.jumpBottomAriaLabel) &&
    isNullOrString(v.resetAriaLabel) &&
    isNullOrString(v.searchPlaceholder) &&
    typeof v.searchHitPainted === 'boolean' &&
    typeof v.nomatchPainted === 'boolean' &&
    typeof v.menuOpen === 'boolean' &&
    (v.menuTargetIndex === null || isNonNegativeInt(v.menuTargetIndex)) &&
    typeof v.menuPainted === 'boolean' &&
    typeof v.submenuVisible === 'boolean' &&
    (v.renamingIndex === null || isNonNegativeInt(v.renamingIndex)) &&
    (v.draggingIndex === null || isNonNegativeInt(v.draggingIndex)) &&
    (v.dropTargetIndex === null || isNonNegativeInt(v.dropTargetIndex)) &&
    (v.dropPosition === null || v.dropPosition === 'before' || v.dropPosition === 'after' || v.dropPosition === 'inside') &&
    typeof v.dropHintPainted === 'boolean'
  )
}

/** #69 大纲菜单命令码（菜单结构单一清单：结构命令四/复制五/调级四/
 *  重命名/删除；父项容器 id 不进此列）。webview 的 outlineMenu 与宿主
 *  校验器共用——命令码两边一致性的单一事实源 */
export type OutlineMenuCommand =
  | 'collapseRecursively'
  | 'expandRecursively'
  | 'collapseSiblings'
  | 'expandSiblings'
  | 'copyHeading'
  | 'copySiblings'
  | 'copyChildren'
  | 'copyLink'
  | 'copySection'
  | 'levelUp'
  | 'levelUpRecursive'
  | 'levelDown'
  | 'levelDownRecursive'
  | 'rename'
  | 'delete'

/** #69 菜单命令码校验（outline.test.menuClick 只转发合法命令） */
export function isOutlineMenuCommand(v: unknown): v is OutlineMenuCommand {
  return (
    v === 'collapseRecursively' || v === 'expandRecursively' ||
    v === 'collapseSiblings' || v === 'expandSiblings' ||
    v === 'copyHeading' || v === 'copySiblings' || v === 'copyChildren' ||
    v === 'copyLink' || v === 'copySection' ||
    v === 'levelUp' || v === 'levelUpRecursive' || v === 'levelDown' || v === 'levelDownRecursive' ||
    v === 'rename' || v === 'delete'
  )
}

/** 绘制层探针校验：textVisible/darkTheme 布尔；display/userSelect/caretColor/
 *  drawnCursorColor 字符串或 null（#237 绘制光标色可缺省） */
function isGitGutterLayer(v: unknown): v is GitGutterLayer {
  return v === 'staged' || v === 'unstaged'
}

function isGitGutterResult(v: unknown): v is GitGutterResult {
  if (!Array.isArray(v)) return false
  const bar = (x: unknown): boolean =>
    isObject(x) && (x.kind === 'added' || x.kind === 'modified') && isGitGutterLayer(x.layer)
  const deletion = (x: unknown): boolean => isObject(x) && isGitGutterLayer(x.layer) && isPositiveInt(x.deletedCount)
  const paired = (primary: unknown, staged: unknown): boolean =>
    staged === undefined || (isObject(primary) && primary.layer === 'unstaged' &&
      isObject(staged) && staged.layer === 'staged')
  let previous = 0
  for (const item of v) {
    if (!isObject(item) || typeof item.line !== 'number' || !isPositiveInt(item.line) || item.line <= previous ||
      (item.bar !== undefined && !bar(item.bar)) || (item.stagedBar !== undefined && !bar(item.stagedBar)) ||
      !paired(item.bar, item.stagedBar) || !paired(item.deletedTop, item.stagedDeletedTop) ||
      !paired(item.deletedBottom, item.stagedDeletedBottom) ||
      [item.deletedTop, item.deletedBottom, item.stagedDeletedTop, item.stagedDeletedBottom]
        .some(x => x !== undefined && !deletion(x)) ||
      (item.bar === undefined && item.deletedTop === undefined && item.deletedBottom === undefined)) return false
    previous = item.line
  }
  return true
}

function isGitGutterPaint(v: unknown): v is GitGutterPaintProbe {
  return isObject(v) && typeof v.enabled === 'boolean' && typeof v.mounted === 'boolean' &&
    Array.isArray(v.items) && v.items.every((item: unknown) =>
      isObject(item) && typeof item.line === 'number' && isPositiveInt(item.line) &&
      typeof item.endLine === 'number' && isPositiveInt(item.endLine) && item.endLine >= item.line &&
      (item.kind === 'added' || item.kind === 'modified' || item.kind === 'deleted') &&
      isGitGutterLayer(item.layer) && (item.kind === 'deleted'
        ? item.edge === 'top' || item.edge === 'bottom' : item.edge === undefined) &&
      (item.pattern === 'solid' || item.pattern === 'striped' || item.pattern === 'outline') &&
      typeof item.painted === 'boolean')
}

function isPaintProbe(v: unknown): v is PaintProbe {
  return (
    isObject(v) &&
    typeof v.textVisible === 'boolean' &&
    (v.gitGutter === undefined || isGitGutterPaint(v.gitGutter)) &&
    (v.linkIcons === undefined || (isObject(v.linkIcons) &&
      isNonNegativeInt(v.linkIcons.visible) &&
      isNonNegativeInt(v.linkIcons.localImages) &&
      isNonNegativeInt(v.linkIcons.webImages) &&
      isNonNegativeInt(v.linkIcons.webFallbacks))) &&
    (v.editorTheme === undefined || (isObject(v.editorTheme) &&
      isString(v.editorTheme.id) && isString(v.editorTheme.backgroundColor) &&
      isString(v.editorTheme.color) && isString(v.editorTheme.heading1Color) &&
      (v.editorTheme.headingFont === undefined || isString(v.editorTheme.headingFont)) &&
      (v.editorTheme.heading1Size === undefined || isString(v.editorTheme.heading1Size)) &&
      (v.editorTheme.inlineCodeSize === undefined || isString(v.editorTheme.inlineCodeSize)) &&
      (v.editorTheme.inlineCodeFont === undefined || isString(v.editorTheme.inlineCodeFont)))) &&
    (v.minimap === undefined || (isObject(v.minimap) &&
      typeof v.minimap.visible === 'boolean' && typeof v.minimap.sliderPainted === 'boolean' &&
      (v.minimap.gitPixels === undefined || isNonNegativeInt(v.minimap.gitPixels)) &&
      (v.minimap.scrollbarPainted === undefined || typeof v.minimap.scrollbarPainted === 'boolean') &&
      (v.minimap.nativeVerticalGutter === undefined || isNonNegativeInt(v.minimap.nativeVerticalGutter)) &&
      isString(v.minimap.sliderColor) && isNonNegativeInt(v.minimap.inkPixels) &&
      isNonNegativeInt(v.minimap.findPixels) && isNonNegativeInt(v.minimap.cursorPixels) &&
      isNonNegativeInt(v.minimap.sampleInk) && isNonNegativeInt(v.minimap.visibleLines) &&
      isNonNegativeInt(v.minimap.firstSourceLine) && isNonNegativeInt(v.minimap.lastSourceLine) &&
      (v.minimap.previewMounts === undefined || isNonNegativeInt(v.minimap.previewMounts)) &&
      (v.minimap.mountedCaptures === undefined || isNonNegativeInt(v.minimap.mountedCaptures)) &&
      [v.minimap.rowPitch, v.minimap.offset, v.minimap.rasterMs].every(n => n === undefined ||
        (typeof n === 'number' && Number.isFinite(n) && n >= 0)) &&
      (v.minimap.renderedSpans === undefined || (Array.isArray(v.minimap.renderedSpans) &&
        v.minimap.renderedSpans.length <= MINIMAP_SNAPSHOT_LIMIT && v.minimap.renderedSpans.every(s => isObject(s) &&
          typeof s.fromLine === 'number' && typeof s.toLine === 'number' &&
          isNonNegativeInt(s.fromLine) && isNonNegativeInt(s.toLine) && s.fromLine > 0 && s.toLine >= s.fromLine &&
          typeof s.y === 'number' && Number.isFinite(s.y) &&
          [s.height, s.naturalHeight, s.columnWidth].every(n => typeof n === 'number' && Number.isFinite(n) && n > 0) &&
          (s.origin === 'mounted' || s.origin === 'preview')))))) &&
    (v.workspaceFiles === undefined || (isObject(v.workspaceFiles) &&
      typeof v.workspaceFiles.togglePainted === 'boolean' &&
      typeof v.workspaceFiles.panelPainted === 'boolean' &&
      typeof v.workspaceFiles.currentFilePainted === 'boolean' &&
      (v.workspaceFiles.scmRemoteReady === undefined || v.workspaceFiles.scmRemoteReady === 'publish' || v.workspaceFiles.scmRemoteReady === 'sync') &&
      ['scmSelected','scmBadgePainted','scmFilePainted','scmGraphPainted','scmUpstreamGapPainted','scmHashCopyPainted','scmCodePainted','scmHistoryFilePainted','scmPinned','scmFiltered','scmConflict'].every(k =>
        !isObject(v.workspaceFiles) || v.workspaceFiles[k] === undefined || typeof v.workspaceFiles[k] === 'boolean') &&
      (v.workspaceFiles.treeActionsPainted === undefined || typeof v.workspaceFiles.treeActionsPainted === 'boolean') &&
      (v.workspaceFiles.menuPainted === undefined || typeof v.workspaceFiles.menuPainted === 'boolean') &&
      (v.workspaceFiles.menuExportPainted === undefined || typeof v.workspaceFiles.menuExportPainted === 'boolean') &&
      (v.workspaceFiles.widthHandlePainted === undefined || typeof v.workspaceFiles.widthHandlePainted === 'boolean') &&
      (v.workspaceFiles.heightHandlePainted === undefined || typeof v.workspaceFiles.heightHandlePainted === 'boolean') &&
      (v.workspaceFiles.currentIconPainted === undefined || typeof v.workspaceFiles.currentIconPainted === 'boolean') &&
      (v.workspaceFiles.currentGitBadge === undefined || isString(v.workspaceFiles.currentGitBadge)) &&
      (v.workspaceFiles.neutralRootPainted === undefined || typeof v.workspaceFiles.neutralRootPainted === 'boolean') &&
      (v.workspaceFiles.currentFileEndInset === undefined || Number.isFinite(v.workspaceFiles.currentFileEndInset)) &&
      (v.workspaceFiles.previewTabPainted === undefined || typeof v.workspaceFiles.previewTabPainted === 'boolean'))) &&
    (v.liveEnd === undefined || (isObject(v.liveEnd) &&
      typeof v.liveEnd.lineTopPx === 'number' && Number.isFinite(v.liveEnd.lineTopPx) &&
      typeof v.liveEnd.endGapPx === 'number' && Number.isFinite(v.liveEnd.endGapPx) &&
      typeof v.liveEnd.textPainted === 'boolean' && typeof v.liveEnd.blankBelow === 'boolean')) &&
    (v.headingFold === undefined || (isObject(v.headingFold) &&
      typeof v.headingFold.foldCount === 'number' &&
      typeof v.headingFold.ellipsisVisible === 'boolean' &&
      (v.headingFold.ellipsisText === null || isString(v.headingFold.ellipsisText)) &&
      typeof v.headingFold.arrowVisible === 'boolean' &&
      (v.headingFold.arrowCollapsed === null || typeof v.headingFold.arrowCollapsed === 'boolean') &&
      typeof v.headingFold.foldableArrowCount === 'number' &&
      typeof v.headingFold.hoverArmed === 'boolean' &&
      (v.headingFold.hiddenLinePainted === null || typeof v.headingFold.hiddenLinePainted === 'boolean'))) &&
    (v.readingFold === undefined || (isObject(v.readingFold) &&
      typeof v.readingFold.foldCount === 'number' &&
      typeof v.readingFold.foldableArrowCount === 'number' &&
      typeof v.readingFold.ellipsisVisible === 'boolean' &&
      (v.readingFold.ellipsisText === null || isString(v.readingFold.ellipsisText)) &&
      typeof v.readingFold.arrowVisible === 'boolean' &&
      typeof v.readingFold.arrowCollapsed === 'boolean' &&
      (v.readingFold.hiddenTextInDom === null || typeof v.readingFold.hiddenTextInDom === 'boolean') &&
      (v.readingFold.hiddenLinePainted === null || typeof v.readingFold.hiddenLinePainted === 'boolean'))) &&
    (v.calloutAppearance === undefined || (Array.isArray(v.calloutAppearance) &&
      v.calloutAppearance.every(row => isObject(row) && typeof row.id === 'string' &&
        typeof row.color === 'string' && typeof row.svgWidth === 'number'))) &&
    (v.calloutFold === undefined || (isObject(v.calloutFold) &&
      typeof v.calloutFold.foldableCount === 'number' &&
      typeof v.calloutFold.foldCount === 'number' &&
      typeof v.calloutFold.arrowCount === 'number' &&
      typeof v.calloutFold.firstArrowVisible === 'boolean' &&
      typeof v.calloutFold.firstArrowCollapsedClass === 'boolean' &&
      (v.calloutFold.titleVisible === null || typeof v.calloutFold.titleVisible === 'boolean') &&
      (v.calloutFold.hiddenBodyPainted === null || typeof v.calloutFold.hiddenBodyPainted === 'boolean'))) &&
    (v.readingCalloutFold === undefined || (isObject(v.readingCalloutFold) &&
      typeof v.readingCalloutFold.arrowCount === 'number' &&
      typeof v.readingCalloutFold.foldCount === 'number' &&
      (v.readingCalloutFold.contentHidden === null || typeof v.readingCalloutFold.contentHidden === 'boolean') &&
      (v.readingCalloutFold.titleVisible === null || typeof v.readingCalloutFold.titleVisible === 'boolean'))) &&
    (v.renderers === undefined || (isObject(v.renderers) &&
      Array.isArray(v.renderers.containers) &&
      v.renderers.containers.every((c: unknown) => isObject(c) &&
        isString(c.language) && isString(c.provider) && isString(c.mode) &&
        (c.state === null || isString(c.state)) &&
        (c.color === null || isString(c.color)) &&
        typeof c.width === 'number' &&
        (c.imageWidth === undefined || (typeof c.imageWidth === 'number' && c.imageWidth > 0))) &&
      typeof v.renderers.builtinSvg === 'number' &&
      typeof v.renderers.addonSvg === 'number')) &&
    isNullOrString(v.scrollerDisplay) &&
    isNullOrString(v.gutterUserSelect) &&
    (v.visibleLineNumbers === undefined || (Array.isArray(v.visibleLineNumbers) &&
      v.visibleLineNumbers.every((number) => typeof number === 'string'))) &&
    (v.tableFallbackWarningLines === undefined || (Array.isArray(v.tableFallbackWarningLines) &&
      v.tableFallbackWarningLines.every(isString))) &&
    typeof v.darkTheme === 'boolean' &&
    isNullOrString(v.caretColor) &&
    (v.drawnCursorColor === undefined || isNullOrString(v.drawnCursorColor)) &&
    (v.readingFindSource === undefined || (isObject(v.readingFindSource) &&
      typeof v.readingFindSource.visible === 'boolean' && isString(v.readingFindSource.text) &&
      isString(v.readingFindSource.current) && isNullOrString(v.readingFindSource.background))) &&
    (v.table === undefined || (
      isObject(v.table) &&
      typeof v.table.cellVisible === 'boolean' &&
      (v.table.caretGridColumn === undefined || v.table.caretGridColumn === null ||
        isNonNegativeInt(v.table.caretGridColumn)) &&
      isNullOrString(v.table.gridDisplay) &&
      (v.table.delimiterDisplay === undefined || isNullOrString(v.table.delimiterDisplay)) &&
      (v.table.headerCellBackgrounds === undefined || (Array.isArray(v.table.headerCellBackgrounds) &&
        v.table.headerCellBackgrounds.every(isString))) &&
      (v.table.caretDomColumn === undefined || v.table.caretDomColumn === null || isNonNegativeInt(v.table.caretDomColumn)) &&
      (v.table.caretNativeRectHeight === undefined || v.table.caretNativeRectHeight === null || isNonNegativeNumber(v.table.caretNativeRectHeight)) &&
      (v.table.caretInputRectHeight === undefined || v.table.caretInputRectHeight === null || isNonNegativeNumber(v.table.caretInputRectHeight)) &&
      (v.table.cellBreakDisplay === undefined || v.table.cellBreakDisplay === null || isString(v.table.cellBreakDisplay)) &&
      (v.table.dataRowLineBackground === undefined || isNullOrString(v.table.dataRowLineBackground)) &&
      isNullOrString(v.table.cellBorderWidth) &&
      (v.table.cellInlinePadding === undefined || (isObject(v.table.cellInlinePadding) &&
        isString(v.table.cellInlinePadding.start) && isString(v.table.cellInlinePadding.end))) &&
      isNullOrString(v.table.rowOutlineColor) &&
      isNullOrString(v.table.rowOutlineWidth) &&
      isNullOrString(v.table.rowBackgroundColor) &&
      isNullOrString(v.table.columnBorderColor) &&
      isNullOrString(v.table.columnBorderWidth) &&
      isNullOrString(v.table.columnRightBorderWidth) &&
      isNullOrString(v.table.columnTopBorderWidth) &&
      isNullOrString(v.table.columnBottomBorderWidth) &&
      isNullOrString(v.table.columnBackgroundColor) &&
      (v.table.regionCellCount === undefined || isNonNegativeInt(v.table.regionCellCount)) &&
      (v.table.regionBackgroundColor === undefined || isNullOrString(v.table.regionBackgroundColor)) &&
      (v.table.regionBorderColor === undefined || isNullOrString(v.table.regionBorderColor)) &&
      (v.table.regionTopBorderWidth === undefined || isNullOrString(v.table.regionTopBorderWidth)) &&
      (v.table.regionLeftBorderWidth === undefined || isNullOrString(v.table.regionLeftBorderWidth)) &&
      (v.table.readingColumnWidths === undefined || (Array.isArray(v.table.readingColumnWidths) &&
        v.table.readingColumnWidths.every(isNonNegativeNumber))) &&
      (v.table.readingScrollbarAtBottom === undefined || typeof v.table.readingScrollbarAtBottom === 'boolean') &&
      (v.table.readingStickyHeader === undefined || (isObject(v.table.readingStickyHeader) &&
        typeof v.table.readingStickyHeader.active === 'boolean' &&
        typeof v.table.readingStickyHeader.topDeltaPx === 'number' && Number.isFinite(v.table.readingStickyHeader.topDeltaPx) &&
        typeof v.table.readingStickyHeader.opaqueBg === 'boolean' &&
        typeof v.table.readingStickyHeader.hitIsHeader === 'boolean'))
    )) &&
    (v.math === undefined || (
      isObject(v.math) &&
      typeof v.math.visible === 'boolean' &&
      isNullOrString(v.math.display) &&
      isNonNegativeInt(v.math.count)
    )) &&
    (v.highlight === undefined || (
      isObject(v.highlight) &&
      typeof v.highlight.visible === 'boolean' &&
      isNullOrString(v.highlight.display) &&
      isNullOrString(v.highlight.backgroundColor) &&
      isNonNegativeInt(v.highlight.count) &&
      (v.highlight.delimitersHidden === undefined || v.highlight.delimitersHidden === null ||
        typeof v.highlight.delimitersHidden === 'boolean')
    )) &&
    (v.graphic === undefined || (
      isObject(v.graphic) &&
      isNonNegativeInt(v.graphic.frames) &&
      isNonNegativeInt(v.graphic.editButtons) &&
      isNonNegativeInt(v.graphic.popupButtons) &&
      typeof v.graphic.overlay === 'boolean' &&
      typeof v.graphic.overlayVisible === 'boolean' &&
      typeof v.graphic.overlaySvg === 'boolean'
    )) &&
    (v.imageAccess === undefined || (
      isObject(v.imageAccess) && isNonNegativeInt(v.imageAccess.count) && isString(v.imageAccess.file) &&
      isString(v.imageAccess.reason) && isString(v.imageAccess.button) && isString(v.imageAccess.manage) && isString(v.imageAccess.background) &&
      Array.isArray(v.imageAccess.widths) && v.imageAccess.widths.every(isNonNegativeInt)
    )) &&
    (v.imageChrome === undefined || (
      isObject(v.imageChrome) &&
      isNonNegativeInt(v.imageChrome.frames) &&
      isNonNegativeInt(v.imageChrome.editButtons) &&
      isNonNegativeInt(v.imageChrome.popupButtons) &&
      (v.imageChrome.focusedToolbar === undefined || (
        isObject(v.imageChrome.focusedToolbar) &&
        typeof v.imageChrome.focusedToolbar.frameTop === 'number' && Number.isFinite(v.imageChrome.focusedToolbar.frameTop) &&
        typeof v.imageChrome.focusedToolbar.top === 'number' && Number.isFinite(v.imageChrome.focusedToolbar.top) &&
        typeof v.imageChrome.focusedToolbar.popupHit === 'boolean'
      )) &&
      typeof v.imageChrome.overlay === 'boolean' &&
      typeof v.imageChrome.overlayVisible === 'boolean' &&
      typeof v.imageChrome.overlayImgLoaded === 'boolean'
    )) &&
    (v.mermaid === undefined || (
      isObject(v.mermaid) &&
      typeof v.mermaid.visible === 'boolean' &&
      isNullOrString(v.mermaid.display) &&
      isNonNegativeInt(v.mermaid.rendered) &&
      isNonNegativeInt(v.mermaid.error) &&
      isNonNegativeInt(v.mermaid.count)
    )) &&
    (v.hr === undefined || (
      isObject(v.hr) &&
      typeof v.hr.visible === 'boolean' &&
      isNullOrString(v.hr.display) &&
      isNullOrString(v.hr.backgroundImage) &&
      isNullOrString(v.hr.borderTopWidth) &&
      isNonNegativeInt(v.hr.count)
    )) &&
    (v.quickActions === undefined || (
      isObject(v.quickActions) &&
      typeof v.quickActions.open === 'boolean' &&
      typeof v.quickActions.togglePainted === 'boolean' &&
      typeof v.quickActions.barPainted === 'boolean' &&
      typeof v.quickActions.boldPainted === 'boolean' &&
      typeof v.quickActions.activePainted === 'boolean' &&
      typeof v.quickActions.menuPainted === 'boolean' &&
      typeof v.quickActions.barBelowToolbar === 'boolean' &&
      typeof v.quickActions.editorBelowBar === 'boolean'
    )) &&
    (v.code === undefined || (
      isObject(v.code) &&
      typeof v.code.visible === 'boolean' &&
      isNullOrString(v.code.display) &&
      (v.code.label === undefined || v.code.label === null || isString(v.code.label)) &&
      isNonNegativeInt(v.code.headerCount) &&
      isNonNegativeInt(v.code.cardLineCount) &&
      (v.code.lineNumberTexts === undefined || v.code.lineNumberTexts === null ||
        (Array.isArray(v.code.lineNumberTexts) && v.code.lineNumberTexts.every(isString))) &&
      (v.code.copyCount === undefined || isNonNegativeInt(v.code.copyCount)) &&
      (v.code.foldedCount === undefined || isNonNegativeInt(v.code.foldedCount)) &&
      (v.code.tokenCount === undefined || isNonNegativeInt(v.code.tokenCount)) &&
      (v.code.readingScrollbarAtBottom === undefined || typeof v.code.readingScrollbarAtBottom === 'boolean') &&
      (v.code.readingScrollbarAtCodeBottom === undefined || typeof v.code.readingScrollbarAtCodeBottom === 'boolean') &&
      (v.code.readingScrollbarAtContainerBottom === undefined || typeof v.code.readingScrollbarAtContainerBottom === 'boolean') &&
      (v.code.tokenPaint === undefined || (
        Array.isArray(v.code.tokenPaint) && v.code.tokenPaint.length <= 64 &&
        v.code.tokenPaint.every((token) => isObject(token) &&
          typeof token.text === 'string' && token.text.length <= 160 &&
          isString(token.classes) && isString(token.color) && typeof token.visible === 'boolean' &&
          (token.diffBackground === undefined || isString(token.diffBackground)))
      )) &&
      (v.code.labels === undefined ||
        (Array.isArray(v.code.labels) && v.code.labels.every(isString)))
    )) &&
    (v.fm === undefined || v.fm === null || (
      isObject(v.fm) &&
      isNonNegativeInt(v.fm.rowCount) &&
      isNonNegativeInt(v.fm.foldedCount) &&
      isNonNegativeInt(v.fm.editCount) &&
      isNonNegativeInt(v.fm.cardFoldedCount) &&
      isNonNegativeInt(v.fm.tableFoldedCount) &&
      [v.fm.deleteVisible, v.fm.deleteArmed, v.fm.yamlHighlight, v.fm.fencesDimmed,
        v.fm.popoverVisible, v.fm.popoverErrorVisible].every((field) => field === undefined || typeof field === 'boolean') &&
      (v.fm.popoverSource === undefined || typeof v.fm.popoverSource === 'string')
    )) &&
    (v.heading === undefined || v.heading === null || (
      isObject(v.heading) &&
      isNonNegativeInt(v.heading.inviewCount) &&
      Array.isArray(v.heading.boxShadowValues) && v.heading.boxShadowValues.every(isString) &&
      Array.isArray(v.heading.borderLeftWidthValues) && v.heading.borderLeftWidthValues.every(isString)
    )) &&
    (v.outlineMenuIconPainted === undefined || typeof v.outlineMenuIconPainted === 'boolean') &&
    (v.contextMenu === undefined || (
      isObject(v.contextMenu) &&
      typeof v.contextMenu.visible === 'boolean' &&
      isNullOrString(v.contextMenu.display) &&
      isNonNegativeInt(v.contextMenu.separatorCount) &&
      isNonNegativeInt(v.contextMenu.disabledCount) &&
      (v.contextMenu.graphicOps === undefined || v.contextMenu.graphicOps === null || (
        isObject(v.contextMenu.graphicOps) &&
        Array.isArray(v.contextMenu.graphicOps.commands) &&
        v.contextMenu.graphicOps.commands.every(isString) &&
        Array.isArray(v.contextMenu.graphicOps.disabled) &&
        v.contextMenu.graphicOps.disabled.every(isString)
      )) &&
      (v.contextMenu.commands === undefined || (
        Array.isArray(v.contextMenu.commands) && v.contextMenu.commands.every(isString)
      )) &&
      (v.contextMenu.addonCommands === undefined || (
        Array.isArray(v.contextMenu.addonCommands) && v.contextMenu.addonCommands.every(isString)
      )) &&
      (v.contextMenu.tableCommands === undefined || (
        Array.isArray(v.contextMenu.tableCommands) && v.contextMenu.tableCommands.every(isString)
      ))
    )) &&
    (v.suggestions === undefined || (
      isObject(v.suggestions) && typeof v.suggestions.visible === 'boolean' &&
      (v.suggestions.searchFocused === undefined || typeof v.suggestions.searchFocused === 'boolean') &&
      (v.suggestions.preview === undefined || isString(v.suggestions.preview)) &&
      (v.suggestions.customSlot === undefined || isString(v.suggestions.customSlot)) &&
      (v.suggestions.cellPainted === undefined || typeof v.suggestions.cellPainted === 'boolean') &&
      (v.suggestions.gridColumns === undefined || isNonNegativeInt(v.suggestions.gridColumns)) &&
      (v.suggestions.blockResultVersion === undefined || isNonNegativeInt(v.suggestions.blockResultVersion)) &&
      isNullOrString(v.suggestions.activeLabel) && isNonNegativeInt(v.suggestions.itemCount)
    )) &&
    (v.wikilinkSuggest === undefined || (
      isObject(v.wikilinkSuggest) &&
      (v.wikilinkSuggest.fileResultFresh === undefined || typeof v.wikilinkSuggest.fileResultFresh === 'boolean') &&
      (v.wikilinkSuggest.blockResultVersion === undefined || isNonNegativeInt(v.wikilinkSuggest.blockResultVersion)) &&
      typeof v.wikilinkSuggest.visible === 'boolean' &&
      isNullOrString(v.wikilinkSuggest.display) &&
      isNonNegativeInt(v.wikilinkSuggest.itemCount) &&
      (v.wikilinkSuggest.activeIndex === undefined || v.wikilinkSuggest.activeIndex === null ||
        isNonNegativeInt(v.wikilinkSuggest.activeIndex)) &&
      (v.wikilinkSuggest.activeText === undefined || isNullOrString(v.wikilinkSuggest.activeText)) &&
      (v.wikilinkSuggest.statusText === undefined || isNullOrString(v.wikilinkSuggest.statusText)) &&
      (v.wikilinkSuggest.names === undefined || v.wikilinkSuggest.names === null ||
        (Array.isArray(v.wikilinkSuggest.names) && v.wikilinkSuggest.names.every(isString)))
    )) &&
    (v.addonUi === undefined || (
      isObject(v.addonUi) &&
      Array.isArray(v.addonUi.toolbarButtonIds) && v.addonUi.toolbarButtonIds.every(isString) &&
      Array.isArray(v.addonUi.mountedToolbarButtonIds) && v.addonUi.mountedToolbarButtonIds.every(isString) &&
      Array.isArray(v.addonUi.openPanelIds) && v.addonUi.openPanelIds.every(isString) &&
      (v.addonUi.buttonVisible === null || typeof v.addonUi.buttonVisible === 'boolean') &&
      (v.addonUi.panelBodyVisible === null || typeof v.addonUi.panelBodyVisible === 'boolean')
    ))
  )
}

/** #32 排版样本校验：字体族字符串或 null、字号/行高/几何 inset 非负数或 null */
function isTypographySample(v: unknown): v is TypographySample {
  return (
    isObject(v) &&
    isNullOrString(v.fontFamily) &&
    (v.fontSizePx === null || isNonNegativeNumber(v.fontSizePx)) &&
    (v.lineHeightPx === null || isNonNegativeNumber(v.lineHeightPx)) &&
    (v.textInsetPx === null || isNonNegativeNumber(v.textInsetPx))
  )
}

function isTypographyInheritSample(v: unknown): v is TypographyInheritSample {
  return (
    isObject(v) &&
    isNullOrString(v.fontFamily) &&
    (v.fontSizePx === null || isNonNegativeNumber(v.fontSizePx))
  )
}

/** #32 排版一致性探针校验：八个采样位各为 null（元素缺失/不可读）或合法样本 */
function isTypographyProbe(v: unknown): v is TypographyProbe {
  return (
    isObject(v) &&
    (v.live === null || isTypographySample(v.live)) &&
    (v.reading === null || isTypographySample(v.reading)) &&
    (v.liveList === null || isTypographyInheritSample(v.liveList)) &&
    (v.readingList === null || isTypographyInheritSample(v.readingList)) &&
    (v.liveQuote === null || isTypographyInheritSample(v.liveQuote)) &&
    (v.readingQuote === null || isTypographyInheritSample(v.readingQuote)) &&
    (v.liveTable === null || isTypographyInheritSample(v.liveTable)) &&
    (v.readingTable === null || isTypographyInheritSample(v.readingTable))
  )
}

function isPositiveInt(v: unknown): boolean {
  return typeof v === 'number' && Number.isInteger(v) && v > 0
}

/** #340 text 通道导航载荷校验：结构完整 + 行号字段为 1-based 正整数 +
 * 窗口/落点约束（begin<=end、locate/jump 落窗口内、窗口贴合总行数界内） */
function isHoverTextNavPayload(v: unknown): boolean {
  if (!isObject(v)) {
    return false
  }
  const languageId = v.languageId
  if (typeof languageId !== 'string' || languageId.length === 0) {
    return false
  }
  const beginLine = v.beginLine
  const endLine = v.endLine
  const locateLine = v.locateLine
  const jumpLine = v.jumpLine
  const totalLines = v.totalLines
  const lineOk = (n: unknown): n is number =>
    typeof n === 'number' && Number.isInteger(n) && n > 0
  if (!lineOk(beginLine) || !lineOk(endLine) || !lineOk(locateLine) || !lineOk(jumpLine) || !lineOk(totalLines)) {
    return false
  }
  if (beginLine > endLine || endLine > totalLines) {
    return false
  }
  if (locateLine < beginLine || locateLine > endLine || jumpLine < beginLine || jumpLine > endLine) {
    return false
  }
  return (v.fontFamily === undefined || isString(v.fontFamily)) &&
    (v.fontSize === undefined || (typeof v.fontSize === 'number' && Number.isFinite(v.fontSize) && v.fontSize > 0)) &&
    (v.fontLigatures === undefined || typeof v.fontLigatures === 'boolean') &&
    typeof v.lineNumbers === 'boolean' && typeof v.hasWindow === 'boolean'
}

function isString(v: unknown): boolean {
  return typeof v === 'string'
}

/** #161 图片粘贴 base64 形态（严格 base64；与 diagramExportValidate 同式，
 *  该常量归协议层因校验在此侧发生） */
const BASE64_STRICT = /^[A-Za-z0-9+/]+={0,2}$/

/** 非负数值（含小数）：滚动位置/元素位置等亚像素观测量 */
function isNonNegativeNumber(v: unknown): boolean {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0
}

export function isSerChange(v: unknown): v is SerChange {
  return (
    isObject(v) &&
    isNonNegativeInt(v.offset) &&
    isNonNegativeInt(v.length) &&
    isString(v.text)
  )
}

function isPasteSelection(v: unknown): v is PasteSelection {
  if (!isObject(v) || !Array.isArray(v.ranges) || v.ranges.length === 0 || v.ranges.length > 1000 ||
      typeof v.mainIndex !== 'number' || !isNonNegativeInt(v.mainIndex) || v.mainIndex >= v.ranges.length) return false
  return v.ranges.every(r => isObject(r) && isNonNegativeInt(r.anchor) && isNonNegativeInt(r.head))
}

function isPasteStage(v: unknown): v is PasteStage {
  return isObject(v) && typeof v.group === 'string' && v.group.length > 0 && v.group.length <= 128 &&
    (v.stage === 'text' || v.stage === 'format' || v.stage === 'single') &&
    typeof v.hasTextStep === 'boolean' && isPasteSelection(v.before) && isPasteSelection(v.after)
}

function isSerChangeArray(v: unknown): v is SerChange[] {
  return Array.isArray(v) && v.every(isSerChange)
}

/** #15：可选 JS 堆读数字段——缺省（旧探针）或 null（环境不支持）均合法，非正整数拒绝 */
function isOptionalJsHeap(v: unknown): boolean {
  return v === undefined || v === null || (typeof v === 'number' && Number.isSafeInteger(v) && v > 0)
}

function isPerfSnapshot(v: unknown): v is PerfSnapshot {
  return (
    isObject(v) &&
    isNonNegativeInt(v.renderedLines) &&
    isNonNegativeInt(v.contentDomCount) &&
    isNonNegativeInt(v.headingLineCount) &&
    isNonNegativeInt(v.inviewHeadingCount) &&
    isOptionalJsHeap(v.jsHeapBytes)
  )
}

function isNullOrString(v: unknown): boolean {
  return v === null || isString(v)
}

/** #129 snippets.state.rejections 形态守卫 */
function isCssSnippetRejectionMap(v: unknown): v is Record<string, unknown> {
  return (
    isObject(v) &&
    Object.entries(v).every(
      ([name, item]) =>
        name.length > 0 &&
        isObject(item) &&
        (item.reason === 'path-escape' || item.reason === 'symlink-escape') &&
        isString(item.path),
    )
  )
}

function isCssProbeReport(v: unknown): v is CssProbeReport {
  return (
    isObject(v) &&
    isNullOrString(v.liveHeadingDecorationColor) &&
    isNullOrString(v.readingHeadingDecorationColor) &&
    isNullOrString(v.readingVarProbe) &&
    isNullOrString(v.liveStrongDecorationColor) &&
    isNullOrString(v.liveInlineCodeDecorationColor) &&
    isNullOrString(v.liveHtmlCommentDecorationColor) &&
    isNullOrString(v.liveCodeLineDecorationColor) &&
    isNullOrString(v.readingStrongDecorationColor) &&
    isNullOrString(v.liveTaskCheckboxDecorationColor) &&
    isNullOrString(v.readingTaskCheckboxDecorationColor) &&
    isNullOrString(v.liveLinkDecorationColor) &&
    isNullOrString(v.readingLinkDecorationColor) &&
    isNullOrString(v.readingImageDecorationColor) &&
    isNullOrString(v.liveTablePipeDecorationColor) &&
    isNullOrString(v.readingTableDecorationColor) &&
    isNullOrString(v.liveWikilinkDecorationColor) &&
    isNullOrString(v.readingWikilinkDecorationColor) &&
    (v.liveMathFontFamily === undefined || isNullOrString(v.liveMathFontFamily)) &&
    (v.readingMathFontFamily === undefined || isNullOrString(v.readingMathFontFamily)) &&
    (v.documentFonts === undefined ||
      v.documentFonts === null ||
      (isObject(v.documentFonts) &&
        Number.isInteger(v.documentFonts.total) &&
        (v.documentFonts.total as number) >= 0 &&
        Number.isInteger(v.documentFonts.loaded) &&
        (v.documentFonts.loaded as number) >= 0)) &&
    (v.readingBackgroundImage === undefined || isNullOrString(v.readingBackgroundImage)) &&
    (v.obsidianAliases === undefined ||
      (isObject(v.obsidianAliases) &&
        Object.entries(v.obsidianAliases).every(([k, val]) => k.length > 0 && isNullOrString(val)))) &&
    (v.obsidianVarProbe === undefined ||
      (isObject(v.obsidianVarProbe) && isNullOrString(v.obsidianVarProbe.liveHeadingColor) &&
        isNullOrString(v.obsidianVarProbe.readingHeadingColor))) &&
    (v.chromeSelectors === undefined ||
      (isObject(v.chromeSelectors) &&
        Object.entries(v.chromeSelectors).every(([k, val]) => k.length > 0 && isNullOrString(val)))) &&
    (v.chromePaint === undefined ||
      (isObject(v.chromePaint) &&
        isNullOrString(v.chromePaint.mathKatexColor) &&
        isNullOrString(v.chromePaint.codeCardLabelColor) &&
        isNullOrString(v.chromePaint.tokKeywordColor) &&
        isNullOrString(v.chromePaint.mermaidContainerColor) &&
        isNullOrString(v.chromePaint.outlineLevel1Color))) &&
    (v.chromePopup === undefined ||
      v.chromePopup === null ||
      (isObject(v.chromePopup) &&
        isNullOrString(v.chromePopup.toolbarColor) &&
        isNullOrString(v.chromePopup.stageColor)))
  )
}

function isImageStateCounts(v: unknown): v is ImageStateCounts {
  return (
    isObject(v) &&
    isNonNegativeInt(v.loading) &&
    isNonNegativeInt(v.loaded) &&
    isNonNegativeInt(v.error)
  )
}

function isImageSlotProbe(v: unknown): v is ImageSlotProbe {
  return (
    isObject(v) &&
    isNullOrString(v.src) &&
    (v.naturalWidth === null || isNonNegativeInt(v.naturalWidth)) &&
    (v.state === 'loading' || v.state === 'loaded' || v.state === 'error')
  )
}

function isLiveSyntaxProbe(v: unknown): v is LiveSyntaxProbe {
  return (
    isObject(v) &&
    isNonNegativeInt(v.headingLines) &&
    isNonNegativeInt(v.headerSpans) &&
    isNonNegativeInt(v.strongSpans) &&
    isNonNegativeInt(v.emphasisSpans) &&
    isNonNegativeInt(v.inlineCodeSpans) &&
    isNonNegativeInt(v.quoteLines) &&
    isNonNegativeInt(v.codeLines) &&
    isNonNegativeInt(v.listLines) &&
    isNonNegativeInt(v.hrLines) &&
    isNonNegativeInt(v.frontmatterLines) &&
    isNonNegativeInt(v.taskGlyphs) &&
    isNonNegativeInt(v.taskChecked) &&
    isNonNegativeInt(v.tableLines) &&
    isNonNegativeInt(v.tableCells)
  )
}

function isReadingSyntaxProbe(v: unknown): v is ReadingSyntaxProbe {
  return (
    isObject(v) &&
    isNonNegativeInt(v.headings) &&
    isNonNegativeInt(v.strongCount) &&
    isNonNegativeInt(v.emphasisCount) &&
    isNonNegativeInt(v.inlineCodeCount) &&
    isNonNegativeInt(v.blockquoteBlocks) &&
    isNonNegativeInt(v.codeBlocks) &&
    isNonNegativeInt(v.hrCount) &&
    isNonNegativeInt(v.listItems) &&
    isNonNegativeInt(v.taskCheckboxes) &&
    isNonNegativeInt(v.taskChecked) &&
    isNonNegativeInt(v.tables)
  )
}

function isReadingPerfSnapshot(v: unknown): v is ReadingPerfSnapshot {
  return (
    isObject(v) &&
    isNonNegativeInt(v.mountedBlocks) &&
    isNonNegativeInt(v.contentDomCount) &&
    isNonNegativeNumber(v.scrollTopPx) &&
    isNonNegativeNumber(v.scrollHeightPx) &&
    isOptionalJsHeap(v.jsHeapBytes)
  )
}

/** 宿主侧校验 webview 消息；非法消息必须整体丢弃，不部分读取字段 */
/** #111 图表导出请求载荷（宿主侧消费的子集形态） */
export type DiagramExportPayload = Extract<WebviewToHost, { kind: 'diagram.export' }>

/** #111 图表导出失败原因（cancelled=用户取消另存为对话框） */
export type DiagramExportFailReason = 'cancelled' | 'invalid' | 'writeFailed'

/** #161 图片粘贴载荷上限（单一事实源；协议校验与宿主防御共用） */
export const IMAGE_PASTE_LIMITS = {
  /** dataBase64 上限（字符；约 12MB 二进制，与 diagram.export PNG 档同量级） */
  dataBase64MaxChars: 16_000_000,
  /** fileNameHint 上限（字符；清洗/时间戳名不受此限） */
  fileNameHintMaxChars: 255,
} as const

/** #161 图片粘贴请求载荷（宿主侧消费形态） */
export type ImagePastePayload = Extract<WebviewToHost, { kind: 'image.paste' }>

/** 这些异步应答能转成新的页面编辑；主正文与引用端口用同一口径。 */
export function isAsyncPageWriteRequest(kind: WebviewToHost['kind']): boolean {
  return kind === 'image.paste' || kind === 'clipboard.read' ||
    kind === 'callout.typeInput.request' || kind === 'wikilink.block.accept' ||
    kind === 'refEdit.close.query' || kind === 'refEdit.close.execute'
}

export function isAsyncPageWriteReply(message: HostToWebview): boolean {
  const { kind } = message.kind === 'refEdit.push' ? message.message : message
  return kind === 'image.paste.result' || kind === 'clipboard.read.result' ||
    kind === 'callout.typeInput.result' || kind === 'wikilink.block.accept.result' ||
    kind === 'refEdit.close.state' || kind === 'refEdit.close.result'
}

/** #161 图片粘贴失败原因（invalid-location=目录非法；write-failed=写盘；invalid=载荷） */
export type ImagePasteFailReason = 'invalid-location' | 'write-failed' | 'invalid'

/** #212 图片导出请求载荷（宿主侧消费形态） */
export type ImageExportPayload = Extract<WebviewToHost, { kind: 'image.export' }>

/** #212 图片导出失败原因（cancelled=取消对话框；invalid=载荷；not-found=
 *  目标图不可寻址；read-failed=读字节；writeFailed=写盘） */
export type ImageExportFailReason =
  'cancelled' | 'invalid' | 'not-found' | 'read-failed' | 'writeFailed'

export function isWebviewToHost(v: unknown): v is WebviewToHost {
  if (!isObject(v) || (v.pageId !== undefined && typeof v.pageId !== 'string') ||
      (v.bootId !== undefined && typeof v.bootId !== 'string')) {
    return false
  }
  switch (v.kind) {
    case 'panel.hibernate.probe.ack':
      return isPositiveInt(v.probeId) && typeof v.canHibernate === 'boolean'
    case 'panel.hibernate.commit.ack':
    case 'panel.hibernate.cancel.ack':
    case 'panel.input.busy':
    case 'panel.input.idle':
      return isPositiveInt(v.probeId)
    case 'workspaceFiles.scm':
      return isScmRequest(v)
    case 'ready':
    case 'workspaceFiles.toggle':
    case 'workspaceFiles.refresh':
    case 'workspaceFiles.collapseAll':
      return true
    case 'workspaceFiles.resize':
      return (v.dimension === 'width' || v.dimension === 'openedHeight') && isWorkspaceFilesSize(v.dimension, v.value)
    case 'workspaceFiles.fold':
      return (v.section === 'opened' || v.section === 'workspace') && typeof v.collapsed === 'boolean'
    case 'workspaceFiles.editorAction':
      return (v.action === 'new' || v.action === 'save' || v.action === 'close') && typeof v.id === 'string' && v.id.length > 0
    case 'workspaceFiles.activate':
      return typeof v.id === 'string' && v.id.length > 0 &&
        (v.mode === undefined || ((v.mode === 'preview' || v.mode === 'keep') && v.expanded === undefined)) &&
        (v.expanded === undefined || typeof v.expanded === 'boolean')
    case 'workspaceFiles.closeTab':
    case 'workspaceFiles.manage':
      return typeof v.id === 'string' && v.id.length > 0
    case 'workspaceFiles.move':
      return typeof v.id === 'string' && v.id.length > 0 && typeof v.directoryId === 'string' && v.directoryId.length > 0
    case 'workspaceFiles.action':
      return typeof v.id === 'string' && v.id.length > 0 && isWorkspaceFileAction(v.action)
    case 'workspaceFiles.create':
      return v.entry === 'file' || v.entry === 'folder'
    case 'addonDocNav.request':
      // #543 T03 附加组件文档导航请求：面板身份 + 来源文档 URI + 互斥定位
      // 描述（内层守卫单一事实源在 shared/addonNavApi）
      return isString(v.sessionId) &&
        isString(v.docUri) &&
        isPositiveInt(v.reqId) &&
        typeof v.addonId === 'string' && v.addonId.length > 0 &&
        isNonNegativeInt(v.generation) &&
        typeof v.sourceDocUri === 'string' && v.sourceDocUri.length > 0 &&
        typeof v.sourceInstanceId === 'string' && v.sourceInstanceId.length > 0 &&
        typeof v.target === 'string' &&
        (v.locate === undefined || isAddonDocNavLocate(v.locate))
    case 'addonDocNav.cancel':
      return isString(v.sessionId) && isString(v.docUri) && isPositiveInt(v.reqId)
    case '_test.skeleton.report':
      // #292 骨架状态回报：测试钩子通道，仅校验字段类型
      return typeof v.present === 'boolean' &&
        (v.container === 'live' || v.container === 'reading' || v.container === null) &&
        (v.shownAt === null || typeof v.shownAt === 'number')
    case 'keybindings.get':
      return true
    case 'keybindings.set':
      return isKeybindingOperationId(v.id) && Array.isArray(v.bindings) &&
        v.bindings.every(isString) &&
        typeof v.replaceConflicts === 'boolean' && isPositiveInt(v.requestId)
    case 'keybindings.reset':
      return isKeybindingOperationId(v.id) && typeof v.replaceConflicts === 'boolean' &&
        isPositiveInt(v.requestId)
    case 'keybindings.resetAll':
      return isPositiveInt(v.requestId)
    case 'keybindings.execute':
      return isKeybindingOperationId(v.id)
    case 'view.switch.request':
      return v.target === 'live' || v.target === 'reading'
    case 'edit.request':
      return (
        isString(v.sessionId) &&
        isString(v.docUri) &&
        isPositiveInt(v.seq) &&
        isNonNegativeInt(v.baseVersion) &&
        isSerChangeArray(v.changes) &&
        (v.paste === undefined || isPasteStage(v.paste)) &&
        (v.typingSegment === undefined ||
          (isPositiveInt(v.typingSegment) && v.origin === undefined && v.paste === undefined)) &&
        // T03（#352）可选来源元数据：在场即须形状合法，非法整条拒绝。
        // T06（#355）接受数组形态（同组未提交合并笔，逐项校验）
        (v.origin === undefined || isEditOriginMeta(v.origin) ||
          (Array.isArray(v.origin) && v.origin.length > 0 && v.origin.every(isEditOriginMeta)))
      )
    case 'history.request':
      return v.op === 'undo' || v.op === 'redo'
    case 'callout.typeInput.request':
      // #656（T05）自定义类型输入请求：面板身份 + 预填值（空串=普通正文）
      return isString(v.sessionId) && isString(v.docUri) && isPositiveInt(v.reqId) && isString(v.current)
    case 'sync.request':
      return true
    case 'conflict.report':
      return (
        isString(v.sessionId) &&
        isString(v.docUri) &&
        isNonNegativeInt(v.version) &&
        isPositiveInt(v.revision) &&
        isString(v.text) &&
        (v.compositionPending === undefined || typeof v.compositionPending === 'boolean')
      )
    case 'composition.changed':
      return isString(v.sessionId) && isString(v.docUri) &&
        isPositiveInt(v.revision) && isSerChangeArray(v.changes)
    case 'sync.test.close':
      return isString(v.sessionId) && isString(v.docUri)
    case 'settings.open':
      return v.section === undefined || v.section === 'permissions'
    case 'permissions.revoke':
      return isPermissionSelection(v)
    case 'permissions.expand':
      return isPermissionSelection(v) && isPermissionExpansion(v.scope)
    case 'permissions.get':
      return true
    case 'pdfExportModal.get':
      return true
    case 'pdfExport.open':
      return isPdfExportEntryMode(v.mode)
    case 'markdownExport.currentDocument':
    case 'markdownExport.workspace':
    case 'markdownExport.folder':
      return true
    case 'pdfExportModal.cancel':
      return true
    case 'pdfExportModal.resume':
      return true
    case 'pdfExport.styleSnapshot.report':
      return isPositiveInt(v.requestId) && typeof v.dark === 'boolean' &&
        (v.editorTheme === undefined || isEditorThemeId(v.editorTheme)) &&
        (v.editorThemeStyle === undefined || isEditorThemeStyle(v.editorThemeStyle)) &&
        isObject(v.vars) &&
        Object.entries(v.vars).every(([key, value]) => key.startsWith('--') && isString(value)) &&
        (v.fontFamily === undefined || isString(v.fontFamily)) &&
        (v.fontSize === undefined || isString(v.fontSize)) &&
        (v.lineHeight === undefined || isString(v.lineHeight))
    case 'pdfExportModal.run':
      // params 为模态当前参数原样载荷：宿主侧 normalizePdfExportOptions
      // 收敛（非法值回落默认），协议层只要求字段存在为对象
      return v.params === undefined || isObject(v.params) || v.params === null
    case '_test.pdfExportModal.report':
      // 测试钩子通道：仅校验字段存在
      return 'paint' in v
    // T04（#624）批量清单消息族：形态层守卫（策略枚举、方向枚举、路径/条目
    // 字符串）；paths/path 的测试钩子门控在宿主实现侧（协议层只拦形态）
    case 'pdfExportModal.batch.addFiles':
      return v.paths === undefined || (Array.isArray(v.paths) && v.paths.every(isString))
    case 'pdfExportModal.batch.addDir':
      return v.path === undefined || isString(v.path)
    case 'pdfExportModal.batch.remove':
      return isString(v.id)
    case 'pdfExportModal.batch.move':
      return isString(v.id) && (v.direction === 'up' || v.direction === 'down')
    case 'pdfExportModal.batch.run':
      return v.targetDir === undefined || isString(v.targetDir)
    case 'pdfExportModal.batch.setStrategy':
      return v.strategy === 'skip' || v.strategy === 'overwrite' || v.strategy === 'rename'
    case 'pdfExportModal.batch.confirm':
      // params 为模态当前参数原样载荷（同 run 口径）
      return true
    case 'pdfExportModal.merge.run':
      // T06（#626）合并发起：params 为模态当前参数原样载荷（同 confirm
      // 口径）；pageBreak = 每篇另起一页（视图本地态）
      return v.pageBreak === undefined || typeof v.pageBreak === 'boolean'
    case 'pdfExportModal.preview.refresh':
      // T07（#627）手动刷新预览：params 同 run 口径原样载荷；pageBreak 同
      // merge.run（非合并模式忽略）
      return v.pageBreak === undefined || typeof v.pageBreak === 'boolean'
    case 'pdfExportModal.preview.select':
      // T07（#627）预览条目选择（清单内 id 锚点）；params/pageBreak 同 refresh
      // 口径（点击即自动加载预览）
      return isString(v.itemId) && (v.pageBreak === undefined || typeof v.pageBreak === 'boolean')
    case 'pdfExportModal.batch.cancel':
      return true
    case 'pdfExportModal.batch.resume':
      return v.all === undefined || typeof v.all === 'boolean'
    case 'pdfExportModal.batch.retryItem':
      // 双轴评审 P3：失败项单项重试（id 必填字符串；params 同 confirm 的
      // 原样载荷口径——形态不拦，宿主 normalize）
      return isString(v.id)
    case 'settings.get':
    case 'settings.fonts.get':
      return true
    case 'settings.set':
      return isSettingsPayload(v.values)
    case 'minimap.width.set':
      return isMinimapWidth(v.width)
    case 'settings.uiState':
      // 会话内恢复：分页 id（可为空串=尚无激活分页）、非负滚动位置与可选
      // state 载荷（透传不解释内容，只拦不可序列化形态；缺省兼容旧端）
      return isString(v.section) && isNonNegativeInt(v.scrollTop) &&
        (v.state === undefined || isOpaqueStatePayload(v.state))
    case 'findOptions.get':
      return true
    case 'findOptions.set':
      return isFindOptions(v.options)
    case 'clipboard.write':
      // #69 两变体：text 直写 / linkHeading 由宿主拼标题链接；
      // #162 第三变体 linkBlock 由宿主拼块链接 [[笔记名#^id]]
      if (isString(v.text) && v.linkHeading === undefined && v.linkBlock === undefined) {
        return true
      }
      if (
        v.text === undefined && v.linkBlock === undefined &&
        isObject(v.linkHeading) &&
        isString(v.linkHeading.docUri) &&
        isString(v.linkHeading.heading)
      ) {
        return true
      }
      return (
        v.text === undefined && v.linkHeading === undefined &&
        isObject(v.linkBlock) &&
        isString(v.linkBlock.docUri) &&
        isString(v.linkBlock.blockId)
      )
    case 'clipboard.read':
      // #183 粘贴桥：reqId 会话面板内自增（对应 clipboard.read.result）
      return isPositiveInt(v.reqId)
    case 'paste.preferences.set':
      return isPositiveInt(v.reqId) && typeof v.preserveFormatting === 'boolean'
    case 'conflict.action':
      return (
        isString(v.sessionId) &&
        isString(v.docUri) &&
        (v.action === 'copy' || v.action === 'resume')
      )
    case 'refEdit.bind':
      // P2-04：根面板身份 + 目标 fsPath + occurrence + reqId（形态学防线；
      // 来源/固定校验在 provider 路由层，行为断言在集成用例）
      return (
        isString(v.panelSessionId) &&
        isString(v.panelDocUri) &&
        typeof v.fsPath === 'string' && v.fsPath.length > 0 &&
        typeof v.occurrence === 'string' && v.occurrence.length > 0 &&
        isPositiveInt(v.reqId)
      )
    case 'refEdit.unbind':
    case 'refEdit.save':
      return (
        isString(v.panelSessionId) &&
        isString(v.panelDocUri) &&
        typeof v.portId === 'string' && v.portId.length > 0 &&
        typeof v.fsPath === 'string' && v.fsPath.length > 0
      )
    case 'refEdit.close.query':
      // P2-05：关闭意图开始（身份校验与 refEdit.save 同口径 + intent + reqId）
      return (
        isString(v.panelSessionId) &&
        isString(v.panelDocUri) &&
        typeof v.portId === 'string' && v.portId.length > 0 &&
        typeof v.fsPath === 'string' && v.fsPath.length > 0 &&
        (v.intent === 'close' || v.intent === 'escape' || v.intent === 'delete') &&
        isPositiveInt(v.reqId)
      )
    case 'refEdit.close.execute':
      // P2-05：确认后的动作执行（confirmedVersion 为非负版本基线）
      return (
        isString(v.panelSessionId) &&
        isString(v.panelDocUri) &&
        typeof v.portId === 'string' && v.portId.length > 0 &&
        typeof v.fsPath === 'string' && v.fsPath.length > 0 &&
        (v.action === 'save' || v.action === 'discard') &&
        isNonNegativeInt(v.confirmedVersion) &&
        isPositiveInt(v.reqId)
      )
    case 'refEdit.conflictCompare':
      // P2-12：对比请求（身份校验与 refEdit.save 同口径 + text 全文快照）
      return (
        isString(v.panelSessionId) &&
        isString(v.panelDocUri) &&
        typeof v.portId === 'string' && v.portId.length > 0 &&
        typeof v.fsPath === 'string' && v.fsPath.length > 0 &&
        isString(v.text)
      )
    case 'refEdit.message': {
      // 编辑与资源通道白名单：inner 消息须为 RefEditClientMessage 的合法
      // 形态（P2-11 起含链接/双链/图片/粘贴/刷新——经目标端口传 B 身份；
      // settings/view 等面板级消息混入即拒绝）
      if (
        !isString(v.panelSessionId) ||
        !isString(v.panelDocUri) ||
        !(typeof v.portId === 'string' && v.portId.length > 0) ||
        !(typeof v.fsPath === 'string' && v.fsPath.length > 0) ||
        !isObject(v.message)
      ) {
        return false
      }
      const inner = v.message as { kind?: unknown }
      switch (inner.kind) {
        case 'edit.request':
        case 'conflict.report':
        case 'composition.changed':
          // 复用各消息自身的完整校验（含 SerChange 数组与数值域）
          return isWebviewToHost(inner)
        case 'history.request':
        case 'sync.request':
        case 'conflict.action':
          return isWebviewToHost(inner)
        // P2-11 资源消息：复用直发形态的完整校验（内消息 docUri 须为 B 的
        // 规范 URI——宿主 B 会话按自身 docUri 守卫）；P2-14 codeblock.copy
        // 同口径（复制文本经端口走宿主剪贴板）；#381 T06 双链联想查询族
        // 同口径（宿主 provider 层以 B 为来源执行，回包经 refEdit.push 信封）
        case 'link.activate':
        case 'wikilink.activate':
        case 'image.request':
        case 'image.paste':
        case 'refresh.request':
        case 'codeblock.copy':
        case 'linkIcon.web.resolve':
        case 'linkIcon.local.resolve':
        case 'wikilink.query':
        case 'wikilink.heading.query':
        case 'wikilink.block.query':
        case 'wikilink.block.accept':
        case 'wikilink.block.linked':
        case 'wikilink.block.cancel':
          return isWebviewToHost(inner)
        default:
          return false
      }
    }
    case 'view.locate.ack':
      return isNonNegativeInt(v.offset) && (v.locateId === undefined || isPositiveInt(v.locateId))
    case 'pdfExport.selection.report':
      return isPositiveInt(v.requestId) &&
        (v.viewMode === 'live' || v.viewMode === 'reading') &&
        Array.isArray(v.ranges) && v.ranges.every((r: unknown) =>
          isObject(r) && isNonNegativeInt((r as { from: unknown }).from) && isNonNegativeInt((r as { to: unknown }).to))
    case 'view.state':
      return (
        (v.diagnostics === undefined || isDiagnosticSnapshot(v.diagnostics)) &&
        isString(v.text) &&
        isNonNegativeInt(v.docLength) &&
        isNonNegativeInt(v.lineCount) &&
        isNonNegativeInt(v.renderedLines) &&
        (v.suspended === undefined || typeof v.suspended === 'boolean') &&
        (v.contentDomCount === undefined || isNonNegativeInt(v.contentDomCount)) &&
        (v.headingLineCount === undefined || isNonNegativeInt(v.headingLineCount)) &&
        (v.headingActiveText === undefined || isString(v.headingActiveText)) &&
        (v.headingHiddenText === undefined || isString(v.headingHiddenText)) &&
        (v.headingFontPx === undefined || isNonNegativeNumber(v.headingFontPx)) &&
        (v.viewMode === undefined || v.viewMode === 'live' || v.viewMode === 'reading') &&
        (v.selectionOffset === undefined || isNonNegativeInt(v.selectionOffset)) &&
        (v.selectionHead === undefined || isNonNegativeInt(v.selectionHead)) &&
        (v.selectionAssoc === undefined || (typeof v.selectionAssoc === 'number' &&
          Number.isInteger(v.selectionAssoc) && v.selectionAssoc >= -1 && v.selectionAssoc <= 1)) &&
        (v.liveViewportCenterLine === undefined || isNonNegativeInt(v.liveViewportCenterLine)) &&
        (v.liveScrollTopPx === undefined || isNonNegativeNumber(v.liveScrollTopPx)) &&
        (v.wordSegmenter === undefined || typeof v.wordSegmenter === 'boolean') &&
        (v.wasmCompile === undefined || typeof v.wasmCompile === 'boolean') &&
        (v.jiebaEngine === undefined || v.jiebaEngine === 'builtin' || v.jiebaEngine === 'jieba') &&
        (v.readingBlockCount === undefined || isNonNegativeInt(v.readingBlockCount)) &&
        (v.readingAnchorStart === undefined || isNonNegativeInt(v.readingAnchorStart)) &&
        (v.readingTotalBlocks === undefined || isNonNegativeInt(v.readingTotalBlocks)) &&
        (v.readingMountedBlocks === undefined || isNonNegativeInt(v.readingMountedBlocks)) &&
        (v.readingContentDomCount === undefined || isNonNegativeInt(v.readingContentDomCount)) &&
        (v.readingParseCount === undefined || isNonNegativeInt(v.readingParseCount)) &&
        (v.readingVirtualized === undefined || typeof v.readingVirtualized === 'boolean') &&
        (v.readingAnchorTopPx === undefined || isNonNegativeNumber(v.readingAnchorTopPx)) &&
        (v.readingScrollTopPx === undefined || isNonNegativeNumber(v.readingScrollTopPx)) &&
        (v.readingScrollHeightPx === undefined || isNonNegativeNumber(v.readingScrollHeightPx)) &&
        (v.readingFindHitBlocks === undefined || isNonNegativeInt(v.readingFindHitBlocks)) &&
        (v.readingBrCount === undefined || isNonNegativeInt(v.readingBrCount)) &&
        (v.cssProbe === undefined || isCssProbeReport(v.cssProbe)) &&
        (v.liveSyntax === undefined || isLiveSyntaxProbe(v.liveSyntax)) &&
        (v.tableGrid === undefined || isTableGridProbe(v.tableGrid)) &&
        (v.readingSyntax === undefined || isReadingSyntaxProbe(v.readingSyntax)) &&
        (v.liveLinkCount === undefined || isNonNegativeInt(v.liveLinkCount)) &&
        (v.liveImageCount === undefined || isNonNegativeInt(v.liveImageCount)) &&
        (v.liveWikilinkCount === undefined || isNonNegativeInt(v.liveWikilinkCount)) &&
        (v.liveMathCount === undefined || isNonNegativeInt(v.liveMathCount)) &&
        (v.readingMathCount === undefined || isNonNegativeInt(v.readingMathCount)) &&
        (v.liveMermaidCount === undefined || isNonNegativeInt(v.liveMermaidCount)) &&
        (v.readingMermaidCount === undefined || isNonNegativeInt(v.readingMermaidCount)) &&
        (v.readingLinkCount === undefined || isNonNegativeInt(v.readingLinkCount)) &&
        (v.readingImageCount === undefined || isNonNegativeInt(v.readingImageCount)) &&
        (v.readingWikilinkCount === undefined || isNonNegativeInt(v.readingWikilinkCount)) &&
        (v.imageStates === undefined || isImageStateCounts(v.imageStates)) &&
        (v.imageEntries === undefined ||
          (Array.isArray(v.imageEntries) && v.imageEntries.every(isImageEntryProbe))) &&
        (v.imageProbe === undefined ||
          (Array.isArray(v.imageProbe) && v.imageProbe.every(isImageSlotProbe))) &&
        (v.find === undefined || isFindSessionProbe(v.find)) &&
        (v.settings === undefined || isSettingsPayload(v.settings)) &&
        (v.lineGutter === undefined || isLineGutterProbe(v.lineGutter)) &&
        (v.paint === undefined || isPaintProbe(v.paint)) &&
        (v.sidebar === undefined || isSidebarProbe(v.sidebar)) &&
        (v.outline === undefined || isOutlineProbe(v.outline)) &&
        (v.backlinks === undefined || isBacklinksProbe(v.backlinks)) &&
        (v.outlinks === undefined || isOutlinksProbe(v.outlinks)) &&
        (v.fmPopoverOpen === undefined || typeof v.fmPopoverOpen === 'boolean') &&
          (v.hoverPreview === undefined || (isObject(v.hoverPreview) &&
          typeof v.hoverPreview.open === 'boolean' &&
          (v.hoverPreview.state === 'loading' || v.hoverPreview.state === 'content' || v.hoverPreview.state === 'error') &&
          isString(v.hoverPreview.note) &&
          isNonNegativeInt(v.hoverPreview.blocks) &&
          (v.hoverPreview.scope === 'full' || v.hoverPreview.scope === 'heading' ||
            v.hoverPreview.scope === 'block' || v.hoverPreview.scope === 'pdf' ||
            v.hoverPreview.scope === '') &&
          (v.hoverPreview.fm === undefined || v.hoverPreview.fm === 'none' ||
            v.hoverPreview.fm === 'collapsed' || v.hoverPreview.fm === 'expanded') &&
          (v.hoverPreview.imageSrcs === undefined ||
            (Array.isArray(v.hoverPreview.imageSrcs) && v.hoverPreview.imageSrcs.every(isString))) &&
          (v.hoverPreview.pdf === undefined || (isObject(v.hoverPreview.pdf) &&
            (v.hoverPreview.pdf.phase === 'idle' || v.hoverPreview.pdf.phase === 'loading' ||
              v.hoverPreview.pdf.phase === 'content' || v.hoverPreview.pdf.phase === 'error') &&
            isNonNegativeInt(v.hoverPreview.pdf.page) &&
            isNonNegativeInt(v.hoverPreview.pdf.totalPages) &&
            isNonNegativeInt(v.hoverPreview.pdf.canvasWidth) &&
            isNonNegativeInt(v.hoverPreview.pdf.canvasHeight) &&
            (v.hoverPreview.pdf.errorReason === 'corrupt' || v.hoverPreview.pdf.errorReason === 'encrypted' ||
              v.hoverPreview.pdf.errorReason === 'page-range' || v.hoverPreview.pdf.errorReason === 'resource' ||
              v.hoverPreview.pdf.errorReason === 'load-failed' || v.hoverPreview.pdf.errorReason === '') &&
            isNonNegativeInt(v.hoverPreview.pdf.requestedPage) &&
            typeof v.hoverPreview.pdf.nonWhiteRatio === 'number' &&
            Number.isFinite(v.hoverPreview.pdf.nonWhiteRatio) &&
            v.hoverPreview.pdf.nonWhiteRatio >= -1 &&
            // #339 缩放/文本层/链接层观测（旧 webview 缺省；乘子为正有限数）
            (v.hoverPreview.pdf.zoom === undefined ||
              (typeof v.hoverPreview.pdf.zoom === 'number' &&
                Number.isFinite(v.hoverPreview.pdf.zoom) && v.hoverPreview.pdf.zoom > 0)) &&
            (v.hoverPreview.pdf.textLayerPages === undefined ||
              isNonNegativeInt(v.hoverPreview.pdf.textLayerPages)) &&
            (v.hoverPreview.pdf.linkAnnotations === undefined ||
              isNonNegativeInt(v.hoverPreview.pdf.linkAnnotations))) &&
          (v.hoverPreview.text === undefined || v.hoverPreview.text === null ||
            (isObject(v.hoverPreview.text) &&
              isNonNegativeInt(v.hoverPreview.text.renderedLines) &&
              isNonNegativeInt(v.hoverPreview.text.totalLines) &&
              isNonNegativeInt(v.hoverPreview.text.coloredSpans) &&
              isString(v.hoverPreview.text.firstSpanColor)))))) &&
        (v.targetTip === undefined || (isObject(v.targetTip) &&
          typeof v.targetTip.open === 'boolean' &&
          isString(v.targetTip.text))) &&
        (v.readingEmbed === undefined ||
          (Array.isArray(v.readingEmbed) && v.readingEmbed.every((e: unknown) =>
            isObject(e) &&
            isString(e.inner) &&
            (e.state === 'loading' || e.state === 'content' || e.state === 'error') &&
            isString(e.note) &&
            isNonNegativeInt(e.blocks) &&
            (e.scope === 'full' || e.scope === 'heading' || e.scope === 'block' || e.scope === '') &&
            (e.fm === 'none' || e.fm === 'collapsed' || e.fm === 'expanded') &&
            isNonNegativeInt(e.maxHeightPx) &&
            // 修 2（review 第二轮）：#223 host 字段入校验器（与联合类型
            // 同步——缺省 / reading 块挂载 / live widget 挂载）
            (e.host === undefined || e.host === 'reading' || e.host === 'live') &&
            (e.rootHost === undefined || e.rootHost === 'reading' || e.rootHost === 'live' || e.rootHost === 'hover' || e.rootHost === 'addon') &&
            (e.readOnly === undefined || typeof e.readOnly === 'boolean') &&
            (e.textLen === undefined || isNonNegativeInt(e.textLen)) &&
            // #344（P3-12 收口）text 视图绘制层观测（旧 webview 缺省；null
            // = markdown 装载/未装载）
            (e.textPaint === undefined || e.textPaint === null || (isObject(e.textPaint) &&
              isNonNegativeInt(e.textPaint.coloredSpans) &&
              isString(e.textPaint.firstSpanColor))) &&
            // #338（P3-06）嵌入卡 PDF 观测（旧 webview 缺省；null = 非 pdf 卡）
            (e.pdf === undefined || e.pdf === null || (isObject(e.pdf) &&
              (e.pdf.phase === 'idle' || e.pdf.phase === 'loading' || e.pdf.phase === 'content' || e.pdf.phase === 'error') &&
              isNonNegativeInt(e.pdf.page) &&
              isNonNegativeInt(e.pdf.totalPages) &&
              (e.pdf.errorReason === 'corrupt' || e.pdf.errorReason === 'encrypted' ||
                e.pdf.errorReason === 'page-range' || e.pdf.errorReason === 'resource' ||
                e.pdf.errorReason === 'load-failed' || e.pdf.errorReason === '') &&
              isNonNegativeInt(e.pdf.mountedPages) &&
              isNonNegativeInt(e.pdf.canvasBytes) &&
              typeof e.pdf.nonWhiteRatio === 'number' &&
              Number.isFinite(e.pdf.nonWhiteRatio) &&
              e.pdf.nonWhiteRatio >= -1 &&
              // #339 缩放/文本层/链接层观测（旧 webview 缺省；乘子为正有限数）
              (e.pdf.zoom === undefined ||
                (typeof e.pdf.zoom === 'number' &&
                  Number.isFinite(e.pdf.zoom) && e.pdf.zoom > 0)) &&
              (e.pdf.textLayerPages === undefined || isNonNegativeInt(e.pdf.textLayerPages)) &&
              (e.pdf.linkAnnotations === undefined || isNonNegativeInt(e.pdf.linkAnnotations))))))) &&
        (v.typography === undefined || isTypographyProbe(v.typography)) &&
        // #351 T02 附加组件装载器观测（旧 webview 缺省；守卫单一事实源
        // 在 shared/addonPage 的 isAddonLoaderStats）
        (v.addonPage === undefined || isAddonLoaderStats(v.addonPage))
      )
    case 'reading.perf.report':
      return (
        isNonNegativeInt(v.scrollRounds) &&
        isNonNegativeInt(v.totalBlocks) &&
        isReadingPerfSnapshot(v.baseline) &&
        isReadingPerfSnapshot(v.afterScroll) &&
        isNonNegativeInt(v.parseCount) &&
        isNonNegativeInt(v.maxMountedBlocks) &&
        typeof v.ok === 'boolean'
      )
    case 'linkIcon.web.resolve':
      // 网络站点图标请求：只接受非空 origin/URL 文本与正整数 reqId，会话
      // 守卫字段与其余只读请求同款（sessionId/docUri）；可选 theme 仅限
      // 'light' | 'dark'；host 侧仍复核 checkWebLinkUrl 并只取 origin。
      return (
        isString(v.sessionId) &&
        isString(v.docUri) &&
        isPositiveInt(v.reqId) &&
        typeof v.url === 'string' &&
        v.url.length > 0 &&
        v.url.length <= 4096 &&
        (v.theme === undefined || v.theme === 'light' || v.theme === 'dark')
      )
    case 'linkIcon.local.resolve':
      // 本地无后缀目标 stat：href 非空字符串；wikilink/sourceDocUri 可选；
      // sourceDocUri 须为已授权来源（documentSession 来源集合校验）。
      return (
        isString(v.sessionId) &&
        isString(v.docUri) &&
        isPositiveInt(v.reqId) &&
        typeof v.href === 'string' &&
        v.href.length > 0 &&
        v.href.length <= 8192 &&
        (v.wikilink === undefined || typeof v.wikilink === 'boolean') &&
        (v.sourceDocUri === undefined || (typeof v.sourceDocUri === 'string' && v.sourceDocUri.length > 0))
      )
    case 'link.activate':
      // #220 sourceDocUri（悬停浮层内链接的来源文档）：可选非空字符串
      return (
        isString(v.sessionId) &&
        isString(v.docUri) &&
        isString(v.href) &&
        isNonNegativeInt(v.srcStart) &&
        isNonNegativeInt(v.srcEnd) &&
        (v.sourceDocUri === undefined || (typeof v.sourceDocUri === 'string' && v.sourceDocUri.length > 0))
      )
    case 'wikilink.activate':
      // #220 sourceDocUri 语义与 link.activate 同
      return (
        isString(v.sessionId) &&
        isString(v.docUri) &&
        isString(v.target) &&
        isNonNegativeInt(v.srcStart) &&
        isNonNegativeInt(v.srcEnd) &&
        (v.sourceDocUri === undefined || (typeof v.sourceDocUri === 'string' && v.sourceDocUri.length > 0))
      )
    case 'codeblock.copy':
      return (
        isString(v.sessionId) &&
        isString(v.docUri) &&
        isString(v.text)
      )
    case 'table.export':
      return isString(v.sessionId) && isString(v.docUri) &&
        (v.sourcePortId === undefined || (typeof v.sourcePortId === 'string' && v.sourcePortId.length > 0)) &&
        (v.format === 'csv' || v.format === 'tsv' || v.format === 'md') &&
        typeof v.content === 'string' && v.content.length > 0
    case 'diagram.export':
      return (
        isString(v.sessionId) &&
        isString(v.docUri) &&
        isPositiveInt(v.reqId) &&
        (v.format === 'svg' || v.format === 'png') &&
        isString(v.fileName) &&
        isString(v.content)
      )
    case 'image.export':
      // #212 图片导出：会话守卫字段对齐 image.request；src 非空、fileName
      // 限长（与粘贴 fileNameHint 同限；非法整体丢弃）。P2-11 sourceDocUri
      // （嵌入内部 Live 弹窗导出的 B 来源）可选非空字符串
      return (
        isString(v.sessionId) &&
        isString(v.docUri) &&
        isPositiveInt(v.reqId) &&
        typeof v.src === 'string' &&
        v.src.length > 0 &&
        typeof v.fileName === 'string' &&
        v.fileName.length > 0 &&
        v.fileName.length <= IMAGE_PASTE_LIMITS.fileNameHintMaxChars &&
        (v.workspaceFileId === undefined || (typeof v.workspaceFileId === 'string' && v.workspaceFileId.length > 0 &&
          v.sourceDocUri === undefined)) &&
        (v.sourceDocUri === undefined || (typeof v.sourceDocUri === 'string' && v.sourceDocUri.length > 0))
      )
    case 'image.request':
      // #220 sourceDocUri（悬停浮层内图片的来源文档）：可选非空字符串
      return (
        isString(v.sessionId) &&
        isString(v.docUri) &&
        isPositiveInt(v.reqId) &&
        isString(v.src) &&
        (v.access === undefined || v.access === 'check' || v.access === 'request') &&
        (v.occurrence === undefined || (isString(v.occurrence) && !!v.occurrence && !!v.sourceDocUri)) &&
        (v.sourceDocUri === undefined || (typeof v.sourceDocUri === 'string' && v.sourceDocUri.length > 0))
      )
    case 'htmlResource.request':
      // #570（T05）HTML/CSS 资源解析：字段形态与 image.request 同款（url
      // 非空；sourceDocUri 可选非空字符串）
      return (
        isString(v.sessionId) &&
        isString(v.docUri) &&
        isPositiveInt(v.reqId) &&
        typeof v.url === 'string' &&
        v.url.length > 0 &&
        (v.sourceDocUri === undefined || (typeof v.sourceDocUri === 'string' && v.sourceDocUri.length > 0))
      )
    case 'image.verify':
      // #201 周期核验：条目形态（state 枚举 + 可选 reason 码）
      return (
        isString(v.sessionId) &&
        isString(v.docUri) &&
        Array.isArray(v.items) &&
        v.items.every(
          (item: unknown) =>
            isObject(item) &&
            isString(item.src) &&
            (item.state === 'loaded' || item.state === 'loading' || item.state === 'error') &&
            (item.reason === undefined || isString(item.reason)),
        )
      )
    case 'image.paste':
      // #161 图片粘贴：mime 白名单形态（image/*）、严格 base64 + 上限、
      // fileNameHint 可选限长（非法整体丢弃，不部分读取）
      return (
        isString(v.sessionId) &&
        isString(v.docUri) &&
        isPositiveInt(v.reqId) &&
        typeof v.mime === 'string' &&
        v.mime.startsWith('image/') &&
        v.mime.length > 'image/'.length &&
        typeof v.dataBase64 === 'string' &&
        v.dataBase64.length > 0 &&
        v.dataBase64.length <= IMAGE_PASTE_LIMITS.dataBase64MaxChars &&
        BASE64_STRICT.test(v.dataBase64) &&
        (v.fileNameHint === undefined ||
          (typeof v.fileNameHint === 'string' &&
            v.fileNameHint.length <= IMAGE_PASTE_LIMITS.fileNameHintMaxChars))
      )
    case 'refresh.request':
      // #208 手动刷新请求：会话守卫字段 + 正整数 reqId（与 image.request 同惯例）
      return (
        isString(v.sessionId) &&
        isString(v.docUri) &&
        isPositiveInt(v.reqId)
      )
    case 'hover.request':
      // #218 悬停预览请求：会话守卫字段 + reqId 配对 + 非空实例标识 +
      // 非负源区间（P3-5：sourceStart 不得大于 sourceEnd——两字段同时
      // 存在，倒置即整体拒绝） + 目标原文（字符串即可，形态合法性由宿主
      // 解析判定）；
      // #219 普通链接形态的 linkHref（可选字符串，存在即走普通链接解析）；
      // #221 面板直接目标 directTarget（可选对象：fsPath 字符串可为空串
      // ——断链条目；anchor 可选字符串，^ 前缀 = 块锚点）
      return (
        isString(v.sessionId) &&
        isString(v.docUri) &&
        isPositiveInt(v.reqId) &&
        typeof v.instanceId === 'string' &&
        v.instanceId.length > 0 &&
        isNonNegativeInt(v.sourceStart) &&
        isNonNegativeInt(v.sourceEnd) &&
        (v.sourceStart as number) <= (v.sourceEnd as number) &&
        isString(v.target) &&
        (v.occurrenceId === undefined || (typeof v.occurrenceId === 'string' && v.occurrenceId.length > 0)) &&
        (v.source === undefined || (isObject(v.source) &&
          typeof v.source.parentInstanceId === 'string' && v.source.parentInstanceId.length > 0 &&
          typeof v.source.sourceDocUri === 'string' && v.source.sourceDocUri.length > 0)) &&
        (v.retainSource === undefined || typeof v.retainSource === 'boolean') &&
        (v.linkHref === undefined || isString(v.linkHref)) &&
        (v.directTarget === undefined ||
          (isObject(v.directTarget) &&
            isString(v.directTarget.fsPath) &&
            (v.directTarget.anchor === undefined || isString(v.directTarget.anchor)))) &&
        (v.anchorOptional === undefined || typeof v.anchorOptional === 'boolean') &&
        (v.workspaceFileId === undefined ||
          (typeof v.workspaceFileId === 'string' && v.workspaceFileId.length > 0 &&
            v.directTarget === undefined && v.linkHref === undefined &&
            v.source === undefined && v.addonSource === undefined)) &&
        (v.addonSource === undefined ||
          (isObject(v.addonSource) &&
            typeof v.addonSource.instanceId === 'string' && v.addonSource.instanceId.length > 0 &&
            typeof v.addonSource.sourceFsPath === 'string'))
      )
    case 'hover.watch':
    case 'hover.unwatch':
      // #224 目标订阅：会话守卫字段 + 非空目标路径与实例标识（身份字段，
      // 空串即语义缺失——整体拒绝）
      return (
        isString(v.sessionId) &&
        isString(v.docUri) &&
        typeof v.fsPath === 'string' &&
        v.fsPath.length > 0 &&
        typeof v.instanceId === 'string' &&
        v.instanceId.length > 0 &&
        (v.sourceLeaseId === undefined || (typeof v.sourceLeaseId === 'string' && v.sourceLeaseId.length > 0))
      )
    case 'hover.source.release':
      return isString(v.sessionId) && isString(v.docUri) &&
        typeof v.sourceLeaseId === 'string' && v.sourceLeaseId.length > 0
    case 'hover.tokens.request':
      // #340 文本着色请求：会话守卫 + reqId/instanceId 配对 + 已送达目标
      // 身份（fsPath 守卫在宿主读取端口按来源集合复核）+ 请求方装载版本
      // 与 1-based 闭区间窗口（begin<=end）
      return isString(v.sessionId) &&
        isString(v.docUri) &&
        isPositiveInt(v.reqId) &&
        typeof v.instanceId === 'string' && v.instanceId.length > 0 &&
        typeof v.fsPath === 'string' && v.fsPath.length > 0 &&
        isNonNegativeInt(v.version) &&
        typeof v.beginLine === 'number' && isPositiveInt(v.beginLine) &&
        typeof v.endLine === 'number' && isPositiveInt(v.endLine) &&
        v.beginLine <= v.endLine
    case 'hover.target.resolve':
      // #299 目标提示轻量解析：会话守卫 + reqId + 三形态目标载荷
      //（target/linkHref/directTarget 与 hover.request 同口径）
      return (
        isString(v.sessionId) &&
        isString(v.docUri) &&
        isNonNegativeInt(v.reqId) &&
        (v.target === undefined || isString(v.target)) &&
        (v.linkHref === undefined || isString(v.linkHref)) &&
        (v.directTarget === undefined ||
          (typeof v.directTarget === 'object' && v.directTarget !== null &&
            typeof (v.directTarget as { fsPath?: unknown }).fsPath === 'string' &&
            ((v.directTarget as { anchor?: unknown }).anchor === undefined ||
              typeof (v.directTarget as { anchor?: unknown }).anchor === 'string')))
      )
    case 'hover.cancel':
      // #342 悬停请求取消：会话守卫 + instanceId/reqId 配对（与被取消的
      // hover.request 同对——宿主据此定位在途消费者中止外链抓取）
      return (
        isString(v.sessionId) &&
        isString(v.docUri) &&
        typeof v.instanceId === 'string' &&
        v.instanceId.length > 0 &&
        isPositiveInt(v.reqId)
      )
    case 'perf.report':
      return (
        isNonNegativeInt(v.typingRounds) &&
        isNonNegativeInt(v.scrollRounds) &&
        isNonNegativeInt(v.docLines) &&
        isPositiveInt(v.firstInputSettledEpochMs) &&
        isPerfSnapshot(v.baseline) &&
        isPerfSnapshot(v.afterTyping) &&
        isPerfSnapshot(v.afterScroll) &&
        isObject(v.inputDelayMs) &&
        Array.isArray(v.inputDelayMs.samples) &&
        v.inputDelayMs.samples.every((s) => typeof s === 'number' && s >= 0) &&
        typeof v.inputDelayMs.avgMs === 'number' &&
        typeof v.inputDelayMs.maxMs === 'number' &&
        (v.longTasks === null ||
          (isObject(v.longTasks) &&
            isNonNegativeInt(v.longTasks.count) &&
            typeof v.longTasks.maxMs === 'number' &&
            typeof v.longTasks.totalMs === 'number')) &&
        isObject(v.headingStats) &&
        isNonNegativeInt(v.headingStats.totalUpdates) &&
        isNonNegativeInt(v.headingStats.lastUpdateScannedLines) &&
        isNonNegativeInt(v.headingStats.fullBuildLines)
      )
    case 'snippets.get':
      return true
    case 'snippets.loadResult':
      return isString(v.name) && isNonNegativeInt(v.version) && typeof v.ok === 'boolean'
    case 'snippets.chooseDirectory':
      return true
    case 'snippets.setDirectory':
      return v.directory === null || (typeof v.directory === 'string' && v.directory.length > 0)
    case 'snippets.setEnabled':
      return typeof v.name === 'string' && v.name.length > 0 && typeof v.enabled === 'boolean'
    case 'snippets.setPaused':
      return typeof v.paused === 'boolean'
    case 'snippets.refresh':
      return true
    case 'snippets.openDirectory':
      return true
    case 'styleRef.export':
      return true
    case 'styleRef.get':
      return v.includeEn === undefined || typeof v.includeEn === 'boolean'
    case 'about.get':
    case 'about.copySkillPrompt':
      return true
    case 'backlinks.get':
      return isString(v.sessionId) && isString(v.docUri)
    case 'wikilink.query':
      // #376 T01 双链联想查询：会话身份 + 请求配对与代次 + 查询文本；
      // #377 T02 起可选 offset（分页起点，缺省 0 = 首屏）
      return isString(v.sessionId) && isString(v.docUri) &&
        isNonNegativeInt(v.reqId) && isNonNegativeInt(v.generation) && isString(v.query) &&
        (v.offset === undefined || isNonNegativeInt(v.offset))
    case 'wikilink.heading.query':
      // #379 T04 标题查询：会话身份 + 请求配对与代次 + 标题前缀 + 文件目标
      // 原文（宿主解析——不按部分文件名猜目标）
      return isString(v.sessionId) && isString(v.docUri) &&
        isNonNegativeInt(v.reqId) && isNonNegativeInt(v.generation) &&
        isString(v.query) && isString(v.target)
    case 'wikilink.block.query':
      // #380 T05 块查询：会话身份 + 请求配对与代次 + 块前缀（片段/id 搜索）
      // + 文件目标原文（宿主解析——不按部分文件名猜目标）
      return isString(v.sessionId) && isString(v.docUri) &&
        isNonNegativeInt(v.reqId) && isNonNegativeInt(v.generation) &&
        isString(v.query) && isString(v.target)
    case 'wikilink.block.accept':
      // #380 T05 无 ID 块接受：块首行 + 版本基准（目标写入守卫核对键）
      return isString(v.sessionId) && isString(v.docUri) &&
        isNonNegativeInt(v.reqId) && isNonNegativeInt(v.generation) &&
        isString(v.target) &&
        typeof v.line === 'number' && Number.isInteger(v.line) && v.line >= 1 &&
        isNonNegativeInt(v.targetVersion)
    case 'wikilink.block.linked':
      // #380 T05 块链接落地确认：reqId 与 accept 配对
      return isString(v.sessionId) && isString(v.docUri) && isNonNegativeInt(v.reqId)
    case 'wikilink.block.cancel':
      // #380 T05 块接受放弃：reqId 与 accept 配对
      return isString(v.sessionId) && isString(v.docUri) && isNonNegativeInt(v.reqId)
    case 'backlink.activate':
      return isString(v.sessionId) && isString(v.docUri) &&
        isString(v.sourceUri) && isNonNegativeInt(v.offset)
    case 'outlinks.get':
      return isString(v.sessionId) && isString(v.docUri)
    case 'outlink.activate':
      return isString(v.sessionId) && isString(v.docUri) &&
        isString(v.targetUri) && isString(v.anchor)
    case 'index.get':
    case 'index.resetPatterns':
    case 'index.cleanup':
    case 'index.rebuild':
    case 'index.cancel':
    case 'wordSegment.get':
    case 'wordSegment.download':
    case 'wordSegment.delete':
    case 'wordSegment.openDirectory':
    case 'defaultEditor.get':
    case 'defaultEditor.fix':
    case 'addons.get':
    case 'addons.settingsGet':
    case 'addons.settingsClose':
    case 'addons.openSearch':
    case 'addons.openExtensionsView':
    case 'addons.closeAddonPage':
    case 'addons.openLogs':
    case 'addons.themesGet':
    case 'addonPage.ready':
      return true
    case 'addonCallouts.locate':
      return isCalloutId(v.id)
    case 'addonCallouts.select':
      return isCalloutId(v.id) && typeof v.addonId === 'string' && v.addonId.length > 0
    case 'addons.openExtension':
      return isString(v.extensionId)
    case 'addons.retry':
      // #354 T05 故障手动重试（组件 ID）
      return isString(v.addonId)
    case 'addons.setEnabled':
      // #351 T02 功能开关：组件 ID + 布尔；#353 T04 可选作用范围层
      return (
        isString(v.addonId) &&
        typeof v.enabled === 'boolean' &&
        (v.scope === undefined || v.scope === 'user' || v.scope === 'workspace')
      )
    case 'addons.clearEnabledOverride':
      // #353 T04 清除功能开关的工作区覆盖
      return isString(v.addonId)
    case 'addons.openAddonPage':
    case 'addons.settingsOpen':
      return isString(v.addonId)
    case 'addons.settingsUpdate':
      // #353 T04 按批写入（载荷键值形态由宿主按定义校验，协议只守卫框架）
      return (
        isString(v.addonId) &&
        (v.scope === 'user' || v.scope === 'workspace') &&
        isObject(v.values)
      )
    case 'addons.settingsClearOverride':
      // #353 T04 清除某设置键的工作区覆盖
      return isString(v.addonId) && isString(v.key)
    case 'addonSettings.resources':
      return isString(v.addonId) && isPositiveInt(v.generation) && isSettingsResourceCommand(v)
    case 'addonSettings.tool':
      return isString(v.addonId) && isPositiveInt(v.generation) && isPositiveInt(v.request) && isToolCommand(v.command)
    case 'addonSettings.navigate':
      return isString(v.addonId) && isPositiveInt(v.generation) && isAddonSettingsLocateTarget(v.target) &&
        (v.toast === undefined || isAddonSettingsToast(v.toast))
    case 'addonPage.outbound':
      // #351 T02 出站消息内层守卫（单一事实源在 shared/addonPage）
      return isAddonPageOutbound(v.outbound)
    case 'addonCommands.report':
      // #359 T10 组件命令表全量对账：形态守卫（命令 id 唯一性由 webview
      // 注册表保证——同 localId 拒绝重复注册）；#450 defaults 条数封顶
      // （与 SDK 注册、宿主复验三面同拒——异常大载荷不进协议）
      return (
        isString(v.addonId) &&
        isNonNegativeInt(v.generation) &&
        Array.isArray(v.commands) &&
        v.commands.every((entry) =>
          isObject(entry) &&
          isString(entry.commandId) && isString(entry.addonId) && isString(entry.localId) &&
          isString(entry.title) &&
          (entry.mode === 'live' || entry.mode === 'reading' || entry.mode === 'both') &&
          typeof entry.writes === 'boolean' &&
          Array.isArray(entry.defaults) && entry.defaults.every(isString) &&
          entry.defaults.length <= ADDON_DEFAULT_BINDINGS_MAX)
      )
    case 'addons.commandCatalogGet':
      return true
    case 'rendererSource.bind':
    case 'rendererSource.access':
    case 'rendererSource.watch':
    case 'rendererSource.unwatch':
    case 'rendererSource.execute':
    case 'rendererSource.cancel':
    case 'rendererSource.release':
      return isRendererRequest(v)
    case 'addons.diagramPreview':
      return typeof v.requestId === 'string' && v.requestId.length <= 128 && typeof v.themeRef === 'string' && v.themeRef.length <= 256
    case 'addonRenderers.previewResult':
      return typeof v.requestId === 'string' && v.requestId.length <= 128 &&
        (v.svg === undefined || (typeof v.svg === 'string' && v.svg.length <= 524288))
    case 'addonRenderers.registered':
      // #358 T09 渲染候选上报内层守卫（单一事实源在 shared/addonRenderers）
      return isAddonRenderersRegisteredPayload(v.payload)
    case 'addon.behaviors.report':
      // T08（#357）行为注册表全量对账（形态守卫在 shared/addonBehaviors；
      // 完整键唯一性由 webview 注册表保证——同 localId 拒绝重复注册）
      return (
        typeof v.addonId === 'string' &&
        v.addonId.length > 0 &&
        isNonNegativeInt(v.generation) &&
        Array.isArray(v.behaviors) &&
        v.behaviors.every((entry) => isAddonBehaviorInfo(entry))
      )
    case 'addon.suggestions.report':
      return typeof v.addonId === 'string' && /^[a-zA-Z0-9_.-]+$/.test(v.addonId) &&
        Number.isSafeInteger(v.generation) && isSuggestionCatalog(v.entries, v.addonId)
    case 'addons.suggestionsUpdate':
      return isSuggestionChange(v.change) &&
        (v.orderRequestId === undefined || (v.change.type === 'order' && isString(v.orderRequestId)))
    case 'addons.suggestionsGet':
    case 'addons.behaviorsGet':
      return true
    case 'addons.behaviorsSetDisabled':
      // T08（#357）逐项开关写入（批量只动提及键）
      return (
        Array.isArray(v.keys) &&
        v.keys.every(isString) &&
        typeof v.disabled === 'boolean'
      )
    case 'addons.behaviorsSetOrder':
      // T08（#357）调序写入（当前可见行为完整键新序）
      return Array.isArray(v.order) && v.order.every(isString) &&
        (v.orderRequestId === undefined || isString(v.orderRequestId))
    case 'addons.behaviorsViewGet':
      // #474 行为管理视图状态拉取（无载荷）
      return true
    case 'addons.behaviorsViewSet':
      // #474 行为管理视图状态写入（页码 + 查询树；树形态由 shared 守卫把关）
      return isBehaviorViewPayload(v.view)
    case 'wordSegment.loadResult':
      return typeof v.ok === 'boolean' &&
        (v.detail === undefined || isString(v.detail))
    case 'index.setPatterns':
      return Array.isArray(v.patterns) && v.patterns.every(isString)
    default:
      return false
  }
}

function isWorkspaceFileTab(v: unknown): v is WorkspaceFileTab {
  return isObject(v) && isString(v.id) && isString(v.name) &&
    (v.git === undefined || WORKSPACE_GIT_STATES.some(state => state === v.git)) &&
    (v.detail === undefined || isString(v.detail)) && (v.current === undefined || typeof v.current === 'boolean') &&
    (v.isPreview === undefined || typeof v.isPreview === 'boolean') &&
    (v.previewKind === undefined || (isRefContentKind(v.previewKind) && v.previewKind !== 'web'))
}

/** webview 侧校验宿主消息 */
export function isHostToWebview(v: unknown): v is HostToWebview {
  if (!isObject(v)) {
    return false
  }
  switch (v.kind) {
    case 'panel.hibernate.probe':
    case 'panel.hibernate.commit':
    case 'panel.hibernate.cancel':
      return isPositiveInt(v.probeId)
    case '_test.skeleton.release':
      // #292 骨架测试钩子：无字段的触发型消息
      return true
    case 'workspaceFiles.layout':
      return isWorkspaceFilesLayout(v.layout)
    case 'workspaceFiles.commitPreview':
      return isCommitPreviewReply(v)
    case 'workspaceFiles.snapshot':
      return typeof v.open === 'boolean' && typeof v.loading === 'boolean' && typeof v.canCreate === 'boolean' &&
        (v.scm === undefined || isScmSnapshot(v.scm)) &&
        (v.folded === undefined || (isObject(v.folded) && typeof v.folded.opened === 'boolean' && typeof v.folded.workspace === 'boolean')) &&
        (v.revealCurrent === undefined || typeof v.revealCurrent === 'boolean') &&
        Array.isArray(v.tabs) && v.tabs.every(isWorkspaceFileTab) && Array.isArray(v.entries) &&
        v.entries.every((row: unknown) => isObject(row) &&
          (row.kind === 'root' || row.kind === 'folder' || row.kind === 'file') &&
          isNonNegativeInt(row.level) && Array.isArray(row.actions) && row.actions.every(isWorkspaceFileAction) &&
          (row.expanded === undefined || typeof row.expanded === 'boolean') &&
          (row.move === undefined || (isObject(row.move) && isString(row.move.scope) && isString(row.move.directory))) &&
          (row.unreadable === undefined || typeof row.unreadable === 'boolean') && isWorkspaceFileTab(row))
    case 'workspaceFiles.test.contextMenu':
      return typeof v.id === 'string' && v.id.length > 0
    case 'workspaceFiles.test.scm':
      return isString(v.repo) && (v.action === 'stage' || v.action === 'unstage' || v.action === 'draft' ||
        v.action === 'commit' || v.action === 'publish' || v.action === 'pull' ||
        v.action === 'pickRepo' || v.action === 'pickBranch' || v.action === 'preview' || v.action === 'details' ||
        (v.action === 'diff' && isString(v.name) && typeof v.beside === 'boolean'))
    case 'region.test.focus':
      return v.control === 'scrollbar' || v.control === 'treeAction' || v.control === 'readingScrollbar' ||
        v.control === 'imagePopup'
    case 'workspaceFiles.test.tab':
      return typeof v.id === 'string' && v.id.length > 0 && (v.action === 'activate' || v.action === 'close')
    case 'addonDocNav.result':
      // #543 T03 导航回执：结果形状守卫（shared/addonNavApi 单一事实源）
      return isPositiveInt(v.reqId) &&
        typeof v.addonId === 'string' && v.addonId.length > 0 &&
        isNonNegativeInt(v.generation) &&
        isAddonDocNavResult(v.result)
    case 'diagram.export.result':
      return isPositiveInt(v.reqId) && typeof v.ok === 'boolean' &&
        (v.reason === undefined || v.reason === 'cancelled' || v.reason === 'invalid' || v.reason === 'writeFailed')
    case 'image.export.result':
      // #212 图片导出结果：reason 枚举（not-found=目标图不可寻址；
      // read-failed=读字节失败——均为 diagram 导出没有的图片侧场景）
      return isPositiveInt(v.reqId) && typeof v.ok === 'boolean' &&
        (v.reason === undefined || v.reason === 'cancelled' || v.reason === 'invalid' ||
          v.reason === 'not-found' || v.reason === 'read-failed' || v.reason === 'writeFailed')
    case 'keybindings.snapshot':
    case 'keybindings.changed':
      return isObject(v.overrides) && Object.values(v.overrides).every((value) =>
        Array.isArray(value) && value.every(isString)) &&
        (v.requestId === undefined || isPositiveInt(v.requestId)) &&
        (v.ok === undefined || typeof v.ok === 'boolean') &&
        (v.reason === undefined || v.reason === 'invalid' || v.reason === 'conflict' || v.reason === 'storage') &&
        (v.conflicts === undefined || (Array.isArray(v.conflicts) && v.conflicts.every(isString)))
    case 'init':
      return (
        isString(v.sessionId) &&
        isString(v.docUri) &&
        // #577 可选 fsPath（宿主权威的当前文档身份；缺省向后兼容）
        (v.fsPath === undefined || isString(v.fsPath)) &&
        (v.viewMode === undefined || v.viewMode === 'live' || v.viewMode === 'reading') &&
        isNonNegativeInt(v.version) &&
        isString(v.text)
      )
    case 'edit.ack':
      if (!isPositiveInt(v.seq) || !isNonNegativeInt(v.version)) {
        return false
      }
      if (v.ok === true) {
        return true
      }
      if (v.ok === false) {
        return (
          (v.reason === 'conflict' || v.reason === 'error') &&
          (v.text === undefined || isString(v.text)) &&
          // T06（#355）可选业务拒绝标记（仅 history-boundary）
          (v.originRejection === undefined || v.originRejection === 'history-boundary')
        )
      }
      return false
    case 'doc.changed':
      return (
        isNonNegativeInt(v.version) &&
        isSerChangeArray(v.changes) &&
        v.origin === 'external' &&
        (v.reason === undefined || v.reason === 'undo' || v.reason === 'redo') &&
        (v.revealHistory === undefined || (v.revealHistory === true && v.reason !== undefined)) &&
        (v.paste === undefined || (isObject(v.paste) && isString(v.paste.sessionId) && isPasteStage(v.paste)))
      )
    case 'gitGutter.update':
      return typeof v.sessionId === 'string' && v.sessionId.length > 0 && isNonNegativeInt(v.documentVersion) &&
        isPositiveInt(v.generation) && isGitGutterResult(v.lines)
    case 'doc.resync':
      return isNonNegativeInt(v.version) && isString(v.text)
    case 'session.suspended':
      return (
        isNonNegativeInt(v.version) &&
        (v.reason === 'conflict' || v.reason === 'host-error')
      )
    case 'refEdit.bound':
      // P2-04：成功形态须携带完整端口身份（portId/B docUri/version/dirty）；
      // 失败限定原因码
      if (v.ok === true) {
        return (
          isPositiveInt(v.reqId) &&
          typeof v.portId === 'string' && v.portId.length > 0 &&
          typeof v.fsPath === 'string' && v.fsPath.length > 0 &&
          isString(v.docUri) &&
          isNonNegativeInt(v.version) &&
          typeof v.dirty === 'boolean'
        )
      }
      if (v.ok === false) {
        return (
          isPositiveInt(v.reqId) &&
          (v.reason === 'source' || v.reason === 'open-failed' || v.reason === 'not-markdown')
        )
      }
      return false
    case 'refEdit.push': {
      // 编辑与资源回包白名单：inner 事件须为 RefEditHostEvent 合法形态
      //（P2-11 起含 image.* / refresh.invalidated 定向回推；#381 T06 起含
      //  双链联回包与失效信号定向回推）
      if (
        !(typeof v.portId === 'string' && v.portId.length > 0) ||
        !(typeof v.fsPath === 'string' && v.fsPath.length > 0) ||
        !isObject(v.message)
      ) {
        return false
      }
      const inner = v.message as { kind?: unknown }
      switch (inner.kind) {
        case 'init':
        case 'edit.ack':
        case 'doc.changed':
        case 'doc.resync':
        case 'session.suspended':
          return isHostToWebview(inner)
        case 'image.result':
        case 'image.invalidate':
        case 'image.paste.result':
        case 'refresh.invalidated':
        case 'linkIcon.web.result':
        case 'linkIcon.local.result':
          return isHostToWebview(inner)
        case 'wikilink.query.result':
        case 'wikilink.heading.query.result':
        case 'wikilink.block.query.result':
        case 'wikilink.block.accept.result':
        case 'wikilink.invalidate':
          return isHostToWebview(inner)
        default:
          return false
      }
    }
    case 'refEdit.dirty':
      return typeof v.fsPath === 'string' && v.fsPath.length > 0 && typeof v.dirty === 'boolean'
    case 'refEdit.save.result':
      return (
        typeof v.portId === 'string' && v.portId.length > 0 &&
        typeof v.fsPath === 'string' && v.fsPath.length > 0 &&
        typeof v.ok === 'boolean'
      )
    case 'refEdit.close.state':
      // P2-05：B 最新权威状态（dirty/version/根内相对路径）
      return (
        isPositiveInt(v.reqId) &&
        typeof v.fsPath === 'string' && v.fsPath.length > 0 &&
        typeof v.dirty === 'boolean' &&
        isNonNegativeInt(v.version) &&
        isString(v.relPath)
      )
    case 'refEdit.close.result':
      // P2-05：关闭动作结果（closed / 失败保留现场 / stale 重新确认）
      return (
        isPositiveInt(v.reqId) &&
        typeof v.fsPath === 'string' && v.fsPath.length > 0 &&
        (v.outcome === 'closed' || v.outcome === 'save-failed' ||
          v.outcome === 'discard-failed' || v.outcome === 'stale')
      )
    case 'refEdit.conflictCompare.result':
      // P2-12：对比请求结果（ok = 对比页已打开并完成转交）
      return (
        typeof v.portId === 'string' && v.portId.length > 0 &&
        typeof v.fsPath === 'string' && v.fsPath.length > 0 &&
        typeof v.ok === 'boolean'
      )
    case 'embed.test.mode':
      // P2-04 测试钩子：inner + 目标模式 + 可选 occurrence 序号
      return (
        typeof v.inner === 'string' && v.inner.length > 0 &&
        (v.mode === 'reading' || v.mode === 'live') &&
        (v.occurrence === undefined || isNonNegativeInt(v.occurrence))
      )
    case 'embed.test.type':
      return (
        typeof v.inner === 'string' && v.inner.length > 0 &&
        isNonNegativeInt(v.pos) &&
        isString(v.text) &&
        (v.occurrence === undefined || isNonNegativeInt(v.occurrence))
      )
    case 'embed.test.save':
      return (
        typeof v.inner === 'string' && v.inner.length > 0 &&
        (v.occurrence === undefined || isNonNegativeInt(v.occurrence))
      )
    case 'embed.test.focus':
      return (
        typeof v.inner === 'string' && v.inner.length > 0 &&
        (v.pos === undefined || isNonNegativeInt(v.pos)) &&
        (v.to === undefined || isNonNegativeInt(v.to)) &&
        (v.occurrence === undefined || isNonNegativeInt(v.occurrence))
      )
    case 'embed.test.history':
      return (
        typeof v.inner === 'string' && v.inner.length > 0 &&
        (v.op === 'undo' || v.op === 'redo') &&
        (v.occurrence === undefined || isNonNegativeInt(v.occurrence))
      )
    case 'embed.test.domType':
      // #381 T06 测试钩子：嵌入实例的浏览器输入路径注入
      return (
        typeof v.inner === 'string' && v.inner.length > 0 &&
        isString(v.text) &&
        (v.occurrence === undefined || isNonNegativeInt(v.occurrence))
      )
    case 'embed.test.key':
      // #381 T06 测试钩子：嵌入实例的 keydown 派发（key 名透传）
      return (
        typeof v.inner === 'string' && v.inner.length > 0 &&
        typeof v.key === 'string' && v.key.length > 0 &&
        (v.occurrence === undefined || isNonNegativeInt(v.occurrence))
      )
    case 'embed.test.pasteImage':
      // P2-11 测试钩子：mime/dataBase64 形态与 image.paste 同限
      return (
        typeof v.inner === 'string' && v.inner.length > 0 &&
        typeof v.mime === 'string' &&
        v.mime.startsWith('image/') &&
        typeof v.dataBase64 === 'string' &&
        v.dataBase64.length > 0 &&
        v.dataBase64.length <= IMAGE_PASTE_LIMITS.dataBase64MaxChars &&
        (v.fileNameHint === undefined ||
          (typeof v.fileNameHint === 'string' &&
            v.fileNameHint.length <= IMAGE_PASTE_LIMITS.fileNameHintMaxChars)) &&
        (v.occurrence === undefined || isNonNegativeInt(v.occurrence))
      )
    case 'embed.test.portWrite':
      return (
        typeof v.portId === 'string' && v.portId.length > 0 &&
        typeof v.fsPath === 'string' && v.fsPath.length > 0 &&
        isPositiveInt(v.seq) &&
        isNonNegativeInt(v.baseVersion) &&
        isNonNegativeInt(v.offset) &&
        isNonNegativeInt(v.length) &&
        isString(v.text) &&
        (v.repeat === undefined || isPositiveInt(v.repeat))
      )
    case 'embed.test.close':
      // P2-05 测试钩子：inner + 意图三径 + 可选 occurrence 序号
      return (
        typeof v.inner === 'string' && v.inner.length > 0 &&
        (v.intent === 'close' || v.intent === 'escape' || v.intent === 'delete') &&
        (v.occurrence === undefined || isNonNegativeInt(v.occurrence))
      )
    case 'embed.test.dialogAction':
      return v.action === 'save' || v.action === 'discard' || v.action === 'cancel'
    case 'embed.test.deleteRef':
      return (
        typeof v.inner === 'string' && v.inner.length > 0 &&
        (v.occurrence === undefined || isNonNegativeInt(v.occurrence))
      )
    case 'embed.test.deleteChildRef':
      // #321 测试钩子：inner + 可选 occurrence 序号（deleteRef 同口径）
      return (
        typeof v.inner === 'string' && v.inner.length > 0 &&
        (v.occurrence === undefined || isNonNegativeInt(v.occurrence))
      )
    case 'embed.test.conflictAction':
      return (
        typeof v.inner === 'string' && v.inner.length > 0 &&
        (v.action === 'compare' || v.action === 'discard' ||
          v.action === 'cancel' || v.action === 'reopen') &&
        (v.occurrence === undefined || isNonNegativeInt(v.occurrence))
      )
    case 'view.state.request':
      return true
    case 'pdfExport.selection.request':
      return isPositiveInt(v.requestId)
    case 'sync.test.setSelection':
      return Array.isArray(v.ranges) && v.ranges.every((r: unknown) =>
        isObject(r) && isNonNegativeInt((r as { anchor: unknown }).anchor) && isNonNegativeInt((r as { head: unknown }).head))
    case 'diagnostics.test.set':
      return typeof v.enabled === 'boolean'
    case 'perf.probe':
      return isPositiveInt(v.typingRounds) && isPositiveInt(v.scrollRounds)
    case 'view.mode.set':
      return v.mode === 'live' || v.mode === 'reading' || v.mode === 'toggle'
    case 'view.locate':
      return isNonNegativeInt(v.offset) && (v.head === undefined || isNonNegativeInt(v.head)) &&
        (v.locateId === undefined || isPositiveInt(v.locateId))
    case 'callout.typeInput.result':
      // #656（T05）自定义类型输入回执：reqId 配对 + type 二值（规范化
      // 小写标识 / null=取消）
      return isPositiveInt(v.reqId) && isString(v.sessionId) &&
        (v.type === null || (isString(v.type) && (v.type as string).length > 0))
    case 'reading.perf':
      return isPositiveInt(v.scrollRounds)
    case 'reading.test.image':
      return (
        isNonNegativeInt(v.srcStart) &&
        isNonNegativeInt(v.initialHeightPx) &&
        isNonNegativeInt(v.finalHeightPx) &&
        isNonNegativeInt(v.delayMs)
      )
    case 'task.test.click':
      return (
        (v.view === 'live' || v.view === 'reading') &&
        isNonNegativeInt(v.index)
      )
    case 'codecard.test.copy':
      return isNonNegativeInt(v.index)
    case 'graphic.test.popup':
      return (
        (v.view === 'live' || v.view === 'reading') &&
        (v.visibleOnly === undefined || typeof v.visibleOnly === 'boolean') &&
        isNonNegativeInt(v.index) &&
        (v.action === undefined || v.action === 'export-svg' || v.action === 'export-png' ||
          v.action === 'refresh' || v.action === 'close')
      )
    case 'image.test.popup':
      // #212 测试钩子：与 graphic.test.popup 同通道形态（图片按钮组按
      // 序号点击；action 只点弹窗工具条，不重开弹窗）
      return (
        (v.view === 'live' || v.view === 'reading') &&
        isNonNegativeInt(v.index) &&
        (v.action === undefined || v.action === 'export' || v.action === 'refresh' || v.action === 'close')
      )
    case 'image.test.access':
      return isNonNegativeInt(v.index) && (v.manage === undefined || typeof v.manage === 'boolean')
    case 'image.permissions':
      return v.revokedId === undefined || isPositiveInt(v.revokedId)
    case 'permissions.state':
      return isString(v.host) && Array.isArray(v.records) && v.records.every(isPermissionRow)
    case 'about.state':
      return isString(v.version) && isString(v.apiVersion)
    case 'about.copySkillPromptResult':
      return typeof v.ok === 'boolean'
    case 'codecard.test.fold':
    case 'codecard.test.wrap':
      return isNonNegativeInt(v.index)
    case 'image.result':
      if (!isPositiveInt(v.reqId)) {
        return false
      }
      if (v.access !== undefined) {
        if (!isObject(v.access)) return false
        const { kind, source, target } = v.access
        if (v.access.grantId !== undefined && !isPositiveInt(v.access.grantId)) return false
        if (kind === 'save' || kind === 'unsafe' || kind === 'large') {
          if (v.ok !== false) return false
        } else if (!isString(source) || !source || !isString(target) || !target ||
          (v.ok ? kind !== 'once' && kind !== 'file' && kind !== 'directory' : kind !== 'required')) return false
      }
      if (v.ok === true) {
        return isString(v.src)
      }
      if (v.ok === false) {
        return (
          (v.reason === 'blocked' ||
            v.reason === 'outside-workspace' ||
            v.reason === 'not-found' ||
            v.reason === 'read-error' ||
            v.reason === 'inaccessible') &&
          (v.detail === undefined || isString(v.detail))
        )
      }
      return false
    case 'image.invalidate':
      // #201 失效通知：src 非空数组（空批无广播意义，防御放行不收紧）
      return Array.isArray(v.srcs) && v.srcs.every(isString)
    case 'htmlResource.result':
      // #570（T05）HTML/CSS 资源解析结果：reqId 配对 + ok/失败形态
      //（reason 枚举与 image.result 对齐）
      if (!isPositiveInt(v.reqId)) {
        return false
      }
      if (v.ok === true) {
        return isString(v.url)
      }
      if (v.ok === false) {
        return (
          (v.reason === 'blocked' ||
            v.reason === 'outside-workspace' ||
            v.reason === 'not-found' ||
            v.reason === 'read-error' ||
            v.reason === 'inaccessible') &&
          (v.detail === undefined || isString(v.detail))
        )
      }
      return false
    case 'image.wake':
      return true
    case 'image.paste.result':
      // #161 图片粘贴结果：ok 携完整插入文本；失败 reason 枚举
      if (!isPositiveInt(v.reqId)) {
        return false
      }
      if (v.ok === true) {
        return isString(v.markdown)
      }
      return (
        v.ok === false &&
        (v.reason === 'invalid-location' || v.reason === 'write-failed' || v.reason === 'invalid')
      )
    case 'image.test.pending':
      // #161 测试钩子：补登记在途 reqId（见消息定义注释）
      return isPositiveInt(v.reqId)
    case 'refresh.invalidated':
      // #208 刷新失效通知：正整数 reqId（配对请求）；generation 为自增后
      // 的资源代次，恒 ≥ 1（0 是未刷新初值，不回发）
      return isPositiveInt(v.reqId) && isPositiveInt(v.generation)
    case 'view.find.open':
      return (v.query === undefined || isString(v.query)) &&
        (v.replace === undefined || typeof v.replace === 'boolean') &&
        (v.replacement === undefined || isString(v.replacement))
    case 'view.find.close':
      return true
    case 'view.find.step':
      return v.direction === 'next' || v.direction === 'prev'
    case 'view.find.replace':
      return v.op === 'next' || v.op === 'all'
    case 'table.command':
      return isTableEditOp(v.op)
    case 'table.create':
      return true
    case 'format.command':
      return isFormatOperationId(v.op)
    case 'blockLink.copy':
      return true
    case 'ui.command':
      return isUiOperationId(v.op)
    case 'table.test.key':
      return v.key === 'tab' || v.key === 'shift-tab' || v.key === 'select-all' || v.key === 'enter' ||
        v.key === 'backspace' || v.key === 'delete' || v.key === 'down' || v.key === 'up' ||
        v.key === 'escape' ||
        (typeof v.key === 'string' && v.key.length === 1 && v.key !== ' ') // #378 T03：单字符键（# ^ | 等）
    case 'wikilink.test.confirmFile':
      return typeof v.name === 'string' && v.name.length > 0 && isPositiveInt(v.deadline) &&
        (v.key === undefined || v.key === 'Enter' || v.key === '#') &&
        (v.embedInner === undefined || (typeof v.embedInner === 'string' && v.embedInner.length > 0))
    case 'viewport.test.position':
      return (v.cursorLine === undefined || isNonNegativeInt(v.cursorLine)) &&
        (v.scrollNearLine === undefined || isNonNegativeInt(v.scrollNearLine)) &&
        (v.scrollBiasPx === undefined || (v.scrollNearLine !== undefined &&
          typeof v.scrollBiasPx === 'number' && Number.isFinite(v.scrollBiasPx)))
    case 'table.test.cellClick':
      return isNonNegativeInt(v.rowIndex) && isNonNegativeInt(v.columnIndex) &&
        (v.point === undefined || v.point === 'edge' || v.point === 'middle' || v.point === 'right-edge')
    case 'table.test.crossSelect':
      return isNonNegativeInt(v.anchor) && isNonNegativeInt(v.head)
    case 'table.test.readingDrag':
      return true
    case 'table.test.type':
    case 'table.test.domType':
      return isString(v.text)
    case 'table.test.history':
      return v.op === 'undo' || v.op === 'redo'
    case 'table.test.compose':
      return isNonNegativeInt(v.from) && isString(v.text)
    case 'table.test.select':
      return (v.axis === 'row' || v.axis === 'column') && isNonNegativeInt(v.index)
    case 'table.test.drag':
      return isNonNegativeInt(v.sourceIndex) && isNonNegativeInt(v.targetSlot)
    case 'sidebar.test.click':
      return true
    case 'sidebar.test.resize':
      return typeof v.delta === 'number' && Number.isFinite(v.delta)
    case 'quick.test.click':
      return v.action === 'toggle' || v.action === 'heading' || v.action === 'bold' ||
        v.action === 'heading1' || v.action === 'headingNone'
    case 'outline.test.click':
      return true
    case 'outline.test.itemClick':
      return isNonNegativeInt(v.index)
    case 'outline.test.expandClick':
      return typeof v.level === 'number' && Number.isInteger(v.level) &&
        v.level >= 0 && v.level <= 5
    case 'outline.test.chevronClick':
      return isNonNegativeInt(v.index)
    case 'outline.test.searchInput':
      return isString(v.text)
    case 'outline.test.toolbarClick':
      return v.action === 'jump-bottom' || v.action === 'reset'
    case 'outline.test.contextMenu':
      return isNonNegativeInt(v.index)
    case 'outline.test.menuClick':
      return isOutlineMenuCommand(v.command)
    case 'outline.test.menuClose':
      return true
    case 'find.test.toggle':
      return v.key === 'matchCase' || v.key === 'wholeWord' || v.key === 'regexp'
    case 'clipboard.read.result':
      if (!isPositiveInt(v.reqId)) {
        return false
      }
      if (v.ok === true) {
        return isString(v.text)
      }
      return v.ok === false && v.reason === 'read-failed'
    case 'paste.preferences.result':
      return isPositiveInt(v.reqId) && typeof v.ok === 'boolean'
    case 'contextMenu.test.contextMenu':
      return isNonNegativeInt(v.pos)
    case 'contextMenu.test.menuClick':
      return typeof v.command === 'string' && v.command.length > 0
    case 'contextMenu.test.menuClose':
      return true
    case 'addonUi.test.buttonClick':
      return typeof v.buttonId === 'string' && v.buttonId.length > 0
    case 'addonUi.test.panelClose':
      return typeof v.panelId === 'string' && v.panelId.length > 0
    case 'outline.test.renameKey':
      return isString(v.text) && (v.key === 'enter' || v.key === 'escape')
    case 'outline.test.drag':
      return isNonNegativeInt(v.from) && isNonNegativeInt(v.to) &&
        (v.position === 'before' || v.position === 'after' || v.position === 'inside') &&
        (v.action === 'hover' || v.action === 'drop' || v.action === 'escape')
    case 'sync.test.edit':
      return isNonNegativeInt(v.offset) && isString(v.text) &&
        (v.closeAfter === undefined || typeof v.closeAfter === 'boolean')
    case 'fm.test.click':
      return (FM_TEST_CLICK_ACTIONS as readonly unknown[]).includes(v.action) &&
        (v.index === undefined || isNonNegativeInt(v.index)) &&
        (v.text === undefined || (v.action === 'popover-set-source' && isString(v.text)))
    case 'view.test.click':
      return true
    case 'backlinks.test.click':
      return true
    case 'backlinks.test.itemClick':
      return isNonNegativeInt(v.index)
    case 'backlinks.test.toolbarClick':
      return v.action === 'sort' || v.action === 'search' || v.action === 'collapse' || v.action === 'context'
    case 'backlinks.test.searchInput':
      return isString(v.value)
    case 'backlinks.test.sortSelect':
      return ['name-asc', 'name-desc', 'mtime-desc', 'mtime-asc', 'birth-desc', 'birth-asc']
        .includes(v.mode as string)
    case 'refresh.test.click':
      return true
    case 'hover.test.pointer':
      // #218 测试钩子：真实双链序号 + 进/离动作枚举；#219 link 选择器
      // （缺省 wikilink，'md' 对普通 Markdown 链接派发）；#221 扩展
      // Live（live-wikilink / live-md，ctrlKey 修饰位可选）与面板
      // （backlink / outlink）入口；#577 扩展大纲面板条目（outline，
      // ctrlKey 修饰位可选）；'modkey' 对 document 派发 keydown
      // Control（「悬停后按 Ctrl」补触发路径）
      return (v.action === 'enter' || v.action === 'leave' || v.action === 'modkey') && isNonNegativeInt(v.index) &&
        (v.link === undefined || v.link === 'wikilink' || v.link === 'md' ||
          v.link === 'live-wikilink' || v.link === 'live-md' ||
          v.link === 'backlink' || v.link === 'outlink' || v.link === 'outline' ||
          v.link === 'file-tree' || v.link === 'file-tab') &&
        (v.fileId === undefined || ((v.link === 'file-tree' || v.link === 'file-tab') && isString(v.fileId))) &&
        (v.ctrlKey === undefined || typeof v.ctrlKey === 'boolean')
    case 'hover.test.live':
      // P2-06（#283）测试钩子：操作枚举 + 可选 intent/选区/文本（#577 增
      // 'open'——浮窗标题条打开按钮）
      return (v.action === 'mode' || v.action === 'type' || v.action === 'focus' ||
          v.action === 'save' || v.action === 'close' || v.action === 'open') &&
        (v.intent === undefined || v.intent === 'close' || v.intent === 'escape') &&
        (v.pos === undefined || isNonNegativeInt(v.pos)) &&
        (v.to === undefined || isNonNegativeInt(v.to)) &&
        (v.text === undefined || isString(v.text))
    case 'sync.test.composition':
      return (v.phase === 'start' || v.phase === 'update' || v.phase === 'end') && isString(v.text)
    case 'link.test.mousedown':
      return (v.target === 'wikilink' || v.target === 'link') && isNonNegativeInt(v.index) &&
        (v.ctrlKey === undefined || typeof v.ctrlKey === 'boolean')
    case 'settings.snapshot':
      return isSettingsPayload(v.values)
    case 'settings.fonts':
      return v.families === null || (Array.isArray(v.families) && v.families.every(names =>
        Array.isArray(names) && names.length > 0 && names.every(name => isString(name) && !!name.trim())))
    case 'pdfExportModal.state':
      // T01（#621）模态状态：phase 枚举 + 数值/字符串守卫；defaults 是宿主
      // normalize 后的权威参数（webview 只消费不校验内部结构——宿主自产）
      return (v.phase === 'idle' || v.phase === 'generating' || v.phase === 'awaiting-resources' ||
          v.phase === 'saving' || v.phase === 'done' || v.phase === 'failed' || v.phase === 'cancelled') &&
        isNonNegativeInt(v.generation) &&
        isString(v.docName) &&
        isNonNegativeInt(v.capturedVersion) &&
        isString(v.browserPath) &&
        isObject(v.defaults) &&
        (v.savedPath === undefined || isString(v.savedPath)) &&
        (v.failReason === undefined || isString(v.failReason)) &&
        (v.failDetail === undefined || isString(v.failDetail)) &&
        (v.cancelKind === undefined || v.cancelKind === 'user' || v.cancelKind === 'save-dialog') &&
        (v.resourceIssues === undefined || (Array.isArray(v.resourceIssues) &&
          v.resourceIssues.every((issue) => isObject(issue) && isString((issue as { kind?: unknown }).kind) &&
            isString((issue as { item?: unknown }).item) && isString((issue as { reason?: unknown }).reason)))) &&
        // T04（#624）批量 / T06（#626）合并状态为可选追加字段：按 mode 判别
        // 校验（批量 mode 缺省兼容旧载荷；合并为单产物观测——无映射/策略/
        // 结果表面，phase 含 capturing/saving）。items/mapping/results 为宿主
        // 自产数据面，形态层拦类型即可
        (v.batch === undefined || (isObject(v.batch) && (
          ((v.batch.mode === undefined || v.batch.mode === 'batch') &&
            (v.batch.phase === 'editing' || v.batch.phase === 'confirm' || v.batch.phase === 'running' ||
              v.batch.phase === 'awaiting-resources' || v.batch.phase === 'done' || v.batch.phase === 'cancelled' ||
              v.batch.phase === 'failed') &&
            (v.batch.strategy === 'skip' || v.batch.strategy === 'overwrite' || v.batch.strategy === 'rename') &&
            isNonNegativeInt(v.batch.currentIndex) && isNonNegativeInt(v.batch.total) &&
            Array.isArray(v.batch.items) &&
            (v.batch.mapping === undefined || Array.isArray(v.batch.mapping)) &&
            Array.isArray(v.batch.results) &&
            (v.batch.targetDir === undefined || isString(v.batch.targetDir)) &&
            (v.batch.currentName === undefined || isString(v.batch.currentName)) &&
            (v.batch.failReason === undefined || isString(v.batch.failReason)))
          || (v.batch.mode === 'merge' &&
            (v.batch.phase === 'editing' || v.batch.phase === 'capturing' || v.batch.phase === 'running' ||
              v.batch.phase === 'awaiting-resources' || v.batch.phase === 'saving' || v.batch.phase === 'done' ||
              v.batch.phase === 'cancelled' || v.batch.phase === 'failed') &&
            isNonNegativeInt(v.batch.currentIndex) && isNonNegativeInt(v.batch.total) &&
            Array.isArray(v.batch.items) &&
            (v.batch.currentName === undefined || isString(v.batch.currentName)) &&
            (v.batch.failReason === undefined || isString(v.batch.failReason)) &&
            (v.batch.failDetail === undefined || isString(v.batch.failDetail)) &&
            (v.batch.savedPath === undefined || isString(v.batch.savedPath)) &&
            (v.batch.resourceIssues === undefined || (Array.isArray(v.batch.resourceIssues) &&
              v.batch.resourceIssues.every((issue) => isObject(issue) &&
                isString((issue as { kind?: unknown }).kind) &&
                isString((issue as { item?: unknown }).item) &&
                isString((issue as { reason?: unknown }).reason)))) &&
            (v.batch.bookmarks === undefined || isObject(v.batch.bookmarks)))
        ))) &&
        // T07（#627）预览状态与目标身份为可选追加字段（形态层守卫：phase
        // 枚举 + 代次非负；previewTarget 三形态 kind 判别——内部结构宿主自产）
        (v.preview === undefined || (isObject(v.preview) &&
          (v.preview.phase === 'idle' || v.preview.phase === 'generating' ||
            v.preview.phase === 'ready' || v.preview.phase === 'failed') &&
          isNonNegativeInt(v.preview.generation) &&
          (v.preview.fingerprint === undefined || isString(v.preview.fingerprint)) &&
          (v.preview.failReason === undefined || isString(v.preview.failReason)) &&
          (v.preview.batchItemId === undefined || isString(v.preview.batchItemId)))) &&
        (v.previewTarget === undefined || (isObject(v.previewTarget) &&
          (v.previewTarget.kind === 'document' || v.previewTarget.kind === 'batchItem' || v.previewTarget.kind === 'merge'))) &&
        // 验收统一页：单文档清单数据面（mode=document；items 宿主自产）
        (v.list === undefined || (isObject(v.list) && v.list.mode === 'document' &&
          Array.isArray(v.list.items) &&
          (v.list.selectedId === undefined || isString(v.list.selectedId)))) &&
        isString(v.hostToday)
    case 'pdfExportModal.previewArtifact':
      // T07（#627）预览产物字节（base64；代次配对在 webview 视图内完成）
      return isNonNegativeInt(v.generation) && isString(v.base64)
    case 'pdfExportModal._test.setParam':
      // T07（#627）测试钩子转发（宿主 VSIDIAN_TEST_HOOKS 门控链路）
      return isString(v.field)
    case 'pdfExport.styleSnapshot.request':
      return isPositiveInt(v.requestId)
    case 'settings.focusSection':
      // #231：entry 可选字符串（缺省 = 无分页内定位，向后兼容）；
      // scroll（会话内恢复）可选非负数——恢复滚动位置，与 entry 不同时使用；
      // state（PR #346）可选透传载荷（分页内输入态回放），同与 entry 不同时
      // 使用（互斥由发送方保证，形态层只拦不可序列化值）
      return isString(v.section) && (v.entry === undefined || isString(v.entry)) &&
        (v.addonToast === undefined || (v.section === 'addon-settings' && isString(v.entry) &&
          v.scroll === undefined && v.state === undefined && (v.addonToast === null || isAddonSettingsToast(v.addonToast)))) &&
        (v.scroll === undefined || isNonNegativeInt(v.scroll)) &&
        (v.state === undefined || isOpaqueStatePayload(v.state))
    case 'settings.changed':
      return isSettingsPayload(v.values) && (v.external === undefined || v.external === true)
    case 'findOptions.snapshot':
      return isFindOptions(v.options)
    case 'locale.changed':
      // #93 语言包切换：形态校验（非空语言代码 + 全字符串词条的完整包）；
      // 语言代码是否在支持清单内由宿主发送侧保证（解析见 locales/resolveLocale）
      return (
        typeof v.lang === 'string' &&
        v.lang.length > 0 &&
        isObject(v.messages) &&
        Object.values(v.messages).every(isString)
      )
    case 'snippets.snapshot':
      return (
        isNonNegativeInt(v.version) &&
        Array.isArray(v.snippets) &&
        v.snippets.every(
          (item) =>
            isObject(item) &&
            isString(item.name) &&
            isString(item.uri) &&
            (item.v === undefined || isNonNegativeInt(item.v)),
        )
      )
    case 'snippets.state':
      return (
        (v.directory === null || (typeof v.directory === 'string' && v.directory.length > 0)) &&
        typeof v.readError === 'boolean' &&
        typeof v.paused === 'boolean' &&
        isNonNegativeInt(v.version) &&
        Array.isArray(v.entries) &&
        v.entries.every(
          (item) => isObject(item) && isString(item.name) && typeof item.enabled === 'boolean',
        ) &&
        (v.rejections === undefined || isCssSnippetRejectionMap(v.rejections))
      )
    case 'styleRef.data':
      return (
        v.data === null ||
        (isObject(v.data) &&
          isString(v.data.version) &&
          Array.isArray(v.data.variableAliases) &&
          Array.isArray(v.data.categories) &&
          Array.isArray(v.data.entries) &&
          isObject(v.data.enOverrides) &&
          typeof v.data.hasEnOverrides === 'boolean')
      )
    case 'backlinks.snapshot':
      return (
        isString(v.docUri) &&
        (v.state === 'loading' || v.state === 'ready' || v.state === 'error') &&
        (v.updating === undefined || typeof v.updating === 'boolean') &&
        (v.reason === undefined || v.reason === 'no-workspace' || v.reason === 'read-error') &&
        (v.items === undefined || (Array.isArray(v.items) && v.items.every(isBacklinkItemPayload)))
      )
    case 'outlinks.snapshot':
      return (
        isString(v.docUri) &&
        (v.state === 'loading' || v.state === 'ready' || v.state === 'error') &&
        (v.updating === undefined || typeof v.updating === 'boolean') &&
        (v.reason === undefined || v.reason === 'no-workspace' || v.reason === 'read-error') &&
        (v.items === undefined || (Array.isArray(v.items) && v.items.every(isOutlinkItemPayload)))
      )
    case 'wikilink.query.result':
      // #376 T01 双链联想查询结果：会话身份 + 请求配对与代次回显 + 真实
      // 状态分态（ready 附候选与命中总数；unavailable 附原因）；
      // #377 T02 起可选 catalogGen（清单代次——分页守卫）
      return (
        isString(v.sessionId) && isString(v.docUri) &&
        isNonNegativeInt(v.reqId) && isNonNegativeInt(v.generation) &&
        (v.status === 'ready' || v.status === 'unavailable') &&
        (v.updating === undefined || typeof v.updating === 'boolean') &&
        (v.reason === undefined || v.reason === 'no-workspace' || v.reason === 'not-ready') &&
        (v.items === undefined || (Array.isArray(v.items) && v.items.every(isWikilinkCandidateItem))) &&
        (v.total === undefined || isNonNegativeInt(v.total)) &&
        (v.catalogGen === undefined || isNonNegativeInt(v.catalogGen))
      )
    case 'wikilink.invalidate':
      // #377 T02 候选失效信号：无载荷广播（触发即失效）
      return true
    case 'wikilink.heading.query.result':
      // #379 T04 标题查询结果：会话身份 + 请求配对与代次回显 + 真实状态
      // 分态（ready 附候选与目标版本观测；unavailable 附原因枚举）
      return (
        isString(v.sessionId) && isString(v.docUri) &&
        isNonNegativeInt(v.reqId) && isNonNegativeInt(v.generation) &&
        (v.status === 'ready' || v.status === 'unavailable') &&
        (v.reason === undefined || v.reason === 'no-workspace' || v.reason === 'target-not-found' ||
          v.reason === 'target-not-md' || v.reason === 'read-error' ||
          v.reason === 'target-ambiguous' || v.reason === 'target-pending') &&
        (v.items === undefined || (Array.isArray(v.items) && v.items.every(isWikilinkHeadingItem))) &&
        (v.targetVersion === undefined || isNonNegativeInt(v.targetVersion))
      )
    case 'wikilink.block.query.result':
      // #380 T05 块查询结果：守卫与标题查询同构（块候选含无 ID 块）
      return (
        isString(v.sessionId) && isString(v.docUri) &&
        isNonNegativeInt(v.reqId) && isNonNegativeInt(v.generation) &&
        (v.status === 'ready' || v.status === 'unavailable') &&
        (v.reason === undefined || v.reason === 'no-workspace' || v.reason === 'target-not-found' ||
          v.reason === 'target-not-md' || v.reason === 'read-error' ||
          v.reason === 'target-ambiguous' || v.reason === 'target-pending') &&
        (v.items === undefined || (Array.isArray(v.items) && v.items.every(isWikilinkBlockItem))) &&
        (v.targetVersion === undefined || isNonNegativeInt(v.targetVersion))
      )
    case 'wikilink.block.accept.result':
      // #380 T05 无 ID 块接受结果：reqId/generation 守卫回显 + ok 分态
      //（ok=true 附最终 id 与同文档合笔载荷；false 附原因枚举）
      return (
        isString(v.sessionId) && isString(v.docUri) &&
        isNonNegativeInt(v.reqId) && isNonNegativeInt(v.generation) &&
        typeof v.ok === 'boolean' &&
        (v.reason === undefined || v.reason === 'no-workspace' || v.reason === 'target-not-found' ||
          v.reason === 'target-not-md' || v.reason === 'read-error' ||
          v.reason === 'target-changed' || v.reason === 'apply-failed' ||
          v.reason === 'target-ambiguous' || v.reason === 'target-pending') &&
        (v.blockId === undefined || isString(v.blockId)) &&
        (v.sameDoc === undefined || typeof v.sameDoc === 'boolean') &&
        (v.markerLfOffset === undefined || isNonNegativeInt(v.markerLfOffset)) &&
        (v.markerText === undefined || isString(v.markerText)) &&
        (v.alias === undefined || isString(v.alias))
      )
    case 'linkIcon.web.result':
      // 站点图标结果：成功必须带合法安全图标 data URI（白名单 MIME +
      // base64 上限，复用 isWebPreviewImageSrc）；失败不得夹带 iconSrc。
      if (!isPositiveInt(v.reqId)) return false
      if (v.ok === true) return isWebPreviewImageSrc(v.iconSrc, 'icon')
      if (v.ok === false) return v.iconSrc === undefined
      return false
    case 'linkIcon.local.result':
      // 本地 stat 结果：成功携带 targetKind（file/dir）与非空真实文件名；
      // 失败不得夹带 targetKind/name。
      if (!isPositiveInt(v.reqId)) return false
      if (v.ok === true) {
        return (v.targetKind === 'file' || v.targetKind === 'dir') &&
          typeof v.name === 'string' && v.name.length > 0 && v.name.length <= 1024
      }
      if (v.ok === false) return v.targetKind === undefined && v.name === undefined
      return false
    case 'hover.result':
      // #218 悬停预览结果：reqId+instanceId 双配对；成功形态须携带完整
      // 目标身份/版本/LF 全文/范围（start<=end）/范围选择器（#219 起
      // heading/block 附锚点原文）；失败形态 reason 限定错误分态枚举
      // （anchor-missing/anchor-invalid 附锚点原文）
      // #333（P3-01）contentKind 类型分派校验：成功形态可带可选
      // contentKind（缺省 = markdown 兼容）——未知类型拒绝；载荷形态按
      // kind 分派匹配（#336 image / #337 pdf / #340 text / #342 web 四
      // 通道登记），类型与载荷不匹配整体拒绝；失败形态无载荷，携带
      // contentKind 即拒绝。
      // #340（P3-08）text 载荷形态登记：contentKind === 'text' 的成功
      // 形态必须携带结构合法的 textNav（行号字段 1-based 正整数且窗口/
      // 落点约束成立）；其余形态不得携带 textNav。失败形态含 text 通道
      // 分态（准入与锚点），anchorDetail 仅 anchor-invalid 可带
      if (!isPositiveInt(v.reqId) ||
        typeof v.instanceId !== 'string' || v.instanceId.length === 0) {
        return false
      }
      if (v.ok === true) {
        // #340（P3-08）textNav 载荷互斥前置：仅 text 形态可携带且必须结构
        // 合法（行号 1-based 正整数、窗口/落点约束成立），其余四形态
        // （markdown/web/image/pdf）携带即整体拒绝
        if (v.contentKind === 'text' ? !isHoverTextNavPayload(v.textNav) : v.textNav !== undefined) {
          return false
        }
        // #342（P3-10）web 载荷互斥校验：contentKind === 'web' ⇔ web 在场；
        // web 形态的 Markdown 专属字段为占位值（字段形态仍须合法）；markdown
        // 形态（缺省/'markdown'）携带 web 即整体拒绝
        if (v.contentKind === 'web') {
          if (!isWebLinkMetaPayload(v.web)) {
            return false
          }
        } else {
          // 类型已知性 + 载荷匹配：#333 登记 markdown；#336（P3-04）登记
          // image（imageSrc 必带非空、Markdown 载荷退化形态、plain 选择器）；
          // #337（P3-05）登记 pdf（pdf 字段必带、空 text、pdf 选择器——
          // 形态经下方 pdf 分支校验）；#340（P3-08）登记 text（textNav 经
          // 前置互斥校验）
          if (v.contentKind !== undefined) {
            if (!isRefContentKind(v.contentKind)) {
              return false
            }
            if (v.contentKind === 'image') {
              const imageSrc = (v as { imageSrc?: unknown }).imageSrc
              return (
                typeof imageSrc === 'string' && imageSrc.length > 0 &&
                isObject(v.target) && isString(v.target.fsPath) && isString(v.target.relPath) &&
                isNonNegativeInt(v.version) &&
                isString(v.text) && v.text === '' &&
                (v.expansionPath === undefined || (Array.isArray(v.expansionPath) && v.expansionPath.every(isString))) &&
                (v.depth === undefined || isPositiveInt(v.depth)) &&
                (v.sourceLeaseId === undefined || (typeof v.sourceLeaseId === 'string' && v.sourceLeaseId.length > 0)) &&
                isObject(v.range) && v.range.start === 0 && v.range.end === 0 &&
                isObject(v.scope) && v.scope.kind === 'plain'
              )
            }
            if (v.contentKind !== 'markdown' && v.contentKind !== 'pdf' && v.contentKind !== 'text') {
              return false
            }
          }
          // markdown（显式或缺省兼容）：不得携带 web 载荷（#342）、image
          // 载荷或 plain/pdf 选择器（#336/#337）；pdf 形态不适用 markdown
          // 互斥，由下方 pdf 分支按自身契约校验；textNav 已由前置互斥校验
          if (v.contentKind !== 'pdf' && (
            v.web !== undefined ||
            (v as { imageSrc?: unknown }).imageSrc !== undefined ||
            (isObject(v.scope) && (v.scope.kind === 'plain' || v.scope.kind === 'pdf')))) {
            return false
          }
        }
        if (v.contentKind === 'pdf') {
          // #337（P3-05）PDF 载荷契约：pdf 资源字段必带（uri 非空 + bytes
          // 正整数）；text 恒空（无 LF 全文）；range 零区间（PDF 无 LF 坐标）；
          // scope 为 pdf 选择器（page 1-based 正整数或缺失=第一页）
          if (!isObject(v.pdf) ||
            typeof v.pdf.uri !== 'string' || v.pdf.uri.length === 0 ||
            !isPositiveInt(v.pdf.bytes)) {
            return false
          }
          return (
            v.text === '' &&
            isObject(v.target) &&
            isString(v.target.fsPath) &&
            isString(v.target.relPath) &&
            isNonNegativeInt(v.version) &&
            isObject(v.range) &&
            v.range.start === 0 && v.range.end === 0 &&
            isObject(v.scope) &&
            v.scope.kind === 'pdf' &&
            (v.scope.page === undefined || isPositiveInt(v.scope.page)) &&
            (v.expansionPath === undefined || (Array.isArray(v.expansionPath) && v.expansionPath.every(isString))) &&
            (v.depth === undefined || isPositiveInt(v.depth)) &&
            (v.sourceLeaseId === undefined || (typeof v.sourceLeaseId === 'string' && v.sourceLeaseId.length > 0))
          )
        }
        return (
          isObject(v.target) &&
          isString(v.target.fsPath) &&
          isString(v.target.relPath) &&
          isNonNegativeInt(v.version) &&
          isString(v.text) &&
          v.pdf === undefined &&
          (v.expansionPath === undefined || (Array.isArray(v.expansionPath) && v.expansionPath.every(isString))) &&
          (v.depth === undefined || isPositiveInt(v.depth)) &&
          (v.sourceLeaseId === undefined || (typeof v.sourceLeaseId === 'string' && v.sourceLeaseId.length > 0)) &&
          isObject(v.range) &&
          typeof v.range.start === 'number' &&
          typeof v.range.end === 'number' &&
          isNonNegativeInt(v.range.start) &&
          isNonNegativeInt(v.range.end) &&
          v.range.start <= v.range.end &&
          isObject(v.scope) &&
          ((v.scope.kind === 'full' && (v.scope.line === undefined || isPositiveInt(v.scope.line))) ||
            ((v.scope.kind === 'heading' || v.scope.kind === 'block') && isString(v.scope.anchor)))
        )
      }
      return (
        v.ok === false &&
        v.contentKind === undefined &&
        v.web === undefined &&
        (v.reason === 'unsupported' || v.reason === 'no-workspace' || v.reason === 'escape' ||
          v.reason === 'not-found' || v.reason === 'non-markdown' || v.reason === 'read-failed' ||
          v.reason === 'anchor-missing' || v.reason === 'anchor-invalid' ||
          v.reason === 'source-expired' || v.reason === 'cycle' ||
          v.reason === 'depth' || v.reason === 'budget' ||
          // #340（P3-08）text 通道准入分态
          v.reason === 'binary-file' || v.reason === 'invalid-encoding' || v.reason === 'file-too-large' ||
          v.reason === 'line-too-long' ||
          // #342（P3-10）web 失败分态族（真实网络失败，不伪装成文件缺失）
          v.reason === 'web-disabled' || v.reason === 'web-invalid-address' || v.reason === 'web-timeout' ||
          v.reason === 'web-too-large' || v.reason === 'web-not-html' || v.reason === 'web-redirects' ||
          v.reason === 'web-unreachable' ||
          // #556（T3）短名补查分态（多候选/清单未就绪，不冒充不存在）
          v.reason === 'ambiguous' || v.reason === 'pending' ||
          // #534（T4）混合定位分态（行号 + fragment，整次语法非法）
          v.reason === 'anchor-conflict') &&
        (v.anchor === undefined || isString(v.anchor)) &&
        (v.anchorDetail === undefined ||
          (v.reason === 'anchor-invalid' &&
            (v.anchorDetail === 'format' || v.anchorDetail === 'range-order' ||
              v.anchorDetail === 'out-of-bounds' || v.anchorDetail === 'line-outside-window')))
      )
    case 'hover.invalidated':
      // #224 失效推送：非空目标路径 + status 三态（vaultIndex onTargetChange
      // 同口径）+ 非负整数代次（单调递增；首观测为 1）
      return (
        typeof v.fsPath === 'string' &&
        v.fsPath.length > 0 &&
        (v.status === 'changed' || v.status === 'deleted' || v.status === 'stale') &&
        isNonNegativeInt(v.generation)
      )
    case 'hover.watch.rejected':
      return typeof v.fsPath === 'string' && v.fsPath.length > 0 &&
        typeof v.instanceId === 'string' && v.instanceId.length > 0 &&
        (v.sourceLeaseId === undefined || (typeof v.sourceLeaseId === 'string' && v.sourceLeaseId.length > 0)) &&
        (v.reason === 'capacity' || v.reason === 'source')
    case 'hover.tokens':
      // #340 文本着色分层推送：reqId+instanceId 双配对；成功形态带窗口内
      // 5 元组增量数据与颜色表（坐标约束在解码侧按窗口复核）；失败形态
      // 限定 stale/unavailable 且无载荷字段
      if (!isPositiveInt(v.reqId) ||
        typeof v.instanceId !== 'string' || v.instanceId.length === 0) {
        return false
      }
      if (v.ok === true) {
        return (
          typeof v.fsPath === 'string' && v.fsPath.length > 0 &&
          isNonNegativeInt(v.version) &&
          (v.layer === 'textmate' || v.layer === 'semantic') &&
          Array.isArray(v.colors) && v.colors.every((c) => typeof c === 'string' && c.length > 0) &&
          Array.isArray(v.tokens) && v.tokens.every((n) => typeof n === 'number' && Number.isInteger(n) && n >= 0) &&
          v.tokens.length % 5 === 0
        )
      }
      return v.ok === false && (v.reason === 'stale' || v.reason === 'unavailable') &&
        v.colors === undefined && v.tokens === undefined && v.fsPath === undefined
    case 'appearance.changed':
      // #340 外观代次广播：非负整数代次（单调递增；首观测为 1）
      return isNonNegativeInt(v.generation)
    case 'hover.target.resolved':
      // #299 目标提示解析结果：reqId 配对；成功形态必带非空相对路径，
      // 锚点为源码形态字符串（`#标题` / `#^块id`）或缺省
      if (v.ok === false) {
        return isNonNegativeInt(v.reqId)
      }
      return isNonNegativeInt(v.reqId) &&
        typeof v.relPath === 'string' && v.relPath.length > 0 &&
        (v.anchor === undefined || typeof v.anchor === 'string')
    case 'outlinks.test.click':
      return true
    case 'outlinks.test.itemClick':
      return isNonNegativeInt(v.index)
    case 'index.state':
      return (
        typeof v.available === 'boolean' &&
        Array.isArray(v.patterns) && v.patterns.every(isString) &&
        Array.isArray(v.defaults) && v.defaults.every(isString) &&
        (v.status === 'idle' || v.status === 'cleaning' || v.status === 'rebuilding') &&
        (v.progress === null || (isObject(v.progress) &&
          isNonNegativeInt(v.progress.done) && isNonNegativeInt(v.progress.total))) &&
        isNonNegativeInt(v.roots) &&
        (v.notice === null || (isObject(v.notice) && isIndexNoticeKind(v.notice.kind) &&
          (v.notice.detail === undefined || isString(v.notice.detail))))
      )
    case 'wordSegment.state':
      // #239 分词资源状态：installed/version/status/notice 形态 + resources
      // 仅 installed 时携带（js/wasm 两个 webview 资源 URI）
      return (
        typeof v.installed === 'boolean' &&
        isString(v.version) &&
        (v.status === 'idle' || v.status === 'downloading') &&
        (v.notice === null || (isObject(v.notice) && isWordSegmentNoticeKind(v.notice.kind) &&
          (v.notice.detail === undefined || isString(v.notice.detail)))) &&
        (v.resources === null || (isObject(v.resources) &&
          isString(v.resources.js) && isString(v.resources.wasm)))
      )
    case 'defaultEditor.state':
      // #323 默认编辑器守护状态：四形态枚举 + viewType/label 原文或 null
      return (
        isDefaultEditorDisplayStatus(v.status) &&
        (v.viewType === null || isString(v.viewType)) &&
        (v.label === null || isString(v.label))
      )
    case 'addons.icons':
      return Array.isArray(v.icons) && v.icons.every(icon =>
        isObject(icon) && isString(icon.id) && typeof icon.src === 'string' &&
        icon.src.length <= 4 * Math.ceil(ADDON_ICON_MAX_BYTES / 3) + 32 &&
        /^data:image\/(?:png|jpeg|webp|gif|avif|svg\+xml);base64,[A-Za-z0-9+/]+={0,2}$/.test(icon.src))
    case 'addons.state':
      // #350 T01 附加组件状态：apiVersion/非草案标记 + 列表条目形态
      // （AddonStatusEntry 单一事实源在 shared/addonIdentity）
      return (
        isString(v.apiVersion) &&
        v.draft === false &&
        Array.isArray(v.addons) &&
        v.addons.every(isAddonStatusEntry) &&
        // #351 T02 当前打开的组件设置页（可选字段；旧载荷缺省容忍）
        (v.openAddonSettingsPage === undefined || v.openAddonSettingsPage === null || isString(v.openAddonSettingsPage)) &&
        // #353 T04 基础设置区当前打开的组件（可选字段；旧载荷缺省容忍）
        (v.openAddonSettings === undefined || v.openAddonSettings === null || isString(v.openAddonSettings))
      )
    case 'addons.settingsState':
      // #353 T04 基础设置区载荷（定义与两层值形态由 isAddonSettingsArea 守卫）
      return (
        isString(v.apiVersion) &&
        v.draft === false &&
        (v.open === null || isString(v.open)) &&
        typeof v.hasWorkspace === 'boolean' &&
        (v.addon === null || isAddonSettingsArea(v.addon)) &&
        (v.openAddonSettingsPage === undefined || v.openAddonSettingsPage === null || isString(v.openAddonSettingsPage)) &&
        (v.notice === undefined ||
          (isObject(v.notice) &&
            (v.notice.kind === 'saved' || v.notice.kind === 'save-failed') &&
            (v.notice.reason === undefined ||
              v.notice.reason === 'unknown-key' ||
              v.notice.reason === 'invalid-value' ||
              v.notice.reason === 'no-workspace' ||
              v.notice.reason === 'store-write-failed' ||
              v.notice.reason === 'rejected') &&
            (v.notice.keys === undefined || (Array.isArray(v.notice.keys) && v.notice.keys.every(isString))) &&
            (v.notice.scope === undefined || v.notice.scope === 'user' || v.notice.scope === 'workspace')))
      )
    case 'addonSettings.resourceState':
      return isString(v.addonId) && isPositiveInt(v.generation) && isSettingsResourceSnapshot(v.snapshot)
    case 'addonSettings.toolState':
      return isString(v.addonId) && isPositiveInt(v.generation) && isPositiveInt(v.request) && isToolReply(v.reply)
    case 'addonPage.directive':
      // #351 T02 装载指令内层守卫（单一事实源在 shared/addonPage）
      return isAddonPageDirective(v.directive)
    case 'addon.suggestions.state':
      return isSuggestionPreferences(v.preferences)
    case 'addons.suggestions':
      return isSuggestionCatalog(v.entries) && isSuggestionPreferences(v.preferences) &&
        (v.orderRequestId === undefined || isString(v.orderRequestId)) &&
        (v.failed === undefined || typeof v.failed === 'boolean')
    case 'addon.behaviors.state':
      // T07（#356）行为状态内层守卫（单一事实源在 shared/addonBehaviors；
      // null = 无用户覆盖）
      return v.state === null || parseAddonBehaviorStateStore(v.state) !== null
    case 'addon.behaviorEnabledState':
      // #476 行为禁用态广播内层守卫（单一事实源在 shared/addonBehaviors）
      return isAddonBehaviorEnabledStateBroadcast(v.state)
    case 'addons.commandCatalog':
      // #359 T10 组件命令目录推送（形态与 addonCommands.report 内层同构）
      return Array.isArray(v.commands) &&
        v.commands.every((entry) =>
          isObject(entry) &&
          isString(entry.commandId) && isString(entry.addonId) && isString(entry.localId) &&
          isString(entry.title) &&
          (entry.mode === 'live' || entry.mode === 'reading' || entry.mode === 'both') &&
          typeof entry.writes === 'boolean' &&
          Array.isArray(entry.defaults) && entry.defaults.every(isString))
    case 'addonCommand.execute':
      // #359 T10 组件命令执行转发（命名空间命令 ID）
      return isString(v.commandId)
    case 'rendererSource.bound':
    case 'rendererSource.pulse':
    case 'rendererSource.invalidate':
    case 'rendererSource.dependency':
    case 'rendererSource.executed':
    case 'rendererSource.result':
      return isRendererReply(v)
    case 'addonRenderers.table':
      // #358 T09 生效表内层守卫（单一事实源在 shared/addonRenderers）
      return isAddonRenderersTablePayload(v.table)
    case 'addonCallouts.snapshot':
      return isCalloutRegistrySnapshot(v.snapshot) && (v.saved === undefined || typeof v.saved === 'boolean')
    case 'addonPasteRules.snapshot':
      // #541 T01 粘贴规则快照内层守卫（单一事实源在 shared/addonPasteRules）
      return isAddonPasteRulesSnapshot(v.snapshot)
    case 'addons.behaviors':
      // T08（#357）行为冲突管理载荷（注册表内层守卫在 shared/addonBehaviors；
      // notice 为最近一次写操作结局，常规推送缺省不残留）
      return (
        Array.isArray(v.behaviors) &&
        v.behaviors.every((entry) => isAddonBehaviorInfo(entry)) &&
        (v.orderRequestId === undefined || isString(v.orderRequestId)) &&
        (v.state === null || parseAddonBehaviorStateStore(v.state) !== null) &&
        (v.notice === undefined ||
          (isObject(v.notice) && (v.notice.kind === 'saved' || v.notice.kind === 'save-failed')))
      )
    case 'addons.behaviorsView':
      // #474 行为管理视图状态（null = 无存储默认态）
      return v.view === null || isBehaviorViewPayload(v.view)
    case 'addonRenderers.preview':
      return isString(v.requestId) && isString(v.addonId) && isString(v.rendererId) && Number.isSafeInteger(v.generation) &&
        isString(v.language) && typeof v.code === 'string' && v.code.length <= 8192
    case 'addons.diagramPreviewResult':
      return isString(v.requestId) && (v.svg === undefined || (typeof v.svg === 'string' && v.svg.length <= 524288))
    case 'addons.editorThemes':
      return Array.isArray(v.themes) && v.themes.every(isEditorThemeEntry)
    case 'addons.themesState':
      // #546 T07 主题目录状态（内层守卫的单一事实源在 shared/addonThemes）
      return isAddonThemesStatePayload(v)
    case 'addonThemeEnvironment.changed':
      // #546 T07 页面明暗环境快照（内层守卫同上）
      return isAddonThemeEnvironmentPayload(v.env)
    default:
      return false
  }
}

/** #474 行为管理视图状态载荷守卫（addons.behaviorsView / behaviorsViewSet
 * 共用内层）：page 为正整数；query 为 null（无查询 = 全集）或可解析的
 * 积木查询树（含块数上限与递归形态，单一事实源 shared/behaviorFilterQuery） */
function isBehaviorViewPayload(v: unknown): boolean {
  return (
    isObject(v) &&
    typeof v.page === 'number' && Number.isInteger(v.page) && v.page >= 1 &&
    (v.query === null || parseBehaviorQueryFilter(v.query) !== null)
  )
}

/** #198 索引维护操作结果反馈种类（index.state.notice.kind） */
const INDEX_NOTICE_KINDS = [
  'patterns-saved', 'patterns-invalid', 'rebuild-done', 'rebuild-cancelled',
  'rebuild-failed', 'cleanup-done', 'cleanup-failed',
] as const

function isIndexNoticeKind(v: unknown): v is (typeof INDEX_NOTICE_KINDS)[number] {
  return typeof v === 'string' && (INDEX_NOTICE_KINDS as readonly string[]).includes(v)
}

/** #239 分词资源操作结果反馈种类（wordSegment.state.notice.kind）；
 *  installed/install-failed 为 #630 local 源离线安装专用（与网络档
 *  downloaded/download-failed 区分，取词与基调不同） */
const WORD_SEGMENT_NOTICE_KINDS = [
  'downloaded', 'download-failed', 'installed', 'install-failed',
  'deleted', 'delete-failed', 'load-failed',
] as const

function isWordSegmentNoticeKind(v: unknown): v is (typeof WORD_SEGMENT_NOTICE_KINDS)[number] {
  return typeof v === 'string' && (WORD_SEGMENT_NOTICE_KINDS as readonly string[]).includes(v)
}

/** #323 默认编辑器守护四形态（defaultEditor.state.status；单一事实源在
 *  shared/editorGuard 的 DefaultEditorDisplayStatus） */
const DEFAULT_EDITOR_DISPLAY_STATUSES = ['vsidian', 'builtin', 'other', 'none'] as const

function isDefaultEditorDisplayStatus(v: unknown): v is DefaultEditorDisplayStatus {
  return typeof v === 'string' &&
    (DEFAULT_EDITOR_DISPLAY_STATUSES as readonly string[]).includes(v)
}

/** #350 T01 附加组件状态条目形态守卫（单一事实源 shared/addonIdentity） */
const ADDON_STATUS_KINDS: readonly AddonStatusKind[] = [
  'registered', 'activating', 'awaiting-registration', 'incompatible',
  'activation-failed', 'host-unavailable', 'invalid-declaration',
]

function isAddonStatusKind(v: unknown): v is AddonStatusKind {
  return typeof v === 'string' && (ADDON_STATUS_KINDS as readonly string[]).includes(v)
}

function isAddonStatusEntry(v: unknown): v is AddonStatusEntry {
  if (!isObject(v)) {
    return false
  }
  return (
    isString(v.id) &&
    isString(v.label) &&
    typeof v.official === 'boolean' &&
    isAddonStatusKind(v.status) &&
    (v.detail === undefined || isString(v.detail)) &&
    (v.apiRange === undefined || isString(v.apiRange)) &&
    // #351 T02 运行状态可选字段（已注册组件附带；旧载荷缺省容忍）
    (v.enabled === undefined || typeof v.enabled === 'boolean') &&
    (v.fault === undefined || (isObject(v.fault) && isString(v.fault.reason))) &&
    (v.hasSettingsPage === undefined || typeof v.hasSettingsPage === 'boolean') &&
    (v.hasSettingsDefinitions === undefined || typeof v.hasSettingsDefinitions === 'boolean') &&
    // #472 定义搜索摘要可选（仅已注册有定义组件附带；旧载荷缺省容忍）
    (v.settingsSearchIndex === undefined || isAddonSettingsSearchIndex(v.settingsSearchIndex))
  )
}

/** #472 组件设置搜索摘要守卫（形状单一事实源在 shared/addonSettings） */
function isAddonSettingsSearchIndex(v: unknown): v is import('./addonIdentity').AddonStatusEntry['settingsSearchIndex'] {
  if (!isObject(v) || !Array.isArray(v.definitions)) {
    return false
  }
  if (!(v.definitions as unknown[]).every(isAddonSettingSearchEntry)) return false
  if (v.groups === undefined) return true
  if (!Array.isArray(v.groups)) return false
  return (v.groups as unknown[]).every(isAddonSettingGroupDeclaration)
}

/** #353 T04 单组件设置区载荷守卫（定义形态与值形态的单一事实源在
 *  shared/addonSettings 的同名守卫） */
function isAddonSettingsArea(v: unknown): v is AddonSettingsAreaPayload {
  if (!isObject(v)) {
    return false
  }
  const enabled = v.enabled as { effective?: unknown; userExplicit?: unknown; workspaceExplicit?: unknown; source?: unknown } | undefined
  return (
    isString(v.addonId) &&
    isString(v.label) &&
    typeof v.faulted === 'boolean' &&
    (v.faultReason === undefined || isString(v.faultReason)) &&
    typeof v.hasCustomPage === 'boolean' &&
    isObject(enabled) &&
    typeof enabled.effective === 'boolean' &&
    (enabled.userExplicit === null || typeof enabled.userExplicit === 'boolean') &&
    (enabled.workspaceExplicit === null || typeof enabled.workspaceExplicit === 'boolean') &&
    (enabled.source === 'default' || enabled.source === 'user' || enabled.source === 'workspace') &&
    Array.isArray(v.definitions) &&
    (v.definitions as unknown[]).every(isAddonSettingDefinition) &&
    // #472 组声明可选（旧载荷缺省容忍）；在场时逐条经形状守卫
    (v.groups === undefined || (Array.isArray(v.groups) && (v.groups as unknown[]).every(isAddonSettingGroupDeclaration))) &&
    isObject(v.values) &&
    Object.values(v.values as Record<string, unknown>).every((entry) => {
      if (!isObject(entry)) return false
      if (!('effective' in entry) || !isAddonSettingStoredValue(entry.effective)) return false
      if (entry.user !== undefined && !isAddonSettingStoredValue(entry.user)) return false
      if (entry.workspace !== undefined && !isAddonSettingStoredValue(entry.workspace)) return false
      return entry.source === 'default' || entry.source === 'user' || entry.source === 'workspace'
    })
  )
}

/** #197 反链条目载荷形态守卫（新字段可选：旧宿主快照缺省容忍） */
function isBacklinkItemPayload(v: unknown): v is BacklinkItemPayload {
  if (!isObject(v)) {
    return false
  }
  return (
    isString(v.sourceRelPath) &&
    isString(v.sourceFsPath) &&
    (v.kind === 'wikilink' || v.kind === 'mdlink' || v.kind === 'image' || v.kind === 'refdef' || v.kind === 'embed') &&
    isString(v.anchor) &&
    isNonNegativeInt(v.start) &&
    isNonNegativeInt(v.end) &&
    isPositiveInt(v.line) &&
    isString(v.snippet) &&
    (v.snippetStart === undefined || isNonNegativeInt(v.snippetStart)) &&
    (v.sourceMtimeMs === undefined || (typeof v.sourceMtimeMs === 'number' && v.sourceMtimeMs >= 0)) &&
    (v.sourceBirthtimeMs === undefined || (typeof v.sourceBirthtimeMs === 'number' && v.sourceBirthtimeMs >= 0)) &&
    (v.snippetLong === undefined || isString(v.snippetLong)) &&
    (v.snippetLongStart === undefined || isNonNegativeInt(v.snippetLongStart))
  )
}

/** 出链条目载荷形态守卫 */
function isOutlinkItemPayload(v: unknown): v is OutlinkItemPayload {
  if (!isObject(v)) {
    return false
  }
  return (
    isString(v.targetDisplay) &&
    (v.targetRelPath === null || isString(v.targetRelPath)) &&
    (v.targetFsPath === null || isString(v.targetFsPath)) &&
    (v.kind === 'wikilink' || v.kind === 'mdlink' || v.kind === 'image' || v.kind === 'refdef' || v.kind === 'embed') &&
    isString(v.anchor) &&
    typeof v.resolved === 'boolean' &&
    isNonNegativeInt(v.start) &&
    isNonNegativeInt(v.end)
  )
}

/** #376 T01 双链联想候选条目载荷形态守卫 */
function isWikilinkCandidateItem(v: unknown): v is WikilinkCandidateItem {
  if (!isObject(v)) {
    return false
  }
  const isMatch = (m: unknown): boolean =>
    isObject(m) && isNonNegativeInt(m.start) && isNonNegativeInt(m.end)
  return (
    isString(v.id) &&
    isString(v.name) &&
    isString(v.dir) &&
    isString(v.relPath) &&
    isString(v.insertPath) &&
    isString(v.alias) &&
    typeof v.mtimeMs === 'number' && v.mtimeMs >= 0 &&
    typeof v.score === 'number' &&
    Array.isArray(v.labelHighlights) && v.labelHighlights.every(isMatch) &&
    Array.isArray(v.dirHighlights) && v.dirHighlights.every(isMatch)
  )
}

/** #379 T04 双链联想标题候选条目载荷形态守卫 */
function isWikilinkHeadingItem(v: unknown): v is WikilinkHeadingItem {
  return (
    isObject(v) &&
    isString(v.id) &&
    isString(v.heading) &&
    typeof v.level === 'number' && Number.isInteger(v.level) && v.level >= 1 && v.level <= 6 &&
    typeof v.line === 'number' && Number.isInteger(v.line) && v.line >= 1 &&
    typeof v.duplicate === 'boolean' &&
    isString(v.alias)
  )
}

/** #380 T05 块候选条目形态守卫 */
function isWikilinkBlockItem(v: unknown): v is WikilinkBlockItem {
  return (
    isObject(v) &&
    isString(v.id) &&
    isString(v.blockId) &&
    isString(v.snippet) &&
    typeof v.line === 'number' && Number.isInteger(v.line) && v.line >= 1 &&
    typeof v.lineCount === 'number' && Number.isInteger(v.lineCount) && v.lineCount >= 1 &&
    isString(v.alias)
  )
}

/** #197 反链面板观测形态守卫 */
function isBacklinksProbe(v: unknown): v is BacklinksProbe {
  if (!isObject(v)) {
    return false
  }
  return (
    typeof v.active === 'boolean' &&
    typeof v.togglePainted === 'boolean' &&
    typeof v.panelPainted === 'boolean' &&
    (v.state === 'loading' || v.state === 'ready' || v.state === 'error' || v.state === 'none') &&
    typeof v.updating === 'boolean' &&
    Array.isArray(v.items) &&
    v.items.every(
      (item) => isObject(item) && isString(item.sourceRelPath) &&
        (item.kind === 'wikilink' || item.kind === 'mdlink' || item.kind === 'image' || item.kind === 'refdef' || item.kind === 'embed') &&
        isPositiveInt(item.line) && isString(item.snippet),
    ) &&
    typeof v.itemPainted === 'boolean' &&
    typeof v.emptyPainted === 'boolean' &&
    (v.toggleAriaLabel === null || isString(v.toggleAriaLabel)) &&
    (v.panelAriaLabel === null || isString(v.panelAriaLabel)) &&
    (v.view === undefined || (isObject(v.view) && isString(v.view.sortMode) &&
      isString(v.view.query) && typeof v.view.searchOpen === 'boolean' &&
      typeof v.view.contextLong === 'boolean' &&
      (v.view.collapsedCount === undefined || isNonNegativeInt(v.view.collapsedCount)) &&
      (v.view.domCards === undefined || isNonNegativeInt(v.view.domCards)))) &&
    (v.toolbarPainted === undefined || typeof v.toolbarPainted === 'boolean') &&
    (v.hitPainted === undefined || typeof v.hitPainted === 'boolean') &&
    (v.hitBg === undefined || v.hitBg === null || isString(v.hitBg))
  )
}

/** 出链面板观测形态守卫 */
function isOutlinksProbe(v: unknown): v is OutlinksProbe {
  if (!isObject(v)) {
    return false
  }
  return (
    typeof v.active === 'boolean' &&
    typeof v.togglePainted === 'boolean' &&
    typeof v.panelPainted === 'boolean' &&
    (v.state === 'loading' || v.state === 'ready' || v.state === 'error' || v.state === 'none') &&
    typeof v.updating === 'boolean' &&
    Array.isArray(v.items) &&
    v.items.every(
      (item) => isObject(item) && isString(item.targetDisplay) &&
        (item.targetRelPath === null || isString(item.targetRelPath)) &&
        (item.kind === 'wikilink' || item.kind === 'mdlink' || item.kind === 'image' || item.kind === 'refdef' || item.kind === 'embed') &&
        isString(item.anchor) &&
        typeof item.resolved === 'boolean' &&
        (item.pathText === null || item.pathText === undefined || isString(item.pathText)),
    ) &&
    typeof v.itemPainted === 'boolean' &&
    typeof v.emptyPainted === 'boolean' &&
    (v.toggleAriaLabel === null || isString(v.toggleAriaLabel)) &&
    (v.panelAriaLabel === null || isString(v.panelAriaLabel))
  )
}
