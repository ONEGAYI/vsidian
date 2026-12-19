import { basename, extname } from 'node:path'
import {
  validateAddonExportConverterDeclaration,
  type AddonExportConvertRequest,
  type AddonExportConvertResult,
  type AddonExportConverterDeclaration,
  type AddonExportConvertersContextApi,
  type AddonExportConverterSession,
  type AddonExportEmbedTarget,
  type AddonExportFormat,
  type AddonExportNeeds,
  type AddonExportOutput,
  type AddonExportPreflightRequest,
  type AddonExportTarget,
} from '../../shared/addonExportApi'
import { t } from '../../shared/i18n'

export type AddonExportFaultPhase = 'matches' | 'preflight' | 'createSession' | 'convert' | 'dispose'
export type AddonExportFaultHandler = (addonId: string, phase: AddonExportFaultPhase, error: unknown) => void

export interface AddonExportExecutionOptions {
  readonly signal: AbortSignal
  readonly timeoutMs?: number
  readonly disposeTimeoutMs?: number
  /** 可选的本次导出观察者；宿主故障暂停由注册表统一触发。 */
  readonly onAddonFault?: AddonExportFaultHandler
}

export type AddonExportExecutionResult = (
  | (Extract<AddonExportConvertResult, { ok: true }> & { readonly converterId: string; readonly providerKey: string })
  | Extract<AddonExportConvertResult, { ok: false }>
) & { readonly fellBackFrom?: AddonExportFormat }

export type AddonFencePlan = {
  ok: true
  addonId: string
  needs: AddonExportNeeds
  current(): boolean
  /** 已生成预览只保留登记检查与注销信号，不延长转换会话或输出权限。 */
  providerCurrent?(): boolean
  readonly providerSignal?: AbortSignal
  convert(output: AddonExportOutput, signal: AbortSignal): Promise<AddonExportExecutionResult>
} | { ok: false; reason: string }

export interface AddonExportExecutionPool {
  matchesEmbed(target: AddonExportEmbedTarget): boolean
  /** 未加入预检的旧转换器不在此处执行，保持原 Markdown 调用方式。 */
  preflight(request: AddonExportPreflightRequest): Promise<AddonFencePlan | undefined>
  /** 未匹配到提供者返回 undefined；选中后的失败由导出方决定如何降级。 */
  convert(request: AddonExportConvertRequest): Promise<AddonExportExecutionResult | undefined>
  /** 结束全部转换并等待组件清理；已有产物仍可复核至最终 dispose。 */
  finishSessions(): Promise<void>
  dispose(): Promise<void>
}

type RegistrationHandle = ReturnType<AddonExportConvertersContextApi['register']>

interface Registration {
  readonly addonId: string | undefined
  readonly registrationKey: string
  readonly declaration: AddonExportConverterDeclaration
  readonly lifetime: AbortController
}

type SelectProvider = (
  target: AddonExportTarget, isClosed: () => boolean, attempted?: ReadonlySet<Registration>,
) => Registration | undefined

function selectFence(candidates: Iterable<Registration>, language: string, available?: (entry: Registration) => boolean) {
  let builtin: Registration | undefined
  let addon: Registration | undefined
  for (const entry of candidates) {
    const { declaration } = entry
    if (declaration.kind !== 'code-fence' || !declaration.languages!.includes(language) || (available && !available(entry))) continue
    if (entry.addonId === undefined) builtin ??= entry
    else addon = entry
  }
  return addon ?? builtin
}

interface SessionSlot {
  readonly lifetime: AbortController
  readonly ready: Promise<AddonExportConverterSession>
  readonly unsubscribe: () => void
  session?: AddonExportConverterSession
}

const NOOP_HANDLE: RegistrationHandle = { dispose() {} }
const DEFAULT_TIMEOUT_MS = 30_000
const DEFAULT_DISPOSE_TIMEOUT_MS = 5_000
const TIMEOUT = Symbol('export-converter-timeout')

// 未声明后缀时只为可能是文本的附件调用 matches；显式声明可以接管这些格式。
const NON_TEXT_ATTACHMENTS = new Set([
  '.apng', '.avif', '.bmp', '.gif', '.heic', '.heif', '.ico', '.jpeg', '.jpg', '.jxl', '.png', '.psd', '.svg', '.svgz', '.tif', '.tiff', '.webp',
  '.aac', '.aiff', '.avi', '.flac', '.m4a', '.m4v', '.mkv', '.mov', '.mp3', '.mp4', '.mpeg', '.mpg', '.oga', '.ogg', '.ogv', '.opus', '.wav', '.webm', '.wma', '.wmv',
  '.otf', '.ttc', '.ttf', '.woff', '.woff2', '.7z', '.bz2', '.gz', '.rar', '.tar', '.xz', '.zip', '.zst',
  '.bin', '.dll', '.dmg', '.dylib', '.exe', '.iso', '.msi', '.so', '.wasm', '.pdf',
  '.doc', '.docx', '.epub', '.odf', '.odg', '.odp', '.ods', '.odt', '.ppt', '.pptx', '.xls', '.xlsx',
])

function matchesEmbedPath(declaration: AddonExportConverterDeclaration, filename: string): boolean {
  return declaration.kind === 'embed-file' && (declaration.extensions
    ? declaration.extensions.some(extension => filename.endsWith(extension))
    : !NON_TEXT_ATTACHMENTS.has(extname(filename)))
}

/** 宿主注册表。每次导出各有一组惰性会话，注销同时通知所有在途导出。 */
export class AddonExportConverterService {
  private readonly entries = new Set<Registration>()
  private nextRegistration = 0

  constructor(private readonly onAddonFault?: AddonExportFaultHandler) {}

  registerAddonConverter(addonId: string, declaration: AddonExportConverterDeclaration): RegistrationHandle {
    return this.register(addonId, declaration)
  }

  registerBuiltinConverter(declaration: AddonExportConverterDeclaration): RegistrationHandle {
    return this.register(undefined, declaration)
  }

  clearAddon(addonId: string): void {
    const removed = [...this.entries].filter((entry) => entry.addonId === addonId)
    for (const entry of removed) this.entries.delete(entry)
    for (const entry of removed) entry.lifetime.abort()
  }

  createExecutionPool(options: AddonExportExecutionOptions): AddonExportExecutionPool {
    // 已生成预览只需对比登记键，不在检查器里捕获笔记内容或整份执行计划。
    const checkProvider = (language: string, key: string) => () => selectFence(this.entries, language)?.registrationKey === key
    return createPool(options, () => {
      const candidates = [...this.entries]
      return (target, isClosed, attempted) => this.select(candidates, target, isClosed, attempted, options.onAddonFault)
    }, (entry, phase, error) => this.fault(entry, phase, error, options.onAddonFault), checkProvider)
  }

  mightMatchEmbedPath(filePath: string): boolean {
    const filename = basename(filePath).toLowerCase()
    for (const { declaration } of this.entries) if (matchesEmbedPath(declaration, filename)) return true
    return false
  }

  /** 目录预检只覆盖当前优先的组件；旧转换器即使使用同一语言也不改变启用条件。 */
  preflightLanguages(): ReadonlySet<string> {
    const languages = new Set<string>()
    for (const { addonId, declaration } of this.entries) {
      if (!addonId || declaration.kind !== 'code-fence') continue
      for (const language of declaration.languages!) {
        if (declaration.preflight) languages.add(language)
        else languages.delete(language)
      }
    }
    return languages
  }

  /** 没有选择加入的组件时，PDF 跳过图形预检，符合条件的预览仍可复用。 */
  hasPreflight(): boolean {
    for (const entry of this.entries) if (entry.addonId && entry.declaration.preflight) return true
    return false
  }

  private register(addonId: string | undefined, declaration: AddonExportConverterDeclaration): RegistrationHandle {
    let entry: Registration
    try {
      if (!validateAddonExportConverterDeclaration(declaration)) return NOOP_HANDLE
      const { id, title, kind, formats, languages, extensions, matches, preflight, createSession } = declaration
      if ([...this.entries].some((registered) => registered.addonId === addonId && registered.declaration.id === id)) {
        return NOOP_HANDLE
      }
      entry = {
        addonId,
        registrationKey: String(++this.nextRegistration),
        declaration: {
          id, title, kind, formats: [...formats],
          ...(kind === 'code-fence' ? { languages: [...languages!] } : { matches: matches!.bind(declaration) }),
          ...(extensions ? { extensions: [...extensions] } : {}),
          ...(preflight ? { preflight: preflight.bind(declaration) } : {}),
          createSession: createSession.bind(declaration),
        },
        lifetime: new AbortController(),
      }
    } catch {
      return NOOP_HANDLE
    }
    this.entries.add(entry)
    return { dispose: () => { if (this.entries.delete(entry)) entry.lifetime.abort() } }
  }

  private select(
    candidates: readonly Registration[], target: AddonExportTarget, isClosed: () => boolean,
    attempted?: ReadonlySet<Registration>, observer?: AddonExportFaultHandler,
  ): Registration | undefined {
    const available = (entry: Registration) => !attempted?.has(entry) && this.entries.has(entry)
    if (target.kind === 'code-fence') return selectFence(candidates, target.language.toLowerCase(), available)
    // 匹配器可能同步注销或触发故障隔离；按本轮快照遍历，只消费仍有效的登记。
    const filename = basename(target.fsPath).toLowerCase()
    for (const builtin of [false, true]) {
      for (const entry of candidates) {
        if (isClosed()) return undefined
        if ((entry.addonId === undefined) !== builtin || !available(entry) || !matchesEmbedPath(entry.declaration, filename)) continue
        try {
          if (entry.declaration.matches!(target) === true && this.entries.has(entry)) return entry
        } catch (error) {
          this.fault(entry, 'matches', error, observer)
        }
      }
    }
    return undefined
  }

  private fault(entry: Registration, phase: AddonExportFaultPhase, error: unknown, observer?: AddonExportFaultHandler): void {
    const { addonId } = entry
    // 旧登记已经释放时，迟到的失败不能暂停同 ID 的新代次。
    if (addonId === undefined) return
    if (this.entries.has(entry)) {
      notifyFault(this.onAddonFault, addonId, phase, error)
      if (this.entries.has(entry)) this.clearAddon(addonId)
    } else if (phase !== 'dispose') return
    notifyFault(observer, addonId, phase, error)
  }
}

function notifyFault(handler: AddonExportFaultHandler | undefined, addonId: string, phase: AddonExportFaultPhase, error: unknown): void {
  try {
    handler?.(addonId, phase, error)
  } catch {
    // 诊断回调不能阻断注销与导出降级。
  }
}

function createPool(
  { signal, timeoutMs = DEFAULT_TIMEOUT_MS, disposeTimeoutMs = DEFAULT_DISPOSE_TIMEOUT_MS }: AddonExportExecutionOptions,
  createSelector: () => SelectProvider,
  fault: (entry: Registration, phase: AddonExportFaultPhase, error: unknown) => void,
  checkProvider: (language: string, key: string) => () => boolean,
): AddonExportExecutionPool {
  const sessions = new Map<Registration, SessionSlot>()
  const inspecting = new Set<AbortController>()
  const matchedEmbeds = new WeakMap<AddonExportEmbedTarget, Registration>()
  const disposals = new Set<Promise<void>>()
  let state: 'active' | 'finished' | 'disposed' = signal.aborted ? 'disposed' : 'active'
  const isClosed = () => state !== 'active' || signal.aborted

  const release = (entry: Registration, session: AddonExportConverterSession): void => {
    const disposing = (async () => {
      const timeout = new AbortController()
      const timer = setTimeout(() => timeout.abort(new Error(t('host.addonExportConverterDisposeTimeout'))), disposeTimeoutMs)
      try {
        await waitFor(Promise.resolve(session.dispose()), timeout.signal)
      } catch (error) {
        fault(entry, 'dispose', error)
      } finally {
        clearTimeout(timer)
      }
    })()
    disposals.add(disposing)
    void disposing.then(() => disposals.delete(disposing))
  }
  const retire = (entry: Registration, slot: SessionSlot): void => {
    if (sessions.get(entry) !== slot) return
    sessions.delete(entry)
    slot.unsubscribe()
    slot.lifetime.abort()
    if (slot.session) release(entry, slot.session)
  }
  const finishSessions = async (): Promise<void> => {
    if (state === 'active') state = 'finished'
    for (const operation of inspecting) operation.abort()
    for (const [entry, slot] of sessions) retire(entry, slot)
    await Promise.all(disposals)
  }
  const dispose = (): Promise<void> => {
    state = 'disposed'
    signal.removeEventListener('abort', onAbort)
    return finishSessions()
  }
  const onAbort = () => { void dispose() }
  if (!isClosed()) signal.addEventListener('abort', onAbort, { once: true })

  const getSession = (entry: Registration): SessionSlot => {
    const existing = sessions.get(entry)
    if (existing) return existing
    const lifetime = new AbortController()
    const onRemove = () => retire(entry, slot)
    const ready = Promise.resolve().then(() => {
      lifetime.signal.throwIfAborted()
      return entry.declaration.createSession(lifetime.signal)
    }).then((session) => {
      if (!session || typeof session.dispose !== 'function' || typeof session.convert !== 'function') {
        throw new TypeError(t('host.addonExportConverterInvalidSession'))
      }
      // 会话创建忽略取消、晚于导出收尾才返回时，也必须回收。
      if (lifetime.signal.aborted) release(entry, session)
      else slot.session = session
      return session
    })
    const slot: SessionSlot = {
      lifetime, ready, unsubscribe: () => entry.lifetime.signal.removeEventListener('abort', onRemove),
    }
    sessions.set(entry, slot)
    entry.lifetime.signal.addEventListener('abort', onRemove, { once: true })
    return slot
  }

  const cancelled = () => ({ ok: false, reason: t('host.addonExportConverterCancelled') } as const)
  const pool = {
    async preflight(request: AddonExportPreflightRequest): Promise<AddonFencePlan | undefined> {
      if (isClosed()) return cancelled()
      const entry = createSelector()(request.target, isClosed)
      if (!entry?.addonId || !entry.declaration.preflight) return
      const providerCurrent = checkProvider(request.target.language.toLowerCase(), entry.registrationKey)
      const current = () => state !== 'disposed' && !signal.aborted && providerCurrent()
      const operation = new AbortController()
      const stop = () => operation.abort()
      const timer = setTimeout(() => operation.abort(TIMEOUT), timeoutMs)
      inspecting.add(operation)
      entry.lifetime.signal.addEventListener('abort', stop, { once: true })
      const { formats } = entry.declaration
      const format = formats.includes(request.format) ? request.format : formats[0]
      try {
        const needs = await waitFor(Promise.resolve(entry.declaration.preflight({ ...request, format }, operation.signal)), operation.signal)
        if (isClosed() || !current()) return cancelled()
        return {
          ok: true, addonId: entry.addonId, needs, current, providerCurrent, providerSignal: entry.lifetime.signal,
          // 仅允许原登记消费本次请求。即便同名组件重注册，也不能沿用上一代的选择。
          convert: async (output, signal) => current() && !signal.aborted
            ? await pool.convert(request, { entry, output, signal }) ?? cancelled() : cancelled(),
        }
      } catch (error) {
        if (isClosed() || !current()) return cancelled()
        if (operation.signal.reason === TIMEOUT) return { ok: false, reason: t('host.addonExportConverterTimeout') }
        fault(entry, 'preflight', error)
        return { ok: false, reason: t('host.addonExportConverterFailed') }
      } finally {
        clearTimeout(timer)
        inspecting.delete(operation)
        entry.lifetime.signal.removeEventListener('abort', stop)
      }
    },
    matchesEmbed(target) {
      const entry = !isClosed() && createSelector()(target, isClosed)
      if (!entry || isClosed()) return false
      matchedEmbeds.set(target, entry)
      return true
    },
    async convert(request: AddonExportConvertRequest, approved?: {
      entry: Registration; output: AddonExportOutput; signal: AbortSignal
    }): Promise<AddonExportExecutionResult | undefined> {
      if (isClosed()) return cancelled()
      const matched = request.target.kind === 'embed-file' ? matchedEmbeds.get(request.target) : undefined
      let entry = approved?.entry ?? (matched && !matched.lifetime.signal.aborted ? matched : createSelector()(request.target, isClosed))
      const attempted = new Set<Registration>()
      let retrySelect: SelectProvider | undefined
      let failure: Extract<AddonExportExecutionResult, { ok: false }> | undefined
      while (entry && !isClosed()) {
        if (entry.declaration.preflight && !approved) return { ok: false, reason: t('host.exportPreflight.required') }
        attempted.add(entry)
        const { formats } = entry.declaration
        const format = formats.includes(request.format) ? request.format : formats[0]
        const fallback = format === request.format ? {} : { fellBackFrom: request.format }
        const slot = getSession(entry)
        const operation = new AbortController()
        const onRetire = () => operation.abort()
        slot.lifetime.signal.addEventListener('abort', onRetire, { once: true })
        approved?.signal.addEventListener('abort', onRetire, { once: true })
        const timer = setTimeout(() => operation.abort(TIMEOUT), timeoutMs)
        let phase: AddonExportFaultPhase = 'createSession'
        try {
          const session = await waitFor(slot.ready, operation.signal)
          operation.signal.throwIfAborted()
          phase = 'convert'
          const result = await waitFor(Promise.resolve().then(() => {
            operation.signal.throwIfAborted()
            return session.convert({ ...request, format, ...(approved && { output: approved.output }) }, operation.signal)
          }), operation.signal)
          operation.signal.throwIfAborted()
          // 内置浏览器渲染器的 PNG 光栅化可能不可用；外部组件仍遵循已协商的公开格式契约。
          const svgFallback = entry.addonId === undefined && format === 'png' && formats.includes('svg')
          const checked = readResult(result, format, svgFallback)
          if (!checked) return { ok: false, reason: t('host.addonExportConverterInvalidResult'), ...fallback }
          if (!checked.ok) return { ...checked, ...fallback }
          return {
            ...checked, converterId: entry.declaration.id, providerKey: entry.registrationKey,
            ...(checked.format === request.format ? {} : { fellBackFrom: request.format }),
          }
        } catch (error) {
          if (isClosed()) return cancelled()
          if (entry.lifetime.signal.aborted) {
            failure = { ...cancelled(), ...fallback }
          } else if (operation.signal.reason === TIMEOUT) {
            if (phase === 'createSession' && !slot.session) retire(entry, slot)
            return { ok: false, reason: t('host.addonExportConverterTimeout'), ...fallback }
          } else if (operation.signal.aborted) {
            return { ...cancelled(), ...fallback }
          } else {
            fault(entry, phase, error)
            failure = { ok: false, reason: t('host.addonExportConverterFailed'), ...fallback }
          }
          retire(entry, slot)
        } finally {
          clearTimeout(timer)
          approved?.signal.removeEventListener('abort', onRetire)
          slot.lifetime.signal.removeEventListener('abort', onRetire)
        }
        if (isClosed() || approved) return failure ?? cancelled()
        // 首次回退时固定候选范围：重新选择当前可用的提供者，但连续新登记不能无限延长同一目标。
        retrySelect ??= createSelector()
        entry = retrySelect(request.target, isClosed, attempted)
      }
      return isClosed() ? cancelled() : failure
    },
    finishSessions,
    dispose,
  } satisfies AddonExportExecutionPool
  return pool
}

async function waitFor<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  let onAbort: () => void = () => {}
  const stopped = new Promise<never>((_resolve, reject) => {
    onAbort = () => reject(signal.reason)
    if (signal.aborted) onAbort()
    else signal.addEventListener('abort', onAbort, { once: true })
  })
  try { return await Promise.race([work, stopped]) } finally { signal.removeEventListener('abort', onAbort) }
}

function readResult(value: unknown, expectedFormat: AddonExportFormat, svgFallback: boolean): AddonExportConvertResult | undefined {
  if (typeof value !== 'object' || value === null) return undefined
  const { ok, format, bytes, alt, reason } = value as Record<string, unknown>
  if (ok === false && typeof reason === 'string') return { ok: false, reason }
  if (ok === true && (format === expectedFormat || (svgFallback && format === 'svg')) &&
      bytes instanceof Uint8Array && bytes.byteLength > 0 &&
      (alt === undefined || typeof alt === 'string')) {
    return { ok: true, format: svgFallback && format === 'svg' ? 'svg' : expectedFormat, bytes,
      ...(alt === undefined ? {} : { alt }) }
  }
  return undefined
}
