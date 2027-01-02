// 设置定义与读写纯逻辑（#33）：单一事实源，宿主（settingsService）与
// webview（设置页渲染）两端共享，不依赖 vscode / DOM。
//
// 设计决策（工单 #33 + AGENTS.md「插件设置入口」约定）：
// - 存储与 schema 完全归 Vsidian 自有链路：不使用 workspace.getConfiguration，
//   不声明 contributes.configuration——设置项不出现在 VSCode 统一设置中心，
//   界面入口只有扩展自己的设置页。
// - 定义含键、类型、默认值；校验内建于类型（boolean 开关、string 枚举
//   （#93 i18n 语言设置型）、number 范围步进（#175 可读行宽滑块型））。
// - 生产注册表初始为空：设置页据此渲染空状态，不展示不能生效的占位开关；
//   后续工单接入实际设置项时在 PRODUCTION_SETTING_DEFINITIONS 追加。
// - 值域语义：无效存量（类型不符）恢复默认值；未知键（历史遗留）忽略；
//   补丁应用按批原子——任一键非法整批拒绝，有效值不落地。

// 纯类型导入：MessageKey 只用于 optionLabelKeys 的编译期约束（esbuild 剥除
// type import，字典字节不进 webview 产物——settings.ts 被两端共享）
import type { MessageKey } from './locales/en'
import { isMinimapWidth, MINIMAP_WIDTH_DEFAULT, MINIMAP_WIDTH_MAX, MINIMAP_WIDTH_MIN, MINIMAP_WIDTH_STEP } from './minimapPlan'
import { JIEBA_SOURCE_MODES, type JiebaSourceMode } from './jiebaManifest'
import { WIKILINK_INSERT_PATH_MODES, type WikilinkInsertPathMode } from './wikilinkInsertMode'
import { EDITOR_THEME_DEFAULT, isEditorThemeId, type EditorThemeId } from './editorThemes'
import {
  PDF_EXPORT_CUSTOM_MM_MAX,
  PDF_EXPORT_CUSTOM_MM_MIN,
  PDF_EXPORT_MARGIN_MM_MAX,
  PDF_EXPORT_MARGIN_MM_MIN,
  PDF_EXPORT_OPTIONS_DEFAULTS,
  PDF_EXPORT_SCALE_MAX,
  PDF_EXPORT_SCALE_MIN,
  PDF_ORIENTATIONS,
  PDF_PAGE_NUMBER_POSITIONS,
  PDF_PAPER_SIZE_KINDS,
} from './pdfExportOptions'

/** 协议载荷中的设置值：标量容器（协议层只约束形态，合法性由本模块按定义判定；
 *  放宽数值类型不需要改协议——「整体下发而非逐项布尔」的扩展预留） */
export type SettingsPayloadValue = boolean | number | string

/** 设置快照：键 → 当前生效值 */
export type SettingsPayload = Record<string, SettingsPayloadValue>

/** 单个设置项定义的公共字段 */
interface SettingDefinitionBase {
  /** 稳定标识（点分层级，如 'editor.lineNumbers'；不得为空串） */
  key: string
  /** 展示名消息键（#95 起语义为 MessageKey，渲染层经 t() 取词；非空由
   *  isSettingDefinition 保证，键存在性由语言包编译期 parity 保证） */
  titleKey: string
  /** 可选说明消息键（设置页副文案，同样经 t() 取词） */
  descriptionKey?: string
  /**
   * 可选依赖（#155 跟进）：本项可用的前提设置项 key（boolean 语义——
   * 依赖项开启时本项可用）。设置页据此自动灰化：依赖关闭时控件禁用、
   * 条目降不透明度，依赖恢复自动解灰；值不清除，依赖恢复后按原值生效。
   * 引用存在性与无环由 validateSettingDependencies 校验（生产注册表由
   * 单测钉住恒合法）；依赖链可传递（A 依赖 B、B 依赖 C 则逐级传导）。
   */
  dependsOn?: string
  /** 至少一个前置布尔项开启且自身可用；与其他依赖条件同时生效。 */
  dependsOnAny?: readonly string[]
  /**
   * 可选枚举值依赖（#163 验收反馈防呆）：依赖项（string 枚举型）当前值
   * ∈ values 时本项可用——语义为「仅这些取值下本设置才有意义」。依赖项
   * 自身灰化时传导（链式）；values ⊆ 依赖项枚举由校验把关。
   */
  dependsOnEnum?: { key: string; values: readonly string[] }
}

/** 布尔设置项（开关；#34「显示源文件行号」同型） */
export interface BooleanSettingDefinition extends SettingDefinitionBase {
  type: 'boolean'
  /** 默认值：缺省与无效存量的回退目标 */
  default: boolean
}

/**
 * 字符串枚举设置项（#93 i18n 设置 schema 扩展）：值域必填（枚举非空、
 * 无重复），默认值必须在值域内；设置页渲染为下拉控件，enum 顺序即选项
 * 顺序。optionLabels 提供枚举值 → 静态显示名（缺省显示原值；语言设置项的
 * 「语言自名不自译」约定见规格「语言设置项」）。optionLabelKeys（#96）
 * 提供枚举值 → 消息键，渲染层经 t() 取词——显示名随当前装配语言变化
 * （语言设置 auto 档「自动 / Auto」）。显示名优先级：optionLabels >
 * optionLabelKeys > 原值。键类型经 import type 引入（纯类型依赖，不把
 * 字典字节带进 webview 产物）。
 */
export interface StringEnumSettingDefinition extends SettingDefinitionBase {
  type: 'string'
  default: string
  /** 值域（非空、无重复） */
  enum: readonly string[]
  /** 可选：枚举值 → 选项静态显示名（不随语言变化，如语言自名） */
  optionLabels?: Readonly<Record<string, string>>
  /** 可选：枚举值 → 消息键（渲染层 t() 取词，随当前语言变化） */
  optionLabelKeys?: Readonly<Record<string, MessageKey>>
}

/**
 * 字符串自由文本设置项（#161 图片粘贴）：无值域的受限文本——长度上限
 * 必填（防误存超长字符串进 globalState 与协议载荷），设置页渲染为
 * text input。与 StringEnum 的分型判据是 enum 字段有无（两者 type 同为
 * 'string'，TS 经 `'enum' in def` 收窄）。
 */
export interface StringTextSettingDefinition extends SettingDefinitionBase {
  type: 'string'
  default: string
  /** 值长度上限（正整数；default 与存量/补丁值均不得超限） */
  maxLength: number
  format?: 'fontFamily' | 'color'
}

/**
 * 数字设置项（#175「可读行宽」起启用，本文件头注的 number 预留兑现）：
 * 范围与步进内建于类型——min/max/step 必为有限数、min ≤ max、step > 0、
 * default 在 [min, max] 内；校验只管类型与范围，步进倍数不强制（滑块产出
 * 步进值，手改存量允许任意范围内值）。0 是普通合法值——「0 = 铺满」的
 * 领域语义归各消费方解释（见 READABLE_LINE_WIDTH_* 注释），schema 不特判。
 * 设置页渲染为滑块控件（range），值文本显示消费方自定（如铺满档显示词）。
 */
export interface NumberSettingDefinition extends SettingDefinitionBase {
  type: 'number'
  default: number
  /** 值域下限（含） */
  min: number
  /** 值域上限（含） */
  max: number
  /** 步进（正有限数；显示与滑块粒度，不作为存量校验条件） */
  step: number
  /**
   * 可选：值 0 的显示词消息键（#175 可读行宽的「铺满」档）——设置页滑块
   * 的值文本与 aria-valuetext 在 0 时取此词，缺省显示原值。语义归消费方
   * （schema 不特判 0），显示归渲染层经本键取词（注册表驱动，无逐项特判）。
   */
  zeroLabelKey?: MessageKey
  /** 滑条首档保留为自动值，不作为实际尺寸。 */
  minLabelKey?: MessageKey
  /** 可选：静态单位后缀（如 'px'） */
  unit?: string
  /** 可选：随界面语言变化的单位后缀，优先于 unit */
  unitKey?: MessageKey
}

export type SettingDefinition =
  | BooleanSettingDefinition
  | StringEnumSettingDefinition
  | StringTextSettingDefinition
  | NumberSettingDefinition

/**
 * #34「显示行号」：实时预览侧 CM6 行号栏开关。键与消费方常量成对导出——
 * webview（syncController 的 Compartment 装配）与宿主（无直接消费，经快照
 * 透传）读同一键，避免字面量漂移。默认开启（首次安装即显示，工单 #34）。
 */
export const SHOW_LINE_NUMBERS_KEY = 'editor.lineNumbers'
export const SHOW_LINE_NUMBERS_DEFAULT = true
export const GIT_GUTTER_KEY = 'editor.gitGutter'
export const GIT_GUTTER_DEFAULT = false

/**
 * #296「块内表格渲染」：引用块/列表等容器内的表格是否网格化渲染
 * （仅 live 实时预览；#296 七轮用户决策——reading 不受此设置影响，
 * 始终按 markdown-it 原生渲染表格）。关闭后 live 容器内表格按源码
 * 文本呈现——#296 之前的容器行形态。归属「实验性功能」侧栏分组
 * （experimental.* 前缀）的首个标题组「表格行为」（experimental.table.*）。
 */
export const TABLE_BLOCK_RENDER_KEY = 'experimental.table.blockRender'
export const TABLE_BLOCK_RENDER_DEFAULT = true

/** 后台标签页保活：仅隐藏的编辑器计入预算；时长 0 表示仅按空间预算回收。 */
export const TAB_RETENTION_ENABLED_KEY = 'experimental.tabRetention.enabled'
export const TAB_RETENTION_ENABLED_DEFAULT = true
export const TAB_RETENTION_TTL_MINUTES_KEY = 'experimental.tabRetention.ttlMinutes'
export const TAB_RETENTION_TTL_MINUTES_DEFAULT = 30
export const TAB_RETENTION_MAX_PANELS_KEY = 'experimental.tabRetention.maxPanels'
export const TAB_RETENTION_MAX_PANELS_DEFAULT = 8
export const TAB_RETENTION_MAX_MEMORY_MB_KEY = 'experimental.tabRetention.maxMemoryMB'
export const TAB_RETENTION_MAX_MEMORY_MB_DEFAULT = 96

const TAB_RETENTION_SLIDERS = {
  [TAB_RETENTION_TTL_MINUTES_KEY]: { default: TAB_RETENTION_TTL_MINUTES_DEFAULT, min: 0, max: 60, step: 1 },
  [TAB_RETENTION_MAX_PANELS_KEY]: { default: TAB_RETENTION_MAX_PANELS_DEFAULT, min: 1, max: 20, step: 1 },
  [TAB_RETENTION_MAX_MEMORY_MB_KEY]: { default: TAB_RETENTION_MAX_MEMORY_MB_DEFAULT, min: 8, max: 256, step: 8 },
} as const

type TabRetentionSliderKey = keyof typeof TAB_RETENTION_SLIDERS

/** 范围内的值按从 min 起算的最近一档归一；越界不钳制，交给读写方处理。 */
export function normalizeTabRetentionNumber(key: TabRetentionSliderKey, value: unknown): number | undefined {
  const { min, max, step } = TAB_RETENTION_SLIDERS[key]
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max
    ? min + Math.round((value - min) / step) * step : undefined
}

/**
 * #79「代码块卡片」总开关：围栏代码块呈现态收起为卡片（隐藏围栏标记、
 * 头部横带 + 语言标签；行号/复制按钮子开关见 #80/#81 的
 * codeblock.lineNumbers / codeblock.copyButton，语法高亮见 #83 的
 * codeblock.highlight）。关闭后回到朴素源码围栏外观。键与消费方
 * （syncController 的 codeCardCompartment）成对导出。
 */
export const CODEBLOCK_CARD_KEY = 'codeblock.card'
export const CODEBLOCK_CARD_DEFAULT = true

/**
 * #80「卡内行号」子开关：卡片内代码行行首的块内行号（每块从 1 起、围栏
 * 行不占号）。依附卡片总开关——卡片关闭时本项无效。仅实时预览（Live）
 * 生效：阅读视图 2026-10 起不发射卡内行号，该键对阅读侧无操作。
 */
export const CODEBLOCK_LINE_NUMBERS_KEY = 'codeblock.lineNumbers'
export const CODEBLOCK_LINE_NUMBERS_DEFAULT = true

/**
 * #81「复制按钮」子开关：卡片头部悬停显现的复制按钮（点击经宿主剪贴板
 * API 复制代码体）。依附卡片总开关；编辑态同样常驻，收起态不发射。
 */
export const CODEBLOCK_COPY_BUTTON_KEY = 'codeblock.copyButton'
export const CODEBLOCK_COPY_BUTTON_DEFAULT = true

/**
 * #83「语法高亮」独立开关：tok-* token 着色（Lezer 语言包 + legacy-modes，
 * 两视图共用同一词表与色板）。独立于卡片——卡片关闭时朴素围栏仍可着色。
 */
export const CODEBLOCK_HIGHLIGHT_KEY = 'codeblock.highlight'
export const CODEBLOCK_HIGHLIGHT_DEFAULT = true
/**
 * #546 T07「统一主题」首选键：值 = 'default' | `<addonId>/<themeId>`
 * （组件主题稳定身份）。值域动态（组件主题随安装变化），schema 用受限
 * 自由文本承载——合法性由主题目录运行时解析（未命中目录的存量回落
 * default 显示，首选保留）。**唯一主题选择入口**：设置页外观第四页签
 * 「主题」自绘单选列表呈现，不走标准设置行（防第二入口）；渲染链路经
 * resolveThemePreferred 消费。#535 T08 后退役预设不再是合法主题身份
 * （无老用户存量，不做迁移——裸词旧值按未知首选走目录不命中回落）。
 */
export const APPEARANCE_THEME_KEY = 'appearance.theme'
export const APPEARANCE_THEME_DEFAULT = 'default'
/** 主题身份长度上限（addonId/themeId 各 64 + 分隔符的量级封顶） */
export const APPEARANCE_THEME_MAX_LENGTH = 192

/**
 * 主题首选写入补丁（设置页单选保存的纯逻辑）：只写新键完整主题身份。
 * #546 T07 曾以双键同拍投影旧 Mermaid 键；#535 T08 旧键定义删除后投影
 * 退役（写旧键会被定义校验拒绝；无老用户存量，不做迁移清理）。
 */
export function appearanceThemePatch(themeRef: string): Record<string, string> {
  return {
    [APPEARANCE_THEME_KEY]: themeRef,
  }
}

/**
 * 内置编辑器视觉主题设置键：值域见 EDITOR_THEME_IDS，明暗随 VS Code
 * 自动切换。与 `appearance.theme`
 * （图表/代码块组件主题）独立解耦，由设置页「外观 → 编辑器主题」页签单选
 * 控制，不走标准设置行；用户 CSS 片段层叠优先级恒高于内置编辑器主题。
 */
export const APPEARANCE_EDITOR_THEME_KEY = 'appearance.editorTheme'
export const APPEARANCE_EDITOR_THEME_DEFAULT: EditorThemeId = EDITOR_THEME_DEFAULT

const priority = (key: string, titleKey: MessageKey): StringEnumSettingDefinition => ({
  key, titleKey, type: 'string', enum: ['override', 'fallback'], default: 'override',
  optionLabelKeys: { override: 'typography.override', fallback: 'typography.fallback' },
})

const fontFamily = (key: string, titleKey: MessageKey, descriptionKey: MessageKey): StringTextSettingDefinition => ({
  key, type: 'string', default: '', maxLength: 256, format: 'fontFamily', titleKey, descriptionKey,
})

/** 0.50–3.00 倍，首档 0.49 只表示自动，与 1 倍（固定为基础字号）分开。 */
export const FONT_SCALE_GROUPS = [
  { titleKey: 'scale.headings', roles: ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'] },
  { titleKey: 'scale.code', roles: ['inlineCode', 'codeBlock'] },
  { titleKey: 'scale.other', roles: ['quote', 'table', 'list', 'footnote'] },
] as const
export type FontScaleRole = typeof FONT_SCALE_GROUPS[number]['roles'][number]
export const FONT_SCALE_SETTINGS = FONT_SCALE_GROUPS.flatMap(group => [...group.roles]).map(role => ({
  role, key: `appearance.scale.${role}`, titleKey: `scale.${role}`,
  type: 'number', min: 0.49, max: 3, step: 0.01, default: 0.49, minLabelKey: 'typography.auto', unit: '×',
} as const))

/** 每条滑杆的首档是「自动」，空文本也不参与层叠。 */
export const TYPOGRAPHY_SETTINGS: readonly SettingDefinition[] = [
  priority('appearance.font.priority', 'typography.fontPriority'),
  fontFamily('appearance.font.family', 'typography.family', 'typography.familyHint'),
  fontFamily('appearance.font.headingFamily', 'typography.headingFamily', 'typography.headingHint'),
  fontFamily('appearance.font.codeFamily', 'typography.codeFamily', 'typography.codeHint'),
  { key: 'appearance.font.size', type: 'number', min: 9, max: 32, step: 1, default: 9,
    titleKey: 'typography.size', minLabelKey: 'typography.auto', unit: 'px' },
  ...FONT_SCALE_SETTINGS,
  priority('appearance.spacing.priority', 'typography.spacingPriority'),
  { key: 'appearance.spacing.lineHeight', type: 'number', min: 1, max: 2.5, step: 0.05, default: 1,
    titleKey: 'typography.lineHeight', minLabelKey: 'typography.auto', unit: '×' },
  { key: 'appearance.spacing.letterSpacing', type: 'number', min: -0.1, max: 4, step: 0.1, default: -0.1,
    titleKey: 'typography.letterSpacing', minLabelKey: 'typography.auto', unit: 'px' },
  priority('appearance.colors.priority', 'typography.colorPriority'),
  { key: 'appearance.colors.primary', type: 'string', default: '', maxLength: 7, format: 'color',
    titleKey: 'typography.primary', descriptionKey: 'typography.primaryHint' },
  { key: 'appearance.colors.secondary', type: 'string', default: '', maxLength: 7, format: 'color',
    titleKey: 'typography.secondary', descriptionKey: 'typography.secondaryHint' },
]

/** 只接受字体名列表与实色；设置不承担 CSS 片段功能。 */
export function validAppearanceText(format: 'fontFamily' | 'color', value: string): boolean {
  if (!value) return true
  if (format === 'color') return /^#[\da-f]{6}$/i.test(value)
  return value.split(',').every(part => /^(?:[\p{L}\p{M}\p{N} _.-]+|"[^";{}\\\r\n]+"|'[^';{}\\\r\n]+')$/u.test(part.trim()))
}

export function appearanceEditorThemePatch(themeId: EditorThemeId): Record<string, string> {
  return {
    [APPEARANCE_EDITOR_THEME_KEY]: themeId,
  }
}

/**
 * #123「符号自动补全」开关：实时预览正文中键入起始符号自动补入闭合
 * 符号（含闭合越过与自动空对退格删除，注册表见 shared/symbols）。
 * 关闭后三条路径（补全/越过/空对删除）一并停用。
 */
export const SYMBOL_AUTOCOMPLETE_KEY = 'editor.symbolAutocomplete'
export const SYMBOL_AUTOCOMPLETE_DEFAULT = true

/**
 * #124「选区符号包裹」开关：有非空选区时键入注册包裹符号在选区两侧
 * 包裹并保持原文选中（跨段按空行拆段、多 range 原文保持；注册表
 * selectionWrap 登记）。与 #123 自动补全是两个独立开关，互不替代；
 * 关闭后包裹路径停用（键入回到普通替换选区语义），无选区补全不受
 * 影响；#125 Tab 越界为第三个独立布尔键（规格三独立开关）。
 */
export const SYMBOL_SELECTION_WRAP_KEY = 'editor.symbolSelectionWrap'
export const SYMBOL_SELECTION_WRAP_DEFAULT = true

/**
 * #125「符号 Tab 越界」开关：光标在有效成对围栏内部时 Tab 先到闭合
 * 标记左边界、再越过整个闭合标记（嵌套逐层退出；表格格内先越界后切格，
 * 围栏外沿用既有缩进）。与 #123/#124 是三个独立开关（规格三独立开关）；
 * 关闭后 Tab 回落既有表格导航/整行缩进行为。
 */
export const SYMBOL_TAB_ESCAPE_KEY = 'editor.symbolTabEscape'
export const SYMBOL_TAB_ESCAPE_DEFAULT = true

export const MINIMAP_LIVE_ENABLED_KEY = 'editor.minimapLive'
export const MINIMAP_READING_ENABLED_KEY = 'editor.minimapReading'
export const MINIMAP_ENABLED_KEYS = [MINIMAP_LIVE_ENABLED_KEY, MINIMAP_READING_ENABLED_KEY] as const
export const MINIMAP_ENABLED_DEFAULT = true
export const MINIMAP_WIDTH_KEY = 'editor.minimapWidth'

/**
 * #175「可读行宽」：正文内容列的最大宽度（px），Live 与阅读两模式共用
 * 一份值。**0 = 铺满**（不限宽，默认档）——两模式内容铺满主区可用宽度；
 * 非 0 值为列宽上限，内容自动避让右侧大纲栏收缩（min(设定宽, 可用宽)）
 * 并在主区水平居中、随侧栏开合动态跟随。应用层经 CSS 双变量落地：
 * --vsidian-reading-max-width（阅读）与 --vsidian-live-preview-max-width
 * （Live）——0 档产品不写内联变量（CSS 片段全层级常规规则可定制），
 * 非 0 档内联写两变量：根级片段覆盖需 !important，按视图作用域声明的
 * 后代级片段常规规则即生效（差异化路径）。键与消费方
 * （syncController 的应用器）成对导出，避免字面量漂移。
 */
export const READABLE_LINE_WIDTH_KEY = 'editor.readableLineWidth'
/** 默认 0 = 铺满（bug #174 修复语义：默认无限宽，阅读与 Live 默认一致） */
export const READABLE_LINE_WIDTH_DEFAULT = 0
/** 值域下限：0 即铺满档，不另设独立开关 */
export const READABLE_LINE_WIDTH_MIN = 0
/** 值域上限：1600px（更宽需求走铺满档） */
export const READABLE_LINE_WIDTH_MAX = 1600
/** 步进 20px（滑块粒度） */
export const READABLE_LINE_WIDTH_STEP = 20

/**
 * #222「嵌入最大高度」：Reading 正文嵌入卡片内容滚动区的限高（px）。
 * 短内容自然高度不受影响；超限内容内部滚动。规格一期初值 480px（视觉
 * 验收可校准的工程初值，不构成完成时限承诺）。键与消费方
 * （syncController 的 applyEmbedMaxHeightSetting → EmbedCardManager）
 * 成对导出，避免字面量漂移。
 */
export const EMBED_MAX_HEIGHT_KEY = 'embed.maxHeight'
/** 默认 480px（规格一期初值） */
export const EMBED_MAX_HEIGHT_DEFAULT = 480
/** 值域下限：低于一屏的卡片没有阅读价值 */
export const EMBED_MAX_HEIGHT_MIN = 160
/** 值域上限：更高需求属全屏阅读场景（直接打开原文档） */
export const EMBED_MAX_HEIGHT_MAX = 2000
/** 步进 20px（滑块粒度） */
export const EMBED_MAX_HEIGHT_STEP = 20
/** #244 A is depth 0; B/C/D are depths 1/2/3. */
export const EMBED_MAX_DEPTH_KEY = 'embed.maxDepth'
export const EMBED_MAX_DEPTH_DEFAULT = 3
export const EMBED_MAX_DEPTH_MIN = 1
export const EMBED_MAX_DEPTH_MAX = 6

/**
 * #237「多光标」开关：Live 正文多选区/副光标能力（Alt+点击添加光标、
 * Ctrl+Alt+Up/Down 上下添加光标、Esc 收敛）的总开关。开启时装配
 * allowMultipleSelections + drawSelection + clickAddsSelectionRange(alt)
 * 扩展组；关闭后整组退出——多 range 被折回主 range、绘制层撤下、副光标
 * 不可见，回到单选区行为。**独立于 #124 选区包裹**：包裹开关不再影响
 * 多选区可用性（关闭本项时跨段包裹文本仍生效，仅选区保持降级为单 range）。
 */
export const MULTI_CURSOR_KEY = 'editor.multicursor'
export const MULTI_CURSOR_DEFAULT = true

/**
 * 语言设置键（#93 预留，#96 注册定义与「常规」分区）：值域 auto | zh-cn |
 * en（StringEnumSettingDefinition），解析与语言包装配见 shared/locales。
 * 键常量先行导出——宿主 HTML 生成点读取快照中的该键决定注入语言（缺省
 * 走 auto 语义），设置项注册后无需再改取键方。
 */
export const LANGUAGE_KEY = 'general.language'

/** 语言设置默认值：auto（跟随 VSCode 显示语言解析，规格「两层语言模型」） */
export const LANGUAGE_DEFAULT = 'auto'

/**
 * #161「粘贴图片插入」总开关：Live 正文粘贴剪贴板图片时拦截并落盘为
 * 资产文件、光标处插入图片引用。关闭后粘贴回到 CM6 默认行为（零拦截）。
 * 键与消费方（webview paste 拦截守卫、宿主落盘链路）成对导出。
 */
export const IMAGE_PASTE_KEY = 'image.paste'
export const IMAGE_PASTE_DEFAULT = true
export const PASTE_PRESERVE_FORMATTING_KEY = 'editor.pastePreserveFormatting'
export const PASTE_EMPHASIS_BOUNDARY_KEY = 'editor.pasteEmphasisBoundary'
export const PASTE_ASK_BEFORE_KEY = 'editor.pasteAskBefore'
export const PASTE_SPLIT_UNDO_KEY = 'editor.pasteSplitUndo'

/**
 * #161 图片存放位置模式（StringEnum）：same-dir=与当前文件同目录（默认）；
 * workspace-root=工作区第一文件夹根 + 子路径；relative-to-file=当前文档
 * 所在目录 + 子路径。解析纯函数在 host/imagePastePlan（URI path 空间）。
 */
export const IMAGE_PASTE_LOCATION_KEY = 'image.pasteLocation'
export const IMAGE_PASTE_LOCATION_MODES = ['same-dir', 'workspace-root', 'relative-to-file'] as const
export type ImagePasteLocationMode = (typeof IMAGE_PASTE_LOCATION_MODES)[number]
export const IMAGE_PASTE_LOCATION_DEFAULT: ImagePasteLocationMode = 'same-dir'

/**
 * #556「内部链接类型」：双链联想确认时插入 `[[ ]]` 的文件路径形态三档。
 * shortest=尽可能简短（文件名可省 .md → 来源相对 → 绝对，经统一解析器核对，
 * 唯一性走索引数据面）；relative=基于当前笔记的相对路径（默认，现状风格；
 * 跨根/外部目标回退绝对保留身份）；absolute=宿主完整路径（Windows 盘符
 * `/` 分隔）。值域与档位语义的单一事实源在 shared/wikilinkInsertMode
 * （planWikilinkInsertPath 消费），此处只做键常量与注册。档位由宿主侧
 * 查询调用点从快照逐次读取传入（即时生效）；不批量转换既有正文。
 */
/** 链接前置图标开关：实时预览与阅读视图的链接左侧图标总开关（默认开）。 */
export const LINK_ICONS_KEY = 'link.icons'
export const LINK_ICONS_DEFAULT = true
/** 网络链接站点图标获取（宿主侧按 origin 受限请求；默认开，依赖总开关）。 */
export const LINK_WEB_ICONS_KEY = 'link.webIcons'
export const LINK_WEB_ICONS_DEFAULT = true

export const LINK_INSERT_PATH_TYPE_KEY = 'link.insertPathType'
export const LINK_INSERT_PATH_TYPE_MODES = WIKILINK_INSERT_PATH_MODES
export type LinkInsertPathTypeMode = WikilinkInsertPathMode
export const LINK_INSERT_PATH_TYPE_DEFAULT: LinkInsertPathTypeMode = 'relative'

/**
 * T01（#621）PDF 导出持久设置：浏览器路径 + 四项默认参数（规格 §2.4——
 * 模态是本次导出参数的界面，持久默认值只进自有设置页）。参数值域与校验
 * 单一事实源在 shared/pdfExportOptions（normalizePdfExportOptions 收敛，
 * 设置页 range/enum 控件仅限值域）；浏览器路径空串 = 自动发现（V01 三
 * 通道），路径无效的失败分态在导出任务层（configured-path-missing）。
 */
export const PDF_EXPORT_BROWSER_PATH_KEY = 'pdfExport.browserPath'
export const PDF_EXPORT_BROWSER_PATH_MAX_LENGTH = 1024
export const PDF_EXPORT_PAPER_KEY = 'pdfExport.paper'
export const PDF_EXPORT_ORIENTATION_KEY = 'pdfExport.orientation'
export const PDF_EXPORT_MARGIN_KEY = 'pdfExport.marginMm'
export const PDF_EXPORT_SCALE_KEY = 'pdfExport.scale'
// T05（#625）默认参数补全：自定义宽高 + 页眉/页码/书签（值域事实源
// shared/pdfExportOptions；模态每次 open/run 实时读快照）
export const PDF_EXPORT_CUSTOM_WIDTH_MM_KEY = 'pdfExport.customWidthMm'
export const PDF_EXPORT_CUSTOM_HEIGHT_MM_KEY = 'pdfExport.customHeightMm'
export const PDF_EXPORT_HEADER_KEY = 'pdfExport.headerEnabled'
export const PDF_EXPORT_HEADER_TITLE_KEY = 'pdfExport.headerTitle'
export const PDF_EXPORT_HEADER_DATE_KEY = 'pdfExport.headerDate'
export const PDF_EXPORT_PAGE_NUMBER_KEY = 'pdfExport.pageNumberEnabled'
export const PDF_EXPORT_PAGE_NUMBER_POSITION_KEY = 'pdfExport.pageNumberPosition'
export const PDF_EXPORT_BOOKMARKS_KEY = 'pdfExport.bookmarksEnabled'

/** 通用 Markdown 导出选项（与 PDF 模态默认值独立）。 */
export const EXPORT_SETTINGS_SECTION_ID = 'export'
export const MARKDOWN_EXPORT_CONVERT_EMBEDDED_DRAWINGS_KEY = 'markdownExport.convertEmbeddedDrawings'
export const MARKDOWN_EXPORT_RENDER_MERMAID_KEY = 'markdownExport.renderMermaid'
export const MARKDOWN_EXPORT_DIAGRAM_FORMAT_KEY = 'markdownExport.diagramFormat'
export const MARKDOWN_EXPORT_DIAGRAM_THEME_KEY = 'markdownExport.diagramTheme'
export const MARKDOWN_EXPORT_COMMENTS_KEY = 'markdownExport.comments'
export const MARKDOWN_EXPORT_FRONTMATTER_KEY = 'markdownExport.frontmatter'

const MARKDOWN_EXPORT_DIAGRAM_SWITCHES = [
  MARKDOWN_EXPORT_CONVERT_EMBEDDED_DRAWINGS_KEY,
  MARKDOWN_EXPORT_RENDER_MERMAID_KEY,
] as const

/**
 * #298「悬停预览引用文档」总开关：悬停触发引用视图浮层的全域启停。关闭后
 * 所有悬停路径（阅读正文、反链/出链面板、实时预览直接悬停与 Ctrl+悬停、
 * 悬停中补按 Ctrl 补触发）均不再打开浮层——门控在 webview 悬停入口
 * （hoverPopup 的 hoverPreviewAnchorEnter）前置拦截；正文嵌入卡片
 * （`![[…]]` 常驻呈现）不受影响；浮层既有消失语义不变（只辖「出现」）。
 * 键与消费方（syncController 的 hoverPreviewEnabled 投影）成对导出。
 */
export const HOVER_ENABLED_KEY = 'hover.enabled'
/** 默认 true：升级后既有悬停预览行为不变（#298 升级零迁移） */
export const HOVER_ENABLED_DEFAULT = true

/**
 * #221「实时预览中直接悬停显示」开关：Live 正文中悬停双链/普通 Markdown
 * 链接的触发条件——关闭（默认）需按住 Ctrl/Cmd 再悬停（防编辑途中指针扫过
 * 链接误开浮层），开启后无需修饰键直接悬停。键与消费方（syncController 的
 * Live mouseover 委托守卫）成对导出。#298 起归属「引用视图」组并改名——
 * 该组内有总开关（hover.enabled）管辖全域悬停，本开关只调节 Live 触发方式。
 */
export const HOVER_LIVE_DIRECT_KEY = 'hover.liveDirect'
/** 默认 false：Live 默认 Ctrl+悬停（规格一期口径） */
export const HOVER_LIVE_DIRECT_DEFAULT = false

/**
 * #577「大纲面板 Ctrl 悬停预览」开关：大纲条目上按住 Ctrl/Cmd 悬停弹出
 * 该标题的引用浮窗（当前文档全文渲染 + 锚点初始定位，与正文 `[[#标题]]`
 * 悬停同款语义）。**默认开启**；关闭后大纲 Ctrl 悬停不再弹浮窗（不按
 * Ctrl 的悬停恒不弹——无提示浮标语义）。受 `hover.enabled` 总开关管辖
 * （dependsOn 灰化联动；总开关关闭时全域悬停入口已被前置拦截）。键与
 * 消费方（syncController 的 outlineHoverPreviewEnabled 投影）成对导出。
 */
export const HOVER_OUTLINE_PREVIEW_KEY = 'hover.outlinePreview'
/** 默认 true：升级后大纲 Ctrl 悬停直接可用（#577 升级零迁移） */
export const HOVER_OUTLINE_PREVIEW_DEFAULT = true

/**
 * #299「悬停显示跳转目标」开关：悬停在引用上且本次悬停不会打开引用
 * 视图浮层时，稳定悬停后显示目标位置小浮标（统一自绘悬停提示体系承载，
 * 内容为目标相对其所属根的完整路径 + 源码形态锚点）。**独立于
 * hover.enabled 总开关**、不登记依赖——总开关关闭时提示反而成为悬停
 * 的唯一反馈，不应随之灰化。键与消费方（syncController 的 targetTip
 * 投影与 targetTip 模块门控）成对导出。
 */
export const HOVER_TARGET_TIP_KEY = 'hover.targetTip'
/** 默认 true：升级后新提示直接可用（#299 升级零迁移） */
export const HOVER_TARGET_TIP_DEFAULT = true

/**
 * #342（P3-10）「外链标题摘要预览」总开关：悬停 HTTP(S) 链接显示标题/
 * 摘要/域名卡片（宿主受限抓取元信息）。**默认关闭**——关闭态不发起
 * 任何 HTTP 或 DNS 请求（webview 预滤不放行外链锚点、宿主解析层复核
 * 兜底，双保险）。键与消费方（syncController 的 hoverExternalEnabled
 * 投影与 textEditorProvider 的 web 通道门控）成对导出。
 */
export const HOVER_EXTERNAL_ENABLED_KEY = 'hover.externalEnabled'
/** 默认 false：外链抓取是显式开启的联网能力（P3-U10 用户自控） */
export const HOVER_EXTERNAL_ENABLED_DEFAULT = false

/** 网页声明的封面会额外请求图片地址；独立选择加入。 */
export const HOVER_EXTERNAL_COVER_KEY = 'hover.externalCover'

/**
 * #342（P3-10）「外链预览形态」：card = 标题摘要域名卡片；page = 原网页
 * 浮层（#343/P3-11 起真实生效——宿主抓取附带 X-Frame-Options /
 * frame-ancestors 嵌入预检，已知拒绝或 HTTP 混合内容自动退回卡片并给
 * 真实原因；客户端 webview 以跨源沙箱 iframe 尽力显示，与宿主元信息
 * 抓取是两条独立网络路径——设置描述如实区分）。形态参与宿主抓取缓存
 * 键（规范 URL + 形态）。键与消费方（textEditorProvider 的 web 通道
 * shape 装配、webview 侧 notifyHoverExternalSettings 联动销毁）成对导出。
 */
export const HOVER_EXTERNAL_SHAPE_KEY = 'hover.externalShape'
export const HOVER_EXTERNAL_SHAPE_MODES = ['card', 'page'] as const
export type HoverExternalShapeMode = (typeof HOVER_EXTERNAL_SHAPE_MODES)[number]
/** 默认 card：卡片是无需联网执行呈现的安全形态 */
export const HOVER_EXTERNAL_SHAPE_DEFAULT: HoverExternalShapeMode = 'card'

/**
 * #161 图片存放子路径（自由文本，默认 assets）：workspace-root /
 * relative-to-file 模式下拼在根后；same-dir 模式不生效（描述文案写明）。
 * 目录解析拒绝绝对路径与 `..` 越界（违规粘贴失败通知，不落盘）。
 */
export const IMAGE_PASTE_SUBPATH_KEY = 'image.pasteSubpath'
export const IMAGE_PASTE_SUBPATH_DEFAULT = 'assets'
/** 子路径长度上限（与定义 maxLength 同源；防超长字符串进存储与消息） */
export const IMAGE_PASTE_SUBPATH_MAX_LENGTH = 200

/**
 * 「粘贴图片生成链接格式」：粘贴落盘后在光标处插入的图片引用语法两档。
 * markdown = 标准 Markdown 直链（默认，现状）；wikilink = 双链嵌入
 * `![[相对路径]]`——路径原样写入（空格不转义、不 percent-encode），落盘
 * 文件名 stem 追加清洗双链不可表达字符（`[]#^|`，全清洗为空回退时间戳
 * 名）；相对路径仍含不可表达字符（用户子路径目录段引入）时该次回退直
 * 链。路径形态固定为从当前文档目录出发的相对路径，不联动
 * `link.insertPathType`（那是双链联想的插入档位，语义不同）。值域消费方
 * 在 host/imagePastePlan（buildImagePasteInsertText）。
 */
export const IMAGE_PASTE_LINK_FORMAT_KEY = 'image.pasteLinkFormat'
export const IMAGE_PASTE_LINK_FORMAT_MODES = ['markdown', 'wikilink'] as const
export type ImagePasteLinkFormatMode = (typeof IMAGE_PASTE_LINK_FORMAT_MODES)[number]
export const IMAGE_PASTE_LINK_FORMAT_DEFAULT: ImagePasteLinkFormatMode = 'markdown'

/**
 * #239「分词引擎」：Ctrl+Left/Right 词级移动对连续中文段的切分引擎。
 * builtin = Intl.Segmenter（granularity 'word'，浏览器内置零体积，默认）；
 * jieba = jieba-wasm（资源经公共 CDN 按需下载到 globalStorage，锁定版本
 * + sha256 校验，失败或离线回退 builtin 并明确提示）。设置页呈现归编辑
 * 器页「中文分词」委托组（#264 起为编辑器页尾二级组，wordSegmentSettings），
 * 标准设置行呈现排除该前缀。
 */
export const WORD_SEGMENT_ENGINE_KEY = 'editor.wordSegmentEngine'
export const WORD_SEGMENT_ENGINE_MODES = ['builtin', 'jieba'] as const
export type WordSegmentEngineMode = (typeof WORD_SEGMENT_ENGINE_MODES)[number]
export const WORD_SEGMENT_ENGINE_DEFAULT: WordSegmentEngineMode = 'builtin'

/**
 * #239「jieba 下载源」：jsdelivr（默认）/ npmmirror / custom（自托管
 * 目录基址，见 JIEBA_CUSTOM_URL_KEY）/ local（#630 本地离线安装路径，
 * 见 JIEBA_LOCAL_PATH_KEY）。URL/路径构造纯逻辑在 shared/jiebaManifest；
 * 下载与本地读取均在宿主侧执行存 globalStorage（Remote SSH 在远程机）。
 */
export const WORD_SEGMENT_SOURCE_KEY = 'editor.wordSegmentSource'
export type WordSegmentSourceSetting = JiebaSourceMode
export const WORD_SEGMENT_SOURCE_DEFAULT: WordSegmentSourceSetting = 'jsdelivr'

/**
 * #239「自定义下载源基址」：custom 模式下生效的 https 目录 URL——两个
 * 锁定文件按 `基址/文件名` 拼接下载（文案写明目录内需含同名两文件）；
 * 非 custom 模式不生效。https 之外（含明文 http）拒绝下载。
 */
export const JIEBA_CUSTOM_URL_KEY = 'editor.wordSegmentJiebaUrl'
export const JIEBA_CUSTOM_URL_DEFAULT = ''
export const JIEBA_CUSTOM_URL_MAX_LENGTH = 500

/**
 * #630「本地离线安装路径」：local 模式下生效的本地路径——指向目录
 * （内含两个同名锁定文件）或 npm tarball（.tgz）文件；存在性与形态由
 * 宿主侧 stat 判定，逐文件 sha256 校验与网络下载同构。路径按宿主侧
 * 文件系统解析（Remote SSH 场景为远程机路径）；非 local 模式不生效。
 */
export const JIEBA_LOCAL_PATH_KEY = 'editor.wordSegmentJiebaLocalPath'
export const JIEBA_LOCAL_PATH_DEFAULT = ''
export const JIEBA_LOCAL_PATH_MAX_LENGTH = 1000

/**
 * #322「默认编辑器守护」开关：Markdown 默认编辑器被其他扩展抢占时的
 * 提示通知总开关（两态布尔，默认开）。关闭只停提示——检测、版本锁写回
 * 与手动改回（fixNow）不受影响（规格「守护模式」决策）。设置页呈现归
 * #323 常规页「默认编辑器」委托组（本票仅键与存储链路落地：标准设置行
 * 与搜索分组按 generalDefs 排除该键——wordSegment 排除同款）。键与
 * 消费方（host/editorGuardWiring 的 isGuardEnabled 端口）成对导出，
 * 避免字面量漂移。
 */
export const DEFAULT_EDITOR_GUARD_KEY = 'general.defaultEditorGuard'
export const DEFAULT_EDITOR_GUARD_DEFAULT = true

/**
 * #318「搜索定位打开提示」开关：从搜索结果打开 Vsidian 文档、面板首次
 * 激活时右下角提示气泡（带「定位」按钮）的总开关（两态布尔，默认值见
 * SEARCH_REVEAL_HINT_DEFAULT——默认关）。提示本身零副作用——不做剪贴
 * 板捕获/定位动作，按钮点击才进入既有显式定位链路（与命令同权同反馈）；
 * 关闭只停提示，命令与键位入口不受影响（见 docs/specs/search-reveal.md
 * 「打开提示」节）。键与消费方（宿主 textEditorProvider 的
 * maybeShowSearchRevealHint 门控）成对导出。
 * 设置页归「常规」首组，沿用原持久化键。
 */
export const SEARCH_REVEAL_HINT_KEY = 'editor.searchRevealHint'
/** 默认 false（2026-10-04 用户裁定）：提示是猜测性的（宿主无打开来源
 *  信号，非搜索来源打开也会弹），默认关闭由用户显式开启 */
export const SEARCH_REVEAL_HINT_DEFAULT = false

/**
 * #423「阅读宽松换行」开关：阅读视图（含嵌入卡片/悬停浮层的 Markdown
 * 内容）段内单换行是否渲染为 <br>（markdown-it breaks 选项）。关闭
 * （默认）维持 CommonMark 严格软换行——单换行拼回同段，可见换行需行尾
 * 双空格或空行分段；开启后与 Live 按源文行的呈现一致（宽松形态，对齐
 * VSCode markdown.preview.breaks 开启档与 Obsidian 默认行为）。**仅辖
 * 阅读渲染**：Live 编辑按源文行呈现、不随本开关变化。键与消费方
 * （syncController 的 applyReadingBreaksSetting → readingBlocks 的
 * applyReadingRendererBreaks）成对导出，避免字面量漂移。
 */
export const READING_BREAKS_KEY = 'editor.readingBreaks'
/** 默认 false：严格软换行维持既有呈现（对齐 VSCode markdown.preview.breaks 默认） */
export const READING_BREAKS_DEFAULT = false

export const READING_TABLE_LAYOUT_KEY = 'editor.readingTableLayout'
export const READING_TABLE_LAYOUT_MODES = ['wrap', 'single-line'] as const
export type ReadingTableLayoutMode = typeof READING_TABLE_LAYOUT_MODES[number]
export const READING_TABLE_LAYOUT_DEFAULT: ReadingTableLayoutMode = 'wrap'
export const READING_TABLE_STICKY_HEADER_KEY = 'editor.readingTableStickyHeader'
export const READING_TABLE_STICKY_HEADER_DEFAULT = true

/**
 * #743 HTML 源码淡显：实时预览中渲染后没有任何可见输出的 HTML 片段（隐身
 * 片段，如空锚点 `<a id="x"></a>`）在原位以淡色只读显示源码；光标移入即恢复
 * 为可编辑源码。默认 false——关闭时与现状一致（隐身片段整行不可见）。键与
 * 消费方（liveInstance 的 applyHtmlFadedSourceSetting → htmlFadedSource 的
 * liveHtmlFadedSource facet）成对导出，避免字面量漂移。
 */
export const HTML_FADED_SOURCE_KEY = 'editor.htmlFadedSource'
export const HTML_FADED_SOURCE_DEFAULT = false

/**
 * 生产设置定义注册表：#33 交付空状态页面与完整数据链路，#34 加入首个
 * 实际设置项「显示行号」（设置页自此渲染真实开关），#79 加入「代码块卡片」，
 * #80 加入「卡内行号」，#81 加入「复制按钮」，#83 加入「语法高亮」，#96
 * 加入「界面语言」（首个 string 枚举项，归属设置页「常规」分组——键前缀
 * general.* 的定义渲染进常规分组，见 settingsPageView 分组规则），#123
 * 加入「符号自动补全」，#124 加入「选区符号包裹」，#125 加入「符号 Tab
 * 越界」（三者独立布尔开关，见上方键常量注释），#161 加入图片粘贴三件
 * （总开关 / 存放模式枚举 / 子路径自由文本，首个 StringText 型），#423
 * 加入「阅读宽松换行」（阅读渲染 breaks 开关）。
 * #95 i18n 起文案字段键化（titleKey/descriptionKey → 字典 setting.*），
 * 注册表不再含用户可见字面量。
 */
export const PRODUCTION_SETTING_DEFINITIONS: readonly SettingDefinition[] = [
  {
    key: LANGUAGE_KEY,
    type: 'string',
    default: LANGUAGE_DEFAULT,
    enum: ['auto', 'zh-cn', 'en'],
    titleKey: 'setting.language.title',
    descriptionKey: 'setting.language.description',
    // 语言自名不自译（规格「语言设置项」）：静态直显，不随界面语言翻译
    optionLabels: { 'zh-cn': '简体中文', en: 'English' },
    // auto 档例外：随当前界面语言取词（自动 / Auto）
    optionLabelKeys: { auto: 'setting.languageAuto' },
  },
  {
    key: SHOW_LINE_NUMBERS_KEY,
    type: 'boolean',
    default: SHOW_LINE_NUMBERS_DEFAULT,
    titleKey: 'setting.editorLineNumbers.title',
    descriptionKey: 'setting.editorLineNumbers.description',
  },
  {
    key: GIT_GUTTER_KEY,
    type: 'boolean',
    default: GIT_GUTTER_DEFAULT,
    titleKey: 'setting.gitGutter.title',
    descriptionKey: 'setting.gitGutter.description',
  },
  {
    // #296 块内表格渲染（experimental.table.* 域 → 实验性页「表格行为」
    // 组：experimentalDefs / experimentalTableDefs 收纳，侧栏独立分组）
    key: TABLE_BLOCK_RENDER_KEY,
    type: 'boolean',
    default: TABLE_BLOCK_RENDER_DEFAULT,
    titleKey: 'setting.experimentalTableRender.title',
    descriptionKey: 'setting.experimentalTableRender.description',
  },
  {
    key: TAB_RETENTION_ENABLED_KEY,
    type: 'boolean',
    default: TAB_RETENTION_ENABLED_DEFAULT,
    titleKey: 'setting.experimentalTabRetentionEnabled.title',
    descriptionKey: 'setting.experimentalTabRetentionEnabled.description',
  },
  {
    key: TAB_RETENTION_TTL_MINUTES_KEY,
    type: 'number',
    ...TAB_RETENTION_SLIDERS[TAB_RETENTION_TTL_MINUTES_KEY],
    zeroLabelKey: 'setting.experimentalTabRetentionNoTtl',
    unitKey: 'setting.unitMinutes',
    dependsOn: TAB_RETENTION_ENABLED_KEY,
    titleKey: 'setting.experimentalTabRetentionTtl.title',
    descriptionKey: 'setting.experimentalTabRetentionTtl.description',
  },
  {
    key: TAB_RETENTION_MAX_PANELS_KEY,
    type: 'number',
    ...TAB_RETENTION_SLIDERS[TAB_RETENTION_MAX_PANELS_KEY],
    unitKey: 'setting.unitTabs',
    dependsOn: TAB_RETENTION_ENABLED_KEY,
    titleKey: 'setting.experimentalTabRetentionMaxPanels.title',
    descriptionKey: 'setting.experimentalTabRetentionMaxPanels.description',
  },
  {
    key: TAB_RETENTION_MAX_MEMORY_MB_KEY,
    type: 'number',
    ...TAB_RETENTION_SLIDERS[TAB_RETENTION_MAX_MEMORY_MB_KEY],
    unitKey: 'setting.unitMegabytes',
    dependsOn: TAB_RETENTION_ENABLED_KEY,
    titleKey: 'setting.experimentalTabRetentionMaxMemory.title',
    descriptionKey: 'setting.experimentalTabRetentionMaxMemory.description',
  },
  {
    key: CODEBLOCK_CARD_KEY,
    type: 'boolean',
    default: CODEBLOCK_CARD_DEFAULT,
    titleKey: 'setting.codeblockCard.title',
    descriptionKey: 'setting.codeblockCard.description',
  },
  {
    key: CODEBLOCK_LINE_NUMBERS_KEY,
    type: 'boolean',
    default: CODEBLOCK_LINE_NUMBERS_DEFAULT,
    titleKey: 'setting.codeblockLineNumbers.title',
    descriptionKey: 'setting.codeblockLineNumbers.description',
    dependsOn: CODEBLOCK_CARD_KEY,
  },
  {
    key: CODEBLOCK_COPY_BUTTON_KEY,
    type: 'boolean',
    default: CODEBLOCK_COPY_BUTTON_DEFAULT,
    titleKey: 'setting.codeblockCopyButton.title',
    descriptionKey: 'setting.codeblockCopyButton.description',
    dependsOn: CODEBLOCK_CARD_KEY,
  },
  {
    key: CODEBLOCK_HIGHLIGHT_KEY,
    type: 'boolean',
    default: CODEBLOCK_HIGHLIGHT_DEFAULT,
    titleKey: 'setting.codeblockHighlight.title',
    descriptionKey: 'setting.codeblockHighlight.description',
  },
  {
    // #546 T07 统一主题首选：动态值域（default/组件主题身份）用受限
    // 自由文本承载；设置页呈现归外观「主题」页签自绘单选（AppearanceSection
    // 排除标准行——同 wordSegment 先例「键进注册表 + 标准行排除 + 委托组
    // 自绘」形态），持久化/快照/广播走标准链路。
    // #535 T08：旧 Mermaid 预设键的定义条目已随旧预设退役删除（快
    // 照不再含旧键）；本键为唯一主题选择键。
    key: APPEARANCE_THEME_KEY,
    type: 'string',
    default: APPEARANCE_THEME_DEFAULT,
    maxLength: APPEARANCE_THEME_MAX_LENGTH,
    titleKey: 'setting.theme.title',
    descriptionKey: 'setting.theme.description',
  },
  {
    // 内置编辑器整体视觉主题：与图表/代码块主题（appearance.theme）按作用
    // 类型解耦，由「外观 → 编辑器主题」页签自绘单选承载。
    key: APPEARANCE_EDITOR_THEME_KEY,
    type: 'string',
    default: APPEARANCE_EDITOR_THEME_DEFAULT,
    maxLength: 256,
    titleKey: 'setting.editorTheme.title',
    descriptionKey: 'setting.editorTheme.description',
  },
  ...TYPOGRAPHY_SETTINGS,
  {
    key: SYMBOL_AUTOCOMPLETE_KEY,
    type: 'boolean',
    default: SYMBOL_AUTOCOMPLETE_DEFAULT,
    titleKey: 'setting.symbolAutocomplete.title',
    descriptionKey: 'setting.symbolAutocomplete.description',
  },
  {
    key: PASTE_PRESERVE_FORMATTING_KEY,
    type: 'boolean', default: true,
    titleKey: 'setting.pastePreserveFormatting.title',
    descriptionKey: 'setting.pastePreserveFormatting.description',
  },
  {
    key: PASTE_EMPHASIS_BOUNDARY_KEY,
    type: 'string', default: 'entity',
    enum: ['entity', 'space'],
    titleKey: 'setting.pasteEmphasisBoundary.title',
    descriptionKey: 'setting.pasteEmphasisBoundary.description',
    optionLabelKeys: {
      entity: 'setting.pasteEmphasisBoundary.entity',
      space: 'setting.pasteEmphasisBoundary.space',
    },
    dependsOn: PASTE_PRESERVE_FORMATTING_KEY,
  },
  {
    key: PASTE_SPLIT_UNDO_KEY,
    type: 'boolean', default: true,
    titleKey: 'setting.pasteSplitUndo.title',
    descriptionKey: 'setting.pasteSplitUndo.description',
    dependsOn: PASTE_PRESERVE_FORMATTING_KEY,
  },
  {
    key: PASTE_ASK_BEFORE_KEY,
    type: 'boolean', default: true,
    titleKey: 'setting.pasteAskBefore.title',
    descriptionKey: 'setting.pasteAskBefore.description',
    dependsOn: PASTE_PRESERVE_FORMATTING_KEY,
  },
  {
    key: SYMBOL_SELECTION_WRAP_KEY,
    type: 'boolean',
    default: SYMBOL_SELECTION_WRAP_DEFAULT,
    titleKey: 'setting.symbolSelectionWrap.title',
    descriptionKey: 'setting.symbolSelectionWrap.description',
  },
  {
    key: SYMBOL_TAB_ESCAPE_KEY,
    type: 'boolean',
    default: SYMBOL_TAB_ESCAPE_DEFAULT,
    titleKey: 'setting.symbolTabEscape.title',
    descriptionKey: 'setting.symbolTabEscape.description',
  },
  {
    // #237 多光标（editor.multicursor 域 → 编辑器页「编辑」组：与 symbol/
    // codeblock/image 前缀并列的编辑行为组，editingDefs 收纳）
    key: MULTI_CURSOR_KEY,
    type: 'boolean',
    default: MULTI_CURSOR_DEFAULT,
    titleKey: 'setting.multicursor.title',
    descriptionKey: 'setting.multicursor.description',
  },
  // #161 图片粘贴：总开关 + 存放模式枚举 + 子路径自由文本（首个
  // StringTextSettingDefinition——设置页 text input 控件分支随本批接入）
  {
    key: IMAGE_PASTE_KEY,
    type: 'boolean',
    default: IMAGE_PASTE_DEFAULT,
    titleKey: 'setting.imagePaste.title',
    descriptionKey: 'setting.imagePaste.description',
  },
  {
    key: IMAGE_PASTE_LOCATION_KEY,
    type: 'string',
    default: IMAGE_PASTE_LOCATION_DEFAULT,
    enum: IMAGE_PASTE_LOCATION_MODES,
    titleKey: 'setting.imagePasteLocation.title',
    descriptionKey: 'setting.imagePasteLocation.description',
    // 总开关关闭时模式选择一并灰化（子路径经 dependsOnEnum 链级联）
    dependsOn: IMAGE_PASTE_KEY,
    optionLabelKeys: {
      'same-dir': 'setting.imagePasteLocationSameDir',
      'workspace-root': 'setting.imagePasteLocationWorkspaceRoot',
      'relative-to-file': 'setting.imagePasteLocationRelativeToFile',
    },
  },
  {
    key: IMAGE_PASTE_SUBPATH_KEY,
    type: 'string',
    default: IMAGE_PASTE_SUBPATH_DEFAULT,
    maxLength: IMAGE_PASTE_SUBPATH_MAX_LENGTH,
    titleKey: 'setting.imagePasteSubpath.title',
    descriptionKey: 'setting.imagePasteSubpath.description',
    // #163 验收反馈防呆：子路径只对后两种存放模式生效——同目录模式下
    // 控件灰化禁改（值不清除，切回有效模式按原值生效）；依赖链经
    // pasteLocation 的 dependsOn 传导（总开关关闭时整组灰化）
    dependsOnEnum: {
      key: IMAGE_PASTE_LOCATION_KEY,
      values: ['workspace-root', 'relative-to-file'],
    },
  },
  {
    // 粘贴图片生成链接格式（markdown 直链 / wikilink 双链嵌入）：随总
    // 开关灰化（关闭时无粘贴接管，格式无生效面）
    key: IMAGE_PASTE_LINK_FORMAT_KEY,
    type: 'string',
    default: IMAGE_PASTE_LINK_FORMAT_DEFAULT,
    enum: IMAGE_PASTE_LINK_FORMAT_MODES,
    titleKey: 'setting.imagePasteLinkFormat.title',
    descriptionKey: 'setting.imagePasteLinkFormat.description',
    dependsOn: IMAGE_PASTE_KEY,
    optionLabelKeys: {
      markdown: 'setting.imagePasteLinkFormatMarkdown',
      wikilink: 'setting.imagePasteLinkFormatWikilink',
    },
  },
  {
    key: READABLE_LINE_WIDTH_KEY,
    type: 'number',
    default: READABLE_LINE_WIDTH_DEFAULT,
    min: READABLE_LINE_WIDTH_MIN,
    max: READABLE_LINE_WIDTH_MAX,
    step: READABLE_LINE_WIDTH_STEP,
    titleKey: 'setting.readableLineWidth.title',
    descriptionKey: 'setting.readableLineWidth.description',
    zeroLabelKey: 'setting.readableLineWidthFill',
    unit: 'px',
  },
  {
    key: MINIMAP_LIVE_ENABLED_KEY,
    type: 'boolean',
    default: MINIMAP_ENABLED_DEFAULT,
    titleKey: 'setting.minimapLive.title',
    descriptionKey: 'setting.minimapLive.description',
  },
  {
    key: MINIMAP_READING_ENABLED_KEY,
    type: 'boolean',
    default: MINIMAP_ENABLED_DEFAULT,
    titleKey: 'setting.minimapReading.title',
    descriptionKey: 'setting.minimapReading.description',
  },
  {
    key: MINIMAP_WIDTH_KEY,
    type: 'number',
    default: MINIMAP_WIDTH_DEFAULT,
    min: MINIMAP_WIDTH_MIN,
    max: MINIMAP_WIDTH_MAX,
    step: MINIMAP_WIDTH_STEP,
    unit: 'px',
    dependsOnAny: MINIMAP_ENABLED_KEYS,
    titleKey: 'setting.minimapWidth.title',
    descriptionKey: 'setting.minimapWidth.description',
  },
  {
    // #298 悬停预览总开关（hover.* 域 → 设置页「文件与链接」分页「引用视图」
    // 组：组内首项，#332 自编辑器页迁入；注册表顺序即组内渲染顺序）
    key: HOVER_ENABLED_KEY,
    type: 'boolean',
    default: HOVER_ENABLED_DEFAULT,
    titleKey: 'setting.hoverEnabled.title',
    descriptionKey: 'setting.hoverEnabled.description',
  },
  {
    // #221 Live 直接悬停（hover.* 域 → 设置页「文件与链接」分页「引用视图」
    // 组：#298 自「显示」组迁入并改名「实时预览中直接悬停显示」，总开关之后
    // 第二项；#332 起分页随组迁至文件与链接）
    key: HOVER_LIVE_DIRECT_KEY,
    type: 'boolean',
    default: HOVER_LIVE_DIRECT_DEFAULT,
    titleKey: 'setting.hoverLiveDirect.title',
    descriptionKey: 'setting.hoverLiveDirect.description',
    // #332 灰化联动补漏：本项只在总开关开启时生效（描述既有口径），登记
    // 依赖后设置页随总开关灰化/解灰（值不清除）。targetTip 明确独立不登记
    // （#299：总开关关闭时提示反而是悬停的唯一反馈）
    dependsOn: HOVER_ENABLED_KEY,
  },
  {
    // #577 大纲面板 Ctrl 悬停预览（hover.* 域 → 「引用视图」组：直接悬停
    // 显示之后、跳转目标提示之前——同为触发方式调节项）：按住 Ctrl/Cmd
    // 悬停大纲条目弹出该标题的引用浮窗；受总开关管辖（dependsOn 灰化联动
    // 对齐 liveDirect 先例）
    key: HOVER_OUTLINE_PREVIEW_KEY,
    type: 'boolean',
    default: HOVER_OUTLINE_PREVIEW_DEFAULT,
    titleKey: 'setting.hoverOutlinePreview.title',
    descriptionKey: 'setting.hoverOutlinePreview.description',
    dependsOn: HOVER_ENABLED_KEY,
  },
  {
    // #299 跳转目标提示（hover.* 域 → 设置页「文件与链接」分页「引用视图」组：
    // 直接悬停显示之后、嵌入展开层级之前——组内第三项；独立于总开关不登记
    // dependsOn，总开关关闭时提示是悬停的唯一反馈、不随其灰化）
    key: HOVER_TARGET_TIP_KEY,
    type: 'boolean',
    default: HOVER_TARGET_TIP_DEFAULT,
    titleKey: 'setting.hoverTargetTip.title',
    descriptionKey: 'setting.hoverTargetTip.description',
  },
  {
    // #342（P3-10）外链预览总开关（hover.* 域 → 设置页「文件与链接」分页
    // 「引用视图」组：跳转目标提示之后——组内第四项）：默认关闭（关闭态
    // 零 HTTP/DNS 请求）；开启后悬停 HTTP(S) 链接经宿主受限抓取显示
    // 标题/摘要/域名卡片
    key: HOVER_EXTERNAL_ENABLED_KEY,
    type: 'boolean',
    default: HOVER_EXTERNAL_ENABLED_DEFAULT,
    titleKey: 'setting.hoverExternalEnabled.title',
    descriptionKey: 'setting.hoverExternalEnabled.description',
    // 外链能力独立于悬停总开关（hover.enabled 管辖浮层出现，本开关管辖联网
    // 抓取——总开关关闭时浮层本就不开，本开关不必随之灰化）……但产品语义
    // 上「悬停预览关闭时外链卡片同样不出现」，独立呈现更诚实地反映两个
    // 开关各自的管辖面，不登记 dependsOn
  },
  {
    // #342（P3-10）外链预览形态（hover.* 域 → 「引用视图」组第五项）：
    // card 卡片（本票）/ page 原网页（#343 预留）；依赖外链总开关灰化
    //（值不清除——重新开启后按原值生效）
    key: HOVER_EXTERNAL_SHAPE_KEY,
    type: 'string',
    default: HOVER_EXTERNAL_SHAPE_DEFAULT,
    enum: HOVER_EXTERNAL_SHAPE_MODES,
    titleKey: 'setting.hoverExternalShape.title',
    descriptionKey: 'setting.hoverExternalShape.description',
    dependsOn: HOVER_EXTERNAL_ENABLED_KEY,
    optionLabelKeys: {
      card: 'setting.hoverExternalShapeCard',
      page: 'setting.hoverExternalShapePage',
    },
  },
  {
    key: HOVER_EXTERNAL_COVER_KEY,
    type: 'boolean',
    default: false,
    titleKey: 'setting.hoverExternalCover.title',
    descriptionKey: 'setting.hoverExternalCover.description',
    dependsOn: HOVER_EXTERNAL_ENABLED_KEY,
  },
  {
    // #244 嵌入展开层级（embed.* 域 → 设置页「文件与链接」分页「引用视图」组：
    // #298 自「显示」组迁入，取值/范围/生效行为零迁移，仅呈现位置变化）
    key: EMBED_MAX_DEPTH_KEY,
    type: 'number',
    default: EMBED_MAX_DEPTH_DEFAULT,
    min: EMBED_MAX_DEPTH_MIN,
    max: EMBED_MAX_DEPTH_MAX,
    step: 1,
    titleKey: 'setting.embedMaxDepth.title',
    descriptionKey: 'setting.embedMaxDepth.description',
  },
  {
    // #222 嵌入最大高度（embed.* 域 → 设置页「文件与链接」分页「引用视图」组：
    // #298 自「显示」组迁入，零迁移；#332 起组随分页迁至文件与链接）
    key: EMBED_MAX_HEIGHT_KEY,
    type: 'number',
    default: EMBED_MAX_HEIGHT_DEFAULT,
    min: EMBED_MAX_HEIGHT_MIN,
    max: EMBED_MAX_HEIGHT_MAX,
    step: EMBED_MAX_HEIGHT_STEP,
    titleKey: 'setting.embedMaxHeight.title',
    descriptionKey: 'setting.embedMaxHeight.description',
    unit: 'px',
  },
  {
    // 链接前置图标：与内部链接类型同属「文件与链接」首组 link.* 域。
    key: LINK_ICONS_KEY,
    type: 'boolean',
    default: LINK_ICONS_DEFAULT,
    titleKey: 'setting.linkIcons.title',
    descriptionKey: 'setting.linkIcons.description',
  },
  {
    key: LINK_WEB_ICONS_KEY,
    type: 'boolean',
    default: LINK_WEB_ICONS_DEFAULT,
    titleKey: 'setting.linkWebIcons.title',
    descriptionKey: 'setting.linkWebIcons.description',
    dependsOn: LINK_ICONS_KEY,
  },
  {
    // #556 内部链接类型（link.* 域 → 「文件与链接」分页「内部链接」组——
    // indexMaintenanceSettings 的 defsGroups 首组；编辑器页 editorDefs 排除
    // link. 前缀防重复呈现）：三档枚举，默认 relative（升级后既有插入风格
    // 零变化）
    key: LINK_INSERT_PATH_TYPE_KEY,
    type: 'string',
    default: LINK_INSERT_PATH_TYPE_DEFAULT,
    enum: LINK_INSERT_PATH_TYPE_MODES,
    titleKey: 'setting.linkInsertPathType.title',
    descriptionKey: 'setting.linkInsertPathType.description',
    optionLabelKeys: {
      shortest: 'setting.linkInsertPathTypeShortest',
      relative: 'setting.linkInsertPathTypeRelative',
      absolute: 'setting.linkInsertPathTypeAbsolute',
    },
  },
  // T01（#621）PDF 导出五件（文件与链接分页「PDF 导出」组，前缀
  // pdfExport. 由 indexMaintenanceSettings 的 defsGroups 收纳）：浏览器
  // 路径 + 打开模态时预选的四项默认参数；值域事实源 shared/pdfExportOptions
  {
    key: PDF_EXPORT_BROWSER_PATH_KEY,
    type: 'string',
    default: '',
    maxLength: PDF_EXPORT_BROWSER_PATH_MAX_LENGTH,
    titleKey: 'setting.pdfExportBrowserPath.title',
    descriptionKey: 'setting.pdfExportBrowserPath.description',
  },
  {
    key: PDF_EXPORT_PAPER_KEY,
    type: 'string',
    default: PDF_EXPORT_OPTIONS_DEFAULTS.paper,
    enum: PDF_PAPER_SIZE_KINDS,
    titleKey: 'setting.pdfExportPaper.title',
    descriptionKey: 'setting.pdfExportPaper.description',
    optionLabelKeys: {
      a3: 'pdfExport.paper.a3',
      a4: 'pdfExport.paper.a4',
      a5: 'pdfExport.paper.a5',
      b5: 'pdfExport.paper.b5',
      letter: 'pdfExport.paper.letter',
      legal: 'pdfExport.paper.legal',
      custom: 'pdfExport.paper.custom',
    },
  },
  {
    key: PDF_EXPORT_ORIENTATION_KEY,
    type: 'string',
    default: PDF_EXPORT_OPTIONS_DEFAULTS.orientation,
    enum: PDF_ORIENTATIONS,
    titleKey: 'setting.pdfExportOrientation.title',
    descriptionKey: 'setting.pdfExportOrientation.description',
    optionLabelKeys: {
      portrait: 'pdfExport.orientation.portrait',
      landscape: 'pdfExport.orientation.landscape',
    },
  },
  {
    key: PDF_EXPORT_MARGIN_KEY,
    type: 'number',
    default: PDF_EXPORT_OPTIONS_DEFAULTS.marginMm,
    min: PDF_EXPORT_MARGIN_MM_MIN,
    max: PDF_EXPORT_MARGIN_MM_MAX,
    step: 1,
    titleKey: 'setting.pdfExportMargin.title',
    descriptionKey: 'setting.pdfExportMargin.description',
    unit: 'mm',
  },
  {
    key: PDF_EXPORT_SCALE_KEY,
    type: 'number',
    default: PDF_EXPORT_OPTIONS_DEFAULTS.scale,
    min: PDF_EXPORT_SCALE_MIN,
    max: PDF_EXPORT_SCALE_MAX,
    step: 0.05,
    titleKey: 'setting.pdfExportScale.title',
    descriptionKey: 'setting.pdfExportScale.description',
  },
  // T05（#625）默认参数补全八件（同「PDF 导出」组收纳）
  {
    key: PDF_EXPORT_CUSTOM_WIDTH_MM_KEY,
    type: 'number',
    default: PDF_EXPORT_OPTIONS_DEFAULTS.customWidthMm,
    min: PDF_EXPORT_CUSTOM_MM_MIN,
    max: PDF_EXPORT_CUSTOM_MM_MAX,
    step: 1,
    titleKey: 'setting.pdfExportCustomWidth.title',
    descriptionKey: 'setting.pdfExportCustomWidth.description',
    unit: 'mm',
  },
  {
    key: PDF_EXPORT_CUSTOM_HEIGHT_MM_KEY,
    type: 'number',
    default: PDF_EXPORT_OPTIONS_DEFAULTS.customHeightMm,
    min: PDF_EXPORT_CUSTOM_MM_MIN,
    max: PDF_EXPORT_CUSTOM_MM_MAX,
    step: 1,
    titleKey: 'setting.pdfExportCustomHeight.title',
    descriptionKey: 'setting.pdfExportCustomHeight.description',
    unit: 'mm',
  },
  {
    key: PDF_EXPORT_HEADER_KEY,
    type: 'boolean',
    default: PDF_EXPORT_OPTIONS_DEFAULTS.headerEnabled,
    titleKey: 'setting.pdfExportHeader.title',
    descriptionKey: 'setting.pdfExportHeader.description',
  },
  {
    key: PDF_EXPORT_HEADER_TITLE_KEY,
    type: 'boolean',
    default: PDF_EXPORT_OPTIONS_DEFAULTS.headerTitle,
    titleKey: 'setting.pdfExportHeaderTitle.title',
    descriptionKey: 'setting.pdfExportHeaderTitle.description',
  },
  {
    key: PDF_EXPORT_HEADER_DATE_KEY,
    type: 'boolean',
    default: PDF_EXPORT_OPTIONS_DEFAULTS.headerDate,
    titleKey: 'setting.pdfExportHeaderDate.title',
    descriptionKey: 'setting.pdfExportHeaderDate.description',
  },
  {
    key: PDF_EXPORT_PAGE_NUMBER_KEY,
    type: 'boolean',
    default: PDF_EXPORT_OPTIONS_DEFAULTS.pageNumberEnabled,
    titleKey: 'setting.pdfExportPageNumber.title',
    descriptionKey: 'setting.pdfExportPageNumber.description',
  },
  {
    key: PDF_EXPORT_PAGE_NUMBER_POSITION_KEY,
    type: 'string',
    default: PDF_EXPORT_OPTIONS_DEFAULTS.pageNumberPosition,
    enum: PDF_PAGE_NUMBER_POSITIONS,
    titleKey: 'setting.pdfExportPageNumberPosition.title',
    descriptionKey: 'setting.pdfExportPageNumberPosition.description',
    optionLabelKeys: {
      'footer-left': 'setting.pdfExportPageNumberPositionLeft',
      'footer-center': 'setting.pdfExportPageNumberPositionCenter',
      'footer-right': 'setting.pdfExportPageNumberPositionRight',
    },
  },
  {
    key: PDF_EXPORT_BOOKMARKS_KEY,
    type: 'boolean',
    default: PDF_EXPORT_OPTIONS_DEFAULTS.bookmarksEnabled,
    titleKey: 'setting.pdfExportBookmarks.title',
    descriptionKey: 'setting.pdfExportBookmarks.description',
  },
  {
    key: MARKDOWN_EXPORT_CONVERT_EMBEDDED_DRAWINGS_KEY,
    type: 'boolean',
    default: true,
    titleKey: 'setting.markdownExportConvertEmbeddedDrawings.title',
    descriptionKey: 'setting.markdownExportConvertEmbeddedDrawings.description',
  },
  {
    key: MARKDOWN_EXPORT_RENDER_MERMAID_KEY,
    type: 'boolean',
    default: false,
    titleKey: 'setting.markdownExportRenderMermaid.title',
    descriptionKey: 'setting.markdownExportRenderMermaid.description',
  },
  {
    key: MARKDOWN_EXPORT_DIAGRAM_FORMAT_KEY,
    type: 'string',
    enum: ['svg', 'png'],
    default: 'svg',
    titleKey: 'setting.markdownExportDiagramFormat.title',
    descriptionKey: 'setting.markdownExportDiagramFormat.description',
    optionLabelKeys: { svg: 'setting.markdownExportDiagramFormatSvg', png: 'setting.markdownExportDiagramFormatPng' },
    dependsOnAny: MARKDOWN_EXPORT_DIAGRAM_SWITCHES,
  },
  {
    key: MARKDOWN_EXPORT_DIAGRAM_THEME_KEY,
    type: 'string',
    enum: ['light', 'dark', 'follow'],
    default: 'light',
    titleKey: 'setting.markdownExportDiagramTheme.title',
    descriptionKey: 'setting.markdownExportDiagramTheme.description',
    optionLabelKeys: {
      light: 'setting.markdownExportDiagramThemeLight',
      dark: 'setting.markdownExportDiagramThemeDark',
      follow: 'setting.markdownExportDiagramThemeFollow',
    },
    dependsOnAny: MARKDOWN_EXPORT_DIAGRAM_SWITCHES,
  },
  {
    key: MARKDOWN_EXPORT_COMMENTS_KEY,
    type: 'string',
    enum: ['keep', 'convert', 'strip'],
    default: 'keep',
    titleKey: 'setting.markdownExportComments.title',
    descriptionKey: 'setting.markdownExportComments.description',
    optionLabelKeys: {
      keep: 'setting.markdownExportCommentsKeep',
      convert: 'setting.markdownExportCommentsConvert',
      strip: 'setting.markdownExportCommentsStrip',
    },
  },
  {
    key: MARKDOWN_EXPORT_FRONTMATTER_KEY,
    type: 'string',
    enum: ['auto', 'always', 'never'],
    default: 'auto',
    titleKey: 'setting.markdownExportFrontmatter.title',
    descriptionKey: 'setting.markdownExportFrontmatter.description',
    optionLabelKeys: {
      auto: 'setting.markdownExportFrontmatterAuto',
      always: 'setting.markdownExportFrontmatterAlways',
      never: 'setting.markdownExportFrontmatterNever',
    },
  },
  // #239 中文分词三件（引擎/下载源/自定义基址）：设置页呈现归编辑器页
  // 「中文分词」委托组（#264 起为编辑器页尾二级组，wordSegmentSettings
  // 同组渲染选择与下载管理），标准设置行与搜索内建分组按 editor.wordSegment
  // 前缀排除防重复呈现（见 settingsPageView 的 editorDefs）
  {
    key: WORD_SEGMENT_ENGINE_KEY,
    type: 'string',
    default: WORD_SEGMENT_ENGINE_DEFAULT,
    enum: WORD_SEGMENT_ENGINE_MODES,
    titleKey: 'setting.wordSegmentEngine.title',
    descriptionKey: 'setting.wordSegmentEngine.description',
    optionLabelKeys: {
      builtin: 'setting.wordSegmentEngineBuiltin',
      jieba: 'setting.wordSegmentEngineJieba',
    },
  },
  {
    key: WORD_SEGMENT_SOURCE_KEY,
    type: 'string',
    default: WORD_SEGMENT_SOURCE_DEFAULT,
    enum: JIEBA_SOURCE_MODES,
    titleKey: 'setting.wordSegmentSource.title',
    descriptionKey: 'setting.wordSegmentSource.description',
    optionLabelKeys: {
      jsdelivr: 'setting.wordSegmentSourceJsdelivr',
      npmmirror: 'setting.wordSegmentSourceNpmmirror',
      custom: 'setting.wordSegmentSourceCustom',
      local: 'setting.wordSegmentSourceLocal',
    },
    // 引擎选 builtin 时下载源无意义（链式灰化，值不清除）
    dependsOnEnum: { key: WORD_SEGMENT_ENGINE_KEY, values: ['jieba'] },
  },
  {
    key: JIEBA_CUSTOM_URL_KEY,
    type: 'string',
    default: JIEBA_CUSTOM_URL_DEFAULT,
    maxLength: JIEBA_CUSTOM_URL_MAX_LENGTH,
    titleKey: 'setting.wordSegmentCustomUrl.title',
    descriptionKey: 'setting.wordSegmentCustomUrl.description',
    // 仅 custom 源下生效（链式灰化：builtin → 非 custom 两级传导）
    dependsOnEnum: { key: WORD_SEGMENT_SOURCE_KEY, values: ['custom'] },
  },
  {
    key: JIEBA_LOCAL_PATH_KEY,
    type: 'string',
    default: JIEBA_LOCAL_PATH_DEFAULT,
    maxLength: JIEBA_LOCAL_PATH_MAX_LENGTH,
    titleKey: 'setting.wordSegmentLocalPath.title',
    descriptionKey: 'setting.wordSegmentLocalPath.description',
    // 仅 local 源下生效（链式灰化：builtin → 非 local 两级传导）
    dependsOnEnum: { key: WORD_SEGMENT_SOURCE_KEY, values: ['local'] },
  },
  // #322 默认编辑器守护开关（general.* 域 → 常规页归属：#323 起以常规页
  // 「默认编辑器」委托组呈现（wordSegment 先例同款「键进注册表 + 标准行
  // 排除 + 委托组自绘」形态），本票标准设置行与搜索分组排除该键防重复
  // 呈现——见 settingsPageView 的 generalDefs）
  {
    key: DEFAULT_EDITOR_GUARD_KEY,
    type: 'boolean',
    default: DEFAULT_EDITOR_GUARD_DEFAULT,
    titleKey: 'setting.defaultEditorGuard.title',
    descriptionKey: 'setting.defaultEditorGuard.description',
  },
  // #318 从搜索打开时提示定位（常规页首组，键名不迁移）
  {
    key: SEARCH_REVEAL_HINT_KEY,
    type: 'boolean',
    default: SEARCH_REVEAL_HINT_DEFAULT,
    titleKey: 'setting.searchRevealHint.title',
    descriptionKey: 'setting.searchRevealHint.description',
  },
  // #423 阅读宽松换行（显示 → 阅读模式）：仅辖阅读渲染的段内单换行呈现
  {
    key: READING_BREAKS_KEY,
    type: 'boolean',
    default: READING_BREAKS_DEFAULT,
    titleKey: 'setting.readingBreaks.title',
    descriptionKey: 'setting.readingBreaks.description',
  },
  {
    key: READING_TABLE_LAYOUT_KEY,
    type: 'string',
    default: READING_TABLE_LAYOUT_DEFAULT,
    enum: READING_TABLE_LAYOUT_MODES,
    titleKey: 'setting.readingTableLayout.title',
    descriptionKey: 'setting.readingTableLayout.description',
    optionLabelKeys: {
      wrap: 'setting.readingTableLayout.wrap',
      'single-line': 'setting.readingTableLayout.singleLine',
    },
  },
  {
    key: READING_TABLE_STICKY_HEADER_KEY,
    type: 'boolean',
    default: READING_TABLE_STICKY_HEADER_DEFAULT,
    titleKey: 'setting.readingTableStickyHeader.title',
    descriptionKey: 'setting.readingTableStickyHeader.description',
  },
  // #743 HTML 源码淡显（显示 → 实时预览）：隐身 HTML 片段在原位显示淡色只读源码
  {
    key: HTML_FADED_SOURCE_KEY,
    type: 'boolean',
    default: HTML_FADED_SOURCE_DEFAULT,
    titleKey: 'setting.htmlFadedSource.title',
    descriptionKey: 'setting.htmlFadedSource.description',
  },
]

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

/**
 * 所有已声明的依赖条件都须满足，且命中的前置项自身须可用。
 * 快照缺值回退默认值；注册表校验负责拒绝错引用和环。
 */
export function isSettingEnabled(
  defs: readonly SettingDefinition[],
  values: SettingsPayload,
  def: SettingDefinition,
): boolean {
  const byKey = new Map(defs.map((d) => [d.key, d]))
  const chain = new Set<string>()
  const booleanOn = (key: string, ifMissing: boolean): boolean => {
    const dependency = byKey.get(key)
    if (!dependency) return ifMissing
    return dependency.type === 'boolean' && (values[key] ?? dependency.default) === true && enabledOf(dependency)
  }
  const enabledOf = (current: SettingDefinition): boolean => {
    if (chain.has(current.key)) return true // 成环兜底：注册表校验另行拦截
    chain.add(current.key)
    try {
      if (current.dependsOn !== undefined && !booleanOn(current.dependsOn, true)) return false
      if (current.dependsOnAny !== undefined && !current.dependsOnAny.some((key) => booleanOn(key, false))) return false
      if (current.dependsOnEnum !== undefined) {
        const { key, values: allowed } = current.dependsOnEnum
        const dependency = byKey.get(key)
        if (dependency && (!allowed.includes(String(values[key] ?? dependency.default)) || !enabledOf(dependency))) return false
      }
      return true
    } finally {
      chain.delete(current.key)
    }
  }
  return enabledOf(def)
}

/**
 * 校验所有依赖引用（布尔项或合法枚举档位），并在完整依赖图上检测环。
 * 返回违规描述列表（空数组 = 合法）。
 */
export function validateSettingDependencies(defs: readonly SettingDefinition[]): string[] {
  const byKey = new Map(defs.map((d) => [d.key, d]))
  const violations: string[] = []
  const edges = new Map<string, string[]>()
  for (const def of defs) {
    const refs: string[] = []
    const checkBoolean = (field: 'dependsOn' | 'dependsOnAny', key: string): void => {
      refs.push(key)
      const dependency = byKey.get(key)
      if (!dependency) violations.push(`${def.key} ${field} 未注册的 ${key}`)
      else if (dependency.type !== 'boolean') violations.push(`${def.key} ${field} 依赖非布尔型的 ${key}`)
    }
    if (def.dependsOn !== undefined) checkBoolean('dependsOn', def.dependsOn)
    for (const key of def.dependsOnAny ?? []) checkBoolean('dependsOnAny', key)
    if (def.dependsOnEnum) {
      const { key, values } = def.dependsOnEnum
      refs.push(key)
      const dependency = byKey.get(key)
      if (!dependency) {
        violations.push(`${def.key} dependsOnEnum 未注册的 ${key}`)
      } else if (!('enum' in dependency) || !Array.isArray(dependency.enum)) {
        violations.push(`${def.key} dependsOnEnum 依赖非枚举型的 ${key}`)
      } else if (values.some((v) => !dependency.enum!.includes(v))) {
        violations.push(`${def.key} dependsOnEnum values 不在依赖项枚举内（${key}）`)
      }
    }
    edges.set(def.key, refs)
  }
  const visiting = new Set<string>()
  const visited = new Set<string>()
  const visit = (key: string): void => {
    if (visiting.has(key)) {
      violations.push(`${key} 依赖链成环（${[...visiting, key].join(' -> ')}）`)
      return
    }
    if (visited.has(key)) return
    visiting.add(key)
    for (const ref of edges.get(key) ?? []) visit(ref)
    visiting.delete(key)
    visited.add(key)
  }
  for (const def of defs) visit(def.key)
  return violations
}

/** 定义自校验（注册入口防线：非法定义整体拒绝）。titleKey/descriptionKey
 *  只校验字符串形态（非空）；键是否存在于语言包由渲染层 t() 回退链兜底
 *  （缺键显示键名本身），生产键的正确性由字典编译期 parity 保证 */
export function isSettingDefinition(v: unknown): v is SettingDefinition {
  if (
    !isObject(v) ||
    typeof v.key !== 'string' ||
    v.key.length === 0 ||
    typeof v.titleKey !== 'string' ||
    (v.descriptionKey !== undefined && typeof v.descriptionKey !== 'string') ||
    (v.dependsOn !== undefined && (typeof v.dependsOn !== 'string' || v.dependsOn.length === 0)) ||
    (v.dependsOnAny !== undefined && (
      !Array.isArray(v.dependsOnAny) ||
      v.dependsOnAny.length === 0 ||
      ![...v.dependsOnAny].every((key) => typeof key === 'string' && key.length > 0)
    )) ||
    (v.dependsOnEnum !== undefined && (
      !isObject(v.dependsOnEnum) ||
      typeof v.dependsOnEnum.key !== 'string' ||
      v.dependsOnEnum.key.length === 0 ||
      !Array.isArray(v.dependsOnEnum.values) ||
      v.dependsOnEnum.values.length === 0 ||
      !v.dependsOnEnum.values.every((item) => typeof item === 'string')
    ))
  ) {
    return false
  }
  if (v.type === 'boolean') {
    return typeof v.default === 'boolean'
  }
  if (v.type === 'number') {
    // #175 number 型：min/max/step 有限、min ≤ max、step 正数、default 在范围内；
    // 可选显示字段须为字符串，本地化单位键不能为无意义的空串。
    return (
      typeof v.default === 'number' && Number.isFinite(v.default) &&
      typeof v.min === 'number' && Number.isFinite(v.min) &&
      typeof v.max === 'number' && Number.isFinite(v.max) &&
      typeof v.step === 'number' && Number.isFinite(v.step) &&
      v.min <= v.max && v.step > 0 && v.default >= v.min && v.default <= v.max &&
      (v.zeroLabelKey === undefined || typeof v.zeroLabelKey === 'string') &&
      (v.unit === undefined || typeof v.unit === 'string') &&
      (v.unitKey === undefined || (typeof v.unitKey === 'string' && v.unitKey.length > 0))
    )
  }
  if (v.type === 'string') {
    // #161 自由文本形态：无 enum + maxLength 正整数 + default 不超限
    if (v.enum === undefined) {
      return (
        typeof v.default === 'string' &&
        typeof v.maxLength === 'number' &&
        Number.isInteger(v.maxLength) &&
        v.maxLength > 0 &&
        v.default.length <= v.maxLength
      )
    }
    // #93 string 枚举：值域非空、全字符串、无重复，默认值在值域内
    if (
      typeof v.default !== 'string' ||
      !Array.isArray(v.enum) ||
      v.enum.length === 0 ||
      !v.enum.every((item) => typeof item === 'string') ||
      new Set(v.enum).size !== v.enum.length ||
      !v.enum.includes(v.default)
    ) {
      return false
    }
    if (
      v.optionLabels !== undefined &&
      (!isObject(v.optionLabels) || !Object.values(v.optionLabels).every((label) => typeof label === 'string'))
    ) {
      return false
    }
    // #96 optionLabelKeys：形态校验（对象、值全字符串）；键是否真实存在
    // 由渲染层 t() 回退链兜底（编译期类型已约束生产注册表）
    if (
      v.optionLabelKeys !== undefined &&
      (!isObject(v.optionLabelKeys) || !Object.values(v.optionLabelKeys).every((k) => typeof k === 'string'))
    ) {
      return false
    }
    return true
  }
  return false
}

/** 返回符合定义的值；undefined 表示非法。保活设置同时按滑块档位归一。 */
function normalizeSettingValue(def: SettingDefinition, value: unknown): SettingsPayloadValue | undefined {
  if (def.type === 'boolean') {
    return typeof value === 'boolean' ? value : undefined
  }
  if (def.type === 'number') {
    if (def.key === MINIMAP_WIDTH_KEY) return isMinimapWidth(value) ? value : undefined
    if (def.key.startsWith('appearance.scale.') && typeof value === 'number' && value !== Math.round(value * 100) / 100) {
      return undefined
    }
    if (Object.hasOwn(TAB_RETENTION_SLIDERS, def.key)) {
      return normalizeTabRetentionNumber(def.key as TabRetentionSliderKey, value)
    }
    return typeof value === 'number' && Number.isFinite(value) && value >= def.min && value <= def.max ? value : undefined
  }
  if (def.key === APPEARANCE_EDITOR_THEME_KEY) return isEditorThemeId(value) ? value : undefined
  if (typeof value !== 'string') return undefined
  if ('enum' in def) return def.enum.includes(value) ? value : undefined
  if (value.length > def.maxLength) return undefined
  if (!def.format) return value
  return validAppearanceText(def.format, value.trim()) ? value.trim() : undefined
}

/** 按定义表产出默认值快照 */
export function settingsDefaults(defs: readonly SettingDefinition[]): SettingsPayload {
  const out: SettingsPayload = {}
  for (const def of defs) {
    out[def.key] = def.default
  }
  return out
}

/**
 * 存量清洗：持久化容器读出的任意 JSON → 合法快照。
 * 规则：非对象整体视为空；未知键忽略（历史遗留不进入快照）；类型不符的
 * 值恢复默认；缺失键回填默认。永不抛错、永不部分读取非法字段。
 */
export function sanitizeStoredSettings(
  defs: readonly SettingDefinition[],
  stored: unknown,
): SettingsPayload {
  const out = settingsDefaults(defs)
  if (!isObject(stored)) {
    return out
  }
  for (const def of defs) {
    out[def.key] = normalizeSettingValue(def, stored[def.key]) ?? def.default
  }
  return out
}

/** 补丁应用结果：ok 时 merged 为合并后的完整快照；拒绝时列出非法键 */
export type ApplySettingsResult =
  | { ok: true; merged: SettingsPayload }
  | { ok: false; rejected: string[] }

/**
 * 补丁应用（保存路径）：patch 中每个键必须已定义且值匹配类型，任一非法
 * 整批拒绝（原子性——半批落地会让「无效值恢复默认」语义漂移为部分生效）。
 * 空补丁合法且幂等。
 */
export function applySettingsPatch(
  defs: readonly SettingDefinition[],
  current: SettingsPayload,
  patch: unknown,
): ApplySettingsResult {
  if (!isObject(patch)) {
    return { ok: false, rejected: [] }
  }
  const byKey = new Map(defs.map((d) => [d.key, d]))
  const rejected: string[] = []
  const merged = { ...current }
  for (const key of Object.keys(patch)) {
    const def = byKey.get(key)
    const value = def && normalizeSettingValue(def, patch[key])
    if (value === undefined) {
      rejected.push(key)
    } else {
      merged[key] = value
    }
  }
  if (rejected.length > 0) {
    return { ok: false, rejected }
  }
  return { ok: true, merged }
}
