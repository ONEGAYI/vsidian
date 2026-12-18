// 宿主链接前置图标本地 stat 判定：普通链接/双链共用的候选规划、根内边界、
// 文件优先于目录（与跳转实际命中一致）、目录回退、外链/越界/页内锚点零 stat。
import { describe, expect, it } from 'vitest'
import { resolveLinkIconTarget, type LinkContext } from '../../src/host/linkTarget'

const winCtx: LinkContext = {
  docDir: 'D:\\notes\\sub',
  rootDir: 'D:\\notes',
  isWindowsHost: true,
}
const posixCtx: LinkContext = {
  docDir: '/home/user/vault/sub',
  rootDir: '/home/user/vault',
  isWindowsHost: false,
}

function statMap(
  entries: Record<string, { targetKind: 'file' | 'dir' }>,
): { stat: (fsPath: string) => Promise<'file' | 'dir' | null>; calls: string[] } {
  const calls: string[] = []
  const normalized = new Map(Object.entries(entries).map(([key, value]) => [key.toLowerCase(), value.targetKind]))
  return {
    calls,
    stat: async (fsPath: string) => {
      calls.push(fsPath)
      return normalized.get(fsPath.toLowerCase()) ?? null
    },
  }
}

describe('resolveLinkIconTarget 本地 stat', () => {
  it('无后缀普通链接命中真实目录 → dir（目录名用于文件夹图标匹配）', async () => {
    const m = statMap({ 'D:\\notes\\sub\\第二关': { targetKind: 'dir' } })
    expect(await resolveLinkIconTarget('第二关', winCtx, m.stat)).toEqual({
      targetKind: 'dir', name: '第二关',
    })
    expect(m.calls).toEqual(['D:\\notes\\sub\\第二关', 'D:\\notes\\sub\\第二关.md'])
  })

  it('无后缀链接只有 note.md 存在 → 按真实文件名 file 命中', async () => {
    const m = statMap({ 'D:\\notes\\sub\\note.md': { targetKind: 'file' } })
    expect(await resolveLinkIconTarget('./note', winCtx, m.stat)).toEqual({
      targetKind: 'file', name: 'note.md',
    })
  })

  it('同名目录与 .md 文件并存时文件优先（与跳转实际打开目标同口径）', async () => {
    const m = statMap({
      'D:\\notes\\sub\\项目': { targetKind: 'dir' },
      'D:\\notes\\sub\\项目.md': { targetKind: 'file' },
    })
    expect(await resolveLinkIconTarget('项目', winCtx, m.stat)).toEqual({
      targetKind: 'file', name: '项目.md',
    })
  })

  it('双链目标（含 #标题 / 别名）按双链语义解析并 stat 目录或文件', async () => {
    const dir = statMap({ 'D:\\notes\\sub\\第二关': { targetKind: 'dir' } })
    expect(await resolveLinkIconTarget('第二关#标题', winCtx, dir.stat, { wikilink: true })).toEqual({
      targetKind: 'dir', name: '第二关',
    })
    const file = statMap({ 'D:\\notes\\sub\\第二关.md': { targetKind: 'file' } })
    expect(await resolveLinkIconTarget('第二关|别名', winCtx, file.stat, { wikilink: true })).toEqual({
      targetKind: 'file', name: '第二关.md',
    })
  })

  it('POSIX 宿主路径按 POSIX 语义解析，显式绝对路径可跨根读取', async () => {
    const m = statMap({ '/home/user/vault/sub/资料': { targetKind: 'dir' } })
    expect(await resolveLinkIconTarget('./资料', posixCtx, m.stat)).toEqual({
      targetKind: 'dir', name: '资料',
    })
    const abs = statMap({ '/tmp/资料/a.ts': { targetKind: 'file' } })
    expect(await resolveLinkIconTarget('/tmp/资料/a.ts', posixCtx, abs.stat)).toEqual({
      targetKind: 'file', name: 'a.ts',
    })
  })

  it('不存在的目标返回 null', async () => {
    const m = statMap({})
    expect(await resolveLinkIconTarget('不存在', winCtx, m.stat)).toBeNull()
  })

  it.each([
    ['页内锚点', '#标题'],
    ['外链', 'https://example.com/a'],
    ['危险协议', 'javascript:alert(1)'],
    ['越界目录', '../../outside'],
  ])('%s 不触发 stat 并返回 null', async (_label, href) => {
    const m = statMap({})
    expect(await resolveLinkIconTarget(href, winCtx, m.stat)).toBeNull()
    expect(m.calls).toEqual([])
  })

  it('双链本文件锚点（path 为空）不触发 stat', async () => {
    const m = statMap({})
    expect(await resolveLinkIconTarget('#标题', winCtx, m.stat, { wikilink: true })).toBeNull()
    expect(m.calls).toEqual([])
  })
})
