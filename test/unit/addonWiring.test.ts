// 附加组件设置页接线契约（#579）：市场搜索入口必须以 @tag: 修饰符查询
// vsidian-addon——package.json 的 keywords 上架 Marketplace 后被索引为
// tag，@keyword: 不是 workbench.extensions.search 的合法修饰符（整串被当
// 字面文本搜索，结果恒为空）。经 vi.mock('vscode') 装配真实
// createAddonWiring，钉住 openSearch 传给宿主命令的查询串。
import { beforeEach, describe, expect, it, vi } from 'vitest'

const vscodeMock = vi.hoisted(() => ({
  getExtension: vi.fn(),
  commands: {
    registerCommand: vi.fn(() => ({ dispose: () => {} })),
    executeCommand: vi.fn((_command: string, _arg?: unknown) => Promise.resolve()),
  },
}))

vi.mock('vscode', () => {
  const fakeUri = (path: string) => ({
    scheme: 'file',
    path,
    fsPath: path,
    toString: () => `file://${path}`,
  })
  return {
    commands: vscodeMock.commands,
    window: {
      createOutputChannel: () => ({ appendLine: () => {}, show: () => {}, dispose: () => {} }),
      onDidChangeActiveColorTheme: () => ({ dispose: () => {} }),
      activeColorTheme: { kind: 1 },
    },
    ColorThemeKind: { Light: 1, Dark: 2, HighContrast: 3, HighContrastLight: 4 },
    workspace: {
      workspaceFolders: undefined,
      workspaceFile: undefined,
      fs: {
        readFile: async () => new Uint8Array(),
        writeFile: async () => {},
        delete: async () => {},
        readDirectory: async () => [],
        createDirectory: async () => {},
      },
      createFileSystemWatcher: () => ({
        onDidCreate: () => ({ dispose: () => {} }),
        onDidChange: () => ({ dispose: () => {} }),
        onDidDelete: () => ({ dispose: () => {} }),
        dispose: () => {},
      }),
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
import type { AddonChannelOutcome, AddonPageDirective } from '../../src/shared/addonPage'

function memoryStorage(): SettingsStorage {
  const map = new Map<string, unknown>()
  return {
    get: <T>(key: string) => map.get(key) as T | undefined,
    update: async (key: string, value: unknown) => { map.set(key, value) },
  }
}

/** 构造真实 wiring：context 用内存 Memento 假件，hostSettings 用真实服务 */
function makeWiring() {
  const memento = () => {
    const map = new Map<string, unknown>()
    return { get: (key: string) => map.get(key), update: async (key: string, value: unknown) => { map.set(key, value) } }
  }
  const context = {
    subscriptions: [] as Array<{ dispose(): void }>,
    globalState: memento(),
    workspaceState: memento(),
    globalStorageUri: { scheme: 'file', path: '/test/storage', fsPath: '/test/storage', toString: () => 'file:///test/storage' },
    extensionUri: { scheme: 'file', path: '/test/ext', fsPath: '/test/ext', toString: () => 'file:///test/ext' },
  }
  return createAddonWiring(context as never, new SettingsService(memoryStorage()))
}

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
