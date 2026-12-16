// 一次双链文件查询只属于一个 Live 实例和一个联想请求。协议中的目标绝对身份、
// 写入路径和默认别名由此处持有，组件回传的文字不作为写入依据。
import type {
  AddonSuggestionItem, AddonSuggestionQuery, AddonWikilinkFile, AddonWikilinkQuery,
} from '../shared/addonSuggestions'
import { WIKILINK_QUERY_LIMIT, type HostToWebview, type WebviewToHost, type WikilinkCandidateItem } from '../shared/protocol'
import type { WikilinkTargetField } from '../shared/wikilinkField'

interface Source {
  sessionId: string
  docUri: string
}

export interface WikilinkQueryDeps {
  current(): Source | null
  send(message: WebviewToHost): void
  nextId(): number
}

interface FileRequest {
  source: Source
  field: WikilinkTargetField
  generation: number
  query: string
  signal: AbortSignal
  emit(items: readonly AddonWikilinkFile[], status: 'ready' | 'partial' | 'failed'): void
  timer?: ReturnType<typeof setTimeout>
  pending?: { id: number; offset: number; sentAt: number }
  stale: boolean
  afterCheck?: () => void
  page?: {
    raw: WikilinkCandidateItem[]
    catalogGen: number
    total: number
  }
  // 元数据对象本身是帧内凭据；不能凭文件名或同一 id 重建。
  entries: Map<string, { item: AddonWikilinkFile; raw: WikilinkCandidateItem }>
}

export type FileFrame = {
  stage: 'file'
  status: 'ready' | 'noWorkspace' | 'notReady'
  items: readonly AddonSuggestionItem[]
  updating: boolean
  remaining: number
}

export class WikilinkFiles {
  private request?: FileRequest
  private lastCostMs = 0
  private generation = 0
  private status: FileFrame['status'] = 'ready'
  private remaining = 0

  constructor(private readonly deps: WikilinkQueryDeps) {}

  /** 先给当前提供者局部字段快照；只有实际调用 files 才出站。 */
  bind(
    field: WikilinkTargetField,
    query: string,
    { signal, publish }: AddonSuggestionQuery,
    fault: (error: unknown) => void,
  ): AddonWikilinkQuery | undefined {
    const source = this.deps.current()
    if (!source || signal.aborted || field.stage !== 'file') return
    return {
      stage: 'file', query, embed: field.embed, from: field.innerFrom, to: field.fileTo,
      files: transform => {
        if (signal.aborted || this.request) return { status: 'failed' }
        const req: FileRequest = {
          source, field, generation: ++this.generation, query, signal, stale: false, entries: new Map(),
          emit: (items, status) => {
            try {
              if (status === 'failed') publish({ status })
              else publish({ status, items: transform ? transform(items) : items })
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
        // 慢库只评分停顿后的最后一词；续页和失效重查不叠加等待。
        if (this.lastCostMs > 40) req.timer = setTimeout(() => this.send(req), Math.min(this.lastCostMs, 160))
        else this.send(req)
        return { status: 'loading' }
      },
    }
  }

  private valid(req: FileRequest): boolean {
    if (req !== this.request || req.signal.aborted) return false
    const current = this.deps.current()
    return current?.sessionId === req.source.sessionId && current.docUri === req.source.docUri
  }

  private send(req: FileRequest, offset = 0): void {
    clearTimeout(req.timer)
    req.timer = undefined
    if (!this.valid(req)) return
    const id = this.deps.nextId()
    req.pending = { id, offset, sentAt: Date.now() }
    this.deps.send({ kind: 'wikilink.query', ...req.source, query: req.query, reqId: id,
      generation: req.generation, ...(offset ? { offset } : {}) })
  }

  handleResult(message: Extract<HostToWebview, { kind: 'wikilink.query.result' }>): void {
    const req = this.request
    if (!req || !this.valid(req) || !req.pending || message.reqId !== req.pending.id ||
      req.generation !== message.generation || message.sessionId !== req.source.sessionId ||
      message.docUri !== req.source.docUri) return
    this.lastCostMs = Date.now() - req.pending.sentAt
    const append = req.pending.offset > 0 ? req.page : undefined
    const catalogGen = message.catalogGen ?? 0
    if (append && message.status !== 'unavailable' && append.catalogGen !== catalogGen) {
      // 索引已换代：旧排序不再成立。重取首页期间同样不能确认旧路径。
      req.stale = true
      this.send(req)
      return
    }
    req.stale = false
    const afterCheck = req.afterCheck
    req.afterCheck = undefined
    req.entries.clear()
    this.remaining = 0
    if (message.status === 'unavailable') {
      this.status = message.reason === 'not-ready' ? 'notReady' : 'noWorkspace'
      req.page = undefined
      req.emit([], 'failed')
      return
    }
    this.status = 'ready'
    const page = message.items ?? []
    const seen = new Set(append?.raw.map(item => item.id))
    const raw = append ? append.raw.concat(page.filter(item => !seen.has(item.id))) : page
    const total = message.total ?? append?.total ?? 0
    req.page = { raw, total, catalogGen }
    // 宿主跳过不可写入的病态路径后，total 可能虚高；不满一页即穷尽。
    if (!message.updating && page.length >= WIKILINK_QUERY_LIMIT) this.remaining = Math.max(0, total - raw.length)
    const items = raw.map(candidate => {
      const { relPath: path, name, dir, score, mtimeMs, labelHighlights, insertPath } = candidate
      const item: AddonWikilinkFile = {
        id: path, label: name, subtitle: dir, insertText: insertPath,
        highlights: labelHighlights.map(({ start, end }) => ({ from: start, to: end })),
        wikilink: Object.freeze({ stage: 'file', path, score, mtimeMs }),
      }
      req.entries.set(path, { item: Object.freeze(item), raw: candidate })
      return item
    })
    req.emit(items, message.updating ? 'partial' : 'ready')
    // 先由所选实现重绘，再由会话比对实际高亮和新凭据。
    if (this.valid(req) && !req.stale && req.pending?.id === message.reqId) afterCheck?.()
  }

  /** 失效到达即撤销当前 reqId，旧帧不能在去抖窗口内恢复可提交状态。 */
  invalidate(): void {
    const req = this.request
    if (!req || !this.valid(req)) return
    req.stale = true
    req.pending = undefined
    req.afterCheck = undefined
    clearTimeout(req.timer)
    req.timer = setTimeout(() => this.send(req), 300)
  }

  more(signal: AbortSignal): boolean {
    const req = this.request
    if (!req?.page || signal !== req.signal || !this.valid(req) || req.stale || !this.remaining) return false
    // 已发送的 offset 等于已展示数时，等待本页回包。
    if (req.pending?.offset !== req.page.raw.length) this.send(req, req.page.raw.length)
    return true
  }

  frame(items: readonly AddonSuggestionItem[], updating: boolean): FileFrame {
    return { stage: 'file', status: this.status, remaining: this.remaining, items, updating }
  }

  get fresh(): boolean {
    return !!this.request && this.valid(this.request) && !this.request.stale && !!this.request.page
  }

  /** 紧凑列表绘制也用此映射取回宿主排序、目录命中等信息。 */
  original(item: AddonSuggestionItem): WikilinkCandidateItem | undefined {
    const entry = this.request?.entries.get(item.id)
    return entry && entry.item.wikilink === item.wikilink ? entry.raw : undefined
  }

  cancelIntent(): void {
    if (this.request) this.request.afterCheck = undefined
  }

  /** 旧帧只能描述用户选中的目标；新帧必须重新签发完全相同的写入计划。 */
  resolve(signal: AbortSignal, field: WikilinkTargetField, item: AddonSuggestionItem,
    onVerified?: (candidate: AddonSuggestionItem) => void): WikilinkCandidateItem | undefined {
    const req = this.request
    if (!req || req.signal !== signal || !this.valid(req) || field.stage !== 'file' ||
      req.field.innerFrom !== field.innerFrom || req.field.fileTo !== field.fileTo ||
      req.field.embed !== field.embed || req.field.closeFrom !== field.closeFrom) return
    const previous = this.original(item)
    if (!req.stale) return previous
    if (previous && onVerified) {
      req.afterCheck = () => {
        const next = req.entries.get(item.id)
        if (!next || next.raw.id !== previous.id || next.raw.mtimeMs !== previous.mtimeMs ||
            next.raw.insertPath !== previous.insertPath || next.raw.alias !== previous.alias) return
        onVerified(next.item)
      }
    }
    if (req.timer !== undefined) this.send(req)
    return undefined
  }
}
