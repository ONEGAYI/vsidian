# 规格：独立设置页、默认编辑器守护与全局 i18n

本规格合并原 `settings-page-visual-refresh`、`appearance-merge`、`reference-view-group`、`default-editor-guard` 与 `i18n` 的现行核心行为契约。

---

## 1. 独立设置页信息架构与容器语言

- **独立入口**：所有用户设置统一承载于 Vsidian 自有设置页（`Vsidian: 打开设置`），不复用 VS Code 设置中心；配置经 `settingsService` 持久化并实时广播至全部已打开面板。
- **独立双滚动与分组容器**：外层锁定视口高度，左侧导航与右侧内容区各自独立滚动；同类设置聚合为带二级组标题与线性 SVG 图标的圆角分组卡片（档位与控件形态见 [ui-patterns.md](ui-patterns.md)）；顶部提供全局搜索框，点选结果精准跳转对应页签与分组并高亮。
- **侧栏分页组织**：
  - **选项组**：`常规`（语言、默认编辑器守护、中文分词、从搜索打开时提示定位）、`编辑器`（编辑/粘贴、符号输入、图片粘贴、代码块等）、`显示`（版面与预览地图、实时预览、阅读模式）、`文件与链接`（内部链接类型、引用视图、索引维护、权限管理）、`外观`（单页四页签：CSS 片段 / 样式参考 / 详细查询 / 预设主题）、`导出`（通用 Markdown 导出与 PDF 导出）、`快捷键`（顶部状态筛选签 + 单行操作 + 就地键位捕获签）。
  - **附加组件组**：组件管理总览、输入行为管理与各已安装组件独立设置页。

---

## 2. 默认编辑器守护

- **背景与激活**：其他 Markdown 扩展可能改写 `workbench.editorAssociations` 导致 Vsidian 静默失去 `.md`/`.markdown` 默认接管；`package.json` 声明 `onStartupFinished` 确保启动可检测。
- **判定与两层时机**：
  - 读取 `workbench.editorAssociations` 合并生效值：键集 `*.md`、`*.markdown`、`**/*.md`、`**/*.markdown` 中任一键存在且值非 `onegayi.vsidian.editor`（含 `"default"`）即判定为被抢占。
  - **主动层**：`globalState` 记录已检版本号，版本变化（含升级与降级）后首次启动延迟约 1.5 s 检测一次，每版本至多一次并绕过既有抢占者拒绝记录。
  - **被动层**：监听配置变更，仅在「是我 → 非我」的变更沿提示；按抢占者 viewType 记录拒绝，更换新抢占者重新具备提示资格。
- **修复与边界**：反查抢占者扩展显示名并在通知提供一键「设为默认」（写回 global 层并复查生效值，仅覆写既有非我键与基础 `*.md`/`*.markdown`，不静默自动改写）；设置页「常规 → 默认编辑器」常驻当前状态、守护开关与手动改回按钮。

---

## 3. 全局 i18n 契约

- **两层语言模型**：
  - **Manifest 层**（命令面板标题、扩展名与描述）：由 VS Code 按宿主语言读 `package.nls.json` / `package.nls.zh-cn.json`；两文件由 `npm run gen:nls` 从字典唯一事实源生成，禁止手改（由 `test/unit/nlsManifest.test.ts` `--check` 钉住）。
  - **扩展自有 UI 层**：受 `general.language`（`auto` | `zh-cn` | `en`，默认 `auto` 按 `vscode.env.language` 以 `zh` 开头判中文其余判英文）控制，切换后所有打开面板即时就地换词不丢编辑态。
- **字典架构与防回潮**：
  - 单一事实源 `src/shared/locales/en.ts` 与 `zh-cn.ts`（仅宿主 bundle 静态打包，webview 按需收到当前生效语言包，控制首帧体积）；`zh-cn` 经 TypeScript 类型强制与 `en` 键集完全 parity。
  - `test/unit/i18nNoHardcodedCjk.test.ts` 静态 AST 扫描 `src/` 用户可见面，拦死一切未登记硬编码 CJK 字面量（仅 `console.*` / `throw` / `new Error` 及显式文档数据源如 `styleContract.ts`、`addonApiCatalog.ts` 豁免）。
