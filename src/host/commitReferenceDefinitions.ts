import { domainToASCII } from 'node:url'
import {
  parser as baseMarkdownParser,
  type BlockContext,
  type LeafBlock,
  type LeafBlockParser,
  type Line,
} from '@lezer/markdown'
import { Parser as HtmlParser } from 'htmlparser2'
import { normalizeReferenceLabel } from '../shared/wikilink'

export type CommitReferenceMap = Record<string, { href: string; title: string }>

interface ParsedRef {
  label: string
  href: string
  title: string
}

const BAD_PROTO_RE = /^(?:vbscript|javascript|file|data):/
const GOOD_DATA_RE = /^data:image\/(?:gif|png|jpeg|webp);/
const UNESCAPE_ALL_RE = /\\([!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~])|&([a-z#][a-z0-9]{1,31});/gi
const DIGITAL_ENTITY_RE = /^#(?:x([a-f0-9]{1,8})|([0-9]{1,8}))$/i
const SETEXT_UNDERLINE_RE = /^(?:=+|-+)[ \t]*$/
const DEFAULT_URL_SAFE = new Set(Array.from("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789;/?:@&=+$,-_.!~*'()#"))
// 对齐 mdurl.parse 的 nonHostChars：避免将含 \ 等非法主机字符的尾部传给 WHATWG domainToASCII 遭静默截断
const NON_HOST_CHAR_RE = /[%/?;#'{}|\\^`<>" \r\n\t]/
// CommonMark §4.7 规定链接标签最多 999 字符；对跨行标题同步施加有界上限防超大提交内存/重扫退化
const MAX_LABEL_CHARS = 999
const MAX_MULTILINE_TITLE_LINES = 64
const MAX_MULTILINE_TITLE_CHARS = 8192

function isAsciiSpace(code: number): boolean {
  return code === 9 || code === 32
}

function isOnlyAsciiSpace(str: string, from: number): boolean {
  for (let i = from; i < str.length; i++) {
    if (!isAsciiSpace(str.charCodeAt(i))) return false
  }
  return true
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
function parseLinkDestinationInLine(line: string, start: number): { ok: boolean; pos: number; str: string } {
  const max = line.length
  let pos = start
  if (pos >= max) return { ok: false, pos: 0, str: '' }
  if (line.charCodeAt(pos) === 60 /* '<' */) {
    pos++
    while (pos < max) {
      const code = line.charCodeAt(pos)
      if (code === 60) return { ok: false, pos: 0, str: '' }
      if (code === 62 /* '>' */) {
        return { ok: true, pos: pos + 1, str: unescapeMarkdown(line.slice(start + 1, pos)) }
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
    const code = line.charCodeAt(pos)
    if (code === 32 || code < 0x20 || code === 0x7f) break
    if (code === 92 && pos + 1 < max) {
      if (line.charCodeAt(pos + 1) === 32) {
        // 裸 URL 末尾反斜杠紧接空格时保留反斜杠并在空格处止步（与 markdown-it 一致）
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
  return { ok: true, pos, str: unescapeMarkdown(line.slice(start, pos)) }
}

type TitleSegmentResult =
  | { kind: 'closed'; content: string; endPos: number }
  | { kind: 'continue'; content: string }
  | { kind: 'invalid' }

function scanTitleSegment(line: string, start: number, closeMarker: number): TitleSegmentResult {
  let pos = start
  while (pos < line.length) {
    const code = line.charCodeAt(pos)
    if (code === closeMarker) {
      return { kind: 'closed', content: line.slice(start, pos), endPos: pos + 1 }
    }
    if (code === 40 && closeMarker === 41) {
      return { kind: 'invalid' }
    }
    if (code === 92 && pos + 1 < line.length) {
      pos += 2
      continue
    }
    pos++
  }
  return { kind: 'continue', content: line.slice(start) }
}

function countBlockquoteDepth(cx: BlockContext): number {
  let quotes = 0
  for (let d = 0; d < cx.depth; d++) {
    if (cx.parentType(d).name === 'Blockquote') quotes++
  }
  return quotes
}

function isValidSetextUnderline(cx: BlockContext, line: Line, rest: string): boolean {
  if (line.indent >= line.baseIndent + 4) return false
  if (line.markers.length < countBlockquoteDepth(cx)) return false
  return SETEXT_UNDERLINE_RE.test(rest)
}

interface ParseSession {
  refs: CommitReferenceMap
  pendingSegments: string[]
  lastQuotePos: Record<number, number>
}

let activeSession: ParseSession | null = null

function recordReference(ref: ParsedRef): void {
  if (activeSession && !Object.prototype.hasOwnProperty.call(activeSession.refs, ref.label)) {
    activeSession.refs[ref.label] = { href: ref.href, title: ref.title }
  }
}

type RefState = 'label' | 'expect-dest' | 'expect-title' | 'in-title' | 'complete' | 'fallback-only' | 'failed'

/**
 * O(L) 增量 CommonMark §4.7 引用定义状态机：
 * 每行仅扫描当前新增行字符，不重扫前文，彻底避免大提交 O(L²) 退化。
 */
class CommitLinkReferenceParser implements LeafBlockParser {
  private state: RefState = 'label'
  private readonly labelChunks: string[] = []
  private labelLen = 0
  private label = ''
  private destRef: ParsedRef | null = null
  private completedRef: ParsedRef | null = null
  private titleMarker = 0
  private titleStartedSameLine = false
  private readonly titleChunks: string[] = []
  private titleChars = 0
  private sawSetextInUnclosedTitle = false
  private readonly linesAfterFirstSetext: string[] = []
  private consumedCurrentLine = false

  constructor(leaf: LeafBlock) {
    this.processLabelLine(leaf.content, 1)
  }

  private emit(cx: BlockContext, leaf: LeafBlock, ref: ParsedRef): true {
    recordReference(ref)
    cx.addLeafElement(leaf, cx.elt('LinkReference', leaf.start, leaf.start + leaf.content.length))
    return true
  }

  isBlockingSetext(): boolean {
    if (this.consumedCurrentLine) {
      this.consumedCurrentLine = false
      return true
    }
    return this.state === 'label' || this.state === 'expect-dest' || this.state === 'in-title'
  }

  flushFallback(): void {
    if (this.state === 'fallback-only' && this.destRef) {
      recordReference(this.destRef)
      this.destRef = null
      this.state = 'failed'
    }
  }

  private enqueueAfterSetext(): void {
    if (!this.sawSetextInUnclosedTitle || this.linesAfterFirstSetext.length === 0) return
    const tail = this.linesAfterFirstSetext.join('\n')
    this.sawSetextInUnclosedTitle = false
    this.linesAfterFirstSetext.length = 0
    if (activeSession && tail.includes(']:')) {
      activeSession.pendingSegments.push(tail)
    }
  }

  private abortMultilineTitle(): void {
    this.titleChunks.length = 0
    this.titleChars = 0
    if (this.titleStartedSameLine) {
      this.state = 'failed'
      return
    }
    if (this.sawSetextInUnclosedTitle && this.destRef) {
      recordReference(this.destRef)
      this.destRef = null
      this.enqueueAfterSetext()
      this.state = 'failed'
      return
    }
    this.state = 'fallback-only'
  }

  private processLabelLine(line: string, startPos: number): boolean {
    let pos = startPos
    while (pos < line.length) {
      const ch = line.charCodeAt(pos)
      if (ch === 91 /* '[' */) {
        this.state = 'failed'
        return false
      }
      if (ch === 93 /* ']' */) {
        if (pos + 1 >= line.length || line.charCodeAt(pos + 1) !== 58 /* ':' */) {
          this.state = 'failed'
          return false
        }
        const part = line.slice(startPos, pos)
        this.labelLen += part.length
        if (this.labelLen > MAX_LABEL_CHARS) {
          this.state = 'failed'
          this.labelChunks.length = 0
          return false
        }
        this.labelChunks.push(part)
        const normalized = normalizeReferenceLabel(this.labelChunks.join('\n'))
        this.labelChunks.length = 0
        if (!normalized) {
          this.state = 'failed'
          return false
        }
        this.label = normalized
        this.state = 'expect-dest'
        return this.processDestLine(line, pos + 2)
      }
      if (ch === 92 /* '\\' */) {
        pos += 2
        continue
      }
      pos++
    }
    const part = line.slice(startPos)
    this.labelLen += part.length + 1
    if (this.labelLen > MAX_LABEL_CHARS) {
      this.state = 'failed'
      this.labelChunks.length = 0
      return false
    }
    this.labelChunks.push(part)
    return true
  }

  private processDestLine(line: string, startPos: number): boolean {
    let pos = startPos
    while (pos < line.length && isAsciiSpace(line.charCodeAt(pos))) pos++
    if (pos >= line.length) return true

    const dest = parseLinkDestinationInLine(line, pos)
    if (!dest.ok) {
      this.state = 'failed'
      return false
    }
    const href = normalizeLinkUrl(dest.str)
    if (!validateLinkUrl(href)) {
      this.state = 'failed'
      return false
    }

    this.destRef = { label: this.label, href, title: '' }
    let afterPos = dest.pos
    while (afterPos < line.length && isAsciiSpace(line.charCodeAt(afterPos))) afterPos++
    if (afterPos >= line.length) {
      this.state = 'expect-title'
      return true
    }
    if (afterPos === dest.pos) {
      this.state = 'failed'
      return false
    }
    const marker = line.charCodeAt(afterPos)
    if (marker !== 34 && marker !== 39 && marker !== 40) {
      this.state = 'failed'
      return false
    }
    const closeMarker = marker === 40 ? 41 : marker
    const scan = scanTitleSegment(line, afterPos + 1, closeMarker)
    if (scan.kind === 'invalid') {
      this.state = 'failed'
      return false
    }
    if (scan.kind === 'closed') {
      if (!isOnlyAsciiSpace(line, scan.endPos)) {
        this.state = 'failed'
        return false
      }
      this.completedRef = { label: this.label, href, title: unescapeMarkdown(scan.content) }
      this.state = 'complete'
      return true
    }
    this.titleMarker = closeMarker
    this.titleStartedSameLine = true
    this.titleChunks.length = 0
    this.titleChunks.push(scan.content)
    this.titleChars = scan.content.length
    this.state = 'in-title'
    return true
  }

  nextLine(cx: BlockContext, line: Line, leaf: LeafBlock): boolean {
    this.consumedCurrentLine = false
    if (this.state === 'failed' || this.state === 'fallback-only') return false
    if (this.state === 'complete' && this.completedRef) {
      return this.emit(cx, leaf, this.completedRef)
    }

    const rest = line.text.slice(line.pos)
    if (this.state === 'label') {
      this.consumedCurrentLine = this.processLabelLine(rest, 0)
      return false
    }
    if (this.state === 'expect-dest') {
      this.consumedCurrentLine = this.processDestLine(rest, 0)
      return false
    }
    if (this.state === 'expect-title' && this.destRef) {
      const marker = rest.length > 0 ? rest.charCodeAt(0) : 0
      if (marker !== 34 && marker !== 39 && marker !== 40) {
        return this.emit(cx, leaf, this.destRef)
      }
      const closeMarker = marker === 40 ? 41 : marker
      const scan = scanTitleSegment(rest, 1, closeMarker)
      if (scan.kind === 'invalid') {
        return this.emit(cx, leaf, this.destRef)
      }
      if (scan.kind === 'closed') {
        if (!isOnlyAsciiSpace(rest, scan.endPos)) {
          return this.emit(cx, leaf, this.destRef)
        }
        this.completedRef = {
          label: this.destRef.label,
          href: this.destRef.href,
          title: unescapeMarkdown(scan.content),
        }
        this.state = 'complete'
        this.consumedCurrentLine = true
        return false
      }
      this.titleMarker = closeMarker
      this.titleStartedSameLine = false
      this.titleChunks.length = 0
      this.titleChunks.push(scan.content)
      this.titleChars = scan.content.length
      this.sawSetextInUnclosedTitle = false
      this.linesAfterFirstSetext.length = 0
      this.state = 'in-title'
      this.consumedCurrentLine = true
      return false
    }
    if (this.state === 'in-title' && this.destRef) {
      if (!this.titleStartedSameLine) {
        if (this.sawSetextInUnclosedTitle) {
          // 保留相对当前容器的缩进（basePos 起），避免重解析时丢失 4 格缩进代码块语义
          this.linesAfterFirstSetext.push(line.text.slice(line.basePos))
        } else if (isValidSetextUnderline(cx, line, rest)) {
          // 若整段后文已无匹配闭合引号，立即可判定标题必不闭合，当场移交 Setext 终结段落
          const lastQuote = activeSession?.lastQuotePos[this.titleMarker] ?? -1
          if (cx.lineStart > lastQuote) {
            this.titleChunks.length = 0
            this.titleChars = 0
            this.state = 'fallback-only'
            return false
          }
          this.sawSetextInUnclosedTitle = true
        }
      }
      const scan = scanTitleSegment(rest, 0, this.titleMarker)
      if (scan.kind === 'invalid') {
        this.abortMultilineTitle()
        return false
      }
      if (scan.kind === 'closed') {
        if (!isOnlyAsciiSpace(rest, scan.endPos)) {
          this.abortMultilineTitle()
          return false
        }
        this.titleChunks.push(scan.content)
        const title = unescapeMarkdown(this.titleChunks.join('\n'))
        this.titleChunks.length = 0
        this.titleChars = 0
        this.sawSetextInUnclosedTitle = false
        this.linesAfterFirstSetext.length = 0
        this.completedRef = { label: this.destRef.label, href: this.destRef.href, title }
        this.state = 'complete'
        this.consumedCurrentLine = true
        return false
      }
      this.titleChunks.push(scan.content)
      this.titleChars += scan.content.length + 1
      if (this.titleChunks.length > MAX_MULTILINE_TITLE_LINES || this.titleChars > MAX_MULTILINE_TITLE_CHARS) {
        this.abortMultilineTitle()
        return false
      }
      this.consumedCurrentLine = true
      return false
    }
    return false
  }

  finish(cx: BlockContext, leaf: LeafBlock): boolean {
    if (this.state === 'complete' && this.completedRef) {
      return this.emit(cx, leaf, this.completedRef)
    }
    if (this.state === 'expect-title' && this.destRef) {
      return this.emit(cx, leaf, this.destRef)
    }
    if (this.state === 'fallback-only') {
      this.flushFallback()
      return false
    }
    if (this.state === 'in-title' && !this.titleStartedSameLine && this.destRef) {
      recordReference(this.destRef)
      this.destRef = null
      this.enqueueAfterSetext()
      return false
    }
    return false
  }
}

/** 配合 CommitLinkReferenceParser 的 Setext 下划线观测器：不截胡本行刚消费的 URL/进行中的多行标题，且先落盘已回退的定义。 */
class CommitSetextHeadingParser implements LeafBlockParser {
  private readonly refParser: CommitLinkReferenceParser | undefined

  constructor(leaf: LeafBlock) {
    this.refParser = leaf.parsers.find((p): p is CommitLinkReferenceParser => p instanceof CommitLinkReferenceParser)
  }

  nextLine(cx: BlockContext, line: Line, leaf: LeafBlock): boolean {
    if (this.refParser?.isBlockingSetext()) return false
    const rest = line.text.slice(line.pos)
    if (!isValidSetextUnderline(cx, line, rest)) return false
    this.refParser?.flushFallback()
    const nodeType = rest.charCodeAt(0) === 61 /* '=' */ ? 'SetextHeading1' : 'SetextHeading2'
    cx.nextLine()
    cx.addLeafElement(leaf, cx.elt(nodeType, leaf.start, cx.prevLineEnd()))
    return true
  }

  finish(): boolean {
    return false
  }
}

interface ConfigurableEndLeafParser {
  endLeafBlock: Array<(cx: BlockContext, line: Line, leaf: LeafBlock) => boolean>
}

const commitReferenceParser = baseMarkdownParser.configure({
  // 对齐 COMMIT_MARKDOWN_OPTIONS ({ html: false, breaks: true })：禁用 HTMLBlock
  remove: ['LinkReference', 'SetextHeading', 'HTMLBlock'],
  parseBlock: [
    {
      name: 'LinkReference',
      leaf(_cx, leaf) {
        return leaf.content.charCodeAt(0) === 91 /* '[' */ ? new CommitLinkReferenceParser(leaf) : null
      },
    },
    {
      name: 'SetextHeading',
      leaf(_cx, leaf) {
        return new CommitSetextHeadingParser(leaf)
      },
    },
  ],
})

// Lezer 的 remove: ['HTMLBlock'] 不会移除 DefaultEndLeaf 中的 isHTMLBlock 终止检查；
// 仅在本私有实例上按探针精准剔除该项，避免 <div>/<!-- 等 HTML 行在 html: false 下错误打断段落或跨行标题。
const privateEndLeaf = (commitReferenceParser as unknown as ConfigurableEndLeafParser).endLeafBlock
const htmlEndLeafProbe = { text: '<div>', pos: 0, indent: 0, baseIndent: 0, next: 60, skipSpace: (p: number) => p } as unknown as Line
;(commitReferenceParser as unknown as ConfigurableEndLeafParser).endLeafBlock = privateEndLeaf.filter((fn) => {
  try {
    return !fn(null as unknown as BlockContext, htmlEndLeafProbe, null as unknown as LeafBlock)
  } catch {
    return true
  }
})

/**
 * 提取提交消息中的 Markdown 链接引用定义（CommonMark §4.7，保留围栏/缩进代码、
 * 引用块与列表上下文，对齐 COMMIT_MARKDOWN_OPTIONS 的 html: false 语义），
 * 避免宿主包引入 markdown-it。
 */
export function extractCommitReferenceDefinitions(message: string): CommitReferenceMap | undefined {
  if (!message.includes(']:')) return undefined
  const normalized = message.replace(/\r\n?/g, '\n').replace(/\0/g, '\uFFFD')
  const session: ParseSession = {
    refs: {},
    pendingSegments: [normalized],
    lastQuotePos: {},
  }
  activeSession = session
  try {
    while (session.pendingSegments.length > 0) {
      const seg = session.pendingSegments.shift()!
      session.lastQuotePos = {
        34: seg.lastIndexOf('"'),
        39: seg.lastIndexOf("'"),
        41: seg.lastIndexOf(')'),
      }
      commitReferenceParser.parse(seg)
    }
  } finally {
    activeSession = null
  }
  return Object.keys(session.refs).length ? session.refs : undefined
}
