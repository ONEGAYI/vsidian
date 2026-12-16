# 入门、构建与调试

返回[附加组件开发指南](../developer-guide.md)。本文覆盖从创建 `package.json` 到调试首个组件的完整骨架。

## 清单声明与兼容

组件在 `package.json` 顶层声明私有字段 `vsidianAddon`，建议同时声明对 `onegayi.vsidian` 的依赖与 `workspace` 运行偏好：

```json
{
  "extensionDependencies": ["onegayi.vsidian"],
  "extensionKind": ["workspace"],
  "vsidianAddon": {
    "manifestVersion": 1,
    "api": "^1.0.0"
  }
}
```

- 没有 `vsidianAddon` 的普通扩展不进入组件列表；声明非法时保留状态与原因。
- `api` 是组件支持的**稳定 API 范围**（semver range 子集），必须包含宿主当前稳定 API 版本才判兼容——不能用 Vsidian 本体版本代替。
- 使用实验入口（如 `experimental.suggestionPreview`）时另加 `experimental` 表声明兼容范围；宿主未提供的入口名会让整个组件判不兼容。
- `manifestVersion` 是身份声明格式版本（当前为 `1`），与 API 版本无关。

细节见[公开 API 参考](../api-reference.md#manifest-declaration-私有身份声明vsidianaddon-清单字段)的 `manifest-declaration` 与 `compatibility` 条目。

## 宿主代码与两段生命周期

Vsidian 激活后经 `extensions.getExtension('onegayi.vsidian').exports` 暴露导出 API，组件在自己的 `activate()` 中调用 `registerAddon`：

```ts
import type * as vscode from 'vscode'

export function activate(context: vscode.ExtensionContext) {
  const vsidian = vscode.extensions.getExtension<{ apiVersion: string; registerAddon(...): ... }>('onegayi.vsidian')
    ?.exports
  vsidian?.registerAddon(context.extension, {
    setup(ctx) {
      // 常驻设置、运行资源管理与系统工具登记（组件停用后仍可配置）
      ctx.settings.registerDefinitions([...])
      ctx.settings.registerPage({ entry: 'dist/settings.js', ... })
    },
    enable(ctx) {
      // 按用户开关启停的运行功能
      ctx.pages.registerEditor({ entry: 'dist/editor.js', ... })
    },
  })
}
```

- 组件激活中即可调用（不要求 `isActive`）；VS Code 原生激活与 Vsidian 主动唤醒两条路径校验一致。
- 同一接入代次重复注册返回 `already-registered`；手动重试前先 `dispose` 旧句柄。
- 注册、初始化或回调中的**可归因异常**会触发全组件故障暂停（释放注册、保留偏好、设置页显示原因并提供手动重试）；普通 API 拒绝不算故障。

详见[公开 API 参考](../api-reference.md#register-addon-宿主注册入口registeraddon)的 `register-addon` 与 `addon-definition`。

## 页面代码与构建桥

页面入口通过 SDK 构建桥打成浏览器 IIFE（目标 `chrome114`，对齐下界宿主 VS Code 1.82.3 / Electron 25），源码只需从虚拟模块 `vsidian-addon-sdk` 导入 `defineAddonPage`：

```ts
import { defineAddonPage } from 'vsidian-addon-sdk'
import type { VsidianAddonPageSdk } from '<主仓库>/src/shared/addonPage'

defineAddonPage('publisher.my-addon', (sdk: VsidianAddonPageSdk) => {
  sdk.behaviors?.register({
    id: 'auto-pairs',
    name: { en: 'Auto pairs', 'zh-cn': '括号补全' },
    onInput(ctx) { /* ... */ },
  })
  sdk.onDispose(() => { /* 释放订阅与资源 */ })
})
```

- **构建桥载体**：esbuild 插件在解析期注入 `vsidian-addon-sdk` shim（不是已发布的 npm 包，当前从主仓库 `test/fixtures/addon-v02/sdk/` 复制，说明见[示例仓库准备](../example-repo-plan.md)）。
- **只登记安装目录内路径**：装载器核对入口身份后调用工厂注入 `sdk`；越界入口或资源子目录会被资源服务拒绝。
- **支持 `async` 工厂**：装载结局按同步段判定，但工厂 promise 的 rejection 与同步异常同路径归因 `factory-error`，整代次立即回滚并触发全组件故障暂停；卸载后的迟到 rejection 静默丢弃。
- **CM6 共享运行时红线**：构建桥拒绝 `@codemirror/*` 值导入；产物含 CM6 运行时标记串也会构建失败。开发版经 `sdk.cm6` 取得，兼容旧版须保留 `experimental.cm6` 声明及旧路径。见[五个编辑器页接口迁移](experimental-and-contracts.md#五个编辑器页接口迁移)和[运行时边界](experimental-and-contracts.md#cm6-共享运行时与边界)。
- **无动态代码执行**：页面 CSP 不含 `unsafe-eval`，`eval` / `new Function` 不可用（详见[设置、界面与语言](settings-and-ui.md#数据目录与动态代码限制)）。

详见[公开 API 参考](../api-reference.md#page-sdk-注入组件工厂的页面-sdk)的 `page-sdk`、`page-bridge` 与 `page-load-protocol`。

## 消费样例入口

**首选独立工程样例**：[test/examples/README](../../../test/examples/README.md) 包含三套只使用公开 SDK 的完整独立扩展工程（`input-behavior`、`renderer`、`ui-command`），带独立构建脚本与产物扫描，最适合作为新建组件起点。

主仓库测试夹具也覆盖了专项能力（采用短轮询驱动协议，真实组件自行决定调用时机）：

| 样例 | 演示内容 | 源码 |
| --- | --- | --- |
| T02 主样例 | 两段生命周期、双页面入口、设置定义与定位反馈 | `test/fixtures/addon-v02/addon/t02Editor.ts`、`t02Settings.ts` |
| T06 编辑样例 | `views` 面、快照、提交、选区与 `joinPrevious` | `test/fixtures/addon-v02/addon/t06Editor.ts` |
| T07 输入行为样例 | `behaviors` 注册与事件上报 | `test/fixtures/addon-v02/addon/t07Editor.ts` |
| T09 渲染样例 | `renderers` 注册、挂载与导出 | `test/fixtures/addon-v02/addon/t09Renderer.ts` |
| T10 命令样例 | `commands` / `menus`、快捷键与负向对照 | `test/fixtures/addon-v02/addon/t10Editor.ts` |
| T11 界面样例 | `ui` 按钮/面板与目标句柄 | `test/fixtures/addon-v02/addon/t11Editor.ts` |
| T12 诊断样例 | 四通道故障注入与全组件暂停 | `test/fixtures/addon-v02/addon/t12Editor.ts` |
| 折叠样例 | `experimental.headingFold` 查询与命令 | `test/fixtures/addon-v02/addon/foldEditor.ts` |
| 宿主设置样例 | `experimental.hostSettings` 白名单读取 | `test/fixtures/addon-v02/addon/hostSettingsEditor.ts` |
| 构建桥 | esbuild 插件与产物红线 | `test/fixtures/addon-v02/sdk/buildAddon.mjs`、`sdkBridge.mjs` |

## 调试

调试复用 VS Code 工具，不另建开发者控制台：

- **页面代码**：命令「Webview 开发者工具」检查编辑器页与设置页的 DOM、断点和 console。
- **宿主代码**：F5 扩展调试宿主（仓库 `.vscode/launch.json`），使用断点与 Debug Console。
- **安装态日志**：写入 VS Code 输出通道，标明组件 ID、出错阶段与原因。
- **组件状态**：Vsidian 设置页「附加组件」分页展示启用偏好、兼容、装载与故障原因，并提供手动重试（故障暂停期间保留用户启用偏好）。
