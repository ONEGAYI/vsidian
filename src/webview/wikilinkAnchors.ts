// 双链锚点的只读查询。来源与目标来自编辑器当前字段，不允许组件传入任意目标。
// 查询回包按当前实例、阶段、宿主会话、代次与请求 ID 拒收；每帧单独签发候选。
import type {
  AddonSuggestionItem, AddonSuggestionQuery, AddonSuggestionResult, AddonWikilinkHeading,
  AddonWikilinkHeadingQuery, AddonWikilinkBlock, AddonWikilinkBlockQuery,
} from '../shared/addonSuggestions'
import { t } from '../shared/i18n'
import type { HostToWebview, WikilinkBlockItem, WikilinkHeadingItem } from '../shared/protocol'
import type { WikilinkTargetField } from '../shared/wikilinkField'
import type { WikilinkQueryDeps } from './wikilinkFiles'

type AnchorResult = Extract<HostToWebview, { kind: 'wikilink.heading.query.result' | 'wikilink.block.query.result' }>
type AnchorEntry =
  | { stage: 'heading'; original: WikilinkHeadingItem; version?: number }
  | { stage: 'block'; original: WikilinkBlockItem; version: number; generation: number }

export interface AnchorFrame {
  stage: 'heading' | 'block'
  status: 'ready' | 'noWorkspace' | 'notFound' | 'notMd' | 'readError' | 'targetAmbiguous' | 'targetPending'
  items: readonly AddonSuggestionItem[]
}

interface AnchorRequest {
  source: { sessionId: string; docUri: string }
  field: WikilinkTargetField
  target: string
  query: string
  generation: number
  signal: AbortSignal
  reqId?: number
  timer?: ReturnType<typeof setTimeout>
  rechecking?: boolean
  afterCheck?: () => void
  receive(result: AnchorResult): void
  entries: Map<string, { candidate: AddonSuggestionItem; entry: AnchorEntry }>
}

export class WikilinkAnchors {
  private request?: AnchorRequest
  private generation = 0
  private status: AnchorFrame['status'] = 'ready'

  constructor(private readonly deps: WikilinkQueryDeps) {}

  /** 同一帧的块凭据共享目标版本。失效时旧行仍可见，但不能作为当前结果上报。 */
  get blockResultVersion(): number | undefined {
    const req = this.request
    if (!req || req.rechecking || !this.valid(req)) return
    const entry = req.entries.values().next().value?.entry
    return entry?.stage === 'block' ? entry.version : undefined
  }

  bind(
    field: WikilinkTargetField, target: string, query: string,
    { stage, signal, publish }: AddonSuggestionQuery, fault: (error: unknown) => void,
  ): AddonWikilinkHeadingQuery | AddonWikilinkBlockQuery | undefined {
    const source = this.deps.current()
    if (!source || signal.aborted || field.stage !== stage || (stage !== 'heading' && stage !== 'block')) return
    const start = (render: (result: AnchorResult, req: AnchorRequest) => readonly AddonSuggestionItem[]): AddonSuggestionResult => {
      if (signal.aborted || this.request) return { status: 'failed' }
      const req: AnchorRequest = {
        source, field, target, query, signal, generation: 0, entries: new Map(),
        receive: result => {
          try {
            if (result.status === 'unavailable') publish({ status: 'failed' })
            else publish(render(result, req))
          } catch (error) {
            fault(error)
          }
        },
      }
      this.request = req
      signal.addEventListener('abort', () => {
        clearTimeout(req.timer)
        if (this.request === req) this.request = undefined
      }, { once: true })
      this.send(req)
      return { status: 'loading' }
    }
    const scope = { embed: field.embed, target, query, from: field.anchorFrom, to: field.anchorTo }
    if (stage === 'heading') return {
      ...scope, stage,
      headings: transform => start((result, req) => {
        if (result.kind !== 'wikilink.heading.query.result') return []
        const items = (result.items ?? []).map(original => {
          const { line, level, duplicate, heading } = original
          const candidate: AddonWikilinkHeading = Object.freeze({
            id: 'heading:' + line, label: heading, insertText: heading,
            subtitle: t('wikilinkSuggest.heading.meta', { level, line }),
            wikilink: Object.freeze({ stage: 'heading', line, level, duplicate }),
          })
          req.entries.set(candidate.id, { candidate, entry: { stage, original, version: result.targetVersion } })
          return candidate
        })
        return transform ? transform(items) : items
      }),
    }
    return {
      ...scope, stage,
      blocks: transform => start((result, req) => {
        if (result.kind !== 'wikilink.block.query.result') return []
        const items = (result.items ?? []).map(original => {
          const { line, lineCount, blockId, snippet } = original
          const candidate: AddonWikilinkBlock = Object.freeze({
            id: 'block:' + line, label: blockId ? snippet + ' ^' + blockId : snippet,
            insertText: blockId,
            subtitle: t('wikilinkSuggest.block.meta', { line, count: lineCount }),
            wikilink: Object.freeze({ stage: 'block', line, lineCount, blockId }),
          })
          req.entries.set(candidate.id, { candidate,
            entry: { stage, original, version: result.targetVersion ?? 0, generation: req.generation } })
          return candidate
        })
        return transform ? transform(items) : items
      }),
    }
  }

  private valid(req: AnchorRequest): boolean {
    const current = this.deps.current()
    return req === this.request && !req.signal.aborted &&
      current?.docUri === req.source.docUri && current.sessionId === req.source.sessionId
  }

  private send(req: AnchorRequest): void {
    clearTimeout(req.timer)
    req.timer = undefined
    if (!this.valid(req)) return
    req.generation = ++this.generation
    req.reqId = this.deps.nextId()
    if (!req.rechecking) req.entries.clear()
    const kind = req.field.stage === 'block' ? 'wikilink.block.query' : 'wikilink.heading.query'
    this.deps.send({ kind, ...req.source, reqId: req.reqId,
      generation: req.generation, target: req.target, query: req.query })
  }

  invalidate(): void {
    const req = this.request
    if (!req || !this.valid(req)) return
    // 全库广播也可能来自来源笔记。旧帧只供重查比对，不能直接确认或跨两次失效兑现。
    req.rechecking = true
    req.afterCheck = undefined
    req.reqId = undefined
    clearTimeout(req.timer)
    req.timer = setTimeout(() => this.send(req), 300)
  }

  cancelIntent(): void {
    if (this.request) this.request.afterCheck = undefined
  }

  refresh(): void {
    if (this.request) this.send(this.request)
  }

  handleResult(message: AnchorResult): void {
    const req = this.request
    if (!req || !this.valid(req) || req.reqId !== message.reqId || req.generation !== message.generation ||
      req.source.docUri !== message.docUri || req.source.sessionId !== message.sessionId) return
    if ((req.field.stage === 'block') !== (message.kind === 'wikilink.block.query.result')) return
    const afterCheck = req.afterCheck
    req.afterCheck = undefined
    req.rechecking = false
    req.entries.clear()
    if (message.status === 'unavailable') {
      this.status = message.reason === 'no-workspace' ? 'noWorkspace'
        : message.reason === 'target-not-md' ? 'notMd'
        : message.reason === 'read-error' ? 'readError'
        : message.reason === 'target-ambiguous' ? 'targetAmbiguous'
        : message.reason === 'target-pending' ? 'targetPending'
        : 'notFound'
    } else {
      this.status = 'ready'
    }
    req.receive(message)
    if (this.valid(req) && req.reqId === message.reqId) afterCheck?.()
  }

  frame(stage: AnchorFrame['stage'], items: readonly AddonSuggestionItem[]): AnchorFrame {
    return { stage, status: this.status, items }
  }

  resolve(
    signal: AbortSignal, field: WikilinkTargetField, target: string, item: AddonSuggestionItem,
    onVerified: (candidate: AddonSuggestionItem) => void,
  ): AnchorEntry | undefined {
    const req = this.request
    if (!req || !this.valid(req) || req.signal !== signal || field.stage !== req.field.stage ||
      req.target !== target || req.field.innerFrom !== field.innerFrom || req.field.embed !== field.embed ||
      req.field.anchorFrom !== field.anchorFrom || req.field.anchorTo !== field.anchorTo) return
    const issued = req.entries.get(item.id)
    if (issued && item.wikilink === issued.candidate.wikilink) {
      const previous = issued.entry
      if (!req.rechecking) return previous
      req.afterCheck = () => {
        const next = req.entries.get(item.id)
        const fresh = next?.entry
        if (!next || !fresh || previous.version === undefined || fresh.version !== previous.version ||
            fresh.original.id !== previous.original.id || fresh.original.alias !== previous.original.alias) return
        if (previous.stage === 'heading') {
          if (fresh.stage !== 'heading' || fresh.original.heading !== previous.original.heading ||
              fresh.original.level !== previous.original.level || fresh.original.duplicate !== previous.original.duplicate) return
        } else if (fresh.stage !== 'block' || fresh.original.blockId !== previous.original.blockId ||
            fresh.original.snippet !== previous.original.snippet || fresh.original.lineCount !== previous.original.lineCount) return
        onVerified(next.candidate)
      }
    }
    if (req.timer !== undefined) this.send(req)
    return undefined
  }
}
