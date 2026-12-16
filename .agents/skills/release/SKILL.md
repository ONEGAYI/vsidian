---
name: release
description: 在 vsidian 仓库准备或执行版本发布时使用：升版本与 CHANGELOG 段落校验、VSIX 打包、体积红线与包内容双重防线、图标约定、发版步骤、附加组件 API 变更日志（CHANGELOG-API.md）维护与 API 版本嗅探、CI 自动发布（v* 标签触发）、marketplace 发布配置与失败兜底、README 双语镜像。日常开发不涉及发版时不需要。
---

# 打包与发布

通用发布语言与常规约定另见用户全局 `suian-release` 技能。本技能聚焦 Vsidian 仓库特有的打包防线、双日志转正与发布流水线。

## 1. 体积红线与包内容双重防线

- **体积红线**：权威阈值定义在 `scripts/release.mjs` 的 `SIZE_LIMITS`（当前为解压总量警告 15.0 MiB / 上限 15.5 MiB、一般单文件警告 3 MB / 上限 4 MB、图标上限 100 KB）。调整阈值属用户裁决事项，必须基于实测包体数据获批后再修改，不凭空拍板。
- **双重防线**：`.vscodeignore` 过滤打包输入，`scripts/release.mjs` 的 `inspectVsixEntries` 校验最终 VSIX（`REQUIRED_ROOT` / `REQUIRED_EXTENSION` + `out/` 白名单 + `FORBIDDEN_PATTERNS` + 体积阈值）。
  - 新增运行时资产须同步放行 `.vscodeignore` 并在 `REQUIRED_EXTENSION` 登记；字体只打入 `.woff2`（`.woff`/`.ttf` 入包即失败）；`CHANGELOG-HISTORY.md` 与 `README.en.md` 均排除出包。
- **图标**：`media/vsidian-icon.png`（1254×1254）仅存仓库溯源不入包；打包图标使用 `media/vsidian-icon-256.png`（`package.json` `icon` 指向它）。

## 2. 发布流程（按序执行）

先执行 `npm run check:addonlifecycle`。命令只读核对实验入口、宿主与页面 SDK、正式 Release 和 VSIX 的[发行证据](../../../docs/specs/addon-api-lifecycle.md#首次盘点与复验)，无须打包。失败也保留 `out/test/addon-api-lifecycle-report.json`：先处理 `failures`，再按各入口的 `nextAction` 补登记或请维护者明确决定。候选台账、单独打标签或生成 VSIX 都不能作为首次随包证明。

`release:check`、`release` 与标签 CI 都在 `scripts/release.mjs` 中固定本轮 UTC 日期，在一次检查中复验 API 基线、参考新鲜度、兼容性、逐对象移除期限和实验复核。发布脚本将兼容明细写入 `out/test/addon-api-compat-report.json`，与生命周期报告一并归档；基线不可信时止于该项。只有 `releaseAllowed: true` 才能进入打包；`--allow-dirty` 只跳过工作树检查。失败时按[排障顺序](../../../docs/addons/developer-guide.md#发布检查失败怎么排查)区分登记错误、契约失败和实验待办。

查询和发布检查需要从 `v1.22.2` 起的完整 Git 历史。新实验入口以首次升版提交的宿主表锁定 `firstShipmentTarget`；首发成功后按[首发证据口径](../../../docs/specs/addon-api-lifecycle.md#首次盘点与复验)补齐回执和 `firstShipment`，漏记会阻止后续版本。首发、转正或退役上传失败都应重试同一候选，不登记已发行。

首次随本体发行满 14 天或已到明示延期日，未决就暂停新发版（含补丁），请维护者逐项决定。不要自动延长日期、替维护者选项或用历史评估日放行。转正或退役只在[正式发行核实](../../../docs/specs/addon-api-lifecycle.md#54-交付判定与回执登记g03-864)后追加回执。

1. **CHANGELOG 用户可见性自查**：检查 `CHANGELOG.md` 的 `## Unreleased - 开发中` 段，删除内部过程注记（验收反馈/裁决记录）、内部实现机制和代码称谓（宿主/管线/链路等），只保留用户可感知的行为、量化边界、上游编号与副作用提示。`scripts/release.mjs` 会自动扫描内部术语线索并打印提醒（不阻断，供人工裁决）。
2. **API 变更日志与版本嗅探（`CHANGELOG-API.md`）**：
   - 对照上一 tag 核对调用者可见的 API 变更（`git diff <tag>..HEAD -- src/shared/addonApiCatalog.ts src/host/addons/`）并记入 `CHANGELOG-API.md` 的 `## Unreleased` 段。
   - **本体发布即 API 发行点**：若 `CHANGELOG-API.md` 的 `## Unreleased` 非空，必须同笔为 API 升版并转正（`scripts/release.mjs` 会拦截未转正的非空 `Unreleased`）；为空则本次只发本体。
   - API 升版清单（并入发布提交）：
     - `CHANGELOG-API.md`：`## Unreleased` 转正为 `## <API 版本> - <日期>`，顶部重建空 `## Unreleased`。
     - `src/shared/addonApiCatalog.ts`：向 `ADDON_API_RELEASES` 追加本次版本。**含实验接口转正时**，发布提交与标签必须使用 `status: 'candidate'`，不填 `releasedAt`、`removalPolicy`。若转正版首次公告 5 天规则，保留 `CHANGELOG-API.md` 中「稳定 API 移除规则」公告全文，作为该 API 版本段的首条；核销时会同时复验候选锚点与正式标签，不能事后补写。日志标题日期不是实际交付时间。普通发行沿用追加 `released` 的流程，不回写已发行历史。
     - `src/shared/addonIdentity.ts`：同步更新 `ADDON_API_VERSION` 与对应单测常量（`test/unit/addonIdentity.test.ts`）。
     - **先提交发布提交再重锚基线**：升 `ADDON_API_VERSION` 会触发字节冻结检查，提交发布 commit 后运行 `node scripts/checkAddonApiCompat.mjs --emit-baseline --anchor <发布提交 sha>` 并另笔提交基线文件，最终 `v<版本>` 标签打在基线提交上。
3. **转正主日志与归档**：
   - 升 `package.json` `version`，将 `CHANGELOG.md` 的 `## Unreleased - 开发中` 转正为 `## <版本> - <日期>`，并**同笔在顶部重建空的 `## Unreleased - 开发中`**（`scripts/release.mjs` 强制检查该段存在）。
   - 运行 `npm run changelog:archive`（按「最近 10 版 / 近 30 天 / 最近 2 个次版本」自动迁移较早版本段到 `CHANGELOG-HISTORY.md`）。已发布版本段一经打 tag 即不可改动（`changelog-section-mutated` 联合校验两文件）。
4. **重新生成派生文档与全量检查**：
   - **必须在版本段落定后**运行 `npm run compile`（驱动 `gen:nls`、`gen:styleguide`、`gen:addonapi` 与构建，避免样式指南版本戳过时）。
   - 本地运行 `npm run release:check`（自动串联样式契约基线与全检、API 契约基线/新鲜度/全检、CHANGELOG 归档与头部/API 未转正校验、VSIX 打包与内容/体积检查）。
5. **打标发布与 CI 跟踪**：
   - 提交全部产物后 `git tag v<版本>` 并推送；推送后跟踪本次 CI 与 `.github/workflows/release.yml` 运行至全绿。
6. **转正版本核销**：上传失败重试同一标签。成功后核实 GitHub 正式 Release 与上传的 VSIX，按[回执登记](../../../docs/specs/addon-api-lifecycle.md#54-交付判定与回执登记g03-864)追加证据，同笔将对应 `candidate` 改为 `released`，填 `publishedAt` 的 UTC 日。跨日也只用实际日期。若本版首次公告 5 天规则，此时才登记 `removalPolicy: '5-days'`。先运行 `npm run gen:addonapi`、`npm run check:addonlifecycle` 对候选基线核实交付；通过后提交落账，按第 2 步以落账提交重锚并复验。不得修改原标签。

## 3. CI 自动发布与 Marketplace 兜底

- `.github/workflows/release.yml` 由 `v*` 标签触发：`release` job 先跑样式契约链与附加组件 API 契约链，全过后再执行 `npm run release` 创建 GitHub Release 并附带 VSIX；`marketplace` job 在仓库变量 `MARKETPLACE_PUBLISH=true` 时，通过 Trusted Publishing（OIDC，环境 `marketplace`）下载同一份 Release VSIX 发布至 Marketplace。
- **Marketplace 失败兜底**：优先从 `main` 手动触发 workflow dispatch 走 OIDC 补发同一 Release VSIX（不重推标签或重建包）；若 workflow dispatch 不可用，可本地 `gh release download <tag> --pattern '*.vsix'` 后用 `npx @vscode/vsce publish --no-dependencies --packagePath <vsix>` 补发。

## 4. README 双语镜像

`README.md`（中文，Marketplace 渲染此文件）与 `README.en.md` 互为镜像，文首须以**绝对 GitHub URL** 互指且一级章节数量一致（由 `test/unit/readmeMirror.test.ts` 自动检查）；功能与用法变更须双语同步维护。
