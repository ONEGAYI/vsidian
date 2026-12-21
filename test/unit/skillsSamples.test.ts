// 官方 vsidian-markdown 技能「活样本」契约测试：
// 将技能文档中承诺的核心语法正例与避坑反例直接喂给 Vsidian 真实解析器，
// 防止未来底层解析语义调整而技能文档静默过时。
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { calloutTypeOf, parseCalloutDecl } from '../../src/shared/calloutSyntax'
import { resolveCodeLanguage } from '../../src/shared/codeLangs'
import { collectDocumentStyles, scopeDocStyleSelector } from '../../src/shared/docStyle'
import { parseFrontmatterTable } from '../../src/shared/frontmatterTable'
import { extractFenceSpansFromText, frontmatterRange } from '../../src/shared/markdownDoc'
import { highlightCode } from '../../src/webview/codeHighlight'
import { parseImageSizeSuffix, splitAliasAndSize } from '../../src/shared/imageSize'
import { splitLineSuffix } from '../../src/shared/vaultLink'
import { parseWikilinkInner } from '../../src/shared/wikilink'

const root = path.resolve(process.cwd())

describe('vsidian-markdown 技能活样本语法契约', () => {
  it('双链五形态、绝对路径、块引用及非法形态与真实解析器一致', () => {
    expect(parseWikilinkInner('../architecture/overview|架构总览')).toMatchObject({
      path: '../architecture/overview',
      alias: '架构总览',
      heading: null,
      blockId: null,
    })
    expect(parseWikilinkInner('D:/notes/target.md')).toMatchObject({ path: 'D:/notes/target.md' })
    expect(parseWikilinkInner('/home/user/notes/target.md')).toMatchObject({ path: '/home/user/notes/target.md' })
    expect(parseWikilinkInner('#本页标题')).toMatchObject({ path: '', heading: '本页标题' })
    expect(parseWikilinkInner('笔记#^my-block-id')).toMatchObject({ path: '笔记', blockId: 'my-block-id' })

    // 技能中明示的非法/降级形态
    expect(parseWikilinkInner('笔记|')).toBeNull()
    expect(parseWikilinkInner('a#b#c')).toBeNull()
    expect(parseWikilinkInner('笔记#标题^块')).toBeNull()
  })

  it('图片尺寸后缀（含 Vsidian 百分比超集与非法降级形态）与 imageSize 一致', () => {
    expect(parseImageSizeSuffix('300')).toEqual({ width: 300, height: null, unit: 'px' })
    expect(parseImageSizeSuffix('300x180')).toEqual({ width: 300, height: 180, unit: 'px' })
    expect(parseImageSizeSuffix('50%')).toEqual({ width: 50, height: null, unit: 'percent' })
    expect(parseImageSizeSuffix('12.5%')).toEqual({ width: 12.5, height: null, unit: 'percent' })
    expect(splitAliasAndSize(['图注', '50%'])).toEqual({
      alias: '图注',
      size: { width: 50, height: null, unit: 'percent' },
    })

    // 非法形态返回 null（不报错，原样降级为普通文本）
    for (const invalid of ['x200', '50%x30%', '0', '0%', '1001%']) {
      expect(parseImageSizeSuffix(invalid), invalid).toBeNull()
    }
    // 普通链接中的 |100 仍是别名，不解析为 size
    expect(parseWikilinkInner('图.png|100')).toMatchObject({ alias: '100', size: null })
    expect(parseWikilinkInner('图.png|50%', { embed: true })).toMatchObject({
      alias: null,
      size: { width: 50, height: null, unit: 'percent' },
    })
  })

  it('普通链接尾部 :行号 剥离规则与 vaultLink.splitLineSuffix 一致', () => {
    expect(splitLineSuffix('note.md:103')).toEqual({ text: 'note.md', line: 103, suffixText: ':103' })
    expect(splitLineSuffix('src/main.ts:42')).toEqual({ text: 'src/main.ts', line: 42, suffixText: ':42' })
    expect(splitLineSuffix('note.md:0')).toEqual({ text: 'note.md:0', line: null, suffixText: null })
    expect(splitLineSuffix('note.md:-5')).toEqual({ text: 'note.md:-5', line: null, suffixText: null })
  })

  it('Callout 折叠、别名、important 独立变量与自定义未知类型回落与 calloutSyntax 一致', () => {
    expect(parseCalloutDecl('[!tip]+ 关键结论')).toMatchObject({ type: 'tip', fold: '+', title: '关键结论' })
    expect(parseCalloutDecl('[!warning]- 折叠提示')).toMatchObject({ type: 'warning', fold: '-', title: '折叠提示' })
    expect(parseCalloutDecl('[!note]无空格紧贴')).toBeNull()

    expect(calloutTypeOf('important')).toMatchObject({
      id: 'tip',
      colorVariable: '--callout-important',
      knownType: true,
    })
    expect(calloutTypeOf('my-box')).toMatchObject({
      id: 'note',
      colorVariable: '--callout-default',
      knownType: false,
    })
  })

  it('YAML Frontmatter 识别窗口（UTF-16 代码单元）与两类降级边界与解析器一致', () => {
    // 技能主文档中的成品示范块能被完整解析为属性表模型
    const skillMd = readFileSync(path.join(root, 'skills/vsidian-markdown/SKILL.md'), 'utf8')
    const sampleMatch = skillMd.match(/```markdown\r?\n([\s\S]*?)\r?\n```/)
    expect(sampleMatch).not.toBeNull()
    const sampleDoc = sampleMatch![1]!.replace(/\r\n/g, '\n')
    const sampleFm = frontmatterRange(sampleDoc)
    expect(sampleFm).not.toBeNull()
    expect(parseFrontmatterTable(sampleDoc, sampleFm!)).not.toBeNull()

    // 多字节 UTF-8 对照：4000 个汉字超 8192 字节，但 UTF-16 代码单元数在 8192 窗口内，仍识别并成型
    const multiByteDoc = `---\ntitle: ${'汉'.repeat(4000)}\n---\n`
    expect(Buffer.byteLength(multiByteDoc, 'utf8')).toBeGreaterThan(8192)
    expect(multiByteDoc.length).toBeLessThan(8192)
    const multiByteFm = frontmatterRange(multiByteDoc)
    expect(multiByteFm).not.toBeNull()
    expect(parseFrontmatterTable(multiByteDoc, multiByteFm!)).not.toBeNull()

    // 越界闭合围栏对照：ASCII 超过 8192 个 UTF-16 代码单元时返回 null（不识别为 Frontmatter，按普通 Markdown 处理）
    const overLimitDoc = `---\ntitle: ${'a'.repeat(8192)}\n---\n`
    expect(frontmatterRange(overLimitDoc)).toBeNull()

    // 窗内合法围栏 + 复杂/不支持形态：frontmatterRange 命中，但 parseFrontmatterTable 返回 null（降级为高亮 YAML 源码）
    const zeroIndent = '---\ntags:\n- a\n---\n'
    const zeroIndentFm = frontmatterRange(zeroIndent)
    expect(zeroIndentFm).not.toBeNull()
    expect(parseFrontmatterTable(zeroIndent, zeroIndentFm!)).toBeNull()
    const nested = '---\nmeta:\n  nested: 1\n---\n'
    const nestedFm = frontmatterRange(nested)
    expect(nestedFm).not.toBeNull()
    expect(parseFrontmatterTable(nested, nestedFm!)).toBeNull()
  })

  it('文档内 <style> 收集跳过围栏代码并经 b2 改写使选择器隔离', () => {
    const doc = [
      '```html',
      '<style>.ignored { color: red; }</style>',
      '```',
      '',
      '<style>.card-box { color: blue; }</style>',
    ].join('\n')
    const collected = collectDocumentStyles(doc)
    expect(collected).toHaveLength(1)
    expect(collected[0]!.css).toContain('.card-box')

    const scoped = scopeDocStyleSelector('.card-box', 'doc')
    expect(scoped.startsWith(':where([data-vsidian-doc-scope="doc"]) :is(.card-box)')).toBe(true)
    expect(scoped).toContain('[data-vsidian-native-embed]')
    // :root 改写后被置于块级属性祖先之后，自然无法命中文档根
    expect(scopeDocStyleSelector(':root', 'doc').startsWith(':where([data-vsidian-doc-scope="doc"]) :is(:root)')).toBe(true)
  })

  it('技能中的组合 Diff 示例能识别增删行并保留两侧的 C++ 数字高亮', () => {
    const refs = path.join(root, 'skills/vsidian-markdown/references')
    const blocks = readFileSync(path.join(refs, 'blocks-and-html.md'), 'utf8').replace(/\r\n/g, '\n')
    const sample = extractFenceSpansFromText(blocks).find(f => resolveCodeLanguage(f.info)?.diffLanguage === 'cpp')
    expect(sample).toBeDefined()
    const { code, info } = sample!
    const plan = highlightCode(resolveCodeLanguage(info), code)
    expect(plan.diffLines?.map(row => row.kind)).toEqual(['deleted', 'inserted'])
    for (const row of plan.diffLines!) {
      const end = code.indexOf('\n', row.from)
      expect(plan.tokens.some(t => t.cls.includes('tok-number') && t.from > row.from &&
        t.to <= (end < 0 ? code.length : end))).toBe(true)
    }
    const facts = readFileSync(path.join(refs, 'facts.generated.md'), 'utf8')
    const pairs = [...facts.matchAll(/`([^`\n]+?\s*&\s*[^`\n]+?)`/g)].map(m => m[1]!)
      .filter(value => resolveCodeLanguage(value)?.diffLanguage === 'cpp')
    expect(pairs.some(value => value.startsWith('diff'))).toBe(true)
    expect(pairs.some(value => value.endsWith('diff'))).toBe(true)
  })

  it('扩展词法语言标识（spice / makefile / graphql / php / sv）均命中内置高亮表', () => {
    for (const [info, expectedId] of [
      ['spice', 'spice'],
      ['ngspice', 'spice'],
      ['makefile', 'makefile'],
      ['gql', 'graphql'],
      ['php', 'php'],
      ['sv', 'verilog'],
    ] as const) {
      expect(resolveCodeLanguage(info)?.id, info).toBe(expectedId)
    }
  })
})
