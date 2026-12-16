# 人工验证清单（MVP 收尾交付）

状态：2026-09-24，工单 #15 汇编。本清单收录**自动化测试无法替代的人工验证项**——真实 IME 候选窗、物理键盘手感、真实远程宿主与真实浏览器等。每项给出步骤与预期结果；执行时逐项勾选记录，未执行项保持「待验证」状态。

> 边界申明：**代理自检不等于用户验收**。本联合分支开发态与 VSIX 安装态共用同一套真实宿主集成用例（2026-10 起 244 项；验证矩阵自 #255 起钉在承诺下界 1.82.3）；性能实测见[性能档位汇总](../perf/2026-09-mvp-performance-summary.md)。下列人工场景仍需逐项记录实际结果。

## 当前执行记录

2026-12-16 Callout 类型来源（#871，待人工验收）：启用两个都登记 `review` 的组件。在该提示块正文右键，经「Callout 类型 → 选择类型来源…」直达「显示」末行；也可搜索标识、中文名或组件名。展开来源列表查看两套预览，按 Esc 取消，再选择另一组件。核对已打开的正文与菜单同步换色、图标切换且笔记未修改。停用所选组件，冲突组应消失；重启并重新启用后应恢复原选择。

2026-12-16 联想控件（#873，待人工验收）：启用输入样例，在嵌入正文输入 `@` 后用中文输入法在搜索框里选“求和”，定稿前 Enter 不插入候选。切到“数学”并展开预览，按两次 Esc，确认先收起预览再回到嵌入原位置，正文仅有 `@`。窄窗中再次打开并用方向键选到末项，确认后检查只改嵌入目标。

2026-12-16 联想正文临时预览（#876，待人工验收）：在装有[示例组件](../../test/fixtures/addon-v02/addon/suggestionPreview.ts)的实时预览中输入 `%%pva`，用方向键浏览类型图标、颜色和待插入文字。保存、导出时仍为 `%%pva`；按 Esc、切模式或停用组件后预览消失。重新唤起并确认，撤销一次回到输入字段。

2026-12-16 Callout 类型菜单（#866，待人工验收）：在含 `> [!rv]- 检查标题` 和正文的笔记中，按下方示例登记 `review`。从标题右键和「插入 → Callout」检查两处都勾选同一规范项，切换明暗主题或 CSS 后图标和色样跟随正文。用方向键进入类型页，停用组件后焦点应留在当前菜单；改类型保留折叠符、标题和正文，一次撤销恢复。

2026-12-16 双链文件联想（#874，待人工验收）：在正文与引用内部 Live 用中文输入法编辑普通、嵌入双链。选词期间列表不按拼音刷新，定稿后再筛选。分别选择最短、相对、绝对三档路径，检查同名目录区分、默认别名、手写别名和表格竖线；撤销长路径后继续编辑，不丢焦点或输入。

2026-12-16 多阶段联想（#870，待人工验收）：使用[符号消费夹具](../../test/fixtures/addon-v02/addon/suggestionSymbols.ts)在慢查询期间改词、切换分组或按 Esc，核对旧结果不再绘制。连续插入两项，检查面板位置、光标和逐笔撤销；命令只作用于实际编辑的视图。

2026-12-16 触发条件（#869，待人工验收）：加载输入行为样例，在主文与可编辑嵌入的 `$x$` 内外分别按 Ctrl+Alt+M。只有公式内部应出现 α、β，普通键入和通用键不应打开它。把专用键和「唤起输入联想」分别改绑、清空和恢复默认；在 `:sm` 中用通用键重新打开表情列表。检查中文输入法候选期按键仍由输入法接收，确认后只改焦点所在笔记。

2026-12-16 Callout 类型登记（#862，待人工验收）：用[示例组件](../addons/guide/renderers-and-themes.md#登记-callout-类型)打开含 `> [!Review] 审阅` 和 `> [!rv]` 的笔记。在实时预览和阅读模式分别停用、恢复组件；检查勾选图标与类型色恢复、CSS 片段仍能覆盖，笔记保持未修改。

2026-12-16 输入联想（#865，待人工验收）：加载输入行为样例，在主正文和可编辑嵌入中分别输入 `:sm`，明暗主题下查看图标、分组、匹配标记及当前选项。用方向键切换后按 Tab、单击其他候选、按 Esc 取消，确认输入焦点留在原编辑器、撤销只恢复本次输入字段。停用样例后浮层应消失。

2026-12-16 引用与 PDF 中的 Callout（#867，待人工验收）：在 A 中嵌入并悬停预览含 `> [!rv]- 审阅` 和折叠正文的 B。分别以实时预览和阅读模式停用、恢复组件，关闭后重开浮窗，确认颜色和图标随来源更新、A 未修改。导出 A，准备完毕后停用组件：本轮 PDF 仍显示原配色和图标，B 的正文完整展开；刷新预览后才按新来源显示。

2026-12-14 左侧栏图标（待人工验收）：分别启用给 `img` 和 `#app img` 加圆角和阴影的 CSS 片段，检查「打开的编辑器」、文件树和源代码管理中的文件图标，以及展开和收起的文件夹图标。普通行和选中行都应透出行底色，图标没有额外包边，正文图片仍显示相框。

2026-12-13 表格输入法（待人工验收）：启用把两个间隔号转换为行内代码的输入规则，在省略首尾管道的全空行末格连续定稿两次 `·`，检查第一次补齐边界，第二次完成转换。再选中单格内的文字，用输入法定稿可触发修饰的字符，检查只执行一次，撤销能按规则恢复。

2026-12-13 脚注（待人工验收）：按[脚注示例](../features.md#脚注)在明暗主题下悬停三个编号，确认显示对应内容；在第二处引用和定义之间插入长文，分别在双视图跳转、返回第二处。用方向键进入行内注释并用中文输入法修改；在正文输入 `[^` 试选已有项及新建，检查表格内只有已有项。删除一处重复引用应保留定义，删除最后一处再撤销应恢复引用和定义。

2026-12-13 区域滚条与栏目（待人工验收）：在长文件树、多个标签和长大纲下，快速往返正文与两侧栏；确认滚条和对应栏目操作从当前透明度反向，内容不跳动，滑块拖出区域仍能滚动。分别折叠两个栏目、切换笔记再展开，用 Tab 访问隐藏操作和竖条。分屏打开临时笔记，确认组内保存和关闭不影响另一组，取消关闭能保留修改。检查减弱动态效果、设置页和阅读模式横条。

2026-12-13 文件侧栏图标、Git 与目录移动（待人工验收）：本地与 Remote SSH 分别打开样本仓库，关闭正文 Git 提示，检查两处列表里的 Markdown、JSON、图片、PDF 和 Excalidraw 图标。修改、暂存、提交及还原文件，确认变更颜色和折叠目录圆点跟随更新，切换明暗主题，悬停操作不遮住标记。把包含互链和图片的目录拖深一级，核对目录外的双链、图片路径和目录内笔记的上行链接，短名仍有效时保持原文。试拖回、同名目标、拖入自身或子目录、按 Esc 取消，确认不会覆盖。

PDF 组件图形（[#808](https://github.com/ONEGAYI/vsidian/issues/808)，待人工验收）：用实际组件在 A 与嵌入的 B 各放一个同名相对资源围栏，分别改成有明显差别的图。两篇不保存，核对全文、严格多选区、批量和 B 在 A 前的合并输出。打开预览不应请求新权限；正式输出只选 A 时，B 的源码、位置和原因可见。批量选「继续导出全部」，核对每份含 B 的输出路径下都有 B 的警告，汇总计数一致。撤销持久授权，确认已显示的页面随即清空，重新挂载不重现。切换主题、取消、撤权后重新导出，不能提交旧图。Remote SSH 用同版本主包与本机 PDF 执行端，核对远端读图及工具路径、本机输出目录与实际文件。参照[本机实物记录](addon-rendering-services.md#65-pdf-中的组件图形v18808)。

图表复制（[#805](https://github.com/ONEGAYI/vsidian/issues/805)，待人工验收）：在同页放 Mermaid 和支持 SVG 的组件图表。实时预览时逐图右键，将「复制图片」粘贴到绘图软件，将「复制 SVG 源码」和「复制源码」分别粘贴到文本编辑器，确认得到完整 SVG 和围栏内原文。两种视图下打开嵌入笔记里的图表弹窗，放大后复制应仍取整张图；刷新后应取新图。另存 SVG 和 PNG 并打开检查。再试无 SVG 能力和渲染错误的块，检查只保留原复制源码项；剪贴板拒绝写入时应看到失败提示。安装版与 SSH 窗口分别核对。

图形输出预检（[#806](https://github.com/ONEGAYI/vsidian/issues/806)，待人工验收）：用[选择加入预检](../addons/guide/exports-paste-and-refs.md#围栏输出前集中确认权限)的组件，让 A、B 引用同一越界文件，B 出现两次，另加一张需执行工具的图。确认来源、目标、使用方和执行机与实际一致，读取和执行分列，所有项默认未选。仅选 A 后继续，B 两处均保留源码和位置警告，其他图不被阻断。再试空选继续、Esc 取消、转换中撤销已有权限；检查没有逐图确认或把本次选择带入下次任务。用长路径、同名文件、窄窗、中英文和 SSH 窗口复核。目录 Markdown 实物与 PDF 实物另按各自清单验收。

组件围栏别名（[#800](https://github.com/ONEGAYI/vsidian/issues/800)，待人工验收）：使用[别名接口](../addons/guide/renderers-and-themes.md#热更新围栏别名)的组件，在 A 写主标记、B 写混合大小写的别名，让 A 嵌入 B。两种视图下增删别名，核对 B 在源码与图形之间切换，A 的渲染器首选和内置 Mermaid 不变。再试悬停 B、打开和刷新图表弹窗，停用后不应保留旧图或不可用的按钮。重新启用并重开笔记，核对首选和源码原拼写。

围栏依赖（[#804](https://github.com/ONEGAYI/vsidian/issues/804)，待人工验收）：用[订阅接口](../addons/guide/renderers-and-themes.md#订阅文件变化与隔离缓存)在本机和 Remote SSH 打开引用同名数据的 A、B。只改 B 的数据，核对屏外和编辑中的图不会提前重绘，回到视口或离开源码态后显示新数据。试断连重连和临时取消文件读取权限，核对不可访问不会报成已删除。关闭再打开笔记、切换执行主机或撤销持久授权，检查不会串用缓存或回显旧图。

受控执行（[#802](https://github.com/ONEGAYI/vsidian/issues/802)，待人工验收）：在提供[执行入口](../addons/guide/tools-and-resources.md#按来源运行已登记的程序)的组件里分别打开已保存的单文件、工作区内笔记和 A 嵌入的 B。先只授予读取权，确认不会执行。用鼠标和确认键申请，核对执行机、实际笔记、程序原路径和真实位置、安装范围，对含重复步骤的多程序任务核对只出现一次确认，列出所有且仅缺权的程序。分别试取消、仅本次、单篇、目录和工作区，再单独撤销一个程序，重试只询问这一项。单文件不应出现工作区选项。运行中从「设置 → 权限管理」撤销，核对进程退出、临时副本清除、无旧图回填；在受限窗口和另一台机器不得沿用。另验中英文确认框和屏幕阅读器。

Remote SSH 执行（[#803](https://github.com/ONEGAYI/vsidian/issues/803)，[本机回环已自动验证](../research/renderer-ssh-v13.md)，异机待人工验收）：在已授权的测试机上打开同一份笔记，确认本机许可无效、工具和临时目录属于远端。运行中切走标签 9 秒，确认不会误取消；另起一轮，在程序运行时断开测试链路超过 8 秒，检查旧图撤下，重连后按当前来源和最新数据重绘。分别试撤权和停用组件，确认远端临时目录清除、无旧图回填。

组件围栏引用（[#796](https://github.com/ONEGAYI/vsidian/issues/796)，待人工验收）：安装使用[来源接口](../addons/guide/renderers-and-themes.md#从围栏所在的笔记读取文件)的两个组件，在本机和 Remote SSH 各用 A 引用 B。让两组件和内置图片都引用同一个越界文件。确认悬停、预览和刷新不主动弹窗；在 B 内用鼠标和键盘申请，确认框应列出该组件、执行机、B 与实际文件及目录。依次试取消、仅本次和记住文件，核对另一个组件和图片没有获得许可。打开 B 的图表弹窗后从「权限管理」撤销，核对旧图消失且重新打开仍需申请。

权限管理（[#795](https://github.com/ONEGAYI/vsidian/issues/795)，待人工验收）：A、B 引用同一张越界图片并让 A 嵌入 B。只为 B 记住该文件，A 仍需授权。点「管理权限」，核对执行宿主、使用方、原始笔记和读取目标。取消扩大来源时 A 仍无权；确认「来源目录及子目录」后，两处均可读，但同目录另一张图仍须单独允许。工作区外笔记无工作区选项。分栏打开设置和图片弹窗，撤销后检查两篇笔记、弹窗及重开结果。中英文、窄窗、键盘各试一次。加载旧版逐程序记录，在组头按使用方筛选。核对同一来源、范围与使用方下的多个程序只显示一组；扩大时列全路径且只确认一次。分别试单项和整组撤销，核对另一使用方、另一笔记和文件访问记录不受影响。另在本地与两个 SSH 宿主检查授权不迁移。

越界相对图片（[#794](https://github.com/ONEGAYI/vsidian/issues/794)，待人工验收）：单独打开 `notes/A.md`，写入 `![](../pics/a.png)`、`![[../pics/b.png]]` 及同源原生 HTML 图片。两种视图下，Markdown 图片都应显示文件名、原因与「允许访问」，不主动弹窗。核对确认框中的宿主、笔记、文件和目录；取消后仍可申请。「仅本次」不跨重开；「始终允许此文件」不放行另一张；允许目录后同目录图片恢复，HTML 仍按原规则。另在 A 嵌入 B、悬停 B 以及 Remote SSH 下核对来源、宿主和授权隔离。用明暗主题、窄窗和键盘检查按钮可达、换行和焦点，无笔记改写。

组件设置跳转（#792，待人工验收）：在带跳转入口的组件中，从编辑器打开已登记的设置行和分组。分别试设置页未开、后台隐藏、正在搜索和已开同一组件。检查落点展开、滚动和唯一描边，底部轻提示不遮住末行。慢装载期间再次跳转应只处理最新目标；切到另一组件或关闭面板后，不应看到旧提示。返回编辑器，确认没有残留气泡；中英文各试一次。

附加组件运行资源（#797，待人工验收）：用[运行资源样例](../addons/guide/tools-and-resources.md#运行资源管理与读取)的管理入口，在本机及 Remote SSH 各核对一次。切换中英文后检查选择目录、ZIP 导入导出和移除确认框的宿主与组件身份。将单包、整包复制到断网机，重新登记相同清单后导入，确认版本可切换、原机路径与授权没有迁移；取消移除保留副本，确认后只删除指定版本。

自绘设置控件（#799，待人工验收）：用[组合控件](../addons/guide/settings-and-ui.md#组合自绘设置控件)配置带下载源的组件。关闭渲染，用键盘展开、预下载、取消并重试，确认不自动开启。切换版本、打开文件夹，核对本机与 Remote SSH 的实际目录；移除确认期间关闭该页，不应继续删除。用中英文、明暗主题、窄窗和屏幕阅读器检查开关、状态及操作名，点「管理权限」核对首条高亮属于本组件。

系统工具（#801，待人工验收）：在本机和两个 SSH 主机分别打开[工具配置](../addons/guide/tools-and-resources.md#系统工具路径配置)，核对程序行和弹窗的主机名、保存路径与「打开目录」实际位置。手填同名程序的完整路径，试自动识别、还原、Esc 和保存；切换工作区后重开，原路径应保留且不跨主机。更换程序后重新检测，不得自动切换或执行。用屏幕阅读器核对每个候选、保存失败提示及焦点返回。

Jieba 在线资源（#791，待人工验收）：在「设置 → 中文分词」选择 jieba，确认仅切换引擎不会下载。点「下载」，在 VS Code 进度通知取消，检查未安装时仍能用内置分词；再下载成功，点「打开资源目录」核对 `jieba-wasm/2.4.0` 中的 JS 与 WASM 两个文件。已有安装后改用空的自定义地址，确认提示保留原资源而非回退，重启后无需重下。Remote SSH 下另核对下载、目录位置与取消均在对应远端生效。

Jieba 存量迁移（#798，待人工验收）：用独立用户目录从已安装 jieba 的旧版升级，断网打开中文笔记，确认按词移动正常，设置中的下载源、自定义地址和本地路径保留。点「打开资源目录」，核对文件管理器显示当前版本。用备份目录或对应版本的 npm `.tgz` 离线安装；确认移除弹窗列出正确主机和版本，取消保留资源，确认后回退内置分词。保持笔记打开，将备份的两个文件复制回原版本目录，确认资源齐全后自动恢复。Remote SSH 下另核对路径、提示和移除范围均属于远端。

设置页「显示」分页（#780，待人工验收）：在 VS Code 打开 Vsidian 设置，确认「显示」紧跟「编辑器」，三组卡片和四枚图标在常用明暗及高对比度主题下清晰可辨。搜索「预览地图宽度」和「从搜索打开时提示定位」，点选后应分别定位到「显示」和「常规」。滚动「显示」页后关闭再打开设置，检查页签与滚动位置恢复；切换界面语言，确认新页标题、说明和组标题更新。

常驻预览滚条（待真实宿主/Windows 人工验收）：Live/Reading 分别打开和关闭地图、两开关交错后切模式、收窄再恢复窗口；始终只有自绘滚条。上下箭头点击按行滚动，文首/文末无越界，圆角滑块上下端清晰。切换 Windows 的浅色、深色对比度主题，确认滑块、箭头、禁用态和键盘焦点轮廓均清晰。分别在地图开/关时滚轮、拖滑块和点击轨道到文末，检查正文焦点、光标及末尾可达性；用 Tab 聚焦后试 Enter/Space、方向键和 Home/End。检查超宽正文横条、嵌入笔记/代码卡/设置页滚动未被误隐藏。Linux Chromium 151 的生产控制器+真实宿主 CSS 回归已覆盖这些代理场景；真实 VS Code GUI 在云环境因 Unix socket `EPERM` 未完成 custom-editor 入口验收，未有 Windows 宿主结论。

预览地图 Phase 1（待人工验收）：在两编辑器组打开长笔记并进入设置页「显示 → 版面与预览地图」。确认「实时预览显示预览地图」与「阅读模式显示预览地图」可分别控制对应模式下的显隐，单关其一时宽度滑块仍可用，两项都关时灰化。在 Live 与阅读模式试地图点击、滑块与竖轨拖动、触控板连续滚动，核对点中行在视口居中且文档不变。双击分隔条回到 100px，保持正文滚动位置不变，向左拖到 200px。松手前，同一行墨迹宽、高和视口滑块应一起变大，字形不扁；松手后点击地图同一行，仍应居中。确认另一组与设置页同步，再试方向键、双击复位和重开回显。展开大纲并缩窄编辑器组，确认地图缩略图让位而 9px 自绘滚条常驻，原生竖条不出现，横条不受影响；恢复宽度后地图重现。在明暗和自用主题下检查字形、查找与光标标记、标题及 Callout 折叠同步，以及查找/选词控件不盖地图。亲测命令面板与自定义快捷键分别在 Live 和阅读模式下切换（只翻转当前模式开关），不应新增顶栏按钮。

预览地图 Git 变更条（待人工验收）。在 Git 仓库打开已跟踪的长笔记，开启实时预览地图与「显示行级 Git 变更提示」，关闭普通行号。分别新增、修改、删除首尾行，暂存后继续编辑。核对地图最左侧颜色、纹理和位置，折叠标题、滚动、加载图片、拖动色条处调宽后再看。切文档、切阅读模式、收窄窗口或关闭任一开关时应清掉旧标记。明暗和高对比度主题下检查正文宽度、光标与查找墨迹、点击、拖动和原滚条。

预览地图富块映射（待人工复验）：打开同时含流程图、分式、图片、表格、代码块和折叠 Callout 的笔记。正文与地图中的图形、公式和卡片应一致，不应看见用作语法的围栏或 TeX 源码；展开 Callout 后地图占高同步变化。在高图的上、下部各点击一次，核对居中位置确实不同。拖至 200px 看横纵同比例放大；换亮／暗主题及 CSS 片段后观察图形配色重捕。

实时预览表格回退警告（待人工验收）：开启行号，在两列表格的任一数据格写入 `[[目标|别名]]`。只有该行的行号应标黄；悬停提示应报告实际 3 列、预期 2 列，并建议写 `\|`。改为 `[[目标\|别名]]` 后，色块和气泡消失，网格恢复。在常用的明暗主题下检查数字可读，长行折行不应扩大色块或挤动正文。

`md` 代码块浅渲染（待人工验收）：在同一围栏里写粗斜体、`==高亮==`、任务列表和带续行的引用。在常用主题和自用 CSS 片段下切换实时预览／阅读；光标进入或离开时应一直看清标记、文字样式和引用底色。点复制并粘贴到纯文本编辑器核对原文；关闭「语法高亮」，样式应退回普通源码。

阅读模式冻结表头（待人工验收）：在 VS Code 打开含多行 Markdown 表格的笔记，纵向滚到表格中段，再滚过表尾。表头应先贴顶、再随表尾离开；切到「保持单行」并拖动底栏，核对表头与表体对列。在表格中段关闭、再开启「阅读模式冻结表头」，两次都应立即生效。用当前主题或自用 CSS 片段检查表头对比度，并用真实鼠标从引用块内的冻结表头拖选至表体。

2026-11-28 左侧栏尺寸、拖放和标签操作（待人工验收）：用样本工作区拖纵条与横条，确认只影响左栏宽度和两列表的空间分配；切换笔记、重载窗口后保留，再双击复位。把临时样本拖入子目录，再拖回工作区根；试同名落点和按 Esc 取消。连续单击两个文件验证临时标签复用，双击保留后再打开别的文件；悬停确认叉号在行尾，用叉号和中键分别关闭。对有未保存修改的夹具关闭后在 VS Code 确认框里选择取消，验证修改保留。

2026-11-28 文件树右键菜单（待人工验收）：在实时预览和阅读两态右键工作区根、目录与普通文件，核对各自的菜单项；窄窗口靠边打开时菜单仍在视口内。用 `Shift+F10` 打开焦点条目的菜单、用方向键选择并以 Esc 关闭，确认焦点回到原条目。用临时目录验证「新建文件夹」落在所点目录下，原生资源管理器菜单不变。

2026-11-28 文件侧栏 Ctrl 悬停（[#330](https://github.com/ONEGAYI/vsidian/issues/330)，待人工验收）：分别在文件树和「已打开」上试先按键再悬停、先悬停再按键，松手移入卡片滚动和复制。确认正文或当前标签不切换、浮窗不能编辑、目录和「…」不触发。另在 Remote SSH 窗口预览未打开的文件及另一个工作区根的图片／PDF，并确认点击卡片标题栏的打开按钮才切到目标。

2026-11-28 左侧文件栏工具按钮（待人工验收）：展开多层目录，从栏外新建或改名一个临时文件，点「刷新文件树」，确认展开状态保留且文件列表更新。点「折叠所有文件夹」，确认工作区根目录及「已打开」区域保留，重新展开父目录时其下的文件夹仍为收起态。

2026-11-28 左侧文件栏远端管理（待人工验收）：在 Remote SSH 工作区通过目录的「…」新建临时文件，确认文件可打开、可改名，文件和目录的管理选单都没有回收站操作。

2026-11-27 编辑器左侧文件栏（待人工验收）：在开发宿主打开有子目录的工作区，点 Vsidian 工具栏最左侧按钮，同时展开右侧大纲栏；切换实时预览和阅读，确认两栏独立开合。展开子目录并打开笔记，再从「已打开」切回。使用临时文件验证栏头新建、目录行「…」内新建、重命名、取消移到回收站及确认后从回收站恢复；重开工作区验证左栏开合回显。窄编辑器组中确认顶栏按钮仍可用，VS Code 原生资源管理器保持原状。

导出设置（Phase 2A，待人工验收）：从 PDF 模态的「打开设置」进入「导出」页，在明暗主题下确认侧栏保留纸张箭头，通用 Markdown 与 PDF 两组依次显示 `MD`、`PDF` 文件图标，图标与标题对齐。把两个图形开关都关闭，再分别只开启一项，检查格式和主题是否灰化、恢复且保留选值。重开设置页核对持久值；若改动 PDF 的默认纸张，再重开模态确认预选值。

目录 Markdown 预检（[#807](https://github.com/ONEGAYI/vsidian/issues/807)，待人工验收）：用[同名资源样例](addon-rendering-services.md#64-通用-markdown-目录导出v17807)导出工作区和文件夹。关闭「转换嵌入图稿和组件图形代码块」时不询问组件权限；开启后分别按 Esc、只选 A、全选，核对目标、源码、逐处警告与实际图片。切换 SVG／PNG 与深浅配色；单篇始终保留围栏，Mermaid 开关独立。Remote SSH 在远端复验来源、转换及保存位置。

通用 Markdown 整体导出（Phase 2B，待联合宿主验收）：使用同一主 VSIX 在本机和 Linux Remote SSH 打开包含子目录、附件、带别名的 Excalidraw 嵌入及 Mermaid 围栏的隔离库。在编辑器顶栏打开「导出」，按 `End` 到达文件夹项并触发，确认源文件夹选择框默认定位到当前活动工作区。检查单篇无图稿 JSON，工作区与两个文件夹右键入口选择正确范围；空目录直接落位、非空目录经确认新建子目录、同名拒绝。分别验证取消和未保存修改提示，确认原始文件没有变化。启用兼容图稿组件和 Mermaid，检查 SVG／PNG 能独立打开、旧同位图片没有覆盖新图、渲染页不抢焦且结束即关闭；移除组件后检查干净链接及日志。Remote SSH 另确认只接受远端目标。

2026-11-25 Live 代码块行号（待人工验收）：开启代码块行号，从第一行代码拖选到第四行。中间各行的代码应有高亮，左侧卡内行号保持原色；复制后粘贴仍是原选区的代码。`codeCardChrome` 检查选中前后的行号区域像素。

2026-11-18 README 首屏居中（待人工验收）：在扩展开发宿主打开仓库的 `README.md`。把光标移出首尾的 `<div>` 标签，确认实时预览中的图标、标题、徽章和导航居中，后面的正文保持原对齐；切到阅读模式，确认首尾标签不露出。切回实时预览后，光标进入任一标签时只显示命中的标签，内部标题和段落仍可直接编辑。

2026-11-18 网页摘要卡片（待人工验收）：在「文件与链接 → 引用视图」开启外链预览和「显示外链卡片封面」，重新打开设置确认回显。用一个带站点图标和配图的网页、一个无配图网页，分别检查亮／暗主题下顶栏、封面、标题、摘要的层级。悬停站点图标或域名，完整链接才出现，查询参数和锚点均保留。关闭封面后，卡片仍保留图标和文字，不留图片区空白。

2026-10-28 Callout 批次 T07（#658）：类型菜单实际配色预览与逐项分隔线（实施待用户验收）：取色通道 = T01 §8 定型的隐藏探针（`src/webview/calloutMenuPreview.ts`——菜单打开时在 #app 内创建 visibility:hidden 探针，根自带双正文作用域祖先 `.markdown-preview-view` + `.markdown-source-view.mod-cm6`（别名桥常量，去 cm-s-obsidian）与文档样式身份 `data-vsidian-doc-scope`，内放 13 规范类型 `.callout` 探针元素带真实标题结构），getComputedStyle 读 `--callout-color` 原样串（标准色/三元组——菜单侧以同款双通道表达式消费，互斥语义与正文一致）、标题计算色、图标底色/mask 与 `--callout-icon`（自定义经 calloutIconMount 同一 decideCalloutIcon 解析路径）；计算值经内联变量注入 `-swatch` 预览槽——菜单 DOM 零 `.callout`/`data-callout`（不冒充正文上下文，片段布局规则无法接管菜单点击区域），探针关闭即回收（dispose 归零）。分隔线 = contextMenuDom 的 `itemSeparators` 通道（`MenuItemDescriptor` 新标记，两个 Callout 类型页父项——`insertCallout`/`calloutTypeMenu` 共用列表同形态；相邻可见项各一条**替代**组边界线，首尾无孤线、隐藏/置灰不产生重复线、role=presentation 不进键盘焦点序列；仅该两处子菜单，其他菜单仍按组边界）。刷新面：打开菜单即绘制（在 applySubmenuFlip 量宽**之前**——预览槽加宽三级面）；菜单打开期间 head 子元素增删（片段链/文档样式产物）与 body class 翻转（明暗主题）经 MutationObserver rAF 合帧重读，片段装载回报处显式 refresh（sheet 生效时机）。TDD 先红后绿：单测三处先红（calloutMenuPreview 模块缺失 4 例、itemSeparators 装配 3 例、标记钉住 1 例——`out/test/t07-red-unit.log` EXIT=1）后绿（158/158，`out/test/t07-green-unit.log`）；浏览器新增套件 `calloutMenu` 11 节全绿（预览计算色与正文 live 行/阅读容器**对拍**——不比对第二份预期色表；片段把相邻 info/todo 设同色后每对可见项恰一条分隔线；`.markdown-preview-view .callout` 三元组祖先规则与文档内 `<style>` 作用域经探针到达；菜单打开期间片段热更新与明暗主题翻转即时刷新；未知当前类型不崩；键盘导航 16 步焦点恒在 button、Enter 执行/Esc 关闭；表格置灰行预览照常；关闭归零探针、正文与其他菜单面不受影响；低高度滚动末项可达 + 分隔线 1px 实绘；窄窗口三级面左翻不越出视口；日志 `out/test/t07-browser-calloutMenu*.log`）；全量 vitest 10081 例通过（`out/test/t07-unit-full.log`）；受影响浏览器回归 calloutPlan/contextMenu/chromeContract/outlineMenu 通过（`out/test/t07-browser-regress2.log`）；compile + gen:styleguide（234 条目）+ `check:stylecontract` 八项零失败（`out/test/t07-compile6.log`、`out/test/t07-stylecontract3.log`）。styleContract context-menu 条目扩 target（-swatch 族 5 类名，token 只增）与 purpose/verification + 英文覆盖同步；ui-patterns 浮层表新增 T07 行；context-menu.md 扩展约定补第 5 条（子菜单分隔线两模式）。**本片边界（如实）**：任意内容位置或复杂 `:has()` 选择器不承诺完全复刻（规格 §7 口径，样式参考写明）；两种作用域形态并挂——片段分别给两作用域写不同色时预览取并挂命中（与 live/阅读单侧呈现可能不同，属「不承诺完全复刻」边界）；嵌入实例（引用卡片内右键）的类型菜单预览取根文档 `doc` 身份（嵌入目标自身的文档样式产物不进预览——T08 跨场景收口）；其他菜单逐项加线或着色不做。**待用户人工验收**：见 A83。代理自检不等于人工验收。
2026-10-28 Callout 批次 T08（#659）：引用实例 Callout 与 PDF 全展开——跨场景收口（实施待用户验收）：悬停浮窗与文档嵌入内的 Callout 消费同一渲染管线（T02/T03 装配天然产出，本票核实并钉契约）+ 本票接线三缺口——① 引用 Reading 折叠：`RefContentInstance.calloutFoldOverrides` 按实例持有状态源（fmExpanded 同款实例字段），`RefContentMount` 装载后派生 spans（`calloutFoldSpansCached` 全量解析 + 失效 overrides 清理 `pruneCalloutOverrides`）推 `VirtualReadingView.setCalloutFoldState`（虚拟化）或 `decorateCalloutFoldControlsIn`（无布局回退，从主文视图私有方法提取为 calloutFold 共享实现——不建第二份装饰规则）；② 图标注入：`mountRefContentBlock` 逐图标 `scheduleCalloutIconResolve`（**挂载时机坑**：虚拟化 mountBlock 建块是游离节点、onBlockMounted 先于 reorderChildren 入位，同步读 computed 拿不到片段值——Live widget 同款「入位后下一帧」时机；主文阅读侧同步调用读空值靠 syncController 全局刷新兜底，引用实例无该兜底故必须 rAF）；③ Live↔Reading 往返：embedCard 三点接线——`onCalloutFoldChanged` surface 回调（Reading 翻转→`setCalloutFolds` 推 Live StateField，灌入前按 Live doc prune）、init 推送后灌入（calloutFoldField 对全文替换显式清空，必须 handleFullSync 之后）、teardownLive 导出回实例 + `applyCalloutFoldOverrides` 重装饰（Live 在场期间 field 是状态承载）。PDF 侧：装配层无折叠消费方=强制展开为天然属性，钉契约测试防回归（`-` 三层嵌套正文在导出 DOM 全可读、零 is-collapsed/箭头、嵌入目标同形）+ `mountCalloutIcons(reading)` 图标注入接线（进 DOM 后计算值可读）。类型转换的目标路由核实为 T05 既有能力（`calloutType:` 命令带 view/embed 目标，经目标端口写回）。TDD 先红后绿：`refContentCallout.test.ts` 9 例（呈现天然绿 3 + 折叠/独立/重挂/图标红 6）、`embedLiveCallout.test.ts` 2 例（往返灌入/导出）、`pdfExportAssembly.test.ts` 增 3 例（强制展开天然绿钉契约 2 + 图标注入红 1）；全量 vitest 10084/10085（唯一失败 plainPasteInteraction 全量并发抖动、隔离复跑通过、与改动面无交集，按当时 #552 的未定性抖动口径记录；现行跟踪入口见 [#684](https://github.com/ONEGAYI/vsidian/issues/684)）。浏览器新增套件 `calloutRefEmbed`（Reading 嵌入卡呈现/默认收起 display:none 绘制层/真实点击展开/相邻同文件实例独立/零写回/Live 往返 StateField 灌入与导出/编辑器计数回基线/片段 `--callout-icon` 注入真实绘制——`:root` 设变量被类型表容器直接声明恒胜继承，须元素直接命中）+ callout 族与 embed/hover 族 11 套件回归通过（`out/test/t08-browser-*.log`）。集成：PDF T02 敏感组真宿主 PASS（fixture 增 `-` 三层嵌套样本，pdfjs 文本断言三层正文完整入版 + 整页截图视觉证据；`.vscode-test/integration-sensitive.log`）。**本片边界（如实）**：① T07 评审移交的「类型菜单预览 docScope 身份」已在本票合并 feat/callout 后补齐——openContextMenu 经 liveHtmlDocScopeOf(view.state) 把嵌入内部 Live 的目标文档身份传给取色探针（主文缺省根文档 doc；浏览器套件第六节断言探针 data-vsidian-doc-scope = B 的 scope key）。② 引用实例 Reading 态的键位折叠路由不做（浮层/卡片只读内容不接管宿主键位——ADR-0009 既有边界；键位作用于焦点 Live 实例已由 T04 落地）。③ Remote SSH 的 PDF 链路未验证（沿用 #628 既有边界）。**待用户人工验收**：见 A84。合并 T07 后最终全量 vitest 10095/10095 全过（t08-unit-final.log，code-review 复核补记——初记仅录合并前 10084/10085）。批次收尾注（终审）：①本批人工待验项除 A80–A84 外，T02/T03 的观感项以其执行记录段的 ①–⑤ 为准（历史记录不追改编号）；②发行（升版本）前按 T01 报告 §10 再核一次 Obsidian 默认主题版本漂移（当前锚定 1.14.4）；③引用实例 Reading 态的折叠键位路由不做（ADR-0009 既有边界，详见 T08 记录）。代理自检不等于人工验收。

2026-10-28 Callout 批次 T05（#656）：源文转换操作与三级类型菜单（实施待用户验收）：转换规划器纯逻辑单一事实源 `src/shared/calloutPlan.ts`（包裹/改类型/移除的精确变更集，一次操作 = 一笔 CM6 事务 = 一步宿主撤销；同类型幂等与普通正文执行「无 Callout」返回 null 零编辑）；目标解析 `liveDecorations.innermostCalloutAt`（增量树最内层命中，键位以焦点主光标、右键以命中位置定目标且不破坏选区，无选区包裹范围 = 命中行所在段落）；菜单「插入 → Callout → 类型」三级 + Live 标题右键「Callout 类型」子菜单（calloutOps 组，两入口共享同一类型列表对象——context-menu「内置最深两级」边界的唯一扩容，规格 §7 授权；callout 图标 key 备用转正，两表同步 41 枚）；「自定义…」经宿主 showInputBox 现有输入框架（`callout.typeInput.request/result` 协议 + `isValidCalloutTypeInput` 单一事实源校验，取消零编辑）；键位 `calloutInsert`/`calloutChangeType`（Live-only、默认未绑定）；顶级菜单与子菜单补视口封顶滚动（applySubmenuFlip 装配期低视口内联封顶 + 三级量宽祖先链显形修复——嵌套孙级菜单此前量宽恒 0，右缘翻转从未判定）。TDD 先红后绿：calloutPlan 单测 29 例（精确原文契约：段落/空行/跨行选区/引用列表代码前缀/嵌套最内层/显式无标题/无操作矩阵）、contextMenu 谓词矩阵与三级结构 6 例、contextMenuDom 三级 DOM/键盘 6 例、liveCallout 目标解析 8 例；浏览器新增套件 `calloutPlan` 11 节（真实三级菜单点击与键盘路径和规划器结果一致、取消菜单/输入框/点击父项零编辑、自定义输入往返、嵌套最内层、单笔出站、键盘三级导航、低高度滚动、表格置灰；日志 `out/test/t05-browser-calloutplan.log`）；集成新增 2 例（真宿主菜单路径一步撤销/重做恢复完整原文、CRLF 产物与撤销行尾保持）。**本片边界（如实）**：类型菜单逐行颜色预览与相邻分隔线归 T07；阅读态右键仍原生；菜单直接建嵌套的新操作、类型管理设置页、多光标批处理不做（规格 §12）。**待用户人工验收**：见 A82。集成证据形态如实披露：#656 LF/CRLF 两例经分片诊断复验通过（t05-integration-s4diag2.log / t05-integration-s1diag.log），同片残留 PDF T07 真浏览器与索引 #202 两项失败按当时 #552 的未定性抖动口径记录，与 Callout 改动面无交集，修复后未再跑全片确认。代理自检不等于人工验收。

2026-10-28 Callout 批次 T03（#654）：全类型、别名、富标题与嵌套组合（实施待用户验收）：注册表全量登记（`src/shared/calloutSyntax.ts`：13 规范类型 + 14 别名 + `CALLOUT_ALIAS_VARIABLE_OVERRIDES` 的 important 双面归属——帮助页归 tip 别名、CSS 变量独立 `--callout-important`，数据源 T01 取证 JSON；别名 `data-callout` 保留规范化原标识不改写源文）；CSS 全类型变量（暗 `#app`／亮 `body.vscode-light #app` 两档，quote 固定 #9e9e9e 不轮换）+ `:where()` 类型表（14 条，important 独立规则）+ 图标私有变量表 `--_vsidian-callout-icon`（13 组 Lucide 内联 SVG mask，版本锚定 lucide-static 0.462.0，图标按「同图标分组」——tip/hint/important 共 flame；question 的 `help-circle`（无前缀）与 quote 的 `quote-glyph`（内部名）按取证照录登记、造型分别以 lucide circle-help/quote 对应绘制；图标经 unpkg 取证留存 `out/test/lucide-icons/`，不入库）。TDD 先红后绿：calloutSyntax 注册表 6 例（先红 `out/test/t03-red-run1.log`，24 failed 中含目标红）、calloutCssContract 4 例、两端对拍新文件 calloutParity（F36–F44 扩展夹具 + F17/F20/F22 回归；提取器 bug 两次迭代修复后对拍主体全程零分歧——链式 lazy 行区间两端一致，手写期望按对拍结果修正）、liveCallout/readingCallout 全类型与富标题/嵌套/列表组合扩展；受影响面 5 文件 92/92 通过（`out/test/t03-green-run3.log`，EXIT=0）。全量 vitest 432 文件 9960/9960 通过（`out/test/test-unit-t03-final.log`，EXIT=0；期间 addon-api 契约门禁一次拦截——`AddonSyntaxLineKind` 签名声明文本含 JSDoc 注释、更新注释即触发 `signature-declaration-changed`，按「公开签名保持」撤销源码注释改动、历史理由更新落 developer-guide §4.8 文档侧，`out/test/addon-api-compat-t03b.log` EXIT=0）。浏览器新增套件 `calloutTypes`（27 类型值 × 明暗图标色逐值 computed 断言 + 行底渐变、图标分组 mask 异同、important 独立变量覆盖验证（tip 不连带）、三层嵌套最内层胜出、列表容器内 callout 真实点击+键入外框保留+跨行拖选坐标逐字节（T01 报告 §10 声明的编辑态缺口收口）、malformed 不误识别、callout 内表格网格行共存、阅读 27 容器+富标题粗体/链接+嵌套严格容器+普通引用保持、模式往返）通过（`out/test/browser-calloutTypes-run10.log`，EXIT=0，报告 run-CQ2tDF）；`calloutPaint` 回归通过（pencil mask 换 0.462 path 不破坏形态断言，`out/test/browser-calloutPaint-t03.log`）。compile 全链、`gen:styleguide`（234 条目）与 `check:stylecontract` 八项零失败（`out/test/compile-t03.log`、`out/test/gen-styleguide-t03.log`、`out/test/check-stylecontract-t03.log`）。styleContract 三条目（callout / var-callout-color / limit-callout）与英文覆盖同步更新。**本片边界（如实）**：折叠箭头与状态机（`+/-` 仍仅解析）归 T04、源文转换与类型菜单归 T05、`--callout-icon` 公开自定义与 `--callout-blend-mode` 归 T06、悬停/嵌入/PDF 跨场景归 T08；Live 行级形态上下内边距与跨行严格容器选择器边界沿 T02 口径不变。**待用户人工验收**：① 全类型明暗底色与图标观感（27 个类型值在 VSCode 真实主题下的对比度、与 Obsidian 对比）；② 列表内 callout 与多层嵌套的真实 IME/物理鼠标手感（组合输入、拖选、标题行显形）；③ 富标题行内格式（粗体/链接）两模式观感与链接点击；④ `--callout-important` 与 `--callout-tip` 分别定制的生效验证。callout 容器内图片（弹窗/缩放手柄）、公式与文档嵌入的交互未自动化验证（容器改形层管线无条件复用、风险低，表格/代码/嵌入类名共存已断言），归人工验收⑤与 T08 跨场景收口核对。代理自检不等于人工验收。

2026-10-28 Callout 批次 T02：note 与未知类型双模式最小路径（实施待用户验收）：`> [!note]` 在 Live（行级形态，T01 路线 A）与阅读（div.callout 真实容器家族）呈现底色、外框、图标与标题；识别器两端共用（`src/shared/calloutSyntax.ts` 单一事实源，形态与 T01 对拍 35 夹具同例；未知类型回落 note 外观、原标识进 data-callout；无显式标题按源文派生默认标题不写回）。TDD 先红后绿：calloutSyntax（11 例）、liveCallout（16 例：行级类/data-callout 最内层胜出/标记显隐端点语义/增量身份翻转扩展与全量对拍）、readingCallout（17 例：容器结构/源锚点与任务锚点保持/伪标记不升级）、calloutCssContract（10 例）四个新测试文件首跑均红后转绿。全量 vitest 9922 例（首轮 4 例失败均为构建产物陈旧——i18nBundleBytes 检查旧产物字典形态；日志 `out/test/unit-full-t02.log` 保留，`npm run compile` 重建产物后受影响面复验 9 文件 107 例通过、退出码 0：`out/test/compile-t02-reeval.log`（首轮定向复验记录曾误指产物日志 `compile-t02.log`，code-review 复核后重跑留痕））。浏览器新增套件 `calloutPaint` 通过（真实键入外框保留、标记显隐与恢复、跨行拖选坐标逐字节、明暗主题双通道 computed 底色、片段三元组覆盖 --callout-color、普通引用紫条与代码内伪 `[!note]` 不回归、阅读容器结构与模式往返：`out/test/browser-calloutPaint.log`，EXIT=0）；引用族回归 `quoteBarPaint`、`blockquoteTablePaint` 通过（`out/test/browser-quoteBar-regress.log`、`out/test/browser-blockquoteTable-regress.log`）。style-contract：`limit-callout` 条目转本片能力说明（保留历史 id，specification §8.2 口径）、新增 `callout` / `var-callout-color` 条目（NATURAL_DIRECT——主名即 Obsidian 原名）与英文覆盖、指南重生成 234 条目、`check:stylecontract` 八项全过（`out/test/stylecontract-t02-check.log`）。**本片边界（如实）**：全部内置类型与别名、折叠箭头与状态机（`[!note]+/-` 当前仅解析，不显示箭头不折叠正文）、富标题、嵌套视觉精修、CSS 图标定制（--callout-icon）归 T03–T06；Live 行级形态下跨行严格父子容器选择器（`.callout > .callout-content`）不可达为既知边界（仅阅读侧承诺，契约条目已写明）；Live 行级外框的上下内边距未落行（行级类不改行高的既有纪律，观感留待反馈）。**待用户人工验收**：① 明暗主题下 note 底色、铅笔图标、标题字重与 Obsidian 对比的观感（尤其 VSCode 真实主题变量下的对比度）；② 物理鼠标点击标题行显形 `[!note]` 源码、点击正文直接落点编辑的手感，真实中文 IME 在标题行与正文行的组合输入；③ 嵌套（callout 内 callout／callout 内普通引用）在 Live 行级形态下的观感；④ CSS 片段按 Obsidian 原名（`.callout`、`--callout-color` 标准色与 RGB 三元组两形态）定制的生效验证。代理自检不等于人工验收。

2026-10-23 图形代码块与嵌入块的源码一键选中（实施待用户验收）：两处「进源码」交互升级为整区间选中。**图形代码块**——Live 中点击右上角「编辑源码」按钮，从「光标落围栏起点」升级为**非空选区覆盖整个围栏区间**（与块级 HTML `onEdit` 同族；区间点击时反查围栏表，装饰 LRU 缓存键不含坐标故不进 widget 构造；查不到回退挂点单点——DOM 未变时即围栏起点仍显形，极端脱挂时序下为无害单点）。**嵌入卡片**——Live 中无修饰左键点击卡片**头部**（标题条非按钮区）= 选中整个嵌入源码区间并显形源文（挂 `data-tooltip` 悬停提示 `embed.selectSource`，块级 HTML host 同款惯例、无 cursor 改动）；内容区点击与动作按钮不受影响，修饰键与右键点击不触发（不劫持——widget 吞事件使卡片内点击本就不入父编辑器，修饰键点击无额外行为、与改动前一致），「点击内容不得影响父文档」红线不变；阅读侧与悬停浮窗根头部维持无行为。契约修订同步：`graphic-code-block-interaction.md` 契约 3 与「Live 事件吞放」、`hover-preview-embed.md` Live 显隐条（「不设置编辑引用按钮」决策保留——头部点击非按钮形态）、`CONTEXT.md` 引用文档视图条。自动化证据（TDD 先红后绿）：`graphicInteraction.test.ts` edit 用例改断言后先红（`sel.empty` 实际 true）再绿；`embedLiveActions.test.ts` 新增 4 例（头部点击选中/按钮放行/内容区放行/修饰键放行）主用例先红后绿；嵌入族与图形族定向 14 文件 438 例全绿；`npm run compile`（esbuild+tsc+parity+生成物）退出码 0；浏览器套件 `liveEmbed`（场景 D 点击目标改内容区并新增 D2 头部点击断言：真实鼠标点击后选区精确覆盖区间、源文绘制显形、卡片转行下方）、`mermaidPaint`（edit 点击后选区断言新增）、`graphicPopup`、`embedLiveActions` 首跑三套件通过（`out/test/browser-runs/run-xoJr8w`）；`mermaidPaint` 首跑因脚本断言块换行转义损坏启动即失败（SyntaxError，该 run 整体 EXIT=1，日志 `out/test/browser-select-region.log`），修复语法后单套件补跑通过（`run-PI4usp`）。最终四套件各有一份通过记录，其中 `run-xoJr8w` 不是全绿 run。2026-10-23 换包残留族内收口（用户授权追加）：嵌入卡与悬停浮窗头部按钮族（open/save/close/mode/dirty 与浮窗 webFallback）及块级 HTML 宿主悬停词（html.blockTooltip）登记进 localeOnDemand 重刷清单——换语言包后已显示控件即时就地换词（此前残留旧语言直至控件重建）；mode 两态词按图标态反查（embedModeTooltipKey，未知态保持原词不强改）。TDD 先红后绿（open 按钮残留断言先红）；契约测试 11 例全绿含负向（未知态不强改）。**待用户人工验收**：切换语言包后，已打开的嵌入卡片/浮窗头部按钮与 HTML 区块悬停词立即换语言。代理自检不等于人工验收。

**待用户人工验收项**：① 图形块点「编辑源码」后整段围栏选中高亮的观感（是否便于直接复制/替换）与代码卡片显形照旧；② 嵌入卡片头部悬停提示文案与点击后源码显形（卡片转行下方）的观感，内容区点击（选字/滚动/内部链接）不受影响；③ shift+点击头部等修饰键场景不被误触发。代理自检不等于人工验收。

2026-10-23 表格边沿与独立输入（独立工作树接入，待用户验收）：原型已确认的左／右边沿高亮与中央光标接入 Live；已有普通行仍可停靠，Enter 插真实空行，两侧 Backspace／Delete 逐行删除相邻空行，遇到正文只移动光标。活动格改由独立 textarea 接收输入，不因进入或清空格子补保护空格；紧邻普通行输入不自动补空行。

- **自动化证据**：首轮全量 vitest 9825 项中 9823 通过，语言刷新、原生光标 CSS 契约两项适配失败（`out/test/table-unit-final.log`）；修复后两文件 18 项通过（`table-unit-fixes.log`）。后续表格相关 289 项、导航 61 项、协议／符号／光标等 303 项通过（`table-unit-regression-final.log`、`table-navigation-contract2.log`、`table-related-final.log`），Node 契约 196 项通过（`table-node-contracts.log`）。日志均在该工作树 `out/test/`。
- **浏览器与宿主**：新增原生浏览器 16 个场景通过（`tableInput-accepted.log`），原有 `tableCaret`、`blockquoteTablePaint` 套件通过（各自 `*-final.log`）。VSCode 1.82.3 定向宿主验证写回／保存／撤销、引用内绘制、Tab 导航、连续格内输入光标；原生光标探针失败后补充独立光标的实绘色／命中列观测并等待绘制就绪，相应用例通过（`table-integration.log`、`table-integration-caret.log` 保留失败记录，`table-integration-caret2.log` 为最终定向通过证据）。历史样式基线与八项契约检查通过；文件树严格检查仅保留基线已有的 `test/unit/rendererPaintProbe.test.ts` 漏登记，不在本次顺手修补。
- **待人工验证**：① 在文档首尾与已有前后正文的表格上，使用物理方向键、Enter、退格连续操作；保存重开与宿主撤销／重做后内容一致；② 真实中文输入法候选窗在空格与边沿处定位正确，候选、取消、定稿不残留；③ 普通格选字、跨格拖选与格内嵌入编辑之间切换焦点，原生蓝选区和格区蒙版不重叠；④ 大表滚动到上下两端后边沿与中央光标观感。代理自检不等于用户验收。

2026-10-23 推送前同步与格内嵌入回归：同步 `main` 的 `058d0e36` 后，构建与全量单测 9831 项及 Node 契约通过（`out/test/table-pr-compile.log`、`table-pr-unit.log`）。六套浏览器定向验证中，`tableCellLive` 暴露邻格输入重载相邻嵌入的问题，其余五套通过（`browser-runs/run-sq354M`）。A/B 禁用独立输入后该问题消失；追踪确认原生光标修正规则重建独立输入事务，使事务扩展器重复执行、嵌入坐标迁移两次。独立输入已有自绘光标，跳过这条原生修正规则后 `tableCellLive` 原契约通过（`table-pr-live-fixed.log`），保留邻格输入零重载／重绑、行列移动与真实删除确认边界。独立输入提交时同时明确指定光标关联方向：格内换行后向后关联，其余朝格内关联；不再依赖原生修正器重建事务，并保持用户键入的尾空格可见。

2026-10-24 PR #646 首轮 CI 失败修复：`6f31b3b8` 的 CI 运行 `39982725183` 中，浏览器核心组四套失败，其余十一项作业通过；原始报告保存在 `out/test/ci-39982725183-browser-core/run-Fub7oU/`。按真实回归排查，不归为抖动。

- **生产修复**：恢复独立输入的空白网格行规范化，空 textarea 的源落点与规范化规划器对齐；符号补全重建事务保留独立输入标记。新增两条契约先失败再通过，检查原始输入载荷、规范化落点、单笔出站和一次撤销。格内 textarea 获焦时使用活动选区色，真正失焦后使用非活动色，原选择器与变量保留。
- **探针修正依据**：`tableCaret` 原探针要求 `.cm-cursor` 恢复，改为观测实际承载输入的独立光标，并检查拖选中／落定后让位与清除格区后的绘制恢复。`embedLiveCloseout` 的组合结束事件曾由 `closest('.cm-content')` 发送到嵌套编辑器的外层祖先；改用 CDP 原生定稿，并严格断言目标全文只增加正确转义的文字、原格式空白保留。
- **定向验证**：九个单测文件共 248 项通过（`table-merge-unit-final.log`、`table-merge-related.log`）；构建、历史样式八项契约检查通过（`table-merge-compile.log`、`table-merge-stylecontract.log`）。Chromium 的 `symbolInput`、`embedLiveCloseout`、`tableInput`、`tableCaret`、`tableCellLive`、`quoteBarPaint` 六套全部通过（`browser-runs/run-92cBB0`、`table-merge-browser-final.log`），活动／失焦颜色保持原像素期望。文件树仍仅报告基线已有漏登记。未因合并阶段重复本地全量，后续 CI 状态以 GitHub 对新提交的结果为准；真实输入法与物理鼠标验收项仍保留。
- **原始载荷补查**：独立输入含管道时，首轮修复仍把编码后的源码作为通知载荷；五种输入回归补查原管道、含管道文字、反斜杠、字面 `<br>` 与换行，保留先失败记录（`table-merge-raw-pipe-red.log`、`table-merge-raw-break-red.log`）。独立输入标记改携带编码前整格文本，空白行首笔规范化直接传递原始载荷，不通过源码反解。相关三文件 99 项通过（`table-merge-raw-final.log`），与前述六文件 154 项合计 253 项；载荷改动另做三套浏览器定向验证，记录在 `table-merge-raw-final-browser.log`。
- **后续 CI 的定位回归**：`afac71bf` 的运行 `39986909710` 暴露代码块 CSS 源规则契约一项失败，以及行列选区绘制、插行后落点两条宿主失败。聚焦即对齐源选区会改变透明格式空白坐标；只移除该调用仍不足，程序设置 textarea 选区后的异步 `select` 也会改写落点。现仅在实际键入／组合开始时强制对齐，其余选区事件保留投影等价的源坐标；新增原生浏览器定位回归先失败（`table-merge-locate-red.log`）再通过。代码块聚焦规则恢复原独立形态，删除无关的格内焦点分支，原契约先红后绿。八个相关单测文件 175 项通过（`table-merge-final-unit.log`）；VSCode 1.82.3 两条原失败用例均通过（`table-merge-projection-integration.log`），保留完整轮廓、写回、落点、保存与一次撤销断言。第一次宿主筛选误用 `|` 未命中用例，改用逗号后才执行，首错日志保留。构建与八项样式契约通过；最终六套浏览器记录在 `table-merge-final-browser.log`。

2026-10-22 导出主题开关（用户实测反馈，待用户复验）：导出窗口侧栏新增「主题」三档（跟随编辑器／亮色／暗色），**只影响预览与最终 PDF**，不改变编辑器自身主题。强制档在 `buildPdfExportPageHtml`（预览与产物共用的唯一样式装配点）重算 body 主题类与基础变量，并丢弃样式快照里来自编辑器主题的 `--vscode-*` 值（否则强制亮色仍带暗背景）；用户片段、文档内样式与阅读字体/字号/行高不受影响。主题进入预览指纹（切档即标过期，导出不复用旧字节），单文档与合并接在标题书签之后、批量在通用参数之后，三模式共用 `appendThemeField`。自动化证据：成分测试 `pdfExportOptions`(20) / `pdfExportPreview`(10) / `pdfExportPage`(10) / `pdfExportModalView`(11) 共 51 例通过（`out/test/r13-unit-theme.log`）；`npx tsc --noEmit` 退出码 0（`out/test/r13-tsc2.log`）。**待用户人工验收项**：① 强制亮/暗后预览底色与正文色是否立刻正确（切换后需点刷新，预览会先亮「已过期」）；② 导出的 PDF 底色与预览一致；③ 切换主题不影响编辑器自身主题。代理自检不等于人工验收。

2026-10-22 统一导出页与嵌入展开图片归属（用户实测反馈，待用户复验）：**单个/批量/合并共用同一页面**——导出清单固定住在右侧栏、主区恒为预览，单文档进入时清单只有「当前文档」一行（选中态高亮），点「添加文件/添加目录」真正选中文件后升格为多篇清单（当前文档成首条并保持选中），删到只剩该条又缩回单文档语义；工具栏「预览文件」下拉移除，点击清单条目即选中该条并自动加载预览（`preview.select` 携带当前参数，宿主按目标身份 + 参数指纹幂等判定，重复点击同一条零动作；在途轮只记最后一次点击并在收尾后补发）。进入单文档导出时按 open 时刻已捕获的固定输入立即自动生成第一轮预览（不重复读取文档/嵌入/样式）。同时修复用户实测的嵌入展开图片误报「Image failed to load (blocked)」：展开的嵌入文档块标记 `data-vsidian-nested-doc-root`，主文档根的图片资源绑定/ID 作用域/图形渲染/媒体降级一律按「最近文档根拥有」谓词跳过嵌套子树——此前主文档根先处理并把嵌套 `<img>` 的 `src` 剥掉，内层文档根再取到空 src 被宿主判 blocked。自动化证据：全量 vitest 9617 例通过（含新增 3 例模态度统一页视图契约：侧栏一行选中/点击上行带参数/行内按钮不误触、并补嵌入归属回归；`out/test/r4-unit-full.log`）；`npx tsc --noEmit` 与 `node esbuild.mjs` 通过；浏览器套件 `pdfExportPreview` 6/6 场景通过（新增「清单在侧栏单行选中、主区无清单与下拉、点击上行 preview.select」两场景，`out/test/browser-runs/run-iEuk7O/pdfExportPreview.log`）；真宿主 1.82.3 定向集成通过——T07 core 统一页用例（清单侧栏/选中描边/无下拉/进入自动发起预览/升格两行/删回缩回单文档，`out/itest-unified-core.log`）、T01 模态绘制层与 T04/T06 清单核心用例（`out/itest-pdf-unified.log`）、T07 单文档预览与批量点击加载（含幂等与切换各一轮生成，`out/itest-t07-unified.log`）、T04 批量执行 / T06 三篇合并 / T07 合并预览三条真浏览器链路（`out/itest-exec-unified.log`），退出码均为 0。**待用户人工验收项**：① 单个导出打开即见预览（无空白等待）、清单在右栏的位置与高度/滚动是否符合「文件列表放这个空位」的预期；② 点击不同条目时选中高亮（描边 + 底色）是否足够醒目、切换预览是否有明显感知延迟；③ 同一行连续点击不应重复生成（无闪烁/重复加载）；④ 添加文件后清单就地变多篇、删除回到单篇时保存语义是否与直觉一致（单篇 = 保存对话框，多篇 = 目标目录 + 映射确认）；⑤ 嵌入展开文档中图片正常显示（不再出现 blocked 重试提示）。代理自检不等于人工验收。

2026-10-22 统一导出页第二轮（用户实测：清单高度溢出、连点呈现错位、换文档保留旧预览）：**清单区固定三条目高**（206px = 3×66px + 2×4px 间隙）并在框内滚动，第 4 条起内部滚动、行高固定、路径单行省略——条目增多不再撑开侧栏或挤出参数区。**连点以最后点击为准**：预览轮次在发起时锁定目标身份（新纯函数 `pdfPreviewTargetKey`，只认哪一篇/哪份清单，不含版本与参数），生成期间改选条目后该轮字节按锁定身份核对、目标已变即丢弃并撤下旧产物（此前在捕获完成后才重取目标，先落地的一轮会被贴上后选中项的指纹，幂等判定随即命中，画面永远停在前一条）；最新选择仍由 `pendingPreview` 在轮末补发。**换文档/换条目撤旧预览**：视图侧检测目标选择身份键变化即释放旧 Blob、dispose 旧页塔、滚动位置归零，由扫光骨架接管至新产物首帧（不闪回空态说明）；参数变化不撤画面（保留 + 过期徽章）。自动化证据：全量 vitest 9625 例通过（新增/改写 5 例：目标键语义 2、换条目撤旧画布与骨架接管 1、参数变化不撤画面 1、CSS 三条目高契约 1；`out/test/r6-unit-full.log`）；`npx tsc --noEmit` 与 `node esbuild.mjs` 退出码 0（`out/test/r6-tsc2.log`、`out/test/r6-build2.log`）；浏览器套件 `pdfExportPreview` 7/7（新增 6 条目场景：容器高 206px、行高 66px、内部 scrollHeight 超出、长路径不横向溢出、底部不越出侧栏，`out/test/r6-browser-preview3.log`）；真宿主 1.82.3 定向集成——T07 敏感真浏览器用例（含新增「先 A 后 B 快速连点最终呈现 B、选中行与画面一致」断言）与 T07 core 统一页用例通过（`out/test/r6-itest-race2.log`、`out/test/r6-itest-core.log`，退出码均 0）。**待用户人工复验**：① 清单恰好显示三条、第 4 条起框内滚动的观感；② 快速连点 A→B 后画面与选中高亮是否都停在 B；③ 换条目/换文档时骨架屏接管是否自然（有无残留旧页一闪）。代理自检不等于人工验收。

2026-10-22 PR 复审 R7 收口（vsidianPR633-007/008，待复审确认）：两处预览身份竞态。**007 渲染期改选**：轮次守卫此前只在捕获完成后核对目标，渲染 `await` 期间改选后，先落地的那一轮字节仍会以新选中项的身份下发（视图按代次接受，用户看到「高亮 B、画面 A」），随后的幂等判定还会把补发轮当成已就绪而跳过。现在**捕获后与渲染后各核对一次**锁定身份（`samePreviewSelection`），目标已变即丢弃本轮字节；旧产物若仍属当前选择则保留（视图不闪），否则一并撤下。**008 选区往返越界**：单文档选区 → 升格批量（该条按整篇全文出预览）→ 删回单篇时，旧代码只检查旧产物形态（batchItem 天然无 fragments），把全文产物重标成选区指纹，随后 `previewReusable` 判为匹配并把含选区外正文的 PDF 当作用户选区结果导出。现在重定指纹要求**新旧两态都是全文**；缩回选区语义时旧产物作废并按选区重出一轮（生成在途则经 `pendingPreview` 轮末补发，不静默丢弃）。自动化证据：新增宿主级回归 `test/unit/pdfExportModalPreviewRace.test.ts`（驱动真实 `createPdfExportModal` 控制流，浏览器会话与面板替身；007 回放宿主→webview 消息流按视图代次规则计算「真正会显示的那份字节」并断言不得出现「目标是 a、字节是 b」的中间态；008 断言缩回后目标带片段且最后一轮渲染必须是片段）——两条均通过，且**反向验证成立**：分别回退 007 守卫与 008 校验后对应断言立即变红（007 报「不得把旧条目的字节以新目标的身份下发」）；全量 vitest 9628 例通过（`out/test/r7-unit-full.log`）；`npx tsc --noEmit` 与 `node esbuild.mjs` 退出码 0（`out/test/r7-tsc2.log`、`out/test/r7-build.log`）；真宿主 1.82.3 定向 T07 敏感用例通过（`out/test/r7-itest.log`）。未覆盖：真实 GUI 观感、真实 Remote SSH 异机链路。代理自检不等于人工验收。

2026-10-22 PR 复审 R8 收口（vsidianPR633-009，P3，待复审确认）：**webview 重挂载重推异目标缓存**——A 预览已就绪、切到 B 后新轮仍在生成时，webview 重新加载会发 `pdfExportModal.get`；旧实现先下发 B 的 state（沿用 `previewStore` 的 A 代次）再无条件重推 A 的字节，代次恰好相等，视图接受并重新显示 A 画面，直到 B 生成完成。现在重推前核对缓存目标仍属当前选择（`samePreviewSelection`），异目标不重发；同目标下的参数变化仍重发（旧画面 + 过期徽章）。自动化证据：`test/unit/pdfExportModalPreviewRace.test.ts` 新增第三例（A ready → 切 B 卡在渲染 → 注入 `get` → 断言重挂载期间没有任何 artifact 携带 A 的正文，放行后最终画面为 B），**反向验证成立**：移除该守卫后断言立即变红（`重挂载不得重发异目标的历史缓存: expected '%PDF-1.4 FIRST-DOC' not to contain 'FIRST'`）；全量 vitest 9629 例通过（`out/test/r9-unit-full.log`）；`npx tsc --noEmit` 与 `node esbuild.mjs` 退出码 0（`out/test/r9-tsc.log`、`out/test/r9-build.log`）；真宿主 1.82.3 定向 T07 敏感用例通过（`out/test/r9-itest.log`）。未覆盖：真实 VSCode 面板重载交互与真实 PDF 绘制。代理自检不等于人工验收。

2026-10-22 用户验收反馈第二轮（工具栏入口 + 嵌入误报）：**工具栏导出入口**——编辑器右上角（刷新与双态切换之间）新增「导出为 PDF」图标按钮，点击展开四项下拉菜单（导出当前文档／当前选区／批量导出／合并为一份），菜单项与命令面板四个命令共用同一宿主执行体（新增 `pdfExport.open` 消息按 mode 分派，校验与模态打开只在宿主做一次）。菜单为真实 button + role=menuitem，支持 ArrowUp/Down、Home/End、Esc 收起回焦、点外关闭，`aria-expanded` 随开合翻转。**嵌入目标误报**——导出含 `![[资产视频.mp4]]` 与 `![[目标文档.pdf]]` 的文档时，预览底部出现「Embed target ... read failed / not embeddable Markdown content」。根因：宿主 `readPdfEmbedTarget` 注入的端口面缺少 PDF 资源端口、且媒体目标落入 text 通道，二者都不是 Markdown，却都走了 `openTextDocument` 解码（二进制必然失败）。现在 PDF 与音视频在文本解码**之前**按扩展名分派为身份条目（导出只需存在性与路径），失败分态透传而非统一收敛。自动化证据：全量 vitest 9634 例通过（新增 5 例菜单契约：DOM 序、四个 mode 出站、开合/Esc/点外、语言刷新；`out/test/r11-unit-full.log`）；`npx tsc --noEmit` 与 `node esbuild.mjs` 退出码 0（`out/test/r11-tsc3.log`、`out/test/r11-build-restore.log`）；`npm run check:stylecontract` 8 项零失败；真宿主 1.82.3 定向 PDF T02 两条用例通过（新增断言：身份条目应为 2（音视频 + PDF）且失败数为 0；`out/test/r11-itest-t02b.log`），**反向验证成立**：回退身份前置分派后该断言变红（`应登记 2 个身份条目（音视频 + PDF）`，`out/test/r11-itest-rev.log`）。**待用户人工复验**：① 工具栏按钮位置与图标观感、菜单展开方向是否自然；② 从菜单四项分别进入四种导出的行为是否与命令面板一致；③ 导出 01 号夹具时底部是否还出现嵌入失败提示。未覆盖：真实 GUI 观感、异机 Remote SSH。代理自检不等于人工验收。

2026-10-22 PDF 预览验收修复与批量落位安全（用户实测反馈 + PR 复审 R2-003/R4-006，待用户复验）：预览页面改为按纸张实际大小显示（100% = 打印纸面；预览列宽按纸面宽派生、右侧栏吸收剩余宽度、尺寸变化 220ms 过渡），画布按 devicePixelRatio 绘制（上限 2）修复高分屏矢量发虚；预览区左下角新增缩放条（− / 百分比 / +，点百分比复位 100%，Ctrl+滚轮同入口），生成在途与产物首帧前显示扫光骨架（复用开屏骨架灰块与扫光配方，节拍取 `shared/skeletonTiming`，页面按纸面尺寸成形）。R4-006 收口：百分比复位改走预览专用入口 `resetToPaperScale`——窄面板下按有效适配比例反算乘子回到纸面 100%（此前复用阅读器 `resetZoom` 只把乘子归 1，仍是适合宽度约 49%），乘子触顶时如实回显达成值；预览页内页码行与缩放条统一按纸面基准回显；滚动区 `ResizeObserver` 在面板宽度变化后刷新百分比（此前停在旧值）。阅读器浮层/嵌入卡的适合宽度复位语义不变。批量自动更名改为枚举目标目录真实占用（不再设固定编号上限），最终落位无覆盖提交、撞上确认后新增文件时换下一编号并回写真实路径；跳过策略遇新增同名文件按跳过收口；Remote SSH 执行端协议升 v2（writeFileAtomic 增 overwrite、新增 listDirectory）。自动化证据：新增/改写单测（渲染 DPR/纸面封顶与百分比、窄/宽/极窄三档纸面复位、模态视图缩放条/骨架/纸面宽、批量占用枚举与碰撞重试、远端 overwrite/listDirectory、browserFind PATH 平台语义）共 7 文件通过（`out/test/round3-*.log`、`out/test/r4-unit-3.log`）；浏览器套件 `pdfExportPreview`（生产模态入口 + 真实 pdfjs + deviceScaleFactor 2）5/5 场景通过——新增「视口收窄到 900px 后百分比复位回到 816px 纸面宽且横向可滚动」场景（`out/test/browser-runs/run-NO1nPh/pdfExportPreview.log`）；既有 `pdfZoomCopyLinks` 与 `hoverPdf` 套件回归通过。**待用户人工复验**：① 预览页面大小是否“刚好比打印宽一点”、宽窗口下是否居中且不再放大，缩放条与 Ctrl+滚轮手感/百分比回显；② 把窗口拖窄到预览列比纸面窄时，点百分比是否真的回到纸面大小并可横向滚动，拖宽后面板宽度变化时百分比是否即时更新；③ 150%/200% 显示缩放下正文与矢量图形清晰度；④ 生成预览时的扫光骨架尺寸与观感（含 A4/A3/横向切换）；⑤ 批量自动更名在目标目录已有连续编号、以及确认后新增同名文件时是否保留既有文件并把新路径写回结果表。代理自检不等于人工验收。

2026-10-21 Remote SSH 四种 PDF 导出与本机保存接入（#628/T08，实施待用户验收）：独立工作树 `D:/.zcode/worktrees/vsidian-pdf-export`、分支 `feat/pdf-export-integration`（基线 f3b17a2a，V01/V02 与 T01–T07 已合入）实施。双 VSIX 分发：主包（workspace kind 不变）+ 新增配套执行端扩展 `onegayi.vsidian-pdf-executor`（ui kind，`scripts/packageExecutor.mjs` 打包，静态资产从本机主扩展安装目录读取）；协议单一事实源 `src/shared/pdfRemote.ts`（错误码进 message 前缀、轮询进度、协作式取消、6MB 分块写盘）；remote 下四个 job 与预览的端口面整体换成本机执行端适配器（`src/host/pdfExport/pdfRemoteAdapter.ts`）——job/模态/指纹复用逻辑零改动，本地窗口链路不变；保存对话框/批量目标目录/冲突 stat/写盘全部在本机执行端执行（结果表为本机真实路径）；执行端资源服务对 `/res` 增配延迟读取端口（页面请求挂起、远端解析读字节后回填）。异常面：executor-missing/executor-unreachable 如实分态（断连后远端在途 await 无终态——全调用自带超时）；顺手修复两处实证缺陷（模态销毁未清 fixedInput 的跨会话泄漏；资源供给循环早到轮询自杀竞态）。自动化证据：新增单测 31 例（协议编解码/队列/适配器分态与分块，`test/unit/pdfRemoteProtocol.test.ts`、`test/unit/pdfRemoteAdapter.test.ts`）随全量 vitest 9578+ 例全绿（`out/test/t08-unit-full.log`）与 node --test 启动器契约全绿（`out/test/t08-node-test.log`）；本地窗口回归抽测 T01 敏感真浏览器用例 + T07 core 绘制层用例通过（`out/test/t08-integration-regress.log` 退出码 0——remote 改动不破坏本地链路）；真实 Remote SSH e2e（`ssh localhost` 回环 + remote-ssh 0.106.1 + 双 VSIX 安装 + 主扩展远端镜像，runner 本地 ext host 经命令路由驱动）三轮：**main 轮通过**（选区两片段/当前文档全文含书签 3 条/预览刷新与导出同源复用/批量目录递归含 sub/ 相对结构三文件/合并三篇 3 页 9 书签/导出途中取消——协作式取消经命令通道终止本机端生成；驱动侧 pdfjs 深检产物页数/中文文本/书签树全过；`out/test/t08-e2e-main-run.log` 退出码 0）、**noexec 轮通过**（执行端缺席如实报 executor-missing、零伪产物；`out/test/t08-e2e-noexec-run.log` 退出码 0）、**disconnect 轮注入未命中**（杀 SSH 会话的锚定法依赖会话树内 code-<commit> CLI 进程——remote-ssh 0.106 常驻 exec server 语义下当前环境无锚进程，实测 NOSESSION；曾有一次命中（KILL×2）观察自动重连自愈出口；死亡出口「不可达+无伪产物」语义由单测钉住（ping 挂起/renderPage 超时 → executor-unreachable、队列超时收口、迟到回包丢弃），`out/test/t08-e2e-disconnect-run.log` 如实记录）；汇总 `out/test/t08-remote-e2e-summary.json`。执行端包（生产构建）290KB VSIX/769KB 解压；**主包体积超线待用户裁决**：解压 15.35MiB 超失败线 14MiB——超量来自 PDF 批次 T01–T07 累积资产（pdfExportPage.js 1.70MB、pdfjs wasm/icc 等，此前批次未跑打包核对），本票代码增量约 40KB 且执行端产物已排除主包；按既有先例阈值上调需用户裁决（`out/test/t08-release-package.log`）。**待用户人工验收项**：① 真实异机 Remote SSH（用户 CentOS 7 远端）四种导出与预览冒烟——回环同机不等于真实链路的延迟/带宽，CentOS 7 的 Linux 远端 server 通道与 POSIX 路径形态未验证（V02 §6.1 建议）；② 双 VSIX 真实安装流（marketplace 或 VSIX 手装）后远程窗口的 zero-config 体验与执行端缺失时的提示文案观感；③ 真实保存对话框/目录选择对话框在远程窗口弹出的位置与本机路径语义体感（showSaveDialog 返回形态的交互实测沿 V02 §3.3 未验证项）；④ 断连后重连自愈场景的实际体验（回环实测自动重连完成在途导出；真实网络断连 20s+ 的宿主检出与超时报错文案观感）；⑤ 大文档（含多图）远端读取→本机生成的耗时体感与进度感知。代理自检不等于人工验收。

2026-10-21 同模态 PDF 预览与手动刷新（#627/T07，实施待用户验收）：独立工作树 `D:/.zcode/worktrees/vsidian-pdf-export`、分支 `feat/pdf-export-integration`（基线 e8a6c432，V01/V02 与 T01–T06 已合入）实施。模态主区接入实际 PDF 页面预览（复用 #337 PdfHoverView——pdfjs legacy + Blob worker；模态 CSP 三增量 `worker-src blob:` / `connect-src cspSource blob:` / `'wasm-unsafe-eval'`，与编辑器面板同口径）；预览字节经消息管道 base64 下发（webview 转 Blob URL），刷新 = 新一轮固定输入重新捕获 + 与导出同一 createBrowserExportSession 管线生成；过期判定为参数 + 固定输入身份指纹比较（单一事实源 `src/shared/pdfExportPreview.ts`——webview 过期徽章与宿主导出复用核对同一函数）；单文档/合并导出指纹一致时直接复用预览字节（导出文件与预览字节同源），导出完成后产物回填预览；批量按清单选择预览项、长文档有界挂载（窗口 ≤8 页，窄屏 ≤720px 时预览区 70vh 上限防页塔撑开滚动区）。无新增可绑定命令（模态内按钮交互，沿 T01–T06 先例）。自动化证据：TDD 先红后绿——新增单测 25 例（指纹矩阵 8、PdfPreviewJob 12、单文档/合并 job 预览复用路径 5）随全量 vitest 9548 例全绿（`out/test/t07-unit-full.log`）；compile 与 check:stylecontract 八项通过（`out/test/t07-compile.log`、`out/test/t07-stylecontract.log`）；真宿主 1.82.3 定向集成 T07 四用例全绿（core：CSP/资产装载面与工具栏绘制层；sensitive 真浏览器：单文档非白像素 + 过期刷新 + 导出复用同源哈希与页数一致、批量清单选择 + 长文档 11 页挂载 ≤8、合并书签观测 + 在途关闭/重开迟到丢弃；`out/test/t07-integration.log` 退出码 0）；受布局影响的 T01/T03/T04/T06 core 用例回归通过（`out/test/t07-integration-regress-core.log`）。已知基线问题（非本票引入）：nlsManifest 命令计数 T06 漏同步 110（本票顺手修正为基线值）；`test/release/release.test.mjs` 六例失败为分支既有状态（stash A/B 对照一致、依赖零改动，`out/test/t07-release-baseline.log`）。**待用户人工验收项**：① 预览生成耗时体感（每轮刷新启动一次本机浏览器）与生成中工具栏状态文案；② 过期徽章（参数/清单/选中条目/输入变化后）的可见性与刷新后消失时机；③ 长文档预览滚动的按需装载流畅度与底部页码信息行观感；④ 批量/合并编辑态上下分栏（清单 + 预览）与窄窗口 ≤720px 堆叠形态；⑤ 预览区明暗主题观感（页塔背景、过期徽章、书签计数提示）。代理自检不等于人工验收。

2026-10-21 严格原文范围与多选区 PDF 导出（#623/T03，实施待用户验收）：独立工作树 `D:/.zcode/worktrees/vsidian-pdf-t03`、分支 `feat/pdf-t03`（基于集成分支 67fa41f4，T01/T02 已合入）实施。命令面板新增「Vsidian：将当前选区导出为 PDF」——读取活动 Live 面板的 CM6 多选区（pdfExport.selection.request/report 请求回报往返，locateAndWait 同模式），按 LF 坐标严格切片（归一化/去纯光标/按文档顺序，不扩大到段落/表格行/围栏），多选区作为独立片段按文档顺序组合到同一 payload（docs[0] 仍携全文供嵌入超集预取与 docStyle 收集，资源身份与 docScope 仍按原文档 fsPath）；阅读模式无选区交互语义（与「在选定内容中查找」复位同口径），入口提示切换实时预览；无有效选区不开模态（不误触发全文导出）。默认未绑定键位（快捷键页可自绑，评估记录见 keybindings.md）。自动化证据：TDD 先红后绿——新增单测 25 例（选区切片纯逻辑边界矩阵、DocumentSession 请求往返/超时/错配 requestId/detach、webviewSync 回报零副作用——纯光标剔除、阅读恒空、无 edit.request 出站、选区与文档不变；装配片段模式 9 例：全文不挂载/半表格不扩网格/未闭合围栏真实降级/围栏中段按普通文本/列表片段不连结/表头行与数据行片段不拼新表/图片按主文档身份/片段内嵌入展开/空片段不回落全文），随全量 vitest 9437 例全绿（`out/test/t03-unit-full.log`）；compile 全链与 check:stylecontract 八项通过（`out/test/compile-t03.log`、`out/test/stylecontract-t03.log`）；真宿主 1.82.3 定向集成三用例全绿（core：入口状态机与片段捕获/拒绝零干扰；sensitive 真浏览器：多选区严格切片——半表格行只输出选中文字、围栏第二行不进入、选区外对照不进入、四片段按文档顺序、选区内相对图片以图像 XObject 入版、A4 几何；取消释放与重复执行健康——取消零落盘、文档保持 clean 版本不推进；`out/test/itest-t03-core2.log`、`out/test/itest-t03-sensitive2.log` 退出码 0）；视觉证据导出页整页截图与产物 `out/test/pdf-export-t03-page.png`、`out/test/pdf-export-t03.pdf`。**待用户人工验收项**：① 真实鼠标/键盘形成的多选区（Ctrl+D 多处选中、Alt+Shift 拖列选）导出结果的切片边界是否符合直觉；② 半段语法（半个表格、未闭合围栏、段中间开头结尾）的真实降级观感；③ 选区导出模态与全文导出模态目前外观相同（T03 未在模态内标注选区模式——片段数仅测试钩子观测面），是否需要模态内提示选区片段数（可开 T07 预览票一并考虑）；④ 阅读模式下命令提示文案观感与切换引导；⑤ 大选区（整章）导出耗时体感。代理自检不等于人工验收。

2026-10-21 PDF 完整阅读正文、样式、嵌入与资源就绪（#622/T02，实施待用户验收）：独立工作树 `D:/.zcode/worktrees/vsidian-pdf-export`（T01 之后）实施。导出正文装配升级为浏览器页面内复用 webview Reading 管线（解析/DOM 构建/净化/图片/文档样式/图形渲染同源复用；宿主侧 markdown-it 简化装配退役），微型 127.0.0.1 资源服务供给页面与资源；嵌入目标（含未保存内容）预取展开一层、媒体/PDF/iframe 降级为静态说明加真实链接、缺失资源列清单由用户选择继续或取消；阅读样式快照（主题变量计算值）+ CSS 片段随导出；完成信号为图片/字体/图形组合谓词（无固定延迟）。自动化证据：新增/改写单测 89 例（payload 校验/嵌入预取/页面装配 jsdom/资源服务/job 两段式与缺资源分支/骨架页）随全量 9410 例全绿（`out/test/t02-unit-full-3.log`）；真宿主 1.82.3 定向集成 T01+T02 四用例全绿（含多页长文首中末段、嵌入未保存内容、媒体真实链接、缺失图继续分支、取消释放、pdfjs 图像 XObject 证据；`out/test/t02-itest-7.log` 退出码 0）；视觉证据导出页整页截图 `out/test/pdf-export-t02-page.png`。**待用户人工验收项**：① 暗色主题下导出 PDF 的正文/标题/代码块观感与主题跟随真实度（快照变量链路）；② 嵌入展开块（来源标识行 + 缩进边条）与媒体/PDF 降级说明在真实文档中的观感；③ 缺资源清单的文案与「继续导出/取消」双按钮布局；④ 含 CSS 片段与文档内 `<style>` 的文档导出后样式还原度；⑤ 大文档（数百段）导出耗时体感与取消响应。代理自检不等于人工验收。

2026-10-21 当前文档 PDF 导出首条闭环与配置模态（#621/T01，实施待用户验收）：独立工作树 `D:/.zcode/worktrees/vsidian-pdf-export`、分支 `feat/pdf-export-integration`（基线 a7363edb，V01/V02 已合入）实施。自动化证据：新增单测 54 例（参数模型/装配与 @page 剥离/浏览器发现/任务编排）、`npm run compile` 全链与 `check:stylecontract` 八项检查通过（证据 `out/test/compile-t01.log`、`out/test/stylecontract-t01.log`）；真宿主 1.82.3 定向集成两用例通过（模态绘制层断言 + 真实 Chrome 生成多页中文 PDF、固定输入不混入、源文零改动零撤销、A4 几何与中文文本断言；`out/test/integration-pdf-t01-r6.log` 退出码 0）。**待用户人工验收项**：① 真实保存对话框观感（默认目录落在源文档所在目录、PDF 过滤器）与成功通知；② 模态在明暗主题下的观感与窄窗口（≤720px）上下堆叠形态；③ 键盘焦点顺序（Tab 穿越 select/number/range/按钮）与 Esc/关闭面板的中断手感——模态内输入属常规控件，未新增自定义键盘交互，故未跑浏览器套件；④ 缺浏览器机器上的提示文案与「打开设置」恢复路径；⑤ 设置页「PDF 导出」组五项的修改-重开回显与模态默认值联动。代理自检不等于人工验收。

2026-10-21 jieba 分词资源离线安装与打开资源目录（#630/#631，实施待用户验收）：独立工作树 `D:/.zcode/worktrees/vsidian-jieba-local`、分支 `feat/jieba-local-install`（基线 8064130c）实施，TDD 先红后绿（服务层 local 安装矩阵 8 例、设置页 UI 契约 7 例；全量单测与编译证据见当轮提交正文）。**待用户人工验收项**：① 真实离线安装——下载源切「本地路径」，指向含两个同名资源文件的目录或 npmmirror 的 `.tgz`（`https://registry.npmmirror.com/jieba-wasm/-/jieba-wasm-2.4.0.tgz`）后点「从本地安装」，确认安装成功提示与失败路径（路径不存在/哈希不符）的提示观感；② 「打开资源目录」按钮在系统文件管理器（Windows 资源管理器）中打开 `<globalStorage>/jieba-wasm/2.4.0`，且未安装时禁用；③ 四档源 radio、路径输入框灰化联动与按钮文案就地切换（下载 ↔ 从本地安装）的观感；④ Remote SSH 场景路径按远程机解析（本机仅 Windows 直跑，同代码路径推断未实测远程）。代理自检不等于人工验收。

2026-10-15 短名链接、三档内部链接类型与绝对路径引用（#556，实施待用户验收）：独立工作树 `D:/.codex/worktrees/markdown-shortname-design/vscode-obsidian-like-editor`、分支 `codex/markdown-shortname-design`（基线 f2497d2d，五票+收口共 9 提交）实施，TDD 先红后绿。自动化证据：全量 Vitest 8462 例、`npm run compile` 全链、生产浏览器 102 套件（含「内部链接」设置页三档真实保存链路与链环字形绘制层断言）、真宿主集成四分片（#556 翻转/新增用例全部通过；1.82.3 便携宿主，`notes/` 留有日志与退出码，实施期证据不入仓库）。CSP/localResourceRoots 经 1.82.3 真宿主探针实测（根外资源 401、扩根重赋触发整页重载），工作区外绝对路径图片/PDF 经面板装配点一次性授权。**待用户人工验收项**：① Remote SSH/真 POSIX 宿主上绝对路径与资源服务行为（本机仅 Windows，同代码路径推断未实测远程）；② 工作区外图片/PDF 嵌入的真实观感与「运行中新增绝对目标须重开面板才可见」边界体验；③ 短名歧义提示（点击/悬停）与「更新中」状态的观感；④ 跨根移动后引用改写为绝对路径的正文效果与混合批两步撤销体验；⑤ 三档设置切换后联想插入的实际手感。实施事实与已知边界见[专项规格](markdown-shortname-links.md)「实施落档」节；代理自检不等于人工验收。

2026-10-15 附加组件只读引用浮窗（T05，#544）：待用户使用真实组件按钮/文字触发，确认浮窗贴邻位置、鼠标移出延迟和键盘进入/Esc 归还焦点的手感；在 Live 父文档及递归引用中确认编辑、保存入口不出现。自动化验证定位见[只读引用规格](addon-reference-views.md)与[覆盖映射](vsidian-addons-coverage.md)，代理自检不等于人工验收。

2026-10-14 Mermaid 限宽居中与拖放落点光标修复：可读行宽限宽档下阅读视图 Mermaid 块与其他阅读块同列居中（此前贴内容区左缘，铺满档不可见故长期未暴露）；Live 拖动选中文本悬停时显示 `.cm-dropCursor` 落点插入指示（此前缺 CM6 dropCursor 扩展；评审跟进补暗色轮提亮——baseTheme dark 变体只提亮 `.cm-cursor`，暗底黑线不可见）。worktree `vsidian-wt-mermaid-dropcursor`、分支 `fix/2026-10-mermaid-centering-dropcursor`（基线 5f2929ea）实施，TDD 先红后绿（CSS 契约测试、readingWidthProbe A7b 左缘一致、dropCursorPaint D1/D1b 绘制层与明暗颜色）；全量 Vitest 8001 通过、浏览器 96/97（`addonSettings` 为 #446 已知 textarea 空串抖动，定向重跑通过）、`check:stylecontract` 与类型检查通过。物理鼠标拖放落位手感、限宽档 Mermaid 居中观感与暗色轮落点光标可见性待用户验收。

2026-10-14 双链联想本文件锚点修复（省略文件名）：`[[#`／`[[#^` 不再只显占位提示——标题/块阶段对空目标按**当前文档**出真实候选，确认生成 `[[#标题]]`／`[[#^块ID]]` 且不补默认别名（显式自引仍补，既有集成用例钉住）。worktree `wt-wikilink-same-doc`、分支 `fix/wikilink-same-doc-anchor`（基线 c71caaab）实施，TDD 先红后绿；验证矩阵与四分片 5 例失败的定性证据见下方批次段；真机 IME/物理键盘与观感待用户验收（A75）。

2026-10-14 侧栏入口验收修订：移除「选项」中的「组件设置」总入口，各组件从「核心组件／第三方组件」分组的自身条目直接进入设置。A71 的顶层滑杆入口观感项由本次要求替代；待用户在实际设置页确认多余入口消失、已启用与已停用组件的设置入口仍可直接使用。

该修订基线为 v1.0.0（`1ced19532a9ef1e1a8a34b1da075fbc8c694469d`），仅改变设置页内部导航的装配，不修改公开选择器、变量、DOM 关系或历史契约清单；条目复用现有形态，无新档位。独立工作树 `D:/.codex/worktrees/addon-settings-sidebar/vscode-obsidian-like-editor` 验证：定向测试先红后绿（`out/test/addon-sidebar-red.log` / `addon-sidebar-green.log`）；编译通过；全量 Vitest 348 文件、7900 用例通过，Node 契约 186 通过、6 跳过（foreground 环境），报告 `out/test/addon-sidebar-unit.log`；样式历史基线复验与八项检查通过（`out/test/addon-sidebar-style-baseline.log` / `addon-sidebar-style.log`）；浏览器 `addonSidebar`、`settingsPage` 通过，覆盖组件直达、设置文字绘制与明暗主题导航（`out/test/browser-runs/run-5MWs6H/report.json`）。同轮 `addonSettings` 在既有 textarea 圆角断言失败（第 293 行，空串不等于 2px）；将两个生产文件还原为基线后定向对照，同处同值失败（`out/test/browser-runs/run-5VOqIm/report.json` 与 `addonSettings.log`），随后恢复本轮修改，未扩大到该样式问题。独立规范轴与规格轴审查均无发现；未运行真实宿主与安装态回归，未合并或安装，用户验收仍待执行。

状态截至 2026-09-26。下表只记录已取得的证据；自动化通过不代表对应人工项已通过。执行人工步骤后逐项补充日期、环境、结果与复现证据。

前次验收缺陷修复的执行代码为 `ddd3d71`：编译、879 项 Vitest 单测、11 项启动器契约、开发态与 VSIX 安装态各 85 项真实 VSCode 1.86.2 集成用例全部通过，覆盖单元格删除保形、多表段首行号及中文候选保存。之后用户发现中列点击偏到右格；代码 `355d085` 增加光标关联侧与零宽格可见光标提示，编译、882 项单测、11 项启动器契约以及开发态与新 VSIX 安装态各 86 项真实宿主集成用例全部通过。新 `vsidian-0.1.0.vsix` 已打包；物理鼠标复验仍待用户执行。

本轮用户截图又发现跨行选中表格分隔标记，以及中格空白退格再输入后文字脱离网格。联合工作树已修复并重新打包 `vsidian-0.1.0.vsix`：编译、886 项 Vitest 单测、11 项启动器契约测试、开发态 88 项与 VSIX 安装态 88 项真实 VSCode 1.86.2 宿主集成用例全部通过。两条新增宿主用例覆盖跨表拖选边界与隐藏分隔行，以及中格删空后再输入的三列样式和保存回读；真实鼠标拖选、物理退格与中文候选仍待用户复验。

后续用户复验又发现：中格删空后连续输入，文字仍在中格，但原生光标画到右格且 Backspace 无效；失焦重聚焦或按左箭头可恢复。原因是 CM6 的源码光标仍在中格末端，浏览器 DOM 选区却停在网格行边界。已在输入后的 DOM 更新阶段把选区锚回中格文字节点；开发态与更新后 VSIX 安装态的真实 1.86.2 宿主各 88 例、本机 1.139.0 定向用例通过。定向用例逐字验证原生光标节点、连续输入及退格；物理键盘和鼠标仍待用户复验。

review-loops 审查循环（2026-09-25，提交 `305dbdc`）：三个只读审查子代理覆盖 #42–#45 全部验收面，确认 2 项 P2、6 项 P3 并全部修复——Tab/Shift+Tab 跳过隐藏分隔行与方向键统一可见行导航（A16 第 10 步的 Tab 对称项）；格内粘贴多行文本换行持久化为格内换行标记（与 Enter 同语义）；webview 对空 `changes` 广播的第二道防线（#44 误暂停纵深防御）；单测独立桌面探针支持 `VSIDIAN_TEST_HOST_MODE=foreground` 跳过；空窗口激活启动器接入共用后台策略（三条宿主路径统一独立桌面）；FAULT_MARKER 钩子与跨表键盘扩选删除限制入档。验证：897 项 Vitest 单测（新增 6 例）、11 项启动器契约（双模式）、类型检查、31 项原生浏览器回归、开发态与 VSIX 安装态集成（各 88 例，逐例日志被启动器管道截断，以脚本「回归通过」输出与宿主退出码 0 为准）及空窗口激活全部通过；启动器前台 PID 采样确认三次运行均未夺走前台焦点。独立复核确认六类修复正确且无新增 P0–P3 回归。新增表格行为仍待用户物理复验（A16 各步骤）。

#45 后台运行人工确认（2026-09-25，用户）：用户在日常工作同时多次运行完整集成回归，确认测试宿主全程静默——不弹窗、不抢占前台焦点；与启动器前台 PID 采样证据一致。#45 的「运行期间前台焦点不被夺走」Windows 实测由用户确认通过。

二期联合分支合并 main 后全量复跑（2026-09-25，PR #76）：编译、1224 项 Vitest 单测、25 项 node --test 启动器契约、62 项原生浏览器输入回归（表格拖选、公式输入与 Mermaid CSP 复刻页），以及开发态与 VSIX 安装态共用的 119 项真实 VSCode 1.86.2 宿主集成用例（另含空窗口激活实测路径）全部通过。绘制层断言覆盖侧栏两态、大纲层级保真（伪标题排除、长大纲滚动、图标尺寸与去抖取消路径）、跨格选区与整表删除、公式（KaTeX 字体探针、`paint.math`）及 Mermaid（`paint.mermaid`）。安装态首轮一次 Mermaid 可见性断言失败、同包复跑未复现，详见 A16b 安装态补充。

review-loops 审查循环第 2 轮（2026-09-26，提交 `373e6c8`、`5cdda5d` 及随后的收口提交，分支 `feature/65-70-outline-phase2`）：三个未参与首轮修复的只读子代理独立复核 #65–#70 全部验收面，协调者逐项复现（子代理结论不直接采信），确认并修复：**容器内/缩进标题的 Setext 误判导致重命名与调级吞并正文（P1 数据丢失，几何修复 + 容器前缀保留）**；拖拽越界释放留下的残留会话与「吞一次 click」标志污染后续点击（清理提升到 document capture 层）；拖拽会话只认起始指针（`pointerId`）；**和弦按键非预期写回（P2：左键拖拽中按右键、再先松左键时，右键抬起会成为最后一个按键的真实 `pointerup` 并按残留落点搬移一次；已改为「非主键按下即结束手势」+「仅主键释放执行落点写回」）**；「标题链接」复制剥标记文本导致链接无法定位（改上报标题原文，与宿主 `findHeadingOffset` 字面匹配同源）；搜索折叠映射按码点建表致非 BMP 端点错位；折叠迁移超限熔断缺诊断；复制链接的笔记名转义属空操作（改为不做转义并披露）。失效项按位归入「已知限制」：触屏不支持拖拽（面板滚动优先）、熔断回退丢弃手动折叠微调、特殊字符与 Setext 标题的链接不可定位。验证（协调者在自己的一轮内串行实跑，工作区冻结态）：编译与类型检查通过、**1388 项 Vitest 单测（61 文件）**、**21 项启动器契约**（集成启动器 11 + 发布脚本 10）、**71 项原生浏览器回归**（表格 31，大纲跳转 4、折叠 6、搜索 7、菜单 8、拖拽 12、拖拽边界 3）、**开发态 118 项真实 1.86.2 宿主集成用例 118/118 通过、宿主退出码 0**；本轮**未重跑** VSIX 安装态与空窗口激活路径（上表最近一次记录仍属前批产物），安装态与真机手感待发布/用户验收时补跑。修复的红绿证据（先红后绿、禁用即红）见各提交正文与用例注释。

review-loops 审查循环第 3 轮（2026-09-26，分支 `feature/65-70-outline-phase2` 工作区，未提交）：三个只读子代理分轴复核（修复有效性 / 新回归面 / 披露一致性），协调者逐条复现实测后修复。**几何族三处缺口**（真实条目的标题区原先由行文本几何启发式推断）：第 2 轮的前缀保留引入 Unicode 空白回归（全角空格/NBSP 开头的 Setext 标题在被重命名/调级后不再解析为标题）；缩进容器标记（`  - # T`、` > # T`）的标题区越界，正文与 `---` 被吞进替换区间；列表/块引用内的 Setext 标题下划线不在标题区（残留幻影下划线，多行内容时多出幻影标题）。**指针门控的作用域**：按键判据原先以 `pointerType === 'mouse'` 为前提——笔的 barrel 键释放据此绕过守卫、按残留落点写下 drop（与第 2 轮鼠标和弦同一失效模式，换输入类别）；多点触控次指针（`isPrimary=false`）缺守卫，第二指落在条目上会覆盖起始指针的会话。**搜索折叠的整串/逐字符不对称**：标题侧按逐字符折叠建偏移表、查询侧按整串折叠，上下文相关的大小写映射下（希腊文终写 sigma）标题原文直接粘贴进搜索框检索落空。**drop 锚点判据比重命名更严**（要求 Text 实例同一）导致宿主 resync/init 重发同一文本时静默丢弃写回；**重命名编辑态**在条目重建时静默退出（零写回、无痕迹）；**违规兜底重建丢搜索高亮**（搜索态下条目重建未重放命中区间）。修法一句：真实条目的标题区改由语法树 `headingSpan` 权威给出、几何启发式只作兜底（Unicode 空白不当前缀、缩进后的容器标记可识别、标记链相等即同一容器、列表项内容列续行可认）；写回不再重发容器前缀（前缀按字节留在替换区间之外）；按键判据统一为 `button`/`buttons` 掩码（不限指针类型）＋次指针守卫；搜索折叠改为整串折叠建表。验证（协调者在自己的一轮内串行实跑，工作区冻结态）：编译与类型检查通过、**1421 项 Vitest 单测（61 文件）**、**21 项启动器契约**（集成启动器 11 + 发布脚本 10）、**72 项原生浏览器回归**（表格 31，大纲跳转 4、折叠 6、搜索 7、菜单 8、拖拽 13、拖拽边界 3）、**开发态 118 项真实 1.86.2 宿主集成用例 118/118 通过**；本轮**未重跑** VSIX 安装态与空窗口激活路径（A17 行最近一次记录仍属前批产物），安装态与真机手感待发布/验收时补跑。同轮把披露与清单改准：A29 第 3 项补齐链接不可定位的枚举（含 `[`/`]`/`#`/`^`、空标题、容器内标题，并写明同名标题恒取首个匹配）且把 `|` 的静默跳转风险写明；A30 与「已知限制」的触屏条目由「机制未经实测」升级为「CDP 触摸仿真 + 浏览器回归场景 K 已实测」；AGENTS.md 的按键不变式改为「按键判据（`button`/`buttons` 掩码）不限指针类型」；A27 第 8 项的熔断诊断改为「同一次刷新至多两行——主展开集与搜索快照各一次」。真机 IME、物理鼠标、触屏手感与视觉效果仍未由用户验收。

review-loops 审查循环第 4 轮（2026-09-26，分支 `feature/65-70-outline-phase2` 工作区，未提交）：一个未参与修复的只读子代理复核第 3 轮三项修复本身（几何重写 / 按键门控 / 搜索折叠）。**搜索折叠判定正确**（720 组抽样 0 非法区间；全码点枚举确认整串与逐字符折叠只在 U+03A3 上不同、无长度差）。**几何重写回归 0 例、修复 272 例**，但发现一处**旧新同错**的残留缺口：结构前缀扫描器每层只认 ≤3 空格缩进，而深层嵌套列表项（每层 ≥4 空格）会使语法树权威范围被拒、回落启发式并吞掉正文与分隔线（720 例有效样本中旧口径错 468 例，仓库自身 29 个 md / 234 条标题 0 命中）——已改为不设缩进上限，新口径错 0 例、语料零几何差异。**按键门控**判据本身正确，但第 3 轮放宽的 drop 锚点引入一处新缺陷（P2，实测复现）：拖拽期间外部改写被去抖刷新成「序列相同但行号平移」的中间态后，`doc.eq` 只证内容等价、不证条目行号仍对应快照，释放时会把错坐标写进文档（实测 `#### 丁` 段与 `## 丙` 段被切走）——已补「条目派生来源须与起始快照内容等价」的判据（实现为按设计放弃 + `console.warn`，正常 resync 仍照常写回）。同轮补三处小项：零长权威范围（`from === to`）与倒置同判退化（防未来生产者）、`isPrimary === false` 判据收窄为只排触屏多点（避免合成 `PointerEvent` 默认值静默失效）、折叠滑块入口判据与面板入口统一。验证（协调者串行实跑，工作区冻结态）：编译与类型检查通过、**1451 项 Vitest 单测（61 文件）**、**21 项启动器契约**、**72 项原生浏览器回归**、**开发态 118 项真实 1.86.2 宿主集成用例 118/118 通过**；本轮**未重跑** VSIX 安装态与空窗口激活路径。披露（第 4 轮）：深层嵌套段整体拖到顶层时只搬字节、不重排缩进（落点会改变块结构解释）——属「拖拽不做容器重排」的既有口径，未修，记录在案；真机 IME、物理鼠标、触屏手感与视觉效果仍未由用户验收。

工单 #99 大纲视效优化（2026-09-26，主工作树）：条目整行 `cursor: pointer`（与整行点击命中区一致）、悬停行 located 浅一档高亮（`color-mix` 对 `--vscode-list-hoverBackground` 取 50% 透明度、`:not(.located)` 排除重合——最多两条高亮最少一条）、滑块能量条（0..当前档 filled 类沿途珠实心 + `::after` 填充条按 `--vsidian-outline-slider-fill` 比例铺轨，契约自「active 类唯一来源」扩为「active + filled 两类」）。验证（TDD 先红后绿，5 项新断言确认暴露后转绿）：编译与类型检查通过、**1803 项 Vitest 单测（86 文件）**、**21 项启动器契约**、**13 文件全链原生浏览器回归**（新增悬停回归 4 项：整行指针、浅档着色 alpha≈0.07、located 优先不叠加 + 悬停互斥、移出恢复；折叠回归并入能量条断言：档 5 满格全实心充轨、档 1 沿途实心/未充空心/20% 填充）、**开发态 134 项真实 1.86.2 宿主集成用例 134/134 通过**（含大纲绘制层探针）；本轮**未跑** VSIX 安装态与空窗口激活路径。悬停浅档色阶、能量条观感与真机手感待人工验收（A26 第 3 项、A27 第 2 项）。

工单 #99 可点性增量（2026-09-26，`ticket/99-outline-visual` 工作树，用户反馈「轨道和圆珠加粗、热区放大；现在不好点击」）：视觉珠 8→12px、轨道 2→3px（珠径/线高 4:1，轨道与填充条两端让位 28→30px 同步珠心）、珠按钮加透明 `::before` 外扩 5px 热区至 22×22 圆（约满 22px 行高，absolute 不占布局、珠距 32px 下互不重叠）。验证（TDD 先红后绿，3 项契约断言）：契约与面板单测 98 项、折叠回归 7 场景（新增热区行为断言：点在视觉圆外 1px 的盒角仍选档——热区失效时该点击落 row 空白且无位移不走拖拽换算，选档不发生，断言可精确证明热区生效）、悬停回归 4 项、编译与类型检查通过。加粗后的观感与热区手感待人工验收（A27 第 2 项）。

工单 #99 层级对齐引导线（2026-09-26，`ticket/99-outline-visual` 工作树，用户需求「参考 Obsidian：从展开父条目的三角中心向下延伸浅色竖线包住子标题」；Obsidian 截图经视觉子代理逐像素量测——逐级多线（level-N 条目 N-1 条）、线对齐父级 chevron 中心、1px 约 12% 黑、从父行底到末代行底、穿高亮行可见）：`outlineGuideLefts` 栈扫描算每条目**真实祖先**链（跨级标题不画幽灵槽位线，H1 直接跟 H3 时仅一条），每线一个 `span.vsidian-outline-guide` 绝对定位于条目行内（left = (祖先级-1)×10+9 对齐 chevron 中心），线段逐行渲染视觉连成整条、折叠 display:none 随行断开；颜色 `--vscode-editorIndentGuide-background`（暗色主题自动适配，回退 0.25 灰）。验证（TDD 先红后绿，6 项断言）：纯函数祖先链（逐级/跨级/兄弟重置）、DOM 结构（span 数量与 left）、CSS 契约（1px、变量配色、pointer-events:none、条目定位锚）、Chromium 绘制层（深层条目双线 computed 背景非透明、顶层无线、折叠后 offsetParent 为 null 断线）；全量 **1810 项 Vitest 单测（86 文件）**、**13 文件全链原生浏览器回归**、编译与类型检查通过。引导线颜色深浅与主题适配观感待人工验收（A26a）。

工单 #103 无选区围栏切换幂等修复（2026-09-26，主工作树，用户报告 `|word` 加粗后光标停在 `**` 之前、再按叠加出 `******word**`）：`inlinePlan` 无选区经 `wordRange` 扩词包裹后原规划只含 `changes` 不带 `selection`，光标落在开围栏外侧，下一次按键既不命中 `matchingSpan` 取消分支（光标不在围栏节点内）又在星号处取不到词，落入「无词插空对」分支产生叠加；修复为扩词包裹附带 `selection`（anchor 落开围栏之后，inlineCode 按实际定界符与补位空格长度计偏移），`|word` → `**|word**`，再按命中取消分支，`word` ⇄ `**word**` 两态往返。bold / italic / strikethrough / inlineCode 共用该路径一次覆盖；有选区两态与空白空对插入不变。核验关联操作：link 无选区已是两态（`[word](|)` 再按取消）；wikilink / inlineMath 按设计插空结构不扩词，连按嵌套属插入语义（#103「关联行为」节，如需两态化另行开票）。验证（TDD 先红后绿，双层新用例确认暴露后转绿）：规划层 `formatOperations.test.ts`（四种围栏包裹后光标位置 + 再次切换还原）与生产链路层 `formatInteraction.test.ts`（jsdom 真 CM6 光标映射，按-取消-再按三连往返）；**1895 项 Vitest 单测（95 文件）**、**34 项 node --test 启动器与发布脚本契约**、**14 文件全链原生浏览器回归**（含快速操作条原生点击与绘制）、编译与类型检查全部通过，日志落盘 `.vscode-test/`（`unit-fence-fix.log`、`browser-fence-fix.log`）。真实键盘 Ctrl+B 连按的两态手感与光标观感待用户验收；CHANGELOG 条目随 PR／下版发布步骤补记。

工单 #153 撤销分段改为时间停顿驱动（2026-09-27，`ticket/153-undo-segmentation-by-time` 工作树）：撤销粒度此前由 webview 出站节奏决定且为 ack 往返事件驱动攒批，中文 IME 几乎必然攒出不可预测长段（一次 Ctrl+Z 撤掉远超预期）。按票内冻结规格实施：连续输入停顿 ≥500ms（`UNDO_SEGMENT_PAUSE_MS` 常量，验收可调）或用户主动移光标（点击/导航键，含 Shift 选区移动）即开新撤销段，每段独立一笔 edit.request = 一条宿主 undo 记录；IME 组合进行中不切段（组合间停顿在 compositionstart 捕获阶段回看判定，切分点最早落在上一组合提交之后），单次组合净输入仍一笔事务；触碰暂缓/组合攒批继续承担传输合并但不再决定撤销分段——分段边界以切分点记录在暂缓集内（`deferredSegments` 与 `deferredLocal` 平行维护），ack 收敛后 `sendDeferredLocal` 按切分点拆多笔依次出站（队首段出站、余段留守，每段 ack 后出下一段），两笔坐标依次映射；#148 守卫的多段在途状态天然被 `hasUnlandedLocalEdits` 覆盖，history.request 恒晚于全部段落地。验证（TDD 先红后绿）：新增 `undoSegmentation.test.ts` 9 例可控时钟（fake Date/timers）用例，先确认 5 例分段缺失红灯后实现转绿，另补 1 例钉住「组合中 compositionupdate 长停顿后到达不得拆段」的原子性边界（实现初版确有此漏洞，先红后绿）；**2852 项 Vitest 单测（137 文件）**、**24 套件原生浏览器回归**（含 symbolInput 的 Ctrl+Z/#148 断言与 taskClick、tableCaret undo-redo-text 场景）、**开发态 180 项真实 1.86.2 宿主集成用例 180/180 通过、宿主退出码 0**（undo 家族：转发链路、全局 undo/redo、C-5、#148 竞态守卫全部通过），编译与类型检查通过，日志落盘 `.vscode-test/`（`unit-t153-final.log`、`browser-t153-final.log`、`integration-t153-final.log`）。真实 IME 连续输入的撤销体感与 500ms 阈值手感待用户验收（A44）。

jieba webview 装载修复（2026-10-01，`wt-jieba-roots` 工作树，用户真机报障「已下载资源在编辑器中加载失败，回退内置引擎」）：根因是 webview 资源服务的 localResourceRoots 许可面从未包含 globalStorage——`asWebviewUri` 生成的资源 URL 被 VSCode 资源服务 AccessDenied 拒绝（1.86.2 实测 globalStorageUri 即 `vscode-userdata:` scheme，与宿主版本无关），#239 的装载路径自落地起在任何宿主下均未真正走通。修复为 `editorResourceRoots` 常驻放行 `globalStorage/jieba-wasm` 子树。验证（TDD 先红后绿）：新增集成用例「jieba 端到端：globalStorage 资源经 webview 资源服务装载生效」走真实链路（设置页消息触发宿主 jsdelivr 下载 + sha256 校验落盘 → wordSegment.state 广播 → webview 动态 import + wasm init → `view.state.jiebaEngine === 'jieba'`），红灯期失败信息与用户症状逐字一致（`Failed to fetch dynamically imported module: https://vscode-userdata+...jieba_rs_wasm.js`），修复后定向用例通过（22.7s）；全量 Vitest 单测、编译与类型检查结果见当轮提交正文。**此前 #239 真机「切换 jieba 引擎」的人工验证结论需作废重验**（彼时引擎恒回退 builtin，粒度变化从未真实发生）；用户真机复验路径：设置页切 jieba 引擎 → 等待下载完成通知 → Ctrl+Left/Right 在连续中文段逐词跳转（粒度应与 builtin 不同）。

#296 引用块内表格（2026-10-02，`vsidian-wt/blockquote-table-296` 独立工作树，用户报障「引用块内表格装饰不生效显示为源码；引用块内插入表格直接落成顶层」）：三层缺口同根修复——装饰层网格计划放行 QuoteMark 并以前缀替换等宽空格的零偏移口径解析（剥除方案被无边界纯空白行 ` | | ` 的 TDD 既有用例推翻）、创建层复用 listPrefix 形态学保持容器层级、结构层行身份携带 prefixLen 使插删行列补前缀。验证（TDD 先红后绿，21 个新用例：装饰 7 + 创建 8 + 结构 11 分组迁移计数）：全量 Vitest 单测 4954 项、编译与类型检查、浏览器回归全脚本（125.56s）、样式契约 8 项检查、集成测试结果见当轮提交正文（含新增绘制层用例「引用块内表格网格化绘制」：三张引用表 9 行 12 格 + cellVisible/gridDisplay/表头底色断言）。**引用竖条与网格组合观感、多层引用表格视觉、引用内列表表格缩进对齐尚无人工记录**（A56）。

#296 审查轮（review-loops 高强度，同日）：三只读子代理交叉审查 + 主代理核实，确认九项缺口并修复——两项 P1（格内编辑防护层对引用表整体失效：Enter 原生换行拆表、跨格选区键入吞字；无边界引用行 `> a | b` 的结构编辑前缀串位：插列管道落 `>` 前、删列吞 `>`、列移动/剪贴板格值被 `> ` 污染）、两项 P2（引用表格区格式化/快速操作静默 no-op；创建层裸标记 `-|` 粘连与正文行右段脱离引用块）、多项 P3（裸 `>` 紧贴、IME 收尾锚点、测试缺口）。修复核心：格切分函数（splitTableRowCells 族）内建 prefixLen 参数（blank + 首格 from clamp 到前缀右端）取代散装 blank 接线、editableGridCellAt 的分隔行查找按名遍历跳过 QuoteMark、canonical 重建补前缀、创建层三处保底；顺带修复基线缺陷「顶层无边界行插列静默无效」。25 项新契约测试先红后绿；全量单测 4982、browser 全脚本与集成全量（含新用例「引用块内表格格内编辑防护」）结果见当轮提交正文。A56 新增第 ⑥⑦ 待验点（引用表格内 Enter 观感、无边界引用行的结构操作）。

#296 渲染断裂修复轮（同日第三轮，用户真机验收 A56 报障「严重渲染问题：一表拆两块、垂直错位、列序颠倒、引用竖条丢失」，按 diagnosing-bugs 技能流程执行）：Playwright Chromium 加载夹具同款内容复现（与真机截图同构：三列表拆「双列块+单列块」、两列表拆两个单列块、首列被挤至右块），裸 CM6 隔离实验钉住根因——**CM6 对行首 Decoration.replace 固有产出 contenteditable=false 空占位 span，grid 行内是 grid item 抢占格位**（与装饰发射无关、无法从源头消除）；另两项并存：网格行通用规则的 padding:0/box-shadow:none 覆盖引用竖条（#42 引入）、tableGridLineDeco 丢别名桥（.HyperMD-quote 不命中网格行）。**自动化全绿仍漏过的教训**：集成断言是 elementFromPoint 命中与 gridDisplay（存在性），抓不住布局错位——本轮新增浏览器脚本 blockquoteTablePaint 把「同行格同水平带、列序=源列序、行高不翻倍、竖条 computed 值」钉进绘制层。修复三层：前缀 mark 化（vsidian-table-prefix 排除出 grid 放置 + replace 空占位 CSS 隐藏 + 列表圆点 absolute）、竖条恢复（删通用规则抹平声明 + quote-line 组合规则）、别名桥补齐。验证（TDD 先红后绿：jsdom 5 红 + CSS 契约 2 红 + browser 4 红转全绿）：全量单测 4989/4989、compile+tsc、样式契约 8 项零失败（清单 161 条含新增 live-table-prefix 双语条目）、browser 全量与集成 core 组结果见当轮提交正文；五场景截图经视觉子代理复核（对齐/竖条/圆点/列序逐项判定）。**真机 A56 ①-⑦ 待用户复验**（此轮修复正是针对 ①②③⑦ 的断裂形态；⑥ 格内 Enter 与 ④⑤ 编辑/创建行为不受此轮影响但同批验收）。

#371–#373 Live 表格列宽三票合一（2026-10-05，`vsidian-wt-371` 独立 worktree，分支 `feat/371-373-live-table-column-height`，提交 d091d686 → 7ec68321 + dce9a5d8 → ba1f6626 → d9349f74；来源三票 #371 短列可读下限 / #372 两列离表高度优化 / #373 多列与大表预算，PR #383 合并交付）：修复内容三层——①静态 48px 最小列宽改造为随字号/盒模型变化的短列可读下限（`tableColumnWidth` 纯数据输入 `readability`，视图层 `tableMetrics` 探针测量注入，缺省 48px 回退不变式钉住），采样口径对齐「可见文字」（别名/链接文字域计显示文字、格式标记与反引号剥离、widget 有界回退 6 单位）；②光标/选区离开整表后一次有界搜索按整表高度优化列宽（评分 = 逐行最大折行之和、两列粗搜+细搜候选 24、轻量基线必在候选集内不劣于、同分决胜逐字节确定、IME 组合期零搜索零发布）；③三列及以上经统一入口走多列通道（阈值贪心转移、候选 32、列数上限 12），超预算（格评估 20000）确定降级为可读轻量计划不重试；发布四元组（表格身份/文档引用/列数/度量签名）复核，零写回零宿主消息零撤销记录。验证（TDD 三轮先红后绿，红灯日志留档 `D:\CODE\Project\_ForExplore\vsidian-371-t01t03\logs\`）：T01 全量 vitest 6203 例 → T02 6239 例（含销毁回收契约）→ T03 6257 例全绿；node --test 启动器契约 121 例；浏览器套件 tableCaret/blockquoteTablePaint/tableCellLive/tableEmbed 定向四套件逐票绿、T03 四套件串行全绿，绘制层断言覆盖默认与 24px 大字号下限>48px、六字标签折两行非逐字竖排、字号注入后 min px 增大、窄容器列宽和≤网格、退出后真实总高度低于轻量基线（#373 设计样例严格下降）、表内键入/Tab/矩形拖选/真实 IME 搜索为零、退出恰好一次零写回；style-contract baseline + 八项双检查逐票全绿（`live-table-grid-row` 条目双语描述对齐字号感知下限）；性能证据 `docs/perf/2026-10-table-height-opt.md`（纯计算冷 0.8–1.7ms、千行确定降级 0 候选 0 评估、键入中位 0.4–0.6ms 与表规模无关、挂载格数视口量级）；CI Linux 字体度量量子化致 README 冻结样例高度断言失败，d9349f74 改「不劣于轻量基线 +1px」契约后本地双绿（本地六种 CJK 字体两 fixture 均 -42/-63px，机制对字体不敏感、边缘在阈值）。**真机 A57 ①–⑦ 待用户复验**（真实中文 IME 组词期间列宽稳定、物理鼠标点选与控件命中、大字号/窄面板观感、README 引用表六字标签折两行、离开编辑后表格变紧、字号变化后下限跟随、布局零写回体感）；千行表降级与估算/真实折行度量差等已知边界见批次节。验收期间用户反馈「把手拖拽、整行、整列删除后，立即一次完全重算」——同日补丁落地（诊断实证活动态删行与非活动把手拖排两条零重算缺口，`requestTableReworkOptimize` 事务效果 + 调度层 `pendingForce` 豁免活动检查消费，tableCaret `height-optimize-rework` 场景先红后绿；详见批次节补记段），A57 观察点扩至 ①–⑧。

| 项目 | 状态 | 当前证据或缺失条件 |
| --- | --- | --- |
| A1 | 用户复验发现中文误暂停，已修复并补自动回归；待真实 IME 复验 | 2026-09-25，联合工作树 F5 中文确认后误报外部修改；已忽略 VSCode 无内容变更的脏状态事件。真实 DOM 候选经 WorkspaceEdit 保存回读在 1.86.2 与本机 1.139.0 定向验证通过；物理候选窗和 Esc 仍待复验 |
| A2 | 待验证 | 尚无真实输入设备操作记录 |
| A3 | 待验证 | 尚无真实输入设备操作记录 |
| A4 | 待验证 | 尚无真实输入设备操作记录 |
| A5 | 待验证 | 尚无真实输入设备操作记录 |
| A6 | 待验证 | 尚无真实输入设备操作记录 |
| A7 | 待验证 | 尚无真实输入设备操作记录 |
| A8 | 待验证 | 尚无真实输入设备操作记录 |
| A9 | 待验证 | 尚无真实输入设备操作记录 |
| A10 | 待验证 | 尚无真实输入设备操作记录 |
| A11 | 图片显示已目视确认；缺失图待验证 | 2026-09-24，远程 Vsidian 截图显示 sample.svg；尚未触发缺失图重试 |
| A12 | 按名双链单击通过；其他形态待验证 | 2026-09-24，新 VSIX 重载后用户在远端 live 单击“目标笔记”并成功打开；路径、别名和标题仍需逐项操作 |
| A13 | 待验证 | 尚无真实输入设备操作记录 |
| A14 | 待验证 | 尚无真实输入设备操作记录 |
| A15 | 待验证 | 尚无真实输入设备操作记录 |
| A16 | 跨行选区与中格原生光标回归通过；真实输入设备待复验 | 2026-09-25，用户再次发现中格删空后连续打字会把原生光标画到右格，导致退格无效；已在 1.86.2 和 1.139.0 真实宿主定向验证中格文字节点内光标、连续输入、退格和保存回读。物理拖选、点击、键入及中文候选窗仍待复验 |
| A16a | 用户验收不通过；按 #72–#75 重做，待复验 | 用户指出新增入口常驻、样式不符、把手无法拖动；旧绘制层与合成拖动测试不能替代真实操作验收 |
| A16b | 用户验收不通过；按 #72–#75 重做，待复验 | 用户要求矩形整格高亮、独立 Markdown 复制、满行满列结构删除、表头晋升及末行删尽；旧线性选区契约不符合要求 |
| A17 | 便携版安装与隔离安装态回归通过；日常交互待验证 | 2026-09-25，最终 VSIX 安装态 88 例回归通过（**不含大纲二期 #65–#70；其安装态回归待发布/验收时补跑**）；本包在日常使用窗口的交互仍待人工复核 |
| A18 | 连接、安装、首屏、写回、模式切换及按名双链通过；其他交互待验 | 2026-09-24，Windows 1.86.2 Remote SSH 0.108.0 已连 CentOS 7.9；远端首屏截图，磁盘确认中文输入和任务勾选写回，用户确认双链单击打开目标；双模式截图暴露阅读标题字号缺陷 #30，同一修正包已装入远端扩展目录，待窗口重载后目视复核 |
| A19 | 待验证 | 尚无另一台 Windows 的执行结果 |
| A20 | 标记显形手感已通过 | 2026-09-24，用户在 F5 扩展开发宿主针对标记范围与标题例外反馈「通过」；真实 1.86.2 宿主的标题正文光标用例通过 |
| A21 | 排版对照自动化通过；用户目视复核待验证 | 2026-09-24，#32 排版统一后真宿主 1.86.2 集成探针实测两模式正文字体族/字号/行高/左留白逐项一致（数值见 A21 阶段结果）；连续切换的目视手感仍待用户复核 |
| A22 | 入口与生命周期集成实测通过；页面目视与重启回读待人工 | 2026-09-24，#33 真宿主 1.86.2 集成 3 例通过（命令/工具栏入口、无文档打开、关闭重开、不改文档与撤销历史、保存回读与广播）；空窗口激活实测：命令执行前 isActive=false、执行后激活，contributes.commands 自动派生生效，无需显式 activationEvents。设置页空状态文案与重启 VSCode 后回读仍需人工执行 |
| A23 | 表格段首行号绘制回归通过；目视与真实重启回读待人工 | 2026-09-25，用户复验发现表格分隔行编号重叠，已改为安全表格仅显示段首行号，抓手避开行号；自动覆盖多表编辑、滚动返回与开关切换（含 #34 的行号随动、开关持久化、阅读无行号、大文档有界 DOM 基线）。行号列采用流内布局，已无旧版宽编号压缩；真实重启和滚动手感待复验 |
| A24 | 待验证 | #38 三态按钮与全局记忆尚无真实操作记录 |
| A25 | 数据与绘制证据集成回归通过；目视与鼠标交互待验证 | #65 大纲行内透传的 plainText/spans 对拍、字重与颜色 computed 证据已入集成用例；标记渲染观感、主题切换跟随与不可点交互仍待人工 |
| A26 | 待验证 | #66 大纲跳转与常驻高亮尚无真实鼠标点击与滚动操作记录；#99 悬停视效（第 3 项）同待真机验收 |
| A26a | 待验证 | #99 层级对齐引导线（逐级多线、跨级无幽灵槽位、折叠断线）观感待人工验收 |
| A27 | 待验证 | #67 折叠滑块与手动折叠尚无真实鼠标与拖拽操作记录；#99 能量条填充（第 2 项）同待真机验收 |
| A28 | 待验证 | #68 工具条与标题搜索尚无真实输入（含 IME）与点击操作记录 |
| A29 | 待验证 | #69 右键菜单尚无真实鼠标右键、剪贴板粘贴核对与物理键盘操作记录 |
| A30 | 待验证 | #70 拖拽排序尚无真实鼠标拖动手感与视觉指示复核记录 |
| A38 | 待验证 | #105 高亮双模式渲染、显形手感与主题色观感尚无人工记录 |
| A39 | 待验证 | #106 分割线双模式渲染、显隐手感与插入操作尚无人工记录 |
| A40 | 待验证 | #123 符号自动补全：触发/越过/空对删除/设置开关的自动化回归已过（2026-09-27，单测 2301 项 + 浏览器 19 套件含 symbolInput 25 场景 + 集成 3 例，报告 `.vscode-test/integration-dev*.log` 与 `out/test/browser-runs/`）；真实中文 IME 候选窗、物理键盘连续输入手感与设置页开关操作尚无人工记录 |
| A41 | 待验证 | #124 选区包裹：真实键盘选择/连续叠加/跨段空行/代码抑制/表格局部选区/粘贴与 IME 边界/设置开关的自动化回归已过（2026-09-27，单测 2384 项 + 浏览器 symbolInput 35 场景 + 集成 3 例，报告 `.vscode-test/integration-dev*.log` 与 `out/test/browser-runs/`）；**IME 修复补充回归已过（2026-09-27，选中文字经 IME 定稿提交单个起始符号的包裹重建/连续叠加/弯引号/完整对不补，单测 2452 项 + 浏览器 symbolInput + 集成「选中+IME 包裹+一笔写回+撤销恢复」1 例）**；真实鼠标跨段拖选的视觉观感（多段包裹后仅首段有选区高亮属已知呈现边界）、**真实中文 IME 候选面板下选中文字提交全角起始符号（（ 【 《 「 『 “ ‘）的包裹手感**、物理键盘连续输入手感与设置页开关操作尚无人工记录（注意：跨段拖选后经 IME 输入不包裹——CM6 对跨行选区在组合开始即删除，属既有行为边界） |
| A42 | 待验证 | #125 围栏内 Tab 越界：两步越界/嵌套逐层/表格格内先越界后切格/正文与代码块缩进回落/Shift+Tab 原行为/多光标与选区不接管/设置开关的自动化回归已过（2026-09-27，单测 2437 项 + 浏览器 symbolInput 50 场景 + 集成 3 例零写回断言，报告 `.vscode-test/integration-dev*.log` 与 `out/test/browser-runs/`）；物理键盘 Tab 手感（两步节奏、长围栏越出后滚动跟随）与设置页开关操作尚无人工记录 |
| A43 | 待验证 | #155 设置页视觉刷新：独立滚动（主区滚动侧栏静止）、分组容器色差、布尔拨动开关、快捷键页对齐 Obsidian（筛选签/捕获签/⋯菜单）的自动化回归已过（2026-09-27，单测 2720 项 + 浏览器 24 套件含 settingsPage/keybindings 重写套件——绘制层断言覆盖滚动独立、容器色差、开关形态、捕获签真实键盘流与提交竞态 + 开发态集成 179 例退出码 0，报告 `.vscode-test/integration-dev.log` 与 `out/test/browser-runs/`）；后续小改（样式参考总分页签、说明框 callout 形态、详细查询两列独立滚动、设置项依赖灰化）回归已过（2026-09-28，单测 2735 项 + 浏览器 24 套件（含依赖灰化真实点击路径：关卡→子项禁用灰化→开卡→解灰且值保留）+ 开发态集成 179 例退出码 0，报告 `.vscode-test/integration-dev.log` 与 `out/test/browser-runs/`）；明暗主题下双滚动条与容器色差观感、色差基调候选变量族切换、拨动开关观感、真实键盘两段键位录制手感（Ctrl+K Ctrl+B 节奏与 Esc 取消）、说明框观感、样式参考总分页签切换（默认落总表、定位条目直进详细查询）、详细查询两列独立滚动手感与依赖灰化观感（关卡片后子项灰掉、重开解灰且值保留）尚无人工记录 |
| A44 | 待验证 | #153 撤销分段改时间停顿驱动：停顿边界独立撤销单位/阈值内暂缓输入合并传输/组合内不切段/组合间按时间分段/点击与方向键开新段/#148 守卫不回归的自动化回归已过（2026-09-27，单测 2852 项含新增 undoSegmentation 9 例 + 浏览器 24 套件 + 集成 180 例含 undo 家族，报告 `.vscode-test/unit-t153-final.log`、`.vscode-test/browser-t153-final.log`、`.vscode-test/integration-t153-final.log`）；2026-12-13 补测跨宿主确认的连续键入：输入「甲」，停顿至少 500ms，再连续输入「乙丙」，按一次 Ctrl+Z 应保留「甲」，重做一次应恢复「甲乙丙」。**真实中文 IME 连续上屏与 500ms 阈值的体感**、点击/方向键移光标后撤销开新段的真机手感尚无人工记录（点击开新段不区分光标是否实际移动——mousedown 原地点击同样开新段，真机手感一并验收），验收按真实手感校准仅调 `UNDO_SEGMENT_PAUSE_MS` 常量；**范围边界（验收者须知）**：webview 失焦时经 VSCode 菜单/命令面板触发的宿主侧全局 undo 不经过 webview 端 #148 竞态守卫——该路径不在守卫覆盖内，与 #148/#153 工单范围一致，非本次回归 |
| A45 | 待验证 | #148 undo 竞态守卫与 #149 嵌套围栏 flanking：竞态时序（编辑未落地时撤销暂存、确认后按序出站）与真宿主用例已过（2026-09-27）；**真实 IME 快速输入后立即 Ctrl+Z 的手感**（意图暂存至落地确认，理论上限为一次 ack 往返延迟）尚无人工记录；#149 的 **`*` 系外层紧贴汉字组合（如 `看**==词==**的`）在 Obsidian 的实际渲染对照**尚无人工记录——本票按冻结基准未放宽 `*` 系（两视图现状一致为外层裸源码+内层渲染，契约测试钉住一致性），若实测后决定放宽需另行工单；汉字紧贴嵌套高亮（`跨格==**建立**==选区后`）的真实观感一并验收 |
| A46 | 待验证 | #150 表格格内双链/图片/公式网格布局：格内 widget 嵌套与绘制层几何断言（渲染元素格盒内、同行两格同顶、拖选矩形、Tab 落点）的浏览器回归已过（2026-09-27，tableCaret 67 项 + 单测 8 例）；**真实鼠标/IME 下样例表格观感**（`\| 三[[a b]] \| 四 \|` 行列对齐、格内图片/公式的边框包裹）尚无人工记录；Mermaid 图形围栏在表格格内维持现状（票内未涉及，围栏形态在表格源行内不构成 FencedCode 节点） |
| A47 | 待验证 | #151 符号补全右邻抑制：抑制矩阵（右邻词字符/标点/空白/闭合类 × 全部符号项）与浏览器端到端（真实键盘右邻矩阵、双链骨架两键成型、IME 提交同口径）已过（2026-09-27，单测 37 例 + 浏览器 6 条）；**真实 IME 输入手感（候选干扰下的补全行为）**尚无人工记录；行为收敛确认：行内/块级代码内右邻词字符时括号同样不再补（与 VSCode 一致，口径不豁免代码上下文——若有用户依赖旧「代码内无条件补」习惯，属预期收敛） |
| A48 | 待验证 | #152 普通链接/图片含空格目标：形态学与双视图渲染矩阵、宿主目标传递（字面目标不丢空格）、危险协议拦截已过（2026-09-27，单测 30 例 + 浏览器全量 24 套件）；**真实鼠标下含空格目标的 Ctrl+单击跳转、渲染态普通单击与图片装载**尚无人工记录；取舍确认：标签含反斜杠（如 `[a\_b](c d.md)`）维持源码降级（转义归标准层，两视图一致，与 Obsidian 可能存在细微差异） |
| A49 | 待验证 | 块引用双链 `#^` 语法样式（#154 验收反馈追加，非六票票内）：`[[笔记#^块ID]]` 及别名组合（`[[目录/笔记#^id\|显示]]`）在 live/reading 双视图渲染为链接——无别名显示 `路径#^块ID`、别名优先（#159 起单击进一步定位到目标块首行，见 A50）。降级边界：路径裸含 `^`、标题文本含 `^`（非 `#^` 开头）、空/越集块 ID（仅拉丁字母/数字/连字符）整条按原文显示。形态学契约由 wikilinkParse 20 例钉住（2026-09-28，全量单测 3002 例绿）；**真实鼠标下双视图渲染观感与单击行为**尚无人工记录 |
| A50 | 待验证 | #159 wikilink 锚点跳转：`[[笔记#^块id]]` 点击跳到目标块首行（目标新建或已有 Vsidian 面板均经 view.locate）、`[[#标题]]` / `[[#^块id]]` 本文件跳转（可带别名，显示默认锚点原文）、缺失块 id 打开后提示的自动化覆盖——形态学合法/非法矩阵、findBlockOffset 矩阵（围栏内不命中、CRLF、列表块尾、块首=开围栏行、多命中取首）、双视图装饰与点击上报单测已过（2026-09-28）；集成跳转用例已追加（合并后统一跑）；**面板重载补发改送达确认制（2026-09-28 验收反馈修复）**：webview 应用定位后回 `view.locate.ack`（offset 对账，陈旧 ack 不误清），宿主只补发「从未送达」的定位意图，已送达定位的重载恢复走持久化状态（定位点随 locateOffset 落盘；Live 视口中心源码偏移与滚动像素独立保存、纯光标移动亦记忆，隐藏或卸载时同步写入）——此前历史程序定位会在任意后续重握手时被重播，把用户已手动离开的视口拉回旧定位点；documentSession 单测 4 例钉补发边界、集成用例钉重载恢复最后导航点与幂等，Mermaid 实际布局夹具钉切页前后视口中心源码行；**真实鼠标下跳转落位观感（长文滚动到块首、页内往返）、缺失块 id 提示文案观感、跨文件跳转后切回原文档的视口落点**尚无人工记录 |
| A51 | 待验证 | #160 普通链接锚点定位：fragment 拆分（含空格路径矩阵、%编码、`#` 页内、`./a#b.md` 已知边界、外部 scheme 不接管）与宿主分类契约已过（2026-09-28，linkTarget 28 例 + linkInteraction/looseLink 上报通道矩阵）；**真实鼠标下锚点跳转的滚动定位观感（Vsidian 面板 view.locate）、缺失标题警告弹出**尚无人工记录；`#^块id` 形态的普通链接 fragment 经 #159 同源块定位器定位到块首行（批次合并时接通） |
| A52 | 待验证 | #163 验收反馈：块 id 双形态与独立行默认写入——自动生成改为块尾行后空一行写独立行 `^id`（6 位随机 `[a-z0-9]`、全文已有 id 双形态收集查重避让）；识别是**增集**：既有行尾 ` ^id` 与手写独立行 `^id`（空行隔开或紧贴）都继续被识别、跳转与复制复用（不剥夺手写选择权）。findBlockOffset 独立行归属上方块矩阵（空行隔开/紧贴/围栏闭行归属整个围栏/文件头悬挂不命中/列表块/CRLF/双形态混合取文档序首）、jsdom 写入与复用、浏览器 blockMenu 8 场景（含独立行补写对拍）已过（2026-09-28）；**真实鼠标下独立行 id 的补写观感（块后多出空行与 `^id` 行）、撤销一步还原、粘贴链接回跳闭环**尚无人工记录 |
| A53 | 待验证 | #163 验收反馈三件呈现改进——①块 id 标记淡化：live 侧行尾与独立行 `^id` 双形态 `color-mix` 正文前景 45% 混入（相对正文色变换、适配自定义字体颜色、明暗主题单规则）、阅读侧渲染前剥离隐藏；②跳转目标高亮：双链/普通链接锚点跳转后目标标题/段落整体覆盖半透黄（`--vsidian-anchor-flash-background` 变量暴露可覆盖），用户任意操作（点击/滚动/按键/切走页面）后消失（定位自身程序滚动 300ms 时间窗不误清）；③设置页分组重组：编辑器大杂烩拆为编辑器（行号）/符号输入/代码块/图片五组（键名零迁移），图片子路径在同目录模式灰化禁改（dependsOnEnum 防呆）、图片粘贴文件名 percent-encode 解码后再清洗（中文剪贴板名不乱码）。单测（liveBlockId/blockIdStrip/anchorFlash×3/分组与灰化/解码矩阵）与浏览器（blockMenu 场景 I 双形态淡化 + anchorFlash 4 场景）已过（2026-09-28）；**真实鼠标下淡化观感（明暗主题与自定义字体色）、高亮黄色观感与消失手感、五分组导航与灰化联动、真实剪贴板复制中文文件名图片粘贴落盘名**尚无人工记录 |
| A49 | 待验证 | 块引用双链 `#^` 语法样式（#154 验收反馈追加，非六票票内）：`[[笔记#^块ID]]` 及别名组合（`[[目录/笔记#^id\|显示]]`）在 live/reading 双视图渲染为链接——无别名显示 `路径#^块ID`、别名优先；单击打开目标文件但不滚动定位、不弹「未找到标题」警告（块级定位跳转属二期）。降级边界：路径裸含 `^`、标题文本含 `^`（非 `#^` 开头）、空/越集块 ID（仅拉丁字母/数字/连字符）整条按原文显示。形态学契约由 wikilinkParse 20 例钉住（2026-09-28，全量单测 3002 例绿）；**真实鼠标下双视图渲染观感与单击行为**尚无人工记录 |
| A54 | 待验证 | 表格三缺陷修复（2026-09-28 用户报告：拖选蓝高亮/空行首格退格不删行/填充空格暴露）：浏览器真实鼠标键盘回归已过（tableCaret 新增 region-drag-live-selection、empty-row-realclick、empty-cell-padding 三场景，71 项全绿；全量单测 3040 项，含 #12 旧契约两条断言按新语义更新——空内容格填充空白守恒、纯空白输入被拒）；**真机手感尚无人工记录**：①跨格拖选过程中格内文字应只有矩形蒙版与边框、无蓝色逐字高亮（首格内拖选与拖出表格恢复原生选区不变）；②真实点击空行首格（任意落点）退格应直接删除该行；③清空一格后按退格应无反应（不删填充空格）、左右方向键应一步切格（不逐位经过空格）；空格里键入空格无效果属预期（填充透明） |
| A55 | 待验证 | 表格拖选蒙版断裂与格对格粘贴（2026-09-28 用户报告）：①满列→整表扩张拖选中蒙版断档修复——蒙版类改由网格装饰托管（region-drag-fulltable-mask 场景逐帧断言不回退——含 0 帧全程单调，瞬断与部分回退一并抓；探针复现过「第一列整列消失直到松手」的实锤已删）；②格对格粘贴四决策落地（region-paste-grid 场景：同尺寸逐格替换、表头包装剥掉、越界扩表、粘贴后蒙版退场；单测 parseTableRegionClipboard/planTableRegionPaste 10 例——review-loops 轮补非规范源形态负界面：无尾管道分隔行扩列重建、非扩列不规范化选区上方行）。review-loops 修复：分隔行扩列按原对齐重建为显式边界（无尾管道形态曾产非法声明致整表降级）、粘贴 IME 组合期守卫。自动化全绿（最终全量单测/浏览器/集成 4 分片，报告 `.vscode-test/final-*.log`）；性能边界记录：千行表满列拖选实测 8.1ms/步（未超帧预算，典型表无感；若真机大表拖选有卡顿感再开优化票）；**真机手感尚无人工记录**：③3×2 表从 (1,1) 竖拉满列再横拉整表，拖选中第一列蒙版应全程保持（对照横后竖路径本就正常）；④格区复制 2×2 后在另一表格拖选 2×2 粘贴应逐格替换（源表格首行作为数据落入目标，无表头包装残留）；⑤粘贴 3×3 源到 2×2 选区应向表尾扩行；⑥粘贴普通文本（非表格）到格区仍落左上格、单格内粘贴表格仍是文本（触发边界：仅格区选区） |
| A56 | 待验证 | 引用块内表格（#296，2026-10-02 用户报障 + 同日 review-loops 审查轮）：引用块内表格网格化、容器内插入保持层级、结构编辑补前缀三层修复，审查轮补齐格内编辑防护与无边界行结构操作。自动化全绿（新增 46 单测含审查轮 25 项 + 集成用例「引用块内表格网格化绘制」与「格内编辑防护」；详见「当前执行记录」末两段）；**真机观感尚无人工记录**：①引用块内表格应呈网格形态（竖线与分隔行隐藏），引用竖条与网格背景同时可见、不互相挤压错位；②多层引用（`> > `）表格缩进与竖条逐层对齐；③引用内列表表格（`> - `）表头标记与续行缩进对齐内容列；④引用块内光标进入 `>` 前缀可编辑（显形），离开恢复隐藏；⑤引用块内空行上「创建表格」产出带 `> ` 前缀的表格且引用块视觉连续（分隔空行带 `>`）；⑥引用表格格内 Enter 应在格内换行（同格两行显示），表格行不被拆散、引用层级不丢；⑦手写无边界引用行（`> a | b`）的表格上网格化与插列/删列应正常（新列带边界管道、`>` 保留、格内容不带 `>`）；⑧引用表跨格拖选应有矩形蒙版（修复轮后）；⑨首/末格边界四向方向键进出表格（含外部贴边直达格内容）；⑩删除某行 `>` 后整表回退源码（live 与阅读一致），补回 `>` 恢复网格；⑪格内起点拖选跨格（先点格落光标再拖）时 `> ` 前缀不得显形进入选区（扩选到行首仍应显形可编辑）；⑫引用表内右键：菜单为表格场景（格式/段落/插入簇置灰）且选区/矩形蒙版在菜单打开与关闭后均保持（点选区外右键仍按平台惯例重定位）；⑬设置页「实验性功能 → 表格行为 → 块内表格渲染」关闭后引用/列表内表格在实时预览按源码呈现、重开恢复网格；阅读模式不受该设置影响（始终渲染表格）；设置保存与重开回显；⑭拖拽把手交换列/移动行后引用符号不显形、网格保持（光标跟随原格内容），移动后撤销同样不显形 |
| A57 | 待验证 | Live 表格列宽三票合一（#371/#372/#373，2026-10-05，PR #383）：短列可读下限随字号适配、离开整表后按整表高度优化列宽、多列与大表预算降级。自动化已过（三轮 TDD 先红后绿：全量 vitest 6203→6239→6257 例、启动器契约 121 例、浏览器四套件 tableCaret/blockquoteTablePaint/tableCellLive/tableEmbed 定向绿且 T03 串行全绿、style-contract baseline + 八项双检查逐票绿、性能报告 `docs/perf/2026-10-table-height-opt.md`；详见「当前执行记录」末段）；2026-10-05 验收反馈补丁：把手拖拽重排/删整行/删整列后立即一次完整重算（活动态与非活动表两路径，见批次节补记）。**真机观感尚无人工记录**：①真实中文 IME 组词期间列宽应稳定（不重排、不跳动），组词定稿且仍在表内仅局部更新；②物理鼠标点选各格与控件（行列把手、新增行列窄条）命中应正确，列宽变化后不偏移；③大字号（如 24px）与窄面板下短标签应按约三字一行折行而非逐字竖排，面板收窄列宽和不超网格、恢复后下限重新生效；④README「引用与反链」两列表的六字短标签应折成两行且内容不被裁切；⑤光标/选区离开整张表格后表格应明显变紧（整表高度下降），表内切格/键入时列宽不得跳动，同内容再进出不重复抖动；⑥修改编辑器字号后下限应跟随变化（不再固定 48px 观感），字体变化亦生效；⑦列宽自动调整应零写回——源文本不 dirty、Ctrl+Z 不得撤出列宽变化（不产生撤销记录）；⑧把手拖拽重排（行/列）、删除整行、删除整列三个操作后表格应**立即**重新适配（无需移出光标或滚动页面）——删掉携带长内容的行/列后其余列应收宽，列重排后列宽应对应新列序（2026-10-05 验收反馈补丁，自动化 tableCaret `height-optimize-rework` 场景钉住） |
| A58 | 待验证 | 双链联想标题候选（#379 T04，2026-10-06，worktree `vsidian-wt-379`，分支 `feat/379-t04-heading-suggest`）：文件目标明确后 `#` 转标题阶段读取目标 Markdown 当前正文出真实标题候选（层级/行号随行显示、前缀过滤、未保存正文即时反映），重复标题独立展示、选中同名 toast 提示定位风险并继续接受，确认生成 `[[文件#标题|文件名]]`；目标不可定位/非 Markdown/读取失败分真实状态行。自动化已过（TDD 先红后绿：全量 vitest 6446 例、browser wikilinkSuggest 套件 33 场景、双链联想集成六用例含 `paint.wikilinkSuggest`/`paint.toast` 绘制层断言、style-contract baseline + 八项双检查；详见「当前执行记录」末段）。**真机观感尚无人工记录**：①真实 IME 组词输入标题前缀时候选过滤应即时且组合期间按键不接管；②物理鼠标点选标题候选行与方向键/Enter/Tab 手感；③重复标题 toast 的出现时机与四秒停留观感、多次选择的提示节奏；④候选行「H{层级} · 行 {行号}」元信息在明暗主题下的弱化观感；⑤大文档（千行级标题较多）下候选滚动与定位流畅度；⑥未保存目标在另一面板改动后回到来源面板重开候选的新鲜度体感 |
| A59 | 待验证 | 附加组件 T05 管理侧栏、故障排障与热切换（#354，2026-10-07，worktree `vsidian-wt-t05`，分支 `feat/354-addons-t05`）：设置页侧栏三组（选项/核心组件/第三方组件，后两组分已启用/已停用）、故障排障入口（日志通道与手动重试）、开关热切换输入落定收尾与 realpath 逃逸守卫。自动化已过（TDD 先红后绿：全量 vitest、浏览器 addonSidebar/addonHotSwitch 两新套件（CDP IME 组合真实驱动 + 绘制层断言）、真宿主集成 addonT05Cases 三用例（junction 逃逸/手动重试/侧栏数据面）、style-contract 八项检查；详见「当前执行记录」末段与票面 t05.md）。**真机观感尚无人工记录**：①侧栏三组的分组标题、分隔线与子组（已启用/已停用）在明暗主题下的层级观感，窄窗口横排形态不挤压；②点击侧栏组件条目应进入附加组件分页、定位状态行并打开该组件设置区（停用组件同样可配置）；③故障组件徽章（错误底色）与排障块的出现/消退时机；「查看组件日志」打开输出通道、「重试组件」后状态应如实变化（激活假成功时显示等待注册而非虚报成功）；④真实中文 IME 组词进行中切换组件开关：组词不中断、提交文本完整；落定后组件功能随之装配/摘除（不留旧功能）；⑤安装一个把页面入口经符号链接/junction 指向安装目录外的恶意组件应被拒绝装载（日志有 page-entry-escape-rejected 留痕）；⑥空清单（无任何附加组件）时「核心组件/第三方组件」两组仍以空态在场 |
| A60 | 待验证 | 输入行为管理（T08/#357 实施；#465/#466 起迁独立分页并更名，观感项并入 A71）：附加组件注册的输入行为按名称与所属组件列出，可调序（上移/下移）与逐项关闭，立即生效且重开/重启恢复；单项关闭与整组件停用/故障以徽章区分、配置互不丢失。自动化已过（TDD 先红后绿：全量 vitest、浏览器 addonT08BehaviorsManage 套件（真实键盘 Space/Enter 驱动 + 徽章与失败提示绘制层断言，#465 起随分页迁独立页并更新导航与断言）、真宿主集成 addonT08Cases 三用例（目录上报对账/真实设置页通道热生效/整体停用区分恢复）、style-contract 八项检查；详见「当前执行记录」末段与票面 t08.md）。**真机观感尚无人工记录（本条交互语义仍有效，界面位置与名称以 A71 为准）**：①调序/开关的键盘手感与即时生效体感；②单项关闭徽章与组件停用/故障徽章的视觉区分度；③存储写入失败时勾选回弹与失败提示的出现 |
| A61 | 待验证 | 附加组件 T11 所属按钮、面板与视图界面贡献（#360，2026-10-07，worktree `vsidian-wt-t11`，分支 `feat/360-addons-t11`）：组件经公开 ui 面往平台工具栏槽新增自己的按钮、往主编辑区尾部 dock 新增自己的面板（平台 chrome 标题栏/关闭按钮），按钮动作二选一（挂接 T10 命令或自带回调携当前活动视图句柄——焦点在嵌入 B 内操作归 B）；模式切换/停用/故障/面板关闭的完整回收（迟到结果不可见）。自动化已过（TDD 先红后绿：shared 14 例 + jsdom runtime 15 例、全量 vitest 6987 例、浏览器 addonT11Ui 五场景（真实点击/悬停自绘 tooltip/键位徽章/绘制层命中）、真宿主集成 addonT11Cases 五用例（含嵌入 B 焦点路由经 embed.test.focus——按钮与面板 target 提交落 B、父 A 全程不变）、style-contract 八项检查；详见票面 t11.md）。**真机观感尚无人工记录**：①组件按钮在工具栏左组的观感（文字按钮与内置图标按钮的形态协调、悬停高亮）；②面板 dock 展开时正文压缩的布局观感（多面板堆叠、窄窗口下的滚动）；③悬停组件按钮的自绘 tooltip 与键位徽章观感（明暗主题对比度）；④物理鼠标点击组件按钮的真实手感与面板关闭按钮命中；⑤焦点在嵌入引用 B 内点击组件按钮：正文 A 不变、B 得到写入的观感确认；⑥模式切换（live↔阅读）时 live-only 按钮/面板的消失与恢复节奏 |
| A62 | 待验证 | 附加组件 T16 安装态、重启与升级保留（#365，2026-10-08；T18 收口转人工，worktree `vsidian-wt-t18`）：双 VSIX（Vsidian + 样例组件）经隔离 profile CLI 安装链的发现/资源/热接入/发行态/会话内闭环自动化已过（T18 重跑五阶段 A–E 各 11 例全过，总控 `out/test/t18-installed-run.log`、阶段报告 `out/test/t16-phase-{a..e}.log`；详见票面 t16.md 与批次节）。**真机步骤尚无人工记录**：①从 VSIX 安装 Vsidian 与三样例组件后不做任何选择：mermaid 代码块自动显示样例渲染器输出（非内置）、中英文自动空格行为自动生效、组件命令/按钮自动在场；②关闭某组件功能开关、关闭单个输入行为、把某语言渲染首选改回内置，然后**真实重启** VSCode：三项选择均保留（自动化测试宿主 storage 为 in-memory 无法验跨会话——本条即 T16 已知边界的人工闭环）；③用更高版本组件 VSIX 覆盖安装（普通升级）：无重复注册（行为/按钮/命令不翻倍），上述关闭选择与首选仍保留；④发行态检查：命令面板搜 `_test` 应无任何测试注入命令，组件公开命令在场；⑤仅装组件 VSIX 不装 Vsidian 的机器：组件被扩展服务排除或在场不激活，卸载 Vsidian 后同理 |
| A63 | 待验证 | 附加组件 T06/T07/T10 统一视图编辑、原子修饰与命令快捷键（#355/#356/#359，2026-10-07 实施；T18 收口转人工，worktree `vsidian-wt-t18`）：组件经公开编辑面提交的文本修饰默认原子独立撤回、joinPrevious 声明随上次原子操作撤回、引用 B 目标隔离、可组合行为链与命令/菜单/快捷键注册。自动化已过（V01 探针 20/20、浏览器 addonHistoryHost/addonT06EditHost/addonT07Behaviors/addonT10Commands 真实键盘、真宿主 addonHistoryCases/addonT06Cases/addonT07Cases/addonT10Cases、安装态与 SSH 复用；T18 全矩阵含全部相关套件，报告 `out/test/t18-*.log`）。**真机观感尚无人工记录**：①真实键盘 Ctrl+Z：组件修饰（如自动空格）一次撤回一笔，不与手打输入混段；声明 joinPrevious 的修饰（如括号补全）与其前的原子操作一笔撤回；②真实中文 IME 组词期间行为链运行：组词不中断、修饰在落定后正确应用不重影；③焦点在嵌入引用 B 内触发组件编辑/面板统计：正文 A 不变；④组件命令在宿主命令面板可搜到并执行；统一快捷键管理里绑定/清空/恢复默认的真实键盘手感；写命令在源码模式与设置页输入不接管；⑤右键菜单组件簇的菜单项点击执行、与内置簇的视觉协调；⑥多组件行为按调整后的顺序对同一输入共同生效的体感（行为冲突管理调序后立即可感） |
| A64 | 待验证 | 附加组件 T09 代码块渲染自动接管（#358，2026-10-07 实施；T18 收口转人工，worktree `vsidian-wt-t18`）：新安装兼容渲染组件自动替换所支持语言显示（含内置 Mermaid）、多候选确定性选择、停用/故障交回内置、首选保留。自动化已过（浏览器 addonRendererTakeover 绘制层、真宿主 addonT09Cases、安装态 B/E 阶段 builtinSvg=0、样例 renderer 三场景；报告 `out/test/t18-*.log`）。**真机观感尚无人工记录**：①安装样例渲染组件后不进入任何设置：mermaid 块直接显示样例渲染（live 与阅读模式一致），无需重开文档；②设置页把某语言改选其他候选或改回内置：已开文档即时热切换；③停用渲染组件：语言交回内置（无内置渲染的语言回普通代码块）；重新启用后按原首选恢复；④组件渲染输出错误（样例 flow-buggy）时不被自动换回内置——内容保持组件自己的降级占位输出；⑤图表弹窗与导出走当前生效提供者（样例声明了 exportSvg 的语言弹窗按钮在场，未声明的不显示） |
| A65 | 待验证 | 附加组件 T12 诊断、全组件故障暂停与手动恢复（#361，2026-10-07 实施；T18 收口转人工，worktree `vsidian-wt-t18`）：可归因异常暂停组件在 Vsidian 的全部注册贡献，保留启用偏好与配置，提供原因与手动重试。自动化已过（浏览器 addonT12FaultPauseHost 四场景真实键盘、真宿主 addonT12Cases 五用例、安装态 B 阶段故障全暂停→编辑可保存→重试恢复、样例 renderer armCrash 注入；报告 `out/test/t18-*.log`）。**真机观感尚无人工记录**：①注入故障（样例 armCrash 命令）后组件全部贡献消失：行为不再触发、渲染交回内置、命令/按钮/面板撤下，其他组件与内置功能不受影响；②故障徽章与原因在设置页状态行/设置区的呈现时机与文案可读性；③「重试组件」成功后全部贡献按原配置恢复（设置值/行为顺序与开关/渲染首选不丢）；④故障期间组件已有设置定义的基础控件仍可调整、自定义页面代码不运行；⑤「查看组件日志」打开输出通道，日志条目带组件来源与阶段标识 |
| A66 | 待验证 | 附加组件 T17 Remote SSH 同宿主安装与排障（#366，2026-10-08；T18 收口转人工，worktree `vsidian-wt-t18`）：Remote SSH 项目中 Vsidian 与组件宿主代码同在远端，页面经 webview URI 装载。自动化已过（本机 sshd + localhost 免密回环通道两阶段 R1/R2：远端清单镜像安装、三类公开接入、卸载释放与手动重接、命令落盘远端盘面、发行态钩子缺席；报告 `out/test/t18-ssh-*.log`）。**真机步骤尚无人工记录**：①连接真实远程（或 localhost 回环）后打开远端 Markdown：组件在远端扩展宿主激活，页面资源经 vscode-remote URI 装载（无 CSP/资源拒绝提示）；②三样例功能在远端可用：自动空格行为、渲染接管、命令按钮；③远端卸载/停用组件后释放干净、手动重接成功；④组件依赖缺失或声明不兼容时状态如实呈现（不臆断「未安装/装错侧」）；⑤真实 Linux 远端的首次连接体验（平台指纹确认、远端扩展目录建立）——自动化仅覆盖 Windows 回环 |
| A67 | 待验证 | 附加组件平台能力缺口批次（#399–#407，2026-10-08 实施，worktree `vsidian-w406`；2026-10-09 审查修复轮：表格格区选区式 IME 定稿补驱动门控、watcher 新建文件通知与停用/故障注销、onDidChangeFile 回调两参化、perf 桩补齐）：IME 组合定稿驱动行为链（A63②的对齐）、delete/替换侧 replaced 上下文、docUri 文档可见性、按键拦截四层优先级契约、组件数据目录、cm6 language 子集（syntaxTree live 空树边界）。自动化已过（T07 浏览器 7 场景真实键盘/IME、addonPageSdk 场景 6 按键优先级、vitest 全量、门禁三道、基线重锚 ×7——实施期 6 次 + 审查修复期 1 次；报告 `out/test/t3*-t4*.log`）。**真机观感尚无人工记录**：①真实中文 IME 定稿（拼音/五弹各一试）后组件输入行为（如自动空格）在落定后正确应用、组词期间不误触发；②退格删除时 Delete 类组件行为不误触发（inputText 空语境）；③组件用 Prec.high 抢先层拦普通键（如 'x'）后 Ctrl+Z 撤销仍走平台（不吞）；④组件数据目录文件被外部编辑器改写后 onDidChangeFile 通知到达（自动重载生效；文件名含空格与中文名各一试，并验新建与删除两类事件、停用组件后不再收到通知）；⑤清单声明精确 `cm6: '1.0.0'` 的旧组件判不兼容（升 1.1.0 后恢复），`^1.0.0` 声明不受影响 |
| A68 | 待验证 | 阅读模式标题折叠（#418/#419，2026-10-10 实施，worktree `vsidian-wt-419-418`）：阅读态悬停标题箭头显现与点击折叠手感、折叠态常显箭头与省略号占位点击展开、Live↔阅读双向同步（两方向）、限宽档与明暗主题下箭头位置（留白带内不侵正文列）与观感；物理鼠标真实手感无人工记录 |
| A69 | 待验证 | 附加组件页定位高亮层级互斥与一次性退场（#462，2026-10-13 实施，worktree `vsidian-wt-462`）：侧栏点击组件条目或全局搜索定位后，「第三方组件」等区块不再被蓝色圆角描边整套（此前容器描边 + 条目描边 + 分组灰边框三层叠加，观感「圈圈套圈圈」）；定位高亮约 1.5 秒后自动退场，改设置触发的重渲染不再反复重现。自动化已过（单测互斥/退场/时限内保持先红后绿、浏览器 addonSidebar 绘制层断言：条目行描边 1px focusBorder + offset 8px、容器 outline none、1.7s 后高亮摘除）。**真机观感尚无人工记录**：①侧栏点击某第三方组件条目：只有该组件状态行一带描边（含外扩 8px），区块标题与整个分组不再被套住；②停住不动约 1.5 秒：描边自动消失；随后切换任一设置开关触发推送：描边不再重现；③立即改设置（1.5 秒内）：定位行描边保持到时限后消失，无双层叠加；④全局搜索命中「附加组件」入口定位：描边套整个状态列表区（列表级定位的既有语义，单层） |
| A70 | 待验证 | 设置页改设置项后滚动位置保持（#467，2026-10-13 实施，worktree `vsidian-wt-467`）：附加组件分页与「文件与链接」分页滚到中下部后修改设置，页面不再跳回顶部、键盘焦点不丢。自动化已过（单测焦点/scrollTop 机制断言 + 浏览器三控件族——开关/复选框/列表增删——滚动端值与 scrollIntoView 零重放断言；真宿主跨帧推送回顶向量在 Playwright 隔离环境不可复现，按机制级断言覆盖）。**真机复核尚无人工记录**：①长列表页（输入行为管理分页、索引排除目录列表）滚到中下部改开关或复选框：位置保持、无跳动；②数组定义行 Add item 后 Save：滚动与焦点保持在操作控件附近；③侧栏定位过组件条目后再改设置：不回顶、定位高亮保持至约 1.5 秒后退场；④分页切换/搜索切换仍复位到顶（#155 既有契约，非回归） |
| A71 | 待验证 | 附加组件页 IA 分页、「输入行为管理」更名与「组件设置」分页（#465/#466，2026-10-13 实施，worktree `vsidian-465-466`，分支 `feat/465-466-addons-ia`）：附加组件页收敛为组件级管理（启用开关与入口以外**无任何组件设置项**——渲染通道堵死，单测守护契约钉住）；行为管理独立分页（侧栏「选项」组内位于「附加组件」之后，图标换输入框 + I 型光标）；组件基础设置独立「组件设置」分页（缺省组件清单 hub，打开后整页承载，「返回组件列表」回清单）。自动化已过（单测守护契约/导航/hub 两态 + 浏览器 addonT08BehaviorsManage/addonSidebar/addonSettings 断言导航与通道堵死 + 真宿主 core 组——详见「当前执行记录」末段）。**真机观感与导航手感尚无人工记录**：①「输入行为管理」新图标（输入框 + 光标）与「组件设置」滑杆图标在明暗主题下的辨认度，及与「快捷键」页 keyboard 字形的区分度；②设置入口导航链路一次走通：「附加组件」行内「设置」/「打开组件设置页」与侧栏可配置组件条目 → 落到「组件设置」分页对应组件；「返回组件列表」回清单；侧栏纯运行组件条目 → 回「附加组件」页定位行；③hub 清单行（名称 + ID + 入口按钮）与详情（标题/双标签/控件）的层级观感；④设置页关闭重开会话恢复（上次所在分页与打开中的组件详情）；⑤英文界面下 Input behaviors / Add-on settings 页名与说明通顺；⑥窄窗口（≤约 700px 整页滚动形态）下三分页可用 |
| A72 | 待验证 | 附加组件设置呈现形态（#473/#475，2026-10-13 实施，worktree `vsidian-473-475`）：string 枚举定义的 `enumLabels` 档位标签（多语言映射）、`multiline` 多行文本域与 `array<string>` 批量粘贴拆分。自动化已过（shared 守卫/选值/拆分纯函数 33 例、jsdom 设置区控件 25 例、浏览器 addonSettings 套件绘制层断言：下拉标签文本、textarea 圆角/最小高度/resize、真实 ClipboardEvent 粘贴拆分；集成 T04 夹具新字段注册链路）。**真机观感尚无人工记录**：①枚举下拉显示本地化标签（缺失标签回退枚举原值），切换界面语言后标签即时跟随、保存值仍为枚举原值；②多行文本域：真实 IME 多行输入手感（回车换行不误触发保存）、纵向拖高手感、明暗主题下边框与圆角观感（2px 对齐单行输入框档位）、失焦后保存含换行的值；③array<string> 逐项输入框：从剪贴板粘贴多行文本应按行拆为多项（首行并入当前项、空行丢弃、超 maxLength 截断），单行粘贴不拆分；④逐项文本框宽度在长内容下稳定不撑行 |
| A73 | 待验证 | 输入行为管理分页与积木筛选（#474，2026-10-14 实施，worktree `vsidian-474`）：20 行/页翻页五件套（首末页 `<<`/`>>`）、三类积木筛选构造器（字段胶囊/逻辑菱形/状态矩形）、键盘构建（Enter 拾取→方向键→Enter 放下）、垃圾桶三用法、toast 倒计时条与气泡撤销、页码+查询树跨重启恢复、定位 `page:`/`row:`。自动化已过（shared 求值纯函数契约 34 例、构造器交互 14 例、分节新行为 13 例、宿主视图服务 7 例、toast 演进 13 例；浏览器 behaviorManagePagination 套件：真实键盘构建链路 + 禁用发灰/指示色/发光/菱形 clip-path/倒计时条几何与悬停暂停绘制层断言 + 视图持久跨重载往返；全量单测与四片集成通过）。**真机观感与手感尚无人工记录**：①积木三形态（胶囊/菱形/矩形）在明暗主题下的辨认度与菱形缺口的可发现性（虚线空槽是否可辨认为放置目标）；②拖拽手感：积木拖入缺口/顶层任意位置/垃圾桶的命中反馈（高亮与插入位指示），嵌套积木拖出抢救不误删；③键盘构建手感：Enter 拾取的浅色高亮与方向键缺口深色高亮的对比度是否足够分辨；④字段输入实时过滤的跟手度（含中文 IME 组合期）；⑤toast 倒计时条的收缩速度与 8s 撤销窗口是否够读完文案并移动指针；⑥跨重启恢复：关闭并重开 VSCode 后页码与积木查询完整恢复；⑦翻页控件禁用发灰在明暗主题下的可见性。2026-10-15 按人工反馈修正倒计时条收缩方向为左端锚定、右端向左消退（初版右端锚定方向反），新方向待真机复核 |
| A74 | 待验证 | 附加组件基础设置区视觉呈现（#477，2026-10-14 实施，worktree `vsidian-477`，分支 `feat/477-settings-appearance`）：设置定义行归型标准设置行（标题+描述居左、控件居右、行间留白与分隔线）、来源徽章挂标题行（三行挤压修复）、布尔控件拨动开关形态（定义/数组项/对象字段三路统一）、组卡片间距 20px 档位归位。自动化已过（单测 #477 三例先红后绿 + 全量 vitest；浏览器 addonSettings 套件绘制层断言：开关 appearance:none/36×20/999px/选中焦点色、定义行分隔线、徽章与标题同行的真实布局断言、组间距 gap+margin 合成 20px 真实 rect 断言）。**真机观感尚无人工记录**：①布尔定义项开关形态与内建设置页开关（如行号开关）在明暗主题下的观感一致性，拨动动画与选中色；②带描述与徽章的定义行：标题行（标题+徽章）与描述行分层清晰，长描述折行后行距与分隔线观感；③分组声明的组件（如 easy-typing 分组落地后）：组卡片间距、组标题与组描述层级、首容器（开关行+未分组项）无标题卡片的观感；④数组项/对象字段里的布尔开关在行内的对齐（与移除按钮同行）；⑤窄窗口下定义行两侧布局（标题左/控件右）不挤压 |
| A75 | 待验证 | 双链联想本文件锚点（2026-10-14 修复，worktree `wt-wikilink-same-doc`，分支 `fix/wikilink-same-doc-anchor`）：省略文件名时 `[[#`／`[[#^` 按当前文档出真实标题/块候选（前缀过滤、未保存正文即时反映、失效重查），确认生成 `[[#标题]]`／`[[#^块ID]]` 本文件锚点链接且**不补默认别名**（显式自引仍补文件名别名）；Esc/移出/切模式关闭语义与文件阶段一致。自动化已过（TDD 先红后绿：定向单测 15 例先红、全量 vitest 349 文件 7995 例；浏览器 wikilinkSuggest 两空目标场景改写为真实键盘端到端且全量 96 套件；契约基线复验 + 八项零失败；真宿主四分片 413 过/5 败、5 败全部定性为基线/环境既有抖动——详见「当前执行记录」末段）。**真机观感尚无人工记录**：①真实中文 IME 组词输入 `[[#` 后的标题前缀，候选过滤应即时、组合期间按键不被联想接管；②`[[#^` 块候选首行片段与「行号·行数」元信息的弱化观感，无 ID 块确认时「正在补写块 ID」在途提示的出现节奏；③确认后正文落入 `[[#标题]]`（不带 `\|` 别名尾巴）与 `[[#^块ID]]` 的观感、Ctrl+Z 一笔回退；④空目标候选浮层与文件阶段一致的贴行定位与翻越下缘翻上观感 |
| A76 | 待验证 | 设置页侧栏组件条目唯一选中高亮（#554，2026-10-15 实施，worktree `vsidian-wt-554`，分支 `fix/554-addon-sidebar-highlight`）：打开某组件设置详情后侧栏仅该组件条目高亮（aria-current 唯一选中），以「组件设置」分页的宿主权威状态（settingsState.open）为唯一选中源；切换组件、关闭设置区、宿主状态推送、重开恢复与搜索跳入详情均同步；纯运行组件点击与组件列表/管理页不整组点亮。自动化已过（TDD 先红后绿：单测 renderNav 判定契约 4 例 + 端到端链路 6 例先红、全量 vitest 8347 例；浏览器 addonSidebar 套件绘制层断言：选中条目主题选中底色、未选中透明底、跨组切换与关闭后无残留，旧行为下超时失败留证）。**真机观感尚无人工记录**：①先后点击侧栏两个不同组件的条目进入详情：仅当前组件条目高亮、先前组件熄灭（跨核心/第三方分组同样）；②点击纯运行组件（无设置项）条目：只有「附加组件」选项按钮高亮，组件条目无整组点亮；③明暗主题下选中条目底色与文字对比度；④关闭设置页重开：上次打开的组件详情与侧栏高亮一致恢复 |
| A77 | 待验证 | 组件设置详情自绘页优先与页面上下文（#553，2026-10-15 实施，worktree `vsidian-wt-553`，分支 `feat/553-addon-settings-selfdrawn`）：有自绘设置页的组件打开详情首屏即自绘内容（自动装载，无「打开自定义设置页」操作与重复默认表单），基础设置转次级页签；作用域切换与全局搜索定位经 `sdk.settingsContext` 交付自绘页；无自绘页组件与故障暂停维持平台表单 + 排障块，重试成功自动重新装载。自动化已过（TDD 先红后绿：单测 addonSettingsArea #553 组 10 例 + addonPageLoader #553 组 4 例、全量 vitest 8362 例；浏览器 addonSettingsContext 套件：真实 defineAddonPage 夹具装载进详情首屏 + 夹具回显行计算色绘制层断言 + 作用域/定位交付/故障恢复/切换组件）。2026-10-15 评审第二轮修复三处生命周期缺陷（PR #555 评审，分支 `fix/555-review-round2`）：切换自绘组件 A→B 时 A 完全卸载（此前新旧并存——单值装载对账经 webview 先 close 后 open 顺序发送达成）、搜索定位目标按 addonId 定向交付（切换窗口期旧组件不收别人的目标）、手动重试成功后详情自动恢复（宿主侧重试意图保留与恢复）；新增单测 addonSettingsLifecycle #555 组 12 例（生产模块链：真实分页/装载器/上下文 runtime/宿主 runtime 组合）+ addonPageLoader 定向交付 1 例先红后绿。**真机观感尚无人工记录**：①安装带自绘设置页的组件（如样例 t02 组件）后从侧栏或管理页「设置」进入：详情即显示组件自绘内容，顶部为「{组件名} 设置」标题、作用域标签与功能开关（平台外壳），下方页签默认「自定义设置页」；②切到「基础设置」页签：定义行/来源徽章/清除覆盖入口如旧，保存反馈正常；无定义组件显示「该组件未注册设置定义」空态；③切换作用域标签：自绘页内组件自绘控件的作用域回显跟随（组件按 settingsContext 实现——Easy Typing 五 Tab 改版后的实际观感）；④全局搜索设置定义/分组名并点击：详情切自绘页、组件自己切到对应页内 Tab 并定位控件（平台不描自己的表单）；⑤把组件开关停用后再进入详情：自绘页仍可配置；注入故障后详情退回基础表单 + 排障块，「重试组件」成功后自绘页自动回来；⑥「返回组件列表」后重新进入：详情与自绘页正常重建，无重复装载或残留挂载；⑦两个均有自绘页的组件间来回切换：每次只见当前组件内容，无旧组件残留或样式串扰，DevTools 元素面板中挂载容器内仅一个 `data-addon-id` 根 |
| A78 | 待验证 | 普通 Markdown 链接尾部行号（#534，2026-10-16 实施，worktree `vsidian-addon-t04`，分支 `addon/t04-line-anchor`）：仅普通链接（含宽松链接）的本地路径段 `:正整数` 行号后缀——md 目标 Vsidian 面板按行落位、text 目标原生编辑器 reveal；混合定位（行号+锚点）整次非法、越界不静默钳位。自动化已过（TDD 先红后绿：linkTarget 形态矩阵 11 例先红、hoverDocAccess 行号分态 6 例、全量 vitest；浏览器 lineSuffix 套件 5 场景——悬停上报保真、anchor-conflict/越界文案就地可见与语言包同源、md 行号预览行首定位、点击上报原文；真宿主集成两用例——md 落位（LF/折叠隐藏区/CRLF/阅读态零写回）与 text reveal+失败矩阵；链接/悬停/出链/反链/双链/T03 导航定向回归全绿；日志 `out/test/t04-*.log`）。**真机观感尚无人工记录**：①点击 `[跳转](note.md:103)` 类链接（阅读态与实时预览各试）：Markdown 在 Vsidian 面板落到目标行、目标行在标题折叠隐藏区时展开后落位、CRLF 文件行号不漂移；②点击 `file.ts:103` 等代码/配置链接：VSCode 原生编辑器打开并居中 reveal 到该行；③悬停带行号链接：浮窗按行定位初始显示；越界（行号大于文件总行数）浮窗就地报错、点击打开目标并 toast 提示（不静默钳到末行）；④行号与锚点混写（`note.md:20#标题`）：点击 toast 报非法定位、浮窗就地报错，均不打开目标；⑤`:0`/负数/非数字不构成行号（按既有文件名分类处理），无行号的普通链接/外链/双链行为不变 |
| A79 | 待验证 | 粘贴图片生成链接格式（2026-10-20 实施，worktree `vsidian-image-paste-wikilink`，分支 `feat/image-paste-link-format`）：设置页「文件与链接」图片组新增「粘贴图片生成链接格式」两档下拉——Markdown 直链（默认，现状）与双链嵌入 `![[相对路径]]`；双链档路径原样写入（空格不转义、不百分号编码），落盘 stem 追加清洗 `[]#^` 双链不可表达字符（清洗为空回退时间戳名），相对路径仍含破坏字符（子路径目录引入）时该次回退直链，表格单元格内双链嵌入无需转义竖线。自动化已过（TDD 先红后绿：插入格式纯函数 4 例 + 全量 vitest 9255 例；真宿主集成双链档往返用例——注入粘贴 → 断言 `![[Pasted image 时间戳.png]]` 插入与落盘字节 → 撤销还原；settingsPage 行组与 settingsService 快照默认值契约同步更新）。**真机观感尚无人工记录**：①设置页回显：打开「文件与链接」图片组，新条目两档文案与默认「Markdown 直链」显示正确，切到「双链嵌入」后关闭重开设置页回显保持；总开关关闭时该条目随组灰化；②真实截图粘贴（双链档）：光标处生成 `![[Pasted image 时间戳.png]]`，实时预览与阅读模式均渲染为图片，Ctrl+Z 一笔回退且落盘文件保留；③表格单元格内粘贴（双链档）：格内渲染为图片、不破坏表格列结构；④含 `#`/`[]` 的原名文件复制粘贴（双链档）：落盘名已剔除破坏字符、生成的双链可点击跳转目标图片 |
| A80 | 待验证 | Callout 按实例折叠与定位展开（#655/T04，2026-10-28 实施，worktree `vsidian-callout-t04`，分支 `feat/callout-t04`）：带 `+`（默认展开）/`-`（默认收起）折叠符号的 Callout（符号跟在闭括号后，如 `> [!note]+ 标题`）双模式可开合——实时预览标题行行尾与阅读标题尾部各一箭头，无符号不显示箭头，仅标题无正文不产生折叠占位。开合零写回零撤销；同实例双模式共享、滚动重挂不重置、重开按源码默认；收起时光标移标题行尾；查找/链接/锚点/大纲定位进入收起区自动展开全部层级（含与标题折叠的双重折叠）。自动化已过（TDD 先红后绿：`test/unit/calloutFold.test.ts` 22 例状态机矩阵、`calloutFoldCssContract.test.ts` 4 例；浏览器 `calloutFold` 套件 8 节——真实点击/键位/命令三入口、光标迁移、模式往返、阅读重挂、查找双重折叠展开、CDP IME 组合不中断、零写回与悬停词/aria；日志 `out/test/browser-calloutFold-*.log`）。**真机观感尚无人工记录**：①实时预览点击箭头收起/展开：外框收口正常（标题行下圆角）、箭头右向/下向切换、正文收起后不可见且标题保留；②阅读模式同文档：收起呈 CSS 隐藏、点击标题尾部箭头展开、切回实时预览状态一致；③中文输入法组合输入期间点击箭头收起：组词不丢字、定稿正常落位；④折叠后 Ctrl+F 查找正文命中词：收起的 callout 自动展开并定位；⑤修改 `+` 为 `-`（或反向）：该项回到新符号的默认状态；重开文件全部回到源码默认 |
| A81 | 待验证 | Callout CSS 定制与自定义图标（#657/T06，2026-10-28 实施，worktree `vsidian-callout-t06`，分支 `feat/callout-t06`）：`--callout-icon` 公开自定义（锁版 lucide-static 0.462.0 集合内的 ID——含 `lucide-flame`／裸 `flame`／Obsidian 旧拼写 help-circle 等，与净化后 SVG 字符串）、容器变量 `--callout-border-width`/`--callout-border-opacity`（阅读四边、实时预览左缘近似）与 `--callout-blend-mode`（暗 lighten／亮 darken）全量接线；非法值保留默认图标 + 控制台 `[vsidian]` 警告可查。自动化已过（TDD 先红后绿：`test/unit/calloutIcon.test.ts` 11 例解析/锁版库/CSS 几何同源、`calloutIconMount.test.ts` 13 例净化/决策/诊断、`calloutCssContract` 扩 6 例；浏览器 `calloutIcon` 套件——真实片段通道（snippets.snapshot→link 装配）注入绘制/净化负向/非法诊断/热更新换版/明暗主题 per-theme 值/容器变量 computed/模式往返/阅读视口重挂；姊妹套件 calloutPaint/calloutTypes/calloutFold 回归通过；日志 `out/test/browser-calloutIcon-*.log`）。**真机观感尚无人工记录**：①CSS 片段设 `--callout-icon: lucide-bug`（或 SVG 字符串）：实时预览与阅读图标即时换形、颜色随类型色，明暗主题切换颜色跟随；②片段保存热更新：改图标值后不重开文档即时生效、停用片段回默认铅笔；③`--callout-border-width: 2px`：阅读容器四边描边、实时预览左缘近似竖条观感（宽度不挤压文字）；④故意写未知 ID（如 `lucide-rocket`）：图标保持默认，webview 开发者工具控制台出现一条 `[vsidian]` 警告含原值；⑤含 `<script>`/外链的 SVG：图标正常呈现几何、控制台无脚本执行迹象；⑥`--callout-color` 三元组形态下自定义图标颜色降级为继承文字色（非背景通道实测边界，与 Obsidian 1.13+ 行为差异可对比观感） |
| A82 | 待验证 | Callout 源文转换操作与三级类型菜单（#656/T05，2026-10-28 实施，worktree `vsidian-callout-t05`，分支 `feat/callout-t05`）：正文右键「插入 → Callout → 类型」三级菜单与 Callout 标题行右键「Callout 类型」子菜单——空行骨架（默认 note、完成后类型名选中可键入替换）、无选区转换命中段落、选区扩展整行包裹（空行/列表/代码留在容器内）；callout 内操作作用于最内层（改类型保标题/折叠符号/正文/引用层级，「无 Callout」移除该层声明、显式标题转首段、只有声明保空引用行、普通正文执行不改文件）；「自定义…」输入框（非法输入本地化提示不写半个声明，取消零编辑）；每次操作一步 Ctrl+Z 完整恢复原文。自动化已过（calloutPlan 单测 29 例 + contextMenu/contextMenuDom/liveCallout 扩展 + 浏览器 `calloutPlan` 套件 11 节 + 集成 2 例真宿主撤销/CRLF；日志 `out/test/t05-*.log`）。**真机手感尚无人工记录**：①物理鼠标右键三级菜单逐级展开/收起的观感（子菜单展开延迟、级联指示箭头、低窗口高度下类型列表滚动条）；②空行插入骨架后直接键入替换类型名（类型名选中状态接住第一笔输入）、Esc 离开；③选区跨列表与代码块右键转换：容器内列表/代码保持结构、一步 Ctrl+Z 恢复；④嵌套 callout 正文内右键改最内层类型：外层与正文不动；⑤「自定义…」输入 `My Type`（含空格）确认：输入框下方出现本地化提示、确定后文档不被写入半个声明；取消输入文档无变化；⑥命令面板执行「Vsidian: 插入／转换 Callout」在光标所在段落的转换手感（含空行骨架）；⑦CRLF 文档（Windows 保存）转换后保存重开：行尾仍为 CRLF |
| A83 | 待验证 | Callout 类型菜单实际配色预览与逐项分隔线（#658/T07，2026-10-28 实施，worktree `vsidian-callout-t07`，分支 `feat/callout-t07`）：类型页每行显示该类型在当前文档、主题与 CSS 片段下的实际外观（色底 + 图标 + 被定制时的标题色，隐藏探针读计算值——不建固定色表），「无 Callout」行显示普通引用外观（灰底紫条），「自定义…」行透明占位不伪装类型；相邻类型项之间各一条分隔线（被片段改成同色的相邻类型也能辨认边界），首尾无孤线、分隔线不进键盘焦点序列。自动化已过（TDD 先红后绿：单测 calloutMenuPreview 5 例 + contextMenuDom 逐项分隔 4 例 + contextMenu 标记钉住 1 例；浏览器 `calloutMenu` 套件 11 节——预览与正文 live 行/阅读容器计算色对拍、同色相邻分隔线、`.markdown-preview-view .callout` 祖先规则与文档内 `<style>` 作用域、片段热更新与明暗主题在菜单打开期间即时刷新、键盘导航、低高度滚动、探针零泄漏；姊妹套件 calloutPlan/contextMenu/chromeContract/outlineMenu 回归通过；日志 `out/test/t07-*.log`）。**真机观感尚无人工记录**：①VSCode 真实主题（明暗各一轮）下 13 个类型预览槽的颜色与图标辨认度（尤其与菜单底色的对比度、quote 灰与 note 蓝的区分）；②逐项分隔线的密度观感（15 项 14 线是否显得拥挤——线距为既有分隔线档位 margin 4px，若过密可反馈调档）；③CSS 片段改类型色/自定义图标后在菜单打开状态保存片段：预览即时换色换形（无需重开文档或菜单）；④物理鼠标悬停类型行时预览槽与 hover 底色的叠加观感、勾选当前类型行的组合呈现；⑤低窗口高度下类型页滚动 + 分隔线连续性的滚动中观感 |
| A84 | 待验证 | 引用实例中的 Callout 与 PDF 导出全展开（#659/T08，2026-10-28 实施，worktree `vsidian-callout-t08`，分支 `feat/callout-t08`）：悬停浮窗与文档嵌入（含列表/引用/表格格内等既有容器形态）内的 Callout 与主正文同一呈现（类型底色、外框、图标、标题）；`-` 收起声明在引用内容中默认收起、箭头可点击开合；开合按引用位置各自独立、实例内阅读/编辑模式往返保持、重开恢复源码默认；`--callout-icon` 片段定制在引用内容内同样生效。PDF 导出中全部 Callout（含 `-` 多层嵌套）强制完整展开。自动化已过（TDD 先红后绿：refContentCallout 9 例 + embedLiveCallout 2 例 + pdfExportAssembly 增 3 例；浏览器 `calloutRefEmbed` 套件——Reading 嵌入卡 display:none 绘制层断言、真实点击、实例独立、Live 往返、编辑器计数回基线、片段图标注入真实绘制；callout/embed/hover 族 11 套件回归；集成 PDF T02 敏感组真宿主 PASS 含 `-` 三层嵌套正文 pdfjs 文本断言与整页截图；日志 `out/test/t08-*.log`）。**真机观感尚无人工记录**：①嵌入卡（`![[目标笔记]]`）内 Callout：底色/外框/图标观感与主正文一致，`-` 默认收起、点击箭头展开收起手感；②同一目标两处引用：各自开合互不影响，与主正文也独立；③嵌入卡切铅笔（Live）再切回书（Reading）：开合状态保持；Live 内箭头开合同样保持；④悬停浮窗（Ctrl+悬停双链）内 Callout：呈现与箭头开合、浮层关闭重开恢复源码默认；⑤CSS 片段设 `--callout-icon`：嵌入卡与悬停浮窗内图标换形生效；⑥含 `-` 嵌套收起的文档导出 PDF：收起正文完整出现在 PDF 中（三层嵌套最深一层可读）、导出后源文折叠状态不变；⑦嵌入卡内切 Live 后右键 callout 标题行打开「Callout 类型」子菜单：类型行颜色预览取嵌入目标文档的样式身份（目标文档内 <style> 定制的类型色反映在预览，而非父文档样式）；⑦表格格内/列表内嵌入的 Callout 呈现（沿各容器既有支持边界） |
| A85 | 待验证 | Callout 标题按类型着色（#671/T02，2026-10-31 实施，worktree `vsidian-callout-refine`，分支 `feat/callout-live-refinement`）：标题层取类型色 `--callout-color`，内层 `.callout-title-inner` 取 `--callout-title-color`（默认 inherit）——两层分工对齐 Obsidian 1.14.4 app.css；覆盖 `--callout-title-color` 只改标题文字、不动类型色。自动化已过（TDD 先红后绿：`calloutCssContract` 扩 3 例先红后绿；浏览器 `calloutTypes` 扩绘制层断言——27 类型标题计算色各自等于类型色、内层继承、至少 6 种不同色、片段覆盖只作用于内层、Live 与阅读两端同值一致；`check:stylecontract` 八项零失败，日志 `out/test/t671-*.log`）。**真机观感尚无人工记录**：①VSCode 真实主题明暗各一轮下 13 类型标题色的可辨度（尤其 note/info/todo 同为蓝、tip/summary/important 同为青，与图标形状配合是否足够区分）；②标题色与类型底色（10% 混色底）的对比度是否舒适，浅色主题 #671 亮档色（如 #086ddd 蓝）在白底上的观感；③富标题（`**粗体**` 与链接）在类型色下的呈现——链接文字是否仍可辨；④CSS 片段覆盖 `--callout-title-color` 后标题文字变色而图标与底色不变（验证两层分工语义直观）；⑤纯标题无正文的 Callout 与收起态 Callout 的标题着色一致性 |
| A86 | 部分验证 | Callout 容器内代码卡视觉存疑项与引用内围栏观感（BlockWrapper 探针 §4.5 遗留 + T04/T05/T06 落地后复核，2026-10-31 登记，worktree `vsidian-callout-refine`，分支 `feat/callout-live-refinement`）：#672/T04 wrapper 承载、#673/T05 容器视觉迁移与 #674/T06 扫描器前缀剥离落地后，callout 内围栏代码块在实时预览成为完整代码卡（卡头/行号/卡底色，行号落 wrapper 内容盒内）。自动化已过（本轮评审修复 T05-P1：让位规则 `:not(.vsidian-code-card-line)` 排除代码卡行——一次性探针实测修复前行号甩出 wrapper 盒（x64 < 盒左缘 x70、padding-left 被清零而 text-indent −38px 存活）、修复后同源对恢复（padding-left 38px/text-indent −38px、行号入盒、卡底色恢复），日志 `out/test/callout-codecard-probe/before-fix.log` 与 `after-fix.log`；`calloutCssContract` 扩 wrapper 容器与让位规则 2 例）。**探针 §4.5 存疑项与修复后新形态均无人工观感记录**：①代码卡头部「复制」按钮图标的可辨认度（探针视觉判读未辨认出图标——DOM 在场、点击链路通，疑似观感/主题问题，需真机确认图标是否实际可见）；②卡片标题旁「小蓝点」的成因与观感（探针截图发现、成因不明——确认是否仍出现在最终形态，出现则定位其来源）；③引用内代码卡行的引用紫条呈现（T05-P1 修复后紫条回归基础引用规则，与「普通引用内代码卡行」同形态——确认 callout 盒内卡行左缘的紫条观感是否可接受，或应随后续票据让位）；④callout 内代码卡与 wrapper 圆角/边框的嵌套观感（卡在盒内的留白与边缘衔接）。**2026-10-31 首轮人工验收反馈与处置**：③紫条判定为双重强调应移除——基础引用行规则加 `:not(.vsidian-code-card-line)`（quoteBar/callout/headingPaint 三处契约断言同步）；同轮另修两项验收反馈（非 A86 登记项）：多行选区只显光标行 `>` 改为选区覆盖行全部显形（空选区维持端点语义、表格维持 #296 端点语义，规格改判记录见 blockquote-table.md）；引用内代码块换行不补 `> `（裸行掉出容器）改为延续引用前缀（顶层围栏字面编辑边界不动）。①②④待续验 |
| A87 | 待验证 | 内置「折光（Refraction）」双态编辑器主题与外观 5 页签重组（2026-12-12 实施，worktree `feat-refraction-theme`，分支 `feat/refraction-theme`）：外观分页按作用类型重组为编辑器主题（默认）/ 图表主题 / CSS 片段 / 样式总览 / 详细查询五页签；内置折光主题自动随 VS Code 明暗切换暖纸（Ember Paper）/ 暗金（Dark Folio），覆盖编辑器、设置页、默认 Mermaid 与 PDF 导出（含强制亮/暗极性对齐），公开变量语义与零特异性守住用户 CSS 片段与文档 `<style>` 优先。自动化已过（单测含协议消息桥透传/隐藏重载/WCAG AA 对比度/聚焦搜索；Chromium 绘制层回归 `editorThemes`/`settingsPage`/`addonThemes`；真宿主集成用例与样式/API 五项门禁全绿）。**真机观感尚无人工终验记录**：①「外观 → 编辑器主题」切换「折光」时编辑器与设置页同步切暖纸（浅色）与按 `Ctrl+K Ctrl+T` 自动切暗金（深色）的实际视觉观感与对比度；②关闭重开文档或切走再切回设置页标签的首帧防闪白观感；③启用用户 CSS 片段（如覆写 `--h1-color`、`--code-background`、`--callout-border-width: 0px`）后覆写立即生效的真机手感；④「跟随编辑器」与强制亮/暗模式导出 PDF 的标题/Mermaid/页眉页脚可读性 |

## #354 T05 组件管理侧栏、自定义设置页与功能开关（2026-10-07）

worktree `vsidian-wt-t05`，分支 `feat/354-addons-t05`（基于集成分支 b9978adb），接力续作（前任留官方清单模块雏形三文件，方向正确收尾续写）。八个提交：官方登记表升级（officialAddons.ts 可维护结构 + 判定口径不变）→ 侧栏三组结构（SettingsPageView 大组渲染 + sidebarGroups 贡献 + 分组数据 addonSidebarGroups）→ 故障排障入口（addons.openLogs / addons.retry 协议 + AddonCoordinator.retry 释放旧代次重唤醒 + 排障块呈现）→ 热切换安全收尾（syncController 挂起守卫，hasPendingLocalInput 权威谓词，onLocalInputSettled 冲刷）→ realpath 逃逸守卫（addonRealpathGuard 第二层防线 + wiring 装载门控 + 资源根排除）→ 真宿主集成（addon-escape junction 夹具三用例）→ 收尾适配（分片白名单 + T02 装载点落定）→ 文档回填。

验证（TDD 先红后绿，长命令留证 `out/test/full-*.log`）：compile 零错误；全量 vitest 6832 例（307 文件）全绿（新增 officialAddons 5 / 侧栏 11 / 排障 4 / realpath 10 / 热切换 5 / 分片登记修复）；浏览器 85 套件全绿（新增 addonSidebar——三组结构/子组归属/分隔线与故障徽章绘制层/条目路由/排障块/空态，addonHotSwitch——CDP IME 组合中停用与开关启停绘制层几何）；真宿主 1.82.3 集成 354 项全绿（新增 T05 三用例：junction 逃逸守卫、故障手动重试链、侧栏数据面）；style-contract 基线复验 + 八项检查零失败（本票未新增公开契约入口，新类名为内部口径）。首次全量浏览器轮 tableCaret/tableEmbed 两套件在三并发下抖动（鼠标拖动绘制时序敏感断言，与本票无关域），串行重跑全绿；addonPageSdk 首轮失败为 T02「init 后立即输入」场景与热切换守卫的真实语义交互（输入在途装配延后——守卫正确行为），T02 套件装载点补宿主角色落定循环（settleInputs）后绿。

已知边界（票面已回填）：真实 CM6 组合 DOM 层「组合发生后装配方向 reconfigure 不生效」（摘除方向正常，与守卫无关——无在途输入的直通重装载亦不生效；控制器层经 jsdom 组合链端到端验证正确），「组合中开启→落定后新功能就位」端到端待该边界修复后补证；侧栏动态条目暂未进全局搜索索引。真机观感项见表 A59。



## #357 T08 行为冲突管理：注册行为的调序与逐项关闭（2026-10-07）

worktree `vsidian-wt-t08`，分支 `feat/357-addons-t08`（基于集成分支 63890679）。七个提交：共享层与协议（展示全序/锚定合并/信息守卫 + 五条消息与双向守卫）→ runtime 上报口（注册成功与整组件注销后全量对账上报）→ 宿主目录服务与设置页写入通道（runState 门控、reconcile 回收、调序锚定合并落库、settingsPage 路由补齐——顺带修复 commandCatalogGet/openLogs/retry 三处既有漏路由）→ 设置页 UI（固定入口组/调序按钮/单项开关/三徽章区分/details 展开/i18n/CSS）→ 浏览器回归（真实键盘 + 绘制层）→ 真宿主集成三用例 → 文档回填。

验证（TDD 先红后绿，长命令留证 `out/test/t08-*.log`，宿主复用主树 1.82.3 缓存）：compile 零错误；全量 vitest 6990 例（319 文件）全绿（新增 addonBehaviors +9 / addonBehaviorRuntime +4 / addonBehaviorCatalogService 6 / addonBehaviorManageSection 10 / protocol +3）；浏览器全量 EXIT=0（新增 addonT08BehaviorsManage：真实键盘 Space 关闭单项、Enter 调序与展开 details，徽章与失败提示计算色绘制层断言，写入失败勾选回弹，搜索定位）；真宿主 1.82.3 集成 370/370 全 PASS（新增 T08 三用例：目录上报对账、真实设置页面板通道单项关闭热生效与重开恢复、整体停用目录回收与配置保留）；style-contract 八项检查零失败（纯新增内部类名 vsidian-addons-behaviors-*，未触及公开契约条目）。

测试口径记录：设置页集成用例置侧组打开（编辑器 webview 不开 retainContextWhenHidden，同组切换会卸载）；关闭 joinPrevious 前置 atomic 行为会使该行为提交被 history-boundary 拒绝（T06 保守闸门既定语义），「其余行为继续运行」以关闭 space 为正例载体。已知边界（票面已回填）：目录为会话内缓存（宿主重启后打开文档即重建，不持久化避免升级后陈旧残留；用户配置持久且未知键保留）；最近输入排查与按组件分组筛选按票面非强制范围未做。真机观感项见表 A60。

## #367 T18 附加组件批次收口：全矩阵回归、抖动定性与人工清单补齐（2026-10-08）

worktree `vsidian-wt-t18`，分支 `feat/367-addons-t18`（基于集成分支 791b905d）。全矩阵结论（报告均落 `out/test/t18-*.log`）：compile 全链（genNls/genStyleGuide/genAddonApiRef/esbuild/tsc）EXIT=0；全量单测 328 文件 7108 例 + 启动器契约 180 例全过；浏览器全量 `--no-reuse` 89 套件全过（257.5s，含附加组件族 addonPageSdk/addonSettings/addonSidebar/addonHotSwitch/addonT08BehaviorsManage/addonT10Commands/addonRendererTakeover/addonT11Ui 与 hoverPdf 的 20 轮开关资源回落压测）；契约门禁五项全绿（stylecontract/addonapi/addoncompat + 双 baseline 锚定）；安装态五阶段 A–E 各 11 例全过（主 + 3 样例×2 版本 + 2 负向夹具 VSIX 条目审计通过）；Remote SSH 两阶段 R1/R2 各四用例全过（本机 sshd + localhost 免密真实链路，marketplace 端点形态漂移修复后）；性能档位 1k/10k/100k 行 + 10kb–1mb + 长/密集行档全部完成（输入 avg 33–35ms 与文档规模无关、阅读挂载基线 50 恒定，无附加组件时零挂钩成本——与 docs/perf 历史档位同量级）。

开发态集成全量终轮 378 过 / 11 败，失败两族全部定性、未解释失败为零：①剪贴板族 7 例（#69/#79-81/#84/#183×2/#291 + #318——#318 用例依赖剪贴板三步捕获，integration-test-groups.md 已载）：失败模式统一为宿主剪贴板等待超时，独立桌面（hiddenDesktop.ps1 创建）无前台剪贴板服务的环境性失效，foreground 复跑同败证伪桌面因素之外的代码因素为零、同批用例 2026-10-07 T12 轮（用户前台环境）370/370 全过；②T15 样例族 4 例长会话尾部装载超时：单进程 389 例约 20 分钟的会话尾部 webview 装载变慢，定向重跑全绿（`t18-test-integration-retry.log` 23 例轮）、CI 四分片会话短不受影响。

回归暴露并修复三处测试基建缺陷（产品零变更）：T02 停用释放用例断言建立在「t02 独占编辑器页」的批次早期假设上——T15 样例常驻装载后多组件并存成为常态，`cssLinksActive===0` 永不满足、事件环形缓冲被其他组件通道轮询挤出（诊断实证停用链路各环节正确：t02 退出 active、runtime disabled、dispose 回调执行）；修复为按组件观测（active 退出 + history released 记录）+ 事件先行采样。T17 启动器两处：marketplace vspackage 端点行为漂移（同 URL 直接返回未压缩 VSIX，原单一 gzip 假设 BadGzipFile + 坏缓存永久命中）——新增 payload magic 判定与缓存有效性校验；阶段工作区清理在 Windows 句柄延迟释放下 EPERM 把全过的 R1 判整轮失败——清理改尽力而为（#211 噪声边界同精神）。runPerf 输出目录相对路径在扩展宿主 cwd 下解析落空——显式 resolve。

29 用户故事覆盖映射（`docs/specs/vsidian-addons-coverage.md`）：每项已确认规则对应实际公开接入路径（三样例 VSIX/浏览器 host 套件/真宿主三层），不以内部 mock 代替验收；未验项如实保留（跨会话持久、SSH 发行态设置写入通道、真机观感、API 候选未发行、远端必需检查未配置）。人工清单新增 A62–A66（安装态重启升级、T06/T07/T10 编辑与命令、T09 渲染接管、T12 故障暂停、T17 Remote SSH）；A59–A61 为各票既设。**全部 A 条目待用户执行——自动通过不等于用户已验收。**

## #465/#466 附加组件设置页 IA 分页与「输入行为管理」更名（2026-10-13）

worktree `vsidian-465-466`，分支 `feat/465-466-addons-ia`（基于 origin/main 53c20cb6）。双票单 PR：#465 基础设置与行为冲突拆页，#466 行为区更名与管理语义。IA 决策两轮演进：初版拟「行为管理独立分页 + 组件详情子页挂附加组件页内」，用户中途指令**「附加组件页不允许出现启用开关和行为控制以外的任何设置项——通道堵死、加守护」**后全面重做——组件基础设置改为独立「组件设置」分页（`addonSettingsAreaSection.ts`，缺省渲染可配置组件清单 hub，打开后整页承载原 T04 设置区或 T02 挂载回退，「返回组件列表」回清单）；行为管理独立「输入行为管理」分页（`addonBehaviorManageSection.ts`，#466 更名 + 图标换 `inputCursor` 输入框 I 型光标，侧栏消费点同步）；附加组件页（`addonSettingsSection.ts` 重写）收敛为纯组件级管理——不再消费 `addons.settingsState` 与 `openAddonSettingsPage`，设置入口经注入的 `navigate` 回调跨分页跳转（微任务延迟防 mount 内嵌套重渲染），**渲染通道堵死由单测守护契约钉住**（设置载荷在场时断言 `.vsidian-addons-settings`/`.vsidian-addons-addonpage`/`.vsidian-addons-scope-tabs`/`[data-addon-setting]` 四类选择器在本页恒缺席）。

验证（TDD 先红后绿，长命令留证 `out/test/`）：compile 零错误；全量 vitest 342 文件全过（三件套单测 80/80：守护契约 + 跨分页导航 + hub 两态 + #462/#467 回归用例随迁改写）；浏览器全量 `--no-reuse` 89 套件全过（263s；addonT08BehaviorsManage/addonSidebar/addonSettings 断言新导航链路与通道堵死，settingsPage 侧栏清单九项 + 滚动探针视口适配；轮 2 修复后四设置套件复跑再绿）；真宿主 1.82.3 集成 core 组 408 过 / 3 败——3 败全为 T15 样例族长会话尾部装载超时（T18 批次在案已知抖动），`VSIDIAN_TEST_CASES=T15` 定向重跑 6/6 绿（`integration-core-final.log` / `integration-t15-retry-final.log`）；style-contract 八项检查 EXIT=0（`stylecontract-final.log`）。review-loops 三轮收敛：轮 1 全清单（F1–F7）、轮 2 独立复核（2 P2 + P3 若干，均已修复：生产导航回调补微任务延迟对齐 ui-patterns 契约、守护用例补齐数组/对象控件族与 hub 形态断言）、轮 3 修复落点复核全部核实通过。文档同步：vsidian-addons.md §6.1 三分页语义、ui-patterns.md（同页双态与跨分页导航模式 + sliders/inputCursor 图标登记）、keybindings.md T08/T12 段、vsidian-addons-coverage.md、CONTEXT.md 词条、CHANGELOG 两条目、A60 观感项并入 A71。

已知边界（PR 说明在册）：docs/addons/api-reference.md 生成措辞仍含旧名「行为冲突」（源注释被 addon-api 基线锚定，须 `--emit-baseline` 显式重锚定，与宿主/协议层 T08 历史票面名注释清理一并留待发行轮）；hub↔详情两态切换的滚动位置保持为软边界（#467 守卫只保同态重建），同族三项边缘 UX——搜索定位 hub 条目而宿主详情态在场时定位静默失效、hub→详情切换触发按钮焦点按未命中落 BODY、导航后先渲染 hub 一帧待推送转详情（A71 人工项覆盖）。

## 双链联想本文件锚点（省略文件名）修复（2026-10-14）

worktree `wt-wikilink-same-doc`，分支 `fix/wikilink-same-doc-anchor`（基于 main c71caaab）。缺陷：`[[#`／`[[#^`（省略文件名）时联想只显占位提示、无法搜索——会话层对空目标拦下出站查询的产品决策所致；解析与跳转侧（#159）早已支持本文件锚点，本次让联想与解析同口径。语义按用户修订落档（`docs/specs/wikilink-completion.md` 新增「2026-10-14 用户修订」节）：空目标＝按当前文档枚举，确认生成 `[[#标题]]`／`[[#^块ID]]` 且**不补默认别名**；显式写出的目标（含显式自引文件名）保持补文件名别名（既有集成用例 wikilinkBlock 同文档合笔路径钉住），显式目标的 not-found／非 Markdown 分态不适用于空目标（当前文档必在）。实施：`wikilinkField.ts` 标题/块确认分支空别名不插 `|`；`wikilinkHeadingSource.ts`／`wikilinkBlockSource.ts` 增第 5 参 `sameDocFsPath`（空目标短路存在性探测、直读当前文档）；`textEditorProvider.ts` 查询与块接受两链路传 `doc.uri.fsPath` 并同口径解析目标与别名；`wikilinkSuggest.ts` 移除全部空目标占位门（出站查询、失效重查、阶段重建、落穿）；语言包删两条占位词条；styleContract 三条目描述双语同步并重生成样式指南产物。

验证（TDD 先红后绿，日志均落 `out/test/`）：定向单测 15 例先红（`unit-wikilink-fix.log`）、修后定向全绿并全量 vitest 349 文件 7995 例 + 启动器契约（`unit-wikilink-fix-final.log`）；compile 全链零错误（`compile-wikilink-fix-2.log`）；浏览器 wikilinkSuggest 定向（`browser-wikilink-suggest.log`）与全量 96 套件 274.77s（`browser-full-wikilink-fix.log`）；契约基线复验 + 八项检查零失败（`style-baseline-wikilink-fix.log`／`style-contract-wikilink-fix.log`）；真宿主四分片 413 过／5 败（`integration-wikilink-fix.log`）。5 败全部定性、未解释失败为零：①T15 输入/界面/渲染样例三例（#364，等待页面装载超时）——单宿主定向复跑全过（`integration-retry-5cases.log`），且基线 c71caaab 自身 CI（run 38534528985，不含本轮任何变更）同用例同模式失败在案；②T07 调序（#356）——敏感名单在案（近 30 个 CI run 6 败约 20%、本地单跑稳定通过），本轮单宿主复跑通过；③#69 大纲剪贴板——单宿主独立桌面复跑同败，失败模式与 T18 批次在案定性（独立桌面无前台剪贴板服务的环境性失效）一字不差，且本变更不触及剪贴板/大纲任何代码路径。双链联想全部 16 例联想用例及跳转/显示相关用例全过。**全部自动化通过不等于用户验收**；真机 IME/物理键盘与观感项见 A75。

## CI 纯文本文档豁免机制（2026-10-24）

PR #647（合并提交 570db7a1）：变更集仅含纯文本文档（`.md`/`.txt`）时 CI 自动跳过全部检查 job——`changes` 探测 job 判定（纯内建 while/case 逐行判定、`--no-renames` 防源码改名绕过、fail-open 异常一律照常全量），豁免时检查结论为 skipped、满足远端必需检查；扩展名集合在 ci.yml 的 `changes` job 内维护。机制经三轮审查收口（R1 修探测脚本 `-e -o pipefail` 下 grep 无匹配中止、R2 修重命名绕过面并同步 `integrationCaseGroups` 契约断言、R3 确认无新增缺陷）与 8 场景探测脚本驱动验证（含源码改名 `.md` 反例）；PR CI 全绿为 attempt 3（#43 表格用例前两轮 runner 环境超时，本地同代码 PASS 1761ms 与 main CI 1561ms 旁证归因为环境抖动）。**豁免路径的端到端验证即本节所在提交**：该提交仅改本 `.md` 文件，直推 main 后 CI run 应只含 `changes` 一个 job、其余检查 skipped；若 run 照常全量即豁免未生效的失败信号。

## 通用准备

- 安装 VSIX（`vsidian-0.1.0.vsix`）到 VSCode 1.86+：命令面板 →「Extensions: Install from VSIX…」。
- 打开方式：安装后打开 `.md` 文件默认进入 Vsidian（#38 起注册为默认编辑器）；改回原生用右键「打开方式…」选文本编辑器，或「Reopen With… → Configure default editor for '*.md'…」修改关联设置。
- 切换视图：编辑器标题栏三态按钮（实时预览 → 阅读 → 源码编辑器循环，只显示下一步的图标与提示），或命令面板 →「Vsidian: 切换到下一视图模式」及三个显式目标命令。

## 一、输入与组合（#3 / #12 / #13）

### A1. 中文 IME 真实组合输入（#3）

先在刚打开且未编辑的普通段落及空白表头中输入中文，经历多次候选更新后确认，再保存并重开。确认没有「检测到无法安全同步的外部修改」横幅，磁盘保留中文；随后再执行以下 Esc 与真实外部冲突场景。

1. Windows VSCode 1.86.2 的 live 视图先选中一个已有汉字，切换中文拼音 IME，输入拼音使候选窗出现，再按 Esc 取消候选；确认英文字母留在原选区。
2. 不作外部编辑，连续重复数轮；保存、关闭并重新打开文档，比对编辑器、TextDocument 与磁盘文本，确认无重复字母、丢字或暂停横幅。
3. 另开同一文件，在一轮组合期间由另一编辑器修改本地选区，确认真实重叠修改会保留本地输入并暂停。
4. 组合期间观察候选窗位置跟随光标、无闪烁跳动。

预期：候选词上屏文本正确写入并保存后回读一致；组合中途外部修改该文件（另一编辑器改同一行），上屏不被打断且冲突按「保留输入」语义处理（顶部出现冲突横幅，本地输入保留）。

复验边界（#44）：自动化能验证删除后补入拼音的 CM6 事务顺序、宿主确认与回流，以及真实 1.86.2 宿主的重叠修改保护；测试钩子无法打开 Windows 输入法候选窗或发出物理 Esc。此项保持待真实 IME 验证，执行后补充输入法名称、VSCode 启动方式、实际加载产物、复现次数与保存回读结果。

### A2. 日文 IME 组合输入（#3）

1. 添加日文输入法，live 视图输入假名并转换为汉字（确认Enter上屏与 Tab 确认候选两条路径）。

预期：与 A1 同语义，无错字、无丢字、无重复上屏。

### A3. 表格内真实键盘/IME 输入（#12）

1. 打开含表格的文档（如 `| a | b |` 一行起始两列表）。
2. 光标进入表格行，连续键入 `|` 观察自动转义为 `\|`（单元格内）。
3. 在表格单元格内用中文 IME 输入长文本、粘贴含 `|` 的文本。

预期：键入的 `|` 被转义且光标落在转义符之后；一般单元格粘贴的裸 `|` 保持原样写入（已知不自动转义），仅省略边界管道的纯空白行在首次输入时会补全边界并转义粘贴的裸 `|`；IME 在单元格内组合正常。

### A4. 表格 Tab 物理按键手感（#13）

1. 光标置于表格单元格内，按 Tab / Shift+Tab 在单元格间移动。
2. 在行末单元格按 Tab（环绕到下一表格行首格）、行首单元格按 Shift+Tab（回退到上一表格行末格）；在表格最后一行的行末按 Tab、表格首行的首格按 Shift+Tab（表格行不被缩进，按键交工作台焦点导航）。
3. 命令面板执行六个「表格：…」命令确认可见性与快捷入口。

预期：Tab 移动光标流畅无迟滞；行末 Tab 移到下一表格行首格，光标落位该行首格内容首；末行末格 Tab 与首行首格 Shift+Tab 不缩进表格行，按键按原路径交工作台焦点导航（焦点可能离开编辑器，属既有边界行为）；表格外的 Live 正文 Tab 为通用行缩进（见 #120 专段）；命令面板可检索到全部六个表格命令。

### A5. IME 组合中按 Tab 的事件序列（#13）

1. 在表格单元格内启动 IME 组合（候选窗活跃），按 Tab。

预期：Tab 归属 IME 候选选择而非单元格导航（组合不被打断、不发生导航跳格）；组合结束后再按 Tab 恢复导航语义。

### A6. 表格增删行列后滚动落位（#13）

1. 长文档中的表格（表格上方有数百行内容），滚至表格处。
2. 执行增删行列命令，观察视口。

预期：命令执行后视口不跳到文档顶部，表格区域保持在视野内；一次 Ctrl+Z 撤销一笔完整操作。

## 二、任务勾选（#9）

### A7. 真实鼠标点击 checkbox（#9）

1. live 视图与 reading 视图分别用鼠标点击任务项 checkbox（含相邻重复任务文本的场景）。
2. 用 Tab 把焦点移到 checkbox，按空格激活。

预期：点击/空格只翻转目标项；重复文本的任务项只改正确的一个；Ctrl+Z 撤销一次勾选；reading 视图点击后正文仍不可编辑。

### A8. 长文档滚动中勾选视觉稳定（#9）

1. 打开长文档（数千行以上任务列表），滚动中勾选视口内任务项。

预期：勾选写回后无滚动跳动、无视觉闪变（源位置锚定生效）。

## 三、链接与图片（#10）

### A9. 真实外开浏览器（#10）

1. live 视图对已渲染的 `https://` 链接单击；reading 视图单击同一链接。

预期：系统默认浏览器打开目标页；`file://`、`javascript:` 等危险 scheme 被拦截并给出可见反馈（非静默失败）。

### A10. 鼠标手感（#10）

1. live 视图对链接/图片区域使用鼠标：悬停、单击、Ctrl+单击、拖选文本。

预期：已渲染的普通链接和双链单击跳转；光标进入链接范围使源码显形后，普通单击保留编辑入口、Ctrl+单击仍可跳转；拖选不经误触链接；渲染态悬停出现可点击光标。

### A11. 真实 SSH 宿主图片显示（#10）【需远程环境】

1. 通过 Remote SSH 连接 Linux 宿主，安装同一 VSIX，打开含工作区相对路径图片（中文与空格文件名）的文档。

预期：图片经宿主通道在 webview 正常显示；缺失图呈现可重试错误态而非空白。

### A11b. 真实截图粘贴（#161）

1. 系统截图（Win+Shift+S / PrintScreen）后在 Live 正文 `Ctrl+V`；分别在三种存放模式下重复（设置页：与当前文件同目录 / 相对工作区根 / 相对当前文件，后两者配子路径如 `assets`）。
2. 从文件管理器复制一个 PNG 文件（文件名含中文与空格）后 `Ctrl+V`；同文件连粘两次。
3. 把子路径设为 `../escape` 后再粘贴；在设置页等输入框内粘贴一段文字。
4. IME 候选窗组合期间 `Ctrl+V`；阅读模式下 `Ctrl+V`；对刚插入的图片引用按一次 Ctrl+Z。

预期：截图生成 `Pasted image YYYYMMDDHHmmss.png` 落到所配目录（目录不存在自动创建），光标处出现 `![Pasted image …](…)` 引用且两侧视图渲染图片；复制文件沿用原名（Windows 非法字符被清洗）、重名追加 `-1`；子路径越界弹宿主通知且不落盘不插入；设置页输入框粘贴是普通文本粘贴（不接管）；IME 组合中放行默认粘贴、组合结束后再粘即可；阅读模式不接管；Ctrl+Z 一步还原插入（落盘文件保留）。

### A11c. 图片弹窗真实鼠标与另存副本（#212）

1. live 视图对已加载的图片悬停：右上角浮现按钮组（编辑 + 弹窗两枚），移开隐没；阅读侧同款悬停仅弹窗一枚。够大的独行图，按钮组贴图右上角而非整行右缘。试 35×45px 窄图和 100×60px 矮图：工具栏贴图外，编辑、预览及右下手柄可分别点按。
2. 单击图片本体（live 侧）：光标不落位、图片不退回源码；点击编辑按钮：光标进入图片源码起点并显示源文。
3. 点击弹窗按钮：全屏浮层打开；滚轮缩放（光标锚点）、拖拽平移、`0` 重置、`Esc`/点空白/关闭钮退出，焦点还原。**按住拖动图片（弹窗内与正文双视图）不出现浏览器原生拖拽缩略图与「复制」加号徽标**（弹窗内拖动即平移视图）。
4. 弹窗内点刷新后点导出：另存为对话框弹出，建议名为原图文件名；保存后字节与原文件一致（保持原格式）。
5. 对 `https://` 外链图开弹窗：导出按钮禁用且悬停有提示；对 `[![内嵌](…)](链接)` 形态：无按钮组，单击保留链接跳转。

预期：明暗主题中，图片细边线和小阴影贴住图面；悬停时右上工具栏作为一个圆角底座出现，移开隐没，无闪烁。底座和悬停按钮均不透出图色。吞点击后图片稳定不闪源码；弹窗缩放平移跟手、关闭后滚动恢复；另存副本字节级一致（非重新编码）；外链与内嵌图行为如述；无原生拖拽缩略图残影。

### A11d. 图片尺寸后缀与拖动手柄（#635/#636）

1. 打开含尺寸后缀的文档（`![[图.png|500]]`、`|宽x高`、`|50%` 与直链 `![图注|300](图.png)` 各一试）：两种视图均按声明尺寸渲染。Live 视图悬停非排除区图片相框：右下圆弯折角与右上工具栏一同显现，图面无光带，移开隐没。
2. 真实鼠标按住手柄拖动：默认等比缩放，手柄旁实时读数跟随；松手后源文尾缀改写为拖动结果（原写法族保留——原为百分比写百分比），Ctrl+Z 一步回退到拖动前。
3. 拖动中按 Esc：图片恢复原尺寸，源文不写回、不产生撤销记录。
4. 按住 Shift 拖动：宽高自由调整，写回 `|宽x高`；首次拖动出现「按住 Shift 可自由调整宽高」toast 的出现时机与观感（拖动开始时 Shift 已按下则不提示）。
5. 手柄手感：16px 折角手柄以 20px 热区抓取（视觉边缘 1–2px 内仍可抓起）；拖动中相框异色描边、手柄仍可见；试拖到 24px 下限与列宽上限。
6. 中文 IME 组合输入期间悬停并拖动手柄：组合不中断、候选不丢失，松手写回不影响未上屏内容。

预期：手柄悬停显现/离开隐没无闪烁；一次拖动恰为宿主撤销栈的一步；Esc 与 IME 场景零写回；表格格内与链接内图片按声明尺寸渲染但不出手柄（排除区），阅读视图不出现手柄。

## 四、双链（#11）

### A12. 真实 SSH 宿主双链（#11）【需远程环境】

1. Remote SSH 会话中打开含 `[[目标笔记]]`、`[[目录/目标|别名]]`、`[[目标#标题]]` 的文档（目标均相对来源文档所在目录）。
2. live 视图单击已渲染的双链；reading 视图单击。

预期：同目录短名/路径/别名/标题四种形态均能解析并打开正确目标；跨文件目标以 Vsidian 面板打开并定位，重显时保留该面板的模式。

### A13. 同名隔离与根内上行的真实观感（#196；旧 QuickPick 歧义弹窗已随同名选择废除）

1. 工作区内不同目录放置同名笔记，从其中一篇触发指向该短名的双链。
2. 从子目录文档触发 `[[../笔记]]`（根内上行）与 `[[../../笔记]]`（越出所属根）。

预期：短名只命中来源同目录目标——其他目录同名文件不再命中（无候选 QuickPick，给出目标不存在提示）；`[[../笔记]]` 打开上级目录目标；越出所属根给出「越出工作区根」提示且不打开任何编辑器。

### A14. 无工作区提示呈现（#11）

1. 不打开任何文件夹（空窗口）直接打开单个 `.md`，触发双链跳转。

预期：给出「无工作区无法解析」类的可见提示，不崩溃、不静默无响应。

## 五、滚动与回收（#12）

### A15. 滚动回收未确认输入（#12）

1. live 视图在表格单元格输入但不保存，快速滚动远离该表格再滚回。

预期：输入内容保留（CM6 状态不因视口回收丢失）；保存后磁盘回读与所见一致。

### A16. 表格网格与源码回退（#42）

1. 对照 live 与 reading 视图查看同一普通表格：表头、边框、列宽、对齐（` :---: `/` ---: `）、粗体、链接、行内代码单元格、转义管道单元格和空单元格。
2. 在 live 表格内点击首行、中间行与空单元格，直接在格子内输入中文并粘贴内容；确认光标与输入始终位于网格单元格中，左侧点阵抓手仍可见。依次按 Tab/Shift+Tab，保存、撤销、重做并重开文档。
3. 选中一行、把光标移出表格并切换阅读模式；核对这几步没有修改 Markdown。再查看缺列/多列等不安全表格的源码降级。
4. 分别打开两列表格 `a|b` / `---|---` 与三列表格 `a|b|c` / `---|---|---`，数据行均输入 ` | | `。确认每格可点击且点击不改文档；逐格键入、粘贴含管道内容和输入中文后，确认首次输入补全边界管道、文字仍在被点的列，live 网格与 reading 列位一致。中文 IME 候选未确认时取消组合，确认不提前补管道或写回；组合中快速关闭面板时，未提交候选仍可从提示取回。另用四列 ` | | | ` 和有首尾边界的空白行复核。
5. 在上述空白格中文组合期间由另一编辑器触发全文重同步；确认本地候选不被全文覆盖，面板显示暂停提示并可复制取回。普通非重叠外部增量仍应与提交后的目标格文字并存。
6. 在格内拖选、双击、三击、Ctrl/Cmd+A 后按退格或剪切；再在格边连续按 Backspace/Delete。确认只清空当前格内容，源管道、两侧隔离空格、对齐声明和其他格保留。空格子所在行还有内容时，退格不删行；全空时，从首列退格直接删行。方向键不应多停一步，自己键入的正文空格仍可正常删除。省略首尾管道的表格清空边缘格时，允许自动补齐边界以保持列数。
7. 在三列表格逐一点中间列的文字、带空格的空格与 `||` 形成的零宽空格；确认可见光标留在中格，键入文字后只修改中格，保存重开仍为三列。编辑器失焦时零宽格光标提示应消失。
8. 用鼠标从表格前的段落跨行拖到表格后的段落，再反向拖选；选区可横跨整张表格，但不露出 `| --- |` 分隔行或管道标记，端点落在格内容上（停在管道、空白或分隔行上时收缩到最近的可见内容边界）。用键盘跨表扩选后按退格，只删除选区覆盖的可见内容，隐藏结构保留。
9. 清空三列表头中格，按左方向键进入左格末尾，输入一个字并退格删除；按右方向键返回空中格，再输入中文或英文。到中格末尾按右键，应进入右格开头；按左键应返回中格末尾。每次移动后核对可见光标和实际输入所在格一致，格内左右键仍逐字移动。清空后再失焦、点击回中格，重复两次，光标应保持原来的内容起点，输入文字前不应多出空格。对数据行、Delete、Ctrl/Cmd+A 后删除重复操作。另打开原文为 `||` 的空中格重复上述操作。核对中格与两侧的底色和边框，保存重开后仍为三列。
10. 在表头末格末尾按右键，应进入首个数据行首格，按左键可返回表头末格，不能进入隐藏对齐行。上下键在相邻可见行的同一列移动；表头上移、末行下移才离开表格。从表前或表后逐行上下移动，应能进入首行或末行，不跨过整表。对空数据行和窄列软换行重复检查，格内软换行应先移动到相邻视觉行。每步输入一个字并删除，核对输入位置与光标一致。
11. 在表头、数据行、空格子及文字中间按 Enter/Shift+Enter，应在当前单元格内显示换行，光标落到下一视觉行，表格不拆散。直接退格应合回原行；输入中英文后删回行首再退格，也应合行且不影响相邻格。连续换行两次后逐次退格，检查空行依次合并；行内代码首、中、尾同样检查。按上下键在格内换行之间移动，保存重开并切换阅读视图，确认不显示 `<br>` 源码。撤销一次换行应恢复原文。格内换行以无属性的 `<br>` 保存，普通段落及代码中的字面 HTML 仍保持原有转义规则。
12. 在同一列比较源码 `|文字|` 与 `| 文字 |`，并在格内加一处换行。实时预览中左右留白应一致，续行与首行对齐。仅点击或切格不应改源文；实际编辑紧凑写法后，切到源码确认只补齐改动格与管道之间的隔离空格，一次撤销可连同本次内容一起恢复。

预期：live 安全表格始终显示连贯网格，不显示整张表的管道符和分隔行；点击单元格后整表网格、列对齐及点阵把手仍在，文字直接输入当前格。输入经原文写回，中文 IME、粘贴与键盘导航不丢字。网格内链接单击即跳转，格内空白单击进入编辑（2026-10-05 用户裁决改版，Ctrl+单击为冗余入口）。行内代码及转义管道符不切列，空单元格可点击；尾边界管道符后的空白不多出一列，不安全表格保留可编辑源码。reading 保持只读 table 对齐语义。最终磁盘文本只包含实际编辑，滚动离开再返回不丢未确认输入。

自动化证据（2026-09-25）：开发态与 VSIX 安装态的真实 1.86.2 宿主均通过单元格文字命中、网格布局和边框绘制断言；单测覆盖纯空白行的两列至四列映射、首次写回、IME 组合取消与确认、候选快照增量维护、关闭取回、外部变更对账，以及千行表首键和组合取消的有界扫描。组合提交后立即关闭、且宿主写回队列仍被另一面板阻塞时，单测验证候选文本可取回；已确认 seq 重传即时复用缓存确认，关闭时不会误报未确认输入，未确认重复请求仍可取回。真实鼠标、中文 IME 候选窗和视觉观感仍待人工验收。

本轮补充（2026-09-25）：新增单测复现了非空跨行选区使表格分隔行源码显形，以及中格空白删尽后网格标记被内容标记包住的绘制问题。开发态与安装态真实宿主各新增两例，核对跨表选区边界、分隔行隐藏、中格连续退格再输入后的三列 DOM 与底色、保存回读。物理鼠标路径仍按上述第 8、9 步由用户复验。

再次复验（2026-09-25）：用户确认上一轮光标修复仍无效。新增 `npm run test:browser`，直接用 Chromium 原生键盘和组合输入驱动生产控制器，检查真实 DOM 光标与退格结果。原生 Backspace 可作为 `input.type` 回流，不能只保护 `delete` 事务；删到零长度会换成不可编辑 widget，中文候选区间因而失效。清空时保留一个填充空格，并修复既有 `||` 格点击未聚焦及 IME 启动缺少文字节点的问题。此测试覆盖表头/数据行 × 四种起始路径 × 中英文，共 16 例；浏览器自动化不替代用户 Windows 输入法候选窗验收。首次运行用 `npx playwright install chromium` 安装测试浏览器，也可设 `VSIDIAN_TEST_BROWSER_CHANNEL=msedge` 使用已安装的 Edge。

### A16a. 表格悬停新增、点阵把手与拖排（#43、#72、#75）

1. 鼠标位于表外和表格中部时，底部／右侧新增带不显示、不常驻占位；靠近底边显示新增行窄条，靠近右边显示新增列窄条，居中加号及对应提示正确。鼠标移入操作带不闪退，离开后隐藏。
2. 悬停行左沿或列上沿，点阵把手紧贴表格边沿且对准对应行／列。单击把手建立整行／整列选择，统一淡底与圆角外框；独立“选择第 x 列”按钮不存在。选择本身不改变文档或撤销历史。
3. 沿左侧把手栏竖直拖动末行至表头前，再拖动表头到末尾；检查插入线与最终内容顺序，必须为插入式移动而非两行交换。新首行成为表头，分隔行保持在其后，一次 Ctrl+Z 恢复一次移动。
4. 沿顶部把手栏横向移动列；表头、数据及该列对齐信息一起移动，一次撤销恢复。按下后不移动应仍为选择；Esc／取消、失焦不得错误提交移动。
5. 对空单元格、转义管道、行内代码、CRLF 文件重复操作，保存重开检查内容。滚动长表格后控件对应当前可见行列，重绘不丢拖动状态，旧控件不可操作；IME 候选活动时不误触拖排。

预期：结构操作经同一 TextDocument 写回链路落盘；点击、选中和拖动预览不生成文本历史，IME 组合不触发拖动。不安全表格仍为源码，不出现网格控件。真实鼠标手感和参考图的视觉细节须由人工验收。

历史证据（2026-09-25）：旧版本开发态与安装态验证过行列轮廓绘制，但用户随后明确验收不通过。新版本须同时核对原生鼠标路径和三张参考图；本节人工项保持待验。

### A16b. 表格矩形选择、复制与结构删除（#57、#72–#74）

1. 在至少 4 行、3 列的表格中，从第二列某格拖至下一行第三列，检查 2×2 矩形整格高亮；反向重复。背景连续、外围圆角描边、内部网格线可见，第一列不被选中；空格同样有效。格内局部文字选择保持原语义。
2. 复制该区域到普通文本编辑器：仅所选内容组成完整 Markdown 表格，选区首行作为表头、紧接分隔行；不额外复制原表头。另测空格、中文、内联格式和转义管道。
3. 局部区域按 Delete／Backspace 仅清格内内容；满行选区删除对应行，满列选区删除对应列。两种删除键都测试，表格外正文及未选内容不变。一次撤销恢复整次操作。
4. 删除表头后下一数据行晋升；整行为空时在最左格起点退格删除该行；最后一行／列仍可删尽，整表连同分隔行消失，光标落点合理。
5. 全表格区选择后一次删除整表；另测从表外正文跨表建立普通文本选区，未选正文保持不变。保存回读无残留管道或分隔行，一次撤销恢复。
6. 选择后点击别处、切换模式、失焦及外部修改不遗留过期高亮；格内中文候选、连续输入、退格与多行粘贴不回归。

预期：高亮、复制、删除共用矩形格区；隐藏 Markdown 结构不成为可见格。完整行列执行结构删除，局部区域清内容，整表覆盖优先删表。真实 IME、鼠标手感和参考图对照仍待用户验收。

历史缺陷：#57 旧实现静默拒绝批量删空表头，也把跨格选择当作线性文本区间。这些行为不符合 #72 已确认规格，不再作为可接受限制或新测试的期望。

基线证据（2026-09-25）：重做前 compile、1115 项 Vitest、25 项 node 契约和 47 项 browser 测试通过。这只建立回归基线，不能证明新规格已满足；重做后的执行结果另补。

本轮执行记录（2026-09-25，#72–#75，`preview-5760` 本地工作树）：

- `npm run compile` 通过；`npm run test:unit` 的 1134 项 Vitest 与 25 项 node 契约全部通过。
- `npm run test:browser` 共 62 项通过（57 项表格／输入回归、5 项 Mermaid 回归）。原生鼠标验证矩形格区、行列把手拖排与跨表无效落点，原生复制验证独立 Markdown，IME 覆盖候选更新、零宽格承载及确认后无拼音残留。
- `npm run test:integration` 在 Windows 独立桌面运行真实 VSCode 1.86.2，113 项用例通过、退出码 0。`table43-crlf.md` 用例核对实际选中格数、计算背景色及外围边框宽度。
- 两路独立审查已报问题修复后复核：程序化定位／模式切换清理、矩形输入替换、零宽格 IME、空格起点拖选、跨表拖排与代码管道符复制；仅复制到普通 Markdown 解析器时补必要管道转义，显示内容保真。
- `git diff --check` 与 file-tree 严格校验通过。浏览器截图位于 `out/test/browser/table-region-2x2.png`、`table-add-row-band.png`、`table-edge-handles.png`。本轮结果不代替安装态验证或真实输入设备验收。

安装态与包检查补充：工作树保持未提交，常规 `npm run release:check` 按规则拒绝脏工作树；使用脚本提供的 `node scripts/release.mjs --allow-dirty` 完成本地包检查，36 个文件、解压约 3965 KB，必需清单／禁止模式／体积检查通过，未上传。产物为本目录 `vsidian-0.1.0.vsix`。

该 VSIX 安装态首轮为 112/113，唯一失败是既有 Mermaid 可见性断言（`visible=false`、`display=block`），本轮表格用例通过。完全相同的 VSIX 复跑后 113/113、退出码 0。现有探针只采样第一张图，可能受滚动与绘制时机影响；本轮未单独实证其瞬态根因，未据此修改 Mermaid 渲染或放宽断言。自动验证仍不代替用户实际验收。

人工状态：**待用户复验**。可在本目录开发宿主打开 `.scratch/table-interaction-rework/验收样例.md`，按 A16a／A16b 操作，特别复核实际中文候选窗、物理鼠标手感及截图外观。

> **#57 AC1 失败复现的留痕说明（联合分支审查后补充）**：AC1（跨格选区防护）的失败复现以浏览器回归脚本的 drag-row / drag-column / drag-table-outside 三个场景为准（`page.mouse` 原生鼠标路径）——jsdom 单测无法驱动真实拖选，集成用例的选区经测试命令注入，均不能等价替代。

**阅读模式复验**：用鼠标正向和反向拖选 2×2 区域（含空格），确认只有矩形蒙版和圆角外框；拖回起点格或拖出表格应继续普通选字。将矩形选区复制到文本编辑器，确认只有所选格的 Markdown。点到表外或切换模式后，选区应消失，且文档没有改动。

在含序号、长行内代码和正文的多列表格上缩窄窗口，再拉宽。确认「折行」随可用空间重新分列：短内容列较窄、长代码在格内折行，右侧列无需横滚即可看到。切换「保持单行」后，纵滚到长表中段，拖动阅读视口底部的横向滚动条确认右侧列可达；滚出表格或切回折行时滚动条消失。重新打开设置确认所选档位保留。

### A16c. 表格数据行透明观感与叠加层（#213）

1. 明暗两主题分别打开含多行表格的文档（live 与阅读两模式）：数据行与分隔行背景透明到编辑器背景（与正文底色一致、无灰底），表头行保留淡底色与底缘分隔，frontmatter 标题栏底色不受影响。
2. 在透明行上执行叠加操作逐一观感：矩形拖选蒙版、整行／整列选择填充、拖动排序列时的半透明拖动态与落点线、锚点跳转闪烁高亮、原生文本选区——高亮清晰可辨、无与编辑器背景融为一体的失分辨情况（选中色计算基略变亮属预期）。
3. 用户片段验证变量粒度：在 CSS 片段中设 `#app { --vsidian-table-row-background: rgba(128,128,128,0.1); }` 后数据行恢复灰底；删掉该变量恢复透明；`--table-background` 仍只影响表头格／阅读表头／fm 标题栏（与数据行解耦）。

预期：表格结构感由单元格边框与表头行承载，数据行不再有自带底色；所有叠加层在透明基上视觉正常。

## 六、安装与远程环境（#15）

### A17. 日常使用 VSCode 安装实测

自动化已覆盖安装态回归：VSIX 经 CLI `--install-extension` 真实安装进 1.86.2 便携宿主的隔离扩展目录（安装注册链路），再以安装解压产物为扩展来源跑通全部 88 集成用例（见 `test/integration/runInstalled.mjs`；1.86 测试模式要求 extensionDevelopmentPath 存在，故 dev path 指向安装解压目录，加载代码仍是 VSIX 产物）。同一 VSIX 也已安装到便携版 `data/extensions`，待验证**日常使用的真实 VSCode 实例交互**：

1. 在自己日常使用的 VSCode（1.86+）安装 VSIX，重启。
2. 打开日常笔记文档（安装后默认进入 Vsidian），编辑、保存、关闭、重开；也可经「Reopen With…」在原生编辑器与 Vsidian 之间切换验证。

预期：安装无报错；扩展出现在已安装列表；重开后内容与保存时一致；卸载后 `.md` 恢复原生打开。

### A18. CentOS 7 Remote SSH 最小烟测【连接已通，功能交互待验证】

1. 准备 CentOS 7 远端（glibc 等系统库保持旧版，不升级——ADR-0001 约束），本地 VSCode 1.86 经 Remote SSH 连接。
2. 远端扩展目录安装同一 VSIX。
3. 打开远端 `.md`：中文编辑、保存、切换 reading、勾选任务、单击已渲染双链、查看图片。

预期：扩展在远端扩展宿主激活，上述操作行为与本地一致；webview 由本地渲染，远端只跑宿主侧代码。

> **阶段结果（2026-09-24）**：便携版 VSCode 1.86.2 + Remote SSH 0.108.0 已连接 CentOS 7.9 虚拟机，远端服务端与本机同为提交 `903b1e9d8990623e3d7da1df3d33db3e42d80eda`；日志记录服务端监听、SSH 隧道建立，远端 VSIX CLI 安装成功并由 `onCustomEditor:onegayi.vsidian.editor` 激活。用户截图确认 Vsidian 首屏显示标题、任务框、双链与 SVG；远端文件核对确认中文输入“远程写回测试”及任务勾选从 `- [ ]` 到 `- [x]` 已保存。新版 VSIX 重载后，用户确认 live 双链普通单击可打开“目标笔记”（#28）。用户随后提供同一远端文档的 reading/live 双模式截图，证明模式切换可用，同时发现阅读标题过大（#30）。真实宿主字号回归测得修正前 live 21.7px、reading 48px；修正后 58 例集成与安装态回归通过，修正包已同时装入便携版和远端扩展目录，仍待用户在远端窗口重载后目视复核。远端系统实际 glibc 为 2.17，`/usr/local/bin/getconf` 原先伪装为 2.35，已改为委托 `/usr/bin/getconf` 返回真实值。服务端启动时提示 glibc 2.28／GLIBCXX 3.4.25 依赖不足，但本次连接仍建立。路径/别名/标题双链与断连恢复仍待复验。

### A19. 新版 Windows 回归（#15 验收项）

1. 在 Windows 10（或另一台 Windows 11 机器）安装 VSIX，执行 A17 的步骤与任选 A1–A16 若干项。

预期：行为与本机 Windows 11 一致。

## 七、格式符号显形

### A20. 同行 mark 的光标手感与列表圆点

1. 在 live 视图输入 `- 正文 **粗体** [链接](a.md) [[笔记]]`，依次把光标移到列表符号、正文、粗体内容、链接左侧/文字/URL/右侧、双链内部。
2. 用鼠标点击普通文字、用方向键进入已渲染的链接和双链，观察同一行每段语法的源码与列表圆点；已渲染链接普通单击会跳转。
3. 在无序父项下，用两空格缩进一个有正文的子项和一个空子项（在减号后键入空格）。光标停在空项末尾时，两颗子项圆点应同列；选中标记时显出减号，标记列不动。在空项下一行直接写正文，再切换到阅读：正文应成为该子项内容。插入空白行后重试，正文应独立成段。
4. 在 `1. 父项` 下方缩进两格再手写 `- `。输入空格后应立即出现空子项圆点，离开该行也不应把父项画成标题；用输入法继续写入时不应同时出现减号和圆点。换成 `10)` 父项、任务父项或有序子项，再加两格写孙项；Live 的符号仍与原文同列，Reading 应保持相同层级。用 Tab 把同级项入列时也只加两格。

预期：仅光标触及的语法范围显形；列表源码符号只在标记附近显形，且显形时没有第二个伪圆点。正文位置的列表符号保持格式化圆点；链接左右端及中间均能进入源码编辑。移动光标不改写文档。

标题例外：在 `# 标题 **粗体**` 中将光标放在标题正文任意位置，`#` 应显形；粗体 `**` 仍只在光标进入粗体范围时显形。Setext 标题的下划线标记在光标进入对应标题块时显形。

验收记录（2026-09-24）：用户在 F5 扩展开发宿主针对本次标记范围调整反馈「通过」；真实 VSCode 1.86.2 宿主集成回归中，标题正文光标显形与另一标题保持隐藏的交互用例通过。其余人工验证项仍按各节状态分别记录。

## 八、模式排版对照（#32）

### A21. 实时预览与阅读模式的基础排版切换对照

1. 打开含标题、普通段落、列表、引用与表格的文档（集成 fixture `typography.md` 同构即可）。
2. 在 live / reading 两模式间反复切换，对照普通正文与同级标题的字体、字号、行间距和左边缘位置。
3. 修改 VSCode「编辑器字体大小」设置后回到扩展面板，再次切换对照。

预期：普通正文两模式字体族、字号、行高、左留白一致；同级标题字号一致（层级倍率照常）；列表、引用、表格的基础排版一致；改编辑器字号后两模式同步变化；切换不产生保存与撤销历史。

> **阶段结果（2026-09-24，自动化对照）**：#32 统一基线后，真宿主 1.86.2（默认编辑器字体设置）经 `view.state` 排版探针实测——
>
> - 正文（普通段落）：live 与 reading 均为字体族 `Consolas, "Courier New", monospace`、字号 14px、行高 21px、左留白 24px，四项逐字一致。
> - 列表、引用、表格：两模式字体族与字号均一致（表格删除了阅读侧 0.92em 缩放后对齐）。
> - 一级标题：两模式均 21.7px（基线 14px × 同倍率 1.55）。
> - 编辑器字号 14px → 18px：live 与 reading 正文同步变为 18px（宿主注入 webview 的 `--vscode-editor-font-size` 随配置即时更新，两模式同引一个变量）。
> - 修正前实测（缺陷证据）：reading 正文字号固定 15px、行高 1.6（24px）、字体族为 UI 字体 `Segoe WPC`，live 字号 14px、行高未定值、正文零左留白——即工单所述不一致。
>
> 刻意保留的语义差异：标题层级倍率（1.55–1em）；代码块、行内代码与表格单元格的等宽字体（与基线同族，因为基线即编辑器等宽字体）；阅读模式 760px 限宽（块级居左，左缘始终等于基线留白，不随窗口宽变化）；引用、列表的语义缩进。行高回退说明：宿主不向 webview 注入 `--vscode-editor-line-height`（实测缺失），基线回退 1.5 数字行高，随字号自动缩放。
>
> 用户目视复核（连续切换的阅读手感、760px 限宽观感、24px 留白与工具栏的视觉关系）仍待执行；完成后在此补充记录。

## 九、独立设置页（#33）

### A22. 设置页入口、生命周期与重启回读

1. 不打开任何 Markdown 文档的窗口，命令面板执行「Vsidian: 打开设置」。
2. 打开任一 `.md` 后点击编辑器工具栏「设置」按钮；关闭设置页后再次从两个入口分别打开。
3. 打开/关闭设置页期间观察当前文档：内容、dirty 状态与 Ctrl+Z 撤销历史。
4. 页面呈现：标题与界面归属 Vsidian；在 #34 接入前应显示空状态（无占位开关）。
5. 重启 VSCode 后重新打开设置页（#34 接入实际设置项后执行本项最有意义）。

预期：无文档时命令入口可用；页面标题为「Vsidian 设置」，不进入也不跳转 VSCode 统一设置中心；打开/关闭不改文档内容与撤销历史；空状态文案明确、无不能生效的开关；设置按用户级保存，重启后保持。

自动化已覆盖（2026-09-24，真实 1.86.2 宿主，集成用例 3 例）：命令与工具栏入口、无文档打开、关闭重开、打开/关闭不改文档版本/文本/写回数且撤销历史保留、fixture 定义下有效值保存回读、无效值与未知键拒绝、面板装载拉取与变更广播、设置页消息链路保存。空窗口命令激活经独立套件实测（`node test/integration/runSettingsActivation.mjs`）：命令执行前扩展未激活、执行时经 contributes.commands 自动派生激活生效，故未添加显式 activationEvents。#34 已接入首个实际设置项「显示行号」，页面不再是空状态；设置页目视呈现（开关位置、说明文案）与真实重启回读仍待人工。

联合分支补充验证（2026-09-25）：设置保存尚未完成时关闭页面的契约测试先复现 `Webview is disposed` 未处理拒绝；修复后契约通过，开发态与 VSIX 安装态完整回归均未再出现该错误。真实重启后的设置回读仍待人工验证。

#### 后台标签页保活设置组（ADR-0024）

1. 打开「设置 → 常规」，确认「后台标签页保活」位于「默认编辑器」下方，标题有叠层图标和通栏下边线。默认开启，三个滑块处于可用状态，读数为「30 分钟 / 8 个 / 96 MB」。
2. 关闭总开关，确认三个滑块立即灰化且不可操作；重新打开总开关，确认滑块恢复可用。将时长调到 0，改动另外两项；关闭并重开设置页，确认开关和三项读数回显，时长显示「不限时」。关闭总开关后再次打开，原预算值仍保留。
3. 把界面切到英文，确认组标题为 `Background tab retention`，读数切成 `No limit`、`tabs`、`MB`，非零时长显示 `min`。

## 十、源文件行号（#34）

### A23. 行号显示、开关与表格段首

1. 打开任一 Markdown 文档进入实时预览：确认左侧使用源文件物理行号；安全网格表格只显示表头所在的段首行号，隐藏其分隔行和数据行的编号。源码回退表格继续逐行编号；长段落软换行不新增行号。
2. 编辑验证：在文档开头与中部增删多行、粘贴多行文本、Ctrl+Z / Ctrl+Shift+Z 撤销重做，观察行号随当前源文更新；另开编辑器改同一文件（外部变更），行号同步。
3. 设置开关：编辑器工具栏「设置」打开 Vsidian 设置页，切换「显示行号」开关——当前与其他已打开的实时预览面板立即生效；关闭再重开 VSCode 后开关状态保留。
4. 模式切换：切到阅读模式确认无行号与空行号栏；切回实时预览行号按设置恢复。
5. 宽编号：打开 10 万行级大文档滚到底部，确认 6 位编号完整可读；行号列按最大编号预留宽度，滚动时正文位置稳定，关闭行号后正文回到页面留白基线。
6. 打开有两张表的长文档，分别编辑表外段落及第二张表，再滚回第一张表；确认每张表仍只有段首编号，左侧抓手不遮住数字。

预期：显示出的编号始终对应源文件物理行，安全表格只显示段首；开关即时生效且持久化。行号列与正文采用流内布局，不遮挡正文；阅读模式无行号，大文档行号 DOM 有界、滚动流畅。

自动化已覆盖（2026-09-24，真实 1.86.2 宿主，集成用例 9 例 + #34 相关单测 18 例）：上述 1/2/3（含两面板广播与新面板拉取持久值、开关不改文档版本与写回）/4/5 的可观测部分——第 2 条编辑场景全覆盖（开头/中部插入多行、单事务粘贴多行、表格命令真实删除行、宿主 WorkspaceEdit 外部变更增删行、CRLF 文档编辑与撤销随动）；large.md 布局契约按流内布局断言（10 万行 6 位编号列宽全程预留，开启行号正文内缩 89.6px 恒定、滚动无回流，关闭回到 24px 基线；宽编号压缩机制已随布局修订移除）；行号 DOM 数量有界（视口级）。单测层另有 main.css 变量/字号规则的双写钉子（lineNumberCssContract.test.ts，防两处落点漂移）。待人工项：真实重启 VSCode 后开关回读（集成单进程无法等价模拟重启；globalState 持久化语义已经 #33 单测层同一持久层重建服务验证）、长文档滚动中行号跟随的手感。

> **P0 修复记录（2026-09-24，用户验收发现）**：行号开启时正文整体不可见、行号可被鼠标选中。根因两层——① webview CSP `style-src` 自首个提交起未放行内联样式，CM6（style-mod）运行时注入的 baseTheme 样式表被浏览器拒绝（`<style>` 元素存在但 `sheet` 为 null），`.cm-scroller` 退化为 block；此前无行号栏时 block 与 flex 单子元素视觉等价故从未暴露，#34 行号栏成为第二个 flex 子元素后与正文上下堆叠、正文被推出视口。② CM6 Gutter 以 JS 内联样式设置 `position: sticky`，sticky 被包含块钳制在内容盒左缘，抵消了行号栏的负边距、使其覆盖正文。修复：CSP 追加 `'unsafe-inline'`（仅样式，脚本仍 nonce 门控）；行号栏 `position: relative !important` 压过内联 sticky；`user-select: none` 禁选。新增 `view.state.paint` 绘制层探针与集成用例（正文命中测试可见性 + CM6 注入样式存活 + 行号禁选），既有 DOM 数量/几何坐标类断言无法拦截此类缺陷。
>
> **行号垂直对齐修复（2026-09-25，用户验收发现）**：软换行折成多视觉行的源码行，行号落在折行块垂直中心（折 2 行偏低约半行、折 3 行低约一整行；单视觉行与标题行原本对齐）。原因为 `.cm-gutterElement` 的 `flex + align-items: center` 把数字居中于整个源码行块（软换行时即多视觉行总高）。改为 CM6 原生口径——**行号锚定首个视觉行**：顶部锚定 + 半差补偿公式（补偿量 = (正文行高 − 行号行高)/2，两侧同用 1.5 行高比）。取舍：标题等高行（行盒高于常规行）行号偏高数像素，与 CM6 原生行为一致。契约由 lineNumberCssContract.test.ts 钉住（禁用块内 `align-items: center`、补偿公式在场）；对齐效果属目视项，随 A23 人工复核。
>
> **行号布局修订（2026-09-25，用户决策，取代上述 P0 记录中的留白带叠加方案）**：行号列改为**流内布局**——`行号列 + 固定间距（--vsidian-ln-gap = 2 × VSCode UI 字号，响应界面元素大小）+ 主体文字` 的总宽 = 行号关闭时的正文宽度；列不外扩、正文向右内缩，关闭行号（或阅读模式）时正文回到 24px 页面留白基线。此修订正式取代 #32 验收中"行号栏不得右移正文基线"的旧口径（该口径源于留白带叠加设计，带宽 24px 无法容纳宽编号与合理间距，用户已决策改为内缩式）。scaleX 宽编号压缩机制随带宽约束一并移除：CM6 按文档最大行号预留列宽，真宿主实测 10 万行文档开启行号正文内缩 89.6px 全程恒定（滚动无回流），关闭行号回到 24px 基线。旧 P0 记录中 `position: relative !important` 压制内联 sticky 的做法随之退役（流内静态位与 sticky 钳制一致，无需干预）。
>
> **光标明暗主题自适应（2026-09-25，用户验收发现两轮）**：深色主题下光标黑底黑色不可见。第一轮诊断有误：`.cm-cursor`/`.cm-selectionBackground` 是 CM6 `drawSelection()` 扩展的产物，本扩展未启用该扩展——光标实为**原生 caret**，颜色由 baseTheme 的 `caret-color` 决定（light 变体写死 black），故第一轮引 `--vscode-editorCursor-foreground` 覆盖 `.cm-cursor` 的规则不命中任何元素（无效修复），运行时探针实证 `cursorBorderColor=null` 后推翻。最终方案（用户指示：**自适应明暗，不硬编码 dark 也不硬编码颜色**）：`syncController` 以 `darkCompartment` 声明 `EditorView.darkTheme`——初始按 webview body 主题 class 判定（`vscode-dark`/`vscode-high-contrast` 为暗，`vscode-light`/`vscode-high-contrast-light` 为亮），MutationObserver 监听 body class 热跟随宿主主题切换；caret 颜色完全交给 baseTheme 内建变体（light: black / dark: white），main.css 零颜色代码。真宿主 Dark+ 实测 `darkTheme=true`、`caret-color=rgb(255,255,255)`。契约由 test/unit/editorChromeCssContract.test.ts 钉住（facet 热跟随行为 + main.css 不得出现 caret/cursor 硬编码规则）；浅色/高对比主题下的观感属目视项，随 A23 人工复核。

## 十一、标题栏三态切换与全局模式记忆（#38）

### A24. 三态按钮循环、多标签独立、重启恢复与未保存保留

1. **三态循环与图标/提示**：打开一个 `.md`（默认进入 Vsidian 实时预览），观察编辑器标题栏按钮——实时预览态显示「切换到阅读模式」（书本图标），点击进入阅读；阅读态显示「切换到源码编辑器」（代码图标），点击切到原生源码编辑器；源码态显示「切换到实时预览」（铅笔图标），点击回到实时预览。命令面板执行「Vsidian: 切换到下一视图模式」应走同一循环。
2. **多标签各态独立**：开两个 `.md` 标签，A 切到阅读、B 保持实时预览；点击标题栏按钮时只作用于当前活动标签，另一标签状态不变。
3. **重启恢复与全局记忆**：切到阅读模式后关闭面板，打开另一个 `.md` 应直接进入阅读；切到源码编辑器后新开 `.md` 应落在原生编辑器。重启 VSCode 后该记忆仍生效；若窗口重开时恢复的 Vsidian 标签在源码记忆下被弹回原生，点铅笔按钮一步切回即属预期。
4. **未保存内容跨切换保留**：实时预览输入若干文字不保存，依次切到源码编辑器再切回——未保存内容全程可见、文件仍为 dirty、磁盘未被写入（纯视图切换不隐式保存）。
5. **diff 视图无按钮**：对两个 `.md` 执行「比较选中」（或在 SCM 更改列表点开 `.md`），对比视图的标题栏不出现三态按钮；此时执行命令面板切换命令应提示「对比视图不支持视图切换」且不改变对比视图。
6. **IME 组合未上屏时切换（#38 评审补充）**：在实时预览用中文输入法输入到组合态（拼音未上屏），直接点击标题栏三态按钮切到源码编辑器，再切回实时预览——组合文本应不丢失，或按项目冲突保留约定处理（出现「未确认输入已保留」类提示可取回）。自动化覆盖说明：组合中收到 `view.mode.set` 不打断组合缓冲链路（提交与 flush 照常、切回后输入保留）已有 jsdom 单测钉死；真实浏览器在容器切换时对未上屏拼音的处置无法无头模拟，须在此人工验证。
7. **双 Vsidian 标签的按钮随焦点切换（#38 评审补充）**：开两个 Vsidian 标签，A 处于实时预览、B 切到阅读模式；在两个标签间切换焦点——标题栏按钮应随活动标签变化（A 显示书本、B 显示代码图标）。此构型在 1.86 无头测试宿主下第二个 webview 面板创建偶发不就绪（约 5/7 轮复现，环境 flaky），集成用例已降级为「Vsidian 面板 + 原生 .md 标签」构型，双面板各自模式独立与按钮联动依赖本人工项。

预期：三态循环方向恒为 实时预览 → 阅读 → 源码 → 实时预览；按钮只显示下一步的目标；模式记忆为最近一次成功切换（跨窗口、重启保留）；已知代价——记忆停留在源码态时显式「Reopen With → Vsidian」会被弹回原生，铅笔按钮可一步切回。

## 十二、大纲面板呈现（#65）

### A25. 行内样式透传、字重语义与主题色同源的目视复核

准备一个含各类标记的文档（或参照测试样例）：

```markdown
# **重点** 结论
## *斜体* 与 `代码`
### ~~删除线~~ 与 [[目标笔记|显示别名]]
#### [链接文字](https://example.com) 尾注
##### ***粗斜*** 与普通
```

1. **标记透传**：展开右侧栏大纲，各条目按标记渲染——`**重点**` 显示加粗的「重点」（无星号）、`*斜体*` 斜体、`` `代码` `` 等宽字体带浅底、`~~删除线~~` 删除线、`***粗斜***` 同时加粗斜体；标记字符（`*`、`` ` ``、`~~`）不得以原文透出。
2. **字重语义**：无标记的条目（「结论」「尾注」等）与各级标题条目一律常规字重——与正文标题的加粗观感明显不同；仅显式粗体段加重。
3. **主题色同源**：大纲各层级条目颜色与正文同层级标题颜色一致（当前主题无分级着色，两侧同前景色）；切换明暗主题后两侧同步变化。
4. **双链/链接纯文本**：`[[目标笔记|显示别名]]` 显示「显示别名」、`[链接文字](…)` 显示「链接文字」，无 URL 透出；鼠标悬停/点击不出现链接指针与跳转。
5. **编辑跟随**：把某个标题从 `# 甲` 改为 `# *甲*`，停顿约 250ms 后大纲对应条目变为斜体「甲」；改回后恢复。

预期：标记渲染、字重、颜色均与上文一致；自动化覆盖（plainText/spans 数据对拍 + computed 字重/颜色绘制证据）见集成用例「大纲条目行内样式透传与主题色同源：标记渲染、字重与颜色绘制证据（#65）」（上列名称的前缀可检索到该用例，完整标题含副标题）；本项复核真实视觉效果（字体渲染观感、主题切换跟随）与鼠标交互。

## 十三、大纲点击跳转与常驻高亮（#66）

### A26. 大纲跳转定位、高亮跟随与滚动观感

1. **点击跳转（双模式）**：打开多级标题的长文档，展开右侧栏大纲；在实时预览点击中部某章节条目——光标应落标题行首、正文滚动到目标居中可见；切到阅读模式点击另一条目——阅读视图滚动到该标题块。两模式点击后文件不得变 dirty（零写回、Ctrl+Z 无可撤销项）。
2. **常驻高亮跟随**：滚动正文，观察大纲面板的半透明横条随视口顶部所在章节实时移动；跳转后横条停在目标条目上（不因程序性滚动的中间态抖动回上一章）；继续手动滚动后横条恢复跟随视口顶部。
3. **悬停视效（#99）**：鼠标悬停在大纲条目上——条目整行（含缩进空白区）光标变手指；悬停行出现比常驻横条更浅一档的同色背景；悬停行恰为常驻高亮行时保持常驻底色不叠加（最多两条高亮、最少一条）；悬停移开后浅色背景立即消失、常驻横条不受影响。
4. **模式切换重算**：带高亮状态下实时预览 ↔ 阅读来回切换——横条位置即时重算到当前视口对应章节，无长时间滞留旧值。
5. **快速滚动观感**：用滚轮快速长距离滚动长文档——横条更新无闪烁、无长时间错位（100ms 去抖内的短暂滞后属预期）；文档首标题之前（如 frontmatter/序言区）无高亮条目属预期。

预期：跳转与高亮均为纯视图操作（零写回、零出站编辑、不入撤销栈）；高亮以视口顶部行向上最近标题为准。悬停浅档与 located 不叠加由 CSS `:not(.located)` 承载（Chromium computed 断言已覆盖三态），浅档色阶与主题跟随的观感须由人工验收。真实滚轮手感与半透明横条观感须由人工验收（自动化只断终态与绘制层证据）。

### A26a. 层级对齐引导线（#99 视效）

准备多级标题的长文档（至少 H1–H3 三层、含跨级标题如 H1 直接跟 H3），展开右侧栏大纲。

1. **逐级多线**：深层条目左侧的竖线数量 = 其真实祖先数（H3 条目在 H1→H2 下有两条；参考 Obsidian 大纲的文件树式引导线）。每条线与对应**祖先级折叠三角的水平中心**垂直对齐。
2. **跨级无线**：H1 直接跟 H3 时，H3 行只有一条线（对齐 H1 的三角）——不为不存在的 H2 层级槽位画悬空的幽灵线。
3. **包住子树**：线从父条目行的底缘一路延伸到最末一个子孙条目的行底，把整棵子树框在内；穿过 located/悬停高亮行时线仍可见（线绘制于高亮背景之上）。
4. **折叠断线**：折叠任一父条目（三角朝右）后，其子孙行连同行内引导线一并消失；展开恢复。滚动动态展开（only-expand）后引导线与可见行一致。
5. **线观感**：1px 宽浅色竖线（亮色主题下浅灰、暗色主题跟随 VSCode 缩进引导变量自动适配）；线不拦截鼠标——点击线所在位置仍触发条目跳转或折叠箭头。

预期：引导线为纯装饰（aria-hidden、pointer-events:none、零写回）；线段渲染于每个子孙行内、相邻行视觉连成整条，折叠 display:none 时随行断开。自动化已覆盖纯函数祖先链（跨级/兄弟重置）、DOM 结构（span 数量与 left 对齐）、CSS 契约与 Chromium 绘制层（computed 背景非透明、折叠后 offsetParent 为 null）；线的颜色深浅与主题适配观感须由人工验收。

## 十四、大纲折叠滑块与手动折叠（#67）

### A27. 六档滑块、箭头折叠与滚动动态展开的人工复核

准备一个多级标题的长文档（至少 H1–H3 三层、若干跨级标题），展开右侧栏大纲。

1. **滑块六档语义**：侧栏顶栏下方应有一行结绳记事样式的滑块（六圆点 + 横线串联），默认第 6 点（H5 全展开）档；点击第 2 点（H1 档）——H2 直接子级全部出现、H3 起折叠；点击第 1 点（No-Expand）——只露各顶层标题；跨级标题（H1 直接跟 H3）应自然挂靠（H3 出现在其 H1 之下）。**口径：第 N 点 = 档 N−1**（即第 1 点 = 档 0/No-Expand、第 6 点 = 档 5/H5 全展开），与本清单他处「档 0」「档位」的写法同义。
2. **能量条填充（#99）**：滑块横线上应有从左端铺到当前档珠的填充色段（与实心珠同色，呈「充了一部分能量条」的量感）；左端到当前档之间的沿途珠全部实心、其右的珠保持空心描边；当前档由最右实心珠表达；点击/拖拽换档时填充段与珠态实时跟随；0 档（No-Expand）时填充归零、仅首珠实心。
3. **点击与拖拽选档**：单击任一圆点即选档；按住鼠标从一端圆点拖到另一端——拖动过程中档位跟随指针实时切换，松手落在最近的圆点档。
4. **箭头折叠与手动叠加**：有子项的条目左侧有箭头（展开朝下、折叠朝右），无子项条目无箭头但文字对齐；点箭头折叠/展开单条（折叠的子级整体隐藏，再点恢复）；折叠态与档位叠加正确（如 H3 档下手动折叠某个 H1，其整个子树隐藏）。
5. **滑块切换重置手动折叠**：手动折叠若干条目后切换滑块档位——手动微调被丢弃，展开集精确等于新档位语义。
6. **滚动动态展开与高亮回退**：切到 No-Expand 档，滚动正文进入某深层章节——大纲自动展开该章节的祖先链（该路径可见），其余章节保持折叠；高亮横条落在当前标题上并自动滚进大纲面板可视区；手动折叠当前高亮标题的父级——高亮回退到第一个可见祖先（父条目），不自动展开。
7. **编辑存活**：手动折叠某章节后，修改正文其他标题的文字（重命名）——折叠视图不扰动；在文档尾部新增深层标题——新标题可见（其祖先链自动展开）；删除折叠章节的子标题使其降格为叶——箭头消失。
8. **档位记忆**：切到某非默认档后关闭该文档，打开另一个 `.md`——档位应保持（全局记忆）；重启 VSCode 后仍保持。
9. **大幅重排后的熔断回退（已知取舍）**：对含大量标题的文档一次性改动超过迁移上限时，折叠状态**不再逐条迁移**，而是整体回退为**当前档位**的展开集（此前的手动折叠微调被丢弃），并在面板控制台留 `[vsidian]` 诊断（**同一次刷新最多两行——主展开集与搜索快照各调一次迁移，两边都超限则各留一行**）。判定量是标题序列的**编辑距离**（一次改名 = 一删一插 = 2，一次搬移同量级），超过 256 即触发——约等于一次改动 129 个以上标题，或整篇全选粘贴。观察方式：命令面板「Developer: Open Webview Developer Tools」看控制台，诊断形如「`[vsidian]` 大纲标题序列变化超过迁移上限（编辑距离 > 256）：折叠状态回退到当前档位集」。取舍理由：迁移用 Myers diff，超限时 trace 快照内存与循环开销在数千标题下会卡死 webview——视图状态重置优于面板卡死。常态编辑（个位数标题变动）不触发；本项验收按「可见重置 + 控制台诊断（至多两行）」的预期判断，不记为缺陷。

预期：折叠均为纯视图状态（零写回、Ctrl+Z 无可撤销项、文件不 dirty）；空文档与无子项文档下滑块仍可操作、条目恒可见。第 9 项的熔断只在超限时发生，触发后档位与滑块指示一致（回退到当前档，不出现滑块与视图不符）。圆点串珠视觉（空心/实心、横线贯穿与 #99 能量条填充段）、拖拽手感与滚动展开的观感须由人工验收（自动化断终态、computed 证据与几何关系）。

## 十五、大纲工具条与标题搜索（#68）

### A28. 工具条三控件、搜索过滤高亮与重置/跳末的人工复核

准备一个多级标题的长文档（含行内标记标题，如 `## **重点** 章节`），展开右侧栏大纲。

1. **工具条装配**：侧栏顶栏与滑块行之间应有一行工具条——左起「跳转到笔记末尾」按钮、「重置」按钮、搜索输入框（占位文案「输入以搜索」）；按钮悬停有高亮，搜索框为 VSCode 输入配色；面板收起（大纲关闭）时整行随之消失。
2. **搜索即时过滤**：在搜索框输入章节名片段——大纲即时只保留命中条目及其祖先路径（其余隐藏），输入过程无可见延迟；输入 `**重点**` 标题的可见文字（如「重点」）应命中（匹配剥标记文本，不匹配星号原文）；大小写不敏感（英文标题小写输入可命中大写原文）。**折叠口径（第 3 轮起）**：两侧都按**整串** `toLowerCase` 折叠后比较（上一版标题侧逐字符折叠，导致希腊文终写 sigma 标题连原文粘贴都搜不到）；代价是上下文相关映射按整串结果——标题末尾的大写 `Σ` 折成 `ς`，用**单字** `Σ`/`σ` 查不到该处，粘贴整串恒命中。
3. **片段级高亮**：命中子串应以高亮底色标出（与正文查找命中同族视觉），只覆盖命中片段；同一条目多处出现应全部标出；带行内标记的标题高亮后标记样式（加粗等）不受破坏。
4. **折叠组合与快照回放**：切到较低档位（折叠若干区域）后进入搜索——命中路径自动展开可见；清空搜索词——折叠视图恢复到进入搜索前的状态（原样回放）；搜索态下手动折叠某命中祖先——命中条目随之隐藏（手动折叠优先，可再点箭头展开）。
5. **无匹配占位**：输入不存在的词——条目区显示「无匹配」弱化占位；清空后恢复。
6. **重置三合一**：组合场景（有搜索词 + 非默认档位 + 手动折叠）下点「重置」——搜索框清空、档位回到 H5 全展开、手动折叠清空，一步回到面板初始态。
7. **跳转到末尾（双模式）**：实时预览下点「跳转到笔记末尾」——正文滚动到文档末尾，光标位置不变（不落光标、焦点不抢）；切到阅读模式再点——阅读视图滚动到末尾；两种模式下文件不得变 dirty（零写回、Ctrl+Z 无可撤销项）。

预期：搜索、重置与跳末均为纯视图操作；probe 观测（filteredVisibleIndices/searchHitPainted 等）与集成用例覆盖状态与绘制层证据，工具条视觉、输入手感（含中文 IME 输入搜索词的组合过程）与滚动观感须由人工验收。

## 十六、大纲右键菜单（#69）

### A29. 右键菜单、结构命令、复制五项、调级、重命名与删除的人工复核

准备一个多级标题文档（含跨级标题、行内标记标题（如 `## **加粗** 标题`）、Setext 标题与文末标题段），展开右侧栏大纲。

1. **菜单开合**：右键任一条目弹出菜单（浏览器原生右键菜单被接管）；菜单出现在点击处附近且不遮挡被右键的条目（目标条目保持可见）；Esc 与点击菜单外任意处关闭；侧栏收起时菜单随之消失。
2. **结构命令**：档 0（No-Expand）下右键某深层父条目执行「递归展开」——整棵子树展开；「折叠同级」/「展开同级」作用于同父的全部兄弟（含自身）。
3. **复制五项**：逐项执行后在任意编辑器粘贴核对——「标题」为剥标记可见文本（`**加粗**` 复制出「加粗」）；「标题和兄弟标题」为同父全部标题逐行；「标题和子标题」含全部后代（这两项与「标题」同取**剥标记可见文本**逐行拼接，与保留源文标记的「该段内容」相对）；「该段内容」为整段源文（含标题行与正文，标记原样）；「标题链接」为 `[[笔记名#标题片段]]`（笔记名 = 当前文档文件名去扩展名），其中**标题片段是标题原文、含行内标记**，不是剥标记可见文本——与宿主定位函数 `findHeadingOffset` 的按标题行原文（**字面**）比较同源，宿主匹配前的规范化仅为 trim + 空白折叠 + 大小写不敏感。核对样例：对 `## **加粗** 标题` 执行「标题链接」→ 粘贴得到 `[[笔记名#**加粗** 标题]]` → 单击应打开目标笔记并定位到该标题（目标以 Vsidian 面板打开并定位到标题行）；把片段手工改成剥标记的 `加粗 标题` 再单击 → 命中失败：文件仍会打开，并弹出未找到标题的警告——警告里回显目标文档与待找标题 `加粗 标题`，并附匹配规则说明（trim + 空白折叠 + 大小写不敏感的 ATX 标题）；这两次单击的可见差异正是本项的判据。**已知限制**（wikilink 形态学与一期标题匹配规则的既定口径，复制动作不做也无从做事后改写）：标题自身含 `]`/`[`、`#` 时整条 `[[…]]` 不构成合法双链（按原文显示、单击不跳转）；`^` 已分口径——`#^` 开头的块引用形态（`[[笔记#^块ID]]`，块 ID 仅拉丁字母/数字/连字符）构成合法双链（渲染为链接、单击打开目标文件并定位到块首行——#159/#160 块级定位已交付：目标以 Vsidian 面板打开并定位到块首行；块 ID 在目标文档不存在时打开文件并弹块缺失警告，与标题未找到的警告分词条），标题文本含 `^`（非 `#^` 开头）与路径裸含 `^` 仍整条降级；**空标题**（`#` 单行时的 `[[笔记#]]`）同属此列——它也不是「找不到」，而是整条链接不成立、按原文显示；含 `|` 时首个 `|` 被当作别名分隔，标题截断到 `|` 之前（落到截断后的标题；**若文档内另有能匹配该截断串的标题（匹配为 trim + 空白折叠 + 大小写不敏感）会静默定位到它**——宿主 `findHeadingOffset` 恒取**首个**匹配行，找不到才同样提示未找到）；**容器内标题**（引用块/列表内的标题，如 `> ## T`、`- ## T`）链接形态合法，但匹配规则只认行首 ≤3 空格的 ATX 行，故只打开文件、不定位（并提示未找到标题）；**Setext 标题**（下划线式）同理只打开文件、不定位。同名标题的链接只命中首个匹配行——后续同名标题没有可分辨的链接形态。
4. **调整层级四项**：增加/减少一级只动自身 `#` 数量；递归变体作用于整棵子树；H1 上「减少」与 H6 上「增加」无可写变更（菜单点击后文档不 dirty）；Setext 标题（下划线式）调级后变为 `#` 式单行；控制域外内容逐字节不变（Ctrl+Z 一次完整回滚）。
5. **重命名**：右键「重命名」进入条目行内编辑（初值含 `**` 等标记原文）；Enter 提交整行替换（层级 `#` 数保持、标记保留）；Esc 取消零写回；**失焦（focusout）也会提交**——票面只承诺 Enter/Esc，实现补录了与 Obsidian 一致的失焦提交直觉，误提交靠 undo 兜底；编辑期间点击输入框不触发跳转；提交后大纲条目、实时预览装饰与阅读渲染一致更新；折叠视图不扰动。
6. **删除**：右键「删除」直接生效（无确认弹窗）——标题行与其内容直到下一同级/更浅标题整段消失，相邻段直接相接无空行残留；Ctrl+Z 一次回滚。

预期：全部写操作单事务可一次撤销；结构命令与复制零写回（文件不 dirty）；菜单项键盘可达（Tab 聚焦、Enter 激活、聚焦含子菜单的父项时子菜单展开）。

## 十七、大纲拖拽排序（#70）

### A30. 拖拽三态落点、子树调级、无效落点拒绝与取消的人工复核

准备一个多级标题文档（建议含跨级标题（如 H2 下直接 H4）、行内标记标题、frontmatter 与代码围栏内以 `#` 开头的行），展开右侧栏大纲。

1. **拖拽启动与源提示**：按住任一条目拖动超过几像素——源条目整体半透明弱化（提示「这段正在被搬走」），其余条目无变化；未移动超阈值的按住-释放等同普通点击（触发跳转，不进入拖拽）。
2. **三态落点**：拖到目标条目**上缘四分之一**——目标上缘出现水平插入线（之前）；**下缘四分之一**——下缘插入线（之后）；**中部**——目标整条包裹高亮（内部 = 成为其子标题）；三种指示随拖动实时切换，同一时间只出现一处。
3. **写回语义**：松手后整段（标题 + 内容直到下一同级/更浅标题）搬到目标位置——之前/之后对齐目标层级（`#` 数量随目标），内部比目标深一级；被拖子树内全部标题递归同步调级；跨级挂靠的子孙随段搬移；控制域外内容（frontmatter、围栏内 `#` 行、相邻段）逐字节不变；Ctrl+Z 一次完整回滚整次拖拽（正文与大纲同步还原）。**已知视图态边界**：把子标题拖出父域后撤销——文本完整回滚，但该父降格期间被丢弃的展开键不恢复（子标题呈折叠遮蔽，点箭头或重设档位即恢复）——属折叠迁移策略的既定口径，集成用例已按此断言。
4. **无效落点**：把某父条目拖到自己任何后代（含直接子级）上——任何位置（上缘/中部/下缘）都不出现落点指示，松手无写回；拖到自己身上同样拒绝。
5. **取消**：拖动途中按 Esc——指示消失、无写回；拖出面板（在侧栏空白处松手）同样无写回。
6. **视图状态存活**：折叠若干区域后拖动可见条目——写回后折叠视图合理保持（搬走的条目随新位置、档位不变）；搜索过滤下拖动可见条目——词条保持、过滤对新大纲重算；写回后常驻高亮落位正确。
7. **点击不受扰动（补发 click 只吞一次）**：拖拽写回后浏览器会补发一次 click，该 click 被吞掉（不触发跳转、不触发折叠）；**紧随其后的第一次真实单击必须立即生效**——拖拽完成后马上单击另一条目，应立即跳转并高亮该条，不得出现「第一击无反应、第二击才生效」。实现口径（本轮实测修正）：吞噬标志在任何 pointerdown 时先复位，而补发 click 恒在本次按下之后，故「只吞一次」成立；背景是写回会在 pointerup 处理内同步重建条目 DOM，补发 click 若未送达则标志残留、会吞掉下一次真实点击。按住-释放未超阈值（未进入拖拽态）等同普通点击，不吞 click；折叠箭头点击照常。
8. **拖拽中按下右键（和弦按键）**：拖拽进行中按下右键（左键仍按住）——**手势立即结束**：源条目弱化与落点指示同时清空，此后任意释放顺序（先松右键，或先松左键、右键最后抬起）都**零写回**（文件不 dirty、Ctrl+Z 无可撤销项）；右键落在条目上时**照常弹出右键菜单**（目标即右键处条目），落在面板空白处则只结束手势、不弹条目菜单。机制（本轮实测）：浏览器只在首个按键按下时报 `pointerdown`，和弦的第二个按键只报 `pointermove`（其释放也不是 `pointerup`），故「非主键按下即结束」的判据落在移动路径上——否则先松左键时，右键抬起是最后一个按键、会投递真实 `pointerup` 并按残留落点搬移一次。**不变式：仅左键（主键）释放执行落点写回**。

预期：每次成功拖拽恰好一笔写回（单事务，一次 Ctrl+Z 回滚）；取消与无效落点零写回（文件不 dirty）；三态指示的视觉观感（插入线粗细、包裹高亮辨识度）与真实鼠标拖动手感（阈值、跟手感）须由人工验收。**触屏不在支持面**——按住移动会被浏览器接管为面板滚动、会话按取消处理（零写回）；该机制已由 Chromium 触屏管线（CDP 触摸仿真）实测并由浏览器回归场景 K 钉住：触摸实测取值 `pointerdown` `ptr=touch` `button=0`/`buttons=1`、`pointermove` `ptr=touch` `button=-1`/`buttons=1`，浏览器随后投递 `pointercancel`（`buttons=0`）——拖拽态始终为 null、无拖拽/落点指示类、`edit.request` 不增、文档逐字不变；真机触屏手感与不同设备、触控板及浏览器接管滚动的时机差异仍待用户验收，见「已知限制」的触屏条目；本项按鼠标链路验收。

## 十八、公式渲染与编辑（#59）

### A31. 公式双视图渲染、混排与降级

1. **双视图排版**：新建 `.md` 输入 `质量能量关系 $E=mc^2$ 与段内 $$a^2+b^2=c^2$$`，实时预览中两处公式应渲染为 KaTeX 排版（段内为居中 display 块）；切到阅读模式排版一致，切到源码编辑器显示原文。
2. **混排段落与相邻公式**：一行内写 `相邻 $x_1$ 与 $x_2$ 公式`——两处独立渲染、互不吞并；公式与中文/标点混排的基线对齐目视自然。
3. **普通美元不误判**：写 `价格 $5，合计 $10 元`——不渲染为公式、原文保留；`\$` 转义同样不触发。
4. **代码区排除**：行内代码 `` `$x$` `` 与围栏代码块内的 `$x$` 保持源码。
5. **编辑进出**：光标移入 `$E=mc^2$`——显源码（浅底着色）；在公式内修改（含中文 IME 候选与粘贴）；光标离开——恢复排版。保存后重开文件内容与输入一致。
6. **降级形态**：输入 `$\notdefined{x}$`——渲染失败处显示原文（浅红底、等宽），邻近正文可正常编辑；模式切换后降级态与文本一致。
7. **跨行块**：`$$` 独占行的多行公式块渲染为居中块；长公式横向滚动不折行；光标进入块内显源码可编辑。

预期：合法公式两视图排版正确且语义一致；非法/失败公式稳定降级为可读原文；全部交互不产生额外写回（保存回读与输入一致）。自动化覆盖说明：形态学与渲染降级有单测，光标进出/IME/粘贴/删除有浏览器原生输入回归（8 项，render-toggle 含真实鼠标 `page.mouse.click` 点击渲染态公式进入源码态的步骤），真宿主绘制层断言（`paint.math` + KaTeX 字体探针）已写入集成用例（随 #59 合并阶段执行）；长文档滚动中屏外公式的视觉回收与字体观感属目视项，在此验证。**错误降级 span（浅红底原文）在真宿主的可见性属人工项**——jsdom 无样式计算、浏览器车道断言类名与结构而不断言颜色呈现，降级态的目视效果以本节第 6 步人工核对为准。

## 十九、Mermaid 图表（#60）

### A32. 图表双视图渲染、编辑与降级

1. **双视图渲染**：新建 `.md` 写入语言标记为 `mermaid` 的围栏（内容如 `graph TD` / `flowchart LR` / `sequenceDiagram` 各一）——实时预览中围栏整体渲染为图（光标不在围栏内时），阅读模式同样渲染，源码编辑器显示原文。
2. **多图相邻与同源图**：两个 `mermaid` 围栏紧邻（中间无空行或仅空行）各自独立渲染不吞并；两个源码完全相同的图同时显示，缩放/主题一致、无渲染错乱。
3. **编辑进出**：光标移入围栏——显形围栏源码（可编辑，含中文 IME）；修改节点文字后光标离开——按新源码重新渲染；退格复原源码后渲染复原。
4. **降级形态**：写入非法语法（如围栏内只写一行中文）——该处显示错误提示与可读源码（浅红左边线），后续段落与其他图不受影响；修正语法后恢复渲染。
5. **伪围栏排除**：`mermaid` 围栏写在更长的外层围栏（如四反引号 `md` 块）内、缩进 4 空格或行首 Tab（Tab 按 CommonMark 折算到 4 列制表位，与缩进 4 空格同判定）——保持代码显示不渲染图；普通语言围栏（`js` 等）不受影响。
6. **图内链接**：节点带 `click`/链接语法的图——点击图内元素不产生跳转或脚本执行（securityLevel strict，纯文本呈现）。

预期：合法图两视图渲染正确且语义一致；语法错误稳定降级且不吞后续块；全部交互零写回（保存回读与输入一致）。

### A33. 主题联动与大图性能

1. **明暗主题**：切换 VSCode 浅色/深色主题——已渲染的图以对应主题重新渲染（深色下文字与线条可读），无需重开文档。
2. **大图与图表密集文档**：打开含几十个中小图的文档（或用 `node test/perf/gen-sample.mjs` 生成的图表密集样例）滚动——图仅按视口创建、离开视口后释放；滚动回位时明显快于首次渲染（缓存命中）；首屏滚动条跳动可接受（高度估计由实测回填）。
3. **懒加载**：打开不含 mermaid 围栏的文档——mermaid.js 不加载（网络面板无请求）；首个含图文档打开后一次加载、后续不再重复注入；加载失败（如资源被拦截）时同一会话内不重复注入，图表降级为错误提示。

预期：明暗主题下图可读不遮挡正文；长文档不因图表常驻 DOM 而卡顿；超大图（数百节点）渲染耗时可感知但单次、不阻塞后续编辑。自动化覆盖说明：识别/缓存/降级/主题有单测（mock mermaid），真实渲染、CSP 复刻、光标进出与多图 id 唯一有浏览器原生回归（5 项，真实 mermaid 11.12.2），真宿主绘制层断言（`paint.mermaid` 分态计数）已写入集成用例（随 #60 合并阶段执行）；真实宿主中的目视渲染质量、大图性能与主题观感属目视项，在此验证。

## 二十、格式命令（#88）

### A34. 格式命令人工验收

在实时预览中分别用命令面板与默认键位执行格式操作，观察中文和中英混排词边界、部分与跨段选区、表格矩形格区，以及列表和引用内的围栏。逐项复查再次执行的取消行为、空结构的光标位置和一次撤销；切到阅读模式及源码编辑器后确认格式命令不会改写文档。自动化已覆盖文本契约、浏览器输入回归，以及 VSCode 1.86 真宿主的命令写回、绘制和一次撤销；真实键盘手感与视觉观感仍由用户验收。

无选区的词级格式使用 webview 原生 `Intl.Segmenter`，不增加分词依赖。选择依据是目标 VSCode 1.86 真宿主集成测试已确认该 API 可用，并由该宿主验证中文首词的实际写回；缺少 API 时才退化到 Unicode 字母/数字连续段。

## 二十一、代码块卡片（#78–#85）

规格见 [code-block-card.md](code-block-card.md)。以下为自动化无法替代的人工目视与手感项。

### A35. 卡片呈现、行号、复制与折叠（双视图；卡内行号 2026-10 起仅 Live）

1. **呈现态卡片**：新建 `.md` 写入若干不同语言的围栏代码块（如 `js`、`python`、`text`、无语言标记各一）——光标在块外时围栏收起为卡片：头部横带显示语言显示名（首字母大写，如 `Plain text`），围栏行位置无残留文字；卡片底色与正文区分、小圆角、头部下分隔线。
2. **两列行号（Live）**：开启源文件行号后核对——最左列文档行号照常显示**全部**行号（含被清空的围栏行位置）；卡片内代码行左侧另有块内行号，每块从 1 起、围栏行无号；两列不叠字、颜色字号观感一致。多个代码块互不串号。阅读视图无卡内行号（2026-10 产品决策），切换阅读模式目视确认代码行左侧无行号、正文从卡片左缘起笔。
3. **编辑进出**：光标移入围栏——围栏源码显形（``` 可编辑，含中文 IME）；卡片外壳、头部、卡内行号与复制按钮保留（编辑态常驻）；光标离开恢复收起。全程保存回读与源文件逐字节一致（零写回）。
4. **复制按钮**：悬停卡片头部右侧出现复制图标——点击后系统剪贴板内容与代码体逐字节一致（含空行、缩进、末行换行语义），图标变 ✓ 约 1.2 秒复原；编辑态同样可复制（mermaid 等渲染型围栏只有编辑态卡片）；收起态无按钮。CRLF 行尾文档中卡片复制，粘贴到仅认 CRLF 的环境（如旧记事本）不串行（宿主按文档 EOL 归一写入）。
5. **折叠**：点击头部 chevron——代码体收起仅留头部（箭头转向），再点展开；折叠后保存重开文档恢复全展开（视图态不持久化）；光标方向键进入已折叠块时临时展开、离开恢复收起。
6. **设置开关**：扩展设置页关闭「代码块卡片」——回到朴素围栏源码外观；分别关闭「卡内行号」（仅实时预览生效，阅读侧恒无行号）「复制按钮」子项立即生效；关闭卡片但保留「语法高亮」时朴素围栏仍有着色；重开设置页回显正确。
7. **阅读长代码块接缝**：在阅读模式打开 60 行以上的围栏。滚过第 59、60 行时，行距、底色与两侧描边应连续，语言标题不重复。窄窗口内悬停续片，右侧操作不遮挡长行；复制后移开鼠标仍能看到短暂的对勾。复制、折叠只影响当前片。继续滚动，确认能看到块后正文。
8. **阅读代码横向滚动**：用窄窗口打开含长行的短、长围栏，关闭折行。短块完整显示时，横条紧贴代码块底边，不盖住末行或下面的正文。长块底边在屏外时，从视口底部拖动横条，确认长行右端可达、卡头不横移。滚过分片接缝时横条仍贴视口并操作当前可见片；真正的块尾露出后，横条归位到块底，横向位置不跳。重新折行、收起或滚出代码区后，没有其他可见的超宽内容就应隐藏横条。
9. **内层滚动与避让**：把超宽围栏放进固定高度、可纵滚的 HTML 容器。块底被裁掉时横条贴容器的可见底边；块底露出后回到块底。让容器底边与笔记底部或外层容器已有的横条重合，确认内层横条刚好移到外层横条的上沿，两条可分别拖动。拖窄或横滚容器，确认代码横条不越界、仍能滚到长行末端；完全滚过代码后横条隐藏。
10. **折行按钮与旧片段**：在深、浅主题分别悬停代码卡片，切换折行。两态字形都应与复制钮同色，只用选中底色区分开启态。鼠标移出卡片后用 Tab 聚焦折行钮，按 Enter 切换两次，确认焦点始终留在按钮上。启用将卡片内边距清零的旧片段，确认块底横条仍不挡末行。

预期：两视图（Live 与阅读）卡片观感一致；全部交互零写回；开关即时生效且重启回显。

### A36. 高亮语言、主题与性能观感

1. **语言覆盖**：依次核对注册表 17 语言 + 纯文本（`text`/`plaintext`）与常见别名（`ts`/`tsx`/`yml`/`sh`/`systemverilog` 等）着色合理；未识别语言（如 `zzz`）回退纯文本但卡片仍在（卡内行号仅 Live）。
2. **明暗主题**：切换 VSCode 浅色/深色主题——token 色板随明暗切换、无需重开文档；卡片底色与边角跟随主题变量。
3. **性能观感**：打开代码块密集长文档（或性能样例）滚动——卡片与高亮按需呈现、无可感卡顿；单块内编辑仅该块着色变化；折叠引起的高度骤变不闪烁错位。
4. **降级与排除**：`mermaid` 围栏呈现态走图表渲染管线（编辑态接入卡片见 A37）；`$$` 公式块不受卡片影响；缩进代码块维持源码形态；未闭合围栏不崩溃、合理呈现。

预期：着色稳定不闪烁；主题切换即时；长文档滚动流畅；排除项不受影响。

### A37. 渲染型围栏（mermaid）的卡片交界

1. **点击进入**：live 视图中点击渲染出的 mermaid 图——图退场，该块显示卡片外壳：头部横带标签 `Mermaid`、卡内行号、复制与折叠按钮（无语法着色）；点击块外区域退出——卡片退场、图恢复渲染。编辑态点击复制按钮可复制图源码。全程零写回。
2. **折叠**：编辑态点击 chevron 后光标移出——图收起仅留头部横带（SVG 让位）；再点展开恢复渲染；折叠不持久化（重开全展开）。
3. **卡片开关联动**：设置页关闭「代码块卡片」——mermaid 恒为渲染图（无收起残留空白）；重开恢复交界规则。

预期：图与卡片两态切换干脆无残留；折叠收起与展开恢复正常；零写回。

## 已知限制（如实记录）


- **全局记忆停留在源码态时的显式打开被弹回**（#38）：Vsidian 默认接管 `.md` 打开后，记忆为源码态时新开（含显式「Reopen With → Vsidian」与窗口恢复的 Vsidian 标签）会被弹回原生编辑器——扩展无法区分默认关联与显式指定。可点标题栏铅笔按钮一步切回；经「Reopen With… → Configure default editor for '*.md'…」改回原生关联不受影响。
- **diff 对比视图不支持三态切换**（#38）：对比视图（SCM 更改、比较选中）的标题栏不显示三态按钮，命令面板切换命令在 diff 语境为 no-op 加提示，对比完整性优先。
- **超长行与图片密集场景已有单机专项**（#23）：结构、实测结果及边界见[性能档位汇总](../perf/2026-09-mvp-performance-summary.md)。大型位图解码内存和图片加载瞬时峰值仍未覆盖。
- **双链目标面板含未确认输入时的标题定位基准**（#11）：目标文档在另一编辑器面板打开且该面板含未确认（未保存）输入时，标题定位以 `TextDocument` 权威文本为基准，可能与面板可见内容错位；窗口过小等极端场景下定位 clamp 保证不越界。
- **歧义双链并发触发时 QuickPick 单例替换行为**（#11）：两个歧义双链几乎同时触发跳转时，后发的候选 QuickPick 会替换先发者（VSCode QuickPick 为单例），先发跳转被放弃——该并发路径的自动化覆盖有限，行为以人工使用观察为准。
- **快速关闭与远端断连仍需真实操作复核**（#21/#27）：暂停和暂缓态的输入现已即时上报宿主快照；#49 起 IME 组合期间的暂缓输入例外——延后到组合结束后经 `edit.request` 出站进入宿主权威文档（组合中逐笔全文快照在大文档下开销放大），组合外的暂缓输入与暂停态仍逐笔快照。单测与 1.86.2 宿主集成用例验证关闭通知含最后一笔。真实 Ctrl+W 操作与 CentOS 7 Remote SSH 断连后恢复尚未由人工执行，不据此宣称跨环境通过。
- **紧凑格式表格格尾首键产生两笔写回，撤销可能两步**（#49）：光标位于格尾无空格的紧凑格式格（如 `|ab|`）首次键入时，webview 在 beforeinput 先派发填充空格事务再接收用户输入，两笔 CM6 事务经宿主逐笔 applyEdit，VSCode 撤销栈可能需按两次 Ctrl+Z 才能整体恢复。触发面窄（常规 `| ab |` 格式格尾已有空格，不触发）、无数据正确性风险（行为正确性已由浏览器回归覆盖）。已决策接受现状：宿主侧把队列中相邻快速多笔合并为单次 applyEdit 需重构 `documentSession` 的 pending/ack/回流匹配核心链路（该链路经历 #42–#45 打磨与 #48 竞态修复），风险收益比差；webview 侧填充与浏览器原生输入是两笔独立事务，无自然合并点。
- **触屏不支持大纲拖拽**（#70）：大纲面板是可滚动容器，实现刻意未加 `touch-action: none`——加上它虽能让触屏拖拽成立，代价是触屏无法滚动面板，故取滚动优先。触屏按住条目再移动会被浏览器接管为面板滚动，并随后发出 `pointercancel`；实现按「取消」收尾——指示清空、零写回（文件不 dirty、无可撤销项），不会产生错位搬移。因此拖拽排序只按鼠标链路验收；该机制已由 Chromium 触屏管线（CDP 触摸仿真）实测并由浏览器回归场景 K 钉住（触摸按下/移动的 `button`/`buttons` 实测取值、随后 `pointercancel` 收尾；拖拽态始终为 null、无拖拽与落点指示类、`edit.request` 不增、文档逐字不变）；**真机触屏手感与不同设备、触控板及浏览器接管滚动的时机差异仍待用户验收**，不作为已通过结论。
- **普通链接锚点定位的边界**（#160，2026-09-28 落地）：`[t](./文件.md#标题)` 打开后定位标题、`[t](#标题)` 页内定位已支持（此前 fragment 被宿主剥掉丢弃、`#` 开头被拦为空目标）。已知边界：路径与锚点按 **CommonMark 语义取首个 `#`** 拆分——路径本身含 `#` 时（如 `[t](./a#b.md)`）拆为路径 `./a` + 锚点 `b.md`，链接无法表达「文件名带 `#`」的目标（文件系统层面 `#` 极少用于文件名，行为文档化接受）；外部 scheme（`http(s)`/`mailto`/`vscode` 等）的 `#` 是网页锚点语义**不接管**，照旧外开；`#^块id` 形态的普通链接 fragment 复用双链块引用语义，经 #159 同源块定位器定位到块首行（批次合并时接通，缺失块 id 弹块引用提示）。

## #96 语言设置项与切换即生效（2026-09-26）

- 自动化已证实：auto 解析语义（zh 宿主简中 / en 及未适配语言英文、显式选择不跟随宿主）、设置链路持久化与值域清洗（单测）；设置页「常规」分组渲染、语言下拉选项显示名（auto 随当前语言「自动 / Auto」、语言自名「简体中文 / English」不自译）、换包后常驻文本重渲染（jsdom + 真实 Chromium 生产设置页入口：zh↔en 切换后页面标题、分组导航、auto 选项名与 `<html lang>` 即时变化）；1.86.2 真宿主集成验证宿主换包、设置页面板标题同步、持久化重开按新语言、切换广播后编辑器会话健康。
- 人工待验（建议在 #94/#95 文案迁移合并后进行完整观感验收）：
  1. **切换即生效的肉眼确认**：打开至少一个 Vsidian 编辑器面板与设置页，在设置页「常规 → 界面语言」切换简体中文 / English——已打开面板与设置页的界面文案应即时变化（当前分支编辑器面板文案尚未迁移字典，可见变化集中在设置页与面板标题；全部呈现面随 #94/#95 落地）。
  2. **不重载承诺**：切换后无需「重载窗口」提示，文档内容与撤销历史不受影响；保存的未确认输入在切换语言后仍保留。
  3. **面板标签标题**：VSCode 标签页上的设置页标题随语言切换（Vsidian 设置 / Vsidian Settings），重开窗口后仍按持久化偏好显示。
  4. **auto 语义**：在英文 VSCode 显示语言下选「自动」应显示英文；中文显示语言下显示简中；显式选择后切换 VSCode 显示语言（重载窗口生效）不改变扩展界面语言。
  5. **下拉观感**：语言选项的下拉控件在明暗主题下的对齐与聚焦描边；「简体中文 / English」两项在两种界面语言下始终为语言自名。
- 操作入口评估：语言下拉是设置页表单控件，无快捷键入口（与既有设置项一致）。

## #90 设置页分类与搜索（2026-09-26）

- 自动化：设置页单测覆盖名称/说明搜索、分类标注、定位、无结果、清空、保存拒绝回显、焦点保留以及附加分页清理。真实 Chromium 直接加载生产设置页入口，验证明暗主题选中背景、SVG 绘制、焦点描边、原生输入/空格切换和 360px 窄屏。
- 人工待验：VSCode 实际明暗主题与高对比主题的观感；窄面板中的文字换行、物理 Tab/空格操作；保存失败提示是否易懂。浏览器代理自检不代表用户验收。
- 后续快捷键页接入：`SettingsPageView` 第三个参数接受 `SettingsPageSection[]`。仅注册已实现分页；`entries` 提供全局设置搜索入口，`mount(parent, focusEntry?)` 装配该页并可返回清理函数。分页内部的操作名/键位查询独立维护，不与全局搜索框共用状态。普通设置快照不会重建附加分页，避免抢走录键焦点。
- 操作入口评估：分类按钮与搜索属于设置页本地导航，支持 Tab、Enter、Space；Escape 清除全局搜索。默认不注册正文快捷键，避免设置输入覆盖宿主或 Live 编辑命令。

## #89 快速操作条（2026-09-26）

- 自动化已证实：展开状态回显；原生浏览器中 300px 窄窗流内换行、明暗主题绘制、选区粗体按钮与标题菜单 Escape／方向键／Enter；VSCode 1.86.2 定向集成中按钮与菜单真实绘制、B 和标题 H1 写回及一次撤销。
- 人工待验：在常用 VSCode 明暗及高对比主题下查看图标、已应用／混合／禁用态和标题菜单；用物理鼠标拖选文字、表格矩形格区后点击按钮，确认选区与焦点手感；收起重开、窄面板和阅读模式下检查布局。自动化与截图自检不代替用户验收。

## #97 manifest NLS 双语补全（2026-09-26）

- 自动化已证实（契约测试 `test/unit/nlsManifest.test.ts`）：两份 nls 文件键集一致、`package.json` 全部 `%key%` 引用存在、nls 键集与引用集相等（无残留键）、45 条命令 title 全部引用化（工具条 23 条 = `FORMAT_OPERATIONS.titleKey`，其余按 command id 推导；#105 高亮与 #106 分割线命令并入）、生成幂等（`node scripts/genNls.mjs --check`，字典单一事实源，负向自证：改字典后 --check 报不一致）；`npm run release:check` 通过（VSIX 含两份 nls，包体检查机制不变）。
- 集成断言不可行的原因（登记人工项的依据）：命令面板标题由 VSCode workbench 按宿主显示语言解析 manifest 后渲染，扩展 API（`vscode.commands`）只暴露命令 id、无标题查询接口，QuickPick 界面文本不可编程读取——1.86.2 集成宿主无法断言该呈现面。
- 人工待验：
  1. **命令面板标题随宿主显示语言**：中文显示语言的 VSCode 安装 VSIX，命令面板检索「Vsidian:」——45 条命令标题应为简体中文（如「粗体」「高亮」「表格：上方插入行」「展开或收起右侧栏」）；经「Configure Display Language」切 English 并重载后应为英文（如 "Bold"、"Highlight"、"Table: insert row above"、"Expand or collapse the sidebar"）。
  2. **市场字段双语**：扩展列表中 displayName 与 description 按宿主语言显示（中文环境「类 Obsidian 的 Markdown 编辑体验：实时预览 + 阅读双视图」，英文环境 "Obsidian-like Markdown editing: live preview + reading views"）——原中英混排单串已拆分双语。
  3. **打开方式入口**：`.md` 的「打开方式…」列表中 customEditors 的 displayName 显示正常（Vsidian，不透出 `%manifest.displayName%` 原文——contributes 字段按 VSCode manifest nls 机制解析，仍以真实宿主目视为准）。
- 操作入口评估：manifest 层由 VSCode 按宿主显示语言解析，不随扩展语言设置联动（两层语言模型），无扩展侧操作入口。

## 二十二、高亮 ==文字==（#105）

Live 识别经 lezer 解析器扩展（`Highlight`/`HighlightMark` 节点，flanking 判定与删除线同款）；底色为固定荧光黄双主题（`--vsidian-highlight-background`：深色 rgba(255,208,0,0.35)、浅色 #ffe066，不随主题词高亮色变化）。自动化已覆盖：识别形态学、装饰显隐与增量对拍、阅读 mark 规则、大纲透传结构、格式操作契约、CSS 契约与集成绘制层（`paint.highlight`：真实可见、底色非透明、定界符隐藏文本口径、零写回）；浏览器回归确认图标加载与操作条计数。以下为自动化无法替代的人工项。

### A38. 高亮双模式渲染、显形手感与主题色观感

1. **Live 显隐手感**：光标移入 `==高亮==`（含恰好停在定界符左右边界）——`==` 显形可编辑、底色保持；光标移开——`==` 隐藏只留底色；同一行相邻粗体/行内代码的格式化形态不受连带；连续快速移动光标无闪烁。物理键盘在显形态编辑定界符（增删一个 `=`）观感正确。
2. **明暗主题底色**：切换 VSCode 浅色/深色/高对比主题——高亮底色为固定荧光黄双主题（深色 rgba(255,208,0,0.35)、浅色 #ffe066，不随主题词高亮色变化）、文字对比可读；Live 与阅读模式同一段高亮观感一致（同源变量）。
3. **阅读渲染**：阅读模式打开含 `==文字==`、嵌套 `==**粗亮**==`、行内代码内 `==字面==` 的文档——前两者渲染为高亮 mark，后者按代码字面呈现；残缺 `==` 形态按原文降级。
4. **大纲透传**：侧栏大纲查看 `# 标题 ==高亮段==` 类条目——高亮段带底色、剥 `==` 后的可见文本正确；白名单外标记不受影响。
5. **操作入口**：快速操作条「高亮」按钮（删除线与行内代码之间）——无选区扩词包裹、选区包裹、已应用态按钮呈按下、两态取消；「清除行内格式」可一并清除高亮；表格矩形格区逐格应用。快捷键页可见「高亮」条目（默认未绑定）——自绑一组键后在 Live 正文生效、清空与恢复默认行为正常，源码模式与设置页不接管。
6. **跨行与边界**：段内跨行 `==首行\n次行==` 高亮连续；文档末尾未闭合 `==` 按原文呈现不丢字。

预期：显隐干脆无闪烁；主题色观感达标（底色不与选区色混淆）；除显式格式操作本身外零意外写回（保存重开源文一致）。

## 二十三、分割线 `---`（#106）

Live 渲染态经 lezer `HorizontalRule` 节点驱动：未触及该行时源文 `---` 被 replace 装饰隐藏、inline-block widget 呈现真横线（居中 linear-gradient 渲染，行高与正文一致，颜色与阅读 `<hr>` 同源变量 `--vsidian-hr-color`，由编辑前景色 35% 派生）；光标触及该行即显形源码可编辑。配套「插入分割线」命令（光标行左右文字各自成段、前后各留一空行，已有空行不叠加；选区内容保留在分割线之后）。自动化已覆盖：渲染态形态学与 Setext/frontmatter 边界回归、装饰显隐增量对拍、插入规划空行规整与选区保留、CSS 契约（两模式横线颜色同源）与集成绘制层（`paint.hr`：真实可见、横线绘制、显形后计数归零、零写回）。以下为自动化无法替代的人工项。

### A39. 分割线双模式渲染、显隐手感与插入操作

1. **Live 显隐手感**：光标移入 `---` 行（含恰好停在行首/行尾边界）——源码 `---` 显形可编辑、横线退场；光标移开——横线复现、源文隐藏；连续快速移动光标无闪烁。真实 IME 在显形态该行编辑（如输入中文注释性文字使其不再是分割线）——渲染态即时退场为普通段落，无残影。
2. **横线观感（两模式同源）**：同一段落在 Live 与阅读模式切换——两模式横线颜色一致（前景色 35% 派生灰线，随编辑前景色主题变化）、线宽一致、上下间距一致（阅读 0.45em 对称节奏、live 行高恒等正文行高）；`***`、`- - -` 等其他合法分割线形态同样呈现横线。
3. **快捷键自绑与恢复默认**：快捷键页可见「插入分割线」条目（默认未绑定）——自绑一组键后在 Live 正文生效（光标处插入）、显式清空后不因重启恢复、单项恢复默认回到未绑定；源码模式与设置页输入不接管该绑定。
4. **插入操作空行规整**：段中任意位置执行「插入分割线」——光标左侧文字与右侧文字各自成段，分割线前后各恰一空行（相邻已有空行不叠加、文档首尾不产生多余空行）；光标落在分割线行尾（该行是控制域，可立即续写）；引用/列表内插入时前缀不被吞。

预期：显隐干脆无残影；两模式横线观感一致且随主题变化；插入后 Markdown 源文空行规整（重新解析分割线语义不漂移）；除显式插入本身外零意外写回（保存重开源文一致）。

## 二十四、正文标题折叠（#409，2026-10-08 T01–T04 落地待验收）

Live 正文标题节折叠（批次票：T01 本体 #412 / T02 五操作键位与命令 #413 / T03 gutter 箭头与省略号占位 #414 / T04 落点展开联动与收口 #415；实施 worktree `vsidian-w409`，分支 `feat/heading-fold`）。折叠是视图态（零写回、不 dirty、不进撤销栈、重开全展开）；阅读模式不开放折叠，双模式往返折叠存续（实例内存驻留）。自动化已覆盖：折叠区间派生与可折叠判定、坐标生命周期六行（本地编辑 / 外部同步 / 全文替换清空 / 边界文本进退）、五操作目标解析与注册表默认键位真实路由（美式布局 shift 上档符号映射端到端）、gutter 箭头与省略号占位的绘制层断言（paint 探针 headingFold 观测、零布局位移、行号两态、明暗主题与双实例独立态）、落点展开接线（view.locate 通道——锚点跳转/搜索结果/双链/链接跳转/大纲点击的共同汇聚、查找面板真实键盘命中折叠区自动展开、modeAnchor 落隐藏区回切展开）与外部同步光标钳制（`test/unit/headingFold.test.ts` 61 例、`test/browser/headingFoldKeys.mjs` / `headingFoldUi.mjs` / `headingFoldReveal.mjs`；T04 轮先红后绿与回归日志：`out/test/t04-unit-red.log` → `t04-unit-green.log`、`t04-browser-reveal.log`，全量 `t04-unit-full.log` / `t04-browser-full.log`）。以下为自动化无法替代的人工项。

### A40. 标题折叠的箭头观感与物理鼠标手感（#409）

1. **悬停显现与零位移**：打开多级标题长文档，鼠标悬停编辑器左缘，观察可折叠标题行箭头显现；移开消失，正文无位移。
2. **物理鼠标开合**：物理鼠标点击箭头折叠，观察省略号占位与常显箭头（右向）；再次点击展开，内容与滚动位置无错乱；点击省略号同样展开。
3. **主题与限宽档复查**：明暗主题切换与限宽档（可读行宽非 0）下复查箭头位置、省略号与正文列居中不受影响。

预期：箭头悬停显现、折叠态常显；折叠/展开无布局跳动；省略号点击可展开；两主题与限宽档观感正常。

### A41. 折叠态下的编辑、撤销与外部同步（#409）

1. **边界编辑**：折叠若干节后在标题行内编辑文字、Ctrl+1..6 升降级，确认折叠保持且区间跟随新结构。
2. **撤销往返**：折叠后按宿主 Ctrl+Z / Ctrl+Y 往返，确认折叠不丢（被撤销删除的标题恢复后该节为未折叠，属既定边界）。
3. **外部同步**：折叠期间另开编辑器修改文档其他位置并保存，确认同步后折叠原样、无冲突横幅。
4. **光标迁移**：折叠含光标的节，确认光标落到标题行行尾。

预期：折叠跨编辑/撤销/外部同步保持；边界行为与规格「坐标生命周期」表一致。

### A42. 长文档折叠与双模式往返（#409）

1. **长文档流畅度**：大文档（数万行档）折叠多节后滚动、再展开，观察流畅度与视口落位。
2. **双模式往返**（#419 语义更新）：Live 折叠后切阅读（折叠同步呈现、被折叠内容隐藏）、切回 Live，确认折叠原样；查找/大纲跳转进折叠区自动展开。

预期：无卡顿与视口跳变；模式往返折叠一致呈现；落点展开生效。

## 二十五、阅读模式标题折叠（#418/#419，2026-10-10 落地待验收）

阅读模式消费 Live 折叠状态集（#419 翻案 #416 定案 1）：Live 与阅读共享同一折叠状态集（单一事实源仍是 Live 编辑器 StateField），双向同步；#418 收尾三项（裸 toggle effect 移除、paint 探针走共享缓存、注释清理）同批。自动化已覆盖：rangeFoldHidden 开区间判定（标题块端点不隐藏、部分相交隐藏）、阅读块序列过滤与标题折叠装饰（类名/箭头/省略号/可访问属性/回调）、折叠切换轻重建（parseCount 不变、状态未变短路）、锚点 floor 到折叠标题、readingFold 探针结构性字段（`test/unit/headingFold.test.ts` / `test/unit/readingVirtualView.test.ts` / `test/unit/readingFoldCssContract.test.ts`）；浏览器真实鼠标端到端（Live 折叠切阅读隐藏呈现、阅读态箭头悬停显现/折叠常显/点击折叠、省略号点击展开、双向同步两方向、模式往返保持、零写回，`test/browser/headingFoldReading.mjs` 六场景）；样式契约八项检查过（heading-fold 类目三条新登记：fold-arrow-reading / fold-collapsed-reading / fold-ellipsis-reading）。以下为自动化无法替代的人工项。

### A68. 阅读模式标题折叠的交互与观感（#419）

1. **悬停显现与零位移**：阅读模式悬停标题，观察标题左侧折叠箭头显现、移开消失，正文无位移；不可折叠标题（空节）无箭头。
2. **物理鼠标开合**：点击箭头折叠，观察省略号占位与常显右向箭头；点击省略号或常显箭头展开，内容与滚动位置无错乱。
3. **双向同步**：阅读态折叠后切回 Live 确认同折叠呈现；Live 展开再切回阅读确认恢复全文；Live 折叠切阅读确认折叠呈现。
4. **主题与限宽档复查**：限宽档（可读行宽非 0）与明暗主题下复查箭头位置（留白带内、不侵正文列）、省略号与正文列居中不受影响。

预期：箭头悬停显现、折叠态常显；折叠/展开零布局跳动；两模式折叠状态一致；观感随主题正常。

## #110 Mermaid 暗色主题可读性（2026-09-26）

- 病根与修复：暗色环境打开文档时 webview 从未播种 mermaid 明暗态——MutationObserver 只在 body class 变化时触发，暗色起步 class 从不变，首渲染按浅色 default 主题出图，#333 墨水叠暗底对比度约 1.1:1（连线、箭头、时序图消息文字功能性不可见；用户截图实测复现）。修复：mount 时播种明暗态；暗色分支注入对齐正文的 themeVariables（取 `--vscode-editor-foreground` / `--vscode-editor-background` / `--vscode-editorWidget-background` / `--vscode-editorWidget-border` 计算值，缺失回退 Dark Modern 量级兜底），并直接覆写 `mainBkg` 防止 mermaid dark 基底把 primaryColor 压暗约 35% 造成节点与画布零色差。亮色分支维持 #60 现状不注入。
- 自动化已证实：暗色 initialize 携带 themeVariables、亮色不携带的装配契约与主题切换/竞态既有回归（单测，mock mermaid）；映射纯函数空色板全兜底、注入值直通、WCAG 对比度下限（连线/文字对画布 ≥4.5:1、节点文字对节点底 ≥4.5:1）；真实 Chromium 加载真实 mermaid 11.12.2 产物的样图探针——修复前节点 #ECECFF、墨水 #333（与用户截图一致），修复后节点 #313131、描边/文字/连线 #cccccc（对暗色面板约 9:1）；开发态真实 1.86.2 宿主集成全过（含 #60 mermaid 全套用例）。
- 人工待验：
  1. **暗色起步首渲染即为暗色主题**（本轮回归点）：暗色 VSCode 下直接打开含 mermaid 围栏的文档，不做任何主题切换——连线、箭头、时序图消息文字应清晰可读。
  2. **观感**：节点体块与描边在常用暗色与高对比主题下的辨识度（不同主题的 `--vscode-*` 取值不同，以实际主题观感为准）。
  3. **运行中明暗切换**：图表即时重渲染、无旧主题残留（既有联动路径的回归确认）。
  4. **亮色不变**：亮色主题下观感与 #60 交付时一致（不注入新变量）。
- 操作入口评估：主题随宿主明暗自动跟随，无用户操作入口。

## #111 图形化代码块交互（2026-09-26）

- 自动化已证实：注册表契约（共享标签表与 webview 管线表键集一致、假想第二渲染器登记即继承、无管线语言稳定降级源码+卡片、阅读渲染分派走注册表不误渲）；弹窗几何纯函数（contain-fit 不受缩放上限截断、锚点缩放、钳制）；SVG 序列化（剥 max-width、尺寸固化、根 id 保留）与导出载荷校验（白名单/上限/严格 base64/文件名清洗）；控制器级交互（禁点击、edit 迁移、弹窗开闭/刷新/导出消息、刷新按当前文档源码重取（围栏重定位）、单击图本体不关闭、错误态保留刷新可原地重试、PNG 不可用弹窗内提示条降级、阅读 popup-only 形态）；CSS 契约（按钮显隐与渲染态联动、浮层定位、提示条层级）；浏览器原生键鼠（悬停显隐、点击图形不落光标、edit 进入源码、滚轮锚点缩放/拖拽平移/键盘/Esc/焦点、点图不关、SVG/PNG 导出消息、PNG 光栅化产出——**在宿主同形 CSP 复刻页内实证 `img-src data:` 放行**，保真度探针唯一色 38/31KB）；真宿主集成（live/reading 按钮形态、弹窗装载与遮蔽断言、导出链路消息形态——钩子模式短路另存为对话框，零写回）。
- 人工待验：
  1. **按钮观感与悬停手感**：常用明暗主题下按钮图标、悬浮底色与显现过渡；键盘 Tab 聚焦按钮的 focus-visible 显现。
  2. **弹窗手感**：滚轮缩放的锚点跟随、拖拽平移边界、缩放百分比回显、毛玻璃背景观感；高倍率下文字清晰度（矢量重排）。
  3. **刷新语义**：文档被外部程序修改后弹窗内点「刷新」取新图（不做自动同步，属规格决策）。
  4. **导出链路**：另存为对话框默认名与过滤器（中英文界面语言）、SVG 在浏览器/Inkscape 打开完好、PNG 目视文字与节点保真（foreignObject 标签在 Chromium 光栅化已实证渲染，其他查看器以实际为准）、取消对话框静默无提示。
  5. **禁点击回归**：点击图形不进入编辑后，键盘方向键移入围栏仍可编辑（可达性保留）。
  6. **无效语法降级块**：错误态不显示按钮（CSS 渲染态联动），edit/popup 均不可触发。
- 操作入口评估：弹窗内缩放/平移/关闭为局部键（+/-/0/方向/Esc，类比查找会话），不注册宿主快捷键绑定入口；edit/popup 为鼠标悬停按钮，无键位。

## 侧栏拖拽调宽（2026-09-26）

- 自动化已证实：钳制纯函数与恢复清洗（jsdom 单测 21 例：拖宽/收窄、上下界钳制、4px 阈值轻点不落状态、Escape/pointercancel 回滚不持久化、键盘 ±16px 微调、双击重置清键、重载恢复、与侧栏开合正交、`sidebar.test.resize` 钩子全链路）；CSS 契约钉住句柄热区（col-resize / touch-action:none / focus 轮廓）与拖拽期间禁用宽度过渡；1.86.2 真宿主集成经真实 pointer 事件序列验证宽度按 delta 变化、主编辑区相应收缩、720 上限钳制、收起再展开宽度保持、句柄 elementFromPoint 命中（resizerPainted）。
- 人工待验：
  1. **拖拽手感**：物理鼠标按住侧栏左缘拖动——宽度实时跟随（无 0.15s 过渡的滞后感）、拖拽中光标全程 col-resize、松手落定；Esc 取消回滚。
  2. **触屏/触控板**：触控板双指或触屏按住左缘拖动是否正常（句柄 `touch-action: none` 只作用于左缘 10px 热区，不影响侧栏内容滚动）。
  3. **键盘与双击**：Tab 聚焦句柄（聚焦轮廓可见）后 ArrowLeft/ArrowRight 微调；双击恢复默认 280px。
  4. **宽度回显**：拖宽后重开文档 / 重载窗口，宽度保持；跨多个文档面板共享同一记忆。
  5. **窄窗口边界**：窗口很窄时拖到上限 720，主编辑区被压缩但不破版、不横向滚动。
- 操作入口评估：拖宽为直接交互操作（非命令型），不注册宿主快捷键；键盘可达性由句柄 Tab 聚焦 + 方向键微调覆盖（role=separator + aria 值域同步）。

## #116 编辑交互三项缺陷修复（2026-09-27）

- 自动化已证实：Live 任务复选框在 mousedown 源头被 widget 拦截（不冒泡到 contentDOM、阻止默认），合成鼠标序列（mousedown 先行）单测钉住「光标不移入 `[ ]` 标记、widget 存活、click 完成切换」；阅读模式松散任务列表（条目间空行，markdown-it 输出 `<li><p>`）渲染复选框并走同一锚点校验出站链路，撤销广播回流后文档与勾选显示同步回退（单测）；Live 表格行号错位（分隔行 0 高格被补偿撑开、表头行缺下移量）由集成绘制层几何断言钉住——多表文档（含 2 数据行表与降部拉丁字符行）行号与所属正文行**基线差** ≤1px（canvas fontBoundingBox 换算口径），表后行号逐表累积误差面在采样覆盖内。
- 人工待验（对应 A7 域）：
  1. **复选框物理鼠标点击（A7 域）**：Live 与阅读模式各打开含任务列表的文档，用物理鼠标逐个点击复选框（含相邻重复任务文本场景），再 Ctrl+Z 撤销一次勾选。预期：点击原地翻转勾选且写回保存，光标不跳入 `[ ]` 标记区（标记源码不显形、widget 不消失），Ctrl+Z 一次即回退，两种模式行为一致。
  2. **表格行号与正文视觉对齐**：打开多表文档（建议含两列小表、多数据行表与表格前后普通段落），开启行号（设置页「显示 → 实时预览 → 显示行号」）。预期：表格前后的行号数字与所属正文行文字基线对齐（含含 g/p/j 等降部字符的行），多张表逐表滚动后行号无逐表下移的累积错位，表头行行号与表头文字对齐。**字体环境变体复查**：修改宿主 `editor.fontFamily`（换一款非默认等宽字体）与 `editor.fontSize`（至少调一档非默认值，如 12/16px）后重复上述目视——行号格 top 补偿的 1.1 系数按 @14px 双字体实测取中值（见 main.css 行号格规则注释），换字体/字号后须确认表段首与表后行号仍基线对齐、无逐表错位回潮。
  3. **阅读模式松散任务列表**：打开条目间空行的松散任务列表文档（`- [ ] 甲` 与 `- [x] 乙` 间有空行），切阅读模式。预期：每个条目渲染复选框（正文不显示 `[ ]` 原文），勾选状态映射正确；点击复选框写回并在视图内即时翻转，Ctrl+Z 回退。
- 操作入口评估：三项均为直接交互操作（鼠标点击/目视对齐），无新增命令与快捷键入口。

## #119 列表与引用的 Enter 延续与退格清层（2026-09-27）

- 自动化已证实：shared 前缀形态学（`src/shared/listPrefix.ts`）24 例单测（解析/延续/分层/空项退出）；webview 键位处理器（`src/webview/listEditing.ts`）35 例 jsdom 单测（各族延续、空项退出与带子项不接管、分层退格、不触发条件、块级公式内不接管、表格优先、单笔事务）；Playwright 原生键盘 29 场景（含 Enter 后续输入落位、默认行为不吞、`1)` 有序分隔符、行尾裸任务标记、空项带子项交默认的真实产物）。表格上下文优先由装配顺序保证（tableEditing 之后、defaultKeymap 之前），并有同装用例钉住。
- 人工待验（物理键盘手感与 IME）：
  1. **Enter 延续手感**：`- item` 行尾回车得 `- ` 新项；`1.` / `9.` / `01.` 编号 +1 且 `01.`→`02.` 保宽；`- [x]` 勾选态延续为 `- [ ]`；`> `、`> > `、`> - ` 完整前缀延续。一次 Ctrl+Z 整体回退一笔。
  2. **空项退出**：`- `（无正文无子项）再回车变空行；`> - ` 先退列表层变 `> `，再回车退出引用；`- ` 下有缩进子内容时不退出（保守交默认）。
  3. **退格清层手感**：`- |item` 一次退格清整段标记；`- [ ] |task` 任务标记与列表标记一个单元整段清除；`> > |quote` 逐层剥；嵌套项 `  - |b` 退格升一级对齐父项标记列；光标在标记中间（如 `1|. `）保持逐字符删除。
  4. **IME 组合中不劫持**：候选窗活跃时 Enter/Backspace 归组合输入，不产生延续或清层。
  5. **装饰联动观感**：延续出的新项圆点/编号即时呈现；退格清层时无残留伪圆点。
  6. **表格不干扰**：表格单元格内 Enter 仍为格内换行语义（`<br>`）。
  7. **子列表后续号**：在 `2. 父项` 下写两行各缩进两格的无序子项，在下一行顶格执行「有序列表」。应出现 `3. `，光标在空格后；输入文字应落在第 3 项。
  8. **空项分步退格**：在 `1. a` 行末按 Enter 得到 `2. `。按一次 Backspace 应保留第二行，光标在行首；再按一次才回到 `a` 后。
- 操作入口评估：Enter/Backspace 为情境输入动作（目标由光标位置即时推导），不注册宿主快捷键绑定入口；详见 `docs/specs/keybindings.md` 的情境输入动作段。
- 已知边界（键位排除用 `$$` 文本扫描区间，不查语法树）：缩进代码块内的 `$$` 行可开启伪块区间，若其后正文出现 `$$` 闭合，其间正文列表行的 Enter/退格会被误判为公式内而不接管（渲染层不做此判——该行正常渲染为列表）；未闭合 `$$` 之后的列表行同理。两者均为病态输入形态，仅便利功能失效、无数据破坏，暂不修。

## #120 Tab/Shift+Tab 实时预览正文通用缩进（2026-09-27）

- 自动化已证实：shared 缩进单位形态学（`src/shared/listPrefix.ts` 的 `indentUnitOf`/`dedentCutOf`/`tabIndentWidthOf`）新增 10 例单测（列表智能对齐宽度、落点、反向删除区间、Tab 对齐上方最近项内容列的补齐/加深/无上文回退）；webview 键位处理器（`src/webview/indentEditing.ts`）38 例 jsdom 单测（光标行/选区多行/多光标缩进与反向、跨族缩进对齐上方项内容列、表格不接管与边界不缩进、frontmatter、IME、吞键语义、块级公式与缩进代码块内普通行语义、单笔事务）；liveDecorations 3 例单测钉住无序标记隐藏区含行首缩进空白（伪圆点紧邻正文）、光标进入缩进空白即显形整段前缀、圆点类限定标记行（续行不泄漏圆点）；Playwright 原生键盘 22 场景（含表格内导航优先、表格行选区不缩进、代码块内普通行语义、跨族缩进、缩进后原生输入落位）。表格导航优先由装配顺序保证（tableEditing 之后、defaultKeymap 之前）。
- 人工待验（物理键盘手感与焦点路径）：
  1. **普通行缩进手感**：正文任意行按 Tab 整行缩进 2 空格、光标随文本平移；Shift+Tab 反向（4 格缩进只删 2；不足一级全删）；行首无缩进再按 Shift+Tab 无文本变化且焦点不逃逸。
  2. **列表智能对齐**：`- item` 行 Tab 得 2 格缩进（成为上一项子项）；`10. item` 下得 4 格；任务项下得 2 格（嵌套列按 CommonMark 内容列——此处父项标记后有一个空格，任务标记属内容不计列宽；按 `- [ ] ` 总宽缩进会越界令子行脱离列表结构失去样式）；引用内列表 `> - item` 缩进落在 `> ` 右端；连续 Tab 逐级加深、Shift+Tab 逐级回升（升至父项标记列，顶级删全部缩进）；圆点/编号装饰随层级即时变化。
  3. **缩进后渲染观感（#121 验收修复）**：缩进后的无序/任务行圆点紧邻正文（行首缩进空白并入标记隐藏区，不再夹在圆点与正文之间占位）；嵌套列表行整体视觉缩进较修复前收紧约一级空白（层级缩进统一由深度 padding 表达）；任务行缩进后 checkbox 正常渲染（不再出现圆点停在第一层列 + `- [ ]` 字面显形的结构破坏形态）。
  4. **选区多行**：在 `1. 父项` 下选中连续的三个同级 `-` 项（不选父项），按一次 Tab，三项应缩进到同一列；取消选区后，均显示为二级圆点。再次选中这些项，按一次 Shift+Tab，全部退回一级。普通行仍按自身单位缩进；选区末端恰在某行行首时该行不受影响。
  5. **代码块内**：围栏、缩进代码块与块级公式内的行 Tab 同普通行 2 空格（有序样文本不做智能对齐）。
  6. **表格不干扰**：单元格内 Tab/Shift+Tab 仍为导航；表格边界（首格 Shift+Tab/末格 Tab）不缩进表格行，按键按既有路径交工作台焦点导航；覆盖表格行的选区按 Tab 不改表格文本。
  7. **撤销与写回**：多行缩进一次 Ctrl+Z 整体回退；缩进经保存回读后与视图一致（CRLF 文档不引入坐标漂移）。
  8. **焦点出口变化**：正文内 Tab 不再触发焦点跳出到工作台；确认 Esc 与鼠标点击仍是可用的焦点移出路径（影响面——原经 Tab 的键盘焦点逃逸路径不再可用）。
  9. **引用作为列表项内容**：在 `10. 项目` 后写多行 `>` 引用，只选中引用并按 Tab。应一次对齐到父项正文列，切到阅读模式，整段引用显示在同一个列表项下。改在外层引用中重复，确认最外层 `>` 不动；Shift+Tab 退出一层，引用内容不被拆散。
- 操作入口评估：Tab/Shift+Tab 为情境输入动作（受影响行与缩进宽度由光标/选区现场推导），不注册宿主快捷键绑定入口；详见 `docs/specs/keybindings.md` 的情境输入动作段。

## #123 符号自动补全与闭合越过（2026-09-27）

- 自动化已证实：注册表纯逻辑（`src/shared/symbols.ts`）32 例单测参数化钉住 18 项符号对（8 括号 + 4 引号 + 6 Markdown 触发符）的触发、闭合越过、转义/撇号/词中/代码上下文排除与星号三连契约，英文尖括号默认不登记；webview 适配层（`src/webview/symbolAutocomplete.ts`）45 例 jsdom 单测（transactionFilter 补全单笔 edit.request、越过零写回、自动空对退格同删两侧、非自动来源与外部重载不误删、IME 组合不干预/提交补全/完整对不补、粘贴拖放排除、代码上下文口径、表格格区语义不改写、设置开关三路径停用与即时恢复）；设置链路经 `settings.test.ts`/`settingsService.test.ts`/`settingsPage.test.ts` 增补断言（键 `editor.symbolAutocomplete`、默认开启、设置页行渲染与 i18n 双语）；Playwright 真实键盘/CDP IME/真实剪贴板 25 场景（`test/browser/symbolInput.mjs`：括号引号补全、越过与后续输入、星号三连、空对退格、粘贴原文、IME 候选不干预与提交补全、代码块口径、转义与撇号、表格格内补全、设置开关即时生效）；集成 3 例（真宿主 1.86.2：IME 提交补全一次写回 + 宿主撤销一笔整体恢复 + 绘制层 textVisible + 保存；CRLF 文档补全保持行尾风格；设置关闭停用/重开面板回显与恢复生效）。全部报告落盘：`.vscode-test/integration-dev*.log`（分片）、`out/test/browser-runs/run-*/`。
- 人工待验（真实 IME 候选窗与物理键盘）：
  1. **补全手感**：从空行键入 `(` `[` `{` `（` `【` `《` `「` `『` `“` `‘` `"` `'` 与 `*` `_` `~` `` ` `` `=` `$`，闭合符号即时出现、光标居中；英文尖括号 `<` 不补。普通键入与 IME 定稿时，在 `词|` 或 `|词` 输入 `*` `_` `~` `=` `$` 只插一个；在 `词|` 输入反引号、开括号或双引号仍照常补全。
  2. **闭合越过**：紧贴自动补出的闭合符号再键同一符号直接越过（括号、引号、Markdown 自反符均适用）；手打的相邻闭合符号照常插入。
  3. **星号三连**：空行连按三次星号严格得到 `*|*` → `**|` → `***|`，无粗体升级、无第三对。
  4. **空对退格**：自动补出的空对内一次退格两侧同删；对内已有内容或手打对只删单字符。
  5. **中文 IME**：候选窗活跃期间不干预；提交单个 `（` 后补出 `）`；一次性提交完整对 `（）` 不重复补；粘贴保持原文。
  6. **代码内口径**：行内代码与代码块内括号引号照常配对，Markdown 强调符不补对；反斜杠转义后的符号按普通文字；英文撇号词中（it's）不配对。
  7. **设置页**：扩展设置页「符号自动补全」开关（默认开）切换即时生效，关闭后补全/越过/空对删除一并停用，重启 VSCode 后回显。
- 操作入口评估：符号字符键入与空对 Backspace 为情境输入动作（触发条件由光标邻接字符与自动来源状态现场推导），不注册宿主快捷键绑定入口；详见 `docs/specs/keybindings.md` 的情境输入动作段。

## #124 选区符号包裹（2026-09-27）

- 自动化已证实：注册表 `selectionWrap` 逐项登记与 `findSelectionWrapEntry`/`shouldSelectionWrap` 纯判定（键入 close 字符不包裹、包裹不做邻接抑制、英文尖括号不命中）；包裹计划纯函数 `planSelectionWrap`（空行序列拆段、纯空白块跳过、多 range 原文选区映射）；webview transactionFilter 两种输入形态（单 range 选区替换与 CM6 `replaceSelection` 多 range 逐条替换——跨段第二键叠加包裹的底层机制）jsdom 单测；设置链路（键 `editor.symbolSelectionWrap`、默认开、设置页行渲染与 i18n 双语）；浏览器真实键盘场景（#124 合入时 symbolInput 35 场景：Shift+方向键选择后键入包裹并保持原文选中、连续叠加成粗体、反向选区、方括号两键 `[[wikilink]]` 类结构、跨段两键空行不变、代码内强调抑制与括号照常、表格格内局部选区、粘贴与 IME 组合链路不包裹、设置开关即时生效；评审修复另补 1 例多光标表内竖线逐光标转义钉住用例，见下）；集成 3 例（真宿主 1.86.2：跨段一笔写回 + 第二键多 range 继续包裹 + 绘制层 `paint.textVisible` + 宿主撤销两笔逐级回退 + 保存字节一致；CRLF 行尾风格保持；设置关闭停用/重开回显恢复）。报告落盘：`.vscode-test/integration-dev*.log`、`out/test/browser-runs/run-*/`。
- 本轮自动化补证：跨段选区经真实 CDP IME 提交单个起始符号后，各段分别包裹、空行保留；再次 IME 提交对多 range 原文继续逐段叠加。真宿主集成验证跨段 IME 只产生一笔写回，一次撤销整体恢复。单段包裹后经宿主撤销回流，英文直出与 IME 两条路径均可重复包裹、重复撤销；整段外部替换覆盖原选区时，同笔事务规范化映射后的选区。
- 多光标伴生行为（评审 P2-8 实证修正）：`allowMultipleSelections` 随包裹组装配后多光标可用，**CM6 默认添加光标手势为 Ctrl+click（Windows/Linux）与 Cmd+click（macOS）**——journal-124 决策 7 与评审原文记的 Alt+click 系手势误记（CM6 源码 `addsSelectionRange` 默认 `browser.mac ? metaKey : ctrlKey`）。表内多光标键入 `|` 经 keymap 命令 `tablePipeKeyHandler` **逐光标转义** `\|`（任一光标无需转义才整体交默认，避免多光标语义分裂）——评审曾预判「保守放行不转义、可能破坏表格结构」，实测推翻：该路径不走单 range filter 门控，表格结构不被破坏，浏览器钉住用例（双光标建立、两处各自 `\|`、其余文本逐字保持）已过。
- 人工待验（真实鼠标与物理键盘）：
  1. **单段包裹手感**：Shift+方向键或鼠标拖选文字后键 `*` `_` `~` `` ` `` `=` 或括号引号（含全角）——两侧包裹、原文保持选中、光标形态正常；连续键入叠加成粗体/双标记（不是切换取消）；反向选区（从右往左选）同样包裹。
  2. **跨段包裹与呈现边界**：真实鼠标拖选跨空行的两段后键入——两段各自包裹、空行数不变、第二键继续叠加。**已知呈现边界（P1-2 登记式遗留）**：本项目未启用 CM6 drawSelection（光标取证依赖原生 caret），多 range 选区只有 main range（首段）有原生选区高亮——跨段第二键后**其余段看不到选中态**（功能不受影响：继续键入经 replaceSelection 覆盖全部段）。若观感不合格、用户误判「只有第一段被选中」，跟进方向为启用 drawSelection 或做首段高亮增强（另开工单，不在 #124 范围内）。
  3. **方括号两键**：选中词键两次 `[` 得 `[[word]]` 类双链结构。
  4. **代码上下文**：行内代码与代码块内的选区 Markdown 强调不包裹（普通替换）、括号照常包裹；选区一端在代码内另一端在外的混合选区整笔不接管（保留原输入）。
  5. **表格**：格内局部文本选区照常包裹；表格矩形格区（tableRegionField）替换语义归表格路径不受包裹干扰。
  6. **粘贴与 IME**：粘贴替换选区按普通替换语义不包裹；中文 IME 候选期间不干预，提交单个起始符号后包裹所选原文。跨空行选中的各段分别包裹，空行保留；再次提交继续逐段叠加。提交完整符号对或多字符选字按普通替换处理。包裹后按 Ctrl+Z 撤销，原文仍选中时再次键入或 IME 提交应继续包裹，可重复操作。
  7. **多光标伴生**：Ctrl+click（Windows/Linux）或 Cmd+click（macOS）添加光标后键入——每个光标各插入一份；表内多光标键 `|` 每处转义为 `\|`（自动化已钉住，人工确认手感与视觉）；关闭「选区符号包裹」设置后多光标能力随组退出。
  8. **设置页**：扩展设置页「选区符号包裹」开关（默认开）切换即时生效，关闭后键入回到普通替换选区语义、无选区补全不受影响，重启 VSCode 后回显。
- 操作入口评估：包裹由选区 + 字符键入现场触发（情境输入动作），不注册宿主快捷键绑定入口；详见 `docs/specs/keybindings.md` 的 #124 评估段。

## #125 围栏内两步 Tab 越界（2026-09-27）

- 自动化已证实：注册表 `tabEscape` 第三集合逐项登记与 `$`/英文尖括号显式不登记（`$` 决策：行内公式无语法节点，扫描配对边界与公式形态学不一致）；定位纯函数（`matchInlineFences` 栈式配对、自反符号按出现顺序交替、失配 close 忽略；`planTabEscapeTarget` 两步推导——pos 贴闭标记左边界即第二步，无跨按键状态机；嵌套取包含光标的最窄内容区间逐层退出）；webview 适配层 `fenceEscape.ts`（从增量树提取光标行树围栏、门控链、命中派发纯选区事务）jsdom 单测；三段优先级「越界 → 切格 → 缩进」由装配顺序保证（keymap 正序拼接、transactionFilter 逆序应用的相反顺序语义，源码实证并写入 AGENTS）；设置链路（键 `editor.symbolTabEscape`、默认开）；浏览器真实 Tab 键 15 场景（两步越界覆盖粗体/斜体/行内代码/高亮/删除线/全角括号/英文引号、`**some| thing**` 词尾边界样例、嵌套四步链、表格格内先两步越界后切格全程零写回、格内无围栏直接切格、围栏外不向右搜索沿用缩进、代码块内继续缩进、Shift+Tab 原行为、设置开关即时生效）；集成 3 例（真宿主 1.86.2 纯导航硬契约：全程 `appliedEdits` 差 0、`!doc.isDirty`、磁盘字节不变——LF 与 CRLF 双样本；设置关闭回落切格/重开回显恢复生效）。报告落盘：`.vscode-test/integration-dev*.log`、`out/test/browser-runs/run-*/`。
- 人工待验（物理键盘 Tab 手感）：
  1. **两步节奏**：`**粗体|**` 首按 Tab 到闭合 `**` 左边界、再按越出整个 `**`（不停在标记字符中间）；斜体、行内代码、高亮、删除线、全角括号、英文引号同理。
  2. **词尾边界**：`**some| thing**` 首按落在空格后（闭合左边界），不向右搜到词尾。
  3. **嵌套逐层**：`(a **bc** d)` 内四步逐层退出（`**bc|**` → `**bc**|` → `(a **bc** d|` → `(a **bc** d)|`）。
  4. **滚动跟随**：长围栏（超出视口）越出后编辑器滚动跟随光标（scrollIntoView）。
  5. **表格**：格内先两步越界、越出围栏后再按 Tab 切到下一格（跳过分隔行）；格内无围栏直接切格。
  6. **回落口径**：围栏外 Tab 与代码块内 Tab 仍是既有整行缩进；Shift+Tab 不新增反向越界（保持反向切格/缩进原行为）。
  7. **不接管面**：多光标与有选区时 Tab 不接管（保持既有缩进/切格语义）；frontmatter 内 Tab 落穿。
  8. **设置页**：扩展设置页「符号 Tab 越界」开关（默认开）切换即时生效——关闭后格内 Tab 直接切格（仍零写回）、围栏外不变，重启 VSCode 后回显。
- 操作入口评估：Tab 为情境输入动作（目标由光标位置与语法树现场推导），不注册宿主快捷键绑定入口；护栏「后续工单不得把命令绑定到 Tab 键」（keybindingRouter 先于 keymap 拦截会破坏三段优先级）见 `docs/specs/keybindings.md` 的 #125 扩展段。

## #128/#129 CSS 片段目录与本地依赖导入（2026-09-27）

- 自动化已证实（#129）：依赖导入纯逻辑（`src/shared/cssSnippetImports.ts`）33 例单测（@import 形态学含 media/supports/layer 条件、CSSOM 有效性对齐——规则后/块内导入不计、七类引用分类、按各自 CSS 文件路径的相对解析、目录包含判定、嵌套/循环有界/缺失目标归因集、词法与 realpath 双层逃逸判定）；服务层 14 例单测（变更归因只重载受影响入口、无关子级变更静默、入口级 ?v= 版本轴与共享依赖隔离、拒绝-恢复、拒绝态变化才提示）；浏览器实验（`test/browser/cssSnippetImports.mjs`，同源 HTTP 服务 + 生产控制器）钉住 Chromium 实际行为——循环导入各生效一次不挂死、相对图片按依赖文件路径锚定（空格中文路径 URL 编码 + 字节真实可取）、入口 ?v= 推进后 import 链取新内容、局部无效逐规则容错、缺失导入不阻塞入口且创建后恢复、media/layer 条件语义；真宿主集成 5 例（嵌套导入双视图生效与共享依赖隔离、被导入文件修改自动刷新/删除降级/缺失恢复、循环有界与局部无效不整份回滚、越界与符号链接（junction）逃逸拒绝及修复恢复、相对字体图片按各自 CSS 文件路径解析——documentFonts 装载计数增量证明字体字节经真实资源服务拉取成功）。装载器嵌套导入失败口径按 sheet 三态分流（rules=降级晋升/opaque=保留链/none=移除保旧）。
- 人工待验（自动化不可达）：
  1. **真实 IME 与物理鼠标下依赖热更新**：启用含 @import 的片段后在编辑器内以中文 IME 连续输入，同时在外部编辑器保存被导入的 CSS——输入组合不中断、光标不跳变、样式更新无闪断（自动化以合成键盘近似，IME 组合窗口行为以人工为准）。
  2. **真实片段目录与符号链接**：在用户实际维护的片段目录（含 OneDrive/网络盘等特殊文件系统）放置子目录依赖与目录联接（junction/symlink），确认监听事件到达节奏与拒绝提示符合预期（自动化仅覆盖本机临时目录与 junction）。
  3. **远程 SSH 环境**：远程宿主上指定远程片段目录，确认相对资源经远程资源服务解析、路径含空格中文可用（集成自动化仅本机 Windows 宿主；#131 将做环境隔离，此处先验资源面）。
  4. **拒绝提示的观感**：越界片段的宿主通知与设置页行内提示在明暗主题下的可读性；通知频率（拒绝态变化才提示）不构成打扰。
  5. **字体晚到与滚动观感**：大字体片段（@font-face 经依赖文件加载）生效瞬间阅读视图滚动位置保持（measureAndStabilize 锚定管线的真实手感）。
- 操作入口评估：无新增用户操作（依赖归因热更新与拒绝恢复均为自动行为）；「CSS 片段：重新加载」仍为手动兜底；见 `docs/specs/keybindings.md` 的 #129 评估记录。


## #131 CSS 片段暂停/恢复与 Remote SSH 环境隔离（2026-09-27）

- 自动化已证实：暂停/恢复状态机（`test/unit/cssSnippetService.test.ts`：持久化/幂等/存储失败/重启回显/暂停期间开关翻转保留）；设置页暂停状态条与恢复入口（`test/unit/cssSnippetSettings.test.ts` jsdom：banner 文案、按钮上送 `snippets.setPaused`、暂停与读取失败并存、逐项开关暂停期间可操作）；协议校验（`snippets.state.paused` 必填布尔、`snippets.setPaused` 方向与形态）；环境身份纯逻辑（`test/unit/cssSnippetEnv.test.ts`：本地/远程推导、桶戳稳定、分桶读写——异桶不读不写、#128 存量采用）；浏览器回归（暂停=空清单颜色回默认、恢复=同 URI 重装立即生效，computed 颜色断言）；集成回归（真实 1.86.2 宿主：真实命令暂停/恢复的可见效果与开关保留、本地环境身份断言、未配置目录不自动发现工作区片段）。
- 人工待验（暂停/恢复，本地即可）：
  1. **命令面板闭环**：F5 开发宿主装一个启用的片段（标题变色），命令面板执行「CSS 片段：暂停全部」——正文立即回到默认观感并出现信息提示；执行「CSS 片段：恢复」——按原配置立即恢复。设置页 CSS 片段分页在暂停时显示暂停状态条（含「恢复」按钮），分页本身始终不被片段影响。
  2. **重启回显**：暂停后关闭窗口重开——新打开的编辑器不装片段（保持暂停），设置页分页仍显示暂停状态；逐片段开关全部保留，恢复后无需重新启用。
  3. **语义区分观感**：暂停状态下在设置页逐项关闭某片段（开关落地、正文保持冻结无变化），恢复后只加载仍启用的片段——与「逐项停用立即撤下单个」区分。
  4. **webview 异常兜底**：关闭全部编辑器面板与设置页后命令仍可执行（宿主侧注册，无面板也生效）。
- 人工待验（真实 Remote SSH 隔离——无法自动化，不以 mock 冒充；建议用户实际组合：另一台 Windows 的 VSCode 1.86 连 CentOS 7）：
  1. **环境身份读值**：以 `VSIDIAN_TEST_HOOKS=1` 启动的开发宿主连接 SSH 后运行命令 `onegayi.vsidian._test.getSnippetEnv`——预期 `remoteName` 为 `ssh-remote`、`globalStorageUri` 指向远端 `~/.vscode-server/...`；本地窗口同命令预期 `remoteName` 为 null、`globalStorageUri` 在本地用户数据目录。两侧读值截图/抄录留档。无钩子环境可用替代证据：分别在本地与远端用户数据目录查找扩展 globalStorage 落盘位置（`<用户数据目录>/User/globalStorage/onegayi.vsidian/`），确认两台机器各有一份、互不包含对方的片段配置。
  2. **互不覆盖**：本地窗口配置目录 A 并启用片段；SSH 窗口配置目录 B——回到本地窗口确认目录仍为 A（重开设置页回显为准）；反向同样验证。
  3. **同远程多窗口共享**：同一台远程机器开两个窗口，其一配置目录后另一窗口重开设置页应回显同一目录与开关（同机器同 db）。
  4. **远程片段生效与保存热更新**：SSH 窗口内启用片段后 live/阅读视图实际生效；编辑远端目录中的片段文件保存后样式自动更新（记录远端 watcher 延迟观感，CentOS 7 inotify 边界如有异常如实记录）。
  5. **远程暂停/恢复**：SSH 窗口内执行暂停/恢复命令与设置页入口，行为同本地（宿主侧命令不依赖 webview）。
  6. **重连**：SSH 断开重连后重开编辑器——片段状态回显（目录/开关/暂停），片段目录暂时失联时保留最近成功样式并在恢复后经监听事件或手动刷新自愈。
- 已知边界（ADR-0007）：`vscode.env.machineId` 在禁用遥测的环境可能为占位值，届时防御桶戳的远程侧多机器区分退化为同桶——不影响权威隔离层（globalState 按宿主机器持久）；VSCode profile 独立使「环境」粒度为「机器 + profile」。
- 操作入口评估：「CSS 片段：暂停全部」「CSS 片段：恢复」均为宿主侧全局命令（双模式、默认未绑定、只读视图操作），已登记快捷键页可自定义绑定；详见 `docs/specs/keybindings.md`。

## #139–#143 2026-09 开票批次：注释快捷键、frontmatter 表格、双态按钮、表格列宽与引用块（2026-09-27）

- 自动化已证实（节选；分组日志与集成分支全量回归见 `D:\临时文件、下载\vsidian-impl-logs\`）：
  - #139：两态三路径（空插光标落位/包裹/取消）单测 + `commentToggle` 浏览器套件（真实按键）；阅读剥离纯函数含代码块字面 `<!--` 负面用例；Live 淡化 CSS 契约与绘制层断言。
  - #140（验收反馈改版后）：解析/编辑计划/序列化纯函数 40 例（含最小重写逐行字节对拍、新增项级改写与 flow 值整框计划）；交互契约 17 例（只读成型、光标引导、Popover 开闭/输入/焦点返还、出站链路）；`frontmatterTable` 浏览器套件 8 场景（真实键鼠：光标引导弹回、浮层输入即时回流、数组增删改、降级自动关浮层、阅读侧标题栏）；头块重建区间映射修复的回归钉住。
  - #141：`toolbarViewToggle` 单测 + `viewToggle` 浏览器套件（真实点击与 Ctrl+Q 两视图触发）；协议契约；设置页按钮计数与换包重刷。
  - #142：`tableColumnWidth` 纯函数 16 例；`tableCaret` 套件新增 column-width 场景；CSS 契约钉住新列宽机制与 GFM 对齐三态。
  - #143：`quoteBarCssContract` 5 例 + `quoteBarPaint` 浏览器套件（双视图 × 明暗主题绘制层）。
  - 集成分支全量：compile / 单测 2842 例 / 浏览器全量套件 / 集成回归（本批日志 `integration-*`）。
- 人工待验：
  1. **注释观感（#139）**：Live 淡化的可读性与「非正文」辨识度；阅读侧注释完全消失（含跨行）且**行内注释剥除后不留空位**（`单<!--注释-->词` 阅读显示 `单词`——验收修复）；代码块内字面 `<!--` 原样保留。
  2. **frontmatter 只读卡片与 Popover 手感（#140 验收反馈改版；观感二轮修复待复验）**：成型卡片观感对齐参考图（完整边框圆角、无格线、**行区透明无底色**、**卡片各行与头部行右缘对齐无空洞**、**头部行高紧凑（约一行高量级）**、键名弱化 + 行首类型图标 T/≡、标题栏微亮条 + 右上角铅笔按钮）；格不可点击编辑、光标进入头区被弹到卡片之后且不显源码；「修改」浮层贴按钮定位、白底圆角投影观感；浮层内键/值/项输入即时写回手感（一笔键入 = 一次撤销）；添加属性/删行/加项/删项按钮操作；Esc 与点击浮层外关闭、焦点返还；键名改重名/清空时红边不写回；tags 空值加项起步；外部改写头区后浮层内容跟随、头区改坏时浮层自动关闭回源码可编辑、修复后自动回表格；阅读侧同款表格含标题栏无按钮。
  3. **双态按钮与快捷键（#141）**：工具栏右侧按钮位置（侧栏按钮左侧）与图标随模式变化；Ctrl+Q 在阅读/Live 两视图触发切换；**键盘切换到阅读后视口四周不得残留焦点环（验收修复：真机 Chromium 对键盘序列后的程序化聚焦按 `:focus-visible` 画默认焦点环，Windows 下呈黄色且点击正文不消除——headless 复现不了该启发式，须真机复验）**；与右上角三态按钮、模式记忆的一致性。
  4. **列宽观感（#142）**：以用户样例表核对「小列小宽、大列大宽」及与阅读模式的一致性；输入时列宽稳定不跳；GFM `:-:` 对齐逐列生效。
  5. **引用块紫色（#143）**：明暗两主题下竖条显眼程度；**Live 引用文字与竖条不重合（左内边距验收修复）**；色值（当前亮 `#7c3aed` / 暗 `#a78bfa`）微调确认后写回规格与钉值测试。
- 操作入口评估：新增「HTML 注释」（`Ctrl+/`，仅 Live）与「双态切换视图」（`Ctrl+Q`，双模式）两个可绑定操作，均已登记快捷键页可自定义；详见 `docs/specs/keybindings.md`。

## #158 工具栏双态切换按钮移至右端组（2026-09-28）

- 自动化已证实：CSS 契约钉住 `margin-left:auto` 由 `.vsidian-view-toggle` 持有、侧栏开关不再持有（两处都留会在两按钮间再拉出空隙）；`viewToggle` 浏览器套件补绘制层几何断言（双态按钮位于工具栏水平中点右侧、与侧栏开关以 gap 4px 紧邻组成右端组）；DOM 序断言不变（按钮顺序未动，仅 CSS 推右）；样式契约条目 `view-toggle` dom 描述同步（`check:stylecontract` 全绿）。
- 人工待验：
  1. **右端组观感（#158）**：工具栏呈「[设置][快速操作]····弹性空隙····[双态切换][侧栏开关]」——双态切换与侧栏开关紧挨组成右端组、与左侧组之间空隙明显；侧栏展开/收起两态下右端组仍贴主编辑区顶栏右边界（展开时随右边界左移属预期）。

## #160 普通链接锚点定位（2026-09-28）

- 自动化已证实：宿主分类契约（`test/unit/linkTarget.test.ts` 28 例）——CommonMark 语义首个 `#` 拆分（其前为路径、其后整段 fragment；路径部分照常剥 `?query`，fragment 内 `?` 不剥）、`#frag` 解析为本文件锚点目标（裸 `#` 维持拦截）、**用户点名的含空格路径矩阵**（`./my file.md#标题`、`./my file#标题`（候选补 .md）、`#标题` 页内、`./a#b.md` 拆为 `./a`+`b.md` 已知边界、`%20`/`%E5` 编码同目标、锚点内空格保留、POSIX 宿主同语义）、外部 scheme（http/https/mailto）的 `#` 不接管照旧外开、图片通道 `#frag` 维持拦截；webview 三条上报通道矩阵（`test/unit/linkInteraction.test.ts`）——live 树驱动（`#` 开头 href 原样上报）、宽松行扫描（含空格 + 锚点整段字面 dest，含无扩展名）、阅读单击（编码形态 href 解码后与字面源文一致，五条锚点链接全渲染可点击、零写回）；宽松形态学对 `#` 透明（`test/unit/looseLink.test.ts`，dest 不拆分、标准语法门维持）。
- 人工待验：
  1. **锚点跳转统一面板定位**：`[t](./目标.md#标题)` 从 live 与阅读两种视图单击——目标新建或已打开时均重显 Vsidian 面板并定位到标题行（与双链标题跳转同款观感）。
  2. **页内锚点**：`[t](#标题)` 在长文内单击——当前面板滚动到该标题（live 光标落标题行、阅读挂载定位）。
  3. **含空格路径 + 锚点**：`[t](./my file.md#标题)`（字面空格）与 `[t](./my%20file.md#标题)`（编码）两种写法单击后跳转并定位到同一标题。
  4. **缺失标题警告**：锚点指向不存在的标题——文档照常打开（不定位）并弹出「未找到标题」警告（含匹配规则说明）。
  5. **外部 `#` 不接管**：`[t](https://example.com/a#frag)` 单击照旧系统浏览器打开（fragment 原样带给浏览器，不做标题定位）。
  6. **标签页往返视口**：在长文档的 Live 与阅读模式分别滚到中部；Live 再用 `vsidian-57-60-观测夹具.md` 在第 123 行 Mermaid 围栏附近复测，切到另一个 Vsidian 标签页再切回；视口应保持离开时的位置。再试滚动后立即切走，光标不必跟随纯滚动移动。
- 已知边界：`#^块id` 形态的普通链接 fragment 经 #159 同源块定位器定位到块首行（批次合并时接通，缺失块 id 弹块引用提示）；路径本身含 `#` 按 CommonMark 首个 `#` 拆分（见「已知限制」#160 条目）。
- 操作入口评估：锚点定位是链接单击的既有交互（无新增命令/快捷键），`link.activate` 通道不变。

## #162 复制块链接（右键菜单与快捷键）（2026-09-28）

- 自动化已证实：共享块形态学契约（`test/unit/blockId.test.ts` 17 例——行尾 ` ^id` 标记矩阵、ATX 1–6 级与非法形态、围栏扫描（未闭合延伸到文件末行）、行所属块（段落/列表/表格/围栏内空行不分界/围栏与邻块互不吞并）、id 收集（围栏内部不计、闭围栏行计入）与确定性随机查重、写入计划补空格规则）；菜单纯函数契约（`test/unit/blockMenu.test.ts` 12 例——命中判定（标题行/普通块/围栏整块/表格整块/frontmatter 排除/空行不接管/围栏内 `#` 行非标题/标题字面文本含标记）、菜单结构两态、DOM 装配 role=menu、视口定位 clamp 与底部上翻）；面板交互契约（`test/unit/blockMenuPanel.test.ts` 17 例——钩子开菜单、标题行两项/普通块单项、头区与空行不接管、Esc/外点/命令后关闭、切阅读关闭且入口不执行、锚点过期防御零写回、复制标题链接 linkHeading 字面文本、无 id 自动补写单笔 edit.request（写入位置=块尾行行尾、插入 `\n\n^` + 6 位随机 id、剪贴板与写入 id 一致；#163 验收反馈起默认独立行形态）、既有 id 零写回（行尾/独立行双形态）、表格与围栏闭行后独立行、全文查重不撞车、ctrl+shift+c 出站 keybindings.execute、blockLink.copy 光标块两态、头区/空行静默）；快捷键注册契约（默认 ctrl+shift+c、live-only、writes:true、manifest 命令已登记、与全部既有默认键零冲突、显式清空回落 none；#139 改绑 ctrl+shift+c 转为冲突拒绝的断言更新）；协议与端口路由（linkBlock 变体校验/变体混装拒绝、blockLink.copy 与 block.test.* 钩子校验、documentSession linkBlock → writeBlockLinkClipboard）；浏览器套件 `blockMenu` 8 场景（真实右键：fixed 定位绘制（背景非透明）、右缘 clamp、zh 取词、标题行两项；真实左键：复制标题链接/自动补写对拍/既有 id 零写回；真实键盘 Ctrl+Shift+C 出站与宿主命令回流同一执行路径且同块不追加第二个 id；头区右键不弹菜单、Esc 关闭）；样式契约 `block-menu` 条目登记（chrome 域新类目「正文右键菜单」，动态态豁免表登记，`check:stylecontract` 8 项全绿）。
- 人工待验：
  1. **右键菜单观感与手感**：真实鼠标右键段落实起菜单（fixed 浮层贴点击点、明暗主题观感与 VSCode 菜单同族）；菜单项 hover/键盘 Tab+Enter 可用；Esc 与菜单外点击关闭；右键空行与 frontmatter 卡片区弹出的是浏览器原生菜单（不接管）。
  2. **自动补写手感**（#163 验收反馈改版，2026-09-28）：右键无 id 段落复制后，块尾行后**空一行出现独立行 `^xxxxxx`**（6 位随机 `[a-z0-9]`，Obsidian 默认形态——块标记写在块后空一行处）；Ctrl+Z 一步还原整笔补写（空行与 `^id` 行一并消失）；粘贴处得到 `[[笔记名#^id]]` 且与文档内 id 一致。**增集验证**：手写行尾 ` ^id` 或独立行 `^id`（空行隔开、紧贴均可）的既有块，右键复制直接复用零写回。
  3. **快捷键**：Ctrl+Shift+C 在光标所在块执行同款复制（光标在标题行得到标题链接）；阅读模式与源码模式不接管；设置页改绑/清空生效。
  4. **跳转闭环**：复制得到的块链接/标题链接粘贴回本文档后单击可定位（块链接落块首行、标题链接落标题行）。
- 已知边界：普通块与围栏块的块边界为空行/围栏行分界（标题行与紧邻无空行正文视为一个块——与 #159 findBlockOffset 回溯口径一致）；块 id 双形态并存（行尾 ` ^id` 与独立行 `^id` 归属上方块），自动生成默认独立行形态（见 A52）；未闭合围栏延伸到文件末行，其上写入的行尾标记在围栏闭合前不构成可定位块 id。
- 操作入口评估：新增「复制块链接」可绑定操作（默认 Ctrl+Shift+C，仅 Live，写操作）与命令面板命令 `Vsidian: 复制当前块链接`；与正文右键菜单是同一命令的两个入口。详见 `docs/specs/keybindings.md`。
## #174/#175 阅读隐形限宽修复与可读行宽设置（2026-09-28）

- 自动化已证实：`readingWidthProbe` 浏览器套件 15+ 项断言（双模式铺满、行号关两模式宽度一致、限宽 600 居中、侧栏开合避让与居中跟随、行号列随列移动且间距不变、宽表格/代码块钳制、片段优先序三态与两模式差异化覆盖、长文档虚拟化重排）；单测 number schema 契约与滑块渲染/回显/上送；契约检查器 8 项零失败（新公开变量条目）。
- 人工待验：
  1. **默认铺满观感（#174）**：升级后打开既有长文——阅读正文铺满主区、不再有 760px 右侧空白；与 Live 正文宽度观感一致（行号开启时 Live 正文右缘仍贴满）。
  2. **滑块手感（#175）**：设置页「编辑器」分组拖动滑块——拖动中值文本即时变化（0 档显示「铺满」）、释放保存后已打开编辑器即时生效；持久化与重开回显。
  3. **限宽居中与避让（#175）**：设 600–900 档观察两模式居中；展开/收起右侧大纲栏，正文列实时避让并保持居中（含动画过程）；Live 行号列随正文列移动、与正文间距稳定。
  4. **宽块表现（#175）**：宽表格、长代码块、frontmatter 卡片、Mermaid 在限宽档的同列观感（表格横向滚动仍可用）。
  5. **CSS 片段路径（#175）**：0 档下设 `:root { --file-line-width: 700px }` 两模式同窄；按视图作用域分别定制两模式（如只窄阅读）；限宽档根级片段需 `!important` 才覆盖。
- 操作入口评估：「可读行宽」为设置项（非命令），入口在扩展设置页「编辑器」分组滑块，无快捷键诉求（数值型设置不属键位域）。
## #197 引用索引与反链面板（2026-09-29）

- 自动化已证实：出链抽取契约（`test/unit/vaultLinkExtract.test.ts` 17 例——四类边型、锚点拆分、断链/越界/外链保留、代码字面量与 frontmatter 排除、宽松链接归并、POSIX 宿主语义、已声明差异（引用式使用不单独产边）钉住）；覆盖层与查询纯逻辑（`vaultIndexOverlay.test.ts` 6 例——版本淘汰仲裁、基线×覆盖层合成、断链按原文聚合排序）；快照分批提交（`vaultIndexSnapshot.test.ts` 增 3 例——chunked 与同步版产物逐字段一致、片间让出计数、写回可恢复）；宿主服务契约（`vaultIndexService.test.ts` 15 例——恢复不重扫/损坏重建/分批让出、查询行号片段与排序、loading 态、未保存即时反映与版本仲裁、保存退役重扫新代提交、多根独立边界与嵌套根归属、附件 asset 登记、watcher 重扫、dispose 清理）；面板 DOM 契约（`backlinkPanel.test.ts` 9 例——四态渲染、类名锚点、条目载荷与可访问名称）；集成「反链面板」四用例（真实宿主：索引就绪后稳定序列显示 + toggle/panel/item 三项 elementFromPoint 绘制证据 + 面板互斥双向、无引用空态占位绘制、工作区外文档 error 态、条目点击打开来源文档并 view.locate 落位到出链起点）；style-contract 8 项零失败（新条目 backlink-panel/backlinks-toggle + 探针 + 指南再生成）；全量单测 3374 全绿。
- 人工待验：
  1. **面板观感与互斥**：真实鼠标点击侧栏「反链」按钮——面板展开（按钮高亮、大纲面板让位），条目来源行与片段行观感（弱化加重/单行省略）；来回切换大纲/反链无布局跳动；侧栏收起再展开状态保持。
  2. **跳转手感**：点击反链条目——来源文档以 Vsidian 面板打开并滚动到引用处（Live 落光标、阅读滚到块）；同文档已打开时是重显不是新标签。
  3. **未保存即时性**：在引用者文档中增删指向当前笔记的双链，停顿约 0.5s 后目标文档的反链面板即时增减（无需保存）；撤销同样反映；保存后不闪烁。
  4. **冷启动恢复**：重启 VSCode 打开同一工作区——反链面板即时可用（快照恢复，不等待全库扫描）；大库（数千文件）首扫期间面板呈「正在加载」且编辑不卡顿。
  5. **多根工作区**：多根与嵌套根工作区内各文档反链不跨根误配（跨根引用显示为断链不指向另一根文件）。
  6. **明暗主题**：面板占位文案、更新中细条、条目悬停在明暗主题下的可读性。
- 已知边界：引用式链接使用形态（`[文字][ref]`）不单独产生反链边（目标由定义处 `[ref]: url` 代表——呈现侧 Live 同样不装饰引用式，差异已在抽取测试钉住）；索引未就绪（首次大库扫描中）面板呈 loading，不阻塞编辑；loading/updating 两态的宿主数据流由服务单测覆盖（集成侧不可稳定触发，诚实说明）；快照恢复后的清单漂移（磁盘在 VSCode 关闭期间的外部变更）由 watcher 事件兜底重扫，周期核验归 #198。
- 操作入口评估：新增「打开/切换反链面板」UI 操作（双模式、默认未绑定），与侧栏按钮/命令面板三入口同链路；评估记录见 `docs/specs/keybindings.md`。索引维护操作（重建/清理）归 #198 设置页。

## #198 索引增量维护、排除设置与完整重建（2026-09-29）

- 自动化已证实：调度纯逻辑契约（`vaultIndexExclude.test.ts` 15 例——默认模式、通配符边界、目录前缀语义、大小写折叠、清洗规则；`vaultIndexSchedule.test.ts` 12 例——冲刷时刻决策（含 2s 封顶）、有界队列容量/溢出/分批/清空、清单比对三类差异）；快照清理计划（`vaultIndexSnapshot.test.ts` 增 3 例——保留 CURRENT/继承源/更高代际，无 CURRENT 全回收，同代异写者保守保留）；宿主服务契约（`vaultIndexService.test.ts` 33 例——原 10 例保留 + 2s 强制合并实测、批量事件合并为一次 CURRENT 提交、队列溢出降级核验、排除语义四例、启动/焦点回归核验与不可访问不误删、变化发布（changed/deleted/stale、代次单调、断链保留、条目消失不广播）、清理保留活跃代、重建进度与取消中止、根增删与嵌套根重归属）；维护接线（`vaultIndexMaintenance.test.ts` 12 例——持久化存取与空数组语义、保存生效与非法项回显、恢复默认、重建/清理状态机与互斥、无工作区降级，真实服务+内存 Memento）；设置分页（`indexMaintenanceSettings.test.ts` 8 例——分页注册、权威回显与草稿退役、保存清洗上送、增删行防重、恢复默认、无工作区禁用态、busy 禁用与进度/反馈基调）；集成三用例（真宿主：排除模式保存/持久化/重算/非法拒绝/恢复默认端到端、重建读盘收敛与垃圾代际回收且 CURRENT 保留、updateWorkspaceFolders 增删根与嵌套根不重复归属）。
- 环境备注（2026-09-29 深夜执行记录）：本轮全量分片集成 194/199 通过，4 例失败全为剪贴板族（#69 / #79-81 / #84 / #162）。其中 #79-81 在 **#197 完成基线（5d52de8）单跑同样失败**（干净 user-data、单次执行复现）——判定为本机当时的系统剪贴板外部干扰（测试宿主与用户会话共享剪贴板），非本批回归；其余 3 例同机制。另「Live 视口源锚点」在单跑偶发一次（分片终跑通过），既有易感用例，域与本批无关。测试基建修复：非分片集成运行改用每次独立的便携目录（此前共享 user-data，会被变更工作区根的用例留下的窗口状态污染——失效根恢复、宿主多开、fixture 交叉污染）。
- 人工待验：
  1. **排除模式编辑手感**：设置页「索引维护」分页增删行、保存后观察被排除目录的笔记反链即时消失/恢复；「恢复默认」回显两条例外模式；重开设置页回显持久化值。
  2. **完整重建反馈**：大库（数千文件）点「完整重建」——进度文案推进、期间可编辑不卡顿、完成后反馈出现；中途「取消」后索引立即可用（旧数据）且反馈为「已取消」。
  3. **清理缓存**：点「清理当前工作区缓存」后反馈移除数；重启 VSCode 反链面板仍即时可用（活跃代未被清理破坏）。
  4. **双窗口同工作区**：两个窗口打开同一工作区，两侧分别编辑保存——反链各自收敛、无半新半旧快照（ADR-0008 三不变量；代际仲裁由单测钉住，真实双窗口场景未自动化，诚实说明）。
  5. **Remote SSH**：远端工作区正常索引与核验；断连期间保存的文件恢复连接后被补扫（断连不误判删除——反链不凭空消失）。
  6. **批量 Git 切换**：大仓库切分支后编辑器不卡顿、反链在数十秒内收敛（增量队列溢出降级为清单核验）。
- 已知边界：mtime+size 仅筛变化不作内容一致性证明（同尺寸同 mtime 的改写靠完整重建兜底）；核验/重建的完成时间不承诺固定时限（调度初值待实测校准）；无工作区窗口设置页可编辑排除模式但操作按钮禁用；外部整目录删除不产生逐文件 watcher 事件（实测 1.86.2 Windows）——索引在周期核验（约 10 分钟）或完整重建前不知晓，单文件删除/改写不受影响。
- 操作入口评估：新增「完整重建」「清理当前工作区缓存」宿主命令（双模式、默认未绑定），设置页按钮与命令面板共用入口；评估记录见 `docs/specs/keybindings.md`。

## #199/#200 更名、移动与目录移动的引用自动更新（2026-09-29）

- 自动化已证实（#199 单文件 + #200 目录/批量，真实宿主 1.86.2 Windows）：单文件 rename 的多边型改写/面板同步/一步撤销、move 出链重算与附件扩展名保持、未保存内容漂移保护与叠加改写（#199 三例）；目录 rename 外部引用者四边型批量改写 + 目录内互链恒等 + 展开计数 + undo 一步同撤销单元回滚、目录跨深度 move 的两通道合并反馈（外部引用者 will + 内部出链 did）、多文件同批 rename 不重复编辑（6 处 3 文件一次通知）（#200 三例）；纯逻辑单测覆盖相对路径重算、编码风格跟随、跨根跳过、区间漂移、映射展开（嵌套/合流/去重/not-ready/did 保底/跨根前缀）、恒等滤除、索引批量化（两遍登记互链不断链、整批一次广播与提交、分批让出、跨根批、排除语义）。
- 人工待验：
  1. **资源管理器物理操作**：真实鼠标右键重命名/拖动移动目录——引用文档批量改写、通知合并呈现；大目录（数百文件）移动的等待观感（will 通道内完成，不弹额外等待 UI）。
  2. **目录内互链观感**：移动一个内部互链密集的目录后，内部链接保持原样（同目录相对关系不变）、指向外部的链接按新深度重算——打开几篇确认跳转可达。
  3. **跨根目录移动反馈**：把目录拖到另一个工作区根下——引用者不改写且警告通知列出未更新项与原因（本机自动化因宿主崩溃无法覆盖，语义已单测钉住）。
  4. **通知详情观感**：部分跳过场景的通知第二行「未更新项：文件名（原因）」列表在明暗主题下的可读性（超 3 项时的省略呈现）。
  5. **撤销手感**：目录 rename 后一步 Ctrl+Z——目录名与全部引用文档文本整体回退；再 Redo 恢复（did 出链部分为独立撤销单元，两步语义如实）。
  6. **Remote SSH**：远端大目录移动后引用更新与索引收敛（fs 递归列举走远端，等待观感如实记录）。
- 已知边界：外部工具（非 VSCode）移动目录不改写引用（只经索引核验/重建自愈，#198 的目录级无逐文件事件边界）；激活竞态下 did 保底只刷新索引不改写；watcher 只监听 .md，fs 通道附件移回旧名后 asset 条目滞留到下次编辑或完整重建。
- 操作入口评估：无新增键位入口（自动触达，事件驱动；#199/#200 评估记录见 `docs/specs/keybindings.md`）。

## #201 图片定期刷新与删除后找不到状态（2026-09-29）

- 自动化已证实：纯逻辑契约（`imageVersioning.test.ts` 28 例——归一键去重、解析路径代次推进（相同不推进/变化推进/缺失→存在必推进）、事件路径无条件推进、缺失观察维持零扰动；`imageRefresh.test.ts` 28 例——核验决策矩阵（未变化不重载、变化/恢复/转缺/转不可访问刷新、维持态不扰动、断连恢复不 bump 走缓存命中、按 fsKey 归并）与工程常量；`imageRefreshCoordinator.test.ts` 10 例——事件路径三态写表、周期核验 refresh 执行与 inaccessible 不动表）；会话失效（`documentSession.test.ts` 增 9 例——归一目标反查删缓存、全面板广播、跨文档只命中同目标、在途请求跨失效窗口不回写缓存并补失效广播、verify 会话守卫与串行合并）；webview 状态机（`imageResource.test.ts` 增 16 例——invalidate 作废重发/撤下旧图、代次守卫（旧 reqId 结果与旧 img 事件均不生效）、同 src 多槽位一起刷新、直连外链忽略、归一匹配、notfound/unreachable 细分类与迁移清理、活跃上报、活跃度回调、阅读槽位监听修复回归）；调度器（`imageVerifyScheduler.test.ts` 9 例——起表/间隔滚动/空集停表/idle 停表/wake 立即核验且无活跃不报、隐藏停表恢复立即核验、隐藏面板不起表、dispose）；CSS 契约（`imageStatesCssContract.test.ts` 3 例——error 基类不回归、notfound 淡红底、unreachable 黄系边框前景）；浏览器 `imageRefresh`（真实像素替换：canvas 采样中心色从红到蓝（非仅 src 字符串）；代次守卫；wake 触发 image.verify 上报；删除可见态与不可访问的 computed 绘制层颜色区分；阅读模式像素替换一致与图片增高 260px 后视口顶内容漂移 <60px）；集成两用例（真实宿主 watcher 链路：覆盖保存→失效→`?v=2` 装载且未变化图源保持 `?v=1`、删除→not-found→恢复→`?v=2` 重显，全程零写回）。
- 环境备注（2026-09-29）：本轮全量浏览器 33 脚本中 settingsPage/languageSwitch/cssHttpsImports 失败——前两者在 **fd0e9d3 基线（#198 完成点）单跑同样失败**（证据 `browser-base198-check.log`）、cssHttpsImports 串行重跑通过（并行网络抖动），均非本批回归；imageRefresh 与其余 30 脚本通过。集成侧：四分片首轮仅剪贴板族失败（#69/#79-81/#84/#162，与 #198 环境备注同机制）+ 本批「删除与恢复」用例的恢复代次断言硬编码错误（v 实为 3/4——删除与恢复事件各推进一代）；断言修正为「代次 >1」后分片 4 重跑 #201 两用例全过（`integration-shard4-retry.log`）；#69 在 fd0e9d3 基线单跑同样失败（`integration-clipboard-baseline.log`，系统剪贴板外部干扰），非本批回归。
- 人工待验：
  1. **本地图修改刷新手感**：外部工具（画图/GIMP）覆盖保存工作区图片后回到 VSCode——文档内图片约半秒内换为新内容（无需重开面板）；Live 与阅读两模式、split 双面板一致。
  2. **删除与恢复观感**：资源管理器删除图片——旧图撤下、呈现「找不到」红系错误态，**胶囊内直接显示提示文字（2026-10-05 验收改版：不再是不悬停不可知的细条；悬停仍有完整 tooltip）；带用户 alt 的失效槽位恢复后 alt 回写**；恢复文件后图片自动回来。
  3. **不可访问与找不到的视觉区分**：明暗主题下 notfound（淡红底）与 unreachable（黄边）可目视区分（真实 SSH 断连场景归 #202 Remote SSH 验证）。
  4. **Remote SSH**：远端工作区图片编辑后刷新；断连期间图片转「暂不可访问」（不消失），重连并回到窗口后恢复显示；删除与不可访问不混淆。
  5. **大文档性能**：图片密集文档在 30 秒周期核验下无可感卡顿（核验为合并 stat，不重解码未变化图片）。
- 已知边界：mtime/size 相同的内容改写（mtime 粒度漏检）由事件通道兜底（watcher 事件无条件失效），事件丢失时靠周期核验（最长约 30 秒）；webview 资源服务不承诺无缓存——版本代次 `?v=` 是唯一击穿手段（CSS 片段链路同款防御）；外部整目录删除不产生逐文件事件（#198 实测），目录内图片由周期核验兜底；无工作区单文件模式无 watcher，按需 stat 与周期核验照常。
- 操作入口评估：无新增用户可绑定操作（全部自动行为），评估记录见 `docs/specs/keybindings.md`。

## #202 整批收口验证与人工验收汇总（2026-09-29）

工作树 `vsidian-wt-202`（分支 `impl/202-final-verification`，#200 完成点 121a8f7 合并 #201 线 aa66f7a 起）。验证对象为整批八票（#195–#202）全量功能；**自动化通过不等于用户验收**。

### 验证矩阵（首跑日志全部落盘 `logs/`，统计从报告复核）

| 项 | 结果 | 关键日志 |
| --- | --- | --- |
| `npm run compile` | EXIT=0（合并前 / 合并后 / 含新用例三轮） | `logs/compile-202*.log` |
| `npm run test:unit` | 合并前 3492（vitest）+99（node --test）全过；合并后 3566+99 全过 | `logs/unit-202.log`、`logs/unit-202-post-merge.log` |
| `npm run check:stylecontract` + `:baseline` | 均 EXIT=0（含 #201 契约清单变更后重跑） | `logs/stylecontract-202*.log` |
| `npm run test:browser`（33 脚本） | 31 过；settingsPage/languageSwitch 失败为**环境属性**（单跑复现 + fd0e9d3 基线差分同败，`logs/browser-202-baseline-fd0e9d3-diff.log`）；imageRefresh 过 | `logs/browser-202-final.log` |
| `VSIDIAN_ITEST_SHARDS=4 npm run test:integration`（209 项） | 首轮 206/208 PASS 0 FAIL；终跑（新增批量用例后）分片 s1 宿主在「根增删」用例静默退出（既有环境问题，两轮复现）致其后 3 项未执行，s4 视口锚点偶发 1 FAIL **定向复跑 PASS**（`logs/integration-202-anchor-rerun.log`）；其余全过 | `logs/integration-202.log`、`logs/integration-202-final.log` + `.vscode-test/integration-dev-s*.log` |
| 新增批量 Git 用例（#202） | 定向单宿主 PASS（分片下被 s1 崩溃牵连未执行，定向跑补证） | `logs/integration-202-batch-git-case.log` |
| `vsce package` + `runInstalled.mjs` | VSIX 1.93 MB 打包成功；安装态 209 项中 **200 PASS / 0 FAIL**，9 项（根增删 + 其后 rename 族 7 例 + 新批量用例）被宿主在「根增删」处静默退出牵连未执行——崩溃点与分片两轮完全一致（updateWorkspaceFolders 既有环境问题三轮复现坐实）；崩溃点之前含 #196/#197/#198/#201 全部用例与安装注册链路均真实走通 | `logs/vsce-package-202.log`、`logs/installed-202.log` |

环境干扰族判定汇总（沿用批次规则，证据在案）：

- **剪贴板族（#69/#79-81/#84/#162）**：本轮分片与安装态均未复现（宿主并发抢剪贴板的间歇窗口未开），维持既有「环境属性」结论。
- **settingsPage/languageSwitch**：0.6–0.9 秒快速失败（设置页搜索框 Ctrl+b 出站消息断言），单跑与 fd0e9d3 基线（不含 #199–#201）同败——环境属性，与本批无关（#201 批次已记录同况）。
- **updateWorkspaceFolders 宿主静默退出**：两轮分片均在 s1 末尾「索引维护：工作区根增删（#198）」处复现——宿主进程直接死亡（Extension host 退出码 0 但主进程非零），其后的「rename 跨根移动（#199）」等用例连带未执行。#198 起既有环境问题，非本批回归；**该两用例标注 CI Linux 执行 + 人工待验**，语义由单测矩阵覆盖（`vaultIndexService.test.ts` 根集合重算、`vaultRename.test.ts` 跨根跳过）。
- **「Live 视口源锚点」**：终跑 s4 一次 FAIL（2029→0 断言），定向复跑 PASS——偶发 flaky 判定成立（#199/#200 轮同况）。

### 场景补验证据链（#202 验收条件逐项）

- **缓存损坏恢复**：纯逻辑由 `vaultIndexSnapshot.test.ts`「loadSnapshot 损坏与回退」矩阵钉住（CURRENT 指向代 JSON 损坏→回退上一完整代；全部代损坏→null 走全量重建；CURRENT 指向不存在代→回退扫描；格式版本不符拒读；v1 旧格式拒读）；宿主级的用户自愈入口由 #198 集成用例覆盖（手工制造 `gen-000001-dead` 垃圾代 + 乱码 shard → `index.cleanup` 回收 + `index.rebuild` 收敛 + CURRENT 活跃代保留，本轮 PASS）。**启动时装载损坏快照的进程重启场景**在单宿主集成框架内不可稳定触发，保留 CI/人工待验。
- **批量 Git 切换**：新增宿主用例「索引维护：批量文件增删的队列收敛与索引守恒（Git 切换量级 100 文件，#202）」——100 文件创建 + 100 文件删除走真实 watcher 风暴，断言文件/边守恒收敛；定向跑 PASS。队列溢出降级（>容量转一次清单核验）由 `vaultIndexService.test.ts` 钉住（容量 1 溢出场景）。
- **双窗口**：本机自动化不可达（需两个真实宿主窗口并发提交）。代际仲裁语义（写者标签 / CURRENT 原子替换 / 保守回收三不变量）由 `vaultIndexSnapshot.test.ts` 单测钉住；真实双窗口保留人工待验（下节第 1 项）。
- **根增删 / 嵌套根**：宿主用例存在（#198「工作区根增删与嵌套根归属」）但本机 updateWorkspaceFolders 崩溃两轮复现——**标注 CI Linux 执行 + 人工待验**；嵌套根归属、覆盖范围重算的单测证据在 `vaultIndexService.test.ts`。
- **目录移动 / 图片覆盖删除恢复**：#200 三用例（目录 rename 批量改写 + 互链恒等 + 一步撤销、目录跨深度 move 两通道、多文件同批不重复编辑）与 #201 两用例（图片覆盖保存→`?v=` 失效重载、删除→not-found→恢复→重显）本轮分片全 PASS；浏览器 `imageRefresh`（真实像素替换、代次守卫、删除可见态、阅读模式一致）PASS。日志指引：`.vscode-test/integration-dev-s*.log` 与 `logs/browser-202-final.log`。

### 本票新增人工待验项

1. **双窗口同工作区**：两个 VSCode 窗口打开同一工作区——两侧索引独立维护、后保存者的快照 CURRENT 胜出（另一侧本轮更新不进快照，由周期核验自愈）、清理操作不误删对方在途代际；反链两侧各自正确。
2. **跨根目录移动宿主操作**：真实鼠标把目录拖到另一工作区根下——引用者不改写、警告通知列未更新项（本机自动化因宿主崩溃不可达，CI Linux 通道执行）。
3. **大库体感**：万篇级真实库（或以 `test/perf/vaultIndexGen.mjs` 语料为工作区）——启动恢复后反链面板即开即用、编辑无感索引开销、完整重建进度与取消可用。
4. **大目录移动 will 时限**：数百文件目录在资源管理器 rename——改写等待观感（will 通道内完成，不弹额外等待 UI）；Remote SSH 下同场景另计（见下）。
5. **索引维护设置页回显复查**：排除模式修改→关闭重开设置页回显、恢复默认、清理与重建按钮状态随操作变化（自动化已有用例，观感归人工）。

### Remote SSH 环境受限待验清单（不以本机数据冒充远端通过）

本机无真实 Remote SSH 环境，以下全部**未实测**：

1. **存储落宿主侧**：`context.storageUri` 在 Remote SSH 下落远端宿主本地盘、索引分区不写入笔记目录（架构预期，需实测确认）。
2. **断连恢复**：SSH 断连期间图片转「暂不可访问」（不冒充删除）、索引条目标 stale 保留；重连并回到窗口后核验路径触发（焦点回归清单核对）且图片恢复显示。
3. **远端事件循环**：大库（10 万篇档）首建/恢复/批量更新期间扩展宿主事件循环响应——本地同步上限基准（`bench-202-recheck`）不适用于远程，生产 chunked 分批路径的远程实测归此项。
4. **图片 inaccessible 呈现**：真实断连下的 notfound（淡红底）/ unreachable（黄边）目视区分与恢复。
5. **远端大目录 will 时限**：目录移动的 fs 递归列举走远端 RPC（每层 readDirectory 一次往返），数百文件目录的 will 通道等待观感。
6. **watcher 端到端时延**：远端文件事件到达宿主的时延对「编辑停止约半秒更新反链」与图片半秒刷新初值的影响。

### 操作入口评估

本票为验证与文档收口（新增 1 个集成测试用例，非用户功能）：无新增用户可绑定操作；#201 的图片刷新自动行为评估记录已随合并入 `docs/specs/keybindings.md`。

## 反链面板形态改版与出链面板（验收反馈一轮，2026-09-29）

自动化覆盖：单测（backlinkGrouping/backlinkPanel/outlinkPanel/vaultIndexService/vaultIndexSnapshot 新增用例）+ 集成六用例（出链四态/绘制/三面板互斥、锚点跳转与断链不可点、反链新形态绘制含黄高亮 computed 证据、搜索/排序/折叠/更多上下文交互、设置页导航回归）。以下为人工待验（自动化不替代真实 IME、物理鼠标与视觉观感）：

1. **新面板观感**：反链面板分组卡片形态（组头/计数/白色卡片/卡片间距与圆角）与出链面板两行条目（图标对齐、路径悬挂缩进、约 85% 字号）对照参考图（`docs/design/backlinks-panel-reference.png` / `outlinks-panel-reference.png`）目视核对；侧栏两枚链环图标（反链左折返/出链右出箭头）与参考图 `links-panel-icons-reference.png` 的造型一致性及 16px 显示下的清晰度。
2. **搜索与排序手感**：搜索框展开/收起动画与下方元素下移的观感；输入过程中焦点不丢（连续键入）；排序菜单开合、勾选态与组序变化；折叠全部/展开、单组折叠的 chevron 旋转观感；更多上下文长短片段切换。
3. **锚点跳转**：出链条目点击带锚点链接（`[[笔记#标题]]`）落到目标标题；无锚点条目落文档顶；图片附件条目经系统预览器打开；断链条目点击无反应且视觉弱化明确。
4. **明暗主题高亮可读性**：反链卡片命中高亮黄底在 light（#ffec99）与 dark（30% 黄叠加）主题下的可读性——高亮内文字颜色不变、不加下划线，dark 主题不刺眼不糊字；高对比主题同验。
5. **设置页图标**：索引维护分页链环 glyph 在设置页侧栏导航与搜索分组中的观感及与其他分页图标的视觉一致性。


## #189–#191 代码块卡片批次：围栏对齐、head 按钮与折行开关（2026-09-28）

- 前置说明：同分支携带的主题配色批次（tok-\* 共享色板对齐 VSCode 明暗主题 + 函数暖黄）用户已于 2026-09-28 对明暗浏览器预览确认满意；真实宿主观感随本节一并复验。
- 自动化已证实：`codeCardChrome` 浏览器套件（真实 Chromium + 生产控制器 + 产物 CSS——围栏符号与代码文本列同 x 几何断言（2ch/3ch 两档列宽）、行号左缘距行左缘 8px（8+16 边距重分配，代码列零位移）、折叠钮收起/展开两态屏幕坐标恒定、悬停卡片代码区复制钮 computed opacity 0→1、折行钮与复制钮同口径未悬停 computed opacity 过渡归零（视觉即隐）/ 悬停卡片显现 1、头部标签区点击折叠且按钮不误触、两视图折行续行对齐文本列不入行号区、关闭折行后横向滚动与 sticky 行号几何、多块折行开关联动与恢复、Live 无折行钮）；单测（liveCodeCard 装饰契约含按块缩进注入、readingCodeCard 按钮序与回调、CSS 契约悬挂缩进/nowrap/行号 8+16/折行钮显隐与 -off filter 弱化、styleContract 类目快照）；契约检查器 8 项零失败（新公开入口 `vsidian-code-card-wrap` 登记 + 探针序号续号 + 指南产物再生）；全量单测与全量浏览器套件回归通过。
- 人工待验：
  1. **围栏真实对齐（#189）**：光标进代码块看编辑态 ``` 与代码文本列严格对齐；不同行数的块（个位、三位行号）各自对齐；设置中关闭卡内行号后围栏贴左缘与代码文本同列；代码正文与行号列位置与升级前一致；**行号数字离卡片左缘约 8px、与代码间距观感适中（2026-09-28 验收调整 8+16）**。
  2. **连续开合（#190）**：鼠标停在折叠钮上不动连续点击收起/展开，按钮不位移；悬停卡片**代码区**（非头部）复制钮**与折行钮**显现（渐显约 0.12s）、移出即隐（visibility 立即生效、视觉瞬时消失）；点击头部空白区（语言标签一带）切换折叠、点击复制/折行按钮不触发折叠；阅读视图同口径。
  3. **折行开关（#191）**：阅读视图进入卡片后点击折行钮（未悬停时隐藏，悬停显现），全文代码块（含跨片大围栏）同态切换；关闭后长行出横向滚动条、行号列与头部钉住不随滚动、关闭态图标弱化可辨；再点恢复折行；重开文档恢复默认折行；Live 卡片无此按钮。
  4. **续行窜行修复（#191）**：长代码行折行后，续行左缘与代码文本列对齐（实时预览与阅读两视图），不再压进行号区；行号关闭的块无变化。
 - 操作入口评估：「代码块折行开关」为纯指针操作（卡片 head 按钮），不提供快捷键入口、默认不绑定（评估记录见 [keybindings.md](keybindings.md)）。

## #183 统一右键菜单（Live 正文全域接管）（2026-09-28）

- 自动化已证实：内核纯函数契约（`test/unit/contextMenu.test.ts` 44 例——描述符表（id 唯一/组登记/图标 key 或徽标/内置最深两级/三簇齐全）、覆写层语义（后注册胜/隐藏不删/来源记录/cleanup 还原内置）、空组连同分隔线收起与置灰不收起、安全降级矩阵逐区域（表格/围栏/图形块：簇 1 新增两项置灰、簇 2 父子全灰、块链接亮、剪贴板亮；空行接管块链接隐藏；有选区剪切/复制亮）、命中判定迁移（contextMenuBlockTargetAt 断言语义不变）、定位与子菜单翻转矩阵（submenuSide：右放得下向右/右缘放不下翻左/两侧都放不下取空间大侧）、提示列派生（剪贴板固定 + 注册表派生 + 未绑定不占位））；DOM 装配契约（`test/unit/contextMenuDom.test.ts` 16 例——role=menu/menuitem/menuitemcheckbox、组间分组线、图标/徽标/勾选/提示/danger 槽位、子菜单 aria 与点击展开兜底、类名参数化产出大纲既有类名、jsdom 无布局安全退化）；面板交互契约（`test/unit/contextMenuPanel.test.ts` 28 例——全域接管（空行弹菜单、头区不接管）、降级矩阵 DOM 态、三簇顶级命令序列与两条分组线、剪贴板四项（copy 零写回/cut 单笔删除/paste 桥往返与陈旧 reqId 丢弃/selectAll 纯选区）、块链接全部迁移用例（标题链接字面文本/自动补写/既有 id 双形态/表格围栏整块/查重/锚点防御/快捷键与命令回流）；frontmatter 光标引导口径（两端都在头区才引导；全选与跨头区选区放行——`frontmatterInteraction.test.ts` 修订）；协议（clipboard.read/result 校验、contextMenu.test.* 钩子、block.test.* 退役）；浏览器套件 `contextMenu` 12 场景（真实右键：绘制/三簇/分组线/取词、提示列右对齐小字、图标留空降级与 H1 徽标、子菜单 hover 展开 + 视口右缘装配期左翻不溢出、空行接管头区不接管、表格 grid/代码卡片/mermaid 上逐区降级、剪贴板四项真实点击含桥读往返、块链接迁移场景、Ctrl+Shift+C/Esc/可聚焦）；集成 2 用例（绘制层断言落 view.state.paint.contextMenu（elementFromPoint 命中 + 分组线计数 + 降级 disabledCount）、剪贴板四项真实宿主剪贴板端到端（copy 成品对拍/cut 单笔写回/paste 插入/selectAll 零写回）、块链接迁移用例含 undo 实测与头区零写回）；样式契约 `context-menu` 条目登记（12 类名）、`outline-menu` 条目补翻转说明、`block-menu` 条目移除（类名从未随任何发布版存在——v0.5.0 tag 零命中）、chromeContract 动态态豁免表登记、`check:stylecontract` 八项零失败。
- 人工待验：
  1. **全域接管观感**：物理鼠标右键空行、普通文本、表格单元格、围栏代码内、图形块上均弹统一菜单（不再是浏览器原生菜单）；frontmatter 成型卡片区与阅读模式仍弹原生菜单。
  2. **菜单观感**：三簇两条分组线、明暗主题观感与 VSCode 菜单同族；菜单项 hover 与键盘 Tab+Enter 可用；子菜单悬停展开、父项点击也展开；Esc 与外点关闭。
  3. **提示列不抢戏**：剪切/复制/粘贴/全选显示 Ctrl+X/C/V/A、加粗显示 Ctrl+B（或用户改绑后的键位）——小字弱化右对齐，不与菜单项文字抢视觉；未绑定项无提示占位。
  4. **图标位（#184 已接入，取代本条旧态）**：~~图标位资产未接入——菜单项图标位应留空~~——#184 起 26 枚接线图标上线（观感待验见 #184 节）；备用 4 key（纯文本粘贴/媒体/脚注/标注）资产在场但菜单不引用属正常记账。
  5. **剪贴板四项**：菜单剪切/复制/粘贴/全选与 Ctrl+X/C/V/A 行为一致（剪切可撤销一步、粘贴经宿主剪贴板、全选含 frontmatter 的全文选区——头区引导不再误弹回）。
  6. **大纲右置子菜单翻转**：大纲面板拖到窗口右缘，条目右键菜单的级联子菜单（复制/调整层级）应翻到左侧展开、不溢出屏幕（既存缺陷修复验收线）。
  7. **降级矩阵观感**：表格单元格/围栏内右键——「新增链接」两项与「文本格式/段落设置/插入」整簇置灰（可发现性保留），「复制块链接」与剪贴板仍可用。
  8. **IME 组词期右键**：中文候选组合进行中右键不误触发编辑命令（菜单命令在组合结束后才执行）。
  9. **级联菜单与低窗口滚动**：在 VSCode 中悬停「插入 → Callout」，二、三级菜单应完整展开，不带横向滚动条。压低窗口后用滚轮移到「自定义…」，确认仍可点击。
- 已知边界：段落设置勾选与图标资产两表同步已随 #184 交付（见下节——勾选按当前行结构点亮、26 枚接线图标上线）；表格/图形块专属差异化菜单项不做（规格非目标）；运行期注册项带 handler 即由分派器执行（覆写语义「可换执行体」），无 handler 且不在内置白名单的命令 console.warn 告警（非静默）。
- 操作入口评估：剪贴板四项沿用 CM6 既有默认绑定（Ctrl+X/C/V/A），不新增 vsidian 键位注册表条目（菜单提示列对这四项显示固定提示，其余项派生自键位注册表）；评估记录见 `docs/specs/context-menu.md`。

## #184 统一右键菜单内容接线（图标 + 段落设置勾选 + 命令分派）（2026-09-28）

- 自动化已证实：图标两表同步契约（`test/unit/contextMenu.test.ts`——每个描述符 iconKey 都有明暗两套 SVG 资产文件、26 枚计数（16 复用 + 10 新生成）、备用 4 key 不被任何描述符引用、main.css 明暗两套 `[data-icon]` 接线规则逐 key 存在）；段落设置勾选（单测勾选矩阵 11 场景 × 11 子项：普通段→正文✓、H1/H2→对应标题✓、任务行→任务列表✓（与无序互斥）、引用行→引用✓、引用内列表双勾、空行全不点亮；行结构形态学 menuLineStructureOf 伪标记/裸标记/双层引用口径）；面板 DOM 用例（aria-checked 与 ✓ 槽、role=menuitemcheckbox、围栏内 `# 行` 中性态不点亮、空行不点亮）；命令分派契约（每个内置叶命令 ∈ formatOperations id ∪ runContextMenuCommand 显式分支集——「插入▸表格」走快速操作条建表同源入口 runCreateTable 已有行为用例，核查确认 #183 已全量覆盖、本票零新增分支）；浏览器 15 场景（新增：图标接线——26 枚 mask 有资产 url、route 统计明暗各 26 次真实网络加载、textFormat/paste 像素级真实绘制；暗色主题 body.vscode-dark 全量切换 dark 资产；段落设置勾选——真实右键标题行/任务行/普通段 + hover 展开子菜单对拍 aria-checked 与 menuitemcheckbox）；既有缺陷修复（init 换文档为异长文本时 mermaid 围栏表 mapPos 坍缩产生倒挂伪 span，消费侧对空行发射零宽 Decoration.replace 抛 RangeError——liveMermaid.rebuildFences 映射保留过滤丢弃，单测双向钉住；由本票浏览器场景换文档装载暴露，生产触发面为 webview 重装载路径）。
- 人工待验：
  1. **物理鼠标开合观感**：右键开菜单、移入子菜单、点击执行、Esc/外点关闭的整链手感（顺滑无闪烁、无原生菜单瞬间闪现）。
  2. **图标观感与明暗**：亮暗主题各开一次菜单——26 枚图标 16px 尺寸下单色线稿可读、颜色跟随前景主题（亮主题深灰、暗主题浅灰），无缺图标空位（备用项不出现属正常）。
  3. **18px 图标并排辨认**：重点核对「文本格式」（斜置笔刷）与文本格式子菜单内「高亮」（记号笔）并排时可区分、不混淆；「剪切/复制/粘贴/全选」四枚语义一眼可辨。
  4. **段落设置勾选态**：分别在标题行（对应 H 档✓）、任务行（任务列表✓、无序列表不✓）、普通段落（正文✓）、引用行（引用✓）右键核对子菜单勾选与当前行结构一致；表格/围栏内右键时段落设置整簇置灰且无勾选点亮。
  5. **插入▸表格**：普通段落右键「插入▸表格」与快速操作条建表按钮行为一致（光标处插入表格、可撤销一步）。
  6. **提示列小字不抢戏**：剪切 Ctrl+X 等提示列小字弱化右对齐，视觉不与菜单项文字竞争。
  7. **大纲右置子菜单翻转**：大纲面板拖到窗口右缘，条目右键子菜单（复制/调整层级）翻左展开不出屏。
  8. **IME 组词期右键**：中文候选组合进行中右键不误触发编辑命令。
  9. **剪贴板四项端到端**：菜单剪切（可撤销一步）、复制（零写回）、粘贴（宿主剪贴板真实内容、跨应用粘贴入）、全选（含 frontmatter 全文选区）与 Ctrl+X/C/V/A 行为一致。
- 已知边界：表格/图形块专属差异化菜单项与「以纯文本形式粘贴」不做（规格非目标）；备用图标（pastePlain/media/footnote/callout）在 key 表登记资产在场但菜单不引用；运行期注册项带 handler 即由分派器执行（覆写语义「可换执行体」），无 handler 且不在内置白名单的命令 console.warn 告警（非静默）；剪切经桥写无回执协议——宿主写入失败仅控制台记日志（选区删除已先行，文档可 Ctrl+Z 恢复；规格已知边界）。
- 操作入口评估：本票零新增键位（段落设置/插入子项命令复用既有 formatOperations 键位注册表条目；提示列自动派生）；「插入▸表格」与快速操作条建表同源入口，无独立键位诉求。

### 统一右键菜单批次 review 修复轮（2026-09-28，review-loops high 首轮）

三视角只读审查（需求/局部正确性、调用链/兼容、安全/运行风险）后的修复落地，自动化随修复同步补齐：

- **还焦对称（P2）**：两菜单关闭还焦由硬编码编辑器改为 prevFocus 记录-返还（照 frontmatterPopover 先例）——大纲搜索框/查找面板输入中途右键再 Esc 不再丢焦点；面板单测补还焦去向断言。
- **剪贴板写诊断面（P2）**：宿主三个写端口失败补 catch 记日志；剪切无回执协议的残余风险落规格已知边界（选区删除不等回执，失败可 Ctrl+Z 恢复）。
- **内核修正**：覆写入还原栈（register→override→cleanup 交错不清覆写，交错序列单测钉住）；环嵌套注册拒绝（防装配栈溢出）；运行期条目提示列派生；短分隔行表格（`|-|-|`，GFM 单连字符）区域判定对齐 tableCells 口径（降级矩阵补盲）。
- **链路修正**：`clipboard.write` text 变体按文档权威行尾归一（#81 同 codeblock.copy，含大纲复制路径；CRLF 会话单测钉住）；粘贴读失败 webview 记告警；menuClick 测试钩子选择器拼接 CSS.escape。
- **观感兜底**：子菜单补 `max-width` 钳制（极窄视口两侧都放不下时至少不裁切）；提示列 `opacity < 1` 入浏览器断言（用户要求的「浅一点」此前无防回归保护）。
- **清理**：chromeContract 豁免表移除 `block-menu` 悬空条目（契约条目已更名 `context-menu`，原注释指向已删除的 blockMenu 浏览器套件）。

二轮独立复核（同日）：13 项修复逐项验证通过（实现与声明一致、断言可证非恒真、回归扫描零新增问题）；复核另报一项防护面缺口——**override 换 children 可绕过 register 侧环防护**，已补同口径检测与用例（覆写拒绝时注册表与还原栈均不留痕）；栈式 LWW 卸载顺序（已卸载方可经后注册者的 cleanup 短暂复活）与提示派生不追溯 override 子级 command 两处既有取舍落规格已知边界披露。

### 统一右键菜单验收反馈二轮（2026-09-29，子菜单分组 + 焦点圈）

- **段落设置子菜单分子类组**：`正文 + 标题 1–6`｜`列表`｜`引用` 三组，组边界落分隔线（与顶级三簇同观感）；机制通用——任意子菜单按描述符 `group` 字段分组（内核组聚排 + DOM 组边界分隔线，空组自然收敛），当前仅段落设置消费。自动化：内核分组序与乱序注册聚排单测、DOM 组边界分隔线（跨组两线/单组零线）、面板段落子菜单两条线且顶级三簇口径不变（`:scope >` 限定）、浏览器段落场景两条分组线 computed 非零厚度。
- **菜单容器焦点圈修复**：容器（tabindex=-1 程序聚焦）在键盘焦点转移后偶发被宿主 focusBorder 黄圈包裹——`:focus { outline: none }` 覆盖两类菜单容器；键盘可达性不受影响（菜单项按钮焦点态保留）。浏览器断言 `outlineStyle === 'none'`。集成/浏览器探针的 separatorCount 口径同步限定顶级直接子级（子菜单分组线不计入三簇两条的口径）。
- 人工待验：
  1. **段落设置分组观感**：普通段右键「段落设置▸」子菜单——正文+H1–H6 一组、列表三项一组、引用一组，两条分隔线；勾选态不受分组影响（按行结构点亮）。
  2. **焦点圈不再出现**：编辑器中先用方向键移动光标（键盘焦点态）再右键打开菜单——菜单容器不应出现黄色焦点圈；键盘方向键导航菜单项时按钮焦点反馈仍在。

### 独立成行图片布局修复（2026-09-29，live SVG 塌缩）

实时预览中整行仅含一张图片、且图源为无固有尺寸的 SVG（mermaid 导出形态：`width="100%"`、无 height、仅 viewBox）时，此前渲染为静默空白行——img 实际加载成功（槽位 loaded 态），inline-block shrink-to-fit 布局把它解析成 0×0，故无任何报错；阅读侧块级流布局正常。修复（分支 `fix/live-svg-image-collapse`，独立树）：装饰构建时按行判定「独立成行」（行内图片区间之外文本全空白即成立，树驱动与宽松路径同口径；列表前缀、混排文字、同行多图均不成立），成立时 live widget 槽位取块级布局（公开样式契约新条目 `image-solo-block`，类 `vsidian-image-block` 叠加于 `vsidian-image`），铺满正文列（受可读行宽设置与 CSS 片段约束，与阅读侧同口径）；有固有尺寸的图源块级下仍按自然宽度呈现。

验证（TDD 先红后绿）：新增浏览器套件 liveImageLayout（真实 Chromium + 生产控制器 + 产物 CSS——独行 viewBox-only SVG 修复前实测 0×0、修复后铺满列宽；固有尺寸 240×120 不拉伸；限宽档 600 随列联动；阅读侧非回归；行内混排保持 inline 形态）与单元 4 例（独立成行判定矩阵 + widget 形态 eq）；全量 3443 项 Vitest 单测（161 文件）、契约检查器 8 项零失败（新条目中英双语登记、指南产物再生、类目计数快照与英文覆盖计数钉住同步）、编译与类型检查通过。已知边界：与文字混排同一行的 viewBox-only SVG 仍为行内形态（可能仍不可见），已记录于契约条目与 CHANGELOG。

人工待验：
1. **用户原始文档复验**：`2026-08 NCTIEDA Semitronix` 工程 `docs/Agent 与系统预研/MCP 设计/MCP 概要设计 HLD.md` L441 `![案例主流程](<../架构图/mermaid/svg/mcp-case-lifecycle.svg>)`——实时预览应显示架构图（铺满正文列），阅读模式不回归。
2. **限宽联动观感**：设置页可读行宽调至 600px 等档位时独行 SVG 随列限宽，0（铺满）档铺满可用宽度。
3. **混排边界确认**：与文字混排同一行的 SVG 维持行内形态属已知边界（此类图源行内仍可能不可见；如需支持另行开票）。

## #208 工具栏刷新按钮（2026-09-29）

- 自动化已证实：协议契约（`test/unit/protocol.test.ts`——refresh.request / refresh.invalidated 校验矩阵、refresh.test.click 钩子与 imageProbe 形态校验）；宿主失效通道（`documentSession.test.ts` / `linkTarget.test.ts`——资源代次自增、imageCache 清空、会话守卫、`?v=` 换戳形态（代次 ≥1 追加、0 不戳））；webview 失效链（`imageResource.test.ts` 全量重挂的重发/去重/迟到丢弃/直连重应用、`mermaidRender.test.ts` 注入失败终态重置、`refreshInvalidation.test.ts` 面板级接线与 reqId 配对）；按钮契约（`toolbarRefresh.test.ts` 按钮存在/原生 button/图标/tooltip 换包重刷/点击出站与 reqId 自增/mousedown 防抢焦点/陈旧回执丢弃与新回执生效；`toolbarViewToggle.test.ts` 五按钮 DOM 序；`sidebarLayoutCssContract.test.ts` 推右规则迁移）；快捷键注册（`keybindingUiCommands.test.ts` ui.command 出站与按钮同序列 reqId 续接，注册表-清单一致性由既有测试自动覆盖）；样式契约 `toolbar-refresh` 条目与界面域探针（`check:stylecontract` 八项零失败、零豁免）；浏览器 `viewToggle` 套件（真实五按钮序与右端组几何——刷新按钮位于工具栏中点右侧、与双态切换以工具栏 gap 紧邻）；集成 #208 用例（真实 1.86.2 宿主：含本地图片文档装载后**外部替换磁盘同名图片**（1x1 透明 → 2x2 红），**真实点击顶栏刷新按钮**断言图片 URI 换 `?v=1`、src 实际更新、naturalWidth 1→2（浏览器实际解码新代次地址字节——HTTP 缓存击穿实证）、宿主资源代次 1、光标与视图模式保持、文档与磁盘零写回、二次刷新代次与戳续接 `?v=2`）。全量回归：`npm run test:unit` 全绿（vitest 3464 例 + node --test 启动器契约 103 项）；`npm run test:browser` 33 脚本全过（报告 `out/test/browser-runs/run-*/`）；`VSIDIAN_ITEST_SHARDS=4` 分片集成 193 用例全绿（逐片报告 `.vscode-test/integration-dev-s<片号>.log`）。首轮分片 #69/#141 两例环境偶发（并行宿主共享系统剪贴板竞态与 1.86.2 globalStorage 迟到回翻，既有记录），定向复跑与第二轮全量均通过，非本批引入。
- code-review 修复批次补充（2026-09-29）：刷新瞬间在途解析的旧代次 URI 不得写回缓存（`documentSession.test.ts` 在途回调晚于 invalidate 的代次校验用例）；已降级（error 态）Mermaid 容器随刷新立即重画、正常渲染容器不动（`mermaidRender.test.ts` / `refreshInvalidation.test.ts`）；集成用例补**刷新前后滚动位置保持**断言（fixture 垫高为可滚动文档，`liveScrollTopPx` 前后一致 ±2px，与光标/模式/零写回同场）。
- 人工待验：
  1. **位置与图标观感**：编辑器顶栏右端组从右到左为「侧栏、双态切换、刷新」，刷新按钮为循环箭头图标——位置、尺寸与既有顶栏按钮族观感一致（明暗两主题分别看）；左侧组（设置、快速操作）与右端组之间的弹性空隙正常（推右规则已自双态切换迁移到刷新按钮）。
  2. **同名图片外部替换后的真实刷新**：文档引用本地图片，用外部工具（如画图另存覆盖）替换磁盘上的同名文件——编辑器仍显示旧图；点刷新按钮后立即显示新图（视口内图片短暂闪动属预期）；再替换再刷新可重复。Live 与阅读两模式分别操作一遍。
  3. **状态保持体感**：在文档中部放置光标并做一段选区、滚到中部、开启查找会话后点刷新——光标与选区原样、滚动位置不跳、视图模式不变、查找会话仍在；Ctrl+Z 无可撤销项（文件不 dirty）。快捷键入口触发（绑定后）与按钮同行为。
  4. **Mermaid 注入失败后刷新恢复（如可复现）**：制造 Mermaid 资源加载失败（图表降级为错误提示、终态不再重试）后点刷新——恢复重新注入并渲染；无法稳定复现资源失败时可跳过本项，仅确认正常图表刷新后仍正常渲染。
  5. **快捷键绑定**：设置页「快捷键」分页为「刷新嵌入资源」绑定一组键——Live 与阅读双模式触发同款刷新；清空绑定后不因重启恢复。
- 已知边界：刷新清理范围为图片资源链（宿主 imageCache、webview 条目、URI 全局代次换戳）与 Mermaid 注入失败终态（含已降级容器的立即重画）；KaTeX/语法高亮等以源码为键的缓存不清（源码未变不过期）；HTTPS 直连图源不经宿主通道，不在刷新范围（遵循浏览器自身缓存行为）；磁盘变更**自动**监听属 #201（未合并），本按钮是当前唯一的手动刷新入口。
- 边界记录（code-review 落档，2026-09-29）：
  1. **多面板（拆分视图）只刷点击面板**：同一文档开多个 Vsidian 面板（编辑器拆分）时，刷新仅作用于点击按钮（或触发快捷键）的那个面板——访谈决策「仅当前文档面板」取窄义，失效通道按面板会话实例隔离，其余面板的图片与缓存不动（其后续自行解析时代次取全局值）。如需「一次刷新、全面板联动」属新决策，另行开票。
  2. **滚动/查找保持的自动化覆盖**：Live 侧滚动位置保持已入集成用例（刷新前后 `liveScrollTopPx` 一致断言，fixture 已垫高为可滚动文档）；阅读侧滚动与查找会话保持未建自动化断言（阅读滚动观测虽已有 `readingScrollTopPx` 面，但刷新用例固定在 live 模式，再扩阅读态用例收益有限），由人工验收项 3 覆盖。
- 操作入口评估：「刷新嵌入资源」为可绑定操作（`onegayi.vsidian.editor.refresh`，双模式生效、默认未绑定、只读视图操作），工具栏按钮、命令面板命令与快捷键共用同一实现；评估记录见 `docs/specs/keybindings.md`。

## 悬停文档预览一期首条闭环（#218，2026-09-30）

- 交付范围：父文档 **Reading** 视图中悬停指向 Markdown 的双链，浮层（默认宽 480px / 最大高 400px）以只读 Reading 内容显示目标**全文**；移入保活可滚动、离开联合域延迟关闭、Esc 关闭、四边翻转与视口钳制、迟到回包不重开、悬停零抢焦点、任务/属性零写回、父/目标文档零 dirty、错误分态就地 i18n 呈现（缺失/越界/不支持/无工作区/读取失败）。带标题/块锚点的双链同样显示全文（章节/块范围属 #219）；浮层内图片按现有能力经父面板资源通道装载（以 B 文档为来源的解析强化属 #220）；浮层内链接暂不可点击跳转（#220 随来源解析一并接入）。
- 自动化记录（2026-09-30，工作树 `codex/hover-preview-embed`）：新增单测 5 文件（协议校验 / hoverDocAccess 身份版本错误分态 / 几何四边翻转 / jsdom 生命周期 / CSS 契约，TDD 先红后绿）；浏览器 `hoverPreview` 7 场景（真实指针开闭时序与请求身份、绘制层可见（实底 + elementFromPoint 命中 + 标题文本）、保活滚动、Esc 与迟到回包守卫、错误文案与语言包同源、零 edit.request、小视口贴底翻上方与宽度收缩）；集成「悬停预览」用例（真实宿主：悬停读取目标全文、双零 dirty、零 applyEdit、错误分态、迟到回包丢弃、切模式释放）。
- 人工待验：
  1. **真实鼠标悬停手感**：Reading 视图悬停双链约 0.3s 后浮层出现；指针扫过链接不误开；移入浮层可停留滚动、移出链接与浮层后约 0.35s 关闭；Esc 立即关闭；父文档滚动时浮层即时消失。
  2. **观感**：浮层 480px 宽、内容超过 400px 高时内部滚动；窗口边缘（贴底/贴右/小窗口）翻转与收缩观感；明暗两主题下实底、边框与投影可辨识；loading 与错误文案呈现。
  3. **零误写体感**：悬停/滚动浮层内含任务列表的目标文档后，父文档与目标文档标签页均无 dirty 圆点，Ctrl+Z 无可撤销项。
  4. **错误分态**：悬停指向不存在笔记、越出工作区根、非 Markdown 目标（如 `[[图.png]]`）与图片扩展名目标——浮层就地呈现对应提示，无宿主通知弹窗。
- 已知边界（一期首票）：Live 视图与反链/出链面板入口、Ctrl+悬停与直接悬停设置项、「预览当前链接」键盘命令均属 #221（本票未装配，Live 悬停无反应属预期）；章节/块局部范围与普通链接目标属 #219；浮层内图片以父文档身份解析（跨目录目标的相对图片可能显示为错误态占位）与浮层内链接点击属 #220；目标文档后续变更的自动刷新与版本订阅属 #224（重开浮层重新读取始终拿到最新内容）。

## 悬停局部预览——标题章节、块引用与普通链接（#219，2026-09-30）

- 交付范围：Reading 悬停入口从「双链全文」扩展到**局部范围**——`[[笔记#标题]]` 显示该标题章节（标题行起、止于下一个同级或更高级标题前，含更深层子标题；同名取首沿用跳转口径）；`[[笔记#^块id]]` 显示完整块（列表/表格/围栏多行块整取，不截首行；复用既有块 id 双形态与归属逻辑）；`[text](relative.md)` / `[text](note.md#锚)` 普通本地 Markdown 链接接入全文/章节/块预览（`#^id` 为块引用，与跳转链路同口径）；`[text](#锚)` 页内锚点以**来源文档**为目标（页内锚点不跨文档）；目标文件在但标题/块 id 不存在 → 就地 anchor-missing 提示（含锚点原文，不以全文替代）；外部网页（http/https 等带 scheme 与协议相对地址）webview 侧预滤不开浮层。结果携带语义范围选择器（scope：full/heading/block）+ LF UTF-16 源范围（CRLF 目标经宿主 LF 化）；全文随范围一起返回，范围选取在 webview 切块后按块区间求交过滤（保留全文解析上下文，不丢章节外引用式链接定义）。
- 与跳转语义的隔离：跳转定位函数（findHeadingOffset/findBlockOffset——标题行/块首行落点）契约不变，新增完整范围函数（findHeadingSectionRange/findBlockRange）共享匹配口径（同名取首、围栏跳过、规范化）但互不替代；块扫描核心提炼 locateBlockAnchor 两函数共用，既有跳转回归（单测 47 项 + 集成 8 用例）全绿把关。
- 自动化记录（2026-09-30，工作树 `codex/hover-preview-embed`）：单测新增 26 用例（wikilinkTarget 章节/块范围 20、hoverDocAccess 局部/mdlink 矩阵、hoverProtocol scope/linkHref 校验、hoverPopup 范围过滤与普通链接、readingVirtualView range 过滤 5；CRLF、中文空格路径 percent-decode、重复标题取首、无效锚点、块多行完整取矩阵）；浏览器 `hoverPreview` 扩至 13 场景（章节双链章节内块渲染与章节外过滤、块引用多行块整取、普通链接 linkHref 载荷与 DOM href 保真、链接章节锚点、外站预滤零浮层零请求、锚点缺失文案语言包同源）；集成「悬停预览：局部范围与普通链接」用例（真实宿主：章节/块 scope 与块数收窄、CRLF+中文空格路径目标、页内锚点、失效锚点文案、外站预滤、双零 dirty、零 applyEdit）；跳转回归红线（双链 6 用例 + 普通链接 2 用例 + live 链接单击）全绿。
- 全量验证记录（2026-09-30）：`compile` 通过；`test:unit` 191 文件 3967 项全绿；`test:browser` 37 套件全过（hoverPreview 13 场景）；`check:stylecontract` 八项零失败。集成 4 分片全量中 5 个**剪贴板对拍**用例（#69 大纲复制、#183 右键菜单剪贴板四项/块链接、#79/#84 代码块复制）失败——经基线复核（81fd5cf 上同样 5 用例全失败）与系统通道验证（`clip.exe` 报 `Access is denied`、PowerShell `Set-Clipboard` 失败）确认为本机剪贴板被某进程独占锁死的环境故障，**非本票回归**；悬停与跳转相关的全部集成用例不受影响（定向 12 用例全绿）。剪贴板解锁后可用 `VSIDIAN_TEST_CASES="大纲复制五项,块链接两项,统一右键菜单：全域接管,live 代码块卡片：呈现态,阅读模式代码块卡片" npm run test:integration` 复跑验证。
- 人工待验：
  1. **章节预览观感**：悬停 `[[笔记#标题]]` 显示的章节内容是否完整（含子标题与列表/表格）、是否不含下一章节内容；重复标题笔记取首个同名章节是否符合预期。
  2. **块预览多行完整**：列表块（含项内多行）、表格块、围栏代码块的悬停预览是否整块显示（不被截成首行）。
  3. **普通链接体验**：带空格/中文路径的相对链接、`#^块id` 链接、页内锚点链接的悬停预览；外站链接悬停无反应。
  4. **锚点缺失提示**：悬停指向不存在的标题/块 id 时浮层就地提示含锚点原文（不以全文替代）。
- 已知边界：Live 悬停入口与设置项属 #221（Live 悬停无反应属预期）；浮层内图片仍以父文档身份解析、浮层内链接仍不可点击（#220）；目标变更自动刷新属 #224；章节边界以 ATX 标题行判定（setext 标题不作为章节边界，与跳转定位同口径）；`![[…]]` 嵌入仍不经悬停（#222）；普通链接的 `#锚点` 仅支持标题与 `^块id` 形态（与跳转链路一致）。

## 悬停引用 Reading 内容——来源资源、笔记属性与主题片段（#220，2026-09-30）

- 交付范围：悬停浮层内 **B 文档内容以 B 为来源解析与呈现**——① 来源资源：B 内图片经 `image.request` 附 `sourceDocUri`（B 的 fsPath）走宿主同一 `classifyImageTarget` 白名单与 `asWebviewUri` 机制（按 B 目录解析；https 直连图源不经宿主；B 管理器随浮层实例创建/释放，无残留订阅）；Mermaid/公式/代码高亮沿用现有阅读能力（代码块取朴素高亮形态——token span 注入、卡片工具条不进浮层）。② 浮层内链接可点击：B 内双链/普通链接/外链经既有 `wikilink.activate` / `link.activate` 通道（附 `sourceDocUri`，宿主按 B 目录解析、页内锚点目标即 B、外链走既有分类外开），点击即跳转并关闭浮层；浮层不在阅读容器委托域内，悬停不叠加新浮层。③ 笔记属性区（仅全文引用）：默认折叠、标题整行是悬停热区（hover / 按钮 focus-visible 显示切换按钮，非悬停自动展开）、点击按钮切换、本次打开内保留展开状态（同实例内容重放 = 刷新不重置）、重新打开恢复折叠；降级 frontmatter 合成同构标题栏并保留转义源码原文；无 frontmatter 或章节/块引用不显示属性区；无任何属性编辑/任务勾选写回入口。④ 主题与片段：浮层自本票起挂 **#app 内**（此前挂 body）——#app 主题变量与 `#app .vsidian-view-reading …` 正文样式、已启用 CSS 片段（别名桥类名）随之天然命中，不为浮层复制第二套主题环境；引用专属样式入口为公开类名族 `vsidian-hover-fm` / `-toggle` / `-collapsed`（样式契约 `hover-preview` 类目新条目 `hover-fm-section`）。
- 顺手修复（#218 遗留缺陷，本票浏览器场景暴露）：`position()` 此前把**加载期实测高度**（约 55px）当期望高度传给几何计划，inline `maxHeight` 被冻结——内容装载后 `offsetHeight` 又被自身 maxHeight 钳住，重定位永远读到冻结值，浮层在内容装载后塌缩成 loading 态高度（既有 13 场景只断言高度上限，未暴露）。修复为按几何模块的 400 上限常量规划（内容更矮时 max-height 不抬高度、自然高度不受影响；翻转决策取最坏情况，内容长高不再跳变）。
- 宿主来源守卫（信任边界）：`sourceDocUri` 须为该面板**实际送达过 hover.result 成功回包**的目标 fsPath（会话在成功回包时记录 `hoverSourceFsPath`，一次一浮层单值即够）——不匹配即静默丢弃，不回落到面板自身文档解析（B 内链接按 A 目录解析是错误语义）；来源化图片解析不进会话缓存/在途去重表（键为裸 src 跨来源会串台；浮层短生命周期，跨开缓存属 #224）。
- 自动化记录（2026-09-30，工作树 `codex/hover-preview-embed`，TDD 先红后绿）：单测——协议校验扩 sourceDocUri 与 view.state 探针（fm 三态/imageSrcs）矩阵（hoverProtocol）、会话来源记录/守卫/来源化解析路由与链接透传 6 用例（documentSession）、浮层 B 身份资源/链接点击/属性区状态机/代码高亮/失效路由 14 用例（hoverPopup）、属性区 CSS 契约 6 组（hoverPopupCssContract，热区/按钮透明与指针/悬停与 focus-visible 显示/收起隐藏/chevron 旋转）；浏览器 `hoverPreview` 扩至 **19 场景**（B 相对图片 sourceDocUri 载荷与解析结果应用、浮层内双链/普通链接点击跳转与零写回、属性区默认折叠/热区显示按钮/点击展开/代码朴素高亮、键盘模态聚焦 focus-visible 显示与 Enter/Space 切换、刷新保留与重开复位、明暗主题浮层实底与属性区标题行随主题取色）；集成「悬停预览：来源资源与笔记属性」用例（真实宿主：子目录目标的相对图片按 B 目录解析——res.png 只存在于该子目录，按根/A 目录解析必 not-found、属性区默认折叠探针、浮层点击同款 wikilink.activate 注入按 B 目录解析打开子目录内目标、双零 dirty、零 applyEdit）。
- 全量验证记录（2026-09-30）：`compile` 通过；`test:unit` 191 文件 3998 项全绿；`test:browser` 全量与 `hoverPreview` 19 场景通过（报告 `out/test/browser-runs/run-*/`）；`check:stylecontract` 八项零失败（143 条目：hover-preview 类目 2 条，英文覆盖与类目计数快照同步）；集成定向「悬停」4 用例全绿（#218/#219 既有用例不受影响）。
- 人工待验：
  1. **B 来源资源观感**：父文档悬停指向**子目录**笔记（其内有相对图片）——浮层内图片应正常显示（按目标目录解析）；目标内 Mermaid 图表渲染正常、公式正常；关闭浮层后无异常（资源释放无残留）。
  2. **浮层内链接跳转**：浮层内点击双链/普通链接/外链——分别打开目标笔记（锚点定位沿用既有行为）/外开浏览器；浮层随之关闭；浮层内链接悬停**不**再叠加新浮层。
  3. **属性区交互手感**：悬停带 frontmatter 的笔记全文——默认只见标题行；悬停标题行出现展开按钮，点击展开属性行、再点收起；键盘（Tab 后）聚焦按钮时按钮可见、Enter/Space 可切换；滚动浮层离开属性区再回来展开状态保持；关闭重开恢复折叠。章节/块引用与无 frontmatter 笔记无属性区。
  4. **主题一致性**：明暗主题与已启用 CSS 片段下，浮层内标题/代码块/表格/属性区观感与主阅读视图一致（浮层挂 #app 后同源取色）。
  5. **浮层高度修复确认**：长内容目标的浮层应为约 400px 高内部滚动（不再塌缩成一小条）。
- 已知边界：目标文档后续变更的**自动**刷新与版本订阅属 #224（当前刷新载体为同实例结果重放——属性展开状态已按「刷新不重置」结构化保持，#224 接推送后同一入口）；B 图片的**文件变化自动失效**未接入（宿主失效反查按裸 src 键登记、跨来源会串台，来源化路径不进登记——手动刷新按钮的失效通道已接：`refresh.invalidated` 路由到 B 管理器全量重挂）；鼠标打开的浮层上纯 Tab 从头遍历会先走过父文档链接并触发「父容器滚动即关闭」规则（键盘直达浮层内部属 #221 键盘打开路径——键盘打开即焦点进入浮层）；浮层内代码块为朴素高亮形态（无复制/折叠/折行按钮——复制按钮的会话语义与全局折行联动属主视图行为，如需浮层内卡片工具条另行开票）；Live 悬停入口与设置项属 #221。

## Reading 正文嵌入——引用卡片、一层展开与索引闭环（#222，2026-09-30）

- 交付范围：父文档 Reading 正文流中**独占一行的 `![[…]]`** 升级为引用卡片——左侧引用块样式边条、顶部文件名（成功后为目标根内相对路径）、右上角打开入口（沿用 Vsidian 既有打开行为，按父文档目录解析，不改写引用原文）。内容经悬停文档访问通道（`hover.request`/`hover.result` 复用）装载目标的只读 Reading 视图（全文/标题章节/块，目标语法与双链同源）。短内容自然高度、长内容内部滚动（默认限高 480px，设置页 `embed.maxHeight` 可调并热更）；任务 checkbox 禁用、属性区默认折叠（#220 状态机同款，嵌入实例独立状态）；卡片域点击/悬停不冒泡父容器委托（B 内链接按 B 目录解析是唯一语义，不在嵌入内容上叠加悬停浮层）。**一层展开**：嵌入内容内的独占行嵌入不递归装载，渲染为可点击占位引用行（按直接来源文档身份 `sourceDocUri` 打开）。**虚拟化**：嵌入块是父文档虚拟化的普通块——视口滚离回收（B 内容 DOM 与资源管理器释放）、滚回重挂（fm 展开与滚动位置恢复、装载缓存零重发）；**卡片内部为全量渲染**（嵌套虚拟化的滚动链路在卡片内断裂——滚动区是外层 `.vsidian-embed-card-scroll` 非视图容器，「不常驻所有目标全文 DOM」由卡片级回收承担）。**索引/rename 闭环**：嵌入边（`kind='embed'`）进出链/反链面板（断链保留可见性）与 rename 改写（`![[` 后路径段替换，锚点/别名原样；快照码表尾追 code 4，旧码序不变）。宿主来源守卫**集合化**：`hoverSourceFsPaths`（上限 32）——嵌入卡片与悬停浮层多目标同面板共存，「不信任前端任意 URI」边界不变。
- 结构性修复（开发中发现）：块挂载钩子在块元素 append 进容器**之前**触发（VirtualReadingView.mountBlock 既定顺序）——嵌入卡片重挂时同步恢复 scrollTop 被浏览器钳 0（scrollHeight 未布局）；修复为恢复延迟一帧并在回调内校验实例仍在场。
- 自动化记录（2026-09-30，工作树 `codex/hover-preview-embed`，TDD 先红后绿）：单测——嵌入扫描器与独占行判定 15 例（wikilinkEmbed：守卫/双链互斥/非法形态/base 偏移/混排/行内代码/多嵌入）、嵌入抽取 7 例（vaultLinkExtract：混排产边/图片目标/断链/代码排除/本文件锚点）、嵌入 rename 改写 3 例（vaultRename）、快照 embed 往返与旧码兼容 2 例（vaultIndexSnapshot）、来源集合化 1 例（documentSession：多目标共存与伪造丢弃）、嵌入块识别矩阵 9 例（readingBlocks：独占/缩进/混排/围栏/行内代码/表格格/列表/引用/多行段落/占位 html）、嵌入卡片生命周期 13 例（embedCard：挂载升级/装载/迟到守卫/错误分态/一层展开/占位点击 B 身份/右上角父身份/不冒泡/回收重挂状态保持/缓存零重发/dispose/限高热更/探针）、嵌入 CSS 契约 7 组（embedCardCssContract：边条/顶栏/入口反馈/限高/状态行/只读 checkbox/fm 折叠作用域）、设置注册表与分组快照更新（settingsService/settingsPage）；浏览器 `readingEmbed` 8 场景（独占行挂载与载荷契约/混排保留源文/内容绘制与限高 480/选字复制 Selection 层/一层展开占位点击 B 身份出站/视口回收重挂状态保持与缓存零重发/限高设置热更 300/错误分态与零写回）；集成 4 用例（嵌入卡片目标矩阵+双零 dirty、rename 嵌入引用改写与锚点别名保持+同撤销单元、出链/反链面板计入嵌入边+断链可见、限高设置持久化回显与在场卡片热更）。
- 全量验证记录（2026-09-30）：`compile` 通过；`test:unit` 194 文件 4055 项 + node --test 103 项全绿（logs/unit-222-final.log）；`test:browser` **38/38 脚本全绿**含新 `readingEmbed` 与既有 `hoverPreview` 19 场景（logs/browser-222-full.log）；`check:stylecontract` 八项零失败（145 条目；logs/stylecontract-222-final.log）；集成分片全量 **219 项 PASS / 5 项 FAIL**（logs/integration-222-full.log + `.vscode-test/integration-dev-s*.log`）——5 例失败全为剪贴板对拍族（#69 大纲复制、#183 右键菜单剪贴板四项/块链接两项、#79/#84 代码块复制），与 #219 节记录的基线证据（81fd5cf 上同 5 用例全败 + `clip.exe` 独占锁死）逐字对应；本轮单跑复现非间歇（logs/integration-222-clip-rerun.log / -rerun2.log / -codecard-rerun.log），系统通道 `clip.exe` 仍报 `Access is denied`（logs/clipboard-channel-check-222.log）——**环境故障持续在场，非本票回归**。嵌入域全部用例（本票 4 例 + rename 族 7 例 + 出链/反链 + 悬停 3 例 + 设置链路）分片内全绿。
- 人工待验：
  1. **嵌入卡片观感**：阅读视图打开含 `![[笔记]]` 独占行的文档——卡片左侧紫色引用边条、顶部文件名、右上角打开入口；点击入口跳转目标（锚点定位沿用既有行为）；明暗主题与已启用 CSS 片段下卡片观感与正文一致（`.markdown-embed` 别名让主题嵌入规则命中）。
  2. **限高与滚动**：长内容卡片内部滚动（默认 480px）；设置页「嵌入内容最大高度」调整后在场卡片即时生效、重开编辑器回显。
  3. **一层展开**：A 嵌入 B、B 内有 `![[C]]`——卡片内 C 呈占位引用行（不递归）；点击按 B 目录解析打开 C；嵌入内容上悬停不叠加浮层。
  4. **状态保持**：展开卡片属性区并滚动内容后把卡片滚出视口再滚回——属性展开与滚动位置保持；会话内滚回不重新请求（#224 接变更刷新前，目标磁盘修改需重开面板可见）。
  5. **索引/rename**：嵌入目标在资源管理器改名后嵌入引用自动改写（`Ctrl+Z` 一步回退）；出链面板含嵌入条目、反链面板把嵌入计入目标来源；混排/列表/引用/表格内嵌入保持原文显示。
- 已知边界：**Live 侧嵌入与源码显隐属 #223**（Live 中嵌入行按源文显示；挂载适配与内容服务已分离——识别器/装载/状态库均容器无关，Live 挂载可复用 `EmbedCardManager` 的 entry/loaded 结构另接装饰层）；**未保存目标变更的自动刷新与失效恢复属 #224**（当前装载缓存会话内有效，目标磁盘/未保存修改不自动回流——重挂零重发是有意行为）；重挂时**在途请求**（回包未达）会以新身份重发（幂等读取重试，旧回包按实例身份守卫丢弃）；**悬停浮层内的深部内容**与本票修复同源的滚动链路问题在浮层上依然存在（`hoverPopup` 的嵌套 VirtualReadingView 同样不随浮层滚动更新窗口——#218-#220 既有现状，浮层默认 400px 限高下首窗覆盖绝大多数目标，留 #224/#225 与卡片内全量渲染方案合并评估）；递归展开与混排/容器内嵌入属 1.5 期（#226）；嵌入目标为图片/PDF 等非 Markdown 呈 not-found 语义（`hoverDocAccess` 一期只接 Markdown，三层 PDF 属 #228）。

## 父文档 Live 正文嵌入——源码显隐、IME 闭环与选区隔离（#223，2026-09-30）

- 交付范围：父文档**实时预览**中独占一行的 `![[…]]`（与 Reading 侧 #222 同一挂载适配语义——混排/列表/引用/表格格保留源文，代码围栏与 frontmatter 内不命中）经 CM6 装饰挂载共用嵌入卡片。**光标驱动源码显隐**（selectionTouchesRange 语义原样复用：折叠光标命中源码区间内部或两端、非空选区与区间严格重叠、任一 CM6 range 命中即显形）：隐形态整行替换为卡片（源文视觉退场、卡片占行位）；显形态源文可见可编辑、卡片移至行下方 block widget **继续显示**（显隐只作用于源文文本的视觉呈现，不是撤卡片——与 liveMermaid 显源撤图的取舍不同，按规格共识保留内容）。实例身份容器无关：Live widget 与 Reading 块挂载共用 EmbedCardManager 同一 entry 状态库（语义键 = 嵌入行行首 offset + 目标原文）——模式切换（Live↔Reading）共享装载缓存、fm 展开与滚动位置；双容器并存时 notifyResult 对全部配对 handle 渲染（在途请求不重发）。**选区隔离**：widget `ignoreEvent=true`——CM6 对卡片内选区变化直接忽略（`onSelectionChange` 的 widget ignoreEvent 分支，本地 node_modules 源码核对），点击卡片不落父编辑器光标；卡片内交互走 embedCard 自有监听器（stopPropagation，#222 同款）。**分态**：未闭合引用保留可编辑原文并撤下旧卡（扫描器语义天然满足）；目标/锚点缺失就地错误分态（复用既有文案面）；源码修正（含 IME）后新语义键自动重新装载、宿主撤销栈一步恢复原卡。**布局联动**：卡片壳 ResizeObserver → `view.requestMeasure()`（内容装载直调 + 图片晚到等一切异步高度变动兜底）；装饰退场/重挂的滚动恢复沿用 #222 的延迟一帧守卫（守卫改按 handle 宿主元素判定，容器无关）。
- 装饰设计（CM6 结构，给后续票参考）：`liveEmbedSpansField`（嵌入表 StateField——行局部扫描无跨行状态，增量重建＝变更区间 ∪ 相交旧条目行窗口，坍缩丢弃）+ `liveEmbedDecorations`（装饰 StateField——block widget 与跨行 replace 均须来自 StateField 的 CM6 硬约束）；**表构建层不排除代码区域、发射层排除**（消费 mermaidFencesField 的全语言围栏表与文末开放围栏锚、liveDecorationsField 的 fm 区间）——围栏编辑（含上方开栏使下方嵌入落入开放围栏）即时联动，无需差集窗口。装饰实例 LRU 缓存（64，键 = 形态+行区间+目标原文）保 RangeSet.eq。装配位置：extensions 数组 liveMermaid 之后（纯装饰无键位/filter 语义，不涉 symbol-input 装配顺序陷阱）。
- 契约演进（随票落档）：样式契约新增 `live-embed-widget` 条目（content 域 link-image-wikilink 类目，146 条目）；`reading-embed-card` 条目扩双容器（views 加 live、卡片壳规则并列 Live 宿主选择器）、`limit-markdown-embed` 条目更新（Live 侧已提供）；英文覆盖（styleContractEn）同步、类目计数快照 11→12、样式指南产物重生成。CSS：卡片壳规则两选择器并列（`#app .vsidian-view-reading .vsidian-reading-embed` 与 `#app .cm-editor .cm-content .vsidian-live-embed`）+ display:block（inline 替换形态的卡片独立成块）；下方形态宿主 `.vsidian-live-embed-below` 块级规则钉住。快捷键评估：源码显隐是光标位置驱动的自动行为非操作，零新增注册（keybindings.md 落档）。
- 既有测试适配（非功能性）：`readingEmbed` 浏览器套件的观测面收窄到主 Reading 容器——#223 起 Live widget 内也有同名卡片壳与嵌套 `.vsidian-view-reading`（模式切换 hidden 残留），全局选择器/`locator.first()` 会误命中（`mainReading()` scoper：排除嵌入卡片、悬停浮层与 Live 宿主内的嵌套容器）；场景断言的混排行文本同样改主容器读取。
- 自动化记录（2026-09-30，工作树 `codex/hover-preview-embed`，TDD 先红后绿）：单测——liveEmbed 新文件 21 例（显隐谓词矩阵：两端/内部/相邻不显/严格重叠端点相接/多选区任一命中/多嵌入独立显隐/缩进尾空白、抑制边界：闭合围栏/文末开放围栏/frontmatter/混排列表引用表格未闭合、围栏编辑联动撤下、增量表：编辑 inner/删闭合/窗口外映射/输入闭合新增、装饰实例缓存与 eq、widget 吞事件/toDOM 挂载卸载/空接线防御）；embedCard 扩 2 例（Live+Reading 双容器并存渲染与在途不重发、Live 宿主重挂状态保持与缓存零重发）；embedCardCssContract 扩 2 断言（卡片壳规则并列 Live 选择器、below 块级规则）；styleContractEn/styleContract 计数快照更新（81/146）。浏览器 **`liveEmbed` 新脚本 12 场景**（隐形态挂载+载荷契约+混排/围栏/未闭合保留源文、成功回包内容绘制+源文保持隐藏、**真实方向键**进出显隐（源文+下方卡片双绘制断言）、鼠标点击卡片光标不动、**真实 shift+click 跨区选**显形与离开恢复、多选区任一命中、**真实 IME**（CDP imeSetComposition 候选 + insertText 提交）修改源码→新目标自动重载、真实 Backspace 未闭合撤卡+重输闭合重挂、内部选字复制不改父选区零新增写回、目标缺失错误分态、模式切换两侧卡片在场源文不丢、高度变动滚动稳定+零写回+无页面错误）；run.mjs names 登记（紧随 readingEmbed）。集成新增 **「嵌入：Live 挂载与源码显隐——IME 编辑撤销闭环与双零 dirty（#223）」**（host=live 三卡真宿主读取闭环矩阵、liveEmbedReveal 探针光标进出显隐、table.test.compose 合成 IME 修改 inner→宿主落盘→新目标缺失错误分态、table.test.history 真撤销栈一步恢复原卡与零 dirty、模式切换不丢源码、双零 dirty 与目标磁盘保真、applyEdit 恰一笔）；view.state 探针扩 `liveEmbedReveal`（协议与集成类型同步）与 readingEmbed 的 `host` 容器标记。
- 全量验证记录（2026-09-30）：`compile` 通过（tsc 零错）；`test:unit` **195 文件 4095 项全绿**；`test:browser` **40/40 脚本全绿**（含新 `liveEmbed` 12 场景与红线 `hoverPreview` 19、`readingEmbed` 8、`hoverEntry` 15；logs `out/test/browser-runs/run-kZVxlY/`）；集成分片全量 **225 项 PASS / 0 项 FAIL**（片 1 宿主退出码 1 为收尾退出噪声按 #211 边界放行，报告零失败；/tmp/itest-full-223.log + `.vscode-test/integration-dev-s*.log`）；`check:stylecontract` 八项零失败（146 条目）；file-tree 四新文件登记、`check --strict` 通过。
- 人工待验：
  1. **显隐手感**：实时预览打开含 `![[笔记]]` 独占行的文档——光标用方向键移入引用源码（区间内或紧贴 `![[`/`]]`）：源文出现、卡片在该行下方；移开（上/下一行）后源文隐藏、卡片回到行位。鼠标点击/拖选跨过嵌入行的显隐同语义。
  2. **IME 修改引用**：光标进区间后用真实中文输入法改目标名——候选期源文跟随、提交后卡片按新目标重新装载（新目标缺失显示就地错误）；`Ctrl+Z` 一步恢复原卡。
  3. **未闭合与恢复**：删掉 `]]` 两键——卡片撤下、源文保留可编辑；重新输入 `]]` 后卡片自动重挂装载。
  4. **内部交互隔离**：卡片内选字复制（Ctrl+C 复制的是卡片内容）、滚动、点击链接与右上角入口、fm 折叠——父文档光标不动、无编辑、菜单操作不误触嵌入内容选区。
  5. **跨模式状态**：展开属性区并滚动卡片内容后切阅读再切实时预览——卡片在两侧都在场、属性展开与滚动位置保持、源文不丢。
  6. **观感**：明暗主题与 CSS 片段下，Live 卡片与 Reading 卡片观感一致（`.markdown-embed` 别名两容器同命中）；显形态源文行与下方卡片的间距观感。
- 已知边界与衔接：**目标未保存内容订阅与磁盘变化失效属 #224**（本票的「恢复」指用户修正源码后重载与重挂重试；错误态卡片光标离开再回来会重发请求——幂等读取）；**递归与混排/容器内嵌入属 1.5 期（#226）**（Live 与 Reading 同一识别器语义，两侧一致保留源文）；显形态切换经装饰重建（卡片 DOM 销毁重建、装载缓存与状态恢复，图片重挂有一帧重载——与 #222 视口回收重挂同路径）；拖选路径穿过卡片区域时父文档选区不越过卡片（widget 吞事件——跨区选择经 shift+click 或从卡片外起手拖选覆盖，浏览器套件按后两路径验证）；卡片内点选后直接打字仍落入父文档既有光标位置（CM6 ignoreEvent widget 的通病，mermaid 图形同款，本票未收窄）；**#224 衔接**——Live/Reading 双容器并存的 notifyResult 多 handle 渲染与在途不重发已就位（目标变更广播只需驱动 entry 失效重载）；**#225 衔接**——全量性能实测（长文档多嵌入的装饰重建成本）在收口票统一执行。

## 悬停全入口——Live、面板、键盘与直接悬停设置（#221，2026-09-30）

- 交付范围：悬停预览从 Reading 正文扩展到**三入口**——① 实时预览正文：contentDOM mouseover/mouseout 委托，默认 **Ctrl+悬停**（目标判定与 Ctrl+点击同一判定族：posAtCoords → 双链 → 树驱动 → 宽松链接；https 等外部链接预滤），设置页「实时预览中直接悬停链接」（`hover.liveDirect`，默认 false）开启后直接悬停、保存即广播生效；② 反链/出链面板条目：**始终直接悬停**（不随正文模式改变），载荷走宿主直读通道（`directTarget` fsPath±锚点，从最近面板快照取，断链条目空串 fsPath 入队呈 not-found 占位）；③ 键盘命令**「预览当前链接」**（`hoverPreviewLink`，`onegayi.vsidian.ui.hoverPreviewLink`，双模式、非写、默认未绑定）：Live 光标处判定 / Reading 键盘聚焦链接（排除嵌入卡片内）/ 面板聚焦条目，**Live 光标未命中时落到聚焦元素检查**（面板入口模式无关），无目标静默不误开、嵌入 `![[…]]` 区间不弹窗；命令面板（ui.command）与 keybindingRouter 本地分支两入口。键盘模态（`openHoverPopupForKeyboard`）：焦点进浮层容器（tabIndex=-1 + focus-visible 轮廓）、Esc 返还触发处、焦点在内不因鼠标离开/父容器滚动销毁现场；鼠标路径零抢焦点不变。域释放：面板快照到达/重渲染/隐藏按锚点域、切模式无条件释放；单例浮层（换目标先关旧再开新）。
- 接力修复（实施者中途交接，三处）：① 浏览器 fixture 访问控制器私有 `view`（tsc 报错）——改 `EditorView.findFromDOM` 公开 API（outlineJumpFixture 先例）；② 场景脚本两处笔误——焦点基线在浮层打开后读取（应先取触发处焦点再开浮层）、`.mjs` 内 `querySelector<HTMLElement>` TS 泛型被解析为比较表达式链（返回布尔值致 `focus is not a function`）；③ **产品行为缺陷**：`previewLinkAtFocus` 的 Live 分支光标未命中时无条件返回，面板聚焦条目在 Live 模式下永远不可达（票面「面板不随正文模式改变触发规则」的键盘面被截断）——改为未命中落到聚焦元素检查，`previewLiveLinkAtCursor` 改返回命中布尔。
- 自动化记录（2026-09-30，工作树 `codex/hover-preview-embed`）：单测（fe76f89 落地）——hoverPopup 显式目标/键盘模态/域释放七组、keybindings hoverPreviewLink 登记与冲突钉住、settings hover.liveDirect 注册、settingsPage/settingsService/nlsManifest 快照同步（59 命令）；浏览器 **`hoverEntry` 15 场景**（Live Ctrl+悬停开闭/双链 linkHref 载荷/零抢焦点/内容绘制、离开延迟关闭、默认设置无 Ctrl 不开、直接悬停开关即时生效与关闭恢复、普通链接 linkHref 与外链预滤、反链面板直接悬停/直接目标载荷/单例/重渲染释放、出链锚点载荷/断链失效占位、键盘命令 ui.command 与真实按键两路径/焦点进入/Esc 返还编辑器、无目标不误开（普通文本+嵌入区间）、键盘模态保活（鼠标离开/父容器滚动/焦点离场恢复）、Reading 聚焦链接、Ctrl+点击跳转回归（wikilink.activate/link.activate 各一）、面板键盘聚焦目标+面板隐藏释放、零写回）；集成新增 **「悬停全入口：直接悬停设置持久化回显与预览链接键位绑定清空保留」**（hover.liveDirect 默认 false→保存→回读→新面板拉取→广播→关面板重开回显；hoverPreviewLink 默认未绑定→绑定 ctrl+alt+p→清空持久为显式空记录（不因缺省回默认）→恢复默认移除覆盖记录；存储层经正式 KeybindingService/globalState 读回）。
- 全量验证记录（2026-09-30）：`compile` 通过；`test:unit` vitest 194 文件 4071 项全绿（回落修复后复跑，logs/unit-221-final.log）+ node --test 启动器契约 103 项全绿（45+58 分段补跑，logs/unit-221-nodetest.log——首跑被前任会话 09-28 起挂起两天的僵尸 `npm run test:unit` 进程树拖停在 testHost 段，清理后分段补跑与全量等价）；`test:browser` **39/39 脚本全绿**含新 `hoverEntry` 15 场景与既有 `hoverPreview` 19、`readingEmbed` 8 红线（logs/browser-full-221.log）；真宿主定向集成 **6/6 PASS**（#221 新用例 + 链接跳转 #10 + 双链跳转 #11/#196 回归 + 悬停 #218/#219/#220 族，logs/integ-221-targeted.log）；`check:stylecontract` 八项零失败（145 条目，logs/stylecontract-221.log）；file-tree 登记两新测试资产、`check --strict` 通过。剪贴板对拍族已知环境故障（clip.exe 独占）沿用 #219/#222 节基线证据放行（本轮未触及该族用例）。
- 人工待验：
  1. **Live Ctrl+悬停观感**：真实鼠标 + 真实 Ctrl 键悬停双链/普通链接——浮层延迟开（约 300ms）、内容与 Reading 悬停同款；Ctrl+点击仍直接跳转（不弹浮层不误跳）。
  2. **直接悬停开关**：设置页「实时预览中直接悬停链接」开启——无需修饰键直接悬停即开；关闭后恢复 Ctrl 必须；重开编辑器/重启 VSCode 回显。
  3. **面板悬停**：反链/出链面板真实条目直接悬停（Live 与 Reading 两正文模式下一致）；断链条目呈失效占位；换悬停条目只有一个浮层。
  4. **键盘命令**：设置页快捷键分页为「预览当前链接」绑定键位——Live 光标在链接上按键打开、焦点在浮层、Esc 回到光标处；Reading Tab 聚焦链接后按键同效；光标在普通文本/嵌入行上按键静默。
  5. **键盘保活体感**：键盘打开浮层后鼠标移开浮层与链接——不关闭；Tab/点击把焦点移出浮层后恢复鼠标离开延迟关闭语义。
- 已知边界与衔接：悬停浮层内深部内容的滚动链路问题为 #218–#220 既有现状（与 #222 节记录同源，浮层默认 400px 限高下首窗覆盖绝大多数目标，留 #224/#225 合并评估）；键盘模态的保活语义是对 #220 已知张力（浮层不随父容器滚动更新）的**调整**而非修复——键盘现场销毁条件收窄为「焦点离开浮层」，深部滚动更新仍不触发；快捷键「清空重启后保留」的存储证据为 globalState 显式空记录 + 单测钉住（真实进程重启由人工待验 2 覆盖）；**#223 衔接**——Live 嵌入源码显隐不与本票键盘命令冲突（光标在嵌入源码区间时 `previewLinkAtFocus` 静默，显形语义由 #223 的 selectionTouchesRange 承担）；**#224 衔接**——悬停浮层目标的未保存修改/磁盘变化自动刷新属 #224（当前浮层内容为打开时快照，迟到回包按代次守卫不重开已关闭浮层）；**#225 衔接**——全量集成分片回归与性能实测在收口票统一执行。

## 引用视图同步——未保存内容、失效恢复与有界缓存（#224，2026-09-30）

- 交付范围：悬停浮层与嵌入卡片（Reading/Live 双容器）**订阅目标变更并自动刷新**——装载成功后登记 `hover.watch`（实例级订阅、宿主目标级合并）；宿主协调器对被订阅目标的**未保存修改**（TextDocument 变更，防抖 350ms + 连续输入 2s 强制合并）与**磁盘事件**（vaultIndex onTargetChange 三态直通；deleted 不等防抖并取消 pending）推送 `hover.invalidated`（changed/deleted/stale + 单调代次）。webview 分态：changed 同实例新请求代次**静默重载**（不闪 loading、fm 展开与滚动保持）；deleted 撤内容显示缺失态（订阅保持以感知恢复）；stale 读取失败分态。**双重仲裁**：请求代次（instanceId+reqId）与目标内容版本（shouldApplyHoverVersion——旧版本回包丢弃，慢响应旧内容不冒充新目标）。**有界缓存**：宿主读取缓存（同形态在途合并 + 成功缓存，条目 24/字节 2MiB 双上限插入序淘汰，fsPath 反查失效 + 世代守卫与失效时钟防在途迟到回写）；嵌入状态库 LRU（64，死键淘汰配对 unwatch，仍挂载实例不淘汰）；订阅目标 128（LRU 整目标淘汰）。**订阅生命周期**：浮层关闭/面板销毁配对回落（`_test.hoverWatchStats` 观测）。#220 遗留补接：来源化图片（B 身份）进失效反查登记（B 图片文件变化自动失效重挂，imageSrcTarget 有界 256）。
- 协议与架构（给后续票参考）：消息族 `hover.watch`/`hover.unwatch`（webview→宿主，会话守卫+实例身份）与 `hover.invalidated`（宿主→webview，三态+代次）；协调器 `src/host/hoverRefreshCoordinator.ts`（provider 级单件，pending 防抖与 generations 键统一 **Windows 折叠归一**——编辑器事件形态与 statFileRealPath 归正形态可能仅大小写不同，精确匹配会漏推送；推送载荷用登记形态 canonicalOf，与 webview loaded.fsPath 同源）。自引用防循环为结构性保证：推送只出站消息，webview 重载经 hover.request 只读（openTextDocument 无副作用），编辑→推送→重读即收敛。
- 自动化记录（2026-09-30，工作树 `codex/hover-preview-embed`，TDD 先红后绿）：单测新 3 文件 40 例（hoverRefresh 15：参数量级/版本仲裁矩阵/订阅注册表含 Windows 键归一；hoverRefreshCoordinator 16：防抖合并/强制上限/deleted 取消 pending/多会话路由/生命周期回落/自引用收敛；hoverReadCache 11：并发合并/命中/失败不缓存/fsPath 反查/世代守卫/双上限）+ hoverPopup 扩 8 例 + embedCard 扩 6 例（订阅登记释放/changed 静默重载 fm 滚动保持/deleted 撤内容恢复重载/版本仲裁/离屏失效状态保留）+ hoverProtocol 扩 3 例；协议 view.state 的 readingEmbed 探针扩 `textLen`（内容刷新可见性观测）。浏览器新 `hoverRefresh` 套件 5 场景（装载订阅契约/changed 静默重载 fm 滚动保持绘制层/快速连续更新旧回包丢弃终态可见/删除分态恢复重载/浮层订阅刷新滚动保持关闭配对 unwatch），run.mjs 登记。集成新 2 用例（未保存修改推送 textLen 23→53 与外部磁盘变化目标2 28→29、浮层开订阅 +1 关回落、面板销毁整体回落、零 applyEdit；删除真宿主 watcher deleted→缺失态、恢复注入同形态消息重载、自引用 textLen 26→34 一轮收敛订阅稳定）。全量：单测 4154 绿（198 文件）、浏览器 41/41 套件、style-contract 八项零失败、集成分片全量见执行记录。
- 修复过程暴露的真缺陷（均有先红证据）：① 嵌入 changed 刷新对同 entry 双容器 handle 各发一笔请求（改每 entry 单笔，浏览器场景 B 暴露）；② deleted 清 loaded 后恢复 changed 的目标匹配落空（回退 watchedFsPath 匹配，集成删除用例暴露）；③ Windows 大小写形态漂移使协调器注册表精确匹配漏推送（键归一修复，集成未保存用例暴露）。
- 人工待验：
  1. **未保存跟随体感**：打开含 `![[目标]]` 嵌入的文档，在另一编辑器改目标笔记打字——停顿约三分之一秒后卡片/浮层换新内容（连续打字不逐字刷新）；改动期间父文档不 dirty。
  2. **刷新状态保持**：展开嵌入属性区并把卡片内容滚到中部，改目标笔记——刷新后属性区仍展开、滚动位置保持；改短内容后滚动被钳制到合法范围。
  3. **删除与恢复**：资源管理器删除目标文件——卡片/浮层立即变缺失提示（无旧内容残留）；恢复文件后自动重载。
  4. **自引用**：文档嵌入自身后编辑该文档——嵌入内容一轮刷新后稳定（无循环刷新风暴）。
  5. **浮层订阅回落**：悬停打开浮层后关闭——扩展宿主日志无残留报错（订阅回落由 `_test.hoverWatchStats` 集成钉住，人工验证无异常即可）。
- 已知边界与衔接：**vaultIndex watcher 对「删除后快速重建/改写」的 changed 事件存在不 publish 的间歇**（#198 队列去重与首观测抑制的既有行为，台账外不改——集成用例对恢复/外部改写段以与生产同形态的 `hover.invalidated` 注入补位推送，重载本身走真实 hover.request 真宿主读取，「磁盘新内容可见」是真实链路）；dirty TextDocument 是权威内存态、屏蔽外部写盘（外部磁盘变化用例选全程 clean 的第二目标）；首载失败（文件本就缺失）无目标身份不订阅，文件创建后不自动恢复（重开/刷新可用——U8「恢复后可用」的该子路径记录在案）；waitViewState 测试基建在删除场景存在拿不到新回报的间歇（用例改直接命令轮询，非产品缺陷）；**#225 衔接**——全量性能报告（编辑阻塞与长文档多嵌入）在收口票执行，本票定向数据已落 `docs/perf/data/hover-refresh.json`（100 请求 1 次读取 + 50 命中、2MiB 字节边界、dispose 回收）。

## 一期收口——U1–U12 核对、全量回归与人工验收总清单（#225，2026-09-30）

- 职责边界：本节是**一期纵向核对与收口记录**，不替代各功能票自身测试——#218–#224 各节的自动化矩阵仍然有效，人工待验明细也以各节为准，本节只做汇总索引与跨路径补充。
- **U1–U12 核对结论**（证据指针：代码模块 / 浏览器场景 / 集成用例；逐项明细见 #225 收口提交简报）：
  - **U1 悬停触发（正文/双链/普通链接/面板 + Live 修饰键与设置）**：达成。Reading 正文（hoverPreview A–M）、Live Ctrl+悬停与直接悬停开关（hoverEntry A/D/E、集成「悬停全入口」设置持久化）、面板直接悬停（hoverEntry F/G/N）。
  - **U2 键盘（可绑操作默认未绑定、命中、焦点往返、无目标不误开）**：达成。`hoverPreviewLink` 注册（keybindings.md 33/84 行、单测 keybindings）、键盘模态焦点进入/Esc 返还（hoverEntry H/I/L/K）、无目标与嵌入区间静默（hoverEntry J）。
  - **U3 引用全文/章节/块（两父模式一致、源文不改写）**：达成。范围选择器与完整块/章节函数（hoverDocAccess + wikilinkTarget 20 用例）、切块过滤（hoverPreview H/I/K）、Reading 卡片与 Live 卡片同一装载（liveEmbed K、readingEmbed A/B）、rename 改写只动路径段（集成「嵌入：rename」）。
  - **U4 源码显隐与编辑（跨区选区、内容保留、IME 不跳动）**：达成。selectionTouchesRange 语义矩阵（liveEmbed 单测 21 例）、真实方向键/shift+click/IME/Backspace（liveEmbed C/E/G/H）、显形态卡片保留（liveEmbed C、#223 集成）。
  - **U5 属性区（默认折叠、热区与键盘、刷新保留、重开复位）**：达成。状态机与热区（refReadingContent + hoverPopup 单测 14 例）、hoverPreview P/Q/R、hoverRefresh B（changed 刷新 fm 保持）。
  - **U6 小窗口（四边翻转/钳制、滚动、入口不裁切）**：达成。几何四边矩阵（hoverPopupGeometry 单测 9 例）、小视口绘制层（hoverPreview G）。
  - **U7 目标修改同步（未保存/磁盘、旧响应丢弃、滚动保持）**：达成。hoverRefresh A–E、集成「同步」两用例（#224）。
  - **U8 失效原因（无效输入/缺文件锚点/拒绝读取、恢复后可用）**：达成。错误分态 i18n（refReadingContent.refErrorText）、hoverPreview E/M、readingEmbed G、liveEmbed J；首载即失败文件不订阅、创建后不自动恢复的子路径已在 #224 节记录在案（重开/刷新可用）。
  - **U9 B 内部资源与跳转（相对 B、既有锚点语义）**：达成。sourceDocUri 通道与来源守卫（documentSession 单测）、hoverPreview N/O、集成「悬停预览：来源资源」（子目录目标按 B 解析）。
  - **U10 多层引用（一层占位可跳转、不递归、不叠浮层）**：达成。占位引用行按直接来源解析（readingEmbed D）、浮层不叠加（hoverPopup 结构：浮层不在委托域）。
  - **U11 主题/片段一致与专属入口（绘制层验证）**：达成。#app 内挂载天然命中主题与片段（hoverPreview S 明暗主题绘制层断言）、专属样式入口四个契约条目（hover-popup / hover-fm-section / reading-embed-card / live-embed-widget，146 条目八项零失败）。
  - **U12 零写回与不拖慢（任务/属性零写回、按需挂载、释放无残留）**：达成。checkbox 禁用与无 fm 编辑入口（refReadingContent）、各浏览器套件零 edit.request 断言与集成双零 dirty/零 applyEdit；性能实测见下条。
- **性能实测**（数据 [data/hover-embed-perf.json](../perf/data/hover-embed-perf.json) + [data/hover-embed-perf-host.json](../perf/data/hover-embed-perf-host.json)，报告 [2026-09-hover-preview-embed-performance.md](../perf/2026-09-hover-preview-embed-performance.md)）：状态层——10k 行 + 200 嵌入在场时单字编辑净开销 +0.9 ms（对照同体量纯文基线）、嵌入源码内编辑 +6.9 ms、光标进出显隐翻转 avg 0.151 ms/次、装饰实例 LRU 同键复用与超限淘汰正确；真宿主——1 万段落 + 200 嵌入较纯文基线输入延迟 avg +4.6 ms / max +18.5 ms（含 rAF 稳定等待地板），Reading 挂载 50/10000 块随视口不随体量，面板关闭后订阅 0/0 回落。不设虚构阈值。
- **全量回归记录**（2026-09-30，工作树 `codex/hover-preview-embed`，报告均在 logs/ 与 .vscode-test/ 下）：`compile` 通过（logs/225-compile.log）；`test:unit` 198 文件 4154 项全绿（logs/225-unit.log）；`test:browser` 41/41 套件全绿（logs/225-browser.log，报告 out/test/browser-runs/run-*/）；集成分片全量（VSIDIAN_ITEST_SHARDS=4）**227 项 PASS / 0 项 FAIL**（logs/225-integration.log + .vscode-test/integration-dev-s1..4.log；片 1 宿主退出码 1 为 #211 收尾退出噪声、报告零失败，与 #223 节记录同款）；`check:stylecontract` 八项零失败（logs/225-stylecontract.log）+ `check:stylecontract:baseline` 通过（logs/225-stylecontract-baseline.log）；file-tree `check --strict` 通过（分支累计新增 33 文件全部在册，独立磁盘对照零缺漏）。#219/#222 节记录的剪贴板独占环境故障本轮**未复现**（227/0 全过，无需按基线放行）。
- **一期边界核查**：递归、混排/容器嵌入、Live 编辑、PDF 均未提前实现——引用内容视图无 EditorView 创建点（全仓 `new EditorView` 仅 syncController 一处）、文档访问层仅接 Markdown（non-markdown 分态拒绝）、嵌入扫描与挂载适配按容器无关分层（1.5 期接入面保留）；所有引用内容 Reading 禁写（checkbox 禁用、fm 无编辑入口、只读消息不进 edit.request）。
- **一期人工验收总清单**（汇总索引——明细在各票节，以下按主题归类；**全部未执行、待用户人工验收**）：
  1. **悬停手感与观感**：#218 节 1（Reading 悬停开闭手感）、#221 节 1/3（Live Ctrl+悬停、面板悬停）、#219 节 1/4（章节/块观感、锚点缺失提示）、#220 节 2/3（浮层内链接跳转、属性区手感）。
  2. **嵌入卡片与源码显隐**：#222 节 1/2/3（卡片观感、限高滚动、一层展开）、#223 节 1/2/3/6（显隐手感、IME 修改、未闭合恢复、跨模式与观感）。
  3. **同步跟随与失效恢复**：#224 节 1/2/3/4/5（未保存跟随、刷新状态保持、删除恢复、自引用、订阅回落无报错）、#222 节 4（重挂状态保持）、#220 节 1（B 来源资源与 Mermaid/公式）。
  4. **键盘与设置**：#221 节 2/4/5（直接悬停开关回显、键盘命令绑定与保活）、#222 节 5（嵌入限高设置持久化）。
  5. **零误写体感**：#218 节 3（悬停后双文档无 dirty、无可撤销项）、#223 节 4（卡片内交互隔离）。
  6. **Remote SSH（单列，未执行）**：一期全部链路（悬停读取、嵌入装载、订阅刷新、索引/rename）在远程 Windows→CentOS 7 环境的行为待验——历史批次 remote 兼容面由 ADR-0001 保障，本期未新增 Remote 专属通道，但**未经远程实测**。
  7. **物理鼠标与视觉观感（单列，未执行）**：真实鼠标的悬停开闭节奏、四边翻转观感、嵌入卡片边条与显隐过渡、明暗主题与已启用 CSS 片段下的浮层/卡片观感——自动化只断终态与绘制层证据，手感与观感须用户验收。

## #231 设置页「外观」合并分页（2026-09-30）

侧栏「CSS 片段」与「样式参考」合并为一条「外观」（调色板图标，取 CSS 片段原槽位），扁平三页签：CSS 片段 / 样式参考 / 详细查询，默认落在「CSS 片段」；搜索定位按条目归属落页签；`openStyleReference` 命令打开外观并定位「样式参考」页签。规格见 [appearance-merge.md](appearance-merge.md)。

- 自动化已证实：侧栏五条与调色板图标（`settingsPage.test.ts`）、三页签结构与默认页签及页签切换可见面板（`appearanceSettings.test.ts`）、搜索路由落页签与定位高亮（`settingsPage.test.ts` + `routeAppearanceTab` 矩阵）、focusSection 带 entry 的协议校验与宿主挂起补发（`protocol.test.ts` / `settingsPageHost.test.ts`）、两子分页既有能力回归（`cssSnippetSettings.test.ts` / `styleReferenceSettings.test.ts` / `styleReferenceSettingsEn.test.ts` 全量保留）；契约检查器八项零失败（零清单改动）。
- 人工待验：
  1. **侧栏与图标观感**：设置页侧栏自上而下为常规、编辑器、快捷键、外观、索引维护五条；「外观」为带颜料孔的调色板线性图标，明暗两主题下均清晰可辨、与相邻图标同视觉重量。
  2. **三页签切换观感**：进入外观默认显示 CSS 片段内容；点「样式参考」「详细查询」「CSS 片段」往返切换，面板显隐正确、无同屏叠加；详细查询可见时主区滚动收起到类目栏与条目列表（与合并前一致）。
  3. **搜索定位**：全局搜索命中片段文件名→落 CSS 片段页签并高亮该开关行；命中契约选择器（如 `.cm-strong`）→落详细查询页签并跳到所在类目与页高亮条目；命中「样式参考」→落样式参考页签（总表）。
  4. **命令入口**：命令面板执行「样式参考」（`openStyleReference`，id 与标题未变）——打开或聚焦设置页并落在「样式参考」页签；面板未就绪时打开亦能正确补定位。
  5. **既有能力抽验**：片段目录选择/打开/刷新/暂停恢复、逐项开关；契约导出 JSON、支持等级过滤、条目内搜索——行为与合并前一致。
  6. **「常规」图标观感（#230）**：设置页侧栏「常规」为双拨杆开关线性图标（两枚横杆纵列、圆点一左一右），明暗两主题下笔画清晰、与相邻图标视觉同重。
- 已知边界：样式参考独立两态页签的 `mount` 形态保留为类自包含消费形态（设置页生产路径不再使用）；设置页类名均不在公开样式契约清单内（零契约条目变更）。

## 悬停/嵌入 review 修复批——directTarget 边界、entry 级版本仲裁与 watch 校验（2026-09-30）

- 背景：一期 #218–#225 整体 code review 修复批（随 origin/main #230–#232 设置批次的 merge 一并落地，merge 提交后单列修复提交）。两项 P1、一项 P2 与三项 P3 顺手项，全部 TDD 先红后绿；均为内部加固，正常链路无用户可见行为变化（CHANGELOG 不新增条目——所修条目均在 Unreleased 段内）。
- **P1-1 directTarget 通道宿主边界**：反链/出链面板直接目标（前端直供 fsPath）此前直接 openTextDocument——被攻陷 webview 可读工作区外任意 .md（双链/普通链接路径经 resolveVaultLinkFile 根内边界，directTarget 完全绕过）。修复：`readHoverDirectTarget` 入口补静态边界——新增 `isVaultPathInsideRoot`（vaultLink 根内语义导出复用）：fsPath 须为绝对路径且在当前文档所属根内（索引按根分区、跨根目标不解析，面板快照身份恒在所属根内，合法条目不受影响），越界/相对形态归 escape 分态；非 .md 维持既有 non-markdown。单测：越界绝对路径（同盘/跨盘）零读取端口触达、相对形态、根内子目录合法放行、非 .md 四形态（hoverDocAccess）+ Windows/POSIX 双语义判定矩阵（vaultLink）。
- **P1-2 嵌入卡片 entry 级版本仲裁**：版本仲裁原为全局粒度（任一 entry 已持同目标更新版本即整体丢弃回包）——同目标多 entry（`![[B]]` 与 `![[B|别名]]` 语义键不同独立读取）交错时后到首载回包被丢弃且无重试无自愈（lastReq 悬挂 → 永久卡 loading）；`notifyInvalidated` 对首载在途 entry（loaded 与 watchedFsPath 皆空）被 skip 收不到重发。修复：仲裁改 per-entry（新鲜度参照 = 全库同目标已知最新版本，entry 新增 `lastKnown`——changed 失效清 loaded 后仍持有版本）；过期回包按命中 entry 丢弃并清 lastReq 后**自愈重发一次**（heal 回包仍过期视为版本谱系断点——如目标关闭重开后 version 重置——终态落地不循环）；`notifyInvalidated` 增首载在途前置重发（在途回包可能是变更前旧内容且目标身份未知，无条件重发一次幂等读取）。单测钉跨 entry 交错时序（两 entry 同目标、中途版本推进、双方终态达最新）、首载在途失效重发、静默重载旧回包不覆盖+自愈、循环防护四场景（embedCard）。
- **P2-2 hover.watch 来源校验**：watch 的 fsPath 须为该会话 `hoverSourceFsPaths` 集合成员（watch 总在成功装载后，集合已含目标）——`DocumentSession` 新增 `hasHoverSource` 查询面，provider 层 watch 登记前校验，伪造越界 watch 静默忽略并计数（debug 日志）；unwatch 只释放既有登记无越界增益，不设校验。单测：未读取 false / 成功读取 true / 失败读取不记录 / 未知会话 false（documentSession）。
- **P3 顺手项**：`hover.invalidated.generation` 协议注释如实化（当前单面板 FIFO 不做乱序丢弃，代次仅观测与单调性事实保留——hoverPopup 侧注释本已如实）；`hoverSourceFsPaths` 重读触达（已存在成员重读移到队尾，活跃目标不被 32 上限淘汰——与 watch 校验的放行基准联动）；`hover.request` 校验器补 `sourceStart <= sourceEnd`（相等合法，倒置整体拒绝）。
- 不修（review 记录在案，建议后续票）：P2-1 大小写形态漂移推送 miss（窄场景有自愈，修复涉及跨层形态协议改造）；P3-3 Map 无界、P3-4 sourceDocUri 命名、P3-6 理论负高度（理论边界项，无实际触发路径）。
- 全量验证记录（2026-09-30，工作树 `codex/hover-preview-embed`）：merge 后 `compile` 通过、`test:unit` 199 文件 4173 项全绿（logs/merge-unit.log）；修复批 `compile` 通过（logs/fix-compile.log）；`test:unit` 199 文件 4186 项 + node --test 103 项全绿（logs/fix-unit.log）；`test:browser` 41/41 套件全绿（logs/fix-browser.log，报告 out/test/browser-runs/run-r1r44P）；集成分片全量（VSIDIAN_ITEST_SHARDS=4）**227 项 PASS / 0 项 FAIL**（logs/fix-integration.log + .vscode-test/integration-dev-s1..4.log，剪贴板环境故障未复现）；`check:stylecontract` 八项零失败 + `check:stylecontract:baseline` 通过（logs/fix-stylecontract*.log）；file-tree `check --strict` 通过（本批零新文件，源码与测试修改均在册条目内）。
- 人工待验：无新增（全部为内部加固，正常链路行为不变——悬停/嵌入既有各节人工清单继续有效）。

## #242 引用内容实例、来源与挂载生命周期解耦（2026-09-30）

本票完成内部重构及释放修复，**未开启递归或混排**。卡片与浮层共用 `RefContentInstance`／`RefContentMount`；引用位置的 UI 状态独立，Live／Reading 同一位置继续恢复。内容挂载释放图片、属性按钮及容器监听器、延迟恢复帧和虚拟视图排队测量帧；实例释放配对目标订阅。活跃来源按 occurrence 固定，最后退订后才可缓存淘汰，已销毁面板的迟到回包不登记或出站。

- **TDD 证据**：旧卡片／浮层打开按钮在卸载后仍可出站、旧属性按钮仍改变状态、卡片滚回顶部后刷新被拉回 41px、活跃来源超容量失去授权、面板销毁后迟到读取仍回发、虚拟视图排队帧未取消，均以公共入口红测固定后修复。红绿日志保存在 `out/test/ticket242/`（`red-release`／`red-hover-release`／`red-block-release`／`red-scroll-zero`／`red-source-pin`／`red-source-active-late-corrected`／`red-virtual-frame-corrected` 及对应 green 日志）。虚拟帧红测先校正无布局环境未产生帧的前置，再以 ResizeObserver 回调排队测量验证取消；不把前置失败计作目标缺口证据。
- **最终自动化**：`compile-verified.log` 通过；`unit-serial-verified.log` 为 204 文件、4252 项 Vitest 和 103 项 node 契约全部通过；`browser-verified.log` 五套（hoverPreview／readingEmbed／liveEmbed／hoverEntry／hoverRefresh）全部通过，报告 `out/test/browser-runs/run-GWQq4C/`；`integration-dev-verified.log` 为 #218–#224 的 11 项真宿主用例通过、零失败、宿主退出码 0，覆盖禁写、来源、范围、跨模式、IME、未保存同步及订阅回落。所有这些报告在 `out/test/ticket242/`，没有将定向宿主结果记为全量 233 项通过。
- **检查与失败归因**：历史样式基线及八项契约检查通过（`style-baseline-verified.log`／`style-contract-verified.log`），file-tree 严格检查通过（`file-tree-final.log`）。首轮全量单测因尚未 compile 缺少 bundle 发生四项前置失败；编译后通过。最后一轮并行验证出现生成指南测试的 5000ms 超时、其他 4251 项通过；再执行全量验证零失败。保留原日志，未修改测试超时或降低断言。
- **样式兼容**：hover-popup／hover-fm-section／reading-embed-card／live-embed-widget／reading-embed-ref 原类名、DOM 关系和变量不变；发布基线 v0.7.0（c85d244）与本期固定基点 82d7883。五套浏览器继续覆盖明暗主题的属性区、卡片边条、正文可见性和旧片段实际绘制，无契约基线或清单修改。
- **人工待验**：同文档两处 `![[B]]` 分别展开属性、滚动并切 Live／Reading，确认互不串用及各自恢复；在场卡片滚回顶部后修改 B，确认仍停在顶部；切窗、关闭面板后重新打开并抽验图片和属性区；物理鼠标滚动手感、明暗主题与用户 CSS 片段观感沿用一期待验清单。Remote SSH 未实测。代理自检不代表用户验收。
- **后续边界**：实际内部滚动视口挂载在 #243；全局 HoverWatchRegistry 容量与整树预算、递归来源闭环在 #244；混排／列表／引用／表格、目标 Live 写回及 PDF 均未提前实施。无新增可绑定操作，复用已有预览与打开入口。


### #242 独立审查来源租约修复与最终增量复核

双轴各复现一条 P2 来源交接时序：65 个持有目标下，旧目标退订先于新目标订阅会撤销新来源；64 个持有目标下，两个成功回包等待订阅时后一个读取会回收前一个。两条公共 `DocumentSession` 红测见 `out/test/ticket242/review-red-source-lease.log` 与 JSON，修复后已绿。

生产请求 opt-in 来源租约，每次成功送达独立 token，watch 原子转交到 occurrence，未消费回包及同目标刷新显式 release。校验与契约覆盖跨目标／会话拒绝、已消耗 token 不能跨位置重用、重复释放幂等、同份读取缓存两次送达的租约独立、错误不授予租约、面板销毁迟到回包不登记。生产 `syncController` 分派覆盖卡片与浮层，先确定消费者再统一释放未消费结果；没有让一个容器提前释放另一个容器的 token。共享读取数据和 `RefLoadedContent` 不携带租约。

修复后的最终证据均在 `out/test/ticket242/`：`review-compile.log` EXIT=0；`review-unit.log` 为 **204 文件、4259 项 Vitest + 103 项 Node 契约全部通过**；`review-integration.log`／`review-integration-dev.log` 为 #218–#224 的 **11 项 PASS、零 FAIL、宿主退出码 0**；`review-browser.log` 五套全部通过，完整报告 `out/test/browser-runs/run-fBwxNP/`。前一节 4252 项及 run-GWQq4C 为第一次冻结点历史记录，最终交付按本节。预算、递归及全局订阅容量仍由 #244 处理，人工待验清单不变。

## #243 引用长文内部滚动与资源回收（2026-09-30）

**自动化证据**：浏览器 `readingEmbed` 以 1000 段长目标核对首／中／末真实绘制、首载累计创建量、窗口回收、同目标解析复用、回顶与面板关闭释放；`hoverPreview` 对 1000 段浮层做同样的首／中／末和 Esc 释放。卡片还测出 1000 项单列表的 1004 个 DOM 节点边界。数据见 [性能记录](../perf/2026-09-hover-preview-embed-performance.md)；定向单测覆盖外层滚动宿主、零高度外壳、滚动恢复被用户输入打断、图片迟到锚定、图片卸载与迟到结果、语言切换缓存失效及字节上限。最终 `compile` EXIT0、Vitest **4272/4272** 与 Node 契约 **103/103**（`out/test/ticket243/full-vitest-final-fixed.json`、`full-node-contracts-final-fixed.log`）；相关五套浏览器全绿（`out/test/browser-runs/run-FCc4F5/`）；真宿主筛选 **12/12 PASS、0 FAIL、退出码 0**（`.vscode-test/integration-dev.log`、`out/test/ticket243/integration-reference-fixed.log`）；样式历史基线及八项契约、file-tree 严格检查均通过。首轮宿主曾在 content 态读到 `textLen=0`，保留 `integration-reference-cached.log` 失败证据；补隐藏→显示公共红测后，显示态同步建立首屏窗口并通过同组宿主复测。以下仍是**用户待验**，不因自动化通过而勾选。

1. **长文与兄弟实例**：在同一笔记放两处指向同一篇至少 1000 段的引用，分别滚到中部和末尾，确认两卡片显示真实内容、位置互不串用；从 Live 切 Reading 再切回，确认各自位置和属性展开态恢复。浮层打开同一长目标并滚到末尾，确认仍可复制只读文字、Esc 和键盘焦点返回正常。
2. **回收与异步尺寸**：把父文档滚到卡片离开视口再滚回，确认滚动位置恢复且不闪出全文；在卡片上方图片迟到或加载失败、代码／公式／Mermaid 块完成渲染后，检查当前段落不跳失、深部不长期空白，滚轮到子滚动区边界后可继续滚父区。关闭面板重开，观察资源与图片重新装载正常。
3. **范围与环境**：章节／块范围引用只呈目标范围，同时保留全文引用定义的解析效果；短目标维持自然高度。分别在明暗主题、已启用 CSS 片段、Remote SSH 和物理鼠标滚轮下检查可见性、裁切、焦点与滚动手感。1000 项单一巨大列表仍会一次创建全部列表项，遇到卡顿时记录目标结构与环境。

本票未新增可绑定操作，沿用预览当前链接和打开目标入口；自动化未代替真实 IME、物理设备或用户视觉验收。

## #244 独占行卡片递归、直接来源与预算（2026-10-01）

**已做自动化**：共享路径、父来源、版本／范围／原文、跨目录缓存键、同 fsPath 刷新租约、树与面板限额及跨面板第 129 个 watch 目标有定向红绿；相关 258 项单测通过（`out/test/ticket244/related-unit-2.json`）。生产控制器 Chromium 以 A→B→C→D 和第四层占位验证逐层卡片绘制、B/C 独立滚动、内层先消费／到底接外层和零写回（`out/test/browser-runs/run-lVJ0HN/`）；单层旧卡片回归 `run-QVxTNv/`。真宿主 `host-recursive-attempt1.log` 验证 B/C 跨目录、C 未保存修改、B 改写子引用与恢复、深度 1／3 热更、父磁盘零写回、订阅回落；`host-self-cycle-attempt1.log` 验证 A→A 循环就地截断。编译 `compile-integration-case.log` 通过。以上是定向证据，不冒称全量回归或用户验收；完整预算驻留测量与最终回归以本票最终报告为准。

**待用户人工验收**：

1. 阅读与父 Live 各打开 A→B→C→D，分别在内层短文与长文处滚动；把内层滚至顶／底，使用物理滚轮核对外层接续、焦点与文本选择。设置页把层级设为 1，再改为 3，关闭并重开设置页核对回显与在场卡片热更新。
2. 在两处嵌入同一 B，分别滚动并切换模式，确认位置不串。让 B/C 分处不同目录，点 C 内链接、加载相对图片并用头部入口打开目标；在 B 中改掉 C 的引用后确认旧子树消失，撤销后恢复。
3. 准备 A→A、A→B→A 和同文件不同章节／块的路径，确认只截断重复祖先节点；增加大量并列引用直到预算占位，旧在场卡片仍可随未保存修改刷新。检查明暗主题、自定义 CSS 片段、Remote SSH 和长文视口回收后的可见性与滚动恢复。

本票不代表 #245 的悬停浮层递归、#246/#248 的混排与表格格内卡片、二期目标 Live 编辑或 PDF 已交付。新增的是已有引用自动展开，不新增可绑定命令，继续使用原打开目标与「预览当前链接」入口。

## #245 悬停浮层内递归、焦点与滚动（2026-10-01）

**自动化已证实**：单元测试以同一控制器钉住 B 根 occurrence／解析预算、B→C→D 来源与关闭释放、全文解析后按章节／块范围升级子卡片；原生 Chromium 中验证唯一浮层、卡片边条真实绘制、C 图片／双链以 C 为直接来源、C 滚到底后接续浮层、小窗口异步增高／收缩后的标题与打开入口命中、键盘 Tab／复制／Esc 返焦、blur／文档隐藏、面板原 `openAction` 与切模式关闭。真宿主定向「悬停递归：真宿主 B 来源、三层、关闭回收与零写回」1/1 PASS：B/C/D 真实读取，第四层占位，关闭订阅回落，父磁盘与 `appliedEdits` 为零。上述仅是自动化和定向证据，不等于用户已验收；完整回归报告以本票最终验证日志为准。

**待用户人工验收**：

1. Reading、Live 的 Ctrl／直接悬停、反链／出链面板及键盘预览各打开 A→B→C→D。确认只有一个浮层，内层卡片的文件名、边条、内容和打开入口可见；改为深度 1 后 C 成占位，恢复深度 3 后能重载。
2. 把 B 与 C 放在不同目录，C 内相对图片及链接应按 C 目录解析。选字复制、折叠属性、点击顶栏或卡片内入口后，父文档保持不 dirty；面板入口沿用原来的跳转目标。
3. 在小窗口四边、长短文与异步图片晚到时用物理滚轮验证 C→B／浮层→外层的边界接续。检查浮层没有大块末尾空白，标题和跳转入口未被裁切，明暗主题及 CSS 片段下边条仍可见。
4. 鼠标进入子卡片后停留应保活，键盘 Tab 进入内层后可选字、复制、滚动；Esc 返回先前焦点。切窗口、隐藏文档、切模式、关闭重开时旧订阅和资源应回落，迟到内容不得复活旧浮层。在 Remote SSH 与真实中文输入法环境再核对焦点和关闭手感。

本票不包含混排、列表／引用容器、表格格内嵌入、目标 Live 写回或 PDF；没有新增可绑定操作，继续复用「预览当前链接」和已有打开入口。

## #246 Reading 混排、列表与引用容器内嵌入（2026-10-01）

**自动化已证实**：单元测试（embedSlots/readingBlocks/embedCard/refExpansion/wikilinkEmbed/vaultLinkExtract）钉住占位识别同源对拍、occurrence 语法排除（代码/注释/表格/frontmatter）、占位与命中按 inner 计数配对、p 拆分/行内格式拆壳/列表引用落位/链接与表格不提升矩阵、宿主 validChildSource 混排/列表/引用准入与表格守卫、索引注释排除与混排边区间。原生 Chromium（mixedEmbed 7 场景 + readingEmbed 9 场景）：混排请求行内精确区间、前后文 p 绘制层可见、卡片 elementFromPoint 命中、横跨粗体拆壳后前后仍为粗体渲染、列表结构/编号/边条保真与宿主宽度不越 li/引用界、链接域与表格格内占位文本可见、卡片内容内混排升级孙卡（RefContentMount 路径）、同段双嵌入源顺序、零写回。真宿主定向「混排嵌入：容器内卡片、宿主混排准入与零写回」覆盖 5 个容器位装载、B 内混排 C 经宿主准入、C→D 既有递归、深度热更撤下/恢复、三文档零落盘与零写回。自动化通过不等于用户验收。

**待用户人工验收**：

1. 在 Reading 打开含 `前文 ![[B]] 后文`、同段多嵌入、跨行粗体/斜体、软换行的笔记，确认「前文 → 卡片 → 后文」布局、不向源文插入换行；Live 侧仍保持源文（#247 接入前）。
2. 无序/有序/任务列表、懒续行、blockquote 及组合内的嵌入：编号连续、缩进跟随、引用边条完整、任务框仍可勾选（主文档）；小窗口窄列下卡片不越缩进界、顶部文件名与打开入口可见。
3. 卡片与悬停内容内的混排嵌入能递归展开（深度/预算超限的降级一致）；链接文字域内与表格格内保持占位文本、点击走外层链接；明暗主题与已启用 CSS 片段下边条/文字/编号实际可见。
4. 悬停/滚动/选字复制全程父文档不 dirty；rename 一个被混排引用的目标后，正文各容器位的引用改写正确且别名/锚点保留；反链面板中混排引用的位置与片段正确，注释内引用不再出现。注意注释内的双链呈现是**有意的两侧行为分叉**（#246 落档，详见 [vault-index-backlinks.md](vault-index-backlinks.md) 的 #246 节）：Live 侧注释内 `[[链接]]` 的源码装饰仍可点击跳转（呈现层不剥离注释内链接），而反链面板不记录该引用（索引侧排除注释）——人工验收时勿当作缺陷报障。

本票不含 Live 混排（#247）、表格格内卡片（#248）、引用内容写回与 PDF；无新增用户可见文字与设置；无新增可绑定操作（复用「预览当前链接」与打开目标入口，评估记录见 keybindings.md）。

## #247 Live 混排与容器嵌入的精确源码显隐（2026-10-01）

**自动化已证实**：单元测试（liveEmbed 35 例）钉住混排/列表/任务/引用/懒续行 occurrence 挂卡与精确区间替换（前后文/标记/checkbox 不吞）、相邻文字不显形反例、同行双嵌入兄弟独立、链接文字域/表格格内/行内代码/注释排除矩阵、增量表（未闭合撤下/恢复重载/目标改写/窗口外映射）、宿主 key 口径（独占行区间 vs 混排精确区间）；wikilinkInteraction/wikilinkEmbed 同步更新（阅读观测面排除 Live 卡片壳残留、DOM 级 wikilink 计数随混排源文退场回 3）。原生 Chromium（liveEmbedMixed 9 场景 + liveEmbed 17 场景更新）：真实键盘 ArrowLeft 逐键进出与显形整行源文逐字节可见、真实 IME（CDP composition + 提交）修改混排 inner 前后文不动新目标重载、Enter 拆行撤卡保源文 + Backspace 合行恢复、卡片内选字/滚动壳/禁写 checkbox/右键零冒泡零写回、模式切换源文不丢、动态高度滚动稳定、StateField 层计数（无视口依赖）。真宿主定向「嵌入：Live 混排挂载与精确显隐——编辑撤销闭环与零误写」覆盖 5 容器位装载、B 内混排 C 递归准入、liveEmbedReveal 精确显隐（恰命中显形/相邻文字反例）、合成 IME 编辑（前后文逐字节保持 + 新目标错误分态 + 兄弟不牵连）、宿主撤销一步恢复、恰一笔 applyEdit、磁盘保真与面板关闭订阅回落；#222/#223/#246/#11 既有嵌入与双链用例随新契约同步更新后通过。自动化通过不等于用户验收。

**待用户人工验收**：

1. 真实 IME（中文输入法组合候选期）：在 `前文 ![[B]] 后文` 的 inner 内逐字输入/删改，确认组合期文本进文档、提交后前后文与行结构不动、卡片按新目标重载；混排位与其他行的嵌入卡片互不影响。
2. 物理鼠标：光标点击混排行前后文与列表标记处不显源；点击卡片头部/正文/禁写任务框/右上角打开入口，父编辑器光标与选区不动、无写回；卡片内选字复制、滚轮（内容超限高时先内滚后接续外层）。
3. 多 range 与跨行选区：Alt+多光标命中两个嵌入、Shift 拖选跨行跨嵌入，确认任一命中即显形且互不牵连；Ctrl+Z（宿主撤销栈）回退编辑后卡片恢复、无残留错误卡。
4. 动态高度：卡片内容装载/图片晚到/深度热更（embed.maxDepth 1↔3）时行号 gutter 与正文对齐、光标与滚动锚点不跳；模式切换 Live↔Reading 后 fm 展开与滚动位置共享恢复。
5. 真实中文输入法与 Remote SSH 下重复 1–2；明暗主题与已启用 CSS 片段下边条/前后文/checkbox 实际可见。
6. 链接域形态学病态边缘抽查：`![](url 内嵌 ![[x]])` 形态（嵌入标记落在链接 URL 域内）存在 **Live 挂卡 / Reading 不挂卡** 的观感差——Live 排除只覆盖方括号文字域（`linkLabelRangesInLine`），URL 域内不排除；Reading 侧整段按链接目的地解析不产嵌入。此为已知双向分叉之一（另一方向「误判为链接域 → 保持源文」已由形态学测试钉住），属病态边缘形态，人工确认观感可接受即可。

本票不含表格格内卡片（#248）、目标 Live 写回（#227）与 PDF；无新增用户可见文字与设置；无新增可绑定操作（复用「预览当前链接」与打开目标入口，评估记录见 keybindings.md）。

## #248 表格格内嵌入、转义映射与格区交互隔离（2026-10-01）

**自动化已证实**：单元测试新增 tableCellEmbed 21 例（decodeCellView 映射：转义管道偏移/多处累加/code span 内不解码/中文锚点 URL 编码原样；scanEmbedsInTableRow：解码 inner + 源码区间保真、别名管道不误切列（与 tableCells 切列对拍）、锚点/块引用/别名组合、同格多引用源顺序、跨格伪形态与 code span 字面量不命中、残缺容错；**P1-1 端点映射**：`]]` 紧贴 `\|` 与 from 侧紧贴形态的区间严格等于嵌入原文（红 3 例暴露旧映射多含 `\`）、全形态 slice 通用不变量），refExpansion/embedSlots/readingMarkdown/liveEmbed/vaultLinkExtract/vaultRename 各新增 #248 节用例（准入开放、宿主子来源对齐口径、占位重解析、格内挂卡发射与增量重建、索引边解码、rename 转义第二尝试与普通行语义不扩散；**P1-1 消费者一致性**：liveEmbed 嵌入表/发射区间、embedSlots occurrence 与提升宿主 dataset 锚点、vaultLinkExtract 边端点在 `]]\|` 紧贴形态下 slice 严格等于嵌入原文），既有「#248 前」边界用例随契约演进改写；全量单测全绿。原生 Chromium（tableEmbed 新套件 17 场景，多 page 布局稳定策略）：三枚格内卡的载荷解码语义与源文区间、卡嵌在网格格 mark span 内（cell 仍单 grid item、卡不越格、邻格可见）、真实键盘 ArrowLeft 进出显隐 + 显形源文可编辑 + 网格保持、真实 Tab 落点次格内容首与首格独立显隐、卡内真实指针拖选零格区零写回（对照普通格拖选建立矩形）、区域复制序列化父文档源文（`\|` 原样、目标正文不灌入）、Reading td/th 宿主与表格结构保真、长卡滚轮内层先消费到底接续外层；**审查补证轮（P1-2/P1-3）**：含嵌入格表格上的格区清空（恰一笔写、行列保持）、删行、删列（列数收缩、对齐保持）、拖排行（嵌入行升表头、`\|` 原样、分隔行跟随）、拖排列（嵌入列随移）、复制粘贴往返（转义源文铺开不双重转义不裸化、恰一枚 `\|`）；真实 IME（CDP composition + 提交）格内嵌入 inner 编辑（同格兄弟不动、新目标请求）、格内 Enter 写 `<br>` 一格一源行、Backspace 合回（撤销等价——Ctrl+Z 链路由真宿主 #223/#247 用例经 table.test.history undo 覆盖）、外部同步 doc.changed 在表格嵌入行改写（嵌入表旧条目撤下新条目重映射、转义保真、单次应用不重复）。真宿主定向「嵌入：表格格内双模式挂载与转义保真」+「嵌入：表格格内 rename 转义保真」：嵌入表 inner 解码、源文 `\|` 逐字节不动、三卡真宿主读取闭环（Live + Reading 双 host）、格内 rename 只改路径段（`\|` 别名与锚点保留、列结构不裸化）+ 撤销一步恢复、双零 dirty、零 applyEdit、面板关闭订阅回落。**删表、离屏重挂与模式切换下的生命周期自动化已由 #249 补证**（tableEmbed V1–V3 场景，见 #249 节）。自动化通过不等于用户验收。

**待用户人工验收**：

1. 真实 IME（中文输入法组合候选期）：在表格格内 `![[B\|别名]]` 的 inner 显形后逐字输入/删改，确认组合期文本进文档、提交后格内前后文与行列结构不动、卡片按新目标重载；同格另一枚嵌入不受牵连。
2. 物理鼠标：点击格内卡片头部/正文/禁写任务框/右上角打开入口，父编辑器光标与格区选区不动、无写回；卡片内真实拖选选字复制不出现蓝色矩形格区高亮；从普通格拖选（路径经过卡片）矩形高亮按格扩展不中断。
3. 格区操作回归：格区复制（含嵌入格）粘贴到其他编辑器确认输出 `\|` 转义原样；清空/删行列/拖排/格对格粘贴在含嵌入格的表格上逐项操作，确认结构编辑不破坏嵌入格与邻格（自动化已覆盖，人工确认观感）；Delete 覆盖嵌入格走清内容语义。
4. 窄列与主题：窄列（多列表格）下卡片、网格竖线、相邻格与跳转入口实际可见，无内层最小宽度撑破；明暗主题与已启用 CSS 片段下边条/前后文/卡片实际可见；卡片长文件名/长标题/长链接换行合理。
5. 真实滚轮：长内容卡片（超 embed.maxHeight）内滚动到底后继续滚动，确认接续表格外的正文滚动区（不卡死不跳）；各卡滚动位置独立。
6. 生命周期：删表、拖动行列、粘贴扩展、切 Live↔Reading、滚动离屏再回，确认卡片重新挂载正确、无残留实例（面板关闭后无泄漏订阅——自动化已钉，人工确认观感无重复卡片/闪烁；删表与离屏重挂的自动化矩阵已由 #249 补证——**注意 Reading 侧表格格内卡的内层滚动位置在外层滚动时会丢失，属已知缺陷，见 #249 节**）；索引与 rename 在真实工作区验证格内引用反链可跳、rename 后 `\|` 别名保留。
7. 真实中文输入法与 Remote SSH 下重复 1–3。

本票不含目标 Live 写回（#227）与 PDF；无新增用户可见文字与设置；无新增可绑定操作（复用「预览当前链接」与打开目标入口，评估记录见 keybindings.md）。

## #249 引用视图 1.5 期组合验证、资源实测与交付收口（2026-10-01）

收口票：跨功能组合矩阵、资源实测、集成启动器完成度对账缺口修复（测试基建）与文档收口。**1.5 期交付状态总口径：七张功能票（#242–#248）+ 本票均已实施且自动化通过，全部待用户人工验收；总票 #226 保持打开，不由本票自动关闭。**

**自动化已证实**：

1. **组合矩阵**（跨功能空白，各票单票用例之外）：浏览器 `refCombination.mjs` 三场景——RC1 表格×容器混排递归×长文（格内 B 的列表/引用内 C 混排升级、子请求按 B 身份出站、C 限高、滚轮最内优先）；RC2 同行三引用×多 range 双显×真实 IME 编辑未命中枚（恰一笔写、兄弟不动）；RC3 快速目标切换×乱序回包零交叉×迟到旧回包身份守卫丢弃。`tableEmbed.mjs` V1–V3（#248 遗留 P2-1 补证）：V1 整表删除后表条目/卡 DOM 回落、订阅保留无风暴（删除恢复语义——entry 状态库设计，随 dispose/LRU 淘汰释放）、外部恢复复用缓存零重发；V2 拖排行/列后表区间重映射（from/to 对齐移动后源文）+ 卡重挂装载 + 无请求风暴；V3 双侧离屏（Live 滚出 CM6 扩展视口 / Reading 滚出挂载窗口）卡 DOM 回收、表条目保留、滚回重挂内容重装载、Live 侧各卡滚动位置恢复（兄弟不串）。
2. **集成组合链**（真宿主，用例总数 244）：「引用组合链：未保存×快速切换×模式往返×销毁串联」——A 卡编辑推送时 B 卡 textLen 恒定（兄弟不串）、浮层 A→B 快速切换身份不串、浮层期间嵌入卡不被扰、模式往返后状态保持、父/目标零误写（appliedEdits 0）、面板销毁订阅整体归零。
3. **完整回归（本票提交树，merge main 前）**：compile 0；全量 vitest 4796/4796（单 worker 唯一 JSON）；node 契约五件套全过；浏览器全量 53 脚本（首轮 findPanel 三并发时序偶发、定向与全量重跑双确认，失败栈留证 `out/test/ticket249/findPanel-first-fail.log`）；**真宿主全量四片 244/244**（61×4 计划与 TIME 行逐片对齐、0 FAIL、退出码全 0——对账口径下的真实完成数，与此前 235 计划缺 6 被静默放行的形态对照）；双门禁（baseline + 八项契约）与 file-tree strict 全过。merge main 后最终树的全量验证计数见 FREEZE 与 merge 记录。

**CI 敏感性口径**：#222 限高与 #244「C 未保存刷新」两例在 CI（Linux runner）存在超时偶发，属 #215 CI 敏感性族环境 flaky——main #254 批次（71e6909）判别实验证实失败随 runner 池漂移（仅含 main.css 的分支上 #198 通过而 #222 挂），非产品回归；CI 偶发以重跑为准。
4. **集成启动器完成度对账（测试基建）**：判定语义（「零 FAIL 放行前核对完成数 ≥ 计划数」）随 `ce68e82` 进入基点；纯函数化与契约钉住由 main #254（`eb5983c` `evaluateHostReport`）完成。本票贡献根因链实证：真宿主探针显示 FOLDER（裸目录）启动下 #198/#199 首例即中断（0/2 执行、退出码 1，报告恰为对账判败形态），saved `.code-workspace` 启动（启动器默认）2/2 通过——saved-workspace 是该两例的正确跑法（已固化，无需外部脚本）。

**资源实测**（headless Chromium 生产控制器，逻辑预算口径，[性能报告](../perf/2026-10-ref-phase15-249.md)）：宽分支 12 目标 12 请求、视口挂载 5 卡、dispose 归零；40 枚同目标 occurrence 各独立请求计费、视口挂载 4 卡；模式往返 10 轮零重发（缓存命中 22/解析 2）；120 段长卡 200 次滚轮可见窗口峰值 16 块、滚动零重载；3 卡在场父编辑首键到出站 5ms、卡不失效。深链/长目标/预算边界沿用 #244。

**已知缺陷（#249 实测发现；均已随 PR #268 修复，登记见文末 #258/#259 节）**：

1. **Reading 侧表格格内卡内层滚动位置丢失**（跟踪 #258）：外层滚轮滚动时卡内虚拟化的高度稳定化平移把内层 scrollTop 吃掉（实测外层滚至 ~745px 时 180→0），离屏重挂后恢复 0。限定「表格格内 Reading 卡 × 外层滚轮」组合——Live 侧同链路与 Reading 普通嵌入块均正常（tableEmbed V3-OBSERVE 观测记录钉住现状；修复轮取证实证真因为 `reorderChildren` 移动表格块触发的 Chromium 表格重排静默重置，非稳定化平移，见文末节）。
2. **Reading 主视图底部 spacer 高度记录偏大**（跟踪 #259）：长文档（260+ 段）用户滚不进底部约 541px 区域（恒差实测，多轮滚轮净位移钉在同一平衡点）——#7/#243 虚拟化既有机制，与表格卡缺陷同族。

**待用户人工验收**（物理设备与真实环境；自动化通过不等于用户验收）：

1. **物理滚轮观感**：含嵌入卡（段落混排/列表/引用/表格格内）的长文档上真实滚轮滚动——卡内先消费、到底接续外层的手感；**原已知缺陷 1/2 已修复（PR #268），改为验证修复效果**：表格格内卡滚到中段后滚动外层再滚回，内层位置保持（滚动过程中也不应看到卡内跳回顶部）；长 Reading 文档可滚动到真实文档末尾（底部无滚不进区域；滚到真底后底部留白属已知残留，见文末节）。
2. **物理鼠标**：组合场景实操——表格格内卡上拖选（不触发格区）、格区操作（清空/删行列/拖排/粘贴）含嵌入格时结构稳定、拖排行列后卡片跟随且内容在、删表后无残影、撤销恢复。
3. **真实 IME（中文输入法）**：同行多引用的混排行上多选区显形 + IME 编辑另一枚（RC2 的物理复现）；表格格内嵌入 inner 的组合候选输入观感。
4. **Remote SSH**：引用视图全链路（悬停/嵌入/递归/反链跳转/rename）在远程工作区的可用性与延迟。
5. **1.5 期整体验收入口**：以 #242–#248 各节人工清单为准（本节不重复），全部标注「已实施、自动化通过、待用户验收」；总票 #226 待用户验收后由用户决定关闭；二期 #227（目标 Live 编辑）与三期 #228（PDF）分期边界不变。

本票无新增产品行为、用户可见文字、设置或快捷键（核对各票结论汇总无误：设置仅 #244 的 `embed.maxDepth`，快捷键复用「预览当前链接」）。

## 2026-10 编辑器操作批次（#236–#240，2026-09-30 实施收口）

查找替换重做、多光标、选下一处相同词、中文分词词级移动四族能力与多光标写操作兼容的整体验证条目。自动化矩阵见各票实现（`find.test.ts` / `findOptions.test.ts` / `nextOccurrence.test.ts` / `occurrence.test.ts` / `occurrenceCssContract.test.ts` / `formatInteraction.test.ts` 多 range 节 / `formatOperations.test.ts` 多 range 节 / browser `multicursor` / `multicursorWrite` / `occurrence` / `wordMotion` / `findPanel` 套件）；以下人工待验以真实 IME、物理键盘与鼠标路径为准。

- 人工待验：
  1. **查找替换全链路（#236）**：Ctrl+F 开面板、Ctrl+H 展开替换栏——三开关（大小写/全字/正则）嵌入查找框右缘（对齐 VSCode 原生），切换后匹配计数与高亮即时变化；**在选定内容中查找（☰，2026-10-01 资产接线）**：选中一段文字后 ☰ 可点（无选区时禁用灰化），开启后计数/导航/替换全部限范围、正文淡底标记范围、编辑后范围跟随、重新选择自动换范围，关闭面板即复位；按钮为图标形态——悬停显示功能名（SVG 资产已接线 ↑/↓/☰/✕/⇄/⇉）；计数「第 n 项，共 total 项」、无命中显示「无结果」、空查询计数区整体收起（不预留占位，键入即展开）且不标红；非法正则输入容器红边不崩溃；替换下一个（Enter）光标落到下一处、全部替换整批完成且**宿主撤销一次全部回退**（正则替换使文本变短时高亮也要即时清零——2026-09-30 验收回归已修 mapPos 越界残余）；F3/Shift+F3 跨越全文循环；关闭面板后同词重开计数即重算（2026-10-01 修复：曾残留为 0）；阅读模式同样可查找（正文命中块有块级高亮，无高亮为缺陷——2026-09-30 验收反馈项）、替换栏不展开（只读）；选项状态关闭重开 VSCode 后保留（工作区级记忆）。
  2. **多光标基础（#237）**：Alt+点击在任意正文处添加/移除副光标（点击已有光标处移除）——**打字必须仍进编辑器**（2026-09-30 验收回归：真宿主 Alt+mousedown 可能把窗口焦点交给宿主菜单层致键入落宿主快捷键，已加 mouseup 焦点追回防御，真宿主复验为准）；Ctrl+Alt+Up/Down 逐行添加（短行钳制到行尾）；多条光标同时键入（含中文 IME 逐字上屏各光标同步）；Esc 一次收敛回单光标；链接文字上 Alt+点击不触发跳转（只加光标）；表格格内 Alt+点击不进格区拖选（altKey 让路），两个格内光标并存时可同步键入；设置页关闭「多光标」后 Alt+点击回到普通单击跳转光标。
  3. **选下一处相同词（#238）**：无选区按 Ctrl+D 先选中光标所在词，连按逐处追加选区并成为活动光标（到文档尾回绕）；会话期间**查找选项条**在场可点击切换（切换即按新选项重建会话，不抢编辑器焦点）；Esc 先关选项条（选区保持）、再一次收敛多选区；Ctrl+K Ctrl+D 两段弦跳过当前；Ctrl+Shift+L 一次选中全部相同词后可直接多光标键入（一笔撤销整批回退）；主查找面板打开时不出选项条（闪烁面板开关替代）。真实键盘与 IME 手感聚焦：两段弦的 1.2 秒前缀窗口内接续第二段的节奏、选项条按钮的真实鼠标点击与悬停反馈、多光标键入时中文 IME 候选在各选区同步上屏的观感。
  4. **中文分词词级移动（#239）**：Ctrl+Left/Right 在连续中文段按词切分逐词跳转（预设 Intl.Segmenter），英文数字段移动与 VSCode 原生一致；**中英无空格连排**（如 `abc中文`）从英文侧移动先停在交界（2026-09-30 验收修订：不再把中英混合串当一个词整块跳过），中文段再按分词逐词走；Shift 变体逐词扩选；设置页「中文分词」分页切换 jieba 引擎（按需下载，失败回退 Intl.Segmenter 并提示）后移动粒度变化；表格格内词移动与 Tab 格导航共存。
  5. **多光标写操作兼容（#240）**：多选区下按 Ctrl+B（或点快速操作条粗体）各选区独立包裹/取消——一处加粗一处取消可并存；**宿主撤销一次整批回退**；跨行选区包裹逐段语义与单选区一致；多光标下标题/列表等结构操作只作用主光标行、其余光标保持；Tab 多光标行并集缩进、Shift+Tab 回退；列表行 Enter 延续与退格清层在多光标时不接管（走默认行为）。
- 已知边界与衔接：多光标修饰键恒为 Alt 无切换（Ctrl+点击为链接跳转，CONTEXT.md 产品边界）；表格格区 region 与 CM6 多 range 正交，region 存在时多光标操作退化为单选区语义；frontmatter 成型头区不进入多光标（选区引导既有边界）；独行块级图片吞指针（含 Alt+点击）；格式操作多 range 下变更重叠的选区保守丢弃（同一行内两处独立计划的重写区间交叠时，后者不变更、选区原样保留——罕见边界，产物可预期）；选词会话档在创建时决定、存续期间不漂移（面板开沿用面板档、面板关有选区沿用记忆档、空选区用敏感+全字 override 档）。

## 2026-10-01 验收跟进：代码选区、Alt 输入与阅读精确高亮

本节更新前文的阅读块级高亮与 Alt mouseup 追回验收口径。三项已完成本地修复和代理自动化验证，**用户验收未完成**。

- **代码块选区可见性**：用户从 `wt-pr` 按 F5，夹具 `12-素材-替换块回源.md` 第 39 行反馈拖选与 Shift+方向键无效。真宿主观测证明选区有效，但 `drawSelection` 位于正文背景下，被不透明代码行底色遮住；仅断言选区状态和 computed 底色不能发现此问题。现在在代码文字层补绘 `.vsidian-code-selection`，颜色同引宿主聚焦/失焦选区变量，支持副选区；多光标关闭时补绘退出，继续原生选区。
- **选区回归归属**：首次引入为 `8a3593ad1c5b8242033ca37a7b583e039f23bde0`（#237，默认装配 `drawSelection()`）。其父提交 `dc9d68a` 的真实鼠标/键盘选区像素正常；该提交失败，临时只移除 `drawSelection()` 又恢复。此前 `521f008` 已是引入提交的后代，不能作未回归基线。12 次历史对照及报告留在 `.scratch/241-acceptance/selection-history/`，完整归属写入临时交接回执。
- **Alt+点击后键入**：真宿主失焦发生于 Alt keyup，鼠标按下/松开时仍聚焦；旧 mouseup 防御时机过早。现在仅消费已用于添加光标的 Alt 释放事件，单独按 Alt 继续交给宿主菜单。代码块选区遮挡与此问题是两个独立根因。
- **阅读字符高亮**：用户同意全部命中浅黄、当前命中深橙，callout/引用块只标命中文字。源匹配区间映射到已挂载块的可见文字；隐藏目标、图片属性、已渲染公式等源码命中仍计数，不误标相同可见文字。滚动重挂载、代码卡重绘与模式切换恢复字符标记。旧 `.vsidian-reading-find-hit` 和四个 `--vsidian-find-*` 变量仍可供片段使用，旧块底色入口默认透明。

验证：`npm run compile`；全量单测 4582 项 + 启动器/门禁 104 项；浏览器全批 47 套中 46 套通过，新增 findPanel 用例因未固定旧光标参考位置失败，补齐前置后 findPanel/multicursor 定向复测通过；宿主定向回归 12/235 项通过；历史样式基线复验、完整契约检查、文件树 strict 校验均通过。样式基线为 v0.4.0 / `75c3df79074bdeaec0f02a38d40124f0cd66f857`，未发布入口另以 `d56380f` 对照。未运行全量集成回归或安装态回归。

日志位于 `wt-pr/.scratch/241-acceptance/`；浏览器报告为 `out/test/browser-runs/run-Bud3wQ/`（首轮完整批次）与 `run-KEuACF/`（定向复测），宿主报告为 `.vscode-test/integration-dev.log`。既有代码块诊断探针的文件树漏项一并补登记，未改探针内容。

人工待验：重启 `wt-pr` 的 F5 宿主后，复测夹具第 39 行的实际拖选/Shift 扩选；Alt+点击两个表格格内光标后输入（含中文 IME）；阅读视图中普通段落与 callout 的字符级高亮观感。以上不得因代理自检通过标为用户已验收。

## 2026-10-01 验收跟进：阅读查找的隐藏源码反馈

用户同意接入只读源码浮层：阅读表格中查找 `|` 等未绘制的源码字符时，不再只有计数变化。该机制独立于 Live 的 #251 命中回源，**不改阅读块的渲染形态，不写入文档**。

- **显隐**：当前匹配有任何部分未映射到可见文字，就在所属块旁显示原始源码行、行列位置和只读标识；同一源码片段内的全部命中浅黄，当前命中深橙。完全可见的匹配继续字符级高亮，不保留浮层。匹配集与计数不变，成型 frontmatter 仍按既有口径排除。
- **布局与焦点**：浮层挂在阅读滚动容器外，以 fixed 定位覆盖显示，出现/收起不改变下方段落位置、表格高度或正文滚动高度。查找输入保持焦点；切换匹配原有的定位滚动仍可能移动正文。靠窗口边缘自动换位置，离屏/回收、关闭查找、切 Live 与销毁时清理。
- **有界与安全**：只显示当前源码行中命中附近的有界片段，长行以省略号截断，保留 Unicode 代理对；跨行命中的首个换行以 `\n` 显示。源码只经文本节点写入，不解析其中 HTML。降级 frontmatter 的可见源码直接高亮；引用链接按全文定义判定，长围栏后续分片按正文映射。
- **样式与操作**：新增公开入口 `.vsidian-reading-find-source` 及其 header/location/readonly/code 类，共用既有四个查找颜色变量；新规则用 `:where()` 保持裸类片段可覆盖。用户文字经双语字典。浮层为自动反馈，未新增按钮或可绑定操作，沿用查找导航和关闭入口，评估见 `keybindings.md`。

自动化路径：`readingVirtualView.test.ts`、`findPanelCssContract.test.ts`、`protocol.test.ts`；browser `findPanel` 的真实像素、无布局位移、焦点/模式清理、移动视口与 900 项虚拟挂载；集成宿主的“隐藏源码浮层真实绘制、导航与模式清理”用例。

最终验证（2026-10-01）：`compile` 通过；全量单测 213 文件、4596 项 + node 104 项通过；浏览器 47/47 套通过（`out/test/browser-runs/run-znFE9D/`，111.16 秒）；1.86.2 独立桌面宿主定向 13/236 项通过；样式基线复验、八项完整契约与 file-tree strict 通过。日志均在 `.scratch/241-acceptance/reading-source-final-*.log`。明暗/窄屏截图已检查；未跑全量集成、安装态回归或真实 IME 验收。构建测试中既存的 `getState` 空返回桩改为显式 `undefined`，未修改生产键位逻辑。样式条目计数快照随新增入口更新，历史基线/检查器/CI 均未改。

人工待验：从 `wt-pr` 重启 F5，阅读夹具表格查找 `|` / `---`，逐项观察原始行与当前字符；换查可见表格文字时浮层应收起，下方段落不因浮层显隐跳动。继续验收长行、窗口底部/窄窗口、关闭查找与切模式后的清理。代理自动化不替代用户验收。

## 2026-10 命中显形（#251，2026-09-30 实施，并入 PR #241）

查找与选词命中落在装饰隐藏区（表格网格竖线与分隔行、转义符、块级公式/Mermaid/代码卡片/独行图片源码）时的最小源码回显。自动化矩阵：`hitReveal.test.ts`（显形计划纯函数与活跃命中集状态机，17 例）、`hitRevealDecorations.test.ts`（构建层与 jsdom DOM 层行级/块级显形与恢复，15 例）、browser `hitReveal` 套件（真实键盘：搜索命中 grid 行回源与关面板恢复、面板词 Ctrl+D 选区落竖线、停驻与离开恢复、块级公式回源、编辑选区硬边界）；修复项：#238 选词会话结束检测判据（`Transaction.selection` 运行时为 undefined 而非 null，旧 `!== null` 恒真——纯 effect 事务曾被误判为选区变化结束会话，本批 effect 事务接入后暴露并修正为 `!== undefined` + 内容比较）。

本节“阅读模式呈现零变更”仅指 #251 原实施范围；阅读侧后续变更以以上 2026-10-01 字符高亮与隐藏源码反馈两节为准。

- 人工待验：
  1. **行级混合观感（票面明确交由用户实测定夺）**：准备一个三行以上表格（如 `| 词 | 数量 |` / `| --- | --- |` / `| 苹果 | 3 |` / `| 香蕉 | 4 |`），Ctrl+F 搜索只命中其中一行数据行的词——观察**该行回源带竖线、其余行保持网格**的混合观感（一行内竖线可见与上下行网格边框并存的视觉协调度）；同表现感在「命中表头行」「命中分隔行（搜 `---`）」「表内两行各自命中」等分布下逐一过目。若混合观感不可接受，阶梯回退方案（表内 ≥2 行命中退整表）为后续调整项，本票不做。
  2. **转义符与转义竖线显形**：文档含 `\*literal\*`（表格外）与格内 `\|`——搜索命中触界显形（浅色反斜杠暴露），与既有「光标/选区触及显形」并存不冲突；光标触及与命中显形同时发生时呈现一致（同为显形态）。
  3. **替换块回源恢复**：块级公式 `$$…$$`、Mermaid 围栏、代码卡片、独行图片各自的源码内含搜索词——命中期间该块回源（源码与命中高亮可见），Esc 关面板或会话结束后恢复渲染，无残留（零粘滞零记忆）；块内命中与块外正文命中并存时只回源相交块。
  4. **关面板停驻体感**：搜索词只在竖线/分隔行上（如搜 `|`），当前命中选区落在隐藏结构文本处按 Esc——该行保持显形（光标不落在隐形文本上），方向键把选区移出后行恢复网格；停驻期间在别处键入编辑同样结束停驻。
  5. **编辑选区零回归（硬边界）**：无面板无会话时，点击表格格内、跨行拖选覆盖表格、全选文档——网格行竖线一律不显形（显形只认命中触界）；正常表格编辑（格内输入、Tab 导航、拖选格区）行为与本票之前完全一致。
- 已知边界与衔接：行内公式 `$…$` 与行内混排图片不参与命中回源（票面覆盖清单钉住块级公式与独行图片）——**2026-09-30 验收修订（用户认可）**：当前命中恰落在行内公式内时，查找定位的选区跟随（findLocate）会把选区送进公式区间，触发 #59 既有「选区触及显形」通道而回源——这是两条既有通道的正确叠加（渲染 widget 上画不出命中 mark，回源后命中高亮自然可见），非命中显形通道的越界；命中集口径不变（`hitIntersectsRange` 只收块级，行内公式不因别处命中回源）；阅读模式呈现零变更（块级淡橙高亮既有通道不变）；匹配集与计数语义零变更（隐藏区照常计数）；frontmatter 成型头区维持排除不进入；#238 会话结束检测判据修正的连带面——纯 effect 事务不再误结束选词会话（此前任何面板重算若恰逢会话在场会误杀会话，属潜伏缺陷修复）。
- 验收遗留（2026-09-30 夹具反馈，既有缺陷非本批次引入）→ **已修复（2026-10-01，#252）**：**格区拖选的左上格光标**——跨格拖出矩形格区时（tableRegionSelection），CM6 选区被有意折叠为左上格的单光标（防 pointerup 原生结算覆盖格区事务），视觉上左上格会显示这枚光标。修复取视觉让位方案（折叠形态与判定矩阵不动）：格区在场期间（拖动中与松手后）蒙版是唯一选区呈现——绘制光标、原生 caret（多光标关闭路径）与零宽锚点格假光标三条呈现路径一并让位，单击/失焦/编辑清除格区后光标恢复；`region-drag-caret-yield` / `region-drag-caret-yield-empty` 浏览器场景钉住两态两形态与恢复（CSS 关键规则由 `editorChromeCssContract` 源文本钉子钉住）。

## frontmatter 卡片折叠与列表点号层级（2026-10 验收反馈修复）

两项用户报告缺陷：① frontmatter 属性卡片此前无折叠能力（用户要求与代码块同交互：整卡头部热区 + 右上折叠按钮）；② 实时预览无序列表点号全层级实心，与阅读视图的层级点号（二级空心、三级方块）不一致。修复规格见 [frontmatter-table.md](frontmatter-table.md)「卡片折叠」节。

- 自动化已证实（2026-10，独立工作树 `codex/fm-fold-list-bullets`）：折叠交互与装饰语义（frontmatterInteraction / liveDecorations / readingFrontmatterFold 单测）、双视图折叠 CSS 规则钉住（frontmatterPaintCssContract / listMarkerCssContract）、真实鼠标折叠链路（浏览器 frontmatterTable 套件——chevron/热区/浮层联动/阅读收起）、真宿主绘制层探针（集成「frontmatter 卡片折叠」用例 paint.fm——行数归零/收起计数/双视图各持/零写回）。
- 人工待验：
  1. **折叠手感（双视图）**：实时预览中点击属性卡片标题栏空白处或右上 chevron 收起——只剩标题栏一条且自身带完整边框圆角，正文紧跟其后无缝隙；再点展开恢复表格。阅读视图同款操作。收起状态不写文件（切回源码模式/重开文件恢复展开），两视图折叠状态互不影响。
  2. **收起态让位**：收起后「修改」与删除按钮消失（只剩折叠钮）；未修改的源码浮层随折叠关闭。
  3. **点号层级观感（双视图对照）**：同一份含三级嵌套无序列表的文档，实时预览与阅读视图点号一致——一级实心圆点、二级空心圆点、三级起实心方块；光标进入实时预览列表行时源码标记显形、伪点号让位的既有手感不变。

## Live 属性源码、删除和降级高亮

- **浮层与键盘**：从标题栏铅笔打开，在明暗主题及窄面板中查看行号、色板和视口边缘；拖下缘加高，长 YAML 在内部滚动；拖回三行下限再增行，应恢复自动撑高。浮层在按钮上方时，拖高松手再增行，顶边不动。输入后看正文仍未改；修正校验错误后按 Ctrl/Cmd+Enter 保存，并在正文撤销一次。
- **草稿与外部回流**：Esc、外点和再次点铅笔应显示三选确认；分别体验保存、放弃、取消。确认框打开时按 Ctrl/Cmd+Enter 应保留确认框且不写回。在另一编辑器改动同一头区时，干净草稿自动跟随，有改动时先保留并可重新载入。
- **空头区、删除与复杂 YAML**：清空后保存，检查两道围栏和空卡片仍在。删除须二次确认，撤销恢复原块。保存嵌套映射，再在 Live、阅读及展开的悬停/嵌入属性区检查全彩源码与两条淡围栏。

## #258/#259 Reading 底部恒差与表格格内卡滚动丢失修复（2026-10-01，PR #268）

#249 节登记的两项已知缺陷的专项修复（独立工作树 `fix/258-259-reading-virtual`，diagnosing-bugs 纪律：先红回路取证再修）。

**根因实证**（红回路 → 浏览器取证 → 修复）：

- **#259** 双根因：漂移重估判据 `!elements.has(i)` 覆写已实测回收块（违反「回收后保留实测」契约，校准中位数随窗口摆动形成估计↔实测翻转闭环）+ 主视图缺 atBottom 末尾意图保持（#243 两道保护只对外部宿主生效）；浏览器实测恒差 4545px → H1 修复后 95px → 双修复后 **0.0px**。锯齿翻转形态签名排除 margin 折叠静态假说。
- **#258** #249 时点归因（稳定化平移吃掉）被七次浏览器取证**推翻**：滚轮从未落在卡 scrollEl 上、scrollTop 零 JS 写入、卡壳元素同体——实证真因为 `reorderChildren` 无条件移动全部挂载块触发 Chromium 表格布局重排**静默重置** td 内滚动（无 scroll 事件；CSS 缓解全部无效），触发点恰为挂载窗口下缘越过表格底（外层 ~720px ≈ 观测 ~745px）。

**自动化已证实**：单测新增「#259 恒差」两例（覆写钉/净位移钉，jsdom 区域异质高度桩）与 refContentInstance 三例（滚轮穿过不丢恢复值/静默重置停歇恢复/回收保存最后已知值）及 reorder 最小移动四例（移动计数 spy：旧实现 29/42/40 次必红 → 新实现 0）；浏览器 V3-OBSERVE 升级硬断言（甲 180±8/乙 60±8）并新增在场阶段逐轮不归零断言；新套件 `readingBottomReach`（末块可见/spacer 收缩至 0/恒差 ≤2px/到底不回退）登记进调度。回归：vitest 全量 4844 绿（构建产物就位后）、浏览器全量 55 套件绿（154s）、node 契约五件套与样式契约双门禁过、compile/tsc 过。#243 契约红线（窗口差分/末尾意图/锚点补偿/回收保留实测/#7 图片晚到）与 #248 契约（场景 E 滚轮接续、格区交互隔离）逐项未回归。

- 人工待验（物理设备；自动化通过不等于用户验收）：

  1. **长文档滚到底（物理滚轮）**：几百段的长笔记切阅读视图，持续滚轮到底——文档最后一段应能滚进视口（此前底部约 541px 滚不进）；滚到底后继续滚轮不再有「内容不动只有空白」的行程。已知残留：滚到真底后底部仍有约 330px 留白（静态测量分量，内容可达性不受影响），观感是否可接受待用户反馈，必要时单独开票。
  2. **格内卡滚动保持（物理滚轮）**：表格格内嵌入卡滚到中段后滚动外层正文（卡可滚出视口再滚回）——卡内位置应保持（含滚动进行中不跳顶）；对照普通独占行嵌入卡与实时预览侧行为一致。
  3. **滚轮接续手感回归**：长内容卡内滚到底后继续滚动接续外层的手感不变（场景 E 契约未动，物理确认观感）。

本修复无新增设置与快捷键；CHANGELOG 已记两条用户可见修复。
## #255 承诺下界降至 VSCode 1.82.3（2026-10-01）

用户决策（2026-10-01）：已承诺最低版本从 1.86 下调至 `^1.82.3`，验证矩阵切换到 1.82.3、放弃 1.86.2 矩阵。主张口径为**最低已验证版本 1.82.3**（1.82.0–1.82.2 与 1.81 系列未实测）；分层证据与未验证项见 [ADR 0001 增补](../adr/0001-vscode-186-remote-support.md)。

- 自动化已证实（2026-10-01，独立工作树 `test/255-1823-lower-bound`，基线 main 96cab53）：
  1. **安装态全量回归**：engines `^1.82.3` 的 VSIX 实装进 1.82.3 Windows 宿主（安装门槛、CLI 注册链路真实走通），244 项全量集成全绿、全部取得终态（打开/编辑/保存/重开/设置页/KaTeX/Mermaid/图片绘制探针）；1.86.2 安装态对照复跑同样 244/244 全绿。
  2. **空窗口自动激活**：1.82.3 上 `contributes.commands` 自动派生激活生效、设置页可打开。
  3. **类型面**：`@types/vscode` 1.82.0 全源码 typecheck 通过；vsce 打包门禁强制 types ≤ engines；三启动器默认宿主与 engines 同版由 testHost 契约测试钉住。
  4. **CI Linux 首跑（PR #277，2026-10-01 补录）**：矩阵切换后首个 CI 轮在 Linux runner 完成，必需检查全绿（unit、core 四分片集成、browser、style-contract，均 @1.82.3）；第五敏感组按 #272 名单登记的 #129「CSS 导入刷新 CI 超时」模式挂红（#244 同轮通过），属该组豁免设计内的已知抖动，与宿主版本无关。原「CI Linux 首跑」未验证项销项。
- 人工待验（降版发布前建议完成；无法执行的环境保持「未验证」口径，不假称通过）：
  1. **1.82.3 真装环境核心链路**（在有 1.82.3 宿主的机器上）：VSIX/市场安装 → 打开 Markdown → 编辑保存 → 重开回读 → 设置页改设置生效 → 公式、Mermaid、图片与高亮配色观感（`color-mix()` 颜色混合在 Chromium 114 的呈现）。
  2. **真实 IME 与物理鼠标**：中文 IME 组合输入（Live 正文、表格格内、查找框各一处）；双链/出链与普通链接的 Ctrl+点击跳转；表格格区拖选与行列把手拖动；右键菜单开合与子菜单；图片弹窗（缩放/平移/另存）；工具栏三态切换与刷新按钮。
  3. **Remote SSH（可选，按口径）**：用户真实环境为 1.86 客户端（≥1.82.3），不受降版影响、无需重测；若要主张「1.82.3 客户端 + Remote」组合，需在真实远程环境装 1.82.3 客户端补打开/编辑/保存/图片/双链跳转最小烟测，在此之前该项按未验证记录。

## #298 引用视图设置组与悬停总开关（2026-10-02）

**自动化已证实**：单元测试钉住 `hover.enabled` 注册（默认开、非法存量恢复默认）、注册表与设置页组内顺序（总开关 → 直接悬停显示 → 嵌入层级 → 嵌入高度）、embed 两项迁组后「显示」组不再收录、组标题图标 aria-hidden 纯装饰、总开关回显与 settings.set 持久化、词条改名与旧描述句不再成立，以及 hoverPopup 门控组合（总开关关闭时进入链接不建待开计时、显式 spec 路径与补按 Ctrl 共用入口被拦、leave 安全、键盘命令同辖静默（2026-10-02 用户裁定扩权跟进）、缺省视为开、重开恢复）。原生 Chromium：设置页七组标题图标 16px 绘制与引用视图组内文案呈现/开关真实保存链路；阅读正文真悬停在开关关闭后不弹浮层且零读取请求（与开关开时的浮层绘制命中形成对照）；Live 直接悬停/Ctrl+悬停/悬停中补按 Ctrl/反链面板四路径全拦 + 键盘命令同辖静默（扩权跟进）+ 重开恢复；readingEmbed 全套件在 `hover.enabled=false` 下回归通过（正文嵌入不受总开关影响的端到端证据）。`npm run check:stylecontract` 八项检查与基线复验通过（本票无新增类名/CSS）。上述仅是自动化证据，不等于用户已验收。

**待用户人工验收**：

1. 设置页「编辑器」分页确认「引用视图」组位置（图片组之后、中文分词之前）、组内四行顺序与图标观感——图标为占位字形（复用索引维护的链环 path），正式图标由用户后补后仅替换数据。
2. 物理鼠标实测总开关关闭后的全域悬停静默：阅读正文、实时预览（直接与 Ctrl 两种触发、含悬停中补按 Ctrl）、反链/出链面板条目全部不弹浮层；正文嵌入卡片照常呈现；重开总开关后各路径恢复。
3. 改名条目「实时预览中直接悬停显示」的新标题与新描述在中英文界面下的措辞通顺性（描述已重写，不再含「其他视图始终直接悬停」旧表述）。

## #299 跳转目标提示（2026-10-02 实施待验收）

**自动化已证实**：单元测试钉住 `hover.targetTip` 注册（默认开、独立于总开关不登记依赖、组内顺序总开关 → 直接悬停显示 → 跳转目标提示 → 嵌入层级 → 嵌入高度）、设置页分组呈现，宿主轻量解析 `resolveHoverTargetTip` 的路径口径矩阵（双链/普通链接/面板直接目标三形态、`#标题` 与 `#^块id` 锚点源码形态、本文件锚点带完整路径、多根工作区相对所属根、无工作区相对文件目录、not-found/escape/断链失败、图片目标照常返回路径、全程零正文读取），以及 targetTip 模块生命周期（延迟发请求、解析失败静默、成功与失败缓存零重复请求、leave/浮层联动/脱树/Esc 收起、持焦 Esc 还焦、联合域保活）。原生 Chromium（`test/browser/targetTip.mjs` 10 组场景）：行为矩阵逐行（默认组合无 Ctrl 出提示含绘制层实底与几何断言、补按 Ctrl 即消、浮层将现不出、Reading/面板/浮层内子引用不出、总开关关全域出、图片目标出、提示开关关不出）+ 消失三路（指针离场/持焦 Esc/滚动捕获覆盖虚拟化回收）+ 缓存与零浮层读取、零写回断言。`npm run check:stylecontract` 八项检查与基线复验通过（提示复用统一 tooltip 体系类名与 CSS，本票零新增类名/样式入口）。上述仅是自动化证据，不等于用户已验收。

**待用户人工验收**：

1. **物理鼠标悬停时序与观感**：真实鼠标在实时预览链接上短暂停留后出现目标路径小浮标（与统一悬停提示同观感：浅底深字/深底浅字随主题）；快速扫过不闪烁；提示位置贴链接下方、贴近视口底缘时翻到上方。
2. **多根工作区路径口径**：多根工作区中悬停跨目录引用，提示路径相对其所属根显示；无工作区单文件打开时相对当前文件目录。
3. **提示与浮层的衔接节奏**：悬停中补按 Ctrl 时提示消失与浮层出现的衔接无两层信息叠加；总开关关闭后全域悬停只见提示不见浮层。
4. **面板与阅读模式实测**：反链/出链面板条目、阅读正文链接在总开关关闭时的提示呈现与路径正确性。

## 富文本粘贴与兼容收口（#305–#308，2026-10-03）

**本批次已完成本地实现与统一分支完整自动化，人工验收仍未完成**。规格为 [rich-text-paste.md](rich-text-paste.md)，操作说明见 [features.md](../features.md#富文本粘贴与撤销)。以下自动化均由代理执行，不视为用户已经验收。

| 场景 | 已有自动化证据 | 人工状态 |
| --- | --- | --- |
| Reading → Live | 生产 Reading 原生 Ctrl+C 携 plain+HTML，直接粘贴生产 Live；标题、粗斜删除、链接、列表及替换历史通过 | 待物理选区、键盘与阅读长内容实测 |
| 外部浏览器 → Live | 实际 MDN 文档选区原生 Ctrl+C 后直接粘贴；键盘/菜单、代码与链接语义通过；来源与获取方法保存于 `test/browser/fixtures/rich-paste/mdn-strong-native.json` | 浏览器自动化已证实；其他真实网页仍待用户实测 |
| Word / Google Docs → Live | 手写包装及内联标记形态回归通过 | **未取得真实软件样本**；不得将形态 fixture 视为软件兼容验收 |
| 原始 Markdown → 纯文本 | 原生复制后 Ctrl+Shift+V 原样插入，单次撤销通过 | 待物理快捷键和右键复测 |
| 设置与操作 | #305–#307 覆盖改绑/清空/恢复、询问选择与记忆、取消/Esc、设置持久化回显与灰化保值；#308 warning 随改绑提示通过 | 待真实设置页与重开确认 |
| 上下文与安全回退 | #306–#307 覆盖代码/表格原规则、独立图片优先、危险 URL、公式/图片降级；#308 验证多选区分发不一致时淡红回退和单次撤销 | 待真实代码、表格与多光标粘贴手感确认 |
| 宿主历史 | #307 真 VSCode 1.82.3 覆盖 A/B/C、替换选区、连续粘贴、前后输入、快速 Undo/Redo、源码切换及两个面板回流 | 待物理快速撤销与真实 IME 确认 |
| 四类轻提示 | #308 完整视口截图覆盖成功、首次撤格式、图片 warning 与回退 error，绘制可见、不抢焦点、底中定位通过；#305 覆盖主题/片段/窄屏/减少动画及宿主通知独立 | **默认数值与观感待用户验收** |

#308 原始证据已复制到统一工作树 `out/test/rich-paste/ticket-308/`：单元首红/完整红/定向绿日志、`browser-first/` 首轮失败报告、`browser-native-green/` 实际外部来源绿报告及完整截图。首轮兼容失败为 Windows native plain 以 CRLF 提供而新断言直接比较 CM6 LF，修正期望后通过；原始剪贴板快照保留。此前 #305–#307 的完整报告由统一工作树 `out/test/rich-paste/ticket-305/`、`ticket-306/`、`ticket-307/` 承接。

**对齐 main 前的旧基线结果**：产品提交 `0aa321fa08350d268942ae31059d7ca54923e27e` 编译通过；244 文件/5049 条 vitest 与 118 条启动器契约全绿；61/61 浏览器套件通过；VSCode 1.82.3 默认单宿主 `all` 248/248 集成通过，包含四项敏感用例。原生剪贴板/菜单/询问记忆、实际 ACK 后反馈及 A/B/C、快速历史、多面板和源码模式通过。样式历史基线复验、八项门禁、文件树严格检查及差异格式检查通过；此批旧证据保留在 `out/test/rich-paste/final/` 与 `out/test/browser-runs/run-RunAu7/`，不作为新 main 组合的通过依据。

**对齐最新 main 后的终局结果**：分支普通 rebase 到 main `15007032a81bdc25182953d81dea62bc1160f402`，新产品提交 `6962b6e1a936782168cb4c58519c4aa568397fad` 编译、246 文件/5214 条 vitest、118 条 node 契约、64/64 浏览器及默认单宿主 `all` 252/252 集成全部通过。两个 native 剪贴板宿主在新组合中再次通过询问/模态绘制、实际 ACK 后提示及完整历史矩阵；样式历史基线、八项门禁、文件树严格检查与差异格式检查通过。保留 main 的引用视图组、设置页恢复及引用块表格行为；新报告位于 `out/test/rich-paste/final/main-sync/` 和 `out/test/browser-runs/run-Sh2bSp/`，`final/summary.json` 分开登记旧结果与 `afterMainSync` 新结果。

首次完整浏览器设置页外框断言因 `0.094px` 的原生整数滚动余量失败；修复验证采用一设备像素外框容差，并严格检查内部标题、控件、颜色及命中。真实生产滚动未改。审查发现的来源实体、图片含文本提示过早、透明祖先误报绘制问题已修复并保留红绿证据；询问问句/三按钮的实际宿主绘制与透明祖先负例保存为 `final/review-dialog-host-paint.json`。首次失败与最终绿报告分开记录于 `final/summary.json`，不将定向通过或四片首轮与默认单宿主终局混用。独立审查的最终复核由根会话记录，人工待验项保持如下。

人工验证按以下路径执行：

1. **真实来源与转换范围**：从 Word、Google Docs 和常用网页复制一份含标题、粗斜体、链接、列表、代码与普通表格的内容，普通粘贴到 Live。保留可表达格式，字体/字号/任意颜色/复杂布局不要求复刻；公式只提取文字，HTML 相对/本地/临时图仅保留 alt，完整 HTTP(S) 图保持外链、不下载。
2. **询问与记忆**：不勾选时分别选择保留、仅文本、取消；勾选后分别选择保留和仅文本，关闭再打开设置页核对回显，并重新打开询问。取消或 Esc 不粘贴、不保存勾选。源码、阅读和设置输入不接管写操作。
3. **纯文本与键位**：复制原始 Markdown，按 Ctrl+Shift+V 或右键「粘贴纯文本」应保留所有标记。图片有文字时只插文字，无文字时文档不动；改绑或清空普通粘贴后，淡黄提示应展示有效键位或操作名。
4. **撤销与真实输入**：选中「旧内容」粘贴粗体「新内容」，连续撤销得到 `**新内容** → 新内容 → 旧内容`，重做按相反顺序。前后键入、两次粘贴、快速连按、源码切换和两个面板分别复测；中文 IME 期间不应丢字或被提示抢焦点。
5. **轻提示观感**：观察浅色/深色/高对比下的普通、淡黄、淡红提示；窄视口应折行完整显示操作指引，提示位于当前编辑器视口底部居中且不随正文滚动。只在实际成功时提示保留格式，第一次撤格式后提示继续撤文字，第二次撤销或后续输入后引导消失。宿主右下角通知与本地轻提示可同时存在、互不清除。

## 统一自绘悬停提示（#300，2026-10-02 实施待验收）

自动化已绿：单元 4946/4946（几何矩阵、jsdom 委托时序、换词契约、防回潮扫描）、浏览器 tooltipCard 套件 6 组绘制层断言（可见几何、主题变量跟随、键位徽章、选区复制、态变清空）、浏览器全量 57 脚本、style-contract 检查器 8 项。视觉观感与真实环境口径如下待人工验收：

1. **明暗观感目检**：浅色主题下悬停工具栏/大纲/查找面板按钮，提示应为浅底深字；深色主题深底白字——对照访谈参照截图（Obsidian 浅色「思考级别 Ctrl+T」徽章形态）。圆角、字号、徽章配色等默认值如有观感偏差，经 `--vsidian-tooltip-*` 变量或规格默认值调校（Q11 授权的目检微调点）。
2. **高对比主题**：切换 high-contrast 主题悬停验证可读性——按 Q12 口径交宿主变量自然呈现，不可读再补特判。
3. **小卡片交互**：Tab 键遍历到按钮时提示即时出现；Tab 进入提示卡片后内部文字可拖选复制（如公式错误原始 TeX）；Esc 收起后焦点回按钮。
4. **边缘与翻转**：贴近视口底缘（上方翻转）、右缘（左对齐翻转）、窗口缩放倍率 125%/150% 下的定位正确性。
5. **浮层共存**：悬停预览弹窗、图表弹窗、图片弹窗内部按钮的提示应显示于弹窗之上且不干扰弹窗操作（实施修正后的层级口径）。
6. **真实 IME 交互面**：悬停提示出现期间继续输入中文（组合态不应被打断、提示不抢焦点）；查找输入非法正则的红边与悬停提示在 IME 组合下的表现。
7. **表格滚动**：在实时预览中把指针停在表格下方，用滚轮或触控板向上滚过表格底边，不移动指针。新增行按钮没有显示时，不应在视口左上角弹出提示。停下后主动悬停底边的新增行按钮，提示应贴着按钮出现。


#296 二轮反馈修复轮（同日第四轮，用户真机复验三项反馈）：①跨格拖选蒙版失效——根因是 region 消费判等 `region.tableFrom === table.from` 用 Lezer Table 节点 from（跳过前缀落管道位）对比拖选锚定的行首，引用表恒不等、蒙版类永不并入格装饰（光标折叠但无蒙版、拖选钉死）；判等归一行首口径修复。②边界水平导航打通——此前首格最左按 Left 被吞键卡死（无左邻格目标仍吞键，顶层同样卡死），新契约：首/末格边界方向键直达表格块外紧邻行、外部贴边方向键直达首/末格内容（跳过隐藏前缀管道）；`>` 层级编辑入口保留。③引用前缀残缺（删某行 `>` / 纯缩进续行）→ 整表回退源码，live（树内行集合层级一致性校验，分隔行天然豁免保 lazy 合法形态）与 reading（blockquote 内表格替换源文 pre，不再渲染半张表头表）同口径，判定共享 tableCells（quoteDepthOfLine / quoteTableRowsDegraded）。验证（TDD 先红后绿：蒙版 1 + 导航 7 + live 降级 6 + reading 3）：全量单测 5006/5006、compile+tsc、样式契约 8 项、浏览器全量（blockquoteTablePaint 增补真键盘四向进出与真拖选场景）；双模式六形态端到端探针复核（完好/lazy 不受影响、主场景两侧一致回退）。已知边界：残缺行被 Lezer 拆出表外的形态（数据行多一层 `> >`）live 孤儿表头暂网格化（表内无从判定）、reading 已回退——待真机反馈再议。**真机 A56 增补：⑪ 引用表跨格拖选蒙版；⑫ 首末格边界四向进出（含表格前后正文互达）；⑬ 删除某行 `>` 后整表回源码（live 与阅读一致），补回 `>` 恢复网格。**

#296 三轮反馈修复轮（同日第五轮，用户真机复验三组反馈）：①格内起点拖选跨格把 `> ` 纳入选区——显形谓词此前用区间重叠语义（非空选区覆盖前缀即退场显形），而跨格拖选的选区区间必然跨越中间行的前缀；新增端点触及谓词 selectionEndpointsTouchRange（折叠光标同旧义、非空选区端点进入才算触及），前缀 mark 与 QuoteMark/ListMark 隐藏退场三处换用。②右键两缺陷：块内表格 zone 识别（TABLE_DELIMITER_RE 剥容器前缀后判定，引用/quote-list 与顶层表同降级矩阵）立即修复；「选中单元格后右键失焦选区」双链路修复——Chrome contenteditable 右键 mousedown 默认重定位选区（contextMenuSelectionGuard 在选区内或活跃蒙版表格行区间 preventDefault，VSCode 同款）+ 右键菜单 focusMenuDom 夺焦触发 tableRegionSelection.onBlur 清矩形蒙版（菜单容器夺焦豁免，还焦后蒙版保持）；浏览器探针实证修复前 region 4→0、修复后保持。职能决策：引用层级控制（移除引用块/加一层）转移至表格专属右键（#186 补票）。③设置侧栏新增「实验性功能」第三内置分组（experimental.* 前缀，#163 侧栏两组契约修订），首个标题组「表格行为」含 `experimental.table.blockRender`（默认开）：live 经 tableContainerRenderFacet 热重配（StateField 检测 facet 变化全量重建）、reading 经 splitReadingBlocks opts 同口径回源文。验证（TDD 先红后绿：前缀端点 2 + zone 2 + 保选区 1 + 蒙版豁免 1 + 设置渲染/快照 4 + 降级 3 + facet 2，另 3 处侧栏分组契约断言随迁移更新）：全量单测 5017/5017、compile+tsc、样式契约 8 项、全量浏览器 136.55s（blockquoteTablePaint 增补三轮场景：拖选后表格行可见文本不含 `>` + 右键蒙版保持；settingsPage 增补实验性分组绘制层断言）。**真机 A56 增补：⑪ 拖选跨格前缀不显形；⑫ 引用表右键（表格场景 + 选区/蒙版保持）；⑬ 实验性设置开关双模式回退与恢复。**

#296 四轮反馈修复轮（同日第六轮，rebase 至 main 04f9524 后用户真机复验：拖拽把手交换列/移动行后引用符号显形、网格破裂，撤销同款，点击表外恢复）：两层同根因——移动与撤销的 selection 都交 CM6 默认映射，其对「光标落在替换区间内部」的既定行为是归到区间左端（SelectionRange.map assoc=-1）：行移动 change 含前缀整行替换、光标映到行首（前缀左端），列移动 change 从前缀右端起、光标映到前缀闭区间右端——两端都命中三轮的端点触及显形谓词。修复：①移动落点——planTableRowMove/planTableColumnMove 增可选 cursor 返回 selection，光标随原内容搬移（行移动等长搬移保留行内偏移；列移动跟随列变换到新格、clamp 内容内偏移），光标不在内容行维持默认映射；顶层表同样受益（此前光标映到行首隐藏管道）。②撤销落点——dispatchExternalChanges 外部变更应用后用变更后 state 的网格信息把主光标钳回最近格内容（clampExternalCursor：前缀/管道/格缘空白 → 最近格 contentFrom/To），selection-only 补事务同步连发无中间渲染；用户主动定位不经过该通道，前缀编辑显形语义不变。验证（TDD 先红后绿 3 例：列交换跟随 + 行移动跟随 + undo 宿主全链路不落前缀）：全量单测 5058/5058、compile+tsc、blockquoteTablePaint 增补六轮场景（真抓手 pointer 拖列交换：交换生效 + 表格行可见文本不含 `>` + 光标留行内容区）；全量浏览器与样式契约见提交记录。已知边界：分隔行上光标发起移动维持默认映射。**真机 A56 增补：⑭ 拖拽移动行列与撤销后前缀不显形、网格保持。**

#296 五轮反馈修订轮（同日第七轮，用户反馈：「块内表格渲染」只应影响 live，reading 原行为就是渲染且无风险）：拆除 reading 侧接线——splitReadingBlocks/renderReadingBlocks/readingVirtualView.setDocument 的 containerTableSource 通道整体删除（ReadingSplitOptions 移除），applyTableBlockRenderSetting 只热重配 live facet；语言包描述改「仅实时预览，阅读模式始终渲染」。残缺回退（quoteTableRowsDegraded）独立判定不受影响。验证（TDD 先红后绿 2 例：经类型擦除传入关闭值断言 reading 仍渲染——通道若被重建即红）：全量单测与 compile 见提交记录。**A56 ⑬ 口径修订：开关只验实时预览回退与恢复，阅读模式始终渲染。**

#296 审查修复轮（review-loops 第二次，同日，三只读子代理 + 主代理核实，12 项去重后全修复）：P1——planTableRowMove 行移动光标用旧目标行 lineFrom 加偏移，不等长行下前方槽位长度差未补偿、光标跨格漂移（探针实证），修复按置换后槽位文本累计新行首；P2——外部钳制补事务单 anchor spec 坍缩多光标，改逐 range 钳制；P3 批——钳制收窄为本笔替换区间内（不动远处网格行前缀光标）、move 类 dispatch 保多 range（moveSelectionSpec）、列移动前缀显形守恒、settings 注释七轮口径、tree.json 补登两个 browser 测试、契约测试标题计数对齐、reading 残缺判定全文 split 提为一次。验证（六例先红后绿）：全量单测/compile/契约/浏览器见提交记录。
## 引用视图二期 P2-04——嵌入内部 Live 编辑、保存与撤销归属（#281，2026-10-03 实施待验收）

- 交付范围：正文独占行嵌入卡片内部模式（默认跟随父面板、手动覆盖按引用位置记忆且父切换后保留）；内部 Live 经 LiveEditorInstance 绑定目标 B 的 DocumentSession（同一 B 只一份会话、端口双身份），普通输入只写 B、A 引用文本与 dirty 不动；焦点在嵌入内时 Ctrl+S 只保存 B（头部保存入口同效）、Ctrl+Z/Ctrl+Y 走 P2-01 已验证的激活路由（B 标签短暂切换后回 A，取舍已确认）；头部显示 B 名称与未保存 `·` 圆点，保存成功后消失；Reading 保持零写端口；可见性切换与释放不残留 EditorView／端口。悬停浮层内卡片锁定 Reading（P2-05 前无浮层内部 Live）。
- 自动化记录（2026-10-03，工作树 codex/p2-04-embed-editing，TDD 25 项先红后绿）：全量单测 5179 项（新增 refEdit 协议/会话接线/嵌入 Live 共 30 例）；browser 新增 embedLive 8 场景（真实键盘键入、Ctrl+S/Ctrl+Z 焦点路由、外部同步、模式记忆、编辑器无泄漏）+ 嵌入族 8 套件与悬停/键位回归 6 套件全绿；1.82.3 真宿主定向集成 11/11（含 A 零推进、重复 seq、释放后写入零变化、CRLF 回读）；样式契约八项零失败；file-tree 补登 8 新文件。明细见票据执行记录（docs/specs/hover-embed-phase2-tickets/04-embed-target-editing.md）。
- 人工待验：
  1. **模式切换手感**：嵌入卡片头部模式按钮切换 Reading/Live——默认跟随父文档模式；手动切换后父文档再切模式，该卡片保持手动选择；同一目标的两处引用各自记忆互不串。
  2. **内部编辑与 IME**：真实中文输入法在嵌入内部 Live 键入——只改 B；A 的引用文本与 A dirty 不受影响。
  3. **保存与圆点**：嵌入内修改后头部 B 名称旁出现 `·`；焦点在嵌入内按 Ctrl+S 只保存 B、圆点消失；A 保持自身未保存状态。
  4. **撤销观感**：嵌入内 Ctrl+Z——活动标签短暂切到 B 再回到 A（已确认取舍的可见代价）；A 自己的编辑历史不受波及。
  5. **外部同步**：B 同时在普通文本标签打开时双向同步；焦点在 A 与嵌入间交错编辑，保存/撤销各归其主。
  6. **泄漏观感**：嵌入切回 Reading、滚动离屏回收、关闭 A 后重开——无残留编辑器实例或异常交互面。
- 已知边界与衔接：撤销路由激活 B 期间 A 的 webview 隐藏卸载、恢复后重载并自动重绑（stale 端口释放闭环已有集成例）——观感随 P2-05 一并评估；嵌入内部编辑器暂不挂孙卡/不接链接跳转/图片粘贴不劫持（P2-10/P2-11）；冲突暂停仅状态行提示（完整冲突界面归后续票）；悬停浮层内部 Live 归 P2-05。
## 引用视图二期 P2-05/P2-10——显式关闭确认与完整操作分派（#282/#287，2026-10-03 实施待验收）

- 交付范围（P2-05）：嵌入编辑会话的统一退出意图——头部关闭按钮、嵌入内 Esc（非空选区先收选区）、删除活跃引用行拦截三径同走 dirty 检查：目标未保存时自绘三项模态「保存并关闭／丢弃修改并关闭／取消」（默认焦点取消，Esc 取消、Enter 落取消不误触），模态期间目标版本变化自动 stale 重确认；保存失败（只读等）保留现场不退出；丢弃走激活 B + 无参 revert 恢复整个 B（含其他视图修改，影响在确认文字中指明）；IME 组合中或写入未 ack 时先保留实例、落定后重查；同目标多 occurrence 的同次退出不重复回滚；普通离屏与内部模式切换不弹窗。
- 交付范围（P2-10）：主正文既有操作在嵌入内部 Live 中指向目标 B——格式/段落、任务、表格、属性 Popover、符号输入、多光标、词移动、块链接、剪贴板与 quick action 经 `actionTarget` 焦点解析落 B（A 原文不动）；嵌入内右键打开统一菜单（捕获实例目标，执行前重验存活与文档一致）；属性 Popover 随实例释放配对关闭；图表弹窗文档源按打开时实例捕获；五个可绑定操作（目标保存/显式关闭/冲突三项，默认未绑定）；查找/选词/链接预览族在嵌入焦点下安全吞掉不落 A（实例化前边界）。
- 自动化记录（2026-10-03）：P2-05 单测 17 例（TDD 先红）+ browser 嵌入族 6 套件（新场景 I–N）+ 真宿主定向集成 5/5；P2-10 单测 17 例 + browser 新套件 embedLiveActions 8 场景（真实键盘/右键）+ 31 套次回归 + 真宿主定向集成；合并树（P2-05+P2-10+CI 修复叠加）四项复验见 `logs/merged-final-*.log`。明细见两票执行记录。
- 人工待验：
  1. **三项模态观感**：嵌入内输入使 B 未保存 → 点头部关闭或按 Esc——模态出现，B 文件名与三项文案清晰；取消后现场保留（卡片仍 Live、圆点仍在）；「保存并关闭」后圆点消失卡片退出；只读目标「保存并关闭」失败提示且现场保留。
  2. **丢弃影响确认**：B 同时在普通文本标签打开且有未保存修改——嵌入内选「丢弃修改并关闭」，确认文字指明影响整个文档；确认后 B 的文本标签也回到已保存内容；撤销可翻回（宿主语义，已确认取舍）。
  3. **stale 重确认**：模态打开期间在 B 的文本标签里再改一笔——模态应转为过期提示并要求重新确认，旧确认不得丢弃新修改。
  4. **删除拦截**：A 的 Live 里删掉活跃引用整行——先弹确认；取消后引用行原样保留；确认后删除完成且嵌入退出。普通编辑（不覆盖引用行）不受拦截。
  5. **操作分派手感**：焦点在嵌入内按 Ctrl+B/Ctrl+I/表格 Tab——作用于 B 且 A 原文不动；焦点回 A 后同键位作用于 A；嵌入内右键菜单的格式/表格命令落 B；嵌入内多光标（Ctrl+Alt+Up/Down）作用于 B。
  6. **Esc 层级**：嵌入内有选区按 Esc 先收选区（不关闭）；空选区按 Esc 触发关闭确认；模态上 Esc 取消。查找（Ctrl+F）在嵌入焦点下无动作（不误开 A 的查找面板）。
  7. **不弹窗边界**：滚动让嵌入离屏回收、内部模式切回 Reading——不出现任何模态，B 未保存状态保留。
- 已知边界与衔接：冲突暂停时退出意图保留实例不弹三项（P2-12）；discard 激活 B 期间 A webview 卸载重载，closed 回包随重载丢失（最终状态正确；重载后补完成删除需 P2-13 协同）；查找/选词面板会话实例化未纳入本票（键位吞掉，不落 A）。
## 引用视图二期 P2-07——混排/列表/引用块容器的内部 Live（#284，2026-10-03 实施待验收）

- 交付范围：段落混排、列表项/嵌套列表、任务列表、引用块/嵌套引用中的 `![[…]]` 嵌入卡接入内部 Live（与独占行同一状态机/端口/关闭链路）；实例身份（hostId）永不变——A 在嵌入前后文打字时实例随事务键迁移，装载缓存/端口/选区/属性展开/滚动全保持，不再每键重载；区间坍缩（整段删除）冻结原位恢复；父模式往返编辑器归属当前可见容器；嵌入编辑器高度自适应（修恒满高缺陷）。
- 自动化记录（2026-10-03，工作树 codex/p2-07-mixed-live）：TDD 11 契约先红（含打字风暴机理对照）；全量单测 5225+112、browser 新套件 embedLiveMixed 8 场景 + 嵌入族 9 套件（3 套于合并树补跑闭合鲜度）、真宿主定向集成 10/10（容器矩阵 #246/247/248 + P2-04/05/10 例）、样式契约八项零失败。明细见票据 07 执行记录。
- 人工待验：
  1. **混排编辑**：段落中间的嵌入卡切内部 Live，真实键盘输入——只改 B；嵌入前后文打字多键——卡片不闪烁重载、B 光标与滚动保持。
  2. **列表/引用容器**：列表项与引用块（含嵌套引用）内的嵌入同样可编辑；Enter/Tab 在 B 内是 B 的编辑行为，不跳回 A。
  3. **高度观感**：B 内容较短时卡片高度贴合内容不撑满；内容增长后出现内部滚动且不覆盖相邻文本。
  4. **模式往返**：父 Live↔Reading 切换后嵌入编辑器落在当前可见容器，无隐藏滞留（切回即见）。
  5. **删除恢复**：删除包含嵌入的整段（区间坍缩）再撤销——卡片原位恢复且装载缓存命中（无重载闪烁）。
- 已知边界：嵌入编辑器内空白表格输入无组合规划（P2-10 范围缺口，P2-14 收口评估）；表格格内嵌入归 P2-08、递归子卡归 P2-09。
## 引用视图二期 P2-12——写入冲突三项选择与原生临时副本对比（#289，2026-10-03 实施待验收）

- 交付范围：嵌入编辑写入不安全时（外部交错修改）暂停写回，暂停现场状态行内嵌三项选择条（自绘非模态）——「对比并解决」携带当前未提交输入全文快照打开 VSCode 原生对比页（左=untitled 临时副本、右=真实 B）；「放弃当前版本」只放弃本次输入（宿主恢复语义重置为权威全文，不回滚 B 其他修改）；「取消」收起选择条保留暂停与输入（留「重新选择」入口）。成功转交后宿主直驱恢复，旧输入不重放；临时副本随对比页关闭释放。
- 自动化记录（2026-10-03，工作树 codex/p2-12-conflict-diff）：TDD 14 例先红；全量单测 5231、browser embedLiveActions 新场景 I、真宿主定向集成 6/6（真实打开对比页：active tab 为 TabInputTextDiff、左含未提交输入、右为 B 权威文本、关闭后 untitled 释放、失败注入可重试）；样式契约八项零失败（embed-conflict-choices 条目）。明细见票据 12 执行记录。
- 人工待验：
  1. **冲突触发**：B 在外部（如文本标签）被修改后，嵌入内继续输入——写回暂停、现场保留、选择条出现。
  2. **对比页观感**：点「对比并解决」——原生 diff 打开，左侧为当前输入（未保存 untitled），右侧为 B 最新内容；在对比页中编辑/关闭由宿主管理，插件不弹自有界面。
  3. **放弃语义**：选「放弃当前版本」——嵌入重置为 B 权威全文（外部修改保留不回滚），输入框可继续编辑。
  4. **取消与重试**：选「取消」——选择条收起、暂停与输入保留，有「重新选择」入口；对比打开失败时就地提示可重试。
  5. **资源释放**：关闭对比页后临时副本不在标签栏/文档列表残留；多次进出冲突无累计泄漏。
- 已知边界：手关含未保存 untitled 左侧的对比页会弹宿主保存确认（P2-01 §6.3 人工边界）；临时副本不做多快照编号/持久档案。
## 引用视图二期 P2-06——悬停浮窗根引用内部 Live 与脏状态保活（#283，2026-10-03 实施待验收）

- 交付范围：悬停浮窗根引用接入与正文嵌入同一套目标编辑能力（端口/内部模式状态机/保存/三项关闭确认复用）；浮窗头部显示目标文档名称与未保存 `·` 圆点、模式切换/保存/关闭动作组；Q18 保活——目标 dirty 时抵抗移出/外点/blur/切应用/父容器滚动等普通关闭，干净时按 Reading 规则关闭，保存清 dirty 后恢复普通关闭；一次一个浮窗、无固定/拖动/调宽。
- 自动化记录（2026-10-03，工作树 codex/p2-06-hover-live）：TDD 17/18 先红；全量单测 5237、browser 新套件 hoverLive 6 组 + 悬停族/嵌入族 7 套件、真宿主定向集成 14/14、样式契约八项零失败。明细见票据 06 执行记录。
- 人工待验：
  1. **浮窗内编辑**：Live 正文 Ctrl+悬停双链打开浮窗，切内部 Live，真实键盘输入——只改 B；头部出现目标文件名与 `·`。
  2. **保活体感**：dirty 浮窗移出链接、点击正文别处、切到其他应用再回来——浮窗仍在；点「保存」后圆点消失，再移出——按普通延迟关闭。
  3. **Esc 层级**：浮窗内选区状态按 Esc 先收选区；空选区按 Esc 走关闭确认（dirty 时三项模态）。
  4. **重开恢复**：干净关闭后同位置重开浮窗——模式/选区/滚动恢复本次会话记忆（fm 折叠复位为既有契约）。
  5. **观感**：浮窗头部动作组与圆点在明暗主题下的呈现；blur 保活时浮窗驻留遮挡正文（Q18 取舍）的接受度。
- 已知边界：浮窗内子卡（B 的嵌入）暂锁 Reading（P2-09）；bind 失败×父持续 Live 的重试循环为既有形态。

## 引用视图二期 P2-08——表格格内嵌入内部 Live 与父表格输入隔离（#285，2026-10-03 实施待验收）

- 交付范围：表头/数据格内的既有嵌入（含 `\|` 转义与别名）可进入完整目标 Live——输入/选区/滚动归内部 EditorView，父表格导航与结构操作不截获；卡片宽度/高度跟随格空间；父表格保文本的结构编辑（列/行移动）放行并按命中位重定位实例键（端口/装载缓存/选区不中断）；删除引用仍走拦截确认。
- 自动化记录（2026-10-03，工作树 codex/p2-08-table-cell-live）：TDD 3 重定位契约先红；全量单测 5234、browser 新套件 tableCellLive 10 场景 + 嵌入/表格族 9 套件、真宿主定向集成 17/17、样式契约八项零失败；合并树四门复验（unit 5276 / browser 11 套件 / 集成 20/20）。明细见票据 08 执行记录。
- 人工待验：
  1. **格内编辑隔离**：父 Live 中表格格内引用切内部 Live，真实键盘输入 Enter/Tab/方向键——只改 B；焦点点回父格后 Tab 恢复切格、增删行列恢复父表格行为。
  2. **转义保真**：格内含 `\|` 与别名的引用编辑后保存，回读 A 源码与索引落点不变。
  3. **结构编辑不误伤**：格内 Live 打开时对父表格做列移动/行移动——不弹删除确认、卡片原地跟随新位置且编辑状态不断；删除整行/整表仍走拦截确认。
  4. **布局联动**：格内输入多行使卡片变高——父表格行高跟随、限高封顶后卡内滚动；离屏滚动回收后回滚重挂恢复未保存编辑与选区。
  5. **连击边界**：格内快速连击两字（无停顿）曾报触发 `\|` 转义丢失整表降级——[#315](https://github.com/ONEGAYI/vsidian/issues/315) 已按三层证据复现尝试（真实 Chromium 9 种驱动组合、jsdom 现状核、机制归因：物理键 keydown-forceFlush 与 DOM 回报 filter 管道双防线覆盖），当前代码不可复现，P2-08 原探针已删形态不可考，处置待定；browser 场景 C2（tableCellLive）钉住连击不丢 `\|` 转义契约防回归。人工验收若再遇到即为新证据。
- 已知边界：同一覆盖变更内多枚同源文实例重排按文档序分配命中位（选区/滚动记忆互换但目标一致，不可见）；格内空白表格组合规划与图片粘贴属 P2-10/P2-11 缺口。

## 引用视图二期 P2-13——父标签关闭后交接仍脏目标与当次输入（#290，2026-10-03 实施待验收）

- 交付范围：普通关闭 A 标签后，曾写入且仍 dirty 的 B 打开为独立普通文本标签（去重复用已有标签、干净不开、不自动保存/丢弃/建副本）；交接集合含「曾成功写入」记账（离屏回收/切 Reading 后仍交接）；在途写回先排空再取最新 dirty；宿主已收到未写入的输入经通知走 P2-12 同义三项（B 标签不冒称含该输入）。
- 自动化记录（2026-10-03，工作树 codex/p2-13-parent-close）：TDD 单测 8 例先红 + 集成红期 stash 复跑；全量单测 5276、browser 五套件、真宿主定向集成 26/26（含 P2-01 探针×18 回归）；合并树四门复验（unit 5285）。明细见票据 13 执行记录。
- 人工待验：
  1. **交接体感**：A 内编辑 B（嵌入/浮窗均可）使其 dirty，关闭 A 标签——B 以普通文本标签出现且内容与 dirty 状态一致；同一 B 多处引用只开一个标签。
  2. **干净不开**：仅浏览 B（未写过字）后关闭 A——无 B 标签弹出；曾编辑但已保存的 B 也不弹。
  3. **离屏不丢**：B 编辑过后滚动离屏回收卡片，再关闭 A——B 仍被交接（曾写入记账）。
  4. **未写入输入**：制造冲突暂停后直接关闭 A——通知出现三项选择，B 标签内容不含该输入；「对比并解决」打开原生对比页（左副本右 B）。
  5. **失败反馈**：（可选）占用 B 文件致开标签失败时——出现可重试反馈且现场保留，不显示已保存。
- 已知边界：dispose 后微秒级完成写回的窗口竞态由三层组合支撑（无强制断言）；窗口退出/重载无重开承诺；Remote SSH 待验。

## 引用视图二期 P2-11——嵌入内部 Live 的目标资源接线（#288，2026-10-03 实施待验收）

- 交付范围：内部 Live 的链接/双链跳转、图片解析与刷新以 B 为来源经目标端口传递；图片粘贴按 B 的配置资产目录落盘且只向 B 插入（复用既有命名/根边界/EOL/失败结果）；图片/图形弹窗与导出保持实例目标身份；迟到资源结果四层防线不写错实例；isLiveActive 接真恢复 B 内空白表格组合规划。
- 自动化记录（2026-10-03，工作树 codex/p2-11-target-resources）：TDD 15 例先红；全量单测、browser 9 套件（新 embedLiveResources 6 场景）、真宿主定向集成 14/14（含磁盘资产位置断言：PNG 落 B 同目录、A 根目录不变）、样式契约八项零失败；合并树四门复验（unit 5300 / browser 11 套件 / 集成 10/10）。明细见票据 11 执行记录。
- 人工待验：
  1. **跨目录解析**：A 在根目录、B 在子目录——B 内相对图片正常显示、双链点击按 B 目录解析；A 正文与磁盘不被改写。
  2. **粘贴归属**：在 B 的内部 Live 粘贴截图——文件落在 B 的配置资产目录（三种模式各试）、引用插入 B；A 无变化。
  3. **弹窗身份**：B 内图片打开弹窗并导出——导出内容是 B 的图片；目标切换/释放后弹窗操作不再产生写入。
  4. **迟到结果**：快速切换目标或关闭面板期间的在途图片请求——不插入错误实例（自动化已钉 browser 场景 D，观感复核）。
  5. **Remote SSH**：webview 资源 URI 经面板私有的 asWebviewUri——SSH 远程场景的实际加载观感（待验，未冒充）。
- 已知边界：内部 Live 代码卡复制按钮暂无动作（codeblock.copy 在信封白名单外，P2-14 核对）；悬停浮层单槽未迁移（live 视图链接无 a[href] 触发路径）；周期核验调度器不覆盖嵌入图（与 1.5 期同口径）。

## 引用视图二期 P2-09——递归引用直接父模式与逐层目标编辑（#286，2026-10-03 实施待验收）

- 交付范围：B 的内部 Live 编辑器中，B 正文嵌入以「B 的子引用」身份挂载（孙卡 C）；C 跟随直接父生效模式、每级手动独立记忆；C 输入/保存/撤销归 C，焦点按最内层命中路由；B 切回 Reading 时无覆盖孙卡随父回落回收；覆盖悬停内、独占行/混排/列表/引用/表格格内递归；祖先循环截断、兄弟重复合法、既有预算保留。
- 自动化记录（2026-10-03，工作树 codex/p2-09-recursive-live）：TDD 4 例先红；全量单测 5293、browser 全量 66 套件（新 recursiveLive）、真宿主定向集成 4/4、样式契约八项零失败；合并树四门复验（unit 5308 / browser 9 套件 / 集成 11/11）。明细见票据 09 执行记录。
- 人工待验：
  1. **三层编辑**：A 正文嵌入 B、B 内部 Live 中嵌入 C——在 C 输入并保存只改 C；回 B 编辑改 B；焦点逐层切换时 Ctrl+S/Ctrl+Z 始终作用于焦点所在层。
  2. **模式跟随**：A Live、B 手动 Reading——C 默认 Reading；C 单独切 Live 后 A/B 切换不覆写 C 的手动选择；B 切回 Reading 时未手动覆盖的 C 随之回落回收。
  3. **五容器覆盖**：悬停浮窗内、独占行、混排、列表/引用、表格格内的嵌套引用各试一处——孙卡均可进入 Live 并正常编辑。
  4. **观感**：格内孙卡以行内形态呈现（嵌入内表格网格化渲染为既有边界，P2-14 评估）——确认功能可用与观感接受度。
  5. **B 内删孙卡确认链（#321，2026-10-04 增补）**：B 内部 Live 中孙卡 C 有未保存输入（真实 IME 键入）时，在 B 编辑器删除 `![[C]]` 引用行（物理键盘选行删除或整行剪切）——应弹三项确认模态且目标指明 C 文件名；取消后 B 原引用与 C 编辑现场保留；「保存并关闭」后 C 落盘且 B 中该行删除完成；「丢弃修改并关闭」后 C 回滚、B 中删除完成（若 discard 激活 C 标签导致 webview 重载、B 中引用保留需手动重删，属 P2-05 同款已知边界）。孙卡无未保存输入时删除应无模态直接完成（无感）。物理鼠标点击模态三按钮与 Esc 取消的手感一并验证。
- 已知边界：嵌入 Live 编辑器内表格网格化渲染不工作（基线既有，非二期引入）；空白表格组合规划与图片粘贴按 P2-10/P2-11 既有口径（组合规划已恢复、粘贴经端口归 B，P2-14 组合验证）。孙卡删除拦截对齐 A 层语义已实施（#321，票据 09 增补节），真实 IME/物理鼠标下的确认链观感按上待验项 5 执行。

## 引用视图二期 P2-14——组合、性能、兼容性与交付收口（#291，2026-10-03 实施待验收）

- 交付范围：跨票组合场景收口（浮窗内递归、表格格内三层递归、孙卡 C 资源归属、模式覆盖后显式关闭、空白表格组合规划、表格网格化钉住）；codeblock.copy 经目标端口接宿主剪贴板（P2-11 移交项落地——webview 信封白名单 + 协议/宿主路由白名单 + 虚拟面板 writeClipboard 注入）；嵌入内部 Live 资源实测（短/长/重复/宽分支/快速开关/滚动离屏六场景，`docs/perf/2026-10-ref-phase2-291.md` + `ref-phase2-291.json`）；1.82.3 下界组合回归与新例；人工待验汇总。
- 自动化记录（2026-10-03，工作树 codex/p2-14-phase2-closeout，基线 1aadbbe）：TDD codeblock.copy 4 例先红后绿（`logs/p2-14/red-codeblock-copy.log` → `green-codeblock-copy2.log`）；browser 新套件 embedLiveCloseout 5 组场景（`logs/p2-14/browser-closeout-final.log` 复跑日志）；定向集成 1.82.3 真宿主 9/9（P2-14 两新例 + P2-05/08/09/11/13 代表回归，`logs/p2-14/integration-p214-targeted.log`）；性能探针 6 场景（`logs/p2-14/perf-closeout-final2.log`）；runPerf 全档基线复跑通过（`logs/p2-14/perf-runPerf-baseline.log`，结构性指标与历史一致，绝对耗时/堆为本机噪声级漂移）。全量回归见票据执行记录。
- 移交清单处置结论：
  1. **P2-10 表格组合规划缺口**：已由 P2-11 isLiveActive 接真自然恢复——本票组合场景 S5 实证（B 内空白格 CDP IME 组合「笔|记」经表格规划转义落格「笔\|记」，不增行）；票据 10 边界区结论已更新。
  2. **P2-11 codeblock.copy 移交**：已接线（推荐路线）——内部 Live 代码卡复制按钮经 refEdit.message 信封进 B 会话（docUri 守卫 + B 文档 EOL 归一）落宿主剪贴板；真宿主端到端（真实剪贴板读回 + 伪身份拒收）集成例通过。
  3. **P2-09 嵌入 Live 表格网格化**：评估结论为**当前树不复现**——网格装配自 P2-02 起就在 liveInstance（tableContainerRenderFacet），B/C 两级编辑器实测网格行 display:grid、列宽计划生效、格内孙卡宿主为真正网格 cell；本票 S6 钉住断言防回退。
  4. **#315（格内连击 `\|` 转义丢失整表降级）**：维持既有缺陷跟踪，未在本票修复（台账外不动）；观测点在 P2-08 节人工待验 5。——后续（2026-10-03）：#315 已按三层证据复现尝试（真实 Chromium 9 种驱动组合、jsdom 现状核、机制归因：物理键 keydown-forceFlush 与 DOM 回报 filter 管道双防线覆盖），当前代码不可复现；P2-08 原探针已删形态不可考；处置待定，browser 场景 C2（tableCellLive）钉住契约防回归。
  5. **P2-11 嵌入图周期核验调度器不覆盖**：确认为已知边界（与 1.5 期 B Reading 同口径，失效靠 image.invalidate 信封回推，#201 兜底不覆盖嵌入图）——对账矩阵已知边界列。
  6. **P2-13 dispose 微秒竞态 / 窗口退出无重开承诺**：维持原边界（三层组合支撑、无强制断言；窗口退出/重载沿用宿主恢复能力）。
  7. **#317（嵌入实例未接 #314 粘贴钩子）**：PR #313 终审 code-review 后补录归档（2026-10-03）——四个粘贴钩子（`onPasteTxnAcked`/`onExternalDocSettled`/`onHistoryIntent`/`onRichPasteHtml`）仅根实例接线，PR #314 对齐时已在代码注释声明为已知边界：嵌入内 rich paste 不弹「已保留格式」toast、粘贴后 undo 不恢复粘贴前选区、原生 Ctrl+V 的 HTML 走纯文本默认链；撤销分段本身正常（`withPasteMeta`/`markUndoSegmentBoundary` 系实例方法已随实例生效）。人工验收嵌入内粘贴按此口径，不作缺陷报障；接线留待后续票。
- P2-A01–A15 对账：
  | 项 | 结论 | 证据 |
  | --- | --- | --- |
  | A01 全文可达/初始定位/零改写 | 自动化通过 | P2-03 交付（TDD 20 例 + browser + 真宿主 19 例，票据 03 执行记录）；本树集成回归含其契约 |
  | A02 继承/覆盖/跟随/恢复 | 自动化通过 | P2-04/06/07/09 各票 browser + 本票 S4（覆盖保持与回落） |
  | A03 按需创建/无写端口/回收闭环 | 自动化通过 | 性能实测 dispose 归零 + 视口驻留约束（ref-phase2-291）+ 集成 watch 0/0 |
  | A04 输入只写 B/坐标/迟到越权 | 自动化通过 | P2-04 协议单测 + 真宿主 11 例；本票三层集成例 |
  | A05 保存/dirty/共享撤销/焦点路由 | 自动化通过（1.82.3 真宿主） | P2-01 探针×18 + P2-04/09/10 集成；1.86.2 仅性能宿主对照 |
  | A06 完整 Live 沿用/Reading 零写 | 自动化通过 | P2-10 embedLiveActions 8 场景 + 集成 |
  | A07 B/C 资源归属 | 自动化通过 | P2-11 集成 14/14（磁盘断言）+ 本票 S3（C 身份信封） |
  | A08 dirty 保活/干净关闭/IME 重判 | 自动化通过；真实 IME 待人工 | P2-06 hoverLive + 集成 14/14；browser IME 为 CDP 模拟 |
  | A09 关闭三项/失败保留/stale 重确认 | 自动化通过 | P2-05 场景 I–N + 集成；本票 S4 孙卡关闭链路 |
  | A10 冲突三项/原生 diff/失败不丢输入 | 自动化通过 | P2-12 集成 6/6（真实打开对比页） |
  | A11 父关闭交接 | 自动化通过 | P2-13 集成 26/26（含探针回归） |
  | A12 容器隔离/循环预算 | 自动化通过 | P2-07/08/09 全量 browser + 本票 S2 三层 |
  | A13 主题片段/标题圆点/可访问 | CSS 契约与绘制层通过；真实观感待人工 | 各票绘制断言 + styleContract 八项 |
  | A14 资源不泄漏 | 自动化通过 | 本票性能实测六场景（ref-phase2-291.json） |
  | A15 最低宿主/Remote/IME 鼠标 | 1.82.3 证据完整；Remote SSH 与 IME/鼠标待人工 | 各票定向集成 + 本票 9/9；人工项见下 |
- 人工待验（汇总既有各 P2 节并新增，验收时按各节明细执行）：
  1. **既有 P2 节全部待验项**（P2-04 节 1–6、P2-05/10 节 1–7、P2-07 节 1–5、P2-12 节 1–5、P2-06 节 1–5、P2-08 节 1–5、P2-13 节 1–5、P2-11 节 1–5、P2-09 节 1–4）——重点真实中文 IME（各容器内键入、冲突期、组合期关闭）、物理鼠标（拖拽列/行移动、浮窗移出体感）与明暗主题观感。
  2. **本票新增——代码卡复制**：嵌入内部 Live 的代码卡复制按钮点击后，在编辑器外粘贴——得到 B 的代码体文本（真实剪贴板，非注入）。
  3. **本票新增——浮窗内递归观感**：Live 正文悬停打开浮窗（内部 Live）→ 浮窗内 B 的孙卡可编辑、Ctrl+S 归孙卡目标；浮窗关闭后无残留编辑器。
  4. **本票新增——三层格内组合**：A 表格格内嵌 B → B 内嵌 C → C 内编辑保存归 C；父表格列移动后孙卡跟随不断链（真实拖拽）。
  5. **Remote SSH**：webview 资源 URI（面板私有 asWebviewUri）远程加载观感、跨目录资源解析与粘贴落盘在远程文件系统下的行为——全部待 SSH 环境人工验收。
- 已知边界：嵌入图周期核验不覆盖（1.5 期同口径）；浮窗内子卡悬停无触发路径（live 视图链接非 a[href]，P2-11 记录）；dispose 微秒竞态无强制断言（P2-13 三层组合支撑）；窗口退出/重载无重开承诺；#315 连击转义缺陷另行跟踪；#317 嵌入实例未接 #314 粘贴钩子归档（嵌入内 rich paste 无 toast、undo 不恢复粘贴前选区、原生 HTML 走纯文本默认链——验收时按此口径，不作缺陷报障）；批量端口的宿主侧在途并发上限由读取协调器把守（本票伪宿主直回未测宿主排队）。

## 默认编辑器守护核心——关联抢占检测、版本锁主动提示与一键改回（#322，2026-10-03 实施待验收）

- 交付范围：Markdown 默认编辑器被其他扩展抢占的守护闭环——检测（`workbench.editorAssociations` 合并生效值，键集任一存在且非本扩展即接管，值 `default` 内置编辑器也算）、两层时机（globalState 版本锁门控的启动主动检测，约 1.5s 延迟 toast；`onDidChangeConfiguration` 的「未接管 → 接管」变更沿被动提示）、一键改回（基于 `inspect().globalValue` 合并写回 global 层 + 写后复查生效值 + 失败降级引导统一设置中心）、防骚扰（拒绝记录按抢占者压制被动层 / 版本变化绕过一次 / 超时不记拒绝 / in-flight 防重弹）、守护开关设置键（默认开，无 UI——设置页委托组属 #323）、`onStartupFinished` 常驻激活与 i18n 两语言包。
- 自动化记录（2026-10-03，工作树 impl/322-guard-core）：TDD 单测先红后绿（shared 纯逻辑 35 例 + 宿主服务 30 例：判定/写回/版本/拒绝矩阵与两层时机、修复链路）；集成真宿主 1.82.3 三例（守护状态读取与版本锁闭环、抢占判定与一键改回真实 settings 闭环、workspace 层覆盖复查兜底降级），runner 每用例前重置守护 globalState。证据见本节执行记录与票据 #322。
- 人工待验（toast UI 交互无法自动化，逐项记录实际结果）：
  1. **抢占与主动提示**：真宿主安装 vscode-office（或其他以 `priority: "default"` 声明 `*.md` 的扩展）→ 首次打开 .md 在官方冲突警告中选它为默认 → 重启 VSCode（或 reload）→ 约 1.5 秒后出现 Vsidian 提示，正文指名抢占者（扩展可读名，如 Office Viewer；内置编辑器显示「VSCode 内置文本编辑器」）。
  2. **一键改回生效**：提示中点「改回 Vsidian」→ 出现成功确认通知 → 关闭重开 .md 默认进入 Vsidian；`workbench.editorAssociations` 用户设置中 `*.md` 与 `*.markdown` 为 `onegayi.vsidian.editor`，无关文件类型映射未被动。
  3. **拒绝压制**：再次被抢后提示中点「忽略」→ 同一抢占者再抢（改回后又改走）不再提示；换一个抢占扩展重新具备提示资格。
  4. **版本变化绕过**：拒绝后手动改扩展版本号模拟升级（或等真实升级）→ 重启后主动提示出现一次；同版本内重启不再提示。
  5. **被动层沿提示**：扩展保持激活的窗口中，用户设置里把 `*.md` 关联从本扩展改为其他编辑器 → 立即出现提示（不重启）；状态不变的重复保存不重复弹。
  6. **降级引导**（可选，构造较繁琐）：工作区设置占住 `workbench.editorAssociations` 的 `*.md` 后点改回 → 出现「未能自动恢复」警告并自动打开统一设置中心定位到该设置键。

## 设置页「默认编辑器」委托组——状态行、守护开关与手动改回（#323，2026-10-03 实施待验收）

- 交付范围：设置页常规页新增「默认编辑器」二级委托组（「中文分词」同款形态、落常规页——委托组装配机制自本票起支持常规页）：状态行四形态（Vsidian / VSCode 内置文本编辑器 / 其他扩展（可读名，反查失败回退关联值原文）/ 无记录说明）、守护开关（呈现 #322 设置键 `general.defaultEditorGuard`，默认开，关闭即时停提示且不影响状态行与手动按钮）、手动「设为默认」按钮（走 #322 修复链路同一通道；已是我时禁用）；状态经宿主 `defaultEditor.state` 推送实时更新（associations 变更与手动改回后）；守护开关条目随常规分组进全局搜索；组标题 shield 字形；i18n 两语言包（`defaultEditor.*` 词条族）。
- 自动化记录（2026-10-03，工作树 impl/323-guard-ui）：TDD 单测先红后绿（shared 四形态判定矩阵 + 服务 getDisplayState/onStateChanged + 协议守卫 + jsdom 委托组套件：四形态可见文本、开关回显与标准保存链路、按钮禁用与闭环、常规页装配与搜索分组归属、宿主面板消息分支）；集成真宿主 1.82.3 两例（状态载荷四形态判定、手动改回经设置页消息通道闭环），状态载荷观测命令 `_test.getDefaultEditorState`。证据见本节执行记录与票据 #323。
- 人工待验（设置页视觉观感与真实抢占场景，逐项记录实际结果）：
  1. **状态行四形态观感**：常规页「默认编辑器」组状态行随真实关联切换显示四形态——干净 profile 显示「无记录」；`.md` 关联为本扩展显示「Vsidian」；选内置文本编辑器显示「VSCode 内置文本编辑器」；被其他扩展抢占显示「其他扩展：<扩展可读名>」（反查不到时显示关联值原文）。
  2. **状态实时更新**：设置页开着，在 VSCode 统一设置中心改 `workbench.editorAssociations` → 状态行不重开设置页即时更新。
  3. **守护开关**：开关关闭后不再出现抢占提示（被动层沿触发验证）；状态行与手动按钮不受影响；关闭后重开设置页回显为关；重新打开状态保持（持久化）。
  4. **手动改回闭环**：被抢占时组内点「设为默认」→ 状态行即时变为「Vsidian」、按钮转禁用；关闭重开 .md 默认进 Vsidian；已是我时按钮禁用。
  5. **搜索定位**：设置页搜索「默认编辑器」/「守护」→ 条目归「常规」分组，点击进常规页并定位到组内对应块（定位高亮）。
  6. **双语**：界面语言切换 en/zh 后组标题、状态行与开关文案随语言更新（无宿主侧取词滞留）。

## 外部搜索导航定位恢复——显式命令路径（#318，2026-10-03 实施待验收）

- 交付范围：命令「定位到搜索选中结果」（`onegayi.vsidian.searchReveal.locate`，默认未绑定）——工作区搜索点击结果由 Vsidian 打开笔记后，回读搜索树选中条目（内部命令 copyMatch 剪贴板三步捕获）与目标文档行文本配对，经 view.locate 单点落位（匹配词首）+ flash 高亮；行文本不吻合/无选中/无活动面板时通知放弃。自动捕获路径已按 #318 票面停止条件移除（三证据见票内原型验证结论评论）；规格 [specs/search-reveal.md](search-reveal.md)。
- 自动化记录（2026-10-03）：单元契约 `test/unit/searchReveal.test.ts`（copyMatch 解析格式钉在 1.82.3 实测样例、行文本配对与 CRLF 换算）；集成真宿主 1.82.3 用例「搜索定位恢复（#318）：显式命令矩阵——首次/重复/多匹配/CRLF/剪贴板恢复」（core 组，7 次触发全 located，键盘/命令链路等价驱动——`focusNextSearchResult`+`list.select` 与真实点击同走 openEditor 管线）。
- 自动化记录（2026-10-04 打开提示增补）：门控纯函数单测（去重/开关/开→关→开/关闭期间不占名额，`test/unit/searchReveal.test.ts`）；集成用例「搜索定位打开提示（#318）：首次激活提示/会话去重/设置门控」（core 组，观测记录断言——钩子模式下通知本体不弹，按钮→定位链路与命令矩阵同函数等价覆盖）；设置页渲染/回显/切换上送（`test/unit/settingsPage.test.ts`、`settingsService.test.ts`）；默认值翻转（开→关，2026-10-04 用户裁定）由 `settingsService.test.ts` 全量快照断言钉住，集成重置面随默认值同步、提示用例改为用例内显式开启。
- 人工待验（自动化无法覆盖真实鼠标路径、日用版本形态与非文本剪贴板，逐项记录实际结果）：
  1. **真实鼠标点击路径复核**：日用 VSCode 中 `Ctrl+Shift+F` 全工作区搜索 → **鼠标单击**结果条目打开 Vsidian 笔记 → 命令面板执行「定位到搜索选中结果」（或自配键位）→ 光标落到被点击条目的匹配词首、目标行高亮；同文件另一条目点击后再执行仍落对位置。
  2. **日用版本 copyMatch 输出形态抽查**：在用户实际日用的 VSCode 版本（非 1.82.3）重复上述操作，确认内部命令 `search.action.copyMatch` 输出仍为「1-based 行,列: 行全文」形态（上游形态 drift 会导致定位失败通知——此时记录版本号与失败表现，回票评估）。
  3. **非文本剪贴板覆盖接受度**：先截图（剪贴板持有图片）→ 执行定位命令 → 确认粘贴（Ctrl+V）不再能贴出该图片（预期行为：非文本剪贴板被覆盖丢失）——确认该副作用可接受；文本剪贴板场景应恢复原文（自动化已覆盖，此处可选复核）。
  4. **搜索定位打开提示**（2026-10-04 增补，PR #328 验收反馈；同日默认值按用户裁定改为**默认关闭**，验收前先在设置页开启）：`Ctrl+Shift+F` 搜索 → 点击结果条目打开 Vsidian 笔记 → 右下角出现提示气泡（「从搜索结果打开？点此定位到选中的匹配处。」+「定位」按钮）→ 点击按钮 → 光标落到匹配词首并高亮（与命令路径同反馈）；关闭气泡后再切走切回该文档 tab，**不再弹**（每文档每会话一条）；设置页「编辑器 → 显示 → 搜索定位打开提示」关闭后打开其他新文档**不弹**，命令/键位入口不受影响；重开设置后此前未提示过的文档首次激活恢复提示。已知边界确认：从资源管理器/双链打开（非搜索来源）也会弹（可接受的猜测性噪音）；上次会话恢复的启动即激活 tab 会弹一条。

## 外链标题摘要预览卡片——默认关闭的受限抓取（#342，2026-10-04 实施待验收）

- 交付范围：设置页「文件与链接 → 引用视图」新增「悬停预览外部链接卡片」总开关（**默认关闭**——关闭态零 HTTP/DNS 请求）与「外链预览形态」（卡片/原网页，默认卡片——原网页呈现为 #343 预留设置位，本票选择时先以卡片呈现）。开启后悬停 HTTP(S) 链接显示标题、摘要与域名卡片：宿主受限抓取（仅 HTML 元信息、8s 总预算/2 MiB 响应上限/4 跳重定向/并发 3、拒绝凭据与私网/回环/链路本地地址——重定向与实际连接地址同时校验），非执行 HTML 解析（htmlparser2@12.0.0）不执行脚本、不加载子资源、不发 cookie/文档路径/身份凭据；失败显示真实原因（超时/超限/非 HTML/重定向过多/地址被拒/不可达）且保留浏览器打开入口；内存缓存（32 条/256 KiB/10 分钟 TTL，键=规范 URL+形态，不持久）；同 URL 合并请求、最后消费者取消即断开（浮层关闭/换目标经 hover.cancel）；Remote SSH 下抓取发生在远端宿主。
- 自动化记录（2026-10-04）：URL 准入矩阵 `test/unit/webLinkUrl.test.ts`（70 例）；HTML 提取 `test/unit/webMetaExtract.test.ts`（16 例，含恶意样本不进提取）；受控服务器契约 `test/unit/webLinkMetaService.test.ts`（32 例——网络边界/DNS 换址零连接/合并取消/缓存族/默认参数钉子，「服务构造后零请求」钉住不预抓）；hoverDocAccess web 分派（10 例）与协议守卫（hover.result web 载荷/hover.cancel）；设置项注册与快照/组顺序；CSS 契约 4 规则；style-contract 八项检查零失败（hover-popup 条目 target 追加子类 + verification 登记）；浏览器回归 `test/browser/webLinkCard.mjs`（7 场景真实指针——默认关零请求、卡片实际文字与唯一安全链接、域名点击 link.activate 外开、title 兜底/摘要省略、失败分态真实文案与打开入口、loading 关闭 hover.cancel 配对、Live Ctrl+悬停、运行期关闭）。全量 5745 项 Vitest 单测通过。
- 人工待验（自动化无法覆盖真实网络、真实观感与 Remote SSH 实机，逐项记录实际结果）：
  1. **真实网站观感**：设置页开启「悬停预览外部链接卡片」→ 笔记中悬停常用网站（如维基百科、新闻站、GitHub）链接 → 卡片显示真实标题/摘要/域名；域名链接与标题条打开按钮均在系统浏览器打开。
  2. **失败场景真实反馈**：悬停一个超时站点（如不响应的域名）与一个非 HTML 链接（如直链 PDF/图片 URL）→ 分别显示超时/非网页文案，打开入口可用。
  3. **私网地址拒绝**：悬停 `http://192.168.x.x/` 或 `http://localhost:port/` 链接 → 显示「目标地址被安全策略拒绝」。
  4. **Remote SSH 实机**：远程窗口开启开关并悬停外链 → 卡片正常（抓取发生在远端；本机无法直连的站点在远程可达时应成功）。
  5. **关闭态零请求复核**：关闭开关后悬停外链 → 不弹浮层；有条件时在本地抓包/代理侧确认无出站请求。
  6. **设置回显**：开关与形态切换后重开设置页、重启 VSCode → 值保持；开关关闭时形态选择灰化（值不清除）。
  7. **代理环境实测（#346 用户裁决改进，2026-10-04）**：在 TUN/系统代理环境（宿主直连不可达、浏览器可达——原始报障场景）配置 VSCode `http.proxy`（或对 VSCode 进程设置 `HTTPS_PROXY` 环境变量）后悬停 example.com 等站点 → 卡片正常显示（宿主抓取经 CONNECT 隧道走代理）；改配置后无需重启即生效。仍不可达时查扩展宿主日志（帮助 → 切换开发人员工具/输出窗口）的细分失败原因（DNS 解析失败/TCP 连接失败/代理隧道失败/TLS 失败/状态码非 2xx/超时/截断）；`http.proxySupport` 设为 `off` 或清空代理后同一站点回到直连失败（分叉消除的反向验证）。`http.proxyStrictSSL=false` 供 MITM 型代理（证书链被改写）场景复核。**代理模式安全边界须知**：配置代理后宿主对目标地址的私网拦截（DNS 层校验）不再生效，实际地址安全由代理侧承担——悬停不信任来源的链接时依赖代理侧策略（与浏览器代理行为一致）。

## PDF 悬停预览首条闭环（#337，2026-10-04 实施待验收）

- 交付范围：悬停指向本地 PDF 的双链/普通链接/键盘预览入口 → 浮层内 canvas 绘制第一页或双链 `#page=N` 指定页（普通链接 fragment 不解析——从第一页开始，fragment 原样交宿主）；页码新操作（`hoverPdfPageNext`/`hoverPdfPagePrev`，默认未绑定，翻出界静默）；错误分态（缺文件/锚点非法/页码越界/损坏/加密/资源失败）就地 i18n 呈现。pdfjs-dist@6.4.299（legacy 主库 + worker + cmaps/字体/wasm/icc 资产本地随包）。
- 自动化记录（2026-10-04，工作树 impl/337）：单测（pdfNav 锚点矩阵 / pdfRender 状态机与取消纪律 / hoverDocAccess pdf 分派与 anchor-invalid / 协议 pdf 载荷校验 / CSP worker-src 词法 / release 白名单与 ttf 例外）；浏览器 hoverPdf 6 场景（真实 Chromium 生产装配链路——懒加载主库、blob worker、canvas 像素页身份断言：三页红/绿/蓝）；集成真宿主 1.82.3「悬停 PDF：双链 #page 指定页真实绘制、非法页码分态与零写回」（5.2s，nonWhiteRatio>0.5 绘制层证据 + 零 dirty/applyEdit）；VSIX 解压 10.79 MB（11.0 警告/11.5 失败线内）；样式契约八项检查通过（worker-src blob: 一条新增 + hover-pdf-view 新条目）。
- 人工待验（自动化无法覆盖真实观感、物理鼠标与远程环境，逐项记录实际结果）：
  1. **观感**：中文 PDF（非内嵌 CMap 字体）悬停渲染的字形清晰度与配色（深色主题下画布留白观感）；页码信息行「第 N / M 页」可读性。
  2. **物理鼠标手感**：悬停开/移入浮层滚动/移出关闭的时序手感；翻页操作自配键位后的连续翻页响应。
  3. **Remote SSH**【需远程环境】：远程工作区 PDF 悬停绘制（资源 URI 经 vscode-cdn 转发、worker 在 webview 本地 blob——#334 探针单列待验项的 P3-05 复核）。
  4. **加密 PDF**：真实加密文件悬停显示「在本地 PDF 阅读器打开」提示（不采集密码）。

## 外链原网页预览与卡片退回——沙箱 iframe、真实原因与隔离（#343，2026-10-04 实施待验收）

- 交付范围：「外链预览形态」的「原网页」选项正式生效（总开关默认关闭不变）：开启后悬停 HTTP(S) 链接在浮层内以跨源沙箱 iframe 显示网页（sandbox 仅 allow-scripts——无顶层导航/表单/弹窗/下载能力，不透明源不携带 cookie 与存储；referrer no-referrer；防御性仅挂 https 最终地址）。已知嵌入拒绝（X-Frame-Options DENY/SAMEORIGIN、CSP frame-ancestors 限制）、HTTP 混合内容与抓取失败自动退回卡片并显示真实原因（denied/http 沿用 web-timeout 等既有分态）；浮层内常驻「退回卡片」按钮与「无法确认显示完整」的诚实说明；手动/自动退回不修改形态设置。关闭、移开、换目标、开关关闭或形态切回卡片时销毁 iframe 并中止在途装载；`settings.changed`/`snapshot` 到达时联动销毁在场 iframe。设置描述如实区分两条网络路径（宿主元信息抓取 vs 客户端 webview 网页加载，后者连接目标站点及其第三方服务、不继承日常浏览器登录态）。宿主消息桥隔离：来自沙箱 iframe 的 postMessage 一律丢弃（webview 状态不被伪造宿主消息劫持）。
- 自动化记录（2026-10-04）：预检纯逻辑矩阵 `test/unit/webFrameEmbed.test.ts`（24 例——XFO 大小写/逗号拼接/多值、ALLOW-FROM 与未知 token 放行、frame-ancestors none/self/主机/https:/通配/vscode-webview:/多 CSP 头交集/重复指令作废、HTTP 优先）；抓取层预检 `test/unit/webLinkMetaService.test.ts` 增 10 例（自签 https 受控服务器样本矩阵、重定向取最终响应头、两形态缓存键分离、缓存复用、超时不豁免）；协议 frame 载荷校验（embeddable=false 必带合法原因、true 不带原因）；webview 装配与生命周期 `test/unit/hoverPopup.test.ts` 增 12 例（sandbox/referrer/src 属性、denied/http/防御性 http 退回矩阵、手动退回零设置写、关闭/重开销毁、设置联动、移出边界自愈）；消息桥隔离 `test/unit/untrustedFrame.test.ts`；CSP 契约 frame-src https:（editorCsp 十项，script/connect 红线不动）；CSS 契约 5 规则 + style-contract 八项零失败（hover-popup 条目子结构追加 + 英文覆盖登记）。浏览器回归 `test/browser/webPageView.mjs`（9 场景真实指针与真实网络——沙箱属性与绘制尺寸、跨源内容元素可见与滚轮滚动 scrollY、恶意子页消息注入丢弃、关闭释放、手动退回零写出站、DENY/HTTP/超时分态、开关联动销毁）。真宿主集成「外链原网页形态」（iframe 沙箱装配属性与绘制尺寸、出网连接差分——CSP frame-src https: 放行的导航到达 socket 层（自签证书校验在其后失败，真宿主无法注入信任属既知边界，与 #130 同口径）、退回矩阵、开关联动与释放；宿主回包注入前先钉住回环地址准入拒绝的真实宿主行为；iframe 内容元素可见与滚轮滚动的绘制层证据在浏览器套件 webPageView）。全量 Vitest 单测通过。
- 人工待验（自动化无法覆盖真实站点观感、真实鼠标滚轮手感与 Remote SSH 实机，逐项记录实际结果）：
  1. **真实站点原网页观感**：设置页开启外链预览并选「原网页」→ 悬停常用站点（如维基百科、GitHub、新闻站）链接 → 浮层内显示网页本体，滚轮滚动流畅、指针移入网页区域不误关浮层；「退回卡片」按钮与无法确认说明可见。
  2. **拒绝内嵌站点退回**：悬停已知拒绝内嵌的站点（如 Google、GitHub 主站）→ 自动退回卡片并显示「该网站限制嵌入显示」原因；「在浏览器打开」入口可用。
  3. **登录墙/脚本站如实呈现**：悬停需要登录或脚本较重的站点 → 网页尽力显示或空白，说明行如实陈述无法确认——确认无「加载成功/失败」的编造状态。
  4. **退回不改设置**：在原网页形态下点击「退回卡片」→ 重开设置页确认「外链预览形态」仍为「原网页」；下次悬停仍先尝试原网页。
  5. **开关/形态切换销毁**：原网页显示中到设置页关闭总开关或切回「卡片」→ 回到编辑器确认浮层内 iframe 已换为卡片。
  6. **明暗/高对比主题**：三种主题下退回原因行与说明文字实际可读（错误色/描述色随主题）。
  7. **Remote SSH 实机**：远程窗口重复 1–2 项（宿主抓取在远端；网页加载发生在本地编辑器 webview——本地无法直连的站点在原网页形态仍可能显示，属预期）。

## PDF 全文滚动、嵌入与文本选择——收口人工待验（#338/#339，2026-10-04 实施待验收）

- 交付范围（背景）：`![[文件.pdf]]` 嵌入与悬停浮层的全文按页滚动（spacer 虚拟化、画布预算与窗口挂载）、翻页操作与滚动互通、用户缩放（适合宽度默认、放大/缩小/复位三操作默认未绑定）、文字层（pdfjs TextLayer 与画布对齐——原生选字复制）与链接层（文内跳转翻页、http(s) 经系统浏览器、其余禁用）。自动化证据：单元（pdfRender 状态机/预算/缩放/文本层矩阵）、浏览器（embedPdf/hoverPdf/pdfZoomCopyLinks——真实 Chromium 生产装配链路，绘制层像素断言）、真宿主集成（B-1 磁盘替换重载、#338/#339 集成用例）。
- 人工待验（自动化无法覆盖真实滚轮手感、物理鼠标、远程字体与 CJK 复制，逐项记录实际结果）：
  1. **物理滚轮手感（PDF 全文滚动）**：正文嵌入 `![[长文.pdf]]` 与悬停浮层内用物理滚轮连续滚动——确认跟手无卡顿、滚动中页码行实时更新、快速滚动到远处后回滚无画布残影；翻页操作自配键位后连续翻页响应正常。
  2. **缩放后选区**：放大 2–3 档后用鼠标在 PDF 文字上拖选——选区高亮与字符精确对齐（放大不跑偏）；缩放回适合宽度后再次拖选仍对齐；选中文本 Ctrl+C 粘贴到记事本核对内容完整。
  3. **真实鼠标点击 PDF 链接**：鼠标点击 PDF 内文内跳转链接——预览内翻页到目标页；点击 http(s) 网页链接——系统浏览器打开且浮层不关闭（已知边界，与 markdown 内容链接「点击即关闭」不同，见下）；点击带脚本的链接元素——禁用态点击零动作。
  4. **Remote SSH 下 TextLayer 字体装载**【需远程环境】：远程工作区悬停含非内嵌字体 PDF——文字层 span 按需装载 cmaps/standard_fonts（资产经 vscode-webview 资源域转发）；确认远程滚动与选区对齐不因字体晚到错位（字体晚到仅允许重排抖动，不允许持久错位）。
  5. **中文复制实测**【本机 Windows 已有自动化证据、CI 无 CJK 字体】：CI 的 headless Chromium 缺 CJK 字体，「中文文本层可复制」的自动化证据仅本机 Windows 有效——需在用户日用环境实测中文 PDF 选字复制（拖选高亮对齐 + 复制内容无乱码/丢字），作为该承诺的最终验收。
  6. **PDF stale 周期核验边界（D-9，落档）**：图片失效通道有约 30 秒合并核验兜底周期（imageVerifyScheduler），**PDF 没有同类周期核验**——断连/权限失效的发现完全依赖 watcher 磁盘事件推送（vaultIndex onTargetChange → hover.invalidated）。边界：网络盘短暂断连期间磁盘事件丢失、恢复后无新事件的场景，PDF 不会自动核验自愈，需重新悬停触发读取。已按「事件驱动足够」口径收口，不做周期核验；如日常遇到 stale PDF 停留不恢复，回票评估补周期通道。

## #371–#373 Live 表格列宽三票合一（2026-10-05）

- 自动化已证实（worktree `vsidian-wt-371`，分支 `feat/371-373-live-table-column-height`，提交 d091d686 / 7ec68321 + dce9a5d8 / ba1f6626 / d9349f74，PR #383；三轮 TDD 先红后绿，红灯日志留档 `D:\CODE\Project\_ForExplore\vsidian-371-t01t03\logs\`）：
  - #371 短列可读下限与可见文字采样：`tableColumnWidth` 可读下限 9 例（缺省 48px 回退不变式、下限随字号单调、比例收缩、恢复回常规下限）+ 可见文字采样 13 例（别名/链接文字域、格式标记与反引号剥离、widget 有界回退、格内卡不主导父列宽）+ `liveTable` 装配 4 例（度量注入热重配/单调递增/IME 组合期计划冻结/定稿折叠与全量逐字节一致）；全量 vitest 6203 例；浏览器 blockquoteTablePaint + tableCaret 双套件（默认与 24px 大字号下限 >48px、六字标签折两行非逐字竖排、`--vsidian-content-font-size` 注入后 min px 真实增大、窄容器列宽和≤网格恢复后下限重新生效、elementFromPoint 命中标签文字不裁切）；style-contract baseline + 八项全绿（`live-table-grid-row` 条目双语描述改字号感知下限，指南产物随附）。
  - #372 两列离表高度优化：`tableHeightPlan` 纯函数 23 例（6/1 对 4/4 评分反例、折行估算矩阵、粗搜细搜不劣于基线、同分决胜序、确定性、预算降级、T01 下限与窄容器收缩）+ `liveTable` 调度 12 例（表内零搜索、离开恰好一次、同版本去重、回表/删表/区间迁移/隐藏/缺度量取消、IME 定稿非最长行仍失效、两表隔离、大表降级不重试、迟到载荷四元组拒绝、发布零扫描）+ dce9a5d8 销毁回收 1 例（待执行任务与计时器随 destroy 清理、零搜索零发布无崩溃）；全量 vitest 6239 例；浏览器四定向套件（tableCaret/blockquoteTablePaint/tableCellLive/tableEmbed）绿——README「引用与反链」两列表退出后可见总高度低于轻量基线（首末网格行高差真实几何）、表内键入/Tab/矩形拖选/真实 IME 组合期间搜索为零、退出后恰好一次且零写回。
  - #373 多列与大表预算：`tableHeightPlan` #373 组 11 例（三列 16→14 行不劣于基线、确定性、空列/窄容器无 NaN 且恢复回常规下限、三类预算边界（5 列 125 行恰好在 20000 评估上限）、千行确定降级、密集 br/超长格/混排有界、列数超上限、多列同分决胜、两列经统一入口与 #372 逐字节一致）+ 调度 7 例（含千行红线 <20 行/DOM<150、格内嵌入父表暂停、销毁回收）；全量 vitest 6257 例、启动器契约 121 例；浏览器四套件串行全绿（三列 30 行/六列 20 行退出后恰好一次发布且真实总高度下降、轨道和≤行区、无横向裁切、同行同水平带、第三列控件命中、滚动离屏重挂消费同一计划、同版本去重；引用内三列窄容器 420px 收缩无 NaN/负宽）；style-contract baseline + 八项双检查绿（公开入口零改动）；性能证据 `docs/perf/2026-10-table-height-opt.md`（纯计算冷 0.8–1.7ms / 热中位 ≤1.1ms、候选 10、评估 3030–6250、千行表确定降级 0 候选 0 评估、显示重排上界 33–43ms 含 CDP 往返、键入 keydown→input 中位 0.4–0.6ms 与表规模无关、挂载格数视口量级）。
  - **CI 断言跨字体加固（d9349f74 及后续）**：CI Linux 曾因字体度量量子化在 blockquoteTablePaint 失败两次——T02 头 #372 场景（184=184）与 T03 头 #373 引用三列场景（490=490），均为「优化模板已换但真实高度持平」；处置为 README 与引用三列两冻结样例高度断言改「不劣于轻量基线 +1px」（完整优化同模型不劣于基线的真实契约），撤去模板必变与无条件 publishes 断言（保留基线时合法走 discard 不计数）；tableCaret 顶层三/六列设计样例保留严格高度下降断言（CI 实证绿）；四处退出等待统一补 80ms 布局沉淀；本地六种 CJK 字体（YaHei/SimSun/sans/serif/mono/Arial）两 fixture 均 -42/-63px 实证机制对字体不敏感、边缘在阈值，本地 workers=1 双绿。
- 人工待验（A57，编号对应状态表观察点）：
  1. **真实中文 IME 组词期间列宽稳定**：表格内用真实中文 IME 组词（候选窗翻页选字）——列宽应保持稳定不重排，组合定稿后仍在表内应仅局部更新、不整表跳动；浏览器套件已用真实 IME 事件驱动，但候选窗真实观感与手感需真机。
  2. **物理鼠标点选与控件命中**：用物理鼠标点选各格、悬停边沿点阵把手与新增行列窄条——命中应正确，列宽变化后把手/窄条/加号不偏移出所在行列；同表拖选跨格的蒙版应贴合格边界。
  3. **大字号/窄面板观感**：把编辑器字号调大（如 24px）并收窄面板——短标签列应保有约三字一行的可读下限（不逐字竖排、不裁切）；面板收窄到各列下限放不下时按比例收缩、列宽和不超网格，恢复宽度后下限应重新生效。
  4. **README 引用表六字标签折两行**：打开 README「引用与反链」小节的两列表格——六字短标签应折成两行（每行约三字），标签文字完整可见不被裁切，与长说明列同顶对齐。
  5. **离开编辑后表格变紧**：在表格内编辑若干内容后把光标移出整张表——表格应一次收紧（整表可见高度下降、长行空白减少）；表内切格/连续键入时列宽不得跳动；同内容再次进出表格不得重复抖动。
  6. **字号变化后下限跟随**：修改编辑器字号设置（或经 CSS 片段改 `--vsidian-content-font-size`）后重新进入表格——短列下限应随新字号变化，不应残留旧 48px 观感；改字体族后同效。
  7. **布局零写回体感**：观察列宽自动调整前后——源文本不应变 dirty（标签页无未保存标记），Ctrl+Z 不应撤出任何列宽变化（调整不占撤销记录）。
  8. **结构操作后立即重算**（2026-10-05 验收反馈补丁）：把手拖拽重排行/列、删除整行、删除整列后，表格应**立即**重新适配列宽——不需要把光标移出表格或滚动页面。观察点：删掉携带最长内容的行/列后其余列应收宽变紧；列重排后每列宽度应对应重排后的内容（不残留旧列序的宽度分配）。
- 2026-10-05 验收反馈补丁（结构操作后立即重算，同 worktree 同分支追加提交）：用户验收 A57 期间提出「把手拖拽、整行、整列删除后，立即一次完全重算」。诊断（Playwright 直连生产控制器，独立最小脚本已删）实证两条缺口——活动态删行后光标跟随留在表内（无离开事件，1.2 秒零重算）；把手拖拽是纯指针操作不要求光标进表，非活动表结构变更后 docChanged 不请求扫描（模板与列序错位一直挂到下次滚动/进离表）。实现：`requestTableReworkOptimize` StateEffect（`tableHeightScheduler` 导出）由三个操作的编辑事务自带（`runTableEditAt` 的 deleteRow/deleteColumn 与 `runTableRowMove`/`runTableColumnMove`，载荷 = 事务前表格 from），调度层经 `u.transactions` 逐笔读取并随事务映射入 `pendingForce`，flush 冲量内消费——与「离开触发」唯一差别是豁免活动态检查；IME/嵌入/隐藏守卫、四元组复核、指纹仲裁同流程。不挂面：插入行/列（操作后通常继续填内容）、退格删空行、格区删除。诊断双路径修复后均 100ms 内重算；期间实证一例 CM6 API 误用（`ViewUpdate.effects` 不存在——effects 在 Transaction 上，首版调度器插件崩溃被 CM6 移除且连带挂载扫描失效，`pageerror` 无输出、仅 console error 可见，`u.transactions` 修正后恢复）。测试 tableCaret 新场景 `height-optimize-rework`：①活动态删行（searches 等值等待 + 光标仍在表内断言）②③表外把手拖列/拖行（非活动路径）④进表删列（computed 轨道随列数）——四步各自恰好一次完整搜索、结构编辑恰好一笔 edit.request 出站（布局重算零写回）；等值等待（===）天然防超额。
- 已知边界：
  - **千行表降级**：超过格评估预算（20000）的大表在预检阶段确定降级为 #371 可读轻量计划（0 候选 0 评估、不跑搜索），同签名不自动重试；降级表列宽保持可读但不做整表高度优化。
  - **估算与真实折行的度量差**：评分用字符启发式 + 0.98 安全系数悲观化，与真实字体 advance 有 1–2% 偏差；恰在「N 字整」刀口宽度的内容，个别字体（CI Linux 字体度量量子化实证）下选中布局的真实高度可能持平而不下降——blockquoteTablePaint 的 README 与引用三列两冻结样例断言因此为「不劣于」，tableCaret 顶层三/六列设计样例（周期性全短行杠杆）保留严格下降且 CI 实证绿。真实观感若见「退出后表格没变化」且内容以长段为主，属该边界而非失效。
  - **表外编辑延至下次事件**：初次挂载时不在视口的表只保留轻量计划，优化延至滚动可见且非活动时；字号/字体/容器变化经事件驱动在下一事务生效——设置改完立刻看表可能延迟一拍。
  - **CI 轮次留痕**：本批代码轮 CI 中两轮挂红均有归属——T01 头（d091d686，报告 `run-Sl0FZS`）仅 mixedEmbed 失败（图片重试 alt 文案断言，图片域与本批无关，T02 头轮同套件通过），属 #272 同族环境抖动观察不重跑；T02 头（dce9a5d8，报告 `run-EYEJtV`）blockquoteTablePaint 失败，定位为 Linux 字体度量量子化（换模板等高），已由 d9349f74「不劣于」契约加固。最终合并头 CI 以全绿为准，若 mixedEmbed 再现属新问题另行开票。
- 操作入口评估：本批**无新增操作与设置**——列宽下限与整表优化均为内部排版规则，不新增公开 CSS 变量、命令、快捷键或设置页条目（`live-table-grid-row` 契约条目为既有入口的双语描述对齐）；列宽调整纯显示层（零写回/零 dirty/零撤销），无用户可绑定行为，不涉快捷键注册评估。

## #377 T02 全文件清单、资源候选与增量维护（2026-10-06）

- 实施分支：worktree `vsidian-wt-377`，分支 `feat/377-t02-file-catalog`（基于 T01 已合入的 e9a398dd）。
- 架构落档：`src/shared/vaultFileCategory.ts`（空查询资格零 IO 后缀派生——图片后缀与图片管线同源、文本后缀与代码语言注册表同源、音视频集中新声明）+ `src/shared/vaultFileCatalog.ts`（单文件原子持久化 catalog.json 的序列化/解析/核验 diff 纯逻辑）+ `VaultIndexService` 内嵌清单状态（每根 `catalog` Map 与引用索引 model 分立——清单就绪不撑引用就绪，rename 候选仍按 hasData 判定）；watcher 升级为全文件域（md 事件走既有增量管道、非 md 事件只维护清单，目录身份不入清单）；清单变更经调用方聚合 notify 广播（#200「批末一次」契约保持），provider 在 onChange 广播点新增 `wikilink.invalidate` 失效信号——候选会话在场的 webview 去抖 300ms 重发当前查询（不展示陈旧候选）。
- 自动化已证实：
  - 单测：`vaultFileCategory.test.ts` 11 例（分类矩阵与空查询资格）+ `vaultFileCatalog.test.ts` 10 例（往返/损坏重建/diff）+ `vaultIndexService.test.ts` 新增 11 例（全文件登记与 mtime 语义、排除重算、持久化恢复与损坏重建、watcher 事件三态、md 保存与 rename 批同步清单、周期核验与失败目录不移除、代次守卫、未就绪回退 updating、分页、未保存编辑不冒充 mtime、清单就绪不改变 rename not-ready）+ `protocol.test.ts` 新增 2 例（offset/catalogGen 校验器正反例）；服务+维护+协议合计 228 例绿；全量 vitest 见回归记录。
  - browser：`wikilinkSuggest` 套件 20 场景全绿——T02 新增 5 场景（触底 ↓ 续页 offset 出站与条目追加、跨清单代次追加页不拼接重取首页、续页在途不重复出站、invalidate 去抖重发与整体替换、无会话零动作）。
  - 真宿主集成：新增两用例（`双链联想：全文件清单资源候选与类型过滤`——catalogFileCount/complete/generation 观测、catalog.json 落盘断言、空查询无 .pyc、`T02素材` 查询命中 png/pdf/mp4/txt/pyc、node_modules 排除域不入、png 确认插入完整文件名别名；`双链联想：清单随文件事件与更名更新`——外部 writeFile/fs.rename/fs.delete 后候选随清单更新、旧名退场）与 T01 用例回归，三项定向 PASS（logs-t02-itest-suggest3.log，EXIT=0）。
  - style-contract：baseline 复验 + 八项检查双绿（`wikilink-suggest-status` 条目双语描述补分页剩余提示，指南产物随附重生成）。
  - 诊断留痕：集成首轮两用例失败的根因取证（宿主应答日志实证「查询执行时清单尚为旧态、upsert 后无重查通道」）已在修复轮移除调试日志；watcher→清单链路经独立诊断用例实证（228→229，约 3s 含 800ms 去抖）后删除。
- 人工待验（真实 IME/物理输入/大库观感，自动化不替代）：
  1. **大库首建与空查询手感**：在文件数较多（数千以上）的工作区首次激活——空查询候选应秒级可用（清单与 md 扫描并发，不互相等待）；输入逐字响应无卡顿（容量与停顿数字的正式测量归 T07）。
  2. **真实 IME 输入中文文件名查询**：组合期间候选随组合更新、选词确认不误触候选 Enter；`↓` 触底续页在真实键盘连续按住时的节奏感。
  3. **外部工具改名的及时性**：用资源管理器/其它工具增删改附件后回到 VSCode——候选应在事件去抖（约 1s 内）更新；外部整目录删除依赖周期核验（约 10 分钟，#198 已知边界对清单同样适用）。
  4. **Remote SSH**：远程工作区清单枚举（workspace.fs 逐层列举）与断连恢复（失败目录不冒充删除、重连后焦点回归核验自愈）——本机无远程环境，待远程实测。
- 全量回归与失败分拣（2026-10-06，本机 Windows）：
  - 单测全量：vitest 6349 例通过（首跑 4 例失败均为「构建产物缺失」——worktree 无 out/，重跑 compile 后绿；含 T02 新增 34 例）。
  - browser 全量：33 套件中 32 绿，mixedEmbed 失败——**基线差分排除本批**：失败断言读外链图 `https://e.example/i.png` 的 alt，实际值是失败态文案（图片请求失败改写 alt 的竞态）；基线 worktree（e9a398dd）首跑 PASS、复跑 FAIL，T02 分支五连败——系统 DNS 对 e.example 的负缓存形成后失败加速、断言落入改写后窗口，与 #371 批次落档的 mixedEmbed 同签名同判定（环境性，CI Linux 通道不受本地 DNS 影响）。分拣日志：logs-t02-browser-mixed-rerun*.log、logs-baseline-mixed*.log（基线 worktree 已清理）。
  - 集成四分片：4/4 片共 7 项失败，全部为**宿主剪贴板族**（#69/#79-81/#84/#162/#183/#291/#318，等待剪贴板/搜索结果超时）；单宿主复跑仍失败后做基线差分——基线 e9a398dd 同样失败（「大纲复制五项」「块链接两项」两项抽样），**本机剪贴板环境既有问题**（#202 落档环境族同源；本机本轮独立桌面宿主剪贴板不可写），非本批回归。双链联想三用例（T01 + T02×2）定向单宿主 PASS。
- 已知边界：
  - 同步查询内的评分未分批让出（沿用 T01 同步内存查询契约；10 万文件级停顿测量与必要的异步化归 T07 容量票，届时按实测决定）。
  - 清单扫描窗口内到达的文件事件经 pending 重放闭环；重放期间的新事件由周期核验兜底（极端窗口）。
  - 外部整目录删除无逐文件事件——清单同 #198 边界依赖周期核验/完整重建。

### 双链联想 T04：标题候选、未保存正文与重名提示（#379，2026-10-06）

- 实施：worktree `vsidian-wt-379`，分支 `feat/379-t04-heading-suggest`（基于 de8922a0）。交付：`src/shared/wikilinkHeading.ts`（ATX 枚举/规范化同名标记/前缀过滤；normalizeHeadingText 自 wikilinkTarget 提炼为单一事实源并 re-export）、`src/host/wikilinkHeadingSource.ts`（目标解析 → TextDocument 优先读取 → 候选编排，ports 注入）、`src/shared/protocol.ts`（wikilink.heading.query/.result 与 WikilinkHeadingItem + 双向校验）、`documentSession.whenEditsSettled`（未保存正文协调——查询先等在途 edit.request 应用）、webview 标题阶段接线（候选/toast/状态行/i18n）、`wikilinkField` 标题确认与竖线计划。样式零新增（标题行复用 item/name/dir 类，契约条目双语描述修订 + 指南重生成）。
- 自动化（TDD 先红后绿）：
  - 单测全量：vitest 6446 例通过（新增 wikilinkHeading 12 + wikilinkHeadingSource 11 + wikilinkField T04 段 8 + wikilinkSuggestSession T04 段 11 + 协议校验 2）。
  - browser：wikilinkSuggest 套件 33 场景全绿（T04 新增 5：# 转阶段出站与候选渲染、Enter/Tab 确认、重名 toast、| 接受高亮、非 md/空态；T03 两场景按 T04 语义修订）。
  - 集成：双链联想六用例（T01/T02×2/T03 修订/T04×2）定向单宿主全绿，绘制层断言含 `paint.wikilinkSuggest.names/visible` 与 `paint.toast.visible/text`（重名提示）；未保存正文场景经另一面板 applyEdit 加/删标题后候选即时反映。
  - style-contract：baseline 复验 + 八项检查零失败（wikilink-suggest-popup/item 条目描述双语修订，样式规则与类名零变更）。
- 已知边界：
  - 标题查询一期不建缓存（每次读当前 TextDocument/磁盘——「缓存只加速不替代版本核对」由不建缓存满足；大文档枚举费用归 T07 测量）。
  - IME 组合期暂缓未出站的来源输入不在 whenEditsSettled 协调范围（宿主不可见；组合中的是锚点前缀非目标正文）。
  - 目标正文变化通知复用既有 wikilink.invalidate 通道（索引覆盖层冲刷 500ms 防抖后广播）；无出链目标的未保存变化不触发覆盖层 notify——此时依赖锚点输入/删除重开的新查询读取当前正文（集成场景三实证）。

### 双链联想 T07：容量、跨环境回归与交付收口（#382，2026-10-06）

- 实施：worktree `vsidian-wt-382`，分支 `feat/382-t07-capacity-regression`（基于 f38775ad——V01 与 T01–T06 全部合入后）。本票零 `src/` 行为变更（收口票）：交付容量基准脚本与实测报告、来源无路径契约补钉单测、全量门禁分拣与人工待验汇总。
- 全量门禁（首轮日志与工具报告落 `out/test/t07/`，失败逐项分拣）：
  - 单测全量：vitest 6 503 例中 6 499 过，4 例失败均为「构建产物缺失」（worktree 初次未构建——i18nBundleBytes 读 `out/webview/main.js` 不存在，测试自述先跑 compile）；`npm run compile`（EXIT=0）后该文件复验 8/8 绿。属环境前置缺失，非代码回归。收口补钉「来源无路径/不属于任何根 → no-workspace」单测（vaultIndexService 89/89）。收口终跑全量（提交后复核）单测 6 504 例中另有 plainPasteInteraction「图片加文字遭宿主 error 拒绝」1 例失败——定向复跑该文件 10/10 全绿，flaky 确认，归 #318 剪贴板族已知环境噪声（批次说明在案；首轮全量该文件通过）。
  - 生产 browser 全量：81 套件 80 过、总耗时 279s（`browser-runs/run-IV6dAS`，报告与逐脚本日志留存）。唯一失败 mixedEmbed 场景 D2——断言外链图 `https://e.example/i.png` 的 alt，实际值是失败态文案（图片请求失败改写 alt 的竞态）；复跑同败（run-tE3dqZ）。分拣：与 T02 批次落档同签名同判定（本地 DNS 对假域名负缓存形成后失败加速，断言落入改写后窗口，环境性）；另 b700eb87（#346 图片失效提示覆盖 alt 记忆，2026-10-05 已在 main）使改写更确定发生——两证据一致指向 main 既有，非本批回归（本批零 src 改动）。CI Linux 通道不受本地 DNS 影响。
  - 开发宿主集成四分片：`VSIDIAN_ITEST_SHARDS=4`，4/4 片宿主退出码 0，共 326 用例（82+82+81+81）全 PASS、零 FAIL（首轮因 worktree 无宿主缓存在版本解析阶段 ECONNRESET——外网下载抖动，junction 主工作树 1.82.3 便携宿主缓存后复跑成功；逐片日志 `integration-dev-s1..4.log`）。
  - style-contract：`check:stylecontract:baseline`（基线 0.4.0↔候选 v0.10.0，映射表 89 行零差异）+ 八项检查零失败（一条常规 WARN：0.10.0 未固化进基线快照，经 CHANGELOG+tag 交叉验证纳入受信任集合）。
  - 安装态：vsce 打包 EXIT=0（vsidian-0.10.0.vsix，314 文件 4.69 MB，红线 11.5 MB 内）；`runInstalled.mjs` 首轮 325/326——P2-09 递归孙位绑定 1 例失败（「五个孙位全部绑定」实际 3 个，孙卡异步挂载等待竞态；开发态同用例同轮 PASS，该断言 a4251a96 历史上有口径敏感记录）；**复跑 326/326 全 PASS、EXIT=0**——判定 flaky（时序敏感），非稳定失败、非本批回归（#286 引用域用例）。两轮日志 `installed.log` / `installed-rerun.log`。
- 三档容量测量（[解读文档](../perf/2026-10-wikilink-completion-capacity.md)，原始数据 `docs/perf/data/wikilink-catalog-bench.json`，基准 `test/perf/wikilinkCatalogBench.mjs`，纯 Node 直驱生产 VaultIndexService + 真实 fs 端口）：
  - 首建墙钟 0.76s/6.99s/267s（1千/1万/10万），事件循环最长停顿 12/42/450ms；冷启动恢复中位 12/50/446ms 且三档均走 catalog.json 缓存（未重写判据）。
  - 查询中位：空查询 0.88/2.6/42ms、短英文 3.2/26/248ms、长查询 5.7/55/516ms；逐字输入 6 步总 19/99/962ms——**10 万档单步中位 148ms 超出流畅输入预算**，评分分批让出/会话缓存留待后续票按本数据决策。
  - 单文件事件→清单可见三档均 ~870ms（800ms 去抖主导）；覆盖重算中途取消成立（被取消轮即时收敛、重入轮终态清单完整）。
  - 缓存边界：附件正文哨兵三档均未泄漏进 catalog.json（10 万条目 5.0MB，每条约 51 字节）；空查询域恰为 md+常用资源（仅登记类型不进空查询、可被有查询命中）。
- 补充矩阵证据核对（既有自动化，本票汇总）：
  - 多根/嵌套根归属：vaultIndexService 单测（跨根不解析/嵌套根归最具体根/新增嵌套根覆盖重算）；集成「根增删」用例。
  - 无工作区/来源无路径：标题侧 wikilinkHeadingSource 显式 no-workspace 单测；文件侧本票补钉同型分支单测；browser/集成候选状态行（不可用提示）既有断言。
  - 损坏缓存重建：vaultFileCatalog 降级矩阵 + vaultIndexService「健康恢复不重新列举/损坏走全量重建」。
  - 丢事件：watcher 事件维护单测（创建/删除/不可访问不冒充删除）+ 周期核验兜底单测（无事件漂移由核验检出）+ 扫描窗口 pending 重放（T02 记录）。
  - 权限失败：inaccessible 三态（missing/inaccessible 区分）单测族；容量基准语料含读取失败目录路径。
  - 重名标题 toast：browser wikilinkSuggest「重名 toast」场景 + 集成 `paint.toast.visible/text` 绘制层断言。
  - 块 ID 收尾：probe375（V01 真宿主探针）+ 集成「跨文档无 ID 块补写、撤销撤回与重做重建」「同文档合为一笔受控操作」「目标改动淘汰接受与已有 id 复用」（本轮安装态两轮均 PASS）。
  - 双语言与明暗主题：界面文案 i18n 契约（编译期 parity + 源码 CJK 扫描）；明暗主题经 style-contract 指南/基线钉住，browser 用例在默认主题下驱动。
  - Windows/POSIX 路径语义：isWindowsHost 注入单测钉 win32 语义（CI Linux 同按 win32 断言）；LF/CRLF 归 NewlineCoordinator 既有契约（本批 T06 表格格内路径已复用）。
  - IME：browser wikilinkSuggest 组合期不接管场景 + A1/A3/A5 既有物理 IME 场景（人工）；表格矩阵：tableCellLive/tableEmbed/embedLive 族 browser 全绿（本轮含）。
  - 本轮未复现批次已知噪声：把手拖拽插入线族（tableCaret/tableEmbed）本轮 browser 全过——环境性既有问题的判定不变，留观。
- Remote SSH：**未执行**（本机无可用远程环境与凭据）。待验步骤：① Remote SSH 连接真实远端，工作区含数百以上文件与子目录；② 远端激活后触发双链联想——候选应可用（清单经远端文件系统枚举，首次构建较本地慢属预期，状态行如实呈现部分就绪）；③ 远端增删附件文件后候选在事件去抖后更新；④ 断开 SSH 再重连——候选不把不可访问误报为文件删除（inaccessible 保留条目），重连后焦点回归核验自愈；⑤ 远端主题/语言切换正常。与本票无关的 A11/A12/A18 既有远程场景一并适用。
- 人工待验汇总（双链联想批次 T01–T07，自动化不替代）：
  1. **真实 IME 中文/日文查询**：组合期间候选不接管选词；目标区输入「设计」等中文逐字响应手感（数千文件库应无感知延迟）。
  2. **物理键盘节奏**：↑/↓ 连续按住翻页触底续页、Enter/Tab/Esc/`#`/`^`/`|` 各转阶段按键的实体手感与时机。
  3. **物理鼠标**：候选列表滚动、重名标题 toast 阅读后消失、候选浮层在缩放/字号变化下的定位。
  4. **大库观感**：万级以上文件工作区首建期间输入 `[[]]`——部分就绪提示与可用候选并存的真实观感（10 万档逐键延迟已知，见容量解读）。
  5. **双语言与明暗主题**：中/英界面下候选文案、明暗主题下候选浮层与高亮对比度。
  6. **外部工具改名/删除附件**：资源管理器操作后候选及时性（事件去抖约 1s；整目录删除依赖周期核验约 10 分钟——#198 已知边界）。
- 已知边界与未决：
  - 10 万档同步评分逐键 148ms 中位（见容量解读「待验与边界调整建议」）——评分分批让出/会话内缓存归后续票，本票不动实现。
  - mixedEmbed D2 断言与 e.example 假域名的竞态在本地 DNS 负缓存下必败——建议后续把该 fixture 图改为本地可靠资源或 stub 网络（属 #346 域，非本批）。
  - P2-09 孙位绑定断言的挂载等待窗口偏紧（安装态首轮偶发）——归 #286 域，非本批。

## 菜单场景图标（#441，2026-10-11）

用户查看 13 枚图标的逐张预览后授权接线。新增资产覆盖表格操作 10 枚与图形块预览/导出 3 枚；链接菜单沿实际登记复用外链、链环和复制图标。[资产记录](../../media/quick-actions/menu-scenes-ai-prompt.md)保留生成提示词、原图与裁切口径。

自动化证据：图标生成器通过，40 个菜单引用 key 的明暗 SVG/CSS 契约完整；真实浏览器右键与截图墨迹像素覆盖浅色、深色、高对比度主题，`contextMenu` 22 场景通过。新增运行时 SVG 已纳入包内容检查，缺失任一新增资产会失败。

样式兼容：沿用 `.vsidian-context-menu [data-icon]`、`.vsidian-context-menu-icon` 与 `--vsidian-context-icon` 入口，只增加 13 个 key 的规则。已发布基线为 v0.11.0（`c16349acade8b17f2ebc1ec91c9de8c3746c3010`），本批未发布场景登记以 `a9c7ce45c3986075357c874bca4737f26b99558b` 固定；旧选择器、作用域与遮罩语义保留，历史样式契约检查通过。

- [ ] 在真实 VSCode 宿主中用物理鼠标打开表格、引用块内表格和图形块的右键菜单，核对全部新增图标的 18px 辨识度与留白。
- [ ] 分别切换浅色、深色和高对比度主题，核对图标、文字与背景的实际对比度。
- [ ] 对照插入行/列、删除行/列、选择行/列与 SVG/PNG 导出，确认图形语义能区分各项。自动化与授权接线记录不代替上述人工实测。

## 行为冲突管理组头样式对齐（2026-10-12）

用户验收反馈（截图标注）：附加组件分页「行为冲突管理」作为组标题未带标准组头样式——标题游离组卡片外、比卡片内容多缩进约 20px、无图标，与「编辑器」分页各二级组（图标 + 卡片全幅头部）形态不符。同批确认「编辑器」分页五个二级组本身样式与图标无缺陷（浏览器探针逐组核过：图标在场、几何标准）。

修复口径：组头同构于编辑器页二级组——h3 挂进 `.vsidian-settings-group` 承载负边距全幅头部与下边线；新增「分流合流」内联字形（用户 2026-10-12 拍板，git-merge 线性化）置左 16px；提示文案与行为行收进同一卡片。设置页样式属内部类名、不入公开样式契约（CSS 内注释钉住）。

同日二轮反馈跟进：组卡片不应嵌套在分页 section-content 大卡片内（卡中卡）——附加组件页改为 bare 装配（`SettingsPageSection.bare`），分页内容不套大卡片，组卡片直挂页面列表（形态登记于 ui-patterns §2.1 分页容器语言两型）。

自动化证据：单测 `addonBehaviorManageSection` 12 项（组头同构与 bare 不嵌套断言）与全量 7697 项通过；浏览器 T08 用例含组头几何绘制层断言、「不嵌套 section-content」断言与 bare 容器绘制层断言（透明底/零描边/零圆角），settingsPage / addonSettings / addonSidebar 套件全绿；`npm run compile` 与 `npm run check:stylecontract`（8 项）通过。

- [ ] 真实宿主打开设置页 → 附加组件，目视核对「行为冲突管理」组头与「编辑器」分页各组观感一致（图标、通栏分隔线、左对齐），且组卡片直接位于页面内容层（无外层大卡片包裹）。
- [ ] 安装附加组件并注册输入行为后，核对行为行进卡片后的行距、徽章与调序按钮呈现；空态核对「暂无已注册的输入行为」仍在组卡片内、页内无卡中卡嵌套。

## Mermaid Codex 预设（2026-10-13；内核版已退役，转组件版验收口径）

> **2026-10-17 退役注记（#535 / T08）**：内核 Codex 预设与「Mermaid 渲染主题」设置入口已删除——下方 checkbox 中依赖内核入口（选择预设、Codex 内置配色）的项在当前版本无法按原路径执行，其验收对象转为**组件版 Codex**（安装 vsidian-codex-bridge 后经「外观 → 主题」页选择）。按清单纪律未勾选记录不删除：原口径保留作历史，组件版验收在 bridge 仓或本清单后续批次重开。默认主题相关的待验项（拖选/复制、弹窗快照、明暗跟随、灰底与空行）不受退役影响，继续有效。

入口：「外观 → 预设主题 → 代码块渲染 → Mermaid 渲染主题」（**已随 #535 退役**——本节以下为退役前口径的记录），默认保持原有渲染。Codex 预设影响内置流程、时序、类、状态、ER、甘特和饼图，保留图内配置、节点形状与显式样式；弹窗仍是打开时快照。完整范围与参考版本、布局差异见 [appearance-merge.md](appearance-merge.md)「预设主题与 Mermaid Codex」。

自动化：设置页浅/暗两轮覆盖保存、重开回显、搜索路由和绘制层；真实 Mermaid/CSP 覆盖节点填充、文字墨迹字重、圆角、折线、Live/阅读和 SVG/PNG 导出；真 VSCode 1.82.3 覆盖正式设置广播、双模式可见性与面板重开。旧样式入口、旧片段与虚拟化重挂继续经过历史契约测试。运行报告保留于任务工作树的 `out/test/` 和 `.vscode-test/`，不随包分发。

- [ ] 在真实宿主通过上述入口选 Codex，重开设置页和文档，确认选项、流程图外观保留。
- [ ] 在亮色主题核对浅蓝节点与深色文字；切换深色或暗色高对比度主题后，七类图形采用深灰画布、深蓝节点与浅色文字，流程图仍用指定辅助灰；切回亮色恢复原配色。
- [ ] 对照参考截图核对节点与标签观感，并接受或提出原生 ELK 父节点偏居中、尺寸和箭头形状的差异。代理截图对照不表示用户认可。
- [ ] 在 Live、阅读与弹窗中目视检查中文、长标签、菱形、子图和显式样式；实际打开导出的 SVG/PNG，确认文字完整与缩放质量。

2026-10-14 弹窗与常态选字修复：`graphicPopup` 已覆盖原生拖选、Ctrl+C 复制、正文光标不变、弹窗拖动不产生文字选区、默认明暗与 Codex 的画布颜色，以及 PNG 画布的实际像素。自动化结果不代替日用安装版验收。

- [ ] 在 Live 与阅读常态拖选图中文字并复制，确认图形保持可见，Live 正文光标不落入围栏。
- [ ] 弹窗中从节点文字与连线标签上左右拖动，确认只平移，无文字选区；关闭、刷新、滚轮与键盘缩放正常。
- [ ] 明暗主题下检查弹窗标签对比度，Codex 图形亮色为白色画布、暗色为深灰画布，流程图边框与连线使用 `rgb(184, 185, 186)` 辅助灰；导出的 SVG/PNG 保留背景，长标签不截断。
- [ ] 默认主题弹窗保持打开时切换宿主明暗，确认图形与画布保留一致的快照配色；点击刷新后同时采用新主题配色。

2026-10-14 暗色参考重新适配：基线为 1.0.2 / `17b999fddddf609d8ddfe1929d94d28946e55172`。`graphicPopup` 已覆盖七类图形的真实明暗颜色，六类补充图的 Live／阅读暗色绘制、明暗往返、图内覆写与 SVG/PNG 导出背景；Codex 和默认主题弹窗都验证快照保持及刷新同步。参考目录 `dark-marmaid` 中 ER 图的浅底白字修正为深色交替行，实际绘制层与对比度单测钉住两种底色。

2026-10-14 Live 图形灰色外沿与多余空行修复：图形保留原外壳，所在代码行仅在显示图形时透明，前后 CM6 光标缓冲元素不再撑出额外空行；浏览器覆盖实际占高、双模式切换、默认／Codex 明暗呈现及源码底色恢复。

- [ ] 在安装版 Live 模式确认图形四周不再出现源码灰底、上下没有额外空行；切换阅读模式外层一致，点击编辑按钮后源码背景正常。

- [ ] 对照六张暗色参考图检查配色，流程图确认深蓝节点、浅色文字与原辅助灰；原生布局差异继续遵循上述规格。
- [ ] ER 的全部属性行白字清晰，时序注释、甘特关键任务和饼图图例辨识度可接受。
- [ ] Codex 弹窗保持打开时切换宿主明暗，画布与图形保留同一快照；刷新后二者同时采用新配色，导出文件的背景一致。

## Codex 旧设置迁移与内核退役（2026-10-17，#535 线 1）

升级迁移与一次性引导已自动化覆盖（三档矩阵、标记一次性、不覆盖组件选择：单测 15 例 + 集成迁移用例；通知在测试宿主短路，真实观感需人工确认）。

- [ ] 在曾选择 Codex 主题的安装版升级到本版本后首次启动，确认收到一次迁移说明通知（告知去向、当前回落默认、安装与选择归用户），主题已回落「默认」；重开文档、重启 VSCode 与多窗口不再重复收到该通知。
- [ ] 确认「外观 → 主题」页不再出现内置 Codex 单选项；安装组件版 Codex 后该主题出现在同一列表，选择后图形按组件版渲染（组件版安装态链路已由线 2 自动化验证：真实安装 bridge 后主题登记、渲染选路与停用回落，见 addon-themes.md §10.1；视觉对照归下方线 2 清单）。
- [ ] 图表默认渲染与明暗联动、弹窗快照、导出行为与退役前默认主题一致（无回归观感差异）。

## Codex 组件版安装与视觉对照（2026-10-17，#535 线 2）

自动化已覆盖：真实安装链两阶段（v1.1.0 旧 VSIX 内旧枚举合法、本分支 + bridge 同装）——主题登记、渲染选路走组件、停用回落与恢复、升级迁移三档语义（报告 `out/test/t08-phase-*.log`）；包体实测与阈值提案（见 addon-themes.md §10.1）。以下为不重复色板对拍（bridge 仓契约测试已逐值对拍内核色板）后的视觉与真实体验待验项。

- [ ] 安装 vsidian-codex-bridge 0.1.0（GitHub Release），在「外观 → 主题」页确认 Codex 出现在组件来源分组；选择后六类图型（流程、时序、类、状态、ER、甘特）+ 饼图按组件版渲染，流程图使用 ELK 布局——与退役前内核 Codex 观感对照无肉眼可见差异。
- [ ] 组件 Codex 选中态下：VSCode 明暗切换后六类图重绘配色正确；图表弹窗打开时保持快照、刷新后采用新配色；SVG/PNG 导出背景与正文一致；图内显式配置与 `classDef` 覆写仍先生效。
- [ ] 从 1.1.0 安装版升级到本版本（曾选 Codex 主题）：首次启动收到一次迁移说明通知，文案自然、操作去向清楚；重启与多窗口不再重复；随后安装 bridge 并选择 Codex 主题，确认旧键残留不影响新选择。
- [ ] VSCode 跟随系统明暗时切换系统亮暗，组件 Codex 主题的已开文档图形随之更新（安装态真实系统联动，自动化通道无法覆盖）。

## 删除线渲染与表格选区（2026-10-14，#483/#484）

入口：Live 视图直接键入 `~~文字~~`（或经快速操作条/右键「删除线」）；表格单元格内输入含 `<br>` 的多行内容后全选该格（Ctrl+A）。

自动化：单元 liveDecorations #483 describe（发射/显形/残缺/行内代码排除/表格格内/增量对拍）、obsidianAlias 浏览器绘制层断言（line-through + 原名类同元素）、tableCaret 浏览器 table-selection 三场景（粗体/删除线围栏与普通跨行文字的选区块几何 vs 格盒，红→绿钉住）；样式契约八项检查通过（limit-strikethrough-live 迁移为已解除记录、新增 inline-strikethrough-live 条目）。

- [ ] 真实 IME 键入 `~~` 补全与文字输入后，确认 Live 正文与表格格内均呈现删除线；光标移入显形 `~~`、移出恢复隐藏。
- [ ] 表格格内跨视觉行内容（如 `**V2 会话内容` 换行 `**` 换行 `**`）全选，确认高亮不再贯穿整行、不越出表格右边框；对照正文普通折行段落的跨行选区仍满宽。
- [ ] 表格格内长内容折成多行后拖选跨折行：选中底色两侧须止于格**内容盒**，不得覆盖单元格左右内边距（蓝色高亮不得整条披到格留白上）；同时选中区域仍须铺满内容盒宽度，不能只包住文字。
- [ ] 多光标设置关闭后重复上述表格选区，确认原生选区路径观感可接受（原生路径未做格内 clamp，如观感受到影响请反馈）。

## 选区补绘与组合格式（2026-10-14）

用户报告：以行内代码开头的整段无法应用斜体；引用块拖选只看到光标移动；列表／引用操作互相删除标记；引用内列表覆盖引用边距。扩大检查在不透明底色下复现了标题活动行、缩进代码、行内代码、高亮、表格和公式源码的同类选区遮挡。

自动化用例：`quoteBarPaint` 用真实拖选与屏幕像素覆盖上述形态、明暗主题、聚焦／失焦、设置退出／恢复和模式切换；`keybindingEditor` 覆盖整段四种格式及复合前缀五种行内格式的真实快捷键往返；`quickActions` 覆盖按钮可用状态和点击往返。规划单测覆盖引用／列表／标题独立切换、交错容器、单行插入结构及引用内列表的代码块／块级公式包裹与取消。全量验证结果随 PR 记录，日志保留于工作树 `out/test/`。

样式基线为 v1.0.0（`1ced19532a9ef1e1a8a34b1da075fbc8c694469d`）。保留引用／列表别名、背景、竖条和代码选区原入口；通用选区字符装饰与列表组合缩进变量属于内部实现，不增加 `.cm-quote` 的兼容承诺。

- [ ] 真实宿主中，整段选择含行内代码与链接的正文，核对粗体／斜体／删除线／高亮的添加与取消。
- [ ] 物理鼠标拖选引用、标题、高亮、代码、表格与公式源码；切换明暗主题并点击工具栏使正文失焦，核对选区仍清楚可见。
- [ ] 列表添加引用应保留列表；引用内添加、切换或取消列表和标题应仅改变目标结构。核对多行及嵌套条目，确认源码与渲染一致。
- [ ] 引用内列表的圆点、正文、续行与子列表都应位于引用内容边距内；核对长行折行与阅读视图观感。代理自动化不代表人工验收。

## 表格新增带静止悬停（2026-10-14，#496）

自动化通过原生指针与强制度量重配复现新增带重建后消失；候选按当前表格边界恢复新增行/列带显隐，沿用原尺寸、颜色、类名及 12px 热区。自动化结果不代替以下物理鼠标验收。

- [ ] Live 表格先点击单元格使编辑器获焦，把鼠标停在右侧新增列热区，然后仅用方向键移动光标；指针仍在热区时，新增列带不应因控件重建而消失。底部新增行热区同样复验。
- [ ] 鼠标移入新增带后停止移动，入口继续可见；移出，或滚动/调整布局使表格边界离开当前指针后，入口正常隐藏，不残留旧悬停状态。

## 引用表初次可见优化（2026-10-14，#500）

自动化覆盖单层、多层、引用内列表与 lazy 分隔行的引用表；实际行几何同时供度量和优化使用，受控时钟跨过尾随度量发布，并钉住跨越选区／矩形区域所在表零完整搜索。真实浏览器的 README 场景补齐引用前缀，初次扫描、旧格选择器片段及原高度／净宽断言通过。自动化不是用户验收。

- [ ] 真实宿主初次打开含长说明列的引用表，先不进入表格，核对初次布局已能参与高度优化；滚动使引用表重新可见，再核对列序、竖条、缩进和文字完整。
- [ ] 对照单层、多层和引用内列表的表格，进入后键入、退出、撤销，确认源文与容器前缀正常；原表格交互与旧 CSS 片段保持可用。

## 组件统一主题（2026-10-15，#546 / T07）

自动化覆盖宿主登记、主题互斥选择、停用回落与恢复，生产设置页搜索/中英文/来源/保存回显，及组件文档图形的亮暗计算色。T07 保留内核 Codex；组件安装渠道、Codex 退役和旧值迁移属 #535，不能据此视为已验收。

- [ ] 「外观」第四页签显示「主题」，同名组件主题来源清楚；用物理键盘和鼠标选择后只有一项选中，无额外嵌套卡片。
- [ ] 安装主题组件后原首选保持；关闭组件时提示当前回落，重新启用后恢复原主题。
- [ ] 实际重启 VSCode，确认主题首选与设置回显保留；组件不可用时不可用项仍可辨认。
- [ ] VSCode 跟随系统时切换系统亮暗，已开 Live/阅读文档图形随之更新；手动固定 VSCode 暗色后系统变亮，文档仍采用暗色；分别核对两种高对比主题的可读性。
- [ ] 打开的图表弹窗保持原快照，刷新或重开后采用当前主题；default、旧内核 Codex 和普通渲染组件的观感保持。

## 块级原生 HTML 双模式渲染（2026-10-16，#567 / T02）

自动化覆盖两端区间对拍、净化契约（脚本/事件属性/伪造系统锚点负向）、片段替换显隐谓词、真实点击/方向键/跨块选区/多选区与真宿主合并单元格绘制层（paint.html）。以下物理环境项不能由代理自动化替代。

- [ ] 真实 IME：在已显形的 HTML 源码内直接键入中文（组合期间观察候选窗与已输入文字稳定，不因显隐切换丢失未提交输入）；在渲染区外相邻行键入，核对渲染态不受组合影响。
- [ ] 物理鼠标：从 HTML 渲染区内部按住左键拖出到块外段落（跨块拖选），核对显形且选区端点跟随落点、不被扩选为整块；从块外拖入渲染区同样核对。（2026-12-03 起随 #742 改判，验收口径见文末「渲染区点击保护与 HTML 源码淡显」节）：块级渲染区内部起拖改为只选中渲染文字、不显形；行内片段仍按本项。
- [ ] 物理鼠标点击渲染表格内文字与边缘空白，核对均选中完整源码（无「点击某些区域不显形」例外）；点击右上角编辑按钮同径。（2026-12-03 起随 #742 改判，验收口径见文末「渲染区点击保护与 HTML 源码淡显」节）：块级渲染区点击改为受保护——不显形、光标不动；选中完整源码改经右上角编辑按钮（「编辑按钮同径」一项仍按本项核对）。
- [ ] 明暗主题观感：悬停渲染区核对边框颜色可辨（focusBorder 随主题）、编辑按钮底色不透内容；纯 `<style>` 块源码常显不占位。
- [ ] 带合并单元格的表格在 Live 与阅读两模式的观感（列宽、合并格跨行跨列、边框）；畸形未闭合 HTML 的渲染不吞前后段落。


## 行内 HTML 混排与精确源码显形（2026-10-16，#568 / T03）

自动化覆盖行内片段矩阵（成对嵌套/自闭合/未闭合/孤立闭/转义尖括号/引号属性/跨行降级）与两端对拍、净化负向、显隐谓词、真实点击/方向键/双向选区/多选区/CDP IME 组合/编辑插入链路与真宿主行内颜色绘制层（paint.html.inline）。以下物理环境项不能由代理自动化替代。

- [ ] 真实 IME：在已显形的行内片段源文内直接键入中文，组合期间候选窗与已输入文字稳定（不因显隐切换丢失未提交输入）；在渲染片段外紧邻位置组合，核对渲染态与后续定稿不受影响。
- [ ] 物理鼠标：行内渲染文字上按住左键拖过片段到前后正文（跨片段拖选），核对显形且选区端点跟随实际落点、不被扩选为整段片段源码；反向拖选同样核对。
- [ ] 物理鼠标点击行内渲染文字（含嵌套内层如 b 里的文字），核对均选中**最外层**片段完整源码（确定性区间，无「点内层选内层」歧义）；shift+点击扩展选区核对端点不扩选。
- [ ] 明暗主题观感：行内着色文字（color/red、blue 等）与高亮主题正文的对比可辨；`<br>` 行内换行不拆段、前后文字无异常间距；阅读态与实时预览同一段落的观感一致。
- [ ] 列表项、引用与 Markdown 表格格内的行内着色片段在两模式渲染，容器结构（编号/引用条/表格网格）不变形；未闭合片段保持源码字面可读。
## 文档内样式装载与隔离（2026-10-16，#569 / T04）

自动化覆盖收集/改写矩阵（选择器形态、at-rule、嵌套 &、:root 失活口径）、产物生命周期（多实例共享、释放无残留）、A→B→C 嵌套隔离与多 B 实例、工具栏与源码层排除、虚拟化滚动稳定、Live 编辑/撤销/重做同步（浏览器 35 组断言）与真宿主 Reading 标签直中绘制层（paint.docStyle）。以下物理环境项不能由代理自动化替代。

- [ ] 真实 IME：在纯 `<style>` 块源码内（Live 常显）键入中文改写规则，观察正文已命中区域随源文实时更新——组合期间无闪烁、无样式残留（定稿后立即一致）。
- [ ] 物理滚轮滚动长文档：样式块滚出视口再滚回，正文样式全程保持（产物不随视口窗口回收）、无旧值闪回。
- [ ] 嵌入隔离观感：父文档 A 嵌入 B（B 自带 `<style>`），两篇各自的文字颜色/类样式互不串扰；B 的嵌入卡壳（文件名栏）保持系统样式；同一 B 出现在多处时样式一致。
- [ ] 模式差异预期：同一 `h1 { }` 规则在阅读模式命中 Markdown 标题颜色、在实时预览不改变标题行（Live 的 Markdown 是编辑器行结构——按实际 DOM 匹配的既定口径，不是缺陷）；原生 HTML 片段两模式同样命中。
- [ ] `:root { }`/`body { }` 规则在文档内不生效（改写后失活的既定口径——样式写在这三类选择器上的用户应知悉，文档化于规格「文档样式实施落档」节）。
- [ ] 明暗主题观感：文档样式命中区域与主题变量（标题分级色、引用条等）共存不互相压制；文档标签规则不覆盖 CSS 片段的类规则（特异性保持）。
- [ ] 编辑/撤销/重做链路：修改样式块内容后撤销（Ctrl+Z）、重做（Ctrl+Y），正文样式跟随往返，无中间态残留。


## HTML 链接图片与 CSS 资源文档归属（2026-10-16，#570 / T05）

自动化覆盖 URL 属性语法矩阵（srcset 规范算法、CSS url()/@import 词法、可解析判定）、四条装配路径的身份传递（A/B/C 串源负向）、净化负向、资源生命周期（失效重取/失败登记/释放迟到丢弃），浏览器 Chromium 全链（data: URL 真实装载、srcset 多候选重组、背景绘制、@font-face 字体装载、Live 点击不跳转、Reading 链接意图）与真宿主 1.82.3 集成（A/B 双向串源检、覆写失效刷新、嵌入释放回收）。以下物理环境项不能由代理自动化替代。

- [ ] 带空格与中文的本地图片路径（HTML img 与 `<style>` url() 两种写法）在两模式真实装载显示；同名文件放在 A 与嵌入 B 各自目录时各取各的（不串图）。
- [ ] `srcset` 多候选：窗口宽度变化时浏览器按描述符切换清晰度候选（切换后图源正确）；带 `https` 直连候选的混合 srcset 在无网/有网两种环境的行为符合预期（直连候选不走本地解析）。
- [ ] `<style>` 内 `@font-face` 本地字体：正文实际以自定义字体渲染（标题/正文观感变化可辨），字体文件删除后回退系统字体（刷新后不再伪装生效）。
- [ ] Live 模式点击 HTML 内链接（含 https 外链与相对内链）：核对始终进入源码显形、页面不跳转不闪变；阅读模式点击内链跳转目标文档、外链按系统浏览器打开。（2026-12-03 起随 #742 改判，验收口径见文末「渲染区点击保护与 HTML 源码淡显」节）：块级渲染区内的链接改为单击即跳转；行内片段仍按本项。
- [ ] 视频元素的 `src`/`poster` 属性已按所属文档解析（元素属性检查）；媒体装载与播放交互已随 #571/T06 交付（见下方专项节——本条历史待验项并入该节核对）。
- [ ] 资源失效链路：外部编辑器修改 HTML 引用的图片文件后回到 VSCode，两模式显示自动取新版本；删除文件后图片进入既有失败分态（不存在与不可访问提示分开）。


## 表单 details 与音视频双模式行为（2026-10-16，#571 / T06）

自动化覆盖净化矩阵（表单/媒体族放行 + formaction/autofocus 剥离 + on*/危险协议恒拒）、媒体装载语义（相对目标剥离-回写-失败恢复）、提交不导航与零写回、释放/模式切换停播，浏览器 Chromium 全链（Reading 表单真实键入/勾选/键盘选择、details 真实展开可见性、合成 WAV 真实解码推进 currentTime、Live 控件原生交互且点击不显形——2026-12-03 起随 #742 改判，原为「点击 = 完整源码选区且控件不获焦点」）与真宿主 1.82.3 集成（CSP media-src 放行下本地媒体 readyState≥2、muted autoplay 实测播放推进、details 展开态、Live widget 控件渲染）。以下物理环境项不能由代理自动化替代。

- [ ] 真机扬声器听感：`<audio>`/`<video>` 手动点击原生播放控件出声（本地与 https 远端各一例）；带 `controls` 的媒体控件条观感与主题协调。
- [ ] 无手势 unmuted autoplay：真宿主（VSCode 桌面）打开带 `autoplay`（未加 `muted`）的视频，核对真实策略（Electron 实测 muted 可自动播；unmuted 未自动化——记录实际是否播/被拦）。
- [ ] 不支持的编码（如 HEVC/AC3 等本机 Chromium 解码面外格式）：媒体元素呈现原生错误态而非空白或假装载；错误码与集成探针的 mediaError 一致。
- [ ] 真实 IME：Reading 模式在 HTML 表单输入框内用中文输入法组合输入（组合期间无丢字、无意外跳焦）；details 展开状态下正文选择/复制正常。
- [ ] 用原来的 README 验收：`<summary>` 与列表、围栏之间保留空行；阅读模式点开和关上，列表及代码卡一起显示和隐藏，闭标签和容器外的标题不受影响。对照内外同级 Markdown 标题及围栏字体。切回 Live，点击 `summary` 原生开合、不显形（2026-12-03 起随 #742 改判，原为「可选中整段配对源码」——现经右上角编辑按钮选中）。
- [ ] 在容器内同时放置独立 `<style>`、Markdown 标题、原生段落及笔记嵌入。Live 直接改样式行，容器即时换色而嵌入保留原样；Reading 收起标题时该节正文消失，仍能看到已展开的容器和下一节。
- [ ] 物理鼠标跨块：从表单控件上方按住拖选跨出 HTML 块（Live 模式），核对不误触控件且拖选语义保持（源码显形后可选）。（2026-12-03 起随 #742 改判，验收口径见文末「渲染区点击保护与 HTML 源码淡显」节）：控件改为原生交互、拖出不显形。
- [ ] 长文档滚动：含自动播放媒体的块滚出视口再滚回，核对滚动回收后重挂载（播放进度按重挂载语义重置属预期，非缺陷）；切到 Live 再切回 Reading，媒体保持暂停（模式切换即停语义）。
## SVG/MathML 与混合命名空间渲染（2026-10-16，#573 / T08）

自动化覆盖命名空间净化矩阵（放行面：几何/文字/渐变/滤镜/use/SMIL/foreignObject/MathML；负向：svg script/事件/危险引用/动画劫持——unit jsdom + browser 双证据）、ID 文档作用域（B 前缀化 + CSS `#id`/`url(#id)` 协同 + 未命中目标不外溢）、SVG image/use 资源条目（href 与 xlink:href 两形态、B 身份订阅、失败保原文）、双模式绘制（rect 面积证据——browser Chromium 与真宿主 1.82.3 集成用例各一轮）、行内 SVG 混排与点击选区精确、释放无残留。以下物理环境项不能由代理自动化替代。

- [ ] SMIL 动画真实播放：含 `<animate>`（几何）与 `<animateTransform>`（旋转）的 SVG 在阅读模式实际动起来（Chromium SMIL 支持）；改稿源码后动画参数跟随更新。
- [ ] foreignObject 混合排版观感：SVG 内嵌 HTML 文字（含内联颜色样式与换行）与 SVG 图形的层次、裁切正确；放大缩小窗口不破版。
- [ ] MathML 阅读观感：分数（mfrac）、上下标（msup）等结构在本机字体下的间距与基线可读；明暗主题下文字颜色跟随主题（不应黑底黑字）。
- [ ] 主文档与嵌入笔记各自 SVG 声明相同 id 渐变（如同名 `id="g1"`、颜色不同）：两处渲染各取各的渐变色（B 前缀隔离生效），不出现两处同色或渐变丢失。
- [ ] 真实物理鼠标点击渲染中的 SVG（含 use 引用与 foreignObject 内区域）：Live 模式一律选中完整源码、无页面跳转；悬停边框与编辑按钮观感与既有 HTML 块一致。（2026-12-03 起随 #742 改判，验收口径见文末「渲染区点击保护与 HTML 源码淡显」节）：块级 SVG 的点击改为受保护——不显形、光标不动、无页面跳转；行内 SVG 仍按本项。

## HTML iframe 子文档装载隔离（2026-10-16，#572 / T07）

自动化覆盖净化白名单与 sandbox 系统强制矩阵（作者值覆盖、权限面剥除、srcdoc 递归净化与嵌套帧拒绝）、第二道闸豁免/照删双向、iframe src 归属改写与迟到守卫，浏览器 Chromium 全链（CDP 帧读取证内容可见、srcdoc 脚本零执行、父 docStyle 不入帧、https 帧脚本运行且父窗口不可达、XFO 拒绝真实状态、Live 块级帧内直接交互——2026-12-03 起随 #742 改判，原为「单击帧区选中完整源码」、行内帧仍如此、Reading 原生交互零写回、换文档零残留）与真宿主 1.82.3 集成（装配面 + CSP 网络层差分 + 恶意子页 postMessage 隔离 + 释放）。以下物理环境项不能由代理自动化替代。

- [ ] 真实站点 iframe（如允许嵌入的公开站点）：两种模式下内容真实可见可交互；需要登录或依赖 cookie 的站点在沙箱内不保持登录态（无 allow-same-origin 的既定边界，空白/降级属预期而非缺陷）。
- [ ] 站点拒绝嵌入：空白帧是真实状态——不显示成功也不显示编造的失败原因；用另一浏览器标签直接打开同 URL 可对照确认是站点策略而非本扩展故障。
- [ ] 明暗主题观感：Live 侧 shield 完全透明（悬停边框与编辑按钮不受遮挡）；Reading 侧 iframe 原生呈现（无 shield）。（2026-12-03 起随 #742 改判，验收口径见文末「渲染区点击保护与 HTML 源码淡显」节）：shield 仅行内帧保留。
- [ ] Live 单击 iframe 可视区域：选中该片段完整源码可编辑；单击行内混排中的 iframe 同样选中行内片段源码；键盘进入/离开显隐与普通 HTML 块一致。（2026-12-03 起随 #742 改判，验收口径见文末「渲染区点击保护与 HTML 源码淡显」节）：块级帧改为帧内可直接交互。
- [ ] srcdoc 帧内容随源码修改实时更新（编辑 srcdoc 属性内容后渲染跟随）；帧内 `<style>` 只作用于帧内（正文同选择器元素不受影响）。
- [ ] 本地页帧：工作区内 .html 相对引用两模式装载呈现；文件删除后帧进入空白失败态（不伪装成功）。首跳相对地址有一次控制台拒绝日志（改写落地前的既有语义，观感无影响）。

## 原生 HTML 批次总览验收（2026-10-17，#565 / T01–T09）

批次范围：双模式原生 HTML 渲染（块级 #567、行内 #568）、文档内样式 #569、资源归属 #570、表单与音视频 #571、iframe #572、SVG/MathML #573、收口 #574。全量元素与 CSS 分类矩阵（已验证/平台限制/待验证三档）见 [html-rendering.md](html-rendering.md)「T09 收口落档」节；性能收口见 [性能报告](../perf/2026-10-html-rendering-perf.md)。**代理自动化通过（单测 9061 例、browser 113 套件、真宿主集成、VSIX 安装态）不等于用户验收**——以下四类为批次级总览项，逐项仍以各票专项节为准执行勾选：

- [ ] **真实 IME**（各票专项节同名项的总括）：块级 HTML 源码内（#567）、行内片段源文内（#568）、`<style>` 源码内（#569）、表单输入框内（#571）四处中文组合输入——候选窗稳定、未提交输入不丢失、渲染态不闪烁。自动化已以 CDP 组合定稿覆盖链路（`htmlCross574` 块级、`liveInlineHtml` 行内），真实候选窗交互仍需人工。
- [ ] **物理鼠标跨块拖选**：从 HTML 渲染区内部拖出到块外段落与反向拖入（#567）、行内片段跨片段拖选（#568）、表单控件上方拖出（#571）、SVG 含 use/foreignObject 区域点击（#573）、iframe 可视区域单击（#572）——显形、端点跟随、无例外不显形区。（2026-12-03 起随 #742 改判，验收口径见文末「渲染区点击保护与 HTML 源码淡显」节）：块级渲染区内部起拖与控件/帧单击不再显形。
- [ ] **明暗观感**：悬停边框与编辑按钮两主题可辨（#567/#573）、行内着色对比度（#568）、文档样式与主题变量共存（#569）、媒体控件条协调（#571）、shield 透明无遮挡（#572；自 #742 起仅行内帧有 shield）、MathML 主题跟随（#573）。
- [ ] **媒体/iframe 内容可见性**：真实扬声器听感与远端媒体（#571）、真实站点 iframe 与登录态边界、站点拒绝嵌入的空白帧对照（#572）、本地页帧装载与删除失败态（#572）、本地/远端图片与自定义字体真实装载（#570）。

已知平台限制（非缺陷，不列入缺陷验收）：外部 `use` 文档引用（Chromium 禁用）、MathML `maction` 交互（Chromium 114 未实现）、`begin="id.event"` 动画跨实例同步不协同、无手势 unmuted autoplay 未自动化（#571 专项节列真机核对项）。

## 表格空白行首笔原始输入语义（2026-10-20，#600）

blankRowInputPlan 命中的空白网格行首笔键入统一为「原始输入 → 行为链 → 内置兜底」（#599 范围例外收口）。代理自动化已覆盖：jsdom 生产管线七面契约（原始载荷/快照坐标/终态光标/单笔出站撤销/同步与异步组件让位/多光标边界/引用容器前缀，`symbolTypedPath`）；真实 Chromium 原生键盘三场景（终态与 base 逐字一致、恰一笔 edit.request、ack 单记录后一次外部撤销恢复，`symbolInput` 浏览器套件）；全量单测与兼容门禁随 PR 记录。以下物理环境项不能由代理自动化替代。

- [ ] 真实 VSCode 宿主中于空白网格行键入 `(`：终态 `| | | ()|`、光标在闭合符后；一次 Ctrl+Z 整体恢复原文空白行（宿主撤销链路为单笔 edit.request 间接断言，真实宿主操作需人工）。
- [ ] 真实中文 IME 在空白网格行输入：候选与定稿走表格组合管线（不驱动行为链——既有门控），定稿后终态列数与网格保持。
- [ ] 物理键盘快速连击 `(`、紧接 `)`（闭合越过）与空对退格：无重复闭合、无中间态闪烁、撤销粒度符合预期。

## Git 对比视图原生退让（2026-10-28）

用户已在 VSCode 1.86.2 + Vsidian 1.5.1 的隔离安装态确认：点击已暂存文件，两侧仍为 Vsidian。用户另报日常 1.143 宿主退让正常。旧集成测试强制 `override: true`，没有覆盖这一默认仲裁入口；修复增加旧宿主角色适配与未强制 override 的真实 Git 回归，契约和实现边界见 [MVP 规格](mvp.md#原生文本对比兼容2026-10-28)。以下为**修复产物待验项**，不视为用户已验收。

同日第二轮用户复验仍失败：初版修复要求面板 active，漏掉 SCM 保留侧栏焦点的打开方式。新增 `preserveFocus: true` 回归先红，再移除该前提；Git 暂存与工作区回归改走内置 `git.openChange`，核对真实 URI（工作区左侧 ref 为 `~`）、左右版本与标签回收。R2 修复产物继续待用户复验。

R2 代理验证：1.82.3／1.86.2／1.143.1 相关集成各 7/7，通过后增补「先有普通标签」前置并在三版本定向复测通过；相关纯逻辑单测 46 项与类型检查通过。关闭测试钩子的可见 1.86.2 宿主中，顺序打开普通笔记和内置 Git 的 `02-staged.md`，确认原生 `TabInputTextDiff`、左右源文及干净旧对比回收；视觉观感与人工点击仍待用户复验。

随后用户提供的 `01-worktree.md` 截图已显示原生行内 diff，确认未暂存入口的实际呈现。用户确认保留宿主按可用宽度自适应行内／分栏的行为；历史提交、未保存草稿等其余人工项仍按下列清单待验。

- [ ] 普通打开 `00-normal.md` 仍为 Vsidian；Source Control 的 `01-worktree.md` 与已暂存的 `02-staged.md` 均显示原生文本差异和增删标记。
- [ ] Timeline 打开 `03-history.md` 最新提交的差异：左右版本正确，关闭再打开仍能退让，不多留干净的 Vsidian 对比标签。
- [ ] 未保存文档参与对比：草稿与 dirty 状态保持，切到原生文本对比；旧对比暂留，相关文档均保存后旧标签清理。
- [ ] 日常 1.143 宿主复验普通打开和 Git 对比，没有新增退让、焦点或标签回收异常。

## VSCode 风格视口滚动与插入空行（2026-11-23）

`Ctrl+↑` / `Ctrl+↓` 按行高平移视口、`Ctrl+Shift+Enter` / `Ctrl+Enter` 上下插入空行、`Alt+↑` / `Alt+↓` 上下移动当前行，六条均登记为可绑定操作（Live 生效，默认键如上，可在设置页「快捷键」分页改绑、清空、恢复默认）。代理自动化已覆盖：单测（纯函数计划、接管 keymap 事实对照、控制器集成——含 `ui.command` 双入口、清空后内建 `Mod-Enter`/`moveLine` 不复活、多光标退化、表格行内不插入（表头/分隔行/数据行三 anchor）与只读门控、折叠落点展开）；浏览器套件用真实 Chromium 键盘断言 `Ctrl+↓` 使 `scrollTop` 前进一个行高、首行相对滚动容器反向平移一个行高、实际绘制的可见行号随视口变化、光标不动、按键不透传到 window 冒泡层、顶部与底部钳制，以及两组插入的终态文本、缩进继承与光标落点。以下项不能由代理自动化替代。

- [ ] 真实 VSCode 宿主中按 `Ctrl+↑` / `Ctrl+↓`：视口按行平移，光标与选区不动，工作台不响应这两个组合键（面板内先于工作台到达）。
- [ ] 按 `Ctrl+Enter` / `Ctrl+Shift+Enter`：空行插入位置正确、缩进沿用当前行、一次 `Ctrl+Z` 完整撤回一笔插入。
- [ ] 设置页「快捷键」分页把其中一条改为其他键：原键失效且不再触发 CM6 内建的 `Mod-Enter` 插入空行，新键生效；清空绑定后按原键亦无写回；重启 VSCode 后清空状态保持。
- [ ] 焦点在嵌入笔记的内部实时预览中时，四个键作用于该嵌入实例而非主正文。
- [ ] **光标停在表格某一行内（不拖选）**按 `Ctrl+Enter` / `Ctrl+Shift+Enter`：表格形态不变、不产生空行。（真宿主复验曾在此失败：表格被切成两半，现以 `tableRowsAt` 判据修复。）`Alt+↑` / `Alt+↓` 仍会移动整行——那是收编前既有行为，本次只把它接进设置页。
- [ ] `Alt+↑` / `Alt+↓` 在设置页「快捷键」分页可见（操作名「上移当前行」/「下移当前行」），改绑后新键生效、原键失效；清空后按原键不移动行。
- [ ] 把同一组键分配给「PDF 预览：上一页／下一页」与「上移／下移当前行」：设置页不报冲突；在正文中移动行，打开 PDF 悬停预览后只翻页、不改正文，关闭后恢复移动行。

## 渲染区点击保护与 HTML 源码淡显（2026-12-03，#742 / #743 实施待验收）

独立工作树 `D:/.zcode/worktrees/vsidian-html-live-source`（分支 `feat/html-live-source-visibility`，[PR #745](https://github.com/ONEGAYI/vsidian/pull/745)）。自动化证据：单元 `liveHtml`、`liveInlineHtml`、`liveHtmlCssContract`、`htmlFadedSource`、`htmlResourceMount`、`contextMenuPanel`（菜单还焦同步正文选区）；浏览器 `htmlGuard742`（16 组，含获焦测量与选区通知的时序、菜单还焦、滚动卸载后剪切及卡内原始锚点）、`htmlFadedSource`（9 组，含截图 `faded-240.png`；含行内 CSS 判定及热切换保留原生控件状态）与改写后的六个 HTML 相关套件（`liveHtml`、`htmlResources`、`html-controls-571`、`htmlIframe572`、`svgMathml-573`、`docStyle`）；真宿主 1.82.3 集成定向十三条（含新增「HTML 渲染区点击保护」用例的 `paint.html.guard` 与「HTML 源码淡显」用例的 `paint.html.faded` 分形态绘制断言，以及右键菜单依赖系统剪贴板的三条）；样式契约检查 8 项零失败。规格与访谈确认记录见 [html-rendering.md](html-rendering.md)「后续票落档」对应节。下列各项需真机核对（物理鼠标、真实输入法、真实站点帧、主题切换）。

- [ ] **点击保护（块级）**：笔记放一个含折叠面板、勾选框、输入框、链接的 `<div>` HTML 块，光标放在块外。依次单击、双击、在渲染文字上拖选：源码不显形、光标不动；折叠标题开合、勾选、输入框打字即时生效。点右上角编辑按钮 → 选中整块源码；用方向键把光标移入块内 → 显形。
- [ ] **拖选后的键盘**：在渲染文字上拖选后直接打字、Backspace、Enter、Ctrl+X、Ctrl+V——文档不变；Ctrl+C（Ctrl+Insert 同样）得到选中的渲染文字（到别的应用粘贴应同时有纯文本与富文本两份）；Shift+Insert 粘贴、Shift+Delete 剪切同样不生效；点回正文后打字恢复。
- [ ] **焦点交接**：先点资源管理器让编辑器失焦，再在渲染区按下拖选：第一次只恢复焦点、不选中；再拖一次正常选中。切回刚获焦的编辑器后立即单击表格文字，确认光标留在原位、表格不变成源码。
- [ ] **链接**：渲染区内的内链与外链单击即跳转，Ctrl+单击同样；在链接上按住拖动无反应（不拖拽链接、不跳转、编辑器不失焦）；要选中链接文字需从旁边文字起拖——这是浏览器对链接的通用规则，请确认观感可接受。
- [ ] **右键菜单**：渲染区拖选后右键 →「复制」可用且结果与 Ctrl+C 相同（到别的应用粘贴同样两份格式）；「剪切」只复制不删除；「粘贴」「粘贴为纯文本」无反应、文档不变。只单击渲染文字（没有选中文字）时，即使先前选中过正文，「复制」「剪切」也置灰。长文中若打开菜单后滚动导致渲染区离开视口，再点「剪切」也不会删掉任何正文。菜单关闭后渲染文字的选中高亮消失、光标回到原位属预期（编辑器回到常规态，之后的键入与粘贴作用于正文光标）——请确认这个观感可接受，并确认光标确实留在原位（自动化曾抓到关闭后光标跳到文档开头的次序缺陷，已修并钉回归）。
- [ ] **iframe**：块内 iframe 可滚动、点击、聚焦；行内 iframe 单击仍显形。
- [ ] **嵌入卡内的 HTML 块**：在一个 HTML 块内（或跨空行容器的 Markdown 窗格里）嵌入一篇自身含 HTML 块的笔记，操作卡内渲染区：首次按下把焦点交给卡内编辑器、Shift+点击不扩选、拖选后 Ctrl+C 得到卡内渲染文字、在卡内渲染文字上右键 →「复制」可用且「粘贴」无反应；卡内块不显形，外层文档与选区不动。在卡内 HTML 块写一个指向同一笔记标题的页内链接，点击后目标应落在该笔记，而非外层笔记。
- [ ] **媒体**：鼠标点击 Live 渲染区内的视频画面应切换播放/暂停，源码不显形（自动化环境里合成的鼠标点击不触发视频控件——已覆盖自动播放与视频聚焦后按空格切换，鼠标路径需真机）。
- [ ] **外部起拖的松手位置**：从块上方正文按住拖到块上松手——松手点在块的后半或越过块才显形，落前半不显形（浏览器把松手位置归到块的近侧边缘，止于起点即未选中该块）。请确认这与「选区跨过才显形」的直觉一致。
- [ ] **源码淡显**：设置「编辑器 → 显示 → HTML 源码淡显」开启；笔记里放一行 `<a id="x"></a>` 与一个空 `<div>`：原位出现淡色源码（色度与 `>` 标记一致、编辑器字体、保留缩进、随可读行宽折行）；点击淡显源码 → 选中该片段源码；光标移入 → 可编辑源码；关闭开关 → 整行消失恢复原状，编辑器不重载、光标不动。切换前先展开原生折叠面板并在块内输入文字；开关切换时，面板与输入值保持不变。
- [ ] **淡显观感**：明暗主题下各看一眼淡显源码的可读性；含图片/文字/控件的 HTML 块不淡显；悬停预览里同样的空锚点也淡显（嵌入卡片内的笔记已由自动化覆盖）。
- [ ] **真实输入法**：点渲染区后切中文输入法直接打字——不应有字符落入文档（自动化以 CDP 组合定稿覆盖，真实候选窗交互需人工）。


## 行级 Git 变更提示（#782）

- [ ] 在 Git 仓库打开已跟踪的 Markdown。确认「显示 → 实时预览 → 显示行级 Git 变更提示」默认关闭、紧随「显示行号」且可独立操作。开启后在 Live 编辑但不保存，应出现实心条；保存并 `git add` 后应变成斜纹条。再改同一行，实心在前、仍可看到旁侧斜纹。关闭设置应即时清除；重启 VS Code 核对设置保留。
- [ ] 在同一行叠加两种变更后，分别从外部移入左侧实心与右侧斜纹。两侧都应让整个标记加宽，并显示同一条包含两层状态的提示。保持鼠标在标记上左右移动，提示不闪断。
- [ ] 明暗主题下分别删除文件开头与普通位置的行，核对首行顶沿／邻行底沿、实心／空心三角及删除行数。用物理鼠标悬停，确认稍微加宽、两层文案及即时中英切换，不打开差异浮层。
- [ ] 限制可读行宽，分别开关行号并悬停标题折叠箭头：正文无位移，标记与行号之间留有空隙，悬停后的竖条和三角不压住箭头。切到阅读、嵌入或悬停卡，核对不绘制；返回主 Live 应显示当前快照。
- [ ] 收起标题、Callout、代码卡或属性卡片，核对改动在可见块聚合；只改 YAML 时，收起后只标属性卡片标题，不标首行正文。修改网格表格的分隔行或删除首数据行，核对分隔行隐藏时标记仍绘制在表头。

自动化入口：`test/browser/gitGutter.mjs` 与集成用例「Git 装订线（#782 T03）：真实暂存、未保存编辑与设置持久化」（`view.state.paint.gitGutter`）。

## 左侧栏与源代码管理

在可丢弃的测试仓库中验证，细则见[源代码管理规格](source-control.md)。

- [ ] 实时预览和阅读中切换左栏页签、拖宽与分隔、收起重开、切换笔记。确认右栏独立，文件页预览与拖放正常，提交草稿和两栏位置保留。
- [ ] 打开两个文件，拖高「打开的编辑器」后收起工作区。确认工作区标题紧跟第二行，重新展开后恢复拖高的尺寸。打开更多文件并缩矮窗口，再收起工作区，确认列表可滚动、工作区标题仍能点击。
- [ ] 在文件树与「打开的编辑器」中检查长文件名。移出后行尾不留隐藏按钮的空位；悬停或键盘聚焦时，文字和 Git 标记为按钮让位。分别拖动贴边滑块和栏宽分隔线，确认滚动与调宽互不干扰。
- [ ] 同一目录里删除文件并添加未跟踪文件，再修改另一份已跟踪文件。核对目录由未跟踪色变为修改色，只有删除的目录不加点，仓库总标题始终保持原色且无 Git 标记。
- [ ] 左栏拖到 200px，空提交框聚焦、失焦时提示文字均单行省略，没有滚动条。拖宽、拖窄时草稿按行数自动调高，清空后恢复单行提示。分别拖动「更改」和「图表」的滑块，确认只滚动当前列表，不改变栏宽。
- [ ] 两个同名仓库分别输入草稿。点击图表仓库按钮，核对原生 Quick Pick 路径、搜索、取消、自动跟随和固定仓库；固定 A 时在 B 提交，核对草稿与仓库归属。分支筛选不能切换检出分支。
- [ ] 同一文件部分暂存后继续编辑，核对两组差异、单击与 Ctrl+单击目标组、未保存输入的三种提交选择和中文组字。修改上次提交时核对确认信息。
- [ ] 两个面板并发编辑同一仓库的提交消息，确认出现两份可选草稿，选择后两端一致。旧确认框打开时从另一处切换分支或重新暂存同一路径的不同内容，原动作应停止。
- [ ] 在测试仓库检查含方括号的文件名、Git 状态上限与混选放弃。不能将匹配到的其他文件一起操作，不能把部分列表当成整体提交。翻过第一页后关闭重开，核对提交图视口位置。
- [ ] 核对初始提交、合并提交、跨页图线、传入传出以及冲突解决后的刷新。验证认证取消、推送拒绝、Git 禁用与空工作区的恢复入口。
- [ ] 在自动范围查看含本地未推送合并的历史：本地与远程节点异色，两段之间留空，云图标旁优先显示实际跟踪分支而非 `origin/HEAD`。同列先后出现的两条支线颜色不同，展开断口上方的提交不会补线。推送到测试远程后断口消失。
- [ ] 单击图表中的提交 A，确认只展开更改文件、图线连续。再悬停 B，核对作者、时间、Markdown 排版、增删统计与引用标签。移入浮层滚动到底部，核对哈希、复制按钮和可用的 GitHub 入口。移出或按 Esc 后 A 仍展开，再点 A 收起。
- [ ] 在窄窗收起「更改」，悬停首条提交后单击，确认第一项文件可直接打开。用滚轮或连续按 Tab 使图表滚动，停下后核对预览对应新行。
- [ ] 用键盘聚焦提交行，按 Tab 进入浮层，确认长内容可滚动、窄窗哈希单行省略且悬停显示完整值。分别单击、Ctrl+单击复制按钮后粘贴，与该提交的完整哈希及前 8 位核对。
- [ ] 在摘要和详情中悬停网页链接，核对引用文字、链接标题（如有）和完整网址，包括定义位于正文的引用式链接。单击摘要只切换展开状态，单击详情内网页链接才打开网页；相对路径可读但不可点击。
- [ ] 在 Remote SSH 重复查看、暂存、取消暂存及提交。远端未跟踪文件不提供永久删除，混选放弃或取消时不应误删。
