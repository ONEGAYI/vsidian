# 块级语法、HTML 与文档样式参考

本参考补充 Callout、脚注、YAML Frontmatter、原生 HTML 与文档内 `<style>` 的精确写法边界。数值上限与内置类型全表以自动同步文件 [语法事实速查表](facts.generated.md) 为准。

## 1. Callout 提示块

- **语法形态**：在引用块首段首行写 `> [!类型]` + 可选折叠标记（`+` 默认展开 / `-` 默认收起）+ 可选显式标题。
  - 类型名大小写不敏感，须为单个 `[A-Za-z0-9_-]+` 标识符；`]` 或 `+`/`-` 后若跟标题必须留至少一个空白字符，否则整体降级为普通引用块。
  - 显式标题支持行内格式（粗体、代码、公式、链接等）；省略标题时默认把类型名连字号换空格并首字母大写显示。
  - 13 个规范类型与 14 个别名（含 `important` 归 `tip` 语义但具备独立 `--callout-important` 变量）见 [语法事实速查表](facts.generated.md)。
  - 自定义未知类型（如 `> [!my-box]`）合法：视觉回落 `note` 外观，同时保留 `data-callout="my-box"` 供自定义 CSS 命中。
- **嵌套与导出**：支持多层嵌套 Callout 以及列表/引用内组合；折叠态为纯视图内存态不改源文；PDF 导出时所有 Callout 均完整展开。

## 2. 脚注

- **两种写法**：
  - 引用式：`正文[^标签]`，配合文末定义 `[^标签]: 注释内容`（标签可为数字或中文/英文名称；多段续行缩进两个空格）。
  - 行内式：`正文^[行内注释内容]`（双视图与引用式共同按首次出现顺序连续编号）。
- 同一标签多次引用共享同一编号；避免把脚注定义写在未闭合的代码围栏之后。

## 3. YAML Frontmatter 属性表格

- **识别为 Frontmatter 的条件**：`---` 位于文档首行、闭合于未缩进的 `---` 或 `...`，且闭合围栏完整落在文档首起 [语法事实速查表](facts.generated.md) 登记的 UTF-16 代码单元扫描窗口内（按 JS 字符串长度计，非 UTF-8 字节数）。
- **成型为属性卡片的条件**：已识别为 Frontmatter 且根为映射表，每个字段值为**简单标量**（字符串、数字、布尔、日期、空值）或**字符串数组**（行内 `[a, b]` 或带缩进的多行 `- item`）。
- **两种不同降级路径（勿混淆）**：
  1. **超出扫描窗口（未识别为 Frontmatter）**：闭合围栏落在 `8192` 个 UTF-16 代码单元之外（或未闭合）时，解析器返回未命中，两视图整体按**普通 Markdown** 处理。
  2. **已识别为 Frontmatter，但降级为高亮 YAML 源码**（内容安全保留、不丢稿，但不再呈现属性表）：闭合围栏在窗口内，但包含嵌套对象、对象数组、多行块标量（`|` / `>`）、YAML 锚点与别名、零缩进块序列（例如 `tags:\n- a` 无缩进）、含空 `null` 项的数组或 YAML 语法错误。

## 4. 原生 HTML 与安全净化

Vsidian 支持块级与行内原生 HTML（含合并单元格表格、`<details><summary>`、表单控件、`<audio>`/`<video>`、沙箱 `<iframe>`、SVG 与 MathML），同时执行严格安全净化：

- **自动剥离或禁用**：`<script>`、所有 `on*` 事件属性、`javascript:`、`formaction`、`autofocus`、`data-vsidian-*` 内部标记，以及 SVG 动画劫持 `href`/`on*` 的写法。
- **配对容器跨空行**：顶层配对标签（如 `<details>`、`<section>`）不因空行截断，容器内部被空行隔开的 Markdown 块会继续按 Markdown 渲染；紧连无空行的 HTML 片段内不递归解析 Markdown。
- **透明居中/对齐外壳**：独占 HTML 块且无属性或仅带 `align="left|center|right|justify"` 的 `<div>...</div>` 只传递对齐，不包裹多余壳层。
- **媒体与 `<iframe>` 约束**：
  - 相对资源路径（`img[src]`、媒体 `src`/`poster`、SVG `image[href]`、`iframe[src]`）按所属笔记目录解析；
  - 音视频放行本地与 `https:`（禁 `http:`/`data:`/`blob:`）；
  - `<iframe>` 强制覆写 `sandbox`：仅纯 `src="https://..."` 允许脚本（且无 `allow-same-origin`），`srcdoc` 与本地页一律禁脚本且禁止嵌套 `iframe`。
- **HTML 不可见片段**：纯空锚点如 `<a id="sec1"></a>` 在默认设置下隐藏（用户可在设置开启「HTML 源码淡显」）。

## 5. 文档内 `<style>` 作用域规则（b2 隔离）

在单篇笔记内直接写 `<style>...</style>` 时，Vsidian 会按全文顺序收集并自动改写为 `:where([data-vsidian-doc-scope=...]) :is(原选择器)`，确保主文档与各嵌入文档互不污染、也不污染工具栏和源码层：

- **写类或属性选择器，不要写 `:root` / `body` / `html`**：这三类根选择器经前缀改写后会自然失活。
- **Live 与阅读的标签选择器差异**：在阅读模式里 `h1`、`p`、`table` 命中原生 HTML 标签；在 Live 模式里只有原生 HTML 块能被纯标签选择器命中，普通 Markdown 块请使用公开类名或改写为全局 CSS 片段（使用 `vsidian-css` 技能）。
- **层叠优先级**：文档内 `<style>` 挂在 CSS 片段之后，同特异性下文档样式胜出；`:where(...)` 不抬高特异性。
- **at-rule 行为**：`@media`、`@supports`、`@layer`、`@container` 与 CSS 嵌套 `&` 均递归隔离；`@keyframes`、`@font-face`、`@property`、`@import` 保留文档级顶层形态。
- **不要把示例 `<style>` 放进未围栏正文**：围栏代码、行内代码、HTML 注释与 Frontmatter 内的字面 `<style>` 不会被收集生效。
