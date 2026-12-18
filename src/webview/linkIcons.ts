// 链接前置图标运行时（webview 单例）：统一承载 Live widget 与 Reading 锚点
// 的图标 DOM/异步装载，并串接设置热切换。
//
// 边界：
// - 本地图标复用 workspaceFileIcons（动态 import —— theme.json 保持拆包，
//   不进主 bundle）；显式目录/文件立即绘制，无后缀目标先按 `.md` 兜底，
//   再经宿主 linkIcon.local.resolve 轻量 stat 区分真实目录/文件并换图标。
// - 网络图标由宿主 linkIcon.web.resolve 按站点 origin 受限抓取，结果只以
//   <img src="data:..."> 预加载成功后替换兜底线框地球；远程 SVG 永不注入
//   页面 DOM。加载中/失败/关闭联网保持地球（currentColor）兜底。
// - link.icons / link.webIcons 关闭立即隐藏或回退；webview 侧关闭态不发
//   网络/stat 请求（宿主门控双保险）。设置快照到达前不发起宿主请求，
//   避免关闭态在初始握手窗口请求网络。
// - 图标区不承载可复制文本（仅空 span + img/svg，textContent 恒为空串）；
//   阅读划选与复制序列化按运行时图标身份（isOwnedLinkIconNode）跳过真实图标。
import type { LinkIconsPaintProbe, WebviewToHost } from '../shared/protocol'
import type { WebSiteIconTheme } from '../shared/webLink'
import {
  LINK_ICON_CLASS,
  classifyLinkIcon,
  pendingMarkdownIconName,
  type LinkIconSpec,
} from '../shared/linkIcon'
import {
  LINK_ICONS_DEFAULT,
  LINK_ICONS_KEY,
  LINK_WEB_ICONS_DEFAULT,
  LINK_WEB_ICONS_KEY,
  type SettingsPayload,
} from '../shared/settings'
import { WEB_SITE_ICON_SVG } from './webCard'

export interface LinkIconRequestContext {
  session(): { sessionId: string | undefined; docUri: string | undefined }
  send(message: WebviewToHost): void
  /** B 文档来源（悬停浮层/嵌入只读内容）；主文档省略 */
  readonly sourceDocUri?: string
}

type ActiveIconSpec = Exclude<LinkIconSpec, { kind: 'none' }>
type LocalTargetKind = 'file' | 'dir'

interface LocalResolved {
  targetKind: LocalTargetKind
  name: string
}

interface IconState {
  spec: ActiveIconSpec
  context: LinkIconRequestContext | undefined
  localResolved: LocalResolved | null
  localRequested: boolean
  localSettled: boolean
  localIconKey: string
}

type WebOriginSettled =
  | { status: 'ok'; iconSrc: string }
  | { status: 'fail' }

interface WebOriginInflight {
  generation: number
  waiters: Set<HTMLElement>
}

let iconsEnabled = LINK_ICONS_DEFAULT
let webIconsEnabled = LINK_WEB_ICONS_DEFAULT
let settingsKnown = false
let currentWebTheme: WebSiteIconTheme | undefined
let requestSeq = 0
let webGeneration = 0

const LOCAL_STAT_CACHE_LIMIT = 512
export const WEB_ORIGIN_CACHE_LIMIT = 128

const states = new WeakMap<HTMLElement, IconState>()
/** 运行时创建的图标内部节点（img 等），与 states 共同构成不可被源文 HTML 伪造的身份集合。 */
const ownedLinkIconMedia = new WeakSet<Node>()
const localStatPromises = new Map<string, Promise<LocalResolved | null>>()
const localPending = new Map<number, (result: LocalResolved | null) => void>()
/** 已落定结果的有界 LRU 缓存（绝不混入在途条目，避免在途饱和时淘汰未回包请求）。 */
const webOriginCache = new Map<string, WebOriginSettled>()
/** 在途请求与等待元素映射（结果落定或切换/关闭作废后移除）。 */
const webInflight = new Map<string, WebOriginInflight>()
const webPending = new Map<number, { key: string; generation: number }>()

function detectDocumentTheme(): WebSiteIconTheme {
  if (typeof document === 'undefined' || document.body === null) {
    return 'light'
  }
  const cl = document.body.classList
  const dark = cl.contains('vscode-dark') ||
    (cl.contains('vscode-high-contrast') && !cl.contains('vscode-light') && !cl.contains('vscode-high-contrast-light'))
  return dark ? 'dark' : 'light'
}

function activeWebTheme(): WebSiteIconTheme {
  if (currentWebTheme === undefined) {
    currentWebTheme = detectDocumentTheme()
  }
  return currentWebTheme
}

function webOriginKey(theme: WebSiteIconTheme, origin: string): string {
  return `${theme}\u0000${origin}`
}

function touchWebOriginCache(key: string, entry: WebOriginSettled): void {
  webOriginCache.delete(key)
  webOriginCache.set(key, entry)
}

function storeWebOriginCache(key: string, entry: WebOriginSettled): void {
  webOriginCache.delete(key)
  webOriginCache.set(key, entry)
  while (webOriginCache.size > WEB_ORIGIN_CACHE_LIMIT) {
    const oldest = webOriginCache.keys().next().value
    if (oldest === undefined) {
      break
    }
    webOriginCache.delete(oldest)
  }
}

function addWebWaiter(inflight: WebOriginInflight, el: HTMLElement): void {
  for (const existing of inflight.waiters) {
    if (!existing.isConnected) {
      inflight.waiters.delete(existing)
    }
  }
  inflight.waiters.add(el)
}

type FileIconsModule = typeof import('./workspaceFileIcons')
let fileIconsModule: FileIconsModule | undefined
let fileIconsPromise: Promise<FileIconsModule> | undefined

function loadFileIcons(): Promise<FileIconsModule> {
  if (fileIconsModule !== undefined) {
    return Promise.resolve(fileIconsModule)
  }
  fileIconsPromise ??= import('./workspaceFileIcons').then((module) => {
    fileIconsModule = module
    return module
  }, (error: unknown) => {
    fileIconsPromise = undefined
    throw error
  })
  return fileIconsPromise
}

function canRequestHost(context: LinkIconRequestContext | undefined): context is LinkIconRequestContext {
  if (!settingsKnown || !iconsEnabled || context === undefined) {
    return false
  }
  const session = context.session()
  return session.sessionId !== undefined && session.sessionId !== '' &&
    session.docUri !== undefined && session.docUri !== ''
}

function fallbackSvg(): Node {
  const template = document.createElement('template')
  template.innerHTML = WEB_SITE_ICON_SVG
  return template.content.firstElementChild ?? document.createTextNode('')
}

function ensureWebFallback(el: HTMLElement): void {
  const first = el.firstElementChild
  if (first !== null && first.localName === 'svg' && el.childElementCount === 1) {
    return
  }
  el.replaceChildren(fallbackSvg())
}

function showWebImage(el: HTMLElement, src: string): void {
  const existing = el.firstElementChild
  if (existing !== null && existing.localName === 'img' &&
      (existing as HTMLImageElement).getAttribute('src') === src && el.childElementCount === 1) {
    return
  }
  const image = document.createElement('img')
  image.alt = ''
  image.draggable = false
  image.src = src
  ownedLinkIconMedia.add(image)
  el.replaceChildren(image)
}

function localIconTarget(state: IconState): { name: string; kind: 'file' | 'folder' } {
  const spec = state.spec
  if (spec.kind !== 'local') {
    return { name: '', kind: 'file' }
  }
  if (spec.mode === 'dir') {
    return { name: spec.name, kind: 'folder' }
  }
  if (spec.mode === 'file') {
    return { name: spec.name, kind: 'file' }
  }
  if (state.localResolved !== null) {
    return {
      name: state.localResolved.name,
      kind: state.localResolved.targetKind === 'dir' ? 'folder' : 'file',
    }
  }
  return { name: pendingMarkdownIconName(spec.name), kind: 'file' }
}

function applyLocalIcon(el: HTMLElement, state: IconState): void {
  if (state.spec.kind !== 'local') {
    return
  }
  const { name, kind } = localIconTarget(state)
  const key = `${kind}\u0000${name}`
  if (state.localIconKey === key) {
    const first = el.firstElementChild
    if (first !== null && first.localName === 'img') {
      return
    }
  }
  state.localIconKey = key
  void loadFileIcons().then(({ resolveFileIconId, resolveIconDataUri }) => {
    if (states.get(el) !== state) {
      return
    }
    const current = localIconTarget(state)
    if (`${current.kind}\u0000${current.name}` !== key) {
      return
    }
    const id = resolveFileIconId(name, kind)
    const uri = resolveIconDataUri(id)
    if (uri === undefined || states.get(el) !== state) {
      return
    }
    const image = document.createElement('img')
    image.alt = ''
    image.draggable = false
    image.dataset['icon'] = id
    image.src = uri
    ownedLinkIconMedia.add(image)
    el.replaceChildren(image)
  }, () => {
    // 图标资源装载失败：保持空占位（固定 1em 槽，不破坏行内排版）
  })
}

function localRequestKey(context: LinkIconRequestContext, spec: Extract<ActiveIconSpec, { kind: 'local' }>): string {
  const session = context.session()
  // 以容错解码后的路径（spec.path）作键：Live 原文与 Reading markdown-it
  // 编码后的 href（%E7…）指向同一目标，共用一次宿主 stat 与结果。
  return `${context.sourceDocUri ?? ''}\u0000${session.sessionId ?? ''}\u0000${session.docUri ?? ''}\u0000${spec.path}\u0000${spec.wikilink === true ? 'w' : 'l'}`
}

function requestLocalResolved(
  context: LinkIconRequestContext,
  spec: Extract<ActiveIconSpec, { kind: 'local' }>,
): Promise<LocalResolved | null> {
  const key = localRequestKey(context, spec)
  const cached = localStatPromises.get(key)
  if (cached !== undefined) {
    // LRU 刷新热度
    localStatPromises.delete(key)
    localStatPromises.set(key, cached)
    return cached
  }
  const session = context.session()
  if (session.sessionId === undefined || session.docUri === undefined) {
    return Promise.resolve(null)
  }
  const reqId = ++requestSeq
  const promise = new Promise<LocalResolved | null>((resolve) => {
    localPending.set(reqId, resolve)
    context.send({
      kind: 'linkIcon.local.resolve',
      sessionId: session.sessionId!,
      docUri: session.docUri!,
      reqId,
      href: spec.href,
      ...(spec.wikilink === true ? { wikilink: true } : {}),
      ...(context.sourceDocUri !== undefined ? { sourceDocUri: context.sourceDocUri } : {}),
    })
  })
  localStatPromises.set(key, promise)
  while (localStatPromises.size > LOCAL_STAT_CACHE_LIMIT) {
    const oldest = localStatPromises.keys().next().value
    if (oldest === undefined) break
    localStatPromises.delete(oldest)
  }
  return promise
}

function ensureLocalStat(el: HTMLElement, state: IconState): void {
  if (state.spec.kind !== 'local' || state.spec.mode !== 'pending' ||
      state.localRequested || state.localSettled) {
    return
  }
  if (!canRequestHost(state.context)) {
    return
  }
  state.localRequested = true
  void requestLocalResolved(state.context, state.spec).then((result) => {
    if (states.get(el) !== state) {
      return
    }
    state.localSettled = true
    state.localResolved = result
    applyIconElement(el, state)
  })
}

function settleWebInflight(key: string, generation: number, result: WebOriginSettled): void {
  const inflight = webInflight.get(key)
  if (inflight === undefined || inflight.generation !== generation) {
    return
  }
  webInflight.delete(key)
  storeWebOriginCache(key, result)
  const waiters = [...inflight.waiters]
  inflight.waiters.clear()
  for (const waiter of waiters) {
    if (!waiter.isConnected) {
      continue
    }
    const state = states.get(waiter)
    if (state !== undefined) {
      applyIconElement(waiter, state)
    }
  }
}

function startWebRequest(el: HTMLElement, origin: string, theme: WebSiteIconTheme, state: IconState): void {
  if (!canRequestHost(state.context)) {
    return
  }
  const session = state.context.session()
  if (session.sessionId === undefined || session.sessionId === '' ||
      session.docUri === undefined || session.docUri === '') {
    return
  }
  const key = webOriginKey(theme, origin)
  if (webOriginCache.has(key)) {
    return
  }
  const existing = webInflight.get(key)
  if (existing !== undefined) {
    addWebWaiter(existing, el)
    return
  }
  const inflight: WebOriginInflight = { generation: webGeneration, waiters: new Set() }
  addWebWaiter(inflight, el)
  webInflight.set(key, inflight)
  const reqId = ++requestSeq
  webPending.set(reqId, { key, generation: webGeneration })
  state.context.send({
    kind: 'linkIcon.web.resolve',
    sessionId: session.sessionId,
    docUri: session.docUri,
    reqId,
    url: origin,
    theme,
  })
}

function applyIconElement(el: HTMLElement, state: IconState): void {
  if (!iconsEnabled) {
    el.hidden = true
    return
  }
  el.hidden = false
  if (state.spec.kind === 'local') {
    applyLocalIcon(el, state)
    ensureLocalStat(el, state)
    return
  }
  const origin = state.spec.origin
  if (!webIconsEnabled || origin === null) {
    ensureWebFallback(el)
    return
  }
  const theme = activeWebTheme()
  const key = webOriginKey(theme, origin)
  const cached = webOriginCache.get(key)
  if (cached?.status === 'ok') {
    touchWebOriginCache(key, cached)
    showWebImage(el, cached.iconSrc)
    return
  }
  if (cached?.status === 'fail') {
    touchWebOriginCache(key, cached)
    ensureWebFallback(el)
    return
  }
  // 首次加载无图时呈现地球兜底；主题切换期间保留旧主题图像直至新主题图预加载完成，避免闪烁。
  const hasExistingImage = el.firstElementChild !== null && el.firstElementChild.localName === 'img'
  if (!hasExistingImage) {
    ensureWebFallback(el)
  }
  const inflight = webInflight.get(key)
  if (inflight !== undefined) {
    addWebWaiter(inflight, el)
    return
  }
  startWebRequest(el, origin, theme, state)
}

function registerIcon(el: HTMLElement, spec: ActiveIconSpec, context?: LinkIconRequestContext): void {
  el.classList.add(LINK_ICON_CLASS)
  el.setAttribute('aria-hidden', 'true')
  const state: IconState = {
    spec,
    context,
    localResolved: null,
    localRequested: false,
    localSettled: false,
    localIconKey: '',
  }
  states.set(el, state)
  applyIconElement(el, state)
}

/** 判断节点是否归属本运行时实际创建并登记的链接前置图标子树（基于内部
 *  WeakMap/WeakSet 身份，不信任源文 HTML 可伪造的公开样式类 `.vsidian-link-icon`）。 */
export function isOwnedLinkIconNode(node: Node | null | undefined): boolean {
  if (node === null || node === undefined) {
    return false
  }
  if (ownedLinkIconMedia.has(node)) {
    return true
  }
  let cur: Node | null = node
  while (cur !== null) {
    if (cur instanceof HTMLElement && states.has(cur)) {
      return true
    }
    cur = cur.parentNode
  }
  return false
}

/** Live widget 挂载：element 已带 `.vsidian-link-icon`（及调用方 data 标记）。 */
export function mountLiveLinkIcon(
  element: HTMLElement,
  spec: ActiveIconSpec,
  context?: LinkIconRequestContext,
): void {
  registerIcon(element, spec, context)
}

/**
 * Reading 内容图标注入（须在块挂载、资源预备之后调用——避免内容管理器把
 * 图标 img 当作正文图片接管）。幂等：已有图标或处于图标内的锚点跳过；
 * 纯图片链接（标签内只有 img）、页内锚点、危险/不支持协议、双链本文件
 * 锚点不生成图标。图标插入锚点首位且不含文本，锚点 textContent 保持原样。
 */
export function hydrateReadingLinkIcons(root: ParentNode, context?: LinkIconRequestContext): void {
  const anchors: Element[] = []
  if (root instanceof Element && root.matches('a[href]')) {
    anchors.push(root)
  }
  for (const anchor of root.querySelectorAll('a[href]')) {
    anchors.push(anchor)
  }
  for (const anchor of anchors) {
    if (isOwnedLinkIconNode(anchor)) {
      continue
    }
    if (anchor.firstElementChild !== null && isOwnedLinkIconNode(anchor.firstElementChild)) {
      continue
    }
    const href = anchor.getAttribute('href')?.trim() ?? ''
    if (href === '') {
      continue
    }
    const wikilink = anchor.classList.contains('vsidian-wikilink')
    if (!wikilink) {
      const hasImage = anchor.querySelector('img') !== null
      if (hasImage && (anchor.textContent ?? '').trim() === '') {
        continue
      }
    }
    const spec = classifyLinkIcon(href, { wikilink })
    if (spec.kind === 'none') {
      continue
    }
    const icon = document.createElement('span')
    icon.className = LINK_ICON_CLASS
    icon.setAttribute('aria-hidden', 'true')
    registerIcon(icon, spec, context)
    anchor.insertBefore(icon, anchor.firstChild)
  }
}

/** 重新应用当前设置到 root 内全部已注册图标（设置切换/初始化后调用）。 */
export function refreshLinkIconsIn(root: ParentNode): void {
  for (const el of root.querySelectorAll<HTMLElement>(`.${LINK_ICON_CLASS}`)) {
    const state = states.get(el)
    if (state !== undefined) {
      applyIconElement(el, state)
    }
  }
}

/** 失效本地无后缀 stat 缓存并重查（磁盘结构变动或手动刷新时调用）。 */
export function invalidateLocalLinkIcons(root?: ParentNode): void {
  localStatPromises.clear()
  localPending.clear()
  const scope = root ?? (typeof document !== 'undefined' ? document : undefined)
  if (scope === undefined) {
    return
  }
  for (const el of scope.querySelectorAll<HTMLElement>(`.${LINK_ICON_CLASS}`)) {
    const state = states.get(el)
    if (state !== undefined && state.spec.kind === 'local' && state.spec.mode === 'pending') {
      state.localRequested = false
      state.localSettled = false
      applyIconElement(el, state)
    }
  }
}

/** 手动刷新失效：清本地 stat 缓存并重试此前失败的网络站点图标来源。 */
export function invalidateLinkIcons(root?: ParentNode): void {
  for (const [key, entry] of webOriginCache) {
    if (entry.status === 'fail') {
      webOriginCache.delete(key)
    }
  }
  invalidateLocalLinkIcons(root)
  const scope = root ?? (typeof document !== 'undefined' ? document : undefined)
  if (scope !== undefined) {
    refreshLinkIconsIn(scope)
  }
}

/** 绘制层探针采集：统计活动视图容器内实际可见的链接前置图标分类计数。 */
export function collectLinkIconsPaint(root: ParentNode | null | undefined): LinkIconsPaintProbe {
  const counts: LinkIconsPaintProbe = { visible: 0, localImages: 0, webImages: 0, webFallbacks: 0 }
  if (!root) {
    return counts
  }
  for (const el of root.querySelectorAll<HTMLElement>(`.${LINK_ICON_CLASS}`)) {
    if (!states.has(el) || el.hidden || getComputedStyle(el).display === 'none') {
      continue
    }
    const rect = el.getBoundingClientRect()
    if (rect.width <= 0 || rect.height <= 0) {
      continue
    }
    counts.visible++
    const child = el.firstElementChild
    if (child?.localName === 'img') {
      if (child.hasAttribute('data-icon')) {
        counts.localImages++
      } else {
        counts.webImages++
      }
    } else if (child?.localName === 'svg') {
      counts.webFallbacks++
    }
  }
  return counts
}

/** 宿主明暗主题热同步：切换明暗主题时按新主题命中缓存或补拉站点图标。 */
export function applyLinkIconTheme(theme?: WebSiteIconTheme): void {
  const next = theme ?? detectDocumentTheme()
  if (currentWebTheme === next) {
    return
  }
  currentWebTheme = next
  if (typeof document !== 'undefined') {
    refreshLinkIconsIn(document)
  }
}

/**
 * 应用设置快照/变更（link.icons / link.webIcons；缺键回默认 true）。
 * 关闭总开关/站点图标开关立即隐藏或回退地球并清空 webview 在途映射（宿主
 * 侧同时中止/清缓存）；恢复开启后立即重新呈现/按需请求（宿主缓存命中）。
 */
export function applyLinkIconSettings(values: SettingsPayload | undefined, known = true): void {
  const nextIcons = values?.[LINK_ICONS_KEY] !== false
  const nextWeb = values?.[LINK_WEB_ICONS_KEY] !== false
  const previousIcons = iconsEnabled
  const previousWeb = webIconsEnabled
  iconsEnabled = nextIcons
  webIconsEnabled = nextWeb
  if (known) {
    settingsKnown = true
  }
  if (!nextWeb || nextWeb !== previousWeb) {
    // 站点图标能力关闭/切换：清空缓存与在途请求（关闭态零请求/零迟到）
    webGeneration++
    webPending.clear()
    webInflight.clear()
    webOriginCache.clear()
  } else if (previousIcons && !nextIcons) {
    // 仅总开关关闭：丢弃在途回包（恢复后不悬挂 loading），保留已成功图标
    // data URI 使再次开启时即时重现；清除失败负缓存待恢复后重取。
    webGeneration++
    webPending.clear()
    webInflight.clear()
    for (const [key, entry] of webOriginCache) {
      if (entry.status === 'fail') {
        webOriginCache.delete(key)
      }
    }
  }
  if (typeof document !== 'undefined') {
    refreshLinkIconsIn(document)
  }
}

/** 宿主结果路由（顶层 linkIcon.*.result 或 refEdit.push 内层结果同入口）。 */
export function handleLinkIconHostMessage(message: {
  kind: string
  reqId?: unknown
  ok?: unknown
  iconSrc?: unknown
  targetKind?: unknown
  name?: unknown
}): boolean {
  if (message.kind === 'linkIcon.local.result') {
    if (typeof message.reqId !== 'number') {
      return false
    }
    const resolve = localPending.get(message.reqId)
    if (resolve === undefined) {
      return false
    }
    localPending.delete(message.reqId)
    if (message.ok === true && (message.targetKind === 'file' || message.targetKind === 'dir') &&
        typeof message.name === 'string' && message.name !== '') {
      resolve({ targetKind: message.targetKind, name: message.name })
    } else {
      resolve(null)
    }
    return true
  }
  if (message.kind === 'linkIcon.web.result') {
    if (typeof message.reqId !== 'number') {
      return false
    }
    const pending = webPending.get(message.reqId)
    if (pending === undefined) {
      return false
    }
    webPending.delete(message.reqId)
    const inflight = webInflight.get(pending.key)
    if (inflight === undefined || inflight.generation !== pending.generation) {
      return true
    }
    if (message.ok !== true || typeof message.iconSrc !== 'string') {
      settleWebInflight(pending.key, pending.generation, { status: 'fail' })
      return true
    }
    const src = message.iconSrc
    const generation = pending.generation
    const preload = new Image()
    preload.onload = (): void => {
      if (generation !== webGeneration) {
        return
      }
      settleWebInflight(pending.key, generation, { status: 'ok', iconSrc: src })
    }
    preload.onerror = (): void => {
      if (generation !== webGeneration) {
        return
      }
      settleWebInflight(pending.key, generation, { status: 'fail' })
    }
    preload.src = src
    return true
  }
  return false
}

/** 测试/宿主重载清理（仅单元测试重置模块单例状态；生产不调用）。 */
export function resetLinkIconRuntimeForTests(): void {
  iconsEnabled = LINK_ICONS_DEFAULT
  webIconsEnabled = LINK_WEB_ICONS_DEFAULT
  settingsKnown = false
  currentWebTheme = undefined
  requestSeq = 0
  webGeneration = 0
  localStatPromises.clear()
  localPending.clear()
  webOriginCache.clear()
  webInflight.clear()
  webPending.clear()
  fileIconsModule = undefined
  fileIconsPromise = undefined
}
