# 附加组件公共渲染服务：引用、权限、资源与导出

**状态**：2026-12-12 已决产品规格，分项实施中。本文定义平台行为与 API 设计，不代表相应接口已经发行。见[术语](../domain/resources-and-permissions.md)、[稳定 API 决策](../adr/0025-stable-rendering-services.md)、[权限决策](../adr/0026-source-scoped-permissions.md)、[双仓实施拆分](batch-2026-12-block-renderers.md)。

## 1. 要解决的问题

单独打开 `notes/实验.md`，它引用了 `../assets/a.png`，其中的绘图代码还读取 `../data/波形.csv`。用户应该能分别授权图片和绘图组件，不用为一次阅读改写笔记或重开整个文件夹。另一台脱机机器可以复用下载好的运行资源，但不能继承这台机器的授权。

平台负责真实来源、访问边界、通用服务、图形交互和导出。首个综合消费者是 [Vsidian Block Renderers](https://github.com/ONEGAYI/vsidian-block-renderers)，其语法、引擎、配置与绘图缓存属于组件。Jieba、图片和 Mermaid 是本体侧的真实消费者。新增平台能力不以某个组件 ID 或具体语言名分支。

## 2. 用户故事

1. 作为单文件读者，我希望在越界图片原位决定是否允许访问，以便不打开整个项目也能读到插图。
2. 作为笔记作者，我希望已有相对图片和显式绝对路径图片继续显示，以免旧笔记突然要求重新授权。
3. 作为引用笔记的读者，我希望嵌入或悬停的文档按其自身位置解析资源，以免读到主文档旁的同名文件。
4. 作为权限所有者，我希望区分由谁、替哪些笔记、读什么或执行什么，以便只授予必要范围并随时撤销。
5. 作为脱机用户，我希望在联网机备齐资源后直接复制、导入和校验，以便目标机器不联网也能工作。
6. 作为现有分词用户，我希望升级后沿用已下载的 Jieba、下载源和设置，不必重新安装。
7. 作为远程用户，我希望始终知道程序和资源在哪台机器上，以免拿本地路径误配服务器。
8. 作为组件用户，我希望从缺失提示直接到达对应设置行，并能自动识别程序，避免手工翻找。
9. 作为组件作者，我希望组合平台控件或自绘设置，并复用同一套权限、资源和执行服务，避免各组件重复实现。
10. 作为图表作者，我希望编辑时只看源码，离开后再看图，外部数据改变时只刷新受影响的图。
11. 作为图表使用者，我希望对内置与组件图形使用同一套弹窗、复制和导出操作。
12. 作为导出用户，我希望一次处理批次内的缺失授权，拒绝某项时仍能导出其他内容并定位降级原因。
13. 作为维护者，我希望既有附加组件继续工作，新功能从首次发行就有明确的稳定契约。

## 3. 公共 API 契约

### 3.1 兼容面和归属

按稳定 API 直接交付（Q6、Q14、Q29–Q31、Q42）。以下是能力和输入输出约定，名称不是已发布的 TypeScript 签名。公开声明、验证关联及发行台账只在 [addonApiCatalog.ts](../../src/shared/addonApiCatalog.ts) 及其签名源维护，实施时同步[开发者指南](../addons/developer-guide.md)、[生成参考](../addons/api-reference.md)和 [API 变更日志](../../CHANGELOG-API.md)。遵循[既有门禁](addons-api-gate.md)，不跳过基线、不编造发行版本。

- 保留现有 `sdk.renderers.register`、`mount/refresh/release/exportSvg` 和普通提供者选择规则。为新用法增加可选来源上下文及能力检测，旧调用者不必提交新参数、申请额外权限或支持新格式。没有来源就不能发起来源敏感操作。
- 当前 [挂载上下文](../../src/shared/addonRenderers.ts) 只给语言和模式，导出 SVG 也不带文档身份。新链路必须让宿主把请求绑定到装载代次、使用方、实际来源和对应的内容版本。编辑、引用、弹窗和导出均不得猜测当前活动标签。过期、伪造、已停用和跨组件的请求拒绝，迟到结果不能覆盖新视图。
- 通用 Markdown 目录导出沿用 `context.exportConverters.register`。PDF 有独立装配页，不能因为注册了编辑器渲染器就假设能出图；只向该页交付属于导出快照的受控产物，不直接把整个编辑器附加组件运行时搬进导出页。
- 用户界面通过平台 SDK 取得可选标准控件；宿主侧执行权限裁决、文件读取、资源安装和外部程序调用。组件可以自绘，但不能通过自绘跳过平台授权流程。稳定 API 的约束只覆盖平台提供的服务，不宣称能限制所有独立 VSCode 扩展。

### 3.2 各服务的观察结果

| 能力 | 调用者提供 | 平台负责与返回 |
| --- | --- | --- |
| 来源与引用 | 有效的来源上下文、引用文本、操作意图 | 按来源解析；给出允许、需授权、拒绝、无基准、未找到或不可访问。越界未获准前不探测文件。允许和实际访问之间复核边界。 |
| 权限 | 受控操作、用户主动选择的范围 | 绑定真实使用方、宿主和来源；查询不弹窗，申请不隐式扩大权限；撤销向相关消费者发送失效通知。 |
| 运行资源 | 组件命名空间内的版本清单、兼容性、受信文件、来源和目标版本 | 列举、检查、下载、导入、导出、移除、选择版本、打开目录；返回进度、失败原因和已验证版本。仅向当前消费者提供核准文件的受控访问。 |
| 外部工具 | 声明的工具身份、用户指定路径或识别请求、参数和本次所需资源 | 识别候选、核验执行权、在对应宿主运行、超时或取消时清理；返回退出状态、诊断和预期产物。路径识别不是执行授权。 |
| 依赖追踪 | 当前来源及已获准的实际依赖集合 | 通知内容变化、删除、不可访问及授权失效；可解除订阅，不因一个引用扫描整目录。 |
| 设置和反馈 | 已登记的目标组件及分组或设置键、反馈类型与本地化文案 | 打开或复用 Vsidian 设置页，在正确页面就绪后投递定位和一次性轻提示；错误或失效目标不能串给其他组件。 |
| 图形与导出 | 语言、支持的模式和产物能力、来源、主题、内容快照 | 提供统一交互、按用途取图、集中预检和失败回退；不支持的动作不虚设按钮。 |

## 4. 权限与真实来源

### 4.1 解析顺序（Q21–Q22、Q24–Q30、Q32）

1. 用实际包含引用的文档作来源。A 悬停、嵌入 B，B 中的内容按 B 解析。已保存的文件即使有未保存修改也有路径；从未保存的无路径文档提示先保存，不猜进程工作目录。远端路径在远端解释。
2. 从来源目录起算，所属工作区最具体的文件夹是资源根；单文件和工作区外文档的默认根是文档所在目录。判断规范化后的真实目标，不能靠 `..`、链接或路径别名越过批准范围。
3. **本体图片**：保留根内相对路径和显式绝对路径行为。仅为原先被判为越界的相对图片增加原位申请；绝对图片例外不传给组件，不变更普通链接、库级索引或 HTML 的既有权限。
4. **组件资源**：相对和绝对外部目标都检查访问边界。用户明确对某目录授予编译范围时，该目录可用于同一使用方在此范围内的编译资源；越出仍需单独的读取授权。不能由读取许可反推执行许可。
5. **系统执行**：遵守 VSCode 的受限模式，非受限窗口也不能代替用户授权。允许已保存的单文件显式授权，不要求先打开文件夹。工作区选择引擎不是授权；无权时保留源码，用户主动申请后才可继续。

### 4.2 授权交互与存储

- 权限记录以执行宿主隔离，区分使用方、来源范围、目标范围和操作类型。内置图片与每个附加组件互相隔离。机器级持久记录不参与设置同步、资源迁移和导出；不同 SSH 主机互不借用。
- 越界图片显示文件名、原因和「允许访问」「管理权限」。访问目标可选「仅本次」「始终允许此文件」「始终允许此目录」。另行展示来源范围，默认当前笔记，可显式扩大至来源目录、所属工作区或全局。展示实际目标和范围，不让“允许目录”同时扩大两端。
- 一个主动执行任务（一次 `run`）至多弹出一个执行确认框。按首次调用顺序列出未授权的程序、实际位置、不同的调用路径及依赖范围；选择统一适用于列出的程序，不影响已有授权。可选仅本次、信任当前文件、目录或所属工作区；无所属工作区不提供该选项。「仅本次」不写持久授权，不跨后续独立操作复用。悬停与嵌入只用已有授权，缺失时在原位等待主动操作。
- Vsidian 设置新增「权限管理」分页，分文件与资源访问、外部程序执行两组；两组均可按使用方筛选，组件可直达自己的记录。同一使用方、首次授权笔记、来源范围类型及实际范围均相同的程序共用一条展示记录，兼容旧版逐程序授权；读取许可不合并。调用路径与实际目标不同时一并显示；同组内多个授权指向同一路径时，用调用名和本次宿主的记录号区分，旧记录没有调用名时仍可按记录号区分。可单独或整组撤销，扩大整组范围时一次列全目标供确认。授权后更新当前文档中所有匹配项。撤销立即重新判定，取消受影响任务，阻止迟到结果、旧缓存和已颁发的资源访问继续生效。拒绝或取消不会改写笔记。

#### V02 实施落档：越界相对图片（[#794](https://github.com/ONEGAYI/vsidian/issues/794)）

- **根内路径复核**：实际装载、周期核验和图片导出在纯分类之后，逐段检查相对图片路径。仅允许指向同一资源根内的链接；中间目录指向外部时，在探测目标和映射 Webview 地址前拒绝，不因链接藏在根内就取得读取权。显式绝对路径仍按原规则处理，索引提取不增加文件探测。
- **申请**：Markdown 图片和图片双链只在点击「允许访问」后由宿主确认。点击前不探测外部文件。宿主按本篇实际引用复核；引用阅读使用在场实例的来源租约，内部 Live 使用目标会话。HTML、普通链接及显式绝对路径不扩权。
- **读取**：[图片访问服务](../../src/host/imageAccess.ts)只接受合法的越根相对图片。确认后按真实路径复核来源和目标，链接或别名重定向不予读取；读前后比对文件身份、版本及来源有效性。在现有图片消息预算内返回单图快照（最多 12 MB），核对扩展名与格式标识，不扩大 Webview 可访问目录。仅本次只交付给本轮已挂载的槽位，不进入宿主解析缓存。
- **记忆**：读取成功才保存文件或目录授权，记录在执行宿主 `globalState` 的 `vsidian.imageAccess.v1`，不参加同步。记录包含执行宿主、`builtin.image`、`read`、单篇来源与目标范围。相同来源、相同范围的其他在场提示会自动重查。管理入口、扩大来源与集中撤销由 [V03](https://github.com/ONEGAYI/vsidian/issues/795) 接续。
- **复现**：`VSIDIAN_TEST_CASES=#794` 运行 `npm run test:integration`。VS Code 1.82.3 开发宿主以测试选项代替系统确认框，工作区外的单文件实测三图解码宽 43、59、71 px；A 引用 B 时 B 的 87 px 图可见，A 仍等待。另跑 `npm run test:browser -- --suite=imageRefresh,imagePopup,imageEmbedParity`，检查点击、取消后回车重试、窄窗和原有图片样式。系统确认框与 SSH 真机按[人工清单](manual-verification.md)核对。

#### V03 实施落档：集中管理与撤销（[#795](https://github.com/ONEGAYI/vsidian/issues/795)）

- 「管理权限」直达「设置 → 权限管理」内当前使用方的首条记录。权限按读取与执行分组。选择「扩大来源」后，宿主根据原始笔记推导可选目录或所属工作区文件夹，展示使用方、原始笔记、新范围和不变的目标；再次确认才保存。读取还可扩至当前宿主所有笔记。单文件无工作区选项。
- [权限服务](../../src/host/permissionService.ts)保留 V02 的单篇记录与存储键。使用方、操作、来源、目标、执行宿主独立匹配；工作区范围固定到批准时所属的最具体文件夹。接入方使用 [同一宿主实例](../../src/host/permissionWiring.ts) 的 `find` 核验，`grant` 保存已确认的单篇授权，`onChange` 订阅撤销并用 `affects` 识别受影响任务；路径真实性和来源租约由使用方在访问时复核。此处是宿主内部接口；组件调用与程序执行由 V04、V12 分别接入。
- 撤销先关读口，再保存。图片按授权编号撤下快照，在途候选换请求号重查。晚到的读取结果、授权确认和扩大来源确认均不能恢复旧权。保活页面重新可见时补送失效；同机其他窗口在查询或重新获焦时核对存储。保存失败恢复原状态并通知用户。
- 在 VS Code 1.82.3 连续确认两个工具时，第二次保存成功后仍可能收到第一次写入的回显。原键读取兼容 V02 的记录数组，下一笔更新将记录与写入实例、递增序号放在同一份快照中。已处理的旧回显不会让第二项失效，也不能恢复已撤销的权限；另一窗口的新撤销即使与旧列表内容相同也会生效。
- 复现：`npx vitest run test/unit/imageAccess.test.ts test/unit/imageResource.test.ts test/unit/settingsPage.test.ts` 覆盖范围、跨机、迟到结果与回滚；`node test/browser/run.mjs --suite=settingsPage,imageRefresh,imagePopup,imageEmbedParity` 核对明暗、窄窗和双语。以 `VSIDIAN_TEST_GROUP=core`、`VSIDIAN_TEST_CASES=#795` 运行 `npm run test:integration`。VS Code 1.82.3 上，A 嵌入 B 后同一张 79 px 外部图按「仅 B → 所属工作区 → 撤销 → 重开」分别画出 1、2、0、0 处。系统确认框以测试选项替代；真实 SSH 和系统交互见[人工清单](manual-verification.md)。

#### V04 实施落档：围栏来源、读取与授权（[#796](https://github.com/ONEGAYI/vsidian/issues/796)）

- **组件入口**：[公开消费样例](../addons/guide/renderers-and-themes.md#从围栏所在的笔记读取文件)选择 `usesSource: true`，用 `sdk.renderers.references` 和回调中的原始 `source` 查询、读取、主动申请与订阅失效。不选择时挂载上下文和两参数 `exportSvg` 均不变。随 API 1.9.0（Vsidian 1.18.0）发行。
- **来源**：[编辑器](../../src/host/textEditorProvider.ts)只从当前面板、绑定到该面板的内部 Live 端口或引用阅读 occurrence 的在场租约取来源。按来源文档的 LF 版本、围栏起点、语言与源码复核，再由[页面专属凭据表](../../src/host/rendererSourceHost.ts)绑定当前组件与装载代次，回包前重新验证。挂载、弹窗刷新和单图操作分别持有短期凭据；编辑器装饰与阅读切块不缓存凭据。引用阅读在生效语言变化时重新切块和检查预算。
- **嵌入停留后再授权**：主文 A 与被嵌入的 B 都等待执行授权时，给 A 的工作区授权如果覆盖 B，B 应自动恢复，不需要切换视图。仅授权 A 时，B 仍需单独确认。VS Code 可能已经回收没有独立标签页的 B 文档；重新绑定、访问或核验依赖时，只按仍在场的 B 重开宿主确认的 URI，核对版本和完整正文，再按原规则检查权限。版本号同为 1 也不能接受内容不同的替换文件。
- **复验**：Windows、VS Code 1.82.3、[混合样例](https://github.com/ONEGAYI/vsidian-block-renderers/blob/6762f5fc/examples/mixed.md)与系统 LaTeX。三处 TikZ 都显示需执行权限后停留 188 秒，在 A 上给两个程序分别选「工作区文件夹」。修复前 B 收到刷新但来源绑定返回 `expired`；修复后不切换模式即显示 A 橙柱上升、B 蓝柱下降。另以「仅此笔记」复核 B 仍须独立确认。[单测](../../test/unit/rendererReferences.test.ts)直接模拟模型回收，无需等计时器。
- **权限**：[宿主读取口](../../src/host/rendererReferences.ts)按 `addon:<组件 ID>`、来源和实际目标查 `read`。缺许可的外部文件不探测，链接、别名和多重硬链接不放行。只有挂载内的真实点击或确认键可申请。宿主展示执行机、组件、来源和文件 / 目录，读取成功才保存所选的持久记录。一次性结果不复用。撤销时收回相关凭据、重挂在场容器并关闭使用该授权的图表弹窗。单次文件上限 12,000,000 字节；文件路径原文上限 32,768 个 UTF-16 码元，绑定源码上限 2,000,000 个码元。
- **复现**：先运行 `node esbuild.mjs`，再运行 `node test/integration/renderSourceProbe/runProbe.mjs --references`。在 Windows / VS Code 1.82.3 上，[公开夹具](../../test/integration/renderSourceProbe/referenceEditor.mjs)在 Live 和首次阅读都画出橙色 A、蓝色 B，悬停时增加一个蓝色 B。两个模式的主文和引用弹窗（含刷新）分别取得 A-61 和 B-93，主文菜单直出的 SVG 含 A-61。脚本申请、伪造句柄与未授权越界读取分别得到 `denied`、`expired` 和 `permission-required`。原始记录在 `out/test/render-source-probe/run-*/report.json`。不带参数仍运行 [V00 观测](../research/render-source-v00.md)。
- **邻接检查**：`npx vitest run test/unit/rendererReferences.test.ts test/unit/rendererSources.test.ts` 验证两组件与图片隔离、越界零探测、授权时效和链接；`node test/browser/run.mjs --suite=addonRendererTakeover,graphicPopup` 用 Chromium 验证鼠标和键盘申请、事件不可复用及旧渲染器。设置 `VSIDIAN_TEST_GROUP=core`、`VSIDIAN_TEST_CASES=#358,#794,#795` 后运行 `npm run test:integration`，旧提供者、图片和撤销 8 项通过。系统确认框与真实 SSH 见[人工清单](manual-verification.md)。

### 4.3 执行服务与验证边界

外部程序来自对应宿主的检测结果或用户机器级配置，不从笔记、工作区项目文件或下载包接收任意命令。区分程序与参数；在独立临时目录处理经批准的输入与输出，限制外部命令、文件访问、运行时间与资源，处理取消、子进程、标准输出和错误、退出码及清场。**路径预检查和临时目录不能代替执行隔离**。P0 分别验证 Windows 本地和 Remote SSH 的实际边界，包括间接文件读取；无法兑现边界的组合不得自动执行，列为该路线的阻塞条件。

#### V12 实施落档：整链确认、逐程序执行（[#802](https://github.com/ONEGAYI/vsidian/issues/802)）

**动态安装清单**：`setup.tools.registerDynamic` 仅在执行机运行组件的发现回调，使用已核验的工具路径。保存和检查标记刷新；复查、授权、导出与执行都在固定依赖后追加本次结果，统一执行数量、路径、文件身份、大小检查，授权和缓存只认合并后的程序身份。回调失败、越界、配置中途变化均不能执行。旧 `register` 不变。工具行的复查与路径窗口各有独立请求，取消草稿保留复查结果，成功保存淘汰旧复查。

[公开调用](../addons/guide/tools-and-resources.md#按来源运行已登记的程序)复用 V04 的来源租约和 V11 的机器级工具路径。[执行服务](../../src/host/rendererExecution.ts)对预检提供 `identify`，对单次调用和导出提供 `run`。静默预检不产生授权，正式运行再核对。主动申请在整链识别后一次确认，重复步骤仅去重展示、不改变执行顺序。取消不写入生效授权；确认后复核全部程序及所选范围，持久选择一次整批提交，逐程序独立匹配、通知和撤销。仅本次不写入，也不发放持久缓存键。程序身份绑定调用名、入口、真实文件、固定参数、运行文件清单与每个文件的设备、节点、长度和时间。用户选择目录或工作区后，整链共同拥有的编译根才可用于本轮文件读取；独立读取接口不扩权。上行及绝对引用仍按来源授权后交付副本。撤销执行权或已读取文件的授权都使在途任务失效。

**持久授权的提交点**（#827）：一次确认只提交一批生效记录。先把新增程序预存为 `pending-program`，此类记录不参与权限匹配、列表展示或编译根判定。预存成功返回后，从最新快照核对批次是否完整，并再次检查取消信号、来源租约、工作区信任及所选范围。复核通过才发起整批提交，以此为授权决定的界线；提交成功后才通知本窗口并允许启动程序。此后取消执行不撤销已经提交的授权。

预存期间失效时只清理最新快照中属于本批的暂存项。即使清理失败，其他窗口或重开后的实例也不会接受 `pending-program`。原有 `program`、文件和目录记录无需迁移。

最终写入可能先改变可读快照再返回失败。当前扩展宿主在收到成功回执前隔离本批新增程序；写入失败时回读最新快照，只移除本宿主的失败批次，不用旧快照覆盖已读到的并发撤销或独立授权。同一进程保留失败批号，拒绝迟到的回显。若回读或补偿写入也失败，当前窗口不执行并提示用户在其他窗口或重开后核对「权限管理」。进程内隔离不跨窗口或重启，不能把失败回执当作磁盘状态的证明。

[隔离执行器](../../src/host/rendererSandbox.ts)每条链使用一个临时根，每步重建独立的只读安装副本和可写工作目录。只有申请的输入和命名产物进入下一步。程序从核实身份的文件句柄复制，页面不给命令行、宿主路径或任意环境。每个宿主实例最多并行 2 条链，另容纳 16 条等待。每步输出和错误流合计上限 128,000 字节，内存或地址空间上限 512 MiB；临时工作目录运行期间巡检顶层、退出后复核整树（512 项，64,000,000 字节），不是磁盘硬配额。超时、取消、撤权先停进程，等待结束并回收临时目录后再交付。不能隔离就拒绝，不回退到直接执行。

- **Windows x64**：[启动器](../../src/host/windowsRendererLauncher.ts)使用系统 .NET Framework 4 的 64 位编译器，在本次私有目录编译随包的固定源码。[LPAC](https://learn.microsoft.com/windows/win32/secauthz/implementing-an-appcontainer) 不授予网络等额外能力；启动属性将程序直接放进[仅一个进程、关闭即终止的 Job](https://learn.microsoft.com/windows/win32/procthread/job-objects)，并禁止启动子进程。每次新建独立应用配置，只对本次副本赋权，工作区或用户安装 ACL 不改。工具需要枚举盘符祖先时可选择临时[本会话路径别名](https://learn.microsoft.com/windows/win32/api/fileapi/nf-fileapi-definedosdevicew)，只指向安装副本，不用盘符，不覆盖已有名字。清场按原值移除并核对无残留，同时核对程序退出、应用配置目录与 SID 映射。宿主断开时启动器读到 EOF 后执行同一清场。
- **Linux x64 普通用户**：[启动器](../../src/host/linuxRendererLauncher.ts)要求可使用无特权用户名字空间的 [bubblewrap](https://github.com/containers/bubblewrap)、系统 Python 3、[Landlock ABI 3](https://docs.kernel.org/userspace-api/landlock.html) 和 x86-64 glibc 加载器。隔离网络、进程与挂载；只挂载必要的系统库、启动用 Python、本步安装文件和工作副本。Landlock 限制可执行目标，进程数上限阻止创建子进程。Linux 初验为本机 WSL，不代表 VS Code Remote SSH 断连已验。
- **异常中断**：硬关机或强制杀死启动器可能中断清场。若宿主日志出现 `sandbox cleanup required`，先按日志路径核实本次临时根、`profile` 和 `owned` 中的新建记录与 SID，确认程序已退出。仅在核实本次启动器来源后，在原登录用户和原临时目录中无参运行该启动器以按记录回收；核对目录、映射及可选别名不再存在后再清理该临时根。无创建凭据或身份不一致时保留现场，不批量删除、不手改映射。

2026-12-12 复验：

1. 以装有 GCC 的普通用户复验。Windows 在仓库根运行 `node test/integration/rendererSandboxDesktop.mjs`，[入口](../../test/integration/rendererSandboxDesktop.mjs)强制使用独立非交互桌面，报告写入 `out/test/renderer-sandbox/run-*/host.log`。Linux 运行 `npx esbuild test/integration/rendererSandbox.mjs --platform=node --target=node18 --bundle --format=esm --outfile=out/test/v12/native.mjs`，再执行 `node out/test/v12/native.mjs`。Windows 11 x64 和 Ubuntu 24.04 x64（WSL 2，bubblewrap 0.9.0、Python 3.12、Landlock ABI 3）均通过。[固定样例](../../test/integration/rendererSandbox.mjs)编译两支本轮程序，用测试存储和选择器替代系统确认。实测受限模式、只读授权不能执行、单文件仅本次、工作区持久授权和逐程序撤销；越界读写、间接读取、目录别名、调用外部命令、子进程和修改安装文件均未放行，第二步只收到指定产物。退出码 7、错误输出、日志超限、循环启动后超时与取消分别断言，逐次检查临时根清除。Windows 同时覆盖临时别名开启和关闭。
2. `node esbuild.mjs` 后执行 `node test/integration/renderSourceProbe/runProbe.mjs --references`。VS Code 1.82.3 的公开组件在 Live、阅读、嵌入、悬停、弹窗及单图操作均收到 `unconfigured`，脚本模拟申请收到 `denied`；两色围栏按原来源绘制。另用 `node test/browser/run.mjs --suite=addonRendererTakeover` 核对真实手势与事件复用，用 `npx vitest run test/unit/rendererExecution.test.ts test/unit/rendererSources.test.ts test/unit/addonTools.test.ts` 复核文件身份替换、撤权、过期及桥接预算。真实确认框与跨机验证见[人工清单](manual-verification.md)和 V13。
3. **工具兼容性**：本机 TeX Live 2025 的 `xdvipdfmx` 依赖库虽可读取，LPAC 加载 `kpathsealibw64.dll` 仍报访问被拒绝；不为此放宽隔离。改用[组件侧固定样例](https://github.com/ONEGAYI/vsidian-block-renderers/issues/1#issuecomment-7646083702)，在独立非交互窗口站调用生产 `RendererExecution.run`，XeLaTeX → dvisvgm 两步均退出 0。SVG 有 29 条路径、1 个内嵌 PNG，无外部引用和私有路径；核对了中文、公式、橙色图例与五点折线。组件装包联验和工具专属清单归 R07。

**Windows 非交互桌面回归**：在宿主独立桌面中，静态链接 USER32 的程序曾在进入 `main` 前退出 `0xC0000142`，标准输出和错误流都为空。启动器现在按步骤在非交互窗口站新建独立桌面，用 [STARTUPINFO 指定桌面](https://learn.microsoft.com/windows/win32/winstation/thread-connection-to-a-desktop)，仅在新桌面的创建描述符中给本步 LPAC SID [读取和写入对象](https://learn.microsoft.com/windows/win32/winstation/desktop-security-and-access-rights)的权限。仍只继承三条标准流，不改已有桌面、窗口站或安装目录权限。测试用例核对实际窗口站、各步独立桌面，并断言创建窗口、安装钩子和切换桌面的访问请求均被拒绝。程序退出后关闭桌面和窗口站句柄，初始化失败不回退到用户桌面。

#### V13 实施落档：Remote SSH 执行与失联（[#803](https://github.com/ONEGAYI/vsidian/issues/803)）

Remote SSH 断开时，远端扩展宿主可能继续运行。[来源租约](../../src/host/rendererSourceHost.ts)只在 SSH 页面有在途执行请求、已准许的查询或已交付产物时检查客户端连接。每页共用一次在途检查，成功结果交付前复核；平时每隔 2 秒探测，6 秒没有 RPC 回执时撤销本页相关租约、中止程序、释放依赖。返回值为 `false` 仍表示客户端可达，不因切标签、进入阅读模式或应用失焦判定断连。本地和只有普通文件引用的页面不轮询。

[可见页面](../../src/webview/rendererSources.ts)连续 8 秒收不到探测时独立收回相关挂载，防止断网期间继续使用旧图。隐藏页面由宿主检查，重显再恢复页面计时。重连后旧请求只得到 `expired`，新挂载重新确认实际来源、程序和已有权限。失联不删除用户的持久授权。

若临时目录回收失败，执行宿主日志以 `sandbox cleanup required:` 给出本次目录，不交付产物。Linux 上应回到对应远端，确认目录在该用户临时根内、所有者与创建时间匹配、路径不是链接且本次程序已退出，再清理该单一目录。无法确认归属或发生硬中断且无可靠记录时保留现场，不能按 `vsidian-run-*` 批量删除。Windows 还须按 V12 核对应用配置和别名。

[复现入口与实测记录](../research/renderer-ssh-v13.md)：Windows VS Code 1.82.3 通过 Remote - SSH 0.106.1 连接一次性 WSL Ubuntu 24.04 测试机。本地身份的同指纹授权无效；真实 Linux 程序使用远端输入与临时根。程序运行中撤权、停用、断连后旧产物均未交付。切后台 9 秒保留任务，切断 SSH 9.5 秒则远端运行目录清零，重连后重新读取输入并绘制。人工确认见[清单](manual-verification.md)。

## 5. 运行资源与公共控件

### 5.1 分发、迁移与恢复（Q7–Q14、Q17–Q18、Q34）

- 小型依赖随扩展，大型运行资源独立锁版；系统程序仅检测和配置。下载源支持自动、维护者 GitHub Releases、能得到相同文件的上游源或 CDN、自定义地址和本地导入。不得把 GitHub 可达性变成唯一前提。发布前核对各文件再分发条件。
- 锁定清单由受信扩展提供，至少标识使用方、资源、版本、平台或架构、兼容关系、允许的文件、大小和 SHA-256。下载、导入、复制发现均按同一可信清单校验，不信任包内自报摘要。拒绝越界条目、未知可执行内容、损坏和不完整包。先暂存校验再切换，中断不能破坏现有可用版本。
- 主机上默认使用独立于安装目录的资源目录，允许用户指定绝对路径。启动扫描并响应运行期变化，复制未结束不生效；识别后恢复已打开内容。支持复制目录、单包 ZIP、全部已装资源导入导出、在联网机不启用各类型就能下载全部资源。迁移物不包含授权、程序、笔记内容、缓存或原机器绝对路径依赖。
- 不设独立离线模式。缺包不自动下载，首次打开不主动拉取；本地识别和导入不触网。网络失败保留重试和导入。Remote SSH 首版由远端存储、查找和导入，明确显示位置；本机向远端自动传输后续再做。
- 兼容旧版本继续可用，可提示更新、允许并存和手动切换；不兼容或校验失败说明原因，不冒充可用。移除当前资源需二次确认，不关闭渲染类型，也不移除系统程序。资源目录、下载源、外部路径属于机器；渲染开关、引擎等使用用户默认和工作区覆盖。
- Jieba 先接入共用服务，再迁移存量，最后收回重复实现。保留旧设置键、已有合格文件、现有下载源、本地目录与 `.tgz`、打开目录、失败回退内置分词等入口。迁移失败可继续用旧路径，不强制重下；不得用新格式覆盖唯一可恢复副本。

#### 在线安装实施记录（V05，#791）

宿主的 [RuntimeResourceService](../../src/host/runtimeResourceService.ts) 将一份受信清单绑定到一个使用方、资源和精确版本，并核对执行平台、架构及文件表。[宿主端口](../../src/host/runtimeResourceWiring.ts) 提供执行机上的文件访问、限量下载、目录定位和可取消进度通知。逐文件 HTTPS 与归档提取两种来源都只能提供字节。每个文件先按大小和 SHA-256 校验，写入独立暂存目录后再读回校验，全部通过才提交目录。已合格的同版副本原位复用；替换损坏副本时先保留原目录，提交失败或提交前取消则还原。

[Jieba](../../src/host/jiebaResourceService.ts) 沿用 `globalStorage/jieba-wasm/2.4.0` 和原有四档来源。仅主动点击时获取，取消不报错；失败时已合格的版本保持可用，否则使用内置分词。V06 可复用 `download`、`install`、`verify` 和 `openDirectory`，在受控文件访问落地时一并提供组件稳定接口。当前宿主类型不作为公开 SDK 签名。

验证入口：`npx vitest run test/unit/jiebaResourceService.test.ts test/unit/jiebaResourceWiring.test.ts` 覆盖中断、取消、损坏和目录提交；设置 `VSIDIAN_TEST_GROUP=core`、`VSIDIAN_TEST_CASES=jieba 端到端` 运行 `npm run test:integration`，真实下载并断言 Webview 的分词引擎及初装、重装失败后的正文绘制。

#### 离线搬运与受控读取实施记录（V06，#797）

[宿主运行资源接口](../../src/shared/addonRuntimeResources.ts) 随组件注册代次隔离；[消费样例](../addons/guide/tools-and-resources.md#运行资源管理与读取) 区分普通停用仍保留的管理与仅本次运行有效的读取。默认目录为执行宿主的 `globalStorage/runtime-resources/<组件 ID>`；用户可改存储根，目录和版本偏好留在执行机。旧调用无需声明清单。随 API 1.9.0（Vsidian 1.18.0）发行。

启动与文件监听只核对已登记的目录。目录内多出未知文件、链接、缺失核准文件或摘要不符，整版不可用。ZIP 为本组件单版或所有已验证版本的标准 ZIP32 存储包（最多 512 MiB）；只接受平台导出的完整原包。先校验全部条目，再逐版经 V05 暂存提交。完成提交后取消不会删除已验证副本。只通过宿主选择器指定导入、导出和自定义目录，不跨组件搬运。

整棵目录移入时，[VS Code 1.82.3 使用的 Linux 监听器](https://github.com/parcel-bundler/watcher/blob/v2.1.0/src/linux/InotifyBackend.cc#L151-L166)可能只报告顶层创建，漏掉已有子目录内后续的写入。Linux 执行宿主在每次核验前按兼容清单逐级补挂目录监听，同名目录被替换后改听新目录。Windows 沿用原递归监听，避免子目录句柄阻止整版移出。

选择器按执行宿主判定路径，不要求与扩展存储使用同一协议。VS Code 1.82.3 本地实装中，扩展存储使用 `vscode-userdata:`，用户选中的文件或目录则为 `file:`。SSH 支持宿主映射的文件及可核实为当前远端的路径；不读取桌面客户端或其他远端的同名路径。

验证入口：`npx vitest run test/unit/addonWiring.test.ts` 覆盖公开入口、停用预下载、版本选择、目录迁移、ZIP 与失效；`VSIDIAN_TEST_GROUP=core`、`VSIDIAN_TEST_CASES=附加组件运行资源` 运行 `npm run test:integration`，在真实 VS Code 宿主验证目录监听、半包、复制完成后读取及篡改失效。

#### Jieba 存量原位接管（V07，#798）

内置清单直接使用执行宿主的 `globalStorage/jieba-wasm/2.4.0`。不复制、不写迁移标记、不改设置键。目录监听不可用时仍从原路径启动复核。jsDelivr、npmmirror、自定义 HTTPS、本地目录和 npm `.tgz` 都由运行资源服务按清单暂存、校验及提交。取消或失败后复核原件；无合格副本才回退内置分词。移除前确认主机和版本，再复核目录，避免误删混入的文件。

2026-12-12 在 Windows / VS Code 1.82.3 验证：

- **跨构建重启**：在独立用户目录的普通窗口用 `fb232dfe` 宿主从真实 npm 包安装，保存 jieba 引擎、自定义下载源、URL 和本地路径。关闭后换用本次构建，沿用该用户目录。扩展宿主的下载请求为零，四项设置和两个文件的修改时间不变，Webview 报告 `jiebaEngine=jieba`、`paint.textVisible=true`。再分别通过 npmmirror 和自定义 HTTPS 源重装，均复用原件。跨重启须使用普通窗口，1.82.3 的 `--extensionTestsPath` 模式不持久化这些设置。
- **运行中恢复**：设置 `VSIDIAN_TEST_GROUP=core`、`VSIDIAN_TEST_CASES=jieba 端到端,附加组件运行资源` 后运行 `npm run test:integration`。本次另将 `VSIDIAN_TEST_JIEBA_TGZ` 指向 [jieba-wasm 2.4.0 原包](https://registry.npmmirror.com/jieba-wasm/-/jieba-wasm-2.4.0.tgz)的本地绝对路径。两项通过，覆盖 jsDelivr、本地目录、重装失败、额外文件保护、等长损坏与修复后的实际引擎和正文绘制。未指定本地包时从目录修复。
- **故障与取消**：`npx vitest run test/unit/jiebaResourceService.test.ts test/unit/jiebaResourceWiring.test.ts test/unit/wordMotion.test.ts` 覆盖只读目录、监听失败、过期检查、取消、打开目录命令、移除确认及迟到的 Webview 加载结果。系统文件管理器表现与 Remote SSH 见[人工验证清单](manual-verification.md)。

### 5.2 设置操作（Q10、Q31）

平台保留设置外壳、作用域、总开关和故障恢复，提供下列可组合控件或同等能力；名称是设计索引，不是已发出的 SDK 符号。

- `ExpandableSetting`：展开和开关分离；`StatusIndicator`：图形与短文字并用，不能只靠颜色。
- `ResourceItem`：按资源种类、状态提供下载、取消、导入、版本、移除和打开目录。依赖缺失只汇总当前选中路径。
- `ExecutablePicker`：每个工具的「配置」窗内独立「自动识别」。单结果填入草稿并可还原，多结果列出版本与完整路径供选择，无结果保留输入并允许手填。保存才生效，取消或切换工具丢弃迟到结果。外层「重新检测」只复查，不覆盖手动配置。
- `PermissionItem`：展示范围和状态、申请、撤销、跳转到权限管理。没有单项记录的设置页通过可选的 `settingsControls.managePermissions()` 定位到自己的记录，不接受其他组件身份或预设授权。
- `SettingsNavigation` 与 `Toast`：从缺失提示主动前往设置，打开正确组件、展开、滚动并短暂高亮唯一目标，在目标页提示下载、导入或配置路径。不在编辑器等待气泡消失，不因重复渲染反复弹出。

V08（#792）已实现为编辑器 `sdk.settingsNavigation?.open` 与自绘设置页 `sdk.settingsContext?.revealTarget`，轻提示是跳转的可选参数。见[详情规格 §3.1](addon-settings-detail.md)和[设置、界面与语言指南](../addons/guide/settings-and-ui.md#从编辑器直达组件设置)。发行状态以 API 变更日志为准。

#### 自绘设置控件（V09，[#799](https://github.com/ONEGAYI/vsidian/issues/799)）

[设置页 SDK](../../src/shared/addonSettingsUi.ts) 提供可选的 `settingsControls`。组件可只用其中一项，也能继续全部自绘。展开行的开关由组件写入当前作用域，更新时保留原生展开状态和内容节点。关闭功能或走另一条路径时传 `required: false`，不对未使用的资源发出警告。[组合示例](../addons/guide/settings-and-ui.md#组合自绘设置控件)演示如何接入已有设置。

运行包行直连 V06。宿主同时核对当前面板、已下发的装载代次和实际仍打开的组件。展示版本不等于切换版本；只对已安装的兼容版提供切换、打开目录和移除。移除沿用宿主确认，关闭设置页会使在途确认失效。内置和程序行没有下载、移除操作。权限行将主动申请或撤销交给组件已有的受控操作，不自行改权；「管理权限」按当前装载身份直达 V03。工具路径弹窗由 V11 接入。

R05 消费补充（[#797](https://github.com/ONEGAYI/vsidian/issues/797)、[#799](https://github.com/ONEGAYI/vsidian/issues/799)）：[宿主](../../src/host/addons/addonRuntimeResources.ts)的可选 `setup.runtimeResources.setCustomSource` 为本代组件登记一个显式 HTTPS 根，机器配置由组件保存和恢复。不能覆盖清单来源。设置或清除后，已打开的资源行按 ID 刷新，无需重新挂载；页面不传 URL。显式选择与自动选择分开，未选的自定义源不进入自动候选，失效 ID 不回退到默认源。单包与批量仍走同一可信清单校验。

2026-12-12 在 Windows 验证：

- `npx vitest run test/unit/addonWiring.test.ts test/unit/addonPageLoader.test.ts -t "#799|自定义下载源"`：模拟网络和系统选择，真实资源目录与服务验证停用预下载、取消、拒绝与确认移除、过期装载拒收、按 ID 更新与清除自定义源、失败不回退及按代次隔离。
- `node test/browser/addonSettingsContext.mjs`：真实设置页装载[公开消费夹具](../../test/fixtures/addon-v02/addon/settingsContextSettings.ts)，通过 390px 暗色与 1100px 亮色的中英文键盘、状态图标、进度、选版和权限定位检查。宿主消息由浏览器夹具提供。
- `VSIDIAN_TEST_GROUP=core`、`VSIDIAN_TEST_CASES=#799` 运行 `npm run test:integration`。Windows 独立隐藏桌面的 VS Code 1.82.3 中，编辑器请求实际展开并定位自绘行；同次装载的资源行在设置、清除自定义源前后依次显示「导入 → 下载和导入 → 导入」，不联网。返回编辑器核对 `view.state.paint.toast`。真实系统确认、Remote SSH 和屏幕阅读器见[人工清单](manual-verification.md)。

#### 系统工具路径（V11，[#801](https://github.com/ONEGAYI/vsidian/issues/801)）

- 宿主 `setup.tools?.register(name)` 声明程序，设置页通过 [`settingsControls.resource`](../addons/guide/tools-and-resources.md#系统工具路径配置) 组合。本地及远程都按执行宿主检查，机器身份、组件与程序名共同确定存储键，设置同步、工作区覆盖和离线包均不参与。先核对当前面板及装载代次，保存前再次核对；识别、取消和复查都不写入。
- VS Code 1.82.3 实装中，快速保存两个程序后，`globalState` 曾短暂回显仅含第一个程序的旧快照，重启也可能丢失配置。宿主改在 `globalStorageUri/tool-paths` 中按键独立写入、原子替换。没有该文件时兼容旧 `globalState` 键；新记录损坏或不可读不沿用旧值。每次使用仍重新检查入口和实际程序身份。
- [宿主路径服务](../../src/host/addons/addonTools.ts) 仅接受绝对路径和已登记的程序名。逐项查宿主 `PATH`，不调用 shell 或程序本身；Windows 只查 `.exe`，Unix 检查可执行位。调用入口和链接目标都排除工作区及组件运行资源目录。展示安装目录的版本线索，不把目录年份当成程序版本。
- 对已登记安装清单的工具，设置页和宿主检查都沿用执行服务的安装文件复核。路径可用但清单有缺项时保留已保存路径，`missingRuntime` 提供首个不可用的相对文件名。控件提供「重新检测」，补齐后显示正常，不把不完整的安装交给执行器。
- V12 使用本次注册的 `record.tools?.resolve(name)`，仅在已保存的路径仍匹配时取得 `path`（保留多调用名）、`realPath` 和 `identity`（文件设备、节点、大小与时间）。换路径、换文件、重定向链接或释放组件后不能使用旧结果。执行前仍须复核调用代次、实际目标、来源和授权，并落实第 4.3 节 的隔离。
- R10 复用系统图前，按运行步骤原顺序查询程序。只对有持久执行权的程序链返回可选 `engineKey`，绑定来源、组件、执行机和已核实的程序及安装文件身份；执行与查询使用同一分区算法。键只参与缓存比对，不能申请权限或替代依赖检查。

复现：`npx vitest run test/unit/addonTools.test.ts test/unit/addonWiring.test.ts test/unit/addonPageLoader.test.ts -t "#801"` 验证跨机、跨组件、手填、文件替换、链接和过期装载；`node test/browser/addonSettingsContext.mjs` 验证 390px 暗色和 1100px 亮色的中英文候选、零结果、还原、迟到响应和键盘焦点。设置 `VSIDIAN_TEST_GROUP=core`、`VSIDIAN_TEST_CASES=#801` 运行 `npm run test:integration`，在三项都已安装的机器上加 `VSIDIAN_TEST_NATIVE_TOOLS=1` 强制检查实际命中。

2026-12-12 Windows / VS Code 1.82.3 实测：XeLaTeX 和 xdvipdfmx 各填入 TeX Live 2025 的一个路径；pdftocairo 跳过首个 `.cmd` 包装，列出 TeX Live 2025 和 Poppler 25.07.0 下的两个完整路径，选择前输入框为空。三项在保存前都未配置，保存和复查后都保留所选路径。测试使用临时配置目录，未执行候选。SSH 实机见[人工清单](manual-verification.md)。

## 6. 图形生命周期与导出

- 沿用[图形化代码块交互](graphic-code-block-interaction.md)。实时预览中光标或选区触及围栏只显源码，不逐键渲染；离开后按视口恢复，保持查找显形、折叠和图形本体防误触。兼容大小写与别名的匹配须由使用方选择加入，不全局改写已有精确匹配规则；语言冲突沿用提供者选择和停用恢复。
- 标准操作保留查看、编辑源码、缩放平移、刷新、复制源码、导出 SVG/PNG。为具备相应产物的图形增加「复制图片」与「复制 SVG 源码」，包括 Mermaid；图像剪贴板与文本剪贴板分别验收，失败须反馈。
- 依赖变更只使关联结果失效。可见且有权才重绘，屏外延迟；停用、撤权、来源切换时释放订阅。区分删除与暂时不可访问；旧任务完成后不能覆盖新内容。
- [通用 Markdown 导出](markdown-export.md)：单篇仍保留围栏，目录导出按既有开关、格式、主题和会话契约转换；无法出图时保留原围栏和警告。不能用新权限绕开原有导出目录限制。
- [PDF 导出](pdf-export.md)：支持当前文档、选区、批量和合并，遵循原有输入版本、引用来源、资源路径和远程执行边界。保留实际来源与请求样式，等待成功或明确失败，不能把未完成占位当作图。
- 批量处理先按使用方、来源、目标和操作去重汇总缺失授权。允许集中处理、拒绝部分、继续或取消；继续时未授权的图保留源码并记录逐项警告，其余图照常输出。运行中遇到未预见的受限依赖，不自动放行或连续弹窗。导出不改原文。

**诊断定位（V04、R09）**：组件可在 Live 挂载或刷新中提供[定位错误](../addons/guide/renderers-and-themes.md#从诊断跳到围栏正文)。平台要求用户在该容器内主动操作，并用当前挂点及扫描得到的 `lineMap` 定位到正文。行号无效、正在组合输入、实例已失效或仅能匹配同码围栏时不跳转。只读、弹窗取图和旧提供者不新增定位操作。

### 单图复制与导出（V15）

[#805](https://github.com/ONEGAYI/vsidian/issues/805) 沿用已有 `exportFormats: ['svg']` 与 `exportSvg`。实时预览右键按当前实例的来源取图，图表弹窗复制当前快照。图片为两倍内在尺寸的 PNG，SVG 文本与单图导出共用序列化。原「复制源码」仍取开闭围栏之间的原文。渲染失败或缺少 SVG 能力时隐藏两个新操作；剪贴板能力按图片、文本分别判断，写入失败在原视图提示。详见[图表交互约定](graphic-code-block-interaction.md#交互行为)。

在 Windows 独立工作树执行 `node esbuild.mjs` 后，运行 `node test/integration/renderSourceProbe/runProbe.mjs --clipboard`。入口强制使用独立窗口站，在确认隔离并持有剪贴板互斥锁后才执行复制。真实 VS Code 1.82.3 中，Mermaid 与[公开样例](../../test/integration/renderSourceProbe/referenceEditor.mjs)均通过原文、SVG 文本和 Ctrl+V 图片检查；阅读模式嵌入 B 的同码围栏粘贴为蓝色 B-93，主文是橙色 A-61。宿主测试钩子截获两种格式的另存为请求，在 `out/test/render-source-probe/run-*/` 留下 SVG、PNG、截图、`clipboard.json` 与 `report.json`。系统另存为对话框和安装态另见[人工清单](manual-verification.md)。

### 6.1 代码块提供者的别名和大小写（V10，[#800](https://github.com/ONEGAYI/vsidian/issues/800)）

选择加入的提供者在现有 [`sdk.renderers.register`](../addons/guide/renderers-and-themes.md#热更新围栏别名) 上声明 `aliases` 或 `caseInsensitive`，句柄的 `updateAliases` 整组替换别名。所有拼写共用同一个 `addonId/rendererId`、发现批次与回调。匹配完整的围栏标记；原始大小写和别名继续用于来源、弹窗定位与取图。随 API 1.9.0（Vsidian 1.18.0）发行。

[宿主选择](../../src/shared/addonRenderers.ts)对已知拼写按可用候选、主题例外、精确首选和批次处理；对其他拼写，只在选择忽略大小写的候选之间选择。只有这些候选的首选可以用于其他拼写；若有多条历史首选，先取实际拼写，再取小写键或最先保留的一条。页面和宿主复用同一查找规则。引用阅读的切块缓存随匹配规则更新；撤下别名会释放旧挂载，旧来源随即失效。重复释放不会撤下同 ID 的新注册。

在 Windows / VS Code 1.82.3 运行 `node esbuild.mjs` 后，再运行 `node test/integration/renderSourceProbe/runProbe.mjs --aliases`。[公开夹具](../../test/integration/renderSourceProbe/referenceEditor.mjs)把 A 的 `V00` 和 B 的 `PiC` 交给同一提供者。实测两种模式内不改笔记就能加、删和恢复 `pic`。删除后 B 的蓝色标记退回普通代码，重新加入后恢复 B-93；A 的旧精确首选保持黄色，清除后恢复橙色 A-61。切到无 SVG 能力的首选时，弹窗按钮减少一个。内置 Mermaid 始终有可见 SVG。首次阅读、悬停、主文与嵌入弹窗及刷新均按实际来源出图；旧来源返回 `expired`。证据在 `out/test/render-source-probe/run-*/report.json`。

邻接验证：同一入口的 `--references` 保持 V04 行为；`VSIDIAN_TEST_GROUP=core`、`VSIDIAN_TEST_CASES=#358` 下运行 `node test/integration/runTest.mjs`，旧提供者 5 项通过；`node test/browser/run.mjs --suite=addonRendererTakeover,graphicPopup,mermaidPaint` 三组通过。安装态及远端按[人工清单](manual-verification.md)与 V19 复验。

### 6.2 按来源订阅依赖（V14，[#804](https://github.com/ONEGAYI/vsidian/issues/804)）

- **公开入口**：[订阅文件变化与隔离缓存](../addons/guide/renderers-and-themes.md#订阅文件变化与隔离缓存)和[可编译消费例](../../test/addonApi/publicApiConsumer.ts)。成功读取后按引用原文调用 `references.watch`。宿主为每次挂载分开保存授权请求和成功读取的文件；查询、被拒、读取失败及仅本次许可不能建立订阅。订阅前、核验中与回报前检查来源和持续授权。撤权、换代及退场沿用 V04 的失效与释放机制。
- **新鲜度**：[依赖核验](../../src/host/rendererDependencies.ts)和[图片刷新](../../src/host/imageRefreshCoordinator.ts)共用 400 ms 事件合并、30 秒周期核验和 5 秒唤醒节流。精确事件即使元数据不变也通知；无事件时比较文件身份、大小和修改时间。恢复可读通知 `changed`，删除与不可访问分别通知 `deleted`、`inaccessible`，状态未变不重复通知。与图片的工作区扩展名监听不同，依赖只在实际执行宿主非递归监听已读文件所在目录，按文件名过滤，不枚举目录，单文件同样生效。
- **视口与缓存**：隐藏面板暂停核验，恢复时补查。已挂载的屏外围栏先收到 `visible: false`，回到视口补送最新状态；进入源码态释放挂载。组件负责取消旧任务和重绘。`references.cachePartition` 根据执行宿主、使用方和实际笔记生成不透明分区，不包含短期凭据、源码版本或授权状态。命中仍须重新核对权限、源码、外观、配置和所用文件。
- **Live 滚回原图**：CM6 回收屏外 DOM 后，每个编辑器最多暂存最近 8 个有效的来源挂载。点击别处显露语法或编辑其他段落，滚回时沿用原图和依赖订阅，不再调用 `mount`。同码围栏各自独立。改写围栏范围、进入源码、折叠围栏或所在章节、撤权、提供者换代、切换明暗、关闭视图都会释放旧挂载。已过期的绑定不占用暂存名额。通过 `refViews.mountEmbed` 挂过引用的容器在脱树时会[释放引用子根](addon-reference-views.md#6-嵌入契约t06)，滚回时重新挂载外层图形。浏览器回归 `addonRendererTakeover` 检查实际绘制、挂载与释放次数及同码图移动后的编辑位置。
- **在图前后输入**：Live 中，正文编辑只移动围栏时保留原图、在途渲染和依赖订阅。页面按当前挂点核对语言与源码；宿主按权威 LF 增量跟踪原区间，使用凭据时复核新位置的围栏。区间被改写、版本不连续、提供者换代或撤权时释放旧挂载，不能凭相同源码改绑邻图。阅读、弹窗和单图取图仍用原版本快照。
- **首次请求与重开**：首次请求遇到输入尚未写回时，等写回后用最新位置绑定；旧版请求返回过期时，只在版本前移且原挂点仍有效时重试。嵌入笔记重开后，按重新取得的文档核对资源根、版本和围栏。
- **复现**：运行 `node esbuild.mjs`、`node test/integration/renderSourceProbe/runProbe.mjs --dependencies`。Windows / VS Code 1.82.3 上，[公开夹具](../../test/integration/renderSourceProbe/referenceEditor.mjs)的 `view.state.paint.renderers` 显示：改 B 只使可见 B 从蓝色变为绿色，屏外 A 回到视口才由橙色变为紫色。删除 A 的依赖、同名目录占位和恢复依次得到三种通知。编辑 A 期间仅 B 重画，离开后 A 取得新内容；关闭重开两篇笔记的分区仍各自稳定。原始记录见 `out/test/render-source-probe/run-*/report.json`。
- **组合复验**：`node test/integration/renderSourceProbe/runProbe.mjs --aliases --dependencies` 同时启用 V10 和 V14。Windows / VS Code 1.82.3 上，撤下 `pic` 后释放的旧挂载未收到依赖通知；重加别名后，修改 B 旁的文件只重绘可见的 `PiC`。重开时夹具向新页面补发别名，A、B 的分区分别保持不变。
- **切换与实际挂载次数**：阅读切回 Live 时，释放主阅读容器内的来源挂载并取消待挂载的观察。阅读预挂载块和嵌入卡内使用来源的提供者首次进入视口才运行 `mount`。在围栏内连续编辑两笔，直接统计组件入口：独立探针修复前记录到 4 次隐藏阅读挂载，修复后独立和组合探针均为 0 次，光标离开后对应 Live 围栏只挂载 1 次。远处阅读锚点往返 Live 保持原位，滚回文首才绘制该图。
- **回调异常**：`watch` 和 `onDidInvalidate` 的同步异常及异步拒绝均按当前装载记录交给 `reportRuntimeFault`，不打断后续清理。已退订文件或旧装载的迟到拒绝不影响当前组件。运行 `npx vitest run test/unit/addonPageLoader.test.ts test/unit/addonRendererTakeover.test.ts -t "#804"` 可复验代次、故障上报及待挂载回收。
- **邻接检查**：`npx vitest run test/unit/rendererReferences.test.ts test/unit/rendererSources.test.ts test/unit/imageAccess.test.ts test/unit/imageRefreshCoordinator.test.ts` 覆盖跨组件和跨执行机隔离、路径重定向、撤销、释放与迟到事件。`node test/browser/run.mjs --suite=addonRendererTakeover,graphicPopup` 回归既有渲染器和弹窗。真实 SSH 断连见[人工清单](manual-verification.md)。

### 6.3 输出前集中确认权限（V16，[#806](https://github.com/ONEGAYI/vsidian/issues/806)）

**组件接入**：[开发者指南](../addons/guide/exports-paste-and-refs.md#围栏输出前集中确认权限)和[编译样例](../../test/addonApi/publicApiConsumer.ts)使用同一 `context.exportConverters.register`。检测 `supportsPreflight` 后再登记带 `preflight` 的围栏转换器。只在 `convert` 内调用 `output.read` 或 `output.run`。未选择加入的提供者不接收新增字段，沿用原有的会话与故障回退。随 API 1.9.0（Vsidian 1.18.0）发行。

**导出接入**：[宿主工厂](../../src/host/exportPreflightWiring.ts)接收编辑器所用的权限、引用与执行服务。[预检](../../src/host/exportPreflight.ts)先固定每个位置的提供者、格式、主题、来源和版本。按同一执行机上的组件、来源笔记、实际目标和操作去重。执行另核对程序身份，列表保留实际位置和调用入口。外部文件在获准前不探测。缺少许可才显示一次多选，默认全不选；Enter 继续，Esc 取消输出。不写授权表，撤销已有权利立即终止相关转换。运行中新发现的受限依赖不追加弹窗，组件忽略拒绝并返回缓存也不能交付。

1. 从每篇实际来源的固定输入调用 `scanExportFences({ fsPath, text, version })`，按本次选区、嵌入与图形开关保留需要输出的出现项。同一篇 B 由 A 引入两次就保留两项，不从 A 的展开文本猜 B。偏移一律是原笔记的 LF 坐标。
2. 对整个任务调用一次 `createExportPreflight(permissions, rendering)(fences, { pool, signal, purpose, format, theme })`，传入本次任务信号和用该信号创建的执行池。返回 `undefined` 时取消，不发布结果。
3. 按出现序号调用一次 `batch.render(index)`。未接管返回 `undefined`，走旧路径；失败保留源码，`batch.warnings` 按出现序号包含实际路径、行号、偏移和原因。成功沿用转换器的格式与字节结果；交付前再查 `batch.current(index)`。任务收尾释放 `batch.dispose()` 并等待 `pool.dispose()`。

**复现与边界**：

- 在装好锁定依赖的工作树运行 `node esbuild.mjs` 和 `node test/integration/renderSourceProbe/runProbe.mjs --preflight`。Windows / VS Code 1.82.3、Node 18.15.0 实测，公开组件在两种视图中分别画出 A-61 和 B-93。使用 A v1、带未保存修改的 B v2、重复的 B v2 三个位置，共显示两条外部读取请求。Esc 不创建转换会话；仅选 A 取得 A-61 SVG，两个 B 都报告第 3 行未获准；空选继续报告三处拒绝。没有持久授权。原生选择截图、报告与宿主日志见 `out/test/render-source-probe/run-*/`。
- `npx vitest run test/unit/exportPreflight.test.ts test/unit/addonExportConverters.test.ts test/unit/rendererReferences.test.ts` 验证读取与执行隔离、换程序、换提供者、撤权、晚到回包、隐式依赖、超时和取消。与 V12 的本机执行服务组合验证时，以外部合成文本和已配置的 `findstr.exe` 为例，五轮选择（只读、只执行、都允许、空选、取消）中只有都允许时执行一次并读到样例。组合测试的选择由夹具提供，未模拟沙箱。
- 本节验收共享宿主接缝。目录 Markdown 的展开映射与实物由 [V17](https://github.com/ONEGAYI/vsidian/issues/807) 核对，PDF 各输出模式的装配及实物由 [V18](https://github.com/ONEGAYI/vsidian/issues/808) 核对。SSH 与人工操作见[人工清单](manual-verification.md)。

### 6.4 通用 Markdown 目录导出（V17，[#807](https://github.com/ONEGAYI/vsidian/issues/807)）

目录导出与编辑器共享权限、来源和执行服务。[快照适配](../../src/host/markdownExport/fenceSnapshots.ts)先锁定磁盘原文；[图表会话](../../src/host/markdownExport/converterSession.ts)按实际来源与行号对应 `scanExportFences`，只对选中的闭合围栏预检。旧围栏转换器也收到实际来源，仍按原请求形状调用。开关、失败与取消规则见[通用 Markdown 导出](markdown-export.md#导出选项与图表)。

复现：准备好子模块与依赖后，运行 `node esbuild.mjs` 和 `node test/integration/renderSourceProbe/runProbe.mjs --markdown`。Windows 隔离桌面、VS Code 1.82.3 的公开组件样例使用工作区导出命令和实际多选框。A 与 B 各有一段 `./same.svg`，A 另嵌入 B。三处输出合并为两条待确认项：Esc 后输出目录为空；只选 A，嵌入和独立的 B 均保留围栏；全选后从 A 的两条图像链接读到 A-61、B-93，从 B 读到 B-93。结果在 `out/test/render-source-probe/run-*/report.json`、`markdown-0` 至 `markdown-2`。

### 6.5 PDF 中的组件图形（V18，[#808](https://github.com/ONEGAYI/vsidian/issues/808)）

四个 PDF 入口与预览复用本节的集中预检。组件按 `location.purpose === 'pdf'` 识别本次请求。固定版本、选区边界、装配与跨宿主职责见 [PDF 导出 §3.4](pdf-export.md#34-组件图形v18808)。

**实物复现**：在备好锁定依赖、导出子模块和本机 Chrome 或 Edge 的 Windows 工作树，设置 `VSIDIAN_TEST_HOST_MODE=desktop`，运行 `node esbuild.mjs` 和 `node test/integration/renderSourceProbe/runProbe.mjs --pdf`。使用 VS Code 1.82.3 的独立测试桌面；[公开夹具](../../test/integration/renderSourceProbe/extension.cjs)注册转换器，[用例](../../test/integration/renderSourceProbe/pdfProbe.mjs)通过实际命令导出，保存位置使用临时目录钩子。在 `out/test/render-source-probe/run-*/` 查看报告、选择器截图和 PDF。用 `pdftoppm -jpeg -scale-to 800 merged.pdf merged` 可逐页复核。

2026-12-12，Windows、VS Code 1.82.3、HeadlessChrome 158：先核对实时预览 A 橙、B 蓝的绘制，再用未保存修改删掉普通图片对照，确保 PDF 中的颜色和文字只来自围栏。自动预览不申请缺失许可，正式输出用原生多选。Esc 不开会话，转换中取消触发中止信号，均无保存目标。七份 PDF 核对了文字与栅格化页面：

| 文件 | 实际输出 |
| --- | --- |
| `current.pdf` | A 和嵌入的 B 都读取各自的 `./same.svg`，分别显示橙色 A-61、蓝色 B-93；使用捕获时的 v2，不含后来 v3 追加的文字。 |
| `partial.pdf`、`denied.pdf` | 只准 A 时 B 第 3 行保留源码；空选继续时两处都是源码，均列出实际路径与行号。 |
| `selection.pdf` | 两段选区只有 A-61 和 A-AFTER，未带入标题或 B；转换回调位置仍是原文 LF 偏移 11。 |
| `batch-A.pdf`、`batch-B.pdf` | 三次预检先于同一转换会话。A 含两图，B 只有蓝图，使用新一轮的未保存正文。 |
| `merged.pdf` | B、A 各占一页，3 个标题书签写入，B 的蓝图出现两次。B 第 7 行的异步失败和第 11 行的坏 SVG 共报告四处，两页均有源码。 |

同一入口还核对「仅本次」许可的预览：重挂后画布从 1 张降至 0，Blob 全部释放。批量选择「继续导出全部」后，A、B 两份结果各自保留 B 第 7、11 行的警告。持久授权撤销、跨窗口复核和异步清理期间撤权由 [宿主竞态用例](../../test/unit/pdfExportModalPreviewRace.test.ts) 驱动实际权限服务验证。

**边界**：`npx vitest run test/unit/pdfExportBatchJob.test.ts test/unit/pdfExportAssembly.test.ts test/unit/pdfExportModalPreviewRace.test.ts test/unit/pdfRemoteAdapter.test.ts` 覆盖 PNG 协商、跳过项、伪围栏、重复嵌入、长代码块、撤下转换器、换批次和远端命令载荷。远端为端口测试，SSH 实机与实际组件见[人工清单](manual-verification.md)。

## 7. 验证与范围外

以真实宿主、公开 SDK 消费样例、双模式绘制层和实际导出产物为验收入口。权限与路径判定、资源校验及迁移失败用小范围契约测试覆盖。具体任务、阻塞关系和跨仓复验见[实施拆分](batch-2026-12-block-renderers.md)。在实现切片同步现行规格、手工验收及 API 台账；本规划不改现有发布契约。

范围外：任意代码执行平台、上传笔记源码的在线渲染、把系统 TeX 打进资源包、跨机同步授权、首版自动传送远端资源、替第三方扩展建立第二个 SDK、修改所有 Markdown 链接的访问规则。

### 7.1 联合实装与旧组件兼容性（V19，[#809](https://github.com/ONEGAYI/vsidian/issues/809)）

2026-12-12，Windows 11 x64、VS Code 1.82.3。**Easy Typing 与 Block Renderers 同窗启用**：旧输入规则生效，修改可保存，波形和内置 Mermaid 在实时预览、阅读模式都可见，撤销图片读取权不影响两张图表。

| 受测 VSIX | 构建与兼容边界 |
| --- | --- |
| Vsidian 1.17.0 | `8e1dc668`，5,797,773 字节。合入 `b904b2fb` 只改了文件树说明。API 1.8.0 加未发行的稳定接口，不能用同版号的市场包替代。 |
| ONEGAYI.vsidian-easy-typing 0.2.1 | 既有包，132,056 字节，声明 API `^1.1.0` 和实验入口，未重新构建。 |
| ONEGAYI.vsidian-block-renderers 0.1.0 | [`be19ad06`](https://github.com/ONEGAYI/vsidian-block-renderers/commit/be19ad06d9b89b73c4f01f0bbcc079077923cdef)，187,976 字节，声明 API `^1.8.0`。与 [R14 实装](https://github.com/ONEGAYI/vsidian-block-renderers/blob/be19ad06/docs/research/r14.md)的 `dc382f71` 相比，28 个包内文件仅 `extension/readme.md` 不同。 |

#### 复验同一篇笔记

1. 在备好锁定依赖和子模块的本体工作树运行 `npm run release:check`，组件按[本地构建](https://github.com/ONEGAYI/vsidian-block-renderers/blob/be19ad06/README.md#本地构建)打包。用全新用户数据和扩展目录依次安装上表三包。本次安装和启动均走 [testHost](../../test/integration/testHost.mjs) 的 `desktop` 模式，确认窗口站不是 `WinSta0`。设置 `window.dialogStyle` 为 `custom`，不启用扩展测试钩子。
2. 新建 `notes/A.md`，首行写「你好」，下方依次放入 [mixed.md](https://github.com/ONEGAYI/vsidian-block-renderers/blob/be19ad06/examples/mixed.md) 的 WaveDrom、Mermaid 围栏和两行图片 `![A](../pics/a.svg)`、`![[../pics/b.svg]]`，各段空行分隔。在与 `notes` 同级的 `pics` 目录分别放入 43 × 24 px 橙色 SVG 和 59 × 24 px 蓝色 SVG。
3. 不打开文件夹，单独打开 `A.md`。用 `onegayi.vsidian.mode.toLive` 进入实时预览，首行末尾逐次键入两个「。」并保存。磁盘首行变为 `你好.`，其余字节未变。波形可辨 TRIGGER、clk、en；流程图从「时钟上升沿」经「检查使能」指向「同步采样 A 和 B」。
4. 两张图片初始均待授权。对 `a.svg` 取消仍为两处提示；选「仅本次」只有橙块解码；切阅读后恢复两处提示。对 `a.svg` 选「始终允许此文件」只恢复 43 px 橙块。从 `b.svg` 打开「管理权限」，只有一条本体图片代表 `A.md` 读取 `a.svg` 的记录。撤销并点回 `A.md` 标签，阅读和实时预览都恢复两处提示，波形、流程图和磁盘内容不变。

此前用 Ctrl+W 关闭设置时画面已返回，自动化按键调用超时；上述结果来自新配置下点击标签的完整流程。

#### 双仓证据与未验组合

- **本体回归**：`a73cc00b` 的 Linux 真宿主分片覆盖 [Jieba 装载、图片撤权和旧渲染器接管与恢复](https://github.com/ONEGAYI/vsidian/actions/runs/48953934248/job/150567467838)、[嵌入图片来源隔离和设置定位](https://github.com/ONEGAYI/vsidian/actions/runs/48953934248/job/150567467896)、[Mermaid 双模式绘制与资源损坏失效](https://github.com/ONEGAYI/vsidian/actions/runs/48953934248/job/150567467858)、[单文件图片、Mermaid 切换与故障回退](https://github.com/ONEGAYI/vsidian/actions/runs/48953934248/job/150567467911)。定向复验：设置 `VSIDIAN_TEST_GROUP=core`、`VSIDIAN_TEST_CASES=#794,#795,jieba 端到端,#797,#358,#60,#801`，运行 `npm run test:integration`。CI 分片中的 [#365](../../test/integration/suite/addonT16InstalledCases.ts) 因非安装态跳过，不作安装证据。
- **存量升级**：见 §5.1 V07。Windows 从 `fb232dfe` 升级到 V07 构建，Jieba 2.4.0 两个文件的修改时间和四项设置不变，下载请求为零，分词引擎和正文绘制正常。
- **契约门禁**：本体 [`b904b2fb` CI](https://github.com/ONEGAYI/vsidian/actions/runs/48957114227/attempts/2) 通过；仅 Linux 3/4 因 #375 双面板就绪超时复跑，[原因未定](https://github.com/ONEGAYI/vsidian/issues/684#issuecomment-7649179268)。`npm run check:addonapi:baseline`、`npm run check:addonapi`、`npm run check:addoncompat` 核对 47 条、7 组，10 项通过；`npm run check:stylecontract:baseline`、`npm run check:stylecontract` 核对 257 条，8 项通过，18 条未入基线快照的发行记录告警均经 CHANGELOG 与标签交叉验证。组件 `npm test` 通过 57/57。
- **样例和输出**：[R14 九份样例](https://github.com/ONEGAYI/vsidian-block-renderers/blob/be19ad06/docs/research/r14.md)覆盖 WaveDrom 3.11.1、便携 TikZJax Next 0.4.0 / 0.3.0 和系统 TeX Live 2025。研发包替换保留 0.3.0 和工作区宏，目录导出得到 15 张 SVG、7 处源码回退；完整文档和外部引用走系统路线。[R12 单图](https://github.com/ONEGAYI/vsidian-block-renderers/blob/be19ad06/docs/research/r12.md)实测 Mermaid 和半加器粘贴及另存的 PNG 分别为 546 × 140、322 × 194。
- **PDF**：[R13 六份成品](https://github.com/ONEGAYI/vsidian-block-renderers/blob/be19ad06/docs/research/r13.md)使用本体 `a73cc00b` 和组件测试包 `for-r13-v2`，只批准主文时嵌入笔记 B 保留源码，两篇均批准后蓝柱和草稿洋红线可见。合入包调整了转换器启停与配置更新条件；这六份不是上表组合的 PDF，须按 R13 两个入口复验成品。
- **Remote SSH**：按 [V13](../research/renderer-ssh-v13.md) 和[组件外部数据用例](https://github.com/ONEGAYI/vsidian-block-renderers/blob/be19ad06/docs/research/r08.md#复验)，本体 `b904b2fb` 和组件 `dc382f71` 在一次性 WSL 2 Ubuntu 24.04 上运行，Windows 客户端通过 Remote - SSH 0.106.1 连接。测试宿主预置远端程序路径并增删授权。未授权和撤权时无解码图，批准及恢复后宽 298 px；改表并断连，远端运行目录清零，重连后固有宽 547 px、布局宽 524 px，测试环境清场。未验证异机部署、远端真实授权框、远端 ZIP 迁移及九份样例的远端全量运行；本地脱机副本只断开浏览器上下文网络，未验证整机断网或市场升级。
