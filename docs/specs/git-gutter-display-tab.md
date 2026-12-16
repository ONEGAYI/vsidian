# 行级 Git 变更提示与设置页「显示」独立页签重组

> 状态：规格已定稿并发布（总览 [#779](https://github.com/ONEGAYI/vsidian/issues/779)，子票 T01 [#780](https://github.com/ONEGAYI/vsidian/issues/780) / T02 [#781](https://github.com/ONEGAYI/vsidian/issues/781) / T03 [#782](https://github.com/ONEGAYI/vsidian/issues/782)）。
>
> 兼容对照基线：最近发布版本 `v1.16.2`（`2078f5c9a130b394d7d8a48f7408c7dab3ef44bb`）；样式契约独立冻结基线 `v0.4.0`（`75c3df79074bdeaec0f02a38d40124f0cd66f857`）。

## 问题陈述

在 Git 仓库中使用 Vsidian 的实时预览（Live Preview）编辑 Markdown 文档时，用户无法像在 VS Code 原生文本编辑器中那样直观看到每一行相对 Git 暂存区与 `HEAD` 的新增、修改和删除状态。同时，设置页原「编辑器 > 显示」小节已累积 10 项跨模式与跨组件设置，继续追加新开关会导致分组过载。

## 解决方案

1. **行级 Git 变更提示（仅实时预览主编辑器）**：新增默认关闭的布尔开关 `editor.gitGutter`，在实时预览主编辑器左侧装订线区域提供对齐新版 VS Code 的双层行级指示——区分未暂存（实心竖条/实心三角）与已暂存（45° 斜纹竖条/空心三角）的新增、修改、删除；配色跟随 `--vscode-editorGutter-*`（含 Secondary 与旧宿主回落）并封装公开 CSS 变量；悬停略微加宽并经统一 `data-tooltip` 展示状态与删除行数。
2. **设置页「显示」独立页签与语义再分组**：将「显示」抽出为侧栏「选项」大组独立页签（紧跟「编辑器」之后，复用 `display` 显示器图标），页内重整为「版面与预览地图」「实时预览」「阅读模式」三个二级组卡片，补齐 3 枚 `ICON_PATHS` 24×24 线性 SVG 图标；将「从搜索打开时提示定位」（`editor.searchRevealHint`）归入「常规」页。既有设置键名全部保持不变，零存量迁移。

## 工单任务图

| 编号 | GitHub Issue | 标题 | Blocked by |
| --- | --- | --- | --- |
| T01 | [#780](https://github.com/ONEGAYI/vsidian/issues/780) | [设置页「显示」独立页签、语义再分组与线性 SVG 图标](git-gutter-display-tab-tickets/t01.md) | 无 |
| T02 | [#781](https://github.com/ONEGAYI/vsidian/issues/781) | [双层 Git 行级 Diff 纯逻辑内核与宿主基线服务](git-gutter-display-tab-tickets/t02.md) | 无 |
| T03 | [#782](https://github.com/ONEGAYI/vsidian/issues/782) | [Live 编辑器 Git 装订线、悬停响应与样式契约闭环](git-gutter-display-tab-tickets/t03.md) | T01 (#780)、T02 (#781) |

## 核心架构与契约决策

### 1. 双层行级 Git Diff（共享纯逻辑层）
- 零依赖纯逻辑模块（不依赖 `vscode`/DOM），输入统一按 LF 归一。
- 两层独立计算再合并：
  - **已暂存层**：暂存区文本（Index）对比 `HEAD` 文本。
  - **未暂存层**：当前编辑器内存文本对比暂存区文本（Index）。
- 每行输出：
  - 主竖条状态：`added` / `modified` × `unstaged`（实心） / `staged`（斜纹）；同一行同时命中双层时，主视觉以未暂存实心优先，悬停元数据保留双层状态。
  - 删除三角锚点：`deletedTop`（首行前删除锚在行 1 顶沿）/ `deletedBottom`（其余锚在紧邻上方保留行底沿）× `unstaged`（实心三角） / `staged`（空心三角）+ 删除行数；可与本行竖条共存。
- 新建已暂存文件（`HEAD === null`、`index !== null`）整篇在已暂存层标为新增，后续编辑相对 Index 标未暂存实心。未跟踪、`.gitignore` 忽略与非 Git 仓库统一归约为空。
- 精确对齐超出计算预算时，裁去两端公共行，只对中间差异段粗略标记和投影；差异段外的另一层标记仍按准确行号显示。

### 2. 宿主 Git 基线服务与协议
- 薄读取端口：优先对接 VS Code 内置 `vscode.git` 扩展 API（取仓库、追踪/忽略状态、`HEAD` 与 Index 文本、仓库状态变更事件）；内置扩展不可用时回退宿主机 `git` CLI（遵循 Node 18 API 面、无交互环境变量与超时保护，兼容 Remote SSH）。
- 仅在 `editor.gitGutter` 开启且面板处于活跃 Live 主编辑器时维护基线与监听；关闭开关或销毁面板时彻底回收监听与定时器，保证零后台开销。
- 编辑时防抖实时计算 diff（未保存即时更新），异步结果携带代次防过期覆写。
- 宿主→webview 消息带会话与文档版本/代次校验。

### 3. 实时预览装订线布局、交互与公开样式契约
- 仅主编辑器 Live 实例经独立 Compartment 装配；阅读模式、嵌入编辑与悬停浮窗不装配。
- 独立于「显示行号」（`editor.lineNumbers`），两者在设置页互不灰化。
- Live [预览地图](minimap.md#实时预览的-git-变更条)可见时，同一份变更快照也画在地图左缘。地图沿用行级开关和主题色，按地图窗口投影，悬停提示与点击行为仍由原有控件负责。
- **零正文位移与避让几何**：
  - 装订线列不占用 `.cm-gutters` 流内宽度，零布局位移、不破坏可读行宽居中契约。
  - 行号开启时，标记在 `--vsidian-ln-gap` 左侧，界面字号 13px 时距行号 2px、14px 时距行号 3px。间距再收窄时优先留足双层标记的 7px 悬停宽度。
  - 行号关闭时，标记落在正文 24px 左留白（`--vsidian-content-padding-inline`）的最左侧，默认有 7px 可用宽度。两态都在靠正文侧的 16px 折叠箭头命中区前留 1px，不推动正文。
- **视觉与悬停响应**：
  - 单层竖条独立响应悬停（3px → 5px）。双层共用覆盖总宽的斜纹底条作为唯一热区：悬停任一色，总宽 4.5px → 7px、实心 2px → 3.5px；跨色移动时中英状态提示不重启。两态均经 CSS 过渡与统一 `data-tooltip` 实现，不拦截点击、不弹 Quick Diff 浮层。
  - 折叠区间（标题、Callout、代码卡、frontmatter）及跨多源行的替换块按可见块覆盖的源行区间聚合展示。收起的 frontmatter 由卡片标题承接，首行正文只反映自身变更。
  - 网格表头承接其下隐藏分隔行的变更，包括锚在分隔行底沿的首数据行删除。分隔行显露为源码时恢复独立标记。
- **公开样式契约**：
  - 封装公开变量（`--vsidian-git-gutter-added`、`--vsidian-git-gutter-modified`、`--vsidian-git-gutter-deleted`、`--vsidian-git-gutter-added-staged`、`--vsidian-git-gutter-modified-staged`、`--vsidian-git-gutter-deleted-staged`）与稳定选择器类名；默认映射 `--vscode-editorGutter-*` 与 `Secondary` 变量，旧版宿主缺失 Secondary 变量时自动回落主色 + 斜纹/空心边框。
  - 同步登记 `styleContract.ts` 与 `styleContractEn.ts`，重跑 `npm run gen:styleguide`，通过 `npm run check:stylecontract:baseline` 与 `npm run check:stylecontract`。

### 4. 设置页「显示」独立页签、再分组与图标
- 侧栏「选项」顺序：`常规 → 编辑器 → 显示 → 文件与链接 → 导出 → 实验性功能 → 快捷键 → 外观 → 附加组件 → 输入行为管理`。
- 分组归属（既有键名零迁移）：
  - **显示 > 版面与预览地图**：`editor.readableLineWidth`、`editor.minimapLive`、`editor.minimapReading`、`editor.minimapWidth`
  - **显示 > 实时预览**：`editor.lineNumbers`、`editor.gitGutter`、`editor.htmlFadedSource`
  - **显示 > 阅读模式**：`editor.readingBreaks`、`editor.readingTableLayout`、`editor.readingTableStickyHeader`
  - **显示 > Callout 类型来源**（#871）：仅存在重名类型时在页尾追加，按组件 ID 保存每种类型的来源偏好，见 [Callout 规格](callout.md#7-菜单与类型颜色预览)。
  - **常规**：新增收纳原 `editor.searchRevealHint`（置于常规首组标准行内）
- 内联 24×24 线性 SVG 图标（`ICON_PATHS`，`stroke: currentColor`）：
  - 侧栏「显示」：复用现役 `display`（显示器）
  - 「版面与预览地图」组头：双栏布局框（主区 + 右侧窄预览条）
  - 「实时预览」组头：眼睛
  - 「阅读模式」组头：摊开的书本

## 测试决策

1. **共享纯逻辑单测（vitest）**：覆盖双层 diff 全状态、首行前删、新建已暂存、同位叠加、CRLF/LF 归一与边界空态。
2. **宿主基线服务单测与临时真实 Git 仓库验证（vitest）**：端口注入覆盖防抖、代次丢弃、关闭零开销与降级回退；临时 `git init` 仓库覆盖全生命周期流转。
3. **设置页单测与真 Chromium 回归**：`settingsPage.test.ts` + `test/browser/settingsPage.mjs` 验证顺序、3 组卡片、常规收纳、搜索定位、会话恢复与明暗主题下新 SVG 真实墨迹及组头几何。
4. **Live Git 装订线契约、样式门禁与真浏览器套件**：CSS 契约单测 + 样式双门禁 + `test/browser/gitGutter.mjs` 验证明暗双主题、旧宿主回落、行号开/关零重叠与零位移、双层从两侧进入均可加宽且跨色提示连续、折叠与表格行对齐及阅读/嵌入排除。
5. **真宿主集成绘制探针**：扩展 `view.state.paint` 增加 `gitGutter` 采样，在真实 VS Code 宿主与临时 Git 仓库中验证端到端绘制可见性与设置持久化。

## 不在范围内

- 行内 Quick Diff / Peek Diff 浮层、Revert Hunk、Stage/Unstage 代码块操作。
- 阅读模式、源码模式或嵌入/悬停预览中的 Git 装订线。
- 为未跟踪（untracked）新文件整篇标绿。
- 快捷键或命令面板切换 Git 提示命令。
- AI 单图生图明暗位图资产管线与既有设置键名迁移。
