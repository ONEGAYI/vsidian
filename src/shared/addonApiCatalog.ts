// #362 T13 附加组件公开 API——结构化语义清单与发行台账的单一事实源。
//
// 地位（ADR-0012「文档与兼容维护」+ 规格 vsidian-addons.md §7）：本模块与
// CSS 样式契约（styleContract.ts）同等维护。**签名不在此手写第二份**——
// 条目经 signature 指向各事实源模块的导出符号，版本参考由
// scripts/genAddonApiRef.mjs 用 TypeScript 解析从源文件提取声明文本生成；
// 符号缺失或清单自洽性破坏时生成与检查失败（npm run check:addonapi）。
// 公开声明的编译期消费在 test/addonApi/publicApiConsumer.ts（不导入内部
// 控制器；防回潮由 test/unit/addonApiSurface.test.ts 钉住）。
//
// 本文件是文档数据源（语义描述中文为准），不是 UI 文案——CJK 扫描豁免
// 同 styleContract.ts（见 test/unit/i18nScan.ts 的 SCAN_EXCLUDED_PREFIXES）。
// 不进任何 webview bundle（仅生成器与测试消费）。
//
// 维护纪律（改接口必经此处）：
// - 新增/修改分组接口：同步本清单条目（含 semantics 与 verification）、
//   重跑 npm run gen:addonapi 提交产物、按需更新开发指南与消费样例；
// - 台账如实：候选（candidate）与草案（draft）不携带发布日期——未真正
//   发行不得伪造稳定历史；实际发行时改 status=released 并填 releasedAt。

/** 公开能力面的分组 ID（票面 #362 口径：按实现模块面分组；#541 起追加粘贴转换组） */
export type AddonApiGroupId =
  /** ① 发现与安装：宿主清单发现、身份声明、兼容判定、注册入口、官方登记 */
  | 'discovery'
  /** ② 页面 SDK：装载协议、注入 SDK、视图与编辑、通道 */
  | 'page-sdk'
  /** ③ 行为：可组合输入行为的注册、观察与顺序/开关持久 */
  | 'behaviors'
  /** ④ 设置：定义注册、读写、作用范围与设置页 */
  | 'settings'
  /** ⑤ 渲染提供者：代码块渲染候选、确定性选择与自动接管 */
  | 'renderers'
  /** ⑥ 命令/菜单/界面：命令、菜单项、按钮与面板及快捷键 */
  | 'commands-menus-ui'
  /** ⑦ 粘贴转换：声明式粘贴规则注册与富文本粘贴的 HTML→Markdown 接管（#541 起） */
  | 'paste-conversion'

/** 分组定义（参考文档的章节骨架） */
export interface AddonApiGroup {
  readonly id: AddonApiGroupId
  /** 分组中文名 */
  readonly title: string
  /** 能力范围一句话 */
  readonly scope: string
  /** 呈现顺序（1 起） */
  readonly order: number
}

/** 分层：stable-candidate = 稳定 API 面，发行状态见台账与条目说明；experimental = 实验入口 */
export type AddonApiLayer = 'stable-candidate' | 'experimental'

/** 执行端：host = 组件宿主代码（扩展进程）；editor-page / settings-page = 页面代码 */
export type AddonApiEndpoint = 'host' | 'editor-page' | 'settings-page'

/** 签名源：module 为仓库相对路径（.ts）；symbols 为该模块的导出符号名。
 *  生成器逐符号提取声明文本（含紧邻的前导文档注释）；找不到即失败。 */
export interface AddonApiSignatureSource {
  readonly module: string
  readonly symbols: readonly string[]
}

/** 结构化语义（按适用性给出；口径：目标归 purpose，此处的字段是横切约束） */
export interface AddonApiSemantics {
  /** 适用模式（live/reading 及门控） */
  readonly modes?: string
  /** 坐标与数据形状约定 */
  readonly coordinates?: string
  /** 选区形态与回设语义（编辑通道条目，#498 起） */
  readonly selection?: string
  /** 生命周期归属与释放 */
  readonly lifecycle?: string
  /** 错误/拒绝面（普通 API 拒绝与组件故障的区分） */
  readonly errors?: string
  /** 历史/撤回语义（编辑类条目） */
  readonly history?: string
  /** 自动渲染/接管规则（渲染类条目） */
  readonly autoRules?: string
  /** 暴露面裁剪口径（实验入口的最小集合边界，#406 起） */
  readonly language?: string
  /** 按键拦截优先级契约（实验层，#402 起） */
  readonly keymap?: string
  /** 谓词输入的场景命中负载语义（菜单类条目，#436 起） */
  readonly contextPayloads?: string
  /** 多语言名称形态与语言回落（本地化条目，#464 起） */
  readonly localization?: string
  /** 呈现层形态声明与编辑行为（设置控件类条目，#473/#475 起） */
  readonly presentation?: string
}

/** 单个公开接口条目（参考文档的一节） */
export interface AddonApiEntry {
  /** 条目稳定 ID（kebab-case；参考锚点，一经公开不再变更） */
  readonly id: string
  readonly group: AddonApiGroupId
  /** 能力名（条目标题） */
  readonly title: string
  readonly layer: AddonApiLayer
  /** 执行端集合 */
  readonly endpoints: readonly AddonApiEndpoint[]
  /** 签名源（不手写第二份签名——生成器从事实源提取） */
  readonly signatures: readonly AddonApiSignatureSource[]
  /** 目标：做什么、不做什么 */
  readonly purpose: string
  readonly semantics: AddonApiSemantics
  /** 验证定位（测试文件路径，仓库相对） */
  readonly verification: readonly string[]
  /** 引入记录（票号） */
  readonly introduced: string
  /** layer=experimental 时必填：清单 experimental 声明的入口名 */
  readonly experimentalEntry?: string
}

// ---- 发行台账 ----

/**
 * 台账状态机：draft = 草案（形状仍在变）；candidate = 候选（形状已随消费
 * 样例冻结、待发行）；released = 已实际发行；deprecated / removed = 已按
 * 移除规则弃用/移除。**只有 released 起才允许携带 releasedAt**——未真正
 * 发行不得伪造日期；候选升级为已发布是人工落账动作，不是生成时自动推导。
 */
export type AddonApiReleaseStatus = 'draft' | 'candidate' | 'released' | 'deprecated' | 'removed'

/** 首次随本体发行与稳定 API 发行分账。published 按本体版本关联正式 Release 和 VSIX 证据。 */
export type AddonApiFirstShipment =
  | { readonly kind: 'pending' }
  | { readonly kind: 'unknown'; readonly reason: string }
  | { readonly kind: 'published'; readonly version: string }

export type AddonApiExperimentDecision = {
  readonly decidedAt: string
  readonly reason: string
} & (
  | { readonly kind: 'extend'; readonly reviewAt: string }
  // targetVersion 是稳定 API 版本；targetHostVersion 标识首次应交付的本体候选及其重试。
  | {
      readonly kind: 'promote'
      readonly targetVersion: string
      readonly targetHostVersion: string
      readonly stableApiId: string
      /** 转正后 SDK 顶层属性，默认沿用实验入口键。 */
      readonly stableProperty?: string
      readonly migration: string
    }
  // 退役以本体版本为目标，不能用稳定 API 版本推断实验入口已撤下。
  | { readonly kind: 'retire'; readonly targetVersion: string; readonly scope: string; readonly impact: string; readonly migration: string }
)

export interface AddonApiExperiment {
  readonly entry: string
  readonly apiId: string
  /** 当前实验版本，升级不重置 firstShipment，也不回写历史兼容清单。 */
  readonly version: string
  readonly firstShipment: AddonApiFirstShipment
  readonly decisions: readonly AddonApiExperimentDecision[]
}

/** 实验入口兼容清单条目（清单 experimental 声明的入口名 → 候选/已发布版本） */
export interface AddonApiExperimentalEntry {
  /** 入口名（清单 experimental 表的键，如 'cm6'） */
  readonly entry: string
  /** 入口版本（独立于稳定 API 版本） */
  readonly version: string
  readonly status: AddonApiReleaseStatus
  /** 仅 released 起可携带 */
  readonly releasedAt?: string
  /** 边界说明（实验入口必须显式声明兼容边界） */
  readonly note?: string
}

/** 对象键 = 稳定条目 ID，可用 #符号.成员 精确到被弃用的能力。 */
export interface AddonApiDeprecation {
  readonly target: string
  readonly replacement: string
}

/** API 版本发行记录（版本号独立于 Vsidian 本体版本） */
export interface AddonApiReleaseRecord {
  readonly version: string
  readonly status: AddonApiReleaseStatus
  /** 实际发布日期（YYYY-MM-DD；仅 released/deprecated/removed 可携带） */
  readonly releasedAt?: string
  readonly summary: string
  /** 该版本的实验入口兼容清单 */
  readonly experimental: readonly AddonApiExperimentalEntry[]
  /** 仅在新策略首次正式公告的 API 发行记录上标注一次（含该版本）。 */
  readonly removalPolicy?: '5-days'
  readonly deprecations?: readonly AddonApiDeprecation[]
  readonly removals?: readonly string[]
}

/** 1.2.0 的原公告见 CHANGELOG-API.md #535；只索引已公告的对象，不回填发行记录或日期。 */
export const ADDON_API_LEGACY_DEPRECATIONS: readonly (AddonApiDeprecation & { readonly version: string })[] = [
  { version: '1.2.0', target: 'themes-register#CODEX_THEME_ID', replacement: '使用 default 或组件主题引用' },
  { version: '1.2.0', target: 'themes-register#resolveThemePreferred.legacyMermaidValue', replacement: '仅传 appearance.theme 首选值，省略第二参' },
]

/** 稳定 API 移除规则（ADR-0012、ADR-0028，生成进参考） */
export const ADDON_API_REMOVAL_RULE =
  '稳定 API 默认长期兼容。每项能力从首次正式发布弃用声明和替代方案之日起计时。自台账首次正式公告新规则的 API 版本（含）起，新弃用须满 5 天；此前的承诺仍须满 30 天，重复声明不重置起点。起点不明不能移除。两者还须在移除前已发行至少两个不同的后续 API 次版本，补丁、候选、移除版本本身和 Vsidian 本体升版均不计。'

/** 签名源模块的合法前缀（公开声明所在：shared 事实源、宿主导出面、V02 构建桥声明） */
const SIGNATURE_MODULE_ALLOWED_PREFIXES = ['src/shared/', 'src/host/addons/', 'test/fixtures/addon-v02/sdk/']

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/

/** 台账状态可携带日期的档位（draft/candidate 携带日期 = 伪造发行史，拒绝） */
function statusAllowsDate(status: AddonApiReleaseStatus): boolean {
  return status === 'released' || status === 'deprecated' || status === 'removed'
}

/**
 * 清单自洽校验（生成器入口与单测共用；返回问题列表，空数组 = 通过）。
 * 覆盖：分组引用、条目 ID 唯一、实验分层互斥、签名源路径合法、台账日期
 * 诚实性（候选不带日期、已发布必有日期、日期格式）、每组至少一条。
 */
export function validateAddonApiCatalog(
  groups: readonly AddonApiGroup[],
  entries: readonly AddonApiEntry[],
  releases: readonly AddonApiReleaseRecord[],
): string[] {
  const problems: string[] = []
  const groupIds = new Set(groups.map((g) => g.id))
  if (groupIds.size !== groups.length) {
    problems.push('分组 ID 重复')
  }
  const seenEntryIds = new Set<string>()
  const experimentalEntries = new Set<string>()
  for (const record of releases) {
    for (const exp of record.experimental) {
      if (experimentalEntries.has(exp.entry)) {
        problems.push(`实验入口 '${exp.entry}' 在台账中出现多次`)
      }
      experimentalEntries.add(exp.entry)
    }
  }
  for (const entry of entries) {
    if (seenEntryIds.has(entry.id)) {
      problems.push(`条目 ID 重复：${entry.id}`)
    }
    seenEntryIds.add(entry.id)
    if (!groupIds.has(entry.group)) {
      problems.push(`条目 ${entry.id} 引用未知分组 ${entry.group}`)
    }
    if (entry.layer === 'experimental') {
      if (entry.experimentalEntry === undefined) {
        problems.push(`实验条目 ${entry.id} 缺 experimentalEntry`)
      } else if (!experimentalEntries.has(entry.experimentalEntry) &&
        !ADDON_API_EXPERIMENTS.some((item) => item.entry === entry.experimentalEntry && item.apiId === entry.id)) {
        problems.push(`实验条目 ${entry.id} 的入口 '${entry.experimentalEntry}' 不在台账或实验登记中`)
      }
    } else if (entry.experimentalEntry !== undefined) {
      problems.push(`稳定候选条目 ${entry.id} 不应携带 experimentalEntry`)
    }
    if (entry.signatures.length === 0) {
      problems.push(`条目 ${entry.id} 缺签名源`)
    }
    for (const source of entry.signatures) {
      if (!SIGNATURE_MODULE_ALLOWED_PREFIXES.some((prefix) => source.module.startsWith(prefix))) {
        problems.push(`条目 ${entry.id} 的签名源模块越界：${source.module}（公开声明只应在 ${SIGNATURE_MODULE_ALLOWED_PREFIXES.join(' / ')}）`)
      }
      if (source.symbols.length === 0) {
        problems.push(`条目 ${entry.id} 的签名源 ${source.module} 缺符号`)
      }
    }
  }
  for (const group of groups) {
    if (!entries.some((entry) => entry.group === group.id)) {
      problems.push(`分组 ${group.id} 没有条目`)
    }
  }
  const seenVersions = new Set<string>()
  const stableIds = new Set(entries.filter(entry => entry.layer !== 'experimental').map(entry => entry.id))
  let announced = false
  for (const record of releases) {
    if (seenVersions.has(record.version)) {
      problems.push(`台账版本重复：${record.version}`)
    }
    seenVersions.add(record.version)
    if (record.releasedAt !== undefined) {
      if (!statusAllowsDate(record.status)) {
        problems.push(`版本 ${record.version} 状态为 ${record.status}，不得携带发布日期（未发行不伪造历史）`)
      }
      if (!DATE_RE.test(record.releasedAt)) {
        problems.push(`版本 ${record.version} 的 releasedAt 不是 YYYY-MM-DD：${record.releasedAt}`)
      }
    } else if (statusAllowsDate(record.status)) {
      problems.push(`版本 ${record.version} 状态为 ${record.status}，必须携带实际发布日期`)
    }
    if (record.removalPolicy !== undefined) {
      if (announced || record.removalPolicy !== '5-days' || !statusAllowsDate(record.status)) {
        problems.push(`版本 ${record.version} 的移除策略生效公告须在正式发行时唯一登记`)
      }
      announced = true
    }
    const targets = new Set<string>()
    const notices = record.deprecations ?? []
    const removals = record.removals ?? []
    if ((record.status === 'deprecated' && !notices.length) || (record.status === 'removed' && !removals.length)) {
      problems.push(`版本 ${record.version} 必须登记具体弃用或移除对象`)
    }
    for (const target of [...notices.map(item => item.target), ...removals]) {
      if (typeof target !== 'string' || !stableIds.has(target.split('#')[0]) || !/^[^#\s]+(?:#[\w$]+(?:\.[\w$]+)*)?$/.test(target)) {
        problems.push(`版本 ${record.version} 的弃用或移除对象须指向稳定条目：${target}`)
      }
      if (targets.has(target)) problems.push(`版本 ${record.version} 的弃用或移除对象重复：${target}`)
      targets.add(target)
    }
    for (const item of notices) {
      if (!item.replacement?.trim()) problems.push(`版本 ${record.version} 的弃用对象 ${item.target} 缺替代方案`)
    }
    const seenExp = new Set<string>()
    for (const exp of record.experimental) {
      if (seenExp.has(exp.entry)) {
        problems.push(`版本 ${record.version} 的实验入口 '${exp.entry}' 重复`)
      }
      seenExp.add(exp.entry)
      if (exp.releasedAt !== undefined) {
        if (!statusAllowsDate(exp.status)) {
          problems.push(`实验入口 ${exp.entry}@${exp.version} 状态为 ${exp.status}，不得携带发布日期`)
        }
        if (!DATE_RE.test(exp.releasedAt)) {
          problems.push(`实验入口 ${exp.entry}@${exp.version} 的 releasedAt 不是 YYYY-MM-DD`)
        }
      } else if (statusAllowsDate(exp.status)) {
        problems.push(`实验入口 ${exp.entry}@${exp.version} 状态为 ${exp.status}，必须携带实际发布日期`)
      }
    }
  }
  return problems
}

/** 公开能力面分组（#362 首版六组；#541 起追加粘贴转换组） */
export const ADDON_API_GROUPS: readonly AddonApiGroup[] = [
  {
    id: 'discovery',
    title: '发现与安装',
    scope: '宿主清单发现、身份声明、兼容判定、注册入口与官方登记',
    order: 1,
  },
  {
    id: 'page-sdk',
    title: '页面 SDK',
    scope: '编辑器/设置页的装载协议、注入 SDK、统一视图与编辑、通道',
    order: 2,
  },
  {
    id: 'behaviors',
    title: '输入行为',
    scope: '可组合行为的注册、观察与顺序/开关持久',
    order: 3,
  },
  {
    id: 'settings',
    title: '设置',
    scope: '定义注册、读写与来源、作用范围、自定义设置页',
    order: 4,
  },
  {
    id: 'renderers',
    title: '渲染提供者',
    scope: '代码块渲染候选登记、确定性选择与自动接管',
    order: 5,
  },
  {
    id: 'commands-menus-ui',
    title: '命令/菜单/界面',
    scope: '命令、菜单项、工具栏按钮与面板及统一快捷键',
    order: 6,
  },
  {
    id: 'paste-conversion',
    title: '粘贴转换',
    scope: '声明式粘贴规则注册与富文本粘贴的 HTML→Markdown 转换接管（#541 T01 基础链路）',
    order: 7,
  },
]

/** 语义清单条目（全部分组） */
export const ADDON_API_ENTRIES: readonly AddonApiEntry[] = [
  // ---- ① 发现与安装 ----
  {
    id: 'manifest-declaration',
    group: 'discovery',
    title: '私有身份声明（vsidianAddon 清单字段）',
    layer: 'stable-candidate',
    endpoints: ['host'],
    signatures: [
      {
        module: 'src/shared/addonIdentity.ts',
        symbols: ['ADDON_MANIFEST_FIELD', 'ADDON_IDENTITY_MANIFEST_VERSION', 'AddonIdentityDeclaration', 'AddonDeclarationParseResult'],
      },
    ],
    purpose:
      '组件在自己的 package.json 顶层用私有字段声明身份与兼容范围。没有声明的普通扩展不进入组件列表；声明非法者保留状态与原因，不静默忽略。',
    semantics: {
      lifecycle: 'manifestVersion 是身份声明格式版本（当前 1），与公开 API 版本分开；清单只承担识别与兼容，不列能力与激活条件（能力由代码注册）。',
      errors: '四种可辨认拒绝原因：field-not-object / manifest-version-unsupported / api-invalid / experimental-invalid。',
    },
    verification: ['test/unit/addonIdentity.test.ts', 'test/integration/suite/addonT02Cases.ts'],
    introduced: '#350（T01）',
  },
  {
    id: 'compatibility',
    group: 'discovery',
    title: '兼容判定（稳定 API 范围与实验入口）',
    layer: 'stable-candidate',
    endpoints: ['host'],
    signatures: [
      {
        module: 'src/shared/addonIdentity.ts',
        symbols: ['ADDON_API_VERSION', 'AddonCompatibilityHost', 'AddonCompatibility', 'checkAddonCompatibility'],
      },
    ],
    purpose:
      '声明的 api 范围须包含宿主当前稳定 API 版本（首个候选 1.0.0）；声明的实验入口逐项核对宿主已提供且版本匹配。API 版本独立于 Vsidian 本体版本号。',
    semantics: {
      lifecycle: '不因普通本体升级自动改变稳定 API 兼容判断；宿主实验入口未提供的入口名判 experimental-unsupported（如实反映未发布）。',
      errors: 'api-range / experimental-unsupported / experimental-incompatible 三种拒绝；experimental 拒绝时点名入口名。',
    },
    verification: ['test/unit/addonIdentity.test.ts', 'test/unit/addonRegistry.test.ts'],
    introduced: '#350（T01）',
  },
  {
    id: 'register-addon',
    group: 'discovery',
    title: '宿主注册入口（registerAddon）',
    layer: 'stable-candidate',
    endpoints: ['host'],
    signatures: [
      {
        module: 'src/host/addons/addonWiring.ts',
        symbols: ['VsidianAddonExports', 'VSIDIAN_EXTENSION_ID'],
      },
    ],
    purpose:
      'Vsidian activate() 返回的公开导出 API：组件经 extensions.getExtension(\'onegayi.vsidian\').exports 调用 registerAddon 接入。owner 为调用者的原生 Extension 身份，组件激活中即可调用（不要求 isActive）。',
    semantics: {
      lifecycle: 'Vsidian 先就绪 API 再扫描唤醒；VSCode 也可能先原生激活组件——两条路径使用相同的校验。同一接入代次重复注册返回 already-registered（不重跑 setup）；手动重试先 dispose 旧句柄再注册。dispose 重复调用无害。',
      errors: '四种拒绝：not-addon-extension / extension-not-in-host / incompatible-api / already-registered（普通 API 拒绝，不算组件故障）。',
    },
    verification: ['test/unit/addonHostRegistration.test.ts', 'test/unit/addonCoordinator.test.ts', 'test/integration/suite/addonT02Cases.ts'],
    introduced: '#350（T01）、#351（T02）',
  },
  {
    id: 'addon-definition',
    group: 'discovery',
    title: '注册定义与两段生命周期（setup/enable）',
    layer: 'stable-candidate',
    endpoints: ['host'],
    signatures: [
      {
        module: 'src/host/addons/addonRegistry.ts',
        symbols: ['AddonDefinition', 'AddonSetupContext', 'AddonEnableContext', 'AddonRegistrationHandle'],
      },
    ],
    purpose:
      '设置接入与运行功能分别管理：setup 注册设置定义、自己的设置页与设置通信（普通停用后保留）；enable 注册编辑器页面入口与运行功能（按用户功能开关启停）。',
    semantics: {
      lifecycle: 'setup 在注册成功时本代次恰好一次；enable 开启时调用、关闭或故障时释放所属注册；作者可登记清理回调，退出作用范围时执行。可归因的注册/初始化/回调异常触发全组件故障暂停（释放注册、保留偏好、提供手动重试）。',
    },
    verification: ['test/unit/addonRuntime.test.ts', 'test/integration/suite/addonT02Cases.ts', 'test/integration/suite/addonT12Cases.ts'],
    introduced: '#351（T02）',
  },
  {
    id: 'official-registry',
    group: 'discovery',
    title: '官方（核心）组件登记表',
    layer: 'stable-candidate',
    endpoints: ['host'],
    signatures: [
      {
        module: 'src/shared/officialAddons.ts',
        symbols: ['OfficialAddonEntry', 'OFFICIAL_ADDON_REGISTRY', 'OFFICIAL_ADDON_EXTENSION_IDS'],
      },
    ],
    purpose:
      '官方归属只由主仓库维护的扩展 ID 清单判定（唯一入口 isOfficialAddon）；组件不能自行声明「核心」。表内已登记首个官方组件 vsidian-easy-typing，后续官方组件发布时增行登记。',
    semantics: {
      lifecycle: '登记官方组件只改 officialAddons.ts；表内容变化不构成兼容性承诺（第三方不得依据曾在表内/表外主张契约）。',
    },
    verification: ['test/unit/addonIdentity.test.ts'],
    introduced: '#354（T05）',
  },
  {
    id: 'addon-status',
    group: 'discovery',
    title: '组件状态模型与设置页呈现',
    layer: 'stable-candidate',
    endpoints: ['host'],
    signatures: [
      {
        module: 'src/shared/addonIdentity.ts',
        symbols: ['AddonStatusEntry', 'AddonStatusKind'],
      },
    ],
    purpose:
      '设置页「附加组件」分页的状态载荷：七种状态覆盖注册、唤醒在途、待注册、不兼容、激活失败、宿主不可查与声明非法；故障暂停标注但不改变「已启用」归类。#472 起已注册有定义组件附带 settingsSearchIndex 摘要（定义 title/description 与组声明——组件设置分页全局搜索索引的数据源，随 addons.state 既有链路推送）。',
    semantics: {
      lifecycle: '启用偏好与实际故障分别记录（enabled 与 fault 两个字段）；host-unavailable 原因不可判——不直接写成未安装或装错侧。',
    },
    verification: ['test/integration/suite/addonT02Cases.ts', 'test/browser/addonSidebar.mjs'],
    introduced: '#350（T01）、#355（T06 运行状态）、#472（搜索摘要）',
  },
  // ---- ② 页面 SDK ----
  {
    id: 'page-sdk',
    group: 'page-sdk',
    title: '注入组件工厂的页面 SDK',
    layer: 'stable-candidate',
    endpoints: ['editor-page', 'settings-page'],
    signatures: [
      {
        module: 'src/shared/addonPage.ts',
        symbols: ['VsidianAddonPageSdk', 'AddonPageFactory', 'AddonPageKind'],
      },
    ],
    purpose:
      '装载器核对入口身份后调用工厂注入 SDK：装载身份（组件 ID + 代次 + 页面种类）、七个能力 facet（views/behaviors/behaviorState/settingsContext/commands/menus/renderers 等）、CM6 扩展登记、设置页挂载根、资源地址与释放回调。',
    semantics: {
      lifecycle: '代次是硬边界：旧工厂注册、旧消息、迟到结果不能接入新代次；onDispose 回调在停用/故障/代次回收时执行（重复释放无害）。',
      errors: 'views/behaviors/commands/menus/renderers/ui 六个 facet 仅编辑器页提供（设置页为 undefined）；behaviorState 与 settingsContext 两面两端点分布——前者编辑器页与设置页均提供、后者仅设置页提供；resourceUri 越出资源子目录返回 null（组件不得自造越界地址）。',
    },
    verification: ['test/unit/addonPageLoader.test.ts', 'test/browser/addonPageSdk.mjs', 'test/integration/suite/addonT02Cases.ts'],
    introduced: '#351（T02），facet 随 T06–T11 与 #553 增补',
  },
  {
    id: 'page-locale',
    group: 'page-sdk',
    title: '页面生效语言快照与订阅（locale）',
    layer: 'stable-candidate',
    endpoints: ['editor-page', 'settings-page'],
    signatures: [{ module: 'src/shared/addonPage.ts', symbols: ['AddonLocaleFacet'] }],
    purpose:
      '#582 新增只读 sdk.locale：组件按平台生效语言选择自己的文案，语言切换时就地更新已挂载界面，不重载工厂或清空组件状态。本能力开发中，尚未计入已发行 API 版本；旧宿主须特性检测。',
    semantics: {
      modes: '编辑器页与设置页均提供，与 live/reading 模式无关。SDK 声明为可选成员以兼容旧宿主与既有结构化消费者；本面没有语言设置写入成员。',
      localization: '与平台 UI 共用 resolveLocale(general.language, vscode.env.language) 的生效结果：显式偏好优先，auto 跟随宿主显示语言。页面只读首帧数据岛与 locale.changed 已装配的 i18n 快照，不读取 navigator.language、操作系统语言或裸宿主语言作为旁路。当前代码为 en / zh-cn，公开返回类型为 string；仅缺失或损坏语言启动数据时沿用内核空串，不伪造回退语言。',
      lifecycle: 'get 同步读取当前快照，查询不受代次释放影响。onChange 不立即回放，首值由 get 读取；只在生效语言代码变化时通知，同语言换包不重发，回调前 get 已是新值。同一回调的多次订阅独立；返回幂等退订函数，所属装载释放时自动全部回收，已释放代次的迟到订阅为 no-op。',
      errors: '订阅回调同步抛错按既有主题环境口径归因上报组件运行期故障，由宿主裁决暂停；不阻断平台语言刷新与其他组件的通知。',
    },
    verification: [
      'test/unit/addonPageLocale.test.ts',
      'test/unit/addonSettingsArea.test.ts',
      'test/unit/addonApiSurface.test.ts',
      'test/addonApi/publicApiConsumer.ts',
      'test/browser/addonSettingsContext.mjs',
      'test/integration/suite/addonT02Cases.ts',
    ],
    introduced: '#582',
  },
  {
    id: 'page-settings-context',
    group: 'page-sdk',
    title: '设置页上下文面（settingsContext）',
    layer: 'stable-candidate',
    endpoints: ['settings-page'],
    signatures: [
      {
        module: 'src/shared/addonSettingsContextApi.ts',
        symbols: ['AddonSettingsContextFacet', 'AddonSettingsScopeSnapshot', 'AddonSettingsLocateTarget'],
      },
    ],
    purpose:
      '#553 详情自绘页优先起设置页提供的平台上下文：作用域标签状态（用户默认/当前工作区 + 工作区在场）与全局设置搜索的定位目标（定义/分组键）的快照读取与变化订阅——组件自绘设置页据此对齐「当前写到哪一层」并承接搜索跳转的页内定位（切自己的页内 Tab 并定位控件），不读取平台私有 DOM。',
    semantics: {
      lifecycle: '查询（scopeState/locateTarget）不做代次守卫（只读无副作用）；订阅（onScopeChange/onLocateTarget）过 isLoadActive 守卫——已释放代次的迟到登记为 no-op 退订，释放时已有的订阅由 releaseLoad 整组回收。onLocateTarget 订阅即回放当前挂起目标（页面装载晚于定位到达的补投；null 表示清除）。',
      modes: '仅设置页提供（编辑器页为 undefined）；数据源是设置页的平台外壳——作用域切换点击与 #472 定位链路经页面级 runtime 上抛。',
    },
    verification: ['test/unit/addonPageLoader.test.ts', 'test/browser/addonSettingsContext.mjs'],
    introduced: '#553',
  },
  {
    id: 'page-settings-navigation',
    group: 'page-sdk',
    title: '定位组件设置与目标页轻提示',
    layer: 'stable-candidate',
    endpoints: ['editor-page', 'settings-page'],
    signatures: [{
      module: 'src/shared/addonSettingsContextApi.ts',
      symbols: ['AddonSettingsNavigationFacet', 'AddonSettingsToast'],
    }],
    purpose: '编辑器中的用户操作经 sdk.settingsNavigation.open 打开或复用设置页，定位本组件已登记的定义或分组，可在落点显示一条轻提示。',
    semantics: {
      modes: '编辑器页（实时预览、阅读模式）发起；基础表单自动定位，自绘页经 sdk.settingsContext.onLocateTarget 收到目标，切好页签并挂好控件后调用 revealTarget。两个新增入口都可选，兼容旧宿主。',
      coordinates: '目标复用 AddonSettingsLocateTarget：def 指定义键，group 指分组键。组件 ID 与装载代次由平台注入。revealTarget 只接收当前目标原对象和本代次 mountRoot 内的元素。',
      localization: '可选提示指定 neutral、warning 或 error。text 沿用 AddonLocalizedText，按目标页当前语言解析为纯文本。',
      presentation: '定位时展开包含落点的 details，滚动到唯一落点并短暂高亮；仅在目标设置页显示提示，不抢焦点。',
      lifecycle: '装载前挂起最新请求；再次主动定位同一键仍生效。状态推送、重复确认及订阅回放不重弹。切页、切换组件或关闭详情时撤下旧反馈。',
      errors: 'open 为 true 表示已发送，不代表宿主已接受。无效载荷或已释放时返回 false；宿主拒收失效代次、停用组件或未登记目标。revealTarget 对非当前目标、不在场元素与已成功定位的请求返回 false。',
    },
    verification: [
      'test/unit/addonPageLoader.test.ts', 'test/unit/addonRuntime.test.ts', 'test/unit/settingsPageHost.test.ts',
      'test/unit/addonSettingsArea.test.ts', 'test/addonApi/publicApiConsumer.ts',
      'test/browser/addonSettingsContext.mjs', 'test/integration/suite/addonT02Cases.ts',
    ],
    introduced: '#792',
  },
  {
    id: 'page-settings-controls',
    group: 'page-sdk',
    title: '自绘设置页的可选控件（settingsControls）',
    layer: 'stable-candidate',
    endpoints: ['settings-page'],
    signatures: [{
      module: 'src/shared/addonSettingsUi.ts',
      symbols: ['AddonSettingsControlsFacet', 'AddonSettingsControl', 'AddonExpandableControl',
        'AddonExpandableSetting', 'AddonSettingStatus', 'AddonResourceItem', 'AddonPermissionItem'],
    }],
    purpose: '自绘页可独立使用或组合展开设置、图文状态、资源行与权限行，也可完全自绘。平台继续管理外壳、作用域、总开关和故障恢复。',
    semantics: {
      modes: '仅设置页。expandable 的开关和收展互不联动，开关写入由组件处理。package 只管理本组件登记的运行资源，普通停用仍可预下载；bundled、tool 不提供下载或移除。',
      presentation: '将 element 挂入组件自己的根；展开行的 content 可放任意控件，element.open 控制展开，update 保留展开状态。缺失资源在 required=false 时用中性状态。',
      localization: '组件文案支持 AddonLocalizedText，动作、状态图标和短文字跟随设置页语言与主题。',
      autoRules: '没有单条授权数据时，使用可选 managePermissions() 直接定位本组件；不构造虚假的权限行，不授予访问权。',
      lifecycle: '资源行装载只核对本地状态；下载、导入和移除由用户触发，移除在宿主确认。dispose 撤下单项，页面释放时回收订阅，旧代次不再触发操作。',
      errors: '下载失败可重试或导入。权限行的 request、revoke 只通知组件，不能替代宿主裁决；管理入口按装载身份定位使用方。组件动作回调异常上报宿主。',
    },
    verification: [
      'test/addonApi/publicApiConsumer.ts', 'test/unit/addonPageLoader.test.ts', 'test/unit/addonWiring.test.ts',
      'test/browser/addonSettingsContext.mjs', 'test/integration/suite/addonT02Cases.ts',
    ],
    introduced: '#799',
  },
  {
    id: 'page-load-protocol',
    group: 'page-sdk',
    title: '页面装载协议（指令与出站消息）',
    layer: 'stable-candidate',
    endpoints: ['editor-page', 'settings-page'],
    signatures: [
      {
        module: 'src/shared/addonPage.ts',
        symbols: ['AddonLoadManifest', 'AddonLoadOutcome', 'AddonLoadFailureReason', 'AddonUnloadOutcome', 'AddonPageDirective', 'AddonPageOutbound'],
      },
    ],
    purpose:
      '宿主与页面之间的装载/卸载/通道/故障消息形状。装载实现细节（作者一般经构建桥间接使用，不直接记忆桥接名）；每 webview 资源独立授权，不复用另一页 URI。',
    semantics: {
      lifecycle: '装载指令携带代次；卸载结果区分 not-loaded / stale-generation / already-released；样式逐条独立装载互不牵连。',
      errors: '五种装载失败原因：already-loaded / script-load-failed / identity-mismatch / no-factory-registered / factory-error（工厂同步异常与 async 工厂 rejection 同归因：按故障释放全部注册并整代次回滚，rejection 迟到则静默丢弃）。',
    },
    verification: ['test/unit/addonPageLoader.test.ts'],
    introduced: '#351（T02）',
  },
  {
    id: 'page-bridge',
    group: 'page-sdk',
    title: 'SDK 构建桥（vsidian-addon-sdk 虚拟模块）',
    layer: 'stable-candidate',
    endpoints: ['editor-page', 'settings-page'],
    signatures: [
      {
        module: 'test/fixtures/addon-v02/sdk/vsidian-addon-sdk.d.ts',
        symbols: ['defineAddonPage', 'currentSdk'],
      },
    ],
    purpose:
      '构建辅助工具提供的作者入口：defineAddonPage 在 IIFE 执行时把工厂推入全局登记表（作者不手写全局变量），currentSdk 读装载器注入槽（仅工厂执行期可靠）。',
    semantics: {
      lifecycle: '构建桥在 esbuild 解析期注入 shim（不是真实 npm 包）；组件产物为独立 IIFE（目标 chrome114——对齐下界宿主 Electron 25 / Chromium 114）。',
      autoRules: '构建桥拒绝 @codemirror/* 值导入（第一道防线）；产物静态标记断言不含 CM6 运行时串（第二道）——组件不得重打包 CM6，须经 sdk.cm6 取得（旧版 sdk.experimental.cm6）。',
    },
    verification: ['test/fixtures/addon-v02/sdk/buildAddon.mjs', 'test/browser/addonPageSdk.mjs'],
    introduced: '#349（V02 验证）、#351（T02 生产化）',
  },
  {
    id: 'document-navigation',
    group: 'page-sdk',
    title: '文档打开与定位（views.openDocument）',
    layer: 'stable-candidate',
    endpoints: ['editor-page'],
    signatures: [{ module: 'src/shared/addonNavApi.ts', symbols: [
      'AddonDocNavLocate', 'AddonDocNavRequest', 'AddonDocNavRejection', 'AddonDocNavResult',
    ] }],
    purpose: '组件提交来源实例、目标路径与互斥定位，由宿主打开 Markdown 或原生文本并报告实际打开与定位结果；不提供任意文件读取面。',
    semantics: {
      modes: '仅编辑器页，Live 与阅读态均可调用；来源可为 main/embed/hover 的有效视图，设置页不提供。',
      coordinates: '目标以来源视图的目标文档目录解析；行号为 1-based 正整数，标题与块 ID 互斥。空 target 为来源文档自身；首次越界不钳末行。CRLF 经 NewlineCoordinator 换算为 LF 行首。',
      lifecycle: '组件身份与代次由 SDK 注入，来源必须仍在当前页面注册表；来源释放、页面重载、代次结束和超时终结在途请求，拒收迟到回包与定位。Markdown 经既有 view.locate/ack 确认，等待面板就绪后重读权威文本。',
      errors: '成功区分 opened 与 located；失败携带 opened 与 invalid-request/no-workspace/escape/not-found/view-disposed/anchor-not-found/out-of-bounds/delivery-failed/error 原因。普通拒绝不触发组件故障，API 不重复弹通知。',
    },
    verification: ['test/unit/addonNavApi.test.ts', 'test/unit/addonDocNav.test.ts', 'test/unit/addonDocNavDelivery.test.ts', 'test/unit/addonViews.test.ts', 'test/browser/addonDocNav.mjs', 'test/integration/suite/addonDocNavCases.ts'],
    introduced: '#543（扩展批次 T03）',
  },
  {
    id: 'suggestions-register',
    group: 'page-sdk',
    title: '输入联想注册（suggestions.register）',
    layer: 'stable-candidate',
    endpoints: ['editor-page'],
    signatures: [{
      module: 'src/shared/addonSuggestions.ts',
      symbols: ['AddonSuggestionsFacet', 'AddonSuggestionRegistration', 'AddonSuggestionContext', 'AddonSuggestionItem', 'AddonSuggestionRegisterResult',
        'AddonSuggestionCause', 'AddonSuggestionTriggerContext', 'AddonSuggestionContainer', 'AddonSuggestionField', 'AddonSuggestionMatch'],
    }],
    purpose: '注册输入联想。组件提供触发条件和候选，平台在实际编辑的 Live 实例显示列表并处理明确确认。',
    semantics: {
      modes: '仅实际聚焦、可编辑的 Live（含引用）。默认单个折叠光标；allowSelection 可接受一个非空选区。多选区、暂停、同步回流、组件写入及 IME 组合期不新开。查询不修改正文。initialSelection 缺省 auto：非空查询预选首行；first 选首个非禁用项，none 不预选。禁用项可浏览和预览，但不能确认。',
      coordinates: '全文 LF、UTF-16、左闭右开。语法容器从外向内，field 不含分隔符。字面量查询取前缀后到光标，替换含前缀的整个字段；正则匹配本行光标左侧末尾，首捕获组或完整匹配为查询。自定义范围须覆盖光标或选区。highlights 相对 label；cursorOffset 相对 insertText，缺省取末尾。',
      autoRules: 'on 默认允许 input、delete、commit（输入法定稿）和 invoke（通用唤起）。enter 只在声明后移入匹配区时触发。shortcut 通过统一快捷键直达，仍校验触发条件；on: [] 时只能直达。同步触发回调返回 true 时替换选区，false 或 null 不匹配。',
      keymap: '同一 purpose 只允许用户选定的来源参加。wikilink、callout 默认内置；替代来源不可用时暂回内置，整项关闭则不回退。不同用途按用户顺序只打开一个，轮换不改顺序，不能绕过直达限制。切换、停用或来源失效取消旧请求。',
      lifecycle: '身份由装载器的组件 ID 和注册局部 ID 组成，名称可本地化。dispose 幂等。组件释放、故障暂停或实例销毁会移除关联面板，过期代次无法注册或提交。',
      errors: '注册失败返回 invalid-registration、duplicate-id 或 released。非法或冲突的专用键命令 ID 属 invalid-registration。触发、查询异常或非法范围、候选由装载器上报组件故障。无可确认项时 Enter/Tab 交给编辑器。',
      history: '方向键只移动高亮，Esc 不改正文。单击或 Enter/Tab 确认经目标视图的原子编辑管线写入，光标随同设置，撤销由宿主负责。',
    },
    verification: ['test/examples/input-behavior/src/emoji.ts', 'test/browser/addonSuggestions.mjs', 'test/integration/suite/addonT15Cases.ts', 'test/unit/addonSuggestions.test.ts', 'test/unit/suggestionPreferences.test.ts', 'test/browser/settingsPage.mjs'],
    introduced: '#865、#869、#872（开发中）',
  },
  {
    id: 'suggestions-actions',
    group: 'page-sdk',
    title: '联想查询、阶段和动作',
    layer: 'stable-candidate',
    endpoints: ['editor-page'],
    signatures: [{
      module: 'src/shared/addonSuggestions.ts',
      symbols: ['AddonSuggestionResult', 'AddonSuggestionQuery', 'AddonSuggestionAction', 'AddonSuggestionEvent', 'AddonSuggestionKeyboard', 'AddonSuggestionCommandContext'],
    }],
    purpose: '输入联想可同步返回候选、异步查询或分帧刷新。按阶段解释按键和候选确认，执行转阶段、连续插入、已有命令、重查或关闭。',
    semantics: {
      modes: '编辑器页可编辑 Live。onKey 默认保留方向键、确认键和字符键的既有行为。event.key 为原键值；event.keyboard 提供只读快照，chord 是规范单段键名或 null。keyPolicy.modified 订阅组合键，search 和 control 分别扩展搜索框和其他控件的监听，组合键跨区域须同时授权。返回 undefined 时保留默认处理。输入法、历史键、Esc、平台轮换与切签、用户编辑绑定优先。',
      coordinates: 'insert 使用触发上下文的完整字段，cursorOffset 相对插入文本（UTF-16）。keepOpen 时从插入后光标开始空查询；stage 只改阶段与查询，不写正文。',
      lifecycle: '初始阶段 main。查询第二参数携带 stage、signal 和 publish。每次重查或转阶段终止旧查询和确认；sessionSignal 跨查询和阶段复用，关闭面板时终止；同查询刷新按 ID 保留手动高亮。确认绑定来源实例、文档本地修订、选区和当前查询，迟到结果失效。命令限同组件同代次的 Live 命令局部 ID，目标为联想来源视图。',
      errors: '仅 ready 和 partial 的真实候选可确认，loading、failed 和空结果不产生可选项。查询可返回 failed 表示本次读取失败；可归因异常上报组件故障，失效代次的异常不影响新会话。',
      history: '明确插入各自单独撤销。高亮、刷新、阶段转换和关闭不产生编辑。单参数、直接返回候选数组的联想无需修改。',
    },
    verification: ['test/fixtures/addon-v02/addon/suggestionSymbols.ts', 'test/browser/suggestionStages.mjs', 'test/unit/addonCommandsRuntime.test.ts', 'test/unit/suggestionKeyboard.test.ts'],
    introduced: '#870（开发中）',
  },
  {
    id: 'suggestions-controls',
    group: 'page-sdk',
    title: '联想搜索、筛选、操作、预览与提示',
    layer: 'stable-candidate',
    endpoints: ['editor-page'],
    signatures: [{
      module: 'src/shared/addonSuggestions.ts',
      symbols: ['AddonSuggestionControls'],
    }],
    purpose: '在标准候选列表中按需组合独立搜索框、单选筛选标签、按钮、纯文本预览和底部提示，不要求实验能力。',
    semantics: {
      modes: '编辑器页 Live。默认保留正文焦点；search.autoFocus 为真时，自动触发也会聚焦面板搜索框。Tab 在控件间移动，输入法组合中不查询或提交。gridNavigation 默认 auto；afterVertical 下先用上下键进入网格，再用四方向键、Home/End 导航，编辑或点击搜索框后恢复光标移动。',
      coordinates: '搜索只改变本次 query，原字段的全文 LF、UTF-16 范围和选区不变。筛选默认选中第一项，查询及动作通过 filter 读取当前标签 ID。',
      lifecycle: '刷新保留输入框与面板焦点。Esc 先收起展开的候选预览，再退出联想；若来源仍有效，取消返回原编辑位置。切到外部控件不抢回焦点。',
      errors: '无高亮或高亮项禁用时 accept 按钮禁用；查询失败不把搜索词写入正文。重复筛选 ID 或不合法的控件声明拒绝注册。',
      history: '搜索、筛选、预览不创建编辑。按钮复用会话动作与候选确认，实际插入仍归目标视图的原子编辑通道。',
    },
    verification: ['test/examples/input-behavior/src/symbolPicker.ts', 'test/browser/addonSuggestionControls.mjs', 'test/integration/suite/addonT15Cases.ts'],
    introduced: '#873（开发中）',
  },
  {
    id: 'wikilink-files',
    group: 'page-sdk',
    title: '双链文件查询与受控确认',
    layer: 'stable-candidate',
    endpoints: ['editor-page'],
    signatures: [{
      module: 'src/shared/addonSuggestions.ts',
      symbols: ['AddonWikilinkQuery', 'AddonWikilinkFile', 'AddonWikilinkFileInfo'],
    }],
    purpose: '选用的双链联想可在实际文件字段中复用内置查询，重排或重新展示候选后委托平台确认。',
    semantics: {
      modes: '编辑器页可编辑 Live。仅选用的 wikilink 用途、单个折叠光标位于有效普通或嵌入双链文件字段时，查询收到 request.wikilink。显示文字、代码与残缺围栏不适用。仅注册不接管。',
      coordinates: 'stage 为 file。from/to 为文件字段的全文 LF、UTF-16 左闭右开边界；query 只含光标左侧文件文字。path 为所属根内相对路径；score、mtimeMs 为排序依据。组件不能指定来源或扩大搜索范围。',
      lifecycle: '调用 files 可传同步变换，返回初始加载状态；后续每帧经 publish 交付。保留原 id 和 wikilink 对象。索引失效、换代、转阶段、来源变化或退出后，旧候选不可确认。',
      errors: '不可用时发布 failed。未选中、伪造、跨实例或过期候选均不能委托写入。组件变换异常按联想故障处理。',
      history: '查询和重排不写正文。onAccept 返回 { kind: "wikilink" } 或使用双链候选的默认确认，按用户内部链接类型和宿主返回的目标写入，保留锚点和手写别名，缺省时补默认别名，表格内转义竖线。来源实例撤销一笔。',
    },
    verification: ['test/fixtures/addon-v02/addon/emojiEditor.ts', 'test/browser/addonSuggestions.mjs', 'test/browser/wikilinkSuggest.mjs', 'test/unit/wikilinkSuggestSession.test.ts', 'test/unit/wikilinkQuery.test.ts'],
    introduced: '#874（开发中）',
  },
  {
    id: 'wikilink-headings',
    group: 'page-sdk',
    title: '双链标题查询与字段转阶段',
    layer: 'stable-candidate',
    endpoints: ['editor-page'],
    signatures: [{
      module: 'src/shared/addonSuggestions.ts',
      symbols: ['AddonWikilinkHeadingInfo', 'AddonWikilinkHeading', 'AddonWikilinkHeadingQuery'],
    }],
    purpose: '沿用宿主标题查询与确认，组件可按行号和级别区分、重排同名标题，无需自行读取文件或拼接锚点。',
    semantics: {
      modes: '选用的双链实现在有效标题字段取得 request.wikilink。stage 为 heading，target 为实际文件字段原文；空 target 表示来源笔记。宿主优先读取已打开文档的未保存正文。',
      coordinates: 'from/to 为标题字段的全文 LF、UTF-16 左闭右开边界；query 仅取光标左侧文字。line 从 1 起，level 为标题级别；duplicate 标识规范化重名风险，不合并候选。',
      lifecycle: 'headings 通过本次 publish 交付结果，重排须保留 id 和原 wikilink 对象。未自定义处理时，#、^、| 沿用字段末确认与中部手动输入语义。重用已有标记，转阶段按实际字段重建查询，旧阶段或失效帧不得写回。',
      errors: '无效目标和读取失败发布 failed。确认重名标题仍写入并提示定位风险；过期或伪造凭据不写入。',
      history: '查询不写正文。确认只替换锚点字段，保留手写别名；省略文件名时不补默认别名。每次明确写入归实际来源文档。',
    },
    verification: ['test/fixtures/addon-v02/addon/emojiEditor.ts', 'test/browser/addonSuggestions.mjs', 'test/browser/wikilinkSuggest.mjs', 'test/unit/wikilinkSuggestSession.test.ts', 'test/unit/wikilinkField.test.ts', 'test/integration/suite/cases.ts'],
    introduced: '#878（开发中）',
  },
  {
    id: 'wikilink-blocks',
    group: 'page-sdk',
    title: '双链块查询与受控补写',
    layer: 'stable-candidate',
    endpoints: ['editor-page'],
    signatures: [{
      module: 'src/shared/addonSuggestions.ts',
      symbols: ['AddonWikilinkBlockInfo', 'AddonWikilinkBlock', 'AddonWikilinkBlockQuery'],
    }],
    purpose: '按当前双链字段检索可引用块，委托平台复用已有 ID 或在明确确认时补写新 ID。',
    semantics: {
      modes: '选用的双链实现在可编辑 Live 的块字段调用 request.wikilink.blocks。stage 为 block，target 为空表示实际来源文档自身。不开放任意跨文档读写。',
      coordinates: 'from/to 是 #^ 后块字段的全文 LF、UTF-16 左闭右开范围，query 取光标左侧。line 为目标内 1 基首行，lineCount 为块行数，blockId 为空表示尚未编号。',
      lifecycle: '查询只读，重排保留原 id 和 wikilink 对象。平台在来源实例、请求、阶段和查询帧内校验候选；全库通知后只在新帧复核同一选择、目标、版本与块时继续；无 ID 时宿主按页面或引用端口复核原目标文档、版本、可写性与候选首行。取消或释放使旧回包失效。',
      errors: '错误或过期凭据不写入。目标变化时重查，补写失败保留输入，不插入未获确认的 ID。放弃未落地的跨文档补写时，按版本、标记和引用守卫尽力撤回。',
      history: '已有 ID 不改目标；同文档新增标记与链接一次撤销。跨文档仅为本次新增 ID 登记因果，撤销时有条件撤回，重做时重核，不能承诺跨文档原子性；不自动保存。',
    },
    verification: ['test/fixtures/addon-v02/addon/emojiEditor.ts', 'test/browser/addonSuggestions.mjs', 'test/unit/textEditorProviderRetention.test.ts', 'test/unit/wikilinkSuggestSession.test.ts', 'test/unit/wikilinkBlockIdCoordinator.test.ts', 'test/integration/suite/wikilinkBlock.ts', 'test/integration/suite/wikilinkEmbed.ts'],
    introduced: '#880（开发中）',
  },
  {
    id: 'suggestion-layout-experimental',
    group: 'page-sdk',
    title: '实验入口：联想分栏与网格（experimental.suggestionLayout）',
    layer: 'experimental',
    experimentalEntry: 'suggestionLayout',
    endpoints: ['editor-page'],
    signatures: [{
      module: 'src/shared/addonSuggestionLayout.ts',
      symbols: ['AddonSuggestionLayout', 'AddonSuggestionLayoutFacet'],
    }],
    purpose: '以嵌套行列重新排列已有平台控件，将候选显示为列表或网格，不需要操作 DOM。',
    semantics: {
      modes: '编辑器页 Live；清单声明 suggestionLayout 的版本范围且兼容后可用。稳定列表与常用控件不要求声明。',
      coordinates: '行列按声明顺序分配空间，窄窗折叠分栏。columns 为最大列数，方向键按实际绘制行移动。搜索框有文字时左右键仍移动插入点。',
      lifecycle: '先用 suggestions.register 登记联想，再用相同局部 ID 登记布局。可按阶段替换布局。单独释放布局会关闭正在使用它的面板，下次回到稳定列表；停用或释放联想时一并回收。',
      errors: '无同代次联想、布局有环、缺少或重复槽位及非法列数返回 invalid-registration；重复挂接返回 duplicate-id，装载已结束返回 released。',
      history: '仅改变展示。搜索、预览和布局切换不修改正文，确认仍经原联想动作通道。',
    },
    verification: ['test/fixtures/addon-v02/addon/symbolGrid.ts', 'test/browser/addonSuggestionLayout.mjs', 'test/integration/suite/addonT02Cases.ts'],
    introduced: '#877（开发中）',
  },
  {
    id: 'suggestion-render-experimental',
    group: 'page-sdk',
    title: '实验入口：联想槽位与面板自绘（experimental.suggestionRender）',
    layer: 'experimental',
    experimentalEntry: 'suggestionRender',
    endpoints: ['editor-page'],
    signatures: [{
      module: 'src/shared/addonSuggestionLayout.ts',
      symbols: ['AddonSuggestionSlot', 'AddonSuggestionFrame', 'AddonSuggestionMount', 'AddonSuggestionRenderFacet'],
    }],
    purpose: '在隔离容器内重绘单个控件、候选列表或整个联想面板内部。',
    semantics: {
      modes: '编辑器页 Live，须在清单声明兼容的 suggestionRender 版本。布局、预览与自绘分别授权。',
      coordinates: '只操作 root 内的 DOM 与样式；平台负责锚点、外框、Esc 与轮换。组合输入期间不接受自绘提交。',
      lifecycle: '用已注册联想的局部 ID 绑定一个槽。每次打开挂载一次，查询、阶段和高亮变化时重绘。关闭时 signal 终止；单独释放自绘会关闭使用中的面板，下次回到稳定控件。',
      errors: '非同代次联想、无此槽或非函数返回 invalid-registration；重复挂接返回 duplicate-id，已卸载返回 released。挂载或绘制异常关闭会话并报告组件故障。',
      history: '绘制与搜索不修改正文。当前帧的真实点击或按键按候选 ID 交回原确认路径，不允许过期帧提交。',
    },
    verification: ['test/fixtures/addon-v02/addon/colorPicker.ts', 'test/browser/addonSuggestionLayout.mjs', 'test/integration/suite/addonT02Cases.ts'],
    introduced: '#879（开发中）',
  },
  {
    id: 'suggestion-cell-experimental',
    group: 'page-sdk',
    title: '实验入口：原生联想候选内容自绘（experimental.suggestionCell）',
    layer: 'experimental',
    experimentalEntry: 'suggestionCell',
    endpoints: ['editor-page'],
    signatures: [{
      module: 'src/shared/addonSuggestionLayout.ts',
      symbols: ['AddonSuggestionCellRenderer', 'AddonSuggestionCellFacet'],
    }],
    purpose: '在原生列表和网格内逐项绘制富内容，保留平台的焦点、导航、高亮、滚动和确认。',
    semantics: {
      modes: '仅编辑器页 Live，清单须独立声明兼容的 suggestionCell 版本。未授权时仍可使用原生候选。',
      coordinates: 'render(root, item, signal) 仅操作该项隔离根。组件内容不参与焦点和点击，原生选项由平台保留可访问名称。',
      lifecycle: '同代次自有联想先注册再挂接。行重建或会话关闭时逐项终止 signal；单独释放挂接关闭使用中的面板。',
      errors: '无效目标、非函数、与 list 或 panel 槽自绘冲突返回 invalid-registration；重复挂接返回 duplicate-id，已卸载返回 released。可与 preview 槽共存。同步绘制异常关闭会话并上报。',
      history: '绘制不写正文，确认仍经过原联想和目标实例。',
    },
    verification: ['test/addonApi/publicApiConsumer.ts', 'test/fixtures/addon-v02/addon/suggestionLayout.ts', 'test/browser/addonSuggestionLayout.mjs', 'test/unit/suggestionKeyboard.test.ts', 'test/integration/suite/addonT02Cases.ts'],
    introduced: 'API 1.12.0（开发中）',
  },
  {
    id: 'views-editor',
    group: 'page-sdk',
    title: '统一视图与编辑面（views / editor）',
    layer: 'stable-candidate',
    endpoints: ['editor-page'],
    signatures: [
      {
        module: 'src/shared/addonEditApi.ts',
        symbols: ['AddonViewsFacet', 'AddonViewHandle', 'AddonViewInfo', 'AddonViewEditorFacet', 'AddonEditorSnapshot', 'AddonSelectionRange', 'AddonApplyEditsRequest', 'AddonApplyEditsResult', 'AddonEditRejection', 'AddonEditCredential'],
      },
    ],
    purpose:
      '主正文、嵌入内部 Live 与悬停引用共用统一句柄：枚举/订阅实例、读取快照、提交文本修饰（默认原子或显式 joinPrevious）、选区与定位。操作始终归当前目标文档——在引用 B 中编辑不误改父文档 A。',
    semantics: {
      modes: 'live 可写、reading 只读；hover 恒只读（写入拒 read-only）；embed 句柄身份为宿主 occurrence 序号。',
      coordinates: '全文 UTF-16 code unit 偏移、页面全程 LF（宿主适配器负责行尾转换）；快照含页面未确认输入——revision 标记覆盖「宿主版本未变但页面有未确认输入」的窗口。',
      selection: 'applyEdits 提交后选区双形态（#498）：单对象 = 单选区（旧形态，既有组件零迁移）；数组 = 多光标回设——多 ranges 随文本事务同笔原子生效（不坍缩其余光标），主光标 = 数组首项（对齐 setSelection；乱序输入经 CM6 归一化排序，mainIndex 随首项重定位），空数组拒绝 invalid-request；缺省不携带则保持实例现有选区重定位。边界校验逐 range 覆盖（docLength + growth 上界，越界整体拒绝）。行为修饰计划（AddonBehaviorInputPlan.selection）同形态透传。',
      lifecycle: '来源身份由 SDK 注入（opId 按装载代次生成），作者请求结构上不携带身份字段——不能冒充其他组件。',
      errors: '八种可辨认拒绝：view-disposed / read-only / suspended / stale-snapshot / history-boundary / conflict / error / invalid-request。旧快照不自动重试（内核输入重定位逻辑不适用于 API 提交）。',
      history: 'atomic（缺省）= 独立撤回边界；joinPrevious = 随同目标上次原子操作撤回，无可确认前项时拒绝（history-boundary 四种形态：空日志/仅外来/组顶被打断/映射失配）。撤销与重做归宿主文本管线。',
    },
    verification: ['test/unit/addonEditApi.test.ts', 'test/unit/addonViews.test.ts', 'test/unit/liveInstance.test.ts', 'test/integration/suite/addonT06Cases.ts', 'test/browser/addonT06EditHost.mjs', 'test/integration/suite/addonHistoryCases.ts'],
    introduced: '#355（T06）',
  },
  {
    id: 'suggestion-preview-experimental',
    group: 'page-sdk',
    title: '实验入口：输入联想正文临时预览（experimental.suggestionPreview）',
    layer: 'experimental',
    experimentalEntry: 'suggestionPreview',
    endpoints: ['editor-page'],
    signatures: [
      { module: 'src/shared/addonSuggestions.ts', symbols: [
        'AddonSuggestionPreviewFacet', 'AddonSuggestionPreviewRenderer', 'AddonSuggestionPreview',
      ] },
      { module: 'src/host/addons/addonRegistry.ts', symbols: ['ADDON_EXPERIMENTAL_SUGGESTION_PREVIEW_VERSION'] },
    ],
    purpose: '随当前高亮在正文显示候选插入文字或 Callout 类型的图标与配色，保留原输入。',
    semantics: {
      modes: '仅编辑器页、可编辑 Live。须在组件清单声明 suggestionPreview 且兼容宿主实验版本，稳定联想无此要求。',
      coordinates: '在该实例当前字段末尾显示，坐标不变。text 使用 insertText 纯文本，callout 使用指定类型，返回 null 不显示。',
      lifecycle: 'register 在同组件同代次的联想注册后调用。高亮变化时同步取描述；重查、失效、退出、切换或故障自动清除。单独 dispose 只撤下预览。',
      errors: '无对应联想或非法回调返回 invalid-registration，重复绑定返回 duplicate-id，代次结束返回 released。回调异常或非法描述按组件故障处理。',
      history: '预览不改源文、选区、脏状态、保存、导出和历史。确认仍只通过原联想动作提交。',
    },
    verification: ['test/addonApi/publicApiConsumer.ts', 'test/unit/addonSuggestions.test.ts', 'test/browser/addonSuggestions.mjs', 'test/integration/suite/addonT02Cases.ts'],
    introduced: '#876（实验 1.0.0，待首发）',
  },
  {
    id: 'page-cm6',
    group: 'page-sdk',
    title: '共享 CM6 运行时（sdk.cm6）',
    layer: 'stable-candidate',
    endpoints: ['editor-page'],
    signatures: [
      {
        module: 'src/shared/addonPage.ts',
        symbols: ['AddonCm6Runtime', 'AddonCm6LanguageRuntime'],
      },
    ],
    purpose: '使用本页 CM6 的 state 和 view 构造扩展，与生产编辑器共享构造器。不得自行打包 CM6 或直接值导入 @codemirror/*。',
    semantics: {
      language: 'language 只提供 syntaxTree、ensureSyntaxTree、syntaxTreeAvailable，不开放注册。Live 的 Markdown 树由内核管理，行类型和行内标记请查询 sdk.syntax。',
      keymap: '普通键位在平台未处理时接手；Prec.high 可抢先并以 false 落穿。撤销、重做、Esc 和宿主快捷键由平台保留。组件自行注册的 CM6 键位不进入统一快捷键管理。',
    },
    verification: [
      'test/unit/addonPageLoader.test.ts',
      'test/browser/addonPageSdk.mjs',
      'test/addonApi/publicApiConsumer.ts',
      'test/unit/addonApiRefGen.test.ts',
    ],
    introduced: 'API 1.11.0 转正（待发布，#857）',
  },
  {
    id: 'page-heading-fold',
    group: 'page-sdk',
    title: '标题折叠查询与命令（sdk.headingFold）',
    layer: 'stable-candidate',
    endpoints: ['editor-page'],
    signatures: [
      {
        module: 'src/shared/addonFoldApi.ts',
        symbols: [
          'AddonHeadingFoldSpan',
          'AddonHeadingFoldOperation',
          'AddonHeadingFoldApplyOptions',
          'AddonHeadingFoldRejection',
          'AddonHeadingFoldQueryResult',
          'AddonHeadingFoldCommandResult',
          'AddonHeadingFoldFacet',
        ],
      },
    ],
    purpose: '用 folds 查询已折叠区间，foldable 查询可折叠区间，apply、foldAt 和 unfoldAt 操作标题折叠。',
    semantics: {
      modes: '按 sdk.views 实例 ID 访问可编辑 Live 视图。折叠按实例独立，不写回、不进撤销栈、不跨会话持久化。',
      coordinates: 'LF 全文 UTF-16 偏移；key 为标题行首。全文替换清空折叠，增量编辑映射已有键。',
      errors: '失效、只读、无效请求分别拒绝为 view-disposed、read-only、invalid-request。',
    },
    verification: [
      'test/unit/addonFoldApi.test.ts',
      'test/unit/addonHeadingFoldApi.test.ts',
      'test/browser/addonHeadingFold.mjs',
      'test/addonApi/publicApiConsumer.ts',
      'test/unit/addonApiRefGen.test.ts',
    ],
    introduced: 'API 1.11.0 转正（待发布，#857）',
  },
  {
    id: 'page-view-identity',
    group: 'page-sdk',
    title: '视图身份反查（sdk.viewIdentity）',
    layer: 'stable-candidate',
    endpoints: ['editor-page'],
    signatures: [
      {
        module: 'src/shared/addonEditApi.ts',
        symbols: ['AddonViewIdentityFacet'],
      },
    ],
    purpose: '在扩展或键位回调中用 instanceIdOf 将 CM6 EditorView 换成 sdk.views 使用的实例 ID。',
    semantics: {
      lifecycle: '主正文为 main，嵌入实例为 embed:<hostId>。未装配身份的视图返回 null；反查结果不保证视图仍存活。',
    },
    verification: [
      'test/unit/addonPageLoader.test.ts',
      'test/unit/liveInstance.test.ts',
      'test/unit/addonRegistry.test.ts',
      'test/addonApi/publicApiConsumer.ts',
      'test/unit/addonApiRefGen.test.ts',
    ],
    introduced: 'API 1.11.0 转正（待发布，#857）',
  },
  {
    id: 'page-syntax',
    group: 'page-sdk',
    title: '行类型与行内标记查询（sdk.syntax）',
    layer: 'stable-candidate',
    endpoints: ['editor-page'],
    signatures: [
      {
        module: 'src/shared/addonSyntaxApi.ts',
        symbols: [
          'AddonSyntaxLineKind',
          'AddonSyntaxInlineKind',
          'AddonSyntaxRejection',
          'AddonSyntaxLineJudge',
          'AddonSyntaxInlineJudge',
          'AddonSyntaxLineTypeResult',
          'AddonSyntaxInlineResult',
          'AddonSyntaxFacet',
        ],
      },
    ],
    purpose: '用 lineTypeAt 查询行类型，inlineAt 查询行内标记。依赖公开 kind 枚举做判断；nodeNames 只用于诊断，不承诺节点名稳定。',
    semantics: {
      modes: '按 sdk.views 实例 ID 查询可编辑 Live 视图，不写入正文，不暴露树或节点句柄。',
      coordinates: 'pos 为 LF 全文 UTF-16 非负整数偏移。',
      errors: '失效、只读、无效请求分别拒绝为 view-disposed、read-only、invalid-request。',
    },
    verification: [
      'test/unit/addonSyntaxApi.test.ts',
      'test/unit/addonSyntaxSdk.test.ts',
      'test/unit/addonRegistry.test.ts',
      'test/addonApi/publicApiConsumer.ts',
      'test/unit/addonApiRefGen.test.ts',
    ],
    introduced: 'API 1.11.0 转正（待发布，#857）',
  },
  {
    id: 'page-host-settings',
    group: 'page-sdk',
    title: '宿主设置白名单读取（sdk.hostSettings）',
    layer: 'stable-candidate',
    endpoints: ['editor-page'],
    signatures: [
      {
        module: 'src/shared/addonHostSettingsApi.ts',
        symbols: [
          'ADDON_HOST_SETTING_KEYS',
          'AddonHostSettingKey',
          'AddonHostSettingValue',
          'AddonHostSettingsRejection',
          'AddonHostSettingGetResult',
          'AddonHostSettingsFacet',
          'addonHostSettingGet',
        ],
      },
    ],
    purpose: 'get 按 ADDON_HOST_SETTING_KEYS 白名单读取宿主设置（如 editor.readingBreaks），不提供任意配置访问。',
    semantics: {
      lifecycle: '每次同步读取最新已送达的设置快照，与 Live 或阅读模式无关。',
      errors: '白名单外键拒绝为 invalid-key，已卸载组件的迟到读取拒绝为 view-disposed。',
    },
    verification: [
      'test/unit/addonHostSettingsApi.test.ts',
      'test/unit/addonHostSettingsSdk.test.ts',
      'test/unit/addonRegistry.test.ts',
      'test/browser/addonHostSettings.mjs',
      'test/addonApi/publicApiConsumer.ts',
      'test/unit/addonApiRefGen.test.ts',
    ],
    introduced: 'API 1.11.0 转正（待发布，#857）',
  },
  {
    id: 'cm6-experimental',
    group: 'page-sdk',
    title: '实验入口：共享 CM6 运行时（experimental.cm6）',
    layer: 'experimental',
    experimentalEntry: 'cm6',
    endpoints: ['editor-page'],
    signatures: [
      {
        module: 'src/shared/addonPage.ts',
        symbols: ['AddonCm6Runtime', 'AddonCm6LanguageRuntime'],
      },
    ],
    purpose:
      '页面 bundle 自构造的 CM6 模块命名空间（state 与 view）与语法树读取子集（language，#406 起），与生产控制器共享同一实例（构造器身份一致）。供高级扩展登记真正的 CM6 Extension 与做基于语法树的行类型判定。',
    semantics: {
      lifecycle: '仅编辑器页提供（设置页 undefined）；使用前须在清单 experimental 声明 cm6 兼容范围，且范围含宿主提供的入口版本才判兼容。',
      language: 'language 只暴露 syntaxTree / ensureSyntaxTree / syntaxTreeAvailable 三个读树函数（最小暴露集合的单一裁剪点在装载器的 addonCm6LanguageSubset）——LRLanguage / foldGutter / indentUnit 等注册类成员不纳入，addon 不应借实验入口注册语言或改全局语言配置；树与节点类型经 type-only 导入消费（构建桥允许）。已知边界：live 编辑器的 markdown 语法树是内核私有增量解析（不经 @codemirror/language 的 language facet 装配），syntaxTree 在 live 状态上恒为未解析空树——行类型判定类需求不能依赖本入口，平台级树查询能力另行评估。',
      keymap: '#402 按键拦截优先级契约（实验层）：扩展槽为平台扩展数组末位——普通 keymap 在平台情境链（Tab 三段/列表续行等）不处理时落空接手；Prec.high 为抢先层（可替代平台键位，返回 false 落穿）；撤销/重做（Mod-z / Shift-Mod-z / Mod-y）是 Prec.highest 的平台保留键闸、在扩展序上先于附加组件槽——addon 用 Prec.highest 也不可越过；Esc 与宿主级快捷键不开放抢先；多组件同层按装载顺序仲裁；实验层 keymap 不进统一快捷键管理，用户关闭 = 停用组件。',
      errors: '宿主未提供该入口或版本不符时整个组件判不兼容（experimental-unsupported / experimental-incompatible）——不是运行期降级。',
    },
    verification: ['test/unit/addonPageLoader.test.ts', 'test/browser/addonPageSdk.mjs'],
    introduced: '#349（V02）、#351（T02 登记候选版本）、#406（language 语法树子集）',
  },
  {
    id: 'heading-fold-experimental',
    group: 'page-sdk',
    title: '实验入口：标题折叠查询与命令（experimental.headingFold）',
    layer: 'experimental',
    experimentalEntry: 'headingFold',
    endpoints: ['editor-page'],
    signatures: [
      {
        module: 'src/shared/addonFoldApi.ts',
        symbols: [
          'AddonHeadingFoldSpan',
          'AddonHeadingFoldOperation',
          'AddonHeadingFoldApplyOptions',
          'AddonHeadingFoldRejection',
          'AddonHeadingFoldQueryResult',
          'AddonHeadingFoldCommandResult',
          'AddonHeadingFoldFacet',
        ],
      },
    ],
    purpose:
      '页面 SDK 的标题折叠实验入口（sdk.experimental.headingFold，#410）：按 views 面实例 ID 查询有效折叠区间（folds）与可折叠区间全集（foldable），并执行折叠命令（apply 五操作、foldAt/unfoldAt 按区间键批量组合、foldAll 可 upToLevel 参数化）。折叠本体随 #409 落地（Live 实例的 CM6 StateField）；查询消费本体派生视图（不复制派生逻辑），命令直传本体五操作执行体——编程触发与用户触发同链路（effect 直驱，无 DOM-only 路径）。',
    semantics: {
      modes: 'Live-only（#409 定案阅读模式不开放）：reading 态主正文与 hover 只读视图一律 read-only 拒绝；设置页不提供该入口。实例按 views 面句柄寻址（main / embed occurrence 键），折叠态随实例独立；keymap/扩展回调拿到 CM6 view 时经 experimental.viewIdentity.instanceIdOf 反查实例 ID（#426，不依赖扩展槽装配范围推定）。',
      coordinates: '全文 UTF-16 code unit 偏移、页面全程 LF。span = { key（标题起始行行首）、level（ATX 1–6 / Setext 1–2）、hideFrom（标题块行尾）、hideTo（下一级别 ≤ 自身的标题行首或文档末尾）}；序列化面不含标题文本摘要（大文档保持精简——作者可从快照 text 与 key 对应标题行自取）。',
      lifecycle: '折叠是视图态（零写回、不 dirty、不进撤销栈、不跨会话持久化）；全文替换显式清空、编辑时键随增量映射（#409 本体语义）。原始键集不对外——folds 是「折叠键 ∩ 可折叠标题键」的有效派生视图，脱靶键经此过滤天然无行为（foldAt/unfoldAt 的脱靶键静默忽略；applied = 有效折叠区间前后变化数）。#426 起 folds 与 foldable 共享同一 doc 版本的派生缓存（调用成本为 O(标题数) 过滤而非全文档重扫；返回逐项拷贝，组件侧变异不污染缓存），按键热路径消费无需自建行门槛节流。组件代次终结后的迟到调用拒绝 view-disposed。',
      errors: '三种可辨认拒绝：view-disposed / read-only / invalid-request（upToLevel 仅 foldAll 接受且须为 1–6 整数；区间键须为非负整数）。使用前须在清单 experimental 声明 headingFold 兼容范围；宿主未提供该入口或版本不符时整个组件判不兼容（experimental-unsupported / experimental-incompatible）——不是运行期降级。',
    },
    verification: ['test/unit/addonFoldApi.test.ts', 'test/unit/addonHeadingFoldApi.test.ts', 'test/browser/addonHeadingFold.mjs'],
    introduced: '#410',
  },
  {
    id: 'view-identity-experimental',
    group: 'page-sdk',
    title: '实验入口：视图身份反查（experimental.viewIdentity）',
    layer: 'experimental',
    experimentalEntry: 'viewIdentity',
    endpoints: ['editor-page'],
    signatures: [
      {
        module: 'src/shared/addonEditApi.ts',
        symbols: ['AddonViewIdentityFacet'],
      },
    ],
    purpose:
      '页面 SDK 的视图身份反查面（sdk.experimental.viewIdentity，#426）：CM6 EditorView → views 面实例 ID。keymap/扩展回调拿到的是 view，按实例 ID 寻址的 API（headingFold 查询与命令等）经此换算——不再依赖「扩展槽仅挂主正文 Live 实例」的装配范围推定（该装配范围契约见开发指南「视图身份与扩展槽」）。',
    semantics: {
      lifecycle: '身份承载于 Live 实例的 CM6 StateField，注册进视图注册表时写入（main 恒 main；embed 为 embed:<hostId>）；实例销毁随 state 消亡。未装配身份的 view（非平台实例或尚未注册）返回 null——组件据此自判。方法为闭包实现，无 this 依赖（解构裸传安全；SDK 各面通用的接收者绑定约束见开发指南）。',
      errors: '使用前须在清单 experimental 声明 viewIdentity 兼容范围；宿主未提供该入口或版本不符时整个组件判不兼容（experimental-unsupported / experimental-incompatible）——不是运行期降级。',
    },
    verification: ['test/unit/addonPageLoader.test.ts', 'test/unit/liveInstance.test.ts', 'test/unit/addonRegistry.test.ts'],
    introduced: '#426',
  },
  {
    id: 'syntax-experimental',
    group: 'page-sdk',
    title: '实验入口：行类型与行内标记查询（experimental.syntax）',
    layer: 'experimental',
    experimentalEntry: 'syntax',
    endpoints: ['editor-page'],
    signatures: [
      {
        module: 'src/shared/addonSyntaxApi.ts',
        symbols: [
          'AddonSyntaxLineKind',
          'AddonSyntaxInlineKind',
          'AddonSyntaxRejection',
          'AddonSyntaxLineJudge',
          'AddonSyntaxInlineJudge',
          'AddonSyntaxLineTypeResult',
          'AddonSyntaxInlineResult',
          'AddonSyntaxFacet',
        ],
      },
    ],
    purpose:
      '页面 SDK 的行类型/行内标记位置查询面（sdk.experimental.syntax，#433，#408 B+ 形态落定）：光标驱动的单点查询，供输入行为类组件判定当前位置语义（替代组件自带的全文档文本扫描）。live 树对 frontmatter 反语义（HorizontalRule/SetextHeading2）、公式零语义（皆 Paragraph），查询面在平台侧组合三条常驻管线（增量树 + frontmatter 区间缓存 + 跨行公式块表）给出平台自有枚举——不暴露树/节点句柄，不把 Lezer 节点名变成事实契约。',
    semantics: {
      modes: 'Live-only：reading 态主正文与 hover 只读视图一律 read-only 拒绝；设置页不提供该入口。实例按 views 面句柄寻址，与 headingFold 同款；keymap/扩展回调可经 viewIdentity.instanceIdOf 反查实例 ID。',
      coordinates: '全文 UTF-16 code unit 偏移、页面全程 LF。pos 为非负整数（否则 invalid-request；形状校验在边界拒绝之后——视图不在场或非 Live 时先折 view-disposed / read-only）；超出文档长度时钳制到文末（行尾是合法光标位）。',
      lifecycle: '位置驱动单点查询（µs 级：三管线常驻快照 + 单行扫描），无全树 iterate 形态；查询零写回。行类型判定链：frontmatter 区间（行级，树上反语义先拦截）→ 跨行公式块表（块级代码上下文内不命中——块表是纯文本扫描，围栏/缩进代码内 $$ 是字面，与 live 渲染抑制同口径；公式块内容含行内代码 span 不受影响）→ 树链枚举（code（围栏与缩进代码）> table > heading > list > quote，嵌套组合取先命中者）→ 单行闭合块 $$x$$（独占一行）→ 兜底 text。行内标记判定链：frontmatter → none（源码态）→ InlineCode → code → 其余代码上下文 → none（$ 为字面）→ 公式块表/当前行扫描 → formula → 兜底 none。',
      errors: '三种可辨认拒绝：view-disposed / read-only / invalid-request（pos 须为非负整数）。使用前须在清单 experimental 声明 syntax 兼容范围；宿主未提供该入口或版本不符时整个组件判不兼容（experimental-unsupported / experimental-incompatible）——不是运行期降级。nodeNames 为诊断载荷，显式声明非稳定、不构成兼容承诺（节点名随解析器升级变化）。',
    },
    verification: ['test/unit/addonSyntaxApi.test.ts', 'test/unit/addonSyntaxSdk.test.ts', 'test/unit/addonRegistry.test.ts'],
    introduced: '#433',
  },
  {
    id: 'host-settings-experimental',
    group: 'page-sdk',
    title: '实验入口：宿主设置白名单读取（experimental.hostSettings）',
    layer: 'experimental',
    experimentalEntry: 'hostSettings',
    endpoints: ['editor-page'],
    signatures: [
      {
        module: 'src/shared/addonHostSettingsApi.ts',
        symbols: [
          'ADDON_HOST_SETTING_KEYS',
          'AddonHostSettingKey',
          'AddonHostSettingValue',
          'AddonHostSettingsRejection',
          'AddonHostSettingGetResult',
          'AddonHostSettingsFacet',
          'addonHostSettingGet',
        ],
      },
    ],
    purpose:
      '页面 SDK 的宿主设置读取面（sdk.experimental.hostSettings，#457）：按显式白名单读宿主设置的当前生效值（首项 editor.readingBreaks——阅读渲染宽松换行，#423），供组件按宿主行为决定自身门控（如 easy-typing 严格换行三模式）。不开放任意 configuration 全量读取——读取范围收敛是本入口的存在前提。',
    semantics: {
      modes: '仅编辑器页提供（设置页不提供该入口）；不按视图模式门控——设置值与 live/reading 视图状态无关。',
      lifecycle: '拉取式快照：每次 get 经快照读取器取最新值（数据源为编辑器面板的设置快照缓存，settings.snapshot/settings.changed 到达即更新）——宿主保存热更后下次 get 即新值，无需重开面板。首版不提供 onDidChange 推送通知（#457 评估定案：门控类消费只需读当前值；需即时感知时在输入回调中重读）。快照未达或键缺失回定义表默认值（与宿主渲染的缺键口径一致）。与宿主一致性：值来自宿主设置快照投影，无独立合成层——host settings 为 globalState 单层（无工作区覆盖层），透传即与宿主完全一致。',
      errors: '两种可辨认拒绝：invalid-key（白名单外键——读取范围收敛，不静默 undefined）/ view-disposed（组件代次已终结的迟到调用）。使用前须在清单 experimental 声明 hostSettings 兼容范围；宿主未提供该入口或版本不符时整个组件判不兼容（experimental-unsupported / experimental-incompatible）——不是运行期降级。',
    },
    verification: [
      'test/unit/addonHostSettingsApi.test.ts',
      'test/unit/addonHostSettingsSdk.test.ts',
      'test/unit/addonRegistry.test.ts',
      'test/browser/addonHostSettings.mjs',
    ],
    introduced: '#457',
  },
  {
    id: 'ref-views-popup',
    group: 'page-sdk',
    title: '只读引用浮窗请求（refViews）',
    layer: 'stable-candidate',
    endpoints: ['editor-page'],
    signatures: [
      {
        module: 'src/shared/addonRefViews.ts',
        symbols: ['AddonRefAnchor', 'AddonRefTargetSpec', 'AddonRefPopupRequest', 'AddonRefPopupHandle', 'AddonRefPopupRejection', 'AddonRefPopupOutcome', 'AddonSdkRefViewsFacet', 'isAddonRefTargetSpec', 'buildAddonRefHoverTarget'],
      },
    ],
    purpose:
      '组件请求内核只读引用浮窗（T05 #544，规格 addon-reference-views.md）：在触发文字或自有控件旁打开目标引用浮窗，获取本次请求的关闭句柄。宿主复用 hoverDocAccess/refContent 的来源、准入、读取、租约与刷新链——组件不重新实现内容渲染，也不因请求呈现取得写目标文档的能力。',
    semantics: {
      modes: '仅编辑器页提供（设置页为 undefined）。缺省鼠标语义（零抢焦点、移出延迟关闭、单页单浮窗经 popupMutex 仲裁）；keyboard:true 显式键盘请求复用既有键盘浮窗路径（焦点进入可操作域，Esc 关闭后归还原有效焦点）。不经悬停总开关（#298 门控的是鼠标悬停触发规则——显式请求面不改写它）。',
      coordinates: '目标 = 根内路径 + 可选互斥锚点（heading 标题原文 / block 块 ID / line 1-based 行号 / range 1-based 闭区间行范围）。结构化目标在平台侧合成双链目标原文（buildAddonRefHoverTarget），走既有三形态解析——Markdown 用全文/标题/块语义（line/range 锚点按标题原文解析，缺失即真实失败，不引入 fragment 新语法）；非 Markdown 文本走 refText 的 #line=/#range= 与 REF_TEXT_LIMITS 准入。来源实例（views 面 ID：main/embed/hover）决定解析语境——B 中的相对路径按 B 目录，不误用父文档 A（请求带 addonSource，宿主校验成员资格为本面板文档或已送达目标，不接受任意 URI）。',
      lifecycle: '单页单浮窗：新请求替换旧请求，旧句柄随之失效（close 返回 false，不误关后来的浮窗）；迟到回包经 reqId/instanceId 配对守卫丢弃。句柄 close/isActive 只认本请求的浮窗实例身份。触发位置脱树、Esc、既有关闭动作、组件停用/故障/代次释放、页面结束均释放实例；pending 请求以 view-disposed 终结。所创建实例及递归内容恒只读（复用错误视图、刷新与释放链；T06 组件容器嵌入复用同一目标访问与来源语义）。',
      errors: '普通拒绝与真实失败分开：invalid-request（形状/触发位置非法——不创建空浮窗）/ view-disposed（来源实例不在场或请求被关闭）/ released（组件代次终结）/ HoverPreviewFailReason 透传（not-found / escape 越界 / anchor-invalid / anchor-missing / file-too-large / budget 等——浮窗同时以现有错误分态就地显示真实原因）。目标失败不折叠为 not-found。',
    },
    verification: [
      'test/unit/addonRefViews.test.ts',
      'test/unit/addonRefViewsRuntime.test.ts',
      'test/unit/addonRefViewsPopup.test.ts',
      'test/unit/embedRecursiveLive.test.ts',
      'test/unit/documentSessionRefViews.test.ts',
      'test/unit/addonPageLoader.test.ts',
      'test/browser/addonRefViews.mjs',
      'test/integration/suite/addonRefViewsCases.ts',
    ],
    introduced: '#544（T05）',
  },
  {
    id: 'ref-views-embed',
    group: 'page-sdk',
    title: '只读引用组件容器嵌入（refViews.mountEmbed）',
    layer: 'stable-candidate',
    endpoints: ['editor-page'],
    signatures: [
      {
        module: 'src/shared/addonRefViews.ts',
        symbols: ['AddonRefEmbedRequest', 'AddonRefEmbedHandle', 'AddonRefEmbedRejection', 'AddonRefEmbedOutcome', 'isAddonRefEmbedRequest'],
      },
    ],
    purpose:
      '组件在自有容器挂载内核只读引用子根（T06 #545，规格 addon-reference-views.md §6）：sdk.refViews.mountEmbed 把内核引用卡片（与正文 ![[…]] 嵌入同款装配）挂进本组件已取得的面板内容根或渲染内容根（可为其后代），复用成熟的内容展示与既有目标访问链（来源解析/只读能力/预算/订阅/释放），不重新实现渲染，也不因请求呈现取得写目标文档的能力。本请求零正文写入、零撤销项——插入 ![[…]] 仍由既有编辑 API 显式执行。',
    semantics: {
      modes: '仅编辑器页提供（设置页为 undefined）。容器须为本组件已取得的面板内容根（ui.registerPanel 的内容根）或渲染内容根（renderers.register 生效容器的后代）——正文根、其他组件容器与平台管理的引用子根内容一律 invalid-request（不建子根，不猜测位置）。内核卡片观感与正文嵌入同源（引用竖条/限高同规则），呈现在组件容器内不接管正文与其他组件容器。',
      coordinates: '目标与来源语义和 requestPopup 完全同源（同一目标合成器与 addonSource 来源覆盖——R-U02 的 B 目录解析、行号/范围/大小准入沿既有规则）。多处同目标挂载共享解析缓存（读取数据层），但每次挂载有独立 occurrence——实例、滚动与属性展示状态互不共享，一处释放不销毁其他同目标挂载。',
      lifecycle: 'promise 在首次读取结局落定时兑现：内容装载成功 → ok + 释放句柄；目标解析/读取/锚点/准入失败 → 失败原因（子根留在场以既有错误分态就地显示，随组释放）。释放触发整组（句柄 release、容器/外层面板/渲染根卸载或脱树、组件停用/故障/代次终结、页面结束）：订阅 unwatch、预算与内容实例彻底终结，pending 以 view-disposed 终结，迟到回包不重挂不复活缓存。重复挂载同一容器（含错误分态挂载）→ duplicate-mount，先释放旧实例才可重挂。目标更新沿既有 watch 通道静默刷新；删除/失效按现有引用视图分态就地显示（R-U11），失效不生成新写会话。所创建引用树及递归内容恒只读（readOnly 逐层传递——模式切换/保存/编辑入口不出现或不生效，不能借父 Live 或历史模式获得写端口）。',
      errors: '自有拒绝与浮窗同族另加容器占位冲突：invalid-request（形状/容器脱树或非本组件所有/容器在引用子根内）/ view-disposed（来源实例不在场、页面会话缺失，或结局落定前挂载被释放）/ duplicate-mount（容器已被有效挂载占用）/ released（组件代次终结）；HoverPreviewFailReason 透传（not-found / anchor-invalid / file-too-large / budget 等——真实原因就地显示，不折叠为 not-found）。',
    },
    verification: [
      'test/unit/addonRefViews.test.ts',
      'test/unit/addonRefViewsEmbed.test.ts',
      'test/unit/addonRefViewsEmbedCard.test.ts',
      'test/unit/embedCardCssContract.test.ts',
      'test/unit/addonPageLoader.test.ts',
      'test/browser/addonRefViewsEmbed.mjs',
      'test/integration/suite/addonRefViewsCases.ts',
    ],
    introduced: '#545（T06）',
  },
  {
    id: 'markdown-embed-preview',
    group: 'page-sdk',
    title: '全文 Markdown 嵌入预览（refViews.registerMarkdownPreview）',
    layer: 'stable-candidate',
    endpoints: ['editor-page'],
    signatures: [
      { module: 'src/shared/addonRefViews.ts', symbols: ['AddonMarkdownPreviewTarget', 'AddonMarkdownPreviewProvider'] },
    ],
    purpose: '组件为已经读取的特定 Markdown 格式提供只读预览，复用正文嵌入卡的文件解析、布局、预算和更新通道。',
    semantics: {
      modes: 'Live 和阅读态正文全文嵌入共用；不接管标题、块或行号定位、悬停浮窗和原文件的默认编辑器。匹配后嵌入内部不再建立编辑端口。',
      coordinates: '目标包含内核已解析的宿主绝对 fsPath、展示用 relPath 及当前 Markdown 全文；普通文档继续走内置呈现。',
      lifecycle: '每组件每页至多登记一个提供者，同一目标由第一个匹配的在场提供者呈现。每次 mount 有独立容器和 AbortSignal；目标更新、实例释放、句柄撤销或组件停用时终止旧挂载。打开目标入口委托给提供者。',
      errors: '提供者的回调异常按所属组件运行故障上报；组件停用后未再匹配的卡片恢复内置呈现。旧宿主的此方法为 undefined。',
    },
    verification: ['test/unit/addonRefViewsEmbedCard.test.ts'],
    introduced: '#714（API 1.7.0）',
  },
  {
    id: 'theme-environment',
    group: 'page-sdk',
    title: '主题环境快照与订阅（themeEnvironment）',
    layer: 'stable-candidate',
    endpoints: ['editor-page'],
    signatures: [
      {
        module: 'src/shared/addonThemes.ts',
        symbols: [
          'AddonThemeEnvironment',
          'AddonThemeEnvironmentKind',
          'AddonThemeEnvironmentFacet',
          'addonThemeEnvironmentOf',
          'addonThemeEnvironmentEqual',
          'isAddonThemeEnvironmentPayload',
        ],
      },
    ],
    purpose:
      '编辑器页 SDK 的只读主题环境面（sdk.themeEnvironment，#546/H-U06–U07）：读取 VSCode 实际生效主题的明暗快照并订阅变化——主题组件据此更新已挂载图形。不扩充为任意 VSCode configuration 读取（白名单语义与 hostSettings 同边界）。',
    semantics: {
      modes: '仅编辑器页提供（设置页为 undefined）；不按视图模式门控（环境与 live/reading 无关）。',
      lifecycle: '快照是四态两轴投影（dark / highContrast——亮色高对比不为暗）；数据源为宿主 vscode.window.activeColorTheme 事件推送（手动固定暗色而系统变亮仍为暗；跟随系统时随系统变化）。通知在页面缓存更新后送达（回调中 get 拿到相同新状态）；重复值不重复广播（等值跳过）；代次释放自动退订（不依赖组件自觉）。组件在回调中更新已挂载文档图形，旧异步渲染结果由现有挂载代次拒收。',
      errors: '查询无拒绝码（同步返回快照；宿主推送未达时为初始播种值）。本面不提供任何写入成员；订阅回调抛错按既有可归因异常上报组件故障，不静默吞掉。',
    },
    verification: ['test/unit/addonThemeEnvironment.test.ts', 'test/unit/addonPageLoader.test.ts', 'test/browser/addonThemes.mjs'],
    introduced: '#546（T07）',
  },
  {
    id: 'channel',
    group: 'page-sdk',
    title: '页面与宿主通道',
    layer: 'stable-candidate',
    endpoints: ['host', 'editor-page', 'settings-page'],
    signatures: [
      {
        module: 'src/shared/addonPage.ts',
        symbols: ['AddonChannelOutcome'],
      },
      {
        module: 'src/host/addons/addonRegistry.ts',
        symbols: ['AddonChannelRegistry', 'AddonChannelHandler'],
      },
    ],
    purpose:
      '组件宿主代码与自身页面之间的 JSON 请求/结果传递：页面侧 sdk.channel.request，宿主侧 channel.handle 注册 topic 处理器。载荷与结果必须是可序列化数据——不能把 DOM、函数或编辑器实例传过桥。',
    semantics: {
      lifecycle: 'topic 注册归所在的生命周期（setup 或 enable），停用即注销；同名 topic 重复注册拒绝。组件停用、故障或实例释放后，旧消息及异步完成不继续产生编辑写回或重新挂载。',
      errors: 'rejected = 宿主侧未注册 topic 或业务拒绝；timeout / released 由装载器本地终结（不依赖宿主存活）。',
    },
    verification: ['test/unit/addonPageLoader.test.ts', 'test/browser/addonPageSdk.mjs'],
    introduced: '#351（T02）',
  },
  {
    id: 'addon-storage',
    group: 'settings',
    title: '组件数据目录与文件监听',
    layer: 'stable-candidate',
    endpoints: ['host'],
    signatures: [
      {
        module: 'src/shared/addonStorage.ts',
        symbols: ['AddonStorageFacet', 'AddonStorageResult', 'AddonStorageListResult', 'AddonStorageEntryInfo', 'AddonStorageRejection', 'isSafeAddonStoragePath', 'ADDON_STORAGE_FILE_LIMIT_BYTES'],
      },
      {
        module: 'src/host/addons/addonStorageService.ts',
        symbols: ['AddonStorageService', 'AddonStorageFsPort'],
      },
    ],
    purpose:
      '每组件一个安装目录外的隔离可写数据目录（globalStorage 语义）与目录内文件监听：富结构数据（规则对象等，超出设置存储一层嵌套边界）自由读写，外部同步工具改写文件后自动重载。宿主侧 setup/enable 上下文同形状；页面侧组件经自己的 channel topic 桥接宿主读写。',
    semantics: {
      modes: '仅宿主端（编辑器/设置页面不直接提供——经组件通道桥接）。',
      coordinates: '相对路径为正斜杠形态，先过 isSafeAddonStoragePath 守卫（越界/非法一律 invalid-path 拒绝——普通 API 拒绝不算故障）；文件内容按 UTF-8 文本读写。',
      lifecycle: '目录 = <vsidian globalStorage>/addons/<addonId>（按需创建；list 对不存在目录（含根目录未建）返回空清单——未建目录 = 空存储，#461）；停用/故障/组件扩展卸载不删数据（随 Vsidian 本体卸载整体清除，重装组件数据仍在）；watcher 惰性创建、多订阅共享，组件停用/故障/代次终结时平台统一注销；onDidChangeFile 回调回 (相对路径, change|delete)，change 含改写与新建。',
      errors: 'invalid-path（越界/非法相对路径）/ too-large（单文件超 ADDON_STORAGE_FILE_LIMIT_BYTES 8MB）/ error（IO 失败，detail 归因；list 的目标目录不存在不属 error——返回空清单，#461）——可辨认拒绝，不抛出。',
    },
    verification: ['test/unit/addonStorage.test.ts'],
    introduced: '#404',
  },
  {
    id: 'tool-paths',
    group: 'settings',
    title: '系统工具路径登记、识别与复查',
    layer: 'stable-candidate',
    endpoints: ['host', 'settings-page'],
    signatures: [
      { module: 'src/shared/addonTools.ts', symbols: ['AddonToolManager', 'AddonToolState'] },
      { module: 'src/shared/addonSettingsUi.ts', symbols: ['AddonToolResourceItem'] },
    ],
    purpose: '宿主 setup.tools 登记本组件使用的程序名；自绘设置页在 settingsControls.toolPicker 可用时以 resource({ kind: "tool", tool, label }) 使用平台的配置窗。保留组件自备 status 和 configure 的调用方式。',
    semantics: {
      modes: '仅在执行宿主的绝对 PATH 目录识别，不运行程序、不授予执行权。check 复查已存路径，不搜索替代品；onChanged 在设置页核对或保存后通知。',
      coordinates: '路径按机器、组件、程序分开保存，不进入工作区和资源包。Windows 查同名 .exe，Unix 保留入口与实际目标。排除工作区及其链接目标。',
      presentation: '显示宿主和路径。识别只填草稿；多项显示完整路径和可得的安装目录版本线索，零项可手填。保存才生效，取消、重新检测和过期识别均不覆盖原值。',
      lifecycle: '登记及订阅随 setup 存续；普通停用仍可配置。旧面板、过期装载和未登记程序无权操作。控件 onState 回传已核对的路径状态。',
      errors: '未登记或已释放时 check 返回 undefined。unconfigured 为未保存，unavailable 为无法定位，changed 需重新确认，available 只表示路径核验通过。',
      autoRules: '程序路径已通过但登记的运行文件不可用时，missingRuntime 报告首个有问题的清单相对名；修复安装后重新检测，不必重配路径。',
    },
    verification: [
      'test/addonApi/publicApiConsumer.ts', 'test/unit/addonTools.test.ts', 'test/unit/addonWiring.test.ts',
      'test/unit/addonPageLoader.test.ts', 'test/browser/addonSettingsContext.mjs', 'test/integration/suite/addonT02Cases.ts',
    ],
    introduced: '#801',
  },
  // ---- ③ 输入行为 ----
  {
    id: 'behaviors-register',
    group: 'behaviors',
    title: '输入行为注册与观察',
    layer: 'stable-candidate',
    endpoints: ['editor-page'],
    signatures: [
      {
        module: 'src/shared/addonBehaviors.ts',
        symbols: ['AddonBehaviorsFacet', 'AddonBehaviorRegistration', 'AddonBehaviorName', 'resolveAddonBehaviorName', 'AddonInputContext', 'AddonReplacedRange', 'AddonBehaviorInputPlan', 'AddonBehaviorChangeEvent', 'AddonBehaviorRegisterResult'],
      },
    ],
    purpose:
      '注册可组合输入行为：稳定局部 ID + 必填名称（单语言字符串或多语言映射，映射按页面语言渲染）+ 可选说明/例子/独占组 + 业务回调。onChanged 为只读观察（通知与修饰分别注册——不是原输入链的第二写入口）。',
    semantics: {
      modes: '合法可编辑 Live 实例（内核先执行只读、IME 组合中间态、表格网格与块级代码情境门控（frontmatter/围栏/缩进代码块/块级 HTML；#649 起行内代码放行——键入与 IME 定稿照常驱动，门控与符号补全面口径拆分，行内代码内触发形态的规则依赖该面）；IME 组合定稿（composition commit）驱动一次——userEvent input.type.compose、inputText 为净定稿文本，#399；删除事务白名单 backward/forward/selection/cut/line 驱动（dedent 属缩进命令族不纳入），#400；IME 定稿路径的内置补全/包裹重建事务不驱动（#595）——compositionend 后微任务派发的配对补全与选区包裹重建携带内置来源标记，IME 定稿符号对只驱动一次（#593 补驱动的干净形态），该路径的展开/闭合形态不作为二次驱动外泄；键入路径与 IME 定稿路径归一为只以原始输入驱动（#597）——真实键入符号字符的补全/包裹不再经输入改写为展开形态，恰驱动一次、inputText 为原始键入字符（如 ( ）、replaced 为被替换选区，内置补全/包裹退为微任务兜底（携带内置来源标记，不驱动），两路径驱动次数与载荷形态同构（此前键入路径 inputText 为展开形态如 ()，#411 起过渡行为，#597 归一废止）；表格空白行首笔规范化（blankRowInputPlan 命中）自 #600 起同样只以原始输入驱动——整行重建事务携带原始载荷载体，inputText 为原始键入字符（如 ( ）、replaced 恒为 null（该路径恒纯插入），快照为规范化后文档（组件编辑计划即当前坐标），内置补全兜底经落点重映射补闭合（终态与光标不变、仍一笔 edit.request），组件接管时兜底照常让位，规范化的多 range 键入不接管（既有边界）；符号对优先序两路径同为行为链先、内置兜底：修饰先改写区间即生效，内置包裹遇改写让位，无适用修饰时内置全角包裹照常落地）。',
      coordinates: '修饰计划相对 context.snapshot（LF 坐标）；后续行为读取前序行为的修饰结果。上下文与观察事件携带 docUri（目标文档 URI，与 views 句柄 targetDocUri 同源：main = 面板文档，embed = 引用目标——在引用 B 内触发时是 B 的 URI，#407）与 replaced（事务替换/删除侧：键入替换选区 = 被替换内容（#401），delete = 被删文本（#400），事务前 LF 坐标；IME 定稿经组合期净变更推导（#593）——起点坐标系被组合覆盖的文本，纯插入与迟入组合为 null）。',
      lifecycle: '行为能力与适用条件只由代码表达（不复制进清单）；每次修饰按自己的原子声明提交，提交与身份注入由平台完成（行为不能直接写文档）。',
      errors: '注册拒绝：invalid-registration / duplicate-id / not-editor-page / released（名称缺失或形态非法拒绝、说明/例子缺失允许）。',
      history: '文本变化不终止链（默认可组合）；确需择一的用显式独占组（同组件命名空间内互斥，跨组件不互斥）——不恢复统一「先接管者生效」。',
      localization: 'name 为多语言映射时键规整 trim+小写（推荐小写 BCP47 连字符形，如 zh-cn/en）；候选链 zh-cn → zh → en（zh 开头页面语言折算，对齐 resolveLocale），非 zh 页面只试 en；全部候选缺失取规整字典序最小键的值（非空呈现、确定性）；映射全链路透传不预解析，语言切换后已注册名跟随（渲染时经 resolveAddonBehaviorName 选值，#464）。纯字符串单语言不随语言切换（历史兼容）。映射条目上限 32、键规整后 ≤64 字符、值同单语言口径（trim 非空 ≤256）；规整后键重复拒绝（zh 与 ZH 共存歧义）。',
    },
    verification: ['test/unit/addonBehaviors.test.ts', 'test/unit/addonBehaviorRuntime.test.ts', 'test/integration/suite/addonT07Cases.ts', 'test/browser/addonT07Behaviors.mjs'],
    introduced: '#356（T07）',
  },
  {
    id: 'behavior-order-state',
    group: 'behaviors',
    title: '行为顺序与逐项开关持久',
    layer: 'stable-candidate',
    endpoints: ['host'],
    signatures: [
      {
        module: 'src/shared/addonBehaviors.ts',
        symbols: ['addonBehaviorFullKey', 'AddonBehaviorStateStore', 'resolveAddonBehaviorOrder', 'orderedAddonBehaviorKeys', 'mergeBehaviorOrderPreservingUnknown'],
      },
    ],
    purpose:
      '行为的持久身份 = 组件 ID + 局部 ID（不以显示名为存储键——改名/本地化不丢配置）；用户排序保留相对次序，新项按默认序（完整键字典序）追加，逐项关闭保留存储。',
    semantics: {
      lifecycle: '单层 user 持久（不做工作区层）；未知项（已卸载组件）保留存储、不剔除——展示状态而不重新打开用户已关闭的项；调序落库把不可见键锚定回原相对位。',
    },
    verification: ['test/unit/addonBehaviorStateService.test.ts', 'test/integration/suite/addonT08Cases.ts', 'test/browser/addonT08BehaviorsManage.mjs'],
    introduced: '#357（T08）',
  },
  {
    id: 'behavior-enabled-state',
    group: 'behaviors',
    title: '行为禁用态只读可见面',
    layer: 'stable-candidate',
    endpoints: ['editor-page', 'settings-page'],
    signatures: [
      {
        module: 'src/shared/addonBehaviors.ts',
        symbols: ['AddonBehaviorStateFacet', 'AddonBehaviorEnabledState', 'AddonBehaviorRunState', 'behaviorDisabledLocalIds'],
      },
    ],
    purpose:
      'SDK behaviorState 面（独立于 behaviors 面，编辑器页与设置页均提供）：enabledState() 立即返回本组件行为启用快照（组件运行态 + 本组件被禁行为局部 id 集），onEnabledChange(cb) 订阅变化（返回退订）。只读——无任何写入宿主状态的成员（两层开关语义的平台侧答案：宿主层只报事实，写入归宿主行为管理）。',
    semantics: {
      modes: '无编辑模式门槛：灰态消费在设置页与编辑器页同样可达。',
      coordinates: 'disabled 为本组件行为的局部 id 集（存储完整键按组件 ID 前缀过滤后剥离；顺序保持存储序，不去重不排序）——组件自知 addonId，接口按「本组件」过滤天然隔离。',
      lifecycle: '快照两层报事实：addonRunState（enabled / user-disabled）+ disabled。组件被用户停用后设置页不卸载，本面仍可查询与订阅（灰态消费场景）；faulted 不进快照（故障时设置页不装载，语义不可达）。通知在宿主状态落库后即时发出（单项禁用/恢复与组件启停）。查询不做代次守卫：已释放代次的迟到调用返回最后已知快照（只读无副作用）；订阅过装载器记录身份判活（与全部 SDK 面同款）——迟到登记为 no-op 退订，释放时点已有的订阅随组件释放整组回收（不依赖组件自觉退订——与 behaviors/commands/renderers/ui 四面的整组件回收同款）。',
      errors: '本面无拒绝码：只读查询恒返回快照（广播未到达时为默认态 enabled + 空集），订阅回调异常只吞不升级。',
    },
    verification: ['test/unit/addonBehaviorEnabledState.test.ts', 'test/unit/addonPageLoader.test.ts', 'test/integration/suite/addonBehaviorStateCases.ts'],
    introduced: '#476',
  },
  // ---- ④ 设置 ----
  {
    id: 'settings-context',
    group: 'settings',
    title: '宿主设置能力面（setup 上下文）',
    layer: 'stable-candidate',
    endpoints: ['host'],
    signatures: [
      {
        module: 'src/host/addons/addonRegistry.ts',
        symbols: ['AddonSettingsContextApi', 'AddonSettingsGetSnapshot', 'AddonSettingsChangeEventData'],
      },
    ],
    purpose:
      'setup 生命周期常驻的设置能力：registerPage 登记自己的设置页入口、registerDefinitions 收集可序列化定义（#472 起第二参可选组声明批——声明序即呈现序，定义 group 字段引用组键）、get / getSource 读生效值与来源（#590 起 get 快照另附两层显式值 userValues / workspaceValues，供组件按作用域层呈现）、update 按批写入指定层、clearWorkspaceOverride 清除工作区覆盖、onChanged 订阅成功保存后的变化。',
    semantics: {
      lifecycle: '普通停用后保留（已停用组件仍可配置）；故障暂停时回收组件代码——平台保留已取得的定义与值，用基础控件供修正参数后手动重试。新 setup 代次重跑时定义集与组声明一并清换。',
      errors: '按批校验并保存，失败不虚报成功；变化事件只在持久化成功后发出。clearWorkspaceOverride 恢复继承用户默认，不是恢复出厂默认。#472 组批校验：组键重复或定义引用未声明组键整批拒绝（归因 invalid-definitions）。',
      coordinates: '#590 get 快照可选成员 userValues / workspaceValues（数据形状）：各层只含显式保存过的键（含定义外遗留键——存储原样不删）；workspaceValues 为 null 表无工作区。values/sources 合并口径不变，生效值不从层值推导。',
    },
    verification: ['test/unit/addonRuntimeSettings.test.ts', 'test/integration/suite/addonT04Cases.ts', 'test/browser/addonSettings.mjs'],
    introduced: '#351（T02 页面入口）、#353（T04 读写）、#472（分组声明）、#590（两层显式值）',
  },
  {
    id: 'settings-definitions',
    group: 'settings',
    title: '可序列化设置定义与值校验',
    layer: 'stable-candidate',
    endpoints: ['host'],
    signatures: [
      {
        module: 'src/shared/addonSettings.ts',
        symbols: ['AddonSettingDefinition', 'AddonSettingValue', 'AddonScalarItemSpec', 'AddonLocalizedText', 'AddonSettingGroup', 'AddonSettingSearchEntry', 'AddonSettingsSearchIndex', 'isAddonSettingDefinition', 'isAddonSettingGroupDeclaration', 'isAddonSettingSearchEntry', 'addonSettingValueMatches'],
      },
    ],
    purpose:
      '设置定义可序列化：标量（boolean/number/string）、数组（重复项）与对象（字段表）一层结构；有限数、长度、枚举约束由定义描述——不存在函数校验器形态。string 定义可声明呈现层形态：enumLabels 枚举档位标签（直值或多语言映射）与 multiline 多行文本（#473/#475）。#472 分组（引用式）：定义可选 group 字段引用组键，组元数据（title/description 为 AddonLocalizedText）经注册载荷声明一次、声明序即呈现序；组键组件内唯一、引用未声明组键整批拒绝。',
    semantics: {
      errors: '定义升级后存量漂移：显式值非法视为该层未设置（跳过继续下层，不从存储删除——定义回退后自动恢复生效）。数组/对象一层硬边界：项与字段必须是标量。#472 组批校验：组声明形状非法或键重复、定义引用未声明组键——整批拒绝。',
      presentation: 'enumLabels 与 multiline 仅作用设置页呈现（#473/#475）：标签缺失回退渲染枚举值本身，标签选值随页面语言切换；multiline 渲染 textarea、换行符参与持久化值；持久化值与值校验口径不变。数组 string 自由文本项支持批量粘贴拆分（逐行 trim、去空行、maxLength 截断，enum/number/boolean 项不适用）。#472 分组呈现：组标题按当前语言选值、组容器按声明序，未分组定义与功能开关行恒居首容器；组声明随 addons.settingsState 既有链路透传；定义级与组级条目进全局搜索（object 字段级不进），定位键 addon:<组件 ID>/def:<定义键> 与 addon:<组件 ID>/group:<组键>。',
    },
    verification: ['test/unit/addonSettings.test.ts', 'test/unit/addonSettingsArea.test.ts', 'test/unit/addonSettingsService.test.ts'],
    introduced: '#353（T04）、#473/#475（呈现形态）、#472（分组）',
  },
  {
    id: 'settings-scope',
    group: 'settings',
    title: '作用范围解析与存储',
    layer: 'stable-candidate',
    endpoints: ['host'],
    signatures: [
      {
        module: 'src/shared/addonSettings.ts',
        symbols: ['AddonSettingSource', 'resolveAddonSettingLayer', 'AddonSettingsStoreV1', 'serializeAddonSettingsStore', 'parseAddonSettingsStore'],
      },
    ],
    purpose:
      '生效值解析：工作区显式 > 用户默认显式 > 出厂默认；两层存储同构（globalState / workspaceState），结构 version 1 冻结。',
    semantics: {
      lifecycle: '解析 fail-safe：version 未知或形态不符整层回 null（宁回默认值，不写回、不删除用户数据）；跨窗口不做实时推送，读取以新构造对账（1.82.3 Memento 无变更事件）。',
    },
    verification: ['test/unit/addonSettings.test.ts', 'test/unit/addonSettingsService.test.ts'],
    introduced: '#353（T04）',
  },
  // ---- ⑤ 渲染提供者 ----
  {
    id: 'callouts-register',
    group: 'renderers',
    title: '登记 Callout 类型与默认外观',
    layer: 'stable-candidate',
    endpoints: ['host'],
    signatures: [{
      module: 'src/shared/addonCallouts.ts',
      symbols: ['AddonCalloutsFacet', 'AddonCalloutDeclaration', 'AddonCalloutRegistration'],
    }],
    purpose: '在 enable 上下文调用 callouts.register 声明一种类型，不要求编辑器页面、渲染器或联想。组件身份由宿主注入。兼容旧宿主时先检测可选的 callouts。',
    semantics: {
      modes: '实时预览与阅读模式按原标识或别名显示，切换来源与组件启停不改 Markdown。默认颜色支持十六进制、RGB 三元组或 var(--变量名)，图标沿用随包 Lucide 集合和显示时净化的 SVG；主题和 CSS 片段可覆盖。',
      autoRules: '标识与别名仅限 ASCII 字母、数字、下划线或连字符，去掉两端空白后转小写。跨组件同名按规范标识合并，首次发现按稳定组件 ID 升序选取，后来安装的组件不抢占原来源。全部撤回时保留原标识并回落 note 外观。',
      lifecycle: '成功句柄 dispose 只撤回自身且可重复调用。组件停用、故障或代次结束撤回其全部类型，恢复时重新登记。无联想开关依赖。',
      errors: 'invalid-declaration（字段、标识、颜色或图标声明无效）、reserved-name（抢占内置类型或别名）、duplicate-id（同组件重复）、alias-conflict（与另一类型的规范名或别名相撞）、released（运行代次结束）。拒绝不装配、不自动暂停组件。',
    },
    verification: ['test/addonApi/publicApiConsumer.ts', 'test/unit/addonRuntime.test.ts', 'test/unit/protocol.test.ts',
      'test/browser/calloutIcon.mjs', 'test/integration/addonFixtures/addon-ok/extension.js', 'test/integration/suite/cases.ts'],
    introduced: '#862（开发中）',
  },
  {
    id: 'renderer-aliases',
    group: 'renderers',
    title: '按提供者匹配大小写与热更新别名',
    layer: 'stable-candidate',
    endpoints: ['editor-page'],
    signatures: [{ module: 'src/shared/addonRenderers.ts', symbols: ['AddonRendererHandle'] }],
    purpose: 'sdk.renderers.register 可用 aliases 扩展语言标记，用 caseInsensitive: true 让本提供者忽略大小写。两项均可省略或单独使用。回调接收去掉两端空白的围栏原拼写。取图与来源校验遵循相同选择。',
    semantics: {
      modes: '实时预览、阅读及其中的引用视图按提供者声明的 modes 分派。默认区分大小写，始终匹配完整标记，不截取首词。',
      autoRules: '所有别名共用同一提供者身份和发现批次。先按实际拼写应用原有首选；其余拼写只继承选择忽略大小写的提供者的首选。未选中时仍按原默认序竞争。内置 Mermaid、旧提供者和主题声明不扩大匹配范围。',
      lifecycle: '检测句柄上的 updateAliases，传入全部新别名或 [] 清空。返回 true 表示本页接受声明，生效以宿主选择为准。失去接管的挂载与来源失效；重加别名沿用首选。dispose 幂等，旧句柄不影响同 ID 的新注册。',
      errors: 'languages 与 aliases 合计最多 32 项，每项非空且最多 64 个 UTF-16 码元。别名不得与语言或其他别名重复，按 trim 后原文或 toLowerCase() 比较。无效更新或失效句柄返回 false，不撤销原声明。无效注册仍返回空操作句柄。',
    },
    verification: ['test/addonApi/publicApiConsumer.ts', 'test/unit/addonRendererService.test.ts', 'test/unit/addonRenderersWeb.test.ts',
      'test/unit/addonRendererTakeover.test.ts', 'test/integration/renderSourceProbe/referenceEditor.mjs', 'test/integration/renderSourceProbe/suite.mjs'],
    introduced: '#800（API 1.9.0）',
  },
  {
    id: 'renderer-execution',
    group: 'renderers',
    title: '按来源和程序授权的受控执行',
    layer: 'stable-candidate',
    endpoints: ['host', 'editor-page'],
    signatures: [{
      module: 'src/shared/rendererExecution.ts',
      symbols: ['AddonProgramProfile', 'AddonExecutionInput', 'AddonExecutionStep', 'AddonExecutionJob',
        'AddonExecutionFailure', 'AddonExecutionQuery', 'AddonExecutionDiagnostic', 'AddonExecutionResult', 'AddonRendererExecution'],
    }],
    purpose: '宿主 setup.tools.register 的可选第二参数固定程序参数与安装清单。选择 usesSource 的编辑器提供者通过 sdk.renderers.execution 查询或运行，只传程序名、本轮输入及预期输出。',
    semantics: {
      modes: '可用路径和读取授权都不等于执行权。query 和不带 event 的 run 不弹窗；本次挂载内的真实点击或确认键可发起整链申请，每个缺权程序单独确认。受限模式不执行。',
      coordinates: '输入文件名相对于本次私有工作目录；reference 按实际笔记静默读取。每一步在干净目录运行，只交接初始输入与指名的产物。最多 8 步，输入和总输出各限 12,000,000 字节。',
      lifecycle: '授权区分执行机、组件、来源和程序身份。仅本次不存储；换代、释放、撤权会取消在途任务并使旧结果失效。程序、参数、安装清单或文件身份改变须重新授权。',
      autoRules: '整链有持久执行许可时 query 和 run 的成功结果可含 engineKey。只作程序版本分区，不能代替授权。复用前按实际调用顺序重新查询并核实输入；仅本次、分区缺失或不符均不能复用。宿主也可通过 setup.tools.registerDynamic 固定参数和基础文件，按已核验的程序路径返回额外相对安装文件。保存和检查时刷新。合并后统一校验、授权和隔离；生成失败不得按空清单运行。',
      errors: '失败返回状态、相应步骤或引用以及已完成的诊断。隔离不可用不裸跑，超时和取消不伪造程序退出码；无配置、无权、失败或缺少产物应保留源码。',
    },
    verification: ['test/addonApi/publicApiConsumer.ts', 'test/unit/rendererExecution.test.ts', 'test/unit/addonTools.test.ts',
      'test/unit/rendererSources.test.ts', 'test/integration/rendererSandbox.mjs', 'test/integration/renderSourceProbe/referenceEditor.mjs',
      'test/browser/addonRendererTakeover.mjs'],
    introduced: '#802（API 1.9.0）',
  },
  {
    id: 'renderer-references',
    group: 'renderers',
    title: '以围栏实际来源读取文件',
    layer: 'stable-candidate',
    endpoints: ['editor-page'],
    signatures: [{
      module: 'src/shared/rendererReferences.ts',
      symbols: ['AddonRendererSource', 'AddonRendererReferences', 'AddonReferenceQuery', 'AddonReferenceRead', 'AddonReferenceFailure'],
    }],
    purpose: '使用 sdk.renderers.references 按本次围栏的真实来源访问文件。组件无需提交文档路径、执行宿主或使用方身份。',
    semantics: {
      modes: '提供者选择 usesSource: true 后，编辑器内的 mount/refresh 和 exportSvg 第三个参数可含 source。未选择时照旧调用。A 引用 B 时以 B 为来源，弹窗和单图操作同样沿用打开处。',
      lifecycle: '传入平台签发的原对象，每次挂载或取图的来源独立。仅 Live 正文挂载可跨文档版本延续：围栏外编辑后，原挂点仍在、版本连续且同一围栏的语言和源码未变时，在途结果仍可交付，依赖订阅保留。阅读、弹窗和单图取图仍按原版本快照校验。围栏改写、挂载释放、组件换代或撤权后丢弃旧结果，用 onDidInvalidate 清理关联资源。',
      errors: 'query 和 read 不弹窗。相对路径从来源目录起算，工作区外笔记默认只读本目录及子目录。相对和绝对路径越界时均需授权；request 只接受挂载内的真实主动操作，宿主确认后读一次或按所选范围记住。单次最多 12,000,000 字节。无来源、过期、未授权、拒绝、未找到、不可访问和超限分别返回状态。',
    },
    verification: ['test/unit/rendererSources.test.ts', 'test/unit/rendererReferences.test.ts', 'test/browser/addonRendererTakeover.mjs',
      'test/integration/renderSourceProbe/referenceEditor.mjs', 'test/integration/renderSourceProbe/suite.mjs'],
    introduced: '#796（API 1.9.0）',
  },
  {
    id: 'renderer-dependencies',
    group: 'renderers',
    title: '订阅已读依赖与区分缓存来源',
    layer: 'stable-candidate',
    endpoints: ['editor-page'],
    signatures: [{ module: 'src/shared/rendererReferences.ts', symbols: ['AddonRendererDependencyChange'] }],
    purpose: 'sdk.renderers.references 增加可选 watch 和 cachePartition。按实际来源隔离缓存，只通知本次挂载主动订阅的已读文件。',
    semantics: {
      modes: '在 live 或 reading 挂载内成功读取后，将原 source 和引用原文传给 watch。取图快照不订阅。cachePartition 可用于挂载和取图，返回按执行宿主、组件、来源笔记区分的不透明分区，重开同一笔记仍可复用；无有效来源时返回 undefined。它不是访问凭据，命中仍须复核权限、内容和依赖。',
      lifecycle: '屏外先以 visible: false 通知失效，回到视口以 visible: true 补送最新状态。组件应取消过期任务，只对可见且有权的结果重绘。dispose 解除单项订阅；编辑显形、退场、换代和撤权沿用来源失效，自动释放。',
      errors: '变更或恢复可读为 changed，明确删除为 deleted，暂不可读或路径复核失败为 inaccessible。未读、仅查询、未获准或仅本次读取不建立订阅，不主动申请授权。',
    },
    verification: ['test/addonApi/publicApiConsumer.ts', 'test/unit/rendererReferences.test.ts', 'test/unit/rendererSources.test.ts',
      'test/integration/renderSourceProbe/referenceEditor.mjs', 'test/integration/renderSourceProbe/suite.mjs'],
    introduced: '#804（API 1.9.0）',
  },
  {
    id: 'renderers-register',
    group: 'renderers',
    title: '渲染提供者注册',
    layer: 'stable-candidate',
    endpoints: ['editor-page'],
    signatures: [
      {
        module: 'src/shared/addonRenderers.ts',
        symbols: ['AddonRenderersFacet', 'AddonRendererRegistration', 'AddonRendererProviderInfo', 'AddonRendererMountContext', 'AddonRendererCandidate'],
      },
    ],
    purpose:
      '为一个或多个代码块语言提供渲染候选（可替代内置，含 Mermaid）：可序列化声明上报宿主参与确定性选择，mount/refresh/release 回调留本页执行；可选登记图形导出（exportSvg——弹窗与导出链路共用）。',
    semantics: {
      modes: 'live / reading 非空子集；组件未支持的模式不会收到调用（模式资格筛选在挂载之前完成）。',
      lifecycle: '生效表广播回来后才承担挂载（顺序由宿主决定，不靠脚本装载竞速）；接管切换、容器退场、停用或故障时 release（重复无害）；平台保证容器不跨生效代次复用——旧代次容器退场即与组件代码无关。',
      errors: '声明非法或代次已终结时拒绝（返回 no-op 句柄，不构成组件故障）。',
      autoRules: '选择 usesSource 的 Live 挂载和刷新可提供 revealLine(line, event)。真实手势同步定位到本次围栏正文第 line 行，从 1 起算；过期、挂点不符或越界时返回 false。阅读、取图与释放不提供。',
    },
    verification: ['test/unit/addonRenderers.test.ts', 'test/unit/addonRenderersWeb.test.ts', 'test/integration/suite/addonT09Cases.ts',
      'test/addonApi/publicApiConsumer.ts', 'test/unit/rendererSources.test.ts'],
    introduced: '#358（T09）',
  },
  {
    id: 'renderer-selection',
    group: 'renderers',
    title: '确定性选择、自动接管与首选恢复',
    layer: 'stable-candidate',
    endpoints: ['host'],
    signatures: [
      {
        module: 'src/shared/addonRenderers.ts',
        symbols: ['BUILTIN_RENDERER_PROVIDER_ID', 'RendererSelectionInput', 'RendererThemeSelectionContext', 'AddonRendererLanguageSelection', 'selectEffectiveRenderers', 'assignDiscoveryBatches', 'AddonRendererStoreV1'],
      },
    ],
    purpose:
      '选择单位是提供者、挂载单位是某视图中的某个代码块。默认序按（发现批次升序, providerId 升序）取末位生效（内置视作批次 0）；用户显式首选优先且不可用时按默认序回退（首选记录不清除）。#546 起主题关联提供者例外：不参与默认序与按语言首选，仅主题单选选中且可用时对其声明语言生效（RendererThemeSelectionContext 注入）。',
    semantics: {
      autoRules: '新安装、兼容且已启用组件成功接入后自动替换所支持语言的现有显示（含内置）——不要求用户先选择渲染器；重启、重复注册与普通升级不当作新安装（批次一经记录不改写）。用户正常停用或整组件故障降级停用后内置接管（无图形内置则普通代码块，首选保留）；组件仍运行而渲染有 bug 时不自动接管、不承诺识别或修复；手动恢复成功后按原选择显示，旧异步结果不得重新挂载。主题例外（#546/ADR-0017）：主题关联提供者不走自动接管（安装只新增候选不切换），不能经按语言显式首选绕过主题单选；仅当前选中主题的提供者（activeThemeProviderId）对其声明语言生效（source=user），不可用时回默认序且主题首选保留、内置 default 承接显示。',
    },
    verification: ['test/unit/addonRendererTakeover.test.ts', 'test/unit/addonRendererService.test.ts', 'test/unit/addonRenderers.test.ts', 'test/browser/addonRendererTakeover.mjs'],
    introduced: '#358（T09）、#546（T07 主题例外）',
  },
  {
    id: 'editor-themes-register',
    group: 'renderers',
    title: '编辑器主题、灯牌与预设笔记',
    layer: 'stable-candidate',
    endpoints: ['host'],
    signatures: [
      { module: 'src/shared/editorThemes.ts', symbols: [
        'EDITOR_THEME_IDS', 'EditorThemePreset', 'EditorThemePalette', 'EditorThemeTypography',
        'EditorThemeStyle', 'EditorThemeBadge', 'EditorThemeDeclaration',
      ] },
      { module: 'src/shared/addonThemes.ts', symbols: ['AddonThemesRegistrationFacet', 'AddonThemeRegisterOutcome'] },
    ],
    purpose: '在 enable 中调用 context.themes.register，传入 kind 为 editor 的声明。内置与组件共用登记面、排版、灯牌及只读 Markdown 预览。无需注册页面渲染器。',
    semantics: {
      lifecycle: '与图表主题同批提交，按组件整批替换。dispose、停用或故障撤下候选；保留 appearance.editorTheme 首选并暂时跟随 VS Code，恢复后重新应用。',
      autoRules: '新增主题只提供候选，用户点击或用键盘选择才应用；悬停仅预览。按当前明暗状态选色，不改变图表主题 appearance.theme。',
      errors: '每批至多 32 个编辑器主题，themeId 最长 64 字符、预设笔记每语言最多 8192 字符。格式错误或同类 ID 重复时返回 invalid-theme 或 duplicate-theme，保留上次成功登记。',
      localization: 'label、description、preview 接受字符串或语言映射；未提供 badge 或 preview 时使用随界面语言切换的内置示例。',
    },
    verification: ['test/unit/addonThemeService.test.ts', 'test/unit/editorThemes.test.ts', 'test/browser/settingsPage.mjs', 'test/integration/suite/addonThemeCases.ts'],
    introduced: 'API 1.13.0（#902）',
  },
  {
    id: 'diagram-theme-previews',
    group: 'renderers',
    title: '图表主题灯牌与预览',
    layer: 'stable-candidate',
    endpoints: ['host', 'editor-page'],
    signatures: [
      { module: 'src/shared/addonThemes.ts', symbols: ['DiagramThemeDeclaration', 'DiagramThemePreview', 'AddonThemeDeclaration', 'AddonThemesRegistrationFacet'] },
      { module: 'src/shared/editorThemes.ts', symbols: ['EditorThemeBadge'] },
    ],
    purpose: '在 context.themes.register 的图表主题声明中可选提供 badge 和 preview。内置与组件共用灯牌交互；悬停或聚焦预览不改变 appearance.theme。',
    semantics: {
      lifecycle: '明暗静态图由设置页直接显示。源码样图在已打开的编辑器通过所属组件当前代次的 exportSvg 取图，不挂载到笔记；只调用声明 SVG 导出且无需文档来源的提供者。切换候选、释放或关闭预览后丢弃迟到结果。',
      autoRules: '缺省灯牌使用样图缩略图或流程图标。未提供预览的 Mermaid 主题可使用内置示例源码；其他未提供样图的主题仍可选择。',
      errors: '两张图片必须是 PNG、WebP、JPEG 或 SVG 的 Base64 数据 URI，每张最多 262144 字符；源码最多 8192 字符，语言必须属于本主题。声明非法整批拒绝。取图失败仅影响预览。',
    },
    verification: ['test/unit/addonThemeService.test.ts', 'test/unit/themeSettings.test.ts', 'test/browser/addonThemes.mjs', 'test/browser/addonThemeSettingsHost.mjs'],
    introduced: 'API 1.13.0（#902）',
  },
  {
    id: 'themes-register',
    group: 'renderers',
    title: '主题目录登记与唯一选择',
    layer: 'stable-candidate',
    endpoints: ['host'],
    signatures: [
      {
        module: 'src/shared/addonThemes.ts',
        symbols: [
          'AddonThemeDeclaration',
          'AddonThemeCandidate',
          'AddonThemesRegistrationFacet',
          'AddonThemeRegisterOutcome',
          'addonThemeRefOf',
          'validateAddonThemeBatch',
          'CODEX_THEME_ID',
          'resolveThemePreferred',
          'resolveActiveTheme',
          'AddonThemesStatePayload',
        ],
      },
      {
        module: 'src/host/addons/addonRegistry.ts',
        symbols: ['AddonEnableContext'],
      },
    ],
    purpose:
      '组件在 enable 生命周期经 context.themes.register 登记主题元数据（稳定身份 + 多语言名 + 本组件提供者关联）——宿主目录不依赖打开编辑器页面；主题目录与唯一首选驱动设置页「主题」页签单选与渲染生效。#546（T07）首版候选；#535（T08）内核 Codex 退役：无老用户存量、不做激活迁移与引导（2026-10-17 用户裁决），Codex 改由附加组件提供。',
    semantics: {
      lifecycle: 'enable 注册按 addonId 整组替换（空批 = 撤销）；停用/故障/注销/卸载与代次终结回收目录，主题首选保留（恢复后按原选择继续）。目录不持久化（元数据由组件代码每次接入注册）；用户唯一首选持久化在宿主设置键 appearance.theme（resolveThemePreferred：新键权威、空值兜底 default），值域 default | <addonId>/<themeId>。#535 后旧键 appearance.mermaidTheme 不再参与解析（定义删除、快照不含）；存量 codex 不做激活迁移（2026-10-17 用户裁决：无老用户存量）——按未知首选走目录不命中回落 default 显示且首选保留。v1.1.0 兼容形状保留：resolveThemePreferred 双参调用仍编译通过（第二参 legacyMermaidValue 已退役、传任何值含 codex 均不再影响结果，deprecated——语义收窄即迁移语义本身）；CODEX_THEME_ID 常量恢复为 deprecated 兼容导出（值恒 codex，不再是内置身份，作未知首选走目录不命中回落）。',
      errors: '登记校验与批内重复拒绝属普通 API 结果（invalid-theme / duplicate-theme 整批拒绝，不算组件故障）：任一条目形状非法或同批 themeId 重复均拒绝；同组件不同主题可支持同一语言，由唯一主题首选选择。',
      autoRules: '主题关联提供者不走一般渲染候选的自动接管（ADR-0017 例外）——目录命中但页面 renderers 候选未上报（页面未装载）时主题提供者不生效；选中主题不可用（组件停用/故障/未注册）时回落内置 default 显示（不用其他主题顶替），保留首选并回显不可用/回落状态。',
      localization: 'label 为多语言映射时按页面语言渲染（resolveLocalizedText 候选链 zh-cn → zh → en → 规整字典序最小键兜底）；同名主题按来源徽章区分（组件显示名）。',
    },
    verification: ['test/unit/addonThemes.test.ts', 'test/unit/addonThemeService.test.ts', 'test/unit/addonRuntime.test.ts', 'test/browser/addonThemes.mjs', 'test/integration/suite/addonThemeCases.ts'],
    introduced: '#546（T07）',
  },
  {
    id: 'export-converters',
    group: 'renderers',
    title: '通用 Markdown 导出转换提供者',
    layer: 'stable-candidate',
    endpoints: ['host'],
    signatures: [
      {
        module: 'src/shared/addonExportApi.ts',
        symbols: [
          'AddonExportFormat',
          'AddonExportTheme',
          'AddonExportEmbedTarget',
          'AddonExportCodeFenceTarget',
          'AddonExportTarget',
          'AddonExportConvertRequest',
          'AddonExportConvertResult',
          'AddonExportConverterSession',
          'AddonExportConverterDeclaration',
          'AddonExportConvertersContextApi',
          'isValidAddonExportConverterId',
          'validateAddonExportConverterDeclaration',
        ],
      },
      {
        module: 'src/host/addons/addonRegistry.ts',
        symbols: ['AddonEnableContext'],
      },
    ],
    purpose: '在同一扩展宿主的 enable 生命周期中登记嵌入文件或围栏代码的图形转换器；归通用 Markdown 导出消费，独立于编辑器渲染和 PDF 导出。',
    semantics: {
      modes: '通用 Markdown 导出在宿主的 enable 阶段可用；1.7.0 及更早宿主没有此接口，调用前先检查 context.exportConverters 是否存在。',
      coordinates: '平台传入已解析的嵌入文件及其文本，或围栏语言、信息串、源码和来源笔记路径。请求为 SVG 或 PNG，配色已解析为 light 或 dark；成功结果须用实际请求格式返回非空 Uint8Array，可附替代文本。',
      lifecycle: '同一导出按需创建并复用每个转换器的会话。单次请求（含首次建会话）默认限时 30 秒。取消导出、停用、故障、注销或代次终结时中止对应信号并回收会话；dispose 默认限时 5 秒，显式释放登记句柄幂等。',
      autoRules: '围栏语言忽略大小写，最后登记的可用组件优先于内置。嵌入转换器可用 extensions 声明不重复的小写后缀（带点、无空白，支持多段），按文件名忽略大小写预筛；省略 extensions 时跳过常见非文本附件。进入匹配的文件由按登记顺序第一个 matches 返回 true 的可用组件处理。选中转换器不支持首选格式时使用其 formats 首项。',
      errors: '同组件重复 ID、无效声明或过期代次的登记返回 no-op 句柄。matches、createSession 或 convert 抛出异常时归因并暂停组件，由其他可用提供者处理当前目标与后续目标；在途停用或注销同样重新选择。显式局部失败、无效结果、单次超时和整次取消不改用其他提供者。dispose 抛错或超时按组件归因，不阻塞其他会话释放与导出收尾。',
    },
    verification: ['test/unit/addonExportConverters.test.ts', 'test/unit/addonRuntime.test.ts', 'test/unit/addonWiring.test.ts', 'test/addonApi/publicApiConsumer.ts'],
    introduced: '#732（API 1.8.0）',
  },
  {
    id: 'export-preflight',
    group: 'renderers',
    title: '按实际围栏来源预检批量输出',
    layer: 'stable-candidate',
    endpoints: ['host'],
    signatures: [
      {
        module: 'src/shared/addonExportApi.ts',
        symbols: ['AddonExportLocation', 'AddonExportPreflightRequest', 'AddonExportNeeds', 'AddonExportOutput'],
      },
      {
        module: 'src/shared/rendererExecution.ts',
        symbols: ['AddonExecutionJob', 'AddonExecutionInput', 'AddonExecutionStep', 'AddonExecutionResult',
          'AddonExecutionDiagnostic', 'AddonExecutionFailure'],
      },
    ],
    purpose: '在同一扩展宿主通过 context.exportConverters.register 为围栏转换器声明预检需求，按用户本次确认的范围读取文件或运行已登记的程序。',
    semantics: {
      modes: '先检测 context.exportConverters?.supportsPreflight。仅 code-fence 声明可带 preflight；带此回调的转换器选择加入目录 Markdown 和 PDF 的快照输出，不影响旧转换器、单篇 Markdown 与编辑器渲染。',
      coordinates: '预检与转换使用同一目标、协商后的格式、主题及 location。notePath 是实际包含围栏的笔记；location 给出输出用途、固定版本和 LF 全文中的 UTF-16 行首偏移。预检只声明 reads（最多 128 个引用，每个最多 32768 个码元）、tools（最多 8 个登记名）。',
      autoRules: '按执行宿主、使用方、来源、目标和操作集中确认缺少的权限，程序还绑定实际身份。勾选只在本批声明过该项的围栏中有效，不写入授权表。读取不产生执行权。运行中新发现的越界依赖仅使用已有许可，不追加弹窗。',
      lifecycle: '预检不创建转换会话，单次回调默认限时 30 秒。获准后按原会话协议调用 convert，仅此次回调可用 output.read 和 output.run。取消、释放、撤权、来源或提供者失效后不能再交付相关产物。',
      errors: '取消预检不创建产物。拒绝某项、请求无效、超时或转换失败时保留对应源码并逐位置报告，其他图继续。预检抛错按组件归因；预检后不将申请或授权转交给替补提供者。',
    },
    verification: ['test/addonApi/publicApiConsumer.ts', 'test/unit/exportPreflight.test.ts', 'test/unit/addonExportConverters.test.ts',
      'test/unit/rendererReferences.test.ts', 'test/integration/renderSourceProbe/extension.cjs', 'test/integration/renderSourceProbe/suite.mjs',
      'test/integration/renderSourceProbe/runProbe.mjs', 'test/integration/renderSourceProbe/pdfProbe.mjs',
      'test/release/markdownExportBuild.test.mjs', 'test/unit/pdfExportBatchJob.test.ts', 'test/unit/pdfExportAssembly.test.ts'],
    introduced: '#806（API 1.9.0）',
  },
  {
    id: 'runtime-resources',
    group: 'renderers',
    title: '运行资源的安装、迁移与受控读取',
    layer: 'stable-candidate',
    endpoints: ['host'],
    signatures: [
      {
        module: 'src/shared/addonRuntimeResources.ts',
        symbols: [
          'AddonResourceTarget', 'AddonResourceFile', 'AddonResourceManifest', 'AddonResourceVersion',
          'AddonResourceState', 'AddonResourceResult', 'AddonResourceTask', 'AddonResourceObserver',
          'AddonResourceManager', 'AddonResourceReader',
        ],
      },
      {
        module: 'src/host/addons/addonRegistry.ts',
        symbols: ['AddonSetupContext', 'AddonEnableContext'],
      },
    ],
    purpose: '宿主按组件隔离运行资源。setup 声明锁定版本并管理设备上的副本；enable 读取可用版本内经验证的单个文件。旧宿主可先检测 context.runtimeResources。',
    semantics: {
      lifecycle: '每代 setup 一次登记。停用保留管理、预下载和目录监听；旧 enable 读取和订阅立即失效。故障或注册释放时中止管理操作，撤下全部订阅。移除需用户在宿主确认，不改功能开关。',
      coordinates: '清单按资源和精确版本列出平台、架构、兼容性、文件相对名、大小、SHA-256 及可选 HTTPS 来源。目录由用户在执行机选择，首选版本按机器保存。单包与整包 ZIP 仅包含本组件的已核准文件，不迁移授权、路径或设置。',
      autoRules: '登记、目录变化和 check 都只检查本机。按手选版本优先、清单顺序兜底选择合格版本。缺包不自动联网；用户主动下载时可指定来源或自定义 HTTPS 根，未指定则按清单顺序尝试。不传下载目标时预取每种资源首个兼容版。可选的 setCustomSource 为当前 setup 单独设置一个与清单不重名的 HTTPS 根，传 undefined 清除。页面控件与批量下载须显式指定该 ID；自定义源不参与自动选择，失败不回退。',
      errors: '操作失败返回 ok: false 及原因，不触发组件暂停。未声明的文件、越界或不完整的包不提供读取。下载及 ZIP 操作支持取消和分包进度，取消不回滚已完整提交的版本。回调异常归因至当前组件。',
    },
    verification: ['test/unit/addonWiring.test.ts', 'test/unit/jiebaResourceService.test.ts', 'test/addonApi/publicApiConsumer.ts',
      'test/unit/addonPageLoader.test.ts', 'test/integration/suite/addonStorageCases.ts', 'test/integration/suite/addonT02Cases.ts'],
    introduced: '#797（API 1.9.0）',
  },
  // ---- ⑥ 命令/菜单/界面 ----
  {
    id: 'commands-register',
    group: 'commands-menus-ui',
    title: '命令注册与统一快捷键',
    layer: 'stable-candidate',
    endpoints: ['editor-page'],
    signatures: [
      {
        module: 'src/shared/addonCommands.ts',
        symbols: ['AddonCommandDefinition', 'AddonCommandRegisterResult', 'AddonCommandReport', 'AddonLocalIdProblem', 'AddonDefaultBindingsProblem'],
      },
      {
        module: 'src/shared/addonPage.ts',
        symbols: ['AddonSdkCommandsFacet'],
      },
    ],
    purpose:
      '新增自己的可绑定命令（title 自由文本，不进 Vsidian 内置字典）：进入统一快捷键管理（冲突检查/绑定/显式清空/恢复默认）与宿主命令面板；执行链三入口（快捷键路由、宿主命令面板、菜单项点击）共用组件回调。#427 起回调携带目标视图句柄（AddonViewHandle | null）——平台在执行时刻解析当前活动视图（焦点嵌入内部 Live → 该实例，否则主正文；无活动视图 null），组件无需自建焦点探针防御链。',
    semantics: {
      modes: 'live / reading / both 由代码声明；写操作快捷键仅在 Live 正文接管宿主绑定——源码模式与设置页输入不接管（沿键位注册表 writes 门控）。只有 onAccept 返回的自有命令收到可选第二参，含来源上下文、实际确认项、阶段、筛选与确认键。同步执行成功后才关闭会话；命令写回不重新触发联想。',
      lifecycle: '命名空间 ID 由平台注入（<组件 ID>.<局部 ID>）；局部 ID 禁点号（含点即伪造跨组件/内置身份）。停用/故障/代次释放整组件回收注册——不影响内置命令，不清用户键位。',
      errors: 'duplicate-command、history-forbidden（任一段占用 Ctrl/Cmd 撤销重做）、escape-forbidden、tab-forbidden（#125 Tab 固定链——「围栏越界 → 表格导航 → 行缩进」优先级不可绕；#427 收窄为裸 Tab 与 Shift+Tab 段，ctrl/alt/meta+Tab 放行——宿主/OS 占用组合不保证事件可达）、too-many（#450 默认绑定条数封顶 4，按原始数组长度计数）、非法 chord 等明确拒绝码；普通 API 拒绝不算故障。',
    },
    verification: ['test/unit/addonCommands.test.ts', 'test/unit/addonCommandService.test.ts', 'test/integration/suite/addonT10Cases.ts', 'test/browser/addonT10Commands.mjs'],
    introduced: '#359（T10）',
  },
  {
    id: 'menus-register',
    group: 'commands-menus-ui',
    title: '菜单项注册',
    layer: 'stable-candidate',
    endpoints: ['editor-page'],
    signatures: [
      {
        module: 'src/shared/addonCommands.ts',
        symbols: ['AddonMenuItemDefinition', 'addonMenuItemProblem'],
      },
      {
        module: 'src/shared/addonPage.ts',
        symbols: ['AddonSdkMenusFacet'],
      },
    ],
    purpose:
      '向统一右键菜单新增自己的菜单项：组件簇（addon.<组件 ID>）追加在内置三簇之后；label 自由文本，iconKey 须已在平台图标 key 表登记（组件不能注入新图标资产）。',
    semantics: {
      modes: 'when / enable 谓词输入为打开菜单时采集的结构化快照（MenuContextSnapshot）；结构敏感区置灰的安全降级矩阵由组件自行声明。',
      contextPayloads:
        '快照自 #436 起含三类可选场景命中负载，谓词可直接消费：table（表格网格坐标——内容行/列索引、行列总数、表格行区间、引用层级一致性；仅 zone=table 且解析树接管该表时在场，残缺表缺省）、link（链接族类 wikilink/link/autolink/loose + 目标原文 + 显示文字 + 源区间；仅 zone=normal 且命中时在场，嵌入 ![[…]] 与代码上下文/头区不采集）、graphic（图形块围栏行区间/语言/源码/svg 取图能力 + #438 起的渲染成功探针 rendered〔错误降级 false，探针不可得缺省〕；仅 zone=graphic 时在场）。负载只在对应 zone 出现——结构敏感区不采链接与安全降级矩阵对齐。',
      errors: 'label 空、icon-key 未登记、command 局部 ID 非法等明确拒绝。不提供覆写/隐藏/接管内置菜单项的任何入口（ADR-0012 菜单边界；结构性免疫：局部 ID 禁点号，传入的 id 不可能成为内置或另一组件的身份）。',
    },
    verification: ['test/unit/addonCommands.test.ts', 'test/integration/suite/addonT10Cases.ts', 'test/browser/addonT10Commands.mjs'],
    introduced: '#359（T10）',
  },
  {
    id: 'ui-buttons-panels',
    group: 'commands-menus-ui',
    title: '工具栏按钮与面板',
    layer: 'stable-candidate',
    endpoints: ['editor-page'],
    signatures: [
      {
        module: 'src/shared/addonUi.ts',
        symbols: ['ADDON_UI_BUTTON_SLOTS', 'AddonUiButtonDefinition', 'AddonUiPanelDefinition', 'AddonUiTargetGetter'],
      },
      {
        module: 'src/shared/addonPage.ts',
        symbols: ['AddonSdkUiFacet'],
      },
    ],
    purpose:
      '往平台预定义挂载点新增自己的界面元素：按钮唯一合法槽是工具栏左组尾部容器，面板唯一宿主是主编辑区尾部 dock（面板 chrome 与 dock 样式归平台，内容根内部样式归组件）。按钮动作二选一：挂接已注册命令（点击经命令体系执行、键位徽章取生效绑定）或自带回调。',
    semantics: {
      modes: '缺省 both；不匹配模式的按钮撤下（注册保留、切回重挂），不符面板强制关闭（不自动复活）。',
      lifecycle: '面板关闭（用户或组件 close）即容器移除、内容根脱挂——迟到结果结构上不可见；mount 异常回收并移除注册（不留半装配）；onClick/unmount 异常吞掉留痕（运行期回调异常不升级为全组件故障）；停用/故障/代次释放整组件回收。',
      errors: 'duplicate-button / duplicate-panel、slot-unknown（槽位白名单外——内置界面/侧栏/设置框架不可挂）、action-conflict / action-missing（动作二选一）、局部 ID 含点等明确拒绝。',
      autoRules: 'onClick 与面板 target 由平台注入当前活动视图句柄（焦点所在嵌入内部 Live → B，否则主正文 A——T06 句柄语义，操作归当前目标文档）。',
    },
    verification: ['test/unit/addonUi.test.ts', 'test/unit/addonUiRuntime.test.ts', 'test/integration/suite/addonT11Cases.ts', 'test/browser/addonT11Ui.mjs'],
    introduced: '#360（T11）',
  },
  // ---- ⑦ 粘贴转换 ----
  {
    id: 'paste-rules-register',
    group: 'paste-conversion',
    title: '声明式粘贴规则注册（enable 生命周期）',
    layer: 'stable-candidate',
    endpoints: ['host'],
    signatures: [
      {
        module: 'src/shared/addonPasteRules.ts',
        symbols: [
          'AddonPasteRuleDeclaration',
          'AddonPasteRuleMatch',
          'AddonPasteRuleOutput',
          'AddonPasteSlot',
          'AddonPasteSlotSource',
          'AddonPasteRegex',
          'AddonPastePredicate',
          'AddonPasteCondition',
          'AddonPasteConditionNode',
          'AddonPasteNestedRule',
          'AddonPasteRulesRegisterResult',
          'AddonPasteRulesSnapshot',
          'ADDON_PASTE_RULES_MAX_PER_ADDON',
          'ADDON_PASTE_RULES_MAX_DEPTH',
          'ADDON_PASTE_RULES_EVAL_STEP_BUDGET',
          'ADDON_PASTE_RULES_REGEX_PATTERN_LIMIT',
          'ADDON_PASTE_RULES_REGEX_INPUT_LIMIT',
          'ADDON_PASTE_RULES_CONDITION_NODES_LIMIT',
          'addonPasteRegexGroupInfo',
          'validateAddonPasteRuleDeclarations',
          'orderAddonPasteRules',
        ],
      },
      {
        module: 'src/host/addons/addonRegistry.ts',
        symbols: ['AddonPasteRulesContextApi'],
      },
    ],
    purpose:
      '组件在宿主运行生命周期（enable 上下文的 paste 面）登记可序列化粘贴转换规则：全部已打开与新打开的编辑器页面共用同一组有效规则，在富文本粘贴的 HTML→Markdown 遍历中消费——来源特化元素（如带私有属性的 span）可恢复为 Markdown 链接等结构，来源识别不进入内核。',
    semantics: {
      modes: '只作用于富文本粘贴链（HTML 载荷）；显式纯文本粘贴、代码/表格上下文与 plain 等值守卫不经规则。转换成功参与 hasFormatting 判定，最终结果与 plain 相同时仍走一次撤销路径。',
      coordinates:
        '规则语言为可序列化数据：匹配（标签名相等、属性条件全与——缺失与空串区分——＋可选条件树）＋取值槽（元素文本/指定属性/子内容转换结果/正则捕获组）＋模板产出（{{name}} 槽引用；字面部分是作者声明的静态 Markdown 结构不转义，文本/属性/捕获组槽按内置转义，URL 槽经既有 safeUrl 策略，children 槽不二次转义）或显式丢弃。正则为数据声明 pattern＋受限 flags（i/m/s/u，禁 g/y 有状态修饰符），注册时编译校验；捕获组取值支持整匹（组 0）/数字组/命名组，组引用越界或命名组缺失即拒绝。条件为 all/any/not 树（叶子：属性存在/相等、属性值正则、元素文本正则；空组合、非法节点与隐式真值形态拒绝）。嵌套转换在 children 槽声明子规则集（与顶层同一声明语言，ID 为槽内局部；子元素先子规则后内置，只沿子节点下降）。未知字段一律显式拒绝，不静默当成已声明形态。',
      lifecycle:
        '有效规则按优先级降序、组件稳定 ID 升序、规则稳定 ID 升序确定性执行（缺省优先级 0，顺序不取决于页面装载先后；children 子规则集递归同序）；对同一元素依次尝试、首条成功接管、单条失败继续、全部未成功回内置转换；内置 SCRIPT/STYLE 等忽略规则先行生效，组件规则不能复活已忽略节点；嵌套求值期间外层规则集不参与（不按规则 ID 回跳或再次转换自身）。停用、故障、单组释放与代次结束撤回相应规则并广播新快照（版本单调、内容等值不递增）；一次粘贴在使用开始时捕获快照，转换中不拼接两个注册代次，迟到旧版本快照不回退。预算集中定义：每组件至多 256 条规则声明（含嵌套子规则合计）、条件组合层级与规则嵌套层级各至多 16、单条规则条件树至多 64 节点、单次粘贴求值步数至多 100,000（规则尝试/条件节点/正则执行各计一步，超限停用规则、内置转换继续）。正则实现为运行环境原生 RegExp：同步、单次执行不可中断——步数预算计执行次数不是可中断超时；正则输入（元素文本/属性值）超过 4,096 字符按必需取值缺失处理（本规则失败，不截断不改写）。',
      autoRules: 'inlineMath 只接受 true，且须为独占模板的非 URL 文本槽。取命中元素内非块级 MathML 的 application/x-tex 注解，不做正文转义。宿主去除两端空白并以单美元符号包裹 TeX，必要时与邻接行内内容隔开。缺失、空白、跨行或不安全定界符回到下一规则或内置转换。blockMath: true 同样须是独占模板的非 URL 文本槽，不能与 inlineMath 共用。只读块级 MathML 的 application/x-tex 注解，保留 TeX 内部换行，用独立双美元定界行写入。注解缺失、空白、含双美元或在来源 HTML 表格、链接内让位；粘贴落点不能保留块结构时用原始纯文本。旧宿主拒绝尚不支持的整批声明，建议同现有规则分批登记。',
      errors: '四种可辨认拒绝：invalid-declaration（形状/未知操作/未知字段/非法正则——编译失败、flags 越集、组引用越界或命名组缺失——/空条件组合/条件或嵌套超深超节点数）/ duplicate-id / too-many / released（已终结代次的迟到注册）——普通 API 拒绝不算组件故障；整批拒绝不部分安装。',
    },
    verification: [
      'test/unit/addonPasteRules.test.ts',
      'test/unit/addonRuntimePasteRules.test.ts',
      'test/unit/htmlToMarkdownPasteRules.test.ts',
      'test/unit/richPasteAddonRules.test.ts',
      'test/browser/addonPasteRules.mjs',
      'test/browser/richPasteUndoHost.mjs',
      'test/integration/richPasteHostSuite.ts',
      'test/integration/addonFixtures/addon-paste-rules/extension.js',
    ],
    introduced: '#541（T01）；#542（T02 正则/条件/嵌套）',
  },
]

/** #859 从 GitHub Release 及所附 VSIX 盘点；证据见 test/addon-api/release-evidence.json。 */
const INITIAL_SHIPMENT = { kind: 'published', version: '1.0.0' } as const
export const ADDON_API_EXPERIMENTS: readonly AddonApiExperiment[] = [
  {
    entry: 'cm6', apiId: 'cm6-experimental', version: '1.1.0', firstShipment: INITIAL_SHIPMENT,
    decisions: [{
      kind: 'promote', decidedAt: '2026-12-16',
      targetHostVersion: '1.23.0', targetVersion: '1.11.0', stableApiId: 'page-cm6',
      reason: '页面共享运行时的实例身份、读树范围和按键边界已有构建与浏览器验证。',
      migration: '改用 sdk.cm6；兼容旧宿主时保留清单声明并回退到 sdk.experimental.cm6。',
    }],
  },
  {
    entry: 'headingFold', apiId: 'heading-fold-experimental', version: '1.0.0', firstShipment: INITIAL_SHIPMENT,
    decisions: [{
      kind: 'promote', decidedAt: '2026-12-16',
      targetHostVersion: '1.23.0', targetVersion: '1.11.0', stableApiId: 'page-heading-fold',
      reason: '按实例操作与只读拒绝行为已固定，折叠不修改正文。',
      migration: '改用 sdk.headingFold；兼容旧宿主时保留清单声明并回退到 sdk.experimental.headingFold。',
    }],
  },
  {
    entry: 'viewIdentity', apiId: 'view-identity-experimental', version: '1.0.0', firstShipment: INITIAL_SHIPMENT,
    decisions: [{
      kind: 'promote', decidedAt: '2026-12-16',
      targetHostVersion: '1.23.0', targetVersion: '1.11.0', stableApiId: 'page-view-identity',
      reason: '实例反查让组件无需猜测扩展槽所在视图，未装配时有明确返回值。',
      migration: '改用 sdk.viewIdentity；兼容旧宿主时保留清单声明并回退到 sdk.experimental.viewIdentity。',
    }],
  },
  {
    entry: 'syntax', apiId: 'syntax-experimental', version: '1.0.0', firstShipment: INITIAL_SHIPMENT,
    decisions: [{
      kind: 'promote', decidedAt: '2026-12-16',
      targetHostVersion: '1.23.0', targetVersion: '1.11.0', stableApiId: 'page-syntax',
      reason: '平台枚举和单点坐标已可独立于内核解析树使用。',
      migration: '改用 sdk.syntax；兼容旧宿主时保留清单声明并回退到 sdk.experimental.syntax。',
    }],
  },
  {
    entry: 'hostSettings', apiId: 'host-settings-experimental', version: '1.0.0', firstShipment: INITIAL_SHIPMENT,
    decisions: [{
      kind: 'promote', decidedAt: '2026-12-16',
      targetHostVersion: '1.23.0', targetVersion: '1.11.0', stableApiId: 'page-host-settings',
      reason: '白名单只读接口限定了暴露范围，设置快照与编辑器同步。',
      migration: '改用 sdk.hostSettings；兼容旧宿主时保留清单声明并回退到 sdk.experimental.hostSettings。',
    }],
  },
  { entry: 'suggestionPreview', apiId: 'suggestion-preview-experimental', version: '1.0.0', firstShipment: { kind: 'published', version: '1.23.0' }, decisions: [] },
  { entry: 'suggestionRender', apiId: 'suggestion-render-experimental', version: '1.0.0', firstShipment: { kind: 'published', version: '1.23.0' }, decisions: [] },
  { entry: 'suggestionCell', apiId: 'suggestion-cell-experimental', version: '1.0.0', firstShipment: { kind: 'published', version: '1.25.0' }, decisions: [] },
  { entry: 'suggestionLayout', apiId: 'suggestion-layout-experimental', version: '1.0.0', firstShipment: { kind: 'published', version: '1.23.0' }, decisions: [] },
]

/** 发行台账（API 版本独立于 Vsidian 本体版本号；如实区分候选与已发布） */
export const ADDON_API_RELEASES: readonly AddonApiReleaseRecord[] = [
  {
    version: '1.0.0',
    status: 'candidate',
    summary:
      '首个候选稳定 API：首版六组能力面（发现与安装/页面 SDK/输入行为/设置/渲染提供者/命令菜单界面）已随 T01–T12 实施与消费样例收敛；候选期内追加粘贴转换组（#541 T01 基础链路起）与 2026-10 扩展批次（文档导航 #543、只读引用浮窗与嵌入 #544/#545、主题登记 #546、设置页上下文 #553）。候选 = 形状已冻结待发行，尚未对外发布——发行前不产生兼容承诺；升级为 released 须在真实发行时人工落账并填实际发布日期。',
    experimental: [
      {
        entry: 'cm6',
        version: '1.1.0',
        status: 'candidate',
        note: '页面共享 CM6 运行时（experimental.cm6）。1.1.0 = #406 起暴露面含 language 语法树子集（syntaxTree / ensureSyntaxTree / syntaxTreeAvailable——最小集合，注册类成员不纳入）。使用须在清单 experimental 声明 cm6 兼容范围且含本版本；组件不得重打包 CM6（构建桥拒绝值导入 + 产物静态标记双防线）。实验入口可能随版本调整，不随稳定 API 弃用期限承诺。',
      },
      {
        entry: 'headingFold',
        version: '1.0.0',
        status: 'candidate',
        note: '页面 SDK 的标题折叠查询与命令（experimental.headingFold，#410）。1.0.0 首版候选：folds / foldable 查询（有效派生视图与可折叠全集，span 不含文本摘要）+ apply 五操作（选区驱动，编程触发与用户触发同链路）+ foldAt / unfoldAt 按区间键批量组合 + foldAll 可 upToLevel 参数化；Live-only（#419 翻案后维持：阅读视图消费同一折叠状态集呈现折叠，但折叠状态仍以 Live 编辑器 StateField 为单一事实源，阅读态交互走平台 UI 通道，API 拒绝面不变）。#426 起 folds 与 foldable 共享同一 doc 版本缓存（调用成本 O(标题数) 过滤，非全文档重扫），实例寻址可经 viewIdentity.instanceIdOf 反查。实验入口可能随版本调整，不随稳定 API 弃用期限承诺。',
      },
      {
        entry: 'viewIdentity',
        version: '1.0.0',
        status: 'candidate',
        note: '视图身份反查面（experimental.viewIdentity，#426）。1.0.0 首版候选：instanceIdOf（CM6 EditorView → views 面实例 ID；未装配身份的 view 返回 null）——keymap/扩展回调拿到 view 后据此反查实例，headingFold 等按 ID 寻址的 API 不再依赖「扩展槽仅挂主正文 Live 实例」的装配范围推定。闭包实现无 this 依赖（解构裸传安全）。实验入口可能随版本调整，不随稳定 API 弃用期限承诺。',
      },
      {
        entry: 'syntax',
        version: '1.0.0',
        status: 'candidate',
        note: '行类型与行内标记查询面（experimental.syntax，#433，#408 B+ 形态落定）。1.0.0 首版候选：lineTypeAt（八种行类型：frontmatter/code/formula/table/heading/quote/list/text——平台侧组合增量树、frontmatter 区间缓存与跨行公式块表，live 树对 fm 反语义、公式零语义由组合判定补齐）+ inlineAt（code/formula/none 位置级行内标记）+ nodeNames 诊断载荷（祖先链节点名快照，非稳定、不构成兼容承诺）。位置驱动单点查询（µs 级），不暴露树/节点句柄；Live-only。实验入口可能随版本调整，不随稳定 API 弃用期限承诺。',
      },
      {
        entry: 'hostSettings',
        version: '1.0.0',
        status: 'candidate',
        note: '宿主设置白名单读取面（experimental.hostSettings，#457）。1.0.0 首版候选：get 同步读白名单键当前生效值——首项 editor.readingBreaks（#423 阅读渲染宽松换行，easy-typing 严格换行门控的消费入口）；仅编辑器页；拉取式快照（宿主保存热更后下次 get 即新值，无 onDidChange 推送通知）；快照未达/缺键回定义表默认值；白名单外键 invalid-key 拒绝（读取范围收敛，不开放任意 configuration 全量读取）。实验入口可能随版本调整，不随稳定 API 弃用期限承诺。',
      },
    ],
  },
  {
    version: '1.1.0',
    status: 'released',
    releasedAt: '2026-10-16',
    summary:
      '首个随本体发行的稳定 API（随 Vsidian 1.1.0 发布）：1.0.0 候选面与候选期增补（粘贴转换组、2026-10 扩展批次）并入本版本；自本发行日起产生兼容承诺，弃用与移除受双移除门槛约束（两个后续 API 次版本且满 30 天）。此前各本体版本携带的候选面不追溯兼容承诺；experimental 实验入口维持候选口径（兼容清单整本台账唯一锚定，见 1.0.0 记录），不随稳定 API 弃用期限承诺。',
    // 实验入口跨版本唯一锚定（校验器拦截重复出现）；本版本不新增实验入口，
    // 既有五个入口的兼容清单保留在 1.0.0 记录，参考文档按全台账合并呈现。
    experimental: [],
  },
  {
    version: '1.2.0',
    status: 'released',
    releasedAt: '2026-10-18',
    summary:
      '兼容性修订（随 Vsidian 1.2.0 发布）：无新增能力面与实验入口。内核 Codex 主题退役（#535/T08）——旧键 appearance.mermaidTheme 不再参与主题首选解析，首选值域收窄为 default | <addonId>/<themeId>，存量 codex 按未知首选回落 default 显示且首选保留；resolveActiveTheme 对退役 codex 值按目录不命中处理（available=false、effective=default、preferred 保留）；preferredAvailable 收窄为仅 default 恒 true；v1.1.0 公开符号 resolveThemePreferred 双参与 CODEX_THEME_ID 保持编译期兼容并标 @deprecated（弃用与移除受双门槛约束）。',
    // 本版本不新增实验入口，既有五个入口的兼容清单保留在 1.0.0 记录，
    // 参考文档按全台账合并呈现。
    experimental: [],
  },
  {
    version: '1.3.0',
    status: 'released',
    releasedAt: '2026-10-20',
    summary:
      '新增能力与语义澄清（随 Vsidian 1.3.0 发布）：页面 SDK 新增可选只读 locale 面（编辑器页与设置页，#582）；settings.get() 快照新增可选成员 userValues 与 workspaceValues（各作用域层显式保存值，#590）；行为链 IME 组合定稿补驱动上下文 replaced 携带组合覆盖文本（取值范围放宽，类型形状不变，#593）。输入行为驱动语义归一——键入路径与表格空白行首笔规范化的 inputText 一律为原始键入字符（#597、#600），IME 定稿路径内置补全/包裹重建事务退出行为链驱动面（#595）；归一属兼容性修订而非破坏性变更（涉及形态从未载入已发行契约文档）。无新增实验入口。',
    // 本版本不新增实验入口，既有五个入口的兼容清单保留在 1.0.0 记录，
    // 参考文档按全台账合并呈现。
    experimental: [],
  },
  {
    version: '1.4.0',
    status: 'released',
    releasedAt: '2026-10-29',
    summary:
      '语义澄清（随 Vsidian 1.6.0 发布）：行为链驱动的代码上下文排除面收窄为块级（#649）——驱动门控与符号补全的代码上下文口径拆分，排除面为 frontmatter、围栏/缩进代码块与块级 HTML，行内代码内的键入（input.type）与 IME 定稿（input.type.compose）照常驱动恰一次、载荷形态与其他正文键入同构；删除白名单事件（delete.*）同样在行内代码内照常驱动。属兼容性修订而非破坏性变更（「代码上下文不驱动」从未在契约中承诺行内代码不驱动）。无新增能力面与实验入口。',
    // 本版本不新增实验入口，既有五个入口的兼容清单保留在 1.0.0 记录，
    // 参考文档按全台账合并呈现。
    experimental: [],
  },
  {
    version: '1.5.0',
    status: 'released',
    releasedAt: '2026-11-22',
    summary:
      '新增能力（随 Vsidian 1.8.0 发布）：声明式粘贴模板的可选 inlineMath 文本槽从非块级 MathML 注解提取 TeX 并还原行内公式（#694）。已有规则与无规则时的粘贴行为不变；无新增实验入口。',
    experimental: [],
  },
  {
    version: '1.6.0',
    status: 'released',
    releasedAt: '2026-11-23',
    summary:
      '新增能力（随 Vsidian 1.9.0 发布）：声明式粘贴模板的可选 blockMath 文本槽从块级 MathML 注解提取 TeX，保留公式内部换行并还原独立公式块（#707）。组件可分批登记以保留旧宿主支持的规则；无新增实验入口。',
    experimental: [],
  },
  {
    version: '1.7.0',
    status: 'released',
    releasedAt: '2026-11-26',
    summary:
      '新增能力（随 Vsidian 1.10.0 发布）：页面 SDK 的可选 refViews.registerMarkdownPreview 为特定 Markdown 文件格式提供只读的全文嵌入预览（#714）。既有引用接口保持兼容，无新增实验入口。',
    experimental: [],
  },
  {
    version: '1.8.0',
    status: 'released',
    releasedAt: '2026-12-03',
    summary:
      '新增能力（随 Vsidian 1.14.0 发布）：宿主 enable 上下文新增可选 exportConverters.register，为通用 Markdown 目录导出提供嵌入图稿与代码围栏转换（#732）。既有接口保持兼容，无新增实验入口。',
    experimental: [],
  },
  {
    version: '1.9.0',
    status: 'released',
    releasedAt: '2026-12-13',
    summary:
      '新增能力（随 Vsidian 1.18.0 发布）：新增图形渲染公共服务相关稳定能力——运行资源安装与受控读取（runtimeResources 及 setCustomSource，#797/#799）、系统工具路径登记与缺失检查（setup.tools 与 missingRuntime，#801）、按来源和程序授权的受控执行及程序链分区键 engineKey（#802）、按围栏真实来源读取文件、诊断跳回正文 revealLine、依赖变更订阅与缓存分区（#796/#804）、围栏大小写匹配与别名热更新（#800）、目录 Markdown 与 PDF 批量导出集中预检（#806）、编辑器直达组件设置与目标页轻提示（#792）及自绘设置页组合控件与权限定位（#799）。既有接口保持兼容，无新增实验入口。',
    experimental: [],
  },
  {
    version: '1.10.0',
    status: 'released',
    releasedAt: '2026-12-14',
    summary:
      '新增能力与兼容性修订（随 Vsidian 1.21.0 发布）：宿主 setup.tools 新增可选 registerDynamic，按已核验的程序路径动态补充相对安装文件，合并清单沿用现有预算、隔离与重新授权规则（#834）；实时预览的围栏来源（renderer-references.lifecycle）在仅编辑围栏外文字且能连续跟踪同一未改写围栏时保留原挂载结果与依赖订阅，阅读、弹窗和单图取图仍固定版本（#832）。既有接口保持兼容，无新增实验入口。',
    experimental: [],
  },
  {
    version: '1.11.0',
    status: 'released',
    releasedAt: '2026-12-16',
    removalPolicy: '5-days',
    summary:
      '新增能力、五项实验入口转正与新移除规则公告（随 Vsidian 1.23.0 发布）：将编辑器页的 sdk.cm6、sdk.headingFold、sdk.viewIdentity、sdk.syntax 与 sdk.hostSettings 转为稳定顶层入口（旧 sdk.experimental.* 兼容路径保留并共享实例）；新增宿主 callouts.register 类型登记（#862）与编辑器页 sdk.suggestions.register 输入联想平台（语法/选区/专用键触发 #869、异步分帧与连续插入 #870、按用途来源仲裁 #872、独立搜索与组合控件 #873、双链文件/标题/块查询与受控确认 #874/#878/#880）；新增三项实验入口 suggestionPreview / suggestionLayout / suggestionRender 1.0.0（#876/#877/#879，首次随 Vsidian 1.23.0 发行）；并公告自本版正式发行起，新稳定 API 弃用声明改按 5 天且跨两个后续 API 次版本执行（历史声明仍按 30 天）。',
    experimental: [],
  },
  {
    version: '1.12.0',
    status: 'released',
    releasedAt: '2026-12-19',
    summary:
      '新增能力与兼容性修订（随 Vsidian 1.25.0 发布，#895）：输入联想新增键盘快照与组合键/控件键订阅、查询与面板分离的会话信号、确认返回自有命令的来源与真实候选上下文、初始高亮策略、禁用候选提示及搜索框网格导航；命令默认绑定逐段保护历史键与退出键（新增 history-forbidden / escape-forbidden 拒绝码）；新增实验入口 suggestionCell 1.0.0（原生单元格自绘，首次随 Vsidian 1.25.0 发行）。既有接口保持兼容。',
    experimental: [],
  },
  {
    version: '1.13.0',
    status: 'released',
    releasedAt: '2026-12-20',
    summary:
      '随 Vsidian 1.26.0 发行：context.themes.register 支持登记编辑器主题、灯牌与预设笔记，图表主题可选提供灯牌及样图（#902）。组件停用或重新注册后，旧运行实例迟到的通道结果不再生效（#904）。既有接口保持兼容，无新增实验入口。',
    experimental: [],
  },
]
