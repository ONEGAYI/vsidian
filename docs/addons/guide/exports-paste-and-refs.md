# 导出转换、粘贴规则与引用视图

返回[附加组件开发指南](../developer-guide.md)。本文汇总通用 Markdown / PDF 导出转换与预检、声明式粘贴规则（含行内/块公式槽），以及只读引用浮窗、组件容器嵌入与全文 Markdown 预览。

## 通用 Markdown 与 PDF 导出转换

在宿主 `enable` 回调中登记转换器（API 1.8.0 起；兼容性需先检测 `context.exportConverters`）。默认只服务通用 Markdown 导出，不接管编辑器显示或 PDF 导出：

```ts
enable(context) {
  if (!context.exportConverters) return
  context.exportConverters.register({
    id: 'my-mermaid',
    title: 'My Mermaid exporter',
    kind: 'code-fence',
    languages: ['mermaid'],
    formats: ['svg'],
    createSession(sessionSignal) {
      sessionSignal.throwIfAborted()
      return {
        async convert({ target, format, theme }, signal) {
          if (target.kind !== 'code-fence') return { ok: false, reason: 'Unsupported target' }
          return { ok: true, format, bytes: await renderSvg(target.source, theme, signal) }
        },
        dispose() {},
      }
    },
  })
}
```

- **匹配与格式**：围栏语言按小写匹配（最近登记的可用组件优先于内置）。图稿声明 `kind: 'embed-file'` 与同步 `matches(target)`，建议同时声明小写、点开头的 `extensions`（支持多段后缀，围栏转换器禁声明）。`formats` 按偏好排序，主题已解析为 `light` / `dark`。
- **会话与失败**：首次请求创建会话，单次请求默认上限 30 秒，停用或取消时遵从信号并在 `dispose` 清理（默认等待上限 5 秒）。返回 `{ ok: false, reason }` 不改用其他转换器；未捕获异常会暂停组件并重选提供者。

### 围栏输出前集中确认权限

自 API 1.9.0 起，围栏转换器检测到 `context.exportConverters?.supportsPreflight` 后可提供 `preflight` 声明外部引用原文与工具名（不要在 `preflight` 中探测文件）。平台先集中确认整批所缺许可，再调用 `convert`：

```ts
enable(context) {
  if (!context.exportConverters?.supportsPreflight) return
  context.exportConverters.register({
    id: 'plot', title: 'Plot', kind: 'code-fence', languages: ['plot'], formats: ['svg'],
    preflight: ({ target }) => ({ reads: [target.source] }),
    createSession: () => ({
      async convert({ target, format, theme, output }, signal) {
        if (target.kind !== 'code-fence' || !output) return { ok: false, reason: 'missing snapshot' }
        const data = await output.read(target.source)
        if (data.status !== 'allowed') return { ok: false, reason: data.status }
        return { ok: true, format, bytes: await drawSvg(data.bytes, theme, signal) }
      },
      dispose() {},
    }),
  })
}
```

- `target.notePath` 指向围栏所在笔记（A 嵌入 B 时从 B 目录起算）；`location` 含 `purpose`（`markdown` / `pdf`）、固定 `version` 与开围栏行首 LF UTF-16 偏移 `from`。
- 每图上限 128 条 `reads`（每条 ≤32,768 UTF-16 码元）和 8 个 `tools`；需外部程序时经 `output.run(job)` 调用（见[编译样例](../../../test/addonApi/publicApiConsumer.ts)中的 `consumeExportPreflight`）。`output` 仅在当次 `convert` 有效，勿跨图保存。
- **目录 Markdown**：按[导出设置](../../specs/markdown-export.md#导出选项与图表)启用转换后参与预检（`mermaid` / `mmd` 看「渲染 Mermaid」）。示例见[公开消费夹具](../../../test/integration/renderSourceProbe/extension.cjs)与[实际产物说明](../../specs/addon-rendering-services.md#64-通用-markdown-目录导出v17807)。
- **PDF**：`location?.purpose === 'pdf'` 时务必使用请求中的 `target.source`，不要重读磁盘笔记（可能来自未保存嵌入或选区）。预览不自动申请权限，正式输出另建会话。详见[PDF 导出探针](../../../test/integration/renderSourceProbe/pdfProbe.mjs)。

## 声明式粘贴转换规则

在宿主 `enable` 调用 `ctx.paste.registerRules([...])` 登记可序列化规则（标签/属性匹配 + 可选 `all`/`any`/`not` 条件树 + `{{槽}}` 模板或显式丢弃）：

- **校验与预算**：整批校验，任一错误（重复 ID、未知字段、非法正则、空条件树或超限）整批拒绝。每组件上限 256 条声明（含嵌套子规则）；条件树与规则嵌套各限 16 层，单条条件树限 64 节点，单次粘贴求值步数限 100,000，正则输入限 4,096 字符（超限按必需取值缺失回退；flags 限 `i`/`m`/`s`/`u`）。
- **执行序与回退**：按优先级降序、组件 ID 升序、规则 ID 升序确定性执行；首条成功接管、单条失败继续、全部未中回退内置。`SCRIPT`/`STYLE` 忽略、纯文本与代码上下文路径不经规则；正则为同步原生 `RegExp`，病态复杂度边界见[正则预算探针](../../research/t02-regex-budget-probe.md)。
- **嵌套子规则**：`children` 槽可声明局部规则集（ID 槽内局部，先子规则后内置）。
- **行内公式槽（API 1.5.0 起）**：`template: '{{tex}}'` 搭配 `tex: { source: { kind: 'text' }, inlineMath: true }`，从命中元素内非块级 MathML 的 `annotation[encoding="application/x-tex"]` 提取 TeX 并以单 `$` 包裹（不转义）；缺失、空白、跨行或定界符冲突时按失败回退。
- **块公式槽（API 1.6.0 起）**：用 `blockMath: true` 替代 `inlineMath: true`（不可同设），仅读 `<math display="block">` 内注解并以独立双美元行包裹，保留 TeX 内部换行。建议将公式规则与普通规则分批登记以兼容旧宿主。

## 只读引用视图与全文预览

### 只读引用浮窗（requestPopup）

仅编辑器页提供。看内容用 `refViews`，编辑目标仍走[文档打开与定位](editing-behaviors-and-commands.md#文档打开与定位)：

```ts
defineAddonPage(ADDON_ID, async (sdk) => {
  const refViews = sdk.refViews!
  const outcome = await refViews.requestPopup({
    source: 'main',
    target: { path: 'notes/ref.md', anchor: { kind: 'heading', heading: '第二章' } },
    trigger: myButtonEl,
    keyboard: false,
  })
  if (outcome.ok) {
    // outcome.handle.close() 只关本次浮窗；isActive() 查询是否在场
  }
})
```

- 互斥锚点：`heading`、`block`、`line`、`range`（`line`/`range` 仅对非 Markdown 文本生效）。
- 单页单浮窗：新请求替换旧请求，旧句柄失效；缺省鼠标语义不抢焦点，触发元素脱树、停用或关页自动释放，恒只读。

### 组件容器嵌入（mountEmbed）

在自有面板内容根或渲染内容根（或其后代）挂载内核只读引用卡片，零正文写入：

```ts
const outcome = await sdk.refViews!.mountEmbed({
  source: 'main',
  target: { path: 'notes/ref.md' },
  container: myPanelRootEl,
})
```

- 非自有或脱树容器拒绝 `invalid-request`；同一容器未释放前重复挂载拒绝 `duplicate-mount`。
- 同目标多处挂载共享解析缓存，但实例/滚动/属性状态独立；句柄释放、容器脱树、停用或关页均整组回收。

### 全文 Markdown 嵌入预览

自 API 1.7.0 起，文件格式组件可经 `sdk.refViews?.registerMarkdownPreview?.(provider)` 注册全文嵌入预览：`matches` 识别已解析 Markdown、`mount(container, target, signal)` 挂载只读视图、`open(target)` 打开原文件。异步挂载完成后请先检查 `signal.aborted`；普通笔记、标题/块/行号引用与悬停仍走默认呈现。见[公开 API 参考](../api-reference.md#markdown-embed-preview-全文-markdown-嵌入预览refviewsregistermarkdownpreview)。
