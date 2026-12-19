# 编辑、输入行为与命令界面

返回[附加组件开发指南](../developer-guide.md)。本文汇总编辑坐标与撤回边界、文档导航、输入行为链、行为禁用态以及命令/菜单/界面与保留键契约。

## 编辑坐标、选区与撤回

- **坐标**：全文 UTF-16 code unit 偏移，页面全程 LF；快照的 `revision` 覆盖页面未确认输入窗口——旧快照提交拒绝 `stale-snapshot`，不自动重试。
- **提交后选区**：`applyEdits` 的 `selection` 支持单对象（单选区）或数组（多光标原子回设，`mainIndex` 恒 0，空数组与越界均拒绝 `invalid-request`）；缺省则保持现有选区重定位。
- **撤回边界**：`applyEdits` 默认独立原子撤回；传 `joinPrevious` 则并入同目标上次原子操作，无前项时拒绝 `history-boundary`。撤销/重做栈归宿主文本管线。
- **目标归属**：操作始终归当前目标文档（在引用 B 中编辑不误改父 A）；按钮、面板与命令回调收到的句柄由平台解析当前活动视图。

## 文档打开与定位

编辑器页 `sdk.views.openDocument()` 按来源视图解析相对路径并打开目标（设置页不提供；支持从 Live、阅读、嵌入与悬停引用发起）：

```ts
const result = await sdk.views?.openDocument({
  sourceInstanceId: 'main',
  target: 'notes/target.md',
  locate: { kind: 'line', line: 3 },
})
```

- `target: ''` 表示来源文档自身。定位三选一：`line`（1-based 正整数，越界不钳到末行）、`heading` 或 `block`（不带 `^`）；后两者仅限 Markdown。
- Markdown 由 Vsidian 打开并保留模式，其他可读文本走原生编辑器；图片与 PDF 不适用，不接受普通链接尾部行号语法。
- 结果分别报告 `opened` 与 `located`，调用方自行呈现失败；来源释放、重载、停用或换代后在途请求失效。

详见[公开 API 参考](../api-reference.md#document-navigation-文档打开与定位viewsopendocument)与夹具 [docNavEditor.ts](../../../test/fixtures/addon-v02/addon/docNavEditor.ts)。

## 输入联想

让作者输入 `:sm` 选表情，在编辑器页面工厂里注册一次即可。这个稳定入口正在开发，旧宿主上用可选链跳过，不必声明实验能力。

```ts
const entry = sdk.suggestions?.register({
  id: 'emoji', purpose: 'emoji', name: { en: 'Emoji', 'zh-cn': '表情符号' }, trigger: ':',
  query({ query }) {
    if (!'smile'.startsWith(query)) return []
    return [{ id: 'smile', label: 'smile', icon: '😄', insertText: '😄',
      highlights: query ? [{ from: 0, to: query.length }] : [] }]
  },
})
if (entry?.ok) sdk.onDispose(entry.dispose)
```

前缀后可以接字母、组合标记、数字、下划线、加减号。光标在 `:sm¦ile!` 时，查询是 `sm`，确认会把 `:smile` 整段替换成 😄，保留感叹号。默认光标落在插入文本末尾；插入 `()` 时可用 `cursorOffset: 1` 把光标放在括号内。字段坐标相对全文，命中范围相对 `label`，均按 UTF-16 左闭右开计算。

候选 ID 必须唯一，图标和文字按纯文本显示。空查询不预选；非空查询默认高亮首项。确认经目标编辑器提交一笔原子编辑，Esc 不改正文。可提前调用 `dispose()` 撤下注册。见[完整 Emoji 消费样例](../../../test/examples/input-behavior/src/emoji.ts)与[公开 API 参考](../api-reference.md#suggestions-register)。

想在浏览候选时把待插入的表情显示在正文中？在这项联想上另行绑定[正文临时预览](experimental-and-contracts.md#联想正文临时预览experimentalsuggestionpreview)。只显示候选列表不需要实验声明。

### 异步候选与连续插入

先选分组，再在同一面板里插入多个符号。第一阶段用 `publish` 展示已到达的部分结果，第二阶段只读取所选组。每次插入单独撤销：

```ts
sdk.suggestions?.register({
  id: 'symbols', name: 'Symbols', purpose: 'symbols', trigger: ';',
  async query({ query }, { stage, signal, publish }) {
    if (stage === 'symbols') return symbolsFor(query)
    publish({ status: 'partial', items: cachedGroups(query) })
    return await loadGroups(query, signal) // 完整候选数组或 { status: 'failed' }
  },
  onAccept({ stage, item }) {
    if (stage === 'main') return { kind: 'stage', stage: 'symbols', query: item.id }
    return { kind: 'insert', text: item.insertText, keepOpen: true }
  },
})
```

上例的 `symbolsFor`、`cachedGroups` 和 `loadGroups` 由组件实现。继续插入从新光标开始，查询变为空；需要保留组别时可改用不同的阶段名存放组 ID。详见[两阶段消费夹具](../../../test/fixtures/addon-v02/addon/suggestionSymbols.ts)与[动作参考](../api-reference.md#suggestions-actions)。

- 旧的单参数 `query` 可继续直接返回数组。异步查询未返回时自动显示加载；返回空数组表示无结果，返回 `{ status: 'failed' }` 表示本次读取失败。回调抛错或未处理的异步拒绝按组件故障上报。
- 同一查询刷新按 ID 保留手动高亮。改词、重查、转阶段和退出使旧查询的 `signal` 终止；后端不能取消时，平台仍会丢弃迟到结果。异步确认同样绑定发起时的内容、选区与阶段。
- `onKey` 同步处理上下键、Enter、Tab 或普通字符。返回 `undefined` 保留默认路径。可返回 `{ kind: 'refresh' }` 重查、`{ kind: 'close' }` 退出，或用 `{ kind: 'command', id: 'favorites' }` 执行组件自己已注册且当前可用的 Live 命令。命令目标是联想所在的实际视图。

### 选择联想用途与来源

如果想为双链提供另一种候选列表，注册 `purpose: 'wikilink'`；替代 Callout 类型列表用 `'callout'`。用户在「设置 → 输入管理 → 输入联想」选择来源后才切换。停用或故障时暂回内置，恢复后继续用原选择。关闭整个用途后，连内置项和直达键也不会打开。要新增独立用途，给 `purpose` 一个稳定且有辨识度的名字，例如 `'notes.citations'`；`id` 只在你的组件内标识实现，不能据此冒充内置来源。

不同用途同时匹配时，平台只查询优先项。用户可拖动行首手柄或在手柄上按上下方向键调整顺序；在打开的会话中按 Ctrl+Alt+空格临时轮换，不改变偏好，也不把需要专用键的联想变成自动联想。查询应监听 `request.signal`，在来源切换时取消工作。

**Provider selection**: Each purpose has one active provider. Registering `wikilink` or `callout` adds an option without replacing the built-in provider. A missing selected provider temporarily falls back to the built-in one unless the purpose itself is off. Cycling between matching purposes does not change saved priorities.

### 按语法位置和按键触发

仅在公式里按 Ctrl+Alt+M 打开符号列表：把 `on` 设为空数组，再用 `shortcut` 登记专用键。只有直达键会尝试这项联想，普通输入和 Ctrl+空格都不会打开它。

```ts
sdk.suggestions?.register({
  id: 'formulaSymbols', purpose: 'formulaSymbols', name: { en: 'Formula symbols', 'zh-cn': '公式符号' },
  on: [], shortcut: { id: 'formulaSymbols', defaultBindings: ['ctrl+alt+m'] },
  trigger: c => c.field?.kind === 'formula',
  query: () => ['α', 'β'].map(symbol => ({ id: symbol, label: symbol, insertText: symbol })),
})
```

- **触发起因**：默认接受输入、删除、输入法定稿和通用唤起，即 `on: ['input', 'delete', 'commit', 'invoke']`。加上 `'enter'` 才响应光标移入，Esc 后仍在同一字段内移动不会反复弹出。直达（`cause: 'direct'`）只由 `shortcut` 提供，命令局部 ID 不得与组件其他命令重复。用户在「快捷键」中改绑或清空；不改组件的触发策略。
- **匹配位置**：`trigger: /@([\p{L}\p{N}_]*)$/u` 匹配本行截至光标的后缀。首个捕获组是查询，缺省用完整匹配；确认替换匹配到的文字。要替换光标右侧的文字，用同步回调返回 `{ from, to, query }`。范围须包含光标或整个选区；`false` 或 `null` 跳过。
- **选词包裹**：声明 `allowSelection: true`，用 `trigger: c => !!c.selectionText.trim()` 匹配单个非空选区。返回 `true` 时，默认以所选文字为查询并替换选区，折叠光标则原位插入。可返回 `insertText: '[[' + c.selectionText + ']]'` 包裹成双链。多选区不打开。
- **读取上下文**：`line` 为光标所在行，`anchor/head` 保留选区方向；`containers` 从外到内，例如列表、Callout 正文、双链。读 `field.kind` 可区分文件、标题、块、显示文字、公式和 Callout 类型。输入中的槽也有范围，例如 `> [!]` 中光标在感叹号后时为零宽 `callout-type`，并不改变正式渲染。所有位置都是来源实例全文 LF、UTF-16 偏移，`to` 不含右端。

**Keyboard-only suggestions**: Use `on: []` with `shortcut` to require a dedicated, rebindable shortcut. The synchronous trigger still checks the focused Live editor, including editable embeds. The example above reads the formula field without experimental APIs. Use `allowSelection: true` to accept one selection; a trigger returning `true` replaces that selection. Multiple selections, IME composition and sync updates never start a session.

### 独立搜索与控件

当查询文字不该写进正文时，在注册参数里加 `controls`。例如让用户先筛选类别，再搜索符号：

```ts
controls: {
  search: { label: '搜索符号', autoFocus: true },
  filters: [{ id: 'all', label: '全部' }, { id: 'math', label: '数学' }],
  preview: { label: '预览' },
  buttons: [{ label: '插入', action: { kind: 'accept' } }],
  hints: ['↑ ↓ 选择', 'Enter 插入', 'Esc 退出'],
}
```

控件均可省略。筛选默认选中第一项，在 `query({ query }, { filter })` 中用当前搜索词与标签 ID 过滤候选。候选的 `preview` 是面板内的纯文本，不改正文。按钮可执行联想动作；`accept` 仅在有高亮时启用，和单击候选走同一确认路径。

默认焦点在正文，单击搜索框才切换；`autoFocus: true` 会在打开时聚焦搜索，包括由输入自动触发的情况。**建议组件在自己的设置页提供自动聚焦开关**，方便习惯继续在正文输入的用户关闭此行为。平台不另设开关。

在搜索框里，Tab 切换控件，上下键移动高亮，Enter 确认。输入法定稿前不查询中间文字。Esc 先收起已展开的预览，再退出联想，丢弃独立搜索词并回到原编辑位置。见[符号选择样例](../../../test/examples/input-behavior/src/symbolPicker.ts)与[控件参考](../api-reference.md#suggestions-controls)。

### 联想网格与分栏

想把同一组候选改成符号网格，在组件清单的 `vsidianAddon` 下声明 `"experimental": { "suggestionLayout": "^1.0.0" }`。先用 `suggestions.register` 注册上例控件，假设其局部 ID 是 `symbols`，再用同一 ID 排列它们：

```ts
const grid = sdk.experimental.suggestionLayout?.register('symbols', {
  kind: 'column', children: [
    { kind: 'search' },
    { kind: 'row', children: [
      { kind: 'column', scroll: true, children: [{ kind: 'filters' }] },
      { kind: 'grid', columns: 8 },
    ] },
    { kind: 'row', children: [{ kind: 'preview' }, { kind: 'buttons' }] },
    { kind: 'hints' },
  ],
})
```

用 `row` 和 `column` 嵌套分栏，`scroll: true` 让该区域独立滚动。每个已配置控件须恰好出现一次，另放一个候选区（`list` 或 `grid`）。网格优先显示候选的 `icon`，没有图标则显示文字。列数是上限（1–12，默认 6），窄窗自动减列。上下键按实际行移动；搜索框为空时左右键选相邻项，有文字时移动插入点。

第三个参数可按阶段名提供另一棵布局树，例如把详情阶段改回文字列表。布局从下次打开开始生效。若 `grid?.ok`，调用 `grid.dispose()` 会关闭使用这份布局的面板，保留普通联想注册。仅使用标准列表或常用控件时，不声明此入口。见[完整符号网格示例](../../../test/fixtures/addon-v02/addon/symbolGrid.ts)与[入口参考](../api-reference.md#suggestion-layout-experimental)。

**Experimental suggestion layouts**: Declare `suggestionLayout: "^1.0.0"` in the add-on’s experimental manifest. Register a suggestion first, then pass its local ID, a layout tree and optional stage-specific trees to `sdk.experimental.suggestionLayout.register`. Include each enabled control exactly once and either a list or a responsive grid. Disposing the layout preserves the standard picker. Standard controls alone require no experimental declaration.

### 联想槽位与面板自绘

如果只是重排控件，用上面的布局入口即可。需要画颜色、波形等自定义内容时，在 `vsidianAddon.experimental` 单独声明 `"suggestionRender": "^1.0.0"`。先注册稳定联想，再用相同的局部 ID 替换一处。比如已有 `swatch` 注册了 `controls.preview`，下面把预览变成可点击的色块：

```ts
const binding = sdk.experimental.suggestionRender?.register('swatch', 'preview', (root, signal) => {
  const button = document.createElement('button')
  root.append(button)
  let choose: () => void
  button.addEventListener('click', () => choose(), { signal })
  return frame => {
    const color = frame.items.find(item => item.id === frame.activeId) ?? frame.items[0]
    button.hidden = !color
    if (!color) return
    button.style.backgroundColor = color.id
    button.textContent = color.id
    choose = () => frame.accept(color.id)
  }
})
```

- 选 `search`、`filters`、`preview`、`buttons`、`hints` 中已声明的一项，或用 `list` 替换候选区。其余槽位仍可按实验布局排列。选 `panel` 则自绘整个内部，不再排列标准控件，定位和外框始终由平台负责。见[预览按钮和完整色板](../../../test/fixtures/addon-v02/addon/colorPicker.ts)。
- 每次打开只挂载一次；返回同步绘制函数，随结果、高亮与阶段更新。仅在 `root` 内创建 DOM 和样式，沿用主题变量，提供键盘与可见焦点。Shadow DOM 隔离选择器，不提供脚本沙箱。用 `signal` 回收订阅。若 `binding?.ok`，`binding.dispose()` 会关闭该自绘面板，下次回到标准联想。
- 自绘输入框在 `input` 与 `compositionend` 中调用最新帧的 `frame.search(value)`。用真实点击或按键同步调用 `frame.accept(id)`；平台按 ID 走原确认路径，处理成功返回 `true` 并消费该事件。绘制过程、过期帧与输入法组词期间不能提交。Esc 和联想轮换键保留给平台。

**Experimental suggestion rendering**: Declare `suggestionRender: "^1.0.0"` independently. Register one slot or the entire `panel` by the same local ID as the stable suggestion. Mount inside the supplied root, return a synchronous update function, and clean up on abort. Keep focus visible. Call the latest frame’s `search` on input and composition end, or `accept(id)` from a click or keydown. The platform owns positioning, Escape, cycling and edit validation. Disposing the binding restores the standard picker on the next open.

### 只换双链界面

[双链阶段标签](../../../test/examples/input-behavior/src/wikilink.ts)直接消费稳定 SDK。它按阶段调用 `files`、`headings` 或 `blocks`，只给候选加徽章，保留原顺序、`id` 和 `wikilink` 对象。确认返回 `{ kind: 'wikilink' }`，不自行生成路径、别名或块 ID。安装输入行为样例后，在「设置 → 输入管理 → 输入联想 → 双链」选「双链阶段标签」；关闭组件后，重新唤起会临时使用内置列表。

**English**: [Link badges](../../../test/examples/input-behavior/src/wikilink.ts) changes only the presentation of file, heading and block suggestions. Keep each item’s ID and original `wikilink` object, then return `{ kind: 'wikilink' }` to let the editor validate and commit the selection. Select the provider under Settings → Input management → Input suggestions. Disabling it restores the built-in list until the provider is available again.

### 重排双链文件候选

如果只是想把常用目录提前，不要自己拼接链接。在实际选用的双链实现中，直接返回 `files` 的结果：

```ts
sdk.suggestions?.register({
  id: 'notesFirst', purpose: 'wikilink',
  trigger: c => c.field?.kind === 'wikilink-file' || c.field?.kind === 'wikilink-heading' || c.field?.kind === 'wikilink-block',
  name: { en: 'Notes first', 'zh-cn': '笔记目录优先' },
  query(_, { wikilink }) {
    if (wikilink?.stage === 'block') return wikilink.blocks()
    if (wikilink?.stage === 'heading') return wikilink.headings()
    if (wikilink?.stage !== 'file') return []
    const priority = (path: string) => Number(path.startsWith('Notes/'))
    return wikilink.files(items =>
      [...items].sort((a, b) => priority(b.wikilink.path) - priority(a.wikilink.path)))
  },
  onAccept() { return { kind: 'wikilink' } },
})
```

`files` 在当前来源笔记所属根内查询。空查询不预选；向下到末项可继续加载。变换对每次刷新后的整份列表生效。可以改 `label` 和 `subtitle`，保留每项的 `id` 和原 `wikilink` 对象。默认确认也会委托平台，不能用修改后的 `insertText` 指定目标。例如在 `![[a¦old#章节|手写]]` 确认文件后，整段 `aold` 被替换，锚点和显示文字原样保留。

仅注册不会接管双链。显示文字内、代码中、围栏未闭合或请求已过期时不能通过此入口查询或确认文件。见[消费样例](../../../test/fixtures/addon-v02/addon/emojiEditor.ts)与[双链文件参考](../api-reference.md#wikilink-files)。

**English**: In the selected wikilink provider, return `request.wikilink.files(transform)` to reuse the editor’s file search. Keep the original item ID and `wikilink` object when reordering. The default acceptance, or `{ kind: 'wikilink' }` in `onAccept`, applies the editor’s path and alias rules to the current source note. Expired items cannot be accepted.

### 从文件继续选择标题

在文件字段末按 `#`，已高亮的文件会补全，组件会在同一个面板里收到 `stage: 'heading'` 的查询。上例用 `wikilink.headings()` 保留原排序；若想把一级标题提前，可返回 `wikilink.headings(items => [...items].sort((a, b) => a.wikilink.level - b.wikilink.level))`。

`target` 为空时查询本篇，例如 `[[#预¦]]` 选中“预算”后得到 `[[#预算]]`。同名标题不合并；用 `line` 和 `level` 区分它们。按 `|` 可接受当前高亮并编辑显示文字；字段中部按分隔符不接受高亮。保留默认按键时无需在 `onKey` 里重复插入标记。详见[双链标题参考](../api-reference.md#wikilink-headings)。

**English**: At the end of a file field, `#` accepts the highlighted file and opens the heading query in place. Return `wikilink.headings()` for the default order. An empty `target` means the current note; duplicate headings remain separate, with one-based line numbers and heading levels.

### 选择带或不带 ID 的块

输入 `[[笔记#^段落¦]]` 时，`wikilink.blocks()` 同时搜索片段与已有 ID。要把已有编号的块排在前面，可以把上例中处理 `block` 的分支改为：

```ts
if (wikilink?.stage === 'block') {
  return wikilink.blocks(items => [...items].sort((a, b) =>
    Number(!!b.wikilink.blockId) - Number(!!a.wikilink.blockId)))
}
```

不要自行生成 ID。查询阶段不会改动目标；`blockId` 为空时，确认才请求宿主补写。若确认时索引正在刷新，平台先重新核验当前选择；目标或版本已变则需要用户再选一次。只读或补写失败保留输入。已有 ID 直接复用。同文档的链接与新增标记一次撤销；跨文档撤销时，若标记已被改动或另有引用，平台保留它。详见[块查询与受控补写](../api-reference.md#wikilink-blocks)。

**English**: `wikilink.blocks()` lists blocks with and without IDs. Keep the original candidate credentials. Only an explicit acceptance can request a new ID. The editor does not save either document automatically. Undo is a single edit in the same document; removing a new ID from another note depends on the target version, marker and references.

## 输入行为链

### 触发面与优先序

- **驱动事件**：普通键入（`input.type`）、删除白名单（`delete.backward` / `forward` / `selection` / `cut` / `line`；`delete.dedent` 不纳入）及 IME 组合定稿（`input.type.compose`、`inputText` 为净定稿文本）。
- **不驱动场景**：IME 候选期、取消、空白格组合、以及块级代码上下文（frontmatter、围栏/缩进代码块、块级 HTML）；**行内代码内的键入与定稿照常驱动**。
- **统一原始输入与单次驱动**：键入路径、表格空白行首笔规范化和 IME 定稿路径均只以原始输入驱动一次，内置补全/包裹退为携带内置来源标记（`builtinEditOrigin`）的微任务兜底，不会触发二次驱动。
- **优先序**：行为链先、内置兜底。组件先改写区间则生效，内置包裹自动让位；无适用修饰时内置补全/包裹照常执行。
- **上下文字段**：`inputText` 为插入侧净文本；`replaced` 为替换/删除侧（键入替换选区为被替换文本，删除为被删文本，事务前 LF 坐标；IME 定稿为被组合覆盖的文本，纯插入与迟入组合为 `null`）；`docUri` 为当前目标文档 URI。

### 行为名多语言

`sdk.behaviors.register({ id, name, onInput })` 的 `name` 支持单语言字符串或 BCP47 小写键映射（如 `{ en: 'Auto pairs', 'zh-cn': '括号补全' }`）：

- 页面语言以 `zh` 开头按 `zh-cn` → `zh` → `en` 回退，其余试 `en`，全缺取字典序最小键值；切换语言后已注册行为名即时跟随。
- 上限 32 项、键 ≤64 字符、值非空 ≤256 字符，规整后重复键会被拒绝。**注册后不得修改传入的 `name` 对象**（平台不深拷贝）。`description` / `examples` 当前仍为单语言字符串。

## 行为禁用态只读可见

编辑器页与设置页均提供只读的 `sdk.behaviorState`：

- `enabledState()` 返回 `{ addonRunState: 'enabled' | 'user-disabled', disabled }`（本组件被禁行为的局部 ID 集）。
- `onEnabledChange(cb)` 在宿主落库后即时通知并返回退订函数（组件释放时自动回收）。
- 宿主层开关（组件停用或单项禁用）与组件自身规则开关相互独立，实际生效需两层同开；组件停用后设置页仍可查询与订阅。

## 命令、菜单、面板与快捷键

- **命名空间**：公开 ID 由平台注入 `<addonId>.<localId>`（局部 ID 禁点号），不存在覆写、隐藏或接管内置菜单项的入口。
- **命令目标句柄**（原 `§4.3`）：`sdk.commands.register` 与界面按钮 `onClick` 回调均携带执行时刻的目标视图句柄（焦点在嵌入 Live 内时指向该嵌入实例，否则主正文，无活动视图为 `null`），组件不必再用 `document.activeElement` 探针防误写：

```ts
sdk.commands?.register({ id: 'format', title: '格式化', mode: 'live', writes: true }, (target) => {
  if (!target || !target.info.editable) return
  void target.editor.applyEdits({ /* ... */ })
})
```

- **默认绑定的保留 `Tab` 与上限**（原 `§4.7`）：
  - **裸 `Tab` 与 `Shift+Tab` 恒被拒绝**（`tab-forbidden`），因属于平台情境输入固定链（围栏越界 → 表格导航 → 行缩进）；`ctrl`/`alt`/`meta` + `Tab` 放行，但需实测目标环境是否被 VS Code 或系统占用。
  - 已知边界：用户绑定通道（设置页键位捕获与存储）当前不拦截保留 `Tab`，请勿引导用户绑定裸 `Tab`/`Shift+Tab`。
  - 默认绑定数组上限 **4 条**（`too-many`，按原始数组长度计，不折抵去重）。
