import { mkdir, mkdtemp, readFile, readdir, rm, rmdir, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, relative, isAbsolute, sep } from 'node:path'
import { Uri, type CancellationToken, type ExtensionContext, type Progress, type SaveDialogOptions } from 'vscode'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { TestUri, TestFileTab, TestCustomTab, state, run, createRunner, runDirectory, createDirectoryRunner } = vi.hoisted(() => {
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
  type TestTab = { input: TestFileTab | TestCustomTab }
  const state = {
    otherGroups: [] as { activeTab: TestTab; tabs: TestTab[] }[],
    input: undefined as TestFileTab | TestCustomTab | undefined,
    editorUri: undefined as TestUri | undefined,
    documents: [] as { uri: TestUri; isDirty: boolean }[],
    workspace: undefined as TestUri | undefined,
    extraRoots: [] as TestUri[],
    settings: {} as Record<string, string | number | boolean>,
    remoteName: undefined as string | undefined,
    trusted: true,
    warningAction: undefined as string | undefined,
    cancel: undefined as (() => void) | undefined,
    onTabs: undefined as (() => void) | undefined,
    pick: vi.fn<(_?: SaveDialogOptions) => Promise<TestUri | undefined>>(),
    writeTable: vi.fn(),
    pickFolder: vi.fn<(_?: unknown) => Promise<TestUri[] | undefined>>(),
    quickPick: vi.fn(),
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
  const runDirectory = vi.fn<(input: { destination: string; startAt: string }) =>
    Promise<{ total: number; written: number; skipped: number; failed: number; warnings: string[] }>>()
  return { TestUri, TestFileTab, TestCustomTab, state, run, createRunner: vi.fn(() => run),
    runDirectory, createDirectoryRunner: vi.fn(() => runDirectory) }
})

vi.mock('vscode', () => {
  const noop = () => ({ dispose() {} })
  const folders = () => [state.workspace, ...state.extraRoots].filter(uri => uri !== undefined)
    .map((uri, i) => ({ uri, name: 'Workspace ' + i, index: i }))
  return {
    TabInputText: TestFileTab, TabInputCustom: TestCustomTab,
    Uri: Object.assign(TestUri, {
      file: (path: string) => new TestUri(path),
      joinPath: (uri: InstanceType<typeof TestUri>, ...segments: string[]) => new TestUri(join(uri.fsPath, ...segments), uri.scheme, uri.authority),
    }),
    ExtensionKind: { UI: 1, Workspace: 2 },
    ColorThemeKind: { Light: 1, Dark: 2, HighContrast: 3, HighContrastLight: 4 },
    ProgressLocation: { Notification: 15 },
    env: { get remoteName() { return state.remoteName } },
    workspace: {
      fs: { writeFile: state.writeTable },
      get isTrusted() { return state.trusted },
      get textDocuments() { return state.documents },
      get workspaceFolders() { return folders() },
      getWorkspaceFolder: (uri: InstanceType<typeof TestUri>) => folders().find(folder => {
        const rel = relative(folder.uri.fsPath, uri.fsPath)
        return !isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep)
      }),
      openTextDocument: state.open,
      onDidGrantWorkspaceTrust: noop,
    },
    window: {
      get activeTextEditor() { return state.editorUri ? { document: { uri: state.editorUri } } : undefined },
      tabGroups: {
        get activeTabGroup() { return { activeTab: { input: state.input } } },
        get all() { return [this.activeTabGroup, ...state.otherGroups] },
        onDidChangeTabGroups: noop,
        onDidChangeTabs: (listener: () => void) => { state.onTabs = listener; return noop() },
      },
      createOutputChannel: () => ({ appendLine: state.log, show: vi.fn(), ...noop() }),
      showSaveDialog: state.pick,
      showOpenDialog: state.pickFolder,
      showQuickPick: state.quickPick,
      activeColorTheme: { kind: 2 },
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

vi.mock('../../src/host/markdownExport/engine', async (importOriginal) => ({
  ...await importOriginal<typeof import('../../src/host/markdownExport/engine')>(),
  createMarkdownExportRunner: createRunner,
  createMarkdownExportDirectoryRunner: createDirectoryRunner,
}))

import { registerMarkdownExportCommand } from '../../src/host/markdownExport/command'
import { createMarkdownExportPort, createTableExportPort } from '../../src/host/textEditorProvider'
import { AddonExportConverterService } from '../../src/host/addons/addonExportConverters'
import { MarkdownExportEngineError } from '../../src/host/markdownExport/engine'
import { MarkdownExportWorkflowError } from '../../src/host/markdownExport/workflow'
import { installLocale } from '../../src/shared/i18n'

const subscriptions: ExtensionContext['subscriptions'] = []
const tempDirs: string[] = []
beforeEach(() => {
  vi.clearAllMocks()
  installLocale('test', {}, { fallback: {} })
  state.otherGroups = []
  state.extraRoots = []
  state.editorUri = undefined
  state.settings = {}
  state.trusted = true
  state.remoteName = undefined
  state.warningAction = undefined
  state.warn.mockImplementation(async () => state.warningAction)
  state.info.mockResolvedValue(undefined)
  state.error.mockResolvedValue(undefined)
  state.context.mockResolvedValue(undefined)
  state.command.mockReturnValue({ dispose() {} })
  state.pickFolder.mockResolvedValue(undefined)
  state.quickPick.mockResolvedValue(undefined)
  runDirectory.mockImplementation(async input => {
    await writeFile(join(input.destination, 'Start.md'), 'Directory export')
    return { total: 1, written: 1, skipped: 0, failed: 0, warnings: [] }
  })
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

async function setup(options?: { remote?: boolean; sourceScheme?: string; folderScheme?: string; uiHost?: boolean; sourceExtension?: '.md' | '.markdown' }) {
  const root = await mkdtemp(join(tmpdir(), 'vsidian-markdown-export-command-'))
  tempDirs.push(root)
  const scheme = options?.sourceScheme ?? 'file'
  const source = new TestUri(join(root, 'Note' + (options?.sourceExtension ?? '.md')), scheme, scheme === 'vscode-remote' ? 'ssh-remote+test' : '')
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
  } as ExtensionContext, 'onegayi.vsidian.editor', {
    getSnapshot: () => state.settings,
  }, new AddonExportConverterService())
  expect(state.command).toHaveBeenCalledWith('onegayi.vsidian.markdownExport.currentDocument', expect.any(Function))
  return { root, source, dest, doc, command: state.command.mock.calls[0]![1] as (...args: unknown[]) => Promise<boolean> }
}

const menuContext = 'vsidianMarkdownExport.canExport'

it('嵌入表格按已绑定的来源另存，保护父笔记和来源笔记，端口失效不回落', async () => {
  const parent = Uri.file('/vault/A.md')
  const source = Uri.file('/vault/sub/B.md')
  const save = createTableExportPort(parent, id => id === 'port-B' ? source : undefined)
  await save('md', 'body', 'stale')
  expect(state.pick).not.toHaveBeenCalled()
  for (const note of [source, parent]) {
    state.pick.mockResolvedValueOnce(note)
    await save('md', 'body', 'port-B')
    expect(state.error).toHaveBeenLastCalledWith('contextMenu.tableExportSource')
  }
  expect(state.writeTable).not.toHaveBeenCalled()
  expect(state.pick.mock.calls[0]![0]?.defaultUri?.path).toBe('/vault/sub/B-table.md')
  const target = Uri.file('/vault/sub/out.md')
  state.pick.mockResolvedValueOnce(target)
  await save('md', 'body', 'port-B')
  expect(state.writeTable).toHaveBeenCalledWith(target, Buffer.from('body'))
})

it.each([
  ['解绑', undefined],
  ['改绑到另一篇笔记', Uri.file('/vault/C.md')],
] as const)('嵌入表格等待另存为期间%s，返回保存路径后不写出旧内容', async (_, next) => {
  let source: Uri | undefined = Uri.file('/vault/B.md')
  const save = createTableExportPort(Uri.file('/vault/A.md'), id => id === 'port-B' ? source : undefined)
  state.pick.mockImplementationOnce(async () => {
    source = next
    return Uri.file('/vault/out.csv')
  })
  await save('csv', 'old,table', 'port-B')
  expect(state.pick).toHaveBeenCalledTimes(1)
  expect(state.writeTable).not.toHaveBeenCalled()
  expect(state.error).not.toHaveBeenCalled()
})

it('表格另存保留远端 URI 与中文，取消和源文同路径都不覆盖笔记', async () => {
  const src = new TestUri('/vault/示例.md', 'vscode-remote', 'ssh-remote+test')
  const save = createTableExportPort(src as unknown as Uri, () => undefined)
  state.pick.mockResolvedValueOnce(undefined).mockResolvedValueOnce(src)
  await save('csv', '中文,内容')
  expect(state.pick.mock.calls[0]![0]?.defaultUri?.toString()).toBe('vscode-remote://ssh-remote+test/vault/示例-table.csv')
  await save('md', 'other')
  expect(state.writeTable).not.toHaveBeenCalled()
  expect(state.error).toHaveBeenCalledWith('contextMenu.tableExportSource')
  for (const format of ['csv', 'tsv', 'md'] as const) {
    const dest = new TestUri('/vault/out.' + format, src.scheme, src.authority)
    state.pick.mockResolvedValueOnce(dest)
    await save(format, '中文\n内容')
    expect(state.writeTable).toHaveBeenLastCalledWith(dest,
      Buffer.from(format === 'md' ? '中文\n内容' : '\uFEFF中文\r\n内容'))
  }
  state.pick.mockResolvedValueOnce(new TestUri('/failed.csv'))
  state.writeTable.mockRejectedValueOnce(new Error('write failed'))
  await save('csv', 'A,B')
  expect(state.error).toHaveBeenLastCalledWith('contextMenu.tableExportFailed')
})

it('passes the panel note to note/workspace commands but no arguments to the folder command', () => {
  const note = Uri.file('/vault/Note.md')
  const exportMarkdown = createMarkdownExportPort(note)
  exportMarkdown('currentDocument')
  exportMarkdown('workspace')
  exportMarkdown('folder')
  expect(state.context.mock.calls).toEqual([
    ['onegayi.vsidian.markdownExport.currentDocument', note],
    ['onegayi.vsidian.markdownExport.workspace', note],
    ['onegayi.vsidian.markdownExport.folder'],
  ])
})

describe('registerMarkdownExportCommand', () => {
  it('uses the clicked split group’s active resource rather than the focused group’s note', async () => {
    const { root, source, dest, command } = await setup()
    const other = new TestUri(join(root, 'In other group.md'))
    const otherDest = new TestUri(join(root, 'In other group.export.md'))
    const tab = { input: new TestCustomTab(other) }
    state.otherGroups = [{ activeTab: tab, tabs: [tab] }]
    state.documents.push({ uri: other, isDirty: false })
    await writeFile(other.fsPath, '[[Other]]')
    state.pick.mockResolvedValue(otherDest)
    expect(await command(new TestUri(other.fsPath))).toBe(true)
    expect(run).toHaveBeenLastCalledWith(expect.objectContaining({ source: other.fsPath }))
    expect(state.pick).toHaveBeenLastCalledWith(expect.objectContaining({ defaultUri: otherDest }))
    expect(await readFile(otherDest.fsPath, 'utf8')).toBe('[Link](Link.md)')

    state.pick.mockResolvedValue(dest)
    expect(await command()).toBe(true)
    expect(run).toHaveBeenLastCalledWith(expect.objectContaining({ source: source.fsPath }))
  })

  it('keeps a valid background title action reachable when the focused group is not Markdown', async () => {
    const { root, source } = await setup()
    const tab = { input: new TestCustomTab(source) }
    state.otherGroups = [{ activeTab: tab, tabs: [tab] }]
    state.input = new TestFileTab(new TestUri(join(root, 'Focused.txt')))
    state.onTabs?.()
    expect(state.context).toHaveBeenLastCalledWith('setContext', menuContext, true)
  })

  it('does not fall back to the focused note for malformed or inactive explicit resources', async () => {
    const { root, command } = await setup()
    const other = { input: new TestFileTab(new TestUri(join(root, 'Other active.md'))) }
    const background = { input: new TestFileTab(new TestUri(join(root, 'Inactive.md'))) }
    state.otherGroups = [{ activeTab: other, tabs: [other, background] }]
    for (const resource of [undefined, 'not a Uri', background.input.uri, new TestUri(join(root, 'Closed.md'))]) {
      expect(await command(resource)).toBe(false)
    }
    expect(state.warn).toHaveBeenLastCalledWith('host.markdownExport.noDocument')
    expect(state.pick).not.toHaveBeenCalled()
    expect(run).not.toHaveBeenCalled()
  })

  it('does not expose a title action, choose a destination, or claim success for a .markdown source', async () => {
    const { dest, command } = await setup({ sourceExtension: '.markdown' })
    expect(await command()).toBe(false)
    expect(state.context).toHaveBeenLastCalledWith('setContext', menuContext, false)
    expect(state.warn).toHaveBeenLastCalledWith('host.markdownExport.unsupportedSource')
    expect(state.pick).not.toHaveBeenCalled()
    expect(run).not.toHaveBeenCalled()
    await expect(readFile(dest.fsPath, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('retains .markdown as a supported destination for a .md source', async () => {
    const { root, command } = await setup()
    const dest = new TestUri(join(root, 'Note.export.markdown'))
    state.pick.mockResolvedValue(dest)
    expect(await command()).toBe(true)
    expect(await readFile(dest.fsPath, 'utf8')).toBe('[Link](Link.md)')
  })

  it('exports a saved note from a Vsidian editor; the title context and save picker are ready', async () => {
    const { root, source, dest, command } = await setup()
    expect(state.context).toHaveBeenLastCalledWith('setContext', menuContext, true)
    expect(await command()).toBe(true)
    expect(createRunner).toHaveBeenCalledWith(root, expect.objectContaining({ converters: expect.any(AddonExportConverterService) }))
    expect(state.pick).toHaveBeenCalledWith(expect.objectContaining({
      defaultUri: dest, title: 'command.markdownExport.currentDocument.title',
    }))
    expect(run).toHaveBeenCalledWith(expect.objectContaining({ source: source.fsPath, vaultRoot: root }))
    expect(await readFile(source.fsPath, 'utf8')).toBe('[[Link]]')
    expect(await readFile(dest.fsPath, 'utf8')).toBe('[Link](Link.md)')
    expect(state.progress).toHaveBeenLastCalledWith(expect.objectContaining({ increment: 100 }))
  })

  it('reads all six saved settings for the captured note', async () => {
    const { command } = await setup()
    state.settings = {
      'markdownExport.comments': 'strip', 'markdownExport.frontmatter': 'never',
      'markdownExport.convertEmbeddedDrawings': false, 'markdownExport.renderMermaid': true,
      'markdownExport.diagramFormat': 'png', 'markdownExport.diagramTheme': 'follow',
    }
    expect(await command()).toBe(true)
    expect(run).toHaveBeenCalledWith(expect.objectContaining({
      settings: { comments: 'strip', frontmatter: 'never', convertEmbeddedDrawings: false, renderMermaid: true,
        diagramFormat: 'png', diagramTheme: 'follow' },
    }))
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
    const { source, dest, command } = await setup()
    const workspace = state.workspace
    state.workspace = undefined
    expect(await command()).toBe(false)
    expect(state.warn).toHaveBeenLastCalledWith('host.markdownExport.noWorkspace')
    expect(state.pick).not.toHaveBeenCalled()
    state.workspace = workspace
    state.pick.mockResolvedValue(undefined)
    expect(await command(source, dest)).toBe(false)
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

  it.each([
    new MarkdownExportWorkflowError('outside-vault', 'Linked.md'),
    new MarkdownExportEngineError('outside-vault', 'Refused', { relativePath: 'Linked.md' }),
  ])('identifies the vault-side path of a link refused by %s', async (error) => {
    const { command } = await setup()
    installLocale('test', { 'host.markdownExport.outsideVault': 'Refused {path}' })
    run.mockRejectedValue(error)
    expect(await command()).toBe(false)
    expect(state.warn).toHaveBeenLastCalledWith('Refused Linked.md')
    expect(state.info).not.toHaveBeenCalled()
  })
})

function directoryCommand(kind: 'workspace' | 'folder'): (...args: unknown[]) => Promise<boolean> {
  const registered = state.command.mock.calls.find(([id]) => id === 'onegayi.vsidian.markdownExport.' + kind)
  expect(registered).toBeDefined()
  return registered![1]
}

async function outputFolder() {
  const folder = await mkdtemp(join(tmpdir(), 'vsidian-markdown-export-target-'))
  tempDirs.push(folder)
  return new TestUri(folder)
}

describe('workspace and folder Markdown export commands', () => {
  it('asks before excluding unsaved changes; only confirmation opens the destination picker', async () => {
    const { doc, root } = await setup()
    const command = directoryCommand('workspace')
    const dest = await outputFolder()
    state.pickFolder.mockResolvedValue([dest])
    doc.isDirty = true
    expect(await command()).toBe(false)
    expect(state.pickFolder).not.toHaveBeenCalled()
    expect(runDirectory).not.toHaveBeenCalled()
    state.warningAction = 'host.markdownExport.confirmSavedVersions'
    expect(await command()).toBe(true)
    expect(state.quickPick).not.toHaveBeenCalled()
    expect(runDirectory).toHaveBeenCalledWith(expect.objectContaining({ startAt: root, vaultRoot: root }))
    expect(await readFile(join(dest.fsPath, 'Start.md'), 'utf8')).toBe('Directory export')
    expect(doc.isDirty).toBe(true)
  })

  it('puts the active document root first in the multi-root picker, and exports the chosen root', async () => {
    const { root } = await setup()
    const active = await outputFolder()
    const dest = await outputFolder()
    state.extraRoots.push(active)
    state.input = new TestFileTab(new TestUri(join(active.fsPath, 'Active.md')))
    state.pickFolder.mockResolvedValue([dest])
    state.quickPick.mockImplementation(async (items: { uri: InstanceType<typeof TestUri>; description?: string }[]) => {
      expect(items.map(item => item.uri.fsPath)).toEqual([active.fsPath, root])
      expect(items[0].description).toBe('host.markdownExport.activeWorkspace')
      return items[1]
    })
    expect(await directoryCommand('workspace')()).toBe(true)
    expect(runDirectory).toHaveBeenCalledWith(expect.objectContaining({ startAt: root }))
  })

  it.each(['active tab', 'command URI', 'active text editor'] as const)(
    'exports only the nested vault of the captured workspace invocation (%s)', async origin => {
      const { root, source } = await setup()
      const other = await outputFolder()
      const dest = await outputFolder()
      state.extraRoots.push(other)
      const vault = join(root, 'subvault')
      const topics = join(vault, 'topics')
      const active = new TestUri(join(topics, 'Active.md'))
      await mkdir(join(vault, '.obsidian'), { recursive: true })
      await mkdir(topics)
      await mkdir(join(root, 'sibling'))
      await writeFile(active.fsPath, 'Active note')
      state.input = origin === 'active tab' ? new TestFileTab(active) : origin === 'command URI'
        ? new TestFileTab(new TestUri(join(other.fsPath, 'Other.md'))) : undefined
      if (origin === 'active text editor') state.editorUri = active
      state.quickPick.mockImplementation(async items => {
        expect(items[0].uri.fsPath).toBe(root)
        state.input = new TestFileTab(source)
        state.editorUri = undefined
        return items[0]
      })
      state.pickFolder.mockResolvedValue([dest])
      const command = directoryCommand('workspace')
      expect(await (origin === 'command URI' ? command(active) : command())).toBe(true)
      expect(runDirectory).toHaveBeenCalledWith(expect.objectContaining({ startAt: vault, vaultRoot: vault }))
    },
  )

  it('confirms the use of saved versions when a sibling folder within the vault has a dirty note', async () => {
    const { root } = await setup()
    const vault = join(root, 'vault')
    const folder = new TestUri(join(vault, 'sub'))
    const shared = join(vault, 'shared')
    await mkdir(join(vault, '.obsidian'), { recursive: true })
    await mkdir(folder.fsPath)
    await mkdir(shared)
    const note = new TestUri(join(shared, 'Note.md'))
    await writeFile(note.fsPath, 'Saved version')
    state.documents.push({ uri: note, isDirty: true }, { uri: new TestUri(join(root, 'Elsewhere.md')), isDirty: true })
    const dest = await outputFolder()
    state.pickFolder.mockResolvedValue([dest])
    installLocale('test', { 'host.markdownExport.directoryDirtyOne': 'Dirty document: 1' }, { fallback: {} })
    const command = directoryCommand('folder')
    expect(await command(folder)).toBe(false)
    expect(state.warn).toHaveBeenCalledExactlyOnceWith('Dirty document: 1', { modal: true }, 'host.markdownExport.confirmSavedVersions')
    expect(state.pickFolder).not.toHaveBeenCalled()
    expect(runDirectory).not.toHaveBeenCalled()
    state.warningAction = 'host.markdownExport.confirmSavedVersions'
    expect(await command(folder)).toBe(true)
    expect(runDirectory).toHaveBeenCalledWith(expect.objectContaining({ startAt: folder.fsPath, vaultRoot: vault }))
    expect(state.documents.find(doc => doc.uri === note)?.isDirty).toBe(true)
  })

  it('finds a dirty note opened at its real path when the source vault was selected through a directory alias', async () => {
    const { root } = await setup()
    const vault = join(root, 'vault')
    const alias = join(root, 'vault-link')
    const folder = join(vault, 'Topics')
    const note = new TestUri(join(vault, 'Shared.md'))
    await mkdir(join(vault, '.obsidian'), { recursive: true })
    await mkdir(folder)
    await writeFile(note.fsPath, 'Saved version')
    await symlink(vault, alias, process.platform === 'win32' ? 'junction' : 'dir')
    state.documents.push({ uri: note, isDirty: true })
    const dest = await outputFolder()
    state.pickFolder.mockResolvedValue([dest])
    installLocale('test', { 'host.markdownExport.directoryDirtyOne': 'Dirty document: 1' }, { fallback: {} })
    const command = directoryCommand('folder')
    const selected = new TestUri(join(alias, 'Topics'))

    expect(await command(selected)).toBe(false)
    expect(state.warn).toHaveBeenCalledExactlyOnceWith('Dirty document: 1', { modal: true }, 'host.markdownExport.confirmSavedVersions')
    expect(state.pickFolder).not.toHaveBeenCalled()
    expect(runDirectory).not.toHaveBeenCalled()
    state.warningAction = 'host.markdownExport.confirmSavedVersions'
    expect(await command(selected)).toBe(true)
    expect(runDirectory).toHaveBeenCalledWith(expect.objectContaining({ startAt: folder, vaultRoot: vault }))
  })

  it('finds a dirty note opened through a vault alias after the note and its parent vanish from disk', async () => {
    const { root } = await setup()
    const vault = join(root, 'vault')
    const alias = join(root, 'vault-link')
    const folder = new TestUri(join(vault, 'Topics'))
    const shared = join(vault, 'Shared')
    const note = new TestUri(join(alias, 'Shared', 'Note.md'))
    await mkdir(join(vault, '.obsidian'), { recursive: true })
    await mkdir(folder.fsPath)
    await mkdir(shared)
    await symlink(vault, alias, process.platform === 'win32' ? 'junction' : 'dir')
    await writeFile(note.fsPath, 'Saved version')
    state.documents.push({ uri: note, isDirty: true })
    await rm(note.fsPath)
    await rmdir(shared)
    state.pickFolder.mockResolvedValue([await outputFolder()])
    installLocale('test', { 'host.markdownExport.directoryDirtyOne': 'Dirty document: 1' }, { fallback: {} })

    expect(await directoryCommand('folder')(folder)).toBe(false)
    expect(state.warn).toHaveBeenCalledExactlyOnceWith('Dirty document: 1', { modal: true }, 'host.markdownExport.confirmSavedVersions')
    expect(state.pickFolder).not.toHaveBeenCalled()
    expect(runDirectory).not.toHaveBeenCalled()
  })

  it('uses plural dirty confirmation, distinguishes workspace refusal causes, and localizes addon fault phase', async () => {
    const { root } = await setup()
    const folder = new TestUri(join(root, 'Topics'))
    await mkdir(folder.fsPath)
    state.documents.push(
      { uri: new TestUri(join(root, 'One.md')), isDirty: true },
      { uri: new TestUri(join(root, 'Two.md')), isDirty: true },
    )
    installLocale('test', {
      'host.markdownExport.directoryDirty': 'Dirty documents: {count}',
      'host.markdownExport.addonFault': '{addon} failed while {phase}',
      'host.markdownExport.addonFaultPhaseCreateSession': 'starting',
    }, { fallback: {} })
    expect(await directoryCommand('folder')(folder)).toBe(false)
    expect(state.warn).toHaveBeenLastCalledWith('Dirty documents: 2', { modal: true }, 'host.markdownExport.confirmSavedVersions')

    expect(await directoryCommand('folder')(new TestUri(join(root, '..', 'Outside')))).toBe(false)
    expect(state.warn).toHaveBeenLastCalledWith('host.markdownExport.folderOutsideWorkspace')

    state.workspace = undefined
    expect(await directoryCommand('workspace')()).toBe(false)
    expect(state.warn).toHaveBeenLastCalledWith('host.markdownExport.directoryNoWorkspace')

    const services = (createRunner.mock.calls.at(-1) as unknown[] | undefined)?.[1] as {
      reportAddonFault(addon: string, phase: 'createSession', error: unknown): void
    }
    services.reportAddonFault('test.addon', 'createSession', new Error('boom'))
    expect(state.log).toHaveBeenCalledWith('test.addon failed while starting')
  })

  it.each([false, true])('offers to open the published folder only on the local host (remote: %s)', async remote => {
    await setup({ remote })
    const dest = await outputFolder()
    state.pickFolder.mockResolvedValue([dest])
    state.info.mockResolvedValue('host.markdownExport.openFolder')
    expect(await directoryCommand('workspace')()).toBe(true)
    const actions = remote ? ['host.markdownExport.showLog'] : ['host.markdownExport.openFolder', 'host.markdownExport.showLog']
    expect(state.info).toHaveBeenCalledExactlyOnceWith('host.markdownExport.directoryCompleted', ...actions)
    if (remote) expect(state.context).not.toHaveBeenCalledWith('revealFileInOS', expect.anything())
    else expect(state.context).toHaveBeenCalledWith('revealFileInOS', dest)
  })

  it('takes a sidebar/explorer URI directly; otherwise picks the source folder before the destination', async () => {
    const { root } = await setup()
    const folder = new TestUri(join(root, 'Topics'))
    await mkdir(folder.fsPath)
    const dest = await outputFolder()
    state.pickFolder.mockResolvedValue([dest])
    const command = directoryCommand('folder')
    expect(await command(folder)).toBe(true)
    expect(state.pickFolder).toHaveBeenCalledTimes(1)
    expect(runDirectory).toHaveBeenCalledWith(expect.objectContaining({ startAt: folder.fsPath }))
    const other = await outputFolder()
    state.pickFolder.mockResolvedValueOnce([folder]).mockResolvedValueOnce([other])
    expect(await command()).toBe(true)
    expect(state.pickFolder).toHaveBeenCalledTimes(3)
    expect(state.pickFolder).toHaveBeenNthCalledWith(2, expect.objectContaining({
      defaultUri: state.workspace, canSelectFiles: false, canSelectFolders: true,
    }))
    expect(await readFile(join(other.fsPath, 'Start.md'), 'utf8')).toBe('Directory export')
  })

  it('blocks another export while the directory picker is open and rejects an inside-vault destination', async () => {
    const { command, root } = await setup()
    let picked!: (value: InstanceType<typeof TestUri>[]) => void
    const picker = new Promise<InstanceType<typeof TestUri>[]>(resolve => { picked = resolve })
    state.pickFolder.mockReturnValueOnce(picker)
    const inFlight = directoryCommand('workspace')()
    await vi.waitFor(() => expect(state.pickFolder).toHaveBeenCalled())
    expect(await command()).toBe(false)
    expect(state.warn).toHaveBeenLastCalledWith('host.markdownExport.busy')
    picked([new TestUri(root)])
    expect(await inFlight).toBe(false)
    expect(state.warn).toHaveBeenLastCalledWith('host.markdownExport.destinationInsideSource')
    expect(runDirectory).not.toHaveBeenCalled()
  })
})
