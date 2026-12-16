# 规格：原生 HTML 与文档内样式

本规格定义块级/行内原生 HTML、文档 `<style>` 作用域、资源归属与原生交互的现行行为契约（架构决策见 [ADR-0019](../adr/0019-document-html-and-style-scope.md)，Chromium 114 实测结论见[外部平台边界备忘](../platform-notes.md#3-webview-csschromium-114-与-csp-边界)）。

> **源码事实源**：`src/shared/htmlBlock.ts`、`src/shared/htmlInline.ts`、`src/shared/docStyle.ts`、`src/shared/htmlResource.ts`、`src/shared/htmlFragment.ts`、`src/webview/htmlSanitize.ts`、`src/webview/htmlResourceMount.ts`。

---

## 1. HTML 范围、容器配对与源文权威

- **全量元素目标与安全边界**：支持完整 HTML 元素族（含表格合并单元格、表单、`details/summary`、音视频、`iframe`、SVG 与 MathML），不以小标签白名单替代；**笔记本体的 `<script>`、`on*` 事件属性、`javascript:`、`formaction`、`autofocus` 与宿主桥接入口一律禁用/剥离**。
- **源文唯一**：永不将 HTML 转写回 Markdown 或回写浏览器修复后的 DOM；显形、控件临时交互与折叠零 dirty、零撤销。代码围栏/缩进代码/行内代码内保持字面；HTML 注释沿用 Live 淡化、阅读隐藏规则。
- **配对顶层容器跨空行**：两端按实际开闭标签配对顶层 HTML 块（不因空行截断，不计代码内标签）；`details`/`section` 等容器内被空行分隔的 Markdown 块继续按 Markdown 渲染，连续原生 HTML 片段内不递归解析 Markdown。
- **透明 `div` 外壳**：独占 HTML 块且无属性或仅带 `align="left|center|right|justify"` 的 `<div>...</div>` 只向内部独立内容块传递对齐，不合并挂载身份；Live 仅在光标/选区/查找命中首尾标签时显形标签，阅读隐藏标签。
- **阅读模式行内 HTML 公式**：阅读模式可在已净化的行内 HTML 文本节点内排版 `$...$`（跳过属性、`code/pre`、表单文本区与 SVG/MathML），继承外层颜色。

---

## 2. Live 显形、渲染区点击保护与源码淡显

| 交互场景 | Live 呈现与选区行为 |
| --- | --- |
| 光标与全部选区在片段外 | 渲染 HTML；悬停块级渲染区显示边框与右上角编辑按钮 |
| 点击编辑按钮 / 淡显源码 / 可绑定命令 | 源码显形并**选中完整片段源码** |
| 点击块级或配对容器渲染内容 | **渲染区点击保护**：不显形，直接承载原生交互（`details` 展开、表单勾选、链接按正文约定跳转、内部拖选与 `Ctrl+C` 复制） |
| 点击行内 HTML 渲染内容 | 源码显形并选中完整片段源码（行内不在点击保护范围） |
| 键盘光标移入 / 非空选区相交 | 复用 `selectionTouchesRange` 显形源码并保持原落点/选区方向与多选区 |
| 纯 `<style>` 块 | 源码常显、直接编辑，不增额外占位 |
| 无可见输出片段（开启「HTML 源码淡显」） | 原位展示只读淡色源码，点击或光标移入即显形完整源码 |

- **IME 组合保护**：在块级 HTML 源码中组合输入时保留组合起点触及的源码直至定稿，防止光标回退触发重渲染打断组合。

---

## 3. 文档内 `<style>` 隔离与层叠（b2 路线）

- **收集规则**：按全文源文顺序收集块级、行内及 SVG 内 `<style>`（跳过代码、注释与 frontmatter）；渲染区离屏或源码显形不卸载规则，视图释放时一并回收。
- **隔离机制**：因最低宿主 Chromium 114 不支持 `@scope`，采用 **b2 逐块前缀改写**（`:where([data-vsidian-doc-scope=...]) :is(sel)`）：
  - 规则仅匹配所属文档渲染内容，不污染工具栏、源码层或其他引用文档（A / B / C 各自独立）。
  - **`:root`/`body`/`html`** 改写后自然失活（不私自翻译为文档根）；**文档样式置于 CSS 片段之后**（同特异性文档胜出）。
  - **按真实 DOM 匹配**：不将 `h1`/`p`/`table` 翻译为 CM6 内部类，Reading 命中原生标签而 Live 仅原生 HTML 块命中标签选择器（类/属性选择器两模式均生效）。
  - **at-rule 递归**：`@media`/`@supports`/`@layer`/`@container`/`@scope` 及带子规则的未知 at-rule 均递归改写内层；`@keyframes`/`@font-face`/`@property`/`@import` 保留顶层形态；CSS 嵌套 `&` 递归代换。

---

## 4. 资源归属、表单/媒体、`iframe` 与 SVG/MathML

- **资源文档归属**（`htmlResource.ts` + `htmlResourceMount.ts`）：
  - 统一处理 `img[src/srcset]`、媒体 `src/poster/source[src]`、SVG `image/use[href/xlink:href]`、`iframe[src]` 与 CSS `url()`/`@import`；相对路径按**所属文档**（嵌入 B 归 B）经独立通道 `htmlResource.request/result` 复用宿主 `resolveImage` 边界解析，不扩大 `localResourceRoots`。
  - `srcset` 与相对媒体地址先剥离再回写，防 webview origin 坏请求；解析失败恢复原文不编造地址；`a[href]` 外部导航不改写。
- **表单与音视频**：
  - 表单交互在 Reading 与受保护块级 Live 中均原生可用，且经全局 `installHtmlSubmitGuard` 捕获拦截 `submit` 防整页导航；状态不写回文档。
  - CSP 放行 `media-src ${cspSource} https:`（禁 `http:`/`data:`/`blob:`）；块卸载/widget 退场立即 `pause + 清 src + load()` 断流，模式切换暂停不卸载；`video` 受 `max-width: 100%` 钳制。
- **`iframe` 隔离**：
  - CSP 放行 `frame-src ${cspSource} https:`；系统标记 `data-vsidian-iframe` 在属性过滤后写入并配合 `sanitizeReadingDom` 双重纵深防护。
  - **强制 `sandbox` 矩阵**（覆写作者值，剥除 `allow`/`allowfullscreen`/`allowpaymentrequest`）：仅纯 `src=https://` 远端帧给 `allow-scripts` + `referrerpolicy=no-referrer`（无 `allow-same-origin`，零 cookie、零父窗访问）；其余全部形态（`srcdoc`、本地相对页、`http:`、无 `src` 及 `src+srcdoc` 组合）**零 token 禁脚本**；`srcdoc` 走递归净化并禁止嵌套 `iframe`。
  - 站点以 `X-Frame-Options` / `frame-ancestors` 拒绝时如实呈现空白帧，不以 `load` 事件冒充内容可见。
- **SVG / MathML 与 ID 作用域**：
  - DOMPurify 显式放行 `foreignObject`（含小写 `foreignobject` HTML 集成点）、`use` 与 SMIL 动画元素，拦截 SVG 脚本、`attributeName` 指向 `href`/`on*` 的动画劫持与 `maction[actiontype]`。
  - 引用文档 B 的 HTML/SVG 内部 `id`、片段 `href="#id"` 及 CSS `#id`/`url(#id)` 统一加 `vs<scope>--` 前缀（主文档零改写），防止跨文档 ID 与滤镜/渐变串扰。
