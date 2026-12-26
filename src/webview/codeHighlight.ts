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
import { StreamLanguage, type StreamParser, type StringStream } from '@codemirror/language'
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

// legacy-modes 6.5.4 的 Shell 只按内置词表识别命令，且 builtin 和 def
// 都落在默认前景色。只在顶层判断命令位置，引号和展开交给原词法栈。
// 词法栈和待处理的 heredoc 都是顶层数组，StreamLanguage 快照会复制它们。
type ShellPosition = 'command' | 'operand' | 'prefix' | 'argument'
interface ShellState {
  tokens: unknown[]
  // operand 等待重定向目标或选项值，prefix 正在读这个词或前置赋值。
  position: ShellPosition
  valueOptions?: RegExp
  parentheses?: { array: boolean; resume: ShellPosition; outer: ShellState['parentheses'] }
  heredocs: { delimiter: string; stripTabs: boolean }[]
  expectsIn?: 'loop' | 'case-word' | 'case'
  caseDepth: number
  patternDepth?: number // 仅在 case 模式头中计数嵌套的扩展 glob
  arithmeticDepth: number
  continued: boolean
}

// 只对命令前缀解析带值选项，普通程序的参数不会开启新的命令位置。
const shellValueOptions = new Map([
  ['sudo', /^(?:-[ugChpRTDrtU]|--(?:user|group|close-from|host|prompt|chroot|command-timeout|chdir|role|type|other-user))$/],
  ['env', /^(?:-[uCS]|--(?:unset|chdir|split-string))$/],
  ['exec', /^-a$/],
])

function shellCommand(stream: StringStream, state: ShellState, tag: string | null): string | null {
  // 先读完整路径，避免把 if.sh 等文件名的一部分识别为关键字。
  const bare = /^[\w./~]/.test(stream.current())
  const extended = bare && stream.eatWhile(/[\w./~+-]/)
  const word = stream.current()
  state.expectsIn = word === 'case' ? 'case-word' : /^(?:for|select)$/.test(word) ? 'loop' : undefined
  if (/^(?:if|elif|then|else|while|until|do|function|!|\{)$/.test(word)) return 'keyword'
  state.position = 'argument'
  if (/^(?:case|select|local|declare|readonly|return|break|continue|\})$/.test(word)) return 'keyword'
  if (!bare || (!extended && tag && tag !== 'builtin')) return shellStyle(tag)
  state.valueOptions = shellValueOptions.get(word)
  if (state.valueOptions || word === 'command' || word === 'time') state.position = 'command'
  return 'variableName.function'
}

function shellStyle(tag: string | null): string | null {
  if (tag === 'builtin') return null
  if (tag === 'def') return 'variableName variableName.special'
  if (tag === 'quote') return 'string.special'
  return tag
}

function shellArithmetic(stream: StringStream, state: ShellState): string | null {
  // 算术中的分号、位移和括号不分隔命令，也不启动 heredoc。
  if (stream.match(/^[a-zA-Z_]\w*/)) return 'variableName.special'
  if (stream.match(/^\d+/)) return 'number'
  if (stream.eat('(')) state.arithmeticDepth++
  else if (stream.eat(')')) state.arithmeticDepth--
  else if (!stream.eat(/[^$"'\\`]/)) return shellStyle(shell.token(stream, state))
  return 'operator'
}

// heredoc 的结束词可拼接裸词、引号片段和转义字符。只去引号，不展开变量。
function shellHeredoc(stream: StringStream, state: ShellState): string {
  const stripTabs = !!stream.eat('-')
  stream.eatWhile(/[ \t]/)
  const start = stream.pos
  let quote = ''
  let delimiter = ''
  while (!stream.eol()) {
    if (!quote && /[\s<>();&|]/.test(stream.peek()!)) break
    const ch = stream.next()!
    if (ch === quote) quote = ''
    else if (!quote && (ch === '"' || ch === "'")) quote = ch
    else if (ch === '\\' && quote !== "'") {
      if (stream.eol()) return 'operator'
      if (quote && !/["$`\\]/.test(stream.peek()!)) delimiter += ch
      delimiter += stream.next()!
    } else delimiter += ch
  }
  if (quote || stream.pos === start) return 'operator'
  state.heredocs.push({ delimiter, stripTabs })
  return 'string.special'
}

// case 的模式头里 | 是候选分隔符，) 只结束模式，不能弹出外层进程替换。
function shellCasePattern(stream: StringStream, state: ShellState, depth: number): string | null {
  state.position = 'argument'
  if (stream.match(/^[?*+@!]\(/)) {
    state.patternDepth = depth + 1
    return 'operator'
  }
  if (stream.eat(')')) {
    if (depth === 0) {
      state.patternDepth = undefined
      state.position = 'command'
    } else state.patternDepth = depth - 1
    return 'operator'
  }
  if (stream.eat(/[|(]/)) return 'operator'
  const tag = shell.token(stream, state)
  return tag === 'keyword' ? null : shellStyle(tag)
}

const shellWithCommands: StreamParser<ShellState> = {
  name: 'shell',
  languageData: shell.languageData,
  startState(indentUnit) {
    const inner = shell.startState!(indentUnit) as Pick<ShellState, 'tokens'>
    return { ...inner, position: 'command', heredocs: [], caseDepth: 0, arithmeticDepth: 0, continued: false }
  },
  blankLine(state) {
    if (!state.continued && !state.tokens.length && state.heredocs[0]?.delimiter === '') state.heredocs.shift()
    state.continued = false
  },
  token(stream, state) {
    if (state.tokens.length) return shellStyle(shell.token(stream, state))
    if (stream.sol() && state.heredocs.length && !state.continued) {
      const { delimiter, stripTabs } = state.heredocs[0]!
      if ((stripTabs ? stream.string.replace(/^\t+/, '') : stream.string) === delimiter) state.heredocs.shift()
      stream.skipToEnd()
      return 'string.special'
    }
    if (stream.sol() && !state.continued && !state.arithmeticDepth) {
      state.position = state.parentheses?.array ? 'argument' : 'command'
      state.valueOptions = undefined
    }
    state.continued = false
    if (stream.eatSpace()) {
      if (state.position === 'prefix') state.position = 'command'
      return null
    }
    if (stream.match(/^\\$/)) {
      state.continued = true
      return null
    }
    if (state.arithmeticDepth) return shellArithmetic(stream, state)
    if (state.expectsIn === 'case-word') state.expectsIn = 'case'
    else if (state.expectsIn && (stream.sol() || /\s/.test(stream.string[stream.start - 1]!))
      && stream.match(/^in(?=$|[\s();&|<>])/)) {
      if (state.expectsIn === 'case') {
        state.caseDepth++
        state.patternDepth = 0
      }
      state.position = state.expectsIn === 'case' ? 'command' : 'argument'
      state.expectsIn = undefined
      return 'keyword'
    }
    if (state.caseDepth && state.position === 'command'
      && stream.match(/^esac(?=$|[\s();&|<>])/)) {
      state.caseDepth--
      state.patternDepth = undefined
      state.position = 'argument'
      return 'keyword'
    }
    if (state.patternDepth !== undefined) return shellCasePattern(stream, state, state.patternDepth)
    if (state.caseDepth && stream.match(/^(?:;;&?|;&)/)) {
      state.patternDepth = 0
      state.position = 'command'
      state.valueOptions = undefined
      return 'operator'
    }
    if (stream.match('((')) {
      state.arithmeticDepth = 2
      state.position = 'argument'
      return 'operator'
    }
    if (stream.match(/^[<>]?\(/)) {
      // 数组元素是数据，进程替换则在一个外层词里开启独立命令。
      const group = stream.current() === '('
      const array = group && stream.string[stream.start - 1] === '='
      const word = state.position === 'prefix' || state.position === 'operand' ? 'prefix' : 'argument'
      state.parentheses = { array, resume: group && !array ? 'command' : word, outer: state.parentheses }
      state.position = array ? 'argument' : 'command'
      state.valueOptions = undefined
      return 'operator'
    }
    if (stream.match(/^(?:&&|\|[|&]|;;|[;|&)])/)) {
      const closing = stream.current() === ')'
      state.position = closing ? state.parentheses?.resume ?? 'command' : 'command'
      if (closing) state.parentheses = state.parentheses?.outer
      state.valueOptions = undefined
      return 'operator'
    }
    // 原模式会把声明行剩余的管道也吞进 heredoc。正文要从下一行开始。
    if (stream.match(/^<<(?!<)/)) return shellHeredoc(stream, state)
    if (stream.match(/^(?:&>>?|\d*(?:>>?|<(?!<))&?)/)) {
      if (state.position !== 'argument') state.position = 'operand'
      return 'operator'
    }
    if (state.position === 'operand') state.position = 'prefix'
    if (state.position === 'command' && stream.match(/^\$(?=\s)/)) return 'meta'
    if (stream.peek() === '#' && !stream.sol() && !/[\s;|&()<>]/.test(stream.string[stream.pos - 1]!)) {
      stream.next()
      return null
    }
    if (stream.match(/^[A-Za-z_]\w*(?=\+?=)/)) {
      if (state.position === 'command') state.position = 'prefix'
      return 'variableName.definition variableName.special'
    }
    if (stream.match(/^--?[\w-]+/)) {
      if (state.position === 'command' && state.valueOptions?.test(stream.current())) {
        state.position = stream.peek() === '=' ? 'prefix' : 'operand'
      }
      return 'macroName'
    }

    const tag = shell.token(stream, state)
    if (state.position === 'command') return shellCommand(stream, state, tag)
    return tag === 'keyword' ? null : shellStyle(tag)
  },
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
  shell: StreamLanguage.define(shellWithCommands).parser,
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
