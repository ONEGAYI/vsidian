import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as fs from 'node:fs/promises'
import * as path from 'node:path'
import { tmpdir } from 'node:os'
import { PermissionService, type PermissionGrant } from '../../src/host/permissionService'
import { RendererReferences } from '../../src/host/rendererReferences'
import { addonPermissionConsumer } from '../../src/shared/permissions'
import { rendererDocument, RendererSourceHost } from '../../src/host/rendererSourceHost'
import type { RendererExecution } from '../../src/host/rendererExecution'
import { RendererDependencies } from '../../src/host/rendererDependencies'
import type { RendererBinding, RendererReply } from '../../src/shared/rendererReferences'
import { isHostToWebview, isWebviewToHost } from '../../src/shared/protocol'
import { IMAGE_EVENT_DEBOUNCE_MS, IMAGE_VERIFY_INTERVAL_MS } from '../../src/shared/imageRefresh'

vi.mock('node:fs/promises', { spy: true })

describe('#796 只有经宿主绑定的围栏可按实际笔记取资源', () => {
  let root: string
  let source: string
  let outside: string
  let grants: PermissionGrant[]
  let permissions: PermissionService
  let service: RendererReferences
  let active: boolean
  const choose = vi.fn<() => Promise<'once' | 'file' | 'directory' | undefined>>()
  const origin = (addonId = 'one.graph') => ({ addonId, source, root: path.dirname(source), current: () => active })
  beforeEach(async () => {
    root = await fs.realpath(await fs.mkdtemp(path.join(tmpdir(), 'render-source-')))
    source = path.join(root, 'notes', 'B.md')
    outside = path.join(root, 'data.csv')
    await fs.mkdir(path.dirname(source))
    await fs.writeFile(source, 'B')
    await fs.writeFile(path.join(root, 'notes', 'same.csv'), 'B-93')
    await fs.writeFile(outside, 'external')
    grants = []
    permissions = new PermissionService('ssh-a', {
      read: () => grants, write: async next => { grants = next },
    }, () => undefined)
    service = new RendererReferences(permissions, choose)
    active = true
    choose.mockReset()
    vi.clearAllMocks()
  })
  afterEach(async () => {
    vi.useRealTimers()
    await fs.rm(root, { recursive: true, force: true })
  })
  it('根只管边界，相对路径从来源目录起算；查询不交付字节', async () => {
    const note = { ...origin(), root }
    expect(await service.access(note, './same.csv', 'query')).toEqual({ status: 'allowed' })
    expect(await service.access(note, './same.csv', 'read')).toEqual({ status: 'allowed', data: 'Qi05Mw==' })
    expect(await service.access(note, '../data.csv', 'read')).toEqual({ status: 'allowed', data: 'ZXh0ZXJuYWw=' })
    expect(await service.access(note, 'missing.csv', 'read')).toEqual({ status: 'not-found' })
    expect(choose).not.toHaveBeenCalled()
  })
  it('无基准、失效和非法路径均拒绝，不打开文件或申请', async () => {
    expect(await service.access({ ...origin(), source: '' }, outside, 'request')).toEqual({ status: 'no-source' })
    for (const file of ['', ' ../bad', 'file:///a', 'https://example.org/', '//server/a', 'a\u0000b', 'a\u202eb']) {
      expect(await service.access(origin(), file, 'request')).toEqual({ status: 'denied' })
    }
    active = false
    expect(await service.access(origin(), './same.csv', 'request')).toEqual({ status: 'expired' })
    expect(choose).not.toHaveBeenCalled()
    expect(fs.realpath).not.toHaveBeenCalled()
  })
  it('越界相对、绝对路径、其他组件及图片授权都不能让静默请求探测外部文件', async () => {
    const target = outside
    for (const consumer of ['builtin.image', addonPermissionConsumer('other.graph')]) {
      await permissions.grant({ consumer, operation: 'read', source, target }, 'file')
    }
    for (const file of [target, '../data.csv', '../unknown.csv']) {
      expect(await service.access(origin(), file, 'query')).toEqual({ status: 'permission-required' })
      expect(await service.access(origin(), file, 'read')).toEqual({ status: 'permission-required' })
    }
    expect(await service.access(origin(), target, 'request')).toEqual({ status: 'denied' })
    expect(choose).toHaveBeenCalledTimes(1)
    for (const fn of [fs.realpath, fs.stat, fs.open]) expect(fn).not.toHaveBeenCalled()
  })
  it('#806 预检与读取用同一目标；只在当前批次命中本次选择，不探测或保存其他文件', async () => {
    const request = { consumer: 'addon:one.graph', operation: 'read', source, target: outside }
    expect(service.plan(origin(), '../data.csv')).toEqual({ request, external: true })
    expect(service.plan(origin(), outside)).toEqual({ request, external: true })
    expect(service.plan(origin(), './same.csv')).toMatchObject({ external: false })
    expect(service.plan(origin(), '../wrong\u0000')).toEqual({ status: 'denied' })
    const readDependency = vi.fn()
    const note = { ...origin(), readDependency, allowsOnce: (r: { target: string }) => r.target === outside }
    expect(await service.access(note, '../unknown.csv', 'read')).toEqual({ status: 'permission-required' })
    for (const fn of [fs.realpath, fs.stat, fs.open]) expect(fn).not.toHaveBeenCalled()
    expect(await service.access(note, '../data.csv', 'read')).toEqual({ status: 'allowed', data: 'ZXh0ZXJuYWw=' })
    expect(await service.access(origin(), outside, 'read')).toEqual({ status: 'permission-required' })
    expect(choose).not.toHaveBeenCalled()
    expect(readDependency).not.toHaveBeenCalled()
    expect(grants).toHaveLength(0)
  })
  it('仅本次返回本轮字节；持久权限仅限当前组件与来源，撤销立即关门', async () => {
    choose.mockResolvedValueOnce('once').mockResolvedValueOnce('file')
    const allowed = { status: 'allowed', data: 'ZXh0ZXJuYWw=' }
    expect(await service.access(origin(), outside, 'request')).toEqual(allowed)
    expect(await service.access(origin(), outside, 'read')).toEqual({ status: 'permission-required' })
    expect(grants).toHaveLength(0)
    expect(await service.access(origin(), outside, 'request')).toEqual(allowed)
    expect(choose).toHaveBeenLastCalledWith({ consumer: 'addon:one.graph', source, target: outside, directory: root })
    expect(await service.access(origin(), outside, 'read')).toEqual(allowed)
    expect(await service.access(origin('other.graph'), outside, 'read')).toEqual({ status: 'permission-required' })
    expect(await service.access({ ...origin(), source: path.join(root, 'notes', 'A.md') }, outside, 'read'))
      .toEqual({ status: 'permission-required' })
    expect(permissions.find({ consumer: 'builtin.image', source, operation: 'read', target: outside })).toBeUndefined()
    const pending = service.access(origin(), outside, 'read')
    await permissions.revoke(permissions.list()[0]!.id)
    expect(await pending).toEqual({ status: 'expired' })
    expect(await service.access(origin(), outside, 'read')).toEqual({ status: 'permission-required' })
  })
  it('未获选择时失效的租约不落盘；目录别名与硬链接不给越界字节', async () => {
    await fs.symlink(root, path.join(root, 'notes', 'alias'), 'junction')
    await fs.link(outside, path.join(root, 'notes', 'shortcut'))
    expect(await service.access(origin(), 'alias/data.csv', 'read')).toEqual({ status: 'denied' })
    expect(await service.access(origin(), 'alias/missing.csv', 'read')).toEqual({ status: 'denied' })
    expect(await service.access(origin(), 'shortcut', 'read')).toEqual({ status: 'denied' })
    choose.mockImplementation(async () => { active = false; return 'directory' })
    expect(await service.access(origin(), outside, 'request')).toEqual({ status: 'expired' })
    expect(grants).toHaveLength(0)
  })
  it('工作区授权后重新挂载已被回收的嵌入 B，仍只读取 B 的同名依赖', async () => {
    const A = path.join(root, 'A.md')
    await fs.writeFile(path.join(root, 'same.csv'), 'A-61')
    const authority = new PermissionService('local', {
      read: () => grants, write: async next => { grants = next },
    }, () => root)
    const sourceDoc = { uri: source, version: 1, isClosed: false, getText: () => '~~~chart\nsame.csv\n~~~' }
    let model = sourceDoc
    let anchor = { version: 1, from: 0 }
    const open = vi.fn(async () => model)
    const replies: RendererReply[] = []
    const program = { consumer: addonPermissionConsumer('one.graph'), target: path.join(root, 'tool'),
      operation: 'execute' as const, program: 'tool-v1' }
    const dependencies = new RendererDependencies(() => () => {})
    const host = new RendererSourceHost(new RendererReferences(authority, choose), authority, async () => {
      const guard = rendererDocument(sourceDoc, doc =>
        doc.getText().startsWith('~~~chart\nsame.csv\n~~~', anchor.from) ? anchor.version : undefined, () => active, open)
      return { ...origin(), root, ...guard }
    }, reply => replies.push(reply), dependencies, { async handle(note) {
      const query = { ...program, source: note.source }
      note.track?.(query)
      return { status: authority.find(query) === undefined ? 'permission-required' : 'allowed', diagnostics: [] }
    } })
    const bind = async (id: string) => {
      const addonId = 'one.graph', generation = 1
      await host.handle({ kind: 'rendererSource.bind', id, binding: { addonId, generation,
        providerId: 'one.graph/id', mode: 'live', target: { kind: 'live', portId: 'B' },
        code: 'same.csv', language: 'chart', version: 1, from: 0 } })
      const bound = replies.pop()
      if (bound?.kind !== 'rendererSource.bound' || !bound.token) throw Error('B 没有重新绑定')
      return { id, generation, addonId, token: bound.token }
    }
    const before = await bind('first')
    const query = { kind: 'rendererSource.execute', reqId: 1, command: { action: 'query', tools: ['draw'] } } as const
    await host.handle({ ...query, ...before })
    expect(replies.pop()).toMatchObject({ result: { status: 'permission-required' } })
    sourceDoc.isClosed = true
    model = { ...sourceDoc, isClosed: false }
    await authority.grant({ ...program, source: A }, 'program', () => true, 'workspace')
    expect(replies.pop()).toEqual({ kind: 'rendererSource.invalidate', id: 'first' })
    const after = await bind('second')
    await host.handle({ ...query, ...after })
    expect(replies.pop()).toMatchObject({ result: { status: 'allowed' } })
    const read = { kind: 'rendererSource.access', reqId: 2, reference: 'same.csv', action: 'read' } as const
    model.isClosed = true
    model = { ...sourceDoc, isClosed: false }
    await host.handle({ ...read, ...before })
    expect(replies.pop()).toMatchObject({ result: { status: 'expired' } })
    await host.handle({ ...read, ...after })
    expect(replies.pop()).toMatchObject({ result: { status: 'allowed', data: 'Qi05Mw==' } })
    expect(open).toHaveBeenCalledTimes(2)
    await host.handle({ ...after, kind: 'rendererSource.watch', watchId: 1, reference: 'same.csv' })
    model.isClosed = true
    model = { ...sourceDoc, isClosed: false }
    await dependencies.verify()
    // 重新取得的 B 不再是最初的 TextDocument；只有新对象的版本、正文会随输入变化。
    model.version++
    model.getText = () => '甲\n' + sourceDoc.getText()
    anchor = { version: 2, from: 2 }
    await host.handle({ ...read, ...after })
    expect(replies.pop()).toMatchObject({ result: { status: 'allowed', data: 'Qi05Mw==' } })
    await fs.writeFile(path.join(root, 'notes', 'same.csv'), 'B-UPDATED')
    await dependencies.verify()
    expect(replies.pop()).toEqual({ kind: 'rendererSource.dependency', id: 'second', watchId: 1, change: 'changed' })
    model.isClosed = true
    model = { ...model, isClosed: false, getText: () => '乙\n' + sourceDoc.getText() }
    await host.handle({ ...read, ...after })
    expect(replies.pop()).toMatchObject({ result: { status: 'expired' } })
    expect(choose).not.toHaveBeenCalled()
    host.clear()
  })
  it('重开只能接续仍在场的同一份笔记，版本、URI、正文或所属端口变化均不放行', async () => {
    const original = { uri: source, version: 1, isClosed: true, getText: () => 'B' }
    const open = vi.fn(async () => ({ ...original, isClosed: false }))
    const guard = rendererDocument(original, 1, () => active, open)
    for (const patch of [{ version: 2 }, { uri: outside }, { getText: () => 'different' }]) {
      open.mockResolvedValueOnce({ ...original, ...patch, isClosed: false })
      await guard.reopen?.()
      expect(guard.current()).toBe(false)
    }
    open.mockRejectedValueOnce(new Error('unavailable'))
    await guard.reopen?.()
    expect(guard.current()).toBe(false)
    const pending = guard.reopen?.()
    active = false
    await pending
    await guard.reopen?.()
    expect(open).toHaveBeenCalledTimes(5)
    active = true
    expect(guard.current()).toBe(false)
  })
  it('宿主签发的凭据只给该组件、该代次和挂载；退场、撤销、迟到审批失效', async () => {
    const replies: RendererReply[] = []
    const dispose = vi.fn()
    const host = new RendererSourceHost(service, permissions, async () => ({ ...origin(), dispose }), reply => replies.push(reply))
    const binding: RendererBinding = {
      addonId: 'one.graph', providerId: 'one.graph/id', generation: 2, mode: 'reading', language: 'chart',
      code: 'same.csv', from: 4, version: 1, target: { kind: 'reading', occurrence: 'B' },
    }
    const bind = { kind: 'rendererSource.bind', id: 'mount', binding } as const
    expect(isWebviewToHost(bind)).toBe(true)
    expect(isWebviewToHost({ ...bind, binding: { ...binding, liveMount: true } })).toBe(false)
    expect(isWebviewToHost({ ...bind, binding: { ...binding, target: { kind: 'reading', path: source } } })).toBe(false)
    await host.handle(bind)
    const bound = replies.pop()
    if (bound?.kind !== 'rendererSource.bound' || !bound.token) throw Error('not bound')
    const read = { kind: 'rendererSource.access', id: 'mount', reqId: 1, token: bound.token, addonId: binding.addonId,
      generation: 2, reference: './same.csv', action: 'read' } as const
    expect(isWebviewToHost({ ...read, action: 'execute' })).toBe(false)
    for (const patch of [{ token: 'forged' }, { id: 'another' }, { addonId: 'other' }, { generation: 3 }]) {
      await host.handle({ ...read, ...patch })
      expect(replies.pop()).toMatchObject({ result: { status: 'expired' } })
    }
    await host.handle(read)
    expect(replies.pop()).toMatchObject({ result: { status: 'allowed', data: 'Qi05Mw==' } })
    choose.mockResolvedValueOnce('file')
    await host.handle({ ...read, reference: outside, action: 'request' })
    expect(replies.pop()).toMatchObject({ result: { status: 'allowed' } })
    await permissions.revoke(permissions.list()[0]!.id)
    expect(replies.pop()).toEqual({ kind: 'rendererSource.invalidate', id: 'mount' })
    expect(dispose).toHaveBeenCalledOnce()
    await host.handle(read)
    expect(replies.pop()).toMatchObject({ result: { status: 'expired' } })
    const pending = host.handle(bind)
    await host.handle({ kind: 'rendererSource.release', id: 'mount' })
    await pending
    expect(replies).toHaveLength(0)
    host.clear()
    expect(dispose).toHaveBeenCalledTimes(2)
  })

  it('外部替换使跟踪区间断开时通知页面；旧挂点的迟到通知不影响新挂点', async () => {
    const replies: RendererReply[] = []
    const lost: (() => void)[] = []
    const host = new RendererSourceHost(service, permissions, async (_binding, invalidate) => {
      lost.push(invalidate)
      return origin()
    }, reply => replies.push(reply))
    const bind = { kind: 'rendererSource.bind', id: 'live', binding: {
      addonId: 'one.graph', providerId: 'one.graph/id', generation: 1, mode: 'live', liveMount: true,
      language: 'chart', code: 'same.csv', from: 0, version: 1, target: { kind: 'main' },
    } } as const
    await host.handle(bind)
    lost[0]!()
    await Promise.resolve()
    expect(replies.pop()).toEqual({ kind: 'rendererSource.invalidate', id: 'live' })
    await host.handle(bind)
    lost[0]!()
    await Promise.resolve()
    expect(replies.pop()).toMatchObject({ kind: 'rendererSource.bound', id: 'live' })
    host.clear()
  })

  it('#804 来源分区不含路径，不随挂载、代次和源码版本变化，不能代替读取凭据', async () => {
    const bind = async (file: string, addonId: string, machine: string, generation: number) => {
      const authority = new PermissionService(machine, { read: () => [], write: async () => {} }, () => undefined)
      const replies: RendererReply[] = []
      const host = new RendererSourceHost(new RendererReferences(authority, choose), authority,
        async () => ({ ...origin(addonId), source: file }), reply => replies.push(reply))
      const id = 'instance' + generation
      await host.handle({ kind: 'rendererSource.bind', id, binding: { addonId, providerId: addonId + '/id',
        generation, version: generation, target: { kind: 'main' }, mode: 'live', language: 'chart', code: './same.csv', from: 0 } })
      const result = replies.pop()
      if (result?.kind !== 'rendererSource.bound' || !result.partition) throw Error('no cache partition')
      expect(result.partition).not.toContain(file)
      expect(result.partition).not.toContain(machine)
      expect(result.partition).not.toEqual(result.token)
      await host.handle({ kind: 'rendererSource.access', id, reqId: 1, token: result.partition, addonId,
        generation, reference: './same.csv', action: 'read' })
      expect(replies.pop()).toMatchObject({ result: { status: 'expired' } })
      host.clear()
      return result.partition
    }
    const key = await bind(source, 'one.graph', 'ssh-a', 1)
    expect(await bind(source, 'one.graph', 'ssh-a', 2)).toBe(key)
    expect(await bind(path.join(root, 'notes', 'A.md'), 'one.graph', 'ssh-a', 1)).not.toBe(key)
    expect(await bind(source, 'two.graph', 'ssh-a', 1)).not.toBe(key)
    expect(await bind(source, 'one.graph', 'ssh-b', 1)).not.toBe(key)
  })

  async function subscribedHost(execution?: Pick<RendererExecution, 'handle'>, probe?: () => Promise<boolean>) {
    const replies: RendererReply[] = []
    const close = vi.fn()
    let emit!: (name: string | null) => void
    const start = vi.fn((_dir: string, onEvent: typeof emit) => {
      emit = onEvent
      return close
    })
    const deps = new RendererDependencies(start)
    const host = new RendererSourceHost(service, permissions, async () => origin(), reply => replies.push(reply), deps, execution, probe)
    const binding: RendererBinding = {
      addonId: 'one.graph', providerId: 'one.graph/id', generation: 2, mode: 'reading', language: 'chart',
      code: 'same.csv', from: 4, version: 1, target: { kind: 'reading', occurrence: 'B' },
    }
    const id = 'B/mount'
    await host.handle({ kind: 'rendererSource.bind', id, binding })
    const bound = replies.pop()
    if (bound?.kind !== 'rendererSource.bound' || !bound.token) throw Error('not bound')
    const key = { id, token: bound.token, addonId: binding.addonId, generation: binding.generation }
    const read = async (reference: string, action: 'read' | 'request' | 'query' = 'read') => {
      await host.handle({ kind: 'rendererSource.access', ...key, reqId: 1, action, reference })
      return replies.pop()
    }
    const watch = { kind: 'rendererSource.watch', ...key, watchId: 2, reference: './same.csv' } as const
    const stop = { kind: 'rendererSource.unwatch', ...key, watchId: 2 } as const
    const notice = { kind: 'rendererSource.dependency', id, watchId: 2, change: 'changed' } as const
    return { host, deps, key, read, watch, stop, notice, replies, start, close, emit: (name: string | null) => emit(name) }
  }

  it('#803 远端同页面只做一次连接检查，隐藏仍有回执，失联撤下结果并中止在途程序', async () => {
    vi.useFakeTimers()
    let finish!: () => void
    const abort = vi.fn()
    const handle = vi.fn<RendererExecution['handle']>(async (_note, command, signal) => {
      if (command.action === 'query') return { status: 'allowed', diagnostics: [] }
      signal.addEventListener('abort', abort)
      await new Promise<void>(resolve => { finish = resolve })
      return { status: 'ok', outputs: [], diagnostics: [] }
    })
    const probe = vi.fn<() => Promise<boolean>>().mockResolvedValue(false)
    const { host, key, replies } = await subscribedHost({ handle }, probe)
    try {
      expect(isHostToWebview({ kind: 'rendererSource.pulse', id: key.id })).toBe(true)
      await vi.advanceTimersByTimeAsync(10000)
      expect(probe).not.toHaveBeenCalled()
      const execute = { ...key, kind: 'rendererSource.execute', reqId: 3 } as const
      await host.handle({ ...execute, command: { action: 'query', tools: ['draw'] } })
      expect(replies.pop()).toMatchObject({ result: { status: 'allowed' } })
      const pending = host.handle({ ...execute, reqId: 4,
        command: { action: 'run', job: { inputs: [], steps: [{ tool: 'draw', outputs: [] }] } } })
      await vi.advanceTimersByTimeAsync(10000)
      expect(probe.mock.calls.length).toBeGreaterThan(1)
      expect(probe.mock.calls.length).toBeLessThanOrEqual(6)
      expect(abort).not.toHaveBeenCalled()
      probe.mockImplementation(() => new Promise(() => {}))
      await vi.advanceTimersByTimeAsync(9000)
      expect(abort).toHaveBeenCalledOnce()
      expect(replies.pop()).toEqual({ kind: 'rendererSource.invalidate', id: key.id })
      finish()
      await pending
      expect(replies.pop()).toMatchObject({ result: { status: 'expired' } })
      expect(vi.getTimerCount()).toBe(0)
    } finally { finish?.(); host.clear() }
  })

  it('#803 程序退出后等待客户端回执期间取消，不再发送产物', async () => {
    vi.useFakeTimers()
    let connected!: (value: boolean) => void
    const probe = () => new Promise<boolean>(resolve => { connected = resolve })
    const handle = vi.fn<RendererExecution['handle']>(async () => ({
      status: 'ok', outputs: [{ name: 'out', data: 'Qg==' }], diagnostics: [],
    }))
    const { host, key, replies } = await subscribedHost({ handle }, probe)
    try {
      const pending = host.handle({ ...key, kind: 'rendererSource.execute', reqId: 4,
        command: { action: 'run', job: { inputs: [], steps: [{ tool: 'draw', outputs: ['out'] }] } } })
      await vi.advanceTimersByTimeAsync(500)
      expect(replies).toHaveLength(0)
      await host.handle({ ...key, kind: 'rendererSource.cancel', reqId: 4 })
      connected(true)
      await pending
      expect(replies.pop()).toEqual({ kind: 'rendererSource.executed', id: key.id, reqId: 4,
        result: { status: 'cancelled', diagnostics: [] } })
      expect(vi.getTimerCount()).toBe(0)
    } finally { host.clear() }
  })

  it('#802/#804 同一来源撤权同时收回文件监听与在途执行，不回填迟到产物', async () => {
    let finish!: () => void
    const cancelled = vi.fn()
    const handle = vi.fn<RendererExecution['handle']>(async (note, _command, signal) => {
      // 同一目标另有程序身份，不能覆盖此前的文件读取授权。
      note.track?.({ consumer: addonPermissionConsumer(note.addonId), operation: 'execute',
        source: note.source, target: outside, program: 'draw' })
      signal.addEventListener('abort', cancelled, { once: true })
      await new Promise<void>(resolve => { finish = resolve })
      return { status: 'ok', outputs: [], diagnostics: [] }
    })
    const { host, key, read, watch, replies, close } = await subscribedHost({ handle })
    try {
      choose.mockResolvedValueOnce('file')
      expect(await read(outside, 'request')).toMatchObject({ result: { status: 'allowed' } })
      await host.handle({ ...watch, reference: outside })
      const pending = host.handle({ ...key, kind: 'rendererSource.execute', reqId: 3,
        command: { action: 'run', job: { inputs: [], steps: [{ tool: 'draw', outputs: [] }] } } })
      expect(handle).toHaveBeenCalledOnce()
      await permissions.revoke(permissions.list()[0]!.id)
      expect(close).toHaveBeenCalledOnce()
      expect(cancelled).toHaveBeenCalledOnce()
      finish()
      await pending
      expect(replies).toEqual([
        { kind: 'rendererSource.invalidate', id: key.id },
        { kind: 'rendererSource.executed', id: key.id, reqId: 3, result: { status: 'expired', diagnostics: [] } },
      ])
    } finally { finish?.(); host.clear() }
  })

  it('#804 订阅不是探测口：只接受本次读回的引用；查询、缺失、未批准和仅本次均不建立监听', async () => {
    const { host, deps, read, watch, stop, notice, replies, start } = await subscribedHost()
    try {
      expect(isWebviewToHost(watch)).toBe(true)
      expect(isWebviewToHost(stop)).toBe(true)
      expect(isWebviewToHost({ ...watch, watchId: -1 })).toBe(false)
      expect(isWebviewToHost({ ...watch, reference: 42 })).toBe(false)
      expect(isHostToWebview(notice)).toBe(true)
      expect(isHostToWebview({ ...notice, change: 'stale' })).toBe(false)
      expect(await read('./same.csv', 'query')).toMatchObject({ result: { status: 'allowed' } })
      expect(await read('./missing')).toMatchObject({ result: { status: 'not-found' } })
      expect(await read(outside)).toMatchObject({ result: { status: 'permission-required' } })
      choose.mockResolvedValueOnce('once')
      expect(await read('../data.csv', 'request')).toMatchObject({ result: { status: 'allowed' } })
      vi.clearAllMocks()
      for (const reference of [watch.reference, outside, '../data.csv', './missing', './never-read']) {
        await host.handle({ ...watch, reference })
      }
      await deps.verify()
      expect(fs.lstat).not.toHaveBeenCalled()
      expect(fs.open).not.toHaveBeenCalled()
      await read(watch.reference)
      for (const patch of [{ token: 'forged' }, { generation: 3 }, { addonId: 'other' }, { id: 'A/mount' }]) {
        await host.handle({ ...watch, ...patch })
      }
      expect(start).not.toHaveBeenCalled()
      expect(replies).toEqual([])
    } finally { host.clear() }
  })

  it('#804 读取至订阅间不漏变更；删除、不可访问及恢复可区分，维持态不重复通知', async () => {
    const { host, deps, read, watch, notice, replies, start, close } = await subscribedHost()
    const target = path.join(root, 'notes', 'same.csv')
    try {
      await read(watch.reference)
      await fs.writeFile(target, 'new data')
      await host.handle(watch)
      expect(replies.splice(0)).toEqual([notice])
      expect(start).toHaveBeenCalledTimes(1)
      await deps.verify()
      expect(replies).toEqual([])
      await fs.unlink(target)
      await deps.verify()
      await deps.verify()
      expect(replies.splice(0)).toEqual([{ ...notice, change: 'deleted' }])
      await fs.link(outside, target)
      await deps.verify()
      await deps.verify()
      expect(replies.splice(0)).toEqual([{ ...notice, change: 'inaccessible' }])
      await fs.unlink(target)
      await fs.writeFile(target, 'new data')
      await deps.verify()
      expect(replies.splice(0)).toEqual([notice])
      active = false
      await deps.verify()
      expect(close).toHaveBeenCalledOnce()
      expect(replies).toEqual([])
    } finally { host.clear() }
  })

  it('#804 读取后目录被重定向不跟随建监听，来源消失不能冒充依赖已删除', async () => {
    const { host, deps, read, watch, notice, replies, start } = await subscribedHost()
    const assets = path.join(root, 'notes', 'assets')
    const ref = 'assets/data.csv'
    try {
      await fs.mkdir(assets)
      await fs.writeFile(path.join(assets, 'data.csv'), 'safe')
      await read(ref)
      await fs.rename(assets, assets + '-old')
      await fs.symlink(root, assets, 'junction')
      await host.handle({ ...watch, reference: ref })
      expect(start).not.toHaveBeenCalled()
      expect(replies.splice(0)).toEqual([{ ...notice, change: 'inaccessible' }])
      await fs.unlink(assets)
      await fs.rename(assets + '-old', assets)
      await deps.verify()
      expect(start).toHaveBeenCalledOnce()
      expect(replies.splice(0)).toEqual([notice])
      await fs.unlink(source)
      await deps.verify()
      expect(replies.splice(0)).toEqual([{ ...notice, change: 'inaccessible' }])
    } finally { host.clear() }
  })

  it('#804 同目录只听目标；精确事件即使元数据相同也失效，隐藏先合并，释放截断在途核验', async () => {
    vi.useFakeTimers()
    const { host, deps, read, watch, notice, stop, replies, start, close, emit } = await subscribedHost()
    try {
      await read(watch.reference)
      await host.handle(watch)
      await host.handle({ ...watch, watchId: 3 })
      expect(start).toHaveBeenCalledOnce()
      await host.handle({ ...stop, watchId: 3 })
      expect(close).not.toHaveBeenCalled()
      emit('different.csv')
      await vi.advanceTimersByTimeAsync(IMAGE_EVENT_DEBOUNCE_MS)
      expect(replies).toEqual([])
      emit('same.csv')
      emit('same.csv')
      await vi.advanceTimersByTimeAsync(IMAGE_EVENT_DEBOUNCE_MS)
      await vi.waitFor(() => expect(replies.splice(0)).toEqual([notice]))
      await deps.setVisible(false)
      emit('same.csv')
      await vi.advanceTimersByTimeAsync(IMAGE_VERIFY_INTERVAL_MS)
      expect(replies).toEqual([])
      await deps.setVisible(true)
      expect(replies.splice(0)).toEqual([notice])
      await fs.unlink(path.join(root, 'notes', 'same.csv'))
      await vi.advanceTimersByTimeAsync(IMAGE_VERIFY_INTERVAL_MS)
      await vi.waitFor(() => expect(replies.splice(0)).toEqual([{ ...notice, change: 'deleted' }]))
      await fs.writeFile(path.join(root, 'notes', 'same.csv'), 'changed')
      const pending = deps.verify()
      await host.handle(stop)
      await pending
      expect(close).toHaveBeenCalledOnce()
      expect(replies).toEqual([])
      expect(vi.getTimerCount()).toBe(0)
    } finally { host.clear() }
  })

  it('#804 持久许可撤销立即释放监听，挂载退场不会留下延迟事件', async () => {
    const { host, read, watch, replies, close, emit } = await subscribedHost()
    try {
      choose.mockResolvedValueOnce('file')
      expect(await read(outside, 'request')).toMatchObject({ result: { status: 'allowed' } })
      await host.handle({ ...watch, reference: outside })
      emit('data.csv')
      await permissions.revoke(permissions.list()[0]!.id)
      expect(close).toHaveBeenCalledOnce()
      expect(replies).toEqual([{ kind: 'rendererSource.invalidate', id: watch.id }])
    } finally { host.clear() }
  })
})
