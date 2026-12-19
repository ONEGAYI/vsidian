# Vsidian 附加组件开发指南

状态：**公开 API 开发指南（当前稳定 API 1.12.0，随 Vsidian 1.25.0 发行；兼容承诺自 1.1.0 起生效）**。SDK 包与独立示例仓库尚未发布（见[示例仓库准备](example-repo-plan.md)）。接口签名与逐条语义以自动生成的[公开 API 参考](api-reference.md)为准，调用者可见的版本变更见 [CHANGELOG-API.md](../../CHANGELOG-API.md)，规则依据见 [ADR-0012](../adr/0012-vsidian-addons-distribution-api-governance.md) 与[规格](../specs/vsidian-addons.md)。

**API 1.11.0 迁移**：[CM6、标题折叠、视图身份、语法查询与宿主设置](guide/experimental-and-contracts.md#五个编辑器页接口迁移)已转为 SDK 顶层稳定入口。兼容旧宿主时保留旧实验声明。

## 1. 附加组件模型速览

- **分发形态**：一个附加组件即一个独立的 VS Code 扩展（自有 VSIX），安装、卸载与扩展启停由 VS Code 管理；Vsidian 仅管理组件在体内的注册贡献与功能开关。
- **宿主位置**：组件宿主代码与 Vsidian 运行于同一扩展宿主（本机项目同在本机，Remote SSH 项目同在远端）。
- **两段生命周期**：`setup` 常驻设置、资源预备与系统工具登记（组件停用后仍可配置）；`enable` 按用户功能开关装配运行功能。
- **页面代码**：编辑器页与设置页是独立浏览器 IIFE（目标 `chrome114`），由平台装载器按授权装载并注入 `sdk`。

## 2. 按场景阅读

| 你要做什么 | 阅读文档 |
| --- | --- |
| 从零搭建组件、`vsidianAddon` 清单、构建桥、样例与调试 | [入门、构建与调试](guide/getting-started.md) |
| 设置定义与分组、自绘设置页、设置跳转、组合控件、`sdk.locale`、数据目录 `ctx.storage`、CSP 边界 | [设置、界面与语言](guide/settings-and-ui.md) |
| 编辑坐标与选区、撤回边界、`openDocument`、输入联想、输入行为链、命令/菜单/面板与保留 `Tab` | [编辑、输入行为与命令界面](guide/editing-behaviors-and-commands.md) |
| 代码块渲染接管、围栏来源读取、`revealLine`、复制导出、别名热更新、依赖监听、统一主题 | [渲染提供者与主题](guide/renderers-and-themes.md) |
| 运行资源预下载与离线 ZIP、系统工具路径、`registerDynamic`（API 1.10.0）、受控执行与 `engineKey` | [运行资源、系统工具与受控执行](guide/tools-and-resources.md) |
| 通用 Markdown / PDF 导出转换与 `preflight`、声明式粘贴规则与公式槽、只读引用浮窗/嵌入/全文预览 | [导出转换、粘贴规则与引用视图](guide/exports-paste-and-refs.md) |
| 扩展槽范围、`viewIdentity`、`headingFold` 与 `hideTo` 换算、`syntax` 语义对照、`hostSettings`、版本兼容与移除规则 | [横向契约、实验入口与版本兼容](guide/experimental-and-contracts.md) |

## 3. 能力分组速查

| 能力组 | 用途 | 关键入口 | 端归属 | 指南 |
| --- | --- | --- | --- | --- |
| 发现与安装 | 声明身份、兼容判定、注册接入 | `vsidianAddon` 清单、`registerAddon` | 宿主 | [入门](guide/getting-started.md#清单声明与兼容) |
| 页面 SDK | 装载协议、生命周期与宿主通信通道 | `defineAddonPage`、`sdk.channel`、`sdk.onDispose` | 编辑器页 / 设置页 | [入门](guide/getting-started.md#页面代码与构建桥) |
| 页面 SDK（视图与编辑） | 视图枚举、快照读取与可撤销文本提交 | `sdk.views` | 编辑器页 | [编辑与命令](guide/editing-behaviors-and-commands.md#编辑坐标选区与撤回) |
| 页面 SDK（语言） | 与平台同步的生效语言（API 1.3.0 起） | `sdk.locale.get` / `onChange` | 编辑器页 / 设置页 | [设置与语言](guide/settings-and-ui.md#页面语言sdklocale) |
| 页面 SDK（导航） | 从编辑器打开目标文档与定位（API 1.1.0 起） | `sdk.views.openDocument` | 编辑器页 | [编辑与命令](guide/editing-behaviors-and-commands.md#文档打开与定位) |
| 页面 SDK（设置上下文） | 自绘页作用域对齐与搜索定位 | `sdk.settingsContext.*` | 设置页 | [设置与界面](guide/settings-and-ui.md#详情自绘页与设置上下文) |
| 页面 SDK（设置跳转） | 从编辑器直达组件设置并轻提示（API 1.9.0 起） | `sdk.settingsNavigation?.open` → `revealTarget` | 编辑器页 → 设置页 | [设置与界面](guide/settings-and-ui.md#从编辑器直达组件设置) |
| 页面 SDK（设置控件） | 展开行、状态、资源与权限行（API 1.9.0 起） | `sdk.settingsControls` | 设置页 | [设置与界面](guide/settings-and-ui.md#组合自绘设置控件) |
| 设置 | 定义、分组、读写、作用域、自定义页 | `ctx.settings.*` | 宿主 | [设置与界面](guide/settings-and-ui.md#设置定义与分组) |
| 输入行为 | 可组合输入处理与多语言名称 | `sdk.behaviors.register` | 编辑器页 | [编辑与行为](guide/editing-behaviors-and-commands.md#输入行为链) |
| 输入行为（禁用态） | 行为禁用态只读可见与灰态同步 | `sdk.behaviorState` | 编辑器页 / 设置页 | [编辑与行为](guide/editing-behaviors-and-commands.md#行为禁用态只读可见) |
| 输入联想 | 条件触发、来源仲裁、组合控件、键盘快照与双链查询委托（API 1.11.0 / 1.12.0） | `sdk.suggestions?.register` | 编辑器页 | [输入联想](guide/editing-behaviors-and-commands.md#输入联想) |
| Callout 类型 | 声明标识、默认颜色与图标（API 1.11.0 起） | `ctx.callouts?.register` | 宿主 `enable` | [登记 Callout 类型](guide/renderers-and-themes.md#登记-callout-类型) |
| 渲染提供者 | 代码块接管、复制与单图导出 | `sdk.renderers.register` | 编辑器页 | [渲染与主题](guide/renderers-and-themes.md#代码块渲染与单图导出) |
| 渲染提供者（来源） | 按围栏实际来源读文件与错误定位（API 1.9.0 / 1.10.0） | `sdk.renderers.references`、`revealLine` | 编辑器页 | [渲染与主题](guide/renderers-and-themes.md#从围栏所在的笔记读取文件) |
| 渲染提供者（别名） | 忽略大小写与热更新别名（API 1.9.0 起） | `aliases`、`caseInsensitive`、`updateAliases` | 编辑器页 | [渲染与主题](guide/renderers-and-themes.md#热更新围栏别名) |
| 渲染提供者（依赖） | 文件变更订阅与缓存分区（API 1.9.0 起） | `references.watch`、`cachePartition` | 编辑器页 | [渲染与主题](guide/renderers-and-themes.md#订阅文件变化与隔离缓存) |
| 编辑器主题 | 排版、配色、灯牌与 Markdown 预览 | `ctx.themes.register` | 宿主 | [登记编辑器主题](guide/renderers-and-themes.md#登记编辑器主题) |
| 图表主题 | 灯牌、预设样图与深浅色/高对比环境 | `ctx.themes.register`、`sdk.themeEnvironment` | 宿主 / 编辑器页 | [渲染与主题](guide/renderers-and-themes.md#图表主题与主题环境) |
| 运行资源 | 预下载、离线 ZIP、按名受控读取（API 1.9.0 起） | `ctx.runtimeResources` | 宿主 `setup` / `enable` | [资源与工具](guide/tools-and-resources.md#运行资源管理与读取) |
| 系统工具 | 登记、选择与复查执行机程序路径（API 1.9.0 起） | `setup.tools`、`settingsControls.resource` | 宿主 `setup` / 设置页 | [资源与工具](guide/tools-and-resources.md#系统工具路径配置) |
| 受控执行 | 按来源与程序授权运行、取消与 `engineKey`（API 1.9.0 起） | `setup.tools.register(name, profile)`、`sdk.renderers.execution` | 宿主 `setup` / 编辑器页 | [资源与工具](guide/tools-and-resources.md#按来源运行已登记的程序) |
| 动态依赖登记 | 按已核验程序路径补充安装依赖（API 1.10.0 起） | `setup.tools?.registerDynamic` | 宿主 `setup` | [资源与工具](guide/tools-and-resources.md#按安装动态发现依赖api-1100) |
| 导出转换 | 通用 Markdown 转换与输出前预检（API 1.8.0 / 1.9.0） | `ctx.exportConverters.register`、`preflight` | 宿主 `enable` | [导出与粘贴](guide/exports-paste-and-refs.md#通用-markdown-与-pdf-导出转换) |
| 粘贴转换 | 声明式规则及行内/块公式槽（API 1.1.0 / 1.5.0 / 1.6.0） | `ctx.paste.registerRules` | 宿主 `enable` | [导出与粘贴](guide/exports-paste-and-refs.md#声明式粘贴转换规则) |
| 引用视图 | 只读浮窗、容器嵌入与全文预览（API 1.1.0 / 1.7.0） | `sdk.refViews.*` | 编辑器页 | [导出与引用](guide/exports-paste-and-refs.md#只读引用视图与全文预览) |
| 命令/菜单/界面 | 命令、右键菜单项、工具栏按钮与面板 | `sdk.commands`、`sdk.menus`、`sdk.ui` | 编辑器页 | [编辑与命令](guide/editing-behaviors-and-commands.md#命令菜单面板与快捷键) |

## 4. 旧章节与外部引用对照

为兼容早期文档与组件仓库中的 `developer-guide §x` 引用，下表保留旧编号去向：

| 原章节 | 现行位置 |
| --- | --- |
| `§1` 模型速览 | 本页第 1 节 |
| `§2.1` 清单声明、`§2.2` 宿主注册、`§2.3` 页面与构建桥 | [入门、构建与调试](guide/getting-started.md)（其中存储/CSP/设置上下文移至[设置与界面](guide/settings-and-ui.md)，实验入口移至[横向契约与实验入口](guide/experimental-and-contracts.md)） |
| `§2.4` 页面语言 `sdk.locale` | [设置与界面](guide/settings-and-ui.md#页面语言sdklocale)（已在 API 1.3.0 正式发行） |
| `§3.1` 引用浮窗、`§3.2` 容器嵌入、`§3.3` 导出转换与 `preflight` | [导出转换、粘贴规则与引用视图](guide/exports-paste-and-refs.md) |
| `§3.4` 直达设置、`§3.6` 组合自绘控件 | [设置、界面与语言](guide/settings-and-ui.md) |
| `§3.5` 运行资源、`§3.6` 系统工具、`§3.10` 受控执行 | [运行资源、系统工具与受控执行](guide/tools-and-resources.md) |
| `§3.7` 围栏来源与 `revealLine`、`§3.8` 别名、`§3.9` 依赖订阅 | [渲染提供者与主题](guide/renderers-and-themes.md) |
| `§4.1` 扩展槽、`§4.2` `viewIdentity`、`§4.4–4.6` 折叠/换算/绑定、`§4.8` `syntax` 与 Obsidian 上游语义对照 | [横向契约、实验入口与版本兼容](guide/experimental-and-contracts.md) |
| `§4.3` 命令目标句柄、`§4.7` 保留 `Tab` | [编辑、输入行为与命令界面](guide/editing-behaviors-and-commands.md) |
| `§5` 样例入口、`§6` 调试 | [入门、构建与调试](guide/getting-started.md) |
| `§7` 版本、兼容与迁移 | [横向契约、实验入口与版本兼容](guide/experimental-and-contracts.md#版本兼容与移除规则) |
| `§8` 文档维护入口 | 本页第 5 节 |
| `§9` 统一主题与主题环境 | [渲染提供者与主题](guide/renderers-and-themes.md#图表主题与主题环境) |
| `§10` 历史批次索引 | 2026-10 扩展批次已全部落地，T08 内核退役已在 Vsidian 1.2.0 完成（历史批次记录保留于 Git 历史） |

## 5. 维护入口（本体维护者）

| 对象 | 事实源 / 命令 |
| --- | --- |
| 接口签名 | 各事实源模块（`src/shared/addon*.ts`、`src/host/addons/`），不手写第二份 |
| 语义清单与发行台账 | `src/shared/addonApiCatalog.ts` |
| 实验入口跟踪 | `npm run check:addonlifecycle`（只读盘点，报告 `out/test/addon-api-lifecycle-report.json`） |
| 版本参考（生成产物） | `npm run gen:addonapi` 生成；`npm run check:addonapi` 校验新鲜度 |
| 编译期消费与行为夹具 | `test/addonApi/publicApiConsumer.ts`、`test/fixtures/addon-v02/` |
| 公开 API 门禁 | [contract-gates.md](../specs/contract-gates.md) |

签名或语义变化必须同步语义清单、重生成参考、更新消费样例与断言，并按 [API 门禁](../specs/contract-gates.md) 显式重锚；调用者可见变更写入 [CHANGELOG-API.md](../../CHANGELOG-API.md) 的 `Unreleased` 段，不改写已发行记录。


### 怎样登记和核对实验入口

先看[实验入口跟踪表](api-reference.md#实验入口跟踪)。宿主已提供、已随本体发行、已转为稳定 API 是三个不同事实。例如 `cm6` 首次随 Vsidian 1.0.0 提供；当时的稳定 API 仍是候选。

- 新入口在 `ADDON_API_ENTRIES` 登记实验条目，在 `ADDON_API_EXPERIMENTS` 以相同入口键关联其 `apiId`，填写当前实验版本、`firstShipment: { kind: 'pending' }` 和 `decisions: []`。宿主兼容表、页面 SDK 类型和实际装配须同时提供该键。实验升版不改首发，不回写历史兼容清单。
- 页面装配须能从源码核对，例如 `cm6: env.cm6`、同一作用域的 `const` 功能对象、按页面和组件声明条件提供带方法的对象。未声明的注入、空对象、`void 0` 或无法识别的表达式都不能作为装配证据。登记未来退役或转正计划后，目标本体版本之前仍要完整提供入口。
- 实际发行后按[首发证据口径](../specs/addon-api-lifecycle.md#首次盘点与复验)核对正式 Release 和对应 VSIX，再以 `{ kind: 'published', version: '本体版本' }` 关联证据。存量缺证时以 `{ kind: 'unknown', reason: '具体缺失项' }` 标明待人工盘点，不填猜测日期。
- 运行盘点命令需要本地有对应发行标签和 Git 对象；它不打包、不上传、不改记录。检查失败也可查看报告中的 `failures` 以及逐项的 `firstShipment` 和 `nextAction`。

### 复核日到了怎么办

例如首发日为 10 月 14 日，10 月 27 日还有一天，10 月 28 日起即使只发补丁也须先复核。单纯到期不影响日常 PR。

由维护者在该入口的 `decisions` 末尾追加决定，填写实际决定日期 `decidedAt` 和理由 `reason`。决定继续实验用 `kind: 'extend'`，同时填写明确的下次复核日 `reviewAt`，须晚于决定日和原复核日。日期按 UTC 的 `YYYY-MM-DD` 填写，决定按日期递增；未来的决定不能放行今天的发布。转正、退役见[决定和实际交付](../specs/addon-api-lifecycle.md#52-三种决定)。更新后重新生成参考，不回改历史。

### 发布检查失败怎么排查

先运行 `npm run check:addonlifecycle`，打开 `out/test/addon-api-lifecycle-report.json`。它与本地预检、正式发布和标签 CI 共用判定，无须重新打包。核对 `now` 与 `candidateVersion` 后按顺序检查：

1. **登记错误**：`registrationOk: false` 时先看 `failures`。按入口名检查宿主版本表、SDK 声明与装配、清单和发行证据。缺标签或锚点时先补齐 Git 历史，不要重写已有记录。
2. **契约未通过**：`compatibilityOk: false` 时查 `checks` 与 `failures`。参考漂移用 `npm run gen:addonapi` 更新；稳定 API 移除过早时，核对[该对象的首次弃用、替代方案和实际发行跨度](../specs/addon-api-lifecycle.md#7-稳定-api-移除按具体弃用声明计时)。
3. **实验待办**：前两项通过但 `releaseAllowed: false` 时，查看 `items` 中 `blocked` 项的 `reason` 和 `nextAction`。如果缺[首发回执](../specs/addon-api-lifecycle.md#51-到期判定)，按 `firstShipmentTarget` 核实正式 Release 和 VSIX，追加证据并更新 `firstShipment`；若尚未发布，回到该候选重试。复核到期须维护者决定；转正或退役时核对[候选和正式回执](../specs/addon-api-lifecycle.md#54-交付判定与回执登记g03-864)。
