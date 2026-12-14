// #351 T02 页面 SDK 浏览器夹具：装配**生产** WebviewSyncController 与
// **生产**装载器（src/webview/addonPageLoader——与生产 main.js 同源），
// 按键只由浏览器键盘/CDP IME 发起：
// - 编辑器扩展挂载槽 = 生产路径 controller.reconfigureAddonExtensions →
//   liveInstance 扩展数组末尾的附加组件 Compartment 空槽（V02 放行结论
//   的生产缺口已闭合，不再由夹具自建槽）；
// - 装载器与夹具共享同一份 @codemirror/* 命名空间（页面 bundle 单实例）；
// - 组件产物（.build/test-addon/dist）经本地 http 服务提供——装载器用
//   真实 URL 驱动 <script>/<link>，与真宿主 asWebviewUri 地址同机制；
// - 夹具扮演宿主角色：收集组件通道请求，由测试脚本决定回执（迟到回执
//   拒收、正常回执送达都经此驱动）。
import 'katex/dist/katex.min.css'
import * as cmState from '@codemirror/state'
import * as cmView from '@codemirror/view'
import * as cmLanguage from '@codemirror/language'
import { EditorView, keymap } from '@codemirror/view'
import { defaultKeymap } from '@codemirror/commands'
import { WebviewSyncController } from '../../src/webview/syncController'
import { graphicSvgCountByOwner } from '../../src/webview/graphicRenderers'
import { setHeadingFolds } from '../../src/webview/headingFold'
import { installRendererSources } from '../../src/webview/rendererSources'
import { addonCm6LanguageSubset, installAddonPageLoader, type AddonPageLoaderHandle } from '../../src/webview/addonPageLoader'
import { setAddonRenderersBridge, type AddonRenderersOutboundMessage } from '../../src/webview/addonRenderers'
import { setThemeEnvironmentHub } from '../../src/webview/addonThemeEnvironment'
import { resolveActiveTheme } from '../../src/shared/addonThemes'
import type { RendererThemeSelectionContext } from '../../src/shared/addonRenderers'
import { AddonRendererService } from '../../src/host/addons/addonRendererService'
import type { AddonRendererStoreV1 } from '../../src/shared/addonRenderers'
import type { AddonChannelOutcome, AddonLoadOutcome, AddonPageOutbound, AddonUnloadOutcome } from '../../src/shared/addonPage'
import '../../src/webview/main.css'

const hostMessages: unknown[] = []
const controller = new WebviewSyncController({
  postMessage(message) {
    hostMessages.push(message)
    ;(window as unknown as Record<string, unknown>)['__lastHostMessage'] = message
  },
  getState() {
    return undefined
  },
  setState() {},
})

const findView = () => EditorView.findFromDOM(document.querySelector('.cm-editor')!)

const outbound: AddonPageOutbound[] = []
// #358 T09 渲染提供者桥（与生产 main.ts 同款装配：先桥后装载器，SDK
// renderers 面后端；候选上报进宿主角色收件箱，测试脚本经 hostRendererStep
// 消费）
const rendererOutbox: AddonRenderersOutboundMessage[] = []
const addonRenderers = setAddonRenderersBridge((message) => rendererOutbox.push(message))
// #546 T07 主题环境 hub（与生产 main.ts 同款装配：页面级单例进装载器 env）
const themeEnvironment = setThemeEnvironmentHub({ dark: false, highContrast: false })
const loader: AddonPageLoaderHandle = installAddonPageLoader({
  page: 'editor',
  cm6: { state: cmState, view: cmView, language: addonCm6LanguageSubset(cmLanguage) },
  // 生产槽路径：装载器 → controller → liveInstance 的附加组件
  // Compartment（与生产 main.ts 装载点同一装配）
  attachExtensions: (extension) => {
    controller.reconfigureAddonExtensions(extension)
  },
  send: (message) => outbound.push(message),
  addonRenderers,
  themeEnvironment,
})
// #358 T09：控制器订阅生效表变化（热切换：动态语言集/所有权扫描/live
// 效应/阅读重渲染——生产 attachAddonRenderers 同款）
controller.attachAddonRenderers()

/** 宿主回执直发（window API 与内部放行共用；可任意迟到——装载器拒收
 *  旧代次/已终结请求） */
function replyChannelRequestDirect(requestId: string, outcome: AddonChannelOutcome): void {
  const [addonId, generation] = requestId.split('#')
  loader.handleDirective({
    type: 'addon.channel.reply',
    addonId,
    generation: Number(generation),
    requestId,
    outcome,
  })
}

// 生产装配：附加组件槽由 liveInstance 扩展数组自带（Compartment 空槽），
// 夹具不再注入槽——与生产 main.ts 的 mount 参数形态一致
controller.mount(document.getElementById('app')!, [keymap.of(defaultKeymap)])

// #358 T09 宿主角色：真实渲染服务实例（内存持久层——批次幂等/首选/选择
// 纯逻辑与生产同一实现；测试脚本经 hostRendererStep 驱动）
let rendererStoreData: unknown
/** #546 T07 宿主角色主题目录（测试脚本经 setThemeCatalog 注入） */
const themeCatalog: Array<{ addonId: string; themeId: string; themeRef: string; label: { en: string }; rendererId: string; providerId: string; languages: string[] }> = []
const rendererHost = new AddonRendererService({
  persistence: {
    read: () => rendererStoreData,
    write: async (value) => {
      rendererStoreData = value
      return true
    },
  },
  log: () => {},
})

/** 夹具扮演宿主：组件通道请求记录（测试脚本回执驱动） */
const channelRequests: Array<{ requestId: string; topic: string; payload: unknown; addonId: string; generation: number }> = []
const collectOutbound = () => {
  for (const message of outbound.splice(0)) {
    if (message.type === 'addon.channel.request') {
      channelRequests.push({
        requestId: message.requestId,
        topic: message.topic,
        payload: message.payload,
        addonId: message.addonId,
        generation: message.generation,
      })
    }
  }
}

const referenceMounts: string[] = []
const referenceReleases: string[] = []
Object.assign(window, {
  referenceMounts: () => referenceMounts.length,
  releasedReferences: () => referenceReleases.map(id => referenceMounts.indexOf(id)),
  jumpToReference: (anchor: number) => findView()!.dispatch({ selection: { anchor }, scrollIntoView: true }),
  foldReference: (heading?: number) => setHeadingFolds(findView()!, new Set(heading === undefined ? [] : [heading])),
  rendererPaint() {
    controller.handleHostMessage({ kind: 'view.state.request' })
    return hostMessages.at(-1)
  },
  mountReferenceChild(container: HTMLElement) {
    return controller.mountAddonRefEmbed({
      subRoot: container.appendChild(document.createElement('div')), occurrence: 'addon-ref-1',
      sourceDocUri: '', targetText: 'example', addonSource: { instanceId: 'main', sourceFsPath: '' },
      onFirstOutcome: () => {},
    })
  },
  // #796 只替换跨进程传输；真实浏览器中的授权动作、来源与退场仍走生产路径。
  installReferenceProbe() {
    const id = 'fixture.graph'
    const sources = installRendererSources(message => {
      if (message.kind === 'rendererSource.bind') {
        sources.receive({ kind: 'rendererSource.bound', id: message.id, token: 'fixture' })
      } else if (message.kind === 'rendererSource.access') {
        sources.receive({ kind: 'rendererSource.result', id: message.id, reqId: message.reqId,
          result: message.action === 'request' ? { status: 'allowed', data: 'QQ==' } : { status: 'permission-required' } })
      } else if (message.kind === 'rendererSource.execute') {
        sources.receive({ kind: 'rendererSource.executed', id: message.id, reqId: message.reqId,
          result: message.command.action === 'request' ? { status: 'ok', diagnostics: [], outputs: [] }
            : { status: 'permission-required', diagnostics: [] } })
      }
    })
    const refs = sources.forAddon(id, 1, () => true)
    const execution = sources.executionFor(id, 1, () => true)
    type Draw = (host: HTMLElement) => void
    let nextDraw: { ready: Promise<Draw | undefined>; label?: Node } | undefined
    Object.assign(window, {
      invalidateReference: (index: number) => sources.receive({ kind: 'rendererSource.invalidate', id: referenceMounts[index] }),
      holdNextReferenceDraw(label?: Node) {
        let release!: (draw?: Draw) => void
        const ready = new Promise<Draw | undefined>(resolve => { release = resolve })
        nextDraw = { ready, label }
        return release
      },
    })
    addonRenderers.register(id, 1, {
      rendererId: 'graph', label: 'Probe', languages: ['t09draw'], modes: ['live', 'reading'], exportFormats: [], usesSource: true,
      release(_container, { source }) {
        if (source) referenceReleases.push(source.id)
      },
      mount(container, _code, { source }) {
        // 缩略图的临时取样没有正文来源，不计入编辑器的挂载次数。
        if (source) referenceMounts.push(source.id)
        // 模拟 Block Renderers：来源失效即清空，异步取回缓存分区后才显示图形。
        refs.onDidInvalidate(source!, () => container.replaceChildren())
        const gate = nextDraw
        nextDraw = undefined
        if (gate?.label) container.append(gate.label)
        void refs.cachePartition!(source!).then(async () => {
          const draw = gate && await gate.ready
          if (draw) return draw(container)
          const image = document.createElement('img')
          image.alt = 't09draw'
          image.src = 'data:image/svg+xml,' + encodeURIComponent(
            '<svg xmlns="http://www.w3.org/2000/svg" width="96" height="32"><rect width="96" height="32" fill="navy"/></svg>')
          container.appendChild(image)
        })
        const button = document.createElement('button')
        button.id = 'request-resource'
        button.textContent = 'Request'
        button.addEventListener('click', async e => {
          const results = await Promise.all([refs.request(source!, '../outside.csv', e), refs.request(source!, '../outside.csv', e)])
          button.textContent = results.map(r => r.status).join('/')
        })
        container.appendChild(button)
        const run = document.createElement('button')
        run.id = 'request-execution'
        run.textContent = 'Run'
        run.addEventListener('click', async event => {
          const pending = execution.run(source!, { inputs: [], steps: [{ tool: 'draw', outputs: [] }] }, { event })
          const again = refs.request(source!, '../file', event)
          run.textContent = (await pending).status + '/' + (await again).status
        })
        container.appendChild(run)
      },
    })
    return id
  },
  initDoc(text: string) {
    controller.handleHostMessage({ kind: 'init', sessionId: 'v02-addon', docUri: 'file:///v02-addon.md', version: 1, text })
  },
  /** #354 T05 宿主角色落定循环：ack 在途请求并等待暂缓集 flush 出站，
   *  循环至本地输入完全落定（装载/断言前驱动——生产中宿主持续 ack，
   *  夹具无自动循环；暂缓输入经 flush 定时器出站，单次 ack 不够） */
  async settleInputs(): Promise<boolean> {
    const requests = () => hostMessages.filter(
      (message): message is { kind: 'edit.request'; seq: number; baseVersion: number } =>
        typeof message === 'object' && message !== null && (message as { kind?: string }).kind === 'edit.request',
    )
    for (let i = 0; i < 20; i++) {
      const pending = requests()
      if (pending.length > 0) {
        hostMessages.length = 0
        for (const request of pending) {
          controller.handleHostMessage({ kind: 'edit.ack', seq: request.seq, ok: true, version: request.baseVersion + 1 })
        }
      }
      // eslint-disable-next-line no-await-in-loop
      await new Promise((resolve) => setTimeout(resolve, 50))
      if (!controller.hasPendingLocalInput()) {
        return true
      }
    }
    return false
  },
  /** #354 T05 宿主角色 ack：确认全部未确认的 edit.request（ok，version =
   *  base + 1，逐条）——热切换落定链（onLocalInputSettled 冲刷挂起的组件
   *  扩展重配）在浏览器场景的驱动入口；组合链可能产生多条在途请求 */
  ackPendingEdits() {
    const requests = hostMessages.filter(
      (message): message is { kind: 'edit.request'; seq: number; baseVersion: number } =>
        typeof message === 'object' && message !== null && (message as { kind?: string }).kind === 'edit.request',
    )
    let last: number | null = null
    for (const request of requests) {
      controller.handleHostMessage({ kind: 'edit.ack', seq: request.seq, ok: true, version: request.baseVersion + 1 })
      last = request.seq
    }
    return last
  },
  async loadAddon(scriptUri: string, cssUri: string | null, generation: number): Promise<AddonLoadOutcome> {
    collectOutbound()
    const outcome = await loader.load({
      addonId: 'onegayi.vsidian-test-addon',
      generation,
      page: 'editor',
      scriptUri,
      cssUris: cssUri ? [cssUri] : [],
    })
    collectOutbound()
    return outcome
  },
  async unloadAddon(generation: number): Promise<AddonUnloadOutcome> {
    const outcome = await loader.unload('onegayi.vsidian-test-addon', generation)
    collectOutbound()
    return outcome
  },
  addonStats: () => loader.stats(),
  /** 取走累积的通道请求（宿主角色收件箱） */
  takeChannelRequests() {
    collectOutbound()
    return channelRequests.splice(0)
  },
  /** 宿主回执（可任意迟到——装载器负责拒收旧代次/已终结请求） */
  replyChannelRequest(requestId: string, outcome: AddonChannelOutcome) {
    replyChannelRequestDirect(requestId, outcome)
  },
  readEditor() {
    const view = findView()!
    const main = view.state.selection.main
    return { text: view.state.doc.toString(), head: main.head, from: main.from, to: main.to }
  },
  /** #354 T05 本地输入在途观测（守卫谓词透出——热切换收尾的诊断面） */
  pendingInput(): boolean {
    return controller.hasPendingLocalInput()
  },
  /** #354 T05 组件扩展重配挂起观测（true = 有意图等待落定冲刷） */
  pendingReconfigure(): boolean {
    return controller.hasPendingAddonReconfigure
  },
  /** 首字符标记的绘制层观测：元素计数 + 计算样式 + 几何 + 文本 */
  markInfo() {
    const marks = [...document.querySelectorAll<HTMLElement>('.vsa2-mark')]
    if (marks.length === 0) return { count: 0 }
    const first = marks[0]
    const style = getComputedStyle(first)
    const rect = first.getBoundingClientRect()
    return {
      count: marks.length,
      color: style.backgroundColor,
      text: first.textContent ?? '',
      rectWidth: rect.width,
      rectHeight: rect.height,
    }
  },
  dispatchProbeEvent() {
    document.dispatchEvent(new CustomEvent('vsa2-probe'))
  },
  /** 构造器身份观测：装载器注入的运行时即页面 bundle 的模块命名空间
   *  （esbuild 单实例去重）。跨实例兼容性由功能断言承担——若组件自带
   *  第二份 CM6，其 StateField/装饰无法接入本页视图（field 查询抛错、
   *  标记不绘制），套件的 pageerror 监听与绘制断言会暴露。 */
  /** #358 T09 宿主角色渲染表步进：消费候选上报（真实 AddonRendererService
   *  纯逻辑：批次分配/首选/确定性选择），按可用组件集求表并下发本页桥；
   *  返回表 JSON（测试脚本断言生效者）。preferred 传 null 清除该语言首选 */
  hostRendererStep(availableAddonIds: string[], preferred?: Array<[string, string | null]>): {
    version: number
    languages: Array<{ language: string; effective: string; source: string }>
    store: AddonRendererStoreV1
  } {
    for (const message of rendererOutbox.splice(0)) {
      rendererHost.registerProviders(message.payload.addonId, message.payload.providers)
    }
    if (preferred) {
      for (const [language, provider] of preferred) {
        rendererHost.setPreferred(language, provider)
      }
    }
    const table = rendererHost.effectiveTable((addonId) => availableAddonIds.includes(addonId))
    addonRenderers.applyTable(table)
    return { version: table.version, languages: [...table.languages], store: rendererHost.snapshot(() => true).store }
  },
  /** #358 T09 渲染容器观测（绘制层断言锚）：文档内 t09-box 的提供者/语言/
   *  模式/文本与计算背景色 + svg 按容器所有权分桶计数（#629：组件接管
   *  容器渲染出的 SVG 不误计入内置——与 view.state 探针同源单一事实源） */
  rendererPaintInfo() {
    const boxes = [...document.querySelectorAll<HTMLElement>('.t09-box')]
    const svgCounts = graphicSvgCountByOwner(document)
    return {
      boxes: boxes.filter((el) => el.isConnected).map((el) => ({
        renderer: el.getAttribute('data-t09-renderer'),
        language: el.getAttribute('data-t09-language'),
        mode: el.getAttribute('data-t09-mode'),
        text: el.textContent ?? '',
        color: getComputedStyle(el).backgroundColor,
        width: el.getBoundingClientRect().width,
      })),
      lateMarks: document.querySelectorAll('[data-t09-late]').length,
      releasedMarks: document.querySelectorAll('[data-t09-released]').length,
      builtinSvg: svgCounts.builtin,
      addonSvg: svgCounts.addon,
      mermaidStates: [...document.querySelectorAll<HTMLElement>('.vsidian-mermaid')].map((el) => el.getAttribute('data-vsidian-mermaid-state')),
    }
  },
  /** #358 T09 装载 T09 渲染夹具组件（addonId 与页面工厂声明一致） */
  async loadRendererAddon(scriptUri: string, cssUri: string | null, generation: number): Promise<AddonLoadOutcome> {
    collectOutbound()
    const outcome = await loader.load({
      addonId: 'vsidian-test-fixture.addon-t09',
      generation,
      page: 'editor',
      scriptUri,
      cssUris: cssUri ? [cssUri] : [],
    })
    collectOutbound()
    return outcome
  },
  /** #358 T09 放行夹具组件的渲染候选注册（页面装载时经通道询问——本
   *  夹具页面默认惰性，不毒化共享浏览器会话的其他断言） */
  grantRendererProviders(): number {
    let granted = 0
    for (const request of channelRequests.splice(0)) {
      if (request.topic === 't09.providersAllowed') {
        replyChannelRequestDirect(request.requestId, { ok: true, result: { allowed: true } })
        granted += 1
      }
    }
    return granted
  },
  /** #358 T09 光标落位（呈现态发射前提——移出围栏） */
  focusEditorAt(offset: number) {
    const view = findView()
    view?.dispatch({ selection: { anchor: offset } })
  },
  /** #358 T09 模式切换（宿主 view.mode.set 同款消息路径） */
  switchMode(mode: 'live' | 'reading') {
    controller.handleHostMessage({ kind: 'view.mode.set', mode })
  },
  runtimeIdentity() {
    const stats = loader.stats()
    return {
      cm6Shared: stats.cm6Shared,
      stateFieldConstructor: cmState.StateField?.name,
      viewConstructor: cmView.EditorView?.name,
      languageSyntaxTreeFn: typeof cmLanguage.syntaxTree === 'function' ? String(cmLanguage.syntaxTree).slice(0, 48) : 'missing',
    }
  },
  /** #546 T07 宿主角色明暗推送（生产 main.ts 的 addonThemeEnvironment.changed
   *  消息同款链路——hub 先更新缓存再分发 SDK 订阅） */
  pushThemeEnvironment(env: { dark: boolean; highContrast: boolean }): boolean {
    return themeEnvironment.applyEnvironment(env)
  },
  /** #546 T07 主题环境快照观测（SDK get 同源） */
  themeEnvironmentNow() {
    return themeEnvironment.current()
  },
  /** #546 T07 宿主角色主题目录注入（真实宿主为 AddonThemeService 目录） */
  setThemeCatalog(themes: Array<{ addonId: string; themeId: string; rendererId: string; languages: string[] }>): void {
    themeCatalog.length = 0
    themeCatalog.push(...themes.map((t) => ({
      addonId: t.addonId,
      themeId: t.themeId,
      themeRef: `${t.addonId}/${t.themeId}`,
      label: { en: t.themeId },
      rendererId: t.rendererId,
      providerId: `${t.addonId}/${t.rendererId}`,
      languages: t.languages,
    })))
  },
  /** #546 T07 宿主角色主题步进：消费候选上报 + 主题上下文求表并下发本页
   *  桥（themePreferred 为 resolveThemePreferred 产物：default/ref——
   *  #535 后值域不含退役预设值） */
  hostThemeRendererStep(availableAddonIds: string[], themePreferred: string): {
    version: number
    languages: Array<{ language: string; effective: string; source: string }>
    theme: { preferred: string; available: boolean; effective: string; activeProviderId?: string }
  } {
    for (const message of rendererOutbox.splice(0)) {
      rendererHost.registerProviders(message.payload.addonId, message.payload.providers)
    }
    const selection = resolveActiveTheme({
      themes: [...themeCatalog],
      preferred: themePreferred,
      isThemeAvailable: (theme) => availableAddonIds.includes(theme.addonId),
    })
    const themeContext: RendererThemeSelectionContext = {
      themedProviderIds: new Set(themeCatalog.map((t) => t.providerId)),
      ...(selection.activeProviderId !== undefined ? { activeThemeProviderId: selection.activeProviderId, activeThemeLanguages: selection.activeLanguages } : {}),
    }
    const table = rendererHost.effectiveTable(
      (addonId) => availableAddonIds.includes(addonId),
      themeContext,
    )
    addonRenderers.applyTable(table)
    return {
      version: table.version,
      languages: [...table.languages],
      theme: selection,
    }
  },
  /** #546 T07 主题渲染绘制层观测：文档内 theme-box 的提供者/语言/模式/
   *  明暗标记与计算背景色 */
  themePaintInfo() {
    const boxes = [...document.querySelectorAll<HTMLElement>('.theme-box')]
    return {
      boxes: boxes.filter((el) => el.isConnected).map((el) => ({
        renderer: el.getAttribute('data-theme-renderer'),
        language: el.getAttribute('data-theme-language'),
        mode: el.getAttribute('data-theme-mode'),
        dark: el.getAttribute('data-theme-dark'),
        hc: el.getAttribute('data-theme-hc'),
        text: el.textContent ?? '',
        color: getComputedStyle(el).backgroundColor,
        width: el.getBoundingClientRect().width,
      })),
      released: document.querySelectorAll('[data-theme-released]').length,
    }
  },
  /** #546 T07 装载主题夹具组件（addonId 与页面工厂声明一致） */
  async loadThemeAddon(scriptUri: string, cssUri: string | null, generation: number): Promise<AddonLoadOutcome> {
    collectOutbound()
    const outcome = await loader.load({
      addonId: 'vsidian-test-fixture.addon-theme',
      generation,
      page: 'editor',
      scriptUri,
      cssUris: cssUri ? [cssUri] : [],
    })
    collectOutbound()
    return outcome
  },
  /** #546 T07 卸载主题夹具组件（代次释放——主题环境订阅退订断言） */
  async unloadThemeAddon(generation: number): Promise<AddonUnloadOutcome> {
    const outcome = await loader.unload('vsidian-test-fixture.addon-theme', generation)
    collectOutbound()
    return outcome
  },
  /** #546 T07 放行主题夹具组件的渲染候选注册（页面装载时经通道询问） */
  grantThemeProviders(): number {
    let granted = 0
    for (const request of channelRequests.splice(0)) {
      if (request.topic === 'theme.providersAllowed') {
        replyChannelRequestDirect(request.requestId, { ok: true, result: { allowed: true } })
        granted += 1
      }
    }
    return granted
  },
})
