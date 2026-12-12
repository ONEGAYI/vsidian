import { isToolName } from './addonTools'
import type { AddonReferenceFailure, AddonRendererSource } from './rendererReferences'

/** 由组件宿主在 setup 时固定。不从工作区设置、围栏或页面接收命令行。 */
export interface AddonProgramProfile {
  readonly args: readonly string[]
  /** 相对于程序目录的安装文件白名单，使用 /。最多上行两级，不能越过安装根。 */
  readonly runtime?: readonly string[]
  /** 工具自有的搜索路径变量。值相对于私有安装副本根，. 表示副本根；不能改系统环境。 */
  readonly runtimePaths?: Readonly<Record<string, readonly string[]>>
  /** 仅 Windows：兼容会枚举程序所在盘符各级祖先的工具。临时别名由宿主分配。 */
  readonly windowsRuntimeAlias?: true
}

export type AddonExecutionInput = { readonly name: string } & (
  | { readonly text: string }
  | { readonly bytes: Uint8Array }
  | { readonly reference: string }
)

export interface AddonExecutionStep {
  /** setup.tools.register 登记的名称，不是路径。 */
  readonly tool: string
  /** 本步允许交给后续工具及调用者的顶层文件。 */
  readonly outputs: readonly string[]
}

export interface AddonExecutionJob {
  /** 初始输入供各步骤共用。reference 仍按来源和读取授权逐项核验。 */
  readonly inputs: readonly AddonExecutionInput[]
  readonly steps: readonly AddonExecutionStep[]
  /** 每个程序的时限，默认 30 秒，上限 60 秒。 */
  readonly timeoutMs?: number
}

export type AddonExecutionFailure = AddonReferenceFailure | 'restricted' | 'unconfigured' | 'unavailable'
  | 'timeout' | 'cancelled' | 'error' | 'limit' | 'missing-output'

/** engineKey 是已获持久授权的程序链分区。缓存命中前仍须重新查询，并验证全部文件依赖。 */
export type AddonExecutionQuery = { status: 'allowed'; engineKey?: string } | { status: AddonExecutionFailure; tool?: string }

export interface AddonExecutionDiagnostic {
  tool: string
  exitCode?: number
  stdout: string
  stderr: string
}

export type AddonExecutionResult = { diagnostics: readonly AddonExecutionDiagnostic[] } & (
  | { status: 'ok'; outputs: readonly { name: string; bytes: Uint8Array }[]; engineKey?: string }
  | { status: AddonExecutionFailure; tool?: string; reference?: string }
)

export interface AddonRendererExecution {
  /** 静默检查各程序的路径、身份与已有授权，不启动程序。 */
  query(source: AddonRendererSource, tools: readonly string[]): Promise<AddonExecutionQuery>
  /** 不给 event 则始终静默。申请须在当前挂载内的可信点击/确认键回调中同步发起。 */
  run(source: AddonRendererSource, job: AddonExecutionJob, options?: {
    event?: Event; signal?: AbortSignal
  }): Promise<AddonExecutionResult>
}

// 内部 JSON 桥。诊断与产物都有单独预算，限制必须先于打开文件或分配大块内存。
export interface ExecutionJob extends Omit<AddonExecutionJob, 'inputs'> {
  inputs: readonly ({ name: string } & ({ text: string } | { data: string } | { reference: string }))[]
}
export type ExecutionCommand = { action: 'query'; tools: readonly string[] }
  | { action: 'run' | 'request'; job: ExecutionJob }

export type ExecutionResult = { diagnostics: readonly AddonExecutionDiagnostic[] } & (
  | { status: 'allowed'; engineKey?: string }
  | { status: 'ok'; outputs: { name: string; data: string }[]; engineKey?: string }
  | { status: AddonExecutionFailure; tool?: string; reference?: string }
)

function safeName(name: unknown, runtime = false): name is string {
  return typeof name === 'string' && !!name && name.length <= 384 &&
    !/[\x00-\x1f\x7f\u2028-\u202e\u2066-\u2069\\<>:"|?*]/.test(name) &&
    (runtime || !/\.(?:dll|exe|com|cmd|bat|ps1|so|dylib|manifest)$/i.test(name)) &&
    name.split('/').every(part => !!part && !/[.\s]$/.test(part) &&
      !/^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(part))
}

export function isProgramProfile(value: unknown): value is AddonProgramProfile {
  const p = value as AddonProgramProfile
  return Array.isArray(p?.args) && p.args.length <= 128 &&
    p.args.every((v: unknown) => typeof v === 'string' && v.length <= 2048 && !/[\x00-\x1f]/.test(v)) &&
    p.args.join(' ').length < 16000 &&
    (p.windowsRuntimeAlias === undefined || p.windowsRuntimeAlias === true) &&
    (p.runtimePaths === undefined || validRuntimePaths(p.runtimePaths)) &&
    (p.runtime === undefined || Array.isArray(p.runtime) && p.runtime.length <= 4096 &&
      p.runtime.every((v: unknown) => typeof v === 'string' && safeName(v.replace(/^(?:\.\.\/){1,2}/, ''), true)))
}

function validRuntimePaths(paths: AddonProgramProfile['runtimePaths']): boolean {
  if (!paths || typeof paths !== 'object' || Array.isArray(paths) || Object.keys(paths).length > 16) return false
  const reserved = /^(?:(?:LD_|DYLD_|NODE_|PYTHON|COMPLUS_|DOTNET_|COR_|APPDOMAIN_|LC_).*|PATH|SYSTEMROOT|WINDIR|HOME|TMP|TEMP|TMPDIR|USERPROFILE|LOCALAPPDATA|APPDATA|COMSPEC|SHELL|LANG)$/
  let total = 0
  return Object.entries(paths).every(([key, dirs]) => /^[A-Z][A-Z0-9_]{1,63}$/.test(key) && !reserved.test(key) &&
    Array.isArray(dirs) && dirs.length > 0 && dirs.length <= 8 &&
    dirs.every(dir => (dir === '.' || safeName(dir, true) && !dir.includes(';')) && (total += dir.length) <= 4096))
}

const data = (v: unknown): v is string => typeof v === 'string' && v.length <= 16_000_000 &&
  v.length % 4 === 0 && !/[^A-Za-z0-9+/=]/.test(v) &&
  (v.indexOf('=') === -1 || v.indexOf('=') === v.length - (v.endsWith('==') ? 2 : 1))
const reference = (v: unknown): v is string => typeof v === 'string' && !!v && v.length <= 32768

export function isExecutionJob(value: unknown): value is ExecutionJob {
  const job = value as ExecutionJob
  const used = new Set<string>()
  function add(name: unknown): name is string {
    if (!safeName(name) || used.has(name.toLowerCase())) return false
    used.add(name.toLowerCase())
    return true
  }
  let total = 0
  return Array.isArray(job?.inputs) && job.inputs.length <= 128 &&
    job.inputs.every(input => add(input?.name) && Object.keys(input).length === 2 &&
      (typeof input.text === 'string' ? (total += input.text.length) <= 12_000_000
        : data(input.data) ? (total += input.data.length * 3 / 4) <= 12_000_000 : reference(input.reference))) &&
    Array.isArray(job.steps) && job.steps.length > 0 && job.steps.length <= 8 &&
    job.steps.every(step => isToolName(step?.tool) && Object.keys(step).length === 2 &&
      Array.isArray(step.outputs) && step.outputs.length <= 16 &&
      step.outputs.every((name: unknown) => add(name) && !name.includes('/'))) &&
    (job.timeoutMs === undefined || Number.isInteger(job.timeoutMs) && job.timeoutMs > 0 && job.timeoutMs <= 60000)
}

export function isExecutionCommand(value: unknown): value is ExecutionCommand {
  const c = value as ExecutionCommand
  return c?.action === 'query' ? Array.isArray(c.tools) && c.tools.length > 0 && c.tools.length <= 8 && c.tools.every(isToolName)
    : (c?.action === 'request' || c?.action === 'run') && isExecutionJob(c.job)
}

export function isExecutionResult(value: unknown): value is ExecutionResult {
  const r = value as ExecutionResult
  if (!Array.isArray(r?.diagnostics) || r.diagnostics.length > 8 || !r.diagnostics.every(d => isToolName(d?.tool) &&
    (d.exitCode === undefined || Number.isSafeInteger(d.exitCode)) && typeof d.stdout === 'string' &&
    typeof d.stderr === 'string' && d.stdout.length + d.stderr.length <= 128_000)) return false
  if ((r.status === 'allowed' || r.status === 'ok') && r.engineKey !== undefined &&
      (typeof r.engineKey !== 'string' || !/^[a-f0-9]{64}$/.test(r.engineKey))) return false
  if (r.status === 'allowed') return true
  if (r.status === 'ok') {
    let total = 0
    return Array.isArray(r.outputs) && r.outputs.length <= 128 &&
      r.outputs.every(f => safeName(f?.name) && data(f.data) && (total += f.data.length) <= 16_000_512)
  }
  return ['no-source', 'expired', 'permission-required', 'denied', 'not-found', 'inaccessible', 'too-large',
    'restricted', 'unconfigured', 'unavailable', 'timeout', 'cancelled', 'error', 'limit', 'missing-output'].includes(r.status) &&
    (r.tool === undefined || isToolName(r.tool)) && (r.reference === undefined || reference(r.reference))
}
