import { normalize } from 'node:path'
import { t } from '../../shared/i18n'
import { frontmatterRange, markdownTreeParser } from '../../shared/markdownDoc'
import { visibleEmbedOccurrences } from '../../shared/refExpansion'
import { normalizeReferenceLabel } from '../../shared/wikilink'
import type { PdfExportDocEntry, PdfExportGraphic } from '../../shared/pdfExportPayload'
import type { PdfExportOptions } from '../../shared/pdfExportOptions'
import type { AddonExportConverterService, AddonExportExecutionPool } from '../addons/addonExportConverters'
import { scanExportFences, type ExportBatch, type ExportFence } from '../exportPreflight'
import type { createExportPreflight } from '../exportPreflightWiring'
import type { PdfExportInputPayload } from './pdfExportJob'

export interface PdfGraphicServices {
  converters: AddonExportConverterService
  prepare: ReturnType<typeof createExportPreflight>
}

interface Occurrence {
  fence: ExportFence
  slotFrom: number
  section: number
  embed?: PdfExportGraphic['embed']
}

type Position = { start: number; marker: number; fence: ExportFence } | { start: number; inner: string }

/** PDF 载荷统一用 /，预检按工作区所在宿主的原生路径核对权限。 */
function positions(source: PdfExportDocEntry, expand: boolean): Position[] {
  const { text } = source
  const tree = markdownTreeParser.parse(text)
  const markers = new Map<number, number>()
  const refs = new Set<string>()
  const fmEnd = frontmatterRange(text)?.end ?? 0
  tree.iterate({ enter(node) {
    if (node.from < fmEnd) return
    if (node.name === 'FencedCode') markers.set(text.lastIndexOf('\n', node.from - 1) + 1, node.from)
    if (expand && node.name === 'LinkReference') {
      const label = node.node.getChild('LinkLabel')
      if (label) refs.add(normalizeReferenceLabel(text.slice(label.from + 1, label.to - 1)))
    }
  } })
  const out: Position[] = []
  for (const fence of scanExportFences({ ...source, fsPath: normalize(source.fsPath) })) {
    const marker = markers.get(fence.from)
    if (marker !== undefined) out.push({ start: fence.from, marker, fence })
  }
  if (expand) {
    for (const hit of visibleEmbedOccurrences(text, 0, text.length, tree, key => refs.has(key))) out.push(hit)
    out.sort((a, b) => a.start - b.start)
  }
  return out
}

/** 选区独立解析，但不能把截取自代码示例的字面量升级成有读取/执行权的围栏。
 *  只接受原笔记和片段都识别的完整围栏；嵌入出现顺序按片段的实际展开计算。 */
function selectedPositions(doc: PdfExportDocEntry, expand: boolean, fragments: PdfExportInputPayload['fragments']) {
  const all = positions(doc, expand)
  if (!fragments) return all
  // 首行缩进可以部分或全部落在选区外。用开启符对齐，授权与诊断保留原文
  // 行首，装配则使用片段解析器实际看到的行首（两者均为全文 LF 坐标）。
  const byMarker = new Map<number, ExportFence>()
  for (const item of all) if ('fence' in item) byMarker.set(item.marker, item.fence)
  const selected: Position[] = []
  for (const { start, text } of fragments) {
    for (const item of positions({ ...doc, text }, expand)) {
      if ('inner' in item) { selected.push(item); continue }
      const marker = start + item.marker
      const original = byMarker.get(marker)
      if (original && original.target.info === item.fence.target.info && original.target.source === item.fence.target.source) {
        selected.push({ start: start + item.start, marker, fence: original })
      }
    }
  }
  return selected
}

/** 嵌入预取是超集，不能把围栏、注释或选区外的字面引用变成读取/执行申请。
 *  按实际出现位置展开一层；重复嵌入保留各自位置，权限去重由共享预检负责。 */
function collectGraphics(payload: PdfExportInputPayload): Occurrence[] {
  const out: Occurrence[] = []
  const sections = payload.merge?.docs ?? [{ doc: payload.docs[0], embeds: payload.embeds }]
  for (const [section, { doc, embeds }] of sections.entries()) {
    const targets = new Map(embeds.map(entry => [entry.inner, entry]))
    const counts = new Map<string, number>()
    for (const item of selectedPositions(doc, !!targets.size, payload.merge ? undefined : payload.fragments)) {
      if ('fence' in item) {
        out.push({ section, slotFrom: item.start, fence: item.fence })
        continue
      }
      const { inner } = item
      const target = targets.get(inner)
      if (!target) continue
      const occurrence = counts.get(inner) ?? 0
      counts.set(inner, occurrence + 1)
      for (const entry of positions(target, false)) {
        if ('fence' in entry) out.push({ section, embed: { inner, occurrence }, slotFrom: entry.start, fence: entry.fence })
      }
    }
  }
  return out
}

/** 每轮任务一个对象、一个信号和一个预检批次。批量只预检一次，按文件惰性转换；
 *  不把字节回写到模态持有的固定输入，预览、重试与下一批各自重新核权。 */
export class PdfExportGraphics {
  private readonly stop = new AbortController()
  // 批量任务逐篇交付后即可释放正文，预检索引不延长输入快照的寿命。
  private readonly pages = new WeakMap<PdfExportInputPayload, { offset: number; occurrences: Occurrence[] }>()
  private pool?: AddonExportExecutionPool
  private batch?: ExportBatch
  private delivered: number[] = []

  constructor(private readonly services?: PdfGraphicServices) {}

  cancel(): void { this.stop.abort() }

  async prepare(payloads: readonly PdfExportInputPayload[], options: PdfExportOptions, preview = false): Promise<boolean> {
    const { signal } = this.stop
    if (signal.aborted) return false
    if (!this.services?.converters.hasPreflight()) return true
    const fences: ExportFence[] = []
    for (const payload of payloads) {
      const occurrences = collectGraphics(payload)
      this.pages.set(payload, { offset: fences.length, occurrences })
      for (const entry of occurrences) fences.push(entry.fence)
    }
    if (!fences.length) return true
    // 批量与合并共用本轮窗口样式快照。
    const theme = options.theme === 'follow' ? payloads[0].style.dark ? 'dark' : 'light' : options.theme
    this.pool = this.services.converters.createExecutionPool({ signal })
    this.batch = await this.services.prepare(fences, {
      purpose: 'pdf', format: 'svg', theme, preview, pool: this.pool, signal,
    })
    return !!this.batch && !signal.aborted
  }

  async render(payload: PdfExportInputPayload): Promise<PdfExportInputPayload> {
    this.delivered = []
    const page = this.pages.get(payload)
    const batch = this.batch
    if (!batch || !page) return payload
    const results = new Map<number, PdfExportGraphic>()
    for (const [i, { section, embed, fence, slotFrom }] of page.occurrences.entries()) {
      const index = page.offset + i
      const result = await batch.render(index)
      if (!result) continue // 内置 Mermaid、旧转换器及普通代码照旧。
      const item = `${fence.target.language} (${fence.target.notePath}:${fence.line})`
      const slot = { section, embed, from: slotFrom, item }
      results.set(index, result.ok
        ? { ...slot, format: result.format, data: Buffer.from(result.bytes).toString('base64'), alt: result.alt }
        : { ...slot, failure: result.reason })
    }
    if (!results.size) return payload
    // 一篇内后续转换也可能令前面的授权过期。发送前降级；发送后再失效则阻止整份旧 PDF 落盘。
    const graphics: PdfExportGraphic[] = []
    for (const [index, graphic] of results) {
      if ('failure' in graphic) graphics.push(graphic)
      else if (batch.current(index)) {
        graphics.push(graphic)
        this.delivered.push(index)
      } else {
        const { section, embed, from, item } = graphic
        graphics.push({ section, embed, from, item, failure: t('host.exportPreflight.expired') })
      }
    }
    return { ...payload, graphics }
  }

  current(): boolean {
    return !this.stop.signal.aborted && this.delivered.every(index => this.batch?.current(index))
  }

  retainPreviewLease() {
    return this.delivered.length ? this.batch?.retainPermissions(this.delivered) : undefined
  }

  async dispose(): Promise<void> {
    this.batch?.dispose()
    await this.pool?.dispose()
  }
}
