# Vsidian 附加组件平台规格

本文沉淀 Vsidian 附加组件平台的常青行为与架构契约（涵盖接入与生命周期、六组稳定 API、设置与行为管理界面、导航、声明式粘贴转换、只读引用视图与统一主题）。架构决策见 [ADR-0012](../adr/0012-vsidian-addons-distribution-api-governance.md)、[ADR-0015](../adr/0015-behavior-filter-query-blocks.md)、[ADR-0016](../adr/0016-two-layer-behavior-disable-semantics.md)、[ADR-0017](../adr/0017-unified-addon-theme-selection.md)；完整接口签名与消费指南以 [src/shared/addonApiCatalog.ts](../../src/shared/addonApiCatalog.ts)、[api-reference.md](../addons/api-reference.md) 与 [developer-guide.md](../addons/developer-guide.md) 为单一事实源；公共渲染、权限、资源与导出服务另见 [addon-rendering-services.md](addon-rendering-services.md)；热卸载与全生命周期演进见 [addon-api-lifecycle.md](addon-api-lifecycle.md)。

## 1. 发现、接入与生命周期

### 1.1 分发与发现

- 附加组件（含官方核心组件与第三方组件）均作为独立 VSCode 扩展分发，通过顶层私有清单字段声明身份与 API 兼容范围，复用公开 API 与生命周期契约；整体安装、卸载、启停仍由 VSCode 管理。
- 同扩展宿主接入：本机项目宿主代码在本机，Remote SSH 项目宿主代码在远端；页面脚本在对应编辑器或设置 Webview 中执行。
- 激活顺序：Vsidian 先完成自身激活并暴露公开 API → 扫描当前扩展宿主的附加组件声明 → 校验身份与 API 兼容范围 → 协调唤醒合格扩展 → 组件调用公开 API 注册 → 按配置与运行两层生命周期分别装配。Vsidian 不在激活期阻塞等待组件完成激活；重复注册与失效实例均须被拦截。
- 官方核心组件归属由 Vsidian 侧权威名单判定，不能仅凭组件自报。当前宿主查不到某扩展时，不猜测为「未安装」或「装错侧」。

### 1.2 两层生命周期与故障隔离

| 组件状态 | 运行功能（编辑/渲染/菜单/主题/粘贴等） | 设置与排障界面 |
| --- | --- | --- |
| 启用且正常 | 按视图、模式与逐项开关装配 | 有自绘页优先渲染自绘页，基础表单次级化 |
| 单项行为关闭 | 仅该行为停止，组件其余能力继续 | 行为配置与排序保留 |
| 手动停用 | 停止运行贡献并释放对应资源 | 自绘设置页与基础定义仍可配置（含重启后） |
| 故障暂停 | 平台暂停组件全部注册功能，回收挂载 | 宿主撤下自绘页，退回平台基础表单、原因、日志与手动重试 |

- **异常分界**：普通 API 拒绝（如只读目标、越界、失效代次、非法请求形状）返回明确结果，**不触发组件故障**；可捕获且可归因的注册、初始化或回调异常触发全组件故障暂停，保留用户的启用偏好与渲染首选，不自动重试。
- **消息与代次隔离**：组件停用、故障、面板关闭或代次释放后，旧异步结果与迟到消息不得写回文档或重新挂载 UI。

API 编号独立于 Vsidian 本体；实验能力另行声明兼容要求。稳定 API 确需移除时，先按能力发布弃用与替代方案，从该项首次正式声明起至少经过两个后续 API 次版本且满 30 天。[ADR-0028](../adr/0028-addon-api-lifecycle.md) 对新规则正式公告后首次弃用的能力将期限改为 5 天，版本跨度与旧声明不变。

## 2. 六组稳定 API 行为边界

1. **视图与编辑（`views` / `editor` / `behaviors`）**：
   - 位置沿用全文 UTF-16 code unit 偏移，页面侧全程 LF 坐标；编辑写回走宿主 `WorkspaceEdit` 管线，拒绝只读或已释放实例。
   - **修饰撤销边界**：一次公开编辑接口提交的文本修饰默认作为原子操作建立独立撤回边界；作者可显式声明非原子，使其随同一目标文档的上次原子操作撤回（连续非原子修饰均归入上次原子操作，来源仍独立跟踪）。
   - **输入行为链**：原始键入与 IME 定稿均只以原始输入驱动行为链一次（含空白表格行规范化场景）；内置符号补全/包裹作为行为链未接管时的兜底，不在 IME 定稿路径产生二次驱动（见 [ADR-0020](../adr/0020-ime-symbol-competition-arbitration.md) 与 [editing-and-input.md](editing-and-input.md)）。
2. **内容渲染（`renderers` / `reading`）**：
   - **安装自动接管**：新安装、兼容且已启用的普通渲染组件成功接入后，自动成为其支持语言的生效提供者（含替代内置），持久保存首选且重启/升级不重覆覆盖；用户可随时切换或改回内置。
   - **接管条件**：仅当用户正常停用该渲染器/组件，或整组件因故障被平台降级停用时，才交回内置显示；组件仍在运行时的局部渲染 bug 或错误输出**不自动接管**。
   - 渲染器别名与大小写匹配、围栏来源、依赖追踪与图形交互见 [addon-rendering-services.md](addon-rendering-services.md) 与 [blocks-and-media.md](blocks-and-media.md)。
3. **操作与界面（`commands` / `menus` / `ui`）**：命令、菜单项、按钮与面板按组件命名空间隔离，禁止覆写内置标识；可绑定操作纳入统一快捷键体系，写操作不接管源码模式或设置页输入。
4. **设置（`settings`）**：支持标量、数组与对象；区分出厂默认、用户默认（`globalState`）与当前工作区覆盖（`workspaceState`），存储结构 version 1 冻结；清除工作区覆盖恢复继承用户默认而非出厂默认。`get()` 同时提供合并生效值 `values`/`sources` 及按层显式值 `userValues`/`workspaceValues`（供自绘页按作用域层独立展示）。
5. **生命周期与通信（`registerAddon` / `channel`）**：可传输数据通信，请求与结果绑定组件身份、页面实例与代次。
6. **诊断与环境（`logger` / `diagnostics` / `locale` / `themeEnvironment`）**：日志携带来源组件与上下文，复用 VSCode 输出通道与 Webview DevTools，不另建控制台；编辑器页与设置页提供只读 `locale`；编辑器页提供只读 `themeEnvironment`（反映 VSCode 四态明暗，亮色高对比 `dark=false`，缓存先更新后通知、重复值去重）。

## 3. 组件管理、设置页与输入行为管理

### 3.1 侧栏导航与分页职责

设置页侧栏有三个侧栏分组：**选项**、**官方组件**、**第三方组件**（后两者内分「已启用」「已停用」）。

- 侧栏分组仅依据用户功能开关；故障暂停组件留在「已启用」并标注「故障暂停」。
- 侧栏仅展示**有设置能力**（有设置定义或自绘设置页）的组件；纯运行组件只在「附加组件」管理页呈现。故障暂停组件即便自绘页暂被撤下，仍保留在侧栏以便排障。
- **「附加组件」分页**：只承担组件级状态列表、功能总开关、排障与「设置」跳转入口，禁止在该页挂载组件设置表单或自绘设置页。
  - 官方和第三方组件均显示扩展清单 `package.json` 的 `icon`。宿主只读取安装目录内不超过 512 KiB 的本地图片，独立于启停状态异步发送，不扩大设置页资源根。未声明、不可读或解码失败时保留拼块占位。
- **组件设置详情页**：
  - 顶栏与外壳恒归平台（标题/返回、用户默认/当前工作区作用域标签、组件总开关、故障与重试块）。
  - **自绘页优先**：有自绘设置页且未故障时，首屏直接挂载自绘页，平台基础表单退居详情内次级页签（`vsidian-addons-detail-tabs`）；切换组件时先发 `addons.closeAddonPage` 撤旧再发 `addons.openAddonPage` 开新，故障重试成功后若详情仍指向该组件则自动恢复详情与自绘页。
  - **设置定义分组**：定义支持单层 `group` 引用与组声明数组 `groups`（支持 `AddonLocalizedText`）；未分组定义与恒居首行的 `__enabled__` 聚拢在首个无标题容器，分组按声明序各自成圆角卡片。全部已注册组件的定义标题/描述与组标题进入设置页全局搜索索引，命中经 `addon:<id>/def:<key>` 或 `addon:<id>/group:<key>` 定位。
  - **页面上下文与跨页定位**：设置页 SDK 提供 `settingsContext`（`scopeState` / `onScopeChange` / `locateTarget` / `onLocateTarget` / `revealTarget`），定位目标按 `addonId` 定向投递且订阅即回放、不做等值去重；编辑器页可通过 `sdk.settingsNavigation?.open(target, toast?)` 跳转至已登记分组或定义，自绘页切页签后调用 `revealTarget(target, element)` 由平台展开 `details`、滚动、1.5s 高亮并显示可选轻提示。
  - **可选公共控件**：设置页 SDK 可选提供 `settingsControls`（展开行、状态指示、运行资源、工具路径选择器、权限行），详见 [addon-rendering-services.md](addon-rendering-services.md)。

### 3.2 输入行为与禁用态可见性

「输入管理」设置分页的「输入行为」主选项卡管理跨组件行为。「输入联想」按用途选择联想来源及优先级，规则见[输入联想规格](input-suggestions.md)。

- **两层禁用语义**（[ADR-0016](../adr/0016-two-layer-behavior-disable-semantics.md)）：宿主层（组件停用或单项禁用，存于 `globalState` `vsidian.addonBehaviors.state.v1`）与组件内部规则开关各自独立存储、生效取逻辑与（AND）。
- **只读状态面**：`sdk.behaviorState` 在编辑器页与设置页均可用，提供 `enabledState()` 快照（`addonRunState: 'enabled' | 'user-disabled'` + 本组件被禁用的局部 `behaviorId` 集合）与 `onEnabledChange` 即时订阅（故障时不装载设置页，故不报 `faulted`）。
- **列表分页与积木筛选**（[ADR-0015](../adr/0015-behavior-filter-query-blocks.md)）：
  - 每页 20 行；总页数 ≤ 1 隐藏分页控件；提供首页/上一页/页码/下一页/末页。
  - 拖动行首把手可在当前页调序：上拖插入目标行之前，下拖插入目标行之后。筛选时仍在完整列表中移动源项，其他项相对顺序不变。聚焦把手后按 ↑ / ↓ 按完整顺序移动一位，跨页时视图跟随被移动行跳转。
  - 积木式查询构造器（总数上限 16，纯函数求值位于 `src/shared/`）：支持字段积木（行为显示名/组件显示名/行为 ID/组件 ID，均大小写不敏感子串，显示名跟随 `resolveAddonBehaviorName` 当前语言）、逻辑积木（AND/OR/NOT，顶层隐式 AND，空文本字段恒真）与状态积木（已启用/已关闭/组件已停用/故障暂停）。命中严格保持展示全序不重排。
  - 交互支持选中整体发光、垃圾桶清全集或删选中嵌套、拖出抢救、顶层自由落点与键盘嵌套构建（Enter 拾取 → 方向键选缺口 → Enter 放下 / Esc 取消）。
  - 当前页码与积木查询树跨重启持久化于用户级 `globalState`；`focusEntry` 支持 `page:<n>` 与 `row:<fullKey>`，当目标行被持久筛选隐藏时自动清空筛选并弹带**撤销按钮与左锚右缩倒计时条**的设置页 toast，非法目标回落默认渲染并轻提示。行为管理具体行不进入设置页全局搜索。

## 4. 组件文档导航与普通链接尾部行号

- **结构化导航（`AddonViewsFacet.openDocument`）**：仅编辑器页（含阅读态）可用，载荷为有效来源视图实例、目标路径与互斥定位（无 / 1-based 行号 / 标题 / 块 ID）。
  - 路径以来源视图对应的直接文档为基准（引用 B 内部以 B 计算，不猜活动标签），沿用 `linkTarget` / `vaultLink` 的根内边界与扩展名候选，无工作区跨文档请求明确拒绝。
  - Markdown 经 `vscode.openWith` 打开或重显并经 `view.locate` + `locateId` 确认送达（支持 CRLF、阅读块与展开折叠区）；普通可读文本经 `showTextDocument` + `revealRange` 定位。首次越界严格失败不钳位；返回区分「是否打开」与「是否定位」。
  - 请求具备有界终态，来源关闭、面板关闭、同来源新请求或代次释放时取消旧请求并拒收迟到回包。
- **普通链接尾部行号（`note.md:103` / `file.ts:103`）**：
  - 形态学单一事实源在 `src/host/linkTarget.ts` 的 `splitLineSuffix` 与 `linkPathTextOf`：仅对本地路径的明文 `:十进制正整数` 剥离（早于 Windows ADS 拦截），`:0`/负数/非数字不合法，真协议端口（如 `https://...:443`）与图片通道不剥离；双链不引入冒号行号。
  - 行号与非空 `#fragment` 混用（如 `note.md:20#标题`）整次判非法（`line-anchor-conflict` / 浮窗 `anchor-conflict`），不执行打开、点击弹 i18n toast。
  - Markdown 行号复用宿主 `hostLineStart` 定位管线，文本行号转为 `TextAnchorSpec` 走 `resolveTextNav`；首次越界仍打开目标并弹 toast（浮窗显越界分态），已开引用刷新越界沿既有 clamp 规则。

## 5. 声明式粘贴转换

- 组件在宿主运行生命周期登记可序列化转换规则（稳定规则 ID、可选整数优先级、匹配条件与产出模板），不开放命令式 DOM 回调或动态脚本；规则快照广播至编辑器页并在 `htmlToMarkdown` 遍历中消费。
- **匹配与产出**：支持标签/属性匹配、数据声明式正则（注册时编译校验）及捕获组、`all`/`any`/`not` 条件组合、向下子节点递归转换（禁回跳父节点或按 ID 递归）；产出插槽区分字面正文转义、URL 槽（过 `safeUrl`）、已转换子片段，以及独占模板的行内公式槽（`inlineMath: true`，读非块级 MathML 的 `application/x-tex` 注解并以 `$...$` 包裹）与块公式槽（`blockMath: true`，读 `math[display="block"]` 并以独立 `$$` 行包裹）。公式在贴近周边文本时按需补空格，若破坏既有公式边界、落入禁用块或 TeX 含非法分隔则回退原始纯文本或让位。
- **排序与回退**：按优先级降序 → 组件稳定 ID 升序 → 规则稳定 ID 升序尝试，首条成功产出即止；单条不匹配、缺值、非法 URL 或异常让位给下一条，全部未中回内置转换，不触发组件故障；内置忽略节点（`SCRIPT`/`STYLE`）与纯文本粘贴旁路、分步撤销保持不变。
- **集中预算**：沿用 `htmlToMarkdown` 2,000,000 字符 / 100,000 节点预算；每组件最多 256 条规则，表达式嵌套深度 ≤ 16，单次粘贴求值步数 ≤ 100,000。停用或代次结束立即撤回快照。

## 6. 只读引用视图请求

- 编辑器页 SDK 提供 `sdk.refViews.requestPopup`（浮窗）、`sdk.refViews.mountEmbed`（组件容器内嵌入）及 `registerMarkdownPreview`（全文嵌入预览），复用 `hoverDocAccess` / `refContent` 宿主读取、租约、预算与刷新管线。
- **强制只读传递**：经本面打开的浮窗、嵌入及其递归子引用（`RefSourceContext.readOnly`）恒为只读，不得因父视图为 Live 或历史模式记忆变为可写，不改变正文源码或撤销历史。
- **浮窗契约**：须提供本页有效触发元素，走现有 `hoverPopupGeometry` 四边翻转与全页单浮窗互斥（`popupMutex`）；默认鼠标路径不抢焦点，显式键盘路径入焦点域且 Esc 归还原焦点；旧句柄释放不误关后续他组件浮窗；目标或锚点失败以既有错误视图就地呈现。
- **嵌入契约**：挂载容器必须属于本组件已取得的面板内容根或渲染内容根（含后代），同容器重复挂载拒报 `duplicate-mount`；每处挂载拥有独立滚动与实例状态；句柄释放、容器脱树（`MutationObserver`）、外层根卸载、组件停用/故障或页面结束时整组释放租约与子根（来源视图销毁本身不销毁按 `fsPath` 订阅的嵌入）；PDF 等异步装载以当前有效绘制落定结算首结局，迟到旧协程不覆盖重试。

## 7. 统一组件主题

- 架构事实源见 [ADR-0017](../adr/0017-unified-addon-theme-selection.md)。组件在宿主运行阶段通过 `AddonEnableContext.themes` 登记主题元数据（稳定 ID、多语言名称、关联的本组件渲染提供者与支持语言），整组替换并在停用/故障/代次结束时回收。
- **全局唯一首选**：持久化于 `appearance.theme`（默认内置 `default`），在「外观 → 主题 → 图表」中统一单选；不新增第二个主题下拉框，不设工作区级主题覆盖。
- **不自动抢占与回落**：安装主题组件只增加候选，**不自动覆盖**用户当前主题；主题关联提供者仅在对应主题被选中时生效。选中组件主题不可用时，保留首选并回回显不可用状态，其声明语言（含冷启动派生快照）回落内置显示而非交给同语言普通提供者，恢复或重试成功后自动回到原首选；主题未声明的语言仍走一般渲染选择。
- **明暗联动与快照语义**：组件通过 `sdk.themeEnvironment` 订阅 VSCode 实际明暗变化重绘文档内图形；已打开的独立图表弹窗保持快照语义不自动改写，刷新/重开与新导出读取当前主题。
- **历史内核 Codex 已退役**：旧内置 Codex 主题、ELK 依赖与 `appearance.mermaidTheme` 键已移除（旧键写入按未知键拒绝，存量未知主题 ID 自然回落 `default` 显示）；Codex 主题改由独立附加组件提供。
