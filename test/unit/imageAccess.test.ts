import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as fs from 'node:fs/promises'
import * as path from 'node:path'
import { tmpdir } from 'node:os'
import { classifyImageTarget, classifyLinkTarget, type LinkContext } from '../../src/host/linkTarget'
import {
  ImageAccessService, externalImagePath, sourceImageTargets,
  type ImageGrant, type ImageGrantChoice,
} from '../../src/host/imageAccess'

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
  let records: ImageGrant[]
  let ctx: LinkContext
  const choose = vi.fn<() => Promise<ImageGrantChoice | undefined>>()
  const store = {
    read: () => records,
    write: vi.fn(async (items: ImageGrant[]) => { records = items }),
  }
  const service = (host = 'ssh-a') => new ImageAccessService(host, store, choose)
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
    records = records.map(entry => ({ ...entry, consumer: 'addon.private' } as unknown as ImageGrant))
    expect(await resolve('check')).toMatchObject(blocked)
    expect(choose).toHaveBeenCalledTimes(1)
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
