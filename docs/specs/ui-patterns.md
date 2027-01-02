# UI 元素形态契约（ui-patterns）

> 状态：2026-10-12 建立（行为冲突管理组头验收缺陷修复的另一半任务）。本文档是**扩展自绘 UI 元素形态的单一事实源**：汇总各元素的统一形态（组标题、卡片圆角、浮层、按钮、徽章等）、给出新增 UI 的取值指引与接入清单。项目技能 [ui-patterns](../../.agents/skills/ui-patterns/SKILL.md) 是它的流程入口——新增或修改 UI 元素前必读并按其执行。
>
> **分工边界**：本文档管「元素长什么样、新 UI 怎么写才一致」；[styleContract.ts](../../src/shared/styleContract.ts)（公开样式契约清单）管「对外承诺的选择器/变量兼容」。浮层族多数类名与变量已入公开契约——本文档对其只做形态汇总并指针，不复制条目语义；两处冲突时公开契约优先。设置页类名为内部样式（不入公开契约），本文档是其唯一形态基准。

## 1. 设计基元（取值档位）

新增 UI 一律从本节档位取值；**不发明新档位**。确需新档位时先更新本表并在变更说明中给出理由。

### 1.1 色彩：主题变量优先，禁止硬编码

| 用途 | 变量族 |
| --- | --- |
| 正文/页面底 | `--vscode-editor-foreground` / `--vscode-editor-background` |
| 说明性文字 | `--vscode-descriptionForeground` |
| 分隔线、卡片描边 | `--vscode-panel-border` |
| 焦点与选中强调 | `--vscode-focusBorder` |
| 导航/列表 hover 与选中 | `--vscode-list-hoverBackground` / `list-activeSelection*` |
| 菜单浮层 | `--vscode-menu-*`（回落 `--vscode-editorWidget-*`） |
| 悬停提示 | `--vscode-editorHoverWidget-*` |
| 控件 | `--vscode-button-*` / `--vscode-dropdown-*` / `--vscode-input-*` |

- 设置页容器色差用内部基调变量：`--vsidian-settings-tint`（前景色）派生 `--vsidian-settings-container-bg`（前景 4% 叠加正文背景）与 `--vsidian-settings-container-border`（前景 10% 透明）——任意主题自适应，**整族切换只改这两条派生**。
- 明暗主题：默认值经变量或 `color-mix` 自适应，不写主题分支；生图图标资产按 `body.vscode-dark` / `vscode-high-contrast` 切换（§2.2）。

### 1.2 圆角谱系

| 档位 | 用途（现状即规范） |
| --- | --- |
| `999px` | pill：拨动开关、筛选签、键位捕获框、各类徽章 |
| `10px` | 设置页二级组卡片（`vsidian-settings-group`）、frontmatter Popover |
| `9px` | 侧栏导航条目 |
| `8px` | 搜索框（设置页/快捷键页）、callout、悬停弹窗、toast（变量化）、富文本粘贴对话框、设置页页内菜单、图片相框与图上按钮组底座 |
| `6px` | 按钮、键位牌、图标钮、代码卡片、悬停提示卡、双链联想浮层、附加组件面板 |
| `5px` | 右键菜单族（正文右键/大纲菜单/子菜单/快速操作标题菜单） |
| `4px` | 反链排序菜单、查找面板、tooltip 键位徽章 |
| `3px` | 定位高亮外框 |
| `2px` | select / text 输入控件（对齐 VSCode 原生控件观感） |

随形半径不属于档位：圆形与半高条（开关圆点 `50%`、大纲能量条 `1.5px` = 高/2 等按几何随形的半径）不视为新档位，无需登记。

### 1.3 浮层阴影谱系

| 层级 | 取值 |
| --- | --- |
| 图片相框／图上按钮组 | `0 2px 4px`，阴影色取主题 widget shadow；相框加一圈低对比边线，按钮组阴影更淡 |
| 菜单 / 联想 / tooltip | `0 2px 8px rgba(0,0,0,.25–.28)` 或 `var(--vscode-widget-shadow)` |
| 快速操作标题菜单 | `0 3px 10px var(--vscode-widget-shadow)` |
| 设置页页内菜单（快捷键「更多操作」） | `0 4px 14px rgba(0,0,0,.22)` |
| 悬停弹窗（hover-popup） | `0 6px 24px rgba(0,0,0,.22)` |
| frontmatter Popover | `0 6px 24px rgba(0,0,0,.18)`（同形异透明度，勿与上一行混用） |
| 富文本粘贴对话框 | `0 8px 32px rgba(0,0,0,.25)` |
| toast | 变量化：明 `0 4px 16px .12` / 暗 `.28`（`--vsidian-toast-shadow`，公开契约） |

### 1.4 z-index 谱系（浮层分层）

编辑器 webview 全局浮层自下而上：

`40` 查找面板 → `60` 引用编辑关闭确认遮罩（局部模态阻断）→ `8500` 阅读查找源反馈 → `9000` 轻提示（toast）与悬停弹窗（同层）→ `9500` 双链联想（编辑中瞬态，高于轻提示）→ `10000–10002` 模态（图片/图表弹窗、富文本粘贴对话框）→ `10500` 悬停提示（高于模态：模态内按钮的提示可呈现）。

挂局部容器的页内菜单不入全局谱（页内无跨层竞争，用局部小值）：设置页快捷键「更多操作」菜单 `6`，编辑器侧大纲菜单 `30`、反链排序菜单 `10`、快速操作标题菜单 `5`。新全局浮层按类型入层，不插新值。

### 1.5 间距与字号节奏

- 组卡片间 `20px`；卡片内边距 `2px 20px 8px`（组头自带 `12px 20px`）；设置行 `18px 0`、行间分隔线（tint 8%）。
- 页标题 24px/600；页副题 13px 说明色；组标题 13px/600；条目标题 14px/500；描述 13px 说明色、行高 1.65；小标签 12px（子组 11px）；徽章 11px。

### 1.6 焦点环

全局 `:focus-visible`：`outline: 2px solid var(--vscode-focusBorder)`、`offset 3px`。特例：悬停提示小卡片用 `1px`（可选中文字的紧凑卡，不抢内容）；设置页的选中态页签（作用域标签 `.vsidian-addons-scope-tab[aria-selected='true']` 与详情双视图页签 `.vsidian-addons-detail-tab[aria-selected='true']`）用 `1px + offset 1px` 且仅选中态呈现焦点环（#353 引入、#553 沿用——pill 页签自带 activeSelection 底色与外壳描边，2px 环叠底色过重；契约由 `addonSettingsArea.test.ts` 样式契约用例钉住）。新元素默认走全局规则，不自带焦点样式。

### 1.7 区域内隐显：滚条与栏目操作

- **由所属区域触发**。进入一个栏目时，该栏目的滚条和右上角操作一起出现；移到同栏标题、行或控件上不重播。相邻栏目各自判断，不因鼠标进入整个窗口、正文获得焦点或发生程序滚动而一起出现。没有溢出不画侧栏滚条。
- **双向连续过渡**。常态透明，移入和移出均用 150ms ease-out，不延时。中途折返从当前透明度继续，不能用卸载重建、定时器或瞬间切换可见性模拟。只变透明度，不改变内容宽度。减弱动态效果时直接切换。
- **交互优先**。隐藏的自绘控件不截获点击；控件本身有键盘焦点或正被拖动时保留，释放后按当前所在区域决定。键盘可以直接进入控件并看见焦点，强制颜色使用系统色。
- **滚条嵌入边距**。左右栏保留原生滚动口及滚动定位，去掉原生竖槽，9px 热区内绘制细圆角半透明滑块，避开缩放边、文字、状态与行内按钮。悬停滑块和拖动时提高对比。复用 `overlayScrollbar.ts`、`regionChrome.css`，正文保留已有滚动条和箭头的操作语义。

## 2. 设置页元素模式

设置页全部为内部类名（不入公开契约），CSS 单文件 `src/webview/settingsPage.css`，视觉刷新基线见 [settings-page-visual-refresh.md](settings-and-i18n.md)。

### 2.1 页面骨架与侧栏

- 两列 grid：侧栏 `236px` + 主区 `minmax(0,1fr)`，**各自独立滚动**（视口锁高）；窄屏（≤约 700px）退化整页滚动（契约由 settingsPage 浏览器用例钉住）。
- 侧栏导航项：`图标(20px) + 文字`，padding `11px 12px`、圆角 `9px`、透明边框；hover = list-hover；选中（`aria-current="page"`）= activeSelection 前景/背景 + `contrastActiveBorder`。
- 组件设置从「官方组件／第三方组件」中各自的条目进入；共用承载页声明 `hideFromNavigation`，只保留内部路由与搜索，不在「选项」中重复提供「组件设置」总入口（2026-10-14 用户验收修订）。导航条目的圆角、颜色与间距沿用既有档位。
- 大组标签 12px/600、子组标签 11px 说明色、大组间分隔线（`hr` + panel-border）。
- **分页容器语言两型**：表单型分页（快捷键/索引维护）内容整体住进一张 `vsidian-settings-section-content` 大卡片（圆角 10px、padding 16px 20px，组头可直接作卡片全幅头部——索引维护先例）；多组管理型分页声明 `SettingsPageSection.bare`（附加组件页先例，2026-10-12 验收反馈；输入管理与组件设置页沿用，#465）——内容不套大卡片，组卡片直挂页面列表，**不允许组卡片嵌套进大卡片（卡中卡）**。新分页按内容形态选型并在此登记。
- 「输入管理」在「附加组件」之后，仅设一个 `inputCursor` 侧栏导航项。采用 `bare`，在设置分组上方沿用「外观」的主选项卡样式（§2.4），依次为「输入行为」「输入联想」。下方仅装载选中视图的设置分组，不加次级选项卡。分别用 `inputCursor`、`suggestions` 作为 16px 组头图标。
- 「外观」采用 `bare`：页副题下直挂主选项卡，其下只显示当前分类的一个 `vsidian-settings-section-content` 容器，「主题」与「CSS 片段」容器内先放次级选项卡，再放选中视图（§2.4）；两者之间的「字体与排版」直接展示样张和表单（§2.3）。
- **设置详情页**：普通行显示名称、右对齐状态摘要与右箭头；点击后保留侧栏当前分页，主区标题换成可折行的面包屑。父级是按钮，当前页为带 `aria-current="page"` 的标题。详情内容直挂标准分组卡；通过 `SettingsPageSection.details` 登记，见[设置页导航](settings-and-i18n.md)。先例：「字体与排版 → 字号倍率」。
- 「显示」（#780）是「选项」内的独立分页，位于「编辑器」与「文件与链接」之间。侧栏复用 20px 显示器字形 `display`；页内三张组卡直挂页面列表，不套外层大卡，空组不占位。
- 「导出」紧跟「文件与链接」，采用 `bare`：通用 Markdown、PDF 两组标准卡片按序直挂页面列表，无自绘内容或空占位容器。
- 「PDF 版式与输出」「外链预览与嵌入限制」使用标准表单详情页。入口在各自分组末尾，窄窗时摘要换至名称下方。详情按 `groupedDetail` 声明的键分组，使用既有组头和设置控件，宽窗中长说明换行而控件靠右，窄窗允许控件另起一行。浏览器 `settingsPage` 检查长说明旁的控件对齐、窄窗、保存回显与搜索定位。
- 「权限管理」（#795）在「外观」与「附加组件」之间，侧栏复用 `shield`。采用 `bare`，执行宿主标在两组上方；文件与资源访问、外部程序执行分别用 `openBook`、`codeblock` 组头。非空组头右侧放「全部使用方」原生下拉（§2.3 的 2px 圆角、26px 档，窄窗可折行）。每条记录沿用标准设置行，来源与目标成列，窄窗纵排。相同使用方、首次授权笔记与范围的程序逐行列在同一条记录中，每行右侧可撤销单项；底部范围选择与整组撤销共用 26px 档。按使用方直达时首条命中记录沿用 1.5 秒定位描边。
- 「关于」位于「选项」末尾，侧栏用 20px `info` 圆形线形字形，采用 `bare` 双组卡片：「Agent Skill」（`sparkles` 16px 组头，承载「获取 Agent Skill」标准设置行 + 右侧 26px / 6px 圆角主按钮，点击经宿主写入剪贴板并复用设置页 `ToastChannel` 弹出轻提示气泡）与「版本信息」（`info` 16px 组头，右对齐 `tabular-nums` 说明色展示扩展版本与附加组件 API 版本）。窄窗（≤700px）行内折行不溢出，全局搜索定位沿用 1.5 秒定位描边。
- **同页双态与跨分页导航**（#465 先例：组件设置分页）：一个分页内按宿主权威态整页切换两种视图（组件清单 hub ↔ 打开的组件详情），切换点是消息推送而非侧栏路由——侧栏导航项与 `h2` 页标题保持稳定，详情自带标题与「返回」类按钮回清单态；由分页自身 render 分流（不新增视图层机制）。跨分页导航经分页构造注入的回调（settingsMain 接 `view.selectSection`，微任务延迟——mount 内触发不嵌套重渲染）：源分页只发出「打开」类消息并导航，不在本页渲染目标内容（「附加组件」页对组件设置的渲染通道堵死，守护契约钉住——任何组件设置项不得在该页出现）。

### 2.2 二级组卡片与组标题（本轮契约核心）

标准结构（编辑器、显示及输入管理页的组卡片均用此形态）：

```text
div.vsidian-settings-group            ← 卡片：10px 圆角、1px 描边、色差底、padding 2px 20px 8px
├─ h3.vsidian-settings-group-title    ← 组头：负边距全幅（margin 0 -20px；padding 12px 20px）
│    ├─ 图标（16px：内联 svg 或生图 span）      + border-bottom 1px panel-border 通栏
│    └─ 标题文字（起点 44px = 20 padding + 16 图标 + 8 gap）
└─ 内容行（设置行 / 委托组内容 / 空态）
```

- **组头必须挂在卡片内**（负边距 + 通栏下边线由卡片承载）；标题游离卡片外即形态缺陷（#357 验收缺陷先例：行为管理组头 2026-10-12 修复）。
- 图标两形态同一 16px 槽：内联 svg（24 viewBox 单 path、`stroke: currentColor`、1.7 圆角线帽，注册表 `ICON_PATHS` + `SettingsGroupIcon` 类型，`settingsPageView.ts` 单表装配）；生图资产（`span.vsidian-settings-generated-icon[data-icon]` + CSS 背景明暗两套，走 [ai-icon-sheet-to-svg](../../.agents/skills/ai-icon-sheet-to-svg/SKILL.md) 生图管线）。新字形先登记注册表再使用，`aria-hidden` 纯装饰。现役内联字形表见 `settingsPageView.ts` 的 `ICON_PATHS` 注释（#466 起 `inputCursor`＝输入框 + I 型光标，输入行为管理页组头与侧栏导航共用；`sliders`＝三档滑杆组，组件设置页同槽；原 `merge` 分流合流字形随更名退役；#556 起 `link`＝断链环两节，「文件与链接」分页首组「内部链接」组头——旧 links 字形原样再登记）。
- `settingsPage` 与输入行为管理 T08 浏览器用例钉住图标 16px、左缘 20px、文字起点 44px、负边距与通栏下边线，新组头使用同一形态。
- 「显示」页按「版面与预览地图」「实时预览」「阅读模式」排列。三组分别用 `layoutMinimap`（主区与右侧窄预览条的双栏框）、`livePreview`（眼睛）、`openBook`（摊开的书本）三个 24×24 单路径线性字形。组头沿用 16px 槽与 `currentColor`，不加主题分支。浏览器用例检查明暗主题下侧栏显示器及组头可见墨迹、路径互异和组头对齐。
- 「导出」侧栏分页保留纸张和向下箭头；「通用 Markdown 导出」「PDF 导出」组头分别用折角文件加 `MD`、`PDF` 字母徽标。组头沿用 16px 内联字形槽；`settingsPage` 浏览器用例核对三枚路径互异、明暗主题下的像素，以及组头对齐和描边颜色。
- 「常规」页的「后台标签页保活」组排在「默认编辑器」之后，组头在同一 16px 内联槽使用 `layers` 叠层线框字形。组内复用 §2.3 的拨动开关、三个滑块及 `dependsOn` 禁用灰化，不新增档位。`settingsPage` 浏览器用例覆盖明暗主题下组头的对齐、通栏下边线、图标墨迹与禁用/解灰。
- 组内提示文案（组说明句）作卡片内首行（`margin-top 10px`、说明色），不悬在卡片外。适用于整页的说明（如输入管理中的行为执行顺序与联想优先级）可作为分页副题（`vsidian-settings-subtitle`）而不在卡内重复——副题即页级说明位，不算悬空。
- #472 附加组件设置区分组沿用本节结构：组卡片直挂设置区（bare 分页同口径，组间 `20px` 档位——设置区容器为 flex column，实际间距 = flex gap 10px + 组卡 margin 10px 合成，#477 归位；此前 margin 20px 与 gap 叠加为 30px 偏离档位），组标题不配图标（组件声明的组无语义字形——不发明）；组描述即上一条「组说明句」模式（`.vsidian-addons-group-description`，卡片内首行说明色）。首容器（功能开关行 + 未分组定义）无组标题恒置顶，组容器按声明序随后。
- #553 组件设置详情双视图页签（`vsidian-addons-detail-tabs` 容器 + `vsidian-addons-detail-tab` 页签，`role=tablist/tab` + `aria-selected`）：有自绘设置页的组件详情以自绘内容为主视图，基础设置表单转次级视图——两视图经页内页签切换，形态复用作用域标签（`.vsidian-addons-scope-*`）同款档位（容器 inline-flex + 8px 外壳描边，页签 6px 圆角 pill、选中态 activeSelection 前景/背景）。平台外壳（标题/返回、作用域标签、总开关组卡）恒在场不随页签切换隐藏；故障暂停与无自绘页组件退回整页基础表单（页签不渲染）。

### 2.3 设置行与控件

**列表调序**（输入管理 → 输入行为、输入联想）

- **入口**：手动调序默认只用行首六点把手，不并列「上移 / 下移」按钮。把手使用 24×24px 热区、20px 字形、6px 圆角，距正文 12px（≤ 720px 时 8px）。把手放在开关的 `label` 外，单击不调序、不切换开关；说明与示例和标题左对齐，独立展开。
- **拖放**：只从把手起拖，整行接收落点。悬停用 `grab`，按下用 `grabbing`。起拖立即收起悬停提示并取消待显示的提示，拖动时不遮挡标题与落位线。上拖在目标行上沿、下拖在下沿显示 2px 焦点色落位线。松手按线插入，不对调两行；取消或原位放下不提交，离开目标或结束拖动时清线。
- **键盘与回显**：Tab 可聚焦把手，↑ / ↓ 每次移动一位，首尾不越界。回显前连按也要累积步数；保存失败后以宿主顺序为准。提示与无障碍名称使用 `settings.reorder` 并带上项目名。每张可排序列表各自保留一个 `SettingsReorder`，每次渲染用完整有序键列表创建一次 `createReorderHandle`，各行以稳定键绑定，按宿主回显恢复焦点。筛选与跨页规则见 [输入行为管理 §3.2](vsidian-addons.md)。
- **验收**：用真实拖放验证跨行插入、落位线绘制和回显顺序；用键盘验证焦点跟随，检查开关和详情仍可独立操作。参考 `test/browser/addonT08BehaviorsManage.mjs` 与 `test/browser/settingsPage.mjs`。

**可搜索、可手输的下拉框**

- **选型**：短枚举沿用原生 `select`。需要保留手输，又要从较多候选中搜索、试用时，用 [createSearchableInput](../../src/webview/searchableInput.ts) 包装既有文本框，不重写菜单。仅能从固定来源单选的控件不套用此模式。
- **接入**：传入有名称的文本框、`triggerLabel`、`searchLabel`、异步 `load`、显示与搜索用的 `label`、写回用的 `value`。可选 `isCurrent` 判定当前项、`renderPreview` 绘制候选样例、`onPreview` 临时更新样张（收到 `undefined` 时恢复）。数据获取、缓存、别名、值拼接与持久化归调用方；参考 [字体适配器](../../src/webview/fontFamilyPicker.ts)。
- **形态**：文本框保留 2px 圆角和右端 26px 下拉按钮，复用页内菜单 8px 圆角、阴影与层级 6，按主区余量向上或向下展开，搜索框固定、候选内滚，窄屏铺满。按钮和文本框各自命名，不塞进同一个 `label`。
- **交互**：点箭头或在原输入框按 ↓ 展开，焦点进入独立搜索框。悬停和 ↑ / ↓ 只预览，单击或 Enter 确认一次，沿用原文本框 `input` → `change` 保存链路；输入法组字期间不截键。Esc 取消并将焦点还给本次展开的入口（原输入框或箭头按钮）。Shift+Tab 回到箭头按钮，Tab 或外点关闭。搜索词不写入原值，失败保留手输，旧请求不回填新菜单。
- **验收**：[共享控件单测](../../test/unit/searchableInput.test.ts) 检查异步、取消、组合输入与单次提交；[设置页浏览器测试](../../test/browser/settingsPage.mjs) 检查多实例的焦点、候选绘制、预览隔离、保存回显和明暗窄屏。

**其他设置行与控件**

- 「附加组件」管理列表在名称左侧预留 40×40px 图标位，距正文 12px；组件图标按比例完整显示，不拉伸。未声明、读取中或解码失败时，用同尺寸、8px 圆角的主题底色承载 20px `blocks` 拼块字形。图标为装饰，不抢焦点；窄窗下操作组换至正文下方。绘制断言见 `test/browser/addonSidebar.mjs`。

- 「显示」末尾的「Callout 类型来源」（#871）只在有重名来源时出现，组头用 `callout` 16px 线形提示框。每种类型一行，左侧是实际来源图标、标识和可选中文名，右侧为 26px 高、2px 圆角的单一下拉按钮。窄屏按钮换行铺满。展开面复用页内菜单的 8px 圆角、阴影与层级，按设置主区剩余空间向上或向下展开，长列表内滚，不撑高设置行。每项显示组件名、中文名和 16px 图标，勾选当前值；方向键与 Home/End 只浏览，Enter/空格确认，Esc 还焦，Tab 或外点关闭。

- 「输入管理 → 输入联想」（#872）使用「联想优先级」设置分组。每个用途一行，使用上述排序把手。右侧来源仅在有替代实现时显示原生下拉，窄屏移到名称下方；36×20 开关独立控制整个用途。仅设置页内部排版，沿用现有控件与主题变量。明暗绘制与交互断言见 `test/browser/settingsPage.mjs`。

- 设置行 `vsidian-settings-item`：`padding 18px 0`、行间分隔线、末行无线；label 两侧布局（文字 copy 左、控件右，gap 28px）；依赖条件不满足时统一灰化（opacity 0.55 + 控件禁用）。图形格式、图形主题和预览地图宽度使用 `dependsOnAny`：对应的两个开关都关闭时灰化，有任一开关可用并开启时恢复，保留已选值。
- 控件：拨动开关 36×20 pill（`appearance:none` 纯 CSS，选中 focusBorder，120ms 过渡，保留 checkbox 语义）；select/text 圆角 2px（dropdown/input 变量族）；range 用 `accent-color` + 值文本 `tabular-nums`。**新控件类型先在本节登记形态再实现。**
- 「字体与排版」在外观大卡片内分三组，组头沿用 16px 字形（`editing`、`sliders`、`palette`），右侧用 26px 下拉选择优先级。滑条最左为「自动」。配色行并排放置 26px 高的原生取色器与十六进制文本框，2px 圆角，未指定时文本框提示「自动」。顶部用正文样张预览输入值，窄屏允许页签和控件换行。
- 基础字号与倍率使用标准滑条、26px 高数值框（2px 圆角）、单位与单项重置按钮。详情页样张可折叠，吸顶时只在样张内滚动，矮窗取消吸顶。组头用 `editing`、`codeblock`、`layers` 与右侧「重置本组」；搜索定位避开样张。浏览器 `settingsPage` 验证样张实绘、控件位置、窄窗与回退；`editorThemes` 验证两态字号和优先级；宿主 `view.state.paint.editorTheme` 读取标题和行内代码实际字号。
- 正文、标题、代码字体分别复用本节可搜索下拉框，共享系统字体目录。候选左侧显示可读名称与别名，右侧用该字体绘制样字。每行只预览和替换自己的首选字体，保留该行的备用字体。
- 组件自绘页可选控件（#799）：原生 `details/summary` 行左侧箭头与 14px 名称负责展开，中间用 16px 线形图标配 12px 状态文字，右侧独立 36×20 开关。展开区缩进 20px，资源、权限行标题与状态并列，26px 操作按钮与版本选择器可折行；窄窗缩进减至 8px。状态图标用主题前景、提示和错误色，文字保留正文色，进度条使用焦点色。沿用 2px 焦点环，不增加嵌套卡片或公开 CSS 入口。
- 系统工具行（#801）：每行显示执行宿主、已保存路径、状态和独立的「配置」「重新检测」，路径可用时提供「打开目录」。配置使用原生 `dialog` 顶层模态（8px 圆角、主题 widget 阴影、视口封顶）。2px 路径框旁放 26px「自动识别」，多候选用单选，安装目录版本线索和完整路径分行显示；窄窗长路径折行。保存为主按钮，Esc 取消后焦点回到原工具。见 `addonSettingsContext.mjs`。
- 编辑器主题与图表主题共用矩形灯牌网格（#546）。灯牌高 76px、圆角 8px、列间距 16px；名称居中放在牌下，组件主题另标来源。原生 16×16px radio 保留方向键与禁用语义，选中用 2px 焦点色外框和勾号，键盘焦点用名称下划线。不可用项灰显，图表主题另标 11px 状态徽章。组头由外观大卡片承载，不嵌套新卡片。
- 悬停或键盘聚焦灯牌后按需展示预览（8px 圆角、9000 层、0 6px 24px 阴影）。编辑器灯牌展示主题字样或矢量图，浮窗用阅读视图排版示例笔记。图表灯牌展示简图或组件图案，浮窗按当前明暗展示样图，右侧有空位时避开同排灯牌。预览本身不改选，Esc、切页或失焦关闭。见浏览器用例 `settingsPage` 和 `addonThemes`。
- 多行文本（#475 附加组件设置区，内部类 `vsidian-addons-setting-item > textarea`）：圆角 2px + `--vscode-input-*` 变量族对齐 select/text 档位；`width 100%` / `min-height 72px`（rows=4 语义兜底）/ `resize: vertical` 可拖高；占定义行整行（label 行下方），不进右槽。
- 附加组件设置区定义行（#477 归型）：内部类 `vsidian-addons-setting-item` 复用本节标准设置行形态——`padding 18px 0`、行间分隔线（tint 8%）、末行无线，label 两侧布局沿用 `vsidian-settings-item-label`（copy 左、控件右）；标题行容器 `vsidian-addons-setting-title-row`（flex、gap 8px）承载标题 + 来源徽章同左列同行，描述独占行（三行挤压修复——徽章不挤占描述行）；布尔控件复用拨动开关档位类 `vsidian-settings-checkbox`（定义行、数组项、对象字段三路统一，语义仍 checkbox）；行内多段（label 行与整行控件、清除覆盖钮）纵排 gap 8px。

### 2.4 按钮、徽章与状态

- 次级按钮（`button-border` + `button-secondary*` 变量族、圆角 6px）：高度三档——工具栏 32px / 操作行 26px（附加组件页）/ 行内微钮 22px（翻页按钮）；主按钮用 `--vscode-button-background/foreground`、透明边框（附加组件页市场入口先例）。
- 筛选签：pill 999px、`aria-pressed` 单选，选中态 activeSelection 同导航条目。
- 徽章：pill、11px；警示徽章用 `statusBarItem-error*`（侧栏故障）；行内状态徽章 panel-border 描边 + 说明色。
- 空态：说明色、`padding 24px 0`；状态行（保存反馈）12px 说明色、`role=status`。
- callout：圆角 8px + 左强调条 3px（focusBorder）+ `inputValidation-infoBackground`，承载说明性长文案。
- **主选项卡**（Primary Tabs）：切换分类。容器外左对齐，文字 14px/500，间距 20px，透明底。未选用说明色，悬停或选中用正文色；选中时底部 2px `--vscode-focusBorder` 指示线，未选时预留等宽透明边线，避免切换时跳动。
- **次级选项卡**（Secondary Tabs）：切换当前分类内的视图。沿用容器内的胶囊样式（最小高度 28px、圆角 999px、间距 6px、选中态 activeSelection 前景/背景），窄窗整枚换行。两层共用 `settingsTabs.ts` 的 `mountSettingsTabs`，各用独立的 `tablist` 和 `aria-selected`，焦点环沿用 §1.6 全局规则。[术语与示例](../domain/ui-and-export.md)
- 外观页「主题 → 编辑器」（`editorTheme`，默认视图）和「主题 → 图表」（`presets`）保留完整组头「编辑器主题」「图表主题」，分别用 `palette`、`codeblock` 16px 字形。组头沿用负边距，下方用灯牌网格展示内置和组件主题。图表主题的图内容配色（含组件版 Codex 的节点圆角等，#535 起内核版退役）属于用户选择的主题呈现，不用于设置控件或其他界面元素。
- 定位高亮（搜索/路由跳转落点）：`outline 1px focusBorder + offset 8px`、圆角 3px，类名 `vsidian-settings-item-located`。档位语义是**一次性导航反馈**：显式定位时呈现，约 1.5s 后退场，退场后不重现；定位落点唯一——容器级与条目级描边互斥，定位到具体条目只标条目行，列表级定位才描容器本身。**附加组件页的列表与条目定位**（#462 先例）：条目级高亮经定位态跨推送重渲染保持（时限内不延长寿命）；列表级容器描边仅在定位渲染当次呈现（推送重建即消）；同分页 manage 入口、「输入管理」的 behaviors 入口与其他分页的定位高亮维持既有语义（常驻至下次重渲染），迁移到本档位语义另行落档。
- **组件设置定位**（#472、#792）：定义行和分组容器互斥使用上述 1.5 秒描边，自绘控件通过 `revealTarget` 使用同一档位。目标页反馈复用 §3 轻提示；定位及气泡在场时，组件详情底部为两行提示保留滚动余量，短窗口末行不被遮住。见 `addonSettingsContext.mjs` 绘制断言。

### 2.5 积木式查询构造器（「输入行为」搜索区，#474）

搜索区不直接输文本，以三类积木可视化组合表达查询（ADR-0015）。结构：

```text
div.vsidian-behavior-query                        ← 查询区（组卡片内，列表上方）
├─ 顶层积木流（flex-wrap；顶层并列 = 隐式 AND）
│   ├─ 字段积木 .vsidian-bq-block--field          ← pill 999px 外壳：字段标签 + text 输入（2px 档）
│   ├─ 逻辑积木 .vsidian-bq-block--logic[data-bq-op] ← 菱形（clip-path 随形，不入圆角档位）；AND/OR 双缺口、NOT 单缺口
│   │    └─ 缺口槽 .vsidian-bq-slot               ← 空槽 = 虚线占位框（拖放/键盘目标）；可嵌任意积木
│   └─ 状态积木 .vsidian-bq-block--status         ← 6px 矩形（按钮档）：标签 + select（2px 档，四态）
├─ span.vsidian-behavior-query-add-wrap > button  ← 加号微钮（22px 档）+ 非禁用包裹（tooltip 载体）；展开三组下拉（页内菜单形态）
└─ button.vsidian-behavior-query-trash            ← 垃圾桶微钮（22px 档，data-tooltip 三用法说明）
```

- **积木三形态**：字段 pill 999px（筛选签同档）内嵌 2px 输入；状态 6px 矩形内嵌 2px select；逻辑菱形带缺口为 clip-path 随形（同 §1.2 随形注记不占圆角档位），缺口槽是虚线框 drop target。积木外壳配色 = 容器基调族（`--vsidian-settings-container-*`）；逻辑积木以 focusBorder 16% 派生底色区分族感（clip-path 裁边框，不用于描边）。
- **发光选中态**：`.vsidian-bq-selected` 整体（含嵌套）`box-shadow: 0 0 0 2px var(--vscode-focusBorder), 0 0 10px color-mix(in srgb, var(--vscode-focusBorder) 35%, transparent)`——明示删除范围（单击/拖到垃圾桶、Delete 删除的是发光整体）。
- **键盘构建两态高亮**：拾取中（Enter 后浅色）= `outline 1px dashed focusBorder`；目标缺口（方向键移动，深色）= `background: color-mix(in srgb, var(--vscode-focusBorder) 25%, transparent)`。Enter 拾取 → 方向键选缺口 → Enter 放下；Esc 取消；Delete 删选中。
- **翻页控件**（行为列表底部）：`<< < 第 x / y 页 > >>` 五件套——四枚行内微钮（22px 档、次级按钮变量族，到头/到底禁用发灰）+ 指示文本 12px 说明色；总页数 ≤ 1 不渲染。
- **上限提示**：积木总数 > 16 时加号禁用（微钮禁用态）+ data-tooltip 说明（D9）。

### 2.6 PDF 导出模态面板（页面级 webview，T01/#621）

独立 webview 面板（createWebviewPanel，非设置页非编辑器内浮层——同类先例是设置页面板，形态归本节而不入 §3 浮层族）。布局参考 Better Export PDF 的「主区预览 + 侧区配置」（规格 [pdf-export.md](export.md) §2.4）：

```text
div.vsidian-pdfexport               ← 两列 grid（1fr + 320px；≤720px 退化为上下两行）
├─ main.vsidian-pdfexport-preview    ← 主区：10px 卡片边框容器；T01 为占位说明
│    └─ …placeholder（标题 15px/600 + 说明 13px 说明色，居中 max-width 420px）
└─ aside.vsidian-pdfexport-side      ← 侧区：10px 卡片（1px 描边 + 16px 20px 内边距，独立滚动）
     ├─ 文档行（12px 说明色标签 + 14px/500 文档名，下边线 tint 8%）
     ├─ 参数字段行（label 上控件下，14px 0 上下 + tint 8% 分隔线——设置行 18px 档的紧凑变体）
     │    select/number → 2px 档（dropdown/input 变量族）；scale → range + tabular-nums 值文本（accent-color focusBorder）
     ├─ 操作行（18px 上距）：主按钮 6px 档（--vscode-button-*，busy 态禁用降透明）+ 次级按钮 6px 档（button-secondary 变量族，仅生成中显示）
     └─ 状态行（role="status"，说明色，word-break）+ 「打开设置」次级按钮（仅缺浏览器分态显示）
```

- 控件全部复用 §2.3 既有档位（select/number 2px、range accent-color），无新控件形态；明暗主题全 `--vscode-*` 变量自适应，零硬编码色值。
- **导出主题字段（验收反馈，2026-10-22）**：侧区参数末尾追加「主题」select（2px 档，与纸张/方向同档），三档「跟随编辑器／亮色／暗色」。它是产物观感参数而非编辑器设置——只改变预览与最终 PDF，不改编辑器主题。单文档与合并接在标题书签之后，批量在通用参数之后（`appendThemeField` 单一入口，三种模式共用）；切换即标预览过期。
- T07（#627）真实 PDF 预览落位主区（代次概念 state.generation 先行）；页眉页脚参数（T05）沿参数字段行追加。
- 绘制层断言：集成用例「PDF 导出模态（#621 T01）」经 `_test.pdfExportModal.report` 探针断言控件可见性（offsetParent + 计算样式）——非 DOM 存在性。

**预览舞台（验收修复轮，2026-10-22）**：T07 主区内部统一为「预览舞台」——滚动区、左下角缩放条与加载骨架共用同一持久定位容器（`--vsidian-pdfexport-print-width` 由视图按当前纸张/方向写入）：

```text
main.vsidian-pdfexport-preview（弹性列；max-width = 纸面宽 + 64px，右侧栏吸收剩余宽度）
└─ 工具栏（刷新/过期徽章/提示/批量条目选择）
└─ .vsidian-pdfexport-preview-stage（position:relative；空白/生成态加 --empty 修饰）
     ├─ .vsidian-pdfexport-preview-scroll（持久滚动区，承载 PdfHoverView 页塔）
     ├─ .vsidian-pdfexport-zoombar（absolute left/bottom 14px；浮层 8px 圆角 + widget-shadow）
     │    − / 百分比 12px tabular-nums（点击复位 100%）/ +
     └─ .vsidian-pdfexport-preview-skeleton（生成/首帧期覆盖层，pointer-events:none）
          └─ .vsidian-pdfexport-skeleton-page（按纸面宽与纵横比成形，内含 9 个
             .vsidian-skeleton-block——与开屏骨架同族灰块与扫光配方）
```

- 布局尺寸变化（纸张/方向切换）走 `max-width` / `flex-basis` 220ms 过渡；`prefers-reduced-motion` 下关闭。说明块 `margin-inline:auto` 真正居中（列向 flex + max-width 不贴左）。
- 缩放条与 Ctrl+滚轮共用 `PdfHoverView` 缩放入口；百分比 = 相对打印纸面的达成值（100% = 纸面大小），受渲染上限钳制时如实停在上限。工具条按钮 6px 档、百分比 12px tabular-nums、无新增色彩档位。
- 百分比点击走预览专用的纸面 100% 入口（`resetToPaperScale`——按有效适配比例反算乘子；窄面板下同样回到纸面尺寸并横向滚动，乘子触顶时回显达成值），不改变阅读器浮层/嵌入卡 `resetZoom` 的适合宽度语义。面板宽度变化经滚动区 `ResizeObserver` 刷新百分比回显（下一帧，避免与 PdfHoverView 自己的重绘竞序）。
- 骨架复用 #292 开屏骨架的视觉配方与 `shared/skeletonTiming` 节拍常量（经 CSS 变量注入），不复制数值；仍是页面级模态内部形态，不改变编辑器骨架的公开契约条目。
- 绘制层断言：浏览器套件 `pdfExportPreview`（生产模态入口 + 真实 pdfjs + deviceScaleFactor 2）断言说明块居中、页面宽不超过纸面宽且居中、画布后备 = CSS × DPR、缩放条位置与 Ctrl+滚轮/按钮/百分比复位、骨架 9 块与 1.5s 扫光，并在视口收窄到 900px 后断言窄面板复位回到纸面 816px 且横向可滚动；集成 T07 探针追加 `previewPrintWidth` / `previewZoomBar` / `previewFirstCanvasCssWidth` 断言。

**统一导出页（验收反馈，2026-10-22）**：单个/批量/合并三种入口共用同一页面形态——**清单恒在侧栏、主区恒为预览**，不存在「单文档一套、批量另一套」的分叉。单文档进入时清单只有「当前文档」一行（升级/新增词条 `pdfExport.batch.singleItemHint`、选中行说明 `pdfExport.batch.selectedHint`）：

```text
div.vsidian-pdfexport
├─ main.vsidian-pdfexport-preview    ← 主区：预览舞台（单篇/多篇同一布局，无上下分栏）
└─ aside.vsidian-pdfexport-side
     ├─ .vsidian-pdfexport-export-list（清单区，下边线 tint 8%）
     │    ├─ 标题行（12px 说明色）+ 计数徽章（pill 999px/11px，前景 tint 8% 底）
     │    ├─ ul.vsidian-pdfexport-export-list-items（固定三条目高 206px = 3×66 + 2×4，
     │    │    内部滚动 scrollbar-gutter:stable；行固定高 66px、路径单行省略）
     │    │    └─ li.vsidian-pdfexport-batch-item（沿用 T04 行档位：序号/路径/根 + 三枚 6px 微钮）
     │    │         · 可点选行加 --batch-item-clickable（cursor:pointer，role=button + aria-pressed）
     │    │         · 选中行加 --batch-item-selected（activeSelection 前景/底色 + 1px focusBorder 描边）
     │    └─ 添加行（「添加文件 / 添加目录」两枚等宽次级按钮——单文档点击即升格为多篇清单）
     ├─ 参数字段行（appendParamFields；合并再追加页眉/页码/书签与每篇另起一页）
     └─ 操作行 + 状态行（按模式：导出 / 批量导出… / 合并导出…；在途取消；终态返回）
```

- 清单容器**固定三条目高**（验收反馈：条目增多时列表不许把侧栏撑长或外溢到参数区），第 4 条起在容器内滚动；行高固定 + 路径单行省略，数量变化不引起侧栏布局跳动。
- 预览工具栏不再提供「预览文件」下拉：条目点击是唯一的预览目标入口，`preview.select` 携带当前控件参数，宿主按目标身份 + 参数指纹做幂等判定（同条已就绪且未过期即零动作），在途轮只记最后一次点击并在收尾后补发（`pendingPreview`）。
- **连点以最后点击为准**：每轮在发起时锁定目标身份（`pdfPreviewTargetKey`：只认哪一篇/哪份清单，不含版本），生成期间改选后该轮字节按锁定身份核对，目标已变即丢弃并撤下旧产物——不会出现「选中行是 B、画面仍是 A」。换目标时视图同步撤下旧画布与 Blob，由骨架屏接管至新产物首帧；参数变化不撤画面（保留 + 过期徽章）。
- 单文档一行清单的条目 id 为 `document`（`PDF_DOCUMENT_LIST_ITEM_ID`），与宿主 `preview.select` 的识别口径同源；批量/合并条目 id 仍由宿主自增。
- 升格/缩回：单文档「添加文件/目录」在用户真正选中文件后才转为批量清单（当前文档成首条并保持选中），删到只剩该条时缩回单文档模式；仅由单文档升格来的清单可缩回（批量命令打开的清单保持清单语义）。
- 绘制层断言：浏览器套件 `pdfExportPreview` 断言清单在侧栏且只有一行当前文档、选中态描边为实线、主区不含清单且工具栏无 `select`、点击条目上行带参数的 `preview.select`，以及 6 条目时清单容器高 206px / 行高 66px / 内部可滚 / 长路径不横向溢出；集成 T07 core 用例断言 `exportListVisible` / `exportListInSide` / `selectedItemRel` / `selectedItemOutlines` 与升格、缩回两条路径，T07 敏感真浏览器用例断言快速连点（先 A 后 B）最终呈现最后点击那一条。

**编辑器工具栏导出入口（2026-10-22 首版，2026-12-01 收口为统一导出菜单）**：编辑器顶栏右端组、刷新按钮与双态切换之间，提供「导出」图标按钮（26×24 顶栏图标档，与刷新/双态/侧栏同档），点击展开统一导出下拉菜单（四项 PDF 导出 + 分隔线 + 三项通用 Markdown 导出）：

```text
div.vsidian-toolbar（position:relative 作菜单定位基准）
├─ …左组（设置、快速操作、附加组件槽）
└─ 右端组（刷新 → 导出 → 双态切换 → 侧栏）
     └─ div.vsidian-pdf-export-menu[role=menu]（按钮右缘对齐、按钮下方展开）
          ├─ button.vsidian-pdf-export-menu-item[role=menuitem] × 4
          │    （导出当前文档为 PDF / 导出当前选区为 PDF / 批量导出 Markdown 为 PDF / 合并多篇为一份 PDF）
          ├─ div.vsidian-pdf-export-menu-separator[role=separator]
          └─ button.vsidian-pdf-export-menu-item[role=menuitem] × 3
               （将当前笔记 / 当前工作区 / 文件夹导出为通用 Markdown）
```

- 菜单形态沿既有**菜单族**档位：`--vscode-menu-*` 变量族（回落 editorWidget）、圆角 5px、padding 3px、阴影 `0 3px 10px var(--vscode-widget-shadow)`、z-index 5——与快速操作标题菜单同档，分隔线复用右键菜单的 `--vscode-menu-separatorBackground`（margin `3px 0`），不新增档位。
- 菜单项是真实 `button` + `role=menuitem`，键盘 ArrowUp/Down 循环（自动跳过 `role=separator`）、Home/End 跳端、Esc 收起并回焦按钮、点外关闭；按钮 `aria-haspopup=menu` + `aria-expanded` 随开合翻转。
- 七个入口复用命令面板的宿主命令：webview 发 `pdfExport.open`（按 mode 分派）、`markdownExport.currentDocument`、`markdownExport.workspace` 或 `markdownExport.folder`。文件夹项由宿主无参调用命令，先选择源文件夹，再选择导出位置。
- 单测钉住菜单顺序、出站消息与开合；`viewToggle` 在明暗主题下检查七项可命中、分隔线可见、菜单不超出工具栏、键盘可到达文件夹项，以及点击后收起；`view.state.paint.exportMenuFolderPainted` 验证该项在实时预览和阅读模式下实际可命中。文件夹右键的导出项仍沿用左侧文件树菜单形态。

**批量模式分区（T04/#624，2026-10-21；2026-10-22 统一页复核后清单移入侧栏）**：同一面板的批量清单形态（`onegayi.vsidian.pdfExport.batch` 命令打开），主区按阶段承载内容、侧区承载清单与参数——全部复用既有档位，零新档位：

```text
main（批量模式）
├─ editing：预览舞台（与单文档同一布局——清单在侧栏，主区不再有上下分栏）
├─ confirm：目标目录行 + 策略 select（2px 档）+ table 映射预览
│    （表头说明色 600 + 行分隔线 tint 8%；冲突徽章 pill 999px/11px warning 变量族、
│    跳过/已更名徽章同 pill 前景 tint 8% 底）
└─ running/awaiting/done：table 结果表（同上映射表形态）+ awaiting 时缺资源
     列表（T02 issues 形态复用）+ 继续导出（主按钮）/继续导出全部（次级按钮）

aside（批量模式侧区）
├─ 导出清单（统一清单形态：标题 + 计数徽章 + 可点选行 [序号 12px tabular-nums
│   说明色 + 相对路径 13px/500 + 根目录 11px 说明色 + 上移/下移/移除按钮 6px 档
│   11px secondary 变量族；行 hover → list-hoverBackground；选中行 → 强调描边 +
│   activeSelection 底色] + 添加行「添加文件/添加目录」）
├─ 参数字段行（与单文档共用 appendParamFields——T05 参数追加两模式同步生效）
├─ 操作行：批量导出…（主按钮）/ 开始导出 + 返回清单（次级）/ 取消（运行中）
└─ 状态行（进度文案「正在导出第 N / M 个：文件名」role="status"）
```

- 「继续导出全部」按钮的悬停提示经 `data-tooltip`（#300 唯一承载——模态 webview 随 T04 装配 `installTooltipCard()`，设置页同款）。
- 有资源降级的结果行显示「已保存，有警告」，在目标路径下复用 T02 资源列表逐项说明；汇总追加警告条数。`pdfExportPreview` 用真实画布核对预览失效后页面撤下，并核对第二份文件的警告在对应行可见。
- 绘制层断言：集成用例「PDF 导出（#624 T04）」core 组经 `_test.pdfExportModal.report` 探针断言清单行文本与添加/操作按钮可见性（batchItemRels/batchAddButtons/batchResumeAllButton 等）——非 DOM 存在性。

**合并模式分区（T06/#626，2026-10-21；2026-10-22 统一页复核后清单移入侧栏）**：同一面板的合并清单形态（`onegayi.vsidian.pdfExport.merge` 命令打开）——与批量模式共用同一清单组件（同一数据面：增删/调序/目录收集）与侧区参数档位，全部复用既有档位，零新档位：

```text
main（合并模式：editing = 预览舞台（合并单产物预览）；在途 = 进度区标题文本
     （逐篇固定输入计数或「正在生成合并 PDF…」）+ awaiting 时缺资源列表；
     终态 = 单产物详情行（保存路径/失败分态/取消——12px 说明色、路径换行，
     同批量摘要档））
aside（合并模式侧区）
├─ 导出清单（统一清单形态，标题词条换「合并清单」；条目行不可点选——
│   合并预览是单产物，不按条目分支）
├─ 添加行（与批量共用两枚次级按钮）
├─ 参数字段行（appendParamFields + T05 页眉/页码/书签参数区——单文档与
│   合并共用 appendHeaderFooterFields；批量逐文件参数面维持 T04 不含此区）
├─ 每篇另起一页开关（复用 checkRow 开关行形态——视图本地态，随
│   pdfExportModal.merge.run 上行，不进持久设置）
└─ 操作行：合并导出…（主按钮 6px 档，清单空禁用）/ 取消（在途）/
    返回清单（终态——与批量同按钮复用）
```

- 导出页分篇容器 `.vsidian-pdf-merge-doc`（结构容器零观感）+ 每篇另起一页修饰类 `.vsidian-pdf-merge-break`（`break-before: page`——pdfExportPage.css 契约测试钉住，不进 webview 公开样式契约面）。
- 绘制层断言：集成用例「PDF 导出（#626 T06）」core 组经探针断言合并按钮/每篇另起一页开关可见性与默认关态（mergeRunButton/mergePageBreakCheck/mergePageBreakChecked）；分篇分页与样式归属断言落 PDF 产物（页文本分布 + 文本项字号几何）。

## 3. 浮层元素模式（编辑器 webview 为主，多数已入公开契约）

| 模式 | 形态要点 | 事实源与契约指针 |
| --- | --- | --- |
| 菜单族（正文右键/大纲菜单/排序菜单/快速操作标题菜单） | `menu` 变量族、圆角 4–5px、padding 3–4px、阴影 §1.3；真实 button 逐项、键盘可达 | [context-menu.md](editor-chrome.md)、[tooltip.md](editor-chrome.md)；公开契约 menu/chrome 类目 |
| 正文与大纲右键菜单 | 共用 5px 圆角、4px 内边距、1px 分组线和按钮行。16px 单色图标与文字间隔 6px，字号取 `--vscode-font-size`，子菜单箭头靠右；大纲的删除项独立成组。大纲主菜单仍挂侧栏，宽度不足 220px 时随栏收窄，超高时可滚动；子菜单按视口定位、避开侧栏裁剪。 | [菜单交互](editor-chrome.md)；`outlineMenu` 明暗主题对照与矮窗命中、集成 `paint.outlineMenuIconPainted` |
| 正文右键目标与范围 | Live 与阅读共用菜单层（40）。命中淡底取焦点色 6%，操作预览 10%，1px 轮廓、3px 圆角；删除用错误色，插入用 2px 定位线。真实格区保留 14% 淡底与 2px 外框。预览层不接收指针，按滚动口裁剪，只量已挂载内容，100ms 淡入，减少动态效果时关闭动画。 | [菜单交互](editor-chrome.md)；`menuPreview` 键鼠与绘制回归 |
| 菜单三级子菜单与视口封顶（#656/T05） | 「插入 → Callout → 类型」沿用菜单族圆角、阴影和主题变量。内容超高的菜单面才启用纵向滚动；它的直属子菜单用视口定位避开裁剪。子菜单在底部空间不足时向上调整，再按视口余量封顶，低窗口下仍可滚到末项。类型叶项无图标位（色底预览见下一行） | [context-menu.md](editor-chrome.md)「扩展约定」；`calloutMenu` 浏览器绘制与低高度回归 |
| Callout 类型页逐项分隔与取色预览槽（#658/T07） | 类型页（两处共用内置和生效组件类型，别名勾选对应规范项）相邻可见项之间各一条分隔线（复用 `-separator` 形态，`itemSeparators` 通道，首尾无孤线、不进焦点序列——仅该两处子菜单）；每行 `-swatch` 预览槽 24×16px、圆角默认取菜单条目 4px 档（尊重探针透传的 `--callout-radius` 定制，不新设档位）、色底为正文同款双通道表达式（标准色渐变/三元组 bgc 互斥）、内嵌 12px 图标位走正文图标计算值（mask 通道或净化 SVG 注入态 currentColor）；「无 Callout」行引用呈现变体（引用底色 + 竖条 inset）、自定义行透明占位；颜色经隐藏探针（#app 内、双正文作用域祖先 + 文档样式身份）读计算值内联注入——菜单 DOM 零 `.callout` 类名，不冒充正文上下文 | [callout.md](blocks-and-media.md) §7「逐行颜色与分隔线」；styleContract context-menu 条目；`calloutMenu` 浏览器套件 |
| 悬停提示（tooltip） | 两 webview 共享 `tooltipCard.css`；`--vsidian-tooltip-*` 公开变量（radius 6px、出现延迟等）；悬停词唯一承载 `data-tooltip` | [tooltip.md](editor-chrome.md)；styleContract tooltip 类目 |
| 脚注编号、预览和联想 | 双视图编号为 4px 圆角小上标，取正文链接色和同色浅底。回链逐次可聚焦。脚注预览复用 6px 提示卡与 `data-tooltip`，保留行内排版，不装载媒体；输入候选复用联想浮层档（6px、widget 阴影、9500），不夺编辑焦点。 | [脚注](../features.md#脚注) |
| 双链联想浮层 | 圆角 6px、widget-shadow、widget 变量族、z-index 9500（编辑中瞬态层） | [wikilink-completion.md](vault-index-backlinks.md) |
| 标准输入联想列表 | 联想浮层档（6px、widget 阴影、9500），列表内滚动；候选行 4px 圆角，图标、主副标题和徽章分列，命中段加粗并加下划线。高亮取列表焦点色并同步 `aria-selected`，分组和状态行不参与选择。 | [input-suggestions.md](input-suggestions.md) §5；浏览器 `addonSuggestions` 与宿主 `paint.suggestions` |
| Callout 类型联想 | 标准列表内使用 30px、6px 圆角的同色浅底图标槽，图标按正文取样。规范标识在上，中文名在下，无中文名则不留空行。主动唤起时「当前」项滚入视野，`aria-current` 不代替键盘高亮。 | [input-suggestions.md](input-suggestions.md) §7.2；浏览器 `calloutSuggestions` |
| 联想查询状态 | 同一列表顶部以弱化文字显示加载、部分就绪、无结果或读取失败状态；`role=status` 不作选项。部分就绪时其下的真实选项可选择，刷新按身份保留用户高亮。 | [input-suggestions.md](input-suggestions.md) §5.1；浏览器 `suggestionStages` |
| 联想组合控件 | 沿用联想浮层档位。独立搜索、单选筛选标签在上，候选区独立滚动，预览、操作和底部按键提示按需放在下方；窄窗随视口收缩。焦点环使用 `--vscode-focusBorder`，选中标签和主按钮使用按钮主题色。 | [input-suggestions.md](input-suggestions.md) §5.2；浏览器 `addonSuggestionControls`、宿主 `paint.suggestions.searchFocused` |
| 联想分栏与网格（实验） | 复用平台控件和候选焦点色，分栏间距 8px，网格槽距 4px。搜索在上、分类与网格独立滚动，预览可收起；空间不足时按控件顺序纵向排列、自动减列，方向键跟随实际列数。 | [input-suggestions.md](input-suggestions.md) §5.2；浏览器 `addonSuggestionLayout`、宿主 `paint.suggestions.gridColumns` |
| 联想单项自绘与禁用态 | 保留原生行、4px 网格间距和焦点环。隔离内容仅绘制、不接管焦点与点击。禁用项用说明文字色、禁用指针、原因文字及 aria-disabled，仍可高亮预览。搜索网格导航期间焦点环留在输入框。 | [输入联想](input-suggestions.md) §5.2–5.3；浏览器 `addonSuggestionLayout` 明暗主题、宿主 `paint.suggestions.cellPainted` |
| 联想自绘（实验） | 沿用原浮层的锚点、圆角、主题与层级，只将一个槽或整个内部交给隔离容器。槽内可滚动，焦点环取焦点色。自绘样例色块圆角 4px、按钮圆角 6px，以色名和色值辅助辨识。 | [输入联想](input-suggestions.md) §5.2；浏览器 `addonSuggestionLayout`、宿主 `paint.suggestions.customSlot` |
| 联想正文临时预览 | 字段后显示单行装饰，保留输入与光标。文字用编辑器虚影文字色，回退说明色，以 ↵ 标出换行，超长省略；Callout 类型沿用正文图标与类型色，底色 10%，圆角沿用徽章 4px 档。不增加浮层或焦点。 | [input-suggestions.md](input-suggestions.md) §5.3；浏览器 `addonSuggestions` 与宿主 `paint.suggestions.preview` |
| frontmatter Popover | 圆角 10px、阴影 §1.3（.18 透明度档）、z-index 9000 | [frontmatter-table.md](blocks-and-media.md)；公开契约 frontmatter 类目 |
| 富文本粘贴对话框 | 模态对话框、圆角 8px、editorWidget 变量族、z-index 10000 | [rich-text-paste.md](editing-and-input.md) |
| 设置页页内菜单（快捷键「更多操作」） | 局部绝对定位、圆角 8px、阴影 §1.3、z-index 6（页内局部小值） | `settingsPage.css` 快捷键菜单段 |
| 查找面板 | 绝对定位右上、圆角 4px、widget 变量族、z-index 40 | `main.css` 查找面板段；chromeContract 探针与 `findPanel` 浏览器用例 |
| 悬停弹窗（hover-popup） | 480px 宽、圆角 8px、阴影 §1.3、z-index 9000 | [hover-preview-embed.md](hover-preview-embed.md) |
| 网页摘要卡片 | 沿用悬停弹窗外壳；顶栏左侧为 16px 站点图标与域名，悬停或键盘聚焦时用统一提示显示被预览链接的完整地址。右侧保留「打开」，不显示文档编辑按钮。滚动区为可选的 3:1 通栏封面、前景色半粗标题和说明色摘要；无图不留空位 | [hover-preview-embed.md](hover-preview-embed.md)「外链形态、网络与退回」；`webLinkCard` 浏览器套件 |
| 模态（图片/图表弹窗） | 全屏 overlay z-10000 + 背板 `blur(16px) saturate(150%)` 55% 黑 | [image-popup.md](blocks-and-media.md)、[graphic-code-block-interaction.md](blocks-and-media.md) |
| 越界图片授权（#794、#795） | 沿用图片相框 8px 圆角与主题边线。文件名、13px 说明、6px 圆角的主按钮「允许访问」与次按钮「管理权限」随宽度折行。窄窗内嵌 Live 有提示时收紧横向留白，撤销时解除贴图宽度。允许访问和扩大来源由宿主确认 | [来源与权限](addon-rendering-services.md#42-授权交互与存储)；`paint.imageAccess` |
| toast（轻提示） | `--vsidian-toast-*` 公开变量（radius 8px、明暗两套阴影）。#474 形态演进（两 webview 通用）：气泡顶部倒计时条（深色左端锚定、右端向左收缩，悬停/聚焦暂停；2026-10-15 方向修正）+ 气泡内撤销按钮（次级按钮 6px 档）；pointer-events 仅对带撤销按钮的气泡放开（` :has(action)` 限定，无按钮气泡保持穿透） | toast.css 头注；styleContract toast 类目 |

图表弹窗的透明 SVG 画布衬取图时的 `--vscode-editor-background`，与图形配色一起保留为快照，刷新时同步更新；图内主题自带背景优先。图表主题（含组件版 Codex，#535 起内核色板已删）的白色／深灰背景及明暗配色属于图内容呈现，由主题提供方定义；不扩展浮层 UI 的色彩档位。图片弹窗不补这层 SVG 画布。弹窗左键拖动仅平移；常态图形仍可选字，交互口径见上述图形化代码块规格。

图表复制（#805）：在工具条刷新钮与导出钮之间按能力显示「复制图片」和「复制 SVG 源码」，复用 28px 按钮、16px `currentColor` 线性图标、6px 圆角与 `data-tooltip`。工具条居中，窄分栏按可用宽度收缩。右键复用菜单的复制图标。正文用轻提示，弹窗用现有提示条。浏览器 `graphicPopup` 核对 320px 窄窗和按钮可见性；真实宿主以 `paint.contextMenu.graphicOps` 验证图形簇。

新增浮层：先查上表归型；同型复用变量族与档位，新形态先登记本表。

**Frontmatter 源码编辑卡片**：贴 Live 标题栏铅笔定位，宽度约 480px，窄窗口随视口收缩。等宽编辑面带行号和既有 `.tok-*` 明暗色板；高度随内容在约 3–14 行间变化，超限内部滚动，下缘横条可拖高且不出视口。上方浮层拖高后顶边不跳；拖回三行下限或重载后恢复自动高度。控件沿用 6px 圆角与主题按钮变量，保存用主色，取消用次级色。错误条与外部变更条在编辑面下方。未保存确认覆盖卡片自身，正中显示三按钮，不新设全局层级或投影。标题栏垃圾桶沿用铅笔的 24px 描边按钮，首击用主题错误色显示「确认删除」，收起态隐藏。Live/阅读降级源码沿用代码色板，仅围栏取 0.55 淡化。形态由 `frontmatterTable` 浏览器套件及宿主 `paint.fm` 钉住。

T05（#544）组件引用请求复用悬停弹窗模式：位置由有效触发区域与 hoverPopupGeometry 决定，仍为单页单浮窗；只读路径隐藏内部编辑/保存入口，不新增浮层样式档位。绘制与旧选择器命中由 `addonRefViews` 浏览器套件及宿主 `paint.hoverPopup` 断言覆盖。

**内容流内悬停辨识框（#567/T02）**：块级原生 HTML 的 Live 渲染宿主（`.vsidian-live-html`，非浮层——内容流内块）悬停呈现 1px `--vscode-focusBorder` outline（§1.1 焦点强调档，offset 2px、圆角 6px 档）；右上角编辑按钮**复用图形块按钮族**（`.vsidian-graphic-chrome` 的尺寸/底色/悬停透明度规则随类名命中，DOM 经 buildGraphicChrome 的仅 edit 形态，#567 起 onPopup 可缺省）——不发明新按钮档位，按钮组定位由宿主自身 position:relative 承担（不入 graphic-frame 类，探针计数不混）。悬停词走 `data-tooltip`（html.blockTooltip 词条）。绘制层断言在 `liveHtml` 浏览器套件（outline 非透明 + 按钮透明度两态）。

**淡显源码副本（#743）**：隐身 HTML 片段（渲染后没有任何可见输出，如空锚点）在原位显示的只读源码（`.vsidian-html-faded-source`，纯文本 code 元素）：编辑器字体、`white-space: pre-wrap` 保留缩进并随可读行宽折行；弱化档取与显形的 `>` 语法标记 `.vsidian-syntax-mark` 相同的 opacity 0.55（随正文前景自动适配明暗主题，不新增档位）；块级宿主内块级呈现、行内宿主内随正文流；无悬停态、无底色边框。副本不归点击保护，点击与编辑按钮同源（选中完整源码并显形）。绘制层由 `htmlFadedSource` 浏览器套件（计算透明度、字体、white-space）与宿主 `paint.html.faded` 探针断言覆盖。

**图片相框与图上按钮组**：已加载图片以 8px 圆角、细边线和贴边小阴影区分图面与页面；悬停时右上角由一个 8px 圆角阴影底座承载操作（按钮 40×32px、图标 20px，按钮之间不分底色，悬停单个按钮才着色）。图面空间不足时，紧凑底座贴到图外（按钮 24×24px、图标 15px），避开拖动热区。Live 右下角使用圆弯折角手柄，图面不绘制光带。图形代码块与块级 HTML 仍沿用原按钮形态。见 [图片弹窗与尺寸调整](blocks-and-media.md)；绘制层由 `imagePopup`、`imageResize` 浏览器套件覆盖。

**图内吸顶**：实时预览和阅读模式下，图片和图形围栏按钮组按 §1.7 在悬停或键盘聚焦时显现。图顶越过滚动口上沿后，按钮组只沿纵向平移，保留原边距（图片 12px、图形围栏 6px），不做位置缓动，不另加横条。吸顶时整组不透明度过渡到 86%；悬停按钮、键盘聚焦、回到图顶或高对比度模式下为 100%。图尾或拖动手柄将按钮组推走。超过一屏的细长图用侧边紧凑底座。浏览器 `imagePopup`、`graphicPopup` 检查滚动与真实点击，宿主 `paint.imageChrome.focusedToolbar` 检查聚焦后的几何和命中。

**阅读长代码卡片**：同一围栏只有首尾画横边和 6px 外圆角，两侧边线与底色跨片连续。展开的续片沿用 22px 按钮与底色，悬停或聚焦时在代码右侧显示。普通续片复用 24px 右侧留白；尾片工具列在够宽时横排，过窄时按钮换行，始终不挡文字或下一块。收起时保留头部。见 [代码块卡片规格](blocks-and-media.md)，外壳实绘和窄列文字命中由 `codeCardChrome` 覆盖。

**列表与嵌套代码卡片**：沿用顶层代码卡片的外框、6px 圆角、头部按钮与配色，不新增主题档位。Live 侧按列表缩进视觉列数同步右移头部与卡片行（内部变量 `--vsidian-code-card-offset`，每列 `0.6em`、上限 `50%`），并隐藏代码行与编辑态围栏行前的列表容器空白；Reading 侧在列表/引用容器内动态包壳并设 `0.4em 0` 纵向间距，关闭卡片时还原为原生 `<pre>`。几何缩进、文字命中与 `view.state.paint.code` 探针由 `codeCardChrome` 覆盖。

**代码卡片折行钮**：沿用 22px 头部按钮槽，开关两态均使用 `--vscode-editor-foreground`，与复制钮同色；开启态用 `--vscode-toolbar-activeBackground` 标记已选中。悬停和键盘聚焦显隐沿用复制钮；`codeCardChrome` 验证字形色、底色和命中。

**Diff 代码行**：用主题 `--vscode-charts-green` / `--vscode-charts-red` 的 14% 透明叠色铺满增删行。普通 Diff 沿用增删文字色，组合 Diff 只变底色。阅读卡片由行盒承接原有 24px 水平留白，文字不移位；关闭折行时底色随长行滚动。`codeCardChrome` 和宿主 `paint.code.tokenPaint` 检查两视图的前景与底色。

**Markdown 代码块浅渲染**：引用行在代码底色上叠加主题引用底色，不加竖条、不挪动文字。行内代码与高亮沿用正文的 3px／2px 圆角，但不加内边距；标题沿用层级色和字重，不放大。标记保持源码字形，列表与链接不生成控件。规则及覆盖范围见[代码块卡片规格](blocks-and-media.md)，`codeCardChrome` 检查主题变量、文字命中和引用行像素。

**正文列表圆点**：Live 用 `.vsidian-list-line.vsidian-list-bullet::before` 在原标记列绘制，沿用行号主题色与实心／空心／方块字形，不叠加深度边距。源码空白单独占位，样式片段更换伪元素字形时不会改变缩进。Live 与 Reading 均将比父项标记右移两格的列表标记识别为子项，不按父项编号或任务标记的宽度计算。空项也画圆点；选中或进入前缀时显露源码。Reading 用原生列表标记按层级对齐。`tabIndent` 比较默认和自定义圆点与源码墨迹，宿主通过 `view.state.paint.liveListMarker` 检查空项和显形态。

**表格矩形选区**：普通矩形在 Live 与阅读共用 `--vscode-focusBorder` 的 14% 整格淡底、2px 外描边与 6px 外角。选区内部沿用表格自身格线。阅读模式在格子的伪元素上描边，不改变原生表格的折叠边框与布局。绘制由 `blockquoteTablePaint` 和宿主的 `paint.table` 验证。

**表格单元格留白**：实时预览在现有格盒的左右内边距各加 `1ch` 表示格缘隔离，垂直边距不变。格式空白保留源码位置与光标测量高度，不另占文字宽度；同列的紧凑写法、含制表符或全角空格的写法与格内续行按同样的内边距对齐。阅读模式继续使用原生格盒的对称留白。格内选区高亮止于格**内容盒**（`border box` 扣边框与内边距，含缩放换算），不覆盖左右留白；跨视觉行延续带铺满内容盒宽。绘制由 `tableInput` 和宿主的 `paint.table` 验证。

**表格回退警告**：实时预览只在问题行的现有行号槽内绘制无圆角矩形。底色用 VS Code 的黄色色板 `--vscode-charts-yellow` 与编辑器背景混合，缺省复用正文高亮色；数字沿用编辑器前景色。长行折行时底色只覆盖首个视觉行，不加宽行号栏。悬停沿用 `data-tooltip` 小卡片；`blockquoteTablePaint` 验证默认明暗主题下数字和黄底的对比至少 4.5:1、黄底可与正文背景区分，以及悬停命中和修正退场。宿主探针为 `paint.tableFallbackWarningLines`。

**实时预览 Git 变更提示（#782）**：沿用标题折叠的零宽装订线。默认字号下，开启行号时距行号列右缘 2px；关闭时定位在正文 24px 左留白的最左侧。两态都在折叠箭头带（默认 16px）前留 1px。颜色取宿主 `editorGutter` 主色／次级色，经公开变量透传；旧宿主回落主色。未暂存用实心竖条／实心三角，已暂存用 45° 斜纹竖条／空心三角。悬停时单层竖条从 3px 加宽到 5px；双层共用一个热区，总宽从 4.5px 加宽到 7px，左实心、右斜纹同步变宽，跨色时 `data-tooltip` 持续显示。删除锚在源行块的顶／底沿，与竖条分离，无圆角、无浮层层级。标记不接管点击。浏览器 `gitGutter` 验证主题色、像素、几何、跨色悬停与折叠聚合；真宿主用 `view.state.paint.gitGutter` 核对实绘。

**阅读横向滚动条**：同一滚动区域共享一条 12px 高的原生横条，滑块使用 VS Code 滚动条主题色，轨道与目标的可见宽度对齐。表格贴主阅读视口底部；代码优先使用卡尾独立的 12px 槽，卡尾被截住时贴所在滚动区的可见底边。内外横条重叠时，内层向上贴外层横条的上沿；外层原生槽按实际高度留出。横条移动不挤动正文，卡片内边距仍可由 CSS 片段独立控制。`readingWidthProbe` 验证各层落位、裁切、避让、旧片段与独立拖动；宿主的 `paint.table` 和 `paint.code` 验证可见位置。

**表格边沿与活动格光标（2026-10-23）**：当前 EditorView 内绝对定位，边沿宽 2px、色取 `--vscode-focusBorder`，中央光标高 1em、宽 2px、色取 `--vscode-editorCursor-foreground`（回落正文前景），以正文背景色隔开边沿。格内独立输入面绘制同宽光标，原生光标让位；格区在场时光标全部隐藏。均无圆角、无全局 z-index，不新增主题档位。`tableInput` 浏览器测试检查实绘色与中央位置，`tableCaret` 检查格内真实绘制位置，CSS 契约钉住主题变量与让位范围。

格内 textarea 获得焦点时，文字选区沿用 `--vscode-editor-selectionBackground` 活动色；焦点离开该编辑器后沿用 `--vscode-editor-inactiveSelectionBackground`。`quoteBarPaint` 以实际像素分别验证活动与失焦两态，不以 `.cm-focused` 是否在场代替焦点语义。

**链接前置图标**：Live 渲染态与 Reading 文本链在链接文字左侧共用紧凑 1em×1em 图标槽（`.vsidian-link-icon`，基线 `vertical-align: -0.125em`、右间距 `0.25em`、`inline-block` 使下划线不穿过、Live 渲染态图标悬停保持 `cursor: pointer`、不占行内额外排版或复制文本；不新增圆角/阴影/层级档位，颜色取主题链接色 / 继承链接元素 `currentColor`；图标 `<img>`（及 Live 行内缓冲 `img.cm-widgetBuffer`）隔离通用 `img` / `#app img` / 正文区 `img` 相框 CSS 片段，保持无底板、边框、圆角、阴影与内外边距，与 §3.1 侧栏文件图标同口径）。本地文件、目录与无后缀目标经宿主 stat 换用随包文件/文件夹图标（刷新或文件变更时失效重查）；网络站点图标由宿主按当前明暗主题与站点 origin 受限抓取（优先匹配 `<link media="(prefers-color-scheme: dark|light)">` 与 `data-base-href` 变体，再按 SVG 优先、回退 PNG/ICO 与 `apple-touch-icon`；外链 `<img>` 显式声明 `color-scheme` 联动内置媒体查询的 SVG，切换 VS Code 明暗主题时热更新），加载中/失败/私网回环/联网关闭时显示线框地球 SVG 兜底，成功 data URI 经 `<img>` 预加载后替换（不向 DOM 注入远程 SVG）。`link.icons` / `link.webIcons` 关闭立即隐藏/回退且零请求；Live 光标进入链接源码态时图标隐藏（装饰不发射）；页内锚点、纯图片链接与危险协议不显示；双链图标置于 `.vsidian-wikilink` 首位且不改变其文本。公开样式契约条目 `link-icon`；绘制层与交互由 `view.state.paint.linkIcons` 探针、浏览器 `linkIcons` 套件（明暗主题像素墨迹、指针反馈、点击图标/文字跳转、右键菜单、私网零请求兜底、设置与主题热切换、阅读复制不含图标占位符）与单元 `linkIcon` / `linkIconRender` / `settingsPage` 钉住。

### 3.1 编辑器左侧栏

- 主顶栏两端的侧栏开关各自独立，均用 26×24px 按钮和 16px 水平镜像图标，圆角外框线宽始终为 1.5px。收起时显示 1.5px 竖线（左栏 `x=5`，右栏 `x=11`）；展开时隐藏竖线，以按钮前景色（`currentColor`）在靠侧栏一侧绘制相对外框内缘内缩 1px、带 0.6px 圆角的实心色块（左栏 `x=3.5..7`，右栏 `x=9..12.5`，关于 `x=8` 镜像，约占 2:3 比例并与外框间保留清晰背景边线），其余留空。同栏快速操作开关亦复用 26×24px 按钮与 16px `currentColor` 内联 SVG（顶部圆角操作条 + 下方 `Aa`，收起空心细条／展开实心条，避免与模式切换铅笔重复），不新增档位。左栏默认宽 280px，标题行与主顶栏同高；宽度不超过 700px 时，左栏在顶栏下覆盖正文的一部分，两个开关仍可操作。
- 右缘纵条调整宽度，「打开的编辑器」下方横条调整列表高度。分隔条沿用右栏的 2px 主题高亮线，静态分隔用 `--vscode-panel-border`，聚焦轮廓向内绘制。聚焦后方向键微调，双击或 Enter 重置；拖动中 Esc 或混按其他鼠标键都会恢复原尺寸。只有主键结束手势时才记住尺寸；窄窗与矮窗限制实绘尺寸，不改写记忆值。没有打开的文件或任一栏目折叠时隐藏横条。
- 顶部用「文件」「源代码管理」图标页签替代文件总标题。沿用右栏的 26×24px 按钮、4px 圆角与 16px 线框图标；有变更时 Git 页签右侧附主题色数字角标，始终有一页选中。开关与页签选择相互独立。
- 文件页的「打开的编辑器」和工作区是同级栏目，各有 28px 标题行、可聚焦的折叠箭头和独立滚动口。单根时将根行直接用作栏目标题（保留右键和拖放）；多根时以「工作区」作标题，根行仍在列表中。工作区记忆两栏折叠状态，切换标签不会自动展开已收起的栏目。
- 收起工作区时，「打开的编辑器」按实际行数占高，工作区标题紧跟列表。文件过多时列表在栏内滚动，工作区标题保持可见。重新展开工作区时恢复原来的列表高度。
- 操作区在各栏目标题右端，24px 按钮配 16px 线性图标，按 §1.7 与本栏目滚条一起隐显。「打开的编辑器」提供新建未命名文件、保存和关闭当前组所列文件，保留宿主的未保存确认。工作区提供新建文件、新建文件夹、刷新和折叠所有文件夹；后两者不改变根和栏目开合。普通行悬停或键盘聚焦时显示 22px 操作钮，圆角 6px，焦点环向内。
- 文件树和「打开的编辑器」的行尾按钮隐藏时不占宽、不拦截点击；显示时仅该行让出 22px。无状态标记的长文件名常态距左栏右缘 10px，列表溢出时为 16px。滚条 9px 热区紧邻外侧 3px 拖宽边，滑块靠拖宽边一侧对齐，淡入淡出不改变行宽。两个列表都无需滚动时恢复 6px 拖宽边。
- 宿主按工作区记忆开合，按编辑器组同步文件标签；已显示的标签在目录加载时也能操作，换组后旧条目不能操作新组的同名标签。目录按展开层级读取，切换到工作区笔记时展开并滚动到当前文件。不列出 `.git` 和符号链接条目。工作区根及其父目录仍可新建内容，但不可改名或移入回收站；复核同时保护用本机文件系统链接挂载的根及其真实父目录。「移到回收站」只用于本机扩展宿主的内建 `file` 文件系统。远端文件仍可打开，可写时可新建和改名；不显示回收站，也不退回永久删除。文件栏选择器为内部实现；右栏保留原有类名与变量。
- 文件条目 Ctrl 悬停复用引用预览浮窗。能容纳卡片时从左栏右边缘向外放置，留出相邻的文件和管理按钮；窄窗口沿用原卡片上下避让。只读态隐藏编辑操作，不另设一套浮层样式。
- 文件树右键菜单沿用正文统一菜单的 5px 圆角、分组线、主题色和贴点定位。条目在菜单期间不切换选中态，回收站项沿用危险操作色；同一行的「…」仍打开宿主管理选单。细则见 [文件树条目](editor-chrome.md)。
- 文件树与「打开的编辑器」的 16px 槽共用 [VSCode Great Icons](https://github.com/EmmanuelBeziat/vscode-great-icons) 2.1.125（MIT，随包保留许可）。图标直接显示在行底色上，不加底板、边框、圆角裁切或阴影，即使 CSS 片段为图片设置了相框也一样。首次打开文件栏时按需加载，文件名优先于最长复合后缀，再回退通用文件。补充 `.excalidraw.md`、`.canvas`、`.base`；根目录与普通目录区分开合。工具栏与箭头仍为线框图标。更新资源用 `node scripts/importGreatIcons.mjs <解包目录>`。
- Git 状态共用内置 Git 扩展的仓库快照，独立于行级装订线。文件名和辅助路径使用 `--vscode-gitDecoration-*`，当前行优先选中色，不给图标染色。工作区根标题用普通前景色，不带 Git 标记。文件行尾为 11px 字母或冲突感叹号；子目录以圆点汇总后代，冲突优先于修改，修改优先于新增，删除和忽略不向上传递。悬停及聚焦时状态向左让出行尾按钮位置。无 Git 时不画标记。
- 可改名的文件和文件夹均可拖动。目录及工作区根使用 VS Code 的落点背景色 `--vscode-list-dropBackground`。拒绝移入自身、子目录或原父目录，工作区根及其祖先不能成为拖拽源。宿主复核两个快照 ID、文件类型、链接与根目录保护，整棵子树只提交一次原生重命名，不覆盖同名项。成功后展开落点、迁移子树展开状态，并按[目录移动规则](vault-index-backlinks.md#引用自动更新)更新引用。
- 「打开的编辑器」以宿主的 `Tab.isPreview` 为准，只将临时标签的文件名显示为斜体。悬停或键盘聚焦条目时，右侧显示 22px 关闭按钮并保留文件名占位；中键与按钮共用同组标签关闭入口。文件树鼠标单击临时打开，双击或 Enter 保留；临时标签的复用和保存确认由 VS Code 处理。
- 浏览器 `workspaceFiles` 检查两个栏目独立折叠、按区隐显与中途反向、左右栏原生竖槽归零、滑块拖动、可命中分隔条和列表滚动、图标解码、明暗主题状态色、文件与目录落点、斜体和右侧关闭按钮；真实宿主通过 `view.state.paint.workspaceFiles` 断言分隔条、当前文件图标、Git 标记及临时标签可见，并验证临时标签替换、文件移动和目录移动后的引用更新。

#### 源代码管理页

- [源代码管理](editor-chrome.md)的「更改」「图表」为两个同级栏目，标题高 28px，使用区域悬浮滚条与横向分隔条。滚条与文件页共用 9px 热区和独立的 3px 拖宽边。文件行复用文件页的图标、Git 配色与 22px 行尾操作；选区数量与分组总数同处一个徽章。
- 各仓库以多行消息框和主题色分段提交按钮为主操作。并发草稿在消息框下并列列出原文和「保留这份」操作，使用警告色左边线；选择前禁用提交。图表标题行的仓库、分支均为按钮，点击后调用原生 Quick Pick；窄栏优先收短文字，保留图标和可访问名称。
- 提交图在 24px 行盒中绘制 SVG，当前提交用空心圆，其他合并提交用带圆心的圆环。本地和远程分别取 `scmGraph.historyItemRefColor` 和 `historyItemRemoteRefColor`，新支线依次取 `scmGraph.foreground1…5`，旧宿主回退主题图表色。方向箭头只在连续传入或传出段的首行显示。未推送段与上游断开，远程节点配同色云图标徽章（11px 字号、999px 圆角）。
- 空提交框高 28px，提示文字与输入面占同一个网格，使用占位文字色和单行省略，不占用鼠标命中区域。草稿随栏宽自动折行和调高，最高 108px，超出后纵向滚动。
- 提交摘要保留单行。悬停或键盘聚焦显示可移入的提交信息浮层，沿用 §3 悬停弹窗的 8px 圆角、9000 层和几何避让，取 editorHoverWidget 主题色。优先放在左栏右侧，窄窗改在行上方或下方，超高内部滚动。滚动后为新行重新计时。
- 单击提交行展开或收起文件列表，窄窗同时收起挡住侧栏的浮层。图线穿过展开区，汇合后每列只续一条与下一行同色的线，传出断口不续线。文件名、目录和状态沿用更改区的样式。
- 浮层首行显示作者和时间，正文用紧凑 Markdown 排版，底部为可用的统计、分支与提交操作。行内代码用 3px 圆角，长代码块用 6px 圆角并折行。网页链接使用主题链接色，悬停提示展示引用文字、标题和网址。哈希用 12px 等宽说明文字，过长时尾部省略；紧随其后的 22px 复制按钮常显，沿用 16px 线性图标、6px 圆角与内焦点环。哈希和按钮各自使用统一悬停提示。
- 浏览器 `workspaceFiles` 覆盖输入焦点、Ctrl+Enter、批量选择、图线、窄栏工具、提交浮层的移入和滚动、哈希悬停与复制；宿主在 `view.state.paint.workspaceFiles` 核验选中页签、变更角标、文件行、提交行、浮层行内代码与复制按钮，以及单击展开的历史文件行。

### 3.2 编辑器预览地图

- 贴正文右边的直角导航轨，不叠浮层、不用阴影。底色取 VS Code minimap/editor 背景，贴左分隔线取面板边线；宽度由设置与 `--vsidian-minimap-width` 承担。正文至少留下 260px，空间不足时整条让位。
- 左缘缩放条复用侧栏的 2px 主题强调线与向内焦点环；不占正文。视口滑块是直角淡底，主题滚动条色经混合弱化，悬停/拖动提高对比，走 `--vsidian-minimap-slider-*`；不弹章名或行号。
- Live 的 Git 变更条沿用正文装订线的 3px 直条和六个 Git 主题色，未暂存实心、已暂存斜纹，同位时左实右斜。删除向行内取 1px，贴顶沿或底沿。透明画布贴地图左缘，强制颜色下保留主题配色与纹理，不占布局、不接管指针或焦点。分隔条的悬停强调线仍在上层。
- 右侧 9px 竖轨保留挂载，按 §1.7 跟随正文区域隐显，沿用滚动条主题色，滑块采用既有 `999px` pill 档位形成上下圆角，聚焦环向内；上下各有 12px 高三角箭头按钮（主题滚条色、边界降低透明度、原生 button 键盘语义与统一 `data-tooltip`）。地图关闭或窄窗时保留 9px 滚条，主正文竖条始终让位，嵌套滚条与横条保持独立。地图背景与边线分别由 `--vsidian-minimap-background`、`--vsidian-minimap-border` 承载，左边线不占画布。调宽时字形宽高一起缩放，视口滑块跟随地图行距，不改变右竖轨的滚动比例。标题缩略墨迹同正文标题色，其他墨迹与块底均由主题色混合。
- 强制颜色下，滚条轨道和箭头底色使用系统 `Canvas`，滑块和箭头使用 `CanvasText`。悬停、拖动和键盘焦点使用 `Highlight`，禁用态使用 `GrayText`。
- 富块在原地图 Canvas 内绘制正文 DOM 快照，无新增卡片档位和交互控件。按正文比例占高，沿用主题、1:1 调宽和折叠语义；查找及光标边条画在快照上层。
- `minimap` 浏览器套件核对真实 Canvas 墨迹、明暗色差、查找与光标记号、滑块显隐和悬停计算色，并在按住分隔条调宽时对比单行墨迹的宽高与视口滑块高度。宿主同一呈现经 `view.state.paint.minimap` 采样。行为见[预览地图](editor-chrome.md)。

## 4. 新增 UI 三步接入清单

1. **定形态**：对照 §1 基元与 §2/§3 模式选定档位与结构；没有合型的新元素，先在本文档登记（模式表加行/小节补写）再实现——评审拦「未登记的新形态」。
2. **实现**：主题变量优先（禁硬编码色值）；用户可见文字一律 i18n（`t()`，双语 parity）；图标走注册表/生图管线；明暗两主题可随变量自适应。
3. **钉住**：呈现类变更至少一条断言落绘制层（可见性/几何/计算色/墨迹，非 DOM 存在性）；关键 CSS 规则由契约测试钉住；涉及公开契约条目时走 [style-contract 技能](../../.agents/skills/style-contract/SKILL.md)流程；CHANGELOG 登记用户可见变化。

## 5. 已知不一致（统一候选——未经拍板不擅改）

以下为**现状如实记录**的档位偏离；统一属用户可见变更，需单独立项拍板后同时改本目录与实现：

- 菜单族圆角三档并存：右键/大纲/子菜单/快速操作标题菜单 5px、反链排序菜单 4px、tooltip 与联想浮层 6px——「菜单」意象未收敛到单档。
- 输入控件两档：搜索框 8px（卡片感）vs select/text 2px（VSCode 原生控件向）——语义上有别，是否统一待定。
- 附加组件页「官方组件 / 第三方组件」列表组头仍是旧形态（标题悬卡片外、无图标，`addonSettingsSection.ts` 状态列表渲染处）——与 §2.2 标准形态不符，2026-10-12 已报，待修复与图标拍板（bare 装配后其组卡片已直挂页面层，剩组头形态待整改）。bare 过渡态事实：该 h3 与组件自定义设置页挂载区 h4（`renderAddonPageMount`）仍带组标题类负边距，bare 容器无横向 padding 吸收，分隔线两侧各外溢约 20px（落在主区 padding 内，无裁剪）——两者一并归入该整改票，不做临时覆写（会把标题文字移离列缘，预支待拍板的形态决策）。

## 6. 维护纪律

- 本文档是 UI 元素形态的**单一事实源**；CSS 实现与本文档不一致时，以「CSS 实现 + 契约测试」为准，随即修正本文档——不许只改文档不改实现，也不许改实现不更新文档。
- 修改既有元素的取值即修改规范：同步 §1 档位表与对应模式小节、同步/新增绘制层断言、涉及公开契约走 style-contract 技能、用户可见变化进 CHANGELOG。
- 新增元素先登记后实现；删除/退役元素时从本文档移除并注明去向（公开契约条目的弃用另走 style-contract 弃用流程，不受本条管辖）。
