import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as fs from 'node:fs/promises'
import * as path from 'node:path'
import { tmpdir } from 'node:os'
import { PermissionService, type PermissionGrant } from '../../src/host/permissionService'
import { RendererReferences } from '../../src/host/rendererReferences'
import { addonPermissionConsumer } from '../../src/shared/permissions'
import { RendererSourceHost } from '../../src/host/rendererSourceHost'
import type { RendererBinding, RendererReply } from '../../src/shared/rendererReferences'
import { isWebviewToHost } from '../../src/shared/protocol'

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
  it('宿主签发的凭据只给该组件、该代次和挂载；退场、撤销、迟到审批失效', async () => {
    const replies: RendererReply[] = []
    const host = new RendererSourceHost(service, permissions, async () => origin(), reply => replies.push(reply))
    const binding: RendererBinding = {
      addonId: 'one.graph', providerId: 'one.graph/id', generation: 2, mode: 'reading', language: 'chart',
      code: 'same.csv', from: 4, version: 1, target: { kind: 'reading', occurrence: 'B' },
    }
    const bind = { kind: 'rendererSource.bind', id: 'mount', binding } as const
    expect(isWebviewToHost(bind)).toBe(true)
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
    await host.handle(read)
    expect(replies.pop()).toMatchObject({ result: { status: 'expired' } })
    const pending = host.handle(bind)
    await host.handle({ kind: 'rendererSource.release', id: 'mount' })
    await pending
    expect(replies).toHaveLength(0)
    host.clear()
  })
})
