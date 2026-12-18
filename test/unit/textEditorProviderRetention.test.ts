// 走真实 provider 的消息入口、DocumentSession 和预算器；只替换 VS Code IO。
import path from 'node:path'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { builtinEnvironments } from 'vitest/runtime'
import * as vscode from 'vscode'
import { createTextEditorProvider } from '../../src/host/textEditorProvider'
import { DocumentSession } from '../../src/host/documentSession'
import { createNativeDiffFallback } from '../../src/host/nativeDiffFallback'
import { WikilinkBlockIdCoordinator } from '../../src/host/wikilinkBlockIdCoordinator'
import { installHostLocale } from '../../src/shared/locales'
import type { HostToWebview, WebviewToHost } from '../../src/shared/protocol'
import type { RetentionBudgetStats } from '../../src/host/panelRetentionBudget'
import type { URI } from 'vscode-uri'
import type { EditorView } from '@codemirror/view'
import type { AddonChannelOutcome } from '../../src/shared/addonPage'

let cm: typeof import('@codemirror/view')
let webviewSync: typeof import('../../src/webview/syncController')
let embedCard: typeof import('../../src/webview/embedCard')
let readingBlocks: typeof import('../../src/webview/readingBlocks')
let readingView: typeof import('../../src/webview/readingView')

beforeAll(async () => {
  // 保持 SSR 导入以虚拟 mock vscode；在同一进程为真实 CM6 装配 DOM。
  const dom = await builtinEnvironments.jsdom.setup(globalThis, {})
  Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList
  ;[cm, webviewSync, embedCard, readingBlocks, readingView] = await Promise.all([
    import('@codemirror/view'), import('../../src/webview/syncController'), import('../../src/webview/embedCard'),
    import('../../src/webview/readingBlocks'), import('../../src/webview/readingView'),
  ])
  return () => dom.teardown(globalThis)
})

type FileCreation = { uri: URI; contents: Uint8Array; overwrite: boolean }

const io = vi.hoisted(() => ({
  openDocument: vi.fn(), stat: vi.fn(), execute: vi.fn(), documents: [] as unknown[],
  createFile: vi.fn(), error: vi.fn(),
  writeFile: vi.fn(), warn: vi.fn(), copy: vi.fn(), openPdf: vi.fn(), showTextDocument: vi.fn(), closeTab: vi.fn(),
  commands: new Map<string, (...args: any[]) => unknown>(),
  documentChanges: [] as Array<(event: unknown) => void>,
}))

vi.mock('../../src/host/pdfExport/pdfExportModal', () => ({
  createPdfExportModal: () => ({ open: io.openPdf, dispose() {} }),
}))

vi.mock('vscode', async () => {
  const [{ URI, Utils }, nodePath] = await Promise.all([import('vscode-uri'), import('node:path')])
  const notesRoot = nodePath.resolve(nodePath.sep, 'vsidian-test', 'notes')
  const event = () => ({ dispose() {} })
  return {
    Uri: Object.assign(URI, { joinPath: Utils.joinPath }),
    ExtensionKind: { UI: 1, Workspace: 2 }, EndOfLine: { LF: 1, CRLF: 2 }, FileType: { File: 1 }, FilePermission: { Readonly: 1 },
    TextDocumentChangeReason: { Undo: 1, Redo: 2 },
    TabInputText: class { constructor(readonly uri: unknown) {} }, TabInputTextDiff: class {},
    TabInputCustom: class { constructor(readonly uri: unknown, readonly viewType: string) {} },
    Range: class { constructor(readonly start: number, readonly end: number) {} },
    WorkspaceEdit: class {
      changes: Array<{ uri: URI; rangeOffset: number; rangeLength: number; text: string }> = []
      creations: FileCreation[] = []
      createFile(uri: URI, options: Omit<FileCreation, 'uri'>) { this.creations.push({ uri, ...options }) }
      entries() { return this.changes.map(({ uri }) => [uri, []]) }
      replace(uri: URI, range: { start: number; end: number }, text: string) {
        this.changes.push({ uri, rangeOffset: range.start, rangeLength: range.end - range.start, text })
      }
      insert(uri: URI, offset: number, text: string) {
        this.replace(uri, { start: offset, end: offset }, text)
      }
      delete(uri: URI, range: { start: number; end: number }) { this.replace(uri, range, '') }
    },
    env: { language: 'en', clipboard: { writeText: io.copy } }, extensions: { onDidChange: event },
    commands: {
      async executeCommand(id: string, ...args: unknown[]) {
        if (id !== 'runCommands') return io.execute(id, ...args)
        const { commands } = args[0] as { commands: Array<string | { command: string; args: unknown[] }> }
        try {
          for (const item of commands) {
            const { command, args: params } = typeof item === 'string' ? { command: item, args: [] } : item
            const handler = io.commands.get(command)
            if (handler) await handler(...params)
            else await io.execute(command, ...params)
          }
        } catch {
          // 1.82.3 的工作台停止后续子命令并显示通知，不向 runCommands 调用者抛错。
        }
      },
      registerCommand: (id: string, fn: (...args: any[]) => unknown) => { io.commands.set(id, fn); return event() },
    },
    window: {
      tabGroups: { all: [], activeTabGroup: {}, onDidChangeTabs: event, onDidChangeTabGroups: event, close: io.closeTab },
      onDidChangeWindowState: event, onDidChangeActiveColorTheme: event, onDidChangeActiveTextEditor: event,
      showWarningMessage: io.warn, showErrorMessage: io.error, showInformationMessage: vi.fn(), showTextDocument: io.showTextDocument,
    },
    workspace: {
      fs: { stat: io.stat, writeFile: io.writeFile, createDirectory: async () => {},
        readDirectory: async () => [], isWritableFileSystem: () => true },
      applyEdit: async (edit: {
        creations: FileCreation[]
        changes: Array<{ uri: URI; rangeOffset: number; rangeLength: number; text: string }>
      }) => {
        for (const { uri, contents, overwrite } of edit.creations) await io.createFile(uri, contents, overwrite)
        for (const { uri, ...change } of edit.changes) {
          const doc = io.documents.find((d) => (d as vscode.TextDocument).uri.toString() === uri.toString()) as ReturnType<typeof document> | undefined
          if (!doc) throw new Error(`Document not found for applyEdit: ${uri.toString()}`)
          doc.apply(change)
          for (const receive of io.documentChanges) receive({ document: doc, contentChanges: [change] })
        }
        return true
      },
      openTextDocument: io.openDocument, getWorkspaceFolder: () => ({ uri: URI.file(notesRoot) }),
      asRelativePath: (uri: URI) => uri.path.split('/').at(-1),
      textDocuments: io.documents, getConfiguration: () => ({ get: (_key: string, fallback: unknown) => fallback }),
      onDidChangeWorkspaceFolders: event, onDidSaveTextDocument: event, onDidChangeConfiguration: event,
      onDidCloseTextDocument: event, registerFileSystemProvider: event,
      registerTextDocumentContentProvider: vi.fn<typeof vscode.workspace.registerTextDocumentContentProvider>(
        () => ({ dispose: vi.fn() }),
      ),
      onDidChangeTextDocument: (receive: (event: unknown) => void) => { io.documentChanges.push(receive); return event() },
    },
    EventEmitter: class { event = event; dispose() {} },
    Disposable: { from: event },
  }
})

const NOTES_ROOT = path.resolve(path.sep, 'vsidian-test', 'notes')
const EXT_ROOT = path.resolve(path.sep, 'vsidian-test', 'ext')
const STORE_ROOT = path.resolve(path.sep, 'vsidian-test', 'store')

function findRegisteredDocument(uri: vscode.Uri): vscode.TextDocument {
  const found = io.documents.find((d) => (d as vscode.TextDocument).uri.toString() === uri.toString())
  if (!found) throw new Error(`Document not found: ${uri.toString()}`)
  return found as vscode.TextDocument
}

function document(name: string, body = '# Source\n') {
  let version = 1
  return { uri: vscode.Uri.file(path.join(NOTES_ROOT, `${name}.md`)), getText: vi.fn(() => body), get version() { return version },
    positionAt: (offset: number) => offset, eol: vscode.EndOfLine.LF, isDirty: false, save: vi.fn(async () => true),
    apply({ rangeOffset, rangeLength, text }: { rangeOffset: number; rangeLength: number; text: string }) {
      body = body.slice(0, rangeOffset) + text + body.slice(rangeOffset + rangeLength)
      version++
    },
  } as unknown as Omit<vscode.TextDocument, 'isDirty'> & { isDirty: boolean;
    apply(change: { rangeOffset: number; rangeLength: number; text: string }): void }
}

function fakePanel() {
  const sent: HostToWebview[] = []
  let receive: (message: unknown) => void
  let onVisibility: (event: { webviewPanel: unknown }) => void
  let onDispose: () => void
  const panel = {
    visible: true, active: false, viewColumn: undefined as vscode.ViewColumn | undefined, options: {},
    webview: {
      html: '', cspSource: 'https://mock.invalid', asWebviewUri: (uri: vscode.Uri) => uri,
      postMessage: vi.fn(async (message: HostToWebview) => { sent.push(message); return true }),
      onDidReceiveMessage: (fn: typeof receive) => { receive = fn; return { dispose() {} } },
    },
    onDidChangeViewState: (fn: typeof onVisibility) => { onVisibility = fn; return { dispose() {} } },
    onDidDispose: (fn: typeof onDispose) => { onDispose = fn; return { dispose() {} } },
    dispose: () => onDispose(),
  }
  const pageId = () => /<meta name="vsidian-page-id" content="([^"]+)">/.exec(panel.webview.html)?.[1]
  let nextBoot = 0
  let bootId: string | undefined
  const send = (message: Record<string, unknown>) => {
    if (message.kind === 'ready') {
      bootId = typeof message.bootId === 'string' ? message.bootId : `boot-${++nextBoot}`
    }
    receive({ pageId: pageId(), bootId, ...message })
  }
  const probe = () => [...sent].reverse().find((m) => m.kind === 'panel.hibernate.probe')
  return {
    panel, sent, pageId, send,
    bootId: () => bootId,
    receive: (message: unknown) => receive(message),
    show(visible: boolean) { panel.visible = visible; onVisibility({ webviewPanel: panel }) },
    ready() {
      send({ kind: 'ready' })
      return sent.find((m) => m.kind === 'init')!.sessionId
    },
    probe,
    ack(request = probe(), canHibernate = true, finish = true) {
      if (!request) return
      send({ kind: 'panel.hibernate.probe.ack', probeId: request.probeId, canHibernate })
      if (canHibernate && finish) send({ kind: 'panel.hibernate.commit.ack', probeId: request.probeId })
    },
  }
}

let provider: ReturnType<typeof createTextEditorProvider>
type AddonPanelHandler = NonNullable<Parameters<typeof createTextEditorProvider>[6]>['handlePanelMessage']
function fixture(withAddons: boolean | AddonPanelHandler = false, subscriptions: vscode.Disposable[] = []) {
  const memento = { get: () => undefined, update: async () => {} }
  const context = { workspaceState: memento, globalState: memento, subscriptions,
    extensionUri: vscode.Uri.file(EXT_ROOT), globalStorageUri: vscode.Uri.file(STORE_ROOT),
    extension: { extensionKind: vscode.ExtensionKind.Workspace } } as unknown as vscode.ExtensionContext
  provider = createTextEditorProvider(context, undefined, undefined, undefined, undefined, undefined, withAddons ? {
    editorResourceRoots: () => [], onPanelsChanged: () => () => {},
    handlePanelMessage: typeof withAddons === 'function' ? withAddons : () => false,
    isEditorGenerationCurrent: () => true, setActivePanelForwarder: () => {}, panelDisposed: () => {},
  } as unknown as NonNullable<Parameters<typeof createTextEditorProvider>[6]> : undefined)
  // 本套件聚焦休眠与代次边界，默认以关闭保活为测试基线（不影响生产默认值）。
  io.commands.get('onegayi.vsidian._test.setRetentionBudgetOverride')?.({ enabled: false })
  return (doc: vscode.TextDocument, ready = true) => {
    const web = fakePanel()
    provider.resolveCustomTextEditor(doc, web.panel as unknown as vscode.WebviewPanel, {} as vscode.CancellationToken)
    return { ...web, sessionId: ready ? web.ready() : undefined }
  }
}

function gate<T = void>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((r) => { resolve = r })
  return { resolve, promise }
}

/** 两个方向独立投递：测试可以让页面发出最终 ACK，但先不让宿主消费。 */
function connectEditor(page: ReturnType<typeof fakePanel>, state: { value?: unknown } = {}) {
  const root = window.document.createElement('div')
  window.document.body.append(root)
  const queued: WebviewToHost[] = []
  let delivered = page.sent.length
  const editor = new webviewSync.WebviewSyncController({
    postMessage: (message) => queued.push(message as WebviewToHost),
    getState: <T,>() => state.value as T | undefined,
    setState: (value) => { state.value = value },
  })
  editor.mount(root)
  const flushToHost = () => {
    for (const message of queued.splice(0)) page.send(message)
  }
  const flushToPage = () => {
    while (delivered < page.sent.length) editor.handleHostMessage(page.sent[delivered++]!)
  }
  flushToHost()
  flushToPage()
  return { editor, queued, root, flushToHost, flushToPage, dispose: () => { editor.dispose(); root.remove() } }
}

/** 用真实引用编辑端口和 CM6 实例；只替换独立的预览装载与来源租约。 */
async function mountLiveRef(
  link: ReturnType<typeof connectEditor>, page: ReturnType<typeof fakePanel>,
  sourceText: string, target: vscode.TextDocument,
): Promise<EditorView> {
  const embed = readingBlocks.splitReadingBlocks(sourceText).find((block) => block.kind === 'embed')!
  const el = readingView.createReadingBlockElement(embed, sourceText)
  link.root.append(el)
  link.editor['embedCards']!.mountBlock(el)
  const request = [...link.queued].reverse().find((m) => m.kind === 'hover.request')!
  expect(request).toBeDefined()
  const text = target.getText()
  const fsPath = target.uri.fsPath
  vi.spyOn(DocumentSession.prototype, 'hasHoverSourcePin').mockReturnValue(true)
  link.editor.handleHostMessage({ kind: 'hover.result', reqId: request.reqId, instanceId: request.instanceId, ok: true,
    target: { fsPath, relPath: 'target.md' }, text, version: target.version, range: { start: 0, end: text.length },
    scope: { kind: 'full' }, depth: 1, expansionPath: [], sourceLeaseId: 'source-1' })
  if (!link.queued.some((m) => m.kind === 'refEdit.bind')) {
    el.querySelector<HTMLButtonElement>(`.${embedCard.EMBED_CARD_CLASS_NAMES.mode}`)!.click()
  }
  expect(link.queued.some((m) => m.kind === 'refEdit.bind')).toBe(true)
  // 预览是桩，真正端口从 bind 开始；不让本地 mock 预览覆盖桩回包。
  const preview = link.queued.indexOf(request)
  link.queued.splice(preview, 1)
  link.flushToHost()
  await vi.waitFor(() => expect(page.sent.some((m) => m.kind === 'refEdit.push' && m.message.kind === 'init')).toBe(true))
  link.flushToPage()
  const view = Array.from(link.root.querySelectorAll<HTMLElement>('.cm-editor'))
    .map((node) => cm.EditorView.findFromDOM(node))
    .find((candidate) => candidate !== null && candidate !== link.editor.getView())!
  expect(view).toBeDefined()
  expect(view.state.doc.toString()).toBe(text)
  return view
}

function setActiveTab(doc: vscode.TextDocument, viewColumn?: vscode.ViewColumn): void {
  Object.assign(vscode.window.tabGroups.activeTabGroup, { viewColumn, activeTab: {
    input: new vscode.TabInputCustom(doc.uri, 'onegayi.vsidian.editor'),
  } })
}

function applyDocChange(doc: ReturnType<typeof document>, change: { rangeOffset: number; rangeLength: number; text: string }) {
  doc.apply(change)
  for (const receive of io.documentChanges) receive({ document: doc, contentChanges: [change] })
}

function stat(doc: vscode.TextDocument) {
  const get = io.commands.get('onegayi.vsidian._test.retentionBudgetStats')!
  return (get() as RetentionBudgetStats).panels.find((panel) => panel.id.startsWith(`${doc.uri.toString()}::`))
}

beforeEach(() => {
  vi.stubEnv('VSIDIAN_TEST_HOOKS', '1')
  installHostLocale('en')
  io.commands.clear()
  io.documents.length = 0
  io.documentChanges.length = 0
  vi.mocked(vscode.workspace.registerTextDocumentContentProvider).mockClear()
  io.execute.mockReset().mockResolvedValue(undefined)
  io.stat.mockReset().mockResolvedValue({ type: 1 })
  io.writeFile.mockReset().mockResolvedValue(undefined)
  io.createFile.mockReset().mockResolvedValue(undefined)
  io.error.mockReset().mockResolvedValue(undefined)
  io.warn.mockReset().mockResolvedValue(undefined)
  io.copy.mockReset().mockResolvedValue(undefined)
  io.openPdf.mockReset()
  io.showTextDocument.mockReset()
  io.closeTab.mockReset().mockResolvedValue(true)
  Object.assign(vscode.window, { activeTextEditor: undefined })
  Object.assign(vscode.window.tabGroups, { all: [] })
  Object.assign(vscode.window.tabGroups.activeTabGroup, { activeTab: undefined, viewColumn: undefined, tabs: [] })
  io.openDocument.mockReset().mockImplementation(async (uri: vscode.Uri) => findRegisteredDocument(uri))
})

afterEach(async () => {
  try {
    await provider?.dispose()
  } finally {
    vi.useRealTimers()
    vi.unstubAllEnvs()
    vi.restoreAllMocks()
  }
})

it('原生 diff 退让：两侧正文先于活动标签到达时，标签就绪触发一次转交', async () => {
  const tab = { label: '对比', isPreview: true, input: undefined } as unknown as vscode.Tab
  const opened = gate()
  io.execute.mockReturnValueOnce(opened.promise)
  let publishTab!: () => void
  vi.spyOn(vscode.window.tabGroups, 'onDidChangeTabs').mockImplementation((listen) => {
    publishTab = () => listen({ opened: [tab], changed: [], closed: [] })
    return { dispose() {} }
  })
  const track = createNativeDiffFallback({ subscriptions: [] } as unknown as vscode.ExtensionContext)
  const group = { viewColumn: 1, activeTab: undefined as vscode.Tab | undefined, tabs: [] as vscode.Tab[] }
  Object.assign(vscode.window.tabGroups, { all: [group] })
  const side = (role: 'original' | 'modified') => {
    const page = fakePanel()
    const doc = document(role)
    Object.assign(page.panel, { options: { customClasses: role }, viewColumn: 1 })
    expect(track(doc, page.panel as unknown as vscode.WebviewPanel)).toBe(true)
    page.send({ kind: 'view.state' })
    return doc
  }
  const right = side('modified')
  const left = side('original')
  await Promise.resolve()
  expect(io.execute).not.toHaveBeenCalled()
  group.activeTab = tab
  group.tabs.push(tab)
  publishTab()
  publishTab()
  await Promise.resolve()
  expect(io.execute).toHaveBeenCalledExactlyOnceWith('vscode.diff', left.uri, right.uri, tab.label,
    { override: true, preview: true, viewColumn: 1, preserveFocus: true })
  expect(io.closeTab).not.toHaveBeenCalled()
  opened.resolve()
  await vi.waitFor(() => expect(io.closeTab).toHaveBeenCalledExactlyOnceWith(tab, true))
})

describe('编辑器保活的代次边界', () => {
  it('Git 空白对比侧只注册一次，由扩展订阅释放', async () => {
    const subscriptions: vscode.Disposable[] = []
    fixture(false, subscriptions)
    const register = vi.mocked(vscode.workspace.registerTextDocumentContentProvider)
    expect(register).toHaveBeenCalledOnce()
    const [scheme, content] = register.mock.calls[0]
    expect(scheme).toBe('vsidian-git-empty')
    expect(await content.provideTextDocumentContent(vscode.Uri.from({ scheme, path: '/new.md' }),
      {} as vscode.CancellationToken)).toBe('')
    const registration = register.mock.results[0].value
    expect(subscriptions).toContain(registration)
    expect(registration.dispose).not.toHaveBeenCalled()
    for (const item of subscriptions) item.dispose()
    expect(registration.dispose).toHaveBeenCalledOnce()
  })

  function holdHibernateCommitAck(page: ReturnType<typeof fakePanel>, link: ReturnType<typeof connectEditor>) {
    page.show(false)
    const probeId = page.probe()!.probeId
    link.flushToPage()
    link.flushToHost()
    link.flushToPage()
    expect(link.queued).toContainEqual({ kind: 'panel.hibernate.commit.ack', probeId })
    return probeId
  }

  function takeHibernateCommitAck(page: ReturnType<typeof fakePanel>, link: ReturnType<typeof connectEditor>) {
    const probeId = holdHibernateCommitAck(page, link)
    const commitAck = { kind: 'panel.hibernate.commit.ack', probeId } as const
    link.queued.splice(link.queued.findIndex((m) => m.kind === commitAck.kind && m.probeId === probeId), 1)
    return commitAck
  }

  function beginCancelAtCommitAck(page: ReturnType<typeof fakePanel>, link: ReturnType<typeof connectEditor>) {
    const probeId = holdHibernateCommitAck(page, link)
    const setBudget = io.commands.get('onegayi.vsidian._test.setRetentionBudgetOverride')!
    setBudget({ enabled: true, ttlMs: 0 })
    link.flushToHost() // 放宽预算后，最终 ACK 不能换壳，必须取消。
    return { probeId, setBudget }
  }

  function failHibernateCancels(page: ReturnType<typeof fakePanel>, lastDelivery = Promise.resolve(false)) {
    const post = page.panel.webview.postMessage.getMockImplementation()!
    let attempts = 0
    page.panel.webview.postMessage.mockImplementation((message) => {
      if (message.kind !== 'panel.hibernate.cancel') return post(message)
      return ++attempts === 3 ? lastDelivery : Promise.resolve(false)
    })
  }

  function cancelAttempts(page: ReturnType<typeof fakePanel>) {
    return page.panel.webview.postMessage.mock.calls.map(([message]) => message)
      .filter((message) => message.kind === 'panel.hibernate.cancel')
  }

  async function expectRecoveredEdit(link: ReturnType<typeof connectEditor>, doc: vscode.TextDocument) {
    const before = doc.getText()
    link.editor.getView()!.dispatch({ changes: { from: before.length, insert: '!' }, userEvent: 'input.type' })
    expect(link.queued).toContainEqual(expect.objectContaining({ kind: 'edit.request' }))
    link.flushToHost()
    await vi.advanceTimersByTimeAsync(0)
    expect(doc.getText()).toBe(before + '!')
  }

  it('R11-S3：最终 ACK 后取消首次投递失败，重显立即补发，确认后沿原页面继续写回', async () => {
    vi.useFakeTimers()
    const doc = document('source', 'abc')
    io.documents.push(doc)
    const page = fixture()(doc, false)
    const link = connectEditor(page)
    const htmlId = page.pageId()
    try {
      const post = page.panel.webview.postMessage.getMockImplementation()!
      let firstCancel = true
      page.panel.webview.postMessage.mockImplementation((message) => {
        if (message.kind === 'panel.hibernate.cancel' && firstCancel) {
          firstCancel = false
          return Promise.resolve(false)
        }
        return post(message)
      })
      const { probeId, setBudget } = beginCancelAtCommitAck(page, link)
      const cancel = { kind: 'panel.hibernate.cancel', probeId }
      expect(cancelAttempts(page)).toEqual([cancel])
      const view = link.editor.getView()!
      view.dispatch({ changes: { from: 3, insert: '?' } })
      expect(view.state.doc.toString()).toBe('abc')
      await vi.advanceTimersByTimeAsync(0)

      // 旧启动和错探针的回执都不能放行下一轮休眠。
      page.send({ kind: 'panel.hibernate.cancel.ack', probeId: probeId + 1 })
      page.send({ kind: 'panel.hibernate.cancel.ack', probeId, bootId: 'retired' })
      setBudget({ enabled: false })
      expect.soft(page.probe()?.probeId).toBe(probeId)
      page.show(true)
      expect.soft(cancelAttempts(page)).toEqual([cancel, cancel])
      link.flushToPage()
      expect.soft(link.queued).toContainEqual({ kind: 'panel.hibernate.cancel.ack', probeId })
      link.flushToHost()

      view.dispatch({ changes: { from: 3, insert: '!' }, userEvent: 'input.type' })
      expect(link.queued).toContainEqual(expect.objectContaining({ kind: 'edit.request' }))
      link.flushToHost()
      await vi.waitFor(() => expect(doc.getText()).toBe('abc!'))
      link.flushToPage()
      await vi.advanceTimersByTimeAsync(1500)
      expect(page.pageId()).toBe(htmlId)
      expect(cancelAttempts(page)).toEqual([cancel, cancel])
    } finally { link.dispose(); vi.useRealTimers() }
  })

  it('R11-S3：提交前重显自行解冻仍回报 idle，再隐藏可正常休眠', async () => {
    const doc = document('source', 'abc')
    io.documents.push(doc)
    const page = fixture()(doc, false)
    const link = connectEditor(page)
    try {
      page.show(false)
      const first = page.probe()!
      link.flushToPage()
      link.flushToHost() // 宿主已发 commit，页面尚未消费。
      const view = link.editor.getView()!
      view.dispatch({ changes: { from: 3, insert: '!' }, userEvent: 'input.type' })
      expect(link.queued).toContainEqual({ kind: 'panel.input.busy', probeId: first.probeId })
      link.flushToHost()
      page.show(true)
      const visibility = vi.spyOn(window.document, 'visibilityState', 'get').mockReturnValue('visible')
      try { window.document.dispatchEvent(new Event('visibilitychange')) } finally { visibility.mockRestore() }
      link.flushToPage()
      link.flushToHost()
      await vi.waitFor(() => expect(page.sent).toContainEqual(expect.objectContaining({ kind: 'edit.ack', ok: true })))
      link.flushToPage()
      page.show(false)
      await Promise.resolve()
      expect.soft(link.queued).toContainEqual({ kind: 'panel.input.idle', probeId: first.probeId })
      link.flushToHost()
      expect(page.probe()).not.toBe(first)
      link.flushToPage()
      link.flushToHost()
      link.flushToPage()
      link.flushToHost()
      expect(stat(doc)?.state).toBe('hibernated')
      expect(doc.getText()).toBe('abc!')
    } finally { link.dispose() }
  })

  it.each([
    ['visible', 'false'],
    ['hibernated', 'rejected'],
  ] as const)('R12-Spec-1：已确认冻结且取消三次未送达时恢复为 %s（%s）并恢复真实写回', async (expected, failure) => {
    vi.useFakeTimers()
    const doc = document('source', 'abc')
    io.documents.push(doc)
    const page = fixture()(doc, false)
    const state = {}
    let link = connectEditor(page, state)
    try {
      const oldPage = page.pageId()
      const oldBoot = page.bootId()
      const post = page.panel.webview.postMessage.getMockImplementation()!
      page.panel.webview.postMessage.mockImplementation((message) => {
        if (message.kind !== 'panel.hibernate.cancel') return post(message)
        if (failure === 'rejected') return Promise.reject(new Error('webview disconnected'))
        return Promise.resolve(false)
      })
      const { probeId, setBudget } = beginCancelAtCommitAck(page, link)
      if (expected === 'visible') page.show(true)
      if (expected === 'hibernated') setBudget({ enabled: false })
      expect(stat(doc)?.state).toBe(expected === 'visible' ? 'visible' : 'retained')
      const view = link.editor.getView()!
      view.dispatch({ changes: { from: 3, insert: '?' } })
      expect(view.state.doc.toString()).toBe('abc')

      await vi.advanceTimersByTimeAsync(1500)
      expect.soft(cancelAttempts(page)).toEqual(Array.from({ length: 3 }, () => ({ kind: 'panel.hibernate.cancel', probeId })))
      expect.soft(stat(doc)?.state).toBe(expected)
      expect(page.pageId()).not.toBe(oldPage)
      if (expected === 'hibernated') expect(page.pageId()).toBeUndefined()

      link.dispose()
      page.show(true)
      link = connectEditor(page, state)
      const currentId = page.pageId()
      expect(currentId).toBeDefined()
      page.receive({ kind: 'panel.hibernate.cancel.ack', probeId, pageId: oldPage, bootId: oldBoot })
      link.editor.getView()!.dispatch({ changes: { from: 3, insert: '!' }, userEvent: 'input.type' })
      expect(link.queued).toContainEqual(expect.objectContaining({ kind: 'edit.request' }))
      link.flushToHost()
      await vi.waitFor(() => expect(doc.getText()).toBe('abc!'))
      link.flushToPage()
      await vi.advanceTimersByTimeAsync(1500)
      expect(page.pageId()).toBe(currentId)
      expect(cancelAttempts(page)).toHaveLength(3)
    } finally { link.dispose(); vi.useRealTimers() }
  })

  it('R13-Spec-1：末次取消超时仍保留原探针，等迟到的投递失败后立即恢复写回', async () => {
    vi.useFakeTimers()
    const doc = document('source', 'abc')
    io.documents.push(doc)
    const page = fixture()(doc, false)
    const state = {}
    let link = connectEditor(page, state)
    try {
      const oldPage = page.pageId()
      const post = page.panel.webview.postMessage.getMockImplementation()!
      let attempts = 0
      page.panel.webview.postMessage.mockImplementation((message) => {
        if (message.kind !== 'panel.hibernate.cancel') return post(message)
        if (++attempts !== 3) return Promise.resolve(false)
        return new Promise<boolean>((resolve) => setTimeout(() => resolve(false), 250))
      })
      const { probeId, setBudget } = beginCancelAtCommitAck(page, link)
      await vi.advanceTimersByTimeAsync(50) // 即时失败以 25ms 间隔重试，第三次已发出。
      expect(cancelAttempts(page)).toEqual(Array.from({ length: 3 }, () => ({ kind: 'panel.hibernate.cancel', probeId })))

      await vi.advanceTimersByTimeAsync(200)
      setBudget({ enabled: false }) // 若原取消状态被清空，预算会向隐藏页发起新探针。
      expect.soft(page.probe()?.probeId).toBe(probeId)
      page.show(true)
      await vi.advanceTimersByTimeAsync(49)
      expect(page.pageId()).toBe(oldPage)
      await vi.advanceTimersByTimeAsync(1)
      expect(page.pageId()).not.toBe(oldPage)

      link.dispose()
      link = connectEditor(page, state)
      await expectRecoveredEdit(link, doc)
    } finally { link.dispose(); vi.useRealTimers() }
  })

  it.each(['之前', '之后'] as const)('R14-Spec-1：末次超时后，提交 ACK 在投递失败结算%s到达，齐备后恢复写回', async (order) => {
    vi.useFakeTimers()
    const doc = document('source', 'abc')
    io.documents.push(doc)
    const page = fixture()(doc, false)
    const state = {}
    let link = connectEditor(page, state)
    const lastDelivery = gate<boolean>()
    try {
      const oldPage = page.pageId()
      failHibernateCancels(page, lastDelivery.promise)
      const probeId = holdHibernateCommitAck(page, link)
      page.show(true) // commit 已到真页面，但宿主未收到 ACK 就开始取消。
      const view = link.editor.getView()!
      view.dispatch({ changes: { from: 3, insert: '?' } })
      expect(view.state.doc.toString()).toBe('abc')

      await vi.advanceTimersByTimeAsync(250) // 两次 25ms 重试和末次 200ms 超时，投递结果仍在途。
      expect(cancelAttempts(page)).toEqual(Array.from({ length: 3 }, () => ({ kind: 'panel.hibernate.cancel', probeId })))
      expect(page.pageId()).toBe(oldPage)
      const failDelivery = async () => {
        lastDelivery.resolve(false)
        await vi.advanceTimersByTimeAsync(0)
      }
      if (order === '之前') link.flushToHost()
      else await failDelivery()
      expect(page.pageId()).toBe(oldPage)
      await vi.advanceTimersByTimeAsync(30)
      if (order === '之后') link.flushToHost()
      else await failDelivery()
      expect(page.pageId()).not.toBe(oldPage)

      link.dispose()
      link = connectEditor(page, state)
      await expectRecoveredEdit(link, doc)
    } finally { lastDelivery.resolve(false); link.dispose(); vi.useRealTimers() }
  })

  it('R14-Spec-1：三次取消失败且始终无提交 ACK，宽限期满不强制卸载，先同页续试解冻再重新探测', async () => {
    vi.useFakeTimers()
    const doc = document('source', 'abc')
    io.documents.push(doc)
    const page = fixture()(doc, false)
    const link = connectEditor(page)
    try {
      const oldPage = page.pageId()
      const post = page.panel.webview.postMessage.getMockImplementation()!
      let channelReady = false
      page.panel.webview.postMessage.mockImplementation((message) =>
        message.kind === 'panel.hibernate.cancel' && !channelReady ? Promise.resolve(false) : post(message))
      const probeId = holdHibernateCommitAck(page, link)
      page.show(true)
      page.show(false) // 预算仍要求隐藏页休眠；旧探针在等待期内须挡住新探针。

      await vi.advanceTimersByTimeAsync(75) // 三次失败及各自 25ms 重试间隔。
      expect(cancelAttempts(page)).toHaveLength(3)
      expect.soft(page.probe()?.probeId).toBe(probeId)
      await vi.advanceTimersByTimeAsync(199)
      expect.soft(page.probe()?.probeId).toBe(probeId)
      await vi.advanceTimersByTimeAsync(1)
      // 宽限期满仍需休眠时先启动旧 ID 同页续试，不盲发会被冻结页忽略的新探针。
      expect(cancelAttempts(page)).toHaveLength(4)
      expect(page.probe()?.probeId).toBe(probeId)
      link.flushToHost() // 越过宽限的旧回执不能授权换壳。
      expect(stat(doc)?.state).toBe('retained')
      expect(page.pageId()).toBe(oldPage)

      channelReady = true
      await vi.advanceTimersByTimeAsync(25)
      link.flushToPage()
      link.flushToHost() // 收到旧 ID 取消回执解冻后立即重探。
      expect(page.probe()!.probeId).toBeGreaterThan(probeId)
    } finally { link.dispose(); vi.useRealTimers() }
  })

  it.each([
    ['A：超窗提交 ACK 先到', 200, true],
    ['B：超窗后仍无提交 ACK', 200, false],
    ['宽限内：末次取消已失败', 100, false],
  ] as const)('R15-Spec：%s，重显后原页解冻并继续写回', async (_scenario, graceMs, receiveCommitAck) => {
    vi.useFakeTimers()
    const doc = document('source', 'abc')
    io.documents.push(doc)
    const page = fixture()(doc, false)
    const link = connectEditor(page)
    try {
      const oldPage = page.pageId()
      const post = page.panel.webview.postMessage.getMockImplementation()!
      let channelRestored = false
      page.panel.webview.postMessage.mockImplementation((message) =>
        message.kind === 'panel.hibernate.cancel' && !channelRestored ? Promise.resolve(false) : post(message))
      const commitAck = takeHibernateCommitAck(page, link)
      const { probeId } = commitAck
      const cancel = { kind: 'panel.hibernate.cancel', probeId }
      const setBudget = io.commands.get('onegayi.vsidian._test.setRetentionBudgetOverride')!
      page.show(true)
      if (receiveCommitAck) setBudget({ enabled: true, ttlMs: 0 }) // 超窗 ACK 到达时没有新探针。
      page.show(false)

      await vi.advanceTimersByTimeAsync(75) // 三次未送达后进入 200ms 宽限。
      expect(cancelAttempts(page)).toEqual([cancel, cancel, cancel])
      expect(page.probe()?.probeId).toBe(probeId)
      await vi.advanceTimersByTimeAsync(graceMs)
      expect(stat(doc)?.state).toBe('retained')
      expect(page.pageId()).toBe(oldPage)
      expect(page.probe()?.probeId).toBe(probeId)
      if (graceMs === 200 && !receiveCommitAck) expect(cancelAttempts(page)).toHaveLength(4)
      else expect(cancelAttempts(page)).toHaveLength(3)
      const view = link.editor.getView()!
      view.dispatch({ changes: { from: 3, insert: '?' }, userEvent: 'input.type' })
      expect(view.state.doc.toString()).toBe('abc')

      if (receiveCommitAck) {
        page.send(commitAck) // 投递仍失败；旧 ACK 应先发起取消，而不是直接换壳。
        expect.soft(cancelAttempts(page)).toEqual([cancel, cancel, cancel, cancel])
        expect(page.pageId()).toBe(oldPage)
      }
      channelRestored = true
      page.show(true)
      expect(page.pageId()).toBe(oldPage)
      expect.soft(page.sent.filter((m) => m.kind === 'panel.hibernate.cancel')).toContainEqual(cancel)
      link.flushToPage()
      const cancelAck = { kind: 'panel.hibernate.cancel.ack', probeId }
      expect.soft(link.queued).toContainEqual(cancelAck)
      link.flushToHost()
      await expectRecoveredEdit(link, doc)
      link.flushToPage()

      // 旧探针已解冻；迟到或重复的旧回执不能取消或授权卸载下一轮探针。
      if (receiveCommitAck) setBudget({ enabled: false })
      page.show(false)
      const nextProbe = page.probe()!
      expect(nextProbe.probeId).toBeGreaterThan(probeId)
      const attempts = cancelAttempts(page).length
      page.send(commitAck)
      page.send(cancelAck)
      expect(cancelAttempts(page)).toHaveLength(attempts)
      expect(page.pageId()).toBe(oldPage)
      link.flushToPage()
      link.flushToHost()
      link.flushToPage()
      link.flushToHost()
      expect(stat(doc)?.state).toBe('hibernated')
      expect(doc.getText()).toBe('abc!')
    } finally { link.dispose(); vi.useRealTimers() }
  })

  it.each([0, 50])('R16-Spec 窗口 1：第 60ms 重显，通道在重显后 %ims 恢复时原页解冻', async (restoreDelay) => {
    vi.useFakeTimers()
    const doc = document('source', 'abc')
    io.documents.push(doc)
    const page = fixture()(doc, false)
    const link = connectEditor(page)
    try {
      const oldPage = page.pageId()
      const { probeId } = takeHibernateCommitAck(page, link)
      const cancel = { kind: 'panel.hibernate.cancel', probeId }
      const post = page.panel.webview.postMessage.getMockImplementation()!
      let channelRestored = false
      page.panel.webview.postMessage.mockImplementation((message) =>
        message.kind === 'panel.hibernate.cancel' && !channelRestored ? Promise.resolve(false) : post(message))
      page.show(true)
      page.show(false)

      await vi.advanceTimersByTimeAsync(60) // 0、25、50ms 三次已失败，尚未到 75ms。
      expect(cancelAttempts(page)).toEqual([cancel, cancel, cancel])
      const view = link.editor.getView()!
      view.dispatch({ changes: { from: 3, insert: '?' }, userEvent: 'input.type' })
      expect(view.state.doc.toString()).toBe('abc')

      channelRestored = restoreDelay === 0
      page.show(true)
      expect.soft(cancelAttempts(page)).toEqual([cancel, cancel, cancel, cancel])
      if (restoreDelay > 0) {
        await vi.advanceTimersByTimeAsync(restoreDelay)
        channelRestored = true
        // 补发仍失败时，等末次 25ms 和 200ms 宽限推进到旧探针续试。
        await vi.advanceTimersByTimeAsync(25 + 200 - restoreDelay)
        expect.soft(cancelAttempts(page)).toEqual([cancel, cancel, cancel, cancel, cancel])
      }
      link.flushToPage()
      expect(link.queued).toContainEqual({ kind: 'panel.hibernate.cancel.ack', probeId })
      link.flushToHost()
      expect(page.pageId()).toBe(oldPage)
      expect(link.editor.getView()).toBe(view)
      await expectRecoveredEdit(link, doc)
    } finally { link.dispose(); vi.useRealTimers() }
  })

  it.each([
    ['宽限届满后重显', 275, false],
    ['旧提交 ACK 到达后', 600, true],
  ] as const)('R16-Spec 窗口 2：%s，旧探针投递两次失败后按 25ms/50ms 指数退避自动续试并恢复写回',
    async (_scenario, initialWait, lateCommit) => {
      vi.useFakeTimers()
      const doc = document('source', 'abc')
      io.documents.push(doc)
      const page = fixture()(doc, false)
      const link = connectEditor(page)
      try {
        const oldPage = page.pageId()
        const commitAck = takeHibernateCommitAck(page, link)
        const { probeId } = commitAck
        const cancelAck = { kind: 'panel.hibernate.cancel.ack', probeId } as const
        const postedCancels = () => cancelAttempts(page).filter((message) => message.probeId === probeId).length
        const post = page.panel.webview.postMessage.getMockImplementation()!
        let recovering = false
        let failuresLeft = 2
        page.panel.webview.postMessage.mockImplementation((message) => {
          if (message.kind !== 'panel.hibernate.cancel' || message.probeId !== probeId) return post(message)
          if (!recovering) return Promise.resolve(lateCommit)
          return failuresLeft-- > 0 ? Promise.resolve(false) : post(message)
        })
        const setBudget = io.commands.get('onegayi.vsidian._test.setRetentionBudgetOverride')!
        page.show(true)
        setBudget({ enabled: true, ttlMs: 0 }) // 宽限满时不立即要求休眠，由重显或迟到 ACK 启动续试。
        page.show(false)

        await vi.advanceTimersByTimeAsync(initialWait)
        expect(postedCancels()).toBe(3)
        expect(page.probe()?.probeId).toBe(probeId)
        recovering = true
        if (lateCommit) page.send(commitAck)
        else page.show(true)
        expect.soft(postedCancels()).toBe(4)
        await vi.advanceTimersByTimeAsync(25)
        expect.soft(postedCancels()).toBe(5)
        await vi.advanceTimersByTimeAsync(49)
        expect.soft(postedCancels()).toBe(5)
        await vi.advanceTimersByTimeAsync(1)
        expect.soft(postedCancels()).toBe(6)

        link.flushToPage()
        expect(link.queued).toContainEqual(cancelAck)
        link.flushToHost()
        if (lateCommit) page.show(true)
        expect(page.pageId()).toBe(oldPage)
        await expectRecoveredEdit(link, doc)
        link.flushToPage()

        setBudget({ enabled: false })
        page.show(false)
        expect(page.probe()!.probeId).toBeGreaterThan(probeId)
        page.send(commitAck)
        page.send(cancelAck)
        expect(postedCancels()).toBe(6)
        link.flushToPage()
        link.flushToHost()
        link.flushToPage()
        link.flushToHost()
        expect(stat(doc)?.state).toBe('hibernated')
        expect(doc.getText()).toBe('abc!')
      } finally { link.dispose(); vi.useRealTimers() }
    })

  it('R16-Spec：旧探针最多续试八次，重显重置额度，关闭面板清除待续试定时器', async () => {
    vi.useFakeTimers()
    try {
      const page = fixture()(document('source'))
      page.show(false)
      const probe = page.probe()!
      page.ack(probe, true, false)
      failHibernateCancels(page)
      const postedCancels = () => cancelAttempts(page).filter((message) => message.probeId === probe.probeId).length
      page.show(true)

      await vi.advanceTimersByTimeAsync(275)
      expect.soft(postedCancels()).toBe(4) // 宽限到期时已可见，直接开始旧 ID 的续试。
      await vi.runAllTimersAsync()
      expect.soft(postedCancels()).toBe(3 + 8)

      page.show(false)
      page.show(true)
      expect.soft(postedCancels()).toBe(3 + 8 + 1)
      await vi.advanceTimersByTimeAsync(0)
      expect.soft(vi.getTimerCount()).toBe(1)
      page.panel.dispose()
      expect(vi.getTimerCount()).toBe(0)
      await vi.runAllTimersAsync()
      expect(postedCancels()).toBe(3 + 8 + 1)
    } finally { vi.useRealTimers() }
  })

  it('R17-Spec-1：旧取消已投递但无回执，等待 200ms 后自动重发并恢复原页写回', async () => {
    vi.useFakeTimers()
    const doc = document('source', 'abc')
    io.documents.push(doc)
    const page = fixture()(doc, false)
    const link = connectEditor(page)
    try {
      const oldPage = page.pageId()
      const { probeId } = takeHibernateCommitAck(page, link)
      const cancelAck = { kind: 'panel.hibernate.cancel.ack', probeId } as const
      const post = page.panel.webview.postMessage.getMockImplementation()!
      let channel: 'offline' | 'drop' | 'ready' = 'offline'
      page.panel.webview.postMessage.mockImplementation((message) => {
        if (message.kind !== 'panel.hibernate.cancel' || channel === 'ready') return post(message)
        return Promise.resolve(channel === 'drop')
      })
      page.show(true)
      await vi.advanceTimersByTimeAsync(75)
      expect(cancelAttempts(page)).toHaveLength(3)
      channel = 'drop'
      await vi.advanceTimersByTimeAsync(200) // 宽限届满，首条旧取消返回 true，但不进入页面的收件队列。
      expect(cancelAttempts(page)).toHaveLength(4)
      link.flushToPage()
      expect(link.queued).not.toContainEqual(cancelAck)
      const view = link.editor.getView()!
      view.dispatch({ changes: { from: 3, insert: '?' }, userEvent: 'input.type' })
      expect(view.state.doc.toString()).toBe('abc')

      channel = 'ready'
      await vi.advanceTimersByTimeAsync(199)
      expect(cancelAttempts(page)).toHaveLength(4)
      await vi.advanceTimersByTimeAsync(1)
      expect(cancelAttempts(page)).toHaveLength(5)
      expect(cancelAttempts(page).at(-1)).toEqual({ kind: 'panel.hibernate.cancel', probeId })
      link.flushToPage()
      expect(link.queued).toContainEqual(cancelAck)
      link.flushToHost()
      await vi.advanceTimersByTimeAsync(200)
      expect(cancelAttempts(page)).toHaveLength(5)
      expect(page.pageId()).toBe(oldPage)
      expect(link.editor.getView()).toBe(view)
      await expectRecoveredEdit(link, doc)
    } finally { link.dispose(); vi.useRealTimers() }
  })

  it('R17-Spec-2：旧取消曾送达，迟到提交回执与后续投递失败不能换壳或丢输入', async () => {
    vi.useFakeTimers()
    const doc = document('source', 'abc')
    io.documents.push(doc)
    const page = fixture()(doc, false)
    const link = connectEditor(page)
    try {
      const oldPage = page.pageId()
      const commitAck = takeHibernateCommitAck(page, link)
      const { probeId } = commitAck
      const cancelAck = { kind: 'panel.hibernate.cancel.ack', probeId } as const
      const post = page.panel.webview.postMessage.getMockImplementation()!
      let deliverCancel = false
      page.panel.webview.postMessage.mockImplementation((message) =>
        message.kind === 'panel.hibernate.cancel' && !deliverCancel ? Promise.resolve(false) : post(message))
      const setBudget = io.commands.get('onegayi.vsidian._test.setRetentionBudgetOverride')!
      page.show(true)
      setBudget({ enabled: true, ttlMs: 0 }) // 隐藏时不发新探针，迟到 ACK 到来时没有当前握手。
      page.show(false)
      await vi.advanceTimersByTimeAsync(275)
      expect(cancelAttempts(page)).toHaveLength(3)
      expect(page.probe()?.probeId).toBe(probeId)

      deliverCancel = true
      page.show(true)
      deliverCancel = false
      await vi.advanceTimersByTimeAsync(0)
      expect(cancelAttempts(page)).toHaveLength(4)
      link.flushToPage()
      expect(link.queued).toContainEqual(cancelAck)
      const [delayedCancelAck] = link.queued.splice(
        link.queued.findIndex((message) => message.kind === cancelAck.kind && message.probeId === probeId), 1)
      const view = link.editor.getView()!
      view.dispatch({ changes: { from: 3, insert: ' pending' }, userEvent: 'input.type' })
      expect(view.state.doc.toString()).toBe('abc pending')
      expect(link.queued).toContainEqual(expect.objectContaining({ kind: 'edit.request' }))
      expect(doc.getText()).toBe('abc')

      // 再次重显只刷新额度；该轮的投递结果仍在途时收到迟到的提交 ACK。
      page.show(false)
      page.show(true)
      page.send(commitAck)
      expect(cancelAttempts(page)).toHaveLength(6)
      await vi.advanceTimersByTimeAsync(75)
      expect(page.pageId()).toBe(oldPage)
      expect(cancelAttempts(page)).toHaveLength(8) // 迟到 ACK 后立即、25ms、再 50ms；旧轮不得再设定时器。
      expect(link.editor.getView()).toBe(view)

      link.flushToHost()
      await vi.advanceTimersByTimeAsync(0)
      expect(doc.getText()).toBe('abc pending')
      link.flushToPage()
      await expectRecoveredEdit(link, doc)
      expect(doc.getText()).toBe('abc pending!')

      page.send(delayedCancelAck)
      page.send(commitAck) // 清掉旧记录后，重复的提交 ACK 不能重建任何握手。
      await vi.advanceTimersByTimeAsync(200)
      expect(cancelAttempts(page)).toHaveLength(8)
      expect(page.pageId()).toBe(oldPage)
    } finally { link.dispose(); vi.useRealTimers() }
  })

  it('R18-Spec：旧取消已解冻但投递结果仍在途，迟到提交回执不能触发强制换壳', async () => {
    vi.useFakeTimers()
    const doc = document('source', 'abc')
    io.documents.push(doc)
    const page = fixture()(doc, false)
    const link = connectEditor(page)
    const inFlight = gate<boolean>()
    try {
      const oldPage = page.pageId()
      const commitAck = takeHibernateCommitAck(page, link)
      const { probeId } = commitAck
      const cancelAck = { kind: 'panel.hibernate.cancel.ack', probeId } as const
      const post = page.panel.webview.postMessage.getMockImplementation()!
      let cancelSends = 0
      page.panel.webview.postMessage.mockImplementation((message) => {
        if (message.kind !== 'panel.hibernate.cancel') return post(message)
        if (++cancelSends !== 4) return Promise.resolve(false)
        void post(message) // 页面能先消费旧探针的第一次续发，宿主的投递承诺仍未结算。
        return inFlight.promise
      })

      page.show(true) // 宽限到期时已可见，旧探针退出后没有新探针。
      await vi.advanceTimersByTimeAsync(75)
      expect(cancelAttempts(page)).toHaveLength(3)
      await vi.advanceTimersByTimeAsync(200)
      expect(cancelAttempts(page)).toHaveLength(4)
      expect(cancelAttempts(page).at(-1)).toEqual({ kind: 'panel.hibernate.cancel', probeId })

      link.flushToPage()
      expect(link.queued).toContainEqual(cancelAck)
      const view = link.editor.getView()!
      view.dispatch({ changes: { from: 3, insert: ' pending' }, userEvent: 'input.type' })
      expect(view.state.doc.toString()).toBe('abc pending')
      expect(link.queued).toContainEqual(expect.objectContaining({ kind: 'edit.request' }))
      expect(doc.getText()).toBe('abc')

      page.send(commitAck) // cancel.ack 和 edit.request 仍扣在原页，后续取消投递均返回 false。
      await vi.advanceTimersByTimeAsync(75)
      expect.soft(page.pageId()).toBe(oldPage) // 三次失败后也不能重新走强卸握手。
      await vi.advanceTimersByTimeAsync(201)
      expect(page.pageId()).toBe(oldPage)
      expect(link.editor.getView()).toBe(view)

      inFlight.resolve(true)
      await vi.advanceTimersByTimeAsync(0)
      const sendsBeforeAck = cancelSends
      link.flushToHost()
      await vi.advanceTimersByTimeAsync(0)
      expect(doc.getText()).toBe('abc pending')
      link.flushToPage()
      await expectRecoveredEdit(link, doc)
      expect(doc.getText()).toBe('abc pending!')

      await vi.advanceTimersByTimeAsync(201)
      expect(cancelSends).toBe(sendsBeforeAck) // 匹配的取消回执收清旧续发。
      expect(page.pageId()).toBe(oldPage)
      expect(link.editor.getView()).toBe(view)
    } finally { inFlight.resolve(false); link.dispose(); vi.useRealTimers() }
  })

  it.each([
    '保持可见且先收到提交ACK',
    '保持可见且迟到提交ACK在超窗后到达',
    '保持隐藏无新探针后收到迟到提交ACK',
    '保持隐藏无新探针后仅重显',
  ] as const)('R19-Spec-1：%s，取消投递返回true但无回执时仍同页续试解冻', async (scenario) => {
    vi.useFakeTimers()
    const doc = document('source', 'abc')
    io.documents.push(doc)
    const page = fixture()(doc, false)
    const link = connectEditor(page)
    try {
      const oldPage = page.pageId()
      const commitAck = takeHibernateCommitAck(page, link)
      const { probeId } = commitAck
      const cancelAck = { kind: 'panel.hibernate.cancel.ack', probeId } as const
      const post = page.panel.webview.postMessage.getMockImplementation()!
      let channel: 'drop' | 'ready' = 'drop'
      page.panel.webview.postMessage.mockImplementation((message) =>
        message.kind === 'panel.hibernate.cancel' && channel === 'drop' ? Promise.resolve(true) : post(message))
      const setBudget = io.commands.get('onegayi.vsidian._test.setRetentionBudgetOverride')!
      setBudget({ enabled: true, ttlMs: 0 })

      page.show(true)
      if (scenario === '保持可见且先收到提交ACK') page.send(commitAck)
      if (scenario.startsWith('保持隐藏')) page.show(false)

      await vi.advanceTimersByTimeAsync(600)
      expect(page.pageId()).toBe(oldPage)
      expect(link.queued).not.toContainEqual(cancelAck)

      if (scenario.startsWith('保持隐藏')) {
        expect(cancelAttempts(page)).toHaveLength(3)
        channel = 'ready'
        if (scenario === '保持隐藏无新探针后收到迟到提交ACK') page.send(commitAck)
        else page.show(true)
        expect(cancelAttempts(page)).toHaveLength(4)
      } else {
        expect(cancelAttempts(page)).toHaveLength(4)
        channel = 'ready'
        if (scenario === '保持可见且先收到提交ACK') await vi.advanceTimersByTimeAsync(200)
        else page.send(commitAck)
        expect(cancelAttempts(page)).toHaveLength(5)
      }

      link.flushToPage()
      expect(link.queued).toContainEqual(cancelAck)
      link.flushToHost()
      if (scenario === '保持隐藏无新探针后收到迟到提交ACK') page.show(true)
      const sendsAfterAck = cancelAttempts(page).length
      expect(sendsAfterAck).toBe(scenario.startsWith('保持隐藏') ? 4 : 5)
      page.send(commitAck)
      await vi.advanceTimersByTimeAsync(300)
      expect(cancelAttempts(page)).toHaveLength(sendsAfterAck)
      expect(page.pageId()).toBe(oldPage)
      await expectRecoveredEdit(link, doc)
    } finally { link.dispose(); vi.useRealTimers() }
  })

  it('R19-Spec-2：忙碌等待退出取消且无新探针时，迟到提交ACK仍触发同页续试解冻', async () => {
    vi.useFakeTimers()
    const doc = document('source', 'abc')
    io.documents.push(doc)
    const page = fixture()(doc, false)
    const link = connectEditor(page)
    try {
      const oldPage = page.pageId()
      const commitAck = takeHibernateCommitAck(page, link)
      const { probeId } = commitAck
      const cancelAck = { kind: 'panel.hibernate.cancel.ack', probeId } as const
      const post = page.panel.webview.postMessage.getMockImplementation()!
      let channelRestored = false
      page.panel.webview.postMessage.mockImplementation((message) =>
        message.kind === 'panel.hibernate.cancel' && !channelRestored ? Promise.resolve(false) : post(message))

      page.send({ kind: 'panel.input.busy', probeId })
      await vi.runAllTimersAsync()
      expect(cancelAttempts(page)).toHaveLength(3 + 8) // 忙碌退出后先完成有界 8 次自动续试且不换壳。
      expect(vi.getTimerCount()).toBe(0)
      expect(page.pageId()).toBe(oldPage)

      channelRestored = true
      page.send(commitAck)
      expect(cancelAttempts(page)).toHaveLength(3 + 8 + 1)
      link.flushToPage()
      expect(link.queued).toContainEqual(cancelAck)
      link.flushToHost()
      page.show(true)
      await expectRecoveredEdit(link, doc)
    } finally { link.dispose(); vi.useRealTimers() }
  })

  it.each([
    '续试窗内恢复',
    '耗尽后迟到probeACK恢复',
    '耗尽后迟到busy恢复',
    '耗尽后再次重显恢复',
  ] as const)('R20-Spec-1：%s，重显后迟到的 pending 探针仍被同页续试解冻并恢复写回', async (scenario) => {
    vi.useFakeTimers()
    const doc = document('source', 'abc')
    io.documents.push(doc)
    const page = fixture()(doc, false)
    const link = connectEditor(page)
    try {
      const oldPage = page.pageId()
      const post = page.panel.webview.postMessage.getMockImplementation()!
      let channelRestored = false
      page.panel.webview.postMessage.mockImplementation((message) =>
        message.kind === 'panel.hibernate.cancel' && !channelRestored ? Promise.resolve(false) : post(message))

      page.show(false)
      const probe = page.probe()!
      const { probeId } = probe
      const cancelAck = { kind: 'panel.hibernate.cancel.ack', probeId } as const
      // 重显事件先到达宿主，首次取消投递失败。
      page.show(true)
      expect(cancelAttempts(page)).toEqual([{ kind: 'panel.hibernate.cancel', probeId }])

      // 旧 probe 在重显之后才送达网页，建立输入屏障并滞留后续编辑。
      link.flushToPage()
      expect(link.queued).toContainEqual({ kind: 'panel.hibernate.probe.ack', probeId, canHibernate: true })
      const probeAck = link.queued.splice(
        link.queued.findIndex((m) => m.kind === 'panel.hibernate.probe.ack' && m.probeId === probeId), 1)[0]!
      const view = link.editor.getView()!
      view.dispatch({ changes: { from: 3, insert: ' held' }, userEvent: 'input.type' })
      expect(view.state.doc.toString()).toBe('abc held')
      expect(link.queued).toContainEqual({ kind: 'panel.input.busy', probeId })
      const busySignal = link.queued.splice(
        link.queued.findIndex((m) => m.kind === 'panel.input.busy' && m.probeId === probeId), 1)[0]!
      expect(link.queued.some((m) => m.kind === 'edit.request')).toBe(false)
      expect(doc.getText()).toBe('abc')

      if (scenario === '续试窗内恢复') {
        channelRestored = true
        await vi.advanceTimersByTimeAsync(25)
        expect(cancelAttempts(page)).toHaveLength(2)
      } else {
        await vi.runAllTimersAsync()
        expect(cancelAttempts(page)).toHaveLength(8)
        expect(doc.getText()).toBe('abc')
        channelRestored = true
        if (scenario === '耗尽后迟到probeACK恢复') page.send(probeAck)
        else if (scenario === '耗尽后迟到busy恢复') page.send(busySignal)
        else { page.show(false); page.show(true) }
        expect(cancelAttempts(page).filter((m) => m.probeId === probeId)).toHaveLength(9)
      }

      link.flushToPage()
      expect(link.queued).toContainEqual(cancelAck)
      expect(link.queued).toContainEqual(expect.objectContaining({ kind: 'edit.request' }))
      link.flushToHost()
      await vi.advanceTimersByTimeAsync(0)
      expect(doc.getText()).toBe('abc held')
      link.flushToPage()

      const sendsAfterAck = cancelAttempts(page).length
      await vi.advanceTimersByTimeAsync(500)
      expect(cancelAttempts(page)).toHaveLength(sendsAfterAck)
      expect(page.pageId()).toBe(oldPage)
      expect(link.editor.getView()).toBe(view)
      await expectRecoveredEdit(link, doc)
      expect(doc.getText()).toBe('abc held!')
    } finally { link.dispose(); vi.useRealTimers() }
  })

  it.each([
    '同页续试首次投递未结算',
    '主握手末次投递未结算且已有提交ACK',
    '主握手全部投递未结算且无提交ACK',
  ] as const)('R20-Spec-2：%s，不换壳并按有界周期继续同页续试直到解冻', async (scenario) => {
    vi.useFakeTimers()
    const doc = document('source', 'abc')
    io.documents.push(doc)
    const page = fixture()(doc, false)
    const link = connectEditor(page)
    const pendingDeliveries: Array<ReturnType<typeof gate<boolean>>> = []
    try {
      const oldPage = page.pageId()
      const commitAck = takeHibernateCommitAck(page, link)
      const { probeId } = commitAck
      const cancelAck = { kind: 'panel.hibernate.cancel.ack', probeId } as const
      const post = page.panel.webview.postMessage.getMockImplementation()!
      let cancelCount = 0
      let channelReady = false
      page.panel.webview.postMessage.mockImplementation((message) => {
        if (message.kind !== 'panel.hibernate.cancel') return post(message)
        cancelCount++
        if (channelReady) return post(message)
        if (scenario === '同页续试首次投递未结算') {
          if (cancelCount <= 3) return Promise.resolve(true)
        } else if (scenario === '主握手末次投递未结算且已有提交ACK') {
          if (cancelCount <= 2) return Promise.resolve(false)
        }
        const pending = gate<boolean>()
        pendingDeliveries.push(pending)
        return pending.promise
      })

      page.show(true)
      if (scenario === '主握手末次投递未结算且已有提交ACK') page.send(commitAck)

      // 推进至 1600ms 前必须跨过未决 Promise 持续发起同页续试，且绝不换壳。
      await vi.advanceTimersByTimeAsync(1200)
      expect(page.pageId()).toBe(oldPage)
      expect(cancelAttempts(page).length).toBeGreaterThanOrEqual(5)
      expect(link.queued).not.toContainEqual(cancelAck)

      // 通道恢复后下一次定时续试送达原页并解冻。
      channelReady = true
      await vi.advanceTimersByTimeAsync(200)
      link.flushToPage()
      expect(link.queued).toContainEqual(cancelAck)
      link.flushToHost()

      const sendsAfterAck = cancelAttempts(page).length
      for (const pending of pendingDeliveries) pending.resolve(false)
      await vi.advanceTimersByTimeAsync(500)
      expect(cancelAttempts(page)).toHaveLength(sendsAfterAck)
      expect(vi.getTimerCount()).toBe(0)
      expect(page.pageId()).toBe(oldPage)
      await expectRecoveredEdit(link, doc)
    } finally {
      for (const pending of pendingDeliveries) pending.resolve(false)
      link.dispose()
      vi.useRealTimers()
    }
  })

  it.each([
    '立即释放保护',
    '宽限到期后再释放保护',
  ] as const)('R21-Spec-1：%s，宽限齐备被宿主保护挡住后重显补发未决仍转入同页有界续试解冻', async (releaseTiming) => {
    vi.useFakeTimers()
    const doc = document('source', 'abc')
    io.documents.push(doc)
    const page = fixture()(doc, false)
    const link = connectEditor(page)
    const thirdDelivery = gate<boolean>()
    const fourthDelivery = gate<boolean>()
    let releaseProtect: (() => void) | undefined
    try {
      const oldPage = page.pageId()
      setActiveTab(doc)
      const source = provider.getActivePdfExportSource()!
      const post = page.panel.webview.postMessage.getMockImplementation()!
      let cancelCount = 0
      let channelReady = false
      page.panel.webview.postMessage.mockImplementation((message) => {
        if (message.kind !== 'panel.hibernate.cancel') return post(message)
        cancelCount++
        if (channelReady) return post(message)
        if (cancelCount <= 2) return Promise.resolve(false)
        if (cancelCount === 3) return thirdDelivery.promise
        return fourthDelivery.promise
      })

      const { probeId } = beginCancelAtCommitAck(page, link)
      const cancelAck = { kind: 'panel.hibernate.cancel.ack', probeId } as const
      releaseProtect = source.protectPanel!()
      expect(releaseProtect).toBeDefined()

      // 250ms 末次超时进入宽限；251ms 末次结算为 false，宽限被清且因宿主保护挂起恢复。
      await vi.advanceTimersByTimeAsync(250)
      expect(cancelAttempts(page)).toHaveLength(3)
      thirdDelivery.resolve(false)
      await vi.advanceTimersByTimeAsync(1)
      expect(page.pageId()).toBe(oldPage)

      // 保护期间重显补发第 4 次且永不结算；无论立即还是宽限到期后再释放保护，都必须不换壳并按有界周期续试。
      page.show(true)
      expect(cancelAttempts(page)).toHaveLength(4)
      if (releaseTiming === '立即释放保护') {
        releaseProtect!()
        releaseProtect = undefined
      }

      channelReady = true
      await vi.advanceTimersByTimeAsync(200)
      expect(page.pageId()).toBe(oldPage)
      expect(cancelAttempts(page)).toHaveLength(5)
      if (releaseProtect) {
        releaseProtect()
        releaseProtect = undefined
      }
      link.flushToPage()
      expect(link.queued).toContainEqual(cancelAck)
      link.flushToHost()

      fourthDelivery.resolve(false)
      await vi.advanceTimersByTimeAsync(500)
      expect(cancelAttempts(page)).toHaveLength(5)
      expect(vi.getTimerCount()).toBe(0)
      expect(page.pageId()).toBe(oldPage)
      await expectRecoveredEdit(link, doc)
    } finally {
      releaseProtect?.()
      thirdDelivery.resolve(false)
      fourthDelivery.resolve(false)
      link.dispose()
      vi.useRealTimers()
    }
  })

  it('R22-Spec-1：仍需休眠的隐藏页退出取消后自动续试旧ID，收到取消回执后再重探休眠', async () => {
    vi.useFakeTimers()
    const doc = document('source', 'abc')
    io.documents.push(doc)
    const page = fixture()(doc, false)
    const link = connectEditor(page)
    const thirdDelivery = gate<boolean>()
    let releaseProtect: (() => void) | undefined
    try {
      const oldPage = page.pageId()
      setActiveTab(doc)
      const source = provider.getActivePdfExportSource()!
      const post = page.panel.webview.postMessage.getMockImplementation()!
      let cancelCount = 0
      let channelReady = false
      page.panel.webview.postMessage.mockImplementation((message) => {
        if (message.kind !== 'panel.hibernate.cancel') return post(message)
        cancelCount++
        if (channelReady) return post(message)
        if (cancelCount <= 2) return Promise.resolve(false)
        return thirdDelivery.promise
      })

      const { probeId, setBudget } = beginCancelAtCommitAck(page, link)
      const cancelAck = { kind: 'panel.hibernate.cancel.ack', probeId } as const
      releaseProtect = source.protectPanel!()
      setBudget({ enabled: false }) // 保持隐藏且预算仍要求休眠。

      await vi.advanceTimersByTimeAsync(250)
      expect(cancelAttempts(page)).toHaveLength(3)
      // 保护在宽限内释放且通道恢复，但第三次取消投递始终未结算。
      releaseProtect!()
      releaseProtect = undefined
      channelReady = true

      // 宽限到期不凭旧提交回执换壳、也不盲发会被冻结页忽略的新探针，而是自动续试旧 ID。
      await vi.advanceTimersByTimeAsync(200)
      expect(page.pageId()).toBe(oldPage)
      expect(stat(doc)?.state).toBe('retained')
      expect(page.probe()?.probeId).toBe(probeId)
      expect(cancelAttempts(page)).toHaveLength(4)
      expect(cancelAttempts(page).at(-1)).toEqual({ kind: 'panel.hibernate.cancel', probeId })

      // 收到旧 ID 取消回执解冻后立即重探并完成休眠，释放预算。
      link.flushToPage()
      expect(link.queued).toContainEqual(cancelAck)
      link.flushToHost()
      const nextProbe = page.probe()!
      expect(nextProbe.probeId).toBeGreaterThan(probeId)
      link.flushToPage()
      link.flushToHost()
      link.flushToPage()
      link.flushToHost()
      expect(stat(doc)?.state).toBe('hibernated')
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      releaseProtect?.()
      thirdDelivery.resolve(false)
      link.dispose()
      vi.useRealTimers()
    }
  })

  it('R22-Spec-2：隐藏页因 busy 退出取消后自动续试旧ID，解冻出站编辑并最终空闲休眠', async () => {
    vi.useFakeTimers()
    const doc = document('source', 'abc')
    io.documents.push(doc)
    const page = fixture()(doc, false)
    const link = connectEditor(page)
    try {
      const oldPage = page.pageId()
      const post = page.panel.webview.postMessage.getMockImplementation()!
      let channelReady = false
      page.panel.webview.postMessage.mockImplementation((message) =>
        message.kind === 'panel.hibernate.cancel' && !channelReady ? Promise.resolve(false) : post(message))

      page.show(false)
      const probeId = page.probe()!.probeId
      link.flushToPage()
      link.flushToHost() // 宿主发 commit，尚未送达页面。
      const view = link.editor.getView()!
      view.dispatch({ changes: { from: 3, insert: '!' }, userEvent: 'input.type' })
      expect(link.queued).toContainEqual({ kind: 'panel.input.busy', probeId })
      expect(link.queued.some((m) => m.kind === 'edit.request')).toBe(false)
      link.flushToHost() // 进入 cancelling(waitForIdle=true)。
      link.flushToPage() // commit 被 busy 拒绝，页面仍处于 held 屏障内。

      // 保持隐藏：主握手三次失败后退出，通道稍后恢复（不重显、无 commit.ack）。
      await vi.advanceTimersByTimeAsync(75)
      expect(page.pageId()).toBe(oldPage)
      expect(doc.getText()).toBe('abc')
      channelReady = true
      await vi.advanceTimersByTimeAsync(25)
      expect(cancelAttempts(page).length).toBeGreaterThanOrEqual(4)

      link.flushToPage()
      expect(link.queued).toContainEqual({ kind: 'panel.hibernate.cancel.ack', probeId })
      expect(link.queued).toContainEqual(expect.objectContaining({ kind: 'edit.request' }))
      link.flushToHost()
      await vi.advanceTimersByTimeAsync(0)
      expect(doc.getText()).toBe('abc!')
      link.flushToPage() // edit.ack 回页触发 idle。
      await Promise.resolve()
      expect(link.queued).toContainEqual({ kind: 'panel.input.idle', probeId })
      link.flushToHost()

      const nextProbe = page.probe()!
      expect(nextProbe.probeId).toBeGreaterThan(probeId)
      link.flushToPage()
      link.flushToHost()
      link.flushToPage()
      link.flushToHost()
      expect(stat(doc)?.state).toBe('hibernated')
      expect(doc.getText()).toBe('abc!')
    } finally { link.dispose(); vi.useRealTimers() }
  })

  it.each([
    '仍要求休眠',
    '放宽为不限时且未超预算',
  ] as const)('R23-Spec-1：%s，隐藏页 busy 续试耗尽后修改保活配置仍重启旧ID取消并解冻写回', async (nextPolicy) => {
    vi.useFakeTimers()
    const doc = document('source', 'abc')
    io.documents.push(doc)
    const page = fixture()(doc, false)
    const link = connectEditor(page)
    try {
      const oldPage = page.pageId()
      const post = page.panel.webview.postMessage.getMockImplementation()!
      let channelReady = false
      page.panel.webview.postMessage.mockImplementation((message) =>
        message.kind === 'panel.hibernate.cancel' && !channelReady ? Promise.resolve(false) : post(message))

      page.show(false)
      const probeId = page.probe()!.probeId
      link.flushToPage()
      link.flushToHost()
      const view = link.editor.getView()!
      view.dispatch({ changes: { from: 3, insert: '!' }, userEvent: 'input.type' })
      expect(link.queued).toContainEqual({ kind: 'panel.input.busy', probeId })
      link.flushToHost()
      link.flushToPage()

      // 首轮主握手 3 次 + 有界续试 8 次全部失败停表，编辑仍截留在网页。
      await vi.runAllTimersAsync()
      expect(cancelAttempts(page)).toHaveLength(3 + 8)
      expect(vi.getTimerCount()).toBe(0)
      expect(doc.getText()).toBe('abc')
      expect(page.pageId()).toBe(oldPage)

      // 通道恢复后修改保活配置，无论是否要求休眠都必须重启旧 ID 取消而不换壳、不发新探针。
      channelReady = true
      io.commands.get('onegayi.vsidian._test.setRetentionBudgetOverride')!(
        nextPolicy === '仍要求休眠' ? { enabled: false } : { enabled: true, ttlMs: 0 })
      expect(page.pageId()).toBe(oldPage)
      expect(page.probe()?.probeId).toBe(probeId)
      expect(cancelAttempts(page)).toHaveLength(3 + 8 + 1)

      link.flushToPage()
      expect(link.queued).toContainEqual({ kind: 'panel.hibernate.cancel.ack', probeId })
      expect(link.queued).toContainEqual(expect.objectContaining({ kind: 'edit.request' }))
      link.flushToHost()
      await vi.advanceTimersByTimeAsync(0)
      expect(doc.getText()).toBe('abc!')
      link.flushToPage()
      await Promise.resolve()
      expect(link.queued).toContainEqual({ kind: 'panel.input.idle', probeId })
      link.flushToHost()

      if (nextPolicy === '仍要求休眠') {
        const nextProbe = page.probe()!
        expect(nextProbe.probeId).toBeGreaterThan(probeId)
        link.flushToPage()
        link.flushToHost()
        link.flushToPage()
        link.flushToHost()
        expect(stat(doc)?.state).toBe('hibernated')
      } else {
        expect(page.probe()?.probeId).toBe(probeId)
        expect(stat(doc)?.state).toBe('retained')
      }
      expect(doc.getText()).toBe('abc!')
    } finally { link.dispose(); vi.useRealTimers() }
  })

  it('R23-Spec-2：隐藏页第 8 次续试送达但丢回执，匹配 idle 到达后重启旧ID取消并在确认后重探休眠', async () => {
    vi.useFakeTimers()
    const doc = document('source', 'abc')
    io.documents.push(doc)
    const page = fixture()(doc, false)
    const link = connectEditor(page)
    try {
      const oldPage = page.pageId()
      const post = page.panel.webview.postMessage.getMockImplementation()!
      let cancelCount = 0
      page.panel.webview.postMessage.mockImplementation((message) => {
        if (message.kind !== 'panel.hibernate.cancel') return post(message)
        cancelCount++
        if (cancelCount < 3 + 8) return Promise.resolve(false)
        const delivered = post(message)
        if (cancelCount === 3 + 8) {
          // 第 8 次续试实际送达页面解冻并放行编辑，仅丢失这一次 cancel.ack。
          link.flushToPage()
          const ackIdx = link.queued.findIndex((m) => m.kind === 'panel.hibernate.cancel.ack' && m.probeId === message.probeId)
          if (ackIdx !== -1) link.queued.splice(ackIdx, 1)
        }
        return delivered
      })

      page.show(false)
      const probeId = page.probe()!.probeId
      link.flushToPage()
      link.flushToHost()
      const view = link.editor.getView()!
      view.dispatch({ changes: { from: 3, insert: '!' }, userEvent: 'input.type' })
      link.flushToHost()
      link.flushToPage()

      await vi.runAllTimersAsync()
      expect(cancelAttempts(page)).toHaveLength(3 + 8)
      expect(vi.getTimerCount()).toBe(0)
      expect(link.queued).toContainEqual(expect.objectContaining({ kind: 'edit.request' }))

      // 暂存编辑落盘后网页回报同 ID 的 idle；宿主清 busy 并重启旧 ID 取消，收到 cancel.ack 后立即重探休眠。
      link.flushToHost()
      await vi.advanceTimersByTimeAsync(0)
      expect(doc.getText()).toBe('abc!')
      link.flushToPage()
      await Promise.resolve()
      expect(link.queued).toContainEqual({ kind: 'panel.input.idle', probeId })
      link.flushToHost()

      expect(page.pageId()).toBe(oldPage)
      expect(page.probe()?.probeId).toBe(probeId)
      expect(cancelAttempts(page)).toHaveLength(3 + 8 + 1)
      link.flushToPage()
      expect(link.queued).toContainEqual({ kind: 'panel.hibernate.cancel.ack', probeId })
      link.flushToHost()

      const nextProbe = page.probe()!
      expect(nextProbe.probeId).toBeGreaterThan(probeId)
      link.flushToPage()
      link.flushToHost()
      link.flushToPage()
      link.flushToHost()
      expect(stat(doc)?.state).toBe('hibernated')
      expect(doc.getText()).toBe('abc!')
    } finally { link.dispose(); vi.useRealTimers() }
  })

  it.each(['主握手内确认', '同页续试确认'] as const)(
    'R23-Std-1：提交投递失败挂起冷却，%s收到取消回执后无需等冷却到期即刻重探', async (phase) => {
      vi.useFakeTimers()
      const doc = document('source', 'abc')
      io.documents.push(doc)
      const page = fixture()(doc, false)
      const link = connectEditor(page)
      try {
        const post = page.panel.webview.postMessage.getMockImplementation()!
        let failCancels = phase === '同页续试确认'
        page.panel.webview.postMessage.mockImplementation((message) => {
          if (message.kind === 'panel.hibernate.commit') return Promise.resolve(false)
          if (message.kind === 'panel.hibernate.cancel' && failCancels) return Promise.resolve(false)
          return post(message)
        })

        page.show(false)
        const probeId = page.probe()!.probeId
        link.flushToPage()
        link.flushToHost() // 发出 commit 失败 → 触发 failHibernateProbe 挂 1000ms 冷却并进入 cancelling。
        await vi.advanceTimersByTimeAsync(0)
        expect(cancelAttempts(page)).toHaveLength(1)

        if (phase === '同页续试确认') {
          await vi.advanceTimersByTimeAsync(275) // 宽限期满转入 staleFrozenCancels（远早于 1000ms 冷却）。
          expect(cancelAttempts(page)).toHaveLength(4)
          failCancels = false
          await vi.advanceTimersByTimeAsync(25) // 第 5 次在 300ms 送达，仍远早于 1000ms 冷却。
          expect(cancelAttempts(page)).toHaveLength(5)
        }

        // 冷却计时器仍在运行（< 1000ms）；收到匹配 cancel.ack 后立刻清理同 ID 冷却并发新探针。
        link.flushToPage()
        expect(link.queued).toContainEqual({ kind: 'panel.hibernate.cancel.ack', probeId })
        link.flushToHost()
        expect(page.probe()!.probeId).toBeGreaterThan(probeId)
      } finally { link.dispose(); vi.useRealTimers() }
    },
  )

  it('R24-Spec-1：主取消退役后迟到 busy 再耗尽，放宽预算不限时仍立即重启取消并写回编辑', async () => {
    vi.useFakeTimers()
    const doc = document('source', 'abc')
    io.documents.push(doc)
    const page = fixture()(doc, false)
    const link = connectEditor(page)
    try {
      const oldPage = page.pageId()
      const post = page.panel.webview.postMessage.getMockImplementation()!
      let channelReady = false
      page.panel.webview.postMessage.mockImplementation((message) => {
        if (message.kind === 'panel.hibernate.commit') return Promise.resolve(false)
        if (message.kind === 'panel.hibernate.cancel' && !channelReady) return Promise.resolve(false)
        return post(message)
      })

      page.show(false)
      const probeId = page.probe()!.probeId
      link.flushToPage()
      link.flushToHost() // commit 投递失败 → 进入 cancelling；网页仍停在 probe 的 held 屏障内。
      await vi.runAllTimersAsync() // 主握手 3 次 + 同页有界续试 8 次全部失败停表。
      expect(cancelAttempts(page)).toHaveLength(3 + 8)
      expect(vi.getTimerCount()).toBe(0)

      // 主握手退役后才产生并送达迟到的 busy；本轮 8 次续试再次全部失败停表。
      const view = link.editor.getView()!
      view.dispatch({ changes: { from: 3, insert: '!' }, userEvent: 'input.type' })
      expect(link.queued).toContainEqual({ kind: 'panel.input.busy', probeId })
      link.flushToHost()
      await vi.runAllTimersAsync()
      expect(cancelAttempts(page)).toHaveLength(3 + 8 + 8)
      expect(vi.getTimerCount()).toBe(0)
      expect(doc.getText()).toBe('abc')

      // 通道恢复后放宽为不限时且未超预算（预算器不调 canHibernate），仍须立刻重启旧取消并写回编辑。
      channelReady = true
      io.commands.get('onegayi.vsidian._test.setRetentionBudgetOverride')!({ enabled: true, ttlMs: 0 })
      expect(cancelAttempts(page)).toHaveLength(3 + 8 + 8 + 1)
      link.flushToPage()
      expect(link.queued).toContainEqual({ kind: 'panel.hibernate.cancel.ack', probeId })
      expect(link.queued).toContainEqual(expect.objectContaining({ kind: 'edit.request' }))
      link.flushToHost()
      await vi.advanceTimersByTimeAsync(0)
      expect(doc.getText()).toBe('abc!')
      expect(page.pageId()).toBe(oldPage)
      expect(stat(doc)?.state).toBe('retained')
    } finally { link.dispose(); vi.useRealTimers() }
  })

  it('R24-Spec-2：probe.ack 丢失后由 pending 建 busy 记录，第 8 次送达丢回执，匹配 idle 须等取消回执后再重探', async () => {
    vi.useFakeTimers()
    const doc = document('source', 'abc')
    io.documents.push(doc)
    const page = fixture()(doc, false)
    const link = connectEditor(page)
    try {
      const oldPage = page.pageId()
      const post = page.panel.webview.postMessage.getMockImplementation()!
      let cancelCount = 0
      page.panel.webview.postMessage.mockImplementation((message) => {
        if (message.kind !== 'panel.hibernate.cancel') return post(message)
        cancelCount++
        if (cancelCount < 8) return Promise.resolve(false)
        const delivered = post(message)
        if (cancelCount === 8) {
          // 第 8 次取消送达网页解冻放行编辑，仅丢失这一次 cancel.ack。
          link.flushToPage()
          const ackIdx = link.queued.findIndex((m) => m.kind === 'panel.hibernate.cancel.ack' && m.probeId === message.probeId)
          if (ackIdx !== -1) link.queued.splice(ackIdx, 1)
        }
        return delivered
      })

      page.show(false)
      const probeId = page.probe()!.probeId
      link.flushToPage()
      // 丢弃首个 probe.ack，让宿主保持在 pending 态。
      const probeAckIdx = link.queued.findIndex((m) => m.kind === 'panel.hibernate.probe.ack' && m.probeId === probeId)
      expect(probeAckIdx).toBeGreaterThanOrEqual(0)
      link.queued.splice(probeAckIdx, 1)

      const view = link.editor.getView()!
      view.dispatch({ changes: { from: 3, insert: '!' }, userEvent: 'input.type' })
      expect(link.queued).toContainEqual({ kind: 'panel.input.busy', probeId })
      link.flushToHost() // 从 pending 建立 frozen: false 续试记录并进入 busy。

      await vi.runAllTimersAsync()
      expect(cancelAttempts(page)).toHaveLength(8)
      expect(vi.getTimerCount()).toBe(0)
      expect(link.queued).toContainEqual(expect.objectContaining({ kind: 'edit.request' }))

      // 暂存编辑落盘后网页回报同 ID idle；必须先重启旧取消并等待匹配 cancel.ack，不得抢跑发新探针。
      link.flushToHost()
      await vi.advanceTimersByTimeAsync(0)
      expect(doc.getText()).toBe('abc!')
      link.flushToPage()
      await Promise.resolve()
      expect(link.queued).toContainEqual({ kind: 'panel.input.idle', probeId })
      link.flushToHost()

      expect(page.pageId()).toBe(oldPage)
      expect(cancelAttempts(page)).toHaveLength(9)
      expect(page.probe()?.probeId).toBe(probeId) // 未收到匹配 cancel.ack 前不发新探针。

      link.flushToPage()
      expect(link.queued).toContainEqual({ kind: 'panel.hibernate.cancel.ack', probeId })
      link.flushToHost()

      const nextProbe = page.probe()!
      expect(nextProbe.probeId).toBeGreaterThan(probeId)
      link.flushToPage()
      link.flushToHost()
      link.flushToPage()
      link.flushToHost()
      expect(stat(doc)?.state).toBe('hibernated')
      expect(doc.getText()).toBe('abc!')
    } finally { link.dispose(); vi.useRealTimers() }
  })

  it('R24-Spec-3：隐藏页连续多轮探针超时且无回执时安全退役旧 pending 记录，重显不集中轰炸历史 ID', async () => {
    vi.useFakeTimers()
    const doc = document('source', 'abc')
    const page = fixture()(doc)
    try {
      page.show(false)
      // 模拟无业务回执但 postMessage 返回 true：连续推进 4 轮（5s 超时 + 1s/2s/4s/8s 冷却）。
      await vi.advanceTimersByTimeAsync(5000 + 1000 + 5000 + 2000 + 5000 + 4000 + 5000 + 2000)
      const latestProbeId = page.probe()!.probeId
      expect(latestProbeId).toBeGreaterThanOrEqual(4)

      const beforeReveal = cancelAttempts(page).length
      page.show(true)
      const revealCancels = cancelAttempts(page).slice(beforeReveal)
      expect(revealCancels).toEqual([{ kind: 'panel.hibernate.cancel', probeId: latestProbeId }])
    } finally { vi.useRealTimers() }
  })

  it('R21-Spec-2：pending 作废后原探针迟到返回 false，自动清理旧续试记录不反复空发', async () => {
    vi.useFakeTimers()
    const doc = document('source', 'abc')
    const page = fixture()(doc)
    const pendingProbes: Array<ReturnType<typeof gate<boolean>>> = []
    try {
      const post = page.panel.webview.postMessage.getMockImplementation()!
      const cancelCounts = new Map<number, number>()
      page.panel.webview.postMessage.mockImplementation((message) => {
        if (message.kind === 'panel.hibernate.probe') {
          const pending = gate<boolean>()
          pendingProbes.push(pending)
          return pending.promise
        }
        if (message.kind === 'panel.hibernate.cancel') {
          cancelCounts.set(message.probeId, (cancelCounts.get(message.probeId) ?? 0) + 1)
          return Promise.resolve(false)
        }
        return post(message)
      })

      for (let round = 0; round < 3; round++) {
        page.show(false)
        page.show(true)
        pendingProbes[round]!.resolve(false)
        await vi.advanceTimersByTimeAsync(4000)
        expect(vi.getTimerCount()).toBe(0)
      }
      // 每轮只在探针未结算前同步发出一次试探性取消，确认未送达后立刻清理，不再重试或跨轮重启。
      expect([...cancelCounts.values()]).toEqual([1, 1, 1])
    } finally {
      for (const pending of pendingProbes) pending.resolve(false)
      vi.useRealTimers()
    }
  })

  it.each(['目标空闲', '可见时解绑'] as const)('R14-Spec 建议：引用写回在途保护冻结页，直到%s才恢复', async (releaseBy) => {
    vi.useFakeTimers()
    const source = document('source', '# Source\n\n![[target]]\n')
    const target = document('target', 'Target text\n')
    io.documents.push(source, target)
    io.openDocument.mockResolvedValue(target)
    const page = fixture()(source, false)
    const state = {}
    let link = connectEditor(page, state)
    const writeStarted = gate(), releaseWrite = gate()
    try {
      await mountLiveRef(link, page, source.getText(), target)
      const init = page.sent.find((message): message is Extract<HostToWebview, { kind: 'refEdit.push' }> =>
        message.kind === 'refEdit.push' && message.message.kind === 'init')
      if (init?.message.kind !== 'init') throw new Error('缺少引用会话 init')
      const ref = { panelSessionId: page.sent.find((m) => m.kind === 'init')!.sessionId,
        panelDocUri: source.uri.toString(), portId: init.portId, fsPath: init.fsPath }
      const oldPage = page.pageId()
      failHibernateCancels(page)
      const { setBudget } = beginCancelAtCommitAck(page, link)
      const apply = vscode.workspace.applyEdit
      vi.spyOn(vscode.workspace, 'applyEdit').mockImplementationOnce(async (edit) => {
        writeStarted.resolve()
        await releaseWrite.promise
        return apply(edit)
      })
      // 已出站的引用写回晚于冻结回执到达宿主；用真实端口入队并挂起 WorkspaceEdit。
      page.send({ kind: 'refEdit.message', ...ref, message: { kind: 'edit.request',
        sessionId: init.message.sessionId, docUri: target.uri.toString(), seq: 1, baseVersion: target.version,
        changes: [{ offset: 0, length: 0, text: '!' }] } })
      await writeStarted.promise
      setBudget({ enabled: false })
      if (releaseBy === '可见时解绑') page.show(true)

      await vi.advanceTimersByTimeAsync(75)
      expect(cancelAttempts(page)).toHaveLength(3)
      expect(page.pageId()).toBe(oldPage)
      expect(target.getText()).toBe('Target text\n')
      if (releaseBy === '目标空闲') {
        releaseWrite.resolve()
        await vi.advanceTimersByTimeAsync(0)
        expect(page.sent).toContainEqual(expect.objectContaining({ kind: 'refEdit.push', portId: init.portId,
          message: expect.objectContaining({ kind: 'edit.ack', seq: 1, ok: true }) }))
        expect(stat(source)?.state).toBe('hibernated')
      } else {
        page.send({ kind: 'refEdit.unbind', ...ref })
        await vi.advanceTimersByTimeAsync(0)
        expect(page.pageId()).not.toBe(oldPage)
        expect(target.getText()).toBe('Target text\n') // 不依赖目标写回先完成。
        releaseWrite.resolve()
        await vi.advanceTimersByTimeAsync(0)
      }
      expect(target.getText()).toBe('!Target text\n')
      link.dispose()
      page.show(true)
      link = connectEditor(page, state)
      await expectRecoveredEdit(link, source)
    } finally { releaseWrite.resolve(); link.dispose(); vi.useRealTimers() }
  })

  it('R13-Spec-2：取消三次失败时先交付在途 PDF 样式，保护释放后立即换壳并可写回', async () => {
    vi.useFakeTimers()
    const doc = document('source', 'abc')
    io.documents.push(doc)
    const page = fixture()(doc, false)
    const state = {}
    let link = connectEditor(page, state)
    try {
      const pageId = page.pageId()
      const bootId = page.bootId()
      setActiveTab(doc)
      const source = provider.getActivePdfExportSource()!
      const post = page.panel.webview.postMessage.getMockImplementation()!
      page.panel.webview.postMessage.mockImplementation((message) =>
        message.kind === 'panel.hibernate.cancel' ? Promise.resolve(false) : post(message))
      const { setBudget } = beginCancelAtCommitAck(page, link)

      const onSnapshot = vi.fn()
      void source.requestStyleSnapshot!().then(onSnapshot)
      const request = page.sent.find((m) => m.kind === 'pdfExport.styleSnapshot.request')
      expect(request).toBeDefined()
      const vars = { '--vsidian-heading-color-1': '#123456' }
      const reading = { fontFamily: 'serif', fontSize: '16px', lineHeight: '1.5' }
      setTimeout(() => page.receive({ kind: 'pdfExport.styleSnapshot.report', requestId: request!.requestId,
        pageId, bootId, dark: true, vars, ...reading }), 100)
      setBudget({ enabled: false })

      await vi.advanceTimersByTimeAsync(75)
      expect(cancelAttempts(page)).toHaveLength(3)
      expect.soft(page.pageId()).toBe(pageId)
      expect.soft(stat(doc)?.state).toBe('retained')
      expect.soft(onSnapshot).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(25)
      expect(onSnapshot).toHaveBeenCalledExactlyOnceWith({ dark: true, vars, reading })
      expect(stat(doc)?.state).toBe('hibernated')
      expect(page.pageId()).toBeUndefined()

      link.dispose()
      page.show(true)
      link = connectEditor(page, state)
      await expectRecoveredEdit(link, doc)
    } finally { link.dispose(); vi.useRealTimers() }
  })

  it.each(['已返回', '未结算'] as const)('R12-Spec-1：取消实际送达但丢失回执，投递结果%s也不丢新输入', async (delivery) => {
    vi.useFakeTimers()
    const doc = document('source', 'abc')
    io.documents.push(doc)
    const page = fixture()(doc, false)
    const link = connectEditor(page)
    const unsettled = gate<boolean>()
    try {
      const oldPage = page.pageId()
      const post = page.panel.webview.postMessage.getMockImplementation()!
      const lostAcks: WebviewToHost[] = []
      page.panel.webview.postMessage.mockImplementation((message) => {
        const delivered = post(message)
        if (message.kind !== 'panel.hibernate.cancel') return delivered
        link.flushToPage() // 真页面消费 cancel，只丢它回传的 cancel.ack。
        const index = link.queued.findIndex((m) => m.kind === 'panel.hibernate.cancel.ack' && m.probeId === message.probeId)
        if (index !== -1) lostAcks.push(...link.queued.splice(index, 1))
        return delivery === '已返回' ? delivered : unsettled.promise
      })
      const { probeId, setBudget } = beginCancelAtCommitAck(page, link)
      setBudget({ enabled: false }) // 旧 approved 若被复用，此时预算会换壳。
      const view = link.editor.getView()!
      view.dispatch({ changes: { from: 3, insert: '!' }, userEvent: 'input.type' })
      expect(view.state.doc.toString()).toBe('abc!')
      expect(link.queued).toContainEqual(expect.objectContaining({ kind: 'edit.request' }))
      expect(doc.getText()).toBe('abc') // 新输入仍在页面侧桥上。

      await vi.runAllTimersAsync()
      expect(cancelAttempts(page)).toHaveLength(3 + 8)
      expect(lostAcks).toEqual(Array.from({ length: 3 + 8 }, () => ({ kind: 'panel.hibernate.cancel.ack', probeId })))
      expect(vi.getTimerCount()).toBe(0)
      expect(page.pageId()).toBe(oldPage)
      expect(stat(doc)?.state).toBe('retained')
      page.show(true)
      link.flushToHost()
      await vi.waitFor(() => expect(doc.getText()).toBe('abc!'))
    } finally { unsettled.resolve(true); link.dispose(); vi.useRealTimers() }
  })

  it('R12-Spec-1：提交前收到 busy 且取消全未送达，重显沿原页面写回暂存输入', async () => {
    vi.useFakeTimers()
    const doc = document('source', 'abc')
    io.documents.push(doc)
    const page = fixture()(doc, false)
    const link = connectEditor(page)
    try {
      const oldPage = page.pageId()
      const post = page.panel.webview.postMessage.getMockImplementation()!
      page.panel.webview.postMessage.mockImplementation((message) =>
        message.kind === 'panel.hibernate.cancel' ? Promise.resolve(false) : post(message))
      page.show(false)
      const probeId = page.probe()!.probeId
      link.flushToPage()
      link.flushToHost() // 宿主已发 commit，页面尚未消费。
      const view = link.editor.getView()!
      view.dispatch({ changes: { from: 3, insert: '!' }, userEvent: 'input.type' })
      expect(link.queued).toContainEqual({ kind: 'panel.input.busy', probeId })
      link.flushToHost()
      link.flushToPage()
      expect(link.queued).not.toContainEqual({ kind: 'panel.hibernate.commit.ack', probeId })

      await vi.runAllTimersAsync()
      expect(cancelAttempts(page)).toEqual(Array.from({ length: 3 + 8 }, () => ({ kind: 'panel.hibernate.cancel', probeId })))
      expect(vi.getTimerCount()).toBe(0)
      expect(page.pageId()).toBe(oldPage)
      expect(stat(doc)?.state).toBe('retained')
      expect(view.state.doc.toString()).toBe('abc!')
      expect(link.queued.some((m) => m.kind === 'edit.request')).toBe(false)
      expect(doc.getText()).toBe('abc')

      page.show(true)
      const visibility = vi.spyOn(window.document, 'visibilityState', 'get').mockReturnValue('visible')
      try { window.document.dispatchEvent(new Event('visibilitychange')) } finally { visibility.mockRestore() }
      expect(link.queued).toContainEqual(expect.objectContaining({ kind: 'edit.request' }))
      link.flushToHost()
      await vi.waitFor(() => expect(doc.getText()).toBe('abc!'))
      expect(page.pageId()).toBe(oldPage)
    } finally { link.dispose(); vi.useRealTimers() }
  })

  it.each(['reload', 'close', 'dispose'] as const)('R11-S3：%s 退役旧启动时同步清除挂起的取消定时器', async (action) => {
    vi.useFakeTimers()
    try {
      const doc = document('source')
      const page = fixture()(doc)
      page.show(false)
      const probe = page.probe()!
      page.ack(probe, true, false)
      io.commands.get('onegayi.vsidian._test.setRetentionBudgetOverride')!({ enabled: true, ttlMs: 0 })
      const before = vi.getTimerCount()
      page.send({ kind: 'panel.hibernate.commit.ack', probeId: probe.probeId })
      expect.soft(vi.getTimerCount()).toBe(before) // 提交定时器已由取消定时器接替。
      if (action === 'reload') page.ready()
      else if (action === 'close') page.panel.dispose()
      else await provider.dispose()
      expect(vi.getTimerCount()).toBe(before - 1)
      await vi.advanceTimersByTimeAsync(1500)
      expect(cancelAttempts(page)).toHaveLength(1)
    } finally { vi.useRealTimers() }
  })

  it.each(['换壳', '取消', '重新初始化'] as const)('R3-1：最终 ACK 在桥上时，主正文和引用 Live 都拒绝同步事务，随后%s', async (afterAck) => {
    const aText = '# Source\n\n![[target]]\n\nTail\n'
    const a = document('source', aText)
    const b = document('target', 'Target text\n')
    io.documents.push(a, b)
    io.openDocument.mockResolvedValue(b)
    const page = fixture()(a, false)
    const link = connectEditor(page)
    try {
      const main = link.editor.getView()!
      const nested = await mountLiveRef(link, page, aText, b)
      page.show(false)
      const probe = page.probe()!
      link.flushToPage()
      link.flushToHost()
      link.flushToPage()
      expect(link.queued.at(-1)).toEqual({ kind: 'panel.hibernate.commit.ack', probeId: probe.probeId })
      const queued = [...link.queued]

      main.dispatch({ changes: { from: 0, insert: '!' } })
      nested.dispatch({ changes: { from: 0, insert: '!' } })
      expect(main.state.doc.toString()).toBe(aText)
      expect(nested.state.doc.toString()).toBe(b.getText())
      expect(main.state.update({ changes: { from: 0, insert: '!' } }).docChanged).toBe(false)
      main.dispatch(main.state.update({ changes: { from: 0, insert: '?' }, filter: false }))
      const source = main.state.doc.line(3)
      main.dispatch({ changes: { from: source.from, to: source.to + 1 } })
      const live = link.editor['live']!
      live.requestHistory('undo')
      link.editor['requestClipboardPaste']({ view: main })
      expect(live.pasteImageFromTest({ mime: 'image/png', dataBase64: 'AAAA' })).toBe(false)
      await expect(live.applyAddonEdit({
        request: { revision: live.addonDocRevision(), changes: [{ offset: 0, length: 0, text: '?' }] },
        origins: [],
      })).resolves.toEqual({ ok: false, reason: 'read-only' })
      expect(main.state.doc.toString()).toBe(aText)
      expect(nested.state.doc.toString()).toBe(b.getText())
      expect(link.queued).toEqual(queued)
      expect(link.editor.hasPendingLocalInput()).toBe(false)
      expect(link.editor['embedCards']!.hasHibernateInput()).toBe(false)

      if (afterAck === '换壳') {
        link.flushToHost()
        expect(stat(a)?.state).toBe('hibernated')
        expect(a.getText()).toBe(aText)
        expect(b.getText()).toBe('Target text\n')
        return
      }
      let latestA = aText
      if (afterAck === '取消') {
        window.document.dispatchEvent(new Event('visibilitychange'))
        main.dispatch({ changes: { from: 0, insert: '?' } })
        expect(link.queued).toEqual(queued) // 单靠 DOM 重显不抢跑宿主取消。
        applyDocChange(a, { rangeOffset: aText.length, rangeLength: 0, text: 'Other split\n' })
        latestA += 'Other split\n'
        link.flushToPage()
        expect(main.state.doc.toString()).toBe(aText)
        page.show(true)
        link.flushToPage() // 真宿主发出的匹配 cancel
        expect(main.state.doc.toString()).toBe(latestA)
      } else {
        link.editor.handleHostMessage(page.sent.find((m) => m.kind === 'init')!)
        page.show(true)
      }
      main.dispatch({ changes: { from: 0, insert: 'A ' } })
      nested.dispatch({ changes: { from: 0, insert: 'B ' } })
      link.flushToHost()
      await vi.waitFor(() => {
        expect(a.getText()).toBe('A ' + latestA)
        expect(b.getText()).toBe('B Target text\n')
      })
    } finally { link.dispose() }
  })

  it('R3-2：保存后删除活跃引用，B.save 与 A 重放确认分别挡住休眠', async () => {
    const aText = '# Source\n\n![[target]]\n\nTail\n'
    const a = document('source', aText)
    const b = document('target', 'Target text\n')
    b.isDirty = true
    io.documents.push(a, b)
    io.openDocument.mockResolvedValue(b)
    const save = gate<boolean>()
    vi.mocked(b.save).mockImplementation(async () => {
      const ok = await save.promise
      b.isDirty = !ok
      return ok
    })
    const page = fixture()(a, false)
    const link = connectEditor(page)
    try {
      const main = link.editor.getView()!
      await mountLiveRef(link, page, aText, b)
      const line = main.state.doc.line(3)
      main.dispatch({ changes: { from: line.from, to: line.to + 1 } })
      expect(main.state.doc.toString()).toBe(aText)
      link.flushToHost()
      expect(page.sent).toContainEqual(expect.objectContaining({ kind: 'refEdit.close.state', dirty: true }))
      link.flushToPage()
      window.document.querySelector<HTMLButtonElement>('.vsidian-ref-close-save')!.click()
      link.flushToHost()
      expect(b.save).toHaveBeenCalledOnce()

      page.show(false)
      const duringSave = page.probe()
      link.flushToPage()
      link.flushToHost()
      link.flushToPage()
      link.flushToHost()
      expect(stat(a)?.state).toBe('retained')
      expect(duringSave).toBeUndefined() // 宿主不应在 B.save 未完成时向 A 发探针

      save.resolve(true)
      await vi.waitFor(() => expect(page.probe()).toBeDefined())
      const probe = page.probe()!
      link.flushToPage()
      expect(main.state.doc.toString()).toBe('# Source\n\n\nTail\n')
      expect(link.queued).toContainEqual({ kind: 'panel.hibernate.probe.ack', probeId: probe.probeId, canHibernate: false })
      expect(stat(a)?.state).toBe('retained')
      link.flushToHost()
      await vi.waitFor(() => expect(page.sent).toContainEqual(expect.objectContaining({ kind: 'edit.ack', ok: true })))
      expect(a.getText()).toBe(main.state.doc.toString())
      await vi.waitFor(() => expect(page.probe()?.probeId).not.toBe(probe.probeId))
      link.flushToPage()
      expect(link.queued).toContainEqual({ kind: 'panel.hibernate.probe.ack',
        probeId: page.probe()!.probeId, canHibernate: true })
      link.flushToHost()
      link.flushToPage()
      link.flushToHost()
      expect(stat(a)?.state).toBe('hibernated')
    } finally { save.resolve(false); link.dispose() }
  })

  it.each(['取消', '保存失败'] as const)('R3-2：删除等关闭结果时网页拒绝探针，%s后回报 idle 且保留源文', async (result) => {
    const aText = '# Source\n\n![[target]]\n\nTail\n'
    const a = document('source', aText)
    const b = document('target', 'Target text\n')
    b.isDirty = true
    io.documents.push(a, b)
    io.openDocument.mockResolvedValue(b)
    const page = fixture()(a, false)
    const link = connectEditor(page)
    try {
      const main = link.editor.getView()!
      await mountLiveRef(link, page, aText, b)
      const line = main.state.doc.line(3)
      main.dispatch({ changes: { from: line.from, to: line.to + 1 } })
      link.flushToHost()
      link.flushToPage()
      window.document.querySelector<HTMLButtonElement>('.vsidian-ref-close-save')!.click()
      const execute = link.queued.find((m) => m.kind === 'refEdit.close.execute')!
      expect(execute).toBeDefined()
      // 执行请求尚未抵宿主：这一轮探针只能由页面自己保护。
      link.editor.handleHostMessage({ kind: 'panel.hibernate.probe', probeId: 1 })
      expect(link.queued.at(-1)).toEqual({ kind: 'panel.hibernate.probe.ack', probeId: 1, canHibernate: false })
      if (result === '取消') {
        window.document.querySelector<HTMLButtonElement>('.vsidian-ref-close-cancel')!.click()
      } else {
        link.editor.handleHostMessage({ kind: 'refEdit.close.result', reqId: execute.reqId,
          fsPath: execute.fsPath, outcome: 'save-failed' })
      }
      await vi.waitFor(() => expect(link.queued.at(-1)).toEqual({ kind: 'panel.input.idle', probeId: 1 }))
      expect(main.state.doc.toString()).toBe(aText)
      expect(link.queued.some((m) => m.kind === 'edit.request')).toBe(false)
      if (result === '保存失败') {
        window.document.querySelector<HTMLButtonElement>('.vsidian-ref-close-save')!.click()
        expect(link.queued.filter((m) => m.kind === 'refEdit.close.execute')).toHaveLength(2)
      }
    } finally { link.dispose() }
  })

  it('空闲 ACK 后到达 busy、edit.request：旧提交失效，保留并确认编辑', async () => {
    const doc = document('source', 'abc')
    io.documents.push(doc)
    const page = fixture()(doc)
    page.show(false)
    const first = page.probe()!
    page.ack(first, true, false)
    page.send({ kind: 'panel.input.busy', probeId: first.probeId })
    page.send({ kind: 'edit.request', sessionId: page.sessionId, docUri: doc.uri.toString(), seq: 1,
      baseVersion: 1, changes: [{ offset: 3, length: 0, text: '!' }] })
    page.send({ kind: 'panel.hibernate.commit.ack', probeId: first.probeId })
    expect(stat(doc)?.state).toBe('retained')
    expect(page.sent).toContainEqual({ kind: 'panel.hibernate.cancel', probeId: first.probeId })
    await vi.waitFor(() => expect(page.sent).toContainEqual(expect.objectContaining({ kind: 'edit.ack', seq: 1, ok: true })))
    expect(doc.getText()).toBe('abc!')
    page.send({ kind: 'panel.input.idle', probeId: first.probeId })
    expect.soft(page.probe()).toBe(first) // idle 可能先到，仍要等取消确认。
    page.send({ kind: 'panel.hibernate.cancel.ack', probeId: first.probeId })
    expect(page.probe()?.probeId).not.toBe(first.probeId)
    page.ack()
    expect(stat(doc)?.state).toBe('hibernated')
  })

  it.each(['工作区', '单文件'])('旧探针开始后收到 image.paste，%s写盘在途和旧 ACK 抢先也不换壳', async (mode) => {
    const doc = document('source', 'abc')
    io.documents.push(doc)
    io.stat.mockRejectedValue(new Error('ENOENT'))
    if (mode === '单文件') vi.spyOn(vscode.workspace, 'getWorkspaceFolder').mockReturnValue(undefined)
    const write = mode === '工作区' ? io.createFile : io.writeFile
    const pending = gate()
    write.mockReturnValueOnce(pending.promise)
    const page = fixture()(doc)
    page.show(false)
    const first = page.probe()!
    page.send({ kind: 'image.paste', sessionId: page.sessionId, docUri: doc.uri.toString(), reqId: 1,
      mime: 'image/png', dataBase64: 'AAAA', fileNameHint: 'test.png' })
    page.ack(first)
    try {
      await vi.waitFor(() => expect(write).toHaveBeenCalledOnce())
      expect(mode === '工作区' ? io.writeFile : io.createFile).not.toHaveBeenCalled()
      expect(page.sent.some(message => message.kind === 'image.paste.result')).toBe(false)
      expect(stat(doc)?.state).toBe('retained')
      expect(page.probe()).toBe(first)
      expect(page.sent).toContainEqual({ kind: 'panel.hibernate.cancel', probeId: first.probeId })
    } finally { pending.resolve() }
    const result = await vi.waitFor(() => {
      const reply = page.sent.find((message) => message.kind === 'image.paste.result')
      expect(reply?.ok).toBe(true)
      return reply!
    })
    if (!result.ok) throw new Error('缺少图片引用')
    expect(io.error).not.toHaveBeenCalled()
    const second = page.probe()!
    expect(second.probeId).not.toBe(first.probeId)
    expect(page.sent.indexOf(result)).toBeLessThan(page.sent.indexOf(second))
    page.ack(second, false)
    page.send({ kind: 'edit.request', sessionId: page.sessionId, docUri: doc.uri.toString(), seq: 1,
      baseVersion: 1, changes: [{ offset: 3, length: 0, text: result.markdown }] })
    await vi.waitFor(() => expect(page.sent).toContainEqual(expect.objectContaining({ kind: 'edit.ack', seq: 1, ok: true })))
    expect(doc.getText()).toBe(`abc${result.markdown}`)
    page.send({ kind: 'panel.input.idle', probeId: second.probeId })
    expect(page.probe()?.probeId).not.toBe(second.probeId)
    page.ack()
    expect(stat(doc)?.state).toBe('hibernated')
  })

  it('探针被拒后保持保活，只有该探针的空闲回执才重新探测', () => {
    const doc = document('source')
    const page = fixture()(doc)
    page.show(false)
    expect(stat(doc)).toMatchObject({ state: 'retained', deferredHibernate: true })
    const first = page.probe()!
    page.ack(first, false)
    page.send({ kind: 'panel.input.idle', probeId: first.probeId + 1 })
    expect(page.probe()).toBe(first)
    page.send({ kind: 'panel.input.idle', probeId: first.probeId })
    const second = page.probe()!
    expect(second.probeId).not.toBe(first.probeId)
    page.ack(first)
    expect(stat(doc)?.state).toBe('retained')
    page.ack(second)
    expect(stat(doc)?.state).toBe('hibernated')
  })

  it('变可见、显式重载和新输入均作废之前的探针', async () => {
    const doc = document('source')
    const page = fixture()(doc)
    page.show(false)
    const first = page.probe()!
    page.show(true)
    page.ack(first)
    expect(stat(doc)?.state).toBe('visible')
    page.show(false)
    const second = page.probe()!
    page.ready()
    page.ack(second)
    expect(stat(doc)?.state).toBe('retained')
    await vi.waitFor(() => expect(page.probe()?.probeId).not.toBe(second.probeId))
    const third = page.probe()!
    page.send({ kind: 'panel.input.busy', probeId: third.probeId })
    page.ack(third)
    expect(stat(doc)?.state).toBe('retained')
    page.send({ kind: 'panel.input.idle', probeId: third.probeId })
    page.ack()
    expect(stat(doc)?.state).toBe('hibernated')
  })

  it('默认关闭时隐藏的未就绪页可直接休眠；可见时编辑不增加保活扫描', async () => {
    const doc = document('source')
    const open = fixture()
    const page = open(doc, false)
    page.show(false)
    expect(stat(doc)?.state).toBe('hibernated')
    expect(page.probe()).toBeUndefined()
    page.show(true)
    page.ready()
    const getText = vi.mocked(doc.getText)
    getText.mockClear()
    const event = { document: doc, contentChanges: [{ rangeOffset: 0, rangeLength: 0, text: '!' }] }
    for (const receive of io.documentChanges) receive(event)
    const visibleReads = getText.mock.calls.length
    const enable = io.commands.get('onegayi.vsidian._test.setRetentionBudgetOverride')!
    enable({ enabled: true })
    page.show(false)
    getText.mockClear()
    for (const receive of io.documentChanges) receive(event)
    expect(stat(doc)?.state).toBe('retained')
    expect(getText.mock.calls.length).toBe(visibleReads + 1)
  })

  it('传输拒绝后由设置复核恢复，超时后有冷却且拒绝旧 ACK', async () => {
    vi.useFakeTimers()
    try {
      const doc = document('source')
      const page = fixture()(doc)
      const probes = () => page.panel.webview.postMessage.mock.calls.flatMap(([m]) => m.kind === 'panel.hibernate.probe' ? [m] : [])
      page.panel.webview.postMessage.mockResolvedValueOnce(false)
      page.show(false)
      await vi.advanceTimersByTimeAsync(0)
      expect(stat(doc)).toMatchObject({ state: 'retained', deferredHibernate: true })
      expect(probes()).toHaveLength(1)
      io.commands.get('onegayi.vsidian._test.setRetentionBudgetOverride')!({ enabled: false })
      const slow = page.probe()!
      expect(probes()).toHaveLength(2)
      await vi.advanceTimersByTimeAsync(5000)
      page.ack(slow)
      expect(stat(doc)).toMatchObject({ state: 'retained', deferredHibernate: true })
      expect(probes()).toHaveLength(2)
      await vi.advanceTimersByTimeAsync(2000)
      expect(probes()).toHaveLength(3)
      expect(page.probe()?.probeId).not.toBe(slow.probeId)
      page.ack()
      expect(stat(doc)?.state).toBe('hibernated')
    } finally { vi.useRealTimers() }
  })

  it.each(['旧页', '无标记'] as const)('R3-3：唤醒后拒收%s ready，新页再次隐藏无探针休眠', (from) => {
    const doc = document('source')
    const page = fixture()(doc)
    const oldPageId = page.pageId()
    page.show(false)
    page.ack()
    const first = page.probe()
    page.show(true)
    expect(stat(doc)?.state).toBe('visible')
    const initCount = page.sent.filter((m) => m.kind === 'init').length
    page.receive(from === '旧页' ? { kind: 'ready', pageId: oldPageId ?? 'retired' } : { kind: 'ready' })
    expect(page.sent.filter((m) => m.kind === 'init')).toHaveLength(initCount)
    expect(oldPageId).toBeDefined()
    expect(page.pageId()).toBeDefined()
    expect(page.pageId()).not.toBe(oldPageId)
    page.show(false)
    expect(page.probe()).toBe(first)
    expect(stat(doc)?.state).toBe('hibernated')
  })

  it.each(['换壳', '同 HTML 显式重载'] as const)('R4-1：%s后旧帧 outbound 和 ready 不得结算或作废新帧请求', async (reload) => {
    const freshReply = gate<AddonChannelOutcome>()
    const requestId = 'test.channel#1#0'
    let addonReady = false
    let resolveReply!: (outcome: AddonChannelOutcome) => void
    const channelResult = new Promise<AddonChannelOutcome>((r) => { resolveReply = r })
    const handle: AddonPanelHandler = (_panelId, webview, message, current) => {
      const request = message as WebviewToHost
      if (request.kind === 'addonPage.ready') { addonReady = true; return true }
      if (request.kind !== 'addonPage.outbound' || request.outbound.type !== 'addon.channel.request') return false
      if (!addonReady) throw new Error('新页通道未握手')
      const { addonId, generation, payload } = request.outbound
      const result = payload === 'fresh' ? freshReply.promise
        : Promise.resolve({ ok: true, result: 'retired' } as const)
      void result.then((outcome) => {
        if (current()) void webview.postMessage({ kind: 'addonPage.directive',
          directive: { type: 'addon.channel.reply', addonId, generation, requestId, outcome } } satisfies HostToWebview)
      })
      return true
    }
    const doc = document('source')
    const page = fixture(handle)(doc, false)
    const oldPageId = page.pageId()!
    const oldHtml = page.panel.webview.html
    page.send({ kind: 'ready', pageId: oldPageId, bootId: 'b1' })
    if (reload === '换壳') {
      page.show(false)
      page.ack()
      page.show(true)
      expect(page.pageId()).not.toBe(oldPageId)
    } else {
      expect(page.panel.webview.html).toBe(oldHtml)
      expect(page.pageId()).toBe(oldPageId)
    }
    const newPageId = page.pageId()!
    page.send({ kind: 'ready', pageId: newPageId, bootId: 'b2' })
    const initCount = () => page.sent.filter((m) => m.kind === 'init').length
    expect(initCount()).toBe(2)
    page.panel.webview.postMessage.mockImplementation(async (m) => {
      page.sent.push(m)
      if (m.kind === 'addonPage.directive' && m.directive.type === 'addon.channel.reply' &&
          m.directive.requestId === requestId) resolveReply(m.directive.outcome)
      return true
    })
    const request = (payload: string) => ({ kind: 'addonPage.outbound', outbound: {
      type: 'addon.channel.request', page: 'editor', addonId: 'test.channel', generation: 1, requestId, topic: 'echo', payload,
    } } satisfies WebviewToHost)
    const inject = io.commands.get('onegayi.vsidian._test.injectWebviewReceived')!
    expect(inject(doc.uri.toString(), { kind: 'addonPage.ready' })).toBe(true)
    page.receive({ ...request('retired'), pageId: oldPageId, bootId: 'b1' })
    page.receive({ ...request('unstamped'), pageId: newPageId })
    page.receive({ ...request('not-ready'), pageId: newPageId, bootId: 'b3' })
    if (reload === '换壳') {
      expect(inject(doc.uri.toString(), { ...request('retired'), pageId: oldPageId })).toBe(true)
    }
    expect(inject(doc.uri.toString(), { ...request('retired'), bootId: 'b1' })).toBe(true)
    page.receive({ kind: 'ready', pageId: oldPageId, bootId: 'b1' })
    page.receive({ kind: 'ready', pageId: newPageId })
    page.receive({ kind: 'ready', pageId: newPageId, bootId: 'b2' })
    await Promise.resolve()
    expect(initCount()).toBe(2)
    expect(page.sent.filter((m) => m.kind === 'addonPage.directive')).toHaveLength(0)
    page.receive({ ...request('fresh'), pageId: newPageId, bootId: 'b2' })
    const fresh = { ok: true, result: 'fresh' } as const
    freshReply.resolve(fresh)
    await expect(channelResult).resolves.toEqual(fresh)
    expect(page.sent.filter((m) => m.kind === 'addonPage.directive')).toHaveLength(1)
  })

  it('R7-S1：同 HTML 重载后收到旧启动落地的增量，下一笔替换仍写到正确位置', async () => {
    const doc = document('source', 'abcd')
    io.documents.push(doc)
    const page = fixture()(doc, false)
    const html = page.panel.webview.html
    const version = doc.version
    const state = {}
    const started = gate(), release = gate()
    const apply = vscode.workspace.applyEdit
    vi.spyOn(vscode.workspace, 'applyEdit').mockImplementationOnce(async (edit) => {
      started.resolve()
      await release.promise
      return apply(edit)
    })

    let link = connectEditor(page, state)
    try {
      link.editor.getView()!.dispatch({ changes: { from: 0, insert: 'X' } })
      link.flushToHost()
      await started.promise
      link.dispose()

      const reloadedFrom = page.sent.length
      link = connectEditor(page, state) // 同一 HTML 的下一次 ready 会带新的 bootId
      const view = link.editor.getView()!
      expect(page.panel.webview.html).toBe(html)
      expect(page.sent.slice(reloadedFrom)).toContainEqual(expect.objectContaining({ kind: 'init', text: 'abcd', version }))
      expect(view.state.doc.toString()).toBe('abcd')

      release.resolve()
      await vi.waitFor(() => expect(doc.getText()).toBe('Xabcd'))
      const oldEditReplies = page.sent.slice(reloadedFrom)
      link.flushToPage()
      const textAfterOldEdit = view.state.doc.toString()
      const b = textAfterOldEdit.indexOf('b')
      view.dispatch({ changes: { from: b, to: b + 1, insert: 'Z' } })
      const request = link.queued.find((m) => m.kind === 'edit.request')
      link.flushToHost()
      await vi.waitFor(() => expect(page.sent).toContainEqual({ kind: 'edit.ack', seq: 2, ok: true, version: version + 2 }))
      link.flushToPage()

      expect(doc.getText()).toBe('XaZcd')
      expect(view.state.doc.toString()).toBe('XaZcd')
      expect(textAfterOldEdit).toBe('Xabcd')
      expect(oldEditReplies.some((m) => m.kind === 'edit.ack' && m.seq === 1)).toBe(false)
      expect(oldEditReplies).toContainEqual({ kind: 'doc.changed', version: version + 1, origin: 'external',
        changes: [{ offset: 0, length: 0, text: 'X' }] })
      expect(request).toMatchObject({ seq: 2, baseVersion: version + 1, changes: [{ offset: 2, length: 1, text: 'Z' }] })
    } finally {
      release.resolve()
      link.dispose()
    }
  })

  it.each(['conflict', 'write-error'] as const)('R8-S1：同 HTML 重载后，旧启动 %s 可复制且新启动继续写回', async (failure) => {
    const doc = document('source', 'abcd')
    io.documents.push(doc)
    const page = fixture()(doc, false)
    const state = {}
    const started = gate(), rejected = gate<boolean>(), choice = gate<string>()
    io.warn.mockReturnValueOnce(choice.promise)
    if (failure === 'write-error') {
      vi.spyOn(vscode.workspace, 'applyEdit').mockImplementationOnce(() => {
        started.resolve()
        return rejected.promise
      })
    }
    let link = connectEditor(page, state)
    try {
      link.editor.getView()!.dispatch({ changes: { from: 0, to: 1, insert: 'X失效输入' } })
      link.flushToHost()
      if (failure === 'conflict') {
        applyDocChange(doc, { rangeOffset: 0, rangeLength: 1, text: 'Y' })
      } else {
        await started.promise
      }
      link.dispose()
      const reloadedFrom = page.sent.length
      link = connectEditor(page, state)
      const view = link.editor.getView()!
      expect(view.state.doc.toString()).toBe(failure === 'conflict' ? 'Ybcd' : 'abcd')

      page.show(false)
      expect(page.probe()).toBeUndefined() // A 仍排队或写回在途。
      rejected.resolve(false)
      await vi.waitFor(() => expect(page.probe()).toBeDefined()) // onPanelIdle 驱动隐藏页重新评估。
      const conflictState = io.commands.get('onegayi.vsidian._test.getConflictState')!
      expect(conflictState(doc.uri.toString())).toMatchObject({ suspended: false, fragments: [] })
      expect(page.sent.slice(reloadedFrom).filter((m) => m.kind === 'edit.ack' || m.kind === 'session.suspended')).toEqual([])

      page.show(true)
      link.flushToPage()
      view.dispatch({ changes: { from: 1, to: 2, insert: 'Z' } })
      link.flushToHost()
      const expected = failure === 'conflict' ? 'YZcd' : 'aZcd'
      await vi.waitFor(() => expect(page.sent).toContainEqual({ kind: 'edit.ack', seq: 2, ok: true, version: doc.version }))
      link.flushToPage()
      expect(doc.getText()).toBe(expected)
      expect(view.state.doc.toString()).toBe(expected)

      expect(io.warn.mock.calls).toEqual([[expect.stringContaining('source.md'), 'Copy unsaved edits']])
      choice.resolve('Copy unsaved edits')
      await vi.waitFor(() => expect(io.copy.mock.calls).toEqual([['X失效输入']]))
    } finally {
      rejected.resolve(false)
      link.dispose()
    }
  })

  it('R9-S1：同 HTML 重载后分别复制旧候选和失败写回，新启动确认编辑后能休眠', async () => {
    const source = '# Table\n\na|b|c\n---|---|---\n | | \n'
    const failedInput = '旧页写回\n\n'
    const doc = document('source', source)
    io.documents.push(doc)
    const page = fixture()(doc, false)
    const html = page.panel.webview.html
    const state = {}
    const started = gate(), finishWrite = gate<boolean>()
    const copyComposition = gate<string>(), copyFailed = gate<string>()
    const copyLabel = 'Copy unsaved edits'
    io.warn.mockReturnValueOnce(copyComposition.promise).mockReturnValueOnce(copyFailed.promise)
    const apply = vi.spyOn(vscode.workspace, 'applyEdit').mockImplementationOnce(() => {
      started.resolve()
      return finishWrite.promise
    })
    let link = connectEditor(page, state)
    try {
      const old = link.editor.getView()!
      old.dispatch({ changes: { from: 0, insert: failedInput } })
      link.flushToHost()
      await started.promise

      const pos = old.state.doc.toString().indexOf(' | | ') + 5
      old.dispatch({ selection: { anchor: pos } })
      old.contentDOM.dispatchEvent(new CompositionEvent('compositionstart'))
      old.dispatch({ changes: { from: pos, insert: '候选' }, userEvent: 'input.type.compose' })
      const snapshot = link.queued.find((m) => m.kind === 'conflict.report' && m.compositionPending)
      if (snapshot?.kind !== 'conflict.report') throw new Error('未收到组合输入的基线快照')
      expect(snapshot.text).toBe(failedInput + source)
      expect(link.queued.filter((m) => m.kind === 'composition.changed')).toMatchObject([
        { changes: [{ offset: pos, length: 0, text: '候选' }] },
      ])
      expect(link.queued.some((m) => m.kind === 'edit.request')).toBe(false)
      const compositionText = old.state.doc.toString()
      link.flushToHost()

      const oldBootId = page.bootId()
      link.dispose()
      const reloadedFrom = page.sent.length
      link = connectEditor(page, state)
      expect(page.panel.webview.html).toBe(html)
      expect(page.bootId()).not.toBe(oldBootId)
      const current = link.editor.getView()!
      expect(current.state.doc.toString()).toBe(source)
      page.receive({ ...snapshot, pageId: page.pageId(), bootId: oldBootId,
        revision: snapshot.revision + 10, text: '迟到的旧候选' })

      finishWrite.resolve(false)
      await vi.waitFor(() => expect(io.warn).toHaveBeenCalledWith(expect.stringContaining('could not be written'), copyLabel))
      const newInput = '新页正文\n\n'
      current.dispatch({ changes: { from: 0, insert: newInput } })
      link.flushToHost()
      const ack = { kind: 'edit.ack', seq: 2, ok: true, version: 2 }
      await vi.waitFor(() => expect(page.sent).toContainEqual(ack))
      link.flushToPage()
      expect(doc.getText()).toBe(newInput + source)
      expect(current.state.doc.toString()).toBe(newInput + source)
      expect(apply).toHaveBeenCalledTimes(2)
      expect(page.sent.slice(reloadedFrom).filter((m) => m.kind === 'edit.ack' || m.kind === 'session.suspended')).toEqual([ack])

      page.show(false)
      expect.soft(page.probe()).toBeDefined()
      link.flushToPage()
      link.flushToHost()
      link.flushToPage()
      link.flushToHost()
      expect.soft(stat(doc)?.state).toBe('hibernated')
      expect.soft(page.pageId()).toBeUndefined()

      expect.soft(io.warn.mock.calls).toEqual([
        [expect.stringContaining('source.md'), copyLabel],
        [expect.stringContaining('source.md'), copyLabel],
      ])
      expect.soft(io.warn.mock.calls[0]?.[0]).not.toBe(io.warn.mock.calls[1]?.[0])
      copyFailed.resolve(copyLabel)
      copyComposition.resolve(copyLabel)
      await Promise.resolve()
      expect(io.copy.mock.calls).toEqual([[failedInput], [compositionText]])
    } finally {
      finishWrite.resolve(false)
      link.dispose()
    }
  })

  it.each(['IME 快照', '仅 fragments'] as const)(
    'R11-S2：暂停横幅通过真实复制路径取回%s，重载后同时取回新键入的 B', async (input) => {
      const source = '# Table\n\na|b|c\n---|---|---\n | | \n'
      const hasSnapshot = input === 'IME 快照'
      const doc = document('source', source)
      io.documents.push(doc)
      const page = fixture()(doc, false)
      const state = {}
      const readConflict = () => io.commands.get('onegayi.vsidian._test.getConflictState')!(doc.uri.toString())
      vi.spyOn(vscode.workspace, 'applyEdit').mockResolvedValueOnce(false)
      let link = connectEditor(page, state)
      const click = (action: 'copy' | 'resume') => {
        link.root.querySelector<HTMLButtonElement>(`.vsidian-suspend-banner [data-action="${action}"]`)!.click()
        link.flushToHost()
        link.flushToPage()
        link.flushToHost()
      }
      const copy = async (expected: string) => {
        const previous = io.copy.mock.calls.length
        click('copy')
        await vi.waitFor(() => expect(io.copy).toHaveBeenCalledTimes(previous + 1))
        expect.soft(io.copy.mock.calls.at(-1)).toEqual([expected])
      }
      try {
        const old = link.editor.getView()!
        const rejected = hasSnapshot ? '未写回\n\n' : 'IMEx'
        old.dispatch({ changes: { from: 0, insert: rejected }, userEvent: 'input.type' })
        link.flushToHost()
        await vi.waitFor(() => expect(readConflict()).toMatchObject({ suspended: true, webviewText: undefined,
          fragments: [rejected] }))
        let preserved = rejected
        if (hasSnapshot) {
          link.flushToPage()
          const pos = old.state.doc.toString().indexOf(' | | ') + 5
          old.dispatch({ selection: { anchor: pos } })
          old.contentDOM.dispatchEvent(new CompositionEvent('compositionstart'))
          old.dispatch({ changes: { from: pos, insert: 'IME' }, userEvent: 'input.type.compose' })
          old.contentDOM.dispatchEvent(new CompositionEvent('compositionend'))
          await vi.waitFor(() => expect(old.state.doc.line(7).text).toBe('| | | IME |'))
          const at = old.state.selection.main.head
          old.dispatch({ changes: { from: at, insert: 'x' }, selection: { anchor: at + 1 }, userEvent: 'input.type' })
          link.flushToHost()
          preserved = rejected + source.replace(' | | \n', '| | | IMEx |\n')
          expect(old.state.doc.toString()).toBe(preserved)
          expect(readConflict()).toMatchObject({ webviewText: preserved, reloaded: false })
          await copy(preserved) // 同启动走实时 view.state 复制。
        }

        const htmlId = page.pageId(), oldBoot = page.bootId()
        link.dispose()
        link = connectEditor(page, state)
        expect(page.pageId()).toBe(htmlId)
        expect(page.bootId()).not.toBe(oldBoot)
        const view = link.editor.getView()!
        expect(view.state.doc.toString()).toBe(source)
        await copy(preserved)

        view.dispatch({ changes: { from: 0, insert: 'B' }, userEvent: 'input.type' })
        expect(link.queued).toContainEqual(expect.objectContaining({ kind: 'conflict.report', text: 'B' + source }))
        expect(link.queued.some((message) => message.kind === 'edit.request')).toBe(false)
        link.flushToHost()
        await copy([preserved, 'B' + source].join('\n\n'))

        click('resume')
        expect(readConflict()).toMatchObject({ suspended: false, reloaded: false, fragments: [],
          webviewText: undefined, webviewVersion: undefined })
        expect(view.state.doc.toString()).toBe(source)
        view.dispatch({ changes: { from: 0, insert: 'C' }, userEvent: 'input.type' })
        link.flushToHost()
        await vi.waitFor(() => expect(doc.getText()).toBe('C' + source))
      } finally { link.dispose() }
    },
  )

  it.each([['轮询', 0], ['超时', 2900]] as const)(
    'R12-Spec-3：复制等待期间重载，%s取得旧输入而不是新页权威全文', async (_phase, waitBeforeReload) => {
      vi.useFakeTimers()
      const source = '正文\n'
      const doc = document('source', source)
      io.documents.push(doc)
      const page = fixture()(doc, false)
      const state = {}
      const conflict = () => io.commands.get('onegayi.vsidian._test.getConflictState')!(doc.uri.toString())
      vi.spyOn(vscode.workspace, 'applyEdit').mockResolvedValueOnce(false)
      let link = connectEditor(page, state)
      try {
        const old = link.editor.getView()!
        old.dispatch({ changes: { from: 0, insert: '未写回' }, userEvent: 'input.type' })
        link.flushToHost()
        await vi.waitFor(() => expect(conflict()).toMatchObject({ suspended: true, webviewText: undefined,
          fragments: ['未写回'] }))
        link.flushToPage()

        const sent = page.sent.length
        link.root.querySelector<HTMLButtonElement>('.vsidian-suspend-banner [data-action="copy"]')!.click()
        link.flushToHost()
        expect(page.sent.slice(sent)).toContainEqual({ kind: 'view.state.request' })
        expect(io.copy).not.toHaveBeenCalled()

        // 旧页最新输入在请求发出后才上报，随后重载；旧 view.state.request 不再投递。
        old.dispatch({ changes: { from: old.state.doc.length, insert: 'IMEx' }, userEvent: 'input.type' })
        link.flushToHost()
        const preserved = '未写回' + source + 'IMEx'
        expect(conflict()).toMatchObject({ webviewText: preserved, reloaded: false })
        await vi.advanceTimersByTimeAsync(waitBeforeReload)
        const oldBoot = page.bootId()
        link.dispose()
        link = connectEditor(page, state)
        expect(page.bootId()).not.toBe(oldBoot)
        expect(link.queued).toContainEqual(expect.objectContaining({ kind: 'view.state', text: source }))
        link.flushToHost()
        expect(conflict()).toMatchObject({ webviewText: preserved, reloaded: true })

        await vi.advanceTimersByTimeAsync(100)
        expect(io.copy).toHaveBeenCalledExactlyOnceWith(preserved)
      } finally { link.dispose(); vi.useRealTimers() }
    },
  )

  it('R8-STD2：引用卡收到匹配在途编辑的冲突 ACK 后暂停并保留输入', async () => {
    const text = '# Source\n\n![[target]]\n\nTail\n'
    const source = document('source', text)
    const target = document('target', 'Target text\n')
    io.documents.push(source, target)
    io.openDocument.mockResolvedValue(target)
    const page = fixture()(source, false)
    const link = connectEditor(page)
    try {
      const nested = await mountLiveRef(link, page, text, target)
      const fromHost = page.sent.length
      nested.dispatch({ changes: { from: 0, to: 6, insert: 'X' } })
      const outgoing = link.queued.find((m) => m.kind === 'refEdit.message' && m.message.kind === 'edit.request')
      if (outgoing?.kind !== 'refEdit.message' || outgoing.message.kind !== 'edit.request') {
        throw new Error('未收到引用卡编辑请求')
      }
      const { seq } = outgoing.message
      expect(outgoing.message).toMatchObject({ baseVersion: 1, changes: [{ offset: 0, length: 6, text: 'X' }] })

      applyDocChange(target, { rangeOffset: 0, rangeLength: 6, text: 'Other' })
      link.flushToHost()
      const ack = await vi.waitFor(() => {
        const reply = page.sent.slice(fromHost).find((m) => m.kind === 'refEdit.push' && m.message.kind === 'edit.ack')
        expect(reply).toEqual({ kind: 'refEdit.push', portId: outgoing.portId, fsPath: outgoing.fsPath,
          message: { kind: 'edit.ack', seq, ok: false, reason: 'conflict',
            version: target.version, text: 'Other text\n' } })
        return reply!
      })

      const cardState = () => {
        link.editor.handleHostMessage({ kind: 'view.state.request' })
        const view = link.queued.at(-1)
        return view?.kind === 'view.state' ? view.readingEmbed : undefined
      }
      expect(cardState()).toContainEqual(expect.objectContaining({ livePortId: outgoing.portId, liveSuspended: false }))
      // 只投递真实 ACK，排除外部增量也能触发暂停的干扰。
      link.editor.handleHostMessage(ack)
      expect(cardState()).toContainEqual(expect.objectContaining({ livePortId: outgoing.portId,
        liveSuspended: true, conflictChoice: 'open' }))
      expect(nested.state.doc.toString()).toBe('X text\n')
      expect(link.editor.getView()!.state.doc.toString()).toBe(text)
    } finally { link.dispose() }
  })

  it.each(['hibernate', 'reload', 'close', 'unbind'] as const)(
    '%s：结果已送达但 linked 未到，按旧页面或引用端口退役目标标记', async (reason) => {
      const origin = document('origin')
      const target = document('target', '# Target\n\nBlock\n')
      const parent = reason === 'unbind' ? document('parent') : origin
      io.documents.push(origin, target, parent)
      io.openDocument.mockImplementation(async (uri: vscode.Uri) => findRegisteredDocument(uri))
      const open = fixture()
      const page = open(parent)
      // 保留来源文档的另一面板，避免会话整体退役代替 owner 退役。
      open(origin)
      let requestSessionId = page.sessionId!
      let portId: string | undefined
      const ref = { panelSessionId: page.sessionId, panelDocUri: parent.uri.toString(), fsPath: origin.uri.fsPath }
      if (reason === 'unbind') {
        vi.spyOn(DocumentSession.prototype, 'hasHoverSourcePin').mockReturnValue(true)
        page.send({ kind: 'refEdit.bind', ...ref, occurrence: 'occ-1', reqId: 1 })
        const pushed = await vi.waitFor(() => {
          const message = page.sent.find((m) => m.kind === 'refEdit.push' && m.message.kind === 'init')
          expect(message).toBeDefined()
          return message!
        })
        if (pushed.kind !== 'refEdit.push' || pushed.message.kind !== 'init') throw new Error('缺少引用会话 init')
        portId = pushed.portId
        requestSessionId = portId
      }
      const query = { kind: 'wikilink.block.query', sessionId: requestSessionId, docUri: origin.uri.toString(),
        reqId: 0, generation: 1, target: 'target.md', query: '' }
      page.send(portId === undefined ? query : { kind: 'refEdit.message', ...ref, portId, message: query })
      await vi.waitFor(() => expect(page.sent.map(m => m.kind === 'refEdit.push' ? m.message : m))
        .toContainEqual(expect.objectContaining({ kind: 'wikilink.block.query.result', reqId: 0, status: 'ready' })))
      const accept = { kind: 'wikilink.block.accept', sessionId: requestSessionId, docUri: origin.uri.toString(),
        reqId: 1, generation: 1, target: 'target.md', line: 3, targetVersion: target.version }
      page.send(portId === undefined ? accept : { kind: 'refEdit.message', ...ref, portId, message: accept })
      await vi.waitFor(() => {
        expect(target.getText()).toMatch(/\^[a-z0-9]+/i)
        const replies = page.sent.map((m) => m.kind === 'refEdit.push' ? m.message : m)
        expect(replies).toContainEqual(expect.objectContaining({ kind: 'wikilink.block.accept.result', reqId: 1, ok: true }))
      })
      if (reason === 'unbind') page.send({ kind: 'refEdit.unbind', ...ref, portId })
      else if (reason === 'hibernate') { page.show(false); page.ack() }
      else if (reason === 'reload') page.ready()
      else page.panel.dispose()
      await vi.waitFor(() => expect(target.getText()).toBe('# Target\n\nBlock\n'))
    },
  )

  it('关闭预算且隐藏页正在探测时，编辑不扫描预算；热开启刷新隐藏页估算', () => {
    const doc = document('source')
    const page = fixture()(doc)
    const getText = vi.mocked(doc.getText)
    const change = { rangeOffset: 0, rangeLength: 0, text: '界'.repeat(100_000) }
    const notify = () => { for (const receive of io.documentChanges) receive({ document: doc, contentChanges: [change] }) }
    getText.mockClear()
    notify()
    const visibleReads = getText.mock.calls.length
    page.show(false)
    expect(page.probe()).toBeDefined()
    doc.apply(change)
    getText.mockClear()
    notify()
    expect(stat(doc)?.state).toBe('retained')
    expect(getText.mock.calls.length).toBe(visibleReads)
    io.commands.get('onegayi.vsidian._test.setRetentionBudgetOverride')!({ enabled: true })
    expect(stat(doc)?.estimatedBytes).toBeGreaterThan(1024 * 1024)
    expect(stat(doc)?.estimatedBytes).toBe(Buffer.byteLength(doc.getText(), 'utf8') * 6)
  })

  it('R4-4：活动列未注册或休眠唤醒未就绪时仍可全文导出，但不借另一列样式或选区', async () => {
    const doc = document('split')
    const open = fixture()
    const other = open(doc)
    other.panel.viewColumn = 2
    other.panel.active = true // 分组已切，旧面板 active 状态可能还没更新。
    setActiveTab(doc, 1)
    const answerSelection = (page: typeof other) => {
      page.panel.webview.postMessage.mockImplementation(async (message) => {
        page.sent.push(message)
        if (message.kind === 'pdfExport.selection.request') {
          page.send({ kind: 'pdfExport.selection.report', requestId: message.requestId,
            viewMode: 'live', ranges: [{ from: 0, to: 1 }] })
        }
        return true
      })
    }
    answerSelection(other)
    const selection = io.commands.get('onegayi.vsidian.pdfExport.selection')!
    const full = io.commands.get('onegayi.vsidian.pdfExport.currentDocument')!
    const expectUnavailablePanel = async () => {
      const source = provider.getActivePdfExportSource()
      expect(source?.document).toBe(doc)
      expect(source?.session).toBeInstanceOf(DocumentSession)
      await expect(source!.requestStyleSnapshot!()).resolves.toBeNull()
      expect(source!.protectPanel!()).toBeUndefined()
      await expect(full()).resolves.toBe(true)
      expect(io.openPdf).toHaveBeenLastCalledWith(expect.objectContaining({ document: doc, session: source!.session }))
      expect(io.warn).not.toHaveBeenCalled()
      await expect(selection()).resolves.toBe(false)
      expect(io.warn).toHaveBeenCalledOnce()
      expect(other.sent.some((m) => m.kind === 'pdfExport.selection.request' ||
        m.kind === 'pdfExport.styleSnapshot.request')).toBe(false)
      io.warn.mockClear()
    }
    await expectUnavailablePanel() // 活动标签已切换，但同列面板尚未注册

    const active = open(doc)
    active.panel.viewColumn = 1
    active.show(false)
    active.ack()
    const getStats = io.commands.get('onegayi.vsidian._test.retentionBudgetStats')!
    const activeKey = `${doc.uri.toString()}::${active.sessionId}`
    expect((getStats() as RetentionBudgetStats).panels).toContainEqual(expect.objectContaining({ id: activeKey, state: 'hibernated' }))
    active.show(true)
    await expectUnavailablePanel()
    expect(active.sent.some((m) => m.kind === 'pdfExport.selection.request' ||
      m.kind === 'pdfExport.styleSnapshot.request')).toBe(false)
    active.ready()
    answerSelection(active)
    await expect(selection()).resolves.toBe(true)
    expect(active.sent).toContainEqual(expect.objectContaining({ kind: 'pdfExport.selection.request' }))
    expect(other.sent.some((m) => m.kind === 'pdfExport.selection.request')).toBe(false)
    expect(io.openPdf).toHaveBeenCalledWith(expect.objectContaining({ document: doc }), [{ from: 0, to: 1 }])
  })

  const blockReply = (page: ReturnType<typeof fakePanel>) =>
    page.sent.find((m): m is Extract<HostToWebview, { kind: 'wikilink.block.accept.result' }> & { blockId: string } =>
      m.kind === 'wikilink.block.accept.result' && m.ok && typeof m.blockId === 'string')

  async function queryBlock(page: ReturnType<ReturnType<typeof fixture>>, origin: vscode.TextDocument, target: vscode.TextDocument) {
    const source = { sessionId: page.sessionId!, docUri: origin.uri.toString(),
      generation: 1, target: target.uri.path.split('/').at(-1)! }
    page.send({ kind: 'wikilink.block.query', ...source, reqId: 0, query: 'block' })
    await vi.waitFor(() => expect(page.sent).toContainEqual(expect.objectContaining({
      kind: 'wikilink.block.query.result', reqId: 0, status: 'ready', targetVersion: target.version,
    })))
    return { kind: 'wikilink.block.accept', ...source, reqId: 1, line: 3, targetVersion: target.version }
  }

  async function blockAccept(page: ReturnType<ReturnType<typeof fixture>>, origin: vscode.TextDocument, target: vscode.TextDocument) {
    page.send(await queryBlock(page, origin, target))
  }

  it.each(['wrong-owner', 'other-target', 'old-query', 'readonly', 'not-offered', 'changed', 'write-error'])(
    'W03：补写前拒绝 %s，不改来源或目标', async reason => {
      const source = document('source', '')
      const text = '# Target\n\nBlock\n'
      const target = document('target', text)
      const other = document('other', text)
      io.documents.push(source, target, other)
      const open = fixture()
      const owner = open(source)
      const request = await queryBlock(owner, source, target)
      const page = reason === 'wrong-owner' ? open(source) : owner
      if (reason === 'changed') target.apply({ rangeOffset: 0, rangeLength: 1, text: '#' })
      if (reason === 'readonly') io.stat.mockResolvedValue({ type: 1, permissions: vscode.FilePermission.Readonly })
      if (reason === 'write-error') vi.spyOn(vscode.workspace, 'applyEdit').mockRejectedValueOnce(new Error('denied'))
      page.send({ ...request, sessionId: page.sessionId,
        target: reason === 'other-target' ? 'other.md' : request.target,
        generation: reason === 'old-query' ? 2 : 1, line: reason === 'not-offered' ? 1 : 3 })
      await vi.waitFor(() => expect(page.sent).toContainEqual(expect.objectContaining({
        kind: 'wikilink.block.accept.result', reqId: 1, ok: false,
        reason: reason === 'readonly' || reason === 'write-error' ? 'apply-failed' : 'target-changed',
      })))
      expect(target.getText()).toBe(text)
      expect(other.getText()).toBe(text)
      expect(source.getText()).toBe('')
    },
  )

  it('W03：实际写入成功、登记前取消，仅撤回本次补写，不等页面关闭', async () => {
    const source = document('source', '')
    const text = '# Target\n\nBlock\n\nExisting ^keepid\n'
    const target = document('target', text)
    io.documents.push(source, target)
    const page = fixture()(source)
    const request = await queryBlock(page, source, target)
    const inserted = gate(), complete = gate()
    const apply = vscode.workspace.applyEdit
    vi.spyOn(vscode.workspace, 'applyEdit').mockImplementationOnce(async edit => {
      const ok = await apply(edit)
      inserted.resolve()
      await complete.promise
      return ok
    })
    page.send(request)
    await inserted.promise
    try {
      expect(target.getText()).not.toBe(text)
      page.send({ kind: 'wikilink.block.cancel', sessionId: page.sessionId, docUri: source.uri.toString(), reqId: 1 })
    } finally { complete.resolve() }
    await vi.waitFor(() => expect(target.getText()).toBe(text))
    expect(blockReply(page)).toBeUndefined()
    expect(target.save).not.toHaveBeenCalled()
  })

  function undoLink(origin: ReturnType<typeof document>, page: ReturnType<typeof fakePanel>) {
    setActiveTab(origin)
    io.execute.mockImplementation(async (cmd: string) => {
      if (cmd === 'undo') applyDocChange(origin, { rangeOffset: 0, rangeLength: origin.getText().length, text: '' })
    })
    page.send({ kind: 'history.request', op: 'undo' })
  }

  it('R3-4：A 的退役 I/O 未落定前不回复同来源 B 的接受，确认后撤销收回目标 ID', async () => {
    const source = document('source', '')
    const targetA = document('target-a', '# A\n\nOld block\n')
    const targetBText = '# B\n\nNew block\n'
    const targetB = document('target-b', targetBText)
    io.documents.push(source, targetA, targetB)
    const open = fixture()
    const a = open(source)
    const b = open(source)
    const ioStarted = gate()
    const release = gate()
    let blocked = false
    io.openDocument.mockImplementation(async (uri: vscode.Uri) => {
      if (uri.toString() === targetA.uri.toString() && !blocked) {
        blocked = true
        ioStarted.resolve()
        await release.promise
      }
      return findRegisteredDocument(uri)
    })
    await blockAccept(a, source, targetA)
    await vi.waitFor(() => expect(blockReply(a)).toBeDefined())
    a.panel.dispose()
    await ioStarted.promise
    try {
      await blockAccept(b, source, targetB)
      await vi.waitFor(() => expect(targetB.getText()).not.toBe(targetBText))
      expect(blockReply(b)).toBeUndefined() // marker 已在目标，尚未登记不得响应
    } finally { release.resolve() }
    await vi.waitFor(() => expect(blockReply(b)).toBeDefined())
    const result = blockReply(b)!
    const link = `[[target-b#^${result.blockId}]]`
    b.send({ kind: 'edit.request', sessionId: b.sessionId!, docUri: source.uri.toString(),
      seq: 1, baseVersion: source.version, changes: [{ offset: 0, length: 0, text: link }] })
    b.send({ kind: 'wikilink.block.linked', sessionId: b.sessionId!, docUri: source.uri.toString(), reqId: 1 })
    await vi.waitFor(() => expect(source.getText()).toBe(link))
    undoLink(source, b)
    await vi.waitFor(() => expect(targetB.getText()).toBe(targetBText))
  })

  it('R3-5：A 退役读目标挂起时，B 提交了对该 ID 的引用；保留后仍参与撤销', async () => {
    const source = document('source', '')
    const targetText = '# Target\n\nBlock\n'
    const target = document('target', targetText)
    io.documents.push(source, target)
    const open = fixture()
    const a = open(source)
    const b = open(source)
    const ioStarted = gate()
    const release = gate()
    const readTarget = vi.fn(async () => target).mockImplementationOnce(async () => {
      ioStarted.resolve()
      await release.promise
      return target
    })
    io.openDocument.mockImplementation(readTarget)
    await blockAccept(a, source, target)
    await vi.waitFor(() => expect(blockReply(a)).toBeDefined())
    const result = blockReply(a)!
    const link = `[[target#^${result.blockId}]]`
    const markedTarget = target.getText()
    a.panel.dispose()
    await ioStarted.promise
    try {
      b.send({ kind: 'edit.request', sessionId: b.sessionId!, docUri: source.uri.toString(),
        seq: 1, baseVersion: source.version, changes: [{ offset: 0, length: 0, text: link }] })
      await vi.waitFor(() => expect(source.getText()).toBe(link))
    } finally { release.resolve() }
    await vi.waitFor(() => expect(readTarget).toHaveBeenCalledTimes(2))
    expect(target.getText()).toBe(markedTarget)
    undoLink(source, b)
    await vi.waitFor(() => expect(target.getText()).toBe(targetText))
  })

  it('R4-2：退役在等 Q1 时入队的分屏 Q2 可确认引用，不会先删目标 ID', async () => {
    const source = document('source', 'Source\n')
    const targetText = '# B\n\nBlock\n'
    const target = document('b', targetText)
    io.documents.push(source, target)
    const open = fixture()
    const a = open(source)
    const b = open(source)
    const finalReadStarted = gate()
    const releaseFinalRead = gate()
    io.openDocument.mockResolvedValueOnce(target).mockImplementationOnce(async () => {
      finalReadStarted.resolve()
      await releaseFinalRead.promise
      return target
    }).mockResolvedValue(target)
    await blockAccept(a, source, target)
    const result = await vi.waitFor(() => {
      expect(blockReply(a)).toBeDefined()
      return blockReply(a)!
    })
    const link = `[[b#^${result.blockId}]]\n`
    const markedTarget = target.getText()
    const q1Started = gate(), q2Started = gate()
    const releaseQ1 = gate(), releaseQ2 = gate()
    const apply = vscode.workspace.applyEdit
    let sourceWrites = 0
    vi.spyOn(vscode.workspace, 'applyEdit').mockImplementation(async (edit) => {
      if (edit.entries().some(([uri]) => uri.toString() === source.uri.toString())) {
        if (++sourceWrites === 1) {
          q1Started.resolve()
          await releaseQ1.promise
        } else {
          q2Started.resolve()
          await releaseQ2.promise
        }
      }
      return apply(edit)
    })
    const baseVersion = source.version
    const sendEdit = (seq: number, offset: number, text: string) =>
      b.send({ kind: 'edit.request', sessionId: b.sessionId!, docUri: source.uri.toString(),
        seq, baseVersion, changes: [{ offset, length: 0, text }] })
    a.panel.dispose()
    try {
      await finalReadStarted.promise
      sendEdit(1, source.getText().length, 'Q1\n')
      await q1Started.promise
      releaseFinalRead.resolve()
      await new Promise<void>((resolve) => setImmediate(resolve)) // 最终复核已在等 Q1
      sendEdit(2, 0, link)
      releaseQ1.resolve()
      await q2Started.promise
      await new Promise<void>((resolve) => setImmediate(resolve)) // Q2 仍未写入
      expect(source.getText()).toBe('Source\nQ1\n')
      expect(target.getText()).toBe(markedTarget)
    } finally {
      releaseFinalRead.resolve()
      releaseQ1.resolve()
      releaseQ2.resolve()
    }
    await vi.waitFor(() => expect(source.getText()).toBe(link + 'Source\nQ1\n'))
    expect(target.getText()).toBe(markedTarget)
    undoLink(source, b)
    await vi.waitFor(() => expect(target.getText()).toBe(targetText)) // 退役已转为确认记录
  })

  it.each([
    { id: 'R4-3', kind: 'Vsidian' },
    { id: 'R5-S2', kind: '原生文本' },
  ])('$id：引用撤销排在 B 写回之后，恢复原活动标签（$kind），A 在撤销完成后补休眠', async ({ kind }) => {
    const aText = '# A\n\n![[target]]\n'
    const bText = 'Target text\n'
    const a = document('a', aText), b = document('target', bText), c = document('c')
    const native = kind === '原生文本'
    b.isDirty = native // 原先已有未保存修改，本次撤销不会回到保存点
    io.documents.push(a, b, c)
    io.openDocument.mockResolvedValue(b)
    const open = fixture()
    const page = open(a, false)
    const link = connectEditor(page)
    const writeStarted = gate(), undoStarted = gate()
    const releaseWrite = gate(), releaseUndo = gate()
    try {
      await mountLiveRef(link, page, aText, b)
      const bPage = open(b)
      setActiveTab(a)
      const { activeTabGroup } = vscode.window.tabGroups
      const cColumn = 2
      const cTab = { input: new vscode.TabInputText(c.uri), isPinned: true, isPreview: false }
      const bTab = { input: new vscode.TabInputText(b.uri) }
      const tabs: Array<{ input: vscode.TabInputText }> = native ? [cTab] : []
      Object.assign(activeTabGroup, { tabs, viewColumn: 1 })
      Object.assign(vscode.window.tabGroups, { all: [activeTabGroup] })
      const apply = vscode.workspace.applyEdit
      vi.spyOn(vscode.workspace, 'applyEdit').mockImplementationOnce(async (edit) => {
        writeStarted.resolve()
        await releaseWrite.promise
        return apply(edit)
      })
      io.showTextDocument.mockImplementation(async (doc: vscode.TextDocument | vscode.Uri, options: vscode.TextDocumentShowOptions) => {
        if (doc === b) {
          tabs.push(bTab)
          Object.assign(activeTabGroup, { activeTab: bTab })
          const editor = { document: b, viewColumn: activeTabGroup.viewColumn }
          Object.assign(vscode.window, { activeTextEditor: editor })
          return editor
        } else if (doc === c.uri) {
          Object.assign(activeTabGroup, { activeTab: cTab, viewColumn: options.viewColumn })
        }
      })
      io.execute.mockImplementation(async (command: string, uri?: vscode.Uri) => {
        if (command === 'undo') {
          undoStarted.resolve()
          await releaseUndo.promise
          applyDocChange(b, { rangeOffset: 0, rangeLength: 1, text: '' })
        } else if (command === 'vscode.openWith') {
          const restored = uri?.toString() === a.uri.toString() ? a : c
          setActiveTab(restored)
          if (restored === a) page.show(true)
        }
      })
      bPage.send({ kind: 'edit.request', sessionId: bPage.sessionId!, docUri: b.uri.toString(),
        seq: 1, baseVersion: b.version, changes: [{ offset: 0, length: 0, text: '!' }] })
      await writeStarted.promise
      expect(link.editor['embedCards']!.testHistory('target', 'undo')).toBe(true)
      expect(link.queued).toContainEqual(expect.objectContaining({ kind: 'refEdit.message',
        message: { kind: 'history.request', op: 'undo' } }))
      link.flushToHost()
      if (native) {
        Object.assign(activeTabGroup, { activeTab: cTab, viewColumn: cColumn })
      } else {
        open(c).panel.viewColumn = 1
        setActiveTab(c, 1)
      }
      page.show(false)
      link.flushToPage()
      link.flushToHost()
      link.flushToPage()
      link.flushToHost()
      expect(stat(a)?.state).toBe('retained')
      expect(page.probe()).toBeUndefined()

      releaseWrite.resolve()
      await undoStarted.promise
      expect(activeTabGroup.activeTab).toBe(bTab)
      expect(b.getText()).toBe('!' + bText)
      expect(page.probe()).toBeUndefined() // B 的写回已完成，仍由正在执行的历史请求保护
      releaseUndo.resolve()
      await vi.waitFor(() => expect(page.probe()).toBeDefined())
      expect(b.getText()).toBe(bText)
      expect(io.showTextDocument).toHaveBeenCalledWith(b, { preview: true })
      if (native) {
        expect(io.showTextDocument).toHaveBeenCalledWith(c.uri, { viewColumn: cColumn, preserveFocus: false })
        expect(activeTabGroup.viewColumn).toBe(cColumn)
        expect(b.isDirty).toBe(true)
        expect(io.closeTab).not.toHaveBeenCalled()
      }
      expect(activeTabGroup.activeTab?.input).toMatchObject({ uri: c.uri })
      expect(page.sent).toContainEqual(expect.objectContaining({ kind: 'refEdit.push',
        message: expect.objectContaining({ kind: 'doc.changed', version: b.version }) }))
      link.flushToPage()
      link.flushToHost()
      link.flushToPage()
      link.flushToHost()
      expect(stat(a)?.state).toBe('hibernated')
    } finally {
      releaseWrite.resolve()
      releaseUndo.resolve()
      link.dispose()
    }
  })

  it.each(['wikilink.heading.query', 'wikilink.block.query'] as const)(
    '%s：同会话重醒并复用请求号时，只送新页面自己的异步回包', async (kind) => {
      const doc = document('source')
      const page = fixture()(doc)
      const reads: ((doc: vscode.TextDocument) => void)[] = []
      io.openDocument.mockImplementation(() => new Promise((resolve) => reads.push(resolve)))
      const request = { kind, sessionId: page.sessionId!, docUri: doc.uri.toString(),
        reqId: 1, generation: 1, target: 'target.md', query: '' } satisfies WebviewToHost
      page.send(request)
      await vi.waitFor(() => expect(reads).toHaveLength(1))
      const oldHtml = page.panel.webview.html
      page.show(false)
      page.ack()
      expect(page.panel.webview.html).not.toBe(oldHtml)
      page.show(true)
      expect(page.ready()).toBe(page.sessionId)
      page.send(request)
      await vi.waitFor(() => expect(reads).toHaveLength(2))
      reads[0]!(document('target', '# Old\n\nOld block ^old\n'))
      reads[1]!(document('target', '# Fresh\n\nFresh block ^fresh\n'))
      const replies = () => page.sent.filter((m) => m.kind === `${kind}.result`)
      await vi.waitFor(() => expect(replies().length).toBeGreaterThan(0))
      expect(replies()).toHaveLength(1)
      expect(replies()[0]).toMatchObject({ sessionId: page.sessionId, reqId: 1, generation: 1, status: 'ready' })
      expect(JSON.stringify(replies()[0])).toContain('Fresh')
    },
  )

  it.each([false, true])('在途导航保护来源页，送达或取消后补休眠（取消=%s）', async (cancel) => {
    const source = document('source')
    const target = document('target', 'Intro\n\n# Destination\n')
    const open = fixture(true)
    const page = open(source)
    io.documents.push(source, target)
    let targetPage: ReturnType<typeof open>
    io.execute.mockImplementation(async (command: string) => {
      if (command === 'vscode.openWith') {
        page.show(false)
        targetPage = open(target)
      }
    })
    page.send({ kind: 'addonDocNav.request', sessionId: page.sessionId!, docUri: source.uri.toString(),
      reqId: 1, addonId: 'test.nav', generation: 1, sourceDocUri: source.uri.toString(),
      sourceInstanceId: 'main', target: 'target.md', locate: { kind: 'heading', heading: 'Destination' } })
    await vi.waitFor(() => expect(stat(source)).toMatchObject({ state: 'retained', deferredHibernate: true }))
    expect(page.probe()).toBeUndefined()
    const locate = await vi.waitFor(() => {
      const message = targetPage!.sent.find((m) => m.kind === 'view.locate')
      expect(message).toBeDefined()
      return message!
    })
    if (cancel) page.send({ kind: 'addonDocNav.cancel', sessionId: page.sessionId, docUri: source.uri.toString(), reqId: 1 })
    else targetPage!.send({ kind: 'view.locate.ack', offset: locate.offset, locateId: locate.locateId })
    await vi.waitFor(() => expect(page.probe()).toBeDefined())
    if (!cancel) expect(page.sent).toContainEqual(expect.objectContaining({ kind: 'addonDocNav.result',
      result: expect.objectContaining({ ok: true }) }))
    page.ack()
    expect(stat(source)?.state).toBe('hibernated')
  })

  it('refEdit.message 双链联想按端口身份 portId 校验，拒收误传 virtualSessionId 或伪造身份', async () => {
    const parent = document('parent')
    const origin = document('origin', '# Origin\n')
    const target = document('target', '# Target\n\nBlock\n')
    io.documents.push(parent, origin, target)
    vi.spyOn(DocumentSession.prototype, 'hasHoverSourcePin').mockReturnValue(true)
    const open = fixture()
    const page = open(parent)
    const ref = { panelSessionId: page.sessionId, panelDocUri: parent.uri.toString(), fsPath: origin.uri.fsPath }
    page.send({ kind: 'refEdit.bind', ...ref, occurrence: 'occ-wl', reqId: 1 })
    const pushed = await vi.waitFor(() => {
      const message = page.sent.find((m) => m.kind === 'refEdit.push' && m.message.kind === 'init')
      expect(message).toBeDefined()
      return message!
    })
    if (pushed.kind !== 'refEdit.push' || pushed.message.kind !== 'init') throw new Error('缺少引用会话 init')
    const { portId } = pushed
    const virtualSessionId = pushed.message.sessionId
    expect(virtualSessionId).not.toBe(portId)

    // 错传宿主内部 virtualSessionId 与无关 sessionId 均须静默拒收，且不写目标文档
    for (const badSessionId of [virtualSessionId, 'refport-wrong']) {
      page.send({ kind: 'refEdit.message', ...ref, portId, message: {
        kind: 'wikilink.query', sessionId: badSessionId, docUri: origin.uri.toString(), reqId: 1, generation: 1, query: 't',
      } })
      page.send({ kind: 'refEdit.message', ...ref, portId, message: {
        kind: 'wikilink.block.accept', sessionId: badSessionId, docUri: origin.uri.toString(),
        reqId: 2, generation: 1, target: 'target.md', line: 3, targetVersion: target.version,
      } })
    }
    await new Promise((r) => setTimeout(r, 20))
    expect(page.sent.filter((m) => m.kind === 'refEdit.push' &&
      (m.message.kind === 'wikilink.query.result' || m.message.kind === 'wikilink.block.accept.result'))).toHaveLength(0)
    expect(target.getText()).toBe('# Target\n\nBlock\n')

    // 真实嵌入 Live 携带 portId 正常通过，回包仍携带 portId 以对齐前端 wikilinkSuggest 校验
    page.send({ kind: 'refEdit.message', ...ref, portId, message: {
      kind: 'wikilink.query', sessionId: portId, docUri: origin.uri.toString(), reqId: 3, generation: 1, query: 't',
    } })
    page.send({ kind: 'refEdit.message', ...ref, portId, message: {
      kind: 'wikilink.block.query', sessionId: portId, docUri: origin.uri.toString(), reqId: 4, generation: 1, target: 'target.md', query: '',
    } })
    await vi.waitFor(() => {
      const pushedReplies = page.sent.filter((m) => m.kind === 'refEdit.push').map((m) => m.message)
      expect(pushedReplies).toContainEqual(expect.objectContaining({ kind: 'wikilink.query.result', sessionId: portId, reqId: 3 }))
      expect(pushedReplies).toContainEqual(expect.objectContaining({ kind: 'wikilink.block.query.result', sessionId: portId, reqId: 4, status: 'ready' }))
    })
  })

  it.each(['ready-after-openWith', 'ready-before-openWith'] as const)(
    'vsidianPR738-003：源码态执行 toLive 重显休眠阅读态 dirty 标签（%s），首次稳定状态即为 Live 且零写盘',
    async (timing) => {
      const body = '# Dirty Note\n\n未保存内容\n'
      const doc = document('mode', body)
      doc.isDirty = true
      io.documents.push(doc)
      const open = fixture()
      const page = open(doc, false)
      page.panel.active = true
      const state: { value?: unknown } = {}
      const customTab = { input: new vscode.TabInputCustom(doc.uri, 'onegayi.vsidian.editor') }
      const textTab = { input: new vscode.TabInputText(doc.uri) }
      const tabs: Array<{ input: vscode.TabInputCustom | vscode.TabInputText }> = [customTab]
      Object.assign(vscode.window.tabGroups.activeTabGroup, { activeTab: customTab, tabs })
      Object.assign(vscode.window.tabGroups, { all: [vscode.window.tabGroups.activeTabGroup] })
      const first = connectEditor(page, state)
      let woken: ReturnType<typeof connectEditor> | undefined
      try {
        // 先经显式命令进入阅读态并持久化 viewMode: 'reading'
        expect(await io.commands.get('onegayi.vsidian.mode.toReading')!(doc.uri)).toBe(true)
        first.flushToPage()
        first.flushToHost()
        expect(first.editor['viewMode']).toBe('reading')
        expect(state.value).toMatchObject({ viewMode: 'reading' })

        // 切源码态：dirty 旧自定义标签保留并隐藏，默认关闭保活令其休眠
        io.showTextDocument.mockImplementation(async () => {
          if (!tabs.includes(textTab)) tabs.push(textTab)
          Object.assign(vscode.window.tabGroups.activeTabGroup, { activeTab: textTab })
          page.panel.active = false
          page.show(false)
          first.flushToPage()
          first.flushToHost()
          first.flushToPage()
          first.flushToHost()
          first.dispose()
        })
        expect(await io.commands.get('onegayi.vsidian.mode.toSource')!(doc.uri)).toBe(true)
        expect(stat(doc)?.state).toBe('hibernated')
        expect(doc.isDirty).toBe(true)

        // 记录唤醒后新页面向宿主发送的全部 view.state，验证首份稳定态即为 live
        const wokenViewStates: Array<Extract<WebviewToHost, { kind: 'view.state' }>> = []
        const attachWoken = () => {
          const origSend = page.send
          page.send = ((message: Record<string, unknown>) => {
            if (message.kind === 'view.state') {
              wokenViewStates.push(message as unknown as Extract<WebviewToHost, { kind: 'view.state' }>)
            }
            origSend(message)
          }) as typeof page.send
          try {
            return connectEditor(page, state)
          } finally {
            page.send = origSend
          }
        }

        // 从源码态显式执行 toLive：控制 openWith 返回与新页面 ready 的到达顺序
        io.execute.mockImplementation(async (command: string) => {
          if (command === 'vscode.openWith') {
            Object.assign(vscode.window.tabGroups.activeTabGroup, { activeTab: customTab })
            page.panel.active = true
            page.show(true)
            if (timing === 'ready-before-openWith') {
              woken = attachWoken()
            }
          }
        })
        expect(await io.commands.get('onegayi.vsidian.mode.toLive')!(doc.uri)).toBe(true)
        if (timing === 'ready-after-openWith') {
          woken = attachWoken()
        }
        woken!.flushToPage()
        for (const msg of woken!.queued) {
          if (msg.kind === 'view.state') wokenViewStates.push(msg)
        }
        woken!.flushToHost()
        // 验证首次稳定上报状态即为 live（无首帧停留在 reading 的窗口），且零写盘、保留 dirty
        expect(woken!.editor['viewMode']).toBe('live')
        expect(woken!.editor.getView()?.state.doc.toString()).toBe(body)
        expect(wokenViewStates.length).toBeGreaterThan(0)
        expect(wokenViewStates[0]?.viewMode).toBe('live')
        expect(wokenViewStates.every((m) => m.viewMode === 'live')).toBe(true)
        expect(doc.save).not.toHaveBeenCalled()
        expect(io.writeFile).not.toHaveBeenCalled()
        expect(doc.isDirty).toBe(true)
        expect(state.value).toMatchObject({ viewMode: 'live' })
      } finally {
        first.dispose()
        woken?.dispose()
      }
    },
  )

  it('vsidianPR738-003 对照：普通唤醒保留旧状态；重复/取消/再休眠清理旧意图；后台分列不受影响', async () => {
    const doc = document('mode-ctrl', '# Control\n\nBody\n')
    doc.isDirty = true
    io.documents.push(doc)
    const open = fixture()
    const col1 = open(doc, false)
    col1.panel.viewColumn = 1
    col1.panel.active = true
    const col2 = open(doc, false)
    col2.panel.viewColumn = 2
    col2.panel.active = false
    const state1: { value?: unknown } = {}
    const state2: { value?: unknown } = {}
    const customTab = { input: new vscode.TabInputCustom(doc.uri, 'onegayi.vsidian.editor') }
    const textTab = { input: new vscode.TabInputText(doc.uri) }
    const tabs = [customTab, textTab]
    Object.assign(vscode.window.tabGroups.activeTabGroup, { activeTab: customTab, tabs })
    Object.assign(vscode.window.tabGroups, { all: [vscode.window.tabGroups.activeTabGroup] })
    const ed1 = connectEditor(col1, state1)
    const ed2 = connectEditor(col2, state2)
    let ed1Wake1: ReturnType<typeof connectEditor> | undefined
    let ed1Wake2: ReturnType<typeof connectEditor> | undefined
    let ed2Wake: ReturnType<typeof connectEditor> | undefined
    try {
      // 两列均进入 reading 并休眠
      expect(await io.commands.get('onegayi.vsidian.mode.toReading')!(doc.uri)).toBe(true)
      ed1.flushToPage(); ed1.flushToHost()
      ed2.flushToPage(); ed2.flushToHost()
      expect(ed1.editor['viewMode']).toBe('reading')
      expect(ed2.editor['viewMode']).toBe('reading')

      col1.panel.active = false
      col1.show(false)
      ed1.flushToPage(); ed1.flushToHost(); ed1.flushToPage(); ed1.flushToHost()
      ed1.dispose()
      col2.show(false)
      ed2.flushToPage(); ed2.flushToHost(); ed2.flushToPage(); ed2.flushToHost()
      ed2.dispose()

      // 1) 普通点击唤醒 col1：不走显式命令，应保留旧 reading 状态
      col1.panel.active = true
      col1.show(true)
      ed1Wake1 = connectEditor(col1, state1)
      expect(ed1Wake1.editor['viewMode']).toBe('reading')

      // 再次休眠 col1，切到源码态
      Object.assign(vscode.window.tabGroups.activeTabGroup, { activeTab: textTab })
      col1.panel.active = false
      col1.show(false)
      ed1Wake1.flushToPage(); ed1Wake1.flushToHost(); ed1Wake1.flushToPage(); ed1Wake1.flushToHost()
      ed1Wake1.dispose()

      // 2) 源码态先发 toLive 唤醒 col1（尚未 ready），再被 toSource 取消并再次休眠；
      //    此后普通点击 col1，旧 toLive 意图必须已被清理，仍恢复 reading。
      io.execute.mockImplementation(async (command: string) => {
        if (command === 'vscode.openWith') {
          Object.assign(vscode.window.tabGroups.activeTabGroup, { activeTab: customTab })
          col1.panel.active = true
          col1.show(true)
        }
      })
      io.showTextDocument.mockImplementation(async () => {
        Object.assign(vscode.window.tabGroups.activeTabGroup, { activeTab: textTab })
        col1.panel.active = false
        col1.show(false)
      })
      expect(await io.commands.get('onegayi.vsidian.mode.toLive')!(doc.uri)).toBe(true)
      // 在 col1 ready 前切回源码态（取消待交付意图，同时 col1 未就绪隐藏即直接休眠）
      expect(await io.commands.get('onegayi.vsidian.mode.toSource')!(doc.uri)).toBe(true)
      // 普通点击唤醒 col1：应恢复旧 reading，不能吃到已取消的 toLive
      col1.panel.active = true
      col1.show(true)
      ed1Wake2 = connectEditor(col1, state1)
      expect(ed1Wake2.editor['viewMode']).toBe('reading')

      // 3) 重复命令：从源码态先触发 toLive（openWith 挂起中），紧接着触发 toReading 覆盖；
      //    早发晚归的 toLive 不能把后发的 toReading 翻回 live。
      Object.assign(vscode.window.tabGroups.activeTabGroup, { activeTab: textTab })
      col1.panel.active = false
      col1.show(false)
      ed1Wake2.flushToPage(); ed1Wake2.flushToHost(); ed1Wake2.flushToPage(); ed1Wake2.flushToHost()
      ed1Wake2.dispose()
      const firstOpenGate = gate()
      let openCount = 0
      io.execute.mockImplementation(async (command: string) => {
        if (command === 'vscode.openWith') {
          const n = ++openCount
          if (n === 1) {
            await firstOpenGate.promise
          } else {
            Object.assign(vscode.window.tabGroups.activeTabGroup, { activeTab: customTab })
            col1.panel.active = true
            col1.show(true)
          }
        }
      })
      const liveCmd = io.commands.get('onegayi.vsidian.mode.toLive')!(doc.uri)
      const readingCmd = io.commands.get('onegayi.vsidian.mode.toReading')!(doc.uri)
      expect(await readingCmd).toBe(true)
      firstOpenGate.resolve()
      expect(await liveCmd).toBe(true)
      const ed1Wake3 = connectEditor(col1, state1)
      try {
        expect(ed1Wake3.editor['viewMode']).toBe('reading')
      } finally {
        ed1Wake3.dispose()
      }

      // 4) 后台未唤醒的 col2 不受 col1 的显式命令污染，普通唤醒仍恢复自身旧 reading
      col2.show(true)
      ed2Wake = connectEditor(col2, state2)
      expect(ed2Wake.editor['viewMode']).toBe('reading')
    } finally {
      ed1.dispose()
      ed2.dispose()
      ed1Wake1?.dispose()
      ed1Wake2?.dispose()
      ed2Wake?.dispose()
    }
  })

  it('vsidianPR738-002：嵌入 B 跳转打开第三文档后允许来源页休眠与 B 会话回收，保留有界测试日志且错误来源路径不通过', async () => {
    vi.stubEnv('VSIDIAN_TEST_HOOKS', '1')
    const parent = document('p211-parent', '![[embed-assets/b]]\n')
    const embedded = document('embed-assets/b', '[B 链](only-in-b-link.md) [[only-in-b-wiki]]\n')
    const bWikiTarget = document('embed-assets/only-in-b-wiki', '# B Target\n')
    const bLinkTarget = document('embed-assets/only-in-b-link', '# B Link\n')
    io.documents.push(parent, embedded, bWikiTarget, bLinkTarget)
    // stat 只承认真实存在的目标文档（按 A 根目录解析 embed-assets 内文件名必失败）
    io.stat.mockImplementation(async (uri: vscode.Uri) => {
      if (io.documents.some((d) => (d as vscode.TextDocument).uri.toString() === uri.toString())) {
        return { type: 1 }
      }
      throw new Error(`ENOENT: ${uri.fsPath}`)
    })
    vi.spyOn(DocumentSession.prototype, 'hasHoverSourcePin').mockReturnValue(true)
    const open = fixture()
    const page = open(parent)
    const ref = { panelSessionId: page.sessionId, panelDocUri: parent.uri.toString(), fsPath: embedded.uri.fsPath }
    page.send({ kind: 'refEdit.bind', ...ref, occurrence: 'occ-288', reqId: 1 })
    const pushed = await vi.waitFor(() => {
      const m = page.sent.find((x) => x.kind === 'refEdit.push' && x.message.kind === 'init')
      expect(m).toBeDefined()
      return m!
    })
    if (pushed.kind !== 'refEdit.push' || pushed.message.kind !== 'init') throw new Error('缺少引用会话 init')
    const { portId } = pushed

    const openedUris: string[] = []
    io.execute.mockImplementation(async (command: string, uri?: vscode.Uri) => {
      if (command === 'vscode.openWith' && uri) {
        openedUris.push(uri.toString())
        // 打开第三文档后来源页隐藏，默认关闭保活令来源页正常休眠并释放 B 最后端口
        page.show(false)
        page.ack()
      }
    })

    // 负向对照 1：以 A（根目录）自身身份点击仅在 embed-assets/ 下的相对普通链接 → not-found、不打开
    page.send({ kind: 'link.activate', sessionId: page.sessionId!, docUri: parent.uri.toString(),
      href: 'only-in-b-link.md', srcStart: 0, srcEnd: 6 })
    // 负向对照 2：向 B 端口错传 A 的 docUri 发送双链激活 → B 会话守卫拒收、不打开
    page.send({ kind: 'refEdit.message', ...ref, portId, message: {
      kind: 'wikilink.activate', sessionId: portId, docUri: parent.uri.toString(),
      target: 'only-in-b-wiki', srcStart: 0, srcEnd: 8,
    } })
    await new Promise((r) => setTimeout(r, 20))
    expect(openedUris).toEqual([])
    expect(stat(parent)?.state).toBe('visible')

    // 正向：以 B 规范身份从 B 端口跳转 → 按 B 目录打开第三文档，来源页正常休眠且 B 会话回收
    page.send({ kind: 'refEdit.message', ...ref, portId, message: {
      kind: 'wikilink.activate', sessionId: portId, docUri: embedded.uri.toString(),
      target: 'only-in-b-wiki', srcStart: 0, srcEnd: 8,
    } })
    await vi.waitFor(() => expect(openedUris).toEqual([bWikiTarget.uri.toString()]))
    await vi.waitFor(() => expect(stat(parent)?.state).toBe('hibernated'))
    const bSessionState = io.commands.get('onegayi.vsidian._test.getSessionState')!(embedded.uri.toString()) as { found: boolean }
    expect(bSessionState.found).toBe(false)

    // B 会话已随来源页休眠回收，独立有界测试日志仍可观测到 B 目录解析记录，且源和 B 零写回
    const logData = io.commands.get('onegayi.vsidian._test.getLinkLog')!(embedded.uri.toString()) as {
      found: boolean
      log: Array<{ kind: string; target?: string; path?: string }>
    }
    expect(logData.found).toBe(true)
    expect(logData.log).toContainEqual(expect.objectContaining({
      kind: 'wikilink-doc', target: 'only-in-b-wiki', path: bWikiTarget.uri.fsPath,
    }))
    expect(parent.isDirty).toBe(false)
    expect(embedded.isDirty).toBe(false)
    expect(parent.save).not.toHaveBeenCalled()
    expect(embedded.save).not.toHaveBeenCalled()
  })

  it.each(['undo', 'redo'] as const)(
    'vsidianPR738-004：嵌入单步 %s 激活时切到 C 不抢焦点，仍在 B 时按工作台实际焦点执行',
    async (op) => {
      vi.useFakeTimers()
      const a = document('ref-a', '![[ref-b]]\n')
      const b = document('ref-b', 'B-now\n')
      const c = document('other-c', 'C-now\n')
      io.documents.push(a, b, c)
      vi.spyOn(DocumentSession.prototype, 'hasHoverSourcePin').mockReturnValue(true)
      const open = fixture()
      const page = open(a)
      const ref = { panelSessionId: page.sessionId, panelDocUri: a.uri.toString(), fsPath: b.uri.fsPath }
      page.send({ kind: 'refEdit.bind', ...ref, occurrence: 'occ-hist', reqId: 1 })
      await vi.waitFor(() => expect(page.sent.some((m) => m.kind === 'refEdit.push' && m.message.kind === 'init')).toBe(true))
      const pushed = page.sent.find((m) => m.kind === 'refEdit.push' && m.message.kind === 'init')!
      if (pushed.kind !== 'refEdit.push') throw new Error('缺少 init')

      const aTab = { input: new vscode.TabInputCustom(a.uri, 'onegayi.vsidian.editor') }
      const bTab = { input: new vscode.TabInputText(b.uri) }
      const cTab = { input: new vscode.TabInputText(c.uri) }
      const otherBTab = { input: new vscode.TabInputText(b.uri) }
      const tabs: Array<{ input: vscode.TabInputCustom | vscode.TabInputText }> = [aTab, cTab]
      const { activeTabGroup } = vscode.window.tabGroups
      const bEditor = { document: b, viewColumn: 1 }
      const cEditor = { document: c, viewColumn: 1 }
      let activation: ReturnType<typeof gate<void>> | undefined
      page.panel.viewColumn = 1
      Object.assign(activeTabGroup, { tabs, activeTab: aTab, viewColumn: 1 })
      Object.assign(vscode.window.tabGroups, { all: [activeTabGroup] })
      io.showTextDocument.mockImplementation(async (doc: vscode.TextDocument) => {
        if (doc === b) {
          if (!tabs.includes(bTab)) tabs.push(bTab)
          Object.assign(activeTabGroup, { activeTab: bTab })
          Object.assign(vscode.window, { activeTextEditor: bEditor })
          page.show(false)
          await activation?.promise
          return bEditor
        }
      })
      io.closeTab.mockImplementation(async (tab: typeof bTab) => {
        if (tab === bTab) tabs.splice(tabs.indexOf(bTab), 1)
        return true
      })
      const executedOn: string[] = []
      let focusTarget: string | undefined
      let nativeOutcome: 'edited' | 'throw' | 'no-change' = 'edited'
      const onHistoryApplied = vi.spyOn(WikilinkBlockIdCoordinator.prototype, 'onHistoryApplied')
      io.execute.mockImplementation(async (command: string, uri?: vscode.Uri) => {
        if (command === 'workbench.action.focusActiveEditorGroup') {
          const cur = activeTabGroup.activeTab?.input
          focusTarget = cur instanceof vscode.TabInputText ? cur.uri.toString() : undefined
        } else if (command === op) {
          executedOn.push(focusTarget ?? 'workbench-input')
          if (nativeOutcome === 'throw') throw new Error('原生历史命令失败')
          if (nativeOutcome === 'no-change') return
          if (focusTarget === c.uri.toString()) applyDocChange(c, { rangeOffset: 0, rangeLength: 5, text: 'C-bad' })
          if (focusTarget === b.uri.toString()) {
            // 一笔 B 原生历史可以合法地同时撤回/重做另一个资源。
            applyDocChange(b, { rangeOffset: 0, rangeLength: 5, text: `B-${op}` })
            applyDocChange(a, { rangeOffset: a.getText().length, rangeLength: 0, text: '原子\n' })
          }
        } else if (command === 'vscode.openWith' && uri?.toString() === a.uri.toString()) {
          Object.assign(activeTabGroup, { activeTab: aTab })
          Object.assign(vscode.window, { activeTextEditor: undefined })
          page.show(true)
        }
      })
      const request = () => page.send({ kind: 'refEdit.message', ...ref, portId: pushed.portId,
        message: { kind: 'history.request', op } })

      // 1) 负向：showTextDocument 尚未返回时用户切 C → 不执行历史、不抢回焦点。
      activation = gate()
      request()
      await vi.waitFor(() => expect(activeTabGroup.activeTab).toBe(bTab))
      expect(activeTabGroup.activeTab).toBe(bTab)
      Object.assign(activeTabGroup, { activeTab: cTab })
      Object.assign(vscode.window, { activeTextEditor: cEditor })
      // 等待期间新增的 B 副本不属于本次激活，不能因同 URI 被扫掉。
      Object.assign(vscode.window.tabGroups, { all: [activeTabGroup, { viewColumn: 2, tabs: [otherBTab] }] })
      activation.resolve()
      activation = undefined
      await vi.advanceTimersByTimeAsync(400)
      expect(executedOn).toEqual([])
      expect(c.getText()).toBe('C-now\n')
      expect(b.getText()).toBe('B-now\n')
      expect(activeTabGroup.activeTab).toBe(cTab)
      expect(io.execute).not.toHaveBeenCalledWith('vscode.openWith', a.uri, 'onegayi.vsidian.editor', 1)
      expect(io.execute).not.toHaveBeenCalledWith('workbench.action.closeActiveEditor')
      expect(io.closeTab).not.toHaveBeenCalled() // 激活返回前已切走，宿主不能确认临时标签归属

      // 活动 tab 与活动文本编辑器可能分开同步，不能从其一推断另一个的归属。
      for (const activeTextEditor of [undefined, { document: b, viewColumn: 2 }]) {
        Object.assign(activeTabGroup, { activeTab: aTab })
        page.show(true)
        activation = gate()
        request()
        await vi.waitFor(() => expect(activeTabGroup.activeTab).toBe(bTab))
        Object.assign(vscode.window, { activeTextEditor })
        activation.resolve()
        activation = undefined
        await vi.advanceTimersByTimeAsync(400)
        expect(executedOn).toEqual([])
        expect(activeTabGroup.activeTab).toBe(bTab)
        expect(io.closeTab).not.toHaveBeenCalled() // 不关闭归属不明的活动 B
      }

      // 2) 正向：B 的标签已在前台，实际焦点还在工作台输入框 → 先聚焦 B 再执行并回 A。
      Object.assign(activeTabGroup, { activeTab: aTab })
      page.show(true)
      request()
      await vi.advanceTimersByTimeAsync(400)
      expect(executedOn).toEqual([b.uri.toString()])
      expect(b.getText()).toBe(`B-${op}\n`)
      expect(a.getText()).toBe('![[ref-b]]\n原子\n')
      expect(c.getText()).toBe('C-now\n')
      expect(activeTabGroup.activeTab).toBe(aTab)
      expect(onHistoryApplied).toHaveBeenCalledExactlyOnceWith(b.uri.toString(), op)

      // 命令失败被工作台吞下，或正常结束但空栈不推进版本，都不是 B 的已应用历史。
      const before = b.version
      for (const outcome of ['throw', 'no-change'] as const) {
        nativeOutcome = outcome
        onHistoryApplied.mockClear()
        request()
        await vi.advanceTimersByTimeAsync(0)
        expect(activeTabGroup.activeTab).toBe(aTab)
        expect(b.version).toBe(before)
        expect(onHistoryApplied).not.toHaveBeenCalled()
      }
      expect(executedOn).toEqual(Array(3).fill(b.uri.toString()))
    },
  )

  it.each(['undo', 'redo'] as const)(
    'vsidianPR738-004：嵌入组历史 %s 激活时或步间切 C 中止，正常执行时保护 A 不休眠',
    async (op) => {
      vi.useFakeTimers()
      const a = document('grp-a', '![[grp-b]]\n')
      const b = document('grp-b', 'B2\n')
      const c = document('grp-c', 'C0\n')
      const d = document('grp-unready')
      io.documents.push(a, b, c, d)
      vi.spyOn(DocumentSession.prototype, 'hasHoverSourcePin').mockReturnValue(true)
      const open = fixture()
      const page = open(a)
      const ref = { panelSessionId: page.sessionId, panelDocUri: a.uri.toString(), fsPath: b.uri.fsPath }
      page.send({ kind: 'refEdit.bind', ...ref, occurrence: 'occ-grp', reqId: 1 })
      await vi.waitFor(() => expect(page.sent.some((m) => m.kind === 'refEdit.push' && m.message.kind === 'init')).toBe(true))

      const aTab = { input: new vscode.TabInputCustom(a.uri, 'onegayi.vsidian.editor') }
      const bTab = { input: new vscode.TabInputText(b.uri) }
      const cTab = { input: new vscode.TabInputText(c.uri) }
      const bEditor = { document: b, viewColumn: 1 }
      const cEditor = { document: c, viewColumn: 1 }
      let activation: ReturnType<typeof gate<void>> | undefined
      page.panel.viewColumn = 1
      const tabs: Array<{ input: vscode.TabInputCustom | vscode.TabInputText }> = [aTab, cTab]
      const { activeTabGroup } = vscode.window.tabGroups
      Object.assign(activeTabGroup, { tabs, activeTab: aTab, viewColumn: 1 })
      Object.assign(vscode.window.tabGroups, { all: [activeTabGroup] })
      let previousPage: ReturnType<typeof fakePanel> | undefined
      io.showTextDocument.mockImplementation(async (doc: vscode.TextDocument) => {
        if (doc === b) {
          if (!tabs.includes(bTab)) tabs.push(bTab)
          Object.assign(activeTabGroup, { activeTab: bTab })
          Object.assign(vscode.window, { activeTextEditor: bEditor })
          page.show(false)
          // 若 A 未受组历史宿主保护，默认关闭保活会在隐藏时发探针并休眠释放 refPorts
          page.ack()
          previousPage?.show(false)
          previousPage?.ack()
          await activation?.promise
          return bEditor
        }
      })
      let switchAfterFirstStep = false
      let failingChild: string | undefined
      const executedOn: string[] = []
      io.execute.mockImplementation(async (command: string, uri?: vscode.Uri) => {
        if (command === failingChild) throw new Error('工作台子命令失败')
        if (command === op) {
          const cur = activeTabGroup.activeTab?.input
          const targetUri = cur instanceof vscode.TabInputText ? cur.uri.toString() : 'other'
          executedOn.push(targetUri)
          if (targetUri === c.uri.toString()) {
            applyDocChange(c, { rangeOffset: 0, rangeLength: 2, text: 'CX' })
          } else if (targetUri === b.uri.toString()) {
            applyDocChange(b, { rangeOffset: 0, rangeLength: 0, text: `${op[0]}:` })
            if (switchAfterFirstStep) {
              switchAfterFirstStep = false
              Object.assign(activeTabGroup, { activeTab: cTab })
              Object.assign(vscode.window, { activeTextEditor: cEditor })
            }
          }
        } else if (command === 'vscode.openWith' && uri?.toString() === a.uri.toString()) {
          Object.assign(activeTabGroup, { activeTab: aTab })
          Object.assign(vscode.window, { activeTextEditor: undefined })
          page.show(true)
        }
      })
      const runGroup = io.commands.get('onegayi.vsidian._test.addonHistory.t03GroupHistory')!

      // 1) 激活未返回时切到 C → 中止（0 步、route-unavailable），A 全程受保护。
      activation = gate()
      const pWaitCut = runGroup(b.uri.toString(), op, 2, a.uri.toString()) as Promise<{ executedSteps: number; aborted?: string }>
      await vi.waitFor(() => expect(activeTabGroup.activeTab).toBe(bTab))
      expect(stat(a)?.state).toBe('retained')
      expect(page.probe()).toBeUndefined()
      Object.assign(activeTabGroup, { activeTab: cTab })
      Object.assign(vscode.window, { activeTextEditor: cEditor })
      activation.resolve()
      activation = undefined
      await vi.advanceTimersByTimeAsync(400)
      expect(await pWaitCut).toEqual({ executedSteps: 0, aborted: 'route-unavailable' })
      expect(executedOn).toEqual([])
      expect(c.getText()).toBe('C0\n')
      expect(activeTabGroup.activeTab).toBe(cTab)
      expect(io.execute).not.toHaveBeenCalledWith('workbench.action.closeActiveEditor')

      // 2) 回到 A，第 1 步落定后切到 C → 第 2 步开始前检出失配中止，不改 C、不抢回焦点
      Object.assign(activeTabGroup, { activeTab: aTab })
      page.show(true)
      switchAfterFirstStep = true
      const pMidCut = runGroup(b.uri.toString(), op, 2, a.uri.toString()) as Promise<{ executedSteps: number; aborted?: string }>
      await vi.advanceTimersByTimeAsync(500)
      expect(await pMidCut).toEqual({ executedSteps: 1, aborted: 'route-unavailable' })
      expect(executedOn).toEqual([b.uri.toString()])
      expect(c.getText()).toBe('C0\n')
      expect(activeTabGroup.activeTab).toBe(cTab)

      // 3) 正向对照：回到 A 且 B 稳定在前台 → 保护 A 不休眠、两步全成、回到 A 后端口仍在
      Object.assign(activeTabGroup, { activeTab: aTab })
      page.show(true)
      executedOn.length = 0
      const pOk = runGroup(b.uri.toString(), op, 2, a.uri.toString()) as Promise<{ executedSteps: number; aborted?: string }>
      await vi.advanceTimersByTimeAsync(500)
      expect(await pOk).toEqual({ executedSteps: 2 })
      expect(executedOn).toEqual([b.uri.toString(), b.uri.toString()])
      expect(activeTabGroup.activeTab).toBe(aTab)
      expect(stat(a)?.state).toBe('visible')
      const portStats = io.commands.get('onegayi.vsidian._test.refPortStats')!() as { size: number }
      expect(portStats.size).toBe(1)

      // 来自 A 的排队操作若遇到尚未 ready 的活动面板 D，不应主动将其隐藏。
      previousPage = open(d, false)
      previousPage.panel.viewColumn = 1
      setActiveTab(d, 1)
      const dTab = activeTabGroup.activeTab
      io.showTextDocument.mockClear()
      const cold = runGroup(b.uri.toString(), op, 2, a.uri.toString())
      await vi.advanceTimersByTimeAsync(500)
      expect(await cold).toEqual({ executedSteps: 0, aborted: 'route-unavailable' })
      expect(io.showTextDocument).not.toHaveBeenCalled()
      expect(activeTabGroup.activeTab).toBe(dTab)

      // D 就绪后允许正常切换；实际隐藏的 D 和持有 B 端口的 A 都受保护。
      previousPage.ready()
      activation = gate()
      const distinct = runGroup(b.uri.toString(), op, 2, a.uri.toString())
      await vi.waitFor(() => expect(activeTabGroup.activeTab).toBe(bTab))
      expect(stat(a)?.state).toBe('retained')
      expect(stat(d)?.state).toBe('retained')
      expect(previousPage.probe()).toBeUndefined()
      activation.resolve()
      activation = undefined
      await vi.advanceTimersByTimeAsync(500)
      expect(await distinct).toEqual({ executedSteps: 2 })
      expect(activeTabGroup.activeTab).toBe(aTab)
      expect(previousPage.probe()).toBeDefined() // D 留在后台，路由结束后恢复预算判断

      // 聚焦或历史子命令异常时，runCommands 仍兑现但不会继续后续子命令。
      // 本组须立即停止，不把它当成已派发的空栈操作等 4 秒版本回流。
      const before = b.version
      for (const child of ['workbench.action.focusActiveEditorGroup', op]) {
        failingChild = child
        io.execute.mockClear()
        let report: unknown
        void Promise.resolve(runGroup(b.uri.toString(), op, 2, a.uri.toString())).then((result) => { report = result })
        await vi.waitFor(() => expect(report).toEqual({ executedSteps: 0 }), { timeout: 100 })
        expect(io.execute.mock.calls.filter(([cmd]) => cmd === op)).toHaveLength(child === op ? 1 : 0)
        expect(b.version).toBe(before)
        expect(activeTabGroup.activeTab).toBe(aTab)
      }
    },
  )
})
