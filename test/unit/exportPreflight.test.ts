import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { AddonExportConverterService, type AddonExportExecutionPool } from '../../src/host/addons/addonExportConverters'
import { PermissionService, type PermissionGrant } from '../../src/host/permissionService'
import { RendererReferences } from '../../src/host/rendererReferences'
import {
  prepareExportBatch, scanExportFences, type ExportPreflightServices, type ExportPermission,
} from '../../src/host/exportPreflight'
import type { AddonExportConverterDeclaration, AddonExportConverterSession, AddonExportOutput } from '../../src/shared/addonExportApi'
import type { AddonExecutionJob } from '../../src/shared/rendererExecution'
import { createExportPreflight } from '../../src/host/exportPreflightWiring'
import { installLocale } from '../../src/shared/i18n'
import { zhCn } from '../../src/shared/locales/zh-cn'

const show = vi.hoisted(() => vi.fn())
vi.mock('vscode', () => ({
  Uri: { file: (source: string) => source },
  workspace: { getWorkspaceFolder: () => undefined },
  window: { showQuickPick: show },
  CancellationTokenSource: class {
    token = { isCancellationRequested: false }
    cancel() { this.token.isCancellationRequested = true }
    dispose() {}
  },
}))

const chart = (name: string, type = 'chart') => ['~~~' + type, name, '~~~'].join('\n')
const svg = (source: string) => ({ ok: true, format: 'svg', bytes: new Uint8Array(Buffer.from(source)) } as const)
const job: AddonExecutionJob = { inputs: [], steps: [{ tool: 'plot', outputs: ['out.svg'] }] }

describe('#806 汇总本次图形输出权限，逐个报告未获准的围栏', () => {
  let dir: string, a: string, b: string, shared: string
  let authority: PermissionService, grants: PermissionGrant[]
  let services: ExportPreflightServices
  let registry: AddonExportConverterService, pool: AddonExportExecutionPool
  let stop: AbortController
  const choose = vi.fn<ExportPreflightServices['choose']>()
  const prompt = vi.fn(async () => undefined)
  const convert = vi.fn<AddonExportConverterSession['convert']>()
  const open = vi.fn(() => ({ convert, dispose() {} }))
  const outputs: AddonExportOutput[] = []
  const read: AddonExportConverterSession['convert'] = async ({ output, target }) => {
    if (!output || target.kind !== 'code-fence') throw Error('missing output capability')
    outputs.push(output)
    const answer = await output.read(target.source)
    return answer.status === 'allowed' ? svg(Buffer.from(answer.bytes).toString()) : svg('must not deliver stale cache')
  }
  const install = (id = 'one', language = 'chart', preflight: AddonExportConverterDeclaration['preflight'] =
    ({ target }) => ({ reads: [target.source, target.source] })) =>
    registry.registerAddonConverter(id, { id: 'test', title: 'Chart', formats: ['svg'], languages: [language],
      kind: 'code-fence', preflight, createSession: open })
  const scan = (fsPath: string, ...blocks: string[]) => scanExportFences({
    fsPath, text: ['# Diagram', ...blocks].join('\n'), version: fsPath === a ? 3 : 4,
  })
  const prepare = (fences: ReturnType<typeof scan>) => prepareExportBatch(services, fences, {
    pool, format: 'png', theme: 'dark', purpose: 'pdf', signal: stop.signal,
  })
  beforeEach(async () => {
    installLocale('zh-cn', zhCn)
    dir = await realpath(await mkdtemp(join(tmpdir(), 'vsidian-output-')))
    a = join(dir, 'a', 'A.md')
    b = join(dir, 'b', 'B.md')
    shared = join(dir, 'shared')
    for (const source of [a, b]) {
      await mkdir(dirname(source))
      await writeFile(source, '# Disk')
      await writeFile(join(dirname(source), 'inside'), source === a ? 'A' : 'B')
    }
    await writeFile(shared, 'outside')
    grants = []
    authority = new PermissionService('machine', {
      read: () => grants, write: async next => { grants = next },
    }, () => undefined)
    registry = new AddonExportConverterService()
    stop = new AbortController()
    pool = registry.createExecutionPool({ signal: stop.signal })
    services = { permissions: authority, references: new RendererReferences(authority, prompt), rootOf: dirname, choose }
    outputs.length = 0
    vi.clearAllMocks()
    convert.mockReset().mockImplementation(read)
    choose.mockReset().mockImplementation(async rows => rows)
  })
  afterEach(async () => {
    stop.abort()
    await pool.dispose()
    expect(prompt).not.toHaveBeenCalled()
    await rm(dir, { recursive: true, force: true })
  })

  it('A 和 B 的同名引用分别解析；同来源、使用方、目标去重，拒绝与继续可同时发生', async () => {
    install()
    install('other', 'other')
    const pick = (row: ExportPermission) => row.source === a && row.consumer === 'addon:one'
    choose.mockImplementation(async rows => rows.filter(pick))
    const fences = [
      ...scan(a, chart('../shared'), chart(shared), chart('../shared', 'other'), chart('inside')),
      ...scan(b, chart('../shared'), chart('../shared'), chart('inside'), chart('x', 'plain')),
    ]
    const batch = await prepare(fences)
    expect(choose).toHaveBeenCalledTimes(1)
    expect(choose.mock.calls[0][0]).toMatchObject([
      { consumer: 'addon:one', source: a, target: shared, operation: 'read' },
      { consumer: 'addon:other', source: a, target: shared, operation: 'read' },
      { consumer: 'addon:one', source: b, target: shared, operation: 'read' },
    ])
    expect(batch!.warnings.map(w => [w.index, w.source, w.line])).toEqual([[2, a, 8], [4, b, 2], [5, b, 5]])
    expect(open).not.toHaveBeenCalled()
    for (const [index, data] of ['outside', 'outside', false, 'A', false, false, 'B', undefined].entries()) {
      const result = await batch!.render(index)
      if (data === undefined) expect(result).toBeUndefined()
      else if (data === false) expect(result).toMatchObject({ ok: false })
      else expect(result).toMatchObject({ ...svg(String(data)), fellBackFrom: 'png' })
    }
    expect(batch!.warnings).toHaveLength(3)
    expect(convert).toHaveBeenCalledTimes(4)
    expect(convert.mock.calls[3][0]).toMatchObject({
      target: { notePath: b, source: 'inside' }, theme: 'dark',
      location: { purpose: 'pdf', version: 4, from: fences[6].from },
    })
    expect(grants).toEqual([])
    expect(await outputs[0].read('../shared')).toEqual({ status: 'expired' })
    batch!.dispose()
    choose.mockResolvedValueOnce([])
    const later = await prepare(fences.slice(0, 1))
    expect(choose).toHaveBeenCalledTimes(2)
    expect(await later!.render(0)).toMatchObject({ ok: false })
    later!.dispose()
  })

  it('取消选择或取消正在等待的任务不创建转换会话；明确空选则保留源码和警告', async () => {
    install()
    const fences = scan(a, chart('../shared'))
    choose.mockResolvedValueOnce(undefined)
    expect(await prepare(fences)).toBeUndefined()
    choose.mockResolvedValueOnce([])
    const refused = await prepare(fences)
    expect(refused!.warnings.length).toBe(1)
    expect(await refused!.render(0)).toMatchObject({ ok: false })
    refused!.dispose()
    choose.mockImplementationOnce(async rows => { stop.abort(); return rows })
    expect(await prepare(fences)).toBeUndefined()
    expect(open).not.toHaveBeenCalled()
    expect(grants).toEqual([])
  })

  it('未知外部依赖不沿用同批其他围栏的临时授权；即便提供者声称命中缓存也不能交付', async () => {
    install('one', 'chart', ({ target }) => target.source === '../shared' ? { reads: ['../shared'] } : {})
    convert.mockImplementationOnce(async ({ output }) => {
      expect(await output!.read('../shared')).toEqual({ status: 'permission-required' })
      return svg('must not leak')
    })
    const batch = await prepare(scan(a, chart('inside'), chart('../shared')))
    expect(await batch!.render(0)).toMatchObject({ ok: false })
    expect(await batch!.render(1)).toMatchObject(svg('outside'))
    expect(batch!.warnings.map(w => w.line)).toEqual([2])
    expect(choose).toHaveBeenCalledOnce()
    batch!.dispose()
  })

  it('已有授权不再询问；撤销取消受影响的在途任务且不改变其他围栏', async () => {
    install()
    const id = await authority.grant({ consumer: 'addon:one', operation: 'read', source: a, target: shared }, 'file')
    let entered!: () => void
    const ready = new Promise<void>(resolve => { entered = resolve })
    convert.mockImplementationOnce(async () => {
      entered()
      return new Promise<never>(() => {})
    })
    const batch = await prepare(scan(a, chart('../shared'), chart('inside')))
    expect(choose).not.toHaveBeenCalled()
    const pending = batch!.render(0)
    await ready
    await authority.revoke(id!)
    expect(convert.mock.calls[0][1].aborted).toBe(true)
    expect(await pending).toMatchObject({ ok: false })
    expect(batch!.current(0)).toBe(false)
    expect(await batch!.render(1)).toMatchObject(svg('A'))
    batch!.dispose()
    expect(batch!.current(1)).toBe(false)
  })

  it('#808 缓存监听转换时才读取的外部文件，任务收尾不会留下读取能力', async () => {
    install('one', 'chart', () => ({}))
    const id = await authority.grant({ consumer: 'addon:one', operation: 'read', source: a, target: shared }, 'file')
    const batch = (await prepare(scan(a, chart('../shared'), chart('inside'))))!
    expect(await batch.render(0)).toMatchObject(svg('outside'))
    expect(await batch.render(1)).toMatchObject(svg('A'))
    const external = batch.retainPermissions([0])
    const internal = batch.retainPermissions([1])
    batch.dispose()
    await pool.dispose()
    expect(await outputs[0].read('../shared')).toEqual({ status: 'expired' })
    expect(external.current(true)).toBe(true)
    await authority.revoke(id!)
    expect(external.invalidated.aborted).toBe(true)
    expect(external.current()).toBe(false)
    expect(internal.current(true)).toBe(true)
    external.dispose()
    internal.dispose()
  })

  it('#808 临时许可只用于本轮显示，重挂不复用', async () => {
    install()
    const batch = (await prepare(scan(a, chart('../shared'))))!
    expect(await batch.render(0)).toMatchObject(svg('outside'))
    const lease = batch.retainPermissions([0])
    batch.dispose()
    expect(lease.current()).toBe(true)
    expect(lease.current(true)).toBe(false)
    lease.dispose()
    expect(lease.current()).toBe(false)
  })

  it('固定快照按 LF 坐标保留引用原文；来源失效、无效请求和未配置工具不主动申请', async () => {
    const fences = scanExportFences({ fsPath: a, version: 'saved', text: 'before\r\n> ~~~ChArt\r\n> inside\r\n> ~~~' })
    expect(fences).toMatchObject([{ version: 'saved', line: 2, from: 7, target: { language: 'chart', source: 'inside' } }])
    install()
    install('tool', 'tool', () => ({ tools: ['plot'] }))
    install('wrong', 'wrong', () => ({ reads: Array(129).fill('../shared') }))
    const batch = await prepare([...fences, ...scan('', chart('inside')), ...scan(a, chart('x', 'wrong'), chart('x', 'tool'))])
    expect(batch!.warnings.map(w => w.index)).toEqual([1, 2, 3])
    expect(choose).not.toHaveBeenCalled()
    const changed = await prepare(fences)
    registry.registerAddonConverter('later', { id: 'new', title: 'Replacement', formats: ['svg'],
      languages: ['chart'], kind: 'code-fence', createSession: open })
    expect(await changed!.render(0)).toMatchObject({ ok: false })
    expect(open).not.toHaveBeenCalled()
    changed!.dispose()
    batch!.dispose()
  })
  it('已批准程序在执行前换成其他身份时，当前工作须失效；同一来源只核实一次候选', async () => {
    const request = { operation: 'execute', target: shared, source: a, consumer: 'addon:one', program: 'v1' } as const
    const identify = vi.fn(async () => ({ status: 'allowed' as const, request, path: shared }))
    services.execution = { identify, async run(origin) {
      const next = { ...request, program: 'v2' }
      origin.track?.(next)
      return { status: 'ok', diagnostics: [], outputs: [] }
    } }
    install('one', 'chart', () => ({ tools: ['plot'] }))
    convert.mockImplementationOnce(async ({ output }) => {
      await output!.run(job)
      return svg('stale cache')
    })
    const batch = await prepare(scan(a, chart('1'), chart('2')))
    expect(await batch!.render(0)).toMatchObject({ ok: false })
    expect(identify).toHaveBeenCalledOnce()
    expect(batch!.current(0)).toBe(false)
    batch!.dispose()
  })
  it('同目标的读取与执行分开裁决，程序入口、真实路径和身份贯穿到静默执行', async () => {
    const request = { operation: 'execute', target: shared, source: a, consumer: 'addon:one', program: 'identity-v1' } as const
    const path = join(dir, 'plot')
    const run = vi.fn<NonNullable<ExportPreflightServices['execution']>['run']>(async (origin, task, options) => {
      expect(origin.allowsOnce?.(request)).toBe(true)
      const replaced = { ...request, program: 'identity-v2' }
      expect(origin.allowsOnce?.(replaced)).toBe(false)
      expect(origin.allowsOnce?.({ ...request, operation: 'read' })).toBe(false)
      expect(task).toEqual(job)
      expect(options).toEqual({ signal: expect.any(AbortSignal) })
      return { status: 'ok', outputs: [{ name: 'out.svg', bytes: Buffer.from('ok') }], diagnostics: [] }
    })
    services.execution = { identify: async () => ({ status: 'allowed', request, path }), run }
    install('one', 'chart', ({ target }) => target.source === 'run' ? { tools: ['plot', 'plot'] } : { reads: ['../shared'] })
    const fences = scan(a, chart('../shared'), chart('run'))
    choose.mockImplementationOnce(async rows => rows.filter(row => row.operation === 'read'))
    const partial = await prepare(fences)
    expect(choose.mock.calls[0][0]).toMatchObject([{ operation: 'read', target: shared },
      { target: shared, operation: 'execute', path, tool: 'plot' }])
    expect(await partial!.render(0)).toMatchObject(svg('outside'))
    expect(await partial!.render(1)).toMatchObject({ ok: false })
    expect(run).not.toHaveBeenCalled()
    partial!.dispose()
    convert.mockImplementationOnce(async ({ output }) => {
      const result = await output!.run(job)
      return result.status === 'ok' ? svg('tool') : { ok: false, reason: result.status }
    })
    const next = await prepare(fences.slice(1))
    expect(await next!.render(0)).toMatchObject(svg('tool'))
    expect(run).toHaveBeenCalledOnce()
    next!.dispose()
  })
  it('执行项优先显示真实程序位置，保留调用入口与来源；任务取消同时关闭系统多选框', async () => {
    const path = join(dir, 'launcher')
    const request = { operation: 'execute', target: shared, source: a, consumer: 'addon:one', program: 'v1' } as const
    const prepare = createExportPreflight({ service: authority, host: 'local' }, {
      references: services.references, execution: { identify: async () => ({ status: 'allowed', request, path }), run: vi.fn() },
    })
    install('one', 'chart', () => ({ tools: ['plot'] }))
    show.mockImplementationOnce(async rows => { stop.abort(); return rows })
    expect(await prepare(scan(a, chart('x')), {
      pool, signal: stop.signal, purpose: 'markdown', format: 'svg', theme: 'light',
    })).toBeUndefined()
    const [rows, options, token] = show.mock.calls[0]
    expect(rows[0]).toMatchObject({ picked: false, description: 'one' })
    expect(rows[0].detail).toContain(shared)
    expect(rows[0].detail).toContain(path)
    expect(rows[0].detail).toContain(a)
    expect(rows[0].detail).not.toContain('←')
    expect(options.canPickMany).toBe(true)
    expect(token.isCancellationRequested).toBe(true)
    expect(open).not.toHaveBeenCalled()
  })
  it('执行项使用宿主提供的组件显示名；运行失败时提示具体程序名', async () => {
    const request = { operation: 'execute', target: shared, source: a, consumer: 'addon:one', program: 'v1' } as const
    const prepare = createExportPreflight({
      service: authority,
      host: '本机（dev）',
      consumerLabel: () => 'Block Renderers (one)',
    }, {
      references: services.references,
      execution: {
        identify: async () => ({ status: 'allowed', request, path: shared }),
        run: async () => ({ status: 'error', tool: 'plot', diagnostics: [] }),
      },
    })
    install('one', 'chart', () => ({ tools: ['plot'] }))
    convert.mockImplementationOnce(async ({ output }) => {
      await output!.run({ inputs: [], steps: [{ tool: 'plot', outputs: [] }] })
      return svg('ignored')
    })
    show.mockImplementationOnce(async rows => rows)
    const batch = (await prepare(scan(a, chart('x')), {
      pool, signal: stop.signal, purpose: 'markdown', format: 'svg', theme: 'light',
    }))!
    const [rows] = show.mock.calls[0]
    expect(rows[0]).toMatchObject({ description: 'Block Renderers (one)' })
    expect(rows[0].detail).toContain(shared)
    expect(rows[0].detail).toContain(a)
    expect(await batch.render(0)).toMatchObject({ ok: false, reason: expect.stringContaining('plot') })
    batch.dispose()
  })
})
