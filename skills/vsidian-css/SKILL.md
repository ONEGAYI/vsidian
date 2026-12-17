---
name: vsidian-css
description: 为 Vsidian（VS Code 类 Obsidian 编辑器）编写、迁移或调试 CSS 片段、外观定制与文档内 `<style>` 样式，或更新本技能。当用户提到 Vsidian CSS 片段、样式定制、Obsidian CSS 迁移到 Vsidian、修改标题/表格/Callout/代码卡片/侧栏外观，或要求更新 vsidian-css 技能时使用。
---

# Vsidian CSS 样式定制技能

本技能约束 AI 基于 **Vsidian 公开样式契约** 编写安全、可维护的 CSS 片段与文档样式——**所有选择器、变量与 Obsidian 别名均从同源契约检索，绝不凭记忆猜测类名**。

## 1. 先查契约再写 CSS（强制步骤）

契约数据来自单一事实源 `src/shared/styleContract.ts`，本技能内置与当前基线同步的压缩副本 [style-contract.generated.json](references/style-contract.generated.json)，并提供零依赖查询脚本 [query_style_contract.mjs](scripts/query_style_contract.mjs)。

**优先数据来源**：若用户工作区或消息中提供了从 Vsidian 设置页（「外观 → 样式参考 → 导出 JSON」）导出的 `style-reference.json`，通过 `--file <路径>` 优先查询用户导出文件；否则直接查询本技能内置副本。

常用查询命令（在任意目录执行，将 `<skill-dir>` 替换为本技能所在路径）：

```bash
# 1. 先看类目地图，定位归属域（content 正文域 / chrome 界面域）
node <skill-dir>/scripts/query_style_contract.mjs --categories

# 2. 按关键词检索（支持空格多词 AND，如 "callout icon"、"table header"）
node <skill-dir>/scripts/query_style_contract.mjs --search "callout"

# 3. 迁移 Obsidian 片段时，按 Obsidian 原名变量或选择器反查兼容等级
node <skill-dir>/scripts/query_style_contract.mjs --obsidian "--h1-color"
node <skill-dir>/scripts/query_style_contract.mjs --obsidian ".cm-strong"

# 4. 读取命中条目的完整 DOM 关系、适用视图与示例 CSS
node <skill-dir>/scripts/query_style_contract.mjs --id var-heading-color,callout

# 5. 查看全部 Obsidian → Vsidian 变量桥或全部已知限制项
node <skill-dir>/scripts/query_style_contract.mjs --vars
node <skill-dir>/scripts/query_style_contract.mjs --limits
```

*完成标准*：即将写入 CSS 的每一个 Vsidian / Obsidian 选择器与 CSS 变量，都在本次查询输出中核实过 `id`、`views`（`live` / `reading`）、`dom` 关系与 `obsidian.support` 等级。

## 2. 按兼容等级选用选择器与变量

| 契约 `support` 等级 | 编写策略 |
| :--- | :--- |
| `direct` | 直接使用 Obsidian 原名（别名桥已承接），或使用对应的 `--vsidian-*` / `.vsidian-*` 原名（vsidian 原名优先级更高） |
| `semantic` | **不要沿用 Obsidian 原名**（不命中），改写为契约条目中 `target` 给出的 Vsidian 公开类名或变量 |
| `native` | 沿用 Vsidian 自身结构与 `dom` 关系书写，不假设 Obsidian 内部 DOM 层级 |
| `none` | 无对应能力或当前不支持；向用户如实说明边界，不伪造无效规则 |

同时避开带有 `deprecated` 标记的条目，改用其指定的替代写法。

## 3. 四条必须遵守的 Vsidian 样式铁律

1. **留意 `#app` 变量定义层（避免 `:root` 覆写被截断）**：
   - 部分公开变量定义在 `#app` 上（例如 `--vsidian-table-row-background`、`--vsidian-quote-bar-color` 等），在 `:root` 或 `body` 声明会被 `#app` 的默认值截断继承。
   - **务必先查条目的 `dom` 字段**：注明「定义于 `#app`」的变量，把覆写写在 `#app { ... }` 或具体视图容器下。
2. **尊重阅读视图虚拟化（全文 DOM 非常驻）**：
   - 阅读模式按视口按需挂载块，视口外块不存在于 DOM。
   - 编写按元素自身类名/属性命中的局部样式；避免依赖全局 `:nth-child` 跨屏定位、跨屏兄弟选择器或假定全文高度常驻的样式。
3. **分清「全局 CSS 片段」与「文档内 `<style>`」**：
   - **全局定制（推荐常规方式）**：保存为独立 `.css` 文件放进用户的 Vsidian CSS 片段目录；支持同目录相对 `@import`、相对图片/字体及 `https://` 远程样式与字体（禁止 `../` 越出片段目录与 `file:`）；独立设置页不受片段影响，避免误写锁死恢复入口。
   - **单篇文档局部样式（`<style>`）**：经 b2 改写为 `:where([data-vsidian-doc-scope=...]) :is(...)`，自动隔离且后置于 CSS 片段。文档内 `<style>` 中 **`:root` / `body` / `html` 会失活**，且 Live 模式下普通 Markdown 块不能用纯标签选择器（`h1`/`p`）命中——优先写自定义类或属性选择器。
4. **明暗主题与可读性**：
   - 尽量优先复用 `--vscode-*` 主题变量或 `color-mix()` 自适应明暗主题；确需区分明暗时，配合 `body.vscode-dark` / `body.vscode-light` / `body.vscode-high-contrast`。
   - Callout 定制可直接覆写 `--callout-note`、`--callout-tip`、`--callout-important` 等 15 个 RGB 三元组变量（形如 `68, 138, 255`）以及 `--callout-icon`（支持内置 Lucide ID 或净化 SVG 字符串）。

## 4. 交付物要求与收口

向用户交付 CSS 片段时，同时提供：

1. 可直接保存为 `.css` 的完整代码（附简短注释说明每个块的作用与适用视图）；
2. 所依赖的契约条目 `id`、适用视图（`live` / `reading`）及任何不支持项的如实说明；
3. 启用提醒：放入「Vsidian 设置 → 外观 → CSS 片段」配置的目录后，在片段列表中开启对应开关（修改已有片段保存即热更新）。

## 5. 自更新（当用户要求更新本技能时）

当用户说「帮我更新 vsidian-css」「更新 Vsidian CSS 技能」或契约版本落后于用户当前 Vsidian 时，从官方仓库稀疏拉取最新 `skills/vsidian-css`：

1. 在系统临时目录执行稀疏拉取：
   ```bash
   git clone --depth 1 --filter=blob:none --sparse https://github.com/ONEGAYI/vsidian.git <临时目录>
   git -C <临时目录> sparse-checkout set skills/vsidian-css
   ```
   （若环境 Git 不支持 `--filter=blob:none`，去掉该参数重试；若同时更新全部 Vsidian 技能，将目标改为 `skills`。）
2. 对比 `references/style-contract.generated.json` 中 `meta.vsidianVersion` 与新拉取副本的版本号。
3. 用临时目录中的 `skills/vsidian-css/` 完整覆盖当前技能目录（含 `SKILL.md`、`references/` 与 `scripts/`），删除临时目录。
4. 向用户汇报更新前后的 Vsidian 契约版本、条目数量变化与安装路径。
