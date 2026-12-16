// PDF 导出模态预览竞态（PR #633 复审 R7 #007/#008）宿主级回归：
// 驱动真实 createPdfExportModal 控制流，只把浏览器会话与面板换成替身。
//  - #007：预览轮次在捕获 + 渲染两个 await 之后都必须按**发起时锁定**的
//    目标核对；渲染期间改选后迟到字节不得以新选择的身份发布，最新选择
//    仍要补发一轮；
//  - #008：单文档选区 → 升格批量（全文预览）→ 缩回选区，全文产物不得被
//    重标成选区指纹（否则导出的 PDF 越过选区边界）。
// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { dirname, resolve } from 'node:path'
import { PermissionService, type PermissionGrant } from '../../src/host/permissionService'
import { RendererReferences } from '../../src/host/rendererReferences'
import { AddonExportConverterService } from '../../src/host/addons/addonExportConverters'
import { prepareExportBatch } from '../../src/host/exportPreflight'
import { AddonCalloutService } from '../../src/host/addons/addonCalloutService'
import type { PdfExportPagePayload, PdfExportStyleSnapshot } from '../../src/shared/pdfExportPayload'

const { writeFileMock, showSaveDialogMock, showInformationMessageMock } = vi.hoisted(() => ({
  writeFileMock: vi.fn(async () => undefined),
  showSaveDialogMock: vi.fn(),
  showInformationMessageMock: vi.fn(async () => undefined),
}))

vi.mock('vscode', () => {
  const uri = (p: string) => ({
    scheme: 'file',
    path: p.replace(/\\/g, '/'),
    fsPath: p,
    toString: () => `file:///${p.replace(/\\/g, '/')}`,
    with: (next: { path: string }) => uri(next.path),
  })
  return {
    Uri: {
      file: uri,
      parse: (s: string) => uri(decodeURIComponent(s.replace(/^file:\/*/, ''))),
      joinPath: (base: { path: string }, ...segments: string[]) => uri([base.path.replace(/\/$/, ''), ...segments].join('/')),
    },
    ViewColumn: { Active: -1 },
    ColorThemeKind: { Light: 1, Dark: 2, HighContrast: 3, HighContrastLight: 4 },
    FileType: { File: 1, Directory: 2 },
    FileSystemError: class FileSystemError extends Error {
      code: string
      constructor(message: string, code = 'FileExists') {
        super(message)
        this.code = code
      }
    },
    env: { remoteName: undefined },
    commands: { executeCommand: vi.fn(async () => undefined) },
    workspace: {
      workspaceFolders: [],
      fs: {
        writeFile: writeFileMock,
        createDirectory: vi.fn(async () => undefined),
        delete: vi.fn(async () => undefined),
        rename: vi.fn(async () => undefined),
        stat: vi.fn(async () => ({ type: 1 })),
        readDirectory: vi.fn(async () => []),
        readFile: vi.fn(async () => new Uint8Array()),
      },
      getConfiguration: () => ({ get: () => undefined }),
    },
    window: {
      showSaveDialog: showSaveDialogMock,
      showOpenDialog: vi.fn(),
      showInformationMessage: showInformationMessageMock,
      showWarningMessage: vi.fn(async () => undefined),
      showErrorMessage: vi.fn(async () => undefined),
      activeColorTheme: { kind: 2 },
      createWebviewPanel: vi.fn(),
    },
  }
})

const { resolveExportBrowserMock, createSessionMock, sessionState } = vi.hoisted(() => {
  const state = {
    /** 每次 renderPage 收到的 payload（按调用序）：text 用于区分是哪一篇 */
    renders: [] as Array<{ fragments?: unknown; text?: string; style: PdfExportStyleSnapshot }>,
    /** renderPage 屏障：resolve 前挂起 */
    gates: [] as Array<() => void>,
    /** 是否自动放行（缺省 true；false 时需手动 resolve） */
    autoRelease: true,
    /** 每次 finalizePrint 产出的字节（按调用序）——与 renders 同序配对 */
    printed: [] as string[],
    /** 当前在渲染的序号（finalizePrint 取它作为产物标记） */
    current: -1,
  }
  return {
    sessionState: state,
    resolveExportBrowserMock: vi.fn(async () => ({
      ok: true as const,
      browser: { kind: 'chrome' as const, executablePath: '/fake/chrome' },
    })),
    createSessionMock: vi.fn((_path: string, hooks: {
      onPageAssembled?: (html: string) => void
      onPageSnapshot?: (pngBase64: string) => void
    }) => {
      let index = -1
      return {
        async renderPage(input: { payload: PdfExportPagePayload }) {
          index = state.renders.length
          state.current = index
          state.renders.push({ text: input.payload.docs[0]?.text, fragments: input.payload.fragments, style: input.payload.style })
          if (!state.autoRelease) {
            await new Promise<void>((resolve) => state.gates.push(resolve))
          }
          hooks.onPageAssembled?.('<svg/>')
          hooks.onPageSnapshot?.('snapshot')
          return { ready: true, readyState: 'complete', failures: [], headings: [] }
        },
        async finalizePrint() {
          // 产物字节携带该轮正文，便于断言「发布的字节属于哪一篇」
          const text = state.renders[index]?.text ?? 'unknown'
          state.printed.push(text)
          return {
            bytes: Buffer.from(`%PDF-1.4 ${text}`),
            bookmarks: { written: false, total: 0, skipped: 0, reason: 'disabled' },
          }
        },
        cancel() {},
        dispose() {},
      }
    }),
  }
})

vi.mock('../../src/host/pdfExport/browserFind', async () => {
  const actual = await vi.importActual<typeof import('../../src/host/pdfExport/browserFind')>(
    '../../src/host/pdfExport/browserFind',
  )
  return { ...actual, resolveExportBrowser: resolveExportBrowserMock }
})

vi.mock('../../src/host/pdfExport/pdfExportSession', () => ({
  createBrowserExportSession: createSessionMock,
}))

import { createPdfExportModal, type PdfExportDocumentSource } from '../../src/host/pdfExport/pdfExportModal'

const BARRIER_MS = 50

/** 可观测的面板替身（记录宿主 → webview 的消息，供代次/目标断言） */
function makePanel(): {
  panel: {
    webview: {
      html: string
      cspSource: string
      asWebviewUri: (u: { toString(): string }) => { toString(): string }
      onDidReceiveMessage: (cb: (m: unknown) => void) => { dispose(): void }
      postMessage: (m: unknown) => Promise<boolean>
    }
    onDidDispose: (cb: () => void) => { dispose(): void }
    reveal: () => void
    dispose: () => void
  }
  posts: Array<Record<string, unknown>>
} {
  const posts: Array<Record<string, unknown>> = []
  let onClose: (() => void) | undefined
  return {
    posts,
    panel: {
      webview: {
        html: '',
        cspSource: 'vscode-resource:',
        asWebviewUri: (u) => u,
        onDidReceiveMessage: () => ({ dispose() {} }),
        postMessage: async (m: unknown) => {
          posts.push(m as Record<string, unknown>)
          return true
        },
      },
      onDidDispose: callback => { onClose = callback; return { dispose() { onClose = undefined } } },
      reveal: () => undefined,
      dispose: () => onClose?.(),
    },
  }
}

const SETTINGS: Record<string, unknown> = {}

function makeSource(fsPath: string, text: string): PdfExportDocumentSource {
  return {
    uri: { scheme: 'file', fsPath, path: fsPath } as never,
    document: {
      getText: () => text,
      version: 1,
      uri: { scheme: 'file', fsPath, path: fsPath },
    } as never,
    session: { whenEditsSettled: async () => undefined } as never,
    readEmbedTarget: async () => ({ ok: false, reason: 'not-found' }) as never,
    requestStyleSnapshot: async () => null,
    snippetEntries: async () => [],
    readingBreaks: () => false,
  }
}

const flush = async (ms = BARRIER_MS): Promise<void> => {
  await new Promise((resolve) => setTimeout(resolve, ms))
}

function lastState(posts: Array<Record<string, unknown>>): {
  preview: { phase: string; generation: number; fingerprint?: string; batchItemId?: string }
  previewTarget?: { kind: string; fsPath?: string; doc?: { fragments?: unknown } }
  batch?: { items: Array<{ id: string }> }
  list?: { items: Array<{ id: string }>; selectedId?: string }
} {
  for (let i = posts.length - 1; i >= 0; i--) {
    if (posts[i]!['kind'] === 'pdfExportModal.state') {
      return posts[i] as never
    }
  }
  throw new Error('没有收到 state 消息')
}

beforeEach(() => {
  // 注入路径分支（message.paths / message.path）只在测试钩子下生效
  process.env.VSIDIAN_TEST_HOOKS = '1'
  writeFileMock.mockClear()
  showSaveDialogMock.mockReset()
  showInformationMessageMock.mockClear()
  sessionState.renders.length = 0
  sessionState.gates.length = 0
  sessionState.printed.length = 0
  sessionState.current = -1
  sessionState.autoRelease = true
  resolveExportBrowserMock.mockClear()
  createSessionMock.mockClear()
})

it('PDF 导出窗口把内置样式交给启动装载器，首读失败后仍能重取', async () => {
  const { panel } = makePanel()
  const vscode = await import('vscode')
  vi.mocked(vscode.window.createWebviewPanel).mockReturnValue(panel as never)
  const handle = createPdfExportModal({ extensionUri: vscode.Uri.file('/ext') } as never,
    () => SETTINGS as never, () => undefined, {
      outWebviewDir: '/ext/out', resolveResource: async () => ({ ok: false, reason: 'not-found' }),
      capturePdfBatchDoc: async () => ({ ok: false, reason: 'not-found' }),
      captureBatchWindowInput: async () => ({ style: null, snippets: [], breaks: false }),
    })
  try {
    handle.openBatch()
    const links = panel.webview.html.match(/<link\b[^>]*pdfExport\.css[^>]*>/g)
    expect(links).toHaveLength(1)
    expect(links?.[0]).toContain('rel="preload"')
    expect(links?.[0]).toContain('as="style"')
    expect(links?.[0]).toContain('data-vsidian-startup-style')
  } finally {
    handle.close()
  }
})

it.each(['document', 'batch', 'merge'])('#867 %s 在样式等待前固定生效的 Callout，刷新才取下一代', async mode => {
  const { panel } = makePanel()
  const vscode = await import('vscode')
  vi.mocked(vscode.window.createWebviewPanel).mockReturnValue(panel as never)
  const callouts = new AddonCalloutService()
  const first = { id: 'review', aliases: ['checkup'], color: '#df389e', icon: 'lucide-check' }
  const next = { ...first, color: '#123456', icon: 'lucide-flame' }
  callouts.register('a', first)
  callouts.register('b', next)
  const text = '> [!checkup]- 标题\n> 正文'
  // 模拟面板样式请求发出后，原来源被停用；批量/合并同时覆盖无面板的兜底。
  const capture = async () => {
    callouts.releaseAddon('a')
    return mode === 'document' ? { dark: false, vars: { '--h1-color': 'red' }, reading: {} } : null
  }
  const handle = createPdfExportModal({ extensionUri: vscode.Uri.file('/ext') } as never,
    () => SETTINGS as never, () => undefined, {
      outWebviewDir: '/ext/out', resolveResource: async () => ({ ok: false, reason: 'not-found' }),
      calloutSnapshot: () => callouts.snapshot(),
      capturePdfBatchDoc: async fsPath => ({
        ok: true, docName: 'A.md', capturedVersion: 1,
        payload: { docs: [{ fsPath, docName: 'A.md', text, version: 1 }], embeds: [], mediaEmbeds: [], embedFailures: [] },
      }),
      captureBatchWindowInput: async () => ({ style: await capture(), snippets: [], breaks: false }),
    })
  const refresh = () => handle.injectMessage({ kind: 'pdfExportModal.preview.refresh', params: {} })
  try {
    if (mode === 'document') {
      handle.open({ ...makeSource('/ws/A.md', text), requestStyleSnapshot: capture })
    } else {
      if (mode === 'merge') handle.openMerge()
      else handle.openBatch()
      handle.injectMessage({ kind: 'pdfExportModal.batch.addFiles', paths: ['/ws/A.md'] })
      await vi.waitFor(() => expect(handle.getInfo().batch?.items).toHaveLength(1))
      refresh()
    }
    await vi.waitFor(() => expect(handle.getInfo().preview.phase).toBe('ready'))
    expect(sessionState.renders[0]?.style.callouts?.sources).toEqual([{ ...first, addonId: 'a' }])
    expect(sessionState.renders[0]?.style.dark).toBe(mode !== 'document')
    const firstFingerprint = handle.getInfo().preview.fingerprint
    refresh()
    await vi.waitFor(() => expect(sessionState.renders).toHaveLength(2))
    expect(sessionState.renders[1]?.style.callouts?.sources).toEqual([{ ...next, addonId: 'b' }])
    await vi.waitFor(() => expect(handle.getInfo().preview.phase).toBe('ready'))
    expect(handle.getInfo().preview.fingerprint, '换源后不能复用旧字节').not.toBe(firstFingerprint)
    callouts.releaseAddon('b')
    expect(sessionState.renders[0]?.style.callouts?.selected).toEqual({ review: 'a' })
    expect(sessionState.renders[1]?.style.callouts?.selected).toEqual({ review: 'b' })
    if (mode === 'merge') {
      // 合并正式生成会重新准备窗口级输入；此时最后一个组件已撤回。
      handle.injectMessage({ kind: 'pdfExportModal.merge.run', params: {} })
      await vi.waitFor(() => expect(sessionState.renders).toHaveLength(3))
      expect(sessionState.renders[2]?.style.callouts).toBeUndefined()
    }
  } finally {
    handle.close()
  }
})

describe('#808 预览持有期间撤权', () => {
  async function open() {
    const { panel, posts } = makePanel()
    const vscode = await import('vscode')
    vi.mocked(vscode.window.createWebviewPanel).mockReturnValue(panel as never)
    const source = resolve('vault', 'A.md')
    const request = { source, operation: 'read' as const, target: resolve('outside.csv'), consumer: 'addon:chart' }
    let records: PermissionGrant[] = []
    const permissions = new PermissionService('machine', {
      read: () => records, write: async next => { records = next },
    }, () => undefined)
    const grant = await permissions.grant(request, 'file')
    expect(grant).toBeDefined()
    const watch = permissions.onChange.bind(permissions)
    let listeners = 0
    vi.spyOn(permissions, 'onChange').mockImplementation(callback => {
      const off = watch(callback)
      listeners++
      return () => { listeners--; off() }
    })
    const choose = vi.fn(async () => undefined)
    const services = { permissions, references: new RendererReferences(permissions, async () => undefined),
      rootOf: dirname, choose }
    const dispose = vi.fn()
    const converters = new AddonExportConverterService()
    const register = (addonId: string) => converters.registerAddonConverter(addonId, {
      id: 'plot', kind: 'code-fence', title: 'Plot', languages: ['plot'], formats: ['svg'],
      preflight: () => ({ reads: ['../outside.csv'] }),
      createSession: () => ({ dispose, convert: async () => ({ ok: true, format: 'svg', bytes: Buffer.from('<svg/>') }) }),
    })
    const registration = register('chart')
    const handle = createPdfExportModal({ extensionUri: { fsPath: '/ext', path: '/ext' } } as never,
      () => SETTINGS as never, () => undefined, {
        outWebviewDir: '/ext/out', resolveResource: async () => ({ ok: false, reason: 'not-found' }),
        capturePdfBatchDoc: async () => ({ ok: false, reason: 'not-found' }),
        captureBatchWindowInput: async () => ({ style: null, snippets: [], breaks: false }),
        graphics: { converters, prepare: (fences, options) => prepareExportBatch(services, fences, options) },
      })
    handle.open(makeSource(source, '~~~plot\n../outside.csv\n~~~'))
    await vi.waitFor(() => expect(handle.getInfo().preview.phase).toBe('ready'))
    expect(dispose).toHaveBeenCalledOnce()
    expect(handle.getInfo().preview.byteLength).toBeGreaterThan(0)
    const replay = () => {
      posts.length = 0
      handle.injectMessage({ kind: 'pdfExportModal.get' })
      return posts.filter(p => p.kind === 'pdfExportModal.previewArtifact')
    }
    return { handle, posts, permissions, request, grant: grant!, choose, dispose, replay, registration, register,
      listeners: () => listeners, revokeElsewhere: () => { records = [] } }
  }

  it('#807 转换会话结束后注销提供者，立即收回现有预览', async () => {
    const h = await open()
    expect(h.replay()).toHaveLength(1)
    h.registration.dispose()
    expect(h.handle.getInfo().preview).toMatchObject({ byteLength: 0, phase: 'idle' })
    expect(h.handle.getInfo()).toMatchObject({ lastHtml: undefined, lastSnapshot: undefined })
    expect(h.listeners()).toBe(0)
    expect(h.replay()).toHaveLength(0)
    h.handle.close()
  })

  it('#807 新提供者接管同一语言，原登记仍在也不向重挂页面重放旧图', async () => {
    const h = await open()
    const replacement = h.register('other')
    expect(h.replay()).toHaveLength(0)
    expect(h.handle.getInfo().preview.byteLength).toBe(0)
    expect(h.listeners()).toBe(0)
    replacement.dispose()
    expect(h.replay()).toHaveLength(0)
    h.handle.close()
  })

  it.each(['preview', 'export'])('%s 仍获准可重挂；撤权同步撤下缓存、禁止重挂和直接复用', async mode => {
    const h = await open()
    if (mode === 'export') {
      h.handle.injectMessage({ kind: 'pdfExportModal.run', params: {} })
      await vi.waitFor(() => expect(h.dispose).toHaveBeenCalledTimes(2))
      expect(h.handle.getInfo().phase).toBe('done')
      writeFileMock.mockClear()
    }
    const unrelated = await h.permissions.grant({ ...h.request, source: resolve('vault', 'B.md') }, 'file')
    await h.permissions.revoke(unrelated!)
    expect(h.replay()).toHaveLength(1)
    expect(h.handle.getInfo()).toMatchObject({ lastHtml: '<svg/>', lastSnapshot: 'snapshot' })
    const generation = h.handle.getInfo().preview.generation
    const revoking = h.permissions.revoke(h.grant)
    expect(h.handle.getInfo().preview.byteLength).toBe(0)
    expect(h.handle.getInfo()).toMatchObject({ lastHtml: undefined, lastSnapshot: undefined })
    expect(lastState(h.posts).preview.phase).toBe('idle')
    expect(lastState(h.posts).preview.generation).toBeGreaterThan(generation)
    await revoking
    expect(h.replay()).toHaveLength(0)
    h.handle.injectMessage({ kind: 'pdfExportModal.run', params: {} })
    await vi.waitFor(() => expect(h.handle.getInfo().phase).toBe('cancelled'))
    expect(h.choose).toHaveBeenCalledOnce()
    expect(writeFileMock).not.toHaveBeenCalled()
    expect(h.listeners()).toBe(0)
    h.handle.close()
  })

  it('其他窗口撤权后，重挂先复核，不发旧字节', async () => {
    const h = await open()
    h.revokeElsewhere()
    expect(h.replay()).toHaveLength(0)
    expect(h.handle.getInfo().preview.byteLength).toBe(0)
    h.handle.close()
    expect(h.listeners()).toBe(0)
  })

  it('未启用测试钩子时不在宿主保留整页 HTML 或截图', async () => {
    process.env.VSIDIAN_TEST_HOOKS = '0'
    const h = await open()
    expect(h.handle.getInfo()).toMatchObject({ lastHtml: undefined, lastSnapshot: undefined })
    h.handle.close()
  })

  it('刷新期间转换器在异步清理时撤权，迟到结果不会重新发布', async () => {
    const h = await open()
    h.posts.length = 0
    h.dispose.mockImplementationOnce(async () => { await h.permissions.revoke(h.grant) })
    h.handle.injectMessage({ kind: 'pdfExportModal.preview.refresh', params: {} })
    await vi.waitFor(() => expect(h.dispose).toHaveBeenCalledTimes(2))
    expect(h.posts.some(p => p.kind === 'pdfExportModal.previewArtifact')).toBe(false)
    expect(h.handle.getInfo().preview).toMatchObject({ byteLength: 0, busy: false, phase: 'idle' })
    expect(h.listeners()).toBe(0)
    h.handle.close()
  })

  it('刷新、关闭后只释放对应缓存的监听，转换器会话不跟随缓存驻留', async () => {
    const h = await open()
    expect(h.listeners()).toBe(1)
    h.handle.injectMessage({ kind: 'pdfExportModal.preview.refresh', params: {} })
    await vi.waitFor(() => expect(h.dispose).toHaveBeenCalledTimes(2))
    expect(h.listeners()).toBe(1)
    expect(h.replay()).toHaveLength(1)
    h.handle.close()
    expect(h.listeners()).toBe(0)
  })
})

describe('PDF 导出模态预览竞态（#007 渲染期改选）', () => {
  it('#808 窗口样式捕获中换清单，旧合并不得用新清单的文档发起预检', async () => {
    const { panel } = makePanel()
    const vscode = await import('vscode')
    vi.mocked(vscode.window.createWebviewPanel).mockReturnValue(panel as never)
    let finish!: () => void
    const capture = vi.fn(async () => ({ ok: false as const, reason: 'not-found' }))
    const handle = createPdfExportModal({ extensionUri: { fsPath: '/ext', path: '/ext' } } as never,
      () => SETTINGS as never, () => undefined, {
        outWebviewDir: '/ext/out', resolveResource: async () => ({ ok: false, reason: 'not-found' }),
        capturePdfBatchDoc: capture,
        captureBatchWindowInput: () => new Promise(resolve => {
          finish = () => resolve({ style: null, snippets: [], breaks: false })
        }),
      })
    const open = async (name: string) => {
      handle.openMerge()
      handle.injectMessage({ kind: 'pdfExportModal.batch.addFiles', paths: ['/ws/' + name] })
      await vi.waitFor(() => expect(handle.getInfo().batch?.items[0]?.relPath).toBe(name))
    }
    await open('A.md')
    handle.injectMessage({ kind: 'pdfExportModal.merge.run', params: {}, pageBreak: true })
    await open('B.md')
    finish()
    await flush()
    expect(capture).not.toHaveBeenCalled()
    expect(handle.getInfo().batch?.phase).toBe('editing')
    handle.close()
  })

  it('#808 后开的 B 已就绪时，较早 A 的迟到捕获不能改写固定输入或重新渲染', async () => {
    const { panel } = makePanel()
    const vscode = await import('vscode')
    vi.mocked(vscode.window.createWebviewPanel).mockReturnValue(panel as never)
    let finishStyle!: (style: null) => void
    const slow = { ...makeSource('/ws/A.md', 'OLD ![[stale]]'),
      requestStyleSnapshot: vi.fn(() => new Promise<null>(resolve => { finishStyle = resolve })) }
    const handle = createPdfExportModal({ extensionUri: { fsPath: '/ext', path: '/ext' } } as never,
      () => SETTINGS as never, () => undefined, {
        outWebviewDir: '/ext/out', resolveResource: async () => ({ ok: false, reason: 'not-found' }),
        capturePdfBatchDoc: async () => ({ ok: false, reason: 'not-found' }),
        captureBatchWindowInput: async () => ({ style: null, snippets: [], breaks: false }),
      })
    handle.open(slow)
    await vi.waitFor(() => expect(slow.requestStyleSnapshot).toHaveBeenCalledOnce())
    handle.open(makeSource('/ws/B.md', 'NEW'))
    await vi.waitFor(() => expect(handle.getInfo().preview.phase).toBe('ready'))
    finishStyle(null)
    await flush()
    expect(handle.getInfo()).toMatchObject({ docName: 'B.md', embedStats: { failures: 0 } })
    expect(sessionState.printed).toEqual(['NEW'])
    handle.close()
  })

  it('模态的打开设置消息请求直达「导出」分页', async () => {
    const { panel } = makePanel()
    const vscode = await import('vscode')
    vi.mocked(vscode.window.createWebviewPanel).mockReturnValue(panel as never)
    const openSettings = vi.fn()
    const handle = createPdfExportModal(
      { extensionUri: { fsPath: '/ext', path: '/ext' } } as never,
      () => SETTINGS as never,
      openSettings,
      {
        outWebviewDir: '/ext/out',
        resolveResource: async () => ({ ok: false, reason: 'not-found' }),
        capturePdfBatchDoc: async () => ({ ok: false, reason: 'not-found' }),
        captureBatchWindowInput: async () => ({ style: null, snippets: [], breaks: false }),
      },
    )
    handle.openBatch()
    try {
      handle.injectMessage({ kind: 'settings.open' })
      expect(openSettings).toHaveBeenCalledExactlyOnceWith('export')
    } finally {
      handle.close()
    }
  })

  it('固定输入读取在途时保护来源面板，读取落定后释放', async () => {
    const { panel } = makePanel()
    const vscode = await import('vscode')
    vi.mocked(vscode.window.createWebviewPanel).mockReturnValue(panel as never)
    const release = vi.fn()
    let finishStyle!: (style: null) => void
    const source = { ...makeSource('/ws/a.md', '正文'), protectPanel: vi.fn(() => release),
      requestStyleSnapshot: vi.fn(() => new Promise<null>((resolve) => { finishStyle = resolve })) }
    const handle = createPdfExportModal({ extensionUri: { fsPath: '/ext', path: '/ext' } } as never,
      () => SETTINGS as never, () => undefined, {
        outWebviewDir: '/ext/out', resolveResource: async () => ({ ok: false, reason: 'not-found' }),
        capturePdfBatchDoc: async () => ({ ok: false, reason: 'not-found' }),
        captureBatchWindowInput: async () => ({ style: null, snippets: [], breaks: false }),
      })
    handle.open(source)
    await vi.waitFor(() => expect(source.requestStyleSnapshot).toHaveBeenCalledTimes(1))
    expect(source.protectPanel).toHaveBeenCalledTimes(1)
    expect(release).not.toHaveBeenCalled()
    // #808：S1 正文与版本须一起固定，不把取样式期间的新版本 S2 标给旧围栏。
    Object.defineProperty(source.document, 'version', { value: 2 })
    finishStyle(null)
    await vi.waitFor(() => expect(release).toHaveBeenCalledTimes(1))
    expect(handle.getInfo().capturedVersion).toBe(1)
  })

  it('渲染在途改选后，迟到字节不以新选择发布，且最新选择补发一轮', async () => {
    const { panel, posts } = makePanel()
    const vscode = await import('vscode')
    vi.mocked(vscode.window.createWebviewPanel).mockReturnValue(panel as never)
    const handle = createPdfExportModal(
      { extensionUri: { fsPath: '/ext', path: '/ext' } } as never,
      () => SETTINGS as never,
      () => undefined,
      {
        outWebviewDir: '/ext/out',
        resolveResource: async () => ({ ok: false, reason: 'not-found' }),
        capturePdfBatchDoc: async (fsPath: string) => ({
          ok: true as const,
          docName: fsPath.split('/').pop() ?? fsPath,
          capturedVersion: 1,
          payload: {
            docs: [{
              fsPath,
              docName: fsPath.split('/').pop() ?? fsPath,
              text: fsPath.endsWith('a.md') ? 'FIRST-DOC' : 'SECOND-DOC',
              version: 1,
            }],
            embeds: [],
            mediaEmbeds: [],
            embedFailures: [],
          },
        }),
        captureBatchWindowInput: async () => ({ style: null, snippets: [], breaks: false }),
      },
    )
    handle.openBatch()
    handle.injectMessage({
      kind: 'pdfExportModal.batch.addFiles',
      paths: ['/ws/a.md', '/ws/b.md'],
    })
    await flush()
    const items = lastState(posts).batch!.items
    expect(items.length).toBe(2)

    // 两篇正文不同：产出的 PDF 字节带各自正文，可直接判定「发布的是哪一篇」
    sessionState.autoRelease = false
    // 第一轮：选第二条（b.md）→ 卡在渲染
    handle.injectMessage({ kind: 'pdfExportModal.preview.select', itemId: items[1]!.id, params: {} })
    await flush()
    expect(sessionState.renders.length, '第一轮应已进入渲染').toBe(1)
    expect(sessionState.renders[0]!.text).toContain('SECOND')
    // 渲染未放行时改选第一条（a.md）：本轮产物属于 b，不得以 a 的身份发布
    handle.injectMessage({ kind: 'pdfExportModal.preview.select', itemId: items[0]!.id, params: {} })
    await flush()
    // 放行第一轮；随后补发轮（a.md）自动放行
    sessionState.autoRelease = true
    for (const release of sessionState.gates.splice(0)) release()
    await flush(600)

    const state = lastState(posts)
    const target = state.previewTarget as { fsPath?: string } | undefined
    expect(target?.fsPath, '预览目标应为最后点击的条目').toBe('/ws/a.md')
    expect(state.preview.phase).toBe('ready')
    // 补发轮发生：a.md 被真正渲染过（旧实现直接幂等返回、不读 a）
    expect(sessionState.renders.length, '最后选择应补发一轮生成').toBe(2)
    expect(sessionState.renders[1]!.text).toContain('FIRST')

    // 回放宿主 → webview 的消息流，按视图的接受规则（代次与当前 state 配对）
    // 算出最终真正会被显示的那份字节。旧实现会把 b 的迟到字节以 a 的代次
    // 下发——终态虽被补发轮纠正，但期间用户看到的仍是 b（复审 007 的症状）。
    const displayed = replayDisplayedArtifacts(posts)
    expect(displayed.text, '最终显示的画面应属于最后点击的条目').toContain('FIRST')
    // 关键：不存在「目标是 a、下发字节却是 b」的中间态
    expect(displayed.mismatched, '不得把旧条目的字节以新目标的身份下发').toBe(false)

    // #627 A 已就绪，切 B 清掉画布，B 还在捕获窗口快照时又回到 A。
    // 宿主可以复用 A，但切换目标已释放 Webview 的旧 Blob，必须再次交付字节。
    posts.length = 0
    handle.injectMessage({ kind: 'pdfExportModal.preview.select', itemId: items[1]!.id, params: {} })
    handle.injectMessage({ kind: 'pdfExportModal.preview.select', itemId: items[0]!.id, params: {} })
    await vi.waitFor(() => expect(handle.getInfo().preview.busy).toBe(false))
    expect(lastState(posts).preview.phase).toBe('ready')
    expect(replayDisplayedArtifacts(posts).text).toContain('FIRST')
    handle.close()
  }, 30000)
})

/** 按 PdfExportModalView 的接受规则回放消息：只用「与最近一次 state 代次
 *  相符」的 artifact。返回最终显示的字节归属与该过程中是否出现错配。 */
function replayDisplayedArtifacts(posts: Array<Record<string, unknown>>): { text: string; mismatched: boolean } {
  let currentGen = -1
  let currentTargetFs: string | undefined
  let displayed = ''
  let mismatched = false
  for (const message of posts) {
    if (message['kind'] === 'pdfExportModal.state') {
      const preview = message['preview'] as { generation?: number } | undefined
      currentGen = typeof preview?.generation === 'number' ? preview.generation : -1
      const target = message['previewTarget'] as { fsPath?: string } | undefined
      currentTargetFs = target?.fsPath
      continue
    }
    if (message['kind'] !== 'pdfExportModal.previewArtifact') continue
    if (message['generation'] !== currentGen) continue // 视图丢弃迟到代次
    const base64 = message['base64'] as string
    const bytes = Buffer.from(base64, 'base64').toString('utf8')
    displayed = bytes
    // 该代次的目标是 a，但字节正文是 SECOND → 旧条目字节挂到了新目标下
    if (currentTargetFs === '/ws/a.md' && bytes.includes('SECOND')) mismatched = true
  }
  return { text: displayed, mismatched }
}

describe('PDF 导出模态预览竞态（#009 重挂载重推缓存）', () => {
  it('A 就绪 → 切 B 生成在途 → webview 重挂载：不得重发 A 的画面', async () => {
    const { panel, posts } = makePanel()
    const vscode = await import('vscode')
    vi.mocked(vscode.window.createWebviewPanel).mockReturnValue(panel as never)
    const handle = createPdfExportModal(
      { extensionUri: { fsPath: '/ext', path: '/ext' } } as never,
      () => SETTINGS as never,
      () => undefined,
      {
        outWebviewDir: '/ext/out',
        resolveResource: async () => ({ ok: false, reason: 'not-found' }),
        capturePdfBatchDoc: async (fsPath: string) => ({
          ok: true as const,
          docName: fsPath.split('/').pop() ?? fsPath,
          capturedVersion: 1,
          payload: {
            docs: [{
              fsPath,
              docName: fsPath.split('/').pop() ?? fsPath,
              text: fsPath.endsWith('a.md') ? 'FIRST-DOC' : 'SECOND-DOC',
              version: 1,
            }],
            embeds: [],
            mediaEmbeds: [],
            embedFailures: [],
          },
        }),
        captureBatchWindowInput: async () => ({ style: null, snippets: [], breaks: false }),
      },
    )
    handle.openBatch()
    handle.injectMessage({ kind: 'pdfExportModal.batch.addFiles', paths: ['/ws/a.md', '/ws/b.md'] })
    await flush()
    const items = lastState(posts).batch!.items

    // 先把 a 预览做到 ready
    handle.injectMessage({ kind: 'pdfExportModal.preview.select', itemId: items[0]!.id, params: {} })
    await flush(400)
    expect(lastState(posts).preview.phase).toBe('ready')

    // 切到 b 并卡在渲染（生成在途）
    sessionState.autoRelease = false
    handle.injectMessage({ kind: 'pdfExportModal.preview.select', itemId: items[1]!.id, params: {} })
    await flush()
    expect(lastState(posts).preview.phase).toBe('generating')

    // 模拟 webview 重挂载：启动时发 pdfExportModal.get
    posts.length = 0
    handle.injectMessage({ kind: 'pdfExportModal.get' })
    await flush()

    const state = lastState(posts)
    expect((state.previewTarget as { fsPath?: string } | undefined)?.fsPath).toBe('/ws/b.md')
    // 关键：不得把 a 的历史缓存当作 b 的画面重发
    const artifactsAfterGet = posts.filter((m) => m['kind'] === 'pdfExportModal.previewArtifact')
    for (const artifact of artifactsAfterGet) {
      const bytes = Buffer.from(artifact['base64'] as string, 'base64').toString('utf8')
      expect(bytes, '重挂载不得重发异目标的历史缓存').not.toContain('FIRST')
    }

    // 放行 b：最终画面才是 b
    sessionState.autoRelease = true
    for (const release of sessionState.gates.splice(0)) release()
    await flush(600)
    const settled = lastState(posts)
    expect(settled.preview.phase).toBe('ready')
    expect(sessionState.printed[sessionState.printed.length - 1]).toContain('SECOND')
  }, 30000)
})

describe('PDF 导出模态预览竞态（#008 选区往返）', () => {
  it('选区 → 升格批量 → 缩回选区：不得复用全文产物', async () => {
    const { panel, posts } = makePanel()
    const vscode = await import('vscode')
    vi.mocked(vscode.window.createWebviewPanel).mockReturnValue(panel as never)
    const handle = createPdfExportModal(
      { extensionUri: { fsPath: '/ext', path: '/ext' } } as never,
      () => SETTINGS as never,
      () => undefined,
      {
        outWebviewDir: '/ext/out',
        resolveResource: async () => ({ ok: false, reason: 'not-found' }),
        capturePdfBatchDoc: async (fsPath: string) => ({
          ok: true as const,
          docName: fsPath.split('/').pop() ?? fsPath,
          capturedVersion: 1,
          payload: {
            docs: [{ fsPath, docName: fsPath.split('/').pop() ?? fsPath, text: 'BODY', version: 1 }],
            embeds: [],
            mediaEmbeds: [],
            embedFailures: [],
          },
        }),
        captureBatchWindowInput: async () => ({ style: null, snippets: [], breaks: false }),
      },
    )
    // 选区 0..5（"FIRST"）
    handle.open(makeSource('/ws/a.md', 'FIRSTOUTSIDE'), [{ from: 0, to: 5 }])
    await flush(400)
    const opened = lastState(posts)
    expect(opened.previewTarget?.doc?.fragments, '选区导出首轮应带片段').toBeDefined()

    handle.injectMessage({ kind: 'pdfExportModal.batch.addFiles', paths: ['/ws/b.md'] })
    await flush(400)
    // 升格后点首条（当前文档）出全文预览
    const batchState = lastState(posts)
    const docItemId = batchState.batch!.items[0]!.id
    handle.injectMessage({ kind: 'pdfExportModal.preview.select', itemId: docItemId, params: {} })
    await flush(600)
    const fullPreview = lastState(posts)
    expect(fullPreview.previewTarget?.doc?.fragments, '升格后应出全文预览').toBeUndefined()

    // 删除 B → 缩回选区语义
    handle.injectMessage({ kind: 'pdfExportModal.batch.remove', id: batchState.batch!.items[1]!.id })
    await flush(600)
    const demoted = lastState(posts)
    expect(demoted.batch, '删到只剩当前文档应缩回单文档').toBeUndefined()
    expect(demoted.list?.items.length).toBe(1)
    // 关键：目标已带片段，则不得沿用全文产物（指纹必须失配 → 重新生成）
    const fragments = demoted.previewTarget?.doc?.fragments as unknown
    expect(fragments, '缩回后目标应恢复选区片段').toBeDefined()
    const lastRender = sessionState.renders[sessionState.renders.length - 1]!
    expect(lastRender.fragments, '新一轮渲染必须是选区片段而不是全文').toBeDefined()
  }, 30000)
})
