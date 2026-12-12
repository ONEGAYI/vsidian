import { spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { lstat, mkdir, mkdtemp, open, opendir, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { windowsRendererLauncher } from './windowsRendererLauncher'
import { linuxLaunch } from './linuxRendererLauncher'
import { toolFileIdentity } from './addons/addonTools'
import type { AddonProgramProfile } from '../shared/rendererExecution'

export interface SandboxStep extends AddonProgramProfile {
  readonly path: string
  readonly realPath: string
  readonly identity: string
  readonly runtimeIdentity: readonly string[]
  readonly runtime: readonly string[]
  readonly inputs: ReadonlyMap<string, Buffer>
  readonly outputs: readonly string[]
  readonly timeoutMs: number
  readonly signal?: AbortSignal
  current(): Promise<boolean>
}

export interface StepResult {
  status: 'ok' | 'error' | 'limit' | 'cancelled' | 'expired' | 'timeout' | 'unavailable' | 'missing-output'
  exitCode?: number
  stdout: string
  stderr: string
  outputs?: Map<string, Buffer>
}

const windows = process.platform === 'win32'
const maxBytes = 12_000_000
const maxLog = 128_000
const failure = (status: StepResult['status']): StepResult => ({ status, stdout: '', stderr: '' })

/** 可写区只容纳本次副本和中间文件。运行中和退出时均检查，不能沿程序创建的链接遍历。 */
async function withinBudget(work: string, finished = false): Promise<boolean> {
  let count = 0
  let size = 0
  const queue = [work]
  for (const dir of queue) {
    for await (const entry of await opendir(dir)) {
      if (++count > 512) return false
      const path = join(dir, entry.name)
      const info = await lstat(path)
      if (info.isDirectory()) {
        // 运行期不在不可信目录里再开句柄，避免检查后目录被换成链接。
        if (finished) queue.push(path)
      } else if (!info.isFile() || info.nlink !== 1 || (size += info.size) > 64_000_000) return false
    }
  }
  return true
}

interface Launch {
  command: string
  args: readonly string[]
  env: NodeJS.ProcessEnv
}

/** 只启动受信系统隔离器。关闭时等管道也退场，绝不把超时/取消误当作程序退出。 */
async function launch(root: string, spec: Launch, timeout: number, signal?: AbortSignal, monitor = true): Promise<StepResult> {
  if (signal?.aborted) return failure('cancelled')
  return new Promise(resolve => {
    const child = spawn(spec.command, spec.args, { cwd: root, env: spec.env, windowsHide: true, shell: false })
    let stopped: StepResult['status'] | undefined
    const stop = (reason: StepResult['status']) => {
      if (stopped) return
      stopped = reason
      if (windows && monitor) child.stdin.end()
      else child.kill('SIGKILL')
    }
    const cancel = () => stop('cancelled')
    signal?.addEventListener('abort', cancel, { once: true })
    const watchdog = setTimeout(() => stop('timeout'), timeout)
    let checking = false
    const timer = monitor ? setInterval(async () => {
      if (checking) return
      checking = true
      try {
        if (!await withinBudget(join(root, 'work'))) stop('limit')
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') stop('unavailable')
      } finally { checking = false }
    }, 100) : undefined
    const logs: Buffer[][] = [[], []]
    let bytes = 0
    for (const [i, stream] of [child.stdout, child.stderr].entries()) stream.on('data', (chunk: Buffer) => {
      if ((bytes += chunk.length) > maxLog) stop('limit')
      else logs[i].push(chunk)
    })
    child.on('error', () => stop('unavailable'))
    child.stdin.on('error', () => {})
    child.on('close', code => {
      clearInterval(timer)
      clearTimeout(watchdog)
      signal?.removeEventListener('abort', cancel)
      const [stdout, stderr] = logs.map(chunks => Buffer.concat(chunks).toString('utf8'))
      resolve({ status: stopped ?? (code === 0 ? 'ok' : 'error'), stdout, stderr,
        exitCode: stopped ? undefined : code ?? undefined })
    })
  })
}

async function prepareWindows(root: string, signal?: AbortSignal): Promise<StepResult> {
  const SystemRoot = process.env.SystemRoot!
  const command = join(SystemRoot, 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe')
  await writeFile(join(root, 'launcher.cs'), windowsRendererLauncher, { flag: 'wx' })
  return launch(root, { command, args: ['/noconfig', '/nologo', '/platform:x64', '/r:System.dll', '/out:launcher.exe', 'launcher.cs'],
    env: { SystemRoot, TEMP: root, TMP: root } }, 15000, signal, false)
}

/** 不按名称反复打开可替换的程序。只有核对过身份的同一文件句柄能写入私有副本。 */
async function copyProgramFile(src: string, dst: string, identity: string) {
  const file = await open(src, 'r')
  try {
    const info = await file.stat({ bigint: true })
    if (!info.isFile() || info.size > 256_000_000n || toolFileIdentity(info) !== identity) throw Error()
    const out = await open(dst, 'wx', 0o500)
    try {
      const chunk = Buffer.alloc(128 * 1024)
      for (let offset = 0; offset < Number(info.size);) {
        const { bytesRead } = await file.read(chunk, 0, Math.min(chunk.length, Number(info.size) - offset), offset)
        if (!bytesRead) throw Error()
        await out.writeFile(chunk.subarray(0, bytesRead))
        offset += bytesRead
      }
    } finally { await out.close() }
    if (toolFileIdentity(await file.stat({ bigint: true })) !== identity) throw Error()
  } finally { await file.close() }
}

/** 每阶段只使用本程序声明的安装文件。重建同名私有路径，使中间产物里的字体等绝对地址仍能使用。
 * 启动前后另外由调用者核对路径保存记录、文件身份、来源版本与授权。 */
async function stage(root: string, s: SandboxStep): Promise<string> {
  const work = join(root, 'work')
  const runtime = join(root, 'runtime')
  await mkdir(work)
  await mkdir(runtime)
  const bin = join(runtime, 'bin', 'host')
  await mkdir(bin, { recursive: true })
  const executable = join(bin, basename(s.path))
  await copyProgramFile(s.realPath, executable, s.identity)
  let size = 0
  for (const [index, file] of s.runtime.entries()) {
    if (s.signal?.aborted) break
    const src = resolve(dirname(s.path), file)
    const dst = resolve(bin, file)
    const info = await lstat(src)
    if (relative(runtime, dst).startsWith('..') || !info.isFile() || info.nlink !== 1 ||
        relative(src, await realpath(src)) || (size += info.size) > 256_000_000) throw Error()
    await mkdir(dirname(dst), { recursive: true })
    await copyProgramFile(src, dst, s.runtimeIdentity[index])
  }
  for (const [name, data] of s.inputs) {
    const dst = join(work, name)
    await mkdir(dirname(dst), { recursive: true })
    await writeFile(dst, data, { flag: 'wx' })
  }
  return executable
}

async function runStep(root: string, spec: SandboxStep): Promise<StepResult> {
  const work = join(root, 'work')
  const executable = await stage(root, spec)
  if (spec.signal?.aborted) return failure('cancelled')
  if (!await spec.current()) return failure('expired')
  const system = process.env.SystemRoot
  const paths = Object.fromEntries(Object.entries(spec.runtimePaths ?? {}).map(([key, dirs]) => [
    key, dirs.map(dir => dir === '.' ? '../runtime' : '../runtime/' + dir).join(windows ? ';' : ':'),
  ]))
  if (windows) {
    const id = randomUUID().replaceAll('-', '')
    await writeFile(join(root, 'profile'), 'Vsidian.Renderer.' + id)
    if (spec.windowsRuntimeAlias) await writeFile(join(root, 'alias-request'), 'VsidianRun' + id)
    // 只供启动器写入目标进程的环境，不传给编译器或启动器自身。
    await writeFile(join(root, 'paths'), Object.entries(paths).map(([key, value]) => key + '=' + value).join('\n'))
  }
  const program = windows ? {
    command: join(root, 'launcher.exe'), args: [executable, ...spec.args],
    env: { SystemRoot: system, WINDIR: system, HOME: work, TEMP: work, TMP: work,
      APPDATA: work, USERPROFILE: work, LOCALAPPDATA: work, PATH: dirname(executable) },
  } : linuxLaunch(root, executable, spec.args, paths)
  const result = await launch(root, program, spec.timeoutMs, spec.signal)
  if (result.status !== 'ok' && result.status !== 'error') return result
  if (windows) {
    if (result.exitCode !== 0) return { ...result, status: 'unavailable', exitCode: undefined }
    result.exitCode = Number(await readFile(join(root, 'exit'), 'ascii'))
    if (result.exitCode !== 0) result.status = 'error'
  } else if (result.stderr.startsWith('bwrap:') || result.stderr.startsWith('sandbox:')) {
    return { ...result, status: 'unavailable', exitCode: undefined }
  }
  if (result.status !== 'ok') return result
  if (!await withinBudget(work, true)) return { ...result, status: 'limit' }
  const outputs = new Map<string, Buffer>()
  let total = 0
  for (const name of spec.outputs) {
    const file = join(work, name)
    const info = await lstat(file).catch(() => undefined)
    if (!info?.isFile() || info.nlink !== 1 || relative(file, await realpath(file))) return { ...result, status: 'missing-output' }
    if ((total += info.size) > maxBytes) return { ...result, status: 'limit' }
    outputs.set(name, await readFile(file))
  }
  return { ...result, outputs }
}

/** 私有目录只在本次链内存活。每一程序的可写区、运行目录和 LPAC 身份均不复用。 */
export async function runIsolated(steps: readonly SandboxStep[], parent = tmpdir()): Promise<StepResult[]> {
  const root = await mkdtemp(join(parent, 'vsidian-run-'))
  const results: StepResult[] = []
  try {
    if (windows) {
      const setup = await prepareWindows(root, steps[0].signal)
      if (setup.status !== 'ok') return [{ ...setup, status: setup.status === 'cancelled' ? 'cancelled' : 'unavailable' }]
    }
    const files = new Map(steps[0].inputs)
    let outputSize = 0
    for (const step of steps) {
      const result = await runStep(root, { ...step, inputs: files })
      results.push(result)
      if (!result.outputs) break
      for (const [name, data] of result.outputs) {
        if ((outputSize += data.length) > maxBytes) {
          result.status = 'limit'
          delete result.outputs
          return results
        }
        files.set(name, data)
      }
      if (steps.length !== results.length) {
        for (const path of ['work', 'runtime', 'exit', 'alias-request']) {
          await rm(join(root, path), { recursive: true, force: true, maxRetries: 4 })
        }
      }
    }
  } catch {
    results.push(failure('unavailable'))
  } finally {
    if (windows && (await lstat(join(root, 'owned')).catch(() => undefined) ||
        await lstat(join(root, 'alias-owned')).catch(() => undefined))) {
      throw Error('sandbox cleanup required: ' + root)
    }
    try {
      await rm(root, { recursive: true, force: true, maxRetries: 5 })
    } catch {
      // 同样走宿主清场告警。不要把可能包含输入文件名的原始系统异常回传给页面。
      throw Error('sandbox cleanup required: ' + root)
    }
  }
  return results
}
