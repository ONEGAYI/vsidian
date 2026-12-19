# Markdown 编辑体验 — 领域上下文总览

Vsidian 是在 VSCode 中提供类 Obsidian Markdown 编辑体验的扩展，支持**实时预览（Live Preview）**、**阅读模式**与**源码模式（原生编辑器）**三态切换。

> 本文件与 `docs/domain/` 共同构成项目单一领域上下文的术语与产品边界事实源（剔除历史访谈与工单流水）。探索或修改代码前，先查阅对应领域子文档与相关 ADR；规格、代码和文案中应沿用已定义术语并遵守「避免称……」命名避坑。

## 领域子文档导航

| 领域子文档 | 涵盖范围 |
| --- | --- |
| [编辑与输入](docs/domain/editing-and-input.md) | 表格编辑、行内/块级格式化与缩进、符号输入辅助、多光标与查找、词级移动、图片与富文本粘贴 |
| [渲染与外观](docs/domain/rendering-and-appearance.md) | 图形化代码块与弹窗、Callout、原生 HTML 与文档内样式、frontmatter 卡片、可读行宽、骨架屏、悬停提示、图片尺寸、CSS 片段 |
| [链接、索引与引用视图](docs/domain/links-and-references.md) | 双链与短名/绝对路径解析、双链输入联想、锚点与块链接、库级索引与反链、悬停预览、正文嵌入与附件引用 |
| [附加组件](docs/domain/addons.md) | 附加组件生态、API 分层与兼容治理、输入管理、组件设置页、故障暂停、渲染器接管、主题与只读引用视图 API；[输入联想与 Callout 类型注册](docs/specs/input-suggestions.md) |
| [资源与权限](docs/domain/resources-and-permissions.md) | 来源笔记、资源根、使用方、访问授权与执行授权、运行资源和渲染依赖 |
| [界面壳层、设置与导出](docs/domain/ui-and-export.md) | [设置页层级与术语](docs/domain/ui-and-export.md#设置页层级)、容器与控件语言、轻提示、统一右键菜单、默认编辑器提醒、预览地图、PDF 导出、通用 Markdown 导出 |

## 核心产品边界

- **三态视图与默认接管**：注册为 `.md` / `.markdown` 默认编辑器，用户可通过「Reopen With…」或关联设置切回原生；标题栏三态按钮按「实时预览 → 阅读模式 → 源码模式」循环切换，最近模式跨窗口记忆。
- **单一权威文档与双视图引擎**：实时预览采用 `CustomTextEditorProvider + Webview + CodeMirror 6`，阅读模式采用 `markdown-it` 分块按需挂载；两者共用宿主 VSCode `TextDocument` 权威文本与撤销历史（阅读模式勾选任务同样写入同一文档）。
- **按需渲染**：全文文本模型与 DOM 渲染分离；实时预览保留 CM6 视口虚拟渲染，阅读模式分块按需挂载，禁止整篇 DOM 常驻。
- **安全降级与不丢稿**：不支持的复杂内容允许局部退回源码并保留原文；中文 IME 输入、保存、撤销、模式切换与外部变更同步不得静默丢稿或覆盖未同步输入（不支持多编辑视图实时协同）。
- **平台与宿主下界**：支持 Windows 本地及 Remote SSH；最低已验证宿主为 VSCode `1.82.3`（兼容验收矩阵钉在下界）。
- **开放兼容边界**：公开 CSS 样式契约和附加组件稳定 API 均须经过两个后续次版本才可移除。CSS 与既有 API 弃用承诺仍须满 30 天；[新规则](docs/specs/addon-api-lifecycle.md#7-稳定-api-移除按具体弃用声明计时)正式公告后首次弃用的 API 须满 5 天。不承诺兼容任意未登记的 Obsidian 主题或社区插件。

## 产品骨架核心术语

- **实时预览（Live Preview）**：允许直接编辑 Markdown 的视图，呈现格式效果并在编辑相关内容时显露对应语法。避免称为「全程隐藏语法的富文本编辑器」。
- **阅读模式**：以适合阅读的格式呈现 Markdown 的视图，仅允许勾选或取消任务状态，其余只读。避免单独使用「预览」指代此模式。
- **源码降级**：不支持的复杂内容局部以 Markdown 源码呈现并保留原文，但不能替代已确认的表格、双链等核心功能。
- **双链（wikilink）**：采用 Obsidian `[[...]]` 语法的内部链接，支持笔记名、路径、显示文字与锚点。详见 [链接、索引与引用视图](docs/domain/links-and-references.md)。
- **预览与嵌入**：悬停预览浮窗与正文嵌入卡片的界面统称（内部概念沿用「引用视图」），属于内容呈现形态，不是编辑模式。详见 [链接、索引与引用视图](docs/domain/links-and-references.md)。
- **预览地图（Minimap）**：主文档右侧的缩略预览导航，在实时预览与阅读模式中分别开关、共用宽度，区别于大纲与悬停预览。详见 [界面壳层、设置与导出](docs/domain/ui-and-export.md)。
- **Vsidian 附加组件**：通过 Vsidian 公开 API 扩展编辑、渲染或界面能力的独立 VSCode 扩展（代码侧统一称 `addon`）。详见 [附加组件](docs/domain/addons.md)。

## 基础架构决策（ADR）

- 兼容性与 Remote SSH 边界：[ADR-0001](docs/adr/0001-vscode-186-remote-support.md)
- 首版双链解析边界：[ADR-0002](docs/adr/0002-wikilink-on-demand-resolution.md)（短名补查与绝对路径扩展见 [ADR-0018](docs/adr/0018-markdown-shortname-resolution.md)）
- 编辑架构与数据一致性：[ADR-0003](docs/adr/0003-source-text-dual-view-editor.md)
- 公开样式兼容契约：[ADR-0004](docs/adr/0004-stable-styling-contract.md)
- 按需视口渲染约束：[ADR-0005](docs/adr/0005-viewport-rendering.md)
- 图形渲染公共能力：[直接采用稳定 API](docs/adr/0025-stable-rendering-services.md)与[按来源隔离资源和程序授权](docs/adr/0026-source-scoped-permissions.md)
- 输入联想与组件 API：[共享联想会话与领域服务](docs/adr/0027-input-suggestion-sessions.md)、[实验接口复核与稳定 API 移除](docs/adr/0028-addon-api-lifecycle.md)
