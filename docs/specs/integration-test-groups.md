# 集成与浏览器测试分组、分片与真宿主噪声边界

本文定义 Vsidian 集成测试与浏览器测试的分组归属、分片调度、独立对照套件、`_test.*` 门控边界、Windows 剪贴板隔离与 CI Linux 收尾噪声对账规则。

> **铁律**：分组隔离不修复产品行为、不修改断言、不代表豁免归因。CI 或本地出现失败必须读原始日志定位根因；仅确证暂无法定因时按 [issue-tracker.md](../agents/issue-tracker.md) 登记 `#684`。

## 本地全量与墙钟口径

依赖与宿主准备好后运行 `npm run test:full`。从开始构建到最后一个检查结束计时，读取 `logs/full-*/report.json` 的 `durationMs`，不要累加并发步骤。每轮保留分项日志、退出码和宿主报告；浏览器详细报告路径在该轮 `browser.log` 和 `typing.log`（浏览器敏感名单非空时另有 `sensitive.log`）。宿主未预装时首次下载也在计时内，比较时保持缓存条件一致。

- 只构建一次。完整类型检查、按文件隔离的 Vitest、Node 契约、文档、文件树、样式与 API 门禁并行；两项契约分别先复验基线。Windows 先跑含真实计时断言的宿主启动器契约，再并发执行其余 Node 测试与 Vitest，清单与其他平台一致。构建失败不使用旧产物，任何阶段失败整轮非零退出。
- 真宿主完整运行 `all`（含敏感用例）：先独占运行滚动回收与输入计时（#5）及真实 CDN 下载（#239），再按原分片运行其余用例，合并两阶段检查完整性，最后跑文本外观；浏览器按 `core` 的 `1/1` 片跑齐全部任务，仅在敏感名单非空时再用单 worker 跑敏感组。可用逻辑并行度达到 8 时两条线并行，各按可用并行度的 3/8 向下取整，最少 1、最多 6；多宿主按耗时均衡。阶段启动时还按可用内存限制并发：Vitest 每个 worker 预算 1 GiB，宿主与浏览器每对 2 GiB，最少 1。成功时 `integration-cases.json` 逐名核对每片的开始、通过和计时记录，重复或总数不符判失败。两条线都结束后再独占执行万行键入计时。
- 本地全量不继承单例、单片、分组和地图专项筛选。仍可用 `VSIDIAN_TEST_VSCODE_PATH` 指向已解压的 1.82.3 可执行文件。定向调试继续用原入口。

## 1. 集成测试分组与时长分片

### 1.1 单一事实源与进出条件

- **敏感名单事实源**：`test/integration/suite/caseSelection.ts` 的 `SENSITIVE_CASES`（按完整用例名精确匹配，每项登记原因、跟踪票与原始证据，禁按 Issue 号或领域关键词批量排除）。名单成员消失或重复时契约测试 `test/unit/integrationCaseGroups.test.ts` 立即失败。
- **准入与回流条件**：
  - 移入 `sensitive` 必须具备独立失败日志与明确决定，不能因单次失败直接调入。
  - 修复后保留原断言，在同一提交的多轮独立 CI 验证通过后移回 `core` 恢复强制门禁。
- **启动形态默认（multi-root `.code-workspace`）**：`runTest.mjs` / `runInstalled.mjs` 默认以单 folder 的已保存 `.code-workspace` 启动宿主，避免裸目录（single-folder）调用 `updateWorkspaceFolders` 触发 VSCode 扩展宿主重启并导致中途截断。

### 1.2 CI 调度与本地入口

CI 的 `unit` 汇总四个 Vitest 分片，每片都生成完整产物。第一片还检查类型，第二片还运行与本地一致的全部 Node 契约。

- **CI core 六组双宿主（`integration_shard`）**：`VSIDIAN_TEST_GROUP=core`、`VSIDIAN_ITEST_BATCH=k/6`、`VSIDIAN_ITEST_SHARDS=2`、`VSIDIAN_TEST_SHARD_STRATEGY=duration`（按 `test/ciShardTimings.json` 贪心均衡，片内保持登记顺序）。六组并行，每组构建一次，依次用独立 Xvfb、工作区与便携目录运行第 `2k−1` 和 `2k` 片，避免两台宿主争用同一 runner。首片失败仍运行后片，分别核对计划和终态。十二片汇总为远端必需检查 `integration`；单片宿主预算 15 分钟、步骤 20 分钟、作业 30 分钟，产物上传 `integration-core-s<k>-a<attempt>`。
- **必需检查逐名核对**：每批首个宿主在选片前从全部登记用例中扣除敏感名单，写入 `integration-core-plan.json`。矩阵成功后，`integration` 核对六批清单一致、十二份报告的片号和 START/PASS/TIME 记录，并要求每个 core 用例恰好执行一次。部分重跑时每批独立取本次 workflow run 内编号最大的 attempt，缺失或损坏不回退。
- **CI 独立敏感组（`integration-sensitive`）**：`VSIDIAN_TEST_GROUP=sensitive`，仅保留 #621–#627 的 18 项真实浏览器 PDF 导出用例，单独运行、不设 `continue-on-error`、不自动重试、不在远端必需名单内，上传 `integration-sensitive-a<attempt>`。Linux runner 显式传入已安装 Chrome 的路径供 PDF 预检和实际导出使用；找不到浏览器或报告含 SKIP 都判失败。
- **PDF 路径校验**：指定 `VSIDIAN_TEST_PDF_BROWSER` 时，用例开始前要求设置写入成功并回读到相同路径。明确拒绝写入立即失败；回读不一致时沿用设置重置的次数上限（首次加 10 次重试），耗尽仍不一致则失败，不跳过检查或重跑导出。
- **Ubuntu 24.04 依赖安装**：六个批次、敏感组与 `text-appearance` 先检查可执行文件和所有宿主依赖包；不齐时只读 runner 的 `ubuntu.sources`（规避第三方 Microsoft 源 403）。
- **本地入口**：
  - 默认 `npm run test:integration` 运行 `all` 组；`VSIDIAN_TEST_GROUP` 接受 `all | core | sensitive`（定向筛选未命中当前组报错）。
  - 复现 CI 十二片的用例分配：`VSIDIAN_TEST_GROUP=core` + `VSIDIAN_ITEST_SHARDS=12` + `VSIDIAN_TEST_SHARD_STRATEGY=duration`。
  - 报告固定落 `.vscode-test/integration-dev[-s<k>].log` 或 `integration-sensitive[-s<k>].log`。

### 1.3 真宿主文本外观对照套件

- `npm run test:text-appearance`（`test/integration/runTextAppearance.mjs`，CI `text-appearance` job，非必需检查）**不传 `--disable-extensions`** 以加载内置语言/主题扩展，验证生产 `TextAppearanceService` 语法层 token 颜色与对照锚点一致，独立于 core/sensitive 分组，报告落 `.vscode-test/text-appearance.log`。

## 2. 浏览器测试分组与万行键入计时

- **敏感名单事实源**：`test/browser/groups.mjs` 的 `BROWSER_SENSITIVE_SUITES`（由 `test/browser/groups.test.mjs` 契约钉住）。当前为空，显式选择 `sensitive` 仍按空交集报错。将来重新隔离套件时须同笔恢复独立 CI 作业及报告检查。
- **CI 调度**：核心分片和万行计时 共用与锁文件 Playwright 同版本、固定 digest 的预装镜像。万行计时和真宿主文本外观在 `docs-guard` 结束后领取 runner，留出长分片的起跑位置，文档失败不豁免测试。
  - `browser_shard`（6 片 × 3 worker）按 `test/ciShardTimings.json` 分片跑 core，上传 `browser-core-s<k>-a<attempt>`；`tableCaret` 拆为 4 个独立子任务计分与分片。
  - `browser_minimap_perf`（独立单 worker runner）跑 `minimap` 万行键入 ABBA/BAAB 计时：去首样本后取中位数，开地图相对关地图增量须 ≤ `max(34 ms, 关地图中位数 × 35%)`。本地复现：`VSIDIAN_TEST_MINIMAP_TYPING_PERF=1 npm run test:browser -- --suite=minimap --workers=1`。
  - `browser` 汇总 job（非必需）要求 core 六片与 `browser_minimap_perf` 全绿，不再启动空的 `browser-sensitive` 作业。
- **本轮分片权重**：取快照中三次完整 CI 对应任务耗时的中位数，四舍五入至 100 ms；新任务在下一次更新前仍按默认值调度。
- **更新分片耗时快照**：维护 `test/ciShardTimings.json` 时从成功同环境 CI 报告提取浏览器 `durationMs` 与真宿主 `[TIME] <ms> <name>` 代表值并保留来源 run ID。

### 2.1 2026-12-19 回流依据（#900）

抽查 [12 月 9 日](https://github.com/ONEGAYI/vsidian/actions/runs/48298168130)至 [12 月 19 日](https://github.com/ONEGAYI/vsidian/actions/runs/50471363527) 的首轮 CI 产物。最近 45 份逐项核对，向前补查失败或取消的工作流及间隔样本。下表只计可读取的逐项报告，不把整轮绿灯、重跑或跳过当作用例通过。

| 回到 core 的项目 | 首轮通过记录 | 分片权重 |
| --- | --- | --- |
| 索引百文件增删（#202）、附加组件调序与撤回（#356）、渲染样例故障恢复（#364） | 各 124/124，核对 START、PASS 和 TIME | 2700、6600、2600 ms |
| `addonT10Commands`、`addonRendererTakeover` | 各 104/104，核对状态、退出码与超时标记 | 7800、26900 ms |

权重沿用快照的三次来源：[49820055962](https://github.com/ONEGAYI/vsidian/actions/runs/49820055962)、[49818574895](https://github.com/ONEGAYI/vsidian/actions/runs/49818574895)、[50023873672](https://github.com/ONEGAYI/vsidian/actions/runs/50023873672)。附加组件夹具已按次隔离构建目录，浏览器两套件回到三并发。历史失败见 [#202](https://github.com/ONEGAYI/vsidian/actions/runs/36864132224)、[T07/T15](https://github.com/ONEGAYI/vsidian/actions/runs/37724661505) 和 [PR #481](https://github.com/ONEGAYI/vsidian/pull/481)。

PDF 导出另算：124 份真宿主报告中，83 份存在跳过，实际执行后 38 份全部通过、3 份失败，最近一次为 [12 月 17 日浏览器路径未生效](https://github.com/ONEGAYI/vsidian/actions/runs/50185704272)。继续独立验证浏览器路径、中文字体和真实导出，拒绝跳过。

## 3. 测试钩子门控与诊断留证

- **宿主门控分层（`_test.*`）**：`onegayi.vsidian._test.*` 仅在 `VSIDIAN_TEST_HOOKS=1` 时注册。webview 侧对来自扩展的测试消息不做二次门控（面板消息源唯一为扩展自身 `panel.webview.postMessage`，封住宿主注入源即封住入口，并非遗漏防护）。
- **注入方向边界**：宿主→webview 注入一律经 `panel.webview.postMessage`（`postToPanel` 族）；`injectMessage` 是 webview→宿主反向入口，不可用于向 webview 投递消息。
- **受控诊断缓冲**：敏感用例失败前可通过 `_test.setDiagnostics` 开启观测（每记录器上限 256 条、单字段 192 字符、不记录正文/密钥，失败时在面板清理前输出 `[集成测试][DIAGNOSTICS]` JSON）；卡片探针以 `rootHost`（`live | reading | hover | addon`）区分顶层归属，排查跨文档或刷新超时时优先对比 `host.send.*` 与 `webview.receive.*` 断点。

## 4. Windows 窗口站隔离与剪贴板互斥

- **非交互窗口站隔离**：Windows `desktop` 测试模式通过 `CreateWindowStation(null, ...)` 在独立非交互窗口站创建隐藏桌面并拒绝 `WinSta0`，使真实宿主剪贴板与用户桌面（含第三方输入法剪贴板监听进程）完全隔离；`foreground` 模式保留当前桌面。
- **跨进程剪贴板互斥**：同测试窗口站内并行宿主仍共享测试剪贴板。所有直接操作宿主剪贴板的集成用例必须登记于 `test/integration/suite/clipboardLock.ts` 的 `CLIPBOARD_CASE_NAMES`（由契约测试校验防漏录），运行期间持有会话内命名互斥量，用例结束或进程退出自动释放；单测使用每例独立随机锁名避免阻塞集成测试。图表复制探针同样强制校验非 `WinSta0` 并持有 `withClipboardLock`。
- **剪贴板哨兵约束**：Windows `CF_UNICODETEXT` 遇 NUL 截断，哨兵必须使用普通可打印文本（见 `src/host/searchReveal.ts`），禁止 NUL 开头。

## 5. 宿主超时终止与 CI Linux 收尾噪声对账

### 5.1 强制进程组终止

POSIX 集成启动器为宿主建立独立进程组；触发超时（124）或中断（SIGINT 130 / SIGTERM 143）时强制终止整组进程并断开输出管道，防止继承管道的子进程挂死分片作业且无日志落盘。

### 5.2 报告驱动的收尾噪声判定（`evaluateHostReport`）

VSCode 上游在 Linux xvfb 环境下存在偶发收尾竞速：全部用例 PASS 后 ~270 ms，workbench 与扩展宿主在完成回包前拆除连接，抛出裸 `Extension host test runner error { name: 'Canceled' }` 并以退出码 1 结束（扩展宿主本身以 0 干净退出）。该行为归因于上游宿主而非产品缺陷，由 `test/integration/runTest.mjs` 的 `evaluateHostReport` 按下表严格对账（**长期保留，升级 `engines.vscode` 时重验**）：

| 宿主退出形态 | 报告特征 | 判定结果 |
| --- | --- | --- |
| 上游收尾噪声 | `[TIME]` 完成数 ≥ 首行 `[集成测试] 执行 N/M 项` 的计划数 N + 零 `FAIL` + 自然非零退出 | **放行并打 WARN 留痕** |
| 启动器主动停止 | 超时（124）、SIGINT（130）或 SIGTERM（143） | **判败**（即使末例已有 TIME） |
| 中途截断 | `[TIME]` 完成数 < 计划数 N | **判败** |
| 真实失败 | `FAIL` 行 > 0 | **判败**（永不豁免） |
| 报告残缺 | 计划行缺失或报告不可读 | **判败** |
