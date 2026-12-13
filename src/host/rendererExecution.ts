import { dirname, isAbsolute, relative, sep } from 'node:path'
import { createHash } from 'node:crypto'
import { addonPermissionConsumer } from '../shared/permissions'
import { isToolName } from '../shared/addonTools'
import {
  isExecutionCommand, isExecutionJob, type AddonExecutionFailure, type AddonExecutionJob, type AddonExecutionQuery,
  type AddonExecutionResult, type ExecutionCommand, type ExecutionJob, type ExecutionResult,
} from '../shared/rendererExecution'
import type { RendererProgram } from './addons/addonTools'
import { type PermissionRequest, type PermissionService, unsafePermissionText } from './permissionService'
import type { RendererOrigin, RendererReferences } from './rendererReferences'
import { readResourceSnapshot } from './resourceSnapshot'
import { runIsolated, type SandboxStep } from './rendererSandbox'

export type ExecutionChoice = 'once' | 'note' | 'directory' | 'workspace'
export interface ExecutionConfirmation {
  consumer: string
  source: string
  directory: string
  workspace?: string
  programs: readonly {
    tool: string
    path: string
    target: string
    count: number
    runtimeRoot: string
  }[]
}
type Origin = RendererOrigin & { allowsOnce?(request: PermissionRequest): boolean }
type Identity = { status: 'allowed'; request: PermissionRequest; path: string; program: RendererProgram }
type Check = Identity | { status: AddonExecutionFailure }

const failed = (status: AddonExecutionFailure, tool?: string): AddonExecutionResult => ({ status, tool, diagnostics: [] })

/** 同一个判定口服务于在场围栏和导出快照。先核实整条链，再复制输入；程序只见本步的私有副本。 */
export class RendererExecution {
  private running = 0
  private readonly waiting = new Set<() => void>()

  constructor(
    private readonly permissions: PermissionService,
    private readonly references: RendererReferences,
    private readonly resolve: (addonId: string, tool: string) => Promise<RendererProgram | undefined>,
    private readonly trusted: () => boolean,
    private readonly choose: (confirmation: ExecutionConfirmation) => PromiseLike<ExecutionChoice | undefined>,
    private readonly runSteps: typeof runIsolated = runIsolated,
  ) {}

  /** 多张图同时入场时共用两个执行位。移交时不先释放计数，避免新请求抢占。 */
  private acquire(signal: AbortSignal): Promise<boolean> {
    if (this.running < 2) {
      this.running++
      return Promise.resolve(true)
    }
    if (signal.aborted || this.waiting.size >= 16) return Promise.resolve(false)
    return new Promise(resolve => {
      const cancel = () => { this.waiting.delete(start); resolve(false) }
      const start = () => {
        this.waiting.delete(start)
        signal.removeEventListener('abort', cancel)
        resolve(true)
      }
      this.waiting.add(start)
      signal.addEventListener('abort', cancel, { once: true })
    })
  }

  private release() {
    const next = this.waiting.values().next()
    if (next.done) this.running--
    else next.value()
  }

  async identify(origin: Origin, tool: string): Promise<Check> {
    const { addonId, source, root } = origin
    if (!origin.current()) return { status: 'expired' }
    if (!this.trusted()) return { status: 'restricted' }
    if (!source || !isAbsolute(source) || !isAbsolute(root)) return { status: 'no-source' }
    const rel = relative(root, source)
    if (!isToolName(tool) || !addonId || unsafePermissionText.test(addonId + source + root) ||
        !rel || isAbsolute(rel) || rel === '..' || rel.startsWith('..' + sep)) return { status: 'denied' }
    const note = await readResourceSnapshot(source, source, () => origin.current(), Number.MAX_SAFE_INTEGER,
      { query: true, rejectHardLinks: true })
    if (!origin.current()) return { status: 'expired' }
    if (note.status !== 'allowed') return { status: 'denied' }
    const program = await this.resolve(addonId, tool)
    if (!origin.current()) return { status: 'expired' }
    if (!program) return { status: 'unconfigured' }
    const { path, realPath, identity, profile, runtimeIdentity } = program
    if (unsafePermissionText.test(path + realPath)) return { status: 'denied' }
    // 绑定实际程序、完整调用配置及每个运行文件的身份；避免向授权存储复制数千条安装路径。
    const programId = createHash('sha256').update(JSON.stringify([tool, path, identity, profile, runtimeIdentity])).digest('hex')
    const request: PermissionRequest = { consumer: addonPermissionConsumer(addonId), source,
      operation: 'execute', target: realPath, program: programId }
    origin.track?.(request)
    return { status: 'allowed', request, path, program }
  }

  private allowed(origin: Origin, request: PermissionRequest): boolean {
    return this.permissions.find(request) !== undefined || origin.allowsOnce?.(request) === true
  }

  /** 用本次实际检查过的程序及安装清单分区，不把路径或权限记录暴露给页面。 */
  private engineKey(origin: Origin, tools: Map<string, Identity>, order: readonly string[]) {
    const ids = order.map(name => tools.get(name)!.request.program!)
    return this.permissions.cachePartition(addonPermissionConsumer(origin.addonId), origin.source, 'engine.v1', ...ids)
  }

  async query(origin: Origin, tools: readonly string[]): Promise<AddonExecutionQuery> {
    if (!isExecutionCommand({ action: 'query', tools })) return { status: 'denied' }
    const checks = new Map<string, Identity>()
    for (const tool of tools) {
      const result = await this.identify(origin, tool)
      if (result.status !== 'allowed') return { status: result.status, tool }
      checks.set(tool, result)
    }
    for (const [tool, { request }] of checks) {
      if (!this.allowed(origin, request)) return { status: 'permission-required', tool }
    }
    if (!origin.current()) return { status: 'expired' }
    return { status: 'allowed', ...(!origin.allowsOnce && { engineKey: this.engineKey(origin, checks, tools) }) }
  }

  /** 宿主导出从已核实的来源快照调用。不给 request 时即使缺权限也绝不弹框。 */
  async run(origin: Origin, job: AddonExecutionJob, options: {
    request?: boolean; signal?: AbortSignal
  } = {}): Promise<AddonExecutionResult> {
    if (options.signal?.aborted) return failed('cancelled')
    if (!Array.isArray(job?.inputs) || job.inputs.length > 128 || !Array.isArray(job.steps) || job.steps.length > 8 ||
        !job.steps.every(step => Array.isArray(step?.outputs))) return failed('denied')
    const inputs: ExecutionJob['inputs'][number][] = []
    let bytes = 0
    for (const input of job.inputs) {
      if (!input || typeof input !== 'object') return failed('denied')
      if ('bytes' in input) {
        if (!(input.bytes instanceof Uint8Array) || Object.keys(input).length !== 2) return failed('denied')
        if ((bytes += input.bytes.length) > 12_000_000) return failed('too-large')
        inputs.push({ name: input.name, data: Buffer.from(input.bytes).toString('base64') })
      } else inputs.push({ ...input })
    }
    return this.dispatch(origin, { ...job, inputs, steps: job.steps.map(step => ({ ...step, outputs: [...step.outputs] })) }, options)
  }

  private async dispatch(origin: Origin, job: ExecutionJob, options: {
    request?: boolean; signal?: AbortSignal
  }): Promise<AddonExecutionResult> {
    if (options.signal?.aborted) return failed('cancelled')
    if (!isExecutionJob(job)) return failed('denied')
    const controller = new AbortController()
    const cancel = () => controller.abort()
    const tracked = new Set<PermissionRequest>()
    const current = () => !controller.signal.aborted && origin.current() && this.trusted()
    const track = (request: PermissionRequest) => { tracked.add(request); origin.track?.(request) }
    const stop = this.permissions.onChange(change => {
      if (change.revoked && [...tracked].some(change.affects)) cancel()
    })
    const timer = setInterval(() => { if (!current()) cancel() }, 200)
    options.signal?.addEventListener('abort', cancel, { once: true })
    try {
      const result = await this.execute({ ...origin, track }, job, options.request === true, controller.signal)
      if (options.signal?.aborted) return failed('cancelled')
      if (!current()) return failed(this.trusted() ? 'expired' : 'restricted')
      return result
    } catch (error) {
      if (error instanceof Error && error.message.startsWith('sandbox cleanup required:')) console.error(error.message)
      return failed('unavailable')
    } finally {
      clearInterval(timer)
      options.signal?.removeEventListener('abort', cancel)
      stop()
    }
  }

  private async execute(origin: Origin, job: ExecutionJob, request: boolean, signal: AbortSignal): Promise<AddonExecutionResult> {
    const { source, addonId } = origin
    const current = () => !signal.aborted && this.trusted() && origin.current()
    const tools = new Map<string, Identity>()
    const once = new Set<string>()
    const stillSame = async (tool: string, id: Identity) => {
      if (!current()) return false
      const check = await this.identify(origin, tool)
      return current() && check.status === 'allowed' && check.request.target === id.request.target &&
        check.request.program === id.request.program
    }
    for (const { tool } of job.steps) {
      if (tools.has(tool)) continue
      const id = await this.identify(origin, tool)
      if (id.status !== 'allowed') return failed(id.status, tool)
      tools.set(tool, id)
    }
    // 一次 run 只确认一次。已授权步骤不加入选择，不能借此扩大原来的授权范围。
    const missing = [...tools].filter(([, id]) => !this.allowed(origin, id.request))
    if (missing.length) {
      const first = missing[0][0]
      if (!request) return failed('permission-required', first)
      if (!current()) return failed('expired')
      const workspace = this.permissions.workspace(source)
      const programs = missing.map(([tool, { path, request, program }]) => ({
        tool, path, target: request.target, count: program.runtimeIdentity.length, runtimeRoot: program.runtimeRoot,
      }))
      const choice = await this.choose({ consumer: addonPermissionConsumer(addonId), source, programs,
        directory: dirname(source), workspace })
      if (!choice) return failed('denied', first)
      // 对话框等待期间任意一步换了身份，都不能凭旧确认写入其余步骤。
      for (const [tool, id] of tools) {
        if (!await stillSame(tool, id)) return failed('expired', tool)
      }
      if (choice === 'once') {
        for (const [tool] of missing) once.add(tool)
      } else {
        const validScope = () => current() && (choice !== 'workspace' ||
          !!workspace && this.permissions.workspace(source) === workspace)
        const grants = missing.map(([tool, id]) => ({ ...id.request, tool, entryPath: id.path }))
        if (!await this.permissions.grantAll(grants, 'program', validScope, choice)) {
          return failed('expired', first)
        }
      }
    }

    // 所有编译根均为该笔记的祖先。只取全链共同拥有、且不收窄默认边界的那一段。
    const roots = [...tools.values()].map(id => this.permissions.compilationRoot(id.request) ?? origin.root)
    const root = roots.reduce((narrow, candidate) => candidate.length > narrow.length ? candidate : narrow)
    const resources = { ...origin, root: root.length < origin.root.length ? root : origin.root }
    const inputs = new Map<string, Buffer>()
    let size = 0
    for (const input of job.inputs) {
      if (!current()) return failed('expired')
      let bytes: Buffer
      if ('reference' in input) {
        const result = await this.references.access(resources, input.reference, 'read')
        if (result.status !== 'allowed') return { status: result.status, reference: input.reference, diagnostics: [] }
        bytes = Buffer.from(result.data!, 'base64')
      } else bytes = 'text' in input ? Buffer.from(input.text) : Buffer.from(input.data, 'base64')
      if ((size += bytes.length) > 12_000_000) return failed('too-large')
      inputs.set(input.name, bytes)
    }
    const valid = async () => {
      for (const [tool, id] of tools) {
        if (!await stillSame(tool, id) || (!once.has(tool) && !this.allowed(origin, id.request))) return false
      }
      return current()
    }
    const steps: SandboxStep[] = job.steps.map(({ tool, outputs }) => {
      const { path, realPath, identity, profile, runtimeIdentity } = tools.get(tool)!.program
      return { path, realPath, identity, runtimeIdentity, args: profile.args, runtime: profile.runtime ?? [], inputs, outputs, signal,
        runtimePaths: profile.runtimePaths, windowsRuntimeAlias: profile.windowsRuntimeAlias,
        timeoutMs: job.timeoutMs ?? 30_000, current: valid }
    })
    if (!await this.acquire(signal)) return failed('limit')
    let results
    try {
      if (!await valid()) return failed('expired')
      results = await this.runSteps(steps)
    } finally { this.release() }
    if (!await valid()) return failed('expired')
    const diagnostics = results.map(({ exitCode, stdout, stderr }, i) => ({ tool: job.steps[i].tool, exitCode, stdout, stderr }))
    const last = results[results.length - 1]
    if (last.status !== 'ok') return { status: last.status, tool: diagnostics[diagnostics.length - 1].tool, diagnostics }
    if (results.length !== steps.length) return failed('unavailable')
    const outputs: { name: string; bytes: Uint8Array }[] = []
    let outputSize = 0
    for (const [index, step] of results.entries()) {
      for (const [name, bytes] of step.outputs!) {
        if ((outputSize += bytes.length) > 12_000_000) return { status: 'limit', diagnostics, tool: job.steps[index].tool }
        outputs.push({ name, bytes: new Uint8Array(bytes) })
      }
    }
    return { status: 'ok', outputs, diagnostics,
      ...(!once.size && !origin.allowsOnce && { engineKey: this.engineKey(origin, tools, job.steps.map(s => s.tool)) }) }
  }

  async handle(origin: Origin, command: ExecutionCommand, signal: AbortSignal): Promise<ExecutionResult> {
    if (command.action === 'query') return { ...await this.query(origin, command.tools), diagnostics: [] }
    const result = await this.dispatch(origin, command.job, { signal, request: command.action === 'request' })
    if (result.status !== 'ok') return result
    return { ...result, outputs: result.outputs.map(({ name, bytes }) => ({ name, data: Buffer.from(bytes).toString('base64') })) }
  }
}
