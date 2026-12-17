# 图表与附加组件语法参考

本参考区分 **Vsidian 内置 Mermaid（Pele 引擎）** 与 **需额外安装的配套附加组件语法**。

## 1. 内置 Mermaid（本地 Pele 引擎，开箱即用）

使用 ` ```mermaid ` 围栏代码块，双视图本地渲染、自动联动明暗主题，支持全屏缩放、复制 PNG / SVG 源码与导出。

### Vsidian 流程图增强能力
- **图片节点**：支持 `A@{ img: "assets/logo.png", w: 64, h: 64 }`，也兼容旧标签中仅含单张 `<img>` 的写法（离线导出建议内嵌图片；本地路径受当前视图资源权限约束）。
- **本地 Font Awesome 4 图标**：支持 `A@{ icon: "fa:fa-car" }` 或标签内行内写法 `fa:fa-car`，图标随扩展本地提供，无需联网。
- **图内公式**：标签内可直接写 `$$x^2 + y^2$$`（按两倍分辨率嵌入 SVG）。

### 配置与样式边界
- 支持 YAML frontmatter `config` 块与 `%%{init: ...}%%` 配置主题、颜色、字体（`config.fontFamily` / `config.fontSize`）、流程图间距、折行宽度与曲线。
- 支持 `classDef`、`style` 与常用 `themeCSS` 绘制属性（作用域限当前图，不加载外部样式）。
- **已知边界**：
  - `layout: elk` 会映射到圆角折线，ELK 专有布局参数不生效，节点位置可能与外部 Mermaid 略有差异；
  - 避免依赖旧版 Mermaid 内部 DOM 结构、任意 HTML 或外部图标包；
  - 仅流程图节点标签的字号/粗斜体会参与折行和节点尺寸重算，整图改字体优先用 `config.fontFamily` 与 `config.fontSize`。

## 2. 可选配套附加组件（严禁未经确认擅自输出）

以下语法**不属于 Vsidian 核心内置能力**，仅在**用户明确要求或确认已安装对应附加组件**时使用；纯核心版用户文档请回退到内置 Mermaid / KaTeX / 标准图片。

| 配套组件 | 扩展 ID | 启用后的增量语法 | 关键写作守则 |
| :--- | :--- | :--- | :--- |
| **Vsidian Block Renderers** | `ONEGAYI.vsidian-block-renderers` | `wavedrom` / `wavejson`（时序波形、寄存器位域 `reg`、逻辑门 `assign`）；`tikz` / `tikzjax`（TikZ / CircuiTikZ / PGFPlots） | WaveDrom 仅写纯数据 JSON / JSON5，**禁写 JS 函数或表达式**；TikZ 便携引擎可写单条 `\draw` 或 `tikzpicture` 环境，引用外部 CSV / 子图或完整 `\documentclass` 需提示用户切到「系统 LaTeX」引擎 |
| **Vsidian Excalidraw** | `ONEGAYI.vsidian-excalidraw` | 与 Obsidian 共用 `.excalidraw.md` 图档；笔记内独占一行写 `![[图档]]` 原位只读预览 | 维护 `.excalidraw.md` 时保留 `excalidraw-plugin` 属性与既有编码（`json` / `compressed-json`），画板文字中避免出现独占一行的 `## Drawing` 或 `%%` 保留标记 |
| **Vsidian Agent Bridge** | `ONEGAYI.vsidian-codex-bridge` | 仅增强剪贴板粘贴还原与 Mermaid Codex 主题，不新增 Markdown 源码语法 | 无需额外源码写法 |
| **Vsidian Latex Suite** | `ONEGAYI.vsidian-latex-suite` | 仅提供 Live 快捷输入展开，输出仍是标准 `$...$` / `$$...$$` KaTeX 语法 | 直接写标准 LaTeX 公式即可 |
