import { basename, dirname, relative } from 'node:path'
import * as vscode from 'vscode'
import { t, type MessageParams } from '../../shared/i18n'
import { isMarkdownFilePath } from '../../shared/pdfExportBatch'
import { createMarkdownExportRunner, MarkdownExportEngineError } from './engine'
import { exportSavedMarkdownNote, isMarkdownExportSource, MarkdownExportWorkflowError } from './workflow'

const COMMAND = 'onegayi.vsidian.markdownExport.currentDocument'
const CAN_EXPORT = 'vsidianMarkdownExport.canExport'
const TITLE = 'command.markdownExport.currentDocument.title'

type Refusal = 'untrusted' | 'noWorkspace' | 'dirty'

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

export function registerMarkdownExportCommand(context: vscode.ExtensionContext, viewType: string): void {
  // remoteName 也会在远端窗口的本机 UI 宿主上赋值；只有 Workspace
  // 扩展宿主才有资格用 Node fs 访问服务器上的文件。
  const remoteHost = !!vscode.env.remoteName && context.extension.extensionKind === vscode.ExtensionKind.Workspace
  let operation: AbortController | undefined
  let output: vscode.OutputChannel | undefined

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

  function presentError(error: unknown): false {
    if (error instanceof DocumentRefusal) return warn('host.markdownExport.' + error.code)
    if (error instanceof MarkdownExportWorkflowError) {
      if (error.code === 'cancelled') return false
      if (error.code === 'outside-vault') return warnOutsideVault(error.relativePath)
      return warn({
        'invalid-source': 'host.markdownExport.sourceMissing',
        'unsupported-source': 'host.markdownExport.unsupportedSource',
        'invalid-destination': 'host.markdownExport.invalidDestination',
        'output-exists': 'host.markdownExport.destinationExists',
      }[error.code])
    }
    if (error instanceof MarkdownExportEngineError) {
      if (error.code === 'cancelled') return false
      if (error.code === 'outside-vault') return warnOutsideVault(error.relativePath)
    }
    log(error)
    const showLog = t('host.markdownExport.showLog')
    const notice = error instanceof MarkdownExportEngineError && error.code === 'skipped'
      ? vscode.window.showWarningMessage(t('host.markdownExport.skipped'), showLog)
      : vscode.window.showErrorMessage(t(
        error instanceof MarkdownExportEngineError && error.code === 'engine-unavailable'
          ? 'host.markdownExport.engineUnavailable'
          : 'host.markdownExport.failed',
      ), showLog)
    void notice.then(action => { if (action === showLog) getLog().show(true) })
    return false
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

      const result = await vscode.window.withProgress({
        location: vscode.ProgressLocation.Notification,
        title: t(TITLE),
        cancellable: true,
      }, async (progress, token) => {
        const cancellation = token.onCancellationRequested(() => controller.abort())
        try {
          if (token.isCancellationRequested) controller.abort()
          let reported = 0
          return await exportSavedMarkdownNote({
            source: source.fsPath,
            workspaceRoot: workspaceRoot.fsPath,
            destination: destination.fsPath,
            signal: controller.signal,
            beforeRun: assertReady,
            onCleanupError: log,
            onProgress: ({ completed, total }) => {
              const percent = total > 0 ? Math.min(100, 100 * completed / total) : 0
              const increment = Math.max(0, percent - reported)
              reported += increment
              progress.report({ increment, message: t('host.markdownExport.progress', { completed, total }) })
            },
          }, createMarkdownExportRunner(context.extensionPath))
        } finally {
          cancellation.dispose()
        }
      })
      presentResult(destination, result.warnings)
      return true
    } catch (error) {
      return presentError(error)
    } finally {
      operation = undefined
    }
  })

  context.subscriptions.push(
    command,
    vscode.window.tabGroups.onDidChangeTabGroups(syncMenu),
    vscode.window.tabGroups.onDidChangeTabs(syncMenu),
    vscode.workspace.onDidGrantWorkspaceTrust(syncMenu),
    { dispose() { operation?.abort(); output?.dispose() } },
  )
  syncMenu()
}
