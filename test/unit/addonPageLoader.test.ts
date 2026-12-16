// @vitest-environment jsdom
// #351 T02 生产页面装载器的释放矩阵与代次拒收单元测试（断言形状自 V02
// 验证件 #349 移植——装载器已并入生产 src/webview/addonPageLoader，本文件
// 改为消费生产实现；fixtures 内的原型仅供 addonV02Probe 历史探针复跑）。
// 覆盖票面验收「重复接入、关闭、故障、恢复和迟到消息矩阵可重放」中
// 可在纯逻辑层钉住的部分；授权/拒绝的资源服务对照与真实键盘/IME 属
// 集成与浏览器套件（研究记录留证）。
// 脚本/样式装载与时钟全部注入——DOM <script>/<link> 默认路径在真宿主
// 与 Chromium 内验证（jsdom 不取资源，onload/onerror 不可靠）。
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Compartment, EditorState, StateField, type Extension, type StateField as StateFieldType } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { ensureSyntaxTree, syntaxTree, syntaxTreeAvailable } from '@codemirror/language'
import { AddonBehaviorRuntime } from '../../src/webview/addonBehaviors'
import { AddonBehaviorEnabledStateRuntime } from '../../src/webview/addonBehaviorEnabledState'
import { AddonSettingsContextRuntime } from '../../src/webview/addonSettingsContext'
import { AddonSettingsControlsRuntime } from '../../src/webview/addonSettingsUi'
import { installLocale } from '../../src/shared/i18n'
import { LOCALE_MESSAGES } from '../../src/shared/locales'
import { isWebviewToHost } from '../../src/shared/protocol'
import { addonInstanceIdField, createAddonViewIdentityFacet, setAddonInstanceId } from '../../src/webview/addonViewIdentity'
import { AddonCommandsRuntime } from '../../src/webview/addonCommands'
import { AddonUiRuntime } from '../../src/webview/addonUi'
import { installAddonRenderersBridge } from '../../src/webview/addonRenderers'
import { installRendererSources } from '../../src/webview/rendererSources'
import { installThemeEnvironmentHub } from '../../src/webview/addonThemeEnvironment'
import {
  ADDON_PAGE_REGISTRY_GLOBAL,
  installAddonPageLoader,
  type AddonPageLoaderEnv,
  type AddonPageLoaderHandle,
} from '../../src/webview/addonPageLoader'
import type { AddonRendererRegistration } from '../../src/shared/addonRenderers'
import type {
  AddonCm6Runtime,
  AddonLoadManifest,
  AddonPageKind,
  AddonPageOutbound,
  AddonPageRegistration,
  VsidianAddonPageSdk,
} from '../../src/shared/addonPage'

/** 测试用共享 CM6 运行时：直接引用页面 bundle 内同一份模块命名空间
 *  （单元测试进程内 import 即「本页运行时」） */
const cm6: AddonCm6Runtime = {
  state: await import('@codemirror/state'),
  view: await import('@codemirror/view'),
  language: { syntaxTree, ensureSyntaxTree, syntaxTreeAvailable },
}

const ADDON_ID = 'onegayi.vsidian-test-addon'

interface Harness {
  handle: AddonPageLoaderHandle
  sent: AddonPageOutbound[]
  registrations: AddonPageRegistration[]
  attached: Array<Extension[] | null>
  advance: (ms: number) => void
  scripts: Map<string, { ok: boolean; error?: string }>
  css: Map<string, 'authorized' | 'denied'>
  now: () => number
}

/** 装配测试台：注入脚本/样式表与时钟，登记表直推（模拟 IIFE 执行）。
 *  登记数组必须在装载器安装前落到全局——装载器安装时捕获数组引用 */
function harness(overrides: Partial<AddonPageLoaderEnv> = {}): Harness {
  const sent: AddonPageOutbound[] = []
  const registrations: AddonPageRegistration[] = []
  const attached: Array<Extension[] | null> = []
  const timers: Array<{ deadline: number; fire: () => void; cancel: () => void }> = []
  let clock = 1_000
  const now = () => clock
  const advance = (ms: number) => {
    clock += ms
    for (const timer of [...timers]) {
      if (timer.deadline <= clock) timer.fire()
    }
  }
  const scripts = new Map<string, { ok: true } | { ok: false; error: string }>([
    ['https://page.test/addon.js', { ok: true }],
  ])
  const css = new Map<string, 'authorized' | 'denied'>([['https://page.test/addon.css', 'authorized']])
  ;(globalThis as unknown as Record<string, unknown>)[ADDON_PAGE_REGISTRY_GLOBAL] = registrations
  const handle = installAddonPageLoader({
    page: 'editor',
    cm6,
    viewIdentity: createAddonViewIdentityFacet(),
    attachExtensions: (extension) => attached.push(extension),
    send: (message) => sent.push(message),
    loadScript: (uri) => Promise.resolve(scripts.get(uri) ?? { ok: false, error: `no script fixture: ${uri}` }),
    loadCss: (uri) => Promise.resolve(css.get(uri) ?? 'denied'),
    now,
    scheduleTimeout: (callback, ms) => {
      const timer = {
        deadline: clock + ms,
        fire: () => {
          timer.cancel()
          callback()
        },
        cancel: () => {
          const index = timers.indexOf(timer)
          if (index >= 0) timers.splice(index, 1)
        },
      }
      timers.push(timer)
      return { cancel: timer.cancel }
    },
    ...overrides,
  })
  return { handle, sent, registrations, attached, advance, scripts, css, now }
}

/** 模拟组件 IIFE 执行：向登记表追加工厂 */
const registerFactory = (h: Harness, factory: AddonPageRegistration['factory'], addonId = ADDON_ID, at?: number) => {
  h.registrations.push({ addonId, factory, registeredAt: at ?? h.now() })
}

const manifest = (overrides: Partial<AddonLoadManifest> = {}): AddonLoadManifest => ({
  addonId: ADDON_ID,
  generation: 1,
  page: 'editor',
  scriptUri: 'https://page.test/addon.js',
  ...overrides,
})

/** 等待微任务排空（通道 promise 的结算传播） */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

beforeEach(() => {
  ;(globalThis as unknown as Record<string, unknown>)[ADDON_PAGE_REGISTRY_GLOBAL] = []
})

describe('T02 生产装载器：装载与身份', () => {
  it('授权脚本 + 身份相符 → 工厂收到 SDK（cm6 为页面注入的同一运行时）', async () => {
    const h = harness()
    let received = false
    registerFactory(h, (sdk) => {
      received = true
      expect(sdk.addon).toEqual({ id: ADDON_ID, generation: 1, page: 'editor' })
      expect(sdk.experimental.cm6).toBe(cm6)
      expect(sdk.cm6).toBe(cm6)
      expect(sdk.viewIdentity).toBeDefined()
      expect(sdk.viewIdentity).toBe(sdk.experimental.viewIdentity)
    })
    const outcome = await h.handle.load(manifest())
    expect(outcome).toEqual({ ok: true, css: [] })
    expect(received).toBe(true)
    expect(h.handle.stats().active).toEqual([{ addonId: ADDON_ID, generation: 1 }])
    expect(h.handle.stats().cm6Shared).toBe(true)
    expect(h.sent.at(-1)).toMatchObject({ type: 'addon.loaded', outcome: { ok: true } })
  })

  it('#406 cm6.language 语法树子集：工厂收到与页面注入同一批函数且可调用', async () => {
    const h = harness()
    let received: VsidianAddonPageSdk | undefined
    registerFactory(h, (sdk) => {
      received = sdk
    })
    await h.handle.load(manifest())
    const lang = received?.experimental.cm6?.language
    expect(lang?.syntaxTree).toBe(syntaxTree)
    expect(lang?.ensureSyntaxTree).toBe(ensureSyntaxTree)
    expect(lang?.syntaxTreeAvailable).toBe(syntaxTreeAvailable)
    // 无语言配置的状态上同步读取不抛错（证明函数身份真实可执行）
    expect(typeof lang?.syntaxTree?.(EditorState.create())).toBe('object')
    expect(lang?.syntaxTreeAvailable?.(EditorState.create())).toBe(false)
  })

  it('同一接入代次重复装载 → already-loaded（对齐设计的 AlreadyRegistered 语义）', async () => {
    const h = harness()
    registerFactory(h, () => {})
    await h.handle.load(manifest())
    const second = await h.handle.load(manifest())
    expect(second).toEqual({ ok: false, reason: 'already-loaded' })
    expect(h.handle.stats().active[0].generation).toBe(1)
  })

  it('登记身份与入口身份不符 → identity-mismatch 拒绝', async () => {
    const h = harness()
    registerFactory(h, () => {}, 'someone.else-addon')
    const outcome = await h.handle.load(manifest())
    expect(outcome).toEqual({ ok: false, reason: 'identity-mismatch', detail: 'registered=someone.else-addon' })
    expect(h.handle.stats().active).toEqual([])
  })

  it('脚本执行但未登记工厂 → no-factory-registered', async () => {
    const h = harness()
    const outcome = await h.handle.load(manifest())
    expect(outcome).toEqual({ ok: false, reason: 'no-factory-registered' })
  })

  it('未授权脚本（资源服务拒绝）→ script-load-failed', async () => {
    const h = harness()
    h.scripts.set('https://page.test/denied.js', { ok: false, error: 'script onerror: denied' })
    const outcome = await h.handle.load(manifest({ scriptUri: 'https://page.test/denied.js' }))
    expect(outcome).toEqual({ ok: false, reason: 'script-load-failed', detail: 'script onerror: denied' })
    expect(h.handle.stats().active).toEqual([])
  })

  it('样式表 DOM 路径：授权 link 真实入 document，卸载随 release 撤下（评审补漏）', async () => {
    // 不注入 loadCss 桩——走 domLoadCssLink 分支（jsdom 不取资源，手动
    // 派发 load 事件完成授权结算；释放路径的 link.remove 因此真实执行）
    const h = harness({ loadCss: undefined })
    registerFactory(h, () => {})
    const uri = 'https://page.test/addon.css'
    const pending = h.handle.load(manifest({ cssUris: [uri] }))
    const link = await vi.waitFor(() => {
      const el = document.head.querySelector(`link[href="${uri}"]`)
      if (!el) throw new Error('link 未入 head')
      return el as HTMLLinkElement
    })
    link.dispatchEvent(new window.Event('load'))
    const outcome = await pending
    expect(outcome.ok).toBe(true)
    expect(document.head.querySelector(`link[href="${uri}"]`)).not.toBeNull()
    await h.handle.unload(ADDON_ID, 1)
    expect(document.head.querySelector(`link[href="${uri}"]`)).toBeNull()
  })

  it('样式逐条独立：授权与拒绝并存时整体装载仍成功且结局逐条记录', async () => {
    const h = harness()
    h.css.set('https://page.test/denied.css', 'denied')
    registerFactory(h, () => {})
    const outcome = await h.handle.load(
      manifest({ cssUris: ['https://page.test/addon.css', 'https://page.test/denied.css'] }),
    )
    expect(outcome.ok).toBe(true)
    if (outcome.ok) {
      expect(outcome.css).toEqual([
        { uri: 'https://page.test/addon.css', status: 'authorized' },
        { uri: 'https://page.test/denied.css', status: 'denied' },
      ])
    }
  })

  it('工厂抛出可归因异常 → factory-error 且按故障完整释放', async () => {
    const h = harness()
    registerFactory(h, () => {
      throw new Error('boom')
    })
    const outcome = await h.handle.load(manifest())
    expect(outcome).toEqual({ ok: false, reason: 'factory-error', detail: 'Error: boom' })
    expect(h.handle.stats().active).toEqual([])
    expect(h.handle.stats().history.at(-1)).toMatchObject({ ended: 'faulted', reason: 'factory-error: Error: boom' })
    expect(h.sent.some((message) => message.type === 'addon.faulted')).toBe(true)
  })

  it('#430 async 工厂 await 后 reject → 装载结局保持 ok:true，rejection 归因 factory-error 并整代次回滚', async () => {
    const h = harness()
    let disposed = false
    // 官方样例形态：await 通道握手后再注册（async 工厂的 rejection 曾无人接管）
    registerFactory(h, async (sdk) => {
      sdk.onDispose(() => {
        disposed = true
      })
      await new Promise((resolve) => setTimeout(resolve, 0))
      throw new Error('late boom')
    })
    const outcome = await h.handle.load(manifest())
    // 装载结局按工厂同步段判定：不等待工厂 promise（驻留型工厂/长握手不得挂起装载指令流）
    expect(outcome).toEqual({ ok: true, css: [] })
    expect(h.handle.stats().active).toEqual([{ addonId: ADDON_ID, generation: 1 }])
    await settle()
    // rejection 到达即归因 factory-error：onDispose 即时回收，不等下次 unload 代次事件
    expect(disposed).toBe(true)
    expect(h.handle.stats().active).toEqual([])
    expect(h.handle.stats().history.at(-1)).toMatchObject({ ended: 'faulted', reason: 'factory-error: Error: late boom' })
    expect(h.sent.some((message) => message.type === 'addon.faulted')).toBe(true)
  })

  it('#430 async 工厂 rejection 迟到（代次已释放）→ 不回收不上报（迟到异常不接入新代次）', async () => {
    const h = harness()
    registerFactory(h, async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
      throw new Error('late')
    })
    await h.handle.load(manifest())
    await h.handle.unload(ADDON_ID, 1)
    await settle()
    expect(h.sent.filter((message) => message.type === 'addon.faulted')).toEqual([])
    expect(h.handle.stats().history.at(-1)).toMatchObject({ ended: 'released' })
    expect(h.handle.stats().active).toEqual([])
  })

  it('#430 async 工厂 rejection 迟到（换代而非卸载）→ 静默且新代次不受扰；loaded 结局恰一条不补发', async () => {
    const h = harness()
    // g1：async 工厂，其 rejection 将在 g2 落地后才到达
    h.registrations.push({ addonId: ADDON_ID, factory: async () => {
      await new Promise((resolve) => setTimeout(resolve, 0))
      throw new Error('stale gen')
    }, registeredAt: h.now() })
    await h.handle.load(manifest())
    // 换代：宿主最新代次为准（g2 同步工厂正常装载）
    h.registrations.push({ addonId: ADDON_ID, factory: () => {}, registeredAt: h.now() })
    const second = await h.handle.load(manifest({ generation: 2 }))
    expect(second).toEqual({ ok: true, css: [] })
    await settle()
    // g1 的迟到 rejection：静默丢弃——g2 在场不受扰、无 faulted 上报
    expect(h.sent.filter((message) => message.type === 'addon.faulted')).toEqual([])
    expect(h.handle.stats().active).toEqual([{ addonId: ADDON_ID, generation: 2 }])
    expect(h.handle.stats().history.at(-1)).not.toMatchObject({ ended: 'faulted' })
    // 装载结局恰两条 ok:true（两次装载各一条；rejection 路径不补发第三条——评审 R6）
    expect(h.sent.filter((message) => message.type === 'addon.loaded')).toHaveLength(2)
    expect(h.sent.filter((message) => message.type === 'addon.loaded').every((m) => m.type === 'addon.loaded' && m.outcome.ok)).toBe(true)
  })

  it('#430 async 工厂正常 resolve → 装载保持在场且无故障上报（回归钉住）', async () => {
    const h = harness()
    let disposed = false
    registerFactory(h, async (sdk) => {
      sdk.onDispose(() => {
        disposed = true
      })
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    await h.handle.load(manifest())
    await settle()
    expect(h.handle.stats().active).toEqual([{ addonId: ADDON_ID, generation: 1 }])
    expect(h.sent.filter((message) => message.type === 'addon.faulted')).toEqual([])
    expect(disposed).toBe(false)
  })
})

describe('T12 运行期故障上报：reportRuntimeFault（上报与回收分离）', () => {
  async function rendererFixture() {
    const container = document.body.appendChild(document.createElement('div'))
    const subscriptions: number[] = []
    const sources = installRendererSources(message => {
      if (message.kind === 'rendererSource.bind') {
        sources.receive({ kind: 'rendererSource.bound', id: message.id, token: 'bound' })
      } else if (message.kind === 'rendererSource.access') {
        sources.receive({ kind: 'rendererSource.result', id: message.id, reqId: message.reqId, result: { status: 'allowed', data: '' } })
      } else if (message.kind === 'rendererSource.watch') subscriptions.push(message.watchId)
    })
    const h = harness({ addonRenderers: installAddonRenderersBridge(() => {}), rendererSources: sources })
    let sdk!: VsidianAddonPageSdk
    registerFactory(h, value => { sdk = value })
    await h.handle.load(manifest())
    const refs = sdk.renderers!.references!
    const lease = sources.create(ADDON_ID + '/chart', 1, 'chart', 'data', 'reading',
      () => ({ current: () => true, target: { kind: 'main' }, text: () => '~~~chart\ndata\n~~~', version: 1 }),
      container, () => true, () => {})
    const source = lease.source
    await refs.read(source, 'data')
    const change = () => sources.receive({ kind: 'rendererSource.dependency', id: source.id, change: 'changed', watchId: subscriptions[0]! })
    const faults = () => h.sent.filter(message => message.type === 'addon.faulted')
    return { h, refs, source, change, faults, release() { lease.release(); container.remove() } }
  }
  it.each(['watch', 'onDidInvalidate'] as const)('#804 组件 %s 抛错归属当前代次；继续清理其余监听，单代只上报一次', async stage => {
    const { refs, source, change, release, faults } = await rendererFixture()
    const cleanup = vi.fn()
    const fail = () => { throw Error('bad callback') }
    if (stage === 'watch') refs.watch!(source, 'data', fail)
    else refs.onDidInvalidate(source, fail)
    refs.onDidInvalidate(source, cleanup)
    if (stage === 'watch') { change(); change() }
    release()
    expect(cleanup).toHaveBeenCalledOnce()
    expect(faults()).toEqual([expect.objectContaining({
      addonId: ADDON_ID, generation: 1, reason: 'renderer-' + stage + ': Error: bad callback',
    })])
    expect(await refs.read(source, 'data')).toEqual({ status: 'expired' })
  })
  it('#804 异步监听拒绝同样上报；卸载中的旧代清理和迟到拒绝不能误暂停新代', async () => {
    const { h, refs, source, change, release, faults } = await rendererFixture()
    let reject!: (error: Error) => void
    const pending = new Promise<void>((_, fail) => { reject = fail })
    refs.watch!(source, 'data', () => pending)
    refs.onDidInvalidate(source, () => { throw Error('old cleanup') })
    change()
    await h.handle.unload(ADDON_ID, 1)
    registerFactory(h, () => {})
    await h.handle.load(manifest({ generation: 2 }))
    release()
    reject(Error('late'))
    await settle()
    expect(faults()).toEqual([])
    expect(h.handle.stats().active).toEqual([{ addonId: ADDON_ID, generation: 2 }])

    const current = await rendererFixture()
    current.refs.onDidInvalidate(current.source, async () => { throw Error('async cleanup') })
    current.release()
    await settle()
    expect(current.faults()).toEqual([expect.objectContaining({ generation: 1, reason: 'renderer-onDidInvalidate: Error: async cleanup' })])
  })
  it('#804 已退订文件的异步拒绝不影响同代继续使用的挂载', async () => {
    const { refs, source, change, release, faults } = await rendererFixture()
    let reject!: (error: Error) => void
    const pending = new Promise<void>((_, fail) => { reject = fail })
    const subscription = refs.watch!(source, 'data', () => pending)
    change()
    subscription.dispose()
    reject(Error('late file change'))
    await settle()
    expect(faults()).toEqual([])
    expect(await refs.read(source, 'data')).toMatchObject({ status: 'allowed' })
    release()
  })

  it('活跃装载上报 faulted（stage 与 detail 拼进 reason）且保持在场（本页回收等宿主指令）', async () => {
    const h = harness()
    registerFactory(h, () => {})
    await h.handle.load(manifest())
    const reported = h.handle.reportRuntimeFault(ADDON_ID, 'renderer-mount', 'r1#graph: Error: boom')
    expect(reported).toBe(true)
    // 上报消息形态：宿主 handleOutbound 的 faulted 路由直接消费
    const faulted = h.sent.find((message) => message.type === 'addon.faulted')
    expect(faulted).toMatchObject({
      type: 'addon.faulted',
      addonId: ADDON_ID,
      generation: 1,
      reason: 'renderer-mount: r1#graph: Error: boom',
    })
    // 保持在场：装载器不做本页同步回收（宿主 faultRecord 后经 unload
    // 指令对账——避免组件回调栈内同步触发渲染热切换重入 CM6）
    expect(h.handle.stats().active).toEqual([{ addonId: ADDON_ID, generation: 1 }])
  })

  it('同代次上报去重：已上报后的重复异常丢弃（不重复打扰宿主）', async () => {
    const h = harness()
    registerFactory(h, () => {})
    await h.handle.load(manifest())
    expect(h.handle.reportRuntimeFault(ADDON_ID, 'behavior-onInput', 'a: Error: 1st')).toBe(true)
    expect(h.handle.reportRuntimeFault(ADDON_ID, 'command-handler', 'b: Error: 2nd')).toBe(false)
    const faults = h.sent.filter((message) => message.type === 'addon.faulted')
    expect(faults).toHaveLength(1)
    expect(faults[0]).toMatchObject({ reason: 'behavior-onInput: a: Error: 1st' })
  })

  it('不在场的上报返回 false（未装载或已卸载——无处归因）', async () => {
    const h = harness()
    expect(h.handle.reportRuntimeFault(ADDON_ID, 'behavior-onInput', 'x')).toBe(false)
    registerFactory(h, () => {})
    await h.handle.load(manifest())
    await h.handle.unload(ADDON_ID, 1)
    expect(h.handle.reportRuntimeFault(ADDON_ID, 'behavior-onInput', 'x')).toBe(false)
  })

  it('上报后宿主 unload 指令照常回收：完整释放路径（history released）', async () => {
    const h = harness()
    const disposals: string[] = []
    registerFactory(h, (sdk) => {
      sdk.onDispose(() => disposals.push('cb'))
    })
    await h.handle.load(manifest())
    h.handle.reportRuntimeFault(ADDON_ID, 'ui-button-onClick', 'btn: Error: boom')
    const outcome = await h.handle.unload(ADDON_ID, 1)
    expect(outcome).toEqual({ ok: true })
    expect(h.handle.stats().active).toEqual([])
    expect(h.handle.stats().history.at(-1)).toMatchObject({ ended: 'released' })
    expect(disposals).toEqual(['cb'])
    // 卸载后上报通道关闭（返回 false——代次已终结）
    expect(h.handle.reportRuntimeFault(ADDON_ID, 'behavior-onInput', 'late')).toBe(false)
  })

  it('新代次重新装载后可再次上报（去重不跨代次）', async () => {
    const h = harness()
    registerFactory(h, () => {})
    await h.handle.load(manifest({ generation: 1 }))
    h.handle.reportRuntimeFault(ADDON_ID, 'behavior-onInput', 'a: Error: 1st')
    await h.handle.unload(ADDON_ID, 1)
    registerFactory(h, () => {}, ADDON_ID, h.now() + 1)
    await h.handle.load(manifest({ generation: 2 }))
    expect(h.handle.reportRuntimeFault(ADDON_ID, 'command-handler', 'b: Error: 2nd')).toBe(true)
    expect(h.sent.filter((message) => message.type === 'addon.faulted')).toHaveLength(2)
  })
})

describe('T02 生产装载器：代次硬边界', () => {
  it('旧代次卸载指令不生效：装载保持原状且计数拒绝', async () => {
    const h = harness()
    registerFactory(h, () => {})
    await h.handle.load(manifest({ generation: 5 }))
    const outcome = await h.handle.unload(ADDON_ID, 4)
    expect(outcome).toEqual({ ok: false, reason: 'stale-generation' })
    expect(h.handle.stats().active).toEqual([{ addonId: ADDON_ID, generation: 5 }])
    expect(h.handle.stats().counters.staleUnloadRejected).toBe(1)
  })

  it('旧代次工厂注册不接入新代次：装载开始前的遗留登记被丢弃', async () => {
    const h = harness()
    registerFactory(h, () => {
      throw new Error('旧代次工厂不得执行')
    }, ADDON_ID, 500)
    h.advance(10_000)
    const outcome = await h.handle.load(manifest({ generation: 2 }))
    expect(outcome).toEqual({ ok: false, reason: 'no-factory-registered' })
    expect(h.handle.stats().counters.lateRegistrationsDropped).toBe(1)
  })

  it('同批多余登记只接入首个（一次装载一个工厂）', async () => {
    const h = harness()
    let runs = 0
    registerFactory(h, () => {
      runs++
    })
    registerFactory(h, () => {
      runs++
    })
    await h.handle.load(manifest())
    expect(runs).toBe(1)
    expect(h.handle.stats().counters.unsolicitedRegistrationsDropped).toBe(1)
  })

  it('迟到通道回执不回挂：已终结请求的回执被丢弃计数', async () => {
    const h = harness()
    const results: Array<unknown> = []
    registerFactory(h, (sdk) => {
      void sdk.channel.request('probe.slow', {}, { timeoutMs: 100 }).then((outcome) => results.push(outcome))
    })
    await h.handle.load(manifest())
    const outbound = h.sent.find((message) => message.type === 'addon.channel.request')
    expect(outbound?.type).toBe('addon.channel.request')
    h.advance(200)
    await settle()
    expect(results).toEqual([{ ok: false, reason: 'timeout' }])
    h.handle.handleDirective({
      type: 'addon.channel.reply',
      addonId: ADDON_ID,
      generation: 1,
      requestId: (outbound as { requestId: string }).requestId,
      outcome: { ok: true, result: 'late' },
    })
    expect(h.handle.stats().counters.lateChannelRepliesDropped).toBe(1)
    expect(results).toEqual([{ ok: false, reason: 'timeout' }])
  })

  it('旧代次回执不得接入新代次：代次不符即丢弃', async () => {
    const h = harness()
    const results: Array<unknown> = []
    registerFactory(h, (sdk) => {
      void sdk.channel.request('probe.ping', {}).then((outcome) => results.push(outcome))
    })
    await h.handle.load(manifest({ generation: 1 }))
    const outbound = h.sent.find((message) => message.type === 'addon.channel.request')
    expect(outbound?.type).toBe('addon.channel.request')
    h.handle.handleDirective({
      type: 'addon.channel.reply',
      addonId: ADDON_ID,
      generation: 9,
      requestId: (outbound as { requestId: string }).requestId,
      outcome: { ok: true, result: 'wrong-generation' },
    })
    expect(results).toEqual([])
    expect(h.handle.stats().counters.lateChannelRepliesDropped).toBe(1)
  })
})

describe('#559 异常登记隔离：迟到/重复登记不误伤他组件', () => {
  const OTHER_ID = 'onegayi.vsidian-test-other-addon'

  it('他人装载批次不吞同拍到达的他组件登记：双方各自消费自己的登记', async () => {
    const h = harness()
    const identities: string[] = []
    // 同栈调度两个并行装载（跨组件不阻塞）：A 的批次先消费登记表
    const loadA = h.handle.load(manifest())
    registerFactory(h, (sdk) => identities.push(`a-factory:${sdk.addon.id}`), ADDON_ID)
    const loadB = h.handle.load(manifest({ addonId: OTHER_ID }))
    registerFactory(h, (sdk) => identities.push(`b-factory:${sdk.addon.id}`), OTHER_ID)
    const [outcomeA, outcomeB] = await Promise.all([loadA, loadB])
    // 原缺陷：A 的批次把 B 的登记当「同批多余」吞掉 → B no-factory-registered
    expect(outcomeA).toEqual({ ok: true, css: [] })
    expect(outcomeB).toEqual({ ok: true, css: [] })
    // 各自工厂收到各自身份（A 的批次不消费 B 的工厂，反之亦然）
    expect(identities).toEqual([`a-factory:${ADDON_ID}`, `b-factory:${OTHER_ID}`])
    // B 的登记保留给属主：不计入 A 批次的丢弃统计
    expect(h.handle.stats().counters.unsolicitedRegistrationsDropped).toBe(0)
    expect(h.handle.stats().counters.lateRegistrationsDropped).toBe(0)
  })

  it('他组件装载窗口内的登记不被晚开的他人批次当旧条目丢弃（B 脚本慢于 A 批次）', async () => {
    // B 的装载先开始但脚本结算慢（真实浏览器中脚本 load 回调时序错开的抽象），
    // A 的批次在其间完成登记消费——原缺陷把 B 的登记当「装载开始前的遗留」丢弃
    let releaseB!: () => void
    const bScript = new Promise<{ ok: true }>((resolve) => {
      releaseB = () => resolve({ ok: true })
    })
    const h = harness({
      loadScript: (uri) => (uri.endsWith('/b.js') ? bScript : Promise.resolve({ ok: true })),
    })
    const loadB = h.handle.load(manifest({ addonId: OTHER_ID, scriptUri: 'https://page.test/b.js' }))
    // 让 B 的装载流跑到脚本挂起点（loadStartedAt 在 loadImpl 内取——微任务）
    await settle()
    // B 的登记发生在 B 自己的装载窗口内（对 B 是 fresh）
    registerFactory(h, () => {}, OTHER_ID)
    h.advance(10)
    // A 的装载窗口晚于 B 的登记时刻：B 的登记对 A 是「旧时刻」条目
    const loadA = h.handle.load(manifest())
    registerFactory(h, () => {}, ADDON_ID)
    const outcomeA = await loadA
    expect(outcomeA).toEqual({ ok: true, css: [] })
    // A 的批次不替 B 丢弃也不计数（原缺陷此处 lateRegistrationsDropped=1 且吞掉 B 的登记）
    expect(h.handle.stats().counters.lateRegistrationsDropped).toBe(0)
    releaseB()
    const outcomeB = await loadB
    // B 的登记保留在表中，属主批次正常消费（原缺陷：no-factory-registered）
    expect(outcomeB).toEqual({ ok: true, css: [] })
    expect(h.handle.stats().active).toEqual([
      { addonId: ADDON_ID, generation: 1 },
      { addonId: OTHER_ID, generation: 1 },
    ])
  })

  it('身份不符拒绝后，他组件登记保留可被属主正常装载（identity-mismatch 语义保持）', async () => {
    const h = harness()
    // 本次装载窗口内唯一登记属于他组件且本组件无自己的登记 → 既有身份核对拒绝
    registerFactory(h, () => {}, OTHER_ID)
    const outcomeA = await h.handle.load(manifest())
    expect(outcomeA).toEqual({ ok: false, reason: 'identity-mismatch', detail: `registered=${OTHER_ID}` })
    expect(h.handle.stats().active).toEqual([])
    // 原缺陷：该登记被 mismatch 批次消费掉 → 属主装载 no-factory-registered
    const outcomeB = await h.handle.load(manifest({ addonId: OTHER_ID }))
    expect(outcomeB).toEqual({ ok: true, css: [] })
  })

  it('他组件的迟到登记只由属主批次按既有语义丢弃计数（只影响自身）', async () => {
    const h = harness()
    // B 的登记早于一切窗口：属主批次已结束的迟到登记
    registerFactory(h, () => {
      throw new Error('B 的迟到工厂不得执行')
    }, OTHER_ID, 900)
    registerFactory(h, () => {}, ADDON_ID)
    const outcomeA = await h.handle.load(manifest())
    expect(outcomeA).toEqual({ ok: true, css: [] })
    // A 的批次不替 B 计数（原缺陷：A 批次就地丢弃 B 的登记并计入 late=1）
    expect(h.handle.stats().counters.lateRegistrationsDropped).toBe(0)
    // B 随后装载：登记早于 B 的窗口 → 既有迟到归宿（旧条目丢弃计数 + 拒绝）
    const outcomeB = await h.handle.load(manifest({ addonId: OTHER_ID }))
    expect(outcomeB).toEqual({ ok: false, reason: 'no-factory-registered' })
    expect(h.handle.stats().counters.lateRegistrationsDropped).toBe(1)
  })
})

describe('T02 生产装载器：真实 CM6 扩展接入与释放', () => {
  it('registerExtension 经装配槽挂载真实 StateField；卸载后摘除且文档不变', async () => {
    const sent: AddonPageOutbound[] = []
    const registrations: AddonPageRegistration[] = []
    ;(globalThis as unknown as Record<string, unknown>)[ADDON_PAGE_REGISTRY_GLOBAL] = registrations
    const slot = new Compartment()
    const view = new EditorView({
      state: EditorState.create({ doc: 'hello', extensions: [slot.of([])] }),
      parent: document.body,
    })
    const myField: StateFieldType<number> = StateField.define<number>({ create: () => 7, update: (value) => value })
    const results: Array<unknown> = []
    const disposals: string[] = []
    const handle = installAddonPageLoader({
      page: 'editor',
      cm6,
      attachExtensions: (extension) => view.dispatch({ effects: slot.reconfigure(extension ?? []) }),
      send: (message) => sent.push(message),
      // 脚本执行发生在装载期间：注入的 loadScript 内推登记（时间序与真实
      // IIFE 一致——registeredAt 不早于 loadStartedAt）
      loadScript: () => {
        registrations.push({
          addonId: ADDON_ID,
          registeredAt: Date.now(),
          factory: (sdk) => {
            expect(sdk.registerExtension([myField])).toBe(true)
            void sdk.channel.request('probe.hold', {}).then((outcome) => results.push(outcome))
            sdk.onDispose(() => disposals.push('cleanup'))
          },
        })
        return Promise.resolve({ ok: true })
      },
      loadCss: () => Promise.resolve('authorized'),
      now: () => Date.now(),
      scheduleTimeout: () => ({ cancel: () => {} }),
    })
    expect(await handle.load(manifest())).toEqual({ ok: true, css: [] })
    // 真实扩展接入：生产 EditorView 上 field 可读，文档保持
    expect(view.state.field(myField, false)).toBe(7)
    expect(view.state.doc.toString()).toBe('hello')

    const outcome = await handle.unload(ADDON_ID, 1)
    expect(outcome).toEqual({ ok: true })
    expect(disposals).toEqual(['cleanup'])
    // 扩展已摘除（field 不可读）且文档未被释放扰动
    expect(view.state.field(myField, false)).toBeUndefined()
    expect(view.state.doc.toString()).toBe('hello')
    // 挂起请求以 released 终结
    await settle()
    expect(results).toEqual([{ ok: false, reason: 'released' }])
    view.destroy()
  })
})

describe('评审：多组件扩展槽聚合与独立释放', () => {
  it('两个组件 registerExtension 并存；单个释放只摘自身段、全部释放清空', async () => {
    const h = harness()
    const markerA: StateFieldType<number> = StateField.define<number>({ create: () => 1, update: (v) => v })
    const markerB: StateFieldType<number> = StateField.define<number>({ create: () => 2, update: (v) => v })
    // 时序对齐生产：登记随各自 load 的脚本装载发生（一次装载只接入一个
    // 工厂、同批多余登记丢弃——B 的登记必须在 A 装载落定后才入桶）
    registerFactory(
      h,
      (sdk) => {
        expect(sdk.registerExtension([markerA])).toBe(true)
      },
      'addon.a',
    )
    await h.handle.load(manifest({ addonId: 'addon.a', generation: 1 }))
    registerFactory(
      h,
      (sdk) => {
        expect(sdk.registerExtension([markerB])).toBe(true)
      },
      'addon.b',
    )
    await h.handle.load(manifest({ addonId: 'addon.b', generation: 1 }))
    // 聚合下发：后注册组件触发的是全部活跃装载的拼接，不覆盖先注册者
    expect(h.attached.length).toBe(2)
    expect(h.attached[0]).toHaveLength(1)
    expect(h.attached[1]).toHaveLength(2)
    // 释放 B 只摘 B 段：重发聚合只剩 A 的扩展
    await h.handle.unload('addon.b', 1)
    expect(h.attached.at(-1)).toHaveLength(1)
    // 再释放 A：聚合为空（不再以 null 清掉其余组件的扩展）
    await h.handle.unload('addon.a', 1)
    expect(h.attached.at(-1)).toHaveLength(0)
  })
})

describe('评审：装载器 history 留痕上限', () => {
  it('history 终结留痕有环形上限：反复装载失败不无界增长（评审 R8）', async () => {
    const h = harness()
    // 不登记任何工厂：每次 load 直接失败留痕（no-factory-registered）
    for (let i = 0; i < 205; i++) {
      await h.handle.load(manifest({ generation: i + 1 }))
    }
    const history = h.handle.stats().history
    expect(history.length).toBe(200)
    expect(history.at(-1)).toMatchObject({ ended: 'load-failed', reason: 'no-factory-registered', generation: 205 })
  })
})

describe('T02 生产装载器：释放矩阵其余路径', () => {
  it('故障指令释放：回调执行、历史记为 faulted、扩展槽摘除、旧请求 released', async () => {
    const h = harness()
    const disposals: string[] = []
    const results: Array<unknown> = []
    registerFactory(h, (sdk) => {
      expect(sdk.registerExtension([])).toBe(true)
      void sdk.channel.request('probe.hold', {}).then((outcome) => results.push(outcome))
      sdk.onDispose(() => disposals.push('cleanup'))
    })
    await h.handle.load(manifest())
    h.handle.handleDirective({ type: 'addon.fault', addonId: ADDON_ID, generation: 1, reason: 'attributable' })
    expect(disposals).toEqual(['cleanup'])
    await settle()
    expect(results).toEqual([{ ok: false, reason: 'released' }])
    expect(h.handle.stats().history.at(-1)).toMatchObject({ ended: 'faulted', reason: 'attributable', disposals: 1 })
    // 聚合语义：释放重发剩余活跃装载（此处无其余组件 = 空数组），不再发 null
    expect(h.attached.at(-1)).toEqual([])
    expect(h.sent.some((message) => message.type === 'addon.faulted')).toBe(true)
  })

  it('旧代次故障指令不生效：装载保持原状', async () => {
    const h = harness()
    registerFactory(h, () => {})
    await h.handle.load(manifest({ generation: 3 }))
    h.handle.handleDirective({ type: 'addon.fault', addonId: ADDON_ID, generation: 2 })
    expect(h.handle.stats().active).toEqual([{ addonId: ADDON_ID, generation: 3 }])
  })

  it('手动恢复：卸载后新代次重新装载同一入口成功（工厂重新执行）', async () => {
    const h = harness()
    let runs = 0
    registerFactory(h, () => {
      runs++
    })
    await h.handle.load(manifest({ generation: 1 }))
    await h.handle.unload(ADDON_ID, 1)
    registerFactory(h, () => {
      runs++
    })
    const outcome = await h.handle.load(manifest({ generation: 2 }))
    expect(outcome.ok).toBe(true)
    expect(runs).toBe(2)
    expect(h.handle.stats().active).toEqual([{ addonId: ADDON_ID, generation: 2 }])
  })

  it('已释放代次的迟到 onDispose 立即执行（重复释放无害），能力面退化为拒绝', async () => {
    const h = harness()
    let captured: VsidianAddonPageSdk | undefined
    registerFactory(h, (sdk) => {
      captured = sdk
    })
    await h.handle.load(manifest())
    await h.handle.unload(ADDON_ID, 1)
    const ran: string[] = []
    captured!.onDispose(() => ran.push('late'))
    expect(ran).toEqual(['late'])
    expect(await captured!.channel.request('any', {})).toEqual({ ok: false, reason: 'released' })
    expect(captured!.mountRoot()).toBeNull()
    expect(captured!.registerExtension([])).toBe(false)
    expect(h.handle.stats().counters.releasedChannelRequests).toBe(1)
  })

  it('重复卸载同一代次 → not-loaded（幂等无害）', async () => {
    const h = harness()
    registerFactory(h, () => {})
    await h.handle.load(manifest())
    expect(await h.handle.unload(ADDON_ID, 1)).toEqual({ ok: true })
    expect(await h.handle.unload(ADDON_ID, 1)).toEqual({ ok: false, reason: 'not-loaded' })
  })
})

describe('T02 生产装载器：设置页与资源地址', () => {
  it('设置页：mountRoot 在容器内创建、卸载后从 DOM 移除、cm6 不注入', async () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const h = harness({ page: 'settings', mountContainer: container, cm6: undefined, attachExtensions: undefined })
    let root: HTMLElement | null | undefined
    registerFactory(h, (sdk) => {
      expect(sdk.experimental.cm6).toBeUndefined()
      for (const key of ['cm6', 'viewIdentity', 'syntax', 'headingFold', 'hostSettings'] as const) {
        expect(sdk[key]).toBeUndefined()
      }
      root = sdk.mountRoot()
    })
    await h.handle.load(manifest({ page: 'settings' }))
    expect(root).toBeTruthy()
    expect(container.contains(root!)).toBe(true)
    expect((root as HTMLElement).dataset.addonId).toBe(ADDON_ID)
    await h.handle.unload(ADDON_ID, 1)
    expect(container.contains(root!)).toBe(false)
    expect(h.handle.stats().cm6Shared).toBe(false)
  })

  it('编辑器页 mountRoot 为 null', async () => {
    const h = harness()
    let root: HTMLElement | null | undefined
    registerFactory(h, (sdk) => {
      root = sdk.mountRoot()
    })
    await h.handle.load(manifest())
    expect(root).toBeNull()
  })

  it('resourceUri：基址拼接 + 越界/协议/绝对路径拒绝 + 无基址为 null', async () => {
    const h = harness()
    let uri: string | null | undefined
    let bad: Array<string | null> = []
    registerFactory(h, (sdk) => {
      uri = sdk.resourceUri('assets/logo.png')
      bad = [
        sdk.resourceUri('../secret.txt'),
        sdk.resourceUri('/etc/passwd'),
        sdk.resourceUri('https://evil.test/x.js'),
        sdk.resourceUri(''),
      ]
    })
    await h.handle.load(manifest({ resourceBase: 'https://page.test/addon-dist' }))
    expect(uri).toBe('https://page.test/addon-dist/assets/logo.png')
    expect(bad).toEqual([null, null, null, null])
  })

  it('resourceUri 无基址 → null', async () => {
    const h = harness()
    let none: string | null | undefined
    registerFactory(h, (sdk) => {
      none = sdk.resourceUri('a.png')
    })
    await h.handle.load(manifest())
    expect(none).toBeNull()
  })

  it('通道回执正常送达请求发起方', async () => {
    const h = harness()
    const results: Array<unknown> = []
    registerFactory(h, (sdk) => {
      void sdk.channel.request('addon.ready', { page: 'editor' }).then((outcome) => results.push(outcome))
    })
    await h.handle.load(manifest())
    const outbound = h.sent.find((message) => message.type === 'addon.channel.request')
    expect(outbound?.type).toBe('addon.channel.request')
    h.handle.handleDirective({
      type: 'addon.channel.reply',
      addonId: ADDON_ID,
      generation: 1,
      requestId: (outbound as { requestId: string }).requestId,
      outcome: { ok: true, result: { echoed: true } },
    })
    await settle()
    expect(results).toEqual([{ ok: true, result: { echoed: true } }])
  })
})

describe('#395 P3 装载并发串行化（按 addonId 在途链）', () => {
  const CSS_URI = 'https://page.test/addon.css'
  const headLinks = (uri: string) => document.head.querySelectorAll(`link[href="${uri}"]`)

  it('gen1 在途时 unload(gen1)+load(gen2) 按宿主指令序生效：后代次落 active、前代次资源回收', async () => {
    let loadScriptImpl: (uri: string) => Promise<{ ok: true }> = async () => ({ ok: true })
    const h = harness({ loadCss: undefined, loadScript: (uri) => loadScriptImpl(uri) })
    let releaseGen1!: () => void
    const gen1Gate = new Promise<void>((r) => { releaseGen1 = r })
    let call = 0
    loadScriptImpl = async () => {
      const index = call++
      if (index === 0) await gen1Gate
      registerFactory(h, () => {})
      return { ok: true }
    }
    const p1 = h.handle.load(manifest({ generation: 1, cssUris: [CSS_URI] }))
    const pUnload = h.handle.unload(ADDON_ID, 1)
    const p2 = h.handle.load(manifest({ generation: 2 }))
    await vi.waitFor(() => {
      if (headLinks(CSS_URI).length === 0) throw new Error('link 未入 head')
    })
    headLinks(CSS_URI).forEach((link) => link.dispatchEvent(new window.Event('load')))
    releaseGen1()
    const outcome1 = await p1
    const unloadOutcome = await pUnload
    const outcome2 = await p2
    expect(outcome1.ok).toBe(true)
    // unload 排在 gen1 落地之后执行：真实释放 gen1（现状并发下先到即返回 not-loaded）
    expect(unloadOutcome).toMatchObject({ ok: true })
    expect(outcome2.ok).toBe(true)
    expect(h.handle.stats().active).toEqual([{ addonId: ADDON_ID, generation: 2 }])
    // gen1 的授权样式随释放撤下——无孤儿 link
    expect(headLinks(CSS_URI).length).toBe(0)
  })

  it('并发双 load（宿主未发 unload）：终态唯一——后到新代次换代生效、先到代次完整释放、无孤儿样式', async () => {
    let loadScriptImpl: (uri: string) => Promise<{ ok: true }> = async () => ({ ok: true })
    const h = harness({ loadCss: undefined, loadScript: (uri) => loadScriptImpl(uri) })
    let releaseGen1!: () => void
    const gen1Gate = new Promise<void>((r) => { releaseGen1 = r })
    let call = 0
    loadScriptImpl = async () => {
      const index = call++
      if (index === 0) await gen1Gate
      registerFactory(h, () => {})
      return { ok: true }
    }
    const p1 = h.handle.load(manifest({ generation: 1, cssUris: [CSS_URI] }))
    const p2 = h.handle.load(manifest({ generation: 2, cssUris: [CSS_URI] }))
    await settle()
    headLinks(CSS_URI).forEach((link) => link.dispatchEvent(new window.Event('load')))
    await settle()
    releaseGen1()
    await settle()
    // g1 落地后被 g2 换代释放（link 撤下），g2 挂上新 link——派发其 onload
    headLinks(CSS_URI).forEach((link) => link.dispatchEvent(new window.Event('load')))
    const outcome1 = await p1
    const outcome2 = await p2
    expect(outcome1.ok).toBe(true)
    // 后到新代次是换代指令（#395 回归修订：宿主恢复连推 g1→g2 实证）——
    // 串行链上 g1 落地后 g2 释放旧代次再装载，终态 g2
    expect(outcome2.ok).toBe(true)
    expect(h.handle.stats().active).toEqual([{ addonId: ADDON_ID, generation: 2 }])
    expect(h.handle.stats().history.some((e) => e.generation === 1 && e.ended === 'released')).toBe(true)
    // gen1 的 link 随换代释放撤下，gen2 装载重挂：head 只留一条（终态无孤儿）
    expect(headLinks(CSS_URI).length).toBe(1)
  })
})

describe('#395 P3 registerExtension 守卫按记录身份（旧代次句柄拒绝）', () => {
  it('已释放代次的迟到 registerExtension 返回 false，不重发聚合；新代次句柄照常 true', async () => {
    const h = harness()
    const sdks: VsidianAddonPageSdk[] = []
    registerFactory(h, (sdk) => { sdks.push(sdk) })
    await h.handle.load(manifest({ generation: 1 }))
    await h.handle.unload(ADDON_ID, 1)
    registerFactory(h, (sdk) => { sdks.push(sdk) })
    await h.handle.load(manifest({ generation: 2 }))
    expect(h.handle.stats().active).toEqual([{ addonId: ADDON_ID, generation: 2 }])
    const attachedCount = h.attached.length
    // gen1 已释放、gen2 在场：旧句柄调用不得因 active.has(addonId) 误放行
    expect(sdks[0]!.registerExtension(StateField.define<never>({ create: () => null as never, update: (value) => value }))).toBe(false)
    expect(h.attached.length).toBe(attachedCount)
    expect(sdks[1]!.registerExtension(StateField.define<never>({ create: () => null as never, update: (value) => value }))).toBe(true)
    expect(h.attached.length).toBe(attachedCount + 1)
  })
})

describe('#395 P3 追加：SDK 守卫记录身份统一收紧（旧代次句柄全面拒绝）', () => {
  /** 双代次装配：装载 gen1 存句柄 → 释放 → 装载 gen2 存句柄。旧句柄的
   *  迟到调用在同组件新代次在场时不得因 addonId 在场而放行（记录身份
   *  比对——项 6 registerExtension 的同款契约扩展到全部 SDK 面） */
  async function twoGenerations(opts: { page?: AddonPageKind; overrides?: Partial<AddonPageLoaderEnv> } = {}) {
    const page = opts.page ?? 'editor'
    const h = harness({ page, ...opts.overrides })
    const sdks: VsidianAddonPageSdk[] = []
    const onFactory = (sdk: VsidianAddonPageSdk) => {
      sdks.push(sdk)
      if (page === 'settings') sdk.mountRoot()
    }
    registerFactory(h, onFactory)
    await h.handle.load(manifest({ generation: 1, page }))
    await h.handle.unload(ADDON_ID, 1)
    registerFactory(h, onFactory)
    await h.handle.load(manifest({ generation: 2, page }))
    expect(h.handle.stats().active).toEqual([{ addonId: ADDON_ID, generation: 2 }])
    return { h, oldSdk: sdks[0]!, newSdk: sdks[1]! }
  }

  const rendererSpec = (rendererId: string): AddonRendererRegistration => ({
    rendererId,
    label: `提供者 ${rendererId}`,
    languages: ['mermaid'],
    modes: ['live', 'reading'],
    exportFormats: [],
    mount: () => {},
  })

  it('重点穿越·commands：旧代次注册不进下游注册表（真 runtime），新代次照常可执行', async () => {
    const commands = new AddonCommandsRuntime({ report: () => {} })
    const { oldSdk, newSdk } = await twoGenerations({ overrides: { addonCommands: commands } })
    const late = oldSdk.commands!.register({ id: 'late', title: '迟到命令', mode: 'live' }, () => {})
    expect(late).toMatchObject({ ok: false, reason: 'released' })
    // 下游注册表无迟到命令（不可执行）——穿越不得作用于新代次
    expect(commands.execute(`${ADDON_ID}.late`)).toBe('unknown')
    const fresh = newSdk.commands!.register({ id: 'fresh', title: '新代次命令', mode: 'live' }, () => {})
    expect(fresh.ok).toBe(true)
    expect(commands.execute(`${ADDON_ID}.fresh`)).toBe('executed')
  })

  it('重点穿越·renderers：旧代次注册不覆盖新代次候选（真桥下游）', async () => {
    const bridge = installAddonRenderersBridge(() => {})
    const { oldSdk, newSdk } = await twoGenerations({ overrides: { addonRenderers: bridge } })
    newSdk.renderers!.register(rendererSpec('fresh-r'))
    const late = oldSdk.renderers!.register(rendererSpec('late-r'))
    expect(late.dispose).toBeTypeOf('function')
    // 旧代次迟到注册不得顶掉当前代次候选（现状 generationEntry 会整体覆盖）
    expect(bridge.localProvidersOf(ADDON_ID).map((p) => p.rendererId)).toEqual(['fresh-r'])
  })

  it('其余面·behaviors/menus/ui/channel：旧代次调用被拒且下游无副作用，新代次照常', async () => {
    const behaviors = new AddonBehaviorRuntime({
      snapshotOf: () => ({ ok: false, reason: 'view-disposed' }),
      submitEdit: () => ({ receipt: Promise.resolve({ ok: false, reason: 'view-disposed' }), needsHistoryAck: false }),
      log: () => {},
      docUriOf: () => 'file:///vault/note.md',
    })
    const ui = new AddonUiRuntime({
      toolbarSlot: document.createElement('div'),
      panelDock: document.createElement('div'),
      currentMode: () => 'live',
      activeInstanceId: () => 'main',
      executeCommand: () => true,
      bindingHints: () => [],
      panelCloseLabel: () => '关闭',
    })
    // menus 面与 commands 同源装配（env.addonCommands 在场才有 sdk.menus）
    const commands = new AddonCommandsRuntime({ report: () => {} })
    const { h, oldSdk, newSdk } = await twoGenerations({
      overrides: { addonBehaviors: behaviors, addonUi: ui, addonCommands: commands },
    })
    // behaviors：迟到注册被拒、下游注册表无条目
    expect(oldSdk.behaviors!.register({ id: 'late', name: '迟到行为', onInput: () => null }))
      .toEqual({ ok: false, reason: 'released' })
    expect(behaviors.stats().registrations).toHaveLength(0)
    expect(newSdk.behaviors!.register({ id: 'fresh', name: '新行为', onInput: () => null }).ok).toBe(true)
    expect(behaviors.stats().registrations).toHaveLength(1)
    // menus：迟到注册被拒
    expect(oldSdk.menus!.registerItem({ id: 'late-menu', label: '迟到' }).ok).toBe(false)
    expect(newSdk.menus!.registerItem({ id: 'fresh-menu', label: '新代次' }).ok).toBe(true)
    // ui：按钮与面板迟到注册被拒
    expect(oldSdk.ui!.registerButton({ id: 'late-btn', label: '迟到' }, () => {}).ok).toBe(false)
    expect(oldSdk.ui!.registerPanel({ id: 'late-panel', title: '迟到', mount: () => {} }).ok).toBe(false)
    expect(newSdk.ui!.registerButton({ id: 'fresh-btn', label: '新代次' }, () => {}).ok).toBe(true)
    // channel：迟到请求以 released 终结且不发出请求消息
    const sentBefore = h.sent.length
    await expect(oldSdk.channel.request('late.topic', {})).resolves.toEqual({ ok: false, reason: 'released' })
    expect(h.sent.length).toBe(sentBefore)
    // 新代次请求照常发出（结局经 30s 超时/回执——既有用例覆盖，此处只钉发出）
    const sentWithLate = h.sent.length
    void newSdk.channel.request('fresh.topic', {})
    expect(h.sent.length).toBe(sentWithLate + 1)
    expect(h.sent.at(-1)).toMatchObject({ type: 'addon.channel.request', topic: 'fresh.topic' })
  })

  it('其余面·onDispose：旧代次迟到登记立即执行清理（不滞留已脱离 active 的记录）', async () => {
    const { h, oldSdk, newSdk } = await twoGenerations()
    let lateDisposed = false
    oldSdk.onDispose(() => { lateDisposed = true })
    expect(lateDisposed).toBe(true)
    let freshDisposed = false
    newSdk.onDispose(() => { freshDisposed = true })
    expect(freshDisposed).toBe(false)
    await h.handle.unload(ADDON_ID, 2)
    expect(freshDisposed).toBe(true)
  })

  it('设置页：旧代次 mountRoot 不再挂载新根，新代次照常', async () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    try {
      const { oldSdk } = await twoGenerations({ page: 'settings', overrides: { mountContainer: container } })
      expect(oldSdk.mountRoot()).toBeNull()
      // 容器内只有 gen2 factory 挂载的 1 个根（现状旧句柄会再挂第 2 个）
      expect(container.childElementCount).toBe(1)
    } finally {
      container.remove()
    }
  })
})

describe('#395 回归钉住：换代 load 指令按最新代次落地（宿主恢复连推 g1/g2）', () => {
  /** 场景还原（T09 集成实证）：宿主恢复（setEnabled→notify 先推旧代次
   *  load，enable 完成递增代次后再推新代次 load）会产生 g1→g2 连推。
   *  串行链按到达序执行后 g1 落地、g2 撞 already-loaded——页面停在旧
   *  代次，宿主权威代次失配、候选上报全被拒收，恢复失效。页面侧正确
   *  语义：不同代次的 load 是换代指令——先释放在场旧代次再装载新代次
   *  （宿主最新代次为准）；同代次重复 load 维持 already-loaded 幂等。 */
  it('unload(g1) → load(g1) → load(g2)：g1 释放留痕、g2 装载成功', async () => {
    const h = harness()
    const factories: number[] = []
    const onFactory = () => factories.push(factories.length)
    registerFactory(h, onFactory)
    await h.handle.load(manifest({ generation: 1 }))
    await h.handle.unload(ADDON_ID, 1)
    registerFactory(h, onFactory)
    const first = await h.handle.load(manifest({ generation: 1 }))
    expect(first.ok).toBe(true)
    registerFactory(h, onFactory)
    const second = await h.handle.load(manifest({ generation: 2 }))
    expect(second.ok).toBe(true)
    expect(factories).toHaveLength(3)
    expect(h.handle.stats().active).toEqual([{ addonId: ADDON_ID, generation: 2 }])
    const history = h.handle.stats().history
    expect(history.some((e) => e.generation === 1 && e.ended === 'released')).toBe(true)
  })

  it('同代次重复 load 仍 already-loaded（幂等语义不变）', async () => {
    const h = harness()
    registerFactory(h, () => {})
    await h.handle.load(manifest({ generation: 1 }))
    const dup = await h.handle.load(manifest({ generation: 1 }))
    expect(dup).toMatchObject({ ok: false, reason: 'already-loaded' })
    expect(h.handle.stats().active).toEqual([{ addonId: ADDON_ID, generation: 1 }])
  })
})

describe('#426 视图身份反查面（experimental.viewIdentity）', () => {
  it('instanceIdOf 反查装配了身份 field 的 view；未装配 view 返回 null', async () => {
    const h = harness()
    let identity: import('../../src/shared/addonPage').VsidianAddonPageSdk['experimental']['viewIdentity'] | undefined
    registerFactory(h, (sdk) => { identity = sdk.experimental.viewIdentity })
    await h.handle.load(manifest())
    expect(identity).toBeDefined()
    const view = new EditorView({
      state: EditorState.create({ extensions: [addonInstanceIdField] }),
      parent: document.body,
    })
    view.dispatch({ effects: setAddonInstanceId.of('main') })
    expect(identity!.instanceIdOf(view)).toBe('main')
    const plain = new EditorView({ state: EditorState.create(), parent: document.body })
    expect(identity!.instanceIdOf(plain)).toBeNull()
    view.destroy()
    plain.destroy()
  })

  it('instanceIdOf 为闭包实现——解构裸传不丢接收者（#426 第 4 条实现形态）', async () => {
    const h = harness()
    let identity: import('../../src/shared/addonPage').VsidianAddonPageSdk['experimental']['viewIdentity'] | undefined
    registerFactory(h, (sdk) => { identity = sdk.experimental.viewIdentity })
    await h.handle.load(manifest())
    const view = new EditorView({
      state: EditorState.create({ extensions: [addonInstanceIdField] }),
      parent: document.body,
    })
    view.dispatch({ effects: setAddonInstanceId.of('embed:h1') })
    const bare = identity!.instanceIdOf
    expect(bare(view)).toBe('embed:h1')
    view.destroy()
  })
})

describe('#476 行为禁用态只读面（behaviorState）：编辑器页与设置页均提供', () => {

  it('编辑器页：工厂收到 sdk.behaviorState，查询返回注入快照、订阅经 runtime 分发', async () => {
    const runtime = new AddonBehaviorEnabledStateRuntime()
    const h = harness({ addonBehaviorEnabledState: runtime })
    let snapshot: unknown
    let notified: unknown[] = []
    registerFactory(h, (sdk) => {
      const facet = sdk.behaviorState
      snapshot = facet?.enabledState()
      facet?.onEnabledChange((state) => notified.push(state))
    })
    await h.handle.load(manifest())
    expect(snapshot).toEqual({ addonRunState: 'enabled', disabled: [] })
    runtime.applyBroadcast({
      disabled: [`${ADDON_ID}#rule-x`],
      addons: [{ addonId: ADDON_ID, addonRunState: 'user-disabled' }],
    })
    expect(notified).toEqual([{ addonRunState: 'user-disabled', disabled: ['rule-x'] }])
  })

  it('设置页：面同样提供（两端点同形——与 behaviors 面的仅编辑器页对照）', async () => {
    const runtime = new AddonBehaviorEnabledStateRuntime()
    const h = harness({ page: 'settings', cm6: undefined, attachExtensions: undefined, addonBehaviorEnabledState: runtime })
    let snapshot: unknown
    registerFactory(h, (sdk) => {
      snapshot = sdk.behaviorState?.enabledState()
    })
    runtime.applyBroadcast({
      disabled: [`${ADDON_ID}#rule-y`],
      addons: [{ addonId: ADDON_ID, addonRunState: 'enabled' }],
    })
    await h.handle.load(manifest({ page: 'settings' }))
    expect(snapshot).toEqual({ addonRunState: 'enabled', disabled: ['rule-y'] })
    // 设置页 behaviors 面仍不提供（既有契约不动——D1）
    let behaviorsFacet: unknown = 'unset'
    registerFactory(h, (sdk) => { behaviorsFacet = sdk.behaviors }, ADDON_ID, h.now() + 5)
    await h.handle.load(manifest({ page: 'settings', generation: 2, scriptUri: 'https://page.test/addon.js' }))
    expect(behaviorsFacet).toBeUndefined()
  })

  it('env 未注入时面为 undefined（旧装配兼容——测试夹具可省略）', async () => {
    const h = harness()
    let facet: unknown = 'unset'
    registerFactory(h, (sdk) => { facet = sdk.behaviorState })
    await h.handle.load(manifest())
    expect(facet).toBeUndefined()
  })

  it('卸载后查询仍返回最后已知快照、订阅被整组件回收（四面回收同款——不依赖组件自觉退订）', async () => {
    const runtime = new AddonBehaviorEnabledStateRuntime()
    const h = harness({ addonBehaviorEnabledState: runtime })
    let facet: import('../../src/shared/addonBehaviors').AddonBehaviorStateFacet | undefined
    const notified: unknown[] = []
    registerFactory(h, (sdk) => {
      facet = sdk.behaviorState
      facet?.onEnabledChange((state) => notified.push(state))
    })
    await h.handle.load(manifest())
    runtime.applyBroadcast({ disabled: [], addons: [{ addonId: ADDON_ID, addonRunState: 'user-disabled' }] })
    expect(notified).toEqual([{ addonRunState: 'user-disabled', disabled: [] }])
    await h.handle.unload(ADDON_ID, 1)
    expect(facet!.enabledState()).toEqual({ addonRunState: 'user-disabled', disabled: [] })
    // 卸载后广播仍到达页面级 runtime：查询路径返回最后已知值，旧代次的
    // 滞留订阅不再分发（releaseLoad 已整组件回收——闭包不滞留）
    runtime.applyBroadcast({ disabled: [], addons: [{ addonId: ADDON_ID, addonRunState: 'enabled' }] })
    expect(notified).toEqual([{ addonRunState: 'user-disabled', disabled: [] }])
    expect(facet!.enabledState()).toEqual({ addonRunState: 'enabled', disabled: [] })
    // 已释放代次的迟到登记为 no-op 退订（isLoadActive 守卫——与全部 SDK
    // 面的记录身份判活同款，不重建 listeners）
    const lateNotified: unknown[] = []
    facet!.onEnabledChange((state) => lateNotified.push(state))
    runtime.applyBroadcast({ disabled: [], addons: [{ addonId: ADDON_ID, addonRunState: 'user-disabled' }] })
    expect(lateNotified).toEqual([])
  })
})

describe('T05（#544）refViews 面：注入、释放守卫与整组件回收', () => {
  it('编辑器页 + 运行时在场 → facet 注入并转发（身份由装载器注入）；释放后代次迟到请求拒绝 released', async () => {
    const calls: Array<{ addonId: string; generation: number }> = []
    const released: string[] = []
    const runtime = {
      requestPopup: (addonId: string, generation: number) => {
        calls.push({ addonId, generation })
        return Promise.resolve({ ok: true as const, handle: { close: () => true, isActive: () => true } })
      },
      mountEmbed: () => Promise.resolve({ ok: false as const, reason: 'invalid-request' as const }),
      releaseAddon: (addonId: string) => {
        released.push(addonId)
      },
    }
    const h = harness({ addonRefViews: runtime })
    let facet: import('../../src/shared/addonRefViews').AddonSdkRefViewsFacet | undefined
    registerFactory(h, (sdk) => {
      facet = sdk.refViews
    })
    await h.handle.load(manifest())
    expect(facet).toBeDefined()
    const outcome = await facet!.requestPopup({ source: 'main', target: { path: 'b.md' }, trigger: {} as HTMLElement })
    expect(outcome.ok).toBe(true)
    expect(calls).toEqual([{ addonId: ADDON_ID, generation: 1 }])
    // 卸载：整组件回收（浮窗关闭经 releaseAddon）+ 迟到请求拒绝 released
    await h.handle.unload(ADDON_ID, 1)
    expect(released).toEqual([ADDON_ID])
    expect(await facet!.requestPopup({ source: 'main', target: { path: 'b.md' }, trigger: {} as HTMLElement }))
      .toEqual({ ok: false, reason: 'released' })
  })

  it('T06（#545）mountEmbed 同款注入与守卫：转发身份注入、释放后迟到挂载拒绝 released', async () => {
    const calls: Array<{ addonId: string; generation: number }> = []
    const runtime = {
      requestPopup: () => Promise.resolve({ ok: false as const, reason: 'view-disposed' as const }),
      mountEmbed: (addonId: string, generation: number) => {
        calls.push({ addonId, generation })
        return Promise.resolve({
          ok: true as const,
          handle: { release: () => true, isActive: () => true },
        })
      },
      releaseAddon: () => {},
    }
    const h = harness({ addonRefViews: runtime })
    let facet: import('../../src/shared/addonRefViews').AddonSdkRefViewsFacet | undefined
    registerFactory(h, (sdk) => {
      facet = sdk.refViews
    })
    await h.handle.load(manifest())
    const outcome = await facet!.mountEmbed({ source: 'main', target: { path: 'b.md' }, container: {} as HTMLElement })
    expect(outcome.ok).toBe(true)
    expect(calls).toEqual([{ addonId: ADDON_ID, generation: 1 }])
    await h.handle.unload(ADDON_ID, 1)
    expect(await facet!.mountEmbed({ source: 'main', target: { path: 'b.md' }, container: {} as HTMLElement }))
      .toEqual({ ok: false, reason: 'released' })
  })

  it('运行时缺席（最小装配）→ facet 为 undefined（旧装配兼容）', async () => {
    const h = harness()
    let facet: import('../../src/shared/addonRefViews').AddonSdkRefViewsFacet | undefined = 'unset' as unknown as undefined
    registerFactory(h, (sdk) => {
      facet = sdk.refViews
    })
    await h.handle.load(manifest())
    expect(facet).toBeUndefined()
  })
})

// ---- #546 T07 主题环境面（SDK themeEnvironment）----

describe('T07 主题环境面', () => {
  it('组件订阅回调异常上报归属组件故障，其他组件仍收到明暗变化', async () => {
    const hub = installThemeEnvironmentHub({ dark: false, highContrast: false })
    const h = harness({ themeEnvironment: hub })
    registerFactory(h, (sdk) => {
      sdk.themeEnvironment!.onChange(() => { throw new Error('theme callback failed') })
    })
    await h.handle.load(manifest())
    let received = false
    hub.subscribe('other.pack', 1, () => { received = true })
    hub.applyEnvironment({ dark: true, highContrast: false })
    expect(h.sent).toContainEqual(expect.objectContaining({ type: 'addon.faulted', addonId: ADDON_ID, reason: 'theme-environment: Error: theme callback failed' }))
    expect(received).toBe(true)
  })
  function themeHubHarness() {
    const calls: Array<{ kind: string; addonId?: string; generation?: number }> = []
    const hub = {
      current: () => ({ dark: true, highContrast: false }),
      subscribe: (addonId: string, generation: number) => {
        calls.push({ kind: 'subscribe', addonId, generation })
        return () => calls.push({ kind: 'off', addonId })
      },
      releaseAddon: (addonId: string) => calls.push({ kind: 'release', addonId }),
    }
    const h = harness({ themeEnvironment: hub })
    return { h, calls }
  }

  it('编辑器页提供 themeEnvironment 面：get 读 hub 快照、onChange 经 hub 按代次登记、卸载整组回收', async () => {
    const { h, calls } = themeHubHarness()
    let capturedSdk: VsidianAddonPageSdk | undefined
    registerFactory(h, (sdk) => {
      capturedSdk = sdk
    })
    await h.handle.load(manifest())
    expect(capturedSdk!.themeEnvironment).toBeDefined()
    expect(capturedSdk!.themeEnvironment!.get()).toEqual({ dark: true, highContrast: false })
    const off = capturedSdk!.themeEnvironment!.onChange(() => {})
    expect(typeof off).toBe('function')
    expect(calls).toContainEqual({ kind: 'subscribe', addonId: ADDON_ID, generation: 1 })
    await h.handle.unload(ADDON_ID, 1)
    expect(calls).toContainEqual({ kind: 'release', addonId: ADDON_ID })
  })

  it('已释放代次的迟到订阅登记为 no-op 退订（不滞留回调）', async () => {
    const { h, calls } = themeHubHarness()
    let capturedSdk: VsidianAddonPageSdk | undefined
    registerFactory(h, (sdk) => {
      capturedSdk = sdk
    })
    await h.handle.load(manifest())
    await h.handle.unload(ADDON_ID, 1)
    const off = capturedSdk!.themeEnvironment!.onChange(() => {})
    expect(calls.filter((c) => c.kind === 'subscribe')).toHaveLength(0)
    expect(typeof off).toBe('function')
  })

  it('设置页不提供 themeEnvironment 面（hub 在场也不挂）', async () => {
    const sent: AddonPageOutbound[] = []
    const registrations: AddonPageRegistration[] = []
    ;(globalThis as unknown as Record<string, unknown>)[ADDON_PAGE_REGISTRY_GLOBAL] = registrations
    const handle = installAddonPageLoader({
      page: 'settings',
      send: (message) => sent.push(message),
      loadScript: (uri) => Promise.resolve(uri === 'https://page.test/addon.js' ? { ok: true } : { ok: false, error: 'no fixture' }),
      loadCss: () => Promise.resolve('authorized' as const),
      themeEnvironment: {
        current: () => ({ dark: false, highContrast: false }),
        subscribe: () => () => {},
        releaseAddon: () => {},
      },
    })
    let captured: VsidianAddonPageSdk | undefined
    registrations.push({
      addonId: ADDON_ID,
      factory: (sdk) => {
        captured = sdk
      },
      registeredAt: 1,
    })
    await handle.load({ ...manifest(), page: 'settings' })
    expect(captured?.themeEnvironment).toBeUndefined()
  })
})

describe('#792 编辑器 SDK 发起本组件设置跳转', () => {
  it('按装载身份发送，拒绝无效文案/目标，卸载后不再发消息', async () => {
    const navigateSettings = vi.fn()
    const h = harness({ navigateSettings })
    let sdk!: VsidianAddonPageSdk
    registerFactory(h, (value) => { sdk = value })
    await h.handle.load(manifest())
    const target = { kind: 'group', key: 'tools', addonId: 'foreign.addon' } as const
    const toast = { severity: 'warning', text: { zh: '请先配置路径', en: 'Set the path' } } as const
    const open = sdk.settingsNavigation?.open
    expect(open?.(target, toast)).toBe(true)
    const request = navigateSettings.mock.calls[0]![0]
    expect(request).toEqual({ kind: 'addonSettings.navigate', addonId: ADDON_ID, generation: 1,
      target: { kind: 'group', key: 'tools' }, toast })
    expect(isWebviewToHost(request)).toBe(true)
    expect(isWebviewToHost({ ...request, generation: -1 })).toBe(false)
    expect(isWebviewToHost({ ...request, target: { kind: 'other', key: 'tools' } })).toBe(false)
    expect(isWebviewToHost({ ...request, toast: { severity: 'bad', text: 'text' } })).toBe(false)
    expect(open?.({ kind: 'def', key: '' })).toBe(false)
    expect(open?.(target, { severity: 'error', text: { en: ' ' } })).toBe(false)
    await h.handle.unload(ADDON_ID, 1)
    expect(open?.(target, toast)).toBe(false)
    expect(navigateSettings).toHaveBeenCalledTimes(1)
  })
})

describe('#799 可选设置控件', () => {
  async function setup() {
    installLocale('zh-cn', LOCALE_MESSAGES['zh-cn'])
    const send = vi.fn()
    const manage = vi.fn()
    const runtime = new AddonSettingsControlsRuntime(send, manage)
    const h = harness({ page: 'settings', addonSettingsControls: runtime })
    let sdk!: VsidianAddonPageSdk
    registerFactory(h, (received) => { sdk = received })
    await h.handle.load(manifest({ page: 'settings' }))
    const root = sdk.mountRoot()!
    const release = () => h.handle.unload(ADDON_ID, 1)
    return { ui: sdk.settingsControls!, root, runtime, send, manage, release, h }
  }

  it('没有单项授权数据时可直接定位自身权限，页面退场后不再跳转', async () => {
    const { ui, send, manage, release } = await setup()
    ui.managePermissions!()
    expect(manage).toHaveBeenCalledWith('addon:' + ADDON_ID)
    await release()
    ui.managePermissions!()
    expect(manage).toHaveBeenCalledTimes(1)
    expect(send).not.toHaveBeenCalled()
  })

  it('路径仍在而运行文件不可用时，展示具体缺项和重新检测，不误报可用', async () => {
    const { ui, send, runtime, root, release } = await setup()
    const row = ui.resource({ kind: 'tool', label: 'Draw', tool: 'draw' })
    root.append(row.element)
    runtime.accept({ kind: 'addonSettings.toolState', addonId: ADDON_ID, generation: 1, request: send.mock.calls[0][0].request,
      reply: { state: { tool: 'draw', host: 'ci', remote: true, status: 'available', path: '/bin/draw', missingRuntime: 'draw.sty' } } })
    expect(row.element.textContent).toContain('draw.sty')
    expect(row.element.textContent).not.toContain('路径可用')
    expect(row.element.querySelector('[data-tone="warning"]')).toBeTruthy()
    expect(row.element.querySelector('[data-action="recheck"]')).toBeTruthy()
    await release()
  })

  it('#801 工具各自核对已存路径，跨工具、跨代、释放后的复查不能覆盖新状态', async () => {
    const { ui, root, runtime, send, release } = await setup()
    expect(ui.toolPicker).toBe(true)
    const onState = vi.fn()
    const item = ui.resource({ kind: 'tool', label: 'Draw', tool: 'draw', onState })
    root.append(item.element)
    const sent = () => send.mock.calls.at(-1)![0]
    expect(sent().command).toEqual({ action: 'check', tool: 'draw' })
    const first = sent().request
    const accept = (request: number, tool: string, generation = 1) => runtime.accept({
      kind: 'addonSettings.toolState', addonId: ADDON_ID, generation, request,
      reply: { state: { tool, host: 'ci', remote: true, status: 'unconfigured' } },
    })
    item.update({ kind: 'tool', label: 'Convert', tool: 'convert', required: false, onState })
    const second = sent().request
    expect(second).not.toEqual(first)
    expect(isWebviewToHost(sent())).toBe(true)
    accept(first, 'draw')
    accept(second, 'convert', 2)
    expect(onState).not.toHaveBeenCalled()
    accept(second, 'convert')
    expect(item.element.textContent).toContain('远端：ci')
    expect(item.element.querySelector('[data-tone="neutral"]')?.textContent).toContain('未配置')
    expect(item.element.querySelectorAll('button')).toHaveLength(2)
    item.element.querySelector<HTMLButtonElement>('[data-action="recheck"]')!.click()
    expect(sent().command).toEqual({ action: 'check', tool: 'convert' })
    await settle()
    expect(onState).toHaveBeenCalledTimes(1)
    const count = send.mock.calls.length
    await release()
    accept(sent().request, 'convert')
    item.element.querySelector('button')?.click()
    expect(onState).toHaveBeenCalledTimes(1)
    expect(send).toHaveBeenCalledTimes(count)
  })

  it('不使用时不检查资源；编辑器无此面；释放旧代次后不再响应权限和工具动作', async () => {
    const { ui, runtime, root, send, manage, release } = await setup()
    const editor = harness({ page: 'editor', addonSettingsControls: runtime })
    let editorSdk!: VsidianAddonPageSdk
    registerFactory(editor, sdk => { editorSdk = sdk })
    await editor.handle.load(manifest())
    expect(editorSdk.settingsControls).toBeUndefined()
    const request = vi.fn()
    const revoke = vi.fn()
    const configure = vi.fn()
    const scope = { operation: 'read' as const, source: 'A.md', target: '../chart.csv' }
    const permission = ui.permission({ ...scope, granted: false, request })
    const tool = ui.resource({ kind: 'tool', label: 'Compiler', status: { tone: 'neutral', text: '1.0' }, configure })
    const builtin = ui.resource({ kind: 'bundled', label: 'Parser' })
    root.append(permission.element, tool.element, builtin.element)
    expect(send).not.toHaveBeenCalled()
    expect(builtin.element.querySelector('button')).toBeNull()
    expect(builtin.element.textContent).toContain('已内置')
    expect(tool.element.querySelectorAll('button')).toHaveLength(1)
    const config = tool.element.querySelector('button')!
    config.click()
    expect(request).not.toHaveBeenCalled()
    permission.element.querySelector('button')!.click()
    expect(request).toHaveBeenCalledTimes(1)
    permission.update({ ...scope, granted: true, revoke })
    const [cancel, management] = permission.element.querySelectorAll('button')
    cancel.click()
    expect(revoke).toHaveBeenCalledTimes(1)
    management.click()
    expect(manage).toHaveBeenCalledWith('addon:' + ADDON_ID)
    await release()
    cancel.click()
    management.click()
    config.click()
    ui.resource({ kind: 'package', resource: 'late', label: 'Later' })
    expect(send).not.toHaveBeenCalled()
    expect(revoke).toHaveBeenCalledTimes(1)
    expect(configure).toHaveBeenCalledTimes(1)
    expect(manage).toHaveBeenCalledTimes(1)
  })

  it('自定义下载源只在显式选中且 ID 有效时显示；控件不把根地址带回宿主', async () => {
    const { ui, root, runtime, send, release } = await setup()
    const model = { kind: 'package' as const, resource: 'engine', label: 'Chart' }
    const automatic = ui.resource(model)
    const custom = ui.resource({ ...model, source: 'custom' })
    root.append(automatic.element, custom.element)
    const accept = (customSourceId?: string) => runtime.accept({
      kind: 'addonSettings.resourceState', addonId: ADDON_ID, generation: 1,
      snapshot: { state: { host: 'test', remote: false, directory: '/model', customSourceId,
        versions: [{ resource: 'engine', version: '1', status: 'missing', selected: false, sources: [] }] } },
    })
    const download = () => custom.element.querySelector<HTMLButtonElement>('[data-action="download"]')
    accept()
    expect(download()).toBeNull()
    accept('custom')
    expect(automatic.element.querySelector('[data-action="download"]')).toBeNull()
    expect(download()?.textContent).toBe('下载')
    download()!.click()
    expect(send).toHaveBeenLastCalledWith({ kind: 'addonSettings.resources', action: 'download',
      addonId: ADDON_ID, generation: 1, resource: model.resource, version: '1', source: 'custom' })
    accept('other')
    expect(download()).toBeNull()
    accept()
    expect(download()).toBeNull()
    await release()
  })

  it('资源回调能按当前路径更新控件，后续绘制不覆盖选择；代次释放后拒收', async () => {
    const { ui, root, runtime, release } = await setup()
    const onState = vi.fn(() => {
      item.update({ kind: 'package', resource: 'engine', label: 'Selected', required: false })
    })
    const item = ui.resource({ kind: 'package', resource: 'engine', label: 'Pending', onState })
    root.append(item.element)
    const accept = () => runtime.accept({
      kind: 'addonSettings.resourceState', addonId: ADDON_ID, generation: 1,
      snapshot: { state: { host: 'test', remote: true, directory: '/data',
        versions: [{ resource: 'engine', version: '1', status: 'missing', selected: false, sources: [] }] } },
    })
    accept()
    await settle()
    expect(item.element.textContent).toContain('Selected')
    expect(item.element.textContent).toContain('远端')
    expect(item.element.querySelectorAll('button')).toHaveLength(1)
    expect(item.element.querySelector('button')!.textContent).toEqual('导入')
    expect(onState).toHaveBeenCalledTimes(1)
    await release()
    accept()
    expect(onState).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['download-failed', 'addons.control.downloadFailed'],
    ['invalid-package', 'addons.control.invalidPackage'],
  ] as const)('资源错误码 %s 使用独立的双语文案，切换语言时刷新', async (reason, key) => {
    const { ui, root, runtime, release } = await setup()
    const item = ui.resource({ kind: 'package', resource: 'engine', label: 'Engine' })
    root.append(item.element)
    runtime.accept({
      kind: 'addonSettings.resourceState', addonId: ADDON_ID, generation: 1,
      snapshot: {
        state: { host: 'test', remote: false, directory: '/data',
          versions: [{ resource: 'engine', version: '1', status: 'missing', selected: false, sources: [] }] },
        error: { resource: 'engine', reason },
      },
    })
    expect(item.element.textContent).toContain(LOCALE_MESSAGES['zh-cn'][key])
    installLocale('en', LOCALE_MESSAGES.en)
    expect(item.element.textContent).toContain(LOCALE_MESSAGES.en[key])
    await release()
  })

  it('更新保留展开与内容；资源状态按装载代次接收，未选路径不发告警', async () => {
    const { ui, root, runtime, send, release } = await setup()
    const label = { zh: '图表', en: 'Chart' }
    const toggle = { checked: false, onChange: vi.fn() }
    const group = ui.expandable({ label, toggle })
    const item = ui.resource({ kind: 'package', resource: 'engine', label, required: false })
    const status = ui.status({ tone: 'ready', text: label })
    group.content.append(item.element, status.element)
    root.append(group.element)
    group.element.open = true
    group.update({ label, toggle, status: { tone: 'neutral', text: label } })
    expect(group.element.open).toBe(true)
    expect(group.content.contains(item.element)).toBe(true)
    expect(send).toHaveBeenCalledWith({ kind: 'addonSettings.resources', addonId: ADDON_ID, generation: 1, action: 'check' })
    const state = (generation: number, status: 'missing' | 'invalid' | 'incompatible' | 'inaccessible') => runtime.accept({
      kind: 'addonSettings.resourceState', addonId: ADDON_ID, generation,
      snapshot: { state: { host: 'remote', remote: true, directory: '/var/remote',
        versions: [{ resource: 'engine', version: '2', status, selected: false, sources: ['cdn'] }] } },
    })
    state(2, 'missing')
    expect(item.element.querySelector('button')).toBeNull()
    state(1, 'missing')
    expect(item.element.querySelector('[data-tone="neutral"]')).not.toBeNull()
    expect(item.element.textContent).toContain('remote')
    item.element.querySelector('button')!.click()
    expect(send).toHaveBeenLastCalledWith(expect.objectContaining({ resource: 'engine', version: '2', action: 'download' }))
    const texts = new Set<string>()
    for (const name of ['missing', 'invalid', 'incompatible', 'inaccessible'] as const) {
      state(1, name)
      texts.add(item.element.textContent!)
    }
    expect(texts.size).toBe(4)
    item.dispose()
    installLocale('en', LOCALE_MESSAGES.en)
    expect(status.element.textContent).toContain('Chart')
    expect(group.element.open).toBe(true)
    expect(group.content.contains(item.element)).toBe(false)
    await release()
  })
})

// ---- #553 设置页上下文面（settingsContext）：仅设置页提供 ----

describe('#553 设置页上下文面（settingsContext）：作用域与定位目标', () => {
  it('设置页注入：工厂收到 sdk.settingsContext（默认快照 user + 无定位）；编辑器页与 env 未注入时为 undefined', async () => {
    const runtime = new AddonSettingsContextRuntime()
    const h = harness({ page: 'settings', cm6: undefined, attachExtensions: undefined, addonSettingsContext: runtime })
    let facet: import('../../src/shared/addonSettingsContextApi').AddonSettingsContextFacet | undefined
    registerFactory(h, (sdk) => { facet = sdk.settingsContext })
    await h.handle.load(manifest({ page: 'settings' }))
    expect(facet).toBeTruthy()
    expect(facet!.scopeState()).toEqual({ scope: 'user', hasWorkspace: true })
    expect(facet!.locateTarget()).toBeNull()
    // 编辑器页不提供（同 behaviors 面的仅编辑器页对照）
    const h2 = harness()
    let facet2: unknown = 'unset'
    registerFactory(h2, (sdk) => { facet2 = sdk.settingsContext })
    await h2.handle.load(manifest())
    expect(facet2).toBeUndefined()
    // 设置页但 env 未注入 runtime（旧装配/最小夹具兼容）
    const h3 = harness({ page: 'settings' })
    let facet3: unknown = 'unset'
    registerFactory(h3, (sdk) => { facet3 = sdk.settingsContext })
    await h3.handle.load(manifest({ page: 'settings' }))
    expect(facet3).toBeUndefined()
  })

  it('作用域：applyScope 变化经订阅分发（等值不分发）；退订后不再收；查询恒返回当前快照', async () => {
    const runtime = new AddonSettingsContextRuntime()
    const h = harness({ page: 'settings', cm6: undefined, attachExtensions: undefined, addonSettingsContext: runtime })
    const seen: unknown[] = []
    registerFactory(h, (sdk) => {
      sdk.settingsContext?.onScopeChange((state) => seen.push(state))
    })
    await h.handle.load(manifest({ page: 'settings' }))
    runtime.applyScope({ scope: 'workspace', hasWorkspace: true })
    expect(seen).toEqual([{ scope: 'workspace', hasWorkspace: true }])
    // 等值重复不分发
    runtime.applyScope({ scope: 'workspace', hasWorkspace: true })
    expect(seen).toHaveLength(1)
    // hasWorkspace 变化分发（无工作区状态随宿主推送）
    runtime.applyScope({ scope: 'workspace', hasWorkspace: false })
    expect(seen).toHaveLength(2)
    // 退订生效（facet 自身订阅仍在——变化继续到达它；已退订的独立订阅不再收）
    const lateSeen: unknown[] = []
    const unsubscribe = runtime.subscribeScope(ADDON_ID, () => lateSeen.push('late'))
    unsubscribe()
    runtime.applyScope({ scope: 'user', hasWorkspace: true })
    expect(seen).toHaveLength(3)
    expect(lateSeen).toEqual([])
  })

  it('定位目标：订阅即回放归属组件的挂起目标（页面装载晚于定位到达的补投）；后续定向交付与 null 清除', async () => {
    const runtime = new AddonSettingsContextRuntime()
    // 定位先于页面装载到达（搜索跳转在装载完成前发起）
    runtime.deliverLocateTarget(ADDON_ID, { kind: 'def', key: 'theme' })
    const h = harness({ page: 'settings', cm6: undefined, attachExtensions: undefined, addonSettingsContext: runtime })
    const seen: unknown[] = []
    registerFactory(h, (sdk) => {
      expect(sdk.settingsContext!.locateTarget()).toEqual({ kind: 'def', key: 'theme' })
      sdk.settingsContext?.onLocateTarget((target) => seen.push(target))
    })
    await h.handle.load(manifest({ page: 'settings' }))
    // 订阅即回放归属本组件的挂起目标
    expect(seen).toEqual([{ kind: 'def', key: 'theme' }])
    runtime.deliverLocateTarget(ADDON_ID, { kind: 'group', key: 'appearance' })
    expect(seen).toEqual([{ kind: 'def', key: 'theme' }, { kind: 'group', key: 'appearance' }])
    // null = 清除（组件据此退场页内定位态）
    runtime.clearLocateTarget()
    expect(seen[2]).toBeNull()
    expect(h.sent.length).toBeGreaterThan(0)
  })

  it('#555 定向交付：他组件的定位目标不投递、不回放（归属正确性）', async () => {
    const runtime = new AddonSettingsContextRuntime()
    // 他组件（B）的目标先到达——本组件（A）装载后不得回放、不得投递
    runtime.deliverLocateTarget('other.addon', { kind: 'def', key: 'only-b' })
    const h = harness({ page: 'settings', cm6: undefined, attachExtensions: undefined, addonSettingsContext: runtime })
    const seen: unknown[] = []
    registerFactory(h, (sdk) => {
      expect(sdk.settingsContext!.locateTarget()).toBeNull()
      sdk.settingsContext?.onLocateTarget((target) => seen.push(target))
    })
    await h.handle.load(manifest({ page: 'settings' }))
    expect(seen).toEqual([])
    // 他组件目标的后续交付与本组件的清除都不到本组件订阅者
    runtime.deliverLocateTarget('other.addon', { kind: 'group', key: 'g' })
    runtime.clearLocateTarget()
    expect(seen).toEqual([])
    // 归属本组件的目标正常到达（重复交付不去重——等值也是有效信号）
    runtime.deliverLocateTarget(ADDON_ID, { kind: 'def', key: 'flag' })
    runtime.deliverLocateTarget(ADDON_ID, { kind: 'def', key: 'flag' })
    expect(seen).toEqual([{ kind: 'def', key: 'flag' }, { kind: 'def', key: 'flag' }])
  })

  it('释放整组回收：unload 后定向交付不触达旧订阅（查询仍返回归属当前值）；已释放代次的迟到订阅为 no-op', async () => {
    const runtime = new AddonSettingsContextRuntime()
    const h = harness({ page: 'settings', cm6: undefined, attachExtensions: undefined, addonSettingsContext: runtime })
    let facet: import('../../src/shared/addonSettingsContextApi').AddonSettingsContextFacet | undefined
    const scopeSeen: unknown[] = []
    const locateSeen: unknown[] = []
    registerFactory(h, (sdk) => {
      facet = sdk.settingsContext
      sdk.settingsContext?.onScopeChange((state) => scopeSeen.push(state))
      sdk.settingsContext?.onLocateTarget((target) => locateSeen.push(target))
    })
    await h.handle.load(manifest({ page: 'settings' }))
    runtime.applyScope({ scope: 'workspace', hasWorkspace: true })
    runtime.deliverLocateTarget(ADDON_ID, { kind: 'def', key: 'flag' })
    expect(scopeSeen).toHaveLength(1)
    expect(locateSeen).toEqual([{ kind: 'def', key: 'flag' }])
    await h.handle.unload(ADDON_ID, 1)
    // 卸载后页面级 runtime 仍可用（新代次还会消费）：旧代次订阅不再分发
    runtime.applyScope({ scope: 'user', hasWorkspace: true })
    runtime.deliverLocateTarget(ADDON_ID, { kind: 'group', key: 'behavior' })
    expect(scopeSeen).toHaveLength(1)
    expect(locateSeen).toEqual([{ kind: 'def', key: 'flag' }])
    // 查询路径不受代次影响（只读无副作用——拉到的是归属该组件的当前值）
    expect(facet!.scopeState()).toEqual({ scope: 'user', hasWorkspace: true })
    expect(facet!.locateTarget()).toEqual({ kind: 'group', key: 'behavior' })
    // 已释放代次的迟到登记为 no-op 退订（isLoadActive 守卫——回放也不触发）
    const lateSeen: unknown[] = []
    facet!.onLocateTarget((target) => lateSeen.push(target))
    runtime.deliverLocateTarget(ADDON_ID, { kind: 'def', key: 'late' })
    expect(lateSeen).toEqual([])
  })
})

describe('rendererSources 按需注入与 settings.js 打包隔离', () => {
  it('省略 rendererSources 时 SDK renderers.references/execution 为 undefined；注入后正常暴露', async () => {
    const hWithout = harness({ addonRenderers: installAddonRenderersBridge(() => {}) })
    let sdkWithout: VsidianAddonPageSdk | undefined
    registerFactory(hWithout, (sdk) => { sdkWithout = sdk })
    await hWithout.handle.load(manifest())
    expect(sdkWithout?.renderers?.references).toBeUndefined()
    expect(sdkWithout?.renderers?.execution).toBeUndefined()
    await hWithout.handle.disposeAll()

    const sources = installRendererSources(() => {})
    const hWith = harness({ addonRenderers: installAddonRenderersBridge(() => {}), rendererSources: sources })
    let sdkWith: VsidianAddonPageSdk | undefined
    registerFactory(hWith, (sdk) => { sdkWith = sdk })
    await hWith.handle.load(manifest())
    expect(typeof sdkWith?.renderers?.references?.read).toBe('function')
    expect(typeof sdkWith?.renderers?.execution?.run).toBe('function')
    await hWith.handle.disposeAll()
  })

  it('settingsMain.ts 内存打包产物零 @lezer/markdown、零 @lezer/common、零 @lezer/highlight、零 rendererSources.ts', () => {
    const repoRoot = path.resolve(__dirname, '../..')
    // jsdom 的 Uint8Array 与 Node TextEncoder 跨 realm 会触发 esbuild 断言，
    // 经真实 Node 子进程执行内存 esbuild 核实 metafile（不写盘）。
    const script = `
      import * as esbuild from 'esbuild'
      const res = await esbuild.build({
        entryPoints: ['src/webview/settingsMain.ts'],
        outfile: 'out/webview/settings.js',
        bundle: true,
        platform: 'browser',
        format: 'iife',
        target: 'chrome118',
        minify: true,
        loader: { '.woff2': 'file', '.svg': 'file' },
        assetNames: 'assets/[name]',
        write: false,
        metafile: true,
        logLevel: 'silent',
      })
      const jsKey = Object.keys(res.metafile.outputs).find((k) => k.endsWith('.js'))
      process.stdout.write(JSON.stringify(Object.keys(res.metafile.outputs[jsKey].inputs)))
    `
    const inputPaths = JSON.parse(
      execFileSync(process.execPath, ['--input-type=module', '-e', script], {
        cwd: repoRoot,
        encoding: 'utf8',
      }),
    ) as string[]
    expect(inputPaths.filter((p) => p.includes('@lezer/markdown'))).toEqual([])
    expect(inputPaths.filter((p) => p.includes('@lezer/common'))).toEqual([])
    expect(inputPaths.filter((p) => p.includes('@lezer/highlight'))).toEqual([])
    expect(inputPaths.filter((p) => p.endsWith('/rendererSources.ts') || p === 'src/webview/rendererSources.ts')).toEqual([])
  })
})
