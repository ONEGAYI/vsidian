# vsidian

VSCode 扩展：在 VSCode 中提供类 Obsidian 的 Markdown 编辑体验。

> 规格全集见 [docs/trees/specs.md](docs/trees/specs.md)（主入口 [docs/specs/mvp.md](docs/specs/mvp.md)）；术语与产品边界见 [CONTEXT.md](CONTEXT.md) 及 `docs/domain/`，架构决策见 `docs/adr/`；代码评审与编码标准见 [CODING_STANDARDS.md](CODING_STANDARDS.md)；人工验证清单见 [docs/specs/manual-verification.md](docs/specs/manual-verification.md)。

## 约定

### 实现期红线（完整评审口径见 [CODING_STANDARDS.md](CODING_STANDARDS.md)）
- **CI 处置与失败根因原则**：非契约纯文档提交（普通 `.md`/`.txt`）直推 `main`（`ci.yml` 自动跳过全量检查）；代码变更以全绿为准。**严禁将 CI 或本地测试的偶发失败视为正常抖动，严禁仅靠重跑（rerun）掩盖或放行**——凡遇失败须先读取原始日志/报告定位失败点，**优先查明根因并彻底修复根因**（区分产品缺陷与测试生命周期/竞态，按 TDD 补齐回归，禁放宽断言或堆盲目 `sleep`）；仅确证暂无法定因时按 [docs/agents/issue-tracker.md](docs/agents/issue-tracker.md) 登记 `#684` 跟踪。
- **产品一致性**：用户设置统一走 Vsidian 自有设置页（不复用 VSCode 设置中心）；所有用户可见文字与命令经 `src/shared/locales/` 与 `t()` 做 i18n（`package.nls.*.json` 由脚本生成）；可绑定操作登记于 `src/shared/keybindings.ts`；悬停提示唯一载体 `data-tooltip`（禁原生 `title`）。
- **呈现与视觉层断言**：涉及呈现的新特性至少一条集成断言落在绘制层（`view.state.paint` 探针），自绘 UI 遵循技能 **ui-patterns** 与 [docs/specs/ui-patterns.md](docs/specs/ui-patterns.md)。

### 领域发现与高风险门禁
- **按需查规格**：修改任一功能域前，先在 [docs/trees/specs.md](docs/trees/specs.md) 定位对应规格并阅读其实施落档节；探索代码前查阅 [CONTEXT.md](CONTEXT.md) 对应 `docs/domain/` 子文档与相关 ADR。
- **附加组件公开 API（1.1.0 已稳定）**：改发现/调用、公开 API、台账或门禁前必读 [ADR-0012](docs/adr/0012-vsidian-addons-distribution-api-governance.md) 与 [API 门禁规格](docs/specs/addons-api-gate.md)；事实源 `src/shared/addonApiCatalog.ts`，改后跑 `npm run gen:addonapi` / `check:addonapi` / `check:addoncompat`。
- **公开样式契约门禁**：样式变更遵循技能 **style-contract**（清单 `src/shared/styleContract.ts`）；改检查器、历史基线或门禁工作流前必读 [docs/specs/style-contract-gate.md](docs/specs/style-contract-gate.md)（先 `npm run check:stylecontract:baseline` 再 `npm run check:stylecontract`）。
- **原生 HTML 与文档样式**：改块级/行内 HTML、文档 `<style>` 作用域或资源归属前必读 [docs/specs/html-rendering.md](docs/specs/html-rendering.md)（事实源 `src/shared/htmlBlock.ts`、`htmlInline.ts`、`docStyle.ts`、`htmlResource.ts`）。

## 技术栈、构建与测试

- **架构硬约束**：TypeScript + CodeMirror 6（单包组合，**禁 `codemirror` 聚合包、`basicSetup` 与主编辑器 CM6 `history()`**，撤销归宿主 `WorkspaceEdit`）；`src/shared/` 零 `vscode`/DOM 运行时依赖；webview 全程 LF 坐标，宿主 `NewlineCoordinator` 负责双向转换（前两项与依赖锁版、禁原生 `title` 已由 `test/unit/architectureGuard.test.ts` 自动检查）。
- **构建与环境暗坑**：依赖锁精确版本（无 `^`）；`@types/node` 锁 22.x 但**宿主代码按 Node 18 API 面编码**；worktree 用 `node scripts/linkDeps.mjs <工作树>` 链接 `.deps` 缓存（**junction 在场禁 `npm ci/install`**）。
- **测试与报告**：命令清单见 `package.json`。
  - 涉及 webview 输入/光标变更，合并前必跑 `npm run test:browser`（三并发，报告在 `out/test/browser-runs/`）。
  - 集成测试按 `VSIDIAN_TEST_GROUP=core|sensitive` 与 `VSIDIAN_ITEST_SHARDS=4` 运行（规格见 [docs/specs/integration-test-groups.md](docs/specs/integration-test-groups.md)），失败优先读 `.vscode-test/` 或 CI artifact 报告。
  - 性能测量见 [docs/perf/2026-09-mvp-performance-summary.md](docs/perf/2026-09-mvp-performance-summary.md)（`node test/perf/runPerf.mjs`）。

## 流程入口

- **打包与发布**：见技能 **release**；包体红线在 `scripts/release.mjs`。
- **Issue 跟踪**：GitHub `ONEGAYI/vsidian`，约定见 [docs/agents/issue-tracker.md](docs/agents/issue-tracker.md)。

## 文件树（简版速览）

```
<!-- file-tree:tree:begin 由脚本渲染，禁止手改 -->
vsidian/
├── .agents/…            # agent 技能与本地配置
├── .github/…            # GitHub 平台配置
├── .vscode/…            # VSCode 工作区配置
├── AGENTS.md            # 项目级 agent 规则单一事实源
├── CHANGELOG-API.md     # 附加组件 API 变更日志
├── CHANGELOG-HISTORY.md # 归档的历史版本变更日志
├── CHANGELOG.md         # 面向用户的版本变更日志
├── CODING_STANDARDS.md  # 代码评审与编码标准
├── CONTEXT.md           # 领域总览与核心术语入口
├── docs/                # 项目文档根
│   ├── addons/…    # 附加组件开发者文档
│   ├── adr/…       # 架构决策记录
│   ├── agents/     # agent 操作约定
│   │   └── issue-tracker.md # GitHub Issues 操作约定
│   ├── design/…    # 设计文档（选择器映射等）
│   ├── domain/…    # 按领域拆分的术语与边界子文档
│   ├── features.md # README 功能与设置详解下沉页
│   ├── images/…    # 文档图片
│   ├── perf/…      # 性能实测数据与测量工具说明
│   ├── research/…  # 技术调研报告
│   ├── specs/…     # 产品规格
│   └── trees/      # 文件树子视图承载目录
│       ├── perf.md  # 性能实测归档视图
│       ├── specs.md # 产品与实施规格视图：全量展开
│       └── src.md   # 源码结构视图：三端全量展开
├── media/…              # 随扩展打包的静态资源
├── package.json         # 扩展清单与锁定依赖
├── README.md            # 项目门面说明
├── scripts/…            # 仓库工具脚本目录
├── src/                 # 扩展源码
│   ├── extension.ts  # 扩展激活入口
│   ├── host/…        # 宿主端实现
│   ├── pdfExecutor/… # PDF 本机执行端扩展
│   ├── shared/…      # 两端共享纯逻辑
│   └── webview/…     # webview 端实现
├── test/…               # 测试根
└── vendor/              # 外部引擎子模块
<!-- file-tree:tree:end -->
```

## 文件树标签词表

<!-- file-tree:tags:begin 由脚本渲染，禁止手改 -->
| 标签 | 说明 |
| --- | --- |
| `adr` | 架构决策记录 |
| `convention` | 流程与操作约定 |
| `meta` | 仓库级配置、规则与事实源文档 |
| `research` | 技术调研报告 |
| `spec` | 产品与实施规格 |
<!-- file-tree:tags:end -->
