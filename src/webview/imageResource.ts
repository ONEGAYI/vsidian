// webview 图片资源管理器（工单 #10）：双视图共用的图片生命周期状态机。
//
// 状态机（槽位级，槽位 = 阅读视图的 <img> 或 live 视图 widget 的容器 span）：
//   loading（占位）→ loaded（宿主/直连 src 应用且 img load 事件确认）
//                  → error（宿主解析失败或 img 加载失败；点击可重试）
//
// 通道分工：
// - http/https 图源（deps.isDirectSrc）：不经宿主，直接应用原始 src——
//   可加载性由 webview CSP 决定（https 放行、http 被拦 → error 态可重试）
// - 其余（工作区相对路径）：经宿主 image.request / image.result 通道解析为
//   webview 资源 URI（asWebviewUri；本地与远程工作区同通道）
//
// 释放（「离开视口卸载释放节点」）：
// - detach/detachWithin：解绑监听、清空 img src（释放解码位图）、状态归零、
//   槽位从条目移除；条目无槽位时整体回收（解析结果字符串一并释放）
// - sweep：CM6 widget 无销毁回调——以 isConnected 兜底清理脱离文档的槽位
//
// 本层不触碰编辑器状态与文档文本（图片是纯显示资源，零写回契约的使用方
// 由 syncController 保证；重试点击会阻断冒泡以免触发外层链接导航）。
import { t } from '../shared/i18n'
import type { ImageAccess } from '../shared/imageRefresh'
import { bindLocale } from './localeDom'
import { IMAGE_SIZE_PERCENT_MAX, percentToPxWidth } from '../shared/imageSize'

/** 槽位状态（stable class/data 入口，样式见 main.css 与选择器映射表） */
export type ImageSlotState = 'loading' | 'loaded' | 'error'

/** 直连（http/https）图加载超时：超过即按 load-timeout 终态失败收口。
 *  服务端返回 HTML/被拦截内容时 img 既不 load 也不 error，不设上限会让
 *  以「槽位终态」为完成信号的消费方（PDF 导出就绪谓词）永不收敛。 */
const DIRECT_IMAGE_TIMEOUT_MS = 10_000

export const IMAGE_CLASS_NAMES = {
  /** 图片槽位基类（阅读 img 与 live widget 容器共用） */
  image: 'vsidian-image',
  /** 独立成行图片的块级容器修饰类（live）：viewBox-only 百分比宽 SVG
   *  （mermaid 导出形态）无固有尺寸，inline-block shrink-to-fit 下解析为
   *  0×0——块级布局提供确定宽度基准（样式契约 image-solo-block 条目） */
  block: 'vsidian-image-block',
  /** 独行块级图的贴图收缩修饰类（#212 按钮贴图修复）：loaded 后图渲染宽
   *  仍窄于行宽时由 markImageFrameSized 挂上，frame 取 width:fit-content
   *  收缩贴图——按钮组（absolute 右上）跟随贴图右上而非行右缘。百分比宽
   *  SVG（渲染宽跟随包含块撑满）与被钳制的大图不挂：撑满即正确，且块级
   *  撑满是前者的塌缩修复基准（样式契约 image-solo-block 条目括注） */
  sized: 'vsidian-image-sized',
  /** 状态修饰类（与 data-vsidian-img-state 同步） */
  state: (s: ImageSlotState) => `vsidian-image-${s}`,
  /** 失败态细分（#201，叠加在 error 基类上）：明确删除（磁盘正证据 missing） */
  notfound: 'vsidian-image-notfound',
  /** 失败态细分（#201）：不可访问（SSH 断连/权限错误，不冒充找不到） */
  unreachable: 'vsidian-image-unreachable',
} as const

/** 远程直连图源判定（http/https）的单一实现：资源管理器装配与图片弹窗
 *  上下文注入共用（协议相对 `//host` 形态不命中——直连按字面 scheme 判，
 *  该形态经宿主分类拦截，见 linkTarget） */
export function isDirectImageSrc(src: string): boolean {
  return /^https?:\/\//i.test(src)
}

/**
 * #635 百分比尺寸声明的 DOM 识别标记（`data-vsidian-img-size-pct`，值为
 * 百分比数值原文）：markdown 渲染产物在写 `style.width:'N%'` 占位时同时
 * 挂本标记，装配咽喉（htmlResourceMount）据此识别「需要装载后折算」的
 * img——用户手写 HTML 的原生百分比 CSS（基准是包含块）不带标记，不进
 * 折算链路、语义不动。
 */
export const IMAGE_SIZE_PCT_DATASET_KEY = 'vsidianImgSizePct'

/** 同一标记的 HTML 属性名形态（Reading 侧拼 HTML 字符串时使用） */
export const IMAGE_SIZE_PCT_ATTR = 'data-vsidian-img-size-pct'

/**
 * 百分比尺寸的装载后折算接线（两条渲染血缘共用，折算纯逻辑单一事实源
 * 是 shared/imageSize 的 percentToPxWidth）：图片 loaded（`complete &&
 * naturalWidth > 0`）后把 `style.width` 从 `N%` 占位覆盖为固有宽折算的
 * px（规格 §3.1 基准——CSS `%` 的基准是包含块，裸 `N%` 在放大域被
 * `max-width:100%` 钳制、独行 block 形态撑满整行）。
 *
 * - 注册时已装载（缓存图）立即折算；否则挂 load 监听，loaded 后折算。
 * - load 监听常驻不 once：invalidateAll／invalidate 重取后新 load 按当时
 *   naturalWidth 重新折算（幂等）；监听随 img 生命周期回收。
 * - error／未装载（naturalWidth 为 0 伪值）不动 style——保持占位，失败
 *   呈现归浏览器原生语义。
 * - 超出合法域（1–1000）的标记值按污染防御忽略，不折算。
 */
export function applyPercentWidthOnImageLoad(img: HTMLImageElement, percent: number): void {
  if (!Number.isFinite(percent) || percent < 1 || percent > IMAGE_SIZE_PERCENT_MAX) {
    return
  }
  const apply = (): void => {
    const px = percentToPxWidth(img.naturalWidth, percent)
    if (px !== null) {
      img.style.width = `${px}px`
    }
  }
  if (img.complete && img.naturalWidth > 0) {
    apply()
  }
  img.addEventListener('load', apply)
}

export interface ImageManagerDeps {
  /** 远程直连图源判定（http/https）：true 时应用原始 src，不经宿主 */
  isDirectSrc(src: string): boolean
  /** 发起宿主解析请求（非直连图源；reqId 由管理器分配并自增） */
  requestHost(src: string, reqId: number, access?: 'check' | 'request'): void
  manageAccess?(): void
  /** 主文、悬停和引用阅读共用 image.result 通道，不能各从 1 起号。 */
  allocateRequestId?(): number
  /** 首个非直连条目建立（#201 周期核验调度启动数据源） */
  onBecomeActive?(): void
  /** 非直连条目全部回收（#201「无活跃槽位则停止计时」） */
  onBecomeIdle?(): void
}

/** 图源规范化：容错 percent-decode 一次。CommonMark 语义下链接目标就是
 *  解码值——live 源文原样（部分编码）与 markdown-it 全编码形态由此归一为
 *  同一逻辑图源（去重请求、同键缓存）；非法转义序列按原样保留。
 *  #212 起导出（弹窗持有/消息载荷）与宿主定位同用此口径。 */
export function normalizeImgSrc(src: string): string {
  try {
    return decodeURIComponent(src)
  } catch {
    return src
  }
}

/** 宿主 image.result 消息的数据形态（协议层已校验） */
export interface ImageResultPayload {
  reqId: number
  ok: boolean
  access?: ImageAccess
  src?: string
  reason?: string
  detail?: string
}

/** 活跃图源上报条目（image.verify 的数据源；直连图源除外） */
export interface ActiveImageEntry {
  src: string
  state: 'loaded' | 'loading' | 'error'
  reason?: string
  detail?: string
  /** 已应用的可加载地址（loading/error 时缺省） */
  appliedSrc?: string
}

interface ImageEntry {
  status: 'pending' | 'ok' | 'error' | 'once'
  rawSrc: string
  markdown: boolean
  access?: ImageAccess
  /** 解析成功后的可加载地址（直连图源为原始 src） */
  src?: string
  reason?: string
  /** 宿主回包 detail（失败时宿主实际探测路径——CI 定位探针） */
  detail?: string
  reqId?: number
  /** 直连图源（http/https 外链）标记：不参与失效/核验管线（#201 边界） */
  direct?: boolean
  waiters: Set<HTMLElement>
}

interface SlotRecord {
  entry: ImageEntry
  dismissAccess?: () => void
  /** 实际承载图片的元素（阅读 = 槽位自身；live = render 回调创建的 img） */
  img: HTMLImageElement | null
  render?: (slot: HTMLElement, src: string) => HTMLImageElement
  /** #570（T05）显式 sweep 标记（HTML widget 内容的 img 槽位——无 render
   *  回调但生命周期随 widget DOM 离场，需 sweep 兜底清理） */
  sweepOnDisconnect?: boolean
  onLoad: (event: Event) => void
  onError: (event: Event) => void
  onClick: (event: MouseEvent) => void
  /** 失效提示文字已写入 img.alt（原值记忆于 errorOriginalAlt；恢复回写） */
  errorAltApplied?: boolean
  errorOriginalAlt?: string
  /** 直连（http/https）图的加载超时句柄：服务端返回非位图内容时
   *  load/error 事件都不触发，槽位会永久停在 loading——超时按终态失败
   *  收口（PDF 导出等以「槽位终态」为完成信号，不能无限等待） */
  directTimer?: ReturnType<typeof setTimeout>
}

let sharedImageSeq = 0
export function nextSharedImageRequestId(): number { return ++sharedImageSeq }

// 仅对当前页面还在等待的槽位广播；每个命中项重新请求，宿主仍复核其来源。
type ImageScope = Extract<ImageAccess, { source: string }>
const waitingAccess = new Set<(scope: ImageScope) => void>()
const activeManagers = new Set<ImageResourceManager>()

/** 面板内只有一个宿主桥；嵌入、悬停、弹窗和主编辑器各自重走原来源通道。 */
export function refreshImagePermissions(revokedId?: number): void {
  for (const manager of activeManagers) manager.recheckPermissions(revokedId)
}
function imageKey(raw: string, markdown: boolean): string { return (markdown ? 'md:' : 'raw:') + raw }

export class ImageResourceManager {
  private readonly deps: ImageManagerDeps
  private readonly slots = new Map<HTMLElement, SlotRecord>()
  private readonly entries = new Map<string, ImageEntry>()
  private nextReqId = 0
  /** 活跃度通知状态（防抖：状态翻转才回调） */
  private activityNotified = false

  constructor(deps: ImageManagerDeps) {
    this.deps = deps
  }

  /**
   * 绑定一个图片槽位。阅读视图：槽位即 <img>（原 src 已剥离），解析成功
   * 后直接写回 src 属性。live 视图：传 render 回调构建内部 <img>
   * （widget 重建时由回调恢复），返回值用于监听 load/error。
   * #570（T05）：opts.sweepOnDisconnect 为无 render 回调但生命周期随
   * widget DOM 离场的槽位（HTML widget 内容的 img）开启 sweep 兜底清理
   * （CM6 widget 移出视口无销毁回调）。
   */
  attach(
    slot: HTMLElement,
    rawSrc: string,
    render?: (slot: HTMLElement, src: string) => HTMLImageElement,
    opts?: { sweepOnDisconnect?: boolean; markdown?: boolean },
  ): void {
    if (this.slots.has(slot)) {
      return
    }
    rawSrc = normalizeImgSrc(rawSrc)
    slot.classList.add(IMAGE_CLASS_NAMES.image)
    slot.dataset['vsidianImgSrc'] = rawSrc
    // 禁原生拖拽（阅读槽位即 <img>；live 槽位的 img 在 render 回调里设）：
    // img 默认 draggable=true，按住拖动启动浏览器原生 drag（ghost 缩略图 +
    // 宿主 copy 徽标），与既有点击/编辑交互语义冲突
    if (slot instanceof HTMLImageElement) {
      slot.draggable = false
    }
    const markdown = opts?.markdown === true
    const key = imageKey(rawSrc, markdown)
    let entry = this.entries.get(key)
    if (!entry) {
      if (this.deps.isDirectSrc(rawSrc)) {
        entry = { rawSrc, markdown, status: 'ok', src: rawSrc, direct: true, waiters: new Set() }
        this.entries.set(key, entry)
      } else {
        const reqId = this.deps.allocateRequestId?.() ?? ++this.nextReqId
        entry = { rawSrc, markdown, status: 'pending', reqId, direct: false, waiters: new Set() }
        // 先入表再发请求：同步实现的 requestHost（测试直驱）产出的结果
        // 才能路由回本条目
        this.entries.set(key, entry)
        this.notifyActivity() // 首个非直连条目：启动周期核验（#201）
        this.deps.requestHost(rawSrc, reqId, markdown ? 'check' : undefined)
      }
    }
    const record: SlotRecord = {
      entry,
      img: null,
      render,
      sweepOnDisconnect: opts?.sweepOnDisconnect === true,
      // #201 代次守卫：load/error 只对「当前承载图片的元素」生效（事件目标
      // 不是 record.img 时为旧世代在途事件——阅读槽位 img 即 slot、监听与
      // 槽位同生命周期，invalidate 撤下旧图后 slot 上迟到的旧事件须忽略）
      onLoad: (event) => {
        if (event.currentTarget === record.img) {
          this.clearDirectTimer(record)
          this.setSlotState(slot, 'loaded')
        }
      },
      onError: (event) => {
        if (event.currentTarget === record.img) {
          this.clearDirectTimer(record)
          this.setSlotState(slot, 'error', 'load-failed')
        }
      },
      onClick: (event) => this.handleRetryClick(slot, event),
    }
    this.slots.set(slot, record)
    entry.waiters.add(slot)
    slot.addEventListener('load', record.onLoad)
    slot.addEventListener('error', record.onError)
    slot.addEventListener('click', record.onClick)
    if (entry.status === 'ok') {
      this.applyToSlot(slot, record, entry.src!)
    } else if (entry.status === 'error' || entry.status === 'once') {
      this.setSlotState(slot, 'error', entry.reason)
    } else {
      this.setSlotState(slot, 'loading')
    }
  }

  /** 解绑并释放一个槽位 */
  detach(slot: HTMLElement): void {
    const record = this.slots.get(slot)
    if (!record) {
      return
    }
    // 记忆随 record 丢弃前先把 alt 回写到 DOM（review-loops #346 增量轮
    // A 组发现 2：invalidateAll 等「detach→attach 复用同槽位」路径下，新
    // record 无记忆而 DOM 残留提示文案——恢复后 alt 是提示文案而非用户
    // 原值，二次失效还会把提示文案记忆为「原值」永久污染）
    if (record.errorAltApplied) {
      this.restoreAlt(slot)
    }
    record.dismissAccess?.()
    this.slots.delete(slot)
    this.clearDirectTimer(record)
    record.entry.waiters.delete(slot)
    slot.removeEventListener('load', record.onLoad)
    slot.removeEventListener('error', record.onError)
    slot.removeEventListener('click', record.onClick)
    this.releaseImages(record)
    delete slot.dataset['vsidianImgState']
    slot.classList.remove(
      IMAGE_CLASS_NAMES.state('loading'),
      IMAGE_CLASS_NAMES.state('loaded'),
      IMAGE_CLASS_NAMES.state('error'),
      IMAGE_CLASS_NAMES.notfound,
      IMAGE_CLASS_NAMES.unreachable,
    )
    if (record.entry.waiters.size === 0) {
      // 条目回收：解析结果字符串一并释放（回视口时重新请求）
      this.entries.delete(imageKey(record.entry.rawSrc, record.entry.markdown))
      this.notifyActivity() // 非直连条目可能归零：停止周期核验（#201）
    }
  }

  /** 释放容器（阅读块卸载/容器重建）内全部图片槽位 */
  detachWithin(root: HTMLElement): void {
    for (const slot of [...this.slots.keys()]) {
      if (root === slot || root.contains(slot)) {
        this.detach(slot)
      }
    }
  }

  /**
   * #208 全量失效重挂（手动刷新通道）：清空解析条目后对当前活跃槽位
   * 逐一重挂——先全部 detach（释放旧图位图、解绑监听）再统一 attach 重走
   * 解析。两段式的必要性：逐对处理时，同 src 后续槽位 detach 的条目回收
   * （按 rawSrc 键）会误删前一对刚重建的新在途条目，导致重复请求。非直连
   * 图源发新 reqId（宿主缓存已清、新 URI 带新代次戳），直连图源原 src
   * 重新应用（不经宿主，无代次语义）；复用 error 态重试的 detach→attach
   * 生命周期，不新造渲染路径。失效前在途请求的迟到结果因条目已重建而按
   * 未知 reqId 丢弃；同 src 多槽位时首个重挂建立新在途条目，其余复用
   * （与初次装载同一去重路径）。
   */
  invalidateAll(): void {
    this.entries.clear()
    const reattach: Array<{
      slot: HTMLElement
      rawSrc: string
      markdown: boolean
      render?: (slot: HTMLElement, src: string) => HTMLImageElement
      sweepOnDisconnect?: boolean
    }> = []
    for (const slot of [...this.slots.keys()]) {
      const record = this.slots.get(slot)
      if (!record) {
        continue
      }
      reattach.push({ slot, rawSrc: record.entry.rawSrc, markdown: record.entry.markdown, render: record.render, sweepOnDisconnect: record.sweepOnDisconnect })
      this.detach(slot)
    }
    for (const item of reattach) {
      this.attach(item.slot, item.rawSrc, item.render, item)
    }
  }

  /** 宿主 image.result 路由（协议层已校验的消息体） */
  handleResult(msg: ImageResultPayload): void {
    let matched: ImageEntry | undefined
    for (const entry of this.entries.values()) {
      if (entry.status === 'pending' && entry.reqId === msg.reqId) {
        matched = entry
        break
      }
    }
    if (!matched) {
      return // 未知/迟到 reqId：无在途条目，丢弃（#201 代次守卫）
    }
    if (msg.ok && typeof msg.src === 'string') {
      // 一次性授权只应用于这轮在场的槽位；后挂载的同图也不能复用其内容。
      if (msg.access?.kind === 'once') {
        matched.status = 'once'
        matched.access = { ...msg.access, kind: 'required' }
        matched.reason = 'outside-workspace'
      } else {
        matched.status = 'ok'
        matched.src = msg.src
        matched.access = msg.access
      }
      for (const slot of matched.waiters) {
        const record = this.slots.get(slot)
        if (record) {
          this.applyToSlot(slot, record, msg.src!)
        }
      }
      if (msg.access?.kind === 'file' || msg.access?.kind === 'directory') {
        for (const refresh of [...waitingAccess]) refresh(msg.access)
      }
      return
    }
    matched.status = 'error'
    matched.access = matched.markdown ? msg.access : undefined
    matched.reason = msg.reason ?? 'read-error'
    matched.detail = msg.detail
    for (const slot of matched.waiters) {
      this.setSlotState(slot, 'error', matched.reason)
    }
  }

  /**
   * 宿主失效通知（#201 image.invalidate）：作废图源条目并重发请求。
   * 每个槽位撤下旧图（释放解码位图）回到 loading；旧 reqId 的在途结果
   * 因条目重建（新 reqId）被丢弃——旧版本在途响应与 load/error 事件都
   * 不能复活旧图或覆盖新状态。直连图源（外链）与未挂载图源忽略。
   */
  invalidate(srcs: readonly string[]): void {
    for (const raw of srcs) {
      this.rebuildEntry(imageKey(normalizeImgSrc(raw), false))
      this.rebuildEntry(imageKey(normalizeImgSrc(raw), true))
    }
  }

  recheckPermissions(revokedId?: number): void {
    for (const [key, entry] of [...this.entries]) {
      if (!entry.markdown || entry.direct || entry.status === 'once') continue
      // 尚未收到图片结果时不知道记录号，越界候选必须也换 reqId，迟到结果才不会复活。
      const pending = entry.status === 'pending' && (entry.rawSrc.includes('..') || /%2e/i.test(entry.rawSrc))
      const grantId = entry.access && 'grantId' in entry.access ? entry.access.grantId : undefined
      if (revokedId === undefined ? entry.access?.kind === 'required' : pending || grantId === revokedId) {
        this.rebuildEntry(key)
      }
    }
  }

  /**
   * 活跃图源上报（#201 image.verify 的数据源）：非直连条目的
   * src/呈现态/原因/已应用地址。条目存在 ⇔ 有活跃槽位（无 waiter 的条目
   * 在 detach 时已回收）——空列表即「无活跃槽位」，调度器据此停止计时。
   */
  activeEntries(): ActiveImageEntry[] {
    const out: ActiveImageEntry[] = []
    for (const entry of this.entries.values()) {
      if (entry.direct) {
        continue
      }
      const slot = entry.waiters.values().next().value as HTMLElement | undefined
      const slotState = slot?.dataset['vsidianImgState']
      const state: ActiveImageEntry['state'] =
        slotState === 'loaded' || slotState === 'error' ? slotState : 'loading'
      out.push({
        src: entry.rawSrc,
        state,
        reason: entry.status === 'error' ? entry.reason : undefined,
        detail: entry.status === 'error' ? entry.detail : undefined,
        // 数据快照不进入诊断与嵌入探针；解码结果由视图的 naturalWidth 提供。
        appliedSrc: entry.status === 'ok' && !entry.src?.startsWith('data:') ? entry.src : undefined,
      })
    }
    return out
  }

  /** 清理已脱离文档的槽位（CM6 widget 移出视口无销毁回调的兜底）。
   *  只清理 live 视图槽位（attach 时带 render 回调者，或 #570 显式
   *  sweepOnDisconnect 标记者——HTML widget 内容的 img）：阅读视图槽位的
   *  生命周期由块挂载/卸载钩子显式管理，且 jsdom 测试环境容器可不在
   *  文档树内（isConnected 不可作为阅读槽位的存活判据） */
  sweep(): void {
    for (const slot of [...this.slots.keys()]) {
      const record = this.slots.get(slot)
      if (record && (record.render !== undefined || record.sweepOnDisconnect === true) && !slot.isConnected) {
        this.detach(slot)
      }
    }
  }

  /** 状态计数（view.state 的 imageStates 观测数据源） */
  getStates(): { loading: number; loaded: number; error: number } {
    const out = { loading: 0, loaded: 0, error: 0 }
    for (const slot of this.slots.keys()) {
      const s = slot.dataset['vsidianImgState']
      if (s === 'loading' || s === 'loaded' || s === 'error') {
        out[s] += 1
      }
    }
    return out
  }

  dispose(): void {
    for (const slot of [...this.slots.keys()]) {
      this.detach(slot)
    }
    this.entries.clear()
    this.notifyActivity()
  }

  // ---- 内部 ----

  /** 活跃度通知（防抖语义：状态翻转才回调；重建/重试不改变计数不触发） */
  private notifyActivity(): void {
    let has = false
    for (const entry of this.entries.values()) {
      if (!entry.direct) {
        has = true
        break
      }
    }
    if (has && !this.activityNotified) {
      this.activityNotified = true
      activeManagers.add(this)
      this.deps.onBecomeActive?.()
    } else if (!has && this.activityNotified) {
      this.activityNotified = false
      activeManagers.delete(this)
      this.deps.onBecomeIdle?.()
    }
  }

  /**
   * 作废并重建一个非直连条目（invalidate 与 error 重试共用的重建路径）：
   * 槽位不解绑（click/load/error 监听保留），旧 img 释放、槽位回 loading，
   * 新 reqId 重发请求。旧 reqId 的迟到结果匹配不到任何 pending 条目，
   * 自然丢弃。
   */
  private rebuildEntry(key: string, request = false): ImageEntry | null {
    const old = this.entries.get(key)
    if (!old || old.direct) {
      return null
    }
    this.entries.delete(key)
    const { rawSrc, markdown } = old
    const reqId = this.deps.allocateRequestId?.() ?? ++this.nextReqId
    const fresh: ImageEntry = { rawSrc, markdown, status: 'pending', reqId, waiters: old.waiters, direct: false }
    for (const slot of [...fresh.waiters]) {
      const record = this.slots.get(slot)
      if (!record) {
        fresh.waiters.delete(slot)
        continue
      }
      record.entry = fresh
      this.releaseImages(record)
      this.setSlotState(slot, 'loading')
    }
    if (fresh.waiters.size === 0) {
      // 重建瞬间槽位已全部离场：直接回收（notifyActivity 保持计数一致）
      this.entries.delete(key)
      this.notifyActivity()
      return null
    }
    this.entries.set(key, fresh)
    this.deps.requestHost(rawSrc, reqId, markdown ? (request ? 'request' : 'check') : undefined)
    return fresh
  }

  private applyToSlot(slot: HTMLElement, record: SlotRecord, src: string): void {
    this.releaseImages(record)
    if (record.render) {
      const img = record.render(slot, src)
      record.img = img
      img.addEventListener('load', record.onLoad)
      img.addEventListener('error', record.onError)
    } else if (slot instanceof HTMLImageElement) {
      record.img = slot
      slot.setAttribute('src', src)
    }
    this.setSlotState(slot, 'loading') // src 已应用，等 img load/error 确认
    // 直连图兜底：非位图响应（HTML 错误页、被拦截的 mime）可能既不 load
    // 也不 error，槽位会永久 loading。超时后按终态失败收口，使以槽位终态
    // 为完成信号的消费方（PDF 导出）收敛并进入缺资源继续/取消链路。
    this.clearDirectTimer(record)
    if (record.entry.direct === true) {
      record.directTimer = setTimeout(() => {
        record.directTimer = undefined
        if (this.slots.get(slot) !== record) return
        if (!slot.dataset['vsidianImgState'] || slot.dataset['vsidianImgState'] === 'loading') {
          this.setSlotState(slot, 'error', 'inaccessible')
        }
      }, DIRECT_IMAGE_TIMEOUT_MS)
    }
  }

  private clearDirectTimer(record: SlotRecord): void {
    if (record.directTimer !== undefined) {
      clearTimeout(record.directTimer)
      record.directTimer = undefined
    }
  }

  private releaseImages(record: SlotRecord): void {
    if (record.img) {
      // live 槽位（有 render 回调）：img 是回调创建的内部元素，load/error
      // 监听随 img 动态绑定，释放时解绑。阅读槽位的 img 即 slot 本身，
      // load/error 监听绑在 slot 上与槽位同生命周期（attach/detach 管理），
      // 这里只清 src——否则重建/重试后再应用 src 会永远停在 loading
      // （#201 修复：原实现无条件解绑，阅读槽位 invalidate 后监听丢失）
      if (record.render) {
        record.img.removeEventListener('load', record.onLoad)
        record.img.removeEventListener('error', record.onError)
      }
      // 清空 src：释放解码位图（离开视口即不再占用内存）
      record.img.removeAttribute('src')
      record.img = null
    }
  }

  private setSlotState(slot: HTMLElement, state: ImageSlotState, reason?: string): void {
    const record = this.slots.get(slot)
    record?.dismissAccess?.()
    slot.dataset['vsidianImgState'] = state
    for (const s of ['loading', 'loaded', 'error'] as const) {
      slot.classList.toggle(IMAGE_CLASS_NAMES.state(s), s === state)
    }
    // #201 失败态细分：明确删除与不可访问在 error 基类上叠加修饰类，
    // 片段与测试可按细分态精确呈现/断言（不冒充彼此）
    slot.classList.toggle(
      IMAGE_CLASS_NAMES.notfound,
      state === 'error' && reason === 'not-found',
    )
    slot.classList.toggle(
      IMAGE_CLASS_NAMES.unreachable,
      state === 'error' && reason === 'inaccessible',
    )
    if (state === 'error') {
      slot.dataset['vsidianImgReason'] = reason ?? 'unknown'
      const access = record?.entry.access
      if (record && access?.kind === 'required') {
        this.showAccess(slot, record, access)
        return
      }
      const text = access?.kind === 'save' ? t('imageAccess.save') : access?.kind === 'unsafe' ? t('imageAccess.unsafe')
        : access?.kind === 'large' ? t('imageAccess.large') : imageErrorTitle(reason)
      slot.setAttribute('data-tooltip', text)
      this.applyErrorAlt(slot, text)
    } else {
      delete slot.dataset['vsidianImgReason']
      this.restoreAlt(slot)
    }
  }

  /** 只在主动点击时申请。阅读模式保留原 img，Live 在原 widget 内等待。 */
  private showAccess(slot: HTMLElement, record: SlotRecord, access: ImageScope): void {
    // 撤权清除 src 不一定触发 img.error；不能让已解码时的贴图宽度继续约束提示。
    const frame = slot instanceof HTMLImageElement ? slot.parentElement : slot
    frame?.classList.remove(IMAGE_CLASS_NAMES.sized)
    const prompt = document.createElement('span')
    prompt.className = 'vsidian-image-access'
    const file = document.createElement('bdi')
    file.textContent = access.target.split(/[\\/]/).pop()!
    file.setAttribute('data-tooltip', access.target)
    const reason = document.createElement('span')
    bindLocale(reason, 'text', 'imageAccess.outside')
    const button = document.createElement('button')
    button.type = 'button'
    bindLocale(button, 'text', 'imageAccess.allow')
    const key = imageKey(record.entry.rawSrc, true)
    button.addEventListener('mousedown', event => { event.preventDefault(); event.stopPropagation() })
    button.addEventListener('click', event => {
      event.preventDefault()
      event.stopPropagation()
      if (this.slots.get(slot) === record && prompt.isConnected) this.rebuildEntry(key, true)
    })
    prompt.append(file, reason, button)
    if (this.deps.manageAccess) {
      const manage = document.createElement('button')
      manage.type = 'button'
      manage.className = 'vsidian-image-access-manage'
      bindLocale(manage, 'text', 'permissions.manage')
      manage.addEventListener('mousedown', event => { event.preventDefault(); event.stopPropagation() })
      manage.addEventListener('click', event => {
        event.preventDefault()
        event.stopPropagation()
        if (this.slots.get(slot) === record && prompt.isConnected) this.deps.manageAccess?.()
      })
      prompt.append(manage)
    }
    slot.dataset['vsidianAccess'] = 'required'
    if (slot instanceof HTMLImageElement) slot.after(prompt)
    else slot.replaceChildren(prompt)
    const refresh = (scope: ImageScope) => {
      if (scope.source !== access.source || !waitingAccess.has(refresh)) return
      const target = scope.target
      const prefix = /[\\/]$/.test(target) ? target : target + (target.startsWith('/') ? '/' : '\\')
      if (scope.kind === 'directory' ? access.target.startsWith(prefix) : target === access.target) this.rebuildEntry(key)
    }
    waitingAccess.add(refresh)
    record.dismissAccess = () => {
      waitingAccess.delete(refresh)
      delete slot.dataset['vsidianAccess']
      prompt.remove()
      record.dismissAccess = undefined
    }
  }

  /**
   * 失效提示文字直接可见（2026-10-05 验收改版）：写入槽位 img 的 alt 并
   * 清除 src——无有效 src 的 img 按规范以文本渲染 alt，提示落进既有
   * error 胶囊内直接可读（此前信息只在悬停 tooltip，内容塌陷后呈几像素
   * 细条、不悬停不可知）；「有 src 加载失败」在浏览器呈坏图图标且 alt 截断，
   * 清 src 把两条失败路径统一到 alt 文本形态（重试经 applyToSlot 重写
   * src，不受影响）。原 alt 记忆于 record，恢复非 error 态时回写
   * （用户写的 alt 不丢）。
   * 无 img 的槽位（live 正文初次装载即失效——error 路径不执行 render，
   * 「打开文档时图片已缺失」非窄路径，review-loops #346 增量轮 A 组勘正）：
   * 提示文案写入槽位文本（span 的初始占位被覆盖）；恢复闭环由 render
   * 回调承担（重建首行清空槽位再建 img）。
   */
  private applyErrorAlt(slot: HTMLElement, text: string): void {
    const imgEl = slot instanceof HTMLImageElement ? slot : slot.querySelector('img')
    if (!imgEl) {
      slot.textContent = text
      return
    }
    const record = this.slots.get(slot)
    if (record && !record.errorAltApplied) {
      record.errorOriginalAlt = imgEl.getAttribute('alt') ?? ''
      record.errorAltApplied = true
    }
    imgEl.setAttribute('alt', text)
    imgEl.removeAttribute('src')
  }

  /** 恢复（loading/loaded）：回写失效前记忆的原 alt（空串语义为移除属性） */
  private restoreAlt(slot: HTMLElement): void {
    const record = this.slots.get(slot)
    if (!record?.errorAltApplied) {
      return
    }
    const imgEl = slot instanceof HTMLImageElement ? slot : slot.querySelector('img')
    record.errorAltApplied = false
    if (!imgEl) {
      return
    }
    const original = record.errorOriginalAlt ?? ''
    if (original === '') {
      imgEl.removeAttribute('alt')
    } else {
      imgEl.setAttribute('alt', original)
    }
  }

  private handleRetryClick(slot: HTMLElement, event: MouseEvent): void {
    const record = this.slots.get(slot)
    if (!record || record.dismissAccess || slot.dataset['vsidianImgState'] !== 'error') {
      return
    }
    // 阻断冒泡：错误态重试不得触发外层 <a> 导航或容器级点击语义
    event.stopPropagation()
    event.preventDefault()
    this.setSlotState(slot, 'loading')
    const entry = record.entry
    if (entry.status === 'ok') {
      // 解析成功但加载失败（坏数据/网络）：重新应用同一地址
      this.applyToSlot(slot, record, entry.src!)
      return
    }
    if (entry.status === 'error') {
      // 宿主解析失败：条目作废重建发起新请求（同 src 的其他槽位一并刷新；
      // 旧 reqId 结果因重建被丢弃——与 #201 invalidate 同一代次守卫）
      this.rebuildEntry(imageKey(entry.rawSrc, entry.markdown))
    }
    // pending：在途请求到达后自然迁移，不重复发起
  }
}

/** 失败态提示文案：细分原因专属词条，其余沿用通用失败词条 */
function imageErrorTitle(reason: string | undefined): string {
  if (reason === 'not-found') {
    return t('decor.imageNotFound')
  }
  if (reason === 'inaccessible') {
    return t('decor.imageInaccessible')
  }
  return t('decor.imageError', { reason: reason ?? t('decor.unknownReason') })
}
