// 附加组件设置页接线契约（#579）：市场搜索入口必须以 @tag: 修饰符查询
// vsidian-addon——package.json 的 keywords 上架 Marketplace 后被索引为
// tag，@keyword: 不是 workbench.extensions.search 的合法修饰符（整串被当
// 字面文本搜索，结果恒为空）。经 vi.mock('vscode') 装配真实
// createAddonWiring，钉住 openSearch 传给宿主命令的查询串。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtemp, mkdir, readFile, rename, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { platform, tmpdir } from 'node:os'
import { join } from 'node:path'
import { sha256Hex } from '../../src/host/runtimeResourceService'
import type { AddonResourceManager, AddonResourceReader, AddonResourceState } from '../../src/shared/addonRuntimeResources'

const vscodeMock = vi.hoisted(() => ({
  env: { remoteName: undefined as string | undefined },
  getExtension: vi.fn(),
  open: vi.fn(), save: vi.fn(), warn: vi.fn(),
  resourceReads: vi.fn(),
  watchers: new Set<() => void>(),
  commands: {
    registerCommand: vi.fn(() => ({ dispose: () => {} })),
    executeCommand: vi.fn((_command: string, _arg?: unknown) => Promise.resolve()),
  },
}))

vi.mock('node:os', { spy: true })
vi.mock('vscode', () => {
  const fakeUri = (path: string) => ({
    scheme: 'file',
    path,
    fsPath: path,
    toString: () => `file://${path}`,
  })
  return {
    env: vscodeMock.env,
    commands: vscodeMock.commands,
    window: {
      showOpenDialog: vscodeMock.open,
      showSaveDialog: vscodeMock.save,
      showWarningMessage: vscodeMock.warn,
      createOutputChannel: () => ({ appendLine: () => {}, show: () => {}, dispose: () => {} }),
      onDidChangeActiveColorTheme: () => ({ dispose: () => {} }),
      activeColorTheme: { kind: 1 },
    },
    ColorThemeKind: { Light: 1, Dark: 2, HighContrast: 3, HighContrastLight: 4 },
    workspace: {
      workspaceFolders: undefined,
      workspaceFile: undefined,
      fs: {
        readFile: ({ fsPath }: { fsPath: string }) => {
          vscodeMock.resourceReads(fsPath)
          return readFile(fsPath)
        },
        writeFile: ({ fsPath }: { fsPath: string }, data: Uint8Array) => writeFile(fsPath, data),
        delete: ({ fsPath }: { fsPath: string }) => rm(fsPath, { recursive: true }),
        stat: async ({ fsPath }: { fsPath: string }) => stat(fsPath).catch(error => {
          if (error.code === 'ENOENT') error.code = 'FileNotFound'
          throw error
        }),
        rename: (from: { fsPath: string }, to: { fsPath: string }) => rename(from.fsPath, to.fsPath),
        readDirectory: async () => [],
        createDirectory: ({ fsPath }: { fsPath: string }) => mkdir(fsPath, { recursive: true }),
      },
      createFileSystemWatcher: () => {
        const callbacks = new Set<() => void>()
        const listen = (fn: () => void) => { callbacks.add(fn); vscodeMock.watchers.add(fn) }
        return {
          onDidCreate: listen, onDidChange: listen, onDidDelete: listen,
          dispose: () => callbacks.forEach(fn => vscodeMock.watchers.delete(fn)),
        }
      },
    },
    RelativePattern: class {
      constructor(public base: unknown, public pattern: string) {}
    },
    Uri: {
      joinPath: (base: { path: string }, ...parts: string[]) => fakeUri([base.path, ...parts].join('/')),
      file: (path: string) => fakeUri(path),
    },
    extensions: {
      getExtension: vscodeMock.getExtension,
      all: [],
      onDidChange: () => ({ dispose: () => {} }),
    },
  }
})

import { createAddonWiring } from '../../src/host/addons/addonWiring'
import { AddonRuntime } from '../../src/host/addons/addonRuntime'
import { SettingsService, type SettingsStorage } from '../../src/host/settingsService'
import { PRODUCTION_SETTING_DEFINITIONS } from '../../src/shared/settings'
import type { AddonChannelOutcome, AddonPageDirective } from '../../src/shared/addonPage'
import type { AddonToolManager, ToolReply } from '../../src/shared/addonTools'
import { isHostToWebview } from '../../src/shared/protocol'

function memoryStorage(): SettingsStorage {
  const map = new Map<string, unknown>()
  return {
    get: <T>(key: string) => map.get(key) as T | undefined,
    update: async (key: string, value: unknown) => { map.set(key, value) },
  }
}

/** 构造真实 wiring：context 用内存 Memento 假件，hostSettings 用真实服务 */
function makeWiring(root = '/test/storage', storageScheme = 'file', authority = '', settings = new SettingsService(memoryStorage())) {
  const memento = () => {
    const map = new Map<string, unknown>()
    return { get: (key: string) => map.get(key), update: async (key: string, value: unknown) => { map.set(key, value) } }
  }
  const context = {
    subscriptions: [] as Array<{ dispose(): void }>,
    globalState: memento(),
    workspaceState: memento(),
    globalStorageUri: { scheme: storageScheme, authority, path: root, fsPath: root, toString: () => storageScheme + '://' + authority + root },
    extensionUri: { scheme: 'file', path: '/test/ext', fsPath: '/test/ext', toString: () => 'file:///test/ext' },
  }
  return createAddonWiring(context as never, settings)
}

it('图表首选保存失败后，灯牌和正文提供者都按回读值对账', async () => {
  const addonId = 'fixture.themes'
  vscodeMock.getExtension.mockImplementation((id: string) => id === addonId ? {
    id, extensionUri: { fsPath: '/addons/themes' },
    packageJSON: { vsidianAddon: { manifestVersion: 1, api: '^1.7.0' } },
  } : undefined)
  let preferred = 'default'
  const settings = new SettingsService({
    get: <T>() => ({ 'appearance.theme': preferred }) as T, update: async () => {},
  }, PRODUCTION_SETTING_DEFINITIONS)
  const wiring = makeWiring(undefined, undefined, undefined, settings)
  const editor = vi.fn(async (_message: unknown) => true)
  const page = vi.fn(async (_message: unknown) => true)
  const panel = { postMessage: editor } as never
  try {
    const ids = ['aqua', 'river']
    const result = wiring.exports.registerAddon({ id: addonId }, {
      enable(ctx) {
        ctx.themes.register(ids.map(id => ({ themeId: id, rendererId: id, label: id, languages: ['mermaid'] })))
      },
    })
    expect(result.ok).toBe(true)
    wiring.page.attachSettingsPanel({ postMessage: page } as never)
    wiring.editorBridge.handlePanelMessage('one', panel, { kind: 'addonPage.ready' }, () => true)
    wiring.editorBridge.handlePanelMessage('one', panel, { kind: 'addonRenderers.registered', payload: {
      addonId, providers: ids.map(id => ({ rendererId: id, label: id, languages: ['mermaid'], modes: ['reading'], exportFormats: [] })),
    } }, () => true)
    const effective = () => editor.mock.calls.map(([m]) => m).filter(isHostToWebview)
      .filter(m => m.kind === 'addonRenderers.table').at(-1)?.table.languages.find(l => l.language === 'mermaid')?.effective
    expect(effective()).toBe('builtin')
    for (preferred of ['default', addonId + '/river']) {
      wiring.page.refreshThemeSelection()
      expect(page).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'addons.themesState', preferred }))
      expect(effective()).toBe(preferred === 'default' ? 'builtin' : preferred)
    }
  } finally {
    wiring.dispose()
    vscodeMock.getExtension.mockReset()
  }
})

it('宿主导出服务能使用公开 enable 上下文登记的同一批转换器', async () => {
  const addonId = 'fixture.converter'
  vscodeMock.getExtension.mockImplementation((id: string) => id === addonId ? {
    id, extensionUri: { fsPath: '/addons/converter' },
    packageJSON: { vsidianAddon: { manifestVersion: 1, api: '^1.7.0' } },
  } : undefined)
  const wiring = makeWiring()
  try {
    const result = wiring.exports.registerAddon({ id: addonId }, {
      enable(context) {
        context.exportConverters.register({
          id: 'fixture', title: 'Fixture diagrams', kind: 'code-fence', languages: ['fixture'], formats: ['svg'],
          createSession: () => ({
            convert: async () => ({ ok: true, format: 'svg', bytes: new Uint8Array([1]) }),
            dispose() {},
          }),
        })
      },
    })
    expect(result.ok).toBe(true)
    const pool = wiring.exportConverters.createExecutionPool({ signal: new AbortController().signal })
    const request = {
      target: { kind: 'code-fence', language: 'fixture', info: 'fixture', source: 'A--B', notePath: '/vault/a.md' },
      format: 'svg', theme: 'light',
    } as const
    try {
      expect(await pool.convert(request)).toEqual({ ok: true, format: 'svg', bytes: new Uint8Array([1]), converterId: 'fixture', providerKey: expect.any(String) })
      result.dispose?.()
      expect(await pool.convert(request)).toBeUndefined()
    } finally {
      await pool.dispose()
    }
  } finally {
    wiring.dispose()
    vscodeMock.getExtension.mockReset()
  }
})

describe('附加组件设置页接线：市场搜索查询串（#579）', () => {
  beforeEach(() => vscodeMock.commands.executeCommand.mockClear())

  it('openSearch 以 @tag:"vsidian-addon" 调用 workbench.extensions.search', () => {
    makeWiring().page.openSearch()
    expect(vscodeMock.commands.executeCommand).toHaveBeenCalledWith(
      'workbench.extensions.search',
      '@tag:"vsidian-addon"',
    )
  })

  it('@keyword 非法修饰符不得回潮（Marketplace 把 keywords 索引为 tag）', () => {
    makeWiring().page.openSearch()
    const query = vscodeMock.commands.executeCommand.mock.calls
      .filter(([command]) => command === 'workbench.extensions.search')
      .map((call) => call[1] as string)[0]
    expect(query).toBeDefined()
    expect(query.startsWith('@tag:')).toBe(true)
    expect(query.includes('@keyword')).toBe(false)
  })
})

it('只有对应调序写入结局回传请求号，常规目录和开关推送不携带', async () => {
  const wiring = makeWiring()
  const postMessage = vi.fn(async (_message: unknown) => true)
  const page = { postMessage } as never
  try {
    for (const message of [
      { kind: 'addons.behaviorsSetOrder', order: ['demo.one#a'], orderRequestId: 'behavior' },
      { kind: 'addons.suggestionsUpdate', change: { type: 'order', order: ['callout', 'wikilink'] }, orderRequestId: 'suggestion' },
    ]) {
      wiring.page.handleSettingsMessage(page, message)
      await vi.waitFor(() => expect(postMessage).toHaveBeenCalledWith(expect.objectContaining({
        orderRequestId: message.orderRequestId,
      })))
    }
    postMessage.mockClear()
    wiring.page.handleSettingsMessage(page, { kind: 'addons.behaviorsSetDisabled', keys: ['demo.one#a'], disabled: true })
    await vi.waitFor(() => expect(postMessage).toHaveBeenCalledWith(expect.objectContaining({ notice: { kind: 'saved' } })))
    for (const [message] of postMessage.mock.calls) expect(message).not.toHaveProperty('orderRequestId')
  } finally {
    wiring.dispose()
  }
})

it('联想管理保存后向已就绪和新开的编辑器同步；拒收未装载组件的来源冒报', async () => {
  const wiring = makeWiring()
  const editor = vi.fn(async (_message: unknown) => true)
  const settings = vi.fn(async (_message: unknown) => true)
  const panel = { postMessage: editor } as never
  const page = { postMessage: settings } as never
  try {
    wiring.editorBridge.handlePanelMessage('one', panel, { kind: 'addonPage.ready' }, () => true)
    wiring.editorBridge.handlePanelMessage('one', panel, { kind: 'addon.suggestions.report',
      addonId: 'example.fake', generation: 1, entries: [
        { addonId: 'example.fake', id: 'fake', name: 'fake', purpose: 'wikilink' },
      ] }, () => true)
    wiring.page.handleSettingsMessage(page, { kind: 'addons.suggestionsGet' })
    expect(settings).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'addons.suggestions', entries: [] }))
    wiring.page.handleSettingsMessage(page, { kind: 'addons.suggestionsUpdate',
      change: { type: 'toggle', purpose: 'wikilink', enabled: false } })
    const preferences = { order: [], disabled: ['wikilink'], sources: [] }
    await vi.waitFor(() => expect(editor).toHaveBeenCalledWith({ kind: 'addon.suggestions.state', preferences }))
    expect(settings).toHaveBeenLastCalledWith({ kind: 'addons.suggestions', entries: [], preferences, failed: false })
    editor.mockClear()
    wiring.editorBridge.handlePanelMessage('two', panel, { kind: 'addonPage.ready' }, () => true)
    expect(editor).toHaveBeenCalledWith({ kind: 'addon.suggestions.state', preferences })
  } finally {
    wiring.dispose()
  }
})

describe('编辑器组件通道按页面代次投递', () => {
  it.each(['休眠唤醒', '显式重载', '原页未换代'] as const)('%s：同组件代次、同首个请求号只结算发起页', async (lifecycle) => {
    const finish: Array<(result: AddonChannelOutcome) => void> = []
    const dispatch = vi.spyOn(AddonRuntime.prototype, 'dispatchChannelRequest')
      .mockImplementation(() => new Promise((resolve) => finish.push(resolve)))
    const wiring = makeWiring()
    const requestId = 'fixture.demo#1#0'
    let token = Symbol()
    let consumeReply: (directive: AddonPageDirective) => void
    const post = vi.fn(async ({ directive }: { directive?: AddonPageDirective }) => {
      if (directive) consumeReply(directive)
      return true
    })
    const webview = { postMessage: post } as never
    const open = () => {
      const owner = token
      const route = (message: unknown) =>
        wiring.editorBridge.handlePanelMessage('panel-1', webview, message, () => owner === token)
      route({ kind: 'addonPage.ready' })
      return { route, request: () => {
        const result = new Promise<AddonChannelOutcome>((resolve) => {
          consumeReply = (directive) => {
            if (directive.type === 'addon.channel.reply' && directive.requestId === requestId) resolve(directive.outcome)
          }
        })
        route({ kind: 'addonPage.outbound', outbound: { type: 'addon.channel.request', page: 'editor',
          addonId: 'fixture.demo', generation: 1, requestId, topic: 'test', payload: null } })
        return result
      } }
    }
    const old = { ok: true, result: 'old' } as const
    const fresh = { ok: true, result: 'fresh' } as const
    try {
      const first = open()
      const original = first.request()
      if (lifecycle === '原页未换代') {
        finish[0]!(old)
        await expect(original).resolves.toEqual(old)
        return
      }
      token = Symbol()
      if (lifecycle === '休眠唤醒') wiring.editorBridge.panelDisposed('panel-1')
      const next = open().request()
      finish[0]!(old)
      finish[1]!(fresh)
      await expect(next).resolves.toEqual(fresh)
      expect(post.mock.calls.flatMap(([m]) => m.directive?.type === 'addon.channel.reply' ? [m.directive.outcome] : [])).toEqual([fresh])
      first.route({ kind: 'addonPage.outbound', outbound: { type: 'addon.channel.request', page: 'editor',
        addonId: 'fixture.demo', generation: 1, requestId, topic: 'test', payload: null } })
      expect(dispatch).toHaveBeenCalledTimes(2)
    } finally { wiring.dispose(); dispatch.mockRestore() }
  })
})

it('#801 已停用仍可配置，拒收非当前面板、未登记、越权动作和迟到保存', async () => {
  const root = await mkdtemp(join(tmpdir(), 'tools-'))
  const id = 'fixture.tools'
  const wiring = makeWiring(join(root, 'storage'))
  const path = join(root, process.platform === 'win32' ? 'draw.exe' : 'draw')
  let generation = 0
  let manager: AddonToolManager | undefined
  const replies: ToolReply[] = []
  const webview = {
    asWebviewUri: (uri: unknown) => uri,
    postMessage: async (m: { kind: string; directive?: AddonPageDirective; reply: ToolReply }) => {
      if (m.directive?.type === 'addon.load') generation = m.directive.manifest.generation
      if (m.kind === 'addonSettings.toolState' && isHostToWebview(m)) replies.push(m.reply)
      return true
    },
  } as never
  const send = (command: unknown, owner = id, at = generation, page = webview) =>
    wiring.page.handleSettingsMessage(page, { kind: 'addonSettings.tool', addonId: owner, generation: at, request: 7, command })
  try {
    await writeFile(join(root, 'settings.js'), '')
    await writeFile(path, 'manual', { mode: 0o755 })
    vscodeMock.getExtension.mockImplementation((addonId: string) => ({
      id: addonId, extensionUri: { fsPath: root }, packageJSON: { vsidianAddon: { manifestVersion: 1, api: '^1.8.0' } },
    }))
    wiring.page.handleSettingsMessage(webview, { kind: 'addons.setEnabled', addonId: id, enabled: false })
    wiring.exports.registerAddon({ id }, {
      setup(ctx) {
        ctx.settings.registerPage({ entry: 'settings.js' })
        manager = ctx.tools
        manager?.register('draw')
        manager?.register('convert')
      },
    })
    expect(manager).toBeDefined()
    wiring.page.attachSettingsPanel(webview)
    expect(wiring.page.openAddonSettingsPage(id)).toBe('ok')
    await vi.waitFor(() => expect(generation).toBeGreaterThan(0))
    const save = { action: 'save', tool: 'draw', path }
    expect(send({ ...save, action: 'run' })).toBe(false)
    expect(send({ ...save, action: 'detect' })).toBe(false)
    expect(send({ ...save, tool: '../draw' })).toBe(false)
    send(save, 'fixture.other')
    send(save, id, generation + 1)
    send(save, id, generation, {} as never)
    send({ action: 'check', tool: 'other' })
    await vi.waitFor(() => expect(replies).toEqual([{ error: 'unknown' }]))
    expect(await manager!.check('draw')).toMatchObject({ status: 'unconfigured' })
    expect(send(save)).toBe(true)
    await vi.waitFor(() => expect(replies.at(-1)?.state).toMatchObject({ status: 'available', path, remote: false }))
    await mkdir(join(root, 'other'))
    const other = join(root, 'other', process.platform === 'win32' ? 'draw.exe' : 'draw')
    await writeFile(other, 'replacement', { mode: 0o755 })
    send({ ...save, path: other })
    wiring.page.handleSettingsMessage(webview, { kind: 'addons.closeAddonPage' })
    await new Promise(resolve => setImmediate(resolve))
    expect(await manager!.check('draw')).toMatchObject({ status: 'available', path })
    expect(replies).toHaveLength(2)
    // VS Code 1.82.3 可能让先前整份 Memento 回显覆盖另一条已保存的路径。
    wiring.page.openAddonSettingsPage(id)
    const convert = join(root, process.platform === 'win32' ? 'convert.exe' : 'convert')
    await writeFile(convert, 'convert', { mode: 0o755 })
    expect(send({ action: 'save', tool: 'convert', path: convert })).toBe(true)
    await vi.waitFor(() => expect(replies.at(-1)?.state).toMatchObject({ status: 'available', path: convert }))
    const reopened = makeWiring(join(root, 'storage'))
    try {
      let tools: AddonToolManager | undefined
      reopened.exports.registerAddon({ id }, { setup(ctx) {
        tools = ctx.tools
        tools?.register('draw')
        tools?.register('convert')
      } })
      expect(await tools!.check('draw')).toMatchObject({ status: 'available', path })
      expect(await tools!.check('convert')).toMatchObject({ status: 'available', path: convert })
    } finally { reopened.dispose() }
  } finally {
    wiring.dispose()
    vscodeMock.getExtension.mockReset()
    await rm(root, { recursive: true, force: true })
  }
})

describe('运行资源：公开 setup/enable 经真实目录和 ZIP（#797）', () => {
  const id = 'fixture.offline'
  const target = { resource: 'engine', version: '2' }
  const previous = { resource: 'engine', version: '1' }
  const bytes = Buffer.from('good')
  const file = { name: 'data/model', size: bytes.length, sha256: sha256Hex(bytes) }
  const source = { id: 'cdn', urls: { [file.name]: 'https://fixture.invalid/model' } }
  const manifest = { ...target, compatible: true, platform: 'any', arch: 'any', files: [file], sources: [source] }
  const manifests = [
    manifest, { ...manifest, ...previous }, { ...manifest, resource: 'font' },
    { ...manifest, version: '0', compatible: false }, { ...manifest, version: '3', arch: 'other' },
  ]
  let root: string
  let wiring: ReturnType<typeof makeWiring>
  let manager: AddonResourceManager
  let reader: AddonResourceReader | undefined
  const states: AddonResourceState[] = []
  const directory = (version: string, base = root) => join(base, 'runtime-resources', id, 'engine', version)
  const fsUri = (fsPath: string) => ({ scheme: 'file', authority: '', fsPath, path: fsPath })
  function enable(enabled: boolean) {
    wiring.page.handleSettingsMessage({ postMessage: async () => true } as never, { kind: 'addons.setEnabled', addonId: id, enabled })
  }
  function register(owner = id) {
    const registration = wiring.exports.registerAddon({ id: owner }, {
      setup(context) {
        manager = context.runtimeResources!
        manager.onChanged(state => states.push(state))
        manager.register(manifests)
      },
      enable(context) { reader = context.runtimeResources },
    })
    expect(registration.ok).toBe(true)
    expect(manager?.register).toBeTypeOf('function')
    return registration
  }
  async function copy(version: string, base = root) {
    const dir = directory(version, base)
    await mkdir(join(dir, 'data'), { recursive: true })
    await writeFile(join(dir, file.name), bytes)
  }
  function notify() { for (const changed of vscodeMock.watchers) changed() }
  const current = () => states.at(-1)?.versions.find(row => row.resource === 'engine' && row.selected)?.version

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), 'vsidian-resources-'))
    reader = undefined
    states.length = 0
    vscodeMock.getExtension.mockImplementation((addonId: string) => ({
      id: addonId, extensionUri: { fsPath: '/addons/offline' },
      packageJSON: { vsidianAddon: { manifestVersion: 1, api: '^1.8.0' } },
    }))
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => { throw new Error('unexpected network') })
    wiring = makeWiring(root)
  })
  afterEach(async () => {
    wiring.dispose()
    vscodeMock.env.remoteName = undefined
    vscodeMock.getExtension.mockReset()
    vi.restoreAllMocks()
    await rm(root, { recursive: true, force: true })
    expect(vscodeMock.watchers.size).toBe(0)
  })

  it('启动识别、运行中复制、半包和不兼容，保留手选旧版且逐次验读', async () => {
    await copy('1')
    await copy('0')
    await copy('3')
    await mkdir(directory('2'), { recursive: true })
    const registration = register()
    await vi.waitFor(() => expect(current()).toBe('1'))
    expect(states.at(-1)?.versions.map(row => row.status)).toEqual(['invalid', 'ready', 'missing', 'incompatible', 'incompatible'])
    await copy('2')
    notify()
    await vi.waitFor(() => expect(current()).toBe('2'))
    expect(await manager.select(previous)).toMatchObject({ ok: true })
    expect(current()).toBe('1')
    registration.dispose?.()
    register()
    await vi.waitFor(() => expect(vscodeMock.watchers.size).toBeGreaterThan(0))
    expect(await reader!.read('engine', file.name)).toMatchObject({ ok: true, value: { version: '1' } })
    expect(await reader!.read('engine', '../outside')).toMatchObject({ ok: false })
    await writeFile(join(directory('1'), file.name), 'fake')
    expect(await reader!.read('engine', file.name)).toMatchObject({ ok: true, value: { version: '2' } })
    await writeFile(join(directory('2'), 'extra.exe'), 'not-declared')
    expect(await reader!.read('engine', file.name)).toMatchObject({ ok: false })
    expect(fetch).not.toHaveBeenCalled()
  })

  it('整棵移入半包后，即使递归监听只报顶层创建，补写和等长篡改仍触发复核', async () => {
    vi.mocked(platform).mockReturnValueOnce('linux')
    const status = () => states.at(-1)?.versions[0]?.status
    const registration = register()
    await vi.waitFor(() => expect(status()).toBe('missing'))
    const incoming = join(root, 'incoming')
    await mkdir(join(incoming, '2', 'data'), { recursive: true })
    await writeFile(join(incoming, '2', file.name), 'go')
    await rename(incoming, join(root, 'runtime-resources', id, 'engine'))
    notify() // Linux 新增 engine 时，其下的 2/data 已存在，不再模拟子树通知。
    await vi.waitFor(() => expect(status()).toBe('invalid'))

    const path = join(directory('2'), file.name)
    await writeFile(path, bytes)
    await vi.waitFor(() => expect(status()).toBe('ready'))
    expect(current()).toBe('2')
    expect(await reader!.read('engine', file.name)).toMatchObject({ ok: true, value: { version: '2' } })
    await writeFile(path, 'fake')
    await vi.waitFor(() => expect(status()).toBe('invalid'))
    expect(await reader!.read('engine', file.name)).toEqual({ ok: false, reason: 'unavailable' })

    // 同名目录被整棵换掉，后续变化要来自新目录而不是已移走的旧目录。
    await rename(join(directory('2'), 'data'), join(root, 'replaced'))
    await copy('2')
    await vi.waitFor(() => expect(status()).toBe('ready'))
    await writeFile(path, 'fake')
    await vi.waitFor(() => expect(status()).toBe('invalid'))
    registration.dispose?.()
    // 释放后不应留下占住子目录的句柄。
    await rename(directory('2'), join(root, 'released'))
    expect(fetch).not.toHaveBeenCalled()
  })

  it('监听不能占住版本的子目录而阻止用户整版移出', async () => {
    await copy('2')
    register()
    await vi.waitFor(() => expect(current()).toBe('2'))
    await rename(directory('2'), join(root, 'removed'))
    notify()
    await vi.waitFor(() => expect(states.at(-1)?.versions[0]?.status).toBe('missing'))
  })

  it('普通停用仍可预下载每类首选，旧句柄、在途读取及其他组件均无权', async () => {
    enable(false)
    const registration = register()
    expect(reader).toBeUndefined()
    vi.mocked(fetch).mockImplementation(async () => new Response(bytes))
    const onProgress = vi.fn()
    expect(await manager.download(undefined, { onProgress })).toMatchObject({ ok: true })
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(onProgress).toHaveBeenCalledTimes(2)
    enable(true)
    const old = reader!
    expect(await old.read('engine', file.name)).toMatchObject({ ok: true })
    const pending = old.read('engine', file.name)
    enable(false)
    enable(true)
    expect(await pending).toEqual({ ok: false, reason: 'released' })
    expect(await old.read('engine', file.name)).toEqual({ ok: false, reason: 'released' })
    const oldManager = manager
    registration.dispose?.()
    expect(await oldManager.check()).toEqual({ ok: false, reason: 'released' })
    register('fixture.other')
    expect(await reader!.read('engine', file.name)).toMatchObject({ ok: false })
  })

  it('自定义下载源按 setup 代次独立登记；停用时可按 ID 预下载全部，不参与自动回退', async () => {
    enable(false)
    const registration = register()
    const entry = { id: 'custom', baseUrl: 'https://mirror.invalid/v1' }
    const first = manager.setCustomSource!(entry)
    entry.baseUrl = 'https://other.invalid/'
    expect(await first).toMatchObject({ ok: true })
    expect(fetch).not.toHaveBeenCalled()
    expect(await manager.download(target)).toEqual({ ok: false, reason: 'download-failed' })
    expect(vi.mocked(fetch).mock.calls.map(([url]) => url)).toEqual([source.urls[file.name]])
    vi.mocked(fetch).mockClear().mockImplementation(async () => new Response(bytes))
    expect(await manager.download(undefined, { source: 'custom' })).toMatchObject({ ok: true })
    expect(vi.mocked(fetch).mock.calls.map(([url]) => url)).toEqual(Array(2).fill('https://mirror.invalid/v1/' + file.name))
    expect(await readFile(join(directory('2'), file.name))).toEqual(bytes)
    const original = manager
    register('fixture.other')
    expect(await manager.download(target, { source: 'custom' })).toEqual({ ok: false, reason: 'download-failed' })
    registration.dispose?.()
    expect(await original.setCustomSource!(entry)).toEqual({ ok: false, reason: 'released' })
    register()
    expect(await manager.download(previous, { source: 'custom' })).toEqual({ ok: false, reason: 'download-failed' })
    expect(await manager.download(target, { source: 'custom' })).toEqual({ ok: false, reason: 'download-failed' })
    expect(fetch).toHaveBeenCalledTimes(2)
  })

  it('自定义下载源拒绝非法根和清单重名；更换、清除后旧 ID 不得触发网络或回退', async () => {
    register()
    const baseUrl = 'https://mirror.invalid/packs/'
    for (const candidate of [
      { id: 'cdn', baseUrl }, { id: ' ', baseUrl }, { id: baseUrl, baseUrl },
      { id: 'custom', baseUrl: 'http://mirror.invalid/' }, { id: 'custom', baseUrl: 'bad url' },
      { id: 'custom', baseUrl: 'https://user:pass@mirror.invalid/' },
    ]) {
      expect(await manager.setCustomSource!(candidate)).toEqual({ ok: false, reason: 'invalid-manifest' })
    }
    expect(await manager.setCustomSource!({ id: 'custom', baseUrl })).toMatchObject({ ok: true })
    expect(await manager.setCustomSource!({ id: 'second', baseUrl })).toMatchObject({ ok: true })
    expect(await manager.download(target, { source: 'custom' })).toEqual({ ok: false, reason: 'download-failed' })
    expect(fetch).not.toHaveBeenCalled()
    vi.mocked(fetch).mockResolvedValueOnce(new Response('fake'))
    expect(await manager.download(target, { source: 'second' })).toEqual({ ok: false, reason: 'download-failed' })
    expect(await manager.setCustomSource!(undefined)).toMatchObject({ ok: true })
    expect(await manager.download(target, { source: 'second' })).toEqual({ ok: false, reason: 'download-failed' })
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(fetch).toHaveBeenCalledWith(baseUrl + file.name, expect.anything())
  })

  it('自定义下载源可同名换根；下载期间不能切换来源', async () => {
    register()
    const baseUrl = 'https://mirror.invalid/next'
    const setting = { id: 'custom', baseUrl }
    expect(await manager.setCustomSource!({ ...setting, baseUrl: 'https://old.invalid/' })).toMatchObject({ ok: true })
    expect(await manager.setCustomSource!(setting)).toMatchObject({ ok: true })
    const changes: string[] = []
    vi.mocked(fetch).mockImplementation(async () => {
      const update = await manager.setCustomSource!(undefined)
      if (!update.ok) changes.push(update.reason)
      return new Response(bytes)
    })
    expect(await manager.download(target, { source: 'custom' })).toMatchObject({ ok: true })
    expect(changes).toEqual(['busy'])
    expect(fetch).toHaveBeenCalledWith(baseUrl + '/' + file.name, expect.anything())
  })

  it('#799 设置页资源只接本组件在场代次；普通停用可下载，取消/确认移除由宿主裁决', async () => {
    const snapshots: Array<{
      state?: AddonResourceState & { customSourceId?: string }; task?: { action: string; completed?: number }; error?: { reason: string }
    }> = []
    let generation = 0
    const webview = {
      asWebviewUri: (uri: unknown) => uri,
      postMessage: async (m: { kind: string; directive?: AddonPageDirective; snapshot: typeof snapshots[number] }) => {
        if (m.directive?.type === 'addon.load') generation = m.directive.manifest.generation
        if (m.kind === 'addonSettings.resourceState') snapshots.push(m.snapshot)
        return true
      },
    } as never
    const send = (action: string, at = generation, owner = id) => wiring.page.handleSettingsMessage(webview, {
      kind: 'addonSettings.resources', addonId: owner, generation: at, action, ...target,
    })
    const status = () => snapshots.at(-1)?.state?.versions[0]?.status
    await writeFile(join(root, 'settings.js'), '')
    vscodeMock.getExtension.mockImplementation((addonId: string) => ({
      id: addonId, extensionUri: { fsPath: root },
      packageJSON: { vsidianAddon: { manifestVersion: 1, api: '^1.8.0' } },
    }))
    enable(false)
    wiring.exports.registerAddon({ id }, {
      setup(ctx) {
        ctx.settings.registerPage({ entry: 'settings.js' })
        manager = ctx.runtimeResources!
        manager.register(manifests)
      },
    })
    wiring.page.attachSettingsPanel(webview)
    expect(wiring.page.openAddonSettingsPage(id)).toBe('ok')
    await vi.waitFor(() => expect(generation).toBeGreaterThan(0))
    expect(send('check')).toBe(true)
    await vi.waitFor(() => expect(status()).toBe('missing'))
    const from = (source: unknown) => wiring.page.handleSettingsMessage(webview, {
      kind: 'addonSettings.resources', addonId: id, generation, action: 'download', source, ...target,
    })
    const custom = { id: 'custom', baseUrl: 'https://mirror.invalid/alternate/' }
    expect(await manager.setCustomSource!(custom)).toMatchObject({ ok: true })
    expect(snapshots.at(-1)?.state?.customSourceId).toBe('custom')
    expect(JSON.stringify(snapshots)).not.toContain('mirror.invalid')
    expect(from({ baseUrl: custom.baseUrl })).toBe(false)
    expect(await manager.setCustomSource!(undefined)).toMatchObject({ ok: true })
    expect(snapshots.at(-1)?.state?.customSourceId).toBeUndefined()
    from('custom')
    await vi.waitFor(() => expect(snapshots.at(-1)?.error?.reason).toBe('download-failed'))
    expect(send('unknown')).toBe(false)
    send('download', generation + 1)
    send('download', generation, 'fixture.other')
    expect(snapshots.at(-1)?.task).toBeUndefined()
    expect(fetch).not.toHaveBeenCalled()
    vi.mocked(fetch).mockImplementationOnce(async () => {
      send('cancel')
      return new Response(bytes)
    })
    send('download')
    await vi.waitFor(() => expect(snapshots.at(-1)?.task).toBeUndefined())
    expect(status()).toBe('missing')
    expect(snapshots.at(-1)?.error).toBeUndefined()
    vi.mocked(fetch).mockClear()
    vi.mocked(fetch).mockImplementation(async () => new Response(bytes))
    expect(await manager.setCustomSource!(custom)).toMatchObject({ ok: true })
    from('custom')
    await vi.waitFor(() => expect(status()).toBe('ready'))
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(fetch).toHaveBeenCalledWith(custom.baseUrl + file.name, expect.anything())
    expect(snapshots.some(s => s.task?.action === 'download' && s.task.completed === 1)).toBe(true)
    vscodeMock.warn.mockClear().mockResolvedValueOnce(undefined).mockImplementationOnce(async (_text, _options, confirm) => confirm)
    send('remove')
    await vi.waitFor(() => expect(vscodeMock.warn).toHaveBeenCalledTimes(1))
    await vi.waitFor(() => expect(snapshots.at(-1)?.task).toBeUndefined())
    expect(status()).toBe('ready')
    expect(await readFile(join(directory('2'), file.name))).toEqual(bytes)
    send('remove')
    await vi.waitFor(() => expect(status()).toBe('missing'))
    expect(vscodeMock.warn).toHaveBeenCalledTimes(2)
    expect(wiring.page.getState().openAddonSettingsPage).toBe(id)
    await copy('2')
    notify()
    await vi.waitFor(() => expect(status()).toBe('ready'))
    vscodeMock.warn.mockImplementationOnce(async (_text, _options, confirm) => {
      wiring.page.settingsPanelDisposed()
      return confirm
    })
    send('remove')
    await vi.waitFor(() => expect(vscodeMock.warn).toHaveBeenCalledTimes(3))
    expect(await readFile(join(directory('2'), file.name))).toEqual(bytes)
    send('download')
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('下载取消保留原版本，自定义来源不能跳过 HTTPS 和摘要校验', async () => {
    await copy('1')
    register()
    const source = { baseUrl: 'https://fixture.invalid/custom/' }
    const controller = new AbortController()
    vi.mocked(fetch).mockImplementation(async () => new Response(bytes))
    const cancelled = await manager.download(target, {
      source, signal: controller.signal, onProgress: () => controller.abort(),
    })
    expect(cancelled).toEqual({ ok: false, reason: 'cancelled' })
    expect(fetch).toHaveBeenCalledWith(source.baseUrl + file.name, expect.anything())
    expect(await manager.download(target, { source: { baseUrl: 'http://fixture.invalid/' } }))
      .toEqual({ ok: false, reason: 'download-failed' })
    expect(fetch).toHaveBeenCalledTimes(1)
    vi.mocked(fetch).mockImplementation(async () => new Response('fake'))
    expect(await manager.download(target, { source: 'cdn' })).toEqual({ ok: false, reason: 'download-failed' })
    expect(await reader!.read('engine', file.name)).toMatchObject({ ok: true, value: { version: '1' } })
    await expect(stat(directory('2'))).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('清单整批拒绝并可更正；首次来源失败换源，不采信登记后的篡改', async () => {
    wiring.exports.registerAddon({ id }, {
      setup(context) { manager = context.runtimeResources! },
      enable(context) { reader = context.runtimeResources },
    })
    const bad = [
      { ...manifest, version: '../evil' },
      { ...manifest, resource: 'ENGINE' },
      { ...manifest, ...previous, files: [file, { ...file, name: 'data' }] },
      { ...manifest, ...previous, files: [{ ...file, name: '../evil' }] },
    ]
    for (const item of bad) {
      expect(manager.register([manifest, item])).toEqual({ ok: false, reason: 'invalid-manifest' })
    }
    const first = { id: 'release', urls: { [file.name]: 'https://fixture.invalid/release' } }
    expect(manager.register([{ ...manifest, sources: [first, source] }])).toMatchObject({ ok: true })
    first.urls[file.name] = 'https://other.invalid/mutated'
    vi.mocked(fetch).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(new Response(bytes))
    expect(await manager.download(target)).toMatchObject({ ok: true })
    expect(vi.mocked(fetch).mock.calls.map(([url]) => url)).toEqual(['https://fixture.invalid/release', source.urls[file.name]])
    expect(await reader!.read('engine', file.name)).toMatchObject({ ok: true })
  })

  it('不以修复为名删除目录内未声明的数据；故障暂停撤回监听及资源操作', async () => {
    await copy('2')
    const unknown = join(directory('2'), 'keep.txt')
    await writeFile(unknown, 'preserve')
    register()
    vi.mocked(fetch).mockImplementation(async () => new Response(bytes))
    expect(await manager.download(target)).toMatchObject({ ok: false })
    expect(await readFile(unknown, 'utf8')).toBe('preserve')
    const old = reader!
    old.onChanged(() => { throw new Error('fixture fault') })
    await copy('1')
    await manager.check()
    expect(await old.read('engine', file.name)).toEqual({ ok: false, reason: 'released' })
    expect(await manager.check()).toEqual({ ok: false, reason: 'released' })
    expect(vscodeMock.watchers.size).toBe(0)
  })

  it('注册已释放，迟到的 ZIP 选择结果不能再读取文件', async () => {
    const registration = register()
    const path = join(root, 'late.zip')
    await writeFile(path, bytes)
    vscodeMock.open.mockImplementationOnce(async () => {
      registration.dispose?.()
      return [fsUri(path)]
    })
    expect(await manager.importZip()).toEqual({ ok: false, reason: 'released' })
    expect(vscodeMock.resourceReads).not.toHaveBeenCalledWith(path)
  })

  it('1.82.3 实装中拒绝另一宿主或非文件的对话框结果，即使与存储协议相同', async () => {
    wiring.dispose()
    wiring = makeWiring(root, 'vscode-userdata')
    await copy('2')
    register()
    const archive = fsUri(join(root, 'local.zip'))
    for (const foreign of [
      { ...archive, scheme: 'vscode-local' },
      { ...archive, scheme: 'vscode-remote', authority: 'ssh-remote+other' },
      { ...archive, authority: 'other' },
      { ...archive, scheme: 'vscode-userdata' },
    ]) {
      vscodeMock.save.mockResolvedValueOnce(foreign)
      expect(await manager.exportZip(target)).toMatchObject({ ok: false, reason: 'io' })
      await expect(stat(archive.fsPath)).rejects.toMatchObject({ code: 'ENOENT' })
    }
  })

  it('1.82.3 实装的 vscode-userdata 存储可通过本机 file 选择器导出、迁移和导入', async () => {
    wiring.dispose()
    wiring = makeWiring(root, 'vscode-userdata')
    await copy('2')
    register()
    const archive = fsUri(join(root, 'local.zip'))
    const folder = fsUri(join(root, 'offline'))
    await mkdir(folder.fsPath)
    vscodeMock.save.mockResolvedValueOnce(archive)
    expect(await manager.exportZip(target)).toMatchObject({ ok: true })
    vscodeMock.open.mockResolvedValueOnce([folder]).mockResolvedValueOnce([archive])
    expect(await manager.chooseDirectory()).toMatchObject({ ok: true })
    expect(await manager.importZip()).toMatchObject({ ok: true })
    expect(await readFile(join(directory('2', folder.fsPath), file.name))).toEqual(bytes)
    expect(fetch).not.toHaveBeenCalled()
  })

  it('SSH 选择器接受执行机 file 或已知远端，拒绝客户端和其他 SSH 主机', async () => {
    wiring.dispose()
    vscodeMock.env.remoteName = 'ssh-remote'
    const authority = 'ssh-remote+studio'
    wiring = makeWiring(root, 'vscode-remote', authority)
    await copy('2')
    register()
    const archive = fsUri(join(root, 'remote.zip'))
    vscodeMock.save.mockResolvedValueOnce(archive)
    expect(await manager.exportZip()).toMatchObject({ ok: true })
    for (const uri of [
      { ...archive, scheme: 'vscode-local' },
      { ...archive, scheme: 'vscode-remote', authority: 'ssh-remote+other' },
    ]) {
      vscodeMock.open.mockResolvedValueOnce([uri])
      expect(await manager.importZip()).toMatchObject({ ok: false, reason: 'io' })
    }
    vscodeMock.open.mockResolvedValueOnce([{ ...archive, scheme: 'vscode-remote', authority }])
    expect(await manager.importZip()).toMatchObject({ ok: true })
  })

  it('单包与全量 ZIP 可脱机搬运；目录更改与移除由用户确认，未批准内容不导出', async () => {
    await copy('1')
    await copy('2')
    const zip = join(root, 'one.zip')
    const all = join(root, 'all.zip')
    const custom = join(root, 'custom')
    await mkdir(custom)
    register()
    vscodeMock.save.mockResolvedValueOnce(fsUri(zip)).mockResolvedValueOnce(fsUri(all))
    expect(await manager.exportZip(previous)).toMatchObject({ ok: true })
    expect(await manager.exportZip()).toMatchObject({ ok: true })
    expect((await readFile(all)).includes(Buffer.from(root))).toBe(false)
    vscodeMock.open.mockResolvedValueOnce([fsUri(custom)])
    expect(await manager.chooseDirectory()).toMatchObject({ ok: true, value: { directory: join(custom, 'runtime-resources', id) } })
    expect(current()).toBeUndefined()
    vscodeMock.open.mockResolvedValueOnce([fsUri(zip)]).mockResolvedValueOnce([fsUri(all)])
    expect(await manager.importZip()).toMatchObject({ ok: true })
    expect(current()).toBe('1')
    expect(await manager.importZip()).toMatchObject({ ok: true })
    expect(current()).toBe('2')
    expect(await manager.openDirectory(target)).toMatchObject({ ok: true })
    expect(vscodeMock.commands.executeCommand).toHaveBeenCalledWith('revealFileInOS', expect.objectContaining({
      fsPath: expect.stringMatching(/engine[\\/]2$/),
    }))
    vscodeMock.warn.mockResolvedValueOnce(undefined).mockImplementationOnce(async (_text, _options, confirm) => confirm)
    expect(await manager.remove(target)).toEqual({ ok: false, reason: 'cancelled' })
    expect(current()).toBe('2')
    expect(await manager.remove(target)).toMatchObject({ ok: true })
    expect(current()).toBe('1')
    expect(await readFile(join(directory('2'), file.name))).toEqual(bytes)
    expect(await manager.chooseDirectory('default')).toMatchObject({ ok: true })
    expect(current()).toBe('2')
    register('fixture.other')
    vscodeMock.open.mockResolvedValueOnce([fsUri(zip)])
    expect(await manager.importZip()).toEqual({ ok: false, reason: 'invalid-package' })
    expect(fetch).not.toHaveBeenCalled()
  })

  it('越界 ZIP、摘要损坏及链接目录不能提供文件，导入整包先全检', async () => {
    await copy('1')
    await copy('2')
    register()
    const archive = join(root, 'transfer.zip')
    vscodeMock.save.mockResolvedValueOnce(fsUri(archive))
    expect(await manager.exportZip()).toMatchObject({ ok: true })
    const original = await readFile(archive)
    await rm(directory('1'), { recursive: true })
    await rm(directory('2'), { recursive: true })
    for (const hit of [original.indexOf(Buffer.from(id)), original.lastIndexOf(bytes), original.lastIndexOf(Buffer.from(id))]) {
      expect(hit).toBeGreaterThan(0)
      const broken = Buffer.from(original)
      broken.write('../', hit)
      await writeFile(archive, broken)
      vscodeMock.open.mockResolvedValueOnce([fsUri(archive)])
      expect(await manager.importZip()).toMatchObject({ ok: false, reason: 'invalid-package' })
      await expect(stat(directory('2'))).rejects.toMatchObject({ code: 'ENOENT' })
    }
    await copy('1')
    await symlink(directory('1'), directory('2'), 'junction')
    expect(await manager.select(target)).toMatchObject({ ok: false })
    expect(await manager.exportZip(target)).toMatchObject({ ok: false })
    expect(fetch).not.toHaveBeenCalled()
  })
})
