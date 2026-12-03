// 块 ID 撤回协调器注入桩单测（#380 T05 分层——本文件新增于 code-review
// 修复批次，覆盖 F1/F2/F7/F13 四项发现的回归钉）：
// - F1：per-origin 串行队列——异步入口（onHistoryApplied/cancelAccept/
//   disposeOrigin）与 registerPending 的 records 读写互斥，交错 undo/redo
//   不以陈旧快照覆盖写（丢记录/复活/双 withdraw）；
// - F2：withdraw 双守卫 TOCTOU——hasOtherReferences 读盘 await 窗口内目标
//   变更时，deleteRange 执行前以活文档复核，不按陈旧 offset 删错正文；
// - F7：disposeOrigin 对 unconfirmed 记录先核对来源权威文本——linked 已落
//   权威文本（回包晚于 dispose）的按 origin-closed 保留标记，结构上确无
//   块引用（parseWikilinkInner 全等）才收尾撤回；
// - F13：disposeAll 跨多来源全量收尾。
// 桩与被测协调器同构（openTarget 每次调用返回当时目标状态——活文档模拟；
// hasOtherReferences 首调支持受控挂起与副作用注入，模拟读盘窗口行为）。
import { describe, expect, it, vi } from 'vitest'
import {
  WikilinkBlockIdCoordinator,
  type BlockIdCoordinatorPorts,
  type BlockIdTargetPort,
} from '../../src/host/wikilinkBlockIdCoordinator'

interface StubTarget {
  text: string
  version: number
}

/** 手动放行闸门 */
function makeGate(): { promise: Promise<void>; resolve(): void } {
  let resolve!: () => void
  const promise = new Promise<void>((r) => {
    resolve = r
  })
  return { promise, resolve }
}

/** 宏任务推进（微任务链全跑完：openTarget/hasOtherReferences 等桩内 await） */
const flush = async (): Promise<void> => {
  await new Promise((r) => setTimeout(r, 0))
}

const ORIGIN = 'file:///src/a.md'
const TARGET = 'D:\\vault\\b.md'
const TARGET2 = 'D:\\vault\\c.md'
const MARKER_ABC = '\n\n^abc123'
const MARKER_DEF = '\n\n^def456'

function makeHarness(extraPorts: Partial<BlockIdCoordinatorPorts> = {}) {
  const targets = new Map<string, StubTarget>()
  let originText: string | null = null
  const log: string[] = []
  const kept: Array<{ reason: string; id: string }> = []
  const deleteCalls: Array<{ fsPath: string; offset: number; length: number }> = []
  const insertCalls: Array<{ fsPath: string; offset: number; text: string }> = []
  let otherReferenceChecks = 0
  let stallGate: Promise<void> | null = null
  let onFirstOtherReferencesCheck: () => void = () => {}
  const ports: BlockIdCoordinatorPorts = {
    getOriginText: () => originText,
    openTarget: async (fsPath): Promise<BlockIdTargetPort | null> => {
      const t = targets.get(fsPath)
      if (!t) {
        return null
      }
      log.push(`open:${fsPath.split('\\').pop()}:${t.version}`)
      return {
        get text() { return t.text },
        get version() { return t.version },
        crlf: false,
        insertAt: async (offset, text) => {
          insertCalls.push({ fsPath, offset, text })
          t.text = t.text.slice(0, offset) + text + t.text.slice(offset)
          t.version += 1
          return true
        },
        deleteRange: async (offset, length) => {
          deleteCalls.push({ fsPath, offset, length })
          t.text = t.text.slice(0, offset) + t.text.slice(offset + length)
          t.version += 1
          return true
        },
      }
    },
    hasOtherReferences: async () => {
      otherReferenceChecks += 1
      if (otherReferenceChecks === 1) {
        onFirstOtherReferencesCheck()
        if (stallGate !== null) {
          await stallGate
        }
      }
      return false
    },
    notifyKept: (reason, id) => {
      kept.push({ reason, id })
    },
    notifyRebuildFailed: () => {},
    ...extraPorts,
  }
  return {
    coordinator: new WikilinkBlockIdCoordinator(ports),
    targets,
    log,
    kept,
    deleteCalls,
    insertCalls,
    setOriginText: (text: string | null): void => {
      originText = text
    },
    /** 首次 hasOtherReferences 读盘挂起（F1 交错窗口） */
    stallFirstOtherReferencesCheck: (gate: Promise<void>): void => {
      stallGate = gate
    },
    /** 首次 hasOtherReferences 读盘副作用（F2 窗口内目标变更） */
    onFirstOtherReferencesCheck: (fn: () => void): void => {
      onFirstOtherReferencesCheck = fn
    },
  }
}

/** 登记一条 pending 并等入队写落定 */
function register(
  h: ReturnType<typeof makeHarness>,
  input: {
    reqId: number
    id: string
    offset: number
    versionAfterInsert: number
    targetFsPath?: string
    originDocUri?: string
    markerLf?: string
    requestOwner?: symbol | string
  },
): Promise<void> {
  return h.coordinator.registerPending({
    reqId: input.reqId,
    requestOwner: input.requestOwner,
    originDocUri: input.originDocUri ?? ORIGIN,
    targetFsPath: input.targetFsPath ?? TARGET,
    id: input.id,
    markerLf: input.markerLf ?? `\n\n^${input.id}`,
    offset: input.offset,
    versionAfterInsert: input.versionAfterInsert,
    blockFirstLine: 1,
    targetCrlf: false,
  })
}

describe('页面与端口退役', () => {
  it('R3-4：同来源退役、登记、确认排同一队列，即使确认紧跟登记入队也不丢', async () => {
    const h = makeHarness()
    const a = Symbol('A')
    const b = Symbol('B')
    const gate = makeGate()
    h.targets.set(TARGET, { text: `A${MARKER_ABC}`, version: 2 })
    h.targets.set(TARGET2, { text: `B${MARKER_DEF}`, version: 2 })
    await register(h, { reqId: 1, id: 'abc123', offset: 1, versionAfterInsert: 2, requestOwner: a })
    h.stallFirstOtherReferencesCheck(gate.promise)
    const retired = h.coordinator.retireOwner(ORIGIN, a)
    await flush()
    expect(h.log).toContain('open:b.md:2')
    const registered = h.coordinator.registerPending({
      reqId: 1, requestOwner: b, originDocUri: ORIGIN, targetFsPath: TARGET2,
      id: 'def456', markerLf: MARKER_DEF, offset: 1, versionAfterInsert: 2, blockFirstLine: 1, targetCrlf: false,
    })
    const confirmed = h.coordinator.confirmLinked(ORIGIN, 1, b)
    gate.resolve()
    await Promise.all([retired, registered, confirmed])
    h.setOriginText('[[c#^def456]]')
    h.coordinator.observeOriginText(ORIGIN)
    h.setOriginText('')
    await h.coordinator.onHistoryApplied(ORIGIN, 'undo')
    expect(h.targets.get(TARGET)?.text).toBe('A')
    expect(h.targets.get(TARGET2)?.text).toBe('B') // 仅 confirmed 才参与来源撤销
  })

  it('R3-5：最后一次读目标之后等待来源队列，队列内刚落定的链接阻止撤回', async () => {
    const edits = makeGate()
    let settling = false
    const h = makeHarness({ runWithOriginEditOrder: async (_uri, fn) => {
      settling = true
      await edits.promise
      return fn()
    } })
    const owner = Symbol('A')
    h.targets.set(TARGET, { text: `A${MARKER_ABC}`, version: 2 })
    await register(h, { reqId: 1, id: 'abc123', offset: 1, versionAfterInsert: 2, requestOwner: owner })
    h.setOriginText('')
    const retired = h.coordinator.retireOwner(ORIGIN, owner)
    try {
      await flush()
      expect(h.log).toEqual(['open:b.md:2', 'open:b.md:2'])
      expect(settling).toBe(true)
      expect(h.deleteCalls).toEqual([])
      h.setOriginText('[[b#^abc123]]') // B 的同文档编辑刚应用到权威文本
    } finally { edits.resolve() }
    await retired
    expect(h.targets.get(TARGET)?.text).toBe(`A${MARKER_ABC}`)
    h.setOriginText('')
    await h.coordinator.onHistoryApplied(ORIGIN, 'undo')
    expect(h.targets.get(TARGET)?.text).toBe('A')
  })

  it('R5-S1：等待来源队列期间索引出现他源反链，退役保留目标块 ID', async () => {
    const q1 = makeGate()
    const waitingForQ1 = makeGate()
    let indexedLinkFromC = ''
    const hasOtherReferences = vi.fn(async () => indexedLinkFromC === '[[B#^abc123]]')
    const h = makeHarness({
      hasOtherReferences,
      runWithOriginEditOrder: async (_uri, fn) => {
        waitingForQ1.resolve()
        await q1.promise
        return fn()
      },
    })
    const owner = Symbol('A')
    const target = { text: `Target${MARKER_ABC}`, version: 2 }
    h.targets.set(TARGET, target)
    h.setOriginText('')
    await register(h, { reqId: 1, id: 'abc123', offset: 6, versionAfterInsert: 2, requestOwner: owner })
    const retired = h.coordinator.retireOwner(ORIGIN, owner)
    try {
      await waitingForQ1.promise
      expect(hasOtherReferences.mock.calls).toEqual([[TARGET, 'abc123', ORIGIN]])
      indexedLinkFromC = '[[B#^abc123]]'
    } finally { q1.resolve() }
    await retired
    expect(h.deleteCalls).toEqual([])
    expect(target).toEqual({ text: `Target${MARKER_ABC}`, version: 2 })
    expect(h.kept).toEqual([{ reason: 'new-use', id: 'abc123' }])
  })

  it('R6-S1：同步索引检查、来源重读、目标守卫与删除派发在同一调用栈', async () => {
    const steps: string[] = []
    let synchronousSteps: string[] | undefined
    const deleteRange = vi.fn<BlockIdTargetPort['deleteRange']>(async () => {
      steps.push('delete')
      return true
    })
    const h = makeHarness({
      hasOtherReferences: () => {
        steps.push('index')
        return false
      },
      getOriginText: () => {
        steps.push('origin')
        return ''
      },
      openTarget: async () => ({
        get text() { steps.push('target-text'); return `Target${MARKER_ABC}` },
        get version() { steps.push('target-version'); return 2 },
        crlf: false,
        insertAt: async () => true,
        deleteRange,
      }),
      runWithOriginEditOrder: (_uri, fn) => {
        const start = steps.length
        const result = fn()
        synchronousSteps = steps.slice(start)
        return result
      },
    })
    const owner = Symbol('A')
    await register(h, { reqId: 1, id: 'abc123', offset: 6, versionAfterInsert: 2, requestOwner: owner })
    await h.coordinator.retireOwner(ORIGIN, owner)

    expect(synchronousSteps).toEqual(['index', 'origin', 'target-text', 'target-version', 'delete'])
    expect(deleteRange.mock.calls).toEqual([[6, MARKER_ABC.length]])
  })

  it('目标在等待来源队列时改变，仍以删除时的目标版本为准', async () => {
    const edits = makeGate()
    const h = makeHarness({ runWithOriginEditOrder: async (_uri, fn) => {
      await edits.promise
      return fn()
    } })
    const owner = Symbol('A')
    const target = { text: `A${MARKER_ABC}`, version: 2 }
    h.targets.set(TARGET, target)
    await register(h, { reqId: 1, id: 'abc123', offset: 1, versionAfterInsert: 2, requestOwner: owner })
    const retired = h.coordinator.retireOwner(ORIGIN, owner)
    try {
      await flush()
      expect(h.log).toHaveLength(2)
      target.text = `Moved${MARKER_ABC}`
      target.version++
    } finally { edits.resolve() }
    await retired
    expect(h.deleteCalls).toEqual([])
    expect(h.kept).toContainEqual({ reason: 'version-changed', id: 'abc123' })
  })

  it.each([false, true])('只结算指定 owner，按权威文本保留或撤回（linked 已落地=%s）', async (landed) => {
    const h = makeHarness()
    const owner = Symbol('旧页面')
    h.targets.set(TARGET, { text: `A${MARKER_ABC}`, version: 2 })
    h.targets.set(TARGET2, { text: `B${MARKER_DEF}`, version: 2 })
    await register(h, { reqId: 0, id: 'abc123', offset: 1, versionAfterInsert: 2, requestOwner: owner })
    await register(h, { reqId: 0, id: 'def456', offset: 1, versionAfterInsert: 2, targetFsPath: TARGET2, requestOwner: 'other-port' })
    h.setOriginText(landed ? '[[b#^abc123|块]]' : '[[b#^abc123extra]]')
    await h.coordinator.retireOwner(ORIGIN, owner)
    expect(h.targets.get(TARGET)?.text).toBe(landed ? `A${MARKER_ABC}` : 'A')
    expect(h.targets.get(TARGET2)?.text).toBe(`B${MARKER_DEF}`)
    if (landed) {
      h.setOriginText('')
      await h.coordinator.onHistoryApplied(ORIGIN, 'undo')
      expect(h.targets.get(TARGET)?.text).toBe('A')
    }
  })
})

it('相同来源和请求号的旧页面与新页面分别确认、撤回', async () => {
  const h = makeHarness()
  const old = Symbol('old-page')
  const current = Symbol('current-page')
  h.targets.set(TARGET, { text: `old${MARKER_ABC}`, version: 2 })
  h.targets.set(TARGET2, { text: `new${MARKER_DEF}`, version: 2 })
  h.setOriginText('[[c.md#^def456]]')
  await register(h, { reqId: 1, requestOwner: old, id: 'abc123', offset: 3, versionAfterInsert: 2 })
  await register(h, { reqId: 1, requestOwner: current, id: 'def456', offset: 3, versionAfterInsert: 2, targetFsPath: TARGET2 })
  await h.coordinator.confirmLinked(ORIGIN, 1, current)
  await h.coordinator.cancelAccept(ORIGIN, 1, old)
  expect(h.targets.get(TARGET)?.text).toBe('old')
  expect(h.targets.get(TARGET2)?.text).toBe(`new${MARKER_DEF}`)
})

/** 登记一条 confirmed + everReferenced 的记录（undo 撤回路径就绪态） */
async function registerConfirmed(h: ReturnType<typeof makeHarness>): Promise<void> {
  h.targets.set(TARGET, { text: `para1${MARKER_ABC}`, version: 5 })
  h.setOriginText('[[b.md#^abc123]]')
  await register(h, { reqId: 1, id: 'abc123', offset: 5, versionAfterInsert: 5 })
  await h.coordinator.confirmLinked(ORIGIN, 1)
  h.coordinator.observeOriginText(ORIGIN)
  h.setOriginText('')
}

describe('WikilinkBlockIdCoordinator code-review 修复（F1/F2/F7/F13）', () => {
  it('基线：undo 尽力撤回成功，redo 按记录块首行重建原 id', async () => {
    const h = makeHarness()
    await registerConfirmed(h)
    await h.coordinator.onHistoryApplied(ORIGIN, 'undo')
    expect(h.deleteCalls).toEqual([{ fsPath: TARGET, offset: 5, length: MARKER_ABC.length }])
    expect(h.targets.get(TARGET)).toEqual({ text: 'para1', version: 6 })
    h.setOriginText('[[b.md#^abc123]]')
    await h.coordinator.onHistoryApplied(ORIGIN, 'redo')
    expect(h.insertCalls).toEqual([{ fsPath: TARGET, offset: 5, text: MARKER_ABC }])
    expect(h.targets.get(TARGET)!.text).toBe(`para1${MARKER_ABC}`)
  })

  it('F1：同来源并发 onHistoryApplied 串行——前一操作未完成时后一操作零副作用', async () => {
    const h = makeHarness()
    await registerConfirmed(h)
    // 第一个 undo 挂在首次「已观测新使用」读盘处（模拟用户连按 undo 且
    // 读盘慢）：挂起窗口内发出第二个 undo
    const gate = makeGate()
    h.stallFirstOtherReferencesCheck(gate.promise)
    const p1 = h.coordinator.onHistoryApplied(ORIGIN, 'undo')
    await flush()
    const opensAtStall = h.log.length
    const deletesAtStall = h.deleteCalls.length
    const p2 = h.coordinator.onHistoryApplied(ORIGIN, 'undo')
    await flush()
    // 串行断言：p1 挂起期间 p2 不得产生任何目标访问或写入（旧实现下 p2
    // 以同一陈旧 records 快照并发进入 withdraw——双 withdraw 竞态起点）
    expect(h.log.length).toBe(opensAtStall)
    expect(h.deleteCalls.length).toBe(deletesAtStall)
    gate.resolve()
    await Promise.all([p1, p2])
    // 两个 undo 最终只撤一次（p2 重读 records 后不再满足撤回条件）
    expect(h.deleteCalls).toEqual([{ fsPath: TARGET, offset: 5, length: MARKER_ABC.length }])
    expect(h.targets.get(TARGET)!.text).toBe('para1')
  })

  it('F1：onHistoryApplied 读盘窗口内 registerPending 的新记录不被陈旧 set 覆盖丢失', async () => {
    const h = makeHarness()
    await registerConfirmed(h)
    h.targets.set(TARGET2, { text: `paraX${MARKER_DEF}`, version: 3 })
    const gate = makeGate()
    h.stallFirstOtherReferencesCheck(gate.promise)
    const p1 = h.coordinator.onHistoryApplied(ORIGIN, 'undo')
    await flush()
    // p1 挂起（读盘慢）期间来源发起新的补 ID 接受（另一目标文档）
    const registered = register(h, {
      reqId: 2, id: 'def456', offset: 5, versionAfterInsert: 3, targetFsPath: TARGET2,
    })
    gate.resolve()
    await Promise.all([p1, registered])
    // r1 已撤回；r2 必须仍在场（disposeOrigin 的收尾撤回可观测到它）
    expect(h.deleteCalls).toEqual([{ fsPath: TARGET, offset: 5, length: MARKER_ABC.length }])
    h.setOriginText('')
    await h.coordinator.disposeOrigin(ORIGIN)
    expect(h.deleteCalls).toEqual([
      { fsPath: TARGET, offset: 5, length: MARKER_ABC.length },
      { fsPath: TARGET2, offset: 5, length: MARKER_DEF.length },
    ])
    expect(h.targets.get(TARGET2)!.text).toBe('paraX')
  })

  it('F2：读盘窗口内目标变更——deleteRange 前复核放弃并走保留分支，不删错正文', async () => {
    const h = makeHarness()
    await registerConfirmed(h)
    // 窗口内目标被外部修改：标记仍逐字在场但整体后移（offset 漂移 + 版本推进）
    h.onFirstOtherReferencesCheck(() => {
      h.targets.set(TARGET, { text: 'para1\nX\n\n^abc123', version: 6 })
    })
    await h.coordinator.onHistoryApplied(ORIGIN, 'undo')
    // 复核失败 → 保留（version-changed），零删除（旧实现按陈旧 offset 删除
    // 会吃掉 '\nX\n\n^abc1' 前缀损坏正文）
    expect(h.deleteCalls).toEqual([])
    expect(h.kept).toContainEqual({ reason: 'version-changed', id: 'abc123' })
    expect(h.targets.get(TARGET)).toEqual({ text: 'para1\nX\n\n^abc123', version: 6 })
  })

  it('F7：disposeOrigin 时 unconfirmed 记录的链接已落权威文本——保留标记不撤回', async () => {
    const h = makeHarness()
    h.targets.set(TARGET, { text: `para1${MARKER_ABC}`, version: 5 })
    h.setOriginText('see [[b.md#^abc123]] here')
    await register(h, { reqId: 1, id: 'abc123', offset: 5, versionAfterInsert: 5 })
    // linked 回包晚于 dispose：confirmed 仍 false，但权威文本已含结构引用
    await h.coordinator.disposeOrigin(ORIGIN)
    expect(h.deleteCalls).toEqual([])
    expect(h.targets.get(TARGET)).toEqual({ text: `para1${MARKER_ABC}`, version: 5 })
  })

  it('F7：权威文本仅以纯文本出现 #^id（非链接）——结构核对不算引用，照常收尾撤回', async () => {
    const h = makeHarness()
    h.targets.set(TARGET, { text: `para1${MARKER_ABC}`, version: 5 })
    h.setOriginText('plain mention #^abc123 not a link')
    await register(h, { reqId: 1, id: 'abc123', offset: 5, versionAfterInsert: 5 })
    await h.coordinator.disposeOrigin(ORIGIN)
    expect(h.deleteCalls).toEqual([{ fsPath: TARGET, offset: 5, length: MARKER_ABC.length }])
  })

  it('#607 评审轮：表格格内块引用+转义别名形态算「曾引用」——不误撤回', async () => {
    const h = makeHarness()
    h.targets.set(TARGET, { text: `para1${MARKER_ABC}`, version: 5 })
    // 表格格内 [[b.md#^abc123\|别名]]：原文字面 blockId 含 \ 不符字符集
    //（原文扫描不识别），表格解码语义（#248/#607）blockId=abc123 合法——
    // 索引侧已产边，协调器同口径识别（曾引用保留，撤回判定的保守方向）
    h.setOriginText('| 见 [[b.md#^abc123\\|别名]] | x |\n| --- | --- |\n| a | b |')
    await register(h, { reqId: 1, id: 'abc123', offset: 5, versionAfterInsert: 5 })
    await h.coordinator.disposeOrigin(ORIGIN)
    expect(h.deleteCalls).toEqual([])
    expect(h.targets.get(TARGET)).toEqual({ text: `para1${MARKER_ABC}`, version: 5 })
  })

  it('#607 评审轮：普通行同形态（无表格上下文）同样保守算「曾引用」——双扫描并集语义钉住', async () => {
    const h = makeHarness()
    h.targets.set(TARGET, { text: `para1${MARKER_ABC}`, version: 5 })
    // 双扫描不区分表格行：普通行 \| 形态经解码视图识别——多识别的方向
    // 是「不撤回」（保守侧），形态极边缘；语义在此钉住
    h.setOriginText('see [[b.md#^abc123\\|别名]] here')
    await register(h, { reqId: 1, id: 'abc123', offset: 5, versionAfterInsert: 5 })
    await h.coordinator.disposeOrigin(ORIGIN)
    expect(h.deleteCalls).toEqual([])
  })

  it('F13：disposeAll 跨来源全量收尾——各来源未落地且无引用的记录均撤回', async () => {
    const h = makeHarness()
    h.targets.set(TARGET, { text: `para1${MARKER_ABC}`, version: 5 })
    h.targets.set(TARGET2, { text: 'para2\n\n^zzz999', version: 7 })
    h.setOriginText('')
    await register(h, { reqId: 1, id: 'abc123', offset: 5, versionAfterInsert: 5 })
    await register(h, {
      reqId: 1, id: 'zzz999', offset: 5, versionAfterInsert: 7,
      targetFsPath: TARGET2, originDocUri: 'file:///src/other.md', markerLf: '\n\n^zzz999',
    })
    await h.coordinator.disposeAll()
    expect(h.deleteCalls.length).toBe(2)
    expect(h.targets.get(TARGET)!.text).toBe('para1')
    expect(h.targets.get(TARGET2)!.text).toBe('para2')
  })
})
