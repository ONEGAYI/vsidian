# Vsidian 代码评审与编码标准

本文件面向**代码评审阶段**（`code-review` / PR 审查）集中维护语义评审口径与专项审查项；实现期常驻入口见 [AGENTS.md](AGENTS.md)，领域术语与命名避坑见 [CONTEXT.md](CONTEXT.md) 及 `docs/domain/`。

## 1. 自动化门禁总表（机械约束）

以下底线已由单测、脚本或 CI 自动拦截，评审无需逐行人工复核，仅关注是否被绕过或放宽白名单：

| 约束 | 守卫入口 |
| --- | --- |
| CM6 单包组合（禁聚合包 / `basicSetup` / 主编辑器 `history()`）、`src/shared/` 零 `vscode`/DOM、宿主 Node 18 API 下界、webview 全程 LF、依赖精确锁版、禁原生 `title` 悬停提示（仅用 `data-tooltip`，见 [editor-chrome.md](docs/specs/editor-chrome.md)） | `test/unit/architectureGuard.test.ts` |
| 用户可见文案双语 i18n、`package.nls.*.json` 生成一致性 | `test/unit/i18nNoHardcodedCjk.test.ts`、`test/unit/nlsManifest.test.ts` |
| 禁止在 `src/webview/*.css` 新增未登记的原始硬编码色值 | `test/unit/uiTokensGuard.test.ts`、`test/unit/uiColorWhitelist.ts` |
| 公开样式契约兼容性、基线可信度、样式指南新鲜度 | `npm run check:stylecontract:baseline`、`npm run check:stylecontract` |
| 附加组件公开 API 兼容性、基线可信度、参考新鲜度 | `npm run check:addonapi:baseline`、`npm run check:addonapi`、`npm run check:addoncompat` |
| 文档相对链接零断链、`file-tree` 严格同步、双语 README 绝对 URL 镜像 | `npm run check:docs`、`npm run check:tree`、`test/unit/readmeMirror.test.ts`、CI `docs-guard` |
| 发布前 `Unreleased` 段/API 日志/术语线索/归档/VSIX 清单与体积红线 | `npm run release:check`、`npm run changelog:archive:check`、`.github/workflows/release.yml` |

## 2. 人工评审核心标准

### 2.1 产品交互与领域一致性

- **插件设置入口**：用户设置统一在 Vsidian 自有设置页展示与修改，不复用 VSCode 设置中心；新增设置项须验证持久化、回显与实时生效。
- **操作与快捷键注册**：可绑定操作须在 `src/shared/keybindings.ts` 评估并登记入口、默认绑定与生效模式（写操作仅 Live 正文覆盖宿主），支持显式清空与恢复默认且清空不因重启恢复。
- **术语与文案避坑**：用户可见文案、菜单项与设置标签须符合 [CONTEXT.md](CONTEXT.md) 及 `docs/domain/` 中的「避免称……」约束（例如禁止将「复制块链接」「复制链接地址」「复制显示文字」泛称为「复制链接」）。
- **宿主版本与坐标语义**：`engines.vscode ^1.82.3` 与 `@types/vscode 1.82.0` 对齐；除静态 AST 拦截外，评审仍需确认新用 VSCode API 在 1.82.3 真实宿主可用，且跨端坐标经 `NewlineCoordinator` 正确往返。

### 2.2 呈现、视觉层断言与 UI 形态

- **视觉层断言（评审必查）**：呈现/样式/渲染类变更必须断言用户可见结果（可见性、对齐、计算色、墨迹等），不能只测 DOM 存在性或几何坐标；**涉及呈现的新特性至少有一条集成断言落在绘制层**（`view.state.paint` 探针）。
- **UI 元素形态契约**：新增或修改自绘 UI 元素必须对照 [docs/specs/ui-patterns.md](docs/specs/ui-patterns.md) 既有档位与主题变量实现，不私自发明圆角/阴影/层级档位；若扩大 `uiColorWhitelist.ts` 须单列理由。
- **大纲样式原则**：大纲结构装饰与正文标题同源引用 `--vsidian-heading-color-1..6`；条目固定字重 `400`，强调与透传白名单仅由显式行内标记触发（`OutlineSpanKind` / `SPAN_KIND_BY_NODE`）。

### 2.3 测试与失败归因纪律

- **行为变更 TDD**：可执行行为的新增或修复应附带验证预期行为的契约测试；涉及 webview 输入/光标变更合并前须跑 `npm run test:browser`。
- **禁止抖动掩盖**：严禁将偶发失败视作正常抖动仅靠重跑放行；遇失败须基于原始日志定位并修复根因，不得放宽断言或盲加 `sleep`。

## 3. 门禁、检查器与 CI 变更独立说明

若 PR 修改了以下任一门禁资产，**必须在 PR 描述中独立列出修改理由与保护效果**（与 CI Step Summary 变更暴露一致，完整机制见 [docs/specs/contract-gates.md](docs/specs/contract-gates.md)）：

- 样式契约：`scripts/checkStyleContract.mjs`、`scripts/styleContractCheck.mjs`、`test/style-contract/`
- API 契约：`scripts/checkAddonApiCompat.mjs`、`scripts/addonApiCompatCheck.mjs`、`scripts/genAddonApiRef.mjs`、`src/shared/addonApiCatalog.ts`、`test/addon-api/`、`docs/addons/`
- 文档与 CI/发布工作流：`scripts/checkDocsLinks.mjs`、`scripts/ciChanges.mjs`、`scripts/release.mjs`、`.github/workflows/ci.yml`、`.github/workflows/release.yml`
