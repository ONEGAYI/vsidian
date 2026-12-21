// 代码块语法高亮引擎契约测试（工单 #83）：语言路由（Lezer + legacy-modes
// StreamLanguage）、classHighlighter 的 tok-* 词表及函数标签补充、(languageId, code) LRU
// 缓存（键入路径只重解析被编辑块）、超大围栏降级、跨行 token 切段。
import { describe, expect, it } from 'vitest'
import {
  HIGHLIGHT_MAX_LINES,
  getHighlightStats,
  hasHighlightEngine,
  highlightCode,
  highlightCodeRanges,
  splitRangeAtLineBreaks,
} from '../../src/webview/codeHighlight'
import { CODE_LANGUAGES } from '../../src/shared/codeLangs'
import { resolveCodeLanguage } from '../../src/shared/codeLangs'
import { READY_CODE_LANGUAGE_FIXTURES } from '../fixtures/readyCodeLanguages'
import { SPECIAL_CODE_LANGUAGE_FIXTURES } from '../fixtures/specialCodeLanguages'

const JS_SAMPLE = 'const x: number = 42; // hi\nfunction f() { return "s" }'

describe('语言路由（#83）', () => {
  it('Diff 可写在任意一侧，识别别名和空白，不吞掉后续属性', () => {
    for (const info of ['diff&cpp', 'cpp&diff', ' DIFF &c++', 'CC\t&  patch title=x', 'patch& cpp']) {
      expect(resolveCodeLanguage(info)).toEqual({ id: 'diff', diffLanguage: 'cpp', displayName: 'Diff & C++' })
    }
    for (const info of ['unknown & diff', 'diff&unknown', 'diff&diff']) {
      expect(resolveCodeLanguage(info)).toEqual(resolveCodeLanguage('diff'))
    }
    expect(resolveCodeLanguage('js title=a&diff')).toEqual(resolveCodeLanguage('js'))
    expect(resolveCodeLanguage('cpp&js')).toBeNull()
  })

  it('Diff 增删行分别按新旧版本解析，标记不入词法，公共行用新版本', () => {
    const code = '-/* old\n+int x = 42;\n int y = 43;\n-end */\n+// done'
    const plan = highlightCode(resolveCodeLanguage('cpp & diff'), code)
    const texts = (cls: string) => plan.tokens.filter(t => t.cls.includes(cls)).map(t => code.slice(t.from, t.to))
    expect(texts('tok-number')).toEqual(['42', '43'])
    expect(texts('tok-comment')).toEqual(['/* old', 'end */', '// done'])
    expect(plan.tokens.some(t => t.cls.includes('tok-inserted') || t.cls.includes('tok-deleted'))).toBe(false)
    expect(highlightCode(resolveCodeLanguage('diff&cpp'), code)).toBe(plan)
    expect(highlightCode('diff', code)).not.toBe(plan)
  })

  it('注册表全部语言有着色引擎；text 与未知语言无', () => {
    for (const entry of CODE_LANGUAGES) {
      expect(hasHighlightEngine(entry.id), `${entry.id} 应有引擎`).toBe(true)
    }
    expect(hasHighlightEngine('text')).toBe(false)
    expect(hasHighlightEngine(null)).toBe(false)
    expect(hasHighlightEngine('zzz')).toBe(false)
  })

  it('legacy-modes 四语言（shell/powershell/yaml/verilog）真实产出 token', () => {
    expect(highlightCodeRanges('shell', 'echo hi # c').length).toBeGreaterThan(0)
    expect(highlightCodeRanges('powershell', 'Get-Item x # c').length).toBeGreaterThan(0)
    expect(highlightCodeRanges('yaml', 'k: v # c').length).toBeGreaterThan(0)
    const verilog = highlightCodeRanges('verilog', 'module foo; // c\nendmodule')
    expect(verilog.some((r) => r.cls.includes('tok-keyword'))).toBe(true)
  })
})

describe('token 产出与词表（#83）', () => {
  it('JS/TS 样本产出 keyword/string/comment/number 等稳定类', () => {
    const ranges = highlightCodeRanges('javascript', JS_SAMPLE)
    const classes = ranges.map((r) => r.cls)
    expect(classes.some((c) => c.includes('tok-keyword'))).toBe(true)
    expect(classes.some((c) => c.includes('tok-string'))).toBe(true)
    expect(classes.some((c) => c.includes('tok-comment'))).toBe(true)
    expect(classes.some((c) => c.includes('tok-number'))).toBe(true)
    for (const r of ranges) {
      expect(r.from).toBeLessThan(r.to)
      expect(r.to).toBeLessThanOrEqual(JS_SAMPLE.length)
    }
  })

  it('别名路由同引擎：ts 产出与 javascript 等价（TS 方言 parser 超集）', () => {
    const a = highlightCodeRanges('javascript', 'let x = 1')
    const b = highlightCodeRanges('typescript', 'let x = 1')
    expect(a).toEqual(b)
  })

  it('Python 函数与方法调用叠加函数类，普通属性保留原词类', () => {
    const code = 'sys.path.insert(0, "src/llm")\nload_encoded_csv("data", 12)'
    const ranges = highlightCodeRanges('python', code)
    const cls = (word: string): string | undefined => ranges.find(
      (r) => code.slice(r.from, r.to) === word,
    )?.cls
    expect(cls('path')).toBe('tok-propertyName')
    expect(cls('insert')).toBe('tok-propertyName tok-function')
    expect(cls('load_encoded_csv')).toBe('tok-variableName tok-function')
  })

  it('同一函数类也覆盖 JavaScript 的方法调用，不改普通变量类', () => {
    const code = 'const result = api.run(1)'
    const ranges = highlightCodeRanges('javascript', code)
    const cls = (word: string): string | undefined => ranges.find(
      (r) => code.slice(r.from, r.to) === word,
    )?.cls
    expect(cls('api')).toBe('tok-variableName')
    expect(cls('run')).toBe('tok-propertyName tok-function')
  })
})

describe('Markdown 围栏浅渲染', () => {
  it('只给配对的内容叠加样式，保留嵌套标记、转义和代码字面量', () => {
    const code = '***两种强调*** ==**叠加底色**== ~~删除文字~~ \\*字面星号* `**代码原文**`'
    const ranges = highlightCodeRanges('markdown', code)
    const stylesAt = (offset: number) => (ranges.find(({ from, to }) => from <= offset && offset < to)?.cls ?? '')
      .split(' ').filter((cls) => cls.startsWith('tok-md-')).sort()
    const expected: Array<[string, string[]]> = [
      ['两种强调', ['tok-md-emphasis', 'tok-md-strong']],
      ['叠加底色', ['tok-md-highlight', 'tok-md-strong']],
      ['删除文字', ['tok-md-strike']],
      ['字面星号', []],
      ['**代码原文**', ['tok-md-inline-code']],
    ]
    for (const [word, styles] of expected) {
      const at = code.indexOf(word)
      expect(stylesAt(at), word).toEqual(styles)
      expect(stylesAt(at + word.length - 1), word).toEqual(styles)
    }
    for (const marker of ['***', '==**', '**==', '~~', '`']) {
      const start = code.indexOf(marker)
      for (let i = start; i < start + marker.length; i++) expect(stylesAt(i), marker).toEqual([])
    }
    expect(ranges.some(({ from, to, cls }) => code.slice(from, to) === '两种强调' &&
      cls.includes('tok-strong') && cls.includes('tok-emphasis'))).toBe(true)
  })

  it('区分标题、独立分隔线、列表标记和真实链接标签', () => {
    const code = [
      '# 一级标题 #', '', '二级标题', '---', '', '###### 六级标题', '', '***', '',
      '- 无序条目', '', '3) 有序条目', '', '- [x] 完成', '- [ ] 待办', '- [X]', '',
      '[内联标签](dest "标题") [引用文本][ id ] <https://example.test> [未定义]',
      '', '[ID]: /path', '', '![**作品描述**](pic.png)', '',
      '~~~md', '# 字面标题', '> **字面引用**', '~~~',
    ].join('\n')
    const ranges = highlightCodeRanges('markdown', code)
    const stylesAt = (offset: number) => (ranges.find(({ from, to }) => from <= offset && offset < to)?.cls ?? '')
      .split(' ').filter((cls) => cls.startsWith('tok-md-'))
    for (const [word, style] of [
      ['一级标题', 'heading-1'], ['二级标题', 'heading-2'], ['六级标题', 'heading-6'],
      ['***', 'rule'], ['- 无序条目', 'list'], ['3)', 'list'], ['[x]', 'list'], ['[ ]', 'list'], ['[X]', 'list'],
      ['内联标签', 'link'], ['引用文本', 'link'], ['https://example.test', 'link'],
    ] as const) {
      expect(stylesAt(code.indexOf(word)), word).toEqual([`tok-md-${style}`])
    }
    for (const raw of ['# ', '---', '无序条目', 'dest', ' id ', '未定义', '作品描述', '字面标题', '字面引用']) {
      expect(stylesAt(code.indexOf(raw)), raw).toEqual([])
    }
    expect(highlightCodeRanges('text', code)).toEqual([])
  })
})

describe('缓存与降级（#83）', () => {
  it('同 (语言, 源码) 命中缓存不重解析；新源码触发解析', () => {
    const before = getHighlightStats()
    highlightCodeRanges('javascript', 'let cacheProbe = 1')
    highlightCodeRanges('javascript', 'let cacheProbe = 1')
    highlightCodeRanges('javascript', 'let cacheProbe = 2')
    const after = getHighlightStats()
    expect(after.parserCalls - before.parserCalls).toBe(2)
    expect(after.cacheHits - before.cacheHits).toBe(1)
  })

  it('超大围栏（> 4096 行）跳过着色降级纯文本', () => {
    const big = Array.from({ length: HIGHLIGHT_MAX_LINES + 1 }, (_, i) => `line ${i}`).join('\n')
    expect(highlightCodeRanges('javascript', big)).toHaveLength(0)
    const atLimit = Array.from({ length: HIGHLIGHT_MAX_LINES }, (_, i) => `line ${i}`).join('\n')
    expect(highlightCodeRanges('javascript', atLimit).length).toBeGreaterThan(0)
  })
})

describe('跨行 token 切段（#83）', () => {
  it('多行区间按换行切段；空段（连续换行处）不产出', () => {
    expect(splitRangeAtLineBreaks('ab\ncd\nef', 1, 7)).toEqual([
      { from: 1, to: 2 },
      { from: 3, to: 5 },
      { from: 6, to: 7 },
    ])
    expect(splitRangeAtLineBreaks('a\n\nb', 0, 4)).toEqual([
      { from: 0, to: 1 },
      { from: 3, to: 4 },
    ])
    expect(splitRangeAtLineBreaks('abc', 1, 2)).toEqual([{ from: 1, to: 2 }])
  })

  it('多行块注释是单区间，切段后逐行发射（mark 装饰不跨行）', () => {
    const code = '/* one\ntwo */ let x = 1'
    const ranges = highlightCodeRanges('javascript', code)
    const comments = ranges.filter((r) => r.cls.includes('tok-comment'))
    expect(comments.length).toBeGreaterThanOrEqual(1)
    const spanning = comments.find((r) => r.to - r.from > 1 && code.slice(r.from, r.to).includes('\n'))
    expect(spanning).toBeDefined()
    expect(splitRangeAtLineBreaks(code, spanning!.from, spanning!.to)).toEqual([
      { from: 0, to: 6 },
      { from: 7, to: 13 },
    ])
  })
})

describe('ready-language real syntax (#389)', () => {
  it.each([...READY_CODE_LANGUAGE_FIXTURES, ...SPECIAL_CODE_LANGUAGE_FIXTURES])('$id routes aliases and emits exact lexical classes', (fixture) => {
    for (const alias of fixture.aliases) {
      expect(resolveCodeLanguage(`  ${alias.toUpperCase()} title=sample  `)).toEqual({ id: fixture.id, displayName: fixture.label })
    }
    const ranges = highlightCodeRanges(fixture.id, fixture.code)
    for (const [word, cls] of fixture.tokens) {
      expect(ranges.some((r) => fixture.code.slice(r.from, r.to) === word && r.cls.split(' ').includes(cls)), `${fixture.id}: ${word} → ${cls}`).toBe(true)
    }
  })
})

describe('Tcl quoted strings (#389)', () => {
  it('keeps quoted text, escaped quotes and multiline strings out of comments', () => {
    const code = 'puts "hello # quoted"\nputs "a \\"quote\\""\nputs "multi\nline"\n# real comment\nputs $period'
    const ranges = highlightCodeRanges('tcl', code)
    const clsAt = (word: string) => {
      const from = code.indexOf(word)
      return ranges.find((r) => r.from <= from && r.to >= from + word.length)?.cls
    }
    expect(clsAt('hello # quoted')).toBe('tok-string')
    expect(clsAt('quote')).toBe('tok-string')
    expect(clsAt('multi')).toBe('tok-string')
    expect(clsAt('line')).toBe('tok-string')
    expect(clsAt('# real comment')).toBe('tok-comment')
    expect(clsAt('$period')).toBe('tok-variableName')
  })
})
