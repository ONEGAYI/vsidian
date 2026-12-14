import { it, expect } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { performance } from 'node:perf_hooks'
import * as esbuild from 'esbuild'
import MarkdownIt from 'markdown-it'
import { readCommits, readCommitPreview, readDetails, readIndexVersions } from '../../src/host/gitHistory'
import { extractCommitReferenceDefinitions, type CommitReferenceMap } from '../../src/host/commitReferenceDefinitions'
import { COMMIT_MARKDOWN_OPTIONS, graphLanes, isScmSnapshot, type GraphCommit } from '../../src/shared/sourceControl'

// 通过标准输入一次导入真实提交，避免长消息受命令行长度、编码或提交钩子影响。
const data = (text: string) => `data ${Buffer.byteLength(text)}\n${text}`
const commit = (branch: string, message: string, ...changes: string[]) => [
  `commit refs/heads/${branch}`, 'committer Test <test@example.invalid> 1700000000 +0000',
  data(message + '\n'), ...changes, '',
].join('\n')

it('真实分叉与合并：左右方向、跨页连线、根提交和包含空格的重命名', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'vsidian-graph-'))
  try {
    const git = (args: string[], input?: string) => execFileSync('git', args, { cwd, input, encoding: 'utf8' }).trim()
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
    expect(first.nextCommit).toEqual({ hash: root, current: false })
    expect(first.cursor.skip).toBe(2)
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

it('真实 Git：本地支线先占共同祖先列时，远程第一父链沿用该列并接续远程色', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'vsidian-upstream-'))
  try {
    const git = (args: string[], input?: string) => execFileSync('git', args, { cwd, input, encoding: 'utf8' }).trim()
    git(['init', '-b', 'main'])
    git(['fast-import', '--quiet'], [
      commit('root', 'root'),
      commit('base', 'base', 'from refs/heads/root'),
      commit('remote', 'remote', 'from refs/heads/base'),
      commit('topic', 'topic', 'from refs/heads/base'),
      commit('main', 'merge', 'from refs/heads/remote', 'merge refs/heads/topic'),
    ].join('\n'))
    const [head, upstream] = git(['rev-parse', 'HEAD', 'remote']).split(/\r?\n/)
    const source = { cwd, binary: 'git', head, upstream, signal: new AbortController().signal }
    const first = await readCommits(source, 3)
    const second = await readCommits(source, 3, first.cursor)
    const commits = [...first.commits, ...second.commits]
    expect(commits.map(c => c.summary)).toEqual(['merge', 'topic', 'remote', 'base', 'root'])
    const lanes = graphLanes(commits, upstream)
    const [, topic, remote, base, root] = lanes
    expect(graphLanes(first.commits, upstream, first.nextCommit)).toEqual(lanes.slice(0, 3))
    expect(remote.connected).toBe(false)
    expect(base.column).toBe(topic.column)
    expect(topic.continuations[topic.column]).toBe(topic.color)
    expect(remote.edges).toContainEqual({ from: remote.column, to: base.column, color: 'remote' })
    expect([remote.continuations[base.column], base.color, root.color]).toEqual(['remote', 'remote', 'remote'])
  } finally { await rm(cwd, { recursive: true, force: true }) }
})

it('未推送合并与上游之间断线；复用同一列的新支线换色，翻页不重排', () => {
  const commits: GraphCommit[] = [
    ['merge'], ['remote', 'topic'], ['end'], ['remote'], ['base', 'older'], ['base'], [],
  ].map((parents, i) => ({
    hash: ['head', 'merge', 'topic', 'end', 'remote', 'older', 'base'][i], parents, current: i === 0,
    direction: i < 4 ? 'out' : undefined, summary: '', refs: [],
  }))
  const lanes = graphLanes(commits, 'remote')
  expect(lanes[2].edges).toEqual([
    { from: 0, to: 0, color: lanes[0].color },
    { from: 1, to: 1, color: lanes[2].color },
  ])
  expect(lanes[3].edges).toEqual([])
  expect(lanes[4].connected).toBe(false)
  expect(lanes[0].color).toBe(lanes[1].color)
  expect(lanes[4].color).toBe(lanes[6].color)
  expect(lanes[2].column).toBe(lanes[5].column)
  expect(new Set(lanes.map(lane => lane.color)).size).toBe(4)
  expect(lanes[1].edges).toContainEqual({ from: 0, to: 1, color: lanes[2].color })
  expect(lanes[4].edges).toContainEqual({ from: 0, to: 1, color: lanes[5].color })
  for (const size of [2, 3, 4]) expect(graphLanes(commits.slice(0, size), 'remote')).toEqual(lanes.slice(0, size))
  expect(commits[1].parents).toEqual(['remote', 'topic'])
})

it('页尾同时通往上游和更早的祖先时，只断开上游，加载下一页不重画末行', () => {
  const commits: GraphCommit[] = [
    { hash: 'merge', parents: ['remote', 'topic'], direction: 'out', current: true, refs: [], summary: '' },
    { hash: 'topic', parents: ['base'], direction: 'out', current: false, refs: [], summary: '' },
    { hash: 'remote', parents: ['base'], current: false, refs: ['origin/main'], summary: '' },
    { hash: 'base', parents: [], current: false, refs: [], summary: '' },
  ]
  const page = graphLanes(commits.slice(0, 2), 'remote', { hash: 'remote', current: false })
  const full = graphLanes(commits, 'remote')
  expect(page).toEqual(full.slice(0, 2))
  expect(page[1].edges).toEqual([{ from: 1, to: 1, color: page[1].color }])
  expect(full[2].connected).toBe(false)
  expect(full[3].connected).toBe(true)
})

it('只断开传出到上游的边，保留同步后、无上游及双方分叉时的共同历史', () => {
  const head = { hash: 'head', parents: ['base'], current: true, refs: ['main'], summary: '' }
  const base = { hash: 'base', parents: [], current: false, refs: [], summary: '' }
  const outgoing = { ...head, direction: 'out' as const }
  expect(graphLanes([outgoing, base], 'base')[1].connected).toBe(false)
  for (const tip of [undefined, 'head']) {
    const [local, shared] = graphLanes([head, base], tip)
    expect(shared.connected).toBe(true)
    expect(shared.color).toBe(local.color)
  }
  const incoming = { ...head, hash: 'remote', current: false, direction: 'in' as const }
  const [local, remote, common] = graphLanes([outgoing, incoming, base], 'remote')
  expect(local.color).not.toBe(remote.color)
  expect(common.connected).toBe(true)
  expect(remote.edges).toHaveLength(2)
})

it('提交图快照校验下一页首项的提交号和当前提交标记', () => {
  const valid = (nextCommit: unknown) => isScmSnapshot({
    active: true, status: 'ready', repos: [], folded: [], scroll: [0, 0],
    graph: { repo: 'a', pinned: false, more: true, commits: [], nextCommit },
  })
  expect(valid({ hash: 'abc', current: false })).toBe(true)
  expect(valid({ hash: 7, current: true })).toBe(false)
  expect(valid({ hash: 'abc', current: 'false' })).toBe(false)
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

const commitMarkdown = new MarkdownIt(COMMIT_MARKDOWN_OPTIONS)

function detailReferences(message: string) {
  const env: { references?: CommitReferenceMap } = {}
  commitMarkdown.parse(message, env)
  return env.references
}

it('extractCommitReferenceDefinitions 与 markdown-it 行为等价（含 html:false/裸 URL 反斜杠/authority 反斜杠/Setext 协作全边界）', () => {
  const cases: ReadonlyArray<[string, string]> = [
    ['基本定义与三种标题引号', '[a]: https://example.org/1 "double"\n[b]: https://example.org/2 \'single\'\n[c]: https://example.org/3 (paren)'],
    ['尖括号 URL 含空格与转义右尖括号', '[a]: <https://example.org/a b> "t"\n[b]: <https://example.org/a\\>b>\n[c]: <> "empty"'],
    ['引用块与列表内多行标签/目标/标题', '> [foo\n> bar]:\n> https://example.org/q "line1\n>   line2"\n\n- [list]:\n  https://example.org/l\n  "in\n    list"'],
    ['围栏代码与缩进代码内屏蔽', '```md\n[a]: https://example.org/code\n```\n\n~~~md\n[b]: https://example.org/tilde\n~~~\n\n    [c]: https://example.org/indent'],
    ['html:false 对齐：跨空行 HTML 标签不吞后文定义', '<pre>\n\n[a]: https://a.com\n</pre>\n\n<script>\n\n[b]: https://b.com\n</script>\n\n<style>\n\n[c]: https://c.com\n</style>\n\n<!--\n\n[d]: https://d.com\n-->\n\n<?xml\n\n[e]: https://e.com\n?>'],
    ['html:false 对齐：单行 HTML/注释按普通段落不放行紧邻定义', '<!-- note -->\n[a]: https://a.com\n\n<div>\n[b]: https://b.com\n</div>\n\n<div>hi</div>\n[c]: https://c.com'],
    ['html:false 对齐：HTML 标签不打断跨行标题与段落', 'hello\n<div>\n[skip]: https://skip.com\n\n[a]: https://a.com\n"line1\n<div>\nline2"'],
    ['裸 URL 反斜杠后接空格/换行/制表符', '[a]: https://a.com/p\\ "t"\n[b]: https://a.com/p\\ \n[c]: https://a.com/p\\\nnext\n\n[d]: https://a.com/p\\\\\nnext\n\n[e]: https://a.com/p\\ q\n\n[f]: https://a.com/p\\\t"t"'],
    ['authority 含反斜杠不截断主机名（含 punycode 与 mailto）', '[a]: https://a.com\\foo/bar\n[b]: mailto:u@a.com\\foo\n[c]: https://例え.jp\\foo/bar\n[d]: //a.com\\foo/bar'],
    ['不可打断段落与连续多定义', 'paragraph\n[skip]: https://example.org/skip\n\n[first]: https://example.org/1\n[second]: https://example.org/2'],
    ['重名首定义优先与大小写折叠（含 ß/SS 与空白折叠）', '[  Foo \n  Bar ]: https://example.org/1\n[foo bar]: https://example.org/2\n[ß]: https://example.org/s1\n[SS]: https://example.org/s2'],
    ['转义与实体解码及 URL 编码/punycode/IPv6', '[a\\[b\\]]: https://例え.jp/路径?a=1&amp;b=2 "A &amp; B \\"q\\" &#39;c&#39; &notanentity;"\n[ipv6]: http://[::1]:8080/a%20b/100%done\n[mail]: mailto:u@例え.jp'],
    ['危险协议拒绝且不穿透紧邻定义', '[bad]: javascript:alert(1)\n[blocked]: https://example.org/blocked\n\n[ok]: https://example.org/ok\n[img]: data:image/png;base64,AAAA'],
    ['Setext 下划线协作：[a]:\\n=== 与跨行未闭合/闭合标题', '[eq]:\n===\n\n[hr]:\n---\n\n[a]: https://a.com\n"unclosed\n===\n[b]: https://b.com\n\n[c]: https://c.com\n"l1\n===\nclose"\n[d]: https://d.com\n\n[e]: https://e.com\n"l1\nl2" bad\n===\n[f]: https://f.com'],
    ['PR #840-001 正向：引用块首行定义后接无 > 缩进未闭合标题 + Setext + 顶层定义', 'See [details][other]\n\n> [ticket]: https://example.org/guide\n "title\n====\n[other]: https://example.org/other'],
    ['PR #840-001 反向：有序列表内缩进不足的 ==== 不得结束段落导致误提定义', 'See [details][other]\n\n1. [ticket]: https://example.org/guide\n   "title\n  ====\n  [other]: https://example.org/other'],
    ['PR #840-001 衍生：引用块内有 > 未闭合标题后接无 > ==== 不结束段落；列表内足额缩进 ==== 正常结束', '> [ticket]: https://example.org/guide\n> "unclosed\n====\n[other]: https://example.org/other\n\n1. [t2]: https://example.org/g2\n   "title\n   ====\n   [o2]: https://example.org/o2'],
    ['#27 边角 1：跨行未闭合标题 + === 后紧跟同名定义不反转首定义优先', '[a]: https://a.com\n"unclosed\n===\n[x]: https://first.com\n\npara with "\n\n[x]: https://second.com'],
    ['#27 边角 2：未闭合标签或同行未闭合标题遇 === 不阻断 Setext 吞后续定义（正常 [feat] Title 同验）', '[unclosed\n===\n[b1]: https://b1.com\n\n[a]: https://a.com "unclosed\n===\n[b2]: https://b2.com\n\n[feat] Title\n===\n[b3]: https://b3.com'],
    ['GFM 表格上下文与引用定义交互', '| a | b |\n| --- | --- |\n[x]: https://a.com\n\n| a | b |\n| --- | --- |\n\n[y]: https://b.com'],
    ['嵌套有序列表内引用块按需剥离不泄漏内层 listIndent', '10. 100. > - para\n         > x\n      - [a]: https://a.com'],
    ['引用块内未闭合标题遇 Setext 保留相对缩进', '> [a]: https://a.com\n> "unclosed\n> ===\n> [b]: https://b.com\n\n> [c]: https://c.com\n> "unclosed\n> ===\n>     [indented]: https://i.com'],
    ['非尖括号不平衡括号与控制字符拒绝', '[a]: https://example.org/a(b\n\n[b]: https://example.org/a\x01b\n\n[c]: https://example.org/a(b(c))'],
    ['CRLF 与 NUL 归一', '[a]: https://example.org/1\r\n"t\u00001"\r\n\r\n> [b]:\r\n> https://example.org/2'],
  ]
  for (const [name, src] of cases) {
    expect(extractCommitReferenceDefinitions(src), name).toEqual(detailReferences(src))
  }
})

it.each([1, 1000])('引用定义与 markdown-it 对拍：目标与标题边界（标签长度 %i）', length => {
  const label = 'T'.repeat(length)
  const fallback = `\n\n[${label}]: /b`
  const cases: [string, string, string | undefined, string][] = [
    ['续行空标题后有杂文，后定义胜出', '/a\n"" bad' + fallback, '/b', ''],
    ['续行非空标题后有杂文，保留原目标', '/a\n"x" bad' + fallback, '/a', ''],
    ['续行空标题后只有空白', '/a\n"" \t' + fallback, '/a', ''],
    ['续行标题未闭合', '/a\n"open' + fallback, '/a', ''],
    ['续行括号标题非法', '/a\n(x(y))' + fallback, '/a', ''],
    ['同行非空标题后有杂文，不能回退', '/a "x" bad', undefined, ''],
    ['紧邻目标的跨行标题', '</a>"x\ny"', '/a', 'x\ny'],
    ['紧邻目标的单行标题', '</a>"x"', undefined, ''],
    ['空格分隔的单行标题', '</a> "x"', '/a', 'x'],
    ['紧邻目标的跨行标题未闭合', '</a>"x\ny', undefined, ''],
    ['紧邻目标的跨行标题后有杂文', '</a>"x\ny" bad', undefined, ''],
    ['单个反斜杠消耗换行', '/a\\\n"title"', '/a%5C', ''],
    ['三个反斜杠后标题留在段落内，阻止紧邻定义', '/a' + '\\'.repeat(3) + '\n"title"\n[next]: /c', '/a%5C%5C', ''],
    ['两个反斜杠保留换行', '/a\\\\\n"title"', '/a%5C', 'title'],
    ['反斜杠与换行之间有空格', '/a\\ \n"title"', '/a%5C', 'title'],
  ]
  for (const [name, value, href, title] of cases) {
    const src = `[${label}]: ${value}`
    const expected = detailReferences(src)
    expect(expected, name).toEqual(href === undefined ? undefined : { [label]: { href, title } })
    expect.soft(extractCommitReferenceDefinitions(src), name).toEqual(expected)
  }
})

const longLabels: [string, string][] = [
  ['499 个 😀', '😀'.repeat(499)],
  ['500 个 😀', '😀'.repeat(500)],
  ['999 个 ASCII', 'a'.repeat(999)],
  ['1000 个 ASCII', 'a'.repeat(1000)],
  ['跨行 2500+ 字符', 'a'.repeat(1300) + '\n' + 'b'.repeat(1300)],
]

it.each(longLabels)('长标签与 markdown-it 对拍：%s', (_, label) => {
  const src = `[${label}]: https://example.org/info`
  const expected = detailReferences(src)
  expect(expected).toBeDefined()
  expect(extractCommitReferenceDefinitions(src)).toEqual(expected)
})

it('长标签与 markdown-it 对拍：转义、容器续行与非法闭合', () => {
  const prefix = '长'.repeat(1200)
  const cases: [string, string, boolean][] = [
    ['奇数反斜杠转义括号，偶数反斜杠保留闭合', `[${prefix}\\[\\]:x\\\\]: /a`, true],
    ['只有转义闭合', `[${prefix}\\]: /a`, false],
    ['未转义的内层左括号', `[${prefix}[b]: /a`, false],
    ['首个右括号不接冒号', `[${prefix}]x]: /a`, false],
    ['引用块内转义换行', `> [${prefix}\\\n>   tail]: /a`, true],
    ['列表续行，标题内还有闭合符', `1. [${prefix}\n   tail]: /a "[b]: /b"`, true],
    ['嵌套引用与列表，闭合在行首', `> - [${prefix}\n>   ]:\n>   /a`, true],
    ['续行被新列表项打断', `- [${prefix}\n- tail]: /a`, false],
  ]
  for (const [name, src, valid] of cases) {
    const expected = detailReferences(src)
    expect(!!expected, name).toBe(valid)
    expect(extractCommitReferenceDefinitions(src), name).toEqual(expected)
  }
})

it('固定种子随机对拍：长标签各行的转义奇偶、首个括号与容器前缀', () => {
  let seed = 840002
  const pick = <T>(items: T[]) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return items[(seed >>> 16) % items.length]
  }
  const slash = () => '\\'.repeat(pick([0, 1, 2, 3, 4]))
  for (let i = 0; i < 128; i++) {
    const [first, next] = pick([['', ''], ['> ', '> '], ['- ', '  '], ['> 1. ', '>    ']])
    const label = pick(['a', 'ß', '😀']).repeat(1100) + slash() + pick(['[', ']:', 'x']) + slash()
    const src = `${first}[${label}\n${next}tail${slash()}]: /info` + pick(['', '\n\n[ok]: /ok'])
    expect(extractCommitReferenceDefinitions(src), '随机样本 ' + i).toEqual(detailReferences(src))
  }
})

it('真实 Git 仓库摘要与详情成链一致（PR #840-001 引用块/列表与 #840-002 长标签）', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'vsidian-refdef-pr840-'))
  try {
    const cases = [
      { name: '引用块', label: 'other', href: 'https://example.org/other',
        body: '> [ticket]: https://example.org/guide\n "title\n====\n[other]: https://example.org/other' },
      { name: '有序列表', label: 'other', href: undefined,
        body: '1. [ticket]: https://example.org/guide\n   "title\n  ====\n  [other]: https://example.org/other' },
      ...longLabels.map(([name, label]) => ({
        name, label: label.replace(/\n/g, ' '), href: 'https://example.org/info',
        body: `[${label}]: https://example.org/info`,
      })),
    ]
    const history = cases.map(({ label, body }) => commit('main', `See [details][${label}]\n\n${body}`))
    const git = (args: string[], input?: string) => execFileSync('git', args, { cwd, input, encoding: 'utf8' }).trim()
    git(['init', '-b', 'main'])
    git(['fast-import', '--quiet'], history.reverse().join('\n'))
    const options = { cwd, binary: 'git', head: git(['rev-parse', 'HEAD']), signal: new AbortController().signal }
    const { commits } = await readCommits(options, cases.length)
    expect(commits).toHaveLength(cases.length)
    for (const [i, row] of commits.entries()) {
      const { name, label, href } = cases[i]
      const preview = await readCommitPreview(options, row.hash, row.parents[0])
      const env: { references?: CommitReferenceMap } = {}
      const detail = commitMarkdown.render(preview.message, env)
      const expected = href ? `See <a href="${href}">details</a>` : 'See [details][other]'
      expect(row.summary, name).toBe(`See [details][${label}]`)
      expect(detail, name).toContain(`<p>${expected}</p>`)
      expect.soft(row.referenceDefinitions, name).toEqual(env.references)
      expect.soft(commitMarkdown.renderInline(row.summary, { references: row.referenceDefinitions }), name).toBe(expected)
    }
  } finally {
    await rm(cwd, { recursive: true, force: true })
  }
})

it('extractCommitReferenceDefinitions 大提交 16k+ 行保持 O(L) 线性毫秒级（防主线程卡死）', () => {
  const inputs: ReadonlyArray<[string, string, number]> = [
    ['16k 行未闭合标签', '[' + 'a\n'.repeat(16000) + '[ok]: https://a.com', 0],
    ['16k 字符单行有效标签', '[' + 'x'.repeat(16384) + ']: /info', 1],
    ['16k 字符单行转义闭合无效', '[' + 'x'.repeat(16384) + '\\]: /info', 0],
    ['16k 行跨行有效标签', '[' + 'a\n'.repeat(16000) + 'end]: /info', 1],
    ['跨行未闭合后空行隔开有效定义', '[' + 'a\n'.repeat(16000) + '\n[ok]: https://a.com', 1],
    ['16k 行开括号与 Setext 交替，末尾有合法闭合', '[open\n===\n'.repeat(8000) + '[ok]: https://a.com', 1],
    ['嵌套引用块和列表中重复开括号', '> - [open\n>   ===\n'.repeat(8000) + '\n[ok]: https://a.com', 1],
    ['16k 行只有转义闭合', '[open\n\\]: /info\n'.repeat(8000), 0],
    ['16k 行未闭合多行标题', '[a]: https://a.com\n"' + 'x\n'.repeat(16000) + '\n\n[b]: https://b.com', 2],
    ['4000 组重复未闭合标题 + Setext + 尾部引号（12k 行）', Array.from({ length: 4000 }, (_, i) => `[k${i}]: https://a.com/${i}\n"u\n===\n`).join('') + '"', 4000],
    ['4000 组重复 PR #840-001 引用块回退（16k 行）', Array.from({ length: 4000 }, (_, i) => `> [t${i}]: https://a.com/${i}\n "title\n====\n[o${i}]: https://b.com/${i}\n`).join(''), 8000],
    ['99 层嵌套引用 + 16k 行惰性续行', '> '.repeat(99) + '[a]: https://a.com\n' + 'lazy\n'.repeat(16000), 1],
    ['16k 条合法定义', Array.from({ length: 16000 }, (_, i) => `[k${i}]: https://example.org/${i}`).join('\n'), 16000],
  ]
  for (const [label, src, expectedKeys] of inputs) {
    const t0 = performance.now()
    const res = extractCommitReferenceDefinitions(src)
    const elapsedMs = performance.now() - t0
    expect(Object.keys(res ?? {}).length, label).toBe(expectedKeys)
    expect(elapsedMs, `${label} 耗时 ${elapsedMs.toFixed(1)}ms 应保持线性毫秒级`).toBeLessThan(1000)
  }
})

it('宿主产物 extension.js 零 markdown-it 依赖，且 mainFields:[module,main] CJS 打包产物运行正常', async () => {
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

  // 同配置（mainFields: ['module', 'main'] + CJS + minify）内存打包烟测：覆盖 pdf-lib / yaml / commitReferenceDefinitions
  const smoke = await esbuild.build({
    stdin: {
      contents: [
        "export { writePdfOutline } from './src/host/pdfExport/pdfOutlineWrite.ts'",
        "export { PDFDocument, PDFName, StandardFonts } from 'pdf-lib'",
        "export { parse as parseYaml, stringify as stringifyYaml } from 'yaml'",
        "export { extractCommitReferenceDefinitions } from './src/host/commitReferenceDefinitions.ts'",
      ].join('\n'),
      resolveDir: repoRoot,
      sourcefile: 'host-cjs-smoke.ts',
      loader: 'ts',
    },
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node18',
    mainFields: ['module', 'main'],
    minify: true,
    write: false,
    logLevel: 'silent',
  })
  const mod = { exports: {} as Record<string, unknown> }
  const req = createRequire(import.meta.url)
  new Function('module', 'exports', 'require', smoke.outputFiles[0]!.text)(mod, mod.exports, req)

  const { writePdfOutline, PDFDocument, PDFName, StandardFonts, parseYaml, stringifyYaml, extractCommitReferenceDefinitions: bundledExtract } = mod.exports as {
    writePdfOutline: typeof import('../../src/host/pdfExport/pdfOutlineWrite').writePdfOutline
    PDFDocument: typeof import('pdf-lib').PDFDocument
    PDFName: typeof import('pdf-lib').PDFName
    StandardFonts: typeof import('pdf-lib').StandardFonts
    parseYaml: typeof import('yaml').parse
    stringifyYaml: typeof import('yaml').stringify
    extractCommitReferenceDefinitions: typeof extractCommitReferenceDefinitions
  }
  const doc = await PDFDocument.create()
  const font = await doc.embedFont(StandardFonts.Helvetica)
  doc.addPage([595, 842]).drawText('smoke', { size: 12, font })
  const outlined = await writePdfOutline(await doc.save(), [{ title: '中文书签', level: 1, pageIndex: 0 }])
  const loaded = await PDFDocument.load(outlined)
  const oRef = loaded.catalog.get(PDFName.of('Outlines'))
  expect(oRef).toBeDefined()
  expect(stringifyYaml(parseYaml('k: v\n'))).toContain('k: v')
  expect(bundledExtract('> [issue]:\n> https://example.org/42 "登录问题"')).toEqual({
    ISSUE: { href: 'https://example.org/42', title: '登录问题' },
  })
})
