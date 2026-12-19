# 渲染提供者与主题

返回[附加组件开发指南](../developer-guide.md)。本文汇总代码块渲染接管、围栏来源读取与错误定位、复制与单图导出、别名热更新、依赖订阅与缓存分区，以及统一主题登记与主题环境。

## 登记 Callout 类型

让 `> [!review] 审阅` 在实时预览和阅读模式中显示勾选图标与指定颜色，只需在宿主的 `enable` 中登记类型。此入口开发中，兼容旧宿主时请先判断它是否存在。

```ts
vsidian.registerAddon(context.extension, {
  enable(ctx) {
    if (!ctx.callouts) return
    const result = ctx.callouts.register({
      id: 'review', color: '#df389e', icon: 'lucide-check',
      aliases: ['rv'], nameZh: '审阅',
    })
    if (!result.ok) console.warn(result.reason)
  },
})
```

- 标识与可选别名仅含英文字母、数字、下划线或连字符，不区分大小写。不能占用内置名称或其他类型的别名。`[!Rv]` 会获得同一外观，原文保留，CSS 仍能用 `[data-callout="rv"]` 单独命中。
- `color` 支持十六进制色、RGB 三元组（如 `223, 56, 158`）或 `var(--变量名)`。`icon` 支持[随包 Lucide 集合](../../../src/shared/calloutIcon.ts)中的标识或 SVG 字符串；SVG 在显示时净化。用户仍可用 `--callout-color`、`--callout-icon` 覆盖默认值。
- 同一类型有多个来源时，首次发现按组件 ID 升序选取。后装组件不抢占已有来源。停用、故障或释放时平台自动撤回该组件的类型；也可对成功返回值调用 `dispose()` 提前撤回。全部来源不可用时保留原始类型，回落到 note 外观。

## 代码块渲染与单图导出

新安装的兼容且已启用组件会自动接管所支持语言的显示（重启、重复注册或普通升级不算新安装；组件正常运行但渲染有缺陷时平台不自动回退）。

在 `sdk.renderers.register` 中声明 `exportFormats: ['svg']` 并由 `exportSvg` 返回完整 SVG 后，平台会用同一产物自动提供弹窗、SVG/PNG 文件导出、「复制图片」与「复制 SVG 源码」（无需自行注册菜单或操作剪贴板）。

- 仅提供 `mount` 的组件保持 `exportFormats: []`；实时预览中的「复制源码」始终复制围栏内原文。
- 引用其他文件的图表应使用回调的 `context.source`，不要复用另一篇同码围栏的产物。

详见[公开消费夹具](../../../test/integration/renderSourceProbe/referenceEditor.mjs)与[独立窗口站验证入口](../../specs/addon-rendering-services.md#单图复制与导出v15)。

## 从围栏所在的笔记读取文件

A 嵌入 B 且两篇笔记均引用 `./data.csv` 时，给提供者声明 `usesSource: true` 并把 `context.source` 原样传回 `sdk.renderers.references`，即使仅打开了 A，B 内的围栏、弹窗与单图导出也会按 B 所在目录解析。

```ts
const refs = sdk.renderers?.references
if (refs) sdk.renderers?.register({
  rendererId: 'table', label: 'CSV', languages: ['csv-data'],
  modes: ['live', 'reading'], exportFormats: [], usesSource: true,
  mount(container, code, { source }) {
    container.textContent = code
    if (!source) return
    const file = code.trim()
    const show = async (event?: Event) => {
      const result = event
        ? await refs.request(source, file, event)
        : await refs.read(source, file)
      if (result.status === 'allowed') {
        container.textContent = new TextDecoder().decode(result.bytes)
      } else if (result.status === 'permission-required') {
        const button = document.createElement('button')
        button.textContent = '允许访问'
        button.onclick = e => { void show(e) }
        container.append(button)
      }
    }
    void show()
  },
})
```

- **静默查询与读取**：`query` 只查状态，`read` 在已授权时返回 `Uint8Array`（单次上限 12,000,000 字节）。输入为执行宿主上的路径原文（不接受 URL）；资源根取最具体的所属工作区文件夹，单文件取笔记目录。相对与绝对越界路径均需授权，无权返回 `permission-required` 且不探测目标。
- **主动申请**：仅在本次挂载内真实点击或确认键处理器中同步调用 `request`（每次事件限一次）。用户可选择仅本次、此文件或所在目录；「仅本次」字节只在当次返回，持久记录可在「权限管理」管理，与其他组件和内置图片隔离。
- **实时预览延续（API 1.10.0）**：若平台能连续跟踪同一未改写围栏且原挂载仍在，围栏外编辑不会使 Live `source` 失效，在途读取与已建 `watch` 继续保留；请勿将 `onDidInvalidate` 当作整篇笔记变更通知。阅读、弹窗与单图取图仍固定原版本快照。
- **处理失效**：`refresh` 与 `exportSvg(code, language, context?)` 同样接收上下文。句柄不可复制、序列化或跨组件转交；用 `onDidInvalidate(source, listener)` 清理关联任务与缓存，返回对象可 `dispose()`。无来源或未保存时保留源码；拒绝、未找到、不可访问与超限分别返回 `denied`、`not-found`、`inaccessible`、`too-large`。

旧宿主先检测 `references`；不声明 `usesSource` 的渲染器仍收原上下文与两个取图参数。参见[可编译示例](../../../test/addonApi/publicApiConsumer.ts)与[公开消费夹具](../../../test/integration/renderSourceProbe/referenceEditor.mjs)。

### 从诊断跳到围栏正文

声明 `usesSource: true` 后，实时预览的 `mount` 与 `refresh` 可收到 `context.revealLine`：

```ts
if (context.revealLine) {
  const button = document.createElement('button')
  button.textContent = '定位错误'
  button.onclick = event => { context.revealLine?.(2, event) }
  container.append(button)
}
```

直接传按钮真实事件，不要先 `await`。行号从正文首行起算（不含开围栏）；成功时展开源码并将光标移至该行内容开头（跳过引用前缀）。越界、挂载失效或手势不可用时返回 `false`；阅读模式、取图与释放不提供此方法。

## 热更新围栏别名

需要让 `signal`、`Signal` 和 `SIG` 共享同一渲染器时，只注册一次并声明 `aliases` / `caseInsensitive: true`（需要区分大小写时省略 `caseInsensitive`）：

```ts
const renderer = sdk.renderers?.register({
  rendererId: 'signal', label: 'Signal',
  languages: ['signal'], aliases: ['sig'], caseInsensitive: true,
  modes: ['live', 'reading'], exportFormats: [],
  mount(container, code, { language }) {
    // 围栏写 SIG 时这里收到的也是 SIG。
    container.textContent = language + ': ' + code
  },
})

function applyAliases(next: readonly string[]) {
  return renderer?.updateAliases?.(next) ?? false
}
```

- `updateAliases` 整组替换别名（传 `[]` 仅保留主标记）；停用整个类型调用 `renderer?.dispose()`。不要为每个别名注册不同 `rendererId`。
- 主标记与别名合计最多 32 个，每个 ≤64 个 UTF-16 码元，禁空禁重。旧宿主句柄无 `updateAliases`。
- 按去空白后的完整标记匹配（忽略大小写时 `toLowerCase()`）；`SIG extra` 不匹配 `sig`。旧精确提供者与内置 `mermaid` 不受影响。

详见[公开 API 参考](../api-reference.md#renderer-aliases-按提供者匹配大小写与热更新别名)与[消费夹具](../../../test/integration/renderSourceProbe/referenceEditor.mjs)。

## 订阅文件变化与隔离缓存

成功读取引用文件后，可对每个实际依赖文件调用一次 `refs.watch?.(source, file, listener)`（只查询、未获准读取和「仅本次」不建立监听；弹窗与导出按快照取图不重绘）：

```ts
// 放在 mount 中；refs、source、file 和 container 沿用上方 CSV 示例。
let revision = 0
let watch: { dispose(): void } | undefined
const draw = async () => {
  const current = ++revision
  const result = await refs.read(source, file)
  if (current !== revision || result.status !== 'allowed') return
  watch ??= refs.watch?.(source, file, ({ kind, visible }) => {
    ++revision
    container.textContent = code
    if (kind === 'changed' && visible) void draw()
  })
  container.textContent = new TextDecoder().decode(result.bytes)
}
refs.onDidInvalidate(source, () => {
  ++revision
  watch?.dispose()
  container.replaceChildren()
})
void draw()
```

- **事件与可见性**：`deleted` 表示删除，`inaccessible` 表示暂不可访问或路径不再安全，`changed` 表示变更或恢复可读。屏外收到 `visible: false` 时仅作废旧任务与缓存，回视口时会补送 `visible: true`。异步渲染回填前须核对任务序号。
- **自动清理**：不再使用时调用 `watch?.dispose()`；光标入围栏、挂载退场、停用或撤权均自动清理。
- **跨挂载缓存**：用 `await refs.cachePartition?.(source)` 获取按执行宿主、组件与实际笔记区分的稳定分区（返回 `undefined` 则不跨挂载复用）。分区不含路径或权限，复用前仍须比对源码、引擎、配置并重读实际依赖；不要用 `source.id` 作持久键。

详见[公开 API 参考](../api-reference.md#renderer-dependencies-订阅已读依赖与区分缓存来源)。

## 登记编辑器主题

在宿主 `enable` 中调用 `context.themes.register`，就能让用户在「外观 → 主题 → 编辑器」里看到并选用你的主题。编辑器主题由 Vsidian 渲染，无需提供页面脚本。

```ts
vsidian.registerAddon(context.extension, {
  enable(ctx) {
    const result = ctx.themes.register([{
      kind: 'editor',
      themeId: 'lagoon',
      label: { 'zh-cn': '潟湖', en: 'Lagoon' },
      badge: { heading: 'Ag', text: 'Tide 07' },
      preview: '# 潮汐手记\n\n清晨 **06:40**，沿着北岸走到灯塔。\n\n> 记下第一次涨潮。',
      style: {
        preset: 'blueprint',
        light: { paper: '#e4fff9', ink: '#173432', accent: '#006457' },
        dark: { paper: '#082d31', ink: '#e1f9f4', accent: '#80eacb' },
        typography: { font: 'Georgia, "Songti SC", SimSun, serif', sizeOffset: 3, lineHeight: 1.8 },
      },
    }])
    if (!result.ok) console.warn(result.reason)
  },
})
```

- **登记与选择**：编辑器主题和图表主题可放在同一数组里。每次调用整体替换本组件的两类声明，空数组撤销；失败保留原目录。旧句柄的 `dispose()` 不影响后续批次。只登记不会自动选用。停用、出错或卸载时回落到默认，恢复时继续使用保存的 `<addonId>/<themeId>`。
- **名称和图案**：`label`、`description` 和 `preview` 接受字符串或多语言映射。灯牌默认使用内置字样；可给 `heading` 和 `text` 各传 1–24 个字符，也可以换成 `badge: { path: 'M20 38L48 8 76 38Z M84 38L112 8 140 38Z' }`。路径在 160 × 48 坐标系内用主题强调色填充，限 2048 字符，不接受 SVG 标签。
- **预设笔记**：省略 `preview` 即使用内置示例。每种语言最多 8192 字符，最多 4 种语言。只读样张使用阅读模式排版，不打开链接、不装载媒体、嵌入或原生 HTML 块。
- **排版和配色**：`preset` 可选 `ricepaper`、`gazette`、`blueprint`、`herbarium`、`signal`、`sonata`、`carbon`、`sorbet`、`transit`、`letterpress`。在预设之上按需覆盖两组 `#RRGGBB` 色值，以及本地字体列表、字号增量（0–12px）、字重（300–600）、行高（1.3–2.5）、字距（−0.02–0.15em）。`default` 与 `refraction` 只可原样引用。字段见[公开声明](../api-reference.md#editor-themes-register)。
- **数量和标识**：每组件最多 32 套编辑器主题；`themeId` 最多 64 字符，使用英文字母、数字、下划线、点和连字符，不以点或连字符开头。同类 ID 重复返回 `duplicate-theme`，格式错误返回 `invalid-theme`。

## 图表主题与主题环境

在原有图表主题声明中增加灯牌和预览，无需新注册入口。下例使用预设图表源码：

```ts
ctx.themes.register([{
  themeId: 'river', label: 'River',
  rendererId: 'river-renderer', languages: ['mermaid'],
  badge: { path: 'M12 24L42 3L72 24L42 45Z M90 7H148V41H90Z' },
  preview: { language: 'mermaid', code: 'flowchart LR\n A --> B --> C' },
}])
```

- **静态样图**：建议提供 `preview: { light, dark }`，不开笔记也能预览。两项都是 PNG、JPEG、WebP 或 SVG 的 Base64 数据 URI，每张不超过 262144 字符。图片只用作图像资源，不作为页面标记插入。
- **预设源码**：`language` 须属于当前声明的语言，`code` 最多 8192 字符。悬停时，Vsidian 通过已打开的编辑器调用此主题提供者的 `exportSvg(code, language)`，不传文档来源。只支持声明 SVG 导出且不依赖 `usesSource` 的提供者，返回的 SVG 最多 524288 字符。未指定预览的 Mermaid 主题使用内置示例。没有合适的渲染器时，不影响主题选择。
- **灯牌**：`badge` 与编辑器主题共用两段文字或路径格式。省略时优先使用明暗样图的缩略图，否则显示流程图标。详情见[图表主题预览 API](../api-reference.md#diagram-theme-previews)。

- **图表主题登记**：在宿主 `enable` 调用 `context.themes.register` 登记元数据，在编辑器页用 `sdk.renderers.register` 提供渲染。安装只向「外观 → 主题 → 图表」新增候选，用户显式选择后才接管声明语言（普通非主题渲染器仍保持安装后自动接管）。
- **身份与生命周期**：`themeId` 为组件内稳定 ID，平台组合 `<addonId>/<themeId>` 作为首选；句柄释放撤销登记（旧句柄不影响替换登记）。停用与故障时回落内置显示并保留用户首选。
- **主题环境**：编辑器页通过 `sdk.themeEnvironment.get()` 读取 VS Code 实际主题的 `dark` / `highContrast`，并用 `onChange` 订阅变化（回调前快照已更新、重复值不通知、组件释放自动退订；设置页不提供）。

参考夹具：[themeEditor.ts](../../../test/fixtures/addon-v02/addon/themeEditor.ts) 与 [addon-theme/extension.js](../../../test/integration/addonFixtures/addon-theme/extension.js)。完整规则见[主题规格](../../specs/vsidian-addons.md)与[公开 API 参考](../api-reference.md)的 `themes-register` / `theme-environment`。
