// 本地全量：复用现有入口，只有宿主两项直接使用本轮 compile 的产物。
import { spawn } from 'node:child_process'
import { closeSync, copyFileSync, mkdirSync, mkdtempSync, openSync, writeFileSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))

export async function runFull(run, cpus = availableParallelism()) {
  let failed = false
  async function step(name, command, env = {}) {
    const ok = await run(name, command, env) === 0
    if (!ok) failed = true
    return ok
  }
  const npm = (name, script) => step(name, ['npm', script])
  if (!await npm('compile', 'compile')) return 1

  // 保持契约先复验再检查。Vitest 自带文件级并发，不与图形宿主抢资源。
  await Promise.all([
    npm('unit', 'test:unit'), npm('tree', 'check:tree'), npm('docs', 'check:docs'),
    npm('styleBaseline', 'check:stylecontract:baseline').then(ok => ok && npm('style', 'check:stylecontract')),
    npm('apiBaseline', 'check:addonapi:baseline').then(ok => ok && npm('api', 'check:addoncompat')),
  ])

  const workers = Math.min(4, Math.max(1, Math.floor(cpus / 4)))
  async function hosts() {
    await step('integration', ['node', 'test/integration/runTest.mjs'], {
      VSIDIAN_TEST_GROUP: 'all',
      VSIDIAN_ITEST_SHARDS: String(workers),
      ...(workers > 1 ? { VSIDIAN_TEST_SHARD_STRATEGY: 'duration' } : {}),
    })
    await step('appearance', ['node', 'test/integration/runTextAppearance.mjs'])
  }
  async function browsers() {
    // 1/1 包含所有 core，并将 tableCaret 拆成与 CI 相同的四个独立任务。
    await step('browser', ['npm', 'test:browser', '--', '--shard=1/1', '--workers=' + workers],
      { VSIDIAN_TEST_BROWSER_GROUP: 'core' })
    await step('sensitive', ['npm', 'test:browser', '--', '--workers=1'],
      { VSIDIAN_TEST_BROWSER_GROUP: 'sensitive' })
  }
  if (cpus >= 8) await Promise.all([hosts(), browsers()])
  else {
    await hosts()
    await browsers()
  }
  await step('typing', ['npm', 'test:browser', '--', '--suite=minimap', '--workers=1'],
    { VSIDIAN_TEST_MINIMAP_TYPING_PERF: '1' })
  return failed ? 1 : 0
}

function launch(args, env, fd) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, { cwd: root, windowsHide: true, env, stdio: ['ignore', fd, fd] })
    child.once('error', reject)
    child.once('close', code => resolve(code ?? 1))
  })
}

async function main() {
  const npm = process.env.npm_execpath
  if (!npm) throw Error('请通过 npm run test:full 启动。')
  const env = { ...process.env }
  // 不能继承上次调试的筛选、单片或 minimap 专项；宿主路径、桌面和浏览器通道照常生效。
  for (const key of Object.keys(env)) {
    if (/^VSIDIAN_TEST_(CASES|GROUP|SHARD|SHARD_STRATEGY|BROWSER_GROUP|MINIMAP_.*)$/.test(key)) delete env[key]
  }
  const logs = path.join(root, 'logs')
  mkdirSync(logs, { recursive: true })
  const dir = mkdtempSync(path.join(logs, 'full-'))
  console.log('全量报告：' + dir)
  const start = performance.now()
  const elapsed = () => Math.round(performance.now() - start)
  const report = { startedAt: new Date().toISOString(), platform: process.platform, node: process.version,
    cpus: availableParallelism(), steps: [], durationMs: 0, exitCode: null }
  function save() {
    report.durationMs = elapsed()
    writeFileSync(path.join(dir, 'report.json'), JSON.stringify(report, null, 2) + '\n')
  }
  report.exitCode = await runFull(async (name, command, overrides) => {
    const step = { name, command, overrides, startMs: elapsed(), exitCode: null }
    report.steps.push(step)
    save()
    console.log('[开始] ' + name)
    const [tool, ...rest] = command
    const args = tool === 'npm' ? [npm, 'run', ...rest] : rest
    const fd = openSync(path.join(dir, name + '.log'), 'w')
    try {
      step.exitCode = await launch(args, { ...env, ...overrides }, fd)
      if (name === 'integration' || name === 'appearance') {
        const shards = Number(overrides.VSIDIAN_ITEST_SHARDS ?? 1)
        for (let i = 1; i <= shards; i++) {
          const file = name === 'appearance' ? 'text-appearance.log'
            : 'integration-dev' + (shards === 1 ? '' : '-s' + i) + '.log'
          copyFileSync(path.join(root, '.vscode-test', file), path.join(dir, file))
        }
      }
    } catch (error) {
      step.exitCode = 1
      console.error(name, error)
      writeFileSync(fd, String(error) + '\n')
    } finally {
      step.durationMs = elapsed() - step.startMs
      writeFileSync(fd, '\nEXIT=' + step.exitCode + '\n')
      closeSync(fd)
      save()
    }
    console.log('[' + (step.exitCode === 0 ? '通过' : '失败') + '] ' + name + ' ' + (step.durationMs / 1000).toFixed(1) + 's')
    return step.exitCode
  }, report.cpus)
  save()
  console.log('总墙钟 ' + (report.durationMs / 1000).toFixed(1) + 's；EXIT=' + report.exitCode)
  process.exitCode = report.exitCode
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main()
