# 图形渲染公共服务与 Block Renderers 联合实施计划

**状态**：任务拆分已确认，已开票，按依赖实施。此页维护平台任务及双仓顺序；组件任务以[组件实施拆分](https://github.com/ONEGAYI/vsidian-block-renderers/blob/main/docs/specs/implementation.md)为准。计划 ID 链接到实际 Issue。

[平台行为与 API 规格](addon-rendering-services.md) · [组件产品规格](https://github.com/ONEGAYI/vsidian-block-renderers/blob/main/docs/specs/block-renderers.md) · [跟踪约定](../agents/issue-tracker.md)

## 先验证什么

最先能改变方案的三个事实是：真实来源能否贯穿视图和导出、便携引擎能否在离线环境完整出图、原生编译能否兑现批准的文件与程序边界。优先验证 **V00、R00、R01**。V05 与 V08 也无前置，可独立开展。失败只阻塞依赖该结论的路线。未达标时列出样例、环境、缺口和下一步，不自动降低双引擎交付要求。

## 顺序与交接

同一行是阶段目标，不表示整行并发或后一行必须等齐前一行。以两仓各任务的 `Blocked by` 为准。平台提供契约和使用证据，组件记录实际消费与失败回退，不能将前者当作后者。

| 阶段 | 本体 | 组件 | 可观察的交接结果 |
| --- | --- | --- | --- |
| P0 技术验证 | V00 | R00、R01 | 来源、许可、离线组合和编译隔离的实测边界 |
| P1 引用与权限 | V01–V04 | — | 单文件图片原位授权，组件不会继承图片权限 |
| P2 运行资源 | V05–V07 | — | 用 Jieba 证明存量不重下、在线和离线同一套检查 |
| P3 设置 | V08–V09 | — | 从缺失提示直达设置、定位、反馈，公共控件可独立使用 |
| P4 首个组件路径 | V10 | R02–R04 | 真实 WaveDrom 围栏可独立启停、编辑和绘制 |
| P5 便携 TikZ | — | R05–R06 | 复制运行资源后脱机识别，中文与宏样例可读 |
| P6 系统引擎 | V11–V13 | R07–R08 | 用户识别并授权工具，按正确来源读取外部数据 |
| P7 更新与诊断 | V14 | R09–R11 | 依赖变化只刷新相关图，撤权无旧图，错误可定位 |
| P8 公共输出 | V15–V18 | R12–R13 | Mermaid 与组件图均可复制，目录 Markdown 与 PDF 有真实产物 |
| P9 联合验收 | V19 | R14 | 两个仓库关联同一轮样例、兼容性和升级证据 |

## Vsidian 工作单元

每行包含平台变更、一个消费入口和可判定的验收结果。凡牵涉公开面，**该行交付时**即纳入稳定契约、公开消费测试、文档生成和兼容门禁，不积压到 P9。面向用户的改变同步两种语言与人工验收；呈现变化至少有一项 `view.state.paint` 绘制断言。

| ID | 目标与范围 | Blocked by | 验收与证据 |
| --- | --- | --- | --- |
| [V00](https://github.com/ONEGAYI/vsidian/issues/790) | 追踪同一围栏在主文档、嵌入、弹窗与两种导出中的真实来源 | — | 两篇同名相对引用指向不同内容，记录各入口现有身份、缺口、失效时点及最小兼容扩展；列明哪些路径不能借用活动标签。 |
| [V01](https://github.com/ONEGAYI/vsidian/issues/793) | 先分离图片目标判定与宿主读取，不改变原行为 | [V00](https://github.com/ONEGAYI/vsidian/issues/790) | 契约测试对照单文件、所属根、根内上行、越界、显式绝对路径、远端路径与不可访问状态，原有合法图仍显示。 |
| [V02](https://github.com/ONEGAYI/vsidian/issues/794) | 让单文件作者对越界相对图片原位授权 | [V01](https://github.com/ONEGAYI/vsidian/issues/793) | 未授权不探测外部目标；点击允许后同范围图片恢复，拒绝保留提示；仅本次不持久。绝对图片、普通链接行为不变。 |
| [V03](https://github.com/ONEGAYI/vsidian/issues/795) | 集中管理授权与撤销 | [V02](https://github.com/ONEGAYI/vsidian/issues/794) | 页面可区分来源、使用方、目标、权限类型及执行宿主；扩大来源需显式操作。撤销后已显示图片重新判定，重开、跨机和迟到响应均无越权。 |
| [V04](https://github.com/ONEGAYI/vsidian/issues/796) | 公开来源绑定的引用与授权服务，贯通挂载和取图 | [V03](https://github.com/ONEGAYI/vsidian/issues/795) | 公开消费夹具在 A 引用 B 时访问 B 对应文件；两个组件、本体图片互不借权。无来源、已失效、路径越界或静默请求均不能绕过；旧渲染器照常运行。 |
| [V05](https://github.com/ONEGAYI/vsidian/issues/791) | 由通用资源服务完成一组在线安装，接入 Jieba | — | 锁版下载、校验、暂存、安装和打开目录可用；错误摘要、网络中断、取消不替换旧版，保留原分词回退。 |
| [V06](https://github.com/ONEGAYI/vsidian/issues/797) | 支持脱机搬运、版本与受控资源访问 | [V05](https://github.com/ONEGAYI/vsidian/issues/791) | 目录复制、单包 ZIP、整包导入导出和未启用预下载分别验证；启动和运行期发现均无须联网。不兼容、半包、越界条目不启用；旧兼容版仍可选。 |
| [V07](https://github.com/ONEGAYI/vsidian/issues/798) | 完成 Jieba 存量迁移后再收回重复路径 | [V06](https://github.com/ONEGAYI/vsidian/issues/797) | 用既有目录、设置和本地 .tgz 实测升级无需重下，旧下载源、离线安装与打开目录可用；失败能继续走原路径，回归通过后才移除重复逻辑。 |
| [V08](https://github.com/ONEGAYI/vsidian/issues/792) | 公开按组件定位设置项与目标页轻提示 | — | 已开、未开、重复跳转和慢装载均定位到正确分组或设置键；只高亮一处，反馈一次，切换组件后不串页。 |
| [V09](https://github.com/ONEGAYI/vsidian/issues/799) | 提供展开设置、状态、资源和权限控件 | [V03](https://github.com/ONEGAYI/vsidian/issues/795)、[V06](https://github.com/ONEGAYI/vsidian/issues/797)、[V08](https://github.com/ONEGAYI/vsidian/issues/792) | 公开消费页可组合或不用这些控件；关闭渲染不阻止预下载，移除需确认，键盘、明暗、窄宽与双语状态可辨。 |
| [V10](https://github.com/ONEGAYI/vsidian/issues/800) | 让提供者选择加入别名与大小写匹配 | [V04](https://github.com/ONEGAYI/vsidian/issues/796) | 同一提供者复用稳定身份；增删别名热更新、冲突沿用首选，旧精确匹配与内置 Mermaid 无回退。用公开样例验证。 |
| [V11](https://github.com/ONEGAYI/vsidian/issues/801) | 接入工具路径识别、保存与复查控件 | [V09](https://github.com/ONEGAYI/vsidian/issues/799)、[R01](https://github.com/ONEGAYI/vsidian-block-renderers/issues/1) | 单个候选只填草稿，多候选可选，未命中保留手填；取消、迟到结果和外层复查不改已存路径；远端明确显示宿主。 |
| [V12](https://github.com/ONEGAYI/vsidian/issues/802) | 提供按程序授权的受控执行入口 | [V04](https://github.com/ONEGAYI/vsidian/issues/796)、[V11](https://github.com/ONEGAYI/vsidian/issues/801)、[R01](https://github.com/ONEGAYI/vsidian-block-renderers/issues/1) | 用获准的样例工具验证单文件、工作区、受限模式、读写边界、取消、超时、错误输出和清场。读取权限不能触发执行，授权外间接读取被拒绝。 |
| [V13](https://github.com/ONEGAYI/vsidian/issues/803) | 复核远程执行与权限生命周期 | [V12](https://github.com/ONEGAYI/vsidian/issues/802) | SSH 上实际使用远端程序、输入和临时目录；本机授权不迁移，断连、撤权、组件停用不留下可用的旧结果，记录未完成清理的处理方式。 |
| [V14](https://github.com/ONEGAYI/vsidian/issues/804) | 提供来源绑定的依赖变更订阅 | [V04](https://github.com/ONEGAYI/vsidian/issues/796) | 可见、屏外和编辑态按需响应；只追踪已获准的实际文件，区分变更、删除、不可访问；释放后无回调。与图片现有新鲜度规则对照。 |
| [V15](https://github.com/ONEGAYI/vsidian/issues/805) | 图形层加入复制图片和复制 SVG 源码 | [V04](https://github.com/ONEGAYI/vsidian/issues/796) | Mermaid 与公开样例各验证图片粘贴、SVG 文本、原有围栏复制和单图导出；不可用时隐藏不支持项，失败有反馈。 |
| [V16](https://github.com/ONEGAYI/vsidian/issues/806) | 批量输出集中预检与部分拒绝 | [V04](https://github.com/ONEGAYI/vsidian/issues/796) | 对同来源和权限去重，区分不同来源，取消不产生结果；拒绝部分后可继续，记录每个降级位置，不逐个弹窗。 |
| [V17](https://github.com/ONEGAYI/vsidian/issues/807) | 将预检接入通用 Markdown 目录转换 | [V16](https://github.com/ONEGAYI/vsidian/issues/806) | 目录按图形开关与格式转换；未授权或失败的围栏原样保留并警告。单篇语义、既有转换器和路径保护不变。 |
| [V18](https://github.com/ONEGAYI/vsidian/issues/808) | 打通 PDF 中的组件图形产物 | [V16](https://github.com/ONEGAYI/vsidian/issues/806) | 真实 PDF 检查当前文档、选区、批量、合并与嵌入来源；使用固定输入，拒绝项有源码，异步失败能结束，远端读取与本机生成职责不变。 |
| [V19](https://github.com/ONEGAYI/vsidian/issues/809) | 复核旧消费者和新组件的联合交付 | [V07](https://github.com/ONEGAYI/vsidian/issues/798)、[V13](https://github.com/ONEGAYI/vsidian/issues/803)、[V14](https://github.com/ONEGAYI/vsidian/issues/804)、[V15](https://github.com/ONEGAYI/vsidian/issues/805)、[V17](https://github.com/ONEGAYI/vsidian/issues/807)、[V18](https://github.com/ONEGAYI/vsidian/issues/808)、[R14](https://github.com/ONEGAYI/vsidian-block-renderers/issues/15) | 记录本体与组件提交、版本和样例结果；复验旧组件、图片、Jieba、Mermaid、API/样式门禁、双宿主与未验项。禁止以计划或模拟结果替代真机验收。 |

## 46 项访谈决策索引

下表用于定位最终选择，不保留过时备选项。各仓规格定义行为，表中的任务是主要验收入口。

| 决策 | 已定范围 | 主要入口 |
| --- | --- | --- |
| Q1–Q4 | 声明式可视化；双引擎；科研基线与专业兼容清单；三类 WaveDrom 和宽松数据 | R00–R03、R06–R08 |
| Q5–Q6 | 双模式、悬停、嵌入、弹窗、两条导出路径；共性优先本体 | V04、V15–V18、R12–R13 |
| Q7–Q9 | 轻量随包、大型锁版多源、可改目录、四种迁移方式 | V05–V07、R05 |
| Q10–Q11 | 保留源码、主动跳转、先定位再提示；不自动下载，不设离线模式 | V08、R04–R05 |
| Q12–Q14 | 兼容版本共存；首期远端管理；平台公共资源服务 | V06、V13、R05 |
| Q15–Q18 | 默认启用、显式换引擎、确认移除保留偏好、机器与工作区分层 | V09、V11、R04、R07 |
| Q19–Q20 | 三种片段输入、系统完整文档、双引擎分别设置导言区 | R06–R07 |
| Q21–Q23 | 单文件按来源解析、跨界复用授权；执行独立确认；退出围栏才渲染 | V02–V04、V12、R02、R08 |
| Q24–Q29 | 保留绝对图片行为；图片主动授权、来源可扩、集中撤销、不跨主机或组件共享 | V01–V04、V13 |
| Q30–Q34 | 工具执行、可选控件、被动引用不弹窗、预检、Jieba 同步迁移 | V07–V09、V11–V13、V16 |
| Q35–Q38 | 主标识与别名、独立外观和宽度、错误诊断 | V10、R04、R09、R11 |
| Q39–Q41 | 两级缓存、依赖失效、公共复制图片和 SVG | V14–V15、R10、R12 |
| Q42–Q43 | 直接稳定 API；分阶段开发、首个正式版本同时提供双引擎 | ADR-0025、R14、V19 |
| Q44–Q46 | 共享样例、交替交付、先定规格和任务依赖再实施 | 两仓规格、两仓拆分与 P9 |

## 开票与交付

两仓任务均通过 `gh` 发布。计划 ID 和跨仓阻塞项链接到对应票面。上游交付记录可消费接口、适用版本、失败分支和证据；下游记录消费版本与验证结果。任何未验的支持组合都要说明具体影响，不得因单项验证失败改写首版目标。
