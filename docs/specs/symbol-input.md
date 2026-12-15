# 规格：符号输入与行内围栏扩展约定

状态：2026-09-27 从 AGENTS.md「约定」节抽取迁移（内容未改，仅重组分段），AGENTS.md 留触发指针。本文是行内围栏扩展（#103/#107）与符号输入辅助（#123/#124/#125）两族落档约定的单一事实源。

**何时必读**：新增或修改符号自动补全、选区包裹、围栏内 Tab 越界行为（#123/#124/#125）；新增成对行内标记类操作——粗体/斜体/删除线/行内代码等（#103）；改动 IME 组合期输入路径或 CM6 扩展装配顺序；评审上述范围的变更。

## 行内围栏扩展约定（#103 落档）

### 共用路径与登记

粗体/斜体/删除线/行内代码这类成对行内标记统一走 `inlinePlan` 共用路径，两态切换（光标在围栏语法节点内即取消整段）与无选区扩词包裹的光标落位（开围栏内侧，锚点按 `markers.open.length` 从实际定界符计算）是路径级行为，不逐操作实现。

新增此类围栏只需：`src/webview/formatOperations.ts` 的 `INLINE` 表登记 `{ mark, node }`（node 为 Lezer 语法节点名，取消分支按它命中）+ `src/shared/formatOperations.ts` 注册表（titleKey／i18n／快捷键入口评估见 AGENTS.md「操作与快捷键注册」约定），即自动继承全部行为；「清除行内格式」按 `INLINE` 全表遍历，亦自动覆盖。

**代码选区边界（2026-10-14 修复）**：选区完整包含同一行内的代码片段（含首尾反引号）时，粗体／斜体／删除线／高亮允许在片段外层包裹并再次取消，代码和链接原文保留。光标位于代码内部、只选代码内容或选区截断代码片段时仍不写入这些格式；块级代码及 HTML 块仍禁用。命令执行与快速操作按钮通过 `isPartialInlineCodeSelection` 共用行内代码边界判定，不能仅因选区端点属于 `InlineCode` 就拒绝整段。跨行仍沿用逐行包裹规则，不扩展跨行代码片段的处理语义。

**组合前缀（2026-10-14 修复）**：引用、列表、任务与标题是可组合的结构。`lineContainerPrefixLength` 从 `parseLinePrefix` 逐层派生正文落点，覆盖 `> - ## 正文` 和 `- > 正文` 等交错容器，不手写另一份列表／引用识别。五种行内格式与单行链接／双链／行内公式包裹跳过完整前缀；标题仅修改标题标记，列表仅切换列表类型或移除自身标记，引用仅增删外层一层 `>`。列表类型之间、标题级别之间仍按同类操作转换；双链／行内公式仍为插入语义，不增加取消分支。

**行内插入的换行边界**：普通链接和行内公式跳过含段间空行的选区，包括仅有空格或制表符的行、正文引用内仅有引用标记的空行；双链跳过含任意换行的选区。不写入标记，也不折叠被跳过的选区，通过编辑器轻提示说明原因。多选区中有效的选区照常执行，但光标扩词不能改写被跳过的选区；矩形格区仍独立逐格处理。

### 两处例外需主动适配

- 定界符随内容变化的围栏（多反引号、补位空格一类）须在全部三处构造 markers 的分派接入自己的 marker 函数——fresh-wrap 包裹处、`rewriteInlineLine` 重包与 `clearInlineLine` 局部重包各有一处 `codeSpanMarkers` 三元，漏改任一处该路径会退回静态定界符——锚点仍自动。
- 插入型结构（wikilink／inlineMath 所在分支）无切换语义，新操作要两态化须自行设计取消分支。

### 测试惯例

新围栏在 `test/unit/formatOperations.test.ts` 补一条包裹后光标位置断言，并在 `test/unit/formatInteraction.test.ts` 两态往返用例的枚举里加一行（现有五种为显式枚举，不自动生成）。

### 两态覆盖与拆对边界（#107 修复后）

词与既有同类围栏贴边相邻（如 `**a**b` 光标在 b 处，贴边包裹产物被解析为合并节点）与光标停在围栏开边界外侧（行首 `|**词**`、行尾 `**词**|`——取不到词且贴邻即取消该围栏；能取到词的贴邻位置仍扩词包裹）两场景均两态化，随登记继承。

但取消侧的**拆对**仅在「贴边合并形态」下生效——mark 出现序列（`markOccurrences` 按 `INLINE[op].mark` 非重叠扫描）两两配对后每对内部有内容、相邻对零间隙，经 `adjacentMergedMarks` 校验通过，才只拆光标所在对、其余保留；其余形态（含 inlineCode 变长定界按静态单 mark 扫出的内部无内容「对」、内容含字面 mark 的偶数序列、奇数残缺）一律回退整节点摘除。

该扫描点是 #103「三处 markers 分派」之外的第四处（解析侧）mark 扫描，按静态 `INLINE[op].mark` 派生 + 形态校验兜底，不接入 per-op marker 函数。

### 残留边界

`*` 与 `**` 混合粘连（如 `**a***b*`）树形不是简单合并节点，多数进不了取消分支，仍按整拆或字面星号呈现；与贴边产物同形的内容字面 mark（如 `*a**b*` 为单节点、内容 `a**b`）不可区分，按拆对处理。

## 符号输入辅助扩展约定（#123/#124/#125 落档）

符号键入与围栏内 Tab 的三条路径都是注册表驱动的路径级行为。

### 无选区路径：自动补全、闭合越过、自动空对退格（#123）

`src/shared/symbols.ts` 的 `SYMBOL_AUTOCLOSE_REGISTRY` 登记符号对（open/close、代码上下文适用性、`suppressBefore`/`suppressAfter`/`suppressWordNeighbor` 相邻字符抑制、自反触发符的 `mirrorAtRunStartOnly` 串首规则），`src/webview/symbolAutocomplete.ts` 的 transactionFilter／StateField／keymap 自动继承。

新增符号只需：注册表加一行（含 `selectionWrap`、`tabEscape` 决定是否参与选区包裹与 Tab 越界）+ `test/unit/symbols.test.ts` 参数化用例钉住其触发/越过/抑制条件（清单数断言同步），不需要改 webview 侧条件分支。

邻接抑制只用于无选区的新配对。普通键入的 transactionFilter 与 IME 定稿补全（`attemptCompositionCommitClose`）共用 `shouldAutoclose` 判定：

- **括号与引号**沿用 #151 的正文中间口径 `isBodyChar`：右邻词字符、普通标点等非空白且非闭合字符时不补全；右邻空白、行尾或任一注册表闭合符时允许补全，所以 `函数|` 键 `(` 可得 `函数(|)`，`|word` 键 `[` 只插一个，`[（|）]` 可继续嵌套。与 CM6 closeBrackets 的固定放行集不同，本项目的闭合类集合从注册表派生；与 VSCode autoClosingBefore 的取舍也不同，本项目拦截普通标点。英文单引号保留左邻词字符的撇号例外。
- **Markdown 触发符**按 Unicode 字母或数字判定词字符，普通标点不触发此项抑制。`*`、`_`、`~`、`=`、`$` 的任一侧紧贴词字符都只插一个，邻字按完整码点读取（包括扩展区汉字）；反引号仍只检查右侧，允许紧贴文字后开启行内代码。

### 选区路径：非空选区键入包裹（#124）

注册表的 `selectionWrap` 字段逐项显式登记包裹能力（**包裹符、自动补全符、Tab 可导航符是三个不同集合，不得等同硬编码**——闭括号键入不包裹、中文弯引号 `“”`/`‘’` 显式登记 `selectionWrapAcceptClose` 使右引号 `”`/`’` 同样触发正向 `open+原文+close` 包裹、包裹判定不做邻接抑制），包裹计划纯函数在 `src/shared/symbolWrap.ts`（`planSelectionWrap`：空行序列拆段、纯空白块跳过、产物多 range 原文选区），`src/webview/symbolWrap.ts` 的 transactionFilter 认两种输入形态——单 range 选区替换与 CM6 `replaceSelection` 的多 range 逐条替换（真实键盘在多 range 选区下键入，DOM 原生选区只表达 main range，CM6 的 applyDefaultInsert 经 replaceSelection 覆盖全部 range——跨段第二键叠加包裹的底层机制）；跨段后选区保持多 range（各段原文），依赖随组装配的 `allowMultipleSelections`（EditorState 否则把选区 asSingle；已知呈现边界：未启用 drawSelection，多 range 仅 main range 有原生选区高亮，功能不受影响）。

### 伴生行为：多光标与表格竖线

多光标（CM6 默认手势 Windows/Linux 为 Ctrl+click、macOS 为 Cmd+click）随组可用，表内多光标键入 `|` 经 keymap 命令 `tablePipeKeyHandler` **逐 range 转义** `\|`（任一 range 无需转义才整体交默认，避免多光标语义分裂）——多 range 表格竖线路径不走单 range filter 门控，结构不被裸竖线破坏，symbolInput 浏览器套件有钉住用例。

### 包裹语义边界

连续键入是叠加不取消（与格式按钮两态切换是不同操作）；单换行属同段不拆段、屏幕折行无换行符天然不拆；代码上下文沿 `allowInCode`（Markdown 强调整笔不接管、混合选区不转换块结构）、表格格区（`tableRegionField` 非 null）归 tableEditing 不接管；粘贴/拖放不包裹；IME 组合期间的包裹语义见下文「IME 组合期时序」。

### Tab 越界路径（#125）

光标在有效成对围栏内部且无选区时两步越出。注册表 `tabEscape` 字段是第三个显式集合——括号/引号 12 项表示行内配对扫描参与，markdown 项表示对应树围栏参与（`TAB_ESCAPE_TREE_NODE_NAMES` 五节点与之间源）；**显式决策**：`$` 不登记（行内公式无语法节点，扫描配对边界与公式形态学不一致），wikilink 无专用节点、经方括号行内配对天然纳入（`[[..]]` 栈式配对逐层退出）；定位纯逻辑在 `src/shared/tabEscape.ts`（`matchInlineFences` 栈式配对、自反符号按出现顺序交替、失配 close 忽略；`planTabEscapeTarget` 两步推导——pos 贴闭标记左边界即第二步，无跨按键状态机；嵌套取包含光标的**最窄内容区间**逐层退出），适配层 `src/webview/fenceEscape.ts` 从增量树提取光标行树围栏（首/末子节点须为 mark）后与行内配对合并。

### 装配顺序陷阱

CM6 keymap 与 transactionFilter 的顺序语义相反——keymap 按扩展数组顺序**正序**拼接尝试（靠前者先匹配、return false 落穿给后者），filter 逆序应用（靠后者先过滤）；fenceEscape 的 keymap 必须在 tableEditing **之前**（「格内先越界后切格、正文落缩进」三段优先级），#123/#124 的 filter 在 tableEditing 之后——勿据一方经验摆另一方位置。

### 门控

多 range 与非空选区不接管（多 range 显式决策只处理单 range，保持既有缩进/切格语义）、格区不改写、frontmatter 与块级代码上下文（FencedCode/CodeText/CodeBlock/CodeInfo/HTMLBlock）排除（代码块内 Tab 继续缩进），InlineCode 刻意不排除（行内代码本身是有效树围栏）；命中派发纯选区事务（零写回零 dirty，集成断言 appliedEdits 不增、字节不变）；Shift+Tab 不绑 shift 槽（落穿保持反向切格/缩进，不新增反向越界）；**后续工单不得把命令绑定到 Tab 键**（keybindingRouter 先于 keymap 拦截会破坏三段优先级，见 [keybindings.md](keybindings.md) #125 评估段）。

### 三条既有边界与中文引号兼容（2026-12-07 修订）

- **空对越过与退格同删分两类口径**：括号与引号（12 项，`isBracketOrQuotePair`）的空对 `open|close` 不区分自动补出、手打、粘贴或重载后，键入 `close`（中文弯引号空对内再键 `open` 亦同）一律零写回越过、退格一律同删两侧；Markdown 触发符（`* _ ~ \` = $`）维持仅认自动补出（`autoclosePairs` StateField 记录，手打相邻照常插入；外部同步经 externalSync 注解清空状态，不得用过期位置跳过或删除）。
- **中文弯引号交替键入兼容（`closeCanOpenPair` + `planCjkQuoteKey`）**：兼容交替输出左右引号的中文输入法（原 Easy Typing 规则下沉至本体），支持单光标与多空光标（共享一份 128K 反扫预算逐点规划；其余符号仍沿用 #123 单光标门控），键入与 IME 定稿双路径同构：
  - 正文中光标紧贴同类闭引号且向前反扫存在未闭合开引号（含跨行引文）时，输入同类任一端（`“`/`”` 或 `‘`/`’`）越过闭引号；非空引文的直接键入跳过与 IME 路径同构——经 #597 原始放行先驱动同步附加组件行为链，无组件接管时微任务撤回刚插字符并越过（暂缓段净变更抵消为空，维持零宿主写回）；
  - 正文中光标右侧到行尾只有半角空格或制表符、未转义且向前反扫无未闭合同类开引号时，输入右引号 `”`/`’` 补成一对 `“|”`/`‘|’`（经 #597 原始放行 + 微任务兜底同构路径，多光标同样合并为单笔出站与一次撤销）；在非正文（frontmatter/代码/公式/表格/HTML 块；IME 路径在 `compositionstart` 快照起点正文态防定稿污染语法树）、未闭合引文末尾、右侧有正文或超出 128K 反扫预算时保留原输入；
  - 有非空选区时，输入 `”`/`’` 同样按正向 `“原文”`/`‘原文’` 包裹（`selectionWrapAcceptClose`，支持多 range 选区）。
- 星号序列 `| → *|* → **| → ***|` 由 `mirrorAtRunStartOnly` 钉住且**不得泛化**为所有符号的统一重复输入行为（各符号的重复输入语义以注册项显式登记为准；选区场景的连续包裹是叠加语义、不混用该序列规则；#125 的 Tab 越界与「自动补出来源」无关——覆盖文档既有围栏）。
- 英文尖括号默认不登记（不自动补全、不包裹、不参与越界）。

### IME 组合期时序

- **定稿标点光标**：如果组合从单个折叠光标开始、净变更只在原处插入一个标点，落点取实际插入区间的末端。定稿事务附带的原生选区、随后单独上报的折叠光标都不决定落点，不区分位置、偏移方向或距离；后者在同一笔选区事务内处理，不以绘制帧计时。CM6 也可能在测量时读取原生选区，以 DOM 观察记录区分原生回报和同样标记为 `select` 的编辑器命令。独立上报的非空选区（如宿主原生全选）按正常选区路径处理。
  内置补闭合符仍属于本次提交，连续上报的原生折叠光标也不改变落点；失焦、主动导航、下一笔编辑或组合交还控制。鼠标、触摸按下由所属 Live 实例在捕获阶段识别，即使渲染部件不把事件交给 CM6 也保留原生交互。校正不改正文、不新增撤销步；附加组件在内置符号处理之前，按实际定稿位置和组合自己的净变更触发。选区替换、多光标与表格格区仍由各自原有管线处理。

- **行内语法的源码显形**：组合输入期间，行内代码、粗体、斜体、删除线、高亮、链接、双链与同行公式（`$…$`、`$$…$$`）都保留组合起点触及的源码。组合起点贴着两段语法时，两侧分别随文档变更映射；候选选区移出时不提前隐藏标记或换成预览，避免 DOM 改动扰动光标。
  `compositionend` 后延迟一个宏任务清除起点，等待 CM6 定稿后恢复通常的显隐判定；受影响的跨行格式标记两端都要刷新。块级 HTML 源码也复用这份保护，见 [HTML 的状态与选区](html-rendering.md#live-的状态与选区)。普通选区、图片、文档嵌入、行内 HTML 和跨行公式的显隐边界不变；该路径独立于符号补全与选区包裹设置。
- **无序列表标记**：若输入法组合起点所在的选区已使源码标记显形，则保留该状态到定稿；预览圆点不与源码标记同时显示。
- **Callout 外框**：实时预览中，首段后的 `> - ` 可能在输入首个候选时从 Setext 标题下划线变为列表项。组词期间只随文本变更调整已有外框的范围，不因语法变化移动正在输入的行。确认或取消候选后，再按最终文档更新外框。输入 `d` → `da` 再选「大」时，只写回「大」。
- **#123 的 IME 补全走双时机**：组合期间 filter 按 `symbolComposing` StateField 拦截（compositionend 后**延迟一个宏任务**复位——同步 dispatch 会打断 CM6 组合定稿 flush，tableCaret 的 IME 回归实证），提交补全由 compositionend 钩子的微任务 attempt 统一触发并与组合净输入在 deferredLocal 合并单笔出站（一次补全=一笔 edit.request=宿主撤销一次整体恢复；syncController 侧「组合期间一律暂缓」与「组合暂缓的外部增量经 base 系映射应用而非保守暂停」配套——触碰式暂缓的 #4 暂停口径保持不变）。开启相应辅助时，晚到的起始符号定稿也等待补全或包裹再写回；普通定稿不改变出站时机。
  组合提交尚未写回时，非重叠外部增量同时平移可见文本和待写回的撤销段。组合中到达的增量保持原宿主坐标；定稿后按顺序应用每组增量，再计入该组之后收到的编辑确认，让下一组使用正确的坐标。组合已结束且没有待处理的外部同步时，后续增量立即逐条应用，不等本地写回。相邻删除不包含本地新插入的标点；若坐标链与可见文本无法保持相同的变更顺序，仍按既有冲突处理，保留本地输入。
- **#124 的包裹 filter** 仍按 `input.type.compose` userEvent 排除组合中间与定稿事务（包裹不经 filter 改写组合事务，IME 选区的包裹由 wrapCompositionTracker 在定稿后主动派发——与 #123 补全同款微任务时序，均不在 compositionend 同步 dispatch，会打断 CM6 组合定稿 flush）。**定稿提交恰好等于某注册项包裹触发符（open 或中文闭弯引号 `”`/`’`）且组合开始时有非空选区时按包裹口径重建**（`src/webview/symbolWrap.ts` 的 wrapCompositionTracker：compositionstart 捕获阶段快照选区原文与代码上下文（先于 CM6 内建跨行删除），compositionend 后微任务重建 `open+原文+close` 并保持原文选中、跨段各 range 同步包裹并支持连续叠加；快照经 `src/webview/symbolCompositionState.ts` 共享——#123 补全 attempt 读到快照即让位，同一提交只允许一条路径生效），无选区、提交完整符号对（既不包裹也不补全）与多字符选字按 #123 口径处理；跨行（跨段）选区经 IME 同样按空行拆段包裹；CM6 在组合开始同步删除跨行选区，须先于内建 observer 快照，并在捕获阶段标记 composing，使删除与定稿重建合并为单笔写回；宿主整段撤销替换若把选区映射成反向范围，外部同步在同一事务中规范为正向原文选区。
- **#125 的 Tab** 是按键命令不是输入事务，组合中 `compositionStarted` 让位即可（tableEditing/indentEditing 同款先判）。
- **行为链驱动面（#595 落档；2026-10-19 评审修订）**：#123 补全与 #124 包裹的 attempt dispatch 均携带 `builtinEditOrigin` 注解（定义于 liveInstance，与 externalSync/addonEditOriginTag 并列）——`maybeDriveAddonBehaviors` 见此注解即不驱动行为链。IME 定稿符号对只驱动一次（#593 补驱动的干净形态：选区 `inputText='【'`、`replaced='ord'`；无选区 `replaced=null`）。**键入路径在 #595 时不在标记覆盖面**：真实键入符号字符的补全/包裹经 transactionFilter 改写并保留 `input.type` userEvent，照常驱动一次（`inputText` 为展开形态如 `()`——#411 起既有行为；初稿曾按 t15 先例记「键入路径天然不驱动」，评审核实该先例描述的是测试通道注入形态——无 userEvent 不经 filter 改写——不外推到真实键入）；该形态差异由 #597 裁决收口归一，见下节「键入路径重排（#597 落档）」。IME 定稿符号对的优先序是**显式契约：行为链先、内置兜底**（#124 attempt 的形态校验是现成让位护栏，区间被组件改写即中止）。`userEvent: 'input.type'` 保留不动（撤销惯例与单笔出站合并不变）；不复用 externalSync（抑制出站回发）与 addonEditOriginTag（origin 元数据 + 强制新撤销段）。

### 键入路径重排（#597 落档）

键入路径与 IME 定稿路径同构（#597 裁决，方案 3，2026-10-19 冻结；方案 2「屏蔽键入路径通知」被否——conv-hw2fw 反例，见 ADR-0020 修订记录与验证报告 `docs/research/597-plan3-probe.md`）。此前键入符号字符经 transactionFilter 原子改写为展开形态（如 `(|)`）并保留 `input.type` userEvent，行为链收到的 `inputText` 是展开形态（`'()'`）——#411 起既有；重排后驱动面与终态分置，硬边界如下（改 `symbolAutocomplete.ts`/`symbolWrap.ts`/`liveInstance.ts` 输入路径前必读）：

- **filter 放行原始事务**：`autocloseInputFilter` 补全分支与 `selectionWrapFilter` 包裹分支不再改写，放行原始键入事务（`(` 一笔），暂存兜底材料（`pendingTypedAutoclose`/`pendingTypedWrap` StateEffect 随事务流动——filter 无 view 句柄、per-view WeakMap 不可达；事务内载体同一事件循环消费即逝）；包裹分支随快照携带选区 ranges/原文/inCode 与表格格区等门控判定——定稿事务会清空 `tableRegionField`，attempt 侧无法复查，镜像 `compositionInTableRegion` 模式。**闭合越过分支保持 filter 内改写**（零 doc 变更、不进驱动面与出站，无坐标问题，不得顺手放行）。
- **兜底 attempt 微任务**：镜像 `attemptCompositionCommitClose`/`attemptCompositionWrap`——形态校验（区间仍为原始键入字符/追加式）不符即让位，符合则补闭合/按段重建（多选区按批量同时坐标重建，delta 只平移批后选区——与 IME 同构，终态与选区覆盖文本和旧 filter 改写逐字一致），携带 `builtinEditOrigin`，`userEvent: 'input.type'` 保留。
- **attempt 入队点 = 符号模块自带 scheduler `updateListener`（`typedAutocloseScheduler`/`typedWrapScheduler`），由 liveInstance 装配在主簿记 listener 之后**（CM6 facet 序实证修正：`updateListener` 按扩展数组**正序**执行、靠前者先——「靠后者先执行」是 filter 的序律，两者不同规勿混用；正序下主簿记先入队链驱动微任务 M1、scheduler 后入队兜底微任务 M3，微任务 FIFO 保 M1→M3）——**不得从 filter 入队**（filter 先于 updateListener 执行，attempt 会抢在链前落地，打破「键入文本在快照中占据 `[replaced.from, +inputText.length)`」的坐标不变量，产出重复内容）；装配序由 `symbolTypedPath` 测试钉住。
- **出站强制暂缓**：filter 放行时以重指定附注解（`symbolRawInput`，与 `builtinEditOrigin` 并列），`recordLocalChangeSet` 见注解走暂缓分支（不立即出站）；兜底触碰未确认区并入同段——维持「一次补全/包裹 = 一笔 edit.request = 一条宿主撤销记录」。分段语义沿用：无停顿、无光标移动 → 同段单笔。
- **微任务序契约**：链驱动（M1）先启动、内置兜底（M3）后执行（ADR-0020 裁决一沿用到键入路径）；同步类行为以组件产出为终态，异步类行为内置先落地、修饰后至覆盖（既有已知边界同型继承）。SelectKey 管线对 `selections>1` 让位（既有门），多 range 包裹完全由内置兜底承担。
- **驱动面契约**：键入符号字符恰驱动一次，`inputText` 为原始键入字符（`'('`）、`replaced` 为被替换选区——契约语义字段变更（兼容性事件），catalog/developer-guide/CHANGELOG-API 同步、基线显式重锚；不新增开关或兼容模式（用户裁决）。`autoclosePairs` 登记（越过/空对退格依据）移到 attempt：与下一按键之间只隔微任务，事件循环保证不可达竞态；两笔事务在同一事件循环任务内完成（微任务先于渲染），中间态不可见。
- **表格空白行规范化接管域（#600 统一）**：键入命中表格空白行首笔规范化（`blankRowInputPlan`）时与普通键入同路径**放行原始单字符**——`normalizeBlankRowInput` 整行重建事务保全载体：`userEvent` 显式重挂、effect 经公开 `tr.effects` 原样转发、新增 `blankRowRawInput` 注解携带原始键入文本与用户文本落点（`plan.insertAt`，规范化后坐标）。链驱动（`maybeDriveAddonBehaviors`）见注解即以原始载荷驱动（`inputText` 为原始键入字符、`replaced` 恒 null——该路径恒纯插入；快照为规范化后文档）；兜底（`typedAutocloseScheduler`）按注解把 pending 重映射到规范化后文档（落点 = `insertAt`、长度基准 = 重建事务后文档长度、光标随 base 语义落在闭合符后），终态/光标与归一前的原子改写经规范化逐字一致（`| | | ()|`、光标 26）；出站强制暂缓由 `recordLocalChangeSet` 以「pending effect 在场」等价触发（重建丢 `symbolRawInput` 注解——两载体在原始事务上恒同现），仍一笔 edit.request = 一条宿主撤销记录。多 range 键入不进规范化（`normalizeBlankRowInput` 只接管单变更事务，既有边界）；引用容器表格经 `prefixLen` 随行规范化同构；#599 期间的原子改写例外（评审 002 用户裁决的临时收口）随本票废止。两个入口形状同口径（PR #601 评审 001/002）：管道键入口（`tablePipeKeyHandler` 的 blankRow 分支）直发整行计划时携带原始 `|` 载体并补 `input.type`（`blankRowRawInput` 兼作 `protectGridCellContent` 的终态放行标记，整行计划不再被格内防护截断）；`protectGridCellContent` 在规范化之前转义含管道插入（执行序：防护先、规范化后），其改写经 `cellInputEscaped` 注解携带转义前原文供载荷回溯——`x|y` 与 `x\|y` 的驱动载荷可区分，位置/结构截断类改写不附（载荷与 base 同形态）。

### 设置开关

设置键 `editor.symbolAutocomplete`、`editor.symbolSelectionWrap`、`editor.symbolTabEscape` 三个独立布尔开关（均默认开）经各自 Compartment 热重配整组增删。

#139 htmlComment 是首个**带取消分支的插入型操作**：登记 `FORMAT_OPERATIONS` 但不走 INLINE 表（与 wikilink/inlineMath 同类分派），取消分支自行实现——Lezer 实测行内注释节点为 `Comment`、整段（可跨行）为 `CommentBlock`，**不是 HTMLBlock**（那是真 HTML 块，其内注释不可达、不可取消，属允许边界）；空插形态固定 `<!-- -->`（带一个空格——`<!---->` 不解析为 Comment，升级 @lezer/markdown 时 `formatOperations.test.ts` 的 #139 describe 是哨兵）。阅读侧隐藏经 `htmlComment.ts` 的 `stripHtmlComments` 纯函数：**整段真删除（仅保留换行）**——行内不留空位（验收修复：等长空格替换在渲染折叠后残留可见空格，`单<!--注释-->词` 曾显示为 `单 词`）；坐标系安全的前提是全部锚点取行首/行尾偏移（readingBlocks 的 token.map 行号/env.lineStarts 均为原文坐标、查找走 state.doc 原文），新增行内坐标消费者前须先核对此前提，代码保护为保守超集（缩进 ≥4 空格/tab 行不剥，列表续行注释会被多保护——多保护优于误剥）。
