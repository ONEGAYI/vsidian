// #569（T04）文档样式装载器（webview 层）：CSSOM 解析适配 + head 产物
// 生命周期（ADR-0019 决定 3/4）。
//
// - **b2 产物**：全文 <style> 收集（shared/docStyle 纯逻辑）→ CSSOM
//   解析为规则树 → shared 改写核心 → 单一 <style> 挂 document.head
//   **末尾**（决策点 2：文档后置——实测片段在前时同特异性文档胜，
//   就近直觉；snippetLoader 的片段链契约零改写）。观测属性
//   data-vsidian-doc-style="<docScope>"（样式契约条目同源）。
// - **生命周期**：DocStyleRegistry 按 docScope 键引用计数——同一 B 的
//   多实例共享同一产物（acquire/release 配对，归零移除元素，释放后
//   无残留规则）。DocumentStyleBinding 是一个视图侧句柄：sync 随全文
//   源文更新（Live 经 ViewPlugin 事务驱动；Reading/嵌入经 render 驱动），
//   dispose 释放。装载不依赖样式块 DOM 在场——虚拟化卸载/离屏/源码
//   显形不触碰本产物（探针 M6/M8 证据）。
// - **CSSOM 不可用降级**：不装载（安全方向——无样式而非泄漏样式；
//   规格口径「样式失配不提示错误」，装载失败无用户可见提示面）。
// - 解析容错：replaceSync 对非法 CSS 不抛（引擎按原生规则丢弃坏规则）；
//   真抛异常（理论不可达）时同样拒收该批产物。
import {
  collectDocumentStyles,
  DOC_SCOPE_ATTR,
  NATIVE_EMBED_BASE_ATTR,
  NATIVE_EMBED_SCOPE_ATTR,
  rewriteDocStyleRuleTree,
  type DocStyleRule,
  type DocStyleSource,
} from '../shared/docStyle'
import { needsDocumentBaseResolution, rewriteCssUrls, scanCssUrls } from '../shared/htmlResource'
import type { HtmlResourceOutcome } from './htmlResourceHub'

/** head 产物 style 元素的观测属性名（样式契约 doc-style-injection 条目同源） */
export const DOC_STYLE_ELEMENT_ATTR = 'data-vsidian-doc-style'

/**
 * #570（T05）文档样式的资源解析端口：订阅一个相对 URL 的解析结果。
 * 产物 url()/@import/@font-face 的来源文档基准由此端口携带（主文档 = A
 * 面板 hub 订阅；嵌入 = 以 B fsPath 订阅——宿主按 B 目录解析）。
 */
export interface DocStyleResourcePort {
  subscribe(raw: string, apply: (outcome: HtmlResourceOutcome) => void): () => void
}

/** 原样保留的 at-rule 头前缀（无选择器语义可隔离——矩阵见 shared/docStyle 模块头） */
const RAW_AT_PREFIXES = ['@keyframes', '@font-face', '@import', '@property', '@charset', '@namespace']

/** CSSRule → DocStyleRule 数据投影（鸭子判定：不依赖可被 minify 改写的 constructor.name） */
function adaptCssRule(rule: CSSRule): DocStyleRule {
  const raw = rule as unknown as Record<string, unknown>
  if (typeof raw['selectorText'] === 'string') {
    const style = raw['style'] as { cssText?: string } | undefined
    return {
      selectorText: raw['selectorText'],
      declarations: style?.cssText ?? '',
      cssRules: adaptCssRules(raw['cssRules'] as CSSRuleList | undefined),
    }
  }
  const cssText = rule.cssText
  const braceAt = cssText.indexOf('{')
  const head = (braceAt >= 0 ? cssText.slice(0, braceAt) : cssText).trim()
  if (head.startsWith('@')) {
    if (RAW_AT_PREFIXES.some((p) => head.startsWith(p))) {
      return { rawCssText: cssText }
    }
    // CSSOM 已识别的分组一律递归（含 @scope）：未知规则也不能借整条
    // raw 透传让内层选择器绕过 docScope。keyframes 等无正文选择器规则
    // 已由上方明确矩阵接走，不把关键帧的百分比误当成正文选择器。
    if (raw['cssRules'] !== undefined) {
      return { groupHead: head, cssRules: adaptCssRules(raw['cssRules'] as CSSRuleList | undefined) }
    }
    return { rawCssText: cssText } // 无子规则的未知 at-rule：保留原生声明语义
  }
  // 裸声明规则（CSSNestedDeclarations：嵌套/组块内无选择器的声明——
  // 语义 = 父选择器的声明，`& { … }` 形态）。空 selectorText 标记，
  // rewriteGroup 按父链展开；无父（理论不可达——顶层裸声明被引擎丢弃）
  // 按原样文本保守输出。
  const style = raw['style'] as { cssText?: string } | undefined
  if (braceAt < 0 && style?.cssText) {
    return { selectorText: '', declarations: style.cssText }
  }
  return { rawCssText: cssText }
}

function adaptCssRules(rules: CSSRuleList | undefined): DocStyleRule[] | undefined {
  if (rules === undefined || rules === null || rules.length === 0) {
    return undefined
  }
  return Array.from(rules, adaptCssRule)
}

/** CSSOM 解析能力探测（缺 DOM/CSSOM 环境按不可装载降级） */
function parseSheet(cssText: string): { rules: readonly DocStyleRule[]; custom: CSSStyleDeclaration } | null {
  if (typeof CSSStyleSheet !== 'function' || typeof document !== 'object' || document === null) {
    return null
  }
  try {
    const sheet = new CSSStyleSheet()
    sheet.replaceSync(cssText)
    const custom = document.createElement('span').style
    const visit = (rules: CSSRuleList): void => {
      for (const rule of rules) {
        const { style, cssRules } = rule as CSSStyleRule
        if (style) for (const name of Array.from(style)) {
          if (name.startsWith('--')) custom.setProperty(name, 'initial')
        }
        if (cssRules) visit(cssRules)
      }
    }
    visit(sheet.cssRules)
    return { rules: adaptCssRules(sheet.cssRules) ?? [], custom }
  } catch {
    return null // 拒收（理论不可达：replaceSync 对非法 CSS 容错不抛）
  }
}

/**
 * 一段文档样式源文的 b2 改写产物（CSSOM 解析 → 规则树 → shared 纯变换）。
 * 不可解析/无规则返回空串（调用侧据此移除产物元素）。
 * #570（T05）：resources 提供已解析的 URL 映射——相对 url()/@import/
 * @font-face 目标替换为 webview 可装载地址；映射缺席保持原文（未解析/
 * 失败不编造，浏览器按原生语义失败）。
 */
export function rewriteDocumentStyleCss(
  cssText: string,
  docScope: string,
  resources?: { get(raw: string): string | null },
): string {
  return compileDocumentStyle(cssText, docScope, resources).css
}

function compileDocumentStyle(
  cssText: string, docScope: string, resources?: { get(raw: string): string | null },
): { css: string; customNames: readonly string[] } {
  if (cssText.trim() === '') {
    return { css: '', customNames: [] }
  }
  const parsed = parseSheet(cssText)
  if (parsed === null || parsed.rules.length === 0) {
    return { css: '', customNames: [] }
  }
  const customNames = Array.from(parsed.custom)
  let scoped = rewriteDocStyleRuleTree(parsed.rules, docScope)
  if (parsed.custom.length > 0) {
    // `all` does not reset custom properties. Clear every name declared by this
    // document, including conditional rules that need not match at mount time.
    scoped += `\n:where([${DOC_SCOPE_ATTR}="${docScope}"] [${NATIVE_EMBED_SCOPE_ATTR}] > [${NATIVE_EMBED_BASE_ATTR}]) { ${parsed.custom.cssText} }`
  }
  if (resources === undefined) {
    return { css: scoped, customNames }
  }
  const css = rewriteCssUrls(scoped, (token) => {
    if (!needsDocumentBaseResolution(token.url)) {
      return null // 直连/自足/片段：保持原文
    }
    const resolved = resources.get(token.url)
    if (resolved === null) {
      return null // 未解析/失败：保持原文
    }
    // 重装为引号形态（解析地址可能含 '?' 等——引号形态最稳）
    return token.form === 'import-string' ? `"${resolved}"` : `url("${resolved}")`
  })
  return { css, customNames }
}

/** A boxless inheritance boundary. Keep editor/theme styles from outside the
 * native block, not author styles inherited through that block's DOM. */
export function mountNativeEmbedStyleBoundary(host: HTMLElement): { root: HTMLElement; dispose(): void } {
  const root = document.createElement('div')
  host.setAttribute(NATIVE_EMBED_SCOPE_ATTR, '')
  root.setAttribute(NATIVE_EMBED_BASE_ATTR, '')
  const reset = 'all: initial; display: contents;'
  root.setAttribute('style', reset)
  host.append(root)
  let disposed = false
  let frame = 0
  let observer: MutationObserver | undefined
  const refresh = (): void => {
    frame = 0
    const owner = host.parentElement?.closest(`[${DOC_SCOPE_ATTR}]`)
    const base = owner?.parentElement
    if (!owner || !base || !host.isConnected) return
    const probe = document.createElement('span')
    base.append(probe)
    try {
      // Native CSS computes the inherited subset; no hand-maintained property
      // list. Both probes have no box and force their non-inherited CSS to initial.
      probe.style.cssText = 'all: initial !important; display: none !important; direction: ltr !important;'
      const css = getComputedStyle(probe)
      const names = Array.from(css)
      const initial = new Map(names.map(name => [name, css.getPropertyValue(name)]))
      probe.style.cssText = 'all: unset !important; display: none !important; direction: inherit !important;'
      const inherited = getComputedStyle(probe)
      const next = document.createElement('span').style
      const scope = owner.getAttribute(DOC_SCOPE_ATTR)!
      const customNames = new Set(documentStyleRegistry.customPropertyNames(scope))
      for (let node = host.parentElement; node && node !== base; node = node.parentElement) {
        for (const name of Array.from(node.style)) {
          if (name.startsWith('--')) customNames.add(name)
        }
      }
      for (const name of Array.from(inherited)) {
        const value = inherited.getPropertyValue(name)
        if (!name.startsWith('--') && value !== initial.get(name)) next.setProperty(name, value)
      }
      // `all` expressly excludes direction, even when the baseline computes to ltr.
      next.setProperty('direction', inherited.direction)
      for (const name of customNames) next.setProperty(name, inherited.getPropertyValue(name) || 'initial')
      const style = `${reset} ${next.cssText}`
      if (root.getAttribute('style') !== style) root.setAttribute('style', style)
    } finally {
      probe.remove()
    }
  }
  const schedule = (): void => {
    if (!disposed && frame === 0) frame = requestAnimationFrame(refresh)
  }
  queueMicrotask(() => {
    if (disposed || !host.isConnected) return
    refresh()
    observer = new MutationObserver(schedule)
    observer.observe(document.head, { subtree: true, childList: true, characterData: true, attributes: true })
    const base = host.parentElement?.closest(`[${DOC_SCOPE_ATTR}]`)?.parentElement
    for (let node = base; node; node = node.parentElement) observer.observe(node, { attributes: true })
    document.head.addEventListener('load', schedule, true)
    window.addEventListener('resize', schedule)
  })
  return { root, dispose: () => {
    disposed = true
    if (frame !== 0) cancelAnimationFrame(frame)
    observer?.disconnect()
    document.head.removeEventListener('load', schedule, true)
    window.removeEventListener('resize', schedule)
  } }
}

interface RegistryEntry {
  docScope: string
  refCount: number
  styleEl: HTMLStyleElement | null
  /** 改写 memo（同源文重挂免重复改写——多实例/滚动回收的重复 sync） */
  lastInput: string
  lastOutput: string
  customNames: readonly string[]
  /** #570（T05）资源状态（按 docScope 共享——同一 B 多实例共享产物与解析） */
  resourceMap: Map<string, string>
  resourceFailed: Set<string>
  /** 资源订阅表（raw → 退订句柄；#576 评审 P2）：订阅期间**持续保留**
   *  ——成功回调不删（hub 的失效重取经同一 listener 再回调，删了即泄漏
   *  且失效链路断）；release 归零时全部退订（迟到结果按无条目丢弃） */
  resourceSubs: Map<string, () => void>
  /** 资源代次（映射变化推进——memo 连同计入，结果到达触发重渲染） */
  resourceGen: number
  /** 已渲染产物对应的资源代次（memo 的一部分） */
  renderedGen: number
  /** 最近一次提供端口的 binding 传入（同 scope 身份等价，latest-wins） */
  resourcePort: DocStyleResourcePort | null
}

/**
 * 文档样式装载注册表（模块级单例）：按 docScope 键持有产物元素与引用
 * 计数。acquire/release 由 DocumentStyleBinding 配对调用；同一键的多
 * 视图实例（同一 B 的嵌入卡 + 悬停浮层 + 内部 Live）共享同一元素。
 */
class DocStyleRegistry {
  private readonly entries = new Map<string, RegistryEntry>()

  acquire(docScope: string): void {
    const entry = this.entries.get(docScope)
    if (entry) {
      entry.refCount++
      return
    }
    this.entries.set(docScope, {
      docScope,
      refCount: 1,
      styleEl: null,
      lastInput: '',
      lastOutput: '',
      customNames: [],
      resourceMap: new Map(),
      resourceFailed: new Set(),
      resourceSubs: new Map(),
      resourceGen: 0,
      renderedGen: 0,
      resourcePort: null,
    })
  }

  customPropertyNames(docScope: string): readonly string[] {
    return this.entries.get(docScope)?.customNames ?? []
  }

  release(docScope: string): void {
    const entry = this.entries.get(docScope)
    if (!entry) {
      return
    }
    if (--entry.refCount > 0) {
      return
    }
    for (const unsub of entry.resourceSubs.values()) {
      unsub() // 订阅全退（含已完成的——#576 评审 P2：完成后不删句柄）；退订后迟到结果按无条目丢弃
    }
    entry.resourceSubs.clear()
    entry.styleEl?.remove()
    entry.styleEl = null
    this.entries.delete(docScope)
  }

  /** 按源文批次更新产物（sources 为按源码顺序收集的 style 内容）。
   *  #570（T05）port 由 binding 传入（同 scope 身份等价，latest-wins）；
   *  产物改写消费 entry 的资源映射，改写后对缺失映射的相对目标发起订阅。 */
  update(docScope: string, sources: readonly DocStyleSource[], port?: DocStyleResourcePort | null): void {
    const entry = this.entries.get(docScope)
    if (!entry) {
      return // 未 acquire（调用序异常）——保守丢弃
    }
    if (port !== undefined && port !== null) {
      entry.resourcePort = port
    }
    const input = sources.map((s) => s.css).join('\n')
    if (input !== entry.lastInput || entry.resourceGen !== entry.renderedGen) {
      // memo 命中判定含资源代次：映射变化触发重渲染（产物文本依赖映射）
      const { css: output, customNames } = compileDocumentStyle(input, docScope, {
        get: (raw) => entry.resourceMap.get(raw) ?? null,
      })
      entry.lastInput = input
      entry.lastOutput = output
      entry.customNames = customNames
      entry.renderedGen = entry.resourceGen
      if (output === '') {
        entry.styleEl?.remove()
        entry.styleEl = null
      } else {
        if (entry.styleEl === null) {
          const el = document.createElement('style')
          el.setAttribute(DOC_STYLE_ELEMENT_ATTR, docScope)
          document.head.appendChild(el) // 末尾追加（决策点 2：文档后置）
          entry.styleEl = el
        }
        entry.styleEl.textContent = output
      }
      this.subscribeMissingResources(entry, input)
    }
  }

  /** 产物内缺失映射且**无既有订阅**的相对目标发起订阅（去重：map/
   *  failed/subs 三查——已订阅的 raw 由 hub 失效链路经同一 listener 重取，
   *  重复 subscribe 会累积监听器）。登记先于 subscribe：端口可能同步回调
   *  （hub 缓存命中形态），回调守卫依赖订阅表在场。 */
  private subscribeMissingResources(entry: RegistryEntry, input: string): void {
    const port = entry.resourcePort
    if (port === null) {
      return // 无端口（未装配/测试直驱）：不请求，产物保持原文（降级方向）
    }
    for (const token of scanCssUrls(input)) {
      if (token.url === '' || !needsDocumentBaseResolution(token.url)) {
        continue
      }
      const raw = token.url
      if (entry.resourceMap.has(raw) || entry.resourceFailed.has(raw) || entry.resourceSubs.has(raw)) {
        continue
      }
      // 先占位再 subscribe（#576 评审 P2）：同步回调（缓存命中）到达时
      // 订阅表已在场；subscribe 返回后替换为真实退订句柄
      const placeholder: () => void = () => undefined
      entry.resourceSubs.set(raw, placeholder)
      const unsub = port.subscribe(raw, (outcome) => {
        // 迟到守卫：release 后 entry 已删除（订阅表已全退）——结果丢弃
        if (this.entries.get(entry.docScope) !== entry) {
          return
        }
        if (outcome.ok) {
          entry.resourceMap.set(raw, outcome.url)
          entry.resourceGen++
          this.render(entry)
        } else {
          entry.resourceFailed.add(raw) // 失败登记：不重试风暴；文本保持原文
        }
      })
      if (entry.resourceSubs.get(raw) === placeholder) {
        entry.resourceSubs.set(raw, unsub)
      }
    }
  }

  /** 按当前输入与映射重渲染产物（资源结果/失效驱动） */
  private render(entry: RegistryEntry): void {
    const { css: output, customNames } = compileDocumentStyle(entry.lastInput, entry.docScope, {
      get: (raw) => entry.resourceMap.get(raw) ?? null,
    })
    entry.lastOutput = output
    entry.customNames = customNames
    entry.renderedGen = entry.resourceGen
    if (output === '') {
      entry.styleEl?.remove()
      entry.styleEl = null
      return
    }
    if (entry.styleEl === null) {
      const el = document.createElement('style')
      el.setAttribute(DOC_STYLE_ELEMENT_ATTR, entry.docScope)
      document.head.appendChild(el)
      entry.styleEl = el
    }
    entry.styleEl.textContent = output
  }

  /**
   * #570（T05）失效通知（image.invalidate 广播的 CSS 资源面）：命中的 raw
   * 清映射/清失败登记并重渲染（回退原文——删除语义下旧地址立即失效），
   * 随后对缺失映射重新订阅（新代次 URI）。
   */
  notifyResourceInvalidate(srcs: readonly string[]): void {
    const set = new Set(srcs)
    for (const entry of this.entries.values()) {
      let touched = false
      for (const raw of set) {
        if (entry.resourceMap.delete(raw)) {
          touched = true
        }
        if (entry.resourceFailed.delete(raw)) {
          touched = true
        }
      }
      if (!touched) {
        continue
      }
      entry.resourceGen++
      this.render(entry)
      this.subscribeMissingResources(entry, entry.lastInput)
    }
  }

  /** 手动刷新（refresh.invalidated）：全部条目失效重取（新代次戳 URI） */
  invalidateAllResources(): void {
    const raws = new Set<string>()
    for (const entry of this.entries.values()) {
      for (const raw of entry.resourceMap.keys()) {
        raws.add(raw)
      }
      for (const raw of entry.resourceFailed) {
        raws.add(raw)
      }
    }
    if (raws.size > 0) {
      this.notifyResourceInvalidate([...raws])
    }
  }

  /** 测试/诊断观测：当前在场键集（产物元素挂载态） */
  activeScopes(): string[] {
    return [...this.entries.entries()].filter(([, e]) => e.styleEl !== null).map(([k]) => k)
  }
}

export const documentStyleRegistry = new DocStyleRegistry()

/**
 * 一个文档视图的文档样式装载句柄：构造占键（acquire），sync 随全文源文
 * 更新产物（文本与树均未变时零成本短路），dispose 释放（多实例共享时
 * 引用递减，归零移除产物）。Live 经 docStyleViewPlugin 装配（主文与
 * 嵌入内部 Live）；Reading/嵌入 Reading 经 render/clear 驱动。
 * #570（T05）：resourcePort 携带来源文档身份（主文档 A / 嵌入 B）——
 * 产物内相对 url()/@import/@font-face 经此订阅解析（同 scope 多实例
 * 共享产物与解析，latest-wins）。
 */
export class DocumentStyleBinding {
  private released = false
  private lastText: string | null = null
  private lastTree: unknown = undefined

  constructor(
    readonly docScope: string,
    private readonly resourcePort?: DocStyleResourcePort | null,
  ) {
    documentStyleRegistry.acquire(docScope)
  }

  /**
   * 全文同步：收集（shared 纯逻辑；树缺席或与文本长度不符时独立全文
   * parse——Lezer 增量解析的坐标安全前提）后更新产物。text 与 tree
   * 引用均未变时短路（解析推进换树引用会触发重收集）。
   */
  sync(text: string, tree?: import('@lezer/common').Tree | null): void {
    if (this.released) {
      return
    }
    const currentTree = tree ?? null
    if (text === this.lastText && currentTree === this.lastTree) {
      return
    }
    this.lastText = text
    this.lastTree = currentTree
    const usable = tree !== undefined && tree !== null && tree.length === text.length ? tree : null
    documentStyleRegistry.update(this.docScope, collectDocumentStyles(text, usable), this.resourcePort)
  }

  dispose(): void {
    if (this.released) {
      return
    }
    this.released = true
    documentStyleRegistry.release(this.docScope)
    this.lastText = null
    this.lastTree = undefined
  }
}
