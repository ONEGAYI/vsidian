import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdir, mkdtemp, readdir, realpath, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { PermissionService, type PermissionGrant } from '../../src/host/permissionService'
import type { PermissionWiring } from '../../src/host/permissionWiring'
import { RendererExecution, type ExecutionChoice } from '../../src/host/rendererExecution'
import { createRendererExecution } from '../../src/host/rendererExecutionWiring'
import { RendererReferences } from '../../src/host/rendererReferences'
import { AddonToolSession } from '../../src/host/addons/addonTools'
import { runIsolated, type SandboxStep, type StepResult } from '../../src/host/rendererSandbox'
import { installLocale } from '../../src/shared/i18n'
import { en } from '../../src/shared/locales/en'
import { zhCn } from '../../src/shared/locales/zh-cn'
import { isExecutionJob, isProgramProfile } from '../../src/shared/rendererExecution'

const warningDialog = vi.hoisted(() => vi.fn())
vi.mock('vscode', () => ({
  window: { showWarningMessage: warningDialog },
  workspace: { isTrusted: true },
}))
vi.mock('node:fs/promises', { spy: true })

describe('#802 受控执行只接受登记的参数和相对文件名', () => {
  const steps = [{ tool: 'draw', outputs: ['chart.svg'] }]
  const job = { inputs: [{ name: 'a.txt', text: 'data' }], steps }
  it('允许单层及子目录，拒绝绝对路径、设备、别名、可执行依赖和输出覆盖', () => {
    expect(isExecutionJob(job)).toBe(true)
    expect(isExecutionJob({ ...job, inputs: [{ name: 'data/test.csv', reference: '../file' }] })).toBe(true)
    for (const name of ['../escape', 'data//test', 'a:b', 'C:/a', '/tmp/data', 'aux.png', 'x\\y', 'x. ', 'a.dll', 'chart.SVG']) {
      expect(isExecutionJob({ ...job, inputs: [{ name, text: 'x' }] }), name).toBe(false)
    }
    for (const patch of [{ tool: 'a.exe' }, { args: ['-e', 'user'] }, { outputs: ['../escape'] }, { outputs: ['sub/file'] }]) {
      expect(isExecutionJob({ ...job, steps: [{ ...steps[0], ...patch }] })).toBe(false)
    }
    for (const bad of [{ timeoutMs: 0 }, { timeoutMs: 60001 }, { steps: [] }, { steps: Array(9).fill(steps[0]) },
      { inputs: [{ name: 'a', text: 'x', reference: 'y' }] }, { inputs: [{ name: 'a', data: '#!' }] }]) {
      expect(isExecutionJob({ ...job, ...bad })).toBe(false)
    }
  })
  it('程序配置来自组件宿主，安装清单不允许向上逃出两级或追加绝对路径', () => {
    expect(isProgramProfile({ args: ['-o', '图.svg'], runtime: ['core.dll', '../../share/core.dat'] })).toBe(true)
    for (const file of ['../../../x', 'a/../b', 'a\\b', '/file', 'D:/file', '../file:stream', '../con.ini']) {
      expect(isProgramProfile({ args: [], runtime: [file] })).toBe(false)
    }
    expect(isProgramProfile({ args: ['\0'] })).toBe(false)
    const profile = { args: [], windowsRuntimeAlias: true, runtimePaths: { RESOURCES: ['.', 'share/tools'] } }
    expect(isProgramProfile(profile)).toBe(true)
    for (const runtimePaths of [{ PATH: ['.'] }, { ROOT: ['../data'] }, { ROOT: ['a;outside'] }, { LD_PRELOAD: ['.'] }]) {
      expect(isProgramProfile({ ...profile, runtimePaths })).toBe(false)
    }
    expect(isProgramProfile({ ...profile, windowsRuntimeAlias: 'C:' })).toBe(false)
  })
})

describe('#802 权限、绑定和受限窗口', () => {
  const choose = vi.fn<() => Promise<ExecutionChoice | undefined>>()
  const runner = vi.fn<(steps: readonly SandboxStep[]) => Promise<StepResult[]>>()
  let root: string, source: string, tool: string, workspace: string | undefined
  let permissions: PermissionService, execution: RendererExecution, tools: AddonToolSession
  let grants: PermissionGrant[], trusted: boolean, active: boolean
  const origin = () => ({ source, addonId: 'demo', root: workspace ?? join(root, 'notes'), current: () => active })
  const job = { inputs: [{ name: 'main.txt', text: 'sample' }], steps: [{ tool: 'draw', outputs: ['chart.svg'] }] }
  const options = { request: true }
  const ok = { status: 'ok', exitCode: 0, stdout: '', stderr: '', outputs: new Map([['chart.svg', Buffer.from('<svg/>')]]) } as const
  beforeEach(async () => {
    root = await realpath(await mkdtemp(join(tmpdir(), 'execution-')))
    source = join(root, 'notes', 'B.md')
    workspace = undefined
    await mkdir(join(root, 'notes'))
    await mkdir(join(root, 'install'))
    await writeFile(source, 'B')
    grants = []
    trusted = active = true
    choose.mockReset()
    runner.mockReset().mockResolvedValue([ok])
    const values = new Map<string, unknown>()
    permissions = new PermissionService('local', {
      read: () => grants, write: async next => { grants = next },
    }, () => workspace)
    tools = new AddonToolSession('demo', {
      identity: 'local', host: 'local', remote: false, blockedRoots: () => [], path: () => '',
      get: key => values.get(key), update: async (key, value) => { values.set(key, value) }, reveal: async () => {},
    }, vi.fn())
    for (const name of ['draw', 'convert', 'detect']) {
      const file = join(root, 'install', process.platform === 'win32' ? name + '.exe' : name)
      if (name === 'draw') tool = file
      await writeFile(file, 'example', { mode: 0o755 })
      tools.manager.register(name, name === 'detect' ? undefined : { args: ['--input', 'main.txt'] })
      await tools.run({ action: 'save', tool: name, path: file }, () => true)
    }
    execution = new RendererExecution(permissions, new RendererReferences(permissions, async () => undefined),
      (_addonId, tool) => tools.program(tool), () => trusted, choose, runner)
  })
  afterEach(async () => { await rm(root, { recursive: true, force: true }) })
  it('#803 清场失败只在执行宿主日志中定位本次目录，不交付结果或原始错误', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      choose.mockResolvedValue('once')
      runner.mockImplementationOnce(steps => {
        const controller = new AbortController()
        controller.abort() // 在启动实际程序之前进入 finally，不依赖平台工具。
        vi.mocked(rm).mockRejectedValueOnce(new Error('I/O error with sensitive input'))
        return runIsolated([{ ...steps[0], signal: controller.signal }], root)
      })
      expect(await execution.run(origin(), job, options)).toEqual({ status: 'unavailable', diagnostics: [] })
      const remaining = (await readdir(root)).filter(entry => entry.startsWith('vsidian-run-'))
      expect(remaining).toHaveLength(1)
      expect(log).toHaveBeenCalledWith('sandbox cleanup required: ' + join(root, remaining[0]))
    } finally { log.mockRestore() }
  })
  it('读取权、仅检测配置、静默检查、受限模式、不在场来源均不调用程序', async () => {
    await permissions.grant({ consumer: 'addon:demo', source, operation: 'read', target: tool }, 'file')
    expect(await execution.query(origin(), ['detect'])).toMatchObject({ status: 'unconfigured' })
    expect(await execution.query(origin(), ['draw'])).toEqual({ status: 'permission-required', tool: 'draw' })
    expect(await execution.run(origin(), job)).toMatchObject({ status: 'permission-required' })
    expect(await execution.run({ ...origin(), source: '' }, job, options)).toMatchObject({ status: 'no-source' })
    trusted = false
    expect(await execution.run(origin(), job, options)).toMatchObject({ status: 'restricted' })
    trusted = true
    active = false
    expect(await execution.run(origin(), job, options)).toMatchObject({ status: 'expired' })
    expect(choose).not.toHaveBeenCalled()
    expect(runner).not.toHaveBeenCalled()
  })
  const chain = { ...job, steps: [...job.steps, { tool: 'convert', outputs: ['final.svg'] }, { tool: 'draw', outputs: [] }] }
  it.each(['cancelled', 'expired', 'ok'] as const)('#827 持久授权保存等待期间 %s：回执前不可见，提交前失效不留授权', async status => {
    let release!: () => void
    const wait = new Promise<void>(resolve => { release = resolve })
    let started!: () => void
    const saving = new Promise<void>(resolve => { started = resolve })
    const store = {
      read: () => grants,
      write: vi.fn(async (snapshot: PermissionGrant[]) => {
        started()
        await wait
        grants = structuredClone(snapshot)
      }),
    }
    const service = new PermissionService('local', store, () => workspace)
    const changes: number[] = []
    service.onChange(() => changes.push(service.list().length))
    const executor = new RendererExecution(service, new RendererReferences(service, async () => undefined),
      (_id, name) => tools.program(name), () => trusted, choose, runner)
    choose.mockResolvedValueOnce('note')
    runner.mockResolvedValueOnce(chain.steps.map(() => ok))
    const abort = new AbortController()
    const running = executor.run(origin(), chain, { request: true, signal: abort.signal })
    await saving
    expect(service.list()).toEqual([])
    expect(changes).toEqual([])
    if (status === 'cancelled') abort.abort()
    if (status === 'expired') active = false
    release()
    expect((await running).status).toBe(status)
    const count = status === 'ok' ? 2 : 0
    expect(grants).toHaveLength(count)
    expect(service.list()).toHaveLength(count)
    expect(new PermissionService('local', store, () => workspace).list()).toHaveLength(count)
    expect(changes).toEqual(count ? [2, 2] : [])
    expect(runner).toHaveBeenCalledTimes(count ? 1 : 0)
    if (count) {
      // 一次确认、一次整批生效。预存回执前，即使别的窗口读到副本也没有执行权。
      expect(choose).toHaveBeenCalledTimes(1)
      const visible = store.write.mock.calls.map(([snapshot]) =>
        new PermissionService('local', { ...store, read: () => structuredClone(snapshot) }, () => workspace).list().length)
      expect(visible).toEqual([0, 2])
    }
  })
  it('任意多步任务只确认一次，重复程序按首次出现去重；取消整链不启动，单文件没有工作区选项', async () => {
    choose.mockResolvedValueOnce(undefined)
    expect(await execution.run(origin(), chain, options)).toMatchObject({ status: 'denied', tool: 'draw' })
    expect(choose).toHaveBeenCalledTimes(1)
    expect(choose).toHaveBeenCalledWith(expect.objectContaining({ source, workspace: undefined,
      programs: [expect.objectContaining({ tool: 'draw', target: tool }), expect.objectContaining({ tool: 'convert' })],
    }))
    expect(runner).not.toHaveBeenCalled()
    expect(grants).toHaveLength(0)
  })
  it('仅本次覆盖同一任务全部步骤，不记权也不交付持久缓存键', async () => {
    choose.mockResolvedValueOnce('once')
    runner.mockResolvedValueOnce(chain.steps.map(() => ok))
    const result = await execution.run(origin(), chain, options)
    expect(choose).toHaveBeenCalledTimes(1)
    expect(result.status).toBe('ok')
    if (result.status === 'ok') expect(result.outputs[0]).toEqual({ name: 'chart.svg', bytes: new Uint8Array(Buffer.from('<svg/>')) })
    expect(result).not.toHaveProperty('engineKey')
    expect(await execution.run(origin(), chain)).toMatchObject({ status: 'permission-required' })
    expect(grants).toHaveLength(0)
    expect(runner).toHaveBeenCalledTimes(1)
  })
  it('持久确认一次写入全部程序，逐个可撤销，再申请只展示缺权项且不扩大已有范围', async () => {
    const changes: number[] = []
    permissions.onChange(() => changes.push(grants.length))
    choose.mockResolvedValueOnce('note')
    runner.mockResolvedValue(chain.steps.map(() => ok))
    expect(await execution.run(origin(), chain, options)).toMatchObject({ status: 'ok', engineKey: expect.any(String) })
    expect(choose).toHaveBeenCalledTimes(1)
    expect(changes).toEqual([2, 2])
    await permissions.revoke(permissions.list()[1].id)
    expect(await execution.query(origin(), ['draw', 'convert'])).toEqual({ status: 'permission-required', tool: 'convert' })
    choose.mockResolvedValueOnce('directory')
    expect(await execution.run(origin(), chain, options)).toMatchObject({ status: 'ok' })
    expect(choose).toHaveBeenLastCalledWith(expect.objectContaining({ programs: [expect.objectContaining({ tool: 'convert' })] }))
    expect(permissions.list().map(row => row.scope)).toEqual(['note', 'directory'])
    expect((await execution.run(origin(), chain, options)).status).toBe('ok')
    expect(choose).toHaveBeenCalledTimes(2)
  })
  it('确认时后一个程序被替换，前一个程序也不能留下授权', async () => {
    const converter = (await tools.program('convert'))!
    choose.mockImplementation(async () => { await writeFile(converter.path, 'replaced'); return 'note' })
    expect(await execution.run(origin(), chain, options)).toMatchObject({ status: 'expired' })
    expect(grants).toHaveLength(0)
    expect(runner).not.toHaveBeenCalled()
  })
  it('工作区范围按真实来源匹配，跨组件/程序不共享；同路径重配也不继承旧身份', async () => {
    workspace = join(root, 'notes')
    choose.mockResolvedValueOnce('workspace')
    expect(await execution.run(origin(), job, options)).toMatchObject({ status: 'ok' })
    expect(permissions.list()).toMatchObject([{ operation: 'execute', scope: 'workspace', target: tool }])
    source = join(workspace, 'A.md')
    await writeFile(source, 'A')
    expect(await execution.query(origin(), ['draw'])).toEqual({ status: 'allowed', engineKey: expect.stringMatching(/^[a-f0-9]{64}$/) })
    expect(await execution.query(origin(), ['convert'])).toMatchObject({ status: 'permission-required' })
    expect(await execution.query({ ...origin(), addonId: 'other' }, ['draw'])).toMatchObject({ status: 'permission-required' })
    await writeFile(tool, 'different executable')
    await tools.run({ action: 'save', tool: 'draw', path: tool }, () => true)
    expect(await execution.query(origin(), ['draw'])).toMatchObject({ status: 'permission-required' })
  })
  it('只有持久授权可得到与实际执行相同的引擎分区；切换工具再授权也不复用旧身份', async () => {
    installLocale('zh-cn', zhCn)
    choose.mockResolvedValueOnce('note')
    const first = await execution.run(origin(), job, options)
    if (first.status !== 'ok') throw Error(first.status)
    expect(first.engineKey).toMatch(/^[a-f0-9]{64}$/)
    expect(await execution.query(origin(), ['draw'])).toEqual({ status: 'allowed', engineKey: first.engineKey })
    expect(await execution.query(origin(), ['draw', 'draw'])).toEqual({ status: 'allowed', engineKey: expect.not.stringMatching(first.engineKey!) })
    expect(runner).toHaveBeenCalledTimes(1)
    await writeFile(tool, 'replaced')
    await tools.run({ action: 'save', tool: 'draw', path: tool }, () => true)
    expect(await execution.query(origin(), ['draw'])).toEqual({ status: 'permission-required', tool: 'draw' })
    choose.mockResolvedValueOnce('note')
    const second = await execution.run(origin(), job, options)
    if (second.status !== 'ok') throw Error(second.status)
    expect(second.engineKey).toMatch(/^[a-f0-9]{64}$/)
    expect(second.engineKey).not.toEqual(first.engineKey)
    const entries = permissions.list()
    expect(entries).toHaveLength(2)
    expect(entries.map(row => row.tool)).toEqual(['draw', 'draw'])
    const confirm = vi.fn(async (_row: unknown, _targets: readonly string[]) => false)
    await permissions.expand(entries.map(r => r.id), 'directory', confirm)
    expect(confirm).toHaveBeenCalledWith(expect.anything(), [
      expect.stringContaining('draw'), expect.stringContaining('draw'),
    ])
    expect(confirm.mock.calls[0][1]).toEqual(entries.map(row => 'draw · 授权 #' + row.id + ' · ' + tool))
    expect(await execution.query(origin(), ['draw'])).toEqual({ status: 'allowed', engineKey: second.engineKey })
  })
  it('单篇授权、来源退场和程序撤销阻止迟到结果；申请期间换程序不记权', async () => {
    choose.mockImplementationOnce(async () => { await writeFile(tool, 'other'); return 'note' })
    expect(await execution.run(origin(), job, options)).toMatchObject({ status: 'expired' })
    expect(grants).toHaveLength(0)
    await tools.run({ action: 'save', tool: 'draw', path: tool }, () => true)
    choose.mockResolvedValueOnce('note')
    runner.mockImplementationOnce(async ([step]) => {
      expect(step.signal?.aborted).toBe(false)
      await permissions.revoke(permissions.list()[0].id)
      expect(step.signal?.aborted).toBe(true)
      return [ok]
    })
    expect(await execution.run(origin(), job, options)).toMatchObject({ status: 'expired', diagnostics: [] })
    expect(grants).toHaveLength(0)
  })
  it('执行权不替代文件授权；只交付已核实的引用，执行期间撤销读取也要立即取消', async () => {
    const target = join(root, 'external.csv')
    await writeFile(target, 'approved')
    const use = { ...job, inputs: [{ name: 'input/data.csv', reference: '../external.csv' }] }
    choose.mockResolvedValueOnce('directory')
    expect(await execution.run(origin(), job, options)).toMatchObject({ status: 'ok' })
    expect(await execution.run(origin(), use)).toMatchObject({ status: 'permission-required', reference: '../external.csv' })
    const grant = await permissions.grant({ consumer: 'addon:demo', operation: 'read', source, target }, 'file')
    runner.mockImplementationOnce(async ([step]) => {
      expect(step.inputs.get('input/data.csv')?.toString()).toBe('approved')
      await permissions.revoke(grant!)
      expect(step.signal?.aborted).toBe(true)
      return [ok]
    })
    expect(await execution.run(origin(), use)).toMatchObject({ status: 'expired' })
  })
  it('仅编译时可用明确批准的来源目录，跨程序链不把单个工具的目录权传给另一个', async () => {
    choose.mockResolvedValueOnce('directory')
    expect(await execution.run(origin(), job, options)).toMatchObject({ status: 'ok' })
    const folder = join(root, 'notes', 'child')
    await mkdir(folder)
    source = join(folder, 'C.md')
    await writeFile(source, 'C')
    await writeFile(join(root, 'notes', 'points.csv'), 'v12')
    const use = { ...job, inputs: [{ name: 'data.csv', reference: '../points.csv' }] }
    const note = { ...origin(), root: folder }
    expect(await execution.run(note, use)).toMatchObject({ status: 'ok' })
    expect(await execution.run(note, { ...use, steps: [...use.steps, { tool: 'convert', outputs: [] }] }))
      .toMatchObject({ status: 'permission-required', tool: 'convert' })
    const refs = new RendererReferences(permissions, async () => undefined)
    expect(await refs.access(note, '../points.csv', 'read')).toEqual({ status: 'permission-required' })
  })
  it('拒绝跨步骤的总产物超限，避免输出大于桥的接收预算', async () => {
    const outputs = new Map([['first', Buffer.alloc(6_000_001)]])
    runner.mockResolvedValueOnce([{ ...ok, outputs }, { ...ok, outputs: new Map([['next', Buffer.alloc(6_000_000)]]) }])
    choose.mockResolvedValue('once')
    expect(await execution.run(origin(), { inputs: [], steps: [
      { tool: 'draw', outputs: ['first'] }, { tool: 'convert', outputs: ['next'] },
    ] }, options)).toMatchObject({ status: 'limit' })
  })
  it('同一宿主最多两条链并行，排队中取消的第三条不启动', async () => {
    choose.mockResolvedValue('note')
    await execution.run(origin(), job, options)
    const release: (() => void)[] = []
    runner.mockClear().mockImplementation(async () => {
      await new Promise<void>(resolve => release.push(resolve))
      return [ok]
    })
    const first = execution.run(origin(), job), second = execution.run(origin(), job)
    await vi.waitFor(() => expect(release).toHaveLength(2))
    const controller = new AbortController()
    const third = execution.run(origin(), job, { signal: controller.signal })
    await new Promise(resolve => setTimeout(resolve, 120))
    controller.abort()
    release.forEach(done => done())
    expect((await third).status).toBe('cancelled')
    await Promise.all([first, second])
    expect(runner).toHaveBeenCalledTimes(2)
  })
  it('宿主直接消费和页面桥共用校验；批次一次性许可不跨程序，畸形输入不抛出', async () => {
    const identity = await execution.identify(origin(), 'draw')
    if (identity.status !== 'allowed') throw Error()
    const allowed = { ...origin(), allowsOnce: (query: { program?: string }) => identity.request.program === query.program }
    const signal = new AbortController().signal
    const result = await execution.handle(allowed, { action: 'run', job }, signal)
    expect(result).toMatchObject({ status: 'ok', outputs: [{ name: 'chart.svg', data: 'PHN2Zy8+' }] })
    expect(await execution.query(allowed, ['convert'])).toMatchObject({ status: 'permission-required' })
    expect(await execution.run(allowed, { ...job, inputs: [null!] })).toMatchObject({ status: 'denied' })
    expect(choose).not.toHaveBeenCalled()
    expect(grants).toHaveLength(0)
  })
})

describe('#814 执行确认弹窗：固定 A 内嵌 B 来源时中英文范围说明与单篇/目录/工作区一一对应', () => {
  let root: string, workspaceDir: string, noteA: string, noteB: string, noteB2: string, toolPath: string
  let grants: PermissionGrant[], workspace: string | undefined
  let service: PermissionService, tools: AddonToolSession
  const addonId = 'onegayi.latex-addon'
  const job = {
    // 借未授权外部引用在落库授权后即刻中止，不启动沙箱子进程。
    inputs: [{ name: 'input.csv', reference: '../../unapproved.csv' }],
    steps: [{ tool: 'xelatex', outputs: ['diagram.svg'] }],
  }

  const originFor = (source: string) => ({
    source,
    addonId,
    root: workspace ?? dirname(source),
    current: () => true,
  })

  const buildWiring = () => {
    const permissions = {
      service,
      host: 'Local (dev-box)',
      consumerLabel: (consumer: string) => consumer === `addon:${addonId}` ? 'LaTeX Block Renderer' : consumer,
      listRows: () => service.list(),
      confirmExpansion: async () => undefined,
    } as unknown as PermissionWiring
    const addons = { rendererProgram: async (_id: string, tool: string) => tools.program(tool) }
    return createRendererExecution(permissions, addons as never)
  }

  beforeEach(async () => {
    root = await realpath(await mkdtemp(join(tmpdir(), 'exec-dialog-')))
    workspaceDir = join(root, 'vault')
    noteA = join(workspaceDir, 'A.md')
    noteB = join(workspaceDir, 'sub', 'B.md')
    noteB2 = join(workspaceDir, 'sub', 'B2.md')
    workspace = workspaceDir
    await mkdir(join(workspaceDir, 'sub'), { recursive: true })
    await mkdir(join(root, 'install'), { recursive: true })
    await writeFile(noteA, '![[sub/B.md]]')
    await writeFile(noteB, '```latex\n% B\n```')
    await writeFile(noteB2, '```latex\n% B2\n```')
    await writeFile(join(root, 'unapproved.csv'), 'data')
    grants = []
    warningDialog.mockReset()
    service = new PermissionService('local', {
      read: () => grants,
      write: async next => { grants = next },
    }, () => workspace)
    const values = new Map<string, unknown>()
    tools = new AddonToolSession(addonId, {
      identity: 'local', host: 'local', remote: false, blockedRoots: () => [], path: () => '',
      get: key => values.get(key), update: async (key, value) => { values.set(key, value) }, reveal: async () => {},
    }, vi.fn())
    toolPath = join(root, 'install', process.platform === 'win32' ? 'xelatex.exe' : 'xelatex')
    await writeFile(toolPath, 'binary', { mode: 0o755 })
    tools.manager.register('xelatex', { args: ['-interaction=nonstopmode', 'main.tex'] })
    await tools.run({ action: 'save', tool: 'xelatex', path: toolPath }, () => true)
  })

  afterEach(async () => {
    installLocale('zh-cn', zhCn)
    await rm(root, { recursive: true, force: true })
  })

  it('多程序共用一个范围选择，确认框列出两个调用名和真实路径', async () => {
    installLocale('zh-cn', zhCn)
    const second = join(root, 'install', process.platform === 'win32' ? 'convert.exe' : 'convert')
    await writeFile(second, 'binary2', { mode: 0o755 })
    tools.manager.register('convert', { args: [] })
    await tools.run({ action: 'save', tool: 'convert', path: second }, () => true)
    warningDialog.mockResolvedValue({ kind: 'workspace' })
    const { execution } = buildWiring()
    const result = await execution.run(originFor(noteB), { ...job,
      steps: [...job.steps, { tool: 'convert', outputs: ['out.png'] }],
    }, { request: true })
    expect(result).toMatchObject({ status: 'permission-required', reference: '../../unapproved.csv' })
    expect(warningDialog).toHaveBeenCalledTimes(1)
    const [title, { detail }] = warningDialog.mock.calls[0]
    expect(title).toContain('xelatex → convert')
    expect(detail).toContain(toolPath)
    expect(detail).toContain(second)
    expect(detail.split('来源笔记：')).toHaveLength(2)
    expect(service.list().map(row => row.scope)).toEqual(['workspace', 'workspace'])
  })

  it.each([
    {
      locale: 'en' as const,
      dict: en,
      sourcePrefix: 'Source note: ',
      forbiddenSource: 'Current note:',
      noteBtn: 'Always allow for this note',
      dirBtn: 'Always allow for this folder',
      wsBtn: 'Always allow for this workspace',
      noteScopeLine: 'Always allow for this note: only the source note above',
      dirScopePrefix: 'Always allow for this folder: ',
      wsScopePrefix: 'Always allow for this workspace: ',
      forbiddenBlanket: 'If you choose always allow, the scope covers:',
    },
    {
      locale: 'zh-cn' as const,
      dict: zhCn,
      sourcePrefix: '来源笔记：',
      forbiddenSource: '当前笔记：',
      noteBtn: '始终允许此笔记',
      dirBtn: '始终允许此目录',
      wsBtn: '始终允许此工作区',
      noteScopeLine: '始终允许此笔记：仅上述来源笔记',
      dirScopePrefix: '始终允许此目录：',
      wsScopePrefix: '始终允许此工作区：',
      forbiddenBlanket: '选择持久允许时，对应范围如下：',
    },
  ])('$locale 模式下清晰标示来源笔记 B 并按单篇、目录、工作区分别生效', async c => {
    installLocale(c.locale, c.dict)
    const { execution, references } = buildWiring()

    for (const pick of ['note', 'directory', 'workspace'] as const) {
      grants = []
      service.refresh()
      warningDialog.mockReset().mockImplementationOnce(
        async (_msg: string, _opts: { modal: boolean; detail: string }, ...items: { title: string; kind: ExecutionChoice }[]) =>
          items.find(item => item.kind === pick),
      )

      const result = await execution.run(originFor(noteB), job, { request: true })
      expect(result).toMatchObject({ status: 'permission-required', reference: '../../unapproved.csv' })
      expect(warningDialog).toHaveBeenCalledTimes(1)

      const [, opts, ...items] = warningDialog.mock.calls[0] as [
        string,
        { modal: boolean; detail: string },
        ...{ title: string; kind: ExecutionChoice }[],
      ]
      expect(opts.modal).toBe(true)
      expect(opts.detail).toContain(`${c.sourcePrefix}${noteB}`)
      expect(opts.detail).not.toContain(c.forbiddenSource)
      expect(opts.detail).not.toContain(c.forbiddenBlanket)
      expect(opts.detail).toContain(c.noteScopeLine)
      expect(opts.detail).toContain(`${c.dirScopePrefix}${dirname(noteB)}`)
      expect(opts.detail).toContain(`${c.wsScopePrefix}${workspaceDir}`)
      expect(items.map(item => item.title)).toEqual([
        expect.any(String),
        c.noteBtn,
        c.dirBtn,
        c.wsBtn,
      ])

      const rows = service.list()
      expect(rows).toHaveLength(1)
      expect(rows[0]).toMatchObject({
        operation: 'execute',
        source: noteB,
        scope: pick,
        scopePath: pick === 'note' ? noteB : pick === 'directory' ? dirname(noteB) : workspaceDir,
      })

      expect((await execution.query(originFor(noteB), ['xelatex'])).status).toBe('allowed')
      expect((await execution.query(originFor(noteB2), ['xelatex'])).status).toBe(
        pick === 'note' ? 'permission-required' : 'allowed',
      )
      expect((await execution.query(originFor(noteA), ['xelatex'])).status).toBe(
        pick === 'workspace' ? 'allowed' : 'permission-required',
      )
    }

    // 单文件（无工作区）不展示工作区按钮，也不展示工作区范围行
    workspace = undefined
    grants = []
    service.refresh()
    warningDialog.mockReset().mockResolvedValueOnce(undefined)
    expect(await execution.run(originFor(noteB), job, { request: true })).toMatchObject({ status: 'denied', tool: 'xelatex' })
    const [, soloOpts, ...soloItems] = warningDialog.mock.calls[0] as [
      string,
      { modal: boolean; detail: string },
      ...{ title: string; kind: ExecutionChoice }[],
    ]
    expect(soloItems.map(item => item.kind)).toEqual(['once', 'note', 'directory'])
    expect(soloOpts.detail).not.toContain(c.wsScopePrefix)
    expect(soloOpts.detail).toContain(c.noteScopeLine)

    // 外部文件读取确认框同样标明来源笔记 B，不误称当前笔记
    warningDialog.mockReset().mockResolvedValueOnce(undefined)
    expect(await references.access(originFor(noteB), '../../unapproved.csv', 'request')).toEqual({ status: 'denied' })
    const [, refOpts] = warningDialog.mock.calls[0] as [string, { modal: boolean; detail: string }]
    expect(refOpts.detail).toContain(`${c.sourcePrefix}${noteB}`)
    expect(refOpts.detail).not.toContain(c.forbiddenSource)
  })
})
