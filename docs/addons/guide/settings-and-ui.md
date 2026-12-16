# 设置、界面与语言

返回[附加组件开发指南](../developer-guide.md)。本文汇总设置定义与分组、详情自绘页、编辑器跳转、组合自绘控件、页面语言 `sdk.locale`、数据目录及 CSP 限制。

## 设置定义与分组

在宿主 `setup` 中经 `ctx.settings.registerDefinitions(defs, groups?)` 登记：

- **呈现形态**：`string` 定义可声明 `enumLabels`（直值或 `{ 'zh-cn': '…', en: '…' }`，缺失回退枚举值）和 `multiline: true`（仅自由文本适用，禁与 `enum` 组合）；`array<string>` 自由文本项支持多行剪贴板按行批量粘贴（trim、丢空行、按 `maxLength` 截断；`maxItems` 由保存校验兜底）。
- **分组声明**：定义用可选 `group` 引用组键，组元数据在第二参 `groups: [{ key, title, description? }]` 声明一次（`title`/`description` 支持多语言映射）。声明序即呈现序，组键重复或引用未声明组键整批拒绝；无分组保持平铺。
- **全局搜索**：定义级与组级条目自动进入设置页全局搜索（`addon:<组件 ID>/def:<键>`、`addon:<组件 ID>/group:<键>`）；`object` 字段级不进。

## 详情自绘页与设置上下文

有自绘设置页且未故障的组件，打开设置详情首屏即呈现自绘内容（平台外壳保留导航、作用域标签与总开关，基础设置表单转为次级页签）；故障暂停或无自绘页时回退平台表单与排障块。详见[组件设置详情规格](../../specs/addon-settings-detail.md)。

设置页通过 `sdk.settingsContext`（仅设置页提供）与平台对齐，不读取平台私有 DOM：

- `scopeState()` 返回 `{ scope: 'user' | 'workspace', hasWorkspace }`，`onScopeChange` 订阅切换。
- `locateTarget()` 与 `onLocateTarget` 承接全局搜索与跳转目标（`{ kind: 'def' | 'group', key }` 或 `null`；订阅即回放当前挂起目标，页面晚到也能收到）。

## 从编辑器直达组件设置

自 API 1.9.0 起，缺少运行资源时可由用户点击按钮或执行命令触发 `sdk.settingsNavigation?.open`（不要在渲染回调中自动跳转）。目标必须是本组件已登记的 `def` 或 `group` 键：

```ts
// 编辑器页：仅在宿主提供此能力时显示跳转按钮。
const navigation = sdk.settingsNavigation
if (navigation) {
  configureButton.addEventListener('click', () => {
    navigation.open({ kind: 'def', key: 'source' }, {
      severity: 'warning',
      text: { zh: '请下载或导入运行资源', en: 'Download or import the runtime files.' },
    })
  })
}
```

第二个参数可省略（`severity` 为 `neutral` / `warning` / `error`，`text` 为纯文本或语言映射）。`open` 返回 `true` 表示已发送；参数无效或组件已卸载返回 `false`，宿主还会复核运行代次与目标。

平台表单会自动展开、滚动并高亮；自绘页需在控件挂到 `sdk.mountRoot()` 后把收到的**原 `target` 对象**交回 `revealTarget`：

```ts
// 设置页：sourceRow 已挂载。订阅会补投装载前收到的目标。
const context = sdk.settingsContext
if (context) {
  sdk.onDispose(context.onLocateTarget((target) => {
    if (target?.kind !== 'def' || target.key !== 'source') return
    if (context.revealTarget) context.revealTarget(target, sourceRow)
    else sourceRow.scrollIntoView({ block: 'center' })
  }))
}
```

异步创建控件时请保留原 `target` 引用，不要复制或替换；非当前目标、重复确认、页外或未显示元素返回 `false`，挂好后可重试。详见[公开 API 参考](../api-reference.md#page-settings-navigation-定位组件设置与目标页轻提示)与[自绘页消费夹具](../../../test/fixtures/addon-v02/addon/settingsContextSettings.ts)。

## 组合自绘设置控件

自 API 1.9.0 起，设置页可通过可选的 `sdk.settingsControls` 单独或组合复用平台控件。下面演示将运行资源行放进展开区，开关值仍由组件写入当前作用域：

```ts
function mountModel(sdk: VsidianAddonPageSdk, enabled: boolean, save: (checked: boolean) => void) {
  const ui = sdk.settingsControls
  if (!ui) return
  const heading = { zh: '数据模型', en: 'Data model' }
  const runtime = { kind: 'package' as const, resource: 'model', label: { zh: '模型文件', en: 'Model files' } }
  const row = ui.expandable({ label: heading, toggle: { checked: enabled, onChange: save } })
  const pack = ui.resource({ ...runtime, required: enabled })
  row.content.append(pack.element)
  sdk.mountRoot()?.append(row.element)
  return (checked: boolean) => {
    row.update({ label: heading, toggle: { checked, onChange: save } })
    pack.update({ ...runtime, required: checked })
  }
}
```

- **独立使用**：四种工厂都返回 `element`、`update(完整参数)` 与 `dispose()`；`ui.status({ tone, text })` 可单独挂载。展开行另有 `content` 与原生 `element.open`；将 `pack.element` 传给 `revealTarget` 会连同父行展开。更新文案或开关不替换展开区内容。
- **资源种类**：`bundled` 显示「已内置」；`tool` 可接入已登记工具名（见[系统工具路径配置](tools-and-resources.md#系统工具路径配置)）或传自定义 `status`、`configure` 与可选 `openDirectory`（不提供卸载）；`package` 接入[运行资源清单](tools-and-resources.md#运行资源管理与读取)（入页仅查本地副本，有受信来源才显下载，导入与移除均经执行机校验/确认，点「使用此版本」才切换）。
- **汇总状态**：根据已选路径、开关和 `onState` 返回的 `versions` 计算行头 `status`；未选路径传 `required: false`。
- **权限入口**：仅需打开本组件授权列表时，检测 `ui.managePermissions` 后绑定点击事件；已知单项状态时可用 `ui.permission({ operation: 'read', source, target, granted, request, revoke })`，控件本身不授予读取或执行权。

详见[公开 API 参考](../api-reference.md#page-settings-controls-自绘设置页的可选控件settingscontrols)与夹具 [settingsContextSettings.ts](../../../test/fixtures/addon-v02/addon/settingsContextSettings.ts)、[t02Settings.ts](../../../test/fixtures/addon-v02/addon/t02Settings.ts)。

## 页面语言（sdk.locale）

自 API 1.3.0 起，编辑器页与设置页均提供可选的 `sdk.locale`，与平台 UI 共用生效语言（显式偏好优先，`auto` 跟随 VS Code 显示语言）。不要用 `navigator.language`、系统区域或裸宿主语言推测平台语言。

```ts
function observePageLocale(
  sdk: VsidianAddonPageSdk,
  renderLabels: (language: string) => void,
): (() => void) | undefined {
  const locale = sdk.locale
  if (!locale) return undefined // 旧宿主缺此能力
  renderLabels(locale.get()) // 主动取首值；onChange 不立即回放
  const off = locale.onChange(renderLabels)
  sdk.onDispose(off)
  return off
}
```

- 正常快照为 `en` / `zh-cn`，类型为 `string`；未知代码请自行回落默认词包。仅平台语言启动数据缺失或损坏时可能为空串。
- 回调只在**生效语言代码变化**时触发，回调内 `get()` 已是新值；切换语言不重建组件工厂，就地更新文字即可保留输入与页签状态。
- 退订函数幂等，释放时平台自动清理；同步回调异常按组件故障上报，不阻断平台与其他组件。

详见[公开 API 参考](../api-reference.md#page-locale-页面生效语言快照与订阅locale)。

## 数据目录与动态代码限制

- **隔离数据目录（`ctx.storage`）**：位于 `<vsidian globalStorage>/addons/<组件 ID>/`，用于存放富结构数据（规则 JSON、正则与优先级等），不塞入设置存储。相对路径用正斜杠（`..`、绝对路径、反斜杠返回 `invalid-path`），单文件上限 8 MB。目录未建时 `list()` 返回空清单而非错误；`onDidChangeFile(cb)` 返回 `(relativePath, 'change' | 'delete')` 供外部同步后重载。停用、故障与卸载组件不删除数据。页面侧经组件自己的 `channel` topic 桥接宿主读写。
- **动态代码不可用**：页面 CSP 不含 `unsafe-eval`（`'wasm-unsafe-eval'` 仅覆盖 WebAssembly），`eval` 与 `new Function` 均会被拦截且平台不计划放行。请将替换逻辑写成预注册函数表，规则文件仅存声明性数据与函数引用（边界说明见[平台边界备忘](../../platform-notes.md#3-webview-csschromium-114-与-csp-边界)）。
