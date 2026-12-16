# 产品与实施规格视图

file-tree 视图（id: `specs`）：`docs/specs` 全量子树投影。主树中的 `docs/specs/` 已折叠，在此展开。数据源自 tree.json，随文件变更自动同步渲染；块内内容禁止手改。

```
<!-- file-tree:tree^id=specs:begin 由脚本渲染，禁止手改 -->
vsidian/
└── docs/
    └── specs/ # 产品规格
        ├── addon-api-lifecycle.md             # 实验 API 生命周期与发布检查
        ├── addon-behavior-disabled-state.md   # 组件行为禁用态可见性规格
        ├── addon-navigation.md                # 组件导航与普通链接行号规格
        ├── addon-paste-conversion.md          # 组件声明式粘贴转换规格
        ├── addon-reference-views.md           # 组件只读引用浮窗与嵌入规格
        ├── addon-rendering-services.md        # 附加组件公共渲染服务规格
        ├── addon-settings-detail.md           # 组件设置详情自绘页优先规格
        ├── addon-settings-grouping.md         # 附加组件设置分组规格
        ├── addon-themes.md                    # 组件主题与内核退役规格
        ├── addons-api-gate.md                 # API 契约门禁 CI 接线规格
        ├── anchor-navigation.md               # 锚点跳转规格（标题/块引用/复制块链接）
        ├── appearance-merge.md                # 外观合并分页规格
        ├── batch-2026-12-block-renderers.md   # 图形渲染双仓计划及决策索引
        ├── behavior-manage-pagination.md      # 行为管理分页与筛选规格
        ├── blockquote-accent-bar.md           # 引用块紫色提示边条规格
        ├── blockquote-table.md                # 引用块内表格规格
        ├── callout.md                         # Callout语法与样式规格
        ├── code-block-card.md                 # 代码块卡片功能规格
        ├── code-language-sources.md           # 新词法来源许可与边界
        ├── context-menu.md                    # 统一右键菜单规格（正文全域接管）
        ├── css-snippets.md                    # CSS片段与样式兼容规格
        ├── default-editor-guard.md            # 默认编辑器守护规格
        ├── frontmatter-table.md               # frontmatter 表格化规格
        ├── git-gutter-display-tab.md          # Git行级提示与显示页签规格
        ├── graphic-code-block-interaction.md  # 图形化代码块交互规格
        ├── heading-fold.md                    # 正文标题折叠实施规格
        ├── hover-preview-embed.md             # 悬停预览与文档嵌入规格
        ├── html-comment-support.md            # HTML 注释快捷键与呈现规格
        ├── html-rendering.md                  # 原生HTML与文档样式规格
        ├── i18n.md                            # 全局 i18n 适配规格
        ├── image-paste.md                     # 图片粘贴插入与资产文件夹规格
        ├── image-popup.md                     # 图片弹窗查看与防误触规格
        ├── image-resize.md                    # 图片尺寸后缀与拖动手柄规格
        ├── input-suggestions.md               # 输入联想、双链与 Callout 注册
        ├── integration-host-teardown-noise.md # CI 收尾退出噪声边界（#211）
        ├── integration-test-groups.md         # 四片强制与第五敏感组规格
        ├── keybindings.md                     # 快捷键清单与默认值
        ├── live-table-column-width.md         # Live 表格列宽规格
        ├── manual-verification.md             # 常青人工回归与当期待验清单
        ├── markdown-export.md                 # 通用 Markdown 导出规格
        ├── markdown-shortname-links.md        # 短名引用与链接类型规格
        ├── minimap.md                         # 预览地图正式规格
        ├── mvp.md                             # MVP 规格主文档
        ├── pdf-export.md                      # PDF导出规格与工单索引
        ├── reference-view-group.md            # 引用视图设置组与跳转目标提示规格
        ├── rich-text-paste.md                 # 富文本粘贴与分步撤销规格
        ├── search-reveal.md                   # 外部搜索导航定位恢复规格
        ├── settings-page-visual-refresh.md    # 设置页视觉刷新规格（#155）
        ├── skeleton-screen.md                 # 编辑器初开骨架屏加载规格
        ├── source-control.md                  # 左侧栏页签与Git源代码管理规格
        ├── style-contract-gate.md             # 契约门禁 CI 接线与远端配置文档
        ├── style-reference-i18n.md            # 样式参考条目双语化规格
        ├── symbol-input.md                    # 符号输入与行内围栏扩展约定落档
        ├── table-interaction-rework.md        # 表格交互重做规格
        ├── toolbar-refresh.md                 # 工具栏刷新按钮与缓存刷新规格
        ├── toolbar-view-toggle.md             # 工具栏双态切换按钮规格
        ├── tooltip.md                         # 统一自绘悬停提示规格
        ├── ui-patterns.md                     # UI元素形态契约目录（单一事实源）
        ├── vault-index-backlinks.md           # 引用索引与反链实施规格
        ├── viewport-width.md                  # 可读行宽与双模式列布局规格
        ├── vsidian-addons.md                  # 附加组件接入与公开API规格草案
        └── wikilink-completion.md             # 双链文件输入联想规格
<!-- file-tree:tree^id=specs:end -->
```
