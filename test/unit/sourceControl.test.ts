import { it, expect } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { readCommits, readDetails, readIndexVersions } from '../../src/host/gitHistory'
import { graphLanes } from '../../src/shared/sourceControl'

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
      '不能把整段正文发往摘要\n\n```md\n[issue]: https://example.org/code\n```\n\n[issue]: https://example.org/42 "登录问题"')
    const main = git('rev-parse','HEAD')
    const options = { cwd, binary: 'git', head: main, upstream: feature, signal: new AbortController().signal }
    const first = await readCommits(options, 2)
    expect(first.more).toBe(true)
    expect(first.commits.find(c => c.hash === main)?.direction).toBe('out')
    expect(first.commits.find(c => c.hash === feature)?.direction).toBe('in')
    expect(first.commits.find(c => c.hash === main)?.referenceDefinitions).toBe('[issue]: https://example.org/42 "登录问题"')
    expect(first.commits.find(c => c.hash === feature)?.referenceDefinitions).toBe('[issue]: https://example.org/1')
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
    await expect(readDetails(options, '--all')).rejects.toThrow()
  } finally { await rm(cwd, { recursive: true, force: true }) }
})
