# Vsidian 附加组件公开 API 参考

> 本文档由 `scripts/genAddonApiRef.mjs` 从语义清单与发行台账单一事实源（`src/shared/addonApiCatalog.ts`）及各事实源模块的 TypeScript 声明自动生成，**禁止手改**；新鲜度由 `npm run check:addonapi` 校验。接入流程、构建桥、调试与迁移的叙述性内容见[开发指南](developer-guide.md)；示例仓库的准备说明见[示例仓库准备](example-repo-plan.md)。

**诚实声明**：稳定 API 已有实际发行，版本与日期以发行台账为准，已发行能力受兼容承诺约束。开发中的新增能力仍未发行，以条目说明与 CHANGELOG-API 的 Unreleased 为准；条目分层不等同于发行版本。

## 实验入口跟踪

下表按编辑器页实际装配和本体随包证据生成。历史兼容清单的「候选」不代表当前不可用；随包不等于稳定发行。即时盘点：`npm run check:addonlifecycle`。

| 入口 | 运行时 | 实验版本 | 首次随包 | 复核日期 | 最近决定 | 实际稳定发行 |
| --- | --- | --- | --- | --- | --- | --- |
| [`cm6`](#cm6-experimental) | 可用 | 1.1.0 | [Vsidian 1.0.0](https://github.com/ONEGAYI/vsidian/releases/tag/v1.0.0) · 2026-10-14 | 2026-10-28 | 2026-12-16 转正 → API 1.11.0 | [API 1.11.0](https://github.com/ONEGAYI/vsidian/releases/tag/v1.23.0) |
| [`headingFold`](#heading-fold-experimental) | 可用 | 1.0.0 | [Vsidian 1.0.0](https://github.com/ONEGAYI/vsidian/releases/tag/v1.0.0) · 2026-10-14 | 2026-10-28 | 2026-12-16 转正 → API 1.11.0 | [API 1.11.0](https://github.com/ONEGAYI/vsidian/releases/tag/v1.23.0) |
| [`viewIdentity`](#view-identity-experimental) | 可用 | 1.0.0 | [Vsidian 1.0.0](https://github.com/ONEGAYI/vsidian/releases/tag/v1.0.0) · 2026-10-14 | 2026-10-28 | 2026-12-16 转正 → API 1.11.0 | [API 1.11.0](https://github.com/ONEGAYI/vsidian/releases/tag/v1.23.0) |
| [`syntax`](#syntax-experimental) | 可用 | 1.0.0 | [Vsidian 1.0.0](https://github.com/ONEGAYI/vsidian/releases/tag/v1.0.0) · 2026-10-14 | 2026-10-28 | 2026-12-16 转正 → API 1.11.0 | [API 1.11.0](https://github.com/ONEGAYI/vsidian/releases/tag/v1.23.0) |
| [`hostSettings`](#host-settings-experimental) | 可用 | 1.0.0 | [Vsidian 1.0.0](https://github.com/ONEGAYI/vsidian/releases/tag/v1.0.0) · 2026-10-14 | 2026-10-28 | 2026-12-16 转正 → API 1.11.0 | [API 1.11.0](https://github.com/ONEGAYI/vsidian/releases/tag/v1.23.0) |
| [`suggestionPreview`](#suggestion-preview-experimental) | 可用 | 1.0.0 | [Vsidian 1.23.0](https://github.com/ONEGAYI/vsidian/releases/tag/v1.23.0) · 2026-12-16 | 2026-12-30 | — | — |
| [`suggestionLayout`](#suggestion-layout-experimental) | 可用 | 1.0.0 | [Vsidian 1.23.0](https://github.com/ONEGAYI/vsidian/releases/tag/v1.23.0) · 2026-12-16 | 2026-12-30 | — | — |
| [`suggestionRender`](#suggestion-render-experimental) | 可用 | 1.0.0 | [Vsidian 1.23.0](https://github.com/ONEGAYI/vsidian/releases/tag/v1.23.0) · 2026-12-16 | 2026-12-30 | — | — |
| [`suggestionCell`](#suggestion-cell-experimental) | 可用 | 1.0.0 | [Vsidian 1.25.0](https://github.com/ONEGAYI/vsidian/releases/tag/v1.25.0) · 2026-12-19 | 2027-01-02 | — | — |

## 状态、版本与发行台账

**版本号独立于 Vsidian 本体版本**——附加组件声明支持的 API 范围不能以本体版本代替；台账区分候选与实际发行，只有真实发行才携带日期。

| API 版本 | 状态 | 实际发布日期 | 说明 |
| --- | --- | --- | --- |
| 1.0.0 | 候选（未发行） | —（未发行不携带日期） | 首个候选稳定 API：首版六组能力面（发现与安装/页面 SDK/输入行为/设置/渲染提供者/命令菜单界面）已随 T01–T12 实施与消费样例收敛；候选期内追加粘贴转换组（#541 T01 基础链路起）与 2026-10 扩展批次（文档导航 #543、只读引用浮窗与嵌入 #544/#545、主题登记 #546、设置页上下文 #553）。候选 = 形状已冻结待发行，尚未对外发布——发行前不产生兼容承诺；升级为 released 须在真实发行时人工落账并填实际发布日期。 |
| 1.1.0 | 已发布 | 2026-10-16 | 首个随本体发行的稳定 API（随 Vsidian 1.1.0 发布）：1.0.0 候选面与候选期增补（粘贴转换组、2026-10 扩展批次）并入本版本；自本发行日起产生兼容承诺，弃用与移除受双移除门槛约束（两个后续 API 次版本且满 30 天）。此前各本体版本携带的候选面不追溯兼容承诺；experimental 实验入口维持候选口径（兼容清单整本台账唯一锚定，见 1.0.0 记录），不随稳定 API 弃用期限承诺。 |
| 1.2.0 | 已发布 | 2026-10-18 | 兼容性修订（随 Vsidian 1.2.0 发布）：无新增能力面与实验入口。内核 Codex 主题退役（#535/T08）——旧键 appearance.mermaidTheme 不再参与主题首选解析，首选值域收窄为 default \| <addonId>/<themeId>，存量 codex 按未知首选回落 default 显示且首选保留；resolveActiveTheme 对退役 codex 值按目录不命中处理（available=false、effective=default、preferred 保留）；preferredAvailable 收窄为仅 default 恒 true；v1.1.0 公开符号 resolveThemePreferred 双参与 CODEX_THEME_ID 保持编译期兼容并标 @deprecated（弃用与移除受双门槛约束）。 |
| 1.3.0 | 已发布 | 2026-10-20 | 新增能力与语义澄清（随 Vsidian 1.3.0 发布）：页面 SDK 新增可选只读 locale 面（编辑器页与设置页，#582）；settings.get() 快照新增可选成员 userValues 与 workspaceValues（各作用域层显式保存值，#590）；行为链 IME 组合定稿补驱动上下文 replaced 携带组合覆盖文本（取值范围放宽，类型形状不变，#593）。输入行为驱动语义归一——键入路径与表格空白行首笔规范化的 inputText 一律为原始键入字符（#597、#600），IME 定稿路径内置补全/包裹重建事务退出行为链驱动面（#595）；归一属兼容性修订而非破坏性变更（涉及形态从未载入已发行契约文档）。无新增实验入口。 |
| 1.4.0 | 已发布 | 2026-10-29 | 语义澄清（随 Vsidian 1.6.0 发布）：行为链驱动的代码上下文排除面收窄为块级（#649）——驱动门控与符号补全的代码上下文口径拆分，排除面为 frontmatter、围栏/缩进代码块与块级 HTML，行内代码内的键入（input.type）与 IME 定稿（input.type.compose）照常驱动恰一次、载荷形态与其他正文键入同构；删除白名单事件（delete.*）同样在行内代码内照常驱动。属兼容性修订而非破坏性变更（「代码上下文不驱动」从未在契约中承诺行内代码不驱动）。无新增能力面与实验入口。 |
| 1.5.0 | 已发布 | 2026-11-22 | 新增能力（随 Vsidian 1.8.0 发布）：声明式粘贴模板的可选 inlineMath 文本槽从非块级 MathML 注解提取 TeX 并还原行内公式（#694）。已有规则与无规则时的粘贴行为不变；无新增实验入口。 |
| 1.6.0 | 已发布 | 2026-11-23 | 新增能力（随 Vsidian 1.9.0 发布）：声明式粘贴模板的可选 blockMath 文本槽从块级 MathML 注解提取 TeX，保留公式内部换行并还原独立公式块（#707）。组件可分批登记以保留旧宿主支持的规则；无新增实验入口。 |
| 1.7.0 | 已发布 | 2026-11-26 | 新增能力（随 Vsidian 1.10.0 发布）：页面 SDK 的可选 refViews.registerMarkdownPreview 为特定 Markdown 文件格式提供只读的全文嵌入预览（#714）。既有引用接口保持兼容，无新增实验入口。 |
| 1.8.0 | 已发布 | 2026-12-03 | 新增能力（随 Vsidian 1.14.0 发布）：宿主 enable 上下文新增可选 exportConverters.register，为通用 Markdown 目录导出提供嵌入图稿与代码围栏转换（#732）。既有接口保持兼容，无新增实验入口。 |
| 1.9.0 | 已发布 | 2026-12-13 | 新增能力（随 Vsidian 1.18.0 发布）：新增图形渲染公共服务相关稳定能力——运行资源安装与受控读取（runtimeResources 及 setCustomSource，#797/#799）、系统工具路径登记与缺失检查（setup.tools 与 missingRuntime，#801）、按来源和程序授权的受控执行及程序链分区键 engineKey（#802）、按围栏真实来源读取文件、诊断跳回正文 revealLine、依赖变更订阅与缓存分区（#796/#804）、围栏大小写匹配与别名热更新（#800）、目录 Markdown 与 PDF 批量导出集中预检（#806）、编辑器直达组件设置与目标页轻提示（#792）及自绘设置页组合控件与权限定位（#799）。既有接口保持兼容，无新增实验入口。 |
| 1.10.0 | 已发布 | 2026-12-14 | 新增能力与兼容性修订（随 Vsidian 1.21.0 发布）：宿主 setup.tools 新增可选 registerDynamic，按已核验的程序路径动态补充相对安装文件，合并清单沿用现有预算、隔离与重新授权规则（#834）；实时预览的围栏来源（renderer-references.lifecycle）在仅编辑围栏外文字且能连续跟踪同一未改写围栏时保留原挂载结果与依赖订阅，阅读、弹窗和单图取图仍固定版本（#832）。既有接口保持兼容，无新增实验入口。 |
| 1.11.0 | 已发布 | 2026-12-16 | 新增能力、五项实验入口转正与新移除规则公告（随 Vsidian 1.23.0 发布）：将编辑器页的 sdk.cm6、sdk.headingFold、sdk.viewIdentity、sdk.syntax 与 sdk.hostSettings 转为稳定顶层入口（旧 sdk.experimental.* 兼容路径保留并共享实例）；新增宿主 callouts.register 类型登记（#862）与编辑器页 sdk.suggestions.register 输入联想平台（语法/选区/专用键触发 #869、异步分帧与连续插入 #870、按用途来源仲裁 #872、独立搜索与组合控件 #873、双链文件/标题/块查询与受控确认 #874/#878/#880）；新增三项实验入口 suggestionPreview / suggestionLayout / suggestionRender 1.0.0（#876/#877/#879，首次随 Vsidian 1.23.0 发行）；并公告自本版正式发行起，新稳定 API 弃用声明改按 5 天且跨两个后续 API 次版本执行（历史声明仍按 30 天）。 新弃用满 5 天规则自本版生效。 |
| 1.12.0 | 已发布 | 2026-12-19 | 新增能力与兼容性修订（随 Vsidian 1.25.0 发布，#895）：输入联想新增键盘快照与组合键/控件键订阅、查询与面板分离的会话信号、确认返回自有命令的来源与真实候选上下文、初始高亮策略、禁用候选提示及搜索框网格导航；命令默认绑定逐段保护历史键与退出键（新增 history-forbidden / escape-forbidden 拒绝码）；新增实验入口 suggestionCell 1.0.0（原生单元格自绘，首次随 Vsidian 1.25.0 发行）。既有接口保持兼容。 |
| 1.13.0 | 已发布 | 2026-12-20 | 随 Vsidian 1.26.0 发行：context.themes.register 支持登记编辑器主题、灯牌与预设笔记，图表主题可选提供灯牌及样图（#902）。组件停用或重新注册后，旧运行实例迟到的通道结果不再生效（#904）。既有接口保持兼容，无新增实验入口。 |

**实验入口兼容清单**（使用须在清单 `experimental` 声明对应入口与兼容范围；实验入口可能随版本调整，不随稳定 API 弃用期限承诺）：

| 入口 | 版本 | 状态 | 实际发布日期 | 兼容边界 |
| --- | --- | --- | --- | --- |
| `cm6` | 1.1.0 | 候选（未发行） | —（未发行不携带日期） | 页面共享 CM6 运行时（experimental.cm6）。1.1.0 = #406 起暴露面含 language 语法树子集（syntaxTree / ensureSyntaxTree / syntaxTreeAvailable——最小集合，注册类成员不纳入）。使用须在清单 experimental 声明 cm6 兼容范围且含本版本；组件不得重打包 CM6（构建桥拒绝值导入 + 产物静态标记双防线）。实验入口可能随版本调整，不随稳定 API 弃用期限承诺。 |
| `headingFold` | 1.0.0 | 候选（未发行） | —（未发行不携带日期） | 页面 SDK 的标题折叠查询与命令（experimental.headingFold，#410）。1.0.0 首版候选：folds / foldable 查询（有效派生视图与可折叠全集，span 不含文本摘要）+ apply 五操作（选区驱动，编程触发与用户触发同链路）+ foldAt / unfoldAt 按区间键批量组合 + foldAll 可 upToLevel 参数化；Live-only（#419 翻案后维持：阅读视图消费同一折叠状态集呈现折叠，但折叠状态仍以 Live 编辑器 StateField 为单一事实源，阅读态交互走平台 UI 通道，API 拒绝面不变）。#426 起 folds 与 foldable 共享同一 doc 版本缓存（调用成本 O(标题数) 过滤，非全文档重扫），实例寻址可经 viewIdentity.instanceIdOf 反查。实验入口可能随版本调整，不随稳定 API 弃用期限承诺。 |
| `viewIdentity` | 1.0.0 | 候选（未发行） | —（未发行不携带日期） | 视图身份反查面（experimental.viewIdentity，#426）。1.0.0 首版候选：instanceIdOf（CM6 EditorView → views 面实例 ID；未装配身份的 view 返回 null）——keymap/扩展回调拿到 view 后据此反查实例，headingFold 等按 ID 寻址的 API 不再依赖「扩展槽仅挂主正文 Live 实例」的装配范围推定。闭包实现无 this 依赖（解构裸传安全）。实验入口可能随版本调整，不随稳定 API 弃用期限承诺。 |
| `syntax` | 1.0.0 | 候选（未发行） | —（未发行不携带日期） | 行类型与行内标记查询面（experimental.syntax，#433，#408 B+ 形态落定）。1.0.0 首版候选：lineTypeAt（八种行类型：frontmatter/code/formula/table/heading/quote/list/text——平台侧组合增量树、frontmatter 区间缓存与跨行公式块表，live 树对 fm 反语义、公式零语义由组合判定补齐）+ inlineAt（code/formula/none 位置级行内标记）+ nodeNames 诊断载荷（祖先链节点名快照，非稳定、不构成兼容承诺）。位置驱动单点查询（µs 级），不暴露树/节点句柄；Live-only。实验入口可能随版本调整，不随稳定 API 弃用期限承诺。 |
| `hostSettings` | 1.0.0 | 候选（未发行） | —（未发行不携带日期） | 宿主设置白名单读取面（experimental.hostSettings，#457）。1.0.0 首版候选：get 同步读白名单键当前生效值——首项 editor.readingBreaks（#423 阅读渲染宽松换行，easy-typing 严格换行门控的消费入口）；仅编辑器页；拉取式快照（宿主保存热更后下次 get 即新值，无 onDidChange 推送通知）；快照未达/缺键回定义表默认值；白名单外键 invalid-key 拒绝（读取范围收敛，不开放任意 configuration 全量读取）。实验入口可能随版本调整，不随稳定 API 弃用期限承诺。 |

### 稳定 API 移除规则

5 天规则自 API 1.11.0（2026-12-16）起对新声明生效。稳定 API 默认长期兼容。每项能力从首次正式发布弃用声明和替代方案之日起计时。自台账首次正式公告新规则的 API 版本（含）起，新弃用须满 5 天；此前的承诺仍须满 30 天，重复声明不重置起点。起点不明不能移除。两者还须在移除前已发行至少两个不同的后续 API 次版本，补丁、候选、移除版本本身和 Vsidian 本体升版均不计。

- API 1.2.0 弃用 `themes-register#CODEX_THEME_ID`：使用 default 或组件主题引用（保留 30 天承诺）。
- API 1.2.0 弃用 `themes-register#resolveThemePreferred.legacyMermaidValue`：仅传 appearance.theme 首选值，省略第二参（保留 30 天承诺）。

### 维护入口

- 语义清单与台账（单一事实源）：`src/shared/addonApiCatalog.ts`——新增或修改六组接口时同步条目并重跑 `npm run gen:addonapi` 提交产物。
- 公开声明的编译期消费：`test/addonApi/publicApiConsumer.ts`（删除公开成员、收窄枚举会使 `npm run compile` 失败）；导入面纪律由 `test/unit/addonApiSurface.test.ts` 钉住。
- 消费样例（行为验证）：`test/fixtures/addon-v02/` 各夹具组件。

## 目录

  - [1. 发现与安装](#1-发现与安装)
    - [`manifest-declaration` 私有身份声明（vsidianAddon 清单字段）](#manifest-declaration)
    - [`compatibility` 兼容判定（稳定 API 范围与实验入口）](#compatibility)
    - [`register-addon` 宿主注册入口（registerAddon）](#register-addon)
    - [`addon-definition` 注册定义与两段生命周期（setup/enable）](#addon-definition)
    - [`official-registry` 官方（核心）组件登记表](#official-registry)
    - [`addon-status` 组件状态模型与设置页呈现](#addon-status)
  - [2. 页面 SDK](#2-页面-sdk)
    - [`page-sdk` 注入组件工厂的页面 SDK](#page-sdk)
    - [`page-locale` 页面生效语言快照与订阅（locale）](#page-locale)
    - [`page-settings-context` 设置页上下文面（settingsContext）](#page-settings-context)
    - [`page-settings-navigation` 定位组件设置与目标页轻提示](#page-settings-navigation)
    - [`page-settings-controls` 自绘设置页的可选控件（settingsControls）](#page-settings-controls)
    - [`page-load-protocol` 页面装载协议（指令与出站消息）](#page-load-protocol)
    - [`page-bridge` SDK 构建桥（vsidian-addon-sdk 虚拟模块）](#page-bridge)
    - [`document-navigation` 文档打开与定位（views.openDocument）](#document-navigation)
    - [`suggestions-register` 输入联想注册（suggestions.register）](#suggestions-register)
    - [`suggestions-actions` 联想查询、阶段和动作](#suggestions-actions)
    - [`suggestions-controls` 联想搜索、筛选、操作、预览与提示](#suggestions-controls)
    - [`wikilink-files` 双链文件查询与受控确认](#wikilink-files)
    - [`wikilink-headings` 双链标题查询与字段转阶段](#wikilink-headings)
    - [`wikilink-blocks` 双链块查询与受控补写](#wikilink-blocks)
    - [`suggestion-layout-experimental` 实验入口：联想分栏与网格（experimental.suggestionLayout）](#suggestion-layout-experimental)
    - [`suggestion-render-experimental` 实验入口：联想槽位与面板自绘（experimental.suggestionRender）](#suggestion-render-experimental)
    - [`suggestion-cell-experimental` 实验入口：原生联想候选内容自绘（experimental.suggestionCell）](#suggestion-cell-experimental)
    - [`views-editor` 统一视图与编辑面（views / editor）](#views-editor)
    - [`suggestion-preview-experimental` 实验入口：输入联想正文临时预览（experimental.suggestionPreview）](#suggestion-preview-experimental)
    - [`page-cm6` 共享 CM6 运行时（sdk.cm6）](#page-cm6)
    - [`page-heading-fold` 标题折叠查询与命令（sdk.headingFold）](#page-heading-fold)
    - [`page-view-identity` 视图身份反查（sdk.viewIdentity）](#page-view-identity)
    - [`page-syntax` 行类型与行内标记查询（sdk.syntax）](#page-syntax)
    - [`page-host-settings` 宿主设置白名单读取（sdk.hostSettings）](#page-host-settings)
    - [`cm6-experimental` 实验入口：共享 CM6 运行时（experimental.cm6）](#cm6-experimental)
    - [`heading-fold-experimental` 实验入口：标题折叠查询与命令（experimental.headingFold）](#heading-fold-experimental)
    - [`view-identity-experimental` 实验入口：视图身份反查（experimental.viewIdentity）](#view-identity-experimental)
    - [`syntax-experimental` 实验入口：行类型与行内标记查询（experimental.syntax）](#syntax-experimental)
    - [`host-settings-experimental` 实验入口：宿主设置白名单读取（experimental.hostSettings）](#host-settings-experimental)
    - [`ref-views-popup` 只读引用浮窗请求（refViews）](#ref-views-popup)
    - [`ref-views-embed` 只读引用组件容器嵌入（refViews.mountEmbed）](#ref-views-embed)
    - [`markdown-embed-preview` 全文 Markdown 嵌入预览（refViews.registerMarkdownPreview）](#markdown-embed-preview)
    - [`theme-environment` 主题环境快照与订阅（themeEnvironment）](#theme-environment)
    - [`channel` 页面与宿主通道](#channel)
  - [3. 输入行为](#3-输入行为)
    - [`behaviors-register` 输入行为注册与观察](#behaviors-register)
    - [`behavior-order-state` 行为顺序与逐项开关持久](#behavior-order-state)
    - [`behavior-enabled-state` 行为禁用态只读可见面](#behavior-enabled-state)
  - [4. 设置](#4-设置)
    - [`addon-storage` 组件数据目录与文件监听](#addon-storage)
    - [`tool-paths` 系统工具路径登记、识别与复查](#tool-paths)
    - [`settings-context` 宿主设置能力面（setup 上下文）](#settings-context)
    - [`settings-definitions` 可序列化设置定义与值校验](#settings-definitions)
    - [`settings-scope` 作用范围解析与存储](#settings-scope)
  - [5. 渲染提供者](#5-渲染提供者)
    - [`callouts-register` 登记 Callout 类型与默认外观](#callouts-register)
    - [`renderer-aliases` 按提供者匹配大小写与热更新别名](#renderer-aliases)
    - [`renderer-execution` 按来源和程序授权的受控执行](#renderer-execution)
    - [`renderer-references` 以围栏实际来源读取文件](#renderer-references)
    - [`renderer-dependencies` 订阅已读依赖与区分缓存来源](#renderer-dependencies)
    - [`renderers-register` 渲染提供者注册](#renderers-register)
    - [`renderer-selection` 确定性选择、自动接管与首选恢复](#renderer-selection)
    - [`editor-themes-register` 编辑器主题、灯牌与预设笔记](#editor-themes-register)
    - [`diagram-theme-previews` 图表主题灯牌与预览](#diagram-theme-previews)
    - [`themes-register` 主题目录登记与唯一选择](#themes-register)
    - [`export-converters` 通用 Markdown 导出转换提供者](#export-converters)
    - [`export-preflight` 按实际围栏来源预检批量输出](#export-preflight)
    - [`runtime-resources` 运行资源的安装、迁移与受控读取](#runtime-resources)
  - [6. 命令/菜单/界面](#6-命令菜单界面)
    - [`commands-register` 命令注册与统一快捷键](#commands-register)
    - [`menus-register` 菜单项注册](#menus-register)
    - [`ui-buttons-panels` 工具栏按钮与面板](#ui-buttons-panels)
  - [7. 粘贴转换](#7-粘贴转换)
    - [`paste-rules-register` 声明式粘贴规则注册（enable 生命周期）](#paste-rules-register)

## 1. 发现与安装

**能力范围**：宿主清单发现、身份声明、兼容判定、注册入口与官方登记

### `manifest-declaration` 私有身份声明（vsidianAddon 清单字段）

**分层**：稳定 API 面（发行状态见台账与条目说明） · **执行端**：组件宿主代码 · **引入**：#350（T01）

**目标**：组件在自己的 package.json 顶层用私有字段声明身份与兼容范围。没有声明的普通扩展不进入组件列表；声明非法者保留状态与原因，不静默忽略。

语义要点：
- **生命周期**：manifestVersion 是身份声明格式版本（当前 1），与公开 API 版本分开；清单只承担识别与兼容，不列能力与激活条件（能力由代码注册）。
- **错误与拒绝**：四种可辨认拒绝原因：field-not-object / manifest-version-unsupported / api-invalid / experimental-invalid。

签名事实源：`src/shared/addonIdentity.ts`

```ts
/** 私有身份声明字段名（package.json 顶层） */
export const ADDON_MANIFEST_FIELD = 'vsidianAddon'

/** 身份声明格式版本（与公开 API 版本分开） */
export const ADDON_IDENTITY_MANIFEST_VERSION = 1

/** 合法身份声明形状 */
export interface AddonIdentityDeclaration {
  /** 声明格式版本（当前仅支持 1） */
  manifestVersion: number
  /** 支持的稳定 API 范围（semver range 子集，如 '^1.0.0'） */
  api: string
  /** 确有使用时才声明的实验入口兼容范围（入口名 → 版本范围） */
  experimental?: Readonly<Record<string, string>>
}

/** 声明解析结果：none = 普通扩展（无声明，不入组件列表） */
export type AddonDeclarationParseResult =
  | { kind: 'none' }
  | {
      kind: 'invalid'
      /** 拒绝原因（呈现层组句用） */
      reason: 'field-not-object' | 'manifest-version-unsupported' | 'api-invalid' | 'experimental-invalid'
    }
  | { kind: 'ok'; declaration: AddonIdentityDeclaration }
```

**验证**：`test/unit/addonIdentity.test.ts`、`test/integration/suite/addonT02Cases.ts`

### `compatibility` 兼容判定（稳定 API 范围与实验入口）

**分层**：稳定 API 面（发行状态见台账与条目说明） · **执行端**：组件宿主代码 · **引入**：#350（T01）

**目标**：声明的 api 范围须包含宿主当前稳定 API 版本（首个候选 1.0.0）；声明的实验入口逐项核对宿主已提供且版本匹配。API 版本独立于 Vsidian 本体版本号。

语义要点：
- **生命周期**：不因普通本体升级自动改变稳定 API 兼容判断；宿主实验入口未提供的入口名判 experimental-unsupported（如实反映未发布）。
- **错误与拒绝**：api-range / experimental-unsupported / experimental-incompatible 三种拒绝；experimental 拒绝时点名入口名。

签名事实源：`src/shared/addonIdentity.ts`

```ts
/**
 * 宿主当前稳定 API 版本（`^1.0.0` 语义的基准）。自 1.1.0
 * （2026-10-16）起随 Vsidian 本体发行并产生兼容承诺——附加组件声明的
 * api 范围须包含该版本才判兼容；API 版本独立于 Vsidian 本体版本号， 随
 * 携带 API 变更的本体发布同笔升版。
 */
export const ADDON_API_VERSION = '1.13.0'

/** 兼容判定的宿主侧输入 */
export interface AddonCompatibilityHost {
  /** 宿主当前提供的稳定 API 版本 */
  apiVersion: string
  /** 宿主当前支持的实验入口表（入口名 → 宿主侧版本范围；未发布的入口不在表内） */
  experimental: Readonly<Record<string, string>>
}

export type AddonCompatibility =
  | { compatible: true }
  | {
      compatible: false
      reason: 'api-range' | 'experimental-unsupported' | 'experimental-incompatible'
      /** experimental 拒绝时点名入口名 */
      entry?: string
    }

/** 兼容判定：声明范围须包含宿主稳定 API 版本；声明的实验入口须宿主已提供
 *  且版本匹配。当前宿主实验入口表为空——任何 experimental 声明都会被判
 *  experimental-unsupported（如实反映「实验入口未发布」）。 */
export function checkAddonCompatibility(
  declaration: AddonIdentityDeclaration,
  host: AddonCompatibilityHost,
): AddonCompatibility {
  if (!satisfiesSemverRange(declaration.api, host.apiVersion)) {
    return { compatible: false, reason: 'api-range' }
  }
  for (const [entry, range] of Object.entries(declaration.experimental ?? {})) {
    const hosted = host.experimental[entry]
    if (hosted === undefined) {
      return { compatible: false, reason: 'experimental-unsupported', entry }
    }
    if (!satisfiesSemverRange(range, hosted)) {
      return { compatible: false, reason: 'experimental-incompatible', entry }
    }
  }
  return { compatible: true }
}
```

**验证**：`test/unit/addonIdentity.test.ts`、`test/unit/addonRegistry.test.ts`

### `register-addon` 宿主注册入口（registerAddon）

**分层**：稳定 API 面（发行状态见台账与条目说明） · **执行端**：组件宿主代码 · **引入**：#350（T01）、#351（T02）

**目标**：Vsidian activate() 返回的公开导出 API：组件经 extensions.getExtension('onegayi.vsidian').exports 调用 registerAddon 接入。owner 为调用者的原生 Extension 身份，组件激活中即可调用（不要求 isActive）。

语义要点：
- **生命周期**：Vsidian 先就绪 API 再扫描唤醒；VSCode 也可能先原生激活组件——两条路径使用相同的校验。同一接入代次重复注册返回 already-registered（不重跑 setup）；手动重试先 dispose 旧句柄再注册。dispose 重复调用无害。
- **错误与拒绝**：四种拒绝：not-addon-extension / extension-not-in-host / incompatible-api / already-registered（普通 API 拒绝，不算组件故障）。

签名事实源：`src/host/addons/addonWiring.ts`

```ts
/**
 * 公开导出 API（T02 形状；apiVersion 1.0.0 为首个候选版本——草案，未发布，
 * 不冒充已发布稳定契约）。
 */
export interface VsidianAddonExports {
  /** 宿主当前提供的稳定 API 版本 */
  readonly apiVersion: string
  /**
   * 附加组件接入注册入口。owner 为调用者的原生 Extension 身份（至少含
   * id；组件激活中即可调用）。同一接入代次重复注册返回
   * already-registered（不重跑 setup）；手动重试先 dispose 旧句柄（释放
   * 全部贡献）再注册。成功结果的 dispose 即「所属组件释放句柄」（设计
   * §3），重复调用无害。
   */
  registerAddon(
    owner: { id: string },
    definition?: AddonDefinition,
  ): AddonRegistrationResult & { dispose?(): void }
}

/** 本扩展自身 ID（附加组件建议声明对它的原生依赖） */
export const VSIDIAN_EXTENSION_ID = 'onegayi.vsidian'
```

**验证**：`test/unit/addonHostRegistration.test.ts`、`test/unit/addonCoordinator.test.ts`、`test/integration/suite/addonT02Cases.ts`

### `addon-definition` 注册定义与两段生命周期（setup/enable）

**分层**：稳定 API 面（发行状态见台账与条目说明） · **执行端**：组件宿主代码 · **引入**：#351（T02）

**目标**：设置接入与运行功能分别管理：setup 注册设置定义、自己的设置页与设置通信（普通停用后保留）；enable 注册编辑器页面入口与运行功能（按用户功能开关启停）。

语义要点：
- **生命周期**：setup 在注册成功时本代次恰好一次；enable 开启时调用、关闭或故障时释放所属注册；作者可登记清理回调，退出作用范围时执行。可归因的注册/初始化/回调异常触发全组件故障暂停（释放注册、保留偏好、提供手动重试）。

签名事实源：`src/host/addons/addonRegistry.ts`

```ts
/** 组件注册传入的定义（T02 形状：setup 轻量接入 + enable 运行装配） */
export interface AddonDefinition {
  /** 轻量接入回调：注册成功时在本接入代次恰好调用一次 */
  setup?(context: AddonSetupContext): void
  /** 运行装配回调：按用户功能开关开启时调用；关闭或故障时释放所属注册 */
  enable?(context: AddonEnableContext): void
}

/** 轻量接入上下文（setup 生命周期：设置定义 + 自己的设置入口 + 设置通信。
 *  普通功能停用后保留；故障暂停时回收组件代码——迟到注册被拒） */
export interface AddonSetupContext extends AddonRegistrationContext {
  /** 本组件在当前执行机上的系统工具；登记和配置不代表执行授权。 */
  readonly tools?: AddonToolManager
  /** 组件运行资源管理；手动停用仍可离线安装和预下载。 */
  readonly runtimeResources?: AddonResourceManager
  /** 设置能力面（T04 起含读写与事件；定义归组件隔离范围） */
  readonly settings: AddonSettingsContextApi
  /** #404 组件数据目录（globalStorage 语义的隔离可写目录 + 文件监听；
   *  富结构数据（规则对象等）归本面，不并入设置存储的一层边界） */
  readonly storage: AddonStorageFacet
  /** 设置生命周期通道（归 setup 所在的生命周期） */
  readonly channel: AddonChannelRegistry
}

/** 运行上下文（enable 生命周期：编辑器页面入口 + 运行通道 + 粘贴规则 +
 *  清理回调。开启时装配；关闭或故障时释放所属注册） */
export interface AddonEnableContext extends AddonRegistrationContext {
  /** 声明 Callout 默认外观，不要求注册编辑器页面或联想。 */
  readonly callouts?: AddonCalloutsFacet
  /** 仅本次运行代次可用的受控资源读取。 */
  readonly runtimeResources?: AddonResourceReader
  /** 编辑器页入口登记（自身安装目录内的相对路径；每组件一个编辑器入口，
   *  第二个登记拒绝） */
  readonly pages: {
    registerEditor(entry: AddonPageEntryInput): AddonRegistrationHandle
  }
  /** #546 T07 主题元数据登记（宿主运行功能阶段——不依赖先开编辑器页面；
   *  登记只进目录与选择，实际渲染执行仍归页面 renderers 注册） */
  readonly themes: AddonThemesRegistrationFacet
  /** #404 组件数据目录（与 setup 上下文同一实例——数据能力与功能开关无关） */
  readonly storage: AddonStorageFacet
  /** 运行生命周期通道（停用即注销） */
  readonly channel: AddonChannelRegistry
  /** #541 T01 粘贴转换规则登记（有效规则广播到已开与新开编辑器页面，
   *  在富文本粘贴的 HTML→Markdown 遍历中消费） */
  readonly paste: AddonPasteRulesContextApi
  /** 通用 Markdown 导出的宿主转换提供者登记，随 enable 代次释放。 */
  readonly exportConverters: AddonExportConvertersContextApi
  /** 登记清理回调（停用/故障/代次终结时执行；重复释放无害） */
  onDispose(callback: () => void): void
}

/** 注册面返回的释放句柄（重复 dispose 无害；迟到登记被拒时为 no-op） */
export interface AddonRegistrationHandle {
  dispose(): void
}
```

**验证**：`test/unit/addonRuntime.test.ts`、`test/integration/suite/addonT02Cases.ts`、`test/integration/suite/addonT12Cases.ts`

### `official-registry` 官方（核心）组件登记表

**分层**：稳定 API 面（发行状态见台账与条目说明） · **执行端**：组件宿主代码 · **引入**：#354（T05）

**目标**：官方归属只由主仓库维护的扩展 ID 清单判定（唯一入口 isOfficialAddon）；组件不能自行声明「核心」。表内已登记首个官方组件 vsidian-easy-typing，后续官方组件发布时增行登记。

语义要点：
- **生命周期**：登记官方组件只改 officialAddons.ts；表内容变化不构成兼容性承诺（第三方不得依据曾在表内/表外主张契约）。

签名事实源：`src/shared/officialAddons.ts`

```ts
/** 官方附加组件登记条目（extensionId 是判定键；label 备注不参与判定） */
export interface OfficialAddonEntry {
  /** 官方组件的 VSCode 扩展 ID（publisher.name） */
  readonly extensionId: string
  /** 维护备注（用途或发布仓线索；仅文档性质） */
  readonly label?: string
}

/**
 * 官方（核心）附加组件登记表。已登记首个官方组件 vsidian-easy-typing；
 * 后续官方组件发布时在此增行，「核心组件」侧栏分组随之出现对应条目。
 */
export const OFFICIAL_ADDON_REGISTRY: readonly OfficialAddonEntry[] = [
  { extensionId: 'ONEGAYI.vsidian-easy-typing', label: '官方输入增强组件（上游 Obsidian Easy-Typing 移植）' },
]

/** 判定用 ID 清单（登记表的投影视，供 isOfficialAddon 与文档消费） */
export const OFFICIAL_ADDON_EXTENSION_IDS: readonly string[] = OFFICIAL_ADDON_REGISTRY.map(
  (entry) => entry.extensionId,
)
```

**验证**：`test/unit/addonIdentity.test.ts`

### `addon-status` 组件状态模型与设置页呈现

**分层**：稳定 API 面（发行状态见台账与条目说明） · **执行端**：组件宿主代码 · **引入**：#350（T01）、#355（T06 运行状态）、#472（搜索摘要）

**目标**：设置页「附加组件」分页的状态载荷：七种状态覆盖注册、唤醒在途、待注册、不兼容、激活失败、宿主不可查与声明非法；故障暂停标注但不改变「已启用」归类。#472 起已注册有定义组件附带 settingsSearchIndex 摘要（定义 title/description 与组声明——组件设置分页全局搜索索引的数据源，随 addons.state 既有链路推送）。

语义要点：
- **生命周期**：启用偏好与实际故障分别记录（enabled 与 fault 两个字段）；host-unavailable 原因不可判——不直接写成未安装或装错侧。

签名事实源：`src/shared/addonIdentity.ts`

```ts
export interface AddonStatusEntry {
  /** 组件 ID（沿用 Extension.id） */
  id: string
  /** 展示名（displayName 或 id 回退） */
  label: string
  /** 官方归属（仅 OFFICIAL_ADDON_EXTENSION_IDS 判定） */
  official: boolean
  status: AddonStatusKind
  /** 原因/摘要原文（错误消息、声明范围等；呈现层原样展示或组句） */
  detail?: string
  /** 不兼容时携带的声明 api 范围（组句呈现） */
  apiRange?: string
  /** #351 T02 运行状态（已注册组件附带）：用户偏好生效值（设置页开关
   *  与「已启用/已停用」归类依据）；未注册组件缺省 */
  enabled?: boolean
  /** #351 T02 故障暂停（可归因异常原文——基础可观察，完整诊断归 T12） */
  fault?: { reason: string }
  /** #351 T02 设置页入口当前可装载（「打开设置页」入口可见性） */
  hasSettingsPage?: boolean
  /** #353 T04 已注册设置定义（「基础设置」入口可见性；故障暂停时定义
   *  保留——入口仍在，平台基础控件可用） */
  hasSettingsDefinitions?: boolean
  /** #472 定义搜索摘要（全局搜索索引数据源——定义 title/description 与组
   *  声明随 addons.state 既有链路推送；仅已注册有定义组件附带） */
  settingsSearchIndex?: import('./addonSettings').AddonSettingsSearchIndex
}

/** 设置页状态列表条目（发现/注册协调的呈现载荷；协议 addons.state 使用） */
export type AddonStatusKind =
  /** 已注册（setup 已在本接入代次执行） */
  | 'registered'
  /** 唤醒在途（Vsidian 主动 activate 进行中） */
  | 'activating'
  /** 已激活（原生或唤醒）但组件尚未调用注册入口 */
  | 'awaiting-registration'
  /** 合法声明但 API 范围/实验兼容不符（不唤醒） */
  | 'incompatible'
  /** 主动唤醒失败（激活抛错） */
  | 'activation-failed'
  /** 曾发现，当前宿主已查不到（原因不可判——不等于未安装或装错侧） */
  | 'host-unavailable'
  /** 声明形状非法 */
  | 'invalid-declaration'
```

**验证**：`test/integration/suite/addonT02Cases.ts`、`test/browser/addonSidebar.mjs`

## 2. 页面 SDK

**能力范围**：编辑器/设置页的装载协议、注入 SDK、统一视图与编辑、通道

### `page-sdk` 注入组件工厂的页面 SDK

**分层**：稳定 API 面（发行状态见台账与条目说明） · **执行端**：编辑器页、设置页 · **引入**：#351（T02），facet 随 T06–T11 与 #553 增补

**目标**：装载器核对入口身份后调用工厂注入 SDK：装载身份（组件 ID + 代次 + 页面种类）、七个能力 facet（views/behaviors/behaviorState/settingsContext/commands/menus/renderers 等）、CM6 扩展登记、设置页挂载根、资源地址与释放回调。

语义要点：
- **生命周期**：代次是硬边界：旧工厂注册、旧消息、迟到结果不能接入新代次；onDispose 回调在停用/故障/代次回收时执行（重复释放无害）。
- **错误与拒绝**：views/behaviors/commands/menus/renderers/ui 六个 facet 仅编辑器页提供（设置页为 undefined）；behaviorState 与 settingsContext 两面两端点分布——前者编辑器页与设置页均提供、后者仅设置页提供；resourceUri 越出资源子目录返回 null（组件不得自造越界地址）。

签名事实源：`src/shared/addonPage.ts`

```ts
/** 注入组件工厂的页面 SDK（T02 子集：页面装配、共享运行时、资源与通信
 * 生命周期；T06（#355）起编辑器页提供 views 面——统一视图句柄、快照与
 * 文本提交；T07（#356）起编辑器页提供 behaviors 面——可组合输入行为的
 * 注册与观察；T09（#358）起提供 renderers 面——代码块渲染提供者候选
 * 登记；六组稳定能力的其余部分属后续票） */
export interface VsidianAddonPageSdk {
  /** 本次装载身份：组件 ID + 装载代次 + 页面种类 */
  readonly addon: { id: string; generation: number; page: AddonPageKind }
  /** #582 编辑器页与设置页均提供；可选声明兼容旧宿主与既有 SDK 消费方。
   *  随平台语言即时通知，不重载组件工厂或丢失页面状态。 */
  readonly locale?: AddonLocaleFacet
  /** 前五项是 API 1.11.0 转正前的兼容路径，与顶层属性共享实例。
   *  使用旧路径或联想实验入口仍须在清单 experimental 声明对应范围。 */
  readonly experimental: {
    readonly cm6?: AddonCm6Runtime
    readonly headingFold?: AddonHeadingFoldFacet
    readonly viewIdentity?: AddonViewIdentityFacet
    readonly syntax?: AddonSyntaxFacet
    readonly hostSettings?: AddonHostSettingsFacet
    /** #876 仅为已声明该入口的组件提供正文临时预览。 */
    readonly suggestionPreview?: AddonSuggestionPreviewFacet
    /** #877 仅为已声明兼容范围的组件提供；未声明仍可使用稳定列表和常用控件。 */
    readonly suggestionLayout?: AddonSuggestionLayoutFacet
    /** #879 仅在组件清单显式声明兼容范围时提供的联想自绘入口。 */
    readonly suggestionRender?: AddonSuggestionRenderFacet
    /** 原生列表与网格的单项内容自绘，独立声明版本。 */
    readonly suggestionCell?: AddonSuggestionCellFacet
  }
  /** 仅编辑器页：复用本页 CM6 的 state、view 和 language 读树子集。 */
  readonly cm6?: AddonCm6Runtime
  /** 仅编辑器页：按 Live 实例查询与操作标题折叠。 */
  readonly headingFold?: AddonHeadingFoldFacet
  /** 仅编辑器页：从 CM6 EditorView 反查视图实例 ID。 */
  readonly viewIdentity?: AddonViewIdentityFacet
  /** 仅编辑器页：查询 Live 实例的行类型和行内标记。 */
  readonly syntax?: AddonSyntaxFacet
  /** 仅编辑器页：读取白名单内宿主设置的当前值。 */
  readonly hostSettings?: AddonHostSettingsFacet
  /** T06（#355）统一视图面（仅编辑器页；设置页为 undefined）：主正文、
   *  嵌入内部 Live 与悬停引用的句柄列表、快照读取、文本提交（默认原子
   *  或显式 joinPrevious）与选区/定位——来源身份由 SDK 注入 */
  readonly views?: AddonViewsFacet
  /** 仅编辑器页：根据输入结果显示候选，明确确认后由平台提交原子编辑。 */
  readonly suggestions?: AddonSuggestionsFacet
  /** T07（#356）输入行为面（仅编辑器页；设置页为 undefined）：注册可
   *  组合输入行为（按有效序依次修饰同次操作，后续行为读取前序结果，
   *  每次修饰按自己的原子声明提交）与只读输入观察——注册与观察分开，
   *  onChanged 不是原操作的第二写入口 */
  readonly behaviors?: AddonBehaviorsFacet
  /** #476 行为禁用态只读面（编辑器页与设置页**均提供**）：查询本组件
   *  行为启用快照（运行态 + 被禁行为局部 id 集）与订阅变化（宿主落库
   *  后即时通知）。只读——无任何写入宿主状态的成员；与 behaviors 面
   *  分开（register 在设置页无意义，本面只报事实）。组件被停用后设置
   *  页不卸载，本面仍可查询与订阅（灰态消费场景） */
  readonly behaviorState?: AddonBehaviorStateFacet
  /** #553 设置页上下文面（仅设置页提供；编辑器页为 undefined）：「组件
   *  设置」详情的平台侧上下文——作用域标签状态（user/workspace + 工作
   *  区在场）与搜索定位目标（def/group 键）的快照读取与变化订阅。数据
   *  源是设置页的平台外壳（作用域切换与 #472 定位链路），组件经本面
   *  取得这些信息而不读取平台私有 DOM。onLocateTarget 订阅即回放当前
   *  挂起目标（页面装载晚于定位到达的补投；null 表示清除） */
  readonly settingsContext?: AddonSettingsContextFacet
  /** #799 仅自绘设置页：可单独使用，也可继续全部自绘。 */
  readonly settingsControls?: AddonSettingsControlsFacet
  /** #792 仅编辑器页：定位本组件设置，可在目标页提供一次轻提示。 */
  readonly settingsNavigation?: AddonSettingsNavigationFacet
  /** T10（#359）命令面（仅编辑器页；设置页为 undefined） */
  readonly commands?: AddonSdkCommandsFacet
  /** T10（#359）菜单面（仅编辑器页；设置页为 undefined） */
  readonly menus?: AddonSdkMenusFacet
  /** T09（#358）渲染提供者面（仅编辑器页；设置页为 undefined）：登记
   *  代码块渲染候选——可序列化声明上报宿主参与确定性选择，回调留在
   *  本页执行；生效表广播回来后才承担挂载（顺序不靠装载竞速） */
  readonly renderers?: AddonRenderersFacet
  /** T05（#544）只读引用视图面（仅编辑器页；设置页为 undefined）：请求
   *  内核引用浮窗与本次请求关闭句柄（单页单浮窗，新请求替换旧请求）；
   *  T06 起在同一 facet 上扩展组件容器挂载入口 */
  readonly refViews?: AddonSdkRefViewsFacet
  /** #546 T07 主题环境面（仅编辑器页；设置页为 undefined）：VSCode 实际
   *  生效主题的明暗快照与变化订阅（四态两轴投影——亮色高对比不为暗；
   *  重复值不通知；通知在缓存更新后送达——回调中 get 拿新值；代次释放
   *  自动退订）。快照源为宿主事件推送，不由组件自行嗅探样式环境 */
  readonly themeEnvironment?: AddonThemeEnvironmentFacet
  /** T11（#360）界面面（仅编辑器页；设置页为 undefined）：工具栏按钮与
   *  面板的挂载注册（平台预定义挂载点——不接管内核容器） */
  readonly ui?: AddonSdkUiFacet
  /** 编辑器页：登记 CM6 扩展（经页面装配槽挂载；返回是否被接受） */
  registerExtension(extension: Extension): boolean
  /** 设置页：取得本组件的挂载根（编辑器页返回 null；重复调用各建新根） */
  mountRoot(): HTMLElement | null
  /** 取组件安装目录内资源的本页地址（宿主装载时已按本 webview 授权；
   *  字面 `..` 等越界相对路径返回 null——#395 P3 措辞降级：本层只拦字面
   *  形态，是防呆层而非安全边界，编码变形与同 realm 直连不在防线内；
   *  有效边界是 localResourceRoots 包含性 + 宿主 realpath 守卫） */
  resourceUri(relativePath: string): string | null
  /** 页面 → 宿主 JSON 请求（载荷与结果可序列化；结束态见 AddonChannelOutcome） */
  readonly channel: {
    request(topic: string, payload: unknown, opts?: { timeoutMs?: number }): Promise<AddonChannelOutcome>
  }
  /** 登记释放回调（停用/故障/代次回收时执行；重复释放无害） */
  onDispose(callback: () => void): void
}

/** 组件工厂：由构建辅助工具的 defineAddonPage 登记，装载器注入 SDK 调用 */
export type AddonPageFactory = (sdk: VsidianAddonPageSdk) => void

export type AddonPageKind = 'editor' | 'settings'
```

**验证**：`test/unit/addonPageLoader.test.ts`、`test/browser/addonPageSdk.mjs`、`test/integration/suite/addonT02Cases.ts`

### `page-locale` 页面生效语言快照与订阅（locale）

**分层**：稳定 API 面（发行状态见台账与条目说明） · **执行端**：编辑器页、设置页 · **引入**：#582

**目标**：#582 新增只读 sdk.locale：组件按平台生效语言选择自己的文案，语言切换时就地更新已挂载界面，不重载工厂或清空组件状态。本能力开发中，尚未计入已发行 API 版本；旧宿主须特性检测。

语义要点：
- **适用模式**：编辑器页与设置页均提供，与 live/reading 模式无关。SDK 声明为可选成员以兼容旧宿主与既有结构化消费者；本面没有语言设置写入成员。
- **生命周期**：get 同步读取当前快照，查询不受代次释放影响。onChange 不立即回放，首值由 get 读取；只在生效语言代码变化时通知，同语言换包不重发，回调前 get 已是新值。同一回调的多次订阅独立；返回幂等退订函数，所属装载释放时自动全部回收，已释放代次的迟到订阅为 no-op。
- **错误与拒绝**：订阅回调同步抛错按既有主题环境口径归因上报组件运行期故障，由宿主裁决暂停；不阻断平台语言刷新与其他组件的通知。
- **多语言与本地化**：与平台 UI 共用 resolveLocale(general.language, vscode.env.language) 的生效结果：显式偏好优先，auto 跟随宿主显示语言。页面只读首帧数据岛与 locale.changed 已装配的 i18n 快照，不读取 navigator.language、操作系统语言或裸宿主语言作为旁路。当前代码为 en / zh-cn，公开返回类型为 string；仅缺失或损坏语言启动数据时沿用内核空串，不伪造回退语言。

签名事实源：`src/shared/addonPage.ts`

```ts
/** #582 页面生效语言：与平台 UI 共用 general.language 偏好 + 宿主显示
 *  语言解析后的快照，不读取浏览器/操作系统语言。 */
export interface AddonLocaleFacet {
  /** 当前语言代码（现有 en / zh-cn；string 为后续语言留口）。仅平台尚未
   *  成功装配语言包时为空串，与内核快照一致；只读查询不受代次释放影响。 */
  get(): string
  /** 只通知语言代码变化，不立即回放（首值经 get 读取）；回调前快照已
   *  更新。同一回调可独立多次订阅；返回幂等退订，代次释放自动回收，
   *  已释放代次的迟到订阅为 no-op。回调异常按组件运行期故障上报。 */
  onChange(listener: (locale: string) => void): () => void
}
```

**验证**：`test/unit/addonPageLocale.test.ts`、`test/unit/addonSettingsArea.test.ts`、`test/unit/addonApiSurface.test.ts`、`test/addonApi/publicApiConsumer.ts`、`test/browser/addonSettingsContext.mjs`、`test/integration/suite/addonT02Cases.ts`

### `page-settings-context` 设置页上下文面（settingsContext）

**分层**：稳定 API 面（发行状态见台账与条目说明） · **执行端**：设置页 · **引入**：#553

**目标**：#553 详情自绘页优先起设置页提供的平台上下文：作用域标签状态（用户默认/当前工作区 + 工作区在场）与全局设置搜索的定位目标（定义/分组键）的快照读取与变化订阅——组件自绘设置页据此对齐「当前写到哪一层」并承接搜索跳转的页内定位（切自己的页内 Tab 并定位控件），不读取平台私有 DOM。

语义要点：
- **适用模式**：仅设置页提供（编辑器页为 undefined）；数据源是设置页的平台外壳——作用域切换点击与 #472 定位链路经页面级 runtime 上抛。
- **生命周期**：查询（scopeState/locateTarget）不做代次守卫（只读无副作用）；订阅（onScopeChange/onLocateTarget）过 isLoadActive 守卫——已释放代次的迟到登记为 no-op 退订，释放时已有的订阅由 releaseLoad 整组回收。onLocateTarget 订阅即回放当前挂起目标（页面装载晚于定位到达的补投；null 表示清除）。

签名事实源：`src/shared/addonSettingsContextApi.ts`

```ts
/** 设置页上下文面（仅设置页提供；编辑器页为 undefined） */
export interface AddonSettingsContextFacet {
  /** 当前作用域快照（拉取式——重复读取同代次内一致，页面级当前值） */
  scopeState(): AddonSettingsScopeSnapshot
  /** 订阅作用域/工作区状态变化；返回退订函数（重复退订无害） */
  onScopeChange(listener: (state: AddonSettingsScopeSnapshot) => void): () => void
  /** 当前未消费的定位目标（null = 无挂起目标） */
  locateTarget(): AddonSettingsLocateTarget | null
  /** 订阅定位目标交付：订阅时如有挂起目标先回放一次（补投），此后每次
   *  交付（含 null 清除）通知；返回退订函数（重复退订无害） */
  onLocateTarget(listener: (target: AddonSettingsLocateTarget | null) => void): () => void
  /** #792 自绘页切好页签、挂好控件后传回原目标对象与本页元素。平台展开
   *  details、滚动、高亮并按需提示；非当前、重复或不可见的落点返回 false。 */
  revealTarget?(target: AddonSettingsLocateTarget, element: HTMLElement): boolean
}

/** 作用域快照：当前生效的作用范围标签 + 工作区在场状态 */
export interface AddonSettingsScopeSnapshot {
  /** 平台作用域标签的当前选中值（user = 用户默认层；workspace = 当前工作区层） */
  readonly scope: 'user' | 'workspace'
  /** 宿主是否打开了工作区（false 时工作区层不可用——组件据此呈现明确状态） */
  readonly hasWorkspace: boolean
}

/** 搜索定位目标（全局设置搜索命中定义/分组后交给自绘页的落点） */
export interface AddonSettingsLocateTarget {
  /** def = 设置定义键；group = 设置分组键（与平台注册的 keys 同空间） */
  readonly kind: 'def' | 'group'
  readonly key: string
}
```

**验证**：`test/unit/addonPageLoader.test.ts`、`test/browser/addonSettingsContext.mjs`

### `page-settings-navigation` 定位组件设置与目标页轻提示

**分层**：稳定 API 面（发行状态见台账与条目说明） · **执行端**：编辑器页、设置页 · **引入**：#792

**目标**：编辑器中的用户操作经 sdk.settingsNavigation.open 打开或复用设置页，定位本组件已登记的定义或分组，可在落点显示一条轻提示。

语义要点：
- **适用模式**：编辑器页（实时预览、阅读模式）发起；基础表单自动定位，自绘页经 sdk.settingsContext.onLocateTarget 收到目标，切好页签并挂好控件后调用 revealTarget。两个新增入口都可选，兼容旧宿主。
- **坐标与数据形状**：目标复用 AddonSettingsLocateTarget：def 指定义键，group 指分组键。组件 ID 与装载代次由平台注入。revealTarget 只接收当前目标原对象和本代次 mountRoot 内的元素。
- **生命周期**：装载前挂起最新请求；再次主动定位同一键仍生效。状态推送、重复确认及订阅回放不重弹。切页、切换组件或关闭详情时撤下旧反馈。
- **错误与拒绝**：open 为 true 表示已发送，不代表宿主已接受。无效载荷或已释放时返回 false；宿主拒收失效代次、停用组件或未登记目标。revealTarget 对非当前目标、不在场元素与已成功定位的请求返回 false。
- **多语言与本地化**：可选提示指定 neutral、warning 或 error。text 沿用 AddonLocalizedText，按目标页当前语言解析为纯文本。
- **呈现形态**：定位时展开包含落点的 details，滚动到唯一落点并短暂高亮；仅在目标设置页显示提示，不抢焦点。

签名事实源：`src/shared/addonSettingsContextApi.ts`

```ts
/** 仅编辑器页。由用户操作触发；目标限定本组件已注册的定义或分组。 */
export interface AddonSettingsNavigationFacet {
  /** true 仅表示已发送；宿主仍会复核代次和目标，成功定位后才显示提示。 */
  open(target: AddonSettingsLocateTarget, toast?: AddonSettingsToast): boolean
}

/** 组件自有文案，按目标设置页的生效语言选值。 */
export interface AddonSettingsToast {
  readonly severity: 'neutral' | 'warning' | 'error'
  readonly text: AddonLocalizedText
}
```

**验证**：`test/unit/addonPageLoader.test.ts`、`test/unit/addonRuntime.test.ts`、`test/unit/settingsPageHost.test.ts`、`test/unit/addonSettingsArea.test.ts`、`test/addonApi/publicApiConsumer.ts`、`test/browser/addonSettingsContext.mjs`、`test/integration/suite/addonT02Cases.ts`

### `page-settings-controls` 自绘设置页的可选控件（settingsControls）

**分层**：稳定 API 面（发行状态见台账与条目说明） · **执行端**：设置页 · **引入**：#799

**目标**：自绘页可独立使用或组合展开设置、图文状态、资源行与权限行，也可完全自绘。平台继续管理外壳、作用域、总开关和故障恢复。

语义要点：
- **适用模式**：仅设置页。expandable 的开关和收展互不联动，开关写入由组件处理。package 只管理本组件登记的运行资源，普通停用仍可预下载；bundled、tool 不提供下载或移除。
- **生命周期**：资源行装载只核对本地状态；下载、导入和移除由用户触发，移除在宿主确认。dispose 撤下单项，页面释放时回收订阅，旧代次不再触发操作。
- **错误与拒绝**：下载失败可重试或导入。权限行的 request、revoke 只通知组件，不能替代宿主裁决；管理入口按装载身份定位使用方。组件动作回调异常上报宿主。
- **自动规则**：没有单条授权数据时，使用可选 managePermissions() 直接定位本组件；不构造虚假的权限行，不授予访问权。
- **多语言与本地化**：组件文案支持 AddonLocalizedText，动作、状态图标和短文字跟随设置页语言与主题。
- **呈现形态**：将 element 挂入组件自己的根；展开行的 content 可放任意控件，element.open 控制展开，update 保留展开状态。缺失资源在 required=false 时用中性状态。

签名事实源：`src/shared/addonSettingsUi.ts`

```ts
export interface AddonSettingsControlsFacet {
  /** 旧宿主只有组件自备 configure 的资源行。 */
  readonly toolPicker?: true
  /** 打开权限管理并定位到本组件，无需持有单条权限记录。旧代次调用无效。 */
  managePermissions?(): void
  expandable(options: AddonExpandableSetting): AddonExpandableControl
  status(options: AddonSettingStatus): AddonSettingsControl<AddonSettingStatus>
  resource(options: AddonToolResourceItem): AddonSettingsControl<AddonToolResourceItem>
  resource(options: AddonResourceItem): AddonSettingsControl<AddonResourceItem>
  permission(options: AddonPermissionItem): AddonSettingsControl<AddonPermissionItem>
}

export interface AddonSettingsControl<T> {
  readonly element: HTMLElement
  /** 替换显示参数和回调，不替换根节点。 */
  update(options: T): void
  /** 撤下控件并解除订阅；页面卸载时统一回收。 */
  dispose(): void
}

export interface AddonExpandableControl extends AddonSettingsControl<AddonExpandableSetting> {
  /** 默认收起。直接读写 open 或向设置定位面传入内容区内的落点。 */
  readonly element: HTMLDetailsElement
  readonly content: HTMLElement
}

export interface AddonExpandableSetting {
  readonly label: AddonLocalizedText
  readonly status?: AddonSettingStatus
  readonly toggle?: {
    readonly checked: boolean
    readonly label?: AddonLocalizedText
    onChange(checked: boolean): void
  }
}

export interface AddonSettingStatus {
  readonly tone: 'neutral' | 'ready' | 'busy' | 'warning' | 'error'
  readonly text: AddonLocalizedText
}

export type AddonResourceItem = {
  readonly label: AddonLocalizedText
  readonly description?: AddonLocalizedText
} & (
  | { readonly kind: 'bundled'; openDirectory?(): void }
  | { readonly kind: 'tool'; readonly status: AddonSettingStatus; configure(): void; openDirectory?(): void }
  | {
    readonly kind: 'package'
    /** 本组件在 setup.runtimeResources 登记的资源名与可选来源 ID。 */
    readonly resource: string
    readonly source?: string
    /** 未选路径传 false：缺失为中性提示，仍可预下载。 */
    readonly required?: boolean
    /** 已核实状态供组件汇总当前所选方案；不含文件内容或下载地址。 */
    onState?(state: AddonResourceState): void
  }
)

/** 申请、撤销只通知组件。实际授权必须走宿主受控操作，再将权威状态传回 update。 */
export type AddonPermissionItem = {
  readonly operation: 'read' | 'execute'
  readonly source: AddonLocalizedText
  readonly target: AddonLocalizedText
} & (
  | { readonly granted: false; request?(): void }
  | { readonly granted: true; revoke?(): void }
)
```

**验证**：`test/addonApi/publicApiConsumer.ts`、`test/unit/addonPageLoader.test.ts`、`test/unit/addonWiring.test.ts`、`test/browser/addonSettingsContext.mjs`、`test/integration/suite/addonT02Cases.ts`

### `page-load-protocol` 页面装载协议（指令与出站消息）

**分层**：稳定 API 面（发行状态见台账与条目说明） · **执行端**：编辑器页、设置页 · **引入**：#351（T02）

**目标**：宿主与页面之间的装载/卸载/通道/故障消息形状。装载实现细节（作者一般经构建桥间接使用，不直接记忆桥接名）；每 webview 资源独立授权，不复用另一页 URI。

语义要点：
- **生命周期**：装载指令携带代次；卸载结果区分 not-loaded / stale-generation / already-released；样式逐条独立装载互不牵连。
- **错误与拒绝**：五种装载失败原因：already-loaded / script-load-failed / identity-mismatch / no-factory-registered / factory-error（工厂同步异常与 async 工厂 rejection 同归因：按故障释放全部注册并整代次回滚，rejection 迟到则静默丢弃）。

签名事实源：`src/shared/addonPage.ts`

```ts
/** 宿主下发的装载指令载荷（URI 均由宿主经本 webview 的 asWebviewUri 构造） */
export interface AddonLoadManifest {
  addonId: string
  generation: number
  page: AddonPageKind
  /** 本代次经宿主兼容检查的已声明实验入口；缺省不启用新增实验。 */
  experimental?: readonly string[]
  /** 入口脚本的本页地址（须在 localResourceRoots 许可面内，否则资源服务拒绝） */
  scriptUri: string
  /** 随装载注入的样式表地址（逐条独立装载，互不牵连） */
  cssUris?: string[]
  /** 资源子目录的本页基址（resourceUri 的解析锚；缺省时 resourceUri 恒 null） */
  resourceBase?: string
}

/** 装载结果（授权脚本 + 身份核对 + 工厂装配的复合结局） */
export type AddonLoadOutcome =
  | {
      ok: true
      /** 逐条样式的装载结局：authorized = 表已装载可读；denied = 拒绝/失败 */
      css: Array<{ uri: string; status: 'authorized' | 'denied' }>
    }
  | { ok: false; reason: AddonLoadFailureReason; detail?: string }

export type AddonLoadFailureReason =
  /** 同一组件已在装载中（对齐设计 §2.2 的 AlreadyRegistered 语义） */
  | 'already-loaded'
  /** 脚本装载失败：未授权路径被资源服务拒绝、404 或网络失败 */
  | 'script-load-failed'
  /** 登记身份与本次入口身份不符（加载器核对组件 ID） */
  | 'identity-mismatch'
  /** 脚本执行完成但没有登记任何工厂 */
  | 'no-factory-registered'
  /** 工厂或同步装配抛出可归因异常——已按故障释放全部注册 */
  | 'factory-error'

/** 卸载结果（代次核对是硬边界：旧代次指令不生效） */
export type AddonUnloadOutcome =
  | { ok: true }
  | { ok: false; reason: 'not-loaded' | 'stale-generation' | 'already-released' }

/** 宿主 → 页面装载指令 */
export type AddonPageDirective =
  | { type: 'addon.load'; manifest: AddonLoadManifest }
  | { type: 'addon.unload'; addonId: string; generation: number }
  | {
      type: 'addon.channel.reply'
      addonId: string
      generation: number
      requestId: string
      outcome: AddonChannelOutcome
    }
  | { type: 'addon.fault'; addonId: string; generation: number; reason?: string }

/** 页面 → 宿主出站消息 */
export type AddonPageOutbound =
  | {
      type: 'addon.loaded'
      addonId: string
      generation: number
      /** 发出消息的页面种类（宿主按面对比代次——编辑器/设置两计数器独立） */
      page: AddonPageKind
      outcome: AddonLoadOutcome
    }
  | {
      type: 'addon.unloaded'
      addonId: string
      generation: number
      outcome: AddonUnloadOutcome
      /** 释放时已执行的回调数与仍滞留的通道请求数（释放完整性证据） */
      disposals: number
      releasedRequests: number
    }
  | {
      type: 'addon.faulted'
      addonId: string
      generation: number
      page: AddonPageKind
      reason: string
    }
  | {
      type: 'addon.channel.request'
      addonId: string
      generation: number
      page: AddonPageKind
      requestId: string
      topic: string
      payload: unknown
    }
```

**验证**：`test/unit/addonPageLoader.test.ts`

### `page-bridge` SDK 构建桥（vsidian-addon-sdk 虚拟模块）

**分层**：稳定 API 面（发行状态见台账与条目说明） · **执行端**：编辑器页、设置页 · **引入**：#349（V02 验证）、#351（T02 生产化）

**目标**：构建辅助工具提供的作者入口：defineAddonPage 在 IIFE 执行时把工厂推入全局登记表（作者不手写全局变量），currentSdk 读装载器注入槽（仅工厂执行期可靠）。

语义要点：
- **生命周期**：构建桥在 esbuild 解析期注入 shim（不是真实 npm 包）；组件产物为独立 IIFE（目标 chrome114——对齐下界宿主 Electron 25 / Chromium 114）。
- **自动规则**：构建桥拒绝 @codemirror/* 值导入（第一道防线）；产物静态标记断言不含 CM6 运行时串（第二道）——组件不得重打包 CM6，须经 sdk.cm6 取得（旧版 sdk.experimental.cm6）。

签名事实源：`test/fixtures/addon-v02/sdk/vsidian-addon-sdk.d.ts`

```ts
/** 组件页面入口登记：IIFE 执行时调用，装载器核对身份后注入 SDK 调工厂 */
export function defineAddonPage(
  addonId: string,
  factory: (sdk: VsidianAddonPageSdk) => void,
): void

/** 模块作用域取当前 SDK（装载器调用工厂前注入；仅工厂执行期可靠） */
export function currentSdk(): VsidianAddonPageSdk | undefined
```

**验证**：`test/fixtures/addon-v02/sdk/buildAddon.mjs`、`test/browser/addonPageSdk.mjs`

### `document-navigation` 文档打开与定位（views.openDocument）

**分层**：稳定 API 面（发行状态见台账与条目说明） · **执行端**：编辑器页 · **引入**：#543（扩展批次 T03）

**目标**：组件提交来源实例、目标路径与互斥定位，由宿主打开 Markdown 或原生文本并报告实际打开与定位结果；不提供任意文件读取面。

语义要点：
- **适用模式**：仅编辑器页，Live 与阅读态均可调用；来源可为 main/embed/hover 的有效视图，设置页不提供。
- **坐标与数据形状**：目标以来源视图的目标文档目录解析；行号为 1-based 正整数，标题与块 ID 互斥。空 target 为来源文档自身；首次越界不钳末行。CRLF 经 NewlineCoordinator 换算为 LF 行首。
- **生命周期**：组件身份与代次由 SDK 注入，来源必须仍在当前页面注册表；来源释放、页面重载、代次结束和超时终结在途请求，拒收迟到回包与定位。Markdown 经既有 view.locate/ack 确认，等待面板就绪后重读权威文本。
- **错误与拒绝**：成功区分 opened 与 located；失败携带 opened 与 invalid-request/no-workspace/escape/not-found/view-disposed/anchor-not-found/out-of-bounds/delivery-failed/error 原因。普通拒绝不触发组件故障，API 不重复弹通知。

签名事实源：`src/shared/addonNavApi.ts`

```ts
/** 定位描述（互斥三形态；缺省 = 无定位仅打开）。
 *  行号为 1-based 正整数；标题为不含 `#` 前缀的文本（与双链 [[目标#标题]]
 *  解析后形态一致）；块 ID 不含 `^` 前缀（与 [[目标#^id]] 解析后形态一致）。 */
export type AddonDocNavLocate =
  | { readonly kind: 'line'; readonly line: number }
  | { readonly kind: 'heading'; readonly heading: string }
  | { readonly kind: 'block'; readonly blockId: string }

/** 文档打开与定位请求（views.openDocument 的入参形状；来源身份由 SDK 注入）。
 *  target 为相对路径（按来源实例目标文档目录解析，越出所属根拦截）；
 *  空串 = 同文件锚点（目标即来源文档，沿双链 [[#锚点]] 语义，无需工作区）。 */
export interface AddonDocNavRequest {
  /** 来源视图实例 ID（views 面有效句柄；相对路径解析与来源存活判定基准） */
  readonly sourceInstanceId: string
  /** 目标路径（来源文档目录相对；空串 = 来源文档自身） */
  readonly target: string
  /** 可选定位描述（互斥；缺省仅打开） */
  readonly locate?: AddonDocNavLocate
}

/** 可辨认拒绝类型（规格 §4.3 失败语义表；接口冻结面） */
export type AddonDocNavRejection =
  /** 非法形状、非正整数行号或冲突定位；目标为附件类型（图片/PDF）也不
   *  在本面——一律不执行打开 */
  | 'invalid-request'
  /** 无工作区的跨文档请求（对齐双链 no-workspace 口径） */
  | 'no-workspace'
  /** 越出来源所属根 */
  | 'escape'
  /** 目标不存在（扩展名候选全未命中） */
  | 'not-found'
  /** 来源视图或请求代次失效（迟到执行拒收——旧偏移不抢回定位） */
  | 'view-disposed'
  /** 目标存在但标题/块 ID 未命中（opened 报告实际打开状态） */
  | 'anchor-not-found'
  /** 行号越出目标总行数（不自动钳到末行；opened 报告实际打开状态） */
  | 'out-of-bounds'
  /** 定位未送达（面板未就绪/已关闭或请求超时） */
  | 'delivery-failed'
  /** 宿主执行失败（打开/读取抛错） */
  | 'error'

/** 导航结果：成功分支区分 opened（目标已打开或重显）与 located（定位
 *  描述存在且已送达）；失败分支的 opened 报告失败前的实际打开状态。 */
export type AddonDocNavResult =
  | { ok: true; opened: boolean; located: boolean }
  | { ok: false; reason: AddonDocNavRejection; opened: boolean }
```

**验证**：`test/unit/addonNavApi.test.ts`、`test/unit/addonDocNav.test.ts`、`test/unit/addonDocNavDelivery.test.ts`、`test/unit/addonViews.test.ts`、`test/browser/addonDocNav.mjs`、`test/integration/suite/addonDocNavCases.ts`

### `suggestions-register` 输入联想注册（suggestions.register）

**分层**：稳定 API 面（发行状态见台账与条目说明） · **执行端**：编辑器页 · **引入**：#865、#869、#872（开发中）

**目标**：注册输入联想。组件提供触发条件和候选，平台在实际编辑的 Live 实例显示列表并处理明确确认。

语义要点：
- **适用模式**：仅实际聚焦、可编辑的 Live（含引用）。默认单个折叠光标；allowSelection 可接受一个非空选区。多选区、暂停、同步回流、组件写入及 IME 组合期不新开。查询不修改正文。initialSelection 缺省 auto：非空查询预选首行；first 选首个非禁用项，none 不预选。禁用项可浏览和预览，但不能确认。
- **坐标与数据形状**：全文 LF、UTF-16、左闭右开。语法容器从外向内，field 不含分隔符。字面量查询取前缀后到光标，替换含前缀的整个字段；正则匹配本行光标左侧末尾，首捕获组或完整匹配为查询。自定义范围须覆盖光标或选区。highlights 相对 label；cursorOffset 相对 insertText，缺省取末尾。
- **生命周期**：身份由装载器的组件 ID 和注册局部 ID 组成，名称可本地化。dispose 幂等。组件释放、故障暂停或实例销毁会移除关联面板，过期代次无法注册或提交。
- **错误与拒绝**：注册失败返回 invalid-registration、duplicate-id 或 released。非法或冲突的专用键命令 ID 属 invalid-registration。触发、查询异常或非法范围、候选由装载器上报组件故障。无可确认项时 Enter/Tab 交给编辑器。
- **历史与撤回**：方向键只移动高亮，Esc 不改正文。单击或 Enter/Tab 确认经目标视图的原子编辑管线写入，光标随同设置，撤销由宿主负责。
- **自动规则**：on 默认允许 input、delete、commit（输入法定稿）和 invoke（通用唤起）。enter 只在声明后移入匹配区时触发。shortcut 通过统一快捷键直达，仍校验触发条件；on: [] 时只能直达。同步触发回调返回 true 时替换选区，false 或 null 不匹配。
- **按键优先级**：同一 purpose 只允许用户选定的来源参加。wikilink、callout 默认内置；替代来源不可用时暂回内置，整项关闭则不回退。不同用途按用户顺序只打开一个，轮换不改顺序，不能绕过直达限制。切换、停用或来源失效取消旧请求。

签名事实源：`src/shared/addonSuggestions.ts`

```ts
export interface AddonSuggestionsFacet {
  register(registration: AddonSuggestionRegistration): AddonSuggestionRegisterResult
}

export interface AddonSuggestionRegistration {
  /** 组件内唯一的局部 ID；组件身份由装载器注入。 */
  readonly id: string
  readonly name: AddonBehaviorName
  readonly purpose: string
  readonly controls?: AddonSuggestionControls
  /** auto 沿用非空查询预选首行；first 始终选首个可确认项；none 不预选。 */
  readonly initialSelection?: 'auto' | 'first' | 'none'
  /** 组合键、搜索框扩展按键与其他控件分别显式订阅；跨类别时须同时允许。 */
  readonly keyPolicy?: { readonly modified?: boolean; readonly search?: boolean; readonly control?: boolean }
  /** 非空字面前缀；或在光标左侧本行末尾匹配的正则（首组为查询，缺省用整个匹配）；
   * 或本页同步判定，true 表示替换当前选区，亦可指定查询及替换范围。 */
  readonly trigger: string | RegExp | ((context: AddonSuggestionTriggerContext) => boolean | AddonSuggestionMatch | null)
  /** 默认 input、delete、commit、invoke。enter 须显式声明；[] 仅用专用键。 */
  readonly on?: readonly Exclude<AddonSuggestionCause, 'direct'>[]
  readonly allowSelection?: boolean
  /** 直达快捷键，id 与本组件命令共用局部命名空间。默认未绑定。 */
  readonly shortcut?: { readonly id: string; readonly defaultBindings?: readonly string[] }
  /** 初始阶段为 main。可直接返回候选数组，也可分帧或异步提供。 */
  query(context: AddonSuggestionContext, request: AddonSuggestionQuery): AddonSuggestionResult | Promise<AddonSuggestionResult>
  /** 返回 undefined 表示不接管，继续默认候选键或编辑器处理。Esc 保留给平台。 */
  onKey?(event: AddonSuggestionEvent): AddonSuggestionAction | undefined
  /** 缺省按 insertText 和 cursorOffset 替换整个字段；双链候选交由平台确认。 */
  onAccept?(event: AddonSuggestionEvent & { readonly item: AddonSuggestionItem; readonly key: 'Enter' | 'Tab' | 'click' }):
    AddonSuggestionAction | Promise<AddonSuggestionAction>
}

export type AddonSuggestionContext = AddonSuggestionTriggerContext & AddonSuggestionMatch

export interface AddonSuggestionItem {
  /** 仍可高亮与预览，但不允许确认。 */
  readonly disabled?: boolean
  readonly disabledReason?: string
  /** 在本次结果中唯一，刷新后同一候选保持相同身份。 */
  readonly id: string
  readonly label: string
  readonly subtitle?: string
  /** 纯文本图标（如 Emoji），不解析 HTML。 */
  readonly icon?: string
  readonly group?: string
  readonly badge?: string
  /** 标准预览区展示的纯文本，不修改文档。 */
  readonly preview?: string
  /** label 内按位置升序、不重叠的 UTF-16 命中范围。 */
  readonly highlights?: readonly { readonly from: number; readonly to: number }[]
  /** 平台发回的双链候选凭据。重排或改标签时保留原对象，不能凭路径重建。 */
  readonly wikilink?: AddonWikilinkFileInfo | AddonWikilinkHeadingInfo | AddonWikilinkBlockInfo
  readonly insertText: string
  /** 相对 insertText 起点的 UTF-16 偏移，省略时落在末尾。 */
  readonly cursorOffset?: number
}

export type AddonSuggestionRegisterResult =
  | { ok: true; dispose(): void }
  | { ok: false; reason: 'invalid-registration' | 'duplicate-id' | 'released' }

export type AddonSuggestionCause = 'input' | 'delete' | 'commit' | 'enter' | 'invoke' | 'direct'

export interface AddonSuggestionTriggerContext {
  readonly instanceId: string
  readonly docUri: string
  /** 目标宿主版本与包含尚未确认输入的本地修订。 */
  readonly version: number
  readonly revision: number
  readonly cause: AddonSuggestionCause
  readonly anchor: number
  readonly head: number
  readonly selectionText: string
  readonly docLength: number
  readonly line: { readonly from: number; readonly to: number; readonly text: string }
  readonly containers: readonly AddonSuggestionContainer[]
  readonly field: AddonSuggestionField | null
}

/** 容器从外向内排列，范围含标记；不公开解析树节点。 */
export interface AddonSuggestionContainer {
  readonly kind: 'list' | 'quote' | 'callout-title' | 'callout-body' | 'table' | 'heading' |
    'frontmatter' | 'code' | 'inline-code' | 'formula' | 'wikilink'
  readonly from: number
  readonly to: number
}

/** 可编辑内容范围，不含成对标记、折叠声明、锚点或别名分隔符。 */
export interface AddonSuggestionField {
  readonly kind: 'callout-type' | 'wikilink-file' | 'wikilink-heading' | 'wikilink-block' | 'wikilink-alias' | 'formula'
  readonly from: number
  readonly to: number
}

export interface AddonSuggestionMatch {
  /** 确认替换 [from,to)，须覆盖光标或选区。 */
  readonly from: number
  readonly to: number
  readonly query: string
}
```

**验证**：`test/examples/input-behavior/src/emoji.ts`、`test/browser/addonSuggestions.mjs`、`test/integration/suite/addonT15Cases.ts`、`test/unit/addonSuggestions.test.ts`、`test/unit/suggestionPreferences.test.ts`、`test/browser/settingsPage.mjs`

### `suggestions-actions` 联想查询、阶段和动作

**分层**：稳定 API 面（发行状态见台账与条目说明） · **执行端**：编辑器页 · **引入**：#870（开发中）

**目标**：输入联想可同步返回候选、异步查询或分帧刷新。按阶段解释按键和候选确认，执行转阶段、连续插入、已有命令、重查或关闭。

语义要点：
- **适用模式**：编辑器页可编辑 Live。onKey 默认保留方向键、确认键和字符键的既有行为。event.key 为原键值；event.keyboard 提供只读快照，chord 是规范单段键名或 null。keyPolicy.modified 订阅组合键，search 和 control 分别扩展搜索框和其他控件的监听，组合键跨区域须同时授权。返回 undefined 时保留默认处理。输入法、历史键、Esc、平台轮换与切签、用户编辑绑定优先。
- **坐标与数据形状**：insert 使用触发上下文的完整字段，cursorOffset 相对插入文本（UTF-16）。keepOpen 时从插入后光标开始空查询；stage 只改阶段与查询，不写正文。
- **生命周期**：初始阶段 main。查询第二参数携带 stage、signal 和 publish。每次重查或转阶段终止旧查询和确认；sessionSignal 跨查询和阶段复用，关闭面板时终止；同查询刷新按 ID 保留手动高亮。确认绑定来源实例、文档本地修订、选区和当前查询，迟到结果失效。命令限同组件同代次的 Live 命令局部 ID，目标为联想来源视图。
- **错误与拒绝**：仅 ready 和 partial 的真实候选可确认，loading、failed 和空结果不产生可选项。查询可返回 failed 表示本次读取失败；可归因异常上报组件故障，失效代次的异常不影响新会话。
- **历史与撤回**：明确插入各自单独撤销。高亮、刷新、阶段转换和关闭不产生编辑。单参数、直接返回候选数组的联想无需修改。

签名事实源：`src/shared/addonSuggestions.ts`

```ts
/** 数组是完整结果；部分就绪时只有 items 内的真实候选可确认。 */
export type AddonSuggestionResult =
  | readonly AddonSuggestionItem[]
  | { readonly status: 'partial' | 'ready'; readonly items: readonly AddonSuggestionItem[] }
  | { readonly status: 'failed' | 'loading' }

/** 只在本次查询有效。改词、重查、转阶段或释放后 signal 终止，迟到帧被丢弃。 */
export interface AddonSuggestionQuery {
  /** 同一面板跨查询、切签和阶段复用，直到关闭或释放。 */
  readonly sessionSignal?: AbortSignal
  /** 仅用户选用的双链实现、实际光标在有效双链字段内时提供。 */
  readonly wikilink?: AddonWikilinkQuery | AddonWikilinkHeadingQuery | AddonWikilinkBlockQuery
  readonly stage: string
  /** 当前筛选标签 ID，默认第一项。未提供标签时为 undefined。 */
  readonly filter?: string
  readonly signal: AbortSignal
  publish(result: AddonSuggestionResult): void
}

/** insert 写入当前字段；keepOpen 时下次从新光标继续。command 仅限自身的 Live 命令局部 ID。 */
export type AddonSuggestionAction =
  | { kind: 'insert'; text: string; cursorOffset?: number; keepOpen?: boolean }
  /** 仅在 onAccept 中委托平台确认此次实际选中的双链候选。 */
  | { kind: 'wikilink' }
  | { kind: 'stage'; stage: string; query?: string }
  | { kind: 'command'; id: string }
  | { kind: 'refresh' }
  | { kind: 'close' }

export interface AddonSuggestionEvent {
  readonly keyboard?: AddonSuggestionKeyboard
  readonly context: AddonSuggestionContext
  readonly stage: string
  readonly filter?: string
  readonly key: string
  readonly item: AddonSuggestionItem | null
  readonly signal: AbortSignal
}

/** 只读值快照，不向提供者暴露 DOM 事件或焦点元素。 */
export interface AddonSuggestionKeyboard {
  /** 当前按键的规范单段键名；无法绑定的字符为 null。 */
  readonly chord: string | null
  readonly key: string
  readonly code: string
  readonly ctrlKey: boolean
  readonly altKey: boolean
  readonly shiftKey: boolean
  readonly metaKey: boolean
  readonly repeat: boolean
  readonly source: 'editor' | 'search' | 'control'
}

/** 仅 onAccept 返回自有命令时传递给该命令，取自确认时的平台快照。 */
export interface AddonSuggestionCommandContext {
  readonly context: AddonSuggestionContext
  readonly item: AddonSuggestionItem
  readonly stage: string
  readonly filter?: string
  readonly key: 'Enter' | 'Tab' | 'click'
}
```

**验证**：`test/fixtures/addon-v02/addon/suggestionSymbols.ts`、`test/browser/suggestionStages.mjs`、`test/unit/addonCommandsRuntime.test.ts`、`test/unit/suggestionKeyboard.test.ts`

### `suggestions-controls` 联想搜索、筛选、操作、预览与提示

**分层**：稳定 API 面（发行状态见台账与条目说明） · **执行端**：编辑器页 · **引入**：#873（开发中）

**目标**：在标准候选列表中按需组合独立搜索框、单选筛选标签、按钮、纯文本预览和底部提示，不要求实验能力。

语义要点：
- **适用模式**：编辑器页 Live。默认保留正文焦点；search.autoFocus 为真时，自动触发也会聚焦面板搜索框。Tab 在控件间移动，输入法组合中不查询或提交。gridNavigation 默认 auto；afterVertical 下先用上下键进入网格，再用四方向键、Home/End 导航，编辑或点击搜索框后恢复光标移动。
- **坐标与数据形状**：搜索只改变本次 query，原字段的全文 LF、UTF-16 范围和选区不变。筛选默认选中第一项，查询及动作通过 filter 读取当前标签 ID。
- **生命周期**：刷新保留输入框与面板焦点。Esc 先收起展开的候选预览，再退出联想；若来源仍有效，取消返回原编辑位置。切到外部控件不抢回焦点。
- **错误与拒绝**：无高亮或高亮项禁用时 accept 按钮禁用；查询失败不把搜索词写入正文。重复筛选 ID 或不合法的控件声明拒绝注册。
- **历史与撤回**：搜索、筛选、预览不创建编辑。按钮复用会话动作与候选确认，实际插入仍归目标视图的原子编辑通道。

签名事实源：`src/shared/addonSuggestions.ts`

```ts
/** 仅声明需要的控件。文字由组件按页面语言提供，均作为纯文本显示。 */
export interface AddonSuggestionControls {
  /** 搜索只改变本次查询，默认焦点仍在正文；autoFocus 为真时打开即聚焦。 */
  readonly search?: {
    readonly label: string
    readonly autoFocus?: boolean
    /** afterVertical：上下键进入网格导航，编辑搜索词时复位。 */
    readonly gridNavigation?: 'auto' | 'afterVertical'
  }
  readonly filters?: readonly { readonly id: string; readonly label: string }[]
  /** accept 复用本次真实高亮的确认路径；无高亮时按钮禁用。 */
  readonly buttons?: readonly {
    readonly label: string
    readonly action: AddonSuggestionAction | { kind: 'accept' }
  }[]
  /** 可收起的预览区，展示当前高亮项的 preview。 */
  readonly preview?: { readonly label: string }
  readonly hints?: readonly string[]
}
```

**验证**：`test/examples/input-behavior/src/symbolPicker.ts`、`test/browser/addonSuggestionControls.mjs`、`test/integration/suite/addonT15Cases.ts`

### `wikilink-files` 双链文件查询与受控确认

**分层**：稳定 API 面（发行状态见台账与条目说明） · **执行端**：编辑器页 · **引入**：#874（开发中）

**目标**：选用的双链联想可在实际文件字段中复用内置查询，重排或重新展示候选后委托平台确认。

语义要点：
- **适用模式**：编辑器页可编辑 Live。仅选用的 wikilink 用途、单个折叠光标位于有效普通或嵌入双链文件字段时，查询收到 request.wikilink。显示文字、代码与残缺围栏不适用。仅注册不接管。
- **坐标与数据形状**：stage 为 file。from/to 为文件字段的全文 LF、UTF-16 左闭右开边界；query 只含光标左侧文件文字。path 为所属根内相对路径；score、mtimeMs 为排序依据。组件不能指定来源或扩大搜索范围。
- **生命周期**：调用 files 可传同步变换，返回初始加载状态；后续每帧经 publish 交付。保留原 id 和 wikilink 对象。索引失效、换代、转阶段、来源变化或退出后，旧候选不可确认。
- **错误与拒绝**：不可用时发布 failed。未选中、伪造、跨实例或过期候选均不能委托写入。组件变换异常按联想故障处理。
- **历史与撤回**：查询和重排不写正文。onAccept 返回 { kind: "wikilink" } 或使用双链候选的默认确认，按用户内部链接类型和宿主返回的目标写入，保留锚点和手写别名，缺省时补默认别名，表格内转义竖线。来源实例撤销一笔。

签名事实源：`src/shared/addonSuggestions.ts`

```ts
/** 只对实际来源的当前文件字段有效。查询不写文档，提交时重新校验候选。 */
export interface AddonWikilinkQuery {
  readonly stage: 'file'
  readonly embed: boolean
  readonly from: number
  readonly to: number
  readonly query: string
  /** 返回初始加载状态，随后经本次 publish 发布结果。每次刷新都对整份结果重新应用变换。 */
  files(transform?: (items: readonly AddonWikilinkFile[]) => readonly AddonSuggestionItem[]): AddonSuggestionResult
}

export interface AddonWikilinkFile extends AddonSuggestionItem {
  readonly wikilink: AddonWikilinkFileInfo
}

export interface AddonWikilinkFileInfo {
  readonly stage: 'file'
  /** 来源工作区根内相对路径，目录分隔符为 /。 */
  readonly path: string
  readonly score: number
  readonly mtimeMs: number
}
```

**验证**：`test/fixtures/addon-v02/addon/emojiEditor.ts`、`test/browser/addonSuggestions.mjs`、`test/browser/wikilinkSuggest.mjs`、`test/unit/wikilinkSuggestSession.test.ts`、`test/unit/wikilinkQuery.test.ts`

### `wikilink-headings` 双链标题查询与字段转阶段

**分层**：稳定 API 面（发行状态见台账与条目说明） · **执行端**：编辑器页 · **引入**：#878（开发中）

**目标**：沿用宿主标题查询与确认，组件可按行号和级别区分、重排同名标题，无需自行读取文件或拼接锚点。

语义要点：
- **适用模式**：选用的双链实现在有效标题字段取得 request.wikilink。stage 为 heading，target 为实际文件字段原文；空 target 表示来源笔记。宿主优先读取已打开文档的未保存正文。
- **坐标与数据形状**：from/to 为标题字段的全文 LF、UTF-16 左闭右开边界；query 仅取光标左侧文字。line 从 1 起，level 为标题级别；duplicate 标识规范化重名风险，不合并候选。
- **生命周期**：headings 通过本次 publish 交付结果，重排须保留 id 和原 wikilink 对象。未自定义处理时，#、^、| 沿用字段末确认与中部手动输入语义。重用已有标记，转阶段按实际字段重建查询，旧阶段或失效帧不得写回。
- **错误与拒绝**：无效目标和读取失败发布 failed。确认重名标题仍写入并提示定位风险；过期或伪造凭据不写入。
- **历史与撤回**：查询不写正文。确认只替换锚点字段，保留手写别名；省略文件名时不补默认别名。每次明确写入归实际来源文档。

签名事实源：`src/shared/addonSuggestions.ts`

```ts
export interface AddonWikilinkHeadingInfo {
  readonly stage: 'heading'
  readonly level: number
  /** 目标文档中的 1 基行号。 */
  readonly line: number
  readonly duplicate: boolean
}

export interface AddonWikilinkHeading extends AddonSuggestionItem {
  readonly wikilink: AddonWikilinkHeadingInfo
}

/** 仅由当前链接的标题字段提供；目标与版本由平台解析。 */
export interface AddonWikilinkHeadingQuery {
  readonly stage: 'heading'
  readonly embed: boolean
  readonly from: number
  readonly to: number
  readonly query: string
  /** 文件字段原文；空串表示来源笔记自身。 */
  readonly target: string
  headings(transform?: (items: readonly AddonWikilinkHeading[]) => readonly AddonSuggestionItem[]): AddonSuggestionResult
}
```

**验证**：`test/fixtures/addon-v02/addon/emojiEditor.ts`、`test/browser/addonSuggestions.mjs`、`test/browser/wikilinkSuggest.mjs`、`test/unit/wikilinkSuggestSession.test.ts`、`test/unit/wikilinkField.test.ts`、`test/integration/suite/cases.ts`

### `wikilink-blocks` 双链块查询与受控补写

**分层**：稳定 API 面（发行状态见台账与条目说明） · **执行端**：编辑器页 · **引入**：#880（开发中）

**目标**：按当前双链字段检索可引用块，委托平台复用已有 ID 或在明确确认时补写新 ID。

语义要点：
- **适用模式**：选用的双链实现在可编辑 Live 的块字段调用 request.wikilink.blocks。stage 为 block，target 为空表示实际来源文档自身。不开放任意跨文档读写。
- **坐标与数据形状**：from/to 是 #^ 后块字段的全文 LF、UTF-16 左闭右开范围，query 取光标左侧。line 为目标内 1 基首行，lineCount 为块行数，blockId 为空表示尚未编号。
- **生命周期**：查询只读，重排保留原 id 和 wikilink 对象。平台在来源实例、请求、阶段和查询帧内校验候选；全库通知后只在新帧复核同一选择、目标、版本与块时继续；无 ID 时宿主按页面或引用端口复核原目标文档、版本、可写性与候选首行。取消或释放使旧回包失效。
- **错误与拒绝**：错误或过期凭据不写入。目标变化时重查，补写失败保留输入，不插入未获确认的 ID。放弃未落地的跨文档补写时，按版本、标记和引用守卫尽力撤回。
- **历史与撤回**：已有 ID 不改目标；同文档新增标记与链接一次撤销。跨文档仅为本次新增 ID 登记因果，撤销时有条件撤回，重做时重核，不能承诺跨文档原子性；不自动保存。

签名事实源：`src/shared/addonSuggestions.ts`

```ts
export interface AddonWikilinkBlockInfo {
  readonly stage: 'block'
  /** 已有块 ID；空串表示仅在明确确认后才会申请补写。 */
  readonly blockId: string
  /** 目标文档内 1 基首行及连续行数。 */
  readonly line: number
  readonly lineCount: number
}

export interface AddonWikilinkBlock extends AddonSuggestionItem {
  readonly wikilink: AddonWikilinkBlockInfo
}

export interface AddonWikilinkBlockQuery {
  readonly stage: 'block'
  readonly embed: boolean
  readonly from: number
  readonly to: number
  readonly query: string
  /** 实际文件字段，省略文件名时为空。 */
  readonly target: string
  /** 查询不补写块 ID。返回的候选由平台绑定来源、目标和版本。 */
  blocks(transform?: (items: readonly AddonWikilinkBlock[]) => readonly AddonSuggestionItem[]): AddonSuggestionResult
}
```

**验证**：`test/fixtures/addon-v02/addon/emojiEditor.ts`、`test/browser/addonSuggestions.mjs`、`test/unit/textEditorProviderRetention.test.ts`、`test/unit/wikilinkSuggestSession.test.ts`、`test/unit/wikilinkBlockIdCoordinator.test.ts`、`test/integration/suite/wikilinkBlock.ts`、`test/integration/suite/wikilinkEmbed.ts`

### `suggestion-layout-experimental` 实验入口：联想分栏与网格（experimental.suggestionLayout）

**分层**：实验入口（不随稳定 API 弃用期限承诺） · **执行端**：编辑器页 · **引入**：#877（开发中）
> **实验入口**：清单 `experimental` 声明名 `suggestionLayout`——版本与随包状态见[实验入口跟踪](#实验入口跟踪)。

**目标**：以嵌套行列重新排列已有平台控件，将候选显示为列表或网格，不需要操作 DOM。

语义要点：
- **适用模式**：编辑器页 Live；清单声明 suggestionLayout 的版本范围且兼容后可用。稳定列表与常用控件不要求声明。
- **坐标与数据形状**：行列按声明顺序分配空间，窄窗折叠分栏。columns 为最大列数，方向键按实际绘制行移动。搜索框有文字时左右键仍移动插入点。
- **生命周期**：先用 suggestions.register 登记联想，再用相同局部 ID 登记布局。可按阶段替换布局。单独释放布局会关闭正在使用它的面板，下次回到稳定列表；停用或释放联想时一并回收。
- **错误与拒绝**：无同代次联想、布局有环、缺少或重复槽位及非法列数返回 invalid-registration；重复挂接返回 duplicate-id，装载已结束返回 released。
- **历史与撤回**：仅改变展示。搜索、预览和布局切换不修改正文，确认仍经原联想动作通道。

签名事实源：`src/shared/addonSuggestionLayout.ts`

```ts
/** 每棵树须恰好使用一次全部已声明控件，且有一个 list 或 grid 作为候选区。 */
export type AddonSuggestionLayout =
  | {
      readonly kind: 'row' | 'column'
      readonly children: readonly AddonSuggestionLayout[]
      /** 单独滚动此区域。候选区始终可独立滚动。 */
      readonly scroll?: boolean
    }
  | {
      readonly kind: 'grid'
      /** 一行最多几项（1–12，默认 6）。空间不足时平台自动减少列数。 */
      readonly columns?: number
    }
  | { readonly kind: 'list' | 'search' | 'filters' | 'preview' | 'buttons' | 'hints' }

export interface AddonSuggestionLayoutFacet {
  /** 先通过 suggestions.register 注册。stages 可为指定阶段单独设置布局，其余阶段使用 layout。 */
  register(
    id: string,
    layout: AddonSuggestionLayout,
    stages?: Readonly<Record<string, AddonSuggestionLayout>>,
  ): AddonSuggestionRegisterResult
}
```

**验证**：`test/fixtures/addon-v02/addon/symbolGrid.ts`、`test/browser/addonSuggestionLayout.mjs`、`test/integration/suite/addonT02Cases.ts`

### `suggestion-render-experimental` 实验入口：联想槽位与面板自绘（experimental.suggestionRender）

**分层**：实验入口（不随稳定 API 弃用期限承诺） · **执行端**：编辑器页 · **引入**：#879（开发中）
> **实验入口**：清单 `experimental` 声明名 `suggestionRender`——版本与随包状态见[实验入口跟踪](#实验入口跟踪)。

**目标**：在隔离容器内重绘单个控件、候选列表或整个联想面板内部。

语义要点：
- **适用模式**：编辑器页 Live，须在清单声明兼容的 suggestionRender 版本。布局、预览与自绘分别授权。
- **坐标与数据形状**：只操作 root 内的 DOM 与样式；平台负责锚点、外框、Esc 与轮换。组合输入期间不接受自绘提交。
- **生命周期**：用已注册联想的局部 ID 绑定一个槽。每次打开挂载一次，查询、阶段和高亮变化时重绘。关闭时 signal 终止；单独释放自绘会关闭使用中的面板，下次回到稳定控件。
- **错误与拒绝**：非同代次联想、无此槽或非函数返回 invalid-registration；重复挂接返回 duplicate-id，已卸载返回 released。挂载或绘制异常关闭会话并报告组件故障。
- **历史与撤回**：绘制与搜索不修改正文。当前帧的真实点击或按键按候选 ID 交回原确认路径，不允许过期帧提交。

签名事实源：`src/shared/addonSuggestionLayout.ts`

```ts
/** panel 替换整个内部；其余槽位替换标准列表或已声明的单个控件。 */
export type AddonSuggestionSlot = 'panel' | 'list' | keyof AddonSuggestionControls

export interface AddonSuggestionFrame {
  readonly stage: string
  readonly query: string
  readonly filter?: string
  readonly status: 'loading' | 'partial' | 'ready' | 'failed'
  readonly items: readonly AddonSuggestionItem[]
  readonly activeId: string | null
  /** 只在当前帧的自绘控件交互中调用。更新独立查询，不改正文。 */
  search(query: string): void
  /** 当前帧的点击或按键按 ID 交回原联想的 onAccept；已处理返回 true 并消费事件。 */
  accept(id: string): boolean
}

/** 每次打开挂载一次，返回同步绘制函数。用 signal 清理事件、订阅等资源。 */
export type AddonSuggestionMount = (
  root: HTMLElement, signal: AbortSignal,
) => (frame: AddonSuggestionFrame) => void

export interface AddonSuggestionRenderFacet {
  /** 先注册联想；同一联想仅挂接一处。样式表和 DOM 限于分配的 root 内。 */
  register(id: string, slot: AddonSuggestionSlot, mount: AddonSuggestionMount): AddonSuggestionRegisterResult
}
```

**验证**：`test/fixtures/addon-v02/addon/colorPicker.ts`、`test/browser/addonSuggestionLayout.mjs`、`test/integration/suite/addonT02Cases.ts`

### `suggestion-cell-experimental` 实验入口：原生联想候选内容自绘（experimental.suggestionCell）

**分层**：实验入口（不随稳定 API 弃用期限承诺） · **执行端**：编辑器页 · **引入**：API 1.12.0（开发中）
> **实验入口**：清单 `experimental` 声明名 `suggestionCell`——版本与随包状态见[实验入口跟踪](#实验入口跟踪)。

**目标**：在原生列表和网格内逐项绘制富内容，保留平台的焦点、导航、高亮、滚动和确认。

语义要点：
- **适用模式**：仅编辑器页 Live，清单须独立声明兼容的 suggestionCell 版本。未授权时仍可使用原生候选。
- **坐标与数据形状**：render(root, item, signal) 仅操作该项隔离根。组件内容不参与焦点和点击，原生选项由平台保留可访问名称。
- **生命周期**：同代次自有联想先注册再挂接。行重建或会话关闭时逐项终止 signal；单独释放挂接关闭使用中的面板。
- **错误与拒绝**：无效目标、非函数、与 list 或 panel 槽自绘冲突返回 invalid-registration；重复挂接返回 duplicate-id，已卸载返回 released。可与 preview 槽共存。同步绘制异常关闭会话并上报。
- **历史与撤回**：绘制不写正文，确认仍经过原联想和目标实例。

签名事实源：`src/shared/addonSuggestionLayout.ts`

```ts
/** 只在原生候选内部绘制，不能接管焦点和交互。重建该行或关闭面板时 signal 终止。 */
export type AddonSuggestionCellRenderer = (
  root: HTMLElement, item: AddonSuggestionItem, signal: AbortSignal,
) => void

export interface AddonSuggestionCellFacet {
  /** 仅同代次自有联想；不能与 list、panel 槽自绘同时注册。 */
  register(id: string, render: AddonSuggestionCellRenderer): AddonSuggestionRegisterResult
}
```

**验证**：`test/addonApi/publicApiConsumer.ts`、`test/fixtures/addon-v02/addon/suggestionLayout.ts`、`test/browser/addonSuggestionLayout.mjs`、`test/unit/suggestionKeyboard.test.ts`、`test/integration/suite/addonT02Cases.ts`

### `views-editor` 统一视图与编辑面（views / editor）

**分层**：稳定 API 面（发行状态见台账与条目说明） · **执行端**：编辑器页 · **引入**：#355（T06）

**目标**：主正文、嵌入内部 Live 与悬停引用共用统一句柄：枚举/订阅实例、读取快照、提交文本修饰（默认原子或显式 joinPrevious）、选区与定位。操作始终归当前目标文档——在引用 B 中编辑不误改父文档 A。

语义要点：
- **适用模式**：live 可写、reading 只读；hover 恒只读（写入拒 read-only）；embed 句柄身份为宿主 occurrence 序号。
- **坐标与数据形状**：全文 UTF-16 code unit 偏移、页面全程 LF（宿主适配器负责行尾转换）；快照含页面未确认输入——revision 标记覆盖「宿主版本未变但页面有未确认输入」的窗口。
- **提交后选区**：applyEdits 提交后选区双形态（#498）：单对象 = 单选区（旧形态，既有组件零迁移）；数组 = 多光标回设——多 ranges 随文本事务同笔原子生效（不坍缩其余光标），主光标 = 数组首项（对齐 setSelection；乱序输入经 CM6 归一化排序，mainIndex 随首项重定位），空数组拒绝 invalid-request；缺省不携带则保持实例现有选区重定位。边界校验逐 range 覆盖（docLength + growth 上界，越界整体拒绝）。行为修饰计划（AddonBehaviorInputPlan.selection）同形态透传。
- **生命周期**：来源身份由 SDK 注入（opId 按装载代次生成），作者请求结构上不携带身份字段——不能冒充其他组件。
- **错误与拒绝**：八种可辨认拒绝：view-disposed / read-only / suspended / stale-snapshot / history-boundary / conflict / error / invalid-request。旧快照不自动重试（内核输入重定位逻辑不适用于 API 提交）。
- **历史与撤回**：atomic（缺省）= 独立撤回边界；joinPrevious = 随同目标上次原子操作撤回，无可确认前项时拒绝（history-boundary 四种形态：空日志/仅外来/组顶被打断/映射失配）。撤销与重做归宿主文本管线。

签名事实源：`src/shared/addonEditApi.ts`

```ts
/** SDK views 面（views.list / views.get / 变化订阅——设计 §5.1）。
 *  仅编辑器页提供（设置页无编辑视图，views 为 undefined）。
 *  #543 T03 起 views.openDocument 提供文档打开与定位请求（宿主解析与
 *  执行——来源身份由 SDK 层注入，组件请求不携带身份字段） */
export interface AddonViewsFacet {
  list(): readonly AddonViewInfo[]
  get(instanceId: string): AddonViewHandle | null
  onCreated(callback: (info: AddonViewInfo) => void): () => void
  onDisposed(callback: (info: AddonViewInfo) => void): () => void
  /** 文档打开与定位请求（异步——宿主执行；结果区分 opened 与 located，
   *  拒绝面见 AddonDocNavRejection；请求具有有界终态） */
  openDocument(request: AddonDocNavRequest): Promise<AddonDocNavResult>
}

/** SDK views 面返回的视图句柄（info 快照 + 编辑面） */
export interface AddonViewHandle {
  readonly info: AddonViewInfo
  readonly editor: AddonViewEditorFacet
}

/** views.list() 返回的有效实例句柄信息（设计 §5.1：实例/目标/模式/可编辑） */
export interface AddonViewInfo {
  /** 页面内稳定实例 ID：main 恒 'main'；embed/hover 为 occurrence 键 */
  instanceId: string
  /** 目标文档 URI（主正文 = 面板文档；embed/hover = 引用目标） */
  targetDocUri: string
  mode: AddonViewMode
  viewType: AddonViewType
  editable: boolean
}

/** 视图句柄的编辑面（view.editor.*）：目标从有效句柄取得；来源身份由
 *  SDK 层注入（组件请求不携带），伪来源请求结构上不可表达 */
export interface AddonViewEditorFacet {
  getSnapshot(): AddonSnapshotResult
  applyEdits(request: AddonApplyEditsRequest): Promise<AddonApplyEditsResult>
  /** 设置选区（零文本变更：不出站、不造文本撤销项）；拒绝返回 false */
  setSelection(ranges: AddonSelectionRange[]): boolean
  /** 滚动定位（零文本变更；不移动光标）；拒绝返回 false */
  reveal(offset: number): boolean
}

/** view.editor.getSnapshot() 结果（设计 §5.1：文本、多选区、权威版本、
 *  快照修订标记） */
export interface AddonEditorSnapshot {
  /** 页面文本（UTF-16/LF；含页面未确认输入——快照描述视图现状） */
  text: string
  /** 多选区（有序；只读视图为空数组） */
  selections: AddonSelectionRange[]
  /** 权威文档版本（页面已确认到的宿主版本） */
  version: number
  /** 快照修订标记：页面文档代次计数（本地输入与外部同步都推进）。
   *  提交请求携带快照 revision，执行时点失配即拒绝 stale-snapshot——
   *  覆盖「宿主版本未变但页面有未确认输入」的窗口（设计 §5.1：修订
   *  标记不能只看尚未包含页面未确认状态的宿主版本） */
  revision: number
}

/** 选区范围（LF 偏移；anchor/head 与 CM6 语义一致） */
export interface AddonSelectionRange {
  anchor: number
  head: number
}

/** applyEdits 请求（作者提供的业务修改；来源身份由 SDK 注入，不在此形） */
export interface AddonApplyEditsRequest {
  /** 快照修订标记（getSnapshot 返回值；失配 = 旧快照，明确拒绝） */
  revision: number
  /** 变更列表（LF 坐标，多范围 = 一笔修饰操作，Q29：不按底层变更拆分） */
  changes: SerChange[]
  /** 提交后选区（随同一事务原子应用；缺省保持实例现有选区重定位）。
   *  单对象 = 单选区（旧形态，既有组件零迁移）；数组 = 多选区回设（#498：
   *  多 ranges 随文本事务同笔生效，mainIndex 恒 0——对齐 setSelection；
   *  空数组拒绝） */
  selection?: AddonSelectionRange | AddonSelectionRange[]
  /** 撤回边界声明；缺省 atomic */
  history?: AddonEditHistory
}

export type AddonApplyEditsResult =
  | { ok: true; credential: AddonEditCredential }
  | { ok: false; reason: AddonEditRejection }

/** 可辨认拒绝类型（接口冻结面；新增值视为契约变更） */
export type AddonEditRejection =
  /** 句柄已释放 / 实例已销毁 */
  | 'view-disposed'
  /** 只读视图（hover 引用、reading 态主正文）不接受写入 */
  | 'read-only'
  /** 视图失活（冲突暂停写回） */
  | 'suspended'
  /** 快照修订失配（旧快照；内核输入重定位不适用于 API 提交，不自动重试） */
  | 'stale-snapshot'
  /** joinPrevious 无可确认的同目标前项（HistoryBoundaryUnavailable 语义：
   *  空日志、仅外来写入、组顶被外来写入打断、映射失配四种形态） */
  | 'history-boundary'
  /** 宿主冲突拒绝（不可安全重定位 / 暂停面板） */
  | 'conflict'
  /** 宿主写回失败 */
  | 'error'
  /** 请求形状非法（revision/changes/selection 越界或类型错误） */
  | 'invalid-request'

/** 提交凭据（宿主确认后签发；与该笔 edit.ack(ok) 同源版本） */
export interface AddonEditCredential {
  /** 本次修饰操作 ID（SDK 注入；凭据可对账来源记录） */
  opId: string
  /** 宿主确认版本 */
  version: number
}
```

**验证**：`test/unit/addonEditApi.test.ts`、`test/unit/addonViews.test.ts`、`test/unit/liveInstance.test.ts`、`test/integration/suite/addonT06Cases.ts`、`test/browser/addonT06EditHost.mjs`、`test/integration/suite/addonHistoryCases.ts`

### `suggestion-preview-experimental` 实验入口：输入联想正文临时预览（experimental.suggestionPreview）

**分层**：实验入口（不随稳定 API 弃用期限承诺） · **执行端**：编辑器页 · **引入**：#876（实验 1.0.0，待首发）
> **实验入口**：清单 `experimental` 声明名 `suggestionPreview`——版本与随包状态见[实验入口跟踪](#实验入口跟踪)。

**目标**：随当前高亮在正文显示候选插入文字或 Callout 类型的图标与配色，保留原输入。

语义要点：
- **适用模式**：仅编辑器页、可编辑 Live。须在组件清单声明 suggestionPreview 且兼容宿主实验版本，稳定联想无此要求。
- **坐标与数据形状**：在该实例当前字段末尾显示，坐标不变。text 使用 insertText 纯文本，callout 使用指定类型，返回 null 不显示。
- **生命周期**：register 在同组件同代次的联想注册后调用。高亮变化时同步取描述；重查、失效、退出、切换或故障自动清除。单独 dispose 只撤下预览。
- **错误与拒绝**：无对应联想或非法回调返回 invalid-registration，重复绑定返回 duplicate-id，代次结束返回 released。回调异常或非法描述按组件故障处理。
- **历史与撤回**：预览不改源文、选区、脏状态、保存、导出和历史。确认仍只通过原联想动作提交。

签名事实源：`src/shared/addonSuggestions.ts`

```ts
export interface AddonSuggestionPreviewFacet {
  /** 绑定自身已注册的联想局部 ID。单独释放仅撤下预览；联想释放时自动回收。 */
  register(id: string, render: AddonSuggestionPreviewRenderer): AddonSuggestionRegisterResult
}

/** 高亮变化时同步调用，返回 null 取消本项预览。 */
export type AddonSuggestionPreviewRenderer = (event: {
  readonly context: AddonSuggestionContext
  readonly item: AddonSuggestionItem
  readonly stage: string
}) => AddonSuggestionPreview | null

/** experimental.suggestionPreview 1.0.0：纯视图描述；text 取候选的 insertText。 */
export type AddonSuggestionPreview =
  | { readonly kind: 'text' }
  | { readonly kind: 'callout'; readonly type: string }
```

签名事实源：`src/host/addons/addonRegistry.ts`

```ts
/** #876 正文临时预览，独立于稳定联想注册。 */
export const ADDON_EXPERIMENTAL_SUGGESTION_PREVIEW_VERSION = '1.0.0'
```

**验证**：`test/addonApi/publicApiConsumer.ts`、`test/unit/addonSuggestions.test.ts`、`test/browser/addonSuggestions.mjs`、`test/integration/suite/addonT02Cases.ts`

### `page-cm6` 共享 CM6 运行时（sdk.cm6）

**分层**：稳定 API 面（发行状态见台账与条目说明） · **执行端**：编辑器页 · **引入**：API 1.11.0 转正（待发布，#857）

**目标**：使用本页 CM6 的 state 和 view 构造扩展，与生产编辑器共享构造器。不得自行打包 CM6 或直接值导入 @codemirror/*。

语义要点：
- **暴露面裁剪**：language 只提供 syntaxTree、ensureSyntaxTree、syntaxTreeAvailable，不开放注册。Live 的 Markdown 树由内核管理，行类型和行内标记请查询 sdk.syntax。
- **按键优先级**：普通键位在平台未处理时接手；Prec.high 可抢先并以 false 落穿。撤销、重做、Esc 和宿主快捷键由平台保留。组件自行注册的 CM6 键位不进入统一快捷键管理。

签名事实源：`src/shared/addonPage.ts`

```ts
/** 页面提供的共享 CM6 运行时（sdk.cm6）。值为本页 bundle
 *  内的模块命名空间对象——装载器由页面产物自身构造，因此与生产控制器
 *  共享同一份实例（构造器身份一致的机制来源）。language 是语法树读取
 *  函数子集（#406），非整模块命名空间。 */
export interface AddonCm6Runtime {
  readonly state: typeof import('@codemirror/state')
  readonly view: typeof import('@codemirror/view')
  readonly language: AddonCm6LanguageRuntime
}

/** #406 language 语法树读取子集（@codemirror/language 的最小暴露面）：
 *  只纳入「读树」函数——LRLanguage/foldGutter/indentUnit 等注册类成员不
 *  暴露（addon 不应借实验入口注册语言或改全局语言配置）；树与节点的
 *  类型消费经 type-only 导入（构建桥允许），无需值暴露。 */
export interface AddonCm6LanguageRuntime {
  readonly syntaxTree: (typeof import('@codemirror/language'))['syntaxTree']
  readonly ensureSyntaxTree: (typeof import('@codemirror/language'))['ensureSyntaxTree']
  readonly syntaxTreeAvailable: (typeof import('@codemirror/language'))['syntaxTreeAvailable']
}
```

**验证**：`test/unit/addonPageLoader.test.ts`、`test/browser/addonPageSdk.mjs`、`test/addonApi/publicApiConsumer.ts`、`test/unit/addonApiRefGen.test.ts`

### `page-heading-fold` 标题折叠查询与命令（sdk.headingFold）

**分层**：稳定 API 面（发行状态见台账与条目说明） · **执行端**：编辑器页 · **引入**：API 1.11.0 转正（待发布，#857）

**目标**：用 folds 查询已折叠区间，foldable 查询可折叠区间，apply、foldAt 和 unfoldAt 操作标题折叠。

语义要点：
- **适用模式**：按 sdk.views 实例 ID 访问可编辑 Live 视图。折叠按实例独立，不写回、不进撤销栈、不跨会话持久化。
- **坐标与数据形状**：LF 全文 UTF-16 偏移；key 为标题行首。全文替换清空折叠，增量编辑映射已有键。
- **错误与拒绝**：失效、只读、无效请求分别拒绝为 view-disposed、read-only、invalid-request。

签名事实源：`src/shared/addonFoldApi.ts`

```ts
/** 折叠区间（LF 偏移；与本体派生视图同构）。key 同时是 foldAt/unfoldAt
 *  的区间定位键——只能来自查询结果（作者自算坐标属脱靶风险自负） */
export interface AddonHeadingFoldSpan {
  /** 折叠键：标题起始行行首 offset（ATX = `#` 行行首；Setext = 内容首行行首） */
  key: number
  /** 标题级别（ATX 1–6 / Setext 1–2） */
  level: number
  /** 隐藏区间起点：标题块行尾（标题行保持可见） */
  hideFrom: number
  /** 隐藏区间终点：下一级别 ≤ 自身的标题行行首，或文档末尾 */
  hideTo: number
}

/** 命令操作（与本体五操作一一对应，编程触发与用户触发同链路）：
 *  fold/unfold/toggle 为选区驱动（按实例当前选区解析目标——组件可先经
 *  views 面 setSelection 定位）；foldAll/unfoldAll 作用全文档 */
export type AddonHeadingFoldOperation = 'fold' | 'unfold' | 'toggle' | 'foldAll' | 'unfoldAll'

/** apply 可选参数（形状守卫见 isAddonHeadingFoldApplyOptions） */
export interface AddonHeadingFoldApplyOptions {
  /** 仅 foldAll 接受：折叠级别上限（level ≤ upToLevel 的可折叠标题才折叠；
   *  合法值 1–6 整数）。其他操作携带即 invalid-request */
  upToLevel?: number
}

/** 拒绝类型（接口冻结面；新增值视为契约变更）：view-disposed = 句柄已
 *  释放/实例已销毁/组件代次已终结；read-only = Live-only 边界（reading
 *  态或 hover 只读视图）；invalid-request = 请求形状非法 */
export type AddonHeadingFoldRejection = 'view-disposed' | 'read-only' | 'invalid-request'

/** 查询结果（spans 按文档序） */
export type AddonHeadingFoldQueryResult =
  | { ok: true; spans: readonly AddonHeadingFoldSpan[] }
  | { ok: false; reason: 'view-disposed' | 'read-only' }

/** 命令结果：applied = 实际发生折叠/展开变更的区间数（有效派生口径的
 *  前后变化数；0 = 无目标或重复提交的静默 no-op） */
export type AddonHeadingFoldCommandResult =
  | { ok: true; applied: number }
  | { ok: false; reason: AddonHeadingFoldRejection }

/** 折叠面（sdk.headingFold 的内容；仅编辑器页提供）。方法按
 *  views 面的实例 ID 寻址——主正文 'main'、嵌入内部 Live 为 occurrence
 *  键（views.list 枚举），折叠态随实例独立 */
export interface AddonHeadingFoldFacet {
  /** 有效折叠区间（派生视图：脱靶键过滤，原始键集不对外） */
  folds(instanceId: string): AddonHeadingFoldQueryResult
  /** 全部可折叠标题区间（空节/纯空白节排除） */
  foldable(instanceId: string): AddonHeadingFoldQueryResult
  /** 五操作执行（选区驱动三操作 + 全文档两操作；upToLevel 仅 foldAll） */
  apply(
    instanceId: string,
    operation: AddonHeadingFoldOperation,
    options?: AddonHeadingFoldApplyOptions,
  ): AddonHeadingFoldCommandResult
  /** 按区间键折叠（键集并入；键须来自查询结果，脱靶键静默忽略） */
  foldAt(instanceId: string, keys: readonly number[]): AddonHeadingFoldCommandResult
  /** 按区间键展开（键集差集；脱靶键静默忽略） */
  unfoldAt(instanceId: string, keys: readonly number[]): AddonHeadingFoldCommandResult
}
```

**验证**：`test/unit/addonFoldApi.test.ts`、`test/unit/addonHeadingFoldApi.test.ts`、`test/browser/addonHeadingFold.mjs`、`test/addonApi/publicApiConsumer.ts`、`test/unit/addonApiRefGen.test.ts`

### `page-view-identity` 视图身份反查（sdk.viewIdentity）

**分层**：稳定 API 面（发行状态见台账与条目说明） · **执行端**：编辑器页 · **引入**：API 1.11.0 转正（待发布，#857）

**目标**：在扩展或键位回调中用 instanceIdOf 将 CM6 EditorView 换成 sdk.views 使用的实例 ID。

语义要点：
- **生命周期**：主正文为 main，嵌入实例为 embed:<hostId>。未装配身份的视图返回 null；反查结果不保证视图仍存活。

签名事实源：`src/shared/addonEditApi.ts`

```ts
/** #426 视图身份反查面（sdk.viewIdentity 的内容）：CM6
 *  EditorView → 平台实例 ID。keymap/扩展回调拿到的是 view，按 ID 寻址
 *  的 API（headingFold 等）经此换算——不再依赖「扩展槽仅挂主正文」的
 *  装配范围推定。方法为闭包实现（无 this 依赖，解构裸传安全） */
export interface AddonViewIdentityFacet {
  /** 反查实例 ID：装配在平台 Live 实例（main/embed）上的 view 返回其
   *  views 面句柄 ID；未装配身份的 view（非平台实例或尚未注册）null */
  instanceIdOf(view: import('@codemirror/view').EditorView): string | null
}
```

**验证**：`test/unit/addonPageLoader.test.ts`、`test/unit/liveInstance.test.ts`、`test/unit/addonRegistry.test.ts`、`test/addonApi/publicApiConsumer.ts`、`test/unit/addonApiRefGen.test.ts`

### `page-syntax` 行类型与行内标记查询（sdk.syntax）

**分层**：稳定 API 面（发行状态见台账与条目说明） · **执行端**：编辑器页 · **引入**：API 1.11.0 转正（待发布，#857）

**目标**：用 lineTypeAt 查询行类型，inlineAt 查询行内标记。依赖公开 kind 枚举做判断；nodeNames 只用于诊断，不承诺节点名稳定。

语义要点：
- **适用模式**：按 sdk.views 实例 ID 查询可编辑 Live 视图，不写入正文，不暴露树或节点句柄。
- **坐标与数据形状**：pos 为 LF 全文 UTF-16 非负整数偏移。
- **错误与拒绝**：失效、只读、无效请求分别拒绝为 view-disposed、read-only、invalid-request。

签名事实源：`src/shared/addonSyntaxApi.ts`

```ts
/** 行类型枚举（块级维度；callout 一期不入枚举——live 侧无识别管线，
 * 引用块形态统一 quote，落档见 developer-guide「与 Obsidian 上游语义
 * 对照」节） */
export type AddonSyntaxLineKind =
  | 'frontmatter'
  | 'code'
  | 'formula'
  | 'table'
  | 'heading'
  | 'quote'
  | 'list'
  | 'text'

/** 行内标记枚举（位置级行内维度；none = 普通文本位置） */
export type AddonSyntaxInlineKind = 'code' | 'formula' | 'none'

/** 拒绝类型（照 addonFoldApi 三值先例；接口冻结面）：view-disposed =
 * 句柄已释放/实例已销毁/组件代次已终结；read-only = Live-only 边界
 * （reading 态或 hover 只读视图）；invalid-request = 请求形状非法 */
export type AddonSyntaxRejection = 'view-disposed' | 'read-only' | 'invalid-request'

/** 查询成功分支：kind + nodeNames 诊断载荷（光标处祖先链节点名快照，
 * 根→叶）。**非稳定**：节点名随解析器升级变化，不构成兼容承诺 */
export interface AddonSyntaxLineJudge {
  kind: AddonSyntaxLineKind
  nodeNames: readonly string[]
}

export interface AddonSyntaxInlineJudge {
  kind: AddonSyntaxInlineKind
  nodeNames: readonly string[]
}

export type AddonSyntaxLineTypeResult =
  | ({ ok: true } & AddonSyntaxLineJudge)
  | { ok: false; reason: 'view-disposed' | 'read-only' | 'invalid-request' }

export type AddonSyntaxInlineResult =
  | ({ ok: true } & AddonSyntaxInlineJudge)
  | { ok: false; reason: 'view-disposed' | 'read-only' | 'invalid-request' }

/** 查询面（sdk.syntax 的内容；仅编辑器页提供）。方法按 views
 * 面的实例 ID 寻址（对齐 headingFold/viewIdentity 先例），pos 为全文
 * UTF-16 code unit 偏移（页面全程 LF） */
export interface AddonSyntaxFacet {
  /** 光标处行类型（块级维度；见 AddonSyntaxLineKind） */
  lineTypeAt(instanceId: string, pos: number): AddonSyntaxLineTypeResult
  /** 位置级行内标记：code（行内代码）/ formula（行内或块内公式）/
   * none（普通文本） */
  inlineAt(instanceId: string, pos: number): AddonSyntaxInlineResult
}
```

**验证**：`test/unit/addonSyntaxApi.test.ts`、`test/unit/addonSyntaxSdk.test.ts`、`test/unit/addonRegistry.test.ts`、`test/addonApi/publicApiConsumer.ts`、`test/unit/addonApiRefGen.test.ts`

### `page-host-settings` 宿主设置白名单读取（sdk.hostSettings）

**分层**：稳定 API 面（发行状态见台账与条目说明） · **执行端**：编辑器页 · **引入**：API 1.11.0 转正（待发布，#857）

**目标**：get 按 ADDON_HOST_SETTING_KEYS 白名单读取宿主设置（如 editor.readingBreaks），不提供任意配置访问。

语义要点：
- **生命周期**：每次同步读取最新已送达的设置快照，与 Live 或阅读模式无关。
- **错误与拒绝**：白名单外键拒绝为 invalid-key，已卸载组件的迟到读取拒绝为 view-disposed。

签名事实源：`src/shared/addonHostSettingsApi.ts`

```ts
/** 白名单（票面「读取范围收敛」的落地）：显式清单枚举宿主设置键，键名
 *  引用宿主侧成对导出的常量（不复制字面量）。首版仅 #423 的
 *  editor.readingBreaks（easy-typing #30 门控消费方）。 */
export const ADDON_HOST_SETTING_KEYS = [READING_BREAKS_KEY] as const

/** 白名单键类型（新增白名单项时经 as const 数组自动扩展） */
export type AddonHostSettingKey = (typeof ADDON_HOST_SETTING_KEYS)[number]

/** 白名单值类型：首版全部白名单键均为 boolean；将来纳入非布尔项时按
 *  键扩展联合类型（minor 演进） */
export type AddonHostSettingValue = boolean

/** 拒绝类型：invalid-key = 白名单外键（读取范围收敛）；view-disposed =
 *  组件代次已终结（迟到的僵尸调用，装载器守卫给出） */
export type AddonHostSettingsRejection = 'invalid-key' | 'view-disposed'

/** 读取结果（可辨认拒绝，不抛出） */
export type AddonHostSettingGetResult =
  | { ok: true; value: AddonHostSettingValue }
  | { ok: false; reason: AddonHostSettingsRejection }

/** 读取面（sdk.hostSettings 的内容；仅编辑器页提供）。get 同步
 *  返回——keymap/输入行为等热路径可直接消费 */
export interface AddonHostSettingsFacet {
  /** 读白名单宿主设置的当前生效值（类型收窄为白名单键；JS 组件传入
   *  任意值时运行时校验拒绝 invalid-key） */
  get(key: AddonHostSettingKey): AddonHostSettingGetResult
}

/** 读取组合（装载器 facet 的实现体）：白名单校验 + 值解析 */
export function addonHostSettingGet(
  snapshot: SettingsPayload | undefined,
  key: string,
): AddonHostSettingGetResult {
  if (!isAddonHostSettingKey(key)) {
    return { ok: false, reason: 'invalid-key' }
  }
  return { ok: true, value: resolveAddonHostSettingValue(snapshot, key) }
}
```

**验证**：`test/unit/addonHostSettingsApi.test.ts`、`test/unit/addonHostSettingsSdk.test.ts`、`test/unit/addonRegistry.test.ts`、`test/browser/addonHostSettings.mjs`、`test/addonApi/publicApiConsumer.ts`、`test/unit/addonApiRefGen.test.ts`

### `cm6-experimental` 实验入口：共享 CM6 运行时（experimental.cm6）

**分层**：实验入口（不随稳定 API 弃用期限承诺） · **执行端**：编辑器页 · **引入**：#349（V02）、#351（T02 登记候选版本）、#406（language 语法树子集）
> **实验入口**：清单 `experimental` 声明名 `cm6`——版本与随包状态见[实验入口跟踪](#实验入口跟踪)。

**目标**：页面 bundle 自构造的 CM6 模块命名空间（state 与 view）与语法树读取子集（language，#406 起），与生产控制器共享同一实例（构造器身份一致）。供高级扩展登记真正的 CM6 Extension 与做基于语法树的行类型判定。

语义要点：
- **生命周期**：仅编辑器页提供（设置页 undefined）；使用前须在清单 experimental 声明 cm6 兼容范围，且范围含宿主提供的入口版本才判兼容。
- **错误与拒绝**：宿主未提供该入口或版本不符时整个组件判不兼容（experimental-unsupported / experimental-incompatible）——不是运行期降级。
- **暴露面裁剪**：language 只暴露 syntaxTree / ensureSyntaxTree / syntaxTreeAvailable 三个读树函数（最小暴露集合的单一裁剪点在装载器的 addonCm6LanguageSubset）——LRLanguage / foldGutter / indentUnit 等注册类成员不纳入，addon 不应借实验入口注册语言或改全局语言配置；树与节点类型经 type-only 导入消费（构建桥允许）。已知边界：live 编辑器的 markdown 语法树是内核私有增量解析（不经 @codemirror/language 的 language facet 装配），syntaxTree 在 live 状态上恒为未解析空树——行类型判定类需求不能依赖本入口，平台级树查询能力另行评估。
- **按键优先级**：#402 按键拦截优先级契约（实验层）：扩展槽为平台扩展数组末位——普通 keymap 在平台情境链（Tab 三段/列表续行等）不处理时落空接手；Prec.high 为抢先层（可替代平台键位，返回 false 落穿）；撤销/重做（Mod-z / Shift-Mod-z / Mod-y）是 Prec.highest 的平台保留键闸、在扩展序上先于附加组件槽——addon 用 Prec.highest 也不可越过；Esc 与宿主级快捷键不开放抢先；多组件同层按装载顺序仲裁；实验层 keymap 不进统一快捷键管理，用户关闭 = 停用组件。

签名事实源：`src/shared/addonPage.ts`

```ts
/** 页面提供的共享 CM6 运行时（sdk.cm6）。值为本页 bundle
 *  内的模块命名空间对象——装载器由页面产物自身构造，因此与生产控制器
 *  共享同一份实例（构造器身份一致的机制来源）。language 是语法树读取
 *  函数子集（#406），非整模块命名空间。 */
export interface AddonCm6Runtime {
  readonly state: typeof import('@codemirror/state')
  readonly view: typeof import('@codemirror/view')
  readonly language: AddonCm6LanguageRuntime
}

/** #406 language 语法树读取子集（@codemirror/language 的最小暴露面）：
 *  只纳入「读树」函数——LRLanguage/foldGutter/indentUnit 等注册类成员不
 *  暴露（addon 不应借实验入口注册语言或改全局语言配置）；树与节点的
 *  类型消费经 type-only 导入（构建桥允许），无需值暴露。 */
export interface AddonCm6LanguageRuntime {
  readonly syntaxTree: (typeof import('@codemirror/language'))['syntaxTree']
  readonly ensureSyntaxTree: (typeof import('@codemirror/language'))['ensureSyntaxTree']
  readonly syntaxTreeAvailable: (typeof import('@codemirror/language'))['syntaxTreeAvailable']
}
```

**验证**：`test/unit/addonPageLoader.test.ts`、`test/browser/addonPageSdk.mjs`

### `heading-fold-experimental` 实验入口：标题折叠查询与命令（experimental.headingFold）

**分层**：实验入口（不随稳定 API 弃用期限承诺） · **执行端**：编辑器页 · **引入**：#410
> **实验入口**：清单 `experimental` 声明名 `headingFold`——版本与随包状态见[实验入口跟踪](#实验入口跟踪)。

**目标**：页面 SDK 的标题折叠实验入口（sdk.experimental.headingFold，#410）：按 views 面实例 ID 查询有效折叠区间（folds）与可折叠区间全集（foldable），并执行折叠命令（apply 五操作、foldAt/unfoldAt 按区间键批量组合、foldAll 可 upToLevel 参数化）。折叠本体随 #409 落地（Live 实例的 CM6 StateField）；查询消费本体派生视图（不复制派生逻辑），命令直传本体五操作执行体——编程触发与用户触发同链路（effect 直驱，无 DOM-only 路径）。

语义要点：
- **适用模式**：Live-only（#409 定案阅读模式不开放）：reading 态主正文与 hover 只读视图一律 read-only 拒绝；设置页不提供该入口。实例按 views 面句柄寻址（main / embed occurrence 键），折叠态随实例独立；keymap/扩展回调拿到 CM6 view 时经 experimental.viewIdentity.instanceIdOf 反查实例 ID（#426，不依赖扩展槽装配范围推定）。
- **坐标与数据形状**：全文 UTF-16 code unit 偏移、页面全程 LF。span = { key（标题起始行行首）、level（ATX 1–6 / Setext 1–2）、hideFrom（标题块行尾）、hideTo（下一级别 ≤ 自身的标题行首或文档末尾）}；序列化面不含标题文本摘要（大文档保持精简——作者可从快照 text 与 key 对应标题行自取）。
- **生命周期**：折叠是视图态（零写回、不 dirty、不进撤销栈、不跨会话持久化）；全文替换显式清空、编辑时键随增量映射（#409 本体语义）。原始键集不对外——folds 是「折叠键 ∩ 可折叠标题键」的有效派生视图，脱靶键经此过滤天然无行为（foldAt/unfoldAt 的脱靶键静默忽略；applied = 有效折叠区间前后变化数）。#426 起 folds 与 foldable 共享同一 doc 版本的派生缓存（调用成本为 O(标题数) 过滤而非全文档重扫；返回逐项拷贝，组件侧变异不污染缓存），按键热路径消费无需自建行门槛节流。组件代次终结后的迟到调用拒绝 view-disposed。
- **错误与拒绝**：三种可辨认拒绝：view-disposed / read-only / invalid-request（upToLevel 仅 foldAll 接受且须为 1–6 整数；区间键须为非负整数）。使用前须在清单 experimental 声明 headingFold 兼容范围；宿主未提供该入口或版本不符时整个组件判不兼容（experimental-unsupported / experimental-incompatible）——不是运行期降级。

签名事实源：`src/shared/addonFoldApi.ts`

```ts
/** 折叠区间（LF 偏移；与本体派生视图同构）。key 同时是 foldAt/unfoldAt
 *  的区间定位键——只能来自查询结果（作者自算坐标属脱靶风险自负） */
export interface AddonHeadingFoldSpan {
  /** 折叠键：标题起始行行首 offset（ATX = `#` 行行首；Setext = 内容首行行首） */
  key: number
  /** 标题级别（ATX 1–6 / Setext 1–2） */
  level: number
  /** 隐藏区间起点：标题块行尾（标题行保持可见） */
  hideFrom: number
  /** 隐藏区间终点：下一级别 ≤ 自身的标题行行首，或文档末尾 */
  hideTo: number
}

/** 命令操作（与本体五操作一一对应，编程触发与用户触发同链路）：
 *  fold/unfold/toggle 为选区驱动（按实例当前选区解析目标——组件可先经
 *  views 面 setSelection 定位）；foldAll/unfoldAll 作用全文档 */
export type AddonHeadingFoldOperation = 'fold' | 'unfold' | 'toggle' | 'foldAll' | 'unfoldAll'

/** apply 可选参数（形状守卫见 isAddonHeadingFoldApplyOptions） */
export interface AddonHeadingFoldApplyOptions {
  /** 仅 foldAll 接受：折叠级别上限（level ≤ upToLevel 的可折叠标题才折叠；
   *  合法值 1–6 整数）。其他操作携带即 invalid-request */
  upToLevel?: number
}

/** 拒绝类型（接口冻结面；新增值视为契约变更）：view-disposed = 句柄已
 *  释放/实例已销毁/组件代次已终结；read-only = Live-only 边界（reading
 *  态或 hover 只读视图）；invalid-request = 请求形状非法 */
export type AddonHeadingFoldRejection = 'view-disposed' | 'read-only' | 'invalid-request'

/** 查询结果（spans 按文档序） */
export type AddonHeadingFoldQueryResult =
  | { ok: true; spans: readonly AddonHeadingFoldSpan[] }
  | { ok: false; reason: 'view-disposed' | 'read-only' }

/** 命令结果：applied = 实际发生折叠/展开变更的区间数（有效派生口径的
 *  前后变化数；0 = 无目标或重复提交的静默 no-op） */
export type AddonHeadingFoldCommandResult =
  | { ok: true; applied: number }
  | { ok: false; reason: AddonHeadingFoldRejection }

/** 折叠面（sdk.headingFold 的内容；仅编辑器页提供）。方法按
 *  views 面的实例 ID 寻址——主正文 'main'、嵌入内部 Live 为 occurrence
 *  键（views.list 枚举），折叠态随实例独立 */
export interface AddonHeadingFoldFacet {
  /** 有效折叠区间（派生视图：脱靶键过滤，原始键集不对外） */
  folds(instanceId: string): AddonHeadingFoldQueryResult
  /** 全部可折叠标题区间（空节/纯空白节排除） */
  foldable(instanceId: string): AddonHeadingFoldQueryResult
  /** 五操作执行（选区驱动三操作 + 全文档两操作；upToLevel 仅 foldAll） */
  apply(
    instanceId: string,
    operation: AddonHeadingFoldOperation,
    options?: AddonHeadingFoldApplyOptions,
  ): AddonHeadingFoldCommandResult
  /** 按区间键折叠（键集并入；键须来自查询结果，脱靶键静默忽略） */
  foldAt(instanceId: string, keys: readonly number[]): AddonHeadingFoldCommandResult
  /** 按区间键展开（键集差集；脱靶键静默忽略） */
  unfoldAt(instanceId: string, keys: readonly number[]): AddonHeadingFoldCommandResult
}
```

**验证**：`test/unit/addonFoldApi.test.ts`、`test/unit/addonHeadingFoldApi.test.ts`、`test/browser/addonHeadingFold.mjs`

### `view-identity-experimental` 实验入口：视图身份反查（experimental.viewIdentity）

**分层**：实验入口（不随稳定 API 弃用期限承诺） · **执行端**：编辑器页 · **引入**：#426
> **实验入口**：清单 `experimental` 声明名 `viewIdentity`——版本与随包状态见[实验入口跟踪](#实验入口跟踪)。

**目标**：页面 SDK 的视图身份反查面（sdk.experimental.viewIdentity，#426）：CM6 EditorView → views 面实例 ID。keymap/扩展回调拿到的是 view，按实例 ID 寻址的 API（headingFold 查询与命令等）经此换算——不再依赖「扩展槽仅挂主正文 Live 实例」的装配范围推定（该装配范围契约见开发指南「视图身份与扩展槽」）。

语义要点：
- **生命周期**：身份承载于 Live 实例的 CM6 StateField，注册进视图注册表时写入（main 恒 main；embed 为 embed:<hostId>）；实例销毁随 state 消亡。未装配身份的 view（非平台实例或尚未注册）返回 null——组件据此自判。方法为闭包实现，无 this 依赖（解构裸传安全；SDK 各面通用的接收者绑定约束见开发指南）。
- **错误与拒绝**：使用前须在清单 experimental 声明 viewIdentity 兼容范围；宿主未提供该入口或版本不符时整个组件判不兼容（experimental-unsupported / experimental-incompatible）——不是运行期降级。

签名事实源：`src/shared/addonEditApi.ts`

```ts
/** #426 视图身份反查面（sdk.viewIdentity 的内容）：CM6
 *  EditorView → 平台实例 ID。keymap/扩展回调拿到的是 view，按 ID 寻址
 *  的 API（headingFold 等）经此换算——不再依赖「扩展槽仅挂主正文」的
 *  装配范围推定。方法为闭包实现（无 this 依赖，解构裸传安全） */
export interface AddonViewIdentityFacet {
  /** 反查实例 ID：装配在平台 Live 实例（main/embed）上的 view 返回其
   *  views 面句柄 ID；未装配身份的 view（非平台实例或尚未注册）null */
  instanceIdOf(view: import('@codemirror/view').EditorView): string | null
}
```

**验证**：`test/unit/addonPageLoader.test.ts`、`test/unit/liveInstance.test.ts`、`test/unit/addonRegistry.test.ts`

### `syntax-experimental` 实验入口：行类型与行内标记查询（experimental.syntax）

**分层**：实验入口（不随稳定 API 弃用期限承诺） · **执行端**：编辑器页 · **引入**：#433
> **实验入口**：清单 `experimental` 声明名 `syntax`——版本与随包状态见[实验入口跟踪](#实验入口跟踪)。

**目标**：页面 SDK 的行类型/行内标记位置查询面（sdk.experimental.syntax，#433，#408 B+ 形态落定）：光标驱动的单点查询，供输入行为类组件判定当前位置语义（替代组件自带的全文档文本扫描）。live 树对 frontmatter 反语义（HorizontalRule/SetextHeading2）、公式零语义（皆 Paragraph），查询面在平台侧组合三条常驻管线（增量树 + frontmatter 区间缓存 + 跨行公式块表）给出平台自有枚举——不暴露树/节点句柄，不把 Lezer 节点名变成事实契约。

语义要点：
- **适用模式**：Live-only：reading 态主正文与 hover 只读视图一律 read-only 拒绝；设置页不提供该入口。实例按 views 面句柄寻址，与 headingFold 同款；keymap/扩展回调可经 viewIdentity.instanceIdOf 反查实例 ID。
- **坐标与数据形状**：全文 UTF-16 code unit 偏移、页面全程 LF。pos 为非负整数（否则 invalid-request；形状校验在边界拒绝之后——视图不在场或非 Live 时先折 view-disposed / read-only）；超出文档长度时钳制到文末（行尾是合法光标位）。
- **生命周期**：位置驱动单点查询（µs 级：三管线常驻快照 + 单行扫描），无全树 iterate 形态；查询零写回。行类型判定链：frontmatter 区间（行级，树上反语义先拦截）→ 跨行公式块表（块级代码上下文内不命中——块表是纯文本扫描，围栏/缩进代码内 $$ 是字面，与 live 渲染抑制同口径；公式块内容含行内代码 span 不受影响）→ 树链枚举（code（围栏与缩进代码）> table > heading > list > quote，嵌套组合取先命中者）→ 单行闭合块 $$x$$（独占一行）→ 兜底 text。行内标记判定链：frontmatter → none（源码态）→ InlineCode → code → 其余代码上下文 → none（$ 为字面）→ 公式块表/当前行扫描 → formula → 兜底 none。
- **错误与拒绝**：三种可辨认拒绝：view-disposed / read-only / invalid-request（pos 须为非负整数）。使用前须在清单 experimental 声明 syntax 兼容范围；宿主未提供该入口或版本不符时整个组件判不兼容（experimental-unsupported / experimental-incompatible）——不是运行期降级。nodeNames 为诊断载荷，显式声明非稳定、不构成兼容承诺（节点名随解析器升级变化）。

签名事实源：`src/shared/addonSyntaxApi.ts`

```ts
/** 行类型枚举（块级维度；callout 一期不入枚举——live 侧无识别管线，
 * 引用块形态统一 quote，落档见 developer-guide「与 Obsidian 上游语义
 * 对照」节） */
export type AddonSyntaxLineKind =
  | 'frontmatter'
  | 'code'
  | 'formula'
  | 'table'
  | 'heading'
  | 'quote'
  | 'list'
  | 'text'

/** 行内标记枚举（位置级行内维度；none = 普通文本位置） */
export type AddonSyntaxInlineKind = 'code' | 'formula' | 'none'

/** 拒绝类型（照 addonFoldApi 三值先例；接口冻结面）：view-disposed =
 * 句柄已释放/实例已销毁/组件代次已终结；read-only = Live-only 边界
 * （reading 态或 hover 只读视图）；invalid-request = 请求形状非法 */
export type AddonSyntaxRejection = 'view-disposed' | 'read-only' | 'invalid-request'

/** 查询成功分支：kind + nodeNames 诊断载荷（光标处祖先链节点名快照，
 * 根→叶）。**非稳定**：节点名随解析器升级变化，不构成兼容承诺 */
export interface AddonSyntaxLineJudge {
  kind: AddonSyntaxLineKind
  nodeNames: readonly string[]
}

export interface AddonSyntaxInlineJudge {
  kind: AddonSyntaxInlineKind
  nodeNames: readonly string[]
}

export type AddonSyntaxLineTypeResult =
  | ({ ok: true } & AddonSyntaxLineJudge)
  | { ok: false; reason: 'view-disposed' | 'read-only' | 'invalid-request' }

export type AddonSyntaxInlineResult =
  | ({ ok: true } & AddonSyntaxInlineJudge)
  | { ok: false; reason: 'view-disposed' | 'read-only' | 'invalid-request' }

/** 查询面（sdk.syntax 的内容；仅编辑器页提供）。方法按 views
 * 面的实例 ID 寻址（对齐 headingFold/viewIdentity 先例），pos 为全文
 * UTF-16 code unit 偏移（页面全程 LF） */
export interface AddonSyntaxFacet {
  /** 光标处行类型（块级维度；见 AddonSyntaxLineKind） */
  lineTypeAt(instanceId: string, pos: number): AddonSyntaxLineTypeResult
  /** 位置级行内标记：code（行内代码）/ formula（行内或块内公式）/
   * none（普通文本） */
  inlineAt(instanceId: string, pos: number): AddonSyntaxInlineResult
}
```

**验证**：`test/unit/addonSyntaxApi.test.ts`、`test/unit/addonSyntaxSdk.test.ts`、`test/unit/addonRegistry.test.ts`

### `host-settings-experimental` 实验入口：宿主设置白名单读取（experimental.hostSettings）

**分层**：实验入口（不随稳定 API 弃用期限承诺） · **执行端**：编辑器页 · **引入**：#457
> **实验入口**：清单 `experimental` 声明名 `hostSettings`——版本与随包状态见[实验入口跟踪](#实验入口跟踪)。

**目标**：页面 SDK 的宿主设置读取面（sdk.experimental.hostSettings，#457）：按显式白名单读宿主设置的当前生效值（首项 editor.readingBreaks——阅读渲染宽松换行，#423），供组件按宿主行为决定自身门控（如 easy-typing 严格换行三模式）。不开放任意 configuration 全量读取——读取范围收敛是本入口的存在前提。

语义要点：
- **适用模式**：仅编辑器页提供（设置页不提供该入口）；不按视图模式门控——设置值与 live/reading 视图状态无关。
- **生命周期**：拉取式快照：每次 get 经快照读取器取最新值（数据源为编辑器面板的设置快照缓存，settings.snapshot/settings.changed 到达即更新）——宿主保存热更后下次 get 即新值，无需重开面板。首版不提供 onDidChange 推送通知（#457 评估定案：门控类消费只需读当前值；需即时感知时在输入回调中重读）。快照未达或键缺失回定义表默认值（与宿主渲染的缺键口径一致）。与宿主一致性：值来自宿主设置快照投影，无独立合成层——host settings 为 globalState 单层（无工作区覆盖层），透传即与宿主完全一致。
- **错误与拒绝**：两种可辨认拒绝：invalid-key（白名单外键——读取范围收敛，不静默 undefined）/ view-disposed（组件代次已终结的迟到调用）。使用前须在清单 experimental 声明 hostSettings 兼容范围；宿主未提供该入口或版本不符时整个组件判不兼容（experimental-unsupported / experimental-incompatible）——不是运行期降级。

签名事实源：`src/shared/addonHostSettingsApi.ts`

```ts
/** 白名单（票面「读取范围收敛」的落地）：显式清单枚举宿主设置键，键名
 *  引用宿主侧成对导出的常量（不复制字面量）。首版仅 #423 的
 *  editor.readingBreaks（easy-typing #30 门控消费方）。 */
export const ADDON_HOST_SETTING_KEYS = [READING_BREAKS_KEY] as const

/** 白名单键类型（新增白名单项时经 as const 数组自动扩展） */
export type AddonHostSettingKey = (typeof ADDON_HOST_SETTING_KEYS)[number]

/** 白名单值类型：首版全部白名单键均为 boolean；将来纳入非布尔项时按
 *  键扩展联合类型（minor 演进） */
export type AddonHostSettingValue = boolean

/** 拒绝类型：invalid-key = 白名单外键（读取范围收敛）；view-disposed =
 *  组件代次已终结（迟到的僵尸调用，装载器守卫给出） */
export type AddonHostSettingsRejection = 'invalid-key' | 'view-disposed'

/** 读取结果（可辨认拒绝，不抛出） */
export type AddonHostSettingGetResult =
  | { ok: true; value: AddonHostSettingValue }
  | { ok: false; reason: AddonHostSettingsRejection }

/** 读取面（sdk.hostSettings 的内容；仅编辑器页提供）。get 同步
 *  返回——keymap/输入行为等热路径可直接消费 */
export interface AddonHostSettingsFacet {
  /** 读白名单宿主设置的当前生效值（类型收窄为白名单键；JS 组件传入
   *  任意值时运行时校验拒绝 invalid-key） */
  get(key: AddonHostSettingKey): AddonHostSettingGetResult
}

/** 读取组合（装载器 facet 的实现体）：白名单校验 + 值解析 */
export function addonHostSettingGet(
  snapshot: SettingsPayload | undefined,
  key: string,
): AddonHostSettingGetResult {
  if (!isAddonHostSettingKey(key)) {
    return { ok: false, reason: 'invalid-key' }
  }
  return { ok: true, value: resolveAddonHostSettingValue(snapshot, key) }
}
```

**验证**：`test/unit/addonHostSettingsApi.test.ts`、`test/unit/addonHostSettingsSdk.test.ts`、`test/unit/addonRegistry.test.ts`、`test/browser/addonHostSettings.mjs`

### `ref-views-popup` 只读引用浮窗请求（refViews）

**分层**：稳定 API 面（发行状态见台账与条目说明） · **执行端**：编辑器页 · **引入**：#544（T05）

**目标**：组件请求内核只读引用浮窗（T05 #544，规格 addon-reference-views.md）：在触发文字或自有控件旁打开目标引用浮窗，获取本次请求的关闭句柄。宿主复用 hoverDocAccess/refContent 的来源、准入、读取、租约与刷新链——组件不重新实现内容渲染，也不因请求呈现取得写目标文档的能力。

语义要点：
- **适用模式**：仅编辑器页提供（设置页为 undefined）。缺省鼠标语义（零抢焦点、移出延迟关闭、单页单浮窗经 popupMutex 仲裁）；keyboard:true 显式键盘请求复用既有键盘浮窗路径（焦点进入可操作域，Esc 关闭后归还原有效焦点）。不经悬停总开关（#298 门控的是鼠标悬停触发规则——显式请求面不改写它）。
- **坐标与数据形状**：目标 = 根内路径 + 可选互斥锚点（heading 标题原文 / block 块 ID / line 1-based 行号 / range 1-based 闭区间行范围）。结构化目标在平台侧合成双链目标原文（buildAddonRefHoverTarget），走既有三形态解析——Markdown 用全文/标题/块语义（line/range 锚点按标题原文解析，缺失即真实失败，不引入 fragment 新语法）；非 Markdown 文本走 refText 的 #line=/#range= 与 REF_TEXT_LIMITS 准入。来源实例（views 面 ID：main/embed/hover）决定解析语境——B 中的相对路径按 B 目录，不误用父文档 A（请求带 addonSource，宿主校验成员资格为本面板文档或已送达目标，不接受任意 URI）。
- **生命周期**：单页单浮窗：新请求替换旧请求，旧句柄随之失效（close 返回 false，不误关后来的浮窗）；迟到回包经 reqId/instanceId 配对守卫丢弃。句柄 close/isActive 只认本请求的浮窗实例身份。触发位置脱树、Esc、既有关闭动作、组件停用/故障/代次释放、页面结束均释放实例；pending 请求以 view-disposed 终结。所创建实例及递归内容恒只读（复用错误视图、刷新与释放链；T06 组件容器嵌入复用同一目标访问与来源语义）。
- **错误与拒绝**：普通拒绝与真实失败分开：invalid-request（形状/触发位置非法——不创建空浮窗）/ view-disposed（来源实例不在场或请求被关闭）/ released（组件代次终结）/ HoverPreviewFailReason 透传（not-found / escape 越界 / anchor-invalid / anchor-missing / file-too-large / budget 等——浮窗同时以现有错误分态就地显示真实原因）。目标失败不折叠为 not-found。

签名事实源：`src/shared/addonRefViews.ts`

```ts
/** 结构化锚点（互斥四形态；缺省 = 无锚点全文/全文窗口） */
export type AddonRefAnchor =
  /** Markdown 标题章节（标题原文；空 path 时为来源文档页内锚点） */
  | { kind: 'heading'; heading: string }
  /** Markdown 块 ID（`^id` 的 id 段；字符集同双链形态学） */
  | { kind: 'block'; blockId: string }
  /** 1-based 行号（非 Markdown 文本目标：#line= 语义；Markdown 目标按
   *  标题语义解析「line=N」原文——沿用既有双链行为，不新增片段语法） */
  | { kind: 'line'; line: number }
  /** 1-based 闭区间行范围（非 Markdown 文本目标：#range= 语义；同上，
   *  Markdown 目标不改变既有语义） */
  | { kind: 'range'; startLine: number; endLine: number }

/** 只读引用目标：根内路径 + 可选锚点 */
export interface AddonRefTargetSpec {
  /** 目标路径（vault 语义：相对来源文档目录或根内 `/` 绝对形态，无扩展
   *  名按双链意图补 .md——与既有解析同源）。空串仅在带锚点时合法（页内） */
  path: string
  anchor?: AddonRefAnchor
}

/** 只读引用浮窗请求（公共载荷：来源实例 + 目标 + 触发位置；组件身份与
 *  代次由 SDK 注入——请求结构上不携带身份字段） */
export interface AddonRefPopupRequest {
  /** 来源实例（views 面 instanceId：'main' / 'embed:<hostId>' /
   *  'hover:<instanceId>'）。相对路径以该实例的目标文档解析（R-U02：
   *  B 中的请求不误用父文档 A 的目录） */
  source: string
  /** 目标（结构化路径 + 可选锚点） */
  target: AddonRefTargetSpec
  /** 触发位置：本页在树元素（文字对应元素或组件自有控件）。脱树元素
   *  非法——不猜测另一处位置，不创建无锚点空浮窗 */
  trigger: HTMLElement
  /** 显式键盘请求：焦点进入浮层可操作域，Esc 关闭后归还原焦点；缺省
   *  鼠标语义（零抢焦点、移出延迟关闭） */
  keyboard?: boolean
}

/** 本次请求的关闭句柄：身份只针对本组件本代次的这一次请求（规格 §7） */
export interface AddonRefPopupHandle {
  /** 关闭本请求的浮窗（幂等；浮窗已换主或已关时返回 false——旧句柄不
   *  误关后来另一组件的浮窗） */
  close(): boolean
  /** 本请求的浮窗是否仍在场（被替换/Esc/移出/域失效关闭后为 false） */
  isActive(): boolean
}

/** 可辨认拒绝（规格 §7：普通结果区分；不折叠为 not-found）：
 *  - invalid-request：形状/来源/触发位置非法（不创建浮窗）；
 *  - view-disposed：来源实例不存在或已销毁、请求被替换/关闭（迟到结果
 *    与旧句柄的终结口径）；
 *  - released：组件代次已终结（装载器守卫——旧代次请求不再有有效来源）；
 *  - HoverPreviewFailReason 透传：目标解析/读取/锚点/准入超限的真实原因
 *    （not-found / escape（越出所属根）/ anchor-invalid / file-too-large …），
 *    浮窗同时以现有引用错误视图就地显示（invalid-request 除外）。 */
export type AddonRefPopupRejection =
  | 'invalid-request'
  | 'view-disposed'
  | 'released'
  | HoverPreviewFailReason

export type AddonRefPopupOutcome =
  | { ok: true; handle: AddonRefPopupHandle }
  | { ok: false; reason: AddonRefPopupRejection }

/** SDK refViews 面（仅编辑器页提供；设置页为 undefined）。T05（#544）
 *  浮窗请求 + T06（#545）组件容器嵌入挂载——两者共用来源解析与目标语义 */
export interface AddonSdkRefViewsFacet {
  /** 请求只读引用浮窗（单页单浮窗：新请求替换旧请求，旧请求句柄随之
   *  失效）。结果在读取结局落定时兑现：内容装载成功 → ok + 句柄；目标
   *  解析/读取/锚点失败 → 失败原因（浮窗若在场显示真实错误分态）；请求
   *  被替换或关闭 → view-disposed */
  requestPopup(request: AddonRefPopupRequest): Promise<AddonRefPopupOutcome>
  /** 在组件自有容器挂载内核只读引用子根（R-U08）。结果在首次读取结局
   *  落定时兑现：内容装载成功 → ok + 释放句柄；目标失败 → 失败原因
   *  （子根留在场显示错误分态，随容器/组件生命周期整组释放）。多处同
   *  目标各挂各的（实例/滚动/属性状态独立，读取数据共享缓存） */
  mountEmbed(request: AddonRefEmbedRequest): Promise<AddonRefEmbedOutcome>
  /** 为匹配的全文 Markdown 嵌入登记只读替代预览。旧宿主不提供本方法。 */
  registerMarkdownPreview?(provider: AddonMarkdownPreviewProvider): { dispose(): void }
}

export function isAddonRefTargetSpec(v: unknown): v is AddonRefTargetSpec {
  if (!isRecord(v) || typeof v.path !== 'string') {
    return false
  }
  if (v.anchor !== undefined && !isAddonRefAnchor(v.anchor)) {
    return false
  }
  // 空 path 仅在带锚点时合法（页内锚点——目标即来源文档自身）
  if (v.path === '' && v.anchor === undefined) {
    return false
  }
  return isExpressibleRefText(v.path)
}

/**
 * 结构化目标 → 双链目标原文（hover.request 的 target 形态）：路径与锚点
 * 按既有形态学拼装——heading `路径#标题`、block `路径#^id`、line
 * `路径#line=N`、range `路径#range=A-B`、无锚点即路径本身。返回 null =
 * 形态不可表达（守卫已拦；防御性兜底，不静默降级）。合成原文走与真实
 * 双链完全相同的解析与准入链路（R-U03：行号/范围/大小限制均为既有规则）。
 */
export function buildAddonRefHoverTarget(target: AddonRefTargetSpec): string | null {
  if (!isAddonRefTargetSpec(target)) {
    return null
  }
  const path = target.path
  const anchor = target.anchor
  if (anchor === undefined) {
    return path
  }
  switch (anchor.kind) {
    case 'heading':
      return `${path}#${anchor.heading}`
    case 'block':
      return `${path}#^${anchor.blockId}`
    case 'line':
      return `${path}#line=${anchor.line}`
    case 'range':
      return `${path}#range=${anchor.startLine}-${anchor.endLine}`
  }
}
```

**验证**：`test/unit/addonRefViews.test.ts`、`test/unit/addonRefViewsRuntime.test.ts`、`test/unit/addonRefViewsPopup.test.ts`、`test/unit/embedRecursiveLive.test.ts`、`test/unit/documentSessionRefViews.test.ts`、`test/unit/addonPageLoader.test.ts`、`test/browser/addonRefViews.mjs`、`test/integration/suite/addonRefViewsCases.ts`

### `ref-views-embed` 只读引用组件容器嵌入（refViews.mountEmbed）

**分层**：稳定 API 面（发行状态见台账与条目说明） · **执行端**：编辑器页 · **引入**：#545（T06）

**目标**：组件在自有容器挂载内核只读引用子根（T06 #545，规格 addon-reference-views.md §6）：sdk.refViews.mountEmbed 把内核引用卡片（与正文 ![[…]] 嵌入同款装配）挂进本组件已取得的面板内容根或渲染内容根（可为其后代），复用成熟的内容展示与既有目标访问链（来源解析/只读能力/预算/订阅/释放），不重新实现渲染，也不因请求呈现取得写目标文档的能力。本请求零正文写入、零撤销项——插入 ![[…]] 仍由既有编辑 API 显式执行。

语义要点：
- **适用模式**：仅编辑器页提供（设置页为 undefined）。容器须为本组件已取得的面板内容根（ui.registerPanel 的内容根）或渲染内容根（renderers.register 生效容器的后代）——正文根、其他组件容器与平台管理的引用子根内容一律 invalid-request（不建子根，不猜测位置）。内核卡片观感与正文嵌入同源（引用竖条/限高同规则），呈现在组件容器内不接管正文与其他组件容器。
- **坐标与数据形状**：目标与来源语义和 requestPopup 完全同源（同一目标合成器与 addonSource 来源覆盖——R-U02 的 B 目录解析、行号/范围/大小准入沿既有规则）。多处同目标挂载共享解析缓存（读取数据层），但每次挂载有独立 occurrence——实例、滚动与属性展示状态互不共享，一处释放不销毁其他同目标挂载。
- **生命周期**：promise 在首次读取结局落定时兑现：内容装载成功 → ok + 释放句柄；目标解析/读取/锚点/准入失败 → 失败原因（子根留在场以既有错误分态就地显示，随组释放）。释放触发整组（句柄 release、容器/外层面板/渲染根卸载或脱树、组件停用/故障/代次终结、页面结束）：订阅 unwatch、预算与内容实例彻底终结，pending 以 view-disposed 终结，迟到回包不重挂不复活缓存。重复挂载同一容器（含错误分态挂载）→ duplicate-mount，先释放旧实例才可重挂。目标更新沿既有 watch 通道静默刷新；删除/失效按现有引用视图分态就地显示（R-U11），失效不生成新写会话。所创建引用树及递归内容恒只读（readOnly 逐层传递——模式切换/保存/编辑入口不出现或不生效，不能借父 Live 或历史模式获得写端口）。
- **错误与拒绝**：自有拒绝与浮窗同族另加容器占位冲突：invalid-request（形状/容器脱树或非本组件所有/容器在引用子根内）/ view-disposed（来源实例不在场、页面会话缺失，或结局落定前挂载被释放）/ duplicate-mount（容器已被有效挂载占用）/ released（组件代次终结）；HoverPreviewFailReason 透传（not-found / anchor-invalid / file-too-large / budget 等——真实原因就地显示，不折叠为 not-found）。

签名事实源：`src/shared/addonRefViews.ts`

```ts
/** 只读引用嵌入挂载请求：公共载荷 = 来源实例 + 目标 + 本组件自有容器。
 *  组件身份与代次由 SDK 注入；容器必须是本组件已取得的面板内容根或
 *  渲染内容根（可为其后代）——正文根、其他组件容器与平台管理的引用
 *  子根内容都不是合法容器（运行时校验，归属外一律 invalid-request） */
export interface AddonRefEmbedRequest {
  /** 来源实例（views 面 instanceId：'main' / 'embed:<hostId>' /
   *  'hover:<instanceId>'；与浮窗请求同源语义——R-U02） */
  source: string
  /** 目标（结构化路径 + 可选锚点；与浮窗请求共用目标语义，不建第二套） */
  target: AddonRefTargetSpec
  /** 挂载容器：本页在树元素。平台在其中创建引用子根，不覆盖容器其他内容 */
  container: HTMLElement
}

/** 本次挂载的释放句柄：身份只针对本组件本代次的这一次挂载 */
export interface AddonRefEmbedHandle {
  /** 释放本次挂载（幂等；整组释放路径——句柄释放、容器/父根脱树、
   *  组件停用、页面结束——效果等价）。错误分态挂载不发放句柄 */
  release(): boolean
  /** 本次挂载是否仍在场（已释放/子根脱树后为 false） */
  isActive(): boolean
}

/** 嵌入挂载可辨认拒绝（规格 §7；与浮窗请求同族，另含容器占位冲突）：
 *  - invalid-request：形状非法 / 容器脱树或非本组件所有 / 容器在平台
 *    管理的引用子根内（不创建子根）；
 *  - view-disposed：来源实例不在场、页面会话缺失，或挂载在结局落定前
 *    被释放（迟到结果的终结口径）；
 *  - duplicate-mount：该容器已被一次有效挂载占用（含错误分态挂载——
 *    重复挂载同一位置须先释放旧实例）；
 *  - released：组件代次已终结（装载器守卫）；
 *  - HoverPreviewFailReason 透传：目标解析/读取/锚点/准入超限的真实原因
 *    （子根留在场以现有引用错误视图就地显示，随组释放）。 */
export type AddonRefEmbedRejection =
  | 'invalid-request'
  | 'view-disposed'
  | 'duplicate-mount'
  | 'released'
  | HoverPreviewFailReason

export type AddonRefEmbedOutcome =
  | { ok: true; handle: AddonRefEmbedHandle }
  | { ok: false; reason: AddonRefEmbedRejection }

/** 请求形状守卫（container 在共享层只钉对象在场性——元素身份、在树性
 *  与归属由 webview 运行时校验，共享模块不依赖 DOM） */
export function isAddonRefEmbedRequest(v: unknown): v is AddonRefEmbedRequest {
  if (!isRecord(v)) {
    return false
  }
  return typeof v.source === 'string' && v.source !== '' &&
    isAddonRefTargetSpec(v.target) &&
    v.container !== null && typeof v.container === 'object'
}
```

**验证**：`test/unit/addonRefViews.test.ts`、`test/unit/addonRefViewsEmbed.test.ts`、`test/unit/addonRefViewsEmbedCard.test.ts`、`test/unit/embedCardCssContract.test.ts`、`test/unit/addonPageLoader.test.ts`、`test/browser/addonRefViewsEmbed.mjs`、`test/integration/suite/addonRefViewsCases.ts`

### `markdown-embed-preview` 全文 Markdown 嵌入预览（refViews.registerMarkdownPreview）

**分层**：稳定 API 面（发行状态见台账与条目说明） · **执行端**：编辑器页 · **引入**：#714（API 1.7.0）

**目标**：组件为已经读取的特定 Markdown 格式提供只读预览，复用正文嵌入卡的文件解析、布局、预算和更新通道。

语义要点：
- **适用模式**：Live 和阅读态正文全文嵌入共用；不接管标题、块或行号定位、悬停浮窗和原文件的默认编辑器。匹配后嵌入内部不再建立编辑端口。
- **坐标与数据形状**：目标包含内核已解析的宿主绝对 fsPath、展示用 relPath 及当前 Markdown 全文；普通文档继续走内置呈现。
- **生命周期**：每组件每页至多登记一个提供者，同一目标由第一个匹配的在场提供者呈现。每次 mount 有独立容器和 AbortSignal；目标更新、实例释放、句柄撤销或组件停用时终止旧挂载。打开目标入口委托给提供者。
- **错误与拒绝**：提供者的回调异常按所属组件运行故障上报；组件停用后未再匹配的卡片恢复内置呈现。旧宿主的此方法为 undefined。

签名事实源：`src/shared/addonRefViews.ts`

```ts
/** 已由内核解析和读取的全文 Markdown 嵌入目标。 */
export interface AddonMarkdownPreviewTarget {
  readonly fsPath: string
  readonly relPath: string
  readonly text: string
}

/** 文件类型自行识别；只接管全文预览，不改变源文或原文件的默认编辑器。 */
export interface AddonMarkdownPreviewProvider {
  matches(target: AddonMarkdownPreviewTarget): boolean
  mount(container: HTMLElement, target: AddonMarkdownPreviewTarget, signal: AbortSignal): void | Promise<void>
  open(target: AddonMarkdownPreviewTarget): void | Promise<void>
}
```

**验证**：`test/unit/addonRefViewsEmbedCard.test.ts`

### `theme-environment` 主题环境快照与订阅（themeEnvironment）

**分层**：稳定 API 面（发行状态见台账与条目说明） · **执行端**：编辑器页 · **引入**：#546（T07）

**目标**：编辑器页 SDK 的只读主题环境面（sdk.themeEnvironment，#546/H-U06–U07）：读取 VSCode 实际生效主题的明暗快照并订阅变化——主题组件据此更新已挂载图形。不扩充为任意 VSCode configuration 读取（白名单语义与 hostSettings 同边界）。

语义要点：
- **适用模式**：仅编辑器页提供（设置页为 undefined）；不按视图模式门控（环境与 live/reading 无关）。
- **生命周期**：快照是四态两轴投影（dark / highContrast——亮色高对比不为暗）；数据源为宿主 vscode.window.activeColorTheme 事件推送（手动固定暗色而系统变亮仍为暗；跟随系统时随系统变化）。通知在页面缓存更新后送达（回调中 get 拿到相同新状态）；重复值不重复广播（等值跳过）；代次释放自动退订（不依赖组件自觉）。组件在回调中更新已挂载文档图形，旧异步渲染结果由现有挂载代次拒收。
- **错误与拒绝**：查询无拒绝码（同步返回快照；宿主推送未达时为初始播种值）。本面不提供任何写入成员；订阅回调抛错按既有可归因异常上报组件故障，不静默吞掉。

签名事实源：`src/shared/addonThemes.ts`

```ts
/** 明暗快照（四态两轴投影；亮色高对比 ≠ 暗） */
export interface AddonThemeEnvironment {
  /** 暗色：dark 与暗色高对比为 true；亮色与亮色高对比为 false */
  readonly dark: boolean
  /** 高对比：两种高对比形态为 true */
  readonly highContrast: boolean
}

/**
 * VSCode 实际生效主题四态（vscode.ColorThemeKind 的可序列化投影）。
 * 状态来源是实际生效主题——手动固定暗色时系统变亮仍为暗；跟随系统时
 * 随系统变化（由宿主事件驱动）。
 */
export type AddonThemeEnvironmentKind = 'light' | 'dark' | 'high-contrast' | 'high-contrast-light'

/** SDK 只读面（仅编辑器页提供）：同步快照 + 变化订阅（重复值不通知；
 *  代次释放自动退订；通知在页面缓存更新后送达——回调中 get 拿新值） */
export interface AddonThemeEnvironmentFacet {
  get(): AddonThemeEnvironment
  onChange(listener: (env: AddonThemeEnvironment) => void): () => void
}

/** 四态 → 快照（纯函数；「亮色高对比不误判为暗」的单一判定点） */
export function addonThemeEnvironmentOf(kind: AddonThemeEnvironmentKind): AddonThemeEnvironment {
  switch (kind) {
    case 'dark':
      return { dark: true, highContrast: false }
    case 'high-contrast':
      return { dark: true, highContrast: true }
    case 'high-contrast-light':
      return { dark: false, highContrast: true }
    case 'light':
      return { dark: false, highContrast: false }
  }
}

/** 快照相等（重复值不广播的判据） */
export function addonThemeEnvironmentEqual(a: AddonThemeEnvironment, b: AddonThemeEnvironment): boolean {
  return a.dark === b.dark && a.highContrast === b.highContrast
}

/** 宿主 → 编辑器 webview 明暗快照消息载荷守卫 */
export function isAddonThemeEnvironmentPayload(value: unknown): value is AddonThemeEnvironment {
  return (
    isRecord(value) &&
    typeof value['dark'] === 'boolean' &&
    typeof value['highContrast'] === 'boolean'
  )
}
```

**验证**：`test/unit/addonThemeEnvironment.test.ts`、`test/unit/addonPageLoader.test.ts`、`test/browser/addonThemes.mjs`

### `channel` 页面与宿主通道

**分层**：稳定 API 面（发行状态见台账与条目说明） · **执行端**：组件宿主代码、编辑器页、设置页 · **引入**：#351（T02）

**目标**：组件宿主代码与自身页面之间的 JSON 请求/结果传递：页面侧 sdk.channel.request，宿主侧 channel.handle 注册 topic 处理器。载荷与结果必须是可序列化数据——不能把 DOM、函数或编辑器实例传过桥。

语义要点：
- **生命周期**：topic 注册归所在的生命周期（setup 或 enable），停用即注销；同名 topic 重复注册拒绝。组件停用、故障或实例释放后，旧消息及异步完成不继续产生编辑写回或重新挂载。
- **错误与拒绝**：rejected = 宿主侧未注册 topic 或业务拒绝；timeout / released 由装载器本地终结（不依赖宿主存活）。

签名事实源：`src/shared/addonPage.ts`

```ts
/** 通道请求结果：普通拒绝与组件异常分开（装载器只报协议性结束态；
 *  rejected = 宿主侧未注册 topic 或业务拒绝；timeout/released 由装载器
 *  本地终结——不依赖宿主存活） */
export type AddonChannelOutcome =
  | { ok: true; result: unknown }
  | { ok: false; reason: 'timeout' | 'released' | 'rejected' }
```

签名事实源：`src/host/addons/addonRegistry.ts`

```ts
/** 通道注册面（setup/enable 上下文同形状；同名 topic 重复注册拒绝） */
export interface AddonChannelRegistry {
  handle(topic: string, handler: AddonChannelHandler): AddonRegistrationHandle
}

/** 通道处理器（宿主组件代码注册；载荷与结果都是 JSON 数据） */
export type AddonChannelHandler = (payload: unknown) => unknown | Promise<unknown>
```

**验证**：`test/unit/addonPageLoader.test.ts`、`test/browser/addonPageSdk.mjs`

## 3. 输入行为

**能力范围**：可组合行为的注册、观察与顺序/开关持久

### `behaviors-register` 输入行为注册与观察

**分层**：稳定 API 面（发行状态见台账与条目说明） · **执行端**：编辑器页 · **引入**：#356（T07）

**目标**：注册可组合输入行为：稳定局部 ID + 必填名称（单语言字符串或多语言映射，映射按页面语言渲染）+ 可选说明/例子/独占组 + 业务回调。onChanged 为只读观察（通知与修饰分别注册——不是原输入链的第二写入口）。

语义要点：
- **适用模式**：合法可编辑 Live 实例（内核先执行只读、IME 组合中间态、表格网格与块级代码情境门控（frontmatter/围栏/缩进代码块/块级 HTML；#649 起行内代码放行——键入与 IME 定稿照常驱动，门控与符号补全面口径拆分，行内代码内触发形态的规则依赖该面）；IME 组合定稿（composition commit）驱动一次——userEvent input.type.compose、inputText 为净定稿文本，#399；删除事务白名单 backward/forward/selection/cut/line 驱动（dedent 属缩进命令族不纳入），#400；IME 定稿路径的内置补全/包裹重建事务不驱动（#595）——compositionend 后微任务派发的配对补全与选区包裹重建携带内置来源标记，IME 定稿符号对只驱动一次（#593 补驱动的干净形态），该路径的展开/闭合形态不作为二次驱动外泄；键入路径与 IME 定稿路径归一为只以原始输入驱动（#597）——真实键入符号字符的补全/包裹不再经输入改写为展开形态，恰驱动一次、inputText 为原始键入字符（如 ( ）、replaced 为被替换选区，内置补全/包裹退为微任务兜底（携带内置来源标记，不驱动），两路径驱动次数与载荷形态同构（此前键入路径 inputText 为展开形态如 ()，#411 起过渡行为，#597 归一废止）；表格空白行首笔规范化（blankRowInputPlan 命中）自 #600 起同样只以原始输入驱动——整行重建事务携带原始载荷载体，inputText 为原始键入字符（如 ( ）、replaced 恒为 null（该路径恒纯插入），快照为规范化后文档（组件编辑计划即当前坐标），内置补全兜底经落点重映射补闭合（终态与光标不变、仍一笔 edit.request），组件接管时兜底照常让位，规范化的多 range 键入不接管（既有边界）；符号对优先序两路径同为行为链先、内置兜底：修饰先改写区间即生效，内置包裹遇改写让位，无适用修饰时内置全角包裹照常落地）。
- **坐标与数据形状**：修饰计划相对 context.snapshot（LF 坐标）；后续行为读取前序行为的修饰结果。上下文与观察事件携带 docUri（目标文档 URI，与 views 句柄 targetDocUri 同源：main = 面板文档，embed = 引用目标——在引用 B 内触发时是 B 的 URI，#407）与 replaced（事务替换/删除侧：键入替换选区 = 被替换内容（#401），delete = 被删文本（#400），事务前 LF 坐标；IME 定稿经组合期净变更推导（#593）——起点坐标系被组合覆盖的文本，纯插入与迟入组合为 null）。
- **生命周期**：行为能力与适用条件只由代码表达（不复制进清单）；每次修饰按自己的原子声明提交，提交与身份注入由平台完成（行为不能直接写文档）。
- **错误与拒绝**：注册拒绝：invalid-registration / duplicate-id / not-editor-page / released（名称缺失或形态非法拒绝、说明/例子缺失允许）。
- **历史与撤回**：文本变化不终止链（默认可组合）；确需择一的用显式独占组（同组件命名空间内互斥，跨组件不互斥）——不恢复统一「先接管者生效」。
- **多语言与本地化**：name 为多语言映射时键规整 trim+小写（推荐小写 BCP47 连字符形，如 zh-cn/en）；候选链 zh-cn → zh → en（zh 开头页面语言折算，对齐 resolveLocale），非 zh 页面只试 en；全部候选缺失取规整字典序最小键的值（非空呈现、确定性）；映射全链路透传不预解析，语言切换后已注册名跟随（渲染时经 resolveAddonBehaviorName 选值，#464）。纯字符串单语言不随语言切换（历史兼容）。映射条目上限 32、键规整后 ≤64 字符、值同单语言口径（trim 非空 ≤256）；规整后键重复拒绝（zh 与 ZH 共存歧义）。

签名事实源：`src/shared/addonBehaviors.ts`

```ts
/** SDK behaviors 面（仅编辑器页提供；设置页为 undefined）。register 与
 *  onChanged 分开注册——onChanged 不是原输入链的第二写入口 */
export interface AddonBehaviorsFacet {
  /** 登记输入行为（稳定局部 ID + 必填名称 + 可选说明/例子/独占组/撤回
   *  声明 + 业务回调）；名称缺失拒绝，说明/例子缺失允许 */
  register(registration: AddonBehaviorRegistration): AddonBehaviorRegisterResult
  /** 观察用户输入（只读事件；不进入修饰链） */
  onChanged(callback: (event: AddonBehaviorChangeEvent) => void): () => void
}

/** behaviors.register 的注册载荷（作者提供） */
export interface AddonBehaviorRegistration {
  /** 稳定局部 ID（组件内唯一；持久身份的一半） */
  readonly id: string
  /** 必填的用户可读名称（ADR Q27：注册行为时名称必填）。单语言字符串
   *  （历史兼容，不随语言切换）或多语言映射（按页面语言选值——消费端
   *  渲染时经 resolveAddonBehaviorName 求值，注册/上报/目录全链路透传，
   *  #464） */
  readonly name: AddonBehaviorName
  /** 可选简短说明（推荐提供，不作接入强制条件） */
  readonly description?: string
  /** 可选例子（推荐提供；至多 8 项） */
  readonly examples?: readonly string[]
  /** 可选独占组：同组件内同组行为互斥（按有效序首个适用者生效）；
   *  跨组件不互斥 */
  readonly exclusiveGroup?: string
  /** 撤回边界声明（Q29）：缺省 atomic；joinPrevious = 随同上次原子操作
   *  撤回（每次修饰按自己的原子声明提交） */
  readonly history?: 'atomic' | 'joinPrevious'
  /** 业务回调：返回不处理（null）或文本修饰计划；适用条件由代码表达 */
  readonly onInput: (context: AddonInputContext) => AddonBehaviorInputPlan | null
}

/** 行为显示名：单语言字符串（历史兼容，不随语言切换）或「语言键 → 名称」
 *  映射（按页面语言选值——键规整 trim+小写，候选链见
 *  resolveAddonBehaviorName；映射全链路透传不预解析，#464） */
export type AddonBehaviorName = string | { readonly [locale: string]: string }

/** 行为名选值（#464 纯函数）：按页面语言从名称形态求显示文本。
 * - 纯字符串原样返回（历史兼容，不随语言切换）；
 * - 映射形态：键规整 trim+小写；zh 系页面语言（startsWith('zh')，对齐
 *   resolveLocale 的 zh* 折算）依次试 'zh-cn'、'zh'、'en'，非 zh 只试
 *   'en'（候选链是固定清单，其余键不参与匹配）；
 * - 全部候选缺失：取规整后字典序最小的键的值（兜底非空呈现、确定性）。
 * 输入应先经守卫（合法映射至少一项）；守卫外的空映射返回空串（防御
 * 早退——不靠非空断言把 undefined 静默传播给消费方）。 */
export function resolveAddonBehaviorName(name: AddonBehaviorName, localeLang: string): string {
  if (typeof name === 'string') {
    return name
  }
  const byNormalizedKey = new Map<string, string>()
  for (const [key, value] of Object.entries(name)) {
    byNormalizedKey.set(normalizeBehaviorLocaleKey(key), value)
  }
  const candidates = localeLang.toLowerCase().startsWith('zh')
    ? ['zh-cn', 'zh', 'en']
    : ['en']
  for (const candidate of candidates) {
    const value = byNormalizedKey.get(candidate)
    if (value !== undefined) {
      return value
    }
  }
  if (byNormalizedKey.size === 0) {
    return ''
  }
  const fallbackKey = [...byNormalizedKey.keys()].sort()[0]!
  return byNormalizedKey.get(fallbackKey)!
}

/** 输入行为的操作上下文（技术方案 §5.2：当前快照 + 操作上下文） */
export interface AddonInputContext {
  /** 触发本次链的用户输入 userEvent（CM6 语义，如 'input.type'、
   *  'delete.backward'、'input.type.compose'——IME 定稿） */
  readonly userEvent: string
  /** 本次输入插入的净文本（多选区拼接；不含删除侧；delete 事务为空串） */
  readonly inputText: string
  /** 本次输入替换/删除掉的文本（事务前 LF 坐标）：input.type 替换选区时
   *  为被替换的选区内容（#401——SelectKey 包裹/替换类规则的判定依据：
   *  按键插入发生在选区销毁之后，行为从本字段读回包裹目标）；delete.*
   *  事务时为被删文本（#400——联动删除配对端需要知道删了什么）。多区间
   *  时为全部删除区间的最小包围与按序拼接文本。IME 定稿补驱动经组合期
   *  净变更推导（#593）：起点坐标系下被组合覆盖的文本（典型：组合开始
   *  时的选区内容），纯塌缩光标组合与迟入组合（compositionupdate 兜底）
   *  为 null；纯插入无删除侧为 null */
  readonly replaced: AddonReplacedRange | null
  /** 行为读取时点的当前快照——已含本次输入与**前序行为的修饰结果**
   *  （后续行为读取前序结果）；输入点从快照选区读取 */
  readonly snapshot: AddonEditorSnapshot
  /** 本次驱动所属视图的目标文档 URI（#407，与该实例 views 句柄的
   *  targetDocUri 同源：main = 面板文档，embed = 引用目标文档——在
   *  引用 B 内触发时是 B 的 URI，不是宿主文档 A；文件排除类规则据此
   *  判定「我正在哪个文件里被触发」） */
  readonly docUri: string
}

/** 事务替换/删除侧的区间与文本（事务前 LF 坐标） */
export interface AddonReplacedRange {
  /** 全部删除区间的最小包围起点 */
  readonly from: number
  /** 全部删除区间的最小包围终点 */
  readonly to: number
  /** 被替换/删除的文本（按区间顺序拼接） */
  readonly text: string
}

/** 文本修饰计划（行为返回；提交与身份注入由平台完成——行为不能直接
 *  写文档，防绕过链） */
export interface AddonBehaviorInputPlan {
  /** LF 坐标变更列表（相对 context.snapshot） */
  readonly changes: SerChange[]
  /** 提交后选区（可选；缺省保持实例现有选区重定位）。双形态与
   *  applyEdits 请求同源（#498）：单对象 = 单选区；数组 = 多光标回设
   *  （多 ranges 随文本事务同笔生效）——逐 range 评估类行为（如连续
   *  标点规则）回设多光标的通道前提 */
  readonly selection?: AddonSelectionRange | AddonSelectionRange[]
}

/** onChanged 观察事件（通知分离面：只读观察，无修饰权——技术方案 §5.2
 *  「通知监听与输入修饰回调分别注册」） */
export interface AddonBehaviorChangeEvent {
  readonly userEvent: string
  readonly inputText: string
  /** 替换/删除侧（与 AddonInputContext.replaced 同义：#400/#401） */
  readonly replaced: AddonReplacedRange | null
  readonly snapshot: AddonEditorSnapshot
  /** 本次驱动所属视图的目标文档 URI（#407，与 AddonInputContext.docUri 同源） */
  readonly docUri: string
}

/** 注册结果（SDK behaviors.register 的返回） */
export type AddonBehaviorRegisterResult =
  | { ok: true; key: string }
  | { ok: false; reason: 'invalid-registration' | 'duplicate-id' | 'not-editor-page' | 'released' }
```

**验证**：`test/unit/addonBehaviors.test.ts`、`test/unit/addonBehaviorRuntime.test.ts`、`test/integration/suite/addonT07Cases.ts`、`test/browser/addonT07Behaviors.mjs`

### `behavior-order-state` 行为顺序与逐项开关持久

**分层**：稳定 API 面（发行状态见台账与条目说明） · **执行端**：组件宿主代码 · **引入**：#357（T08）

**目标**：行为的持久身份 = 组件 ID + 局部 ID（不以显示名为存储键——改名/本地化不丢配置）；用户排序保留相对次序，新项按默认序（完整键字典序）追加，逐项关闭保留存储。

语义要点：
- **生命周期**：单层 user 持久（不做工作区层）；未知项（已卸载组件）保留存储、不剔除——展示状态而不重新打开用户已关闭的项；调序落库把不可见键锚定回原相对位。

签名事实源：`src/shared/addonBehaviors.ts`

```ts
/** 行为完整键（持久身份）：组件 ID + 局部 ID 以 # 连接 */
export function addonBehaviorFullKey(addonId: string, behaviorId: string): string {
  return `${addonId}#${behaviorId}`
}

/** 行为顺序与逐项开关的持久存储（version 1 冻结）。
 * 存储设计决策（票面要求写明）：
 * - 键 = 行为完整键（组件 ID + 局部 ID），不以显示名为键——改名/本地化
 *   不丢配置；未知项（已卸载）保留存储、不剔除（技术方案 §7：展示状态
 *   而不重新打开用户已关闭的项）。
 * - 单层 user（globalState）持久，不做工作区层——行为开关与顺序是用户
 *   偏好（ADR 未要求两层）；同文档跨窗口行为一致。T08 需要工作区层时
 *   再按 T04 两层模式扩展（version 迁移）。 */
export interface AddonBehaviorStateStore {
  readonly version: 1
  /** 用户排序覆盖（完整键；未列出项按默认序追加） */
  readonly order: readonly string[]
  /** 用户关闭的行为（完整键；不在场 = 开启） */
  readonly disabled: readonly string[]
}

/** 有效序计算（纯函数；webview 链驱动与宿主管理查询共用）：
 * 用户序中的已注册项（保相对次序）→ 未列入用户序的注册项（完整键字典
 * 序追加尾部）→ 剔除关闭项。null store = 无覆盖（全新默认态）。 */
export function resolveAddonBehaviorOrder(
  registeredKeys: readonly string[],
  store: AddonBehaviorStateStore | null,
): string[] {
  const disabled = store === null ? new Set<string>() : new Set(store.disabled)
  return orderedAddonBehaviorKeys(registeredKeys, store).filter((key) => !disabled.has(key))
}

/** T08（#357）展示全序：与 resolveAddonBehaviorOrder 同一口径，但**保留
 * 关闭项在原位**——行为冲突管理列表要呈现已关闭的行为（勾选态另呈，
 * 用户需要辨认与重新开启）；null store = 无覆盖（默认序全开启）。 */
export function orderedAddonBehaviorKeys(
  registeredKeys: readonly string[],
  store: AddonBehaviorStateStore | null,
): string[] {
  const registered = new Set(registeredKeys)
  const listed = store === null ? [] : store.order.filter((key) => registered.has(key))
  const listedSet = new Set(listed)
  const appended = registeredKeys.filter((key) => !listedSet.has(key)).sort()
  return [...listed, ...appended]
}

/** T08（#357）调序落库的未知项保留合并：管理 UI 只提交当前可见（已注册）
 * 行为的新序，本函数把存储中不可见的键（组件停用/无面板上报）按「锚定
 * 到原序列中前一个可见键之后」的规则并回新序——整组件停用期间的其他
 * 调序不丢该组件行为的位置配置，重新注册后回到锚定相对位（票面「整体
 * 停用与单项关闭互相区分、配置不丢」的存储面）。 */
export function mergeBehaviorOrderPreservingUnknown(
  nextOrder: readonly string[],
  previousOrder: readonly string[],
): string[] {
  const next = [...new Set(nextOrder)]
  const nextSet = new Set(next)
  // 不可见键按原序列锚点分组（null = 首个可见键之前）
  const anchored = new Map<string | null, string[]>([[null, []]])
  let anchor: string | null = null
  for (const key of previousOrder) {
    if (nextSet.has(key)) {
      anchor = key
      if (!anchored.has(anchor)) {
        anchored.set(anchor, [])
      }
    } else if (anchored.get(anchor)!.includes(key)) {
      continue // 历史重复只保留一次
    } else {
      anchored.get(anchor)!.push(key)
    }
  }
  const merged: string[] = [...anchored.get(null)!]
  for (const key of next) {
    merged.push(key)
    merged.push(...(anchored.get(key) ?? []))
  }
  return merged
}
```

**验证**：`test/unit/addonBehaviorStateService.test.ts`、`test/integration/suite/addonT08Cases.ts`、`test/browser/addonT08BehaviorsManage.mjs`

### `behavior-enabled-state` 行为禁用态只读可见面

**分层**：稳定 API 面（发行状态见台账与条目说明） · **执行端**：编辑器页、设置页 · **引入**：#476

**目标**：SDK behaviorState 面（独立于 behaviors 面，编辑器页与设置页均提供）：enabledState() 立即返回本组件行为启用快照（组件运行态 + 本组件被禁行为局部 id 集），onEnabledChange(cb) 订阅变化（返回退订）。只读——无任何写入宿主状态的成员（两层开关语义的平台侧答案：宿主层只报事实，写入归宿主行为管理）。

语义要点：
- **适用模式**：无编辑模式门槛：灰态消费在设置页与编辑器页同样可达。
- **坐标与数据形状**：disabled 为本组件行为的局部 id 集（存储完整键按组件 ID 前缀过滤后剥离；顺序保持存储序，不去重不排序）——组件自知 addonId，接口按「本组件」过滤天然隔离。
- **生命周期**：快照两层报事实：addonRunState（enabled / user-disabled）+ disabled。组件被用户停用后设置页不卸载，本面仍可查询与订阅（灰态消费场景）；faulted 不进快照（故障时设置页不装载，语义不可达）。通知在宿主状态落库后即时发出（单项禁用/恢复与组件启停）。查询不做代次守卫：已释放代次的迟到调用返回最后已知快照（只读无副作用）；订阅过装载器记录身份判活（与全部 SDK 面同款）——迟到登记为 no-op 退订，释放时点已有的订阅随组件释放整组回收（不依赖组件自觉退订——与 behaviors/commands/renderers/ui 四面的整组件回收同款）。
- **错误与拒绝**：本面无拒绝码：只读查询恒返回快照（广播未到达时为默认态 enabled + 空集），订阅回调异常只吞不升级。

签名事实源：`src/shared/addonBehaviors.ts`

```ts
/** #476 SDK behaviorState 面（编辑器页与设置页均提供；查询 + 订阅双件
 *  ——D2：打开页面取初值用 enabledState，灰态实时同步用 onEnabledChange）。
 *  生命周期口径：**查询**不做代次守卫——已释放代次的迟到调用返回最后
 *  已知快照（只读无副作用）；**订阅**过装载器的记录身份判活（与全部
 *  SDK 面同款）——已释放代次的迟到登记为 no-op 退订，释放时点已有的
 *  订阅随组件释放整组回收（releaseLoad 驱动，不依赖组件自觉退订——
 *  与 behaviors/commands/renderers/ui 四面的整组件回收同款）。 */
export interface AddonBehaviorStateFacet {
  /** 立即返回当前快照（同步——广播未到达时为默认态 enabled + 空集） */
  enabledState(): AddonBehaviorEnabledState
  /** 订阅本组件快照变化（宿主状态落库后即时通知——D5；回调异常只吞不
   *  升级；组件释放后订阅就地回收、迟到登记为 no-op 退订）；返回退订
   *  函数 */
  onEnabledChange(callback: (state: AddonBehaviorEnabledState) => void): () => void
}

/** #476 行为禁用态快照（SDK behaviorState.enabledState 的返回；两层报
 * 事实——组件运行态 + 本组件被禁行为的局部 id 集，不报完整键：组件
 * 自知 addonId，接口按「本组件」过滤天然隔离）。**只读**：本面不提供
 * 任何写入宿主状态的成员（ADR-0016 两层开关语义的平台侧答案）。 */
export interface AddonBehaviorEnabledState {
  /** 本组件当前运行态：enabled = 激活中；user-disabled = 被用户停用
   *  （停用后设置页不卸载——仍可查询，灰态消费场景 #50） */
  readonly addonRunState: AddonBehaviorRunState
  /** 本组件被用户禁用的行为局部 id 集（存储完整键按 addonId 前缀过滤
   *  后剥离；顺序保持存储序，不在场 = 空） */
  readonly disabled: readonly string[]
}

/** 组件运行态（快照第一层——D3 口径）。faulted 不进快照：故障时设置页
 *  不装载、编辑器页整组件回收，该态对组件页语义不可达。 */
export type AddonBehaviorRunState = 'enabled' | 'user-disabled'

/** 完整键集 → 本组件局部 id 集（快照 disabled 字段的过滤单一事实源：
 * 剥离 `${addonId}#` 前缀、排除他组件键。addonId 形态 publisher.name 无
 * #，前缀匹配无歧义）。顺序保持存储序，不去重不排序——快照报事实。 */
export function behaviorDisabledLocalIds(disabledKeys: readonly string[], addonId: string): string[] {
  const prefix = `${addonId}#`
  return disabledKeys.filter((key) => key.startsWith(prefix)).map((key) => key.slice(prefix.length))
}
```

**验证**：`test/unit/addonBehaviorEnabledState.test.ts`、`test/unit/addonPageLoader.test.ts`、`test/integration/suite/addonBehaviorStateCases.ts`

## 4. 设置

**能力范围**：定义注册、读写与来源、作用范围、自定义设置页

### `addon-storage` 组件数据目录与文件监听

**分层**：稳定 API 面（发行状态见台账与条目说明） · **执行端**：组件宿主代码 · **引入**：#404

**目标**：每组件一个安装目录外的隔离可写数据目录（globalStorage 语义）与目录内文件监听：富结构数据（规则对象等，超出设置存储一层嵌套边界）自由读写，外部同步工具改写文件后自动重载。宿主侧 setup/enable 上下文同形状；页面侧组件经自己的 channel topic 桥接宿主读写。

语义要点：
- **适用模式**：仅宿主端（编辑器/设置页面不直接提供——经组件通道桥接）。
- **坐标与数据形状**：相对路径为正斜杠形态，先过 isSafeAddonStoragePath 守卫（越界/非法一律 invalid-path 拒绝——普通 API 拒绝不算故障）；文件内容按 UTF-8 文本读写。
- **生命周期**：目录 = <vsidian globalStorage>/addons/<addonId>（按需创建；list 对不存在目录（含根目录未建）返回空清单——未建目录 = 空存储，#461）；停用/故障/组件扩展卸载不删数据（随 Vsidian 本体卸载整体清除，重装组件数据仍在）；watcher 惰性创建、多订阅共享，组件停用/故障/代次终结时平台统一注销；onDidChangeFile 回调回 (相对路径, change|delete)，change 含改写与新建。
- **错误与拒绝**：invalid-path（越界/非法相对路径）/ too-large（单文件超 ADDON_STORAGE_FILE_LIMIT_BYTES 8MB）/ error（IO 失败，detail 归因；list 的目标目录不存在不属 error——返回空清单，#461）——可辨认拒绝，不抛出。

签名事实源：`src/shared/addonStorage.ts`

```ts
/** 组件数据目录面（宿主侧 setup/enable 上下文同形状；组件页面侧经
 * channel 桥接宿主消费）。全部相对路径先过 isSafeAddonStoragePath，
 * 越界形态明确拒绝（普通 API 拒绝，不算组件故障）。 */
export interface AddonStorageFacet {
  /** 本组件数据目录的 URI（显示与同步工具配置用） */
  uri(): string
  /** 读 UTF-8 文本文件 */
  readFile(relativePath: string): Promise<AddonStorageResult<string>>
  /** 覆盖写 UTF-8 文本文件（父目录按需创建；content 超单文件上限拒绝） */
  writeFile(relativePath: string, content: string): Promise<AddonStorageResult<null>>
  /** 列目录（相对路径缺省根；recursive 缺省 false 只列一层；目标目录不
   * 存在——含根目录未建——返回空清单：未建目录 = 空存储，#461） */
  list(relativePath?: string, recursive?: boolean): Promise<AddonStorageListResult>
  /** 删文件（不删目录——目录生命周期归卸载策略） */
  deleteFile(relativePath: string): Promise<AddonStorageResult<null>>
  /** 订阅目录内文件变化（外部同步工具改写/新建文件后自动重载的支撑面）；
   * 回调回相对路径与变化类型（change = 改写或新建，delete = 删除）；
   * 返回取消函数；组件停用/故障/代次终结时平台统一注销 watcher */
  onDidChangeFile(callback: (relativePath: string, kind: 'change' | 'delete') => void): AddonStorageWatchHandle
}

export type AddonStorageResult<T> =
  | { ok: true; value: T }
  | { ok: false; reason: AddonStorageRejection; detail?: string }

export type AddonStorageListResult =
  | { ok: true; entries: AddonStorageEntryInfo[] }
  | { ok: false; reason: AddonStorageRejection; detail?: string }

export interface AddonStorageEntryInfo {
  /** 相对组件数据目录的路径（正斜杠） */
  path: string
  kind: 'file' | 'directory'
}

/** 拒绝码：invalid-path = 越界/非法相对路径；too-large = 单文件超限；
 * error = IO 失败（权限等，detail 归因）。例外：list 的目标目录不存在
 * （含存储根未建）不算 error——未建目录 = 空存储，返回空清单（#461）；
 * readFile 的文件不存在仍为 error（读不到内容无从正常化）。 */
export type AddonStorageRejection = 'invalid-path' | 'too-large' | 'error'

/** 相对路径守卫：正斜杠相对路径，段非空且不为 `.`/`..`，无反斜杠、
 * 无盘符/协议头、长度有界。字面守卫是唯一防线：`%xx` 编码形态按字面
 * 目录名处理（Uri.file 不解码、`%2e%2e` 不构成 `..` 逃逸）；数据目录
 * 隔离是 API 卫生而非安全边界——组件本体是宿主侧扩展、本就握有完整
 * vscode.workspace.fs，无更高权限可越。 */
export function isSafeAddonStoragePath(relativePath: string): boolean {
  if (relativePath.length === 0 || relativePath.length > 512) {
    return false
  }
  if (relativePath.includes('\\') || relativePath.includes(':')) {
    return false
  }
  if (relativePath.startsWith('/') || relativePath.includes('//')) {
    return false
  }
  for (const segment of relativePath.split('/')) {
    if (segment === '' || segment === '.' || segment === '..') {
      return false
    }
  }
  return true
}

/** 单文件大小上限（字节；writeFile 拒绝超限——防滥用，正常规则文件远小于此） */
export const ADDON_STORAGE_FILE_LIMIT_BYTES = 8 * 1024 * 1024
```

签名事实源：`src/host/addons/addonStorageService.ts`

```ts
/** 页面级服务：按 addonId 派生隔离的存储 facet；release 注销该组件 watcher */
export class AddonStorageService {
  private readonly watchers = new Map<string, WatcherState>()

  constructor(private readonly deps: AddonStorageServiceDeps) {}

  storageFor(addonId: string): AddonStorageFacet {
    const root = `${this.deps.baseDir}/${addonId}`
    const deps = this.deps
    const service = this
    return {
      uri: () => deps.uriOf(addonId),
      readFile: (relativePath) =>
        withGuard(relativePath, async () => ({
          ok: true as const,
          value: Buffer.from(await deps.fs.readFile(`${root}/${relativePath}`)).toString('utf8'),
        })),
      writeFile: (relativePath, content) =>
        withGuard(relativePath, async () => {
          if (Buffer.byteLength(content, 'utf8') > ADDON_STORAGE_FILE_LIMIT_BYTES) {
            return { ok: false as const, reason: 'too-large' as const }
          }
          await deps.fs.createDirectory(`${root}/${dirOf(relativePath)}`)
          await deps.fs.writeFile(`${root}/${relativePath}`, Buffer.from(content, 'utf8'))
          return { ok: true as const, value: null }
        }),
      list: (relativePath, recursive) =>
        listDirectory(deps, root, relativePath ?? '', recursive === true),
      deleteFile: (relativePath) =>
        withGuard(relativePath, async () => {
          await deps.fs.delete(`${root}/${relativePath}`)
          return { ok: true as const, value: null }
        }),
      onDidChangeFile: (callback) => service.subscribe(addonId, root, callback),
    }
  }

  private subscribe(
    addonId: string,
    root: string,
    callback: (relativePath: string, kind: 'change' | 'delete') => void,
  ): { dispose(): void } {
    let state = this.watchers.get(addonId)
    if (!state) {
      const subscribers = new Set<(relativePath: string, kind: 'change' | 'delete') => void>()
      const underlying = this.deps.createWatcher(root, (kind, relativePath) => {
        for (const subscriber of subscribers) {
          try {
            subscriber(relativePath, kind)
          } catch {
            // 订阅方异常不阻断其余订阅
          }
        }
      })
      state = { underlying, subscribers }
      this.watchers.set(addonId, state)
    }
    state.subscribers.add(callback)
    return {
      dispose: () => {
        const current = this.watchers.get(addonId)
        if (!current) return
        current.subscribers.delete(callback)
        if (current.subscribers.size === 0) {
          current.underlying.dispose()
          this.watchers.delete(addonId)
        }
      },
    }
  }

  /** 组件释放（停用/故障/代次终结）：注销该组件 watcher；文件数据保留 */
  release(addonId: string): void {
    this.watchers.get(addonId)?.underlying.dispose()
    this.watchers.delete(addonId)
  }
}

/** 文件系统端口（vscode 层实现 = vscode.workspace.fs；路径为正斜杠
 * 归一后的绝对文件系统路径；FileType 沿用 vscode 枚举数值——File=1、
 * Directory=2，与下方 FILE_TYPE 常量对齐） */
export interface AddonStorageFsPort {
  readFile(path: string): Promise<Uint8Array>
  writeFile(path: string, content: Uint8Array): Promise<void>
  delete(path: string): Promise<void>
  readDirectory(path: string): Promise<Array<[string, number]>>
  createDirectory(path: string): Promise<void>
}
```

**验证**：`test/unit/addonStorage.test.ts`

### `tool-paths` 系统工具路径登记、识别与复查

**分层**：稳定 API 面（发行状态见台账与条目说明） · **执行端**：组件宿主代码、设置页 · **引入**：#801

**目标**：宿主 setup.tools 登记本组件使用的程序名；自绘设置页在 settingsControls.toolPicker 可用时以 resource({ kind: "tool", tool, label }) 使用平台的配置窗。保留组件自备 status 和 configure 的调用方式。

语义要点：
- **适用模式**：仅在执行宿主的绝对 PATH 目录识别，不运行程序、不授予执行权。check 复查已存路径，不搜索替代品；onChanged 在设置页核对或保存后通知。
- **坐标与数据形状**：路径按机器、组件、程序分开保存，不进入工作区和资源包。Windows 查同名 .exe，Unix 保留入口与实际目标。排除工作区及其链接目标。
- **生命周期**：登记及订阅随 setup 存续；普通停用仍可配置。旧面板、过期装载和未登记程序无权操作。控件 onState 回传已核对的路径状态。
- **错误与拒绝**：未登记或已释放时 check 返回 undefined。unconfigured 为未保存，unavailable 为无法定位，changed 需重新确认，available 只表示路径核验通过。
- **自动规则**：程序路径已通过但登记的运行文件不可用时，missingRuntime 报告首个有问题的清单相对名；修复安装后重新检测，不必重配路径。
- **呈现形态**：显示宿主和路径。识别只填草稿；多项显示完整路径和可得的安装目录版本线索，零项可手填。保存才生效，取消、重新检测和过期识别均不覆盖原值。

签名事实源：`src/shared/addonTools.ts`

```ts
/** 宿主的 setup 代次内有效。手动停用不影响配置；不接受工作区路径、参数或命令行。 */
export interface AddonToolManager {
  /** 不带目录和扩展名的程序名；重复、非法或代次已释放时拒绝。 */
  register(tool: string, profile?: AddonProgramProfile): boolean
  /** 按已核验的执行机程序路径补充相对安装文件。保存、检查时 refresh 为 true。
   * 与固定项合并后共用路径、数量和大小限制；结果以及文件身份参与授权。 */
  registerDynamic?(tool: string, profile: AddonProgramProfile,
    resolveRuntime: (path: string, refresh: boolean) => Promise<readonly string[]>): boolean
  /** 复核本宿主已保存的路径和登记的运行文件。未登记或已释放时返回 undefined。 */
  check(tool: string): Promise<AddonToolState | undefined>
  /** 设置页保存或重新检测后通知。 */
  onChanged(listener: (state: AddonToolState) => void): { dispose(): void }
}

/** #801 只报告路径状态，不是程序的执行许可。 */
export interface AddonToolState {
  readonly tool: string
  readonly host: string
  readonly remote: boolean
  readonly status: 'unconfigured' | 'available' | 'unavailable' | 'changed'
  /** 保存过的完整路径。程序不再可用时保留，方便更正。 */
  readonly path?: string
  /** 路径已核验，但登记的某项运行文件缺失或不可用；只报告清单中的相对名称。 */
  readonly missingRuntime?: string
}
```

签名事实源：`src/shared/addonSettingsUi.ts`

```ts
/** 配置由平台维护；旧的 status + configure 形式仍可直接使用。 */
export interface AddonToolResourceItem {
  readonly kind: 'tool'
  /** 本组件 setup.tools.register 登记的程序名。 */
  readonly tool: string
  readonly label: AddonLocalizedText
  readonly description?: AddonLocalizedText
  readonly required?: boolean
  onState?(state: AddonToolState): void
}
```

**验证**：`test/addonApi/publicApiConsumer.ts`、`test/unit/addonTools.test.ts`、`test/unit/addonWiring.test.ts`、`test/unit/addonPageLoader.test.ts`、`test/browser/addonSettingsContext.mjs`、`test/integration/suite/addonT02Cases.ts`

### `settings-context` 宿主设置能力面（setup 上下文）

**分层**：稳定 API 面（发行状态见台账与条目说明） · **执行端**：组件宿主代码 · **引入**：#351（T02 页面入口）、#353（T04 读写）、#472（分组声明）、#590（两层显式值）

**目标**：setup 生命周期常驻的设置能力：registerPage 登记自己的设置页入口、registerDefinitions 收集可序列化定义（#472 起第二参可选组声明批——声明序即呈现序，定义 group 字段引用组键）、get / getSource 读生效值与来源（#590 起 get 快照另附两层显式值 userValues / workspaceValues，供组件按作用域层呈现）、update 按批写入指定层、clearWorkspaceOverride 清除工作区覆盖、onChanged 订阅成功保存后的变化。

语义要点：
- **坐标与数据形状**：#590 get 快照可选成员 userValues / workspaceValues（数据形状）：各层只含显式保存过的键（含定义外遗留键——存储原样不删）；workspaceValues 为 null 表无工作区。values/sources 合并口径不变，生效值不从层值推导。
- **生命周期**：普通停用后保留（已停用组件仍可配置）；故障暂停时回收组件代码——平台保留已取得的定义与值，用基础控件供修正参数后手动重试。新 setup 代次重跑时定义集与组声明一并清换。
- **错误与拒绝**：按批校验并保存，失败不虚报成功；变化事件只在持久化成功后发出。clearWorkspaceOverride 恢复继承用户默认，不是恢复出厂默认。#472 组批校验：组键重复或定义引用未声明组键整批拒绝（归因 invalid-definitions）。

签名事实源：`src/host/addons/addonRegistry.ts`

```ts
/**
 * 设置能力面（setup 生命周期常驻——普通停用后保留；技术方案 5.5 形状）。
 * T02 先立 registerPage/registerDefinitions；T04 起接入读写与事件。
 */
export interface AddonSettingsContextApi {
  /** 设置页入口登记（自身安装目录内的相对路径；越界拒绝） */
  registerPage(entry: AddonPageEntryInput): AddonRegistrationHandle
  /** 设置定义收集（可序列化定义；形状校验矩阵见 shared/addonSettings）。
   *  #472 分组：第二参为可选组声明批（声明序即呈现序），定义的 group 字段
   *  引用其组键——引用未声明组键或组键重复整批拒绝 */
  registerDefinitions(defs: readonly unknown[], groups?: readonly unknown[]): AddonRegistrationHandle
  /** 生效值与来源快照（工作区显式 > 用户默认 > 出厂默认）；#590 起附
   *  两层显式值（userValues / workspaceValues，供组件按作用域层呈现） */
  get(): AddonSettingsGetSnapshot
  /** 单键来源（未定义键为 undefined） */
  getSource(key: string): AddonSettingSource | undefined
  /** 按批校验并保存到指定层（失败不虚报；变化事件只在持久化成功后发出） */
  update(scope: 'user' | 'workspace', patch: Record<string, unknown>): Promise<AddonSettingsUpdateResult>
  /** 清除工作区对某键的覆盖（恢复继承用户默认，不是恢复出厂值） */
  clearWorkspaceOverride(key: string): Promise<AddonSettingsUpdateResult>
  /** 订阅成功保存后的变化（所属组件设置生命周期内有效） */
  onChanged(listener: (change: AddonSettingsChangeEventData) => void): AddonRegistrationHandle
}

/** 设置读取快照（settings.get() 的结果：生效值与来源，#590 起含两层显式值） */
export interface AddonSettingsGetSnapshot {
  readonly values: Readonly<Record<string, AddonSettingValue>>
  readonly sources: Readonly<Record<string, AddonSettingSource>>
  /** 用户默认层显式值（#590）——只含该层显式保存过的键，含定义外遗留键
   *  （存储原样，不因定义集删除）；键未显式保存时不在此映射中（生效值
   *  回退语义见 sources，不从本字段推导） */
  readonly userValues?: Readonly<Record<string, AddonSettingValue>>
  /** 工作区层显式值（#590）；null = 无工作区。遗留键口径同 userValues */
  readonly workspaceValues?: Readonly<Record<string, AddonSettingValue>> | null
}

/** 设置变化事件（settings.onChanged 的载荷） */
export interface AddonSettingsChangeEventData {
  readonly scope: 'user' | 'workspace'
  readonly keys: readonly string[]
}
```

**验证**：`test/unit/addonRuntimeSettings.test.ts`、`test/integration/suite/addonT04Cases.ts`、`test/browser/addonSettings.mjs`

### `settings-definitions` 可序列化设置定义与值校验

**分层**：稳定 API 面（发行状态见台账与条目说明） · **执行端**：组件宿主代码 · **引入**：#353（T04）、#473/#475（呈现形态）、#472（分组）

**目标**：设置定义可序列化：标量（boolean/number/string）、数组（重复项）与对象（字段表）一层结构；有限数、长度、枚举约束由定义描述——不存在函数校验器形态。string 定义可声明呈现层形态：enumLabels 枚举档位标签（直值或多语言映射）与 multiline 多行文本（#473/#475）。#472 分组（引用式）：定义可选 group 字段引用组键，组元数据（title/description 为 AddonLocalizedText）经注册载荷声明一次、声明序即呈现序；组键组件内唯一、引用未声明组键整批拒绝。

语义要点：
- **错误与拒绝**：定义升级后存量漂移：显式值非法视为该层未设置（跳过继续下层，不从存储删除——定义回退后自动恢复生效）。数组/对象一层硬边界：项与字段必须是标量。#472 组批校验：组声明形状非法或键重复、定义引用未声明组键——整批拒绝。
- **呈现形态**：enumLabels 与 multiline 仅作用设置页呈现（#473/#475）：标签缺失回退渲染枚举值本身，标签选值随页面语言切换；multiline 渲染 textarea、换行符参与持久化值；持久化值与值校验口径不变。数组 string 自由文本项支持批量粘贴拆分（逐行 trim、去空行、maxLength 截断，enum/number/boolean 项不适用）。#472 分组呈现：组标题按当前语言选值、组容器按声明序，未分组定义与功能开关行恒居首容器；组声明随 addons.settingsState 既有链路透传；定义级与组级条目进全局搜索（object 字段级不进），定位键 addon:<组件 ID>/def:<定义键> 与 addon:<组件 ID>/group:<组键>。

签名事实源：`src/shared/addonSettings.ts`

```ts
/** 组件设置定义（settings.registerDefinitions 的元素形状） */
export type AddonSettingDefinition =
  | (AddonSettingDefinitionBase & { type: 'boolean'; default: boolean })
  | (AddonSettingDefinitionBase & { type: 'number'; min?: number; max?: number; default: number })
  | (AddonSettingDefinitionBase & {
    type: 'string'
    maxLength?: number
    enum?: readonly string[]
    /** 枚举档位显示标签（#473，仅呈现层）：键 = enum 值、值 = 直值或多语言
     *  映射；缺失键/缺失整个字段回退渲染枚举值本身。不参与值校验 */
    enumLabels?: Readonly<Record<string, AddonLocalizedText>>
    /** 多行形态声明（#475，仅呈现层）：true 时设置页渲染 textarea，换行符
     *  参与持久化值；缺省/false 保持单行。仅自由文本适用——enum 定义
     *  （档位下拉）拒绝与本声明组合（形状自洽，拼错早失败）。不引入内容校验 */
    multiline?: boolean
    default: string
  })
  | (AddonSettingDefinitionBase & {
    type: 'array'
    /** 重复项约束（一层：只描述标量） */
    items: AddonScalarItemSpec
    default: readonly AddonSettingScalarValue[]
    minItems?: number
    maxItems?: number
  })
  | (AddonSettingDefinitionBase & {
    type: 'object'
    /** 字段表（字段控件的数据源；字段键唯一） */
    fields: ReadonlyArray<AddonSettingDefinitionBase & AddonScalarItemSpec & { default: AddonSettingScalarValue }>
    /** 对象出厂值（缺省按字段 default 组装；显式给出时须逐字段合法且恰好覆盖字段集） */
    default?: Readonly<Record<string, AddonSettingScalarValue>>
  })

/** 组件设置值：标量 / 标量数组 / 字段为标量的对象（一层结构硬边界） */
export type AddonSettingValue =
  | AddonSettingScalarValue
  | readonly AddonSettingScalarValue[]
  | { readonly [field: string]: AddonSettingScalarValue }

/** 标量项约束（数组 items 与对象字段共用形状；无嵌套） */
export type AddonScalarItemSpec =
  | { kind: 'boolean' }
  | { kind: 'number'; min?: number; max?: number }
  | { kind: 'string'; maxLength?: number; enum?: readonly string[] }

/** 枚举档位显示标签的多语言形态（#473）：直值或「语言代码→文本」映射，
 *  选值语义见 localizedText.ts（与 #464 行为名多语言惯例同构） */
export type AddonLocalizedText = LocalizedText

/**
 * 设置分组声明（#472 引用式分组）：组元数据随注册载荷声明一次，定义以
 * `group` 组键引用。组序 = 声明序；组键组件内唯一；title/description
 * 直值或多语言映射（AddonLocalizedText，与 #464/#473 惯例同构）。
 */
export interface AddonSettingGroup {
  /** 组键（组件内唯一、非空；定义 group 字段引用此键） */
  key: string
  /** 组标题 */
  title: AddonLocalizedText
  /** 可选组说明（组卡片内首行说明色呈现） */
  description?: AddonLocalizedText
}

/** 分组声明的搜索摘要条目（#472 定义级：进全局搜索索引的轻量形状） */
export interface AddonSettingSearchEntry {
  key: string
  title: string
  description?: string
}

/** 全组件设置搜索索引（#472：addons.state 携带，webview 据此建全局搜索条目） */
export interface AddonSettingsSearchIndex {
  /** 定义摘要（注册序；object 字段级不进——定义级即止） */
  definitions: readonly AddonSettingSearchEntry[]
  /** 组声明（声明序；搜索只匹配组标题，description 仅随载荷透传） */
  groups?: readonly AddonSettingGroup[]
}

/** 设置定义形状校验（必需字段与约束自洽；多余字段忽略——组件升级新增元数据不炸老平台） */
export function isAddonSettingDefinition(value: unknown): value is AddonSettingDefinition {
  if (!isRecord(value) || typeof value.type !== 'string') return false
  if (!definitionBaseValid(value)) return false
  switch (value.type) {
    case 'boolean':
      return typeof value.default === 'boolean'
    case 'number':
      return isNumberSpec({ kind: 'number', min: value.min, max: value.max }) &&
        isFiniteNumber(value.default) &&
        addonScalarValueMatchesSpec(value.default, {
          kind: 'number',
          ...(value.min !== undefined ? { min: value.min as number } : {}),
          ...(value.max !== undefined ? { max: value.max as number } : {}),
        })
    case 'string':
      return isStringSpec({ kind: 'string', maxLength: value.maxLength, enum: value.enum }) &&
        isEnumLabelsValid(value.enumLabels, value.enum as readonly string[] | undefined) &&
        (value.multiline === undefined || typeof value.multiline === 'boolean') &&
        // enum（档位下拉）与 multiline（自由文本多行）语义互斥——组合即拒绝
        !(value.multiline !== undefined && value.enum !== undefined) &&
        typeof value.default === 'string' &&
        addonScalarValueMatchesSpec(value.default, {
          kind: 'string',
          ...(value.maxLength !== undefined ? { maxLength: value.maxLength as number } : {}),
          ...(value.enum !== undefined ? { enum: value.enum as readonly string[] } : {}),
        })
    case 'array': {
      if (!isAddonScalarItemSpec(value.items)) return false
      if (!Array.isArray(value.default)) return false
      if (value.minItems !== undefined && !isFiniteNumber(value.minItems)) return false
      if (value.maxItems !== undefined && !isFiniteNumber(value.maxItems)) return false
      if (value.minItems !== undefined && value.maxItems !== undefined && (value.minItems as number) > (value.maxItems as number)) {
        return false
      }
      const items = value.items as AddonScalarItemSpec
      if (value.minItems !== undefined && value.default.length < (value.minItems as number)) return false
      if (value.maxItems !== undefined && value.default.length > (value.maxItems as number)) return false
      return value.default.every((entry) => addonScalarValueMatchesSpec(entry, items))
    }
    case 'object': {
      if (!Array.isArray(value.fields) || value.fields.length === 0) return false
      const seenKeys = new Set<string>()
      for (const field of value.fields) {
        if (!isRecord(field)) return false
        // 先取 base 字段（isRecord 收窄下可访问），再做标量项形状判定
        const fieldKey = field.key as string
        const fieldDefault = field.default
        if (!definitionBaseValid(field)) return false
        if (!isAddonScalarItemSpec(field)) return false
        if (seenKeys.has(fieldKey)) return false
        seenKeys.add(fieldKey)
        if (!addonScalarValueMatchesSpec(fieldDefault, field as AddonScalarItemSpec)) return false
      }
      if (value.default === undefined) return true
      if (!isRecord(value.default)) return false
      const objectDefault = value.default as Record<string, unknown>
      const fieldKeys = new Set(value.fields.map((field) => (field as Record<string, unknown>).key as string))
      const defaultKeys = Object.keys(objectDefault)
      if (defaultKeys.length !== fieldKeys.size || !defaultKeys.every((key) => fieldKeys.has(key))) return false
      return value.fields.every((field) => {
        const record = field as Record<string, unknown>
        return addonScalarValueMatchesSpec(objectDefault[record.key as string], field as AddonScalarItemSpec)
      })
    }
    default:
      return false
  }
}

/**
 * 分组声明形状守卫（#472）：key 非空字符串；title 经多语言文本守卫；
 * description 可选、同守卫。组键唯一性与定义引用合法性由服务层注册批
 * 校验（单条声明无全集上下文）。
 */
export function isAddonSettingGroupDeclaration(value: unknown): value is AddonSettingGroup {
  if (!isRecord(value)) return false
  if (!(typeof value.key === 'string' && value.key.length > 0)) return false
  if (!isUsableLocalizedText(value.title)) return false
  if (value.description !== undefined && !isUsableLocalizedText(value.description)) return false
  return true
}

/** 搜索摘要条目形状守卫（#472）：key/title 非空字符串、description 可选——
 *  协议侧 addons.state 载荷校验与类型同一口径（不另建手写分支） */
export function isAddonSettingSearchEntry(value: unknown): value is AddonSettingSearchEntry {
  if (!isRecord(value)) return false
  if (!(typeof value.key === 'string' && value.key.length > 0)) return false
  if (!(typeof value.title === 'string' && value.title.length > 0)) return false
  if (value.description !== undefined && typeof value.description !== 'string') return false
  return true
}

/** 值是否满足定义（数组/对象为一层结构：项与字段值必须是标量） */
export function addonSettingValueMatches(def: AddonSettingDefinition, value: unknown): boolean {
  switch (def.type) {
    case 'boolean':
      return typeof value === 'boolean'
    case 'number':
      return addonScalarValueMatchesSpec(value, { kind: 'number', ...(def.min !== undefined ? { min: def.min } : {}), ...(def.max !== undefined ? { max: def.max } : {}) })
    case 'string':
      return addonScalarValueMatchesSpec(value, {
        kind: 'string',
        ...(def.maxLength !== undefined ? { maxLength: def.maxLength } : {}),
        ...(def.enum !== undefined ? { enum: def.enum } : {}),
      })
    case 'array': {
      if (!Array.isArray(value)) return false
      if (def.minItems !== undefined && value.length < def.minItems) return false
      if (def.maxItems !== undefined && value.length > def.maxItems) return false
      return value.every((entry) => addonScalarValueMatchesSpec(entry, def.items))
    }
    case 'object': {
      if (!isRecord(value)) return false
      const fieldKeys = new Set(def.fields.map((field) => field.key))
      const valueKeys = Object.keys(value)
      if (valueKeys.length !== fieldKeys.size || !valueKeys.every((key) => fieldKeys.has(key))) return false
      return def.fields.every((field) => addonScalarValueMatchesSpec(value[field.key], field))
    }
  }
}
```

**验证**：`test/unit/addonSettings.test.ts`、`test/unit/addonSettingsArea.test.ts`、`test/unit/addonSettingsService.test.ts`

### `settings-scope` 作用范围解析与存储

**分层**：稳定 API 面（发行状态见台账与条目说明） · **执行端**：组件宿主代码 · **引入**：#353（T04）

**目标**：生效值解析：工作区显式 > 用户默认显式 > 出厂默认；两层存储同构（globalState / workspaceState），结构 version 1 冻结。

语义要点：
- **生命周期**：解析 fail-safe：version 未知或形态不符整层回 null（宁回默认值，不写回、不删除用户数据）；跨窗口不做实时推送，读取以新构造对账（1.82.3 Memento 无变更事件）。

签名事实源：`src/shared/addonSettings.ts`

```ts
/** 生效值来源（规格 5.4：区分出厂默认、用户默认与工作区覆盖） */
export type AddonSettingSource = 'default' | 'user' | 'workspace'

/**
 * 作用范围解析：工作区显式合法值 > 用户默认显式合法值 > 出厂默认。
 * 显式值非法（定义升级后存量漂移）视为该层未设置——跳过继续下层，
 * 不从存储删除（存储原值保留，定义回退后自动恢复生效）。
 */
export function resolveAddonSettingLayer(
  def: AddonSettingDefinition,
  userValue: unknown,
  workspaceValue: unknown,
): { value: AddonSettingValue; source: AddonSettingSource } {
  if (workspaceValue !== undefined && addonSettingValueMatches(def, workspaceValue)) {
    return { value: workspaceValue as AddonSettingValue, source: 'workspace' }
  }
  if (userValue !== undefined && addonSettingValueMatches(def, userValue)) {
    return { value: userValue as AddonSettingValue, source: 'user' }
  }
  return { value: addonSettingDefault(def), source: 'default' }
}

/** 持久层结构：两层同构（user = globalState / workspace = workspaceState） */
export interface AddonSettingsStoreV1 {
  readonly version: typeof ADDON_SETTINGS_STORE_VERSION
  readonly values: Readonly<Record<string, Readonly<Record<string, AddonSettingValue>>>>
}

/** 序列化整层存储（写入持久层的唯一形态） */
export function serializeAddonSettingsStore(values: Record<string, Record<string, AddonSettingValue>>): AddonSettingsStoreV1 {
  return { version: ADDON_SETTINGS_STORE_VERSION, values }
}

/**
 * 解析整层存储（fail-safe）：version 未知、形态不符或任何键的值形态非法
 * → 整层回 null（调用方按空层处理，不写回、不删除用户数据）。
 * version 1 为首个格式，无存量迁移；未来 v2 起在此按旧版逐级转换。
 */
export function parseAddonSettingsStore(raw: unknown): Record<string, Record<string, AddonSettingValue>> | null {
  if (!isRecord(raw) || raw.version !== ADDON_SETTINGS_STORE_VERSION || !isRecord(raw.values)) {
    return null
  }
  const values: Record<string, Record<string, AddonSettingValue>> = {}
  for (const [addonId, layer] of Object.entries(raw.values)) {
    if (!isRecord(layer)) return null
    const perAddon: Record<string, AddonSettingValue> = {}
    for (const [key, value] of Object.entries(layer)) {
      if (!isAddonSettingStoredValue(value)) return null
      perAddon[key] = value
    }
    values[addonId] = perAddon
  }
  return values
}
```

**验证**：`test/unit/addonSettings.test.ts`、`test/unit/addonSettingsService.test.ts`

## 5. 渲染提供者

**能力范围**：代码块渲染候选登记、确定性选择与自动接管

### `callouts-register` 登记 Callout 类型与默认外观

**分层**：稳定 API 面（发行状态见台账与条目说明） · **执行端**：组件宿主代码 · **引入**：#862（开发中）

**目标**：在 enable 上下文调用 callouts.register 声明一种类型，不要求编辑器页面、渲染器或联想。组件身份由宿主注入。兼容旧宿主时先检测可选的 callouts。

语义要点：
- **适用模式**：实时预览与阅读模式按原标识或别名显示，切换来源与组件启停不改 Markdown。默认颜色支持十六进制、RGB 三元组或 var(--变量名)，图标沿用随包 Lucide 集合和显示时净化的 SVG；主题和 CSS 片段可覆盖。
- **生命周期**：成功句柄 dispose 只撤回自身且可重复调用。组件停用、故障或代次结束撤回其全部类型，恢复时重新登记。无联想开关依赖。
- **错误与拒绝**：invalid-declaration（字段、标识、颜色或图标声明无效）、reserved-name（抢占内置类型或别名）、duplicate-id（同组件重复）、alias-conflict（与另一类型的规范名或别名相撞）、released（运行代次结束）。拒绝不装配、不自动暂停组件。
- **自动规则**：标识与别名仅限 ASCII 字母、数字、下划线或连字符，去掉两端空白后转小写。跨组件同名按规范标识合并，首次发现按稳定组件 ID 升序选取，后来安装的组件不抢占原来源。全部撤回时保留原标识并回落 note 外观。

签名事实源：`src/shared/addonCallouts.ts`

```ts
export interface AddonCalloutsFacet {
  register(declaration: AddonCalloutDeclaration): AddonCalloutRegistration
}

export interface AddonCalloutDeclaration {
  readonly id: string
  /** 十六进制 CSS 色、0–255 RGB 三元组或 var(--变量名)。 */
  readonly color: string
  /** 随包 Lucide 标识或 SVG 字符串（在显示处净化）。 */
  readonly icon: string
  readonly aliases?: readonly string[]
  readonly nameZh?: string
}

export type AddonCalloutRegistration =
  | { readonly ok: true; dispose(): void }
  | { readonly ok: false; readonly reason: 'invalid-declaration' | 'reserved-name' | 'duplicate-id' | 'alias-conflict' | 'released' }
```

**验证**：`test/addonApi/publicApiConsumer.ts`、`test/unit/addonRuntime.test.ts`、`test/unit/protocol.test.ts`、`test/browser/calloutIcon.mjs`、`test/integration/addonFixtures/addon-ok/extension.js`、`test/integration/suite/cases.ts`

### `renderer-aliases` 按提供者匹配大小写与热更新别名

**分层**：稳定 API 面（发行状态见台账与条目说明） · **执行端**：编辑器页 · **引入**：#800（API 1.9.0）

**目标**：sdk.renderers.register 可用 aliases 扩展语言标记，用 caseInsensitive: true 让本提供者忽略大小写。两项均可省略或单独使用。回调接收去掉两端空白的围栏原拼写。取图与来源校验遵循相同选择。

语义要点：
- **适用模式**：实时预览、阅读及其中的引用视图按提供者声明的 modes 分派。默认区分大小写，始终匹配完整标记，不截取首词。
- **生命周期**：检测句柄上的 updateAliases，传入全部新别名或 [] 清空。返回 true 表示本页接受声明，生效以宿主选择为准。失去接管的挂载与来源失效；重加别名沿用首选。dispose 幂等，旧句柄不影响同 ID 的新注册。
- **错误与拒绝**：languages 与 aliases 合计最多 32 项，每项非空且最多 64 个 UTF-16 码元。别名不得与语言或其他别名重复，按 trim 后原文或 toLowerCase() 比较。无效更新或失效句柄返回 false，不撤销原声明。无效注册仍返回空操作句柄。
- **自动规则**：所有别名共用同一提供者身份和发现批次。先按实际拼写应用原有首选；其余拼写只继承选择忽略大小写的提供者的首选。未选中时仍按原默认序竞争。内置 Mermaid、旧提供者和主题声明不扩大匹配范围。

签名事实源：`src/shared/addonRenderers.ts`

```ts
/** 一个提供者只有一个注册句柄；更新不替换提供者、回调或发现批次。 */
export interface AddonRendererHandle {
  /** 全量替换别名（[] 清空）。本页声明非法或句柄失效时返回 false，保留原声明。 */
  updateAliases?(aliases: readonly string[]): boolean
  dispose(): void
}
```

**验证**：`test/addonApi/publicApiConsumer.ts`、`test/unit/addonRendererService.test.ts`、`test/unit/addonRenderersWeb.test.ts`、`test/unit/addonRendererTakeover.test.ts`、`test/integration/renderSourceProbe/referenceEditor.mjs`、`test/integration/renderSourceProbe/suite.mjs`

### `renderer-execution` 按来源和程序授权的受控执行

**分层**：稳定 API 面（发行状态见台账与条目说明） · **执行端**：组件宿主代码、编辑器页 · **引入**：#802（API 1.9.0）

**目标**：宿主 setup.tools.register 的可选第二参数固定程序参数与安装清单。选择 usesSource 的编辑器提供者通过 sdk.renderers.execution 查询或运行，只传程序名、本轮输入及预期输出。

语义要点：
- **适用模式**：可用路径和读取授权都不等于执行权。query 和不带 event 的 run 不弹窗；本次挂载内的真实点击或确认键可发起整链申请，每个缺权程序单独确认。受限模式不执行。
- **坐标与数据形状**：输入文件名相对于本次私有工作目录；reference 按实际笔记静默读取。每一步在干净目录运行，只交接初始输入与指名的产物。最多 8 步，输入和总输出各限 12,000,000 字节。
- **生命周期**：授权区分执行机、组件、来源和程序身份。仅本次不存储；换代、释放、撤权会取消在途任务并使旧结果失效。程序、参数、安装清单或文件身份改变须重新授权。
- **错误与拒绝**：失败返回状态、相应步骤或引用以及已完成的诊断。隔离不可用不裸跑，超时和取消不伪造程序退出码；无配置、无权、失败或缺少产物应保留源码。
- **自动规则**：整链有持久执行许可时 query 和 run 的成功结果可含 engineKey。只作程序版本分区，不能代替授权。复用前按实际调用顺序重新查询并核实输入；仅本次、分区缺失或不符均不能复用。宿主也可通过 setup.tools.registerDynamic 固定参数和基础文件，按已核验的程序路径返回额外相对安装文件。保存和检查时刷新。合并后统一校验、授权和隔离；生成失败不得按空清单运行。

签名事实源：`src/shared/rendererExecution.ts`

```ts
/** 由组件宿主在 setup 时固定。不从工作区设置、围栏或页面接收命令行。 */
export interface AddonProgramProfile {
  readonly args: readonly string[]
  /** 相对于程序目录的安装文件白名单，使用 /。最多上行两级，不能越过安装根。 */
  readonly runtime?: readonly string[]
  /** 工具自有的搜索路径变量。值相对于私有安装副本根，. 表示副本根；不能改系统环境。 */
  readonly runtimePaths?: Readonly<Record<string, readonly string[]>>
  /** 仅 Windows：兼容会枚举程序所在盘符各级祖先的工具。临时别名由宿主分配。 */
  readonly windowsRuntimeAlias?: true
}

export type AddonExecutionInput = { readonly name: string } & (
  | { readonly text: string }
  | { readonly bytes: Uint8Array }
  | { readonly reference: string }
)

export interface AddonExecutionStep {
  /** setup.tools.register 登记的名称，不是路径。 */
  readonly tool: string
  /** 本步允许交给后续工具及调用者的顶层文件。 */
  readonly outputs: readonly string[]
}

export interface AddonExecutionJob {
  /** 初始输入供各步骤共用。reference 仍按来源和读取授权逐项核验。 */
  readonly inputs: readonly AddonExecutionInput[]
  readonly steps: readonly AddonExecutionStep[]
  /** 每个程序的时限，默认 30 秒，上限 60 秒。 */
  readonly timeoutMs?: number
}

export type AddonExecutionFailure = AddonReferenceFailure | 'restricted' | 'unconfigured' | 'unavailable'
  | 'timeout' | 'cancelled' | 'error' | 'limit' | 'missing-output'

/** engineKey 是已获持久授权的程序链分区。缓存命中前仍须重新查询，并验证全部文件依赖。 */
export type AddonExecutionQuery = { status: 'allowed'; engineKey?: string } | { status: AddonExecutionFailure; tool?: string }

export interface AddonExecutionDiagnostic {
  tool: string
  exitCode?: number
  stdout: string
  stderr: string
}

export type AddonExecutionResult = { diagnostics: readonly AddonExecutionDiagnostic[] } & (
  | { status: 'ok'; outputs: readonly { name: string; bytes: Uint8Array }[]; engineKey?: string }
  | { status: AddonExecutionFailure; tool?: string; reference?: string }
)

export interface AddonRendererExecution {
  /** 静默检查各程序的路径、身份与已有授权，不启动程序。 */
  query(source: AddonRendererSource, tools: readonly string[]): Promise<AddonExecutionQuery>
  /** 不给 event 则始终静默。申请须在当前挂载内的可信点击/确认键回调中同步发起。 */
  run(source: AddonRendererSource, job: AddonExecutionJob, options?: {
    event?: Event; signal?: AbortSignal
  }): Promise<AddonExecutionResult>
}
```

**验证**：`test/addonApi/publicApiConsumer.ts`、`test/unit/rendererExecution.test.ts`、`test/unit/addonTools.test.ts`、`test/unit/rendererSources.test.ts`、`test/integration/rendererSandbox.mjs`、`test/integration/renderSourceProbe/referenceEditor.mjs`、`test/browser/addonRendererTakeover.mjs`

### `renderer-references` 以围栏实际来源读取文件

**分层**：稳定 API 面（发行状态见台账与条目说明） · **执行端**：编辑器页 · **引入**：#796（API 1.9.0）

**目标**：使用 sdk.renderers.references 按本次围栏的真实来源访问文件。组件无需提交文档路径、执行宿主或使用方身份。

语义要点：
- **适用模式**：提供者选择 usesSource: true 后，编辑器内的 mount/refresh 和 exportSvg 第三个参数可含 source。未选择时照旧调用。A 引用 B 时以 B 为来源，弹窗和单图操作同样沿用打开处。
- **生命周期**：传入平台签发的原对象，每次挂载或取图的来源独立。仅 Live 正文挂载可跨文档版本延续：围栏外编辑后，原挂点仍在、版本连续且同一围栏的语言和源码未变时，在途结果仍可交付，依赖订阅保留。阅读、弹窗和单图取图仍按原版本快照校验。围栏改写、挂载释放、组件换代或撤权后丢弃旧结果，用 onDidInvalidate 清理关联资源。
- **错误与拒绝**：query 和 read 不弹窗。相对路径从来源目录起算，工作区外笔记默认只读本目录及子目录。相对和绝对路径越界时均需授权；request 只接受挂载内的真实主动操作，宿主确认后读一次或按所选范围记住。单次最多 12,000,000 字节。无来源、过期、未授权、拒绝、未找到、不可访问和超限分别返回状态。

签名事实源：`src/shared/rendererReferences.ts`

```ts
/** 平台签发的围栏实例句柄。仅原对象可用；不序列化、不可跨组件或跨挂载复用。 */
export interface AddonRendererSource {
  /** 本次挂载或取图的局部标识，不是可长期复用的缓存键。 */
  readonly id: string
}

/** 引用为执行宿主路径原文，不接受 URL。宿主确定来源、组件和可用范围。 */
export interface AddonRendererReferences {
  /** 静默检查；缺少越界授权时不探测目标。 */
  query(source: AddonRendererSource, reference: string): Promise<AddonReferenceQuery>
  /** 只用现有授权读取，不弹窗。 */
  read(source: AddonRendererSource, reference: string): Promise<AddonReferenceRead>
  /** 仅从本次挂载内的可信点击或确认按键同步调用。宿主确认后读取本次内容。 */
  request(source: AddonRendererSource, reference: string, event: Event): Promise<AddonReferenceRead>
  /** 挂载退场、换代或撤权时失效。失效后不可再复用已缓存的结果。 */
  onDidInvalidate(source: AddonRendererSource, listener: () => void): { dispose(): void }
  /** 在挂载中成功读取后，按引用原文订阅一项可持续访问的依赖。退场自动释放。 */
  watch?(source: AddonRendererSource, reference: string, listener: (change: AddonRendererDependencyChange) => void): { dispose(): void }
  /** 同一执行宿主、组件和来源笔记的稳定缓存分区。无有效来源返回 undefined；分区不代表读取许可。 */
  cachePartition?(source: AddonRendererSource): Promise<string | undefined>
}

export type AddonReferenceQuery = { status: 'allowed' } | { status: AddonReferenceFailure }

export type AddonReferenceRead = { status: 'allowed'; bytes: Uint8Array } | { status: AddonReferenceFailure }

/** 查询与读取共用的状态；只有已核准的读取能返回文件内容。 */
export type AddonReferenceFailure =
  | 'no-source' | 'expired' | 'permission-required' | 'denied' | 'not-found' | 'inaccessible' | 'too-large'
```

**验证**：`test/unit/rendererSources.test.ts`、`test/unit/rendererReferences.test.ts`、`test/browser/addonRendererTakeover.mjs`、`test/integration/renderSourceProbe/referenceEditor.mjs`、`test/integration/renderSourceProbe/suite.mjs`

### `renderer-dependencies` 订阅已读依赖与区分缓存来源

**分层**：稳定 API 面（发行状态见台账与条目说明） · **执行端**：编辑器页 · **引入**：#804（API 1.9.0）

**目标**：sdk.renderers.references 增加可选 watch 和 cachePartition。按实际来源隔离缓存，只通知本次挂载主动订阅的已读文件。

语义要点：
- **适用模式**：在 live 或 reading 挂载内成功读取后，将原 source 和引用原文传给 watch。取图快照不订阅。cachePartition 可用于挂载和取图，返回按执行宿主、组件、来源笔记区分的不透明分区，重开同一笔记仍可复用；无有效来源时返回 undefined。它不是访问凭据，命中仍须复核权限、内容和依赖。
- **生命周期**：屏外先以 visible: false 通知失效，回到视口以 visible: true 补送最新状态。组件应取消过期任务，只对可见且有权的结果重绘。dispose 解除单项订阅；编辑显形、退场、换代和撤权沿用来源失效，自动释放。
- **错误与拒绝**：变更或恢复可读为 changed，明确删除为 deleted，暂不可读或路径复核失败为 inaccessible。未读、仅查询、未获准或仅本次读取不建立订阅，不主动申请授权。

签名事实源：`src/shared/rendererReferences.ts`

```ts
/** 屏外先作废结果；回到视口时以 visible: true 补送最近一次状态。恢复可读也属于 changed。 */
export interface AddonRendererDependencyChange {
  readonly kind: 'changed' | 'deleted' | 'inaccessible'
  readonly visible: boolean
}
```

**验证**：`test/addonApi/publicApiConsumer.ts`、`test/unit/rendererReferences.test.ts`、`test/unit/rendererSources.test.ts`、`test/integration/renderSourceProbe/referenceEditor.mjs`、`test/integration/renderSourceProbe/suite.mjs`

### `renderers-register` 渲染提供者注册

**分层**：稳定 API 面（发行状态见台账与条目说明） · **执行端**：编辑器页 · **引入**：#358（T09）

**目标**：为一个或多个代码块语言提供渲染候选（可替代内置，含 Mermaid）：可序列化声明上报宿主参与确定性选择，mount/refresh/release 回调留本页执行；可选登记图形导出（exportSvg——弹窗与导出链路共用）。

语义要点：
- **适用模式**：live / reading 非空子集；组件未支持的模式不会收到调用（模式资格筛选在挂载之前完成）。
- **生命周期**：生效表广播回来后才承担挂载（顺序由宿主决定，不靠脚本装载竞速）；接管切换、容器退场、停用或故障时 release（重复无害）；平台保证容器不跨生效代次复用——旧代次容器退场即与组件代码无关。
- **错误与拒绝**：声明非法或代次已终结时拒绝（返回 no-op 句柄，不构成组件故障）。
- **自动规则**：选择 usesSource 的 Live 挂载和刷新可提供 revealLine(line, event)。真实手势同步定位到本次围栏正文第 line 行，从 1 起算；过期、挂点不符或越界时返回 false。阅读、取图与释放不提供。

签名事实源：`src/shared/addonRenderers.ts`

```ts
/** SDK renderers 面（仅编辑器页提供）：登记提供者，返回释放句柄 */
export interface AddonRenderersFacet {
  /** 以平台提供的围栏来源查询、读取或主动请求外部文件。 */
  readonly references?: AddonRendererReferences
  /** 按当前来源申请或使用已登记程序的执行权。 */
  readonly execution?: AddonRendererExecution
  /** 声明非法或代次已终结时拒绝（no-op 句柄；不构成组件故障） */
  register(spec: AddonRendererRegistration): AddonRendererHandle
}

/**
 * 组件页面代码注册渲染提供者的完整形状（技术方案 5.3「renderers.register」
 * 的候选草案）。回调留在 webview 内执行——桥只把可序列化声明
 * （AddonRendererProviderInfo）上报宿主参与选择；宿主的生效表广播回来后
 * 才对挂载生效（顺序由宿主决定，不靠脚本装载竞速）。
 */
export interface AddonRendererRegistration extends AddonRendererProviderInfo {
  /** 选择接收来源句柄。旧提供者的挂载上下文与取图参数保持原样。 */
  usesSource?: true
  /** 容器内挂载（同步入口；异步装载由组件自行管理，结果只进本容器——
   *  平台保证容器不跨生效代次复用，旧代次容器退场即与组件代码无关） */
  mount(container: HTMLElement, code: string, ctx: AddonRendererMountContext): void
  /** 就地刷新（热切换重派发等；缺省走 release + mount） */
  refresh?(container: HTMLElement, code: string, ctx: AddonRendererMountContext): void
  /** 释放（接管切换、容器退场、停用或故障；重复释放无害） */
  release?(container: HTMLElement, ctx: AddonRendererMountContext): void
  /** 取导出 SVG 字符串（exportFormats 含 'svg' 时必须提供；弹窗与导出共用） */
  exportSvg?(code: string, language: string, context?: AddonRendererMountContext): Promise<string>
}

/** 组件页面代码注册的提供者声明（可序列化部分——上报宿主参与选择） */
export interface AddonRendererProviderInfo {
  /** 局部稳定 ID（非空；与组件 ID 组成持久提供者身份，不以显示名作存储键） */
  rendererId: string
  /** 用户可读名称（必填——对齐行为注册「名称必填」约定） */
  label: string
  /** 支持语言（默认 trim 后 info 全等、大小写敏感） */
  languages: readonly string[]
  /** 同一提供者的额外语言标记；与 languages 合计最多 32 项。 */
  aliases?: readonly string[]
  /** 仅此提供者对语言和别名按 trim().toLowerCase() 全等匹配。 */
  caseInsensitive?: boolean
  /** 支持模式（非空子集；未支持的模式不调用其入口） */
  modes: readonly AddonRendererMode[]
  /** 图形导出能力（弹窗/导出链路的降级依据） */
  exportFormats: readonly AddonRendererExportFormat[]
}

/** 渲染挂载上下文（mount/refresh/release 回调入参；页面端执行） */
export interface AddonRendererMountContext {
  /** 仅在真实来源可绑定时提供；释放后失效。 */
  readonly source?: AddonRendererSource
  /** 选择 usesSource 的 Live 挂载/刷新：在本容器的真实手势中定位到围栏正文第 line 行（从 1 开始）。 */
  revealLine?(line: number, event: Event): boolean
  language: string
  /** 目标视图模式（组件未支持的模式不会收到调用） */
  mode: AddonRendererMode
}

/** 宿主侧已知候选（声明 + 归属组件） */
export interface AddonRendererCandidate extends AddonRendererProviderInfo {
  addonId: string
  /** 稳定提供者 ID：`${addonId}/${rendererId}` */
  providerId: string
}
```

**验证**：`test/unit/addonRenderers.test.ts`、`test/unit/addonRenderersWeb.test.ts`、`test/integration/suite/addonT09Cases.ts`、`test/addonApi/publicApiConsumer.ts`、`test/unit/rendererSources.test.ts`

### `renderer-selection` 确定性选择、自动接管与首选恢复

**分层**：稳定 API 面（发行状态见台账与条目说明） · **执行端**：组件宿主代码 · **引入**：#358（T09）、#546（T07 主题例外）

**目标**：选择单位是提供者、挂载单位是某视图中的某个代码块。默认序按（发现批次升序, providerId 升序）取末位生效（内置视作批次 0）；用户显式首选优先且不可用时按默认序回退（首选记录不清除）。#546 起主题关联提供者例外：不参与默认序与按语言首选，仅主题单选选中且可用时对其声明语言生效（RendererThemeSelectionContext 注入）。

语义要点：
- **自动规则**：新安装、兼容且已启用组件成功接入后自动替换所支持语言的现有显示（含内置）——不要求用户先选择渲染器；重启、重复注册与普通升级不当作新安装（批次一经记录不改写）。用户正常停用或整组件故障降级停用后内置接管（无图形内置则普通代码块，首选保留）；组件仍运行而渲染有 bug 时不自动接管、不承诺识别或修复；手动恢复成功后按原选择显示，旧异步结果不得重新挂载。主题例外（#546/ADR-0017）：主题关联提供者不走自动接管（安装只新增候选不切换），不能经按语言显式首选绕过主题单选；仅当前选中主题的提供者（activeThemeProviderId）对其声明语言生效（source=user），不可用时回默认序且主题首选保留、内置 default 承接显示。

签名事实源：`src/shared/addonRenderers.ts`

```ts
/** 内置提供者稳定 ID（始终可用；对内置图形语言即 graphicRenderers 注册表） */
export const BUILTIN_RENDERER_PROVIDER_ID = 'builtin'

/** 选择输入（纯函数：候选、可用性谓词、内置语言、首选与批次；#546 起含主题例外上下文） */
export interface RendererSelectionInput {
  candidates: readonly AddonRendererCandidate[]
  isAvailable: (candidate: AddonRendererCandidate) => boolean
  /** 内置图形语言（graphicRenderers 注册表键集） */
  builtinLanguages: readonly string[]
  preferred: Readonly<Record<string, string>>
  batches: Readonly<Record<string, number>>
  /** #546 T07 主题例外（缺省无主题语义——普通渲染器行为不变） */
  theme?: RendererThemeSelectionContext
}

/**
 * #546 T07 主题例外输入（ADR-0017）：themedProviderIds = 主题关联的提供
 * 者集（目录注入）——这些提供者不参与自动接管，也不接受 renderer 按语
 * 言显式首选（不能经一般渲染候选路径绕过主题单选）；activeThemeProvider
 * Id = 当前选中且可用的主题提供者——仅它对所声明语言生效（source='user'，
 * 主题单选的投影）；unavailableThemeLanguages = 已选主题失效前已知的
 * 声明语言，仅这些语言回落内置（无内置则普通代码块）。未声明语言与未知
 * 首选的语言范围继续一般规则。
 */
export interface RendererThemeSelectionContext {
  themedProviderIds: ReadonlySet<string>
  activeThemeProviderId?: string
  activeThemeLanguages?: readonly string[]
  unavailableThemeLanguages?: readonly string[]
}

/** 单语言选择结果（effective='none' = 无可用提供者且非内置语言 → 普通代码块） */
export interface AddonRendererLanguageSelection {
  language: string
  effective: string
  /** 生效来源：'user' = 用户显式首选且当前可用；'auto' = 确定性默认序 */
  source: 'user' | 'auto'
}

/**
 * 确定性生效提供者选择（纯函数；技术方案 5.3 默认序 + 用户首选 + #546
 * T07 主题例外）：
 * - 每语言候选 = 可用附加组件候选 + 内置（仅内置图形语言）；
 * - 默认序：按 (批次升序, providerId 升序) 排列取末位生效——内置批次视作
 *   0（新安装默认接管内置语言）、同批末位 = 稳定 ID 最大者、新批次覆盖旧；
 * - 用户首选优先：首选提供者当前可用（含显式选内置）即生效且 source='user'；
 *   不可用则按默认序回退（source='auto'），首选记录不在此清除（Q30 恢复）；
 * - 主题例外（theme 输入在场）：主题关联提供者整体退出默认序与用户首选
 *   路径（安装只新增候选不切换）；仅 activeThemeProviderId（主题单选选中
 *   且可用）对其声明语言生效（source='user'）。声明语言的主题提供者不
 *   可用时回落内置 default 显示（无内置则普通代码块），不由同语言普通
 *   提供者接管；宿主层保留主题首选与本会话已知语言范围。
 */
export function selectEffectiveRenderers(input: RendererSelectionInput): {
  languages: AddonRendererLanguageSelection[]
  foldedLanguages?: AddonRendererLanguageSelection[]
} {
  const languageSet = new Set<string>()
  const folded = new Set<string>()
  for (const candidate of input.candidates) {
    for (const language of rendererLanguages(candidate)) {
      const normalized = normalizeRendererLanguage(language)
      if (normalized !== '') {
        languageSet.add(normalized)
        if (candidate.caseInsensitive) folded.add(normalized.toLowerCase())
      }
    }
  }
  for (const language of input.builtinLanguages) {
    languageSet.add(normalizeRendererLanguage(language))
  }
  for (const language of [...(input.theme?.activeThemeLanguages ?? []), ...(input.theme?.unavailableThemeLanguages ?? [])]) {
    languageSet.add(normalizeRendererLanguage(language))
  }
  // 保留旧首选的原拼写。只有选择加入的提供者可将其首选用于其他拼写；
  // 同组存在多条历史记录时，原拼写优先，其余拼写按小写键、首条记录的顺序取值。
  const foldedPreferences = new Map<string, string>()
  for (const [language, provider] of Object.entries(input.preferred)) {
    const key = language.toLowerCase()
    if (!folded.has(key)) continue
    languageSet.add(language)
    if ((!foldedPreferences.has(key) || key === language) &&
        input.candidates.some(c => c.providerId === provider && c.caseInsensitive && rendererMatchesLanguage(c, language))) {
      foldedPreferences.set(key, provider)
    }
  }
  const batchOf = (candidate: AddonRendererCandidate): number => input.batches[candidate.addonId] ?? 0
  const themed = input.theme?.themedProviderIds
  const activeThemeProvider = input.theme?.activeThemeProviderId
  /** 主题提供者全部退出一般竞争；选中项仅在上方声明语言分支生效 */
  const excludedByTheme = (candidate: AddonRendererCandidate): boolean =>
    themed !== undefined && themed.has(candidate.providerId)
  const choose = (language: string, foldedOnly: boolean): AddonRendererLanguageSelection => {
    const available = input.candidates.filter(
      candidate => (!foldedOnly || candidate.caseInsensitive) && rendererMatchesLanguage(candidate, language) &&
        input.isAvailable(candidate),
    )
    const builtinAvailable = !foldedOnly && input.builtinLanguages.some((l) => normalizeRendererLanguage(l) === language)
    // #546 T07：已选主题的声明语言由主题/内置二选一；不可用时不进入
    // 普通提供者竞争（其余语言继续下方一般规则）。
    if (!foldedOnly && (input.theme?.activeThemeLanguages?.includes(language) || input.theme?.unavailableThemeLanguages?.includes(language))) {
      const activeThemeCandidate = available.find(c => c.providerId === activeThemeProvider)
      return {
        language,
        effective: activeThemeCandidate?.providerId ?? (builtinAvailable ? BUILTIN_RENDERER_PROVIDER_ID : 'none'),
        source: activeThemeCandidate ? 'user' : 'auto',
      }
    }
    const preferred = input.preferred[language]
    if (preferred === BUILTIN_RENDERER_PROVIDER_ID && builtinAvailable) {
      return { language, effective: BUILTIN_RENDERER_PROVIDER_ID, source: 'user' }
    }
    // #546 T07：renderer 显式首选不能指向主题关联提供者（绕过主题单选）
    const ordinary = available.filter(c => !excludedByTheme(c))
    const preferredCandidate = ordinary.find(c => c.providerId === preferred) ??
      ordinary.find(c => c.providerId === foldedPreferences.get(language.toLowerCase()))
    if (preferredCandidate) {
      return { language, effective: preferredCandidate.providerId, source: 'user' }
    }
    // 确定性默认序：内置视作批次 0、ID 'builtin'，与组件候选合并排序取末位
    // （主题关联提供者退出竞争——excludedByTheme 过滤）
    const ordered = ordinary.sort((a, b) => batchOf(a) - batchOf(b) || (a.providerId < b.providerId ? -1 : 1))
    const last = ordered[ordered.length - 1]
    if (last !== undefined && batchOf(last) > 0) {
      return { language, effective: last.providerId, source: 'auto' }
    }
    return {
      language,
      effective: builtinAvailable ? BUILTIN_RENDERER_PROVIDER_ID : 'none',
      source: 'auto',
    }
  }
  return {
    languages: [...languageSet].sort().map(language => choose(language, false)),
    ...(folded.size && { foldedLanguages: [...folded].sort().map(language => choose(language, true)) }),
  }
}

/**
 * 发现批次分配（幂等）：未见过的 addonId 依次取 nextBatch 起的递增批次；
 * 已记录的不改写（重启、重复注册与普通升级不产生新批次——新安装语义只
 * 认 Vsidian 自己的记录，不声称拿到真实安装时间）。无变化时原引用返回。
 */
export function assignDiscoveryBatches(
  store: AddonRendererStoreV1,
  addonIds: readonly string[],
): { store: AddonRendererStoreV1; changed: boolean } {
  const missing = addonIds.filter((addonId) => !(addonId in store.batches))
  if (missing.length === 0) {
    return { store, changed: false }
  }
  let nextBatch = store.nextBatch
  const batches = { ...store.batches }
  for (const addonId of missing) {
    batches[addonId] = nextBatch
    nextBatch += 1
  }
  return {
    store: { version: store.version, batches, nextBatch, preferred: { ...store.preferred } },
    changed: true,
  }
}

/** 发现批次与用户首选的持久化形状（v1 冻结 fail-safe） */
export interface AddonRendererStoreV1 {
  version: 1
  /** 已记录组件的发现批次（addonId → 批次号；一经记录不改写——重启/重复
   *  注册/普通升级不重新分配，新安装语义据此识别） */
  batches: Record<string, number>
  /** 下一批次号（从 1 起单调递增） */
  nextBatch: number
  /** 用户按语言的显式首选（language → providerId，含 'builtin'）；
   *  内置接管不清除——恢复后按原选择显示 */
  preferred: Record<string, string>
}
```

**验证**：`test/unit/addonRendererTakeover.test.ts`、`test/unit/addonRendererService.test.ts`、`test/unit/addonRenderers.test.ts`、`test/browser/addonRendererTakeover.mjs`

### `editor-themes-register` 编辑器主题、灯牌与预设笔记

**分层**：稳定 API 面（发行状态见台账与条目说明） · **执行端**：组件宿主代码 · **引入**：API 1.13.0（#902）

**目标**：在 enable 中调用 context.themes.register，传入 kind 为 editor 的声明。内置与组件共用登记面、排版、灯牌及只读 Markdown 预览。无需注册页面渲染器。

语义要点：
- **生命周期**：与图表主题同批提交，按组件整批替换。dispose、停用或故障撤下候选；保留 appearance.editorTheme 首选并暂时跟随 VS Code，恢复后重新应用。
- **错误与拒绝**：每批至多 32 个编辑器主题，themeId 最长 64 字符、预设笔记每语言最多 8192 字符。格式错误或同类 ID 重复时返回 invalid-theme 或 duplicate-theme，保留上次成功登记。
- **自动规则**：新增主题只提供候选，用户点击或用键盘选择才应用；悬停仅预览。按当前明暗状态选色，不改变图表主题 appearance.theme。
- **多语言与本地化**：label、description、preview 接受字符串或语言映射；未提供 badge 或 preview 时使用随界面语言切换的内置示例。

签名事实源：`src/shared/editorThemes.ts`

```ts
export const EDITOR_THEME_IDS = [
  'default', 'refraction',
  'ricepaper', 'gazette', 'blueprint', 'herbarium', 'signal',
  'sonata', 'carbon', 'sorbet', 'transit', 'letterpress',
] as const

/** 预设提供完整的正文层级、标题装饰、浮层与控件样式。 */
export type EditorThemePreset = (typeof EDITOR_THEME_IDS)[number]

/** 各通道为 #RRGGBB，省略时沿用预设。 */
export interface EditorThemePalette {
  paper?: string
  ink?: string
  accent?: string
  secondary?: string
  muted?: string
  rule?: string
  raised?: string
  panel?: string
  marker?: string
}

/** CSS 本地字体列表，字号为相对 VS Code 正文字号的像素增量。 */
export interface EditorThemeTypography {
  font?: string
  display?: string
  mono?: string
  sizeOffset?: number
  weight?: number
  lineHeight?: number
  tracking?: number
}

/** 默认与折光保留原样；其余十套预设可进一步自定义。 */
export interface EditorThemeStyle {
  preset: EditorThemePreset
  light?: EditorThemePalette
  dark?: EditorThemePalette
  typography?: EditorThemeTypography
}

/** 两段排版字样，或 160 × 48 坐标系内以强调色填充的 SVG 路径数据（不接受标记）。 */
export type EditorThemeBadge = { heading: string; text: string } | { path: string }

/** context.themes.register 的编辑器条目；preview 是只读 Markdown 示例。 */
export interface EditorThemeDeclaration {
  kind: 'editor'
  themeId: string
  label: LocalizedText
  style: EditorThemeStyle
  badge?: EditorThemeBadge
  preview?: LocalizedText
  description?: LocalizedText
}
```

签名事实源：`src/shared/addonThemes.ts`

```ts
/** enable 上下文的主题注册面（组件宿主代码声明主题元数据——目录与
 *  选择归平台，实际渲染执行仍归页面 renderers 注册） */
export interface AddonThemesRegistrationFacet {
  register(declarations: readonly unknown[]): AddonThemeRegisterOutcome
}

/** 主题注册结果：ok=false 时 dispose 为 no-op（登记校验与批内重复拒绝属普通 API 结果，不算组件故障） */
export type AddonThemeRegisterOutcome =
  | { ok: true; dispose(): void }
  | { ok: false; reason: 'invalid-theme' | 'duplicate-theme'; dispose(): void }
```

**验证**：`test/unit/addonThemeService.test.ts`、`test/unit/editorThemes.test.ts`、`test/browser/settingsPage.mjs`、`test/integration/suite/addonThemeCases.ts`

### `diagram-theme-previews` 图表主题灯牌与预览

**分层**：稳定 API 面（发行状态见台账与条目说明） · **执行端**：组件宿主代码、编辑器页 · **引入**：API 1.13.0（#902）

**目标**：在 context.themes.register 的图表主题声明中可选提供 badge 和 preview。内置与组件共用灯牌交互；悬停或聚焦预览不改变 appearance.theme。

语义要点：
- **生命周期**：明暗静态图由设置页直接显示。源码样图在已打开的编辑器通过所属组件当前代次的 exportSvg 取图，不挂载到笔记；只调用声明 SVG 导出且无需文档来源的提供者。切换候选、释放或关闭预览后丢弃迟到结果。
- **错误与拒绝**：两张图片必须是 PNG、WebP、JPEG 或 SVG 的 Base64 数据 URI，每张最多 262144 字符；源码最多 8192 字符，语言必须属于本主题。声明非法整批拒绝。取图失败仅影响预览。
- **自动规则**：缺省灯牌使用样图缩略图或流程图标。未提供预览的 Mermaid 主题可使用内置示例源码；其他未提供样图的主题仍可选择。

签名事实源：`src/shared/addonThemes.ts`

```ts
/** 图表主题沿用原声明；灯牌图案与悬停样图均为可选项。 */
export interface DiagramThemeDeclaration extends AddonThemeDeclaration {
  badge?: EditorThemeBadge
  preview?: DiagramThemePreview
}

/** 主题作者可提供明暗两张内嵌图片，或让已打开的编辑器对预设源码取 SVG。 */
export type DiagramThemePreview = { light: string; dark: string } | { language: string; code: string }

/** 组件声明的一个主题（enable 注册载荷的可序列化形状） */
export interface AddonThemeDeclaration {
  /** 组件内稳定主题 ID（非空；与组件 ID 组成持久主题身份 themeRef） */
  themeId: string
  /** 多语言显示名（直值或语言映射，全链路透传不预解析——渲染时按页面语言选值） */
  label: AddonThemeLocalizedText
  /** 关联的本组件渲染提供者（局部 rendererId；平台组合 providerId，不能跨组件） */
  rendererId: string
  /** 主题对该提供者生效的语言（trim 后全等口径，与 RENDERED_FENCE_LABELS 同源） */
  languages: readonly string[]
}

/** enable 上下文的主题注册面（组件宿主代码声明主题元数据——目录与
 *  选择归平台，实际渲染执行仍归页面 renderers 注册） */
export interface AddonThemesRegistrationFacet {
  register(declarations: readonly unknown[]): AddonThemeRegisterOutcome
}
```

签名事实源：`src/shared/editorThemes.ts`

```ts
/** 两段排版字样，或 160 × 48 坐标系内以强调色填充的 SVG 路径数据（不接受标记）。 */
export type EditorThemeBadge = { heading: string; text: string } | { path: string }
```

**验证**：`test/unit/addonThemeService.test.ts`、`test/unit/themeSettings.test.ts`、`test/browser/addonThemes.mjs`、`test/browser/addonThemeSettingsHost.mjs`

### `themes-register` 主题目录登记与唯一选择

**分层**：稳定 API 面（发行状态见台账与条目说明） · **执行端**：组件宿主代码 · **引入**：#546（T07）

**目标**：组件在 enable 生命周期经 context.themes.register 登记主题元数据（稳定身份 + 多语言名 + 本组件提供者关联）——宿主目录不依赖打开编辑器页面；主题目录与唯一首选驱动设置页「主题」页签单选与渲染生效。#546（T07）首版候选；#535（T08）内核 Codex 退役：无老用户存量、不做激活迁移与引导（2026-10-17 用户裁决），Codex 改由附加组件提供。

语义要点：
- **生命周期**：enable 注册按 addonId 整组替换（空批 = 撤销）；停用/故障/注销/卸载与代次终结回收目录，主题首选保留（恢复后按原选择继续）。目录不持久化（元数据由组件代码每次接入注册）；用户唯一首选持久化在宿主设置键 appearance.theme（resolveThemePreferred：新键权威、空值兜底 default），值域 default | <addonId>/<themeId>。#535 后旧键 appearance.mermaidTheme 不再参与解析（定义删除、快照不含）；存量 codex 不做激活迁移（2026-10-17 用户裁决：无老用户存量）——按未知首选走目录不命中回落 default 显示且首选保留。v1.1.0 兼容形状保留：resolveThemePreferred 双参调用仍编译通过（第二参 legacyMermaidValue 已退役、传任何值含 codex 均不再影响结果，deprecated——语义收窄即迁移语义本身）；CODEX_THEME_ID 常量恢复为 deprecated 兼容导出（值恒 codex，不再是内置身份，作未知首选走目录不命中回落）。
- **错误与拒绝**：登记校验与批内重复拒绝属普通 API 结果（invalid-theme / duplicate-theme 整批拒绝，不算组件故障）：任一条目形状非法或同批 themeId 重复均拒绝；同组件不同主题可支持同一语言，由唯一主题首选选择。
- **自动规则**：主题关联提供者不走一般渲染候选的自动接管（ADR-0017 例外）——目录命中但页面 renderers 候选未上报（页面未装载）时主题提供者不生效；选中主题不可用（组件停用/故障/未注册）时回落内置 default 显示（不用其他主题顶替），保留首选并回显不可用/回落状态。
- **多语言与本地化**：label 为多语言映射时按页面语言渲染（resolveLocalizedText 候选链 zh-cn → zh → en → 规整字典序最小键兜底）；同名主题按来源徽章区分（组件显示名）。

签名事实源：`src/shared/addonThemes.ts`

```ts
/** 组件声明的一个主题（enable 注册载荷的可序列化形状） */
export interface AddonThemeDeclaration {
  /** 组件内稳定主题 ID（非空；与组件 ID 组成持久主题身份 themeRef） */
  themeId: string
  /** 多语言显示名（直值或语言映射，全链路透传不预解析——渲染时按页面语言选值） */
  label: AddonThemeLocalizedText
  /** 关联的本组件渲染提供者（局部 rendererId；平台组合 providerId，不能跨组件） */
  rendererId: string
  /** 主题对该提供者生效的语言（trim 后全等口径，与 RENDERED_FENCE_LABELS 同源） */
  languages: readonly string[]
}

/** 宿主目录条目（声明 + 归属组件注入） */
export interface AddonThemeCandidate {
  addonId: string
  themeId: string
  /** 稳定主题身份：`${addonId}/${themeId}`（持久首选与目录寻址键） */
  themeRef: string
  label: AddonThemeLocalizedText
  rendererId: string
  /** 稳定提供者 ID：`${addonId}/${rendererId}` */
  providerId: string
  languages: readonly string[]
}

/** enable 上下文的主题注册面（组件宿主代码声明主题元数据——目录与
 *  选择归平台，实际渲染执行仍归页面 renderers 注册） */
export interface AddonThemesRegistrationFacet {
  register(declarations: readonly unknown[]): AddonThemeRegisterOutcome
}

/** 主题注册结果：ok=false 时 dispose 为 no-op（登记校验与批内重复拒绝属普通 API 结果，不算组件故障） */
export type AddonThemeRegisterOutcome =
  | { ok: true; dispose(): void }
  | { ok: false; reason: 'invalid-theme' | 'duplicate-theme'; dispose(): void }

/** 稳定主题身份（themeRef） */
export function addonThemeRefOf(addonId: string, themeId: string): string {
  return `${addonId}/${themeId}`
}

/**
 * 批内校验（普通 API 结果的判据）：任一条目形状非法 → invalid-theme；
 * 同批 themeId 重复（同一主题两次声明）→ duplicate-theme。整批拒绝。
 */
export function validateAddonThemeBatch(declarations: readonly unknown[]): 'ok' | 'invalid-theme' | 'duplicate-theme' {
  if (!Array.isArray(declarations)) return 'invalid-theme'
  const seenThemeIds = new Set<string>()
  for (const value of declarations) {
    if (!isAddonThemeDeclaration(value)) {
      return 'invalid-theme'
    }
    const decl = value as AddonThemeDeclaration
    if (seenThemeIds.has(decl.themeId)) {
      return 'duplicate-theme'
    }
    seenThemeIds.add(decl.themeId)
  }
  return 'ok'
}

/**
 * 内核过渡 Codex 主题身份（v1.1.0 已发行导出）。
 *
 * @deprecated #535 T08 内核 Codex 退役：'codex' 不再是内置主题身份，
 * 本常量仅为 v1.1.0 调用形状兼容保留（弃用与移除受双门槛约束：两个
 * 后续 API 次版本且满 30 天）。存量旧值在扩展激活时经原始 overlay
 * 迁移回落 default 并引导（shared/codexMigration）；新代码不要引用。
 */
export const CODEX_THEME_ID = 'codex'

/**
 * 首选解析（纯函数；v1.1.0 兼容调用形状）。#546 T07 曾有「新键 default
 * 且旧 Mermaid 键 codex 回显 codex」的过渡分支，#535 T08 退役后删除：
 * 不做激活迁移与引导（2026-10-17 用户终局裁决，规格 addon-themes.md
 * §10.0）——存量旧值按目录不命中的未知首选回落 default 显示。
 *
 * @param legacyMermaidValue 旧键 `appearance.mermaidTheme` 的取值。
 *   @deprecated #535 后旧键设置定义已删除、不再参与首选解析——传任何
 *   值（含 'codex'）都不影响结果，参数仅为 v1.1.0 双参调用形状兼容
 *   保留；新代码单参调用即可。
 */
export function resolveThemePreferred(
  themeValue: string | undefined,
  legacyMermaidValue?: string | undefined,
): string {
  void legacyMermaidValue
  return resolvePreferredThemeValue(themeValue)
}

/**
 * 唯一选择与回落解析（纯函数）：
 * - default（内置）：恒可用、effective 同值；
 * - themeRef：目录命中且可用 → 生效该主题（activeProviderId 给渲染选择
 *   层注入）；命中但不可用（组件停用/故障）→ 回落内置 default 显示，
 *   preferred 保留、available=false；目录不命中（组件卸载/未注册，含
 *   #535 退役后的 codex 历史值）→ 同回落（保留首选，恢复注册后继续原
 *   选择）。
 * 回落一律回 default——不用另一组件主题顶替（规格 §3.2：不静默选中另
 * 一主题）。
 */
export function resolveActiveTheme(input: AddonThemeSelectionInput): AddonThemeSelection {
  const { preferred } = input
  if (preferred === DEFAULT_THEME_ID) {
    return { preferred, available: true, effective: preferred }
  }
  const theme = input.themes.find((t) => t.themeRef === preferred)
  if (theme && input.isThemeAvailable(theme)) {
    return { preferred, available: true, effective: preferred, activeProviderId: theme.providerId, activeLanguages: theme.languages }
  }
  return { preferred, available: false, effective: DEFAULT_THEME_ID }
}

/** 宿主 → 设置页的主题目录状态载荷 */
export interface AddonThemesStatePayload {
  /** 目录代次（内容变化才递增；设置页等值跳过） */
  version: number
  /** 组件主题目录（含不可用条目——呈现不可用状态而非隐藏） */
  themes: readonly AddonThemeEntryState[]
  /** 当前唯一首选（resolveThemePreferred 产物；不可用时保留） */
  preferred: string
  /** 首选组件主题当前可用（default 恒 true） */
  preferredAvailable: boolean
}
```

签名事实源：`src/host/addons/addonRegistry.ts`

```ts
/** 运行上下文（enable 生命周期：编辑器页面入口 + 运行通道 + 粘贴规则 +
 *  清理回调。开启时装配；关闭或故障时释放所属注册） */
export interface AddonEnableContext extends AddonRegistrationContext {
  /** 声明 Callout 默认外观，不要求注册编辑器页面或联想。 */
  readonly callouts?: AddonCalloutsFacet
  /** 仅本次运行代次可用的受控资源读取。 */
  readonly runtimeResources?: AddonResourceReader
  /** 编辑器页入口登记（自身安装目录内的相对路径；每组件一个编辑器入口，
   *  第二个登记拒绝） */
  readonly pages: {
    registerEditor(entry: AddonPageEntryInput): AddonRegistrationHandle
  }
  /** #546 T07 主题元数据登记（宿主运行功能阶段——不依赖先开编辑器页面；
   *  登记只进目录与选择，实际渲染执行仍归页面 renderers 注册） */
  readonly themes: AddonThemesRegistrationFacet
  /** #404 组件数据目录（与 setup 上下文同一实例——数据能力与功能开关无关） */
  readonly storage: AddonStorageFacet
  /** 运行生命周期通道（停用即注销） */
  readonly channel: AddonChannelRegistry
  /** #541 T01 粘贴转换规则登记（有效规则广播到已开与新开编辑器页面，
   *  在富文本粘贴的 HTML→Markdown 遍历中消费） */
  readonly paste: AddonPasteRulesContextApi
  /** 通用 Markdown 导出的宿主转换提供者登记，随 enable 代次释放。 */
  readonly exportConverters: AddonExportConvertersContextApi
  /** 登记清理回调（停用/故障/代次终结时执行；重复释放无害） */
  onDispose(callback: () => void): void
}
```

**验证**：`test/unit/addonThemes.test.ts`、`test/unit/addonThemeService.test.ts`、`test/unit/addonRuntime.test.ts`、`test/browser/addonThemes.mjs`、`test/integration/suite/addonThemeCases.ts`

### `export-converters` 通用 Markdown 导出转换提供者

**分层**：稳定 API 面（发行状态见台账与条目说明） · **执行端**：组件宿主代码 · **引入**：#732（API 1.8.0）

**目标**：在同一扩展宿主的 enable 生命周期中登记嵌入文件或围栏代码的图形转换器；归通用 Markdown 导出消费，独立于编辑器渲染和 PDF 导出。

语义要点：
- **适用模式**：通用 Markdown 导出在宿主的 enable 阶段可用；1.7.0 及更早宿主没有此接口，调用前先检查 context.exportConverters 是否存在。
- **坐标与数据形状**：平台传入已解析的嵌入文件及其文本，或围栏语言、信息串、源码和来源笔记路径。请求为 SVG 或 PNG，配色已解析为 light 或 dark；成功结果须用实际请求格式返回非空 Uint8Array，可附替代文本。
- **生命周期**：同一导出按需创建并复用每个转换器的会话。单次请求（含首次建会话）默认限时 30 秒。取消导出、停用、故障、注销或代次终结时中止对应信号并回收会话；dispose 默认限时 5 秒，显式释放登记句柄幂等。
- **错误与拒绝**：同组件重复 ID、无效声明或过期代次的登记返回 no-op 句柄。matches、createSession 或 convert 抛出异常时归因并暂停组件，由其他可用提供者处理当前目标与后续目标；在途停用或注销同样重新选择。显式局部失败、无效结果、单次超时和整次取消不改用其他提供者。dispose 抛错或超时按组件归因，不阻塞其他会话释放与导出收尾。
- **自动规则**：围栏语言忽略大小写，最后登记的可用组件优先于内置。嵌入转换器可用 extensions 声明不重复的小写后缀（带点、无空白，支持多段），按文件名忽略大小写预筛；省略 extensions 时跳过常见非文本附件。进入匹配的文件由按登记顺序第一个 matches 返回 true 的可用组件处理。选中转换器不支持首选格式时使用其 formats 首项。

签名事实源：`src/shared/addonExportApi.ts`

```ts
/** 同一扩展宿主中的导出转换提供者契约。 */
export type AddonExportFormat = 'svg' | 'png'

export type AddonExportTheme = 'light' | 'dark'

export interface AddonExportEmbedTarget {
  readonly kind: 'embed-file'
  readonly fsPath: string
  readonly relPath: string
  readonly ext: string
  readonly text: string
  /** 平台已知类型提示（例如 'excalidraw'）。 */
  readonly detectedKind?: string
}

export interface AddonExportCodeFenceTarget {
  readonly kind: 'code-fence'
  readonly language: string
  readonly info: string
  readonly source: string
  readonly notePath: string
}

export type AddonExportTarget = AddonExportEmbedTarget | AddonExportCodeFenceTarget

export interface AddonExportConvertRequest {
  readonly target: AddonExportTarget
  readonly format: AddonExportFormat
  readonly theme: AddonExportTheme
  /** 仅选择加入预检的围栏转换器收到。 */
  readonly location?: AddonExportLocation
  readonly output?: AddonExportOutput
}

export type AddonExportConvertResult =
  | { readonly ok: true; readonly format: AddonExportFormat; readonly bytes: Uint8Array; readonly alt?: string }
  | { readonly ok: false; readonly reason: string }

export interface AddonExportConverterSession {
  convert(request: AddonExportConvertRequest, signal: AbortSignal): Promise<AddonExportConvertResult>
  dispose(): void | Promise<void>
}

export interface AddonExportConverterDeclaration {
  readonly id: string
  readonly title: string
  readonly kind: 'embed-file' | 'code-fence'
  readonly languages?: readonly string[]
  /** 仅供 embed-file：小写、带点的文件后缀，可包含多段（如 '.excalidraw.md'）。 */
  readonly extensions?: readonly string[]
  matches?(target: AddonExportEmbedTarget): boolean
  readonly formats: readonly AddonExportFormat[]
  /** 仅供 code-fence；选择加入 Markdown 与 PDF 的批量预检。 */
  preflight?(request: AddonExportPreflightRequest, signal: AbortSignal): AddonExportNeeds | Promise<AddonExportNeeds>
  createSession(signal: AbortSignal): Promise<AddonExportConverterSession> | AddonExportConverterSession
}

export interface AddonExportConvertersContextApi {
  readonly supportsPreflight?: true
  register(declaration: AddonExportConverterDeclaration): { dispose(): void }
}

export function isValidAddonExportConverterId(id: string): boolean {
  return /^[a-z0-9][a-z0-9._-]{0,63}$/.test(id)
}

export function validateAddonExportConverterDeclaration(decl: unknown): decl is AddonExportConverterDeclaration {
  if (typeof decl !== 'object' || decl === null || Array.isArray(decl)) return false
  const { id, title, kind, languages, extensions, matches, formats, createSession } = decl as Record<string, unknown>
  if (typeof id !== 'string' || !isValidAddonExportConverterId(id) ||
      typeof title !== 'string' || title.trim() === '' ||
      !isUniqueList(formats, (value) => value === 'svg' || value === 'png') ||
      typeof createSession !== 'function') return false
  if ('preflight' in decl && decl.preflight !== undefined &&
      (kind !== 'code-fence' || typeof decl.preflight !== 'function')) return false
  if (kind === 'embed-file') {
    return typeof matches === 'function' && (extensions === undefined || isUniqueList(extensions, value =>
      typeof value === 'string' && value.toLowerCase() === value && /^\.[^.\s/\\]+(?:\.[^.\s/\\]+)*$/u.test(value)))
  }
  return kind === 'code-fence' && !('extensions' in decl) && isUniqueList(languages, (value) =>
    typeof value === 'string' && value !== '' && value.trim() === value && value.toLowerCase() === value)
}
```

签名事实源：`src/host/addons/addonRegistry.ts`

```ts
/** 运行上下文（enable 生命周期：编辑器页面入口 + 运行通道 + 粘贴规则 +
 *  清理回调。开启时装配；关闭或故障时释放所属注册） */
export interface AddonEnableContext extends AddonRegistrationContext {
  /** 声明 Callout 默认外观，不要求注册编辑器页面或联想。 */
  readonly callouts?: AddonCalloutsFacet
  /** 仅本次运行代次可用的受控资源读取。 */
  readonly runtimeResources?: AddonResourceReader
  /** 编辑器页入口登记（自身安装目录内的相对路径；每组件一个编辑器入口，
   *  第二个登记拒绝） */
  readonly pages: {
    registerEditor(entry: AddonPageEntryInput): AddonRegistrationHandle
  }
  /** #546 T07 主题元数据登记（宿主运行功能阶段——不依赖先开编辑器页面；
   *  登记只进目录与选择，实际渲染执行仍归页面 renderers 注册） */
  readonly themes: AddonThemesRegistrationFacet
  /** #404 组件数据目录（与 setup 上下文同一实例——数据能力与功能开关无关） */
  readonly storage: AddonStorageFacet
  /** 运行生命周期通道（停用即注销） */
  readonly channel: AddonChannelRegistry
  /** #541 T01 粘贴转换规则登记（有效规则广播到已开与新开编辑器页面，
   *  在富文本粘贴的 HTML→Markdown 遍历中消费） */
  readonly paste: AddonPasteRulesContextApi
  /** 通用 Markdown 导出的宿主转换提供者登记，随 enable 代次释放。 */
  readonly exportConverters: AddonExportConvertersContextApi
  /** 登记清理回调（停用/故障/代次终结时执行；重复释放无害） */
  onDispose(callback: () => void): void
}
```

**验证**：`test/unit/addonExportConverters.test.ts`、`test/unit/addonRuntime.test.ts`、`test/unit/addonWiring.test.ts`、`test/addonApi/publicApiConsumer.ts`

### `export-preflight` 按实际围栏来源预检批量输出

**分层**：稳定 API 面（发行状态见台账与条目说明） · **执行端**：组件宿主代码 · **引入**：#806（API 1.9.0）

**目标**：在同一扩展宿主通过 context.exportConverters.register 为围栏转换器声明预检需求，按用户本次确认的范围读取文件或运行已登记的程序。

语义要点：
- **适用模式**：先检测 context.exportConverters?.supportsPreflight。仅 code-fence 声明可带 preflight；带此回调的转换器选择加入目录 Markdown 和 PDF 的快照输出，不影响旧转换器、单篇 Markdown 与编辑器渲染。
- **坐标与数据形状**：预检与转换使用同一目标、协商后的格式、主题及 location。notePath 是实际包含围栏的笔记；location 给出输出用途、固定版本和 LF 全文中的 UTF-16 行首偏移。预检只声明 reads（最多 128 个引用，每个最多 32768 个码元）、tools（最多 8 个登记名）。
- **生命周期**：预检不创建转换会话，单次回调默认限时 30 秒。获准后按原会话协议调用 convert，仅此次回调可用 output.read 和 output.run。取消、释放、撤权、来源或提供者失效后不能再交付相关产物。
- **错误与拒绝**：取消预检不创建产物。拒绝某项、请求无效、超时或转换失败时保留对应源码并逐位置报告，其他图继续。预检抛错按组件归因；预检后不将申请或授权转交给替补提供者。
- **自动规则**：按执行宿主、使用方、来源、目标和操作集中确认缺少的权限，程序还绑定实际身份。勾选只在本批声明过该项的围栏中有效，不写入授权表。读取不产生执行权。运行中新发现的越界依赖仅使用已有许可，不追加弹窗。

签名事实源：`src/shared/addonExportApi.ts`

```ts
/** 对应本次导出固定输入中的一个围栏。from 为原笔记 LF 全文中的 UTF-16 偏移。 */
export interface AddonExportLocation {
  readonly purpose: 'markdown' | 'pdf'
  readonly version: string | number
  readonly from: number
}

export interface AddonExportPreflightRequest {
  readonly target: AddonExportCodeFenceTarget
  readonly format: AddonExportFormat
  readonly theme: AddonExportTheme
  readonly location: AddonExportLocation
}

/** 只声明本图需要的引用原文和 setup.tools 登记的程序名，不在预检时读文件或运行工具。 */
export interface AddonExportNeeds {
  readonly reads?: readonly string[]
  readonly tools?: readonly string[]
}

/** 只在此次 convert 返回前有效；使用宿主核定的实际来源，不会触发逐图授权。 */
export interface AddonExportOutput {
  read(reference: string): Promise<AddonReferenceRead>
  run(job: AddonExecutionJob): Promise<AddonExecutionResult>
}
```

签名事实源：`src/shared/rendererExecution.ts`

```ts
export interface AddonExecutionJob {
  /** 初始输入供各步骤共用。reference 仍按来源和读取授权逐项核验。 */
  readonly inputs: readonly AddonExecutionInput[]
  readonly steps: readonly AddonExecutionStep[]
  /** 每个程序的时限，默认 30 秒，上限 60 秒。 */
  readonly timeoutMs?: number
}

export type AddonExecutionInput = { readonly name: string } & (
  | { readonly text: string }
  | { readonly bytes: Uint8Array }
  | { readonly reference: string }
)

export interface AddonExecutionStep {
  /** setup.tools.register 登记的名称，不是路径。 */
  readonly tool: string
  /** 本步允许交给后续工具及调用者的顶层文件。 */
  readonly outputs: readonly string[]
}

export type AddonExecutionResult = { diagnostics: readonly AddonExecutionDiagnostic[] } & (
  | { status: 'ok'; outputs: readonly { name: string; bytes: Uint8Array }[]; engineKey?: string }
  | { status: AddonExecutionFailure; tool?: string; reference?: string }
)

export interface AddonExecutionDiagnostic {
  tool: string
  exitCode?: number
  stdout: string
  stderr: string
}

export type AddonExecutionFailure = AddonReferenceFailure | 'restricted' | 'unconfigured' | 'unavailable'
  | 'timeout' | 'cancelled' | 'error' | 'limit' | 'missing-output'
```

**验证**：`test/addonApi/publicApiConsumer.ts`、`test/unit/exportPreflight.test.ts`、`test/unit/addonExportConverters.test.ts`、`test/unit/rendererReferences.test.ts`、`test/integration/renderSourceProbe/extension.cjs`、`test/integration/renderSourceProbe/suite.mjs`、`test/integration/renderSourceProbe/runProbe.mjs`、`test/integration/renderSourceProbe/pdfProbe.mjs`、`test/release/markdownExportBuild.test.mjs`、`test/unit/pdfExportBatchJob.test.ts`、`test/unit/pdfExportAssembly.test.ts`

### `runtime-resources` 运行资源的安装、迁移与受控读取

**分层**：稳定 API 面（发行状态见台账与条目说明） · **执行端**：组件宿主代码 · **引入**：#797（API 1.9.0）

**目标**：宿主按组件隔离运行资源。setup 声明锁定版本并管理设备上的副本；enable 读取可用版本内经验证的单个文件。旧宿主可先检测 context.runtimeResources。

语义要点：
- **坐标与数据形状**：清单按资源和精确版本列出平台、架构、兼容性、文件相对名、大小、SHA-256 及可选 HTTPS 来源。目录由用户在执行机选择，首选版本按机器保存。单包与整包 ZIP 仅包含本组件的已核准文件，不迁移授权、路径或设置。
- **生命周期**：每代 setup 一次登记。停用保留管理、预下载和目录监听；旧 enable 读取和订阅立即失效。故障或注册释放时中止管理操作，撤下全部订阅。移除需用户在宿主确认，不改功能开关。
- **错误与拒绝**：操作失败返回 ok: false 及原因，不触发组件暂停。未声明的文件、越界或不完整的包不提供读取。下载及 ZIP 操作支持取消和分包进度，取消不回滚已完整提交的版本。回调异常归因至当前组件。
- **自动规则**：登记、目录变化和 check 都只检查本机。按手选版本优先、清单顺序兜底选择合格版本。缺包不自动联网；用户主动下载时可指定来源或自定义 HTTPS 根，未指定则按清单顺序尝试。不传下载目标时预取每种资源首个兼容版。可选的 setCustomSource 为当前 setup 单独设置一个与清单不重名的 HTTPS 根，传 undefined 清除。页面控件与批量下载须显式指定该 ID；自定义源不参与自动选择，失败不回退。

签名事实源：`src/shared/addonRuntimeResources.ts`

```ts
/** 宿主运行资源稳定接口（#797）。调用者身份由注册代次绑定，不走页面传参。 */
export interface AddonResourceTarget {
  readonly resource: string
  readonly version: string
}

export interface AddonResourceFile {
  readonly name: string
  readonly size: number
  readonly sha256: string
}

export interface AddonResourceManifest extends AddonResourceTarget {
  /** 由组件声明此版与自身是否兼容；平台及架构另由宿主核对，可填 any。 */
  readonly compatible: boolean
  readonly platform: string
  readonly arch: string
  readonly files: readonly AddonResourceFile[]
  /** 每个 HTTPS 来源按文件名列出 URL。未提供时只能离线安装或主动指定自定义源。 */
  readonly sources?: readonly { readonly id: string; readonly urls: Readonly<Record<string, string>> }[]
}

export interface AddonResourceVersion extends AddonResourceTarget {
  readonly status: 'ready' | 'missing' | 'invalid' | 'incompatible' | 'inaccessible'
  readonly selected: boolean
}

export interface AddonResourceState {
  /** 当前执行宿主和组件专属目录，用于显示和定位；不能代替受控读取。 */
  readonly host: string
  readonly remote: boolean
  readonly directory: string
  readonly versions: readonly AddonResourceVersion[]
}

export type AddonResourceResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly reason: 'released' | 'busy' | 'cancelled' | 'invalid-manifest' | 'unavailable'
      | 'invalid-package' | 'download-failed' | 'io' }

export interface AddonResourceTask {
  readonly signal?: AbortSignal
  /** 每个资源包单独计数。 */
  onProgress?(progress: AddonResourceTarget & { completed: number; total: number }): void
}

export interface AddonResourceObserver {
  /** 仅校验本机副本，不触发下载。 */
  check(): Promise<AddonResourceResult<AddonResourceState>>
  onChanged(listener: (state: AddonResourceState) => void): { dispose(): void }
}

export interface AddonResourceManager extends AddonResourceObserver {
  /** setup 内一次登记所有版本，每种资源按推荐顺序排列。 */
  register(manifests: readonly AddonResourceManifest[]): AddonResourceResult<void>
  /** 登记清单后，可在本代 setup 内设置或替换一个显式 HTTPS 来源；undefined 清除。
   *  来源 ID 不能与清单重名。标准控件与批量下载须显式传该 ID，自动选择不使用它。 */
  setCustomSource?(source: { readonly id: string; readonly baseUrl: string } | undefined): Promise<AddonResourceResult<AddonResourceState>>
  /** 不传目标：预下载每种资源的首个兼容版。不传来源：按声明顺序尝试。 */
  download(target?: AddonResourceTarget, options?: AddonResourceTask & {
    readonly source?: string | { readonly baseUrl: string }
  }): Promise<AddonResourceResult<AddonResourceState>>
  /** 两个 ZIP 操作都由用户在执行宿主选择文件；省略导出目标即导出本组件所有可用版本。 */
  importZip(task?: AddonResourceTask): Promise<AddonResourceResult<AddonResourceState>>
  exportZip(target?: AddonResourceTarget, task?: AddonResourceTask): Promise<AddonResourceResult<AddonResourceState>>
  select(target: AddonResourceTarget): Promise<AddonResourceResult<AddonResourceState>>
  /** 由宿主发起二次确认。 */
  remove(target: AddonResourceTarget): Promise<AddonResourceResult<AddonResourceState>>
  /** 在执行宿主选择存储根或恢复默认。不搬动原目录。 */
  chooseDirectory(mode?: 'pick' | 'default'): Promise<AddonResourceResult<AddonResourceState>>
  openDirectory(target?: AddonResourceTarget): Promise<AddonResourceResult<AddonResourceState>>
}

export interface AddonResourceReader extends AddonResourceObserver {
  /** 仅 enable 当代可用。核验整包后只交付所选版本中的指定文件。 */
  read(resource: string, name: string): Promise<AddonResourceResult<{ version: string; bytes: Uint8Array }>>
}
```

签名事实源：`src/host/addons/addonRegistry.ts`

```ts
/** 轻量接入上下文（setup 生命周期：设置定义 + 自己的设置入口 + 设置通信。
 *  普通功能停用后保留；故障暂停时回收组件代码——迟到注册被拒） */
export interface AddonSetupContext extends AddonRegistrationContext {
  /** 本组件在当前执行机上的系统工具；登记和配置不代表执行授权。 */
  readonly tools?: AddonToolManager
  /** 组件运行资源管理；手动停用仍可离线安装和预下载。 */
  readonly runtimeResources?: AddonResourceManager
  /** 设置能力面（T04 起含读写与事件；定义归组件隔离范围） */
  readonly settings: AddonSettingsContextApi
  /** #404 组件数据目录（globalStorage 语义的隔离可写目录 + 文件监听；
   *  富结构数据（规则对象等）归本面，不并入设置存储的一层边界） */
  readonly storage: AddonStorageFacet
  /** 设置生命周期通道（归 setup 所在的生命周期） */
  readonly channel: AddonChannelRegistry
}

/** 运行上下文（enable 生命周期：编辑器页面入口 + 运行通道 + 粘贴规则 +
 *  清理回调。开启时装配；关闭或故障时释放所属注册） */
export interface AddonEnableContext extends AddonRegistrationContext {
  /** 声明 Callout 默认外观，不要求注册编辑器页面或联想。 */
  readonly callouts?: AddonCalloutsFacet
  /** 仅本次运行代次可用的受控资源读取。 */
  readonly runtimeResources?: AddonResourceReader
  /** 编辑器页入口登记（自身安装目录内的相对路径；每组件一个编辑器入口，
   *  第二个登记拒绝） */
  readonly pages: {
    registerEditor(entry: AddonPageEntryInput): AddonRegistrationHandle
  }
  /** #546 T07 主题元数据登记（宿主运行功能阶段——不依赖先开编辑器页面；
   *  登记只进目录与选择，实际渲染执行仍归页面 renderers 注册） */
  readonly themes: AddonThemesRegistrationFacet
  /** #404 组件数据目录（与 setup 上下文同一实例——数据能力与功能开关无关） */
  readonly storage: AddonStorageFacet
  /** 运行生命周期通道（停用即注销） */
  readonly channel: AddonChannelRegistry
  /** #541 T01 粘贴转换规则登记（有效规则广播到已开与新开编辑器页面，
   *  在富文本粘贴的 HTML→Markdown 遍历中消费） */
  readonly paste: AddonPasteRulesContextApi
  /** 通用 Markdown 导出的宿主转换提供者登记，随 enable 代次释放。 */
  readonly exportConverters: AddonExportConvertersContextApi
  /** 登记清理回调（停用/故障/代次终结时执行；重复释放无害） */
  onDispose(callback: () => void): void
}
```

**验证**：`test/unit/addonWiring.test.ts`、`test/unit/jiebaResourceService.test.ts`、`test/addonApi/publicApiConsumer.ts`、`test/unit/addonPageLoader.test.ts`、`test/integration/suite/addonStorageCases.ts`、`test/integration/suite/addonT02Cases.ts`

## 6. 命令/菜单/界面

**能力范围**：命令、菜单项、工具栏按钮与面板及统一快捷键

### `commands-register` 命令注册与统一快捷键

**分层**：稳定 API 面（发行状态见台账与条目说明） · **执行端**：编辑器页 · **引入**：#359（T10）

**目标**：新增自己的可绑定命令（title 自由文本，不进 Vsidian 内置字典）：进入统一快捷键管理（冲突检查/绑定/显式清空/恢复默认）与宿主命令面板；执行链三入口（快捷键路由、宿主命令面板、菜单项点击）共用组件回调。#427 起回调携带目标视图句柄（AddonViewHandle | null）——平台在执行时刻解析当前活动视图（焦点嵌入内部 Live → 该实例，否则主正文；无活动视图 null），组件无需自建焦点探针防御链。

语义要点：
- **适用模式**：live / reading / both 由代码声明；写操作快捷键仅在 Live 正文接管宿主绑定——源码模式与设置页输入不接管（沿键位注册表 writes 门控）。只有 onAccept 返回的自有命令收到可选第二参，含来源上下文、实际确认项、阶段、筛选与确认键。同步执行成功后才关闭会话；命令写回不重新触发联想。
- **生命周期**：命名空间 ID 由平台注入（<组件 ID>.<局部 ID>）；局部 ID 禁点号（含点即伪造跨组件/内置身份）。停用/故障/代次释放整组件回收注册——不影响内置命令，不清用户键位。
- **错误与拒绝**：duplicate-command、history-forbidden（任一段占用 Ctrl/Cmd 撤销重做）、escape-forbidden、tab-forbidden（#125 Tab 固定链——「围栏越界 → 表格导航 → 行缩进」优先级不可绕；#427 收窄为裸 Tab 与 Shift+Tab 段，ctrl/alt/meta+Tab 放行——宿主/OS 占用组合不保证事件可达）、too-many（#450 默认绑定条数封顶 4，按原始数组长度计数）、非法 chord 等明确拒绝码；普通 API 拒绝不算故障。

签名事实源：`src/shared/addonCommands.ts`

```ts
/** 组件命令注册形状（sdk.commands.register 的入参；页面 SDK 专用——
 *  回调不进协议，宿主/设置页只消费 AddonCommandReport） */
export interface AddonCommandDefinition {
  /** 组件内局部 ID（无点号；命名空间前缀由平台注入） */
  id: string
  /** 用户可见标题（自由文本——组件文案不进 Vsidian 内置字典，ADR 5.5；
   *  封顶 ADDON_DISPLAY_TEXT_MAX，超限注册拒绝——#395 P3） */
  title: string
  /** 生效模式（由代码声明） */
  mode: BindingMode
  /** 是否写操作（缺省 false：写操作快捷键仅在 Live 正文接管宿主绑定，
   *  源码模式与设置页输入不接管——沿键位注册表 writes 门控） */
  writes?: boolean
  /** 可选默认绑定（默认未绑定允许；Tab 拒绝——见模块头） */
  defaultBindings?: readonly string[]
}

/** 命令注册结果（SDK 注册面返回；拒绝原因可辨认——普通 API 拒绝不算故障） */
export type AddonCommandRegisterResult =
  | { ok: true; commandId: string }
  | { ok: false; reason: string }

/** 协议上报的命令形态（webview → 宿主全量对账；序列化安全——无函数） */
export interface AddonCommandReport {
  /** 命名空间完整 ID（键位路由、菜单提示与宿主命令注册共用） */
  commandId: string
  addonId: string
  localId: string
  title: string
  mode: BindingMode
  writes: boolean
  /** 归一化后的默认绑定（注册期已拒 Tab 与非法 chord；归一后去重保留首现
   *  序——#449；空数组 = 默认未绑定） */
  defaults: readonly string[]
}

/** 局部 ID 拒绝码 */
export type AddonLocalIdProblem = 'empty' | 'dot' | 'too-long' | 'invalid-chars'

/** 默认绑定拒绝码（tab-forbidden = #125 Tab 固定链；too-many = #450 条数超限） */
export type AddonDefaultBindingsProblem = 'not-string' | 'invalid-chord' | 'tab-forbidden' | 'too-many'
  | 'escape-forbidden' | 'history-forbidden'
```

签名事实源：`src/shared/addonPage.ts`

```ts
/** T10（#359）SDK 命令面（仅编辑器页）：注册自己的可绑定命令——操作进入
 *  统一快捷键管理（冲突检查/绑定/清空/恢复），命令面板经宿主命令可达。
 *  命名空间由平台注入（`<addonId>.<localId>`）；同名注册与非法形状明确
 *  拒绝（普通 API 拒绝，不算故障）。
 *  #427 起回调携带目标视图句柄：执行时刻由平台解析当前活动视图（焦点
 *  嵌入内部 Live → 该实例，否则主正文；无活动视图 null）——组件无需
 *  自建焦点探针防御链。 */
export interface AddonSdkCommandsFacet {
  register(def: AddonCommandDefinition, handler: (target: AddonViewHandle | null,
    accepted?: AddonSuggestionCommandContext) => void): AddonCommandRegisterResult & { dispose(): void }
}
```

**验证**：`test/unit/addonCommands.test.ts`、`test/unit/addonCommandService.test.ts`、`test/integration/suite/addonT10Cases.ts`、`test/browser/addonT10Commands.mjs`

### `menus-register` 菜单项注册

**分层**：稳定 API 面（发行状态见台账与条目说明） · **执行端**：编辑器页 · **引入**：#359（T10）

**目标**：向统一右键菜单新增自己的菜单项：组件簇（addon.<组件 ID>）追加在内置三簇之后；label 自由文本，iconKey 须已在平台图标 key 表登记（组件不能注入新图标资产）。

语义要点：
- **适用模式**：when / enable 谓词输入为打开菜单时采集的结构化快照（MenuContextSnapshot）；结构敏感区置灰的安全降级矩阵由组件自行声明。
- **错误与拒绝**：label 空、icon-key 未登记、command 局部 ID 非法等明确拒绝。不提供覆写/隐藏/接管内置菜单项的任何入口（ADR-0012 菜单边界；结构性免疫：局部 ID 禁点号，传入的 id 不可能成为内置或另一组件的身份）。
- **谓词输入的场景命中负载**：快照自 #436 起含三类可选场景命中负载，谓词可直接消费：table（表格网格坐标——内容行/列索引、行列总数、表格行区间、引用层级一致性；仅 zone=table 且解析树接管该表时在场，残缺表缺省）、link（链接族类 wikilink/link/autolink/loose + 目标原文 + 显示文字 + 源区间；仅 zone=normal 且命中时在场，嵌入 ![[…]] 与代码上下文/头区不采集）、graphic（图形块围栏行区间/语言/源码/svg 取图能力 + #438 起的渲染成功探针 rendered〔错误降级 false，探针不可得缺省〕；仅 zone=graphic 时在场）。负载只在对应 zone 出现——结构敏感区不采链接与安全降级矩阵对齐。

签名事实源：`src/shared/addonCommands.ts`

```ts
/** 组件菜单项注册形状（sdk.menus.registerItem 的入参） */
export interface AddonMenuItemDefinition {
  /** 组件内局部 ID（无点号） */
  id: string
  /** 菜单项文字（自由文本） */
  label: string
  /** 图标 key（须已在 CONTEXT_MENU_ICON_KEYS 登记——组件不能注入新图标
   *  资产；未登记 key 注册拒绝，与内置项「两表同步」约束同口径） */
  iconKey?: string
  /** 簇内排序键（缺省 0，稳定排序） */
  order?: number
  /** 挂接的命令局部 ID（缺省 = id；命名空间化后作菜单执行键） */
  command?: string
  /** 上下文显隐谓词（缺省可见；输入为打开菜单时采集的结构化快照） */
  when?: MenuPredicate
  /** 置灰谓词（缺省可用；结构敏感区置灰的安全降级矩阵由组件自行声明） */
  enable?: MenuPredicate
}

/** 菜单项形状校验：返回拒绝码；null = 通过 */
export function addonMenuItemProblem(def: AddonMenuItemDefinition): AddonMenuItemProblem | null {
  const idProblem = addonLocalIdProblem(def.id)
  if (idProblem !== null) {
    return idProblem
  }
  if (typeof def.label !== 'string' || def.label.length === 0) {
    return 'label-empty'
  }
  if (def.label.length > ADDON_DISPLAY_TEXT_MAX) {
    return 'label-too-long'
  }
  if (def.iconKey !== undefined && !(CONTEXT_MENU_ICON_KEYS as readonly string[]).includes(def.iconKey)) {
    return 'icon-key'
  }
  if (def.command !== undefined && addonLocalIdProblem(def.command) !== null) {
    return 'command-local-id'
  }
  return null
}
```

签名事实源：`src/shared/addonPage.ts`

```ts
/** T10（#359）SDK 菜单面（仅编辑器页）：新增自己的右键菜单项——组件簇
 *  （addon.<组件 ID>）追加在内置三簇之后；label 自由文本、iconKey 须在
 *  平台图标 key 表。不提供覆写/隐藏/接管内置菜单项的任何入口（ADR-0012
 *  菜单边界）。 */
export interface AddonSdkMenusFacet {
  registerItem(def: AddonMenuItemDefinition): {
    ok: boolean
    reason?: string
    /** 命名空间菜单项 ID（ok 时给出） */
    id?: string
    dispose(): void
  }
}
```

**验证**：`test/unit/addonCommands.test.ts`、`test/integration/suite/addonT10Cases.ts`、`test/browser/addonT10Commands.mjs`

### `ui-buttons-panels` 工具栏按钮与面板

**分层**：稳定 API 面（发行状态见台账与条目说明） · **执行端**：编辑器页 · **引入**：#360（T11）

**目标**：往平台预定义挂载点新增自己的界面元素：按钮唯一合法槽是工具栏左组尾部容器，面板唯一宿主是主编辑区尾部 dock（面板 chrome 与 dock 样式归平台，内容根内部样式归组件）。按钮动作二选一：挂接已注册命令（点击经命令体系执行、键位徽章取生效绑定）或自带回调。

语义要点：
- **适用模式**：缺省 both；不匹配模式的按钮撤下（注册保留、切回重挂），不符面板强制关闭（不自动复活）。
- **生命周期**：面板关闭（用户或组件 close）即容器移除、内容根脱挂——迟到结果结构上不可见；mount 异常回收并移除注册（不留半装配）；onClick/unmount 异常吞掉留痕（运行期回调异常不升级为全组件故障）；停用/故障/代次释放整组件回收。
- **错误与拒绝**：duplicate-button / duplicate-panel、slot-unknown（槽位白名单外——内置界面/侧栏/设置框架不可挂）、action-conflict / action-missing（动作二选一）、局部 ID 含点等明确拒绝。
- **自动规则**：onClick 与面板 target 由平台注入当前活动视图句柄（焦点所在嵌入内部 Live → B，否则主正文 A——T06 句柄语义，操作归当前目标文档）。

签名事实源：`src/shared/addonUi.ts`

```ts
/** 按钮槽位白名单：当前唯一合法挂载点（其余值注册拒绝——内置界面/侧栏/
 *  设置框架等不可挂；未来新槽位在此登记并同步 styleContract 条目） */
export const ADDON_UI_BUTTON_SLOTS = ['toolbar'] as const

/** 组件按钮注册形状（sdk.ui.registerButton 的入参） */
export interface AddonUiButtonDefinition {
  /** 组件内局部 ID（无点号；命名空间前缀由平台注入） */
  id: string
  /** 用户可见标题（自由文本——aria/提示承载；组件文案不进 Vsidian 内置字典；
   *  封顶 ADDON_DISPLAY_TEXT_MAX，超限注册拒绝——#395 P3） */
  label: string
  /** 挂载槽位（缺省 toolbar；白名单见 ADDON_UI_BUTTON_SLOTS） */
  slot?: AddonUiButtonSlot
  /** 生效模式（缺省 both；不匹配模式的按钮从挂载点撤下） */
  mode?: BindingMode
  /** 槽内排序键（缺省 0，稳定排序） */
  order?: number
  /** 挂接的命令局部 ID（点击经命令体系执行——须为本组件已注册命令） */
  command?: string
  /** 按钮显示文本（缺省 label；单字符/emoji/短词皆可；封顶同 label） */
  iconText?: string
}

/** 组件面板注册形状（sdk.ui.registerPanel 的入参；面板宿主容器是平台
 *  dock——定义形状上无挂载位置字段，界面接管在结构上不可表达） */
export interface AddonUiPanelDefinition {
  /** 组件内局部 ID（无点号） */
  id: string
  /** 面板标题（自由文本——平台面板标题栏展示；封顶 ADDON_DISPLAY_TEXT_MAX，
   *  超限注册拒绝——#395 P3） */
  title: string
  /** 生效模式（缺省 both；不匹配模式的面板强制关闭并回收挂载） */
  mode?: BindingMode
  /** 面板打开时调用（平台提供内容根元素；迟到结果落进已关闭面板的 root
   *  不可见——root 已脱挂） */
  mount(root: unknown, target: AddonUiTargetGetter): void
  /** 面板关闭时调用（可选；重复释放无害） */
  unmount?(root: unknown): void
}

/** 目标句柄获取器（按钮回调与面板 mount 收到）：每次调用动态解析**当前
 *  活动视图**（焦点所在的嵌入内部 Live 或主正文——T06 句柄语义：在引用
 *  B 中操作归 B 不误改父 A）；视图不在场（面板销毁/阅读态只读时）null */
export type AddonUiTargetGetter = () => AddonViewHandle | null
```

签名事实源：`src/shared/addonPage.ts`

```ts
/** T11（#360）SDK 界面面（仅编辑器页）：往**平台预定义挂载点**新增自己
 *  的工具栏按钮与面板——不把内核容器、内置界面、菜单或设置框架交给作者
 *  接管（按钮槽位白名单、面板 dock 唯一宿主）。按钮动作二选一：挂接 T10
 *  已注册命令或自带回调（携当前活动视图句柄——T06 语义，在引用 B 中操作
 *  归 B 不误改父 A）；面板 mount/unmount 管内容根生命周期。随所属视图
 *  模式切换与组件退出完整回收（停用/故障/代次释放本页闭环）。 */
export interface AddonSdkUiFacet {
  /** 注册工具栏按钮（slot 缺省 toolbar——白名单外值拒绝） */
  registerButton(
    def: AddonUiButtonDefinition,
    onClick?: (target: AddonViewHandle | null) => void,
  ): {
    ok: boolean
    reason?: string
    /** 命名空间按钮 ID（ok 时给出） */
    id?: string
    dispose(): void
  }
  /** 注册面板（默认关闭；返回句柄含开闭控制——dispose 后全部拒绝） */
  registerPanel(def: AddonUiPanelDefinition): {
    ok: boolean
    reason?: string
    /** 命名空间面板 ID（ok 时给出） */
    id?: string
    dispose(): void
    open(): boolean
    close(): boolean
    isOpen(): boolean
  }
}
```

**验证**：`test/unit/addonUi.test.ts`、`test/unit/addonUiRuntime.test.ts`、`test/integration/suite/addonT11Cases.ts`、`test/browser/addonT11Ui.mjs`

## 7. 粘贴转换

**能力范围**：声明式粘贴规则注册与富文本粘贴的 HTML→Markdown 转换接管（#541 T01 基础链路）

### `paste-rules-register` 声明式粘贴规则注册（enable 生命周期）

**分层**：稳定 API 面（发行状态见台账与条目说明） · **执行端**：组件宿主代码 · **引入**：#541（T01）；#542（T02 正则/条件/嵌套）

**目标**：组件在宿主运行生命周期（enable 上下文的 paste 面）登记可序列化粘贴转换规则：全部已打开与新打开的编辑器页面共用同一组有效规则，在富文本粘贴的 HTML→Markdown 遍历中消费——来源特化元素（如带私有属性的 span）可恢复为 Markdown 链接等结构，来源识别不进入内核。

语义要点：
- **适用模式**：只作用于富文本粘贴链（HTML 载荷）；显式纯文本粘贴、代码/表格上下文与 plain 等值守卫不经规则。转换成功参与 hasFormatting 判定，最终结果与 plain 相同时仍走一次撤销路径。
- **坐标与数据形状**：规则语言为可序列化数据：匹配（标签名相等、属性条件全与——缺失与空串区分——＋可选条件树）＋取值槽（元素文本/指定属性/子内容转换结果/正则捕获组）＋模板产出（{{name}} 槽引用；字面部分是作者声明的静态 Markdown 结构不转义，文本/属性/捕获组槽按内置转义，URL 槽经既有 safeUrl 策略，children 槽不二次转义）或显式丢弃。正则为数据声明 pattern＋受限 flags（i/m/s/u，禁 g/y 有状态修饰符），注册时编译校验；捕获组取值支持整匹（组 0）/数字组/命名组，组引用越界或命名组缺失即拒绝。条件为 all/any/not 树（叶子：属性存在/相等、属性值正则、元素文本正则；空组合、非法节点与隐式真值形态拒绝）。嵌套转换在 children 槽声明子规则集（与顶层同一声明语言，ID 为槽内局部；子元素先子规则后内置，只沿子节点下降）。未知字段一律显式拒绝，不静默当成已声明形态。
- **生命周期**：有效规则按优先级降序、组件稳定 ID 升序、规则稳定 ID 升序确定性执行（缺省优先级 0，顺序不取决于页面装载先后；children 子规则集递归同序）；对同一元素依次尝试、首条成功接管、单条失败继续、全部未成功回内置转换；内置 SCRIPT/STYLE 等忽略规则先行生效，组件规则不能复活已忽略节点；嵌套求值期间外层规则集不参与（不按规则 ID 回跳或再次转换自身）。停用、故障、单组释放与代次结束撤回相应规则并广播新快照（版本单调、内容等值不递增）；一次粘贴在使用开始时捕获快照，转换中不拼接两个注册代次，迟到旧版本快照不回退。预算集中定义：每组件至多 256 条规则声明（含嵌套子规则合计）、条件组合层级与规则嵌套层级各至多 16、单条规则条件树至多 64 节点、单次粘贴求值步数至多 100,000（规则尝试/条件节点/正则执行各计一步，超限停用规则、内置转换继续）。正则实现为运行环境原生 RegExp：同步、单次执行不可中断——步数预算计执行次数不是可中断超时；正则输入（元素文本/属性值）超过 4,096 字符按必需取值缺失处理（本规则失败，不截断不改写）。
- **错误与拒绝**：四种可辨认拒绝：invalid-declaration（形状/未知操作/未知字段/非法正则——编译失败、flags 越集、组引用越界或命名组缺失——/空条件组合/条件或嵌套超深超节点数）/ duplicate-id / too-many / released（已终结代次的迟到注册）——普通 API 拒绝不算组件故障；整批拒绝不部分安装。
- **自动规则**：inlineMath 只接受 true，且须为独占模板的非 URL 文本槽。取命中元素内非块级 MathML 的 application/x-tex 注解，不做正文转义。宿主去除两端空白并以单美元符号包裹 TeX，必要时与邻接行内内容隔开。缺失、空白、跨行或不安全定界符回到下一规则或内置转换。blockMath: true 同样须是独占模板的非 URL 文本槽，不能与 inlineMath 共用。只读块级 MathML 的 application/x-tex 注解，保留 TeX 内部换行，用独立双美元定界行写入。注解缺失、空白、含双美元或在来源 HTML 表格、链接内让位；粘贴落点不能保留块结构时用原始纯文本。旧宿主拒绝尚不支持的整批声明，建议同现有规则分批登记。

签名事实源：`src/shared/addonPasteRules.ts`

```ts
/** 作者提交的规则声明（来源组件与代次由平台注入，声明不带身份字段） */
export interface AddonPasteRuleDeclaration {
  /** 组件内稳定规则 ID（禁点号——不伪造跨组件身份） */
  readonly id: string
  /** 可选整数优先级（缺省 0；排序见 orderAddonPasteRules） */
  readonly priority?: number
  readonly match: AddonPasteRuleMatch
  readonly output: AddonPasteRuleOutput
}

/** 匹配：标签名相等 + 属性条件全与 + 可选条件树（三处同时满足才匹配） */
export interface AddonPasteRuleMatch {
  /** 标签名（大写形态与 DOM tagName 对齐；校验时规整） */
  readonly tag: string
  /** 属性条件列表（全部满足才匹配；至多 8 条） */
  readonly attributes?: readonly AddonPasteRuleAttributeCondition[]
  /** 条件树（#542 T02；根可为组合节点或叶子谓词，与 attributes 全与组合） */
  readonly condition?: AddonPasteConditionNode
}

/** 产出：Markdown 结构模板或显式丢弃（空产出只有显式丢弃才算成功） */
export type AddonPasteRuleOutput =
  | {
    readonly kind: 'template'
    /** 模板中的 {{name}} 引用槽；字面部分是作者声明的静态 Markdown 结构 */
    readonly template: string
    readonly slots: Readonly<Record<string, AddonPasteSlot>>
  }
  | { readonly kind: 'discard' }

/** 模板槽：url=true 经现有 safeUrl 策略（children 来源无 URL 语义，拒绝） */
export interface AddonPasteSlot {
  readonly source: AddonPasteSlotSource
  readonly url?: boolean
  /** 只可用于独占模板的文本槽（非 URL）：从非块级 MathML 取 TeX 并写入行内围栏。 */
  readonly inlineMath?: true
  /** 同样须独占模板；从块级 MathML 取 TeX 并写入独立的公式块。 */
  readonly blockMath?: true
}

/** 槽取值来源：元素文本 / 指定属性 / 子内容转换结果 / 正则捕获组 */
export type AddonPasteSlotSource =
  | { readonly kind: 'text' }
  | { readonly kind: 'attribute'; readonly name: string }
  | {
    /** 子内容转换结果；rules 声明嵌套子规则集（先子规则后内置，仅沿子节点下降） */
    readonly kind: 'children'
    readonly rules?: readonly AddonPasteNestedRule[]
  }
  | { readonly kind: 'text-regex'; readonly regex: AddonPasteRegex; readonly group: number | string }
  | { readonly kind: 'attribute-regex'; readonly name: string; readonly regex: AddonPasteRegex; readonly group: number | string }

/** 正则声明：数据形态 pattern 与受限 flags（注册时编译校验，不执行字符串代码） */
export interface AddonPasteRegex {
  readonly pattern: string
  readonly flags?: string
}

/** 条件叶子谓词：属性存在/相等（基础谓词）或正则谓词（属性值/元素文本） */
export type AddonPastePredicate =
  | { readonly kind: 'attribute'; readonly name: string; readonly value?: string }
  | { readonly kind: 'attribute-regex'; readonly name: string; readonly regex: AddonPasteRegex }
  | { readonly kind: 'text-regex'; readonly regex: AddonPasteRegex }

/** 条件组合节点：all/any/not（空组合与非法节点在注册时拒绝） */
export type AddonPasteCondition =
  | { readonly all: readonly AddonPasteConditionNode[] }
  | { readonly any: readonly AddonPasteConditionNode[] }
  | { readonly not: AddonPasteConditionNode }

/** 条件树节点：叶子谓词或组合节点 */
export type AddonPasteConditionNode = AddonPastePredicate | AddonPasteCondition

/**
 * 嵌套规则（children 槽子规则集成员；与顶层规则同一声明语言，id 为槽内
 * 局部）。作者声明形态：priority 可选（缺省 0，排序语义同顶层规则）。
 */
export interface AddonPasteNestedRule {
  /** 槽内局部规则 ID（同集合内唯一；不与顶层或其他集合冲突） */
  readonly id: string
  /** 可选整数优先级（缺省 0；子集内按优先级降序、ID 升序） */
  readonly priority?: number
  readonly match: AddonPasteRuleMatch
  readonly output: AddonPasteRuleOutput
}

/** 注册结果（普通 API 拒绝不算组件故障；dispose 重复调用无害） */
export type AddonPasteRulesRegisterResult =
  | { ok: true; dispose(): void }
  | { ok: false; reason: 'invalid-declaration' | 'duplicate-id' | 'too-many' | 'released'; detail?: string }

/** 广播到编辑器页面的有效规则快照（version 单调递增，内容等值不递增） */
export interface AddonPasteRulesSnapshot {
  readonly version: number
  readonly rules: readonly AddonPasteRule[]
}

/** 规则声明每组件数量上限（规格 §4.4：每组件至多 256 条；嵌套子规则计入总量） */
export const ADDON_PASTE_RULES_MAX_PER_ADDON = 256

/** 表达式嵌套深度上限（条件组合层级与规则嵌套层级共用；叶子谓词不另计层） */
export const ADDON_PASTE_RULES_MAX_DEPTH = 16

/** 每次粘贴累计规则/表达式求值步数上限（超限停用规则，内置转换继续） */
export const ADDON_PASTE_RULES_EVAL_STEP_BUDGET = 100_000

/** 单个正则 pattern 长度上限 */
export const ADDON_PASTE_RULES_REGEX_PATTERN_LIMIT = 1024

/** 单次正则执行的输入长度上限（元素文本/属性值超限 → 本规则失败，不截断） */
export const ADDON_PASTE_RULES_REGEX_INPUT_LIMIT = 4096

/** 单条规则条件树节点总数上限（组合节点与叶子谓词合计） */
export const ADDON_PASTE_RULES_CONDITION_NODES_LIMIT = 64

/**
 * 捕获组探测（注册校验消费；宿主与页面同源事实）。编译失败返回 null；
 * 成功返回捕获组数与命名组名集合。实现：以 `(?:pattern)|` 包装后对空串
 * 执行一次——空右枝保证匹配必然成功，结果数组长度减一即捕获组数，
 * groups 键即命名组集合。
 */
export function addonPasteRegexGroupInfo(pattern: string, flags?: string): { count: number; names: ReadonlySet<string> } | null {
  try {
    const probe = new RegExp(`(?:${pattern})|`, flags ?? '')
    const result = probe.exec('')
    if (result === null) return null
    return { count: result.length - 1, names: new Set(result.groups ? Object.keys(result.groups) : []) }
  } catch {
    return null
  }
}

/**
 * 整批校验（规格 §4.1：批内 ID 重复、非法正则、未知操作或超预算声明
 * 整批拒绝，不部分安装）。输入为作者原始声明（unknown）；输出为规整后
 * 的规则（addonId 由宿主注入，不在此伪造）。规则总量按「顶层 + 嵌套
 * 子规则」合计对照每组件 256 条预算。
 */
export function validateAddonPasteRuleDeclarations(
  declarations: readonly unknown[],
  context: AddonPasteRuleValidationContext = {},
): AddonPasteRuleValidationResult {
  if (!Array.isArray(declarations)) {
    return { ok: false, reason: 'invalid-declaration', detail: 'declarations must be an array' }
  }
  if (declarations.length + (context.currentCount ?? 0) > ADDON_PASTE_RULES_MAX_PER_ADDON) {
    return { ok: false, reason: 'too-many', detail: `每组件至多 ${ADDON_PASTE_RULES_MAX_PER_ADDON} 条规则` }
  }
  const budget: OutputBudget = { count: { value: context.currentCount ?? 0 }, depth: 1 }
  return validateRuleBatch(declarations, new Set(context.existingIds ?? []), budget)
}

/**
 * 有效规则确定性排序（规格 §4.3）：优先级降序、组件稳定 ID 升序、规则
 * 稳定 ID 升序；缺省优先级 0。顺序不取决于异步页面脚本装载先后——宿主
 * 构造快照与页面求值共用本函数；children 槽的嵌套子规则集同步递归规整
 * （子集内同序语义，#542 T02）。
 */
export function orderAddonPasteRules(rules: readonly AddonPasteRule[]): readonly AddonPasteRule[] {
  const ordered = [...rules].sort(compareRuleOrder)
  // 嵌套子规则集递归排序（仅当存在 children 槽携带规则时重建对象）
  return ordered.map((rule) => {
    const normalized = normalizeNestedRule(rule)
    return normalized === (rule as unknown as AddonPasteNestedRule) ? rule : ({ ...normalized, addonId: rule.addonId } as AddonPasteRule)
  })
}
```

签名事实源：`src/host/addons/addonRegistry.ts`

```ts
/**
 * 粘贴规则注册面（#541 T01，enable 生命周期；声明式粘贴转换规格 §4.1）。
 * 声明为可序列化数据（形状见 shared/addonPasteRules）；来源组件身份由
 * 平台注入，作者不能冒充其他组件。整批校验：批内 ID 重复、未知操作或
 * 超预算声明整批拒绝（普通 API 拒绝不算组件故障），不部分安装。停用/
 * 故障/代次结束撤回本生命周期全部规则。
 */
export interface AddonPasteRulesContextApi {
  /**
   * 登记一批粘贴转换规则；返回普通注册结果与释放句柄（dispose 只移除
   * 本批，重复调用无害）。已终结代次的迟到注册拒绝 released。
   */
  registerRules(declarations: readonly unknown[]): AddonPasteRulesRegisterResult
}
```

**验证**：`test/unit/addonPasteRules.test.ts`、`test/unit/addonRuntimePasteRules.test.ts`、`test/unit/htmlToMarkdownPasteRules.test.ts`、`test/unit/richPasteAddonRules.test.ts`、`test/browser/addonPasteRules.mjs`、`test/browser/richPasteUndoHost.mjs`、`test/integration/richPasteHostSuite.ts`、`test/integration/addonFixtures/addon-paste-rules/extension.js`


---

由 src/shared/addonApiCatalog.ts 与各事实源声明生成（scripts/genAddonApiRef.mjs）；产物一致性由 test/unit/addonApiRefGen.test.ts 钉住。

