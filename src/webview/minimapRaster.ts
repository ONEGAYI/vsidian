/** 窄画布上的微缩字符像素。样式解析只在主题/片段变化时，像素读回只在测试时。 */
import { MINIMAP_MAX_COLUMNS, minimapColumnWidth, type MinimapLine, type MinimapLineKind,
  type MinimapMappedSpan, type MinimapViewport, type MinimapGitPixels } from '../shared/minimapPlan'
import type { MinimapDomBitmap } from './minimapDomCapture'

export interface MinimapPaintMarker { y: number; bottom: number; cursor: boolean }
interface MinimapPaintImage { span: MinimapMappedSpan; sample: MinimapDomBitmap }

function pixelColor(rgba: number): string {
  return 'rgba(' + [rgba & 255, rgba >>> 8 & 255, rgba >>> 16 & 255, (rgba >>> 24) / 255].join(',') + ')'
}
import type { CodeTokenRange } from './codeHighlight'

export interface MinimapPaintRow extends MinimapLine {
  row: number
  source: number
  from: number
  to: number
  tokens?: CodeTokenRange[]
}

interface PlainFrame {
  rows: readonly MinimapPaintRow[]
  pitch: number
  offset: number
  pixelZoom: number
  scale: number
  cursor: number
  cursorX: number
  hits: readonly boolean[]
}

const kindAccent: Partial<Record<MinimapLineKind, string>> = {
  frontmatter: 'var(--vscode-symbolIcon-propertyForeground, var(--vscode-descriptionForeground, CanvasText))',
  code: 'var(--vscode-textCodeBlock-background, var(--vscode-editor-foreground, CanvasText))',
  quote: 'var(--vsidian-quote-bar-color, var(--vscode-descriptionForeground, CanvasText))',
  callout: 'var(--callout-default, var(--vscode-descriptionForeground, CanvasText))',
  table: 'var(--vscode-symbolIcon-structForeground, var(--vscode-descriptionForeground, CanvasText))',
  math: 'var(--vscode-symbolIcon-numberForeground, var(--vscode-descriptionForeground, CanvasText))',
  mermaid: 'var(--vscode-symbolIcon-classForeground, var(--vscode-descriptionForeground, CanvasText))',
  image: 'var(--vscode-symbolIcon-colorForeground, var(--vscode-descriptionForeground, CanvasText))',
}

const tokenTheme: readonly [string, readonly string[]][] = [
  ['--vscode-symbolIcon-keywordForeground', ['keyword', 'modifier', 'operator']],
  ['--vscode-debugTokenExpression-string', ['string', 'string2', 'regexp']],
  ['--vscode-debugTokenExpression-number', ['number', 'integer', 'float', 'bool', 'atom']],
  ['--vscode-descriptionForeground', ['comment', 'meta']],
  ['--vscode-symbolIcon-classForeground', ['typeName', 'className', 'namespace']],
  ['--vscode-symbolIcon-methodForeground', ['function', 'macroName']],
  ['--vscode-symbolIcon-propertyForeground', ['propertyName', 'variableName2']],
  ['--vscode-gitDecoration-addedResourceForeground', ['inserted']],
  ['--vscode-gitDecoration-deletedResourceForeground', ['deleted', 'invalid']],
]

interface Palette {
  background: number
  text: number
  headings: number[]
  bands: Partial<Record<MinimapLineKind, number>>
  accents: Partial<Record<MinimapLineKind, number>>
  tokens: Map<string, number>
  findInk: number
  findBand: number
  cursorInk: number
  cursorBand: number
  highlight: number
}

function canvasContext(doc: Document, width: number, height: number): CanvasRenderingContext2D {
  const canvas = doc.createElement('canvas')
  canvas.width = width
  canvas.height = height
  return canvas.getContext('2d', { willReadFrequently: true })!
}

function colorResolver(probe: HTMLElement) {
  const sample = canvasContext(probe.ownerDocument, 1, 1)
  return (color: string): number => {
    probe.style.color = color
    const computed = getComputedStyle(probe).color
    sample.clearRect(0, 0, 1, 1)
    sample.fillStyle = computed
    sample.fillRect(0, 0, 1, 1)
    return new Uint32Array(sample.getImageData(0, 0, 1, 1).data.buffer)[0]!
  }
}

function resolvePalette(probe: HTMLElement): Palette {
  const resolve = colorResolver(probe)
  const background = 'var(--vsidian-minimap-background, Canvas)'
  const foreground = 'var(--vscode-editor-foreground, CanvasText)'
  const find = 'var(--vscode-minimap-findMatchHighlight, var(--vscode-charts-orange, var(--vscode-charts-yellow, var(--vsidian-find-match-current-background))))'
  const cursor = 'var(--vscode-editorCursor-foreground, var(--vscode-focusBorder, CanvasText))'
  const mix = (color: string, amount: number) => resolve('color-mix(in srgb, ' + color + ' ' + amount + '%, ' + background + ')')
  const tokens = new Map<string, number>()
  for (const [variable, tags] of tokenTheme) {
    const color = mix('var(' + variable + ', ' + foreground + ')', 72)
    for (const tag of tags) tokens.set('tok-' + tag, color)
  }
  const bands: Palette['bands'] = {}
  const accents: Palette['accents'] = {}
  for (const [kind, color] of Object.entries(kindAccent) as [MinimapLineKind, string][]) {
    bands[kind] = mix(color, kind === 'code' ? 45 : 13)
    accents[kind] = mix(color, 60)
  }
  return {
    background: resolve(background),
    text: mix(foreground, 61),
    headings: Array.from({ length: 6 }, (_, level) => mix('var(--vsidian-heading-color-' + (level + 1) + ', ' + foreground + ')', 88)),
    bands,
    accents,
    tokens,
    findInk: mix(find, 90),
    findBand: mix(find, 22),
    cursorInk: mix(cursor, 94),
    cursorBand: mix(cursor, 25),
    highlight: mix('var(--vscode-charts-yellow, var(--vsidian-highlight-background, ' + foreground + '))', 30),
  }
}

const GIT_WIDTH = 3

/** 独立的透明窄层，Git 更新不必重合成富块或重画纯文本。 */
export class MinimapGitRaster {
  readonly canvas = document.createElement('canvas')
  private readonly ctx = this.canvas.getContext('2d', { willReadFrequently: true })!
  private readonly colors
  private frame?: ImageData

  constructor(parent: HTMLElement) {
    this.canvas.className = 'vsidian-minimap-git'
    this.canvas.setAttribute('aria-hidden', 'true')
    this.canvas.style.width = GIT_WIDTH + 'px'
    parent.append(this.canvas)
    const resolve = colorResolver(this.canvas)
    const palette = (suffix: string) => ({
      added: resolve('var(--vsidian-git-gutter-added' + suffix + ')'),
      modified: resolve('var(--vsidian-git-gutter-modified' + suffix + ')'),
      deleted: resolve('var(--vsidian-git-gutter-deleted' + suffix + ')'),
    })
    this.colors = { unstaged: palette(''), staged: palette('-staged') }
  }

  paint(ink: MinimapGitPixels, scale: number): void {
    const width = Math.round(GIT_WIDTH * scale)
    const height = ink.unstaged.length
    if (!this.frame || this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width
      this.canvas.height = height
      this.frame = this.ctx.createImageData(width, height)
    }
    const pixels = new Uint32Array(this.frame.data.buffer)
    pixels.fill(0)
    const stripe = Math.round(scale)
    for (let y = 0; y < height; y++) {
      const solid = ink.unstaged[y], staged = ink.staged[y]
      const start = y * width, end = start + width
      const split = solid && staged ? start + Math.ceil(width / 2) : end
      if (solid) pixels.fill(this.colors.unstaged[solid], start, split)
      // 斜纹即使在没有次级色的旧宿主也能分辨。双层时左实右斜。
      if (staged) {
        for (let i = solid ? split : start; i < end; i++) {
          if ((i - start + y) % (2 * stripe) < stripe) pixels[i] = this.colors.staged[staged]
        }
      }
    }
    this.ctx.putImageData(this.frame, 0, 0)
  }

  inspect(): number {
    const { width, height } = this.canvas
    const rgba = this.ctx.getImageData(0, 0, width, height).data
    let count = 0
    for (let i = 3; i < rgba.length; i += 4) if (rgba[i]) count++
    return count
  }
}

const GLYPH_ROWS = 6
const ASCII_GLYPH_COLS = 4
const WIDE_GLYPH_COLS = 8
const ASCII_START = 32
const ASCII_COUNT = 95

// 双列字符用不同的细笔画纹理暗示字形；不在滚动时向系统字体栅格化宽字符。
const wideAtlas = new Uint8Array([
  0b01111110, 0b01001010, 0b01111110, 0b01001010, 0b01001010, 0b01111110,
  0b00001000, 0b01111110, 0b01001010, 0b01111110, 0b00001000, 0b00001000,
  0b00011000, 0b00011000, 0b01011010, 0b01011010, 0b01011010, 0b01111110,
  0b00001000, 0b00001000, 0b00011000, 0b00100100, 0b00100100, 0b01000010,
  0b00001000, 0b01001010, 0b00111010, 0b00101100, 0b01001010, 0b00001100,
  0b00100100, 0b00100100, 0b11111111, 0b00110100, 0b01101110, 0b00100100,
])

let asciiAtlas: Uint8Array | undefined
/** 从等宽字体下采样为 4×6 位图，只初始化一次。 */
function makeAtlas(doc: Document): Uint8Array {
  const sourceWidth = 16
  const sourceHeight = 28
  const source = canvasContext(doc, ASCII_COUNT * sourceWidth, sourceHeight)
  source.font = '24px Consolas, monospace'
  source.textAlign = 'center'
  source.textBaseline = 'middle'
  const glyphs = Array.from({ length: ASCII_COUNT }, (_, i) => String.fromCharCode(ASCII_START + i))
  const baseline = sourceHeight / 2
  // 以大写、上伸与下伸笔画定取样区；个别标点的极端高度不撑开普通正文。
  const { actualBoundingBoxAscent, actualBoundingBoxDescent } = source.measureText('Hgj')
  const inkTop = Math.floor(baseline - actualBoundingBoxAscent)
  const inkHeight = Math.ceil(baseline + actualBoundingBoxDescent) - inkTop
  const stamp = canvasContext(doc, ASCII_COUNT * ASCII_GLYPH_COLS, GLYPH_ROWS)
  stamp.imageSmoothingQuality = 'high'
  for (let i = 1; i < ASCII_COUNT; i++) {
    source.fillText(glyphs[i]!, (i + 0.5) * sourceWidth, baseline)
    stamp.drawImage(source.canvas, i * sourceWidth, inkTop, sourceWidth, inkHeight,
      i * ASCII_GLYPH_COLS, 0, ASCII_GLYPH_COLS, GLYPH_ROWS)
  }
  const bytes = stamp.getImageData(0, 0, stamp.canvas.width, GLYPH_ROWS).data
  const chars = new Uint8Array(ASCII_COUNT * GLYPH_ROWS)
  for (let i = 1; i < ASCII_COUNT; i++) {
    const start = i * GLYPH_ROWS
    let ink = 0
    for (let y = 0; y < GLYPH_ROWS; y++) {
      let mask = 0
      for (let x = 0; x < ASCII_GLYPH_COLS; x++) {
        if (bytes[(y * stamp.canvas.width + i * ASCII_GLYPH_COLS + x) * 4 + 3]! >= 46) mask |= 1 << x
      }
      chars[start + y] = mask
      ink |= mask
    }
    if (!ink) chars[start + GLYPH_ROWS - 2] = 0b0010
  }
  return chars
}

export class MinimapRaster {
  private readonly ctx: CanvasRenderingContext2D
  private palette: Palette | undefined
  private frame: ImageData | undefined
  private pixels: Uint32Array | undefined
  private plainFrame: PlainFrame | undefined

  constructor(private readonly canvas: HTMLCanvasElement, private readonly probe: HTMLElement) {
    this.ctx = canvas.getContext('2d', { willReadFrequently: true })!
    asciiAtlas ??= makeAtlas(canvas.ownerDocument)
  }

  invalidatePalette(): void {
    this.palette = undefined
    this.plainFrame = undefined
  }

  private rect(x0: number, x1: number, y0: number, y1: number, color: number): void {
    const { width, height } = this.frame!
    const left = Math.max(0, x0)
    const right = Math.min(width, x1)
    if (left >= right) return
    for (let y = Math.max(0, y0); y < Math.min(y1, height); y++) {
      this.pixels!.fill(color, y * width + left, y * width + right)
    }
  }

  private glyph(char: string, columns: number, x: number, y: number, w: number, h: number, color: number): void {
    if (w <= 0 || h <= 0) return
    const cp = char.codePointAt(0)!
    const wide = columns === 2
    const cells = wide ? WIDE_GLYPH_COLS : ASCII_GLYPH_COLS
    const atlas = wide ? wideAtlas : asciiAtlas!
    const ascii = cp - ASCII_START
    const stamp = wide ? cp % (wideAtlas.length / GLYPH_ROWS) : ascii >= 0 && ascii < ASCII_COUNT ? ascii : 63 - ASCII_START
    const startRow = stamp * GLYPH_ROWS
    const { width, height } = this.frame!
    for (let dy = Math.max(0, -y); dy < Math.min(h, height - y); dy++) {
      const first = Math.floor(dy * GLYPH_ROWS / h)
      const last = Math.ceil((dy + 1) * GLYPH_ROWS / h)
      // 合并落进同一设备像素的笔画，避免窄档下采样时细笔画整个丢失。
      let pattern = 0
      for (let row = first; row < last; row++) pattern |= atlas[startRow + row]!
      let index = (y + dy) * width + x
      for (let dx = 0; dx < w; dx++, index++) {
        const start = Math.floor(dx * cells / w)
        const end = Math.ceil((dx + 1) * cells / w)
        if (pattern & ((1 << end) - (1 << start))) this.pixels![index] = color
      }
    }
  }

  paint(rows: readonly MinimapPaintRow[], box: MinimapViewport, zoom: number, scale: number, width: number, height: number,
    cursor: number, rowHasHit: (row: MinimapPaintRow) => boolean,
    images: readonly MinimapPaintImage[], markers: readonly MinimapPaintMarker[], cursorX: number): void {
    const { rowPitch: pitch, offset, heights } = box
    if (!this.frame || this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width
      this.canvas.height = height
      this.frame = this.ctx.createImageData(width, height)
      this.pixels = new Uint32Array(this.frame.data.buffer)
      this.plainFrame = undefined
    }
    const p = this.palette ??= resolvePalette(this.probe)
    const pixelZoom = zoom * scale
    // 纯文本窗口坐标不变时，输入只需重新栅格化变化的行。复合帧始终全量重绘，
    // 因为快照与其上方标记不在 ImageData 中。
    const plain = !heights && !images.length && !markers.length &&
      rows.every(row => row.kind === 'text' && !row.tokens?.length && !row.highlights?.length)
    const previous = plain ? this.plainFrame : undefined
    const reuse = previous && previous.pitch === pitch && previous.offset === offset &&
      previous.pixelZoom === pixelZoom && previous.scale === scale && previous.rows.length === rows.length &&
      previous.rows[0]?.row === rows[0]?.row ? previous : undefined
    const hits = plain ? rows.map(rowHasHit) : undefined
    this.plainFrame = hits && { rows, pitch, offset, pixelZoom, scale, cursor, cursorX, hits }
    if (!reuse) this.pixels!.fill(p.background)
    let dirtyTop = height, dirtyBottom = 0
    const pad = Math.round(7 * pixelZoom)
    const gutter = Math.max(1, Math.round(2 * pixelZoom))
    const cell = (width - 2 * pad) / MINIMAP_MAX_COLUMNS
    const col = (n: number) => pad + Math.round(n * cell)
    for (const [i, row] of rows.entries()) {
      const hit = hits?.[i] ?? rowHasHit(row)
      const caret = row.source === cursor
      if (reuse) {
        const old = reuse.rows[i]!
        if (old.text === row.text && reuse.hits[i] === hit && (old.source === reuse.cursor) === caret &&
            (!caret || reuse.cursorX === cursorX)) continue
      }
      const local = (heights?.yOfRow(row.row) ?? (row.row - 1) * pitch) - offset
      const y = Math.round(local * scale)
      const bottom = Math.round(((heights?.yOfRow(row.row + 1) ?? row.row * pitch) - offset) * scale)
      const rowHeight = bottom - y
      if (reuse) {
        this.rect(0, width, y, bottom, p.background)
        dirtyTop = Math.min(dirtyTop, Math.max(0, y))
        dirtyBottom = Math.max(dirtyBottom, Math.min(height, bottom))
      }
      const band = p.bands[row.kind]
      if (band !== undefined) this.rect(pad - gutter, width - pad + gutter, y, bottom, band)
      const accent = p.accents[row.kind]
      if (accent !== undefined && row.kind !== 'code') {
        this.rect(pad - gutter, pad - 1, y, bottom, accent)
      }
      if (hit) this.rect(1, width - 1, y, bottom, p.findBand)
      if (caret) this.rect(1, width - pad, y, bottom, p.cursorBand)
      const ink = p.headings[(row.level ?? 0) - 1] ?? p.text
      const tall = Math.min(rowHeight, Math.max(1, Math.round((row.level && row.level <= 2 ? 2 : 1.5) * pixelZoom)))
      const inkY = y + Math.floor((rowHeight - tall) / 2)
      let column = 0
      let unit = 0
      let token = 0
      let mark = 0
      for (const char of row.text) {
        const cols = minimapColumnWidth(char, column)
        const x = col(column)
        column += cols
        while (row.tokens?.[token] && row.tokens[token]!.to <= unit) token++
        while (row.highlights?.[mark] && row.highlights[mark]!.to <= unit) mark++
        const inMark = row.highlights?.[mark] && row.highlights[mark]!.from <= unit
        const cls = row.tokens?.[token] && row.tokens[token]!.from <= unit ? row.tokens[token]!.cls : ''
        unit += char.length
        if (cols === 0) continue
        const right = col(column)
        if (inMark) this.rect(x, right, y, bottom, p.highlight)
        if (/^\s$/u.test(char)) continue
        let color = ink
        if (cls) {
          let known = p.tokens.get(cls)
          if (known === undefined && cls.includes(' ')) {
            for (const name of cls.split(' ')) known = p.tokens.get(name) ?? known
            if (known !== undefined) p.tokens.set(cls, known)
          }
          color = known ?? ink
        }
        this.glyph(char, cols, x, inkY, right - x, tall, color)
      }
      // 两种指示器占不同侧边，命中与光标同一行时都可见。
      if (hit) this.rect(width - gutter - 1, width - 1, y, bottom, p.findInk)
      if (caret) this.rect(cursorX, cursorX + gutter, y, bottom, p.cursorInk)
    }
    const ctx = this.ctx
    if (reuse) {
      if (dirtyTop < dirtyBottom) ctx.putImageData(this.frame, 0, 0, 0, dirtyTop, width, dirtyBottom - dirtyTop)
      return
    }
    ctx.putImageData(this.frame, 0, 0)
    for (const { span, sample } of images) {
      const y = (span.top - offset) * scale
      const h = span.mapHeight * scale
      if (y >= height || y + h <= 0) continue
      const ratio = Math.min(width / sample.naturalWidth, h / sample.naturalHeight)
      const w = sample.naturalWidth * ratio
      const dh = sample.naturalHeight * ratio
      ctx.save()
      ctx.beginPath()
      ctx.rect(0, y, width, h)
      ctx.clip()
      ctx.drawImage(sample.canvas, (width - w) / 2, y + (h - dh) / 2, w, dh)
      ctx.restore()
    }
    for (const mark of markers) {
      const y = Math.round((mark.y - offset) * scale)
      const h = Math.max(1, Math.round((mark.bottom - offset) * scale) - y)
      ctx.fillStyle = pixelColor(mark.cursor ? p.cursorInk : p.findInk)
      ctx.fillRect(mark.cursor ? cursorX : width - gutter - 1, y, gutter, h)
    }
  }

  inspect(): { inkPixels: number; findPixels: number; cursorPixels: number; sampleInk: number } {
    const result = { inkPixels: 0, findPixels: 0, cursorPixels: 0, sampleInk: 0 }
    if (!this.frame || !this.palette) return result
    let pixels: Uint32Array
    try {
      pixels = new Uint32Array(this.ctx.getImageData(0, 0, this.canvas.width, this.canvas.height).data.buffer)
    } catch (err) {
      // 跨源图片仍可画，但浏览器禁止读回受污染画布；不阻断 view.state。
      if (err instanceof DOMException && err.name === 'SecurityError') return result
      throw err
    }
    const { background, findInk, cursorInk, text } = this.palette
    for (const pixel of pixels) {
      if (pixel === background) continue
      if (pixel === text) result.sampleInk = pixel
      result.inkPixels++
      if (pixel === findInk) result.findPixels++
      if (pixel === cursorInk) result.cursorPixels++
    }
    return result
  }
}
