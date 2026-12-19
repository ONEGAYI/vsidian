// #358 T09 附加组件渲染提供者 webview 桥（页面级单例；编辑器 main.ts 装配）。
//
// 职责（技术方案 5.3 / ADR-0012 Q28–Q30 的 webview 侧落点）：
// - 本地候选：装载器 SDK renderers.register 把回调形态的提供者按
//   addonId+装载代次收存；可序列化声明经 send 上报宿主参与确定性选择；
//   代次释放（unload/fault）整体撤销并上报空集；
// - 生效表：宿主广播的 AddonRenderersTablePayload 权威生效提供者——本表
//   未到或等值重复时零动作；对每语言解析「本地可执行管线」：
//   生效为组件提供者且本页已装载且支持该模式 → 组件管线；否则回内置
//   注册表（graphicRenderers——内置实现作为候选保留）；内置也没有 →
//   undefined（调用方降级普通代码块）。组件页面未装载完成前的短暂内置
//   显示即「成功接入后自动替换」的前置态，顺序由宿主表决定、不靠竞速；
// - 生效代次（epoch）：某语言的生效提供者变化（含消失/恢复）时递增——
//   热切换守卫消费，旧代次容器与迟到结果不回潮；
// - 渲染型围栏语言集：内置语言 ∪ 表内可用组件提供者语言（'none' 不算
//   ——无可用候选的附加语言回落普通代码块）。该集经 shared/mermaid 的
//   动态集驱动 fence 判定（FenceSpan.rendered / 阅读切块 / 右键菜单）。
//
// 该模块不接触 CM6：热切换的正文重派发由 syncController 订阅 onTableChanged
// 执行（live 装饰重建 + 阅读重渲染 + 文档容器扫描），本桥只提供决策面。
import {
  isAddonRendererProviderInfo,
  isAddonRenderersTablePayload,
  rendererMatchesLanguage,
  rendererSelectionFor,
  type AddonRendererLanguageSelection,
  type AddonRendererMode,
  type AddonRendererProviderInfo,
  type AddonRendererRegistration,
  type AddonRenderersRegisteredPayload,
  type AddonRenderersTablePayload,
} from '../shared/addonRenderers'
import { builtinRendererLanguages } from '../shared/addonRenderers'
import { RENDERED_FENCE_LABELS, type RenderedFenceLanguages } from '../shared/mermaid'

/** 本页某组件某代次的已登记提供者集 */
interface GenerationProviders {
  generation: number
  /** 可变的声明快照与原注册对象分开；增删别名不改变回调接收者与既有挂载身份。 */
  providers: Map<string, { info: AddonRendererProviderInfo; registration: AddonRendererRegistration }>
}

/** 生效表变化通知载荷（syncController 热切换消费） */
export interface AddonRenderersTableChange {
  table: AddonRenderersTablePayload
  /** 生效提供者发生变化的语言（含新增/消失；epoch 已为其递增） */
  changedLanguages: readonly string[]
}

/** 出站消息形状（main.ts 经 vscode.postMessage 桥接宿主） */
export type AddonRenderersOutboundMessage = {
  kind: 'addonRenderers.registered'
  payload: AddonRenderersRegisteredPayload
}

export interface AddonRenderersBridgeHandle {
  /** SDK renderers.register 的后端（装载器注入）：声明非法拒绝返回 false */
  register(addonId: string, generation: number, spec: AddonRendererRegistration): boolean
  updateAliases(addonId: string, generation: number, rendererId: string, aliases: readonly string[]): boolean
  /** 句柄 dispose：撤销单个提供者（同代次其余保留） */
  disposeRenderer(addonId: string, generation: number, rendererId: string): void
  /** 装载代次终结：该组件本页候选整体撤销（loader release 路径调用） */
  releaseGeneration(addonId: string, generation: number): void
  /** 宿主生效表广播（等值跳过；变化时递增受影响语言 epoch 并通知） */
  applyTable(payload: unknown): boolean
  /** 某语言当前生效代次（迟到结果拒收守卫） */
  epochOf(language: string): number
  generationOf(addonId: string): number | undefined
  /** 渲染型围栏语言集（内置 ∪ 可用组件语言；fence 判定与卡片标签消费） */
  renderedFenceLanguages(): RenderedFenceLanguages
  /** 渲染型围栏显示名（内置标签表优先，附加语言取生效候选声明；无则 undefined） */
  renderedFenceLabel(language: string): string | undefined
  /** 当前生效表观测（探针与测试） */
  currentTable(): AddonRenderersTablePayload | null
  /** 生效表变化订阅；返回退订 */
  onTableChanged(listener: (change: AddonRenderersTableChange) => void): () => void
  /** 本地候选观测（测试与探针） */
  localProvidersOf(addonId: string): readonly AddonRendererProviderInfo[]
  /**
   * 某语言某模式的生效判定（确定性规则，见 installAddonRenderersBridge 头注释）：
   * 生效组件提供者本页已装载且支持该模式 → 'addon'；其余回 'builtin' 或
   * 'none'（内置是否有管线由调用方 graphicRenderers 判定——本桥不依赖它）
   */
  resolve(language: string, mode: AddonRendererMode): EffectiveRendererResolution
  /** 按稳定身份取本页已装载的注册（热切换释放与刷新联动用；无则 undefined） */
  registrationOf(addonId: string, rendererId: string): AddonRendererRegistration | undefined
  /** 灯牌按固定身份取预设图，不依赖当前选中的主题，不提供文档来源。 */
  previewSvg(addonId: string, generation: number, rendererId: string, code: string, language: string): Promise<string | undefined>
}

/** 生效解析结果：'addon' = 组件管线（含回调）；'builtin' = 用内置注册表
 *  管线（graphicRenderers——内置实现作为候选保留）；'none' = 普通代码块 */
export type EffectiveRendererResolution =
  | { kind: 'addon'; registration: AddonRendererRegistration; providerId: string }
  | { kind: 'builtin' }
  | { kind: 'none' }

/** 宿主 → webview 生效表消息形状（消息桥转发到 applyTable） */
export type AddonRenderersTableMessage = { kind: 'addonRenderers.table'; table: AddonRenderersTablePayload }

export function installAddonRenderersBridge(
  send: (message: AddonRenderersOutboundMessage) => void,
): AddonRenderersBridgeHandle {
  /** addonId → 当前装载代次的提供者集（装载器同一组件同时只有一个活跃代次） */
  const local = new Map<string, GenerationProviders>()
  let table: AddonRenderersTablePayload | null = null
  const epochs = { exact: new Map<string, number>(), folded: new Map<string, number>() }
  const listeners = new Set<(change: AddonRenderersTableChange) => void>()

  const providersOf = (addonId: string) =>
    Array.from(local.get(addonId)?.providers.values() ?? [], provider => provider.info)

  const report = (addonId: string): void => {
    send({ kind: 'addonRenderers.registered', payload: { addonId, providers: providersOf(addonId) } })
  }

  /** 宿主的表可能早于本页注册、晚于本页删别名。两者都支持才能挂载。 */
  const executable = (effective: string, language: string, foldedOnly = false) => {
    const separator = effective.indexOf('/')
    if (separator <= 0) return
    const provider = local.get(effective.slice(0, separator))?.providers.get(effective.slice(separator + 1))
    if (!provider || (foldedOnly && !provider.info.caseInsensitive) || !rendererMatchesLanguage(provider.info, language)) return
    return provider
  }

  // 生效表变化与本地注册变化分别比较。折叠行和精确行可能同名但所有者不同。
  const resolutionSnapshot = (checkLocal = true) => {
    const snapshot = (rows: readonly AddonRendererLanguageSelection[] = [], folded = false) =>
      new Map(rows.map(({ language, effective }) => [
        language, !checkLocal || executable(effective, language, folded) ? effective : 'builtin',
      ]))
    return { exact: snapshot(table?.languages), folded: snapshot(table?.foldedLanguages, true) }
  }

  const notifyResolutionChange = (
    before: ReturnType<typeof resolutionSnapshot>, reason: 'local' | 'initial' | 'table' = 'local',
  ): void => {
    if (!table) return
    const after = resolutionSnapshot(reason === 'local')
    const changed = new Set<string>()
    for (const kind of ['exact', 'folded'] as const) {
      const keys = new Set([...before[kind].keys(), ...after[kind].keys()])
      for (const language of keys) {
        const effective = after[kind].get(language)
        if (before[kind].get(language) === effective) continue
        // 首表 builtin/none 行与空表默认态无显示差异，不额外重切阅读文档。
        if (reason === 'initial' && (effective === 'builtin' || effective === 'none')) continue
        changed.add(language)
        epochs[kind].set(language, (epochs[kind].get(language) ?? 0) + 1)
      }
    }
    if (reason === 'local' && !changed.size) return
    const change: AddonRenderersTableChange = { table, changedLanguages: [...changed] }
    for (const listener of [...listeners]) listener(change)
  }

  const generationEntry = (addonId: string, generation: number): GenerationProviders => {
    const existing = local.get(addonId)
    if (existing && existing.generation === generation) {
      return existing
    }
    const fresh: GenerationProviders = { generation, providers: new Map() }
    local.set(addonId, fresh)
    return fresh
  }

  return {
    register(addonId, generation, spec) {
      // 声明校验（形状 + 回调约束）：非法整条拒绝（协议性拒绝，不算故障）
      if (!isAddonRendererProviderInfo(spec)) {
        return false
      }
      if (typeof spec.mount !== 'function') {
        return false
      }
      if (spec.exportFormats.includes('svg') && typeof spec.exportSvg !== 'function') {
        return false
      }
      // #395 P3 追加收紧：在场候选的异代次注册拒绝（布尔拒绝面，不新造
      // reason 码）。正常换代先经 releaseGeneration 撤条目——条目在场时
      // 的异代次调用只能是已释放代次句柄的迟到注册，不得经下方整体替换
      // 语义顶掉当前代次候选。
      const resident = local.get(addonId)
      if (resident && resident.generation !== generation) {
        return false
      }
      const entry = generationEntry(addonId, generation)
      if (entry.providers.has(spec.rendererId)) {
        // 同代次同局部 ID 重复注册：拒绝（首个保留）
        return false
      }
      // T12（#361）修复：变更前快照必须在 local 写入**之前**取——放之后
      // 取会与 after 恒等（changed 恒空），本地候选变化的热切换通知被吞；
      // 表先于装载到达（面板重开直发）时无广播兜底，发射 gate 永不重评估
      const before = resolutionSnapshot()
      entry.providers.set(spec.rendererId, {
        registration: spec,
        info: {
          rendererId: spec.rendererId, label: spec.label, languages: [...spec.languages],
          ...(spec.aliases && { aliases: [...spec.aliases] }),
          ...(spec.caseInsensitive && { caseInsensitive: true }),
          modes: [...spec.modes], exportFormats: [...spec.exportFormats],
        },
      })
      report(addonId)
      notifyResolutionChange(before)
      return true
    },
    updateAliases(addonId, generation, rendererId, aliases) {
      const entry = local.get(addonId)
      const provider = entry?.providers.get(rendererId)
      if (!provider || entry?.generation !== generation || !Array.isArray(aliases) ||
          !isAddonRendererProviderInfo({ ...provider.info, aliases })) return false
      const before = resolutionSnapshot()
      provider.info = { ...provider.info, aliases: [...aliases] }
      report(addonId)
      notifyResolutionChange(before)
      return true
    },
    disposeRenderer(addonId, generation, rendererId) {
      const entry = local.get(addonId)
      if (!entry || entry.generation !== generation) {
        return
      }
      if (entry.providers.has(rendererId)) {
        const before = resolutionSnapshot()
        entry.providers.delete(rendererId)
        report(addonId)
        notifyResolutionChange(before)
      }
    },
    releaseGeneration(addonId, generation) {
      const entry = local.get(addonId)
      if (!entry || entry.generation !== generation) {
        return
      }
      const before = resolutionSnapshot()
      local.delete(addonId)
      report(addonId)
      notifyResolutionChange(before)
    },
    applyTable(payload) {
      if (!isAddonRenderersTablePayload(payload)) {
        return false
      }
      if (table !== null && table.version >= payload.version) return false
      const before = resolutionSnapshot(false)
      const initial = table === null
      table = payload
      notifyResolutionChange(before, initial ? 'initial' : 'table')
      return true
    },
    epochOf(language) {
      const lang = language.trim()
      return (epochs.exact.get(lang) ?? 0) + (epochs.folded.get(lang.toLowerCase()) ?? 0)
    },
    generationOf(addonId) {
      return local.get(addonId)?.generation
    },
    renderedFenceLanguages() {
      const exact = new Set<string>(builtinRendererLanguages())
      const folded = new Set<string>()
      const excluded = new Set<string>()
      for (const { language, effective } of table?.foldedLanguages ?? []) {
        if (executable(effective, language, true)) folded.add(language)
      }
      for (const { language, effective } of table?.languages ?? []) {
        if (executable(effective, language)) exact.add(language)
        else if (!exact.has(language) && folded.has(language.toLowerCase())) excluded.add(language)
      }
      return { exact, folded, excluded }
    },
    renderedFenceLabel(language) {
      const lang = language.trim()
      const effective = table && rendererSelectionFor(table, lang)?.effective
      return (effective && executable(effective, lang)?.info.label) ?? RENDERED_FENCE_LABELS[lang]
    },
    currentTable() {
      return table
    },
    onTableChanged(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    localProvidersOf: providersOf,
    resolve(language, mode) {
      const lang = language.trim()
      const effective = table && rendererSelectionFor(table, lang)?.effective
      if (effective === 'none') return { kind: 'none' }
      const provider = effective ? executable(effective, lang) : undefined
      if (!effective || !provider?.info.modes.includes(mode)) return { kind: 'builtin' }
      return { kind: 'addon', registration: provider.registration, providerId: effective }
    },
    registrationOf(addonId, rendererId) {
      return local.get(addonId)?.providers.get(rendererId)?.registration
    },
    async previewSvg(addonId, generation, rendererId, code, language) {
      const entry = local.get(addonId)
      const provider = entry?.providers.get(rendererId)
      if (!provider || entry?.generation !== generation) return
      const spec = provider.registration
      if (!spec.exportSvg || spec.usesSource || !provider.info.exportFormats.includes('svg') ||
          !rendererMatchesLanguage(provider.info, language)) return
      const svg = await spec.exportSvg(code, language)
      // 换代或重新注册会替换 provider；热更新只替换 info，取图期间也可能撤销别名。
      if (local.get(addonId)?.providers.get(rendererId) !== provider ||
          !rendererMatchesLanguage(provider.info, language)) return
      return svg
    },
  }
}

// ---- 页面级单例（main.ts 装配；graphicRenderers 与 syncController 消费） ----

let bridgeSingleton: AddonRenderersBridgeHandle | null = null

/** 装桥同时登记页面单例（返回句柄供消息桥转发与探针） */
export function setAddonRenderersBridge(send: (message: AddonRenderersOutboundMessage) => void): AddonRenderersBridgeHandle {
  const handle = installAddonRenderersBridge(send)
  bridgeSingleton = handle
  return handle
}

/** 当前页面单例（未装配为 null——消费方退内置注册表口径） */
export function addonRenderersBridge(): AddonRenderersBridgeHandle | null {
  return bridgeSingleton
}
