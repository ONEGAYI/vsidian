# 外部平台与上游实测边界备忘

本文汇总过往专项技术探针中**仍影响当前实现与未来演进的外部平台硬事实**（最低宿主固定为 **VS Code 1.82.3 = Electron 25.8.1 / Chromium 114.0.5735.289 / Node 18.15.0**）。历史探针原文与数据快照保留于 Git 历史。

## 1. VS Code 1.82.3 宿主与编辑器路由

- **目标文档保存**：1.82 类型层不存在 `workspace.save(uri)`；不激活目标标签直接落盘的公开路线是 `TextDocument.save()`，不影响当前活动自定义编辑器。
- **目标文档撤销/重做**：全局 `undo` / `redo` 命令按**活动编辑器**（而非键盘焦点）路由；对未激活的嵌入目标文档 B 执行撤销须临时 `showTextDocument(B, { preview: true })` 激活普通文本编辑器后再切回 A。跨资源单笔 `WorkspaceEdit` 的一次 undo 会合法同时回退 A 与 B。
- **文档级丢弃（`files.revert`）**：`executeCommand('workbench.action.files.revert', uri)` 带 URI 参数在 1.82.3 **有害**（不回退目标 B，反而误清当前活动编辑器 A 并以默认编辑器打开多余 B 标签），**禁用带参形态**；必须先以 `showTextDocument(B, { preview: true })` 激活文本视图再无参调用 `files.revert`。另外，`revert` 后再 `undo` 可翻回已丢弃修改，属于宿主合法语义。
- **脏标签与 `tabGroups.close`**：`tabGroups.close` 编程关闭脏文档的最后一个编辑器会**静默丢弃未保存内容且不弹确认**，任何业务流程禁止用 Tab API 关闭脏标签。
- **搜索视图内部命令（`#318`）**：1.82.3 不存在 `search.action.getSearchResults`。`search.action.copyMatch` 无 precondition，在选中单条 Match 时输出「起始行列 + 行文本」（无路径与终点）；`search.action.copyPath` 仅对 FileMatch / FolderMatch 有效，选中 Match 级时静默返回。
- **Ctrl+P 查询匹配基线（`ADR-0014`）**：参考 VS Code `fuzzyScorer.ts`（1.82.3 `fdb98833` / main `2dca67a0`）的顺序跳字符评分、文件名/前缀加权、带斜杠路径分支、空格多词可交换与双引号连续子串语义；Vsidian 在有查询时按「匹配分 → mtime → 稳定路径」排序，不直接套用完整长度比较器。

## 2. 扩展发现与 Remote SSH 跨宿主语义

- **`Extension.isActive` 陷阱（1.82.3 实测）**：`isActive` 实际表示「已尝试激活」而非「激活成功」——激活失败的扩展 `isActive` 仍为 `true`，且再次调用 `activate()` 会直接 resolve 假成功。附加组件协调器（`src/host/addons/addonCoordinator.ts`）必须维护自身激活记录并短路，不信任 `isActive`。
- **双扩展与跨 ext host 路由（PDF 导出 / Remote SSH）**：
  - `extensionKind: ["ui", "workspace"]` 在 1.82.3 只激活本机 `ui` 端，不会双端同时激活；开发模式（`--extensionDevelopmentPath`）下扩展全部落本机。Remote SSH 远端读取 + 本机生成 PDF 必须采用**双 VSIX 分发**（workspace 主扩展 + ui 本机执行端）。
  - 跨 ext host 的 `executeCommand` 支持双向大对象/base64 传输（实测 8 MB 可靠），`Error` 的 `message`/`name` 保留但 `code` 等非标准字段丢失；长任务进度采用轮询查询命令。
  - 1.82.3 对应的 `ms-vscode-remote.remote-ssh` 兼容下界版本为 `0.105.0`；`remote.SSH.remotePlatform` 预设值必须小写（`"windows"` / `"macOS"` / `"linux"`），否则被静默忽略导致无头连接卡死。
- **环境隔离与 `globalState`**：CSS 片段目录、工具路径与授权记录的隔离依托宿主亲和与执行主机标识，不跨本机与不同 Remote SSH 主机共享。

## 3. Webview CSS、Chromium 114 与 CSP 边界

- **Chromium 114 CSS 支持矩阵（实测行为）**：
  - 支持 `:is()`、`:where()`、复杂参数 `:not()`、`:has()`、`@layer`、`@container`。
  - **不支持 CSS `@scope`**（114 上整条规则表被丢弃，无法用于文档内样式隔离）。
  - 文档内 `<style>` 隔离采用 **b2 逐块前缀改写**（`:where([data-vsidian-doc-scope=...]) :is(...)`），光 DOM 保留主样式表与 CSS 片段供给、零特异性污染；Shadow DOM 与 iframe 方案因切断主样式/片段或无法命中 CM6 DOM 已淘汰。
- **CSP 与安全边界**：
  - Webview CSP 禁止 JS `unsafe-eval` / `new Function`；附加组件页面代码为独立浏览器 IIFE（编译目标 `chrome114`），由装载器注入 `sdk`。
  - `srcdoc` iframe 的 URL 为 `about:srcdoc`，**不受 `frame-src https:` 拦截**，渲染原生 HTML 时必须显式清洗/拦截。
  - 资源访问的有效边界是每 webview 的 `localResourceRoots` 与宿主安装目录的 `realpath` 符号链接守卫，字面 `..` 路径检查仅作为前置防呆层。

## 4. 编辑器与渲染引擎已知边界

- **Callout Live 形态与 CM6 约束**：CM6 不提供跨多行且保留正文可编辑性的真父容器包装，Live 态采用「行级类名 + 标题行真实子树」方案，跨行严格父子选择器（如 `.callout > .callout-content`）仅在阅读模式承诺。
- **引用容器内围栏与多行公式**：Live 态下引用块内的围栏代码块采用轻量语法高亮降级（不发独立卡片头），引用内多行 `$$` 块维持源码降级（行内 `$...$` 与单行 `$$...$$` 正常渲染）。
- **阅读模式表格行内代码管道符**：`markdown-it` 表格解析不豁免行内代码中的 `|`，含该形态的表格在阅读模式可能错切；Live 模式按 GFM 规范正确解析，建议在源文写成 `\|`。
- **PDF.js 随包约束**：`pdfjs-dist` 的 `cmaps/`、`standard_fonts/`（含 4 个内建 `.ttf`）、`wasm/`、`iccs/` 按文件名加载，由 `scripts/release.mjs` 的 `ALLOWED_OUT_PREFIXES` 放行；KaTeX 侧仍严格只允许 `.woff2` 字体。
