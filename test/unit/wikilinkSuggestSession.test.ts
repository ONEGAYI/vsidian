// 双链联想会话层契约（工单 #378 T03，jsdom 生产控制器）：目标区重编辑
// 二次触发矩阵、#／^／| 转阶段按键仲裁、占位状态守卫与异步高亮保留——
// 经 WebviewSyncController 全量装配（keymap 优先级与生产一致），按键用
// 真实 keydown 分发。宿主侧由测试扮演：读出站 wikilink.query 并回灌
// wikilink.query.result。浏览器层（wikilinkSuggest.mjs）用真实键盘/IME
// 验证同一链路，本层覆盖矩阵广度。
// @vitest-environment jsdom
import { describe, expect, it, beforeEach, vi, afterEach } from 'vitest'
import { EditorSelection } from '@codemirror/state'
import { KeybindingRouter } from '../../src/webview/keybindingRouter'
import { keymap } from '@codemirror/view'
import { defaultKeymap } from '@codemirror/commands'
import { WebviewSyncController, type VsCodeBridge } from '../../src/webview/syncController'
import { installLocale } from '../../src/shared/i18n'
import type { AddonSuggestionItem } from '../../src/shared/addonSuggestions'
import { findWikilinkTargetField } from '../../src/shared/wikilinkField'
import { WikilinkFiles } from '../../src/webview/wikilinkFiles'
import { zhCn } from '../../src/shared/locales/zh-cn'
import type { WebviewToHost, WikilinkBlockItem, WikilinkCandidateItem, WikilinkHeadingItem } from '../../src/shared/protocol'

if (Range.prototype.getClientRects === undefined) {
  ;(Range.prototype as unknown as { getClientRects(): DOMRectList }).getClientRects =
    () => [] as unknown as DOMRectList
}
// jsdom 无 scrollIntoView（候选高亮滚动定位）；静默 polyfill
if (typeof Element !== 'undefined' && Element.prototype.scrollIntoView === undefined) {
  ;(Element.prototype as unknown as { scrollIntoView(): void }).scrollIntoView = () => {}
}

installLocale('zh-cn', zhCn)

function setup(text: string) {
  const sent: WebviewToHost[] = []
  const bridge: VsCodeBridge = {
    postMessage: (message) => sent.push(message as WebviewToHost),
    getState: () => undefined,
    setState: () => {},
  }
  const controller = new WebviewSyncController(bridge)
  controller.mount(document.body.appendChild(document.createElement('div')), [keymap.of(defaultKeymap)])
  controller.handleHostMessage({ kind: 'init', sessionId: 't03-session', docUri: 'file:///t03.md', version: 1, text })
  controller.getView()!.focus()
  return { controller, sent, view: controller.getView()! }
}

const press = (view: ReturnType<typeof setup>['view'], key: string) => {
  view.contentDOM.dispatchEvent(
    new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }),
  )
}

const locate = (c: ReturnType<typeof setup>['controller'], offset: number) => {
  c.handleHostMessage({ kind: 'view.locate', offset })
}

/** 模拟用户键入（光标随插入后移，与真实 DOM 输入同构） */
const typeAt = async (view: ReturnType<typeof setup>['view'], pos: number, text: string) => {
  view.dispatch({
    changes: { from: pos, insert: text },
    selection: { anchor: pos + text.length },
    userEvent: 'input.type',
  })
  // 联想在同一轮配对补全和行为链之后仲裁。
  await Promise.resolve()
}

/** 模拟用户删除（光标落在删除区起点） */
const deleteAt = (view: ReturnType<typeof setup>['view'], from: number, to: number) => {
  view.dispatch({
    changes: { from, to },
    selection: { anchor: from },
    userEvent: 'delete.backward',
  })
}

const queries = (sent: WebviewToHost[]) =>
  sent.filter((m): m is Extract<WebviewToHost, { kind: 'wikilink.query' }> => m.kind === 'wikilink.query')

const lastQuery = (sent: WebviewToHost[]) => queries(sent).at(-1)

/** #379 T04：标题查询出站记录 */
const headingQueries = (sent: WebviewToHost[]) =>
  sent.filter((m): m is Extract<WebviewToHost, { kind: 'wikilink.heading.query' }> =>
    m.kind === 'wikilink.heading.query')

const lastHeadingQuery = (sent: WebviewToHost[]) => headingQueries(sent).at(-1)

/** #380 T05：块查询出站记录 */
const blockQueries = (sent: WebviewToHost[]) =>
  sent.filter((m): m is Extract<WebviewToHost, { kind: 'wikilink.block.query' }> =>
    m.kind === 'wikilink.block.query')

const lastBlockQuery = (sent: WebviewToHost[]) => blockQueries(sent).at(-1)

/** 以最新出站标题查询回灌应答（宿主扮演；#379 T04） */
function respondHeading(
  c: ReturnType<typeof setup>['controller'],
  sent: WebviewToHost[],
  items: WikilinkHeadingItem[],
  targetVersion = 1,
) {
  const q = lastHeadingQuery(sent)
  if (!q) {
    throw new Error('缺少待应答的 wikilink.heading.query')
  }
  c.handleHostMessage({
    kind: 'wikilink.heading.query.result', sessionId: q.sessionId, docUri: q.docUri,
    reqId: q.reqId, generation: q.generation, status: 'ready',
    targetVersion, items,
  })
}

/** 以最新出站标题查询回灌失败状态（宿主扮演；#379 T04） */
function respondHeadingUnavailable(
  c: ReturnType<typeof setup>['controller'],
  sent: WebviewToHost[],
  reason: 'no-workspace' | 'target-not-found' | 'target-not-md' | 'read-error' | 'target-ambiguous' | 'target-pending',
) {
  const q = lastHeadingQuery(sent)
  if (!q) {
    throw new Error('缺少待应答的 wikilink.heading.query')
  }
  c.handleHostMessage({
    kind: 'wikilink.heading.query.result', sessionId: q.sessionId, docUri: q.docUri,
    reqId: q.reqId, generation: q.generation, status: 'unavailable', reason,
  })
}

/** 以最新出站查询回灌候选（宿主扮演）；同 reqId/generation 再次回灌即
 *  模拟宿主「更新帧」（部分结果→完整结果的流式推送） */
function respond(
  c: ReturnType<typeof setup>['controller'],
  sent: WebviewToHost[],
  items: WikilinkCandidateItem[],
) {
  const q = lastQuery(sent)
  if (!q) {
    throw new Error('缺少待应答的 wikilink.query')
  }
  c.handleHostMessage({
    kind: 'wikilink.query.result', sessionId: q.sessionId, docUri: q.docUri,
    reqId: q.reqId, generation: q.generation, status: 'ready',
    updating: false, total: items.length, items,
  })
}

const FANGAN: WikilinkCandidateItem = {
  id: 'C:\\vault\\资料\\方案.md', name: '方案.md', dir: '资料', relPath: '资料/方案.md',
  insertPath: '../资料/方案.md', alias: '方案', mtimeMs: 1000, score: 0,
  labelHighlights: [], dirHighlights: [],
}
const TONGZHI: WikilinkCandidateItem = {
  id: 'C:\\vault\\通知.md', name: '通知.md', dir: '', relPath: '通知.md',
  insertPath: '../通知.md', alias: '通知', mtimeMs: 2000, score: 0,
  labelHighlights: [], dirHighlights: [],
}

const POPUP = '.vsidian-wikilink-suggest'
const ITEM = '.vsidian-wikilink-suggest-item'
const ACTIVE = '.vsidian-wikilink-suggest-item-active'
const STATUS = '.vsidian-wikilink-suggest-status'

function suggestPaint({ controller, sent }: ReturnType<typeof setup>) {
  controller.handleHostMessage({ kind: 'view.state.request' })
  const state = [...sent].reverse().find((message) => message.kind === 'view.state')
  return state?.kind === 'view.state' ? state.paint?.wikilinkSuggest : undefined
}

function popupState() {
  const el = document.querySelector<HTMLElement>(POPUP)
  if (!el) {
    return { open: false, itemCount: 0, activeIndex: null as number | null, statusText: null as string | null }
  }
  const items = [...el.querySelectorAll<HTMLElement>(ITEM)]
  const active = el.querySelector<HTMLElement>(ACTIVE)
  // jsdom 无布局（coordsAtPos null → placePopup 静默隐藏）：open 判定取
  // 浮层挂载在场；绘制可见性归 browser/integration 层断言
  return {
    open: true,
    itemCount: items.length,
    activeIndex: active ? items.indexOf(active) : null,
    statusText: el.querySelector<HTMLElement>(STATUS)?.textContent ?? null,
  }
}

it('双链与其他用途共用输入门控：非用户改动不触发，新输入只查询一次', async () => {
  const { controller, sent, view } = setup('[[]]')
  try {
    view.dispatch({ changes: { from: 2, insert: 'A' }, selection: { anchor: 3 } })
    await Promise.resolve()
    expect(queries(sent)).toHaveLength(0)
    await typeAt(view, 3, 'B')
    expect(queries(sent).map(q => q.query)).toEqual(['AB'])
    expect(document.querySelectorAll('.vsidian-wikilink-suggest, .vsidian-suggestion')).toHaveLength(1)
  } finally {
    controller.dispose()
  }
})

beforeEach(() => {
  document.body.innerHTML = ''
})

describe('二次触发矩阵：Esc 后仅目标区输入/删除重开', () => {
  it.each([0, 80])('[[Aa|B]]：目标区输入查光标左侧；Esc 后纯移动不重开；编辑 B 不触发；返回目标区修改才重开（回包 %ims）', async (responseTime) => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
    vi.setSystemTime(0)
    let fixture: ReturnType<typeof setup> | undefined
    try {
      fixture = setup('[[Aa|B]]')
      const { controller, sent, view } = fixture
      // 目标区 A 与 a 之间输入 x：查询 = 左侧 A（含新输入）
      locate(controller, 3)
      await typeAt(view, 3, 'x')
      expect(lastQuery(sent)?.query).toBe('Ax')
      // 回包耗时决定下一次文件查询是否去抖；固定快/慢两路，不依赖 CI 负载。
      vi.setSystemTime(responseTime)
      respond(controller, sent, [FANGAN])
      expect(popupState().open).toBe(true)

      // Esc 关闭；光标在双链内移动（到字段各处）不出站、不重开
      press(view, 'Escape')
      expect(popupState().open).toBe(false)
      const count = queries(sent).length
      locate(controller, 4)
      locate(controller, 2)
      vi.advanceTimersByTime(responseTime)
      expect(queries(sent).length).toBe(count)

      // 显示文字 B 内输入：不触发（候选不重开、文本照常编辑）
      locate(controller, 6)
      await typeAt(view, 6, 'y')
      vi.advanceTimersByTime(responseTime)
      expect(queries(sent).length).toBe(count)
      expect(view.state.doc.toString()).toBe('[[Axa|yB]]')

      // 返回目标区并删除才重开；查询仍为光标左侧
      locate(controller, 6) // a 之后（| 前）
      deleteAt(view, 5, 6)
      vi.advanceTimersByTime(responseTime)
      expect(lastQuery(sent)?.query).toBe('Axa')
      expect(queries(sent).length).toBe(count + 1)
    } finally {
      fixture?.controller.dispose()
      vi.useRealTimers()
    }
  })

  it('目标区删除（Backspace 清空到空字段）触发空查询', () => {
    const { controller, sent, view } = setup('[[A]]')
    try {
      locate(controller, 3)
      deleteAt(view, 2, 3)
      expect(lastQuery(sent)?.query).toBe('')
      expect(view.state.doc.toString()).toBe('[[]]')
    } finally {
      controller.dispose()
    }
  })

  it('空目标锚点字段输入重开标题会话：按当前文档出站标题查询（2026-10-14 修复）', async () => {
    const { controller, sent, view } = setup('[[#]]')
    try {
      locate(controller, 3) // # 后
      await typeAt(view, 3, '预')
      expect(view.state.doc.toString()).toBe('[[#预]]')
      const p = popupState()
      expect(p.open).toBe(true)
      expect(p.statusText).toBe(zhCn['wikilinkSuggest.status.headingLoading'])
      const hq = lastHeadingQuery(sent)
      expect(hq).toBeDefined()
      expect(hq!.query).toBe('预')
      expect(hq!.target).toBe('') // 空目标=当前文档（宿主 sameDocFsPath 解析）
      expect(queries(sent)).toHaveLength(0) // 文件查询不复发
    } finally {
      controller.dispose()
    }
  })

  it('有目标锚点字段输入重开标题会话并出站标题查询（#379 T04）', async () => {
    const { controller, sent, view } = setup('[[方案.md#]]')
    try {
      locate(controller, 8) // # 后
      await typeAt(view, 8, '预')
      expect(view.state.doc.toString()).toBe('[[方案.md#预]]')
      const p = popupState()
      expect(p.open).toBe(true)
      expect(p.statusText).toBe(zhCn['wikilinkSuggest.status.headingLoading'])
      const hq = lastHeadingQuery(sent)
      expect(hq).toBeDefined()
      expect(hq!.query).toBe('预')
      expect(hq!.target).toBe('方案.md')
      expect(queries(sent)).toHaveLength(0) // 文件查询不复发
    } finally {
      controller.dispose()
    }
  })

  it('块锚点字段重编辑：有明确目标出站块查询（#380 T05；空目标才占位）', () => {
    const { controller, sent, view } = setup('[[方案.md#^id]]')
    try {
      locate(controller, 10) // id 中部
      deleteAt(view, 10, 11)
      expect(view.state.doc.toString()).toBe('[[方案.md#^i]]')
      const p = popupState()
      expect(p.open).toBe(true)
      expect(p.statusText).toBe(zhCn['wikilinkSuggest.status.blockLoading'])
      const bq = lastBlockQuery(sent)
      expect(bq).toBeDefined()
      expect(bq!.query).toBe('i')
      expect(bq!.target).toBe('方案.md')
      expect(queries(sent)).toHaveLength(0) // 文件查询不复发
      expect(headingQueries(sent)).toHaveLength(0) // 标题查询不复发
    } finally {
      controller.dispose()
    }
  })

  it('空目标块锚点按当前文档出站块查询（2026-10-14 修复；target 空）', () => {
    const { controller, sent, view } = setup('[[#^id]]')
    try {
      locate(controller, 6) // 光标在 id 末尾，退格删除 d
      deleteAt(view, 5, 6)
      const p = popupState()
      expect(p.open).toBe(true)
      expect(p.statusText).toBe(zhCn['wikilinkSuggest.status.blockLoading'])
      const bq = lastBlockQuery(sent)
      expect(bq).toBeDefined()
      expect(bq!.query).toBe('i')
      expect(bq!.target).toBe('') // 空目标=当前文档（宿主 sameDocFsPath 解析）
      expect(queries(sent)).toHaveLength(0) // 文件查询不复发
      expect(headingQueries(sent)).toHaveLength(0) // 标题查询不复发
    } finally {
      controller.dispose()
    }
  })

  it('外部同步不重开（外部正文变更关闭会话、不再出站）', async () => {
    const { controller, sent, view } = setup('[[A]]')
    try {
      locate(controller, 3)
      await typeAt(view, 3, 'a')
      expect(queries(sent)).toHaveLength(1)
      respond(controller, sent, [FANGAN])
      expect(popupState().open).toBe(true)
      // 外部全文重置（resync 链路走 external 注解事务；本地 unconfirmed 在场
      // 时增量 doc.changed 会被暂缓映射，resync 为无歧义外部变更载体）
      controller.handleHostMessage({ kind: 'doc.resync', version: 3, text: '[[B]]' })
      expect(view.state.doc.toString()).toBe('[[B]]')
      expect(popupState().open).toBe(false)
      expect(queries(sent)).toHaveLength(1)
    } finally {
      controller.dispose()
    }
  })
})

describe('转阶段：# / ^ / |（真实 keydown，无需先 Enter）', () => {
  it('高亮文件后 #：补全文件转标题阶段并出站标题查询（#379 T04）', async () => {
    const { controller, sent, view } = setup('[[方]]')
    try {
      locate(controller, 3)
      await typeAt(view, 3, '案')
      respond(controller, sent, [FANGAN])
      expect(popupState().activeIndex).toBe(0)
      const queryCount = queries(sent).length
      press(view, '#')
      expect(view.state.doc.toString()).toBe('[[../资料/方案.md#]]')
      expect(view.state.selection.main.head).toBe('[[../资料/方案.md#'.length)
      const p = popupState()
      expect(p.open).toBe(true)
      expect(p.itemCount).toBe(0)
      expect(p.statusText).toBe(zhCn['wikilinkSuggest.status.headingLoading'])
      expect(queries(sent).length).toBe(queryCount) // 文件查询不复发
      const hq = lastHeadingQuery(sent)
      expect(hq).toBeDefined()
      expect(hq!.query).toBe('')
      expect(hq!.target).toBe('../资料/方案.md')
    } finally {
      controller.dispose()
    }
  })

  it('无高亮按 #：不补文件名，保留原输入并出站标题查询（目标=原输入）', async () => {
    const { controller, sent, view } = setup('[[方]]')
    try {
      locate(controller, 3)
      await typeAt(view, 3, '案')
      respond(controller, sent, []) // 无结果：无高亮
      press(view, '#')
      expect(view.state.doc.toString()).toBe('[[方案#]]')
      expect(popupState().statusText).toBe(zhCn['wikilinkSuggest.status.headingLoading'])
      const hq = lastHeadingQuery(sent)
      expect(hq).toBeDefined()
      expect(hq!.target).toBe('方案')
    } finally {
      controller.dispose()
    }
  })

  it('空双链无高亮按 #：不补文件名，按当前文档出站标题查询；关闭后 ^ 不接管', async () => {
    const { controller, sent, view } = setup('[[]]')
    try {
      locate(controller, 2)
      await typeAt(view, 2, '方')
      respond(controller, sent, [])
      deleteAt(view, 2, 3) // 清回空字段
      press(view, '#')
      expect(view.state.doc.toString()).toBe('[[#]]')
      expect(popupState().statusText).toBe(zhCn['wikilinkSuggest.status.headingLoading'])
      expect(lastHeadingQuery(sent)?.target).toBe('') // 空目标=当前文档
      press(view, 'Escape')
      press(view, '^') // 会话已关：^ 落穿（jsdom 合成 keydown 无默认插入）
      expect(view.state.doc.toString()).toBe('[[#]]')
    } finally {
      controller.dispose()
    }
  })

  it('标题占位阶段按 ^：不重复补 #，只补 ^ 转块阶段（目标明确出站块查询）', async () => {
    const { controller, sent, view } = setup('[[方案.md#]]')
    try {
      locate(controller, 8)
      await typeAt(view, 8, 'x')
      deleteAt(view, 8, 9) // 输入删除后重开占位
      press(view, '^')
      expect(view.state.doc.toString()).toBe('[[方案.md#^]]')
      expect(view.state.selection.main.head).toBe('[[方案.md#^'.length)
      // #380 T05：目标明确即出站块查询（空目标才保持占位）
      expect(popupState().statusText).toBe(zhCn['wikilinkSuggest.status.blockLoading'])
      expect(lastBlockQuery(sent)?.target).toBe('方案.md')
    } finally {
      controller.dispose()
    }
  })

  it('高亮文件后 ^：补全文件一次形成 #^（目标明确出站块查询）', async () => {
    const { controller, sent, view } = setup('[[方]]')
    try {
      locate(controller, 3)
      await typeAt(view, 3, '案')
      respond(controller, sent, [FANGAN])
      press(view, '^')
      expect(view.state.doc.toString()).toBe('[[../资料/方案.md#^]]')
      expect(popupState().statusText).toBe(zhCn['wikilinkSuggest.status.blockLoading'])
      expect(lastBlockQuery(sent)?.target).toBe('../资料/方案.md')
    } finally {
      controller.dispose()
    }
  })

  it('高亮文件后 |：补全目标、显示文字留空、关闭候选，光标在 | 后', async () => {
    const { controller, sent, view } = setup('[[方案.md]]')
    try {
      locate(controller, 7)
      await typeAt(view, 7, 'x')
      deleteAt(view, 7, 8)
      respond(controller, sent, [FANGAN])
      press(view, '|')
      expect(view.state.doc.toString()).toBe('[[../资料/方案.md|]]')
      expect(view.state.selection.main.head).toBe('[[../资料/方案.md|'.length)
      expect(popupState().open).toBe(false)
    } finally {
      controller.dispose()
    }
  })

  it('无高亮按 |：保留原输入关闭候选；已有 | 复用跳转（显示文字保留）', async () => {
    const { controller, sent, view } = setup('[[Aa|B]]')
    try {
      locate(controller, 4) // | 左边界
      await typeAt(view, 4, 'x')
      deleteAt(view, 4, 5)
      respond(controller, sent, [])
      press(view, '|')
      expect(view.state.doc.toString()).toBe('[[Aa|B]]') // 已有 | 零编辑
      expect(view.state.selection.main.head).toBe(5) // 光标跳到已有 | 后
      expect(popupState().open).toBe(false)
    } finally {
      controller.dispose()
    }
  })

  it('块占位阶段按 |：保留锚点、| 落在锚点末并关闭', async () => {
    const { controller, view } = setup('[[方案.md#^id]]')
    try {
      locate(controller, 11) // 锚点末（d 后）——中部行为另有中部用例覆盖
      await typeAt(view, 11, 'x')
      deleteAt(view, 11, 12)
      press(view, '|')
      expect(view.state.doc.toString()).toBe('[[方案.md#^id|]]')
      expect(view.state.selection.main.head).toBe('[[方案.md#^id|'.length)
      expect(popupState().open).toBe(false)
    } finally {
      controller.dispose()
    }
  })

  it('光标在字段中部按 |：原位插入、不消费高亮、关闭候选（2026-10-26 位置语义）', async () => {
    const { controller, sent, view } = setup('[[Aa]]')
    try {
      locate(controller, 4)
      await typeAt(view, 4, 'x') // [[Aax]]：字段末输入开会话
      respond(controller, sent, [FANGAN]) // 高亮在场
      press(view, 'ArrowLeft') // 纯移动回中部（a 与 x 之间），会话与高亮保留
      press(view, '|')
      expect(view.state.doc.toString()).toBe('[[Aa|x]]')
      expect(view.state.selection.main.head).toBe(5)
      expect(popupState().open).toBe(false)
    } finally {
      controller.dispose()
    }
  })

  it('光标在字段中部按 #：原位插入并转标题阶段（右侧文字保留）', async () => {
    const { controller, sent, view } = setup('[[Aa]]')
    try {
      locate(controller, 3) // A 与 a 之间
      await typeAt(view, 3, 'x')
      respond(controller, sent, [])
      deleteAt(view, 3, 4) // 退回 [[Aa]] col=3：会话在场、空查询
      press(view, '#')
      expect(view.state.doc.toString()).toBe('[[A#a]]')
      expect(view.state.selection.main.head).toBe(4)
      expect(popupState().statusText).toBe(zhCn['wikilinkSuggest.status.headingLoading'])
      expect(lastHeadingQuery(sent)?.target).toBe('A')
      expect(lastHeadingQuery(sent)?.query).toBe('')
    } finally {
      controller.dispose()
    }
  })
})

describe('invalidate 失效窗 × 位置语义（PR648-002）', () => {
  const png = 'T02素材-配图.png'
  const image: WikilinkCandidateItem = {
    ...FANGAN, id: `/vault/联想目录/${png}`, name: png, dir: '联想目录',
    relPath: `联想目录/${png}`, insertPath: png, alias: png,
  }

  it.each([
    { target: png, items: [image], reason: 'target-not-md', status: 'headingNotMd' },
    { target: '不存在目标.md', items: [], reason: 'target-not-found', status: 'headingNotFound' },
  ] as const)('#379 T04：读回新鲜枚举后失效，手写 $target 只按一次 # 仍查原目标', async ({
    target, items, reason, status,
  }) => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
    const prefix = '来源正文\n[['
    const ctx = setup(`${prefix}]]`)
    const { controller, sent, view } = ctx
    try {
      await typeAt(view, prefix.length, target)
      respond(controller, sent, [...items])
      expect(suggestPaint(ctx)).toMatchObject({ fileResultFresh: true, activeIndex: items.length ? 0 : null })
      controller.handleHostMessage({ kind: 'wikilink.invalidate' })
      expect(suggestPaint(ctx)?.fileResultFresh).toBe(false)
      controller.handleHostMessage({ kind: 'table.test.key', key: '#' })
      // 让失效定时器及文件应答都走完：旧实现会重查文件并回到 fresh，却没写入 #。
      vi.advanceTimersByTime(300)
      respond(controller, sent, [...items])
      expect({
        text: view.state.doc.toString(), head: view.state.selection.main.head,
        fileResultFresh: suggestPaint(ctx)?.fileResultFresh,
        files: queries(sent).length, headings: headingQueries(sent).length,
      }).toEqual({
        text: `${prefix}${target}#]]`, head: prefix.length + target.length + 1,
        fileResultFresh: false, files: 1, headings: 1,
      })
      expect(lastHeadingQuery(sent)).toMatchObject({ target, query: '' })
      respondHeadingUnavailable(controller, sent, reason)
      expect(suggestPaint(ctx)?.statusText).toBe(zhCn[`wikilinkSuggest.status.${status}`])
    } finally {
      controller.dispose()
      vi.useRealTimers()
    }
  })

  it.each(['#', '^', '|'])('F7：文件名相同但插入路径不同，失效窗内 %s 不提交旧路径并重查', async (key) => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
    const { controller, sent, view } = setup('[[]]')
    try {
      await typeAt(view, 2, FANGAN.name)
      respond(controller, sent, [FANGAN])
      controller.handleHostMessage({ kind: 'wikilink.invalidate' })
      controller.handleHostMessage({ kind: 'table.test.key', key })
      expect(view.state.doc.toString()).toBe(`[[${FANGAN.name}]]`)
      expect(queries(sent)).toHaveLength(2)
      expect(headingQueries(sent)).toHaveLength(0)
      expect(blockQueries(sent)).toHaveLength(0)
    } finally {
      controller.dispose()
      vi.useRealTimers()
    }
  })

  /** 失效窗内中部按键的手动编辑放行夹具：开高亮会话→失效→移中部 */
  const setupStaleMid = async (
    doc: string,
  ) => {
    const ctx = setup(doc)
    const { controller, sent, view } = ctx
    locate(controller, 4)
    await typeAt(view, 4, 'x') // [[Aax]]：查询 'Aax'，高亮回灌
    respond(controller, sent, [FANGAN])
    controller.handleHostMessage({ kind: 'wikilink.invalidate' }) // 失效窗开（去抖重查未回包）
    press(view, 'ArrowLeft') // 中部（a 与 x 之间）
    return { ...ctx, pressMid: (key: string) => press(view, key) }
  }

  it('失效窗内中部按 |：手动编辑放行原位插入，不再吞键', async () => {
    const { controller, view, pressMid } = await setupStaleMid('[[Aa]]')
    try {
      pressMid('|')
      expect(view.state.doc.toString()).toBe('[[Aa|x]]')
      expect(view.state.selection.main.head).toBe(5)
    } finally {
      controller.dispose()
    }
  })

  it('失效窗内中部按 #：放行原位插入并转标题阶段', async () => {
    const { controller, view, sent, pressMid } = await setupStaleMid('[[Aa]]')
    try {
      pressMid('#')
      expect(view.state.doc.toString()).toBe('[[Aa#x]]')
      expect(lastHeadingQuery(sent)?.target).toBe('Aa')
    } finally {
      controller.dispose()
    }
  })

  it('失效窗内中部按 ^：放行原位插入并转块阶段', async () => {
    const { controller, view, sent, pressMid } = await setupStaleMid('[[Aa]]')
    try {
      pressMid('^')
      expect(view.state.doc.toString()).toBe('[[Aa#^x]]')
      expect(lastBlockQuery(sent)?.target).toBe('Aa')
    } finally {
      controller.dispose()
    }
  })
})

describe('占位状态守卫：占位不可确认、光标移动与 Esc', () => {
  it('标题占位下 Tab 落穿围栏越界零写回；Enter 落穿默认换行破坏围栏后关闭', async () => {
    const { controller, view } = setup('[[方案.md#]]')
    try {
      locate(controller, 8)
      await typeAt(view, 8, 'x')
      deleteAt(view, 8, 9)
      // Tab 落穿围栏越界（#125）：纯选区移动零写回（光标移出锚点字段后关闭）
      press(view, 'Tab')
      expect(view.state.doc.toString()).toBe('[[方案.md#]]') // Tab 落穿不写文本
      expect(view.state.doc.toString().includes('../资料/方案.md')).toBe(false) // 占位不可确认
      // Enter 落穿默认换行（defaultKeymap）：围栏跨行破坏，候选随之关闭
      press(view, 'Enter')
      expect(view.state.doc.toString().includes('../资料/方案.md')).toBe(false)
      expect(view.state.doc.toString().includes('\n')).toBe(true)
      expect(popupState().open).toBe(false)
    } finally {
      controller.dispose()
    }
  })

  it('占位阶段 Esc 关闭；字段内移动保持、移出关闭', async () => {
    const { controller, view } = setup('[[方案.md#预]]')
    try {
      locate(controller, 9)
      await typeAt(view, 9, 'x')
      deleteAt(view, 9, 10)
      expect(popupState().open).toBe(true)
      // 字段内移动（预 中部）保持
      locate(controller, 8)
      expect(popupState().open).toBe(true)
      // 移出（围栏外）关闭
      locate(controller, '[[方案.md#预]]'.length)
      expect(popupState().open).toBe(false)
      // Esc 链路：重开后 Esc 关闭一次
      await typeAt(view, 9, 'y')
      expect(popupState().open).toBe(true)
      press(view, 'Escape')
      expect(popupState().open).toBe(false)
    } finally {
      controller.dispose()
    }
  })

  it('块占位阶段方向键落穿移动光标（无候选可高亮）', async () => {
    const { controller, view } = setup('[[方案.md#^]]')
    try {
      locate(controller, 9)
      await typeAt(view, 9, 'x')
      deleteAt(view, 9, 10)
      const head = view.state.selection.main.head
      press(view, 'ArrowLeft')
      expect(view.state.selection.main.head).toBe(head - 1) // 方向键落穿移动光标
    } finally {
      controller.dispose()
    }
  })
})

describe('确认与光标位置（文件字段整体替换）', () => {
  it('[[Aa|B]] Enter：替换完整 Aa、保留 B、光标在 | 前', async () => {
    const { controller, sent, view } = setup('[[Aa|B]]')
    try {
      locate(controller, 4)
      await typeAt(view, 4, 'x')
      deleteAt(view, 4, 5)
      respond(controller, sent, [FANGAN])
      press(view, 'Enter')
      expect(view.state.doc.toString()).toBe('[[../资料/方案.md|B]]')
      expect(view.state.selection.main.head).toBe('[[../资料/方案.md'.length)
      expect(popupState().open).toBe(false)
    } finally {
      controller.dispose()
    }
  })

  it('[[A#H]] 目标侧 Enter：锚点保留、补默认别名、光标在锚点末', async () => {
    const { controller, sent, view } = setup('[[A#H]]')
    try {
      locate(controller, 3)
      await typeAt(view, 3, 'x')
      deleteAt(view, 3, 4)
      respond(controller, sent, [FANGAN])
      press(view, 'Enter')
      expect(view.state.doc.toString()).toBe('[[../资料/方案.md#H|方案]]')
      expect(view.state.selection.main.head).toBe('[[../资料/方案.md#H'.length)
    } finally {
      controller.dispose()
    }
  })

  it('评审 F7：失效到达后的 300ms 重查窗内 Enter 不提交旧候选（吞键并立即重查）', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
    const ctx = setup('[[Aa]]')
    const { controller, sent, view } = ctx
    const resultFresh = () => suggestPaint(ctx)?.fileResultFresh
    try {
      locate(controller, 4)
      await typeAt(view, 4, 'x')
      deleteAt(view, 4, 5)
      // 新同名文件使原短名失效；即使是同一文件，也不能代用户接受不同的插入路径。
      respond(controller, sent, [{ ...FANGAN, insertPath: '方案.md' }])
      expect(resultFresh()).toBe(true)
      const reqBeforeInvalidate = lastQuery(sent)!.reqId
      // 索引变更（如新增同目录同名目标）：失效到达，重查被 300ms 去抖——
      // 窗内旧候选可能已不指向用户所选（评审复现：仍写入旧 insertPath）
      controller.handleHostMessage({ kind: 'wikilink.invalidate' })
      expect(resultFresh()).toBe(false)
      const docBefore = view.state.doc.toString()
      press(view, 'Enter')
      expect(view.state.doc.toString()).toBe(docBefore) // 不提交旧候选
      // 吞键的同时立即触发重查（不等去抖窗）
      expect(lastQuery(sent)!.reqId).toBeGreaterThan(reqBeforeInvalidate)
      // 新结果到达后可正常确认（无别名时补默认别名——既有行为）
      respond(controller, sent, [FANGAN])
      expect(view.state.doc.toString()).toBe('[[Aa]]')
      expect(resultFresh()).toBe(true)
      press(view, 'Enter')
      expect(view.state.doc.toString()).toBe('[[../资料/方案.md|方案]]')
    } finally {
      controller.dispose()
      vi.useRealTimers()
    }
  })
})

describe('双链文件受控服务（#874）', () => {
  it('按查询惰性取数；同一文件 id 不赋予跨来源、跨帧或伪造凭据的确认权', () => {
    const sent: WebviewToHost[] = []
    const source = { sessionId: 'live-b', docUri: 'file:///b.md' }
    let current = source
    const files = new WikilinkFiles({
      current: () => current, nextId: () => sent.length + 1, send: message => sent.push(message),
    })
    const field = findWikilinkTargetField('![[方|手写]]', 4)!
    const request = new AbortController()
    const { signal } = request
    let items: readonly AddonSuggestionItem[] = []
    const service = files.bind(field, '方', {
      stage: 'file', signal, publish: frame => {
        if ('items' in frame) items = frame.items
      },
    }, error => { throw error })!
    expect(service).toMatchObject({ stage: 'file', embed: true, from: 3, to: 4, query: '方' })
    expect(sent).toHaveLength(0)
    expect(service.files()).toEqual({ status: 'loading' })
    expect(sent).toEqual([{ kind: 'wikilink.query', ...source, reqId: 1, generation: 1, query: '方' }])
    const receive = () => files.handleResult({
      kind: 'wikilink.query.result', ...source, reqId: 1, generation: 1, status: 'ready', items: [FANGAN],
    })
    receive()
    const first = items[0]
    expect(first.wikilink).toEqual({ stage: 'file', path: FANGAN.relPath, score: 0, mtimeMs: 1000 })
    expect(files.resolve(signal, field, { ...first, insertText: '伪造路径' })).toEqual(FANGAN)
    expect(files.resolve(signal, field, { ...first, wikilink: { ...first.wikilink! } })).toBeUndefined()
    expect(files.resolve(signal, field, { ...first, id: '伪造身份' })).toBeUndefined()
    expect(files.resolve(signal, { ...field, stage: 'heading' }, first)).toBeUndefined()
    expect(files.resolve(new AbortController().signal, field, first)).toBeUndefined()
    current = { sessionId: 'live-a', docUri: 'file:///a.md' }
    expect(files.resolve(signal, field, first)).toBeUndefined()
    current = source
    receive()
    expect(files.resolve(signal, field, first)).toBeUndefined()
    expect(files.resolve(signal, field, items[0])).toEqual(FANGAN)
    request.abort()
    expect(files.resolve(signal, field, items[0])).toBeUndefined()
    service.files()
    expect(sent).toHaveLength(1)
  })
})

describe('异步列表更新按候选身份保留手动高亮', () => {
  it('失效广播先于旧回包：去抖窗内拒收原请求，不复活过期路径', async () => {
    const ctx = setup('[[]]')
    const { controller, sent, view } = ctx
    try {
      locate(controller, 2)
      await typeAt(view, 2, '方')
      // 新同名文件使原短名失效；即使是同一文件，也不能代用户接受不同的插入路径。
      respond(controller, sent, [{ ...FANGAN, insertPath: '方案.md' }])
      const first = lastQuery(sent)!
      controller.handleHostMessage({ kind: 'wikilink.invalidate' })
      respond(controller, sent, [TONGZHI])
      expect(suggestPaint(ctx)?.fileResultFresh).toBe(false)
      press(view, 'Enter')
      expect(view.state.doc.toString()).toBe('[[方]]')
      expect(lastQuery(sent)!.reqId).toBeGreaterThan(first.reqId)
      respond(controller, sent, [FANGAN])
      expect(view.state.doc.toString()).toBe('[[方]]')
      press(view, 'Tab')
      expect(view.state.doc.toString()).toBe('[[../资料/方案.md|方案]]')
    } finally {
      controller.dispose()
    }
  })

  it.each([
    { key: undefined, label: '默认 Enter', expected: '[[../资料/方案.md|方案]]' },
    { key: '#' as const, label: '转标题的 #', expected: '[[../资料/方案.md#]]' },
  ])('真宿主确认夹具只在精确目标的新鲜候选就绪时按一次 $label', async ({ key, expected }) => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
    const { controller, sent, view } = setup('[[Aa]]')
    try {
      locate(controller, 4)
      await typeAt(view, 4, 'x')
      deleteAt(view, 4, 5)
      respond(controller, sent, [FANGAN])
      controller.handleHostMessage({ kind: 'wikilink.invalidate' })
      controller.handleHostMessage({
        kind: 'wikilink.test.confirmFile', name: '方案.md', deadline: Date.now() + 1000,
        ...(key === undefined ? {} : { key }),
      })
      expect(view.state.doc.toString()).toBe('[[Aa]]')

      vi.advanceTimersByTime(300)
      respond(controller, sent, [TONGZHI])
      vi.advanceTimersByTime(50)
      expect(view.state.doc.toString()).toBe('[[Aa]]')

      controller.handleHostMessage({ kind: 'wikilink.invalidate' })
      vi.advanceTimersByTime(300)
      respond(controller, sent, [FANGAN])
      vi.advanceTimersByTime(50)
      expect(view.state.doc.toString()).toBe(expected)
      if (key === '#') {
        expect(view.state.selection.main.head).toBe(expected.length - 2)
        expect(lastHeadingQuery(sent)?.target).toBe('../资料/方案.md')
      } else {
        expect(popupState().open).toBe(false)
      }
    } finally {
      controller.dispose()
      vi.useRealTimers()
    }
  })

  it('空查询 watcher 失效重排：保留已高亮身份，下一次 ↓ 选当前列表下一身份且不移动正文光标', async () => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
    let fixture: ReturnType<typeof setup> | undefined
    try {
      fixture = setup('[[]]')
      const { controller, sent, view } = fixture
      const activeName = () => document.querySelector(ACTIVE)
        ?.querySelector('.vsidian-wikilink-suggest-name')?.textContent
      locate(controller, 2)
      await typeAt(view, 2, 'x')
      deleteAt(view, 2, 3)
      expect(lastQuery(sent)?.query).toBe('')
      respond(controller, sent, [FANGAN, TONGZHI])
      expect(popupState().activeIndex).toBe(null)
      const headBefore = view.state.selection.main.head
      // 与真宿主一致的公开按键消息，走生产 keydown/keymap 链路。
      controller.handleHostMessage({ kind: 'table.test.key', key: 'down' })
      expect(popupState().activeIndex).toBe(0)
      expect(activeName()).toBe('方案.md')

      const beforeRefresh = lastQuery(sent)!
      controller.handleHostMessage({ kind: 'wikilink.invalidate' })
      vi.advanceTimersByTime(300)
      const refreshedQuery = lastQuery(sent)!
      expect(refreshedQuery.reqId).toBeGreaterThan(beforeRefresh.reqId)
      expect(refreshedQuery.generation).toBe(beforeRefresh.generation)
      expect(refreshedQuery.query).toBe('')
      const newer: WikilinkCandidateItem = {
        ...FANGAN, id: 'C:\\vault\\新增.md', name: '新增.md', dir: '', relPath: '新增.md',
        insertPath: '../新增.md', alias: '新增', mtimeMs: 3000,
      }
      respond(controller, sent, [newer, FANGAN, TONGZHI])
      // 插到首部后原身份移到索引 1；不能把固定位置当作高亮身份。
      expect(popupState().activeIndex).toBe(1)
      expect(activeName()).toBe('方案.md')
      controller.handleHostMessage({ kind: 'table.test.key', key: 'down' })
      expect(popupState().activeIndex).toBe(2)
      expect(activeName()).toBe('通知.md')
      expect(view.state.selection.main.head).toBe(headBefore)
      controller.handleHostMessage({ kind: 'table.test.key', key: 'enter' })
      expect(view.state.doc.toString()).toBe('[[../通知.md|通知]]')
      expect(popupState().open).toBe(false)
    } finally {
      fixture?.controller.dispose()
      vi.useRealTimers()
    }
  })

  it.each([0, 80])('同查询更新帧：手动高亮按 id 保留；身份消失时空查询回无高亮、非空取首项（回包 %ims）', async (responseTime) => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] })
    vi.setSystemTime(0)
    let fixture: ReturnType<typeof setup> | undefined
    try {
      fixture = setup('[[]]')
      const { controller, sent, view } = fixture
      // 非空查询：高亮第 2 项（通知），更新帧保留其身份
      locate(controller, 2)
      await typeAt(view, 2, '方')
      vi.setSystemTime(responseTime)
      respond(controller, sent, [FANGAN, TONGZHI])
      press(view, 'ArrowDown')
      expect(popupState().activeIndex).toBe(1)
      // 同 reqId 更新帧（次序颠倒、身份俱在）：高亮跟身份走
      respond(controller, sent, [TONGZHI, FANGAN])
      expect(popupState().activeIndex).toBe(0)
      // 通知消失：非空查询取首项
      respond(controller, sent, [FANGAN])
      expect(popupState().activeIndex).toBe(0)

      // 空查询：手动高亮后身份消失回无高亮
      const beforeEmptyQuery = lastQuery(sent)!
      deleteAt(view, 2, 3)
      // 慢回包会使后续文件查询去抖；先让新查询出站，才能按其身份回包。
      vi.advanceTimersByTime(responseTime)
      expect(lastQuery(sent)?.query).toBe('')
      expect(lastQuery(sent)!.reqId).toBeGreaterThan(beforeEmptyQuery.reqId)
      respond(controller, sent, [FANGAN, TONGZHI])
      expect(popupState().itemCount).toBe(2)
      expect(popupState().activeIndex).toBe(null) // 空查询初始无高亮
      press(view, 'ArrowDown')
      expect(popupState().activeIndex).toBe(0)
      respond(controller, sent, [TONGZHI]) // 方案消失
      expect(popupState().activeIndex).toBe(null)
    } finally {
      fixture?.controller.dispose()
      vi.useRealTimers()
    }
  })

  it('用户改查询执行初始高亮规则（非空首项）', async () => {
    const { controller, sent, view } = setup('[[]]')
    try {
      locate(controller, 2)
      await typeAt(view, 2, '方')
      respond(controller, sent, [FANGAN, TONGZHI])
      press(view, 'ArrowDown')
      expect(popupState().activeIndex).toBe(1)
      await typeAt(view, 3, '案')
      respond(controller, sent, [FANGAN])
      expect(popupState().activeIndex).toBe(0) // 新查询首帧回初始规则
    } finally {
      controller.dispose()
    }
  })
})

describe('输入仲裁：IME、多 range、非空选区、无会话不接管', () => {
  it('IME 组合期 #/^/| 不消费（组合期按键不接管选词）', async () => {
    const { controller, sent, view } = setup('[[]]')
    try {
      locate(controller, 2)
      await typeAt(view, 2, '方')
      respond(controller, sent, [FANGAN])
      view.contentDOM.dispatchEvent(new CompositionEvent('compositionstart'))
      try {
        const before = view.state.doc.toString()
        press(view, '#')
        press(view, '^')
        press(view, '|')
        expect(view.state.doc.toString()).toBe(before) // 组合期不执行 #/^/| 转阶段
        expect(view.state.doc.toString().includes('../资料/方案.md')).toBe(false) // 不确认候选
        // 真实 IME 选词 Enter 不达 keymap（组合期无 beforeinput）；jsdom
        // 合成 keydown 的 defaultKeymap 换行属落穿层行为，不在本层钉
      } finally {
        view.contentDOM.dispatchEvent(new CompositionEvent('compositionend'))
      }
      // CM6 组合定稿 flush（compositionend 后约 50ms 的 view.update([])）
      // 之后 keymap 恢复可达；等待其后 Esc 恢复可用
      await new Promise((resolve) => setTimeout(resolve, 120))
      press(view, 'Escape')
      expect(popupState().open).toBe(false)
    } finally {
      controller.dispose()
    }
  })

  it('多 range 时 # 不接管（落穿普通输入语义）', async () => {
    const { controller, sent, view } = setup('[[方]] [[方]]')
    try {
      locate(controller, 3)
      await typeAt(view, 3, 'x')
      deleteAt(view, 3, 4)
      respond(controller, sent, [FANGAN])
      // 多 range（两个折叠光标）
      const second = view.state.doc.toString().indexOf('[[方]]', 3)
      view.dispatch({
        selection: EditorSelection.create([
          EditorSelection.cursor(3), EditorSelection.cursor(second + 3),
        ]),
      })
      press(view, '#')
      expect(view.state.doc.toString()).toBe('[[方]] [[方]]') // 多 range 不接管（未写 # 编辑）
    } finally {
      controller.dispose()
    }
  })

  it('无会话（围栏外）按 # ^ | 不接管', () => {
    const { controller, sent } = setup('正文')
    try {
      controller.handleHostMessage({ kind: 'view.locate', offset: 1 })
      const view = controller.getView()!
      press(view, '#')
      press(view, '^')
      press(view, '|')
      expect(queries(sent)).toHaveLength(0)
      // keydown 未被吞时 jsdom 无默认字符插入——仅断言零查询零接管
      expect(popupState().open).toBe(false)
    } finally {
      controller.dispose()
    }
  })
})

// ---- #379 T04：标题阶段会话（真实候选、键盘确认、重名 toast、守卫）----

const YUSUAN: WikilinkHeadingItem = {
  id: 'C:\\vault\\资料\\方案.md#3', heading: '预算', level: 2, line: 3,
  duplicate: true, alias: '方案',
}
const YUSUAN_DUP: WikilinkHeadingItem = {
  id: 'C:\\vault\\资料\\方案.md#5', heading: '预算', level: 1, line: 5,
  duplicate: true, alias: '方案',
}
const GAISHU: WikilinkHeadingItem = {
  id: 'C:\\vault\\资料\\方案.md#1', heading: '概述', level: 1, line: 1,
  duplicate: false, alias: '方案',
}

/** 标题候选行主文字序列 */
const headingNames = () =>
  [...document.querySelectorAll<HTMLElement>('.vsidian-wikilink-suggest-item')]
    .map((row) => row.querySelector('.vsidian-wikilink-suggest-name')?.textContent ?? '')

describe('失效窗内的单次明确确认（#881 / #882）', () => {
  it.each(['#', '^', '|', 'Enter'])('重查同一文件，按一次 %s 只应用一次且不重建面板', async key => {
    const { controller, sent, view } = setup('[[|alias]]')
    try {
      await typeAt(view, 2, '方')
      respond(controller, sent, [FANGAN])
      const panel = document.querySelector(POPUP)
      controller.handleHostMessage({ kind: 'wikilink.invalidate' })
      press(view, key)
      expect(view.state.doc.toString()).toBe('[[方|alias]]')
      expect(queries(sent)).toHaveLength(2)
      respond(controller, sent, [{ ...FANGAN }])
      const suffix = key === '#' ? '#' : key === '^' ? '#^' : ''
      expect(view.state.doc.toString()).toBe('[[../资料/方案.md' + suffix + '|alias]]')
      expect(document.querySelector(POPUP)).toBe(suffix ? panel : null)
      expect(headingQueries(sent)).toHaveLength(key === '#' ? 1 : 0)
      expect(blockQueries(sent)).toHaveLength(key === '^' ? 1 : 0)
    } finally {
      controller.dispose()
    }
  })

  it.each(['same', 'version', 'identity', 'renamed', 'reselected', 'moved', 'cancel', 'invalidate', 'blur'])(
    '重名标题仅在目标、版本和当前意图都不变时兑现（%s）', async mode => {
      const { controller, sent, view } = setup('[[方案.md#]]')
      try {
        await typeAt(view, 8, '预')
        respondHeading(controller, sent, [YUSUAN, YUSUAN_DUP])
        press(view, 'ArrowDown')
        controller.handleHostMessage({ kind: 'wikilink.invalidate' })
        press(view, 'Enter')
        expect(view.state.doc.toString()).toBe('[[方案.md#预]]')
        expect(headingQueries(sent)).toHaveLength(2)
        if (mode === 'reselected') { press(view, 'ArrowUp'); press(view, 'ArrowDown') }
        if (mode === 'moved') { press(view, 'ArrowLeft'); press(view, 'ArrowRight') }
        if (mode === 'cancel') press(view, 'Escape')
        if (mode === 'blur') view.contentDOM.blur()
        if (mode === 'invalidate') controller.handleHostMessage({ kind: 'wikilink.invalidate' })
        const item = mode === 'identity' ? { ...YUSUAN_DUP, id: 'other.md#5' }
          : mode === 'renamed' ? { ...YUSUAN_DUP, heading: '预付' } : YUSUAN_DUP
        respondHeading(controller, sent, [YUSUAN, item], mode === 'version' ? 2 : 1)
        expect(view.state.doc.toString()).toBe(mode === 'same' ? '[[方案.md#预算|方案]]' : '[[方案.md#预]]')
        if (mode === 'same') expect(document.querySelector('.vsidian-toast')?.textContent)
          .toBe(zhCn['wikilinkSuggest.toast.duplicateHeading'])
      } finally {
        controller.dispose()
      }
    })

  it('点击非高亮项后，等待重查时明确显示用户选项，新帧仍按该项确认', async () => {
    const { controller, sent, view } = setup('[[]]')
    try {
      await typeAt(view, 2, '方')
      respond(controller, sent, [FANGAN, TONGZHI])
      controller.handleHostMessage({ kind: 'wikilink.invalidate' })
      document.querySelectorAll(ITEM)[1]!.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, button: 0 }))
      expect(popupState().activeIndex).toBe(1)
      expect(view.state.doc.toString()).toBe('[[方]]')
      respond(controller, sent, [FANGAN, TONGZHI])
      expect(view.state.doc.toString()).toBe('[[../通知.md|通知]]')
    } finally {
      controller.dispose()
    }
  })

  it.each(['identity', 'mtime', 'reordered', 'reselected', 'moved', 'cancel', 'invalidate'])(
    '文件重查不能移交旧意图（%s）', async mode => {
      vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
      const { controller, sent, view } = setup('[[]]')
      try {
        await typeAt(view, 2, '方')
        respond(controller, sent, [FANGAN, TONGZHI])
        controller.handleHostMessage({ kind: 'wikilink.invalidate' })
        vi.advanceTimersByTime(300)
        press(view, '#')
        expect(queries(sent)).toHaveLength(2)
        if (mode === 'reselected') { press(view, 'ArrowDown'); press(view, 'ArrowUp') }
        if (mode === 'moved') { press(view, 'ArrowLeft'); press(view, 'ArrowRight') }
        if (mode === 'cancel') press(view, 'Escape')
        if (mode === 'invalidate') {
          controller.handleHostMessage({ kind: 'wikilink.invalidate' })
          vi.advanceTimersByTime(300)
        }
        respond(controller, sent, mode === 'identity' ? [{ ...FANGAN, id: 'other' }]
          : mode === 'mtime' ? [{ ...FANGAN, mtimeMs: FANGAN.mtimeMs + 1 }]
          : mode === 'reordered' ? [TONGZHI, FANGAN] : [FANGAN, TONGZHI])
        expect(view.state.doc.toString()).toBe('[[方]]')
        expect(headingQueries(sent)).toHaveLength(0)
      } finally {
        controller.dispose()
        vi.useRealTimers()
      }
    })
})

describe('标题阶段会话：候选、键盘与确认（#379 T04）', () => {
  it('# 转阶段后真实候选：空查询列出全部不高亮，方向键可选，Enter 确认默认别名', async () => {
    const { controller, sent, view } = setup('[[方]]')
    try {
      locate(controller, 3)
      await typeAt(view, 3, '案')
      respond(controller, sent, [FANGAN])
      press(view, '#')
      respondHeading(controller, sent, [GAISHU, YUSUAN, YUSUAN_DUP])
      const p = popupState()
      expect(p.open).toBe(true)
      expect(p.itemCount).toBe(3)
      expect(p.activeIndex).toBe(null) // 空查询初始无高亮
      expect(headingNames()).toEqual(['概述', '预算', '预算']) // 重复不合并
      // 方向键移动高亮（不移动正文光标）
      const headBefore = view.state.selection.main.head
      press(view, 'ArrowDown')
      expect(popupState().activeIndex).toBe(0)
      press(view, 'ArrowDown')
      expect(popupState().activeIndex).toBe(1)
      expect(view.state.selection.main.head).toBe(headBefore)
      // Enter 确认：替换锚点字段 + 文件名默认别名，关闭候选
      press(view, 'Enter')
      expect(view.state.doc.toString()).toBe('[[../资料/方案.md#预算|方案]]')
      expect(view.state.selection.main.head).toBe('[[../资料/方案.md#预算'.length)
      expect(popupState().open).toBe(false)
    } finally {
      controller.dispose()
    }
  })

  it('输入前缀自动查询并高亮首项；锚点中部确认替换整个字段不留残留', async () => {
    const { controller, sent, view } = setup('[[../资料/方案.md#]]')
    try {
      locate(controller, 14) // # 后
      await typeAt(view, 14, '预x')
      const q1 = lastHeadingQuery(sent)
      expect(q1!.query).toBe('预x')
      respondHeading(controller, sent, [YUSUAN])
      expect(popupState().activeIndex).toBe(0) // 非空查询自动高亮首项
      press(view, 'Enter')
      // 光标右侧 x 不残留：锚点字段整体替换
      expect(view.state.doc.toString()).toBe('[[../资料/方案.md#预算|方案]]')
    } finally {
      controller.dispose()
    }
  })

  it('已有别名保留不覆盖（无 | 才补默认别名）', async () => {
    const { controller, sent, view } = setup('[[../资料/方案.md#|手写]]')
    try {
      locate(controller, 14) // # 后、| 前
      await typeAt(view, 14, '预')
      respondHeading(controller, sent, [YUSUAN])
      press(view, 'Enter')
      expect(view.state.doc.toString()).toBe('[[../资料/方案.md#预算|手写]]')
    } finally {
      controller.dispose()
    }
  })

  it('标题阶段 | 接受高亮：替换锚点字段、显示文字留空、关闭候选', async () => {
    const { controller, sent, view } = setup('[[../资料/方案.md#x]]')
    try {
      locate(controller, 14) // 锚点起点（x 前）
      await typeAt(view, 14, '预')
      respondHeading(controller, sent, [YUSUAN])
      press(view, 'ArrowRight') // 光标移到锚点末（x 后）——末尾=确认语义
      press(view, '|')
      expect(view.state.doc.toString()).toBe('[[../资料/方案.md#预算|]]')
      expect(view.state.selection.main.head).toBe('[[../资料/方案.md#预算|'.length)
      expect(popupState().open).toBe(false)
    } finally {
      controller.dispose()
    }
  })

  it('迟到/错位响应拒收：旧 reqId 与旧 generation 的回包不改状态', async () => {
    const { controller, sent, view } = setup('[[../资料/方案.md#]]')
    try {
      locate(controller, 14)
      await typeAt(view, 14, '预')
      const q = lastHeadingQuery(sent)!
      // 伪造迟到帧（reqId 不匹配）：状态保持加载
      controller.handleHostMessage({
        kind: 'wikilink.heading.query.result', sessionId: q.sessionId, docUri: q.docUri,
        reqId: q.reqId + 100, generation: q.generation, status: 'ready',
        targetVersion: 1, items: [GAISHU],
      })
      expect(popupState().itemCount).toBe(0)
      expect(popupState().statusText).toBe(zhCn['wikilinkSuggest.status.headingLoading'])
      controller.handleHostMessage({
        kind: 'wikilink.heading.query.result', sessionId: q.sessionId, docUri: q.docUri,
        reqId: q.reqId, generation: q.generation + 5, status: 'unavailable',
        reason: 'target-not-found',
      })
      expect(popupState().statusText).toBe(zhCn['wikilinkSuggest.status.headingLoading'])
      // 正配对回包正常接受
      respondHeading(controller, sent, [YUSUAN])
      expect(popupState().itemCount).toBe(1)
      // 查询更新（新 generation）后旧回包再拒收
      await typeAt(view, 15, '算')
      const stale = lastHeadingQuery(sent)!
      controller.handleHostMessage({
        kind: 'wikilink.heading.query.result', sessionId: stale.sessionId, docUri: stale.docUri,
        reqId: stale.reqId - 1, generation: stale.generation - 1, status: 'ready',
        targetVersion: 1, items: [GAISHU],
      })
      expect(popupState().itemCount).toBe(0) // 新查询在途（旧结果已随重开清空）
    } finally {
      controller.dispose()
    }
  })

  it('失败真实状态分态呈现：目标不可定位 / 非 Markdown / 读取失败 / 空结果', async () => {
    const { controller, sent, view } = setup('[[../资料/方案.md#]]')
    try {
      locate(controller, 14)
      await typeAt(view, 14, 'x')
      respondHeadingUnavailable(controller, sent, 'target-not-found')
      expect(popupState().statusText).toBe(zhCn['wikilinkSuggest.status.headingNotFound'])
      deleteAt(view, 14, 15) // 清回空锚点（重开新查询）
      await typeAt(view, 14, 'y')
      respondHeadingUnavailable(controller, sent, 'target-not-md')
      expect(popupState().statusText).toBe(zhCn['wikilinkSuggest.status.headingNotMd'])
      deleteAt(view, 14, 15)
      await typeAt(view, 14, 'z')
      respondHeadingUnavailable(controller, sent, 'read-error')
      expect(popupState().statusText).toBe(zhCn['wikilinkSuggest.status.headingReadError'])
      // ready + 空列表是空态（与失败分态不同，不冒充）
      deleteAt(view, 14, 15)
      respondHeading(controller, sent, [])
      expect(popupState().statusText).toBe(zhCn['wikilinkSuggest.status.headingEmpty'])
    } finally {
      controller.dispose()
    }
  })

  it('#556 T3：短名补查分态呈现（同名不唯一提示补路径 / 清单更新中）', async () => {
    const { controller, sent, view } = setup('[[方案#]]')
    try {
      locate(controller, 5)
      await typeAt(view, 5, 'x')
      respondHeadingUnavailable(controller, sent, 'target-ambiguous')
      expect(popupState().statusText).toBe(zhCn['wikilinkSuggest.status.targetAmbiguous'])
      deleteAt(view, 5, 6)
      await typeAt(view, 5, 'y')
      respondHeadingUnavailable(controller, sent, 'target-pending')
      expect(popupState().statusText).toBe(zhCn['wikilinkSuggest.status.targetPending'])
    } finally {
      controller.dispose()
    }
  })

  it('目标失效后旧标题帧不可写回，重查后只接受新标题', async () => {
    const { controller, sent, view } = setup('[[#]]')
    try {
      locate(controller, 3)
      await typeAt(view, 3, '预')
      respondHeading(controller, sent, [YUSUAN])
      const old = lastHeadingQuery(sent)!
      controller.handleHostMessage({ kind: 'wikilink.invalidate' })
      respondHeading(controller, sent, [YUSUAN_DUP])
      press(view, 'Enter')
      expect(view.state.doc.toString()).toBe('[[#预]]')
      expect(lastHeadingQuery(sent)!.reqId).toBeGreaterThan(old.reqId)
      respondHeading(controller, sent, [{ ...YUSUAN, heading: '预告', alias: '' }])
      press(view, 'Tab')
      expect(view.state.doc.toString()).toBe('[[#预告]]')
    } finally {
      controller.dispose()
    }
  })

  it('invalidate 去抖后标题会话重查（目标改动淘汰旧候选）', async () => {
    const { controller, sent, view } = setup('[[../资料/方案.md#]]')
    try {
      locate(controller, 14)
      await typeAt(view, 14, '预')
      respondHeading(controller, sent, [YUSUAN])
      expect(popupState().itemCount).toBe(1)
      controller.handleHostMessage({ kind: 'wikilink.invalidate' })
      // 300ms 去抖后重发当前查询（同查询新 reqId）
      await new Promise((resolve) => setTimeout(resolve, 380))
      const after = headingQueries(sent)
      expect(after.length).toBe(2)
      expect(after.at(-1)!.query).toBe('预')
      expect(after.at(-1)!.target).toBe('../资料/方案.md')
    } finally {
      controller.dispose()
    }
  })
})

describe('标题阶段重名提示与 toast（#379 T04）', () => {
  /** 挂 body 的装配（toast 容器随 mount 的 parent 创建——需在 document 内
   *  才能被断言；与 setup 同构，仅 parent 连接文档） */
  function setupWithToast(text: string) {
    const sent: WebviewToHost[] = []
    const bridge: VsCodeBridge = {
      postMessage: (message) => sent.push(message as WebviewToHost),
      getState: () => undefined,
      setState: () => {},
    }
    const controller = new WebviewSyncController(bridge)
    const parent = document.createElement('div')
    document.body.appendChild(parent)
    controller.mount(parent, [keymap.of(defaultKeymap)])
    controller.handleHostMessage({ kind: 'init', sessionId: 't04-session', docUri: 'file:///t04.md', version: 1, text })
    controller.getView()!.focus()
    return {
      controller, sent, view: controller.getView()!,
      cleanup: () => { controller.dispose(); parent.remove() },
    }
  }

  it('选中重复标题：toast 提示定位风险并继续接受（不合并、不改跳转语义）', async () => {
    const { controller, sent, view, cleanup } = setupWithToast('[[../资料/方案.md#]]')
    try {
      locate(controller, 14)
      await typeAt(view, 14, '预')
      // 宿主已按前缀过滤回灌（'概述' 不匹配 '预'）：同名两项独立候选
      respondHeading(controller, sent, [YUSUAN, YUSUAN_DUP])
      // 非空查询高亮首项；下移选中第二个「预算」（重复项）
      press(view, 'ArrowDown')
      expect(popupState().activeIndex).toBe(1)
      press(view, 'Enter')
      // toast 在场且文案为重名风险提示
      const toast = document.querySelector<HTMLElement>('.vsidian-toast')
      expect(toast?.textContent).toBe(zhCn['wikilinkSuggest.toast.duplicateHeading'])
      expect(toast?.dataset['severity']).toBe('warning')
      // 继续接受：确认照常写入
      expect(view.state.doc.toString()).toBe('[[../资料/方案.md#预算|方案]]')
      expect(popupState().open).toBe(false)
    } finally {
      cleanup()
    }
  })

  it('选中非重复标题不弹 toast', async () => {
    const { controller, sent, view, cleanup } = setupWithToast('[[../资料/方案.md#]]')
    try {
      locate(controller, 14)
      await typeAt(view, 14, '概')
      respondHeading(controller, sent, [GAISHU])
      press(view, 'Enter')
      expect(view.state.doc.toString()).toBe('[[../资料/方案.md#概述|方案]]')
      expect(document.querySelector('.vsidian-toast')).toBeNull()
    } finally {
      cleanup()
    }
  })
})

describe('块阶段会话：候选、确认与无 ID 补写（#380 T05）', () => {
  const BLOCK_HAS_ID: WikilinkBlockItem = {
    id: 'C:\vault\资料\方案.md#^2', blockId: 'keep01', snippet: '预算编制说明',
    line: 2, lineCount: 1, alias: '方案',
  }
  const BLOCK_NO_ID: WikilinkBlockItem = {
    id: 'C:\vault\资料\方案.md#^4', blockId: '', snippet: '会议记录',
    line: 4, lineCount: 2, alias: '方案',
  }

  /** 以最新出站块查询回灌应答（宿主扮演） */
  function respondBlock(
    c: ReturnType<typeof setup>['controller'],
    sent: WebviewToHost[],
    items: WikilinkBlockItem[],
    targetVersion = 3,
  ) {
    const q = lastBlockQuery(sent)
    if (!q) {
      throw new Error('缺少待应答的 wikilink.block.query')
    }
    c.handleHostMessage({
      kind: 'wikilink.block.query.result', sessionId: q.sessionId, docUri: q.docUri,
      reqId: q.reqId, generation: q.generation, status: 'ready', targetVersion, items,
    })
  }

  const accepts = (sent: WebviewToHost[]) =>
    sent.filter((m): m is Extract<WebviewToHost, { kind: 'wikilink.block.accept' }> =>
      m.kind === 'wikilink.block.accept')
  const lastAccept = (sent: WebviewToHost[]) => accepts(sent).at(-1)
  const cancels = (sent: WebviewToHost[]) =>
    sent.filter((m): m is Extract<WebviewToHost, { kind: 'wikilink.block.cancel' }> =>
      m.kind === 'wikilink.block.cancel')
  const linkeds = (sent: WebviewToHost[]) =>
    sent.filter((m): m is Extract<WebviewToHost, { kind: 'wikilink.block.linked' }> =>
      m.kind === 'wikilink.block.linked')

  /** 以最新出站 accept 回灌结果（宿主扮演） */
  function respondAccept(
    c: ReturnType<typeof setup>['controller'],
    sent: WebviewToHost[],
    payload: { ok: true; blockId: string; alias?: string; sameDoc?: boolean; markerLfOffset?: number; markerText?: string } |
      { ok: false; reason: 'no-workspace' | 'target-not-found' | 'target-not-md' | 'read-error' | 'target-changed' | 'apply-failed' },
  ) {
    const q = lastAccept(sent)
    if (!q) {
      throw new Error('缺少待应答的 wikilink.block.accept')
    }
    c.handleHostMessage({
      kind: 'wikilink.block.accept.result', sessionId: q.sessionId, docUri: q.docUri,
      reqId: q.reqId, generation: q.generation, ...payload,
    })
  }

  /** 块阶段会话开启（输入触发重开）并回灌候选 */
  async function openBlockSession(
    controller: ReturnType<typeof setup>['controller'],
    sent: WebviewToHost[],
    view: ReturnType<typeof setup>['view'],
    caret: number,
    items: WikilinkBlockItem[],
    targetVersion = 3,
  ) {
    locate(controller, caret)
    await typeAt(view, caret, 'x')
    respondBlock(controller, sent, items, targetVersion)
  }

  it('块候选渲染：snippet 主文字、行号/行数元信息、已有 id 随行展示', async () => {
    const { controller, sent, view } = setup('[[../资料/方案.md#^]]')
    try {
      await openBlockSession(controller, sent, view, 15, [BLOCK_HAS_ID, BLOCK_NO_ID])
      const p = popupState()
      expect(p.open).toBe(true)
      expect(p.itemCount).toBe(2)
      expect(p.activeIndex).toBe(0) // 非空查询高亮首项
      const names = [...document.querySelectorAll('.vsidian-wikilink-suggest .vsidian-wikilink-suggest-name')]
        .map((n) => n.textContent)
      expect(names).toEqual(['预算编制说明 ^keep01', '会议记录'])
      const metas = [...document.querySelectorAll('.vsidian-wikilink-suggest .vsidian-wikilink-suggest-dir')]
        .map((n) => n.textContent)
      const fmtBlockMeta = (line: number, count: number) =>
        zhCn['wikilinkSuggest.block.meta'].replace('{line}', String(line)).replace('{count}', String(count))
      expect(metas).toEqual([fmtBlockMeta(2, 1), fmtBlockMeta(4, 2)])
    } finally {
      controller.dispose()
    }
  })

  it.each(['same', 'version', 'target', 'selection', 'cancel'])(
    'W03：全库广播后重新核验块；仅同目标同版本且意图仍在时发出确认（%s）', async mode => {
      const { controller, sent, view } = setup('[[../资料/方案.md#^]]')
      try {
        await openBlockSession(controller, sent, view, 15, [BLOCK_NO_ID, BLOCK_HAS_ID], 8)
        controller.handleHostMessage({ kind: 'wikilink.invalidate' })
        press(view, 'Enter')
        expect(accepts(sent)).toHaveLength(0)
        expect(view.state.doc.toString()).toBe('[[../资料/方案.md#^x]]')
        if (mode === 'selection') press(view, 'ArrowDown')
        if (mode === 'cancel') press(view, 'Escape')
        respondBlock(controller, sent, [mode === 'target' ? { ...BLOCK_NO_ID, id: 'other.md#^4' } : BLOCK_NO_ID,
          BLOCK_HAS_ID], mode === 'version' ? 9 : 8)
        expect(accepts(sent)).toHaveLength(mode === 'same' ? 1 : 0)
        if (mode === 'same') expect(lastAccept(sent)?.generation).toBe(lastBlockQuery(sent)?.generation)
      } finally { controller.dispose() }
    },
  )

  it.each(['确认前', '核验中'])('空查询选中无 ID 块：第二次失效在%s到达', async when => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const ctx = setup('[[../资料/方案.md#]]')
    const { controller, sent, view } = ctx
    const invalidate = () => controller.handleHostMessage({ kind: 'wikilink.invalidate' })
    try {
      locate(controller, 14)
      await typeAt(view, 14, '^')
      respondBlock(controller, sent, [BLOCK_NO_ID], 8)
      expect(suggestPaint(ctx)?.blockResultVersion).toBe(8)
      invalidate()
      if (when === '确认前') invalidate()
      press(view, 'ArrowDown')
      expect(popupState().activeIndex).toBe(0)
      expect(suggestPaint(ctx)?.blockResultVersion).toBeUndefined()
      press(view, 'Enter')
      expect(blockQueries(sent)).toHaveLength(2)
      expect(accepts(sent)).toHaveLength(0)
      if (when === '核验中') {
        invalidate()
        respondBlock(controller, sent, [BLOCK_NO_ID], 8) // 迟到的核验回包
        vi.advanceTimersByTime(300)
        expect(blockQueries(sent)).toHaveLength(3)
        expect(suggestPaint(ctx)?.blockResultVersion).toBeUndefined()
      }
      respondBlock(controller, sent, [BLOCK_NO_ID], 8)
      expect(suggestPaint(ctx)?.blockResultVersion).toBe(8)
      expect(accepts(sent)).toHaveLength(when === '确认前' ? 1 : 0)
    } finally {
      controller.dispose()
      vi.useRealTimers()
    }
  })

  it('W03：同请求号但错误代次的补写结果必须拒收，不能发 linked', async () => {
    const { controller, sent, view } = setup('[[../资料/方案.md#^]]')
    try {
      await openBlockSession(controller, sent, view, 15, [BLOCK_NO_ID], 8)
      press(view, 'Enter')
      const pending = lastAccept(sent)!
      controller.handleHostMessage({ kind: 'wikilink.block.accept.result', reqId: pending.reqId,
        sessionId: pending.sessionId, docUri: pending.docUri, generation: pending.generation + 1,
        ok: true, blockId: 'wrong', alias: '伪造' })
      expect(view.state.doc.toString()).toBe('[[../资料/方案.md#^x]]')
      expect(linkeds(sent)).toHaveLength(0)
      respondAccept(controller, sent, { ok: true, blockId: 'right', alias: '方案' })
      expect(view.state.doc.toString()).toBe('[[../资料/方案.md#^right|方案]]')
      expect(linkeds(sent)).toHaveLength(1)
    } finally { controller.dispose() }
  })

  it('已有 ID 块 Enter：本地直接确认（零宿主往返），产物 #^id + 默认别名', async () => {
    const { controller, sent, view } = setup('[[../资料/方案.md#^]]')
    try {
      await openBlockSession(controller, sent, view, 15, [BLOCK_HAS_ID])
      press(view, 'Enter')
      expect(view.state.doc.toString()).toBe('[[../资料/方案.md#^keep01|方案]]')
      expect(view.state.selection.main.head).toBe('[[../资料/方案.md#^keep01'.length)
      expect(popupState().open).toBe(false)
      expect(accepts(sent)).toHaveLength(0) // 已有 id 不走宿主补写
    } finally {
      controller.dispose()
    }
  })

  it('无 ID 块 Enter：先出站 accept（带行号与版本基准），回包后写入并回 linked', async () => {
    const { controller, sent, view } = setup('[[../资料/方案.md#^]]')
    try {
      await openBlockSession(controller, sent, view, 15, [BLOCK_NO_ID], 7)
      press(view, 'Enter')
      // 在途：浮层显示补写状态、无候选确认
      expect(popupState().statusText).toBe(zhCn['wikilinkSuggest.status.blockAccepting'])
      const q = lastAccept(sent)
      expect(q).toBeDefined()
      expect(q!.line).toBe(4)
      expect(q!.targetVersion).toBe(7)
      expect(q!.target).toBe('../资料/方案.md')
      expect(view.state.doc.toString()).toBe('[[../资料/方案.md#^x]]') // 未写正文
      // 回包（跨文档：宿主已补写）→ 本地接受 + linked
      respondAccept(controller, sent, { ok: true, blockId: 'abc123', alias: '方案' })
      expect(view.state.doc.toString()).toBe('[[../资料/方案.md#^abc123|方案]]')
      expect(popupState().open).toBe(false)
      expect(linkeds(sent)).toHaveLength(1)
      expect(linkeds(sent)[0]!.reqId).toBe(q!.reqId)
    } finally {
      controller.dispose()
    }
  })

  it('无 ID 块接受失败（apply-failed）：toast 提示并保留输入（候选原样、可重试）', async () => {
    const sent: WebviewToHost[] = []
    const bridge: VsCodeBridge = {
      postMessage: (message) => sent.push(message as WebviewToHost),
      getState: () => undefined,
      setState: () => {},
    }
    const controller = new WebviewSyncController(bridge)
    const parent = document.createElement('div')
    document.body.appendChild(parent) // toast 容器随 mount parent 创建——需在文档内
    controller.mount(parent, [keymap.of(defaultKeymap)])
      controller.handleHostMessage({ kind: 'init', sessionId: 't05-session', docUri: 'file:///t05.md', version: 1, text: '[[../资料/方案.md#^]]' })
    const view = controller.getView()!
    try {
      await openBlockSession(controller, sent, view, 15, [BLOCK_NO_ID])
      press(view, 'Enter')
      respondAccept(controller, sent, { ok: false, reason: 'apply-failed' })
      const toast = document.querySelector<HTMLElement>('.vsidian-toast')
      expect(toast?.textContent).toBe(zhCn['wikilinkSuggest.toast.blockAcceptFailed'])
      expect(toast?.dataset['severity']).toBe('warning')
      // 输入与候选保留
      expect(view.state.doc.toString()).toBe('[[../资料/方案.md#^x]]')
      expect(popupState().open).toBe(true)
      expect(popupState().itemCount).toBe(1)
      expect(linkeds(sent)).toHaveLength(0)
    } finally {
      controller.dispose()
      parent.remove()
    }
  })

  it('F4：target-changed 失败不 toast——重发当前阶段查询刷新版本基准，重试即成功', async () => {
    const { controller, sent, view } = setup('[[../资料/方案.md#^]]')
    try {
      await openBlockSession(controller, sent, view, 15, [BLOCK_NO_ID], 7)
      press(view, 'Enter')
      const firstAccept = lastAccept(sent)
      expect(firstAccept!.targetVersion).toBe(7)
      // IME 定稿落地晚于查询结果：版本守卫拒绝
      respondAccept(controller, sent, { ok: false, reason: 'target-changed' })
      const toast = document.querySelector<HTMLElement>('.vsidian-toast')
      expect(toast).toBeNull() // 不打扰——刷新即自愈路径
      expect(view.state.doc.toString()).toBe('[[../资料/方案.md#^x]]') // 输入保留
      expect(popupState().open).toBe(true)
      // 重发块查询（同查询新 reqId；旧版本基准作废）
      const queries = sent.filter((m): m is Extract<WebviewToHost, { kind: 'wikilink.block.query' }> =>
        m.kind === 'wikilink.block.query')
      expect(queries.length).toBe(2)
      // 新结果到达（新 targetVersion=9）→ 重按 Enter 以新基准出站
      respondBlock(controller, sent, [BLOCK_NO_ID], 9)
      press(view, 'Enter')
      const retry = lastAccept(sent)
      expect(retry).toBeDefined()
      expect(retry!.targetVersion).toBe(9)
      respondAccept(controller, sent, { ok: true, blockId: 'abc123', alias: '方案' })
      expect(view.state.doc.toString()).toBe('[[../资料/方案.md#^abc123|方案]]')
    } finally {
      controller.dispose()
    }
  })

  it('同文档无 ID 块：宿主未写入，标记插入并入同一笔确认事务（一笔受控操作）', async () => {
    const { controller, sent, view } = setup('[[../资料/方案.md#^]]')
    try {
      await openBlockSession(controller, sent, view, 15, [BLOCK_NO_ID])
      press(view, 'Enter')
      respondAccept(controller, sent, {
        ok: true, blockId: 'same001', sameDoc: true, alias: '方案',
        markerLfOffset: 18, markerText: '\n\n^same001',
      })
      // 一笔事务同时写链接与标记（此处 CM6 文本直接验证两段都在）
      const text = view.state.doc.toString()
      expect(text).toContain('[[../资料/方案.md#^same001|方案]]')
      expect(text).toContain('\n\n^same001')
      expect(popupState().open).toBe(false)
      expect(linkeds(sent)).toHaveLength(1)
    } finally {
      controller.dispose()
    }
  })

  it('同文档无 ID 块（空目标）：确认产物为本文件锚点，不补默认别名', async () => {
    const { controller, sent, view } = setup('[[#^]]')
    try {
      locate(controller, 4) // ^ 后
      await typeAt(view, 4, 'x')
      respondBlock(controller, sent, [
        { id: 'C:/vault/t03.md#^3', blockId: '', snippet: '会议记录', line: 3, lineCount: 2, alias: '' },
      ], 2)
      expect(lastBlockQuery(sent)!.target).toBe('')
      press(view, 'Enter')
      respondAccept(controller, sent, {
        ok: true, blockId: 'same001', sameDoc: true, alias: '',
        markerLfOffset: 7, markerText: '\n\n^same001',
      })
      const text = view.state.doc.toString()
      expect(text).toContain('[[#^same001]]')
      expect(text).toContain('\n\n^same001')
      expect(text.indexOf('|')).toBe(-1)
      expect(popupState().open).toBe(false)
      expect(linkeds(sent)).toHaveLength(1)
    } finally {
      controller.dispose()
    }
  })

  it('F8：sameDoc 合笔标记在字段上方——光标平移到锚点末（不落链接内部）', async () => {
    const { controller, sent, view } = setup('[[../资料/方案.md#^]]')
    try {
      await openBlockSession(controller, sent, view, 15, [BLOCK_NO_ID])
      press(view, 'Enter')
      // 标记插在文档头（字段上方）：selection 坐标须按新文档语义平移
      respondAccept(controller, sent, {
        ok: true, blockId: 'same001', sameDoc: true, alias: '方案',
        markerLfOffset: 0, markerText: '\n\n^same001',
      })
      const text = view.state.doc.toString()
      expect(text.startsWith('\n\n^same001')).toBe(true)
      expect(text).toContain('[[../资料/方案.md#^same001|方案]]')
      // 光标 = 锚点末（| 之前）；未平移时会早 markerText.length 落链接内部
      expect(view.state.selection.main.head).toBe(text.indexOf('|方案'))
    } finally {
      controller.dispose()
    }
  })

  it('接受在途时继续输入：会话重建即出站 cancel（宿主守卫撤回）', async () => {
    const { controller, sent, view } = setup('[[../资料/方案.md#^]]')
    try {
      await openBlockSession(controller, sent, view, 15, [BLOCK_NO_ID])
      press(view, 'Enter')
      expect(lastAccept(sent)).toBeDefined()
      // 用户继续输入：会话重建 → 在途接受作废
      await typeAt(view, 18, 'y')
      expect(cancels(sent)).toHaveLength(1)
      // 旧回包拒收（reqId 已过）：不写正文
      respondAccept(controller, sent, { ok: true, blockId: 'abc123', alias: '方案' })
      expect(view.state.doc.toString()).not.toContain('#^abc123')
    } finally {
      controller.dispose()
    }
  })

  it('替代列表的块文字已更新但再次失效时，等待新凭据后一次确认（#882）', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const { controller, sent, view } = setup('[[../资料/方案.md#^]]')
    const paint = () => {
      controller.handleHostMessage({ kind: 'view.state.request' })
      return sent.filter(m => m.kind === 'view.state').at(-1)?.paint?.suggestions
    }
    try {
      const registry = controller.addonSuggestions
      const builtin = registry.provider('@builtin#wikilink')!
      expect(registry.register({ ...builtin, addonId: 'example.search' }, builtin.registration).ok).toBe(true)
      registry.applyPreferences({ order: [], disabled: [],
        sources: [{ purpose: 'wikilink', key: 'example.search#wikilink' }] })
      await openBlockSession(controller, sent, view, 15, [BLOCK_NO_ID], 8)
      press(view, 'Enter')
      respondAccept(controller, sent, { ok: false, reason: 'target-changed' })
      const updated = { ...BLOCK_NO_ID, snippet: '修改后' }
      respondBlock(controller, sent, [updated], 9)
      expect(paint()).toMatchObject({ activeLabel: '修改后', blockResultVersion: 9 })
      controller.handleHostMessage({ kind: 'wikilink.invalidate' })
      const invalidated = paint()
      expect(invalidated?.activeLabel).toBe('修改后')
      expect(invalidated).not.toHaveProperty('blockResultVersion')
      vi.advanceTimersByTime(300)
      respondBlock(controller, sent, [updated], 9)
      expect(paint()?.blockResultVersion).toBe(9)
      expect(accepts(sent)).toHaveLength(1)
      press(view, 'Enter')
      expect(accepts(sent)).toHaveLength(2)
      expect(lastAccept(sent)?.generation).toBe(lastBlockQuery(sent)?.generation)
    } finally {
      controller.dispose()
      vi.useRealTimers()
    }
  })

  it('双链替代面板开始组词，取消在途块确认并拒收迟到结果', async () => {
    const { controller, sent, view } = setup('[[../资料/方案.md#^]]')
    try {
      const registry = controller.addonSuggestions
      const builtin = registry.provider('@builtin#wikilink')!
      expect(registry.register({ ...builtin, addonId: 'example.search' }, {
        ...builtin.registration, controls: { search: { label: 'Search' } },
      }).ok).toBe(true)
      registry.applyPreferences({ order: [], disabled: [],
        sources: [{ purpose: 'wikilink', key: 'example.search#wikilink' }] })
      await openBlockSession(controller, sent, view, 15, [BLOCK_NO_ID])
      const input = document.querySelector<HTMLInputElement>('.vsidian-suggestion-search')!
      input.focus()
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
      expect(accepts(sent)).toHaveLength(1)
      const before = view.state.doc
      input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
      expect(cancels(sent).map(m => m.reqId)).toEqual([lastAccept(sent)!.reqId])
      respondAccept(controller, sent, { ok: true, blockId: 'late' })
      expect(view.state.doc).toBe(before)
      expect(linkeds(sent)).toHaveLength(0)
      expect(document.activeElement).toBe(input)
    } finally {
      controller.dispose()
    }
  })

  it('接受在途时销毁：只取消原请求一次，移除浮层并拒收迟到结果', async () => {
    const { controller, sent, view } = setup('[[../资料/方案.md#^]]')
    await openBlockSession(controller, sent, view, 15, [BLOCK_NO_ID])
    press(view, 'Enter')
    press(view, 'Enter')
    controller.dispose()
    expect(accepts(sent)).toHaveLength(1)
    expect(cancels(sent).map(m => m.reqId)).toEqual([lastAccept(sent)!.reqId])
    respondAccept(controller, sent, { ok: true, blockId: 'late', alias: '方案' })
    expect(linkeds(sent)).toHaveLength(0)
    expect(popupState().open).toBe(false)
  })

  it('接受在途时 Esc：关闭候选并出站 cancel', async () => {
    const { controller, sent, view } = setup('[[../资料/方案.md#^]]')
    try {
      await openBlockSession(controller, sent, view, 15, [BLOCK_NO_ID])
      press(view, 'Enter')
      press(view, 'Escape')
      expect(popupState().open).toBe(false)
      expect(cancels(sent)).toHaveLength(1)
    } finally {
      controller.dispose()
    }
  })

  it('块阶段 | 有高亮：接受块候选进显示文字（已有 ID 本地路径）', async () => {
    const { controller, sent, view } = setup('[[../资料/方案.md#^]]')
    try {
      await openBlockSession(controller, sent, view, 15, [BLOCK_HAS_ID])
      press(view, '|')
      expect(view.state.doc.toString()).toBe('[[../资料/方案.md#^keep01|]]')
      expect(view.state.selection.main.head).toBe('[[../资料/方案.md#^keep01|'.length)
      expect(popupState().open).toBe(false)
    } finally {
      controller.dispose()
    }
  })

  it('块阶段锚点中部按 |：不消费高亮、不出站补写、原位插入（2026-10-26 位置语义）', async () => {
    const { controller, sent, view } = setup('[[../资料/方案.md#^ab]]')
    try {
      locate(controller, 17) // 锚点末（ab 后）
      await typeAt(view, 17, 'x') // 查询 'abx'
      respondBlock(controller, sent, [BLOCK_NO_ID]) // 无 ID 块高亮在场
      press(view, 'ArrowLeft') // 纯移动回锚点中部（b 与 x 之间）
      press(view, '|')
      expect(view.state.doc.toString()).toBe('[[../资料/方案.md#^ab|x]]')
      expect(view.state.selection.main.head).toBe(18)
      expect(popupState().open).toBe(false)
      // 中部是手动编辑：不消费高亮——无 ID 补写不出站（宿主补写回包后
      // 本地不消费会在目标文档残留无引用 ^id）
      expect(accepts(sent)).toHaveLength(0)
    } finally {
      controller.dispose()
    }
  })

  it('| 接受在途回包前光标移到锚点中部：放弃引用新 ID、cancel 撤回、不发 linked（PR648-001）', async () => {
    const { controller, sent, view } = setup('[[../资料/方案.md#^ab]]')
    try {
      locate(controller, 17) // 锚点末
      await typeAt(view, 17, 'x') // 查询 'abx'
      respondBlock(controller, sent, [BLOCK_NO_ID]) // 无 ID 块高亮在场
      press(view, '|') // 锚点末发起接受：出站宿主补写
      expect(accepts(sent)).toHaveLength(1)
      press(view, 'ArrowLeft') // 回包前纯移动到锚点中部（b 与 x 之间）
      respondAccept(controller, sent, { ok: true, blockId: 'abc123', alias: '方案' })
      // 位置语义下回包时光标在中部＝用户转入手动编辑：不引用新 ID、
      // 本地零编辑、宿主守卫撤回已补写标记、不发 linked
      expect(view.state.doc.toString()).toBe('[[../资料/方案.md#^abx]]')
      expect(cancels(sent)).toHaveLength(1)
      expect(linkeds(sent)).toHaveLength(0)
    } finally {
      controller.dispose()
    }
  })

  it('Enter 接受在途回包前光标移到锚点中部：确认语义不受位置限制，仍引用新 ID（PR648-001 边界）', async () => {
    const { controller, sent, view } = setup('[[../资料/方案.md#^ab]]')
    try {
      locate(controller, 17)
      await typeAt(view, 17, 'x')
      respondBlock(controller, sent, [BLOCK_NO_ID])
      press(view, 'Enter') // Enter 确认发起：出站宿主补写
      press(view, 'ArrowLeft') // 回包前移到锚点中部
      respondAccept(controller, sent, { ok: true, blockId: 'abc123', alias: '方案' })
      // Enter/Tab 确认不受位置限制（规格位置语义）：回包忠实发起意图
      expect(view.state.doc.toString()).toBe('[[../资料/方案.md#^abc123|方案]]')
      expect(linkeds(sent)).toHaveLength(1)
      expect(popupState().open).toBe(false)
    } finally {
      controller.dispose()
    }
  })

  it('| 接受在途回包时光标仍在锚点末：正常引用新 ID（PR648-001 主路径钉住）', async () => {
    const { controller, sent, view } = setup('[[../资料/方案.md#^ab]]')
    try {
      locate(controller, 17)
      await typeAt(view, 17, 'x')
      respondBlock(controller, sent, [BLOCK_NO_ID])
      press(view, '|')
      respondAccept(controller, sent, { ok: true, blockId: 'abc123', alias: '方案' })
      expect(view.state.doc.toString()).toBe('[[../资料/方案.md#^abc123|]]')
      expect(linkeds(sent)).toHaveLength(1)
      expect(cancels(sent)).toHaveLength(0)
    } finally {
      controller.dispose()
    }
  })

  it('块查询失败真实状态：目标不可定位显示状态行（不伪装空结果）', async () => {
    const { controller, sent, view } = setup('[[../资料/方案.md#^]]')
    try {
      locate(controller, 15)
      await typeAt(view, 15, 'x')
      const q = lastBlockQuery(sent)
      expect(q).toBeDefined()
      controller.handleHostMessage({
        kind: 'wikilink.block.query.result', sessionId: q!.sessionId, docUri: q!.docUri,
        reqId: q!.reqId, generation: q!.generation, status: 'unavailable', reason: 'target-not-found',
      })
      expect(popupState().statusText).toBe(zhCn['wikilinkSuggest.status.blockNotFound'])
    } finally {
      controller.dispose()
    }
  })
})

// ---- #381 T06：表格格内联想（pipeEscape 端到端）与 focusout 关闭 ----

describe('表格格内联想：转义竖线识别、确认与键位优先级（#381 T06）', () => {
  // 行 1：| [[A\|B]] | c | —— 光标 5 = A 后（转义管前）；2 格 × 2 列合法表格
  const TABLE_DOC = '| [[A\\|B]] | c |\n| --- | --- |\n| x | y |'

  it('格内目标区输入触发查询；Tab 确认替换文件字段、已有转义别名原样保留（网格完整）', async () => {
    const { controller, sent, view } = setup(TABLE_DOC)
    try {
      locate(controller, 5)
      await typeAt(view, 5, 'x')
      expect(lastQuery(sent)?.query).toBe('Ax')
      respond(controller, sent, [FANGAN])
      expect(popupState().open).toBe(true)
      press(view, 'Tab')
      // 确认替换整个文件字段（Ax → ../资料/方案.md），已有转义别名 \|B
      // 复用保留、光标落转义管前——格边界裸管未被触碰（网格完整）
      expect(view.state.doc.line(1).text).toBe('| [[../资料/方案.md\\|B]] | c |')
      expect(popupState().open).toBe(false)
    } finally {
      controller.dispose()
    }
  })

  it('格内无分隔符确认补默认别名写转义竖线（不写裸竖线破坏网格）', () => {
    const { controller, sent, view } = setup('| [[A]] | c |\n| --- | --- |\n| x | y |')
    try {
      locate(controller, 5)
      deleteAt(view, 4, 5) // A → 空字段，触发空查询
      respond(controller, sent, [FANGAN])
      press(view, 'ArrowDown') // 空查询无高亮——↓ 取首项
      press(view, 'Enter')
      expect(view.state.doc.line(1).text).toBe('| [[../资料/方案.md\\|方案]] | c |')
    } finally {
      controller.dispose()
    }
  })

  it('格内会话中按 | 插转义竖线（无高亮保留原输入、关闭候选）', async () => {
    const { controller, sent, view } = setup('| [[A]] | c |\n| --- | --- |\n| x | y |')
    try {
      locate(controller, 5)
      await typeAt(view, 5, 'x')
      respond(controller, sent, []) // 空结果：无高亮
      press(view, '|')
      expect(view.state.doc.line(1).text).toBe('| [[Ax\\|]] | c |')
      expect(popupState().open).toBe(false)
    } finally {
      controller.dispose()
    }
  })

  it('无高亮 Tab 不被候选吞键：按 #125 两步越出围栏后落到表格切格', () => {
    const { controller, sent, view } = setup('| [[A]] | c |\n| --- | --- |\n| x | y |')
    try {
      locate(controller, 5)
      deleteAt(view, 4, 5)
      respond(controller, sent, []) // 无可确认项
      expect(view.state.doc.line(1).text).toBe('| [[]] | c |')
      // Tab1/Tab2：fenceEscape 围栏内两步越界（#125 既定优先级——候选
      // 落穿后先越界再切格）；Tab3：tableTabForward 切到下一格（c 内容区）
      press(view, 'Tab')
      expect(view.state.selection.main.head).toBe(5)
      press(view, 'Tab')
      expect(view.state.selection.main.head).toBe(6)
      press(view, 'Tab')
      const sel = view.state.selection.main
      expect(sel.head).toBe(9)
      expect(view.state.doc.line(1).text.slice(sel.head - 1, sel.head + 1)).toContain('c')
    } finally {
      controller.dispose()
    }
  })

  it('裸管切开的双链形态不跨格识别（窗口截断：格内无闭合围栏不触发）', async () => {
    // 3 列合法表格：header 三格 = [[A / B]] / c——格 0 窗口 = `[[A `，
    // 右侧裸管截断后无 ]]: 识别不跨格
    const { controller, sent, view } = setup('| [[A | B]] | c |\n| --- | --- | --- |\n| x | y | z |')
    try {
      locate(controller, 5)
      await typeAt(view, 5, 'x')
      expect(queries(sent)).toHaveLength(0)
      expect(popupState().open).toBe(false)
    } finally {
      controller.dispose()
    }
  })

  it('候选中的 Esc 先关列表（不进入其他 Esc 链路）；显示文字字段（越过转义管）不触发', async () => {
    const { controller, sent, view } = setup(TABLE_DOC)
    try {
      locate(controller, 5)
      await typeAt(view, 5, 'x')
      respond(controller, sent, [FANGAN])
      press(view, 'Escape')
      expect(popupState().open).toBe(false)
      expect(view.state.doc.line(1).text).toContain('[[Ax\\|B]]') // 正文未被 Esc 改写
      const count = queries(sent).length
      // 显示文字字段（B 内）输入不触发
      locate(controller, 8)
      await typeAt(view, 8, 'y')
      expect(queries(sent).length).toBe(count)
    } finally {
      controller.dispose()
    }
  })

  it('焦点离开编辑器关闭候选（多实例并存不残留浮层）', async () => {
    const { controller, sent, view } = setup(TABLE_DOC)
    try {
      locate(controller, 5)
      await typeAt(view, 5, 'x')
      respond(controller, sent, [FANGAN])
      expect(popupState().open).toBe(true)
      view.contentDOM.dispatchEvent(
        new FocusEvent('focusout', { bubbles: true, relatedTarget: document.body }),
      )
      expect(popupState().open).toBe(false)
    } finally {
      controller.dispose()
    }
  })
})

// ---- code-review 修复批次：F6（webview 终态）/ F8 / F11 ----

describe('code-review 修复：webview 侧（F6 终态与去重 / F8 合笔光标 / F11 方向键）', () => {
  /** 开文件阶段会话（typeAt 触发出站查询，不回灌） */
  async function openFileSession(
    c: ReturnType<typeof setup>['controller'],
    view: ReturnType<typeof setup>['view'],
    sent: WebviewToHost[],
  ) {
    locate(c, 2)
    await typeAt(view, 2, '方')
    expect(lastQuery(sent)).toBeDefined()
  }

  it('F6：不满页即穷尽——高亮在末项按 ↓ 不再续页（total 虚高不触发追加）', async () => {
    const { controller, sent, view } = setup('[[方]]')
    try {
      await openFileSession(controller, view, sent)
      // 宿主回包 2 项但 total 5（病态占位虚高）：不满页 = 穷尽
      const q = lastQuery(sent)!
      controller.handleHostMessage({
        kind: 'wikilink.query.result', sessionId: q.sessionId, docUri: q.docUri,
        reqId: q.reqId, generation: q.generation, status: 'ready',
        updating: false, total: 5, items: [FANGAN, TONGZHI],
      })
      const queriesBefore = queries(sent).length
      press(view, 'ArrowDown') // 高亮首项 → 第二项
      expect(popupState().activeIndex).toBe(1)
      press(view, 'ArrowDown') // 末项触底：不满页不续页
      expect(queries(sent).length).toBe(queriesBefore) // 无追加请求
      expect(popupState().activeIndex).toBe(1) // 高亮不动
      expect(popupState().open).toBe(true) // 会话不销毁
    } finally {
      controller.dispose()
    }
  })

  it('F6：满页触底续页，追加页按候选 id 去重（跨页身份复现不产生重复行）', async () => {
    const { controller, sent, view } = setup('[[f]]')
    try {
      await openFileSession(controller, view, sent)
      const makeItems = (from: number, count: number): WikilinkCandidateItem[] =>
        Array.from({ length: count }, (_, i) => ({
          id: `C:\vault\f${from + i}.md`,
          name: `f${from + i}.md`, dir: '', relPath: `f${from + i}.md`,
          insertPath: `../f${from + i}.md`, alias: `f${from + i}`, mtimeMs: 1000, score: 0,
          labelHighlights: [], dirHighlights: [],
        }))
      const q1 = lastQuery(sent)!
      controller.handleHostMessage({
        kind: 'wikilink.query.result', sessionId: q1.sessionId, docUri: q1.docUri,
        reqId: q1.reqId, generation: q1.generation, status: 'ready',
        updating: false, total: 57, items: makeItems(0, 50),
      })
      // 高亮到末项触底 → 满页续页（offset = 已投递数 50）
      for (let i = 0; i < 50; i++) {
        press(view, 'ArrowDown')
      }
      const q2 = queries(sent).at(-1)!
      expect(q2.offset).toBe(50)
      // 追加页 10 项中 3 项与首页重复 id（防御场景）→ 只拼接 7 项新身份
      controller.handleHostMessage({
        kind: 'wikilink.query.result', sessionId: q2.sessionId, docUri: q2.docUri,
        reqId: q2.reqId, generation: q2.generation, status: 'ready',
        updating: false, total: 57,
        items: [...makeItems(0, 3), ...makeItems(50, 7)],
      })
      expect(popupState().itemCount).toBe(57)
      // 不满页追加（7 < 50）：穷尽，再触底不出站
      const queriesAfter = queries(sent).length
      press(view, 'ArrowDown')
      expect(queries(sent).length).toBe(queriesAfter)
    } finally {
      controller.dispose()
    }
  })

  it('F11：加载中方向键消费——光标不动、会话不销毁（在途结果不被弃）', async () => {
    const { controller, sent, view } = setup('[[方]]')
    try {
      await openFileSession(controller, view, sent)
      const headBefore = view.state.selection.main.head
      press(view, 'ArrowDown')
      expect(view.state.selection.main.head).toBe(headBefore) // 不落穿移动光标
      expect(popupState().open).toBe(true) // 会话在场（loading 态浮层）
      expect(popupState().statusText).toBe(zhCn['wikilinkSuggest.status.loading'])
      // 结果到达后方向键恢复移动语义：首帧高亮首项，↓ 移到第二项
      respond(controller, sent, [FANGAN, TONGZHI])
      expect(popupState().activeIndex).toBe(0)
      press(view, 'ArrowDown')
      expect(popupState().activeIndex).toBe(1)
    } finally {
      controller.dispose()
    }
  })

  it('F11：零命中方向键消费不落穿（会话保留，候选重查可达）', async () => {
    const { controller, sent, view } = setup('[[方]]')
    try {
      await openFileSession(controller, view, sent)
      respond(controller, sent, [])
      const headBefore = view.state.selection.main.head
      press(view, 'ArrowUp')
      press(view, 'ArrowDown')
      expect(view.state.selection.main.head).toBe(headBefore)
      expect(popupState().open).toBe(true)
      expect(popupState().statusText).toBe(zhCn['wikilinkSuggest.status.empty'])
    } finally {
      controller.dispose()
    }
  })
})

describe('F3：无 ID 块接受前的未出站编辑核对（hasUnsentLocalEdits 桩）', () => {
  it('未出站编辑在场时 Enter 消费不出站 accept——推进 flush 并重发查询；落定后重按即接受', async () => {
    const { SuggestionController } = await import('../../src/webview/suggestionController')
    const { AddonSuggestionRegistry } = await import('../../src/webview/addonSuggestions')
    const { WikilinkService, registerWikilinkSuggestions } = await import('../../src/webview/wikilinkSuggest')
    const { SuggestionSession } = await import('../../src/webview/suggestionSession')
    const suggestions = new SuggestionSession()
    const { liveDecorationsField } = await import('../../src/webview/liveDecorations')
    const { EditorView } = await import('@codemirror/view')
    const { EditorState } = await import('@codemirror/state')
    const sent: WebviewToHost[] = []
    let unsent = true
    let flushes = 0
    const controller = new WikilinkService({
      suggestions,
      send: (message) => sent.push(message),
      getSession: () => ({ sessionId: 'f3-session', docUri: 'file:///f3.md' }),
      isLiveActive: () => true,
      isSuspended: () => false,
      hasUnsentLocalEdits: () => unsent,
      scheduleFlush: () => {
        flushes += 1
      },
    })
    const parent = document.createElement('div')
    document.body.appendChild(parent)
    const registry = new AddonSuggestionRegistry()
    registerWikilinkSuggestions(registry)
    const input = new SuggestionController(suggestions, registry, {
      source: () => ({ instanceId: 'main', docUri: 'file:///f3.md', version: 1, revision: 1 }),
      wikilink: controller, onEditFailed: () => {},
    })
    const view = new EditorView({
      parent,
      state: EditorState.create({
        doc: '[[../资料/方案.md#^]]',
        // liveDecorationsField 在场（空数据）让 inCodeContext 不落入
        // 「无装饰=防御性视为代码上下文」分支（生产装配恒有该字段）
        extensions: [input.extension, liveDecorationsField],
      }),
    })
    suggestions.attach(view)
    const router = new KeybindingRouter({}, () => {})
    view.contentDOM.addEventListener('keydown', event => input.keyboard(event, router, true), true)
    view.focus()
    const blockItem: WikilinkBlockItem = {
      id: 'C:\vault\资料\方案.md#^4', blockId: '', snippet: '会议记录',
      line: 4, lineCount: 2, alias: '方案',
    }
    const blockQueriesOf = () =>
      sent.filter((m): m is Extract<WebviewToHost, { kind: 'wikilink.block.query' }> =>
        m.kind === 'wikilink.block.query')
    const acceptsOf = () =>
      sent.filter((m): m is Extract<WebviewToHost, { kind: 'wikilink.block.accept' }> =>
        m.kind === 'wikilink.block.accept')
    try {
      // 开块会话：光标先进锚点（selection 事务），再模拟用户键入查询
      view.dispatch({ selection: { anchor: 15 }, userEvent: 'select' })
      view.dispatch({
        changes: { from: 15, insert: 'x' },
        selection: { anchor: 16 },
        userEvent: 'input.type',
      })
      input.update(view, 'input')
      const q1 = blockQueriesOf()[0]!
      expect(q1).toBeDefined()
      controller.handleBlockResult({
        kind: 'wikilink.block.query.result', sessionId: q1.sessionId, docUri: q1.docUri,
        reqId: q1.reqId, generation: q1.generation, status: 'ready',
        targetVersion: 3, items: [blockItem],
      })
      // Enter：未出站编辑在场 → 消费本次按键，不出站 accept
      view.contentDOM.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
      )
      expect(acceptsOf()).toHaveLength(0)
      expect(flushes).toBe(1)
      // 已推进 flush 并重发当前阶段查询（宿主 whenEditsSettled 后装载
      // 最新文本，targetVersion 随之刷新）
      expect(blockQueriesOf().length).toBe(2)
      const q2 = blockQueriesOf()[1]!
      controller.handleBlockResult({
        kind: 'wikilink.block.query.result', sessionId: q2.sessionId, docUri: q2.docUri,
        reqId: q2.reqId, generation: q2.generation, status: 'ready',
        targetVersion: 9, items: [blockItem],
      })
      // 暂缓编辑落定（IME 定稿出站完成）→ 重按 Enter 正常接受（新基准）
      unsent = false
      view.contentDOM.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }),
      )
      const accept = acceptsOf()[0]!
      expect(accept).toBeDefined()
      expect(accept.targetVersion).toBe(9)
    } finally {
      input.detach()
      suggestions.destroy()
      view.destroy()
      parent.remove()
    }
  })
})

describe('浮层定位与底部键提示条（2026-10-06 验收反馈）', () => {
  /** 开文件会话浮层并回灌候选；stub 光标/字段坐标与浮层尺寸后经 resize 重定位 */
  async function openFilePopup(lefts: { head: number; anchor: number }, size: { w: number; h: number }) {
    const { controller, sent, view } = setup('[[方案]]')
    locate(controller, 2)
    await typeAt(view, 2, '方')
    respond(controller, sent, [FANGAN])
    const popup = document.querySelector<HTMLElement>(POPUP)
    expect(popup).not.toBeNull()
    const head = view.state.selection.main.head
    const stubbed = view as unknown as {
      coordsAtPos: (pos: number) => { left: number; top: number; bottom: number } | null
    }
    stubbed.coordsAtPos = (pos: number) => pos === head
      ? { left: lefts.head, top: 100, bottom: 118 }
      : { left: lefts.anchor, top: 100, bottom: 118 } // innerFrom=2 ≠ head
    popup!.getBoundingClientRect = () => new DOMRect(0, 0, size.w, size.h)
    window.dispatchEvent(new Event('resize'))
    return { controller, view, popup: popup! }
  }

  it('刷新和重开只有一套定位监听；Esc、销毁后不再读坐标', async () => {
    const { controller, view, popup } = await openFilePopup({ head: 520, anchor: 400 }, { w: 200, h: 100 })
    const coords = vi.spyOn(view, 'coordsAtPos')
    const resize = () => {
      coords.mockClear()
      window.dispatchEvent(new Event('resize'))
      return coords.mock.calls.map(([pos]) => pos)
    }
    try {
      press(view, 'ArrowDown')
      expect(resize()).toEqual([2, 3]) // 一次定位：字段起点 + 光标
      press(view, 'Escape')
      expect(popup.isConnected).toBe(false)
      expect(resize()).toEqual([])
      await typeAt(view, 3, '案')
      expect(resize()).toEqual([2, 4])
    } finally {
      controller.dispose()
    }
    expect(resize()).toEqual([])
    expect(popupState().open).toBe(false)
  })

  it('旧会话的失焦微任务不关闭重开的浮层', async () => {
    const { controller, view } = await openFilePopup({ head: 520, anchor: 400 }, { w: 200, h: 100 })
    try {
      view.contentDOM.dispatchEvent(new FocusEvent('focusout', { bubbles: true, relatedTarget: null }))
      press(view, 'Escape')
      await typeAt(view, 3, '案')
      await Promise.resolve()
      expect(popupState().open).toBe(true)
    } finally {
      controller.dispose()
    }
  })

  it('水平锚点以光标居中：光标 520、宽 200 → left=420（字段起点 400 不参与水平锚定）', async () => {
    const { controller, popup } = await openFilePopup({ head: 520, anchor: 400 }, { w: 200, h: 100 })
    try {
      expect(popup.style.left).toBe('420px')
      expect(popup.style.display).not.toBe('none')
    } finally {
      controller.dispose()
    }
  })

  it('125% 缩放下使用视口宽度居中，写回位置使用布局像素', async () => {
    const { controller, popup } = await openFilePopup({ head: 520, anchor: 400 }, { w: 250, h: 125 })
    try {
      Object.defineProperty(popup, 'currentCSSZoom', { value: 1.25 })
      window.dispatchEvent(new Event('resize'))
      expect(popup.style.left).toBe('316px') // (520 - 250/2) / 1.25
      expect(popup.style.top).toBe('97.6px') // (118 + 4) / 1.25
    } finally {
      controller.dispose()
    }
  })

  it('光标近左缘钳制到 8；光标近右缘钳制到 innerWidth - width - 8', async () => {
    // jsdom window.innerWidth 默认 1024；宽 200 → 右钳位 816
    const nearLeft = await openFilePopup({ head: 5, anchor: 400 }, { w: 200, h: 100 })
    try {
      expect(nearLeft.popup.style.left).toBe('8px')
    } finally {
      nearLeft.controller.dispose()
    }
    const nearRight = await openFilePopup({ head: 1010, anchor: 400 }, { w: 200, h: 100 })
    try {
      expect(nearRight.popup.style.left).toBe('816px')
    } finally {
      nearRight.controller.dispose()
    }
  })

  it('光标坐标不可得（越视口）回退字段起点居中', async () => {
    const { controller, sent, view } = setup('[[方案]]')
    try {
      locate(controller, 2)
      await typeAt(view, 2, '方')
      respond(controller, sent, [FANGAN])
      const popup = document.querySelector<HTMLElement>(POPUP)!
      const head = view.state.selection.main.head
      const stubbed = view as unknown as {
        coordsAtPos: (pos: number) => { left: number; top: number; bottom: number } | null
      }
      stubbed.coordsAtPos = (pos: number) => pos === head
        ? null
        : { left: 400, top: 100, bottom: 118 }
      popup.getBoundingClientRect = () => new DOMRect(0, 0, 200, 100)
      window.dispatchEvent(new Event('resize'))
      expect(popup.style.left).toBe('300px') // 400 - 200/2
    } finally {
      controller.dispose()
    }
  })

  it('file 会话：底部键提示条三段（# / ^ / |）在条目主体外、容器末尾；条目收进列表滚动区', async () => {
    const { controller, sent, view } = setup('[[方案]]')
    try {
      locate(controller, 2)
      await typeAt(view, 2, '方')
      respond(controller, sent, [FANGAN])
      const popup = document.querySelector<HTMLElement>(POPUP)!
      const hints = popup.querySelector<HTMLElement>('.vsidian-wikilink-suggest-hints')
      expect(hints).not.toBeNull()
      expect(hints!.textContent).toContain(zhCn['wikilinkSuggest.hint.heading'])
      expect(hints!.textContent).toContain(zhCn['wikilinkSuggest.hint.block'])
      expect(hints!.textContent).toContain(zhCn['wikilinkSuggest.hint.alias'])
      // 结构：条目在列表滚动区内；提示条在容器直接末尾（与条目主体分离）
      const list = popup.querySelector<HTMLElement>('.vsidian-wikilink-suggest-list')
      expect(list).not.toBeNull()
      expect(list!.querySelector(ITEM)).not.toBeNull()
      expect(popup.lastElementChild).toBe(hints)
    } finally {
      controller.dispose()
    }
  })

  it('heading 会话：提示条仅 ^ 与 | 两段（# 已消费不再提示）；占位会话同口径', async () => {
    const { controller, sent, view } = setup('[[方案.md#]]')
    try {
      locate(controller, 8)
      await typeAt(view, 8, '预')
      respondHeading(controller, sent, [YUSUAN])
      const hints = document.querySelector<HTMLElement>('.vsidian-wikilink-suggest-hints')!
      expect(hints.textContent).toContain(zhCn['wikilinkSuggest.hint.block'])
      expect(hints.textContent).toContain(zhCn['wikilinkSuggest.hint.alias'])
      expect(hints.textContent).not.toContain(zhCn['wikilinkSuggest.hint.heading'])
    } finally {
      controller.dispose()
    }
  })

  it('block 会话：提示条仅 | 一段', async () => {
    const { controller, sent, view } = setup('[[../资料/方案.md#^]]')
    const respondBlockHere = (c: ReturnType<typeof setup>['controller'], s: WebviewToHost[]) => {
      const q = lastBlockQuery(s)
      if (!q) {
        throw new Error('缺少待应答的 wikilink.block.query')
      }
      c.handleHostMessage({
        kind: 'wikilink.block.query.result', sessionId: q.sessionId, docUri: q.docUri,
        reqId: q.reqId, generation: q.generation, status: 'ready', targetVersion: 3,
        items: [{ id: 'C:\\vault\\资料\\方案.md#^2', blockId: 'keep01', snippet: '预算编制说明', line: 2, lineCount: 1, alias: '方案' }],
      })
    }
    try {
      locate(controller, 15)
      await typeAt(view, 15, 'x')
      respondBlockHere(controller, sent)
      const hints = document.querySelector<HTMLElement>('.vsidian-wikilink-suggest-hints')!
      expect(hints.textContent).toContain(zhCn['wikilinkSuggest.hint.alias'])
      expect(hints.textContent).not.toContain(zhCn['wikilinkSuggest.hint.heading'])
      expect(hints.textContent).not.toContain(zhCn['wikilinkSuggest.hint.block'])
    } finally {
      controller.dispose()
    }
  })
})

// ---- 2026-10-14 修复：同文档锚点会话（省略文件名）——空目标按当前文档
// 枚举标题/块候选，确认不补默认别名（[[#标题]] / [[#^块ID]] 直接成立，
// 与 parseWikilinkInner 本文件锚点语义一致）----

describe('同文档锚点会话：当前文档候选与确认（2026-10-14 修复）', () => {
  it('[[#预 Enter：确认同文档标题，不补默认别名', async () => {
    const { controller, sent, view } = setup('[[#]]')
    try {
      locate(controller, 3) // # 后
      await typeAt(view, 3, '预')
      respondHeading(controller, sent, [
        { id: 't03.md#2', heading: '预算', level: 2, line: 2, duplicate: false, alias: '' },
      ])
      expect(popupState().activeIndex).toBe(0) // 非空查询高亮首项
      press(view, 'Enter')
      expect(view.state.doc.toString()).toBe('[[#预算]]')
      expect(view.state.selection.main.head).toBe('[[#预算'.length)
      expect(popupState().open).toBe(false)
    } finally {
      controller.dispose()
    }
  })

  it('[[#^i 空查询方向键选择后 Enter：确认已有 ID 块，不补默认别名', () => {
    const { controller, sent, view } = setup('[[#^id]]')
    try {
      locate(controller, 6) // 光标在 id 末尾，退格删除 d
      deleteAt(view, 5, 6)
      const q = lastBlockQuery(sent)
      expect(q).toBeDefined()
      expect(q!.target).toBe('')
      controller.handleHostMessage({
        kind: 'wikilink.block.query.result', sessionId: q!.sessionId, docUri: q!.docUri,
        reqId: q!.reqId, generation: q!.generation, status: 'ready', targetVersion: 2,
        items: [{ id: 't03.md#^3', blockId: 'keep01', snippet: '块首行', line: 3, lineCount: 1, alias: '' }],
      })
      expect(popupState().activeIndex).toBe(0) // 非空查询（i）高亮首项
      press(view, 'Enter')
      expect(view.state.doc.toString()).toBe('[[#^keep01]]')
      expect(view.state.selection.main.head).toBe('[[#^keep01'.length)
      expect(popupState().open).toBe(false)
    } finally {
      controller.dispose()
    }
  })

  it('invalidate 在空目标标题会话重查（正文/索引变更后候选刷新）', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    let fixture: ReturnType<typeof setup> | undefined
    try {
      fixture = setup('[[#]]')
      const { controller, sent, view } = fixture
      locate(controller, 3)
      await typeAt(view, 3, '预')
      const before = lastHeadingQuery(sent)
      expect(before).toBeDefined()
      controller.handleHostMessage({ kind: 'wikilink.invalidate' })
      vi.advanceTimersByTime(300)
      const after = lastHeadingQuery(sent)
      expect(after).toBeDefined()
      expect(after!.reqId).toBeGreaterThan(before!.reqId)
      expect(after!.target).toBe('')
    } finally {
      fixture?.controller.dispose()
      vi.useRealTimers()
    }
  })
})

describe('慢库自适应去抖（#385 10 万档调优）', () => {
  it('快库零去抖：回包即时的库上连续输入每键立即出站', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    let fixture: ReturnType<typeof setup> | undefined
    try {
      fixture = setup('[[方]]')
      const { controller, sent, view } = fixture
      locate(controller, 3)
      await typeAt(view, 3, '案')
      respond(controller, sent, [FANGAN])
      const before = queries(sent).length
      await typeAt(view, 4, '书') // cost=0（Date 固定）→ 零去抖
      expect(queries(sent).length).toBe(before + 1)
      expect(lastQuery(sent)?.query).toBe('方案书')
    } finally {
      fixture?.controller.dispose()
      vi.useRealTimers()
    }
  })
})

describe('慢库自适应去抖——fake timers 时序', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('慢库 trailing 合并：150ms 回包后连续两键只评最新词', async () => {
    const { controller, sent, view } = setup('[[方]]')
    try {
      locate(controller, 3)
      await typeAt(view, 3, '案')
      // 慢库：150ms 后回包（cost=150 → 去抖窗口 150）
      vi.advanceTimersByTime(150)
      respond(controller, sent, [FANGAN])
      const before = queries(sent).length
      await typeAt(view, 4, '书')
      expect(queries(sent).length, '首键进去抖窗口，不立即出站').toBe(before)
      vi.advanceTimersByTime(60) // 60ms < 150：第二键替换 pending 并重置窗口
      await typeAt(view, 5, '目')
      expect(queries(sent).length, '窗口内第二键仍不出站').toBe(before)
      vi.advanceTimersByTime(150)
      expect(queries(sent).length, '窗口到期只出站一次').toBe(before + 1)
      expect(lastQuery(sent)?.query, '只评最新词').toBe('方案书目')
    } finally {
      controller.dispose()
      vi.runOnlyPendingTimers()
    }
  })

  it('Esc 关闭后 pending 丢弃：窗口到期不再出站', async () => {
    const { controller, sent, view } = setup('[[方]]')
    try {
      locate(controller, 3)
      await typeAt(view, 3, '案')
      vi.advanceTimersByTime(150)
      respond(controller, sent, [FANGAN])
      const before = queries(sent).length
      await typeAt(view, 4, '书')
      press(view, 'Escape')
      vi.advanceTimersByTime(300)
      expect(queries(sent).length, '关闭后 pending 不再出站').toBe(before)
    } finally {
      controller.dispose()
      vi.runOnlyPendingTimers()
    }
  })

  it('窗口内重开（换代）后旧 pending 丢弃：新会话查询不受污染', async () => {
    const { controller, sent, view } = setup('[[方]]')
    try {
      locate(controller, 3)
      await typeAt(view, 3, '案')
      vi.advanceTimersByTime(150)
      respond(controller, sent, [FANGAN])
      const before = queries(sent).length
      await typeAt(view, 4, '书') // 进去抖窗口
      // 光标移出再回目标区重开（generation 递增）
      locate(controller, 6)
      locate(controller, 4)
      await typeAt(view, 4, '卷') // 新会话新查询（也进去抖窗口——cost 仍 150）
      vi.advanceTimersByTime(400)
      const qs = queries(sent).slice(before)
      expect(qs.every((q) => q.query !== '方案书'), '旧代次 pending 不出站').toBe(true)
      expect(lastQuery(sent)?.query).toBe('方案卷')
    } finally {
      controller.dispose()
      vi.runOnlyPendingTimers()
    }
  })
})
