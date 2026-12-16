---
name: style-contract
description: 在 vsidian 仓库修改编辑器 webview 的 DOM、类名、属性、CSS 变量、主题、渲染依赖或 CSS 片段加载路径，或修改样式指南、样式兼容测试、历史基线、契约检查器及相关 CI 工作流时使用：公开样式契约的修改约束——修改前固定旧契约、修改中保留兼容与独立证据、弃用与移除的期限规则、完成条件与交付证据。纯业务逻辑且不影响呈现或样式入口的变更不适用。
---

# 公开样式契约修改约束

**触发范围**：修改编辑器 webview 的 DOM、类名、属性、CSS 变量、主题、渲染依赖或 CSS 片段加载路径，以及修改样式指南、样式兼容测试、历史基线或相关 CI 时适用。纯业务逻辑且不影响呈现或样式入口的变更无需执行本流程。

## 1. 单一事实源与检查入口

- **契约与决策**：[ADR-0004](../../../docs/adr/0004-stable-styling-contract.md)、[docs/specs/css-snippets.md](../../../docs/specs/css-snippets.md)、[docs/specs/contract-gates.md](../../../docs/specs/contract-gates.md) 与 [CONTEXT.md](../../../CONTEXT.md)。
- **代码事实源**：
  - `src/shared/styleContract.ts`：公开样式入口清单单一事实源；修改后必须运行 `npm run gen:styleguide` 更新三份派生样式指南（由 `test/unit/styleGuideGen.test.ts` 钉住）。
  - `src/shared/obsidianAlias.ts`：Obsidian `direct` 级原名别名同源表（发射侧仅引该模块），正文域渲染验证经 `media/css-contract-probe.css` + `OBSIDIAN_ALIAS_PROBES` + `cssProbe.obsidianAliases` 保持三处一致。
  - `src/shared/chromeContract.ts`：界面域渲染探针表（探针属性 `--vsidian-chrome-probe`，由 `test/unit/chromeContract.test.ts` 钉住）。
- **门禁命令**：先 `npm run check:stylecontract:baseline`（从不可变 Git 锚点复验历史基线可信），再 `npm run check:stylecontract`（全量八项检查）；可重复负向演示 `node scripts/demoStyleContractGate.mjs`。CI `style-contract` 已加入 `main` 远端必需检查并在 `release.yml` 打包前复验。

## 2. 修改前：固定旧契约

1. 列出受影响的公开入口、适用视图（Live / Reading / 浮层）与状态；保留类名但挪到错误节点或改变变量作用域同样构成破坏。
2. 记录对照的已发布版本及提交 SHA，从独立历史基线 `test/style-contract/baseline-v0.4.0.json` 与对应发布对象读取旧契约；不得用当前分支改写后的清单自证兼容。
3. 清单与实现矛盾时核查历史提交与实际渲染；禁止为迁就新实现删除已公开入口或将其降为内部接口。

## 3. 修改中：保留兼容与双语同步

- **默认保留兼容**：优先用别名或适配层承接内部重构，并确认别名实际命中可见目标内容（target 比较按类名 token 只增不减）。
- **新增入口完备性**：只改 `src/shared/styleContract.ts`，补齐用途、模式、状态、示例与渲染验证，并**同步登记条目英文覆盖文案**（字段规则见 [css-snippets.md](../../../docs/specs/css-snippets.md)），随后跑 `npm run gen:styleguide`。
- **禁止静默弱化**：严禁为消除失败而删改旧片段、跳过旧用例、降低断言强度或重写历史基线期望。确需新增逐条目豁免（`lifecycleExemptions` / `entryComparisonExemptions`）或修改检查器/基线/CI 时，必须保留原始基线与失败证据，并在变更说明中独立列出理由与保护效果。

## 4. 弃用与移除期限

- 确需移除公开入口时，须先在正式发布版本中公开弃用声明、替代写法与迁移示例，并保留弃用记录（禁止删条目抹历史）。
- **双门槛（机器强检）**：至少经过 **2 个后续次版本**且距弃用版本**实际发布日满 30 天**（补丁版本与未发布版本不计），方可显式移除；检查器交叉校验基线发布快照、Git tag 与 `CHANGELOG.md` / `CHANGELOG-HISTORY.md`。

## 5. 完成条件与交付证据

- 在真实浏览器或宿主中验证受影响历史片段的可见计算样式（覆盖视图、模式切换与视口重挂载），不止步于类名存在或 DOM 数量检查。
- 依次通过 `npm run check:stylecontract:baseline`、`npm run check:stylecontract` 及受影响的 CSS/绘制层测试；交付说明列出受影响入口、基线版本/SHA、兼容/弃用方式、验证结果与未验证项（代理自检不代表用户验收）。
