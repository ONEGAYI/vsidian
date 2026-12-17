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
import { frontmatterRange } from '../../src/shared/markdownDoc'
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

  it('YAML Frontmatter 成型与降级边界与 frontmatterTable 一致', () => {
    // 技能主文档中的成品示范块能被完整解析为属性表模型
    const skillMd = readFileSync(path.join(root, 'skills/vsidian-markdown/SKILL.md'), 'utf8')
    const sampleMatch = skillMd.match(/```markdown\r?\n([\s\S]*?)\r?\n```/)
    expect(sampleMatch).not.toBeNull()
    const sampleDoc = sampleMatch![1]!.replace(/\r\n/g, '\n')
    const sampleFm = frontmatterRange(sampleDoc)
    expect(sampleFm).not.toBeNull()
    expect(parseFrontmatterTable(sampleDoc, sampleFm!)).not.toBeNull()

    // 零缩进块序列与嵌套对象按文档所述自动降级（返回 null）
    const zeroIndent = '---\ntags:\n- a\n---\n'
    expect(parseFrontmatterTable(zeroIndent, frontmatterRange(zeroIndent)!)).toBeNull()
    const nested = '---\nmeta:\n  nested: 1\n---\n'
    expect(parseFrontmatterTable(nested, frontmatterRange(nested)!)).toBeNull()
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
