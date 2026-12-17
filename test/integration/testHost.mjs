// 开发态与安装态共用的 VSCode 测试宿主启动策略。
// reportPath：把本次宿主运行的完整 stdout/stderr 与退出码落盘为报告文件
// （跑一次 = 留一份证据，复核与统计读文件、不重跑）；打开失败仅告警降级。
import { spawn } from 'node:child_process'
import { channel } from 'node:diagnostics_channel'
import { closeSync, mkdirSync, mkdtempSync, openSync, rmSync, writeFileSync, writeSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseShard } from '../shardPlan.mjs'

// 仅 Linux CI 批次模式需要 Xvfb。先在一次构建中准备公共只读夹具，再给
// 每个宿主分配单独的显示、便携目录和工作区；分片编号在所有 runner 间唯一。
export function planIntegrationHost(executable, args, slot, parallel, batch, platform = process.platform) {
  if (!batch) return { executable, args, ...(parallel > 1 ? { shard: `${slot}/${parallel}` } : {}) }
  if (platform !== 'linux') throw Error('VSIDIAN_ITEST_BATCH 仅适用于 Linux Xvfb')
  const { index, total } = parseShard(batch, 'VSIDIAN_ITEST_BATCH')
  return {
    executable: 'xvfb-run',
    args: ['-a', '-n', String(100 + slot * 10), '--', executable, ...args],
    shard: `${(index - 1) * parallel + slot}/${total * parallel}`,
  }
}

// CI 同一 runner 的两个 Electron 宿主同时冷启动会抢占 Webview 初始化时间。
// 单片失败仍收齐下一片报告；只有用户或 CI 中断才停止启动新宿主。
export async function settleIntegrationHosts(batch, tasks) {
  if (!batch) return Promise.allSettled(tasks.map(run => run()))
  const results = []
  for (const run of tasks) {
    const [result] = await Promise.allSettled([run()])
    if (result.value === 130 || result.value === 143) throw Error(`宿主中断（${result.value}）`)
    results.push(result)
  }
  return results
}

// 即使返回 0 也必须拿齐三类记录，且与本片计划逐一对齐。
export function verifyHostShard(report, group, shard) {
  const plan = report.match(/\[集成测试\] 执行 (\d+)\/(\d+) 项（分组 (\w+)）(?:（分片 (\d+\/\d+)，)?/)
  if (!plan || !Number(plan[1]) || plan[3] !== group || (shard && plan[4] !== shard)) {
    throw Error('分片计划不完整或编号不符')
  }
  const starts = [...report.matchAll(/\[集成测试\]\[START\] (.+)/g)].map(m => m[1])
  const passes = [...report.matchAll(/\[集成测试\]\[PASS\] (.+)/g)].map(m => m[1])
  const times = [...report.matchAll(/\[集成测试\]\[TIME\] \d+ms (.+)/g)].map(m => m[1])
  if (/\[集成测试\]\[(?:FAIL|SKIP)\]/.test(report) ||
      starts.length !== Number(plan[1]) || starts.length !== passes.length || starts.length !== times.length ||
      starts.some((name, i) => name !== passes[i] || name !== times[i])) throw Error('分片终态不完整')
  if (new Set(starts).size !== starts.length) throw Error('分片内重复执行')
  return { names: starts, total: Number(plan[2]) }
}

const hiddenDesktopScript = path.join(path.dirname(fileURLToPath(import.meta.url)), 'hiddenDesktop.ps1')

// @vscode/test-electron 3.1.0 在 Linux 把下载流 pipe 到 tar。断流只会拒绝
// 下载，不会给 tar 送 EOF。重试可以成功，但旧 tar 会让启动器一直无法退出。
// 只在下载期间记录子进程，在重试前或最终失败时关闭本次解包仍开着的输入。
export async function downloadAndUnzipVSCode(options) {
  const { downloadAndUnzipVSCode: download, makeConsoleReporter, ProgressReportStage } = await import('@vscode/test-electron')
  if (process.platform !== 'linux') return download(options)

  const reporter = options.reporter ?? await makeConsoleReporter()
  const platform = options.platform ?? `linux-${process.arch === 'arm' ? 'armhf' : process.arch}`
  const target = path.resolve(options.cachePath ?? '.vscode-test', `vscode-${platform}-${options.version}`)
  const children = []
  const remember = ({ process: child }) => children.push(child)
  const closeInputs = () => {
    for (const child of children.splice(0)) {
      const args = child.spawnargs
      if (child.spawnfile === 'tar' && args[1] === '-xzf' && args[2] === '-'
          && args.at(-2) === '-C' && args.at(-1) === target && child.stdin?.writable) {
        child.stdin.end()
      }
    }
  }
  const processes = channel('child_process')
  processes.subscribe(remember)
  try {
    return await download({
      ...options,
      reporter: {
        report(event) {
          if (event.stage === ProgressReportStage.Retrying) closeInputs()
          reporter.report(event)
        },
        error: err => reporter.error(err),
      },
    })
  } finally {
    processes.unsubscribe(remember)
    closeInputs()
  }
}

function writeReportAll(fd, data) {
  // writeSync 对普通文件也可能部分写入，循环写满
  const buf = Buffer.isBuffer(data) ? data : Buffer.from(String(data), 'utf8')
  let offset = 0
  while (offset < buf.length) offset += writeSync(fd, buf, offset)
}

function openReport(reportPath, stderr) {
  try {
    mkdirSync(path.dirname(reportPath), { recursive: true })
    const fd = openSync(reportPath, 'w')
    writeReportAll(fd, `[testHost] 运行报告 ${new Date().toISOString()}\n`)
    return fd
  } catch (error) {
    stderr.write(`[testHost] 报告文件不可写（${reportPath}）：${error.message}；继续运行但不留报告\n`)
    return -1
  }
}

export function buildTestHostArgs({ workspaceDir, testsPath, extensionPath, extensionsDir, userDataDir, disableExtensions = false, extraExtensionPaths = [] }) {
  return [
    ...(disableExtensions ? ['--disable-extensions'] : []),
    '--no-sandbox',
    '--disable-gpu-sandbox',
    '--disable-updates',
    '--skip-welcome',
    '--skip-release-notes',
    '--no-cached-data',
    '--disable-workspace-trust',
    `--extensionTestsPath=${testsPath}`,
    // #350 T01 附加组件夹具：--extensionDevelopmentPath 可重复传递（CLI
    // 定义为多值），附加夹具扩展与被测扩展同宿主装载
    `--extensionDevelopmentPath=${extensionPath}`,
    ...extraExtensionPaths.map((extra) => `--extensionDevelopmentPath=${extra}`),
    `--extensions-dir=${extensionsDir}`,
    `--user-data-dir=${userDataDir}`,
    workspaceDir,
  ]
}

/**
 * 生成单 folder 的 .code-workspace 文件并返回其路径（2026-10 批次）：
 * VSCode 1.86.2 上以**目录**（single-folder workspace）启动时（1.82.3 下界
 * 矩阵沿用同型装配，未另测目录形态），
 * updateWorkspaceFolders 增根要走 enterMultiRootWorkspace 的 workspace
 * 身份转换——触发 window reload、ext host 随之退出，跑在 ext host 里的
 * 集成 suite 当场中断（#198「工作区根增删」用例确定性复现：返回 true
 * 后 ext host 立即 code 0 退出、宿主 code 1）。以单 folder 的
 * .code-workspace 启动让宿主以 multi-root 形态起步，根增删退化为纯
 * folders 更新（无 reload）。workspaceDir 参数由此可传目录（向后兼容）
 * 或本函数产出的 workspace 文件路径。
 *
 * 文件是工作区目录的**兄弟文件**（不进任何根的扫描范围）；调用方负责
 * 随工作区目录一并清理
 */
export function writeTestWorkspaceFile(workspaceDir, writeFile = writeFileSync) {
  const workspaceFile = `${workspaceDir}.code-workspace`
  const posixDir = workspaceDir.split(path.sep).join('/')
  writeFile(workspaceFile, `${JSON.stringify({ folders: [{ path: posixDir }] }, null, 2)}\n`, 'utf8')
  return workspaceFile
}

export function createPortableShardHost(baseDir, shard, env = process.env) {
  if (!Number.isInteger(shard) || shard < 1) {
    throw new Error(`分片序号须为正整数：${shard}`)
  }
  // 复用外置宿主会跳过下载，首次运行时 .vscode-test 还不存在。
  mkdirSync(baseDir, { recursive: true })
  const portableDir = mkdtempSync(path.join(path.resolve(baseDir), `portable-s${shard}-`))
  return {
    portableDir,
    extensionsDir: path.join(portableDir, 'extensions'),
    userDataDir: path.join(portableDir, 'user-data'),
    // VSCode 便携模式优先于 --user-data-dir；显式指定每片独立目录才能隔离 main IPC。
    // 1.82.3 扩展宿主跨进程传递时会漏掉空字符串，Git 的编号配置不能缺项。
    // 仅传递原本为空的编号键名；不复制或改写配置内容。
    env: { ...env, VSCODE_PORTABLE: portableDir,
      VSIDIAN_TEST_EMPTY_GIT_VALUES: Object.keys(env)
        .filter(key => /^GIT_CONFIG_VALUE_\d+$/.test(key) && env[key] === '').join(',') },
  }
}

export function cleanupTestDirs(dirs, parent, remove = rmSync) {
  const failures = []
  const allowedParent = path.resolve(parent)
  for (const dir of dirs) {
    if (path.dirname(path.resolve(dir)) !== allowedParent) {
      failures.push(`拒绝清理越界目录：${dir}`)
      continue
    }
    try {
      remove(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
    } catch (error) {
      failures.push(`清理 ${dir} 失败：${String(error)}`)
    }
  }
  return failures
}

export function resolveTestHostMode(platform = process.platform, env = process.env) {
  const requested = env.VSIDIAN_TEST_HOST_MODE
  if (requested && requested !== 'desktop' && requested !== 'foreground') {
    throw new Error(`VSIDIAN_TEST_HOST_MODE 只能为 desktop 或 foreground，收到 ${requested}`)
  }
  if (requested === 'desktop' && platform !== 'win32') {
    throw new Error('VSIDIAN_TEST_HOST_MODE=desktop 仅支持 Windows')
  }
  return requested ?? (platform === 'win32' ? 'desktop' : 'foreground')
}

/**
 * 宿主非零退出时的报告判定（#254 抽出为可测纯函数）：放行前必须核对
 * 每个计划用例都取得终态（[TIME] 行）且零 FAIL。#211 的收尾噪声边界是
 * 「全部用例 PASS 后」的退出竞速；宿主中途截断（零 FAIL 但计划项未跑完，
 * 实测计划 59 项只执行 53 项曾被静默放行）不属于该边界，判败并点名缺失
 * 身份：有 START 无终态的用例名（missing）与未开始数量（notStarted）。
 * 未开始的用例在报告中无任何行，名称不可得，notStarted 即其计数。
 */
export function evaluateHostReport(lines, exitCode) {
  const failCount = lines.filter((line) => line.includes('[集成测试][FAIL]')).length
  // 终态计数与点名同用严格口径：畸形行（正文引用 "[集成测试][TIME] 非
  // 数字" 形态）不得计入放行计数（宽松 includes 计数会虚增 doneCount、
  // 放过截断宿主；全仓现无此类打印，属防御性统一）
  const doneCount = lines.filter((line) => /\[集成测试\]\[TIME\] \d+ms .+$/.test(line)).length
  const startNames = []
  const doneNames = new Set()
  for (const line of lines) {
    const start = /\[集成测试\]\[START\] (.+)$/.exec(line)
    if (start) startNames.push(start[1])
    const done = /\[集成测试\]\[TIME\] \d+ms (.+)$/.exec(line)
    if (done) doneNames.add(done[1])
  }
  const planLine = lines.find((line) => line.includes('[集成测试] 执行')) ?? ''
  const planMatch = /\[集成测试\] 执行 (\d+)\/\d+ 项/.exec(planLine)
  const planned = planMatch ? Number(planMatch[1]) : 0
  const missing = startNames.filter((name) => !doneNames.has(name))
  const notStarted = Math.max(0, planned - startNames.length)
  const verdict = { ok: false, pardon: false, failCount, planned, doneCount, missing, notStarted, reason: '' }
  if (exitCode === 0) {
    return { ...verdict, ok: true, reason: '宿主退出码 0' }
  }
  if (planned === 0) {
    return { ...verdict, reason: planMatch
      ? `报告计划执行 0 项（${planLine.trim()}），空片或零计划不能按收尾噪声放行`
      : '报告未见计划行（[集成测试] 执行 N/M 项），不能按收尾噪声放行' }
  }
  if (failCount > 0) {
    return { ...verdict, reason: `报告 FAIL ${failCount} 项` }
  }
  if (doneCount >= planned) {
    // 主动停止和 #211 的自然退出竞速不同，即使发生在末例 TIME 之后也要报错。
    if ([124, 130, 143].includes(exitCode)) {
      return { ...verdict, reason: `宿主超时或被中断（退出码 ${exitCode}），不能按收尾噪声放行` }
    }
    return { ...verdict, ok: true, pardon: true, reason: `报告零失败且 ${doneCount}/${planned} 项全部取得终态（收尾退出噪声放行）` }
  }
  const parts = []
  if (missing.length > 0) parts.push(`${missing.length} 项有始无终（${missing.join('；')}）`)
  if (notStarted > 0) parts.push(`${notStarted} 项未开始`)
  return { ...verdict, reason: `计划 ${planned} 项仅 ${doneCount} 项取得终态：${parts.join('，')}` }
}

export function runTestHost({ executable, args, env, mode = resolveTestHostMode(), timeoutMs = 15 * 60_000, stdout = process.stdout, stderr = process.stderr, reportPath }) {
  if (mode === 'desktop' && process.platform !== 'win32') {
    throw new Error('独立桌面仅支持 Windows')
  }
  if (mode !== 'desktop' && mode !== 'foreground') {
    throw new Error(`未知测试宿主模式：${mode}`)
  }
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new Error(`测试宿主超时必须为正数：${timeoutMs}`)
  }
  const reportFd = reportPath ? openReport(reportPath, stderr) : -1
  const report = (data) => { if (reportFd >= 0) writeReportAll(reportFd, data) }
  const windowsWrapper = process.platform === 'win32'
  const command = windowsWrapper ? 'powershell.exe' : executable
  const commandArgs = windowsWrapper
    ? ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', hiddenDesktopScript,
      Buffer.from(JSON.stringify({ executable, args, cwd: process.cwd(), mode, parentPid: process.pid }), 'utf8').toString('base64')]
    : args
  return new Promise((resolve, reject) => {
    // POSIX 下每片独占进程组，保留管道和引用；Windows 仍由包装层的 Job Object 回收进程树。
    const child = spawn(command, commandArgs, { env, windowsHide: windowsWrapper, detached: !windowsWrapper })
    let stopCode = 0
    // 最近输出环形缓冲（超时/信号停止时随原因就地输出——分清「超时截断」
    // 与「真失败」、定位断点用例，不必回读报告；只留尾部行防复读洪流）
    const TAIL_LINES = 20
    const tailLines = []
    const noteTail = (chunk) => {
      for (const line of chunk.toString().split('\n')) {
        if (line.length === 0) continue
        tailLines.push(line)
        if (tailLines.length > TAIL_LINES) tailLines.shift()
      }
    }
    const writeStop = (reason) => {
      const head = `[testHost] ${reason}，结束本次测试宿主进程树\n`
      const tail = tailLines.length > 0
        ? `[testHost] 最近输出（最后 ${tailLines.length} 行）：\n${tailLines.join('\n')}\n`
        : ''
      // 原始输出已经逐块落盘，快照仅供终端查看，不能再向报告写一遍 START/TIME。
      report(head)
      stderr.write(head + tail)
    }
    const stop = (code, reason) => {
      if (stopCode) return
      stopCode = code
      writeStop(reason)
      if (windowsWrapper) {
        child.kill()
        return
      }
      // 单杀主进程无法结束持有 stdout/stderr 的后代，close 会一直等；卡住的宿主也可能不响应 TERM。
      if (!child.pid) return
      try {
        process.kill(-child.pid, 'SIGKILL')
      } catch (error) {
        // 进程组可能已在超时边界退出。
        if (error.code !== 'ESRCH') {
          stderr.write(`[testHost] 结束宿主进程组失败：${error.message}\n`)
          child.kill('SIGKILL')
        }
      }
      // 独立会话也可能继承写端。停止后不再等它们发 EOF；正常退出仍由 close 排空输出。
      child.stdout.destroy()
      child.stderr.destroy()
    }
    const onSigint = () => stop(130, '收到 SIGINT')
    const onSigterm = () => stop(143, '收到 SIGTERM')
    const timeout = setTimeout(() => stop(124, `超过 ${timeoutMs} ms`), timeoutMs)
    process.on('SIGINT', onSigint)
    process.on('SIGTERM', onSigterm)
    const cleanup = () => {
      clearTimeout(timeout)
      process.off('SIGINT', onSigint)
      process.off('SIGTERM', onSigterm)
    }
    child.stdout.on('data', (chunk) => { noteTail(chunk); report(chunk); stdout.write(chunk) })
    child.stderr.on('data', (chunk) => { noteTail(chunk); report(chunk); stderr.write(chunk) })
    child.on('error', (error) => {
      report(`[testHost] 启动失败 ${error.message}\n`)
      if (reportFd >= 0) closeSync(reportFd)
      cleanup(); reject(error)
    })
    child.on('close', (code) => {
      const finalCode = stopCode || (code ?? 1)
      report(`[testHost] 宿主退出码 ${finalCode}\n`)
      if (reportFd >= 0) closeSync(reportFd)
      cleanup(); resolve(finalCode)
    })
  })
}
