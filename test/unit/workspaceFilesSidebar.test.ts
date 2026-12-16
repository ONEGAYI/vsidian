import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import * as childProcess from 'node:child_process'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const mock = vi.hoisted(() => ({
  readDirectory: vi.fn(), stat: vi.fn(), realpath: vi.fn(), createDirectory: vi.fn(), remove: vi.fn(),
  applyEdit: vi.fn(), createFile: vi.fn(), renameFile: vi.fn(), open: vi.fn(),
  showInputBox: vi.fn(), showQuickPick: vi.fn(), warn: vi.fn(), error: vi.fn(),
  textDocuments: [] as Array<{ uri: unknown; isDirty: boolean; save?: () => Promise<boolean> }>,
  notebookDocuments: [] as Array<{ uri: unknown; isDirty: boolean }>,
  watchCreate: vi.fn(), watchDelete: vi.fn(),
  mediaProvider: vi.fn(), readFile: vi.fn(),
  extraRoots: [] as string[],
  extraRootAuthorities: new Map<string, string>(),
  rootScheme: 'file',
  rootAuthority: '',
  remoteName: undefined as string | undefined,
  filesEnableTrash: true,
  untrackedMode: 'mixed',
  statusLimit: 10000,
  postCommitCommand: 'none',
  tabGroups: [] as unknown[],
  showNotebook: vi.fn(), closeTab: vi.fn(),
  trusted: false,
  git: vi.fn(),
}))

// 将只读的 ESM 导出转为可在单个用例中监听的属性，仍调用原始 Git。
vi.mock('node:child_process', async (original) => ({ ...await original<typeof import('node:child_process')>() }))

vi.mock('node:fs/promises', async (original) => ({
  ...await original<typeof import('node:fs/promises')>(),
  realpath: mock.realpath,
}))

vi.mock('vscode', async () => {
  const path = (await import('node:path')).posix
  const uri = (path: string, scheme = 'file', authority = scheme === mock.rootScheme ? mock.rootAuthority : '') =>
    ({ path, fsPath: path, scheme, authority, toString: () => `${scheme}://${authority}${path}` })
  const disposable = () => ({ dispose() {} })
  class FileSystemError extends Error {
    readonly code: string
    constructor(code: string) { super(code); this.code = code }
    static Unavailable() { return new FileSystemError('Unavailable') }
    static FileNotFound() { return new FileSystemError('FileNotFound') }
  }
  const folders = () => ['/notes', ...mock.extraRoots].map((path, index) => ({
    name: path.slice(1), uri: uri(path, mock.rootScheme, mock.extraRootAuthorities.get(path)), index,
  }))
  return {
    Uri: {
      file: uri,
      from: (value: { path: string; scheme: string }) => uri(value.path, value.scheme),
      joinPath: (base: { path: string; scheme: string; authority: string }, ...parts: string[]) =>
        uri(path.join(base.path, ...parts), base.scheme, base.authority),
    },
    FileSystemError,
    FileType: { File: 1, Directory: 2, SymbolicLink: 64 },
    ExtensionKind: { UI: 1, Workspace: 2 },
    ViewColumn: { Active: -1, Beside: -2 },
    extensions: { getExtension: mock.git, onDidChange: disposable },
    env: { get remoteName() { return mock.remoteName } },
    Disposable: { from: (...items: vscode.Disposable[]) => ({ dispose: () => items.forEach(item => item?.dispose()) }) },
    EventEmitter: class { event = disposable; dispose() {} },
    WorkspaceEdit: class { createFile = mock.createFile; renameFile = mock.renameFile },
    TabInputText: class {},
    TabInputCustom: class { constructor(readonly uri: unknown, readonly viewType: string) {} },
    TabInputNotebook: class { constructor(readonly uri: unknown, readonly notebookType: string) {} },
    workspace: {
      get isTrusted() { return mock.trusted },
      get workspaceFolders() { return folders() },
      getWorkspaceFolder: ({ path, scheme, authority }: { path: string; scheme: string; authority: string }) => folders().reverse().find(folder =>
        scheme === folder.uri.scheme && authority === folder.uri.authority &&
        (path === folder.uri.path || path.startsWith(`${folder.uri.path}/`))),
      getConfiguration: (section?: string) => ({ get: (key: string, fallback?: unknown) => {
        const name = section ? `${section}.${key}` : key
        if (name === 'git.untrackedChanges') return mock.untrackedMode
        if (name === 'git.statusLimit') return mock.statusLimit
        if (name === 'git.postCommitCommand') return mock.postCommitCommand
        return name === 'files.enableTrash' ? mock.filesEnableTrash : fallback
      } }),
      asRelativePath: ({ path }: { path: string }) => path.replace('/notes/', ''),
      fs: { readDirectory: mock.readDirectory, stat: mock.stat, createDirectory: mock.createDirectory, delete: mock.remove,
        readFile: mock.readFile,
        isWritableFileSystem: (scheme: string) => scheme === mock.rootScheme },
      applyEdit: mock.applyEdit,
      textDocuments: mock.textDocuments,
      notebookDocuments: mock.notebookDocuments,
      onDidChangeWorkspaceFolders: disposable,
      onDidGrantWorkspaceTrust: disposable,
      registerFileSystemProvider: mock.mediaProvider,
      createFileSystemWatcher: () => ({ ...disposable(), onDidCreate: mock.watchCreate, onDidDelete: mock.watchDelete }),
    },
    window: {
      tabGroups: { all: mock.tabGroups, onDidChangeTabGroups: disposable, onDidChangeTabs: disposable, close: mock.closeTab },
      showNotebookDocument: mock.showNotebook,
      showInputBox: mock.showInputBox, showQuickPick: mock.showQuickPick,
      showWarningMessage: mock.warn, showErrorMessage: mock.error,
    },
    commands: { executeCommand: mock.open },
  }
})

import * as vscode from 'vscode'
import { WorkspaceFilesSidebar } from '../../src/host/workspaceFilesSidebar'
import { WorkspaceFileGit } from '../../src/host/workspaceFileGit'
import { openChange, openHistory } from '../../src/host/gitActions'
import * as history from '../../src/host/gitHistory'
import type { Change, GitApi } from '../../src/host/workspaceFileGit'
import { previewSourceImagePaths } from '../../src/host/previewSourceImages'
import type { HostToWebview, WorkspaceFilesSnapshot } from '../../src/shared/protocol'
import { isHostToWebview, isWebviewToHost } from '../../src/shared/protocol'

const files = new Map<string, number>()
const fileType = vscode.FileType.File
const dirType = vscode.FileType.Directory
const makeUri = vscode.Uri.file
const matchingUri = (path: string) => expect.objectContaining({ path, scheme: 'file' })
const initial: { open: boolean; layout?: unknown } = { open: false }
const update = vi.fn()
const makeSidebar = (hostKind = vscode.ExtensionKind.UI) => new WorkspaceFilesSidebar(
  { get: (key: string) => key === 'vsidian.workspaceFiles.open' ? initial.open : initial.layout, update } as unknown as vscode.Memento, hostKind,
)
let sidebar: WorkspaceFilesSidebar
let created: (uri: vscode.Uri) => void
let deleted: (uri: vscode.Uri) => void

beforeEach(() => {
  vi.resetAllMocks()
  mock.textDocuments.length = 0
  mock.notebookDocuments.length = 0
  mock.extraRoots.length = 0
  mock.extraRootAuthorities.clear()
  mock.rootScheme = 'file'
  mock.rootAuthority = ''
  mock.remoteName = undefined
  mock.trusted = false
  mock.filesEnableTrash = true
  mock.untrackedMode = 'mixed'
  mock.statusLimit = 10000
  mock.postCommitCommand = 'none'
  mock.tabGroups.length = 0
  files.clear()
  for (const [path, type] of Object.entries({ '/notes': dirType, '/notes/start.md': fileType,
    '/notes/drafts': dirType, '/notes/drafts/old.md': fileType, '/notes/escape': dirType | vscode.FileType.SymbolicLink,
    '/notes/.git': dirType })) files.set(path, type)
  mock.stat.mockImplementation(async (uri: vscode.Uri) => {
    const type = files.get(uri.path)
    if (type === undefined) throw vscode.FileSystemError.FileNotFound(uri)
    return { type }
  })
  mock.realpath.mockImplementation(async (path: string) => path)
  mock.readDirectory.mockImplementation(async (uri: vscode.Uri) => {
    const prefix = `${uri.path}/`
    return [...files].flatMap(([path, type]) => {
      const name = path.slice(prefix.length)
      return path.startsWith(prefix) && !name.includes('/') ? [[name, type]] : []
    })
  })
  mock.watchCreate.mockImplementation(callback => { created = callback; return { dispose() {} } })
  mock.watchDelete.mockImplementation(callback => { deleted = callback; return { dispose() {} } })
  mock.applyEdit.mockResolvedValue(true)
  initial.open = false
  initial.layout = undefined
  update.mockReset()
  sidebar = makeSidebar()
})

afterEach(() => { sidebar.dispose(); vi.restoreAllMocks() })

function mount(document: string | vscode.Uri = '/notes/start.md') {
  let snapshot: WorkspaceFilesSnapshot | undefined
  let preview: Extract<HostToWebview, { kind: 'workspaceFiles.commitPreview' }> | undefined
  let layout: Extract<HostToWebview, { kind: 'workspaceFiles.layout' }>['layout'] | undefined
  let active = true
  let visible = true
  let column = 2
  const panel = {
    get active() { return active }, get visible() { return visible }, get viewColumn() { return column },
    webview: { postMessage: (message: HostToWebview) => {
      if (message.kind === 'workspaceFiles.snapshot') snapshot = message
      if (message.kind === 'workspaceFiles.commitPreview') preview = message
      if (message.kind === 'workspaceFiles.layout') layout = message.layout
    } },
  } as unknown as vscode.WebviewPanel
  const client = sidebar.attach(typeof document === 'string' ? makeUri(document) : document, panel)
  const ready = () => client.ready(message => { void panel.webview.postMessage(message) })
  ready()
  async function loaded() {
    return vi.waitFor(() => {
      expect(snapshot).toMatchObject({ open: true, loading: false })
      return snapshot!
    })
  }
  return { ...client, ready, loaded, snapshot: () => snapshot, preview: () => preview, layout: () => layout, setActive: (value: boolean) => { active = value },
    setVisible: (value: boolean) => { visible = value; client.viewChanged() },
    setColumn: (value: number) => { column = value },
    id: async (name: string) => (await loaded()).entries.find(entry => entry.name === name)!.id }
}

it('记住两个独立尺寸；提交只刷新布局，新面板及新宿主读回同一工作区状态', async () => {
  initial.open = true
  initial.layout = { width: 330, openedHeight: null }
  update.mockImplementation((key, value) => { if (key === 'vsidian.workspaceFiles.layout') initial.layout = value })
  sidebar = makeSidebar()
  const client = mount()
  const before = await client.loaded()
  expect(client.layout()).toEqual({ width: 330, openedHeight: null })
  client.request({ kind: 'workspaceFiles.resize', dimension: 'openedHeight', value: 126 })
  client.request({ kind: 'workspaceFiles.resize', dimension: 'width', value: 412 })
  expect(client.layout()).toEqual({ width: 412, openedHeight: 126 })
  expect(client.snapshot()).toBe(before)
  expect(mock.readDirectory).toHaveBeenCalledTimes(1)
  const loadedLater = mount('/notes/drafts/old.md')
  expect(loadedLater.layout()).toEqual({ width: 412, openedHeight: 126 })
  client.request({ kind: 'workspaceFiles.resize', dimension: 'openedHeight', value: null })
  expect(loadedLater.layout()).toEqual({ width: 412, openedHeight: null })
  sidebar.dispose()
  sidebar = makeSidebar()
  expect(mount().layout()).toEqual({ width: 412, openedHeight: null })
})

it('移动只用快照 ID，走 VS Code 文件重命名且展开落点，可再移回工作区根', async () => {
  const client = mount()
  client.request({ kind: 'workspaceFiles.toggle' })
  const startId = await client.id('start.md')
  const root = await client.id('notes')
  const drafts = await client.id('drafts')
  mock.renameFile.mockImplementation((from, to) => {
    files.delete(from.path)
    files.set(to.path, fileType)
  })

  client.request({ kind: 'workspaceFiles.move', id: startId, directoryId: drafts })
  await vi.waitFor(() => expect(client.snapshot()?.entries.find(row => row.name === 'start.md')).toMatchObject({ level: 2 }))
  expect(mock.renameFile).toHaveBeenCalledWith(matchingUri('/notes/start.md'), matchingUri('/notes/drafts/start.md'), { overwrite: false })
  expect(mock.applyEdit).toHaveBeenCalledTimes(1)
  const moved = await client.id('start.md')
  expect(moved).not.toBe(startId)
  client.request({ kind: 'workspaceFiles.move', id: moved, directoryId: root })
  await vi.waitFor(() => expect(client.snapshot()?.entries.find(row => row.name === 'start.md')).toMatchObject({ level: 1 }))
  expect(mock.renameFile).toHaveBeenLastCalledWith(matchingUri('/notes/drafts/start.md'), matchingUri('/notes/start.md'), { overwrite: false })
  expect(mock.open).not.toHaveBeenCalled()
})

it.each(['同名目标', '目标变成符号链接', '查重时目标变成符号链接'])('拖放遇到%s时不应用文件改动', async conflict => {
  const client = mount()
  client.request({ kind: 'workspaceFiles.toggle' })
  const id = await client.id('start.md')
  const directoryId = await client.id('drafts')
  if (conflict === '同名目标') files.set('/notes/drafts/start.md', fileType)
  else if (conflict === '目标变成符号链接') files.set('/notes/drafts', dirType | vscode.FileType.SymbolicLink)
  else {
    const stat = mock.stat.getMockImplementation()!
    mock.stat.mockImplementation(async (uri: vscode.Uri) => {
      if (uri.path === '/notes/drafts/start.md') files.set('/notes/drafts', dirType | vscode.FileType.SymbolicLink)
      return stat(uri)
    })
  }
  client.request({ kind: 'workspaceFiles.move', id, directoryId })
  await vi.waitFor(() => expect(mock.error).toHaveBeenCalledTimes(1))
  expect(mock.renameFile).not.toHaveBeenCalled()
  expect(files.get('/notes/start.md')).toBe(fileType)
})

it('拖放不接受根目录源、文件目的地、原目录或不在本面板快照中的 ID', async () => {
  const client = mount()
  client.request({ kind: 'workspaceFiles.toggle' })
  const id = await client.id('start.md')
  const dir = await client.id('drafts')
  const root = await client.id('notes')
  mock.stat.mockClear()
  for (const [from, to] of [[root, dir], [dir, root], [id, id], [id, root], [id, '/notes/drafts'], ['/notes/start.md', dir]]) {
    client.request({ kind: 'workspaceFiles.move', id: from!, directoryId: to! })
    await Promise.resolve()
    await Promise.resolve()
  }
  expect(mock.renameFile).not.toHaveBeenCalled()
  expect(mock.stat).not.toHaveBeenCalled()
})

it('移动整个展开目录只提交一次 rename，保留子树展开并拒绝自身及后代', async () => {
  files.set('/notes/drafts/sub', dirType)
  files.set('/notes/archive', dirType)
  const client = mount('/notes/drafts/old.md')
  client.request({ kind: 'workspaceFiles.toggle' })
  const id = await client.id('drafts')
  for (const directoryId of [id, await client.id('sub')]) {
    client.request({ kind: 'workspaceFiles.move', id, directoryId })
    await new Promise(resolve => setTimeout(resolve, 0))
  }
  expect(mock.renameFile).not.toHaveBeenCalled()
  mock.renameFile.mockImplementation(() => {
    for (const [path, type] of [...files]) {
      if (!path.startsWith('/notes/drafts')) continue
      files.delete(path)
      files.set(path.replace('/notes/', '/notes/archive/'), type)
    }
  })
  client.request({ kind: 'workspaceFiles.move', id, directoryId: await client.id('archive') })
  await vi.waitFor(() => expect(mock.applyEdit).toHaveBeenCalledOnce())
  expect(mock.renameFile).toHaveBeenCalledWith(matchingUri('/notes/drafts'), matchingUri('/notes/archive/drafts'), { overwrite: false })
  await vi.waitFor(() => expect(client.snapshot()?.entries.find(row => row.name === 'old.md')?.level).toBe(3))
})

it.each(['同名', '源变成链接', '包含真实根'])('移动文件夹前复核%s', async reason => {
  files.set('/notes/archive', dirType)
  const client = mount()
  client.request({ kind: 'workspaceFiles.toggle' })
  const id = await client.id('drafts')
  const directoryId = await client.id('archive')
  if (reason === '同名') files.set('/notes/archive/drafts', dirType)
  if (reason === '源变成链接') files.set('/notes/drafts', dirType | vscode.FileType.SymbolicLink)
  if (reason === '包含真实根') {
    mock.extraRoots.push('/alias')
    mock.realpath.mockImplementation(async path => path === '/alias' ? '/notes/drafts/sub' : path)
  }
  client.request({ kind: 'workspaceFiles.move', id, directoryId })
  await new Promise(resolve => setTimeout(resolve, 10))
  expect(mock.applyEdit).not.toHaveBeenCalled()
  expect(mock.renameFile).not.toHaveBeenCalled()
})

function scmFixture() {
  mock.trusted = true
  const event = () => ({ dispose() {} })
  const repositories = ['/notes', '/notes/sub'].map(path => ({
    rootUri: makeUri(path), inputBox: { value: '' }, status: vi.fn(async () => {}),
    indexObject: 'original',
    getRefs: vi.fn(async () => [{ type: 0, name: 'feature', commit: 'a'.repeat(40) }]),
    state: {
      onDidChange: event, HEAD: { name: 'main', commit: 'b'.repeat(40) }, refs: [], remotes: [], mergeChanges: [],
      indexChanges: [{ uri: makeUri(path + '/start.md'), status: 0 }],
      workingTreeChanges: [{ uri: makeUri(path + '/start.md'), status: 5 }, { uri: makeUri(path + '/new.md'), status: 7 }],
    },
    add: vi.fn(), commit: vi.fn(), clean: vi.fn(), push: vi.fn(), pull: vi.fn(), checkout: vi.fn(), createBranch: vi.fn(),
  }))
  vi.spyOn(history, 'readIndexVersions').mockImplementation(async (_binary, cwd) => {
    const repo = repositories.find(r => r.rootUri.fsPath === cwd)!
    return new Map(repo.state.indexChanges.map(c => [c.uri.fsPath, c.status === 2 ? 'deleted' : '100644:' + repo.indexObject]))
  })
  vi.spyOn(history, 'readStagedTypeChanges').mockResolvedValue([])
  vi.spyOn(history, 'readCommits').mockResolvedValue({ commits: [], more: false, cursor: { skip: 0, frontier: new Map() } })
  // 内置 Git 每次读 repositories 都创建新的 API 包装，不能按包装对象比较仓库。
  const api = { git: { path: 'git' }, get repositories() { return repositories.map(repo => ({ ...repo })) },
    onDidOpenRepository: event, onDidCloseRepository: event, getRepository: () => repositories[0] }
  mock.git.mockReturnValue({ activate: async () => ({ enabled: true, getAPI: () => api }) })
  const client = mount()
  client.request({ kind: 'workspaceFiles.scm', action: 'git' })
  return { client, repositories }
}

it.each(['stage','unstage','discard'] as const)('文件名 [ab].md 不能作为模式扩大 %s 范围', async action => {
  const { client, repositories: [a] } = scmFixture()
  const uri = makeUri('/notes/[ab].md')
  files.set(uri.path, fileType)
  a.state.indexChanges[0].uri = a.state.workingTreeChanges[0].uri = uri
  const revert = vi.fn()
  Object.assign(a, { revert })
  await vi.waitFor(() => expect(client.snapshot()?.scm?.count).toBe(4))
  const info = client.snapshot()!.scm!.repos[0]
  mock.warn.mockImplementation(async (_message, _opts, yes) => yes)
  client.request({ kind: 'workspaceFiles.scm', action, repo: info.id, revision:info.revision,
    ids:[info.changes[action === 'unstage' ? 0 : 1].id] })
  await vi.waitFor(() => expect(client.snapshot()?.scm?.repos[0].busy).toBe(false))
  expect(a.add).not.toHaveBeenCalled()
  expect(revert).not.toHaveBeenCalled()
  expect(a.clean).not.toHaveBeenCalled()
  expect(mock.error).toHaveBeenCalledOnce()
})

// 复用真实 Git 索引，只模拟宿主 API 可见的分组和写操作入口。
async function withGitIndex(run: (fixture: {
  git: (...args: string[]) => string
  uri: (name: string) => vscode.Uri
  start: (indexChanges: Change[], workingTreeChanges?: Change[]) => {
    client: ReturnType<typeof mount>; status: ReturnType<typeof vi.fn>; commit: ReturnType<typeof vi.fn>
  }
}) => Promise<void>) {
  const cwd = await mkdtemp(join(tmpdir(), 'vsidian-index-'))
  const uri = (name: string) => makeUri(join(cwd, name))
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid',
    '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' }).trimEnd()
  try {
    git('init', '-q')
    await writeFile(uri('a.md').fsPath, 'b.md')
    await writeFile(uri('b.md').fsPath, 'original')
    git('add', '.')
    git('commit', '-qm', 'base')
    const start = (indexChanges: Change[], workingTreeChanges: Change[] = []) => {
      mock.trusted = true
      const event = () => ({ dispose() {} })
      const repo = { rootUri: makeUri(cwd), inputBox: { value: '' }, status: vi.fn(), commit: vi.fn(),
        state: { onDidChange: event, indexChanges, workingTreeChanges, mergeChanges: [], remotes: [] },
        getRefs: async () => [], checkIgnore: async () => new Set<string>() }
      const api = { git: { path: 'git' }, repositories: [repo], getRepository: () => repo,
        onDidOpenRepository: event, onDidCloseRepository: event }
      mock.git.mockReturnValue({ activate: async () => ({ enabled: true, getAPI: () => api }) })
      const client = mount()
      client.request({ kind: 'workspaceFiles.scm', action: 'git' })
      return { client, status: repo.status, commit: repo.commit }
    }
    await run({ git, uri, start })
  } finally {
    sidebar.dispose()
    await rm(cwd, { recursive: true, force: true, maxRetries: 3 })
  }
}

it('类型补查失败时隐藏总数，旧请求迟到不能把它恢复，新状态可以重新核实', async () => {
  mock.trusted = true
  const event = () => ({ dispose() {} })
  let changed!: () => void
  const repo = { rootUri: makeUri('/notes'), state: {
    onDidChange: (fn: () => void) => { changed = fn; return event() },
    indexChanges: [], workingTreeChanges: [{ uri: makeUri('/notes/b.md'), status: 5 }], mergeChanges: [],
  } }
  const api = { git: { path: 'git' }, repositories: [repo], onDidOpenRepository: event, onDidCloseRepository: event }
  mock.git.mockReturnValue({ activate: async () => ({ enabled: true, getAPI: () => api }) })
  let finish!: (paths: string[]) => void
  const first = new Promise<string[]>(resolve => { finish = resolve })
  const check = vi.spyOn(history, 'readStagedTypeChanges').mockReturnValueOnce(first)
    .mockRejectedValueOnce(new Error('unavailable')).mockResolvedValueOnce([])
  const git = new WorkspaceFileGit(vi.fn())
  try {
    await vi.waitFor(() => expect(check).toHaveBeenCalledOnce())
    expect(git.changeCount).toBeUndefined()
    changed()
    expect(check.mock.calls[0][2].aborted).toBe(true)
    finish([])
    await first
    expect(git.changeCount).toBeUndefined()
    changed()
    await vi.waitFor(() => expect(git.changeCount).toBe(1))
  } finally { git.dispose() }
})

it('真实索引：旧宿主截断后漏报暂存 T，不能把剩余的一行当成总数', () => withGitIndex(async ({ git, uri, start }) => {
  mock.statusLimit = 2
  git('config', 'core.symlinks', 'false')
  git('update-index', '--cacheinfo', '120000,' + git('rev-parse', ':a.md') + ',a.md')
  await writeFile(uri('b.md').fsPath, 'modified')
  await writeFile(uri('c.md').fsPath, 'new')
  expect(git('status', '--porcelain', '-uall').split('\n')).toEqual(['T  a.md', ' M b.md', '?? c.md'])
  const check = vi.spyOn(history, 'readStagedTypeChanges')
  const { client } = start([], [{ uri: uri('b.md'), status: 5 }])
  await vi.waitFor(() => expect(client.snapshot()?.scm?.repos[0]?.changes).toHaveLength(1))
  expect(await check.mock.results[0].value).toEqual([uri('a.md').fsPath])
  const scm = client.snapshot()!.scm!
  expect(scm.count).toBeUndefined()
  expect(scm.repos[0].incomplete).toBe(true)
  client.request({ kind:'workspaceFiles.scm', action:'files' })
  await vi.waitFor(() => expect(client.snapshot()?.scm?.active).toBe(false))
  expect(client.snapshot()?.scm?.count).toBeUndefined()
  expect(check).toHaveBeenCalledOnce()
}))

it('真实索引：宿主已报告暂存 T 时保留完整角标', () => withGitIndex(async ({ git, uri, start }) => {
  git('update-index', '--cacheinfo', '120000,' + git('rev-parse', ':a.md') + ',a.md')
  const { client } = start([{ uri: uri('a.md'), status: 11 }])
  await vi.waitFor(() => expect(client.snapshot()?.scm?.count).toBe(1))
  expect(client.snapshot()?.scm?.repos[0].incomplete).toBe(false)
}))

it.each([true, false])('真实索引：宿主遗漏暂存类型变更时不允许提交（另有可见暂存项=%s）', staged =>
  withGitIndex(async ({ git, uri, start }) => {
    mock.statusLimit = 0
    await writeFile(uri('b.md').fsPath, 'changed')
    if (staged) git('add', 'b.md')
    const b = uri('b.md')
    const { client, commit } = start(staged ? [{ uri: b, status: 0 }] : [], staged ? [] : [{ uri: b, status: 5 }])
    await vi.waitFor(() => expect(client.snapshot()?.scm?.count).toBe(1))
    const { id: repo, revision } = client.snapshot()!.scm!.repos[0]
    // 在快照之后制造隐藏 T，确保提交入口有独立的索引对账，不依赖角标检查。
    git('update-index', '--cacheinfo', '120000,' + git('rev-parse', ':a.md') + ',a.md')
    const before = git('diff', '--cached', '--name-status')
    expect(before.split('\n')).toEqual(staged ? ['T\ta.md', 'M\tb.md'] : ['T\ta.md'])
    mock.warn.mockImplementation(async (_msg, _opts, yes) => yes)
    client.request({ kind:'workspaceFiles.scm', action:'draft', repo, base:0, previous:'', text:'visible' })
    client.request({ kind:'workspaceFiles.scm', action:'commit', repo, revision, text:'visible' })
    await vi.waitFor(() => expect(client.snapshot()?.scm?.repos[0].busy).toBe(false))
    expect(commit).not.toHaveBeenCalled()
    expect(mock.warn).not.toHaveBeenCalled()
    expect(mock.error).toHaveBeenCalledOnce()
    expect(client.snapshot()?.scm?.repos[0].draft).toBe('visible')
    expect(git('diff', '--cached', '--name-status')).toBe(before)
  }))

it('真实索引：侧栏的一行改名与原始差异的删除和新增匹配', () => withGitIndex(async ({ git, uri, start }) => {
  git('mv', 'a.md', 'after.md')
  const after = uri('after.md')
  const { client, commit } = start([{ uri: after, originalUri: uri('a.md'), renameUri: after, status: 3 }])
  await vi.waitFor(() => expect(client.snapshot()?.scm?.count).toBe(1))
  const { id: repo, revision } = client.snapshot()!.scm!.repos[0]
  client.request({ kind:'workspaceFiles.scm', action:'draft', repo, base:0, previous:'', text:'rename' })
  client.request({ kind:'workspaceFiles.scm', action:'commit', repo, revision, text:'rename' })
  await vi.waitFor(() => expect(commit).toHaveBeenCalledWith('rename', expect.objectContaining({ all:false })))
}))

it('旧宿主 separate：提交前补查同名未跟踪项，复核原始状态条数', () => withGitIndex(async ({ git, uri, start }) => {
  mock.untrackedMode = 'separate'
  mock.statusLimit = 5
  git('rm', '--cached', 'a.md', 'b.md')
  const { client, status, commit } = start(['a.md', 'b.md'].map(name => ({ uri: uri(name), status: 2 })))
  await vi.waitFor(() => expect(client.snapshot()?.scm?.count).toBe(2))
  const { id: repo, revision, changes } = client.snapshot()!.scm!.repos[0]
  expect(changes).toHaveLength(4)
  status.mockResolvedValueOnce(undefined).mockImplementationOnce(() => writeFile(uri('z.md').fsPath, 'new'))
  client.request({ kind:'workspaceFiles.scm', action:'draft', repo, base:0, previous:'', text:'late' })
  client.request({ kind:'workspaceFiles.scm', action:'commit', repo, revision, text:'late' })
  await vi.waitFor(() => expect(status).toHaveBeenCalledTimes(2))
  await vi.waitFor(() => expect(client.snapshot()?.scm?.repos[0].busy).toBe(false))
  expect(git('status', '--porcelain', '-uall').split('\n')).toEqual(['D  a.md','D  b.md','?? a.md','?? b.md','?? z.md'])
  expect(commit).not.toHaveBeenCalled()
}))

it.each(['mixed', 'separate'])('Git 状态截断：暂存删除与同名未跟踪是两条记录（%s）', async mode => {
  mock.untrackedMode = mode
  mock.statusLimit = 3
  const { client, repositories: [a, b] } = scmFixture()
  // Git 截取 D a、D b、?? a；其后的 ?? b、?? z 不在 API 快照内。
  const [first, second] = a.state.workingTreeChanges
  a.state.indexChanges = [first, second].map(({ uri }) => ({ uri, status: 2 }))
  const untracked = [{ uri: first.uri, status: 7 }]
  a.state.workingTreeChanges = mode === 'mixed' ? untracked : []
  if (mode === 'separate') {
    Object.assign(a.state, { untrackedChanges: untracked })
    Object.assign(b.state, { untrackedChanges: [] })
  }
  await vi.waitFor(() => expect(client.snapshot()?.scm?.repos).toHaveLength(2))
  const { id: repo, revision, incomplete } = client.snapshot()!.scm!.repos[0]
  client.request({ kind:'workspaceFiles.scm', action:'draft', repo, base:0, previous:'', text:'partial' })
  client.request({ kind:'workspaceFiles.scm', action:'commit', repo, revision, text:'partial' })
  await vi.waitFor(() => expect(client.snapshot()?.scm?.repos[0].busy).toBe(false))
  expect(a.commit).not.toHaveBeenCalled()
  expect(incomplete).toBe(true)
  expect(client.snapshot()?.scm?.count).toBeUndefined()
  expect(client.snapshot()?.scm?.repos[0].draft).toBe('partial')
})

it('Git 状态上限：MM 与另一未跟踪文件仅占两条，分组虽有三行仍可提交', async () => {
  mock.statusLimit = 3
  const { client, repositories: [a] } = scmFixture()
  await vi.waitFor(() => expect(client.snapshot()?.scm?.count).toBe(4))
  const { id: repo, revision, incomplete } = client.snapshot()!.scm!.repos[0]
  expect(incomplete).toBe(false)
  client.request({ kind:'workspaceFiles.scm', action:'draft', repo, base:0, previous:'', text:'staged' })
  client.request({ kind:'workspaceFiles.scm', action:'commit', repo, revision, text:'staged' })
  await vi.waitFor(() => expect(a.commit).toHaveBeenCalledOnce())
})

it('提交前再次刷新时出现与暂存删除同名的未跟踪项，按原始状态上限拦截', async () => {
  mock.statusLimit = 2
  const { client, repositories: [a] } = scmFixture()
  const staged = a.state.indexChanges[0]
  staged.status = 2
  a.state.workingTreeChanges.length = 0
  a.status.mockResolvedValueOnce(undefined).mockImplementationOnce(async () => {
    a.state.workingTreeChanges.push({ uri: staged.uri, status: 7 })
  })
  await vi.waitFor(() => expect(client.snapshot()?.scm?.repos).toHaveLength(2))
  const { id: repo, revision, incomplete } = client.snapshot()!.scm!.repos[0]
  expect(incomplete).toBe(false)
  client.request({ kind:'workspaceFiles.scm', action:'draft', repo, base:0, previous:'', text:'late' })
  client.request({ kind:'workspaceFiles.scm', action:'commit', repo, revision, text:'late' })
  await vi.waitFor(() => expect(a.status).toHaveBeenCalledTimes(2))
  await vi.waitFor(() => expect(client.snapshot()?.scm?.repos[0].busy).toBe(false))
  expect(a.commit).not.toHaveBeenCalled()
})

it('Git 变更上限：未证明列表完整前隐藏角标且阻止智能提交', async () => {
  mock.statusLimit = 1
  const {client, repositories:[a]} = scmFixture()
  a.state.indexChanges.length = 0
  a.state.workingTreeChanges.length = 1
  await vi.waitFor(() => expect(client.snapshot()?.scm?.repos).toHaveLength(2))
  const info = client.snapshot()!.scm!.repos[0]
  mock.warn.mockImplementation(async (_message, _opts, yes) => yes)
  client.request({ kind: 'workspaceFiles.scm', action:'draft', repo:info.id, base: 0, previous:'', text:'too many' })
  client.request({ kind: 'workspaceFiles.scm', action:'commit', repo:info.id, revision:info.revision, text:'too many' })
  await vi.waitFor(() => expect(client.snapshot()?.scm?.repos[0].busy).toBe(false))
  expect(a.commit).not.toHaveBeenCalled()
  expect(info.incomplete).toBe(true)
  expect(client.snapshot()?.scm?.count).toBeUndefined()
})

it('确认保存后才触达状态上限，也不能把截断列表当成整库提交', async () => {
  const {client, repositories:[a]} = scmFixture()
  a.state.indexChanges.length = 0
  a.state.workingTreeChanges.length = 0
  mock.statusLimit = 1
  const doc = { uri:makeUri('/notes/start.md'), isDirty:true, save:async ():Promise<boolean> => {
    doc.isDirty = false
    a.state.workingTreeChanges.push({ uri:doc.uri, status:5 })
    return true
  } }
  mock.textDocuments.push(doc)
  await vi.waitFor(() => expect(client.snapshot()?.scm?.repos).toHaveLength(2))
  const info = client.snapshot()!.scm!.repos[0]
  mock.warn.mockImplementation(async (_msg,_opts,yes) => yes)
  client.request({ kind:'workspaceFiles.scm', action:'draft', repo:info.id, base:0, previous:'', text:'save' })
  client.request({ kind:'workspaceFiles.scm', action:'commit', repo:info.id, revision:info.revision, text:'save' })
  await vi.waitFor(() => expect(client.snapshot()?.scm?.repos[0].busy).toBe(false))
  expect(doc.isDirty).toBe(false)
  expect(a.commit).not.toHaveBeenCalled()
})

it('提交确认时同一路径的新暂存版本不能顶替已审阅版本', async () => {
  const {client, repositories:[a]} = scmFixture()
  a.indexObject = 'v1'
  await vi.waitFor(() => expect(client.snapshot()?.scm?.count).toBe(4))
  const info = client.snapshot()!.scm!.repos[0]
  mock.textDocuments.push({ uri: makeUri('/notes/start.md'), isDirty: true })
  mock.warn.mockImplementationOnce(async (_msg,_opts,_save,direct) => { a.indexObject = 'v2'; return direct })
  client.request({ kind:'workspaceFiles.scm', action:'draft', repo:info.id, base: 0, previous:'', text:'first' })
  client.request({ kind:'workspaceFiles.scm', action:'commit', repo:info.id, revision:info.revision, text:'first' })
  await vi.waitFor(() => expect(client.snapshot()?.scm?.repos[0].busy).toBe(false))
  expect(mock.warn).toHaveBeenCalledOnce()
  expect(a.commit).not.toHaveBeenCalled()
  expect(client.snapshot()?.scm?.repos[0].draft).toBe('first')
})

it('用户已配置提交后推送：推送拒绝不再提交，清除已成功提交的草稿', async () => {
  mock.postCommitCommand = 'push'
  const {client, repositories:[a]} = scmFixture()
  Object.assign(a.state.HEAD, { upstream: { remote:'origin', name:'main' } })
  a.push.mockRejectedValueOnce(new Error('rejected'))
  await vi.waitFor(() => expect(client.snapshot()?.scm?.count).toBe(4))
  const info = client.snapshot()!.scm!.repos[0]
  client.request({ kind:'workspaceFiles.scm', action:'draft', repo:info.id, base: 0, previous:'', text:'send' })
  client.request({ kind:'workspaceFiles.scm', action:'commit', repo:info.id, revision:info.revision, text:'send' })
  await vi.waitFor(() => expect(client.snapshot()?.scm?.repos[0].busy).toBe(false))
  expect(a.commit).toHaveBeenCalledOnce()
  expect(a.push).toHaveBeenCalledWith('origin','main')
  expect(mock.error).toHaveBeenCalledWith('scm.postFailed')
  expect(client.snapshot()?.scm?.repos[0].draft).toBe('')
})

it('工作区重命名后继续修改必须用新路径的索引对比，历史增删显示空侧而非打开单文件', async () => {
  const api = { toGitUri: (uri: vscode.Uri, ref: string) => ({ path: uri.path, ref }) } as unknown as GitApi
  const uri = makeUri('/notes/after.md')
  const original = makeUri('/notes/before.md')
  const target = { row:{ id:'w', path:'after.md', group:'work', status:'M' }, uri, original, status:5 } as const
  await openChange(api, target, true, false)
  expect(mock.open).toHaveBeenLastCalledWith('vscode.diff', { path:uri.path, ref:'' }, uri, expect.any(String), expect.objectContaining({viewColumn:-2}))
  await openChange(api, { ...target, row:{ ...target.row, group:'index', status:'A' } },false,false)
  expect(mock.open).toHaveBeenLastCalledWith('vscode.diff', expect.objectContaining({scheme:'vsidian-git-empty'}),
    { path:uri.path, ref:'' }, expect.any(String), expect.objectContaining({viewColumn:-1}))
  await openHistory(api, makeUri('/notes'), { path:'after.md', status:'A' }, 'first', undefined, true)
  expect(mock.open).toHaveBeenLastCalledWith('vscode.diff', expect.objectContaining({scheme:'vsidian-git-empty'}),
    { path:uri.path, ref:'first' }, expect.any(String), expect.objectContaining({viewColumn:-2}))
  await openHistory(api, makeUri('/notes'), { path:'after.md', status:'D' }, 'second','first',false)
  expect(mock.open).toHaveBeenLastCalledWith('vscode.diff', { path:uri.path, ref:'first' },
    expect.objectContaining({scheme:'vsidian-git-empty'}), expect.any(String), expect.any(Object))
})

it('两个面板从同一草稿版本输入时保留两份，过期选择不覆盖更新后的草稿', async () => {
  const {client:a} = scmFixture()
  await vi.waitFor(() => expect(a.snapshot()?.scm?.count).toBe(4))
  const b = mount('/notes/other.md')
  await b.loaded()
  const repo = a.snapshot()!.scm!.repos[0].id
  a.request({ kind:'workspaceFiles.scm', action:'draft', repo, base:0, previous:'', text:'draft A' })
  b.request({ kind:'workspaceFiles.scm', action:'draft', repo, base:0, previous:'', text:'draft B' })
  const info = () => b.snapshot()!.scm!.repos[0]
  await vi.waitFor(() => expect(info().conflict?.texts).toEqual(['draft A','draft B']))
  expect(info().draft).toBe('draft B')
  expect(a.snapshot()?.scm?.repos[0].draft).toBe('draft A')
  const stale = info().conflict!.token
  b.request({ kind:'workspaceFiles.scm', action:'draft', repo, base:1, previous:'draft B', text:'draft B2' })
  b.request({ kind:'workspaceFiles.scm', action:'resolveDraft', repo, token:stale, index:0 })
  await vi.waitFor(() => expect(info().conflict?.texts).toEqual(['draft A','draft B2']))
  b.request({ kind:'workspaceFiles.scm', action:'resolveDraft', repo, token:info().conflict!.token, index:1 })
  expect(info().conflict).toBeUndefined()
  expect(a.snapshot()?.scm?.repos[0].draft).toBe('draft B2')
  expect(isWebviewToHost({ kind:'workspaceFiles.scm', action:'draft', repo, previous:'', text:'no base' })).toBe(false)
})

it('源代码管理：两组独立条目、角标去重、图表固定 A 不改变提交 B 的目标', async () => {
  const { client, repositories: [a,b] } = scmFixture()
  await vi.waitFor(() => expect(client.snapshot()?.scm?.count).toBe(4))
  const snapshot = client.snapshot()!
  expect(isHostToWebview(snapshot)).toBe(true)
  const [first, second] = snapshot.scm!.repos
  expect(first.changes.map(row => row.group)).toEqual(['index', 'work', 'work'])
  mock.showQuickPick.mockImplementationOnce((items) => items[1])
  client.request({ kind: 'workspaceFiles.scm', action: 'pickRepo' })
  await vi.waitFor(() => expect(client.snapshot()?.scm?.graph?.pinned).toBe(true))
  expect(mock.showQuickPick.mock.calls[0][0].map((item: {description: string}) => item.description).slice(1)).toEqual(['/notes','/notes/sub'])
  client.request({ kind: 'workspaceFiles.scm', action: 'draft', repo: second.id, text: 'only B', base: 0, previous: '' })
  client.request({ kind: 'workspaceFiles.scm', action: 'commit', repo: second.id, revision: second.revision, text: 'only B' })
  await vi.waitFor(() => expect(b.commit).toHaveBeenCalledOnce())
  expect(b.commit.mock.calls[0][0]).toBe('only B')
  expect(a.commit).not.toHaveBeenCalled()
  expect(client.snapshot()?.scm?.graph?.repo).toBe(first.id)
  await vi.waitFor(() => expect(client.snapshot()?.scm?.repos[1].draft).toBe(''))
  client.request({ kind: 'workspaceFiles.scm', action: 'stage', repo: first.id, revision: first.revision, ids: [second.changes[1].id] })
  expect(a.add).not.toHaveBeenCalled()
  expect(isWebviewToHost({ kind: 'workspaceFiles.scm', action: 'discard', repo: first.id, ids: [] })).toBe(false)
  expect(isWebviewToHost({ kind: 'workspaceFiles.scm', action: 'run', text: 'clean' })).toBe(false)
})

it('真实历史：当前提交在第二页时可定位，关闭重开后按提交号恢复视口', async () => {
  const cwd = await mkdtemp(join(tmpdir(),'vsidian-history-'))
  try {
    execFileSync('git',['init','-q'],{ cwd })
    const history = Array.from({length:130}, (_, i) =>
      'commit refs/heads/main\ncommitter Test <test@example.invalid> ' + (1700000000+i) + ' +0000\ndata 4\ntest\n').join('')
    execFileSync('git',['fast-import','--quiet'],{ cwd, input:history })
    const id = (name:string) => execFileSync('git',['rev-parse',name],{cwd,encoding:'utf8'}).trim()
    const head = id('main~100')
    const other = id('main~90')
    const event = () => ({ dispose() {} })
    const repo = { rootUri:makeUri(cwd), getRefs:async () => [{type:1,name:'origin/main',commit:id('main')}],
      state:{ onDidChange:event, HEAD:{name:'main',commit:head,behind:100,upstream:{remote:'origin',name:'main'}},
        indexChanges:[],workingTreeChanges:[],mergeChanges:[],remotes:[] } }
    const api = { git:{path:'git'}, repositories:[repo], getRepository:() => repo, onDidOpenRepository:event, onDidCloseRepository:event }
    mock.git.mockReturnValue({ activate:async () => ({enabled:true,getAPI:() => api}) })
    mock.trusted = true
    const client = mount()
    const graph = () => client.snapshot()?.scm?.graph
    client.request({ kind:'workspaceFiles.scm', action:'git' })
    await vi.waitFor(() => expect(graph()?.commits).toHaveLength(80))
    expect(graph()?.upstreamHash).toBe(id('main'))
    expect(graph()?.nextCommit).toEqual({ hash: id('main~80'), current: false })
    const info = client.snapshot()!.scm!.repos[0]
    client.request({ kind:'workspaceFiles.scm',action:'locate',repo:info.id,revision:info.revision })
    await vi.waitFor(() => expect(graph()?.restore?.hash).toBe(head))
    expect(graph()?.nextCommit).toBeUndefined()
    expect(graph()?.commits.some(c => c.current)).toBe(true)
    client.request({kind:'workspaceFiles.scm',action:'scroll',top:10,bottom:2165,anchor:{repo:info.id,hash:other,offset:5}})
    client.request({kind:'workspaceFiles.scm', action:'files'})
    client.request({kind:'workspaceFiles.scm', action:'git'})
    await vi.waitFor(() => expect(graph()?.restore).toMatchObject({ hash:other,offset:5 }))
    expect(graph()?.commits.some(c => c.hash === other)).toBe(true)
  } finally { await rm(cwd, {recursive:true,force:true}) }
})

it('悬停仅回送请求面板，不重绘图表、替换已展开提交或接受任意对象号', async () => {
  const { client, repositories: [a] } = scmFixture()
  const peer = mount()
  const [first, second] = ['a', 'b'].map(c => c.repeat(40))
  Object.assign(a.state, { remotes: [{ name: 'origin', fetchUrl: 'git@github.com:owner/notes.git' }] })
  vi.mocked(history.readCommits).mockResolvedValue({
    commits: [first, second].map(hash => ({ hash, summary: hash, refs: [], parents: [], current: hash === second })),
    more: false, cursor: { skip: 2, frontier: new Map() },
  })
  vi.spyOn(history, 'readDetails').mockResolvedValue({ files: [{ path: 'one.md', status: 'A' }], shallow: false })
  const read = vi.spyOn(history, 'readCommitPreview').mockResolvedValue({ author: 'A', message: 'B', date: '2026-12-13' })
  await vi.waitFor(() => expect(client.snapshot()?.scm?.graph?.commits).toHaveLength(2))
  const { id: repo, revision } = client.snapshot()!.scm!.repos[0]
  const target = { kind: 'workspaceFiles.scm', repo, revision } as const
  client.request({ ...target, action: 'details', hash: first })
  await vi.waitFor(() => expect(client.snapshot()?.scm?.graph?.details?.files).toHaveLength(1))
  const before = client.snapshot()
  const request = { ...target, action: 'preview', hash: second, reqId: 4 } as const
  expect(isWebviewToHost(request)).toBe(true)
  expect(isWebviewToHost({ ...request, reqId: -1 })).toBe(false)
  client.request(request)
  await vi.waitFor(() => expect(client.preview()).toMatchObject({ reqId: 4, hash: second,
    preview: { message: 'B', github: 'https://github.com/owner/notes/commit/' + second } }))
  expect(isHostToWebview(client.preview())).toBe(true)
  expect(isHostToWebview({ ...client.preview(), preview: { ...client.preview()?.preview, stats: { files: -1 } } })).toBe(false)
  expect(client.snapshot()).toBe(before)
  expect(before?.scm?.graph?.expanded).toBe(first)
  expect(peer.preview()).toBeUndefined()
  client.request({ ...request, hash: 'c'.repeat(40), reqId: 5 })
  expect(read).toHaveBeenCalledOnce()
  expect(mock.error).not.toHaveBeenCalled()
})

it('重载后同号同提交的预览只接收新页面回执，即使旧页面稍后读取失败', async () => {
  const { client } = scmFixture()
  const hash = 'b'.repeat(40)
  vi.mocked(history.readCommits).mockResolvedValue({
    commits: [{ hash, summary: 'base', refs: [], parents: [], current: true }],
    more: false, cursor: { skip: 1, frontier: new Map() },
  })
  let fail!: (error: Error) => void
  const read = vi.spyOn(history, 'readCommitPreview')
    .mockImplementationOnce(() => new Promise((_, reject) => { fail = reject }))
    .mockResolvedValue({ author: 'A', message: 'current', date: '2026-12-13' })
  await vi.waitFor(() => expect(client.snapshot()?.scm?.graph?.commits).toHaveLength(1))
  const { id: repo, revision } = client.snapshot()!.scm!.repos[0]
  const request = { kind: 'workspaceFiles.scm', action: 'preview', repo, revision, hash, reqId: 1 } as const
  client.request(request)
  expect(read).toHaveBeenCalledOnce()
  client.unloadPage()
  client.ready()
  client.request(request)
  await vi.waitFor(() => expect(client.preview()?.preview?.message).toBe('current'))
  fail(new Error('previous page'))
  await new Promise(resolve => setImmediate(resolve))
  expect(client.preview()?.preview?.message).toBe('current')
})

it.each([
  ['fork/topic', 'fork', 'git@github.com:contributor/notes.git', 'contributor'],
  ['fork/topic/docs', undefined, 'https://github.com/contributor/notes.git', 'contributor'],
  ['fork/topic', 'fork', 'https://example.org/contributor/notes.git', undefined],
  ['gone/topic', 'gone', 'https://github.com/contributor/notes.git', undefined],
] as const)('图表筛选 %s 时提交链接跟随所选远程 %s（%s），切回自动后恢复上游', async (branch, remote, fetchUrl, owner) => {
  const { client, repositories: [a] } = scmFixture()
  const head = a.state.HEAD.commit, tip = 'e'.repeat(40)
  Object.assign(a.state.HEAD, { upstream: { remote: 'origin', name: 'main' } })
  Object.assign(a.state, { remotes: [
    { name: 'origin', fetchUrl: 'https://github.com/team/notes.git' }, { name: 'fork', fetchUrl },
  ] })
  const refs = [{ name: 'origin/main', remote: 'origin', type: 1, commit: head },
    { name: branch, remote, type: 1, commit: tip }]
  a.getRefs.mockResolvedValue(refs)
  vi.mocked(history.readCommits).mockImplementation(async source => ({
    commits: [{ hash: source.filter ?? source.head, summary: 'test', refs: [], parents: [], current: !source.filter }],
    more: false, cursor: { skip: 1, frontier: new Map() },
  }))
  vi.spyOn(history, 'readCommitPreview').mockResolvedValue({ author: 'A', message: 'test', date: '2026-12-13' })
  const current = () => client.snapshot()?.scm?.graph?.commits[0]?.hash
  await vi.waitFor(() => expect(current()).toBe(head))
  const { id: repo, revision } = client.snapshot()!.scm!.repos[0]
  const target = { kind: 'workspaceFiles.scm', repo, revision } as const
  async function selectAndPreview(index: number, hash: string, reqId: number) {
    mock.showQuickPick.mockImplementationOnce(items => items[index])
    client.request({ ...target, action: 'pickBranch' })
    await vi.waitFor(() => expect(current()).toBe(hash))
    client.request({ ...target, action: 'preview', hash, reqId })
    await vi.waitFor(() => expect(client.preview()).toMatchObject({ reqId, hash, preview: { message: 'test' } }))
    return client.preview()!.preview?.github
  }
  expect(await selectAndPreview(2, tip, 1)).toBe(owner && 'https://github.com/' + owner + '/notes/commit/' + tip)
  expect(await selectAndPreview(0, head, 2)).toBe('https://github.com/team/notes/commit/' + head)
  expect(a.checkout).not.toHaveBeenCalled()
})

it('历史分支筛选读取真实引用，取消不改选择，筛选不改变 HEAD', async () => {
  const { client, repositories: [a] } = scmFixture()
  await vi.waitFor(() => expect(client.snapshot()?.scm?.count).toBe(4))
  const repo = client.snapshot()!.scm!.repos[0]
  const pick = () => client.request({ kind:'workspaceFiles.scm', action:'pickBranch', repo: repo.id, revision: repo.revision })
  mock.showQuickPick.mockImplementationOnce(items => items[1])
  pick()
  await vi.waitFor(() => expect(client.snapshot()?.scm?.graph?.branch).toBe('feature'))
  pick()
  await vi.waitFor(() => expect(mock.showQuickPick).toHaveBeenCalledTimes(2))
  expect(a.state.HEAD.name).toBe('main')
  expect(client.snapshot()?.scm?.graph?.branch).toBe('feature')
})

it('提交时选择保存会整份重新暂存已暂存的文件，保存失败则留稿', async () => {
  const { client, repositories: [a] } = scmFixture()
  await vi.waitFor(() => expect(client.snapshot()?.scm?.count).toBe(4))
  const repo = client.snapshot()!.scm!.repos[0]
  const message = 'docs: save staged'
  client.request({ kind: 'workspaceFiles.scm', action: 'draft', repo: repo.id, text: message, base: 0, previous: '' })
  const save = vi.fn().mockResolvedValueOnce(false).mockImplementation(async () => {
    mock.textDocuments[0].isDirty = false
    return true
  })
  mock.textDocuments.push({ uri: makeUri('/notes/start.md'), isDirty: true, save })
  mock.warn.mockImplementation(async (_msg, _opts, yes) => yes)
  const submit = () => client.request({ kind: 'workspaceFiles.scm', action: 'commit', repo: repo.id, revision: repo.revision, text: message })
  submit()
  await vi.waitFor(() => expect(mock.error).toHaveBeenCalled())
  expect(a.commit).not.toHaveBeenCalled()
  expect(client.snapshot()?.scm?.repos[0].draft).toBe(message)
  submit()
  await vi.waitFor(() => expect(a.commit).toHaveBeenCalledOnce())
  expect(a.add).toHaveBeenCalledWith(['/notes/start.md'])
})

it.each(['branch','upstream','index'] as const)('刷新计时器尚未触发时，旧快照也不能写入已变化的 %s', async change => {
  const { client, repositories: [a] } = scmFixture()
  const upstream = { name: 'main', remote: 'origin' }
  Object.assign(a.state.HEAD, { upstream })
  await vi.waitFor(() => expect(client.snapshot()?.scm?.count).toBe(4))
  const { id: repo, revision } = client.snapshot()!.scm!.repos[0]
  if (change === 'branch') a.state.HEAD.name = 'after'
  if (change === 'upstream') upstream.remote = 'other'
  if (change === 'index') {
    client.request({ kind: 'workspaceFiles.scm', action: 'draft', repo, base: 0, previous: '', text: 'expected' })
    a.state.indexChanges.push({ uri: makeUri('/notes/other.md'), status: 1 })
    client.request({ kind: 'workspaceFiles.scm', action: 'commit', repo, revision, text: 'expected' })
  } else {
    client.request({ kind: 'workspaceFiles.scm', action: 'push', repo, revision })
  }
  await vi.waitFor(() => expect(client.snapshot()?.scm?.repos[0].busy).toBe(false))
  expect(a.push).not.toHaveBeenCalled()
  expect(a.commit).not.toHaveBeenCalled()
  expect(mock.error).toHaveBeenCalledOnce()
})

it('混选放弃：回收新文件期间已跟踪文件又被编辑，必须留下最新内容', async () => {
  const { client, repositories: [a] } = scmFixture()
  await vi.waitFor(() => expect(client.snapshot()?.scm?.count).toBe(4))
  const repo = client.snapshot()!.scm!.repos[0]
  let mtime = 1
  mock.stat.mockImplementation(async (uri: vscode.Uri) =>
    ({ type: fileType, mtime: uri.path.endsWith('start.md') ? mtime : 1, size: 20 }))
  mock.warn.mockImplementationOnce(async (_message, _options, yes) => yes)
  mock.remove.mockImplementationOnce(async () => { mtime++ })
  client.request({ kind: 'workspaceFiles.scm', action: 'discard', repo: repo.id, revision: repo.revision,
    ids: repo.changes.filter(f => f.group === 'work').map(f => f.id) })
  await vi.waitFor(() => expect(client.snapshot()?.scm?.repos[0].busy).toBe(false))
  expect(mock.remove).toHaveBeenCalledWith(matchingUri('/notes/new.md'), { useTrash: true, recursive: false })
  expect(a.clean).not.toHaveBeenCalled()
  expect(mock.error).toHaveBeenCalledOnce()
})

it.each([false, true])('旧宿主 separate 分组放弃前重新查询 Git（确认中暂存=%s）', async staged => {
  const root = await mkdtemp(join(tmpdir(), 'vsidian-discard-'))
  const path = join(root, '新 文件.md')
  const run = (...args: string[]) => execFileSync('git', args, { cwd: root, stdio: 'pipe' })
  try {
    run('init')
    await writeFile(path, 'draft')
    mock.untrackedMode = 'separate'
    mock.trusted = true
    const event = () => ({ dispose() {} })
    const repo = { rootUri: makeUri(root), state: { onDidChange: event, indexChanges: [], workingTreeChanges: [], mergeChanges: [] },
      getRefs: async () => [], status: async () => {} }
    const api = { git: { path: 'git' }, repositories: [repo], getRepository: () => repo, onDidOpenRepository: event, onDidCloseRepository: event }
    mock.git.mockReturnValue({ activate: async () => ({ enabled: true, getAPI: () => api }) })
    const client = mount()
    client.request({ kind: 'workspaceFiles.scm', action:'git' })
    await vi.waitFor(() => expect(client.snapshot()?.scm?.count).toBe(1))
    const info = client.snapshot()!.scm!.repos[0]
    mock.stat.mockResolvedValue({ type:fileType, mtime:1, size:5 })
    mock.warn.mockImplementation(async (_message, _opts, yes) => {
      if (staged) run('add', '--', path)
      return yes
    })
    client.request({ kind:'workspaceFiles.scm', action:'discard', repo:info.id, revision:info.revision, ids:[info.changes[0].id] })
    await vi.waitFor(() => expect(client.snapshot()?.scm?.repos[0].busy).toBe(false))
    expect(mock.warn).toHaveBeenCalledOnce()
    expect(mock.remove).toHaveBeenCalledTimes(staged ? 0 : 1)
  } finally { await rm(root, { recursive:true, force:true }) }
})

it('保存确认期间暂存区新增其他路径：不得把新文件混入这次提交', async () => {
  const { client, repositories: [a] } = scmFixture()
  await vi.waitFor(() => expect(client.snapshot()?.scm?.count).toBe(4))
  const repo = client.snapshot()!.scm!.repos[0]
  mock.textDocuments.push({ uri: makeUri('/notes/start.md'), isDirty: true })
  mock.warn.mockImplementation(async (_msg, _opts, _save, direct) => {
    a.state.indexChanges.push({ uri: makeUri('/notes/surprise'), status: 1 })
    return direct
  })
  client.request({ kind: 'workspaceFiles.scm', action: 'draft', repo: repo.id, text: 'original', base: 0, previous: '' })
  client.request({ kind: 'workspaceFiles.scm', action: 'commit', repo: repo.id, revision: repo.revision, text: 'original' })
  await vi.waitFor(() => expect(mock.warn).toHaveBeenCalled())
  await vi.waitFor(() => expect(client.snapshot()?.scm?.repos[0].busy).toBe(false))
  expect(a.commit).not.toHaveBeenCalled()
  expect(client.snapshot()?.scm?.repos[0].draft).toBe('original')
})

it('文件页只取已聚合的角标，切换标签或调整文件栏不再读取整个工作树变更列表', async () => {
  const { client, repositories: [a] } = scmFixture()
  await vi.waitFor(() => expect(client.snapshot()?.scm?.count).toBe(4))
  client.request({ kind: 'workspaceFiles.scm', action:'files' })
  await vi.waitFor(() => expect(client.snapshot()?.scm?.active).toBe(false))
  const rows = a.state.workingTreeChanges
  const read = vi.fn(() => rows)
  Object.defineProperty(a.state, 'workingTreeChanges', { get: read })
  client.request({ kind: 'workspaceFiles.fold', section: 'opened', collapsed: true })
  await vi.waitFor(() => expect(client.snapshot()?.folded?.opened).toBe(true))
  expect(client.snapshot()?.scm?.count).toBe(4)
  expect(read).not.toHaveBeenCalled()
})

it('无暂存更改时默认先询问，确认后提交所有，取消时不调用 Git', async () => {
  const { client, repositories: [a] } = scmFixture()
  a.state.indexChanges.length = 0
  await vi.waitFor(() => expect(client.snapshot()?.scm?.count).toBe(4))
  const repo = client.snapshot()!.scm!.repos[0]
  client.request({ kind: 'workspaceFiles.scm', action:'draft', repo:repo.id, text:'all', base: 0, previous:'' })
  const submit = () => client.request({ kind: 'workspaceFiles.scm', action:'commit', repo:repo.id, revision:repo.revision, text:'all' })
  submit()
  await vi.waitFor(() => expect(mock.warn).toHaveBeenCalled())
  await vi.waitFor(() => expect(client.snapshot()?.scm?.repos[0].busy).toBe(false))
  expect(a.commit).not.toHaveBeenCalled()
  mock.warn.mockImplementationOnce(async (_msg, _opts, ok) => ok)
  submit()
  await vi.waitFor(() => expect(a.commit).toHaveBeenCalledWith('all', expect.objectContaining({ all:true })))
})

it('切换分支只使用原生选择器返回的本地分支，同步拉取失败时不推送', async () => {
  const { client, repositories: [a] } = scmFixture()
  Object.assign(a.state.HEAD, { upstream: { remote: 'origin', name: 'main' } })
  await vi.waitFor(() => expect(client.snapshot()?.scm?.count).toBe(4))
  const repo = client.snapshot()!.scm!.repos[0]
  mock.showQuickPick.mockImplementationOnce(items => items[1])
  client.request({ kind: 'workspaceFiles.scm', action:'branch', repo:repo.id, revision:repo.revision })
  await vi.waitFor(() => expect(a.checkout).toHaveBeenCalledWith('feature'))
  mock.warn.mockImplementationOnce(async (_msg, _opts, ok) => ok)
  a.pull.mockRejectedValueOnce(new Error('conflict'))
  client.request({ kind:'workspaceFiles.scm', action:'sync', repo:repo.id, revision:repo.revision })
  await vi.waitFor(() => expect(mock.error).toHaveBeenCalled())
  expect(a.pull).toHaveBeenCalledOnce()
  expect(a.push).not.toHaveBeenCalled()
})

it('放弃确认期间从已跟踪变成未跟踪：不将过期路径传给清理操作', async () => {
  const { client, repositories: [a] } = scmFixture()
  await vi.waitFor(() => expect(client.snapshot()?.scm?.count).toBe(4))
  const info = client.snapshot()!.scm!.repos[0]
  mock.warn.mockImplementation(async (_msg, _opts, yes) => { a.state.workingTreeChanges[0].status = 7; return yes })
  client.request({ kind: 'workspaceFiles.scm', action:'discard', repo:info.id, revision:info.revision, ids:[info.changes[1].id] })
  await vi.waitFor(() => expect(a.status).toHaveBeenCalledOnce())
  expect(a.clean).not.toHaveBeenCalled()
  expect(mock.remove).not.toHaveBeenCalled()
})

it('未跟踪文件远端不永久删除；暂存不保存未写盘的输入，提交取消不丢稿', async () => {
  sidebar.dispose()
  sidebar = makeSidebar(vscode.ExtensionKind.Workspace)
  const { client, repositories: [a] } = scmFixture()
  await vi.waitFor(() => expect(client.snapshot()?.scm?.count).toBe(4))
  const repo = () => client.snapshot()!.scm!.repos[0]
  const send = (action: 'stage'|'discard', index: number) => client.request({
    kind: 'workspaceFiles.scm', action, repo: repo().id, revision: repo().revision, ids: [repo().changes[index].id],
  })
  mock.warn.mockImplementation(async (_message, _opts, yes) => yes)
  send('discard', 2)
  await vi.waitFor(() => expect(repo().busy).toBe(false))
  expect(mock.remove).not.toHaveBeenCalled()
  expect(a.clean).not.toHaveBeenCalled()
  const save = vi.fn()
  mock.textDocuments.push({ uri: makeUri('/notes/start.md'), isDirty: true, save })
  send('stage', 1)
  await vi.waitFor(() => expect(a.add).toHaveBeenCalledWith(['/notes/start.md']))
  expect(save).not.toHaveBeenCalled()
  client.request({ kind: 'workspaceFiles.scm', action: 'draft', repo: repo().id, text: 'keep me', base: 0, previous: '' })
  mock.warn.mockReset()
  client.request({ kind: 'workspaceFiles.scm', action: 'commit', repo: repo().id, revision: repo().revision, text: 'keep me' })
  await vi.waitFor(() => expect(mock.warn).toHaveBeenCalled())
  expect(a.commit).not.toHaveBeenCalled()
  expect(repo().draft).toBe('keep me')
})

it('同一仓库的标签、文件和折叠目录同步 Git 状态；忽略项不冒泡；收起即退订', async () => {
  const dispose = vi.fn()
  let changed!: () => void
  const change = (path: string, status: number) => ({ uri: makeUri('/notes/' + path), status })
  const state = {
    onDidChange: (fn: () => void) => { changed = fn; return { dispose } },
    mergeChanges: [change('drafts/deep/conflict.md', 17)],
    indexChanges: [change('start.md', 1), change('drafts/old.md', 0)],
    workingTreeChanges: [change('start.md', 5)], untrackedChanges: [change('new.json', 7)],
  }
  const checkIgnore = vi.fn(async () => new Set(['/notes/tmp']))
  const repo = { rootUri: makeUri('/notes'), state, checkIgnore }
  const event = () => ({ dispose() {} })
  const api = { repositories: [repo], onDidOpenRepository: event, onDidCloseRepository: event, getRepository: () => repo }
  mock.git.mockReturnValue({ activate: async () => ({ enabled: true, getAPI: () => api }) })
  files.set('/notes/new.json', fileType)
  files.set('/notes/tmp', dirType)
  mock.tabGroups.push({ viewColumn: 2, tabs: [
    { label: 'start.md', input: new vscode.TabInputCustom(makeUri('/notes/start.md'), 'test') },
  ] })
  const client = mount()
  expect(mock.git).not.toHaveBeenCalled()
  client.request({ kind: 'workspaceFiles.toggle' })
  const git = (name: string) => client.snapshot()?.entries.find(entry => entry.name === name)?.git
  await vi.waitFor(() => expect(git('start.md')).toBe('modified'))
  expect(client.snapshot()?.tabs[0]?.git).toBe('modified')
  expect(git('drafts')).toBe('conflict')
  expect(git('notes')).toBe('conflict')
  expect(git('new.json')).toBe('untracked')
  await vi.waitFor(() => expect(git('tmp')).toBe('ignored'))
  expect(isHostToWebview(client.snapshot())).toBe(true)
  expect(isHostToWebview({ ...client.snapshot(), tabs: [{ id: 'x', name: 'x', git: 'bogus' }] })).toBe(false)
  state.mergeChanges = []
  state.workingTreeChanges = []
  changed()
  await vi.waitFor(() => expect(git('start.md')).toBe('added'))
  expect(git('drafts')).toBe('stagedModified')
  state.indexChanges = []
  state.untrackedChanges = []
  changed()
  await vi.waitFor(() => expect(git('notes')).toBeUndefined())
  expect(client.snapshot()?.tabs[0]?.git).toBeUndefined()
  client.request({ kind: 'workspaceFiles.toggle' })
  expect(dispose).toHaveBeenCalledOnce()
})

it('删除只装饰文件；目录按每个文件的最终状态汇总，修改优先于未跟踪', async () => {
  const change = (name: string, status: number) => ({ uri: makeUri('/notes/' + name), status })
  const event = () => ({ dispose() {} })
  const state = {
    indexChanges: [change('drafts/old.md', 0), change('schemas/removed.md', 2), change('empty/staged.md', 2)],
    workingTreeChanges: [change('drafts/old.md', 6), change('drafts/deep/new.md', 7),
      change('schemas/new.json', 7), change('mixed/new.md', 7), change('mixed/tracked.md', 5),
      change('mixed/gone.md', 6), change('empty/gone.md', 6)],
    mergeChanges: [], onDidChange: event,
  }
  const repo = { rootUri: makeUri('/notes'), state }
  const api = { repositories: [repo], onDidOpenRepository: event, onDidCloseRepository: event, getRepository: () => repo }
  mock.git.mockReturnValue({ activate: async () => ({ enabled: true, getAPI: () => api }) })
  for (const name of ['schemas', 'mixed', 'empty']) files.set('/notes/' + name, dirType)
  mock.tabGroups.push({ viewColumn: 2, tabs: [state.workingTreeChanges[0], state.indexChanges[1]].map(({ uri }) => ({
    label: uri.path, input: new vscode.TabInputCustom(uri, 'test'),
  })) })
  const client = mount()
  client.request({ kind: 'workspaceFiles.toggle' })
  await vi.waitFor(() => expect(client.snapshot()?.tabs.map(row => row.git)).toEqual(['deleted', 'stagedDeleted']))
  const folder = (name: string) => client.snapshot()?.entries.find(row => row.name === name)
  expect(folder('drafts')).toMatchObject({ git: 'untracked' })
  expect(folder('schemas')).toMatchObject({ git: 'untracked' })
  expect(folder('mixed')).toMatchObject({ git: 'modified' })
  expect(folder('empty')).toBeDefined()
  expect(folder('empty')?.git).toBeUndefined()
})

it('工作树 TYPE_CHANGED (11) 和普通修改一样标记已打开文件及折叠目录，冲突优先', async () => {
  const uri = makeUri('/notes/drafts/old.md')
  let changed!: () => void
  const event = () => ({ dispose() {} })
  const state = {
    indexChanges: [], workingTreeChanges: [{ uri, status: 11 }], mergeChanges: [] as { uri: vscode.Uri; status: number }[],
    onDidChange: (fn: () => void) => { changed = fn; return event() },
  }
  const repo = { rootUri: makeUri('/notes'), state }
  const api = { repositories: [repo], onDidOpenRepository: event, onDidCloseRepository: event, getRepository: () => repo }
  mock.git.mockReturnValue({ activate: async () => ({ enabled: true, getAPI: () => api }) })
  mock.tabGroups.push({ viewColumn: 2, tabs: [{ label: 'old.md', input: new vscode.TabInputCustom(uri, 'test') }] })
  const client = mount()
  client.request({ kind: 'workspaceFiles.toggle' })
  const folder = () => client.snapshot()?.entries.find(row => row.name === 'drafts')
  await vi.waitFor(() => expect(client.snapshot()?.tabs[0]?.git).toBe('modified'))
  expect(folder()).toMatchObject({ expanded: false, git: 'modified' })
  state.mergeChanges.push({ uri, status: 18 })
  changed()
  await vi.waitFor(() => expect(folder()?.git).toBe('conflict'))
  expect(client.snapshot()?.tabs[0]?.git).toBe('conflict')
})

it('独立未跟踪组：旧 API separate 从实际 Git 补齐，mixed 与新版用快照，hidden 清空', async () => {
  const root = await mkdtemp(join(tmpdir(), 'vsidian-untracked-'))
  const target = (path: string) => makeUri(join(root, path))
  const note = 'drafts/新 笔记.md'
  const apiOnly = { uri: target('api-only.md'), status: 7 }
  const event = () => ({ dispose() {} })
  let changed!: () => void
  const state = {
    onDidChange: (fn: () => void) => { changed = fn; return event() },
    indexChanges: [] as typeof apiOnly[], mergeChanges: [], workingTreeChanges: [] as typeof apiOnly[],
    untrackedChanges: undefined as typeof apiOnly[] | undefined,
  }
  const repo = { rootUri: makeUri(root), state, checkIgnore: async () => new Set<string>() }
  const api = { git: { path: 'git' }, repositories: [repo], onDidOpenRepository: event, onDidCloseRepository: event, getRepository: () => repo }
  mock.git.mockReturnValue({ activate: async () => ({ enabled: true, getAPI: () => api }) })
  mock.trusted = true
  mock.untrackedMode = 'separate'
  const refresh = vi.fn()
  const closed: Promise<void>[] = []
  const { execFile } = childProcess
  let git: WorkspaceFileGit | undefined
  try {
    // 中止旧查询时回调可能先于进程退出；Windows 上此时 cwd 仍被占用。
    vi.spyOn(childProcess, 'execFile').mockImplementation((...args) => {
      const child = execFile(...args)
      if (args[2]?.cwd === root) closed.push(new Promise(resolve => child.once('close', () => resolve())))
      return child
    })
    execFileSync('git', ['init', '--quiet'], { cwd: root })
    await mkdir(join(root, 'drafts'))
    await writeFile(join(root, '.gitignore'), '*.tmp\n')
    await writeFile(join(root, 'tracked.md'), 'clean')
    execFileSync('git', ['add', '--', '.gitignore', 'tracked.md'], { cwd: root })
    await writeFile(join(root, note), 'new')
    await writeFile(join(root, 'ignored.tmp'), 'ignored')
    git = new WorkspaceFileGit(refresh)
    const paths = [note, 'tracked.md', 'ignored.tmp', 'drafts', 'api-only.md']
    const targets = new Map(paths.map(path => [path, { uri: target(path) }]))
    const statuses = () => {
      const snapshot: WorkspaceFilesSnapshot = {
        kind: 'workspaceFiles.snapshot', open: true, canCreate: true, loading: false,
        tabs: paths.slice(0, 3).map(id => ({ id, name: id })),
        entries: [{ id: 'drafts', name: 'drafts', level: 1, kind: 'folder', expanded: false, actions: [] },
          { id: 'api-only.md', name: 'api-only.md', level: 1, kind: 'file', actions: [] }],
      }
      git!.decorate(snapshot, targets)
      return [...snapshot.tabs, ...snapshot.entries].map(row => row.git)
    }
    await vi.waitFor(() => expect(statuses()).toEqual(['untracked', undefined, undefined, 'untracked', undefined]))

    // 暂存删除后同名文件重新出现，旧 API 补查的 U 与新 API 的未跟踪组一致。
    state.indexChanges = [{ uri: target(note), status: 2 }]
    changed()
    await vi.waitFor(() => expect(statuses()).toEqual(['untracked', undefined, undefined, 'untracked', undefined]))
    state.indexChanges = []
    mock.untrackedMode = 'mixed'
    state.workingTreeChanges = [apiOnly]
    changed()
    expect(statuses()).toEqual([undefined, undefined, undefined, undefined, 'untracked'])
    mock.untrackedMode = 'separate'
    state.workingTreeChanges = []
    state.untrackedChanges = [apiOnly]
    changed()
    expect(statuses()).toEqual([undefined, undefined, undefined, undefined, 'untracked'])
    state.untrackedChanges = undefined
    changed()
    mock.untrackedMode = 'hidden'
    changed()
    // 标记同步清空，只有最后一次暂存类型补查完成后总数才从未知变成 0。
    await vi.waitFor(() => expect(git!.changeCount).toBe(0))
    expect(closed.length).toBeGreaterThan(0)
    await Promise.all(closed)
    expect(statuses()).toEqual(paths.map(() => undefined))
  } finally {
    git?.dispose()
    await Promise.all(closed)
    await rm(root, { recursive: true, force: true })
  }
})

it('最低宿主的 Git API 没有 checkIgnore 时批量识别含空格、中文的忽略项', async () => {
  const root = await mkdtemp(join(tmpdir(), 'vsidian-sidebar-'))
  const event = () => ({ dispose() {} })
  const repo = { rootUri: makeUri(root), state: { indexChanges: [], workingTreeChanges: [], mergeChanges: [], onDidChange: event } }
  const api = { git: { path: 'git' }, repositories: [repo], onDidOpenRepository: event, onDidCloseRepository: event, getRepository: () => repo }
  mock.trusted = true
  mock.git.mockReturnValue({ activate: async () => ({ enabled: true, getAPI: () => api }) })
  const refresh = vi.fn()
  const git = new WorkspaceFileGit(refresh)
  try {
    execFileSync('git', ['init', '--quiet'], { cwd: root })
    await writeFile(join(root, '.gitignore'), '*.tmp\n')
    const tabs = ['未跟踪.md', '临时 文件.tmp', '另一个.tmp'].map(name => ({ name, id: name }))
    const targets = new Map(tabs.map(tab => [tab.id, { uri: makeUri(join(root, tab.name)) }]))
    const snapshot: WorkspaceFilesSnapshot = { kind: 'workspaceFiles.snapshot', open: true, canCreate: true, loading: false, tabs, entries: [] }
    await vi.waitFor(() => expect(refresh).toHaveBeenCalled())
    git.decorate(snapshot, targets)
    await vi.waitFor(() => {
      git.decorate(snapshot, targets)
      expect(snapshot.tabs.map(t => t.git)).toEqual([undefined, 'ignored', 'ignored'])
    })
  } finally {
    git.dispose()
    await rm(root, { recursive: true, force: true })
  }
})

it('快照区分移动范围，并把同一目录的多根视图映射到同一个落点身份', async () => {
  mock.extraRoots.push('/notes/drafts', '/share')
  mock.extraRootAuthorities.set('/share', 'server')
  files.set('/share', dirType)
  const client = mount('/notes/drafts/old.md')
  client.request({ kind: 'workspaceFiles.toggle' })
  const rows = (await client.loaded()).entries
  const source = rows.find(row => row.name === 'old.md')!
  const destination = rows.find(row => row.name === 'share')!
  expect(source.move).toEqual(rows.find(row => row.kind === 'root' && row.name === 'notes/drafts')?.move)
  expect(source.move?.scope).not.toBe(destination.move?.scope)
  expect(destination.move?.scope).toBe('file://server')
  mock.stat.mockClear()
  client.request({ kind: 'workspaceFiles.move', id: source.id, directoryId: destination.id })
  expect(mock.stat).not.toHaveBeenCalled()
  expect(mock.renameFile).not.toHaveBeenCalled()
})

it('两个栏目独立收折，切换笔记不重开工作区，展开后恢复子树', async () => {
  const client = mount('/notes/drafts/old.md')
  client.request({ kind: 'workspaceFiles.toggle' })
  const root = await client.id('notes')
  client.request({ kind: 'workspaceFiles.fold', section: 'opened', collapsed: true })
  await vi.waitFor(() => expect(client.snapshot()?.folded?.opened).toBe(true))
  expect(client.snapshot()?.entries.some(entry => entry.name === 'old.md')).toBe(true)
  client.request({ kind: 'workspaceFiles.activate', id: root })
  await vi.waitFor(() => expect(client.snapshot()?.entries).toHaveLength(1))
  const next = mount()
  expect((await next.loaded()).folded).toEqual({ opened: true, workspace: true })
  next.request({ kind: 'workspaceFiles.fold', section: 'workspace', collapsed: false })
  await vi.waitFor(() => expect(next.snapshot()?.entries.some(entry => entry.name === 'old.md')).toBe(true))
  expect(next.snapshot()?.folded?.opened).toBe(true)
  expect(isWebviewToHost({ kind: 'workspaceFiles.fold', section: 'other', collapsed: true })).toBe(false)
})

it('编辑器栏目命令只作用于当前组，关闭不波及其他分组和未列出的标签', async () => {
  const tab = { label: 'start.md', input: new vscode.TabInputCustom(makeUri('/notes/start.md'), 'vsidian') }
  const group = { viewColumn: 2, tabs: [tab, { input: {} }] }
  const save = vi.fn(async () => true)
  const saveOther = vi.fn(async () => true)
  mock.textDocuments.push({ uri: tab.input.uri, isDirty: true, save },
    { uri: makeUri('/elsewhere.md'), isDirty: true, save: saveOther })
  mock.tabGroups.push(group, { viewColumn: 1, tabs: [tab] })
  const client = mount()
  client.request({ kind: 'workspaceFiles.toggle' })
  const id = (await client.loaded()).tabs[0]!.id
  const run = async (action: 'new' | 'save' | 'close') => {
    const message = { kind: 'workspaceFiles.editorAction', action, id } as const
    expect(isWebviewToHost(message)).toBe(true)
    client.request(message)
    await new Promise<void>(resolve => setImmediate(resolve))
  }
  await run('new')
  expect(mock.open.mock.calls[0]?.[0]).toBe('workbench.action.files.newUntitledFile')
  await run('save')
  expect(save).toHaveBeenCalledOnce()
  expect(saveOther).not.toHaveBeenCalled()
  await run('close')
  expect(mock.closeTab.mock.calls[0]?.[0]).toEqual([tab])
  client.setColumn(1)
  await run('close')
  expect(mock.closeTab).toHaveBeenCalledOnce()
  expect(isWebviewToHost({ kind: 'workspaceFiles.editorAction', action: 'other', id })).toBe(false)
})

it('已打开列表取 VS Code 的临时状态，中键和关闭按钮命中当前组的实时标签', async () => {
  const input = new vscode.TabInputCustom(makeUri('/notes/start.md'), 'vsidian')
  const preview = { input, label: 'start.md', isPreview: true, isActive: true, isDirty: false }
  const group = { viewColumn: 2, tabs: [preview] }
  mock.tabGroups.push({ viewColumn: 1, tabs: [{ ...preview }] }, group)
  const client = mount()
  client.request({ kind: 'workspaceFiles.toggle' })
  const [tab] = (await client.loaded()).tabs
  expect(tab).toMatchObject({ name: 'start.md', isPreview: true })
  client.request({ kind: 'workspaceFiles.activate', id: tab!.id, mode: 'keep' })
  await vi.waitFor(() => expect(mock.open).toHaveBeenCalledExactlyOnceWith(
    'vscode.openWith', input.uri, input.viewType, { viewColumn: 2, preview: false },
  ))
  await new Promise<void>(resolve => setImmediate(resolve))
  const latest = { ...preview, isPreview: false, isDirty: true }
  group.tabs = [latest] // VS Code 可在标签变化时重建 Tab。
  mock.closeTab.mockResolvedValue(false) // 取消保存确认，仍保留标签。
  client.request({ kind: 'workspaceFiles.closeTab', id: tab!.id })
  await vi.waitFor(() => expect(mock.closeTab).toHaveBeenCalledTimes(1))
  expect(mock.closeTab.mock.calls[0]![0]).toBe(latest)
  client.request({ kind: 'workspaceFiles.closeTab', id: await client.id('start.md') })
  expect(mock.closeTab).toHaveBeenCalledTimes(1)
})

it('首次加载目录期间，已经显示的标签可以预览和关闭', async () => {
  let finish!: (rows: [string, vscode.FileType][]) => void
  mock.readDirectory.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  const input = new vscode.TabInputCustom(makeUri('/notes/start.md'), 'vsidian')
  const tab = { input, label: 'start.md', isActive: true }
  mock.tabGroups.push({ viewColumn: 2, tabs: [tab] })
  const client = mount()
  client.request({ kind: 'workspaceFiles.toggle' })
  try {
    expect(client.snapshot()?.loading).toBe(true)
    const id = client.snapshot()!.tabs[0]!.id
    expect(await client.previewTarget(id)).toBe('/notes/start.md')
    client.request({ kind: 'workspaceFiles.closeTab', id })
    expect(mock.closeTab).toHaveBeenCalledWith(tab, false)
  } finally {
    finish?.([['start.md', fileType]])
  }
})

it('换组期间或新组快照已更新后，旧行都不能关闭新组同 URI 的标签', async () => {
  const original = { label: 'start.md', isPreview: true, input: new vscode.TabInputCustom(makeUri('/notes/start.md'), 'vsidian') }
  const sameFile = { ...original, isPreview: false }
  mock.tabGroups.push({ viewColumn: 2, tabs: [original] }, { viewColumn: 1, tabs: [sameFile] })
  const client = mount()
  client.request({ kind: 'workspaceFiles.toggle' })
  const fromOldGroup = (await client.loaded()).tabs[0]!.id
  client.setColumn(1)
  client.request({ kind: 'workspaceFiles.closeTab', id: fromOldGroup })
  await new Promise<void>(resolve => setImmediate(resolve))
  expect(mock.closeTab).not.toHaveBeenCalled()

  client.viewChanged()
  const fromNewGroup = await vi.waitFor(() => {
    const latest = client.snapshot()!.tabs[0]!
    expect(latest.id).not.toBe(fromOldGroup)
    return latest.id
  })
  client.request({ kind: 'workspaceFiles.closeTab', id: fromOldGroup })
  await new Promise<void>(resolve => setImmediate(resolve))
  expect(mock.closeTab).not.toHaveBeenCalled()
  client.request({ kind: 'workspaceFiles.closeTab', id: fromNewGroup })
  expect(mock.closeTab.mock.calls[0]![0]).toBe(sameFile)
})

it('没有明确要求保留的文件树打开，使用宿主临时标签', async () => {
  const client = mount()
  client.request({ kind: 'workspaceFiles.toggle' })
  client.request({ kind: 'workspaceFiles.activate', id: await client.id('start.md') })
  await vi.waitFor(() => expect(mock.open).toHaveBeenCalledExactlyOnceWith(
    'vscode.open', matchingUri('/notes/start.md'), { viewColumn: 2, preview: true },
  ))
})

it('新文件以请求指定的临时或保留方式打开；已有持久标签单击不降级', async () => {
  const client = mount()
  client.request({ kind: 'workspaceFiles.toggle' })
  const id = await client.id('start.md')
  client.request({ kind: 'workspaceFiles.activate', id, mode: 'preview' })
  await vi.waitFor(() => expect(mock.open).toHaveBeenCalledExactlyOnceWith(
    'vscode.open', matchingUri('/notes/start.md'), { viewColumn: 2, preview: true },
  ))
  client.request({ kind: 'workspaceFiles.activate', id, mode: 'keep' })
  await vi.waitFor(() => expect(mock.open).toHaveBeenLastCalledWith(
    'vscode.open', matchingUri('/notes/start.md'), { viewColumn: 2, preview: false },
  ))
  const uri = makeUri('/notes/start.md')
  mock.tabGroups.push({ viewColumn: 2, tabs: [{
    input: new vscode.TabInputCustom(uri, 'vsidian'), isPreview: false, isActive: false,
  }] })
  client.request({ kind: 'workspaceFiles.activate', id, mode: 'preview' })
  await vi.waitFor(() => expect(mock.open).toHaveBeenLastCalledWith(
    'vscode.openWith', uri, 'vsidian', { viewColumn: 2, preview: false },
  ))
})

it('协议只接受有界尺寸、完整条目身份与已定义的打开方式', () => {
  expect(isWebviewToHost({ kind: 'workspaceFiles.move', id: 'file', directoryId: 'folder' })).toBe(true)
  expect(isWebviewToHost({ kind: 'workspaceFiles.move', id: 'file', directoryId: '' })).toBe(false)
  expect(isWebviewToHost({ kind: 'workspaceFiles.move', id: 'file', uri: '/folder' })).toBe(false)
  expect(isWebviewToHost({ kind: 'workspaceFiles.resize', dimension: 'width', value: 360 })).toBe(true)
  expect(isWebviewToHost({ kind: 'workspaceFiles.resize', dimension: 'width', value: null })).toBe(false)
  expect(isWebviewToHost({ kind: 'workspaceFiles.resize', dimension: 'openedHeight', value: Infinity })).toBe(false)
  expect(isHostToWebview({ kind: 'workspaceFiles.layout', layout: { width: 280, openedHeight: null } })).toBe(true)
  expect(isHostToWebview({ kind: 'workspaceFiles.layout', layout: { width: 1000, openedHeight: 64 } })).toBe(false)
  expect(isWebviewToHost({ kind: 'workspaceFiles.activate', id: 'file', mode: 'preview', expanded: true })).toBe(false)
  expect(isWebviewToHost({ kind: 'workspaceFiles.activate', id: 'file', mode: 'other' })).toBe(false)
  expect(isWebviewToHost({ kind: 'workspaceFiles.closeTab', id: '' })).toBe(false)
})

it('关闭时不读盘；仅加载展开目录，显示当前文件并响应目录增量', async () => {
  const client = mount()
  expect(mock.readDirectory).not.toHaveBeenCalled()
  expect(client.snapshot()?.open).toBe(false)
  client.request({ kind: 'workspaceFiles.toggle' })
  expect((await client.loaded()).entries.map(row => [row.name, row.kind])).toEqual([
    ['notes', 'root'], ['drafts', 'folder'], ['start.md', 'file'],
  ])
  expect(client.snapshot()?.entries.find(row => row.name === 'start.md')?.current).toBe(true)
  expect(mock.readDirectory.mock.calls.map(([uri]) => uri.path)).toEqual(['/notes'])
  client.request({ kind: 'workspaceFiles.activate', id: await client.id('drafts') })
  await vi.waitFor(() => expect(client.snapshot()?.entries.map(row => row.name)).toContain('old.md'))
  files.set('/notes/drafts/new.md', fileType)
  created(makeUri('/notes/drafts/new.md'))
  await vi.waitFor(() => expect(client.snapshot()?.entries.map(row => row.name)).toContain('new.md'))
  expect(update).toHaveBeenCalledWith('vsidian.workspaceFiles.open', true)
  const next = mount('/notes/drafts/new.md')
  expect((await next.loaded()).entries.find(row => row.name === 'new.md')?.current).toBe(true)
})

it('手动刷新重新读取已展开的目录，不依赖文件监视事件', async () => {
  const client = mount('/notes/drafts/old.md')
  client.request({ kind: 'workspaceFiles.toggle' })
  expect((await client.loaded()).entries.some(row => row.name === 'old.md')).toBe(true)
  files.delete('/notes/drafts/old.md')
  files.set('/notes/drafts/updated.md', fileType)
  files.set('/notes/root-new.md', fileType)

  client.request({ kind: 'workspaceFiles.refresh' })
  await vi.waitFor(() => expect(client.snapshot()?.entries.map(row => row.name)).toEqual([
    'notes', 'drafts', 'updated.md', 'root-new.md', 'start.md',
  ]))
  expect(client.snapshot()?.entries.find(row => row.name === 'drafts')?.expanded).toBe(true)
})

it('文件预览按面板当前快照授权，仅文件条目可读取', async () => {
  files.set('/notes/map #.png', fileType)
  const client = mount('/notes/drafts/old.md')
  client.request({ kind: 'workspaceFiles.toggle' })
  const old = await client.id('old.md')
  const image = await client.id('map #.png')
  expect(await client.previewTarget(old)).toBe('/notes/drafts/old.md')
  expect(await client.previewTarget(await client.id('drafts'))).toBeUndefined()
  expect(await client.previewTarget('/notes/map #.png')).toBeUndefined()
  expect(client.previewMedia(old)).toBeUndefined()
  expect(client.previewMedia(image)).toMatchObject({ scheme: 'vsidian-file-preview' })
  client.request({ kind: 'workspaceFiles.collapseAll' })
  await vi.waitFor(async () => expect(await client.previewTarget(old)).toBeUndefined())
  expect(await client.previewTarget(image)).toBe('/notes/map #.png')
  client.request({ kind: 'workspaceFiles.toggle' })
  expect(client.previewMedia(image)).toBeUndefined()
})

it('文件预览消息只接受条目身份，拒绝混用带任意路径的形态', () => {
  const request = { kind: 'hover.request', sessionId: 'parent', docUri: 'file:///notes/start.md',
    reqId: 1, instanceId: 'hover-1', sourceStart: 0, sourceEnd: 0, target: 'start.md', workspaceFileId: 'known-row' }
  expect(isWebviewToHost(request)).toBe(true)
  expect(isWebviewToHost({ ...request, workspaceFileId: '' })).toBe(false)
  expect(isWebviewToHost({ ...request, directTarget: { fsPath: '/outside/else.md' } })).toBe(false)
  expect(isWebviewToHost({ ...request, linkHref: 'https://example.com' })).toBe(false)
  expect(isWebviewToHost({ ...request, source: { parentInstanceId: 'parent', sourceDocUri: '/a.md' } })).toBe(false)
  expect(isWebviewToHost({ ...request, addonSource: { instanceId: 'main', sourceFsPath: '' } })).toBe(false)
})

it('目录在快照发出后变成符号链接时，拒绝读取旧文件条目', async () => {
  const client = mount('/notes/drafts/old.md')
  client.request({ kind: 'workspaceFiles.toggle' })
  const id = await client.id('old.md')
  files.set('/notes/drafts', dirType | vscode.FileType.SymbolicLink)
  expect(await client.previewTarget(id)).toBeUndefined()
})

it('等待回收站确认期间目录改为符号链接时，不操作旧条目下的文件', async () => {
  const client = mount('/notes/drafts/old.md')
  client.request({ kind: 'workspaceFiles.toggle' })
  const id = await client.id('old.md')
  mock.showQuickPick.mockImplementation(items => Promise.resolve(items.find((item: { label: string }) => item.label === 'workspaceFiles.trash')))
  mock.warn.mockImplementationOnce(async () => {
    files.set('/notes/drafts', dirType | vscode.FileType.SymbolicLink)
    return 'workspaceFiles.trash'
  })
  client.request({ kind: 'workspaceFiles.manage', id })
  await vi.waitFor(() => expect(mock.error).toHaveBeenCalledTimes(1))
  expect(mock.remove).not.toHaveBeenCalled()
})

it.runIf(process.platform === 'win32' || process.platform === 'darwin')('大小写异写的嵌套工作区根不能改名或入回收站', async () => {
  mock.extraRoots.push('/notes/DrAfTs')
  files.set('/notes/DrAfTs', dirType)
  const client = mount()
  client.request({ kind: 'workspaceFiles.toggle' })
  const id = (await client.loaded()).entries.find(row => row.name === 'drafts' && row.kind === 'folder')!.id
  client.request({ kind: 'workspaceFiles.manage', id })
  await vi.waitFor(() => expect(mock.showQuickPick).toHaveBeenCalledTimes(1))
  expect(mock.showQuickPick.mock.calls[0]![0].map((item: { label: string }) => item.label))
    .toEqual(['workspaceFiles.createFile', 'workspaceFiles.createFolder'])
})

it('包含已挂载工作区根的父目录只能新建，路径前缀相同的兄弟目录不受限', async () => {
  const nestedRoot = '/notes/drafts/project'
  mock.extraRoots.push(nestedRoot)
  files.set(nestedRoot, dirType)
  files.set('/notes/drafts-archive', dirType)
  const client = mount()
  client.request({ kind: 'workspaceFiles.toggle' })

  mock.showQuickPick.mockImplementationOnce(items => items.find((item: { label: string }) => item.label === 'workspaceFiles.createFolder'))
  mock.showInputBox.mockResolvedValueOnce('assets')
  client.request({ kind: 'workspaceFiles.manage', id: await client.id('drafts') })
  await vi.waitFor(() => expect(mock.createDirectory).toHaveBeenCalledWith(matchingUri('/notes/drafts/assets')))
  expect(mock.showQuickPick.mock.calls[0]![0].map((item: { label: string }) => item.label))
    .toEqual(['workspaceFiles.createFile', 'workspaceFiles.createFolder'])

  client.request({ kind: 'workspaceFiles.manage', id: await client.id('drafts-archive') })
  await vi.waitFor(() => expect(mock.showQuickPick).toHaveBeenCalledTimes(2))
  expect(mock.showQuickPick.mock.calls[1]![0].map((item: { label: string }) => item.label))
    .toEqual(['workspaceFiles.createFile', 'workspaceFiles.createFolder', 'workspaceFiles.rename', 'workspaceFiles.trash'])
})

it('通过链接挂载的根也保护真实父目录，其他目录仍可管理', async () => {
  mock.extraRoots.push('/project-link')
  files.set('/project-link', dirType | vscode.FileType.SymbolicLink)
  files.set('/notes/drafts/project', dirType)
  files.set('/notes/drafts-archive', dirType)
  mock.realpath.mockImplementation(async path => path === '/project-link' ? '/notes/drafts/project' : path)
  const client = mount()
  client.request({ kind: 'workspaceFiles.toggle' })
  const rows = (await client.loaded()).entries
  expect(rows.find(row => row.name === 'drafts')?.actions).toEqual(['createFile', 'createFolder'])
  expect(rows.find(row => row.name === 'drafts-archive')?.actions).toEqual(['createFile', 'createFolder', 'rename', 'trash'])
})

it.each(['ENOENT', 'ENOTDIR', 'EACCES'])('另一个挂载根返回 %s 时区分已缺失与不可复核', async code => {
  mock.extraRoots.push('/unavailable')
  mock.realpath.mockImplementation(async path => {
    if (path === '/unavailable') throw Object.assign(new Error(code), { code })
    return path
  })
  const client = mount()
  client.request({ kind: 'workspaceFiles.toggle' })
  await vi.waitFor(() => {
    const row = client.snapshot()?.entries.find(entry => entry.name === 'drafts')
    expect(row?.actions).toEqual(code === 'EACCES' ? ['createFile', 'createFolder'] : ['createFile', 'createFolder', 'rename', 'trash'])
  })
})

it('折叠的慢根只暂缓目录重命名和回收，不阻塞浏览或新建', async () => {
  mock.extraRoots.push('/slow')
  files.set('/slow', dirType)
  let finish!: (path: string) => void
  mock.realpath.mockImplementation(async path => path === '/slow' ? new Promise(resolve => { finish = resolve }) : path)
  const client = mount()
  client.request({ kind: 'workspaceFiles.toggle' })
  try {
    const rows = (await client.loaded()).entries
    const drafts = rows.find(row => row.name === 'drafts')!
    expect(rows.some(row => row.name === 'start.md')).toBe(true)
    expect(drafts.actions).toEqual(['createFile', 'createFolder'])
    client.request({ kind: 'workspaceFiles.manage', id: drafts.id })
    await vi.waitFor(() => expect(mock.showQuickPick).toHaveBeenCalledTimes(1))
  } finally {
    finish('/slow')
  }
  await vi.waitFor(() => expect(client.snapshot()?.entries.find(row => row.name === 'drafts')?.actions)
    .toEqual(['createFile', 'createFolder', 'rename', 'trash']))
})

it('链接根的目标从缺失到恢复再移出时，按文件事件更新父目录动作', async () => {
  const project = '/notes/drafts/project'
  mock.extraRoots.push('/project-link')
  mock.realpath.mockImplementation(async path => {
    if (path !== '/project-link') return path
    if (!files.has(project)) throw Object.assign(new Error('not found'), { code: 'ENOENT' })
    return project
  })
  const client = mount()
  client.request({ kind: 'workspaceFiles.toggle' })
  const actions = () => client.snapshot()?.entries.find(row => row.name === 'drafts')?.actions
  await vi.waitFor(() => expect(actions()).toContain('rename'))
  // drafts 仍折叠，物理根状态的变化与是否加载过这个目录的列表无关。
  files.set(project, dirType)
  created(makeUri(project))
  await vi.waitFor(() => expect(actions()).toEqual(['createFile', 'createFolder']))
  files.delete(project)
  deleted(makeUri(project))
  await vi.waitFor(() => expect(actions()).toEqual(['createFile', 'createFolder', 'rename', 'trash']))
})

it.each(['rename', 'trash'] as const)('等待 %s 确认时挂载链接根，不能移走它的真实父目录', async action => {
  files.set('/notes/drafts/project', dirType)
  files.set('/project-link', dirType | vscode.FileType.SymbolicLink)
  mock.realpath.mockImplementation(async path => path === '/project-link' ? '/notes/drafts/project' : path)
  const client = mount()
  client.request({ kind: 'workspaceFiles.toggle' })
  const id = await client.id('drafts')
  const prompt = action === 'rename' ? mock.showInputBox : mock.warn
  prompt.mockImplementationOnce(async () => {
    mock.extraRoots.push('/project-link')
    return action === 'rename' ? 'renamed-drafts' : 'workspaceFiles.trash'
  })
  client.request({ kind: 'workspaceFiles.action', action, id })
  await vi.waitFor(() => expect(prompt).toHaveBeenCalledTimes(1))
  await new Promise<void>(resolve => setImmediate(resolve))
  expect(mock.renameFile).not.toHaveBeenCalled()
  expect(mock.remove).not.toHaveBeenCalled()
})

it.each([
  { action: 'rename', phase: '对话', prompt: mock.showInputBox, answer: 'renamed' },
  { action: 'trash', phase: '对话', prompt: mock.warn, answer: 'workspaceFiles.trash' },
  { action: 'rename', phase: '路径复核', prompt: mock.showInputBox, answer: 'renamed' },
  { action: 'trash', phase: '路径复核', prompt: mock.warn, answer: 'workspaceFiles.trash' },
])('$action 在 $phase 期间挂载子工作区根时，不移动父目录', async ({ action, phase, prompt, answer }) => {
  const nestedRoot = '/notes/drafts/project'
  files.set(nestedRoot, dirType)
  const client = mount()
  client.request({ kind: 'workspaceFiles.toggle' })
  const id = await client.id('drafts')
  const mountNestedRoot = vi.fn(() => mock.extraRoots.push(nestedRoot))

  mock.showQuickPick.mockImplementationOnce(items => items.find((item: { label: string }) => item.label === `workspaceFiles.${action}`))
  prompt.mockImplementationOnce(async () => {
    if (phase === '对话') mountNestedRoot()
    return answer
  })
  if (phase === '路径复核') {
    const stat = mock.stat.getMockImplementation()!
    mock.stat.mockImplementation(async (uri: vscode.Uri) => {
      const result = await stat(uri)
      if (uri.path === '/notes/drafts') mountNestedRoot()
      return result
    })
  }
  client.request({ kind: 'workspaceFiles.manage', id })
  await vi.waitFor(() => expect(mountNestedRoot).toHaveBeenCalledTimes(1))
  expect(mock.renameFile).not.toHaveBeenCalled()
  expect(mock.applyEdit).not.toHaveBeenCalled()
  expect(mock.remove).not.toHaveBeenCalled()
})

it('来源图片别名单文件读取；重定向的路径和非图片不获授权', async () => {
  const client = mount('/notes/drafts/old.md')
  client.request({ kind: 'workspaceFiles.toggle' })
  const owner = await client.id('old.md')
  const uri = makeUri('/notes/drafts/src.png')
  const source = makeUri('/notes/drafts/old.md')
  const active = () => true
  files.set('/notes/drafts/src.png', fileType)
  expect(client.previewSourceAsset(owner, makeUri('/notes/drafts/old.md'), source, active)).toBeUndefined()
  expect(client.previewSourceAsset(owner, makeUri('/outside/sibling.png'), source, active)).toBeUndefined()
  const alias = client.previewSourceAsset(owner, uri, source, active)!
  sidebar.registerMediaResources()
  const provider = mock.mediaProvider.mock.calls[0]![1] as vscode.FileSystemProvider
  mock.readFile.mockResolvedValueOnce(Uint8Array.of(1))
  expect(await provider.readFile(alias)).toEqual(Uint8Array.of(1))
  expect(mock.readFile).toHaveBeenCalledExactlyOnceWith(uri)
  files.set('/notes/drafts', dirType | vscode.FileType.SymbolicLink)
  await expect(provider.readFile(alias)).rejects.toThrow()
  expect(mock.readFile).toHaveBeenCalledTimes(1)
})

it('来源资源须仍有租约并位于当前来源根', async () => {
  const client = mount()
  client.request({ kind: 'workspaceFiles.toggle' })
  const owner = await client.id('start.md')
  mock.extraRoots.push('/another')
  files.set('/another', dirType)
  files.set('/another/drawing.png', fileType)
  let alive = true
  const alias = client.previewSourceAsset(owner, makeUri('/another/drawing.png'),
    makeUri('/another/sub/note.md'), () => alive)!
  sidebar.registerMediaResources()
  const provider = mock.mediaProvider.mock.calls[0]![1] as vscode.FileSystemProvider
  expect(await provider.stat(alias)).toMatchObject({ type: fileType })
  alive = false
  await expect(provider.stat(alias)).rejects.toMatchObject({ code: 'FileNotFound' })
  alive = true
  mock.extraRoots.pop()
  await expect(provider.stat(alias)).rejects.toMatchObject({ code: 'FileNotFound' })
})

it('源码中明确引用的相对图片才有资格取得别名', () => {
  const text = [
    '![相对图片](../shown.png)', '', '![引用型图片][ref]', '', '[ref]: photo.png',
    '', '<img src="native.png" srcset="native.png 1x, large.png 2x">', '',
    '![外站](https://example.com/foreign.png)', '',
    '```md', '![代码示例](not-drawn.png)', '```',
  ].join('\n')
  expect(previewSourceImagePaths(text, '/notes/sub/note.md',
    { rootDir: '/notes', docDir: '/notes/sub', isWindowsHost: false })).toEqual(new Set([
    '/notes/shown.png', '/notes/sub/photo.png', '/notes/sub/native.png', '/notes/sub/large.png',
  ]))
})

it('UNC 主机名大小写不同也能保护未保存文档', async () => {
  mock.rootAuthority = 'SERVER'
  const client = mount()
  client.request({ kind: 'workspaceFiles.toggle' })
  const id = await client.id('drafts')
  mock.textDocuments.push({ uri: { ...makeUri('/notes/drafts/old.md'), authority: 'server' }, isDirty: true })
  mock.showQuickPick.mockImplementation(items => Promise.resolve(items.find((item: { label: string }) => item.label === 'workspaceFiles.trash')))
  mock.warn.mockResolvedValue('workspaceFiles.trash')
  client.request({ kind: 'workspaceFiles.manage', id })
  await vi.waitFor(() => expect(mock.warn).toHaveBeenCalledTimes(2))
  expect(mock.remove).not.toHaveBeenCalled()
})

it('折叠所有文件夹保留根目录，并清除子目录的展开状态', async () => {
  files.set('/notes/drafts/reference', dirType)
  files.set('/notes/drafts/reference/paper.md', fileType)
  const client = mount('/notes/drafts/reference/paper.md')
  client.request({ kind: 'workspaceFiles.toggle' })
  expect((await client.loaded()).entries.find(row => row.name === 'paper.md')?.current).toBe(true)

  const drafts = await client.id('drafts')
  client.request({ kind: 'workspaceFiles.collapseAll' })
  await vi.waitFor(() => expect(client.snapshot()?.entries.map(row => [row.name, row.expanded])).toEqual([
    ['notes', true], ['drafts', false], ['start.md', undefined],
  ]))
  client.viewChanged()
  client.request({ kind: 'workspaceFiles.activate', id: drafts })
  await vi.waitFor(() => expect(client.snapshot()?.entries.find(row => row.name === 'reference')?.expanded).toBe(false))
  expect(client.snapshot()?.entries.some(row => row.name === 'paper.md')).toBe(false)
})

it('在当前目录新建文件，名称校验拒绝路径，且不覆盖已有文件', async () => {
  const client = mount('/notes/drafts/old.md')
  client.request({ kind: 'workspaceFiles.toggle' })
  await client.loaded()
  mock.showInputBox.mockImplementationOnce((options: vscode.InputBoxOptions) => {
    expect(options.validateInput?.('../outside.md')).toBe('workspaceFiles.invalidName')
    return Promise.resolve('old.md')
  })
  client.request({ kind: 'workspaceFiles.create', entry: 'file' })
  await vi.waitFor(() => expect(mock.error).toHaveBeenCalledTimes(1))
  expect(mock.applyEdit).not.toHaveBeenCalled()

  mock.showInputBox.mockResolvedValueOnce('新笔记.md')
  client.request({ kind: 'workspaceFiles.create', entry: 'file' })
  await vi.waitFor(() => expect(mock.open).toHaveBeenCalledWith('vscode.open', matchingUri('/notes/drafts/新笔记.md'), {
    preview: false, viewColumn: 2,
  }))
  expect(mock.createFile).toHaveBeenCalledWith(matchingUri('/notes/drafts/新笔记.md'), { overwrite: false })
})

it('折叠目录后栏顶仍在当前笔记的父目录新建', async () => {
  files.set('/notes/drafts/deep', dirType)
  files.set('/notes/drafts/deep/note.md', fileType)
  const client = mount('/notes/drafts/deep/note.md')
  client.request({ kind: 'workspaceFiles.toggle' })
  await client.loaded()
  client.request({ kind: 'workspaceFiles.collapseAll' })
  await vi.waitFor(() => expect(client.snapshot()?.entries.find(row => row.name === 'deep')).toBeUndefined())
  mock.showInputBox.mockResolvedValueOnce('旁边的新文件.md')
  client.request({ kind: 'workspaceFiles.create', entry: 'file' })
  await vi.waitFor(() => expect(mock.createFile).toHaveBeenCalledWith(
    matchingUri('/notes/drafts/deep/旁边的新文件.md'), { overwrite: false },
  ))
})

it('文件型 Notebook 出现在同组标签，并切回已打开的原编辑器模型', async () => {
  const uri = makeUri('/notes/research.ipynb')
  const model = { uri, notebookType: 'jupyter-notebook', isDirty: true }
  mock.notebookDocuments.push(model)
  mock.tabGroups.push({ viewColumn: 2, tabs: [{
    label: 'research.ipynb', isActive: false, isPreview: false, input: new vscode.TabInputNotebook(uri, model.notebookType),
  }] })
  const client = mount()
  client.request({ kind: 'workspaceFiles.toggle' })
  const row = (await client.loaded()).tabs.find(tab => tab.name === 'research.ipynb')!
  expect(row.id.startsWith(`tab:notebook:jupyter-notebook|${uri.toString()}|group:`)).toBe(true)
  client.request({ kind: 'workspaceFiles.activate', id: row.id })
  await vi.waitFor(() => expect(mock.showNotebook).toHaveBeenCalledExactlyOnceWith(model, { viewColumn: 2, preview: false }))
})

it('目录管理能在所选目录新建文件夹；文件改名走宿主 WorkspaceEdit', async () => {
  const client = mount()
  client.request({ kind: 'workspaceFiles.toggle' })
  const folderId = await client.id('drafts')
  mock.showQuickPick.mockImplementationOnce(items => Promise.resolve(items.find((item: { label: string }) => item.label === 'workspaceFiles.createFolder')))
  mock.showInputBox.mockResolvedValueOnce('子目录')
  client.request({ kind: 'workspaceFiles.manage', id: folderId })
  await vi.waitFor(() => expect(mock.createDirectory).toHaveBeenCalledWith(matchingUri('/notes/drafts/子目录')))
  mock.showQuickPick.mockImplementationOnce(items => Promise.resolve(items.find((item: { label: string }) => item.label === 'workspaceFiles.rename')))
  mock.showInputBox.mockResolvedValueOnce('renamed.md')
  client.request({ kind: 'workspaceFiles.manage', id: await client.id('start.md') })
  await vi.waitFor(() => expect(mock.applyEdit).toHaveBeenCalledTimes(1))
  expect(mock.renameFile).toHaveBeenCalledWith(matchingUri('/notes/start.md'), matchingUri('/notes/renamed.md'), { overwrite: false })
})

it('文件树发布行级操作，右键命令用同一宿主流程直接新建于目标目录', async () => {
  const client = mount()
  client.request({ kind: 'workspaceFiles.toggle' })
  const entries = (await client.loaded()).entries
  expect(entries.map(row => [row.kind, row.actions])).toEqual([
    ['root', ['createFile', 'createFolder']],
    ['folder', ['createFile', 'createFolder', 'rename', 'trash']],
    ['file', ['rename', 'trash']],
  ])
  const request = { kind: 'workspaceFiles.action', id: await client.id('drafts'), action: 'createFolder' } as const
  expect(isWebviewToHost(request)).toBe(true)
  expect(isWebviewToHost({ ...request, action: 'delete' })).toBe(false)
  mock.showInputBox.mockResolvedValueOnce('context-created')
  client.request(request)
  await vi.waitFor(() => expect(mock.createDirectory).toHaveBeenCalledExactlyOnceWith(
    matchingUri('/notes/drafts/context-created'),
  ))
  expect(mock.showQuickPick).not.toHaveBeenCalled()
})

it('可信目录的导出动作只接受本面板条目 ID，并传递真正的文件夹 URI', async () => {
  mock.trusted = true
  const client = mount()
  client.request({ kind: 'workspaceFiles.toggle' })
  const entries = (await client.loaded()).entries
  expect(entries.find(row => row.name === 'drafts')?.actions).toContain('exportMarkdown')
  expect(entries.find(row => row.name === 'start.md')?.actions).not.toContain('exportMarkdown')
  client.request({ kind: 'workspaceFiles.action', id: await client.id('drafts'), action: 'exportMarkdown' })
  await vi.waitFor(() => expect(mock.open).toHaveBeenCalledWith(
    'onegayi.vsidian.markdownExport.folder', matchingUri('/notes/drafts'),
  ))
  mock.trusted = false
  client.request({ kind: 'workspaceFiles.action', id: await client.id('drafts'), action: 'exportMarkdown' })
  client.request({ kind: 'workspaceFiles.action', id: await client.id('start.md'), action: 'exportMarkdown' })
  await new Promise<void>(resolve => setImmediate(resolve))
  expect(mock.open).toHaveBeenCalledTimes(1)
})

it('操作由当前宿主重验；旧菜单不能回收新挂载根的父目录', async () => {
  const client = mount()
  client.request({ kind: 'workspaceFiles.toggle' })
  const folder = (await client.loaded()).entries.find(row => row.name === 'drafts')!
  expect(folder.actions).toContain('trash')
  mock.extraRoots.push('/notes/drafts/project')
  mock.warn.mockResolvedValue('workspaceFiles.trash')
  client.request({ kind: 'workspaceFiles.action', id: folder.id, action: 'trash' })
  await new Promise<void>(resolve => setImmediate(resolve))
  expect(mock.warn).not.toHaveBeenCalled()
  expect(mock.remove).not.toHaveBeenCalled()
})

it('目录读取未返回时，旧菜单的展开动作不会把已展开的目录反转', async () => {
  const client = mount()
  client.request({ kind: 'workspaceFiles.toggle' })
  const id = await client.id('drafts')
  const list = mock.readDirectory.getMockImplementation()!
  let finishRead!: () => void
  const pendingRead = new Promise<void>(resolve => { finishRead = resolve })
  mock.readDirectory.mockImplementation(async (uri: vscode.Uri) => {
    if (uri.path === '/notes/drafts') await pendingRead
    return list(uri)
  })
  client.request({ kind: 'workspaceFiles.activate', id })
  await vi.waitFor(() => expect(mock.readDirectory).toHaveBeenCalledWith(matchingUri('/notes/drafts')))
  expect(client.snapshot()?.entries.find(row => row.id === id)?.expanded).toBe(false)
  client.request({ kind: 'workspaceFiles.activate', id, expanded: true })
  finishRead()
  await vi.waitFor(() => expect(client.snapshot()?.entries.map(row => row.name)).toContain('old.md'))
  expect(client.snapshot()?.entries.find(row => row.id === id)?.expanded).toBe(true)
  expect(isWebviewToHost({ kind: 'workspaceFiles.activate', id, expanded: 'false' })).toBe(false)
})

it('目录入回收站前检查未保存内容，确认后也不退回永久删除', async () => {
  const client = mount()
  client.request({ kind: 'workspaceFiles.toggle' })
  const id = await client.id('drafts')
  mock.showQuickPick.mockImplementation(items => Promise.resolve(items.find((item: { label: string }) => item.label === 'workspaceFiles.trash')))
  mock.warn.mockResolvedValue('workspaceFiles.trash')
  mock.textDocuments.push({ uri: makeUri('/notes/drafts/old.md'), isDirty: true })
  client.request({ kind: 'workspaceFiles.manage', id })
  await vi.waitFor(() => expect(mock.warn).toHaveBeenCalledTimes(2))
  expect(mock.warn.mock.calls[0]).toEqual(['workspaceFiles.trashFolderPrompt', { modal: true }, 'workspaceFiles.trash'])
  expect(mock.remove).not.toHaveBeenCalled()

  mock.textDocuments.length = 0
  mock.notebookDocuments.push({ uri: makeUri('/notes/drafts/research.ipynb'), isDirty: true })
  client.request({ kind: 'workspaceFiles.manage', id })
  await vi.waitFor(() => expect(mock.warn).toHaveBeenCalledTimes(4))
  expect(mock.remove).not.toHaveBeenCalled()

  mock.notebookDocuments.length = 0
  mock.remove.mockRejectedValueOnce(vscode.FileSystemError.Unavailable(makeUri('/notes/drafts')))
  client.request({ kind: 'workspaceFiles.manage', id })
  await vi.waitFor(() => expect(mock.error).toHaveBeenCalledTimes(1))
  expect(mock.remove).toHaveBeenCalledTimes(1)
  expect(mock.remove).toHaveBeenCalledWith(matchingUri('/notes/drafts'), { recursive: true, useTrash: true })
})

it.each([
  { scheme: 'file', hostKind: 'Workspace' },
  { scheme: 'vscode-remote', hostKind: 'UI' },
] as const)('Remote SSH $hostKind 宿主的 $scheme 文件保留改名，不提供回收站', async ({ scheme, hostKind }) => {
  mock.remoteName = 'ssh-remote'
  mock.rootScheme = scheme
  mock.rootAuthority = scheme === 'vscode-remote' ? 'ssh-remote+mock-host' : ''
  sidebar.dispose()
  sidebar = makeSidebar(vscode.ExtensionKind[hostKind])
  const file = vscode.Uri.joinPath(vscode.workspace.workspaceFolders![0]!.uri, 'start.md')
  const client = mount(file)
  client.request({ kind: 'workspaceFiles.toggle' })
  const id = await client.id('start.md')

  mock.showQuickPick.mockImplementationOnce((items: vscode.QuickPickItem[]) =>
    items.find(item => item.label === 'workspaceFiles.trash') ?? items.find(item => item.label === 'workspaceFiles.rename'))
  mock.warn.mockResolvedValue('workspaceFiles.trash')
  mock.showInputBox.mockResolvedValueOnce('renamed.md')
  client.request({ kind: 'workspaceFiles.manage', id })
  await vi.waitFor(() => expect(mock.showQuickPick).toHaveBeenCalledTimes(1))
  expect(mock.showQuickPick.mock.calls[0]![0].map((item: { label: string }) => item.label)).toEqual(['workspaceFiles.rename'])
  const targetUri = (path: string) => expect.objectContaining({ scheme, authority: mock.rootAuthority, path })
  await vi.waitFor(() => expect(mock.renameFile).toHaveBeenCalledExactlyOnceWith(
    targetUri('/notes/start.md'), targetUri('/notes/renamed.md'), { overwrite: false },
  ))
  expect(mock.warn).not.toHaveBeenCalled()
  expect(mock.remove).not.toHaveBeenCalled()
})

it('远程窗口的本机宿主仍能将本机文件移入回收站，不采用永久删除设置', async () => {
  mock.remoteName = 'ssh-remote'
  mock.filesEnableTrash = false
  const client = mount()
  client.request({ kind: 'workspaceFiles.toggle' })
  const id = await client.id('start.md')
  mock.showQuickPick.mockImplementationOnce(items => items.find((item: { label: string }) => item.label === 'workspaceFiles.trash'))
  mock.warn.mockResolvedValueOnce('workspaceFiles.trash')
  client.request({ kind: 'workspaceFiles.manage', id })
  await vi.waitFor(() => expect(mock.remove).toHaveBeenCalledExactlyOnceWith(
    matchingUri('/notes/start.md'), { recursive: false, useTrash: true },
  ))
})

it('只接受合法消息形态、活动面板与当前已发出的树条目', async () => {
  expect(isWebviewToHost({ kind: 'workspaceFiles.manage', id: 8 })).toBe(false)
  expect(isWebviewToHost({ kind: 'workspaceFiles.create', entry: 'link' })).toBe(false)
  const client = mount()
  client.request({ kind: 'workspaceFiles.toggle' })
  const loaded = await client.loaded()
  expect(isHostToWebview(loaded)).toBe(true)
  expect(isHostToWebview({ ...loaded, entries: [{ ...loaded.entries[0], level: -1 }] })).toBe(false)
  const id = await client.id('start.md')
  client.setActive(false)
  client.request({ kind: 'workspaceFiles.manage', id })
  client.setActive(true)
  client.request({ kind: 'workspaceFiles.manage', id: 'tree:file:///notes|file:///outside.md' })
  await client.loaded()
  expect(mock.showQuickPick).not.toHaveBeenCalled()
  expect(mock.open).not.toHaveBeenCalled()
})

it('保活面板从隐藏切回可见时下发 revealCurrent，同面板普通刷新不重置定位记忆', async () => {
  const client = mount()
  client.request({ kind: 'workspaceFiles.toggle' })
  const initialSnapshot = await client.loaded()
  expect(initialSnapshot.revealCurrent).toBeUndefined()

  client.setVisible(false)
  client.setVisible(true)
  const revealed = await vi.waitFor(() => {
    const snap = client.snapshot()
    expect(snap?.revealCurrent).toBe(true)
    return snap!
  })
  expect(isHostToWebview(revealed)).toBe(true)

  client.request({ kind: 'workspaceFiles.refresh' })
  await vi.waitFor(() => {
    const snap = client.snapshot()
    expect(snap).not.toBe(revealed)
    expect(snap?.revealCurrent).toBeUndefined()
  })
})
