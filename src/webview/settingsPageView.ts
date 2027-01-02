// 设置页分页容器：宿主快照为权威，全局搜索只负责设置入口定位。
// #93 i18n 起：框架文案经 t() 取词（语言包由 localeBoot 首帧从数据岛
// 装配、locale.changed 换包，本视图订阅换包事件重渲染常驻文本）；string
// 枚举定义渲染为下拉控件（boolean 仍为开关）。#95 起设置项定义文案同样
// 键化（def.titleKey/descriptionKey → t() 取词），搜索按取词后的显示
// 文本匹配。
import { t, onLocaleChanged } from '../shared/i18n'
import type { MessageKey } from '../shared/locales/en'
import { bindLocale } from './localeDom'
import { REBUILD_FOCUS_ATTR } from './sectionRebuildGuard'
import { CalloutSourceSettings } from './calloutSourceSettings'
import { FontFamilyPicker } from './fontFamilyPicker'
import { detailHeader, detailLink, preciseRange, type SettingsDetail } from './settingsDetail'
import { isHostToWebview } from '../shared/protocol'
import type { AddonSettingsToast } from '../shared/addonSettingsContextApi'
import {
  DEFAULT_EDITOR_GUARD_KEY,
  EXPORT_SETTINGS_SECTION_ID,
  HTML_FADED_SOURCE_KEY,
  MINIMAP_LIVE_ENABLED_KEY,
  MINIMAP_READING_ENABLED_KEY,
  MINIMAP_WIDTH_KEY,
  READABLE_LINE_WIDTH_KEY,
  READING_BREAKS_KEY,
  READING_TABLE_LAYOUT_KEY,
  READING_TABLE_STICKY_HEADER_KEY,
  SEARCH_REVEAL_HINT_KEY,
  SHOW_LINE_NUMBERS_KEY,
  GIT_GUTTER_KEY,
  isSettingEnabled,
  validAppearanceText,
  type SettingDefinition,
  type SettingsPayload,
  type SettingsPayloadValue,
  type StringEnumSettingDefinition,
  type StringTextSettingDefinition,
} from '../shared/settings'

export interface SettingsPageBridge { postMessage(message: unknown): void }

/**
 * 侧栏大组（#354 T05）：附加分页向设置页侧栏贡献「选项」之外的大组
 * （附加组件的核心/第三方两组，各含已启用/已停用子组）。大组间由视图
 * 统一插入视觉分隔；分组结构恒在场（空清单呈现空态，不消失）。
 */
export interface SettingsSidebarGroup {
  /** 大组标题（已取词的显示文本） */
  label: string
  /** 大组内子组（如「已启用」「已停用」）；全部子组为空时视图呈现空态 */
  subgroups: readonly {
    label: string
    entries: readonly SettingsSidebarEntry[]
  }[]
}

/** 侧栏大组内条目（点击路由到 sectionId 分页并定位） */
export interface SettingsSidebarEntry {
  /** 条目定位键（作为所属分页 mount 的 focusEntry 透传） */
  id: string
  title: string
  /** 故障暂停标注（#354 ADR：开关开启但故障暂停者留在已启用组并标注） */
  faulted?: boolean
}

/** 已实现的附加分页才注册；分页自己的搜索不占用全局搜索框。 */
export interface SettingsPageSection {
  id: string
  title: string
  description: string
  /** 仅由组件条目或搜索进入的内容页，不在「选项」中重复提供总入口。 */
  readonly hideFromNavigation?: boolean
  /** 旧设置分页合并后的兼容入口：原分页 ID → 当前分页内的选项卡 ID。 */
  readonly legacyTabs?: ReadonlyMap<string, string>
  /** 分页图标（侧栏导航与搜索分组共用）。#231 外观合并：'palette' 由
   *  CSS 片段分页槽位改为调色板字形并被「外观」合并分页沿用（画笔字形
   *  退役）；'book'（#132 样式参考分页）随侧栏条目合并一并退役；
   *  'folderCog' 为「文件与链接」分页（#332 原索引维护改名承接）字形
   *  （#332 二轮自链环 glyph 换装：文件夹 + 右下角齿轮，用户指定意象）；
   *  'keyboard' 为快捷键分页的字形（#264 中文分词分页退役——其曾占位借
   *  用的 keyboard 槽位随之消失）；'inputCursor' 为「输入管理」分页
   *  字形（#466：输入框 + I 型光标，git 合并形 merge 随更名退役） */
  icon: 'keyboard' | 'editor' | 'palette' | 'folderCog' | 'blocks' | 'inputCursor' | 'sliders' | 'export' | 'shield' | 'suggestions' | 'info'
  /** searchAlias 只参与搜索，旧称与现名共享同一个展示结果和定位入口。 */
  entries: readonly { id: string; title: string; description?: string; searchAlias?: string }[]
  /** 可选：搜索输入时按需预热外部/延迟条目数据（如样式参考按需拉取） */
  prepareSearchEntries?(): void
  /** 标准行装配完成或收到权威回显后，更新依赖控件当前值的样张。 */
  syncControls?(values?: SettingsPayload): void
  readonly details?: readonly SettingsDetail[]
  /**
   * #354 T05 侧栏大组贡献（可选）：本分页向侧栏「选项」大组之外贡献
   *  大组。视图渲染侧栏时拉取；贡献数据变化后由分页经构造注入的
   * onSidebarChange 回调触发视图 refreshSidebar 重建（不自行改 DOM）。
   */
  sidebarGroups?(): readonly SettingsSidebarGroup[]
  /**
   * 附加分页内嵌标准设置行组（#332 设置重组）：每组由视图统一装配为 h3
   * 组容器 + 标准设置行（与本页 defs 同一渲染与依赖灰化链路，快照回推的
   * data-setting-key 同步天然覆盖），空组跳过；组条目进全局搜索索引并归
   * 本分页分组命中（点击进分页并定位组内行）。前缀过滤以视图装配的定义
   * 表为源——fixture 场景自然为空组，分页实现不直接引用生产注册表。
   */
  defsGroups?: readonly {
    titleKey: MessageKey
    icon?: SettingsGroupIcon
    prefixes: readonly string[]
    /** 页签内标准组挂载点；缺省仍在分页自有内容之前装配独立卡片。 */
    target?: string
    /** 枚举控件与组头同行，不额外占一行。 */
    headerSelectKey?: string
    precise?: boolean
  }[]
  /**
   * bare 装配（2026-10-12 验收反馈，附加组件页先例）：分页内容不套
   * section-content 大卡片容器，组卡片直挂页面列表——多组管理型分页用
   * （组卡片与「编辑器」页二级组同级形态）；「外观」也用它将主选项卡置于
   * 容器外。表单型分页（快捷键/索引维护）维持整页一张容器。缺省 false。
   */
  readonly bare?: boolean
  /** 清理时区分切页与原页重绘；组件轻提示只跟随本次显式定位。 */
  mount(parent: HTMLElement, focusEntry?: string, addonToast?: AddonSettingsToast | null): void | ((leaving?: boolean) => void)
  /**
   * 会话内恢复（PR #346 方案 A）：捕获分页内输入态（settings.uiState 的
   * state 透传载荷，宿主不解释内容）。无输入态的分页不实现；实现须在
   * 任意时刻可调用且同态幂等（滚动上报路径不调，输入态变化与分页切换
   * 上报路径调用）。录制/菜单开合类瞬态不入载荷（恢复无意义且可能误存
   * 键位——由各分页实现自行排除）
   */
  captureState?(): unknown
  /**
   * 应用恢复的分页内输入态（面板重载后宿主经 settings.focusSection{state}
   * 回放）。调用时序契约：在 mount 之前——mount 按已恢复的字段渲染；
   * 载荷形态不符整条忽略（安全降级到默认输入态）。显式定位（mount 带
   * focusEntry）不走本方法（定位语义优先，分页自身的清空分支兜底）
   */
  restoreState?(state: unknown): void
  /**
   * 视图注入的输入态变化回调（与 captureState 配对）：分页在用户输入
   * 改变 captureState 结果时调用，视图据此重报 uiState 携带最新 state
   */
  setStateSink?(sink: () => void): void
}

/**
 * 分页内二级标题组委托（#264 分词组引入，挂编辑器页尾；#323 常规页装配
 * 扩展起支持挂任意内建分组页）：组内容与组内定位由实现自行装配（承载
 * 标准设置行之外的呈现形态），条目进全局搜索索引（归所挂分组的搜索分组
 * 命中）；与 SettingsPageSection 互斥——本接口不产生侧栏分页槽位，也不得
 * 以此新增分页形态。
 */
export interface SettingsPageDelegateGroup {
  /** 组标题语言键（h3 二级标题，t(titleKey) 取词） */
  readonly titleKey: MessageKey
  /** 兼容路由：宿主按退役分页 id 发起 settings.focusSection 时打开所属页
   *  并定位到本组（entry 原样透传给 mount，语义不变）；新组无退役分页则缺省 */
  readonly legacySectionId?: string
  /** 组标题图标槽位（SettingsGroupIcon 注册表驱动，与 defs 组同一 h3
   *  路径：内联字形与 #265 生图资产同槽）：缺省 = 槽位空缺，标题文字
   *  起点不变（分词组的 wordSegment 已随 #265 生图接线登记） */
  readonly icon?: SettingsGroupIcon
  /** 全局搜索条目（id = mount 的 focusEntry 定位键） */
  readonly entries: readonly { id: string; title: string; description?: string }[]
  /** 组内容装配进容器（vsidian-settings-group）；返回的清理函数于分页
   *  重渲染/切换时调用（释放内部 parent 引用） */
  mount(parent: HTMLElement, focusEntry?: string): void | (() => void)
}

/** 内建分页的卡片：标准设置行与委托组各走一条装配路径。 */
type DefinitionCardGroup =
  { titleKey: MessageKey; icon: SettingsGroupIcon; defs: readonly SettingDefinition[]; group?: undefined }
type SettingsCardGroup = DefinitionCardGroup
  | { titleKey: MessageKey; icon?: SettingsGroupIcon; defs?: undefined; group: SettingsPageDelegateGroup }

export const SETTINGS_PAGE_CLASS_NAMES = {
  root: 'vsidian-settings', title: 'vsidian-settings-title',
  subtitle: 'vsidian-settings-subtitle', list: 'vsidian-settings-list',
  item: 'vsidian-settings-item', itemTitle: 'vsidian-settings-item-title',
  itemDescription: 'vsidian-settings-item-description', checkbox: 'vsidian-settings-checkbox',
  select: 'vsidian-settings-select',
  /** #161 自由文本设置项的 text input（类名随控件分支稳定） */
  textInput: 'vsidian-settings-text',
  range: 'vsidian-settings-range', rangeWrap: 'vsidian-settings-range-wrap',
  rangeValue: 'vsidian-settings-range-value',
  empty: 'vsidian-settings-empty',
} as const

function element<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag)
  el.className = cls
  if (text) el.textContent = text
  return el
}

/** 字形 path 注册表（24 viewBox 单 path；icon() 单表的数据源，装配仍只走
 *  icon() 一条路径，新增 kind = 联合类型加名 + 本表加行）。
 *  search：放大镜（侧栏搜索框前缀）；
 *  keyboard：键盘（快捷键分页）；
 *  general（#96「常规」分组；#230 换形）：双拨杆开关——通用偏好开关的
 *  惯用意象（上枚圆点居左、下枚圆点居右；lucide toggle-left/right 的纵排
 *  同构，替换原地球字形的「语言/网络」语义）；
 *  palette（#231 外观合并分页）：调色板——带颜料孔圆点与拇指孔内凹的画板
 *  （lucide palette 主体轮廓线性化，颜料孔以 stroke-linecap 圆点子路径
 *  表达，仍为单 path 线性风格；#128 起槽位沿用的「样式定制」意象不变，
 *  原画笔字形随合并退役）；
 *  editor：铅笔起笔（「编辑器」分组）；
 *  folderCog（#332 二轮「文件与链接」分页）：文件夹 + 右下角齿轮（lucide
 *  folder-cog 组合线性化——文件/链接域与索引维护的合体意象，替换原链环
 *  glyph）；用户指定意象，SVG 自绘（2026-10-04 拍板）；
 *  display：显示器（#780 从原组头移到「显示」侧栏分页）；
 *  layoutMinimap / livePreview / openBook：「显示」三组组头，分别为
 *  主区与右侧窄预览条 / 眼睛 / 摊开的书本；
 *  editing / codeblock / image（#263）：双 I 光标 / 尖括号 / 山形相框
 *  （#265 生图资产从独立 SVG 加载，不在本表）；
 *  shield（#323 常规页「默认编辑器」组标题）：盾牌（lucide shield 线性
 *  化——守护意象）；
 *  links（形态改版批次链环）与 refview（#298 占位链环）随 #332 二轮三处
 *  链环重复整改退役（引用全部迁移至上述三枚新字形）；
 *  book（#132 样式参考分页）随 #231 侧栏条目合并退役；
 *  #163 一轮曾为符号/代码块/图片三组新增 keyboard 复用与 code/image 形，
 *  二轮还原为页内小节后侧栏不再使用，已随分支退役。 */
const FILE_EXPORT_PATH = 'M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7z M14 2v6h6 M12 12v6 M9 15l3 3 3-3'
const EXPORT_FILE_TOP_PATH = 'M14 3v4a1 1 0 0 0 1 1h4 M5 12V5a2 2 0 0 1 2-2h7l5 5v4'

const ICON_PATHS = {
  callout: 'M5 3h14a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H9l-6 4V5a2 2 0 0 1 2-2z M8 8h8 M8 12h5',
  search: 'M21 21l-5-5M18 10a8 8 0 1 1-16 0 8 8 0 0 1 16 0',
  keyboard: 'M3 5h18v14H3zM6 9h1m3 0h1m3 0h1m3 0h1m3 0h1M6 12h1m3 0h1m3 0h1m3 0h1M7 16h10',
  general: 'M7 2h10a4 4 0 0 1 0 8H7a4 4 0 0 1 0-8ZM8 4a2 2 0 1 0 0 4 2 2 0 1 0 0-4M7 14h10a4 4 0 0 1 0 8H7a4 4 0 0 1 0-8ZM16 16a2 2 0 1 0 0 4 2 2 0 1 0 0-4',
  palette: 'M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z M13.5 6.5h.01 M17.5 10.5h.01 M8.5 7.5h.01 M6.5 12.5h.01',
  editor: 'M14 4l6 6M3 21l5-1L21 7a2 2 0 0 0-4-4L4 16z',
  // #332 二轮（用户指定意象，lucide folder-cog 线性化）：folder-cog 主体
  // + 齿轮圆与 8 根放射齿；pointerLink/dbLink 两枚曾以内联字形过渡，资产
  // 交付后改走生图槽（GENERATED_GROUP_ICONS + CSS 映射），本表不再承载
  folderCog:
    'M10.3 20H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.98a2 2 0 0 1 1.69.9l.66 1.2A2 2 0 0 0 12 6h8a2 2 0 0 1 2 2v3.3M18 15a3 3 0 1 0 0 6 3 3 0 1 0 0-6M14.305 19.53l.923-.382M15.228 16.852l-.923-.383M16.852 15.228l-.383-.923M16.852 20.772l-.383.924M19.148 15.228l.383-.923M19.53 21.696l-.382-.924M20.772 16.852l.924-.383M20.772 19.148l.924.383',
  display: 'M4 3h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM8 21h8M12 17v4',
  layoutMinimap: 'M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z M15 4v16 M17.5 8.5h2 M17.5 12h2 M17.5 15.5h2',
  livePreview: 'M2 12c2.6-4 6-6 10-6s7.4 2 10 6c-2.6 4-6 6-10 6s-7.4-2-10-6z M15 12a3 3 0 1 0-6 0 3 3 0 1 0 6 0z',
  openBook: 'M12 6C9 4 6 3.5 2 4v14c4-.5 7 0 10 2 3-2 6-2.5 10-2V4c-4-.5-7 0-10 2z M12 6v14',
  editing: 'M7 4v16M5 4h4M5 20h4M17 4v16M15 4h4M15 20h4',
  codeblock: 'M8 7l-5 5 5 5M16 7l5 5-5 5',
  image: 'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM11 9a2 2 0 1 1-4 0 2 2 0 0 1 4 0M21 15l-3.09-3.09a2 2 0 0 0-2.82 0L6 21',
  shield: 'M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z',
  // experimental（#296 三轮「实验性功能」侧栏组）：锥形瓶（lucide
  // flask-conical 线性化——实验意象）；table（实验页「表格行为」小节
  // 标题）：外框 + 中缝十字的 2×2 网格
  experimental:
    'M14 2v6a2 2 0 0 0 .245.96l5.51 10.08A2 2 0 0 1 18 22H6a2 2 0 0 1-1.755-2.96l5.51-10.08A2 2 0 0 0 10 8V2 M8.5 2h7 M7 15h10',
  table: 'M3 5h18v14H3zM12 5v14M3 12h18',
  // layers：常规页「后台标签页保活」组头，叠层线框。
  layers: 'M12 3l9 5-9 5-9-5zM3 12l9 5 9-5M3 16l9 5 9-5',
  // blocks（#350 T01「附加组件」分页）：2×2 四块圆角方块——独立扩展模块
  // 组合成整体的意象（与 VSCode 扩展图标同构，纯几何零认知风险）
  blocks:
    'M4 2h5a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z M15 2h5a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-5a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2Z M4 13h5a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2Z M15 13h5a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-5a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2Z',
  // inputCursor（「输入管理」分页）：输入框 + 框内 I 型光标——
  // 输入/键盘语义（原 merge 分流合流字形随更名退役：git 合并意象不再
  // 匹配管理语义）。卡片组头与侧栏导航同槽（SettingsGroupIcon 联合）
  inputCursor:
    'M4 6h16a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2Z M12 9v6 M10 9h4 M10 15h4',
  suggestions: 'M3 6h8M3 12h12M3 18h16M18 2l1.4 3.6L23 7l-3.6 1.4L18 12l-1.4-3.6L13 7l3.6-1.4Z',
  grip: 'M9 5h.2M15 5h.2M9 12h.2M15 12h.2M9 19h.2M15 19h.2',
  // sliders（#465「组件设置」分页）：三档滑杆组——调参意象（组件设置的
  // 调谐面；与 blocks/inputCursor 构成附加组件域三枚分页字形）
  sliders:
    'M21 4h-7 M10 4H3 M21 12h-9 M8 12H3 M21 20h-5 M12 20H3 M14 2v4 M8 10v4 M16 18v4',
  // link（#556「内部链接」组，文件与链接分页首组）：断链环两节——链接
  // 生成语义（lucide link 线性化；#332 二轮随三处链环重复整改退役的旧
  // links 字形原样再登记，组语义收敛到内部链接单一职责后重新启用）
  link:
    'M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71',
  // 导出分页保留纸张和向下箭头；两个组头共用折角顶盖，下方用字母区分格式。
  export: FILE_EXPORT_PATH,
  markdownExport: `${EXPORT_FILE_TOP_PATH} M5 21v-6l3 3.5 3-3.5v6 M14.5 15v6H16a3 3 0 0 0 3-3 3 3 0 0 0-3-3h-1.5Z`,
  pdfExport: `${EXPORT_FILE_TOP_PATH} M4 18h1.5a1.5 1.5 0 0 0 0-3H4v6 M10 15v6h1.5a2.5 2.5 0 0 0 2.5-2.5v-1A2.5 2.5 0 0 0 11.5 15H10Z M17 18h2.5 M20 15h-3v6`,
  // 关于分页侧栏与版本信息组头（圆形 i 线形图标）及 Agent Skill 组头（四角星线形图标）
  info: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20ZM12 16v-4M12 8h.01',
  sparkles: 'M12 3l2.2 6.8L21 12l-6.8 2.2L12 21l-2.2-6.8L3 12l6.8-2.2Z',
} as const

function icon(kind: keyof typeof ICON_PATHS): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('aria-hidden', 'true')
  const path = document.createElementNS(svg.namespaceURI, 'path')
  path.setAttribute('d', ICON_PATHS[kind])
  svg.append(path)
  return svg
}

/** 二级组标题图标：内联线性字形与生图资产（generated 槽）两类。
 *  生图四枚（#265 打字机/分词起，#332 二轮增引用视图/索引维护两枚）：
 *  typewriter / wordSegment / pointerLink（手型指针+链接下划线，#298 占
 *  位链环的正式兑现）/ dbLink（数据库圆柱+锁链）——经 GENERATED_GROUP_
 *  ICONS 走 CSS 背景映射（media/quick-actions 明暗资产）；两者的内联临时
 *  字形随资产交付退役（#298 占位链环 → 一轮内联 → 二轮生图资产）；
 *  table（#296 三轮）：实验页「表格行为」小节标题；
 *  shield（#323）：常规页「默认编辑器」委托组标题（守护意象内联字形）；
 *  inputCursor（#466）：「输入行为」组头与「输入管理」侧栏导航（输入框 +
 *  I 型光标——输入/键盘语义；merge 分流合流字形随更名退役）；
 *  refview（#298 占位）与 links（#332 一轮借位）随二轮三处链环重复整改
 *  一并退役（全仓引用迁移至新字形）；link（#556）：「内部链接」组标题
 *  （文件与链接分页首组）——旧 links 断链环字形原样再登记（lucide link
 *  线性化），组语义收敛到内部链接生成单一职责。 */
export type SettingsGroupIcon =
  | 'callout'
  | 'suggestions' | 'grip' | 'blocks'
  | 'palette' | 'display' | 'layoutMinimap' | 'livePreview' | 'openBook' | 'editing' | 'codeblock' | 'image'
  | 'typewriter' | 'wordSegment' | 'pointerLink' | 'table' | 'layers' | 'shield'
  | 'dbLink' | 'inputCursor' | 'sliders' | 'link' | 'export' | 'markdownExport' | 'pdfExport' | 'info' | 'sparkles'

/** 生图资产槽位：这些 kind 不走 ICON_PATHS 内联字形，装配为 generated
 *  span（CSS 按 data-icon 映射 media/quick-actions 明暗背景） */
type GeneratedGroupIcon = 'typewriter' | 'wordSegment' | 'pointerLink' | 'dbLink'
const GENERATED_GROUP_ICONS: readonly GeneratedGroupIcon[] = ['typewriter', 'wordSegment', 'pointerLink', 'dbLink']

function isGeneratedGroupIcon(kind: SettingsGroupIcon): kind is GeneratedGroupIcon {
  return (GENERATED_GROUP_ICONS as readonly string[]).includes(kind)
}

/** 二级组标题图标装配（#332 起导出）：内联字形与生图资产同槽返回，附
 *  加分页自有内容内的 h3 组标题（如文件与链接页「索引维护」）复用同一
 *  路径——组标题容器语言不因装配方分叉。 */
export function groupIcon(kind: SettingsGroupIcon): SVGSVGElement | HTMLSpanElement {
  if (isGeneratedGroupIcon(kind)) {
    const glyph = element('span', 'vsidian-settings-generated-icon')
    glyph.dataset.icon = kind
    glyph.setAttribute('aria-hidden', 'true')
    return glyph
  }
  return icon(kind)
}

type ReorderChange = { order: string[]; moved: string }
type DropTarget = { key: string; side: 'before' | 'after' }

/** 每个分页一份。宿主回显前按稳定键累积移动，只保留最新目标顺序。
 *  视图始终画宿主顺序，不把其他状态推送或重复回显当成写入确认。 */
export class SettingsReorder {
  private inFlight?: ReorderChange & { id: string }
  private queued?: ReorderChange

  constructor(private readonly commit: (order: string[], orderRequestId: string) => void) {}

  reconcile(keys: readonly string[], orderRequestId: string | undefined, failed: boolean): string | undefined {
    if (!this.inFlight) return
    const expected = this.inFlight.order
    const current = new Set(keys)
    if (expected.length !== keys.length || !expected.every(key => current.has(key))) {
      // 目录增删：不能继续提交旧全序。
      this.inFlight = this.queued = undefined
      return
    }
    const matches = keys.every((key, i) => key === expected[i])
    // 宿主落库先广播新顺序，再回传带号结果。首帧重建就要跟随跨页行，
    // 否则原把手会被移出 DOM；普通广播只供视图跟随，不结算队列。
    if (orderRequestId !== this.inFlight.id) {
      return orderRequestId === undefined && !failed && matches ? this.inFlight.moved : undefined
    }
    const moved = this.inFlight.moved
    const next = this.queued
    this.inFlight = this.queued = undefined
    if (failed || !matches) return
    if (next && next.order.some((key, i) => key !== keys[i])) this.submit(next)
    return moved
  }

  private submit(change: ReorderChange): void {
    if (this.inFlight) {
      this.queued = change
      return
    }
    const id = crypto.getRandomValues(new Uint32Array(4)).join('-')
    this.inFlight = { ...change, id }
    this.commit(change.order, id)
  }

  move(keys: readonly string[], moved: string, target: -1 | 1 | DropTarget): void {
    const order = [...(this.queued?.order ?? this.inFlight?.order ?? keys)]
    const from = order.indexOf(moved)
    if (from < 0) return
    order.splice(from, 1)
    // 先移除源项，再按画线时确定的方向插入；待确认顺序可能已与 DOM 相反。
    let to: number
    if (typeof target === 'number') {
      to = from + target
    } else {
      const anchor = order.indexOf(target.key)
      if (anchor < 0) return
      to = anchor + (target.side === 'after' ? 1 : 0)
    }
    if (from === to || to < 0 || to > order.length) return
    order.splice(to, 0, moved)
    this.submit({ order, moved })
  }
}

/** 每次渲染创建一份列表级拖动状态。行可以只挂载筛选/分页后的子集，
 *  但插入位置与方向键步进始终按完整顺序计算。 */
export function createReorderHandle(
  keys: readonly string[],
  reorder: SettingsReorder,
) {
  let dragging: number | undefined
  let indicator: HTMLElement | undefined
  const clear = () => {
    if (indicator) delete indicator.dataset.drop
    indicator = undefined
  }
  return (row: HTMLElement, key: string, name: string) => {
    const index = keys.indexOf(key)
    const dropTarget = (from: number): DropTarget => ({ key, side: from < index ? 'after' : 'before' })
    const handle = element('button', 'vsidian-settings-grip')
    handle.type = 'button'
    handle.draggable = true
    handle.dataset.tooltip = t('settings.reorder', { name })
    handle.setAttribute('aria-label', handle.dataset.tooltip)
    handle.setAttribute(REBUILD_FOCUS_ATTR, 'move:' + key)
    handle.append(groupIcon('grip'))
    handle.addEventListener('keydown', event => {
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
      event.preventDefault()
      reorder.move(keys, key, event.key === 'ArrowDown' ? 1 : -1)
    })
    handle.addEventListener('dragstart', event => {
      dragging = index
      if (event.dataTransfer) {
        event.dataTransfer.effectAllowed = 'move'
        event.dataTransfer.setData('application/x-vsidian-settings-row', key)
      }
    })
    handle.addEventListener('dragend', () => { dragging = undefined; clear() })
    row.addEventListener('dragover', event => {
      if (dragging === undefined) return
      event.preventDefault()
      if (indicator === row) return
      clear()
      if (dragging === index) return
      indicator = row
      row.dataset.drop = dropTarget(dragging).side
    })
    row.addEventListener('dragleave', event => {
      if (indicator === row && !row.contains(event.relatedTarget as Node | null)) clear()
    })
    row.addEventListener('drop', event => {
      if (dragging === undefined) return
      event.preventDefault()
      clear()
      if (dragging !== index) reorder.move(keys, keys[dragging], dropTarget(dragging))
      dragging = undefined
    })
    return handle
  }
}

export class SettingsPageView {
  private detail?: { page: SettingsDetail; parentScroll?: number }
  private syncDetail?: (values: SettingsPayload) => void
  private readonly syncNumbers = new WeakMap<HTMLInputElement, ReturnType<typeof preciseRange>['receive']>()
  private values: SettingsPayload | undefined
  private listEl: HTMLElement | undefined
  /** 主区滚动容器（#155 独立滚动骨架：侧栏与主区各自 overflow） */
  private mainEl: HTMLElement | undefined
  /** 上次渲染上下文（分页+查询）：变化时主区滚动复位到顶部 */
  private lastRenderKey: string | undefined
  private search: HTMLInputElement | undefined
  private nav: HTMLElement | undefined
  private status: HTMLElement | undefined
  private titleEl: HTMLElement | undefined
  /** 当前分组；undefined = 尚未选择（回落首个分类，#96 general 组置顶） */
  private active: string | undefined
  private pending = 0
  /** input 到 change 之间是本地预览，其他设置的异步回显不能冲掉尚未提交的值。 */
  private readonly previewDrafts = new WeakSet<HTMLInputElement>()
  private readonly fontPicker = new FontFamilyPicker(() => this.bridge.postMessage({ kind: 'settings.fonts.get' }))
  private saveFailed = false
  private readonly calloutSources = new CalloutSourceSettings((id, addonId) => {
    if (this.status) this.status.textContent = t('settings.saving')
    this.bridge.postMessage({ kind: 'addonCallouts.select', id, addonId })
  })
  private pendingCalloutEntry?: string
  /** #596 恢复滚动补放：恢复应用被钳（异步内容未起高）时的待恢复值；
   *  null = 无补放。三条件失效（详见 clearPendingScroll）：补放成功 /
   *  用户真实滚动 / 切换分页；无超时上限（装载失败随用户操作自然废弃） */
  private pendingScroll: number | null = null
  /** #596 补放观察：观察内容容器 listEl（mainEl 盒高不随内容变，观察无效），
   *  起高至足以容纳 pending 时补放并卸载 */
  private pendingObserver: ResizeObserver | null = null
  /** #596 用户接管武装（布尔，无过期）：输入信号到达置位——非锚点 scroll
   *  且处于收缩静默期（见 onMainScroll）才真正接管并清 pending。信号本身
   *  不作废、也不设时间窗过期（评审 VsidianPR598-001 R5：时间窗两头漏——
   *  窗内的布局钳位误清、长按超窗后开始滚动的真实接管漏清）；归因由布局
   *  静默判定承担。随 clearPendingScroll 一并清除 */
  private userScrollArmed = false
  /** #596 上次已知 scrollTop（程序赋值读回值或上次 scroll 事件值，
   *  Math.round 对齐）：clamp 与用户滚到底在边界值上不可分、方向可分——
   *  收缩 clamp 是从上次值压降到新下边界（上次值 > 当前值），用户滚到底
   *  是上升到边界（上次值 < 当前值）。方向特征替代时间窗（R7：任何时间
   *  窗都会把窗内的真实滚动误拒） */
  private lastKnownScrollTop = 0
  /** #596 用户滚动输入信号监听卸载器（评审 VsidianPR598-001）：wheel /
   *  滚动条 mousedown / 滚动键 keydown / touchstart 任一到达即用户接管，
   *  pending 立即作废。监听挂 mainEl（跨 render 稳定），与补放观察同生
   *  命周期——armPendingScroll 幂等挂载、clearPendingScroll 卸载 */
  private userScrollSignalDisposer: (() => void) | null = null
  /** #596 selectSection 的恢复目标（render 前置位）：render 尾部 uiState
   *  上报的代报源——上报发生在滚动应用之前，实测是刚复位的 0，直接上报会
   *  把宿主记忆洗掉（异步装载页应用被钳后无 scroll 事件自愈，损害延续到
   *  下一次重开）。render 完成后按实测转正为 pendingScroll 或清除 */
  private restoreScrollTarget: number | null = null
  /** #596 程序性滚动赋值窗口锚点：复位/恢复应用可能引发 scroll 事件（值变
   *  化或被钳），值吻合锚点的事件不算用户滚动（pending 不因之失效）；
   *  null = 窗口关闭。锚点取赋值后的读回值（被钳时为钳位实际值） */
  private programmaticScrollAnchor: number | null = null
  /** 当前分页内容卸载器集合（标准分页 mount 与编辑器页委托组 mount 的
   *  清理函数逐个收集）：编辑器页多委托组并存，重渲染/切页时全部执行 */
  private sectionDisposers: Array<(leaving: boolean) => void> = []
  private offLocale: (() => void) | undefined

  constructor(private readonly bridge: SettingsPageBridge,
    private readonly defs: readonly SettingDefinition[],
    private readonly sections: readonly SettingsPageSection[] = [],
    /** #264 编辑器页二级组委托（分词）：挂编辑器页尾，不占侧栏槽位 */
    private readonly editorGroups: readonly SettingsPageDelegateGroup[] = [],
    /** #323 常规页二级组委托（默认编辑器守护）：挂常规页标准行之后，
     *  不占侧栏槽位（常规页装配扩展——委托组机制此前只挂编辑器页尾） */
    private readonly generalGroups: readonly SettingsPageDelegateGroup[] = [],
    /** #554 组件条目当前项查询：分页贡献的侧栏大组内，条目选中不再按
     *  贡献分页匹配整组点亮，改由本回调按当前渲染上下文（active 分页 id）
     *  报告应唯一选中的条目 id（settingsMain 接「组件设置」分页的权威
     *  状态——详情分页下取 settingsState.open 派生的 'addon:<id>'）。
     *  返回 undefined = 不选中任何组件条目 */
    private readonly currentSidebarEntry?: (activeId: string | undefined) => string | undefined) {
    // PR #346：分页内输入态变化的上报钩子——分页捕获态一变即重报 uiState
    //（携带最新 state 载荷），宿主记忆与分页现场保持同步
    for (const section of sections) {
      section.setStateSink?.(() => this.reportUiState(true))
    }
  }

  mount(parent: HTMLElement): void {
    const root = element('div', SETTINGS_PAGE_CLASS_NAMES.root)
    const sidebar = element('aside', 'vsidian-settings-sidebar')
    // #101：常驻骨架文案经 localeDom 登记（创建即写词 + 换包单点重刷）——
    // 此前 search/nav 四属性不随 render() 重建，是换包漏刷点
    this.titleEl = element('h1', SETTINGS_PAGE_CLASS_NAMES.title)
    bindLocale(this.titleEl, 'text', 'settings.pageTitle')
    sidebar.append(this.titleEl)
    if (this.defs.length || this.sections.length) {
      const searchWrap = element('div', 'vsidian-settings-search-wrap')
      this.search = element('input', 'vsidian-settings-search')
      this.search.type = 'search'
      bindLocale(this.search, 'placeholder', 'settings.searchPlaceholder')
      bindLocale(this.search, 'aria-label', 'settings.searchAriaLabel')
      this.search.addEventListener('input', () => {
        if (this.search!.value.trim()) {
          for (const section of this.sections) {
            section.prepareSearchEntries?.()
          }
        }
        this.render()
      })
      this.search.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') { this.search!.value = ''; this.render() }
      })
      searchWrap.append(icon('search'), this.search)
      const navLabel = element('p', 'vsidian-settings-nav-label')
      bindLocale(navLabel, 'text', 'settings.navLabel')
      this.nav = element('nav', 'vsidian-settings-nav')
      bindLocale(this.nav, 'aria-label', 'settings.navAriaLabel')
      sidebar.append(searchWrap, navLabel, this.nav)
    }
    const main = element('main', 'vsidian-settings-main')
    this.status = element('p', 'vsidian-settings-status')
    this.status.setAttribute('role', 'status')
    this.listEl = element('div', SETTINGS_PAGE_CLASS_NAMES.list)
    main.append(this.status, this.listEl)
    root.append(sidebar, main)
    this.mainEl = main
    // 会话内恢复：主区滚动实时上报（浏览器 scroll 事件本身已按帧节流，
    // 无需再节流）；分页上下文变化的上报在 render 尾部
    main.addEventListener('scroll', () => this.onMainScroll())
    parent.append(root)
    // 语言切换重渲染（#93/#101）：常驻骨架（标题/搜索框/侧栏标签）由
    // localeDom 注册表单点重刷；列表与分页是 render() 的重建产物，随换包
    // 整体重建取新词。搜索输入框为持久元素，重渲染不重建不夺焦
    this.offLocale = onLocaleChanged(() => this.applyLocale())
    this.render()
  }

  /** 语言换包后的重渲染：列表与分页整体重建（骨架文案经 localeDom 重刷） */
  private applyLocale(): void {
    this.render()
  }

  /** 延迟条目数据（如样式参考）到达后刷新当前搜索结果；无搜索词时 no-op */
  refreshSearch(): void {
    if (this.search?.value.trim()) {
      this.render()
    }
  }

  /**
   * 释放视图资源（取消语言换包订阅）。生产路径的视图寿命 = 页面寿命
   * （页面卸载即整体销毁），无需调用；同一模块状态反复挂载视图的场景
   * （单测）用它防监听器累积。
   */
  dispose(): void {
    this.clearPendingScroll()
    for (const dispose of this.sectionDisposers) dispose(true)
    this.sectionDisposers = []
    this.offLocale?.()
    this.offLocale = undefined
  }

  /** 切换到指定分类（附加分页或内建分组）；entry（#231）为分页内进一步
   *  定位的条目 id（外观分页按归属路由页内页签）；整页重渲染（#132）。
   *  #264 兼容路由：宿主按退役分页 id（legacySectionId，如分词
   *  'wordSegment'）发起定位时打开编辑器页，entry 透传给对应委托组。
   *  scroll（可选，会话内恢复）：渲染复位后应用的主区滚动位置——缺省 =
   *  保持 render 的复位语义（顶部）；未知分页整条忽略（不设滚动）。
   *  #596：应用被钳（异步内容未起高，实测 scrollTop < scroll）时挂 pending
   *  补放（armPendingScroll），恢复值同时充当 render 尾上报的代报源。
   *  state（可选，PR #346）：恢复的分页内输入态载荷——在 mount 之前应用
   *  （mount 按已恢复字段渲染）；entry 在场时不应用（显式定位语义优先，
   *  防御性跳过——协议约定二者不同时携带） */
  selectSection(id: string, entry?: string, scroll?: number, state?: unknown, addonToast?: AddonSettingsToast | null): void {
    if (this.generalGroups.some((g) => g.legacySectionId === id)) id = 'general'
    if (this.editorGroups.some((g) => g.legacySectionId === id)) id = 'editor'
    for (const section of this.sections) {
      const tab = section.legacyTabs?.get(id)
      if (!tab) continue
      id = section.id
      // 显式定位仍透传原 entry；仅恢复旧分页时补足 tab，保留原有页码、筛选等。
      if (entry === undefined) state = { ...(typeof state === 'object' ? state : {}), tab }
      break
    }
    const known = this.categories().some((c) => c.id === id)
    if (!known) return
    this.active = id
    // 显式定位不能被仍在显示的搜索结果或同页尚未完成的恢复滚动盖住。
    if (entry !== undefined) {
      if (this.search) this.search.value = ''
      this.clearPendingScroll()
    }
    this.detail = undefined
    if (state !== undefined && entry === undefined) {
      const section = this.sections.find(s => s.id === id)
      const saved = state && typeof state === 'object' ? state as Record<string, unknown> : undefined
      const page = this.availableDetails(section).find(d => d.id === saved?.detail)
      if (page && saved) {
        const top = saved.parentScroll
        this.detail = { page, parentScroll: typeof top === 'number' && Number.isFinite(top) && top >= 0 ? top : undefined }
        section?.restoreState?.(saved.parentState)
      } else section?.restoreState?.(state)
    }
    // #596：恢复值先置为代报源再渲染——render 尾部 uiState 上报发生在
    // 滚动应用之前，此刻实测是刚复位的 0（记忆污染点）；平台自有分页靠
    // 随后「应用成功 → scroll 事件 → 上报正确值」自愈，异步页应用被钳
    // 无自愈，代报防止宿主记忆被洗
    this.restoreScrollTarget = scroll ?? null
    this.render(entry, addonToast)
    const target = this.restoreScrollTarget
    this.restoreScrollTarget = null
    if (target !== null && this.mainEl) {
      this.setMainScrollProgrammatically(target)
      // 应用被钳（异步内容未起高）→ 挂 pending 与补放观察；平台自有分页
      // 同步渲染高度当场就位，此处不挂（幂等无行为差异）
      if (this.mainEl.scrollTop < target) this.armPendingScroll(target)
    }
  }

  handleHostMessage(message: unknown): void {
    if (!isHostToWebview(message)) return
    if (message.kind === 'settings.fonts') {
      this.fontPicker.receive(message.families)
      return
    }
    if (message.kind === 'addonCallouts.snapshot' || message.kind === 'addons.state') {
      const changed = message.kind === 'addons.state'
        ? this.calloutSources.updateLabels(message.addons)
        : this.calloutSources.update(message.snapshot, message.saved === false)
      if (message.kind === 'addonCallouts.snapshot' && message.saved !== undefined && this.status) {
        this.status.textContent = t(message.saved ? 'settings.saveDone' : 'settings.saveFailed')
      }
      if (changed) {
        if (this.search?.value.trim()) this.refreshSearch()
        else if (this.active === 'display') this.renderCalloutSources()
      }
      return
    }
    // #132 样式参考：宿主命令定位到指定附加分页（未知 id 忽略）；
    // #231 外观合并：entry 可选透传（分页内定位）；
    // 会话内恢复：scroll 可选透传（面板重开/重载后恢复滚动位置）、
    // state（PR #346）可选透传（分页内输入态回放，selectSection 内应用）
    if (message.kind === 'settings.focusSection') {
      this.selectSection(message.section, message.entry, message.scroll, message.state, message.addonToast)
      return
    }
    if (message.kind === 'settings.snapshot' || message.kind === 'settings.changed') {
      this.values = message.values
      if (this.pending > 0 && !(message.kind === 'settings.changed' && message.external)) {
        this.pending--
        this.saveFailed ||= message.kind === 'settings.snapshot'
        if (this.status) this.status.textContent = this.pending ? t('settings.saving')
          : this.saveFailed ? t('settings.saveFailed') : t('settings.saveDone')
      }
      // 同步值不重建分页，也不夺走搜索框和开关的键盘焦点。
      for (const box of this.listEl?.querySelectorAll<HTMLInputElement>('input[data-setting-key]') ?? []) {
        const editing = this.previewDrafts.has(box)
        const def = this.defs.find((d) => d.key === box.dataset.settingKey)!
        if (def.type === 'number') {
          // #175 滑块：值、值文本与 aria-valuetext 就地同步（铺满档显示词）。
          // 显示值读回 input.value：浏览器对 range 有步进吸附（手改存量
          // 906 会吸附到 900），文本须与 thumb 实际位置一致
          const raw = this.value(def)
          const numeric = typeof raw === 'number' ? raw : def.default
          if (editing) {
            this.syncNumbers.get(box)?.(numeric, true)
            continue
          }
          box.value = String(numeric)
          this.syncRangeDisplay(def, box, Number(box.value))
        } else if (editing) {
          continue
        } else if (box.type === 'text') {
          // #161 控件分型回显：checkbox 用 checked；自由文本 text input 用
          // value（同一 data-setting-key 选择器命中两类控件）
          box.value = String(this.value(def))
          box.setCustomValidity('')
          const picker = box.parentElement?.querySelector<HTMLInputElement>('input[type=color]')
          if (picker) this.syncColorPicker(picker, box.value)
        } else {
          box.checked = this.value(def) === true
        }
        this.setControlDisabled(box, box.closest(`.${SETTINGS_PAGE_CLASS_NAMES.item}`), !isSettingEnabled(this.defs, this.values ?? {}, def))
        this.syncNumbers.get(box)?.(box.valueAsNumber, false)
      }
      for (const select of this.listEl?.querySelectorAll<HTMLSelectElement>('select[data-setting-key]') ?? []) {
        const def = this.defs.find((d) => d.key === select.dataset.settingKey)
        if (def) {
          select.value = String(this.value(def))
          this.setControlDisabled(select, select.closest(`.${SETTINGS_PAGE_CLASS_NAMES.item}`), !isSettingEnabled(this.defs, this.values ?? {}, def))
        }
      }
      this.sections.find(section => section.id === this.active)?.syncControls?.(message.values)
      this.syncDetail?.(message.values)
    }
  }
  getValues(): SettingsPayload | undefined { return this.values }

  saveSettings(values: SettingsPayload): void {
    if (!this.pending) this.saveFailed = false
    this.pending++
    if (this.status) this.status.textContent = t('settings.saving')
    this.bridge.postMessage({ kind: 'settings.set', values })
  }
  private value(def: SettingDefinition): SettingsPayloadValue {
    const raw = this.values?.[def.key]
    if (def.type === 'boolean') {
      return typeof raw === 'boolean' ? raw : def.default
    }
    if (def.type === 'number') {
      return typeof raw === 'number' && Number.isFinite(raw) && raw >= def.min && raw <= def.max ? raw : def.default
    }
    // #161 string 分型：枚举按值域；自由文本按 maxLength（与
    // valueMatchesType 同口径，超长/类型不符回默认）
    if ('enum' in def) {
      return typeof raw === 'string' && def.enum.includes(raw) ? raw : def.default
    }
    return typeof raw === 'string' && raw.length <= def.maxLength ? raw : def.default
  }
  /** 键名即持久化标识，页面与搜索分组只决定展示归属。 */
  private generalDefs(): readonly SettingDefinition[] {
    // 默认编辑器守护由委托组呈现；打开定位提示沿用原键，收进常规首卡。
    return this.defs.filter(({ key }) =>
      key === SEARCH_REVEAL_HINT_KEY || (key.startsWith('general.') && key !== DEFAULT_EDITOR_GUARD_KEY))
  }
  /** 实验性页全部定义（侧栏分组与搜索分组的条目源）：除后台保活外的 experimental.* 前缀 */
  private experimentalDefs(): readonly SettingDefinition[] {
    return this.defs.filter((d) => d.key.startsWith('experimental.') && !d.key.startsWith('experimental.tabRetention.'))
  }
  /** 实验性页「表格行为」小节：experimental.table.* */
  private experimentalTableDefs(): readonly SettingDefinition[] {
    return this.defs.filter((d) => d.key.startsWith('experimental.table.'))
  }
  /** 后台标签页保活定义（沿用 experimental.tabRetention.* 持久化键名，归属常规页呈现） */
  private tabRetentionDefs(): readonly SettingDefinition[] {
    return this.defs.filter((d) => d.key.startsWith('experimental.tabRetention.'))
  }
  /** 「显示」卡片与搜索共用这份归属；行序不依赖定义在注册表中的位置。 */
  private displayCardGroups(): DefinitionCardGroup[] {
    const defsFor = (...keys: string[]) => keys.flatMap((key) => {
      const def = this.defs.find((d) => d.key === key)
      return def ? [def] : []
    })
    return [
      { titleKey: 'settings.groupLayoutAndMinimap', icon: 'layoutMinimap',
        defs: defsFor(READABLE_LINE_WIDTH_KEY, MINIMAP_LIVE_ENABLED_KEY, MINIMAP_READING_ENABLED_KEY, MINIMAP_WIDTH_KEY) },
      { titleKey: 'settings.groupLivePreview', icon: 'livePreview',
        defs: defsFor(SHOW_LINE_NUMBERS_KEY, GIT_GUTTER_KEY, HTML_FADED_SOURCE_KEY) },
      { titleKey: 'settings.groupReadingMode', icon: 'openBook',
        defs: defsFor(READING_BREAKS_KEY, READING_TABLE_LAYOUT_KEY, READING_TABLE_STICKY_HEADER_KEY) },
    ]
  }
  /** 编辑器只收纳明确归属的定义；中文分词由页尾委托组呈现并提供搜索条目。 */
  private editorCardGroups(): SettingsCardGroup[] {
    const defsWithPrefixes = (...prefixes: string[]) =>
      this.defs.filter((d) => prefixes.some((prefix) => d.key.startsWith(prefix)))
    return [
      { titleKey: 'settings.groupEditing', icon: 'editing', defs: defsWithPrefixes('editor.multicursor', 'editor.paste') },
      { titleKey: 'settings.groupSymbols', icon: 'typewriter', defs: defsWithPrefixes('editor.symbol') },
      { titleKey: 'settings.groupCodeblock', icon: 'codeblock', defs: defsWithPrefixes('codeblock.') },
      ...this.editorGroups.map((group) => ({ titleKey: group.titleKey, icon: group.icon, group })),
    ]
  }
  private categories() {
    // 常规 → 编辑器 → 显示 → 文件与链接 → 导出 → 实验性 → 其余附加分页。
    // icon 放宽到字形注册表全集（内建分组与提前分页同列表混排）
    const builtIn: Array<{ id: string; title: string; icon: keyof typeof ICON_PATHS }> = []
    // 空组不注册（fixture 可能只含部分前缀——空组不得占据默认激活位）；
    // #323：委托组同样计入所属页的注册条件（常规页仅有委托组或保活组时也注册）
    if (this.generalDefs().length > 0 || this.generalGroups.length > 0 || this.tabRetentionDefs().length > 0) {
      builtIn.push({ id: 'general', title: t('settings.generalSection'), icon: 'general' })
    }
    if (this.editorCardGroups().some((g) => g.group || g.defs.length > 0)) {
      builtIn.push({ id: 'editor', title: t('settings.editorCategory'), icon: 'editor' })
    }
    if (this.displayCardGroups().some((g) => g.defs.length > 0)) {
      builtIn.push({ id: 'display', title: t('settings.displaySection'), icon: 'display' })
    }
    const isFileSection = (s: SettingsPageSection) => s.id === 'index' || s.id === EXPORT_SETTINGS_SECTION_ID
    builtIn.push(...this.sections.filter(isFileSection))
    const trailingSections = this.sections.filter((s) => !isFileSection(s))
    // #296 三轮「实验性功能」侧栏分组（experimental.* 的独立归属页）
    if (this.experimentalDefs().length > 0) {
      builtIn.push({ id: 'experimental', title: t('settings.experimentalSection'), icon: 'experimental' })
    }
    return [...builtIn, ...trailingSections]
  }
  private render(focusEntry?: string, addonToast?: AddonSettingsToast | null): void {
    if (!this.listEl) return
    // #596 render 头统一卸载补放观察：内容即将重建，旧观察不再有意义；
    // 分页/搜索上下文变化（条件③）同时清 pending——补放只属于恢复流所在
    // 上下文，切页后「主区滚动重置顶部」语义（#155）不变。同上下文重渲染
    // （开关回显、换包）保留 pending，render 尾部重挂观察续放
    this.pendingObserver?.disconnect()
    this.pendingObserver = null
    // #155 主区独立滚动：分页或搜索上下文变化时滚动复位；同分页内的重渲染
    // （开关回显、换包）保持滚动位置。复位先于内容重建，focusEntry 的
    // scrollIntoView 在其之后执行，定位不受影响
    const query = this.search?.value.trim().toLocaleLowerCase() ?? ''
    if (focusEntry !== undefined) {
      const details = this.availableDetails(this.sections.find(s => s.id === this.active))
      const page = details.find(d => d.id === focusEntry || d.keys.includes(focusEntry))
      this.detail = page ? { page } : undefined
    }
    const renderKey = `${this.active ?? ''}|${this.detail?.page.id ?? ''}|${query}`
    const contextChanged = renderKey !== this.lastRenderKey
    this.lastRenderKey = renderKey
    if (contextChanged) this.clearPendingScroll()
    if (contextChanged && this.mainEl) this.setMainScrollProgrammatically(0)
    for (const dispose of this.sectionDisposers) dispose(contextChanged)
    this.sectionDisposers = []
    this.syncDetail = undefined
    // #96 默认分组 = 首个分类（有常规定义时即「常规」）；active 指向已
    // 消失的分类时回落首个（定义表运行时可变：测试 fixture 注册/注销）
    const active = this.categories().find((c) => c.id === this.active) ?? this.categories()[0]
    this.renderNav(active, query)
    this.renderContent(focusEntry, query, active, addonToast)
    // #596：同上下文重渲染后 pending 仍存活（上下文变化的清除在头部）——
    // 重挂观察续放（内容重建后高度回落，再起高时补放）
    if (this.pendingScroll !== null) this.armPendingScroll(this.pendingScroll)
    // 会话内恢复（面板关闭/隐藏重载后还原分页与滚动）：分页或搜索上下文
    // 变化即上报 UI 态——同分页回显重渲染（开关回显、换包）不重复上报；
    // 宿主在下次 settings.get 握手按记忆补发 focusSection{scroll, state}。
    // 首帧回落默认页（active 未选）不上报：重开装载时首帧 render 先于
    // settings.get 到达宿主，若上报会把宿主记忆覆盖成默认页，握手补发的
    // 恢复就永远落回默认——只认用户真实所在（点过侧栏/搜索路由/滚动）的
    // 分页；默认页内滚动仍经 scroll 事件上报（带上滚动值）。
    // 切页上报携带新分页的 state 载荷（PR #346，captureState 产物）
    if (contextChanged && this.active) this.reportUiState(true)
  }

  /**
   * #354 T05 侧栏重建入口：分页贡献的大组数据变化（如附加组件状态推送）
   * 后由分页经 onSidebarChange 触发；只重建侧栏导航，不影响主区与滚动。
   * 装配口径：active 语义与 render 一致（回落首个分类；搜索态不标当前）。
   */
  refreshSidebar(): void {
    const query = this.search?.value.trim().toLocaleLowerCase() ?? ''
    const active = this.categories().find((c) => c.id === this.active) ?? this.categories()[0]
    this.renderNav(active, query)
  }

  /** 侧栏导航装配（render 与 refreshSidebar 共用）。#354 T05 起结构为
   *  「选项」大组（现有内建分组与附加管理分页）+ 各分页贡献的大组
   *  （附加组件的核心/第三方两组，各含已启用/已停用子组），大组间插
   *  入视觉分隔（ADR-0012「侧栏结构」）。 */
  private renderNav(active: { id: string } | undefined, query: string): void {
    const nav = this.nav
    if (!nav) return
    nav.replaceChildren()
    // #554 组件条目当前项：分页贡献大组的条目选中以注入回调的报告为准
    //（唯一条目 id，非 section 匹配）；搜索态沿用既有约定不标当前
    const currentSidebarEntry = !query ? this.currentSidebarEntry?.(active?.id) : undefined
    // 「选项」大组：现有内建分组与附加分页（快捷键/外观/附加组件管理页
    // 等——组件设置入口在下方大组，管理分页本身属选项）
    const optionsSection = element('div', 'vsidian-settings-nav-section')
    const optionsLabel = element('p', 'vsidian-settings-nav-group-label', t('settings.sidebarOptions'))
    optionsSection.append(optionsLabel)
    const categoriesNavHolder = element('div', 'vsidian-settings-nav-items')
    for (const category of this.categories()) {
      if (this.sections.find((section) => section.id === category.id)?.hideFromNavigation) continue
      const button = element('button', 'vsidian-settings-nav-item')
      button.type = 'button'
      button.setAttribute('aria-current', !query && active?.id === category.id ? 'page' : 'false')
      button.append(icon(category.icon), document.createTextNode(category.title))
      button.addEventListener('click', () => {
        this.active = category.id
        this.detail = undefined
        if (this.search) this.search.value = ''
        this.render()
        this.nav?.querySelector<HTMLButtonElement>('[aria-current=page]')?.focus()
      })
      categoriesNavHolder.append(button)
    }
    optionsSection.append(categoriesNavHolder)
    nav.append(optionsSection)
    // 分页贡献的大组（#354 T05：附加组件侧栏三组的后两组）
    for (const section of this.sections) {
      const groups = section.sidebarGroups?.() ?? []
      for (const group of groups) {
        nav.append(element('hr', 'vsidian-settings-nav-divider'))
        const sectionEl = element('div', 'vsidian-settings-nav-section')
        sectionEl.append(element('p', 'vsidian-settings-nav-group-label', group.label))
        let renderedEntries = 0
        for (const subgroup of group.subgroups) {
          if (subgroup.entries.length === 0) continue
          const subgroupEl = element('div', 'vsidian-settings-nav-subgroup')
          subgroupEl.append(element('p', 'vsidian-settings-nav-subgroup-label', subgroup.label))
          for (const entry of subgroup.entries) {
            const button = element('button', 'vsidian-settings-nav-item')
            button.type = 'button'
            // #554 条目级唯一选中：不按贡献分页匹配（多条目共享 section 会
            // 整组点亮），当前打开组件的条目与回调报告的 id 精确相等才标记
            button.setAttribute('aria-current', currentSidebarEntry !== undefined && currentSidebarEntry === entry.id ? 'page' : 'false')
            button.append(document.createTextNode(entry.title))
            if (entry.faulted) {
              const badge = element('span', 'vsidian-settings-nav-item-badge', t('addons.sidebarFaultBadge'))
              button.append(badge)
            }
            button.addEventListener('click', () => {
              this.active = section.id
              if (this.search) this.search.value = ''
              this.render(entry.id)
              this.nav?.querySelector<HTMLButtonElement>('[aria-current=page]')?.focus()
            })
            subgroupEl.append(button)
            renderedEntries++
          }
          sectionEl.append(subgroupEl)
        }
        if (renderedEntries === 0) {
          // 空态：分组结构在场（ADR：不因空清单消失），提示暂无
          sectionEl.append(element('p', 'vsidian-settings-nav-empty', t('addons.sidebarEmptyGroup')))
        }
        nav.append(sectionEl)
      }
    }
  }

  /** #596 程序性滚动赋值（render 头复位与 selectSection 恢复应用共用）：
   *  赋值后读回实际值置标记窗口锚点——赋值引发的 scroll 事件（含被钳，
   *  值=钳位实际值）据此与用户真实滚动区分（见 onMainScroll） */
  private setMainScrollProgrammatically(value: number): void {
    if (!this.mainEl) return
    this.mainEl.scrollTop = value
    this.programmaticScrollAnchor = Math.round(this.mainEl.scrollTop)
    this.lastKnownScrollTop = this.programmaticScrollAnchor
  }

  /** #596 主区 scroll 事件：标记窗口内的程序性事件（值吻合锚点）消费窗口；
   *  已武装（有输入信号）且非「收缩压降」的非锚点 scroll = 用户接管——清
   *  pending、上报实测（用户位置）。收缩压降特征：scrollTop 被压到当前
   *  下边界（= max 可滚量）且较上次已知值下降——收缩（max 变小）后浏览器
   *  clamp scrollTop 的唯一形态；用户滚到底是上升到边界（上次值 < 当前
   *  值），方向相反，照常接管；起高不产生布局性 scroll，天然不设防。
   *  方向特征替代时间窗（评审 VsidianPR598-001 R3/R5/R6/R7：任何时间窗
   *  都存在「窗内真实滚动被拒」与「窗外布局钳位误清」的同拍重叠）；
   *  pending 期间的 reportUiState 以代报值防宿主记忆被钳位值洗掉 */
  private onMainScroll(): void {
    const current = this.mainEl ? Math.round(this.mainEl.scrollTop) : 0
    const clampedDown = !!this.mainEl &&
      current === Math.round(this.mainEl.scrollHeight - this.mainEl.clientHeight) &&
      this.lastKnownScrollTop > current
    if (this.programmaticScrollAnchor !== null && this.mainEl &&
        current === this.programmaticScrollAnchor) {
      this.programmaticScrollAnchor = null
      this.lastKnownScrollTop = current
      this.reportUiState()
      return
    }
    this.programmaticScrollAnchor = null
    if (this.userScrollArmed && !clampedDown) {
      this.lastKnownScrollTop = current
      this.clearPendingScroll() // 幂等：pending 已空时仅清武装与监听
      this.reportUiState()
      return
    }
    this.lastKnownScrollTop = current
    this.reportUiState()
  }

  /** #596 清 pending 并卸载补放观察、用户滚动信号与武装——三条件失效
   *  （①补放成功 ②用户接管：收缩静默期的非锚点 scroll，见 onMainScroll
   *  ③切换分页）与 render 头部清理、dispose 共用出口 */
  private clearPendingScroll(): void {
    this.pendingScroll = null
    this.pendingObserver?.disconnect()
    this.pendingObserver = null
    this.userScrollSignalDisposer?.()
    this.userScrollSignalDisposer = null
    this.userScrollArmed = false
  }

  /** #596 用户滚动接管信号（评审 VsidianPR598-001，R3/R5/R7 收窄）：输入
   *  信号只「武装」接管判定（布尔，无过期），不作废 pending——作废的实际
   *  触发是「已武装 + 非收缩压降的非锚点 scroll」（onMainScroll），scroll
   *  的归因由压降方向特征承担，不由输入与滚动的时间接近性承担：
   *  - 控件键盘（搜索框空格/Home、下拉框方向键）、已取消（preventDefault）
   *    的 keydown/wheel、触摸点击（tap）：无滚动事实，不作废；
   *  - 取消输入后的收缩钳位 scroll：压降到新下边界（方向特征），不作废；
   *  - 收缩完成后的用户滚动、用户滚到底（升到边界）、长按后移动、起高
   *    期间的滚动：均非压降形态，照常接管。
   *  幂等：已挂载时跳过（render 尾重挂不重复） */
  private armUserScrollSignal(): void {
    if (this.userScrollSignalDisposer !== null || !this.mainEl) return
    const main = this.mainEl
    const arm = (): void => { this.userScrollArmed = true }
    const onMouseDown = (event: MouseEvent): void => {
      if (event.target === main) arm()
    }
    const SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '])
    const CONTROL_TARGETS = new Set(['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'])
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!SCROLL_KEYS.has(event.key)) return
      const target = event.target as HTMLElement | null
      if (target && (CONTROL_TARGETS.has(target.tagName) || target.isContentEditable)) return
      arm()
    }
    main.addEventListener('wheel', arm, { passive: true })
    main.addEventListener('mousedown', onMouseDown)
    main.addEventListener('keydown', onKeyDown)
    main.addEventListener('touchstart', arm, { passive: true })
    this.userScrollSignalDisposer = () => {
      main.removeEventListener('wheel', arm)
      main.removeEventListener('mousedown', onMouseDown)
      main.removeEventListener('keydown', onKeyDown)
      main.removeEventListener('touchstart', arm)
    }
  }

  /** #596 挂 pending 与补放观察：ResizeObserver 观察 listEl（内容起高/收缩）
   *  与 mainEl（窗口缩放改盒高也改变 max 可滚量与补放条件）——渐进起高
   *  天然多次回调直至够高；无 ResizeObserver 环境（jsdom 等）按 hoverPopup
   *  先例特性检测回退——只挂 pending（代报仍防记忆洗掉），补放交由真实
   *  浏览器路径。R7 起 RO 只承担补放触发，scroll 归因由 onMainScroll 的
   *  压降方向特征承担（不再依赖 RO 通知与 scroll 的调度先后） */
  private armPendingScroll(scroll: number): void {
    this.pendingScroll = scroll
    this.pendingObserver?.disconnect()
    this.pendingObserver = null
    this.armUserScrollSignal()
    if (typeof ResizeObserver === 'function' && this.listEl && this.mainEl) {
      const observer = new ResizeObserver(() => this.tryApplyPendingScroll())
      observer.observe(this.listEl)
      observer.observe(this.mainEl)
      this.pendingObserver = observer
    }
  }

  /** #596 条件①补放：内容高度足以容纳 pending（最大可滚 ≥ 恢复值）即
   *  应用——先清 pending 再赋值（赋值引发的 scroll 事件到来时 pending 已
   *  空，不会被误判为用户滚动，且上报真实值自愈宿主记忆）；高度仍不足
   *  则继续观察。无超时上限：装载失败（永不够高）时 pending 随用户滚动
   *  或切分页自然废弃 */
  private tryApplyPendingScroll(): void {
    const main = this.mainEl
    if (this.pendingScroll === null || !main) return
    if (main.scrollHeight - main.clientHeight < this.pendingScroll) return
    const target = this.pendingScroll
    this.clearPendingScroll()
    main.scrollTop = target
    this.lastKnownScrollTop = Math.round(main.scrollTop)
  }

  /** 会话内恢复上报：当前生效分页（active 未选时回落首个分类，与 render
   *  的回落渲染一致）与主区滚动位置。无激活分类（空 defs fixture）不发，
   *  宿主侧空 section 同样忽略。scrollTop 取整：DOM scrollTop 是 double，
   *  zoom/分数缩放下产生小数，协议守卫只收非负整数（不取整整条被静默
   *  丢弃，恢复失效）；恢复误差 ≤0.5px 不可感知。
   *  #596 代报：pending/恢复目标在场时以恢复值代替实测值——render 尾上报
   *  先于补放完成，实测是复位/钳位值，直接上报会把宿主记忆洗掉；补放成
   *  功后真实 scroll 事件上报接管自愈。
   *  withState（PR #346）：输入态变化与分页切换的上报携带当前分页的
   *  captureState 载荷（宿主不解释内容，原样记忆回放）；滚动上报不重报
   *  state——输入态未变省载荷，宿主对同分页的无 state 上报保留既有记忆 */
  private reportUiState(withState = false): void {
    const id = this.active ?? this.categories()[0]?.id
    if (!id) return
    const section = withState ? this.sections.find(s => s.id === id) : undefined
    // 宿主将同页省略 state 的消息视为仅滚动。无独立输入态的父页也要显式清除详情。
    const parentState = section?.captureState?.() ?? (section?.details?.length ? null : undefined)
    const state = withState && this.detail
      ? { detail: this.detail.page.id, parentScroll: this.detail.parentScroll, parentState }
      : parentState
    this.bridge.postMessage({
      kind: 'settings.uiState',
      section: id,
      scrollTop: Math.round(this.pendingScroll ?? this.restoreScrollTarget ?? this.mainEl?.scrollTop ?? 0),
      ...(state !== undefined ? { state } : {}),
    })
  }

  /** 部分定义表中跳过没有可用设置的详情；纯自绘页可不声明设置键。 */
  private availableDetails(section?: SettingsPageSection): readonly SettingsDetail[] {
    return section?.details?.filter(page => !page.keys.length || this.defs.some(def => page.keys.includes(def.key))) ?? []
  }

  /** 从原分组迁入详情的行，一级页与搜索都只保留一次。 */
  private groupDefs(section: SettingsPageSection, prefixes: readonly string[]): SettingDefinition[] {
    return this.defs.filter(d => prefixes.some(prefix => d.key.startsWith(prefix)) &&
      !section.details?.some(page => page.keys.includes(d.key)))
  }

  /** 列表主体装配（render 的内容半）：搜索结果、附加分页委托与内建分组
   *  的渲染路径；query/active 为 render 已算好的渲染上下文。内部 return
   *  只退出装配，不影响 render 尾部的上报 */
  private renderContent(
    focusEntry: string | undefined,
    query: string,
    active: { id: string } | undefined,
    addonToast?: AddonSettingsToast | null,
  ): void {
    if (!this.listEl) return
    const list = this.listEl
    list.replaceChildren()
    if (query || active?.id !== 'display') this.pendingCalloutEntry = undefined
    if (query) {
      list.append(element('h2', 'vsidian-settings-heading', t('settings.searchResults')))
      // 搜索按用户看到的显示文本匹配：设置项定义经 t() 取词后参与过滤
      // （titleKey/descriptionKey → 当前语言文本），结果标注归属分页而非组头。
      const toEntries = (defs: readonly SettingDefinition[]) =>
        defs.map((d) => ({
          id: d.key,
          title: t(d.titleKey),
          ...(d.descriptionKey ? { description: t(d.descriptionKey) } : {}),
        }))
      const groups: Pick<SettingsPageSection, 'id' | 'title' | 'entries'>[] = [
        { id: 'general', title: t('settings.generalSection'), entries: [
          ...toEntries(this.generalDefs()),
          // #323 常规页委托组条目（默认编辑器状态行/守护开关）随常规分组
          // 命中：点击进常规页并以条目 id 定位组内对应块（编辑器页委托组
          // 归编辑器分组的同一口径）
          ...this.generalGroups.flatMap((g) => g.entries),
          ...toEntries(this.tabRetentionDefs()),
        ] },
        { id: 'editor', title: t('settings.editorCategory'), entries: this.editorCardGroups()
          .flatMap((g) => g.group ? g.group.entries : toEntries(g.defs)) },
        { id: 'display', title: t('settings.displaySection'), entries: [
          ...this.displayCardGroups().flatMap(g => toEntries(g.defs)), ...this.calloutSources.entries,
        ] },
        // #296 三轮 experimental.* 随「实验性功能」分组命中（无委托组）
        { id: 'experimental', title: t('settings.experimentalSection'), entries: toEntries(this.experimentalDefs()) },
        // #332 附加分页内嵌标准行组的条目随分页分组命中（点击进分页并
        // 定位组内行）；自有 entries（组内非标准行入口）缀后。分组对象显式
        // 构造——分页实现以原型 getter 暴露 id/title，对象展开取不到
        ...this.sections.map((s) => ({
          id: s.id,
          title: s.title,
          entries: [
            ...(s.defsGroups ?? []).flatMap(g => toEntries(this.groupDefs(s, g.prefixes))),
            ...this.availableDetails(s).flatMap(d => [
              { id: d.id, title: t(d.titleKey) },
              ...toEntries(this.defs.filter(def => d.keys.includes(def.key))),
            ]),
            ...s.entries,
          ],
        })),
      ]
      let count = 0
      for (const group of groups) for (const entry of group.entries) {
        if (!`${entry.title} ${entry.description ?? ''}`.toLocaleLowerCase().includes(query)
          && !entry.searchAlias?.toLocaleLowerCase().includes(query)) continue
        count++
        const result = element('button', 'vsidian-settings-result')
        result.type = 'button'
        result.append(element('span', 'vsidian-settings-result-category', group.title),
          element('strong', '', entry.title), element('span', SETTINGS_PAGE_CLASS_NAMES.itemDescription, entry.description))
        result.addEventListener('click', () => {
          this.active = group.id
          this.search!.value = ''
          this.render(entry.id)
        })
        list.append(result)
      }
      const summary = element('p', SETTINGS_PAGE_CLASS_NAMES.subtitle,
        count ? t('settings.searchCount', { count }) : t('settings.searchEmpty'))
      summary.setAttribute('role', 'status')
      list.insertBefore(summary, list.children[1] ?? null)
      return
    }
    if (!active) {
      list.append(element('p', SETTINGS_PAGE_CLASS_NAMES.empty, t('settings.empty')))
      return
    }
    const section = this.sections.find((s) => s.id === active.id)
    if (section) {
      if (this.detail) {
        this.renderDetail(list, section, this.detail.page, focusEntry)
        return
      }
      list.append(element('h2', 'vsidian-settings-heading', section.title),
        element('p', SETTINGS_PAGE_CLASS_NAMES.subtitle, section.description))
      // bare 分页直挂内容；其余分页用大卡片。先 mount 才能取得页签内挂载点。
      const content = element('div', section.bare ? 'vsidian-settings-section-bare' : 'vsidian-settings-section-content')
      list.append(content)
      const dispose = section.mount(content, focusEntry, addonToast)
      if (dispose) this.sectionDisposers.push(dispose)
      // #332 分页内嵌标准设置行组：视图统一装配（h3 组容器 + 标准行，依赖
      // 灰化与快照回推共用既有链路）；空组跳过（fixture 只含部分前缀时不占位）
      const groups = new Map<MessageKey, HTMLElement>()
      const details = this.availableDetails(section)
      for (const group of section.defsGroups ?? []) {
        const defs = this.groupDefs(section, group.prefixes)
        if (!defs.length && !details.some(d => typeof d.target !== 'string' && d.target.group === group.titleKey)) continue
        const container = group.target
          ? content.querySelector<HTMLElement>(group.target)!
          : element('div', 'vsidian-settings-group')
        groups.set(group.titleKey, container)
        const title = element('h3', 'vsidian-settings-group-title')
        if (group.icon) title.append(groupIcon(group.icon))
        title.append(document.createTextNode(t(group.titleKey)))
        container.append(title)
        if (!group.target) list.insertBefore(container, content)
        const header = defs.find(def => def.key === group.headerSelectKey)
        if (header?.type === 'string' && 'enum' in header) {
          const select = this.buildSelect(header)
          select.dataset.settingKey = header.key
          select.setAttribute('aria-label', t(header.titleKey))
          title.append(select)
          if (focusEntry === header.key) {
            title.classList.add('vsidian-settings-item-located')
            select.focus()
            title.scrollIntoView?.({ block: 'nearest' })
          }
        }
        this.renderDefItems(container, defs.filter(def => def !== header), focusEntry, group.precise)
      }
      if (details.length) {
        const links = details.map(page => {
          const { link, sync } = detailLink(page, () => {
            this.detail = { page, parentScroll: this.mainEl?.scrollTop }
            this.render()
          })
          const target = typeof page.target === 'string' ? content.querySelector(page.target) : groups.get(page.target.group)
          target?.append(link)
          return sync
        })
        this.syncDetail = values => links.forEach(sync => sync(values))
        this.syncDetail(this.values ?? {})
      }
      section.syncControls?.(this.values)
      if (section.bare && !dispose && !content.hasChildNodes()) content.remove()
      return
    }
    // 常规首页先铺无标题标准行，后接「默认编辑器」与后台保活组。
    if (active.id === 'general') {
      list.append(element('h2', 'vsidian-settings-heading', t('settings.generalSection')),
        element('p', SETTINGS_PAGE_CLASS_NAMES.subtitle, t('settings.generalSectionDescription')))
      const generalDefs = this.generalDefs()
      const retentionDefs = this.tabRetentionDefs()
      if (generalDefs.length > 0 || (this.generalGroups.length === 0 && retentionDefs.length === 0)) {
        const group = element('div', 'vsidian-settings-group')
        list.append(group)
        // 容器先入文档再填充：renderDefItems 的 focusEntry focus/scrollIntoView
        // 需要条目已在文档中，游离节点上 focus 不生效
        this.renderDefItems(group, generalDefs, focusEntry)
      }
      // #323 常规页委托组（默认编辑器守护）：标准行之后逐组挂载，结构与
      // 编辑器页委托组同构（独立分组容器 + h3 标题；mount 返回的清理函数
      // 收进卸载器集合，重渲染/切页时释放）
      for (const delegate of this.generalGroups) {
        const container = element('div', 'vsidian-settings-group')
        const title = element('h3', 'vsidian-settings-group-title')
        if (delegate.icon) title.append(groupIcon(delegate.icon))
        title.append(document.createTextNode(t(delegate.titleKey)))
        container.append(title)
        list.append(container)
        const dispose = delegate.mount(container, focusEntry)
        if (dispose) this.sectionDisposers.push(dispose)
      }
      if (retentionDefs.length > 0) {
        const container = element('div', 'vsidian-settings-group')
        const title = element('h3', 'vsidian-settings-group-title')
        title.append(groupIcon('layers'), document.createTextNode(t('settings.groupExperimentalTabRetention')))
        container.append(title)
        list.append(container)
        this.renderDefItems(container, retentionDefs, focusEntry)
      }
      return
    }
    if (active.id === 'display') {
      list.append(element('h2', 'vsidian-settings-heading', t('settings.displaySection')),
        element('p', SETTINGS_PAGE_CLASS_NAMES.subtitle, t('settings.displaySectionDescription')))
      this.renderCardGroups(list, this.displayCardGroups(), focusEntry)
      this.renderCalloutSources(focusEntry)
      return
    }
    if (active.id === 'experimental') {
      list.append(element('h2', 'vsidian-settings-heading', t('settings.experimentalSection')),
        element('p', SETTINGS_PAGE_CLASS_NAMES.subtitle, t('settings.experimentalSectionDescription')))
      this.renderCardGroups(list, [
        { titleKey: 'settings.groupExperimentalTable', icon: 'table', defs: this.experimentalTableDefs() },
      ], focusEntry)
      return
    }
    list.append(element('h2', 'vsidian-settings-heading', t('settings.editorCategory')),
      element('p', SETTINGS_PAGE_CLASS_NAMES.subtitle, t('settings.editorSubtitle')))
    this.renderCardGroups(list, this.editorCardGroups(), focusEntry)
  }

  /** 卡片直挂分页列表，组头在卡片内走同一图标槽与通栏下边线。 */
  /** 定位消息可早于 addonPage.ready 的来源快照。只更新末卡，不重建其他显示设置。 */
  private renderCalloutSources(focusEntry?: string): void {
    if (!this.listEl) return
    if (!this.calloutSources.ready) {
      if (focusEntry !== undefined) this.pendingCalloutEntry = focusEntry
      return
    }
    const previous = this.listEl.querySelector('.vsidian-callout-sources')
    const focused = previous?.querySelector<HTMLButtonElement>('button:focus')?.name
    previous?.remove()
    const target = focusEntry ?? this.pendingCalloutEntry ?? focused
    this.pendingCalloutEntry = undefined
    const group = this.calloutSources
    if (group.visible) {
      this.renderCardGroups(this.listEl, [{ titleKey: group.titleKey, icon: group.icon, group }], target)
    }
  }

  private renderCardGroups(list: HTMLElement, groups: readonly SettingsCardGroup[], focusEntry?: string): void {
    let rendered = false
    for (const group of groups) {
      if (!group.group && !group.defs.length) continue
      const container = element('div', 'vsidian-settings-group')
      const title = element('h3', 'vsidian-settings-group-title')
      if (group.icon) title.append(groupIcon(group.icon))
      title.append(document.createTextNode(t(group.titleKey)))
      container.append(title)
      list.append(container)
      if (group.group) {
        const dispose = group.group.mount(container, focusEntry)
        if (dispose) this.sectionDisposers.push(dispose)
      } else {
        this.renderDefItems(container, group.defs, focusEntry)
      }
      rendered = true
    }
    if (!rendered) list.append(element('p', SETTINGS_PAGE_CLASS_NAMES.empty, t('settings.empty')))
  }

  /** 面包屑回到父页后，优先恢复进入时的滚动位置；搜索直达时只需露出入口。 */
  private renderDetail(list: HTMLElement, section: SettingsPageSection, page: SettingsDetail, focusEntry?: string): void {
    const { nav, heading } = detailHeader(section.title, page, root => {
      const scroll = this.detail?.parentScroll
      this.detail = undefined
      this.render(root ? page.parent?.rootEntry : page.parent?.entry)
      if (root) return
      const link = [...list.querySelectorAll<HTMLButtonElement>('[data-settings-detail]')]
        .find(el => el.dataset.settingsDetail === page.id)
      if (scroll !== undefined) this.setMainScrollProgrammatically(scroll)
      link?.focus({ preventScroll: true })
      link?.scrollIntoView?.({ block: 'nearest' })
    })
    const container = element('div', 'vsidian-settings-detail')
    list.append(nav, container)
    const rows = (keys: readonly string[]) => keys.flatMap(key => this.defs.find(d => d.key === key) ?? [])
    const handle = page.mount({
      container,
      renderRows: (target, keys, precise) => this.renderDefItems(target, rows(keys), focusEntry, precise),
      renderGroups: groups => this.renderCardGroups(container, groups.map(({ titleKey, icon, keys }) =>
        ({ titleKey, icon, defs: rows(keys) })), focusEntry),
      save: values => this.saveSettings(values),
    })
    if (handle.dispose) this.sectionDisposers.push(() => handle.dispose?.())
    this.syncDetail = values => handle.sync?.(values)
    this.syncDetail(this.values ?? {})
    if (!this.search?.matches(':focus') && !container.contains(document.activeElement)) heading.focus({ preventScroll: true })
  }

  /** 标准设置行：依赖不满足时禁用控件并灰化条目，保留存量值。 */
  private renderDefItems(list: HTMLElement, defs: readonly SettingDefinition[], focusEntry?: string, precise = false): void {
    for (const def of defs) {
      const item = element('div', SETTINGS_PAGE_CLASS_NAMES.item)
      // 组合输入的按钮和文本框各自命名，不放进同一 label。
      const format = def.type === 'string' && !('enum' in def) ? def.format : undefined
      const label = element(format || precise && def.type === 'number' ? 'div' : 'label', 'vsidian-settings-item-label')
      const text = element('span', 'vsidian-settings-item-copy')
      text.append(element('span', SETTINGS_PAGE_CLASS_NAMES.itemTitle, t(def.titleKey)))
      // #93 控件分流：boolean → 复选开关；string 枚举 → 下拉（enum 顺序即
      // 选项顺序，显示名见 optionLabel 的三级回退）；#161 string 自由文本
      // → text input（enum 有无分型，maxLength 上限随定义）；#175 number →
      // 滑块（range + 值文本，0 档显示词经 zeroLabelKey 取词，注册表驱动）
      let control: HTMLInputElement | HTMLSelectElement
      let rangeReadout: HTMLElement | undefined
      if (def.type === 'string') {
        control = 'enum' in def ? this.buildSelect(def) : this.buildTextInput(def)
      } else if (def.type === 'number') {
        const range = this.buildRange(def)
        control = range.input
        rangeReadout = range.readout
      } else {
        control = this.buildCheckbox(def)
      }
      if (!isSettingEnabled(this.defs, this.values ?? {}, def)) {
        this.setControlDisabled(control, item, true)
      }
      if (def.descriptionKey) {
        const desc = element('span', SETTINGS_PAGE_CLASS_NAMES.itemDescription, t(def.descriptionKey))
        desc.id = `description-${def.key}`
        text.append(desc)
        control.setAttribute('aria-describedby', desc.id)
      }
      control.dataset.settingKey = def.key
      control.setAttribute('aria-label', t(def.titleKey))
      if (control instanceof HTMLInputElement && (def.type === 'number' && (def.minLabelKey || precise) || format)) {
        const input = control
        label.addEventListener('input', event => {
          if (event.target === input || format === 'color') this.previewDrafts.add(input)
        })
        label.addEventListener('change', () => this.previewDrafts.delete(input), true)
        label.addEventListener('focusout', () => this.previewDrafts.delete(input))
      }
      if (format === 'fontFamily' && control instanceof HTMLInputElement) {
        label.append(text, this.fontPicker.wrap(control, () => this.sections.find(s => s.id === this.active)?.syncControls?.()))
      } else if (format === 'color' && control instanceof HTMLInputElement) {
        label.append(text, this.buildColorInput(def.titleKey, def.key, control))
      } else if (rangeReadout) {
        const wrap = element('span', SETTINGS_PAGE_CLASS_NAMES.rangeWrap)
        if (precise && def.type === 'number' && control instanceof HTMLInputElement) {
          const number = preciseRange(def, control)
          this.syncNumbers.set(control, number.receive)
          wrap.classList.add('vsidian-precise-range')
          wrap.append(control, ...number.controls)
        } else wrap.append(control, rangeReadout)
        label.append(text, wrap)
      } else {
        label.append(text, control)
      }
      item.append(label)
      list.append(item)
      if (focusEntry === def.key) {
        item.classList.add('vsidian-settings-item-located')
        control.focus()
        item.scrollIntoView?.({ block: 'nearest' })
      }
    }
  }

  private syncColorPicker(picker: HTMLInputElement, value: string): void {
    const hasColor = !!value && validAppearanceText('color', value)
    if (hasColor) picker.value = value
    picker.classList.toggle('vsidian-color-auto', !hasColor)
  }

  private buildColorInput(titleKey: string, key: string, input: HTMLInputElement): HTMLElement {
    const wrap = element('span', 'vsidian-settings-color')
    const picker = element('input', '')
    picker.type = 'color'
    picker.setAttribute('aria-label', t('typography.pick', { color: t(titleKey) }))
    this.syncColorPicker(picker, input.value)
    picker.addEventListener('input', () => {
      input.value = picker.value
      input.setCustomValidity('')
      this.syncColorPicker(picker, input.value)
    })
    picker.addEventListener('change', () => this.saveSettings({ [key]: picker.value }))
    input.addEventListener('input', () => this.syncColorPicker(picker, input.value))
    wrap.append(picker, input)
    return wrap
  }

  /** 依赖禁用态落盘：控件 disabled + 条目灰化类（与否反之） */
  private setControlDisabled(control: HTMLInputElement | HTMLSelectElement, item: Element | null, disabled: boolean): void {
    control.disabled = disabled
    item?.classList.toggle('vsidian-settings-item-disabled', disabled)
  }

  private buildCheckbox(def: BooleanSettingDefinitionLike): HTMLInputElement {
    const box = element('input', SETTINGS_PAGE_CLASS_NAMES.checkbox)
    box.type = 'checkbox'
    box.checked = this.value(def) === true
    box.addEventListener('change', () => this.saveSettings({ [def.key]: box.checked }))
    return box
  }

  /**
   * 枚举选项显示名（#96 三级回退）：optionLabels 静态显示名（语言自名等
   * 不随界面语言变化者）> optionLabelKeys 消息键（经 t() 取词，随当前语言
   * 变化，如语言设置 auto 档「自动 / Auto」）> 枚举原值
   */
  private optionLabel(def: StringEnumSettingDefinitionLike, value: string): string {
    const staticLabel = def.optionLabels?.[value]
    if (staticLabel !== undefined) {
      return staticLabel
    }
    const key = def.optionLabelKeys?.[value]
    return key !== undefined ? t(key) : value
  }

  private buildSelect(def: StringEnumSettingDefinitionLike): HTMLSelectElement {
    const select = element('select', SETTINGS_PAGE_CLASS_NAMES.select)
    const current = String(this.value(def))
    for (const value of def.enum) {
      const option = element('option', '', this.optionLabel(def, value))
      option.value = value
      if (value === current) {
        option.selected = true
      }
      select.append(option)
    }
    select.value = current
    select.addEventListener('change', () => this.saveSettings({ [def.key]: select.value }))
    return select
  }

  /**
   * #161 自由文本控件：text input，值经宿主按定义校验（超长整批拒绝后
   * 以权威快照回显恢复）；change（失焦/回车）时上送，与 checkbox/select
   * 同一保存链路
   */
  private buildTextInput(def: StringTextSettingDefinitionLike): HTMLInputElement {
    const input = element('input', SETTINGS_PAGE_CLASS_NAMES.textInput)
    input.type = 'text'
    input.value = String(this.value(def))
    input.maxLength = def.maxLength
    if (def.format) {
      input.placeholder = t('typography.auto')
      input.addEventListener('input', () => input.setCustomValidity(''))
      input.addEventListener('keydown', event => {
        if (event.key === 'Enter' && !event.isComposing) input.blur()
      })
    }
    input.addEventListener('change', () => {
      if (def.format && !validAppearanceText(def.format, input.value.trim())) {
        input.setCustomValidity(t(def.format === 'color' ? 'typography.invalidColor' : 'typography.invalidFamily'))
        input.reportValidity()
        return
      }
      this.saveSettings({ [def.key]: input.value })
    })
    return input
  }

  /**
   * #175 number 设置项的滑块控件：range + 值文本（0 档显示词经
   * zeroLabelKey 取词、非 0 值带单位后缀，均来自定义注册表）。拖动中
   * （input）即时刷新值文本与 aria-valuetext；释放（change）才上送
   * settings.set——保存语义与其他控件一致（宿主权威，回推回显）。
   */
  private buildRange(def: NumberSettingDefinitionLike): { input: HTMLInputElement; readout: HTMLElement } {
    const input = element('input', SETTINGS_PAGE_CLASS_NAMES.range)
    input.type = 'range'
    input.min = String(def.min)
    input.max = String(def.max)
    input.step = String(def.step)
    const raw = this.value(def)
    const numeric = typeof raw === 'number' ? raw : def.default
    input.value = String(numeric)
    // 读回吸附后的值做显示（见快照同步处同注释）
    const shown = Number(input.value)
    const readout = element('span', SETTINGS_PAGE_CLASS_NAMES.rangeValue, this.numberValueText(def, shown))
    this.syncRangeDisplay(def, input, shown, readout)
    input.addEventListener('input', () => this.syncRangeDisplay(def, input, Number(input.value), readout))
    input.addEventListener('change', () => this.saveSettings({ [def.key]: Number(input.value) }))
    return { input, readout }
  }

  /** 滑块值显示文本：0 且定义有 zeroLabelKey 时取词（铺满档），否则原值 + 单位后缀 */
  private numberValueText(def: NumberSettingDefinitionLike, value: number): string {
    if (value === def.min && def.minLabelKey) return t(def.minLabelKey)
    if (value === 0 && def.zeroLabelKey) {
      return t(def.zeroLabelKey)
    }
    const unit = def.unitKey ? t(def.unitKey) : def.unit ?? ''
    return `${value}${unit}`
  }

  /** 滑块显示态同步：值文本与 aria-valuetext（快照回推与拖动共用） */
  private syncRangeDisplay(def: NumberSettingDefinitionLike, input: HTMLInputElement, value: number, readout?: HTMLElement): void {
    const text = this.numberValueText(def, value)
    const target = readout ?? input.parentElement?.querySelector(`.${SETTINGS_PAGE_CLASS_NAMES.rangeValue}`)
    if (target) target.textContent = text
    input.setAttribute('aria-valuetext', text)
  }
}

/** 渲染层对定义的结构收窄（避免在分流点反复判 type）；string 双形态直接
 *  引用 shared 接口（#161：枚举 / 自由文本按 enum 有无分型） */
type BooleanSettingDefinitionLike = Extract<SettingDefinition, { type: 'boolean' }>
type StringEnumSettingDefinitionLike = StringEnumSettingDefinition
type StringTextSettingDefinitionLike = StringTextSettingDefinition
type NumberSettingDefinitionLike = Extract<SettingDefinition, { type: 'number' }>
