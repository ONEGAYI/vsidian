# 规格：独立设置页、默认编辑器守护与全局 i18n

本规格合并原 `settings-page-visual-refresh`、`appearance-merge`、`reference-view-group`、`default-editor-guard` 与 `i18n` 的现行核心行为契约。

---

## 1. 独立设置页信息架构与容器语言

- **独立入口**：所有用户设置统一承载于 Vsidian 自有设置页（`Vsidian: 打开设置`），不复用 VS Code 设置中心；配置经 `settingsService` 持久化并实时广播至全部已打开面板。
- **全局状态写入**：同一扩展激活实例中，设置、模式记忆、附加组件等共用一条 `globalState` 写入队列，上一笔完成后才提交下一笔，避免旧的整表广播覆盖待写键。排队期间同步读取仍能看到最新提交的值或删除；单笔失败反馈给调用方，不阻塞后续写入。停用时等待已排队的写入结束。`workspaceState` 和其他窗口的扩展宿主不共用此队列。
- **设置保存回执**：宿主回读本次修改的键，确认与提交值一致后才通知页面。如果仍读到写入前的值，在最新设置上只补写本次修改一次。若同一键出现第三个值，或补写后仍不一致，返回存储失败，不广播成功。
- **独立双滚动与分组容器**：外层锁定视口高度，左侧导航与右侧内容区各自独立滚动；同类设置聚合为带二级组标题与线性 SVG 图标的圆角分组卡片（档位与控件形态见 [ui-patterns.md](ui-patterns.md)）；顶部提供全局搜索框，点选结果精准跳转对应页签与分组并高亮。
- **侧栏分组与导航项**（[术语](../domain/ui-and-export.md#设置页层级)）：
  - **选项**：依次为`常规`（语言、默认编辑器守护、中文分词、从搜索打开时提示定位）、`编辑器`（编辑/粘贴、符号输入、图片粘贴、代码块等）、`显示`（版面与预览地图、实时预览、阅读模式）、`文件与链接`（内部链接类型、引用视图、索引维护）、`导出`（通用 Markdown 导出与 PDF 导出）、`实验性功能`、`快捷键`（顶部状态筛选签 + 单行操作 + 就地键位捕获签）、`外观`、`权限管理`、`附加组件`、`输入管理`、`关于`（获取官方 Agent Skill 安装提示词与当前版本/附加组件 API 版本）。
  - **官方组件与第三方组件**：各自列出对应组件的设置入口。
- **输入管理分页**（`input-management`）：仅设一层主选项卡，默认「输入行为」（[排序、启停、筛选与翻页](vsidian-addons.md)），另一项为「输入联想」（[按用途启停、排序及选择替代来源](input-suggestions.md)）。切换不清空行为筛选和页码，两张列表各自保存设置。全局搜索直达对应选项卡；会话恢复保留当前选项卡。旧分页 ID `addons-behaviors` 和 `input-suggestions` 仍可定位，行为页码与行定位参数不变。
- **外观分页**：主选项卡切换「主题」与「CSS 片段」。前者的次级选项卡为「编辑器」「图表」，后者为「片段管理」「变量对照」「样式查询」。首次进入各分类默认选中第一项，来回切换时保留各自的选择。Tab 进入当前选中项，← / → 在同层循环切换，Home / End 跳到首尾。搜索定位优先于会话恢复，两者均通过原视图 ID 同步选中两层。

---

### 输入联想快捷键

「切换到下一个输入联想」`suggestionsNext`（`onegayi.vsidian.suggestions.next`）默认 Ctrl+Alt+空格，仅在当前 Live 联想会话还有其他符合本次触发条件的用途时消费。循环到首项，不改用户顺序，不查询未选来源；搜索框聚焦时只有此快捷键参与平台路由。可在「快捷键」改绑、清空或恢复默认。

「唤起输入联想」`suggestionsInvoke`（`onegayi.vsidian.suggestions.invoke`）默认 Ctrl+空格，仅 Live。快捷键和命令面板在焦点实例尝试 `invoke`，不代替组件专用键。只打开面板，不产生编辑。若输入法或系统占用该键，可在「快捷键」改绑。

组件的 `shortcut` 通过统一运行期目录登记，沿用组件命令局部 ID、默认键校验、冲突处理与释放规则，只由键盘路由触发 `direct`。改绑、清空与恢复默认不改变语法或起因限制。未命中时放行按键；联想在场时 Esc 先交给会话，不能被专用键拦截。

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
