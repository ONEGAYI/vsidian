// 可读文本只读视图（#340 / P3-08）：悬停浮层（及后续 #341 嵌入卡片）的
// text 内容渲染器——行号列、分层 token 着色（语法层先到先染、语义层后到
// 按字符区间覆盖——原生同构叠加）、语言级字体、定高虚拟化（窗口内可见
// 行挂载，全文模型与 DOM 常驻分开）。
//
// 只读边界：不创建任何输入端口（无 textarea/contenteditable），选择/复制
// 短选保留原生；选中行出窗前交接为绝对行列。不冒泡写意图。
//
// 呈现对齐口径（#335 验证路线）：字体/字号/连字用语言级生效值（载荷携带，
// 缺省回落 webview CSS 变量族——与工作台同源）；token 颜色全部来自宿主
// 外观服务的计算值（内联 color，不硬编码配色）；无 token 数据时纯文本
// 呈现（= editor.foreground，与原生无高亮文件一致，不算降级）。
import { ReadingDragScrollSelection } from './readingDragScrollSelection'
import { TextLogicalSelection } from './textLogicalSelection'
import { decodeTextTokenRuns, type TextTokenRun } from '../shared/refText'

/** 文本视图稳定类名（样式契约登记于 main.css 的 text-hover 段） */
export const TEXT_VIEW_CLASS_NAMES = {
  view: 'vsidian-text-view',
  gutter: 'vsidian-text-gutter',
  gutterWindow: 'vsidian-text-gutter-window',
  code: 'vsidian-text-code',
  lines: 'vsidian-text-lines',
  window: 'vsidian-text-window',
  line: 'vsidian-text-line',
  gutterLine: 'vsidian-text-gutter-line',
} as const

/** 视图装载载荷（refLoadedContentOfResult 的 text 形态投影） */
export interface TextRefViewDocument {
  /** 窗口内 LF 正文 */
  text: string
  languageId: string
  hasWindow: boolean
  beginLine: number
  endLine: number
  locateLine: number
  font: { family?: string; size?: number; ligatures?: boolean }
  lineNumbers: boolean
}

/** 虚拟化缓冲（可见区上下各多渲染的行数——滚动时减少闪白） */
const VISIBLE_BUFFER_LINES = 8

/** 行高倍数（原生编辑器默认 lineHeight 0 会解析为 1.5 倍字号——探针
 *  webview 渲染同款 1.5） */
const LINE_HEIGHT_FACTOR = 1.5

export class TextRefView {
  private readonly viewEl: HTMLElement
  private readonly gutterEl: HTMLElement
  private readonly gutterWindowEl: HTMLElement
  private readonly codeEl: HTMLElement
  private readonly linesEl: HTMLElement
  private readonly windowEl: HTMLElement
  private readonly selection: TextLogicalSelection
  private readonly drag: ReadingDragScrollSelection
  private lines: string[] = []
  private doc: TextRefViewDocument | null = null
  private lineHeight = 21
  private firstRendered = 0
  private lastRendered = -1
  private tmColors: readonly string[] = []
  private tmRunsByLine = new Map<number, TextTokenRun[]>()
  private semColors: readonly string[] = []
  private semRunsByLine = new Map<number, TextTokenRun[]>()
  private disposed = false

  constructor(
    private readonly contentEl: HTMLElement,
    private readonly scrollEl: HTMLElement,
    private readonly sharedDrag?: ReadingDragScrollSelection,
  ) {
    this.viewEl = document.createElement('div')
    this.viewEl.className = TEXT_VIEW_CLASS_NAMES.view
    this.gutterEl = document.createElement('div')
    this.gutterEl.className = TEXT_VIEW_CLASS_NAMES.gutter
    this.gutterWindowEl = document.createElement('div')
    this.gutterWindowEl.className = TEXT_VIEW_CLASS_NAMES.gutterWindow
    this.gutterEl.appendChild(this.gutterWindowEl)
    this.codeEl = document.createElement('div')
    this.codeEl.className = TEXT_VIEW_CLASS_NAMES.code
    this.linesEl = document.createElement('div')
    this.linesEl.className = TEXT_VIEW_CLASS_NAMES.lines
    this.windowEl = document.createElement('div')
    this.windowEl.className = TEXT_VIEW_CLASS_NAMES.window
    this.linesEl.appendChild(this.windowEl)
    this.codeEl.appendChild(this.linesEl)
    this.viewEl.appendChild(this.gutterEl)
    this.viewEl.appendChild(this.codeEl)
    this.contentEl.appendChild(this.viewEl)
    this.drag = sharedDrag ?? new ReadingDragScrollSelection(this.windowEl, scrollEl)
    this.selection = new TextLogicalSelection(this.windowEl, this.drag,
      () => this.doc!.beginLine + this.firstRendered, () => this.doc!.beginLine, () => this.lines, this.onScroll)
    scrollEl.addEventListener('scroll', this.onScroll, { passive: true })
  }

  /** 装载文档：字体/行号/虚拟化重置；不定位（定位由挂载方调度） */
  setDocument(doc: TextRefViewDocument): void {
    if (this.disposed) {
      return
    }
    this.clear()
    this.doc = doc
    this.lines = doc.text === '' ? [''] : doc.text.split('\n')
    this.tmColors = []
    this.tmRunsByLine = new Map()
    this.semColors = []
    this.semRunsByLine = new Map()
    const fontSize = doc.font.size ?? 14
    this.lineHeight = Math.round(fontSize * LINE_HEIGHT_FACTOR * 100) / 100
    // 语言级字体生效值；缺席回落工作台 CSS 变量（与编辑器默认同源）
    this.viewEl.style.fontSize = `${fontSize}px`
    if (doc.font.family !== undefined && doc.font.family !== '') {
      this.viewEl.style.fontFamily = doc.font.family
    }
    this.viewEl.style.fontVariantLigatures = doc.font.ligatures === true ? 'contextual' : 'none'
    this.gutterEl.style.display = doc.lineNumbers ? '' : 'none'
    this.linesEl.style.height = `${this.lines.length * this.lineHeight}px`
    this.gutterEl.style.height = `${this.lines.length * this.lineHeight}px`
    this.renderWindow()
  }

  /** 应用 token 分层（textmate 先染；semantic 按字符区间覆盖）后重渲染 */
  applyTokens(layer: 'textmate' | 'semantic', colors: readonly string[], data: readonly number[]): void {
    if (this.disposed || this.doc === null) {
      return
    }
    const byLine = new Map<number, TextTokenRun[]>()
    for (const run of decodeTextTokenRuns(data)) {
      const list = byLine.get(run.line)
      if (list) {
        list.push(run)
      } else {
        byLine.set(run.line, [run])
      }
    }
    const previous = layer === 'textmate' ? this.tmRunsByLine : this.semRunsByLine
    const palette = layer === 'textmate' ? this.tmColors : this.semColors
    if (layer === 'textmate') {
      this.tmColors = colors
      this.tmRunsByLine = byLine
    } else {
      this.semColors = colors
      this.semRunsByLine = byLine
    }
    this.selection.recolor(() => {
      for (let i = this.firstRendered; i <= this.lastRendered; i++) {
        const prev = previous.get(i) ?? []
        const next = byLine.get(i) ?? []
        if (prev.length === next.length && prev.every((run, j) =>
          run.start === next[j].start && run.length === next[j].length &&
          run.fontStyleBits === next[j].fontStyleBits && palette[run.colorIdx] === colors[next[j].colorIdx])) continue
        const row = this.windowEl.children[i - this.firstRendered] as HTMLElement
        row.replaceChildren()
        this.appendLineSpans(row, i, this.lines[i])
      }
    })
  }

  private readonly onScroll = (): void => this.renderWindow()

  /** 重算虚拟窗口（滚动/尺寸变化后调用；幂等） */
  updateNow(): void {
    this.renderWindow()
  }

  /** 初始定位：滚动到 locateLine 行首（挂载方在首开且无保存位置时调用） */
  locateToLine(locateLine: number): void {
    if (this.disposed || this.doc === null) {
      return
    }
    const target = Math.max(0, (locateLine - this.doc.beginLine) * this.lineHeight)
    this.scrollEl.scrollTop = target
    this.renderWindow()
  }

  getStats(): { renderedLines: number; totalLines: number; lineHeight: number } | null {
    if (this.doc === null) {
      return null
    }
    return {
      renderedLines: this.lastRendered - this.firstRendered + 1,
      totalLines: this.lines.length,
      lineHeight: this.lineHeight,
    }
  }

  clear(): void {
    this.drag.clear()
    this.windowEl.textContent = ''
    this.gutterWindowEl.textContent = ''
    this.lines = []
    this.doc = null
    this.firstRendered = 0
    this.lastRendered = -1
    this.tmColors = []
    this.tmRunsByLine = new Map()
    this.semColors = []
    this.semRunsByLine = new Map()
  }

  dispose(): void {
    if (this.disposed) {
      return
    }
    this.disposed = true
    this.scrollEl.removeEventListener('scroll', this.onScroll)
    this.clear()
    this.selection.dispose()
    if (!this.sharedDrag) this.drag.dispose()
    this.viewEl.remove()
  }

  /** 虚拟窗口渲染：只挂载可见 ±buffer 行（gutter 与 code 同步） */
  private renderWindow(): void {
    if (this.doc === null) {
      return
    }
    const scrollTop = this.scrollEl.scrollTop
    // #341（P3-09）修复：视口 = 滚动宿主的可见高度（裁剪区），不得取
    // contentEl.clientHeight——内容容器高度随正文无界增长（嵌入卡内即
    // 全文行高总和），会把「DOM 常驻受视口约束」退化成全文挂载。装载时
    // 滚动区可能仍隐藏（loading 态 display:none——clientHeight 为 0），
    // 两条容器路径（浮层 applyDisplay / 嵌入卡 applyDisplay）都会在滚动
    // 区显式恢复可见后同步 updateNow 重算窗口；200 为无布局环境保底。
    const viewport = Math.max(this.scrollEl.clientHeight, 200)
    const first = Math.min(this.lines.length - 1, Math.max(0, Math.floor(scrollTop / this.lineHeight) - VISIBLE_BUFFER_LINES))
    const last = Math.min(this.lines.length - 1, Math.ceil((scrollTop + viewport) / this.lineHeight) + VISIBLE_BUFFER_LINES)
    if (first === this.firstRendered && last === this.lastRendered) return
    const leaving: HTMLElement[] = []
    const numbers: Element[] = []
    for (let i = this.firstRendered; i <= this.lastRendered; i++) {
      if (i >= first && i <= last) continue
      const index = i - this.firstRendered
      leaving.push(this.windowEl.children[index] as HTMLElement)
      if (this.doc.lineNumbers) numbers.push(this.gutterWindowEl.children[index])
    }
    if (leaving.length) {
      this.selection.beforeRecycle(leaving)
      for (const row of leaving) row.remove()
      for (const number of numbers) number.remove()
    }
    this.windowEl.style.transform = this.gutterWindowEl.style.transform = `translateY(${first * this.lineHeight}px)`
    for (let i = first; i <= last; i++) {
      if (this.firstRendered <= i && i <= this.lastRendered) continue
      const lineText = this.lines[i] ?? ''
      const row = document.createElement('div')
      row.className = TEXT_VIEW_CLASS_NAMES.line
      row.style.height = `${this.lineHeight}px`
      this.appendLineSpans(row, i, lineText)
      this.windowEl.insertBefore(row, this.windowEl.children.item(i - first))
      if (this.doc.lineNumbers) {
        const gutterRow = document.createElement('div')
        gutterRow.className = TEXT_VIEW_CLASS_NAMES.gutterLine
        gutterRow.style.height = `${this.lineHeight}px`
        gutterRow.textContent = String(this.doc.beginLine + i)
        this.gutterWindowEl.insertBefore(gutterRow, this.gutterWindowEl.children.item(i - first))
      }
    }
    this.firstRendered = first
    this.lastRendered = last
    this.drag.refresh()
  }

  /** 单行 span 装配：语法层切分基底 + 语义层区间覆盖（原生同构叠加） */
  private appendLineSpans(row: HTMLElement, lineIndex: number, lineText: string): void {
    const tmRuns = this.tmRunsByLine.get(lineIndex)
    const semRuns = this.semRunsByLine.get(lineIndex)
    if (tmRuns === undefined && semRuns === undefined) {
      // 无 token：整行单 span（颜色回落 CSS 前景变量——原生无高亮文件同款）
      const span = document.createElement('span')
      span.textContent = lineText
      row.appendChild(span)
      return
    }
    // 区间覆盖图：基底切分（TM runs，未覆盖区无样式）→ 语义 runs 覆盖
    type Segment = { start: number; end: number; color?: string; fontStyleBits: number }
    const segments: Segment[] = []
    let cursor = 0
    const pushSegment = (start: number, end: number, color: string | undefined, bits: number): void => {
      if (end <= start) {
        return
      }
      segments.push({ start, end, color, fontStyleBits: bits })
    }
    const overlay = (start: number, end: number, color: string | undefined, bits: number): void => {
      const next: Segment[] = []
      for (const seg of segments) {
        if (seg.end <= start || seg.start >= end) {
          next.push(seg)
          continue
        }
        if (seg.start < start) {
          next.push({ ...seg, end: start })
        }
        next.push({
          start: Math.max(seg.start, start),
          end: Math.min(seg.end, end),
          color: color ?? seg.color,
          fontStyleBits: bits !== 0 ? bits : seg.fontStyleBits,
        })
        if (seg.end > end) {
          next.push({ ...seg, start: end })
        }
      }
      segments.length = 0
      segments.push(...next)
    }
    for (const run of tmRuns ?? []) {
      if (cursor < run.start) {
        pushSegment(cursor, run.start, undefined, 0)
      }
      pushSegment(run.start, run.start + run.length, this.tmColors[run.colorIdx], run.fontStyleBits)
      cursor = Math.max(cursor, run.start + run.length)
    }
    if (cursor < lineText.length) {
      pushSegment(cursor, lineText.length, undefined, 0)
    }
    for (const run of semRuns ?? []) {
      overlay(run.start, run.start + run.length, this.semColors[run.colorIdx], 0)
    }
    for (const seg of segments) {
      const text = lineText.slice(seg.start, seg.end)
      if (seg.color === undefined && seg.fontStyleBits === 0) {
        row.appendChild(document.createTextNode(text))
        continue
      }
      const span = document.createElement('span')
      span.textContent = text
      if (seg.color !== undefined) {
        span.style.color = seg.color
      }
      if ((seg.fontStyleBits & 1) !== 0) {
        span.style.fontStyle = 'italic'
      }
      if ((seg.fontStyleBits & 2) !== 0) {
        span.style.fontWeight = 'bold'
      }
      if ((seg.fontStyleBits & 4) !== 0) {
        span.style.textDecoration = 'underline'
      }
      if ((seg.fontStyleBits & 8) !== 0) {
        span.style.textDecoration = `${span.style.textDecoration ? `${span.style.textDecoration} ` : ''}line-through`
      }
      row.appendChild(span)
    }
  }
}
