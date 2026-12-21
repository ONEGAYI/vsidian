// 代码块语法高亮引擎装配（工单 #83，规格 docs/specs/code-block-card.md）：
// 官方 Lezer 语言包 + @codemirror/legacy-modes StreamLanguage，统一经
// @lezer/highlight 的 classHighlighter 产出 tok-* 稳定类名；函数调用额外补
// tok-function（classHighlighter 会回退到变量/属性类）——live 的 mark
// 装饰与阅读渲染（#84）共用同一词表与色板（main.css 明暗两套）。
//
// - 语言路由：shared/codeLangs 的语言 id → Parser（javascript/typescript
//   共用 TS+JSX 方言 parser；shell/powershell/yaml/verilog 走 StreamLanguage）
// - 缓存：按 (languageId, code) LRU 缓存 token 区间（64 条），键入路径只
//   重解析被编辑的块；装饰实例另在 liveCodeCard 按 class 缓存
// - 超大围栏（> 4096 行）跳过着色降级纯文本（逐键全块解析不可接受；
//   已知限制随 #85 性能文档记录）
// - 本模块不做 DOM/CM6 装饰（纯区间计算），node 单测直驱
import { classHighlighter, highlightTree, tagHighlighter, tags } from '@lezer/highlight'
import type { Parser } from '@lezer/common'
import { StreamLanguage, type StreamParser } from '@codemirror/language'
import { javascript } from '@codemirror/lang-javascript'
import { json } from '@codemirror/lang-json'
import { jsonc, json5 } from './jsonDialects'
import { html } from '@codemirror/lang-html'
import { css } from '@codemirror/lang-css'
import { python } from '@codemirror/lang-python'
import { cpp } from '@codemirror/lang-cpp'
import { java } from '@codemirror/lang-java'
import { go } from '@codemirror/lang-go'
import { rust } from '@codemirror/lang-rust'
import { sql, PostgreSQL, MySQL, SQLite, SQLDialect } from '@codemirror/lang-sql'
import { shell } from '@codemirror/legacy-modes/mode/shell'
import { powerShell } from '@codemirror/legacy-modes/mode/powershell'
import { yaml } from '@codemirror/legacy-modes/mode/yaml'
import { verilog } from '@codemirror/legacy-modes/mode/verilog'
import { tcl } from '@codemirror/legacy-modes/mode/tcl'
import { vhdl } from '@codemirror/legacy-modes/mode/vhdl'

import { toml } from '@codemirror/legacy-modes/mode/toml'
import { properties } from '@codemirror/legacy-modes/mode/properties'
import { xml } from '@codemirror/legacy-modes/mode/xml'
import { dockerFile } from '@codemirror/legacy-modes/mode/dockerfile'
import { cmake } from '@codemirror/legacy-modes/mode/cmake'
import { diff } from '@codemirror/legacy-modes/mode/diff'

import { csharp, kotlin, dart } from '@codemirror/legacy-modes/mode/clike'
import { swift } from '@codemirror/legacy-modes/mode/swift'
import { ruby } from '@codemirror/legacy-modes/mode/ruby'
import { lua } from '@codemirror/legacy-modes/mode/lua'
import { r } from '@codemirror/legacy-modes/mode/r'
import { julia } from '@codemirror/legacy-modes/mode/julia'
import { sCSS, less } from '@codemirror/legacy-modes/mode/css'
import { parsePhp, phpPlainParser } from './codeLanguages/php'
import { graphql } from './codeLanguages/graphql'
import { makefile } from './codeLanguages/makefile'
import { spice } from './codeLanguages/spice'
import { markdownCodeParser, markdownCodeStyles } from './codeLanguages/markdown'
import { protobuf } from '@codemirror/legacy-modes/mode/protobuf'
import { HIGHLIGHT_MAX_LINES, type ResolvedCodeLanguage } from '../shared/codeLangs'

/** 超大围栏跳过着色的行数上限（降级纯文本；#85 性能文档记录） */
export { HIGHLIGHT_MAX_LINES }

/** token 区间缓存上限（键 = languageId + 源码；与 mermaid 装饰缓存同量级） */
export const HIGHLIGHT_CACHE_LIMIT = 64

/** 一段高亮 token：cls 为基础 tok-* 类与可选的 tok-function（可多词） */
export interface CodeTokenRange {
  from: number
  to: number
  cls: string
}

/** Token and full-row paint, both in code-body coordinates. */
export interface CodeHighlighting {
  tokens: readonly CodeTokenRange[]
  quoteLineStarts: readonly number[]
  diffLines?: readonly { from: number; kind: 'inserted' | 'deleted' }[]
}

// legacy-modes 6.5.4 Tcl tokenBase labels ordinary double-quoted text as
// comments. Adapt only that state: preserve its commands/variables/comments and
// resume the official tokenizer after a closing quote. Its state is a flat
// record (tokenize, beforeParams, inParams); copy it for StreamLanguage snapshots.
interface TclQuotedState {
  inner: { tokenize: unknown }
  baseTokenizer: unknown
  quoted: boolean
}
const tclWithQuotedStrings: StreamParser<TclQuotedState> = {
  name: 'tcl',
  languageData: tcl.languageData,
  startState(indentUnit) {
    const inner = tcl.startState!(indentUnit) as TclQuotedState['inner']
    return { inner, baseTokenizer: inner.tokenize, quoted: false }
  },
  copyState(state) {
    return { ...state, inner: { ...state.inner } }
  },
  token(stream, state) {
    if (!state.quoted && state.inner.tokenize === state.baseTokenizer && stream.peek() === '"') {
      stream.next()
      state.quoted = true
    } else if (!state.quoted) {
      return tcl.token(stream, state.inner)
    }
    let escaped = false
    while (!stream.eol()) {
      const ch = stream.next()
      if (ch === '"' && !escaped) {
        state.quoted = false
        break
      }
      escaped = ch === '\\' && !escaped
    }
    return 'string'
  },
}

// 语言 id → Parser。TS 方言 parser 覆盖 js/jsx/ts/tsx（超集；方言差异由
// 词表吸收，注册表别名统一路由）。html 内嵌 css/js 由嵌套解析器承担。
const PARSERS: Readonly<Record<string, Parser>> = {
  javascript: javascript({ typescript: true, jsx: true }).language.parser,
  typescript: javascript({ typescript: true, jsx: true }).language.parser,
  json: json().language.parser,
  jsonc: StreamLanguage.define(jsonc).parser,
  json5: StreamLanguage.define(json5).parser,
  html: html().language.parser,
  css: css().language.parser,
  python: python().language.parser,
  cpp: cpp().language.parser,
  c: cpp().language.parser,
  java: java().language.parser,
  go: go().language.parser,
  rust: rust().language.parser,
  sql: sql().language.parser,
  postgresql: sql({ dialect: PostgreSQL }).language.parser,
  mysql: sql({ dialect: MySQL }).language.parser,
  // SQLite supports [quoted identifiers]; lang-sql 6.10.0 omits this one
  // quote form. Keep its actual SQLite vocabulary and all other options.
  sqlite: sql({ dialect: SQLDialect.define({ ...SQLite.spec, identifierQuotes: '`"[' }) }).language.parser,
  markdown: markdownCodeParser,
  shell: StreamLanguage.define(shell).parser,
  powershell: StreamLanguage.define(powerShell).parser,
  yaml: StreamLanguage.define(yaml).parser,
  verilog: StreamLanguage.define(verilog).parser,
  tcl: StreamLanguage.define(tclWithQuotedStrings).parser,
  vhdl: StreamLanguage.define(vhdl).parser,
  toml: StreamLanguage.define(toml).parser,
  ini: StreamLanguage.define({
    ...properties,
    // Map this legacy mode's section/key/value styles onto the existing palette;
    // do not recolor Markdown's headings or other languages' definitions.
    token(stream, state) {
      const token = properties.token(stream, state)
      return token === 'header' ? 'meta' : token === 'def' ? 'propertyName' : token === 'quote' ? 'string' : token
    },
  }).parser,
  xml: StreamLanguage.define(xml).parser,
  dockerfile: StreamLanguage.define(dockerFile).parser,
  cmake: StreamLanguage.define(cmake).parser,
  diff: StreamLanguage.define(diff).parser,
  csharp: StreamLanguage.define(csharp).parser,
  kotlin: StreamLanguage.define(kotlin).parser,
  swift: StreamLanguage.define(swift).parser,
  dart: StreamLanguage.define(dart).parser,
  ruby: StreamLanguage.define(ruby).parser,
  lua: StreamLanguage.define(lua).parser,
  r: StreamLanguage.define(r).parser,
  julia: StreamLanguage.define(julia).parser,
  scss: StreamLanguage.define(sCSS).parser,
  less: StreamLanguage.define(less).parser,
  php: phpPlainParser,
  graphql: StreamLanguage.define(graphql).parser,
  makefile: StreamLanguage.define(makefile).parser,
  spice: StreamLanguage.define(spice).parser,
  protobuf: StreamLanguage.define(protobuf).parser,
}

// 仅对解析器已提供的函数调用标签追加类名；这是显式的共享函数色设计，
// 不推测模块、只读等语言服务语义，也不保证逐词等同 VS Code 的最终着色。
// 同时保留 classHighlighter 原类，旧 CSS 片段仍可命中。
const functionClassHighlighter = tagHighlighter([
  { tag: [tags.function(tags.variableName), tags.function(tags.propertyName)], class: 'tok-function' },
])

/** 语言 id 是否有着色引擎（text 与未知语言无） */
export function hasHighlightEngine(languageId: string | null): boolean {
  return languageId !== null && languageId !== 'text' && languageId in PARSERS
}

export const EMPTY_CODE_HIGHLIGHTING: CodeHighlighting = { tokens: [], quoteLineStarts: [] }

const stats = { parserCalls: 0, cacheHits: 0 }
/** 测试观测面：钉住缓存行为（键入路径不重解析未编辑块） */
export function getHighlightStats(): Readonly<typeof stats> {
  return { ...stats }
}

const rangeCache = new Map<string, CodeHighlighting>()

/**
 * 代码体 → tok-* token 区间与 Markdown 引用行首（code 内相对坐标）。
 * 纯文本/未识别/超大围栏返回空；结果按 (languageId, code) LRU 缓存。
 */
export function highlightCode(
  language: string | ResolvedCodeLanguage | null, code: string, openingIndent = 0, diffPrefixes?: readonly string[],
): CodeHighlighting {
  const languageId = typeof language === 'string' ? language : language?.id ?? null
  const inner = typeof language === 'string' ? undefined : language?.diffLanguage
  if (!hasHighlightEngine(languageId)) {
    return EMPTY_CODE_HIGHLIGHTING
  }
  let lineCount = 1
  for (let i = 0; i < code.length; i++) {
    if (code.charCodeAt(i) === 10) {
      lineCount += 1
      if (lineCount > HIGHLIGHT_MAX_LINES) {
        return EMPTY_CODE_HIGHLIGHTING
      }
    }
  }
  if (languageId === 'diff' && diffPrefixes?.length === lineCount) {
    const semantic = code.split('\n').map((line, i) => line.replace(/^[ \t]*/, diffPrefixes[i]!)).join('\n')
    return projectCodeHighlighting(code, semantic, highlightCode(language, semantic))
  }
  const indent = languageId === 'markdown' || languageId === 'diff' ? openingIndent : 0
  const key = `${languageId}&${inner ?? ''}\u0000${indent}\u0000${code}`
  const hit = rangeCache.get(key)
  if (hit) {
    // LRU：命中移到末尾
    rangeCache.delete(key)
    rangeCache.set(key, hit)
    stats.cacheHits += 1
    return hit
  }
  const source = indent > 0 ? unindentFenceBody(code, indent) : code
  const plan = languageId === 'diff' ? highlightDiff(source, inner) : parseCode(languageId!, source)
  const highlighting = projectCodeHighlighting(code, source, plan)
  rangeCache.set(key, highlighting)
  while (rangeCache.size > HIGHLIGHT_CACHE_LIMIT) {
    const oldest = rangeCache.keys().next().value
    if (oldest === undefined) break
    rangeCache.delete(oldest)
  }
  return highlighting
}

function parseCode(languageId: string, source: string): CodeHighlighting {
  stats.parserCalls += 1
  const tree = languageId === 'php' ? parsePhp(source) : PARSERS[languageId]!.parse(source)
  const ranges: CodeTokenRange[] = []
  highlightTree(tree, [classHighlighter, functionClassHighlighter], (from, to, cls) => {
    if (to > from) {
      ranges.push({ from, to, cls })
    }
  })
  return languageId === 'markdown'
    ? markdownCodeStyles(tree, source, ranges)
    : { tokens: ranges, quoteLineStarts: EMPTY_CODE_HIGHLIGHTING.quoteLineStarts }
}

function highlightDiff(source: string, inner?: string): CodeHighlighting {
  const diffLines = []
  const lines = source.split('\n')
  let from = 0
  for (const line of lines) {
    const kind = line[0] === '+' ? 'inserted' : line[0] === '-' ? 'deleted' : null
    if (kind) diffLines.push({ from, kind } as const)
    from += line.length + 1
  }
  if (!inner) return { ...parseCode('diff', source), diffLines }

  // 旧版只绘制删除行，新版绘制新增及上下文。分开解析，避免旧版未闭合
  // 的字符串、注释等改变新版词法；每一行都直接映回含标记的源码坐标。
  const tokens: CodeTokenRange[] = []
  function revision(language: string, old: boolean) {
    const body: string[] = []
    const map: { start: number; offset: number; paint: boolean }[] = []
    let raw = 0
    let start = 0
    for (const line of lines) {
      if (line[0] !== (old ? '+' : '-')) {
        const changed = line[0] === (old ? '-' : '+')
        const cut = changed ? 1 : 0
        map.push({ start, offset: raw + cut - start, paint: !old || changed })
        body.push(line.slice(cut))
        start += line.length - cut + 1
      }
      raw += line.length + 1
    }
    if (!map.length) return
    const code = body.join('\n')
    let row = 0
    for (const token of parseCode(language, code).tokens) {
      for (const seg of splitRangeAtLineBreaks(code, token.from, token.to)) {
        while (row + 1 < map.length && map[row + 1]!.start <= seg.from) row++
        const { offset, paint } = map[row]!
        if (paint) tokens.push({ from: seg.from + offset, to: seg.to + offset, cls: token.cls })
      }
    }
  }
  revision(inner, false)
  if (diffLines.some(line => line.kind === 'deleted')) revision(inner, true)
  tokens.sort((a, b) => a.from - b.from)
  return { tokens, quoteLineStarts: [], diffLines }
}

export function highlightCodeRanges(languageId: string | null, code: string): readonly CodeTokenRange[] {
  return highlightCode(languageId, code).tokens
}

/** Remove the opening indent just for parsing; the displayed source is not changed. */
function unindentFenceBody(raw: string, indent: number): string {
  return raw.split('\n').map((line) => {
    let col = 0
    let cut = 0
    while (col < indent) {
      if (line[cut] === ' ') col++
      else if (line[cut] === '\t') col += 4 - col % 4
      else break
      cut++
    }
    // A tab crossing the indentation boundary contributes its remaining columns.
    return ' '.repeat(Math.max(0, col - indent)) + line.slice(cut)
  }).join('\n')
}

/** Map a body that changed only in its line prefixes back to its source.
 * The shared suffix is the real code; leftover Tab columns are virtual. */
export function projectCodeHighlighting(raw: string, code: string, plan: CodeHighlighting): CodeHighlighting {
  if (raw === code) return plan
  const originalLines = raw.split('\n')
  const parsedLines = code.split('\n')
  const lineMap: Array<{ original: number; parsed: number; shift: number; floor: number }> = []
  let original = 0
  let parsed = 0
  for (let i = 0; i < parsedLines.length; i++) {
    const before = originalLines[i]!
    const after = parsedLines[i]!
    let suffix = 0
    while (suffix < before.length && suffix < after.length &&
      before[before.length - suffix - 1] === after[after.length - suffix - 1]) suffix++
    lineMap.push({ original, parsed, shift: before.length - after.length, floor: before.length - suffix })
    original += before.length + 1
    parsed += after.length + 1
  }
  const tokens: CodeTokenRange[] = []
  let row = 0
  for (const token of plan.tokens) {
    for (const seg of splitRangeAtLineBreaks(code, token.from, token.to)) {
      while (row + 1 < lineMap.length && lineMap[row + 1]!.parsed <= seg.from) row++
      const { original, parsed, shift, floor } = lineMap[row]!
      const from = original + Math.max(floor, seg.from - parsed + shift)
      const to = original + Math.max(floor, seg.to - parsed + shift)
      if (to > from) tokens.push({ from, to, cls: token.cls })
    }
  }
  row = 0
  const quoteLineStarts = plan.quoteLineStarts.map((offset) => {
    while (lineMap[row]!.parsed < offset) row++
    return lineMap[row]!.original
  })
  if (!plan.diffLines) return { tokens, quoteLineStarts }
  row = 0
  const diffLines = plan.diffLines.map(({ from, kind }) => {
    while (lineMap[row]!.parsed < from) row++
    return { from: lineMap[row]!.original, kind }
  })
  return { tokens, quoteLineStarts, diffLines }
}

/**
 * 跨行 token 按换行切段（mark 装饰不得跨行——多行字符串/块注释逐行发射；
 * 输入为 code 内相对坐标与待切段区间，输出同坐标系）。
 */
export function splitRangeAtLineBreaks(
  code: string,
  from: number,
  to: number,
): Array<{ from: number; to: number }> {
  const segments: Array<{ from: number; to: number }> = []
  let start = from
  for (let i = from; i < to; i++) {
    if (code.charCodeAt(i) === 10) {
      if (i > start) {
        segments.push({ from: start, to: i })
      }
      start = i + 1
    }
  }
  if (to > start) {
    segments.push({ from: start, to })
  }
  return segments
}
