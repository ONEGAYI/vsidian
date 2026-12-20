import { describe, expect, it } from 'vitest'
import { splitReadingBlocks } from '../../src/webview/readingBlocks'
import { markdownTreeParser } from '../../src/shared/markdownDoc'

describe('脚注：以全文首次引用定序，源锚点仍指原文', () => {
  it('重复引用只增加按钮和回链，块 HTML 不按引用数复制长定义', () => {
    const refs = '段[^x]\n\n'.repeat(128)
    const body = 'a'.repeat(16 * 1024)
    const htmlSize = (value: string) => splitReadingBlocks(refs + '[^x]: ' + value)
      .reduce((size, block) => size + block.html.length, 0)
    // 定义增长时，只有文末列表的正文同步增长。
    expect(htmlSize(body) - htmlSize('a')).toBe(body.length - 1)
  })

  it('表格内转义管道与格外原始标签使用同一条注释', () => {
    const text = '| A | B |\n|---|---|\n| 格[^a\\|b] | X |\n\n外[^a|b]\n\n[^a|b]: 内容'
    const blocks = splitReadingBlocks(text)
    expect(blocks[0]!.html).toContain('vsidian-footnote-ref')
    expect(blocks.at(-1)!.html.match(/class="vsidian-footnote-back"/g)).toHaveLength(2)
  })

  it.each([true, false])('脚注尾部按回链数分片，编号和源坐标不漂移（复用定义 %s）', same => {
    const text = Array.from({ length: 173 }, (_, i) => same ? '段[^x]' : '段^[注' + i + ']').join('\n\n') +
      (same ? '\n\n[^x]: 一条' : '')
    const pages = splitReadingBlocks(text).filter(block => block.kind === 'footnotes')
    expect(pages.length).toBeGreaterThan(1)
    expect(pages.every(b => b.start === text.length && b.end === text.length)).toBe(true)
    const sizes = pages.map(b => b.html.match(/class="vsidian-footnote-back"/g)!.length)
    expect(Math.max(...sizes)).toBeLessThanOrEqual(32)
    expect(sizes.reduce((a, b) => a + b)).toBe(173)
    const ids = pages.flatMap(b => [...b.html.matchAll(/data-vsidian-footnote-item="(\d+)"/g)].map(m => Number(m[1])))
    expect(ids).toEqual(Array.from({ length: same ? 1 : 173 }, (_, i) => i + 1))
  })

  it('Live 的无空格中文脚注正文仍解析行内格式，不被当成链接地址', () => {
    const tree = markdownTreeParser.parse('[^图]: 见**北门**。\n[^b]: [地图](map.md)\n\n[ref]: map.md').toString()
    expect(tree).toContain('StrongEmphasis')
    expect(tree).toContain('Link(')
    expect(tree.match(/LinkReference/g)).toHaveLength(1)
  })

  it('空行后的新缩进代码块不进入注释，行内引用不会破坏后续表格格界', () => {
    const doc = '正文[^n]\n\n[^n]: 一条注释\n\n    code\n\n| 注释^[一条较长的行内脚注] | 另一栏 |\n|---|---|'
    const blocks = splitReadingBlocks(doc)
    expect(blocks.at(-1)?.html).not.toContain('code')
    const table = blocks.find(b => b.kind === 'table')!.html
    const start = doc.indexOf('| 另一栏') + 1
    expect(table).toContain(`data-vsidian-table-cell-source="${start}:${start + 5}"`)
    expect(blocks.some(b => b.html.includes('<code>code'))).toBe(true)
  })

  it('前置定义、多行、行内链接、重复引用与独立回跳', () => {
    const text = [
      '[^9]: 末条', '', '正文[^注]，再见[^注]。^[查[链接](note.md)与 `]`] 尾[^9]',
      '', '[^注]: **第一条**', '  第二行', '\t第三行', '下一段', '',
    ].join('\n')
    const blocks = splitReadingBlocks(text)
    const html = blocks.map(b => b.html).join('')
    expect([...html.matchAll(/class="vsidian-footnote-ref"[^>]*>(\d+)/g)].map(m => m[1]))
      .toEqual(['1', '1', '2', '3'])
    const end = blocks.at(-1)!
    expect(end.start).toBe(text.length)
    expect(end.html).toMatch(/<strong>第一条<\/strong>[\s\S]*第二行[\s\S]*第三行[\s\S]*href="note.md"[\s\S]*<code>\]<\/code>[\s\S]*末条/)
    expect(end.html.match(/class="vsidian-footnote-back"/g)).toHaveLength(4)
    expect(end.html).not.toContain('下一段')
    expect(blocks.find(b => b.html.includes('下一段'))?.start).toBe(text.indexOf('下一段'))
    expect(html).not.toContain('[^注]')
  })

  it('保留未闭合的脚注或未定义的引用，不生成空文末列表', () => {
    const blocks = splitReadingBlocks('原文[^foo] 与 ^[未完\n\n[有用的链接][ref]\n\n[ref]: note.md')
    expect(blocks.map(b => b.html).join('')).toContain('原文[^foo] 与 ^[未完')
    expect(blocks.at(-1)?.html).toContain('href="note.md"')
  })

  it('不把转义、元数据、链接、代码、注释、公式和残缺标记编入序号', () => {
    const doc = [
      '---', 'meta: ^[no]', '---', '', '\\[^n] `[^n]` \\^[no] <!-- [^n] --> $x^[2]$',
      '', '[^n](https://example.com) [[^n]]', '', '```', '[^n] ^[no]', '```',
      '', '[^未知] ^[未闭合', '', '正文[^n]', '', '[^n]: 正确',
    ].join('\n')
    const html = splitReadingBlocks(doc).map(b => b.html).join('')
    expect(html.match(/class="vsidian-footnote-ref"/g)).toHaveLength(1)
    expect(html).toContain('[^未知] ^[未闭合')
    expect(html).toContain('href="https://example.com"')
    expect(html).toContain('正确')
  })

  it('跨表格、Callout 统一编号，连续行内注与相同内容独立，悬停文本安全转义', () => {
    const text = '| 甲[^n] | 乙 |\n|---|---|\n| ^[相同] | X |\n\n> [!note]\n> ^[相同] [^n]\n\n[^n]: "><script>bad()</script>'
    const html = splitReadingBlocks(text).map(b => b.html).join('')
    expect([...html.matchAll(/class="vsidian-footnote-ref"[^>]*>(\d+)/g)].map(m => m[1]))
      .toEqual(['1', '2', '3', '1'])
    expect(html).not.toContain('<script>')
    expect(html).toContain('data-tooltip=')
  })
})
