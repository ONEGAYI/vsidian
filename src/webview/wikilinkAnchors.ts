// 双链锚点的只读查询。来源与目标来自编辑器当前字段，不允许组件传入任意目标。
// 查询回包按当前实例、阶段、宿主会话、代次与请求 ID 拒收；每帧单独签发候选。
import type {
  AddonSuggestionItem, AddonSuggestionQuery, AddonWikilinkHeading, AddonWikilinkHeadingQuery,
} from '../shared/addonSuggestions'
import { t } from '../shared/i18n'
import type { HostToWebview, WikilinkHeadingItem } from '../shared/protocol'
import type { WikilinkTargetField } from '../shared/wikilinkField'
import type { WikilinkQueryDeps } from './wikilinkFiles'

export interface HeadingFrame {
  stage: 'heading'
  status: 'ready' | 'noWorkspace' | 'notFound' | 'notMd' | 'readError' | 'targetAmbiguous' | 'targetPending'
  items: readonly AddonSuggestionItem[]
}

interface HeadingRequest {
  source: { sessionId: string; docUri: string }
  field: WikilinkTargetField
  target: string
  query: string
  generation: number
  signal: AbortSignal
  reqId?: number
  timer?: ReturnType<typeof setTimeout>
  emit(items: readonly AddonWikilinkHeading[], failed: boolean): void
  entries: Map<string, { candidate: AddonWikilinkHeading; original: WikilinkHeadingItem }>
}

export class WikilinkAnchors {
  private request?: HeadingRequest
  private generation = 0
  private status: HeadingFrame['status'] = 'ready'

  constructor(private readonly deps: WikilinkQueryDeps) {}

  bind(
    field: WikilinkTargetField, target: string, query: string,
    { stage, signal, publish }: AddonSuggestionQuery, fault: (error: unknown) => void,
  ): AddonWikilinkHeadingQuery | undefined {
    const source = this.deps.current()
    if (!source || signal.aborted || stage !== 'heading' || field.stage !== stage) return
    return {
      stage, embed: field.embed, target, query, from: field.anchorFrom, to: field.anchorTo,
      headings: transform => {
        if (signal.aborted || this.request) return { status: 'failed' }
        const req: HeadingRequest = {
          source, field, target, query, signal, generation: ++this.generation, entries: new Map(),
          emit: (items, failed) => {
            try {
              if (failed) publish({ status: 'failed' })
              else publish(transform ? transform(items) : items)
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
      },
    }
  }

  private valid(req: HeadingRequest): boolean {
    const current = this.deps.current()
    return req === this.request && !req.signal.aborted &&
      current?.docUri === req.source.docUri && current.sessionId === req.source.sessionId
  }

  private send(req: HeadingRequest): void {
    clearTimeout(req.timer)
    req.timer = undefined
    if (!this.valid(req)) return
    req.reqId = this.deps.nextId()
    this.deps.send({ kind: 'wikilink.heading.query', ...req.source, reqId: req.reqId,
      generation: req.generation, target: req.target, query: req.query })
  }

  invalidate(): void {
    const req = this.request
    if (!req || !this.valid(req)) return
    req.entries.clear()
    req.reqId = undefined
    clearTimeout(req.timer)
    req.timer = setTimeout(() => this.send(req), 300)
  }

  handleHeadingResult(message: Extract<HostToWebview, { kind: 'wikilink.heading.query.result' }>): void {
    const req = this.request
    if (!req || !this.valid(req) || req.reqId !== message.reqId || req.generation !== message.generation ||
      req.source.docUri !== message.docUri || req.source.sessionId !== message.sessionId) return
    req.entries.clear()
    if (message.status === 'unavailable') {
      this.status = message.reason === 'no-workspace' ? 'noWorkspace'
        : message.reason === 'target-not-md' ? 'notMd'
        : message.reason === 'read-error' ? 'readError'
        : message.reason === 'target-ambiguous' ? 'targetAmbiguous'
        : message.reason === 'target-pending' ? 'targetPending'
        : 'notFound'
      req.emit([], true)
      return
    }
    this.status = 'ready'
    const items = (message.items ?? []).map(original => {
      const { line, level, duplicate, heading } = original
      const candidate: AddonWikilinkHeading = Object.freeze({
        id: 'heading:' + line, label: heading, insertText: heading,
        subtitle: t('wikilinkSuggest.heading.meta', { level, line }),
        wikilink: Object.freeze({ stage: 'heading', line, level, duplicate }),
      })
      req.entries.set(candidate.id, { candidate, original })
      return candidate
    })
    req.emit(items, false)
  }

  frame(items: readonly AddonSuggestionItem[]): HeadingFrame {
    return { stage: 'heading', status: this.status, items }
  }

  resolve(
    signal: AbortSignal, field: WikilinkTargetField, target: string, item: AddonSuggestionItem,
  ): WikilinkHeadingItem | undefined {
    const req = this.request
    if (!req || !this.valid(req) || req.signal !== signal || field.stage !== 'heading' ||
      req.target !== target || req.field.innerFrom !== field.innerFrom || req.field.embed !== field.embed ||
      req.field.anchorFrom !== field.anchorFrom || req.field.anchorTo !== field.anchorTo) return
    if (req.timer !== undefined) this.send(req)
    const entry = req.entries.get(item.id)
    return entry && item.wikilink === entry.candidate.wikilink ? entry.original : undefined
  }
}
