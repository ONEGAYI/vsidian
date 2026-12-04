# 原生 HTML 与文档内样式

## 状态与依据

2026-10-16 用户已确认产品范围与拆票粒度，规格总票 [#565](https://github.com/ONEGAYI/vsidian/issues/565) 及 9 张子票已发布，功能未实施、未验收。同日实施启动：集成分支 `spec/565-html-rendering` 按 T01–T09 任务图逐票推进，进度以子票状态为准。完整规格同时保存在本文件与总票正文。2026-12-03 新增两项变更（源码淡显、渲染区点击保护），经设计访谈确认，契约落档于「后续票落档」对应节，已开票 [渲染区点击保护 #742](https://github.com/ONEGAYI/vsidian/issues/742) 与 [源码淡显 #743](https://github.com/ONEGAYI/vsidian/issues/743)，两票已于同日实施（独立工作树，待用户验收）。

架构与术语入口：[ADR-0019](../adr/0019-document-html-and-style-scope.md)、[CONTEXT.md](../../CONTEXT.md)。

实施进度（2026-10-16，T02/#567 首批落地）：块级 HTML 双模式渲染与 Live 源码编辑闭环已实施——两端区间对拍（Lezer HTMLBlock ↔ markdown-it html_block，`src/shared/htmlBlock.ts` 顶层扫描 + `readingBlocks` 顶层 token 消费，容器内两端一致降级源码）、净化边界（`src/webview/htmlSanitize.ts`，DOMPurify 白名单第一道闸 + sanitizeReadingDom 第二道闸；markdown-it 实测 html:false 不产 html_block token，已按票面换 html:true + html_inline/html_block 渲染规则转义维持行内与容器字面）、Live 片段替换（`src/webview/liveHtml.ts`，liveEmbed 模板）、纯 `<style>` 块 Live 常显/Reading 隐藏、渲染根 data-vsidian-doc-scope 标记（主文档 'doc'，嵌入实例随 T04）。行内混排（T03/#568）已实施：行内区间事实源（`src/shared/htmlInline.ts`——Lezer HTMLTag 实测节点名作候选起点 + 原始文本按 HTML 语法定片段范围（2026-10-17 评审修复：树配对会被片段内 Escape 吞标签误判未闭合）、单行成型、最外层语义，两端对拍钉住）、Reading 行内原位渲染（markdown-it `vsidian_inline_html` 规则整段消费 + 净化，无包装类，片段内不递归 Markdown；不成型维持 T02 转义字面）、Live 行内装饰（`src/webview/liveInlineHtml.ts`——行内 inline replace、selectionTouchesRange 显隐、点击选中完整源码、查找命中同列；「编辑当前 HTML 源码」覆盖块级与行内）、paint 探针 `paint.html.inline`。全文 `<style>` 装载已实施（T04/#569，b2 路线：`src/shared/docStyle.ts` 收集/改写核心 + `src/webview/docStyleLoader.ts` 产物生命周期；标记铺开到全部内容块根，嵌入实例按 canonicalRefTargetKey 派生键装载；两个决策点已定案——`:root`/`body`/`html` 改写后**维持失活**并文档化、文档样式**后置**于 CSS 片段链；@media/@supports/@layer/@container 递归改写、@keyframes/@font-face/@import/@property 原样保留（文档级语义）、CSS 嵌套 & 递归代换）。资源文档归属（T05/#570）已实施：URL 属性语法矩阵（`src/shared/htmlResource.ts`——srcset 按规范算法〔URL 取连续非空白串、末位逗号截断、描述符 w/x 形态校验、不合法候选跳过〕、CSS url()/@import 词法扫描改写〔跳过注释与字符串字面量、引号/裸形态、@import 字符串形态〕、可解析判定〔真 scheme 直连/自足，单字母与含点 scheme 是文件名形态走宿主〕）、四条装配路径共用 `src/webview/htmlResourceMount.ts`（Reading 块挂载钩 A 身份 / RefContentMount B/C 身份 / Live 块级与行内 widget 按视图管理器身份 + `liveHtmlResourceSource` facet 携带嵌入 fsPath；img 绑定所属视图管理器〔Live 形态开 sweep 兜底〕、srcset 剥离重解析重组〔失败候选保持原文〕、媒体 source/src/poster 归属改写〔装载语义归 T06〕、a[href] 不改写——导航归点击委托）、独立消息种 `htmlResource.request/result`（reqId 路由空间与 image.result 隔离，杜绝跨管理器误配对；宿主 documentSession 复用 resolveImage 端口与 sourceDocUri 守卫）、文档样式产物资源管线（docStyleLoader 注册表按 docScope 共享解析映射、失败登记不重试、image.invalidate/手动刷新同口径失效重取、释放退订迟到丢弃）、Live widget 链接点击 preventDefault（不意外跳转；#742 起受保护渲染区内的链接单击经激活通道跳转）、paint 探针 `paint.html.resources`。表单 details 与音视频（T06/#571）已实施：净化矩阵钉住表单/媒体族默认放行与 formaction/autofocus 剥离、媒体装载语义收紧为「相对目标先剥离-回写-失败恢复原文」、CSP 增 `media-src ${cspSource} https:`（逐项理由见落档节）、Reading 原生交互承载 + 表单提交 document 守卫（`src/webview/htmlInteract.ts`——submit 不导航 + 媒体释放/暂停）、Live 控件与媒体命中区点击无例外源码显形（2026-12-03 起块级渲染区改判为点击保护，见「渲染区点击保护」）、块卸载/widget 退场/模式切换的媒体停播链、video 三面列宽钳制（样式契约 `html-native-media` 条目）、paint 探针 `paint.html.interact`（details 展开态与媒体 readyState/currentTime 真实状态）。iframe 子文档装载隔离（T07/#572）已实施：净化白名单放行 iframe 并**系统强制 sandbox**（https 远端帧仅 allow-scripts〔#343 webPage 同口径〕，srcdoc/本地/明文 http/无 src 一律零 token——笔记可控内容结构性禁脚本；allow/allowfullscreen/allowpaymentrequest 权限面零授予）、srcdoc 内容**递归净化**（属性值不过标签层 + DOMPurify SAFE_FOR_XML 会整体移除含闭合标签的属性值——beforeSanitizeAttributes 捕获原文、afterSanitizeAttributes 净化回写；嵌套 iframe FORBID 封死递归装载攻击面）、第二道闸按系统标记豁免白名单产物（未标记 iframe 照删——防御纵深不变）、本地页 src 归属改写（`htmlResourceMount` 增 `iframe[src]` 条目；srcdoc 在场跳过）、CSP `frame-src` 增 `${cspSource}`（本地页帧装载许可——逐项理由见落档节）、Live **外层命中机制**（shield 透明覆盖层盖帧——沙箱/跨域子文档事件不冒泡到父文档，单击帧可视区经既有 mousedown 拦截器选中该片段完整源码；Reading 不接管〔U13 原生交互〕；#742 起块级宿主不再装配命中层，仅行内帧保留）、paint 探针 `paint.html.iframes`。SVG/MathML 与混合命名空间（T08/#573）已实施：净化配置面扩展（`htmlSanitize.ts`——DOMPurify 3.4.16 实测默认白名单不含 foreignObject/use/SMIL 动画元素，ADD_TAGS 放行；foreignObject 内 HTML 命名空间节点被 `_checkValidNamespace` 判非法移除，`HTML_INTEGRATION_POINTS` 补 `foreignobject`（配置键必须小写 + 对象形态——数组形态静默回落默认，两坑实测钉住）；SMIL 动画 attributeName 指向 href 族/on* 的劫持向量由 hook 整体移除（与 DOMPurify 内置属性级防线双保险））、ID 文档作用域（`src/shared/htmlFragment.ts` 纯逻辑 + `htmlResourceMount` 装配咽喉接线——B/C 渲染产物的 id 与片段引用（`url(#id)`/`href="#id"`）统一加 `vs<scope>--` 前缀、主文档零改写、未命中目标也限定 B 域不外溢成 A 锚点；CSS 侧协同——B 的本篇 style 装载时 `#id` 选择器与 `url(#id)` 声明按同前缀代换（docStyle 改写器），选择器含义保持）、SVG 资源条目（image/use 的 href 与旧 xlink:href 两形态沿 T05 媒体同款管线订阅改写、xlink 命名空间保形 setAttributeNS、# 片段归 ID 管线真 scheme 保持原文）、paint 探针 `paint.html.svgMath`（全域圈定三形态：svgs/maths 计数 + rect 面积绘制证据 + foreignObject/渐变引用/前缀 id/前缀引用/前缀描边绘制计数）。2026-10-17 评审修复（PR 审查六项 P2 + Standards 建议）：SVG paint 属性颜色/片段引用按语法区分（href 整值 vs CSS 值 url() 产）；docStyleLoader 资源订阅模型重构（先登记再 subscribe——hub 缓存命中同步回调不丢、完成后订阅持续保留至 release 全退、失效经既有 listener 重取不重复 subscribe）；style 属性相对 URL 接入 T05 资源管线（CSS 词法扫描、成功重装引号形态、失败保持原文、失效/释放同机制）；块级与行内增量重建加顶层结构签名守卫（围栏开闭等块级重分类使变更区外的旧条目/缺口失效——签名不稳定退全量重扫，树是权威）；行内 HTML 片段内的反斜杠 escape 不再吞闭标签（见上）；svgMath 绘制探针增可见性负向控制（隐藏对照在场且不产生绘制证据——探针非恒真的钉子）。2026-10-17 二轮复审修复（三项 P2）：行内片段改交错扫描事实源（上述）+ 增量重建增**行级失效**（段内上下文变化〔InlineCode 开闭吞标签、新外层标签吸收内层〕不改变顶层结构签名但使同一行片段表失效）；style 属性资源失效后失败丢弃旧代映射回退装配原值（失效语义与 `<style>` 产物一致）。2026-10-17 三轮复审修复（三项 Spec P2 + Standards）：行内扫描升级为**行内容器整段扫描**——code span 与非元素原始 HTML token（注释 `<!--…-->`〔含 `<!-->`/`<!--->` 空形态〕、PI `<?…?>`、声明 `<!NAME …>`、CDATA，markdown-it html_inline 各 token 正则镜像）都可跨行，状态在完整行内容器（探针实测 Paragraph/SetextHeading1/SetextHeading2；ATX 标题与表格单元格单行，孤岛扫描等价）内维持、容器边界重置，片段发射仍按单行成型裁剪（P2-1：跨行 code span 内的标签此前被逐行重启的扫描误判为片段）；块级排除从行首点查改为**行末字符 + 片段端点**双定位（P2-2：缩进代码的 CodeBlock 节点从缩进之后才开始，行首祖先链查不到——`    a <span>` 误产片段）；行内结构字面区（探针实测 LinkTitle/LinkReference 节点名——链接 title 是字面串不内解析、引用定义整行被块级消费）按片段端点祖先链排除（P2-3：链接标题/引用定义 title/行内注释内的 span 此前被 Live 误装饰而 Reading 字面）。增量窗口相应升级为**容器级**：变更行扩窗到所属容器区间、剪枝口径补变更区间**旧文本**含 '<'/反引号判定（删除唯一相关字符的键击不再漏扩窗）。二轮引入的「表引用短路」声称修正：短路只覆盖片段表引用比较（下游 spansChanged 判定）与装饰集重建后 `RangeSet.eq` 逐项相等返回旧引用（**等价装饰集保持引用**——view 层内部仍走 CM6 的 RangeSet 比较，同集零 DOM 变更），**RangeSet.of 与触及判定重算仍在每事务执行**（选区随键击移动）——三轮补齐装饰层 eq 短路并修正两处注释/规格的过度声称。Standards：性能探针 longtask 观测修复标准构造签名（旧实现把 'longtask' 传作 PerformanceObserver 构造首参——构造抛 TypeError 被吞、longTasks 恒 null 被报告误记为「全档 0 条」；现回调为首参 + observe({entryTypes})，构造签名由契约测试钉住，HTML 档重测后的真实长任务数据落档于性能报告）。2026-10-17 四轮复审修复（四项 P2）：①行内增量扩窗补**双向**——闭串编辑对容器前文有反向影响（闭串存在与否决定其前开串是否构成 code span，「状态只向后传播」不成立），扩窗延伸到变更行所属容器两端（code span 不跨块，容器即状态作用域）；②PI 闭串 `?>` 按真实两字符长度终止（曾按注释闭串误写 +3，多吞一位紧邻标签起点）；③非正文区（探针实测 LinkTitle/URL/Autolink 节名——链接 title/目的地/autolink 内的反引号是字面）改为**扫描期跳过**而非发射后过滤（事后过滤删不掉已污染的配对状态、恢复不了扫描阶段漏掉的正文；树只对真正解析成功的链接产节点，反引号先于链接开串时两端同样先配对——位置序语义与 markdown-it 一致）；④顶层结构签名守卫补**编辑点祖先链名序列对照**（iterChangedRanges 新旧两端各取祖先链——嵌套引用/列表内的 FencedCode 重分类不改变顶层 Blockquote 的名与映射边界，但必然改变编辑点所处结构路径；块级与行内增量路径共用该守卫）。2026-10-17 五轮复审修复（三项 P2 + CI 用例时序）：①孤岛行（ATX 标题/表格单元格等单行上下文）扫描同样接入**扫描期字面区跳过**（行区间相交迭代收集 LinkTitle/URL/Autolink——不依赖承载节点名，与容器行同口径；此前孤岛分支不传 skipRanges，标题/格内链接 title 的反引号参与配对吞掉其后 span，Live 零装饰而 Reading 正常渲染）；②片段上下文剔除从双端点改为**只认片段起点**（字面区是「开界」结构：span 起点在 LinkTitle/URL/Autolink/块级内才不是正文 HTML；片段终点落入字面区只是树把片段内部文本误标为链接——md-it 位置序先消费整段片段、链接从未存在，未经 HTML 语义修正的 Markdown 树不否决已成型片段；块级整块先行消费，起点在块级内则整段都在——起点判定即充分）；③增量守卫的祖先链签名从名序列升级为**名 + 映射区间**（旧链区间经变更映射，from 端 assoc -1 / to 端 +1——节点覆盖或邻接变更且自身结构不变时映射区间恰等于新区间，普通打字不误报；围栏开串 3→4 个反引号使 FencedCode 扩张吞后文时编辑点新旧链名序列相同但区间失配——名同构不是窗口外结构不变的充分条件）。CI 集成用例 #570 就绪条件补 `imgLoaded` 等待（src 应用与加载完成是两个异步阶段，仅等应用即断言会在 load 事件前失败；首段与失效刷新段两处谓词同补——若图片真失败，等待超时的状态快照可区分时序与真因）；性能报告基线上沿措辞修正（三档 max 53/33.4/50.1ms，联合上沿 53ms——此前「基线 max 50ms」与归档不符）。2026-10-17 六轮复审修复（三项 P2，均为旧边界非新引入）：①**伪字面区双重失效**——与已消费 HTML 片段相交的字面区（链接开界被片段消费覆盖、链接从未成立——树把片段内部及其后文本标成 LinkTitle）在扫描期不跳（不吞片段之后的正文 HTML）、发射后过滤跳过该伪节点查外层真上下文；只有**严格在被检起点之前结束**的已消费区间参与判定（片段自身在祖先节点内、区间天然相交，不能自我豁免真祖先——引用定义行负控钉住）；②孤岛行中的表格行按 **TableCell 边界分格扫描**（格是表格行的实际内联解析域——开闭标签分处两格不成片段、不跨格配对吞 Markdown 管道；同格配对/转义管道/两格独立片段负控钉住）；③片段配对循环按同一 HTML 词法**跳过非元素 token**（注释/PI/声明/CDATA 内的同名标签是字面、不参与嵌套深度——Reading 与 Live 两端消费面同源同步修正；片段内注释保留原文区间）。非阻断 P3 优化建议（普通编辑时 HTML 装饰族整体重建后靠 eq 保持引用——可改进为 map 局部更新）已记录、本轮不实施。2026-10-17 七轮复审修复（两项 P2 + 一项 P3 顺手）：①伪字面区失效判据补**宿主链接开界**——字面区携带其宿主 Link/Image 的起点（Autolink 自身），开界 `[` 被已消费片段吞掉时链接在位置序上从未成立、其全部字面区为伪（六轮的「区间相交」判据漏掉 label 开界被吞而 title 不相交的情形 `a <span>[x</span>](url "<b>y</b>")`）；真链接 label 内的 HTML 片段不覆盖开界、不误伤（负控钉住）。发射后过滤层同判据（宿主开界二分查找覆盖判定；无宿主链接的上下文沿用相交判据），链上无排除名节点零成本早退（七轮 P3——普通文本片段不付 consumed 过滤与分配）。②孤岛表格行的格边界从裸 Lezer TableCell 区间改为**生产同源**的 barePipeAt 自算（shared/tableCells——live 装饰与 Reading 的 protectCodePipes 共用同一「未转义且 code span 外的 `|` 才切格」判定，tableCells 头注释实测钉住 Lezer TableCell 切分不识别 code span 内管道；六轮引入的分段曾把 code span 内管道切成格界截断同格完整 HTML，违反既有口径——TableCell 现只判定「是表格行」）。对拍测试的 md 侧补 maskCodeSpanPipes 前置（shared 同一实现，镜像生产 splitReadingBlocks 的表格预处理——裸 parser 的表格规则先于 inline code 切格）。2026-10-17 八轮复审修复（两项 P2 + 一项 P3 顺手，均为七轮判据的边界反例）：①链接成立性判定改**占位重解析事实源**——七轮的「宿主开界被吞」判据在两个方向各有反例（闭界 `]` 与目的地被片段吞而开界 `[` 在片段外时漏判——`a [x <span>](url "</span> <b>y</b>")` 的 b 被伪 LinkTitle 吞；Lezer 把片段内部伪 `[` 当宿主开界而真实成立的是外层链接时误判——`a [l <span>[x</span>](https://example.test "<b>no</b>")` 的 title 内 b 多渲染）。根因是外层 Lezer 树不懂 HTML 位置序消费、其链接结构在片段跨界时整体不可信。改为**迭代占位重解析**（`resolveInlineHtmlInText`）：扫描得片段 → 片段区间等长替换为中性字符（U+E000 起私有区，`pickNeutralChar`）→ `markdownTreeParser.parseInline` 重解析 → 从 Element 树派生字面区（LinkTitle/URL/Autolink）→ 再扫描，迭代至片段与字面区双双稳定（≤4 轮，典型两轮；纯文本无 `<` 零成本快路径）。原理：md-it 位置序中 HTML 片段被消费为 token、对其后的 Markdown 结构解析等价于一段中性文本——占位重解析复现该语义，字面区天然只含真实成立的链接结构（闭界被吞则重解析无链接节点；片段内伪开界被占位抹去）。六/七轮的区间相交/宿主开界判据与 `InlineLiteralSkip.ownerFrom`、`coveredByPos` 整体退役；发射后过滤层同步简化——LinkTitle 从外层树排除名单移除（职责由占位重解析接管，未经 HTML 语义修正的外层树 LinkTitle 不得否决片段）、LinkReference（引用定义块级消费、不受行内消费影响）保留。②孤岛表格行的格内字面区接入**同一生产语义**——七轮只修了格边界（barePipeAt），格内扫描的 skipRanges 仍取未做管道遮蔽的外层树（该树已在真实链接 title 的管道处分格、缺真实 LinkTitle，title 内反引号与格末反引号伪配对成 code span 吞掉正文 b：`| [x](https://example.test "`|") <b>y</b> ` | z |`）。修复：表格行先 `maskCodeSpanPipes` 一次（与 Reading 的 protectCodePipes 同一实现——title 内反引号+管道受遮蔽保护不切格），格边界与格内扫描/占位重解析**都在遮蔽文本上进行**（等长替换坐标不变），格内走 `resolveInlineHtmlInText` 同款收敛。非阻断 P3 顺手：格界判定从逐管道 barePipeAt（每管重扫整行 code span，多列平方）改为遮蔽后 O(行长) 一次遍历）。2026-10-17 九轮复审修复（一项 P2 + Standards 澄清）：**占位重解析的迭代初值从空改为原文 parseInline 字面区**——初值为空时 round 0 的候选未经字面区验证：真实链接 title 内的开标签（`a [x](url "<span>") <b>yes</b> </span>`——md-it 位置序中 `]` 闭合同步消费 destination/title、title 内 `<span>` 从未被 html 规则看到）被当正文候选与链接外孤立闭标签配对，占位后真链接的引号/闭括号结构被中性字符覆盖、重解析不再产链接、错误候选在迭代中固化（title 与其后正文被拼成单一片段错误替换）。初值 = Lezer 同步链接解析（`resolveInlineHtmlInText` 起手对原文跑一次 `literalRangesOfPlaceholder`）——链接结构先行确立字面边界；片段候选起点在字面区外（先于 `]`）时照常消费，占位吞掉链接结构字符后重解析清除伪字面区（八轮两个方向的反例仍走此修正路径，负控全保持）。段落/ATX 标题/表格格三形态同根用例钉住。Standards 澄清（性能表述收窄）：段中局部编辑走增量窗口（单容器 3 次 parseInline、~78 字符输入）；**段尾/文末编辑与长段落走既有全量 fallback/整容器重扫**（触发条件两版相同，R8 无 parseInline、R9 每容器 2 次、R10 每容器 3 次——1000 独立段落〔26998 字符〕fallback 3000 次/75003 字符输入/实测 ~17.9ms；单 1000 行长段落〔25999 字符一个容器〕3 次全文输入累计 ~78000 字符/实测 ~11.8ms；十轮复审数字修订：78000 曾误记在 fallback 项下，其为长段落路径的累计输入）——「键击路径不受影响」的旧表述作废，fallback 路径新增 parseInline 成本如实记录。已知边界：htmlLong 极端档（14674 行密集 HTML）键击输入延迟档差（首轮归档 39.3ms、二轮交替实验 ~49ms、三轮 42.2ms）为**未闭环的性能回归信号**——均值差推不出每键多一帧（「+1 帧」旧表述作废）、不归因 GC、不宣布验收完毕；既有探针口径的局限（dispatch+双 rAF、每档 10 样本、非物理键击全程）已记录，闭环需按「同宿主、同输入位置/视口/预热，旧新各 ≥3 交替轮 ×50 键、同步 dispatch/首末 rAF 样本与 p50/p95/慢帧比例、短 trace 区分脚本/样式/paint/GC」的方法学重测。既有基线为[源文本双视图](../adr/0003-source-text-dual-view-editor.md)、[视口渲染](../adr/0005-viewport-rendering.md)、[HTML 注释](html-comment-support.md)、[CSS 片段](css-snippets.md)。

用户确认记录：块级与行内 HTML 一起做；支持 `style`、`class` 与 `<style>`；文档内规则作用于本篇渲染正文；Q4 选 B，按实际 DOM 匹配、尊重 CSS 原意；Q5 选 C，全量 HTML；Q6 选 A，纯样式块在 Live 源码常显。2026-12-03 追加确认（两轮 16 题）：源码淡显与渲染区点击保护，详见「后续票落档」对应节的用户确认记录。

## 问题与目标

当前原生 HTML 主要作为字面文本显示，不能直接呈现带合并单元格的表格等 HTML 内容。用户需要在两种模式阅读原生 HTML，同时保持 Live 对原始源码的直接编辑能力。

交付目标包含 HTML 片段渲染、源码显形、文档内样式及全量元素的资源与原生交互处理。全量是支持范围目标；具体浏览器和远端资源的可用性必须有证据，不能把未经验证或平台拒绝的内容写成已支持。

## 用户故事

下列编号依次对应 U01–U17，供实施票追踪覆盖。

1. 作为 Markdown 作者，我希望两种模式都能呈现原生 HTML 区块，以便使用合并单元格和其他 Markdown 无法表达的结构。
2. 作为 Markdown 作者，我希望正文中的行内 HTML 保持原来的位置与排版，以便局部调整文字而不拆开整段正文。
3. 作为 Live 用户，我希望悬停时看到区块边框和编辑入口，以便辨认渲染区域的编辑范围。
4. 作为 Live 用户，我希望点击编辑按钮后选中完整源码，以便直接替换或修改该片段；行内 HTML 点击渲染内容同样进入源码。
5. 作为键盘用户，我希望移入 HTML 源码范围时保留落点，以便逐字符编辑而不被自动全选打断。
6. 作为选择文字的用户，我希望选区经过 HTML 时显形源码并保留原选区，以便连续选择、复制或删除跨块内容。
7. 作为文档作者，我希望源码显形和恢复渲染不改变文本或撤销记录，以便原有保存与历史行为保持可预测。
8. 作为文档作者，我希望 `style`、`class` 和 `<style>` 都可使用，以便组织局部与本篇正文的样式。
9. 作为长文档用户，我希望样式不因样式块离屏或显形而失效，以便滚动与编辑时外观稳定。
10. 作为文档作者，我希望 CSS 保持原生选择器含义，以便理解并复用样式；两种 Markdown DOM 的差异可明确查阅。
11. 作为打开引用内容的用户，我希望本篇样式不会改变其他文档或编辑器工具，以便不同内容的外观不会相互污染。
12. 作为文档作者，我希望链接、图片、音视频等资源按所属文档解析，以便嵌入或移动查看位置时不引用错误的资源。
13. 作为阅读用户，我希望表单、details、媒体、iframe、SVG 和 MathML 均纳入支持，以便阅读完整 HTML 内容。
14. 作为阅读用户，我希望资源或网页被平台拒绝时得到真实状态，以便区分不可用内容与正在装载的内容。
15. 作为组件与 CSS 片段用户，我希望新增 HTML 支持仍保留现有公开入口，以便已安装的样式和组件继续工作。
16. 作为 Live 用户，我希望开启设置后看到渲染后不可见的 HTML 片段的淡色源码，以便知道这里藏着一段语法。
17. 作为 Live 用户，我希望直接操作 HTML 块里的折叠面板、勾选框和链接，并能在其中拖选、复制文字，而不必先让源码显形。

## 功能契约

### HTML 范围与源文

- 支持目标为全量 HTML 元素及其文档片段语义，不以首批常用标签白名单替代该目标。iframe、音视频、表单、SVG／MathML 均在本批拆票范围内。
- 全量不等于新建完整网页应用运行环境。笔记本体的 `<script>` 和事件属性不获得执行能力；宿主桥、组件注册和内部命令不向笔记 HTML 开放。iframe 子文档权限须独立建模，遵循现有页面嵌入隔离口径并经过探针。
- 源文唯一，不将 HTML 转成 Markdown，不序列化浏览器修复后的 DOM 回写文件。仅显示或点击显形不能改动 dirty、文档版本和宿主撤销栈。
- 代码围栏、缩进代码及行内代码里的 HTML 保持字面内容。HTML 注释沿用 Live 淡化、Reading 隐藏的既有规则，不随新渲染器重新定义。
- **配对的顶层 HTML 跨空行保持为一个容器**：两端在原文 HTML 块候选上按实际开、闭标签配对，不拿空行结束容器，也不把代码中的标签用于配对。`details`、`section` 等可容纳正文的元素内，原本由空行分开的 Markdown 段落、列表和围栏继续按 Markdown 渲染，并受父容器的样式或折叠状态影响。`table`、`summary` 等内部保留其原生 HTML 语义。原生 HTML 的连续片段内不再递归解析 Markdown。闭标签之后的新行不纳入该容器。
- 阅读模式可在已净化的行内 HTML 文本节点内排版 `$…$`，例如 `<span style="color: purple">$x$</span>`。公式继承外层颜色；属性、`code`／`pre`、`textarea`／`select`／`option`／`output` 及原生 SVG／MathML 不经公式扫描。实时预览仍按原生行内 HTML 呈现，其他 Markdown 标记保持字面。
- **空行分隔的透明 div 外壳**：独占 HTML 块的 `<div>` 与 `</div>`，开标签无属性或只带 `align="left|center|right|justify"` 时，继续只向独立内容块传递对齐，而不合并它们的挂载和编辑身份。内层对齐覆盖外层，无声明则继承。阅读预处理去除注释产生的空行不参与判定；内块含未配对的 `div` 会阻止外壳配对。带其他属性的开标签走原生容器规则，列表／引用容器内的块级标签仍不参与顶层配对。
- 无法成型或无法安全呈现的片段保持可访问的原始源码，不让浏览器修复吞入相邻 Markdown 或工具界面。明确不可见的元素按其片段语义处理，不凭空给每个无可视输出元素新增卡片。渲染后没有任何可见输出的片段可在 Live 经设置以只读的淡色源码提示（源码淡显）。

### Live 的状态与选区

| 触发 | 显示与选区 |
|---|---|
| 光标及全部选区在片段外 | 渲染 HTML |
| 悬停块级渲染区 | 显示边框和右上角编辑按钮 |
| 点击编辑按钮 | 源码显形，选中该片段完整源码 |
| 普通点击行内 HTML 渲染内容 | 源码显形，选中该片段完整源码（行内不在保护范围） |
| 点击块级或配对容器的渲染内容 | 受渲染区点击保护：不显形，选区不变；渲染内容承载原生交互 |
| 在块级渲染内容内部拖选、双击选词 | 选中渲染文字，不显形；Ctrl+C 同时复制纯文本与 HTML |
| 点击淡显的只读源码 | 源码显形，选中该片段完整源码（与编辑按钮同源） |
| 键盘光标进入范围 | 源码显形，保持原落点 |
| 非空选区与范围相交 | 源码显形，原选区方向、端点和其他选区不变 |
| 光标与全部选区完全离开 | 恢复渲染 |
| 纯 `<style>` 块 | 源码常显、直接编辑，不增加占位 |
| 跨空行的原生容器 | 渲染内容受渲染区点击保护，交互同上；进入源码用编辑按钮或键盘移入；嵌入卡内仍操作被引用笔记。阅读模式点击 `summary` 展开或收起。 |
| 渲染后没有任何可见输出的片段（设置「HTML 源码淡显」开启） | 渲染结果原位显示只读的淡色源码；光标移入或点击淡显源码即源码显形 |
| 空行分隔的 div 外壳 | Live 仅在光标、选区或查找命中相应标签时显示该标签；中间内容可直接编辑。Reading 不显示这对标签，对齐随独立内容块挂载。 |

相交判定复用既有 `selectionTouchesRange` 语义：折叠光标包含边界，非空选区按区间相交；不要求完整包含。点击显形对命中片段执行，不扩到整篇或无关片段；混排行内 HTML 不隐藏前后正文。多选区按既有编辑器规则处理，不能为了单片段显形把其他范围一起坍缩。

行内 HTML 内部的普通点击仍优先进入源码，包含其链接、控件与媒体命中区。块级与配对容器的渲染内容自 2026-12-03 起受**渲染区点击保护**（见「后续票落档」对应节）：普通点击、带修饰键点击与内部拖选都不触发显形，渲染内容承载原生交互，进入源码只经编辑按钮与键盘光标移入；其中的链接点击走 Live 正文链接的同一跳转约定。保护范围内的例外只有右上角编辑按钮、源码淡显的只读副本与嵌入卡内部，不得再悄悄增加其他例外。iframe 不再需要外层命中层（其唯一用途「单击帧即显形」已随保护作废），跨域帧仍不得冒充可直接监听的子 DOM。Reading 承载受支持的原生交互。

现有查找定位、锚点导航、标题折叠展开与选区恢复必须能抵达 HTML 源码范围；接入既有目标定位和显形机制，不以 DOM 内独立编辑器替代宿主文本编辑。输入法组合期不得因装饰更新丢失未提交输入。

在块级 HTML 源码中组合输入时，原生光标可能先回退到标签前的缩进。块级 HTML 保留组合起点触及的源码直到定稿，不在这段时间把多行源码替换成渲染内容。定稿后仍按上表切换，选择器与内容容器不变。

### CSS 原意与作用域

- `style` 属性保留元素级样式语义；`class` 可消费现有 CSS 片段与本篇 `<style>`。CSS 片段的启停、排序、作用范围和历史契约不因本功能改写。
- 跨空行容器内生成的 Markdown 标题沿用同模式的标题级别、字号和字重，代码围栏沿用编辑器代码字体；作者直接写的 HTML 标签仍按其原生样式和显式声明显示。
- `<style>` 按全文源码顺序收集，按源文更新；渲染区离屏、DOM 卸载、片段源码显形都不移除规则。释放视图时回收该视图规则及相关资源，避免残留。
- 规则可匹配本篇原生 HTML 与 Markdown 的渲染 DOM；不匹配工具栏、源码编辑层或嵌入的其他文档。父 A、引用 B、递归引用 C 分别遵守自己的文档范围，同一 B 的多个实例不能污染彼此的容器或其他文档。
- CSS 按两种模式各自真实 DOM 匹配。不得将 `h1`、`p`、`table` 等选择器翻译成 CM6 内部类；不为等效匹配大改 Live DOM。例如 `h1 { color:red }` 能匹配 Reading 的原生标题，而 Live Markdown 标题是否命中取决于其真实 DOM；相同原生 `<h1>` 片段应使用同一内容规则。
- 隔离机制不得借机改变选择器本来的含义。先验证层叠顺序、特异性、继承、自定义属性及嵌套引用，再确定装载方案。仅追加容器前缀、仅屏蔽某几个类名不自动构成隔离证据。
- CSS 的 `@media`、`@supports`、动画、字体、`url()`、依赖导入等纳入逐类核对。远程引用遵循已有 HTTPS、CSP 和浏览器限制；文档相对路径以样式所属 Markdown 为基准，不误用主文档或全局 CSS 片段目录。不能以正则替换 CSS 文本代替语法处理。
- 样式失配与装载失败分开：选择器没有匹配实际 DOM 是正常 CSS 结果，不提示错误，也不自动改写；资源请求确实失败时按真实原因呈现。

#### 文档样式实施落档（T04/#569）

- **决策点 1（`:root`/`body`/`html`）定案：维持改写后失活**。逐块标记改写下这三类选择器永不命中（标记块不是根/文档元素的祖先）——最忠实于「不翻译选择器语义」；Obsidian 式「文档根」映射（把 `:root` 受控翻译到标记块）留待用户反馈驱动，须在规格层另行登记后才可实施。
- **决策点 2（与 CSS 片段先后序）定案：文档样式后置**。产物挂 head 末尾（片段链之后）——同特异性时文档胜（就近直觉：文档特定覆盖全局配置）；实测与探针一致。片段的启停、排序与历史契约不因本功能改写。
- **模式差异（U10 口径）**：同一规则在 Reading 直中 Markdown 语义标签（`h1{}` 命中真实 `h1` 元素）；Live 的 Markdown 是 CM6 的 `div/span` 行结构，标签选择器**不命中** Markdown 部分（`h1{}` 不命中标题行）——这是按实际 DOM 匹配（Q4=B）的既定差异，不是缺陷；原生 HTML 片段两模式同一规则命中（widget 渲染根挂标记）。类/属性选择器命中任何携带该类/属性的实际 DOM。
- **at-rule 矩阵去向**：`@media`/`@supports`/`@layer`/`@container`/`@scope` 递归改写内层（组块头原样保留）；`@keyframes`/`@font-face`/`@property`/`@import` 原样保留（文档级名字空间——嵌套场景同名冲突属既有 CSS 语义；`@import` 位置规则按 CSS 原生行为，多块拼接产物中非首位的 `@import` 失效）；CSS 嵌套 `&` 递归代换（含多层与组块内嵌套）。未知 at-rule 若由 CSSOM 暴露子规则，则同样递归隔离；只有无子规则的形态才原样保留。此策略修正原“未知规则全部原样保留”会让 `@scope (body)` 内选择器影响工具栏的问题，文档范围的隔离要求不变。`url()`/`@import` 的**来源文档解析基准**与字体资源装载归 T05。
- **收集口径**：全文源码顺序收集（块级与行内出现的 style 标签源文；含容器内降级块的样式——降级是呈现边界，与「纯 style 块 Live 常显且生效」同语义）；代码（围栏/缩进/行内）、HTML 注释、frontmatter 内的字面 `<style>` 不收集。配对词法为 HTML raw text 语义（首个 `</style` 闭合，与浏览器一致）。

#### 资源文档归属实施落档（T05/#570）

- **语法事实源**在 `src/shared/htmlResource.ts`（纯逻辑两端共用）：srcset 按 HTML 规范算法（URL 是连续非空白串——**可含中位逗号**，仅末位逗号截断；描述符须匹配 `整数w`/`浮点x`，不合法候选整体跳过——浏览器同判）；CSS url()/@import 走词法扫描（跳过注释与字符串字面量，`content: "url(x)"` 不算；url() 产支持裸/单双引号与内部空白容错；@import 的字符串形态同产 token）；「需按文档基准解析」判定——真 scheme（http/https/data 直连或自足，file/javascript 等保持原文按原生语义失败，资源层不越权）为否，单字母与含点 "scheme"（`a:b.md`）是文件名形态走宿主（linkTarget 同口径）。
- **装配咽喉**（净化产物 → DOM 的后置管线，四条路径共用 `htmlResourceMount.ts` 一份）：Reading 块挂载钩（A 面板管理器身份）、嵌入 RefContentMount（B/C 的 `sourceDocUri` 身份）、Live 块级/行内 widget（`liveImagesOfView` 按视图身份 + `liveHtmlResourceSource` facet 携带嵌入 fsPath）。**img 绑定所属视图的 ImageResourceManager**（src 剥离等宿主解析的既有 #10 语义；srcset 在场时管理器绑定首个候选——浏览器从 srcset 选用时 src 仅回退；Live 形态槽位开 sweep 兜底）；**srcset 先剥离**（防解析完成前浏览器选用 webview origin 下的坏相对候选）原文记忆于 `data-vsidian-srcset`，逐候选解析后按描述符重组回写（失败候选保持原 URL——不编造地址）；**媒体 source/src 与 poster** 保留原属性、成功解析后改写为绝对地址（媒体装载/交互语义归 T06）；**a[href] 一律不改写**——导航归 Reading 点击委托与宿主 linkTarget 分类（单一权威），Live widget 内容的 `<a>` 点击统一 preventDefault（普通点击仍优先源码显形，任何情形不意外跳转）。
- **请求通道为独立消息种** `htmlResource.request`/`htmlResource.result`：webview 侧 reqId 路由空间按消息种隔离——既有 `image.result` 由多个 ImageResourceManager 按「pending + reqId 首个命中」认领，并入同空间会引入跨实例误配对（本票不扩大既有隐患面）。宿主侧完全复用 resolveImage 端口（classifyImageTarget 白名单 + asWebviewUri，路径规则不建第二份）与 sourceDocUri 来源守卫（hover/嵌入目标比对，不信任前端任意 URI）；成功登记失效反查（文件变化 → image.invalidate 广播 → webview hub 重取新代次 URI）。**不扩 localResourceRoots、不动 CSP、不开脚本/宿主桥**。
- **文档样式资源管线**（docStyleLoader 注册表）：产物改写消费按 docScope 共享的解析映射（同一 B 多实例共享）；失败登记不重试（风暴防护），image.invalidate 与手动刷新同口径清映射重取（删除语义下旧地址立即失效回退原文）；release 退订在途——迟到结果按无条目丢弃。**jsdom 边界**：其 CSSOM 丢 @font-face 的 src 描述符（Chromium 保留）——font-face url 改写语法在 shared 层直测，全链字体绘制断言在 browser/真宿主层。
- **移交 T06-T08 的底座**：媒体 `src`/`srcset`/`poster` 的解析改写就位（T06 接装载与交互——注意 CSP 无 media-src 指令、default-src 'none' 拦截媒体装载，接线时需逐项理由）；iframe/SVG 资源属性按同一矩阵扩展（T07/T08——`htmlResourceMount` 的属性矩阵与 `needsDocumentBaseResolution` 判定是唯一定义点）。

#### 表单 details 与音视频实施落档（T06/#571）

- **净化白名单现状（不新增配置）**：DOMPurify 默认白名单已放行全表单族（form/label/input/select/optgroup/option/textarea/button/fieldset/legend/datalist/output/progress/meter）与媒体族（audio/video/source/track，含 controls/autoplay/loop/muted/preload/poster/playsinline/width/height 与 track 的 kind/srclang/label/default）——单元矩阵钉住防后续配置收紧时静默丢族。**默认剥离并钉住**的属性：`formaction`（button/input 的导航覆写——无表单后端时不留可导航面）、`autofocus`（防挂载抢焦点）；`on*`/script/`javascript:` 媒体地址恒拒（负向矩阵）。
- **媒体装载语义（T05「保留原属性」收紧为剥离-回写）**：相对 `src`/`poster`/`source[src]` 解析前剥离（原文记忆 `data-vsidian-media-src/-poster`），成功回写绝对地址、失败恢复原文（T05 失败语义不变——最终 DOM 与源文一致）。理由：CSP 放行媒体装载后，保留原文会先向 webview origin 发坏相对请求再被改写覆盖（img/srcset 同纪律）。
- **CSP `media-src ${cspSource} https:` 逐项理由**：cspSource = 本地媒体经 T05 归属解析的 asWebviewUri 产物（既有授权路径，不新增根）；https: = 远端直连媒体保持原文由浏览器装载（与 img/style/font 的远端面同口径）；不放行 http:（混合内容红线）/data:/blob:（无已知需求不预防性放行）。track 字幕同受 media-src 管辖。真宿主实证：本地 WAV 经归属解析装载 readyState≥2（无 media-src 时 default-src 'none' 全拦截——集成用例即 CSP 生效证据）。
- **Reading 语义**：表单输入/选择/勾选、details 展开为浏览器原生交互（容器点击委托只拦任务 checkbox 与 `<a>`，不吞控件）；**表单提交一律 preventDefault**（document 捕获相位单一守卫 `installHtmlSubmitGuard`，装配在生产控制器 mount——Reading 块/嵌入卡/悬停浮层/Live widget 内容同一防线；webview 是编辑器本体，提交即整页导航且无后端）。临时状态（输入值/勾选/展开/播放进度）不写回 Markdown、不产生编辑事务与撤销历史（browser 断言 edit.* 计数零变化）。
- **Live 语义**：~~普通点击命中控件（select/checkbox/summary/媒体命中区）一律源码显形并全选该片段完整源码——无控件类型例外~~（2026-12-03 改判：块级与配对容器内的控件点击改为承载原生交互，见「后续票落档」的「源码淡显与渲染区点击保护」节；行内 HTML 仍点击显形并全选）。表单提交在 Live widget 内容同样被 document 守卫拦截。
- **生命周期**：块卸载/视图释放（binding.dispose）与 Live widget 退场（WidgetType.destroy + sweep 兜底）→ 媒体 **pause + src 剥除（含 source 子元素）+ load() 复位**（DOM 移除不自动暂停——Chromium 语义；图片槽位 src 清空同纪律）；模式切换（reading↔live 双向）→ 隐藏容器/widget 媒体**只暂停不释放**（块仍挂载，回切不重置装载）。迟到解析结果由 T05 disposed 守卫丢弃。
- **媒体能力矩阵（如实记录，未验证不声称）**：本地文件经归属解析（WAV 实测 Chromium 解码推进 currentTime）；远端 https 直连按浏览器原生管线（未在本票实证，沿用 img 的 https 面语义）；**muted autoplay**：Electron webview（VSCode 1.82.3 真宿主）允许——集成实测 mediaPlaying=1；无手势 unmuted autoplay 未测（Playwright Chromium 默认策略与 Electron 不同，人工清单列真机核对项）；编码支持 = 运行时 Chromium 原生解码面（不转码、不承诺格式，错误码如实呈现 mediaError）。
- **样式**：video 三面（Live 块级/行内宿主 + Reading 内容块）`max-width:100%` 列宽钳制（样式契约 `html-native-media` 条目；audio 控件条无溢出不加规则）。i18n/键位零新增（无新用户文案与可绑定操作）。

| 元素/属性 | Reading 行为 | Live 显形行为 | 生命周期 |
|---|---|---|---|
| details/summary（open 属性放行） | 原生展开/收起（临时态不写回） | 块级：点击展开/收起，不显形（2026-12-03 起）；行内：点击命中区 = 完整源码选区 | 随块卸载回收 |
| form + input/select/textarea/button | 原生输入/选择/勾选；提交 preventDefault（无导航） | 块级：原生输入/选择/勾选，不显形（2026-12-03 起）；行内：点击 = 完整源码选区，控件不获焦点 | 随块卸载回收（值不持久） |
| formaction/autofocus | 净化层剥离（不可用） | 同左 | — |
| audio/video（controls/autoplay 等） | 原生播放/暂停；muted autoplay 宿主实测可播 | 渲染呈现；块级点击走原生控件，不显形（2026-12-03 起）；widget 退场即释放 | 卸载/释放断流；模式切换暂停 |
| source/track | 随宿主媒体装载（media-src 管辖） | 同左 | 随宿主媒体释放 |

#### iframe 子文档装载隔离实施落档（T07/#572）

- **sandbox 矩阵（净化层系统强制，作者值恒被覆盖）**：`src=https://` 远端帧 = 仅 `allow-scripts` + `referrerpolicy=no-referrer`（#343 webPage 先例——站点渲染所需最小能力；无 allow-same-origin → 不透明源零 cookie/存储、不可达父窗口与 acquireVsCodeApi，无 allow-top-navigation/forms/popups/modals/downloads）；**其余全部形态（srcdoc / 相对路径→本地解析 / 明文 http / 无 src）= 零 token**——笔记本体与 vault 文件同属笔记可控内容，结构性禁脚本（明文 http 帧在生产另被 CSP frame-src 拦截装载）。**src 与 srcdoc 组合形态：srcdoc 在场优先 = 零 token**——浏览器按 HTML 规范以 srcdoc 渲染、忽略 src，帧实际内容是笔记可控的 srcdoc（递归净化产物）；sandbox 分派依据不得取 src，否则组合形态借 https src 为笔记内容换来 allow-scripts。`allow`/`allowfullscreen`/`allowpaymentrequest` 一律剥除（子文档零本地权限）。**与笔记本体脚本禁执行的区别建模**：笔记可控内容（正文 HTML、srcdoc、vault 文件）零脚本；仅第三方远端 https 站点在沙箱内运行其自有脚本（非笔记本体，与悬停 webPage 同信任口径）。
- **srcdoc 许可面结论**：T01 探针实证 srcdoc 不被 `frame-src https:` 约束（帧 URL=about:srcdoc）——本票维持该实测为安全设计输入，srcdoc 的许可以 sandbox 零 token + 净化层递归净化兜底（生产 CSP 的继承拦截〔about:srcdoc 继承父 CSP、script-src nonce 门控〕是额外一层，设计不以 CSP 为前提）。**实现要点**：srcdoc 属性值不过 DOMPurify 标签层（按字符串处理），且 SAFE_FOR_XML 防护（默认开）会把含 `</style>`/`</script>` 等闭合标签的属性值**整体移除**（mXSS 防护，探针二分定位）——`beforeSanitizeAttributes` 先捕获原文、`afterSanitizeAttributes` 递归净化后回写；嵌套 iframe FORBID（`srcdoc<iframe srcdoc=…>` 递归装载攻击面封死，嵌套帧无既有需求）；帧内 `<style>` 保留（帧文档作用域，不出帧；顶层 head 类元素经容器包裹走片段解析防丢——全文档解析会把顶层 style 移入 head 随 body 序列化丢出产物）。srcdoc 帧内**脚本永不执行**（sandbox 结构性禁止，browser 层以「ran 类未加」负向钉住）。
- **CSP 变更（唯一变更：`frame-src` 由 `https:` 改 `${cspSource} https:`）**：本地可控页面（工作区 .html）经 T05 资源归属解析产出的 asWebviewUri 地址在 cspSource 资源域——与 img-src/font-src 消费**同一信任面**（vault 文件，localResourceRoots 已界定），不加此源则本地页帧被 CSP 拦截（处理矩阵「本地可控页面」不可达）。安全面不扩大：帧 sandbox 由净化层强制为零 token（帧内脚本面不因本源表达式扩大）；明文 `http:` 仍不放行；`default-src 'none'`/script-src/connect-src 零变化。词法钉住在 `test/unit/editorCsp.test.ts`（收紧即红）。
- **处理矩阵（五类，证据分层）**：① 本地可控页面——相对 src 经 `htmlResourceMount` 的 `iframe[src]` 条目按来源文档解析改写（srcdoc 在场跳过：内容非资源引用且浏览器按规范忽略 src）；browser 层 CDP 帧读取证内容可见，真宿主证 src 已改写为资源域地址且改写后导航无拒绝日志。**已知边界**：改写落地前浏览器的首跳（相对地址按 webview origin 解析）必然被拒（ERR_ACCESS_DENIED）——与 img 的「先剥离防坏相对候选」不同，iframe 保持原文等改写（媒体管线同语义），首跳是一次无可见影响的失败导航（错误页即空白）。② HTTPS 可用页面——CSP 放行 + browser 层内容可见 + 帧内脚本运行（allow-scripts）与父窗口访问被结构性拒绝（SecurityError 报告读回）+ 顶层导航不发生；真宿主以受控服务器网络层差分证导航被许可（自签证书校验失败在 socket 到达之后，#343 既知边界）。③ srcdoc——内容可见（净化产物）、脚本零执行、帧内样式生效且父 docStyle 不入帧（帧内无 docScope 标记，b2 改写选择器天然不命中——browser 层双向证据）。④ 明确拒绝嵌入（X-Frame-Options/frame-ancestors）——请求真实到达服务器、帧内容不可见（空白帧 = 真实状态）；拒绝的具体站点策略**不可观察，不编造**。⑤ 无效地址——解析失败保持原文（不编造地址），浏览器按原生语义失败呈现空白帧。**一律不以 load 事件或 iframe DOM 存在替代内容可见证据**（内容可见证据只在 browser 层经 CDP 帧读取）。
- **外层命中机制（Live 源码显形）**（2026-12-03 起随渲染区点击保护作废于块级宿主：块级不再装配 shield、帧内交互与 Reading 一致；行内帧仍装配。下文为 T07 落地时的历史记录）：沙箱/跨域子文档是独立 document，帧内指针事件不冒泡到父文档——CM6 的 mousedown 拦截器无从命中，无法兑现「单击 iframe 可视区域 → 选中完整源码」。落地为**结构载体**：`prepareHtmlWidgetContent`（块级与行内 widget 共用）把每个 iframe 包进 `.vsidian-live-html-frame`（定位上下文；行内宿主内 inline-block 不断行）+ 后置 `.vsidian-live-html-frame-shield`（absolute + inset:0 + z-index:1 透明压顶），指针事件落在父文档元素上、冒泡到既有拦截器（与内容点击同一执行体——不建第二套命中逻辑）。跨域 iframe **不冒充可直接监听的子 DOM**（规格红线）。Reading 侧不接管（U13：承载受支持的原生交互——browser 层帧内按钮真实可点、零父文档写回）。
- **隔离与生命周期**：本篇 CSS（docStyle 产物）不入 iframe、iframe 内样式不出帧（③ 的双向证据）；`data-vsidian-iframe` 系统标记在属性过滤**之后**写入（源文同名属性已被剥离，不可伪造）——第二道闸 `sanitizeReadingDom` 按标记 + sandbox 在场豁免，未标记 iframe 维持移除（防御纵深语义不变，独立负向钉住）。宿主桥隔离：恶意子页 postMessage 注入不被消息桥消费（真宿主用例复用 #343 证据口径）。释放：帧 DOM 移除即中止在途装载（webPage 先例），资源订阅随 binding 退订迟到不回写（T05 既有），换文档后零残留帧（browser/真宿主双向）。

#### SVG/MathML 与混合命名空间实施落档（T08/#573）

- **净化配置面**（`htmlSanitize.ts` 单一定义点，证据 `out/test/t08-purify-probe*.log`——jsdom 实测 DOMPurify 3.4.16）：默认白名单**不含** foreignObject/use/animate/animateMotion/animateTransform/set/mpath（整元素移除——浏览器可用语义被粗暴全删），`ADD_TAGS` 放行；foreignObject 内 HTML 节点被 `_checkValidNamespace` 判非法移除（HTML_INTEGRATION_POINTS 默认仅 annotation-xml），配置补 `foreignobject` 键——**必须小写**（检查按 tagName 小写比对而配置不做 case 转换）且**必须对象形态**（`_resolveObjectOption` 只认 object，数组静默回落默认）。命名空间内负向全拦（jsdom 单测 + browser 双证据）：svg script/on*/危险协议 use data:/javascript:、动画 attributeName 指向 href 族（含大小写与带前缀形态）与 on* 的劫持向量（hook 整体移除 + DOMPurify 内置属性级防线双保险）、foreignObject 内 HTML 走同一管线（script/iframe/事件/伪造 data-vsidian-* 全拒）、image 的 data:text/html 拒（data:image/* 保留）、maction actiontype 拒。**已知边界**：SANITIZE_DOM（默认开）剥与 document 命名属性撞名的 id（如 id="title"——DOM clobbering 防护，DOMPurify 既定行为）；外部 use 引用（http/data）净化层保持属性、浏览器原生失败（Chromium 已禁外部 use 文档引用——如实呈现）；SMIL 动画的 `begin="id.event"` 同步引用不做 id 前缀协同（跨实例动画同步串扰为已知边界，几何/变换动画不受影响）。
- **ID 文档作用域**（纯逻辑 `src/shared/htmlFragment.ts` + 装配咽喉 `htmlResourceMount.applyHtmlIdScope`——经 `prepareHtmlResources` 的 deps.docScope 单点接线，四条装配路径〔Reading A 零改写缺省 / RefContentMount B/C / Live 块级与行内 widget 从 docScope facet 透传〕共享一份）：HTML/SVG 的内部 ID 在同一 webview document 全局解析——B 的渲染产物挂在 A 的 DOM 里会串目标。**B 单侧前缀化**：产物内全部 id 与片段引用统一加 `vs<scope>--` 前缀（scope 键清洗为 CSS ident 安全字符）；引用改写**按属性语法分派**（2026-10-17 评审修复）：`href`/`xlink:href` 是 URI 值语法——整值 `#frag` 前缀化；style 与 SVG paint 属性（fill/stroke/clip/mask/marker/filter）是 CSS 值语法——只改 `url(#id)` 产（裸与单双引号三形态、引号保形，词法复用 T05 `scanCssUrls`），整值 `#rrggbb` 是颜色零动作；主文档（'doc'/缺省）零改写——A 内多块 id 冲突是作者自己的 HTML 原生语义。**未命中目标也加前缀**（B 域引用一律限定 B 域——不外溢成 A 的锚跳目标，「不伪造宿主锚点」）。**CSS 侧协同**（`docStyle.ts` 改写器同前缀代换，缺一即失配）：`scopeDocStyleSelector` 对非主文 scope 的 `#id` 选择器项加前缀（跳过属性选择器字符串与 CSS 转义 id——后者保持原文降级）；规则声明的 `url(#id)` 经 `scopeCssFragmentRefs` 同前缀（词法复用 T05 `scanCssUrls`——字符串/注释/资源 url() 不动）。已知边界：同一 B 的多实例共享 scope 键 → DOM 内重复前缀 id（同源内容呈现等效，url() 解析到首个实例——记录为边界）；`a[name]` 老锚点语法不改写。
- **SVG 资源条目**（`htmlResourceMount` 的 mediaTargets 式清单加四条）：`image[href]`/`image[xlink\:href]`/`use[href]`/`use[xlink\:href]`（转义冒号属性选择器按 qualified name 命中 namespaced 属性——jsdom/浏览器实测一致）；`#` 片段归 ID 管线不订阅；相对路径沿 T05 订阅管线（B 身份 sourceDocUri）；成功改写 xlink 用 setAttributeNS 保命名空间（防序列化双属性）；失败保持原文。`a[href="#frag"]` 在 B 域经 ID 管线前缀化（a[href] 外部导航不改写的 T05 口径不变——例外仅文档内锚点归属）。
- **SVG 内嵌 `<style>`**：不另建通道——T04 收集器按全文源文扫 `<style\b`，SVG 块内的 style 同被收集装载（文档级语义、docScope 隔离），DOM 净化层 FORBID 全命名空间维持双通道口径；CSS 类/标签选择器命中 SVG 命名空间元素按实际 DOM 匹配天然生效（browser 断言 `.cls` fill 计算色）。
- **能力矩阵**（实测记录）：基本几何/文字/渐变引用（linearGradient+stop+url()/滤镜（feGaussianBlur 等）/clipPath/use 同文档引用/SMIL 几何与变换动画（attributeName=几何目标）/foreignObject 内 HTML（含内联样式与 img 资源属性）/MathML 结构（mrow/msup/mfrac/msqrt/mi/mo/mn）与属性（mathvariant/lspace/displaystyle）——**本机浏览器（Playwright Chromium）与真宿主 1.82.3（Electron 25/Chromium 114）双环境实测可用**（SVG 与 MathML 绘制断言均落在 rect 面积——`test/integration` 用例 #573 与 browser 套件 `svgMathml-573`）；**限制**：外部 use 文档引用（Chromium 禁用——属性保持、原生失败）、动画同步 `begin="id.event"` 跨实例引用不协同、SANITIZE_DOM 撞名 id 剥除、MathML `maction` 交互语义（Chromium 114 未实现，actiontype 净化层拒）。
- **登记**：paint 探针 `paint.html.svgMath`（protocol PaintProbe 类型同步）；style-contract 公开契约面零变化（不改类名/变量/DOM 关系承诺——ID 前缀化作用于文档内容非契约入口，`check:stylecontract` 验证）；i18n/键位/ui-patterns 零新增（无新用户文案、无新操作、无新自绘 UI）。

### 资源与原生交互

- 原生 HTML 输入先经过专用内容净化边界，再与系统生成的渲染内容装配。不能把系统依赖的内部 `data-*`、命令标记或桥接元素准入权交给源文 HTML，也不能在全局净化时误删系统自己生成的锚点。
- HTML 链接、图片和 CSS 引用复用来源文档身份、URI 解析与既有资源权限；嵌入 B 中的相对资源属于 B。HTML 中的不同 URL 属性须按真实语法处理，包括 `srcset`、媒体 `source`、SVG 引用及 CSS URL，不能统一当作单个 `src` 字符串。
- 不允许因为新增 HTML 而自动扩大 `localResourceRoots`、脚本权限或宿主桥能力。现有短名／绝对路径规则、UNC 与 file URL 的边界仍按对应规格维护；需要改变时另报理由。
- Reading 中的表单或控件状态属于视图临时状态，不自动持久到 Markdown，不成为新的宿主写回入口。提交、导航和子框架行为需在处理矩阵中说明，未经验证不得声称可访问外部服务；不承诺提供表单后端。
- SVG、MathML 及混合命名空间内容经过对应净化和资源处理，不能套用仅 HTML 元素的检查就宣布安全。SVG 中的嵌套 HTML、链接和引用资源属于本批。
- 远端 iframe 被站点策略拒绝、媒体格式不受运行时支持、资源没有权限时如实处理；不能以 `load` 事件或 iframe DOM 存在替代内容可见证据。无法判断原因时说明未核实，不编造具体站点原因，不绕过站点限制。

## 工程接缝与变更边界

| 接缝 | 实施职责 |
|---|---|
| `src/shared/markdownDoc.ts` 与现有 Markdown 语法树 | 校准 HTML 源码边界；保留既有标记与代码上下文语义 |
| `src/webview/readingMarkdown.ts`、`readingBlocks.ts`、`readingView.ts` | 接通原生 HTML 分块、渲染与来源身份；将当前 HTML 禁用边界替换为可验证的内容净化边界 |
| `liveInstance.ts`、`liveDecorations.ts`，既有公式／图形替换机制 | 接入当前编辑实例的片段装饰、选区显形与视口生命周期，不建立第二份文档或撤销栈 |
| 现有引用内容实例、目标编辑端口与资源链 | 保留来源 B 的编辑、资源与释放归属；递归视图遵守同样文档规则 |
| `snippetLoader.ts`、`src/host/editorCsp.ts` 及资源服务 | 保留既有片段能力；文档内样式独立持有生命周期；按探针最小接线必要资源能力 |
| `styleContract.ts`、公开别名桥、ui-patterns 与 locales | 登记新增呈现入口和双语文案；保留历史入口、悬停提示和 UI 形态契约 |
| `keybindings.ts` 与既有目标解析 | 提供可绑定的“编辑当前 HTML 源码”操作，默认未绑定、仅 Live 正文；命中当前片段后与按钮同源，不抢源码模式或设置页 |

上述表用于明确消费既有能力的责任，不冻结未验证的新文件名、签名或包选择。解析与净化的共享规则只维护一份，避免 Reading、Live、引用三条路径复制策略。

### 先做技术探针

第一张票验证最难逆转的文档样式隔离方案。必须使用实际最低支持宿主 1.82.3，并覆盖本机浏览器；不能从 esbuild 的 `chrome118` 编译目标推断宿主支持新 CSS 能力。

探针至少覆盖正文／源码层分离、工具栏排除、父子引用相互隔离、继承与 CSS 变量、原生选择器匹配、全文规则顺序、虚拟化及历史片段。记录失败候选与可用路线，不先锁定 Shadow DOM、iframe、`@scope` 或简单选择器前缀方案。与已确认目标不能兼得时，报告证据并暂停依赖该结论的实现，不静默缩减范围。

## T09 收口落档：全量覆盖矩阵（#574）

汇总 T02–T08 各票落档为单一收口矩阵，逐项标注去向与证据。**状态分三档**：

- **已验证**：有自动化证据落地。证据层级缩写——u=unit（vitest/jsdom，无布局）、b=browser（Playwright Chromium 生产控制器，真实布局与指针/IME）、i=integration（1.82.3 真宿主，绘制层断言落 `view.state.paint`）。
- **平台限制**：运行时（Chromium/Electron/宿主 CSP/站点策略）拒绝或未实现，已取证并如实呈现，非本扩展缺陷。
- **待验证（人工）**：物理环境依赖（真实 IME 候选窗、扬声器、物理鼠标、肉眼观感），已列入 [manual-verification.md](manual-verification.md) 对应节，代理自动化通过不构成用户验收。

### A. 元素类别矩阵

| 类别 | 去向 | 证据 | 状态 |
|---|---|---|---|
| 文本结构族（div/span/p/h1–h6/br/hr/em/strong/ul/ol/li/blockquote 等白名单全量） | 双模式净化渲染（DOMPurify 默认白名单第一道闸 + sanitizeReadingDom 第二道闸） | u `htmlSanitize.test.ts`（29 例）/ b `liveHtml`/`liveInlineHtml` / i #567 | 已验证 |
| 表格（table/thead/tbody/tr/td/th + colspan/rowspan 合并单元格） | 原生语义渲染（不转 Markdown 表格网格） | b `liveHtml` / i #567 paint.html（合并格 elementFromPoint 命中） | 已验证 |
| 行内 HTML（span/b/br/img 等单标签与成对嵌套） | 原位渲染、最外层成片段、不成型降级源码 | u `htmlInline`/`readingInlineHtml` / b `liveInlineHtml` / i #568 paint.html.inline | 已验证 |
| 链接 `a[href]` | 属性不改写；Live 行内点击源码显形，块级受保护渲染区内点击即跳转（经 `link.activate` 委托，不走 webview 原生导航）；Reading 走既有导航委托 | b `htmlResources` E/F、`htmlGuard742` I（#742 改判后） | 已验证 |
| 图片 `img`（src/srcset）与 `picture>source` | 按所属文档解析改写；srcset 规范算法逐候选 | u `htmlResource`（24 例）/ b `htmlResources` A/B / i #570 | 已验证 |
| 表单族（form/input/select/textarea/button/fieldset 等全族） | Reading 原生交互（临时态零写回）；Live 块级控件点击=原生交互（受保护，2026-12-03 起），行内点击=完整源码选区；提交 document 守卫恒拦 | u `htmlInteract` / b `html-controls-571` / i #571 | 已验证 |
| 媒体（audio/video/source/track） | 归属解析装载（CSP media-src）；生命周期停播链（卸载/退场/模式切换） | b `html-controls-571`（合成 WAV 真实解码）/ i #571（readyState≥2、muted autoplay 推进） | 已验证；远端 https 媒体走浏览器原生管线（沿 img 远端面语义，逐格式不承诺——编码支持=运行时解码面） |
| iframe | T07 五类处理矩阵（本地页/https/srcdoc/站点拒绝/无效地址）；sandbox 系统强制；Live 帧内原生交互（2026-12-03 起块级帧移除 shield） | u `htmlSanitize`（sandbox 矩阵）/ b `htmlIframe572`（CDP 帧读取）/ i #572（CSP 差分+宿主桥隔离） | 已验证；真实站点登录态/各站策略面 → 人工 |
| SVG（几何/文字/渐变/滤镜/clipPath/use/SMIL/foreignObject） | 命名空间净化 + ID 文档作用域 + 资源条目 | u `htmlSvgMathml`（25 例）/ b `svgMathml-573` / i #573 paint.html.svgMath（双环境 rect 面积） | 已验证；外部 use 文档引用 → 平台限制（Chromium 禁用，属性保持原生失败） |
| MathML（mrow/msup/mfrac/msqrt/mi/mo/mn + 属性） | 同上管线 | b `svgMathml-573` / i #573（双环境） | 已验证；`maction` 交互 → 平台限制（Chromium 114 未实现，actiontype 净化层拒） |
| script/事件属性/危险协议（javascript:、data:text/html 等） | 恒拒（含 SVG/MathML/foreignObject/srcdoc 命名空间内负向矩阵） | u 各净化测试 / b 各套件负向场景 | 已验证（负向） |
| 纯 `<style>` 块 | Live 源码常显可直接编辑、Reading 隐藏零占位；内容进全文装载 | b `liveHtml`/`docStyle` / i #569 | 已验证 |
| HTML 注释 | 沿既有规则（Live 淡化、Reading 字符串级剥离）——不随本批重定义 | u `htmlCommentStrip`/`htmlCommentCssContract`（既有） | 已验证（既有） |
| 代码围栏/缩进代码/行内代码中的 HTML | 字面语义不变 | u `htmlBlock`/`htmlInline` 排除集 | 已验证 |
| 畸形边界（未闭合/孤立闭/跨行/容器内降级） | 保守降级为可访问源码，不吞邻接 Markdown | u `htmlBlock`（7 例）/`htmlInline`（9 例）+ b `liveHtml` 边界场景 | 已验证 |
| 明确不可见元素（head 类/style/meta 等） | 按片段语义处理，不新增占位卡片；Live 可经设置「HTML 源码淡显」显示淡色只读源码（2026-12-03 起） | u `htmlSanitize`（容器包裹防丢） | 已验证 |

### B. 关键属性与命名空间矩阵

| 项 | 去向 | 证据 | 状态 |
|---|---|---|---|
| `style` 属性 | 元素级样式保留生效 | b `liveInlineHtml`（颜色计算值）/ `htmlCross574` 场景 4（悬停浮层内） | 已验证 |
| `class` 属性 | 可消费 CSS 片段与本篇 `<style>` | b `docStyle` / `svgMathml-573`（`.cls` fill） | 已验证 |
| 源文 `data-vsidian-*` | 净化剥离（系统标记不可伪造；系统标记在过滤后写入） | u `htmlSanitize` / i #567 | 已验证（负向） |
| `formaction`/`autofocus` | 净化层剥离钉住 | u `htmlInteract` | 已验证 |
| iframe `sandbox`/`allow`/`allowfullscreen`/`allowpaymentrequest` | 系统强制覆盖作者值；权限面零授予 | u `htmlSanitize` / b `htmlIframe572` | 已验证 |
| iframe `srcdoc` | 属性值递归净化（SAFE_FOR_XML 闭合标签二分坑绕过）；嵌套帧 FORBID | u `htmlSanitize` / b `htmlIframe572`（帧内脚本零执行） | 已验证 |
| SMIL `attributeName`（href 族/on*） | hook 整体移除（动画目标劫持向量） | u `htmlSvgMathml` | 已验证（负向） |
| `xlink:href`（旧形态） | setAttributeNS 保命名空间改写 | u `htmlResourceMount` / b `svgMathml-573` | 已验证 |
| 文档内部 ID（B/C 渲染产物） | `vs<scope>--` 前缀化（id/`url(#id)`/`href="#frag"` + CSS 侧同前缀协同）；主文档零改写 | u `htmlFragment`（18 例）/`htmlIdScope`（15 例） / b `svgMathml-573` | 已验证；同 B 多实例重复前缀 id（url() 解析首实例）为已记录边界 |
| SANITIZE_DOM 撞名 id（如 id="title"） | DOMPurify 既定剥除行为 | u `htmlSvgMathml` | 平台限制（DOMPurify 防护语义） |

### C. 资源能力矩阵

| 通道 | 去向 | 证据 | 状态 |
|---|---|---|---|
| img `src`/`srcset` | 剥离-解析-回写（srcset 逐候选重组，失败候选保原文） | b `htmlResources` A/B / i #570（A/B 串源负向） | 已验证 |
| 媒体 `src`/`poster`/`source[src]` | 剥离-回写-失败恢复原文 | u `htmlResourceMount` / b `html-controls-571` | 已验证 |
| CSS `url()`/`@import`/`@font-face` src | 词法扫描改写（跳过注释/字符串），按样式所属 Markdown 解析 | u `htmlResource`/`docStyleResources` / b `htmlResources` C（背景绘制+字体装载） | 已验证（jsdom CSSOM 丢 @font-face src 描述符——全链字体断言在 b/i 层） |
| SVG `image/use` href（两形态） | 沿媒体同款管线订阅改写；`#` 片段归 ID 管线 | u `htmlResourceMount` / b `svgMathml-573` | 已验证；外部 use 文档引用 → 平台限制 |
| iframe `src` | 本地相对路径按来源文档解析改写（srcdoc 在场跳过） | b `htmlIframe572`（CDP 帧内容可见）/ i #572（地址已改写+导航无拒绝） | 已验证；改写落地前首跳相对地址有一次无可见影响失败导航（记录的既有语义） |
| `a[href]` | 一律不改写（导航归点击委托/宿主分类） | b `htmlResources` F | 已验证 |
| 请求通道 | 独立消息种 `htmlResource.request`（reqId 与 image.result 隔离）+ 失效重取 + 释放迟到丢弃 | u `docStyleResources` / b `htmlResources` G/H / i #570（覆写失效刷新） | 已验证 |
| 资源根/CSP | `localResourceRoots` 零扩；CSP 增量仅 `media-src ${cspSource} https:`（T06）与 `frame-src` 增 `${cspSource}`（T07），词法钉住 | u `editorCsp.test` | 已验证（词法契约） |

### D. CSS 能力矩阵（文档内 `<style>`）

| 能力 | 去向 | 证据 | 状态 |
|---|---|---|---|
| 选择器形态（标签/类/属性/伪类/伪元素/`#id`） | b2 路线逐块标记改写（`:where()` 零特异性），按实际 DOM 匹配不翻译语义 | u `docStyle`（42 例）/ b `docStyle` / i #569（Reading 标签直中+工具栏排除） | 已验证 |
| `:root`/`body`/`html` | 改写后失活（既定口径，文档化） | u `docStyle` | 已验证（按失活语义） |
| at-rule：`@media`/`@supports`/`@layer`/`@container` | 递归改写内层 | u `docStyle` / i #569 | 已验证 |
| `@keyframes`/`@font-face`/`@property`/`@import` | 原样保留（文档级名字空间；`@import` 非首位失效属 CSS 原生位置规则） | u `docStyle` | 已验证 |
| CSS 嵌套 `&` | 递归代换（多层/组块内） | u `docStyle` | 已验证 |
| 自定义属性定义与继承 | 原意生效 | b `docStyle` | 已验证 |
| 层叠与片段先后序 | 文档样式后置于 CSS 片段链（同特异性文档胜）；片段启停/排序/历史契约不改写 | b `docStyle`（snippetLinkAfter + 特异性共存） | 已验证 |
| 作用域隔离 | 主/子/孙（A/B/C）各自 docScope；源码层与工具栏排除；同 B 多实例共享产物互不污染；释放回收无残留 | b `docStyle`（B 卡/C 孙卡/多实例） / i #569（删除回收）/ i #570（释放回收） | 已验证 |
| 模式差异（U10 口径） | 标签选择器 Reading 直中 Markdown 语义标签、Live 不命中 CM6 行结构——按实际 DOM 匹配的既定差异 | i #569 + 规格「文档样式实施落档」 | 已验证（文档化差异，非缺陷） |
| 样式存续 | 不因离屏/虚拟化卸载/源码显形失效；Live 编辑/撤销/重做/外部更新实时同步 | b `docStyle`（撤销重做往返） / i #569（WorkspaceEdit 增量） | 已验证 |

### E. 交叉场景矩阵（本票补齐）

| 场景 | 证据 | 状态 |
|---|---|---|
| 主文档 × Live/Reading | b `liveHtml`/`liveInlineHtml`（11+10 场景）/ i #567/#568 | 已验证 |
| 嵌入 B × Reading（含 C 孙卡、同 B 多实例） | b `docStyle` / i #570 | 已验证 |
| 嵌入 B 内部 Live（widget + 资源 + 样式排除） | b `docStyle`（嵌入内部 Live）/ u `embedLiveResources` | 已验证 |
| 悬停浮层 × HTML（B 身份渲染+隔离） | b `htmlCross574` 场景 4（本票新增：表格渲染、行内样式生效、脚本零执行、docScope 非 doc） | 已验证（本票补） |
| 多层引用（A→B→C 递归） | b `docStyle`（C 孙卡）/ `hoverRecursive`（既有） | 已验证 |
| 不同来源样式（文档样式 vs CSS 片段） | b `docStyle`（后置序+特异性）/ `cssSnippet*`（既有） | 已验证 |
| 查找定位命中 HTML 源码范围 | b `htmlCross574` 场景 1/2（本票新增：真实 Ctrl+F 命中块级/行内 → 显形；移出恢复） | 已验证（本票补） |
| 标题折叠区间含 HTML 块 | b `htmlCross574` 场景 3（本票新增：折叠隐藏 widget、view.locate 落点自动展开恢复渲染） | 已验证（本票补） |
| IME × 行内 HTML | b `liveInlineHtml` 场景 G（CDP 组合定稿） | 已验证 |
| IME × 块级 HTML | b `htmlCross574` 场景 5（本票新增：CDP 组合定稿落源文、显形保持） | 已验证（本票补） |
| 撤销历史（样式/片段编辑） | b `docStyle`（撤销重做）/ `liveHtml`（选区撤销恢复渲染）/ u 各编辑链路 | 已验证 |
| 锚点导航/搜索 reveal 抵达 HTML | `htmlCross574` 场景 1–3（locate/查找通道）+ 既有 #534 行号落位族 | 已验证（经共同汇聚通道） |
| 模式切换（媒体停播/样式存续/折叠存续） | b `html-controls-571`/`docStyle`/`headingFoldReveal`（既有） | 已验证 |

### F. 收口验证与产物

见下方「T09 收口验证记录」。性能见 [docs/perf/2026-10-html-rendering-perf.md](../perf/2026-10-html-rendering-perf.md)。父票 #565 保持开放用于整体验收；**代理自动化通过不构成用户验收**——人工项清单见 [manual-verification.md](manual-verification.md) 各票专项节与 #565 批次总览节。

### T09 收口验证记录（2026-10-17，工作树 vsidian-565-t09-final @ 1ef411c5）

| 检查 | 命令 | 结果 | 日志 |
|---|---|---|---|
| 编译全链（tsc + esbuild + 生成物） | `npm run compile` | EXIT=0 | `out/test/t09-compile.log` |
| unit 全量 | `npm run test:unit`（foreground） | EXIT=0：390 文件 9061 例通过；node 启动器契约 188 通过/7 跳过 | `out/test/t09-unit-full.log` |
| browser 全量 | `npm run test:browser`（3 并发） | EXIT=0：113/113 套件通过（298s，含本票新增 htmlCross574 五场景） | `out/test/t09-browser-full.log`、`out/test/browser-runs/run-kon4js/` |
| 真宿主集成（dev，1.82.3 本地缓存宿主） | `VSIDIAN_ITEST_SHARDS=4 npm run test:integration` | 分片 1/2/4 退出码 0（113+112+112 例）；分片 3 两例失败——#202 批量索引收敛与 #364 渲染样例降级，均在敏感组登记的既有抖动族；**定向重跑 2/2 通过**（EXIT=0） | `out/test/t09-integration-shards.log`、`out/test/t09-integration-jitter-rerun2.log` |
| VSIX 打包 | `npx @vscode/vsce package --no-dependencies` | EXIT=0：vsidian-1.0.2.vsix（416 文件，5.47 MB，红线内） | `out/test/t09-vsce-package.log` |
| VSIX 安装态回归 | `node test/integration/runInstalled.mjs`（VSIX 装入隔离 profile 便携宿主跑同一套件） | 374/449 通过，**#567–#573 HTML 族 7 例全部在安装产物上通过**；75 失败中 73 例为附加组件夹具族（`vsidian-test-fixture.*` 命令缺失——`runInstalled` 启动器不携带附加组件夹具扩展，先于本批的既有缺口，附加组件安装态路径归 `runInstalledAddons.mjs`/T16 阶段矩阵，不属本批回归面），2 例 #198/#200 索引抖动族——**安装态定向重跑 2/2 通过**（EXIT=0） | `out/test/t09-installed-shards.log`、`out/test/t09-installed-jitter-rerun.log` |
| 性能（HTML 档） | `PERF_SCOPES=html node test/perf/runPerf.mjs docs/perf/data/html-574` | EXIT=0：五档数据与结论见[性能报告](../perf/2026-10-html-rendering-perf.md)（视口有界性与虚拟化边界保持） | `out/test/t09-perf-html.log`、`docs/perf/data/html-574/perf-report.json` |
| 样式契约基线复验 | `npm run check:stylecontract:baseline` | EXIT=0（基线与 git 锚定一致） | `out/test/t09-stylecontract-baseline.log` |
| 样式契约八项 | `npm run check:stylecontract` | EXIT=0（8 项零失败） | `out/test/t09-stylecontract.log` |
| file-tree | `tree_tool.py check --strict` | EXIT=0（新文件已登记） | `out/test/t09-filetree-check3.log` |

**契约面结论**：i18n 两语言包 parity 经编译链把关（compile 全链含 parity 与 nls 生成），本票零新增用户文案；键位注册表本票零新增操作（批次唯一新增操作「编辑当前 HTML 源码」在 #567/#568 已登记落档，keybindings.md 有评估记录）；CHANGELOG 批次用户可见条目（#567–#573 七组）齐全，T09 为收口票零新增用户可见变更。**遗留（如实记录）**：`runInstalled.mjs` 不携带附加组件夹具扩展导致附加组件 73 例在通用安装态回归中确定性失败，属启动器既有缺口（非本批引入、不影响 HTML 族）；修复需另立票据（沿 `runInstalledAddons.mjs` 打包路线或给通用启动器补夹具装载）。

## 验证与完成条件

- 可执行行为遵循 TDD。单测钉源码边界、净化、选区、规则顺序和资源语法；不能只测试与实现同形的字符串常量。
- 使用生产控制器的 browser 测试验证真实点击、方向键、双向选区、多选区、跨块拖选、输入法、模式切换、查找定位和滚动回收。
- 新呈现至少一条真宿主集成断言落在 `view.state.paint` 的颜色、可见性等绘制层；表格合并单元格、行内样式及源码选择均有可观察结果。
- 构建、适用 unit/browser、真宿主与 VSIX 安装态覆盖实际产物；全量浏览器和全量宿主重负载不在本机并跑。长命令首次即保存日志和退出码，优先消费工具自带报告，不为补看输出重跑。
- 变更前固定已发布样式基线与当前分支 SHA；执行 style-contract，新增自绘元素执行 ui-patterns；更新 i18n、键位说明和文件树。不得通过重写历史基线或移除旧测试证明兼容。
- 当前 `html:false` 测试体现旧产品约束；必须在规格差异说明下调整为“允许合规 HTML、仍拒绝执行与越权”的新断言，保留独立负向证据。未改实现前不得先删除旧安全断言。
- 为 HTML 元素分类和关键属性建立覆盖矩阵，区分已验证、平台限制及待验证；不能以排版表格通过替代全量完成。
- 覆盖超长 HTML、单个大表格和大量片段；继续保持视口 DOM 回收，不能通过常驻全文 DOM 兑现 CSS。预算采用现有模型并记录基线／候选数据，不杜撰性能阈值。
- 自动化通过、用户人工验收及实际发行分别记录；人工项至少包含真实输入法、物理鼠标跨块选择、明暗主题观感、媒体及 iframe 内容可见性。

## 明确不包含

- 不增加笔记脚本或事件属性的执行能力，不开放宿主桥，不接管其他文档或整个 Webview。
- 不做 Live Markdown 与 Reading DOM 的重建或标签选择器语义翻译，不承诺任意 CSS 双模式等效。
- 不建设独立富文本文件格式、HTML 可视化结构编辑器或 DOM 回写管线；HTML 表格仍通过本片段源码编辑，不自动获得 Markdown 表格网格编辑命令。
- 不为原生 HTML 的连续片段或行内 HTML 递归解析 Markdown，不改变代码字面语义和 HTML 注释规则。
- 不额外提供服务器、表单后端、媒体转码或远端站点策略绕过。
- 本次开票不授权实施代码、推送、合并或市场发布。全量目标下的元素分类不是范围豁免；遇到平台限制需提供证据并单独讨论。

## 后续票落档

### 源码淡显与渲染区点击保护（2026-12-03 访谈确认）

来源：用户提出两项 Live 需求（空锚点所在行在光标移开后整行消失、HTML 块无法交互），经两轮设计访谈（16 题）确认。两项都是对已发布契约的变更：渲染区点击保护改判「Live 的状态与选区」表与红线句，并增补 [ADR-0019](../adr/0019-document-html-and-style-scope.md) 的改判记录。术语见 [CONTEXT.md](../../CONTEXT.md)「源码淡显」「渲染区点击保护」。实施票：[渲染区点击保护 #742](https://github.com/ONEGAYI/vsidian/issues/742)、[源码淡显 #743](https://github.com/ONEGAYI/vsidian/issues/743)，两票均已实施（见下方实施记录，待用户验收）。

**用户确认记录（2026-12-03）**：Q1 选 A——淡显只覆盖渲染后没有任何可见输出的片段（下称隐身片段），有渲染结果的片段维持现状；Q2 点击淡显源码与编辑按钮同源；Q3 仅块级与配对容器受保护，行内维持「点击即选中完整源码」；Q4 渲染内容承载原生交互（视图临时态不写回）；Q5 直接改默认行为，不提供开关；Q6 术语定名「源码淡显」「渲染区点击保护」；Q7 规格落档、开票、独立树 TDD 实施；Q8 渲染内容内部拖选纳入保护，外部起拖经过维持「相交即显形」；Q9 淡显为纯文本单一淡色；Q10 设置落「编辑器 → 显示」组末尾；Q11 增补 ADR-0019；Q12 带修饰键点击同样受保护、淡显副本用编辑器字体并保持缩进、按可读行宽折行、渲染结果不变、开关对全部 Live 实例一致生效、色度取引用块 `>` 同款 55% 不透明度；Q13 隐身片段按源码形态判定；Q14 受保护渲染区内链接点击即跳转；Q15 两处文案照草案；Q16 移除 iframe 透明命中层、渲染区内选中文字按 Ctrl+C 复制、键盘 Tab 进入渲染区控件不在范围。Q16 补充「复制时同时带纯文本与 HTML 富文本」经核实为原生行为，见下「复制」。

**源码淡显**

- 设置项 `editor.htmlFadedSource`（布尔，默认关闭），登记于「编辑器 → 显示」组末尾；对所有 Live 实例一致生效（主正文、嵌入卡内部 Live、悬停浮层内 Live）。关闭时与现状完全一致。
- **隐身片段判定**是纯函数，输入为片段的净化产物 DOM 与配对容器的 Markdown 窗格源文，可单测：没有非空白的可渲染文字，且没有自带形状的元素，才判隐身。自带形状的元素指 `img`、`picture`、`svg`、`math`、`hr`、`iframe`、`video`、`audio`、`canvas`、`embed`、`object`、非 hidden 的 `input`、`button`、`select`、`textarea`、`meter`、`progress`；`<br>` 没有字形，不在其中，单独成行或夹在正文里都判隐身。不计文字的子树：`script`、`style`、`template`、`title`、`head`、`noscript`，以及带 `hidden` 属性或有效行内声明为 `display:none`、`visibility:hidden` 的元素。`<script>`、`<link>`、`<meta>` 净化后走「源码回退」已有可见源码，天然不满足「没有文字」。配对容器另有任一 Markdown 窗格源文含非空白字符时不判隐身。
- 已知边界：靠自定义类名在本篇 `<style>` 或 CSS 片段里隐藏的内容不判隐身（按有内容处理，不淡显）；空元素自带边框或底色时淡显副本照常显示。
- 呈现：渲染态在片段原位增加一份只读源码副本——纯文本、编辑器字体、保留缩进、按可读行宽折行、颜色为编辑器前景色 55% 不透明度（与引用块 `>` 标记同款）。块级片段的副本在渲染宿主内；行内片段的副本在行内宿主内随正文流排版。开关热切换只增删副本，保留原生内容和交互状态；例如空锚点留在原位，已展开的折叠面板和输入值不重置。源码显形后副本随 widget 退场。
- 交互：点击淡显源码 = 与编辑按钮同源（源码显形并选中该片段完整源码）；光标移入区间沿用既有显隐规则。

**渲染区点击保护**

- 范围：块级 HTML 与跨空行配对容器的渲染内容。行内 HTML、块级宿主的右上角编辑按钮、源码淡显的只读副本、宿主内的嵌入卡内部不在保护范围（嵌入卡内部沿用其既有交互归属；卡内 Live 自己渲染的 HTML 块由那个 Live 实例按同一规则保护）。编辑入口只识别实际生成的按钮组和淡显副本，正文里的同名样式类不改变交互。
- 鼠标：普通单击不显形、编辑器选区不变；Shift、Ctrl、Alt+单击同样不显形、不扩选（Alt+点击的「添加光标」手势不落在渲染区上）；在渲染内容内部拖选、双击选词选中渲染文字，不显形；从 HTML 外部起拖、选区与源码区间相交即显形（在渲染区内松手时，编辑器把松手位置映射到块的近侧边缘：止于块起点即未选中该块、不显形，越过块终点才显形）；右键沿用统一右键菜单（本实例的渲染区选区在场时，右键按下阻止默认行为以保住选区）。编辑器未聚焦，或刚获焦而首轮布局测量尚未完成时，在普通渲染内容上按下只交还焦点、同步正文选区，不开始拖选；测量完成后照常拖选。不带 `href` 的占位锚也是普通渲染内容。
- 原生交互：details 展开收起、勾选、媒体播放、文本输入等即时生效，状态只存在于视图，不写回 Markdown、不产生撤销记录，widget 退场后丢失。表单提交仍由 document 守卫恒拦。
- 键盘：渲染内容不是键入目标。DOM 选区落在渲染内容内时（点击或拖选之后），编辑类按键（可打印字符、Backspace、Delete、Enter、Tab、方向键、Home、End、PageUp、PageDown、Insert）与 Ctrl+X、Ctrl+V（含剪切、粘贴的替代键位 Shift+Delete、Shift+Insert）不作用于文档——防止改到看不见的旧光标处；Ctrl+C（含复制的替代键位 Ctrl+Insert）复制选中的渲染文字；其余 Ctrl 组合（如撤销、全选）、Alt 组合、功能键与 Escape 照常。IME 组合定稿同样不写入。右键菜单、改绑与命令面板发起的粘贴不经 paste 事件，在入口按同一判定拦截。焦点在渲染区内的控件上时按键归控件（如折叠标题上按 Enter 开合）。点击正文后恢复常规键入——点中的恰是光标原位时编辑器不会自行改写 DOM 选区（选区未变不派发），由守卫派发一笔 `select.pointer` 事务把 DOM 选区同步回正文。Tab 无法从正文进入渲染区内的控件，不在本次范围。
- 复制：渲染内容内选中的文字按 Ctrl+C 走浏览器原生复制，剪贴板同时含纯文本与 HTML 两份，与阅读模式选中渲染文字复制是同一机制（阅读模式的复制本就是原生复制，代码中没有自写富文本的通道）。右键菜单的「复制」「剪切」「粘贴」与键位同一口径：菜单仅使用目标 Live 实例的选区。有该实例的渲染区 DOM 选区时，只按它判断复制、剪切可用态：选中文字则启用；只单击未选中文字时，即使另有未清除的正文选区，两项也置灰。没有本实例的渲染区选区时沿用正文选区。菜单打开时固定选区归属。关闭前若本实例仍有选中的渲染文字，「复制」与「剪切」交浏览器原生复制；「剪切」不删除正文。若渲染选区已因滚动卸载等原因失效，两项都不执行，不能回落到旧正文。「粘贴」「粘贴为纯文本」不发起剪贴板读取、不作用于文档。菜单关闭后渲染文字选区不再保留，编辑器回到常规态（渲染区选区在编辑器模型里本就是瞬时的，见机制事实）。口径全文见 [context-menu.md](context-menu.md)「基础编辑项链路」。
- 链接：受保护渲染区内的 `<a href>` 单击（按下抬起没有拖动）与 Ctrl+单击即跳转，经既有 `link.activate` 委托由宿主分流内部文档与外链，不让 webview 原生导航接管；单击后编辑器保持焦点（浏览器默认会把焦点移到链接上，已阻止）。卡内页内链接经该笔记的端口向宿主传原始片段；带作用域前缀的 `href` 只留在渲染 DOM 中。在链接上按下拖动不激活，等于无操作：Chromium 不在带 href 的链接上起文字选区（单击拖动、双击、三击皆不选，任何网页皆然），原生会改为拖拽链接——受保护渲染区内的链接与图片置为不可拖拽（原生拖拽会把地址当作文本落进正文，且 drop 不经键入守卫）；要选中链接文字，从其他文字起拖跨过链接。行内 HTML 的链接仍点击显形。
- iframe：块级宿主不再装配 `.vsidian-live-html-frame-shield` 透明命中层（其唯一用途「单击帧即显形」随保护作废），帧内可滚动、点击、聚焦；沙箱、地址与 CSP 规则不变。类名与 CSS 规则保留给行内帧（样式契约基线的类名 token 只增不减）。

**机制事实（CodeMirror 6.43.13，真实 Chromium 探针实证，2026-12-03）**

- CM6 对 widget DOM 自动置 `contenteditable=false`；`WidgetType.ignoreEvent` 返回 true 时，widget 内的 mousedown、keydown、copy 事件不进编辑器管线，`selectionchange` 的锚点落在 widget 内时被编辑器忽略。宿主内的嵌入卡内部同样不进外层管线（`ignoreEvent` 为真、宿主守卫不介入——卡片自持交互，#567 起口径；让外层介入会让卡内点击后的焦点被外层编辑器抢走）。豁免的判据是「卡片嵌在**本宿主**内」，不是「目标处在任一嵌入作用域内」——卡片宿主自身带作用域标记，按后者判会把卡内 Live 自己渲染的 HTML 块整个豁免；保护对每个 Live 实例各自成立。DOM 选区端点、点回正文的复位和编辑按钮使用实际所属的编辑器，不凭 DOM 包含关系把内层归给外层，也不从外层 HTML 宿主向下寻找编辑器。
- 渲染区的 DOM 选区在编辑器模型里是**瞬时**的：编辑器聚焦时每次 `view.update`（含每帧测量前的观察器刷新、还焦后延迟 10ms 的焦点变化通知）都把 DOM 选区同步回正文选区。它只在「没有更新发生」的间隙里存活——拖选之后的静置即是这种状态；菜单关闭还焦、文档换版等都会结束它。想让渲染文字选区跨过这类时刻保留，须改写编辑器的选区缓存，不在本票范围。
- 菜单还焦必须经编辑器的 `focus()`（聚焦并同步正文选区），不能直接聚焦内容区。成因是两段浏览器与编辑器行为叠加：聚焦内容区时，浏览器把落在不可编辑 widget 里的 DOM 选区挪到正文开头，编辑器靠「聚焦后 200ms 内、选区在内容起点、且没有挂起的选区变化记录」把它识别成聚焦引起并复位；而菜单夺焦（编辑器失焦）时编辑器清空选区记录，约 10ms 后的焦点变化通知把仍留在渲染区的 DOM 选区重新读成「选区已变」，这份记录要等下一渲染帧的测量才清。在它清掉之前关闭菜单（命令、Esc、外点同一路径），正文开头的挪动被当成用户选区，正文选区跳到文档开头（自动化压测 60–80 次出现 1 次；挂起渲染帧后必现）。实际还焦目标是 Live 编辑器的内容区、且该实例的渲染区留有 DOM 选区时，走该实例的 `view.focus()`，不跟随菜单命令的目标实例；其余还焦路径不变。主正文、卡内 Live 及命令目标与还焦目标不同的情况各有回归。
- 获焦后的布局测量可能先于浏览器的 `selectionchange` 读取渲染区 DOM 选区，把单元格落点映射回块首源码。首轮测量完成前，普通按下只同步正文选区；完成后沿用原生单击、拖选、双击选词和双格式复制。表单控件、summary、label 和链接仍走各自的交互路径。
- 仅 `ignoreEvent` 不够的缺口由宿主上的守卫补齐：①带修饰键的按下会把选区扩到块边缘而触发显形——按下时阻止默认行为；②焦点交接时首次按下可能把光标映射到块边缘——首轮测量前阻止普通按下的默认行为并同步选区；③点击渲染内容后键盘仍作用于看不见的旧光标——在编辑器根的捕获阶段拦截：事件目标为正文且 DOM 选区落在受保护宿主内时吞掉编辑类按键与 Ctrl+X、Ctrl+V，Ctrl+C 放行（IME 组合定稿实测同样不写入）；④链接上的按下会被浏览器把焦点移到链接上，编辑器就此失焦——阻止默认行为并保持焦点（click 照常触发）。实施期另补：点回正文恰是光标原位时编辑器的鼠标选区处理因选区未变而不派发（且阻止了 mousedown 默认行为），DOM 选区滞留渲染区、之后的按键仍被拦——正文上的普通按下发现 DOM 选区滞留时派发一笔 `select.pointer` 事务让编辑器同步回正文选区；右键菜单的剪切/复制项可用态按同一选区口径判定（只看正文选区会把复制项置灰；只单击未选中文字时 DOM 选区折叠在渲染区，没有可复制的对象，仍置灰）；右键在渲染区选区在场时阻止按下默认行为以保住选区（否则浏览器按下即清选区，`contextmenu` 照常触发）；右键菜单打开时捕获选区归属，关闭前有渲染文字才交原生复制，粘贴带该归属在入口拦截（实测：滚动可让渲染 widget 先卸载，单靠执行时的 DOM 选区会误删旧正文）；菜单关闭还焦经编辑器的 `focus()` 同步正文选区（直接聚焦内容区会让正文选区偶发跳到文档开头，成因见机制事实）。把 widget 声明为可编辑的路线已实测否决：键入会写进渲染 DOM，点击折叠标题会移动选区。

**契约面变更**

- 设置项 `editor.htmlFadedSource` 按既有设置项四处登记清单同步（设置页用例、settingsService 用例、集成名单、docs/features.md）。
- i18n：新增 `setting.htmlFadedSource.title`（「HTML 源码淡显」／Faded HTML source）与 `setting.htmlFadedSource.description`；`html.blockTooltip` 改为「HTML 区块——移入光标或点按钮编辑源码」／HTML block — move the cursor in or use the button to edit source。
- 样式契约：`live-html-widget`（purpose/states/dom/verification 改写；`.vsidian-live-html-frame-shield` 类名 token 保留——只在行内宿主装配，基线类名只增不减）、`live-inline-html-widget`（注明保护范围；淡显副本子元素）与新增淡显副本条目，按 style-contract 技能同步生成物与基线。
- `keybindings.ts` 无新增操作（「编辑当前 HTML 源码」入口不变）。既有九个点击显形 browser 用例随契约改写为保护断言；新增用例覆盖淡显判定、绘制层淡色、保护下的拖选复制、链接跳转、键盘守卫与 iframe 帧内交互。

**实施记录（#742，2026-12-03，待用户验收）**

- 实现：`src/webview/liveHtml.ts`（`ignoreEvent` 改判、宿主按下守卫——含右键保选区、嵌入卡内部豁免、键入守卫与点回正文复位、链接激活通道 `liveHtmlLinkActivate`、链接与图片不可拖拽、块级宿主不装 shield 而保留 `.vsidian-live-html-frame` 包裹层）、`liveLinks.ts`（`linkClickIsClean` 干净单击谓词——链接激活通道与行内链接的鼠标抬起共用同一判定）、`liveInstance.ts`（激活通道接 `link.activate`）、`syncController.ts`（右键菜单的复制/剪切在关闭菜单前走原生复制、粘贴带关闭前判定在入口拦截，菜单选区标志同口径，菜单还焦经编辑器的 `focus()` 同步正文选区；`paint.html.guard` 绘制探针）、locale（悬停提示文案）。
- 实施期对访谈确认的补充与更正（上文各条已改写）：①点回正文恰是光标原位时编辑器不改写 DOM 选区，需派发一笔 `select.pointer` 事务复位；②右键菜单复制项的可用态按渲染区选区同口径判定；③链接上的按下会被浏览器把焦点移到链接上，已阻止；④「在链接文字上拖选只选中文字」无法靠原生行为兑现（Chromium 不在带 href 的链接上起文字选区），收口为按下拖动等于无操作，链接与图片置为不可拖拽；⑤首版把块级 iframe 的定位包裹层也一并去掉了——两轴审查按 style-contract 技能「使旧选择器无法命中同样属于破坏」指出后恢复，块级只去掉命中层；⑥键入守卫首版把 Ctrl+Insert（复制的替代键位）归进粘贴拦截，审查后修正为放行，Shift+Delete、Shift+Insert 明确拦下。复审轮另更正三处：⑦首版让嵌入卡内部的事件也进外层管线、宿主守卫同样介入，HTML 块内的卡片点击后焦点被外层编辑器抢走——恢复 #567 起口径（卡片内部自持交互），探针对照与浏览器用例覆盖块级与配对容器内的卡片；⑧首版右键菜单的「复制」「剪切」在渲染区选区内是空操作、「粘贴」绕过守卫——命令执行体在菜单关闭之后运行，届时 DOM 选区已被重写；首版用例靠上一步留在剪贴板里的内容空转通过，改为先写入哨兵再断言，并把判定挪到关闭之前；⑨块级淡显副本首版落在渲染内容之前，与样式契约条目承诺的子级顺序（内容 → 副本 → 按钮组）相反，已调正并钉单测。第三轮复审后另更正三处：⑩嵌入豁免首版按「目标处在任一嵌入作用域内」判定，而卡片宿主自身带作用域标记——卡内 Live 自己渲染的 HTML 块被整个豁免（带修饰键的按下会扩选、未聚焦首按会落光标），改为「卡片嵌在本宿主内」口径，三层嵌套单测与浏览器用例覆盖；⑪菜单剪切/复制项的可用态收窄为非折叠的渲染区选区（只单击未选中文字时没有可复制的对象，置灰）；⑫菜单关闭还焦的次序缺陷——还焦直接聚焦内容区时正文选区会跳到文档开头（自动化压测 60–80 次出现 1 次），成因见机制事实；还焦改经编辑器的 `focus()`，并挂起渲染帧把这种次序钉成必现回归（主正文：点「复制」与 Esc 关闭两条；卡内 Live 实例：菜单复制一条——修复只作用于主视图时该条必现红）。
- 顺带修复的既有缺陷（与点击保护无关，在未改动的 main 上已复现）：HTML 图片带 `srcset` 且候选解析同步落定（缓存命中——Live 渲染块存活时切阅读模式、源码显形后再渲染）时，图片管理器绑定了首个候选的解析后地址而非原文，宿主判「找不到图片」。修于 `src/webview/htmlResourceMount.ts`（`htmlResourceMount` 单测新增一条）。
- 验证（第三轮处置与还焦修复后复跑）：相关单元 54 个文件 1600 条通过（含 `liveHtml` 的键入守卫矩阵与三层嵌套 `ignoreEvent`、`contextMenuPanel` 的菜单还焦同步正文选区）；浏览器新套件 `htmlGuard742`（14 组：另含双击选词、widget 退场后状态丢失、帧内滚动、点击后渲染区仍绘制与帧无遮挡的绘制层证据、HTML 块内与配对容器内的嵌入卡自持交互、卡内 Live 自己渲染的 HTML 块同样受保护、挂起渲染帧的菜单关闭还焦回归——主正文与卡内各一条）与改写后的 `liveHtml`、`htmlResources`、`html-controls-571`（含夹具；Live 视频聚焦后空格切换播放）、`htmlIframe572`、`svgMathml-573`、`docStyle`（卡片内原生块进入源码改经编辑按钮——首轮全量暴露的遗漏）通过；`liveInlineHtml` 与 `htmlCross574` 无需改写、按新规则复跑通过；粘贴族、悬停族、嵌入族与链接菜单族另有 25 个套件定向复跑通过；真宿主集成定向十三条通过（`#567`/`#568`/`#570`/`#571`/`#572`/`#573`/`#743` 与新增「HTML 渲染区点击保护」——后者断言 `paint.html.guard`：内容根内控件与帧的可视区中心命中自身、宿主 `contenteditable=false`、零命中层；以及右键菜单依赖系统剪贴板的三条——统一右键菜单 #183、块链接两项、链接场景三项 #439）；样式契约检查 8 项零失败；类型检查通过。
- 样式契约影响（style-contract 技能的交付说明）：对照基线为已发布的 1.14.0（`de0c454b`）。受影响的公开入口两项。`.vsidian-live-html-frame-shield`（#572 起公开）在块级宿主（含配对容器）不再装配，适用范围收窄为仅行内宿主 `.vsidian-live-inline-html` 内——这是用户确认的功能变更（Q16「移除 iframe 透明命中层」），类名、条目与 CSS 规则全部保留、不登记弃用，由 CHANGELOG 公开说明；针对它的 CSS 片段在块级宿主下不再命中，行内片段不受影响。`.vsidian-live-html-frame` 包裹层两种宿主形态都保留（首版误删，审查后恢复）。验证：浏览器 `htmlGuard742` J（块级帧仍包在 `.vsidian-live-html-frame` 内且 `position:relative` 生效、帧可视区无遮挡）、`htmlIframe572` 场景 1/6（行内帧命中层在场、块级帧内可交互）；v0.4.0 历史基线早于 #572、不含这两个入口，没有历史片段可回归。未验证：真机鼠标点击视频画面切换播放（headless 下合成点击不触发视频控件，已列入人工清单）。

**实施记录（#743，2026-12-03，待用户验收）**

- 实现：`src/shared/settings.ts`（`editor.htmlFadedSource` 定义，缺省关）与 locale 两键；`src/webview/htmlFadedSource.ts`（隐身判定纯函数、副本元素与 `liveHtmlFadedSource` 开关 facet——审查后由 `liveHtml.ts` 移入，行内模块与实例层不再依赖块级模块的开关）；`liveHtml.ts`（块级 widget 的 `faded` 参数——`eq` 与装饰缓存键随开关区分，源文与作用域未变时由 `updateDOM` 就地增删副本；只有实际副本不归点击保护）；`liveInlineHtml.ts`（行内同款）；`liveInstance.ts`（`htmlFadedSourceCompartment`，`applySettings` 热重配——主正文与嵌入卡内部 Live 经同一批设置消息生效）；`main.css`（`.vsidian-html-faded-source`：编辑器字体、`pre-wrap`、opacity 0.55）；`syncController.ts`（`paint.html.faded` 绘制探针，行内与块级分形态）；样式契约新条目 `html-faded-source` 与两处 Live 宿主条目补注；`docs/features.md`。
- 实施细则：行内隐藏读取净化后元素的 CSSOM 行内声明，区分覆盖次序、`!important` 和字符串，不读计算样式；纯 `<style>` 与 script-only 片段经净化走源码回退、已有可见源码，天然不淡显；阅读模式不产副本（Live 侧副本随隐藏容器不绘制）。
- 验证：单元 `htmlFadedSource`（17 条：开关 facet 缺省关、判定矩阵含 `<link>`/`<meta>` 源码回退、解析后的行内隐藏声明、副本元素）、`liveHtml`/`liveInlineHtml`（开关 facet、副本装配、`eq` 与缓存键、点击副本选中完整源码、Compartment 热重配后装饰重建）、`liveHtmlCssContract`（副本规则钉住：opacity 0.55、编辑器字体、pre-wrap、块级块状）、`settingsPage`/`settingsService`（设置登记与持久化回读）；浏览器 `htmlFadedSource`（9 组：默认关零副本、计算透明度与命中绘制、字体/缩进/折行、点击同源、键盘移入、热切换、阅读模式、嵌入卡内 Live、行内隐藏声明与热切换保留控件状态）；真宿主集成「HTML 源码淡显」（`paint.html.faded` 行内与块级分形态：命中绘制、opacity 0.55、pre-wrap、副本即片段源码；设置热应用；阅读模式零副本）；样式契约检查 8 项零失败；类型检查通过。

### 配对原生 HTML 的双模式兼容约定（2026-12-02）

- Live 的独立 `<style>` 保留真实源码行。容器预览替换其余区间；直接编辑这些行时预览继续着色，点击容器自身受渲染区点击保护（2026-12-03 起，见上文「源码淡显与渲染区点击保护」节）。Reading 不绘制 CSS 源码。
- 配对容器里的笔记嵌入沿用原卡片、文档身份、编辑端口和挂载生命周期。文档选择器以零特异性的条件约束匹配对象和参与匹配的祖先，不借用另一篇文档的原生结构；嵌入内容从容器外侧取得编辑器和主题的继承值（包括文字方向），并清除外部文档独有的变量。卡片内部的交互只作用于所属笔记。
- Reading 标题折叠按源码位置同时过滤同一节的 Markdown、原生 HTML 元素及裸文本。跨节的原生外壳保留，标题折叠不会关闭用户打开的 `details`。
- Reading 和 Live 的配对子块共用视口挂载。收起的 `details` 不创建内部 Markdown 子块 DOM；展开后只挂载视口附近的子块，滚出窗口或再次收起时释放。

### 原生 HTML 表格默认样式（#613，2026-10-20）

块级原生 HTML 容器（`.vsidian-live-html` / `.vsidian-reading-html`——嵌入卡与悬停浮层复用同管线时随容器类生效）内的 `table/th/td` 自 #613 起带默认呈现：`border-collapse` + `1px` 边框（`--vscode-panel-border`）+ 表头底色（`--vsidian-table-background`）+ `4px 12px` 内边距，复用 Markdown 管道表格默认档位（td 不加等宽字体——那是管道表格特例）。**可覆盖性为硬约束**：选择器经 `:where()` 归零容器特异性（裸标签承担 `(0,0,1)`，#133 先例），CSS 片段链与文档 `<style>`（层叠序后置于内置产物）以裸标签源序即可覆盖；形态由 `test/unit/htmlTableCssContract.test.ts` 钉住防高特异性回潮，计算边框断言落 browser `liveHtml` 场景 A/K 与集成 #567（真宿主 paint 探针 `mergedCell.borderWidth`——缩放显示下计算值可为亚像素，断言钉「有宽度」）。Live 侧 table 无 margin（宿主 padding 承担间距，margin 折叠出行盒会造成 CM6 高度记账错位——#217 口径）；Reading 侧 `0.4em 0`。边界：行内 HTML 片段内的表格不接（Reading 行内原位渲染无容器类可锚定，记录为边界，不顺手扩）；覆盖按 CSS 元素对应语义——内置默认声明在 th/td（collapse 模式分隔线由 cell 边框绘制），`table {}` 单选择器只覆盖 table 自身边框，关全部框线需 `table, th, td { border: none }`。

## 实施票与依赖

| 编号 | 可独立验收的交付 | Blocked by |
|---|---|---|
| [T01 #566](https://github.com/ONEGAYI/vsidian/issues/566) | 文档样式隔离与最低宿主技术探针 | 无 |
| [T02 #567](https://github.com/ONEGAYI/vsidian/issues/567) | 块级 HTML 双模式渲染与 Live 源码编辑闭环 | [#566](https://github.com/ONEGAYI/vsidian/issues/566) |
| [T03 #568](https://github.com/ONEGAYI/vsidian/issues/568) | 行内 HTML 混排、源码显形与精确选区 | [#567](https://github.com/ONEGAYI/vsidian/issues/567) |
| [T04 #569](https://github.com/ONEGAYI/vsidian/issues/569) | 全文 `<style>` 装载、原生匹配与文档隔离 | [#566](https://github.com/ONEGAYI/vsidian/issues/566)、[#567](https://github.com/ONEGAYI/vsidian/issues/567) |
| [T05 #570](https://github.com/ONEGAYI/vsidian/issues/570) | HTML 链接、图片与 CSS 资源的来源归属 | [#568](https://github.com/ONEGAYI/vsidian/issues/568)、[#569](https://github.com/ONEGAYI/vsidian/issues/569) |
| [T06 #571](https://github.com/ONEGAYI/vsidian/issues/571) | 表单、details 与音视频的模式内交互 | [#570](https://github.com/ONEGAYI/vsidian/issues/570) |
| [T07 #572](https://github.com/ONEGAYI/vsidian/issues/572) | iframe 与子文档的装载、隔离和显形 | [#570](https://github.com/ONEGAYI/vsidian/issues/570) |
| [T08 #573](https://github.com/ONEGAYI/vsidian/issues/573) | SVG／MathML 与混合命名空间内容 | [#570](https://github.com/ONEGAYI/vsidian/issues/570) |
| [T09 #574](https://github.com/ONEGAYI/vsidian/issues/574) | 全量覆盖矩阵、安装态与性能收口 | [#571](https://github.com/ONEGAYI/vsidian/issues/571)、[#572](https://github.com/ONEGAYI/vsidian/issues/572)、[#573](https://github.com/ONEGAYI/vsidian/issues/573) |
| [#742](https://github.com/ONEGAYI/vsidian/issues/742) | 渲染区点击保护：块级与配对容器承载原生交互（2026-12-03 后续票） | 已实施（2026-12-03，待用户验收） |
| [#743](https://github.com/ONEGAYI/vsidian/issues/743) | 源码淡显：隐身片段显示淡色只读源码（2026-12-03 后续票） | 已实施（2026-12-03，待用户验收） |

每票同时包含本条用户路径所需的解析、渲染、交互和验证，不按“先全部解析、再全部 UI、最后全部测试”横切。T01 是明确的技术前置；若发现必须重构既有接缝，另列可独立验收的准备票，不把全仓重构混入业务票。

票据已按依赖顺序发布，本地正文与发布记录保存在 `.scratch/html-rendering/`。仅 T01 无阻塞并标记 `ready-for-agent`；其余票标记 `wait-for-upstream`，票面前置使用真实编号。总票保持开放，子票完成不替代整体人工验收。
