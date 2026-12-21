---
name: vsidian-markdown
description: 编写、修改或迁移将在 Vsidian（VS Code 类 Obsidian Markdown 编辑器）中打开、预览或导出的 `.md` 笔记与技术文档，或更新本技能。当用户提到 Vsidian、在 VS Code 里写双链/嵌入/Callout/公式/Mermaid/文档内 HTML 样式、将 Obsidian 笔记迁入 Vsidian，或要求更新 vsidian-markdown 技能时使用。
---

# Vsidian Markdown 写作技能

本技能只覆盖 **Vsidian 相对标准 CommonMark / GFM 的扩展语法、相对 Obsidian 的超集能力与跨视图避坑规则**（通用标题、粗体、列表等默认已掌握，不赘述）。

当前适配基线、完整枚举表与不支持项以自动同步事实表为准：[语法事实速查表](references/facts.generated.md)。

## 1. 语法选型决策表（先定写法再落笔）

| 写作目标 | Vsidian 推荐写法 | 说明 |
| :--- | :--- | :--- |
| 链接同库笔记 / 标题 / 块 | `[[路径/笔记]]`、`[[笔记#标题]]`、`[[笔记#^id]]`、`[[#本页标题]]` | 跨目录优先写相对路径；短名仅在工作区根内唯一同名时解析 |
| 跳转代码或笔记的精确行号 | `[说明](src/app.ts:42)`、`[跳转](note.md:103)` | **Vsidian 独有超集**：仅普通链接支持 `:正整数`，勿与 `#锚点` 混写 |
| 嵌入另一篇笔记或章节/块 | `![[笔记]]`、`![[笔记#标题]]`、`![[笔记#^id]]` | Live 中卡片可直接就地编辑原笔记；支持混排、列表、引用与表格单元格 |
| 嵌入本地代码片段或 PDF | `![[file.ts#range=10-30]]`、`![[file.ts#line=15]]`、`![[doc.pdf#page=3]]` | **代码切片嵌入为 Vsidian 超集**：带主题着色与行号只读展示 |
| 控制图片显示尺寸 | `![[图.png\|320]]`、`![[图.png\|320x180]]`、`![[图.png\|50%]]` | **百分比 `1%–1000%` 为 Vsidian 超集**；Markdown 直链用 `![图注\|50%](图.png)` |
| 写隐藏注释（仅源码可见） | `<!-- 注释内容 -->` | Live 淡化、阅读隐藏；**不要依赖 `%%...%%`**（编辑器不解析 `%%`） |
| 给笔记打标签 | 写在 YAML Frontmatter 的 `tags:` 数组 | 正文 `#tag` 未实现标签节点，统一使用 Frontmatter 属性 |
| 高亮重点文本 | `==重点内容==` | Live 与阅读双视图同款高亮 |
| 展示代码改动 | 保留语法高亮用 `diff&语言`（如 `diff&cpp` 或 `cpp & diff`），只强调增删用 `diff` | 行首 `-` 标删除、`+` 标新增。组合围栏只加红绿底色；普通 Diff 的文字也变色 |
| 提示块 / 可折叠说明 | `> [!note]+ 标题` / `> [!warning]- 标题` | 支持 13 类内置类型、14 别名、富标题、折叠与嵌套 |
| 脚注与行内脚注 | `[^标签]` + 定义行，或 `^[行内说明]` | 续行缩进 2 空格，双视图按首次引用顺序统一编号 |
| 单篇文档局部排版样式 | 文档内 `<style>` + 类/属性选择器 | **自动作用域隔离**，不污染工具栏与其他嵌入文档；全局样式改走 `vsidian-css` |

## 2. 必须遵守的跨视图红线

每篇面向 Vsidian 的笔记落笔时，全部满足以下约束：

1. **隐藏注释用 HTML 注释**：需要写给作者看的隐藏备注时写 `<!-- ... -->`；避免写 `%%...%%`（Vsidian 仅在通用 Markdown 导出选项中经 `obsidian-export` 处理它，编辑器渲染期按普通文本显示）。
2. **标签放 Frontmatter，结构保持简单标量或字符串数组**：将 `tags`、`aliases` 等写在文档首行 `---` 围栏内，并确保闭合围栏落在文档首起 8192 个 UTF-16 代码单元以内（超出窗口将不识别为 Frontmatter、按普通 Markdown 处理）；需要渲染为属性表格卡片时，使用标量或缩进 `- item` / `[a, b]` 字符串数组（已识别但含嵌套对象、零缩进序列或语法错误时降级为高亮 YAML 源码）。
3. **任务清单只用三态**：使用 `- [ ]`、`- [x]`、`- [X]`；不要生成 `[/]`、`[-]`、`[>]` 等社区扩展勾选字符。
4. **表格单元格守住竖线边界**：
   - 表格内的双链/嵌入别名必须写转义竖线：`[[笔记\|别名]]`、`![[图.png\|300]]`。
   - 表格单元格内的行内代码避免裸写 `|`（阅读模式 `markdown-it` 会误切分列；需要表达管道符时改用 HTML 实体 `&#124;` 或放到表格外代码块）。
5. **链接优先行内形态或双链**：优先写 `[文字](目标)` 或 `[[目标]]`；避免引用式链接 `[文字][ref]`（Live 模式不装饰、点击不跳转）。
6. **不混写普通链接行号与锚点**：写 `[跳行](note.md:20)` 或 `[跳标题](note.md#标题)` 二选一，绝不写 `note.md:20#标题`。
7. **不虚构未支持生态格式**：不要生成 Obsidian `.canvas`、`.base`（Bases）或 Dataview 查询代码块。

## 3. 按需展开的参考文档

遇到以下分支时，再按需读取对应参考，不要一次全读：

- 需要**双链解析优先级、绝对路径、`:行号`、代码/PDF 嵌入或图片缩放细节** → 阅读 [链接、嵌入与媒体参考](references/links-and-embeds.md)。
- 需要**Diff 围栏示例、Callout 细则、脚注、Frontmatter 边界、原生 HTML 安全净化或文档内 `<style>` b2 作用域规则** → 阅读 [块级语法、HTML 与文档样式参考](references/blocks-and-html.md)。
- 需要**Mermaid（Pele 扩展节点/图标/公式）或可选附加组件（WaveDrom / TikZ / Excalidraw）** → 阅读 [图表与附加组件语法参考](references/diagrams-and-addons.md)。
- 需要核对**完整内置 Callout 类型表、46 种高亮语言标识、数值上限或当前全部已知限制** → 阅读 [语法事实速查表](references/facts.generated.md)。

## 4. 完整成品示范

下面是一段可在 Vsidian 实时预览、阅读模式与 PDF 导出中无瑕呈现的最小全要素模板：

```markdown
---
title: 模块设计笔记
tags: [architecture, vsidian]
updated: 2026-12-17
---

<!-- 仅源码可见的撰写备注 -->

核心背景见 [[../architecture/overview|架构总览]]，入口实现位于 [主流程](src/main.ts:42)。

> [!tip]+ 关键结论
> ==双视图共用同一份纯文本源==，可按需嵌入代码片段与章节。[^1]

![[src/main.ts#range=40-58]]

| 项目 | 关联文档 | 状态 |
| --- | --- | --- |
| 解析器 | [[parser\|解析器设计]] | 已验证 |

$$
\text{latency} = t_{\text{parse}} + t_{\text{paint}}
$$

[^1]: 脚注续行缩进两个空格，双视图按首次引用顺序自动编号。
```

## 5. 交付前自检

完成文档编写或迁移后，逐项确认：

- 隐藏注释均已写成 `<!-- ... -->`，标签已收进 Frontmatter，任务仅用 `[ ]` / `[x]` / `[X]`；
- 表格内双链别名已用 `\|` 转义，行内代码未裸含 `|`；
- 跨目录双链使用明确相对路径，未混写 `:行号` 与 `#锚点`；
- 文档内 `<style>` 未使用 `:root` / `body` / `html`，且未擅自输出需额外附加组件才能渲染的围栏块（除非用户已明确要求）。

## 6. 自更新（当用户要求更新本技能时）

当用户说「帮我更新 vsidian-markdown」「更新 Vsidian 技能」或排查规则是否过时时，直接从官方仓库稀疏拉取最新 `skills/vsidian-markdown` 覆盖当前技能目录：

1. 在系统临时目录执行稀疏拉取（仅下载 `skills/vsidian-markdown`，不拉取整仓历史与大图）：
   ```bash
   git clone --depth 1 --filter=blob:none --sparse https://github.com/ONEGAYI/vsidian.git <临时目录>
   git -C <临时目录> sparse-checkout set skills/vsidian-markdown
   ```
   （若环境 Git 不支持 `--filter=blob:none`，去掉该参数重试；若用户要求同时更新全部 Vsidian 技能，将目标改为 `skills`。）
2. 对比当前技能目录中 `references/facts.generated.md` 与临时目录新文件的「适配基线（Vsidian vX.Y.Z）」。
3. 用临时目录中的 `skills/vsidian-markdown/` 完整同步覆盖当前技能目录（保留最新 `SKILL.md` 与 `references/`，清理已被上游移除的旧文件），随后删除临时目录。
4. 向用户汇报更新前后的 Vsidian 基线版本与安装路径。
