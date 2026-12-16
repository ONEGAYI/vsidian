# 附加组件 API 契约门禁：CI 接线与远端必需状态（#363 T14）

状态：2026-10-08 实施。规格出处：[#363](https://github.com/ONEGAYI/vsidian/issues/363)「附加组件 T14——可信历史基线、兼容门禁与负向演示」；检查对象是 T13（#362）建立的公开 API 单一事实源。本文档记录检查器架构、可信基线两条路径、CI 接线、防绕过机制的诚实边界、负向演示矩阵，以及**待用户授权的远端必需检查配置操作步骤**（当前未配置，不得表述为已启用）。

## 检查器架构

与 CSS 契约门禁（[style-contract-gate.md](style-contract-gate.md)）同分层先例——纯逻辑模块与 CLI 分离，基线独立于当前声明：

| 层 | 资产 | 职责 |
| --- | --- | --- |
| 事实源（T13） | `src/shared/addonApiCatalog.ts` | 语义清单 + 发行台账 + `validateAddonApiCatalog` 自洽校验（首版六组 22 条目；2026-10 首轮扩展组合后七组 33 条目） |
| 独立基线 | `test/addon-api/baseline-bootstrap-1.json` | 从 **git 锚点对象**派生的条目 / 签名声明文本 / 台账快照 + 完整性清单；不信任候选树文件 |
| 纯逻辑模块 | `scripts/addonApiCompatCheck.mjs` | 比较器、期限校验、基线信任验证与全套编排（可被 node --test import） |
| 实验入口盘点 | `scripts/addonApiLifecycle.mjs`、`scripts/checkAddonApiLifecycle.mjs` | [G01 首发证据](addon-api-lifecycle.md#首次盘点与复验)与宿主、SDK 声明和装配、清单登记交叉校验 |
| CLI 壳 | `scripts/checkAddonApiCompat.mjs` | `--verify-baseline` / 全检查 / `--emit-baseline`（发射基线）三入口 |
| 契约测试 | `test/addon-api/checkAddonApiCompat.test.mjs` | 负向矩阵、逐对象等待期与隔离 git fixture（node --test，挂 `npm run test:unit`） |
| 负向演示 | `scripts/demoAddonApiGate.mjs` | 真实 CLI 退出码的隔离验证（证据可重复再生） |
| CI job | `.github/workflows/ci.yml` 的 `addon-api-contract` | 步骤序：基线复验 → 变更暴露 → 契约检查 → 报告 artifact |

命令表：

```bash
npm run check:addonapi:baseline   # 从 git 对象复验基线（先证检查器可信）
npm run check:addoncompat         # 全检查（JSON 报告落 out/test/addon-api-compat-report.json）
npm run check:addonlifecycle      # 实验入口盘点（out/test/addon-api-lifecycle-report.json）
node scripts/checkAddonApiCompat.mjs --emit-baseline --anchor <ref>   # bootstrap 重锚定
node scripts/checkAddonApiCompat.mjs --emit-baseline --anchor <tag> --mode release --api-version <semver>  # 发行落账
node scripts/demoAddonApiGate.mjs # 负向演示（退出码 0 = 全部场景符合预期）
```

`--root` / `--baseline` / `--json` 可指向仓库外受保护来源（#135 同型）；全程无网络请求。

**实验入口复核（G02）**：日常兼容门禁核对决定字段、日历日期、先后次序和参考中的固定复核日。含生命周期记录的 Git 锚点还会核对历史决定与发行证据，不允许改写。只读查询按评估日另算发布许可，`registrationOk: true` 与 `releaseAllowed: false` 可以同时出现，例如登记无误但首次随包已满 14 天且未复核。固定日期的边界和历史篡改负向用例见 `test/addon-api/checkAddonApiCompat.test.mjs`。

**发布门禁（G05）**：查询和发布使用同一个判定函数，并在一轮调用中执行基线复验、全部兼容检查和到期判定。发布命令在打包前遇到失败、检查不完整或尚未处理的阻塞项即停止。报告字段与排障步骤见[开发指南](../addons/developer-guide.md#发布检查失败怎么排查)。复验隔离 CLI 路径可运行 `node --test --test-name-pattern="发布门禁" test/release/release.test.mjs`，不连接发布目标。

## 可信基线：bootstrap 与 release 两条路径

**先验证基线可信，再运行兼容检查**（CI 步骤序的核心）。验证语义：从锚点 git 对象重新派生条目集合、台账快照与全部签名声明文本，与基线文件**精确比对**（多一条、少一条、一字段漂移都失败）；锚点对象不可达（无 `.git` / 浅克隆 / 伪造 SHA / 标签消失）一律失败，不静默接受。

**签名集合完整性（2026-11-16，G01）**：应有的模块与符号集合从原 Git 锚点清单派生，不从候选基线的 `declarations` 自报。删除单个签名、整个模块或整张声明表均报 `baseline-declaration-missing`；额外签名或文本漂移仍报 `baseline-declaration-mismatch`。兼容比较本身也将缺失快照报为 `signature-baseline-missing`，不会把缺失历史声明视作免检。该修复不重锚、不重生成历史基线。

**当前状态澄清（2026-10-18，#582）**：发行台账已记录实际发行的 API 1.1.0 / 1.2.0，1.0.0 仍保留原候选记录；下表及首发流程中「尚未发行」和首个 1.0.0 的未来式表述保留为 2026-10-08 的历史设计记录，不代表当前发行状态。现用基线仍采用 bootstrap 提交锚点，保留已发行记录并继续复验兼容承诺。生成器沿用的 bootstrap `meta.note` 中「首个真实发行前」属于旧模板措辞，不改变实际台账；本票不修改检查器、模板或基线模式，也不伪造 release 标签。

| 路径 | 锚点 | 额外核实 | 当前状态 |
| --- | --- | --- | --- |
| **bootstrap**（显式初始基线） | `baseline-bootstrap-1.json` 的 `meta.anchor` 指向实际实施提交（非发行锚点） | 从 git 对象重派生并逐项复验 | **当前生效**；条目、签名与候选台账数量以该快照为准 |
| **release**（发行基线） | 发行 tag + 台账 `released` 记录 + 实际发布日期 | tag 指向 SHA、锚点台账状态为 released、基线日期与台账一致（三者矛盾即失败） | 未启用——Vsidian 尚未发行任何稳定 API；经隔离 git fixture 验证（见下） |

首个稳定 API（1.0.0）真实发行时的落账流程：人工把台账改 `status: 'released'` 并填实际发布日期 → 打发行 tag → `--emit-baseline --mode release --api-version 1.0.0 --anchor <tag>` 提交新基线（同 PR、独立说明理由）。**发行是人工落账动作**：候选版本不得冒充发行状态（`catalog-selfcheck` 拦截候选携带日期；`baseline-release-not-released` 拦截伪造的发行锚点）。

两条路径的独立证据：契约测试与演示脚本的**隔离 git fixture**（测试内 `git init` 临时仓库 + `fixture/` 前缀标签）——bootstrap 发射→复验通过、release 发射→复验通过、基线被改→失败、tag 被删→失败。fixture 标签不冒充真实 SDK 发行（票面「范围外」）。

bootstrap 锚点是提交而非 tag 的边界：合并采用 merge commit（非 squash）时对象恒可达（`fetch-depth: 0`）；若未来改用 squash 合并，须先给锚点补真实 tag 并以 release 模式重锚定，否则 CI 将因锚点不可达失败（fail-closed，不降级）。

## 检查分项与失败码

全检查共 11 个分项（候选清单加载失败时依赖分项显式记败不隐藏，`ok` 恒 false）：

| 分项 | 拦截对象 | 关键失败码 |
| --- | --- | --- |
| candidate-catalog | 候选清单编译或加载失败 | `candidate-catalog-error` |
| catalog-selfcheck | T13 清单自洽（含台账诚实性：候选不带日期、已发布必有日期） | `catalog-selfcheck` |
| entry-comparison | 删除接口、收回执行端、分层降级、跨组迁移、改组绑定 | `entry-missing`、`endpoints-shrunk`、`layer-downgraded`、`group-changed`、`experimental-entry-changed` |
| （同上）语义层 | 改写目标、收回或改写语义字段 | `purpose-changed`、`semantics-field-retracted`、`semantics-text-changed` |
| （同上）类型层 | 收回签名源（删符号 / 换模块） | `signature-source-retracted` |
| （同上）验证关联 | 收回测试关联 | `verification-retracted` |
| release-history | 改写、删除或补登历史（含生效公告、弃用对象与替代方案、移除对象和 1.2.0 历史索引） | `release-history-mutated` |
| experimental-registration | 实验入口登记与宿主、SDK、首次随包证据不一致 | `experimental-registration` |
| removal-deadlines | 缺对象或正式声明、提前移除、无效版本或日期 | `deprecation-invalid`、`removal-target-missing`、`removed-without-deprecation`、`removal-too-early`、`removal-minor-span-insufficient`、`ledger-version-malformed`、`ledger-date-invalid` |
| signatures | 历史声明快照缺失、签名符号消失、声明文本变化 | `signature-baseline-missing`、`signature-symbol-missing`、`signature-declaration-changed` |
| verification-files | 关联测试文件被删 | `verification-file-missing` |
| api-version-binding | 宿主版本与台账脱钩、台账超前宿主 | `api-version-not-in-ledger`、`ledger-ahead-of-host`、`api-version-malformed` |
| reference-freshness | 版本参考漂移（check:addonapi 同口径） | `reference-stale` |
| guard-manifest | 检查器资产 / 指南 / 消费面被删 | `guard-file-missing`、`guard-anchor-missing` |

基线复验（`--verify-baseline`）失败码：`baseline-anchor-unreachable`、`baseline-tag-unreachable`、`baseline-tag-sha-mismatch`、`baseline-entry-extra` / `baseline-entry-missing` / `baseline-entry-field-mismatch`、`baseline-release-mismatch`、`baseline-declaration-mismatch`、`baseline-release-not-released`、`baseline-release-date-mismatch`。

**逐对象弃用期限**（G04 / #860，[ADR-0028](../adr/0028-addon-api-lifecycle.md)）：在 `ADDON_API_RELEASES` 维护以下事实。基线只固化显式字段，不给旧台账补默认值。

- **公告生效**：仅在首次正式公告本策略的稳定 API 发行记录上登记 `removalPolicy: '5-days'`，同步发布 API 变更日志与生成参考。不能预先写在候选记录上。无正式公告时一律 30 天；公告版本（含）起首次正式声明弃用的对象才采用 5 天。
- **弃用**：在对应版本的 `deprecations` 数组中逐项写 `{ target, replacement }`。对象键为稳定条目 ID，单个符号、成员或参数用 `条目ID#符号.成员` 精确标识。重发声明不改变起点。API 1.2.0 已公告的常量与第二参由 `ADDON_API_LEGACY_DEPRECATIONS` 索引原版本，日期只读原台账，不往历史发行记录补字段。
- **移除**：在执行版本的 `removals` 数组中列出相同对象键。状态 `deprecated` 或 `removed` 不能代替对象清单。候选可按评估日预检；历史移除按实际移除日检查，申报未来日期不能提前到期。每个对象还须在弃用之后、移除之前已有至少两个不同的同主版本后续 API 次版本正式发行。补丁、候选、移除版本本身、后来的发行和本体升版都不计。未知起点拒绝移除，达到期限也不自动删除条目。

**语义冻结口径**：目标 / 语义字段 / 签名声明文本按**字节冻结**——自由文本无法机械区分「扩展」与「收窄」，任何变化都要求显式重锚定（`--emit-baseline` 同 PR 提交 + 独立说明），使收窄不可能静默通过。允许的演进：新增条目、扩展执行端、新增语义字段、追加签名源、追加台账版本、experimental 升稳定候选。

**T05（#544）候选基线重锚说明**：实施提交 `9510d9899bc4e146ef4929af7395f1d3b6d0e8c5` 为 `VsidianAddonPageSdk` 增加可选 `refViews` facet，并新增只读浮窗契约条目。旧成员、既有语义与发行台账不删减；原基线 `8e13e78f` 可信复验通过，候选比较仅因 SDK 声明新增字段触发 `signature-declaration-changed`。按既有字节冻结规则，使用 `--emit-baseline --anchor 9510d9899bc4e146ef4929af7395f1d3b6d0e8c5` 从已提交 git 对象重新发射，再运行基线复验及完整兼容检查。独立 API 仍为未发行的 1.0.0 候选，不补发行日期，也不修改检查器或豁免规则。批次集成其他接口后须针对最终组合提交再次复验，必要时显式重锚。

**T02/#542 候选重锚理由（2026-10-16）**：粘贴规则条目 `paste-rules-register` 落地正则捕获组、all/any/not 条件与 children 槽子规则集（P-U07/P-U08）。旧候选基线如实拒绝语义改写与签名文本变化（`out/test/t02-compat-pre-reanchor.log`，8 项失败：coordinates/lifecycle/errors 三处语义文本改写＋`AddonPasteRuleMatch`、`ADDON_PASTE_RULES_MAX_PER_ADDON`、`ADDON_PASTE_RULES_MAX_DEPTH`、`validateAddonPasteRuleDeclarations`、`orderAddonPasteRules` 五个签名声明文本变化——扩展均为可选字段/新增分支/文档注释与函数体实现，公开调用形状未收窄，语义改写是把「属后续批次、显式拒绝」的占位表述更新为已实现能力与预算边界）。在功能、测试与公开消费用例进入提交 `abc2257` 后，以 `--emit-baseline --anchor HEAD` 显式发射并另行提交基线。不改检查器、不豁免条目、不伪造 API 已发行，API 台账仍为 1.0.0 候选。

**T07/#546 候选重锚理由（2026-10-15）**：新增宿主主题注册与页面主题环境，扩展 `AddonEnableContext` / `VsidianAddonPageSdk`，并落实 ADR-0017 已批准的 renderer-selection 主题例外及声明语言范围。旧候选基线如实拒绝这些签名和冻结语义变化（`out/test/t07-resume-compat-before-anchor.log`，6 项失败）；在功能与公开消费用例进入提交 `59555c05` 后，以 `--emit-baseline --anchor HEAD` 显式发射并另行提交基线。保留旧锚点 git 对象及失败报告，新锚点复验和兼容全检查均通过（`t07-resume-api-baseline.log` / `t07-resume-compat.log`）；不改检查器、不豁免条目、不伪造 API 已发行，API 台账仍为 1.0.0 候选。最终汇总分支还需对合并后的公开声明整体重锚核对。

**T06/#545 候选重锚理由（2026-10-16）**：组件容器只读引用嵌入为 `AddonSdkRefViewsFacet` 追加 `mountEmbed` 成员并新增 `ref-views-embed` 条目。旧候选基线如实拒绝该签名文本变化（`signature-declaration-changed`，重锚前失败报告 `out/test/t06-addoncompat.log` 与 `out/test/addon-api-compat-report.json`）；在功能、测试与文档同步进入提交 `5eb3f39d` 后，以 `--emit-baseline --anchor 5eb3f39d` 显式发射（35 条目 / 22 签名模块 / 候选台账）。追加成员与新增条目属允许演进（SDK 侧 facet 由平台提供、组件只消费），旧接口、历史锚点对象与失败证据保留；不改检查器、不加豁免、不伪造发行，API 仍为 1.0.0 候选。组合分支合并后须再次复验，必要时重锚。

**四票组合重锚理由（2026-10-15）**：T01/T03/T05/T07 以真实 merge 保留各实施锚点，组合实施提交为 `8cf6a681`。旧 T01 基线可信复验通过，候选比较记录 7 项预期变化：主题选择目标与自动接管语义两项、宿主登记/页面 SDK/文档导航/渲染选择相关签名五项（`out/test/addon-batch-takeover/api-before-reanchor.json`）。按字节冻结规则执行 `--emit-baseline --anchor 8cf6a681`，从已提交组合对象发射 33 条目、21 签名模块及候选台账快照，随后独立提交并复验。重锚保留旧接口、历史对象和失败证据，不修改检查器、不加豁免，API 1.0.0 仍为未发行候选。

**组合后 T01 契约修复重锚（2026-10-15）**：`7eb4dfc3` 修正真实槽声明判定，并按已批准规格移除整数优先级的额外私有幅度限制。公开调用形状未变，但现有声明提取器对导出校验函数保留完整文本，因此优先级校验实现变化使 `validateAddonPasteRuleDeclarations` 单项触发 `signature-declaration-changed`；其余检查通过，失败证据为 `out/test/addon-batch-takeover/final-api-before-fix.json`。按现有规则以包含修复的 `9c03461b` 显式发射新候选基线，同步生成参考；仍为 33 条目、21 签名模块和未发行的 1.0.0，不改检查器或增加豁免。新锚点可信复验与完整兼容结果见 `final-api-baseline.log` / `final-api-compat.json`。

**独立审查后主题回落修复重锚（2026-10-15）**：两轴审查发现选中主题失效后，同语言普通提供者仍可接管。`b252bb79` 为 `RendererThemeSelectionContext` 增加可选的不可用主题语言范围，修正 `selectEffectiveRenderers` 的内置回落；`f28a3e3d` 进一步保留当前唯一首选的派生语言 profile 快照，覆盖组件冷启动未登记时的既有选择。SDK 调用面、旧条目和发行台账不变。旧锚点可信复验通过，候选检查只在上述接口和选择函数文本报两项 `signature-declaration-changed`，证据为 `out/test/addon-batch-takeover/review-fixes-compat-red.json`。按字节冻结规则从已提交对象 `f28a3e3d` 显式重锚；33 条目、21 模块及候选 1.0.0 保持，生成参考、基线可信复验和十项兼容检查通过（`review-fixes-baseline.log`）。不改检查器、不加豁免，不把审查修复表述为实际 API 发行。

**两票并行重锚合并后的组合重锚（2026-10-16）**：T02（#542）与 T06（#545）从同一主线切出并各自重锚候选基线（锚 `abc22572` / `5eb3f39d`），两侧基线互不含对方新增符号，合并时手工融合无意义。第二批次集成分支真实 merge 合入 T06（组合提交 `7cfbb8b3`）后，旧 T06 侧基线可信复验通过，候选比较如实记录 8 项预期失败——全部为 T02 侧符号（coordinates/lifecycle/errors 三处语义文本改写＋`AddonPasteRuleMatch`、`ADDON_PASTE_RULES_MAX_PER_ADDON`、`ADDON_PASTE_RULES_MAX_DEPTH`、`validateAddonPasteRuleDeclarations`、`orderAddonPasteRules` 五个签名声明文本变化，`out/test/t06-merge-compat-pre-reanchor.log`，与 T02 单票重锚时的失败清单一致，无第三方漂移）。按字节冻结规则从已提交合并对象执行 `--emit-baseline --anchor 7cfbb8b3`，发射 35 条目 / 22 签名模块及候选台账快照，随后独立提交并复验。重锚保留两侧旧锚点 git 对象与失败证据，不修改检查器、不加豁免，API 1.0.0 仍为未发行候选。T04 合入后须对最终组合再次整体复验，必要时重锚。

**#582 页面语言能力重锚理由（2026-10-18）**：运行时、公开消费、文档及异常隔离回归已进入实际远端组合实施对象 `8b948c2e01257ba6d4e58542d8b682664fbf9b27`，其完整树与本轮独立规范、规格两轴审查通过的组合实现一致。公开增量为两种页面共用的 `AddonLocaleFacet` 与 `VsidianAddonPageSdk` 的可选只读 `locale` 成员。旧 `dc7cd3b6ea9b8d9192be1f89bf353d6593ed0547` 基线在该对象的工作树中可信复验通过，实际候选仅因 SDK 声明新增可选成员触发一项 `signature-declaration-changed`，其余九项检查通过（`out/test/582-final-pre-reanchor-trust.log`、`out/test/582-final-pre-reanchor-compat.json`）。按字节冻结规则，执行 `--emit-baseline --anchor 8b948c2e01257ba6d4e58542d8b682664fbf9b27` 从该已提交对象显式生成基线，再将基线和本说明另笔提交在其后，保证实际锚点为最终分支可达祖先。新快照增加 `page-locale` 条目与 facet 声明，更新 SDK 声明；原有 35 条目、其余声明、完整性清单及三条发行台账不改写，仍为 22 个签名模块。保留旧锚点、功能提交和重锚前失败证据，不修改检查器、不加豁免、不调整版本或发布日期。API 1.2.0 的已发行历史不包含本新增能力；能力记入 Unreleased，下一次实际发行须按新增能力提升 API 次版本。重锚前 node 恢复态夹具按旧基线复制验证文件，因此同时报告新 locale 测试缺失；生成新基线收录该条目后自然补齐，不修改夹具或检查规则。

**#590 设置按层显式值重锚理由（2026-10-18）**：功能实现（`AddonSettingsGetSnapshot` 新增可选 `userValues`/`workspaceValues`、runtime `get()` 装配透传）、单测与公开消费样例钉住进入提交 `e5dd0eef`，台账条目改写、CHANGELOG-API Unreleased 与规格落档随后进入提交 `42e66f9a`（完整 `42e66f9a094c8989aca152303d39d7fffabbac8e`）。公开增量为设置读取快照的两个可选成员——旧成员、既有语义与发行台账不删减；`settings-context` 条目的 purpose 与 semantics.coordinates 按「get 附两层显式值」扩展属目标与语义字段字节变化，连同 `AddonSettingsGetSnapshot`/`AddonSettingsContextApi`（get 注释扩写）两项签名声明文本变化，共 3 项预期失败（重锚前失败证据 `out/test/590-compat-pre-reanchor.log` 同轮运行，非清单文件留存）。按字节冻结规则，功能与文档均已进入提交后执行 `--emit-baseline --anchor 42e66f9a094c` 从已提交 git 对象显式发射，基线复验与完整十项兼容检查随后通过。新快照保持 36 条目 / 3 条发行台账 / 22 签名模块，不修改检查器、不加豁免、不调整版本或发布日期。能力记入 CHANGELOG-API Unreleased，下一次实际发行按新增能力提升 API 次版本；API 1.2.0 的已发行历史不包含本新增能力。

**#593 IME 定稿 replaced 语义扩展重锚理由（2026-10-18）**：运行时（liveInstance 组合期通用净变更材料与补发推导）、单测（liveInstanceBehaviorDrive 新增替换选区与迟入组合两用例）、真宿主浏览器回归（addonT07Behaviors 新增 4a 选区场景、第 4 节补纯塌缩 null 断言）、契约文档（addonBehaviors 注释、catalog 语义条目、developer-guide、api-reference 重生成）与 CHANGELOG-API Unreleased 条目进入功能提交 `5032edbd`。公开变化为取值范围放宽：IME 定稿补驱动的 `replaced` 从「恒 null（#399 边界）」扩展为组合期净变更推导（起点坐标系被组合覆盖文本；纯插入与迟入组合仍 null）——类型形状与既有成员不变，`behaviors-register` 条目 semantics.coordinates 语义文本与 `AddonInputContext` 签名声明文本（JSDoc）随之改写。旧基线（锚 `42e66f9a`）可信复验通过，候选比较如实拒绝上述变化（`signature-declaration-changed`，重锚前失败报告 `out/test/addon-api-compat-report.json`）。按字节冻结规则执行 `--emit-baseline --anchor 5032edbd` 从已提交对象显式发射，基线与本说明另笔提交在其后，保证锚点为分支可达祖先。新快照保持 36 条目 / 3 条发行台账 / 22 签名模块；不改检查器、不加豁免、不伪造发行状态。能力记入 CHANGELOG-API Unreleased，属兼容性扩展，下一次实际发行按新增能力提升 API 次版本；API 1.2.0 的已发行历史不包含本能力。

**#595 内置符号补全事务退出驱动面重锚理由（2026-10-19）**：运行时（liveInstance 新增 `builtinEditOrigin` 注解并纳入 maybeDriveAddonBehaviors 排除条件、#123/#124 两处 attempt dispatch 携带）、单测（liveInstanceBehaviorDrive 新增三用例，红阶段确认失败形态为票面双驱动）、真宿主浏览器回归（addonT07Behaviors 新增 4b 三场景，含 M1 先于 M3 微任务序断言）、契约文档（developer-guide 行为链触发面、catalog semantics.modes、api-reference 重生成）、CHANGELOG-API Unreleased 语义澄清条目、symbol-input 规格落档与 ADR-0020 进入功能提交 `ac8f2ad1`。公开变化为语义澄清：行为链触发面显式排除平台内置程序化符号加工事务（此前双驱动产生的二次形态从未载入契约文档），`behaviors-register` 条目 semantics.modes 语义文本随之改写——签名与类型形状零变化。旧基线（锚 `5032edbd`）可信复验通过，候选比较如实拒绝该语义文本改写（`semantics-text-changed`，重锚前失败证据 `out/test/595-check-addoncompat.log`）。按字节冻结规则执行 `--emit-baseline --anchor ac8f2ad1` 从已提交对象显式发射（36 条目 / 3 条发行台账 / 22 签名模块），基线复验与完整十项兼容检查随后通过（`out/test/595-baseline-trust-new.log` / `out/test/595-check-addoncompat-new.log`）；基线与本说明另笔提交在其后。不改检查器、不加豁免、不伪造发行状态；语义澄清记入 CHANGELOG-API Unreleased，无新增能力面，发行升版幅度随下次发行人工落账。

**#595 驱动面语义文本评审收窄重锚理由（2026-10-19，第二次）**：评审第 1 轮核实初稿契约措辞超出实现——「键入路径天然不驱动」引自 t15 先例，而 t15 用例的键入注入经测试通道（无 userEvent、不经 filter 改写），真实键入符号字符的补全/包裹经 transactionFilter 改写并保留 `input.type`（symbolAutocomplete 的 `keepEvent`），照常驱动一次且 `inputText` 为展开形态（如 `()`）——#411 起既有行为。本次**行为零变更**，仅将 catalog semantics.modes、developer-guide、CHANGELOG-API、symbol-input、ADR-0020 与 liveInstance 注解注释六处文本收窄为「IME 定稿路径的内置补全/包裹重建事务不驱动」，并如实记载键入路径既有形态；addonT07Behaviors 新增 4c 真实键入场景钉住该既有行为。`behaviors-register` 条目 semantics.modes 语义文本字节变化，签名与类型形状零变化。旧基线（锚 `ac8f2ad1`）可信复验通过，候选比较如实拒绝该文本改写（`semantics-text-changed`，重锚前失败证据 `out/test/595-review2-compat-pre.log`）。按字节冻结规则执行 `--emit-baseline --anchor b947295d` 从已提交对象显式发射（36 条目 / 3 条发行台账 / 22 签名模块），基线复验与完整十项兼容检查随后通过（`out/test/595-review2-emit.log` / `out/test/595-review2-compat-new.log` / `out/test/595-review2-baseline-trust.log`）；基线与本说明随同笔提交在其后。不改检查器、不加豁免、不伪造发行状态；键入路径是否纳入排除属后续裁决，未随本次变更。

**#597 键入路径驱动形态归一重锚理由（2026-10-19）**：#597 已裁决（方案 3：原始输入 → 行为链 → 内置兜底，不新增开关或兼容模式）把键入路径行为链驱动的 `inputText` 从展开形态（`'()'`）归一为原始键入字符（`'('`，`replaced` 为被替换选区；驱动次数恰一次不变，IME 定稿路径语义不动）。契约面同步进入提交 `3108cb57`：catalog behaviors-register 条目 semantics.modes 键入路径子句改写为「两路径归一只以原始输入驱动」、developer-guide 行为链触发面、CHANGELOG-API Unreleased 语义澄清条目（含 #595 条目键入路径表述收口）、ADR-0020（状态/裁决二/后果收口 + 修订记录）与 symbol-input「键入路径重排（#597 落档）」节、api-reference 重生成（36 条目不变）；签名与类型形状零变化。旧基线（锚 `b947295d`）可信复验通过，候选比较如实拒绝该语义文本改写（`semantics-text-changed`，重锚前失败证据 `out/test/597-compat-pre-reanchor.log`）。按字节冻结规则执行 `--emit-baseline --anchor 3108cb57d0819119de7676998ec5824b35e5ffac` 从已提交对象显式发射（36 条目 / 3 条发行台账 / 22 签名模块），基线复验与完整十项兼容检查随后通过（`out/test/597-baseline-trust-new.log` / `out/test/597-check-addoncompat-new.log`），门禁契约测试 45 例同轮全绿；基线与本说明另笔提交在其后。不改检查器、不加豁免、不伪造发行状态；语义修订记入 CHANGELOG-API Unreleased，无新增能力面，发行升版幅度随下次发行人工落账。**集成提示**：核心代码阶段（filter 放行、兜底 attempt、暂缓注解——并行分支实施）合入后须对合并组合再次复验；若 `AddonInputContext` 或 behaviors-register 关联声明随核心实施发生文本变化，按需再次显式重锚。

**#597 blankRow 例外口径重锚理由（2026-10-19，评审 002 deferred）**：用户裁决表格空白行首笔规范化（`blankRowInputPlan` 命中）维持 #597 前原子改写，该场景 `inputText` 为规范化整行载荷而非原始单字符（base 同为改写形态，行为零变更；完整统一转 #600）。catalog behaviors-register semantics.modes 键入路径子句、developer-guide 行为链触发面与 symbol-input 落档节补例外句（口径三处在提交 c10bca63；评审 004 v2 生产修复在另笔 f830a32f，不属口径提交）；签名与类型形状零变化。旧基线（锚 `76fab01f` 前历史链，最近锚 `3108cb57`）复验可信，候选比较如实拒绝该文本改写（`semantics-text-changed`，重锚前失败证据 `out/test/ci-599/compat-exc-pre.log`）。按字节冻结规则执行 `--emit-baseline --anchor c10bca63` 从已提交对象显式发射（36 条目 / 3 条发行台账 / 22 签名模块），基线复验与完整十项兼容检查随后通过（`out/test/ci-599/compat-exc-post2.log`）；基线与本说明随同笔提交。不改检查器、不加豁免、不伪造发行状态。

**#600 blankRow 接管域归一重锚理由（2026-10-20）**：#599 期间的用户裁决范围例外收口——空白表格行首笔规范化（`blankRowInputPlan` 命中）的键入路径同样只以原始输入驱动（`inputText` 为原始键入字符、`replaced` 恒 null、快照为规范化后文档，内置补全兜底经落点重映射照常落地，组件接管即让位）。运行时（载体注解 `blankRowRawInput`、重建事务保全 effect、pending 重映射、出站等价暂缓）、红绿回归（symbolTypedPath 七面契约 + tableCells insertAt）与契约文档（catalog/developer-guide/CHANGELOG-API/ADR-0020/symbol-input/api-reference 重生成）进入功能提交 `fae90952`。公开变化为 `behaviors-register` 条目 semantics.modes 键入路径子句的语义文本改写（接管域例外句改统一口径），签名与类型形状零变化；旧基线（锚 `b12d3ad937866d15ac060a63c24ae86358befea1`，#599 的口径收口提交）复验可信，候选比较如实拒绝该文本改写（`semantics-text-changed` 单项，重锚前失败证据 `out/test/600-compat-pre-reanchor.log`）。按字节冻结规则执行 `--emit-baseline --anchor fae90952` 从已提交对象显式发射（36 条目 / 3 条发行台账 / 22 签名模块），基线复验与完整兼容检查随后通过（`out/test/600-compat-post-reanchor.log`）；基线与本说明随另笔提交在其后。不改检查器、不加豁免、不伪造发行状态。

**Bridge 行内公式槽重锚理由（2026-11-22）**：功能、声明和真实剪贴板回归进入提交 `38e585ca26ba76c38de846cd4b139a54a72c026d`。这次只给 `AddonPasteSlot` 增加可选 `inlineMath` 字段；原模板字段及 `AddonPasteRuleOutput` 的两个判别分支不变，旧消费者仍可穷尽处理。原基线（锚 `2c5d4763`）校验只报告这一处签名文本变化（`out/test/agent-bridge-compat-final-before.json`）。从已提交对象显式重锚，保留检查器、完整性清单和发行台账。

**1.5.0 发行重锚（2026-11-22）**：Vsidian 1.8.0 发行行内公式槽，宿主的 `ADDON_API_VERSION` 从 1.4.0 升到 1.5.0，发行台账只追加新记录。常量声明受字节冻结校验，从含新声明的发布提交 `36e318c54ba8f57086a9617b36b74a103dedb396` 重锚；保留旧签名、历史台账与既有检查规则。

**粘贴块公式候选重锚（2026-11-23）**：`641e5d814f59281df497ab238eb87012fdb83b53` 为 `AddonPasteSlot` 追加可选的 `blockMath: true`，不改变 `inlineMath`、普通槽或既有规则。旧基线可信复验通过；候选比较只报 `AddonPasteSlot` 签名与 `paste-rules-register.autoRules` 语义文本两项。按变更提交重锚，不改检查器、发行台账或版本常量。能力记入 API 日志的 Unreleased 段，待下次正式发行时按新增能力升 API 次版本。

**1.6.0 发行重锚（2026-11-23）**：Vsidian 1.9.0 发行块公式槽，宿主的 `ADDON_API_VERSION` 从 1.5.0 升到 1.6.0，台账追加一条发行记录。以含这两项的发布提交 `cf782870b5e303fe3e6620d9b287660184545ce5` 重新锚定；保留已有公开签名、历史台账和检查规则。

**全文嵌入预览候选重锚**：`e07cdd98b476a5dfa5627433e00725c0c677176a` 在 `AddonSdkRefViewsFacet` 追加可选的 `registerMarkdownPreview`，既有浮窗和组件容器嵌入签名与语义不变。旧基线可信复验通过，候选检查仅报告该 facet 的声明变化（`out/preview-api-before-anchor.log`）。按功能提交重锚，保持发行台账、版本常量与检查器不变。

**1.7.0 发行重锚（2026-11-26）**：Vsidian 1.10.0 发行全文嵌入预览。发布提交 `9cb968dae898f9bb09d84f7019a59f69602f5e60` 将宿主 `ADDON_API_VERSION` 升至 1.7.0，并追加一条发行记录。因版本常量受声明校验，从该提交重新生成基线；保留既有接口签名、历史台账和检查规则。

**通用 Markdown 导出转换器候选重锚（2026-12-02）**：功能提交 `c85b181c01452ed29c5c401700b5d335abb5155e` 在宿主 `AddonEnableContext` 追加只读 `exportConverters`（1.8.0 草案），并新增 `export-converters` 清单条目、`src/shared/addonExportApi.ts` 公开契约、开发者指南与消费样例。既有成员、语义与发行台账无删减；旧基线（锚 `9cb968d`）可信复验通过，重锚前候选检查 9/10 项通过，仅 `signatures` 如实报告 `AddonEnableContext` 签名文本变化 2 项（`addon-definition` 与 `themes-register` 两个入口共享该接口）。按字节冻结规则从已提交并变基至分支可达祖先的对象 `c85b181c01452ed29c5c401700b5d335abb5155e` 显式发射新基线（38 条目 / 7 组 / 8 条发行台账），基线与本说明另笔提交在其后；保持 `ADDON_API_VERSION` 为 `1.7.0`、能力记入 `CHANGELOG-API.md` Unreleased，不修改检查器或发行台账，待下次正式发行时按新增能力提升 API 次版本。

**1.8.0 发行重锚（2026-12-03）**：Vsidian 1.14.0 发行通用 Markdown 导出转换器（`exportConverters`）。发布提交 `05d44c8f02d98563f22b51c49e6f0d0e4a6a61b0` 将宿主 `ADDON_API_VERSION` 升至 1.8.0，更新 `export-converters` 条目发行口径与 `introduced`，并追加 1.8.0 发行记录。重锚前检查如实报告 `ADDON_API_VERSION` 声明变更与 `export-converters` `modes` 语义改写两项（`out/test/1.8.0-pre-reanchor.log`）。从该提交重新发射基线（38 条目 / 7 组 / 9 条发行台账 / 23 签名模块）；保留既有接口签名、历史台账和检查规则。

**组件设置跳转重锚（V08 / #792，2026-12-12）**：功能提交 `51b5e30a7219055401e38587fcdcddfdbe06d1f5` 在 `VsidianAddonPageSdk` 增加可选 `settingsNavigation`，在 `AddonSettingsContextFacet` 增加可选 `revealTarget`。旧锚点 `05d44c8f` 可信复验通过，重锚前仅这两处声明触发 `signature-declaration-changed`（`out/test/v08/preanchor.json`）。按字节冻结规则从功能提交重新发射，新增 `page-settings-navigation` 条目，共 39 条目、7 组、23 签名模块。保留原有调用、9 条版本记录和检查规则；宿主 API 仍为 1.8.0，新能力记入 Unreleased。

**运行资源接口重锚（2026-12-12，#797）**：功能提交 `2ef61268d31b4dd6b27bba9752302cbc16889733` 在 `AddonSetupContext` 和 `AddonEnableContext` 增加只读可选的 `runtimeResources`，登记稳定面 `runtime-resources`。旧锚 `05d44c8f` 可信复验通过；变更前后比较只有签名文本检查失败（`out/test/v06-check-compat.log`）：`addon-definition` 两个上下文各一处，`themes-register` 与 `export-converters` 共享运行上下文各一处。其他分项通过，旧成员与生效条件均保留。按字节冻结规则从上列已提交对象发射 bootstrap 基线（39 条目、7 组、24 签名模块、9 条发行台账）。不改检查器或已发行记录；宿主 API 仍为 1.8.0，本项列入 Unreleased。

**运行资源与设置定位的组合重锚**（V06 / #797、V08 / #792，2026-12-12）：以合并提交 `28fd66b68636a4f7b5d393e88de735660f3d1673` 为 bootstrap 锚点，同时保护 `runtime-resources` 与 `page-settings-navigation`。两份原基线均从各自 Git 对象复验通过；对比组合实现，只有签名文本检查失败：

- 相对 V08（`51b5e30a`），V06 为两个宿主上下文增加可选 `runtimeResources`，涉及三个条目、四处声明引用。
- 相对 V06（`2ef61268`），V08 为页面 SDK 和设置上下文分别增加可选 `settingsNavigation`、`revealTarget`，涉及两个条目、两处声明引用。

两份报告见本轮 `out/test/merge-v06-v08/preanchor-v08.json` 与 `preanchor-v06.json`。按字节冻结规则单独发射组合基线（40 条目、7 组、24 个签名模块），保留 9 条版本记录和原有检查规则。两项能力均列入 Unreleased，已发行 API 仍为 1.8.0。

**自绘设置控件重锚**（V09 / #799，2026-12-12）：功能提交 `ab2b3623f23355981ae1d27e100db53648589ecd` 为 `VsidianAddonPageSdk` 追加可选的 `settingsControls`，并以 `page-settings-controls` 登记独立的设置页控件声明。旧基线 `28fd66b6` 可信复验通过；候选比较仅该 SDK 声明触发 `signature-declaration-changed`（`out/test/v09/preanchor.json`）。从功能提交发射新基线，复验 41 条目、7 组、25 个签名模块，兼容检查十项通过。旧调用、9 条发行记录、检查器与版本常量均不变；新增能力列入 Unreleased。

**按围栏来源读取与授权重锚**（V04 / [#796](https://github.com/ONEGAYI/vsidian/issues/796)，2026-12-12）：功能提交 `1b75e1f6d2497d917750869be93a5ed8efc7c996` 增加 `renderer-references` 条目。旧锚 `28fd66b6` 从 Git 对象复验通过，候选比较仅报告 `renderers-register` 三处声明变化：`AddonRenderersFacet.references`、`AddonRendererRegistration.usesSource` 和取图第三参数、`AddonRendererMountContext.source`（`out/test/v04/preanchor.json`）。这些均为可选项；未选择的提供者仍使用原调用方式。按字节冻结规则从功能提交重新发射 bootstrap 基线，复验及十项兼容检查通过（41 条目、7 组、25 个签名模块）。保留 9 条版本台账、1.8.0 版本常量与原检查规则，新增能力列入 Unreleased。

**围栏来源与自绘设置控件的组合重锚**（V04 / #796、V09 / #799，2026-12-12）：以合并提交 `9b2b985bf8ba5147357dca055435158ae28d83e2` 为 bootstrap 锚点，同时保护 `renderer-references` 和 `page-settings-controls`。两份旧基线均从 Git 对象复验通过；组合实现与它们的差异仅触发签名文本检查：

- 相对 V09（`ab2b3623`），V04 扩展 `AddonRenderersFacet`、`AddonRendererRegistration` 和 `AddonRendererMountContext`，新增的来源能力与取图参数均为可选项。
- 相对 V04（`1b75e1f6`），V09 为 `VsidianAddonPageSdk` 增加可选的 `settingsControls`。

两份原始比较报告为 `out/test/merge-v04-v09/preanchor-v09.json` 与 `preanchor-v04.json`。按字节冻结规则单独发射组合基线（42 条目、7 组、26 个签名模块），保留 9 条版本记录与原有检查规则。两项能力均列入 Unreleased，已发行 API 仍为 1.8.0。

**系统工具路径重锚**（V11 / #801，2026-12-12）：功能提交 `887f08c4899513358c3665a0e02c925f7909296f` 为 `AddonSetupContext` 增加可选 `tools`，为 `AddonSettingsControlsFacet` 增加可选 `toolPicker` 和 `resource` 的工具名重载，保留原有调用方式。旧锚 `ab2b3623` 复验通过，候选仅签名文本校验失败（`out/test/v11/preanchor.json`，两个声明、三个条目引用）。从功能提交单独发射基线，新增 `tool-paths`，保护 42 条目、7 组、26 个声明模块；基线复验与兼容检查十项通过。检查器、9 条发行记录与宿主 API 1.8.0 不变，新增能力记入 Unreleased。

**系统工具路径与围栏来源的组合重锚**（V11 / #801，2026-12-12）：以合并提交 `08d7cdfa4b816d1f1d244d4d92999fecf88d6886` 为 bootstrap 锚点，同时保护 `tool-paths`、`renderer-references` 和已有的 `page-settings-controls`。两份原基线均从各自 Git 对象复验通过，对比组合实现时仅签名文本检查报告差异：

- 相对 V04/V09（`9b2b985b`），V11 扩展 `AddonSetupContext` 和 `AddonSettingsControlsFacet`，涉及三个条目中的三处签名引用。保留原有工具行的 `status` 与 `configure` 调用方式。
- 相对 V11（`887f08c4`），V04 为 `AddonRenderersFacet`、`AddonRendererRegistration` 和 `AddonRendererMountContext` 增加可选来源能力。

原始比较见 `out/test/merge-v11/preanchor-v04v09.json` 与 `preanchor-v11.json`。组合基线按字节冻结规则单独发射，含 43 条目、7 组、27 个声明模块。9 条版本记录、完整性清单、检查器和已发行 API 1.8.0 保持不变。

**围栏别名与大小写重锚**（V10 / [#800](https://github.com/ONEGAYI/vsidian/issues/800)，2026-12-12）：旧锚 `9b2b985b` 从 Git 对象复验通过。候选比较仅有三处 `signature-declaration-changed`（`out/test/v10/preanchor.json`）：`AddonRendererProviderInfo` 追加可选的别名和匹配方式，`AddonRenderersFacet.register` 返回保留 `dispose` 并可选更新别名的句柄，`selectEffectiveRenderers` 为选择加入的提供者增设可选的其他拼写选择表。原有精确注册、内置 Mermaid 和按语言首选的消费回归通过。

从功能提交 `3133797b727fbd58d305041ff1fdd872f08ed57b` 独立发射 bootstrap 基线，纳入 `renderer-aliases`，复验 43 条目、7 组、26 个签名模块与 9 条版本记录；兼容检查十项通过。新能力列入 Unreleased，保留 API 1.8.0、既有发行记录和检查规则。

**围栏别名与系统工具路径的组合重锚**（V10 / #800，2026-12-12）：以合并提交 `4048e3a17228fd1b443f9f0499594c62a8d43b3d` 为 bootstrap 锚点，同时保护 `renderer-aliases` 与 `tool-paths`。两份旧基线均从原 Git 对象复验通过。组合后仅签名文本检查报告差异：

- 相对 V11（`08d7cdfa`），V10 扩展 `AddonRenderersFacet`、`AddonRendererProviderInfo` 和 `selectEffectiveRenderers`，原精确匹配和按来源取图仍可使用。
- 相对 V10（`3133797b`），V11 扩展 `AddonSetupContext` 和 `AddonSettingsControlsFacet`，涉及三处签名引用。原工具行不要求登记工具名。

原始比较见 `out/test/merge-v10/preanchor-v11.json` 与 `preanchor-v10.json`。按字节冻结规则独立发射组合基线，含 44 条目、7 组、27 个声明模块。9 条版本记录、完整性清单、检查器和已发行 API 1.8.0 保持不变。

**围栏依赖订阅与缓存分区重锚**（V14 / [#804](https://github.com/ONEGAYI/vsidian/issues/804)，2026-12-12）：功能提交 `679a52f08ec3411017c13c4517dafd181a2de90d` 增加 `renderer-dependencies` 条目。旧锚 `9b2b985b` 从 Git 对象复验通过，候选比较只有 `renderer-references` 的 `AddonRendererReferences` 签名文本不同（`out/test/v14/preanchor.json`）：追加可选 `watch`、`cachePartition`，原调用方式及生效条件不变。从功能提交发射 bootstrap 基线并复验，通过十项兼容检查（43 条目、7 组、26 个签名模块）。保留 9 条版本记录、1.8.0 版本常量和原检查规则，新增能力列入 Unreleased。

**围栏依赖与别名的组合重锚**（V14 / #804，2026-12-12）：从合并提交 `b9afca380b793cbe184740c78f1892fcc1905919` 发射 bootstrap 基线，合并 `renderer-dependencies`、`renderer-aliases` 和 `tool-paths`。两份旧基线均从原 Git 对象复验通过，组合实现只有签名文本检查报告差异：

- 相对 V10 集成基线（`4048e3a1`），V14 为 `AddonRendererReferences` 追加可选的 `watch` 和 `cachePartition`。
- 相对 V14（`679a52f0`），V10 扩展提供者、渲染注册与选择，V11 扩展组件登记与设置控件，合计六处声明引用。既有精确注册与不订阅的渲染器仍按原方式使用。

比较报告见 `out/test/merge-v14/preanchor-v10.json` 与 `preanchor-v14.json`。按字节冻结规则单独重锚，保护 45 条目、7 组、27 个声明模块。9 条版本记录、完整性清单、检查器与已发行 API 1.8.0 不变。

**按来源执行程序重锚**（V12 / [#802](https://github.com/ONEGAYI/vsidian/issues/802)，2026-12-12）：功能提交 `ae5fa18d73850d2942b6db74a59646d6e13f8ee3` 增加 `renderer-execution` 条目。旧锚点 `08d7cdfa` 可信复验通过；候选比较仅报告 `AddonToolManager.register` 的可选配置参数与 `AddonRenderersFacet.execution` 可选成员两处声明变化（`out/test/v12/preanchor.json`）。单参数登记仍只检测路径，不增加执行权；旧渲染器无需改动。从功能提交独立发射 bootstrap 基线，复验 44 条目、7 组、28 个签名模块，兼容检查十项通过。保留 9 条历史台账、已发行 API 1.8.0 和全部检查规则，新增能力记入 Unreleased。

**受控执行与围栏依赖的组合重锚**（V12 / #802，2026-12-12）：从合并提交 `4e044547ca73f495bdea877b074b07930a400657` 发射 bootstrap 基线，同时保护受控执行、围栏别名和依赖订阅。两份旧基线均从各自 Git 对象复验通过；对比组合实现时，只有签名文本检查报告差异：

- 相对 V14 集成基线（`b9afca38`），V12 增加工具登记的可选配置和渲染器的可选执行入口。原单参数登记不获得执行权。
- 相对 V12（`ae5fa18d`），V10 的别名选择及 V14 的订阅、分区共涉及四处声明。渲染器沿用原注册方式也能继续工作。

原始报告见 `out/test/merge-v12/preanchor-v14.json` 与 `preanchor-v12.json`。按字节冻结规则单独重锚，保护 46 条目、7 组、28 个声明模块。保留 9 条版本记录、完整性清单、检查器及已发行 API 1.8.0。

**围栏输出预检重锚**（V16 / [#806](https://github.com/ONEGAYI/vsidian/issues/806)，2026-12-12）：功能提交 `0992f5460c55e3f0313d5409c41bf9c3b6aabd0d` 在 `export-converters` 增加可选的 `supportsPreflight`、`preflight` 和请求中的 `location`、`output`，声明校验只允许围栏转换器选择加入。旧锚 `b9afca38` 从 Git 对象复验通过，候选比较仅报告这四处签名文本变化（`out/test/v16/preanchor.json`）。旧提供者不必声明需求，原有调用、格式和会话条件不变。

按字节冻结规则从功能提交独立发射 bootstrap 基线，新增 `export-preflight`，复验 46 条目、7 组、28 个签名模块与 9 条版本记录，十项兼容检查通过。保留检查器与已发行 API 1.8.0，新增能力记入 Unreleased。

**输出预检与受控执行的组合重锚**（V16 / #806，2026-12-12）：以合并提交 `c1052eed6dd854ca1dea93d6451f8678f802250e` 为 bootstrap 锚点，同时保护 `export-preflight` 和 `renderer-execution`。两份原基线均已从各自 Git 对象复验。组合后仅签名文本检查报告差异：

- 相对 V12 集成基线（`4e044547`），V16 扩展了转换请求、转换器声明、登记上下文及声明校验。预检由围栏转换器选择加入，旧提供者沿用原流程。
- 相对 V16（`0992f546`），V12 增加可选的工具登记配置与渲染器执行入口。单参数登记仍只检测程序，不授予执行权。

原始比较见 `out/test/merge-v16/preanchor-v12.json` 与 `preanchor-v16.json`。按字节冻结规则独立重锚，保护两侧 47 个条目的并集，覆盖 7 组、28 个声明模块。9 条版本记录、完整性清单、检查器及已发行 API 1.8.0 不变。

**自定义运行资源来源重锚**（V09 / #799、V06 / #797，2026-12-12）：功能提交 `6599a450fc9c6f5389be0396a52e405283db44e6` 为 `AddonResourceManager` 增加可选的 `setCustomSource`，并在 `runtime-resources.autoRules` 说明显式来源与自动候选的区别。旧锚 `c1052eed` 可信复验通过；候选比较只报上述签名与语义文本两处变化（`out/test/v09src/preanchor.json`）。由功能提交独立发射基线，仍为 47 条目、7 组、28 个签名模块、9 条版本记录，复验及十项兼容检查通过。保留旧调用、检查器和发行台账，能力列入 Unreleased。

**从渲染诊断定位源码**（V04 / #796、Block Renderers R09，2026-12-12）：旧锚 `6599a450` 可信复验通过，候选仅 `renderers-register` 的 `AddonRendererMountContext` 新增可选 `revealLine` 引起签名文本变化。原调用方式与生效条件不变。由功能提交 `452cfb7bca7f09df6fb66cb13ddd5b2560997143` 独立发射基线（47 条目、7 组、28 个签名模块），复验与十项兼容检查均通过。新增能力列入 Unreleased，保留 9 条发行记录、API 1.8.0 与检查规则。

**程序链缓存身份**（V12 / #802、Block Renderers R10，2026-12-12）：旧锚 `452cfb7b` 复验通过；候选只报告 `AddonExecutionQuery` 与 `AddonExecutionResult` 的签名文本变化，后者在预检与受控执行中共用。可选的 `engineKey` 参与程序版本比对，不改变原调用和权限。由 `493136ba540b5c1d43e5d21aa0dd88b83aec7dd6` 重新发射基线，复验及十项兼容检查通过（47 条目、7 组、28 个签名模块）。保留 API 1.8.0、9 条发行记录和检查器，新增项列入 Unreleased。

**运行文件和权限管理入口**（#799、#801，2026-12-12）：旧锚 `493136ba` 可信复验通过，候选报告三处声明文本差异：`AddonSettingsControlsFacet.managePermissions`、`AddonToolState.missingRuntime` 均为可选项，`AddonToolManager` 仅更新 `check` 的注释。由 `fe2024089434a57bdfeaa73a3c6305fd5b640b18` 发射新基线，复验和十项兼容检查通过，保持 47 个条目、7 组、28 个签名模块及 9 条发行记录。保留 API 1.8.0 及检查规则，新增能力列入 Unreleased。

**1.9.0 发行重锚（2026-12-13）**：Vsidian 1.18.0 正式发行本周期合入的图形渲染公共服务与设置控件稳定能力（`runtimeResources`、`setup.tools`、`settingsNavigation`、`settingsControls`、`renderers.references`、`renderers.execution`、`aliases`/`caseInsensitive`、`exportConverters.supportsPreflight`）。发布准备提交 `cb6da407a58feeea69d9cf2eca8c187b016e97ac` 将宿主 `ADDON_API_VERSION` 升至 1.9.0，将本周期 6 处带「开发中」标注的 `introduced` 转正为 `API 1.9.0`，并追加 `1.9.0` 发行台账记录。重锚前旧锚 `fe202408` 可信复验通过，兼容检查 9/10 通过、仅如实报告 `ADDON_API_VERSION` 声明文本变更 1 项（`out/test/1.9.0-pre-reanchor.log`）。按字节冻结规则从发布准备提交重新发射 bootstrap 基线（47 条目 / 7 组 / 10 条发行台账 / 28 签名模块），保留既有接口签名、历史台账和检查规则。

**Live 围栏来源生命周期重锚**（[PR #832](https://github.com/ONEGAYI/vsidian/pull/832)，2026-12-14）：旧锚 `cb6da407` 从 Git 对象复验通过，变更后仅 `renderer-references.lifecycle` 报 `semantics-text-changed`。原挂载可在围栏外编辑时跨文档版本接收结果和依赖通知，不能跨围栏、挂载或授权复用；阅读与取图仍固定版本。此次延长同一来源的有效期，不增加权限或移除接口，按兼容性修订记入 Unreleased，随下次发行升 API 次版本。本次保留 API 1.9.0 和 10 条历史台账。从 `2b28c4713843ae23237d3c1ee733fcc6ae5131e1` 独立发射 bootstrap 基线，仅锚点和该语义字段变化。47 条目、28 个签名模块复验一致，十项兼容检查通过；检查器与豁免规则不变。

**动态安装文件清单重锚**（2026-12-14）：旧锚 `2b28c471` 的 Git 对象复验通过，候选仅触发 `renderer-execution.autoRules` 语义追加和 `AddonToolManager` 签名扩展。可选 `registerDynamic` 不改变旧登记形状；动态文件与固定项共用路径、数量、体积和身份校验，清单变化使原授权与缓存分区失效。从实施提交 `89d6c9c1de3ae746aadff25da03939ef097c67df` 发射基线，保护新入口及其约束。不改检查器和豁免，API 1.9.0 与历史台账不变，新增能力记入 Unreleased。

**1.10.0 发行重锚（2026-12-14）**：Vsidian 1.21.0 正式发行 `setup.tools.registerDynamic`（#834）与 Live 围栏来源跨文档版本延续语义修订（#832）。发布准备提交 `62d00bd51bb07921f814ceb9885368e8334f3655` 将宿主 `ADDON_API_VERSION` 升至 1.10.0，并追加 `1.10.0` 发行台账记录。重锚前旧锚 `89d6c9c1` 可信复验通过，兼容检查 9/10 通过、仅如实报告 `ADDON_API_VERSION` 声明文本变更 1 项。按字节冻结规则从发布准备提交重新发射 bootstrap 基线（47 条目 / 7 组 / 11 条发行台账 / 28 签名模块），保留既有接口签名、历史台账和检查规则。

**组件 Callout 类型登记重锚**（C01 / [#862](https://github.com/ONEGAYI/vsidian/issues/862)，2026-12-16）：旧锚 `62d00bd5` 从 Git 对象复验通过，候选只报告 `AddonEnableContext` 新增可选 `callouts` 的四处声明引用变化（`addon-definition`、`themes-register`、`export-converters`、`runtime-resources`，报告 `out/test/c01/preanchor.json`）。原有调用不要求登记类型。从功能提交 `779ab646454a94a0d3bbabf949f061c581a4c00d` 单独发射 bootstrap 基线，纳入 `callouts-register` 的接口和语义。复验 48 条目、7 组、29 个声明模块，十项兼容检查通过。保留 11 条历史台账、API 1.10.0 和检查器，新增能力列入 Unreleased。

**输入联想 S02 分支重锚**（#865，2026-12-16）：旧锚 `62d00bd5` 从 Git 对象复验通过；新增 `suggestions-register` 后，旧基线仅报告 `VsidianAddonPageSdk` 增加可选成员 `suggestions` 的签名文本变化。保留旧 SDK 可赋值性，从功能提交 `32d01403cf7d31643cea3692427116b6e5b3c3ef` 重新发射 bootstrap 基线，覆盖 48 个条目和 29 个签名模块。新锚复验及十项兼容检查通过。保留 API 1.10.0、11 条历史台账和检查规则；能力记入 Unreleased。

**输入联想与 Callout 类型登记组合重锚**（S02 / #865、C01 / #862，2026-12-16）：两份分支基线均从原 Git 对象复验。组合树相对 C01（`779ab646`）只新增页面 SDK 可选的 `suggestions`，相对 S02（`32d01403`）只新增宿主 `AddonEnableContext.callouts` 可选成员的四处声明引用。原始比较见 `.scratch/merge26/s02-stage2-pre.json` 和 `.scratch/merge26/s02-stage3-pre.json`。从合并提交 `8804fd46685a99f8473ce1b7ce3e0cc21d6f416f` 独立发射 bootstrap 基线，同时保护两项登记能力。复验 49 个条目、7 组、30 个声明模块，含实验登记和逐项移除规则的 11 项检查通过。保留原有调用方式、API 1.10.0、11 条发行台账及完整性清单。

**输入联想 S05 分支重锚**（#870，2026-12-16）：旧锚 `8804fd46` 复验通过。候选仅报告 `AddonSuggestionRegistration` 签名变化：查询增加第二参数与异步返回形态，并开放可选按键和确认回调。旧版单参数数组查询注册仍可编译，Emoji 样例在浏览器和 VS Code 1.82.3 通过。由 `990eac31367f732724dea2145a100bae3ea1930b` 发射新基线，纳入 `suggestions-actions` 的查询、阶段、动作和过期保护语义。50 条目、30 个签名模块、11 条台账复验一致，11 项兼容检查通过；版本和门禁规则未改变。

**联想触发与语法快照重锚**（S03 / #869，2026-12-16）：旧锚 `8804fd46` 已从 Git 对象复验。仅 `suggestions-register` 出现六项预期变化：目标、模式、坐标、错误语义及 `AddonSuggestionRegistration`、`AddonSuggestionContext` 的声明扩展（`out/test/s03/preanchor.json`）。原字面前缀仍可用；单选区和移入需主动声明，专用键不改变自动触发条件。从功能提交 `6fb634aadc2a8e44b8d7148a4f6ab347fae1c53c` 独立发射 bootstrap 基线，49 个条目、30 个声明模块、11 条历史版本记录复验一致，11 项兼容检查通过。保留 API 1.10.0 与原门禁，新增能力记入 Unreleased。

**语法触发与异步会话组合重锚**（S03 / #869、S05 / #870，2026-12-16）：两侧原锚均从 Git 对象复验。相对 S05（`990eac31`）只报告 S03 已说明的六项变化；相对 S03（`6fb634aa`）只报告 S05 增加查询参数、结果形态及可选动作的 `AddonSuggestionRegistration` 签名变化（`.scratch/merge26/s03-stage2-pre.json`、`.scratch/merge26/s03-stage3-pre.json`）。从组合提交 `5a64c69dc06f1f43e5e1746459d6eec8751942ed` 独立发射 bootstrap 基线，保护触发上下文和会话动作，原字面前缀与单参数同步查询仍可用。50 个条目、30 个签名模块和 11 条历史记录复验一致，11 项检查通过。保留 API 1.10.0 与原门禁。

**输入联想 S06 分支重锚**（#873，2026-12-16）：旧锚 `990eac31` 复验通过，候选仅报告四处签名扩展：注册的可选 `controls`、候选的可选 `preview`、查询和动作的可选 `filter`。旧列表与阶段调用照常工作。由 `b52c640240ef5ed8cd986fb9f68d5e2759b35c6d` 发射 bootstrap 基线，覆盖组合控件及焦点、取消和输入法语义。51 条目、30 个声明模块和 11 条发行台账复验一致，11 项兼容检查通过；保留版本号与检查规则。

**联想控件与语法触发组合重锚**（S06 / #873、S03 / #869，2026-12-16）：两侧原锚均已从 Git 对象复验。组合树相对 `5a64c69d` 只新增 `controls`、`preview` 和两处 `filter` 的可选签名；相对 `b52c6402` 只报告 S03 的触发声明、上下文及已说明的四处语义扩展（`.scratch/merge26/s06-stage2-pre.json`、`.scratch/merge26/s06-stage3-pre.json`）。从合并提交 `25ff5c84f9d503b01f1c2fb70cec742bfe0793c8` 独立发射 bootstrap 基线，保留无控件的原有列表。51 个条目、30 个签名模块和 11 条历史记录复验一致，11 项兼容检查通过。API 1.10.0 和门禁不变。

**双链文件联想 W01 分支重锚**（#874，2026-12-16）：原锚 `990eac31` 复验通过。对比报告 `out/test/w01/preanchor.json` 只标记四处声明文本变化：`AddonSuggestionItem` 和 `AddonSuggestionQuery` 新增可选的 `wikilink`，`AddonSuggestionAction` 允许委托明确确认，`AddonSuggestionRegistration` 补充默认确认的注释。由 `1e5725cce17d04a8e69f64a2bf3e26309890546e` 发射 bootstrap 基线，纳入 `wikilink-files` 身份与作用域约束，保留 API 1.10.0、11 条历史台账与检查器。51 条目、30 个声明模块复验及 11 项兼容检查通过；原单参数样例和新 SDK 重排样例均经浏览器验证。

**双链文件服务与联想组合重锚**（W01 / #874、S03 / #869、S06 / #873，2026-12-16）：双向复验后，相对 `25ff5c84` 仅注册说明、文件凭据、查询和确认动作四处签名变化，相对 `1e5725cc` 仅 S03 的四处触发语义及 S03、S06 共五处声明扩展（`.scratch/merge26/w01-stage2-pre.json`、`.scratch/merge26/w01-stage3-pre.json`）。从合并提交 `3c8189b892ad3f3e2d93d2398ffc5a653ffdff38` 独立发射 bootstrap 基线，保留同步列表、上下文与可选控件，同时保护 `wikilink-files`。52 个条目、30 个签名模块和 11 条历史记录复验一致，11 项兼容检查通过。API 1.10.0 和检查规则不变。

**联想正文临时预览 E03 分支重锚**（#876，2026-12-16）：旧锚 `990eac31` 复验通过。候选只报告 `AddonLoadManifest.experimental` 和 `VsidianAddonPageSdk.experimental.suggestionPreview` 两个可选成员引起的声明变化（`out/test/e03/preanchor.json`）。已登记的五个实验入口保留原装配条件；新入口按当前组件声明装配。`suggestionPreview` 1.0.0 使用独立实验登记表，首发为 `pending`。生成参考的版本指引改指跟踪表，避免把新入口指向旧台账；交付测试仅在隔离仓库模拟新入口随包和首发回执。自功能提交 `91eda90d5aff7e5da66a49539afa201da8395d0c` 发射基线，复验 51 条目、30 个签名模块、11 条台账，兼容检查 11 项及契约测试 85 例通过。保留 API 1.10.0、真实发行证据与检查规则。

**正文预览与联想平台组合重锚**（E03 / #876，2026-12-16）：两侧原锚均已复验。相对 `3c8189b8` 只有装载清单 `experimental` 和页面 SDK `suggestionPreview` 两处可选声明变化；相对 `91eda90d` 只有 S03 的四处触发语义和 S03、S06、W01 组合的六处联想声明扩展（`.scratch/merge26/e03-stage2-pre.json`、`.scratch/merge26/e03-stage3-pre.json`）。从合并提交 `0f6179b56c3b51f5aaa1305058507eb6bffdc244` 独立发射 bootstrap 基线，保护 53 个条目、30 个声明模块，11 项检查通过。稳定 API 1.10.0、11 条发行记录及既有随包证据不变；`suggestionPreview` 1.0.0 仍待首次发布。

**双链标题联想 W02 分支重锚**（#878，2026-12-16）：原锚 `3c8189b8` 从 Git 对象复验通过，比较报告 `out/test/w02/preanchor.json` 仅标记 `AddonSuggestionItem`、`AddonSuggestionQuery` 的可选 `wikilink` 增加标题分支。按 `stage` 缩窄后继续调用原 `files`，标题使用 `headings`。分别以 SDK 样例和 VS Code 1.82.3 验证重排、原面板转阶段及未保存目标。由 `00aee3366659c4b82db49b52fc14f705e3ba371c` 发射 bootstrap 基线，纳入 `wikilink-headings`。53 条目、30 个声明模块复验一致，11 项兼容检查通过；API 1.10.0、11 条台账和检查器不变。

**双链标题查询与正文预览组合重锚**（W02 / #878、E03 / #876，2026-12-16）：两侧原锚均已复验。相对 `0f6179b5` 只扩展候选与查询的 `wikilink` 标题分支；相对 `00aee336` 只增加装载清单与 SDK 的可选实验入口（`.scratch/merge26/w02-stage2-pre.json`、`.scratch/merge26/w02-stage3-pre.json`）。从合并提交 `44cc0fd71600d1cd29f93594ca1a7d207815e9e1` 发射 bootstrap 基线，保护 `wikilink-headings` 与 `suggestion-preview-experimental`。54 条目、30 个签名模块和 11 条历史记录复验一致，11 项兼容检查通过。稳定 API 1.10.0、首发证据和门禁规则不变。

**输入联想管理验证关联重锚（#872）**：`suggestions-register` 增补用途仲裁与切换的 `keymap` 承诺。旧锚点对工作树的兼容检查通过，但隔离候选按锚点收集验证文件，缺少 `test/unit/suggestionPreferences.test.ts` 和 `test/browser/settingsPage.mjs`。从组合提交 `5d333e7a1964940d1c3ba723aa7f6b1197b65742` 重发 bootstrap，收齐两份关联并复验候选恢复态；54 个条目、30 个声明模块和 11 条发行历史不变。

**联想分栏与网格分支重锚**（E01 / #877，2026-12-16）：旧锚 `25ff5c84` 从 Git 对象复验通过。候选仅报告两处可选字段扩展：装载清单的 `experimental` 传递宿主核准的声明，页面 SDK 的 `experimental.suggestionLayout` 提供布局；旧组件不声明也能使用原列表。由实现提交 `43d9a9899281a3ad51ca7e0f36032a01e9a8b83f` 独立发射 bootstrap 基线，52 条目、31 个声明模块和 11 条历史记录复验一致，11 项兼容检查通过。保留 API 1.10.0 和门禁；新实验只登记待首发，不回填既有发行或代替维护者复核。

**联想网格与临时预览组合重锚**（E01 / #877、E03 / #876，2026-12-16）：两侧原锚 Git 对象复验通过。对比 `5d333e7a` 仅新增 SDK 可选布局入口；对比 `43d9a989` 仅涉及 SDK 可选预览入口及双链文件、标题的四处联想声明扩展（`.scratch/merge26/e01-stage2-pre.json`、`.scratch/merge26/e01-stage3-pre.json`）。从组合提交 `0053c32135d1eed7f1ddb3372ed507e666daa4ae` 重发 bootstrap，55 条目、31 个声明模块、11 条历史记录复验一致，11 项兼容检查通过。稳定 API 1.10.0 和发行证据不变；两个实验入口分别登记为待首发。

**双链块联想 W03 分支重锚**（#880，2026-12-16）：原锚 `44cc0fd7` 从 Git 对象复验通过。`out/test/w03/preanchor.json` 只标记 `AddonSuggestionItem` 和 `AddonSuggestionQuery` 的可选 `wikilink` 增加块分支。由功能提交 `397766a2bc030c73bd5e13df43135595aa16d4e4` 发射 bootstrap 基线，纳入 `wikilink-blocks` 的只读查询与受控补写语义。SDK 重排、真宿主同文合笔、跨文档撤销及提前取消收尾通过。55 条目、30 个声明模块复验一致，11 项兼容检查通过；保留 API 1.10.0、11 条历史台账与原检查器。

**双链块联想与实验布局组合重锚**（W03 / #880、E01 / #877，2026-12-16）：已验证两侧 Git 锚点。相对 `0053c321` 只扩展 `AddonSuggestionItem` 与 `AddonSuggestionQuery` 的块分支，相对 `397766a2` 只增加 `VsidianAddonPageSdk` 的可选布局入口（`.scratch/merge26/w03-stage2-pre.json`、`.scratch/merge26/w03-stage3-pre.json`）。自组合提交 `a2e2ba315852c423faf3760e1e934fc663d5752f` 重发 bootstrap，56 条目、31 个签名模块、11 条历史记录复验一致，11 项兼容检查与隔离候选恢复态通过。稳定 API 1.10.0、实验登记与发行证据不变。

**联想槽位与面板自绘分支重锚**（E02 / #879，2026-12-16）：旧锚 `0053c321` 从 Git 对象复验通过，候选仅报告 `VsidianAddonPageSdk.experimental` 增加可选的 `suggestionRender`（`out/e02/preanchor.json`）。从功能提交 `0e6ddc973ee5840df8b49d1c36e21b8a3af16f73` 发射 bootstrap 基线，纳入自绘槽、绘制帧、挂载与注册声明。新锚 56 条目、31 个声明模块、11 条台账复验一致，兼容检查 11 项及契约测试 85 例通过。实验版本 1.0.0 待首次随包，保留 API 1.10.0、历史发行记录和门禁规则。

**联想自绘与双链块查询组合重锚**（E02 / #879、W03 / #880，2026-12-16）：已验证两侧 Git 锚点。相对 `a2e2ba31` 仅 SDK 增补 `suggestionRender` 可选入口；相对 `0e6ddc97` 仅 `AddonSuggestionItem` 与 `AddonSuggestionQuery` 增补双链块分支（`.scratch/merge26/e02-stage2-pre.json`、`.scratch/merge26/e02-stage3-pre.json`）。从组合提交 `3125d083412828ba13e2f6c62cb58bfe1f815995` 发射 bootstrap，57 条目、31 个声明模块、11 条历史记录复验一致，11 项兼容检查与隔离候选恢复态通过。稳定 API 1.10.0 不变；自绘、布局和正文预览独立登记待首发。

## CI 接线（代码侧，已交付）

`.github/workflows/ci.yml` 新增独立 job **`addon-api-contract`**（job 名即 required status check 的 context 名），与 `style-contract` 同序同型——**先证检查器可信，再信检查结果**：

| 序 | 步骤 | 作用 |
| --- | --- | --- |
| 1 | checkout（`fetch-depth: 0` + `fetch-tags: true`） | verify-baseline 需从 git 对象读锚点提交的清单与签名源原文；浅克隆两者皆缺 |
| 2 | `npm run check:addonapi:baseline` | 从 git 对象复验基线与锚定内容零差异——候选篡改基线在契约检查**之前**即失败；锚点不可达同样失败 |
| 3 | 变更暴露（写入 step summary） | 打印检查器 / 基线 / 清单 / 指南 / 门禁工作流相对 PR 基点的 diff 统计；变更不失败，但须在 PR 描述独立说明（重锚定与发行落账是显式动作） |
| 4 | `npm run check:addoncompat` | 全部契约检查，含实验入口登记与发行证据；不因复核日期经过而失败 |
| 5 | upload-artifact（`if: always()`） | 报告 `out/test/addon-api-compat-report.json` 无论成败均保留（名称带 attempt 号，防 rerun 覆盖） |

失败保留：契约检查失败时 job 失败，报告经 artifact `addon-api-contract-report-a<attempt>` 保留；verify-baseline 失败时后续步骤不执行，退出码与 stderr 为证据。

## 防绕过机制与诚实边界

候选分支（含自动编码代理）可修改工作流、检查器与基线本身。分层防线（每层边界如实声明）：

1. **git 锚定复验**（verify-baseline）：候选改基线 JSON 抹历史承诺 → 从锚点 git 对象重新派生比对，多一条少一条都失败。边界：候选同时改检查器（弱化复验逻辑）可绕过本地防线。
2. **变更可见性**（step summary + PR）：检查器 / 基线 / 清单 / 指南 / 工作流的变更在 PR Files changed 与 job summary 可见，配合「检查器/CI/基线变更须独立列出理由」约定，使静默替换需要显式评审放行。边界：可见性只是审查辅助，不构成强制。
3. **远端必需检查 + 分支保护**（根治，**待授权未配置**，见下节）：必需检查在 GitHub 服务端判定，候选删除 job 或使其失败都不能合并。

本地工作流无法对抗的组合（诚实记录）：候选删除 `addon-api-contract` job、删除检查器脚本或 `continue-on-error` 短路检查步骤。对抗手段只剩远端配置。

## 远端保护配置（待授权，未配置）

**当前状态（2026-10-08）**：远端必需检查名单（实读于 style-contract-gate.md 2026-09-27 记录）为 `["unit", "integration", "style-contract"]`——`addon-api-contract` **不在名单**。配置前，其失败只显示在 PR 状态区，**不阻塞合并**（不得表述为已阻止合并或已启用保护）。把本 job 加入必需名单需仓库 admin 权限与用户授权，方式二选一：

**方式一（GitHub UI）**：Settings → Branches → Branch protection rules → `main` → Require status checks to pass before merging → Search → 输入 `addon-api-contract`（需该 job 在默认分支至少成功运行一次后才可搜索到）→ 勾选加入 → Save changes。

**方式二（API，gh CLI）**：PUT 是**全量替换**——`contexts` 数组务必保留现有三项（遗漏即解除既有保护）：

```bash
gh api -X PUT repos/ONEGAYI/vsidian/branches/main/protection --input - <<'EOF'
{
  "required_status_checks": {
    "strict": false,
    "contexts": ["unit", "integration", "style-contract", "addon-api-contract"]
  },
  "enforce_admins": false,
  "restrictions": null,
  "required_pull_request_reviews": null
}
EOF
```

配置后核验（只读）：`gh api repos/ONEGAYI/vsidian/branches/main/protection --jq '.required_status_checks.contexts'` 应含四个 context。配置前其余保护项以当时实读值为准（PUT 全量替换，四个必填字段按实读值提供）。

## 负向演示证据（工单标志性要求）

可重复脚本 `node scripts/demoAddonApiGate.mjs`（退出码 0 = 全部符合预期），在系统临时目录构造隔离候选树与隔离 git fixture、真实运行检查器 CLI（与 CI job 同一入口），不触碰仓库工作树、不留破坏性提交：

| 场景 | 破坏 | 预期（均实测符合） |
| --- | --- | --- |
| A 删除接口 | 清单删条目 `manifest-declaration` | exit 1，`entry-missing` |
| A2 漏登实验入口 | 宿主新增 `untracked` 而公开条目、SDK 与登记表未同步 | exit 1，`experimental-registration` |
| B 收窄参数/结果 | 签名声明 `ADDON_IDENTITY_MANIFEST_VERSION = 1 → 2` | exit 1，`signature-declaration-changed` |
| C 改变只读/目标或故障语义 | 目标文本 + 语义文本改写 | exit 1，`purpose-changed` + `semantics-text-changed` |
| D 篡改基线 | 基线条目字段被改 | `--verify-baseline` exit 1，`baseline-entry-field-mismatch`（CI 第一道防线） |
| E 遗漏指南 | 删 `docs/addons/developer-guide.md` | exit 1，`guard-file-missing` |
| F 提前移除 | 旧声明满 29 天、新声明满 4 天且仅一个后续次版本、另一对象无声明、条目物理删除 | exit 1，逐项核对 `removal-too-early`、`removal-minor-span-insufficient`、`removed-without-deprecation` 和 `entry-missing` |
| G 两条基线路径 | 隔离 git fixture：bootstrap / release 发射→复验；篡改基线 | 两路径 exit 0/0；篡改 exit 1 |
| H 恢复态 | 真实仓库树原样 | exit 0 |

证据写入 `logs/addon-api-gate-demo-<日期>.md` 与失败报告 JSON 副本（logs/ 不入 git，重跑脚本即再生）。「候选删除检查步骤/工作流」的负向验证不可在本地自证——该组合由远端必需检查（待授权）对抗，见上节诚实边界。

## 汇总验证与人工验收

T14 分支的汇总回归——`npm run compile`、`npm run test:unit`（新增 45 例契约测试 + 既有防回归）、负向演示重放、`npm run check:stylecontract`（样式门禁独立仍绿）——结果与日志路径见本文档变更说明（提交正文）及 `out/test/t14-*.log`。自动化通过不代替人工验收；附加组件各票的人工验收缺口累积在 [manual-verification.md](manual-verification.md)，本票新增的待验项（远端配置授权、首个真实发行时的 release 落账演练）见票面 t14.md 回填。
