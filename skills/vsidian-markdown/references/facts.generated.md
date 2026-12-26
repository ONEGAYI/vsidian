<!-- 由 scripts/genSkills.mjs 从仓库单一事实源自动生成，禁止手改；更新后运行 npm run gen:skills -->

# Vsidian 语法事实速查表（自动同步）

> 适配基线：**Vsidian v1.27.0** · 事实源：`src/shared/calloutSyntax.ts`、`codeLangs.ts`、`imageSize.ts`、`markdownDoc.ts`、`styleContract.ts`。

## 1. 数值与解析边界

| 能力 | 现行契约边界 |
| --- | --- |
| 图片百分比缩放上限 | `1%`–`1000%`（允许小数，按固有宽度等比；越界或 `0%` 降级为普通文本） |
| YAML Frontmatter 扫描上限 | 文档首行起最多 `8192` 个 UTF-16 代码单元（JS 字符串长度）：闭合围栏落在窗口外时不识别为 Frontmatter，两视图按普通 Markdown 处理 |
| YAML Frontmatter 属性卡降级 | 闭合围栏在扫描窗口内且已识别为 Frontmatter，但含嵌套对象、多行标量、零缩进序列或非法 YAML 时降级为高亮 YAML 源码（不丢内容） |
| 未知 Callout 类型回落 | 视觉回落 `note` 外观，同时保留原小写 `data-callout` 供自定义 CSS 命中 |

## 2. 内置 Callout 类型与别名（13 类）

| 规范类型 | 别名 | 默认色变量 | 默认图标 |
| --- | --- | --- | --- |
| `note` | — | `--callout-default` | `lucide-pencil` |
| `abstract` | `summary`、`tldr` | `--callout-summary` | `lucide-clipboard-list` |
| `info` | — | `--callout-info` | `lucide-info` |
| `todo` | — | `--callout-todo` | `lucide-check-circle-2` |
| `tip` | `hint`、`important`（独立变量 `--callout-important`） | `--callout-tip` | `lucide-flame` |
| `success` | `check`、`done` | `--callout-success` | `lucide-check` |
| `question` | `help`、`faq` | `--callout-question` | `help-circle` |
| `warning` | `caution`、`attention` | `--callout-warning` | `lucide-alert-triangle` |
| `failure` | `fail`、`missing` | `--callout-fail` | `lucide-x` |
| `danger` | `error` | `--callout-error` | `lucide-zap` |
| `bug` | — | `--callout-bug` | `lucide-bug` |
| `example` | — | `--callout-example` | `lucide-list` |
| `quote` | `cite` | `--callout-quote` | `quote-glyph` |

## 3. 内置代码块语法高亮语言（46 种）

普通围栏按首词匹配，不区分大小写；未知语言按纯文本显示并保留原标签。超过 4096 行的代码块自动回退纯文本。

组合 Diff 围栏例外：`diff&cpp` 与 `cpp & diff` 等价，忽略 `&` 两侧空白，支持下表的高亮语言及别名。增删行保留语言高亮，只加红绿底色；未知语言回退到普通 `diff`。详见[差异行示例](blocks-and-html.md#6-用-diff-围栏展示代码改动)。

| 规范标识 | 显示名 | 别名 |
| --- | --- | --- |
| `javascript` | JavaScript | `js`、`jsx`、`mjs`、`cjs` |
| `typescript` | TypeScript | `ts`、`tsx` |
| `json` | JSON | — |
| `jsonc` | JSONC | — |
| `json5` | JSON5 | — |
| `html` | HTML | `htm` |
| `css` | CSS | — |
| `python` | Python | `py` |
| `shell` | Shell | `sh`、`bash`、`zsh`、`shellscript` |
| `powershell` | PowerShell | `ps1`、`pwsh` |
| `c` | C | — |
| `cpp` | C++ | `cc`、`c++` |
| `java` | Java | — |
| `go` | Go | `golang` |
| `rust` | Rust | `rs` |
| `sql` | SQL | — |
| `postgresql` | PostgreSQL | `pgsql`、`postgres` |
| `mysql` | MySQL | — |
| `sqlite` | SQLite | — |
| `yaml` | YAML | `yml` |
| `markdown` | Markdown | `md` |
| `verilog` | Verilog | `systemverilog`、`sv` |
| `tcl` | Tcl | — |
| `vhdl` | VHDL | `vhd` |
| `toml` | TOML | — |
| `ini` | INI | `properties` |
| `xml` | XML | — |
| `dockerfile` | Dockerfile | `docker` |
| `cmake` | CMake | — |
| `diff` | Diff | `patch` |
| `csharp` | C# | `c#`、`cs` |
| `kotlin` | Kotlin | `kt`、`kts` |
| `swift` | Swift | — |
| `dart` | Dart | — |
| `ruby` | Ruby | `rb` |
| `lua` | Lua | — |
| `r` | R | — |
| `julia` | Julia | `jl` |
| `scss` | SCSS | — |
| `less` | LESS | — |
| `php` | PHP | — |
| `graphql` | GraphQL | `gql` |
| `makefile` | Makefile | `make`、`mk` |
| `spice` | SPICE | `sp`、`ngspice`、`hspice` |
| `protobuf` | Protocol Buffers | `proto` |
| `text` | Plain text | `plaintext`、`txt` |

## 4. 当前不支持项与跨视图已知边界（11 项）

下表直接投影自 `src/shared/styleContract.ts` 的 `content-limits` 登记项；若某项在后续版本实现并解除限制，本表会随 `npm run gen:skills` 自动更新。

| 语法 / 机制 | 涉及视图 | 现行边界 |
| --- | --- | --- |
| `.cm-hashtag / .tag` | 不支持 | 标签（#tag）语法未实现：出现在片段中不命中（不报错也不生效）。 |
| `文档内 <style>（data-vsidian-doc-scope 标记面 / style[data-vsidian-doc-style] 产物元素）` | live / reading | 文档内 `<style>` 的隔离装载（#569/T04，T01 探针 b2 路线）：全文源码顺序收集（块级与行内、含容器内降级块；代码/注释/frontmatter 内的字面 `<style>` 不收集）经 CSSOM 逐选择器改写为 :where([data-vsidian-doc-scope=…]) :is(原选择器)（:where 归零前缀特异性、:is 保留原特异性、伪元素拆 :is 之外；@media/@supports/@layer/@container 递归下钻、CSS 嵌套 & 代换、@keyframes/@font-face/@import/@property 原样保留——文档级名字空间，嵌套同名冲突属既有 CSS 语义）。产物挂 head 末尾**后置于 CSS 片段链**（同特异性文档胜——就近直觉；片段启停/排序/契约不受影响）。作用域：仅本篇渲染正文（Markdown 块与原生 HTML 块的渲染根逐块携带标记，系统 chrome——工具栏/源码层/嵌入卡壳——不携带）；嵌入视图按 canonicalRefTargetKey 派生键各守容器，同一目标多实例共享产物、释放归零移除。**:root/body/html 改写后失活**（不翻译选择器语义——Obsidian 式文档根映射留待用户反馈，登记在案）。:where 前缀使文档规则特异性=原选择器特异性——片段类(0,1,0) 仍胜文档标签(0,0,1)。样式失配不提示错误（正常 CSS 结果）；url()/@import 资源按样式所属 Markdown 解析归后续票。 |
| `.callout 及其 data 属性` | live / reading | 历史限制（#653/T02 起部分解除，#654/T03、#655/T04、#657/T06、#673/T05 逐票收口）：note 与未知类型回落之上，全类型与别名（13 规范类型 + 14 别名 + important 独立变量）、富标题（既有行内格式/链接复用解析与净化）、多层嵌套与列表/引用容器组合的双模式呈现（#653/#654）、折叠状态机与箭头（#655）、CSS 原名变量全量登记（含 --callout-icon 公开自定义：锁版 Lucide ID + 净化 SVG、--callout-blend-mode、border 三件套消费——#657）、Live 容器视觉迁 BlockWrapper（#673/T05：非列表内 callout 真容器四边 border/四向 padding，嵌套后代选择器与 [data-callout-depth] 可达；**列表内 callout 仍为行级拼贴边界**）均已支持，见 callout / var-callout-color 条目。源文转换与三级类型菜单（#656/T05）、类型菜单实际配色预览与逐项分隔（#658/T07）、悬停/嵌入/PDF 场景的 --callout-icon 注入与收口（#659/T08）已随批次交付。 |
| `.task-list-item[data-task="x"] 等` | live / reading | 任务扩展勾选状态不支持：仅空格 / x / X 三态。 |
| `.markdown-embed / 嵌入结构` | live / reading | 嵌入（![[…]]）的部分边界（#222 起独占正文一行的嵌入在 Reading 侧渲染为引用卡片、#223 起在 Live 侧挂载同款卡片并支持光标驱动源码显隐，见 reading-embed-card / live-embed-widget；#244/#245 起独占行在正文卡片与悬停浮层内递归展开；#246 起 Reading 侧混排（行内有其他内容）与列表/引用容器内的嵌入升级为流内卡片，见 reading-embed-mixed；#247 起 Live 侧混排与列表/引用/任务/懒续行容器内的嵌入同挂卡片、隐藏态只替换嵌入精确区间——前后文/列表标记/任务控件/引用前缀/缩进保留，见 live-embed-widget；#248 起表格格内（表头/数据格，含 \\| 别名等转义形态按格内语义解码——目标/inner 为解码语义、区间为原始源文）双模式同升级为格内卡片）：Live/Reading 链接文字域内保持源文/占位（块级卡片在行内链接域属非法呈现）；嵌入内容写入不支持。双链残缺形态按原文显示；blockquote 块已支持。 |
| `.cm-quote（span 级）` | live | 不生成引用语法专用 span：live 侧引用别名仅行级 .HyperMD-quote；Obsidian 的 span 级 .cm-quote token 类不承诺。非空选区的内部通用补绘 span 不属于引用语法接口。 |
| `双链 is-unresolved 区分（按目标存在与否变色）` | live / reading | 不做：显示时不查询工作区，避免为样式引入索引/查找。双链一律同色呈现。 |
| `引用式链接/图片（[t][ref]）live 侧` | live | 引用式链接/图片：阅读视图由 markdown-it 完整解析（可点击）；live 视图不解析引用定义、按源码呈现（Ctrl+单击不跳转）——跨视图行为差异。 |
| `行内代码内 \| 的表格拆分跨视图差异` | reading | markdown-it 不识别行内代码内的 \|：含该形态的表格在阅读视图错切或降级为段落；live 侧按 GFM 规范正确拆分（偏差记录于 docs/perf/2026-09-table-cell-editing.md「已知限制」）。 |
| `阅读视图虚拟化（全文 DOM 非常驻）` | reading | 阅读视口外块不存在于 DOM：依赖「全文 DOM 常驻」的片段（全局 :nth-child 定位、跨屏兄弟/后代选择器、假设完整内容高度的滚动条计算）与按需挂载冲突。滚动回视口的块重新挂载并继承文档级样式。 |
| `查找高亮与隐藏标记区的交叉形态` | live | 当前匹配的 replace 装饰优先于查找高亮：命中区间落在被折叠的隐藏标记（如链接语法标记）内时查找高亮不可见；匹配计数与步进不受影响（按全文文本模型计算）。 |
