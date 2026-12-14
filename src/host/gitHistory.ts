import { execFile } from 'node:child_process'
import { join } from 'node:path'
import { domainToASCII } from 'node:url'
import { parser as baseMarkdownParser, type BlockContext, type LeafBlock, type LeafBlockParser, type Line } from '@lezer/markdown'
import { Parser as HtmlParser } from 'htmlparser2'
import { t } from '../shared/i18n'
import { normalizeReferenceLabel } from '../shared/wikilink'
import type { CommitDetails, CommitPreview, GraphCommit, HistoryFile } from '../shared/sourceControl'

// 内置 API v1 在 1.82.3 没有 refNames/skip。仅用内置扩展选定的 Git 做有界只读查询。
// 只接受宿主解析好的对象 ID，分支名、文件名和消息均不拼入命令行。
export interface HistorySource {
  cwd: string
  binary: string
  head: string
  upstream?: string
  filter?: string
  signal: AbortSignal
}
function objectId(hash: string) {
  if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i.test(hash)) throw new Error('Invalid Git object ID')
  return hash
}
function run(source: Pick<HistorySource, 'cwd' | 'binary' | 'signal'>, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(source.binary, args, {
      cwd: source.cwd, signal: source.signal, timeout: 10000, maxBuffer: 8 * 1024 * 1024,
      windowsHide: true, encoding: 'utf8', env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0' },
    }, (err, output, stderr) => err ? reject(new Error(stderr.trim() || err.message)) : resolve(output))
  })
}
export interface Cursor { skip: number; frontier: Map<string, number> }

/** 旧宿主会丢弃暂存的 T；只取这类路径，不重复遍历工作树或读取文件正文。 */
export async function readStagedTypeChanges(binary: string, cwd: string, signal: AbortSignal) {
  const raw = await run({ binary, cwd, signal },
    ['diff', '--cached', '--name-only', '--diff-filter=T', '--no-renames', '--no-ext-diff', '-z', '--'])
  return raw.split('\0').filter(Boolean).map(path => join(cwd, path))
}

/** 批量核对索引只取 Git 原有的模式和对象号，避免对每个暂存文件分别启动多次 Git。 */
export async function readIndexVersions(binary: string, cwd: string) {
  const raw = await run({ binary, cwd, signal: new AbortController().signal },
    ['diff', '--cached', '--raw', '--no-renames', '--no-abbrev', '--no-ext-diff', '-z', '--'])
  const fields = raw.split('\0')
  const versions = new Map<string, string>()
  for (let i = 0; i < fields.length - 1; i += 2) {
    const meta = /^:\d{6} (\d{6}) [a-f0-9]+ ([a-f0-9]+) ([ADMT])$/.exec(fields[i])
    if (!meta || !fields[i + 1]) throw new Error(t('scm.incomplete'))
    versions.set(join(cwd, fields[i + 1]), meta[3] === 'D' ? 'deleted' : meta[1] + ':' + objectId(meta[2]))
  }
  return versions
}

type ReferenceMap = Record<string, { href: string; title: string }>

const BAD_PROTO_RE = /^(?:vbscript|javascript|file|data):/
const GOOD_DATA_RE = /^data:image\/(?:gif|png|jpeg|webp);/
const UNESCAPE_ALL_RE = /\\([!"#$%&'()*+,\-./:;<=>?@[\\\]^_`{|}~])|&([a-z#][a-z0-9]{1,31});/gi
const DIGITAL_ENTITY_RE = /^#(?:x([a-f0-9]{1,8})|([0-9]{1,8}))$/i
const SETEXT_UNDERLINE_RE = /^(?:=+|-+)[ \t]*$/
const DEFAULT_URL_SAFE = new Set(Array.from("ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789;/?:@&=+$,-_.!~*'()#"))

function isAsciiSpace(code: number): boolean {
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

/** 复用宿主已打包的 htmlparser2 严格按 HTML5 属性语义解码带分号命名实体（与 markdown-it decodeHTMLStrict 等价）。 */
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

function normalizeLinkUrl(raw: string): string {
  const trimmed = raw.trim()
  const authMatch = /^((?:https?:)?\/\/)([^/?#]*)(.*)$/.exec(trimmed)
  if (authMatch) {
    const [, prefix, authority, rest] = authMatch
    const at = authority.lastIndexOf('@')
    const userinfo = at >= 0 ? encodeUrlPart(authority.slice(0, at)) + '@' : ''
    const hostPort = at >= 0 ? authority.slice(at + 1) : authority
    let formattedHost: string
    if (hostPort.startsWith('[')) {
      const close = hostPort.indexOf(']')
      if (close > 0) {
        const ipv6 = encodeUrlPart(hostPort.slice(1, close))
        const after = hostPort.slice(close + 1)
        const portMatch = /^(:[0-9]*)$/.exec(after)
        formattedHost = `[${ipv6}]${portMatch ? portMatch[1] : encodeUrlPart(after)}`
      } else {
        formattedHost = encodeUrlPart(hostPort)
      }
    } else {
      const portMatch = /:([0-9]*)$/.exec(hostPort)
      const rawHost = portMatch ? hostPort.slice(0, -portMatch[0].length) : hostPort
      const port = portMatch ? portMatch[0] : ''
      const ascii = rawHost ? (domainToASCII(rawHost) || rawHost) : ''
      formattedHost = encodeUrlPart(ascii) + port
    }
    return prefix + userinfo + formattedHost + encodeUrlPart(rest)
  }
  const mailtoMatch = /^(mailto:)([^/?#]*@)([^/?#]+)(.*)$/.exec(trimmed)
  if (mailtoMatch) {
    const [, prefix, userAt, rawHost, rest] = mailtoMatch
    const ascii = domainToASCII(rawHost) || rawHost
    return prefix + encodeUrlPart(userAt.slice(0, -1)) + '@' + encodeUrlPart(ascii) + encodeUrlPart(rest)
  }
  return encodeUrlPart(trimmed)
}

function validateLinkUrl(url: string): boolean {
  const str = url.trim().toLowerCase()
  return BAD_PROTO_RE.test(str) ? GOOD_DATA_RE.test(str) : true
}

function parseLinkDestination(str: string, start: number, max: number): { ok: boolean; pos: number; str: string } {
  let pos = start
  if (pos >= max) return { ok: false, pos: 0, str: '' }
  if (str.charCodeAt(pos) === 60 /* '<' */) {
    pos++
    while (pos < max) {
      const code = str.charCodeAt(pos)
      if (code === 10 || code === 60) return { ok: false, pos: 0, str: '' }
      if (code === 62 /* '>' */) {
        return { ok: true, pos: pos + 1, str: unescapeMarkdown(str.slice(start + 1, pos)) }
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
    const code = str.charCodeAt(pos)
    if (code === 32 || code < 0x20 || code === 0x7f) break
    if (code === 92 && pos + 1 < max) {
      if (str.charCodeAt(pos + 1) === 32) break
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
  return { ok: true, pos, str: unescapeMarkdown(str.slice(start, pos)) }
}

function parseLinkTitle(str: string, start: number, max: number): { ok: boolean; canContinue: boolean; pos: number; str: string } {
  if (start >= max) return { ok: false, canContinue: false, pos: 0, str: '' }
  let marker = str.charCodeAt(start)
  if (marker !== 34 && marker !== 39 && marker !== 40) return { ok: false, canContinue: false, pos: 0, str: '' }
  if (marker === 40) marker = 41
  let pos = start + 1
  while (pos < max) {
    const code = str.charCodeAt(pos)
    if (code === marker) {
      return { ok: true, canContinue: false, pos: pos + 1, str: unescapeMarkdown(str.slice(start + 1, pos)) }
    }
    if (code === 40 && marker === 41) return { ok: false, canContinue: false, pos: 0, str: '' }
    if (code === 92 && pos + 1 < max) pos++
    pos++
  }
  return { ok: false, canContinue: true, pos, str: '' }
}

interface ParsedReference {
  label: string
  href: string
  title: string
  endLine: number
}

type ReferenceEvalResult =
  | { state: 'failed' }
  | { state: 'need-more'; fallback?: ParsedReference }
  | ({ state: 'complete' | 'complete-or-more' } & ParsedReference)

function evalReferenceLines(lines: readonly string[]): ReferenceEvalResult {
  const str = lines.join('\n')
  const max = str.length
  const lineEndOffsets: number[] = []
  for (let i = 0, acc = 0; i < lines.length; i++) {
    acc += lines[i].length
    lineEndOffsets.push(acc)
    acc += 1
  }
  const lineIndexAt = (offset: number): number => {
    for (let i = 0; i < lineEndOffsets.length; i++) {
      if (offset <= lineEndOffsets[i]) return i
    }
    return lineEndOffsets.length - 1
  }

  let pos = 1
  let labelEnd = -1
  for (; pos < max; pos++) {
    const ch = str.charCodeAt(pos)
    if (ch === 91 /* '[' */) return { state: 'failed' }
    if (ch === 93 /* ']' */) {
      labelEnd = pos
      break
    }
    if (ch === 92 /* '\\' */) pos++
  }
  if (labelEnd < 0) return { state: 'need-more' }
  if (labelEnd + 1 >= max || str.charCodeAt(labelEnd + 1) !== 58 /* ':' */) return { state: 'failed' }

  const label = normalizeReferenceLabel(str.slice(1, labelEnd))
  if (!label) return { state: 'failed' }

  pos = labelEnd + 2
  let sawNewlineAfterColon = false
  while (pos < max) {
    const ch = str.charCodeAt(pos)
    if (ch === 10) {
      if (sawNewlineAfterColon) return { state: 'failed' }
      sawNewlineAfterColon = true
      pos++
    } else if (isAsciiSpace(ch)) {
      pos++
    } else {
      break
    }
  }
  if (pos >= max) return { state: 'need-more' }

  const dest = parseLinkDestination(str, pos, max)
  if (!dest.ok) return { state: 'failed' }
  const href = normalizeLinkUrl(dest.str)
  if (!validateLinkUrl(href)) return { state: 'failed' }

  pos = dest.pos
  const destEndLine = lineIndexAt(pos) + 1
  const destLineEnd = lineEndOffsets[destEndLine - 1]
  let wsPos = pos
  let sawSpaceOrNewline = false
  while (wsPos < max) {
    const ch = str.charCodeAt(wsPos)
    if (ch === 10 || isAsciiSpace(ch)) {
      sawSpaceOrNewline = true
      wsPos++
    } else {
      break
    }
  }

  if (wsPos >= max) {
    return { state: 'complete-or-more', label, href, title: '', endLine: destEndLine }
  }

  const sameLineAsDest = wsPos < destLineEnd
  if (!sawSpaceOrNewline) return { state: 'failed' }

  const titleRes = parseLinkTitle(str, wsPos, max)
  if (titleRes.canContinue) {
    return {
      state: 'need-more',
      fallback: sameLineAsDest ? undefined : { label, href, title: '', endLine: destEndLine },
    }
  }
  if (titleRes.ok) {
    const titleEndLine = lineIndexAt(titleRes.pos) + 1
    const titleLineEnd = lineEndOffsets[titleEndLine - 1]
    let p = titleRes.pos
    while (p < titleLineEnd && isAsciiSpace(str.charCodeAt(p))) p++
    if (p === titleLineEnd) {
      return { state: 'complete', label, href, title: titleRes.str, endLine: titleEndLine }
    }
    if (sameLineAsDest) return { state: 'failed' }
    return { state: 'complete', label, href, title: '', endLine: destEndLine }
  }

  if (sameLineAsDest) return { state: 'failed' }
  return { state: 'complete', label, href, title: '', endLine: destEndLine }
}

let activeReferenceSink: ReferenceMap | null = null

function recordReference(label: string, href: string, title: string): void {
  if (activeReferenceSink && !Object.prototype.hasOwnProperty.call(activeReferenceSink, label)) {
    activeReferenceSink[label] = { href, title }
  }
}

class CommitLinkReferenceParser implements LeafBlockParser {
  private readonly lines: string[]
  private failed = false
  private fallbackOnly: { label: string; href: string; title: string } | null = null
  private result: ReferenceEvalResult

  constructor(leaf: LeafBlock) {
    this.lines = [leaf.content]
    this.result = evalReferenceLines(this.lines)
    if (this.result.state === 'failed') this.failed = true
  }

  isAbsorbingMultiline(): boolean {
    return !this.failed && !this.fallbackOnly && this.result.state === 'need-more'
  }

  flushFallback(): void {
    if (!this.fallbackOnly) return
    recordReference(this.fallbackOnly.label, this.fallbackOnly.href, this.fallbackOnly.title)
    this.fallbackOnly = null
    this.failed = true
  }

  nextLine(cx: BlockContext, line: Line, leaf: LeafBlock): boolean {
    if (this.failed || this.fallbackOnly) return false
    if (this.result.state === 'complete' && this.result.endLine === this.lines.length) {
      recordReference(this.result.label, this.result.href, this.result.title)
      cx.addLeafElement(leaf, cx.elt('LinkReference', leaf.start, leaf.start + leaf.content.length))
      return true
    }
    const prev = this.result
    const prevLen = this.lines.length
    this.lines.push(line.text.slice(line.pos))
    const next = evalReferenceLines(this.lines)
    this.result = next
    if (next.state === 'failed') {
      if (prev.state === 'complete-or-more' || prev.state === 'complete') {
        recordReference(prev.label, prev.href, prev.title)
        cx.addLeafElement(leaf, cx.elt('LinkReference', leaf.start, leaf.start + leaf.content.length))
        return true
      }
      this.failed = true
      return false
    }
    if (next.state === 'complete') {
      if (next.endLine === prevLen) {
        recordReference(next.label, next.href, next.title)
        cx.addLeafElement(leaf, cx.elt('LinkReference', leaf.start, leaf.start + leaf.content.length))
        return true
      }
      if (next.endLine < prevLen) {
        this.fallbackOnly = { label: next.label, href: next.href, title: next.title }
        return false
      }
    }
    return false
  }

  finish(cx: BlockContext, leaf: LeafBlock): boolean {
    if (this.failed) return false
    if (this.fallbackOnly) {
      this.flushFallback()
      return false
    }
    const r = this.result
    if (r.state === 'complete' || r.state === 'complete-or-more') {
      recordReference(r.label, r.href, r.title)
      cx.addLeafElement(leaf, cx.elt('LinkReference', leaf.start, leaf.start + leaf.content.length))
      return true
    }
    if (r.state === 'need-more' && r.fallback) {
      recordReference(r.fallback.label, r.fallback.href, r.fallback.title)
      return false
    }
    return false
  }
}

/** 配合 CommitLinkReferenceParser 的 Setext 下划线观测器：不截胡未闭合的多行标题，且落盘已回退的引用定义。 */
class CommitSetextHeadingParser implements LeafBlockParser {
  private readonly refParser: CommitLinkReferenceParser | undefined

  constructor(leaf: LeafBlock) {
    this.refParser = leaf.parsers.find((p): p is CommitLinkReferenceParser => p instanceof CommitLinkReferenceParser)
  }

  nextLine(cx: BlockContext, line: Line, leaf: LeafBlock): boolean {
    if (this.refParser?.isAbsorbingMultiline()) return false
    if (line.indent >= line.baseIndent + 4) return false
    if (cx.parentType().name === 'Blockquote' && line.markers.length === 0) return false
    const rest = line.text.slice(line.pos)
    if (!SETEXT_UNDERLINE_RE.test(rest)) return false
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

const commitReferenceParser = baseMarkdownParser.configure({
  remove: ['LinkReference', 'SetextHeading'],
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

/**
 * 提取提交消息中的 Markdown 链接引用定义（CommonMark §4.7，保留围栏/缩进代码、
 * 引用块与列表上下文，并与 webview 侧 markdown-it 行为等价），避免宿主包引入 markdown-it。
 */
export function extractCommitReferenceDefinitions(message: string): ReferenceMap | undefined {
  if (!message.includes(']:')) return undefined
  const src = message.replace(/\r\n?/g, '\n').replace(/\0/g, '\uFFFD')
  const refs: ReferenceMap = {}
  activeReferenceSink = refs
  try {
    commitReferenceParser.parse(src)
  } finally {
    activeReferenceSink = null
  }
  return Object.keys(refs).length ? refs : undefined
}

/** %s 没有正文中的引用定义。只对疑似引用式链接的摘要按页补查一次，不把整篇消息留在图表快照。 */
async function readSummaryReferences(source: HistorySource, commits: GraphCommit[]) {
  const candidates = new Map<string, GraphCommit>()
  for (const commit of commits) {
    if (commit.summary.includes('[') && /\](?!\()/.test(commit.summary)) candidates.set(commit.hash, commit)
  }
  if (!candidates.size) return
  const fields = (await run(source, ['show', '-s', '--no-show-signature', '--no-color', '-z',
    '--format=%H%x00%B', ...candidates.keys(), '--'])).split('\0')
  for (let i = 0; i + 1 < fields.length; i += 2) {
    const commit = candidates.get(fields[i])
    const message = fields[i + 1]
    if (!commit || !message.includes(']:')) continue
    // 必须保留引用块和列表等上下文，才能让多行定义和重名优先级与详情一致。
    const refs = extractCommitReferenceDefinitions(message)
    if (refs) commit.referenceDefinitions = refs
  }
}

/** 两个起点分别标 1、2，拓扑序中子节点先到，父节点同时收到两侧即共同历史。 */
export async function readCommits(source: HistorySource, size: number, cursor?: Cursor) {
  const { head, upstream, filter } = source
  const tips = filter ? [filter] : upstream && upstream !== head ? [head, upstream] : [head]
  const skip = cursor?.skip ?? 0
  const frontier = new Map(cursor?.frontier ?? tips.map((tip,i) => [tip, i + 1] as const))
  const raw = await run(source, ['log', '--topo-order', '--no-color', '--no-show-signature', '-z',
    '--format=%H%x00%P%x00%s', '--max-count=' + (size + 1), '--skip=' + skip, ...tips.map(objectId), '--'])
  const tokens = raw.split('\0')
  const commits: GraphCommit[] = []
  for (let i = 0; i + 2 < tokens.length && commits.length < size; i += 3) {
    const hash = objectId(tokens[i])
    const parents = tokens[i+1].split(' ').filter(Boolean).map(objectId)
    const side = frontier.get(hash) ?? 0
    frontier.delete(hash)
    for (const parent of parents) frontier.set(parent, side | (frontier.get(parent) ?? 0))
    commits.push({ hash, parents, summary: tokens[i+2], refs: [], current: hash === head,
      direction: tips.length < 2 ? undefined : side === 1 ? 'out' : side === 2 ? 'in' : undefined })
  }
  try {
    await readSummaryReferences(source, commits)
  } catch (error) {
    if (source.signal.aborted) throw error
    // 超长正文等原因导致补查失败时，保留已经读到的提交与分页，摘要显示引用原文。
    console.warn('[vsidian] Git summary reference lookup failed', error)
  }
  return { commits, more: tokens.length > size * 3 + 1, cursor: { skip: skip + commits.length, frontier } }
}

/** 两条路径共用第一父提交和浅克隆判断；浅边界不能当作根提交统计。 */
async function comparison(source: HistorySource, hash: string, parent?: string) {
  const id = objectId(hash)
  if (parent) return [objectId(parent), id]
  const header = (await run(source, ['cat-file', 'commit', id])).split('\n\n', 1)[0]
  return /^parent /m.test(header) ? undefined : [id]
}

/** 悬停只回送汇总，不把路径列表和整篇消息写入共享图表快照。 */
export async function readCommitPreview(source: HistorySource, hash: string, parent?: string): Promise<CommitPreview> {
  const [author, date, message] = (await run(source, ['show', '-s', '--no-show-signature', '--no-color',
    '--format=%an%x00%aI%x00%B', objectId(hash), '--'])).trimEnd().split('\0')
  const preview: CommitPreview = { author, date, message }
  try {
    const range = await comparison(source, hash, parent)
    if (!range) return preview
    const fields = (await run(source, ['diff-tree', '--no-commit-id', '--root', '--numstat', '-r', '-z',
      '--no-ext-diff', '--no-textconv', '-M', ...range, '--'])).split('\0')
    const stats = { files: 0, insertions: 0, deletions: 0 }
    for (let i = 0; i < fields.length - 1; i++) {
      const match = /^(\d+|-)\t(\d+|-)\t/.exec(fields[i])
      if (!match) return preview
      stats.files++
      // 二进制文件只有文件数；改名记录的两个路径各自占一个 NUL 字段。
      if (match[1] !== '-') stats.insertions += Number(match[1])
      if (match[2] !== '-') stats.deletions += Number(match[2])
      if (fields[i].length === match[0].length) i += 2
    }
    preview.stats = stats
  } catch (error) {
    if (source.signal.aborted) throw error
    // 大提交的差异可能超过有界查询预算。仍可阅读提交消息，不虚报零更改。
  }
  return preview
}

export async function readDetails(source: HistorySource, hash: string, parent?: string): Promise<CommitDetails> {
  const range = await comparison(source, hash, parent)
  if (!range) return { shallow: true, files: [] }
  const paths = (await run(source, ['diff-tree', '--no-commit-id', '--root', '--name-status', '-r', '-z',
    '-M', ...range, '--'])).split('\0')
  const files: HistoryFile[] = []
  for (let i = 0; i < paths.length && paths[i];) {
    const kind = paths[i++][0]
    const oldPath = kind === 'R' || kind === 'C' ? paths[i++] : undefined
    const status = kind === 'A' || kind === 'D' || kind === 'C' || kind === 'R' ? kind : 'M'
    files.push({ path: paths[i++], oldPath, status })
  }
  return { shallow: false, files }
}
