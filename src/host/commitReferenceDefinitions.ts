import { domainToASCII } from 'node:url'
import { Parser as HtmlParser } from 'htmlparser2'
import { normalizeReferenceLabel } from '../shared/wikilink'

export type CommitReferenceMap = Record<string, { href: string; title: string }>

type ParentType = 'root' | 'blockquote' | 'list' | 'paragraph' | 'reference' | 'table'
type BlockRule = (state: BlockState, startLine: number, endLine: number, silent: boolean) => boolean

const BAD_PROTO_RE = /^(?:vbscript|javascript|file|data):/
const GOOD_DATA_RE = /^data:image\/(?:gif|png|jpeg|webp);/
const UNESCAPE_ALL_RE = /\\([!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~])|&([a-z#][a-z0-9]{1,31});/gi
const DIGITAL_ENTITY_RE = /^#(?:x([a-f0-9]{1,8})|([0-9]{1,8}))$/i
const DEFAULT_URL_SAFE = new Set(Array.from("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789;/?:@&=+$,-_.!~*'()#"))
// 对齐 mdurl.parse 的 nonHostChars：避免将含 \ 等非法主机字符的尾部传给 WHATWG domainToASCII 遭静默截断
const NON_HOST_CHAR_RE = /[%/?;#'{}|\\^`<>" \r\n\t]/
const MAX_NESTING = 100
const MAX_AUTOCOMPLETED_CELLS = 0x10000
// CommonMark §4.7 规定链接标签最多 999 字符，避免超长未闭合 '[' 扫描过多行
const MAX_LABEL_CHARS = 999

function isSpace(code: number): boolean {
  return code === 9 || code === 32
}

function isValidEntityCode(code: number): boolean {
  if (code >= 0xD800 && code <= 0xDFFF) return false
  if (code >= 0xFDD0 && code <= 0xFDEF) return false
  if ((code & 0xFFFF) === 0xFFFF || (code & 0xFFFF) === 0xFFFE) return false
  if (code >= 0x00 && code <= 0x08) return false
  if (code === 0x0B) return false
  if (code >= 0x0E && code <= 0x1F) return false
  if (code >= 0x7F && code <= 0x9F) return false
  if (code > 0x10FFFF) return false
  return true
}

/** 复用宿主已打包的 htmlparser2 按 HTML5 属性语义严格解码带分号命名实体（与 markdown-it decodeHTMLStrict 等价）。 */
function decodeStrictHtmlEntity(match: string): string {
  let out = match
  const parser = new HtmlParser({
    onattribute(name, value) {
      if (name === 'x') out = value
    },
  }, { decodeEntities: true })
  parser.write(`<a x="${match}">`)
  parser.end()
  return out
}

function unescapeMarkdown(str: string): string {
  if (!str.includes('\\') && !str.includes('&')) return str
  return str.replace(UNESCAPE_ALL_RE, (match, escaped?: string, entity?: string) => {
    if (escaped) return escaped
    if (entity && entity.charCodeAt(0) === 35 /* '#' */) {
      const m = DIGITAL_ENTITY_RE.exec(entity)
      if (!m) return match
      const code = m[1] !== undefined ? parseInt(m[1], 16) : parseInt(m[2], 10)
      return isValidEntityCode(code) ? String.fromCodePoint(code) : match
    }
    return decodeStrictHtmlEntity(match)
  })
}

function encodeUrlPart(str: string): string {
  let out = ''
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i)
    if (code === 0x25 /* '%' */ && i + 2 < str.length && /^[0-9a-f]{2}$/i.test(str.slice(i + 1, i + 3))) {
      out += str.slice(i, i + 3)
      i += 2
      continue
    }
    if (code < 128) {
      const ch = str[i]
      out += DEFAULT_URL_SAFE.has(ch) ? ch : '%' + code.toString(16).toUpperCase().padStart(2, '0')
      continue
    }
    if (code >= 0xD800 && code <= 0xDFFF) {
      if (code <= 0xDBFF && i + 1 < str.length) {
        const next = str.charCodeAt(i + 1)
        if (next >= 0xDC00 && next <= 0xDFFF) {
          out += encodeURIComponent(str[i] + str[i + 1])
          i++
          continue
        }
      }
      out += '%EF%BF%BD'
      continue
    }
    out += encodeURIComponent(str[i])
  }
  return out
}

function splitHostAndRest(rest: string): [string, string] {
  const idx = rest.search(NON_HOST_CHAR_RE)
  return idx < 0 ? [rest, ''] : [rest.slice(0, idx), rest.slice(idx)]
}

function formatHostWithPort(hostPort: string): string {
  if (hostPort.startsWith('[')) {
    const close = hostPort.indexOf(']')
    if (close > 0) {
      const ipv6 = encodeUrlPart(hostPort.slice(1, close))
      const after = hostPort.slice(close + 1)
      const portMatch = /^(:[0-9]*)$/.exec(after)
      return `[${ipv6}]${portMatch ? portMatch[1] : encodeUrlPart(after)}`
    }
    return encodeUrlPart(hostPort)
  }
  const portMatch = /:([0-9]*)$/.exec(hostPort)
  const rawHost = portMatch ? hostPort.slice(0, -portMatch[0].length) : hostPort
  const port = portMatch ? portMatch[0] : ''
  const ascii = rawHost ? (domainToASCII(rawHost) || rawHost) : ''
  return encodeUrlPart(ascii) + port
}

function normalizeLinkUrl(raw: string): string {
  const trimmed = raw.trim()
  // 协议大小写敏感对齐 markdown-it RECODE_HOSTNAME_FOR（仅 http:/https:/mailto: 或协议相对 // 转 punycode）
  const slashMatch = /^((?:https?:)?\/\/)(.*)$/.exec(trimmed)
  if (slashMatch) {
    const [, prefix, afterSlashes] = slashMatch
    const hostEnd = afterSlashes.search(/[/?#]/)
    const at = hostEnd < 0 ? afterSlashes.lastIndexOf('@') : afterSlashes.lastIndexOf('@', hostEnd)
    const userinfo = at >= 0 ? encodeUrlPart(afterSlashes.slice(0, at)) + '@' : ''
    const hostRest = at >= 0 ? afterSlashes.slice(at + 1) : afterSlashes
    const [hostPort, tail] = splitHostAndRest(hostRest)
    return prefix + userinfo + formatHostWithPort(hostPort) + encodeUrlPart(tail)
  }
  const mailtoMatch = /^(mailto:)(.*)$/.exec(trimmed)
  if (mailtoMatch) {
    const [, prefix, afterProto] = mailtoMatch
    const hostEnd = afterProto.search(/[/?#]/)
    const at = hostEnd < 0 ? afterProto.lastIndexOf('@') : afterProto.lastIndexOf('@', hostEnd)
    if (at >= 0) {
      const userinfo = encodeUrlPart(afterProto.slice(0, at)) + '@'
      const [rawHost, tail] = splitHostAndRest(afterProto.slice(at + 1))
      const ascii = rawHost ? (domainToASCII(rawHost) || rawHost) : ''
      return prefix + userinfo + encodeUrlPart(ascii) + encodeUrlPart(tail)
    }
  }
  return encodeUrlPart(trimmed)
}

function validateLinkUrl(url: string): boolean {
  const str = url.trim().toLowerCase()
  return BAD_PROTO_RE.test(str) ? GOOD_DATA_RE.test(str) : true
}

/** 单行内解析链接目标（与 markdown-it parseLinkDestination 逐分支一致，不跨行吞字符）。 */
function parseLinkDestinationInSlice(src: string, start: number, max: number): { ok: boolean; pos: number; str: string } {
  let pos = start
  if (pos >= max) return { ok: false, pos: 0, str: '' }
  if (src.charCodeAt(pos) === 60 /* '<' */) {
    pos++
    while (pos < max) {
      const code = src.charCodeAt(pos)
      if (code === 10 || code === 60) return { ok: false, pos: 0, str: '' }
      if (code === 62 /* '>' */) {
        return { ok: true, pos: pos + 1, str: unescapeMarkdown(src.slice(start + 1, pos)) }
      }
      if (code === 92 && pos + 1 < max) {
        pos += 2
        continue
      }
      pos++
    }
    return { ok: false, pos: 0, str: '' }
  }
  let level = 0
  while (pos < max) {
    const code = src.charCodeAt(pos)
    if (code === 32 || code < 0x20 || code === 0x7f) break
    if (code === 92 && pos + 1 < max) {
      if (src.charCodeAt(pos + 1) === 32) {
        pos++
        continue
      }
      pos += 2
      continue
    }
    if (code === 40 /* '(' */) {
      level++
      if (level > 32) return { ok: false, pos: 0, str: '' }
    } else if (code === 41 /* ')' */) {
      if (level === 0) break
      level--
    }
    pos++
  }
  if (pos === start || level !== 0) return { ok: false, pos: 0, str: '' }
  return { ok: true, pos, str: unescapeMarkdown(src.slice(start, pos)) }
}

type TitleLineScan =
  | { kind: 'closed'; text: string; endPos: number }
  | { kind: 'continue'; text: string }
  | { kind: 'invalid' }

function scanTitleLine(src: string, start: number, max: number, closeMarker: number): TitleLineScan {
  let pos = start
  while (pos < max) {
    const code = src.charCodeAt(pos)
    if (code === closeMarker) {
      return { kind: 'closed', text: src.slice(start, pos), endPos: pos + 1 }
    }
    if (code === 40 && closeMarker === 41) {
      return { kind: 'invalid' }
    }
    if (code === 92 && pos + 1 < max) {
      pos += 2
      continue
    }
    pos++
  }
  return { kind: 'continue', text: src.slice(start, max) }
}

interface BlockquoteFrame {
  readonly startLine: number
  readonly outerEndLine: number
  readonly outerBlkIndent: number
  readonly outerListIndent: number
  preparedEnd: number
  ended: boolean
  lastLineEmpty: boolean
  readonly oldBMarks: number[]
  readonly oldBSCount: number[]
  readonly oldSCount: number[]
  readonly oldTShift: number[]
}

/** 块级扫描状态（与 markdown-it StateBlock 行坐标语义同构，不构建 Token/行内树）。 */
class BlockState {
  readonly src: string
  readonly bMarks: number[] = []
  readonly eMarks: number[] = []
  readonly tShift: number[] = []
  readonly sCount: number[] = []
  readonly bsCount: number[] = []
  readonly refs: CommitReferenceMap = {}
  /** 各标题闭合定界符（" / ' / )）最后一次出现的行号，用于跨行未闭合标题 O(1) 剪枝。 */
  readonly lastCloseQuoteLine: Record<number, number> = { 34: -1, 39: -1, 41: -1 }
  /** 活跃引用块的按需剥离栈：仅在规则实际访问某行时才剥离该行，杜绝重复引用块回退下的 O(L²) 扫描。 */
  private readonly quoteFrames: BlockquoteFrame[] = []
  private activeFrameLimit = 0
  blkIndent = 0
  line = 0
  lineMax = 0
  listIndent = -1
  parentType: ParentType = 'root'
  level = 0

  constructor(src: string) {
    this.src = src
    const len = src.length
    let start = 0
    let indent = 0
    let offset = 0
    let indentFound = false
    let lineIndex = 0
    for (let pos = 0; pos < len; pos++) {
      const ch = src.charCodeAt(pos)
      if (ch === 34 || ch === 39 || ch === 41) {
        this.lastCloseQuoteLine[ch] = lineIndex
      }
      if (!indentFound) {
        if (isSpace(ch)) {
          indent++
          offset += ch === 9 ? 4 - (offset % 4) : 1
          continue
        }
        indentFound = true
      }
      if (ch === 10 || pos === len - 1) {
        if (ch !== 10) pos++
        this.bMarks.push(start)
        this.eMarks.push(pos)
        this.tShift.push(indent)
        this.sCount.push(offset)
        this.bsCount.push(0)
        indentFound = false
        indent = 0
        offset = 0
        start = pos + 1
        lineIndex++
      }
    }
    this.bMarks.push(len)
    this.eMarks.push(len)
    this.tShift.push(0)
    this.sCount.push(0)
    this.bsCount.push(0)
    this.lineMax = this.bMarks.length - 1
  }

  /**
   * 按需将所有活跃引用块帧推进至覆盖 `line`，并判断 `line` 是否仍处于当前块上界之内。
   * 仅当某帧遇到空行、外层上界或引用块终止符时结束该帧；其余行按需逐行剥离。
   */
  ensureLine(line: number, endLine: number): boolean {
    if (line >= endLine) return false
    const limit = this.activeFrameLimit
    for (let f = 0; f < limit; f++) {
      const frame = this.quoteFrames[f]
      if (line < frame.startLine) continue
      while (!frame.ended && frame.preparedEnd <= line) {
        const k = frame.preparedEnd
        if (k >= frame.outerEndLine) {
          frame.ended = true
          break
        }
        const isOutdented = this.sCount[k] < frame.outerBlkIndent
        let pos = this.bMarks[k] + this.tShift[k]
        const max = this.eMarks[k]
        if (pos >= max) {
          frame.ended = true
          break
        }
        if (this.src.charCodeAt(pos++) === 62 /* '>' */ && !isOutdented) {
          let initial = this.sCount[k] + 1
          let spaceAfterMarker: boolean
          let adjustTab = false
          if (this.src.charCodeAt(pos) === 32) {
            pos++
            initial++
            spaceAfterMarker = true
          } else if (this.src.charCodeAt(pos) === 9) {
            spaceAfterMarker = true
            if ((this.bsCount[k] + initial) % 4 === 3) {
              pos++
              initial++
            } else {
              adjustTab = true
            }
          } else {
            spaceAfterMarker = false
          }
          let offset = initial
          frame.oldBMarks.push(this.bMarks[k])
          this.bMarks[k] = pos
          while (pos < max) {
            const ch = this.src.charCodeAt(pos)
            if (isSpace(ch)) {
              offset += ch === 9 ? 4 - ((offset + this.bsCount[k] + (adjustTab ? 1 : 0)) % 4) : 1
            } else {
              break
            }
            pos++
          }
          frame.lastLineEmpty = pos >= max
          frame.oldBSCount.push(this.bsCount[k])
          this.bsCount[k] = this.sCount[k] + 1 + (spaceAfterMarker ? 1 : 0)
          frame.oldSCount.push(this.sCount[k])
          this.sCount[k] = offset - initial
          frame.oldTShift.push(this.tShift[k])
          this.tShift[k] = pos - this.bMarks[k]
          frame.preparedEnd++
          continue
        }
        if (frame.lastLineEmpty) {
          frame.ended = true
          break
        }
        // 在外层缩进、列表缩进与 blockquote 语义下检测终止符（silent 规则仅读第 k 行，不触发更深帧）
        const savedBlkIndent = this.blkIndent
        const savedListIndent = this.listIndent
        const savedParentType = this.parentType
        const savedActiveLimit = this.activeFrameLimit
        this.blkIndent = frame.outerBlkIndent
        this.listIndent = frame.outerListIndent
        this.parentType = 'blockquote'
        this.activeFrameLimit = f
        const terminated = matchesAny(BLOCKQUOTE_TERMINATORS, this, k, frame.outerEndLine)
        this.blkIndent = savedBlkIndent
        this.listIndent = savedListIndent
        this.parentType = savedParentType
        this.activeFrameLimit = savedActiveLimit
        if (terminated) {
          frame.ended = true
          break
        }
        frame.oldBMarks.push(this.bMarks[k])
        frame.oldBSCount.push(this.bsCount[k])
        frame.oldTShift.push(this.tShift[k])
        frame.oldSCount.push(this.sCount[k])
        this.sCount[k] = -1
        frame.preparedEnd++
      }
      if (line >= frame.preparedEnd) return false
    }
    return true
  }

  pushQuoteFrame(startLine: number, outerEndLine: number, outerBlkIndent: number, outerListIndent: number): BlockquoteFrame {
    const frame: BlockquoteFrame = {
      startLine,
      outerEndLine,
      outerBlkIndent,
      outerListIndent,
      preparedEnd: startLine,
      ended: false,
      lastLineEmpty: false,
      oldBMarks: [],
      oldBSCount: [],
      oldSCount: [],
      oldTShift: [],
    }
    this.quoteFrames.push(frame)
    this.activeFrameLimit = this.quoteFrames.length
    return frame
  }

  popQuoteFrame(frame: BlockquoteFrame): void {
    this.quoteFrames.pop()
    this.activeFrameLimit = this.quoteFrames.length
    for (let i = 0; i < frame.oldTShift.length; i++) {
      const k = frame.startLine + i
      this.bMarks[k] = frame.oldBMarks[i]
      this.tShift[k] = frame.oldTShift[i]
      this.sCount[k] = frame.oldSCount[i]
      this.bsCount[k] = frame.oldBSCount[i]
    }
  }

  /** 将当前活跃块推进至自然边界（仅在达到 MAX_NESTING 上限时调用）。 */
  drainToEnd(from: number, endLine: number): number {
    let line = from
    while (this.ensureLine(line, endLine)) line++
    return line
  }

  isEmpty(line: number): boolean {
    return this.bMarks[line] + this.tShift[line] >= this.eMarks[line]
  }

  skipEmptyLines(from: number, endLine: number): number {
    for (; this.ensureLine(from, endLine); from++) {
      if (this.bMarks[from] + this.tShift[from] < this.eMarks[from]) break
    }
    return from
  }

  skipSpaces(pos: number): number {
    for (let max = this.src.length; pos < max; pos++) {
      if (!isSpace(this.src.charCodeAt(pos))) break
    }
    return pos
  }

  skipChars(pos: number, code: number): number {
    for (let max = this.src.length; pos < max; pos++) {
      if (this.src.charCodeAt(pos) !== code) break
    }
    return pos
  }

  recordReference(label: string, href: string, title: string): void {
    if (!Object.prototype.hasOwnProperty.call(this.refs, label)) {
      this.refs[label] = { href, title }
    }
  }
}

function getTrimmedLine(state: BlockState, line: number): string {
  const pos = state.bMarks[line] + state.tShift[line]
  return state.src.slice(pos, state.eMarks[line])
}

function escapedSplit(str: string): string[] {
  const result: string[] = []
  const max = str.length
  let pos = 0
  let isEscaped = false
  let lastPos = 0
  let current = ''
  while (pos < max) {
    const ch = str.charCodeAt(pos)
    if (ch === 124 /* '|' */) {
      if (!isEscaped) {
        result.push(current + str.substring(lastPos, pos))
        current = ''
        lastPos = pos + 1
      } else {
        current += str.substring(lastPos, pos - 1)
        lastPos = pos
      }
    }
    isEscaped = ch === 92 /* '\\' */
    pos++
  }
  result.push(current + str.substring(lastPos))
  return result
}

function tableRule(state: BlockState, startLine: number, endLine: number, silent: boolean): boolean {
  let nextLine = startLine + 1
  if (!state.ensureLine(nextLine, endLine)) return false
  if (state.sCount[nextLine] < state.blkIndent) return false
  if (state.sCount[nextLine] - state.blkIndent >= 4) return false
  let pos = state.bMarks[nextLine] + state.tShift[nextLine]
  if (pos >= state.eMarks[nextLine]) return false
  const firstCh = state.src.charCodeAt(pos++)
  if (firstCh !== 124 && firstCh !== 45 && firstCh !== 58) return false
  if (pos >= state.eMarks[nextLine]) return false
  const secondCh = state.src.charCodeAt(pos++)
  if (secondCh !== 124 && secondCh !== 45 && secondCh !== 58 && !isSpace(secondCh)) return false
  if (firstCh === 45 && isSpace(secondCh)) return false
  while (pos < state.eMarks[nextLine]) {
    const ch = state.src.charCodeAt(pos)
    if (ch !== 124 && ch !== 45 && ch !== 58 && !isSpace(ch)) return false
    pos++
  }
  let lineText = getTrimmedLine(state, startLine + 1)
  let columns = lineText.split('|')
  let alignCount = 0
  for (let i = 0; i < columns.length; i++) {
    const t = columns[i].trim()
    if (!t) {
      if (i === 0 || i === columns.length - 1) continue
      return false
    }
    if (!/^:?-+:?$/.test(t)) return false
    alignCount++
  }
  lineText = getTrimmedLine(state, startLine).trim()
  if (!lineText.includes('|')) return false
  if (state.sCount[startLine] - state.blkIndent >= 4) return false
  columns = escapedSplit(lineText)
  if (columns.length && columns[0] === '') columns.shift()
  if (columns.length && columns[columns.length - 1] === '') columns.pop()
  const columnCount = columns.length
  if (columnCount === 0 || columnCount !== alignCount) return false
  if (silent) return true

  const oldParentType = state.parentType
  state.parentType = 'table'
  let autocompletedCells = 0
  for (nextLine = startLine + 2; state.ensureLine(nextLine, endLine); nextLine++) {
    if (state.sCount[nextLine] < state.blkIndent) break
    if (matchesAny(BLOCKQUOTE_TERMINATORS, state, nextLine, endLine)) break
    lineText = getTrimmedLine(state, nextLine).trim()
    if (!lineText) break
    if (state.sCount[nextLine] - state.blkIndent >= 4) break
    columns = escapedSplit(lineText)
    if (columns.length && columns[0] === '') columns.shift()
    if (columns.length && columns[columns.length - 1] === '') columns.pop()
    autocompletedCells += Math.max(0, columnCount - columns.length)
    if (autocompletedCells > MAX_AUTOCOMPLETED_CELLS) break
  }
  state.parentType = oldParentType
  state.line = nextLine
  return true
}

function codeRule(state: BlockState, startLine: number, endLine: number): boolean {
  if (state.sCount[startLine] - state.blkIndent < 4) return false
  let nextLine = startLine + 1
  let last = nextLine
  while (state.ensureLine(nextLine, endLine)) {
    if (state.isEmpty(nextLine)) {
      nextLine++
      continue
    }
    if (state.sCount[nextLine] - state.blkIndent >= 4) {
      nextLine++
      last = nextLine
      continue
    }
    break
  }
  state.line = last
  return true
}

function fenceRule(state: BlockState, startLine: number, endLine: number, silent: boolean): boolean {
  let pos = state.bMarks[startLine] + state.tShift[startLine]
  let max = state.eMarks[startLine]
  if (state.sCount[startLine] - state.blkIndent >= 4) return false
  if (pos + 3 > max) return false
  const marker = state.src.charCodeAt(pos)
  if (marker !== 126 /* '~' */ && marker !== 96 /* '`' */) return false
  let mem = pos
  pos = state.skipChars(pos, marker)
  const len = pos - mem
  if (len < 3) return false
  if (marker === 96 && state.src.slice(pos, max).includes('`')) return false
  if (silent) return true

  let nextLine = startLine
  let haveEndMarker = false
  for (;;) {
    nextLine++
    if (!state.ensureLine(nextLine, endLine)) break
    pos = mem = state.bMarks[nextLine] + state.tShift[nextLine]
    max = state.eMarks[nextLine]
    if (pos < max && state.sCount[nextLine] < state.blkIndent) break
    if (state.src.charCodeAt(pos) !== marker) continue
    if (state.sCount[nextLine] - state.blkIndent >= 4) continue
    pos = state.skipChars(pos, marker)
    if (pos - mem < len) continue
    pos = state.skipSpaces(pos)
    if (pos < max) continue
    haveEndMarker = true
    break
  }
  state.line = nextLine + (haveEndMarker ? 1 : 0)
  return true
}

function blockquoteRule(state: BlockState, startLine: number, endLine: number, silent: boolean): boolean {
  const pos = state.bMarks[startLine] + state.tShift[startLine]
  if (state.sCount[startLine] - state.blkIndent >= 4) return false
  if (state.src.charCodeAt(pos) !== 62 /* '>' */) return false
  if (silent) return true

  const oldParentType = state.parentType
  const oldIndent = state.blkIndent
  const frame = state.pushQuoteFrame(startLine, endLine, oldIndent, state.listIndent)
  state.parentType = 'blockquote'
  state.blkIndent = 0
  state.level++
  tokenizeBlocks(state, startLine, endLine)
  state.level--
  state.popQuoteFrame(frame)
  state.parentType = oldParentType
  state.blkIndent = oldIndent
  return true
}

function hrRule(state: BlockState, startLine: number, _endLine: number, silent: boolean): boolean {
  const max = state.eMarks[startLine]
  if (state.sCount[startLine] - state.blkIndent >= 4) return false
  let pos = state.bMarks[startLine] + state.tShift[startLine]
  const marker = state.src.charCodeAt(pos++)
  if (marker !== 42 /* '*' */ && marker !== 45 /* '-' */ && marker !== 95 /* '_' */) return false
  let cnt = 1
  while (pos < max) {
    const ch = state.src.charCodeAt(pos++)
    if (ch !== marker && !isSpace(ch)) return false
    if (ch === marker) cnt++
  }
  if (cnt < 3) return false
  if (silent) return true
  state.line = startLine + 1
  return true
}

function skipBulletListMarker(state: BlockState, startLine: number): number {
  const max = state.eMarks[startLine]
  let pos = state.bMarks[startLine] + state.tShift[startLine]
  const marker = state.src.charCodeAt(pos++)
  if (marker !== 42 /* '*' */ && marker !== 45 /* '-' */ && marker !== 43 /* '+' */) return -1
  if (pos < max && !isSpace(state.src.charCodeAt(pos))) return -1
  return pos
}

function skipOrderedListMarker(state: BlockState, startLine: number): number {
  const start = state.bMarks[startLine] + state.tShift[startLine]
  const max = state.eMarks[startLine]
  let pos = start
  if (pos + 1 >= max) return -1
  let ch = state.src.charCodeAt(pos++)
  if (ch < 48 || ch > 57) return -1
  for (;;) {
    if (pos >= max) return -1
    ch = state.src.charCodeAt(pos++)
    if (ch >= 48 && ch <= 57) {
      if (pos - start >= 10) return -1
      continue
    }
    if (ch === 41 /* ')' */ || ch === 46 /* '.' */) break
    return -1
  }
  if (pos < max && !isSpace(state.src.charCodeAt(pos))) return -1
  return pos
}

function listRule(state: BlockState, startLine: number, endLine: number, silent: boolean): boolean {
  let nextLine = startLine
  if (state.sCount[nextLine] - state.blkIndent >= 4) return false
  if (state.listIndent >= 0 && state.sCount[nextLine] - state.listIndent >= 4 && state.sCount[nextLine] < state.blkIndent) {
    return false
  }
  const isTerminatingParagraph = silent && state.parentType === 'paragraph' && state.sCount[nextLine] >= state.blkIndent
  let isOrdered = false
  let posAfterMarker = skipOrderedListMarker(state, nextLine)
  if (posAfterMarker >= 0) {
    isOrdered = true
    if (isTerminatingParagraph) {
      const start = state.bMarks[nextLine] + state.tShift[nextLine]
      if (Number(state.src.slice(start, posAfterMarker - 1)) !== 1) return false
    }
  } else {
    posAfterMarker = skipBulletListMarker(state, nextLine)
    if (posAfterMarker < 0) return false
  }
  if (isTerminatingParagraph && state.skipSpaces(posAfterMarker) >= state.eMarks[nextLine]) {
    return false
  }
  if (silent) return true

  const markerCharCode = state.src.charCodeAt(posAfterMarker - 1)
  const oldParentType = state.parentType
  state.parentType = 'list'

  while (state.ensureLine(nextLine, endLine)) {
    let pos = posAfterMarker
    const max = state.eMarks[nextLine]
    const initial = state.sCount[nextLine] + posAfterMarker - (state.bMarks[nextLine] + state.tShift[nextLine])
    let offset = initial
    while (pos < max) {
      const ch = state.src.charCodeAt(pos)
      if (ch === 9) offset += 4 - ((offset + state.bsCount[nextLine]) % 4)
      else if (ch === 32) offset++
      else break
      pos++
    }
    const contentStart = pos
    let indentAfterMarker = contentStart >= max ? 1 : offset - initial
    if (indentAfterMarker > 4) indentAfterMarker = 1
    const indent = initial + indentAfterMarker

    const oldTShift = state.tShift[nextLine]
    const oldSCount = state.sCount[nextLine]
    const oldListIndent = state.listIndent
    state.listIndent = state.blkIndent
    state.blkIndent = indent
    state.tShift[nextLine] = contentStart - state.bMarks[nextLine]
    state.sCount[nextLine] = offset

    state.level += 2
    if (contentStart >= max && (!state.ensureLine(nextLine + 1, endLine) || state.isEmpty(nextLine + 1))) {
      state.line = state.ensureLine(nextLine + 1, endLine) ? Math.min(state.line + 2, endLine) : nextLine + 1
    } else {
      tokenizeBlocks(state, nextLine, endLine)
    }
    state.level -= 2

    state.blkIndent = state.listIndent
    state.listIndent = oldListIndent
    state.tShift[nextLine] = oldTShift
    state.sCount[nextLine] = oldSCount

    nextLine = state.line
    if (!state.ensureLine(nextLine, endLine)) break
    if (state.sCount[nextLine] < state.blkIndent) break
    if (state.sCount[nextLine] - state.blkIndent >= 4) break
    if (matchesAny(LIST_TERMINATORS, state, nextLine, endLine)) break
    posAfterMarker = isOrdered ? skipOrderedListMarker(state, nextLine) : skipBulletListMarker(state, nextLine)
    if (posAfterMarker < 0) break
    if (markerCharCode !== state.src.charCodeAt(posAfterMarker - 1)) break
  }

  state.line = nextLine
  state.parentType = oldParentType
  return true
}

function getReferenceContinuationLine(state: BlockState, line: number, endLine: number): { start: number; end: number } | null {
  if (!state.ensureLine(line, endLine) || state.isEmpty(line)) return null
  const isContinuation = state.sCount[line] - state.blkIndent > 3 || state.sCount[line] < 0
  if (!isContinuation) {
    const oldParentType = state.parentType
    state.parentType = 'reference'
    const terminated = matchesAny(REFERENCE_TERMINATORS, state, line, endLine)
    state.parentType = oldParentType
    if (terminated) return null
  }
  return { start: state.bMarks[line] + state.tShift[line], end: state.eMarks[line] }
}

/**
 * CommonMark §4.7 引用定义规则：
 * 全程逐行增量扫描（无字符串重复拼接、无 O(L²) 重扫），配合 MAX_LABEL_CHARS 与
 * lastCloseQuoteLine O(1) 剪枝，保证任意对抗输入总扫描字符数严格 O(N)。
 */
function referenceRule(state: BlockState, startLine: number, endLine: number, silent: boolean): boolean {
  if (state.sCount[startLine] - state.blkIndent >= 4) return false
  const firstStart = state.bMarks[startLine] + state.tShift[startLine]
  const firstEnd = state.eMarks[startLine]
  if (firstStart >= firstEnd || state.src.charCodeAt(firstStart) !== 91 /* '[' */) return false

  // 1. 逐行增量扫描标签 [label]:
  let curLine = startLine
  let lineStart = firstStart
  let lineEnd = firstEnd
  let pos = firstStart + 1
  const labelChunks: string[] = []
  let labelLen = 0
  let colonPos = -1

  for (;;) {
    const chunkStart = pos
    while (pos < lineEnd) {
      const ch = state.src.charCodeAt(pos)
      if (ch === 91 /* '[' */) return false
      if (ch === 93 /* ']' */) {
        if (pos + 1 >= lineEnd || state.src.charCodeAt(pos + 1) !== 58 /* ':' */) return false
        const part = state.src.slice(chunkStart, pos)
        labelLen += part.length
        if (labelLen > MAX_LABEL_CHARS) return false
        labelChunks.push(part)
        colonPos = pos + 1
        break
      }
      if (ch === 92 /* '\\' */) {
        pos += 2
        continue
      }
      pos++
    }
    if (colonPos >= 0) break
    const part = state.src.slice(chunkStart, lineEnd)
    labelLen += part.length + 1
    if (labelLen > MAX_LABEL_CHARS) return false
    labelChunks.push(part)
    const next = getReferenceContinuationLine(state, curLine + 1, endLine)
    if (!next) return false
    curLine++
    lineStart = next.start
    lineEnd = next.end
    pos = lineStart
  }

  const label = normalizeReferenceLabel(labelChunks.join('\n'))
  if (!label) return false

  // 2. 跳过冒号后的空白（允许跨最多一个续行到目标 URL）
  pos = colonPos + 1
  for (;;) {
    while (pos < lineEnd && isSpace(state.src.charCodeAt(pos))) pos++
    if (pos < lineEnd) break
    const next = getReferenceContinuationLine(state, curLine + 1, endLine)
    if (!next) return false
    curLine++
    lineStart = next.start
    lineEnd = next.end
    pos = lineStart
  }

  // 3. 单行解析目标 URL 并校验协议
  const dest = parseLinkDestinationInSlice(state.src, pos, lineEnd)
  if (!dest.ok) return false
  const href = normalizeLinkUrl(dest.str)
  if (!validateLinkUrl(href)) return false

  const destEndLine = curLine + 1
  let titlePos = dest.pos
  while (titlePos < lineEnd && isSpace(state.src.charCodeAt(titlePos))) titlePos++

  // 4. 解析可选标题（同行或下一续行）
  let title = ''
  let refEndLine = destEndLine

  if (titlePos < lineEnd) {
    // URL 同行仍有非空白：必须以空白分隔且构成合法标题，否则整条定义失败
    if (titlePos === dest.pos) return false
    const marker = state.src.charCodeAt(titlePos)
    if (marker !== 34 && marker !== 39 && marker !== 40) return false
    const closeMarker = marker === 40 ? 41 : marker
    const parsed = parseMultilineTitle(state, curLine, titlePos + 1, lineEnd, closeMarker, endLine)
    if (!parsed) return false
    title = parsed.title
    refEndLine = parsed.endLine
  } else {
    // URL 同行尾部已空：尝试从下一续行解析可选标题，失败则回退为无标题并停在 destEndLine
    const next = getReferenceContinuationLine(state, destEndLine, endLine)
    if (next && next.start < next.end) {
      const marker = state.src.charCodeAt(next.start)
      if (marker === 34 || marker === 39 || marker === 40) {
        const closeMarker = marker === 40 ? 41 : marker
        const parsed = parseMultilineTitle(state, destEndLine, next.start + 1, next.end, closeMarker, endLine)
        if (parsed) {
          title = parsed.title
          refEndLine = parsed.endLine
        }
      }
    }
  }

  if (silent) return true
  state.recordReference(label, href, title)
  state.line = refEndLine
  return true
}

function parseMultilineTitle(
  state: BlockState,
  startLine: number,
  startPos: number,
  firstEnd: number,
  closeMarker: number,
  endLine: number,
): { title: string; endLine: number } | null {
  const chunks: string[] = []
  let curLine = startLine
  let scanStart = startPos
  let curEnd = firstEnd
  const lastQuoteLine = state.lastCloseQuoteLine[closeMarker] ?? -1

  for (;;) {
    const scan = scanTitleLine(state.src, scanStart, curEnd, closeMarker)
    if (scan.kind === 'invalid') return null
    if (scan.kind === 'closed') {
      let tail = scan.endPos
      while (tail < curEnd && isSpace(state.src.charCodeAt(tail))) tail++
      if (tail < curEnd) return null
      chunks.push(scan.text)
      return { title: unescapeMarkdown(chunks.join('\n')), endLine: curLine + 1 }
    }
    // 整篇后文已无匹配闭合定界符，O(1) 立即判定无法闭合，避免无意义前瞻扫描
    if (curLine >= lastQuoteLine) return null
    chunks.push(scan.text)
    const next = getReferenceContinuationLine(state, curLine + 1, endLine)
    if (!next) return null
    curLine++
    scanStart = next.start
    curEnd = next.end
  }
}

function headingRule(state: BlockState, startLine: number, _endLine: number, silent: boolean): boolean {
  let pos = state.bMarks[startLine] + state.tShift[startLine]
  const max = state.eMarks[startLine]
  if (state.sCount[startLine] - state.blkIndent >= 4) return false
  let ch = state.src.charCodeAt(pos)
  if (ch !== 35 /* '#' */ || pos >= max) return false
  let level = 1
  ch = state.src.charCodeAt(++pos)
  while (ch === 35 && pos < max && level <= 6) {
    level++
    ch = state.src.charCodeAt(++pos)
  }
  if (level > 6 || (pos < max && !isSpace(ch))) return false
  if (silent) return true
  state.line = startLine + 1
  return true
}

function lheadingRule(state: BlockState, startLine: number, endLine: number): boolean {
  if (state.sCount[startLine] - state.blkIndent >= 4) return false
  const oldParentType = state.parentType
  state.parentType = 'paragraph'
  let matched = false
  let nextLine = startLine + 1
  for (; state.ensureLine(nextLine, endLine) && !state.isEmpty(nextLine); nextLine++) {
    if (state.sCount[nextLine] - state.blkIndent > 3) continue
    if (state.sCount[nextLine] >= state.blkIndent) {
      let pos = state.bMarks[nextLine] + state.tShift[nextLine]
      const max = state.eMarks[nextLine]
      if (pos < max) {
        const marker = state.src.charCodeAt(pos)
        if (marker === 45 /* '-' */ || marker === 61 /* '=' */) {
          pos = state.skipChars(pos, marker)
          pos = state.skipSpaces(pos)
          if (pos >= max) {
            matched = true
            break
          }
        }
      }
    }
    if (state.sCount[nextLine] < 0) continue
    if (matchesAny(PARAGRAPH_TERMINATORS, state, nextLine, endLine)) break
  }
  state.parentType = oldParentType
  if (!matched) return false
  state.line = nextLine + 1
  return true
}

function paragraphRule(state: BlockState, startLine: number, endLine: number): boolean {
  const oldParentType = state.parentType
  state.parentType = 'paragraph'
  let nextLine = startLine + 1
  for (; state.ensureLine(nextLine, endLine) && !state.isEmpty(nextLine); nextLine++) {
    if (state.sCount[nextLine] - state.blkIndent > 3) continue
    if (state.sCount[nextLine] < 0) continue
    if (matchesAny(PARAGRAPH_TERMINATORS, state, nextLine, endLine)) break
  }
  state.line = nextLine
  state.parentType = oldParentType
  return true
}

// 规则顺序与中断表严格对齐 markdown-it default preset + { html: false }（无 html_block）
const BLOCK_RULES: readonly BlockRule[] = [
  tableRule,
  codeRule,
  fenceRule,
  blockquoteRule,
  hrRule,
  listRule,
  referenceRule,
  headingRule,
  lheadingRule,
  paragraphRule,
]
const PARAGRAPH_TERMINATORS: readonly BlockRule[] = [tableRule, fenceRule, blockquoteRule, hrRule, listRule, headingRule]
const REFERENCE_TERMINATORS: readonly BlockRule[] = [tableRule, fenceRule, blockquoteRule, hrRule, listRule, headingRule]
const BLOCKQUOTE_TERMINATORS: readonly BlockRule[] = [fenceRule, blockquoteRule, hrRule, listRule, headingRule]
const LIST_TERMINATORS: readonly BlockRule[] = [fenceRule, blockquoteRule, hrRule]

function matchesAny(rules: readonly BlockRule[], state: BlockState, line: number, endLine: number): boolean {
  for (let i = 0; i < rules.length; i++) {
    if (rules[i](state, line, endLine, true)) return true
  }
  return false
}

function tokenizeBlocks(state: BlockState, startLine: number, endLine: number): void {
  let line = startLine
  while (state.ensureLine(line, endLine)) {
    state.line = line = state.skipEmptyLines(line, endLine)
    if (!state.ensureLine(line, endLine)) break
    if (state.sCount[line] < state.blkIndent) break
    if (state.level >= MAX_NESTING) {
      state.line = state.drainToEnd(line, endLine)
      break
    }
    for (let i = 0; i < BLOCK_RULES.length; i++) {
      if (BLOCK_RULES[i](state, line, endLine, false)) break
    }
    line = state.line
    if (state.ensureLine(line, endLine) && state.isEmpty(line)) {
      line++
      state.line = line
    }
  }
}

/**
 * 提取提交消息中的 Markdown 链接引用定义（CommonMark §4.7 + GFM 表格块语义，
 * 对齐 COMMIT_MARKDOWN_OPTIONS 的 html: false），避免宿主包引入 markdown-it。
 */
export function extractCommitReferenceDefinitions(message: string): CommitReferenceMap | undefined {
  if (!message.includes(']:')) return undefined
  const normalized = message.replace(/\r\n?/g, '\n').replace(/\0/g, '\uFFFD')
  const state = new BlockState(normalized)
  tokenizeBlocks(state, 0, state.lineMax)
  return Object.keys(state.refs).length ? state.refs : undefined
}
