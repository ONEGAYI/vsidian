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
import { extractCommitReferenceDefinitions } from '../../src/host/commitReferenceDefinitions'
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

it('extractCommitReferenceDefinitions 与 markdown-it 行为等价（含 html:false/裸 URL 反斜杠/authority 反斜杠/Setext 协作全边界）', () => {
  const md = new MarkdownIt(COMMIT_MARKDOWN_OPTIONS)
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
    const env: { references?: Record<string, { href: string; title: string }> } = {}
    md.parse(src, env)
    expect(extractCommitReferenceDefinitions(src), name).toEqual(env.references)
  }
})

it('真实 Git 仓库 readCommits 与详情 MarkdownIt 对拍（PR #840-001 正反两例）', async () => {
  const cwd = await mkdtemp(join(tmpdir(), 'vsidian-refdef-pr840-'))
  try {
    const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid',
      '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' }).trim()
    git('init', '-b', 'main')
    const posBody = '> [ticket]: https://example.org/guide\n "title\n====\n[other]: https://example.org/other'
    const negBody = '1. [ticket]: https://example.org/guide\n   "title\n  ====\n  [other]: https://example.org/other'
    git('commit', '--allow-empty', '-m', 'See [details][other]', '-m', posBody)
    const posHash = git('rev-parse', 'HEAD')
    git('commit', '--allow-empty', '-m', 'See [details][other]', '-m', negBody)
    const negHash = git('rev-parse', 'HEAD')

    const options = { cwd, binary: 'git', head: negHash, signal: new AbortController().signal }
    const page = await readCommits(options, 10)
    const md = new MarkdownIt(COMMIT_MARKDOWN_OPTIONS)

    const expectedOf = (message: string) => {
      const env: { references?: Record<string, { href: string; title: string }> } = {}
      md.parse(message, env)
      return env.references
    }
    const posPreview = await readCommitPreview(options, posHash)
    const negPreview = await readCommitPreview(options, negHash)

    const posCommit = page.commits.find(c => c.hash === posHash)
    const negCommit = page.commits.find(c => c.hash === negHash)
    expect(posCommit?.referenceDefinitions).toEqual(expectedOf(posPreview.message))
    expect(posCommit?.referenceDefinitions?.OTHER).toEqual({ href: 'https://example.org/other', title: '' })
    expect(negCommit?.referenceDefinitions).toEqual(expectedOf(negPreview.message))
    expect(negCommit?.referenceDefinitions?.OTHER).toBeUndefined()
  } finally {
    await rm(cwd, { recursive: true, force: true })
  }
})

it('extractCommitReferenceDefinitions 大提交 16k+ 行保持 O(L) 线性毫秒级（防主线程卡死）', () => {
  const inputs: ReadonlyArray<[string, string, number]> = [
    ['16k 行未闭合标签', '[' + 'a\n'.repeat(16000) + '[ok]: https://a.com', 0],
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
