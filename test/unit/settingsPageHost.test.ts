// 宿主设置页生命周期契约：异步保存完成时，已关闭的 webview 不可再访问。
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { isHostToWebview } from '../../src/shared/protocol'

const vscodeMock = vi.hoisted(() => ({
  createWebviewPanel: vi.fn(),
  getExtension: vi.fn(),
  envLanguage: 'en',
  remoteName: undefined as string | undefined,
  writeClipboard: vi.fn<(text: string) => Promise<void>>(),
}))

vi.mock('vscode', () => ({
  extensions: { getExtension: vscodeMock.getExtension },
  window: { createWebviewPanel: vscodeMock.createWebviewPanel },
  ViewColumn: { Active: 1 },
  UIKind: { Desktop: 1, Web: 2 },
  Uri: { joinPath: (...parts: unknown[]) => parts.join('/') },
  // #93：HTML 生成点经 vscode.env.language 解析生效语言（auto 语义）
  env: {
    uiKind: 1,
    get remoteName() { return vscodeMock.remoteName },
    get language() { return vscodeMock.envLanguage },
    clipboard: { writeText: (text: string) => vscodeMock.writeClipboard(text) },
  },
}))

import { createSettingsPage } from '../../src/host/settingsPage'
import { SettingsService } from '../../src/host/settingsService'
import { PRODUCTION_SETTING_DEFINITIONS } from '../../src/shared/settings'
import { ADDON_API_VERSION } from '../../src/shared/addonIdentity'
import { installLocale } from '../../src/shared/i18n'
import { en } from '../../src/shared/locales/en'
import { zhCn } from '../../src/shared/locales/zh-cn'

function makePanel() {
  let disposed = false
  let onDispose = () => {}
  let onViewState: ((event: { webviewPanel: { visible: boolean } }) => void) | undefined
  const sent: unknown[] = []
  const webview = {
    options: { enableScripts: true, localResourceRoots: ['extension/out'] },
    cspSource: 'vscode-resource:',
    asWebviewUri: (resource: string) => 'vscode-resource:/' + resource,
    onDidReceiveMessage: () => ({ dispose: () => {} }),
    postMessage: (message: unknown) => { sent.push(message); return Promise.resolve(true) },
    html: '',
  }
  const panel = {
    title: '',
    get webview() {
      if (disposed) throw new Error('Webview is disposed')
      return webview
    },
    onDidDispose: (callback: () => void) => { onDispose = callback; return { dispose: () => {} } },
    onDidChangeViewState: (callback: (event: { webviewPanel: { visible: boolean } }) => void) => {
      onViewState = callback
      return { dispose: () => { onViewState = undefined } }
    },
    dispose: () => { disposed = true; onDispose() },
    reveal: () => {},
    /** 模拟面板可见性切换（retainContextWhenHidden 不开：隐藏即释放重载） */
    setHidden: () => onViewState?.({ webviewPanel: { visible: false } }),
  }
  return { panel, sent }
}

describe('设置页异步回信与面板生命周期', () => {
  beforeEach(() => vscodeMock.createWebviewPanel.mockReset())

  it('远程窗口不枚举服务器字体，要求设置页改用客户端字体', () => {
    const { panel, sent } = makePanel()
    vscodeMock.createWebviewPanel.mockReturnValue(panel)
    vscodeMock.remoteName = 'ssh-remote'
    try {
      const page = createSettingsPage({ extensionUri: 'extension' } as never,
        { getSnapshot: () => ({}) } as never, { getSnapshot: () => ({}) } as never)
      page.open()
      page.injectMessage({ kind: 'settings.fonts.get' })
      expect(sent).toEqual([{ kind: 'settings.fonts', families: null }])
      page.close()
    } finally {
      vscodeMock.remoteName = undefined
    }
  })

  it('只异步发送组件安装目录内的清单图标，不扩大本地资源根；移除声明后清空图标', async () => {
    const { panel, sent } = makePanel()
    vscodeMock.createWebviewPanel.mockReturnValue(panel)
    const files: Record<string, string> = {
      'demo.ok': 'vsidian-icon-256.png', 'demo.missing': 'missing.png',
      'demo.escape': '../media/vsidian-icon-256.png', 'demo.remote': 'https://example.org/icon.png',
    }
    vscodeMock.getExtension.mockImplementation((id: string) => ({
      extensionUri: { fsPath: path.resolve('media') }, packageJSON: { icon: files[id] },
    }))
    const state = { kind: 'addons.state', addons: [...Object.keys(files), 'demo.none'].map(id => ({ id })) }
    const page = createSettingsPage({ extensionUri: 'extension' } as never,
      { getSnapshot: () => ({}) } as never, { getSnapshot: () => ({}) } as never,
      undefined, undefined, undefined, undefined, undefined, {
        settingsResourceRoots: () => [], attachSettingsPanel: () => {}, getState: () => state,
      } as never)
    page.open()
    page.injectMessage({ kind: 'addons.get' })
    expect(sent).toEqual([state])
    await vi.waitFor(() => expect(sent).toHaveLength(2))
    const src = 'data:image/png;base64,' + readFileSync('media/vsidian-icon-256.png', 'base64')
    expect(sent[1]).toEqual({ kind: 'addons.icons', icons: [{ id: 'demo.ok', src }] })
    expect(isHostToWebview(sent[1])).toBe(true)
    expect(isHostToWebview({ kind: 'addons.icons', icons: [{ id: 'demo.ok', src: files['demo.remote'] }] })).toBe(false)
    expect(panel.webview.options.localResourceRoots).toEqual(['extension/out'])
    expect(panel.webview.html).toContain('img-src vscode-resource: data:;')
    delete files['demo.ok']
    page.notifyAddonsChanged()
    await vi.waitFor(() => expect(sent.at(-1)).toEqual({ kind: 'addons.icons', icons: [] }))
  })

  it('保存尚未完成时关闭面板，不访问已释放 webview', async () => {
    const { panel, sent } = makePanel()
    vscodeMock.createWebviewPanel.mockReturnValue(panel)
    let finish!: (value: { ok: true; values: Record<string, boolean> }) => void
    const service = {
      getSnapshot: () => ({ 'test.flag': true }),
      apply: () => new Promise<{ ok: true; values: Record<string, boolean> }>((resolve) => { finish = resolve }),
    }
    const page = createSettingsPage({ extensionUri: 'extension' } as never, service as never,
      { getSnapshot: () => ({}) } as never)
    page.open()
    page.injectMessage({ kind: 'settings.set', values: { 'test.flag': true } })
    page.close()
    finish({ ok: true, values: { 'test.flag': true } })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(sent).toEqual([])
  })

  it.each(['default', 'pub.b/river'])('图表首选保存失败，回读 %s 时对账主题并只回失败快照', async preferred => {
    const { panel, sent } = makePanel()
    vscodeMock.createWebviewPanel.mockReturnValue(panel)
    let stored = { 'appearance.theme': 'default' }
    const update = vi.fn(async () => { stored = { 'appearance.theme': preferred } })
    const service = new SettingsService({ get: <T>() => stored as T, update }, PRODUCTION_SETTING_DEFINITIONS)
    const refreshThemeSelection = vi.fn()
    const page = createSettingsPage({ extensionUri: 'extension' } as never, service,
      { getSnapshot: () => ({}) } as never, undefined, undefined, undefined, undefined, undefined, {
        settingsResourceRoots: () => [], attachSettingsPanel: () => {}, refreshThemeSelection,
      } as never)
    const success = vi.fn()
    service.onChange(success)
    page.open()
    page.injectMessage({ kind: 'settings.set', values: { 'appearance.theme': 'pub.a/aqua' } })
    await vi.waitFor(() => expect(sent).toHaveLength(1))
    expect(sent[0]).toMatchObject({ kind: 'settings.snapshot', values: { 'appearance.theme': preferred } })
    expect(refreshThemeSelection).toHaveBeenCalledOnce()
    expect(update).toHaveBeenCalledTimes(preferred === 'default' ? 2 : 1)
    expect(success).not.toHaveBeenCalled()
  })

  it('外部保存热推给已就绪的设置页，页内保存只确认一次', async () => {
    const { panel, sent } = makePanel()
    vscodeMock.createWebviewPanel.mockReturnValue(panel)
    const store = new Map<string, unknown>()
    const service = new SettingsService({
      get: <T>(key: string) => store.get(key) as T | undefined,
      update: async (key, value) => { store.set(key, value) },
    }, PRODUCTION_SETTING_DEFINITIONS)
    const page = createSettingsPage({ extensionUri: 'extension' } as never, service,
      { getSnapshot: () => ({}) } as never)
    service.onChange(page.notifySettingsChanged)
    page.open()
    page.injectMessage({ kind: 'settings.get' })
    sent.length = 0
    await service.apply({ 'editor.minimapWidth': 150 })
    expect(sent).toEqual([{ kind: 'settings.changed', external: true,
      values: expect.objectContaining({ 'editor.minimapWidth': 150 }) }])
    sent.length = 0
    page.injectMessage({ kind: 'settings.set', values: { 'editor.minimapLive': false } })
    await vi.waitFor(() => expect(sent).toEqual([{ kind: 'settings.changed',
      values: expect.objectContaining({ 'editor.minimapLive': false, 'editor.minimapReading': true, 'editor.minimapWidth': 150 }) }]))
    sent.length = 0
    await service.apply({ 'editor.minimapReading': false })
    expect(sent).toEqual([{ kind: 'settings.changed', external: true,
      values: expect.objectContaining({ 'editor.minimapLive': false, 'editor.minimapReading': false, 'editor.minimapWidth': 150 }) }])
    page.close()
    const reopened = new SettingsService({
      get: <T>(key: string) => store.get(key) as T | undefined,
      update: async (key, value) => { store.set(key, value) },
    }, PRODUCTION_SETTING_DEFINITIONS)
    expect(reopened.getSnapshot()).toMatchObject({
      'editor.minimapLive': false, 'editor.minimapReading': false, 'editor.minimapWidth': 150,
    })
  })

  it('open() 注入语言数据岛并同步 <html lang>（#93 首帧管线）', () => {
    const { panel } = makePanel()
    vscodeMock.createWebviewPanel.mockReturnValue(panel)
    const service = {
      getSnapshot: () => ({}),
      apply: () => Promise.resolve({ ok: true as const, values: {} }),
    }
    const page = createSettingsPage({ extensionUri: 'extension' } as never, service as never,
      { getSnapshot: () => ({}) } as never)
    page.open()
    // mock env.language 为 en：auto 解析为 en，数据岛与 html lang 同步该语言
    expect(panel.webview.html).toContain('<html lang="en">')
    expect(panel.webview.html).toContain('editorThemePreview.js')
    expect(panel.webview.html).toContain('mermaid.js')
    expect(panel.webview.html).toContain('main.css')
    expect(panel.webview.html).toContain('<script type="application/json" id="vsidian-locale">')
    expect(panel.webview.html).toContain('"lang":"en"')
  })

  it('open() 按 appearance.editorTheme 首帧注入 data-vsidian-editor-theme（防闪白）', () => {
    const { panel: refractionPanel } = makePanel()
    vscodeMock.createWebviewPanel.mockReturnValue(refractionPanel)
    const refractionService = {
      getSnapshot: () => ({ 'appearance.editorTheme': 'refraction' }),
      apply: () => Promise.resolve({ ok: true as const, values: {} }),
    }
    const refractionPage = createSettingsPage({ extensionUri: 'extension' } as never, refractionService as never,
      { getSnapshot: () => ({}) } as never)
    refractionPage.open()
    expect(refractionPanel.webview.html).toContain('<html lang="en" data-vsidian-editor-theme="refraction">')
    expect(refractionPanel.webview.html).toContain('<body data-vsidian-editor-theme="refraction">')

    const { panel: defaultPanel } = makePanel()
    vscodeMock.createWebviewPanel.mockReturnValue(defaultPanel)
    const defaultService = {
      getSnapshot: () => ({ 'appearance.editorTheme': 'default' }),
      apply: () => Promise.resolve({ ok: true as const, values: {} }),
    }
    const defaultPage = createSettingsPage({ extensionUri: 'extension' } as never, defaultService as never,
      { getSnapshot: () => ({}) } as never)
    defaultPage.open()
    expect(defaultPanel.webview.html).not.toContain('data-vsidian-editor-theme')
  })

  it('面板隐藏时若编辑器主题已变化，自动刷新缓存 HTML 防重载首帧闪旧主题', () => {
    const { panel } = makePanel()
    vscodeMock.createWebviewPanel.mockReturnValue(panel)
    let currentTheme = 'default'
    const service = {
      getSnapshot: () => ({ 'appearance.editorTheme': currentTheme }),
      apply: () => Promise.resolve({ ok: true as const, values: { 'appearance.editorTheme': currentTheme } }),
    }
    const page = createSettingsPage({ extensionUri: 'extension' } as never, service as never,
      { getSnapshot: () => ({}) } as never)
    page.open()
    const htmlBefore = panel.webview.html
    expect(htmlBefore).not.toContain('data-vsidian-editor-theme')

    // 主题切换后尚未隐藏：不重刷可见面板 HTML（热切由 webview JS 承接）
    currentTheme = 'refraction'
    expect(panel.webview.html).toBe(htmlBefore)

    // 面板隐藏后立即同步缓存 HTML，下次切回重载即直接按新主题首绘
    panel.setHidden()
    expect(panel.webview.html).toContain('<html lang="en" data-vsidian-editor-theme="refraction">')
    expect(panel.webview.html).toContain('<body data-vsidian-editor-theme="refraction">')
  })

  it('notifyLocaleChanged：向自身面板发 locale.changed 携完整新包，标题同步新语言（#96）', () => {
    // 宿主装配（真实链路由 provider 先 installHostLocale 再通知；此处直接
    // 模拟两态：zh 开面板 → 切 en）
    installLocale('zh-cn', zhCn)
    const { panel, sent } = makePanel()
    // createWebviewPanel 的第二参即面板标题（真实 API 语义），mock 回填
    vscodeMock.createWebviewPanel.mockImplementation(((_viewType: unknown, title: string) => {
      panel.title = title
      return panel
    }) as never)
    const service = {
      getSnapshot: () => ({}),
      apply: () => Promise.resolve({ ok: true as const, values: {} }),
    }
    const page = createSettingsPage({ extensionUri: 'extension' } as never, service as never,
      { getSnapshot: () => ({}) } as never)
    page.open()
    expect(panel.title).toBe(zhCn['settings.pageTitle'])
    // 宿主换包发生在通知之前（title 取词即时为新语言）
    installLocale('en', en)
    page.notifyLocaleChanged('en')
    expect(sent).toContainEqual({ kind: 'locale.changed', lang: 'en', messages: en })
    expect(panel.title).toBe(en['settings.pageTitle'])
    // 面板未开时 no-op（不抛错；下次 open 按新快照语言生成）
    page.close()
    page.notifyLocaleChanged('zh-cn')
    expect(sent).toHaveLength(1)
  })

  it('settings.get 应答链附带当前语言包（#96 R1：重载装回旧语言被拉正）', () => {
    const fresh = makePanel()
    vscodeMock.createWebviewPanel.mockReturnValue(fresh.panel)
    // 开面板时语言为 en（数据岛随 HTML 固化为 en——重载后装回的即它）
    let snapshot: Record<string, unknown> = { 'general.language': 'en' }
    const service = {
      getSnapshot: () => snapshot,
      apply: () => Promise.resolve({ ok: true as const, values: {} }),
    }
    const page = createSettingsPage({ extensionUri: 'extension' } as never, service as never,
      { getSnapshot: () => ({}) } as never)
    page.open()
    expect(fresh.panel.webview.html).toContain('"lang":"en"')
    // 开面板后语言切到 zh-cn：重载页面装回 en 数据岛、经 settings.get 回线
    snapshot = { 'general.language': 'zh-cn' }
    page.injectMessage({ kind: 'settings.get' })
    const out = fresh.sent
    const snapshotIdx = out.findIndex((m) => (m as { kind?: string }).kind === 'settings.snapshot')
    const localeIdx = out.findIndex((m) => (m as { kind?: string }).kind === 'locale.changed')
    expect(snapshotIdx).toBeGreaterThanOrEqual(0)
    // 校准消息在快照应答之后（页面先回显值再对齐语言，顺序可观测）
    expect(localeIdx).toBeGreaterThan(snapshotIdx)
    expect(out[localeIdx]).toEqual({ kind: 'locale.changed', lang: 'zh-cn', messages: zhCn })
  })

  it('openWithSection 带 entry（#231）：面板未就绪时挂起，ready 握手补发携带 entry', () => {
    const fresh = makePanel()
    vscodeMock.createWebviewPanel.mockReturnValue(fresh.panel)
    const page = createSettingsPage({ extensionUri: 'extension' } as never,
      { getSnapshot: () => ({}), apply: () => Promise.resolve({ ok: true as const, values: {} }) } as never,
      { getSnapshot: () => ({}) } as never)
    page.open()
    // ready 之前定位：宿主挂起 pendingSection（openStyleReference 命令行为，
    // 打开外观并定位「样式参考」页签——entry 用 overview）
    page.openWithSection('appearance', 'overview')
    expect(fresh.sent.some((m) => (m as { kind?: string }).kind === 'settings.focusSection')).toBe(false)
    page.injectMessage({ kind: 'settings.get' })
    expect(fresh.sent).toContainEqual({ kind: 'settings.focusSection', section: 'appearance', entry: 'overview' })
  })

  it('openWithSection：ready 后直接发送；不带 entry 时消息不含该字段（向后兼容形态）', () => {
    const fresh = makePanel()
    vscodeMock.createWebviewPanel.mockReturnValue(fresh.panel)
    const page = createSettingsPage({ extensionUri: 'extension' } as never,
      { getSnapshot: () => ({}), apply: () => Promise.resolve({ ok: true as const, values: {} }) } as never,
      { getSnapshot: () => ({}) } as never)
    page.open()
    page.injectMessage({ kind: 'settings.get' })
    fresh.sent.length = 0
    page.openWithSection('appearance', 'overview')
    expect(fresh.sent).toContainEqual({ kind: 'settings.focusSection', section: 'appearance', entry: 'overview' })
    page.openWithSection('export')
    expect(fresh.sent).toContainEqual({ kind: 'settings.focusSection', section: 'export' })
    expect(fresh.sent.some((m) => (m as { entry?: unknown }).entry === undefined
      && (m as { kind?: string }).kind === 'settings.focusSection')).toBe(true)
  })

  it('#792 面板先开、组件后注册，定位前补齐已登记设置页的脚本许可目录', () => {
    const { panel } = makePanel()
    vscodeMock.createWebviewPanel.mockReturnValue(panel)
    const roots: string[] = []
    const page = createSettingsPage({ extensionUri: 'extension' } as never,
      { getSnapshot: () => ({}) } as never, { getSnapshot: () => ({}) } as never,
      undefined, undefined, undefined, undefined, undefined, {
        settingsResourceRoots: () => roots, attachSettingsPanel: () => {},
      } as never)
    page.open()
    page.injectMessage({ kind: 'settings.get' })
    roots.push('fixture.demo/dist')
    page.openWithSection('addon-settings', 'addon:fixture.demo/def:flag', { isCurrent: () => true })
    expect(panel.webview.options).toEqual({ enableScripts: true, localResourceRoots: ['extension/out', 'fixture.demo/dist'] })
  })

  it('#792 关闭已定位的组件页，卸载同步推送不应再访问已销毁面板；允许再次打开', () => {
    const first = makePanel()
    const next = makePanel()
    vscodeMock.createWebviewPanel.mockReturnValueOnce(first.panel).mockReturnValueOnce(next.panel)
    const page = createSettingsPage({ extensionUri: 'extension' } as never,
      { getSnapshot: () => ({}) } as never, { getSnapshot: () => ({}) } as never,
      undefined, undefined, undefined, undefined, undefined, {
        settingsResourceRoots: () => [], attachSettingsPanel: () => {},
        settingsPanelDisposed: () => page.notifyAddonsChanged(),
        getState: () => ({ kind: 'addons.state' }),
      } as never)
    page.open()
    expect(() => page.close()).not.toThrow()
    page.openWithSection('addon-settings', 'addon:fixture.demo/def:flag', { isCurrent: () => true })
    page.injectMessage({ kind: 'settings.get' })
    expect(next.sent).toContainEqual({ kind: 'settings.focusSection', section: 'addon-settings',
      entry: 'addon:fixture.demo/def:flag', addonToast: null })
  })

  it('#792 组件反馈只随最新有效定位投递一次，隐藏重载、未就绪关闭不回放', () => {
    const first = makePanel()
    const second = makePanel()
    vscodeMock.createWebviewPanel.mockReturnValueOnce(first.panel).mockReturnValueOnce(second.panel)
    const page = createSettingsPage({ extensionUri: 'extension' } as never,
      { getSnapshot: () => ({}) } as never, { getSnapshot: () => ({}) } as never)
    let valid = true
    const toast = { severity: 'warning', text: { zh: '请先配置路径', en: 'Set the path' } } as const
    const jump = (key: string) => page.openWithSection('addon-settings', 'addon:fixture.demo/def:' + key,
      { toast, isCurrent: () => valid })
    const messages = (p: ReturnType<typeof makePanel>) =>
      p.sent.filter((m) => (m as { kind: string }).kind === 'settings.focusSection')
    jump('old')
    jump('path')
    expect(messages(first)).toEqual([])
    page.injectMessage({ kind: 'settings.get' })
    page.injectMessage({ kind: 'settings.get' })
    expect(messages(first)).toEqual([{ kind: 'settings.focusSection', section: 'addon-settings',
      entry: 'addon:fixture.demo/def:path', addonToast: toast }])
    jump('path')
    expect(messages(first)).toHaveLength(2)
    page.openWithSection('addon-settings', 'addon:fixture.demo/def:path', { isCurrent: () => valid })
    expect(messages(first).at(-1)).toEqual({ kind: 'settings.focusSection', section: 'addon-settings',
      entry: 'addon:fixture.demo/def:path', addonToast: null })
    first.panel.setHidden()
    jump('stale')
    valid = false
    page.injectMessage({ kind: 'settings.get' })
    expect(messages(first)).toHaveLength(3)
    valid = true
    first.panel.setHidden()
    jump('closed')
    page.close()
    page.open()
    page.injectMessage({ kind: 'settings.get' })
    expect(messages(second)).toEqual([])
  })
})

describe('设置页默认编辑器守护接线（#323）', () => {
  const makeService = () => ({
    getSnapshot: () => ({}),
    apply: () => Promise.resolve({ ok: true as const, values: {} }),
  })
  /** 守护 wiring 假件：stateFor 现算值可变（模拟宿主判定翻转），fixNow 记调用 */
  const makeGuard = () => {
    let state: {
      status: 'vsidian' | 'builtin' | 'other' | 'none'
      viewType: string | null
      label: string | null
    } = { status: 'other', viewType: 'x.editor', label: 'X' }
    const calls: number[] = []
    return {
      calls,
      setState(next: typeof state) {
        state = next
      },
      wiring: {
        stateFor: () => ({ ...state }),
        fixNow: () => {
          calls.push(calls.length)
          return Promise.resolve({ ok: true })
        },
      },
    }
  }

  it('defaultEditor.get：以 stateFor 现算载荷应答 defaultEditor.state（装载即拉取）', () => {
    const fresh = makePanel()
    vscodeMock.createWebviewPanel.mockReturnValue(fresh.panel)
    const guard = makeGuard()
    const page = createSettingsPage({ extensionUri: 'extension' } as never,
      makeService() as never, { getSnapshot: () => ({}) } as never,
      undefined, undefined, undefined, undefined, guard.wiring as never)
    page.open()
    fresh.sent.length = 0
    page.injectMessage({ kind: 'defaultEditor.get' })
    expect(fresh.sent).toContainEqual({
      kind: 'defaultEditor.state', status: 'other', viewType: 'x.editor', label: 'X',
    })
  })

  it('defaultEditor.fix：调用守护修复链路，不逐次应答（结果经推送与宿主通知）', async () => {
    const fresh = makePanel()
    vscodeMock.createWebviewPanel.mockReturnValue(fresh.panel)
    const guard = makeGuard()
    const page = createSettingsPage({ extensionUri: 'extension' } as never,
      makeService() as never, { getSnapshot: () => ({}) } as never,
      undefined, undefined, undefined, undefined, guard.wiring as never)
    page.open()
    page.injectMessage({ kind: 'defaultEditor.fix' })
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(guard.calls).toHaveLength(1)
    expect(fresh.sent.filter((m) => (m as { kind?: string }).kind === 'defaultEditor.state'))
      .toHaveLength(0)
  })

  it('notifyDefaultEditorChanged：面板开着推送现算状态；面板未开 no-op', () => {
    const fresh = makePanel()
    vscodeMock.createWebviewPanel.mockReturnValue(fresh.panel)
    const guard = makeGuard()
    const page = createSettingsPage({ extensionUri: 'extension' } as never,
      makeService() as never, { getSnapshot: () => ({}) } as never,
      undefined, undefined, undefined, undefined, guard.wiring as never)
    page.open()
    page.notifyDefaultEditorChanged()
    expect(fresh.sent).toContainEqual({
      kind: 'defaultEditor.state', status: 'other', viewType: 'x.editor', label: 'X',
    })
    // 判定翻转后：推送内容现算（不缓存）
    guard.setState({ status: 'vsidian', viewType: null, label: null })
    fresh.sent.length = 0
    page.notifyDefaultEditorChanged()
    expect(fresh.sent).toContainEqual({
      kind: 'defaultEditor.state', status: 'vsidian', viewType: null, label: null,
    })
    // 面板未开：no-op 不抛错（重开经 defaultEditor.get 重新拉取）
    fresh.sent.length = 0
    page.close()
    expect(() => page.notifyDefaultEditorChanged()).not.toThrow()
    expect(fresh.sent).toHaveLength(0)
  })

  it('未注入守护接线时消息分支静默忽略（不抛错）', () => {
    const fresh = makePanel()
    vscodeMock.createWebviewPanel.mockReturnValue(fresh.panel)
    const page = createSettingsPage({ extensionUri: 'extension' } as never,
      makeService() as never, { getSnapshot: () => ({}) } as never)
    page.open()
    expect(() => {
      page.injectMessage({ kind: 'defaultEditor.get' })
      page.injectMessage({ kind: 'defaultEditor.fix' })
      page.notifyDefaultEditorChanged()
    }).not.toThrow()
    expect(fresh.sent.some((m) => (m as { kind?: string }).kind === 'defaultEditor.state')).toBe(false)
  })
})

describe('设置页附加组件主题目录拉取（#546 T07）', () => {
  it('#871 设置页来源选择转发至接线', () => {
    const fresh = makePanel()
    vscodeMock.createWebviewPanel.mockReturnValue(fresh.panel)
    const addons = { handleSettingsMessage: vi.fn(), settingsResourceRoots: () => [], attachSettingsPanel: () => {} }
    const page = createSettingsPage({ extensionUri: 'extension' } as never, { getSnapshot: () => ({}) } as never,
      { getSnapshot: () => ({}) } as never, undefined, undefined, undefined, undefined, undefined, addons as never)
    page.open()
    const request = { kind: 'addonCallouts.select', id: 'review', addonId: 'b.demo' }
    page.injectMessage(request)
    expect(addons.handleSettingsMessage).toHaveBeenCalledWith(fresh.panel.webview, request)
  })
  it('addons.themesGet 转发给附加组件接线（主题目录装载回填不被静默丢弃）', () => {
    const fresh = makePanel()
    vscodeMock.createWebviewPanel.mockReturnValue(fresh.panel)
    const handleSettingsMessage = vi.fn((_webview: unknown, _message: unknown) => true)
    const addons = {
      handleSettingsMessage,
      settingsResourceRoots: () => [],
      attachSettingsPanel: () => {},
      settingsPanelDisposed: () => {},
    }
    const page = createSettingsPage({ extensionUri: 'extension' } as never,
      {
        getSnapshot: () => ({}),
        apply: () => Promise.resolve({ ok: true as const, values: {} }),
      } as never,
      { getSnapshot: () => ({}) } as never,
      undefined, undefined, undefined, undefined, undefined, addons as never)
    page.open()
    page.injectMessage({ kind: 'addons.themesGet' })
    expect(handleSettingsMessage).toHaveBeenCalledTimes(1)
    expect(handleSettingsMessage.mock.calls[0]?.[0]).toBe(fresh.panel.webview)
    expect(handleSettingsMessage.mock.calls[0]?.[1]).toEqual({ kind: 'addons.themesGet' })
    const preview = { kind: 'addons.diagramPreview', requestId: 'sample-1', themeRef: 'demo.pack/aqua' }
    page.injectMessage(preview)
    expect(handleSettingsMessage).toHaveBeenLastCalledWith(fresh.panel.webview, preview)
    for (const message of [
      { kind: 'addons.suggestionsGet' },
      { kind: 'addons.suggestionsUpdate', change: { type: 'toggle', purpose: 'wikilink', enabled: false } },
    ]) {
      page.injectMessage(message)
      expect(handleSettingsMessage).toHaveBeenLastCalledWith(fresh.panel.webview, message)
    }
  })
})

describe('设置页会话内 UI 态恢复（webview 上报 uiState，重开/重载握手补发）', () => {
  const makeService = () => ({
    getSnapshot: () => ({}),
    apply: () => Promise.resolve({ ok: true as const, values: {} }),
  })
  const kinds = (sent: unknown[]) => sent.map((m) => (m as { kind?: string }).kind)
  const focusSent = (sent: unknown[]) =>
    sent.filter((m) => (m as { kind?: string }).kind === 'settings.focusSection')

  it('webview 上报 uiState → 宿主记忆（getInfo.uiState 可观测）；未上报时为 undefined', () => {
    const fresh = makePanel()
    vscodeMock.createWebviewPanel.mockReturnValue(fresh.panel)
    const page = createSettingsPage({ extensionUri: 'extension' } as never,
      makeService() as never, { getSnapshot: () => ({}) } as never)
    expect(page.getInfo().uiState).toBeUndefined()
    page.open()
    page.injectMessage({ kind: 'settings.uiState', section: 'appearance', scrollTop: 120 })
    expect(page.getInfo().uiState).toEqual({ section: 'appearance', scrollTop: 120 })
  })

  it.each(['appearance', 'display'])('面板重开：%s 分页在 settings.get 握手后恢复滚动', (section) => {
    const page = createSettingsPage({ extensionUri: 'extension' } as never,
      makeService() as never, { getSnapshot: () => ({}) } as never)
    const first = makePanel()
    vscodeMock.createWebviewPanel.mockReturnValue(first.panel)
    page.open()
    page.injectMessage({ kind: 'settings.uiState', section, scrollTop: 120 })
    page.close()
    const second = makePanel()
    vscodeMock.createWebviewPanel.mockReturnValue(second.panel)
    page.open()
    // 与 pendingSection 同模式：webview 未装载完成（未 settings.get）前补发会被忽略
    expect(focusSent(second.sent)).toHaveLength(0)
    page.injectMessage({ kind: 'settings.get' })
    expect(second.sent).toContainEqual({ kind: 'settings.focusSection', section, scroll: 120 })
  })

  it('无 UI 态记忆（此前会话未到过设置页或从未切页滚动）：重开握手不补发定位', () => {
    const page = createSettingsPage({ extensionUri: 'extension' } as never,
      makeService() as never, { getSnapshot: () => ({}) } as never)
    const first = makePanel()
    vscodeMock.createWebviewPanel.mockReturnValue(first.panel)
    page.open()
    page.injectMessage({ kind: 'settings.get' })
    page.close()
    const second = makePanel()
    vscodeMock.createWebviewPanel.mockReturnValue(second.panel)
    page.open()
    page.injectMessage({ kind: 'settings.get' })
    expect(focusSent(second.sent)).toHaveLength(0)
  })

  it('显式定位优先于恢复：pendingSection 在场时握手只补发显式定位，不发恢复', () => {
    const page = createSettingsPage({ extensionUri: 'extension' } as never,
      makeService() as never, { getSnapshot: () => ({}) } as never)
    const first = makePanel()
    vscodeMock.createWebviewPanel.mockReturnValue(first.panel)
    page.open()
    page.injectMessage({ kind: 'settings.uiState', section: 'appearance', scrollTop: 120 })
    page.close()
    const second = makePanel()
    vscodeMock.createWebviewPanel.mockReturnValue(second.panel)
    page.openWithSection('keybindings')
    page.injectMessage({ kind: 'settings.get' })
    expect(focusSent(second.sent)).toEqual([{ kind: 'settings.focusSection', section: 'keybindings' }])
  })

  it('面板隐藏重载（panel 不换）再次握手：补发幂等，滚动值不丢', () => {
    const fresh = makePanel()
    vscodeMock.createWebviewPanel.mockReturnValue(fresh.panel)
    const page = createSettingsPage({ extensionUri: 'extension' } as never,
      makeService() as never, { getSnapshot: () => ({}) } as never)
    page.open()
    page.injectMessage({ kind: 'settings.get' })
    page.injectMessage({ kind: 'settings.uiState', section: 'appearance', scrollTop: 120 })
    // retainContextWhenHidden 不开：切走标签 webview 即释放重载，panel 对象
    // 不变、settings.get 再次到达——恢复消息须再次补发（每次握手恢复）
    page.injectMessage({ kind: 'settings.get' })
    expect(focusSent(fresh.sent)).toEqual([
      { kind: 'settings.focusSection', section: 'appearance', scroll: 120 },
    ])
    expect(kinds(fresh.sent).filter((k) => k === 'settings.snapshot')).toHaveLength(2)
  })

  it('面板隐藏重置 ready：显式定位走挂起-握手补发，stale-ready 窗口不被恢复覆盖', () => {
    // 审查发现（stale-ready）：面板切后台时 webview 释放但 panel 不 dispose，
    // ready 若保持 true，openWithSection 的立即 postMessage 会落入已卸载的
    // webview 而丢失，随后重载握手按记忆补发恢复——显式定位被覆盖
    const fresh = makePanel()
    vscodeMock.createWebviewPanel.mockReturnValue(fresh.panel)
    const page = createSettingsPage({ extensionUri: 'extension' } as never,
      makeService() as never, { getSnapshot: () => ({}) } as never)
    page.open()
    page.injectMessage({ kind: 'settings.get' })
    page.injectMessage({ kind: 'settings.uiState', section: 'keybindings', scrollTop: 40 })
    // 面板切后台（webview 即将释放重载）：ready 必须重置
    fresh.panel.setHidden()
    page.openWithSection('appearance')
    // ready 已重置：定位挂起，不得向已卸载的 webview 立即发送
    expect(focusSent(fresh.sent)).toHaveLength(0)
    // 重载完成握手：补发显式定位（而非恢复 keybindings 记忆）
    page.injectMessage({ kind: 'settings.get' })
    expect(focusSent(fresh.sent)).toEqual([{ kind: 'settings.focusSection', section: 'appearance' }])
  })

  it('uiState 带 state 载荷：宿主原样记忆（getInfo 可观测），重开握手补发携带', () => {
    const page = createSettingsPage({ extensionUri: 'extension' } as never,
      makeService() as never, { getSnapshot: () => ({}) } as never)
    const first = makePanel()
    vscodeMock.createWebviewPanel.mockReturnValue(first.panel)
    page.open()
    const state = { query: '粗体', keyQuery: '', searchMode: 'text', filter: 'userAssigned' }
    page.injectMessage({ kind: 'settings.uiState', section: 'keybindings', scrollTop: 90, state })
    expect(page.getInfo().uiState).toEqual({ section: 'keybindings', scrollTop: 90, state })
    page.close()
    const second = makePanel()
    vscodeMock.createWebviewPanel.mockReturnValue(second.panel)
    page.open()
    page.injectMessage({ kind: 'settings.get' })
    expect(second.sent).toContainEqual({
      kind: 'settings.focusSection', section: 'keybindings', scroll: 90, state,
    })
  })

  it('同分页滚动上报（无 state）保留记忆的 state；跨分页上报（无 state）清除', () => {
    const fresh = makePanel()
    vscodeMock.createWebviewPanel.mockReturnValue(fresh.panel)
    const page = createSettingsPage({ extensionUri: 'extension' } as never,
      makeService() as never, { getSnapshot: () => ({}) } as never)
    page.open()
    const state = { query: '粗体' }
    page.injectMessage({ kind: 'settings.uiState', section: 'keybindings', scrollTop: 0, state })
    // 滚动上报不带 state（输入态未变省载荷）：同分页不得丢已记忆的 state
    page.injectMessage({ kind: 'settings.uiState', section: 'keybindings', scrollTop: 300 })
    expect(page.getInfo().uiState).toEqual({ section: 'keybindings', scrollTop: 300, state })
    // 切页上报不带 state（目标分页无输入态）：记忆随分页切换清除
    page.injectMessage({ kind: 'settings.uiState', section: 'editor', scrollTop: 0 })
    expect(page.getInfo().uiState).toEqual({ section: 'editor', scrollTop: 0 })
  })

  it('关于页消息：about.get 回版本与 API 版本；about.copySkillPrompt 按生效语言写剪贴板并回执（关闭后不写已释放 webview）', async () => {
    const { panel, sent } = makePanel()
    vscodeMock.createWebviewPanel.mockReturnValue(panel)
    vscodeMock.writeClipboard.mockReset()
    vscodeMock.writeClipboard.mockResolvedValue(undefined)
    const service = {
      getSnapshot: () => ({ 'general.language': 'zh-cn' }),
      apply: () => Promise.resolve({ ok: true as const, values: {} }),
    }
    const page = createSettingsPage(
      { extensionUri: 'extension', extension: { packageJSON: { version: '1.23.0' } } } as never,
      service as never,
      { getSnapshot: () => ({}) } as never,
    )
    page.open()

    page.injectMessage({ kind: 'about.get' })
    expect(sent).toContainEqual({ kind: 'about.state', version: '1.23.0', apiVersion: ADDON_API_VERSION })

    sent.length = 0
    page.injectMessage({ kind: 'about.copySkillPrompt' })
    await vi.waitFor(() => expect(sent).toContainEqual({ kind: 'about.copySkillPromptResult', ok: true }))
    expect(vscodeMock.writeClipboard).toHaveBeenCalledWith(zhCn['about.agentSkillPrompt'])

    // 剪贴板写入失败回 ok: false
    sent.length = 0
    vscodeMock.writeClipboard.mockRejectedValueOnce(new Error('denied'))
    page.injectMessage({ kind: 'about.copySkillPrompt' })
    await vi.waitFor(() => expect(sent).toContainEqual({ kind: 'about.copySkillPromptResult', ok: false }))

    // 写入尚未完成即关闭面板：不得访问已释放 webview
    sent.length = 0
    let settle!: () => void
    vscodeMock.writeClipboard.mockImplementationOnce(() => new Promise<void>((resolve) => { settle = resolve }))
    page.injectMessage({ kind: 'about.copySkillPrompt' })
    page.close()
    settle()
    await new Promise((resolve) => setTimeout(resolve, 0))
    expect(sent).toEqual([])
  })
})
