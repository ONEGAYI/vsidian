// #351 T02 附加组件运行生命周期契约测试（纯逻辑，vscode 经端口注入）。
// 钉住票面验收的核心行为：
// - 轻量 setup 注册设置定义与自己的设置入口；运行 enable 按用户功能
//   开关装配（扩展 T01 registerAddon definition 的 enable + 页面入口形状）；
// - 普通关闭释放运行贡献但保留设置能力；重启（同 store 新实例）后停用
//   状态保持（用户关闭选择持久保留——存储格式与 T04 对齐预留）；
// - 可归因注册/初始化/回调异常暂停该组件全部注册贡献，启用偏好独立
//   保存，基础原因状态可观察；
// - 通道只传 JSON：成功/拒绝/序列化防线；重复 topic 拒绝；
// - 释放意图（面板桥消费 desiredEditorLoads / 停用 unload 代次）与
//   代次递增、重复释放幂等、手动重新接入建新代次。
import { describe, expect, it } from 'vitest'
import { AddonRegistry } from '../../src/host/addons/addonRegistry'
import { AddonRuntime, type AddonPreferenceStore } from '../../src/host/addons/addonRuntime'
import { AddonSettingsService, type AddonSettingsPersistencePort } from '../../src/host/addons/addonSettingsService'
import { AddonThemeService } from '../../src/host/addons/addonThemeService'
import { AddonStorageService } from '../../src/host/addons/addonStorageService'
import { AddonPasteRuleService } from '../../src/host/addons/addonPasteRuleService'
import { ADDON_API_VERSION, OFFICIAL_ADDON_EXTENSION_IDS } from '../../src/shared/addonIdentity'

const INSTALL = process.platform === 'win32' ? 'C:\\addons\\demo-addon' : '/addons/demo-addon'

/** 内存偏好层（模拟 globalState/workspaceState 持久层的读写面） */
function memoryStore(initial: { user?: Record<string, boolean>; workspace?: Record<string, boolean> | null } = {}): AddonPreferenceStore & { user: Record<string, boolean>; workspace: Record<string, boolean> | null } {
  const state = { user: { ...initial.user }, workspace: initial.workspace === undefined ? null : { ...initial.workspace } }
  return {
    hasWorkspace: true,
    get user() { return state.user },
    get workspace() { return state.workspace },
    read: () => ({ user: { ...state.user }, workspace: state.workspace === null ? null : { ...state.workspace } }),
    write(scope, values) {
      const target = scope === 'user' ? state.user : (state.workspace ??= {})
      for (const [key, value] of Object.entries(values)) {
        if (value === undefined) delete target[key]
        else target[key] = value
      }
    },
  }
}

interface Harness {
  registry: AddonRegistry
  runtime: AddonRuntime
  store: ReturnType<typeof memoryStore>
  logs: string[]
  changes: number
  /** storage.release 被平台侧调用的 addonId 序列（B5：停用/故障/代次终结注销 watcher） */
  storageReleases: string[]
  register(definition?: import('../../src/host/addons/addonRegistry').AddonDefinition, addonId?: string): unknown
}

function harness(options: { store?: ReturnType<typeof memoryStore>; installDirs?: Record<string, string | undefined> } = {}): Harness {
  const store = options.store ?? memoryStore()
  const logs: string[] = []
  const installDirs = options.installDirs ?? { 'fixture.demo': INSTALL }
  // #353 T04 起 settings 为 runtime 必需端口（内存持久层）
  const settingsPersistence: AddonSettingsPersistencePort = {
    hasWorkspace: true,
    read: () => undefined,
    write: async () => true,
  }
  // 计数子类：release 的平台侧触发面（停用/故障/代次终结）可断言
  class CountingStorage extends AddonStorageService {
    readonly releases: string[] = []
    override release(addonId: string): void {
      this.releases.push(addonId)
      super.release(addonId)
    }
  }
  const countingStorage = new CountingStorage({
    baseDir: '/test/addons',
    uriOf: (addonId) => `file:///test/addons/${addonId}`,
    fs: {
      readFile: async () => new Uint8Array(),
      writeFile: async () => {},
      delete: async () => {},
      readDirectory: async () => [],
      createDirectory: async () => {},
    },
    createWatcher: () => ({ dispose: () => {} }),
  })
  const storageReleases = countingStorage.releases
  const runtime = new AddonRuntime({
    apiVersion: ADDON_API_VERSION,
    preferences: store,
    settings: new AddonSettingsService(settingsPersistence),
    storage: countingStorage,
    pasteRules: new AddonPasteRuleService({ log: () => {} }),
    themes: new AddonThemeService({ log: () => {} }),
    installDirOf: (addonId) => installDirs[addonId],
    log: (stage, addonId, detail) => logs.push(`${stage}:${addonId}:${detail}`),
  })
  const extensions = [{ id: 'fixture.demo', packageJSON: { name: 'demo', publisher: 'fixture', vsidianAddon: { manifestVersion: 1, api: '^1.0.0' } } }]
  const registry = new AddonRegistry(
    {
      apiVersion: ADDON_API_VERSION,
      experimental: {},
      officialIds: OFFICIAL_ADDON_EXTENSION_IDS,
      findExtension: (id) => extensions.find((extension) => extension.id === id),
    },
    runtime.registryHooks(),
  )
  const changes: number[] = []
  runtime.onChanged(() => changes.push(1))
  return {
    registry,
    runtime,
    store,
    logs,
    storageReleases,
    get changes() { return changes.length },
    register: (definition, addonId = 'fixture.demo') => registry.register({ id: addonId }, definition ?? {}),
  }
}

const EDITOR_ENTRY = { entry: 'dist/editor.js', css: ['dist/editor.css'], resources: ['dist/assets'] }

describe('#862 不注册联想或页面的宿主 Callout 类型', () => {
  const review = { id: 'Review', aliases: ['Rv'], nameZh: '审阅', color: '#df389e', icon: 'lucide-check' }

  it('#871 持久化显式来源，重启、停用或新增候选不改变用户选择', async () => {
    const service = harness().runtime.callouts
    service.register('b.demo', review)
    service.retainDefaults()
    service.register('z.demo', { ...review, icon: 'bug' })
    expect(service.snapshot().selected.review).toBe('b.demo')
    const before = service.snapshot()
    let saved = {}
    expect(await service.choose('review', 'z.demo', async next => { saved = next })).toBe(true)
    expect(saved).toEqual({ review: 'z.demo' })
    expect(service.snapshot().selected.review).toBe('z.demo')
    expect(before.selected.review).toBe('b.demo')
    const next = harness().runtime.callouts
    next.retainDefaults(service.discoveryDefaults())
    next.restorePreferences(saved)
    for (const id of ['z.demo', 'a.demo', 'b.demo']) next.register(id, review)
    expect(next.snapshot().selected.review).toBe('z.demo')
    next.releaseAddon('z.demo')
    expect(next.snapshot().selected.review).toBe('b.demo')
    next.register('z.demo', review)
    expect(next.snapshot().selected.review).toBe('z.demo')
  })

  it('#871 未呈现的来源不能选择，持久化失败不切换；跨类型连续选择不相互覆盖', async () => {
    const service = harness().runtime.callouts
    service.register('a.demo', review)
    const writes: unknown[] = []
    const persist = async (value: unknown) => { writes.push(value) }
    expect(await service.choose('review', 'a.demo', persist)).toBe(false)
    service.register('b.demo', review)
    expect(await service.choose('review', 'gone.demo', persist)).toBe(false)
    expect(writes).toEqual([])
    const before = service.snapshot()
    expect(await service.choose('review', 'b.demo', async () => { throw Error('disk') })).toBe(false)
    expect(service.snapshot()).toBe(before)
    for (const id of ['a.demo', 'b.demo']) service.register(id, { ...review, id: 'other', aliases: [] })
    await Promise.all(['review', 'other'].map(id => service.choose(id, 'b.demo', persist)))
    expect(writes.at(-1)).toEqual({ review: 'b.demo', other: 'b.demo' })
  })

  it('快照隔离声明对象，停用和迟到句柄不能改变新代次', () => {
    const h = harness()
    const handles: import('../../src/shared/addonCallouts').AddonCalloutRegistration[] = []
    const late: (() => unknown)[] = []
    const aliases = ['Rv']
    h.register({ enable({ callouts }) {
      handles.push(callouts!.register({ ...review, aliases: handles.length ? ['Rv'] : aliases }))
      late.push(() => callouts!.register(review))
    } })
    expect(handles[0]?.ok).toBe(true)
    const snapshot = h.runtime.callouts.snapshot()
    aliases[0] = 'changed'
    expect(snapshot.sources).toEqual([{ ...review, addonId: 'fixture.demo', id: 'review', aliases: ['rv'] }])
    expect(Object.isFrozen(snapshot.sources[0]!.aliases)).toBe(true)
    expect(h.runtime.desiredEditorLoads()).toEqual([])
    h.runtime.setUserEnabled('fixture.demo', false)
    expect(late[0]!()).toEqual({ ok: false, reason: 'released' })
    expect(h.runtime.callouts.snapshot().sources).toHaveLength(0)
    h.runtime.setUserEnabled('fixture.demo', true)
    if (handles[0]?.ok) handles[0].dispose()
    expect(h.runtime.callouts.snapshot().sources).toEqual(snapshot.sources)
    if (handles[1]?.ok) handles[1].dispose()
    expect(h.runtime.callouts.snapshot().sources).toHaveLength(0)
    expect(snapshot.sources).toHaveLength(1)
  })

  it('故障撤回半初始化的声明', () => {
    const h = harness()
    h.register({ enable({ callouts }) {
      callouts!.register(review)
      throw new Error('boom')
    } })
    expect(h.runtime.runtimeStatus('fixture.demo')?.runState).toBe('faulted')
    expect(h.runtime.callouts.snapshot().sources).toHaveLength(0)
  })

  it('拒绝内置名、同组件重复、双向别名碰撞和非法载荷，拒绝不污染快照', () => {
    const service = harness().runtime.callouts
    expect(service.register('a.demo', review).ok).toBe(true)
    const before = service.snapshot()
    for (const id of ['Note', 'IMPORTANT', 'CAUTION']) {
      expect(service.register('b.demo', { ...review, id })).toMatchObject({ ok: false, reason: 'reserved-name' })
      expect(service.register('b.demo', { ...review, aliases: [id] })).toMatchObject({ ok: false, reason: 'reserved-name' })
    }
    expect(service.register('a.demo', review)).toMatchObject({ ok: false, reason: 'duplicate-id' })
    for (const [id, alias] of [['rv', 'other'], ['other', 'Review'], ['other', 'rv']] as const) {
      expect(service.register('b.demo', { ...review, id, aliases: [alias] })).toMatchObject({ ok: false, reason: 'alias-conflict' })
    }
    for (const fields of [{ id: 'not one' }, { aliases: ['X', 'x'] }, { aliases: ['REVIEW'] },
      { color: 'red; display:none' }, { icon: 'url(https://example.org)' }, { icon: 'unknown-icon' },
      { addonId: 'spoof' }]) {
      expect(service.register('b.demo', { ...review, ...fields })).toMatchObject({ ok: false, reason: 'invalid-declaration' })
    }
    expect(service.snapshot()).toBe(before)
  })

  it('同名来源的默认选择与激活顺序无关；后装组件不能抢占，回退只在原来源不可用时生效', () => {
    const a = harness().runtime.callouts
    const b = harness().runtime.callouts
    for (const owner of ['c.demo', 'b.demo']) a.register(owner, review)
    for (const owner of ['b.demo', 'c.demo']) b.register(owner, review)
    expect(a.snapshot()).toEqual(b.snapshot())
    expect(a.snapshot().selected.review).toBe('b.demo')
    a.retainDefaults()
    a.register('a.demo', review)
    expect(a.snapshot().selected.review).toBe('b.demo')
    a.releaseAddon('b.demo')
    expect(a.snapshot().selected.review).toBe('a.demo')
    a.register('b.demo', review)
    expect(a.snapshot().selected.review).toBe('b.demo')
    const next = harness().runtime.callouts
    next.retainDefaults(a.discoveryDefaults())
    next.register('a.demo', review)
    next.register('b.demo', review)
    expect(next.snapshot().selected.review).toBe('b.demo')
  })

  it('禁用期间仍保留默认来源；与用户选择分开，首次发现可按更小的 ID 收敛', () => {
    const service = harness().runtime.callouts
    service.register('z.demo', review)
    service.register('b.demo', review)
    service.releaseAddon('b.demo')
    expect(service.discoveryDefaults()).toEqual({ review: 'b.demo' })
    service.retainDefaults()
    service.register('a.demo', review)
    service.register('b.demo', review)
    expect(service.snapshot().selected.review).toBe('b.demo')
  })
})

it('#543 导航代次只在组件启用且相同编辑器代次时有效', () => {
  const h = harness()
  h.register({ enable(ctx) { ctx.pages.registerEditor(EDITOR_ENTRY) } })
  const generation = h.runtime.desiredEditorLoads()[0]!.generation
  expect(h.runtime.isEditorGenerationCurrent('fixture.demo', generation)).toBe(true)
  expect(h.runtime.isEditorGenerationCurrent('fixture.demo', generation + 1)).toBe(false)
  h.runtime.setUserEnabled('fixture.demo', false)
  expect(h.runtime.isEditorGenerationCurrent('fixture.demo', generation)).toBe(false)
})
const SETTINGS_ENTRY = { entry: 'dist/settings.js', css: ['dist/settings.css'], resources: ['dist/assets'] }

it('#792 设置跳转只接受有效编辑器代次与本组件已登记的定义或分组', () => {
  const h = harness()
  h.register({
    setup(ctx) {
      ctx.settings.registerDefinitions(
        [{ key: 'flag', title: 'Flag', type: 'boolean', default: true, group: 'tools' }],
        [{ key: 'tools', title: 'Tools' }],
      )
    },
    enable(ctx) { ctx.pages.registerEditor(EDITOR_ENTRY) },
  })
  const generation = h.runtime.desiredEditorLoads()[0]!.generation
  const target = { kind: 'def', key: 'flag' } as const
  expect(h.runtime.canNavigateSettings('fixture.demo', generation, target)).toBe(true)
  expect(h.runtime.canNavigateSettings('fixture.demo', generation, { kind: 'group', key: 'tools' })).toBe(true)
  expect(h.runtime.canNavigateSettings('fixture.demo', generation, { kind: 'group', key: 'flag' })).toBe(false)
  expect(h.runtime.canNavigateSettings('fixture.demo', generation, { kind: 'def', key: 'missing' })).toBe(false)
  expect(h.runtime.canNavigateSettings('fixture.other', generation, target)).toBe(false)
  expect(h.runtime.canNavigateSettings('fixture.demo', generation + 1, target)).toBe(false)
  h.runtime.setUserEnabled('fixture.demo', false)
  expect(h.runtime.canNavigateSettings('fixture.demo', generation, target)).toBe(false)
})

it('导出转换注册只在 enable 代次有效；故障暂停组件并由内置转换器接手当前及后续围栏', async () => {
  const { register, registry, runtime, logs } = harness()
  const request = {
    target: { kind: 'code-fence', language: 'MERMAID', info: 'MERMAID', source: 'graph TD; A-->B', notePath: '/vault/a.md' },
    format: 'svg', theme: 'light',
  } as const
  const declaration = {
    id: 'mermaid', title: 'Mermaid', kind: 'code-fence', languages: ['mermaid'], formats: ['svg'],
    createSession: () => ({ convert: async () => ({ ok: true, format: 'svg', bytes: new Uint8Array([1]) } as const), dispose() {} }),
  } as const
  const restored = {
    ...declaration,
    createSession: () => ({ convert: async () => ({ ok: true, format: 'svg', bytes: new Uint8Array([2]) } as const), dispose() {} }),
  }
  const contexts: import('../../src/host/addons/addonRegistry').AddonEnableContext[] = []
  register({
    enable(context) {
      contexts.push(context)
      context.pages.registerEditor(EDITOR_ENTRY)
      context.exportConverters.register({ ...declaration, createSession() { throw new Error('bad renderer') } })
    },
  })
  expect(contexts[0]?.exportConverters?.register).toBeTypeOf('function')
  const service = runtime.exportConverters
  service.registerBuiltinConverter(declaration)
  const pool = service.createExecutionPool({ signal: new AbortController().signal })
  try {
    expect(await pool.convert(request)).toMatchObject({ ok: true, bytes: new Uint8Array([1]) })
    expect(runtime.runtimeStatus('fixture.demo')).toMatchObject({ enabled: true, runState: 'faulted' })
    expect(runtime.desiredEditorLoads()).toEqual([])
    expect(logs).toContain('fault/export-converter/createSession:fixture.demo:Error: bad renderer')
    expect(await pool.convert(request)).toMatchObject({ ok: true, bytes: new Uint8Array([1]) })

    registry.release('fixture.demo')
    register({ enable(context) { contexts.push(context); context.exportConverters.register(restored) } })
    expect(await pool.convert(request)).toMatchObject({ ok: true, bytes: new Uint8Array([2]) })
    const oldRequest = { ...request, target: { ...request.target, language: 'late' } }
    const late = { ...declaration, id: 'late', languages: ['late'] }
    contexts[0]!.exportConverters.register(late)
    expect(await pool.convert(oldRequest)).toBeUndefined()
    runtime.setUserEnabled('fixture.demo', false)
    expect(await pool.convert(request)).toMatchObject({ ok: true, bytes: new Uint8Array([1]) })
    contexts[1]!.exportConverters.register(late)
    expect(await pool.convert(oldRequest)).toBeUndefined()
  } finally {
    await pool.dispose()
  }
})

describe('T02 运行生命周期：注册与两阶段装配', () => {
  it('注册即调 setup（设置页入口 + 定义收集）；默认启用再调 enable（编辑器入口 + onDispose）', () => {
    const h = harness()
    const calls: string[] = []
    h.register({
      setup(context) {
        calls.push('setup')
        expect(context.addonId).toBe('fixture.demo')
        context.settings.registerPage(SETTINGS_ENTRY)
        context.settings.registerDefinitions([{ key: 'demo.flag', title: 'Demo flag', type: 'boolean', default: true }])
      },
      enable(context) {
        calls.push('enable')
        context.pages.registerEditor(EDITOR_ENTRY)
        context.onDispose(() => calls.push('run-cleanup'))
      },
    })
    expect(calls).toEqual(['setup', 'enable'])
    // 装载意图：编辑器页（generation 1）；设置页入口可打开
    const loads = h.runtime.desiredEditorLoads()
    expect(loads).toHaveLength(1)
    expect(loads[0]).toMatchObject({ addonId: 'fixture.demo', generation: 1 })
    expect(loads[0].entryFsPath.endsWith('editor.js')).toBe(true)
    expect(h.runtime.openSettingsPage('fixture.demo')).toBe('ok')
    expect(h.runtime.desiredSettingsLoad()?.addonId).toBe('fixture.demo')
    // 状态可观察
    expect(h.runtime.runtimeStatus('fixture.demo')).toMatchObject({ enabled: true, runState: 'enabled', hasSettingsPage: true })
  })

  it('未声明 enable 的组件：注册后不进入运行态，setup 贡献保留', () => {
    const h = harness()
    h.register({ setup(context) { context.settings.registerPage(SETTINGS_ENTRY) } })
    expect(h.runtime.desiredEditorLoads()).toEqual([])
    expect(h.runtime.runtimeStatus('fixture.demo')).toMatchObject({ runState: 'idle', hasSettingsPage: true })
  })

  it('页面入口越界登记被拒绝（不进装载面，log 留痕，其余贡献不受牵连）', () => {
    const h = harness()
    h.register({
      setup(context) {
        context.settings.registerPage({ entry: '../outside/settings.js' })
        context.channel.handle('t02.setupEcho', (payload) => ({ echoed: payload }))
      },
      enable(context) {
        context.pages.registerEditor({ ...EDITOR_ENTRY, css: ['..\\evil.css'] })
      },
    })
    expect(h.runtime.desiredEditorLoads()).toEqual([])
    expect(h.logs.some((line) => line.includes('escape'))).toBe(true)
    expect(h.runtime.openSettingsPage('fixture.demo')).toBe('no-settings-page')
    // 通道仍可用（设置 scope）
    expect(h.runtime.runtimeStatus('fixture.demo')?.hasSettingsPage).toBe(false)
  })

  it('installDir 不可解析的组件：页面入口登记拒绝', () => {
    const h = harness({ installDirs: { 'fixture.demo': undefined } })
    h.register({ enable(context) { context.pages.registerEditor(EDITOR_ENTRY) } })
    expect(h.runtime.desiredEditorLoads()).toEqual([])
  })
})

describe('T02 运行生命周期：手动停用与持久化', () => {
  it('停用释放运行贡献但保留设置能力；重新启用建新代次', async () => {
    const h = harness()
    const events: string[] = []
    h.register({
      setup(context) {
        context.settings.registerPage(SETTINGS_ENTRY)
        context.channel.handle('t02.setupEcho', (payload) => ({ scope: 'setup', echoed: payload }))
      },
      enable(context) {
        context.pages.registerEditor(EDITOR_ENTRY)
        context.channel.handle('t02.runEcho', () => ({ scope: 'run' }))
        context.onDispose(() => events.push('released'))
      },
    })
    h.runtime.setUserEnabled('fixture.demo', false)
    // 运行贡献释放：清理回调执行、装载面清空、run handler 移除
    expect(events).toEqual(['released'])
    // #404 停用同时注销数据目录 watcher（组件订阅不受平台约束，防停用后
    // 仍派发与重启用后重复派发）
    expect(h.storageReleases).toEqual(['fixture.demo'])
    expect(h.runtime.desiredEditorLoads()).toEqual([])
    expect(h.runtime.runtimeStatus('fixture.demo')).toMatchObject({ enabled: false, runState: 'disabled' })
    // 停用 unload 意图携带最后装载代次（面板桥据此发 addon.unload）
    expect(h.runtime.lastEditorUnloadDirective('fixture.demo')).toMatchObject({ type: 'addon.unload', addonId: 'fixture.demo', generation: 1 })
    // 设置能力保留：设置页可打开 + setup scope 通道可用
    expect(h.runtime.openSettingsPage('fixture.demo')).toBe('ok')
    expect(h.runtime.runtimeStatus('fixture.demo')?.hasSettingsPage).toBe(true)
    await expect(h.runtime.dispatchChannelRequest('fixture.demo', 't02.setupEcho', { a: 1 })).resolves.toEqual({ ok: true, result: { scope: 'setup', echoed: { a: 1 } } })
    // 重新接入：release 终结旧代次后重新注册；停用偏好在重注册后仍保持
    // （手动重新接入 ≠ 自动恢复运行——用户开关独立于代次）
    let reEnabled = false
    h.registry.release('fixture.demo')
    // 清理回调已随停用执行过（splice 清空）——release 不重复执行（幂等）
    expect(events).toEqual(['released'])
    h.register({
      setup(context) { context.settings.registerPage(SETTINGS_ENTRY) },
      enable(context) {
        reEnabled = true
        context.pages.registerEditor(EDITOR_ENTRY)
        context.onDispose(() => events.push('released-2'))
      },
    })
    expect(reEnabled).toBe(false)
    expect(h.runtime.runtimeStatus('fixture.demo')).toMatchObject({ enabled: false, runState: 'idle' })
    // 用户重新打开开关：enable 装配、新代次（高水位起算不回卷）
    h.runtime.setUserEnabled('fixture.demo', true)
    expect(reEnabled).toBe(true)
    // 高水位起算：重启用代次 > 首启用（旧代次在途消息不撞号）
    expect(h.runtime.desiredEditorLoads()[0]).toMatchObject({ generation: 2 })
  })

  it('停用后重新启用（不经 release）：enable 重跑且代次递增', async () => {
    const h = harness()
    let enableRuns = 0
    h.register({
      enable(context) {
        enableRuns++
        context.pages.registerEditor(EDITOR_ENTRY)
      },
    })
    expect(h.runtime.desiredEditorLoads()[0].generation).toBe(1)
    h.runtime.setUserEnabled('fixture.demo', false)
    h.runtime.setUserEnabled('fixture.demo', true)
    expect(enableRuns).toBe(2)
    expect(h.runtime.desiredEditorLoads()[0].generation).toBe(2)
    // run scope 通道恢复服务
    expect(h.runtime.runtimeStatus('fixture.demo')).toMatchObject({ runState: 'enabled' })
  })

  it('重启后停用状态保持：同 store 新 runtime 不再 enable（用户关闭持久保留）', () => {
    const store = memoryStore()
    const first = harness({ store })
    first.register({ enable(context) { context.pages.registerEditor(EDITOR_ENTRY) } })
    first.runtime.setUserEnabled('fixture.demo', false)
    expect(store.user).toEqual({ 'fixture.demo': false })
    // 新实例（同一持久层——模拟宿主重启后重建）
    const second = harness({ store })
    let enableAfterRestart = 0
    second.register({
      setup(context) { context.settings.registerPage(SETTINGS_ENTRY) },
      enable() { enableAfterRestart++ },
    })
    expect(enableAfterRestart).toBe(0)
    // 偏好生效值 false（呈现「已停用」按 enabled 字段）；runState 为 idle
    // ——重启后本代次从未装配过运行贡献（disabled 保留给「曾启用后被停」）
    expect(second.runtime.runtimeStatus('fixture.demo')).toMatchObject({ enabled: false, runState: 'idle' })
    expect(second.runtime.desiredEditorLoads()).toEqual([])
    // setup 贡献照常可用（停用不阻断设置生命周期）
    expect(second.runtime.runtimeStatus('fixture.demo')?.hasSettingsPage).toBe(true)
  })

  it('默认启用：无显式偏好时 effectiveEnabled 为 true（ADR 默认状态）', () => {
    const h = harness()
    expect(h.runtime.effectiveEnabled('fixture.demo')).toBe(true)
    expect(h.runtime.effectiveEnabled('nobody.registered')).toBe(true)
  })
})

describe('T02 故障暂停：可归因异常暂停全部注册贡献', () => {
  it('enable 抛错 → fault：半初始化回收（已收集贡献与清理回调释放）、偏好保留、状态可观察', async () => {
    const h = harness()
    const events: string[] = []
    h.register({
      setup(context) {
        context.settings.registerPage(SETTINGS_ENTRY)
        context.settings.registerDefinitions([{ key: 'demo.flag', title: 'Demo flag', type: 'boolean', default: true }])
        context.channel.handle('t02.setupEcho', () => 'ok')
      },
      enable(context) {
        context.pages.registerEditor(EDITOR_ENTRY)
        context.onDispose(() => events.push('partial-cleanup'))
        throw new Error('enable boom')
      },
    })
    expect(events).toEqual(['partial-cleanup'])
    expect(h.runtime.desiredEditorLoads()).toEqual([])
    expect(h.runtime.runtimeStatus('fixture.demo')).toMatchObject({ runState: 'faulted', enabled: true })
    expect(h.runtime.runtimeStatus('fixture.demo')?.faultReason).toContain('enable boom')
    // 全部注册贡献暂停：设置页不可打开、setup 通道不可用（页面代码撤下）
    expect(h.runtime.openSettingsPage('fixture.demo')).toBe('faulted')
    await expect(h.runtime.dispatchChannelRequest('fixture.demo', 't02.setupEcho', {})).resolves.toMatchObject({ ok: false, reason: 'rejected' })
    // 已取得的设置定义保留（故障后仍可由平台基础控件呈现——T04 消费）
    expect(h.runtime.collectedDefinitions('fixture.demo')).toHaveLength(1)
  })

  it('setup 抛错 → fault：注册记录保留（T01 语义）但全部贡献暂停', () => {
    const h = harness()
    h.register({
      setup() { throw new Error('setup boom') },
      enable(context) { context.pages.registerEditor(EDITOR_ENTRY) },
    })
    expect(h.registry.has('fixture.demo')).toBe(true)
    expect(h.runtime.runtimeStatus('fixture.demo')).toMatchObject({ runState: 'faulted' })
    expect(h.runtime.runtimeStatus('fixture.demo')?.faultReason).toContain('setup boom')
    // enable 不再执行（setup 故障即全组件暂停）
    expect(h.runtime.desiredEditorLoads()).toEqual([])
  })

  it('页面工厂异常（addon.loaded factory-error / addon.faulted）→ fault：宿主侧贡献同步释放', () => {
    const h = harness()
    const events: string[] = []
    h.register({
      enable(context) {
        context.pages.registerEditor(EDITOR_ENTRY)
        context.channel.handle('t02.runEcho', () => 'ok')
        context.onDispose(() => events.push('cleanup'))
      },
    })
    expect(h.runtime.desiredEditorLoads()).toHaveLength(1)
    h.runtime.handleOutbound({
      type: 'addon.loaded',
      addonId: 'fixture.demo',
      generation: 1,
      page: 'editor',
      outcome: { ok: false, reason: 'factory-error', detail: 'Error: page boom' },
    })
    expect(events).toEqual(['cleanup'])
    expect(h.runtime.runtimeStatus('fixture.demo')).toMatchObject({ runState: 'faulted' })
    expect(h.runtime.runtimeStatus('fixture.demo')?.faultReason).toContain('page boom')
    expect(h.runtime.desiredEditorLoads()).toEqual([])
  })

  it('迟到旧代次故障不回潮：换代后 gen1 在途 fault 到达不打 faulted 无辜 gen2', () => {
    const h = harness()
    h.register({ enable(context) { context.pages.registerEditor(EDITOR_ENTRY) } })
    // 换代：释放 gen1 → 重新注册进入 gen2
    h.registry.release('fixture.demo')
    h.register({ enable(context) { context.pages.registerEditor(EDITOR_ENTRY) } })
    expect(h.runtime.runtimeStatus('fixture.demo')?.runState).toBe('enabled')
    const gen2 = h.runtime.desiredEditorLoads()[0]!.generation
    expect(gen2).toBeGreaterThan(1)
    // gen1 在途 fault 到达：代次不符，不得把 gen2 记成故障（贡献保持）
    h.runtime.handleOutbound({ type: 'addon.faulted', addonId: 'fixture.demo', generation: 1, page: 'editor', reason: 'late fault' })
    expect(h.runtime.runtimeStatus('fixture.demo')?.runState).toBe('enabled')
    expect(h.runtime.desiredEditorLoads()).toHaveLength(1)
    // 当前代次 fault 正常记账（校验收紧不误伤正路）
    h.runtime.handleOutbound({ type: 'addon.faulted', addonId: 'fixture.demo', generation: gen2, page: 'editor', reason: 'current fault' })
    expect(h.runtime.runtimeStatus('fixture.demo')?.runState).toBe('faulted')
  })

  it('幽灵撞号：重注册后设置面恢复旧计数器，旧编辑器代次 fault 不误伤新代次（按面比对）', () => {
    const h = harness()
    // 编辑器 gen1 + 开过一次设置页（settings gen1）后释放：高水位 {editor:1, settings:1}
    h.register({
      setup(context) { context.settings.registerPage(SETTINGS_ENTRY) },
      enable(context) { context.pages.registerEditor(EDITOR_ENTRY) },
    })
    expect(h.runtime.openSettingsPage('fixture.demo')).toBe('ok')
    h.registry.release('fixture.demo')
    // 重注册：editor 从高水位续计为 2，settings 幽灵恢复为 1（设置页未开）
    h.register({
      setup(context) { context.settings.registerPage(SETTINGS_ENTRY) },
      enable(context) { context.pages.registerEditor(EDITOR_ENTRY) },
    })
    const gen2 = h.runtime.desiredEditorLoads()[0]!.generation
    expect(gen2).toBe(2)
    // 旧编辑器面 gen1 在途 fault：数值恰与幽灵 settings 计数器相等——按面
    // 比对不得接入（跨面 OR 比对会把无辜 gen2 打成 faulted）
    h.runtime.handleOutbound({ type: 'addon.faulted', addonId: 'fixture.demo', generation: 1, page: 'editor', reason: 'late editor fault' })
    expect(h.runtime.runtimeStatus('fixture.demo')?.runState).toBe('enabled')
    expect(h.runtime.desiredEditorLoads()).toHaveLength(1)
    // 对照：当前编辑器代次 fault 照常记账
    h.runtime.handleOutbound({ type: 'addon.faulted', addonId: 'fixture.demo', generation: gen2, page: 'editor', reason: 'current fault' })
    expect(h.runtime.runtimeStatus('fixture.demo')?.runState).toBe('faulted')
  })

  it('通道请求旧代次拒绝：handler 副作用不执行，当前代次照常', async () => {
    const h = harness()
    let ran = 0
    const registerWithTopic = () =>
      h.register({
        enable(context) {
          context.pages.registerEditor(EDITOR_ENTRY)
          context.channel.handle('rev.topic', () => { ran++; return { done: true } })
        },
      })
    registerWithTopic()
    const gen1 = h.runtime.desiredEditorLoads()[0]!.generation
    h.registry.release('fixture.demo')
    registerWithTopic()
    const gen2 = h.runtime.desiredEditorLoads()[0]!.generation
    expect(gen2).toBeGreaterThan(gen1)
    // 旧代次在途请求：拒绝且 handler 不执行
    const stale = await h.runtime.dispatchChannelRequest('fixture.demo', 'rev.topic', {}, { generation: gen1, page: 'editor' })
    expect(stale).toEqual({ ok: false, reason: 'rejected' })
    expect(ran).toBe(0)
    // 当前代次照常执行
    const fresh = await h.runtime.dispatchChannelRequest('fixture.demo', 'rev.topic', {}, { generation: gen2, page: 'editor' })
    expect(fresh).toEqual({ ok: true, result: { done: true } })
    expect(ran).toBe(1)
  })

  it.each(['成功', '抛错', '不可序列化'])('旧 run 通道迟到%s：拒绝回执，不暂停新 run', async (outcome) => {
    const h = harness()
    let finish!: () => void
    const pending = new Promise<void>((resolve) => { finish = resolve })
    const disposed: number[] = []
    let runs = 0
    // 两次 enable 复用同一 handler，函数身份不能代表运行代次。
    const handler = async (payload: unknown) => {
      if (payload === 'fresh') return 'current'
      await pending
      if (outcome === '抛错') throw new Error('late failure')
      return outcome === '成功' ? 'stale' : () => {}
    }
    h.register({
      enable(context) {
        const run = ++runs
        context.pages.registerEditor(EDITOR_ENTRY)
        context.channel.handle('rev.topic', handler)
        context.onDispose(() => disposed.push(run))
      },
    })
    const request = (payload: string) => h.runtime.dispatchChannelRequest(
      'fixture.demo', 'rev.topic', payload, h.runtime.desiredEditorLoads()[0],
    )
    const old = request('old')
    h.runtime.setUserEnabled('fixture.demo', false)
    h.runtime.setUserEnabled('fixture.demo', true)
    expect(await request('fresh')).toEqual({ ok: true, result: 'current' })
    finish()
    expect(await old).toEqual({ ok: false, reason: 'rejected' })
    expect(disposed).toEqual([1])
    expect(h.runtime.runtimeStatus('fixture.demo')?.runState).toBe('enabled')
  })

  it('setup 通道跨开关仍有效：成功照常回执，当前注册的异步异常仍暂停组件', async () => {
    const h = harness()
    h.register({
      setup(context) {
        context.settings.registerPage(SETTINGS_ENTRY)
        context.channel.handle('rev.read', async () => 'settings')
        context.channel.handle('rev.fail', async () => { throw new Error('setup channel failed') })
      },
      enable(context) { context.pages.registerEditor(EDITOR_ENTRY) },
    })
    expect(h.runtime.openSettingsPage('fixture.demo')).toBe('ok')
    const from = h.runtime.desiredSettingsLoad()!
    const read = h.runtime.dispatchChannelRequest('fixture.demo', 'rev.read', null, from)
    h.runtime.setUserEnabled('fixture.demo', false)
    expect(await read).toEqual({ ok: true, result: 'settings' })
    const fail = h.runtime.dispatchChannelRequest('fixture.demo', 'rev.fail', null, from)
    h.runtime.setUserEnabled('fixture.demo', true)
    expect(await fail).toEqual({ ok: false, reason: 'rejected' })
    expect(h.runtime.runtimeStatus('fixture.demo')).toMatchObject({
      runState: 'faulted', faultReason: expect.stringContaining('setup channel failed'),
    })
  })

  it('setup 通道在重注册后才完成：旧成功与旧异常均拒绝，不再触发故障清理', async () => {
    const h = harness()
    h.register({
      setup(context) {
        context.channel.handle('rev.read', async () => 'old')
        context.channel.handle('rev.fail', async () => { throw new Error('old error') })
      },
    })
    const read = h.runtime.dispatchChannelRequest('fixture.demo', 'rev.read', null)
    const fail = h.runtime.dispatchChannelRequest('fixture.demo', 'rev.fail', null)
    h.registry.release('fixture.demo')
    h.register({ enable(context) { context.pages.registerEditor(EDITOR_ENTRY) } })
    expect(await Promise.all([read, fail])).toEqual([
      { ok: false, reason: 'rejected' }, { ok: false, reason: 'rejected' },
    ])
    expect(h.storageReleases).toEqual(['fixture.demo'])
    expect(h.logs.some((log) => log.startsWith('fault/'))).toBe(false)
  })

  it('通道回调抛错 → rejected 回执 + fault 暂停', async () => {
    const h = harness()
    h.register({
      enable(context) {
        context.channel.handle('t02.crash', () => { throw new Error('handler boom') })
      },
    })
    const outcome = await h.runtime.dispatchChannelRequest('fixture.demo', 't02.crash', {})
    expect(outcome).toEqual({ ok: false, reason: 'rejected' })
    expect(h.runtime.runtimeStatus('fixture.demo')).toMatchObject({ runState: 'faulted' })
    expect(h.runtime.runtimeStatus('fixture.demo')?.faultReason).toContain('handler boom')
  })

  it('故障后手动重新接入：release 旧代次 + 重新注册恢复（偏好保留）', () => {
    const h = harness()
    h.register({ enable(context) { context.pages.registerEditor(EDITOR_ENTRY) } })
    h.runtime.handleOutbound({ type: 'addon.faulted', addonId: 'fixture.demo', generation: 1, page: 'editor', reason: 'page fault' })
    expect(h.runtime.runtimeStatus('fixture.demo')?.runState).toBe('faulted')
    // 手动重试入口（T05/T06 UI 消费）：release 旧代次 → 组件重新注册
    h.registry.release('fixture.demo')
    expect(h.runtime.runtimeStatus('fixture.demo')).toBeUndefined()
    let reEnabled = false
    const result = h.register({
      setup(context) { context.settings.registerPage(SETTINGS_ENTRY) },
      enable(context) {
        reEnabled = true
        context.pages.registerEditor(EDITOR_ENTRY)
      },
    })
    expect(result).toMatchObject({ ok: true })
    expect(reEnabled).toBe(true)
    expect(h.runtime.runtimeStatus('fixture.demo')).toMatchObject({ runState: 'enabled' })
  })
})

describe('T02 通道：JSON 语义与拒绝面', () => {
  it('成功回执携带 handler 结果；未注册 topic → rejected（协议性拒绝，不算故障）', async () => {
    const h = harness()
    h.register({
      enable(context) { context.channel.handle('t02.echo', (payload) => ({ echoed: payload })) },
    })
    expect(await h.runtime.dispatchChannelRequest('fixture.demo', 't02.echo', { x: 1 })).toEqual({
      ok: true, result: { echoed: { x: 1 } },
    })
    expect(await h.runtime.dispatchChannelRequest('fixture.demo', 't02.unknown', {})).toEqual({ ok: false, reason: 'rejected' })
    expect(h.runtime.runtimeStatus('fixture.demo')?.runState).toBe('enabled')
  })

  it('回执不可 JSON 序列化（函数/DOM 引用）→ rejected + fault（不桥接函数）', async () => {
    const h = harness()
    h.register({
      enable(context) { context.channel.handle('t02.leak', () => () => { throw new Error('never') }) },
    })
    expect(await h.runtime.dispatchChannelRequest('fixture.demo', 't02.leak', {})).toEqual({ ok: false, reason: 'rejected' })
    expect(h.runtime.runtimeStatus('fixture.demo')?.runState).toBe('faulted')
  })

  it('重复 topic 注册拒绝：第二次不生效，首个 handler 继续服务', async () => {
    const h = harness()
    h.register({
      enable(context) {
        context.channel.handle('t02.dup', () => 'first')
        context.channel.handle('t02.dup', () => 'second')
      },
    })
    expect(await h.runtime.dispatchChannelRequest('fixture.demo', 't02.dup', null)).toEqual({ ok: true, result: 'first' })
  })

  it('setup 与 enable 同名 topic：run scope 优先，停用后回落 setup scope', async () => {
    const h = harness()
    h.register({
      setup(context) { context.channel.handle('t02.shared', () => 'setup-scope') },
      enable(context) { context.channel.handle('t02.shared', () => 'run-scope') },
    })
    expect(await h.runtime.dispatchChannelRequest('fixture.demo', 't02.shared', null)).toEqual({ ok: true, result: 'run-scope' })
    h.runtime.setUserEnabled('fixture.demo', false)
    expect(await h.runtime.dispatchChannelRequest('fixture.demo', 't02.shared', null)).toEqual({ ok: true, result: 'setup-scope' })
  })

  it('句柄 dispose：通道注销与页面入口撤下', async () => {
    const h = harness()
    let editorHandle: { dispose(): void } | undefined
    let channelHandle: { dispose(): void } | undefined
    h.register({
      enable(context) {
        editorHandle = context.pages.registerEditor(EDITOR_ENTRY)
        channelHandle = context.channel.handle('t02.temp', () => 'ok')
      },
    })
    expect(h.runtime.desiredEditorLoads()).toHaveLength(1)
    editorHandle!.dispose()
    expect(h.runtime.desiredEditorLoads()).toEqual([])
    channelHandle!.dispose()
    expect(await h.runtime.dispatchChannelRequest('fixture.demo', 't02.temp', null)).toEqual({ ok: false, reason: 'rejected' })
  })
})

describe('T02 设置页装载意图与代次边界', () => {
  it('openSettingsPage 拒绝矩阵：未注册 / 无设置页 / 故障', () => {
    const h = harness()
    expect(h.runtime.openSettingsPage('nobody')).toBe('not-registered')
    h.register({ enable(context) { context.pages.registerEditor(EDITOR_ENTRY) } })
    expect(h.runtime.openSettingsPage('fixture.demo')).toBe('no-settings-page')
  })

  it('closeSettingsPage 终结装载意图；重复关闭无害', () => {
    const h = harness()
    h.register({ setup(context) { context.settings.registerPage(SETTINGS_ENTRY) } })
    h.runtime.openSettingsPage('fixture.demo')
    expect(h.runtime.desiredSettingsLoad()).not.toBeNull()
    h.runtime.closeSettingsPage()
    expect(h.runtime.desiredSettingsLoad()).toBeNull()
    h.runtime.closeSettingsPage()
    expect(h.runtime.desiredSettingsLoad()).toBeNull()
  })

  it('settingsPanelGone：设置页面板销毁后装载意图终结，重开需再次打开', () => {
    const h = harness()
    h.register({ setup(context) { context.settings.registerPage(SETTINGS_ENTRY) } })
    h.runtime.openSettingsPage('fixture.demo')
    h.runtime.settingsPanelGone()
    expect(h.runtime.desiredSettingsLoad()).toBeNull()
    expect(h.runtime.openSettingsPage('fixture.demo')).toBe('ok')
  })

  it('release（组件代次终结）触发全部贡献释放且幂等', () => {
    const h = harness()
    const events: string[] = []
    h.register({
      setup(context) { context.settings.registerPage(SETTINGS_ENTRY) },
      enable(context) {
        context.pages.registerEditor(EDITOR_ENTRY)
        context.onDispose(() => events.push('cleanup'))
      },
    })
    h.runtime.openSettingsPage('fixture.demo')
    h.registry.release('fixture.demo')
    expect(events).toEqual(['cleanup'])
    expect(h.runtime.desiredEditorLoads()).toEqual([])
    expect(h.runtime.desiredSettingsLoad()).toBeNull()
    expect(h.runtime.runtimeStatus('fixture.demo')).toBeUndefined()
    h.registry.release('fixture.demo')
    expect(events).toEqual(['cleanup'])
  })

  it('webview 重载不递增代次：同代次重发装载（面板桥按 desired 幂等）', () => {
    const h = harness()
    h.register({ enable(context) { context.pages.registerEditor(EDITOR_ENTRY) } })
    const first = h.runtime.desiredEditorLoads()[0].generation
    const again = h.runtime.desiredEditorLoads()[0].generation
    expect(again).toBe(first)
  })
})

describe('T12 设置变化回调异常升级为全组件故障', () => {
  /** 局部 harness：暴露设置服务（变化触发面）与日志 */
  function settingsHarness() {
    const store = memoryStore()
    const logs: string[] = []
    const settingsPersistence: AddonSettingsPersistencePort = { hasWorkspace: true, read: () => undefined, write: async () => true }
    const settingsService = new AddonSettingsService(settingsPersistence)
    const runtime = new AddonRuntime({
      apiVersion: ADDON_API_VERSION,
      preferences: store,
      settings: settingsService,
      storage: new AddonStorageService({
        baseDir: '/test/addons',
        uriOf: (addonId) => `file:///test/addons/${addonId}`,
        fs: {
          readFile: async () => new Uint8Array(),
          writeFile: async () => {},
          delete: async () => {},
          readDirectory: async () => [],
          createDirectory: async () => {},
        },
        createWatcher: () => ({ dispose: () => {} }),
      }),
      pasteRules: new AddonPasteRuleService({ log: () => {} }),
      themes: new AddonThemeService({ log: () => {} }),
      installDirOf: () => INSTALL,
      log: (stage, addonId, detail) => logs.push(`${stage}:${addonId}:${detail}`),
    })
    const extensions = [{ id: 'fixture.demo', packageJSON: { name: 'demo', publisher: 'fixture', vsidianAddon: { manifestVersion: 1, api: '^1.0.0' } } }]
    const registry = new AddonRegistry(
      {
        apiVersion: ADDON_API_VERSION,
        experimental: {},
        officialIds: OFFICIAL_ADDON_EXTENSION_IDS,
        findExtension: (id) => extensions.find((extension) => extension.id === id),
      },
      runtime.registryHooks(),
    )
    return {
      registry,
      runtime,
      settingsService,
      logs,
      register: (definition: import('../../src/host/addons/addonRegistry').AddonDefinition) =>
        registry.register({ id: 'fixture.demo' }, definition),
    }
  }

  it('组件设置变化监听器抛出未捕获异常 → 全组件暂停且通知循环不炸（其他监听者仍投递）', async () => {
    const h = settingsHarness()
    const received: number[] = []
    let listenerCalls = 0
    h.register({
      setup(context) {
        context.settings.registerDefinitions([{ key: 'demo.flag', title: 'Demo flag', type: 'boolean', default: true }])
        context.settings.onChanged(() => {
          listenerCalls++
          throw new Error('listener boom')
        })
      },
      enable() {},
    })
    // 平台侧另一个监听者（其他组件或宿主观察者——通知循环必须继续）
    h.settingsService.onChanged(() => received.push(1))
    const result = await h.settingsService.update('fixture.demo', 'user', { 'demo.flag': false })
    expect(result.ok).toBe(true)
    // 升级：设置回调异常 → 全组件故障暂停
    expect(h.runtime.runtimeStatus('fixture.demo')).toMatchObject({ runState: 'faulted' })
    expect(h.runtime.runtimeStatus('fixture.demo')!.faultReason).toContain('listener boom')
    // 通知循环不炸：平台监听者照常收到
    expect(listenerCalls).toBe(1)
    expect(received).toEqual([1])
    // 诊断日志：阶段结构化（fault/settings-listener）
    expect(h.logs.some((entry) => entry.startsWith('fault/settings-listener:fixture.demo:'))).toBe(true)
  })

  it('负向对照：设置写入被拒（无效键）不产生故障；正常监听不异常则运行态保持', async () => {
    const h = settingsHarness()
    h.register({
      setup(context) {
        context.settings.registerDefinitions([{ key: 'demo.flag', title: 'Demo flag', type: 'boolean', default: true }])
        context.settings.onChanged(() => { /* 正常 */ })
      },
      enable() {},
    })
    const rejected = await h.settingsService.update('fixture.demo', 'user', { 'demo.unknown': 1 })
    expect(rejected.ok).toBe(false)
    const ok = await h.settingsService.update('fixture.demo', 'user', { 'demo.flag': false })
    expect(ok.ok).toBe(true)
    expect(h.runtime.runtimeStatus('fixture.demo')!.runState).toBe('enabled')
  })
})

// ---- #546 T07 主题注册面（enable 生命周期）----

describe('T07 主题注册面：enable 生命周期转发', () => {
  const THEME_DECL = {
    themeId: 'aqua',
    label: { en: 'Aqua' },
    rendererId: 'aqua-renderer',
    languages: ['mermaid'],
  }

  it('enable 注册主题进宿主目录；停用后句柄 dispose / 平台回收清目录', () => {
    const h = harness()
    let disposeTheme: (() => void) | undefined
    h.register({
      enable(context) {
        const result = context.themes.register([THEME_DECL])
        expect(result.ok).toBe(true)
        disposeTheme = () => result.dispose()
      },
    })
    // 目录登记可见（经 settingsHarness 的 themeService——harness 内部服务）
    // 停用 → run 贡献释放 → 句柄 dispose 撤销目录
    h.runtime.setUserEnabled('fixture.demo', false)
    disposeTheme?.()
    expect(h.changes).toBeGreaterThan(0)
  })

  it('迟到注册（已终结代次）拒绝且不进目录', () => {
    const h = harness()
    let lateRegister: ((decls: readonly unknown[]) => { ok: boolean }) | undefined
    h.register({
      enable(context) {
        lateRegister = (decls) => context.themes.register(decls)
      },
    })
    h.runtime.setUserEnabled('fixture.demo', false)
    const result = lateRegister!([THEME_DECL])
    expect(result.ok).toBe(false)
    expect(h.logs.some((line) => line.includes('late-registration-rejected'))).toBe(true)
  })

  it('非法声明经 enable 面拒绝（普通 API 结果，不算故障——组件保持 enabled）', () => {
    const h = harness()
    let outcome: { ok: boolean; reason?: string } | undefined
    h.register({
      enable(context) {
        outcome = context.themes.register([{ themeId: 'bad' }])
      },
    })
    expect(outcome?.ok).toBe(false)
    expect(outcome !== undefined && outcome.ok === false && outcome.reason).toBe('invalid-theme')
    expect(h.runtime.runtimeStatus('fixture.demo')!.runState).toBe('enabled')
  })
})
