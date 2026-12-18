# 规格：编辑、输入、折叠、粘贴与快捷键

本规格合并原 `symbol-input`、`heading-fold`、`html-comment-support`、`rich-text-paste`、`image-paste` 与 `keybindings` 的现行核心行为契约。最新规划中的通用输入联想会话规格独立见 [input-suggestions.md](input-suggestions.md)。

---

## 1. 快捷键注册与仲裁规则

> **单一事实源**：全部可绑定操作的 ID、默认键位、生效模式与平台变体均定义于 `src/shared/keybindings.ts`（不再维护手写总表）。

- **注册纪律**：新增可绑定操作须在 `src/shared/keybindings.ts` 评估登记入口、默认绑定与生效模式；`package.json` 命令标题一律走 `%key%` 经 `npm run gen:nls` 生成。
- **显式清空语义**：用户清空某项绑定存为显式空数组，重启或默认值演进均不得恢复默认；支持单项与全部恢复默认。
- **作用域隔离**：写操作仅在可编辑的 Live 正文获焦时拦截；阅读模式与查找输入框仅响应只读操作；源码编辑器、设置页输入框与弹窗局部键不装配正文按键路由。
- **两段弦取消**：模式切换、PDF 浮层切换、失焦、超时（1.2 秒）或 `Escape` 取消待输入的第二段键。
- **`Tab` 键保留红线**：禁止将通用命令绑定到 `Tab`（`keybindingRouter` 早于 CM6 `keymap` 拦截，会破坏「围栏越界 → 表格切格 → 正文缩进」三段优先级）。

---

## 2. 行内围栏与 HTML 注释（`FORMAT_OPERATIONS`）

- **成对行内围栏共用路径**：粗体、斜体、删除线、高亮、行内代码统一登记于 `src/webview/formatOperations.ts` 的 `INLINE` 表与 `src/shared/formatOperations.ts` 注册表，自动继承两态切换（在语法节点内取消整段、无选区扩词包裹且光标落开围栏内侧）与「清除行内格式」。定界符随内容变化的围栏（如多反引号行内代码）须同步适配 `fresh-wrap`、`rewriteInlineLine`、`clearInlineLine` 三处 marker 分派。
- **代码选区与组合前缀边界**：
  - 选区**完整包含**同行 `InlineCode`（含首尾反引号）时允许外层包裹并取消；光标位于代码内或截断代码片段时拒绝（共用 `isPartialInlineCodeSelection`）；块级代码与 `HTMLBlock` 禁用格式操作。
  - `lineContainerPrefixLength` 基于 `parseLinePrefix` 逐层识别交错引用/列表/任务/标题前缀，行内格式与链接/公式包裹自动跳过完整前缀。
  - 链接与行内公式跳过含段间空行的选区，双链跳过含换行的选区，均以轻提示说明原因且不折叠被跳过选区。
- **贴边合并拆对**：仅在 `adjacentMergedMarks` 校验通过（两两配对、内有内容、相邻零间隙）时拆开光标所在对，其余形态回退整节点摘除。
- **HTML 注释（`Ctrl+/`）**：
  - 登记于 `FORMAT_OPERATIONS`（插入型结构，不进 `INLINE` 表），采用 `<!-- -->` 语法（不用 `%%`）；无选区插入空注释对（带空格，因 `<!---->` 不被 Lezer 解析为 `Comment`），有选区包裹，光标在行内 `Comment` 或块级 `CommentBlock` 内再按取消。
  - Live 淡化呈现、不折叠；阅读模式在 `splitReadingBlocks` 前经 `stripHtmlComments` 整段真删除（仅保留换行以维持源行号坐标），不剥离代码块与行内代码内的字面 `<!--`。

---

## 3. 符号输入辅助与 IME 组合时序

由三个独立布尔设置开关（`editor.symbolAutocomplete`、`editor.symbolSelectionWrap`、`editor.symbolTabEscape`，默认开）经各自 Compartment 热重配控制。

### 3.1 注册表驱动三条路径
1. **自动补全 / 闭合越过 / 空对退格**（`src/shared/symbols.ts` `SYMBOL_AUTOCLOSE_REGISTRY`）：
   - 括号与引号（12 项，`isBracketOrQuotePair`）的空对 `open|close` 不区分来源（自动补出、手打、粘贴、重载），键入闭合符一律零写回越过、退格同删两侧；Markdown 触发符（`* _ ~ \` = $`）仅认 `autoclosePairs` 记录的自动补出对。
   - 邻接抑制：括号/引号右邻非空白且非注册闭合符时不补全（英文单引号另保留左邻词字符撇号例外）；`* _ ~ = $` 任一侧紧贴 Unicode 词字符时不补全；反引号只查右侧。
   - **中文弯引号交替键入兼容**（`closeCanOpenPair` + `planCjkQuoteKey`）：兼容交替输出左右弯引号的中文 IME，支持单/多空光标（共享 128K 反扫预算）：紧贴闭引号且前有未闭合开引号时输入任一端越过；右侧仅空白且无未闭合开引号时输入右引号 `”`/`’` 补全成一对；非空选区输入右引号同样正向包裹。
   - 星号序列 `| → *|* → **| → ***|` 由 `mirrorAtRunStartOnly` 显式控制，不泛化到所有符号；英文尖括号默认不登记。
2. **选区键入包裹**（`src/shared/symbolWrap.ts`）：按注册表 `selectionWrap` 显式集合生效（不做邻接抑制），空行拆段并跳过纯空白块，多段保持多 range 原文选区支持连续叠加；代码块内按 `allowInCode` 判定，表格格区不接管。
3. **围栏内两步 Tab 越界**（`src/shared/tabEscape.ts`、`src/webview/fenceEscape.ts`）：按 `tabEscape` 集合（括号/引号行内配对 + 5 类语法树围栏，显式排除 `$`）在单空光标下两步越出最窄成对围栏，零文档写回；`Shift+Tab` 落穿保持反向切格/缩进；frontmatter 与块级代码排除，`InlineCode` 纳入。

### 3.2 CM6 装配顺序与行为链仲裁（ADR-0020）
- **装配序陷阱**：`keymap` 与 `updateListener` 按扩展数组**正序**执行，`transactionFilter` **逆序**执行。`fenceEscape` keymap 必须排在 `tableEditing` 之前；符号 scheduler `updateListener` 必须排在 `liveInstance` 主簿记 listener 之后。
- **键入与 IME 同构（行为链先、内置兜底）**：
  - 补全/包裹的 filter 放行原始单字符事务并附 `symbolRawInput` 注解与 StateEffect（闭合越过保持 filter 零写回直改），出站暂缓与微任务兜底合为一笔 `edit.request` 与一步宿主撤销。
  - 主簿记先入队附加组件行为链驱动（M1，收到原始 `inputText`），随后符号 scheduler 入队内置兜底微任务（M3，携带 `builtinEditOrigin` 注解不二次驱动行为链）；若组件已改写区间则内置自动让位。
  - 表格空白行首笔规范化（`blankRowRawInput`）与格内管道转义（`cellInputEscaped`）透传原始载荷与 Effect，与正文路径同构。
- **IME 组合期保护**：
  - 单点标点定稿时落点取实际插入区间末端，忽略迟到原生折叠选区回报。
  - 组合期间保持起点触及的行内语法、无序列表标记、块级 HTML 源码与 Callout 外框稳定，`compositionend` 后延迟一个宏任务复位。
  - 组合中到达的非重叠外部增量保持宿主坐标并在定稿后顺序重放，若坐标链冲突仍走保留本地输入的冲突暂停。

---

## 4. 正文标题折叠

- **折叠区间**：复用 `markdownDoc.headingLevelOf`（ATX 1–6 与 Setext 1–2，排除 frontmatter 与代码围栏内伪标题）。级别为 `n` 的标题节覆盖从标题行尾到下一个级别 `≤ n` 标题行首（或文档尾）；仅当隐藏区间含至少一个非空白字符时可折叠。
- **状态单一事实源**：折叠集存放于编辑器 `StateField`（扁平集合自然支持嵌套独立折叠，重开文档全展开，不持久化、不写回文档、不产生撤销）。Live 与阅读模式共享同一折叠状态集（双向同步），但 5 条折叠快捷键仅在 Live 模式生效；与大纲面板折叠状态独立。
- **交互联动**：折叠包含光标的节时光标落到标题行尾；查找命中、大纲跳转或锚点导航落入折叠区时自动展开对应节；外部同步与撤销/重做映射保持折叠态；悬停/嵌入卡片内 Live 实例同样支持。

---

## 5. 富文本粘贴与图片粘贴

### 5.1 Live 富文本粘贴
- **入口**：普通粘贴（`Ctrl+V`）与粘贴纯文本（`Ctrl+Shift+V`，明确绕过格式转换与图片导入）；仅 Live 可编辑正文生效。
- **设置项**（「编辑器 → 编辑」）：
  - `粘贴保留富文本`（默认开）、`粘贴格式边界`（字符实体 / 补空格，关闭总开关时灰化）、`分步撤销富文本粘贴`（默认开：先撤销格式回纯文本、再撤销文本）、`粘贴前询问`（默认开：首次检测可转换 HTML 时模态询问，支持「不再提示该信息」同步开关）。
- **转换与上下文边界**：
  - 独立图片项优先走图片粘贴流程；代码块、行内/块公式内部按纯文本粘贴且仅一步撤销；表格内沿用表格格区/格内粘贴规则。
  - 支持标题、段落、换行、粗斜删、链接、列表、任务、引用、代码与普通表格；不保留字体/字号/任意颜色与合并单元格。
  - 模态询问期间固定剪贴板快照与目标文档身份，防止文档切换/关闭后迟到插入他处。

### 5.2 图片粘贴插入与资产文件夹
- **触发**：Live 正文非 IME 组合态下检测到剪贴板 `image/*` 项即优先接管首个图片项，经 `image.paste` / `image.paste.result` 交由宿主保存。创建成功后单事务插入引用；一步撤销只移除引用，保留图片文件。
- **文件创建**：工作区内用 `WorkspaceEdit.createFile` 一次提交完整图片字节，禁止覆盖已有文件，供资源管理器增量更新。首次创建资产目录时允许文件树正常重建。`workspace.applyEdit` 返回 `false` 或抛错时按写入失败处理，不插入引用。无工作区的单文件及工作区外文档沿用 `workspace.fs.writeFile` 直接写盘。
- **设置项**（「编辑器 → 图片」）：`粘贴图片插入`（总开关）、`图片存放位置模式`（与当前文件同目录 / 相对工作区根 / 相对当前文件）、`图片存放子路径`（默认 `assets`，拒绝绝对路径与 `..` 越界；无工作区时回退同目录）、`链接格式`（`markdown` 默认直链 `![stem](encoded-rel)` / `wikilink` 双链 `![[raw-rel]]`，后者对含双链不可表达字符的目录段自动回退直链）。
- **命名策略**：无原名截图用 `Pasted image YYYYMMDDHHmmss.<ext>`；有原名清洗非法字符后保留 stem 并按重名加 `-1`/`-2`；扩展名一律按 MIME 映射重建以与真实字节一致。
