// Live 视图代码块卡片装饰（工单 #79–#84，规格 docs/specs/code-block-card.md）。
//
// 架构（照 liveMermaid.ts 的双层模式）：
// - 围栏表复用 mermaidFencesField（单一扫描事实源，含全部围栏与 info
//   string，增量维护在 mermaid 侧）；本模块不另建扫描器
// - 共享状态（配置 facet / 复制与折叠 effects / 折叠 field）在
//   codeCardState（中立模块，经本模块 re-export 保持单一入口）
// - codeCardDecorations（StateField）：先映射旧装饰，再按受影响的围栏更新；
//   普通块仅显隐切换时只更新两条围栏行。跨行 replace 仍由 StateField
//   提供，不改变 CM6 测量或样式契约。
// - 呈现态（光标/选区不触及围栏区间）：两条围栏行内容清空（replace 覆盖
//   行文本、不含换行——行槽保留， Decoration.replace 无 widget 即零宽）；
//   块首行上方插头部横带（block widget，标签 + 按钮区）；全部块行（含
//   围栏行）挂卡片行类（首/尾行圆角修饰——顶边圆角由头部横带承担）
// - 编辑态（触及围栏区间，含边界折叠光标）：不发射围栏清空 replace，
//   源码显形可编辑；头部与卡片行类保留（规格「编辑态」表）
// - 渲染型围栏（当前仅 mermaid，标签登记 shared/mermaid 的
//   RENDERED_FENCE_LABELS）：编辑态与折叠收起态走卡片（mermaid 装饰
//   不发射）；呈现态展开让位专属渲染管线（SVG replace）——卡片零发射
// - 排除：frontmatter 内围栏（源码降级边界）、未闭合围栏（状态机不产
//   出）；缩进代码块不是围栏，天然不参与
// - 设置经 codeCardConfigFacet（syncController 的 Compartment 热重配，
//   #79 仅 card 生效；lineNumbers/copyButton 见 #80/#81，highlight 见 #83）
import { RangeSet, StateField, type EditorSelection, type EditorState, type Extension, type Range, type Text, type Transaction } from '@codemirror/state'
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from '@codemirror/view'
import { liveDecorationsField } from './liveDecorations'
import { hitIntersectsRange, hitRangesOf, hitRevealField, type HitRange } from './hitReveal'
import { mermaidFencesField, rendererLanguagesChanged } from './liveMermaid'
import {
  RENDERED_FENCE_LABELS,
  fenceBodyIndentCols,
  fenceCopyCode,
  stripLineIndentChars,
  type FenceSpan,
} from '../shared/mermaid'
import { mapContentOffsetToDoc } from '../shared/math'
import { effectiveGraphicLabel, hasEffectiveGraphicRenderer } from './graphicRenderers'
import { resolveCodeLanguage } from '../shared/codeLangs'
import { HIGHLIGHT_MAX_LINES, hasHighlightEngine, highlightCode, projectCodeHighlighting, splitRangeAtLineBreaks } from './codeHighlight'
import { MARKDOWN_CODE_QUOTE_LINE, visibleMarkdownFences } from './codeLanguages/markdown'
import { t } from '../shared/i18n'
import {
  codeCardConfigFacet,
  codeCardCopyRequest,
  codeCardFoldField,
  codeCardFoldToggle,
  migrateSelectionForCodeCardFold,
  type CodeCardConfig,
} from './codeCardState'

// 对外保持单一入口：syncController 与测试经本模块引用共享状态
export {
  codeCardConfigFacet,
  codeCardCopyRequest,
  codeCardFoldField,
  codeCardFoldToggle,
} from './codeCardState'
export type { CodeCardConfig } from './codeCardState'

/** #79 代码块卡片稳定类名（Obsidian/Code Styler 对应见选择器映射表） */
export const CODE_CARD_CLASS_NAMES = {
  /** 卡片覆盖行（含被清空的围栏行与全部内容行） */
  line: 'vsidian-code-card-line',
  /** Live 字符选区：绘在代码文字层，避免底层 drawSelection 被不透明行底盖住。 */
  selection: 'vsidian-code-selection',
  /** 首行圆角修饰（顶边圆角实际由头部横带承担） */
  edgeTop: 'vsidian-code-card-edge-top',
  /** 尾行圆角修饰（卡片底边圆角） */
  edgeBottom: 'vsidian-code-card-edge-bottom',
  /** 头部横带（block widget 内层横带本体；阅读侧容器同源类名） */
  header: 'vsidian-code-card-header',
  /** 头部挂载层（block widget 根，内部类不入公开契约）：块顶间距由其
   *  padding 承担——间距若挂在横带自身 margin 上会折叠出行盒、不进 CM6
   *  高度记账，块内行 DOM 行位比模型低出该值，点击/拖选落点系统性偏下
   *  （2026-10-30 修复；阅读侧无 CM6 模型，不经过本层） */
  headerMount: 'vsidian-code-card-header-mount',
  /** 语言标签（首字母大写显示名） */
  headerLabel: 'vsidian-code-card-header-label',
  /** 按钮区（#81 复制按钮、#82 折叠 chevron 挂载点） */
  headerActions: 'vsidian-code-card-header-actions',
  /** 卡内行号（#80：代码行行首 widget，每块从 1，围栏行不占号） */
  linenumber: 'vsidian-code-card-linenumber',
  /** 复制按钮（#81：悬停显现，点击复制代码体；两态常驻，收起态不发射） */
  copy: 'vsidian-code-card-copy',
  /** 复制按钮 ✓ 反馈修饰（点击后约 1.2s） */
  copyDone: 'vsidian-code-card-copy-done',
  /** 复制按钮内的复制/对勾图标 span 修饰 */
  copyIconCopy: 'vsidian-code-card-copy-icon-copy',
  copyIconCheck: 'vsidian-code-card-copy-icon-check',
  /** 折叠 chevron（#82：点击收起/展开代码体；收起态转向） */
  fold: 'vsidian-code-card-fold',
  /** 折叠收起态修饰（chevron 转向；头部仍保留） */
  foldCollapsed: 'vsidian-code-card-fold-collapsed',
  /** 折行开关（#191：仅阅读侧头部发射，点击全文联动开/关自动折行） */
  wrap: 'vsidian-code-card-wrap',
  /** 折行关闭态修饰（#191：降不透明度区分，title 提示开启） */
  wrapOff: 'vsidian-code-card-wrap-off',
  /** 语言徽标（#83：头部标签左侧的彩色字形徽标，两视图共用） */
  headerIcon: 'vsidian-code-card-header-icon',
} as const

/**
 * 语言徽标（#83，Q8-B 共识）：注册表语言的彩色字形徽标——等宽缩写 +
 * 品牌近似色，随头部标签显示。v1 为字形徽标（typographic badge），
 * 非 Code Styler 的矢量 logo 集；升级为真实 logo 属后续工单（体积与
 * 素材来源另行决策）。键 = codeLangs 语言 id。
 */
const CODE_LANG_ICONS: Readonly<Record<string, { text: string; color: string }>> = {
  javascript: { text: 'JS', color: '#f0db4f' },
  typescript: { text: 'TS', color: '#3178c6' },
  json: { text: '{ }', color: '#a8b9cc' },
  jsonc: { text: '{c}', color: '#a8b9cc' },
  json5: { text: '{5}', color: '#a8b9cc' },
  html: { text: '<>', color: '#e34c26' },
  css: { text: 'CSS', color: '#563d7c' },
  python: { text: 'PY', color: '#3572a5' },
  shell: { text: 'SH', color: '#89e051' },
  powershell: { text: 'PS', color: '#012456' },
  c: { text: 'C', color: '#a8b9cc' },
  cpp: { text: 'C++', color: '#00599c' },
  java: { text: 'J', color: '#b07219' },
  go: { text: 'GO', color: '#00add8' },
  rust: { text: 'RS', color: '#dea584' },
  sql: { text: 'SQL', color: '#e38c00' },
  postgresql: { text: 'PG', color: '#e38c00' },
  mysql: { text: 'My', color: '#e38c00' },
  sqlite: { text: 'Lite', color: '#e38c00' },
  yaml: { text: 'YML', color: '#cb171e' },
  markdown: { text: 'MD', color: '#519aba' },
  verilog: { text: 'V', color: '#8a2be2' },
  tcl: { text: 'Tcl', color: '#e4cc98' },
  vhdl: { text: 'VHD', color: '#adb2cb' },
  toml: { text: 'TOML', color: '#9c4221' },
  ini: { text: 'INI', color: '#6d8086' },
  xml: { text: 'XML', color: '#e34c26' },
  dockerfile: { text: 'DKR', color: '#2496ed' },
  cmake: { text: 'CMK', color: '#064f8c' },
  diff: { text: '+−', color: '#568a35' },
  csharp: { text: 'C#', color: '#178600' },
  kotlin: { text: 'KT', color: '#a97bff' },
  swift: { text: 'SW', color: '#f05138' },
  dart: { text: 'D', color: '#00b4ab' },
  ruby: { text: 'RB', color: '#cc342d' },
  lua: { text: 'Lua', color: '#000080' },
  r: { text: 'R', color: '#198ce7' },
  julia: { text: 'JL', color: '#9558b2' },
  scss: { text: 'SCSS', color: '#c6538c' },
  less: { text: 'LESS', color: '#1d365d' },
  php: { text: 'PHP', color: '#777bb4' },
  graphql: { text: 'GQL', color: '#e10098' },
  makefile: { text: 'MK', color: '#6d8086' },
  spice: { text: 'SP', color: '#2d8c8c' },
  protobuf: { text: 'PB', color: '#4285f4' },
  text: { text: 'TXT', color: '#8a8a8a' },
}

/**
 * 折叠切换 effect 与折叠状态 field、卡片配置 facet、复制请求 effect 已
 * 拆至 codeCardState（中立模块，见文件头 re-export）。
 */

/** 卡片运行配置消费见 codeCardState（本模块经 re-export 提供） */

/**
 * 头部横带 widget：语言标签 + 右侧按钮区（复制按钮 #81；折叠 chevron #82）。
 * ignoreEvent=false 交给 CM6 定位；复制按钮自行拦截 mousedown 防 CM6 落选区
 * 进块。copy=false（收起态或设置关闭）时不渲染按钮。复制时现读围栏表，
 * 编辑块内代码不重挂头部，也不在装饰缓存中保留正文的旧版本。
 */
export class CodeCardHeaderWidget extends WidgetType {
  constructor(
    readonly label: string,
    readonly languageId: string | null,
    readonly copy: boolean,
    readonly folded = false,
    readonly offset = '',
  ) {
    super()
  }

  eq(other: CodeCardHeaderWidget): boolean {
    return (
      other.label === this.label &&
      other.languageId === this.languageId &&
      other.copy === this.copy &&
      other.folded === this.folded &&
      other.offset === this.offset
    )
  }

  toDOM(): HTMLElement {
    // 挂载层承担块顶间距（padding-top）：margin 折叠出行盒不进 CM6 高度
    // 记账，块内行点击/拖选落点会系统性偏下（2026-10-30 修复，详见
    // CODE_CARD_CLASS_NAMES.headerMount 注释）。findFromDOM/posAtDOM 的锚点
    // 须用挂载层（widget 根，携带 cmTile）——横带本体降为其子层后不再持
    // 有 tile 标记，findFromDOM 不向上遍历
    const mount = document.createElement('div')
    mount.className = CODE_CARD_CLASS_NAMES.headerMount
    if (this.offset) {
      mount.style.setProperty('--vsidian-code-card-offset', this.offset)
    }
    const div = document.createElement('div')
    div.className = CODE_CARD_CLASS_NAMES.header
    div.setAttribute('data-vsidian-code-lang', this.languageId ?? '')
    const label = document.createElement('span')
    label.className = CODE_CARD_CLASS_NAMES.headerLabel
    appendLanguageBadge(label, this.languageId)
    label.appendChild(document.createTextNode(this.label))
    const actions = document.createElement('span')
    actions.className = CODE_CARD_CLASS_NAMES.headerActions
    // #190 按钮区顺序 [复制] [折叠]：折叠钮固定最右——收起态复制不渲染
    //（现有行为保留），折叠/展开按钮位置恒定，不挪鼠标可连续开合。
    // 折行钮（#191 交付）届时插在复制钮左侧
    // CM6 通过挂载层的 tile 查询当前位置；复制和折叠都以当前围栏为准。
    const fenceAt = (view: EditorView, pos: number) =>
      view.state.field(mermaidFencesField, false)?.spans.find((f) => f.from <= pos && pos <= f.to)
    if (this.copy) {
      actions.appendChild(createCopyButton(() => {
        const view = EditorView.findFromDOM(mount)
        if (!view) return
        const fence = fenceAt(view, view.posAtDOM(mount))
        if (fence) view.dispatch({ effects: codeCardCopyRequest.of(fenceCopyCode(fence)) })
      }))
    }
    // 折叠切换闭包：按钮与整条热区共用同一入口（#190）。A87 三轮起事务
    // 同携旁落选区（光标在卡内点击折叠时迁出隐藏区间——否则 editing 判定
    // 压住收起形态，块折不上）；effect 值归一为围栏起始位置（fold 集合的
    // 标识键），posAtDOM 的近似值不再直接入库
    const toggleFold = () => {
      const view = EditorView.findFromDOM(mount)
      if (!view) {
        return
      }
      const pos = view.posAtDOM(mount)
      const fence = fenceAt(view, pos)
      if (!fence) {
        view.dispatch({ effects: codeCardFoldToggle.of(pos) })
        return
      }
      const migrated = migrateSelectionForCodeCardFold(
        view.state.selection, fence.from, fence.to, view.state.doc.length)
      view.dispatch({
        effects: codeCardFoldToggle.of(fence.from),
        ...(migrated ? { selection: migrated } : {}),
      })
    }
    actions.appendChild(buildFoldButton(this.folded, toggleFold))
    // #190 整条折叠热区：头部横带整体可点击切换折叠，排除按钮本身；
    // mousedown 阻断 CM6 点击落位/切编辑态（按钮自身 mousedown 已
    // stopPropagation，不会走到这里）
    const onButtonTarget = (target: EventTarget | null): boolean =>
      target instanceof Element && target.closest('button') !== null
    div.addEventListener('mousedown', (event) => {
      if (onButtonTarget(event.target)) {
        return
      }
      event.preventDefault()
      event.stopPropagation()
    })
    div.addEventListener('click', (event) => {
      if (onButtonTarget(event.target)) {
        return
      }
      toggleFold()
    })
    div.append(label, actions)
    mount.appendChild(div)
    return mount
  }

  ignoreEvent(): boolean {
    return false
  }
}

/**
 * 语言徽标追加到给定容器（#83，live 头部与阅读卡片共用）：等宽缩写 +
 * 品牌近似色。v1 为字形徽标（非矢量 logo 集），升级属后续决策。
 */
export function appendLanguageBadge(target: HTMLElement, languageId: string | null): void {
  const icon = languageId ? CODE_LANG_ICONS[languageId] : undefined
  if (!icon) {
    return
  }
  const badge = document.createElement('span')
  badge.className = CODE_CARD_CLASS_NAMES.headerIcon
  badge.textContent = icon.text
  badge.style.color = icon.color
  badge.setAttribute('aria-hidden', 'true')
  target.appendChild(badge)
}

/**
 * 复制按钮 DOM（#81，live 头部与阅读卡片共用）：悬停显现由 CSS 承担，
 * 点击经回调执行（live 派发零写回 effect、阅读直连出站）；✓ 反馈本地
 * 切换（约 1.2s 后复原）。mousedown 阻断 CM6 的点击落位（live 块 widget
 * 场景；阅读侧无副作用）。
 */
export function buildCopyButton(code: string, onCopy: (code: string) => void): HTMLButtonElement {
  return createCopyButton(() => onCopy(code))
}

function createCopyButton(onCopy: () => void): HTMLButtonElement {
  const btn = document.createElement('button')
  btn.type = 'button'
  btn.className = CODE_CARD_CLASS_NAMES.copy
  btn.setAttribute('aria-label', t('codeblock.copy'))
  btn.setAttribute('data-tooltip', t('codeblock.copy'))

  const copyIcon = document.createElement('span')
  copyIcon.className = CODE_CARD_CLASS_NAMES.copyIconCopy
  copyIcon.setAttribute('aria-hidden', 'true')
  copyIcon.innerHTML =
    '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.3">' +
    '<rect x="5.5" y="5.5" width="8" height="8" rx="1.5"></rect>' +
    '<path d="M10.5 3.5h-7a1 1 0 0 0-1 1v7"></path></svg>'
  const checkIcon = document.createElement('span')
  checkIcon.className = CODE_CARD_CLASS_NAMES.copyIconCheck
  checkIcon.setAttribute('aria-hidden', 'true')
  checkIcon.innerHTML =
    '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8">' +
    '<path d="M3.5 8.5l3 3 6-7"></path></svg>'
  btn.append(copyIcon, checkIcon)
  // ✓ 复原定时器连点防护：点击时先清旧定时器再重设，避免 1.2s 内连点时
  // 旧定时器到点提前复原第二次点击的 ✓
  let restoreTimer: ReturnType<typeof setTimeout> | undefined
  btn.addEventListener('mousedown', (event) => {
    // #190 stopPropagation 防冒泡触发热区（头部横带 click/mousedown）；
    // preventDefault 阻断 CM6 的点击落位（live 块 widget 场景；阅读侧无副作用）
    event.preventDefault()
    event.stopPropagation()
  })
  btn.addEventListener('click', (event) => {
    event.stopPropagation()
    onCopy()
    btn.classList.add(CODE_CARD_CLASS_NAMES.copyDone)
    if (restoreTimer !== undefined) {
      clearTimeout(restoreTimer)
    }
    restoreTimer = setTimeout(() => {
      btn.classList.remove(CODE_CARD_CLASS_NAMES.copyDone)
      restoreTimer = undefined
    }, 1200)
  })
  return btn
}

/** 折叠 chevron（#82，live 头部与阅读卡片共用）：两态常驻（收起态转向）；
 *  点击经回调执行（live 派发零写回折叠切换 effect、阅读切折叠集）。 */
export function buildFoldButton(folded: boolean, onToggle: () => void): HTMLButtonElement {
  const btn = document.createElement('button')
  btn.type = 'button'
  btn.className = folded
    ? `${CODE_CARD_CLASS_NAMES.fold} ${CODE_CARD_CLASS_NAMES.foldCollapsed}`
    : CODE_CARD_CLASS_NAMES.fold
  btn.setAttribute('aria-label', folded ? t('codeblock.expand') : t('codeblock.collapse'))
  btn.setAttribute('aria-expanded', folded ? 'false' : 'true')
  btn.setAttribute('data-tooltip', folded ? t('codeblock.expand') : t('codeblock.collapse'))

  btn.innerHTML =
    '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" ' +
    'stroke-linecap="round" stroke-linejoin="round"><path d="M4 6l4 4 4-4"></path></svg>'
  btn.addEventListener('mousedown', (event) => {
    // #190 stopPropagation 防冒泡触发热区；preventDefault 阻断 CM6 落选区
    event.preventDefault()
    event.stopPropagation()
  })
  btn.addEventListener('click', (event) => {
    event.stopPropagation()
    onToggle()
  })
  return btn
}

/** 折行开关钮（#191，仅阅读侧头部装配）：-off 为关闭折行修饰，开启态
 *  用选中底色区分；data-tooltip/aria-label 取**将触发的动作**（开→提示关、
 *  关→提示开），aria-pressed 反映当前折行态。点击经回调执行（阅读侧翻
 *  全局折行状态并联动重建）。word-wrap 形态图标：三条横线第三条收短、
 *  右端向下折返箭头（文字流到右缘折下行的观感）。 */
export function buildWrapButton(wrapOn: boolean, onToggle: () => void): HTMLButtonElement {
  const btn = document.createElement('button')
  btn.type = 'button'
  btn.className = wrapOn
    ? CODE_CARD_CLASS_NAMES.wrap
    : `${CODE_CARD_CLASS_NAMES.wrap} ${CODE_CARD_CLASS_NAMES.wrapOff}`
  btn.setAttribute('aria-label', wrapOn ? t('codeblock.wrapDisable') : t('codeblock.wrapEnable'))
  btn.setAttribute('aria-pressed', wrapOn ? 'true' : 'false')
  btn.setAttribute('data-tooltip', wrapOn ? t('codeblock.wrapDisable') : t('codeblock.wrapEnable'))

  btn.innerHTML =
    '<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.3" ' +
    'stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M2.5 4.5h11"></path>' +
    '<path d="M2.5 8h11"></path>' +
    '<path d="M2.5 11.5h5"></path>' +
    '<path d="M12.5 9.2v2.6"></path>' +
    '<path d="M10.9 10.4l1.6 1.6 1.6-1.6"></path></svg>'
  btn.addEventListener('mousedown', (event) => {
    // 与复制/折叠同口径：stopPropagation 防冒泡触发热区；preventDefault 阻
    // 断 CM6 落选区（live 场景；阅读侧无副作用）
    event.preventDefault()
    event.stopPropagation()
  })
  btn.addEventListener('click', (event) => {
    event.stopPropagation()
    onToggle()
  })
  return btn
}

// ---- 装饰实例缓存（增量与全量产出相同实例，RangeSet.eq 前提） ----

const fenceHideDeco = Decoration.replace({})
const codeSelectionDeco = Decoration.mark({ class: CODE_CARD_CLASS_NAMES.selection })

const cardLineDecos = new Map<string, ReturnType<typeof Decoration.line>>()
/** 列表缩进列数 → Live 卡片左偏移（em 与正文字号同源，保证 header 与代码行左缘像素级对齐） */
export function codeCardOffsetForColumns(cols: number | undefined): string {
  if (!cols || cols <= 0) return ''
  return `${Number((cols * 0.6).toFixed(2))}em`
}

/** 卡片行装饰（#189）：attributes 携带按块计算的 --vsidian-code-indent
 *  （围栏符号与代码文本列对齐的缩进值）及列表内卡片的 --vsidian-code-card-offset；
 *  缓存键须含缩进与偏移（RangeSet.eq 前提） */
function cardLineDeco(cls: string, indent: string, offset = ''): ReturnType<typeof Decoration.line> {
  const key = `${cls}\u0000${indent}\u0000${offset}`
  let deco = cardLineDecos.get(key)
  if (!deco) {
    const style = offset
      ? `--vsidian-code-indent: ${indent}; --vsidian-code-card-offset: ${offset}`
      : `--vsidian-code-indent: ${indent}`
    deco = Decoration.line({ class: cls, attributes: { style } })
    cardLineDecos.set(key, deco)
  }
  return deco
}

/** 未识别语言的 info string 可任意变化，头部装饰缓存仍保持有界。 */
export const CODE_HEADER_DECO_CACHE_LIMIT = 128

const headerDecos = new Map<string, ReturnType<typeof Decoration.widget>>()

/** 头部装饰缓存观测量（测试用：钉住缓存有界） */
export function codeHeaderDecoCacheSize(): number {
  return headerDecos.size
}

/** 头部装饰实例缓存（同 key 复用，RangeSet.eq 前提；上限与 LRU 见上） */
export function headerDeco(
  label: string,
  languageId: string | null,
  copy: boolean,
  folded: boolean,
  offset = '',
): ReturnType<typeof Decoration.widget> {
  const key = `${label}\u0000${languageId ?? ''}\u0000${copy ? 1 : 0}\u0000${folded ? 1 : 0}\u0000${offset}`
  const hit = headerDecos.get(key)
  if (hit) {
    // LRU 位置维护：Map 迭代序即插入序，命中条目先删再插移到最新端
    headerDecos.delete(key)
    headerDecos.set(key, hit)
    return hit
  }
  const deco = Decoration.widget({
    widget: new CodeCardHeaderWidget(label, languageId, copy, folded, offset),
    block: true,
    side: -1,
  })
  headerDecos.set(key, deco)
  while (headerDecos.size > CODE_HEADER_DECO_CACHE_LIMIT) {
    const oldest = headerDecos.keys().next().value
    if (oldest === undefined) {
      break
    }
    headerDecos.delete(oldest)
  }
  return deco
}

const linenumberDecos = new Map<string, ReturnType<typeof Decoration.widget>>()
function linenumberDeco(value: number, widthCh: number): ReturnType<typeof Decoration.widget> {
  const key = `${value}\u0000${widthCh}`
  let deco = linenumberDecos.get(key)
  if (!deco) {
    deco = Decoration.widget({ widget: new CodeCardLineNumberWidget(value, widthCh), side: -1 })
    linenumberDecos.set(key, deco)
  }
  return deco
}

/** tok-* 高亮 mark 实例缓存（同类复用，RangeSet.eq 前提；#83） */
const tokenMarkDecos = new Map<string, ReturnType<typeof Decoration.mark>>()
const markdownQuoteLineDeco = Decoration.line({ class: MARKDOWN_CODE_QUOTE_LINE })
const diffLineDecos = {
  inserted: Decoration.line({ class: 'vsidian-code-diff-inserted' }),
  deleted: Decoration.line({ class: 'vsidian-code-diff-deleted' }),
}

/** Markdown 围栏由视口插件着色，不随卡片外壳重建。 */
function hasCardHighlight(languageId: string): boolean {
  return languageId !== 'markdown' && hasHighlightEngine(languageId)
}

function tokenMarkDeco(cls: string): ReturnType<typeof Decoration.mark> {
  let deco = tokenMarkDecos.get(cls)
  if (!deco) {
    deco = Decoration.mark({ class: cls })
    tokenMarkDecos.set(cls, deco)
  }
  return deco
}

/**
 * 卡内行号 widget（#80）：代码行行首的右对齐数字，每块从 1 起、围栏行不占号。
 * widthCh 为本块行号列宽（末行号位数与 2 取大，ch 单位随等宽字体对齐）；
 * 两态（呈现/编辑）一致保留。ignoreEvent=true 纯展示，点击穿透编辑器。
 */
export class CodeCardLineNumberWidget extends WidgetType {
  constructor(
    readonly value: number,
    readonly widthCh: number,
  ) {
    super()
  }

  eq(other: CodeCardLineNumberWidget): boolean {
    return other.value === this.value && other.widthCh === this.widthCh
  }

  toDOM(): HTMLElement {
    const span = document.createElement('span')
    span.className = CODE_CARD_CLASS_NAMES.linenumber
    span.textContent = String(this.value)
    span.style.width = `${this.widthCh}ch`
    span.setAttribute('aria-hidden', 'true')
    return span
  }

  ignoreEvent(): boolean {
    return true
  }
}

/**
 * 卡片装饰构建（#79/#80 契约入口；纯数据输入，可单测直驱、阅读侧对拍复用）：
 * 围栏表逐围栏发射——头部 block widget、卡片行类（首/尾圆角修饰）、
 * 呈现态围栏行内容清空、代码行行首行号 widget（config.lineNumbers，每块
 * 从 1、围栏行不占号、列宽随末行号位数对齐）。编辑态（触及围栏区间）
 * 不清空、行号保留，外壳保留。
 */
/**
 * 块级编辑抑制的选区触及判定（PR678-005）：与 selectionTouchesRange
 * 同构，唯一差异在右端点放行的精度——只放行「空选区且 head === to 且
 * to === docLength」（整篇围栏无尾换行、光标恰在块尾边界，物理处于
 * 收起 replace 区间右界外、源码可见）。空选区其余位置维持闭区间
 * （编辑便利语义）；非空选区维持真实开区间相交（正反向/多光标语义
 * 与共享谓词一致——选中最后闭围栏字符仍临时展开）。
 */
function blockEditingTouches(
  selection: EditorSelection, from: number, to: number, docLength: number,
): boolean {
  for (const r of selection.ranges) {
    if (r.empty) {
      if (r.head === to && to === docLength) {
        continue
      }
      if (r.head >= from && r.head <= to) {
        return true
      }
    } else if (r.from < to && r.to > from) {
      return true
    }
  }
  return false
}

/**
 * 卡片装饰构建（#79–#83 契约入口；纯数据输入，可单测直驱、阅读侧对拍复用）：
 * 语法高亮 mark（config.highlight，独立于卡片开关——朴素围栏仍可着色）；
 * 卡片形态（config.card）：头部 block widget、卡片行类（首/尾圆角修饰）、
 * 呈现态围栏行内容清空、卡内行号（每块从 1、围栏行不占号）；编辑态不清空、
 * 外壳保留；折叠块整块收起（行类/行号/高亮均不发射）。跨行 token 按换行
 * 切段（mark 装饰不跨行约束）。
 */
export function buildCodeCardDecorations(
  doc: Text,
  selection: EditorSelection,
  fm: { end: number } | null,
  fences: readonly FenceSpan[],
  config: Pick<CodeCardConfig, 'card' | 'lineNumbers' | 'copyButton' | 'highlight'> = {
    card: true,
    lineNumbers: true,
    copyButton: true,
    highlight: true,
  },
  folded: ReadonlySet<number> = new Set<number>(),
  hits: readonly HitRange[] = [],
): Array<Range<Decoration>> {
  const out: Array<Range<Decoration>> = []
  for (const fence of fences) {
    if (fm && fence.from < fm.end) {
      continue
    }
    // #251 命中显形：替换区间（含被清空的围栏行）与活跃命中相交时按
    // 编辑态处理——围栏行源码可见，命中 mark 随之可画（块级回源）。
    // PR678-005（A87 四轮 + 五轮复审收口）：唯一放行点是「空选区且
    // head === fence.to === doc.length」——整篇围栏无尾换行、光标恰在
    // 块尾边界，物理处于收起 replace 区间右界外（源码可见），块外又无
    // 合法位置可旁落。非空选区维持真实开区间相交（正反向/多光标语义
    // 不变）——选中最后闭围栏字符仍临时展开，不让源码选区被收起遮挡
    const editing = blockEditingTouches(selection, fence.from, fence.to, doc.length) ||
      hitIntersectsRange(hits, fence.from, fence.to)
    // 折叠收起（#82）：光标在块内时临时展开；收起态无复制按钮（规格）。
    // 折叠只在卡片开启时呈现（朴素围栏无头部可挂 chevron）
    const isFolded = config.card && folded.has(fence.from) && !editing
    // 渲染型围栏（内置见 RENDERED_FENCE_LABELS；#358 T09 起含附加组件
    // 生效语言——按 live 模式生效管线判定）：呈现态展开让位专属渲染管线
    // （SVG replace），卡片零发射；编辑态与折叠收起态走通用卡片路径
    if (fence.rendered && hasEffectiveGraphicRenderer(fence.info.trim(), 'live') && !editing && !isFolded) {
      continue
    }
    const openLine = doc.lineAt(fence.from)
    const closeLine = doc.lineAt(Math.min(fence.to, doc.length))
    const listCols = fence.listIndentCols ?? 0
    const bodyCols = fenceBodyIndentCols(fence)
    const openMarkOffset = fence.openMarkOffset
    const quoteDepth = fence.quoteDepth ?? 0
    const offset = codeCardOffsetForColumns(listCols)
    const hideListIndent = config.card && !isFolded && (bodyCols > 0 || listCols > 0)
    const indentHideRange = (
      line: { from: number; text: string },
      cols: number,
    ): { from: number; to: number } | null => {
      if (cols <= 0) return null
      const { quotePrefixLen, indentEnd } = stripLineIndentChars(line.text, quoteDepth, cols)
      const hideFrom = line.from + quotePrefixLen
      const hideTo = line.from + indentEnd
      if (hideTo <= hideFrom || hitIntersectsRange(hits, hideFrom, hideTo)) return null
      return { from: hideFrom, to: hideTo }
    }
    const numbersOn = config.card && config.lineNumbers && closeLine.number > openLine.number + 1
    // drawSelection 位于正文背景下；代码主题允许不透明底色，选区在文字层补绘。
    // 行号启用或列表缩进隐藏时逐行补绘，避免跨行 mark 包住行首行号 widget 或隐藏缩进。
    const perLineSelection = numbersOn || hideListIndent
    for (const range of selection.ranges) {
      const to = Math.min(range.to, fence.to)
      for (let from = Math.max(range.from, fence.from); from < to;) {
        if (!perLineSelection) {
          out.push(codeSelectionDeco.range(from, to))
          break
        }
        const line = doc.lineAt(from)
        const end = Math.min(to, line.to)
        let start = from
        if (hideListIndent) {
          const lineCols = line.number === openLine.number && openMarkOffset !== undefined ? listCols : bodyCols
          const hidden = indentHideRange(line, lineCols)
          if (hidden) start = Math.max(start, hidden.to)
        }
        if (end > start) out.push(codeSelectionDeco.range(start, end))
        from = line.to + 1
      }
    }
    const lang = resolveCodeLanguage(fence.info)
    // 语法高亮（#83）：卡片关闭时朴素围栏仍可着色；折叠块不可见跳过。
    // token 区间经 FenceSpan.lineMap 逐段折算回原文坐标（#675 T07）——
    // 直加映射（openLine.to + 1 + tokenOffset）假设行首即裸内容起点，
    // 引用内每行有 `> ` 前缀，第二行起错位逐行累积（探针 §4.2）
    // Markdown needs container-aware de-indentation and gets paint from the
    // visible syntax ranges below. The card and copy still use this fence.
    if (config.highlight && !isFolded && lang && hasCardHighlight(lang.id)) {
      const plan = highlightCode(lang, fence.code, fence.openingIndent, fence.diffPrefixes)
      for (const line of plan.diffLines ?? []) {
        const at = mapContentOffsetToDoc(fence.lineMap, line.from)
        out.push(diffLineDecos[line.kind].range(doc.lineAt(at).from))
      }
      for (const token of plan.tokens) {
        for (const seg of splitRangeAtLineBreaks(fence.code, token.from, token.to)) {
          const from = mapContentOffsetToDoc(fence.lineMap, seg.from)
          const to = mapContentOffsetToDoc(fence.lineMap, seg.to)
          if (to > from && to <= closeLine.from) out.push(tokenMarkDeco(token.cls).range(from, to))
        }
      }
    }
    if (!config.card) {
      continue
    }
    const trimmed = fence.info.trim()
    // 渲染型围栏（mermaid）不在 codeLangs 注册表（无语法高亮语义），
    // 标签从生效显示名取（#358 T09：附加组件语言取其声明，内置语言取
    // RENDERED_FENCE_LABELS）；其余未知语言原样显示 info
    const label = lang?.displayName
      ?? (trimmed === '' ? 'Plain text' : effectiveGraphicLabel(trimmed) ?? RENDERED_FENCE_LABELS[trimmed] ?? trimmed)
    // 复制按钮两态常驻（编辑态同样发射——渲染型围栏只有编辑态卡片）；
    // 收起态不发射（规格）
    const copy = config.copyButton && !isFolded
    out.push(headerDeco(label, lang?.id ?? null, copy, isFolded, offset).range(fence.from, fence.from))
    if (isFolded) {
      // 整块收起：replace 覆盖开围栏行行首到闭围栏行行尾含换行（行完全
      // 消失，仅留上方头部横带）；行类/行号/围栏清空装饰均不再发射
      out.push(fenceHideDeco.range(openLine.from, Math.min(closeLine.to + 1, doc.length)))
      continue
    }
    // #189 围栏行与代码文本列真实对齐：缩进值 = 行号列宽 + 24px 间距，
    // 按块注入 --vsidian-code-indent；行号关闭或无内容行时归零（围栏与
    // 文本同在 x=0）。代码行同值复用为续行悬挂缩进的列宽基准（#191）
    const widthCh = Math.max(2, String(closeLine.number - openLine.number - 1).length)
    const indent = numbersOn ? `calc(${widthCh}ch + 24px)` : '0px'
    const emitListIndentHide = (line: { from: number; text: string }, cols: number) => {
      const hidden = indentHideRange(line, cols)
      if (hidden) out.push(fenceHideDeco.range(hidden.from, hidden.to))
    }
    for (let n = openLine.number; n <= closeLine.number; n++) {
      const line = doc.line(n)
      const cls = [
        CODE_CARD_CLASS_NAMES.line,
        n === openLine.number ? CODE_CARD_CLASS_NAMES.edgeTop : '',
        n === closeLine.number ? CODE_CARD_CLASS_NAMES.edgeBottom : '',
      ]
        .filter(Boolean)
        .join(' ')
      out.push(cardLineDeco(cls, indent, offset).range(line.from, line.from))
    }
    if (numbersOn) {
      for (let n = openLine.number + 1; n < closeLine.number; n++) {
        out.push(linenumberDeco(n - openLine.number, widthCh).range(doc.line(n).from))
      }
    }
    if (bodyCols > 0) {
      for (let n = openLine.number + 1; n < closeLine.number; n++) {
        emitListIndentHide(doc.line(n), bodyCols)
      }
    }
    if (!editing) {
      // 同行列表开围栏（如 `- ```js`）仅清空从围栏标记开始的部分，保留前缀 ListMark 装饰
      const openHideFrom = openMarkOffset !== undefined ? openLine.from + openMarkOffset : openLine.from
      if (openLine.to > openHideFrom) out.push(fenceHideDeco.range(openHideFrom, openLine.to))
      out.push(fenceHideDeco.range(closeLine.from, closeLine.to))
    } else {
      if (openMarkOffset !== undefined) {
        if (listCols > 0) emitListIndentHide(openLine, listCols)
      } else if (bodyCols > 0) {
        emitListIndentHide(openLine, bodyCols)
      }
      if (bodyCols > 0) emitListIndentHide(closeLine, bodyCols)
    }
  }
  return out
}

function buildStateCodeCardDecorations(state: EditorState, config: CodeCardConfig): DecorationSet {
  const decoField = state.field(liveDecorationsField, false)
  const fences = state.field(mermaidFencesField, false)
  if ((!config.card && !config.highlight) || !decoField || !fences) return RangeSet.empty
  const marks = buildCodeCardDecorations(
    state.doc, state.selection, decoField.fm, fences.spans,
    config, state.field(codeCardFoldField, false) ?? new Set<number>(), hitRangesOf(state),
  )
  return RangeSet.of(marks, true)
}

type CardPatch = { kind: 'rebuild'; fence: FenceSpan } |
  { kind: 'visibility'; fence: FenceSpan; hide: boolean }

/** 围栏边界能一一映射时，仅更新有变化的卡片；null 交由结构重建。 */
function patchMappedCardDecorations(
  value: DecorationSet,
  tr: Transaction,
  before: readonly FenceSpan[],
  after: readonly FenceSpan[],
  oldFmEnd: number,
  fm: { end: number } | null,
  config: CodeCardConfig,
  hits: readonly HitRange[],
): DecorationSet | null {
  if (before.length !== after.length || tr.effects.some(e => e.is(rendererLanguagesChanged))) return null

  const old = tr.startState
  const next = tr.state
  const oldFolded = old.field(codeCardFoldField, false)
  const newFolded = next.field(codeCardFoldField, false)
  const newFmEnd = fm?.end ?? 0
  const edits: Array<{ from: number; to: number; sameLine: boolean }> = []
  tr.changes.iterChanges((from, to, _fromB, _toB, inserted) => {
    edits.push({ from, to, sameLine: inserted.lines === 1 && old.doc.lineAt(from).number === old.doc.lineAt(to).number })
  })

  const hasCodeSelection = (selection: EditorSelection, fence: FenceSpan) => selection.ranges.some(
    range => !range.empty && range.from < fence.to && range.to > fence.from,
  )
  const patches: CardPatch[] = []
  for (let i = 0; i < before.length; i++) {
    const prev = before[i]!
    const fence = after[i]!
    if (tr.changes.mapPos(prev.from, 1) !== fence.from || tr.changes.mapPos(prev.to, -1) !== fence.to ||
        prev.info !== fence.info || prev.rendered !== fence.rendered ||
        (prev.listIndentCols ?? 0) !== (fence.listIndentCols ?? 0) ||
        fenceBodyIndentCols(prev) !== fenceBodyIndentCols(fence) ||
        prev.openingIndent !== fence.openingIndent ||
        prev.openMarkOffset !== fence.openMarkOffset ||
        (prev.quoteDepth ?? 0) !== (fence.quoteDepth ?? 0) ||
        prev.copyCode !== fence.copyCode ||
        (prev.from < oldFmEnd) !== (fence.from < newFmEnd)) return null
    if (fence.from < newFmEnd) continue

    if (tr.changes.touchesRange(prev.from, prev.to)) {
      const openEnd = old.doc.lineAt(prev.from).to
      const closeStart = old.doc.lineAt(prev.to).from
      let changedRows = false
      for (const edit of edits) {
        if (edit.to < prev.from || edit.from > prev.to) continue
        // 围栏行被改写时，左黏的旧行/挂件锚点不保证映射进新区间。
        if (edit.from <= openEnd || edit.to >= closeStart) return null
        changedRows ||= !edit.sameLine
      }
      const lang = config.highlight ? resolveCodeLanguage(fence.info) : null
      if (changedRows || fenceBodyIndentCols(fence) > 0 || fence.openMarkOffset !== undefined || (lang && hasCardHighlight(lang.id))) {
        patches.push({ kind: 'rebuild', fence })
        continue
      }
    }

    const folded = newFolded?.has(fence.from) ?? false
    if ((oldFolded?.has(prev.from) ?? false) !== folded ||
        hasCodeSelection(old.selection, prev) || hasCodeSelection(next.selection, fence)) {
      patches.push({ kind: 'rebuild', fence })
      continue
    }
    let wasEditing = blockEditingTouches(old.selection, prev.from, prev.to, old.doc.length)
    let isEditing = blockEditingTouches(next.selection, fence.from, fence.to, next.doc.length)
    if (prev.from === fence.from && prev.to === fence.to) {
      // 坐标和命中集没变：只有光标触及状态不同，才需要确认是否已被命中显形。
      if (wasEditing === isEditing || hitIntersectsRange(hits, fence.from, fence.to)) continue
    } else {
      wasEditing ||= hitIntersectsRange(hits, prev.from, prev.to)
      isEditing ||= hitIntersectsRange(hits, fence.from, fence.to)
      if (wasEditing === isEditing) continue
    }
    if (folded || fence.rendered || fenceBodyIndentCols(fence) > 0 || fence.openMarkOffset !== undefined) {
      patches.push({ kind: 'rebuild', fence })
    } else if (config.card) {
      patches.push({ kind: 'visibility', fence, hide: !isEditing })
    }
  }

  if (patches.length === 0) return value.map(tr.changes)
  // 全部卡片都失效时没有可复用范围，直接一次构建比先扫旧集合更省。
  if (patches.length === after.length && patches.every(patch => patch.kind === 'rebuild')) return null

  const add: Array<Range<Decoration>> = []
  // patches 按围栏起点有序；各删除区间按装饰起点匹配，不跨到相邻围栏。
  const remove: Array<{ from: number; to: number; hideOnly: boolean }> = []
  for (const patch of patches) {
    const { fence } = patch
    if (patch.kind === 'rebuild') {
      remove.push({ from: fence.from, to: fence.to, hideOnly: false })
      for (const range of buildCodeCardDecorations(next.doc, next.selection, fm, [fence], config, newFolded, hits)) {
        add.push(range)
      }
    } else {
      for (const pos of [fence.from, fence.to]) {
        const { from, to } = next.doc.lineAt(pos)
        if (patch.hide) add.push(fenceHideDeco.range(from, to))
        else remove.push({ from, to, hideOnly: true })
      }
    }
  }
  const mapped = value.map(tr.changes)
  if (remove.length === 0) return mapped.update({ add, sort: true })
  return mapped.update({
    filterFrom: remove[0]!.from,
    filterTo: remove[remove.length - 1]!.to,
    filter: (from, to, deco) => {
      let lo = 0, hi = remove.length
      while (lo < hi) {
        const mid = (lo + hi) >>> 1
        const target = remove[mid]!
        if (from < target.from) hi = mid
        else if (from > target.to) lo = mid + 1
        else return target.hideOnly && (deco !== fenceHideDeco || from !== target.from || to !== target.to)
      }
      return true
    },
    add,
    sort: true,
  })
}

/** 收起代码卡的可见块是头部 widget，不是下方 CM6 拼接出的文本块。
 * 返回装饰实际隐藏的半开区间终点；光标临时显形时没有这个区间。 */
export function foldedCodeCardEndAt(state: EditorState, from: number): number | undefined {
  if (!state.field(codeCardFoldField, false)?.has(from)) return undefined
  let folded = false
  let end: number | undefined
  state.field(codeCardDecorations, false)?.between(from, from, (start, to, deco) => {
    if (start !== from) return
    const widget: unknown = deco.spec.widget
    if (widget instanceof CodeCardHeaderWidget && widget.folded) folded = true
    if (deco === fenceHideDeco) end = to
  })
  return folded ? end : undefined
}

/** 仅在行结构、显隐、选区着色或高亮变化时重建卡片装饰。 */
export const codeCardDecorations = StateField.define<DecorationSet>({
  create: (state) => buildStateCodeCardDecorations(state, state.facet(codeCardConfigFacet)),
  update(value, tr) {
    const nextConfig = tr.state.facet(codeCardConfigFacet)
    if (!nextConfig.card && !nextConfig.highlight) {
      return RangeSet.empty
    }
    const configChanged = tr.startState.facet(codeCardConfigFacet) !== tr.state.facet(codeCardConfigFacet)
    const foldChanged = tr.startState.field(codeCardFoldField, false) !== tr.state.field(codeCardFoldField, false)
    const oldFences = tr.startState.field(mermaidFencesField, false)
    const fences = tr.state.field(mermaidFencesField, false)
    // #251 卡片只消费命中集；行停驻等状态变化不是重建输入。
    const hits = hitRangesOf(tr.state)
    const hitsChanged = hitRangesOf(tr.startState) !== hits
    if (!tr.docChanged && tr.selection === undefined && !configChanged && !foldChanged && !hitsChanged && oldFences === fences) {
      return value
    }
    const decoField = tr.state.field(liveDecorationsField, false)
    if (!decoField || !fences) {
      return RangeSet.empty
    }
    const oldDecoField = tr.startState.field(liveDecorationsField, false)
    if (!configChanged && !hitsChanged && oldFences && oldDecoField) {
      const patched = patchMappedCardDecorations(value, tr, oldFences.spans, fences.spans, oldDecoField.fm?.end ?? 0,
        decoField.fm, nextConfig, hits)
      if (patched !== null) return patched
    }
    return buildStateCodeCardDecorations(tr.state, nextConfig)
  },
  provide: (f) => EditorView.decorations.from(f),
})

/** Markdown paint is independent of the shell. It needs no block widgets, so
 * it can use the document tree within the editor's visible ranges alone. */
const markdownFencePaint = ViewPlugin.fromClass(class {
  decorations: DecorationSet
  constructor(view: EditorView) { this.decorations = this.build(view) }
  update(update: ViewUpdate) {
    if (update.docChanged || update.viewportChanged || update.selectionSet ||
        update.startState.facet(codeCardConfigFacet) !== update.state.facet(codeCardConfigFacet) ||
        update.startState.field(codeCardFoldField, false) !== update.state.field(codeCardFoldField, false) ||
        update.startState.field(hitRevealField, false) !== update.state.field(hitRevealField, false) ||
        update.startState.field(mermaidFencesField, false) !== update.state.field(mermaidFencesField, false)) {
      this.decorations = this.build(update.view)
    }
  }
  private build(view: EditorView): DecorationSet {
    const { state, visibleRanges } = view
    const config = state.facet(codeCardConfigFacet)
    if (!config.highlight) return RangeSet.empty
    const decoField = state.field(liveDecorationsField, false)
    if (!decoField) return RangeSet.empty
    const ranges: Array<Range<Decoration>> = []
    const folded = state.field(codeCardFoldField, false)
    const hits = hitRangesOf(state)
    const isVisible = (from: number, to: number, info: string) =>
      (!(config.card && folded?.has(from)) && !hasEffectiveGraphicRenderer(info.trim(), 'live')) ||
      blockEditingTouches(state.selection, from, to, state.doc.length) || hitIntersectsRange(hits, from, to)
    for (const { raw, code, start } of visibleMarkdownFences(
      state.doc, decoField.tree, visibleRanges, decoField.fm?.end ?? 0, HIGHLIGHT_MAX_LINES, isVisible,
    )) {
      const { tokens, quoteLineStarts } = projectCodeHighlighting(raw, code, highlightCode('markdown', code))
      for (const token of tokens) {
        for (const seg of splitRangeAtLineBreaks(raw, token.from, token.to)) {
          ranges.push(tokenMarkDeco(token.cls).range(start + seg.from, start + seg.to))
        }
      }
      for (const offset of quoteLineStarts) ranges.push(markdownQuoteLineDeco.range(start + offset))
    }
    return RangeSet.of(ranges, true)
  }
}, { decorations: (paint) => paint.decorations })

/** Live 代码块卡片与视口 Markdown 围栏着色。 */
export const liveCodeCard: Extension = [codeCardDecorations, markdownFencePaint]

/**
 * #190 整卡悬停显现类（内部交互态类，不入公开样式契约）：live 侧头部是
 * CM6 block widget，与卡片行是 .cm-content 下兄弟节点、无公共 DOM 祖先，
 * 纯 CSS :hover 不可达——由 codeCardHoverReveal 的 JS 指针追踪挂载。
 * CSS 规则 `.vsidian-code-card-header.vsidian-code-card-reveal .vsidian-code-card-copy`。
 */
export const CODE_CARD_REVEAL_CLASS = 'vsidian-code-card-reveal'

/**
 * 从事件目标反查所属卡片头部（live 侧，#190）：目标在头部内直接命中；
 * 否则目标所在行是卡片行时，向 previousElementSibling 方向遍历找头部
 * （途中遇到非卡片行的 .cm-line 即中止，防越界到上一块；CM6 视口虚拟化
 * 下兄弟节点数天然受视口限制，遍历代价有界）。其余（正文行、编辑器
 * 空白区等）返回 null。头部在 block widget 中经挂载层（headerMount）
 * 与卡片行成兄弟——遍历识别挂载层并返回其内横带本体（reveal 类挂横带，
 * CSS 规则以横带携带 reveal 为准）。
 */
function cardHeaderFromTarget(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) {
    return null
  }
  const direct = target.closest(`.${CODE_CARD_CLASS_NAMES.header}`)
  if (direct instanceof HTMLElement) {
    return direct
  }
  const headerFromSibling = (node: Element): HTMLElement | null => {
    if (node.classList.contains(CODE_CARD_CLASS_NAMES.header)) {
      return node as HTMLElement
    }
    if (node.classList.contains(CODE_CARD_CLASS_NAMES.headerMount)) {
      const inner = node.querySelector(`:scope > .${CODE_CARD_CLASS_NAMES.header}`)
      return inner instanceof HTMLElement ? inner : null
    }
    return null
  }
  const line = target.closest('.cm-line')
  if (!(line instanceof HTMLElement) || !line.classList.contains(CODE_CARD_CLASS_NAMES.line)) {
    return null
  }
  for (let node = line.previousElementSibling; node; node = node.previousElementSibling) {
    const header = headerFromSibling(node)
    if (header) {
      return header
    }
    if (node instanceof Element && node.classList.contains('cm-line') && !node.classList.contains(CODE_CARD_CLASS_NAMES.line)) {
      return null
    }
  }
  return null
}

/**
 * #190 live 整卡悬停显现扩展：鼠标进入卡片（头部或任一卡片行）即给该
 * 头部挂 reveal 类、离开即清——复制按钮的显现触发区从 head 横带扩大为
 * 整个卡片。阅读侧头部与代码同在块容器内，纯 CSS 承担（无需本扩展）。
 * 已知边界：光标进出块导致 widget 重建时鼠标未移动则显现类丢失（瞬态，
 * 下次鼠标移动即恢复），属可接受取舍（规格 2026-09-28 决议）。
 */
export function codeCardHoverReveal(): Extension {
  let revealed: HTMLElement | null = null
  const clearReveal = () => {
    revealed?.classList.remove(CODE_CARD_REVEAL_CLASS)
    revealed = null
  }
  const revealHeader = (header: HTMLElement | null) => {
    if (header === revealed) {
      return
    }
    clearReveal()
    if (header) {
      header.classList.add(CODE_CARD_REVEAL_CLASS)
      revealed = header
    }
  }
  return [
    // mouseover 冒泡监听（view.dom）：从事件目标反查所属头部，切换卡片
    // 时先清旧类；返回 false 不拦截事件
    EditorView.domEventHandlers({
      mouseover: (event) => {
        revealHeader(cardHeaderFromTarget(event.target))
        return false
      },
    }),
    // mouseleave 不冒泡，domEventHandlers 挂不上——经 ViewPlugin 在
    // contentDOM 上手动挂/卸（鼠标离开编辑器内容区清除显现）
    ViewPlugin.fromClass(
      class {
        private readonly contentDOM: HTMLElement
        private readonly onLeave: () => void
        constructor(view: EditorView) {
          this.contentDOM = view.contentDOM
          this.onLeave = clearReveal
          this.contentDOM.addEventListener('mouseleave', this.onLeave)
        }
        destroy() {
          // 热重配（设置变更经 Compartment 重装扩展）时清掉本闭包挂的
          // 显现类：旧头部若仍在 DOM，残留类会让复制/折行钮保持显现，
          // 直到下次 mouseover/mouseleave 才自愈（评审 B-2）
          this.onLeave()
          this.contentDOM.removeEventListener('mouseleave', this.onLeave)
        }
      },
    ),
  ]
}
