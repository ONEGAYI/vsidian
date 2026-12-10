// 表格绘制 CSS 契约：真实宿主的 computed style 与命中测试验证实际呈现，
// 此处钉住对应源规则，防止样式表被误删或只剩 DOM 类名而集成探针失效。
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { cssRuleExact } from './cssContract'

const css = readFileSync(path.resolve(process.cwd(), 'src/webview/main.css'), 'utf8')
const anchoredReadingTable = '#app .vsidian-view-reading table[data-vsidian-table-from]'
const readingTableHeader = `:where(${anchoredReadingTable} > thead > tr > th)`

function rule(selector: string, declaration?: RegExp): string {
  const blocks = css.match(/[^{}]+\{[^{}]*\}/g) ?? []
  const found = blocks.filter((block) => block.split('{')[0]?.trim().endsWith(selector) &&
    (declaration === undefined || declaration.test(block.split('{')[1] ?? '')))
  expect(found, `CSS 规则 ${selector} 应唯一存在`).toHaveLength(1)
  return found[0]!
}

describe('表格网格与选中轮廓 CSS 契约（#42/#43）', () => {
  it('独立与容器内的阅读表格共用合并边框和格内留白', () => {
    const table = rule(`:where(${anchoredReadingTable})`)
    expect(table).toMatch(/border-collapse:\s*collapse/)
    expect(table).toContain('#app .vsidian-view-reading .vsidian-reading-table table,')
    expect(table.split('{')[1]).not.toMatch(/(?:display|max-width|overflow-x):/)
    const cells = rule(`:where(${anchoredReadingTable} > :is(thead, tbody) > tr > :is(th, td))`)
    expect(cells).toContain('#app .vsidian-view-reading .vsidian-reading-table :is(th, td),')
    expect(cells).toMatch(/border:\s*1px solid var\(--vscode-panel-border, rgba\(128, 128, 128, 0\.45\)\)/)
    expect(cells).toMatch(/padding:\s*4px 12px/)
  })

  it('阅读表头沿用 Live 主题色与底线，表格内代码继承字色；片段仍可覆盖', () => {
    const header = rule(readingTableHeader, /box-shadow:/)
    expect(header).toMatch(/box-shadow:\s*inset 0 -1px 0 var\(--vscode-panel-border/)
    const accent = rule(`:where(${anchoredReadingTable} > thead > tr > th:not(:has(table, .vsidian-reading-embed-mixed)))`)
    expect(accent).toMatch(/color:\s*var\(--vscode-symbolIcon-fieldForeground, inherit\)/)
    const code = rule(':where(#app .vsidian-view-reading) code:where(.vsidian-reading-table-code)')
    expect(code).toMatch(/color:\s*inherit/)
  })

  it('仅冻结表头使用不透明主题底色与随格移动的内嵌边线，保留片段覆盖', () => {
    const stuck = `${anchoredReadingTable} > thead.vsidian-reading-table-header-stuck`
    const header = rule(`:where(${stuck} > tr)`)
    expect(header).toContain(`:where(${stuck}),`)
    expect(header).toMatch(/background-color:\s*var\(--vscode-editor-background,\s*Canvas\)/)
    const layer = rule(`:where(${stuck})`, /position:/)
    expect(layer).toMatch(/position:\s*relative/)
    expect(layer).toMatch(/z-index:\s*1;/)
    expect(layer).toMatch(/will-change:\s*translate/)
    const cells = cssRuleExact(css, `:where(${stuck} > tr > th)`)
    expect(cells).toMatch(/box-shadow:/)
    expect(cells.match(/inset[^;]+?var\(--vscode-panel-border/g)).toHaveLength(4)
  })

  it('阅读表格按 colgroup 布局，长内容在格内折行', () => {
    const table = '#app .vsidian-view-reading table.vsidian-reading-table-planned'
    expect(rule(table)).toMatch(/table-layout:\s*fixed/)
    expect(cssRuleExact(css, `:where(${table})`)).toMatch(/width:\s*min\(100%,\s*880px\)/)
    expect(cssRuleExact(css, '#app .vsidian-view-reading .vsidian-reading-table-planned > :is(thead, tbody) > tr > :is(th, td)'))
      .toMatch(/overflow-wrap:\s*anywhere/)
  })

  it('阅读单行表格隐藏自身滚动条，使用不占正文高度的视口底栏', () => {
    expect(rule('table.vsidian-reading-table-single-line')).toMatch(/scrollbar-width:\s*none/)
    expect(rule('table.vsidian-reading-table-single-line::-webkit-scrollbar')).toMatch(/display:\s*none/)
    const bar = rule('.vsidian-main > .vsidian-reading-scrollbar')
    expect(bar).toMatch(/overflow-x:\s*scroll/)
    expect(bar).toMatch(/margin-top:\s*-12px/)
    expect(rule('.vsidian-reading-scrollbar::-webkit-scrollbar-thumb')).toMatch(/var\(--vscode-scrollbarSlider-background/)
  })

  it('网格行按列宽计划绘制（内容比例分配），等分仅为缺省回退', () => {
    const row = rule('.vsidian-table-grid-row')
    expect(row).toMatch(/display:\s*grid/)
    // #142：优先消费行装饰内联的列宽计划（minmax 保底 + fr 占比）；
    // 计划缺失时（源码降级等）回退列数等分——等分不得再成为唯一列宽来源
    expect(row).toMatch(
      /grid-template-columns:\s*var\(--vsidian-table-col-widths,\s*repeat\(var\(--vsidian-table-columns\),\s*minmax\(0,\s*1fr\)\)\)/,
    )
    const cell = rule('.vsidian-table-grid-row > .cm-widgetBuffer + .vsidian-table-grid-cell')
    expect(cell).toMatch(/border:\s*1px solid var\(--vscode-panel-border/)
    expect(cell).toMatch(/padding:\s*4px calc\(10px \+ 1ch\)/)
    expect(cell).toMatch(/white-space:\s*pre-wrap/)
    expect(cell).not.toMatch(/display:\s*none/)
  })

  it('源码隔离保留文字映射，不随字形或继承字距额外占宽', () => {
    const formatting = rule('#app .cm-editor .vsidian-table-grid-padding')
    expect(formatting).toMatch(/display:\s*inline-block;/)
    expect(formatting).toMatch(/inline-size:\s*0;/)
    expect(formatting).toMatch(/overflow:\s*clip;/)
    expect(formatting).not.toMatch(/font-size:\s*0/)
  })

  it('格位外的行级子元素不参与 grid 放置（#150 视觉保障）', () => {
    // 格内 widget 与其 cm-widgetBuffer 嵌套在 cell span 内（DOM 结构由
    // tableCellWidget.test.ts 钉住）；行级残留的管道/测量缓冲/分隔符必须
    // 从绘制层排除，grid 自动放置只认 cell span，格位不再错乱。
    const hidden = rule('.vsidian-table-grid-delimiter', /display:\s*none/)
    expect(hidden).toContain('.vsidian-table-grid-row > .vsidian-table-pipe')
    expect(hidden).toContain('.vsidian-table-grid-row > .cm-widgetBuffer')
  })

  it('前缀隐藏 mark 与 replace 空占位不占格位（#296 引用表格断裂）', () => {
    // 两条通道把容器前缀排除出 grid 放置：
    // 1) vsidian-table-prefix mark（QuoteMark/ListMark 的 replace 区与
    //    管道前裸空隙统一包住）
    // 2) CM6 对行首 replace 固有产出的 <span contenteditable="false"> 空
    //    占位（隔离实验证实与 mark 无关、无法从发射侧消除），grid 下会
    //    抢占第一格位——真机一表拆两块/错位/列序颠倒的根因
    const hidden = rule('.vsidian-table-grid-delimiter', /display:\s*none/)
    expect(hidden).toContain('.vsidian-table-grid-row .vsidian-table-prefix')
    expect(hidden).toContain(
      '.vsidian-table-grid-row > span[contenteditable="false"]:not([class])')
  })

  it('网格行恢复引用竖条与内容缩进（不再整体抹平）', () => {
    // .vsidian-table-grid-row 的通用规则不得声明 padding/box-shadow 去覆盖
    // 引用行类（.vsidian-quote-line 的 inset 竖条 + 0.9em 内容距）；
    // 引用内表格须与普通引用行同观感（竖条与网格并存）。断言只查声明区
    // （规则头注释会提到被删声明的历史，不能被误当回归）
    const row = rule('.vsidian-table-grid-row')
    const decls = row.split('{')[1] ?? ''
    expect(decls).not.toMatch(/padding:\s*0/)
    expect(decls).not.toMatch(/box-shadow:\s*none/)
    const quoteBar = rule('.vsidian-table-grid-row.vsidian-quote-line')
    expect(quoteBar).toMatch(/box-shadow:\s*inset 3px 0 0 var\(--vsidian-quote-bar-color\)/)
    expect(quoteBar).toMatch(/padding-left:\s*calc\(0\.9em \+ 3px\)/)
  })

  it('转义管道反斜杠默认隐藏、光标行浅色显形（Obsidian 对齐）', () => {
    // 默认隐藏：渲染为 |，所见即渲染结果
    expect(rule('.vsidian-table-escaped-pipe', /display:\s*none/)).toContain('display: none')
    // 光标/选区触及该行时换挂显形类：恢复文本流 + 正文前景低混入浅色
    // （口径同 .vsidian-block-id：color-mix 跟随明暗主题与自定义字体色）
    const reveal = rule('.vsidian-table-escaped-pipe-reveal')
    expect(reveal).toMatch(/display:\s*inline/)
    expect(reveal).toMatch(
      /color:\s*color-mix\(in srgb, var\(--vscode-editor-foreground, #[0-9a-fA-F]{6}\) 4[0-9]%, transparent\)/,
    )
  })

  it('GFM 列对齐三态规则齐全（应用到该列全部单元格，空格占位同构）', () => {
    expect(rule('#app .cm-editor .cm-scroller .vsidian-table-grid-align-left', /text-align/))
      .toMatch(/text-align:\s*left/)
    expect(rule('#app .cm-editor .cm-scroller .vsidian-table-grid-align-center', /text-align/))
      .toMatch(/text-align:\s*center/)
    expect(rule('#app .cm-editor .cm-scroller .vsidian-table-grid-align-right', /text-align/))
      .toMatch(/text-align:\s*right/)
  })

  it('选中行外框及行列浅色高亮保留主题焦点色', () => {
    const row = rule('.vsidian-table-grid-row.vsidian-table-row-selected')
    expect(row).toMatch(/outline:\s*2px solid var\(--vscode-focusBorder/)
    expect(row).toMatch(/border-radius:\s*6px/)
    const fill = rule('.vsidian-table-grid-row > .vsidian-table-grid-cell.vsidian-table-column-selected', /background:/)
    expect(fill).toMatch(/background:\s*color-mix\(in srgb,\s*var\(--vscode-focusBorder/)
  })

  it('选中列两侧与首末端闭合为 2px 外轮廓', () => {
    const column = rule('.vsidian-table-grid-row > .vsidian-table-grid-cell.vsidian-table-column-selected', /border-left:/)
    expect(column).toMatch(/border-left:\s*2px solid var\(--vscode-focusBorder/)
    expect(column).toMatch(/border-right:\s*2px solid var\(--vscode-focusBorder/)
    expect(rule('.vsidian-table-grid-row > .vsidian-table-grid-cell.vsidian-table-column-first'))
      .toMatch(/border-top:\s*2px solid var\(--vscode-focusBorder/)
    expect(rule('.vsidian-table-grid-row > .vsidian-table-grid-cell.vsidian-table-column-last'))
      .toMatch(/border-bottom:\s*2px solid var\(--vscode-focusBorder/)
  })

  it('抓手悬停时绘制出来', () => {
    expect(rule('.vsidian-table-controls button.vsidian-table-control-hover'))
      .toMatch(/opacity:\s*1/)
  })
})

describe('表格行背景透明契约（#213）', () => {
  it('数据行/分隔行背景走独立公开变量且默认透明（行级规则不再引共享表底变量）', () => {
    // 行级规则对表头/分隔/数据行通用；改走 --vsidian-table-row-background 后
    // 数据行与分隔行透明到编辑器背景（向阅读侧 td 对齐）
    const line = rule('.vsidian-table-line')
    expect(line).toMatch(/background-color:\s*var\(--vsidian-table-row-background,\s*transparent\)/)
    expect(line).not.toMatch(/--vsidian-table-background/)
  })

  it('行背景变量定义于 #app 层且默认 transparent，全文件定义唯一', () => {
    // 定义点参考 --vsidian-table-background 的 #app 层模式（无 Obsidian
    // 单一对应变量，不接别名桥；exact 取 #app 本体避免亮色分支干扰）
    const app = cssRuleExact(css, '#app')
    expect(app).toMatch(/--vsidian-table-row-background:\s*transparent;/)
    const defs = css.match(/--vsidian-table-row-background:\s*[^;]+;/g) ?? []
    expect(defs).toHaveLength(1)
  })

  it('表头保留：live 表头格与阅读 th 底色仍走共享变量 --vsidian-table-background', () => {
    const headerCell = rule(
      '.vsidian-table-grid-row.vsidian-table-header-line > .vsidian-table-grid-cell',
      /background:/,
    )
    expect(headerCell).toMatch(/background:\s*var\(--vsidian-table-background/)
    const readingTh = rule(readingTableHeader, /background-color:/)
    expect(readingTh).toContain('#app .vsidian-view-reading .vsidian-reading-table th,')
    expect(readingTh).toMatch(/background-color:\s*var\(--vsidian-table-background/)
    // 阅读 td 无背景（透明）。
    const readingTd = rule('#app .vsidian-view-reading .vsidian-reading-table td')
    expect(readingTd).toMatch(/font-family:\s*var\(--vscode-editor-font-family/)
    expect(readingTd).not.toMatch(/background/)
  })
})
