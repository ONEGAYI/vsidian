// 集成测试 fixture 单一事实源（工单 #15 抽取）：生成临时工作区全部样例文档。
// runTest.mjs（开发模式加载）与 runInstalled.mjs（VSIX 安装态回归）共用，
// 两条路径跑同一套 fixture，保证安装态与开发态断言的是同一组文档。
import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { buildMultiPageColorPdf, buildTextLinkPdf, buildThreePageColorPdf } from '../pdfSample.mjs'
import path from 'node:path'

const LF_DOC = '中文编辑测试\n\n包含 emoji：🎉 与组合 emoji 👨‍👩‍👧‍👦\n\n- 列表项一\n- 列表项二\n'
const CRLF_DOC = '标题一\r\n正文 A 行\r\n正文 B 行\r\n'
const SPLIT_DOC = 'split 起始行\n'
const UNDO_DOC = ['撤销链路第一行', ...Array.from({ length: 100 }, (_, i) => `远处正文 ${i + 1}`), ''].join('\n')
const UNDO2_DOC = '全局命令撤销甲行\n全局命令撤销乙行\n'
const UNDO3_DOC = '撤销守卫甲行\n撤销守卫乙行\n'
const UNDO4_DOC = '撤销竞态甲行\n撤销竞态乙行\n'
const ACKORDER_DOC = '顺序观测起始行\n顺序观测第二行\n'
const RESYNC_DOC = '重同步起始内容\n重同步第二段\n'
const IME_ESC_DOC = 'A文B\n'
// #656（T05）Callout 转换：菜单路径的宿主一步撤销/重做（LF）与 CRLF
// 行尾保持（独立样本——#123 教训：共用样本会被早期用例修改保存）
const CALLOUT_PLAN_DOC = '转换首段甲\n转换首段乙\n\n结尾段\n'
const CALLOUT_PLAN_CRLF_DOC = 'CRLF 转换甲行\r\nCRLF 转换乙行\r\n'
// #123 符号输入辅助：单行正文（IME 钩子的候选写在首行行尾）；行内代码
// 口径由 unit/browser 两层覆盖，不在集成侧设样本
const SYMBOL_INPUT_DOC = '符号输入正文段\n'
// #124 选区包裹：跨段样本（两段 + 空行；真实 DOM 输入驱动选区替换链路）
const SYMBOL_WRAP_DOC = '包裹段甲\n\n包裹段乙\n'
// #124 CRLF 独立样本（同 #123 教训：共用样本会被早期用例修改保存）
const SYMBOL_WRAP_CRLF_DOC = '包裹标题段\r\n包裹正文段\r\n'
// #125 Tab 越界：正文粗体行 + 格内围栏表格（纯导航零写回，断言全程
// 字节不变；表格覆盖「格内先越界后切格」优先级链。空行不可省——GFM
// 表格不能中断段落，紧贴段落时整块退化为 Paragraph、切格链无从验证）
const SYMBOL_TAB_DOC = '**越界正文**段\n\n| 甲 | **格内** |\n| --- | --- |\n| 一 | 二 |\n'
// #125 CRLF 独立样本（webview LF 坐标换算下的零写回与字节保持）
const SYMBOL_TAB_CRLF_DOC = '**CRLF 越界**段\r\n正文行\r\n'
const CONFLICT_DOC = '第一段原文甲\n第二段原文乙\n'
const SPLIT_CONFLICT_DOC = '分裂测试行一\n分裂测试行二\n'
const HEADING_DOC = '# 顶部一级标题\n普通段落第一行内容\n普通段落第二行内容\n## 中部二级标题\n另一段普通内容结尾\n'
// T01（#621）PDF 导出样本：中文标题/列表/表格与多页正文（首中末段与
// 固定输入断言载体；尾部 ASCII 标记规避 ToUnicode 部首码位归一问题）
const PDF_EXPORT_DOC = (() => {
  const lines = [
    '# 中文导出样例标题',
    '',
    '首段：PDF 导出链路验证文档，包含标题、列表、表格与多页正文。',
    '',
    '## 特性清单',
    '',
    '- 列表项甲：中文标题渲染',
    '- 列表项乙：表格与列表混排',
    '- 列表项丙：多页分页正确性',
    '',
    '## 对照表格',
    '',
    '| 项目 | 值 |',
    '| --- | --- |',
    '| 纸张 | A4 |',
    '| 引擎 | 已安装浏览器 |',
    '',
  ]
  for (let i = 1; i <= 60; i++) {
    lines.push(`第 ${i} 段：正文填充行，用于产生多页分页——导出验收要求首、中、末段均有真实正文。`, '')
  }
  lines.push('末段标记：PDF-EXPORT-TAIL-MARKER，分页后应完整保留。')
  return lines.join('\n')
})()
// #423 阅读宽松换行样例：首段三行两处单换行（严格态拼回同段、宽松态逐行）；
// 次段行尾双空格显式硬换行（两种形态恒 1 br，显式标记不随设置变化的对照）
const READING_BREAKS_DOC =
  '# 宽松换行标题\n\n段一甲\n段一乙\n段一丙\n\n显式换行行尾  \n第二行\n\n结尾独立段\n'
// #32 排版对照：标题/正文/列表/引用/表格齐全（两模式基础排版一致性断言载体）
const TYPOGRAPHY_DOC = [
  '# 排版对照标题',
  '',
  '普通段落正文，两模式基础排版对照载体。',
  '',
  '## 二级标题',
  '',
  '- 列表项甲',
  '- 列表项乙',
  '',
  '> 引用块内容，用于引用排版对照。',
  '',
  '| 列一 | 列二 |',
  '| --- | --- |',
  '| 甲格 | 乙格 |',
  '',
  '结尾段落。',
  '',
].join('\n')
// #6 模式切换：标题/段落/任务列表/代码围栏（围栏内含伪语法）
const MODE_DOC = [
  '# 模式切换标题一',
  '',
  '第一段普通文本，包含中文与 emoji 🎉。',
  '',
  '## 中部二级标题',
  '',
  '- 普通列表项',
  '- [ ] 未完成任务',
  '- [x] 已完成任务',
  '',
  '```code',
  '代码块内容（含 # 伪标题 与 - [ ] 伪任务）',
  '```',
  '',
  '结尾段落。',
  '',
].join('\n')
// 视口重载回归：真实观测夹具的表格、公式与 Mermaid 组合使相同像素高度
// 在 webview 重建前后对应不同源码行。固定文本见同目录资产。
const VIEWPORT_MERMAID_DOC = readFileSync(new URL('./viewport-mermaid.md', import.meta.url), 'utf8')
// #6 锚点恢复：无特殊语法的多段落（块边界清晰）
const MODE_ANCHOR_DOC = '模式锚点第一段文字\n\n中间段落文本\n\n最后段落结束\n'
// #8 双模式显示一致性样例：覆盖标题/粗斜体/列表/任务/引用/行内代码/围栏/
// frontmatter/水平线 + 代码内伪语法 + 未定义脚注、原始 HTML
const SYNTAX_DOC = [
  '---',
  'title: 语法样例',
  '# frontmatter 内伪标题',
  '---',
  '',
  '# 一级标题',
  '',
  '正文有 **加粗**、*斜体* 与 `行内代码`，还有转义 \\*不斜体\\*。',
  '',
  '## 二级标题',
  '',
  '- 普通列表项',
  '- [ ] 未完成任务',
  '- [x] 已完成任务',
  '',
  '> 引用第一行',
  '> 引用内 **粗体**',
  '',
  '行内注释 <!-- 注释文字 --> 淡化呈现。',
  '',
  '1. 有序项一',
  '2. 有序项二',
  '',
  '```js',
  'const x = 1 // # 伪标题 与 [[伪双链]] 与 - [ ] 伪任务',
  '```',
  '',
  '主题行',
  '===',
  '',
  '---',
  '',
  '未定义引用样例：脚注 [^1] 文本。',
  '',
  '<script>alert(1)</script> 与 <b>原始 HTML</b>',
  '',
  '结尾段落。',
  '',
].join('\n')
// #12 表格单元格编辑：转义管道、代码内管道、GFM 对齐全样例
const TABLE_DOC = [
  '# 表格样例',
  '',
  '| 名字 | 数量 | 备注 |',
  '| --- | :---: | ---: |',
  '| 苹果 | 3 | 甲 |',
  '| `x|y` | 4 | 乙\\|丙 |',
  '',
  '结尾段落。',
  '',
].join('\n')
// #296 引用块内表格样例：单层引用网格 + lazy 分隔行 + 多层引用
const BLOCKQUOTE_TABLE_DOC = [
  '# 引用块内表格样例',
  '',
  '> | 名字 | 数量 |',
  '> | --- | --- |',
  '> | 苹果 | 3 |',
  '',
  '> | 甲 | 乙 |',
  '| --- | --- |',
  '> | 1 | 2 |',
  '',
  '> > | 层级 | 深度 |',
  '> > | --- | --- |',
  '> > | 外层 | 2 |',
  '',
  '结尾段落。',
  '',
].join('\n')
const TABLE42_EMPTY_DOC = '| A | B |\n| --- | --- |\n| | 空 |\n'
// #13 表格导航/结构操作样例：表格前后有段落（区域不变断言），含对齐、
// 行内代码管道与转义管道
const TABLE13_DOC = [
  '前导段落甲。',
  '',
  '| 名字 | 数量 |',
  '| --- | :---: |',
  '| 苹果 | 3 |',
  '| `x|y` | 4 |',
  '',
  '结尾段落乙。',
  '',
].join('\n')
const TABLE43_CRLF_DOC = TABLE13_DOC.replace(/\n/g, '\r\n')
const TABLE_CREATE_CRLF_DOC = '左文右文\r\n尾段\r\n'
// #8 大围栏细分样例：120 行围栏（超过 FENCE_CHUNK_LINES=60，切为 3 片）
const FENCE_CHUNK_DOC = (() => {
  const out = ['# 大围栏样例', '', '```text']
  for (let i = 1; i <= 120; i++) {
    out.push(`围栏内第 ${i} 行：大围栏细分挂载样本文本。`)
  }
  out.push('```', '', '结尾段。', '')
  return out.join('\n')
})()
// #79 代码块卡片样例：js/text/裸围栏/未知语言各一块 + mermaid（排除）+
// 缩进代码（不套卡片）——卡片头部计数 4 的断言载体
const CODE_CARD_DOC = [
  '# 代码块卡片样例',
  '',
  '```js',
  'const a = 1;',
  'function hi() {',
  '  return a + 1;',
  '}',
  '```',
  '',
  '```text',
  'hello',
  '```',
  '',
  '```',
  '裸围栏内容',
  '```',
  '',
  '```zzz',
  '未知语言内容',
  '```',
  '',
  '```mermaid',
  'graph TD',
  'A-->B',
  '```',
  '',
  '    缩进代码一行',
  '',
  '结尾段落。',
  '',
].join('\n')
// #389 新语言绘制样例：独立文件避免既有代码卡片数量/行号断言漂移。
const CODE_LANGUAGE_PAINT_DOC = [
  'Language paint.', '',
  '```Shell title=paint', 'pnpm run build --filter "$PAINT_DIR"', '```', '',
  '```TCL title=paint', 'set message "quoted Tcl paint"', '```', '',
  '```VHD', 'entity PaintChip is', 'end entity;', '```', '',
  '```properties', '[paint_section]', 'color=blue', '```', '',
  '```patch', '-removed_paint', '+added_paint', '```', '',
  '  ```C++ & diff', '  -int count = 127;', '  +int count = 256;', '  ```', '',
  '```ngspice', '.param paint_gain=2', '```', '',
  '```mk', 'all:', '\t@echo "make recipe paint"', '```', '',
  '```php', '$label = "plain PHP paint";', '```', '',
  '```gql', 'query PaintChip { chip { id } }', '```', '',
  'Language paint tail.',
].join('\n')
const CODE_LANGUAGE_CHUNK_DOC = [
  'Cross-chunk paint.', '',
  '```kotlin', '/* paint_open',
  ...Array.from({ length: 63 }, (_, i) => `comment filler ${i + 2}`),
  'paint_comment_after_sixty', '*/', 'val after = 7', '```', '',
  '```toml', 'message = """paint_open',
  ...Array.from({ length: 63 }, (_, i) => `string filler ${i + 2}`),
  'paint_string_after_sixty', '"""', '```', '',
  ...Array.from({ length: 160 }, (_, i) => `Distant paragraph ${i}.\n`),
  'far_remount_anchor',
].join('\n')
// #9 任务勾选样例：含重复任务行（定位安全验证）与已勾选项
const TASK_DOC = [
  '# 任务清单标题',
  '',
  '- [ ] 未完成任务甲',
  '- [ ] 未完成任务甲',
  '- [x] 已完成任务',
  '',
  '结尾段落。',
  '',
].join('\n')
// #10 链接样例：中文/空格目录（%20 编码形态——CommonMark 无尖括号目标
// 不允许裸空格）、无扩展名目标、危险 scheme、自动链接与本地图片
// #199 rename 引用改写样例：目标文档被根目录/子目录引用者以三种边型引用
// （短名双链 / 显式路径 mdlink / 带标题锚与别名双链 / 子目录上行双链）+
// 附件引用 + 被移动文档自身出链（改写、撤销、未保存保护与跨根断言载体）
const RENAME_REF_A_DOC = [
  '# 改名引用甲',
  '',
  '见 [[改名目标]] 与 [同目标](./改名目标.md)。',
  '',
  '带锚 [[改名目标#深处小节|别名]]。',
  '',
  '附件 ![图](assets/rename-pic.png)。',
  '',
].join('\n')
const RENAME_REF_B_DOC = [
  '# 改名引用乙',
  '',
  '上行 [[../改名目标]]。',
  '',
].join('\n')
const RENAME_MOVED_DOC = [
  '# 移动自测',
  '',
  '见 [[改名目标]] 与 [子文档](notes/rename-note.md)。',
  '',
].join('\n')
const RENAME_NOTE_DOC = [
  '# 子文档',
  '',
].join('\n')
const RENAME_TARGET_DOC_WITH_ANCHOR = [
  '# 改名目标',
  '',
  '## 深处小节',
  '',
  '小节内容。',
  '',
].join('\n')
// #269/#276 连续 rename：独立文档组，前序 #199 的 dirty 装载实例与外部
// 归位过程不能成为本用例的起始内容或索引候选。
const RENAME_CHAIN_REF_A_DOC = [
  '# 链式引用甲',
  '',
  '见 [[链式目标]] 与 [同目标](./链式目标.md)。',
  '',
  '带锚 [[链式目标#深处小节|别名]]。',
  '',
].join('\n')
const RENAME_CHAIN_REF_B_DOC = [
  '# 链式引用乙',
  '',
  '上行 [[../链式目标]]。',
  '',
].join('\n')
const RENAME_CHAIN_TARGET_DOC = [
  '# 链式目标',
  '',
  '## 深处小节',
  '',
  '小节内容。',
  '',
].join('\n')
// #200 目录/批量移动样例：目录（含嵌套层与被引用附件）+ 外部引用者 +
// 目录内互链与上行出链（目录 rename/move、批量合并反馈的断言载体）
const DIR_INNER_A_DOC = [
  '# 互链甲',
  '',
  '互链 [[inner-b]] 与上行 [[../c-out]]。',
  '',
].join('\n')
const DIR_INNER_B_DOC = [
  '# 互链乙',
  '',
].join('\n')
const DIR_INNER_C_DOC = [
  '# 嵌套丙',
  '',
].join('\n')
const DIR_OUTSIDE_C_DOC = [
  '# 目录外目标',
  '',
].join('\n')
const DIR_REF_DOC = [
  '# 目录引用者',
  '',
  '外部 [[dir-move/inner-a]]、[乙](dir-move/inner-b.md) 与 [丙](dir-move/deep/inner-c.md)。',
  '',
  '附件 ![图](dir-move/dir-pic.png)。',
  '',
].join('\n')
// #200 多文件同批 rename 专属样例：与 #199 漂移保护用例共享文档会踩其
// finally 泄漏的 dirty buffer 与覆盖层滞留（#199 已知边界——编辑即自愈，
// 跨用例不自愈），独立文档组保证同批改写断言不受前序用例污染
const BATCH_TARGET_DOC = [
  '# 批目标',
  '',
  '## 深处小节',
  '',
  '小节内容。',
  '',
].join('\n')
const BATCH_REF_A_DOC = [
  '# 批引用甲',
  '',
  '见 [[批目标]] 与 [同目标](./批目标.md)。',
  '',
  '带锚 [[批目标#深处小节|别名]]。',
  '',
  '附件 ![图](assets/batch-pic.png)。',
  '',
].join('\n')
const BATCH_REF_B_DOC = [
  '# 批引用乙',
  '',
  '上行 [[../批目标]]。',
  '',
].join('\n')
const BATCH_MOVED_DOC = [
  '# 批移动自测',
  '',
  '见 [[批目标]]。',
  '',
].join('\n')

// #197 反链样例：目标文档被两个引用者以三种边型引用（wikilink 短名 /
// mdlink 显式路径 / wikilink 带标题锚）——反链面板与跳转的断言载体。
// 目标文档的反链期望（sortEdges 序：来源路径 → 区间）：
//   backlinks-a.md: [[反链目标]]、[同目标](./反链目标.md)、[[反链目标#深处小节]]
//   backlinks-b.md: [[反链目标]]
const BACKLINKS_SOURCE_A_DOC = [
  '# 反链引用者甲',
  '',
  '见 [[反链目标]] 与 [同目标](./反链目标.md)。',
  '',
  '第二段引用 [[反链目标#深处小节]]。',
  '',
].join('\n')
const BACKLINKS_SOURCE_B_DOC = [
  '# 反链引用者乙',
  '',
  '上行引用 [[反链目标]]。',
  '',
].join('\n')
const BACKLINKS_TARGET_DOC = [
  '# 反链目标',
  '',
  '开篇段落。',
  '',
  '## 深处小节',
  '',
  '小节内容。',
  '',
].join('\n')

// 出链面板样例（出链面板批次）：源文档覆盖命中（普通/带锚点）、断链与
// 外链四形态——出链面板条目序与锚点跳转的断言载体。
// 出链期望（resolved 优先 → 显示名码位 → 区间；外链不进面板）：
//   出链普通目标（resolved）、出链锚点目标（resolved，anchor=深处小节）、
//   不存在的出链目标（断链，display 用原文）
const OUTLINKS_SOURCE_DOC = [
  '# 出链源',
  '',
  '锚点引用 [[出链锚点目标#深处小节]] 与普通引用 [[出链普通目标]]。',
  '断链 [[不存在的出链目标]] 与外链 [外部](https://example.com)。',
  '',
].join('\n')
const OUTLINKS_ANCHOR_DOC = [
  '# 锚点目标',
  '',
  '## 深处小节',
  '',
  '深处正文。',
  '',
].join('\n')
const OUTLINKS_PLAIN_DOC = [
  '# 普通目标',
  '',
  '正文。',
  '',
].join('\n')

const LINKS_DOC = [
  '# 链接样例',
  '',
  '[外部链接](https://example.com/obsidian-like) 与 [本地目标](./链接目标.md)。',
  '',
  '[空格目录目标](./子%20目录/目标%20二.md) 与自动链接 <https://autolink.example.com/x>。',
  '',
  '[无扩展名目标](./无扩展名目标)（省略扩展名按 Markdown 处理）。',
  '',
  '危险：[file](file:///d:/x.md) 与 [js](javascript:alert(1))。',
  '',
  '![好图](assets/图片%20一.png)',
  '',
].join('\n')
// #10 图片样例：工作区图片（中文+空格文件名，%20 形态）与缺失图
const IMAGES_DOC = [
  '# 图片样例',
  '',
  '正常图片（中文与空格文件名）：',
  '',
  '![好图](assets/图片%20一.png)',
  '',
  '缺失图片（可重试错误态）：',
  '',
  '![缺失图](assets/不存在.png)',
  '',
  '结尾段。',
  '',
].join('\n')
// 1x1 透明 PNG（合法可解码位图，供真实 webview 装载断言）
const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII='
// #201 图片刷新：1x1 纯绿 / 1x1 纯蓝 PNG（覆盖保存后内容真实不同——
// 代次推进 + 新版本 URL 返回新内容的链路载体）
const REFRESH_GREEN_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgaGAAAAEEAIFw9selAAAAAElFTkSuQmCC'
const REFRESH_BLUE_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNgYPgPAAEDAQAIicLsAAAAAElFTkSuQmCC'
export const LARGE_DOC_LINES = 100_000

// T02（#622）PDF 导出完整阅读装配样本：长文档（首中末段 + 嵌入目标 +
// 媒体嵌入 + 本地/缺失图片 + 公式 + mermaid + 原生 HTML 媒体降级）。
// 标记用 ASCII（规避 ToUnicode 部首码位归一问题——V01 §7）。
const PDF_EXPORT_T02_DOC = (() => {
  const lines = [
    '# T02 完整装配样例',
    '',
    '首段标记：PDF-T02-HEAD-MARKER。',
    '',
    '![[pdf-export-t02-embed.md]]',
    '',
    // #010 回归钉子：带标题锚点、块锚点与别名的嵌入必须仍解析到同一
    // Markdown 目标（完整 inner 不能被当文件路径——那会让合法语法退化成
    // not-found）；自引用嵌入也须命中（path 为空 = 来源文档自身）
    '![[pdf-export-t02-embed.md#嵌入目标标题]]',
    '',
    '![[pdf-export-t02-embed.md|别名显示]]',
    '',
    '![[#T02 完整装配样例]]',
    '',
    '![[pdf-export-t02-clip.mp4]]',
    '',
    // PDF 嵌入目标：导出页按身份降级为说明 + 链接，不得误报读取失败
    // （PDF 目标不进文本解码通道——该分派修复的集成钉子）
    '![[pdf-export-t02-target.pdf]]',
    '',
    // R11 回归钉子：两端带空白的合法 inner 也必须先归一再判身份——旧实现
    // 只在含 #/| 时解析，尾随空格会混进扩展名，媒体/PDF 退回文本链并误报
    '![[ pdf-export-t02-clip.mp4 ]]',
    '',
    '![[ pdf-export-t02-target.pdf ]]',
    '',
    '![本地图](assets/pdf-t02-img.png)',
    '',
    '![缺失图](assets/pdf-t02-missing.png)',
    '',
    '块级公式：',
    '',
    '$$\\int_0^1 x^2\\,dx = \\frac{1}{3}$$',
    '',
    '```mermaid',
    'graph TD; Start-->Check; Check-->Done;',
    '```',
    '',
    '<video src="https://example.com/t02-clip.mp4"></video>',
    '',
    // T08（#659）callout 强制展开样本：`-` 收起声明的多层嵌套正文在导出
    // PDF 中必须完整可见（装配层无折叠消费方——此段钉住该契约的产物面）
    '> [!note]- 外层收起声明 PDF-T02-CALLOUT-OUTER',
    '> 外层正文标记：PDF-T02-CALLOUT-OUTER-BODY。',
    '>',
    '> > [!warning]- 中层收起声明',
    '> > 中层正文标记：PDF-T02-CALLOUT-MIDDLE-BODY。',
    '> >',
    '> > > [!bug]- 内层收起声明',
    '> > > 内层正文标记：PDF-T02-CALLOUT-INNER-BODY。',
    '',
  ]
  for (let i = 1; i <= 40; i++) {
    lines.push(`填充段 ${i}：T02 长文档正文行，产生多页分页。`, '')
  }
  lines.push('末段标记：PDF-T02-TAIL-MARKER。')
  return lines.join('\n')
})()
// T02 嵌入目标：标题 + 正文（用例注入未保存修改后断言进入 PDF）
const PDF_EXPORT_T02_EMBED_DOC = [
  '## 嵌入目标标题',
  '',
  '嵌入目标预置正文（EMBED-BASE-TEXT）。',
  '',
].join('\n')

// T03（#623）选区导出样本：选区边界标记矩阵（半表格行/围栏首行/列表/
// 图片段），T03-OUTSIDE-* 为选区外对照（断言不进入 PDF）。标记用 ASCII
//（V01 §7 部首码位归一先例）。
const PDF_EXPORT_T03_DOC = [
  '# T03 选区导出样例',
  '',
  'T03-OUTSIDE-HEAD 选区外首段（不应进入 PDF）。',
  '',
  '| T3A | T3B |',
  '| --- | --- |',
  '| T3-CELL-A | T3-CELL-B |',
  '| T3-CELL-C | T3-CELL-D |',
  '',
  '- T3-LIST-ALPHA',
  '',
  '- T3-LIST-BETA',
  '',
  '```js',
  'T3-FENCE-FIRST = 1',
  'T3-FENCE-SECOND = 2',
  '```',
  '',
  'T03-IMG 段：![选区图](assets/pdf-t03-img.png)',
  '',
  'T03-OUTSIDE-TAIL 选区外尾段（不应进入 PDF）。',
  '',
].join('\n')

// T05（#625）页眉页脚/页码/标题书签样本：多页 + 中文标题 + 重复标题
//（不同页两次出现——游标推进断言面）+ 深层嵌套。标题正文刻意含
//「页」等部首敏感字（ToUnicode 归一路径的真实覆盖）。
const PDF_EXPORT_T05_DOC = (() => {
  const lines = [
    '# T05 根标题：页面与书签',
    '',
    '首段说明：页眉页脚、页码与标题书签集成样本（PDF-T05-HEAD-MARKER）。',
    '',
  ]
  for (let i = 1; i <= 22; i++) {
    lines.push(`上填充段 ${i}：T05 长文档正文行，用于产生多页分页。`, '')
  }
  lines.push('## 重复小节标题', '')
  lines.push('第一次重复小节正文（PDF-T05-DUP-FIRST）。', '')
  for (let i = 23; i <= 44; i++) {
    lines.push(`下填充段 ${i}：T05 长文档正文行，用于产生多页分页。`, '')
  }
  lines.push('## 重复小节标题', '')
  lines.push('第二次重复小节正文（PDF-T05-DUP-SECOND）。', '')
  lines.push('### 深层三级小节', '')
  lines.push('三级小节正文。', '')
  lines.push('末段标记：PDF-T05-TAIL-MARKER。')
  return lines.join('\n')
})()

// T05 书签失败面样本：无标题文档（书签开启时如实「无标题不加书签」）
const PDF_EXPORT_T05_NOHEADINGS_DOC = [
  '无标题文档首段：书签开启时不应产生伪造书签（PDF-T05-NOHEAD-BODY）。',
  '',
  '无标题文档次段正文。',
  '',
].join('\n')

// #133 界面域样式契约样例：公式（行内/块级/错误）、mermaid（有效/无效）、
// 代码卡片（js keyword token）、大纲（嵌套标题 + 行内标记）、frontmatter
// 成型卡片（#140 探针：card-line/row/cell/add-entry 与阅读侧同款表格）
// 各一—— chrome 探针的目标元素全部由本文档产出
const CHROME_CONTRACT_DOC = [
  '---',
  'title: 界面契约',
  'tags:',
  '  - 契约',
  '---',
  '',
  '# 界面契约一级标题',
  '',
  '## 二级标题与 **加粗透传**',
  '',
  '行内公式 $E = mc^2$ 与块级公式：',
  '',
  '$$\\int_0^1 x^2 \\, dx = \\tfrac{1}{3}$$',
  '',
  '错误公式 $\\fauxcmd{x}$ 原文降级。',
  '',
  '```mermaid',
  'flowchart TD',
  '  A[开始] --> B[结束]',
  '```',
  '',
  '```mermaid',
  '这个围栏语法无效',
  '```',
  '',
  '```js',
  'const keyword = true',
  '```',
  '',
  '结尾段落。',
  '',
].join('\n')

// #14 查找样例：'目标词' 出现 4 次（段落 2 次、列表项 1 次、emoji 行 1 次）
const STYLE_CONTRACT_DOC = [
  '---',
  'title: 样式契约',
  '---',
  '',
  '# 样式契约标题',
  '',
  '**粗体** 与 *斜体* 与 `行内代码` 与 ==高亮== 与 ~~删除线~~。',
  '',
  '> 引用一行',
  '',
  '- 无序列表项',
  '- [ ] 未完成任务',
  '',
  '---',
  '',
  '```js',
  'const fence = true',
  '```',
  '',
  '| 表头甲 | 表头乙 |',
  '| --- | --- |',
  '| 单元甲 | 单元乙 |',
  '',
  '[外部链接](https://example.com/alias) 与 [[双链目标|显示别名]]。',
  '',
].join('\n')

const FIND_DOC = [
  '# 查找集成标题',
  '',
  '第一段：这里有一个目标词，后续还有。',
  '',
  '中间段落没有命中内容。',
  '',
  '第二段：又出现目标词了。',
  '',
  '- 列表项包含目标词',
  '',
  '包含 emoji：🎉 与目标词相邻。',
  '',
  '结尾段落。',
  '',
].join('\n')

// #34 行号样例：标题/软换行长段/列表/表格/代码块/空行混合——源行编号
// 与视觉行解耦的断言载体（长段折行时 renderedLines 超过源行数）
const LINENUMBERS_DOC = [
  '# 行号样例',
  '',
  '这是一个故意写得很长的段落，用于验证软换行只是视觉折行、不新增源文件行号：当段落宽度超过编辑器视口宽度时文本发生折行，行号栏仍按源文件的物理行逐一编号，与渲染后的视觉行数解耦，阅读模式与实时预览共用同一份源文本行语义。',
  '',
  '- 列表项甲',
  '- 列表项乙',
  '',
  '| 列一 | 列二 |',
  '| --- | --- |',
  '| 甲格 | 乙格 |',
  '',
  '```text',
  '代码块第一行',
  '代码块第二行',
  '```',
  '',
  '结尾段落。',
  '',
].join('\n')

// #54 大纲样例：跨级标题、同名标题（不丢失不合并）、ATX 全级别、Setext
// 两级别、frontmatter 与代码围栏内伪标题（排除断言载体）
const OUTLINE_DOC = [
  '---',
  'title: 大纲样例',
  '# frontmatter 内伪标题',
  '---',
  '',
  '# 文档主标题',
  '',
  '## 同名标题',
  '',
  '普通段落。',
  '',
  '### 三级标题',
  '',
  '## 同名标题',
  '',
  '# 跨级回一级',
  '',
  'Setext 一级',
  '===========',
  '',
  'Setext 二级',
  '-----------',
  '',
  '#### 四级标题',
  '',
  '##### 五级标题',
  '',
  '###### 六级标题',
  '',
  '```text',
  '# 围栏内伪标题',
  'Setext 伪标题',
  '=============',
  '```',
  '',
  '结尾段落。',
  '',
].join('\n')

// #54 长大纲样例（评审修复）：101 个标题（约 22px/条 ≈ 2230px）远超任何
// 合理窗口下的侧栏可视高度，是面板高度约束与纵向滚动的断言载体——修复
// 前面板长到内容高度被宿主裁剪末条不可达；高度约束生效后条目还须不收缩
// （否则内容被压扁仍不溢出）
const OUTLINE_LONG_DOC = (() => {
  const out = ['# 长文档主标题', '']
  for (let i = 1; i <= 50; i++) {
    out.push(`## 第 ${i} 章`, '', `第 ${i} 章的正文段落。`, '', `### 第 ${i} 章小节`, '', `小节 ${i} 的正文。`, '')
  }
  out.push('结尾段落。', '')
  return out.join('\n')
})()

// #65 大纲样式透传样例：白名单四标记（粗体/斜体/行内代码/删除线）、
// 嵌套粗斜体、双链别名与链接文字的纯文本降级——plainText/spans 断言载体
const OUTLINE_STYLE_DOC = [
  '# **重点** 结论',
  '## *斜体* 与 `代码`',
  '### ~~删除线~~ 与 [[目标笔记|显示别名]]',
  '#### [链接文字](https://example.com) 尾注',
  '##### ***粗斜*** 与普通',
  '',
].join('\n')
// #69 右键菜单样例：多级嵌套 + 跨级（H4 挂 H2 下）+ 行内标记标题（重命名
// 的资产保留断言）+ Setext（调级/重命名规范化 ATX 的载体）+ 文末段。
// 条目序列：0 主(H1) 1 加粗 Alpha(H2) 2 Alpha 子(H3) 3 Beta(H2) 4 Beta 深(H4)
//           5 Setext 标题(H1) 6 [fixed] 第二顶 数据[0](H1，标题链接以三个 ] 结尾)
const OUTLINE_MENU_DOC = [
  '# 主标题',
  '',
  '## **加粗** Alpha',
  '',
  'Alpha 内容。',
  '',
  '### Alpha 子',
  '',
  '子内容。',
  '',
  '## Beta',
  '',
  'Beta 内容。',
  '',
  '#### Beta 深',
  '',
  '深内容。',
  '',
  'Setext 标题',
  '============',
  '',
  'Setext 内容。',
  '',
  '# [fixed] 第二顶 数据[0]',
  '',
  '内容。',
  '',
].join('\n')

// #70 拖拽排序样例：frontmatter（控制域外零变更锚点）+ 跨级（H4 挂 H2 下）
// + 文末段无尾换行（插入补换行/前置换行的边界载体）。
// 条目序列：0 甲(H1) 1 乙(H2) 2 丁(H4,跨级挂乙) 3 丙(H2) 4 戊(H1)
// 子树：甲=[甲,乙,丁,丙]（乙丁丙全挂甲下）、乙=[乙,丁]、丁=[丁]、丙=[丙]、戊=[戊]
const OUTLINE_DRAG_DOC = [
  '---',
  'title: 拖拽',
  '---',
  '',
  '# 甲',
  '甲内容。',
  '## 乙',
  '乙内容。',
  '#### 丁',
  '丁内容。',
  '## 丙',
  '丙内容。',
  '# 戊',
  '戊内容。',
].join('\n')

// #105 高亮样例：正文/标题/列表三处 ==高亮==（含嵌套粗体）；文档中 ==
// 字符只出现在成对高亮定界符中（live delimitersHidden 探针的文本口径依据）
const HIGHLIGHT_DOC = [
  '# 高亮样例',
  '',
  '正文 ==高亮文字== 与 **粗体** 同行。',
  '',
  '## 嵌套 ==**粗亮**== 标题',
  '',
  '- 列表项 ==列表高亮==',
  '',
  '普通段落。',
].join('\n')

// #11 双链样例：合法四形态（按名/显式路径/别名/标题）+ 降级形态
// （嵌入/块引用/残缺）+ 代码上下文（围栏与行内代码内不解析）
const WIKILINKS_DOC = [
  '# 双链样例',
  '',
  '正文含 [[目标笔记]] 与 [[子 目录/目标 二|别名]] 与 [[目标笔记#深处的标题]]。',
  '',
  '降级形态：![[嵌入目标]] 与 [[目标笔记^块]] 与 [[坏#]]。',
  '',
  '`行内代码 [[不装饰]]` 之后的正文。',
  '',
  '```text',
  '[[围栏内不装饰]]',
  '```',
  '',
  '结尾段落。',
  '',
  '锚点目标块。 ^anchor-blk',
  '',
].join('\n')
// #11 按名跳转目标：长文使「深处的标题」位于首屏外（阅读挂载定位的屏外目标）
const TARGET_NOTE_DOC = (() => {
  const out = ['# 目标笔记标题', '', '开篇段落。', '']
  for (let i = 1; i <= 200; i++) {
    out.push(`填充段落 ${i}：足够多的正文让「深处的标题」位于首屏之外。`, '')
  }
  out.push('# 深处的标题', '', '标题下的正文。', '')
  return out.join('\n')
})()
// #11 文本编辑器 reveal 目标：中部小节标题；#159 块引用目标：末尾块标记
const WIKILINK_TARGET_DOC = (() => {
  const out = ['# 双链跳转目标', '', '顶部段落。', '']
  for (let i = 2; i <= 30; i++) {
    out.push(`第 ${i} 段正文。`, '')
  }
  out.push('## 深处小节', '', '小节内容。', '')
  out.push('带块标记的段落。 ^blk-target', '')
  return out.join('\n')
})()
// CRLF 目标（view.locate 坐标系断言载体）：宿主系 offset 与 LF offset 在
// CRLF 文档上按行数差漂移，面板定位链路发送前必须转换（行内容与 LF 文档
// 同构，仅行尾为 \r\n）
const WIKILINK_CRLF_TARGET_DOC = (() => {
  const out = ['# CRLF 目标标题', '', '开篇段落。', '']
  for (let i = 2; i <= 30; i++) {
    out.push(`第 ${i} 段正文。`, '')
  }
  out.push('## CRLF 深处小节', '', '小节内容。', '')
  return out.join('\r\n')
})()
// #59 公式样例：混排段落、相邻行内公式、段内 $$、跨行块、普通美元、
// 行内代码/围栏排除、非法公式降级
const MATH_DOC = [
  '# 公式样例',
  '',
  '质量能量关系 $E=mc^2$ 出现在行内，段内块 $$a^2+b^2=c^2$$ 紧随其后。',
  '',
  '相邻公式 $x_1$ 与 $x_2$ 互不影响，普通价格 $5 与 $10 不是公式。',
  '',
  '$$',
  '\\int_0^1 x^2 \\, dx = \\frac{1}{3}',
  '$$',
  '',
  '非法公式 $\\notdefined{x}$ 显示原文降级。',
  '',
  '`行内代码 $不渲染$` 与正文公式 $y=kx+b$。',
  '',
  '```text',
  '围栏内 $不渲染$',
  '```',
  '',
  '结尾段落。',
  '',
].join('\n')

// #60 Mermaid 主样例：流程图、时序图、相邻（含同源）多图、无效语法降级。
// live 侧围栏装饰 5 个（第 3 个语法无效——装饰照常发射，渲染层降级 error 态）；
// 计数断言口径：liveMermaidCount = 5、paint.mermaid.rendered = 4、error = 1。
// 紧凑排版（30 行内）保证默认视口可完整物化全部 widget。
const MERMAID_DOC = [
  '# Mermaid 图表样例',
  '',
  '```mermaid',
  'graph TD',
  'A[开始]-->B{判断}',
  'B-->|是| C[结束]',
  '```',
  '',
  '正文段落，图表之间保持可读文本。',
  '',
  '```mermaid',
  'sequenceDiagram',
  'Alice->>Bob: 你好',
  'Bob-->>Alice: 很好',
  '```',
  '',
  '```mermaid',
  '这不是合法的 mermaid 语法',
  '```',
  '',
  '```mermaid',
  'flowchart LR',
  'X-->Y',
  '```',
  '',
  '```mermaid',
  'flowchart LR',
  'X-->Y',
  '```',
  '',
  '结尾段落保持可用。',
  '',
].join('\n')

// #60 Mermaid 边界样例：普通代码围栏与外层长围栏内的伪 mermaid 围栏都不
// 得渲染图表（liveMermaidCount = 0），后续正文不受影响。
const MERMAID_EDGE_DOC = [
  '# 边界样例',
  '',
  '```js',
  'let a = 1',
  '```',
  '',
  '````md',
  '```mermaid',
  'A-->B',
  '```',
  '````',
  '',
  '结尾段落保持可用。',
  '',
].join('\n')

// #106 分割线样例：frontmatter 头块的两条 --- 与 Setext 标题下划线（=== 与
// 紧跟段落的 ---）都不判为分割线，正文真分割线三条（---/***/___ 各一）。
// 计数断言口径：paint.hr.count = 3（frontmatter/Setext 均不计数）。
const HR_DOC = [
  '---',
  'title: 分割线样例',
  '---',
  '',
  '分割线前的段落文字。',
  '',
  '---',
  '',
  '星号形态段落。',
  '',
  '***',
  '',
  '下划线形态段落。',
  '',
  '___',
  '',
  'Setext 标题正文',
  '===',
  '',
  '次级 Setext 标题正文',
  '---',
  '',
  '结尾段落，分割线插入锚点在此行中。',
  '',
].join('\n')

/**
 * 向目录写入全部集成测试 fixture（字节由脚本直接生成，不经 git 检出，
 * 避免 autocrlf 干扰断言）。返回 { largeDocLines } 供启动器注入环境变量。
 */
export async function writeFixtures(wsDir, { generatePerfSample, generateReadingSample, generateMermaidDenseSample }) {
  writeFileSync(path.join(wsDir, 'lf.md'), LF_DOC, 'utf8')
  // #239 验证新页面的资源装载，不继承 lf.md 其他用例的标签或会话。
  writeFileSync(path.join(wsDir, 'jieba-resource.md'), LF_DOC, 'utf8')
  // #656（T05）Callout 转换样本（独立文件，见常量区注释）
  writeFileSync(path.join(wsDir, 'callout-plan.md'), CALLOUT_PLAN_DOC, 'utf8')
  writeFileSync(path.join(wsDir, 'callout-plan-crlf.md'), CALLOUT_PLAN_CRLF_DOC, 'utf8')
  writeFileSync(path.join(wsDir, 'callout-review.md'), '开头\n\n> [!Review] 审阅\n> 需要复查。\n\n> [!note] 对照\n', 'utf8')
  writeFileSync(path.join(wsDir, 'callout-type-menu.md'), '首段\n\n> [!tip]- **检查标题**\n> 原样保留正文\n', 'utf8')
  writeFileSync(path.join(wsDir, 'callout-source.md'), '首段\n\n> [!Review] 校对\n> 保留正文\n', 'utf8')
  // #543 T03 附加组件文档导航样例（独立文件——导航零写回但会被打开，
  // 不与既有用例样本共用）：
  // - nav-target.md：标题/块锚点与行号定位的 Markdown 目标（LF）；
  // - nav-target-crlf.md：CRLF 行号换算落点断言（UTF-8 文本保留 \r\n）；
  // - nav-target.ts：原生编辑器行定位目标（可读文本）；
  // - nav-opener.md + sub/：来源面板载体与嵌入来源（N-U04——sub/nav-deep.md
  //   只在 sub/ 下存在，从外层 A 解析必 not-found，嵌入 B 为基准才命中）
  writeFileSync(path.join(wsDir, 'nav-target.md'), [
    '# 导航目标首行标题',
    '',
    '第一段正文。',
    '',
    '## 深处标题',
    '',
    '深处标题下正文。 ^navblk',
    '',
    '# 结尾标题',
    '',
    '结尾段。',
    '',
  ].join('\n'), 'utf8')
  writeFileSync(path.join(wsDir, 'nav-target-crlf.md'), 'CRLF甲行\r\nCRLF乙行\r\nCRLF丙行\r\n', 'utf8')
  writeFileSync(path.join(wsDir, 'nav-target.ts'), 'export const a = 1\nexport const b = 2\nexport const c = 3\n', 'utf8')
  // #534 T04 普通链接尾部行号样例（复用 nav-target 族目标；独立来源文档
  // ——导航零写回但会打开目标）：行号/混合/零行/越界形态
  writeFileSync(path.join(wsDir, 'line-links.md'), [
    '# 行号链接',
    '',
    'md 行定位 [md 五行](nav-target.md:5) 与 [折叠区七行](nav-target.md:7)。',
    '',
    'CRLF [三行](nav-target-crlf.md:3) 与文本 [二行](nav-target.ts:2)。',
    '',
    '非法：[混合](nav-target.md:3#无效) 与 [零行](nav-target.md:0) 与 [越界](nav-target.md:9999)。',
    '',
  ].join('\n'), 'utf8')
  writeFileSync(path.join(wsDir, 'nav-opener.md'), [
    '# 开面板标题',
    '',
    '打开面板的载体文档。',
    '',
    '![[sub/nav-b.md]]',
    '',
    '结尾段。',
    '',
  ].join('\n'), 'utf8')
  mkdirSync(path.join(wsDir, 'sub'), { recursive: true })
  writeFileSync(path.join(wsDir, 'sub', 'nav-b.md'), [
    '# 嵌入目标 B',
    '',
    '嵌入内部 Live 的正文。',
    '',
  ].join('\n'), 'utf8')
  writeFileSync(path.join(wsDir, 'sub', 'nav-deep.md'), [
    '# 深层标题',
    '',
    '深层目标正文。',
    '',
  ].join('\n'), 'utf8')
  writeFileSync(path.join(wsDir, 'find.md'), FIND_DOC, 'utf8')
  writeFileSync(path.join(wsDir, 'find-hidden-source.md'),
    '| name | state |\n| --- | --- |\n| build | ok |\n\nBelow the table.\n', 'utf8')
  // #241 替换头区排除样例：成型 frontmatter（title 值与 tags 项各含一次
  // 「目标词」——头区命中载体）与正文 3 处命中（替换排除断言载体）
  writeFileSync(path.join(wsDir, 'find-fm.md'), [
    '---',
    'title: 头区目标词样本',
    'tags:',
    '  - 目标词',
    '---',
    '',
    '第一段：这里有一个目标词，后续还有。',
    '',
    '第二段：又出现目标词了。',
    '',
    '结尾目标词三。',
    '',
  ].join('\n'), 'utf8')
  writeFileSync(path.join(wsDir, 'style-contract.md'), STYLE_CONTRACT_DOC, 'utf8')
  writeFileSync(path.join(wsDir, 'chrome-contract.md'), CHROME_CONTRACT_DOC, 'utf8')
  writeFileSync(path.join(wsDir, 'untouched.md'), '未触碰文档\n保持原样\n', 'utf8')
  writeFileSync(path.join(wsDir, 'crlf.md'), CRLF_DOC, 'utf8')
  // #88/#89 独立 CRLF 样本：早期坐标测试会保存修改后的 crlf.md。
  writeFileSync(path.join(wsDir, 'format-crlf.md'), CRLF_DOC, 'utf8')
  writeFileSync(path.join(wsDir, 'quick-actions-crlf.md'), CRLF_DOC, 'utf8')
  writeFileSync(path.join(wsDir, 'split.md'), SPLIT_DOC, 'utf8')
  writeFileSync(path.join(wsDir, 'undo.md'), UNDO_DOC, 'utf8')
  writeFileSync(path.join(wsDir, 'undo-typing.md'), '原文\n', 'utf8')
  writeFileSync(path.join(wsDir, 'undo2.md'), UNDO2_DOC, 'utf8')
  writeFileSync(path.join(wsDir, 'undo3.md'), UNDO3_DOC, 'utf8')
  writeFileSync(path.join(wsDir, 'undo4.md'), UNDO4_DOC, 'utf8')
  // V01（#348）附加组件历史分组验证：各文件初始文本固定互不重复——探针以
  // 「末尾追加」构造互不重复的文本状态链，边界对账靠文本全等 + 版本推进
  writeFileSync(path.join(wsDir, 'v01-abcd.md'), 'V01基\n', 'utf8')
  writeFileSync(path.join(wsDir, 'v01-merge.md'), 'V01合并基\n', 'utf8')
  writeFileSync(path.join(wsDir, 'v01-chain.md'), 'V01链基\n', 'utf8')
  writeFileSync(path.join(wsDir, 'v01-truncate.md'), 'V01截断基\n', 'utf8')
  writeFileSync(path.join(wsDir, 'v01-interleave.md'), 'V01交错基\n', 'utf8')
  writeFileSync(path.join(wsDir, 'v01-external.md'), 'V01外部基\n', 'utf8')
  writeFileSync(path.join(wsDir, 'v01-reload.md'), 'V01重载基\n', 'utf8')
  writeFileSync(path.join(wsDir, 'v01-ref-a.md'), '# V01 引用 A\n\n![[v01-ref-b]]\n', 'utf8')
  writeFileSync(path.join(wsDir, 'v01-ref-b.md'), 'V01引用B基\n', 'utf8')
  // T03（#352）编辑来源与宿主历史接入点：来源归属（origin 归属/纯选区/
  // 隔离对照）、root 组历史、引用 B 组路由 + F1 脏态收口（保存点交错构造
  // undo 后仍 dirty 的场景）
  writeFileSync(path.join(wsDir, 'v01-t03-origin.md'), 'T03来源基\n', 'utf8')
  writeFileSync(path.join(wsDir, 'v01-t03-iso.md'), 'T03隔离基\n', 'utf8')
  writeFileSync(path.join(wsDir, 'v01-t03-group.md'), 'T03组基\n', 'utf8')
  writeFileSync(path.join(wsDir, 'v01-t03-ref-a.md'), '# T03 引用 A\n\n![[v01-t03-ref-b]]\n', 'utf8')
  writeFileSync(path.join(wsDir, 'v01-t03-ref-b.md'), 'T03引用B基\n', 'utf8')
  // T09（#358）渲染提供者接管：内置 mermaid 围栏 + 附加语言围栏（夹具
  // addon-t09 页面产物接管显示——绘制层断言经 view.state.paint.renderers）
  writeFileSync(path.join(wsDir, 't09-render.md'), [
    '# T09 渲染接管', '',
    '```mermaid', 'flowchart TD', '  A --> B', '```', '',
    '```t09draw', 'hello-draw', '```', '',
  ].join('\n'), 'utf8')
  // #361 T12 故障暂停与恢复：t12graph 围栏（t12 夹具渲染器的接管语言）
  writeFileSync(path.join(wsDir, 't12-fault.md'), [
    '# T12 故障暂停', '',
    '正文一段', '',
    '```t12graph', 't12-source', '```', '',
  ].join('\n'), 'utf8')
  // #364 T15 输入样例：中英文混排基线（样例行为链在中文与拉丁/半角标点
  // 间修饰——键入驱动经 table.test.domType，断言面为文档文本）
  writeFileSync(path.join(wsDir, 't15-input.md'), [
    '# T15 输入样例', '',
    '中文对照行', '',
  ].join('\n'), 'utf8')
  // #364 T15 渲染样例：内置 mermaid 围栏（样例接管语言）+ sampleflow
  // 围栏（普通语言——双候选确定性选择与用户首选的断言面）
  writeFileSync(path.join(wsDir, 't15-render.md'), [
    '# T15 渲染样例', '',
    '```mermaid', 'flowchart TD', '  A --> B', '```', '',
    '```sampleflow', 'step-one', 'step-two', '```', '',
  ].join('\n'), 'utf8')
  // #364 T15 界面样例：普通正文（命令插入时间戳、面板统计的驱动文档）
  writeFileSync(path.join(wsDir, 't15-ui.md'), [
    '# T15 界面样例', '',
    '正文一段。', '',
    '正文二段。', '',
  ].join('\n'), 'utf8')
  writeFileSync(path.join(wsDir, 'ackorder.md'), ACKORDER_DOC, 'utf8')
  writeFileSync(path.join(wsDir, 'resync.md'), RESYNC_DOC, 'utf8')
  writeFileSync(path.join(wsDir, 'ime-escape.md'), IME_ESC_DOC, 'utf8')
  writeFileSync(path.join(wsDir, 'symbol-input.md'), SYMBOL_INPUT_DOC, 'utf8')
  // #123 CRLF 补全用独立样本：crlf.md 会被早期坐标用例修改保存
  writeFileSync(path.join(wsDir, 'symbol-crlf.md'), CRLF_DOC, 'utf8')
  // #124 选区包裹：跨段与 CRLF 独立样本
  writeFileSync(path.join(wsDir, 'symbol-wrap.md'), SYMBOL_WRAP_DOC, 'utf8')
  writeFileSync(path.join(wsDir, 'symbol-wrap-crlf.md'), SYMBOL_WRAP_CRLF_DOC, 'utf8')
  // #125 Tab 越界：LF 与 CRLF 独立样本
  writeFileSync(path.join(wsDir, 'symbol-tab.md'), SYMBOL_TAB_DOC, 'utf8')
  writeFileSync(path.join(wsDir, 'symbol-tab-crlf.md'), SYMBOL_TAB_CRLF_DOC, 'utf8')
  writeFileSync(path.join(wsDir, 'conflict.md'), CONFLICT_DOC, 'utf8')
  writeFileSync(path.join(wsDir, 'splitconflict.md'), SPLIT_CONFLICT_DOC, 'utf8')
  writeFileSync(path.join(wsDir, 'heading.md'), HEADING_DOC, 'utf8')
  // T01（#621）PDF 导出样本
  writeFileSync(path.join(wsDir, 'pdf-export.md'), PDF_EXPORT_DOC, 'utf8')
  // T02（#622）：完整阅读装配样本 + 嵌入目标 + 媒体占位（媒体身份只需
  // 文件存在与扩展名；嵌入目标正文由用例注入未保存修改）
  writeFileSync(path.join(wsDir, 'pdf-export-t02.md'), PDF_EXPORT_T02_DOC, 'utf8')
  writeFileSync(path.join(wsDir, 'pdf-export-t02-embed.md'), PDF_EXPORT_T02_EMBED_DOC, 'utf8')
  // T05（#625）页眉页脚/页码/书签样本（书签结构 + 重复标题 + 失败面）
  writeFileSync(path.join(wsDir, 'pdf-export-t05.md'), PDF_EXPORT_T05_DOC, 'utf8')
  writeFileSync(path.join(wsDir, 'pdf-export-t05-noheadings.md'), PDF_EXPORT_T05_NOHEADINGS_DOC, 'utf8')
  writeFileSync(path.join(wsDir, 'pdf-export-t02-clip.mp4'), Buffer.from('00 00 00 18 mp4-placeholder'), 'utf8')
  // PDF 嵌入目标：只需存在性（导出页不 fetch 源 PDF），最小合法 PDF 头即可
  writeFileSync(path.join(wsDir, 'pdf-export-t02-target.pdf'), Buffer.from('%PDF-1.4\n%%EOF\n'), 'utf8')
  mkdirSync(path.join(wsDir, 'assets'), { recursive: true })
  writeFileSync(path.join(wsDir, 'assets', 'pdf-t02-img.png'), Buffer.from(TINY_PNG_BASE64, 'base64'))
  // T03（#623）选区导出样本 + 选区内相对图片（资源以原文档身份解析断言）
  writeFileSync(path.join(wsDir, 'pdf-export-t03.md'), PDF_EXPORT_T03_DOC, 'utf8')
  writeFileSync(path.join(wsDir, 'assets', 'pdf-t03-img.png'), Buffer.from(TINY_PNG_BASE64, 'base64'))
  // T04（#624）批量导出样本：两个目录根（各含 a.md 制造批内同名冲突）、
  // 嵌套子目录（相对结构断言）、非 Markdown 混入（收集排除断言）。
  // 缺失图（missing.md 引用）供缺资源选择/取消链路。
  mkdirSync(path.join(wsDir, 'pdf-batch', 'dir1', 'sub'), { recursive: true })
  mkdirSync(path.join(wsDir, 'pdf-batch', 'dir2'), { recursive: true })
  writeFileSync(path.join(wsDir, 'pdf-batch', 'dir1', 'a.md'), [
    '# 批量样本 dir1 a',
    '',
    'PDF-T04-DIR1-A 标记正文。',
    '',
  ].join('\n'), 'utf8')
  writeFileSync(path.join(wsDir, 'pdf-batch', 'dir1', 'sub', 'b.md'), [
    '# 批量样本 dir1 sub b',
    '',
    'PDF-T04-DIR1-SUB-B 标记正文（嵌套子目录相对结构）。',
    '',
  ].join('\n'), 'utf8')
  writeFileSync(path.join(wsDir, 'pdf-batch', 'dir2', 'a.md'), [
    '# 批量样本 dir2 a',
    '',
    'PDF-T04-DIR2-A 标记正文（与 dir1 同名）。',
    '',
  ].join('\n'), 'utf8')
  writeFileSync(path.join(wsDir, 'pdf-batch', 'dir1', 'note.txt'), 'plain text payload', 'utf8')
  writeFileSync(path.join(wsDir, 'pdf-batch', 'dir1', 'pic.png'), Buffer.from(TINY_PNG_BASE64, 'base64'))
  writeFileSync(path.join(wsDir, 'pdf-batch', 'dir2', 'missing.md'), [
    '# 批量样本缺失图',
    '',
    '![缺失图](../assets/batch-missing.png)',
    '',
    'PDF-T04-MISSING 标记正文。',
    '',
  ].join('\n'), 'utf8')
  // T06（#626）合并导出样本：三篇含中文标题、图片、**不同文档样式**与
  // **跨篇重复标题**（「重复小节标题」——按篇游标重置的断言载体）；
  // missing.md 缺图供缺资源继续/取消链路；样式差异用 p 字号（文本提取
  // 的字号几何可断言；不用 h1——内置标题规则带 #app ID 特异性，文档样式
  // 的 :where 前缀按 T04 b2 语义不与之竞争字号）：alpha 30px / beta 9px /
  // gamma 无样式对照）
  mkdirSync(path.join(wsDir, 'pdf-merge'), { recursive: true })
  writeFileSync(path.join(wsDir, 'pdf-merge', 'alpha.md'), [
    '<style>',
    'p { font-size: 30px; }',
    '</style>',
    '',
    '# 甲篇总览：合并导出',
    '',
    '甲篇正文 PDF-T06-ALPHA。',
    '',
    '![甲篇配图](../assets/pdf-merge-img.png)',
    '',
    '## 重复小节标题',
    '',
    '甲篇的重复小节正文 PDF-T06-ALPHA-DUP。',
    '',
  ].join('\n'), 'utf8')
  writeFileSync(path.join(wsDir, 'pdf-merge', 'beta.md'), [
    '<style>',
    'p { font-size: 9px; }',
    '</style>',
    '',
    '# 乙篇速览',
    '',
    '乙篇正文 PDF-T06-BETA。',
    '',
    '![乙篇配图](../assets/pdf-merge-img.png)',
    '',
    '## 重复小节标题',
    '',
    '乙篇的重复小节正文 PDF-T06-BETA-DUP。',
    '',
  ].join('\n'), 'utf8')
  writeFileSync(path.join(wsDir, 'pdf-merge', 'gamma.md'), [
    '# 丙篇附录',
    '',
    '丙篇正文 PDF-T06-GAMMA（无文档样式对照篇）。',
    '',
    '丙篇第二段（未保存内容注入锚点段）。',
    '',
  ].join('\n'), 'utf8')
  writeFileSync(path.join(wsDir, 'pdf-merge', 'missing.md'), [
    '# 合并样本缺失图',
    '',
    '![缺失图](../assets/merge-missing.png)',
    '',
    'PDF-T06-MISSING 标记正文。',
    '',
  ].join('\n'), 'utf8')
  writeFileSync(path.join(wsDir, 'assets', 'pdf-merge-img.png'), Buffer.from(TINY_PNG_BASE64, 'base64'))
  // T07（#627）预览样本：长文档（40 节 × 12 段——A4 下 10+ 页，有界挂载
  // 断言载体：预览仅挂载可见窗口 ± 有限相邻页，费用不随总页数线性增长）
  writeFileSync(path.join(wsDir, 'pdf-export-t07-long.md'), [
    '# PDF T07 长文档预览样本',
    '',
    ...Array.from({ length: 40 }, (_, i) => [
      `## 第 ${i + 1} 节 PDF-T07-LONG-${i + 1}`,
      '',
      ...Array.from({ length: 12 }, (_, j) =>
        `长文档第 ${i + 1} 节第 ${j + 1} 段：预览按窗口装载页面，挂载页数不随总页数增长。`),
      '',
    ]).flat(),
  ].join('\n'), 'utf8')
  // #423 阅读宽松换行：段内单换行段落（2 处）+ 双空格显式硬换行（1 处）
  // 对照——严格态 br=1（仅显式）、宽松态 br=3
  writeFileSync(path.join(wsDir, 'reading-breaks.md'), READING_BREAKS_DOC, 'utf8')
  writeFileSync(path.join(wsDir, 'typography.md'), TYPOGRAPHY_DOC, 'utf8')
  writeFileSync(path.join(wsDir, 'mode.md'), MODE_DOC, 'utf8')
  writeFileSync(path.join(wsDir, 'viewport-mermaid.md'), VIEWPORT_MERMAID_DOC, 'utf8')
  writeFileSync(path.join(wsDir, 'viewport-fast-mermaid.md'), VIEWPORT_MERMAID_DOC, 'utf8')
  writeFileSync(path.join(wsDir, 'mode-anchor.md'), MODE_ANCHOR_DOC, 'utf8')
  writeFileSync(path.join(wsDir, 'footnotes.md'), '正文[^甲]，重复[^甲]和行内^[一条注]。\n\n[^甲]: 说明\n  续行\n', 'utf8')
  writeFileSync(path.join(wsDir, 'syntax.md'), SYNTAX_DOC, 'utf8')
  writeFileSync(path.join(wsDir, 'fence-chunk.md'), FENCE_CHUNK_DOC, 'utf8')
  writeFileSync(path.join(wsDir, 'task.md'), TASK_DOC, 'utf8')
  writeFileSync(path.join(wsDir, 'table.md'), TABLE_DOC, 'utf8')
  writeFileSync(path.join(wsDir, 'blockquote-table.md'), BLOCKQUOTE_TABLE_DOC, 'utf8')
  writeFileSync(path.join(wsDir, 'table42.md'), TABLE_DOC, 'utf8')
  writeFileSync(path.join(wsDir, 'table-cell-delete.md'), TABLE_DOC, 'utf8')
  writeFileSync(path.join(wsDir, 'table42-empty.md'), TABLE42_EMPTY_DOC, 'utf8')
  writeFileSync(path.join(wsDir, 'table13.md'), TABLE13_DOC, 'utf8')
  writeFileSync(path.join(wsDir, 'table43-crlf.md'), TABLE43_CRLF_DOC, 'utf8')
  writeFileSync(path.join(wsDir, 'table-create-crlf.md'), TABLE_CREATE_CRLF_DOC, 'utf8')
  writeFileSync(path.join(wsDir, 'math.md'), MATH_DOC, 'utf8')
  // #60 Mermaid 样例：主样例（流程图/时序图/相邻同源多图/无效降级）与
  // 边界样例（普通围栏与伪围栏不误渲染）
  writeFileSync(path.join(wsDir, 'mermaid.md'), MERMAID_DOC, 'utf8')
  writeFileSync(path.join(wsDir, 'mermaid-edge.md'), MERMAID_EDGE_DOC, 'utf8')
  writeFileSync(path.join(wsDir, 'hr.md'), HR_DOC, 'utf8')
  writeFileSync(path.join(wsDir, 'code-card.md'), CODE_CARD_DOC, 'utf8')
  writeFileSync(path.join(wsDir, 'code-language-paint.md'), CODE_LANGUAGE_PAINT_DOC, 'utf8')
  writeFileSync(path.join(wsDir, 'code-language-chunk.md'), CODE_LANGUAGE_CHUNK_DOC, 'utf8')
  // #60 图表密集性能样例（generateMermaidDenseSample 可选注入；缺省跳过）
  if (generateMermaidDenseSample) {
    writeFileSync(path.join(wsDir, 'perf-mermaid.md'), generateMermaidDenseSample(), 'utf8')
  }
  const largeLines = Array.from({ length: LARGE_DOC_LINES }, (_, i) => `第 ${i + 1} 行 ——固定宽度填充文本，用于长文档视口渲染验证——`)
  writeFileSync(path.join(wsDir, 'large.md'), largeLines.join('\n') + '\n', 'utf8')
  // 性能体量对比样例（#5）：同构普通段落 + 每 50 行一个二级标题
  const perfSizes = [['1k', 1_000], ['100k', 100_000]]
  for (const [name, lines] of perfSizes) {
    writeFileSync(path.join(wsDir, `perf-${name}.md`), generatePerfSample(lines), 'utf8')
  }
  // #7 阅读视图按需挂载：每行一块的样例（空行分隔），1k 与 100k 只差体量
  for (const [name, blocks] of [['reading-1k', 1_000], ['reading-100k', 100_000]]) {
    writeFileSync(path.join(wsDir, `${name}.md`), generateReadingSample(blocks), 'utf8')
  }
  // #7 图片尺寸变化定位样例：400 块中等体量，目标块上方有充足的已挂载缓冲块
  writeFileSync(path.join(wsDir, 'reading-image.md'), generateReadingSample(400), 'utf8')
  // #10 链接/图片样例：中文目标、空格目录（磁盘真实空格 + 文档内 %20 形态）、
  // 无扩展名目标与本地图片资源
  writeFileSync(path.join(wsDir, 'links.md'), LINKS_DOC, 'utf8')
  writeFileSync(path.join(wsDir, 'links2.md'), LINKS_DOC, 'utf8')
  writeFileSync(path.join(wsDir, 'linenumbers.md'), LINENUMBERS_DOC, 'utf8')
  writeFileSync(path.join(wsDir, 'outline.md'), OUTLINE_DOC, 'utf8')
  writeFileSync(path.join(wsDir, 'outline-long.md'), OUTLINE_LONG_DOC, 'utf8')
  writeFileSync(path.join(wsDir, 'outline-style.md'), OUTLINE_STYLE_DOC, 'utf8')
  writeFileSync(path.join(wsDir, 'outline-menu.md'), OUTLINE_MENU_DOC, 'utf8')
  writeFileSync(path.join(wsDir, 'outline-drag.md'), OUTLINE_DRAG_DOC, 'utf8')
  // #140 frontmatter 卡片编辑链路样例：成型头区（标量 + block 数组）与正文
  writeFileSync(path.join(wsDir, 'fm-edit.md'), [
    '---',
    'title: 集成标题',
    'tags:',
    '  - 甲',
    '---',
    '',
    '正文段落。',
    '',
  ].join('\n'), 'utf8')
  writeFileSync(path.join(wsDir, 'highlight.md'), HIGHLIGHT_DOC, 'utf8')
  // #161 图片粘贴：落盘目标文档（默认 same-dir 模式下与本文档同目录）
  writeFileSync(path.join(wsDir, 'paste-image.md'), '# 图片粘贴样例\n\n正文段落。\n\n结尾。\n', 'utf8')
  writeFileSync(path.join(wsDir, '链接目标.md'), '# 链接目标\n中文目标文档内容。\n\n普通链接块引用目标段落。 ^link-blk\n', 'utf8')
  writeFileSync(path.join(wsDir, '无扩展名目标.md'), '# 无扩展名目标\n省略扩展名解析目标。\n', 'utf8')
  mkdirSync(path.join(wsDir, '子 目录'), { recursive: true })
  writeFileSync(path.join(wsDir, '子 目录', '目标 二.md'), '# 目标 二\n含空格路径的目标文档。\n', 'utf8')
  writeFileSync(path.join(wsDir, 'images.md'), IMAGES_DOC, 'utf8')
  // #208 手动刷新样例：图片行上方垫 24 行填充（图片行保持在 CM6 视口装饰
  // 范围内，装载即解析），下方 40 行尾部保证文档可滚动（刷新前后滚动位置
  // 保持断言需要非零 scrollTop）；图片资产独立文件名（用例会外部覆写该图
  // 字节，不得与 images/links 样例共用）
  writeFileSync(path.join(wsDir, 'refresh.md'), [
    '# 刷新样例',
    '',
    ...Array.from({ length: 24 }, (_, i) => `刷新填充 ${i}`),
    '',
    '光标定位段落，刷新前后选区保持的断言载体。',
    '',
    '![刷新图](assets/刷新图.png)',
    '',
    '结尾段。',
    '',
    ...Array.from({ length: 40 }, (_, i) => `刷新尾部 ${i}`),
    '',
  ].join('\n'), 'utf8')
  mkdirSync(path.join(wsDir, 'assets'), { recursive: true })
  writeFileSync(path.join(wsDir, 'assets', '图片 一.png'), Buffer.from(TINY_PNG_BASE64, 'base64'))
  // #201 图片刷新：初始绿图 + 备用蓝图（覆盖保存的新内容载体）+ 引用文档
  writeFileSync(path.join(wsDir, 'assets', '刷新甲.png'), Buffer.from(REFRESH_GREEN_PNG_BASE64, 'base64'))
  writeFileSync(path.join(wsDir, 'assets', '刷新乙.png'), Buffer.from(REFRESH_GREEN_PNG_BASE64, 'base64'))
  writeFileSync(path.join(wsDir, 'image-refresh.md'), [
    '# 图片刷新样例',
    '',
    '![刷新甲](assets/刷新甲.png)',
    '',
    '![刷新乙](assets/刷新乙.png)',
    '',
    '结尾段。',
    '',
  ].join('\n'), 'utf8')
  // #208 初始 1x1 透明图（刷新后用例覆写为 2x2 红色，naturalWidth 1→2
  // 证明浏览器实际解码了新代次地址的字节）
  writeFileSync(path.join(wsDir, 'assets', '刷新图.png'), Buffer.from(TINY_PNG_BASE64, 'base64'))
  // #11 双链：源文档、按名/屏外标题目标、文本编辑器 reveal 目标、重名候选
  // 与大小写目标（Windows 宿主大小写不敏感匹配的断言载体）
  // #197 反链：两个引用者 + 被引目标（反链面板、四态与跳转断言载体）
  writeFileSync(path.join(wsDir, 'backlinks-a.md'), BACKLINKS_SOURCE_A_DOC, 'utf8')
  writeFileSync(path.join(wsDir, 'backlinks-b.md'), BACKLINKS_SOURCE_B_DOC, 'utf8')
  writeFileSync(path.join(wsDir, '反链目标.md'), BACKLINKS_TARGET_DOC, 'utf8')
  // 出链面板批次：源文档（命中/锚点/断链/外链四形态）+ 两个目标
  writeFileSync(path.join(wsDir, '出链源.md'), OUTLINKS_SOURCE_DOC, 'utf8')
  writeFileSync(path.join(wsDir, '出链锚点目标.md'), OUTLINKS_ANCHOR_DOC, 'utf8')
  writeFileSync(path.join(wsDir, '出链普通目标.md'), OUTLINKS_PLAIN_DOC, 'utf8')
  // review-loops #18 宿主级退役用例：独立文档组（目标基线无引用 → 空态起
  // 步；幽灵来源基线不含目标引用 → 未保存编辑制造的引用是纯覆盖层幽灵）
  writeFileSync(path.join(wsDir, 'rl18-target.md'), [
    '# 退役目标',
    '',
    '正文。',
    '',
  ].join('\n'), 'utf8')
  writeFileSync(path.join(wsDir, 'rl18-ghost.md'), [
    '# 幽灵来源',
    '',
    '基线无引用。',
    '',
  ].join('\n'), 'utf8')
  // #199 rename 引用改写：目标 + 根/子目录引用者 + 被移动文档与子文档 + 附件
  writeFileSync(path.join(wsDir, '改名目标.md'), RENAME_TARGET_DOC_WITH_ANCHOR, 'utf8')
  writeFileSync(path.join(wsDir, 'rename-ref-a.md'), RENAME_REF_A_DOC, 'utf8')
  mkdirSync(path.join(wsDir, 'notes'), { recursive: true })
  writeFileSync(path.join(wsDir, 'notes', 'rename-ref-b.md'), RENAME_REF_B_DOC, 'utf8')
  writeFileSync(path.join(wsDir, 'rename-moved.md'), RENAME_MOVED_DOC, 'utf8')
  writeFileSync(path.join(wsDir, 'notes', 'rename-note.md'), RENAME_NOTE_DOC, 'utf8')
  writeFileSync(path.join(wsDir, 'assets', 'rename-pic.png'), Buffer.from(TINY_PNG_BASE64, 'base64'))
  // #269/#276：仅此连续 rename 用例使用这三篇文档。
  writeFileSync(path.join(wsDir, '链式目标.md'), RENAME_CHAIN_TARGET_DOC, 'utf8')
  writeFileSync(path.join(wsDir, 'rename-chain-ref-a.md'), RENAME_CHAIN_REF_A_DOC, 'utf8')
  writeFileSync(path.join(wsDir, 'notes', 'rename-chain-ref-b.md'), RENAME_CHAIN_REF_B_DOC, 'utf8')
  // #270/#309：三条退役路径各自独占文档，不继承 rename 或前一段的 soft revert buffer。
  for (const name of ['overlay-discard-custom.md', 'overlay-discard-native.md', 'overlay-revert-native.md']) {
    writeFileSync(path.join(wsDir, name), '# Overlay retirement\n', 'utf8')
  }
  // #200 目录/批量移动：目录（互链 + 嵌套 + 被引用附件）+ 外部引用者 + 上行目标
  mkdirSync(path.join(wsDir, 'dir-move', 'deep'), { recursive: true })
  writeFileSync(path.join(wsDir, 'dir-move', 'inner-a.md'), DIR_INNER_A_DOC, 'utf8')
  writeFileSync(path.join(wsDir, 'dir-move', 'inner-b.md'), DIR_INNER_B_DOC, 'utf8')
  writeFileSync(path.join(wsDir, 'dir-move', 'deep', 'inner-c.md'), DIR_INNER_C_DOC, 'utf8')
  writeFileSync(path.join(wsDir, 'dir-move', 'dir-pic.png'), Buffer.from(TINY_PNG_BASE64, 'base64'))
  writeFileSync(path.join(wsDir, 'c-out.md'), DIR_OUTSIDE_C_DOC, 'utf8')
  writeFileSync(path.join(wsDir, 'dir-ref.md'), DIR_REF_DOC, 'utf8')
  // #200 多文件同批 rename：独立文档组（目标 + 根/子目录引用者 + 附件 + 出链载体）
  writeFileSync(path.join(wsDir, '批目标.md'), BATCH_TARGET_DOC, 'utf8')
  writeFileSync(path.join(wsDir, 'batch-ref-a.md'), BATCH_REF_A_DOC, 'utf8')
  writeFileSync(path.join(wsDir, 'notes', 'batch-ref-b.md'), BATCH_REF_B_DOC, 'utf8')
  writeFileSync(path.join(wsDir, 'batch-moved.md'), BATCH_MOVED_DOC, 'utf8')
  writeFileSync(path.join(wsDir, 'assets', 'batch-pic.png'), Buffer.from(TINY_PNG_BASE64, 'base64'))
  writeFileSync(path.join(wsDir, 'wikilinks.md'), WIKILINKS_DOC, 'utf8')
  // #608 链接跳转附件：图片/PDF 目标的打开通道用例载体（png 复用 TINY_PNG
  // 样本；pdf 复用根内资料.pdf——附件不新增独立 pdf，避免样本膨胀）
  writeFileSync(path.join(wsDir, '附件图片.png'), Buffer.from(TINY_PNG_BASE64, 'base64'))
  writeFileSync(path.join(wsDir, '跳转附件.md'), [
    '# 跳转附件样例',
    '',
    '图片双链 [[附件图片.png]] 与普通链接 [图片](附件图片.png)。',
    '',
    'PDF 双链 [[资料.pdf]] 与普通链接 [手册](资料.pdf)。',
    '',
  ].join('\n'), 'utf8')
  // #608 出链面板 .markdown 目标（自定义编辑器 selector 声明了该扩展名，
  // 出链条目跳转应进 Vsidian 面板而非原生文本编辑器）
  writeFileSync(path.join(wsDir, '出链附件.markdown'), '# 出链 markdown 目标\n\n正文段落。\n', 'utf8')
  // #218 悬停预览：独立父文档（存在目标 + 缺失目标双链；不与共享样本的
  // 双链计数断言互相干扰——wikilinks.md 有 liveWikilinkCount===4 钉住（3 双链
  // + 1 混排嵌入 mark，#217 验收反馈起嵌入挂双链类））。
  // #219 追加局部锚点（章节/块/失效）与普通链接（全文/章节/页内/外站）
  // 段落——前两个双链序号不变（#218 用例 index 0/1 依赖）
  writeFileSync(path.join(wsDir, '悬停预览.md'), [
    '# 悬停预览样例',
    '',
    '指向 [[目标笔记]] 与缺失目标 [[悬停缺失目标]]。',
    '',
    '局部：[[悬停 局部目标#章节甲]]、块 [[悬停 局部目标#^hover-blk]] 与失效 [[悬停 局部目标#没有的标题]]。',
    '',
    '链接 [全文](悬停 局部目标.md)、[章节](悬停 局部目标.md#章节甲) 与 [页内](#悬停预览样例)。',
    '',
    '外部 [外站](https://example.com) 不预览。',
    '',
    // #220 来源资源段（追加在尾部：既有 #218/#219 用例的双链 index 0-4 与
    // 普通链接 index 0-2 不受影响）；目标在子目录 hover-assets/ 内（双链走
    // 根内相对路径）——其内相对图片/双链只有按 B 目录解析才能命中（按根/
    // A 目录解析即 not-found——B 身份解析的直接证据）
    '资源 [[hover-assets/悬停 资源目标]] 与 [资源链接](hover-assets/悬停 资源目标.md)。',
    '',
  ].join('\n'), 'utf8')
  writeFileSync(path.join(wsDir, '目标笔记.md'), TARGET_NOTE_DOC, 'utf8')
  // #577 大纲 Ctrl 悬停：独立样例（多级标题 + 行内标记标题——锚点取标题
  // 字面文本与 copyLink 同源口径的直接证据；不与共享样本的双链/大纲断言
  // 互相干扰）。全文 10 块：H1/段/H2甲/段/H3甲子/段/H2乙/段/H2加粗/段
  writeFileSync(path.join(wsDir, '悬停 大纲.md'), [
    '# 大纲悬停样例',
    '',
    '开篇段落。',
    '',
    '## 甲章节',
    '',
    '甲正文段落一。',
    '',
    '### 甲子节',
    '',
    '甲子节正文。',
    '',
    '## 乙章节',
    '',
    '乙正文段落。',
    '',
    '## **加粗**乙二',
    '',
    '加粗标题正文。',
    '',
  ].join('\n'), 'utf8')
  // #337 悬停 PDF：三页色样本（红/绿/蓝——页身份供「指定页图像与样本
  // 正确对应」的像素断言；脚本生成不引入二进制样本入库）与悬停文档
  // （双链全文/指定页/非法锚点 + 普通链接 fragment 不解析）
  writeFileSync(path.join(wsDir, '资料.pdf'), await buildThreePageColorPdf())
  writeFileSync(path.join(wsDir, '悬停 PDF.md'), [
    '# 悬停 PDF 样例',
    '',
    '全文 [[资料.pdf]]、指定页 [[资料.pdf#page=2]]。',
    '',
    '非法 [[资料.pdf#page=0]] 与未知键 [[资料.pdf#zoom=2]]。',
    '',
    '普通链接 [本地 PDF](资料.pdf) 与 [fragment](资料.pdf#page=3)。',
    '',
    // #339 文本+链接样本双链（第 5 枚 wikilink——文本层/链接层观测）
    '文本链接 [[文本链接.pdf]]。',
    '',
  ].join('\n'), 'utf8')
  // #339（P3-07）文本+链接样本：真实文本（TextLayer 装载断言的 pdfjs 侧
  // 前提——宿主机有 CJK 字体时附中文行）与六枚链接注解矩阵
  writeFileSync(path.join(wsDir, '文本链接.pdf'), (await buildTextLinkPdf()).bytes)
  // #338（P3-06）嵌入 PDF：容器矩阵样例（独占行/混排/引用/表格格内/递归
  // 孙卡）与多页长样本（12 页红绿蓝循环——全文滚动与窗口回收断言）
  writeFileSync(path.join(wsDir, '长文.pdf'), await buildMultiPageColorPdf(12))
  writeFileSync(path.join(wsDir, '嵌入 PDF.md'), [
    '# 嵌入 PDF 样例',
    '',
    '![[长文.pdf]]',
    '',
    '混排 ![[长文.pdf#page=2]] 保留源文。',
    '',
    '> 引用内 ![[长文.pdf#page=3]]',
    '',
    '| 列一 | 列二 |',
    '| --- | --- |',
    '| ![[长文.pdf]] | 普通格 |',
    '',
    '递归 ![[嵌入 PDF 子文档]]',
    '',
  ].join('\n'), 'utf8')
  writeFileSync(path.join(wsDir, '嵌入 PDF 子文档.md'), [
    '# 嵌入 PDF 子文档',
    '',
    '内层 ![[长文.pdf]]',
    '',
  ].join('\n'), 'utf8')
  // B-1（review-loops 波次一）text 引用目标失效推送：text 嵌入/悬停目标
  //（.txt 嵌入卡断言未保存编辑刷新；.json 悬停断言磁盘替换失效推送）
  // 与 PDF 悬停替换样本（5 页 → 3 页，页数变化即重载证据）
  writeFileSync(path.join(wsDir, '笔记.txt'), [
    '第一行：文本目标正文。',
    '第二行：未保存编辑的追加锚点。',
  ].join('\n'), 'utf8')
  writeFileSync(path.join(wsDir, '配置.json'), `${JSON.stringify({ env: 'itest', revision: 1 }, null, 2)}\n`, 'utf8')
  writeFileSync(path.join(wsDir, '替换样本.pdf'), await buildMultiPageColorPdf(5))
  writeFileSync(path.join(wsDir, '悬停文本.md'), [
    '# 悬停文本样例',
    '',
    '![[笔记.txt]]',
    '',
    '悬停 [[配置.json]] 与 [[替换样本.pdf]]。',
    '',
  ].join('\n'), 'utf8')
  // #344（P3-12 收口）文本绘制层与图片双链同源样本：代码样本.ts 首行
  // const（Default Dark Modern 语法层 #569cd6 = rgb(86,156,214)——安装态
  // 宿主内置扩展在场时的计算色锚点）；同源图.png 供 ![[图]] 与 ![](图)
  // 双语法同源对比（同一文件、同一资源管线）
  writeFileSync(path.join(wsDir, '代码样本.ts'), [
    'const 收口样本 = 1;',
    '// 注释行：第二着色锚点（#6a9955）',
    'export const label = "text";',
    '',
  ].join('\n'), 'utf8')
  writeFileSync(path.join(wsDir, '文本外观.md'), [
    '# 文本外观样例',
    '',
    '![[代码样本.ts]]',
    '',
    '悬停 [[代码样本.ts]] 观察计算色。',
    '',
  ].join('\n'), 'utf8')
  writeFileSync(path.join(wsDir, '同源图.png'), Buffer.from(REFRESH_GREEN_PNG_BASE64, 'base64'))
  writeFileSync(path.join(wsDir, '图片双链.md'), [
    '# 图片双链同源样例',
    '',
    '![[同源图.png]]',
    '',
    '![普链同源](同源图.png)',
    '',
    '悬停 [[同源图.png]] 观察图片目标浮层。',
    '',
  ].join('\n'), 'utf8')
  // #222 嵌入：父文档（独占行全文/章节嵌入 + 混排 + 缺失目标）与目标文档
  // （frontmatter + 任务 + 章节结构 + 二层嵌入——一层展开场景）；二层目标
  // 文件名含空格（嵌入 inner 字面路径解析）。嵌入改写文档独立成组（rename
  // 用例的引用者，与漂移保护用例不共享）
  writeFileSync(path.join(wsDir, '嵌入样例.md'), [
    '# 嵌入样例',
    '',
    '![[嵌入目标]]',
    '',
    '混排嵌入 ![[嵌入目标]] 保留源文。',
    '',
    '![[嵌入目标#章节一]]',
    '',
    '![[嵌入缺失目标]]',
    '',
  ].join('\n'), 'utf8')
  writeFileSync(path.join(wsDir, '嵌入目标.md'), [
    '---',
    'title: 嵌入目标',
    '---',
    '',
    '# 嵌入目标总览',
    '',
    '- [ ] 嵌入内任务',
    '',
    '## 章节一',
    '',
    '章节一段落。',
    '',
    '## 章节二',
    '',
    '![[嵌入 二层目标]]',
    '',
    '乙段。',
    '',
  ].join('\n'), 'utf8')
  writeFileSync(path.join(wsDir, '嵌入 二层目标.md'), [
    '# 二层目标',
    '',
    '二层正文。',
    '',
  ].join('\n'), 'utf8')
  // P2-04（#281）嵌入内部 Live 编辑：独立文件对（不与 #222 嵌入样例共
  // 享目标——写回断言互不干扰）。父文档两枚同目标 occurrence（多端口
  // 隔离）；CRLF 目标为 CRLF 字节（坐标转换断言）。
  writeFileSync(path.join(wsDir, 'p204-编辑嵌入.md'), [
    '# P2-04 编辑嵌入',
    '',
    '![[p204-编辑目标]]',
    '',
    '中间段落。',
    '',
    '![[p204-编辑目标]]',
    '',
    '尾部段落。',
    '',
  ].join('\n'), 'utf8')
  writeFileSync(path.join(wsDir, 'p207-容器混排.md'), [
    '# P2-07 容器混排',
    '',
    '前文混排 ![[p207-容器目标]] 后文混排。',
    '',
    '- 无序项 ![[p207-容器目标]] 无序余文',
    '- [ ] 任务项 ![[p207-容器目标]] 任务余文',
    '',
    '> 引用文 ![[p207-容器目标]] 引用余文',
    '',
    '收尾段落。',
    '',
  ].join('\n'), 'utf8')
  writeFileSync(path.join(wsDir, 'p207-容器目标.md'), [
    '# p207 容器目标',
    '',
    '容器目标首段。',
    '',
    '容器目标次段。',
    '',
  ].join('\n'), 'utf8')
  writeFileSync(path.join(wsDir, 'p204-编辑目标.md'), [
    '# p204 编辑目标',
    '',
    '目标首段。',
    '',
    '目标次段。',
    '',
  ].join('\n'), 'utf8')
  writeFileSync(path.join(wsDir, 'p204-CRLF嵌入.md'), [
    '# P2-04 CRLF 嵌入',
    '',
    '![[p204-CRLF目标]]',
    '',
  ].join('\n'), 'utf8')
  writeFileSync(path.join(wsDir, 'p204-CRLF目标.md'),
    'p204 CRLF 目标首行\r\np204 第二行\r\n', 'utf8')
  // P2-08（#285）表格格内嵌入的内部 Live：父表格含转义别名（表头 + 数据
  // 格混排）与 #标题 形态——结构编辑不误伤、删行拦截与保存路由的宿主侧
  writeFileSync(path.join(wsDir, 'p208-表格嵌入.md'), [
    '# P2-08 表格格内 Live',
    '',
    '| ![[p208-表格目标\\|头别名]] | 头B | 头C |',
    '| --- | --- | --- |',
    '| 甲 ![[p208-表格目标\\|别名]] 乙 | ![[p208-表格目标#小节]] | 普通格 |',
    '| 数据行 | ![[p208-表格目标]] | 普通格二 |',
    '',
  ].join('\n'), 'utf8')
  writeFileSync(path.join(wsDir, 'p208-表格目标.md'), [
    '# p208 表格目标',
    '',
    '目标首段。',
    '',
    '## 小节',
    '',
    '小节正文一段。',
    '',
  ].join('\n'), 'utf8')
  // P2-10（#287）引用完整 Live 操作：A 含唯一嵌入且自身无 frontmatter
  //（嵌入编辑器内的 fm 卡是全文档唯一的 Popover 目标）；B 带 frontmatter
  //（Popover 编辑链路）与正文（格式/表格命令目标）
  writeFileSync(path.join(wsDir, 'p210-操作嵌入.md'), [
    '# P2-10 操作嵌入',
    '',
    '![[p210-操作目标]]',
    '',
    '尾部段落。',
    '',
  ].join('\n'), 'utf8')
  writeFileSync(path.join(wsDir, 'p210-操作目标.md'), [
    '---',
    'tags:',
    '  - 甲',
    '---',
    '# p210 操作目标',
    '',
    '目标首段文字。',
    '',
    '目标次段。',
    '',
  ].join('\n'), 'utf8')
  // P2-05（#282）显式关闭确认：独立文件对（同目标两 occurrence——多端口
  // 丢弃去重断言；不与 p204 共享目标——dirty/回滚断言互不干扰）
  writeFileSync(path.join(wsDir, 'p205-关闭嵌入.md'), [
    '# P2-05 关闭嵌入',
    '',
    '![[p205-关闭目标]]',
    '',
    '中间段落。',
    '',
    '![[p205-关闭目标]]',
    '',
    '尾部段落。',
    '',
  ].join('\n'), 'utf8')
  writeFileSync(path.join(wsDir, 'p205-关闭目标.md'), [
    '# p205 关闭目标',
    '',
    '目标首段。',
    '',
    '目标次段。',
    '',
  ].join('\n'), 'utf8')
  // P2-12（#289）写入冲突三项选择：独立文件对（外部交错修改制造真实
  // 冲突暂停；compare 的 untitled/diff、discard、cancel 分径断言素材）
  writeFileSync(path.join(wsDir, 'p212-冲突嵌入.md'), [
    '# P2-12 冲突嵌入',
    '',
    '![[p212-冲突目标]]',
    '',
    '尾部段落。',
    '',
  ].join('\n'), 'utf8')
  writeFileSync(path.join(wsDir, 'p212-冲突目标.md'), [
    '# p212 冲突目标',
    '',
    '目标首段。',
    '',
    '目标次段。',
    '',
  ].join('\n'), 'utf8')
  // P2-13（#290）父标签关闭交接：交接嵌入（同目标两 occurrence + 一个从未
  // 编辑的干净目标——去重与「干净不开」断言素材）与冲突嵌入（关闭时未
  // 提交输入的当次三项选择素材）；各自独立文件对，不与 p204/p205/p212
  // 共享目标——dirty/回滚断言互不干扰
  writeFileSync(path.join(wsDir, 'p213-交接嵌入.md'), [
    '# P2-13 交接嵌入',
    '',
    '![[p213-交接目标]]',
    '',
    '中间段落。',
    '',
    '![[p213-交接目标]]',
    '',
    '![[p213-干净目标]]',
    '',
    '尾部段落。',
    '',
  ].join('\n'), 'utf8')
  writeFileSync(path.join(wsDir, 'p213-交接目标.md'), [
    '# p213 交接目标',
    '',
    '目标首段。',
    '',
    '目标次段。',
    '',
  ].join('\n'), 'utf8')
  writeFileSync(path.join(wsDir, 'p213-干净目标.md'), [
    '# p213 干净目标',
    '',
    '干净目标首段。',
    '',
  ].join('\n'), 'utf8')
  // P2-09（#286）递归引用直接父模式与逐层目标编辑：A→B→C 三份可区分文本；
  // B 内多形态孙位（独占行/混排/列表/引用/表格格内——嵌套跟随与逐层编辑
  // 的组合素材；装载/来源校验/循环走生产真链路）
  writeFileSync(path.join(wsDir, 'p209-递归父A.md'), [
    '# P2-09 递归父 A',
    '',
    '![[p209-递归B]]',
    '',
    'A 尾部段落。',
    '',
  ].join('\n'), 'utf8')
  writeFileSync(path.join(wsDir, 'p209-递归B.md'), [
    '# p209 递归 B',
    '',
    '![[p209-递归C]]',
    '',
    '前文混排 ![[p209-递归C|混排位]] 后文混排。',
    '',
    '- 列表项 ![[p209-递归C|列表位]] 列表余文',
    '',
    '> 引用文 ![[p209-递归C|引用位]] 引用余文',
    '',
    '| 格内头 | 普通头 |',
    '| --- | --- |',
    '| ![[p209-递归C\\|格内位]] | 普通格 |',
    '',
    'B 尾部段落。',
    '',
  ].join('\n'), 'utf8')
  writeFileSync(path.join(wsDir, 'p209-递归C.md'), [
    '# p209 递归 C',
    '',
    'C 首段正文。',
    '',
    'C 次段正文。',
    '',
  ].join('\n'), 'utf8')
  // P2-14（#291）组合收口：表格格内三层递归（A 表格 → B → C）组合素材 +
  // B 含代码块（代码卡复制经端口落宿主剪贴板的端到端素材）
  writeFileSync(path.join(wsDir, 'p214-组合父A.md'), [
    '# P2-14 组合父 A',
    '',
    '| 格头 | 普通头 |',
    '| --- | --- |',
    '| ![[p214-组合B\\|格内位]] | 普通格 |',
    '',
    'A 尾部段落。',
    '',
  ].join('\n'), 'utf8')
  writeFileSync(path.join(wsDir, 'p214-组合B.md'), [
    '# p214 组合 B',
    '',
    '![[p214-组合C]]',
    '',
    '```js',
    'const combo = 1',
    '```',
    '',
    'B 尾部段落。',
    '',
  ].join('\n'), 'utf8')
  writeFileSync(path.join(wsDir, 'p214-组合C.md'), [
    '# p214 组合 C',
    '',
    'C 首段正文。',
    '',
  ].join('\n'), 'utf8')
  writeFileSync(path.join(wsDir, 'p213-冲突嵌入.md'), [
    '# P2-13 冲突嵌入',
    '',
    '![[p213-冲突目标]]',
    '',
    '尾部段落。',
    '',
  ].join('\n'), 'utf8')
  writeFileSync(path.join(wsDir, 'p213-冲突目标.md'), [
    '# p213 冲突目标',
    '',
    '目标首段。',
    '',
    '目标次段。',
    '',
  ].join('\n'), 'utf8')
  for (const action of ['对比', '放弃']) {
    const prefix = `p213-双草稿${action}`
    writeFileSync(path.join(wsDir, `${prefix}父.md`),
      `# 双草稿父文档\n\n![[${prefix}B]]\n\n![[${prefix}C]]\n`, 'utf8')
    for (const target of ['B', 'C']) {
      writeFileSync(path.join(wsDir, `${prefix}${target}.md`),
        `# 双草稿目标 ${target}\n\n目标首段。\n\n目标次段。\n`, 'utf8')
    }
  }

  // P2-06/#283 悬停浮窗根引用内部 Live：默认阅读与手动切换/位置记忆链路
  writeFileSync(path.join(wsDir, 'p206-悬停Live.md'), [
    '# P2-06 悬停 Live',
    '',
    '指向 [[p206-编辑目标]] 的双链（Live 正文 Ctrl+悬停进入）。',
    '',
  ].join('\n'), 'utf8')
  writeFileSync(path.join(wsDir, 'p206-编辑目标.md'), [
    '# p206 编辑目标',
    '',
    '目标首段。',
    '',
    '目标次段。',
    '',
  ].join('\n'), 'utf8')
  writeFileSync(path.join(wsDir, '嵌入改写.md'), [
    '# 嵌入改写',
    '',
    '嵌入 ![[改名嵌入目标]] 与锚点 ![[改名嵌入目标#章节一|别名]]。',
    '',
  ].join('\n'), 'utf8')
  writeFileSync(path.join(wsDir, '改名嵌入目标.md'), [
    '# 改名嵌入目标',
    '',
    '正文。',
    '',
    '## 章节一',
    '',
    '章节内容。',
    '',
  ].join('\n'), 'utf8')
  // #248 表格格内嵌入：表头/数据格、转义别名与锚点形态（双模式挂载 +
  // 格内索引边与 rename 的转义保真观测素材）。别名管道一律写成 `\|`
  // （GFM 格内转义——不切列），rename 用例与 #222 的改名嵌入目标共用目标
  writeFileSync(path.join(wsDir, '嵌入表格样例.md'), [
    '# 嵌入表格样例',
    '',
    '| ![[嵌入目标\\|头别名]] | 短列 | 备注列 |',
    '| --- | --- | --- |',
    '| 前文 ![[嵌入目标]] 中 ![[改名嵌入目标#章节一\\|格内别名]] 后文 | 普通格 |',
    '| 无嵌入行 | 123 |',
    '',
  ].join('\n'), 'utf8')
  // #224 引用视图同步：独立父文档组（嵌入 + 悬停双链）与目标文档——
  // 未保存修改推送（applyEdit 不保存）、外部磁盘变化（writeFile/unlink/
  // 恢复）、订阅计数回落与自引用防循环的观测素材。目标正文含可断言的
  // 修改前/后标记文本
  writeFileSync(path.join(wsDir, '同步父文档.md'), [
    '# 同步父文档',
    '',
    '悬停 [[同步目标]] 与嵌入：',
    '',
    '![[同步目标]]',
    '',
    '![[同步目标2]]',
    '',
  ].join('\n'), 'utf8')
  writeFileSync(path.join(wsDir, '同步目标.md'), [
    '# 同步目标标题',
    '',
    '修改前正文：同步目标初始内容。',
    '',
  ].join('\n'), 'utf8')
  writeFileSync(path.join(wsDir, '同步目标2.md'), [
    '# 同步目标2标题',
    '',
    '目标二初始内容：外部磁盘变化前的正文。',
    '',
  ].join('\n'), 'utf8')
  // #249 引用组合链：生命周期串联（未保存编辑推送×浮层快速目标切换×
  // 模式切换往返×面板销毁）的独立观测素材——不与 #224 文档共用（共用
  // 样本会被早期用例修改保存，SYMBOL_WRAP_CRLF_DOC 教训）。正文含可
  // 断言的修改前标记文本；父文档两个普通双链作浮层快速切换的目标序列
  writeFileSync(path.join(wsDir, '组合链父文档.md'), [
    '# 组合链父文档',
    '',
    '悬停目标序列：[[组合链目标A]] 与 [[组合链目标B]]。',
    '',
    '![[组合链目标A]]',
    '',
    '![[组合链目标B]]',
    '',
  ].join('\n'), 'utf8')
  writeFileSync(path.join(wsDir, '组合链目标A.md'), [
    '# 组合链目标A标题',
    '',
    '组合链A初始正文段：修改前标记。',
    '',
  ].join('\n'), 'utf8')
  writeFileSync(path.join(wsDir, '组合链目标B.md'), [
    '# 组合链目标B标题',
    '',
    '组合链B初始正文段。',
    '',
  ].join('\n'), 'utf8')
  // #244 真宿主递归：B/C 分别位于不同目录，下一层同名相对链接只能
  // 从直接父文件目录解析；D 的 E 为第四层深度占位。
  mkdirSync(path.join(wsDir, 'ref-depth', 'one'), { recursive: true })
  mkdirSync(path.join(wsDir, 'ref-depth', 'two'), { recursive: true })
  mkdirSync(path.join(wsDir, 'ref-depth', 'three'), { recursive: true })
  writeFileSync(path.join(wsDir, '递归父文档.md'), '![[ref-depth/one/B]]\n', 'utf8')
  // #245 悬停根 B 复用同一 B→C→D 链；正文父文档自身不挂卡。
  writeFileSync(path.join(wsDir, '悬停递归.md'), '[[ref-depth/one/B]]\n', 'utf8')
  writeFileSync(path.join(wsDir, 'ref-depth', 'one', 'B.md'), '# B 一层\n\n![[../two/C]]\n', 'utf8')
  writeFileSync(path.join(wsDir, 'ref-depth', 'two', 'C.md'), '# C 二层\n\n![[../three/D]]\n', 'utf8')
  writeFileSync(path.join(wsDir, 'ref-depth', 'three', 'D.md'), '# D 三层\n\n![[E]]\n', 'utf8')
  writeFileSync(path.join(wsDir, 'ref-depth', 'three', 'E.md'), '# E 四层\n', 'utf8')
  // #246 混排/列表/引用容器：父文档 A 的嵌入与文字混排、在列表/引用/任务
  // 项与懒续行内；B 内含「文字混排的 C 引用」——宿主 validChildSource 的
  // 混排准入（不再要求独占行）沿真实子请求链验证。表格格内与链接域内
  // 保持占位文本不升级（#248 前）。
  writeFileSync(path.join(wsDir, '混排嵌入父文档.md'), [
    '# 混排嵌入父文档',
    '',
    '前文段落 ![[ref-depth/one/B 混排]] 后文段落。',
    '',
    '- 无序项 ![[ref-depth/one/B 混排]] 项内余文',
    '- 懒续项',
    '  续行 ![[ref-depth/one/B 混排]] 续余',
    '',
    '- [ ] 任务项 ![[ref-depth/one/B 混排]] 完成度',
    '',
    '> 引用前文 ![[ref-depth/one/B 混排]] 引用后文',
    '',
    '链接域 [文字 ![[ref-depth/one/B 混排]] 形态](https://e.example/x) 保持占位。',
    '',
    '| 列甲 | 列乙 |',
    '| --- | --- |',
    '| 单元 | 格内 ![[ref-depth/one/B 混排]] 占位 |',
    '',
  ].join('\n'), 'utf8')
  // B 的混排形态：文字混排 C + 引用内 C（宿主对 B 内混排子来源的准入）
  writeFileSync(path.join(wsDir, 'ref-depth', 'one', 'B 混排.md'), [
    '# B 混排一层',
    '',
    'B 前文 ![[../two/C]] B 后文。',
    '',
    '> 引用内 ![[../two/C]] 引用余',
    '',
  ].join('\n'), 'utf8')
  // 自引用：文档嵌入自身（A 嵌入 A——编辑自身后推送-重载不得循环）
  writeFileSync(path.join(wsDir, '同步自引用.md'), [
    '# 自引用文档',
    '',
    '![[同步自引用]]',
    '',
    '自引用正文：初始。',
    '',
  ].join('\n'), 'utf8')
  // #219 局部范围矩阵目标：文件名含中文与空格（链接 percent-decode 与
  // 双链字面路径两种写法解析到同一目标），行尾 CRLF（宿主 LF 换算矩阵：
  // 章节/块 range 经 NewlineCoordinator 换算后过滤结果与 LF 文档同构）
  writeFileSync(path.join(wsDir, '悬停 局部目标.md'), [
    '# 局部目标总览',
    '',
    '顶部段（章节甲外）。',
    '',
    '## 章节甲',
    '',
    '甲段一。',
    '',
    '- 列表项一',
    '- 列表项二 ^hover-blk',
    '',
    '## 章节乙',
    '',
    '乙段（章节甲外）。',
    '',
  ].join('\r\n'), 'utf8')
  // #220 来源资源目标：位于子目录 hover-assets/（成型 frontmatter + 相对
  // 图片 + 内部双链）——图片 res.png 与双链目标 资源内链目标.md 都只在该
  // 子目录内存在，按 A 目录/根解析必 not-found，B 身份解析才能命中
  mkdirSync(path.join(wsDir, 'hover-assets'), { recursive: true })
  writeFileSync(path.join(wsDir, 'hover-assets', '悬停 资源目标.md'), [
    '---',
    'title: 资源目标',
    'kind: note',
    '---',
    '',
    '# 资源目标标题',
    '',
    '![资源图](res.png)',
    '',
    '内部双链 [[资源内链目标]] 与子目录说明段。',
    '',
  ].join('\n'), 'utf8')
  writeFileSync(path.join(wsDir, 'hover-assets', 'res.png'), Buffer.from(TINY_PNG_BASE64, 'base64'))
  writeFileSync(path.join(wsDir, 'hover-assets', '资源内链目标.md'), [
    '# 资源内链目标',
    '',
    '只在 hover-assets 子目录内存在的目标（B 身份解析的命中判据）。',
    '',
  ].join('\n'), 'utf8')
  // P2-11（#288）嵌入内部 Live 的 B 目录资源：父文档在根目录、目标 B 在
  // 子目录 embed-assets/ 内——图片 only-in-b.png、内链目标（普通链接与双链
  // 双形态）都只在该子目录存在，按 A 目录/根解析必 not-found；B 粘贴资产
  // 的 same-dir+assets 目录（embed-assets/assets/）也按 B 归属（磁盘位置
  // 断言：根目录不得出现新资产）
  writeFileSync(path.join(wsDir, 'p211-资源嵌入.md'), [
    '# 嵌入资源父文档',
    '',
    '![[embed-assets/嵌入资源目标]]',
    '',
    '尾部段落。',
    '',
  ].join('\n'), 'utf8')
  mkdirSync(path.join(wsDir, 'embed-assets'), { recursive: true })
  writeFileSync(path.join(wsDir, 'embed-assets', '嵌入资源目标.md'), [
    '# 嵌入资源目标标题',
    '',
    '![B 图](only-in-b.png)',
    '',
    '[B 链接](内链目标.md) 与双链 [[B内双链目标]]。',
    '',
  ].join('\n'), 'utf8')
  writeFileSync(path.join(wsDir, 'embed-assets', 'only-in-b.png'), Buffer.from(TINY_PNG_BASE64, 'base64'))
  writeFileSync(path.join(wsDir, 'embed-assets', '内链目标.md'), '# 内链目标\n\n只在 embed-assets 内的普通链接目标。\n', 'utf8')
  writeFileSync(path.join(wsDir, 'embed-assets', 'B内双链目标.md'), '# B内双链目标\n\n只在 embed-assets 内的双链目标。\n', 'utf8')
  writeFileSync(path.join(wsDir, 'wikilink-target.md'), WIKILINK_TARGET_DOC, 'utf8')
  writeFileSync(path.join(wsDir, 'wikilink-crlf-target.md'), WIKILINK_CRLF_TARGET_DOC, 'utf8')
  // #376 T01 双链联想：来源 + 同目录/子目录目标（候选按来源相对路径插入）；
  // 同目录目标带标题（T04 起标题联想的真实目标）
  mkdirSync(path.join(wsDir, '联想目录'), { recursive: true })
  writeFileSync(path.join(wsDir, '联想目录', '联想来源.md'), '来源正文\n', 'utf8')
  writeFileSync(path.join(wsDir, '联想目录', '同目录目标.md'), '# 同目录标题\n\n同目录目标正文\n', 'utf8')
  writeFileSync(path.join(wsDir, '子目录目标.md'), '子目录目标正文\n', 'utf8')
  // #379 T04 标题联想：多级标题 + 重复标题（「预算」两处——重名候选独立
  // 身份与 toast 风险提示载体）+ 围栏内伪标题（枚举排除断言）
  writeFileSync(path.join(wsDir, '联想目录', 'T04目标.md'), [
    '# 概述',
    '',
    'T04 目标正文。',
    '',
    '## 预算',
    '',
    '第一处预算内容。',
    '',
    '# 预算',
    '',
    '第二处预算内容（与 ## 预算 同名——规范化口径命中）。',
    '',
    '## 附录',
    '',
    '```md',
    '# 围栏内伪标题（不进候选）',
    '```',
    '',
    '围栏后正文。',
    '',
  ].join('\n'), 'utf8')
  // #377 T02 全文件清单：未被引用的资源候选（png/pdf/音视频/文本命中空
  // 查询；.pyc 为 other——仅记名不进空查询、可被有查询命中）+ 默认排除域
  // 内文件（node_modules 不入清单）。T02 独立来源文档避免污染 T01 现场
  writeFileSync(path.join(wsDir, '联想目录', 'T02来源.md'), 'T02 正文\n', 'utf8')
  writeFileSync(path.join(wsDir, '联想目录', 'T02素材-配图.png'), Buffer.from(TINY_PNG_BASE64, 'base64'))
  writeFileSync(path.join(wsDir, '联想目录', 'T02素材-手册.pdf'), '%PDF-1.4 T02 sample\n', 'utf8')
  writeFileSync(path.join(wsDir, '联想目录', 'T02素材-片段.mp4'), 'T02 video sample\n', 'utf8')
  writeFileSync(path.join(wsDir, '联想目录', 'T02素材-说明.txt'), 'T02 text sample\n', 'utf8')
  writeFileSync(path.join(wsDir, '联想目录', 'T02素材-cache.pyc'), 'T02 compiled\n', 'utf8')
  mkdirSync(path.join(wsDir, 'node_modules', 'T02pkg'), { recursive: true })
  writeFileSync(path.join(wsDir, 'node_modules', 'T02pkg', 'T02素材-排除.png'), Buffer.from(TINY_PNG_BASE64, 'base64'))
  // #385 V7：目录链接不跟随——链接目录下文件不进清单、归属只认真实路径。
  // Windows 用 junction（无需特权，目标须绝对路径），POSIX 用 dir symlink；
  // 建链失败（受限环境）跳过链接，对照断言（真实路径恰一条候选）仍有效
  mkdirSync(path.join(wsDir, '联想目录', '链接目标目录'), { recursive: true })
  writeFileSync(path.join(wsDir, '联想目录', '链接目标目录', '链接内文件.md'), '链接目录正文\n', 'utf8')
  try {
    const linkTarget = path.resolve(wsDir, '联想目录', '链接目标目录')
    const linkPath = path.join(wsDir, '联想目录', '目录链接')
    symlinkSync(linkTarget, linkPath, process.platform === 'win32' ? 'junction' : 'dir')
  } catch {
    // 建不了链接的环境：链接回归检测退化为普通真实路径候选（无害）
  }
  // #162 复制块链接：frontmatter 头区（不接管断言）、标题行/普通段/表格/
  // 既有 id 段（菜单两态与零写回断言载体）；#183 补围栏行（统一菜单降级
  // 矩阵的围栏区断言载体）
  writeFileSync(path.join(wsDir, 'block-menu.md'), [
    '---',
    'title: 块菜单',
    '---',
    '',
    '# 块菜单标题',
    '',
    '右键目标段落。',
    '',
    '| a | b |',
    '|---|---|',
    '| 1 | 2 |',
    '',
    '```js',
    'const fence = 1',
    '```',
    '',
    '已有 id 段落 ^keep9',
    '',
  ].join('\n'), 'utf8')
  // #437 表格专属右键簇：顶层表（结构/选择/复制/层级载体）与单层引用表
  //（层级两项与网格渲染的引用表载体）
  writeFileSync(path.join(wsDir, 'table-cluster.md'), [
    '前文段落。',
    '',
    '| a | b |',
    '|---|---|',
    '| 1 | 2 |',
    '',
    '> | q1 | q2 |',
    '> |---|---|',
    '> | 5 | 6 |',
    '',
    '结尾段落。',
    '',
  ].join('\n'), 'utf8')
  // #439 链接场景项：四类链接（双链别名/普通外链编码/autolink/宽松链接）
  // 与普通段、表格格内链接——呈现与复制/打开端到端断言载体
  writeFileSync(path.join(wsDir, 'menu-links.md'), [
    '---',
    'title: 链接菜单',
    '---',
    '',
    '看 [[双链 笔记|别名]] 尾',
    '',
    '看 [链接文字](https://example.com/a%20b?q=1) 尾',
    '',
    '普通段落一行',
    '',
    '| [[格内链]] | b |',
    '|---|---|',
    '| 1 | 2 |',
    '',
  ].join('\n'), 'utf8')
  mkdirSync(path.join(wsDir, 'dup'), { recursive: true })
  writeFileSync(path.join(wsDir, 'dup', '甲.md'), '# 重名甲（dup 目录）\n', 'utf8')
  mkdirSync(path.join(wsDir, 'other'), { recursive: true })
  writeFileSync(path.join(wsDir, 'other', '甲.md'), '# 重名甲（other 目录）\n', 'utf8')
  writeFileSync(path.join(wsDir, 'CaseNote.md'), '# 大小写目标\n英文命名的目标笔记。\n', 'utf8')
  // #278 P2-01 真宿主探针 fixture：每用例独立文件对（-a.md = 面板甲 A，
  // -b.md = 引用目标乙 B；hand 用例另有 -c.md 旁观丙）。用例各自把缓冲与
  // 磁盘还原回以下字节后结束，跨用例零污染。
  for (const name of ['save', 'guard', 'route', 'pf', 'share', 'atomic', 'revert', 'late', 'ro', 'diff', 'diff-fail', 'recycle', 'hand', 'hand2', 'inflight', 'clean']) {
    writeFileSync(path.join(wsDir, `p201-${name}-a.md`), `# P2-01 ${name} 甲面板\n\n甲正文行\n`, 'utf8')
    writeFileSync(path.join(wsDir, `p201-${name}-b.md`), `P2-01 ${name} 乙第一行\n乙第二行\n`, 'utf8')
  }
  writeFileSync(path.join(wsDir, 'p201-hand-c.md'), 'P2-01 hand 旁观丙\n', 'utf8')
  // #375 V01 真宿主探针 fixture：补写块 ID 与尽力撤销的协调路径验证。
  // -a.md = 来源甲（custom editor 打开）；-b.md = 目标乙（仅 openTextDocument
  // 装载，无标签）；mod2 为标记改写变体的独立目标。每用例把缓冲与磁盘还原
  // 回以下字节后结束，跨用例零污染。
  writeFileSync(path.join(wsDir, 'v01-cross-a.md'), '# V01 跨文档甲\n\n跨文档甲正文与落点锚。\n', 'utf8')
  writeFileSync(path.join(wsDir, 'v01-cross-b.md'), 'v01 跨文档目标段落行一\n目标段落行二\n\n后续段落与目标块以空行相隔。\n', 'utf8')
  writeFileSync(path.join(wsDir, 'v01-same-a.md'), 'v01 同文档段落行一\n同文档段落行二\n\n同文档落点锚正文。\n', 'utf8')
  writeFileSync(path.join(wsDir, 'v01-dirty-a.md'), '# V01 未保存甲\n\n未保存甲正文与落点锚。\n', 'utf8')
  writeFileSync(path.join(wsDir, 'v01-dirty-b.md'), 'v01 dirty 目标段行一\ndirty 段行二\n', 'utf8')
  writeFileSync(path.join(wsDir, 'v01-morph-a.md'), '# V01 形态甲\n\n形态甲正文与落点锚。\n', 'utf8')
  // 形态矩阵：段落 / 无空行连续列表（整体一块）/ 围栏 + 已有 id 三落点
  // （行尾 ^keep01、跨空行独立行 ^stand01、紧贴独立行 ^tight01）+ 结尾无 id 段
  writeFileSync(path.join(wsDir, 'v01-morph-b.md'), [
    'v01 形态学段落一',
    '形态学段落行二',
    '',
    '- 形态列表项一',
    '- 形态列表项二',
    '',
    '```js',
    'const fence = 1',
    '```',
    '',
    '已有行尾 id 段落 ^keep01',
    '',
    '独立行 id 上方段落',
    '',
    '^stand01',
    '',
    '紧贴独立行段落',
    '^tight01',
    '',
    '结尾无 id 段落',
  ].join('\n') + '\n', 'utf8')
  writeFileSync(path.join(wsDir, 'v01-mod-a.md'), '# V01 修改甲\n\n修改甲正文与落点锚。\n', 'utf8')
  writeFileSync(path.join(wsDir, 'v01-mod-b.md'), 'v01 修改目标段行一\n修改目标段行二\n\n后续段落。\n', 'utf8')
  writeFileSync(path.join(wsDir, 'v01-mod2-b.md'), 'v01 修改目标段行一\n修改目标段行二\n\n后续段落。\n', 'utf8')
  writeFileSync(path.join(wsDir, 'v01-fail-a.md'), '# V01 失败甲\n\n失败甲正文与落点锚。\n', 'utf8')
  writeFileSync(path.join(wsDir, 'v01-fail-b.md'), 'v01 失败目标段行一\n失败目标段行二\n', 'utf8')
  writeFileSync(path.join(wsDir, 'v01-close-a.md'), '# V01 关闭甲\n\n关闭甲正文与落点锚。\n', 'utf8')
  writeFileSync(path.join(wsDir, 'v01-close-b.md'), 'v01 关闭目标段行一\n关闭目标段行二\n', 'utf8')
  // #380 T05 块联想端到端：来源 A + 跨文档目标 B（无 id 块/已有 id 块/列表/
  // 围栏）+ 同文档目标（合笔路径）
  writeFileSync(path.join(wsDir, 't05-a.md'), '# T05 来源\n\n来源落点锚\n', 'utf8')
  writeFileSync(path.join(wsDir, 't05-b.md'), [
    't05 跨文档目标段落行一',
    '目标段落行二',
    '',
    '已有 id 段落 ^t05keep',
    '',
    '- 列表项一',
    '- 列表项二',
    '',
    '```js',
    'const x = 1',
    '```',
    '',
  ].join('\n'), 'utf8')
  writeFileSync(path.join(wsDir, 't05-same.md'), 't05 同文档段落行一\n同文档段落行二\n\n同文档落点锚\n', 'utf8')
  // #882：启动时纳入生产文件目录，不依赖新建文件的监听回调时序。
  writeFileSync(path.join(wsDir, 'badgelinksource.md'), '[[badgelinktar|alias]]', 'utf8')
  writeFileSync(path.join(wsDir, 'badgelinktarget.md'), 'badgeParagraph\nsecond line\n\n## Badge heading\n', 'utf8')
  // #381 T06 表格及引用内部 Live 联想：来源 A（嵌入 B）+ 目标 B（子目录，
  // 含表格）+ C（无 id 块）+ 同名文件（根/sub 各一，目录区分候选）
  mkdirSync(path.join(wsDir, 'sub'), { recursive: true })
  writeFileSync(path.join(wsDir, 't06-a.md'), [
    '# T06 来源甲',
    '',
    '![[sub/t06-b.md]]',
    '',
    '来源甲正文。',
    '',
  ].join('\n'), 'utf8')
  writeFileSync(path.join(wsDir, 'sub', 't06-b.md'), [
    '# T06 目标乙',
    '',
    '目标乙正文与落点。',
    '',
    '| 单元格 | 说明 |',
    '| --- | --- |',
    '| [[ ]] | t |',
    '',
  ].join('\n'), 'utf8')
  writeFileSync(path.join(wsDir, 'sub', 't06-c.md'), 't06 子目录无 id 段落行一\n子目录段落行二\n', 'utf8')
  writeFileSync(path.join(wsDir, 't06-c.md'), 't06 根目录段落（与 sub 同名文件）\n', 'utf8')
  return { largeDocLines: LARGE_DOC_LINES }
}
