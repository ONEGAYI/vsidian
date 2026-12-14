# 运行资源、系统工具与受控执行

返回[附加组件开发指南](../developer-guide.md)。本文汇总可离线迁移的运行资源、执行机系统工具路径配置、动态安装依赖登记（API 1.10.0）与按来源授权的受控执行。

## 运行资源管理与读取

组件停用期间也能在宿主 `setup` 管理运行资源；只有当前 `enable` 可以读取已校验文件内容。两处均须先检测可选入口 `ctx.runtimeResources`（API 1.9.0 起提供）：

```ts
setup(ctx) {
  const resources = ctx.runtimeResources
  if (!resources) return
  const registration = resources.register([{
    resource: 'model', version: '1', compatible: true, platform: 'any', arch: 'any',
    files: [{ name: 'data.bin', size: 3, sha256: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad' }],
  }])
  if (!registration.ok) return
  ctx.channel.handle('model.status', () => resources.check())
  ctx.channel.handle('model.import', () => resources.importZip())
},
enable(ctx) {
  const resources = ctx.runtimeResources
  if (!resources) return
  resources.onChanged(() => refreshVisibleModels())
  ctx.channel.handle('model.render', async () => {
    const result = await resources.read('model', 'data.bin')
    return result.ok ? renderModel(result.value.bytes) : { reason: result.reason }
  })
}
```

- **目录与监控**：`check()` 成功返回的 `value.directory` 为执行机组件专属目录，启动扫描与监听均不联网，仅清单列出的普通文件可用（禁额外文件与链接）。
- **版本选择与命名**：一次登记全部版本，按推荐顺序排列（`process.platform` / `process.arch` 或 `'any'`）。`select({ resource, version })` 指定首选，失效时降级下一可用版并在修复后恢复。路径用 `/` 分隔，避免 Windows 保留名、尾点和大小写冲突。
- **下载与自定义来源**：仅在用户操作后调用 `download()`；来源只提供字节，校验始终以代码内的锁定清单为准。宿主可在登记清单后调用 `await resources.setCustomSource?.({ id, baseUrl })`（每代 `setup` 限一个临时来源，传 `undefined` 清除；HTTPS 根禁含账号、密码、`?`、`#`，不得与清单来源重名），回执 `ok` 后即可在资源控件与批量下载中引用该 ID（显式来源失败不回退其他源）。见[宿主样例](../../../test/addonApi/publicApiConsumer.ts)。
- **离线 ZIP 迁移**：`exportZip(target?)` 与 `importZip()` 只收发平台自身的标准 ZIP32 存储格式（上限 512 MiB），整批通过路径、大小、摘要与完整性校验后逐版提交；迁移包不含源地址、绝对路径、授权、缓存或偏好。
- **机器范围**：`chooseDirectory()` 在执行机选存储根（其下使用 `runtime-resources/<组件 ID>`），`'default'` 恢复默认但不搬移旧文件；`remove(target)` 经用户确认。Remote SSH 下请在界面显示 `host`、`remote` 和 `directory`，勿把本机路径发往远端。

## 系统工具路径配置

宿主在 `setup` 登记工具名（1–80 个字母/数字/`_`/`+`/`-`，首字符为字母或数字；Windows 自动查找 `.exe`），不接受来自笔记的命令或路径：

```ts
function setup(ctx: AddonSetupContext) {
  const tools = ctx.tools
  if (!tools?.register('xelatex')) return
  ctx.channel.handle('compiler.status', () => tools.check('xelatex'))
}
```

设置页检测 `ui.toolPicker` 后只传同一个工具名即可接入标准配置行（旧宿主沿用自定义 `status` / `configure`）：

```ts
function mountCompiler(sdk: VsidianAddonPageSdk, selected: boolean) {
  const ui = sdk.settingsControls
  if (!ui?.toolPicker) return
  const row = ui.resource({
    kind: 'tool', tool: 'xelatex', label: 'XeLaTeX', required: selected,
    description: { zh: '将源文件编译为 XDV', en: 'Compile source files to XDV' },
  })
  sdk.mountRoot()?.append(row.element)
  return row
}
```

- 「自动识别」仅扫执行宿主 `PATH`（跳过相对目录、工作区和运行包），不启动程序取版本；保存写入执行机，作用域标签不改变存储位置。「重新检测」只核对已保存路径。
- 状态语义：`unconfigured`（未保存）、`unavailable`（缺失/不可访问）、`changed`（目标或身份变化，需重新确认）、`available`（路径已核对，**不代表有权执行**）。若 `available` 同时带 `missingRuntime`，表示已登记运行文件缺失，补齐后点「重新检测」即可。

详见[公开 API 参考](../api-reference.md#tool-paths-系统工具路径登记识别与复查)。

## 按来源运行已登记的程序

在宿主 `setup` 登记参数与安装清单，在编辑器页 `usesSource: true` 挂载回调中经 `sdk.renderers?.execution` 查询或运行：

```ts
function setup(ctx: AddonSetupContext) {
  ctx.tools?.register('draw', { args: ['--input', 'main.txt', '--output', 'out.svg'] })
}

// 仅在用户真实点击「允许执行」或确认键时传 event，不要先 await。
async function draw(
  sdk: VsidianAddonPageSdk,
  source: AddonRendererSource,
  code: string,
  signal: AbortSignal,
  event?: Event,
) {
  const execution = sdk.renderers?.execution
  if (!execution) return
  return execution.run(source, {
    inputs: [{ name: 'main.txt', text: code }, { name: 'points.csv', reference: './points.csv' }],
    steps: [{ tool: 'draw', outputs: ['out.svg'] }],
    timeoutMs: 15_000,
  }, { signal, event })
}
```

- **授权与组合确认**：`query(source, ['draw'])` 不弹窗；静默 `run` 缺权返回 `permission-required`。返回 `tool` 时直接传点击/确认键 `event` 重试；返回 `reference` 时走独立读取申请后传 `{ name, bytes }`。同一动作涉及多个程序时放进同一份 `job.steps` 一次确认（按程序仍可单独撤销）。一个事件只能申请一次。
- **串接与预算**：最多 8 步，每步默认 30 秒 / 上限 60 秒；初始输入与全链产物各限 12,000,000 字节。只有 `outputs` 指定的顶层文件交接给下一步；禁绝对路径、上行、链接或可执行依赖作为输入。
- **静态运行清单**：`runtime` 列出相对程序目录的安装文件，最多 4,096 个、合计 256,000,000 字节（程序在 `bin/` 或 `bin/<平台>/` 时可分别上行一级或两级至安装根）。私有副本中程序位于 `bin/host/`；可用 `runtimePaths` 指向副本内目录（`.` 表示副本根）；仅枚举安装路径祖先的 Windows 程序才需 `windowsRuntimeAlias: true`。不向程序开放原安装目录或笔记目录。
- **结果与缓存分区键 `engineKey`**：仅 `status === 'ok'` 时读取并校验 `outputs[].bytes`；失败保留源码，`diagnostics` 按步骤返回退出码与输出。整链拥有持久许可时，`query` 与 `run` 成功结果可含 `engineKey`（不含可读路径，仅作程序版本分区，不能代替授权）。**复用已生成图形前**，须按原步骤的程序顺序传入工具名数组重新调用 `query(source, toolNames)`（如 `query(source, ['draw'])`，不是 `job.steps` 步骤对象数组），仅当状态为 `allowed` 且本次返回的键与已存 `engineKey` 相同时，程序版本这一项才通过；同时仍须核验源码、绘图设置、外部文件内容和读取权限。换程序、参数或安装依赖会使键变化；仅本次执行、缺键或旧宿主不能复用。不要在拒绝、撤权、受限模式、隔离不可用或失败时裸跑进程。

### 按安装动态发现依赖（API 1.10.0）

**仅限宿主 `setup` 入口**（不在编辑器页 SDK 中）。在支持 API 1.10.0 的宿主上，可用可选的 `setup.tools?.registerDynamic(tool, profile, discover)` 替代 `register`：

- `discover(verifiedPath, refresh)` 只接收已核验的程序入口与刷新标记（保存、重新检测时为 `true`），不接收页面路径、围栏正文或命令行。
- 返回额外的相对安装文件名数组（顺序须稳定）；平台将动态项与静态项合并，沿用同一份 4,096 项 / 256,000,000 字节预算、硬链接/文件身份复核、授权计算与隔离复制。
- 发现抛错、返回越界路径或超预算时拒绝执行（**不会按空清单运行**）。依赖或文件身份变化后，下次运行须重新授权。旧宿主没有该方法，请先做能力检测。

详见[公开 API 参考](../api-reference.md#renderer-execution-按来源和程序授权的受控执行)、[隔离要求与复验](../../specs/addon-rendering-services.md#43-执行服务与验证边界)与[公开消费样例](../../../test/addonApi/publicApiConsumer.ts)。
