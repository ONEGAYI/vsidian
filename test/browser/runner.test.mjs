import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdir, mkdtemp, readFile, writeFile, rm } from 'node:fs/promises'
import { get } from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseBrowserRunOptions, runSuites } from './runner.mjs'

test('浏览器入口默认三并发，显式参数仍可覆盖并发与套件', () => {
  const names = ['alpha', 'beta', 'gamma']
  assert.deepEqual(parseBrowserRunOptions([], names), { workers: 3, reuseBuilds: true, selected: names })
  assert.deepEqual(parseBrowserRunOptions(['--workers=2', '--suite=beta,alpha', '--no-reuse'], names),
    { workers: 2, reuseBuilds: false, selected: ['beta', 'alpha'] })
  assert.throws(() => parseBrowserRunOptions(['--workers=17'], names), /范围/)
})

test('浏览器分片参数仅接受合法的 k/N，未指定时保留原入口', () => {
  const names = ['alpha', 'beta', 'gamma']
  assert.deepEqual(parseBrowserRunOptions(['--shard=2/3'], names).shard, { index: 2, total: 3 })
  for (const arg of ['--shard=0/3', '--shard=4/3', '--shard=1/0', '--shard=1', '--shard=1/9007199254740992']) {
    assert.throws(() => parseBrowserRunOptions([arg], names), /--shard/)
  }
  assert.equal(parseBrowserRunOptions([], names).shard, undefined)
})

test('夹具脚本供多个页面读取同一份本轮产物，不开放输出目录', async () => {
  const readLoopback = async (url) => {
    // 本机夹具不应使用 Node 的全局环境代理。
    const response = await new Promise((resolve, reject) => {
      get(url, { agent: false }, resolve).once('error', reject)
    })
    response.setEncoding('utf8')
    let body = ''
    for await (const chunk of response) body += chunk
    return { status: response.statusCode, body }
  }
  const dir = await mkdtemp(path.join(os.tmpdir(), 'vsidian-browser-fixture-'))
  let fixture
  try {
    const file = path.join(dir, 'entry.js')
    const snapshot = { status: 200, body: 'window.fixtureVersion = 1' }
    await writeFile(file, snapshot.body)
    const { startFixtureScriptServer } = await import('./runtime.mjs')
    fixture = await startFixtureScriptServer(file)
    assert.deepEqual(await readLoopback(fixture.url), snapshot)
    await writeFile(file, 'window.fixtureVersion = 2')
    assert.deepEqual(await readLoopback(fixture.url), snapshot)
    assert.equal((await readLoopback(new URL('/other.js', fixture.url))).status, 404)
  } finally {
    await fixture?.close()
    await rm(dir, { recursive: true, force: true })
  }
})

test('同浏览器的独立页面复用脚本 URL，换浏览器重读，断连回收服务', async () => {
  const { EventEmitter, once } = await import('node:events')
  const { loadFixtureScript } = await import('./runtime.mjs')
  const dir = await mkdtemp(path.join(os.tmpdir(), 'vsidian-fixture-origin-'))
  const file = path.join(dir, 'fixture.js')
  const first = new EventEmitter()
  const other = new EventEmitter()
  const page = browser => ({ context: () => ({ browser: () => browser }), addScriptTag: ({ url }) => url })
  try {
    await writeFile(file, 'initial')
    const [url, same] = await Promise.all([loadFixtureScript(page(first), file), loadFixtureScript(page(first), file)])
    assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/fixture\.js$/)
    assert.equal(same, url)
    await writeFile(file, 'fresh')
    const next = await loadFixtureScript(page(other), file)
    assert.notEqual(next, url)
    const body = async src => {
      const [response] = await once(get(src, { agent: false }), 'response')
      let data = ''
      for await (const chunk of response) data += chunk
      return data
    }
    assert.equal(await body(url), 'initial')
    assert.equal(await body(next), 'fresh')
    first.emit('disconnected')
    await assert.rejects(body(url))
  } finally {
    first.emit('disconnected')
    other.emit('disconnected')
    await rm(dir, { recursive: true, force: true })
  }
})

test('PDF 浏览器夹具独立构建，不能覆盖并行真宿主正在读取的双产物', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'vsidian-browser-pdf-'))
  try {
    const { ensurePdfArtifacts } = await import('./runtime.mjs')
    await mkdir(path.join(root, 'src/webview'), { recursive: true })
    await mkdir(path.join(root, 'out/webview'), { recursive: true })
    const names = ['pdfMain', 'pdfWorker']
    for (const name of names) {
      await writeFile(path.join(root, 'src/webview', name + 'Entry.ts'), `console.log("${name}")`)
      await writeFile(path.join(root, 'out/webview', name + '.js'), 'host')
    }
    const result = await ensurePdfArtifacts(root)
    for (const name of names) {
      assert.equal(await readFile(path.join(root, 'out/webview', name + '.js'), 'utf8'), 'host')
      assert.match(result[name + 'Js'].toString(), new RegExp(name))
    }
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('有限并行继续收集失败，输出、退出码与场景耗时写入报告', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'vsidian-browser-runner-'))
  try {
    const events = path.join(dir, 'events.jsonl')
    const suites = await Promise.all([0, 1, 2].map(async (id) => {
      const script = path.join(dir, `suite-${id}.mjs`)
      await writeFile(script, `import { appendFileSync, readFileSync } from 'node:fs';
        const report = JSON.parse(readFileSync(${JSON.stringify(path.join(dir, 'report/report.json'))}, 'utf8'));
        if (!report.suites.some(s => s?.name === 'suite-${id}' && s.status === 'running')) throw new Error('未写入运行中报告');
        const emit = kind => appendFileSync(${JSON.stringify(events)}, JSON.stringify({kind,id:${id}})+'\\n');
        emit('start'); console.log('stdout-${id}'); console.error('stderr-${id}');
        await new Promise(r => setTimeout(r, 150));
        appendFileSync(process.env.VSIDIAN_BROWSER_PHASES, JSON.stringify({
          kind:'scenario',name:'场景 | ${id}',durationMs:${[71, 122, 91][id]},status:'${id === 1 ? 'failed' : 'passed'}',
        })+'\\n');
        emit('end'); process.exitCode = ${id === 1 ? 7 : 0};`)
      return { name: `suite-${id}`, script }
    }))
    const reportDir = path.join(dir, 'report')
    const report = await runSuites({ suites, workers: 2, reportDir, root: dir, timeoutMs: 5000 })
    assert.equal(report.exitCode, 1)
    assert.deepEqual(report.suites.map(s => s.exitCode), [0, 7, 0])
    assert.ok(report.durationMs > 0)
    let active = 0, peak = 0
    for (const event of (await readFile(events, 'utf8')).trim().split('\n').map(JSON.parse)) {
      active += event.kind === 'start' ? 1 : -1
      peak = Math.max(peak, active)
    }
    assert.equal(peak, 2)
    assert.equal(active, 0)
    for (const suite of report.suites) {
      const log = await readFile(suite.logPath, 'utf8')
      assert.match(log, /stdout-/)
      assert.match(log, /stderr-/)
      assert.match(log, /EXIT=/)
      assert.ok(suite.durationMs > 0)
    }
    assert.deepEqual(JSON.parse(await readFile(path.join(reportDir, 'report.json'), 'utf8')), report)
    assert.deepEqual(report.builds, { requests: 0, cacheHits: 0, buildMs: 0, waitMs: 0 })
    const markdown = await readFile(path.join(reportDir, 'report.md'), 'utf8')
    const scenarioRows = markdown.split('\n').filter(line => line.includes('场景 \\|'))
    assert.deepEqual(scenarioRows, [
      '| suite-1 | 场景 \\| 1 | failed | 0.12 |',
      '| suite-2 | 场景 \\| 2 | passed | 0.09 |',
      '| suite-0 | 场景 \\| 0 | passed | 0.07 |',
    ])
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('超时脚本标记失败并释放名额，后续脚本照常执行', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'vsidian-browser-timeout-'))
  try {
    const hang = path.join(dir, 'hang.mjs'), pass = path.join(dir, 'pass.mjs')
    await writeFile(hang, 'setInterval(() => {}, 1000)')
    await writeFile(pass, 'console.log("after-timeout")')
    const report = await runSuites({ suites: [{ name: 'hang', script: hang }, { name: 'pass', script: pass }],
      workers: 1, reportDir: path.join(dir, 'report'), root: dir, timeoutMs: 1000 })
    assert.equal(report.exitCode, 1)
    assert.equal(report.suites[0].timedOut, true)
    assert.equal(report.suites[0].status, 'failed')
    assert.equal(report.suites[1].status, 'passed')
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('取消时停止当前进程树，不再启动排队套件，并保留取消报告', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'vsidian-browser-abort-'))
  try {
    const script = path.join(dir, 'hang.mjs')
    await writeFile(script, 'setInterval(() => {}, 1000)')
    const abort = new AbortController()
    const timer = setTimeout(() => abort.abort(), 200)
    const report = await runSuites({ suites: [{ name: 'active', script }, { name: 'queued', script }],
      workers: 1, reportDir: path.join(dir, 'report'), root: dir, timeoutMs: 600, signal: abort.signal })
    clearTimeout(timer)
    assert.equal(report.exitCode, 130)
    assert.deepEqual(report.suites.map(s => s.status), ['cancelled', 'skipped'])
  } finally { await rm(dir, { recursive: true, force: true }) }
})

test('子进程通过运行器共享构建，并在报告中区分构建与缓存命中', async () => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'vsidian-browser-ipc-'))
  try {
    const entry = path.join(dir, 'entry.js'), outfile = path.join(dir, 'bundle.js')
    await writeFile(entry, 'console.log("shared-output")')
    const runtime = new URL('./runtime.mjs', import.meta.url).href
    const suites = await Promise.all([0, 1].map(async id => {
      const script = path.join(dir, `suite-${id}.mjs`)
      await writeFile(script, `import { build } from ${JSON.stringify(runtime)};
        await build(${JSON.stringify({ entryPoints: [entry], outfile, bundle: true })});
        await import(${JSON.stringify(pathToFileURL(outfile).href)});`)
      return { name: `suite-${id}`, script }
    }))
    const report = await runSuites({ suites, workers: 2, reportDir: path.join(dir, 'report'), root: dir })
    assert.equal(report.exitCode, 0)
    const builds = report.suites.flatMap(s => s.phases ?? []).filter(p => p.kind === 'build')
    assert.equal(builds.length, 2)
    assert.equal(builds.filter(p => p.cacheHit).length, 1)
    assert.ok(builds.every(p => p.durationMs >= 0 && p.buildMs >= 0 && p.waitMs >= 0))
  } finally { await rm(dir, { recursive: true, force: true }) }
})
