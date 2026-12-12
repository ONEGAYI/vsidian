import { realpath, stat } from 'node:fs/promises'
import { basename, dirname, isAbsolute, relative, resolve, sep } from 'node:path'
import * as vscode from 'vscode'
import { t, type MessageParams } from '../../shared/i18n'
import type { MessageKey } from '../../shared/locales/en'
import { isMarkdownFilePath } from '../../shared/pdfExportBatch'
import type { AddonExportConverterService, AddonExportFaultPhase } from '../addons/addonExportConverters'
import type { createExportPreflight } from '../exportPreflightWiring'
import type { SettingsService } from '../settingsService'
import {
  createMarkdownExportDirectoryRunner, createMarkdownExportRunner, MarkdownExportEngineError, readMarkdownExportSettings,
  type MarkdownExportDirectoryResult, type MarkdownExportProgress,
} from './engine'
import {
  exportSavedMarkdownDirectory, exportSavedMarkdownNote, findVaultRoot, isMarkdownExportSource,
  MarkdownExportDirectoryFailure, MarkdownExportWorkflowError,
} from './workflow'

const COMMAND = 'onegayi.vsidian.markdownExport.currentDocument'
const DIRECTORY_COMMANDS = {
  workspace: 'onegayi.vsidian.markdownExport.workspace',
  folder: 'onegayi.vsidian.markdownExport.folder',
} as const
const CAN_EXPORT = 'vsidianMarkdownExport.canExport'
const TITLE = 'command.markdownExport.currentDocument.title'
const ADDON_FAULT_PHASE_KEYS: Record<AddonExportFaultPhase, MessageKey> = {
  matches: 'host.markdownExport.addonFaultPhaseMatches',
  preflight: 'host.markdownExport.addonFaultPhasePreflight',
  createSession: 'host.markdownExport.addonFaultPhaseCreateSession',
  convert: 'host.markdownExport.addonFaultPhaseConvert',
  dispose: 'host.markdownExport.addonFaultPhaseDispose',
}

type Refusal = 'untrusted' | 'noWorkspace' | 'folderOutsideWorkspace' | 'dirty'

class DocumentRefusal extends Error {
  constructor(readonly code: Refusal) {
    super(code)
  }
}

function isWorkspaceFile(uri: vscode.Uri, remoteHost: boolean): boolean {
  return uri.scheme === 'file' || (remoteHost && uri.scheme === 'vscode-remote' && !!uri.authority)
}

function noteFromTab(tab: vscode.Tab | undefined, viewType: string, remoteHost: boolean): vscode.Uri | undefined {
  const input = tab?.input
  if (!(input instanceof vscode.TabInputText) &&
    !(input instanceof vscode.TabInputCustom && input.viewType === viewType)) return
  if (isWorkspaceFile(input.uri, remoteHost) && isMarkdownFilePath(input.uri.fsPath)) return input.uri
}

function requestedNote(args: unknown[], viewType: string, remoteHost: boolean): vscode.Uri | undefined {
  const groups = vscode.window.tabGroups
  if (args.length === 0) return noteFromTab(groups.activeTabGroup.activeTab, viewType, remoteHost)
  // 原生标题栏会传被点组的资源 URI；它不保证先把焦点移到该组。
  // 只用某组选中的真实 tab 查到的 URI，拒绝无匹配或类型错误的显式输入。
  const resource = args[0]
  if (!(resource instanceof vscode.Uri)) return
  const target = resource.toString()
  for (const group of groups.all) {
    const note = noteFromTab(group.activeTab, viewType, remoteHost)
    if (note?.toString() === target) return note
  }
}

function belongsToSameHost(
  target: vscode.Uri,
  source: vscode.Uri,
  workspace: vscode.Uri,
  remoteHost: boolean,
): boolean {
  if (!isWorkspaceFile(target, remoteHost)) return false
  // VS Code 1.82 的远端宿主 URI transformer 把界面的远端路径归一成 file，
  // 把界面的桌面路径标成 vscode-local；不能只比较原始 scheme，也不能
  // 把 vscode-local 的 fsPath 交给当前进程。保留 vscode-remote 时核对 authority。
  if (target.scheme === 'file') {
    const hostFileUri = source.scheme === 'file' ? source : (workspace.scheme === 'file' ? workspace : undefined)
    return target.authority === (hostFileUri?.authority ?? '')
  }
  const knownAuthority = source.scheme === 'vscode-remote' ? source.authority
    : workspace.scheme === 'vscode-remote' ? workspace.authority
    : undefined
  return target.authority === knownAuthority
}

function containsPath(root: string, path: string): boolean {
  const suffix = relative(root, path)
  return suffix !== '..' && !suffix.startsWith('..' + sep) && !isAbsolute(suffix)
}

async function resolveCanonicalOrAncestor(filePath: string): Promise<string> {
  let candidate = filePath
  for (;;) {
    try {
      const canonical = await realpath(candidate)
      if (candidate === filePath) return canonical
      if ((await stat(canonical)).isDirectory()) return resolve(canonical, relative(candidate, filePath))
    } catch {
      // 脏文档可能已从磁盘删除，但上层目录仍能解析库的别名。
    }
    const parent = dirname(candidate)
    if (parent === candidate) return resolve(filePath)
    candidate = parent
  }
}

export function registerMarkdownExportCommand(
  context: vscode.ExtensionContext, viewType: string,
  settingsService: Pick<SettingsService, 'getSnapshot'>, converters: AddonExportConverterService,
  prepare?: ReturnType<typeof createExportPreflight>,
): void {
  // remoteName 也会在远端窗口的本机 UI 宿主上赋值；只有 Workspace
  // 扩展宿主才有资格用 Node fs 访问服务器上的文件。
  const remoteHost = !!vscode.env.remoteName && context.extension.extensionKind === vscode.ExtensionKind.Workspace
  let operation: AbortController | undefined
  let output: vscode.OutputChannel | undefined
  const services: NonNullable<Parameters<typeof createMarkdownExportRunner>[1]> = {
    converters, prepare,
    resolveTheme: theme => {
      if (theme !== 'follow') return theme
      const kind = vscode.window.activeColorTheme.kind
      return kind === vscode.ColorThemeKind.Dark || kind === vscode.ColorThemeKind.HighContrast ? 'dark' : 'light'
    },
    reportAddonFault: (addon, phase, error) => {
      getLog().appendLine(t('host.markdownExport.addonFault', { addon, phase: t(ADDON_FAULT_PHASE_KEYS[phase]) }))
      log(error)
    },
  }
  const runNote = createMarkdownExportRunner(context.extensionPath, services)
  const runDirectory = createMarkdownExportDirectoryRunner(context.extensionPath, services)

  function syncMenu(): void {
    const canExport = vscode.workspace.isTrusted && vscode.window.tabGroups.all.some(group => {
      const note = noteFromTab(group.activeTab, viewType, remoteHost)
      return note !== undefined && isMarkdownExportSource(note.fsPath)
    })
    void vscode.commands.executeCommand('setContext', CAN_EXPORT, canExport)
  }

  function getLog(): vscode.OutputChannel {
    return output ??= vscode.window.createOutputChannel(t('host.markdownExport.outputChannel'))
  }

  function log(error: unknown): void {
    getLog().appendLine(error instanceof Error ? error.stack ?? error.message : String(error))
  }

  function warn(key: string, params?: MessageParams): false {
    void vscode.window.showWarningMessage(t(key, params))
    return false
  }

  function warnOutsideVault(relativePath?: string): false {
    return warn('host.markdownExport.outsideVault', { path: relativePath ?? '.' })
  }

  function presentError(error: unknown, directory = false): false {
    if (error instanceof DocumentRefusal) {
      return warn(directory && error.code === 'noWorkspace' ? 'host.markdownExport.directoryNoWorkspace' : 'host.markdownExport.' + error.code)
    }
    if (error instanceof MarkdownExportWorkflowError) {
      if (error.code === 'cancelled') return false
      if (error.code === 'outside-vault') return warnOutsideVault(error.relativePath)
      return warn({
        'invalid-source': directory ? 'host.markdownExport.directorySourceMissing' : 'host.markdownExport.sourceMissing',
        'unsupported-source': 'host.markdownExport.unsupportedSource',
        'invalid-destination': directory ? 'host.markdownExport.invalidDirectoryDestination' : 'host.markdownExport.invalidDestination',
        'destination-inside-source': 'host.markdownExport.destinationInsideSource',
        'output-exists': directory ? 'host.markdownExport.directoryOutputExists' : 'host.markdownExport.destinationExists',
      }[error.code])
    }
    if (error instanceof MarkdownExportEngineError) {
      if (error.code === 'cancelled') return false
      if (error.code === 'outside-vault') return warnOutsideVault(error.relativePath)
    }
    log(error)
    const showLog = t('host.markdownExport.showLog')
    if (error instanceof MarkdownExportDirectoryFailure) {
      for (const warning of error.result.warnings) log(warning)
      const { skipped, failed } = error.result
      void vscode.window.showErrorMessage(t('host.markdownExport.directoryFailedFiles', { skipped, failed }), showLog)
        .then(action => { if (action === showLog) getLog().show(true) })
      return false
    }
    const notice = error instanceof MarkdownExportEngineError && error.code === 'skipped'
      ? vscode.window.showWarningMessage(t('host.markdownExport.skipped'), showLog)
      : vscode.window.showErrorMessage(t(
        error instanceof MarkdownExportEngineError && error.code === 'engine-unavailable'
          ? 'host.markdownExport.engineUnavailable'
          : directory ? 'host.markdownExport.directoryFailed' : 'host.markdownExport.failed',
      ), showLog)
    void notice.then(action => { if (action === showLog) getLog().show(true) })
    return false
  }

  function presentDirectoryResult(result: MarkdownExportDirectoryResult & { destination: string }): void {
    const openFolder = t('host.markdownExport.openFolder')
    const showLog = t('host.markdownExport.showLog')
    const actions = remoteHost ? [showLog] : [openFolder, showLog]
    const summary = t('host.markdownExport.directoryCompleted', {
      name: basename(result.destination) || result.destination, total: result.total, written: result.written,
      skipped: result.skipped, warnings: result.warnings.length,
    })
    log(result.destination)
    log(summary)
    for (const warning of result.warnings) log(warning)
    const notice = result.warnings.length
      ? vscode.window.showWarningMessage(summary, ...actions) : vscode.window.showInformationMessage(summary, ...actions)
    void notice.then(action => {
      if (!remoteHost && action === openFolder) return vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(result.destination))
      if (action === showLog) getLog().show(true)
    }).then(undefined, log)
  }

  async function withNotification<T>(
    controller: AbortController, title: string, work: (report: (value: MarkdownExportProgress) => void) => Promise<T>,
  ): Promise<T> {
    return vscode.window.withProgress({
      location: vscode.ProgressLocation.Notification, title, cancellable: true,
    }, async (progress, token) => {
      const cancellation = token.onCancellationRequested(() => controller.abort())
      try {
        if (token.isCancellationRequested) controller.abort()
        let reported = 0
        return await work(({ completed, total, diagram }) => {
          if (diagram) {
            progress.report({ message: t('host.markdownExport.diagramProgress', { index: diagram.index, total: diagram.total }) })
            return
          }
          const percent = total > 0 ? Math.min(100, 100 * completed / total) : 0
          const increment = Math.max(0, percent - reported)
          reported += increment
          progress.report({ increment, message: t('host.markdownExport.progress', { completed, total }) })
        })
      } finally {
        cancellation.dispose()
      }
    })
  }

  function presentResult(destination: vscode.Uri, warnings: readonly string[]): void {
    const name = basename(destination.fsPath)
    const openFile = t('host.markdownExport.openFile')
    const showLog = t('host.markdownExport.showLog')
    if (warnings.length) {
      getLog().appendLine(destination.fsPath)
      for (const warning of warnings) getLog().appendLine(warning)
    }
    const notice = warnings.length
      ? vscode.window.showWarningMessage(t('host.markdownExport.completedWithWarnings', { name, count: warnings.length }), openFile, showLog)
      : vscode.window.showInformationMessage(t('host.markdownExport.completed', { name }), openFile)
    void notice.then(action => {
      if (action === openFile) return vscode.commands.executeCommand('vscode.open', destination)
      if (action === showLog) getLog().show(true)
    }).then(undefined, log)
  }

  const command = vscode.commands.registerCommand(COMMAND, async (...args: unknown[]): Promise<boolean> => {
    if (!vscode.workspace.isTrusted) return warn('host.markdownExport.untrusted')
    if (operation) return warn('host.markdownExport.busy')
    const source = requestedNote(args, viewType, remoteHost)
    if (!source) return warn('host.markdownExport.noDocument')
    if (!isMarkdownExportSource(source.fsPath)) return warn('host.markdownExport.unsupportedSource')
    const workspaceRoot = vscode.workspace.getWorkspaceFolder(source)?.uri
    if (!workspaceRoot || !belongsToSameHost(workspaceRoot, source, workspaceRoot, remoteHost)) {
      return warn('host.markdownExport.noWorkspace')
    }
    const capturedUri = source.toString()
    const controller = new AbortController()
    operation = controller
    try {
      const currentDocument = () => vscode.workspace.textDocuments.find(item => item.uri.toString() === capturedUri)
      const document = currentDocument() ?? await vscode.workspace.openTextDocument(source)
      const assertReady = () => {
        if (controller.signal.aborted) throw new MarkdownExportWorkflowError('cancelled')
        if (!vscode.workspace.isTrusted) throw new DocumentRefusal('untrusted')
        if (vscode.workspace.getWorkspaceFolder(source)?.uri.toString() !== workspaceRoot.toString()) {
          throw new DocumentRefusal('noWorkspace')
        }
        if ((currentDocument() ?? document).isDirty) throw new DocumentRefusal('dirty')
      }
      assertReady()
      const name = basename(source.fsPath).replace(/\.md$/, '') + '.export.md'
      const destination = await vscode.window.showSaveDialog({
        title: t(TITLE),
        saveLabel: t('host.markdownExport.saveLabel'),
        defaultUri: vscode.Uri.joinPath(source, '..', name),
        filters: { [t('host.markdownExport.markdownFilter')]: ['md', 'markdown'] },
      })
      if (!destination) return false
      assertReady()
      if (!belongsToSameHost(destination, source, workspaceRoot, remoteHost)) {
        return warn('host.markdownExport.differentFileSystem')
      }
      if (!isMarkdownFilePath(destination.fsPath)) return warn('host.markdownExport.invalidDestination')
      if (relative(dirname(source.fsPath), dirname(destination.fsPath))) {
        const proceed = t('host.markdownExport.confirmDifferentFolder')
        if (await vscode.window.showWarningMessage(
          t('host.markdownExport.differentFolder'), { modal: true }, proceed,
        ) !== proceed) return false
        assertReady()
      }

      const settings = readMarkdownExportSettings(settingsService.getSnapshot())
      const result = await withNotification(controller, t(TITLE), onProgress => exportSavedMarkdownNote({
        source: source.fsPath, workspaceRoot: workspaceRoot.fsPath, destination: destination.fsPath, settings,
        signal: controller.signal, beforeRun: assertReady, onCleanupError: log, onProgress,
      }, runNote))
      presentResult(destination, result.warnings)
      return true
    } catch (error) {
      return presentError(error)
    } finally {
      operation = undefined
    }
  })

  async function selectSource(kind: keyof typeof DIRECTORY_COMMANDS, args: unknown[], signal: AbortSignal) {
    const roots = (vscode.workspace.workspaceFolders ?? []).filter(folder => isWorkspaceFile(folder.uri, remoteHost))
    if (!roots.length) throw new DocumentRefusal('noWorkspace')
    // 在弹出多根选择器之前锁定发起 URI，后续焦点切换不改变库范围。
    const tab = vscode.window.tabGroups.activeTabGroup.activeTab?.input
    const origin = args[0] instanceof vscode.Uri ? args[0]
      : tab instanceof vscode.TabInputCustom || tab instanceof vscode.TabInputText ? tab.uri
        : vscode.window.activeTextEditor?.document.uri
    const preferred = origin && vscode.workspace.getWorkspaceFolder(origin)?.uri.toString()
    if (kind === 'workspace') {
      let workspaceRoot = roots[0].uri
      if (roots.length > 1) {
        const items = roots.map(folder => ({
          label: folder.name, uri: folder.uri,
          description: folder.uri.toString() === preferred ? t('host.markdownExport.activeWorkspace') : undefined,
          detail: folder.uri.fsPath,
        }))
        items.sort((left, right) => Number(right.description !== undefined) - Number(left.description !== undefined))
        const picked = await vscode.window.showQuickPick(items, { placeHolder: t('host.markdownExport.chooseWorkspace') })
        if (!picked) return
        workspaceRoot = picked.uri
      }
      const root = workspaceRoot.fsPath
      const vaultRoot = origin && isMarkdownFilePath(origin.fsPath) && containsPath(root, origin.fsPath) &&
        belongsToSameHost(origin, workspaceRoot, workspaceRoot, remoteHost)
        ? await findVaultRoot(dirname(origin.fsPath), root, signal) : root
      const suffix = relative(root, vaultRoot)
      const source = suffix ? vscode.Uri.joinPath(workspaceRoot, ...suffix.split(sep)) : workspaceRoot
      return { source, workspaceRoot, vaultRoot }
    }
    let source: vscode.Uri | undefined
    if (args.length) {
      if (!(args[0] instanceof vscode.Uri)) throw new DocumentRefusal('folderOutsideWorkspace')
      source = args[0]
    } else {
      const defaultUri = roots.find(folder => folder.uri.toString() === preferred)?.uri ?? roots[0].uri
      source = (await vscode.window.showOpenDialog({
        title: t('host.markdownExport.chooseSourceFolder'), defaultUri, openLabel: t('host.markdownExport.selectFolder'),
        canSelectFiles: false, canSelectFolders: true, canSelectMany: false,
      }))?.[0]
    }
    if (!source) return
    const workspaceRoot = vscode.workspace.getWorkspaceFolder(source)?.uri
    if (!workspaceRoot || !belongsToSameHost(source, workspaceRoot, workspaceRoot, remoteHost)) {
      throw new DocumentRefusal('folderOutsideWorkspace')
    }
    const vaultRoot = await findVaultRoot(source.fsPath, workspaceRoot.fsPath, signal)
    return { source, workspaceRoot, vaultRoot }
  }

  const directories = (Object.keys(DIRECTORY_COMMANDS) as (keyof typeof DIRECTORY_COMMANDS)[]).map(kind =>
    vscode.commands.registerCommand(DIRECTORY_COMMANDS[kind], async (...args: unknown[]): Promise<boolean> => {
      if (!vscode.workspace.isTrusted) return warn('host.markdownExport.untrusted')
      if (operation) return warn('host.markdownExport.busy')
      const controller = new AbortController()
      operation = controller
      const title = t('command.markdownExport.' + kind + '.title')
      try {
        const selection = await selectSource(kind, args, controller.signal)
        if (!selection) return false
        const { source, workspaceRoot, vaultRoot } = selection
        const workspaceMember = kind === 'workspace' ? workspaceRoot : source
        const assertReady = () => {
          if (controller.signal.aborted) throw new MarkdownExportWorkflowError('cancelled')
          if (!vscode.workspace.isTrusted) throw new DocumentRefusal('untrusted')
          if (vscode.workspace.getWorkspaceFolder(workspaceMember)?.uri.toString() !== workspaceRoot.toString()) {
            throw new DocumentRefusal(kind === 'folder' ? 'folderOutsideWorkspace' : 'noWorkspace')
          }
        }
        let acceptedSaved = false
        const confirmDirty = async (): Promise<void> => {
          assertReady()
          if (acceptedSaved) return
          const actualVault = await realpath(vaultRoot).catch(() => vaultRoot)
          const dirty = vscode.workspace.textDocuments.filter(doc =>
            doc.isDirty && belongsToSameHost(doc.uri, source, workspaceRoot, remoteHost))
          const paths = await Promise.all(dirty.map(({ uri }) => resolveCanonicalOrAncestor(uri.fsPath)))
          assertReady()
          const count = paths.filter(path => containsPath(actualVault, path)).length
          if (count) {
            const proceed = t('host.markdownExport.confirmSavedVersions')
            const dirtyKey = count === 1 ? 'host.markdownExport.directoryDirtyOne' : 'host.markdownExport.directoryDirty'
            acceptedSaved = await vscode.window.showWarningMessage(
              t(dirtyKey, count === 1 ? undefined : { count }), { modal: true }, proceed,
            ) === proceed
            if (!acceptedSaved) throw new MarkdownExportWorkflowError('cancelled')
          }
        }
        await confirmDirty()
        const destination = (await vscode.window.showOpenDialog({
          title: t('host.markdownExport.chooseDestination'), defaultUri: vscode.Uri.joinPath(workspaceRoot, '..'),
          openLabel: t('host.markdownExport.saveLabel'), canSelectFiles: false, canSelectFolders: true, canSelectMany: false,
        }))?.[0]
        if (!destination) return false
        assertReady()
        if (!belongsToSameHost(destination, source, workspaceRoot, remoteHost)) {
          return warn('host.markdownExport.differentFileSystem')
        }
        const settings = readMarkdownExportSettings(settingsService.getSnapshot())
        const result = await exportSavedMarkdownDirectory({
          startAt: source.fsPath, workspaceRoot: workspaceRoot.fsPath, resolvedVaultRoot: vaultRoot, destinationDir: destination.fsPath, settings,
          signal: controller.signal, beforeRun: assertReady, onCleanupError: log, onFileFailure: event => log(event.message),
          async confirmSubdirectory(name) {
            const proceed = t('host.markdownExport.confirmSubdirectory')
            return await vscode.window.showWarningMessage(
              t('host.markdownExport.createSubdirectory', { name }), { modal: true }, proceed,
            ) === proceed
          },
          async runWithProgress(execute) {
            // 选择输出期间可能新写入未保存编辑；首次确认后不再次打扰。
            await confirmDirty()
            return withNotification(controller, title, execute)
          },
        }, runDirectory)
        presentDirectoryResult(result)
        return true
      } catch (error) {
        return presentError(error, true)
      } finally {
        operation = undefined
      }
    }))

  context.subscriptions.push(
    command,
    ...directories,
    vscode.window.tabGroups.onDidChangeTabGroups(syncMenu),
    vscode.window.tabGroups.onDidChangeTabs(syncMenu),
    vscode.workspace.onDidGrantWorkspaceTrust(syncMenu),
    { dispose() { operation?.abort(); output?.dispose() } },
  )
  syncMenu()
}
