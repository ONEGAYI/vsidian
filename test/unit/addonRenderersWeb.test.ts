// #358 T09 webview 渲染桥契约：SDK 注册→上报、生效表解析（模式过滤/
// 未装载回内置）、epoch 热切换递增、代次释放撤销、装载器 renderers 面
// 的接受/拒绝/迟到 no-op。
// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import {
  installAddonRenderersBridge,
  type AddonRenderersOutboundMessage,
} from '../../src/webview/addonRenderers'
import { installAddonPageLoader } from '../../src/webview/addonPageLoader'
import type { AddonRendererRegistration, AddonRenderersFacet } from '../../src/shared/addonRenderers'
import { AddonRendererService } from '../../src/host/addons/addonRendererService'
import { isRenderedFenceInfo, setDynamicRenderedFenceLanguages } from '../../src/shared/mermaid'
import type { AddonLoadManifest, AddonPageOutbound } from '../../src/shared/addonPage'

function specOf(rendererId: string, languages: string[], opts: Partial<AddonRendererRegistration> = {}): AddonRendererRegistration {
  return {
    rendererId,
    label: `${rendererId} label`,
    languages,
    modes: ['live', 'reading'],
    exportFormats: ['svg'],
    mount: () => {},
    exportSvg: async () => '<svg></svg>',
    ...opts,
  }
}

function tableOf(languages: Array<{ language: string; effective: string; source?: 'user' | 'auto' }>, providers: Array<{ addonId: string; rendererId: string; languages: string[] }> = [], version = 1) {
  return {
    version,
    providers: providers.map((p) => ({
      addonId: p.addonId,
      rendererId: p.rendererId,
      providerId: `${p.addonId}/${p.rendererId}`,
      label: `${p.rendererId} label`,
      languages: p.languages,
      modes: ['live' as const, 'reading' as const],
      exportFormats: ['svg' as const],
    })),
    languages: languages.map((l) => ({ language: l.language, effective: l.effective, source: l.source ?? 'auto' })),
  }
}

describe('注册与上报', () => {
  it('SDK 注册成功即上报可序列化声明（回调不上桥）；dispose 撤销再上报', () => {
    const outbox: AddonRenderersOutboundMessage[] = []
    const bridge = installAddonRenderersBridge((m) => outbox.push(m))
    const calls: string[] = []
    expect(bridge.register('pub.a', 3, { ...specOf('r1', ['mermaid']), mount: () => calls.push('mount') })).toBe(true)
    expect(outbox).toHaveLength(1)
    expect(outbox[0]!.payload.addonId).toBe('pub.a')
    expect(outbox[0]!.payload.providers[0]).toMatchObject({ rendererId: 'r1', label: 'r1 label', languages: ['mermaid'] })
    expect(JSON.stringify(outbox[0]!.payload.providers[0])).not.toContain('mount')
    expect(bridge.localProvidersOf('pub.a')).toHaveLength(1)
    bridge.disposeRenderer('pub.a', 3, 'r1')
    expect(bridge.localProvidersOf('pub.a')).toHaveLength(0)
    expect(outbox[1]!.payload.providers).toHaveLength(0)
    expect(calls).toEqual([])
  })

  it('非法声明拒绝（缺名称/空语言/声明 svg 但无 exportSvg）；同代次同 ID 重复拒绝', () => {
    const bridge = installAddonRenderersBridge(() => {})
    expect(bridge.register('pub.a', 1, { ...specOf('r1', ['x']), label: '' })).toBe(false)
    expect(bridge.register('pub.a', 1, { ...specOf('r1', [] as string[]) })).toBe(false)
    expect(bridge.register('pub.a', 1, { ...specOf('r1', ['x']), exportSvg: undefined })).toBe(false)
    expect(bridge.register('pub.a', 1, specOf('r1', ['x']))).toBe(true)
    expect(bridge.register('pub.a', 1, specOf('r1', ['x']))).toBe(false)
  })

  it('代次释放撤销该组件全部候选并上报空集；旧代次操作不生效', () => {
    const outbox: AddonRenderersOutboundMessage[] = []
    const bridge = installAddonRenderersBridge((m) => outbox.push(m))
    bridge.register('pub.a', 1, specOf('r1', ['x']))
    bridge.releaseGeneration('pub.a', 1)
    expect(outbox.at(-1)!.payload.providers).toHaveLength(0)
    // 旧代次迟到 dispose/release：不复活不上报
    const before = outbox.length
    bridge.disposeRenderer('pub.a', 1, 'r1')
    bridge.releaseGeneration('pub.a', 1)
    expect(outbox).toHaveLength(before)
  })

  it('#395 P3 追加：在场候选的异代次注册拒绝且不覆盖（旧代次句柄迟到不得顶掉当前候选）', () => {
    const bridge = installAddonRenderersBridge(() => {})
    // gen2 在场注册 r1
    expect(bridge.register('pub.a', 2, specOf('r1', ['x']))).toBe(true)
    // gen1 旧句柄迟到注册 r2：拒绝，gen2 候选保持（现状整体替换会顶掉 r1）
    expect(bridge.register('pub.a', 1, specOf('r2', ['y']))).toBe(false)
    expect(bridge.localProvidersOf('pub.a').map((p) => p.rendererId)).toEqual(['r1'])
    // 正常换代不受影响：释放 gen2 后 gen3 可注册（条目已撤，异代次拦截不误伤）
    bridge.releaseGeneration('pub.a', 2)
    expect(bridge.register('pub.a', 3, specOf('r3', ['z']))).toBe(true)
    expect(bridge.localProvidersOf('pub.a').map((p) => p.rendererId)).toEqual(['r3'])
  })
})

describe('图表主题灯牌', () => {
  it('按指定提供者取图，和正文共用实时别名、大小写规则，撤销后丢弃迟到样图', async () => {
    const bridge = installAddonRenderersBridge(() => {})
    const calls: string[] = []
    const provider = specOf('r1', ['signal'], {
      aliases: ['sig'], caseInsensitive: true,
      exportSvg: async (_code, language) => { calls.push(language); return '<svg/>' },
    })
    expect(bridge.register('pub.a', 3, provider)).toBe(true)
    const preview = (language: string) => bridge.previewSvg('pub.a', 3, 'r1', 'sample', language)
    // 尚未选择主题也能预览；传给组件的仍是示例中的原拼写。
    expect(await preview('SIG')).toBe('<svg/>')
    expect(bridge.currentTable()).toBeNull()
    bridge.applyTable(tableOf([{ language: 'SIG', effective: 'pub.a/r1' }]))
    expect(bridge.resolve('SIG', 'reading')).toMatchObject({ kind: 'addon' })
    const pending = preview('SIG')
    expect(bridge.updateAliases('pub.a', 3, 'r1', [])).toBe(true)
    expect(await pending).toBeUndefined()
    expect(bridge.resolve('SIG', 'reading')).toEqual({ kind: 'builtin' })
    expect(await preview('SIG')).toBeUndefined()
    expect(await preview('signal')).toBe('<svg/>')
    expect(bridge.updateAliases('pub.a', 3, 'r1', ['wave'])).toBe(true)
    expect(await preview('WAVE')).toBe('<svg/>')
    expect(calls).toEqual(['SIG', 'SIG', 'signal', 'WAVE'])
  })

  it('不扩大大小写匹配，不调用过期代次或依赖文档来源的提供者', async () => {
    const bridge = installAddonRenderersBridge(() => {})
    const calls: string[] = []
    const exportSvg = async (_code: string, language: string) => { calls.push(language); return '<svg/>' }
    bridge.register('pub.a', 3, specOf('r1', ['signal'], { aliases: ['sig'], exportSvg }))
    bridge.register('pub.a', 3, specOf('r2', ['signal'], { usesSource: true, exportSvg }))
    expect(await bridge.previewSvg('pub.a', 3, 'r1', 'sample', 'SIG')).toBeUndefined()
    expect(await bridge.previewSvg('pub.a', 2, 'r1', 'sample', 'signal')).toBeUndefined()
    expect(await bridge.previewSvg('pub.a', 3, 'r2', 'sample', 'signal')).toBeUndefined()
    expect(calls).toEqual([])
  })
})

describe('生效表解析', () => {
  it('表未到/无表项 → builtin 口径；none → none（普通代码块）', () => {
    const bridge = installAddonRenderersBridge(() => {})
    expect(bridge.resolve('mermaid', 'live')).toEqual({ kind: 'builtin' })
    expect(bridge.applyTable(tableOf([{ language: 'draw', effective: 'none' }]))).toBe(true)
    expect(bridge.resolve('draw', 'live')).toEqual({ kind: 'none' })
    expect(bridge.resolve('mermaid', 'live')).toEqual({ kind: 'builtin' })
  })

  it('生效提供者已本地装载 → addon；未装载（页面在途）→ builtin', () => {
    const bridge = installAddonRenderersBridge(() => {})
    bridge.register('pub.a', 1, specOf('r1', ['mermaid', 'draw']))
    bridge.applyTable(tableOf(
      [{ language: 'mermaid', effective: 'pub.a/r1' }, { language: 'draw', effective: 'pub.a/r1' }],
      [{ addonId: 'pub.a', rendererId: 'r1', languages: ['mermaid', 'draw'] }],
    ))
    expect(bridge.resolve('mermaid', 'live')).toMatchObject({ kind: 'addon', providerId: 'pub.a/r1' })
    // 另一组件生效但本页未装载（单 webview 视角）：回 builtin
    bridge.applyTable(tableOf([{ language: 'mermaid', effective: 'pub.b/r9' }], [], 2))
    expect(bridge.resolve('mermaid', 'live')).toEqual({ kind: 'builtin' })
  })

  it('模式过滤：未支持的模式不调用其入口（回 builtin）', () => {
    const bridge = installAddonRenderersBridge(() => {})
    bridge.register('pub.a', 1, { ...specOf('r1', ['mermaid']), modes: ['live'] })
    bridge.applyTable(tableOf([{ language: 'mermaid', effective: 'pub.a/r1' }], [{ addonId: 'pub.a', rendererId: 'r1', languages: ['mermaid'] }]))
    expect(bridge.resolve('mermaid', 'live')).toMatchObject({ kind: 'addon' })
    expect(bridge.resolve('mermaid', 'reading')).toEqual({ kind: 'builtin' })
  })

  it('用户显式选内置 → builtin（改回内置路径）', () => {
    const bridge = installAddonRenderersBridge(() => {})
    bridge.register('pub.a', 1, specOf('r1', ['mermaid']))
    bridge.applyTable(tableOf([{ language: 'mermaid', effective: 'builtin', source: 'user' }], [{ addonId: 'pub.a', rendererId: 'r1', languages: ['mermaid'] }]))
    expect(bridge.resolve('mermaid', 'live')).toEqual({ kind: 'builtin' })
  })
})

describe('生效代次（epoch）与热切换通知', () => {
  it('语言生效者变化才递增 epoch；等值表（同 version）跳过；无关语言不动', () => {
    const bridge = installAddonRenderersBridge(() => {})
    expect(bridge.applyTable(tableOf([{ language: 'a', effective: 'pub.a/r1' }, { language: 'b', effective: 'none' }], [{ addonId: 'pub.a', rendererId: 'r1', languages: ['a'] }]))).toBe(true)
    expect(bridge.epochOf('a')).toBe(1)
    // 首表 none/builtin 行与空表默认态（普通代码块/内置管线）零显示差异
    //——不递增（否则每个新面板装载都多一次无意义热切换）
    expect(bridge.epochOf('b')).toBe(0)
    // 同 version 重放：跳过
    expect(bridge.applyTable(tableOf([{ language: 'a', effective: 'pub.a/r1' }, { language: 'b', effective: 'none' }], [{ addonId: 'pub.a', rendererId: 'r1', languages: ['a'] }]))).toBe(false)
    expect(bridge.epochOf('a')).toBe(1)
    // 只换 b 的生效者：a 的 epoch 不动
    bridge.applyTable(tableOf([{ language: 'a', effective: 'pub.a/r1' }, { language: 'b', effective: 'pub.a/r1' }], [{ addonId: 'pub.a', rendererId: 'r1', languages: ['a', 'b'] }], 2))
    expect(bridge.epochOf('a')).toBe(1)
    // b：none（首表零递增）→ 组件，一次真变化 = 1
    expect(bridge.epochOf('b')).toBe(1)
    // a 消失（语言撤下）：递增
    bridge.applyTable(tableOf([{ language: 'b', effective: 'pub.a/r1' }], [{ addonId: 'pub.a', rendererId: 'r1', languages: ['b'] }], 3))
    expect(bridge.epochOf('a')).toBe(2)
  })

  it('onTableChanged 携带变化语言清单；恢复（内置→组件）同样通知', () => {
    const bridge = installAddonRenderersBridge(() => {})
    const changes: string[][] = []
    bridge.onTableChanged((change) => changes.push([...change.changedLanguages]))
    // 首表 builtin 行 = 空表默认态零差异：通知载荷空清单（消费方
    // syncController 以空清单 + 动态集未变拦截，不触发重渲染）
    bridge.applyTable(tableOf([{ language: 'mermaid', effective: 'builtin' }]))
    bridge.applyTable(tableOf([{ language: 'mermaid', effective: 'pub.a/r1' }], [{ addonId: 'pub.a', rendererId: 'r1', languages: ['mermaid'] }], 2))
    bridge.applyTable(tableOf([{ language: 'mermaid', effective: 'builtin' }], [{ addonId: 'pub.a', rendererId: 'r1', languages: ['mermaid'] }], 3))
    expect(changes).toEqual([[], ['mermaid'], ['mermaid']])
  })

  it('渲染型围栏语言集：内置 ∪ 可用组件语言；none 不计入；标签取生效声明', () => {
    const bridge = installAddonRenderersBridge(() => {})
    expect([...bridge.renderedFenceLanguages().exact]).toEqual(['mermaid'])
    bridge.register('pub.a', 1, specOf('r1', ['draw', 'mermaid']))
    bridge.applyTable(tableOf(
      [{ language: 'draw', effective: 'pub.a/r1' }, { language: 'gone', effective: 'none' }, { language: 'mermaid', effective: 'pub.a/r1' }],
      [{ addonId: 'pub.a', rendererId: 'r1', languages: ['draw', 'mermaid', 'gone'] }],
    ))
    const languages = bridge.renderedFenceLanguages().exact
    expect(languages.has('draw')).toBe(true)
    expect(languages.has('mermaid')).toBe(true)
    expect(languages.has('gone')).toBe(false)
    expect(bridge.renderedFenceLabel('draw')).toBe('r1 label')
    expect(bridge.renderedFenceLabel('mermaid')).toBe('r1 label')
    // 内置生效回内置标签
    bridge.applyTable(tableOf([{ language: 'mermaid', effective: 'builtin' }], [], 2))
    expect(bridge.renderedFenceLabel('mermaid')).toBe('Mermaid')
  })
})

describe('装载器 renderers 面（SDK 公开路径）', () => {
  function loaderHarness(renderers: { register: (addonId: string, generation: number, spec: AddonRendererRegistration) => boolean; disposeRenderer: (addonId: string, generation: number, rendererId: string) => void; releaseGeneration: (addonId: string, generation: number) => void }) {
    const outbound: AddonPageOutbound[] = []
    const loadScript = async () => {
      // 构建桥全局登记表（装载器安装时已持有数组引用——不能整组替换）：
      // 每次装载先清空遗留未消费条目再追加本次工厂，隔离同文件多装载器
      // 用例的时间界歧义（真实桥只追加不清空，但真实页面每个 webview 一份
      // 全局表，不存在跨装载器共享）
      const holder = globalThis as unknown as { __vsidianAddonPages?: Array<{ addonId: string; factory: (sdk: unknown) => void; registeredAt: number }> }
      const bucket = (holder.__vsidianAddonPages ??= [])
      bucket.length = 0
      bucket.push({
        addonId: 'pub.a',
        factory: (sdk) => {
          harness.sdk = sdk as { renderers?: AddonRenderersFacet }
        },
        registeredAt: Date.now(),
      })
      return { ok: true as const }
    }
    const harness: { sdk?: { renderers?: AddonRenderersFacet } } = {}
    const handle = installAddonPageLoader({
      page: 'editor',
      loadScript,
      loadCss: async () => 'authorized',
      send: (message) => outbound.push(message),
      addonRenderers: { updateAliases: () => false, ...renderers },
    })
    return { handle, outbound, harness, manifest: { addonId: 'pub.a', generation: 1, page: 'editor', scriptUri: 'https://x/page.js' } as AddonLoadManifest }
  }

  it('编辑器页 SDK 提供 renderers 面：register 经桥接受，unload 后迟到注册为 no-op', async () => {
    const registered: Array<{ addonId: string; generation: number; rendererId: string }> = []
    const disposed: string[] = []
    const { handle, harness, manifest } = loaderHarness({
      register: (addonId, generation, spec) => {
        registered.push({ addonId, generation, rendererId: spec.rendererId })
        return true
      },
      disposeRenderer: (_a, _g, rendererId) => disposed.push(rendererId),
      releaseGeneration: () => {},
    })
    await handle.load(manifest)
    expect(typeof harness.sdk?.renderers?.register).toBe('function')
    const reg = harness.sdk!.renderers!.register(specOf('r1', ['mermaid']))
    expect(registered).toEqual([{ addonId: 'pub.a', generation: 1, rendererId: 'r1' }])
    reg.dispose()
    expect(disposed).toEqual(['r1'])
    await handle.unload('pub.a', 1)
    // 迟到注册（已终结代次）：no-op 句柄、不进桥
    const before = registered.length
    const late = harness.sdk!.renderers!.register(specOf('r2', ['mermaid']))
    late.dispose()
    expect(registered).toHaveLength(before)
  })

  it('桥拒绝非法声明 → SDK 返回 no-op 句柄（dispose 不再报撤销）', async () => {
    const calls: string[] = []
    const real = installAddonRenderersBridge(() => {})
    const { handle, harness, manifest } = loaderHarness({
      register: (addonId, generation, spec) => real.register(addonId, generation, spec),
      disposeRenderer: (a, g, id) => real.disposeRenderer(a, g, id),
      releaseGeneration: (a, g) => real.releaseGeneration(a, g),
    })
    await handle.load(manifest)
    harness.sdk!.renderers!.register({ ...specOf('bad', ['x']), label: '' })
    const reg = harness.sdk!.renderers!.register(specOf('ok', ['x']))
    expect(real.localProvidersOf('pub.a')).toHaveLength(1)
    reg.dispose()
    expect(real.localProvidersOf('pub.a')).toHaveLength(0)
    expect(calls).toEqual([])
  })

  it('释放路径调用 releaseGeneration（候选随代次回收）', async () => {
    const released: Array<{ addonId: string; generation: number }> = []
    const { handle, manifest } = loaderHarness({
      register: () => true,
      disposeRenderer: () => {},
      releaseGeneration: (addonId, generation) => released.push({ addonId, generation }),
    })
    await handle.load(manifest)
    await handle.unload('pub.a', 1)
    expect(released).toEqual([{ addonId: 'pub.a', generation: 1 }])
  })

  it('#800 公开句柄原位更新别名；旧句柄和迟到的宿主表不得复活或撤下新注册', async () => {
    const service = new AddonRendererService({ persistence: { read: () => undefined, write: async () => true }, log: () => {} })
    const sent: AddonRenderersOutboundMessage[] = []
    const bridge = installAddonRenderersBridge(message => {
      sent.push(message)
      service.registerProviders(message.payload.addonId, message.payload.providers)
    })
    const { handle, harness, manifest } = loaderHarness(bridge)
    const apply = () => {
      const table = service.effectiveTable(() => true)
      bridge.applyTable(table)
      setDynamicRenderedFenceLanguages(bridge.renderedFenceLanguages())
      return table
    }
    await handle.load(manifest)
    try {
      const sdk = harness.sdk!
      const registration = Object.freeze(specOf('r', ['wave'], { caseInsensitive: true, aliases: ['sig'] }))
      const first = sdk.renderers!.register(registration)
      const original = apply()
      expect(isRenderedFenceInfo(' WaVe ')).toBe(true)
      expect(isRenderedFenceInfo('SIG')).toBe(true)
      expect(isRenderedFenceInfo('SIG x')).toBe(false)
      expect(isRenderedFenceInfo('Mermaid')).toBe(false)
      expect(bridge.renderedFenceLabel('sIg')).toBe('r label')
      expect(bridge.resolve('sIg', 'live')).toMatchObject({ kind: 'addon', providerId: 'pub.a/r' })
      const primary = bridge.epochOf('WaVe')
      const alias = bridge.epochOf('sIg')
      expect(first.updateAliases?.(['WaVe'])).toBe(false)
      expect(sent).toHaveLength(1)
      const aliases = ['trace']
      expect(first.updateAliases?.(aliases)).toBe(true)
      aliases.push('later')
      expect(bridge.resolve('sIg', 'reading').kind).not.toBe('addon')
      expect(bridge.resolve('Trace', 'live').kind).not.toBe('addon') // 等宿主选定后才接管
      const current = apply()
      expect(bridge.epochOf('WaVe')).toBe(primary)
      expect(bridge.epochOf('sIg')).toBeGreaterThan(alias)
      expect(bridge.applyTable(original)).toBe(false)
      expect(current.providers).toHaveLength(1)
      expect(current.providers[0]).toMatchObject({ providerId: 'pub.a/r', aliases: ['trace'], caseInsensitive: true })
      expect(bridge.resolve('Trace', 'reading').kind).toBe('addon')
      expect(isRenderedFenceInfo('SIG')).toBe(false)
      expect(isRenderedFenceInfo('TRace')).toBe(true)
      expect(first.updateAliases?.([])).toBe(true)
      apply()
      expect(isRenderedFenceInfo('trace')).toBe(false)
      expect(isRenderedFenceInfo('WAVE')).toBe(true)
      first.dispose()
      const second = sdk.renderers!.register(registration)
      first.dispose()
      expect(first.updateAliases?.(['retired'])).toBe(false)
      apply()
      expect(bridge.resolve('SIG', 'live').kind).toBe('addon')
      await handle.unload('pub.a', 1)
      expect(second.updateAliases?.(['retired'])).toBe(false)
      apply()
      expect(isRenderedFenceInfo('SIG')).toBe(false)
      expect(isRenderedFenceInfo('mermaid')).toBe(true)
    } finally {
      setDynamicRenderedFenceLanguages([])
    }
  })
})
