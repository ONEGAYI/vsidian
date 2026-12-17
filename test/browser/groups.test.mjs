// 浏览器测试分组契约（仿集成第五敏感组，2026-10-14）：钉住分组环境变量
// 语义、敏感名单内容、名单与 run.mjs 全量清单不失配，以及 run.mjs/ci.yml
// 的接线在场。名单与维护口径的正文见 docs/specs/integration-test-groups.md
// 「浏览器测试分组」节；历史证据在 #446（条目 9），新增未定性失败跟踪在 #552。
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parse } from 'yaml'
import { BROWSER_SENSITIVE_SUITES, parseBrowserGroupEnv, selectBrowserSuites } from './groups.mjs'
import { selectDurationShard } from '../shardPlan.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

test('分组环境变量只接受 all/core/sensitive，缺省 all（本地默认全量不变）', () => {
  assert.equal(parseBrowserGroupEnv(undefined), 'all')
  assert.equal(parseBrowserGroupEnv(''), 'all')
  assert.equal(parseBrowserGroupEnv('all'), 'all')
  assert.equal(parseBrowserGroupEnv('core'), 'core')
  assert.equal(parseBrowserGroupEnv('sensitive'), 'sensitive')
  assert.throws(() => parseBrowserGroupEnv('cor'), /VSIDIAN_TEST_BROWSER_GROUP/)
  assert.throws(() => parseBrowserGroupEnv('SENSITIVE'), /VSIDIAN_TEST_BROWSER_GROUP/)
})

test('组别过滤保持文档序：core 排除敏感、sensitive 只留敏感', () => {
  const names = ['alpha', 'tableCaret', 'beta', 'addonT10Commands', 'addonRendererTakeover', 'tableInput']
  assert.deepEqual(selectBrowserSuites(names, names, 'all'), names)
  assert.deepEqual(selectBrowserSuites(names, names, 'core'), ['alpha', 'tableCaret', 'beta', 'tableInput'])
  assert.deepEqual(selectBrowserSuites(names, names, 'sensitive'),
    ['addonT10Commands', 'addonRendererTakeover'])
})

test('敏感名单引用全量清单之外的套件时立即失败（任意组别，防拼写漂移）', () => {
  assert.throws(() => selectBrowserSuites(['alpha'], ['alpha'], 'all'), /未知套件/)
  assert.throws(() => selectBrowserSuites(['alpha'], ['alpha'], 'core'), /未知套件/)
  assert.throws(() => selectBrowserSuites(['tableCaret'], ['tableCaret'], 'sensitive'), /未知套件/)
})

test('定向 --suite 与组别取交集，空集报错（不静默跑空）', () => {
  const names = ['alpha', 'tableCaret', 'beta', 'addonT10Commands', 'addonRendererTakeover', 'tableInput']
  assert.deepEqual(selectBrowserSuites(names, ['tableCaret'], 'core'), ['tableCaret'])
  assert.deepEqual(selectBrowserSuites(names, ['tableInput'], 'core'), ['tableInput'])
  assert.deepEqual(selectBrowserSuites(names, ['alpha'], 'all'), ['alpha'])
  assert.deepEqual(selectBrowserSuites(names, ['beta', 'alpha'], 'core'), ['beta', 'alpha'])
  assert.throws(() => selectBrowserSuites(names, ['tableCaret'], 'sensitive'), /交集为空/)
})

test('按耗时分片时先隔离敏感组、拆开表格回归，两个分片并集恰好覆盖 core', () => {
  const names = ['tableInput', 'tableCaret', 'hoverPdf', 'addonT10Commands', 'newSuite', 'addonRendererTakeover']
  const first = selectBrowserSuites(names, names, 'core', { index: 1, total: 2 })
  const second = selectBrowserSuites(names, names, 'core', { index: 2, total: 2 })
  assert.deepEqual([...first, ...second].sort(), [
    'hoverPdf', 'newSuite', 'tableCaret-code-card', 'tableCaret-input',
    'tableCaret-mermaid', 'tableCaret-selection', 'tableInput',
  ])
  assert.deepEqual(selectBrowserSuites(names, ['tableCaret'], 'core'), ['tableCaret'])
  assert.deepEqual(selectBrowserSuites(names, names, 'sensitive'), ['addonT10Commands', 'addonRendererTakeover'])
})

test('按时长将重项优先放到预计最轻的分片，未知项仍入列', () => {
  const names = ['new', 'small', 'long', 'medium', 'second']
  const profile = { defaultMs: 2, byName: { long: 9, second: 8, medium: 4, small: 2.5 } }
  assert.deepEqual(selectDurationShard(names, profile, { index: 1, total: 2 }), ['long', 'small', 'new'])
  assert.deepEqual(selectDurationShard(names, profile, { index: 2, total: 2 }), ['second', 'medium'])
})

test('当前敏感名单保留两个未归因附加组件套件，tableCaret/tableInput 恢复 core（#552）', () => {
  assert.deepEqual(BROWSER_SENSITIVE_SUITES, ['addonT10Commands', 'addonRendererTakeover'])
})

test('真实全量清单包含全部敏感套件（run.mjs 的 names 与名单不失配）', async () => {
  const source = await readFile(path.join(root, 'test/browser/run.mjs'), 'utf8')
  const namesMatch = source.replace(/^[ \t]*\/\/.*$/gm, '').match(/const names = \[([\s\S]*?)\]/)
  assert.ok(namesMatch, 'run.mjs 应保留 names 数组字面量')
  const listed = new Set([...namesMatch[1].matchAll(/'([^']+)'/g)].map(match => match[1]))
  for (const name of BROWSER_SENSITIVE_SUITES) {
    assert.ok(listed.has(name), `run.mjs names 缺敏感套件 ${name}`)
  }
  assert.ok(listed.has('gitGutter'), 'Git 装订线绘制套件须登记在 run.mjs')
  assert.deepEqual(selectBrowserSuites([...listed], ['gitGutter'], 'core'), ['gitGutter'])
  const names = [...listed]
  const expected = names.filter(n => !BROWSER_SENSITIVE_SUITES.includes(n))
    .flatMap(n => n === 'tableCaret'
      ? ['tableCaret-input', 'tableCaret-mermaid', 'tableCaret-selection', 'tableCaret-code-card'] : [n])
  for (const total of [4, 6]) {
    const tasks = Array.from({ length: total }, (_, i) =>
      selectBrowserSuites(names, names, 'core', { index: i + 1, total }))
    assert.ok(tasks.every(slice => slice.length > 0))
    assert.deepEqual(tasks.flat().sort(), expected.sort())
  }
})

test('CI 浏览器六片和独立万行计时均须通过 browser 汇总，敏感组独立', async () => {
  const runSource = await readFile(path.join(root, 'test/browser/run.mjs'), 'utf8')
  assert.match(runSource, /VSIDIAN_TEST_BROWSER_GROUP/)
  assert.match(runSource, /selectBrowserSuites/)
  const { jobs } = parse(await readFile(path.join(root, '.github/workflows/ci.yml'), 'utf8'))
  assert.deepEqual(jobs.browser.needs, ['changes', 'browser_shard', 'browser_minimap_perf'])
  assert.equal(jobs.browser.name, 'browser')
  assert.equal(jobs.browser.steps[0].env.SHARD_RESULT, '${{ needs.browser_shard.result }}')
  assert.equal(jobs.browser.steps[0].env.MINIMAP_PERF_RESULT, '${{ needs.browser_minimap_perf.result }}')
  assert.equal(jobs.browser.steps[0].run, 'test "$SHARD_RESULT" = success && test "$MINIMAP_PERF_RESULT" = success')
  assert.equal(jobs.browser['continue-on-error'], undefined)
  const core = jobs.browser_shard
  const perf = jobs.browser_minimap_perf
  assert.deepEqual(perf.needs, ['changes', 'docs-guard'])
  assert.equal(perf['runs-on'], core['runs-on'])
  const missing = Object.keys(jobs.changes.outputs).map(key => "needs.changes.outputs." + key + " == ''").join(' || ')
  assert.equal(perf.if, "${{ !cancelled() && (needs.changes.result != 'success' || "
    + missing + " || needs.changes.outputs.run-browser != 'false') }}")
  assert.equal(jobs.browser.if, perf.if)
  assert.equal(core.if, perf.if)
  assert.equal(perf['continue-on-error'], undefined)
  assert.equal(perf.strategy, undefined)
  assert.deepEqual(perf.container, core.container)
  const timing = perf.steps.find(step => step.env?.VSIDIAN_TEST_MINIMAP_TYPING_PERF === '1')
  assert.equal(timing.run, 'npm run test:browser -- --suite=minimap --workers=1')
  assert.equal(timing.if, undefined)
  assert.equal(timing['continue-on-error'], undefined)
  const perfUpload = perf.steps.find(step => step.uses?.startsWith('actions/upload-artifact@'))
  assert.equal(perfUpload.if, '${{ always() }}')
  assert.equal(perfUpload.with.name, 'browser-minimap-perf-a${{ github.run_attempt }}')
  assert.match(perfUpload.with.path, /\*\.log/)
  assert.deepEqual(core.strategy.matrix.shard, [1, 2, 3, 4, 5, 6])
  assert.equal(core.strategy['fail-fast'], false)
  const sensitive = jobs['browser-sensitive']
  assert.equal(sensitive.if, perf.if)
  assert.equal(sensitive['continue-on-error'], undefined)
  assert.deepEqual(sensitive.container, core.container)
  const lock = JSON.parse(await readFile(path.join(root, 'package-lock.json'), 'utf8'))
  const version = lock.packages['node_modules/playwright'].version
  assert.equal(core.container.image.split('@')[0], `mcr.microsoft.com/playwright:v${version}-noble`)
  assert.match(core.container.image, /@sha256:[a-f0-9]{64}$/)
  for (const [job, group, command, artifact] of [
    [core, 'core', 'npm run test:browser -- "--shard=${{ matrix.shard }}/6"', 'browser-core-s${{ matrix.shard }}-a${{ github.run_attempt }}'],
    [sensitive, 'sensitive', 'npm run test:browser -- --workers=1', 'browser-sensitive-reports-a${{ github.run_attempt }}'],
  ]) {
    assert.deepEqual(job.needs, job === core ? 'changes' : ['changes', 'docs-guard'])
    const step = job.steps.find(({ env }) => env?.VSIDIAN_TEST_BROWSER_GROUP === group)
    assert.equal(step.run, command)
    assert.ok(job.steps.every(step => !/playwright install/.test(step.run ?? '')), '容器里不再在线安装 Chromium 或系统依赖')
    const upload = job.steps.find(step => step.uses?.startsWith('actions/upload-artifact@'))
    assert.equal(upload.if, '${{ always() }}')
    assert.equal(upload.with.name, artifact)
    assert.match(upload.with.path, /\*\.phases\.jsonl/)
  }
})
