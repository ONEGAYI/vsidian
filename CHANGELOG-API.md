# API Changelog

本文件记录 Vsidian 附加组件公开 API 面向调用者的可见行为变更：新增能力面、语义与参数修订、拒绝原因、预算与兼容边界。内部实现（模块拆分、性能手段、测试与文档调整）不在此记录。

- API 版本独立于 Vsidian 本体版本号，但**发行点与本体重合**：API 随扩展一起打包分发，本体每次发布即 API 的发行点。开发中的变更记入顶部 `## Unreleased - 开发中` 段；本体发布时该段非空（本周期有调用者可见的 API 变更）即随发版升版转正为 `## <API 版本> - <日期>` 段，并在顶部重建空 Unreleased 段。
- 升版幅度按变更性质：新增能力与兼容性修订升次版本，破坏性变更（签名/语义不兼容、移除）升主版本并按移除规则评估。每项能力按首次正式弃用时的承诺计算等待期，移除前还须已发行两个后续 API 次版本。生效边界与版本状态见[公开 API 参考](docs/addons/api-reference.md#稳定-api-移除规则)，以 `src/shared/addonApiCatalog.ts` 的发行台账（`ADDON_API_RELEASES`）为准。
- 接口签名与逐条语义以[公开 API 参考](docs/addons/api-reference.md)为准（从事实源生成，不手改）；本日志只回答「这一版变了什么」。

## Unreleased - 开发中

## 1.13.0 - 2026-12-20

随 Vsidian 1.26.0 发行。主题登记新增编辑器主题与图表预览能力，已有图表主题声明无需修改（[#902](https://github.com/ONEGAYI/vsidian/pull/902)）。

- 图表主题可在 `context.themes.register` 中提供 `badge` 和 `preview`，支持明暗样图或预设图表源码。已有 Mermaid 渲染器支持无来源 SVG 导出时，悬停可请求一张示例图。见[图表主题灯牌](docs/addons/guide/renderers-and-themes.md#图表主题与主题环境)。
- 宿主 `enable` 中的 `context.themes.register` 支持 `kind: 'editor'` 声明：指定主题名称、明暗色板、排版、灯牌文字或矢量路径，以及悬停时展示的 Markdown。与图表主题可混合登记、独立选择；再次登记仍整批替换。见[调用示例](docs/addons/guide/renderers-and-themes.md#登记编辑器主题)。
- 运行实例失效后，尚未完成的通道请求返回 `{ ok: false, reason: 'rejected' }`，旧回调抛错不再暂停新实例。`setup` 注册的通道仍可跨启停使用（[#904](https://github.com/ONEGAYI/vsidian/pull/904)）。

## 1.12.0 - 2026-12-19

随 Vsidian 1.25.0 发行（[#895](https://github.com/ONEGAYI/vsidian/pull/895)），扩展输入联想键盘仲裁、会话信号、确认命令上下文与禁用候选能力，统一命令默认绑定的历史键与退出键保护，并新增原生候选单元格自绘实验入口 `suggestionCell` 1.0.0。既有接口保持兼容。

### 新增能力

- 输入联想（`sdk.suggestions.register`）新增按需订阅组合键与控件区按键、读取规范键名快照及区分查询与面板生命周期的会话信号；确认动作返回自有命令时，命令回调可从可选第二参获取来源上下文、实际确认项、阶段、当前筛选标签与确认键（同步执行成功后关闭会话，且命令写回不重新触发联想）。
- 输入联想候选新增禁用态与不可用原因提示、初始高亮策略及搜索框驱动符号网格导航；高亮禁用项或无可确认项时，默认确认键（Enter / Tab）不触发确认并回落编辑器。

### 兼容性修订

- 命令默认绑定校验（`sdk.commands.register`）逐段保护撤销/重做与退出键（Esc），新增 `history-forbidden`、`escape-forbidden` 拒绝码；同时支持绑定带修饰键的控制键组合（如 `Ctrl+Enter`、`Shift+Backspace`）。

### 新增实验入口

- 新增实验入口 `sdk.experimental.suggestionCell` 1.0.0：在隔离容器内仅重绘原生候选条目内容，保留平台原生导航、焦点、点击与确认语义；须在清单独立声明版本，不与 `suggestionRender` 的 `list`、`panel` 自绘同时使用。

## 1.11.0 - 2026-12-16

- 稳定 API 移除规则：自本版正式发行起，首次发布弃用声明及替代方案的能力须满 5 天；以前的声明仍须满 30 天，重新公告不改变起点。两者均须在移除前已发行至少两个后续 API 次版本。

随 Vsidian 1.23.0 发行（[#883](https://github.com/ONEGAYI/vsidian/pull/883)），将五项编辑器页实验入口转为稳定顶层入口，新增 Callout 类型登记、统一输入联想平台与双链查询委托服务，并新增三项输入联想实验入口。既有接口保持兼容。

### 稳定化转正

- 编辑器页的 `sdk.cm6`、`sdk.headingFold`、`sdk.viewIdentity`、`sdk.syntax`、`sdk.hostSettings` 转为稳定入口。旧路径 `sdk.experimental.*` 保留并共用同一实例。兼容旧版的组件请保留相应实验声明，见[迁移指南](docs/addons/guide/experimental-and-contracts.md#五个编辑器页接口迁移)。

### 新增能力

- 新增宿主运行上下文的可选入口 [`callouts.register`](docs/addons/guide/renderers-and-themes.md#登记-callout-类型)（[#862](https://github.com/ONEGAYI/vsidian/issues/862)）。组件可独立声明类型、颜色、图标、别名和中文名；注册冲突会返回原因，停用或故障自动撤回。不要求页面脚本或实验声明。
- 编辑器页新增稳定入口 `sdk.suggestions?.register`（[#865](https://github.com/ONEGAYI/vsidian/issues/865)）。组件声明触发前缀、用途与同步候选，不必声明实验接口。平台按组件和局部 ID 隔离注册，在实际编辑的 Live 实例里展示候选，确认时替换整个字段并按 `cursorOffset` 设置光标。见[输入联想样例](docs/addons/guide/editing-behaviors-and-commands.md#输入联想)。
- 输入联想（[#869](https://github.com/ONEGAYI/vsidian/issues/869)）可按[语法位置、选区与触发起因](docs/addons/guide/editing-behaviors-and-commands.md#按语法位置和按键触发)匹配。原有字面前缀继续可用；另支持局部正则、同步回调、移入和可改绑的专用键。`on: []` 配合 `shortcut` 只接受直达。
- 输入联想按 `purpose` 选择[生效来源与顺序](docs/addons/guide/editing-behaviors-and-commands.md#选择联想用途与来源)（[#872](https://github.com/ONEGAYI/vsidian/issues/872)）。声明 `wikilink` 或 `callout` 只增加可选来源，不自动接管；关闭整个用途时禁用所有来源。
- 输入联想（[#870](https://github.com/ONEGAYI/vsidian/issues/870)）新增异步结果与分帧刷新、按阶段处理按键和确认、连续插入与同组件命令。既有单参数查询回调和数组返回值仍可用。见[异步候选与连续插入](docs/addons/guide/editing-behaviors-and-commands.md#异步候选与连续插入)。
- 输入联想可选 `controls`（[#873](https://github.com/ONEGAYI/vsidian/issues/873)）：用稳定接口加入搜索框、筛选标签、按钮、候选预览与提示。查询和动作的 `filter` 返回当前标签 ID，候选的 `preview` 提供预览文字。见[独立搜索与控件](docs/addons/guide/editing-behaviors-and-commands.md#独立搜索与控件)。
- 双链联想（[#874](https://github.com/ONEGAYI/vsidian/issues/874)）新增 [`request.wikilink.files`](docs/addons/guide/editing-behaviors-and-commands.md#重排双链文件候选)。组件可重排文件列表，确认时把当前候选交给平台处理三档路径、锚点与默认显示文字。/ Selected wikilink providers can reorder file results and delegate acceptance to the editor.
- 双链联想（[#878](https://github.com/ONEGAYI/vsidian/issues/878)）支持[标题查询与字段转阶段](docs/addons/guide/editing-behaviors-and-commands.md#从文件继续选择标题)。按 `wikilink.stage` 区分 `files` 与 `headings`，同名标题可按行号区分。/ Selected providers can reuse heading queries, field transitions and duplicate-title warnings.
- 双链联想（[#880](https://github.com/ONEGAYI/vsidian/issues/880)）支持[查询块并委托确认](docs/addons/guide/editing-behaviors-and-commands.md#选择带或不带-id-的块)。`wikilink.stage === 'block'` 时可调用 `blocks()`，复用已有 ID 或在确认时由平台补写。/ Selected providers can query blocks and delegate ID creation without receiving write access to other notes.

### 新增实验入口

- 新增实验入口 [`sdk.experimental.suggestionPreview` 1.0.0](docs/addons/guide/experimental-and-contracts.md#联想正文临时预览experimentalsuggestionpreview)（[#876](https://github.com/ONEGAYI/vsidian/issues/876)）。显式声明后可按联想 ID 绑定正文临时预览，浏览候选不提交编辑。仅使用稳定联想的组件无需改动。
  - **English**: Opt in to `suggestionPreview` 1.0.0 to preview insertion text or Callout styling by suggestion ID. Existing stable providers require no changes.
- [联想网格与分栏](docs/addons/guide/editing-behaviors-and-commands.md#联想网格与分栏)（[#877](https://github.com/ONEGAYI/vsidian/issues/877)）：实验入口 `suggestionLayout@1.0.0` 可按阶段重排已注册的控件，支持行列嵌套、区域滚动和自适应网格。需在清单声明兼容范围；稳定列表和常用控件不依赖此入口。
- 新增实验入口 [`suggestionRender`](docs/addons/guide/editing-behaviors-and-commands.md#联想槽位与面板自绘) 1.0.0（[#879](https://github.com/ONEGAYI/vsidian/issues/879)）。组件可在隔离容器内替换一个槽或整个面板内部，平台保留定位、轮换与确认。**Experimental**: Declare `suggestionRender` separately to render one slot or the panel interior. The platform retains positioning, cycling and acceptance.

## 1.10.0 - 2026-12-14

随 Vsidian 1.21.0 发行，新增按已核验程序路径动态登记安装依赖的能力，并放宽实时预览围栏来源在围栏外编辑时的生命周期。既有接口保持兼容，无新增实验入口。

### 新增能力

- `setup.tools.registerDynamic`（[#834](https://github.com/ONEGAYI/vsidian/pull/834)）按用户已核验的程序路径补充相对安装文件。固定参数与依赖不变；合并清单沿用现有预算和隔离校验，依赖或文件身份变化需要重新授权。旧组件继续使用 `register`。

### 兼容性修订

- [实时预览的围栏来源](docs/addons/guide/renderers-and-themes.md#从围栏所在的笔记读取文件)（[#832](https://github.com/ONEGAYI/vsidian/pull/832)）：API 1.9.0 中，即使只编辑围栏外的文字，文档版本变化也会使来源失效。现在只要能连续跟踪同一未改写的围栏，原挂载就可继续接收在途结果和依赖通知。依赖逐次失效来清理状态的组件应改为按挂载管理任务，另行跟踪影响绘图的外部输入。围栏改写、退场、换代和撤权仍使来源失效；阅读、弹窗和单图取图仍按原版本校验。调用签名与授权范围不变。

## 1.9.0 - 2026-12-13

随 Vsidian 1.18.0 发行，新增图形渲染公共服务相关稳定能力（运行资源、系统工具路径、受控执行、围栏来源读取与依赖订阅、别名热更新、批量导出预检、设置定位与组合自绘控件），既有接口保持兼容。无新增实验入口。

### 新增

**围栏来源读取、依赖订阅、别名热更新与诊断定位（#796、#800、#804）**

- 渲染器可选择 `usesSource: true`，通过 [`sdk.renderers.references`](docs/addons/guide/renderers-and-themes.md#从围栏所在的笔记读取文件) 查询、读取和申请访问实际来源笔记引用的文件。A 嵌入 B 时，B 内围栏和弹窗按 B 解析；授权按组件隔离。不选择的提供者沿用原上下文和两个参数的 `exportSvg`（[#796](https://github.com/ONEGAYI/vsidian/issues/796)）。
- 选择 `usesSource` 的渲染器可在 Live 的 `mount` 和 `refresh` 中用可选的 [`revealLine(line, event)`](docs/addons/guide/renderers-and-themes.md#从诊断跳到围栏正文) 从诊断定位到本次围栏的正文。旧提供者和取图回调不变（[#796](https://github.com/ONEGAYI/vsidian/issues/796)）。
- `sdk.renderers.references` 新增可选的 [`watch` 和 `cachePartition`](docs/addons/guide/renderers-and-themes.md#订阅文件变化与隔离缓存)。渲染器可订阅本次挂载实际读取的文件，区分变更、删除和暂时不可访问，按可见性重绘。跨挂载缓存可按真实来源分区，复用前仍须核对授权和依赖（[#804](https://github.com/ONEGAYI/vsidian/issues/804)）。
- [代码块渲染器](docs/addons/guide/renderers-and-themes.md#热更新围栏别名)可分别选择 `aliases` 和 `caseInsensitive: true`。注册句柄可选的 `updateAliases(next)` 原位替换别名，不改变提供者身份。旧注册仍精确匹配，回调保留围栏的实际拼写（[#800](https://github.com/ONEGAYI/vsidian/issues/800)）。

**运行资源、系统工具路径与受控执行（#797、#801、#802）**

- 宿主新增可选的 [运行资源接口](docs/addons/guide/tools-and-resources.md#运行资源管理与读取)（[#797](https://github.com/ONEGAYI/vsidian/issues/797)）。`setup.runtimeResources` 管理本组件的锁定版本、预下载、目录和离线 ZIP；`enable.runtimeResources` 订阅状态并按名读取已验证文件，停用即失效。兼容旧宿主时先检测该入口。
- 宿主可用 `setup.runtimeResources.setCustomSource?.({ id, baseUrl })` 登记本次接入的 HTTPS 下载根，传 `undefined` 清除。标准资源行和批量预下载显式选用来源 ID，自动下载候选不变；旧的单次 `source: { baseUrl }` 调用仍可用（[#799](https://github.com/ONEGAYI/vsidian/issues/799)、[#797](https://github.com/ONEGAYI/vsidian/issues/797)）。
- [系统工具路径](docs/addons/guide/tools-and-resources.md#系统工具路径配置)（[#801](https://github.com/ONEGAYI/vsidian/issues/801)）：宿主用可选的 `setup.tools` 登记和复查程序。设置页检测 `settingsControls.toolPicker` 后，可向 `resource` 传入已登记的 `tool`；保留原有 `status` 和 `configure` 调用方式。路径只记在执行机，不代表执行授权。程序路径可用但安装不全时，`AddonToolState.missingRuntime` 可报告首个不可用的运行文件，修复后可重新检测。
- [按来源授权执行程序](docs/addons/guide/tools-and-resources.md#按来源运行已登记的程序)：宿主 `setup.tools.register(name, profile)` 固定参数和只读安装清单，页面通过可选的 `sdk.renderers.execution` 查询或运行，支持取消和逐步诊断。旧的单参数登记仍仅用于路径配置（[#802](https://github.com/ONEGAYI/vsidian/issues/802)）。
- [受控执行](docs/addons/guide/tools-and-resources.md#按来源运行已登记的程序)的 `query` 与 `run` 成功时可返回程序链分区键 `engineKey`。用于区分实际授权的引擎和依赖版本；仅本次执行不提供，不取代读取或执行授权（[#802](https://github.com/ONEGAYI/vsidian/issues/802)）。

**批量导出预检（#806）**

- 宿主围栏转换器可检测 `context.exportConverters?.supportsPreflight`，在 `register` 中提供 [`preflight`](docs/addons/guide/exports-paste-and-refs.md#围栏输出前集中确认权限) 声明本图的引用与程序。转换请求增加可选的 `location`、`output.read` 和 `output.run`。批次按实际来源确认一次，部分拒绝只影响相应围栏；旧转换器无需变更（[#806](https://github.com/ONEGAYI/vsidian/issues/806)）。

**组件设置跳转与组合自绘设置控件（#792、#799）**

- 编辑器页可用 [`sdk.settingsNavigation?.open(target, toast?)`](docs/addons/guide/settings-and-ui.md#从编辑器直达组件设置) 定位本组件已登记的定义或分组，并在目标页显示本地化轻提示。基础表单自动定位；自绘页在控件就绪后将 `onLocateTarget` 收到的原对象和控件传给 `sdk.settingsContext.revealTarget?.(target, element)`。两个入口均为可选稳定能力，旧宿主需先检测；既有搜索、作用域和设置读写方式不变（[#792](https://github.com/ONEGAYI/vsidian/issues/792)）。
- 自绘设置页新增可选的 [`sdk.settingsControls`](docs/addons/guide/settings-and-ui.md#组合自绘设置控件)，可独立使用 `expandable`、`status`、`resource` 和 `permission`，并可用 `settingsControls.managePermissions?.()` 直达本组件授权列表。运行包行直接管理本组件已登记的资源；权限行不代替宿主授权。完整自绘和旧 SDK 调用方式不变（[#799](https://github.com/ONEGAYI/vsidian/issues/799)）。

## 1.8.0 - 2026-12-03

随 Vsidian 1.14.0 发行，既有接口保持兼容。无新增实验入口。

### 新增

- 宿主 `enable` 上下文可通过可选的 `context.exportConverters.register`（[#732](https://github.com/ONEGAYI/vsidian/pull/732)）登记通用 Markdown 的嵌入图稿和代码围栏转换器。嵌入转换器可声明 `extensions` 预筛路径。
- 平台按需创建会话并协商 SVG/PNG，会话清理有时限；提供者异常或在途停用时，当前目标可由下一家接管。需要兼容旧宿主的组件，可先检测 `context.exportConverters` 是否存在。

## 1.7.0 - 2026-11-26

随 Vsidian 1.10.0 发行。既有引用接口保持兼容，无新增实验入口。

### 新增

- 可选的 `sdk.refViews.registerMarkdownPreview`（[#714](https://github.com/ONEGAYI/vsidian/pull/714)）为特定 Markdown 文件格式提供只读的全文嵌入预览，适用于实时预览和阅读模式。标题、块与行号定位、悬停预览和原文件的默认编辑器不变。
- 宿主切换目标、卸载预览或停用组件时，会终止旧挂载并撤下容器。组件可以先检测接口是否存在，在旧宿主中保留其他功能。

## 1.6.0 - 2026-11-23

随 Vsidian 1.9.0 发行，既有粘贴规则保持兼容。无新增实验入口。

### 新增

**粘贴模板还原块公式（#707）**

- 新增可选的 `blockMath: true` 文本槽，须独占模板，不能与 `inlineMath` 共用或作为 URL 槽。宿主读取匹配元素内块级 MathML 的 `application/x-tex` 注解，保留 TeX 内部换行并生成独立的 `$$` 定界行。
- 注解缺失、空白、含 `$$`，或位于来源的 HTML 链接、表格内时，宿主继续尝试其他规则或内置转换。无法安全保留目标块结构时，按原纯文本粘贴。
- 如需兼容旧宿主，将块公式与既有规则分批登记；旧宿主拒绝块公式这批时，已登记的其他规则仍可用。

## 1.5.0 - 2026-11-22

随 Vsidian 1.8.0 发行，声明式粘贴规则可从 MathML 提取并还原行内公式。现有规则无需迁移；无新增实验入口。

### 新增

**粘贴模板还原行内公式（#694）**

- 新增可选 `inlineMath: true` 文本槽，须独占模板，不能用作 URL 槽。宿主从匹配元素的非块级 MathML 的 `application/x-tex` 注解读取 TeX，去除两端空白后包成 Markdown 行内公式。
- 注解缺失、空白、跨行或含不安全定界符时，宿主继续尝试下一条规则或内置转换。原有模板、丢弃产出及未登记规则时的粘贴行为不变。

## 1.4.0 - 2026-10-29

语义澄清版本（随 Vsidian 1.6.0 发布）：行为链驱动的代码上下文排除面收窄为块级——行内代码内的键入与 IME 定稿照常驱动（#649），与上游 easy-typing 的输入处理对齐；属兼容性修订而非破坏性变更，无新增能力面与实验入口。

### 语义澄清

**行为链驱动的代码上下文排除面收窄为块级：行内代码内的键入与 IME 定稿照常驱动（#649）**

- 行为链驱动门控（键入路径与 IME 定稿补驱动）此前复用符号补全的代码上下文口径（`inCodeContext`，含 `InlineCode`/`CodeMark`），行内代码内的输入永不驱动组件——「触发形态在行内代码内」的输入规则（如 easy-typing 移植的 `·` 升级代码块）因此结构性不可达。#649 起门控与符号口径拆分（`inBlockCodeContext`）：排除面收窄为 frontmatter、围栏/缩进代码块与块级 HTML，**行内代码内的键入（`input.type`）与 IME 定稿（`input.type.compose`）照常驱动恰一次**，载荷形态与其他正文键入同构（`inputText` 原始字符、`replaced` 事务前坐标）。
- 该收窄与上游 easy-typing-obsidian 的输入处理对齐（上游 `tryProcessInput` 仅排除表格行、无代码上下文排除）。删除白名单事件（`delete.*`）同样在行内代码内照常驱动——组件的联动删除类规则自此在行内代码内可评估。
- 影响面与升级指引：属兼容性修订而非破坏性变更（「代码上下文不驱动」的泛写从未在 catalog 事实源中承诺行内代码不驱动）；依赖「行内代码内不会有输入驱动」假设的组件应调整——Input/Delete 族规则（如全角标点转换、配对跳过）此后会在行内代码内评估并可能改写其内容，与上游 easy-typing 行为一致。不新增开关或兼容模式。`check:addoncompat` 基线随本条显式重锚（modes 语义条目同步）。

## 1.3.0 - 2026-10-20

新增能力与语义澄清版本（随 Vsidian 1.3.0 发布）：页面 SDK 新增 locale 只读面、设置快照分层显式值与 IME 定稿替换侧上下文；输入行为的驱动载荷全面归一为原始输入（键入路径与表格空白行首笔），IME 定稿路径的内置加工事务退出驱动面。归一条目属兼容性修订而非破坏性变更（涉及的展开形态从未载入已发行契约文档）；无新增实验入口。

### 语义澄清

**表格空白行首笔规范化的驱动载荷归一为原始输入（#600）**

- 键入命中表格空白行首笔规范化（`blankRowInputPlan`）时，行为链同样恰驱动一次、`inputText` 为**原始键入字符**（如 `(`）、`replaced` 为 `null`（该路径恒纯插入）——不再收到整行规范化的改写载荷（如 `| | | ()|`，#599 期间的临时形态）。终态语义不变：表格结构规范化、内置符号补全照常落地（终态与光标和归一前逐字一致）、仍是一笔 edit.request 与一条宿主撤销记录；组件接管时内置兜底照常让位。
- 快照语义显式化：该场景快照为**规范化后**的表格行文档，组件的编辑计划按当前文档坐标直接生效（与其他键入路径的「快照 = 事务后文档」口径一致）；多 range 键入不进规范化（既有边界，载荷为逐 range 拼接原字符）；两个入口形状同口径——管道键入口（`|` 键的空白行分支）同样恰一次以原始 `|` 驱动，`protectGridCellContent` 先行转义时载荷仍为转义前原文（`x|y` 与 `x\|y` 可区分）。
- 影响面与升级指引：属契约语义字段变更（兼容性事件，基线随本条显式重锚）；按规范化整行载荷过滤的组件应改为消费原始字符；不新增开关或兼容模式。

**键入路径驱动形态归一：`inputText` 只以原始输入驱动（#597）**

- 真实键盘直按符号字符（如 `(`、`【`）触发内置符号补全/包裹时，行为链恰驱动一次，`inputText` 为**原始键入字符**（如 `(`）、`replaced` 为被替换选区——不再收到平台改写后的展开形态（如 `()`、包裹展开的 `【ord】`）。此前键入路径的 `inputText` 为展开形态（#411 起实际运行行为，从未载入已发行版本的契约文档），本条将其归一为与 IME 定稿路径（#593/#595）相同的原始输入形态；两路径驱动次数不变（均恰一次），终态语义不变（内置补全/包裹仍照常落地、符号对优先序为行为链先内置兜底、一次补全/包裹仍是一笔 edit.request 与一条宿主撤销记录）。
- 动机（#597 裁决）：消除两路径载荷形态不一致——「单字符输入 + `replaced` 作包裹目标」的组件判定自此在键入路径同样获得干净命中面；组件作者不再需要「非原始形态即忽略」防御。
- 影响面与升级指引：属契约语义字段变更（兼容性事件，`check:addoncompat` 基线显式重锚，见 [API 门禁](docs/specs/contract-gates.md)）；行为上下文形状（`inputText`/`replaced`/`userEvent`）不变。按展开形态过滤载荷的旧组件应改为直接消费原始字符与 `replaced`；依赖展开形态触发的能力（如以 `trigger_right` 吞掉内置闭合的转换规则）不受影响——其匹配只看快照文本与光标切片（#597 裁决依据，方案 2 因此被否）。不新增开关或兼容模式（用户裁决）。#599 期间该场景暂以例外维持归一前形态（`inputText` 为规范化整行载荷），**#600 已收口**——接管域同样只以原始输入驱动，见下条。

**IME 定稿路径的内置补全/包裹重建事务退出行为链驱动面（#595）**

- IME 定稿路径的内置符号加工事务（compositionend 后微任务派发的配对补全与选区包裹重建）不再驱动行为链：此类事务携带内置来源标记（`builtinEditOrigin`），#399/#593 的「组合定稿驱动一次」语义自此严格成立——IME 定稿符号对自此只驱动一次（#593 补驱动的干净形态），组件不会收到该路径加工后的展开/闭合形态（如包裹展开的 `【ord】`、补全补出的 `】`）作为二次驱动输入。键入路径的驱动形态随后续 #597 归一为原始输入（见上条），本条所述展开形态过渡行为随之废止。
- IME 定稿符号对的优先序为显式契约：**行为链先、内置兜底**——组件修饰先改写区间即生效；内置包裹尝试晚于行为链执行，遇区间已被组件改写即中止让位；无适用修饰时内置全角包裹（`w【ord】`）照常落地。用户调节沿用既有「选区包裹」设置开关（关闭即内置兜底退出、组件全权接管），不新增设置项。
- 行为上下文形状与取值（`inputText`/`replaced`/`userEvent`）不变；此前双驱动产生的二次形态从未载入契约文档，本次为语义澄清而非破坏性变更，无兼容影响。

### 新增

**IME 定稿行为上下文携带替换侧（#593）**

- 行为链 IME 组合定稿补驱动（`userEvent='input.type.compose'`）的上下文 `replaced` 不再恒为 `null`：经组合期净变更推导，携带组合起点坐标系下被组合覆盖的文本（典型：组合开始时的选区内容——选中文字后经输入法定稿符号，SelectKey 包裹/替换类规则据此读回包裹目标；事务前 LF 坐标）。
- 纯塌缩光标组合为纯插入、迟入组合（未经 `compositionstart` 的 `compositionupdate` 兜底形态）材料缺席，两种形态维持 `null`；候选中间态不驱动、定稿驱动恰一次的 #399 语义不变。
- 类型形状（`AddonReplacedRange | null`）不变，原以 `null` 为不处理判定的旧组件不受影响（取值范围放宽，无破坏性）。

**设置读取快照的两层显式值（#590）**

- `settings.get()` 快照（`AddonSettingsGetSnapshot`）新增可选成员 `userValues` 与 `workspaceValues`：各层**只含显式保存过的键**（含定义外遗留键——存储原样，不因定义集删除）；`workspaceValues` 为 `null` 表无工作区。供组件自绘设置页按作用域层呈现用户层真值（此前只有合并生效值，被工作区覆盖的用户层原值组件侧无法反推）。
- 既有 `values` / `sources` 合并口径与存储结构不变；两成员可选，旧调用形状不受影响。数据源即平台原生表单按层取值的同一通路（服务层 `effectiveSnapshot`）。

**页面 SDK 的 locale 面（#582）**

- 页面 SDK 新增可选只读 `locale` 面（#582，编辑器页与设置页均提供）：`get()` 读取平台生效语言，`onChange(listener)` 在语言代码变化后通知并返回幂等退订；首值主动读取，不立即回放，同码不重复通知。语言与 `general.language` 偏好及 VSCode 显示语言的解析结果同源，当前 `en` / `zh-cn`，公开类型为 `string`。
- 切换语言不重载组件工厂或丢失组件状态；订阅随所属装载释放，迟到订阅无效，回调同步异常按既有组件故障上报。旧宿主须先检测 `sdk.locale`，不能用浏览器/OS 语言猜测平台语言。

## 1.2.0 - 2026-10-18

兼容性修订版本（随 Vsidian 1.2.0 发布）：无新增能力面与实验入口；内核 Codex 主题退役（#535 / T08）带来的主题首选语义收窄，与 v1.1.0 公开符号的弃用标注——调用形状保持编译期兼容。

### 语义收窄与弃用标注（#535 / T08：内核 Codex 退役）

- v1.1.0 公开符号保持编译期兼容并标注弃用：`resolveThemePreferred` 第二参 `legacyMermaidValue` 标 `@deprecated`，传任何值（含 `'codex'`）不再影响结果；`CODEX_THEME_ID` 标 `@deprecated`——值恒 `'codex'`，不再是内置主题身份，作为未知首选走目录不命中回落。弃用与移除按双门槛约束（两个后续 API 次版本且满 30 天）。
- 语义收窄（退役语义本身）：旧键 `appearance.mermaidTheme` 的设置定义删除、不再参与首选解析——v1.1.0 中「新键 default 且旧键 codex 回显 codex」的过渡分支退役；存量 codex 值不做激活迁移——按目录不命中的未知首选回落 default 显示且首选保留。首选值域由 `default | codex | <addonId>/<themeId>` 收窄为 `default | <addonId>/<themeId>`。
- `resolveActiveTheme` 语义修订：preferred 为退役的 codex 历史值不再「内置恒可用」，按目录不命中的未知首选处理（`available=false`、`effective=default`、`preferred` 保留）。
- `AddonThemesStatePayload.preferredAvailable` 语义收窄：仅 default 恒 true（原「default/codex 恒 true」）。

## 1.1.0 - 2026-10-16

首个随本体发行的 API 版本（随 Vsidian 1.1.0 发布）：1.0.0 候选面与候选期增补并入本版本，自本发行日起产生兼容承诺——弃用与移除受双门槛约束（两个后续 API 次版本且满 30 天）；此前各本体版本携带的候选面不追溯兼容承诺。

### 候选面基线（并入）

- 六组能力面（发现与安装/页面 SDK/输入行为/设置/渲染提供者/命令菜单界面）随 T01–T12 实施与消费样例冻结。
- 编辑接口 `applyEdits` 提交后选区支持数组形态（`AddonSelectionRange[]`），输入行为计划返回的 `selection` 同款（#498）。
- 行为名多语言形态：`name` 可传「语言键 → 名称」映射，语言切换后已注册行为名即时跟随（#464）。
- 实验入口五个：cm6（1.1.0，含 syntaxTree / ensureSyntaxTree / syntaxTreeAvailable 最小集）、headingFold、viewIdentity、syntax、hostSettings——须在清单 experimental 声明兼容范围，不随稳定 API 弃用期限承诺。

### 新增

**粘贴转换规则（#541、#542）**

- `ctx.paste.registerRules`（enable 生命周期）：登记声明式粘贴转换规则。富文本粘贴的 HTML→Markdown 遍历中，命中的来源特化元素（如带私有属性的 span）按模板转回 Markdown 结构，或显式丢弃；显式纯文本粘贴、代码/表格上下文与 plain 守卫不经规则。
- 规则语言为可序列化数据：标签名相等＋属性条件（存在/相等/正则）＋可选条件树（all/any/not）＋取值槽（元素文本/指定属性/子内容转换结果/正则捕获组——支持整匹、数字组、命名组）＋模板产出（`{{name}}` 槽引用；文本/属性/捕获组槽内置转义，URL 槽经 safeUrl 策略，字面部分不转义）。正则声明 pattern＋受限 flags（i/m/s/u，禁 g/y），注册时编译校验；组引用越界或命名组缺失即拒绝，未知字段显式拒绝。
- 嵌套转换在 children 槽声明子规则集（与顶层同一语言，ID 为槽内局部）：子元素先子规则后内置，只沿子节点下降；嵌套求值期间外层规则集不参与。
- 执行顺序确定：优先级降序、组件稳定 ID 升序、规则稳定 ID 升序，首条成功接管、单条失败继续、全部未成功回内置转换；内置 SCRIPT/STYLE 忽略规则先行，组件规则不能复活已忽略节点。
- 生效与撤回：规则全局生效于全部已打开与新打开编辑器；停用、故障、单组释放与代次结束撤回相应规则并广播新快照；一次粘贴在使用开始时捕获注册快照，不拼接两个代次。
- 预算：每组件至多 256 条规则（含嵌套子规则）、条件与嵌套层级各至多 16、单条条件树至多 64 节点、单次粘贴求值至多 100,000 步（规则尝试/条件节点/正则执行各计一步，超限停用该规则、内置转换继续）；正则输入超 4,096 字符按取值缺失处理（该条失败，不截断）。
- 拒绝原因：invalid-declaration / duplicate-id / too-many / released；整批拒绝不部分安装，普通 API 拒绝不算组件故障。

**文档打开与定位（`views.openDocument`，#543）**

- 编辑器页新增文档打开与定位：提交来源实例、目标路径与互斥定位（1-based 行号/标题/块 ID），由宿主打开 Markdown 或原生文本文件并报告实际结果；不提供任意文件读取面。空 target 定位来源文档自身，行号越界不钳末行。
- Live 与阅读态均可调用；来源可为 main/embed/hover 有效视图，设置页不提供。成功区分 opened 与 located；失败携带已打开状态与原因（invalid-request / no-workspace / escape / not-found / view-disposed / anchor-not-found / out-of-bounds / delivery-failed / error），普通拒绝不算组件故障、不重复弹通知。

**只读引用视图（`sdk.refViews`，#544、#545）**

- `requestPopup`：在触发文字或按钮旁打开内核只读引用浮窗。目标支持按来源文档目录解析的相对路径、标题/块锚点与文本行号定位；新请求替换旧浮窗，Esc、来源结束或组件停用时释放。
- `mountEmbed`：把与正文嵌入同款的只读引用卡片挂进本组件已取得的面板内容根（`ui.registerPanel`）或渲染内容根（`renderers.register` 生效容器，可为其后代）。目标与来源语义和 requestPopup 同源；多处同目标挂载共享读取缓存，实例、滚动与状态独立；释放随句柄 release、容器卸载、组件停用等整组终结；重复挂载同一容器拒绝 duplicate-mount，先释放旧实例才可重挂。恒只读、零正文写入、零撤销项——插入 `![[…]]` 仍由编辑 API 显式执行。
- 失败原因透传真实分态（not-found / anchor-invalid / file-too-large / budget 等），不折叠为 not-found。

**主题登记与环境快照（#546）**

- `context.themes.register`（enable 生命周期）：登记主题元数据，进入「外观 → 主题」单选；安装只新增候选，用户显式选择后才接管声明语言，停用回落显示并保留首选。
- `sdk.themeEnvironment`（编辑器页）：读取当前实际明暗与高对比快照并订阅变化，供组件更新已挂载图形。

**设置页上下文（`sdk.settingsContext`，#553）**

- 仅设置页提供：自绘设置页读取并订阅当前作用域（用户默认/当前工作区与工作区在场状态）与全局设置搜索的定位目标（设置定义/分组）；组件据此切换页内标签、定位控件，保持显示值与写入目标一致。

### 修改

- 页面 SDK 注入面：随扩展批次 T06–T11 与 #553 增补新 facet（`views.openDocument` / `sdk.refViews` / `sdk.themeEnvironment` / `sdk.settingsContext` 等）；既有 facet 形状不变。
- 渲染提供者选择：主题类提供者安装后不自动接管，仅新增候选待用户显式选择；普通渲染提供者保留安装后接管规则。
