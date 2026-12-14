# Vsidian 代码评审与编码标准

本文件面向**代码评审阶段**（`code-review` / PR 审查）集中维护编码规范、视觉验收口径与专项审查项；实现期常驻入口见 [AGENTS.md](AGENTS.md)，领域术语与命名避坑见 [CONTEXT.md](CONTEXT.md) 及 `docs/domain/`。

## 1. 架构与依赖边界

- **CodeMirror 6 单包组合**：按需引入 `@codemirror/*` 与 `@lezer/*` 单包；禁止引入 `codemirror` 聚合包与 `basicSetup`；正文编辑器禁止启用 CM6 `history()`（撤销栈归宿主 `WorkspaceEdit`，仅独立弹窗编辑器 `src/webview/frontmatterPopover.ts` 除外）。*（已由 `test/unit/architectureGuard.test.ts` 自动检查）*
- **共享层纯逻辑隔离**：`src/shared/` 为宿主端与 webview 端共享纯逻辑层，禁止引入 `vscode` 或在运行时访问 `window` / `document` 等浏览器全局对象（纯 TypeScript 类型注解如 `HTMLElement` 允许用于接口定义）。*（已由 `test/unit/architectureGuard.test.ts` 自动检查）*
- **坐标与换行约定**：webview 全程使用 LF 坐标，宿主 `NewlineCoordinator` 负责 CRLF/LF 双向转换，禁止在 webview 层引入平台换行分支。
- **Node 与宿主 API 下界**：`engines.vscode ^1.82.3` 与 `@types/vscode 1.82.0` 对齐；`@types/node` 锁 22.x 但**宿主代码必须按 Node 18 API 面编码**，评审时核对新引入的 Node 内置模块/方法在 Node 18 可用。
- **依赖锁精确版本**：`package.json` 的 `dependencies` 与 `devDependencies` 一律精确锁版，禁止 `^` / `~`。*（已由 `test/unit/architectureGuard.test.ts` 自动检查）*

## 2. 产品交互与设置一致性

- **插件设置入口**：用户设置统一在 Vsidian 自有设置页展示与修改，不复用 VSCode 设置中心；新增设置项须验证持久化、回显与实时生效。
- **用户可见文字一律 i18n**：webview、设置页、宿主提示及 `package.json` 命令标题/描述必须经 `src/shared/locales/` 与 `t()` 添加，禁止硬编码中/英文字面量；`package.nls.*.json` 由 `npm run gen:nls` 自动生成，禁止手改。
- **操作与快捷键注册**：可绑定操作须在 `src/shared/keybindings.ts` 评估并登记入口、默认绑定与生效模式（写操作仅 Live 正文覆盖宿主），支持显式清空与恢复默认且清空不因重启恢复。
- **悬停提示唯一载体**：webview 内控件与浮层按钮悬停提示一律使用 `data-tooltip`，禁止写入原生 `title` 属性（[docs/specs/tooltip.md](docs/specs/tooltip.md)）。*（已由 `test/unit/architectureGuard.test.ts` 自动检查）*
- **术语与文案避坑**：用户可见文案、菜单项与设置标签须符合 [CONTEXT.md](CONTEXT.md) 及 `docs/domain/` 中标注的「避免称……」命名避坑（例如禁止将「复制块链接」「复制链接地址」「复制显示文字」泛称为「复制链接」）。

## 3. 呈现、样式与大纲原则

- **视觉层断言（评审必查）**：呈现/样式/渲染类变更必须断言用户可见结果（可见性、对齐、颜色等），不能只测 DOM 存在性或几何坐标；**涉及呈现的新特性至少有一条集成断言落在绘制层**（`view.state.paint` 探针），CSS 关键规则由契约测试钉住。
- **UI 元素形态契约**：新增或修改自绘 UI 元素（设置页/编辑器浮层/按钮/徽章/图标槽等）必须对照 [docs/specs/ui-patterns.md](docs/specs/ui-patterns.md) 档位与变量实现，不另造硬编码色值与圆角。
- **大纲样式原则**：大纲结构装饰与正文标题同源引用 `--vsidian-heading-color-1..6`；条目固定字重 `400`，强调与透传白名单仅由显式行内标记触发（`OutlineSpanKind` / `SPAN_KIND_BY_NODE`，事实源 `src/shared/protocol.ts` 与 `src/webview/outline.ts`）。

## 4. 契约门禁与检查器独立审查

- **公开样式契约**：修改编辑器 webview 的 DOM、类名、属性、CSS 变量、主题、渲染依赖或片段加载路径，须符合 `.agents/skills/style-contract/SKILL.md` 并通过 `npm run check:stylecontract:baseline && npm run check:stylecontract`。
- **附加组件公开 API 契约**：修改发现/调用、公开 API、台账或门禁，须更新 `src/shared/addonApiCatalog.ts` 并通过 `npm run gen:addonapi` / `check:addonapi` / `check:addoncompat`。
- **检查器/基线/CI 工作流独立说明**：若 PR 改动了以下任一文件，**必须在 PR 描述中独立列出修改理由与保护效果**（与 `.github/workflows/ci.yml` 的 Step Summary 审查提示对应）：
  - `scripts/checkStyleContract.mjs`、`scripts/styleContractCheck.mjs`、`test/style-contract/`
  - `scripts/checkAddonApiCompat.mjs`、`scripts/addonApiCompatCheck.mjs`、`scripts/genAddonApiRef.mjs`、`src/shared/addonApiCatalog.ts`、`test/addon-api/`、`docs/addons/`
  - `.github/workflows/ci.yml`、`.github/workflows/release.yml`、`scripts/ciChanges.mjs`

## 5. 测试与文件树维护核对

- **行为变更 TDD**：可执行行为的新增或修复应附带验证预期行为的契约测试；涉及 webview 输入/光标行为变更，合并前须跑 `npm run test:browser`。
- **CI / 测试失败根因修复**：严禁将偶发测试失败视作正常抖动并仅靠重跑放行；遇失败须基于原始日志查明并修复根因（产品缺陷修实现、测试竞态修清理或就绪契约），不得放宽断言或盲加 `sleep`。
- **文件树同步**：凡新增、删除或移动文件/目录，必须经 `.agents/skills/file-tree/scripts/tree_tool.py` 同步 `tree.json` 并通过 `check --strict`，禁止手改 `AGENTS.md` 或 `docs/trees/*.md` 中的渲染块。
