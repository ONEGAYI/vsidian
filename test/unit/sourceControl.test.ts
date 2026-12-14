import { it, expect } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import * as esbuild from 'esbuild'
import MarkdownIt from 'markdown-it'
import { extractCommitReferenceDefinitions, readCommits, readCommitPreview, readDetails, readIndexVersions } from '../../src/host/gitHistory'
import { COMMIT_MARKDOWN_OPTIONS, graphLanes, isScmSnapshot } from '../../src/shared/sourceControl'

it('真实分叉与合并：左右方向、跨页连线、根提交和包含空格的重命名', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'vsidian-graph-'))
  try {
    const git = (args: string[], input?: string) => execFileSync('git', args, { cwd, input, encoding: 'utf8' }).trim()
    // 一次导入真实提交图，避免逐个检出、提交和查询对象号的进程开销。
    const data = (text: string) => `data ${Buffer.byteLength(text)}\n${text}`
    const commit = (branch: string, message: string, ...changes: string[]) => [
      `commit refs/heads/${branch}`, 'committer Test <test@example.invalid> 1700000000 +0000',
      data(message + '\n'), ...changes, '',
    ].join('\n')
    const rename = 'R "笔记 A.md" "笔记 B.md"'
    git(['init', '-b', 'root'])
    git(['fast-import', '--quiet'], [
      commit('root', 'root', 'M 100644 inline 笔记 A.md', data('one')),
      commit('feature', 'rename [笔记][issue]\n\n[issue]: https://example.org/1', 'from refs/heads/root', rename),
      commit('main', 'changes [登录][issue]\n\n' +
        '不能把整段正文发往摘要\n\n```md\n[issue]: https://example.org/code\n```\n\n' +
        '> [issue]:\n> https://example.org/42 "登录问题"\n\n[ISSUE]: https://example.org/archive "归档"', 'from refs/heads/root'),
      commit('merged', 'merge', 'from refs/heads/main', 'merge refs/heads/feature', rename),
      commit('edit', 'edit', 'from refs/heads/merged', 'M 100644 inline 笔记 B.md', data('two\nthree\n'),
        'M 100644 inline 二进制', data('\x00\x01\x02')),
    ].join('\n'))
    // HEAD 留在根提交，将改名后的树读入真实索引，保留暂存区的新增和删除。
    git(['read-tree', 'feature'])
    const [root, feature, main, merge, edit, staged] = git([
      'rev-parse', 'HEAD', 'feature', 'main', 'merged', 'edit', ':笔记 B.md',
    ]).split(/\r?\n/)
    const index = await readIndexVersions('git', cwd)
    expect(index.get(join(cwd,'笔记 B.md'))).toContain(staged)
    expect(index.get(join(cwd,'笔记 A.md'))).toBe('deleted')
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
    expect((await readCommitPreview(options, edit, merge)).stats)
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

it('extractCommitReferenceDefinitions 与 markdown-it 行为等价（容器上下文/多行/转义/标题/重名/实体/协议校验）', () => {
  const md = new MarkdownIt(COMMIT_MARKDOWN_OPTIONS)
  const cases: ReadonlyArray<[string, string]> = [
    ['基本定义与三种标题引号', '[a]: https://example.org/1 "double"\n[b]: https://example.org/2 \'single\'\n[c]: https://example.org/3 (paren)'],
    ['尖括号 URL 含空格与转义右尖括号', '[a]: <https://example.org/a b> "t"\n[b]: <https://example.org/a\\>b>\n[c]: <> "empty"'],
    ['引用块与列表内多行标签/目标/标题', '> [foo\n> bar]:\n> https://example.org/q "line1\n>   line2"\n\n- [list]:\n  https://example.org/l\n  "in\n    list"'],
    ['围栏代码/缩进代码/HTML 块内屏蔽', '```md\n[a]: https://example.org/code\n```\n\n~~~md\n[b]: https://example.org/tilde\n~~~\n\n    [c]: https://example.org/indent\n\n<div>\n[d]: https://example.org/html\n</div>'],
    ['不可打断段落与连续多定义', 'paragraph\n[skip]: https://example.org/skip\n\n[first]: https://example.org/1\n[second]: https://example.org/2'],
    ['重名首定义优先与大小写折叠（含 ß/SS 与空白折叠）', '[  Foo \n  Bar ]: https://example.org/1\n[foo bar]: https://example.org/2\n[ß]: https://example.org/s1\n[SS]: https://example.org/s2'],
    ['转义与实体解码及 URL 编码/punycode/IPv6', '[a\\[b\\]]: https://例え.jp/路径?a=1&amp;b=2 "A &amp; B \\"q\\" &#39;c&#39; &notanentity;"\n[ipv6]: http://[::1]:8080/a%20b/100%done\n[mail]: mailto:u@例え.jp'],
    ['危险协议拒绝且不穿透紧邻定义', '[bad]: javascript:alert(1)\n[blocked]: https://example.org/blocked\n\n[ok]: https://example.org/ok\n[img]: data:image/png;base64,AAAA'],
    ['多行标题失败回退与 Setext 下划线交互', '[a]: https://example.org/a\n"l1\nl2" bad\n===\n[b]: https://example.org/b\n\n[c]: https://example.org/c\n"l1\n===\nline2"\n\n[d]: https://example.org/d\n"unclosed\n==='],
    ['非尖括号不平衡括号与控制字符拒绝', '[a]: https://example.org/a(b\n\n[b]: https://example.org/a\x01b\n\n[c]: https://example.org/a(b(c))'],
    ['CRLF 与 NUL 归一', '[a]: https://example.org/1\r\n"t\u00001"\r\n\r\n> [b]:\r\n> https://example.org/2'],
  ]
  for (const [name, src] of cases) {
    const env: { references?: Record<string, { href: string; title: string }> } = {}
    md.parse(src, env)
    expect(extractCommitReferenceDefinitions(src), name).toEqual(env.references)
  }
})

it('宿主产物 extension.js 零 markdown-it 依赖', async () => {
  const repoRoot = resolve(__dirname, '../..')
  const result = await esbuild.build({
    absWorkingDir: repoRoot,
    entryPoints: ['src/extension.ts'],
    outfile: 'out/extension.js',
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node18',
    mainFields: ['module', 'main'],
    external: ['vscode'],
    minify: true,
    write: false,
    metafile: true,
    logLevel: 'silent',
  })
  const jsKey = Object.keys(result.metafile.outputs).find((k) => k.endsWith('.js'))!
  const markdownItBytes = Object.entries(result.metafile.outputs[jsKey]!.inputs)
    .filter(([k]) => /(?:^|\/)node_modules\/markdown-it\//.test(k))
    .reduce((sum, [, v]) => sum + v.bytesInOutput, 0)
  expect(markdownItBytes).toBe(0)
})
