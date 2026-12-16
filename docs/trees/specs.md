# 产品与实施规格视图

file-tree 视图（id: `specs`）：`docs/specs` 全量子树投影。主树中的 `docs/specs/` 已折叠，在此展开。数据源自 tree.json，随文件变更自动同步渲染；块内内容禁止手改。

```
<!-- file-tree:tree^id=specs:begin 由脚本渲染，禁止手改 -->
vsidian/
└── docs/
    └── specs/ # 产品规格
        ├── addon-api-lifecycle.md      # 实验 API 生命周期与发布检查
        ├── addon-rendering-services.md # 附加组件公共渲染服务与权限资源规格
        ├── blocks-and-media.md         # 代码块、Callout、属性与图片规格
        ├── contract-gates.md           # 样式与附加组件 API 契约门禁规格
        ├── css-snippets.md             # CSS 片段、公开契约与样式参考双语规格
        ├── editing-and-input.md        # 编辑、输入、折叠、粘贴与快捷键规格
        ├── editor-chrome.md            # 编辑器界面壳层与面板规格
        ├── export.md                   # PDF 与 Markdown 导出规格
        ├── hover-preview-embed.md      # 悬停预览与正文嵌入规格
        ├── html-rendering.md           # 原生 HTML 与文档内样式规格
        ├── input-suggestions.md        # 输入联想、双链与 Callout 注册
        ├── integration-test-groups.md  # 集成与浏览器测试分组与噪声边界规格
        ├── manual-verification.md      # 常青人工回归与当期待验清单
        ├── mvp.md                      # MVP 核心产品规格主入口
        ├── settings-and-i18n.md        # 设置页、默认编辑器守护与 i18n 规格
        ├── tables.md                   # 表格交互、列宽与容器内表格规格
        ├── ui-patterns.md              # UI元素形态契约目录（单一事实源）
        ├── vault-index-backlinks.md    # 库级索引、短名解析、联想、锚点与搜索规格
        └── vsidian-addons.md           # 附加组件平台、设置、主题与行为规格
<!-- file-tree:tree^id=specs:end -->
```
