import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { CancellationToken, ExtensionContext, Progress, SaveDialogOptions } from 'vscode'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { TestUri, TestFileTab, TestCustomTab, state, run, createRunner } = vi.hoisted(() => {
  class TestUri {
    constructor(
      readonly fsPath: string,
      readonly scheme = 'file',
      readonly authority = '',
    ) {}
    get path() { return this.fsPath.replaceAll('\\', '/') }
    toString() { return this.scheme + '://' + this.authority + this.path }
  }
  class TestFileTab {
    constructor(readonly uri: TestUri) {}
  }
  class TestCustomTab {
    constructor(readonly uri: TestUri, readonly viewType = 'onegayi.vsidian.editor') {}
  }
  const state = {
    input: undefined as TestFileTab | TestCustomTab | undefined,
    documents: [] as { uri: TestUri; isDirty: boolean }[],
    workspace: undefined as TestUri | undefined,
    remoteName: undefined as string | undefined,
    trusted: true,
    warningAction: undefined as string | undefined,
    cancel: undefined as (() => void) | undefined,
    onTabs: undefined as (() => void) | undefined,
    pick: vi.fn<(_?: SaveDialogOptions) => Promise<TestUri | undefined>>(),
    open: vi.fn(),
    command: vi.fn(),
    context: vi.fn(),
    warn: vi.fn(),
    info: vi.fn(),
    error: vi.fn(),
    log: vi.fn(),
    progress: vi.fn(),
  }
  const run = vi.fn<(input: {
    source: string
    vaultRoot: string
    destination: string
    signal?: AbortSignal
    onProgress?(progress: { completed: number; total: number }): void
  }) => Promise<{ warnings: string[] }>>()
  return { TestUri, TestFileTab, TestCustomTab, state, run, createRunner: vi.fn(() => run) }
})

vi.mock('vscode', () => {
  const noop = () => ({ dispose() {} })
  return {
    TabInputText: TestFileTab, TabInputCustom: TestCustomTab,
    Uri: {
      joinPath: (uri: InstanceType<typeof TestUri>, ...segments: string[]) => new TestUri(join(uri.fsPath, ...segments), uri.scheme, uri.authority),
    },
    ExtensionKind: { UI: 1, Workspace: 2 },
    ProgressLocation: { Notification: 15 },
    env: { get remoteName() { return state.remoteName } },
    workspace: {
      get isTrusted() { return state.trusted },
      get textDocuments() { return state.documents },
      getWorkspaceFolder: () => state.workspace && { uri: state.workspace },
      openTextDocument: state.open,
      onDidGrantWorkspaceTrust: noop,
    },
    window: {
      tabGroups: {
        get activeTabGroup() { return { activeTab: { input: state.input } } },
        onDidChangeTabGroups: noop,
        onDidChangeTabs: (listener: () => void) => { state.onTabs = listener; return noop() },
      },
      createOutputChannel: () => ({ appendLine: state.log, show: vi.fn(), ...noop() }),
      showSaveDialog: state.pick,
      showWarningMessage: state.warn,
      showInformationMessage: state.info,
      showErrorMessage: state.error,
      withProgress: (_: unknown, task: (progress: Progress<{ message?: string; increment?: number }>,
        token: CancellationToken) => Promise<unknown>) => task({ report: state.progress }, {
        isCancellationRequested: false,
        onCancellationRequested: listener => {
          state.cancel = () => listener(undefined)
          return { dispose() { state.cancel = undefined } }
        },
      }),
    },
    commands: {
      registerCommand: state.command,
      executeCommand: state.context,
    },
  }
})

vi.mock('../../src/host/markdownExport/engine', () => ({
  MarkdownExportEngineError: class extends Error {},
  createMarkdownExportRunner: createRunner,
}))

import { registerMarkdownExportCommand } from '../../src/host/markdownExport/command'
import { installLocale } from '../../src/shared/i18n'

const subscriptions: ExtensionContext['subscriptions'] = []
const tempDirs: string[] = []
beforeEach(() => {
  vi.clearAllMocks()
  installLocale('test', {}, { fallback: {} })
  state.trusted = true
  state.remoteName = undefined
  state.warningAction = undefined
  state.warn.mockImplementation(async () => state.warningAction)
  state.info.mockResolvedValue(undefined)
  state.error.mockResolvedValue(undefined)
  state.context.mockResolvedValue(undefined)
  state.command.mockReturnValue({ dispose() {} })
  run.mockImplementation(async input => {
    input.onProgress?.({ completed: 1, total: 1 })
    await writeFile(input.destination, '[Link](Link.md)')
    return { warnings: [] }
  })
})
afterEach(async () => {
  for (const subscription of subscriptions.splice(0)) subscription.dispose()
  for (const dir of tempDirs.splice(0)) await rm(dir, { recursive: true, force: true })
})

async function setup(options?: { remote?: boolean; sourceScheme?: string; folderScheme?: string; uiHost?: boolean }) {
  const root = await mkdtemp(join(tmpdir(), 'vsidian-markdown-export-command-'))
  tempDirs.push(root)
  const scheme = options?.sourceScheme ?? 'file'
  const source = new TestUri(join(root, 'Note.md'), scheme, scheme === 'vscode-remote' ? 'ssh-remote+test' : '')
  const folderScheme = options?.folderScheme ?? scheme
  const remoteAuthority = folderScheme === 'vscode-remote' ? 'ssh-remote+test' : ''
  const dest = new TestUri(join(root, 'Note.export.md'), folderScheme, remoteAuthority)
  const doc = { uri: source, isDirty: false }
  await writeFile(source.fsPath, '[[Link]]')
  state.input = new TestCustomTab(source)
  state.documents = [doc]
  state.workspace = new TestUri(root, folderScheme, remoteAuthority)
  state.open.mockResolvedValue(doc)
  state.pick.mockResolvedValue(dest)
  state.remoteName = options?.remote ? 'ssh-remote' : undefined
  registerMarkdownExportCommand({
    extension: { extensionKind: options?.uiHost ? 1 : 2 },
    extensionPath: root, subscriptions,
  } as ExtensionContext, 'onegayi.vsidian.editor')
  expect(state.command).toHaveBeenCalledWith('onegayi.vsidian.markdownExport.currentDocument', expect.any(Function))
  return { root, source, dest, doc, command: state.command.mock.calls[0]![1] as () => Promise<boolean> }
}

const menuContext = 'vsidianMarkdownExport.canExport'

describe('registerMarkdownExportCommand', () => {
  it('exports a saved note from a Vsidian editor; the title context and save picker are ready', async () => {
    const { root, source, dest, command } = await setup()
    expect(state.context).toHaveBeenLastCalledWith('setContext', menuContext, true)
    expect(await command()).toBe(true)
    expect(createRunner).toHaveBeenCalledWith(root)
    expect(state.pick).toHaveBeenCalledWith(expect.objectContaining({
      defaultUri: dest, title: 'command.markdownExport.currentDocument.title',
    }))
    expect(run).toHaveBeenCalledWith(expect.objectContaining({ source: source.fsPath, vaultRoot: root }))
    expect(await readFile(source.fsPath, 'utf8')).toBe('[[Link]]')
    expect(await readFile(dest.fsPath, 'utf8')).toBe('[Link](Link.md)')
    expect(state.progress).toHaveBeenLastCalledWith(expect.objectContaining({ increment: 100 }))
  })

  it('captures the native Markdown document even if another tab is activated in the save dialog', async () => {
    const { root, source, dest, command } = await setup()
    state.input = new TestFileTab(source)
    state.pick.mockImplementation(async () => {
      state.input = new TestFileTab(new TestUri(join(root, 'Another.md')))
      state.onTabs?.()
      return dest
    })
    expect(await command()).toBe(true)
    expect(run).toHaveBeenCalledWith(expect.objectContaining({ source: source.fsPath }))
  })

  it('rejects a document that is dirty at invocation or becomes dirty before confirming export', async () => {
    const { dest, doc, command } = await setup()
    doc.isDirty = true
    expect(await command()).toBe(false)
    expect(state.pick).not.toHaveBeenCalled()
    doc.isDirty = false
    state.pick.mockImplementation(async () => { doc.isDirty = true; return dest })
    expect(await command()).toBe(false)
    expect(run).not.toHaveBeenCalled()
    expect(state.warn).toHaveBeenLastCalledWith('host.markdownExport.dirty')
  })

  it('does not offer the title action or export in Restricted Mode or from another custom editor', async () => {
    const { source, command } = await setup()
    state.trusted = false
    state.onTabs?.()
    expect(state.context).toHaveBeenLastCalledWith('setContext', menuContext, false)
    expect(await command()).toBe(false)
    expect(state.warn).toHaveBeenLastCalledWith('host.markdownExport.untrusted')
    state.trusted = true
    state.input = new TestCustomTab(source, 'extension.otherEditor')
    state.onTabs?.()
    expect(state.context).toHaveBeenLastCalledWith('setContext', menuContext, false)
    expect(await command()).toBe(false)
    expect(run).not.toHaveBeenCalled()
  })

  it('accepts an SSH server save URI after VS Code transforms it to file; rejects a desktop selection', async () => {
    const { dest, command } = await setup({ remote: true })
    state.pick.mockResolvedValue(new TestUri(dest.fsPath, 'vscode-local'))
    expect(await command()).toBe(false)
    expect(state.warn).toHaveBeenLastCalledWith('host.markdownExport.differentFileSystem')
    expect(run).not.toHaveBeenCalled()
    state.pick.mockResolvedValue(dest)
    expect(await command()).toBe(true)
  })

  it('also accepts same-authority vscode-remote and host file forms, not an explicitly foreign authority', async () => {
    const { root, dest, command } = await setup({ remote: true, sourceScheme: 'vscode-remote' })
    state.pick.mockResolvedValue(new TestUri(dest.fsPath, 'vscode-remote', 'ssh-remote+other'))
    expect(await command()).toBe(false)
    expect(run).not.toHaveBeenCalled()
    state.pick.mockResolvedValue(new TestUri(dest.fsPath))
    expect(await command()).toBe(true)
    state.pick.mockResolvedValue(new TestUri(join(root, 'Copy.export.md'), dest.scheme, dest.authority))
    expect(await command()).toBe(true)
  })

  it('does not interpret a vscode-remote document as a local file in a UI host', async () => {
    const { command } = await setup({ remote: true, sourceScheme: 'vscode-remote', uiHost: true })
    expect(state.context).toHaveBeenLastCalledWith('setContext', menuContext, false)
    expect(await command()).toBe(false)
    expect(state.pick).not.toHaveBeenCalled()
    expect(run).not.toHaveBeenCalled()
  })

  it('warns before moving an export away from the original relative-link context', async () => {
    const { root, command } = await setup()
    const folder = join(root, 'Elsewhere')
    await mkdir(folder)
    const dest = new TestUri(join(folder, 'Note.export.md'))
    state.pick.mockResolvedValue(dest)
    expect(await command()).toBe(false)
    expect(state.warn).toHaveBeenLastCalledWith('host.markdownExport.differentFolder', { modal: true },
      'host.markdownExport.confirmDifferentFolder')
    expect(run).not.toHaveBeenCalled()
    state.warningAction = 'host.markdownExport.confirmDifferentFolder'
    expect(await command()).toBe(true)
  })

  it('does not publish staged content when the process is cancelled after writing it', async () => {
    const { root, command } = await setup()
    run.mockImplementation(async input => {
      await writeFile(input.destination, 'Stage only')
      state.cancel?.()
      return { warnings: [] }
    })
    expect(await command()).toBe(false)
    expect(await readdir(root)).toEqual(['Note.md'])
    expect(state.info).not.toHaveBeenCalled()
    expect(state.error).not.toHaveBeenCalled()
  })


  it('does not run outside a workspace and does not use command arguments to bypass choosing a target', async () => {
    const { dest, command } = await setup()
    const workspace = state.workspace
    state.workspace = undefined
    expect(await command()).toBe(false)
    expect(state.warn).toHaveBeenLastCalledWith('host.markdownExport.noWorkspace')
    expect(state.pick).not.toHaveBeenCalled()
    state.workspace = workspace
    state.pick.mockResolvedValue(undefined)
    const invoke = command as (argument: InstanceType<typeof TestUri>) => Promise<boolean>
    expect(await invoke(dest)).toBe(false)
    expect(state.pick).toHaveBeenCalled()
    expect(run).not.toHaveBeenCalled()
  })

  it('retains warnings in the output channel while reporting a successful export', async () => {
    const { dest, command } = await setup()
    run.mockImplementation(async input => {
      await writeFile(input.destination, 'Converted')
      return { warnings: ['Unresolved link [[Missing]]'] }
    })
    expect(await command()).toBe(true)
    expect(state.warn).toHaveBeenLastCalledWith('host.markdownExport.completedWithWarnings',
      'host.markdownExport.openFile', 'host.markdownExport.showLog')
    expect(state.log).toHaveBeenCalledWith(dest.fsPath)
    expect(state.log).toHaveBeenCalledWith('Unresolved link [[Missing]]')
  })
})
