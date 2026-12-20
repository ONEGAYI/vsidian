// 表格键盘导航与增删行列契约（工单 #13）：纯函数层语义固定。
//
// 语义决策（首版，本文件锁定；上层 tableEditing/keymap 只做装配）：
// - Tab/Shift+Tab 单元格导航：Tab 定位下一单元格内容首，行末环绕到下一
//   表格行的首格；Shift+Tab 定位上一单元格内容尾，行首回退到上一表格行
//   的末格。分隔行参与导航序列（编辑面即源文本行）。表格首行首格的
//   Shift+Tab 与末行末格的 Tab 返回 null——上层交默认行为（不吞输入）。
// - 插入行：数据行上方/下方插入空数据行（单元格数 = 分隔行声明的列数）；
//   表头/分隔行上的上方/下方插入统一落到分隔行之后（表头与分隔行之间
//   或表头上方无法插入普通数据行——GFM 结构会退化）。
// - 删除行：数据行直接删；删表头时首个数据行升为新表头，分隔行与对齐
//   保留；只剩表头时删整表。单独删分隔行拒绝（删除即拆表）。
// - 插入列：在每行（含表头/分隔/数据行）的目标列位置以最小插入法插入空
//   单元格（分隔行插入 --- 段，对齐默认）；不重建行、既有单元格文本（含
//   转义管道与行内代码）逐字节保留。
// - 删除列：每行删除该列单元格及其前管道（无首边界管道时删其后管道，单列补齐边界）；
//   分隔行的对齐段同步删除；唯一列删整表，缺该列的行不动。
// - 一切操作的变更只落在表格行区间内：表格外的文本逐字节不变。
import { describe, it, expect } from 'vitest'
import { parser, Table } from '@lezer/markdown'
import {
  planTableEdit,
  planTableColumnMove,
  planTableQuoteLevel,
  planTableRowMove,
  tableCellNavTarget,
  type TableRowInfo,
} from '../../src/webview/tableStructure'

// 主样例：表格前后有普通段落（区域不变断言），表格含对齐全样例、空格
// 单元格外的常规形态。行内代码/转义管道的行在 col 语义上与常规行一致。
const DOC = [
  '前导段落。',
  '',
  '| 名字 | 数量 | 备注 |',
  '| --- | :---: | ---: |',
  '| 苹果 | 3 | 甲 |',
  '| `x|y` | 4 | 乙\\|丙 |',
  '',
  '结尾段落。',
].join('\n')

const KINDS: Array<'header' | 'delimiter' | 'row'> = ['header', 'delimiter', 'row', 'row']

/** 按行号（0 基）构造行结构（与解析树提取的行信息同构）；prefixLens 可选——各行容器前缀长度（#296） */
function rowsOf(
  doc: string,
  lineNos: number[],
  kinds: Array<'header' | 'delimiter' | 'row'>,
  prefixLens?: number[],
): TableRowInfo[] {
  const texts = doc.split('\n')
  const starts: number[] = []
  let acc = 0
  for (const t of texts) {
    starts.push(acc)
    acc += t.length + 1
  }
  return lineNos.map((n, i) => ({
    kind: kinds[i]!,
    lineFrom: starts[n]!,
    lineTo: starts[n]! + texts[n]!.length,
    prefixLen: prefixLens?.[i] ?? 0,
  }))
}

const ROWS = rowsOf(DOC, [2, 3, 4, 5], KINDS)

/** 应用变更得到新文档（与 CM6 事务同语义） */
function apply(doc: string, changes: Array<{ from: number; to: number; insert: string }>): string {
  const sorted = [...changes].sort((a, b) => a.from - b.from)
  let out = ''
  let last = 0
  for (const c of sorted) {
    out += doc.slice(last, c.from) + c.insert
    last = c.to
  }
  return out + doc.slice(last)
}

const at = (needle: string, from = 0): number => DOC.indexOf(needle, from)

function expectSingleColumn(doc: string, header: string, separator: string, value: string, quoted = false) {
  const root = parser.configure(Table).parse(doc).topNode
  const table = (quoted ? root.getChild('Blockquote') : root)?.getChild('Table')
  expect(table?.getChildren('TableRow')).toHaveLength(1)
  for (const [kind, expected] of [['TableHeader', header], ['TableRow', value]] as const) {
    const cells = table?.getChild(kind)?.getChildren('TableCell')
    expect(cells?.map(cell => doc.slice(cell.from, cell.to))).toEqual([expected])
  }
  const delimiter = table!.getChild('TableDelimiter')!
  expect(doc.slice(delimiter.from, delimiter.to)).toBe(separator)
}

describe('最后行列删除', () => {
  const minimal = '前\n\n| 唯一 |\n| --- |\n\n后'
  const minimalRows = rowsOf(minimal, [2, 3], ['header', 'delimiter'])
  it('仅剩表头时删除行移除整表和分隔行', () => {
    const plan = planTableEdit(minimal, minimalRows, minimal.indexOf('唯一'), 'deleteRow')!
    expect(apply(minimal, plan.changes)).toBe('前\n\n\n\n后')
  })
  it('仅剩一列时删除列移除整表和分隔行', () => {
    const plan = planTableEdit(minimal, minimalRows, minimal.indexOf('唯一'), 'deleteColumn')!
    expect(apply(minimal, plan.changes)).toBe('前\n\n\n\n后')
  })
})

describe('插入式拖排列', () => {
  it('无边界末格移动到首列时，末尾反斜杠不吞掉新分隔管道', () => {
    const doc = 'a | b\\\n--- | ---\n1 | 2\\'
    const rows = rowsOf(doc, [0, 1, 2], ['header', 'delimiter', 'row'])
    const plan = planTableColumnMove(doc, rows, 1, 0, doc.indexOf('1'))!
    const after = apply(doc, plan.changes)
    expect(after).toBe('| b\\ |a |\n| ---|--- |\n| 2\\ |1 |')
    expect(plan.selection).toBe(after.indexOf('1'))
  })
  it('末列移到最左侧时，同步移动表头、每行内容和分隔行对齐信息', () => {
    const plan = planTableColumnMove(DOC, ROWS, 2, 0)!
    const after = apply(DOC, plan.changes)
    expect(after).toContain('| 备注 | 名字 | 数量 |\n| ---: | --- | :---: |')
    expect(after).toContain('| 乙\\|丙 | `x|y` | 4 |')
    expect(after).toMatch(/^前导段落。\n\n/)
    expect(after).toMatch(/\n\n结尾段落。$/)
  })
})

// ---- Tab / Shift+Tab 导航目标 ----

describe('tableCellNavTarget：单元格导航目标', () => {
  it('两列空白行的 Tab 只遍历网格实际两格，不进入被截断的尾部空白', () => {
    const doc = 'a|b\n---|---\n | | '
    const rows = rowsOf(doc, [0, 1, 2], ['header', 'delimiter', 'row'])
    const start = doc.lastIndexOf(' | | ')
    expect(tableCellNavTarget(doc, rows, start + 1, true)).toBe(start + 3)
    expect(tableCellNavTarget(doc, rows, start + 3, true)).toBeNull()
  })
  it('Tab：单元格内光标 → 下一单元格内容首', () => {
    // '| 苹果 | 3 | 甲 |' 中「苹果」首字符后
    const p = at('苹果') + 1
    expect(tableCellNavTarget(DOC, ROWS, p, true)).toBe(at('| 3 |') + 2)
  })

  it('Tab：行末单元格 → 下一表格行首格内容首（数据行间环绕）', () => {
    const p = at('甲') + 1
    expect(tableCellNavTarget(DOC, ROWS, p, true)).toBe(at('| `x|y` |') + 2)
  })

  it('Tab：表头行末格 → 分隔行首格（分隔行参与导航序列）', () => {
    const p = at('备注') + 1
    expect(tableCellNavTarget(DOC, ROWS, p, true)).toBe(at('| --- |') + 2)
  })

  it('Tab：表格末行末格 → null（边界交默认行为，不吞输入）', () => {
    const p = at('丙') + 1
    expect(tableCellNavTarget(DOC, ROWS, p, true)).toBeNull()
  })

  it('Shift+Tab：单元格内光标 → 上一单元格内容尾', () => {
    const p = at('3') + 1
    expect(tableCellNavTarget(DOC, ROWS, p, false)).toBe(at('苹果') + 2)
  })

  it('Shift+Tab：行首单元格 → 上一表格行末格内容尾', () => {
    const p = at('`x|y`') + 1
    expect(tableCellNavTarget(DOC, ROWS, p, false)).toBe(at('甲') + 1)
  })

  it('Shift+Tab：表格首行（表头）首格 → null', () => {
    expect(tableCellNavTarget(DOC, ROWS, at('名字') + 1, false)).toBeNull()
    // 行首管道上同理（首格定位）
    expect(tableCellNavTarget(DOC, ROWS, at('| 名字'), false)).toBeNull()
  })

  it('空单元格（| |）也是导航落点：光标落其内容区（闭合管道前）', () => {
    const doc = '| a | | b |\n| --- | --- | --- |\n| 1 | | 3 |\n'
    const rows = rowsOf(doc, [0, 1, 2], ['header', 'delimiter', 'row'])
    // 'a' 后 Tab → 中间空单元格：contentFrom 位于空格与闭合管道之间
    const t = tableCellNavTarget(doc, rows, doc.indexOf('a') + 1, true)
    expect(t).toBe(doc.indexOf('| b |')) // 空单元格的闭合管道位置
  })

  it('转义管道不切分单元格：导航在含 \\| 的行上按单格移动', () => {
    // '| `x|y` | 4 | 乙\|丙 |'：首格「`x|y`」→ 次格「4」
    const p = at('`x|y`') + 2
    expect(tableCellNavTarget(DOC, ROWS, p, true)).toBe(at('| 4 |') + 2)
  })

  it('光标不在任何表格行上 → null', () => {
    expect(tableCellNavTarget(DOC, ROWS, at('前导段落'), true)).toBeNull()
    expect(tableCellNavTarget(DOC, ROWS, at('结尾段落'), false)).toBeNull()
  })
})

describe('planTableRowMove：点阵拖排行', () => {
  it('表头拖到末尾：首个数据行升为表头，分隔行与对齐声明原位不动', () => {
    const plan = planTableRowMove(DOC, ROWS, 0, 3)!
    expect(apply(DOC, plan.changes)).toBe([
      '前导段落。', '',
      '| 苹果 | 3 | 甲 |',
      '| --- | :---: | ---: |',
      '| `x|y` | 4 | 乙\\|丙 |',
      '| 名字 | 数量 | 备注 |',
      '', '结尾段落。',
    ].join('\n'))
    expect(plan.changes.every((c) => DOC.slice(c.from, c.to).indexOf('\n') < 0)).toBe(true)
  })

  it('末数据行拖到表头：空格、转义与代码内管道符逐字保留', () => {
    const plan = planTableRowMove(DOC, ROWS, 2, 0)!
    const after = apply(DOC, plan.changes)
    expect(after).toContain('| `x|y` | 4 | 乙\\|丙 |\n| --- | :---: | ---: |\n| 名字 | 数量 | 备注 |')
    expect(after.startsWith('前导段落。\n\n')).toBe(true)
    expect(after.endsWith('\n\n结尾段落。')).toBe(true)
  })

  it('首末边界与原位置落点：相邻不动，末数据行可移到第一数据行', () => {
    expect(planTableRowMove(DOC, ROWS, 0, 0)).toBeNull()
    expect(planTableRowMove(DOC, ROWS, 0, 1)).toBeNull()
    expect(planTableRowMove(DOC, ROWS, 2, 3)).toBeNull()
    expect(planTableRowMove(DOC, ROWS, 3, 0)).toBeNull()
    const plan = planTableRowMove(DOC, ROWS, 2, 1)!
    expect(apply(DOC, plan.changes)).toContain(
      '| 名字 | 数量 | 备注 |\n| --- | :---: | ---: |\n| `x|y` | 4 | 乙\\|丙 |\n| 苹果 | 3 | 甲 |',
    )
  })

  it('只替换行内容，CRLF 和结尾换行字节保持原状', () => {
    const doc = '前\r\n| a | b |\r\n| :--- | ---: |\r\n| 1 | |\r\n| 2 | x |\r\n尾\r\n'
    const lines = doc.split('\r\n')
    let offset = 0
    const rows: TableRowInfo[] = []
    for (let i = 0; i < lines.length; i++) {
      if (i >= 1 && i <= 4) {
        rows.push({
          kind: i === 1 ? 'header' : i === 2 ? 'delimiter' : 'row',
          lineFrom: offset,
          lineTo: offset + lines[i]!.length,
        })
      }
      offset += lines[i]!.length + 2
    }
    const plan = planTableRowMove(doc, rows, 2, 0)!
    expect(apply(doc, plan.changes)).toBe('前\r\n| 2 | x |\r\n| :--- | ---: |\r\n| a | b |\r\n| 1 | |\r\n尾\r\n')
    expect(plan.changes.every((c) => !/[\r\n]/.test(doc.slice(c.from, c.to)))).toBe(true)
  })
})

// ---- 插入行 ----

describe('planTableEdit：插入行', () => {
  it('数据行下方插入：空单元格数与分隔行列数一致，焦点落新行首格', () => {
    const plan = planTableEdit(DOC, ROWS, at('苹果') + 1, 'insertRowBelow')
    expect(plan).not.toBeNull()
    const after = apply(DOC, plan!.changes)
    // 表格外区域逐字节不变
    expect(after.startsWith('前导段落。\n\n| 名字 | 数量 | 备注 |\n| --- | :---: | ---: |\n| 苹果 | 3 | 甲 |\n')).toBe(true)
    expect(after.endsWith('\n| `x|y` | 4 | 乙\\|丙 |\n\n结尾段落。')).toBe(true)
    expect(after).toContain('| 苹果 | 3 | 甲 |\n| | | |')
    // 焦点：新行首格内容首（'| ' 之后）
    const newRowAt = after.indexOf('| | | |')
    expect(plan!.selection).toBe(newRowAt + 2)
  })

  it('数据行上方插入：落在该行之前', () => {
    const plan = planTableEdit(DOC, ROWS, at('`x|y`') + 1, 'insertRowAbove')
    const after = apply(DOC, plan!.changes)
    expect(after).toContain('| 苹果 | 3 | 甲 |\n| | | |\n| `x|y` | 4 | 乙\\|丙 |')
  })

  it('表头行上的上方/下方插入统一落到分隔行之后（表头上方/之间插数据行会拆表）', () => {
    const above = planTableEdit(DOC, ROWS, at('名字') + 1, 'insertRowAbove')!
    const below = planTableEdit(DOC, ROWS, at('名字') + 1, 'insertRowBelow')!
    const delim = planTableEdit(DOC, ROWS, at(':---:'), 'insertRowAbove')!
    for (const plan of [above, below, delim]) {
      const after = apply(DOC, plan.changes)
      expect(after).toContain('| --- | :---: | ---: |\n| | | |\n| 苹果 | 3 | 甲 |')
      expect(after).toContain('| 名字 | 数量 | 备注 |\n| --- | :---: | ---: |')
    }
  })

  it('末数据行下方插入：表格末尾追加（含换行处理），后续段落不变', () => {
    const plan = planTableEdit(DOC, ROWS, at('丙') + 1, 'insertRowBelow')!
    const after = apply(DOC, plan!.changes)
    expect(after).toContain('| `x|y` | 4 | 乙\\|丙 |\n| | | |\n\n结尾段落。')
  })

  it('最小表格（表头+分隔行，无数据行）：插入落到分隔行后', () => {
    const doc = '# 题\n\n| a | b |\n| --- | --- |\n\n尾段。\n'
    const rows = rowsOf(doc, [2, 3], ['header', 'delimiter'])
    const plan = planTableEdit(doc, rows, doc.indexOf('a') + 1, 'insertRowBelow')!
    const after = apply(doc, plan.changes)
    expect(after).toContain('| a | b |\n| --- | --- |\n| | |\n\n尾段。')
  })

  it('单列表格：新行单元格数同样跟随分隔行', () => {
    const doc = '| a |\n| --- |\n| 1 |\n'
    const rows = rowsOf(doc, [0, 1, 2], ['header', 'delimiter', 'row'])
    const plan = planTableEdit(doc, rows, doc.indexOf('1') + 1, 'insertRowAbove')!
    const after = apply(doc, plan.changes)
    expect(after).toBe('| a |\n| --- |\n| |\n| 1 |\n')
  })
})

// ---- 删除行 ----

describe('planTableEdit：删除行', () => {
  it('删除数据行：该行移除，焦点落相邻行同列格内容首', () => {
    const plan = planTableEdit(DOC, ROWS, at('苹果') + 1, 'deleteRow')!
    const after = apply(DOC, plan!.changes)
    expect(after).toContain('| --- | :---: | ---: |\n| `x|y` | 4 | 乙\\|丙 |')
    expect(after).not.toContain('苹果')
    // 相邻行（被删行的下一行）同列（首列）内容首
    expect(plan.selection).toBe(after.indexOf('`x|y`'))
  })

  it('删除末数据行：焦点落上一行同列格', () => {
    const plan = planTableEdit(DOC, ROWS, at('乙') + 1, 'deleteRow')!
    const after = apply(DOC, plan!.changes)
    expect(after).toContain('| 苹果 | 3 | 甲 |\n\n结尾段落。')
    // 光标原在末行列 2（乙），删除后落在上一行列 2（甲）内容首
    expect(plan.selection).toBe(after.indexOf('甲'))
  })

  it('删除表头行：首个数据行升为新表头，分隔行随移到升格行之后、对齐保留', () => {
    const plan = planTableEdit(DOC, ROWS, at('名字') + 1, 'deleteRow')!
    const after = apply(DOC, plan!.changes)
    expect(after).toContain('| 苹果 | 3 | 甲 |\n| --- | :---: | ---: |\n| `x|y` | 4 | 乙\\|丙 |')
    expect(after).not.toContain('名字')
    // 焦点：新表头行同列（首列）内容首
    expect(plan!.selection).toBe(after.indexOf('苹果'))
  })

  it('最小表格删表头：删除整表，不遗留分隔行', () => {
    const doc = '| a | b |\n| --- | --- |\n'
    const rows = rowsOf(doc, [0, 1], ['header', 'delimiter'])
    expect(apply(doc, planTableEdit(doc, rows, doc.indexOf('a'), 'deleteRow')!.changes)).toBe('\n')
  })

  it('单独删分隔行：拒绝（结构行，删除即拆表）', () => {
    expect(planTableEdit(DOC, ROWS, at(':---:'), 'deleteRow')).toBeNull()
  })

  it('删除表格唯一数据行后保留最小表格（表头+分隔行）', () => {
    const doc = '| a | b |\n| --- | --- |\n| 1 | 2 |\n'
    const rows = rowsOf(doc, [0, 1, 2], ['header', 'delimiter', 'row'])
    const plan = planTableEdit(doc, rows, doc.indexOf('1'), 'deleteRow')!
    expect(apply(doc, plan.changes)).toBe('| a | b |\n| --- | --- |\n')
  })
})

// ---- 插入/删除列 ----

describe('planTableEdit：插入列', () => {
  it('在列右侧插入：全部行（表头/分隔/数据）同步插入空单元格，分隔行补 --- 段', () => {
    const plan = planTableEdit(DOC, ROWS, at('苹果') + 1, 'insertColumnRight')!
    const after = apply(DOC, plan!.changes)
    expect(after).toContain('| 名字 | | 数量 | 备注 |')
    expect(after).toContain('| --- | --- | :---: | ---: |')
    expect(after).toContain('| 苹果 | | 3 | 甲 |')
    expect(after).toContain('| `x|y` | | 4 | 乙\\|丙 |')
    // 焦点：光标行（苹果行）的新列空单元格内
    const rowAt = after.indexOf('| 苹果 | |')
    expect(plan.selection).toBe(rowAt + after.slice(rowAt).indexOf('| |') + 2)
    // 表格外不变
    expect(after.startsWith('前导段落。')).toBe(true)
    expect(after.endsWith('结尾段落。')).toBe(true)
  })

  it('在列左侧插入：新列成为首列', () => {
    const plan = planTableEdit(DOC, ROWS, at('名字') + 1, 'insertColumnLeft')!
    const after = apply(DOC, plan.changes)
    expect(after).toContain('| | 名字 | 数量 | 备注 |')
    expect(after).toContain('| --- | --- | :---: | ---: |')
  })

  it('末列右侧插入：追加到行尾；转义管道与行内代码单元格逐字节保留', () => {
    const plan = planTableEdit(DOC, ROWS, at('丙') + 1, 'insertColumnRight')!
    const after = apply(DOC, plan!.changes)
    expect(after).toContain('| `x|y` | 4 | 乙\\|丙 | |')
    expect(after).toContain('| --- | :---: | ---: | --- |')
  })

  it('缺列的行（单元格数少于分隔行）：新列追加到该行行尾', () => {
    const doc = '| a | b | c |\n| --- | --- | --- |\n| 1 |\n'
    const rows = rowsOf(doc, [0, 1, 2], ['header', 'delimiter', 'row'])
    const plan = planTableEdit(doc, rows, doc.indexOf('b') + 1, 'insertColumnRight')!
    const after = apply(doc, plan.changes)
    expect(after).toBe('| a | b | | c |\n| --- | --- | --- | --- |\n| 1 | |\n')
  })

  it('省略边界管道的行：插入位置语义正确（不依赖首尾管道）', () => {
    const doc = 'a | b\n--- | ---\n1 | 2\n'
    const rows = rowsOf(doc, [0, 1, 2], ['header', 'delimiter', 'row'])
    const plan = planTableEdit(doc, rows, doc.indexOf('a') + 1, 'insertColumnRight')!
    const after = apply(doc, plan.changes)
    // 各行均为 3 格（GFM 拆分口径验证）
    const lines = after.split('\n')
    expect(lines[0]!.split('|')).toHaveLength(3)
    expect(lines[1]!.split('|')).toHaveLength(3)
    expect(lines[2]!.split('|')).toHaveLength(3)
  })
})

describe('planTableEdit：删除列', () => {
  it.each([
    ['a', '| b|\n| ---|\n| 2|\n', 'b', '| ---|', '2'],
    ['1', '| b|\n| ---|\n| 2|\n', 'b', '| ---|', '2'],
    ['2', '|a |\n|--- |\n|1 |\n', 'a', '|--- |', '1'],
  ])('省略边界管道的双列表：删 %s 后仍能解析出单列表与同列格值', (target, expected, header, separator, value) => {
    const doc = 'a | b\n--- | ---\n1 | 2\n'
    const rows = rowsOf(doc, [0, 1, 2], ['header', 'delimiter', 'row'])
    const plan = planTableEdit(doc, rows, doc.indexOf(target) + 1, 'deleteColumn')!
    const after = apply(doc, plan.changes)
    expect(after).toBe(expected)
    expectSingleColumn(after, header, separator, value)
    expect(plan.selection).toBe(after.indexOf(target === 'a' ? header : value))
  })

  it('删除中间列：每行移除该单元格及其前管道，分隔行对齐段同步删除', () => {
    const plan = planTableEdit(DOC, ROWS, at('数量') + 1, 'deleteColumn')!
    const after = apply(DOC, plan!.changes)
    expect(after).toContain('| 名字 | 备注 |')
    expect(after).toContain('| --- | ---: |')
    expect(after).toContain('| 苹果 | 甲 |')
    expect(after).toContain('| `x|y` | 乙\\|丙 |')
    // 焦点：光标行删除后同位置列（原列 1 删除 → 「备注」列上移为列 1）
    expect(plan.selection).toBe(after.indexOf('备注'))
  })

  it('删除首列：保留各行其余单元格', () => {
    const plan = planTableEdit(DOC, ROWS, at('苹果') + 1, 'deleteColumn')!
    const after = apply(DOC, plan!.changes)
    expect(after).toContain('| 数量 | 备注 |')
    expect(after).toContain('| :---: | ---: |')
    expect(after).toContain('| 3 | 甲 |')
    expect(after).toContain('| 4 | 乙\\|丙 |')
  })

  it('删除末列：含转义管道的内容行保真', () => {
    const plan = planTableEdit(DOC, ROWS, at('丙') + 1, 'deleteColumn')!
    const after = apply(DOC, plan!.changes)
    expect(after).toContain('| `x|y` | 4 |')
    expect(after).toContain('| --- | :---: |')
  })

  it('缺该列的行不动', () => {
    const doc = '| a | b |\n| --- | --- |\n| 1 |\n'
    const rows = rowsOf(doc, [0, 1, 2], ['header', 'delimiter', 'row'])
    const plan = planTableEdit(doc, rows, doc.indexOf('b') + 1, 'deleteColumn')!
    const after = apply(doc, plan.changes)
    expect(after.split('\n')[2]).toBe('| 1 |')
  })

  it('单列表删除唯一列：移除整表与分隔行', () => {
    const doc = '| a |\n| --- |\n| b |\n'
    const rows = rowsOf(doc, [0, 1, 2], ['header', 'delimiter', 'row'])
    expect(apply(doc, planTableEdit(doc, rows, doc.indexOf('a') + 1, 'deleteColumn')!.changes)).toBe('\n')
    expect(apply(doc, planTableEdit(doc, rows, doc.indexOf('---') + 1, 'deleteColumn')!.changes)).toBe('\n')
    expect(apply(doc, planTableEdit(doc, rows, doc.indexOf('b') + 1, 'deleteColumn')!.changes)).toBe('\n')
  })
})

// ---- 边界与拒绝 ----

describe('planTableEdit：上下文与边界', () => {
  it('光标不在表格行上 → null（零变更）', () => {
    expect(planTableEdit(DOC, ROWS, at('前导段落'), 'insertRowBelow')).toBeNull()
    expect(planTableEdit(DOC, ROWS, at('结尾段落'), 'deleteColumn')).toBeNull()
  })

  it('空单元格（| |）所在行列定位正确：增删列不误伤相邻格', () => {
    const doc = '| a | | b |\n| --- | --- | --- |\n| 1 | | 3 |\n'
    const rows = rowsOf(doc, [0, 1, 2], ['header', 'delimiter', 'row'])
    // 光标在空单元格（列 1）：右侧插列
    const plan = planTableEdit(doc, rows, doc.indexOf('a') + 4, 'insertColumnRight')!
    const after = apply(doc, plan.changes)
    expect(after.split('\n')[0]).toBe('| a | | | b |')
    expect(after.split('\n')[2]).toBe('| 1 | | | 3 |')
  })

  it('全部操作的变更区间都落在表格行范围内（表格外逐字节不变）', () => {
    const ops = [
      'insertRowAbove',
      'insertRowBelow',
      'insertColumnLeft',
      'insertColumnRight',
      'deleteColumn',
    ] as const
    const tableFrom = ROWS[0]!.lineFrom
    const tableTo = ROWS[ROWS.length - 1]!.lineTo
    for (const op of ops) {
      const plan = planTableEdit(DOC, ROWS, at('苹果') + 1, op)!
      for (const c of plan.changes) {
        expect(c.from).toBeGreaterThanOrEqual(tableFrom)
        expect(c.from).toBeLessThanOrEqual(tableTo)
      }
    }
  })
})

// ---- 引用块内表格结构操作（#296）：行身份携带前缀 ----

describe('引用块内表格结构操作（#296）', () => {
  const QDOC = '> | a | b |\n> | --- | --- |\n> | 1 | 2 |'
  const qrows = rowsOf(QDOC, [0, 1, 2], ['header', 'delimiter', 'row'], [2, 2, 2])

  it('Tab 导航：前缀不入格内容，Tab 落下一格内容首', () => {
    expect(tableCellNavTarget(QDOC, qrows, QDOC.indexOf('a'), true)).toBe(QDOC.indexOf('b'))
    expect(tableCellNavTarget(QDOC, qrows, QDOC.indexOf('b'), false)).toBe(QDOC.indexOf('a') + 1)
  })

  it('行下方插行：新行携带引用前缀', () => {
    const plan = planTableEdit(QDOC, qrows, QDOC.indexOf('1'), 'insertRowBelow')!
    expect(apply(QDOC, plan.changes))
      .toBe('> | a | b |\n> | --- | --- |\n> | 1 | 2 |\n> | | |')
  })

  it('表头上方插行统一落到分隔行后，且带引用前缀', () => {
    const plan = planTableEdit(QDOC, qrows, QDOC.indexOf('a'), 'insertRowAbove')!
    expect(apply(QDOC, plan.changes))
      .toBe('> | a | b |\n> | --- | --- |\n> | | |\n> | 1 | 2 |')
  })

  it('删列：各行重建保留引用前缀', () => {
    const plan = planTableEdit(QDOC, qrows, QDOC.indexOf('a'), 'deleteColumn')!
    expect(apply(QDOC, plan.changes)).toBe('> | b |\n> | --- |\n> | 2 |')
  })

  it('插列：插入点落在内容区间内（前缀之后），各行前缀保留', () => {
    const plan = planTableEdit(QDOC, qrows, QDOC.indexOf('a'), 'insertColumnRight')!
    expect(apply(QDOC, plan.changes))
      .toBe('> | a | | b |\n> | --- | --- | --- |\n> | 1 | | 2 |')
  })

  it('删数据行连同该行引用前缀一起删净', () => {
    const plan = planTableEdit(QDOC, qrows, QDOC.indexOf('1'), 'deleteRow')!
    expect(apply(QDOC, plan.changes)).toBe('> | a | b |\n> | --- | --- |')
  })

  it('删表头：升格行成为新表头，分隔行随移保持引用前缀', () => {
    const plan = planTableEdit(QDOC, qrows, QDOC.indexOf('a'), 'deleteRow')!
    expect(apply(QDOC, plan.changes)).toBe('> | 1 | 2 |\n> | --- | --- |')
  })

  it('整表删除（仅剩表头分隔行时删行）：连同前缀删净', () => {
    const minimal = '> | 唯一 |\n> | --- |'
    const rows = rowsOf(minimal, [0, 1], ['header', 'delimiter'], [2, 2])
    const plan = planTableEdit(minimal, rows, minimal.indexOf('唯一'), 'deleteRow')!
    expect(apply(minimal, plan.changes)).toBe('')
  })

  it('拖排列：重建行保留引用前缀，对齐信息随列移动', () => {
    const plan = planTableColumnMove(QDOC, qrows, 1, 0)!
    expect(apply(QDOC, plan.changes)).toBe('> | b | a |\n> | --- | --- |\n> | 2 | 1 |')
  })

  it('拖排行：两行的引用前缀保留，正文互换', () => {
    const plan = planTableRowMove(QDOC, qrows, 1, 0)!
    expect(apply(QDOC, plan.changes)).toBe('> | 1 | 2 |\n> | --- | --- |\n> | a | b |')
  })

  it('lazy 分隔行（无前缀）与带前继行共存：各自按自身前缀运算', () => {
    const lazy = '> | a | b |\n| --- | --- |\n> | 1 | 2 |'
    const rows = rowsOf(lazy, [0, 1, 2], ['header', 'delimiter', 'row'], [2, 0, 2])
    const plan = planTableEdit(lazy, rows, lazy.indexOf('a'), 'deleteColumn')!
    expect(apply(lazy, plan.changes)).toBe('> | b |\n| --- |\n> | 2 |')
  })

  it('多层引用前缀（> > ）的插行与删列', () => {
    const deep = '> > | a | b |\n> > | --- | --- |\n> > | 1 | 2 |'
    const rows = rowsOf(deep, [0, 1, 2], ['header', 'delimiter', 'row'], [4, 4, 4])
    const insert = planTableEdit(deep, rows, deep.indexOf('1'), 'insertRowBelow')!
    expect(apply(deep, insert.changes))
      .toBe('> > | a | b |\n> > | --- | --- |\n> > | 1 | 2 |\n> > | | |')
    const del = planTableEdit(deep, rows, deep.indexOf('a'), 'deleteColumn')!
    expect(apply(deep, del.changes)).toBe('> > | b |\n> > | --- |\n> > | 2 |')
  })
})

describe('无边界引用行的结构操作（#296 审查轮）', () => {
  // 省略首边界管道的形态（GFM 合法，tableCells 头注释口径）：blank 后首段
  // 含内容不 shift，首格区间若不 clamp 到前缀右端会覆盖前缀区——插列管道
  // 落在 > 之前、删列吞掉 > 、列移动把 > 带进格值
  const NLDOC = '> a | b\n> --- | ---\n> c | d'
  const nlRows = rowsOf(NLDOC, [0, 1, 2], ['header', 'delimiter', 'row'], [2, 2, 2])

  it('插列：新管道落在前缀右侧，行不脱离引用块、列数实际增加', () => {
    const plan = planTableEdit(NLDOC, nlRows, NLDOC.indexOf('a'), 'insertColumnLeft')!
    expect(apply(NLDOC, plan.changes))
      .toBe('> | |a | b\n> | --- |--- | ---\n> | |c | d')
  })

  it('删列：删除区间不吞引用前缀，各行保持引用层级', () => {
    const plan = planTableEdit(NLDOC, nlRows, NLDOC.indexOf('a'), 'deleteColumn')!
    const after = apply(NLDOC, plan.changes)
    expect(after).toBe('> | b|\n> | ---|\n> | d|')
    expectSingleColumn(after, 'b', '| ---|', 'd', true)
    expect(plan.selection).toBe(after.indexOf('b'))
  })

  it('列移动：格值不含前缀字符，行保持引用层级', () => {
    const plan = planTableColumnMove(NLDOC, nlRows, 0, 2)!
    expect(apply(NLDOC, plan.changes)).toBe('> | b|a |\n> | ---|--- |\n> | d|c |')
  })

  it('插行与表尾追加：新行带引用前缀（无边界参照行同样保持层级）', () => {
    const plan = planTableEdit(NLDOC, nlRows, NLDOC.indexOf('c'), 'insertRowBelow')!
    expect(apply(NLDOC, plan.changes)).toBe('> a | b\n> --- | ---\n> c | d\n> | | |')
  })
})

describe('顶层无边界行插列（基线缺陷，#296 审查轮顺带修复）', () => {
  it('无左边界管道的行上左插列：产出带边界的新空列，列数实际增加', () => {
    const doc = 'a | b\n--- | ---\nc | d'
    const rows = rowsOf(doc, [0, 1, 2], ['header', 'delimiter', 'row'])
    const plan = planTableEdit(doc, rows, 0, 'insertColumnLeft')!
    expect(apply(doc, plan.changes)).toBe('| |a | b\n| --- |--- | ---\n| |c | d')
  })
})

// ---- #437 表格右键簇：引用层级统一增/删一层（blockquote-table 三轮职能转移）----
// 契约：对表格全部物理行（表头/分隔/数据行）逐行独立变换（规格契约 5——
// 行前缀逐行计算，不一表一常量）；一笔事务（changes 合一）一笔撤销；
// delta=-1 时无引用前缀的行（lazy 分隔行）原样保留；光标可选——在表内
// 时按行内偏移跟随新行文本（不落前缀端点触发显形）。
describe('planTableQuoteLevel：多行统一增删引用层级（#437）', () => {
  const QDOC = '前文\n\n> | a | b |\n> | --- | --- |\n> | 1 | 2 |\n\n后文'
  const qrows = rowsOf(QDOC, [2, 3, 4], ['header', 'delimiter', 'row'], [2, 2, 2])

  it('增一层：全部物理行（含分隔行）行首补 "> "，一笔事务', () => {
    const plan = planTableQuoteLevel(QDOC, qrows, 1)!
    expect(plan.changes).toHaveLength(3)
    expect(apply(QDOC, plan.changes))
      .toBe('前文\n\n> > | a | b |\n> > | --- | --- |\n> > | 1 | 2 |\n\n后文')
  })

  it('减一层：全部物理行剥一层 "> "（含分隔行），表外文本逐字节不变', () => {
    const deep = '> > | a | b |\n> > | --- | --- |\n> > | 1 | 2 |'
    const rows = rowsOf(deep, [0, 1, 2], ['header', 'delimiter', 'row'], [4, 4, 4])
    const plan = planTableQuoteLevel(deep, rows, -1)!
    expect(apply(deep, plan.changes))
      .toBe('> | a | b |\n> | --- | --- |\n> | 1 | 2 |')
  })

  it('减到顶层：单层引用表减一层成为顶层表（quoteDepth 0 合法落点）', () => {
    const plan = planTableQuoteLevel(QDOC, qrows, -1)!
    expect(apply(QDOC, plan.changes))
      .toBe('前文\n\n| a | b |\n| --- | --- |\n| 1 | 2 |\n\n后文')
  })

  it('顶层表（0 层）减一层：无变更返回 null（enable 由菜单谓词置灰）', () => {
    const top = '| a | b |\n| --- | --- |\n| 1 | 2 |'
    const rows = rowsOf(top, [0, 1, 2], ['header', 'delimiter', 'row'])
    expect(planTableQuoteLevel(top, rows, -1)).toBeNull()
  })

  it('顶层表增一层：全部行补 "> " 成为单层引用表（0 层也可加）', () => {
    const top = '| a | b |\n| --- | --- |\n| 1 | 2 |'
    const rows = rowsOf(top, [0, 1, 2], ['header', 'delimiter', 'row'])
    const plan = planTableQuoteLevel(top, rows, 1)!
    expect(apply(top, plan.changes))
      .toBe('> | a | b |\n> | --- | --- |\n> | 1 | 2 |')
  })

  it('lazy 分隔行（无前缀）减一层豁免：原样保留，其余行照减（契约 5 逐行独立）', () => {
    const lazy = '> | a | b |\n| --- | --- |\n> | 1 | 2 |'
    const rows = rowsOf(lazy, [0, 1, 2], ['header', 'delimiter', 'row'], [2, 0, 2])
    const plan = planTableQuoteLevel(lazy, rows, -1)!
    expect(apply(lazy, plan.changes)).toBe('| a | b |\n| --- | --- |\n| 1 | 2 |')
  })

  it('lazy 分隔行增一层：同样补 "> "（不再 lazy，层级判定只看内容行不受影响）', () => {
    const lazy = '> | a | b |\n| --- | --- |\n> | 1 | 2 |'
    const rows = rowsOf(lazy, [0, 1, 2], ['header', 'delimiter', 'row'], [2, 0, 2])
    const plan = planTableQuoteLevel(lazy, rows, 1)!
    expect(apply(lazy, plan.changes))
      .toBe('> > | a | b |\n> | --- | --- |\n> > | 1 | 2 |')
  })

  it('引用内列表容器（> - 前缀）：增层在行首补一层引用，列表标记随内容右移', () => {
    const ql = '> - | a | b |\n>   | --- | --- |\n>   | 1 | 2 |'
    const rows = rowsOf(ql, [0, 1, 2], ['header', 'delimiter', 'row'], [4, 4, 4])
    const plan = planTableQuoteLevel(ql, rows, 1)!
    expect(apply(ql, plan.changes))
      .toBe('> > - | a | b |\n> >   | --- | --- |\n> >   | 1 | 2 |')
    const back = planTableQuoteLevel(apply(ql, plan.changes),
      rowsOf(apply(ql, plan.changes), [0, 1, 2], ['header', 'delimiter', 'row'], [6, 6, 6]), -1)!
    expect(apply(apply(ql, plan.changes), back.changes)).toBe(ql)
  })

  it('层级残缺行（某行少一层）：逐行独立运算照常执行（残缺表 enable 由菜单置灰，不做猜测修复）', () => {
    const ragged = '> | a | b |\n> | --- | --- |\n| 1 | 2 |'
    const rows = rowsOf(ragged, [0, 1, 2], ['header', 'delimiter', 'row'], [2, 2, 0])
    const plan = planTableQuoteLevel(ragged, rows, 1)!
    expect(apply(ragged, plan.changes))
      .toBe('> > | a | b |\n> > | --- | --- |\n> | 1 | 2 |')
  })

  it('紧贴形态（>> 无空格）：减一层剥首个 ">"，不吞第二个引用符', () => {
    const tight = '>>| a | b |\n>>| --- | --- |\n>>| 1 | 2 |'
    const rows = rowsOf(tight, [0, 1, 2], ['header', 'delimiter', 'row'], [1, 1, 1])
    const plan = planTableQuoteLevel(tight, rows, -1)!
    expect(apply(tight, plan.changes)).toBe('>| a | b |\n>| --- | --- |\n>| 1 | 2 |')
  })

  it('cursor 在表内：selection 按行内偏移跟随新行文本（不落前缀端点）', () => {
    const cursor = QDOC.indexOf('1') // 数据行格内容内
    const plan = planTableQuoteLevel(QDOC, qrows, 1, cursor)!
    // 数据行前方表头/分隔行各 +2、本行 +2——期望从变换后文本独立推导
    expect(plan.selection).toBe(cursor + 6)
    const back = planTableQuoteLevel(QDOC, qrows, -1, cursor)!
    expect(back.selection).toBe(cursor - 6)
  })

  it('cursor 在非首行：selection 须累计前方各行平移（新文档坐标契约）', () => {
    const cursor = QDOC.indexOf('1') // 数据行——前方表头/分隔行各 +2
    const plan = planTableQuoteLevel(QDOC, qrows, 1, cursor)!
    const after = apply(QDOC, plan.changes)
    expect(after).toBe('前文\n\n> > | a | b |\n> > | --- | --- |\n> > | 1 | 2 |\n\n后文')
    // 光标跟随原内容：期望值从变换后文本独立推导（前方 4 + 本行 2 = cursor + 6）
    expect(plan.selection).toBe(after.indexOf('1'))
  })

  it('cursor 在 lazy 分隔行（减层豁免行）：selection 同样按前方平移映射', () => {
    const lazy = '> | a | b |\n| --- | --- |\n> | 1 | 2 |'
    const rows = rowsOf(lazy, [0, 1, 2], ['header', 'delimiter', 'row'], [2, 0, 2])
    const cursor = lazy.indexOf('---') // 分隔行——本行无前缀豁免不变
    const plan = planTableQuoteLevel(lazy, rows, -1, cursor)!
    expect(apply(lazy, plan.changes)).toBe('| a | b |\n| --- | --- |\n| 1 | 2 |')
    // 表头行 -2、分隔行不变：新文档中 cursor 应平移 -2（旧行首坐标陷阱）
    expect(plan.selection).toBe(cursor - 2)
  })

  it('cursor 在表外/未提供：不给 selection 时由上层走默认映射（本层返回 blockFrom 兜底）', () => {
    const outside = QDOC.indexOf('前文')
    const plan = planTableQuoteLevel(QDOC, qrows, 1, outside)!
    expect(typeof plan.selection).toBe('number')
    expect(planTableQuoteLevel(QDOC, qrows, 1)!.selection).toBeGreaterThanOrEqual(0)
  })

  it('空 rows 或非表行集：返回 null 零变更', () => {
    expect(planTableQuoteLevel(QDOC, [], 1)).toBeNull()
    const notTable = rowsOf('普通段落\n另一行', [0, 1], ['row', 'row'])
    expect(planTableQuoteLevel('普通段落\n另一行', notTable, -1)).toBeNull()
  })
})
