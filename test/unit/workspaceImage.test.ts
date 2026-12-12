import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as vscode from 'vscode'
import { mkdtemp, mkdir, rm, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { ImageVersionTable } from '../../src/host/imageVersioning'
import { classifyImageTarget, type LinkContext } from '../../src/host/linkTarget'
import { imageTargetForRead, resolveWorkspaceImage } from '../../src/host/workspaceImage'

const stat = vi.hoisted(() => vi.fn())
vi.mock('vscode', () => ({
  Uri: { file: (fsPath: string) => ({ fsPath, toString: () => 'view:' + fsPath }) },
  FileType: { File: 1, Directory: 2 },
  workspace: { fs: { stat } },
}))

const single: LinkContext = { docDir: '/lab/notes', rootDir: '/lab/notes', isWindowsHost: false }
const remote: LinkContext = { ...single, rootDir: '/lab' }
const windows: LinkContext = { docDir: 'D:\\work\\lab\\notes', rootDir: 'D:\\work\\lab', isWindowsHost: true }
const webview = { asWebviewUri: vi.fn((uri: vscode.Uri) => uri) }

beforeEach(() => {
  vi.clearAllMocks()
  stat.mockResolvedValue({ type: vscode.FileType.File, mtime: 7, size: 20 })
})

describe('图片分类与宿主读取（#793）', () => {
  it('#794 根内路径经链接出界不能探测、映射或登记，根内链接和显式绝对路径仍可读', async () => {
    const root = await mkdtemp(join(tmpdir(), 'vsidian-image-'))
    const dir = join(root, 'notes')
    const local = join(dir, 'data')
    const outside = join(root, 'other')
    const ctx = { docDir: dir, rootDir: dir, isWindowsHost: process.platform === 'win32' }
    try {
      for (const parent of [local, outside]) {
        await mkdir(parent, { recursive: true })
        await writeFile(join(parent, 'a.png'), 'fixture')
      }
      await symlink(outside, join(dir, 'jump'), 'junction')
      await symlink(local, join(dir, 'inside'), 'junction')
      await symlink(outside, join(local, 'next'), 'junction')
      const versions = new ImageVersionTable(ctx.isWindowsHost)
      const alias = vi.fn()
      const load = async (src: string) => resolveWorkspaceImage(await imageTargetForRead(src, ctx), webview, versions, 0, alias)
      for (const src of ['./jump/a.png', './jump/missing.png', './inside/next/a.png']) {
        expect(await load(src)).toMatchObject({ ok: false, reason: 'outside-workspace' })
      }
      expect(stat).not.toHaveBeenCalled()
      expect(webview.asWebviewUri).not.toHaveBeenCalled()
      expect(alias).not.toHaveBeenCalled()
      expect(versions.snapshot()).toEqual({})
      expect(await load('./inside/a.png')).toMatchObject({ ok: true })
      expect(await load(join(dir, 'jump', 'a.png'))).toMatchObject({ ok: true })
    } finally { await rm(root, { recursive: true, force: true }) }
  })
  it.each([
    [single, '../assets/a.png', 'outside-workspace', '../assets/a.png'],
    [remote, '../../outside.png', 'outside-workspace', '../../outside.png'],
    [windows, '../../other-root/a.png', 'outside-workspace', '../../other-root/a.png'],
    [windows, '%2e%2e/%2e%2e/a.png', 'outside-workspace', '%2e%2e/%2e%2e/a.png'],
    [windows, 'a.png:stream', 'outside-workspace', 'a.png:stream'],
    [remote, 'D:/assets/a.png', 'blocked', undefined],
    [single, 'file:///tmp/a.png', 'blocked', 'file'],
    [single, '#fragment', 'blocked', undefined],
  ] as const)('拦截 %o 中的 %s：不探测目标，也不生成地址或登记版本', async (ctx, src, reason, detail) => {
    const versions = new ImageVersionTable(ctx.isWindowsHost)
    const alias = vi.fn()
    const result = await resolveWorkspaceImage(classifyImageTarget(src, ctx), webview, versions, 0, alias)
    expect(result).toEqual({ ok: false, reason, detail })
    expect(stat).not.toHaveBeenCalled()
    expect(alias).not.toHaveBeenCalled()
    expect(webview.asWebviewUri).not.toHaveBeenCalled()
    expect(versions.snapshot()).toEqual({})
  })

  it.each([
    [single, './a.png', 'workspace', '/lab/notes/a.png'],
    [remote, '../assets/a.png', 'workspace', '/lab/assets/a.png'],
    [remote, './a.png', 'workspace', '/lab/notes/a.png'],
    [remote, '/srv/图%20片.png', 'absolute', '/srv/图 片.png'],
    [windows, '..\\assets\\a.png', 'workspace', 'D:\\work\\lab\\assets\\a.png'],
    [windows, 'E:/assets/a.png', 'absolute', 'E:\\assets\\a.png'],
  ] as const)('按来源目录起算，保留根内上行和显式绝对路径：%o %s', async (ctx, src, kind, fsPath) => {
    const versions = new ImageVersionTable(ctx.isWindowsHost)
    const target = classifyImageTarget(src, ctx)
    expect(target).toEqual({ kind, fsPath })
    expect(stat).not.toHaveBeenCalled()
    const alias = vi.fn(() => undefined)
    const result = await resolveWorkspaceImage(target, webview, versions, 0, alias)
    expect(stat).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ fsPath }))
    expect(alias).toHaveBeenCalledTimes(kind === 'workspace' ? 1 : 0)
    expect(result).toEqual({ ok: true, fsPath, src: 'view:' + fsPath + '?v=1' })
    expect(versions.lastKnownOf(fsPath)).toEqual({ mtimeMs: 7, size: 20 })
  })

  it('预览别名只用于装载；磁盘变化和手动刷新各自推进 URI 代次', async () => {
    const versions = new ImageVersionTable(false)
    const target = classifyImageTarget('./a.png', remote)
    const alias = () => vscode.Uri.file('/alias/a.png')
    const load = (generation: number) => resolveWorkspaceImage(target, webview, versions, generation, alias)
    const fsPath = '/lab/notes/a.png'
    expect(await load(0)).toEqual({ ok: true, fsPath, src: 'view:/alias/a.png?v=1' })
    expect(await load(1)).toEqual({ ok: true, fsPath, src: 'view:/alias/a.png?v=2' })
    stat.mockResolvedValueOnce({ type: vscode.FileType.File, mtime: 8, size: 20 })
    expect(await load(1)).toEqual({ ok: true, fsPath, src: 'view:/alias/a.png?v=3' })
    expect(versions.lastKnownOf(fsPath)).toEqual({ mtimeMs: 8, size: 20 })
    expect(versions.has('/alias/a.png')).toBe(false)
  })

  it.each([
    ['FileNotFound', 'not-found'],
    ['ENOENT', 'not-found'],
    ['Directory', 'not-found'],
    ['NoPermissions', 'inaccessible'],
    ['Unavailable', 'inaccessible'],
  ])('%s 保留反查路径；仅明确缺失清除上次观测', async (code, reason) => {
    const versions = new ImageVersionTable(false)
    const fsPath = '/lab/notes/a.png'
    const target = classifyImageTarget('./a.png', remote)
    versions.recordObservation(fsPath, { mtimeMs: 7, size: 20 })
    if (code === 'Directory') stat.mockResolvedValueOnce({ type: vscode.FileType.Directory })
    else stat.mockRejectedValueOnce({ code })
    const result = await resolveWorkspaceImage(target, webview, versions, 0)
    expect(result).toEqual({ ok: false, fsPath, reason, detail: fsPath })
    expect(webview.asWebviewUri).not.toHaveBeenCalled()
    // 删除后即便还原同一份文件也要击穿缓存，断连恢复则可以沿用旧地址。
    const recovered = await resolveWorkspaceImage(target, webview, versions, 0)
    const stamp = reason === 'not-found' ? '?v=3' : '?v=1'
    expect(recovered).toEqual({ ok: true, fsPath, src: 'view:/lab/notes/a.png' + stamp })
  })
})
