# 契约门禁规格：历史样式契约与附加组件公开 API

Vsidian 对外暴露两套高风险公开契约——**编辑器公开样式契约**（CSS 选择器、变量与 DOM 锚点）与**附加组件公开 API 契约**（类型声明、语义清单与发行台账）。两者采用同构的分层门禁架构：**先从不可变 Git 历史锚点证明基线可信，再信任基于该基线的兼容检查结果**。

- 公开样式契约维护 SOP 见 [.agents/skills/style-contract/SKILL.md](../../.agents/skills/style-contract/SKILL.md)，设计决策见 [ADR-0004](../adr/0004-stable-styling-contract.md)。
- 附加组件公开 API 治理原则见 [ADR-0012](../adr/0012-vsidian-addons-distribution-api-governance.md)，开发者说明见 [developer-guide.md](../addons/developer-guide.md) 与 [api-reference.md](../addons/api-reference.md)。

## 1. 两套门禁架构对照

| 维度 | 样式契约门禁（`style-contract`） | 附加组件 API 门禁（`addon-api-contract`） |
| --- | --- | --- |
| 单一事实源 | `src/shared/styleContract.ts`、`src/shared/obsidianAlias.ts` | `src/shared/addonApiCatalog.ts` + 对应共享签名声明模块 |
| 独立历史基线 | `test/style-contract/baseline-v0.4.0.json` | `test/addon-api/baseline-bootstrap-1.json` |
| 历史 Git 锚点 | `v0.4.0`（`75c3df7`）映射表 + 结构化锚点 `STRUCTURED_BASELINE_ANCHOR`（`70c19495`） | `baseline-bootstrap-1.json` 的 `meta.anchor`（bootstrap 提交锚点或 release tag） |
| 纯逻辑 / CLI | `scripts/styleContractCheck.mjs` / `scripts/checkStyleContract.mjs` | `scripts/addonApiCompatCheck.mjs` / `scripts/checkAddonApiCompat.mjs` |
| 生成器与新鲜度 | `npm run gen:styleguide`（`scripts/genStyleGuide.mjs`） | `npm run gen:addonapi` / `npm run check:addonapi`（`scripts/genAddonApiRef.mjs`） |
| 基线复验命令 | `npm run check:stylecontract:baseline` | `npm run check:addonapi:baseline` |
| 全量检查命令 | `npm run check:stylecontract`（8 项） | `npm run check:addoncompat`（11 项） |
| 契约单测与演示 | `test/style-contract/checkStyleContract.test.mjs`、`scripts/demoStyleContractGate.mjs` | `test/addon-api/checkAddonApiCompat.test.mjs`、`scripts/demoAddonApiGate.mjs` |
| CI 报告 Artifact | `style-contract-report`（`out/test/style-contract-report.json`） | `addon-api-contract-report-a<attempt>`（`out/test/addon-api-compat-report.json`） |
| 发布工作流复验 | `release.yml` 与 `npm run release:check` 均已串联 | `release.yml` 与 `npm run release:check` 均已串联 |

## 2. 样式契约门禁细则

### 2.1 双 Git 锚点与八项检查

1. **双锚点基线复验（`--verify-baseline`）**：
   - 从 `v0.4.0`（`75c3df7`）Git 对象重新解析历史选择器映射表，核对基线行集零删改。
   - 从固定结构化锚点 `STRUCTURED_BASELINE_ANCHOR`（`70c19495bcf8f3522ed0aa42059a7df08fbae0e4`）核对 `sourceRows`、`entries`、`legacySnippetCases`、`guardManifest`、`lifecycleExemptions`、`entryComparisonExemptions` 与 `meta` 核心字段；仅发布记录 `releases` 与 `meta.provenance` 允许按发布流程追加。确需修订受保护字段时须保留旧锚点与失败证据，显式更新 `STRUCTURED_BASELINE_ANCHOR` 并独立评审。
2. **全量检查（`npm run check:stylecontract`）**：覆盖历史基线条目存在性与选择器兼容性、生成指南新鲜度、弃用期限（正式发布满 30 天且跨越 ≥ 2 个次版本）、保护清单 `guardManifest` 与发布史三源交叉校验。
3. **CHANGELOG 双文件联合校验**：`scripts/styleContractCheck.mjs` 将 `CHANGELOG.md` 与归档文件 `CHANGELOG-HISTORY.md`（由 `scripts/archiveChangelog.mjs` 维护）联合视为同一逻辑发布史。任一固化版本缺失报 `changelog-release-missing`，日期不符报 `changelog-date-mismatch`，双文件或单文件重复版本报 `changelog-duplicate-version`，对比对应 Git tag 非空白字符流改动任一字符仍报 `changelog-section-mutated`。

## 3. 附加组件 API 门禁细则

### 3.1 可信基线与签名完整性

- **两条基线路径**：
  - `bootstrap` 模式（当前生效）：`meta.anchor` 指向已提交的可达 Git commit，复验时从该 Git 对象重新派生条目集合、台账快照与全部签名声明文本，精确比对（多一条、少一条、一字段漂移或锚点不可达均失败）。合并须保留可达历史对象（若改用 squash 合并，须提前补 tag 并以 `release` 模式重锚）。
  - `release` 模式（经隔离 Git fixture 验证）：绑定发行 tag、台账 `released` 记录与实际发布日期，三者任一矛盾即失败。
- **签名集合完整性**：应有模块与符号集合从原 Git 锚点清单派生，不信任候选基线自报；删单个签名、模块或声明表均报 `baseline-declaration-missing` / `signature-baseline-missing`。

### 3.2 十一项检查与字节冻结重锚流程

全量检查（`npm run check:addoncompat`）涵盖：`catalog-selfcheck`（台账诚实性：候选禁填日期、已发行必填日期）、`entry-comparison`（条目/执行端/分层/分组/目标/语义/签名源/验证关联防删改与降级）、`release-history`（历史台账不可改）、`removal-deadlines`（独立 API 版本双门槛：新策略公告前首次弃用满 30 天、公告起首次弃用满 5 天且之后已发行 ≥ 2 个后续 API 次版本，不含补丁/候选/移除版本自身）、`signatures`、`verification-files`、`api-version-binding`（宿主 `ADDON_API_VERSION` 与台账绑定）、`reference-freshness`、`experimental-registration` 与 `guard-manifest`。

**字节冻结与显式重锚**：目标文本、语义字段与签名声明文本按字节冻结，任何扩展变更都会触发确定性失败，要求执行显式重锚定：

1. 将功能实现、测试、公开消费样例（`test/addonApi/publicApiConsumer.ts`）、目录与生成参考（`npm run gen:addonapi`）先提交为独立 commit（确保是分支可达祖先），并记录重锚前的预期失败输出。
2. 执行 `node scripts/checkAddonApiCompat.mjs --emit-baseline --anchor <commit-sha>` 重新发射 `test/addon-api/baseline-bootstrap-1.json`。
3. 运行 `npm run check:addonapi:baseline && npm run check:addoncompat` 确认全绿，单独或随同说明提交基线，并在提交正文/PR 说明重锚理由、允许演进范围与既有接口零删减事实；**严禁为通过检查而修改检查器、加豁免或伪造 API 发行状态**。
4. 普通发行追加 `released` 记录与发布日期，同步升 `ADDON_API_VERSION` 后按同样流程重锚。含[实验接口转正](addon-api-lifecycle.md#54-交付判定与回执登记g03-864)时，先升版本、以无日期的 `candidate` 重锚，正式发行后再落账。兼容门禁仅在逐项核对目标标签、稳定属性、正式 Release 与 VSIX 后，允许新候选一次性转为 `released` 并登记实际 UTC 日和当版首次公告的移除策略；实验清单、弃用与移除对象不得随之改写。落账提交再重锚，不修改既有标签、旧候选或已发行记录。

### 3.3 生命周期与移除校验

`npm run check:addonlifecycle` 复用兼容检查并检查实际交付与复核日。日常门禁只检查登记、历史、结构和参考，不因日历推进阻止日常开发；发布时 `scripts/release.mjs` 在打包前要求全部分项和发布判定通过，失败也保留 `out/test/addon-api-lifecycle-report.json`。详见[实验接口与发布检查](addon-api-lifecycle.md)。

**逐对象弃用期限**（G04 / #860，[ADR-0028](../adr/0028-addon-api-lifecycle.md)）：在 `ADDON_API_RELEASES` 维护以下事实。基线只固化显式字段，不给旧台账补默认值。

- **公告生效**：仅在首次正式公告本策略的稳定 API 发行记录上登记 `removalPolicy: '5-days'`，同步发布 API 变更日志与生成参考。不能预先写在候选记录上。转正落账时，必须在候选 Git 锚点与正式标签的 `CHANGELOG-API.md` 同一 API 版本段首条查到[完整公告](addon-api-lifecycle.md#7-稳定-api-移除按具体弃用声明计时)；仅有 VSIX 回执不能开启新规。无正式公告时一律 30 天；公告版本（含）起首次正式声明弃用的对象才采用 5 天。
- **弃用**：在对应版本的 `deprecations` 数组中逐项写 `{ target, replacement }`。对象键为稳定条目 ID，单个符号、成员或参数用 `条目ID#符号.成员` 精确标识。重发声明不改变起点。API 1.2.0 已公告的常量与第二参由 `ADDON_API_LEGACY_DEPRECATIONS` 索引原版本，日期只读原台账，不往历史发行记录补字段。
- **移除**：在执行版本的 `removals` 中逐项列出对象键。状态本身不能代替对象清单；按对应的首次弃用日起算。候选按评估日预检，正式移除按实际日期核验，未知起点拒绝移除。

## 4. CI / Release 接线与防绕过诚实边界

### 4.1 强制步骤序

`.github/workflows/ci.yml` 中的 `style-contract` 与 `addon-api-contract` 两个独立 job，以及 `.github/workflows/release.yml` 打包前步骤均严格遵循同一顺序：

1. `checkout` 必须设置 `fetch-depth: 0` 与 `fetch-tags: true`（浅克隆会因历史锚点或 tag 不可达直接失败，fail-closed）。
2. 先运行 `check:*:baseline` 复验基线可信；失败则立即中止，不执行后续步骤。
3. CI 打印检查器/基线/清单/门禁工作流相对 PR 基点的 diff 统计至 Step Summary，暴露门禁资产变更。
4. 运行 `check:stylecontract` / `check:addoncompat`，无论成败均上传 JSON 报告 artifact。

### 4.2 防绕过分层与远端保护现状

1. **Git 锚定复验**：防止候选篡改基线文件抹除历史承诺；但无法对抗候选同时弱化检查器脚本本身。
2. **变更可见性 + 审查纪律**：门禁相关文件变更在 PR diff 与 Step Summary 中显式列出，配合 [CODING_STANDARDS.md](../../CODING_STANDARDS.md) 要求独立说明变更理由与保护效果。
3. **远端分支保护必需检查（根治层）**：
   - `main` 分支保护当前已启用必需检查：`unit`、`integration`、`style-contract`（`enforce_admins: false`、`allow_force_pushes: false`）。
   - `addon-api-contract` **尚未加入远端必需检查名单**（需仓库 admin 权限与用户授权后通过 GitHub UI 或 `gh api -X PUT repos/ONEGAYI/vsidian/branches/main/protection` 保留前三项并追加 `addon-api-contract`）。加入前其失败仅在 PR 状态区显红、不强制阻断合并。

### 4.3 负向演示入口

两条门禁均提供不污染工作树、在临时隔离目录实跑 CLI 的负向验证脚本（退出码 0 代表所有破坏场景均被预期失败码拦截、恢复态通过）：

- `node scripts/demoStyleContractGate.mjs`：覆盖删公开条目、篡改基线与恢复态。
- `node scripts/demoAddonApiGate.mjs`：覆盖删接口、收窄签名、改写语义、篡改基线、遗漏指南、提前移除、bootstrap/release 双路径隔离 git fixture 与恢复态。
