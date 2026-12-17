# vsidian

VSCode 扩展：在 VSCode 中提供类 Obsidian 的 Markdown 编辑体验。

> 规格目录见 [docs/trees/specs.md](docs/trees/specs.md)（主入口 [docs/specs/mvp.md](docs/specs/mvp.md)）；领域术语见 [CONTEXT.md](CONTEXT.md) 与 `docs/domain/`；外部平台实测边界见 [docs/platform-notes.md](docs/platform-notes.md)；代码评审标准见 [CODING_STANDARDS.md](CODING_STANDARDS.md)；人工验证清单见 [docs/specs/manual-verification.md](docs/specs/manual-verification.md)。

## 实现期红线

- **CI 与失败根因纪律**：非契约纯文档提交直推 `main` 时 CI 仅跑轻量 `docs-guard`；代码变更以全绿为准。**严禁将偶发失败视作正常抖动，严禁仅靠重跑放行**——必须读原始日志查明并修复根因（按 TDD 补回归，禁放宽断言或盲加 `sleep`）；确证暂无法定因时按 [docs/agents/issue-tracker.md](docs/agents/issue-tracker.md) 登记 `#684`。
- **产品与视觉一致性**：用户设置统一走 Vsidian 自有设置页（不复用 VSCode 设置中心）；可绑定操作登记于 `src/shared/keybindings.ts`；涉及呈现的新特性至少一条集成断言落绘制层（`view.state.paint`）；自绘 UI 遵循技能 **ui-patterns** 与 [docs/specs/ui-patterns.md](docs/specs/ui-patterns.md)。
- **高风险领域必读**：
  - 附加组件公开 API（事实源 `src/shared/addonApiCatalog.ts`）：先读 [ADR-0012](docs/adr/0012-vsidian-addons-distribution-api-governance.md) 与 [docs/specs/contract-gates.md](docs/specs/contract-gates.md)，改后跑 `npm run gen:addonapi` / `check:addonapi` / `check:addoncompat`。
  - 公开样式契约（事实源 `src/shared/styleContract.ts`）：遵循技能 **style-contract** 与 [docs/specs/contract-gates.md](docs/specs/contract-gates.md)（先 `check:stylecontract:baseline` 再 `check:stylecontract`）。
  - 原生 HTML 与文档 `<style>`：改前必读 [docs/specs/html-rendering.md](docs/specs/html-rendering.md)。

## 架构、环境与自动化守卫

- **自动化守卫覆盖**（已接入 `npm run test:unit` / `check:docs` / `release:check` / CI，详情见 [CODING_STANDARDS.md](CODING_STANDARDS.md)）：
  - `test/unit/architectureGuard.test.ts`：CM6 单包组合禁聚合包与主编辑器 `history()`、`src/shared/` 零 `vscode`/DOM 依赖、宿主按 Node 18 API 面编码、webview 全程 LF 坐标、依赖精确锁版、禁原生 `title` 悬停提示。
  - `test/unit/i18nNoHardcodedCjk.test.ts` & `nlsManifest.test.ts`：双语 i18n 与 `package.nls.*.json` 生成一致性。
  - `test/unit/uiTokensGuard.test.ts`：防 `src/webview/*.css` 新增原始硬编码色值。
  - `npm run check:docs` / `check:tree` / `test/unit/readmeMirror.test.ts`：文档相对链接、`file-tree` 严格同步、双语 README 绝对 URL 镜像。
- **Worktree 依赖缓存**：新建工作树用 `node scripts/linkDeps.mjs <工作树>` 链接 `.deps` 缓存，**junction 在场严禁运行 `npm ci` / `npm install`**。
- **测试与发布入口**：命令全表见 `package.json`。涉及 webview 输入/光标变更合并前必跑 `npm run test:browser`；集成测试分组与分片见 [docs/specs/integration-test-groups.md](docs/specs/integration-test-groups.md)；性能测量见 [docs/perf/2026-09-mvp-performance-summary.md](docs/perf/2026-09-mvp-performance-summary.md)；发版遵循技能 **release**。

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
│   ├── addons/…          # 附加组件开发者文档
│   ├── adr/…             # 架构决策记录
│   ├── agents/           # agent 操作约定
│   │   └── issue-tracker.md # GitHub Issues 操作约定
│   ├── domain/…          # 按领域拆分的术语与边界子文档
│   ├── features.md       # README 功能与设置详解下沉页
│   ├── images/…          # 文档图片
│   ├── perf/…            # 性能实测数据与测量工具说明
│   ├── platform-notes.md # 外部平台与上游实测边界备忘
│   ├── specs/…           # 产品规格
│   └── trees/            # 文件树子视图承载目录
│       ├── specs.md # 产品与实施规格视图：全量展开
│       └── src.md   # 源码结构视图：三端全量展开
├── media/…              # 随扩展打包的静态资源
├── package.json         # 扩展清单与锁定依赖
├── README.md            # 项目门面说明
├── scripts/…            # 仓库工具脚本目录
├── skills/…             # 官方 Agent Skills 目录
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
