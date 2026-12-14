import { it, expect } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readCommits, readCommitPreview, readDetails, readIndexVersions } from '../../src/host/gitHistory'
import { graphLanes, isScmSnapshot } from '../../src/shared/sourceControl'

it('真实分叉与合并：左右方向、跨页连线、根提交和包含空格的重命名', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'vsidian-graph-'))
  try {
    const git = (...args: string[]) => execFileSync('git', ['-c','user.name=Test','-c','user.email=test@example.invalid',
      '-c','commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' }).trim()
    git('init', '-b', 'main')
    await writeFile(join(cwd, '笔记 A.md'), 'one')
    git('add', '.')
    git('commit','-m','root')
    const root = git('rev-parse','HEAD')
    git('checkout','-qb','feature')
    git('mv','笔记 A.md','笔记 B.md')
    const index = await readIndexVersions('git', cwd)
    expect(index.get(join(cwd,'笔记 B.md'))).toContain(git('rev-parse',':笔记 B.md'))
    expect(index.get(join(cwd,'笔记 A.md'))).toBe('deleted')
    git('commit','-m','rename [笔记][issue]', '-m', '[issue]: https://example.org/1')
    const feature = git('rev-parse','HEAD')
    git('checkout','-q','main')
    git('commit','--allow-empty','-m','changes [登录][issue]', '-m',
      '不能把整段正文发往摘要\n\n```md\n[issue]: https://example.org/code\n```\n\n' +
      '> [issue]:\n> https://example.org/42 "登录问题"\n\n[ISSUE]: https://example.org/archive "归档"')
    const main = git('rev-parse','HEAD')
    const options = { cwd, binary: 'git', head: main, upstream: feature, signal: new AbortController().signal }
    const first = await readCommits(options, 2)
    expect(first.more).toBe(true)
    expect(first.commits.find(c => c.hash === main)?.direction).toBe('out')
    expect(first.commits.find(c => c.hash === feature)?.direction).toBe('in')
    expect(first.commits.find(c => c.hash === main)?.referenceDefinitions).toEqual({
      ISSUE: { href: 'https://example.org/42', title: '登录问题' },
    })
    expect(first.commits.find(c => c.hash === feature)?.referenceDefinitions).toEqual({
      ISSUE: { href: 'https://example.org/1', title: '' },
    })
    git('merge','--no-ff','-m','merge','feature')
    const merge = git('rev-parse','HEAD')
    const page = await readCommits({ ...options, head: merge }, 10)
    expect(page.commits.map(c => c.hash)).toHaveLength(4)
    expect(page.commits[0].parents).toEqual([main, feature])
    const lanes = graphLanes(page.commits)
    expect(lanes[0].edges).toHaveLength(2)
    expect(lanes.slice(0,2)).toEqual(graphLanes(page.commits.slice(0,2)))
    expect((await readDetails(options, merge, main)).files[0]).toMatchObject({ path: '笔记 B.md', oldPath: '笔记 A.md', status: 'R' })
    expect((await readDetails(options, root)).files[0]).toMatchObject({ status: 'A', path: '笔记 A.md' })
    expect(await readCommitPreview(options, merge, main)).toMatchObject({
      author: 'Test', message: 'merge', stats: { files: 1, insertions: 0, deletions: 0 },
    })
    expect((await readCommitPreview(options, root)).stats).toEqual({ files: 1, insertions: 1, deletions: 0 })
    expect((await readCommitPreview(options, main, root)).stats).toEqual({ files: 0, insertions: 0, deletions: 0 })
    await writeFile(join(cwd, '笔记 B.md'), 'two\nthree\n')
    await writeFile(join(cwd, '二进制'), Buffer.from([0, 1, 2]))
    git('add', '.')
    git('commit', '-m', 'edit')
    expect((await readCommitPreview(options, git('rev-parse','HEAD'), merge)).stats)
      .toEqual({ files: 2, insertions: 2, deletions: 1 })
    await expect(readDetails(options, '--all')).rejects.toThrow()
  } finally { await rm(cwd, { recursive: true, force: true }) }
})

it('提交图快照只接受带地址与标题的引用定义表', () => {
  const valid = (referenceDefinitions: unknown) => isScmSnapshot({
    active: true, status: 'ready', repos: [], folded: [], scroll: [0, 0],
    graph: { repo: 'a', pinned: false, more: false, commits: [
      { hash: 'abc', parents: [], summary: '[章节][ref]', refs: [], current: true, referenceDefinitions },
    ] },
  })
  expect(valid(undefined)).toBe(true)
  expect(valid({ REF: { href: 'https://example.org/current', title: 'Current docs' } })).toBe(true)
  expect(valid({ REF: { href: 'https://example.org/current', title: 1 } })).toBe(false)
  expect(valid([])).toBe(false)
})
