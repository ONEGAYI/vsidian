import assert from 'node:assert/strict'
import test from 'node:test'
import { runFull } from '../scripts/testFull.mjs'
import { BROWSER_SENSITIVE_SUITES } from './browser/groups.mjs'

test('全量只构建一次；并行运行真实宿主和浏览器；不调度空敏感组，万行计时独占', async () => {
  const started = []
  const active = new Set()
  const overlaps = []
  const result = await runFull(async (name, command, env) => {
    started.push({ name, command, env })
    for (const other of active) overlaps.push([other, name])
    active.add(name)
    await new Promise(resolve => setImmediate(resolve))
    active.delete(name)
    return 0
  }, 16, 'linux', () => 16 * 2 ** 30)
  assert.equal(result, 0)
  assert.deepEqual(started.map(s => s.name).sort(), [
    'compile', 'tree', 'docs', 'styleBaseline', 'style', 'apiBaseline', 'api',
    'unit', 'node', 'types', 'isolated', 'integration', 'appearance', 'browser', 'typing',
  ].sort())
  const step = name => started.find(s => s.name === name)
  const before = (a, b) => assert.ok(started.indexOf(step(a)) < started.indexOf(step(b)))
  assert.deepEqual(started[0].command, ['npm', 'compile:build'])
  assert.deepEqual(step('unit').command, ['npm', 'test:unit:vitest', '--', '--maxWorkers=10'])
  assert.deepEqual(step('node').command, ['npm', 'test:unit:node'])
  assert.deepEqual(step('types').command, ['node', 'node_modules/typescript/bin/tsc', '--noEmit'])
  assert.ok(overlaps.some(pair => pair.includes('unit') && pair.includes('node')))
  assert.ok(overlaps.some(pair => pair.includes('unit') && pair.includes('types')))
  assert.deepEqual(step('integration').command, ['node', 'test/integration/runTest.mjs'])
  assert.deepEqual(step('appearance').command, ['node', 'test/integration/runTextAppearance.mjs'])
  assert.deepEqual(step('isolated').command, step('integration').command)
  assert.deepEqual(step('isolated').env, {
    VSIDIAN_TEST_GROUP: 'all', VSIDIAN_ITEST_SHARDS: '1', VSIDIAN_TEST_FULL_PHASE: 'isolated',
  })
  assert.ok(!overlaps.some(pair => pair.includes('isolated')))
  before('isolated', 'integration')
  assert.deepEqual(step('integration').env, {
    VSIDIAN_TEST_FULL_PHASE: 'parallel',
    VSIDIAN_TEST_GROUP: 'all', VSIDIAN_ITEST_SHARDS: '6', VSIDIAN_TEST_SHARD_STRATEGY: 'duration',
  })
  assert.deepEqual(step('browser').command, ['npm', 'test:browser', '--', '--shard=1/1', '--workers=6'])
  assert.equal(step('browser').env.VSIDIAN_TEST_BROWSER_GROUP, 'core')
  assert.equal(step('typing').env.VSIDIAN_TEST_MINIMAP_TYPING_PERF, '1')
  assert.deepEqual(step('typing').command, ['npm', 'test:browser', '--', '--suite=minimap', '--workers=1'])
  before('styleBaseline', 'style')
  before('apiBaseline', 'api')
  before('unit', 'integration')
  before('integration', 'appearance')
  before('browser', 'typing')
  assert.ok(overlaps.some(pair => pair.includes('integration') && pair.includes('browser')))
  assert.ok(!overlaps.some(pair => pair.includes('typing') || pair.includes('compile')))
  assert.equal(started.at(-1).name, 'typing')
})

test('浏览器敏感名单非空时仍单独串行执行且保留失败', async t => {
  BROWSER_SENSITIVE_SUITES.push('fixture')
  t.after(() => BROWSER_SENSITIVE_SUITES.pop())
  const result = await runFull(async (name, command, env) => {
    if (name !== 'sensitive') return 0
    assert.deepEqual(command, ['npm', 'test:browser', '--', '--workers=1'])
    assert.equal(env.VSIDIAN_TEST_BROWSER_GROUP, 'sensitive')
    return 1
  }, 8, 'linux')
  assert.equal(result, 1)
})

test('内存有压力时降低并发，仍执行完整清单、真实计时与下载', async () => {
  const commands = new Map()
  const result = await runFull(async (name, command, env) => {
    commands.set(name, { command, env })
    return 0
  }, 16, 'win32', () => 6 * 2 ** 30)
  assert.equal(result, 0)
  assert.equal(commands.get('unit').command.at(-1), '--maxWorkers=6')
  assert.equal(commands.get('integration').env.VSIDIAN_ITEST_SHARDS, '3')
  assert.equal(commands.get('browser').command.at(-1), '--workers=3')
  assert.equal(commands.get('isolated').env.VSIDIAN_TEST_FULL_PHASE, 'isolated')
  assert.equal(commands.get('typing').env.VSIDIAN_TEST_MINIMAP_TYPING_PERF, '1')
})

test('Windows 计时契约先于重负载，按既有 Node 清单无重复、无遗漏，失败仍留红', async () => {
  const { readFileSync } = await import('node:fs')
  const { scripts } = JSON.parse(readFileSync('package.json', 'utf8'))
  const started = []
  let isolated = false
  const result = await runFull(async (name, command) => {
    started.push({ name, command })
    if (name === 'hostContract') {
      await new Promise(resolve => setImmediate(resolve))
      isolated = !started.some(s => ['node', 'unit', 'browser', 'integration'].includes(s.name))
      return 1
    }
    return 0
  }, 16, 'win32')
  assert.equal(isolated, true)
  assert.equal(result, 1)
  const host = started.find(s => s.name === 'hostContract').command
  const rest = started.find(s => s.name === 'node').command
  assert.deepEqual(host, ['node', '--test', 'test/integration/testHost.test.mjs'])
  assert.deepEqual(rest.slice(0, 2), ['node', '--test'])
  assert.deepEqual([...host.slice(2), ...rest.slice(2)].sort(),
    scripts['test:unit:node'].split(/\s+/).slice(2).sort())
})

test('全量不接受缺片、重复或缺失终态，即使进程退出 0', async () => {
  const { verifyCoverage } = await import('../scripts/testFull.mjs')
  const shard = name => [
    '[集成测试] 执行 1/2 项（分组 all）',
    '[集成测试][START] ' + name, '[集成测试][PASS] ' + name, '[集成测试][TIME] 50ms ' + name,
  ].join('\n')
  assert.deepEqual(verifyCoverage([shard('甲'), shard('乙')]), ['甲', '乙'])
  assert.throws(() => verifyCoverage([shard('甲')]), /不完整/)
  assert.throws(() => verifyCoverage([shard('甲'), shard('甲')]), /重复/)
  assert.throws(() => verifyCoverage([shard('甲'), shard('乙').replace('TIME', 'LOST')]), /不完整/)
  assert.throws(() => verifyCoverage([shard('甲'), shard('乙').replace('PASS', 'FAIL')]), /不完整/)
  assert.throws(() => verifyCoverage([shard('甲'), shard('乙').replace('1/2', '1/3')]), /不一致/)
})

test('失败不能被后续成功掩盖；基线不可信不运行依赖它的检查，构建失败不使用旧产物', async () => {
  for (const failed of ['compile', 'styleBaseline', 'apiBaseline', 'types', 'unit', 'node', 'isolated', 'integration', 'browser', 'typing']) {
    const seen = []
    const code = await runFull(async name => {
      seen.push(name)
      return failed === name ? 7 : 0
    }, 8)
    assert.notEqual(code, 0, failed)
    if (failed === 'compile') assert.deepEqual(seen, ['compile'])
    else {
      assert.ok(seen.includes('appearance') && seen.includes('browser') && seen.includes('typing'))
      assert.equal(seen.includes('style'), failed !== 'styleBaseline')
      assert.equal(seen.includes('api'), failed !== 'apiBaseline')
    }
  }
})
