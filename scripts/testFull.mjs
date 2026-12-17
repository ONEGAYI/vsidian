// 本地全量：复用现有入口，只有宿主两项直接使用本轮 compile 的产物。
import { spawn } from 'node:child_process'
import { closeSync, copyFileSync, mkdirSync, mkdtempSync, openSync, readFileSync, writeFileSync } from 'node:fs'
import { availableParallelism, freemem } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))

export async function runFull(run, cpus = availableParallelism(), platform = process.platform, memory = freemem) {
  let failed = false
  async function step(name, command, env = {}) {
    const ok = await run(name, command, env) === 0
    if (!ok) failed = true
    return ok
  }
  const npm = (name, script) => step(name, ['npm', script])
  if (!await npm('compile', 'compile:build')) return 1

  // 全量类型检查不复用旧结果。保留 Vitest 按文件隔离，为 Node 和 tsc 留出并发空间。
  // 每个阶段启动前重新采样。单测与 Node 共享预算；重负载按一对宿主和浏览器计。
  const slots = gib => Math.max(1, Math.floor(memory() / (gib * 2 ** 30)))
  async function unitTests() {
    let node = ['npm', 'test:unit:node']
    if (platform === 'win32') {
      // 真实 PowerShell 进程树回收有 2.5 秒硬上限，避免与大批 worker 启动争抢 CPU。
      const { scripts } = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'))
      const [tool, flag, ...files] = scripts['test:unit:node'].split(/\s+/)
      const host = 'test/integration/testHost.test.mjs'
      if (tool !== 'node' || flag !== '--test' || !files.includes(host)) throw Error('Node 契约清单已变更')
      await step('hostContract', [tool, flag, host])
      node = [tool, flag, ...files.filter(file => file !== host)]
    }
    const unitWorkers = Math.min(slots(1), Math.max(1, Math.floor(cpus * 0.625)))
    await Promise.all([
      step('node', node),
      step('unit', ['npm', 'test:unit:vitest', '--', '--maxWorkers=' + unitWorkers]),
    ])
  }
  await Promise.all([
    unitTests(),
    step('types', ['node', 'node_modules/typescript/bin/tsc', '--noEmit']),
    npm('tree', 'check:tree'), npm('docs', 'check:docs'),
    npm('styleBaseline', 'check:stylecontract:baseline').then(ok => ok && npm('style', 'check:stylecontract')),
    npm('apiBaseline', 'check:addonapi:baseline').then(ok => ok && npm('api', 'check:addoncompat')),
  ])

  await step('isolated', ['node', 'test/integration/runTest.mjs'], {
    VSIDIAN_TEST_GROUP: 'all', VSIDIAN_ITEST_SHARDS: '1', VSIDIAN_TEST_FULL_PHASE: 'isolated',
  })
  const workers = Math.min(6, slots(2), Math.max(1, Math.floor(cpus * 3 / 8)))
  async function hosts() {
    await step('integration', ['node', 'test/integration/runTest.mjs'], {
      VSIDIAN_TEST_GROUP: 'all',
      VSIDIAN_TEST_FULL_PHASE: 'parallel',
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

// 只核对本地 all 组。不能用零退出码代替完整性：每片计划与三种记录逐名对齐，
// 分片之间互斥，总数还须等于每个宿主看到的用例总表长度。
export function verifyCoverage(reports) {
  const names = new Set()
  let total
  for (const report of reports) {
    const plan = report.match(/\[集成测试\] 执行 (\d+)\/(\d+) 项（分组 all）/)
    if (!plan || !Number(plan[1])) throw Error('分片计划不完整')
    total ??= Number(plan[2])
    if (total !== Number(plan[2])) throw Error('分片用例总数不一致')
    const starts = [...report.matchAll(/\[集成测试\]\[START\] (.+)/g)].map(m => m[1])
    const passes = [...report.matchAll(/\[集成测试\]\[PASS\] (.+)/g)].map(m => m[1])
    const times = [...report.matchAll(/\[集成测试\]\[TIME\] \d+ms (.+)/g)].map(m => m[1])
    if (starts.length !== Number(plan[1]) || starts.length !== passes.length || starts.length !== times.length ||
        starts.some((name, i) => name !== passes[i] || name !== times[i])) throw Error('分片终态不完整')
    for (const name of starts) {
      if (names.has(name)) throw Error('重复执行：' + name)
      names.add(name)
    }
  }
  if (names.size !== total) throw Error(`全量不完整：${names.size}/${total}`)
  return [...names]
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
    if (/^VSIDIAN_TEST_(CASES|GROUP|FULL_PHASE|SHARD|SHARD_STRATEGY|BROWSER_GROUP|MINIMAP_.*)$/.test(key)) delete env[key]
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
      if (name === 'isolated' || name === 'integration' || name === 'appearance') {
        const shards = Number(overrides.VSIDIAN_ITEST_SHARDS ?? 1)
        const solo = path.join(dir, 'integration-isolated.log')
        const reports = name === 'integration' ? [solo] : []
        for (let i = 1; i <= shards; i++) {
          const file = name === 'appearance' ? 'text-appearance.log'
            : 'integration-dev' + (shards === 1 ? '' : '-s' + i) + '.log'
          const archived = name === 'isolated' ? solo : path.join(dir, file)
          copyFileSync(path.join(root, '.vscode-test', file), archived)
          reports.push(archived)
        }
        if (name === 'integration' && step.exitCode === 0) {
          const names = verifyCoverage(reports.map(file => readFileSync(file, 'utf8')))
          step.cases = names.length
          writeFileSync(path.join(dir, 'integration-cases.json'), JSON.stringify(names, null, 2) + '\n')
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
