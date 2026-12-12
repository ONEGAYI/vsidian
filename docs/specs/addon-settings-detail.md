# 组件设置详情：自绘页优先与页面上下文（#553）

> 状态：2026-10-15 实施（#553）。本文档是「组件设置详情呈现关系与页面上下文语义」的落档规格：有自绘设置页的组件以自绘内容为详情主界面，平台保留公共外壳与配置基础设施；作用域与搜索定位目标经公开页面上下文（SDK `settingsContext` 面）交付自绘页。关联：ADR-0012「设置界面与作用范围」「停用后的设置」；#472 定义/分组搜索与定位（`addon-settings-grouping.md`）；#465 组件设置分页 IA；#554 侧栏唯一高亮。

## 1. 产品语义（票面钉死）

- **自绘页优先**：有自绘设置页且未故障的组件，打开详情（`addons.settingsOpen` 应答渲染）首屏即自绘内容；界面不再出现同一批设置项的重复默认表单，也不再有「打开自定义设置页」开闭操作。无自绘页组件维持平台默认表单。
- **平台保留职责**：整体导航、用户默认/工作区作用域标签、组件总开关、状态与故障提示；设置定义注册、值校验、现有存储与清除工作区覆盖接口全部保留——**界面迁移不是设置数据迁移**（存储结构与清除语义不变）。
- **基础设置的次级化**：自绘页优先形态下，基础设置表单转为详情内次级视图（页内双视图页签，`vsidian-addons-detail-tabs`——ui-patterns §2.2 登记档位）；定义行、来源徽章、清除覆盖、保存反馈全部留在次级表单中。
- **停用与故障**（ADR Q23 语义不变）：普通手动停用后详情仍开、自绘页仍装载可配置；故障暂停时宿主 `desiredSettingsLoad` 归 null 撤下自绘代码（既有机制），详情退回整页基础表单 + 排障块，已有定义时用基础控件修正参数并手动重试；重试成功后详情自动重新装载自绘页。没有取得定义时沿用现有状态/排障边界。
- **管理页入口统一**：附加组件管理页（`addonSettingsSection.ts`）原「设置」（有定义）与「打开组件设置页」（有页）两入口合一为「设置」（有定义**或有页**即可配置）——打开详情后自绘页由详情渲染自动装载，独立 openAddonPage 入口退役。

## 2. 打开语义与生命周期

打开/撤除由 **webview 侧渲染对账**驱动（不新增宿主状态字段），宿主既有消息族与 `desiredSettingsLoad` 机制不变：

| 场景 | 行为 |
| --- | --- |
| 打开详情（有自绘页、未故障） | `renderSettingsArea` 渲染时自动上送 `addons.openAddonPage`（`reconcileAddonPage`，转移守卫幂等——应答未达期间重复推送不重发，防 `settingsGeneration` 世代抖动）；宿主推 `addon.load` 指令，工厂装载后挂载区并入详情首屏 |
| 已开重开 / addonPage.ready 对账 | `openAddonSettingsPage === addonId` 即挂载呈现（already-loaded 幂等由装载器既有机制兜底） |
| 切换组件 A → B（B 有页） | 详情 B 渲染**先上送 `addons.closeAddonPage` 撤 A、再上送 `addons.openAddonPage` 开 B**（#555 修复：此前只发 open——宿主 `openSettingsPage(B)` 直接覆盖单一 `settingsOpenAddon`，A 的 unload 永不推出，装载器侧新旧组件并存）；close 先于 open 的发送顺序使宿主对账 desired 依次经 null → B，unload A / load B 指令顺序天然正确；共享挂载容器 `addonSettingsHost` 单份搬运（A 的 mountRoots 随 releaseLoad 移除）。切换窗口期（close 应答已到、load B 未到）详情渲染自绘页视图但挂载区暂空——收敛正确终态即可 |
| 切换组件 A → B（B 无页） | `reconcileAddonPage` 上送 `addons.closeAddonPage` 撤下 A 的残留挂载（单一组件身份——不留隐身装载）；详情 B 为整页表单 |
| 关闭详情（返回组件列表） | `addons.settingsClose` 与 `addons.closeAddonPage` 同发（详情即页——不再保留无详情的裸挂载态；T02 回退挂载渲染保留为瞬态/安全网路径） |
| 故障 | 不自动开页（请求标记清空）；恢复推送后再次自动开页（重试成功的再装载入口）。重试的详情恢复（#555）：宿主 runtime 在重试入口释放旧注册前记录「详情恢复意图」（`preserveSettingsDetailForRetry`——仅当重试发起时详情指向该组件）；重新注册成功且新注册仍有设置能力（有定义或有页）即恢复 `settingsAreaAddon` 并推送（webview 经 settingsState 回显详情，自绘页走上面的自动开页链）；显式关闭详情丢弃意图，重试失败意图保留（重试可再发起——再次成功仍恢复），无设置能力的新注册不恢复（空壳详情不出现），普通注销（无重试意图）行为不变 |

## 3. 页面上下文（SDK `settingsContext` 面）

公开契约在 `src/shared/addonSettingsContextApi.ts`。`settingsContext` 仅设置页提供（编辑器页 `undefined`）；数据源是设置页 webview 的页面级 runtime（`src/webview/addonSettingsContext.ts`，settingsMain 构造注入装载器 env 与分页构造）。

| 成员 | 语义 |
| --- | --- |
| `scopeState()` | 当前作用域快照：`{ scope: 'user' \| 'workspace', hasWorkspace: boolean }`（拉取式，页面级当前值） |
| `onScopeChange(listener)` | 作用域/工作区变化订阅，返回退订函数。数据流：分页作用域标签点击与 settingsState 推送的 `hasWorkspace` → runtime `applyScope`（等值不分发）→ facet 分发 |
| `locateTarget()` | 当前搜索或组件跳转目标：`{ kind: 'def' \| 'group', key }` 或 null |
| `onLocateTarget(listener)` | 定位目标交付订阅（null = 清除）。**订阅即回放**当前挂起目标——页面装载晚于定位到达的补投（搜索跳转可在装载完成前发起） |
| `revealTarget?(target, element)` | #792：页面将原目标对象与已挂载元素交还平台，首次有效确认后展开、滚动并短暂高亮；同一目标的后续回放不重复产生反馈 |

**代次边界**（与 behaviorState 只读面同款两分）：查询不做代次守卫（只读无副作用）；订阅过装载器 `isLoadActive` 守卫——已释放代次的迟到登记为 no-op 退订；释放时点已有的订阅由 `releaseLoad` 的 `releaseAddon` 整组回收；回调异常只吞不升级（观察面口径）。

**定位交付流**（复用 #472 `locatedTarget`/`pendingFocus` 机制）：

```
全局搜索或 sdk.settingsNavigation.open → focusEntry → AddonSettingsAreaSection.mount 解析
  ├─ 目标组件详情未开 → pendingFocus + addons.settingsOpen（既有链路）
  │    └─ settingsState 应答 → 消费一次 pendingFocus → render
  └─ 目标组件详情已开 → render（立即）
详情挂载后：
  ├─ 基础表单 → presentFocus（已登记行或组）
  └─ 自绘页 → detailView = 'page' → deliverLocateTarget → 定向订阅（可回放）
              → 组件切换页签并挂载控件 → revealTarget → presentFocus
```

- 无自绘页组件沿用既有表单 located 描边 + 滚动（#472 语义不动）。
- 定位目标在 runtime 内按「最新一份」持有并记录归属组件（addonId），直到被替换或清除（详情关闭、切换组件、切换详情视图或离开分页）。慢装载由订阅回放覆盖，不设固定时限。目标快照可回放，已成功确认的定位及提示不重放。
- 定位交付不做等值去重：重复定位（用户重复点击同一搜索命中）是有效信号，组件需据此重新滚动/高亮，幂等处理由组件自行承担（与 `applyScope` 的「等值不分发」口径刻意不同）。
- 定位交付**按 addonId 定向**（#555 修复：此前向全部组件订阅者集广播——切换窗口期旧组件未及卸载时会收到别人的目标，归属正确性失守）；目标组件未装载时目标按归属缓存，其装载后经「订阅即回放」补投；查询（`locateTarget()`）同样按归属过滤——组件只看到自己的目标，null 清除只投给上一归属组件。
- 全局搜索索引不新增内容：继续只索引已注册定义/分组（#472 边界）——规则文件与组件私有业务数据不进索引。

### 3.1 从编辑器发起定位（V08 / #792）

- `sdk.settingsNavigation?.open(target, toast?)` 由用户操作触发，仅编辑器页提供。装载器绑定组件 ID、编辑器代次，面板桥校验该面板的下发记录、启用状态与已登记的分组或定义。旧宿主可做特性检测，现有搜索入口不要求新参数，停用后的手动配置照常可用。
- 宿主复用设置面板；尚未就绪或隐藏重载时仅保留最新请求，`settings.get` 握手后重新核验再投递。迟注册的组件资源根在定位前补入。关闭面板先清引用及挂起请求，再卸载组件，避免同步状态回推已释放面板。
- `settings.focusSection` 的 `addonToast` 只随当前跳转传递：缺省沿用原搜索入口，null 表示组件跳转不提示。显式定位清空遮挡的搜索结果，取消旧滚动恢复。目标页已打开时同样生效；重绘不重复滚动、提示或续期。
- 自绘页切好页签再调用 `revealTarget`。只有当前目标原对象、本装载代次的挂载根、已接入当前详情且可见的控件才成功。平台展开包含落点的原生 `details`，沿用 1.5 秒唯一描边和设置页 ToastChannel。旧目标、复制对象、重复确认与切页后的迟到结果均无效。提示不写入设置或 UI 恢复状态。
- 可复验入口：`node test/browser/addonSettingsContext.mjs` 校验分组/定义、装载前改目标、重复跳转、绘制与切换回收。设置 `VSIDIAN_TEST_CASES=#792` 后运行 `npm run test:integration`，T02 夹具从真实编辑器命令触发 SDK 调用，回报设置控件实绘，返回编辑器检查 `view.state.paint.toast`。

### 3.2 自绘页的可选控件（V09 / #799）

设置页可用 `sdk.settingsControls` 在自己的挂载根组合展开行、图文状态、资源和权限行。平台不为自绘组件额外生成一份表单。原生展开行可直接接 §3.1 的定位；开关只通知组件，作用域与保存仍沿用 §3 和 §7。控件与本次装载一起回收。资源与权限操作、验证入口见[公共渲染服务 §5.2](addon-rendering-services.md#52-设置操作q10q31)。

## 4. 明确不包含

- 不迁移设置存储（user=globalState / workspace=workspaceState 的结构 version 1 冻结不动）。
- 不把宿主 `openSettingsArea`/`openSettingsPage` 两态合一（两态语义保留：详情打开者与装载意图各自独立，本票只改变 webview 呈现与自动开合对账）。
- 不新增右键菜单项、不改变「附加组件」页通道堵死守护（#465）与 #554 侧栏唯一高亮语义（`settingsState.open` 派生）。
- 跨窗口作用域实时推送不做（1.82.3 Memento 无变更事件，既有边界）。

## 5. 实施落档约定（后续变更必读）

- **详情形态判定单一入口**在 `useCustomPage`（`hasCustomPage && !faulted`），供渲染、定位和开合对账共用。新增呈现分支须保持平台外壳（标题/返回、作用域标签、总开关、故障块）恒在场。
- **自绘页开合对账单一入口**在 `reconcileAddonPage`（含 `openPageRequested`/`closePageRequested` 去重）——不得在别处再发 `addons.openAddonPage`/`addons.closeAddonPage`（T02 回退挂载区的关闭按钮除外）。
- **上下文数据上抛单一入口**在 `AddOn 设置区分页`（`applyScope`/`deliverLocateTarget`）——装载器与 SDK 面只消费不写。
- 新增设置页可见文字一律 i18n（`addons.*` 词条族，两语言包 parity）；详情双视图页签形态沿用 ui-patterns §2.2 登记档位（与作用域标签同款 pill）。
- 消费夹具：`test/fixtures/addon-v02/addon/settingsContextSettings.ts`（作用域/定位回显）；浏览器回归 `test/browser/addonSettingsContext.mjs`（绘制层断言）。

## 6. 验收对照

见票面 #553 验收标准；单测（`addonSettingsArea.test.ts` #553 组、`addonPageLoader.test.ts` #553 组、`addonSettingsLifecycle.test.ts` #555 评审二轮组——切换卸载/定向定位/重试恢复的生产模块链）、浏览器（`addonSettingsContext.mjs`）、门禁（page-settings-context 条目 + 基线重锚）构成证据链。人工验收项登记于 `manual-verification.md`。

## 7. 按层显式值（#590）

组件自绘设置页按作用域层呈现（如「用户默认」层显示用户层真值，而非工作区覆盖后的合并值）需要读到两层各自的显式值——原有 `get()` 只返回合并生效值与来源，被工作区覆盖的用户层原值组件侧无法反推（消费方证据：vsidian-easy-typing#59 审查 Spec-1）。

- **能力**：`AddonSettingsGetSnapshot` 新增可选成员 `userValues`（用户默认层显式值）与 `workspaceValues`（工作区层显式值；`null` = 无工作区）。两字段只含该层**显式保存过**的键，含定义外遗留键（存储原样，不因定义集删除）；键未显式保存时不在映射中，生效值回退语义仍以 `values`/`sources` 为准，不从层值推导。
- **既有语义零变化**：`values`/`sources` 合并口径、存储结构（version 1 冻结）、`update`/`clearWorkspaceOverride`/`onChanged` 全部不动（§4「界面迁移不是设置数据迁移」同款边界：本票是读取面扩展，不是数据迁移）。数据源即服务层 `effectiveSnapshot()` 既有的 `userValues`/`workspaceValues`（原生表单按层取值的同一通路），组件面装配点在 runtime setup 面 `get()`。
- **可选成员的兼容语义**：字段可选（旧调用形状不受影响）；进程内直调、无通道序列化面。台账 `settings-context` 条目 `introduced` 追加 #590，发行随下次本体发版升次版本。
- **验证**：`test/unit/addonRuntimeSettings.test.ts`（异值三向断言 + 遗留键原样 + 无工作区 null）；公开消费样例 `test/addonApi/publicApiConsumer.ts` 补两形态编译期钉住。消费方完整接入（按层显示与联动）归 vsidian-easy-typing#60，不在此规格展开。
