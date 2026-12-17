import assert from 'node:assert/strict'
import test from 'node:test'
import { runFull } from '../scripts/testFull.mjs'

test('全量只构建一次；并行运行真实宿主和浏览器；敏感组串行、万行计时独占', async () => {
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
  }, 16)
  assert.equal(result, 0)
  assert.deepEqual(started.map(s => s.name).sort(), [
    'compile', 'tree', 'docs', 'styleBaseline', 'style', 'apiBaseline', 'api',
    'unit', 'integration', 'appearance', 'browser', 'sensitive', 'typing',
  ].sort())
  const step = name => started.find(s => s.name === name)
  const before = (a, b) => assert.ok(started.indexOf(step(a)) < started.indexOf(step(b)))
  assert.deepEqual(started[0].command, ['npm', 'compile'])
  assert.deepEqual(step('unit').command, ['npm', 'test:unit'])
  assert.deepEqual(step('integration').command, ['node', 'test/integration/runTest.mjs'])
  assert.deepEqual(step('appearance').command, ['node', 'test/integration/runTextAppearance.mjs'])
  assert.deepEqual(step('integration').env, {
    VSIDIAN_TEST_GROUP: 'all', VSIDIAN_ITEST_SHARDS: '4', VSIDIAN_TEST_SHARD_STRATEGY: 'duration',
  })
  assert.deepEqual(step('browser').command, ['npm', 'test:browser', '--', '--shard=1/1', '--workers=4'])
  assert.equal(step('browser').env.VSIDIAN_TEST_BROWSER_GROUP, 'core')
  assert.equal(step('sensitive').env.VSIDIAN_TEST_BROWSER_GROUP, 'sensitive')
  assert.deepEqual(step('sensitive').command, ['npm', 'test:browser', '--', '--workers=1'])
  assert.equal(step('typing').env.VSIDIAN_TEST_MINIMAP_TYPING_PERF, '1')
  assert.deepEqual(step('typing').command, ['npm', 'test:browser', '--', '--suite=minimap', '--workers=1'])
  before('styleBaseline', 'style')
  before('apiBaseline', 'api')
  before('unit', 'integration')
  before('integration', 'appearance')
  before('browser', 'sensitive')
  assert.ok(overlaps.some(pair => pair.includes('integration') && pair.includes('browser')))
  assert.ok(!overlaps.some(pair => pair.includes('typing') || pair.includes('compile')))
  assert.equal(started.at(-1).name, 'typing')
})

test('失败不能被后续成功掩盖；基线不可信不运行依赖它的检查，构建失败不使用旧产物', async () => {
  for (const failed of ['compile', 'styleBaseline', 'apiBaseline', 'unit', 'integration', 'browser', 'sensitive', 'typing']) {
    const seen = []
    const code = await runFull(async name => {
      seen.push(name)
      return failed === name ? 7 : 0
    }, 8)
    assert.notEqual(code, 0, failed)
    if (failed === 'compile') assert.deepEqual(seen, ['compile'])
    else {
      assert.ok(seen.includes('appearance') && seen.includes('sensitive') && seen.includes('typing'))
      assert.equal(seen.includes('style'), failed !== 'styleBaseline')
      assert.equal(seen.includes('api'), failed !== 'apiBaseline')
    }
  }
})
