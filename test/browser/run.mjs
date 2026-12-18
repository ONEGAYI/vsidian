import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { mkdir, mkdtemp } from 'node:fs/promises'
import { parseBrowserRunOptions, runSuites } from './runner.mjs'
import { parseBrowserGroupEnv, selectBrowserSuites, TABLE_CARET_PARTS } from './groups.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
// 保留原 test:browser 的全部脚本；长套件优先启动。
// #121 合并入列：listEditing（29 场景）与 tabIndent（22 场景）按长度
// 插在 taskClick 之后、outline 系列之前。
// #123 合并入列：symbolInput 按长度插在 tabIndent 之后；#124/#125 把该
// 套件扩至 50 场景（选区包裹与围栏内 Tab 越界，场景数以套件输出为准）。
// #129 合并入列：cssSnippetImports（依赖导入/相对资源/循环/缓存实验）紧随
// cssSnippets。
// #130 合并入列：cssHttpsImports（HTTPS 导入/联网字体/受控 https 服务）。
// #133 合并入列：chromeContract（界面域样式契约探针）紧随 obsidianAlias。
// #143 合并入列：quoteBarPaint（引用竖条双视图 × 明暗主题绘制层）紧随
// tableCaret（同批次 C 组渲染与样式侧套件）。
// #296 渲染断裂修复合入列：blockquoteTablePaint（引用/列表/多层/无边界
// 表格的 grid 布局绘制断言——同行格同水平带、列序、竖条计算值；防
// elementFromPoint 存在性断言抓不住布局错位的盲区）紧随 tableCaret。
// #140 合并入列：frontmatterTable（真实键鼠输入回流与结构按钮）紧随 taskClick。
// #139 合并入列：commentToggle（HTML 注释 Ctrl+/ 两态、淡化绘制与阅读隐藏）。
// #141 合并入列：viewToggle（工具栏双态切换按钮与 Ctrl+Q 快捷键入口）。
// #161 合并入列：imagePaste（ClipboardEvent 剪贴板注入的图片粘贴拦截回归）。
// #162 blockMenu 已随 #183 退役，场景并入 contextMenu。
// #201 合并入列：imageRefresh（失效重发像素替换、删除/不可访问可见态、代次守卫、
// 唤醒核验与尺寸变化的视口稳定）。
// #174/#175 合并入列：readingWidthProbe（可读行宽双模式铺满/限宽居中/
// 行号列随列/侧栏避让/片段优先序/宽块钳制——bug 修复回归本体）。
// #259 合并入列：readingBottomReach（长文档滚轮滚动到底——漂移重估不
// 覆写已实测块、末尾意图保持，恒差修复回归本体）紧随 readingWidthProbe。
// #189/#190/#191 合并入列：codeCardChrome（代码块卡片绘制层——围栏
// 真实对齐、head 按钮换位与整卡恒显、折行开关与续行悬挂缩进）。
// 2026-10-30 合并入列：codeCardClickOffset（块顶间距 margin 漏记 CM6 高度
// 记账致块内行点击/拖选落点系统性偏下——行为、模型对拍与反查三组断言）
// 紧随 codeCardChrome（同卡片族输入/光标侧套件）。
// live SVG 塌缩修复入列：liveImageLayout（独立成行图片布局——viewBox-only
// 百分比宽 SVG 铺满正文列、固有尺寸不拉伸、限宽联动、阅读非回归）。
// #212 合并入列：imagePopup（图片弹窗与防误触——悬停按钮组、吞点击、
// 弹窗缩放平移/刷新/导出消息、阅读单钮与排除项）紧随 imageRefresh。
// P2-04 合并入列：embedLive（嵌入内部 Live——端口绑定/真实键入只写目标/
// Ctrl+S 焦点路由/撤销走 B 历史/模式继承与覆盖记忆/编辑器无泄漏，B 侧用
// 真实 DocumentSession 驱动）紧随 refCombination。
// #223 合并入列：liveEmbed（父文档 Live 嵌入——光标驱动源码显隐、IME
// 修改引用、未闭合撤卡恢复、内部选区隔离与绘制断言）紧随 readingEmbed。
// #224 合并入列：hoverRefresh（引用视图同步——目标失效推送驱动嵌入/浮层
// 刷新、fm/滚动保持、快速更新无旧冒充、删除恢复分态与订阅生命周期）。
// #239 合并入列：wordMotion（中文分词词级移动——Ctrl+方向真实键盘、
// 拉丁回归、Intl 动态边界步进、jieba 注入、表格格导航共存）。
// #237 合并入列：multicursor（多光标基础设施——Alt+点击三场景、
// Ctrl+Alt+方向键、Esc 收敛、键位所有权与设置开关的绘制层证据）。
// #236 合并入列：findPanel（查找面板——真实键盘 Ctrl+F/Ctrl+H/Enter/Esc，
// 三开关语义与点亮、非法正则红边、替换写回单笔/整批一笔、阅读替换栏不展开）。
// #238 合并入列：occurrence（选下一处相同词——真实键盘 Ctrl+D 连按与
// wrap、Ctrl+K Ctrl+D 两段弦、Ctrl+Shift+L 全选与多光标编辑回流、
// 选项条点击切换重建会话与 Esc 两段层级，非模态与绘制层证据）。
// #251 合并入列：hitReveal（命中显形——真实键盘搜索/Ctrl+D 命中落在
// grid 行与分隔行回源、关面板恢复与停驻、块级公式回源、编辑选区硬边界）
// 紧随 occurrence（同查找/选词族）。
// #245 合并入列：hoverRecursive（悬停根与内层来源、独立滚轮、异步定位、
// 键盘焦点和面板 openAction 的原生 Chromium 回归）。
// 2026-10 合并入列：findBarAnchor（浮层锚点跟随——查找面板与选词选项条
// 右缘动态咬合正文列右缘：限宽/铺满/侧栏开合/模式切换/窗口缩放几何），
// 紧随 hitReveal（同查找/选词族）。
// P2-08 合入列：tableCellLive（表格格内嵌入的内部 Live——格内继承/真实
// 键盘隔离/列行移动不误伤实例与端口/删行拦截/变高联动/离屏重挂）紧随
// embedLiveMixed（同嵌入内部 Live 族）。
// P2-09 合入列：recursiveLive（递归引用直接父模式与逐层目标编辑——B 内
// 部 Live 编辑器挂孙卡〔独占行/混排/格内〕、孙卡独立端口、在 C 键入只写
// C、父根切换不覆写手动、循环截断与编辑器移交）紧随 tableCellLive。
// main 合入列（PR #314）：plainPaste/richPaste/richPasteUndo/
// richPasteCompatibility（富文本粘贴/分步撤销族）紧随 imagePaste。
// 三期 #343 合入列：webPageView（外链原网页形态——受控可嵌入站点真实
// iframe 内容可见与滚轮滚动、退回矩阵、恶意子页消息注入丢弃、设置联动
// 销毁）紧随 webLinkCard（同外链悬停族）。
const names = ['textHover', 'tableCaret', 'tableInput', 'blockquoteTablePaint', 'quoteBarPaint',
  // #653 合入列：calloutPaint（note/未知类型双模式绘制层——标记显隐、
  // 输入外框保留、拖选、明暗双通道底色、普通引用不回归）紧随 quoteBarPaint
  // （同引用族渲染与样式侧套件）。
  'calloutPaint',
  // #654（T03）合入列：calloutTypes（全类型/别名明暗绘制与图标 mask、
  // 三层嵌套与列表容器组合、列表内 callout 真实输入/拖选——T01 报告 §10
  // 声明的编辑态缺口）紧随 calloutPaint（同 callout 族）。
  'calloutTypes',
  // #655（T04）合入列：calloutFold（按实例折叠状态机——真实点击/键位/
  // 命令三入口、光标迁移、模式往返共享、阅读重挂、查找双重折叠展开、
  // IME 组合不中断、零写回）。紧随 callout 族。
  'calloutFold',
  // #656（T05）合入列：calloutPlan（源文转换操作——三级类型菜单真实
  // 点击/键盘路径、取消零编辑、自定义输入宿主往返、低高度滚动可达、
  // 嵌套最内层改类型、一步撤销的出站面）。紧随 callout 族。
  'calloutPlan',
  // #657（T06）合入列：calloutIcon（--callout-icon 公开自定义——锁版
  // Lucide ID/净化 SVG 注入、非法值诊断、真实片段通道热更新、明暗主题、
  // 容器变量 border/blend、模式往返与视口重挂）。紧随 callout 族。
  'calloutIcon',
  // #658（T07）合入列：calloutMenu（类型菜单取色预览——隐藏探针与正文
  // 呈现对拍、同色相邻类型逐项分隔线、片段热更新/主题翻转即时刷新、
  // 键盘导航分隔线不入焦点序列、低高度滚动、探针零泄漏）。紧随 callout 族。
  'calloutMenu',
  // #659（T08）合入列：calloutRefEmbed（引用实例侧——Reading 嵌入卡
  // callout 呈现/默认收起绘制、真实点击展开、相邻同文件实例独立、
  // Live↔Reading 折叠往返共享、编辑器资源回基线、片段 --callout-icon
  // 注入真实绘制）。紧随 callout 族。
  'calloutRefEmbed',
  // #672（T04）合入列：calloutWrap（CM6 原生 BlockWrapper 容器结构——
  // 嵌套/懒延续行归属/无逃逸、20 次同坐标点击、键入、热样式 padding、
  // 视口入场、模式往返；生产 rootOwnedViewExtensions 装配路径）。紧随
  // callout 族。
  'calloutWrap',
  'taskClick', 'frontmatterTable', 'listEditing', 'tabIndent', 'symbolInput', 'wordMotion', 'imagePaste', 'plainPaste', 'richPaste', 'richPasteUndo', 'richPasteCompatibility', 'addonPasteRules', 'outlineJump', 'outlineCollapse', 'outlineHover',
  'outlineSearch', 'outlineMenu', 'outlineDrag', 'outlineDragBoundary', 'settingsPage', 'settingsPageRestore',
  'skeletonProbe', 'tooltipCard',

  'linkIcons', 'languageSwitch', 'quickActions', 'cssSnippets', 'cssSnippetImports', 'cssHttpsImports', 'mermaidPaint', 'graphicPopup', 'keybindings', 'keybindingEditor', 'obsidianAlias', 'chromeContract', 'commentToggle', 'viewToggle', 'contextMenu', 'anchorFlash', 'readingWidthProbe', 'readingBottomReach', 'codeCardChrome', 'codeCardClickOffset', 'liveImageLayout', 'imageSize', 'imageResize', 'imageEmbedParity', 'imageRefresh', 'imagePopup', 'hoverPreview', 'webLinkCard', 'webPageView', 'hoverRecursive', 'readingEmbed', 'recursiveEmbed', 'liveEmbed', 'hoverEntry', 'hoverRefresh', 'targetTip', 'multicursor', 'multicursorWrite',
  // #495 多光标 IME 定稿：紧随多光标族（CDP imeSetComposition 真实组合序列）
  'multicursorIme',
  'findPanel', 'occurrence', 'hitReveal', 'findBarAnchor', 'minimap', 'workspaceFiles', 'mermaidExportWorker',
  // 2026-10 修复合入列：dropCursorPaint（拖放落点光标——拖动选中文本悬停
  // 期间 .cm-dropCursor 真实画出/定位、落位后撤下、文本真实落位）紧随
  // multicursor 族（同选区/光标绘制层）
  // #567（T02）块级原生 HTML：紧随 liveEmbed（同片段替换装饰族——真实
  // 点击/方向键/跨块选区/多选区/纯 style 常显/净化负向/阅读态渲染）
  'liveHtml',
  // #568（T03）行内原生 HTML 混排：紧随 liveHtml（同行内替换装饰族——
  // 真实点击/方向键/双向选区/多选区/IME/编辑粘贴链路/阅读态原位渲染）
  'liveInlineHtml',
  // #569（T04）全文文档样式装载：紧随 liveHtml（同 HTML 族——b2 隔离装载/
  // 层叠/排除面/虚拟化/多实例/A→B→C 隔离/编辑撤销重做同步）
  'docStyle',
  // #570（T05）HTML 链接图片与 CSS 资源文档归属：紧随 docStyle（同 HTML
  // 族——img/srcset 真实语法装载、文档样式 url()/字体绘制、媒体属性改写、
  // Live 点击不跳转、Reading 链接意图、失效重取）
  'htmlResources',
  // #571（T06）表单 details 与音视频双模式行为：紧随 htmlResources（同
  // HTML 族——Reading 表单真实输入/选择、details 展开、媒体真实播放、
  // 提交不导航、零写回；#742 后 Live 控件原生交互、媒体点击受保护、
  // 编辑按钮显形后媒体释放；释放与模式切换无持续播放）
  'html-controls-571',
  // #572（T07）文档内 iframe：紧随 htmlResources（同 HTML 族——sandbox 矩阵
  // /srcdoc 脚本零执行/本地页装载/#742 后块级帧内可交互、行内帧外层
  // 命中选源码/拒绝嵌入真实状态/释放无残留）
  'htmlIframe572',
  // #573（T08）SVG/MathML 与混合命名空间：紧随 htmlResources（同 HTML
  // 族——SVG 几何/文字/渐变/foreignObject 实际绘制、MathML 结构、行内
  // 混排不吞正文、点击受保护与编辑按钮选区精确、净化负向、A/B 相同 ID 不串目标）
  'svgMathml-573',
  // #574（T09）交叉场景收口：紧随 HTML 族（查找面板定位命中 HTML 源码
  // 范围、标题折叠区间含 HTML 块的隐藏与落点展开恢复、悬停浮层内 HTML
  // 渲染与 B 身份隔离、块级源文内真实 IME 组合定稿）
  'htmlCross574',
  // #742 渲染区点击保护：紧随 HTML 族（未聚焦首按只交还焦点、点击与修饰键
  // 点击不显形、内部拖选与双份格式复制（Ctrl+C 与右键菜单同源）、键入守卫、
  // 原生控件与帧内交互、链接激活通道、配对容器、行内片段维持点击显形）
  'htmlGuard742',
  // #743 源码淡显：紧随 HTML 族（开关关零副本、开后隐身片段副本的绘制层属性——
  // 透明度/编辑器字体/pre-wrap/缩进/可读行宽折行、点击与编辑按钮同源、键盘移入、
  // 设置热切换、阅读模式无副本）
  'htmlFadedSource',
  'dropCursorPaint', 'dragScrollSelection', 'readingLongSelection', 'mixedEmbed', 'liveEmbedMixed', 'tableEmbed', 'refCombination', 'embedLive', 'embedLiveActions', 'embedLiveMixed', 'hoverLive', 'tableCellLive', 'embedLiveResources', 'recursiveLive', 'embedLiveCloseout',
  // #337（P3-05）PDF 悬停首条闭环：紧随 hoverLive（同悬停族——真实 pdfjs 装配与 canvas 绘制层断言）
  'hoverPdf',
  // #534（T04）普通链接尾部行号：紧随悬停族（同链接悬停——原文上报保真、错误分态就地可见与行号预览定位）
  'lineSuffix',
  // #341（P3-09）文本嵌入容器矩阵：紧随嵌入族（textHover 之后的嵌入侧消费）
  'textEmbed',
  // #338（P3-06）PDF 全文滚动与正文嵌入：容器矩阵 + 双 occurrence 共享 + 窗口回收
  'embedPdf',
  // #339（P3-07）PDF 适合宽度/缩放/文本选择/链接：紧随 hoverPdf/embedPdf（同 PDF 族
  // ——真实 TextLayer 对齐/选区/缩放重绘/链接矩阵与零写回）
  'pdfZoomCopyLinks',
  // #376（T01）双链文件联想候选：紧随 symbolInput（同输入族——真实键盘/IME
  // 驱动、宿主应答由夹具回灌、候选浮层与键位行为）
  'wikilinkSuggest',
  'addonSuggestions',
  'addonSuggestionControls',
  'addonSuggestionLayout',
  // V02（#349）附加组件页面 SDK：生产控制器 + 装载器原型（真实键盘/CDP
  // IME 驱动首键与组合、绘制层标记、卸载与迟回执拒收、未授权入口拒绝）
  'addonPageSdk',
  // #353（T04）附加组件基础设置区：生产设置页入口（真实键盘/点击驱动
  // 双标签作用范围、标量/数组/对象基础控件、清除覆盖与保存反馈；标签
  // 选中态与失败提示的绘制层断言）紧随 addonPageSdk（同附加组件族）
  'addonSettings',
  // #553 详情自绘页优先：生产设置页入口 + 真实 defineAddonPage 夹具
  //（详情首屏装载/次级页签/settingsContext 作用域与定位交付/故障恢复/
  // 切换组件——夹具回显行计算色绘制层断言）紧随 addonSettings
  'addonSettingsContext',
  // #354 T05：侧栏三组与故障排障（绘制层断言）+ 开关热切换 IME 收尾
  // （CDP composition 驱动，复用 addonPageSdkFixture 生产链路）
  'addonSidebar',
  'addonHotSwitch',
  // T05（#544）：附加组件只读引用浮窗（生产引用视图运行时 + 真实指针/
  // 键盘驱动——几何邻近/单实例仲裁/Esc/键盘焦点/来源消失/只读绘制/错误）
  'addonRefViews',
  // T06（#545）：附加组件只读引用嵌入（真实组件面板挂载/绘制层/双实例
  // 滚动独立/只读硬边界/重复挂载仲裁/容器归属/整组释放）
  'addonRefViewsEmbed',
  // T08（#357）：行为冲突管理（注册行为调序/逐项开关——真实键盘 + 绘制层）
  'addonT08BehaviorsManage',
  // #543 T03：附加组件文档导航（views.openDocument 公开 SDK 消费——请求
  // 形状/回执闭环/live 光标真实落点/阅读 flash 绘制层/折叠隐藏区展开/
  // 迟到回包代次拒收）
  'addonDocNav',
  // #474：行为管理分页与积木筛选（分页控件/积木键盘构建/发光选中/toast
  // 倒计时条——真实键盘 + 绘制层 + 视图持久往返）紧随 T08（同行为族）
  'behaviorManagePagination',
  // #359 T10：组件命令/菜单/统一快捷键（生产命令注册表装配——真实键盘
  // 默认绑定/绑定/清空、真实右键组件簇菜单与点击执行、宿主转发路径、
  // 停用回收）紧随附加组件族
  'addonT10Commands',
  // #358 T09 渲染提供者自动接管：真实浏览器绘制层（接管/热切换/迟到结果/弹窗取图）
  'addonRendererTakeover',
  // #546 T07 统一组件主题：真实浏览器绘制层（安装不接管/选中生效计算色/
  // 不可用回落恢复/明暗订阅重画/设置页主题页签单选持久化回显搜索）
  'addonThemes',
  // #360 T11：组件按钮/面板与视图界面贡献（生产界面运行时装配——真实
  // 点击经 target 句柄提交、悬停提示与键位徽章、面板开闭与迟到结果、
  // 模式回收与卸载回收、内置工具栏不受影响）紧随附加组件族
  'addonT11Ui',
  // #413（#409 T02）标题折叠键位：注册表五操作默认键真实路由——美式
  // 布局 Ctrl+Shift+[ / ]（事件字符 { }，keyStep shift 上档符号映射的
  // 端到端验证）、Ctrl+K 弦族、零写回与阅读模式不接管（绘制层断言属
  // #414 T03 paint 探针）
  'headingFoldKeys',
  // #414（#409 T03）标题折叠 UI：真实鼠标驱动 gutter 箭头（悬停显现/
  // 折叠态常显/行号两态定位）与省略号占位——paint 探针绘制层断言、零
  // 布局位移、明暗主题与双实例独立折叠态
  'headingFoldUi',
  // #782：主 Live Git 装订线，明暗/旧宿主像素、几何、悬停与源区间聚合。
  'gitGutter',
  // #419 阅读模式标题折叠：阅读视图消费 Live 折叠状态集（翻案 #416 定案
  // 1）——双向同步、标题 hover 显现箭头/折叠常显/省略号点击展开（真实
  // 鼠标）、隐藏内容不可见（readingFold 探针绘制层）、零写回
  'headingFoldReading',
  // #415（#409 T04）标题折叠落点展开：view.locate 通道（锚点/搜索/双链/
  // 大纲点击共同汇聚）、查找面板真实键盘命中折叠区自动展开、双模式往返
  // 存续与 modeAnchor 落隐藏区回切展开——全程零写回
  'headingFoldReveal',
  // #410 附加组件折叠 API：experimental.headingFold 消费（生产控制器 +
  // 装载器 + views 注册表；折叠夹具组件经公开 SDK 查询/命令、paint 探针
  // 绘制层断言、零写回与卸载回收）紧随标题折叠族
  'addonHeadingFold',
  // #457 附加组件宿主设置读取面：experimental.hostSettings 消费（生产
  // 控制器 + 装载器，hostSettingsSnapshot 接线与生产 main.ts 同款；设置
  // 消息经生产路径进缓存、夹具组件经公开 SDK 读值回报——默认值/同源/
  // 热更跟随/白名单拒绝）紧随附加组件族
  'addonHostSettings',
  // 验收修复轮：PDF 导出模态预览（生产入口 + 真实 pdfjs——说明块居中、
  // 页面按纸面宽封顶并居中、HiDPI 后备尺寸、缩放条/Ctrl+滚轮、扫光骨架）。
  // 排在最末：短套件且不扰动既有长套件的启动顺序（symbolInput 等长套件
  // 在受限 CI runner 上接近单脚本预算，插入中段会改变并发重叠）。
  'pdfExportPreview',
  // 内置编辑器主题（「折光 · 暖纸 / 暗金」）真实 Chromium 绘制层与用户片段覆写优先序
  'editorThemes',
  'footnotes']
// 分组（仿集成 VSIDIAN_TEST_GROUP）：缺省 all 全量（本地习惯不变）；CI 的
// browser job 跑 core，独立非必需的 browser-sensitive job 跑敏感名单。
// 名单与维护口径见 test/browser/groups.mjs 与 docs/specs/integration-test-groups.md。
const group = parseBrowserGroupEnv(process.env.VSIDIAN_TEST_BROWSER_GROUP)
const { workers, reuseBuilds, selected, shard } = parseBrowserRunOptions(process.argv.slice(2), names)
const grouped = selectBrowserSuites(names, selected, group, shard)
const parent = path.join(root, 'out/test/browser-runs')
await mkdir(parent, { recursive: true })
const reportDir = await mkdtemp(path.join(parent, 'run-'))
const label = shard ? `分片 ${shard.index}/${shard.total}，本片 ${grouped.length} 项`
  : `${grouped.length}/${names.length} 套件`
console.log(`浏览器报告: ${reportDir}（组别 ${group}，${label}）`)
const abort = new AbortController()
const cancel = () => abort.abort()
process.once('SIGINT', cancel)
process.once('SIGTERM', cancel)
const report = await runSuites({ root, workers, reuseBuilds, reportDir, shard,
  signal: abort.signal,
  suites: grouped.map(name => {
    const part = shard && TABLE_CARET_PARTS.find(part => name === `tableCaret-${part}`)
    return { name, script: path.join(root, 'test/browser', `${part ? 'tableCaret' : name}.mjs`),
      ...(part ? { args: [`--part=${part}`] } : {}) }
  }),
})
process.off('SIGINT', cancel)
process.off('SIGTERM', cancel)
for (const suite of report.suites) console.log(`[${suite.status}] ${suite.name}: ${(suite.durationMs / 1000).toFixed(2)}s`)
console.log(`总耗时 ${(report.durationMs / 1000).toFixed(2)}s；EXIT=${report.exitCode}`)
process.exitCode = report.exitCode
