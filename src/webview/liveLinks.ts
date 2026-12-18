// Live 视图链接与图片（工单 #10/#28）：按 visibleRanges 间接装饰，
// 渲染态单击及 Ctrl/Cmd+单击上报跳转意图。
//
// 装饰语义（与既有间接装饰同类，ADR-0005 / #8 分工沿用）：
// - 链接内容 span：vsidian-link 稳定类名（Obsidian .cm-link 方向）；
//   光标或选区进入该链接范围才显示首尾标记与 URL，其余链接仍隐藏源码
// - 图片：光标在该图片范围外时替换为 LiveImageWidget（进入视口才创建
//   DOM，离开视口由 CM6 移除、经 ImageResourceManager.sweep 释放）；
//   进入图片范围才显示源码
// - 引用式链接/图片（[t][ref]）：本票不解析引用定义，保持源码降级
//   （阅读视图由 markdown-it 完整解析——差异见选择器映射表已知限制）
// - 自动链接 <https://…>：URL 即内容，标记 span + 范围外隐藏尖括号
//
// #11 双链装饰（本文件扩展）：`[[…]]` 不在 lezer Markdown 语法内（CommonMark
// 视为普通文本），装饰来源是 shared/wikilink 的行内扫描（与阅读渲染、宿主
// 解析共用同一形态学）；代码上下文（围栏/缩进/行内代码）与 frontmatter
// 内不装饰（语法树 + fm 边界判定，与 #8 的源码降级边界一致）。
//
// 点击语义：已渲染的链接单击跳转；光标进入该链接范围后的普通单击仍由 CM6 编辑；
// Ctrl/Cmd+单击在两种形态下都跳转
// （原始 URI/target + 源区间），执行归宿主（URI 解析与白名单在宿主侧；
// 双链先于普通链接判定——两者语法不重叠）。
import { EditorSelection, EditorState, Facet, RangeSet, Text, type Extension, type Range } from '@codemirror/state'
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet } from '@codemirror/view'
import type { SyntaxNode, Tree } from '@lezer/common'
import { chainAt, visitRange, type SourceRange } from '../shared/markdownDoc'
import { inlineCompositionSelection, inlineSourceTouchesRange, liveDecorationsField, selectionTouchesRange, type InlineCompositionSelection } from './liveDecorations'
import { captureLivePointerPress, isCleanLivePointerClick, type LivePointerPress } from './liveDragScrollSelection'
import { hitIntersectsRange, hitRangesOf, hitRevealField, type HitRange } from './hitReveal'
import { applyPercentWidthOnImageLoad, IMAGE_CLASS_NAMES, type ImageResourceManager } from './imageResource'
import { imageSizeAttrs, sameImageSize, splitAliasAndSize, type ImageSize } from '../shared/imageSize'
import { attachResizeHandleToLiveImage } from './imageResize'
import { sweepHtmlResourceBindings } from './htmlResourceMount'
import { buildImageChrome, GRAPHIC_CHROME_CLASS_NAMES, markImageFrameSized } from './graphicBlockChrome'
import { imagePopupOptsOfView, openImagePopup } from './imagePopup'
import {
  WIKILINK_CLASS_NAMES,
  embedAtCol,
  parseWikilinkInner,
  scanEmbedsInLine,
  scanWikilinksInLine,
  soleEmbedOfLine,
  wikilinkAtCol,
} from '../shared/wikilink'
import { refEmbedTargetIsImage } from '../shared/refContent'
import { looseLinkAtCol, scanLooseLinksInLine } from '../shared/looseLink'
import { applyObsidianDomAlias } from '../shared/obsidianAlias'
import type { LinkMenuHit } from '../shared/contextMenu'
import {
  LINK_ICON_CLASS,
  LINK_ICON_RENDERED_ATTR,
  classifyLinkIcon,
  linkIconSpecKey,
  type LinkIconSpec,
} from '../shared/linkIcon'
import { isHttpLinkHref } from '../shared/webLink'
import { mountLiveLinkIcon, type LinkIconRequestContext } from './linkIcons'

/** #10 链接稳定类名（图片类名复用 IMAGE_CLASS_NAMES.image） */
export const LINK_CLASS_NAMES = {
  /** 链接内容 span（Obsidian `.cm-link`） */
  link: 'vsidian-link',
} as const

/** Ctrl/Cmd 修饰键激活态类（挂 body；#217 验收反馈：按住 Ctrl/Cmd 悬停
 *  可跳转链接时加下划线与可点击光标——修饰键悬停的可发现性反馈，样式
 *  契约 content 域 mod-link-hover 条目同源；由 syncController 的
 *  keydown/keyup/blur 维护） */
export const LINK_MOD_CLASS = 'vsidian-mod-link'

/** 链接「干净单击」的位移阈值（px）：按下到抬起超过即视为拖选、不激活。正文
 *  链接的 mouseup 确认与块级 HTML 受保护渲染区的链接单击（liveHtml，#742）共用 */
export const LINK_CLICK_SLOP = 5

/** 按下到抬起是否仍在干净单击阈值内（同一份判定，两处链接点击共用） */
export function linkClickIsClean(
  press: { x: number; y: number }, at: { clientX: number; clientY: number },
): boolean {
  return Math.hypot(at.clientX - press.x, at.clientY - press.y) <= LINK_CLICK_SLOP
}

export { WIKILINK_CLASS_NAMES }

// #132 别名桥：链接/双链装饰类经别名表加工（vsidian 名 + Obsidian 原名同挂）
const linkMarkDeco = Decoration.mark({ class: applyObsidianDomAlias(LINK_CLASS_NAMES.link) })
const renderedLinkMarkDeco = Decoration.mark({
  class: applyObsidianDomAlias(LINK_CLASS_NAMES.link),
  attributes: { 'data-vsidian-rendered-link': 'true' },
})
const hideDeco = Decoration.replace({})

// ---- #11 双链装饰实例缓存（同 display 复用同一实例，RangeSet.eq 成立） ----

const wikilinkMarkDeco = Decoration.mark({ class: applyObsidianDomAlias(WIKILINK_CLASS_NAMES.wikilink) })

/** 链接前置图标 Live 装饰开关（link.icons 经 Compartment 热重配；link.webIcons
 *  由 linkIcons 运行时原地切图，无需触发 CM6 全量装饰重建）。 */
export interface LiveLinkIconConfig {
  icons: boolean
}
export const DEFAULT_LIVE_LINK_ICON_CONFIG: LiveLinkIconConfig = { icons: true }
export const liveLinkIconConfigFacet = Facet.define<LiveLinkIconConfig, LiveLinkIconConfig>({
  combine: (values) => values.at(-1) ?? DEFAULT_LIVE_LINK_ICON_CONFIG,
})
export function liveLinkIconConfigExtension(config: LiveLinkIconConfig): Extension {
  return liveLinkIconConfigFacet.of(config)
}
/** 装饰构建选项：未传/disabled 时维持特性前行为（纯函数向后兼容） */
export interface LinkIconDecorationOptions {
  enabled: boolean
}

/** 视图 → 链接图标请求上下文（createLinkInteractions 装配时登记；B 内部
 *  Live 与主正文各自会话）。widget 经 toDOM(view) 查得上下文。 */
const liveLinkIconContextByView = new WeakMap<EditorView, LinkIconRequestContext>()

/** 普通链接/宽松链接/自动链接的前置图标 widget：替换原本隐藏的首定界符
 *  （`[` / `<`），绝不携带 `.vsidian-link` 或 `data-vsidian-rendered-link`
 *  （既有链接选择器/点击测试仍各只命中一个内容 span）；以独立标记
 *  `data-vsidian-rendered-link-icon` 参与点击/悬停归约。 */
export class LiveLinkIconWidget extends WidgetType {
  constructor(readonly spec: Exclude<LinkIconSpec, { kind: 'none' }>) {
    super()
  }

  eq(other: LiveLinkIconWidget): boolean {
    return linkIconSpecKey(other.spec) === linkIconSpecKey(this.spec)
  }

  toDOM(view?: EditorView): HTMLElement {
    const icon = document.createElement('span')
    icon.className = LINK_ICON_CLASS
    icon.setAttribute(LINK_ICON_RENDERED_ATTR, 'true')
    icon.setAttribute('aria-hidden', 'true')
    mountLiveLinkIcon(icon, this.spec, view === undefined ? undefined : liveLinkIconContextByView.get(view))
    return icon
  }

  ignoreEvent(): boolean {
    return false // 交回 CM6：点击/右键与链接内容 span 同一管线
  }
}

const linkIconWidgetDecos = new Map<string, ReturnType<typeof Decoration.replace>>()

function linkIconWidgetDeco(spec: Exclude<LinkIconSpec, { kind: 'none' }>): ReturnType<typeof Decoration.replace> {
  const key = linkIconSpecKey(spec)
  const hit = lruGet(linkIconWidgetDecos, key)
  if (hit) {
    return hit
  }
  const deco = Decoration.replace({ widget: new LiveLinkIconWidget(spec) })
  linkIconWidgetDecos.set(key, deco)
  lruEvict(linkIconWidgetDecos, WIDGET_DECO_CACHE_LIMIT)
  return deco
}

/** 纯文本标签是否只含图片（宽松链接路径的纯图片链接判定；标准 Link/Image
 *  走语法树区间扣除，两路径同语义：纯图片链接不加前置图标）。 */
function isImageOnlyLabelText(label: string): boolean {
  if (!label.includes('![')) {
    return false
  }
  const stripped = label.replace(/!\[[^\]]*\]\([^)]*\)/g, '')
  return stripped.trim() === ''
}

/** widget 装饰缓存上限：键是用户内容（双链 display / 图片 src+alt），无上限
 *  会随大文档滚动无限累积——视口内同时可见的双链/图片远小于此，超限逐最旧 */
export const WIDGET_DECO_CACHE_LIMIT = 512

/** Map 的 LRU 化访问：命中即重插到迭代序末尾（Map 迭代序 = 插入序），
 *  超限逐迭代序最旧项 */
function lruGet<V>(cache: Map<string, V>, key: string): V | undefined {
  const hit = cache.get(key)
  if (hit !== undefined) {
    cache.delete(key)
    cache.set(key, hit)
  }
  return hit
}

function lruEvict<V>(cache: Map<string, V>, limit: number): void {
  while (cache.size > limit) {
    const oldest = cache.keys().next().value
    if (oldest === undefined) {
      break
    }
    cache.delete(oldest)
  }
}

const wikilinkWidgetDecos = new Map<string, ReturnType<typeof Decoration.replace>>()

export function wikilinkWidgetDeco(
  display: string,
  spec: LinkIconSpec = { kind: 'none' },
): ReturnType<typeof Decoration.replace> {
  const key = `${display}\u0000${linkIconSpecKey(spec)}`
  const hit = lruGet(wikilinkWidgetDecos, key)
  if (hit) {
    return hit
  }
  const deco = Decoration.replace({ widget: new LiveWikilinkWidget(display, spec) })
  wikilinkWidgetDecos.set(key, deco)
  lruEvict(wikilinkWidgetDecos, WIDGET_DECO_CACHE_LIMIT)
  return deco
}

/**
 * #11 live 双链 widget：光标在范围外时把 `[[…]]` 整体替换为显示文字（别名或
 * 链接名）。纯呈现（无加载/失败生命周期）；点击交互经编辑器级
 * 编辑器级 mousedown 的 posAtCoords 命中（替换区间仍有文档坐标）。
 * 链接前置图标：标题/路径内首位放 `.vsidian-link-icon`（只含 img/svg，
 * textContent 为空串——外层 span.textContent 仍精确等于显示文字）。
 */
export class LiveWikilinkWidget extends WidgetType {
  constructor(
    readonly displayText: string,
    readonly iconSpec: LinkIconSpec = { kind: 'none' },
  ) {
    super()
  }

  eq(other: LiveWikilinkWidget): boolean {
    return other.displayText === this.displayText &&
      linkIconSpecKey(other.iconSpec) === linkIconSpecKey(this.iconSpec)
  }

  toDOM(view?: EditorView): HTMLElement {
    const span = document.createElement('span')
    span.className = applyObsidianDomAlias(WIKILINK_CLASS_NAMES.wikilink)
    span.dataset['vsidianRenderedWikilink'] = 'true'
    span.textContent = this.displayText
    if (this.iconSpec.kind !== 'none') {
      const icon = document.createElement('span')
      icon.className = LINK_ICON_CLASS
      icon.setAttribute('aria-hidden', 'true')
      mountLiveLinkIcon(icon, this.iconSpec, view === undefined ? undefined : liveLinkIconContextByView.get(view))
      span.insertBefore(icon, span.firstChild)
    }
    return span
  }

  ignoreEvent(): boolean {
    return false // 交给 CM6：渲染态单击跳转，其他事件仍可用于编辑
  }
}

/** 行扫描类内联装饰（双链 / #152 宽松链接）排除的代码上下文（lezer 节点
 *  名）：围栏/缩进代码与行内代码内按源码呈现 */
const INLINE_SCAN_CODE_CONTEXTS = new Set([
  'FencedCode',
  'CodeBlock',
  'CodeText',
  'CodeMark',
  'CodeInfo',
  'InlineCode',
])

/** occurrence 起点是否处于代码上下文或 frontmatter 内（源码降级边界） */
function inlineScanSuppressed(tree: Tree, from: number, fm: SourceRange | null): boolean {
  if (fm && from < fm.end) {
    return true
  }
  for (const node of chainAt(tree, from)) {
    if (INLINE_SCAN_CODE_CONTEXTS.has(node.name)) {
      return true
    }
  }
  return false
}

/** 无管理器形态（纯构建直驱）的缓存键（模块级常量对象） */
const NO_MANAGER = {}

/** live 图片 widget 装饰缓存：按管理器实例隔离（同 src/alt/形态 复用同一
 *  实例，RangeSet.eq 成立；不同管理器/会话不得共享 widget 实例） */
const imageWidgetDecos = new WeakMap<object, Map<string, ReturnType<typeof Decoration.replace>>>()

export function imageWidgetDeco(
  src: string,
  alt: string,
  images: ImageResourceManager | undefined,
  block = false,
  chrome = false,
  size: ImageSize | null = null,
  range?: { from: number; to: number },
) {
  const holder: object = images ?? NO_MANAGER
  let cache = imageWidgetDecos.get(holder)
  if (!cache) {
    cache = new Map()
    imageWidgetDecos.set(holder, cache)
  }
  // 尺寸必须入键（#635）：后缀改动后 alt 可能不变（如 `|100`→`|200`），
  // 不入键会复用旧 widget 导致尺寸不更新。区间同理——同 src 同 alt 但
  // 位置不同不能复用（#636 拖动写回按 widget 上的区间定位）。
  const sizeKey = size === null ? '' : `${size.unit}:${size.width}x${size.height ?? ''}`
  const rangeKey = range === undefined ? '' : `${range.from}-${range.to}`
  const key = `${src}\u0000${alt}\u0000${sizeKey}\u0000${rangeKey}\u0000${block ? '1' : '0'}\u0000${chrome ? '1' : '0'}`
  const hit = lruGet(cache, key)
  if (hit) {
    return hit
  }
  const deco = Decoration.replace({
    widget: new LiveImageWidget(src, alt, images, block, chrome, size, range),
  })
  cache.set(key, deco)
  lruEvict(cache, WIDGET_DECO_CACHE_LIMIT)
  return deco
}

/** #336：live 编辑器视图 → 其图片资源管理器的登记表（createLinkInteractions
 *  装配时登记）。StateField 构建的嵌入装饰拿不到视图实例——图片嵌入
 *  widget（liveEmbed 分流）在 toDOM(view) 经此解析所属编辑器的管理器：
 *  根正文 = 面板管理器（A 身份解析）、嵌入内部 Live = B 实例管理器（B
 *  会话出站）——「B 中图片按 B 解析」随视图身份自动成立 */
const liveImagesByView = new WeakMap<EditorView, ImageResourceManager>()

/** 视图所属的图片资源管理器（未装配 createLinkInteractions 的裸视图无） */
export function liveImagesOfView(view: EditorView): ImageResourceManager | undefined {
  return liveImagesByView.get(view)
}

/** #636 拖动手柄的接线端口（按视图登记，装配点与 liveImagesByView 同源）：
 *  widget 的 toDOM 拿不到 syncController 私有字段，经此惰性取所属视图的
 *  轻提示通道与容器宽度。缺省时手柄仍可装但无 toast、最大宽不钳制。 */
export interface LiveImageResizePort {
  toast?(text: string, severity: 'neutral' | 'warning' | 'error', key?: string): void
  /** 正文列内容宽（拖动最大宽钳制基准） */
  containerWidth?(): number
}

const liveResizePortsByView = new WeakMap<EditorView, LiveImageResizePort>()

/** 登记视图的拖动端口（createLinkInteractions 装配时调用） */
export function setLiveImageResizePort(view: EditorView, port: LiveImageResizePort): void {
  liveResizePortsByView.set(view, port)
}

/** 视图所属的拖动端口（未装配时无） */
export function liveResizePortOfView(view: EditorView): LiveImageResizePort | undefined {
  return liveResizePortsByView.get(view)
}

/** live 图片 widget：占位（alt 文本）→ 经资源管理器装载 → 失败可重试。
 *  block = 独立成行形态（该行其余文本全空白）：容器取块级布局，为无固有
 *  尺寸的图源（viewBox-only 百分比宽 SVG）给出确定宽度基准。
 *  chrome = 挂同款 hover 按钮组（#212：edit + popup）并吞点击——图片本体
 *  不再触发光标落位/源码显形（误触源），编辑入口收敛到 edit 按钮；链接
 *  内嵌与表格网格内图片不挂（chrome=false 保持既有落位/跳转语义，规格
 *  明确排除）。按钮组 DOM 是 graphicBlockChrome 通用件（代码块同款），
 *  显现由 CSS 的 loaded 态兄弟选择器承担（错误/加载态无按钮）。
 *  #336：images 缺省 = 惰性解析（toDOM 时按所属视图查 liveImagesOfView
 *  ——StateField 装饰的图片嵌入 widget 用；与 `![](x)` 同一管理器同一管
 *  线，eq 不比较管理器身份——同一视图内管理器唯一） */
export class LiveImageWidget extends WidgetType {
  constructor(
    readonly src: string,
    readonly alt: string,
    readonly images?: ImageResourceManager,
    readonly block = false,
    readonly chrome = false,
    /** #635 显示尺寸（源文尾缀语义）；null = 按固有尺寸 */
    readonly size: ImageSize | null = null,
    /** #636 源文区间（拖动写回定位依据）；缺省表示不提供（不挂手柄） */
    readonly range?: { from: number; to: number },
  ) {
    super()
  }

  eq(other: LiveImageWidget): boolean {
    return (
      other.src === this.src &&
      other.alt === this.alt &&
      other.block === this.block &&
      other.chrome === this.chrome &&
      sameImageSize(other.size, this.size) &&
      other.range?.from === this.range?.from &&
      other.range?.to === this.range?.to
    )
  }

  toDOM(view?: EditorView): HTMLElement {
    const span = document.createElement('span')
    // chrome 形态槽位兼任按钮组定位宿主（vsidian-graphic-frame 的
    // position:relative + inline-block 行内形态覆盖规则），按钮组为 img 的
    // 后置兄弟——与 mermaid 渲染容器/chrome 的兄弟结构同构，CSS 兄弟选择
    // 器（loaded 态显现、hover 显隐）两侧共用
    span.className = this.chrome
      ? `${IMAGE_CLASS_NAMES.image} ${GRAPHIC_CHROME_CLASS_NAMES.frame}`
      : IMAGE_CLASS_NAMES.image
    if (this.block) {
      span.classList.add(IMAGE_CLASS_NAMES.block)
    }
    span.dataset['vsidianImgState'] = 'loading'
    span.classList.add(IMAGE_CLASS_NAMES.state('loading'))
    span.setAttribute('data-tooltip', this.alt)
    // #636 源文区间（拖动手柄据此定位并写回尺寸尾缀；缺省不写——无区间的
    // 槽位不挂手柄，属安全降级而非缺陷）
    if (this.range !== undefined) {
      span.dataset['vsidianSrcFrom'] = String(this.range.from)
      span.dataset['vsidianSrcTo'] = String(this.range.to)
    }

    span.textContent = this.alt
    const images = this.images ?? (view !== undefined ? liveImagesOfView(view) : undefined)
    images?.attach(span, this.src, (slot, src) => {
      slot.textContent = ''
      const image = document.createElement('img')
      image.alt = this.alt
      image.src = src
      // 禁原生拖拽（与阅读侧 attach 通道同源决策）：ghost 缩略图 + 复制
      // 徽标语义错乱，且吞交互输入流
      image.draggable = false
      // #635 尺寸属性必须写在 render 回调内：invalidateAll 会重走本回调，
      // 写在外层会随重取丢失。像素走属性（加载前即可预留空间），百分比
      // 走内联 style 占位（HTML width 属性不接受百分比）+ loaded 后按固有
      // 宽折算 px（CSS % 基准是包含块，非规格 §3.1 的固有宽——放大域会被
      // max-width:100% 钳制；折算接线随回调重挂，与尺寸属性同位）
      if (this.size !== null) {
        const sizeAttrs = imageSizeAttrs(this.size)
        if (sizeAttrs.width !== null) {
          image.setAttribute('width', sizeAttrs.width)
        }
        if (sizeAttrs.height !== null) {
          image.setAttribute('height', sizeAttrs.height)
        }
        if (sizeAttrs.styleWidth !== null) {
          image.style.width = sizeAttrs.styleWidth
          applyPercentWidthOnImageLoad(image, sizeAttrs.percentWidth!)
        }
      }
      slot.appendChild(image)
      if (this.chrome) {
        slot.appendChild(
          buildImageChrome(slot, {
            // 编辑源码（同代码块 edit 语义）：光标落图片源码起点 →
            // selectionTouchesRange 命中 → widget 退场显源文
            onEdit: () => {
              const view = EditorView.findFromDOM(span)
              if (view) {
                view.dispatch({ selection: { anchor: view.posAtDOM(span) } })
              }
            },
            onPopup: () => {
              // P2-11：弹窗按本 widget 所属编辑器的实例资源身份打开（嵌入
              // 内部 Live 的图片归 B——装载/刷新/导出均 B 身份）；视图已脱挂
              // 或主正文编辑器（无注册）回落全局上下文
              const owner = EditorView.findFromDOM(span)
              openImagePopup(this.src, this.alt, owner ? imagePopupOptsOfView(owner) : undefined)
            },
          }),
        )
      }
      // 贴图收缩标记：仅独行块级 chrome 形态挂载（行内混排/表格/内嵌
      // 无按钮贴图诉求，不挂类留语义噪音）；render 每次执行处挂，重取
      // 重建时随新 load 重算
      if (this.block && this.chrome) {
        markImageFrameSized(slot, image)
      }
      // #636 拖动手柄：沿 chrome 的排除矩阵（链接内嵌与表格网格内已由
      // chrome=false 表达，规格 §5.1）——那里点击语义归链接跳转与单元格
      // 编辑，拖动会与之冲突。手柄挂在 span 上、装配标记挂在 img 上：本
      // render 回调每次 `slot.textContent = ''` 换新 img 后重调装配，旧
      // 标记随旧 img 消亡（vsidianPR641-001），重装恰好一份且新手柄操作
      // 新 img。源文读写与写回由 imageResize 的默认路径承担（经所属视图
      // 的 updateListener 汇总为单笔 edit.request，宿主撤销一步）。
      // toast 端口在**拖动开始时**才解析：toDOM 期 span 尚未插入文档，
      // findFromDOM 取不到视图（toodom 的 view 参数在 render 回调的闭包里
      // 也不代表已挂载）。此时延迟到真实交互，span 必在树内。
      if (this.chrome) {
        attachResizeHandleToLiveImage(span, {
          toast: {
            show: (text, severity, key) => {
              const owner = EditorView.findFromDOM(span)
              if (owner) {
                liveResizePortOfView(owner)?.toast?.(text, severity ?? 'neutral', key)
              }
            },
          },
          containerWidth: () => {
            const owner = EditorView.findFromDOM(span)
            return owner ? (liveResizePortOfView(owner)?.containerWidth?.() ?? Number.POSITIVE_INFINITY)
              : Number.POSITIVE_INFINITY
          },
        })
      }
      return image
    }, { markdown: true })
    return span
  }

  /** 图片错误态重试由管理器处理（原生 DOM 监听不受 CM6 事件管线影响）；
   *  chrome 形态吞掉其余事件——点击不触发光标落位/源码显形（#212 防误触），
   *  编辑入口迁移到 edit 按钮；非 chrome 形态（链接内嵌/表格网格内）交还
   *  编辑器（既有落位与 Ctrl+点击跳转语义，规格明确排除不改） */
  ignoreEvent(): boolean {
    return this.chrome
  }
}

/** #636 按原形态把新 inner 重新包裹回源文——由 imageResize 模块的
 *  commitLiveFrameSize 统一承担（形态识别与包裹还原是同一件事，不在此
 *  复制第二份）。 */

/** 名为 name 的直接子节点 */
function childNamed(node: SyntaxNode, name: string): SyntaxNode | null {
  for (let c = node.firstChild; c; c = c.nextSibling) {
    if (c.name === name) {
      return c
    }
  }
  return null
}

/** 祖先链上是否有名为 name 的节点（#212 图片 chrome 排除判定：
 *  Link 内嵌 / Table 网格内不挂按钮组不吞点击，规格明确排除） */
function hasAncestorNamed(node: SyntaxNode, name: string): boolean {
  for (let p = node.parent; p; p = p.parent) {
    if (p.name === name) {
      return true
    }
  }
  return false
}

/** [from,to) 是否整体落在语法树的 Table 节点内（#212 宽松路径的表格
 *  判定——行扫描无节点可查祖先，改按区间包含查询；Table 不可嵌套，
 *  命中即唯一） */
function insideTableRange(tree: Tree, from: number, to: number): boolean {
  let hit = false
  tree.iterate({
    from,
    to,
    enter: (node) => {
      if (node.name === 'Table' && node.from <= from && node.to >= to) {
        hit = true
        return false
      }
      return true
    },
  })
  return hit
}

/** LinkMark 子节点序列（升序） */
function linkMarks(node: SyntaxNode): SyntaxNode[] {
  const out: SyntaxNode[] = []
  for (let c = node.firstChild; c; c = c.nextSibling) {
    if (c.name === 'LinkMark') {
      out.push(c)
    }
  }
  return out
}

/** 内联形态（`[t](url)` / `![a](src)`）：闭括号后随 '(' 开标记。
 *  引用形态（`[t][ref]`，后随 LinkLabel）本票不装饰（源码降级） */
function isInlineForm(node: SyntaxNode, doc: Text): boolean {
  const marks = linkMarks(node)
  const closer = marks[1]
  if (!closer) {
    return false
  }
  const next = closer.nextSibling
  if (!next || next.name !== 'LinkMark') {
    return false
  }
  return doc.sliceString(next.from, next.to).startsWith('(')
}

/** URL 子节点的目标文本（剥 <> 包裹形态） */
function linkHrefOf(doc: Text, node: SyntaxNode): string | null {
  const url = childNamed(node, 'URL')
  if (!url) {
    return null
  }
  let href = doc.sliceString(url.from, url.to)
  if (href.startsWith('<') && href.endsWith('>') && href.length >= 2) {
    href = href.slice(1, -1)
  }
  return href || null
}

/** 图片出现（[from, to)）所在行其余文本是否全为空白：独立成行判定——
 *  整行仅含一张图片时 live widget 槽位取块级布局（vsidian-image-block），
 *  为无固有尺寸图源给出确定宽度基准；列表前缀、混排文字、同行多图均
 *  不满足（保持行内形态） */
function soloImageLine(doc: Text, from: number, to: number): boolean {
  const line = doc.lineAt(from)
  const before = line.text.slice(0, from - line.from)
  const after = line.text.slice(to - line.from)
  return !/\S/.test(before) && !/\S/.test(after)
}

/** 区间裁剪：[from, to) 减去 cuts（互不重叠、已排序） */
function subtractIntervals(
  from: number,
  to: number,
  cuts: Array<{ from: number; to: number }>,
): Array<{ from: number; to: number }> {
  const out: Array<{ from: number; to: number }> = []
  let at = from
  for (const cut of cuts) {
    if (cut.to <= at || cut.from >= to) {
      continue
    }
    if (cut.from > at) {
      out.push({ from: at, to: cut.from })
    }
    at = Math.max(at, cut.to)
  }
  if (at < to) {
    out.push({ from: at, to })
  }
  return out
}

/**
 * 构建视口内链接/图片间接装饰（原始区间表；#11 起与双链装饰合并为同一
 * ViewPlugin 的输出）。纯数据输入，可单测直驱。
 * visitRange 相交访问可能重复命中跨区间边界的节点——以节点 from 去重。
 */
export function buildLinkImageDecorationRanges(
  doc: Text,
  tree: Tree,
  selection: EditorSelection,
  visibleRanges: ReadonlyArray<{ from: number; to: number }>,
  images?: ImageResourceManager,
  hits: readonly HitRange[] = [],
  compositionSelection?: InlineCompositionSelection | null,
  linkIcons?: LinkIconDecorationOptions,
): Array<Range<Decoration>> {
  const out: Array<Range<Decoration>> = []
  const iconEnabled = linkIcons?.enabled === true
  const seen = new Set<SyntaxNode>()
  const imageRangesByRange: Array<Array<{ from: number; to: number }>> = []
  for (const range of visibleRanges) {
    const imageRanges: Array<{ from: number; to: number }> = []
    imageRangesByRange.push(imageRanges)
    visitRange(tree, range.from, range.to, (node) => {
      if (node.name === 'Image' && isInlineForm(node, doc)) {
        imageRanges.push({ from: node.from, to: node.to })
      }
    })
    imageRanges.sort((a, b) => a.from - b.from)
  }
  for (let i = 0; i < visibleRanges.length; i++) {
    const range = visibleRanges[i]!
    const imageRanges = imageRangesByRange[i]!
    visitRange(tree, range.from, range.to, (node) => {
      if (seen.has(node)) {
        return
      }
      switch (node.name) {
        case 'Autolink': {
          seen.add(node)
          const url = childNamed(node, 'URL')
          const active = inlineSourceTouchesRange(selection, node.from, node.to, compositionSelection)
          if (url && url.to > url.from) {
            out.push((active ? linkMarkDeco : renderedLinkMarkDeco).range(url.from, url.to))
          }
          if (!active) {
            const marks = linkMarks(node)
            const href = linkHrefOf(doc, node)
            // CommonMark Autolink 仅含 URI 或邮箱（`<a@b.com>` 无 mailto 前缀），
            // 绝非本地相对路径——仅 http(s) 自动链接生成前置图标。
            const spec = iconEnabled && href !== null && isHttpLinkHref(href)
              ? classifyLinkIcon(href)
              : { kind: 'none' as const }
            if (spec.kind !== 'none' && marks.length > 0) {
              // 首定界符 `<` 替换为图标 widget；其余定界符保持隐藏
              out.push(linkIconWidgetDeco(spec).range(marks[0]!.from, marks[0]!.to))
              for (const mark of marks.slice(1)) {
                out.push(hideDeco.range(mark.from, mark.to))
              }
            } else {
              for (const mark of marks) {
                out.push(hideDeco.range(mark.from, mark.to))
              }
            }
          }
          return
        }
        case 'Link': {
          if (!isInlineForm(node, doc)) {
            return // 引用式：源码降级
          }
          seen.add(node)
          const marks = linkMarks(node)
          const opener = marks[0]
          const closer = marks[1]
          if (!opener || !closer || closer.from <= opener.to) {
            return
          }
          const active = inlineSourceTouchesRange(selection, node.from, node.to, compositionSelection)
          // 内容 span：扣除内部图片（其自身是替换装饰，mark 不得跨越）
          const innerCuts = imageRanges.filter((r) => r.from >= opener.to && r.to <= closer.from)
          for (const run of subtractIntervals(opener.to, closer.from, innerCuts)) {
            if (run.to > run.from) {
              out.push((active ? linkMarkDeco : renderedLinkMarkDeco).range(run.from, run.to))
            }
          }
          if (!active) {
            const href = linkHrefOf(doc, node)
            const imageOnly = innerCuts.length > 0 &&
              subtractIntervals(opener.to, closer.from, innerCuts)
                .every((run) => doc.sliceString(run.from, run.to).trim() === '')
            const spec = iconEnabled && href !== null
              ? classifyLinkIcon(href, { imageOnly })
              : { kind: 'none' as const }
            if (spec.kind !== 'none') {
              // 首定界符 `[` 替换为图标 widget（不挂 .vsidian-link / rendered-link）
              out.push(linkIconWidgetDeco(spec).range(opener.from, opener.to))
            } else {
              out.push(hideDeco.range(opener.from, opener.to))
            }
            // 尾部整体隐藏："]" + "(" + URL + 标题 + ")"（连续区间，mark/URL
            // 均在其中——对内联形态该区间不含正文）
            out.push(hideDeco.range(closer.from, node.to))
          }
          return
        }
        case 'Image': {
          if (!isInlineForm(node, doc)) {
            return // 引用式：源码降级
          }
          // #251 命中显形：独行图片的替换区间与活跃命中相交时回源码
          // （widget 上的命中 mark 画不出来）。行内混排图片刻意不参与
          // （票面覆盖清单钉住独行形态，不顺手放宽）
          if (selectionTouchesRange(selection, node.from, node.to) ||
              (soloImageLine(doc, node.from, node.to) &&
                hitIntersectsRange(hits, node.from, node.to))) {
            return // 光标进入该图片范围，显示源码供编辑
          }
          seen.add(node)
          const marks = linkMarks(node)
          const opener = marks[0]
          const closer = marks[1]
          const src = linkHrefOf(doc, node)
          if (!opener || !closer || src === null) {
            return
          }
          const alt = doc.sliceString(opener.to, closer.from)
          // #212 按钮组排除：链接内嵌图片（`[![a](i)](url)`，点击保留链接
          // 跳转语义）与表格网格内图片（点击落单元格源码）不挂 chrome、
          // 不吞点击（规格明确排除，行为现状钉住）
          const chrome = !hasAncestorNamed(node, 'Link') && !hasAncestorNamed(node, 'Table')
          // #635：直链形态的尺寸尾缀藏在标签原文里（markdown-it 无独立
          // 尺寸字段，Live 侧同口径从 alt 串剥离）
          const split = splitAliasAndSize(alt.split('|'))
          out.push(
            imageWidgetDeco(
              src,
              split.alias ?? '',
              images,
              soloImageLine(doc, node.from, node.to),
              chrome,
              split.size,
              { from: node.from, to: node.to },
            ).range(node.from, node.to),
          )
          return
        }
        default:
          return
      }
    })
  }
  return out
}

/** 构建视口内链接/图片间接装饰（#10 契约入口；区间表版之上的包装） */
export function buildLinkImageDecorations(
  doc: Text,
  tree: Tree,
  selection: EditorSelection,
  visibleRanges: ReadonlyArray<{ from: number; to: number }>,
  images?: ImageResourceManager,
  hits: readonly HitRange[] = [],
): DecorationSet {
  return RangeSet.of(
    buildLinkImageDecorationRanges(doc, tree, selection, visibleRanges, images, hits),
    true,
  )
}

/**
 * 构建视口内双链装饰区间（#11）：逐行扫描 shared/wikilink 的出现表——
 * - 光标在该双链范围外：`[[…]]` 整体替换为显示文字 widget
 * - 光标进入该双链范围：mark 标记整个出现（源码可编辑）
 * - 代码上下文（围栏/缩进/行内代码）与 frontmatter 内不装饰（源码降级）
 * 纯数据输入，可单测直驱。
 *
 * #217 验收反馈：嵌入 `![[…]]` 与双链并行消费同一扫描循环（scanEmbedsInLine
 * ——形态学镜像、命中互斥）。嵌入只发射 mark（链接高亮），且**接管行归
 * 接管方**：独占行嵌入在光标未及时由 liveEmbed 整行 replace 接管（此处
 * 零发射——mark 与整行 replace 重叠会同帧渲染出被替换的源文，浏览器
 * 实测；显形态（触及）时 liveEmbed 撤 replace、源文在场，此处发射 mark
 * 保有链接色）；混排/容器内嵌入 liveEmbed 永不接管，mark 常驻（源文
 * 常驻即有链接色）。
 */
export function buildWikilinkDecorationRanges(
  doc: Text,
  tree: Tree,
  selection: EditorSelection,
  visibleRanges: ReadonlyArray<{ from: number; to: number }>,
  fm: SourceRange | null,
  compositionSelection?: InlineCompositionSelection | null,
  linkIcons?: LinkIconDecorationOptions,
): Array<Range<Decoration>> {
  const out: Array<Range<Decoration>> = []
  const iconEnabled = linkIcons?.enabled === true
  const seenLines = new Set<number>()
  for (const range of visibleRanges) {
    let pos = range.from
    while (pos < range.to) {
      const line = doc.lineAt(pos)
      if (!seenLines.has(line.number)) {
        seenLines.add(line.number)
        for (const hit of scanWikilinksInLine(line.text, line.from)) {
          if (inlineScanSuppressed(tree, hit.from, fm)) {
            continue
          }
          const parsed = parseWikilinkInner(hit.inner)
          if (!parsed) {
            continue // 防御：扫描已过滤非法形态
          }
          const active = inlineSourceTouchesRange(selection, hit.from, hit.to, compositionSelection)
          const spec = iconEnabled && !active
            ? classifyLinkIcon(hit.inner, { wikilink: true })
            : { kind: 'none' as const }
          out.push(
            active
              ? wikilinkMarkDeco.range(hit.from, hit.to)
              : wikilinkWidgetDeco(parsed.display, spec).range(hit.from, hit.to),
          )
        }
        for (const hit of scanEmbedsInLine(line.text, line.from)) {
          if (inlineScanSuppressed(tree, hit.from, fm)) {
            continue
          }
          // #336（P3-04）图片嵌入是图片不是链接：不发射 wikilink mark
          // （源码形态无链接着色，与 `![](x)` 触及/源码形态一致；呈现由
          // 图片嵌入 widget 接管）
          if (refEmbedTargetIsImage(hit.inner)) {
            continue
          }
          // 独占行嵌入：仅光标/选区触及（显形态——liveEmbed 已撤整行
          // replace、源文在场）时发射 mark；未及时该行由 liveEmbed 的
          // replace 接管，零发射避免重叠渲染冲突。混排行永不接管，常驻
          const sole = soleEmbedOfLine(line.text) !== null
          if (sole && !selectionTouchesRange(selection, hit.from, hit.to)) {
            continue
          }
          out.push(wikilinkMarkDeco.range(hit.from, hit.to))
        }
      }
      if (line.to >= range.to) {
        break
      }
      pos = line.to + 1
    }
  }
  return out
}

/** 树上查找 pos 处链接的目标 href；非链接位置返回 null */
function hrefAtPos(doc: Text, tree: Tree, pos: number): { href: string; from: number; to: number } | null {
  const chain = chainAt(tree, pos)
  const node = chain.find((n) => n.name === 'Link' || n.name === 'Autolink')
  if (!node) {
    return null
  }
  const href = linkHrefOf(doc, node)
  if (href === null) {
    return null
  }
  return { href, from: node.from, to: node.to }
}

/**
 * 构建视口内宽松内联链接/图片装饰区间（#152）：逐行扫描 shared/looseLink
 * 的出现表——lezer 对含空格目标只产 `[文字]` 残节点（树驱动路径不可用），
 * 行扫描与阅读渲染共用同一形态学（双链装饰同机制）。呈现语义与树驱动
 * 路径一致：光标在范围外链接标签为 rendered mark + 首尾隐藏、图片整块
 * 替换 widget；光标进入显源码。代码上下文与 frontmatter 内不装饰。
 * 纯数据输入，可单测直驱。
 */
export function buildLooseLinkDecorationRanges(
  doc: Text,
  tree: Tree,
  selection: EditorSelection,
  visibleRanges: ReadonlyArray<{ from: number; to: number }>,
  fm: SourceRange | null,
  images?: ImageResourceManager,
  hits: readonly HitRange[] = [],
  compositionSelection?: InlineCompositionSelection | null,
  linkIcons?: LinkIconDecorationOptions,
): Array<Range<Decoration>> {
  const out: Array<Range<Decoration>> = []
  const iconEnabled = linkIcons?.enabled === true
  const seenLines = new Set<number>()
  for (const range of visibleRanges) {
    let pos = range.from
    while (pos < range.to) {
      const line = doc.lineAt(pos)
      if (!seenLines.has(line.number)) {
        seenLines.add(line.number)
        for (const hit of scanLooseLinksInLine(line.text, line.from)) {
          if (inlineScanSuppressed(tree, hit.from, fm)) {
            continue
          }
          if (hit.image) {
            // #251 命中显形：独行图片命中相交回源（与树驱动路径同口径）
            if (selectionTouchesRange(selection, hit.from, hit.to) ||
                (soloImageLine(doc, hit.from, hit.to) &&
                  hitIntersectsRange(hits, hit.from, hit.to))) {
              continue // 光标进入该图片范围，显示源码供编辑
            }
            const alt = doc.sliceString(hit.labelFrom, hit.labelTo)
            // #212 宽松图片同机制：表格网格内不挂 chrome 不吞点击（宽松
            // 形态学守卫标签不含 []，不会出现在链接内）
            const looseSplit = splitAliasAndSize(alt.split('|'))
            out.push(
              imageWidgetDeco(
                hit.dest,
                looseSplit.alias ?? '',
                images,
                soloImageLine(doc, hit.from, hit.to),
                !insideTableRange(tree, hit.from, hit.to),
                looseSplit.size,
                { from: hit.from, to: hit.to },
              ).range(hit.from, hit.to),
            )
            continue
          }
          const active = inlineSourceTouchesRange(selection, hit.from, hit.to, compositionSelection)
          out.push(
            (active ? linkMarkDeco : renderedLinkMarkDeco).range(hit.labelFrom, hit.labelTo),
          )
          if (!active) {
            // 首尾整体隐藏：`[` 与 `](目标)`（连续区间；标签内无嵌套图片——
            // 形态学守卫标签不含 []，嵌套图片即独立出现）
            const spec = iconEnabled
              ? classifyLinkIcon(hit.dest, {
                  imageOnly: isImageOnlyLabelText(doc.sliceString(hit.labelFrom, hit.labelTo)),
                })
              : { kind: 'none' as const }
            if (spec.kind !== 'none') {
              out.push(linkIconWidgetDeco(spec).range(hit.from, hit.labelFrom))
            } else {
              out.push(hideDeco.range(hit.from, hit.labelFrom))
            }
            out.push(hideDeco.range(hit.labelTo, hit.to))
          }
        }
      }
      if (line.to >= range.to) {
        break
      }
      pos = line.to + 1
    }
  }
  return out
}

/** 激活指定源位置的链接：命中即上报意图并返回 true */
export function activateLinkAtPos(
  view: EditorView,
  pos: number,
  postActivate: (href: string, srcStart: number, srcEnd: number) => void,
): boolean {
  const state = view.state
  const field = state.field(liveDecorationsField, false)
  if (!field) {
    return false
  }
  const hit = hrefAtPos(state.doc, field.tree, Math.max(0, Math.min(pos, state.doc.length)))
  if (!hit) {
    return false
  }
  postActivate(hit.href, hit.from, hit.to)
  return true
}

/** 激活指定源位置的宽松链接（#152）：命中即上报意图（字面目标原文，含
 *  空格——宿主 trim/容错解码）并返回 true。图片形态不是跳转目标（错误
 *  态重试由资源管理器处理）。替换区间仍有文档坐标，命中判定与源码态一致。 */
export function activateLooseLinkAtPos(
  view: EditorView,
  pos: number,
  postActivate: (href: string, srcStart: number, srcEnd: number) => void,
): boolean {
  const state = view.state
  const field = state.field(liveDecorationsField, false)
  if (!field) {
    return false
  }
  const clamped = Math.max(0, Math.min(pos, state.doc.length))
  const line = state.doc.lineAt(clamped)
  const hit = looseLinkAtCol(line.text, clamped - line.from)
  if (!hit || hit.image) {
    return false
  }
  const from = line.from + hit.from
  const to = line.from + hit.to
  if (inlineScanSuppressed(field.tree, from, field.fm)) {
    return false
  }
  postActivate(hit.dest, from, to)
  return true
}

/** 激活指定源位置的双链：命中即上报意图（原始 target：`|` 之前原文）并
 *  返回 true。替换区间（光标在范围外时的 widget）仍有文档坐标，命中判定与源码态
 *  一致。#11。不含嵌入（`![[…]]` 走 activateEmbedAtPos——悬停预览判定族
 *  复用本函数且嵌入保持「常驻卡片不弹浮层」守卫，两语义分层）。 */
export function activateWikilinkAtPos(
  view: EditorView,
  pos: number,
  postActivate: (target: string, srcStart: number, srcEnd: number) => void,
): boolean {
  const state = view.state
  const field = state.field(liveDecorationsField, false)
  if (!field) {
    return false
  }
  const clamped = Math.max(0, Math.min(pos, state.doc.length))
  const line = state.doc.lineAt(clamped)
  const hit = wikilinkAtCol(line.text, clamped - line.from)
  if (!hit) {
    return false
  }
  // wikilinkAtCol 产出的是行内相对坐标：换算回全文绝对 offset（抑制检查与
  // 上报区间都以全文坐标为契约）
  const from = line.from + hit.from
  const to = line.from + hit.to
  if (parseWikilinkInner(hit.inner) === null || inlineScanSuppressed(field.tree, from, field.fm)) {
    return false
  }
  const pipeAt = hit.inner.indexOf('|')
  const target = pipeAt >= 0 ? hit.inner.slice(0, pipeAt) : hit.inner
  postActivate(target, from, to)
  return true
}

/** 激活指定源位置的嵌入（#217 验收反馈：嵌入源码恢复 Ctrl+点击跳转
 *  语义——与卡片右上角 open 入口同款 wikilink.activate 消息；与
 *  activateWikilinkAtPos 分层：悬停预览判定族只消费双链版，嵌入保持
 *  「常驻卡片不弹浮层」守卫，本函数仅由跳转事件路径串联）。命中上报
 *  原始 target（`|` 之前原文）与完整 `![[…]]` 区间并返回 true。 */
export function activateEmbedAtPos(
  view: EditorView,
  pos: number,
  postActivate: (target: string, srcStart: number, srcEnd: number) => void,
): boolean {
  const state = view.state
  const field = state.field(liveDecorationsField, false)
  if (!field) {
    return false
  }
  const clamped = Math.max(0, Math.min(pos, state.doc.length))
  const line = state.doc.lineAt(clamped)
  const hit = embedAtCol(line.text, clamped - line.from)
  if (!hit) {
    return false
  }
  const from = line.from + hit.from
  const to = line.from + hit.to
  if (inlineScanSuppressed(field.tree, from, field.fm)) {
    return false
  }
  const pipeAt = hit.inner.indexOf('|')
  const target = pipeAt >= 0 ? hit.inner.slice(0, pipeAt) : hit.inner
  postActivate(target, from, to)
  return true
}

/** 树驱动链接（Link/Autolink）的族类与显示文字提取（#436 菜单快照的
 *  补充数据面）：kind 按 pos 处解析树节点名判普通链接/autolink；display
 *  普通链接 = 首二 LinkMark 之间的链接文字，autolink = URL 本身（与
 *  href 同值）。非链接位置返回 null */
function mdLinkFacetsAt(state: EditorState, pos: number): { kind: 'link' | 'autolink'; display: string } | null {
  const field = state.field(liveDecorationsField, false)
  if (!field) {
    return null
  }
  const node = chainAt(field.tree, pos).find((n) => n.name === 'Link' || n.name === 'Autolink')
  if (!node) {
    return null
  }
  if (node.name === 'Autolink') {
    const url = childNamed(node, 'URL')
    if (!url) {
      return null
    }
    return { kind: 'autolink', display: linkHrefOf(state.doc, node) ?? '' }
  }
  const marks = linkMarks(node)
  const opener = marks[0]
  const closer = marks[1]
  if (!opener || !closer || closer.from <= opener.to) {
    return null
  }
  return { kind: 'link', display: state.doc.sliceString(opener.to, closer.from) }
}

/**
 * 菜单快照的链接命中查询（#436）：判定内核与次序完全复用 Ctrl+单击
 * activate 族（双链 → 树驱动 → 宽松；嵌入经双链扫描守卫排除；代码上下文
 * 与头区抑制检查在 activate 族内），本函数零副作用——收集回调形态取值，
 * activate 跳转行为零改动。target 与 activate 上报同口径（双链 `|` 之前
 * 原文未 trim / href 原样）；display 按渲染口径补算（双链别名优先 /
 * 普通链接链接文字 / autolink URL / 宽松文字段）。
 */
export function menuLinkHitAtPos(view: EditorView, pos: number): LinkMenuHit | null {
  let hit: LinkMenuHit | null = null
  activateWikilinkAtPos(view, pos, (target, from, to) => {
    const inner = view.state.doc.sliceString(from + 2, to - 2)
    hit = {
      kind: 'wikilink',
      target,
      display: parseWikilinkInner(inner)?.display ?? target,
      range: { from, to },
    }
  })
  if (hit) {
    return hit
  }
  activateLinkAtPos(view, pos, (href, from, to) => {
    const facets = mdLinkFacetsAt(view.state, from)
    hit = {
      kind: facets?.kind ?? 'link',
      target: href,
      display: facets?.display ?? href,
      range: { from, to },
    }
  })
  if (hit) {
    return hit
  }
  activateLooseLinkAtPos(view, pos, (dest, from, to) => {
    const line = view.state.doc.lineAt(from)
    const loose = looseLinkAtCol(line.text, from - line.from)
    hit = {
      kind: 'loose',
      target: dest,
      display: loose
        ? view.state.doc.sliceString(line.from + loose.labelFrom, line.from + loose.labelTo)
        : dest,
      range: { from, to },
    }
  })
  return hit
}

/** 将落在渲染态链接前置图标上的指针目标归约到该链接内部的文档坐标：
 *  图标 widget 替换首定界符 `[from, from + 1]`，点其左半时 `posAtCoords`
 *  返回 `from`——当紧邻前驱行内节点（如 `**粗**[a](b.md)`）时 `chainAt`
 *  会落入前驱节点。优先取同链接紧随 `.vsidian-link` 的首坐标，兜底
 *  `posAtDOM(icon, 0) + 1`，使单击、Ctrl/Cmd+单击与右键菜单一致命中本链接。 */
export function liveLinkIconDocPos(view: EditorView, target: EventTarget | null): number | null {
  const icon = target instanceof Element
    ? target.closest(`[${LINK_ICON_RENDERED_ATTR}="true"]`)
    : null
  if (!(icon instanceof HTMLElement) || !view.contentDOM.contains(icon)) {
    return null
  }
  let next = icon.nextElementSibling
  while (next !== null && !next.matches(`.${LINK_CLASS_NAMES.link}`) &&
    !next.matches(`[${LINK_ICON_RENDERED_ATTR}="true"]`)) {
    next = next.nextElementSibling
  }
  if (next instanceof HTMLElement && next.matches(`.${LINK_CLASS_NAMES.link}`)) {
    return view.posAtDOM(next, 0)
  }
  return Math.min(view.posAtDOM(icon, 0) + 1, view.state.doc.length)
}

/** Ctrl/Cmd+mousedown 直接激活；普通单击在 mouseup 才确认，以免拖选时跳转。
 *  #11：双链先于普通链接判定（两者语法不重叠，先后仅是判定次序）；
 *  #152：树驱动链接之后是宽松链接（行扫描判定，语法不重叠） */
export function makeLinkMouseDownHandler(
  postActivate: (href: string, srcStart: number, srcEnd: number) => void,
  postActivateWikilink?: (target: string, srcStart: number, srcEnd: number) => void,
): (event: MouseEvent, view: EditorView) => boolean {
  return (event, view) => {
    if (event.button !== 0 || !(event.ctrlKey || event.metaKey)) return false
    // 6.43 API 面：posAtCoords 直接返回 number | null；图标点击先归约到链接内部坐标
    const pos = liveLinkIconDocPos(view, event.target) ?? view.posAtCoords({ x: event.clientX, y: event.clientY })
    if (pos === null) {
      return false
    }
    if (postActivateWikilink &&
        (activateWikilinkAtPos(view, pos, postActivateWikilink) ||
          activateEmbedAtPos(view, pos, postActivateWikilink))) {
      event.preventDefault()
      return true
    }
    if (activateLinkAtPos(view, pos, postActivate) || activateLooseLinkAtPos(view, pos, postActivate)) {
      event.preventDefault()
      return true
    }
    return false
  }
}

/** live 链接/图片/双链扩展装配：视口间接装饰 + 图片资源管理器 + 点击 */
export function createLinkInteractions(opts: {
  postActivate: (href: string, srcStart: number, srcEnd: number) => void
  images: ImageResourceManager
  /** #11 双链激活回调（缺省不启用双链点击判定） */
  postActivateWikilink?: (target: string, srcStart: number, srcEnd: number) => void
  /** #636 拖动手柄的轻提示通道（缺省无 Shift 提示，手柄其余功能不受影响） */
  toast?: (text: string, severity: 'neutral' | 'warning' | 'error', key?: string) => void
  /** 链接前置图标请求上下文（主正文/嵌入内部 Live 各自会话；缺省图标不请求宿主） */
  linkIconContext?: () => LinkIconRequestContext | undefined
}): Extension {
  const onMouseDown = makeLinkMouseDownHandler(opts.postActivate, opts.postActivateWikilink)
  let pendingClick: ({ target: 'wikilink' | 'link'; pos: number } & LivePointerPress) | null = null
  return ViewPlugin.fromClass(
    class {
      decorations: DecorationSet
      constructor(view: EditorView) {
        // #336：视图 → 图片管理器登记（图片嵌入 widget 的惰性解析来源）
        liveImagesByView.set(view, opts.images)
        if (opts.linkIconContext !== undefined) {
          const context = opts.linkIconContext()
          if (context !== undefined) {
            liveLinkIconContextByView.set(view, context)
          }
        }
        // #636：拖动端口登记（Shift 提示 + 拖动最大宽的正文列宽基准）
        setLiveImageResizePort(view, {
          ...(opts.toast ? { toast: opts.toast } : {}),
          containerWidth: () => {
            const content = view.contentDOM
            const style = getComputedStyle(content)
            return content.clientWidth
              - Number.parseFloat(style.paddingLeft || '0')
              - Number.parseFloat(style.paddingRight || '0')
          },
        })
        this.decorations = this.build(view)
      }
      destroy(): void {
        // WeakMap 无需显式解绑（视图销毁即键不可达）；保持空实现占位
      }
      update(update: import('@codemirror/view').ViewUpdate) {
        if (update.docChanged || update.selectionSet || update.viewportChanged ||
            update.startState.field(inlineCompositionSelection, false) !== update.state.field(inlineCompositionSelection, false) ||
            update.startState.field(hitRevealField, false) !== update.state.field(hitRevealField, false) ||
            update.startState.facet(liveLinkIconConfigFacet) !== update.state.facet(liveLinkIconConfigFacet)) {
          this.decorations = this.build(update.view)
        }
        // 视口外移除的 widget 无销毁回调：以 isConnected 兜底释放图片槽位
        opts.images.sweep()
        // #570（T05）：HTML widget 内容的属性资源订阅同款兜底（widget
        // DOM 离场退订——迟到结果不回写已移除的元素）
        sweepHtmlResourceBindings()
      }
      private build(view: EditorView): DecorationSet {
        const field = view.state.field(liveDecorationsField, false)
        if (!field) {
          return RangeSet.empty
        }
        const hits = hitRangesOf(view.state)
        const compositionSelection = view.state.field(inlineCompositionSelection)
        const linkIconConfig = view.state.facet(liveLinkIconConfigFacet)
        const iconOptions: LinkIconDecorationOptions = { enabled: linkIconConfig.icons }
        // #11：链接/图片（树驱动）与双链（行扫描）的区间合并为同一装饰集
        // ——两类语法不重叠，RangeSet.of 排序去重即可；#152 宽松链接同为
        // 行扫描来源，与树驱动/双链语法均不重叠（仅接管标准层拒绝的形态）
        return RangeSet.of(
          [
            ...buildLinkImageDecorationRanges(
              view.state.doc,
              field.tree,
              view.state.selection,
              view.visibleRanges,
              opts.images,
              hits,
              compositionSelection,
              iconOptions,
            ),
            ...buildWikilinkDecorationRanges(
              view.state.doc,
              field.tree,
              view.state.selection,
              view.visibleRanges,
              field.fm,
              compositionSelection,
              iconOptions,
            ),
            ...buildLooseLinkDecorationRanges(
              view.state.doc,
              field.tree,
              view.state.selection,
              view.visibleRanges,
              field.fm,
              opts.images,
              hits,
              compositionSelection,
              iconOptions,
            ),
          ],
          true,
        )
      }
    },
    {
      decorations: (plugin) => plugin.decorations,
      eventHandlers: {
        mousedown(event: MouseEvent, view: EditorView) {
          pendingClick = null
          if (event.ctrlKey || event.metaKey) return onMouseDown(event, view)
          if (event.button !== 0) return false
          // #237 多光标：Alt+点击是「在指针处添加光标」手势（clickAdds
          // SelectionRange），不是链接激活——按下与抬起双侧排除，防止
          // 按下无修饰、抬起带 Alt（或反之）的混合手势误触发跳转
          if (event.altKey) return false
          const target = event.target instanceof Element ? event.target : null
          const rendered = target?.closest('[data-vsidian-rendered-wikilink="true"]')
            ? 'wikilink'
            : target?.closest('[data-vsidian-rendered-link="true"], [data-vsidian-rendered-link-icon="true"]')
              ? 'link' : null
          // 表格网格（#42）单击分工（2026-10-05 用户裁决改版）：链接命中
          // 区单击即跳转（与正文渲染态同语义），格内空白（未命中链接）
          // 单击进入单元格源码编辑；显式 Ctrl/Cmd 分支保留为冗余入口。
          // 无链接命中且不在网格内：正文默认行为（返回 false 不处理）。
          if (!rendered) return false
          const pos = liveLinkIconDocPos(view, event.target) ?? view.posAtCoords({ x: event.clientX, y: event.clientY })
          if (pos !== null) {
            pendingClick = { target: rendered, pos, ...captureLivePointerPress(view, event) }
          }
          return false
        },
        mouseup(event: MouseEvent, view: EditorView) {
          const pending = pendingClick
          pendingClick = null
          if (!pending || event.button !== 0 || event.altKey ||
              !isCleanLivePointerClick(view, pending, event, LINK_CLICK_SLOP)) return false
          // #152：树驱动链接未命中再试宽松链接（行扫描；含 pos-1 边界重试）。
          // 嵌入（#217）与双链共享 wikilink 渲染类——渲染态点击目标同族，
          // 双链未命中再试嵌入激活
          const activateLink = (pos: number) =>
            activateLinkAtPos(view, pos, opts.postActivate) ||
            activateLooseLinkAtPos(view, pos, opts.postActivate)
          const activateWl = (pos: number) =>
            activateWikilinkAtPos(view, pos, opts.postActivateWikilink!) ||
            activateEmbedAtPos(view, pos, opts.postActivateWikilink!)
          const hit = pending.target === 'wikilink'
            ? Boolean(opts.postActivateWikilink &&
              (activateWl(pending.pos) || (pending.pos > 0 && activateWl(pending.pos - 1))))
            : activateLink(pending.pos) || (pending.pos > 0 && activateLink(pending.pos - 1))
          if (hit) event.preventDefault()
          return hit
        },
      },
    },
  )
}
