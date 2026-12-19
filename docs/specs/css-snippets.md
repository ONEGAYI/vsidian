# 规格：CSS 片段、公开样式契约与样式参考双语化

本规格合并原 `css-snippets` 与 `style-reference-i18n` 的现行核心行为契约（架构决策见 [ADR-0004](../adr/0004-stable-styling-contract.md)、[ADR-0007](../adr/0007-css-snippet-env-isolation.md)，修改流程见 `.agents/skills/style-contract/SKILL.md`，门禁架构见 [contract-gates.md](contract-gates.md)）。

---

## 1. CSS 片段加载、配置与环境隔离

- **目录与隔离**：用户在独立设置页「外观 → CSS 片段 → 片段管理」配置片段目录（支持相对工作区路径或绝对路径），各项目共用配置；本地与 Remote SSH 依托 `globalState` 宿主亲和独立存放各环境目录与启停列表，不跨环境串用。
- **作用范围**：作用于编辑器 webview（正文、大纲、代码块按钮、浮层与弹窗等）；**独立设置页不应用用户片段**，确保错误样式不会锁死设置与恢复入口。
- **逐项控制与故障恢复**：
  - 扫描目录顶层 `.css` 文件，支持逐项开关、拖拽/按钮调整加载顺序、刷新重载，以及命令面板「暂停全部 CSS 片段 / 恢复 CSS 片段」。
  - 读取或导入错误提供可观测状态反馈；单文件临时读取失败保留上次样式并提示，语法错误按浏览器原生忽略，不因单个损坏片段导致整页失效。
- **资源与依赖热更新**：支持片段目录内相对路径图片、字体与 `@import` 本地 CSS（自动监听被导入文件变更触发热更新），以及 HTTPS 字体与 HTTPS CSS 导入；不提供在线资源离线下载管理。

---

## 2. 公开样式契约单一事实源与生成链

- **单一事实源**：`src/shared/styleContract.ts`（`STYLE_CONTRACT_ENTRIES`）记录全部公开选择器、CSS 变量与已知限制（稳定 `id`、域 `content`/`chrome`、类目、目标、用途、适用视图、状态、DOM 关系、示例、Obsidian 对应与支持等级 `direct`/`semantic`/`native`/`none`、验证定位及生命周期字段）。
- **实现同源表**：Obsidian 原名 DOM/变量别名桥在 `src/shared/obsidianAlias.ts`，界面域探针表在 `src/shared/chromeContract.ts`（避免把文档文案打进主编辑器 bundle）。
- **自动生成产物**（`npm run gen:styleguide`，`compile:build` 前置，由 `test/unit/styleGuideGen.test.ts` `--check` 钉住）：
  - `media/style-reference/style-reference.json`（中文基准 + 设置页「导出 JSON」与离线阅读数据源，随 VSIX 分发）
  - `media/style-reference/style-reference-en.json`（英文按需覆盖数据，随 VSIX 分发）
  - `src/webview/styleGuideData.ts`（设置页轻量索引模块）
  - `media/style-reference/style-reference.html`（仓库留存离线 HTML 指南，不随 VSIX 分发）

---

## 3. 样式参考双语化契约

- **英文平行覆盖**：中文基准保留于 `src/shared/styleContract.ts`，英文覆盖独立维护于 `src/shared/styleContractEn.ts`（按条目 `id` 索引字段级覆盖，无覆盖时回退中文基准，仅按需加载进设置页，零增加主编辑器 bundle 体积）。
- **字段分级**：
  - **双语维护**：`purpose`、`states`、`obsidian.counterpart`、`dom`、`deprecated`、`removed`。
  - **保持单语不译**：`id`、`target`、`example`、`aliasTargets`、`views`、`introduced`、`verification`（代码/标识符/测试定位，保持可检索性）。
- **契约测试**：`test/unit/styleContractEn.test.ts` 钉住英文覆盖 `id` 集与中文条目一致、字段形态完整且非空；`styleContract.ts` 与 `styleGuideData.ts` 在 `test/unit/i18nScan.ts` 中登记为合法中文文档数据源豁免。
