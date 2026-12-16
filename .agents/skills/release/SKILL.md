---
name: release
description: 在 vsidian 仓库准备或执行版本发布时使用：升版本与 CHANGELOG 段落校验、VSIX 打包、体积红线与包内容双重防线、图标约定、发版步骤、附加组件 API 变更日志（CHANGELOG-API.md）维护与 API 版本嗅探、CI 自动发布（v* 标签触发）、marketplace 发布配置与失败兜底、README 双语镜像。日常开发不涉及发版时不需要。
---

# 打包与发布

（本技能 2026-09-27 自 AGENTS.md「打包与发布」节迁入，AGENTS.md 留触发指针；内容未改。通用发布规范（提交、CHANGELOG 语言等）另见用户全局 `suian-release` 技能与工程根 AGENTS.md。）

## 体积红线

VSIX 解压总量警告 15.0 MiB / 上限 15.5 MiB（#85 代码块高亮后基线约 4.45 MB 时首次上调；v0.5.0 后基线约 5.44 MB，两条线各上调 1 MB；v0.8.0 批次（查找引擎、悬停预览、文档嵌入与中文分词）后基线约 6.54 MB，各上调 2 MB；#337 PDF 引擎随包（pdfjs-dist 双产物 + cmaps/字体/wasm/icc 资产）后基线约 10.8 MB，2026-10-04 用户裁决上调至警告 11.0/上限 11.5 MB；#338 页池合入后基线约 11.47 MB，同日二次裁决各再上调 2 MB 至 13.0/13.5 MB；Codex 流程图增加本地 ELK 分块后实测总量约 13.80 MiB，2026-10-13 用户授权两条总量线各上调 1.5 MiB 至 14.5/15.0 MiB，单文件红线保持；T08 #535 内核 Codex 退役删除 ELK 分块后实测总量 12,916 KB ≈ 12.62 MiB（413 文件，2026-10-17），依据 #535 验收口径（依据实测重估）两条总量线各下调 1.0 MiB 至 13.5/14.0 MiB——下调无先例，属用户裁决面，以提案值生效；PDF 导出批次（#618–#628）新增导出模态与导出页四产物约 3.26 MiB 后实测主包 15,720 KB ≈ 15.35 MiB，2026-10-22 用户裁决两条总量线各上调 2.0 MiB 至 15.5/16.0 MiB；v1.4.0 发布轮实测 15,799 KB ≈ 15.43 MiB 距警告线仅约 73 KB，2026-10-23 用户裁决再各上调 1.0 MiB 至警告 16.5/上限 17.0 MiB；v1.15.0 后包体瘦身批次实测解压总量 14,051 KB ≈ 13.72 MiB，2026-12-04 用户裁决回调至现值警告 15.0/上限 15.5 MiB，单文件与图标线不动），一般单文件警告 3 MB / 上限 4 MB，图标上限 100 KB（256×256）。阈值定义在 `scripts/release.mjs` 的 `SIZE_LIMITS`；修改阈值视同变更本约定，需同步本技能（v0.10.0 发布时实证技能数字落后两次裁决，此处即回填；v1.4.0 发布轮再次实证落后 #618–#628 批次一次裁决，同法回填）。#60 起基线含 mermaid 独立产物 `out/webview/mermaid.js`（T08 ELK 剥离后缩为约 25 KB 的按需加载壳，渲染主体移入 mermaid-chunks 分块、最大 chunk 约 443 KB）；单文件线现锚定最大单项 extension.js / 共享 chunk（约 1.7–1.8 MB），不触发单文件警告——其增长由总量线约束，属已接受取舍。

## 双重防线

`.vscodeignore` 挡打包输入，`scripts/release.mjs` 的 `inspectVsixEntries` 检查最终产物（必需清单 + `out/` 白名单 + 禁止模式 + 体积阈值），每次发布前必跑（`npm run release:check`，或随 `npm run release` / CI 自动执行）。新增运行时资产时两处同步维护：`.vscodeignore` 放行 + `REQUIRED_EXTENSION` 登记；漏登记（缺失）与 out/ 未登记产物（多余，如调试遗留）都会被发布检查拦下（`.github/` 混入包内即此类事故，实测发生过）。`CHANGELOG-HISTORY.md` 仅面向仓库与 GitHub 查阅，在 `.vscodeignore` 显式排除并由 `FORBIDDEN_PATTERNS` 硬拦截出包。字体只随包 woff2（chrome118 目标足够），`.woff`/`.ttf` 混入即硬错误——它是字体裁剪失效的信号。

## 图标

`media/vsidian-icon.png` 为原图（1254×1254），仅存仓库溯源、**不进 VSIX**；打包用 `media/vsidian-icon-256.png`（package.json `icon` 指向它）。替换图标时重新生成 256 版（PIL LANCZOS + optimize 即可），保持两文件同名关系。

## 发布流程

`CHANGELOG.md` 最新 `## <版本> - <日期>` 段落必须与 package.json `version` 一致（`scripts/release.mjs` 强校验，并以该段落作为 GitHub Release 说明；顶部常驻的 `## Unreleased` 段被提取跳过，可与版本段共存）。发版步骤：先按「CHANGELOG 用户可见性自查」过完 Unreleased 段自查，并按「API 变更日志与版本嗅探」记录 API 账与嗅探升版结论 → 升 `version` + **Unreleased 段转正**为 `## <版本> - <日期>`，并**同笔在顶部重建空的 `## Unreleased - 开发中` 段**（发布后批次条目自断有段可记——v0.5.0 后无人重建，四个批次把条目回填进已定案的 0.5.0 段，靠 0.6.0 手工迁回）→ **运行 `npm run changelog:archive`**（将超出「最近 10 版 / 近 30 天 / 最近 2 个次版本」阈值的历史版本段落原文及对应变更链接幂等迁移至仓库根 `CHANGELOG-HISTORY.md`，主 `CHANGELOG.md` 末尾保留指向 GitHub 完整 `CHANGELOG-HISTORY.md` 的绝对 URL 入口；`npm run changelog:archive:check` 与 `scripts/release.mjs` 发版前会自动检查归档状态、重复与顺序，未归档或失序即拦截）→ **重跑 `npm run gen:styleguide`**（三份指南产物内嵌版本戳与 `generatedAt` 随版本段变化，须在版本段落定后跑——v0.5.0 实证漏跑 tag 推送失败；v0.6.0 实证转正前跑产出 fallback 日期，同样被 guide-consistency 拦）→ 连同指南产物与归档变更提交 → `npm run release:check` 本地过检查（含与 CI 发布链相同的契约复验链）→ `git tag v<版本>` → `npm run release`（或推 tag 由 CI 执行）。已发布版本段落随 tag 定案不得回填删改：契约检查器 `changelog-section-mutated` 联合校验 `CHANGELOG.md` 与 `CHANGELOG-HISTORY.md`，以 tag 时点快照比对段落正文（排版与折行差异豁免，条目增删必拦；搬迁进归档文件后修改同样拦截），本地与 CI 同拦。发布提交直推 main 会 bypass 远端必需状态检查——推送后跟踪该次 CI 运行至全绿再离手（失败先 `gh run rerun <id> --failed` 判别间歇性，非间歇失败需修复并重新评估 tag 指向）。

## CHANGELOG 用户可见性自查

发版转正前对 `## Unreleased` 段逐条自查，条目只写用户能看到的东西（v0.10.0 预备轮实证一次清出 30 处，归为三类）：

- **内部过程注记**：来源与决策记录，如「验收反馈」「用户裁决」「裁决日期」——用户语境无意义，删
- **实现机制**：怎么做到的，如「走 CONNECT 隧道」「别名表归一」「同一关闭链路」「先估计后校正」——改为用户可感知的行为，或删
- **内部称谓**：代码侧词汇，如「扩展宿主」「管线」「链路」「iframe 最小能力」——换成用户词：扩展、呈现行为一致、网页视图

判断标准是用户拿这条日志能做什么：删「怎么做到的」，留可感知的行为与现象，以及用户用得上的信息——量化边界（超时 8 秒／2 MiB）、日志失败归因（DNS／TLS）、上游缺口编号（vscode#289785）、副作用告知（剪贴板占用）。已定案版本段的同类问题不回填（tag 快照拦截），自查只在 Unreleased 段进行。完成判据：三类逐条过完，再以关键词扫描收尾（宿主／管线／链路／验收／裁决／归一／识别表等仓内高频词），命中逐条人工裁决——词表是线索，不是禁词表。

## API 变更日志与版本嗅探

先执行 `npm run check:addonlifecycle`。命令只读核对实验入口、宿主与页面 SDK、正式 Release 和 VSIX 的[发行证据](../../../docs/specs/addon-api-lifecycle.md#首次盘点与复验)，无须打包。失败也保留 `out/test/addon-api-lifecycle-report.json`：先处理 `failures`，再按各入口的 `nextAction` 补登记或请维护者明确决定。候选台账、单独打标签或生成 VSIX 都不能作为首次随包证明。

`release:check`、`release` 与标签 CI 都在 `scripts/release.mjs` 中固定本轮 UTC 日期，复验 API 基线、兼容性、逐对象移除期限和实验复核。只有 `releaseAllowed: true` 才能进入打包；`--allow-dirty` 只跳过工作树检查。失败时按[排障顺序](../../../docs/addons/developer-guide.md#发布检查失败怎么排查)区分登记错误、契约失败和实验待办。

查询和发布检查需要从 `v1.22.2` 起的完整 Git 历史。新实验入口以首次升版提交的宿主表锁定 `firstShipmentTarget`；首发成功后按[首发证据口径](../../../docs/specs/addon-api-lifecycle.md#首次盘点与复验)补齐回执和 `firstShipment`，漏记会阻止后续版本。首发、转正或退役上传失败都应重试同一候选，不登记已发行。

首次随本体发行满 14 天或已到明示延期日，未决就暂停新发版（含补丁），请维护者逐项决定。不要自动延长日期、替维护者选项或用历史评估日放行。转正或退役只在[正式发行核实](../../../docs/specs/addon-api-lifecycle.md#54-交付判定与回执登记g03-864)后追加回执。

附加组件公开 API 有独立于本体的变更日志 `CHANGELOG-API.md`（仓库根目录），记录口径是**调用者可见的行为变更**（新能力面、语义与参数修订、拒绝原因、预算与兼容边界）；内部实现（模块拆分、性能手段、测试与文档调整）不记。**本体发布即 API 发行点**——API 随 VSIX 分发，发布时 Unreleased 段非空即随发版升版（2026-10-16 用户确立）。每次发版准备与 `CHANGELOG.md` 的 Unreleased 自查同轮做三件事：

1. **记 API 账**：对照上一 tag 盘点本周期 API 面增删改（`git diff <tag>..HEAD -- src/shared/addonApiCatalog.ts src/host/addons/`，配合清单条目的 `introduced` 字段），调用者可见的变更记入 `CHANGELOG-API.md` 的 `## Unreleased` 段；纯内部实现、测试与文档调整不记。追加能力组时同步更新发行台账（`ADDON_API_RELEASES`）相应版本的 summary，保持面描述与实际一致。
2. **嗅探升版**：Unreleased 段非空（本周期有调用者可见的 API 变更）→ 本体发版时 API 同笔升版，幅度按变更性质（新增与兼容性修订 = 次版本 +1；破坏性变更 = 主版本，并按移除规则双门槛评估）。Unreleased 段为空 → 本周期无 API 版本动作，只发本体。
3. **与本体 CHANGELOG 分工**：本体 `CHANGELOG.md` 只保留用户可感知的简条目（装了组件能多做什么）；语义、预算、拒绝原因等 API 细节写 `CHANGELOG-API.md`。`docs/features.md` 附加组件一节对 API 变更统一引用该日志，不重复展开细节。

**升版转正清单**（并入发布提交，逐项执行）：

- `CHANGELOG-API.md`：Unreleased 段转正为 `## <API 版本> - <日期>`（日期 = 本体发布日），顶部重建空 Unreleased 段；候选期存量面（`## 1.0.0 - 候选面` 段）在**首次**发行时并入首个发行版本段。
- 发行台账（`src/shared/addonApiCatalog.ts` 的 `ADDON_API_RELEASES`）：**追加**新版本记录（status=released、releasedAt、summary；experimental 留空数组——实验入口跨版本唯一锚定，既有清单保留在原记录，参考文档按全台账合并呈现）。不改写任何历史记录——改已登记记录触发 `release-history-mutated`。
- 宿主版本常量：`src/shared/addonIdentity.ts` 的 `ADDON_API_VERSION` 同笔升到同一版本（台账超前宿主即 `ledger-ahead-of-host` 失败）；三处落账绊线同步更新——`test/unit/addonIdentity.test.ts` 钉住常量值、`test/unit/addonApiRefGen.test.ts` 台账诚实性断言（全部候选 → 已发行必有日期）与 `test/integration/suite/cases.ts` #350 导出 apiVersion 断言（v1.1.0 实证：前两处单测拦下，第三处集成用例在 CI 集成分片才暴露，集成钉值须改为从常量派生避免再漂移）。
- **基线重锚（升版必做）**：`ADDON_API_VERSION` 的声明文本被基线钉为签名，升号必然触发 `signature-declaration-changed`——先提交携带新声明的发布提交，再 `node scripts/checkAddonApiCompat.mjs --emit-baseline --anchor <发布提交 sha>` 并随后笔提交基线文件（锚点必须指向已包含新声明的提交，verify 从 git 对象复验）；tag 打在基线提交上。重锚理由随提交说明（v1.1.0 实证）。不改宿主版本常量与签名的变更（纯台账 summary、CHANGELOG-API 条目）才免重锚。
- 重新生成与门禁：`npm run compile`（含 genNls/genStyleGuide/genAddonApiRef——styleguide 版本戳须在版本段落定后生成）→ `npm run check:addonapi`、`node scripts/checkAddonApiCompat.mjs`、`npm run test:unit`、`npm run release:check` 全绿才推送。
- 文档口径翻转：`docs/features.md` 开发者资源、`docs/addons/developer-guide.md` §7、README 双语「开发者 API」行、AGENTS.md 附加组件 API 条目中「1.0.0 候选阶段／尚未对外发行、暂无兼容承诺」的表述，改为已发行版本与兼容承诺口径。

## CI 自动发布

标签任务在 API 检查成功或失败后均保存 `addon-api-lifecycle-release-a<attempt>` 报告。已有 Release 的 Marketplace 补发只下载原 VSIX，不重新判定、打包或补写 API 历史。

`.github/workflows/release.yml` 由 `v*` 标签触发。`release` job 在 `npm run release` 前先跑契约复验链（`check:stylecontract:baseline` + `check:stylecontract`，#135：30 天期限/发布跨度/兼容性复验，失败即不打包不产出 Release），随后跑 `npm run release`（检查失败即中止，不产出 Release）；`marketplace` job 从 Release 下载同一 VSIX 发布到 Marketplace（上市场的与 Release 附带的是同一份字节），凭据使用 Marketplace Trusted Publishing：为发布者 ONEGAYI 配置仓库 `ONEGAYI/vsidian`、工作流 `release.yml`、环境 `marketplace`；GitHub 同名环境分别放行 `main` 分支与 `v*` 标签。设置仓库 variable `MARKETPLACE_PUBLISH=true` 才允许发布到市场；开关关闭时只产出 GitHub Release。首次实际发布成功前保留旧 PAT，不需把 PAT 交给工作流。

## marketplace 失败的兜底

v0.1.0 首发实测两坑——job 级 `if` 隐式 `success() &&` 前缀会跳过 dispatch 场景（已用 `!cancelled()` 豁免）；给已注册 workflow 新增触发器后平台注册实体可能滞留旧解析（dispatch 持续 422，对文件做字节变更推送也未能刷新）。**已验证的补发路径**：本地 `gh release download <tag> --pattern '*.vsix'` 下载同一 VSIX 后 `npx @vscode/vsce publish --no-dependencies --packagePath <vsix>`（依赖本地 `vsce login onegayi` 凭证）；dispatch 从 `main` 启动 OIDC 补发，沿用 GitHub Release 内的 VSIX，不重推标签或重建包；历史本地 PAT 补发不作为迁移后的长期路径。

## README 双语

`README.md`（中文，Marketplace 渲染这份）与 `README.en.md` 互为镜像，文首以**绝对 URL** 互指（相对链接在 Marketplace 页面会失效）。功能与用法变更两边同步维护；`README.en.md` 不进 VSIX（`.vscodeignore` 排除）。
