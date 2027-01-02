# 扩展源码结构视图

file-tree 视图（id: `src`）：`src` 全量子树投影。主树中的 `src/host`、`src/shared`、`src/webview` 已折叠，在此展开。数据源自 tree.json，随文件变更自动同步渲染；块内内容禁止手改。

```
<!-- file-tree:tree^id=src:begin 由脚本渲染，禁止手改 -->
vsidian/
└── src/ # 扩展源码
    ├── extension.ts # 扩展激活入口
    ├── host/        # 宿主端实现
    │   ├── absoluteResourceRoots.ts      # 绝对路径资源许可面推导
    │   ├── addonDocNav.ts                # 附加组件文档导航执行
    │   ├── addonHistoryCoordinator.ts    # 键入与附加组件历史协调器
    │   ├── addonHistoryProbe.ts          # V01历史分组宿主探针
    │   ├── addons/                       # 附加组件宿主端实现
    │   │   ├── addonBehaviorCatalogService.ts # 行为注册目录宿主服务
    │   │   ├── addonBehaviorStateService.ts   # 行为顺序开关宿主服务
    │   │   ├── addonBehaviorViewService.ts    # 行为管理视图状态持久服务
    │   │   ├── addonCalloutService.ts         # Callout 来源登记与释放
    │   │   ├── addonCommandService.ts         # 宿主命令目录服务与命令面板注册
    │   │   ├── addonCoordinator.ts            # 附加组件发现协调与唤醒
    │   │   ├── addonEditorPanelReconcile.ts   # 编辑器面板装载对账纯模块
    │   │   ├── addonExportConverters.ts       # 宿主导出转换注册与调度
    │   │   ├── addonPageRegistry.ts           # 页面入口登记校验
    │   │   ├── addonPasteRuleService.ts       # 粘贴规则宿主服务
    │   │   ├── addonRealpathGuard.ts          # realpath 逃逸守卫
    │   │   ├── addonRegistry.ts               # 附加组件注册表校验链
    │   │   ├── addonRendererService.ts        # 宿主渲染服务
    │   │   ├── addonRuntime.ts                # 运行生命周期状态机
    │   │   ├── addonRuntimeResources.ts       # 组件运行资源管理与代次隔离
    │   │   ├── addonSettingsPanelReconcile.ts # 设置面板装载对账纯模块
    │   │   ├── addonSettingsResources.ts      # 组件设置运行资源操作桥
    │   │   ├── addonSettingsService.ts        # 附加组件设置服务
    │   │   ├── addonStorageService.ts         # 组件数据目录服务
    │   │   ├── addonThemeService.ts           # 组件主题目录与代次回收
    │   │   ├── addonTools.ts                  # 组件系统工具路径与文件身份复核
    │   │   ├── addonWiring.ts                 # 宿主装配与面板桥
    │   │   └── suggestionService.ts           # 联想目录与偏好持久化
    │   ├── commitReferenceDefinitions.ts # 提交消息 Markdown 引用链接提取
    │   ├── cssSnippetService.ts          # CSS 片段宿主权威服务
    │   ├── cssSnippetWiring.ts           # CSS 片段 vscode 层装配
    │   ├── diagramExportHost.ts          # 宿主图表导出执行壳
    │   ├── diagramExportValidate.ts      # 图表导出载荷校验
    │   ├── documentSession.ts            # 文档会话与写回同步
    │   ├── editorCsp.ts                  # 编辑器 CSP 装配纯模块（#130）
    │   ├── editorGuardService.ts         # 默认编辑器守护宿主服务
    │   ├── editorGuardWiring.ts          # 默认编辑器守护 vscode 层装配
    │   ├── exportPreflight.ts            # 批量图形授权与产物会话
    │   ├── exportPreflightWiring.ts      # 批量图形权限选择接线
    │   ├── findOptionsStore.ts           # 查找选项持久化存取
    │   ├── gitActions.ts                 # 源代码管理的 Git 操作与原生跳转
    │   ├── gitGutterService.ts           # 宿主Git基线与会话协调
    │   ├── gitHistory.ts                 # 提交图分页、历史文件与索引读取
    │   ├── globalStateQueue.ts           # 宿主全局状态跨键写入队列
    │   ├── gotoLine.ts                   # 跳转到行纯逻辑（#638）
    │   ├── hostLocale.ts                 # 生效语言宿主装配解析帮手
    │   ├── hoverDocAccess.ts             # 悬停预览文档访问纯逻辑
    │   ├── hoverRefreshCoordinator.ts    # 引用视图刷新协调器（宿主）
    │   ├── imageAccess.ts                # 越界相对图片授权与受控读取
    │   ├── imageExportHost.ts            # 宿主图片导出执行壳
    │   ├── imagePasteHost.ts             # 图片粘贴落盘执行壳（#161）
    │   ├── imagePastePlan.ts             # 图片粘贴纯逻辑（#161）
    │   ├── imageRefreshCoordinator.ts    # 图片刷新协调器（provider 级）
    │   ├── imageVersioning.ts            # 图片资源版本表纯逻辑
    │   ├── jiebaResourceService.ts       # Jieba 下载源适配与安装状态
    │   ├── jiebaResourceWiring.ts        # Jieba 资源宿主装配
    │   ├── jiebaTar.ts                   # npm tarball 最小提取器
    │   ├── keybindingService.ts          # 快捷键全局存储服务
    │   ├── linkTarget.ts                 # 宿主侧链接目标分类纯逻辑（#10）
    │   ├── linuxRendererLauncher.ts      # Linux 渲染进程隔离
    │   ├── markdownExport/               # 通用 Markdown 导出宿主
    │   │   ├── bundleBoundary.ts   # 引擎笔记读取边界
    │   │   ├── command.ts          # 导出命令与交互
    │   │   ├── converterSession.ts # Markdown 导出图表会话协调
    │   │   ├── engine.ts           # 内置 TS 引擎适配
    │   │   ├── fenceSnapshots.ts   # 导出围栏来源与快照
    │   │   ├── mermaidConverter.ts # 内置 Mermaid 导出宿主桥
    │   │   └── workflow.ts         # 库根选择与独占输出
    │   ├── nativeDiffFallback.ts         # 旧版宿主 Git 对比视图退让
    │   ├── panelRetentionBudget.ts       # 编辑器后台保活调度器
    │   ├── pasteHistoryTracker.ts        # 粘贴阶段与原生历史对账
    │   ├── pdfExport/                    # PDF 导出宿主端链路
    │   │   ├── browserFind.ts          # 导出浏览器发现三通道
    │   │   ├── browserLauncher.ts      # CDP 浏览器会话管理
    │   │   ├── cdpClient.ts            # 零依赖 CDP 客户端
    │   │   ├── exportResourceServer.ts # 导出页资源服务
    │   │   ├── pdfExportBatchJob.ts    # 批量导出执行器
    │   │   ├── pdfExportEmbeds.ts      # 嵌入目标预取
    │   │   ├── pdfExportGraphics.ts    # PDF 围栏预检与图形交付
    │   │   ├── pdfExportHtml.ts        # CSS @page 剥离
    │   │   ├── pdfExportJob.ts         # 单文档导出任务
    │   │   ├── pdfExportMergeJob.ts    # 合并导出执行器
    │   │   ├── pdfExportModal.ts       # 导出模态宿主
    │   │   ├── pdfExportPage.ts        # 导出页 HTML 装配
    │   │   ├── pdfExportPreviewJob.ts  # 预览任务执行器
    │   │   ├── pdfExportSelection.ts   # 选区严格切片
    │   │   ├── pdfExportSession.ts     # 浏览器会话生产实现
    │   │   ├── pdfOutlineFlow.ts       # 书签页码定位
    │   │   ├── pdfOutlineWrite.ts      # 书签写入 pdf-lib
    │   │   ├── pdfRemoteAdapter.ts     # PDF 远端会话适配器
    │   │   └── pdfRemoteTestHooks.ts   # remote e2e 钩子标记
    │   ├── permissionService.ts          # 按来源和使用方隔离的权限表
    │   ├── permissionWiring.ts           # 执行宿主权限存储与确认接线
    │   ├── previewSourceImages.ts        # 预览图片来源验证
    │   ├── proxyAgent.ts                 # 外链抓取代理接入（CONNECT 隧道）
    │   ├── refEditPorts.ts               # 引用编辑端口绑定注册表
    │   ├── rendererDependencies.ts       # 已读依赖订阅与新鲜度核验
    │   ├── rendererExecution.ts          # 按来源和程序核验执行权
    │   ├── rendererExecutionWiring.ts    # 程序执行和授权接线
    │   ├── rendererReferences.ts         # 组件文件访问与授权裁决
    │   ├── rendererSandbox.ts            # 外部程序隔离执行和回收
    │   ├── rendererSourceHost.ts         # 围栏来源凭据与撤销
    │   ├── resourceSnapshot.ts           # 已批准文件的限量快照
    │   ├── runtimeResourceService.ts     # 运行资源锁版安装与恢复
    │   ├── runtimeResourceWiring.ts      # 运行资源存储与宿主交互
    │   ├── runtimeResourceZip.ts         # 运行资源 ZIP 交换格式
    │   ├── searchReveal.ts               # 搜索定位恢复纯逻辑（#318）
    │   ├── settingsPage.ts               # 独立设置页面板装配
    │   ├── settingsService.ts            # 宿主设置服务
    │   ├── skeletonScreen.ts             # 骨架屏内联装配纯逻辑（#292）
    │   ├── sourceControl.ts              # 多仓库源代码管理与图表状态
    │   ├── styleReferenceExport.ts       # 契约 JSON 导出宿主执行壳
    │   ├── styleReferenceExportPlan.ts   # 契约 JSON 导出纯规划逻辑
    │   ├── systemFonts.ts                # 本机已安装字体族查询
    │   ├── textAppearance/               # 宿主文本外观服务目录
    │   │   ├── appearanceService.ts # 外观服务 vscode 装配
    │   │   ├── themeResolution.ts   # 主题链解析与颜色管线
    │   │   ├── tmEngine.ts          # TM 引擎封装（同版同算法）
    │   │   └── tmScopeMatcher.ts    # TM scope 匹配器（官方移植）
    │   ├── textEditorProvider.ts         # 自定义文本编辑器提供者
    │   ├── vaultIndexMaintenance.ts      # 索引维护接线：排除持久化与操作编排
    │   ├── vaultIndexOverlay.ts          # 索引覆盖层与反链查询纯逻辑（#197）
    │   ├── vaultIndexService.ts          # 引用索引宿主服务（#197）
    │   ├── vaultIndexWiring.ts           # 索引服务 vscode 层端口装配
    │   ├── vaultLinkExtract.ts           # 出链抽取纯逻辑（#197）
    │   ├── vaultRenameWiring.ts          # rename 引用更新装配（#199）
    │   ├── viewCycle.ts                  # 三态视图编排纯逻辑
    │   ├── webLinkMetaService.ts         # 外链元信息受限抓取服务
    │   ├── webMetaExtract.ts             # HTML 元信息非执行提取
    │   ├── wikilinkBlockIdCoordinator.ts # 块 ID 撤回协调器
    │   ├── wikilinkBlockSource.ts        # 块联想宿主查询编排
    │   ├── wikilinkHeadingSource.ts      # 标题联想宿主查询编排
    │   ├── wikilinkTarget.ts             # 宿主侧双链目标解析纯逻辑（#11）
    │   ├── windowsRendererLauncher.ts    # Windows 渲染进程隔离
    │   ├── workspaceFileGit.ts           # 左栏共享 Git 状态与目录汇总
    │   ├── workspaceFilesSidebar.ts      # 左侧栏与文件管理宿主
    │   └── workspaceImage.ts             # 图片目标读取与资源地址生成
    ├── pdfExecutor/ # PDF 本机执行端扩展
    │   ├── extension.ts     # PDF 执行端扩展入口
    │   ├── package.json     # PDF 执行端清单模板
    │   └── resourceQueue.ts # 执行端挂起资源队列
    ├── shared/      # 两端共享纯逻辑
    │   ├── addonApiCatalog.ts         # 附加组件 API 语义清单与台账
    │   ├── addonBehaviors.ts          # 输入行为共享契约事实源
    │   ├── addonCallouts.ts           # Callout 类型声明与快照
    │   ├── addonCommands.ts           # 附加组件命令/菜单共享形状与校验
    │   ├── addonEditApi.ts            # 统一视图编辑API共享形状
    │   ├── addonExportApi.ts          # 附加组件导出转换公开契约
    │   ├── addonFoldApi.ts            # 折叠 API 形状事实源
    │   ├── addonHistoryGrouping.ts    # V01历史分组纯逻辑状态机
    │   ├── addonHostSettingsApi.ts    # 宿主设置读取面白名单事实源
    │   ├── addonIdentity.ts           # 附加组件身份与兼容判定
    │   ├── addonNavApi.ts             # 文档导航公开类型
    │   ├── addonPage.ts               # 页面 SDK 与装载协议契约
    │   ├── addonPasteRules.ts         # 粘贴规则共享契约
    │   ├── addonRefViews.ts           # 组件只读引用请求契约
    │   ├── addonRenderers.ts          # 渲染提供者共享契约
    │   ├── addonRuntimeResources.ts   # 运行资源公开 API 类型
    │   ├── addonSettings.ts           # 复杂设置共享模型
    │   ├── addonSettingsContextApi.ts # 组件设置上下文与定位公开契约
    │   ├── addonSettingsResources.ts  # 组件设置资源协议与校验
    │   ├── addonSettingsUi.ts         # 组件设置控件公开类型
    │   ├── addonStorage.ts            # 数据目录形状与守卫
    │   ├── addonSuggestionLayout.ts   # 联想实验布局、槽位和单元格声明
    │   ├── addonSuggestions.ts        # 输入联想公开契约
    │   ├── addonSyntaxApi.ts          # 附加组件语法查询与组合判定
    │   ├── addonThemes.ts             # 主题身份选择及环境契约
    │   ├── addonTools.ts              # 组件系统工具状态与配置协议
    │   ├── addonUi.ts                 # 附加组件界面贡献共享形状与校验
    │   ├── behaviorFilterQuery.ts     # 行为筛选查询与分页纯函数
    │   ├── blockId.ts                 # 块 id 与块边界单一事实源
    │   ├── calloutIcon.ts             # Callout 图标值解析与锁版库
    │   ├── calloutPlan.ts             # Callout 源文转换规划器
    │   ├── calloutSyntax.ts           # Callout 识别单一事实源
    │   ├── changeMapping.ts           # 变更重定位纯函数
    │   ├── chromeContract.ts          # 界面域样式契约探针表
    │   ├── codeLangs.ts               # 代码块语言注册表与别名路由
    │   ├── contextMenu.ts             # 统一右键菜单内核纯函数单一事实源
    │   ├── contextMenuIcons.ts        # 菜单与组件命令共用的图标键白名单
    │   ├── cssSnippetEnv.ts           # CSS 片段环境身份与分桶戳（#131）
    │   ├── cssSnippetImports.ts       # CSS 片段依赖导入形态学单一事实源
    │   ├── cssSnippets.ts             # CSS 片段纯逻辑单一事实源
    │   ├── docStyle.ts                # 文档样式收集/改写核心与身份键（纯逻辑）
    │   ├── editorGuard.ts             # 默认编辑器守护共享纯逻辑
    │   ├── editOrigin.ts              # T03可选编辑来源元数据
    │   ├── editorThemes.ts            # 内置编辑器视觉主题元数据
    │   ├── escapeHtml.ts              # HTML 文本与双引号属性转义
    │   ├── findOptions.ts             # 查找选项三开关单一事实源
    │   ├── footnotes.ts               # 脚注语法与文档级引用索引
    │   ├── formatOperations.ts        # 格式操作注册清单
    │   ├── frontmatterTable.ts        # frontmatter 表格化纯逻辑
    │   ├── gitGutterDiff.ts           # 双层Git行级差异内核
    │   ├── globLiteral.ts             # watcher 文件名 glob 转义
    │   ├── hoverRefresh.ts            # 引用视图同步参数与订阅注册表
    │   ├── htmlBlock.ts               # 块级 HTML 边界共享事实源
    │   ├── htmlFragment.ts            # ID 文档作用域语法层
    │   ├── htmlInline.ts              # 行内 HTML 区间事实源
    │   ├── htmlResource.ts            # HTML 资源 URL 语法层
    │   ├── i18n.ts                    # t() 取词与语言包装配状态模块
    │   ├── imageRefresh.ts            # 图片刷新共享常量与核验决策
    │   ├── imageSize.ts               # 图片尺寸后缀解析单一事实源
    │   ├── jiebaManifest.ts           # jieba 锁定版本与下载源清单
    │   ├── keybindings.ts             # 快捷键操作与冲突模型
    │   ├── linkIcon.ts                # 链接前置图标分类纯逻辑
    │   ├── listPrefix.ts              # 列表引用前缀形态学（#119）
    │   ├── locales/                   # 语言包字典单一事实源
    │   │   ├── en.ts     # 英文语言包（类型基准）
    │   │   ├── index.ts  # 语言注册表与解析（仅宿主可引）
    │   │   ├── island.ts # 语言数据岛构建与解析
    │   │   └── zh-cn.ts  # 简体中文语言包（编译期 parity）
    │   ├── localizedText.ts           # 组件多语言文本选值与守卫
    │   ├── looseLink.ts               # 宽松内联链接/图片形态学单一事实源
    │   ├── markdownDoc.ts             # Markdown 文档工具与树查询
    │   ├── math.ts                    # 公式形态学纯函数（#59）
    │   ├── mermaid.ts                 # Mermaid 围栏形态学（#60）
    │   ├── mermaidExportProtocol.ts   # Mermaid 导出消息协议
    │   ├── minimapPlan.ts             # 地图行与视口计划
    │   ├── newline.ts                 # CRLF/LF 换行协调器
    │   ├── obsidianAlias.ts           # Obsidian 别名桥实现同源表
    │   ├── officialAddons.ts          # 官方组件登记表事实源
    │   ├── pdfExportBatch.ts          # 批量清单纯逻辑
    │   ├── pdfExportOptions.ts        # 导出参数事实源
    │   ├── pdfExportPayload.ts        # 导出固定输入载荷
    │   ├── pdfExportPreview.ts        # 预览指纹纯逻辑
    │   ├── pdfNav.ts                  # PDF 导航锚点解析纯逻辑
    │   ├── pdfOutline.ts              # 书签树与定位纯逻辑
    │   ├── pdfRemote.ts               # PDF 跨宿主协议事实源
    │   ├── pdfTextNormalize.ts        # PDF 文本归一纯逻辑
    │   ├── permissions.ts             # 权限管理页记录与来源范围校验
    │   ├── protocol.ts                # 消息协议单一事实源
    │   ├── refContent.ts              # 引用内容类型分派共享内核（#333）
    │   ├── refExpansion.ts            # 引用递归路径与容量预算
    │   ├── refText.ts                 # 可读文本锚点与准入共享内核
    │   ├── relocationScan.ts          # 嵌入重定位逐字检索预算
    │   ├── rendererExecution.ts       # 渲染程序和执行请求契约
    │   ├── rendererReferences.ts      # 围栏引用公开契约与协议
    │   ├── semverRange.ts             # API 版本范围语义子集求值器
    │   ├── settings.ts                # 设置定义与读写纯逻辑
    │   ├── skeletonTiming.ts          # 骨架屏撤除计算与装配常量（#292）
    │   ├── sourceControl.ts           # 源代码管理协议和拓扑连线
    │   ├── styleContract.ts           # 公开样式契约清单单一事实源
    │   ├── styleContractEn.ts         # 样式参考条目英文覆盖单一事实源
    │   ├── suggestionPreferences.ts   # 联想用途与来源偏好
    │   ├── symbols.ts                 # 符号注册表单一事实源（#123）
    │   ├── symbolWrap.ts              # 选区包裹计划纯函数（#124）
    │   ├── tabEscape.ts               # Tab 越界定位纯函数（#125）
    │   ├── tableCellEmbed.ts          # 表格格内嵌入三套区间映射
    │   ├── tableCellInput.ts          # 表格输入与源码坐标投影
    │   ├── tableCells.ts              # 表格单元格边界、换行与转义
    │   ├── testDiagnostics.ts         # 测试传播诊断有界日志
    │   ├── vaultFileCatalog.ts        # 全文件清单快照纯逻辑
    │   ├── vaultFileCategory.ts       # 全文件清单分类声明
    │   ├── vaultIndexExclude.ts       # 索引排除模式纯逻辑单一事实源
    │   ├── vaultIndexModel.ts         # 引用索引内存模型纯逻辑
    │   ├── vaultIndexSchedule.ts      # 索引维护调度纯逻辑与初值常量
    │   ├── vaultIndexSnapshot.ts      # 分片快照存储纯逻辑（#195 选型基线）
    │   ├── vaultLink.ts               # 根内相对路径解析单一事实源（#196）
    │   ├── vaultRename.ts             # 引用改写计划纯逻辑（#199）
    │   ├── webLink.ts                 # 外链 URL 准入与归一（两端共享）
    │   ├── wikilink.ts                # 双链形态学单一事实源（#11）
    │   ├── wikilinkBlock.ts           # 块候选纯逻辑（#380 T05）
    │   ├── wikilinkField.ts           # 双链目标字段阶段化识别与编辑计划
    │   ├── wikilinkHeading.ts         # 标题候选枚举与前缀过滤
    │   ├── wikilinkInsertMode.ts      # 插入路径三档值域单一事实源
    │   ├── wikilinkQuery.ts           # 双链联想查询评分移植
    │   └── wordSegment.ts             # 中文分词形态学与移动规划纯函数
    └── webview/     # webview 端实现
        ├── aboutSettings.ts              # 设置页关于分页视图
        ├── addonBehaviorEnabledState.ts  # 行为禁用态只读面 runtime
        ├── addonBehaviorManageSection.ts # 输入管理的输入行为视图
        ├── addonBehaviors.ts             # 输入行为页面级链执行
        ├── addonCommands.ts              # 编辑器页命令/菜单注册表运行时
        ├── addonPageLoader.ts            # 页面装载器生产实现
        ├── addonRefViews.ts              # 组件引用浮窗请求运行时
        ├── addonRenderers.ts             # webview 渲染桥
        ├── addonSettingsAreaSection.ts   # 设置页组件设置分页
        ├── addonSettingsContext.ts       # 设置页上下文页面级 runtime
        ├── addonSettingsControls.ts      # 基础设置控件构造器
        ├── addonSettingsSection.ts       # 设置页附加组件分页
        ├── addonSettingsUi.ts            # 组件自绘设置页的可组合控件
        ├── addonSuggestions.ts           # 输入联想页面注册表
        ├── addonThemeEnvironment.ts      # 页面明暗快照与订阅
        ├── addonToolPicker.ts            # 系统工具识别与路径草稿弹窗
        ├── addonUi.ts                    # 编辑器页界面贡献运行时
        ├── addonViewIdentity.ts          # 编辑器实例身份状态字段
        ├── addonViews.ts                 # 页面级视图句柄注册表
        ├── anchorFlash.ts                # 跳转目标高亮装饰状态
        ├── appearanceSettings.ts         # 外观分类、排版样张与搜索定位
        ├── backlinkGrouping.ts           # 反链面板分组排序过滤纯函数
        ├── backlinkPanel.ts              # 反链面板 DOM 与四态渲染（#197）
        ├── behaviorQueryBuilder.ts       # 行为筛选积木查询编辑器
        ├── blockIdStrip.ts               # 阅读渲染块标记剥离纯函数
        ├── calloutFold.ts                # Callout 折叠状态机与箭头
        ├── calloutIconMount.ts           # Callout 图标装载器
        ├── calloutMenuPreview.ts         # Callout 类型菜单取色预览
        ├── calloutRegistry.ts            # Callout 动态类型默认外观
        ├── calloutSourceSettings.ts      # 同名 Callout 类型来源选择
        ├── calloutSuggestions.ts         # Callout 类型联想
        ├── clipboardPaste.ts             # 多格式剪贴板快照与粘贴适配
        ├── codeCardState.ts              # 卡片共享状态中立模块
        ├── codeHighlight.ts              # 语法高亮引擎装配与缓存
        ├── codeLanguages/                # 原创与适配语言词法
        │   ├── graphql.ts  # GraphQL查询与SDL词法
        │   ├── makefile.ts # GNU Makefile词法
        │   ├── markdown.ts # Markdown 围栏浅渲染区间
        │   ├── php.ts      # PHP顶层选择与标签适配
        │   └── spice.ts    # SPICE网表词法
        ├── contextActions.ts             # 正文右键动作、菜单分组与命中避让
        ├── contextMenuDom.ts             # 统一菜单 DOM 装配与子菜单翻转
        ├── contextMenuPreview.ts         # 双模式右键目标与操作范围绘制
        ├── css.d.ts                      # CSS 导入类型声明
        ├── cssSnippetSettings.ts         # CSS 片段管理视图
        ├── defaultEditorSettings.ts      # 设置页默认编辑器委托组
        ├── diagramExport.ts              # 图表导出序列化与光栅化
        ├── diagramPopup.ts               # 图表弹窗全屏浮层
        ├── diagramPopupGeometry.ts       # 弹窗几何纯函数
        ├── docStyleLoader.ts             # 文档样式装载器（产物生命周期）
        ├── editorThemeDom.ts             # 编辑器主题与自定义排版同步
        ├── editorThemePreview.ts         # 主题灯牌的只读笔记预览
        ├── editorThemes.css              # 内置编辑器双态主题样式
        ├── editorThemeSettings.ts        # 编辑器主题单选视图
        ├── embedCard.ts                  # Reading 嵌入卡片管理器
        ├── embedSlots.ts                 # 混排嵌入识别配对与DOM提升纯逻辑
        ├── exportSettings.ts             # 独立导出设置分页
        ├── fenceEscape.ts                # 围栏 Tab 越界适配层（#125）
        ├── findSession.ts                # 查找匹配纯函数（#14）
        ├── fontArrival.ts                # 字体晚到监听（#130）
        ├── fontFamilyPicker.ts           # 正文、标题与代码字体选择适配器
        ├── fontScaleDetail.ts            # 字号倍率分组与实时排版样张
        ├── formatOperations.ts           # 格式文本变换规划
        ├── frontmatterDecorations.ts     # frontmatter 卡片装饰
        ├── frontmatterEditing.ts         # frontmatter 格导航键位组
        ├── frontmatterPopover.ts         # frontmatter 属性编辑浮层
        ├── graphicBlockChrome.ts         # 图形化块右上角按钮组
        ├── graphicRenderers.ts           # 图形化渲染器注册表
        ├── headingFold.ts                # 标题折叠本体、箭头与省略号 UI
        ├── hitReveal.ts                  # 命中显形活跃命中集单一事实源
        ├── hoverPopup.ts                 # 悬停预览浮层单例
        ├── hoverPopupGeometry.ts         # 悬停浮层几何纯函数
        ├── htmlComment.ts                # 阅读侧 HTML 注释剥离纯函数
        ├── htmlFadedSource.ts            # HTML 隐身判定与淡显副本
        ├── htmlInteract.ts               # 表单媒体交互防线
        ├── htmlResourceHub.ts            # HTML 资源解析枢纽
        ├── htmlResourceMount.ts          # HTML 资源 DOM 装配
        ├── htmlSanitize.ts               # HTML 块专用净化边界
        ├── htmlToMarkdown.ts             # 富文本HTML到Markdown转换
        ├── imagePaste.ts                 # 图片粘贴拦截适配层（#161）
        ├── imagePopup.ts                 # 图片弹窗全屏浮层单例
        ├── imageResize.ts                # 图片相框拖动手柄与光带
        ├── imageResource.ts              # 图片资源状态机（#10）
        ├── imageVerifyScheduler.ts       # webview 周期核验定时器调度
        ├── indentEditing.ts              # Tab 通用行缩进处理器（#120）
        ├── indexMaintenanceSettings.ts   # 设置页索引维护分页
        ├── inputManagementSection.ts     # 输入管理设置分页
        ├── jsonDialects.ts               # JSONC与JSON5词法模式
        ├── keybindingRouter.ts           # 编辑器按键分发器
        ├── keybindingSettings.ts         # 快捷键设置分页
        ├── lineCommands.ts               # 按行滚动、插入空行与移动行命令
        ├── linkIcons.ts                  # 链接前置图标 webview 运行时
        ├── listEditing.ts                # Enter 延续与退格清层（#119）
        ├── liveBlockId.ts                # 块 id 标记 live 淡化装饰
        ├── liveCalloutWrap.ts            # Callout wrapper 容器扩展
        ├── liveCodeCard.ts               # Live 代码块卡片装饰
        ├── liveContextMenu.ts            # 实时预览菜单分组与复制变体
        ├── liveDecorations.ts            # 语法树驱动 Live 装饰（#8）
        ├── liveDragScrollSelection.ts    # Live 拖选静止滚屏的选区跟随
        ├── liveEmbed.ts                  # Live 嵌入装饰与源码显隐
        ├── liveEntities.ts               # 实时预览字符实体显隐
        ├── liveFootnotes.ts              # 脚注实时预览、联想及编辑
        ├── liveGitGutter.ts              # 实时预览 Git 装订线
        ├── liveHtml.ts                   # Live 块级 HTML 片段替换装饰
        ├── liveInlineHtml.ts             # 行内 HTML Live 装饰
        ├── liveInstance.ts               # Live 编辑器可复用实例
        ├── liveLineNumbers.ts            # 表格段首行号与绘制探针
        ├── liveLinks.ts                  # live 链接装饰与跳转（#10）
        ├── liveMath.ts                   # 行内与块级公式 live 装饰（#59）
        ├── liveMermaid.ts                # Mermaid live 装饰（#60）
        ├── localeBoot.ts                 # webview 语言装配入口
        ├── localeDom.ts                  # 常驻控件文案换包单点重刷注册表
        ├── localeOnDemand.ts             # 按需控件文案换包 DOM 级重刷
        ├── main.css                      # webview 全局布局样式
        ├── main.ts                       # webview 启动入口
        ├── mathRenderCache.ts            # KaTeX 渲染 LRU 缓存共享模块
        ├── mermaidEntry.ts               # Mermaid 离线渲染入口
        ├── mermaidExportWorker.ts        # 离线 Mermaid 导出渲染脚本
        ├── mermaidRender.ts              # Mermaid 渲染管线（#60）
        ├── mermaidTheme.ts               # Mermaid 主题与暗色链路
        ├── minimap.ts                    # 双模式预览地图
        ├── minimapDomCapture.ts          # 正文DOM快照捕获
        ├── minimapRaster.ts              # 地图微缩字符栅格
        ├── minimapSnapshots.ts           # 地图双通道快照缓存
        ├── minimapStage.ts               # 预览地图离屏视觉舞台
        ├── multicursor.ts                # 多光标扩展组单一事实源（#237）
        ├── nextOccurrence.ts             # 选下一处相同词选区计划纯函数
        ├── outline.ts                    # 大纲全文解析与面板装配
        ├── outlineCollapse.ts            # 大纲折叠状态机纯函数
        ├── outlineDrag.ts                # 大纲拖拽移动计划纯函数
        ├── outlineLocate.ts              # 大纲定位纯函数
        ├── outlineMenu.ts                # 大纲右键菜单模型纯逻辑
        ├── outlineSearch.ts              # 大纲标题搜索纯函数
        ├── outlineSection.ts             # 大纲控制域纯函数
        ├── outlinkPanel.ts               # 出链面板 DOM 与四态渲染
        ├── overlayAnchor.ts              # 浮层右缘锚点计划纯函数
        ├── overlayScrollbar.ts           # 侧栏滚动口的内嵌滑块
        ├── pdfExportAssembly.ts          # 导出页正文装配
        ├── pdfExportMain.ts              # 导出模态 webview 入口
        ├── pdfExportModal.css            # 导出模态样式
        ├── pdfExportModalView.ts         # 导出模态视图
        ├── pdfExportPage.css             # 导出页观感样式
        ├── pdfExportPageMain.ts          # 导出页 webview 入口
        ├── pdfMainEntry.ts               # PDF.js 主库独立产物入口
        ├── pdfRender.ts                  # PDF 渲染器（全文按页滚动）
        ├── pdfWorkerEntry.ts             # PDF.js worker 独立产物入口
        ├── pele/                         # Pele 图表渲染适配
        │   ├── media.ts    # 节点图片、图标与公式
        │   ├── runtime.ts  # 图型懒加载与逐图配置
        │   ├── theme.ts    # 图型主题与布局映射
        │   └── themeCss.ts # 图内样式隔离与选择器适配
        ├── perfProbe.ts                  # webview 性能探针（#5）
        ├── permissionSettings.ts         # 资源访问与程序执行权限管理分页
        ├── popupMutex.ts                 # 图表与图片弹窗互斥
        ├── quickActionState.ts           # 快速操作状态判定
        ├── readingBlocks.ts              # markdown-it 阅读块切分
        ├── readingCodeCard.ts            # 阅读代码块卡片增强
        ├── readingContextMenu.ts         # 阅读正文右键命中、选区与结构块操作
        ├── readingDragScrollSelection.ts # Reading 拖选静止滚屏的选区跟随
        ├── readingFind.ts                # 阅读查找源坐标与字符高亮
        ├── readingFindSource.ts          # 阅读查找只读源码浮层
        ├── readingHorizontalScroll.ts    # 阅读视口横向滚动条
        ├── readingLogicalSelection.ts    # 阅读模式逻辑选区
        ├── readingMarkdown.ts            # markdown-it 安全渲染层
        ├── readingMediaMenu.ts           # 阅读链接、图片、图形与公式菜单
        ├── readingProbe.ts               # 阅读视图性能探针
        ├── readingSelectionSerialize.ts  # 阅读坐标映射与双格式复制
        ├── readingStyleSnapshot.ts       # 阅读样式快照纯逻辑
        ├── readingTable.ts               # 阅读表格列宽与模式
        ├── readingTableSelection.ts      # 阅读表格矩形拖选与复制
        ├── readingTableStickyHeader.ts   # 阅读表格冻结表头
        ├── readingView.ts                # 阅读视图 DOM 构建与锚点定位
        ├── readingViewport.ts            # 阅读视口挂载窗口纯函数
        ├── readingVirtualView.ts         # 阅读视图虚拟化装配层
        ├── refContentInstance.ts         # 引用内容实例与挂载生命周期
        ├── refReadingContent.ts          # 引用内容只读 Reading 装配
        ├── regionChrome.css              # 区域控件与滚条隐显模式
        ├── rendererSources.ts            # 挂载来源与组件访问桥
        ├── richPasteDialog.css           # 粘贴询问主题与零特异性样式
        ├── richPasteDialog.ts            # 粘贴格式询问会话模态
        ├── richPastePlan.ts              # 富文本粘贴两阶段计划
        ├── searchableInput.ts            # 设置页可搜索文本下拉框
        ├── sectionRebuildGuard.ts        # 分页重渲染滚动焦点守卫
        ├── settingsDetail.ts             # 设置详情页、面包屑与精确数值控件
        ├── settingsMain.ts               # 设置页 webview 入口
        ├── settingsPage.css              # 设置页样式
        ├── settingsPageView.ts           # 设置页 webview 视图
        ├── settingsTabs.ts               # 设置页主选项卡与次级选项卡
        ├── snippetLoader.ts              # CSS 片段 link 装配器
        ├── sourceControl.css             # 源代码管理页与左栏页签样式
        ├── sourceControlView.ts          # 左栏页签与 Git 管理视图
        ├── startupStyles.ts              # 内置启动样式装载
        ├── styleGuideData.ts             # 设置页样式参考数据（生成）
        ├── styleReferenceSettings.ts     # 变量对照与样式查询视图
        ├── suggestionController.ts       # Live 联想查询、阶段与确认
        ├── suggestionControls.ts         # 输入联想组合控件
        ├── suggestionKeyboard.ts         # 联想会话按键快照、焦点策略与统一仲裁
        ├── suggestionLayout.css          # 实验联想布局样式
        ├── suggestionLayout.ts           # 实验联想布局校验与装配
        ├── suggestionList.css            # 标准联想浮层样式
        ├── suggestionList.ts             # 联想原生列表、网格与单元格绘制
        ├── suggestionPreview.ts          # 联想正文临时预览装饰
        ├── suggestionRender.ts           # 联想自绘挂载与事件校验
        ├── suggestionSession.ts          # Live 输入联想浮层与焦点域
        ├── suggestionSettingsSection.ts  # 输入管理的输入联想视图
        ├── suggestionTrigger.ts          # 联想触发条件与语法快照
        ├── symbolAutocomplete.ts         # 符号自动补全编辑器适配层（#123）
        ├── symbolCompositionState.ts     # IME 选区快照共享状态
        ├── symbolWrap.ts                 # 选区包裹编辑器适配层（#124）
        ├── syncController.ts             # CM6 同步控制器
        ├── tableBoundary.ts              # 表外边沿状态与插删行
        ├── tableCellInput.ts             # 表格独立原生输入面
        ├── tableCellInputState.ts        # 格内输入与留白状态
        ├── tableColumnWidth.ts           # 表格列宽采样与轨道计划纯函数
        ├── tableContextActions.ts        # 双模式表格行列与多格式复制
        ├── tableContextAlignment.ts      # 实时预览右键命中列对齐事务
        ├── tableControls.ts              # 表格可见行控件与拖动
        ├── tableCreate.ts                # 光标处建表规划纯函数
        ├── tableEditing.ts               # 表格输入钩子（#12）
        ├── tableHeightPlan.ts            # 两列表整表高度优化纯规划层
        ├── tableHeightScheduler.ts       # 高度优化调度ViewPlugin
        ├── tableMetrics.ts               # 表格可读度量探针与注入通道
        ├── tableRegion.ts                # 表格矩形选区与结构规划
        ├── tableRegionField.ts           # 表格格区选区状态单一事实源
        ├── tableRegionSelection.ts       # 表格格区拖选指针交互
        ├── tableSelectionLayer.ts        # 选区矩形层与字符补绘
        ├── tableStructure.ts             # 表格导航与增删行列纯函数（#13）
        ├── targetTip.ts                  # 跳转目标提示：浮层不将现时的目标位置浮标
        ├── taskToggle.ts                 # 任务勾选解析纯函数（#9）
        ├── textLogicalSelection.ts       # 引用文本绝对行列选区
        ├── textRefView.ts                # 文本只读视图（虚拟化着色渲染）
        ├── themeSettings.ts              # 图表主题单选视图
        ├── themeTiles.ts                 # 主题灯牌与预览浮窗
        ├── toast.css                     # 轻提示主题与公开样式变量
        ├── toast.ts                      # 编辑器独立轻提示通道
        ├── tooltipCard.css               # 悬停提示共享样式
        ├── tooltipCard.ts                # 悬停提示委托控制器
        ├── tooltipGeometry.ts            # 悬停提示定位几何纯函数
        ├── untrustedFrame.ts             # 不可信子页消息来源判定
        ├── virtualSelection.ts           # 跨窗选区交接与原生投影
        ├── webCard.ts                    # 外链卡片内容视图（web 通道）
        ├── webPage.ts                    # 外链原网页视图（iframe+退回）
        ├── wikilinkAnchors.ts            # 双链锚点查询和候选校验
        ├── wikilinkFiles.ts              # 双链文件查询与候选凭据
        ├── wikilinkSuggest.css           # 联想候选浮层样式
        ├── wikilinkSuggest.ts            # 双链领域服务与紧凑候选列表
        ├── wordMotion.ts                 # 词级移动命令与引擎配置
        ├── wordSegmentSettings.ts        # 设置页中文分词分页
        ├── workspaceFileIcons.ts         # 左栏文件类型图标匹配
        ├── workspaceFilesLayout.ts       # 左栏共用拖动事务与文件栏尺寸
        └── workspaceFilesView.ts         # 左侧栏与文件管理视图
<!-- file-tree:tree^id=src:end -->
```
