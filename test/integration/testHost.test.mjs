import assert from 'node:assert/strict'
import childProcess, { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { Readable } from 'node:stream'
import { gzipSync } from 'node:zlib'
import { SilentReporter } from '@vscode/test-electron'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import test from 'node:test'
import { verifyHostShard, buildTestHostArgs, cleanupTestDirs, createPortableShardHost, downloadAndUnzipVSCode, evaluateHostReport, resolveTestHostMode, runTestHost, writeTestWorkspaceFile } from './testHost.mjs'

test('矩阵内复用构建，12 个分片不重不漏，双宿主独立 X 显示并保留启动参数', async () => {
  const { planIntegrationHost } = await import('./testHost.mjs')
  const args = ['--disable-gpu', '/fixture with spaces']
  const plan = (slot, batch, os = 'linux') => planIntegrationHost('/bin/code', args, slot, 2, batch, os)
  const shards = []
  for (let job = 1; job <= 6; job++) {
    const hosts = [1, 2].map(slot => plan(slot, job + '/6'))
    assert.notEqual(hosts[0].args[2], hosts[1].args[2])
    for (const host of hosts) {
      assert.equal(host.executable, 'xvfb-run')
      assert.deepEqual(host.args.slice(0, 2), ['-a', '-n'])
      assert.match(host.args[2], /^\d+$/)
      assert.deepEqual(host.args.slice(3), ['--', '/bin/code', ...args])
      shards.push(host.shard)
    }
  }
  assert.deepEqual(shards, Array.from({ length: 12 }, (_, i) => (i + 1) + '/12'))
  assert.throws(() => plan(1, '0/6'), /越界/)
  assert.throws(() => plan(2, '1/6', 'win32'), /Linux/)
  assert.deepEqual(plan(2, undefined, 'win32'), { executable: '/bin/code', args, shard: '2/2' })
  assert.deepEqual(planIntegrationHost('code', args, 1, 1), { executable: 'code', args })
})

test('CI 批次隔离两次宿主运行，前片异常仍跑后片；本地显式分片继续并行', async () => {
  const { settleIntegrationHosts } = await import('./testHost.mjs')
  const error = new Error('first host')
  const run = async (batch) => {
    const order = []
    const results = await settleIntegrationHosts(batch, [
      async () => {
        order.push('first')
        await Promise.resolve()
        order.push('first failed')
        throw error
      },
      async () => { order.push('second'); return 0 },
    ])
    assert.deepEqual(results, [{ status: 'rejected', reason: error }, { status: 'fulfilled', value: 0 }])
    return order
  }
  assert.deepEqual(await run('2/6'), ['first', 'first failed', 'second'])
  assert.deepEqual(await run(undefined), ['first', 'second', 'first failed'])
  for (const code of [130, 143]) {
    let launched = false
    await assert.rejects(settleIntegrationHosts('2/6', [
      async () => code,
      async () => { launched = true; return 0 },
    ]), /中断/)
    assert.equal(launched, false)
  }
})

test('批次宿主核对分片编号及完整终态，零退出码也不接受漏项、错片或重复', async () => {
  const summary = '[集成测试] 执行 1/530 项（分组 core）（分片 1/12，按耗时，本片 1 项）'
  const records = ['[START] 甲', '[PASS] 甲', '[TIME] 10ms 甲'].map(s => '[集成测试]' + s).join('\n')
  const check = (head, text) => verifyHostShard(head + '\n' + text, 'core', '1/12')
  assert.deepEqual(check(summary, records).names, ['甲'])
  for (const marker of ['SKIP', 'FAIL']) {
    assert.throws(() => check(summary, '[集成测试][' + marker + '] 甲\n' + records), /终态/)
  }
  assert.throws(() => check(summary.replace('1/12', '11/12'), records), /计划/)
  assert.throws(() => check(summary, records.replace('[PASS]', '[FAIL]')), /终态/)
  assert.throws(() => check(summary.replace('1/530', '2/530'), records + '\n' + records), /重复/)
})

const here = path.dirname(fileURLToPath(import.meta.url))

test('必需集成检查按独立清单核对十二片，部分重跑只采用各批次最新报告', (t) => {
  const root = mkdtempSync(path.join(tmpdir(), 'vsidian-core-reports-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const names = Array.from({ length: 12 }, (_, i) => '用例' + (i + 1))
  const report = (shard, name) => [
    `[集成测试] 执行 1/13 项（分组 core）（分片 ${shard}/12，按耗时，本片 1 项）`,
    `[集成测试][START] ${name}`, `[集成测试][PASS] ${name}`, `[集成测试][TIME] 10ms ${name}`,
  ].join('\n')
  const batch = (index, attempt, plan = names) => {
    const dir = path.join(root, `integration-core-s${index}-a${attempt}`)
    mkdirSync(dir)
    writeFileSync(path.join(dir, 'integration-core-plan.json'), JSON.stringify({ total: 13, names: plan }))
    for (const slot of [1, 2]) {
      const shard = (index - 1) * 2 + slot
      writeFileSync(path.join(dir, `integration-dev-s${slot}.log`), report(shard, names[shard - 1]))
    }
    return path.join(dir, 'integration-dev-s2.log')
  }
  const check = () => childProcess.spawnSync(process.execPath, [path.join(here, 'verifyCoreReports.mjs'), root], { encoding: 'utf8' })
  const fails = pattern => {
    const result = check()
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, pattern)
  }
  for (let index = 1; index <= 5; index++) batch(index, 1)
  fails(/缺少批次 6/)
  const last = batch(6, 1)
  const duplicate = report(12, '用例11')
  // R1：编号正确、片内终态齐全，只有跨片核对才能发现重复和遗漏。
  assert.deepEqual(verifyHostShard(duplicate, 'core', '12/12').names, ['用例11'])
  writeFileSync(last, duplicate)
  fails(/重复.*用例11/)
  writeFileSync(last, report(12, '清单外'))
  fails(/缺少.*用例12.*清单外/)
  writeFileSync(last, report(11, '用例12'))
  fails(/编号不符/)
  const latest = batch(6, 10)
  const passed = check()
  assert.equal(passed.status, 0, passed.stderr)
  assert.match(passed.stdout, /12 片.*12 条/)
  rmSync(latest)
  fails(/integration-dev-s2.log/)
  batch(6, 11, [...names.slice(0, -1), '清单外'])
  fails(/清单不一致/)
})

// 用户显式选择前台模式（如 SSH / 服务会话等无交互桌面的 Windows 环境，
// CreateDesktop 无法工作）时跳过独立桌面专项——与集成启动器的模式开关
// （VSIDIAN_TEST_HOST_MODE）同一语义，保证 npm run test:unit 有逃生门。
const skipDesktop = process.platform !== 'win32' || process.env.VSIDIAN_TEST_HOST_MODE === 'foreground'

// 探针及其子进程最长 4.5 秒后自行退出；失败的 RED 阶段也不会留下长驻进程。
const childProbeScript = 'require("node:fs").writeFileSync(process.argv[1], String(process.pid)); setTimeout(() => process.exit(0), 4500)'
const probeScript = [
  'const fs = require("node:fs")',
  'const { spawn } = require("node:child_process")',
  'fs.writeFileSync(process.argv[1], String(process.pid))',
  `spawn(process.execPath, ["-e", ${JSON.stringify(childProbeScript)}, process.argv[2]], { stdio: "ignore" })`,
  'setTimeout(() => process.exit(0), 4500)',
].join('; ')

function running(pid) {
  try { process.kill(pid, 0); return true } catch { return false }
}

async function waitUntil(check, timeoutMs = 3000, schedule = setTimeout) {
  const until = Date.now() + timeoutMs
  while (!check()) {
    if (Date.now() > until) throw new Error('等待探针进程状态变更超时')
    await new Promise((resolve) => schedule(resolve, 50))
  }
}

function stopProbePids(files) {
  for (const file of files) {
    if (!existsSync(file)) continue
    const pid = Number(readFileSync(file, 'utf8'))
    if (running(pid)) process.kill(pid)
  }
}

test('集成测试有两种运行路径共用的宿主启动器', () => {
  assert.equal(existsSync(path.join(here, 'testHost.mjs')), true)
  assert.equal(existsSync(path.join(here, 'hiddenDesktop.ps1')), true)
})

test('开发态、安装态与空窗口激活启动器都接入共用宿主启动器', () => {
  for (const launcher of ['runTest.mjs', 'runInstalled.mjs', 'runSettingsActivation.mjs']) {
    const source = readFileSync(path.join(here, launcher), 'utf8')
    assert.match(source, /from '\.\/testHost\.mjs'/)
    assert.match(source, /buildTestHostArgs\(/)
    assert.match(source, /runTestHost\(/)
  }
})

test('开发态和安装态都用相同参数集并隔离 profile', () => {
  const base = {
    workspaceDir: 'D:\\fixture',
    testsPath: 'D:\\suite\\index.js',
    extensionsDir: 'D:\\cache\\extensions',
    userDataDir: 'D:\\cache\\user-data',
  }
  const dev = buildTestHostArgs({ ...base, extensionPath: 'D:\\repo' })
  const installed = buildTestHostArgs({ ...base, extensionPath: 'D:\\installed' })
  assert.deepEqual(
    installed,
    dev.map((arg) => arg === '--extensionDevelopmentPath=D:\\repo'
      ? '--extensionDevelopmentPath=D:\\installed'
      : arg),
  )
  assert.ok(dev.includes('--extensionTestsPath=D:\\suite\\index.js'))
  assert.ok(dev.includes('--extensions-dir=D:\\cache\\extensions'))
  assert.ok(dev.includes('--user-data-dir=D:\\cache\\user-data'))
  assert.equal(dev.at(-1), 'D:\\fixture')
  assert.ok(buildTestHostArgs({ ...base, extensionPath: 'D:\\repo', disableExtensions: true }).includes('--disable-extensions'))
})

test('外置宿主首次使用空工作树也会创建便携根，空 Git 配置只传递键名', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'vsidian-external-host-'))
  try {
    const inherited = { GIT_CONFIG_VALUE_0: '', GIT_CONFIG_VALUE_1: 'non-empty', OTHER: '' }
    const shard = createPortableShardHost(path.join(dir, '.vscode-test'), 1, inherited)
    assert.ok(existsSync(shard.portableDir))
    assert.equal(shard.env.VSIDIAN_TEST_EMPTY_GIT_VALUES, 'GIT_CONFIG_VALUE_0')
    assert.equal(shard.env.GIT_CONFIG_VALUE_1, 'non-empty')
    assert.equal(inherited.VSIDIAN_TEST_EMPTY_GIT_VALUES, undefined)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('并行宿主共用程序但使用各自的便携数据目录与环境变量', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'vsidian-portable-shards-'))
  const inherited = { VSCODE_PORTABLE: 'inherited', MARKER: 'kept' }
  try {
    const first = createPortableShardHost(dir, 1, inherited)
    const second = createPortableShardHost(dir, 2, inherited)
    assert.notEqual(first.portableDir, second.portableDir)
    for (const shard of [first, second]) {
      assert.equal(existsSync(shard.portableDir), true, 'VSCode 启动前必须预建便携目录')
      assert.equal(shard.userDataDir, path.join(shard.portableDir, 'user-data'))
      assert.equal(shard.extensionsDir, path.join(shard.portableDir, 'extensions'))
      assert.equal(shard.env.VSCODE_PORTABLE, shard.portableDir)
      assert.equal(shard.env.MARKER, 'kept')
    }
    assert.equal(inherited.VSCODE_PORTABLE, 'inherited', '不得修改父进程环境')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('writeTestWorkspaceFile 生成单 folder 的 .code-workspace：multi-root 形态起步（#198 根增删不触发 reload）', () => {
  const writes = []
  const dir = path.join(tmpdir(), 'vsidian-wsfile', 'ws')
  const file = writeTestWorkspaceFile(dir, (p, content) => writes.push({ p, content }))
  // 文件是工作区目录的兄弟文件（不进任何根的扫描范围），名字随目录
  assert.ok(file.endsWith(`${path.sep}ws.code-workspace`), `workspace 文件路径形态：${file}`)
  assert.equal(writes.length, 1)
  assert.equal(writes[0].p, file)
  // folders 恰一个（= fixture 工作区根）、路径正斜杠（Windows 反斜杠的 JSON 转义形态免歧义）
  const parsed = JSON.parse(writes[0].content)
  assert.deepEqual(parsed.folders, [{ path: dir.split(path.sep).join('/') }])
})

// #254 启动器契约：宿主退出码非零时的报告判定不得只数 FAIL 行——
// 「零 FAIL 但计划用例未全部取得终态」是被 #211 收尾噪声放行逻辑误放行过的
// 真实形态（实测计划 59 项只执行 53 项被静默放行）。四类判定契约钉住：
// 判败必须列出缺失用例的身份（有 START 无终态的名称 + 未开始数量）。
function caseLog(kind, name) {
  return `[集成测试][${kind}] ${name}`
}

function reportLines({ plan, pass = [], fail = [], startedWithoutEnd = [], noiseExit = 1 }) {
  const lines = [`[testHost] 运行报告 2026-10-01T00:00:00.000Z`]
  if (plan) lines.push(`[集成测试] 执行 ${plan.executed}/${plan.total} 项${plan.detail ?? ''}`)
  for (const name of pass) {
    lines.push(caseLog('START', name))
    lines.push(caseLog('PASS', name))
    lines.push(`[集成测试][TIME] 12ms ${name}`)
  }
  for (const name of fail) {
    lines.push(caseLog('START', name))
    lines.push(caseLog('FAIL', name))
    lines.push(`[集成测试][TIME] 12ms ${name}`)
  }
  for (const name of startedWithoutEnd) lines.push(caseLog('START', name))
  lines.push(`[testHost] 宿主退出码 ${noiseExit}`)
  return lines
}

test('报告判定：零 FAIL 但零终态（首用例即截断）必须判败并点名缺失用例', () => {
  const verdict = evaluateHostReport(reportLines({
    plan: { executed: 1, total: 234 },
    startedWithoutEnd: ['索引维护：工作区根增删与嵌套根归属（#198）'],
  }), 1)
  assert.equal(verdict.ok, false)
  assert.equal(verdict.pardon, false)
  assert.equal(verdict.failCount, 0)
  assert.equal(verdict.planned, 1)
  assert.equal(verdict.doneCount, 0)
  assert.deepEqual(verdict.missing, ['索引维护：工作区根增删与嵌套根归属（#198）'])
  assert.equal(verdict.notStarted, 0)
  assert.match(verdict.reason, /索引维护：工作区根增删/)
})

test('报告判定：分片中途缺项（有 START 无终态）判败并区分缺终态与未开始', () => {
  const passed = Array.from({ length: 52 }, (_, i) => `用例 ${i + 1}`)
  const verdict = evaluateHostReport(reportLines({
    plan: { executed: 59, total: 234, detail: '（分片 2/4，本片 59 项）' },
    pass: passed,
    startedWithoutEnd: ['跨根 rename（#199）', '悬停预览刷新（#224）', '图片三层失效（#201）'],
  }), 1)
  assert.equal(verdict.ok, false)
  assert.equal(verdict.doneCount, 52)
  assert.deepEqual(verdict.missing, ['跨根 rename（#199）', '悬停预览刷新（#224）', '图片三层失效（#201）'])
  // START 共 55（52 完成 + 3 无终态），59 - 55 = 4 项未开始
  assert.equal(verdict.notStarted, 4)
  assert.match(verdict.reason, /3 项有始无终/)
  assert.match(verdict.reason, /4 项未开始/)
})

test('报告判定：筛选用例缺项同样判败（计划 2 项只终态 1 项）', () => {
  const verdict = evaluateHostReport(reportLines({
    plan: { executed: 2, total: 234, detail: '（筛选 "根增删,rename"）' },
    pass: ['工作区根增删（#198）'],
  }), 1)
  assert.equal(verdict.ok, false)
  assert.deepEqual(verdict.missing, [])
  assert.equal(verdict.notStarted, 1)
})

test('报告判定：全部计划用例取得终态且零 FAIL 的非零退出按 #211 噪声放行', () => {
  const passed = Array.from({ length: 59 }, (_, i) => `用例 ${i + 1}`)
  const verdict = evaluateHostReport(reportLines({
    plan: { executed: 59, total: 234, detail: '（分片 2/4，本片 59 项）' },
    pass: passed,
  }), 1)
  assert.equal(verdict.ok, true)
  assert.equal(verdict.pardon, true)
  assert.equal(verdict.failCount, 0)
  assert.equal(verdict.doneCount, 59)
})

test('报告判定：主动超时或中断不属于 #211，即使所有 TIME 已齐也必须失败', () => {
  for (const code of [124, 130, 143]) {
    const verdict = evaluateHostReport(reportLines({
      plan: { executed: 1, total: 1 }, pass: ['已完成'], noiseExit: code,
    }), code)
    assert.equal(verdict.ok, false, `退出码 ${code} 不可放行`)
    assert.equal(verdict.pardon, false)
    assert.match(verdict.reason, new RegExp(String(code)))
  }
})

test('报告判定：存在 FAIL 行时无论终态计数如何都判败；退出码 0 直接通过', () => {
  const failed = evaluateHostReport(reportLines({
    plan: { executed: 2, total: 2 },
    pass: ['用例 1'],
    fail: ['用例 2'],
  }), 1)
  assert.equal(failed.ok, false)
  assert.equal(failed.pardon, false)
  assert.equal(failed.failCount, 1)
  assert.match(failed.reason, /FAIL 1/)

  const zeroExit = evaluateHostReport(reportLines({ plan: { executed: 1, total: 1 }, pass: ['用例 1'] }), 0)
  assert.equal(zeroExit.ok, true)
  assert.equal(zeroExit.pardon, false)
})

test('报告判定：报告缺计划行（执行 N/M）时不得放行非零退出；空片计划 0 同样判败且措辞区分', () => {
  const verdict = evaluateHostReport([
    '[testHost] 运行报告 2026-10-01T00:00:00.000Z',
    '[testHost] 宿主退出码 1',
  ], 1)
  assert.equal(verdict.ok, false)
  assert.equal(verdict.planned, 0)
  assert.match(verdict.reason, /计划行/)

  // 空片（分片允许「筛选结果少于片数」）：计划行在但为 0——判败不放行，
  // 措辞不得误报「未见计划行」
  const emptyShard = evaluateHostReport(reportLines({
    plan: { executed: 0, total: 234, detail: '（分片 3/4，本片 0 项）' },
  }), 1)
  assert.equal(emptyShard.ok, false)
  assert.equal(emptyShard.planned, 0)
  assert.match(emptyShard.reason, /计划执行 0 项/)
  assert.doesNotMatch(emptyShard.reason, /未见计划行/)
})

test('runTest 非零退出的放行判定经 evaluateHostReport 而非内联数行', () => {
  const source = readFileSync(path.join(here, 'runTest.mjs'), 'utf8')
  assert.match(source, /evaluateHostReport\(/)
})

test('Linux 宿主下载断流：原有重试成功或最终失败都要关闭旧 tar 的输入', { skip: process.platform !== 'linux' }, async (t) => {
  const cachePath = mkdtempSync(path.join(tmpdir(), 'vsidian-vscode-download-'))
  const request = createRequire(import.meta.url)('@vscode/test-electron/out/request.js')
  const starts = t.mock.method(childProcess, 'spawn')
  const archive = gzipSync(Buffer.alloc(1024)) // 两个空块是合法的空 tar
  let attempts = 0
  let recover = false
  t.mock.method(request, 'getJSON', async () => ['1.82.3'])
  t.mock.method(request, 'getStream', async url => {
    if (url !== 'fixture.tar.gz') return { statusCode: 302, headers: { location: 'fixture.tar.gz' }, destroy() {} }
    const aborted = !recover || ++attempts === 1
    const body = Readable.from((async function * () {
      yield archive
      if (aborted) throw new Error('aborted')
    })())
    body.headers = { 'content-length': archive.length }
    return body
  })
  const options = { version: '1.82.3', cachePath, reporter: new SilentReporter(), timeout: 100 }
  const extractors = () => starts.mock.calls.filter(call => call.arguments[0] === 'tar').map(call => call.result)
  try {
    await assert.rejects(downloadAndUnzipVSCode(options), /Failed to download/)
    assert.ok(extractors().length > 0)
    assert.ok(extractors().every(child => child.stdin.writableEnded), '下载失败后仍有 tar 在等输入')
    recover = true
    const executable = await downloadAndUnzipVSCode(options)
    assert.equal(path.basename(executable), 'code')
    assert.equal(attempts, 2)
    assert.ok(extractors().every(child => child.stdin.writableEnded), '下载恢复后仍有 tar 在等输入')
  } finally {
    for (const child of extractors()) if (child.stdin.writable) child.stdin.end()
    rmSync(cachePath, { recursive: true, force: true })
  }
})

test('runTest 支持 VSIDIAN_TEST_VSCODE_PATH 指定已解压宿主跳过下载（下界验证通道）', () => {
  const source = readFileSync(path.join(here, 'runTest.mjs'), 'utf8')
  assert.match(source, /VSIDIAN_TEST_VSCODE_PATH/)
  // 有 override 时不得仍触发默认宿主下载（短路在 downloadAndUnzipVSCode 之前）
  assert.match(source, /overrideExecutable \|\| await downloadAndUnzipVSCode/)
})

test('runInstalled 支持 VSIDIAN_TEST_VSCODE_PATH 指定已解压宿主跳过下载（#255 下界安装态回归）', () => {
  const source = readFileSync(path.join(here, 'runInstalled.mjs'), 'utf8')
  assert.match(source, /VSIDIAN_TEST_VSCODE_PATH/)
  // 有 override 时不得仍触发默认宿主下载（短路在 downloadAndUnzipVSCode 之前）
  assert.match(source, /overrideExecutable \|\| await downloadAndUnzipVSCode/)
})

test('runSettingsActivation 支持 VSIDIAN_TEST_VSCODE_PATH 指定已解压宿主跳过下载（#255 下界空窗口激活复验）', () => {
  const source = readFileSync(path.join(here, 'runSettingsActivation.mjs'), 'utf8')
  assert.match(source, /VSIDIAN_TEST_VSCODE_PATH/)
  // 有 override 时不得仍触发默认宿主下载（短路在 downloadAndUnzipVSCode 之前）
  assert.match(source, /overrideExecutable \|\| await downloadAndUnzipVSCode/)
})

test('集成启动器默认下载宿主钉在 engines 承诺下界（#255 矩阵钉住）', () => {
  const pkg = JSON.parse(readFileSync(path.join(here, '..', '..', 'package.json'), 'utf8'))
  const engines = pkg.engines?.vscode ?? ''
  const m = /^\^?(\d+\.\d+\.\d+)$/.exec(engines)
  assert.ok(m, `engines.vscode 形态异常：${JSON.stringify(engines)}`)
  const floor = m[1]
  const pattern = new RegExp(
    `downloadAndUnzipVSCode\\(\\{ version: '${floor.replace(/\./g, '\\.')}' \\}\\)`,
  )
  const launchers = [
    path.join(here, 'runTest.mjs'),
    path.join(here, 'runInstalled.mjs'),
    path.join(here, 'runSettingsActivation.mjs'),
    path.join(here, '..', 'browser', 'keybindingsHost.mjs'),
  ]
  for (const launcherPath of launchers) {
    const source = readFileSync(launcherPath, 'utf8')
    assert.match(
      source,
      pattern,
      `${path.basename(launcherPath)} 默认宿主须与 engines 下界 ${floor} 同版（#255 决策：验证矩阵钉在承诺下界）`,
    )
  }
})

test('临时目录清理遇到占用仍继续清理其余目录，并拒绝越界目标', () => {
  const parent = mkdtempSync(path.join(tmpdir(), 'vsidian-cleanup-'))
  const locked = path.join(parent, 'locked')
  const removable = path.join(parent, 'removable')
  mkdirSync(locked)
  mkdirSync(removable)
  const removed = []
  try {
    const failures = cleanupTestDirs([locked, removable, path.join(parent, '..', 'outside')], parent, (dir, options) => {
      removed.push(dir)
      if (dir === locked) throw new Error('locked')
      rmSync(dir, options)
    })
    assert.deepEqual(removed, [locked, removable])
    assert.equal(existsSync(removable), false)
    assert.equal(failures.length, 2)
    assert.match(failures[0], /locked/)
    assert.match(failures[1], /outside/)
  } finally {
    rmSync(parent, { recursive: true, force: true })
  }
})

test('Windows 默认独立桌面，仅显式指定才使用当前桌面', () => {
  assert.equal(resolveTestHostMode('win32', {}), 'desktop')
  assert.equal(resolveTestHostMode('win32', { VSIDIAN_TEST_HOST_MODE: 'foreground' }), 'foreground')
  assert.equal(resolveTestHostMode('linux', {}), 'foreground')
  assert.throws(() => resolveTestHostMode('win32', { VSIDIAN_TEST_HOST_MODE: 'wrong' }), /VSIDIAN_TEST_HOST_MODE/)
})

test('前台启动器原样传递真实进程输出和非零退出码', async () => {
  let output = ''
  const code = await runTestHost({
    executable: process.execPath,
    args: ['-e', 'process.stdout.write("launcher probe"); process.exit(17)'],
    env: process.env,
    mode: 'foreground',
    stdout: { write: (chunk) => { output += chunk.toString() } },
    stderr: { write: () => {} },
  })
  assert.equal(code, 17)
  assert.equal(output, 'launcher probe')
})

test('宿主运行按 reportPath 落盘完整报告：逐例输出与尾部退出码', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'vsidian-host-report-'))
  // 嵌套路径：报告目录不存在时应自动创建（真实启动器把报告放进 .vscode-test/）
  const reportPath = path.join(dir, 'nested', 'integration-dev.log')
  try {
    const code = await runTestHost({
      executable: process.execPath,
      args: ['-e', 'process.stdout.write("report probe out\\n"); process.stderr.write("report probe err\\n"); process.exit(9)'],
      env: process.env,
      mode: 'foreground',
      reportPath,
    })
    assert.equal(code, 9)
    const report = readFileSync(reportPath, 'utf8')
    assert.match(report, /report probe out/, '报告应包含子进程 stdout')
    assert.match(report, /report probe err/, '报告应包含子进程 stderr')
    assert.match(report, /\[testHost\] 宿主退出码 9/, '报告尾部应有退出码摘要行')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('超时终止的运行同样落盘报告并记录超时退出码', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'vsidian-host-report-timeout-'))
  const reportPath = path.join(dir, 'integration-timeout.log')
  try {
    const code = await runTestHost({
      executable: process.execPath,
      args: ['-e', 'setTimeout(() => process.exit(0), 8000)'],
      env: process.env,
      mode: 'foreground',
      timeoutMs: 600,
      reportPath,
    })
    assert.equal(code, 124)
    assert.match(readFileSync(reportPath, 'utf8'), /\[testHost\] 宿主退出码 124/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('开发态分片各有报告，单片及另外两种启动器保留原报告名', () => {
  const expected = {
    'runInstalled.mjs': 'integration-installed.log',
    'runSettingsActivation.mjs': 'settings-activation.log',
  }
  const dev = readFileSync(path.join(here, 'runTest.mjs'), 'utf8')
  assert.match(dev, /integration-dev-s\$\{shard\}\.log/)
  assert.match(dev, /'integration-dev\.log'/)
  for (const [launcher, reportName] of Object.entries(expected)) {
    const source = readFileSync(path.join(here, launcher), 'utf8')
    assert.match(
      source,
      new RegExp(`reportPath:\\s*path\\.join\\(root,\\s*'\\.vscode-test',\\s*'${reportName}'\\)`),
      `${launcher} 应把报告指到 .vscode-test/${reportName}`,
    )
  }
})

test('开发态敏感组独立报告并显式传递分组，错误组在宿主启动前拒绝', async () => {
  const dev = readFileSync(path.join(here, 'runTest.mjs'), 'utf8')
  assert.match(dev, /integration-sensitive\.log/)
  assert.match(dev, /VSIDIAN_TEST_GROUP:\s*group/)
  const child = spawn(process.execPath, [path.join(here, 'runTest.mjs')], {
    env: { ...process.env, VSIDIAN_TEST_GROUP: 'typo' },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let output = ''
  child.stdout.on('data', (chunk) => { output += chunk })
  child.stderr.on('data', (chunk) => { output += chunk })
  const code = await new Promise((resolve, reject) => {
    child.on('error', reject)
    child.on('close', resolve)
  })
  assert.equal(code, 1)
  assert.match(output, /VSIDIAN_TEST_GROUP/)
  assert.doesNotMatch(output, /测试宿主模式|Downloading VS Code/)
})

test('Windows 独立桌面启动器原样传递真实进程输出和非零退出码', { skip: skipDesktop }, async () => {
  let output = ''
  let diagnostics = ''
  const code = await runTestHost({
    executable: process.execPath,
    args: ['-e', 'process.stdout.write("desktop probe"); process.exit(23)'],
    env: process.env,
    mode: 'desktop',
    stdout: { write: (chunk) => { output += chunk.toString() } },
    stderr: { write: (chunk) => { diagnostics += chunk.toString() } },
  })
  assert.equal(code, 23)
  assert.match(output, /desktop probe/)
  assert.match(diagnostics, /desktop verified: (?!WinSta0\\)[^\\\s]+\\VsidianTest-[a-f0-9]+/i)
  assert.match(diagnostics, /观察期间前台 PID/)
})

test('Windows 独立桌面宿主隔离用户窗口站与真实剪贴板', { skip: skipDesktop }, async () => {
  const script = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Text;
public static class StationProbe {
  [DllImport("user32.dll")] static extern IntPtr GetProcessWindowStation();
  [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern bool GetUserObjectInformation(IntPtr handle, int index, StringBuilder value, uint size, out uint needed);
  public static string Name() {
    var value = new StringBuilder(512);
    uint needed;
    if (!GetUserObjectInformation(GetProcessWindowStation(), 2, value, 1024, out needed))
      throw new Win32Exception(Marshal.GetLastWin32Error());
    return value.ToString();
  }
}
'@
$station = [StationProbe]::Name()
$roundTrip = $null
Add-Type -AssemblyName PresentationCore
$seesSentinel = [Windows.Clipboard]::GetText() -eq $env:VSIDIAN_CLIPBOARD_PROBE_SENTINEL
# 旧实现仍在用户窗口站时只报告身份，红测不改写用户剪贴板。
if ($env:VSIDIAN_CLIPBOARD_PROBE_PARENT_STATION -and $station -ne $env:VSIDIAN_CLIPBOARD_PROBE_PARENT_STATION) {
  [Windows.Clipboard]::SetText($env:VSIDIAN_CLIPBOARD_PROBE_SENTINEL)
  $roundTrip = [Windows.Clipboard]::GetText()
}
[pscustomobject]@{station=$station;seesSentinel=$seesSentinel;roundTrip=$roundTrip} | ConvertTo-Json -Compress
`
  const { build } = await import('esbuild')
  const { outputFiles } = await build({
    entryPoints: [path.join(here, 'suite/clipboardLock.ts')], bundle: true, write: false, platform: 'node', format: 'esm',
  })
  const { withClipboardLock } = await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0].text).toString('base64')}`)
  await withClipboardLock(async () => {
    const stations = []
    const sentinel = `Vsidian clipboard isolation sentinel ${process.pid}`
    for (const mode of ['foreground', 'desktop', 'desktop', 'foreground']) {
      let output = ''
      let diagnostics = ''
      const code = await runTestHost({
        executable: path.join(process.env.SystemRoot, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
        args: ['-NoProfile', '-NonInteractive', '-STA', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')],
        env: { ...process.env, VSIDIAN_CLIPBOARD_PROBE_PARENT_STATION: stations[0] ?? '', VSIDIAN_CLIPBOARD_PROBE_SENTINEL: sentinel },
        mode,
        timeoutMs: 5000,
        stdout: { write: (chunk) => { output += chunk.toString() } },
        stderr: { write: (chunk) => { diagnostics += chunk.toString() } },
      })
      assert.equal(code, 0, diagnostics)
      const probe = JSON.parse(output)
      if (mode === 'desktop') {
        assert.notEqual(probe.station, stations[0], '独立宿主不能共享用户的窗口站')
        assert.equal(probe.roundTrip, sentinel, '仍须支持真实系统剪贴板读写')
      } else {
        assert.equal(probe.seesSentinel, false, '测试宿主写入不能流入用户剪贴板')
      }
      stations.push(probe.station)
    }
  })
})

// 真实预算从启动 PowerShell 起算。即使窗口站/编译还没有就绪也必须准时停止。
test('Windows 独立桌面真实 1200ms 预算包含包装层启动', { skip: skipDesktop, timeout: 5000 }, async () => {
  let diagnostics = ''
  const started = Date.now()
  const code = await runTestHost({
    executable: process.execPath,
    args: ['-e', 'setTimeout(() => process.exit(0), 4500)'],
    env: process.env, mode: 'desktop', timeoutMs: 1200,
    stdout: { write: () => {} },
    stderr: { write: chunk => { diagnostics += chunk.toString() } },
  })
  assert.equal(code, 124)
  assert.match(diagnostics, /超过 1200 ms/)
  assert.ok(Date.now() - started < 3000, '超时应尽快结束')
})

// 与 snapshotAfterOutput 同法控制停止点。先证两个真实 PID 都存活，避免
// 包装层尚在启动就被定时器杀掉，根本没有进程树可供验证。
test('Windows 独立桌面超时后结束本次宿主及其子进程', { skip: skipDesktop, timeout: 5000 }, async t => {
  const schedule = setTimeout
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const dir = mkdtempSync(path.join(tmpdir(), 'vsidian-host-timeout-'))
  const markers = [path.join(dir, 'host.pid'), path.join(dir, 'child.pid')]
  const unrelated = spawn(process.execPath, ['-e', 'setTimeout(() => process.exit(0), 4500)'], { stdio: 'ignore' })
  try {
    let diagnostics = ''
    const started = Date.now()
    const finished = runTestHost({
      executable: process.execPath,
      args: ['-e', probeScript, ...markers],
      env: process.env,
      mode: 'desktop',
      timeoutMs: 1200,
      stdout: { write: () => {} },
      stderr: { write: (chunk) => { diagnostics += chunk.toString() } },
    })
    let code
    try {
      await waitUntil(() => markers.every(existsSync), 3000, schedule)
      t.mock.timers.tick(1199)
      assert.doesNotMatch(diagnostics, /超过 1200 ms/)
      for (const marker of markers) assert.equal(running(Number(readFileSync(marker, 'utf8'))), true)
      t.mock.timers.tick(1)
      assert.match(diagnostics, /超过 1200 ms/)
      code = await finished
    } finally {
      if (code === undefined) {
        t.mock.timers.tick(1200)
        await finished
      }
      t.mock.timers.reset()
    }
    assert.equal(code, 124)
    assert.match(diagnostics, /超过 1200 ms/)
    assert.ok(Date.now() - started < 3000, '超时应尽快结束')
    await waitUntil(() => markers.every(existsSync), 500)
    await new Promise((resolve) => setTimeout(resolve, 300))
    for (const marker of markers) assert.equal(running(Number(readFileSync(marker, 'utf8'))), false)
    assert.equal(running(unrelated.pid), true, '不应影响本次 Job 之外的进程')
  } finally {
    if (running(unrelated.pid)) unrelated.kill()
    stopProbePids(markers)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('Windows 父启动器被终止后不遗留独立桌面宿主及其子进程', { skip: skipDesktop }, async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'vsidian-host-parent-'))
  const markers = [path.join(dir, 'host.pid'), path.join(dir, 'child.pid')]
  const moduleUrl = pathToFileURL(path.join(here, 'testHost.mjs')).href
  const runnerSource = `import { runTestHost } from ${JSON.stringify(moduleUrl)}; await runTestHost({ executable: process.execPath, args: ${JSON.stringify(['-e', probeScript, ...markers])}, env: process.env, mode: 'desktop' })`
  const runner = spawn(process.execPath, ['--input-type=module', '-e', runnerSource], { stdio: 'ignore' })
  try {
    await waitUntil(() => markers.every(existsSync))
    runner.kill()
    await new Promise((resolve) => runner.once('close', resolve))
    await new Promise((resolve) => setTimeout(resolve, 700))
    for (const marker of markers) assert.equal(running(Number(readFileSync(marker, 'utf8'))), false)
  } finally {
    if (running(runner.pid)) runner.kill()
    stopProbePids(markers)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('Windows PowerShell 在 CreateProcess 后被强制终止时清理本次进程树', { skip: skipDesktop }, async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'vsidian-host-wrapper-'))
  const markers = [path.join(dir, 'host.pid'), path.join(dir, 'child.pid')]
  const crashWrapperScript = `${probeScript}; setTimeout(() => process.kill(process.ppid), 350)`
  try {
    const started = Date.now()
    const code = await runTestHost({
      executable: process.execPath,
      args: ['-e', crashWrapperScript, ...markers],
      env: process.env,
      mode: 'desktop',
      stdout: { write: () => {} },
      stderr: { write: () => {} },
    })
    assert.notEqual(code, 0)
    assert.ok(Date.now() - started < 2500, 'PowerShell 退出应立即结束宿主进程树')
    await waitUntil(() => markers.every(existsSync), 500)
    await new Promise((resolve) => setTimeout(resolve, 700))
    for (const marker of markers) assert.equal(running(Number(readFileSync(marker, 'utf8'))), false)
  } finally {
    stopProbePids(markers)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('Windows PowerShell 在 CreateProcess 后抛错时清理本次进程树', { skip: skipDesktop }, async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'vsidian-host-error-'))
  const markers = [path.join(dir, 'host.pid'), path.join(dir, 'child.pid')]
  try {
    let diagnostics = ''
    const started = Date.now()
    const code = await runTestHost({
      executable: process.execPath,
      args: ['-e', probeScript, ...markers],
      env: { ...process.env, VSIDIAN_TEST_HOST_FAULT_MARKER: markers[1] },
      mode: 'desktop',
      stdout: { write: () => {} },
      stderr: { write: (chunk) => { diagnostics += chunk.toString() } },
    })
    assert.equal(code, 1)
    assert.match(diagnostics, /fault after CreateProcess/)
    assert.ok(Date.now() - started < 3000)
    await waitUntil(() => markers.every(existsSync), 500)
    await new Promise((resolve) => setTimeout(resolve, 300))
    for (const marker of markers) assert.equal(running(Number(readFileSync(marker, 'utf8'))), false)
  } finally {
    stopProbePids(markers)
    rmSync(dir, { recursive: true, force: true })
  }
})

test('Windows 启动器收到 SIGINT 后返回中断码并清理进程树', { skip: skipDesktop }, async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'vsidian-host-sigint-'))
  const markers = [path.join(dir, 'host.pid'), path.join(dir, 'child.pid')]
  const resultFile = path.join(dir, 'result.txt')
  const moduleUrl = pathToFileURL(path.join(here, 'testHost.mjs')).href
  const runnerSource = [
    `import { runTestHost } from ${JSON.stringify(moduleUrl)}`,
    'import { existsSync, writeFileSync } from "node:fs"',
    `const pulse = setInterval(() => { if (existsSync(${JSON.stringify(markers[1])})) { clearInterval(pulse); process.emit('SIGINT') } }, 50)`,
    `const code = await runTestHost({ executable: process.execPath, args: ${JSON.stringify(['-e', probeScript, ...markers])}, env: process.env, mode: 'desktop' })`,
    `writeFileSync(${JSON.stringify(resultFile)}, String(code))`,
  ].join('; ')
  try {
    const runner = spawn(process.execPath, ['--input-type=module', '-e', runnerSource], { stdio: 'ignore' })
    await new Promise((resolve) => runner.once('close', resolve))
    assert.equal(readFileSync(resultFile, 'utf8'), '130')
    for (const marker of markers) assert.equal(running(Number(readFileSync(marker, 'utf8'))), false)
  } finally {
    stopProbePids(markers)
    rmSync(dir, { recursive: true, force: true })
  }
})

// 快照契约只控制停止时刻，不把包装层/C#编译/管道抵达耗时混进700ms。
// 仍跑真实子进程；先收齐目标输出，再推进受控时钟到699/700ms。
// 用例5000ms上限约束就绪与清理；宿主timeoutMs仍为700。
async function snapshotAfterOutput(t, script, marker, reportPath) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let stdoutText = ''
  let stderrText = ''
  let outputReady
  const ready = new Promise((resolve) => { outputReady = resolve })
  const finished = runTestHost({
    executable: process.execPath,
    args: ['-e', script],
    env: process.env,
    mode: 'foreground',
    timeoutMs: 700,
    reportPath,
    stdout: { write: (chunk) => {
      stdoutText += chunk.toString()
      if (stdoutText.includes(marker)) outputReady()
    } },
    stderr: { write: (chunk) => { stderrText += chunk.toString() } },
  })
  // 就绪等待失败或测试取消时，同样停止并等待本次进程树退出。
  t.after(async () => {
    t.mock.timers.tick(700)
    await finished
  })
  await ready
  t.mock.timers.tick(699)
  assert.doesNotMatch(stderrText, /超过 700 ms/, '预算到期之前不得停止')
  t.mock.timers.tick(1)
  assert.match(stderrText, /超过 700 ms/, '预算到期应立即报告停止')
  const code = await finished
  return { code, stdoutText, stderrText }
}

test('Linux 宿主超时必须结束持有输出管道的后代，报告只计一次原始终态', {
  skip: process.platform !== 'linux', timeout: 5000,
}, async (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'vsidian-host-pipe-'))
  const reportPath = path.join(dir, 'report.log')
  const realTimer = setTimeout
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  // 模拟 Electron：后代继承管道且忽略 SIGTERM。旧启动器会一直等到探针自行退出。
  const descendant = [
    'process.on("SIGTERM", () => {})',
    'console.log("descendant-pid", process.pid)',
    'console.log("[集成测试] 执行 2/2 项")',
    'console.log("[集成测试][START] first")',
    'console.log("[集成测试][TIME] 10ms first")',
    'console.log("[集成测试][START] pending")',
    'setTimeout(() => console.error("descendant-survived"), 2500)',
  ].join('; ')
  const host = `require("node:child_process").spawn(process.execPath, ["-e", ${JSON.stringify(descendant)}], { stdio: "inherit" })`
  const { code, stderrText } = await snapshotAfterOutput(t, host, 'pending', reportPath)
  assert.equal(code, 124)
  assert.doesNotMatch(stderrText, /descendant-survived/)
  assert.match(stderrText, /最近输出[\s\S]*pending/)
  const report = readFileSync(reportPath, 'utf8')
  // 仅关闭读端也会让 close 到达，必须另验同组后代已经停止执行（不等 PID 1 回收僵尸）。
  const pid = /descendant-pid (\d+)/.exec(report)?.[1]
  assert.ok(pid)
  await waitUntil(() => !existsSync(`/proc/${pid}/exe`), 1000, realTimer)
  assert.match(report, /宿主退出码 124/)
  const verdict = evaluateHostReport(report.split('\n'), code)
  assert.equal(verdict.doneCount, 1)
  assert.deepEqual(verdict.missing, ['pending'])
  assert.equal(verdict.ok, false)
  assert.match(verdict.reason, /pending/)
})

test('Linux 宿主结束后，组外持管进程不能拖住超时收尾', {
  skip: process.platform !== 'linux', timeout: 5000,
}, async (t) => {
  // 宿主先退，独立会话仍持有管道。只断开本端，不能按进程名或遍历系统进程清理。
  const writer = [
    'process.on("disconnect", () => console.log(process.pid, "writer-ready"))',
    'setTimeout(() => console.error("waited-for-writer"), 2500)',
  ].join('; ')
  const host = `require("node:child_process").spawn(process.execPath, ["-e", ${JSON.stringify(writer)}],
    { detached: true, stdio: ["ignore", "inherit", "inherit", "ipc"] }).unref(); process.exit(0)`
  const { code, stdoutText, stderrText } = await snapshotAfterOutput(t, host, 'writer-ready')
  assert.equal(code, 124)
  assert.doesNotMatch(stderrText, /waited-for-writer/)
  const pid = /(\d+) writer-ready/.exec(stdoutText)?.[1]
  assert.ok(pid && existsSync(`/proc/${pid}/exe`), '不得误杀独立会话')
})

test('超时被杀时输出最近输出快照：就地分辨截断与定位断点（不依赖末尾报告汇总）', { timeout: 5000 }, async (t) => {
  // 本地全量单宿主默认 15 分钟预算被击穿时，只打一行「超过 N ms」需要人工
  // 回读报告才能分清「超时截断」与「真失败」。快照随停止原因就地输出，
  // 最后的 START/PASS 行即断点。假宿主输出用 ASCII 标记——中文经
  // hiddenDesktop 包装层传递存在编码损坏面，与本测无关。
  const { code, stderrText } = await snapshotAfterOutput(t, [
    'process.stdout.write("[itest][START] case-a")',
    'process.stdout.write("[itest][PASS] case-a")',
    'process.stdout.write("[itest][START] case-b-hang")',
    'setInterval(() => {}, 1000)',
  ].join('; '), 'case-b-hang')
  assert.equal(code, 124)
  assert.match(stderrText, /超过 700 ms/)
  assert.match(stderrText, /最近输出/, '超时应附最近输出快照')
  assert.match(stderrText, /case-b-hang/, '快照应含最后的输出行（断点用例名）')
})

test('最近输出快照只保留尾部行：早期输出不随快照复读', { timeout: 5000 }, async (t) => {
  const { code, stderrText } = await snapshotAfterOutput(t, [
    "for (let i = 0; i < 40; i++) process.stdout.write('early-' + i + String.fromCharCode(10))",
    "process.stdout.write('last-marker' + String.fromCharCode(10))",
    'setInterval(() => {}, 1000)',
  ].join('; '), 'last-marker')
  assert.equal(code, 124)
  const snapshot = stderrText.slice(stderrText.indexOf('最近输出'))
  assert.match(snapshot, /last-marker/)
  assert.doesNotMatch(snapshot, /early-0/, '快照只保留尾部行，早期输出不复读')
})

test('首输出前耗尽 700ms 预算时不伪造最近输出快照', { timeout: 5000 }, async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let stderrText = ''
  const finished = runTestHost({
    executable: process.execPath,
    args: ['-e', 'setInterval(() => {}, 1000)'],
    env: process.env,
    mode: 'foreground',
    timeoutMs: 700,
    stdout: { write: () => {} },
    stderr: { write: (chunk) => { stderrText += chunk.toString() } },
  })
  t.after(async () => {
    t.mock.timers.tick(700)
    await finished
  })
  // 尚未让出事件循环，管道没有data；699ms不能停止，700ms立即到期。
  t.mock.timers.tick(699)
  assert.equal(stderrText, '')
  t.mock.timers.tick(1)
  assert.equal(await finished, 124)
  assert.equal(stderrText, '[testHost] 超过 700 ms，结束本次测试宿主进程树\n')
})
