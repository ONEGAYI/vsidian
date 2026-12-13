import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as fs from 'node:fs/promises'
import * as path from 'node:path'
import { tmpdir } from 'node:os'
import { classifyImageTarget, classifyLinkTarget, type LinkContext } from '../../src/host/linkTarget'
import {
  ImageAccessService, externalImagePath, sourceImageTargets,
  type ImageGrantChoice,
} from '../../src/host/imageAccess'
import { PermissionService, permissionStore, type PermissionGrant } from '../../src/host/permissionService'

vi.mock('node:fs/promises', { spy: true })

const win = { docDir: 'D:\\lab\\notes', rootDir: 'D:\\lab\\notes', isWindowsHost: true }
describe('越界相对图片候选（#794）', () => {
  it.each(['', '#a', '?query', ' ', 'a.png:stream', '../a.png:stream', '../x:ads/a.png', '../a.png.',
    '../x./a.png', '../LPT1.png', '../foo%00.png', '..%2Fa.png%3Astream', '../passwd', '../data.txt',
    '//server/share/p.png', '\\\\server\\share\\p.png', '/assets/p.png', 'file:///d:/a.png', 'E:/a.png',
    '../%2e%2e/Z:/assets/p.png', 'data:image/png', 'https://example.org/a.png', './a.png',
  ])('不把 %s 当作候选', (src) => {
    expect(externalImagePath(src, win)).toBeUndefined()
  })
  it('保持正常链接、显式绝对与根内上行不变；按单文件和远端语义规范化', () => {
    expect(classifyLinkTarget('../a.png', win)).toMatchObject({ kind: 'blocked', reason: 'escape' })
    expect(classifyImageTarget('E:/a.png', win)).toEqual({ kind: 'absolute', fsPath: 'E:\\a.png' })
    expect(externalImagePath('../a.png', { ...win, rootDir: 'D:\\lab' })).toBeUndefined()
    expect(externalImagePath('%2e%2e\\a%20图.png', win)).toBe('D:\\lab\\a 图.png')
    expect(externalImagePath('../../a.png', { docDir: '/srv/a/b', rootDir: '/srv/a', isWindowsHost: false })).toBe('/srv/a.png')
  })
  it('宿主从来源提取真实图片，普通链接、HTML、代码和假引用不能用作授权凭据', () => {
    const text = [
      '![实图](../图%20A.png)', '![[../b.svg|50]]', '[链接](../c.png)', '<img src="../d.png">',
      '\x60![代码](../e.png)\x60', '[普通][link]', '[link]: ../f.png', '![引用][pic]', '[pic]: ../g.png',
    ].join('\n\n')
    const ctx = { docDir: '/srv/notes', rootDir: '/srv/notes', isWindowsHost: false }
    expect(sourceImageTargets(text, '/srv/notes/a.md', ctx)).toEqual(new Set(['/srv/图 A.png', '/srv/b.svg', '/srv/g.png']))
  })
})

describe('只为真实来源本轮装载或按当前笔记记住许可（#794）', () => {
  let root: string
  let source: string
  let target: string
  let records: PermissionGrant[]
  let ctx: LinkContext
  const choose = vi.fn<() => Promise<ImageGrantChoice | undefined>>()
  const store = {
    read: () => records,
    write: vi.fn(async (items: PermissionGrant[]) => { records = items }),
  }
  const permissions = (host = 'ssh-a', workspace = (_: string): string | undefined => undefined) =>
    new PermissionService(host, store, workspace)
  const service = (host = 'ssh-a') => new ImageAccessService(permissions(host), choose)
  const resolve = (action: 'request' | 'check', file = target, note = source, host = 'ssh-a', current = () => true) =>
    service(host).resolve({ action, source: note, target: file, current })
  beforeEach(async () => {
    root = await fs.realpath(await fs.mkdtemp(path.join(tmpdir(), 'image-auth-')))
    for (const dir of ['notes', 'assets', 'assets2']) await fs.mkdir(path.join(root, dir))
    source = path.join(root, 'notes', 'a.md')
    target = path.join(root, 'assets', 'a.svg')
    ctx = { docDir: path.dirname(source), rootDir: path.dirname(source), isWindowsHost: process.platform === 'win32' }
    await fs.writeFile(source, '![A](../assets/a.svg)')
    await fs.writeFile(target, '<svg xmlns="http://www.w3.org/2000/svg" width="34" height="18"/>')
    records = []
    choose.mockReset()
    store.write.mockClear()
  })
  afterEach(async () => {
    vi.clearAllMocks()
    await fs.rm(root, { recursive: true, force: true })
  })
  it('缺授权及取消均不探测，不发放路径、缓存或写记录；被动挂载不弹窗', async () => {
    vi.clearAllMocks()
    expect(externalImagePath('../assets/a.svg', ctx)).toBe(target)
    expect(await resolve('check')).toMatchObject({ ok: false, access: { kind: 'required' } })
    expect(choose).not.toHaveBeenCalled()
    expect(await resolve('request')).toMatchObject({ ok: false, access: { kind: 'required' } })
    expect(choose).toHaveBeenCalledWith({ source, target, directory: path.dirname(target) })
    for (const fn of [fs.realpath, fs.stat, fs.open, store.write]) expect(fn).not.toHaveBeenCalled()
  })
  it('仅本次返回图片快照；下一次请求不复用', async () => {
    choose.mockResolvedValue('once')
    expect(await resolve('request')).toMatchObject({ ok: true, src: expect.stringMatching(/^data:image\/svg\+xml;base64,/), access: { kind: 'once' } })
    expect(store.write).not.toHaveBeenCalled()
    expect(await resolve('check')).toMatchObject({ ok: false, access: { kind: 'required' } })
  })
  it.each(['file', 'directory'] as const)('持久 %s 跨重开命中，来源、宿主、使用方和前缀相似的其他目录不借权', async kind => {
    choose.mockResolvedValue(kind)
    expect(await resolve('request')).toMatchObject({ ok: true, access: { kind } })
    expect(records).toEqual([{ host: 'ssh-a', consumer: 'builtin.image', operation: 'read', source,
      kind, target: kind === 'directory' ? path.dirname(target) : target }])
    const sibling = path.join(root, 'assets', 'b.svg')
    await fs.copyFile(target, sibling)
    expect((await resolve('check')).ok).toBe(true)
    expect((await resolve('check', sibling)).ok).toBe(kind === 'directory')
    const blocked = { ok: false, access: { kind: 'required' } }
    expect(await resolve('check', path.join(root, 'assets2', 'c.svg'))).toMatchObject(blocked)
    expect(await resolve('check', target, path.join(root, 'notes', 'b.md'))).toMatchObject(blocked)
    expect(await resolve('check', target, source, 'ssh-b')).toMatchObject(blocked)
    records = records.map(entry => ({ ...entry, consumer: 'addon.private' }))
    expect(await resolve('check')).toMatchObject(blocked)
    expect(choose).toHaveBeenCalledTimes(1)
  })
  it('#795 来源扩展必须单独确认，不捎带目标目录；撤销和重开同样收回，跨机不互改', async () => {
    choose.mockResolvedValue('file')
    await resolve('request')
    await resolve('request', target, source, 'ssh-b')
    const p = permissions()
    const b = path.join(root, 'notes', 'b.md')
    const c = path.join(root, 'notes2', 'c.md')
    const other = path.join(root, 'assets', 'b.svg')
    await fs.writeFile(b, '')
    await fs.mkdir(path.dirname(c))
    await fs.writeFile(c, '')
    await fs.copyFile(target, other)
    const query = { consumer: 'builtin.image', operation: 'read', source: b, target } as const
    const [row] = p.list()
    expect(p.list()).toHaveLength(1)
    expect(row).toMatchObject({ scope: 'note', source, target, kind: 'file', consumer: 'builtin.image', operation: 'read' })
    expect(row!.options).toEqual(['directory', 'global'])
    expect(p.find(query)).toBeUndefined()
    const confirm = vi.fn(async () => false)
    expect(await p.expand(row!.id, 'workspace', confirm)).toBe(false)
    expect(confirm).not.toHaveBeenCalled()
    expect(await p.expand(row!.id, 'directory', confirm)).toBe(false)
    expect(p.find(query)).toBeUndefined()
    expect(await p.expand(row!.id, 'directory', async () => true)).toBe(true)
    expect((await resolve('check', target, b)).ok).toBe(true)
    expect((await resolve('check', target, c)).ok).toBe(false)
    expect((await resolve('check', other, b)).ok).toBe(false)
    expect(await p.expand(row!.id, 'global', async () => true)).toBe(true)
    expect((await resolve('check', target, c)).ok).toBe(true)
    expect(p.find({ ...query, consumer: 'addon.alpha' })).toBeUndefined()
    expect(p.find({ ...query, operation: 'execute' })).toBeUndefined()
    expect(await p.revoke(row!.id)).toBe(true)
    expect((await resolve('check')).ok).toBe(false)
    expect((await resolve('check', target, source, 'ssh-b')).ok).toBe(true)
  })
  it('#795 来源工作区固定到批准时所属根，换根不继承；执行与访问分组、使用方独立', async () => {
    let workspace = root
    const p = permissions('ssh-a', () => workspace)
    const query = { consumer: 'addon.alpha', operation: 'execute', source, target } as const
    await p.grant(query, 'program')
    const [row] = p.list()
    expect(row?.options).toEqual(['directory', 'workspace'])
    expect(await p.expand(row!.id, 'global', async () => true)).toBe(false)
    expect(await p.expand(row!.id, 'workspace', async () => true)).toBe(true)
    const sibling = { ...query, source: path.join(root, 'other', 'c.md') }
    expect(p.find(sibling)).toBeDefined()
    expect(p.find({ ...sibling, consumer: 'addon.beta' })).toBeUndefined()
    expect(p.find({ ...sibling, operation: 'read' })).toBeUndefined()
    expect(p.find({ ...sibling, source: root + '-copy/b.md' })).toBeUndefined()
    workspace = path.dirname(root)
    expect(p.find(sibling)).toBeUndefined()
    expect(permissions('ssh-a', () => workspace).find(sibling)).toBeUndefined()
  })
  it('旧版分条授权一组一次扩大和撤销；禁止跨使用方拼组、使用过期编号或扩大未显示的目标', async () => {
    const p = permissions()
    const query = { consumer: 'addon.alpha', operation: 'execute', source, target } as const
    const a = (await p.grant(query, 'program'))!
    const b = (await p.grant({ ...query, target: target + '-2' }, 'program'))!
    const c = (await p.grant({ ...query, consumer: 'addon.beta' }, 'program'))!
    const confirm = vi.fn(async () => true)
    expect(await p.expand([a, c], 'directory', confirm)).toBe(false)
    expect(await p.revoke([a, c])).toBe(false)
    expect(confirm).not.toHaveBeenCalled()
    expect(await p.expand([a, b], 'directory', confirm)).toBe(true)
    expect(confirm).toHaveBeenCalledTimes(1)
    expect(confirm).toHaveBeenCalledWith(expect.objectContaining({ scope: 'directory' }), [target, target + '-2'])
    expect(p.list().map(r => r.scope)).toEqual(['directory', 'directory', 'note'])
    const revoking = p.revoke([a, b])
    expect(p.list().map(r => r.id)).toEqual([c])
    expect(await revoking).toBe(true)
    expect(await p.revoke([a, c])).toBe(false)
    expect(p.list().map(r => r.id)).toEqual([c])
  })
  it('整组写盘失败不会留下部分授权，撤销失败恢复全组', async () => {
    const p = permissions()
    const queries = [target, target + '-2'].map(target => ({ consumer: 'addon.alpha', operation: 'execute' as const, source, target }))
    const grant = () => p.grantAll(queries, 'program', () => true, 'note')
    store.write.mockRejectedValueOnce(new Error('storage error'))
    await expect(grant()).rejects.toThrow('storage error')
    expect(p.list()).toHaveLength(0)
    const ids = (await grant())!
    expect(ids).toHaveLength(2)
    store.write.mockRejectedValueOnce(new Error('storage error'))
    await expect(p.revoke(ids)).rejects.toThrow('storage error')
    expect(queries.map(q => p.find(q))).toEqual(ids)
    expect(await p.revoke(ids)).toBe(true)
    expect(p.list()).toHaveLength(0)
  })
  it('#795 撤销立即阻断磁盘读取，迟到的扩大确认和旧代次快照都不能恢复授权', async () => {
    choose.mockResolvedValue('file')
    await resolve('request')
    const p = permissions()
    const id = p.list()[0]!.id
    const listener = vi.fn()
    p.onChange(listener)
    let complete!: (result: boolean) => void
    const stale = p.expand(id, 'directory', () => new Promise(resolve => { complete = resolve }))
    const inFlight = new ImageAccessService(p, choose).resolve({ source, target, action: 'check', current: () => true })
    await p.revoke(id)
    complete(true)
    expect(await stale).toBe(false)
    expect(await inFlight).toMatchObject({ ok: false })
    expect(listener).toHaveBeenCalledWith(expect.objectContaining({ id, revoked: true, consumer: 'builtin.image' }))
    expect(records).toHaveLength(0)
  })
  it('#795 另一面板撤销后，先前尚未返回的图片确认不能再写回授权', async () => {
    let accept!: (result: ImageGrantChoice) => void
    choose.mockImplementationOnce(() => new Promise(resolve => { accept = resolve }))
    const p = permissions()
    const images = new ImageAccessService(p, choose)
    const request = { source, target, action: 'request', current: () => true } as const
    const late = images.resolve(request)
    choose.mockResolvedValueOnce('directory')
    expect((await images.resolve(request)).ok).toBe(true)
    await p.revoke(p.list()[0]!.id)
    accept('file')
    expect((await late).ok).toBe(false)
    expect(records).toEqual([])
  })
  it('#795 撤销写盘中立即拒绝访问，保存失败恢复原权限并允许重试', async () => {
    const p = permissions()
    const request = { consumer: 'builtin.image', operation: 'read', source, target } as const
    const id = await p.grant(request, 'file')
    expect(id).toBeDefined()
    store.write.mockRejectedValueOnce(new Error('disk error'))
    const revoke = p.revoke(id!)
    expect(p.find(request)).toBeUndefined()
    await expect(revoke).rejects.toThrow('disk error')
    expect(p.find(request)).toBe(id)
    expect(await p.revoke(id!)).toBe(true)
    expect(p.find(request)).toBeUndefined()
  })
  it('#795 同宿主另一窗口撤销后不再命中，旧窗口写其他记录不能复活已撤销项', async () => {
    const a = permissions()
    const request = { consumer: 'builtin.image', operation: 'read', source, target } as const
    const id = await a.grant(request, 'file')
    const listener = vi.fn()
    a.onChange(listener)
    const b = permissions()
    await b.revoke(b.list()[0]!.id)
    expect(a.find(request)).toBeUndefined()
    expect(listener).toHaveBeenCalledWith(expect.objectContaining({ id, revoked: true }))
    await a.grant({ ...request, consumer: 'addon.alpha' }, 'file')
    expect(permissions().find(request)).toBeUndefined()
    expect(b.list().map(row => row.consumer)).toEqual(['addon.alpha'])
  })
  it('#802 连续批准两项程序，晚到的首笔回显不是撤权；另一窗口实际撤销同样的内容仍须生效', async () => {
    const first = { consumer: 'addon:demo', operation: 'execute', source, target, program: 'draw' } as const
    const second = { ...first, target: path.join(root, 'convert'), program: 'convert' }
    let saved: unknown = []
    const state = {
      get: () => saved,
      update: async (_key: string, value: unknown) => { saved = structuredClone(value) },
    }
    const open = () => new PermissionService('local', permissionStore(state), () => undefined)
    const a = open()
    await a.grant(first, 'program')
    const earlier = structuredClone(saved)
    const id = await a.grant(second, 'program')
    expect(id).toBeDefined()
    const latest = structuredClone(saved)
    const listener = vi.fn()
    a.onChange(listener)
    saved = earlier
    expect(a.find(second)).toBe(id)
    expect(listener).not.toHaveBeenCalled()
    saved = latest
    const b = open()
    await b.revoke(b.find(second)!)
    expect(a.find(second)).toBeUndefined()
    expect(listener).toHaveBeenCalledWith(expect.objectContaining({ id, revoked: true }))
    saved = structuredClone(latest)
    expect(a.find(second)).toBeUndefined()
    expect(a.find(first)).toBeDefined()
  })
  it('#795 另一窗口在本次保存回执之前撤权，期间查询和自身旧回显都不能吞掉撤权', async () => {
    const request = { consumer: 'builtin.image', operation: 'read', source, target } as const
    const second = { ...request, consumer: 'addon:demo' }
    let value: unknown = []
    let hold = false
    let resume!: () => void
    const update = async (_: string, v: unknown) => {
      value = structuredClone(v)
      if (hold) await new Promise<void>(resolve => { resume = resolve })
    }
    const open = () => new PermissionService('local', permissionStore({ get: () => value, update }), () => undefined)
    const a = open()
    const id = await a.grant(request, 'file')
    const b = open()
    const notifications = vi.fn()
    a.onChange(notifications)
    hold = true
    const writing = a.grant(second, 'file')
    await vi.waitFor(() => expect(resume).toBeTypeOf('function'))
    const echoed = structuredClone(value)
    hold = false
    expect(await b.revoke(b.find(request)!)).toBe(true)
    a.refresh()
    resume()
    await writing
    expect(notifications).toHaveBeenCalledWith(expect.objectContaining({ id, revoked: true }))
    expect(a.find(request)).toBeUndefined()
    value = echoed
    expect(a.find(request)).toBeUndefined()
    expect(a.find(second)).toBeDefined()
  })
  it('#827 回收写入失败时当前窗口和重开后的实例都不能激活失效授权，后续成功写入清除残留', async () => {
    const service = permissions()
    const request = { consumer: 'addon:demo', operation: 'execute', source, target, program: 'draw' } as const
    const changed = vi.fn()
    service.onChange(changed)
    let current = true
    store.write.mockImplementationOnce(async snapshot => {
      records = structuredClone(snapshot)
      current = false
    }).mockRejectedValueOnce(new Error('cleanup failed'))
    await expect(service.grant(request, 'program', () => current)).rejects.toThrow('cleanup failed')
    expect(service.list()).toEqual([])
    expect(changed).not.toHaveBeenCalled()
    const reopened = permissions()
    expect(reopened.list()).toEqual([])
    expect(reopened.find(request)).toBeUndefined()
    expect(reopened.compilationRoot(request)).toBeUndefined()
    await service.grant({ ...request, program: 'other' }, 'program')
    expect(permissions().find(request)).toBeUndefined()
    expect(records).toHaveLength(1)
  })
  it('#827 预存后提交失败：重开保留旧许可而不接受暂存项，重新申请可以正常提交整批', async () => {
    const read = { consumer: 'builtin.image', operation: 'read', source, target } as const
    const prior = { consumer: 'addon:demo', operation: 'execute', source, target, program: 'prior' } as const
    const requests = ['a', 'b'].map(program => ({ ...prior, program, target: target + program }))
    const service = permissions()
    await service.grant(read, 'file')
    await service.grant(prior, 'program')
    const notify = vi.fn()
    service.onChange(notify)
    store.write.mockImplementationOnce(async snapshot => {
      records = structuredClone(snapshot)
      expect(permissions().list()).toHaveLength(2)
    }).mockRejectedValueOnce(new Error('commit failed'))
    await expect(service.grantAll(requests, 'program', () => true, 'directory')).rejects.toThrow('commit failed')
    expect(notify).not.toHaveBeenCalled()
    const b = permissions()
    expect(b.find(read)).toBeDefined()
    expect(b.find(prior)).toBeDefined()
    for (const request of requests) {
      expect(b.find(request)).toBeUndefined()
      expect(b.compilationRoot(request)).toBeUndefined()
    }
    expect(await b.grantAll(requests, 'program', () => true, 'directory')).toHaveLength(2)
    const reopened = permissions()
    expect(reopened.list()).toHaveLength(4)
    for (const request of requests) expect(reopened.compilationRoot(request)).toBe(path.dirname(source))
  })
  it.each(['store', 'memento'])('#827 %s 最终写入先改可读值再拒绝：重开只认旧许可，不发布失败批次', async backend => {
    const read = { consumer: 'builtin.image', operation: 'read', source, target } as const
    const prior = { consumer: 'addon:demo', operation: 'execute', source, target, program: 'prior' } as const
    const requests = ['a', 'b'].map(program => ({ ...prior, program, target: target + program }))
    let value: unknown = []
    let writes = 0
    let rejectAt = 0
    const save = async (next: unknown) => {
      value = structuredClone(next)
      if (++writes === rejectAt) throw new Error('commit rejected after echo')
    }
    const open = () => new PermissionService('local', backend === 'store'
      ? { read: () => value as PermissionGrant[], write: save }
      : permissionStore({ get: () => value, update: (_key, next) => save(next) }), () => undefined)
    const a = open()
    await a.grant(read, 'file')
    await a.grant(prior, 'program')
    const changed = vi.fn()
    a.onChange(changed)
    rejectAt = writes + 2
    await expect(a.grantAll(requests, 'program', () => true, 'directory')).rejects.toThrow('commit rejected after echo')
    for (const p of [a, open()]) {
      expect(p.list()).toHaveLength(2)
      expect(p.find(prior)).toBeDefined()
      expect(p.find(read)).toBeDefined()
      for (const request of requests) {
        expect(p.find(request)).toBeUndefined()
        expect(p.compilationRoot(request)).toBeUndefined()
      }
    }
    const raw = backend === 'store' ? value : (value as { records: PermissionGrant[] }).records
    expect(raw).toHaveLength(2)
    expect(changed).not.toHaveBeenCalled()
    await a.grantAll(requests, 'program', () => true, 'directory')
    expect(open().list()).toHaveLength(4)
  })
  it('#827 最终回执未到时其他读取方不能提前使用，回执成功后可直接复核', async () => {
    const request = { consumer: 'addon:demo', operation: 'execute', source, target, program: 'draw' } as const
    let observer!: PermissionService
    let visible!: number
    store.write.mockImplementationOnce(async snapshot => { records = structuredClone(snapshot) })
      .mockImplementationOnce(async snapshot => {
        records = structuredClone(snapshot)
        observer = permissions()
        visible = observer.list().length
      })
    await permissions().grant(request, 'program')
    expect(visible).toBe(0)
    expect(observer.find(request)).toBeDefined()
  })
  it('#827 回收后迟到的失败快照不能让同一宿主的其他实例激活该批次', async () => {
    const request = { consumer: 'addon:demo', operation: 'execute', source, target, program: 'draw' } as const
    let echo!: PermissionGrant[]
    store.write.mockImplementationOnce(async snapshot => { records = structuredClone(snapshot) })
      .mockImplementationOnce(async snapshot => {
        records = echo = structuredClone(snapshot)
        throw new Error('commit failed')
      })
    await expect(permissions().grant(request, 'program')).rejects.toThrow('commit failed')
    expect(records).toHaveLength(0)
    records = echo
    expect(permissions().find(request)).toBeUndefined()
  })
  it('#827 最终回显后拒绝且回收也拒绝时，提醒用户并在同一宿主中继续拒绝该批次', async () => {
    const request = { consumer: 'addon:demo', operation: 'execute', source, target, program: 'draw' } as const
    store.write.mockImplementationOnce(async snapshot => { records = structuredClone(snapshot) })
      .mockImplementationOnce(async snapshot => {
        records = structuredClone(snapshot)
        throw new Error('commit failed')
      }).mockRejectedValueOnce(new Error('cleanup failed'))
    const warn = vi.fn()
    const a = new PermissionService('ssh-a', store, () => undefined, warn)
    await expect(a.grant(request, 'program')).rejects.toThrow('commit failed')
    expect(warn).toHaveBeenCalledTimes(1)
    expect(a.find(request)).toBeUndefined()
    const b = permissions()
    expect(b.find(request)).toBeUndefined()
    await b.grant(request, 'program')
    expect(permissions().find(request)).toBeDefined()
    expect(records).toHaveLength(1)
  })
  it('#827 最终回执失败时只清除失败批次，不覆盖其他窗口的撤销或同目标独立授权', async () => {
    const read = { consumer: 'builtin.image', operation: 'read', source, target } as const
    const draw = { consumer: 'addon:demo', operation: 'execute', source, target, program: 'draw' } as const
    const convert = { ...draw, program: 'convert', target: target + '-2' }
    const a = permissions()
    await a.grant(read, 'file')
    store.write.mockImplementationOnce(async snapshot => { records = structuredClone(snapshot) })
      .mockImplementationOnce(async snapshot => {
        records = structuredClone(snapshot)
        const b = permissions()
        await b.revoke(b.find(read)!)
        await b.grant(draw, 'program')
        await permissions('other').grant(read, 'file')
        throw new Error('late rejection')
      })
    await expect(a.grantAll([draw, convert], 'program', () => true, 'note')).rejects.toThrow('late rejection')
    for (const p of [a, permissions()]) {
      expect(p.find(read)).toBeUndefined()
      expect(p.find(draw)).toBeDefined()
      expect(p.find(convert)).toBeUndefined()
    }
    expect(permissions('other').find(read)).toBeDefined()
  })
  it('#827 迟到的授权回执只回收本批新增项，不复活并发撤销或误删同目标重新授权', async () => {
    let value: unknown = []
    let release!: () => void
    const wait = new Promise<void>(resolve => { release = resolve })
    let hold = false
    const update = async (_key: string, snapshot: unknown) => {
      value = structuredClone(snapshot)
      if (hold) await wait
    }
    const open = (host = 'local') => new PermissionService(host, permissionStore({ get: () => value, update }), () => undefined)
    const a = open()
    const read = { consumer: 'builtin.image', operation: 'read', source, target } as const
    const draw = { consumer: 'addon:demo', operation: 'execute', source, target, program: 'draw' } as const
    const convert = { ...draw, program: 'convert', target: target + '-2' }
    const prior = { ...draw, program: 'prior', target: target + '-prior' }
    await a.grant(read, 'file')
    await a.grant(prior, 'program')
    const before = value
    let current = true
    hold = true
    const pending = a.grantAll([prior, draw, convert], 'program', () => current, 'note')
    await vi.waitFor(() => expect(value).not.toBe(before))
    const lateEcho = structuredClone(value)
    hold = false
    current = false
    const b = open()
    expect(b.find(draw)).toBeUndefined()
    expect(b.find(convert)).toBeUndefined()
    await b.revoke(b.find(read)!)
    await b.grant(draw, 'program')
    await open('other').grant(read, 'file')
    release()
    expect(await pending).toBeUndefined()
    for (const p of [a, open()]) {
      expect(p.find(draw)).toBeDefined()
      expect(p.find(prior)).toBeDefined()
      expect(p.find(convert)).toBeUndefined()
      expect(p.find(read)).toBeUndefined()
    }
    expect(open('other').find(read)).toBeDefined()
    value = lateEcho
    expect(a.find(convert)).toBeUndefined()
    expect(a.find(read)).toBeUndefined()
  })
  it('#795 旧版图片许可可读，撤销后旧存储回显不应恢复授权', async () => {
    const request = { consumer: 'builtin.image', operation: 'read', source, target } as const
    const legacy = [{ ...request, host: 'local', kind: 'file' }]
    let value: unknown = legacy
    const state = { get: () => value, update: async (_: string, v: unknown) => { value = v } }
    const p = new PermissionService('local', permissionStore(state), () => undefined)
    const id = p.find(request)
    expect(id).toBeDefined()
    await p.revoke(id!)
    const empty = structuredClone(value)
    value = structuredClone(legacy)
    expect(p.find(request)).toBeUndefined()
    value = empty
    expect(new PermissionService('local', permissionStore(state), () => undefined).list()).toEqual([])
  })
  it('#795 已进入内存但未保存成功的许可不能借回显生效', async () => {
    const request = { consumer: 'builtin.image', operation: 'read', source, target } as const
    let value: unknown
    let fail = true
    const state = { get: () => value, update: async (_: string, v: unknown) => {
      value = structuredClone(v)
      if (fail) throw new Error('storage error')
    } }
    const p = new PermissionService('local', permissionStore(state), () => undefined)
    await expect(p.grant(request, 'file')).rejects.toThrow('storage error')
    expect(p.find(request)).toBeUndefined()
    fail = false
    expect(await p.grant(request, 'file')).toBeDefined()
    expect(p.find(request)).toBeDefined()
  })
  it('确认期间来源失效则停止；过期请求不再弹窗', async () => {
    let current = true
    choose.mockImplementation(async () => { current = false; return 'directory' })
    const request = () => resolve('request', target, source, 'ssh-a', () => current)
    expect((await request()).ok).toBe(false)
    expect((await request()).ok).toBe(false)
    expect(choose).toHaveBeenCalledTimes(1)
    expect(fs.open).not.toHaveBeenCalled()
    expect(records).toEqual([])
  })
  it('目录批准后不跟随指向外部的子目录链接，也不读伪装图片和超限文件', async () => {
    choose.mockResolvedValue('directory')
    await resolve('request')
    const other = path.join(root, 'assets2')
    await fs.copyFile(target, path.join(other, 'a.svg'))
    await fs.symlink(other, path.join(root, 'assets', 'link'), 'junction')
    expect((await resolve('check', path.join(root, 'assets', 'link', 'a.svg'))).ok).toBe(false)
    await fs.writeFile(target, 'SECRET, not an image')
    expect((await resolve('check')).ok).toBe(false)
    await fs.truncate(target, 12_000_001)
    expect(await resolve('check')).toMatchObject({ ok: false, access: { kind: 'large' } })
    await fs.unlink(target)
    expect(await resolve('check')).toMatchObject({ ok: false, reason: 'not-found' })
  })
  it('打开文件期间来源失效，不回传迟到的图片，不写入持久授权', async () => {
    choose.mockResolvedValue('file')
    const current = () => vi.mocked(fs.open).mock.calls.length === 0
    const result = await resolve('request', target, source, 'ssh-a', current)
    expect(fs.open).toHaveBeenCalledTimes(1)
    expect(result).toEqual({ ok: false, reason: 'blocked' })
    expect(records).toEqual([])
  })
})
