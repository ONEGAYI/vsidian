import { isAbsolute, normalize } from 'node:path'
import type { AddonExportCodeFenceTarget, AddonExportLocation, AddonExportNeeds, AddonExportOutput, AddonExportTheme, AddonExportFormat } from '../shared/addonExportApi'
import type { AddonExecutionFailure, AddonExecutionJob, AddonExecutionResult } from '../shared/rendererExecution'
import { isToolName } from '../shared/addonTools'
import { extractFenceSpansFromText } from '../shared/markdownDoc'
import { fenceCopyCode } from '../shared/mermaid'
import { t } from '../shared/i18n'
import type { AddonExportExecutionPool, AddonExportExecutionResult, AddonFencePlan } from './addons/addonExportConverters'
import { unsafePermissionText, type PermissionRequest, type PermissionService } from './permissionService'
import type { RendererOrigin, RendererReferences } from './rendererReferences'

/** 只从导出宿主持有的固定输入取位置与内容，不用展开后外层文档的路径。 */
export interface ExportFence {
  readonly target: AddonExportCodeFenceTarget
  readonly version: AddonExportLocation['version']
  readonly from: number
  readonly line: number
}

export function scanExportFences(snapshot: { fsPath: string; text: string; version: string | number }): ExportFence[] {
  const { fsPath: notePath, version } = snapshot
  const normalized = snapshot.text.replace(/\r\n?/g, '\n')
  const lines = normalized.split('\n')
  let i = 0, offset = 0
  return extractFenceSpansFromText(normalized).map((span) => {
    const { info, from } = span
    while (offset < from) offset += lines[i++].length + 1
    const language = info.trim().split(/\s+/u, 1)[0].toLowerCase()
    const target = Object.freeze({ kind: 'code-fence', info, language, source: fenceCopyCode(span), notePath } as const)
    return Object.freeze({ target, version, from, line: i + 1 })
  })
}

export interface ExportPermission extends PermissionRequest {
  readonly tool?: string
  /** 程序的调用入口；target 为实际目标。 */
  readonly path?: string
}

export interface ExportPreflightServices {
  permissions: PermissionService
  references: RendererReferences
  rootOf(source: string): string
  /** 只用受控执行的静默入口，不能借批量确认请求持久授权。 */
  execution?: {
    identify(origin: RendererOrigin, tool: string): Promise<
      { status: 'allowed'; request: PermissionRequest; path: string } | { status: AddonExecutionFailure }>
    run(origin: RendererOrigin, job: AddonExecutionJob, options: { signal: AbortSignal }): Promise<AddonExecutionResult>
  }
  /** 只返回选中的原条目。空集合表示全部拒绝但继续；undefined 表示取消整个输出。 */
  choose(rows: readonly ExportPermission[], signal: AbortSignal): Promise<readonly ExportPermission[] | undefined>
}

export interface ExportBatchOptions {
  /** PDF 被动预览只用已有许可，缺项就地保留源码。正式输出再整批确认。 */
  preview?: boolean
  purpose: AddonExportLocation['purpose']
  theme: AddonExportTheme
  format: AddonExportFormat
  pool: AddonExportExecutionPool
  signal: AbortSignal
}

export interface ExportWarning {
  index: number
  source: string
  line: number
  from: number
  reason: string
}

export interface ExportBatch {
  readonly warnings: readonly ExportWarning[]
  /** 只处理加入预检的转换器。undefined 交回原有路径；失败须保留原围栏。 */
  render(index: number): Promise<AddonExportExecutionResult | undefined>
  /** 交付或复用本批产物前复核是否已失效。 */
  current(index: number): boolean
  /** 只保留已交付图片的失效条件，不延长转换会话、文件访问或执行能力。 */
  retainPermissions(indices: readonly number[]): ExportArtifactLease
  dispose(): void
}

export interface ExportArtifactLease {
  readonly invalidated: AbortSignal
  current(remount?: boolean): boolean
  dispose(): void
}

type Plan = Extract<AddonFencePlan, { ok: true }>
interface Item {
  plan: Plan
  origin: RendererOrigin
  needs: Map<string, ExportPermission>
  tracked: Map<string, PermissionRequest>
  operation?: AbortController
}

// 程序身份包括调用入口及其安装文件身份，不能仅用真实路径或程序名复用许可。
const keyOf = (r: PermissionRequest & { program?: string }) =>
  JSON.stringify([r.consumer, r.source, r.operation, r.target, r.program])

/** 缓存只持有来源根、提供者代次和已使用的权限，不能再调用 convert 或 output。
 *  仅本次许可可显示当次保存结果，但不能随页面重新装载而再次交付。 */
function retainArtifact(
  permissions: PermissionService, rootOf: ExportPreflightServices['rootOf'], items: Item[], valid: boolean,
): ExportArtifactLease {
  const invalidated = new AbortController()
  const expire = () => invalidated.abort()
  const providers = new Set<AbortSignal>()
  const checks = new Set<() => boolean>()
  const sources = new Map<string, string>()
  const requests = new Map<string, PermissionRequest>()
  let once = false
  let disposed = false
  for (const { origin, plan, tracked } of items) {
    sources.set(origin.source, origin.root)
    if (plan.providerSignal) providers.add(plan.providerSignal)
    if (plan.providerCurrent) checks.add(plan.providerCurrent)
    for (const [key, request] of tracked) {
      requests.set(key, request)
      if (origin.allowsOnce?.(request)) once = true
    }
  }
  const off = permissions.onChange(change => {
    if (change.revoked && [...requests.values()].some(change.affects)) expire()
  })
  for (const signal of providers) {
    if (signal.aborted) valid = false
    signal.addEventListener('abort', expire, { once: true })
  }
  // 根内相对读取没有授权记录；外部动态读取与预检声明一样，按实际记录复核。
  const grants = [...requests.values()].map(request => ({ request, id: permissions.find(request) }))
  return {
    invalidated: invalidated.signal,
    current(remount = false) {
      permissions.refresh()
      return valid && !invalidated.signal.aborted && !(remount && once) &&
        [...sources].every(([source, root]) => rootOf(source) === root) &&
        [...checks].every(check => check()) &&
        grants.every(({ request, id }) => id === undefined || permissions.find(request) === id)
    },
    dispose() {
      if (disposed) return
      disposed = true
      valid = false
      off()
      for (const signal of providers) signal.removeEventListener('abort', expire)
    },
  }
}

function validNeeds(needs: AddonExportNeeds): boolean {
  return !!needs && typeof needs === 'object' && !Array.isArray(needs) &&
    (needs.reads === undefined || Array.isArray(needs.reads) && needs.reads.length <= 128 &&
      needs.reads.every(ref => typeof ref === 'string' && ref.length > 0 && ref.length <= 32768)) &&
    (needs.tools === undefined || Array.isArray(needs.tools) && needs.tools.length <= 8 && needs.tools.every(isToolName))
}

/** 预检阶段不建转换会话。不解析组件传来的来源、宿主或程序路径。 */
async function collect(
  services: ExportPreflightServices, item: Item, programs: Map<string, ExportPermission>,
): Promise<string | undefined> {
  const { plan, origin, needs } = item
  if (!validNeeds(plan.needs)) return t('host.exportPreflight.required')
  for (const reference of new Set(plan.needs.reads)) {
    const match = services.references.plan(origin, reference)
    if ('status' in match) return t('host.exportPreflight.required')
    if (match.external) needs.set(keyOf(match.request), match.request)
  }
  for (const tool of new Set(plan.needs.tools)) {
    const key = JSON.stringify([origin.addonId, origin.source, tool])
    let program = programs.get(key)
    if (!program) {
      const result = await services.execution?.identify(origin, tool)
      if (result?.status !== 'allowed') return t('host.exportPreflight.toolUnavailable', { tool })
      program = { ...result.request, tool, path: result.path }
      programs.set(key, program)
    }
    needs.set(keyOf(program), program)
  }
}

/**
 * 输入按实际出现顺序传入，保留相同来源在不同位置的每次出现。选择仅绑定本次预检中
 * 声明了该项的围栏，不写入权限表。调用者负责在 finally 中释放批次和执行池。
 */
export async function prepareExportBatch(
  services: ExportPreflightServices, fences: readonly ExportFence[], options: ExportBatchOptions,
): Promise<ExportBatch | undefined> {
  const { permissions, references, execution, rootOf } = services
  const { purpose, format, theme, pool, signal } = options
  if (signal.aborted) return
  const warnings = new Map<number, ExportWarning>()
  const items = new Map<number, Item>()
  const once = new Set<string>()
  const programs = new Map<string, ExportPermission>()
  let closed = false

  function warn(index: number, reason: string) {
    const { line, from, target } = fences[index]
    if (!warnings.has(index)) warnings.set(index, { index, line, from, source: target.notePath, reason })
    return { ok: false, reason: warnings.get(index)!.reason } as const
  }

  const off = permissions.onChange(change => {
    if (!change.revoked) return
    for (const [index, item] of items) {
      if (![...item.tracked.values()].some(change.affects)) continue
      warn(index, t('host.exportPreflight.expired'))
      item.operation?.abort()
    }
  })
  function dispose() {
    closed = true
    off()
    signal.removeEventListener('abort', dispose)
    once.clear()
    for (const item of items.values()) item.operation?.abort()
  }
  signal.addEventListener('abort', dispose, { once: true })

  function current(index: number) {
    permissions.refresh()
    return items.get(index)?.origin.current() === true
  }

  async function render(index: number): Promise<AddonExportExecutionResult | undefined> {
    signal.throwIfAborted()
    const warning = warnings.get(index)
    if (warning) return { ok: false, reason: warning.reason }
    const item = items.get(index)
    if (!item) return
    if (!current(index) || item.operation) return warn(index, t('host.exportPreflight.expired'))
    const operation = item.operation = new AbortController()
    const active = () => !operation.signal.aborted && item.origin.current()
    const origin: RendererOrigin = {
      ...item.origin, current: active,
      track(request) {
        // 执行服务在启动前重算实际程序与配置身份。不得将这次确认绑定到替换后的程序。
        if (request.operation === 'execute' && !item.needs.has(keyOf(request))) {
          warn(index, t('host.exportPreflight.expired'))
          operation.abort()
        } else item.origin.track?.(request)
      },
    }
    const tools = new Set([...item.needs.values()].map(row => row.tool))
    let failure: string | undefined
    const output: AddonExportOutput = {
      async read(reference) {
        const result = await references.access(origin, reference, 'read')
        if (result.status !== 'allowed') {
          failure = t('host.exportPreflight.readFailed', { reference })
          return result
        }
        return { status: 'allowed', bytes: Buffer.from(result.data!, 'base64') }
      },
      async run(job) {
        if (!active()) return { status: 'expired', diagnostics: [] }
        if (!execution || !job.steps.every(step => tools.has(step.tool))) {
          failure = t('host.exportPreflight.denied')
          return { status: 'denied', diagnostics: [] }
        }
        const result = await execution.run(origin, job, { signal: operation.signal })
        if (result.status !== 'ok') {
          const failedTool = result.tool ?? (job.steps.length === 1 ? job.steps[0].tool : undefined)
          failure = failedTool
            ? t('host.exportPreflight.runToolFailed', { tool: failedTool })
            : t('host.exportPreflight.runFailed')
        }
        return result
      },
    }
    try {
      const result = await item.plan.convert(output, operation.signal)
      signal.throwIfAborted()
      if (!current(index)) return warn(index, t('host.exportPreflight.expired'))
      if (!result.ok) return warn(index, result.reason)
      // 不能因调用者忽略权限失败而发布缓存图。
      return failure ? warn(index, failure) : { ...result, bytes: new Uint8Array(result.bytes) }
    } finally {
      operation.abort()
    }
  }

  let ready = false
  try {
    for (const [index, { target, version, from }] of fences.entries()) {
      if (closed) return
      const location = Object.freeze({ purpose, version, from })
      const plan = await pool.preflight({ target, format, theme, location })
      if (!plan) continue
      if (!plan.ok) { warn(index, plan.reason); continue }
      const source = target.notePath
      if (!isAbsolute(source) || normalize(source) !== source || unsafePermissionText.test(source)) {
        warn(index, t('host.exportPreflight.required'))
        continue
      }
      const root = rootOf(source)
      const tracked = new Map<string, PermissionRequest>()
      const needs = new Map<string, ExportPermission>()
      const origin: RendererOrigin = {
        source, root, addonId: plan.addonId,
        current: () => !closed && !warnings.has(index) && plan.current() && rootOf(source) === root,
        track: request => tracked.set(keyOf(request), request),
        allowsOnce: request => needs.has(keyOf(request)) && once.has(keyOf(request)),
      }
      const item = { origin, plan, needs, tracked }
      items.set(index, item)
      try {
        const error = await collect(services, item, programs)
        if (error) warn(index, error)
        for (const [key, row] of needs) tracked.set(key, row)
      } catch { warn(index, t('host.exportPreflight.required')) }
    }
    if (closed) return
    const missing = new Map<string, ExportPermission>()
    for (const item of items.values()) {
      if (!item.origin.current()) continue
      for (const [key, row] of item.needs) if (permissions.find(row) === undefined) missing.set(key, row)
    }
    if (missing.size && !options.preview) {
      const selected = await services.choose([...missing.values()], signal)
      if (!selected || closed) return
      const allowed = new Set(selected)
      for (const [key, row] of missing) if (allowed.has(row)) once.add(key)
    }
    for (const [index, item] of items) {
      if (!current(index)) warn(index, t('host.exportPreflight.expired'))
      else for (const key of item.needs.keys()) {
        if (missing.has(key) && !once.has(key)) { warn(index, t('host.exportPreflight.denied')); break }
      }
    }
    ready = true
    return {
      render, current, dispose, get warnings() { return [...warnings.values()] },
      retainPermissions: indices => retainArtifact(permissions, rootOf,
        indices.map(index => items.get(index)!), indices.every(current)),
    }
  } finally {
    if (!ready) dispose()
  }
}
