// Markdown 文档工具契约（工单 #8）：
// - frontmatterRange：两视图共用的 frontmatter 边界判定（live 装饰与阅读
//   切块都必须把 `---` 头块排除在 Markdown 语法解析之外——否则 `# 伪标题`
//   会被两视图各自误解析且语义不一致）
// - docInput：CM6 Text → @lezer Input（lineChunks 形态，解析不复制全文字符串）
// - visitRange / chainAt：语法树区间查询（二分下降，供装饰增量构建使用）
// - markdownTreeParser：来自 @codemirror/lang-markdown 的 markdownLanguage
//   解析器（含 GFM：任务列表 TaskMarker、删除线等），live 装饰的语义来源
import { describe, it, expect } from 'vitest'
import { Text } from '@codemirror/state'
import { TreeFragment } from '@lezer/common'
import {
  chainAt,
  docInput,
  frontmatterRange,
  headingLevelOf,
  lineHasTableRow,
  markdownTreeParser,
  visitRange,
} from '../../src/shared/markdownDoc'

describe('frontmatterRange：frontmatter 边界判定（两视图共用语义）', () => {
  it('标准 --- 开合：范围覆盖头尾两行（不含尾换行）', () => {
    const text = '---\ntitle: 标题\n# 不是标题\ntags: x\n---\n\n# 正文标题\n'
    const r = frontmatterRange(text)
    expect(r).not.toBeNull()
    expect(text.slice(r!.start, r!.end)).toBe('---\ntitle: 标题\n# 不是标题\ntags: x\n---')
    expect(r!.start).toBe(0)
  })

  it('... 收尾同样识别；行尾空格容忍（范围含结束行行尾空格）', () => {
    const text = '---  \nkey: v\n...  \n正文'
    const r = frontmatterRange(text)
    expect(r).not.toBe(null)
    expect(text.slice(r!.start, r!.end)).toBe('---  \nkey: v\n...  ')
  })

  it('识别正文为空的两行头区，且只匹配第一个闭合围栏', () => {
    expect(frontmatterRange('---\n---\n正文\n---')).toEqual({ start: 0, end: 7 })
    expect(frontmatterRange('---\n...')).toEqual({ start: 0, end: 7 })
    expect(frontmatterRange('---  \n...  ')).toEqual({ start: 0, end: 11 })
  })

  it.each([
    ['未闭合（无结束行）', '---\nkey: v\n正文继续'],
    ['首行不是 ---（正文中的 --- 不是 frontmatter）', '正文\n---\nkey: v\n---\n'],
    ['... 不能开启空头区', '...\n...\n正文'],
    ['... 起首、有 YAML 内容和 --- 结束行也不是头区', '...\nkey: v\n---\n正文'],
    ['空文档', ''],
    ['只有一个 --- 行', '---'],
  ])('%s → null', (_label, text) => {
    expect(frontmatterRange(text)).toBeNull()
  })

  const beforeBoundaryFence = '---\ntitle: before\n# ' + 'a'.repeat(8168) + '\n'

  it.each(['---suffix\nBody', '...suffix\nBody', '---   \nBody', '---\rX\nBody'])(
    '8192 边界：围栏同行还有字符时不识别（%j）', (ending) => {
      expect(frontmatterRange(beforeBoundaryFence + ending)).toBeNull()
    },
  )

  it.each([['LF', '\nBody'], ['CRLF', '\r\nBody'], ['EOF', '']])(
    '8192 边界：闭合围栏后为真实 %s，仍识别头区', (_boundary, rest) => {
      expect(frontmatterRange(beforeBoundaryFence + '---' + rest)).toEqual({ start: 0, end: 8192 })
    },
  )

  it('结束行前允许任意内容行（含缩进/列表形态）', () => {
    const text = '---\n- 列表形态\n  缩进行\n---\n'
    const r = frontmatterRange(text)
    expect(r).not.toBe(null)
    expect(text.slice(r!.start, r!.end)).toBe('---\n- 列表形态\n  缩进行\n---')
  })
})

describe('markdownTreeParser + docInput：解析器与输入适配', () => {
  it.each(['1. ', '10) ', '123456789. ', '- ', '*   ', '+ [ ] '])(
    '列表前缀 %j 不影响两列一级：混合与连续三层保留原标记坐标', (prefix) => {
      const text = prefix + '父项\n  7. 子项\n    - 孙项\n  + 同级子项\n- 外层'
      const tree = markdownTreeParser.parse(docInput(Text.of(text.split('\n'))))
      const markers = [
        { line: '7. 子项', marker: '7.', depth: 2 },
        { line: '- 孙项', marker: '-', depth: 3 },
        { line: '+ 同级子项', marker: '+', depth: 2 },
        { line: '- 外层', marker: '-', depth: 1 },
      ]
      for (const { line, marker, depth } of markers) {
        const from = text.indexOf(line)
        const chain = chainAt(tree, from + marker.length)
        expect(chain.filter(node => node.name === 'ListItem'), line).toHaveLength(depth)
        expect(chain.at(-1)?.name, line).toBe('ListMark')
        expect(chain.at(-1)?.from, line).toBe(from)
      }
    })

  it('有序父项内带分隔空白的单减号是空子项，裸减号仍可作为 Setext', () => {
    const body = '1. 父项\n   - \n2. 后项'
    const parse = (text: string) => markdownTreeParser.parse(docInput(Text.of(text.split('\n'))))
    expect(chainAt(parse(body), body.indexOf('-') + 1).map(n => n.name).slice(-3))
      .toEqual(['BulletList', 'ListItem', 'ListMark'])
    const bare = body.replace('- ', '-')
    expect(chainAt(parse(bare), bare.indexOf('-') + 1).map(n => n.name)).toContain('SetextHeading2')
  })

  it('保留旧宽编号的较宽缩进，代码围栏内的减号不变成子项', () => {
    const text = ['123456789. 父项', '           - 旧项', '  - 新项', '    ```text', '    - 代码', '    ```'].join('\n')
    const tree = markdownTreeParser.parse(docInput(Text.of(text.split('\n'))))
    for (const marker of ['- 旧项', '- 新项']) {
      expect(chainAt(tree, text.indexOf(marker) + 1).filter(node => node.name === 'ListItem')).toHaveLength(2)
    }
    const code = chainAt(tree, text.indexOf('- 代码') + 1).map(node => node.name)
    expect(code).toContain('FencedCode')
    expect(code).not.toContain('ListMark')
  })

  it.each(['', '> '])('退缩进的紧凑子项结束未闭合围栏（引用前缀 %j）', (quote) => {
    const text = ['10. parent', '    ~~~text', '    code', '    - literal', '  - child', '  - sibling']
      .map(line => quote + line).join('\n')
    const tree = markdownTreeParser.parse(docInput(Text.of(text.split('\n'))))
    const literal = chainAt(tree, text.indexOf('- literal') + 1)
    expect(literal.at(-1)?.name).toBe('CodeText')
    expect(literal.find(n => n.name === 'FencedCode')?.to).toBe(text.indexOf(`\n${quote}  - child`))
    for (const marker of ['- child', '- sibling']) {
      const chain = chainAt(tree, text.indexOf(marker) + 1)
      expect(chain.at(-1)?.name).toBe('ListMark')
      expect(chain.filter(n => n.name === 'ListItem')).toHaveLength(2)
    }
  })

  it('改变标记列但不改变正文列时，增量解析也会重新判定子项层级', () => {
    const tail = 'head\nparent\n    body 0' + ' x'.repeat(14) +
      '\n  - possible child\n  - child 2\n\n' + 'tail long sentence\n'.repeat(150)
    const oldDoc = Text.of(('  - ' + tail).split('\n'))
    const newDoc = Text.of(('-   ' + tail).split('\n'))
    const oldTree = markdownTreeParser.parse(docInput(oldDoc))
    const fragments = TreeFragment.applyChanges(TreeFragment.addTree(oldTree), [
      { fromA: 0, toA: 4, fromB: 0, toB: 4 },
    ])
    const full = markdownTreeParser.parse(docInput(newDoc))
    const incremental = markdownTreeParser.parse(docInput(newDoc), fragments)
    const at = newDoc.toString().indexOf('- possible child') + 1
    expect(chainAt(oldTree, at).filter(node => node.name === 'ListItem')).toHaveLength(1)
    expect(chainAt(incremental, at).filter(node => node.name === 'ListItem')).toHaveLength(2)
    expect(incremental.toString()).toBe(full.toString())
  })

  it.each([
    ['  > 引用外', 'Blockquote'],
    ['  ~~~txt\n  code\n  ~~~', 'FencedCode'],
  ])('紧凑子项不吞并未到正文列的独立块 %j', (outside, nodeName) => {
    const prefix = '123. 父项\n  - 子项\n\n'
    const text = prefix + outside
    const tree = markdownTreeParser.parse(docInput(Text.of(text.split('\n'))))
    const block = tree.topNode.lastChild!
    expect(block.name).toBe(nodeName)
    if (nodeName === 'FencedCode') {
      expect(block.getChildren('CodeMark')).toHaveLength(2)
      const code = block.getChild('CodeText')!
      expect(text.slice(code.from, code.to).trim()).toBe('code')
    }
    expect(block.prevSibling?.name).toBe('OrderedList')
  })

  it('解析产出块/行内节点（ATX 标题、粗体、行内代码、任务标记）', () => {
    const text = '# 标题\n\n**粗** 与 `码` 与 [x] 任务\n'
    const tree = markdownTreeParser.parse(docInput(Text.of(text.split('\n'))))
    const names: string[] = []
    visitRange(tree, 0, text.length, (node) => {
      names.push(node.name)
    })
    expect(names).toContain('ATXHeading1')
    expect(names).toContain('HeaderMark')
    expect(names).toContain('StrongEmphasis')
    expect(names).toContain('EmphasisMark')
    expect(names).toContain('InlineCode')
    expect(names).toContain('CodeMark')
  })

  it('docInput（lineChunks 形态）与字符串解析结果一致', () => {
    const text = '段落一\n\n> 引用\n\n```js\ncode()\n```\n'
    const viaInput = markdownTreeParser.parse(docInput(Text.of(text.split('\n'))))
    const viaString = markdownTreeParser.parse(text)
    expect(viaInput.toString()).toBe(viaString.toString())
  })
})

describe('visitRange：区间相交节点访问（前序，含祖先路径）', () => {
  const text = '# 标题\n\n- 项 **粗**\n- [x] 任务\n\n> 引用行\n\n```js\ncode\n```\n'
  const tree = markdownTreeParser.parse(text)

  it('限定区间只访问相交子树（标题+首个列表项的粗体）', () => {
    const seen: Array<{ name: string; from: number; to: number; parents: string[] }> = []
    // 区间：'- 项 **粗**' 行（0 起第 4 行，offset 7..17）
    visitRange(tree, 7, 17, (node, path) => {
      seen.push({ name: node.name, from: node.from, to: node.to, parents: path.map((p) => p.name) })
    })
    const names = seen.map((s) => s.name)
    expect(names).toContain('BulletList')
    expect(names).toContain('ListItem')
    expect(names).toContain('StrongEmphasis')
    expect(names).not.toContain('FencedCode')
    expect(names).not.toContain('Blockquote')
    // 祖先路径：StrongEmphasis 的父母含 Paragraph/ListItem
    const strong = seen.find((s) => s.name === 'StrongEmphasis')!
    expect(strong.parents).toContain('ListItem')
  })

  it('区间完全落在围栏内：访问 FencedCode 与其子节点，不访问前后块', () => {
    const codeStart = text.indexOf('code')
    const seen: string[] = []
    visitRange(tree, codeStart, codeStart + 2, (node) => {
      seen.push(node.name)
    })
    expect(seen).toContain('FencedCode')
    expect(seen).toContain('CodeText')
    expect(seen).not.toContain('ATXHeading1')
    expect(seen).not.toContain('Blockquote')
  })
})

describe('chainAt：位置处的命名节点链（包含判定）', () => {
  const text = '> 引用内 **粗**\n\n```js\nlet x\n```\n'
  const tree = markdownTreeParser.parse(text)

  it('引用内粗体位置：链含 Blockquote 与 StrongEmphasis', () => {
    const pos = text.indexOf('粗')
    const names = chainAt(tree, pos).map((n) => n.name)
    expect(names).toContain('Blockquote')
    expect(names).toContain('StrongEmphasis')
  })

  it('围栏内容位置：链含 FencedCode 与 CodeText', () => {
    const pos = text.indexOf('let')
    const names = chainAt(tree, pos).map((n) => n.name)
    expect(names).toContain('FencedCode')
    expect(names).toContain('CodeText')
  })

  it('普通段落位置：链不含块级容器（仅 Document/Paragraph）', () => {
    const plain = '普通段落文本\n'
    const t2 = markdownTreeParser.parse(plain)
    const names = chainAt(t2, 3).map((n) => n.name)
    expect(names).not.toContain('Blockquote')
    expect(names).not.toContain('FencedCode')
    expect(names).not.toContain('ListItem')
  })
})

describe('lineHasTableRow：物理行区间与表格行节点相交判定（#610 审查）', () => {
  /** 逐物理行判定（与抽取器的逐行扫描同输入形态） */
  const rowLinesOf = (text: string): boolean[] =>
    text.split('\n').map((line, i, all) => {
      const from = all.slice(0, i).reduce((acc, l) => acc + l.length + 1, 0)
      return lineHasTableRow(markdownTreeParser.parse(text), from, from + line.length)
    })

  it('顶层表格：表头/数据行命中；分隔行（TableDelimiter 节点）不含行节点不命中', () => {
    expect(rowLinesOf('| a | b |\n| --- | --- |\n| c | d |\n前段')).toEqual([true, false, true, true])
  })

  it('缩进/引用/双层引用/列表内表格：容器前缀不遮挡行命中', () => {
    expect(rowLinesOf('  | a | b |\n  | --- | --- |\n  | c | d |')).toEqual([true, false, true])
    expect(rowLinesOf('> | a | b |\n> | --- | --- |\n> | c | d |')).toEqual([true, false, true])
    expect(rowLinesOf('> > | a | b |\n> > | --- | --- |\n> > | c | d |')).toEqual([true, false, true])
    expect(rowLinesOf('- | a | b |\n  | --- | --- |\n  | c | d |')).toEqual([true, false, true])
  })

  it('普通段落与四空格缩进代码块：不命中（不误判为表格行）', () => {
    expect(rowLinesOf('see [[x]] a | b')).toEqual([false])
    expect(rowLinesOf('段\n\n    | [[x]] |\n')).toEqual([false, false, false, false])
  })

  it('单列无边界管道数据行（GFM 可省略首尾管道）：命中为表格行', () => {
    // 尾行无管道：lezer 归属为 TableRow（单格）——空行才断表
    expect(rowLinesOf('| h |\n| --- |\n[[target]]')).toEqual([true, false, true])
  })

  it('空行后的段落不再属于表格（lezer 空行断表）', () => {
    expect(rowLinesOf('| a | b |\n| --- | --- |\n| c | d |\n\n前段 [[x]]')).toEqual([true, false, true, false, false])
  })
})

describe('headingLevelOf：标题节点名 → 级别（live 装饰与大纲共用）', () => {
  it('ATX 1–6 与 Setext 1–2 映射到对应级别，其余节点名 null', () => {
    for (let lv = 1; lv <= 6; lv++) {
      expect(headingLevelOf(`ATXHeading${lv}`)).toBe(lv)
    }
    expect(headingLevelOf('SetextHeading1')).toBe(1)
    expect(headingLevelOf('SetextHeading2')).toBe(2)
    for (const name of ['Paragraph', 'FencedCode', 'ATXHeading7', 'SetextHeading3', 'HeaderMark', '']) {
      expect(headingLevelOf(name), `${name} 应判定为非标题`).toBeNull()
    }
  })
})
