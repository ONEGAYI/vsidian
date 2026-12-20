# 横向契约、实验入口与版本兼容

返回[附加组件开发指南](../developer-guide.md)。本文汇总跨能力组的横向契约（原 `§4`）、实验入口边界与版本兼容/移除规则。变更横向契约视为契约演进，须随版本声明与迁移说明显式推进。

## 怎样确认实验入口已转正或退役

先看[实验入口跟踪表](../api-reference.md#实验入口跟踪)。最近决定中的「待发布」是迁移计划；只有「实际稳定发行」列出现带链接的 API 版本，才能按该版本声明稳定依赖。若旧实验入口仍标为可用，使用它的组件仍需声明对应实验范围。退役按本体版本跟踪，完成后表中保留原入口和交付链接。

维护者可运行 `npm run check:addonlifecycle`，查看目标候选能否继续发布和还缺什么证据。上传失败时重试原候选，新的本体版本不能代替原发布回执。登记方式见[交付判定与回执登记](../../specs/addon-api-lifecycle.md#54-交付判定与回执登记g03-864)。

## 五个编辑器页接口迁移

五个接口已于 Vsidian `1.23.0` / API `1.11.0` 正式转正。本节示例使用顶层入口；设置页不提供这些能力。

| 稳定入口 | 兼容旧宿主时保留的清单声明（`vsidianAddon.experimental`） |
| --- | --- |
| [`sdk.cm6`](../api-reference.md#page-cm6) | `"cm6": "^1.1.0"` |
| [`sdk.headingFold`](../api-reference.md#page-heading-fold) | `"headingFold": "^1.0.0"` |
| [`sdk.viewIdentity`](../api-reference.md#page-view-identity) | `"viewIdentity": "^1.0.0"` |
| [`sdk.syntax`](../api-reference.md#page-syntax) | `"syntax": "^1.0.0"` |
| [`sdk.hostSettings`](../api-reference.md#page-host-settings) | `"hostSettings": "^1.0.0"` |

- **仍支持旧版**：保留原 API 范围及用到的实验声明。旧代码可继续运行；逐步迁移时可写 `const syntax = sdk.syntax ?? sdk.experimental.syntax`。同一编辑器页上的新旧路径返回相同对象。
- **仅支持转正后的版本**：等跟踪表确认已发行，再将 `vsidianAddon.api` 的下限提高到实际发行版本，移除上表中相应的实验声明，直接使用顶层属性。联想布局、自绘、临时预览仍需分别声明。

## 扩展槽装配范围与视图身份

- **扩展槽装配范围**（原 `§4.1`）：`sdk.registerExtension` 登记的 CM6 扩展**当前仅装配到主正文 Live 实例**，嵌入与悬停视图不经装配。但**不要在逻辑中推定回调的 `view` 一定是主正文**——请用视图身份反查确定目标。
- **视图身份反查**（原 `§4.2`）：经 `sdk.viewIdentity.instanceIdOf(view)` 将 CM6 `EditorView` 反查为 views 面实例 ID（`'main'` 或 `'embed:<hostId>'`；非平台实例返回 `null`）。

```ts
defineAddonPage('publisher.my-addon', (sdk) => {
  if (!sdk.cm6) return
  const { keymap } = sdk.cm6.view
  const identity = sdk.viewIdentity
  sdk.registerExtension(keymap.of([{
    key: 'Enter',
    run: (view) => {
      const instanceId = identity?.instanceIdOf(view)
      if (!instanceId) return false
      const folds = sdk.headingFold?.folds(instanceId)
      return Boolean(folds)
    },
  }]))
})
```

- **命令目标句柄**（原 `§4.3`）：见[编辑、输入行为与命令界面](editing-behaviors-and-commands.md#命令菜单面板与快捷键)。
- **SDK 方法接收者绑定**（原 `§4.6`）：调用 SDK 各面方法请保持接收者绑定（写 `sdk.views.list()`，不要解构后裸调）；当前虽为闭包实现，但平台不承诺永久免绑定。

## CM6 共享运行时与边界

经 `sdk.cm6` 获取共享运行时：

- **暴露面**：`state` 与 `view` 为整模块命名空间；`language` 仅为语法树读取子集（`syntaxTree` / `ensureSyntaxTree` / `syntaxTreeAvailable`），不暴露 `LRLanguage`、`foldGutter`、`indentUnit` 等注册类成员（类型可 `import type`）。
- **重要边界**：live 编辑器的 Markdown 语法树是内核私有增量解析，`syntaxTree()` 在 live 状态上**恒返回未解析空树**。行类型判定请改用 `sdk.syntax`。
- **按键拦截与优先级**：经 `registerExtension` 挂 CM6 keymap 分两层——**普通 keymap** 在平台情境链不处理时接手（适合 Tabout 兜底）；**抢先层**用 `Prec.high` 包裹（返回 `false` 落穿平台链）。**撤销/重做**（`Mod-z` / `Shift-Mod-z` / `Mod-y`）是 `Prec.highest` 的平台保留键闸，addon 无法抢占；Esc 与宿主级快捷键同理不开放抢先。

## 标题折叠与 hideTo 换算

`sdk.headingFold` **Live-only**（reading 态与 hover 只读视图拒绝 `read-only`，设置页不提供）：

- 查询面 `folds(instanceId)` / `foldable(instanceId)` 共享同文档版本派生缓存（O(标题数) 过滤，热路径可直接调用，无需自建行门槛节流；返回逐项拷贝）。
- 命令面 `apply(instanceId, op, options?)` 支持 `fold` / `unfold` / `toggle`（选区驱动）、`foldAll`（唯一接受 1–6 整数 `upToLevel`）与 `unfoldAll`；`foldAt` / `unfoldAt` 按区间键批量操作。折叠是视图态，零写回、不进撤销栈。
- **`hideTo` 与 Obsidian 上游换算**（原 `§4.5`）：本平台 `hideTo` 位于下一标题行首（换行符之后），上游在末行行尾（换行符之前）。`hideFrom` 两侧一致。

| 场景 | 上游行尾口径 |
| --- | --- |
| 区间被下一标题截断（常态） | `hideTo - 1` |
| 折到文档末尾且以换行结尾 | `hideTo - 1` |
| 折到文档末尾且无尾随换行 | `hideTo` |

## 与 Obsidian 上游语义对照（sdk.syntax）

`sdk.syntax` **Live-only**，提供 µs 级单点查询（不暴露树/节点句柄，不扫描全文）：

- `lineTypeAt(instanceId, pos)` 返回 `frontmatter` / `code` / `formula` / `table` / `heading` / `quote` / `list` / `text`；`inlineAt(instanceId, pos)` 返回 `code` / `formula` / `none`。`pos` 为全文 LF UTF-16 code unit 偏移（非负整数，越界钳制到文末）。
- **判定链**：`lineTypeAt` 依次检查 frontmatter 区间 → 跨行 `$$` 块表（块级代码内不命中）→ 树链枚举（`code > table > heading > list > quote`）→ 单行闭合块 `$$x$$`（独占一行）→ `text`。`inlineAt` 依次检查 frontmatter（恒 `none`）→ 行内代码（`code`）→ 其余代码上下文（`none`）→ 公式块表/行内扫描（`formula`）→ `none`。
- **移植对照**：
  - **frontmatter**：文档头部 8192 字符有界扫描，区间按行级判定；fm 为源码态，`inlineAt` 恒 `none`。
  - **公式**：段内 `text $$x$$ tail` 的行类型为 `text`（`inlineAt` 在公式位置为 `formula`）；独占一行的非空 `$$x$$` 为 `formula`；未闭合 `$$` 降级 `text`。
  - **callout**：公开行类型枚举保持八值稳定，callout 行统一判 `quote`；需细分的组件请按标记行自判。
  - **嵌套优先级**：引用内列表、列表内引用按 `code > table > heading > list > quote` 逐位置判定（如 `> - item` 的 `>` 处判 `quote`、内容处判 `list`）。
- **`nodeNames` 诊断载荷**：祖先链节点名快照，**显式非稳定**，仅供诊断，勿用于逻辑分支。

## 宿主设置白名单读取（sdk.hostSettings）

`sdk.hostSettings` 仅编辑器页提供（不按视图模式门控）：

- `get(key)` 同步读取白名单宿主设置当前生效值（首项 `editor.readingBreaks`）；白名单外拒绝 `invalid-key`，快照未达/缺键回定义表默认值。
- **拉取式跟随热更**：无变更推送通知，宿主保存后下次 `get` 即新值，需即时感知时在输入回调中重读。

## 联想正文临时预览（experimental.suggestionPreview）

要在输入 `:sm` 后先看表情再确认，给组件 `package.json` 的 `vsidianAddon.experimental` 增加 `"suggestionPreview": "^1.0.0"`。仅编辑器页提供此入口；声明后，宿主缺少该入口或实验版本不符将拒绝接入整个组件。只有稳定联想时无需声明。

在[注册 Emoji 联想](editing-behaviors-and-commands.md#输入联想)成功后，用同一个组件的局部 ID 绑定：

```ts
const preview = sdk.experimental.suggestionPreview?.register('emoji', ({ item }) =>
  item.insertText ? { kind: 'text' } : null)
if (preview?.ok) sdk.onDispose(preview.dispose)
```

- 高亮变化时同步返回描述。`{ kind: 'text' }` 在当前字段后显示 `insertText` 纯文字，换行显示为 ↵；`{ kind: 'callout', type: 'tip' }` 显示类型标识、图标和配色；`null` 不显示。不要在回调中调用编辑接口。
- 取消、切换、目标失效或组件故障时平台清理。单独调用 `preview.dispose()` 只撤下预览；释放联想同时释放预览。确认仍经原联想的确认动作提交。
- [组件样例](../../../test/fixtures/addon-v02/addon/suggestionPreview.ts)与[接口参考](../api-reference.md#suggestion-preview-experimental)。

**English**: Declare `"suggestionPreview": "^1.0.0"` under `vsidianAddon.experimental`, then bind the local ID after `sdk.suggestions.register` succeeds. Return `{ kind: 'text' }`, `{ kind: 'callout', type: 'tip' }`, or `null` synchronously. Browsing leaves the source, saved and exported text, and undo history untouched. Only confirmation commits the selected result.

## 版本兼容与移除规则

- **API 版本独立于 Vsidian 本体版本**：兼容判定比较清单 `api` 范围与宿主 `ADDON_API_VERSION`（当前 `1.13.0`，随 Vsidian `1.26.0` 发行；兼容承诺自 `1.1.0` 起）。
- **稳定能力引入速查**：`inlineMath`（1.5.0）、`blockMath`（1.6.0）、`registerMarkdownPreview`（1.7.0）、`exportConverters`（1.8.0）、`runtimeResources` / `setup.tools` / `settingsNavigation` / `settingsControls` / `renderers.references` / `renderers.execution` / `aliases` & `caseInsensitive` / `exportConverters.supportsPreflight`（1.9.0）、`setup.tools.registerDynamic` 与 Live 围栏来源跨文档版本延续（1.10.0）、`sdk.cm6` / `sdk.headingFold` / `sdk.viewIdentity` / `sdk.syntax` / `sdk.hostSettings` 转正与 `callouts.register` / `sdk.suggestions.register`（1.11.0）、输入联想键盘快照/会话信号/确认命令上下文/禁用候选与命令历史退出键保护（1.12.0）、编辑器主题登记与图表主题灯牌和预览（1.13.0）。
- **实验入口**：当前版本、可用性和实际发行见[实验入口跟踪表](../api-reference.md#实验入口跟踪)。实验能力可能随版本调整，不随稳定 API 弃用期限承诺；使用前须在清单声明兼容范围。
- **稳定移除双门槛**：在[公开参考](../api-reference.md#稳定-api-移除规则)查找具体能力首次正式公告的弃用版本、日期与替代方案。自正式公告 5 天规则的 API 版本（含）起，首次声明弃用的能力须满 5 天；此前的声明仍须满 30 天，重复公告不重新计时。无论哪种期限，移除前还须已发行至少两个后续 API 次版本。补丁、候选、执行移除的版本和本体升版不计。无法确认起点时不能移除。

例如 API 1.2.0 弃用的 `CODEX_THEME_ID` 与 `resolveThemePreferred` 第二参仍适用 30 天。前者改用默认主题或组件主题引用；后者仅传 `appearance.theme` 首选值。即使新规则生效后再次提示迁移，也不改变原期限。

历史发行日期与逐版变更见 [CHANGELOG-API.md](../../../CHANGELOG-API.md)。
