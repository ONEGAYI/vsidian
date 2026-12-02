// T07（#356）可组合输入行为——webview 页面级 runtime 链执行契约测试。
// 事实源 src/webview/addonBehaviors.ts。
//
// 契约口径（票面 + 技术方案 §5.2 + ADR-0012 Q27/Q29）：
// - 链按有效序依次调用适用行为，后续行为读到的快照含前序修饰结果；
//   前序产生文本变化不终止链（默认可组合）。
// - 每次修饰按行为自己的原子声明提交（history 透传 applyEdits），提交
//   由平台完成（行为不能直接写文档）。
// - 独占组：同组件内同组按有效序首个适用者生效，其后的同组行为跳过
//   （不调回调）；跨组件同组名不互斥。
// - 单项关闭经 applyHostState 即时生效；注册/注销即时反映（不经 CM6
//   Compartment 装配）。
// - onChanged 观察与输入修饰分开注册：观察者收到事件但无注册行为时
//   不发生任何提交（不能把 onChanged 变成第二写入口）。
// - 回调异常不断链（记日志继续）；拒绝（stale-snapshot 等）不断链；
//   快照不可得（实例销毁）终止整链。
// - 执行中的行为链不重入；原子修饰在本地生效后不等回执，命中的 joinPrevious 保留确认顺序。
import { describe, expect, it, vi } from 'vitest'
import { AddonBehaviorRuntime } from '../../src/webview/addonBehaviors'
import type {
  AddonBehaviorRegistration,
  AddonInputContext,
} from '../../src/shared/addonBehaviors'
import type {
  AddonApplyEditsRequest, AddonApplyEditsResult, AddonSnapshotResult,
} from '../../src/shared/addonEditApi'

interface RuntimeHarness {
  runtime: AddonBehaviorRuntime
  snapshots: Array<{ text: string; revision: number }>
  submits: Array<{ addonId: string; opId: string; request: AddonApplyEditsRequest }>
  /** 推进文档状态（模拟前序修饰落地） */
  advanceTo: (text: string) => void
  setCursor: (head: number) => void
  /** 覆盖 docUriOf 端口返回（#407：模拟实例不在注册表） */
  setDocUri: (uri: string | undefined) => void
  rejectNext: (reason: 'stale-snapshot' | 'conflict' | 'suspended' | 'view-disposed' | 'read-only') => void
  logs: string[]
  /** T12 故障升级上报收件（reportFault 端口） */
  faults: Array<{ addonId: string; stage: string; detail: string }>
}

function createHarness(
  initialText = 'x', confirm: (result: AddonApplyEditsResult) => Promise<AddonApplyEditsResult> = async (result) => result,
): RuntimeHarness {
  const snapshots: Array<{ text: string; revision: number }> = []
  const submits: RuntimeHarness['submits'] = []
  const logs: string[] = []
  const faults: RuntimeHarness['faults'] = []
  let text = initialText
  let revision = 1
  let cursor: number | undefined
  let docUri: string | undefined = 'file:///vault/note.md'
  let nextRejection: AddonApplyEditsResult | null = null
  const opSeq: Record<string, number> = {}
  const harness: RuntimeHarness = {
    runtime: new AddonBehaviorRuntime({
      snapshotOf: (): AddonSnapshotResult => {
        const head = cursor ?? text.length
        const snapshot = { text, selections: [{ anchor: head, head }], version: 3, revision }
        snapshots.push(snapshot)
        return { ok: true, snapshot }
      },
      docUriOf: () => docUri,
      submitEdit: (addonId, opId, _instanceId, request) => {
        submits.push({ addonId, opId, request })
        if (nextRejection !== null) {
          const rejection = nextRejection
          nextRejection = null
          return { receipt: Promise.resolve(rejection), needsHistoryAck: false }
        }
        // 模拟提交落地：按第一笔变更重写文本并推进修订
        const first = request.changes[0]
        if (first) {
          text = text.slice(0, first.offset) + first.text + text.slice(first.offset + first.length)
          revision += 1
        }
        return {
          receipt: confirm({ ok: true, credential: { opId, version: 3 } }),
          needsHistoryAck: request.history === 'joinPrevious' && first !== undefined,
        }
      },
      log: (stage, addonId, detail) => logs.push(`${stage}:${addonId}:${detail}`),
      reportFault: (addonId, stage, detail) => {
        faults.push({ addonId, stage, detail })
        return true
      },
    }),
    snapshots, submits,
    advanceTo: (next) => {
      text = next
      revision += 1
    },
    setCursor: (head) => { cursor = head },
    setDocUri: (uri) => {
      docUri = uri
    },
    rejectNext: (reason) => {
      nextRejection = { ok: false, reason }
    },
    logs,
    faults,
  }
  // 预绑测试组件的 opId 分配器（装载器装载成功时注入；opId 体系同 T06）
  for (const addonId of ['pub.a', 'pub.b']) {
    opSeq[addonId] = 0
    harness.runtime.bindOpIdAllocator(addonId, () => `g1-op${++opSeq[addonId]!}`)
  }
  return harness
}

function registration(overrides: Partial<AddonBehaviorRegistration> & { id: string; name: string }): AddonBehaviorRegistration {
  return { onInput: () => null, ...overrides }
}

function plan(text: string, offset = 0, length = 0): { changes: Array<{ offset: number; length: number; text: string }> } {
  return { changes: [{ offset, length, text }] }
}

describe('T07 链执行：组合语义与前序结果', () => {
  it('两个行为共同运行：后续行为快照含前序修饰结果（读取前序结果）', async () => {
    const h = createHarness('word')
    const seenSnapshots: string[] = []
    h.runtime.register('pub.a', 1, registration({
      id: 'bracket', name: '括号',
      onInput: () => plan(')', 4),
    }))
    h.runtime.register('pub.b', 1, registration({
      id: 'space', name: '空格',
      onInput: (ctx: AddonInputContext) => {
        seenSnapshots.push(ctx.snapshot.text)
        return null
      },
    }))
    await h.runtime.driveInput('main', { userEvent: 'input.type', inputText: '(' })
    // 默认序 pub.a#bracket 先：b 读到的快照已含 a 的修饰（word)）
    expect(seenSnapshots).toEqual(['word)'])
    expect(h.submits.map((s) => s.addonId)).toEqual(['pub.a'])
    // 文本变化不终止链：b 的回调仍被调用
  })

  it('每次修饰按自己的原子声明提交（history 透传）', async () => {
    const h = createHarness('word')
    h.runtime.register('pub.a', 1, registration({ id: 'a1', name: 'A1', history: 'joinPrevious', onInput: () => plan('x') }))
    h.runtime.register('pub.a', 1, registration({ id: 'a2', name: 'A2', onInput: () => plan('y') }))
    await h.runtime.driveInput('main', { userEvent: 'input.type', inputText: 'k' })
    expect(h.submits.map((s) => s.request.history)).toEqual(['joinPrevious', undefined])
  })

  it('提交端口收到快照修订标记与行为计划的变更', async () => {
    const h = createHarness('ab')
    h.runtime.register('pub.a', 1, registration({
      id: 'tidy', name: '整理',
      onInput: () => ({ changes: [{ offset: 1, length: 1, text: 'X' }], selection: { anchor: 2, head: 2 } }),
    }))
    await h.runtime.driveInput('main', { userEvent: 'input.type', inputText: 'c' })
    expect(h.submits[0]!.request.revision).toBe(1)
    expect(h.submits[0]!.request.changes).toEqual([{ offset: 1, length: 1, text: 'X' }])
    expect(h.submits[0]!.request.selection).toEqual({ anchor: 2, head: 2 })
    expect(h.submits[0]!.opId).toMatch(/^g1-op1$/)
  })

  it('提交拒绝（stale-snapshot）不断链，后续行为继续', async () => {
    const h = createHarness('word')
    h.rejectNext('stale-snapshot')
    h.runtime.register('pub.a', 1, registration({ id: 'a1', name: 'A1', onInput: () => plan('1') }))
    h.runtime.register('pub.a', 1, registration({ id: 'a2', name: 'A2', onInput: () => plan('2') }))
    await h.runtime.driveInput('main', { userEvent: 'input.type', inputText: 'k' })
    expect(h.submits.length).toBe(2)
    expect(h.runtime.stats().counters.submitsRejected).toBe(1)
  })

  it('回调异常不断链（记日志），异常行为之后的仍执行', async () => {
    const h = createHarness('word')
    h.runtime.register('pub.a', 1, registration({
      id: 'boom', name: '炸',
      onInput: () => { throw new Error('behavior crashed') },
    }))
    h.runtime.register('pub.a', 1, registration({ id: 'ok', name: '好', onInput: () => plan('!') }))
    await h.runtime.driveInput('main', { userEvent: 'input.type', inputText: 'k' })
    expect(h.submits.length).toBe(1)
    expect(h.runtime.stats().counters.callbackErrors).toBe(1)
    expect(h.logs.some((entry) => entry.startsWith('behavior-callback-error'))).toBe(true)
  })

  it('快照不可得（实例销毁）终止整链', async () => {
    let broken = false
    let applyCalls = 0
    const runtime = new AddonBehaviorRuntime({
      snapshotOf: () => (broken ? { ok: false, reason: 'view-disposed' } : {
        ok: true, snapshot: { text: 'word', selections: [], version: 1, revision: 1 },
      }),
      docUriOf: () => 'file:///vault/note.md',
      submitEdit: (_a, opId) => {
        applyCalls++
        return { receipt: Promise.resolve({ ok: true, credential: { opId, version: 1 } }), needsHistoryAck: true }
      },
      log: () => {},
    })
    runtime.bindOpIdAllocator('pub.a', () => 'g1-op1')
    runtime.register('pub.a', 1, registration({ id: 'a1', name: 'A1', history: 'joinPrevious', onInput: () => plan('1') }))
    runtime.register('pub.a', 1, registration({ id: 'a2', name: 'A2', onInput: () => plan('2') }))
    const driven = runtime.driveInput('main', { userEvent: 'input.type', inputText: 'k' })
    broken = true
    await driven
    // 首行为等合并撤销回执时视图销毁，第二行为不能读取快照或提交。
    expect(applyCalls).toBe(1)
  })

  it('同步评估期间不重入', async () => {
    const h = createHarness('word')
    h.runtime.register('pub.a', 1, registration({
      id: 'mark', name: '标记', onInput: ({ inputText }) => {
        if (inputText === 'k') void h.runtime.driveInput('main', { userEvent: 'input.type', inputText: 'j' })
        return plan('?')
      },
    }))
    await h.runtime.driveInput('main', { userEvent: 'input.type', inputText: 'k' })
    expect(h.runtime.stats().counters.drivesSkippedWhileRunning).toBe(1)
    expect(h.submits).toHaveLength(1)
  })

  it.each([
    { name: '仅同组', otherHistory: undefined, userEvent: 'input.type' },
    { name: '后置不匹配的独立原子行为', otherHistory: 'atomic', userEvent: 'input.type' },
    { name: '后置不匹配的合并行为（IME 定稿）', otherHistory: 'joinPrevious', userEvent: 'input.type.compose' },
  ] as const)('$name：上一笔修饰已生效时，下一次输入不等待写回', async ({ otherHistory, userEvent }) => {
    let text = '··'
    let revision = 1
    let head = 2
    const acknowledgements: Array<() => void> = []
    const runtime = new AddonBehaviorRuntime({
      docUriOf: () => 'file:///vault/note.md',
      snapshotOf: () => ({ ok: true, snapshot: { text, selections: [{ anchor: head, head }], version: 1, revision } }),
      submitEdit: (_addonId, opId, _instanceId, request) => {
        expect(request.revision).toBe(revision)
        const change = request.changes[0]!
        text = text.slice(0, change.offset) + change.text + text.slice(change.offset + change.length)
        revision++
        if (request.selection && !Array.isArray(request.selection)) head = request.selection.head
        // 生产端口先同步派发本地事务，Promise 等的是这笔修饰的宿主回执。
        const receipt = new Promise<AddonApplyEditsResult>((resolve) => {
          acknowledgements.push(() => resolve({ ok: true, credential: { opId, version: 2 } }))
        })
        return { receipt, needsHistoryAck: request.history === 'joinPrevious' }
      },
      log: () => {},
    })
    let opSeq = 0
    let fallbackCalls = 0
    const otherInputs: string[] = []
    runtime.bindOpIdAllocator('pub.a', () => `g1-op${++opSeq}`)
    runtime.register('pub.a', 1, registration({
      id: 'convert', name: '转换', exclusiveGroup: 'rules',
      onInput: ({ inputText, snapshot }) => {
        if (inputText !== '·') return null
        if (snapshot.text === '··') return { ...plan('``', 0, 2), selection: { anchor: 1, head: 1 } }
        if (snapshot.text === '`·`') return { ...plan('```\n```', 0, 3), selection: { anchor: 3, head: 3 } }
        return null
      },
    }))
    runtime.register('pub.a', 1, registration({
      id: 'fallback', name: '后备规则', exclusiveGroup: 'rules',
      onInput: () => { fallbackCalls++; return null },
    }))
    if (otherHistory !== undefined) {
      runtime.register('pub.b', 1, registration({
        id: 'fill-after-caret', name: '脱字符后填充', history: otherHistory,
        onInput: ({ inputText }) => { otherInputs.push(inputText); return inputText === '^' ? plan('-') : null },
      }))
    }

    const inline = runtime.driveInput('main', { userEvent: 'input.type', inputText: '·' })
    expect(text).toBe('``')
    text = text.slice(0, head) + '·' + text.slice(head)
    revision++
    head++
    const block = runtime.driveInput('main', { userEvent, inputText: '·' })
    try {
      expect(text).toBe('```\n```')
      expect(head).toBe(3)
      expect(fallbackCalls).toBe(0)
      expect(otherInputs).toEqual(otherHistory === undefined ? [] : ['·', '·'])
      expect(runtime.stats().counters.drivesSkippedWhileRunning).toBe(0)
    } finally {
      for (const ack of acknowledgements) ack()
      await Promise.all([inline, block])
    }
  })

  it.each(['同组件', '跨组件'] as const)('同一次输入有原子前项时，%s的实际并组不挡下一键', async (scope) => {
    const receipts: Array<() => void> = []
    const h = createHarness('# title\n··', (result) => new Promise((resolve) => { receipts.push(() => resolve(result)) }))
    h.runtime.register('pub.a', 1, registration({
      id: 'convert', name: '转换',
      onInput: ({ inputText, snapshot }) => {
        if (inputText !== '·') return null
        if (snapshot.text === '# title\n··') return plan('``', 8, 2)
        if (snapshot.text === '# title!\n`·`') return plan('```\n```', 9, 3)
        return null
      },
    }))
    h.runtime.register(scope === '同组件' ? 'pub.a' : 'pub.b', 1, registration({
      id: 'title', name: '并组修改上一行', history: 'joinPrevious',
      onInput: ({ snapshot }) => snapshot.text === '# title\n``' ? plan('!', 7) : null,
    }))
    const inline = h.runtime.driveInput('main', { userEvent: 'input.type', inputText: '·' })
    const titleWasUpdated = h.submits.length === 2
    h.advanceTo(titleWasUpdated ? '# title!\n`·`' : '# title\n`·`')
    const block = h.runtime.driveInput('main', { userEvent: 'input.type.compose', inputText: '·' })
    try {
      expect(h.submits.map((s) => s.request.changes[0]!.text)).toEqual(['``', '!', '```\n```'])
      expect(h.submits[1]!.request.history).toBe('joinPrevious')
      expect(h.runtime.stats().counters.drivesSkippedWhileRunning).toBe(0)
    } finally {
      for (const ack of receipts) ack()
      await Promise.all([inline, block])
    }
  })

  it('无本次原子文本前项的 joinPrevious，确认前不运行后续行为', async () => {
    const receipts: Array<() => void> = []
    const h = createHarness('word', (result) => new Promise((resolve) => { receipts.push(() => resolve(result)) }))
    const after: string[] = []
    h.runtime.register('pub.a', 1, registration({ id: 'cursor', name: '只改选区', onInput: () => ({ changes: [] }) }))
    h.runtime.register('pub.a', 1, registration({
      id: 'join', name: '并组', history: 'joinPrevious', onInput: () => plan(' ', 4),
    }))
    h.runtime.register('pub.a', 1, registration({
      id: 'read', name: '后继', onInput: ({ snapshot }) => { after.push(snapshot.text); return null },
    }))
    const running = h.runtime.driveInput('main', { userEvent: 'input.type', inputText: '^' })
    expect(h.submits).toHaveLength(1)
    expect(after).toEqual([])
    receipts[0]!()
    await vi.waitFor(() => expect(h.submits).toHaveLength(2))
    expect(after).toEqual([])
    receipts[1]!()
    await running
    expect(after).toEqual(['word '])
  })

  it.each([
    ['移动光标', (h: RuntimeHarness) => h.setCursor(0)],
    ['文档变化', (h: RuntimeHarness) => h.advanceTo('word-new')],
    ['停用行为', (h: RuntimeHarness) => h.runtime.applyHostState({ version: 1, order: [], disabled: ['pub.a#join'] })],
  ] as const)('等待并组期间%s，不提交已经失效的计划', async (_name, invalidate) => {
    let confirmFirst!: () => void
    const h = createHarness('word', (result) => h.submits.length === 1
      ? new Promise((resolve) => { confirmFirst = () => resolve(result) })
      : Promise.resolve(result))
    h.runtime.register('pub.a', 1, registration({ id: 'cursor', name: '只改选区', onInput: () => ({ changes: [] }) }))
    const join = vi.fn(() => plan(' ', 4))
    h.runtime.register('pub.a', 1, registration({ id: 'join', name: '已评估的并组', history: 'joinPrevious', onInput: join }))

    const running = h.runtime.driveInput('main', { userEvent: 'input.type', inputText: '^' })
    expect(join).toHaveBeenCalledTimes(1)
    invalidate(h)
    confirmFirst()
    await running
    expect(h.submits).toHaveLength(1)
  })
})

describe('T07 独占组', () => {
  it('同组按有效序首个适用者生效，其后同组行为不调回调', async () => {
    const h = createHarness('word')
    const called: string[] = []
    h.runtime.register('pub.a', 1, registration({
      id: 'b-first', name: '先', exclusiveGroup: 'fill',
      onInput: () => { called.push('b-first'); return plan('1') },
    }))
    h.runtime.register('pub.a', 1, registration({
      id: 'b-second', name: '后', exclusiveGroup: 'fill',
      onInput: () => { called.push('b-second'); return plan('2') },
    }))
    h.runtime.register('pub.a', 1, registration({
      id: 'free', name: '无组',
      onInput: () => { called.push('free'); return plan('3') },
    }))
    await h.runtime.driveInput('main', { userEvent: 'input.type', inputText: 'k' })
    // 组内只有首个适用者生效；组外行为不受影响（不恢复先接管者生效）
    expect(called).toEqual(['b-first', 'free'])
    expect(h.submits.map((s) => s.addonId)).toEqual(['pub.a', 'pub.a'])
  })

  it('首个适用者返回不处理时，同组后续行为接管', async () => {
    const h = createHarness('word')
    h.runtime.register('pub.a', 1, registration({
      id: 'pass', name: '让', exclusiveGroup: 'fill', onInput: () => null,
    }))
    h.runtime.register('pub.a', 1, registration({
      id: 'take', name: '接', exclusiveGroup: 'fill', onInput: () => plan('2'),
    }))
    await h.runtime.driveInput('main', { userEvent: 'input.type', inputText: 'k' })
    expect(h.submits.length).toBe(1)
    expect(h.submits[0]!.request.changes[0]!.text).toBe('2')
  })

  it('跨组件同组名不互斥', async () => {
    const h = createHarness('word')
    h.runtime.register('pub.a', 1, registration({ id: 'x', name: 'X', exclusiveGroup: 'fill', onInput: () => plan('1') }))
    h.runtime.register('pub.b', 1, registration({ id: 'y', name: 'Y', exclusiveGroup: 'fill', onInput: () => plan('2') }))
    await h.runtime.driveInput('main', { userEvent: 'input.type', inputText: 'k' })
    expect(h.submits.length).toBe(2)
  })
})

describe('T07 注册/注销与逐项开关', () => {
  it('重复局部 ID 拒绝；名称缺失拒绝（invalid-registration）；说明缺失允许', () => {
    const h = createHarness()
    expect(h.runtime.register('pub.a', 1, registration({ id: 'x', name: 'X' }))).toEqual({ ok: true, key: 'pub.a#x' })
    expect(h.runtime.register('pub.a', 1, registration({ id: 'x', name: 'X' }))).toEqual({ ok: false, reason: 'duplicate-id' })
    expect(h.runtime.register('pub.a', 1, registration({ id: 'y', name: '' }))).toEqual({ ok: false, reason: 'invalid-registration' })
    expect(h.runtime.register('pub.a', 1, { id: 'z', onInput: () => null } as never)).toEqual({ ok: false, reason: 'invalid-registration' })
  })

  it('注销组件清掉其全部行为；重装载（新代次）重新注册可用', async () => {
    const h = createHarness('word')
    h.runtime.register('pub.a', 1, registration({ id: 'x', name: 'X', onInput: () => plan('1') }))
    h.runtime.unregisterAddon('pub.a')
    await h.runtime.driveInput('main', { userEvent: 'input.type', inputText: 'k' })
    expect(h.submits.length).toBe(0)
    // 重装载：装载器再次绑定该组件的 opId 分配器后行为重新可用
    h.runtime.bindOpIdAllocator('pub.a', () => 'g2-op1')
    h.runtime.register('pub.a', 2, registration({ id: 'x', name: 'X', onInput: () => plan('1') }))
    await h.runtime.driveInput('main', { userEvent: 'input.type', inputText: 'k' })
    expect(h.submits.length).toBe(1)
    expect(h.submits[0]!.opId).toBe('g2-op1')
  })

  it('applyHostState 单项关闭即时生效：关闭项不再被调用，重开恢复', async () => {
    const h = createHarness('word')
    const called: string[] = []
    h.runtime.register('pub.a', 1, registration({ id: 'a1', name: 'A1', onInput: () => { called.push('a1'); return null } }))
    h.runtime.register('pub.a', 1, registration({ id: 'a2', name: 'A2', onInput: () => { called.push('a2'); return null } }))
    h.runtime.applyHostState({ version: 1, order: [], disabled: ['pub.a#a1'] })
    await h.runtime.driveInput('main', { userEvent: 'input.type', inputText: 'k' })
    expect(called).toEqual(['a2'])
    h.runtime.applyHostState({ version: 1, order: ['pub.a#a2', 'pub.a#a1'], disabled: [] })
    await h.runtime.driveInput('main', { userEvent: 'input.type', inputText: 'k' })
    expect(called).toEqual(['a2', 'a2', 'a1'])
  })

  it('用户覆盖顺序改变行为执行次序（调序即时生效）', async () => {
    const h = createHarness('word')
    const called: string[] = []
    h.runtime.register('pub.a', 1, registration({ id: 'a1', name: 'A1', onInput: () => { called.push('a1'); return null } }))
    h.runtime.register('pub.a', 1, registration({ id: 'a2', name: 'A2', onInput: () => { called.push('a2'); return null } }))
    h.runtime.applyHostState({ version: 1, order: ['pub.a#a2', 'pub.a#a1'], disabled: [] })
    await h.runtime.driveInput('main', { userEvent: 'input.type', inputText: 'k' })
    expect(called).toEqual(['a2', 'a1'])
  })
})

describe('T07 通知分离', () => {
  it('onChanged 观察者收到输入事件（含快照），但无注册行为时不发生提交', async () => {
    const h = createHarness('word')
    const events: Array<{ userEvent: string; inputText: string; snapshotText: string }> = []
    h.runtime.onChanged((event) => {
      events.push({ userEvent: event.userEvent, inputText: event.inputText, snapshotText: event.snapshot.text })
    })
    await h.runtime.driveInput('main', { userEvent: 'input.type', inputText: '(' })
    expect(events).toEqual([{ userEvent: 'input.type', inputText: '(', snapshotText: 'word' }])
    expect(h.submits.length).toBe(0)
  })

  it('#407 行为上下文与观察事件携带 docUri（目标文档 URI，与 views 句柄同源）', async () => {
    const h = createHarness('word')
    const seen: Array<string | undefined> = []
    h.runtime.register('pub.a', 1, registration({
      id: 'doc-watch', name: '文档感知',
      onInput: (ctx) => {
        seen.push(ctx.docUri)
        return null
      },
    }))
    const observed: Array<string | undefined> = []
    h.runtime.onChanged((event) => {
      observed.push(event.docUri)
    })
    await h.runtime.driveInput('main', { userEvent: 'input.type', inputText: 'k' })
    expect(seen).toEqual(['file:///vault/note.md'])
    expect(observed).toEqual(['file:///vault/note.md'])
  })

  it('#407 docUri 不可得（实例不在注册表）时不驱动：零观察事件、零回调', async () => {
    const h = createHarness('word')
    h.setDocUri(undefined)
    let called = 0
    h.runtime.register('pub.a', 1, registration({ id: 'x', name: 'X', onInput: () => { called++; return null } }))
    const observed: number[] = []
    h.runtime.onChanged(() => observed.push(1))
    await h.runtime.driveInput('main', { userEvent: 'input.type', inputText: 'k' })
    expect(called).toBe(0)
    expect(observed).toEqual([])
  })

  it('观察者异常不影响链执行', async () => {
    const h = createHarness('word')
    h.runtime.onChanged(() => { throw new Error('observer crashed') })
    h.runtime.register('pub.a', 1, registration({ id: 'x', name: 'X', onInput: () => plan('1') }))
    await h.runtime.driveInput('main', { userEvent: 'input.type', inputText: 'k' })
    expect(h.submits.length).toBe(1)
    expect(h.runtime.stats().counters.observerErrors).toBe(1)
  })
})

describe('T07 观测面', () => {
  it('stats 呈现注册清单（元数据无回调）、链执行轨迹与驱动计数', async () => {
    const h = createHarness('word')
    h.runtime.register('pub.a', 1, registration({
      id: 'bracket', name: '括号', description: '补全', exclusiveGroup: 'fill', history: 'joinPrevious',
      onInput: () => plan(')'),
    }))
    const stats0 = h.runtime.stats()
    expect(stats0.registrations).toEqual([{
      addonId: 'pub.a', id: 'bracket', name: '括号', description: '补全',
      exclusiveGroup: 'fill', history: 'joinPrevious',
    }])
    await h.runtime.driveInput('main', { userEvent: 'input.type', inputText: '(' })
    const stats1 = h.runtime.stats()
    expect(stats1.counters.drives).toBe(1)
    expect(stats1.trace).toEqual([
      { behaviorKey: 'pub.a#bracket', opId: 'g1-op1', outcome: 'ok' },
    ])
  })
})

describe('T08 注册表全量对账上报', () => {
  function reportHarness() {
    const reports: Array<{ addonId: string; generation: number; behaviors: unknown[] }> = []
    const runtime = new AddonBehaviorRuntime({
      snapshotOf: (): AddonSnapshotResult => ({ ok: false, reason: 'view-disposed' }),
      submitEdit: () => ({ receipt: Promise.resolve({ ok: false, reason: 'read-only' }), needsHistoryAck: false }),
      log: () => {},
      report: (payload) => reports.push({ ...payload, behaviors: [...payload.behaviors] }),
      docUriOf: () => 'file:///vault/note.md',
    })
    return { runtime, reports }
  }

  it('注册成功后上报该组件当前全表（含名称等元数据，无回调）', () => {
    const { runtime, reports } = reportHarness()
    runtime.register('pub.a', 3, registration({ id: 'dash', name: '破折填充', description: '输入 - 补全', examples: ['- |'] }))
    expect(reports).toHaveLength(1)
    expect(reports[0]!.addonId).toBe('pub.a')
    expect(reports[0]!.generation).toBe(3)
    expect(reports[0]!.behaviors).toEqual([
      expect.objectContaining({ addonId: 'pub.a', id: 'dash', name: '破折填充', description: '输入 - 补全', examples: ['- |'] }),
    ])
    // 同组件第二条注册：全表重报（两条在场）
    runtime.register('pub.a', 3, registration({ id: 'space', name: '空格整理' }))
    expect(reports).toHaveLength(2)
    expect(reports[1]!.behaviors).toHaveLength(2)
  })

  it('拒绝面不上报（invalid-registration / duplicate-id 维持原表）', () => {
    const { runtime, reports } = reportHarness()
    runtime.register('pub.a', 1, registration({ id: 'ok', name: 'A' }))
    expect(reports).toHaveLength(1)
    expect(runtime.register('pub.a', 1, registration({ id: 'ok', name: '同名' }))).toEqual({ ok: false, reason: 'duplicate-id' })
    expect(runtime.register('pub.a', 1, { id: 'no-callback' } as never)).toEqual({ ok: false, reason: 'invalid-registration' })
    expect(reports).toHaveLength(1)
  })

  it('注销组件上报空表（全撤信号；代次回 0——空表不携带有效代次）', () => {
    const { runtime, reports } = reportHarness()
    runtime.register('pub.a', 2, registration({ id: 'x', name: 'X' }))
    runtime.unregisterAddon('pub.a')
    expect(reports).toHaveLength(2)
    expect(reports[1]!.addonId).toBe('pub.a')
    expect(reports[1]!.generation).toBe(0)
    expect(reports[1]!.behaviors).toEqual([])
    // 无在册行为时再次注销不重报
    runtime.unregisterAddon('pub.a')
    expect(reports).toHaveLength(2)
  })

  it('未注入 report 口（可选）时静默不报——旧装配不受影响', () => {
    const runtime = new AddonBehaviorRuntime({
      snapshotOf: (): AddonSnapshotResult => ({ ok: false, reason: 'view-disposed' }),
      submitEdit: () => ({ receipt: Promise.resolve({ ok: false, reason: 'read-only' }), needsHistoryAck: false }),
      log: () => {},
      docUriOf: () => 'file:///vault/note.md',
    })
    expect(runtime.register('pub.a', 1, registration({ id: 'x', name: 'X' }))).toEqual({ ok: true, key: 'pub.a#x' })
    runtime.unregisterAddon('pub.a')
  })
})

describe('T12 行为回调异常升级为全组件故障', () => {
  it('onInput 抛出未捕获异常 → 归因上报（组件/行为/原因）且链继续（其他组件不受牵连）', async () => {
    const h = createHarness('word')
    h.runtime.register('pub.a', 1, registration({
      id: 'boom', name: '故障行为',
      onInput: () => {
        throw new Error('behavior boom')
      },
    }))
    h.runtime.register('pub.b', 1, registration({ id: 'ok', name: '正常', onInput: () => plan('B') }))
    await h.runtime.driveInput('main', { userEvent: 'input.type', inputText: 'k' })
    // 升级上报：组件 ID + 阶段 + 行为 ID + 原因（宿主据此全组件暂停）
    expect(h.faults).toEqual([
      { addonId: 'pub.a', stage: 'behavior-onInput', detail: 'boom: Error: behavior boom' },
    ])
    // 留痕日志仍在（诊断通道不因升级而丢）
    expect(h.logs.some((entry) => entry.startsWith('behavior-callback-error:pub.a:'))).toBe(true)
    // 链继续：其他组件行为照常修饰（验收「其他组件和内置功能仍可用」）
    expect(h.submits.map((s) => s.addonId)).toEqual(['pub.b'])
  })

  it('观察者（onChanged）异常只计数留痕不升级——通知面不是故障暂停的触发面', async () => {
    const h = createHarness('word')
    h.runtime.onChanged(() => {
      throw new Error('observer boom')
    })
    await h.runtime.driveInput('main', { userEvent: 'input.type', inputText: 'k' })
    expect(h.faults).toEqual([])
    expect(h.runtime.stats().counters.observerErrors).toBe(1)
  })

  it('未注入 reportFault 口（可选）时异常仅留痕不升级——旧装配不受影响', async () => {
    const runtime = new AddonBehaviorRuntime({
      snapshotOf: (): AddonSnapshotResult => ({ ok: false, reason: 'view-disposed' }),
      submitEdit: () => ({ receipt: Promise.resolve({ ok: false, reason: 'read-only' }), needsHistoryAck: false }),
      log: () => {},
      docUriOf: () => 'file:///vault/note.md',
    })
    runtime.register('pub.a', 1, registration({
      id: 'boom', name: '故障',
      onInput: () => {
        throw new Error('silent')
      },
    }))
    await expect(runtime.driveInput('main', { userEvent: 'input.type', inputText: 'k' })).resolves.toBeUndefined()
  })
})
