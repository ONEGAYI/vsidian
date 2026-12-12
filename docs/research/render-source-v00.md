# 同一围栏的来源在哪一步丢失（V00 · #790）

**结论**：A 展开 B 时，普通图片能找到两份不同的 `./same.svg`；组件围栏不能沿用这一结论。编辑器在挂载和弹窗取图时没有把来源交给组件，通用 Markdown 目录导出把 B 的围栏算作 A 的，PDF 则没有运行组件渲染器。V01 可以沿现有图片路径拆分判定与读取。V04、V17、V18 各有独立缺口，不能靠补一个活动文档路径解决。

[验收条件](https://github.com/ONEGAYI/vsidian/issues/790) · [平台规格](../specs/addon-rendering-services.md) · [任务依赖](../specs/batch-2026-12-block-renderers.md) · [本轮原始观测](data/render-source-v00.json)

## 如何复现

2026-12-12，Windows 10.0.26200 x64，本体 [aa19c02d](https://github.com/ONEGAYI/vsidian/tree/aa19c02db826223242c4e7cad9d881e78a87ab0d)（1.17.0，附加组件 API 1.8.0），导出子模块 [324a89b3](https://github.com/ONEGAYI/obsidian-export-desktop/tree/324a89b38a7226ae0258bbd2440e0576768880c4)（core 26.12.4）。构建 Node 24.20.0，独立 VS Code 1.82.3 开发宿主（Node 18.15.0），PDF 产物标识 HeadlessChrome 158、Skia/PDF m158。

在已备好锁定依赖和导出子模块构建依赖的工作树根目录，使用可运行的本机 Chrome 或 Edge。可设置 `VSIDIAN_TEST_VSCODE_PATH` 指向已解压的 `Code.exe`；缺省由测试工具获取 1.82.3。

```powershell
node esbuild.mjs > v00-build.log 2>&1
"EXIT=$LASTEXITCODE" >> v00-build.log
if ($LASTEXITCODE -ne 0) { throw '构建失败，见 v00-build.log' }
node test/integration/renderSourceProbe/runProbe.mjs > v00-probe.log 2>&1
"EXIT=$LASTEXITCODE" >> v00-probe.log
```

[入口](../../test/integration/renderSourceProbe/runProbe.mjs)每次在 `out/test/render-source-probe/run-*/` 新建隔离库。看 `report.json` 与 `host.log`，对照 `single.md`、`markdown/`、`page.png` 和 `result.pdf`。本轮构建和宿主均退出 0；探针断言观察点可达，保留串图等反例，不要求未来版本继续复现缺陷。

- `a/A.md`、`b/B.md` 各写一个 `v00` 围栏，内容均为 `./same.svg`，后接 `![control](./same.svg)`。A 再写 `[[../b/B]]` 和独占行 `![[../b/B]]`。A 旁图为橙色 A-61，宽 61 px；B 旁图为蓝色 B-93，宽 93 px。
- 只打开 A 的编辑器。[页面夹具](../../test/integration/renderSourceProbe/editor.mjs)经公开 SDK 登记提供者，记录回调实参并画蓝色标记，不猜文件路径；普通图片是独立对照。[宿主套件](../../test/integration/renderSourceProbe/suite.mjs)用生产 Markdown runner、注册表与锁定引擎生成文件，不经过目录选择框。转换器只按收到的 `notePath` 选择上述两张已知图。

## 真实观测

| 入口 | 对照与结果 |
| --- | --- |
| 实时预览，A 主文与 B 嵌入 | `view.state.imageProbe` 对应 `a/same.svg:61`、`b/same.svg:93`。B 已绑定 1 个编辑端口。`paint.renderers` 两处均为 `rendered`，背景 `rgb(9, 96, 246)`、宽 115.47 px。两次 `mount` 的源码相同，上下文均只有 `language`、`mode`。 |
| 阅读模式与悬停 | 切换后端口数归零，两图仍分别为 61、93。首次切到阅读模式只见 1 个组件标记；另一次保持原文等候 30 秒仍只有 1 个。在 B 末尾追加未保存段落 `B-UNSAVED`，不改围栏，变为 2 个。悬停 B 后为 3 个，`paint.hoverPopup.hit=true` 且图宽 93，阅读挂载也只收语言和模式。 |
| 图表弹窗 | 分别打开实时预览 A、内部 Live B、阅读主文 A 的弹窗并刷新。三次 `paint.graphic.overlayVisible` 与 `overlaySvg` 均为真，6 次 `exportSvg` 均只收 `("./same.svg", "v00")`。阅读模式虽有 2 个组件标记，却只有 1 个图表弹窗按钮；引用阅读内容未装配该按钮。 |
| 通用 Markdown | 单篇展开后保留 2 处围栏，转换器调用 0 次。目录 4 个输入全部写出、无警告，转换器收到 A 两次、B 一次。A 的两个围栏均写成 `![probe-a](assets/A-75345562a78357f4.svg)`（实物 A-61），连 B 段也错用 A；同段普通图片正确改写成 `../b/same.svg`。独立输出 B 的图为 B-93。 |
| PDF 当前文档含嵌入 | 固定输入 A v1、B v2。实际 A4 单页 PDF 的文字含两次 `./same.svg`、A-61、B-93 及 `B-UNSAVED`。核对导出页与 PDF 栅格化结果：普通图颜色、内容均正确，组件围栏显示源码。 |

![PDF 打印前的装配页：A 和 B 各自显示正确图片，两段围栏仍为源码](data/render-source-v00-page.png)

## 现有身份、失效边界与最小改动

下表依据受测版本代码；后续方案遵循 [ADR-0025](../adr/0025-stable-rendering-services.md) 和 [ADR-0026](../adr/0026-source-scoped-permissions.md)。**活动标签只可用于发起时选择主文档**。主文异步回调、嵌入与悬停、弹窗重取、单图直出、两类导出及重试，都必须保留各自的来源。没有可信来源时，旧的纯源码渲染仍可用，来源敏感请求不得借用面板、活动标签、其他打开文档或进程目录。尤其不能照搬 [PDF 资源端口](../../src/host/textEditorProvider.ts)在缺少 `sourceFsPath` 时以活动面板或第一份打开文档补基准的逻辑。

| 路径 | 身份到哪里为止，何时失效 | 后续最小兼容扩展 |
| --- | --- | --- |
| 主文实时预览与阅读 | [控制器](../../src/webview/syncController.ts)持有会话、文档 URI、版本和 LF 文本；[图形分派](../../src/webview/graphicRenderers.ts)的挂载和主题刷新只传源码、语言和模式。提供者 ID 与[装载代次](../../src/webview/addonRenderers.ts)标识组件，不标识笔记。[Live 装饰](../../src/webview/liveMermaid.ts)按语言和源码跨位置复用，视口回收不保证触发 `release`。 | V04 在挂载时按实际视图绑定宿主签发的可选来源句柄，不存进共享装饰。绑定使用方、装载代次、文档与内容版本、实例及围栏位置；换文、改版、卸载、停用、撤权均使旧请求失效，异步返回时复查。保持原注册、选择和回调可用。 |
| 引用阅读与内部 Live | [宿主来源租约](../../src/host/documentSession.ts)按送达目标交给 occurrence 持有；[引用实例](../../src/webview/refContentInstance.ts)区分面板、直接来源与目标 B 的 `fsPath/version`。[Live 端口](../../src/host/refEditPorts.ts)把实例绑定到 B 会话。退订、目标换版、重绑、回收或面板重建后旧绑定不能延用。 | V04 从已验证租约或端口取 B，不信前端自报路径。引用阅读的[切块缓存](../../src/webview/refContentInstance.ts)比较路径、版本、文本，未比较渲染语言集；[表变更](../../src/webview/syncController.ts)重建主阅读和内部 Live，不能把已缓存的普通代码块变成图形容器。这与首切现象一致；V04/V10 须覆盖先解析后登记、撤下和重挂。 |
| 弹窗与单图直出 | [Live 按钮](../../src/webview/liveMermaid.ts)捕获所属编辑器全文；[弹窗](../../src/webview/diagramPopup.ts)保留源码、语言、模式、SVG 快照，刷新按实例全文定位，未传实例时读主文，歧义保留快照。关闭或下一次装载使旧结果失效。`renderSvg` 适配与直出路径都没有传文档身份。 | V04 让弹窗与直出继承打开处的句柄和快照，刷新在原来源重定位并核对新版本。失去来源后不从主文补取；新增参数可选。引用阅读若补按钮，须同时传 B。 |
| 通用 Markdown | [锁定引擎](https://github.com/ONEGAYI/obsidian-export-desktop/blob/324a89b38a7226ae0258bbd2440e0576768880c4/cli-ts/src/export/index.ts#L220-L227)先展开，再把外层 `source` 传给全部围栏。[会话](../../src/host/markdownExport/converterSession.ts)据此填 `notePath`，写图复用键也缺实际来源。取消、转换器注销或会话关闭不能复用旧结果。 | V16/V17 在展开时保留每个围栏所属已保存文件、版本与位置，贯穿预检及转换；复用键也区分来源、版本和依赖。输出目录只用于生成链接，不能作为读取基准。保留单篇不转图与库边界；无法确认时保留围栏并警告。 |
| PDF | [固定输入](../../src/shared/pdfExportPayload.ts)按文档保存路径、文本和版本；选区沿主文身份，批量逐篇，[合并](../../src/host/pdfExport/pdfExportMergeJob.ts)按篇登记嵌入。[独立装配页](../../src/webview/pdfExportAssembly.ts)分来源解析资源，未装载编辑器组件。刷新、取消、换批次或预览过期不能混用快照。 | V16/V18 将使用方、快照、来源、围栏位置和目标样式绑定到受控图形产物。只交付本轮产物，不迁入编辑器运行时。旧任务不得回填；未获准或生成失败时保留源码、逐项报告。 |

## V01 交接

[图片分类](../../src/host/linkTarget.ts)的 `classifyImageTarget` 已是纯判定；[宿主](../../src/host/textEditorProvider.ts)的 `linkContextOf` / `linkContextOfPath` 决定起点、所属根和平台，`resolveWorkspaceImage` 仍把分类、stat、版本记录与 Webview URI 生成串在一起。先以原行为做对照，拆出读取边界：保留根内相对和显式绝对例外，越界相对不探测，区分不存在与不可访问，保留资源别名及版本戳。主文缓存按会话内 `src` 去重；只读引用带已核准 `sourceDocUri` 绕开该缓存，内部 Live 走 B 会话，不能把三路合成全局裸 `src` 缓存。V01 不授予组件图片例外。

本次实测限 Windows 本机、同一工作区、上述样例。未运行 SSH、PDF 选区/批量/合并或撤权竞态；相关行仅标出代码接点和后续验证要求。来源问题不阻塞 V01、运行资源或设置定位。
