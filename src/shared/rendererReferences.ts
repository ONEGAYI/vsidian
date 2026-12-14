import type { AddonRendererMode } from './addonRenderers'
import { isExecutionCommand, isExecutionResult, type ExecutionCommand, type ExecutionResult } from './rendererExecution'

/** 平台签发的围栏实例句柄。仅原对象可用；不序列化、不可跨组件或跨挂载复用。 */
export interface AddonRendererSource {
  /** 本次挂载或取图的局部标识，不是可长期复用的缓存键。 */
  readonly id: string
}

/** 查询与读取共用的状态；只有已核准的读取能返回文件内容。 */
export type AddonReferenceFailure =
  | 'no-source' | 'expired' | 'permission-required' | 'denied' | 'not-found' | 'inaccessible' | 'too-large'

export type AddonReferenceQuery = { status: 'allowed' } | { status: AddonReferenceFailure }
export type AddonReferenceRead = { status: 'allowed'; bytes: Uint8Array } | { status: AddonReferenceFailure }

/** 屏外先作废结果；回到视口时以 visible: true 补送最近一次状态。恢复可读也属于 changed。 */
export interface AddonRendererDependencyChange {
  readonly kind: 'changed' | 'deleted' | 'inaccessible'
  readonly visible: boolean
}

/** 引用为执行宿主路径原文，不接受 URL。宿主确定来源、组件和可用范围。 */
export interface AddonRendererReferences {
  /** 静默检查；缺少越界授权时不探测目标。 */
  query(source: AddonRendererSource, reference: string): Promise<AddonReferenceQuery>
  /** 只用现有授权读取，不弹窗。 */
  read(source: AddonRendererSource, reference: string): Promise<AddonReferenceRead>
  /** 仅从本次挂载内的可信点击或确认按键同步调用。宿主确认后读取本次内容。 */
  request(source: AddonRendererSource, reference: string, event: Event): Promise<AddonReferenceRead>
  /** 挂载退场、换代或撤权时失效。失效后不可再复用已缓存的结果。 */
  onDidInvalidate(source: AddonRendererSource, listener: () => void): { dispose(): void }
  /** 在挂载中成功读取后，按引用原文订阅一项可持续访问的依赖。退场自动释放。 */
  watch?(source: AddonRendererSource, reference: string, listener: (change: AddonRendererDependencyChange) => void): { dispose(): void }
  /** 同一执行宿主、组件和来源笔记的稳定缓存分区。无有效来源返回 undefined；分区不代表读取许可。 */
  cachePartition?(source: AddonRendererSource): Promise<string | undefined>
}

// 以下为平台内部桥协议，不向组件下发真实来源路径或传输凭据。
export type RendererTarget = { kind: 'main' } | { kind: 'live'; portId: string } | { kind: 'reading'; occurrence: string }

export interface RendererBinding {
  addonId: string
  generation: number
  providerId: string
  mode: AddonRendererMode
  language: string
  code: string
  from: number
  version: number
  target: RendererTarget
  /** 只有 Live 正文挂载随原围栏移动，弹窗与取图仍固定版本。 */
  liveMount?: true
}

export type ReferenceAction = 'query' | 'read' | 'request'
export type ReferenceResult = { status: 'allowed'; data?: string } | { status: AddonReferenceFailure }
export const REFERENCE_MAX_BYTES = 12_000_000

type Credential = {
  id: string
  token: string
  addonId: string
  generation: number
}

export type RendererRequest =
  | { kind: 'rendererSource.bind'; id: string; binding: RendererBinding }
  | { kind: 'rendererSource.release'; id: string }
  | (Credential & { kind: 'rendererSource.access'; reqId: number; action: ReferenceAction; reference: string })
  | (Credential & { kind: 'rendererSource.watch'; watchId: number; reference: string })
  | (Credential & { kind: 'rendererSource.unwatch'; watchId: number })
  | (Credential & { kind: 'rendererSource.execute'; reqId: number; command: ExecutionCommand })
  | (Credential & { kind: 'rendererSource.cancel'; reqId: number })

/** 仅用于 SSH 执行租约的内部往返，不向组件暴露机器信息。 */
export const EXECUTION_PULSE_MS = 2000
export const EXECUTION_LEASE_MS = 8000
export type RendererPulse = { kind: 'rendererSource.pulse'; id: string }

export type RendererReply =
  | RendererPulse
  | { kind: 'rendererSource.bound'; id: string; token?: string; partition?: string; remote?: true; reason?: 'no-source' | 'expired' }
  | { kind: 'rendererSource.invalidate'; id: string }
  | { kind: 'rendererSource.dependency'; id: string; watchId: number; change: AddonRendererDependencyChange['kind'] }
  | { kind: 'rendererSource.executed'; id: string; reqId: number; result: ExecutionResult }
  | { kind: 'rendererSource.result'; id: string; reqId: number; result: ReferenceResult }

const short = (v: unknown): v is string => typeof v === 'string' && !!v && v.length <= 2048
const index = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0

export function isRendererRequest(value: unknown): value is RendererRequest {
  const m = value as RendererRequest
  if (!short(m?.id)) return false
  if (m.kind === 'rendererSource.release') return true
  if (m.kind === 'rendererSource.execute' || m.kind === 'rendererSource.cancel') {
    return index(m.reqId) && short(m.token) && short(m.addonId) && index(m.generation) &&
      (m.kind === 'rendererSource.cancel' || isExecutionCommand(m.command))
  }
  if (m.kind === 'rendererSource.access' || m.kind === 'rendererSource.watch' || m.kind === 'rendererSource.unwatch') {
    if (!short(m.token) || !short(m.addonId) || !index(m.generation)) return false
    if (m.kind === 'rendererSource.unwatch') return index(m.watchId)
    if (typeof m.reference !== 'string' || m.reference.length > 32768) return false
    if (m.kind === 'rendererSource.watch') return index(m.watchId)
    return index(m.reqId) && (m.action === 'query' || m.action === 'read' || m.action === 'request')
  }
  if (m.kind !== 'rendererSource.bind') return false
  const b = m.binding
  return short(b?.addonId) && index(b.generation) && short(b.providerId) && short(b.language) &&
    (b.liveMount === undefined || b.liveMount === true && b.mode === 'live') &&
    (b.mode === 'reading' || b.mode === 'live') && typeof b.code === 'string' && b.code.length <= 2_000_000 &&
    index(b.from) && index(b.version) &&
    (b.target?.kind === 'main' || b.target?.kind === 'reading' && b.mode === 'reading' && short(b.target.occurrence) ||
      b.target?.kind === 'live' && b.mode === 'live' && short(b.target.portId))
}

export function isRendererReply(value: unknown): value is RendererReply {
  const m = value as RendererReply
  if (!short(m?.id)) return false
  if (m.kind === 'rendererSource.invalidate' || m.kind === 'rendererSource.pulse') return true
  if (m.kind === 'rendererSource.executed') return index(m.reqId) && isExecutionResult(m.result)
  if (m.kind === 'rendererSource.dependency') return index(m.watchId) &&
    (m.change === 'changed' || m.change === 'deleted' || m.change === 'inaccessible')
  if (m.kind === 'rendererSource.bound') return short(m.token)
    ? (m.remote === undefined || m.remote === true) && (m.partition === undefined || short(m.partition))
    : m.remote === undefined && m.partition === undefined && (m.reason === 'expired' || m.reason === 'no-source')
  if (m.kind !== 'rendererSource.result' || !index(m.reqId)) return false
  return m.result?.status === 'allowed'
    ? m.result.data === undefined || typeof m.result.data === 'string' && m.result.data.length <= REFERENCE_MAX_BYTES * 4 / 3
    : ['no-source', 'expired', 'permission-required', 'denied', 'not-found', 'inaccessible', 'too-large'].includes(m.result?.status)
}
