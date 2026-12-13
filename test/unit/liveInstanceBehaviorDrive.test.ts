// @vitest-environment jsdom
// T07（#356）liveInstance 输入行为链驱动检测的契约测试（jsdom 生产实例）。
//
// 契约口径（票面 + 技术方案 §5.2「内核先执行只读、IME、表格与既有情境
// 门控」）：
// - 合格用户键入（userEvent 'input.type'）经微任务驱动（不在键入事务的
//   updateListener 同步段内嵌套 dispatch——修饰先于输入反序出站的实证
//   修复）；
// - IME（#399 修订）：组合中间态（composing 在场）不驱动；compositionend
//   之后的定稿 compose 事务驱动（inputText 含定稿文本）；补驱动 replaced
//   经组合期净变更推导（#593）：起点坐标系被组合覆盖的文本（替换选区的
//   组合携带选区内容），纯插入与迟入组合（compositionupdate 兜底）为 null；
// - 网格编辑态（tableRegionField 在场——setTableRegion 激活）、代码上下文
//   （inBlockCodeContext，#649 拆分——块级代码/frontmatter 排除，行内
//   代码放行）、外部同步（externalSync）、SDK 修饰
//   （addonEditOriginTag）、内置符号补全/包裹（builtinEditOrigin，#595——
//   IME 定稿符号对的内置加工不重复驱动，终态兜底与补全照常）不驱动；
// - 表格源码行内（region 未激活）键入照常驱动（#124 同口径：排除面是
//   网格编辑态而非表格行文本）；
// - 未装配驱动（deps 缺省）或未设身份（setAddonBehaviorIdentity 未调）
//   时零驱动。
import { afterEach, describe, expect, it, vi } from 'vitest'
import { EditorSelection, Transaction } from '@codemirror/state'
import { AddonHistoryCoordinator } from '../../src/host/addonHistoryCoordinator'
import { AddonBehaviorRuntime } from '../../src/webview/addonBehaviors'
import { AddonViewRegistry } from '../../src/webview/addonViews'
import { LiveEditorInstance, externalSync, addonEditOriginTag, builtinEditOrigin, type LiveEditorInstanceDeps } from '../../src/webview/liveInstance'
import { TABLE_CELL_INPUT_CLASS } from '../../src/webview/tableCellInput'
import { setTableRegion } from '../../src/webview/tableRegionSelection'
import { ImageResourceManager } from '../../src/webview/imageResource'
import type { AddonInputContext } from '../../src/shared/addonBehaviors'
import type { WebviewToHost } from '../../src/shared/protocol'

if (typeof Range !== 'undefined' && Range.prototype.getClientRects === undefined) {
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList
}

interface DriveCall {
  instanceId: string
  userEvent: string
  inputText: string
  replaced: { from: number; to: number; text: string } | null
}

function makeDeps(sent: WebviewToHost[], drives: DriveCall[]): LiveEditorInstanceDeps {
  return {
    send: (message) => sent.push(message),
    persistState: () => {},
    images: new ImageResourceManager({ isDirectSrc: () => false, requestHost: () => {} }),
    isLiveActive: () => true,
    initialDark: false,
    driveAddonBehaviors: (input) => drives.push(input),
  }
}

function mountInstance(deps: LiveEditorInstanceDeps, text: string, version = 1): LiveEditorInstance {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const instance = new LiveEditorInstance(host, deps)
  instance.setSession('s1', 'file:///doc.md')
  instance.handleFullSync(version, text, {})
  return instance
}

async function flushMicrotasks(): Promise<void> {
  await Promise.resolve()
  await Promise.resolve()
}

describe('T07 liveInstance 行为链驱动检测', () => {
  const cleanups: Array<() => void> = []
  afterEach(() => {
    for (const fn of cleanups.splice(0)) fn()
  })

  function setup(text: string): { instance: LiveEditorInstance; drives: DriveCall[]; sent: WebviewToHost[] } {
    const drives: DriveCall[] = []
    const sent: WebviewToHost[] = []
    const instance = mountInstance(makeDeps(sent, drives), text)
    instance.setAddonBehaviorIdentity('main')
    cleanups.push(() => instance.destroy())
    return { instance, drives, sent }
  }

  function setupBehaviorChain(text: string, version = 1) {
    const sent: WebviewToHost[] = []
    const views = new AddonViewRegistry()
    const runtime = new AddonBehaviorRuntime({
      snapshotOf: (id) => views.snapshotOf(id),
      docUriOf: (id) => views.infoOf(id)?.targetDocUri,
      submitEdit: (addonId, opId, instanceId, request) => views.submitEdits({ addonId, opId, instanceId, request }),
      log: () => {},
    })
    const chains: Promise<void>[] = []
    const instance = mountInstance({
      ...makeDeps(sent, []),
      driveAddonBehaviors: ({ instanceId, ...input }) => { chains.push(runtime.driveInput(instanceId, input)) },
    }, text, version)
    cleanups.push(() => instance.destroy())
    instance.setAddonBehaviorIdentity('main')
    views.registerLive({ viewType: 'main', instanceId: 'main', targetDocUri: 'file:///doc.md', mode: () => 'live', instance })
    return { instance, runtime, chains, edits: () => sent.filter((m) => m.kind === 'edit.request') }
  }

  it('合格键入经微任务驱动：同步段零驱动，微任务后恰好一次且含输入文本', async () => {
    const { instance, drives } = setup('word\n')
    const view = instance.getView()!
    view.dispatch({ selection: { anchor: 4 } })
    view.dispatch({ changes: { from: 4, insert: '^' }, userEvent: 'input.type' })
    expect(drives).toEqual([]) // 键入事务的 updateListener 同步段内不驱动
    await flushMicrotasks()
    expect(drives).toEqual([{ instanceId: 'main', userEvent: 'input.type', inputText: '^', replaced: null }])
  })

  it('IME：组合中间态与定稿事务不驱动；compositionend 后微任务补定稿驱动（#399）', async () => {
    const { instance, drives } = setup('word\n')
    const view = instance.getView()!
    view.dispatch({ selection: { anchor: 4 } })
    const content = view.contentDOM
    content.dispatchEvent(new CompositionEvent('compositionstart', { data: '' }))
    // 组合中间态：候选上屏事务不驱动（中间态不是行为输入）
    view.dispatch({ changes: { from: 4, insert: 'ni' }, userEvent: 'input.type.compose.start' })
    await flushMicrotasks()
    expect(drives).toEqual([])
    // 定稿替换事务：实证顺序**先于** compositionend（Chromium 的
    // insertCompositionText 提交）——仍处组合期门控窗口，不驱动
    view.dispatch({ changes: { from: 4, to: 6, insert: '你好' }, userEvent: 'input.type.compose' })
    await flushMicrotasks()
    expect(drives).toEqual([])
    // compositionend（携带净定稿文本）后微任务补驱动
    content.dispatchEvent(new CompositionEvent('compositionend', { data: '你好' }))
    expect(drives).toEqual([]) // 同步段零驱动（微任务模式）
    await flushMicrotasks()
    expect(drives).toEqual([{ instanceId: 'main', userEvent: 'input.type.compose', inputText: '你好', replaced: null }])
  })

  it.each([
    { label: '空白行规范化后紧接第二轮', row: ' | | ', selected: '' },
    { label: '直接替换普通格选区', row: '| | | 旧 |', selected: '旧' },
  ])('独立格内 IME：$label，组件修饰不能被已结束的组合拒绝', async ({ row, selected }) => {
    const header = 'a|b|c\n---|---|---\n'
    const text = header + row
    const { instance, runtime, edits, chains } = setupBehaviorChain(text)
    const view = instance.getView()!
    const from = selected ? text.indexOf(selected) : text.length
    view.dispatch({ selection: { anchor: from, head: from + selected.length } })
    view.focus()
    await flushMicrotasks()
    const input = view.dom.querySelector<HTMLTextAreaElement>('.' + TABLE_CELL_INPUT_CLASS)!
    expect(document.activeElement).toBe(input)
    const calls: AddonInputContext[] = []
    runtime.bindOpIdAllocator('test.typing', () => 'g1-op1')
    runtime.register('test.typing', 1, {
      id: 'inline-code', name: 'Inline code',
      onInput(context: AddonInputContext) {
        calls.push(context)
        const count = selected ? 1 : 2
        const end = context.snapshot.selections[0]!.head
        if (context.snapshot.text.slice(end - count, end) !== '·'.repeat(count)) return null
        return { changes: [{ offset: end - count, length: count, text: '``' }],
          selection: { anchor: end - count + 1, head: end - count + 1 } }
      },
    })
    const commit = async () => {
      input.dispatchEvent(new CompositionEvent('compositionstart'))
      input.setRangeText('·', input.selectionStart, input.selectionEnd, 'end')
      input.dispatchEvent(new InputEvent('input', { data: '·', isComposing: true }))
      input.dispatchEvent(new CompositionEvent('compositionend', { data: '·' }))
      // 只让微任务运行，保证下一轮输入早于上一轮 setTimeout(0) 的出站。
      await flushMicrotasks()
    }
    if (!selected) {
      await commit()
      expect(view.state.doc.toString()).toBe(header + '| | | · |')
      expect(calls).toHaveLength(0)
    }
    await commit()
    expect(calls).toHaveLength(1)
    expect(calls[0]).toMatchObject({ inputText: '·', userEvent: 'input.type.compose',
      replaced: selected ? { from, to: from + 1, text: selected } : null })
    expect(view.state.doc.toString()).toBe(header + '| | | `` |')
    expect(input.value).toBe('``')
    await vi.waitFor(() => expect(edits()).toHaveLength(1), { interval: 1 })
    expect(edits()[0]!.origin).toBeUndefined()
    instance.handleEditAck({ kind: 'edit.ack', seq: edits()[0]!.seq, ok: true, version: 2 })
    expect(edits()[1]?.origin).toMatchObject({ addonId: 'test.typing', opId: 'g1-op1' })
    instance.handleEditAck({ kind: 'edit.ack', seq: edits()[1]!.seq, ok: true, version: 3 })
    await Promise.all(chains)
    expect(runtime.stats().trace.map(r => r.outcome)).toEqual(['ok'])
  })

  it('格内 IME 文本只在组合结束时同步：驱动一次并携带被替换的原文', async () => {
    const text = '| A | B |\n| --- | --- |\n| word | 邻格 |\n'
    const { instance, drives } = setup(text)
    const view = instance.getView()!
    const from = text.indexOf('word')
    view.dispatch({ selection: { anchor: from, head: from + 4 } })
    view.focus()
    await flushMicrotasks()
    const input = view.dom.querySelector<HTMLTextAreaElement>('.' + TABLE_CELL_INPUT_CLASS)!
    expect(document.activeElement).toBe(input)
    expect([input.value, input.selectionStart, input.selectionEnd]).toEqual(['word', 0, 4])
    input.dispatchEvent(new CompositionEvent('compositionstart'))
    // 没有最后一笔 input 事件，定稿文本随 compositionend 才同步。
    input.value = '·'
    input.setSelectionRange(1, 1)
    input.dispatchEvent(new CompositionEvent('compositionend', { data: '·' }))
    expect(drives).toEqual([])
    await flushMicrotasks()
    expect(view.state.doc.toString()).toBe(text.replace('word', '·'))
    expect(drives).toEqual([{
      instanceId: 'main', userEvent: 'input.type.compose', inputText: '·', replaced: { from, to: from + 4, text: 'word' },
    }])
  })

  it('#593 IME 定稿替换选区：补驱动 replaced 携带组合起点被覆盖文本（净变更推导）', async () => {
    const { instance, drives } = setup('word\n')
    const view = instance.getView()!
    view.dispatch({ selection: { anchor: 1, head: 4 } }) // 选中 'ord'
    const content = view.contentDOM
    content.dispatchEvent(new CompositionEvent('compositionstart', { data: '' }))
    // 组合第一笔：preedit 替换选区（起点坐标系 [1,4)）
    view.dispatch({ changes: { from: 1, to: 4, insert: 'n' }, userEvent: 'input.type.compose.start' })
    // 候选更新（中间态替换前轮 preedit）
    view.dispatch({ changes: { from: 1, to: 2, insert: 'ni' }, userEvent: 'input.type.compose.update' })
    // 定稿（实证先于 compositionend、被组合期门控拦截）
    view.dispatch({ changes: { from: 1, to: 3, insert: '你' }, userEvent: 'input.type.compose' })
    await flushMicrotasks()
    expect(drives).toEqual([])
    content.dispatchEvent(new CompositionEvent('compositionend', { data: '你' }))
    await flushMicrotasks()
    // 净变更只表达「组合起点文档 → 终态」差异：中间态 preedit 相互替换
    // 在 ChangeSet 合成中消解，replaced 语义 = 组合开始时被覆盖的选区文本
    expect(drives).toEqual([{ instanceId: 'main', userEvent: 'input.type.compose', inputText: '你', replaced: { from: 1, to: 4, text: 'ord' } }])
  })

  it('#593 迟入组合（compositionupdate 兜底、无 compositionstart）：净变更材料缺席，replaced 退 null', async () => {
    const { instance, drives } = setup('word\n')
    const view = instance.getView()!
    view.dispatch({ selection: { anchor: 4 } })
    const content = view.contentDOM
    // 迟入组合：未经 compositionstart（快照无法在组合起点建立，材料缺席）
    content.dispatchEvent(new CompositionEvent('compositionupdate', { data: 'n' }))
    view.dispatch({ changes: { from: 4, insert: '你' }, userEvent: 'input.type.compose' })
    content.dispatchEvent(new CompositionEvent('compositionend', { data: '你' }))
    await flushMicrotasks()
    expect(drives).toEqual([{ instanceId: 'main', userEvent: 'input.type.compose', inputText: '你', replaced: null }])
  })

  it('#594R1 跨行选区：起点快照早于 CM6 的组合期跨行删除，replaced 保留原始文本', async () => {
    const { instance, drives } = setup('ab\ncd\n')
    const view = instance.getView()!
    view.dispatch({ selection: { anchor: 1, head: 4 } }) // 选中 'b\nc'（跨行）
    const content = view.contentDOM
    // 真实 compositionstart：CM6 内建 observer 在冒泡阶段先删除跨行选区
    //（文档立即变 'ad\n'）——起点材料必须在捕获阶段（删除之前）建立，
    // 首笔删除才能进净变更累积（deferredLocal 同款时序，liveInstance
    // captureCompositionStart 注释）
    content.dispatchEvent(new CompositionEvent('compositionstart', { data: '' }))
    // 后续组合事务按删除后坐标模拟（CM6 从 DOM 差异推导的真实形态）
    view.dispatch({ changes: { from: 1, insert: 'n' }, userEvent: 'input.type.compose.start' })
    view.dispatch({ changes: { from: 1, to: 2, insert: '你' }, userEvent: 'input.type.compose' })
    content.dispatchEvent(new CompositionEvent('compositionend', { data: '你' }))
    await flushMicrotasks()
    // 净变更含首笔跨行删除：replaced = 组合开始时刻的原始选区文本（LF 坐标 [1,4)）
    expect(drives).toEqual([{ instanceId: 'main', userEvent: 'input.type.compose', inputText: '你', replaced: { from: 1, to: 4, text: 'b\nc' } }])
  })

  it('#595 内置符号补全/包裹事务（builtinEditOrigin 注解）不驱动行为链', async () => {
    const { instance, drives } = setup('word\n')
    const view = instance.getView()!
    view.dispatch({ selection: { anchor: 4 } })
    // #123 补全 attempt 的同款事务形态：userEvent input.type + 内置来源
    // 注解——IME 定稿的驱动已由 #593 补驱动以干净形态完成，内置加工
    // 事务不重复驱动（防双驱动）
    view.dispatch({
      changes: { from: 5, insert: '】' },
      userEvent: 'input.type',
      annotations: builtinEditOrigin.of(true),
    })
    await flushMicrotasks()
    expect(drives).toEqual([])
  })

  it('#595 IME 定稿符号对（选区）：#124 包裹兜底落地、行为链驱动恰一次', async () => {
    const { instance, drives } = setup('word\n')
    const view = instance.getView()!
    view.dispatch({ selection: { anchor: 1, head: 4 } }) // 选中 'ord'
    const content = view.contentDOM
    content.dispatchEvent(new CompositionEvent('compositionstart', { data: '' }))
    // 定稿事务（实证先于 compositionend；此处直接给定终态形态）
    view.dispatch({ changes: { from: 1, to: 4, insert: '【' }, userEvent: 'input.type.compose', selection: { anchor: 2 } })
    content.dispatchEvent(new CompositionEvent('compositionend', { data: '【' }))
    await flushMicrotasks()
    // M1 补驱动（干净形态：选区 inputText='【'、replaced='ord'）恰一次；
    // M3 内置包裹（w【ord】）带 builtinEditOrigin 不再驱动（原先双驱动）
    expect(drives).toEqual([{
      instanceId: 'main', userEvent: 'input.type.compose', inputText: '【',
      replaced: { from: 1, to: 4, text: 'ord' },
    }])
    expect(view.state.doc.toString()).toBe('w【ord】\n')
  })

  it('#595 IME 定稿符号对（无选区）：#123 补全照常、行为链驱动恰一次', async () => {
    const { instance, drives } = setup('word\n')
    const view = instance.getView()!
    view.dispatch({ selection: { anchor: 4 } })
    const content = view.contentDOM
    content.dispatchEvent(new CompositionEvent('compositionstart', { data: '' }))
    view.dispatch({ changes: { from: 4, insert: '【' }, userEvent: 'input.type.compose', selection: { anchor: 5 } })
    content.dispatchEvent(new CompositionEvent('compositionend', { data: '【' }))
    await flushMicrotasks()
    // M1 补驱动（无选区 inputText='【'、replaced=null）恰一次；M2 补全
    // （word【】）带 builtinEditOrigin 不再驱动
    expect(drives).toEqual([{
      instanceId: 'main', userEvent: 'input.type.compose', inputText: '【', replaced: null,
    }])
    expect(view.state.doc.toString()).toBe('word【】\n')
    expect(view.state.selection.main.head).toBe(5)
  })

  it('#400 delete 事务驱动：inputText 空、replaced 携带被删文本（事务前坐标）', async () => {
    const { instance, drives } = setup('word\n')
    const view = instance.getView()!
    view.dispatch({ selection: { anchor: 4 } })
    // 退格删除 'd'（word 的 [3,4)，backward）：userEvent delete.backward
    view.dispatch({ changes: { from: 3, to: 4 }, userEvent: 'delete.backward' })
    await flushMicrotasks()
    expect(drives).toEqual([{ instanceId: 'main', userEvent: 'delete.backward', inputText: '', replaced: { from: 3, to: 4, text: 'd' } }])
  })

  it('#400 delete 白名单外（delete.dedent 缩进命令族）不驱动', async () => {
    const { instance, drives } = setup('word\n')
    const view = instance.getView()!
    view.dispatch({ selection: { anchor: 4 } })
    view.dispatch({ changes: { from: 0, to: 2 }, userEvent: 'delete.dedent' })
    await flushMicrotasks()
    expect(drives).toEqual([])
  })

  it('#401 键入替换选区：replaced 携带被替换的选区文本', async () => {
    const { instance, drives } = setup('word\n')
    const view = instance.getView()!
    view.dispatch({ selection: { anchor: 0, head: 4 } })
    view.dispatch({ changes: { from: 0, to: 4, insert: 'x' }, userEvent: 'input.type' })
    await flushMicrotasks()
    expect(drives).toEqual([{ instanceId: 'main', userEvent: 'input.type', inputText: 'x', replaced: { from: 0, to: 4, text: 'word' } }])
  })

  it('#401 多选区替换：replaced 取删除区间最小包围、文本按区间序拼接', async () => {
    const { instance, drives } = setup('one two\n')
    const view = instance.getView()!
    view.dispatch({ selection: EditorSelection.create([EditorSelection.range(0, 3), EditorSelection.range(4, 7)], 0) })
    view.dispatch({
      changes: [
        { from: 0, to: 3, insert: 'X' },
        { from: 4, to: 7, insert: 'Y' },
      ],
      userEvent: 'input.type',
    })
    await flushMicrotasks()
    expect(drives).toEqual([{
      instanceId: 'main', userEvent: 'input.type', inputText: 'XY',
      replaced: { from: 0, to: 7, text: 'onetwo' },
    }])
  })

  it('#400 行为修饰的删除事务（addonEditOriginTag）不重入驱动', async () => {
    const { instance, drives } = setup('word\n')
    const view = instance.getView()!
    view.dispatch({ selection: { anchor: 4 } })
    view.dispatch({
      changes: { from: 3, to: 4 },
      userEvent: 'delete.backward',
      annotations: addonEditOriginTag.of({ origins: [{ addonId: 'pub.x', opId: 'g1-op1', undo: 'atomic' }] }),
    })
    await flushMicrotasks()
    expect(drives).toEqual([])
  })

  it('IME 定稿补驱动门控：取消（空 data）、块级代码上下文（围栏内）不驱动', async () => {
    const { instance, drives } = setup('```js\nconst a = 1\n```\n')
    const view = instance.getView()!
    const content = view.contentDOM
    // 取消组合：compositionend data 为空——不驱动
    content.dispatchEvent(new CompositionEvent('compositionend', { data: '' }))
    await flushMicrotasks()
    expect(drives).toEqual([])
    // 代码上下文（定稿落点在围栏代码块内）：不驱动
    view.dispatch({ selection: { anchor: 12 } })
    content.dispatchEvent(new CompositionEvent('compositionend', { data: 'x' }))
    await flushMicrotasks()
    expect(drives).toEqual([])
  })

  it('IME 定稿补驱动门控：表格格区内选区替换式组合不驱动（#124 格区口径）', async () => {
    const { instance, drives } = setup('| a | b |\n| --- | --- |\n')
    const view = instance.getView()!
    const content = view.contentDOM
    // 格区激活 + 非空选区开始组合：beginBlankComposition 对非空选区不建立
    // （blankComposition 为 null），定稿补驱动须由「组合开始点处于格区」
    // 标记拦截——定稿事务已清空 tableRegionField，事后查在场状态查不到
    view.dispatch({ effects: setTableRegion.of({
      tableFrom: 0, rowFrom: 0, rowTo: 0, columnFrom: 0, columnTo: 1,
    }) })
    view.dispatch({ selection: { anchor: 2, head: 3 } })
    content.dispatchEvent(new CompositionEvent('compositionstart', { data: '' }))
    view.dispatch({ changes: { from: 2, to: 3, insert: '你' }, userEvent: 'input.type.compose' })
    content.dispatchEvent(new CompositionEvent('compositionend', { data: '你' }))
    await flushMicrotasks()
    expect(drives).toEqual([])
  })

  it('网格编辑态（tableRegionField 在场）内键入不驱动；源码行（region 未激活）照常驱动', async () => {
    const { instance, drives } = setup('| a | b |\n| --- | --- |\n')
    const view = instance.getView()!
    // 源码行内键入：region 未激活（#124 同口径——排除面是网格编辑态）
    view.dispatch({ selection: { anchor: 7 } })
    view.dispatch({ changes: { from: 7, insert: '^' }, userEvent: 'input.type' })
    await flushMicrotasks()
    expect(drives.length).toBe(1)
    // 网格编辑态：setTableRegion 激活后同位置键入不驱动
    view.dispatch({ effects: setTableRegion.of({
      tableFrom: 0, rowFrom: 0, rowTo: 0, columnFrom: 0, columnTo: 1,
    }) })
    view.dispatch({ changes: { from: 5, insert: 'x' }, userEvent: 'input.type' })
    await flushMicrotasks()
    expect(drives.length).toBe(1)
  })

  it('代码上下文（围栏代码块内）不驱动', async () => {
    const { instance, drives } = setup('```js\nconst a = 1\n```\n')
    const view = instance.getView()!
    view.dispatch({ selection: { anchor: 12 } })
    view.dispatch({ changes: { from: 12, insert: '^' }, userEvent: 'input.type' })
    await flushMicrotasks()
    expect(drives).toEqual([])
  })

  it('#649 行内代码内键入驱动：`·|` 键入 ·——行为链代码上下文不含行内代码', async () => {
    const { instance, drives } = setup('`·`\n')
    const view = instance.getView()!
    view.dispatch({ selection: { anchor: 2 } })
    view.dispatch({ changes: { from: 2, insert: '·' }, userEvent: 'input.type' })
    await flushMicrotasks()
    // easy-typing builtin-conv-codeblock（`·` 升级代码块）的唯一触发形态
    // 是光标在行内代码内——行为链须放行该输入（上游 tryProcessInput 无
    // 行内代码排除；符号补全面仍排除，见 inCodeContext 本体）
    expect(drives).toEqual([{ instanceId: 'main', userEvent: 'input.type', inputText: '·', replaced: null }])
  })

  it('#649 行内代码内 IME 定稿驱动：`·|` 组合定稿 ·——compose 路径同放行', async () => {
    const { instance, drives } = setup('`·`\n')
    const view = instance.getView()!
    const content = view.contentDOM
    view.dispatch({ selection: { anchor: 2 } })
    content.dispatchEvent(new CompositionEvent('compositionstart', { data: '' }))
    view.dispatch({ changes: { from: 2, insert: '·' }, userEvent: 'input.type.compose' })
    content.dispatchEvent(new CompositionEvent('compositionend', { data: '·' }))
    await flushMicrotasks()
    expect(drives).toEqual([{ instanceId: 'main', userEvent: 'input.type.compose', inputText: '·', replaced: null }])
  })

  it('#649 行内代码内退格删除驱动：delete.backward 在行内代码内照常驱动恰一次（CHANGELOG-API 承诺面）', async () => {
    const { instance, drives } = setup('`·`\n')
    const view = instance.getView()!
    view.dispatch({ selection: { anchor: 2 } })
    view.dispatch({ changes: { from: 1, to: 2 }, userEvent: 'delete.backward' })
    await flushMicrotasks()
    expect(drives).toEqual([{
      instanceId: 'main', userEvent: 'delete.backward', inputText: '',
      replaced: { from: 1, to: 2, text: '·' },
    }])
  })

  it('#649 对照：块级 HTML 内键入仍不驱动（块级排除面不变）', async () => {
    const { instance, drives } = setup('<div>\nhello\n</div>\n')
    const view = instance.getView()!
    view.dispatch({ selection: { anchor: 11 } })
    view.dispatch({ changes: { from: 11, insert: '^' }, userEvent: 'input.type' })
    await flushMicrotasks()
    expect(drives).toEqual([])
  })

  it('#649 对照：闭栏标记上补反引号仍不驱动（CodeMark 移出集后靠父节点 FencedCode 覆盖；围栏保持合法）', async () => {
    // 光标 11 = 闭栏第 2 个 ` 之后；键入 ` 后闭栏 4 ≥ 开栏 3，围栏仍成立、
    // 树完整——键入破坏围栏的形态（开栏中间键入 x）事务后树已无代码节点，
    // 修复前后同样放行（事务后判定的既有语义，非本票回归面）
    const { instance, drives } = setup('```\ncode\n```\n')
    const view = instance.getView()!
    view.dispatch({ selection: { anchor: 11 } })
    view.dispatch({ changes: { from: 11, insert: '`' }, userEvent: 'input.type' })
    await flushMicrotasks()
    expect(drives).toEqual([])
  })

  it('#649 对照：围栏语言行（CodeInfo）内键入仍不驱动', async () => {
    const { instance, drives } = setup('```js\ncode\n```\n')
    const view = instance.getView()!
    view.dispatch({ selection: { anchor: 5 } }) // js 之后
    view.dispatch({ changes: { from: 5, insert: 'x' }, userEvent: 'input.type' })
    await flushMicrotasks()
    expect(drives).toEqual([])
  })

  it('#649 对照：缩进代码块内键入仍不驱动（CodeBlock 排除）', async () => {
    const { instance, drives } = setup('    code\n')
    const view = instance.getView()!
    view.dispatch({ selection: { anchor: 6 } })
    view.dispatch({ changes: { from: 6, insert: 'x' }, userEvent: 'input.type' })
    await flushMicrotasks()
    expect(drives).toEqual([])
  })

  it('#649 对照：降级 frontmatter 头区内键入仍不驱动（fm 区间排除；成型头区光标被引导弹出、用户不可达）', async () => {
    // 嵌套对象头区：fmModel 降级 null（源码可编辑，frontmatterEditing 引导
    // 不干预）——fm 区间判定是唯一排除面，此形态用户可把光标留在头区
    const { instance, drives } = setup('---\nkey:\n  sub: v\n---\nbody\n')
    const view = instance.getView()!
    view.dispatch({ selection: { anchor: 9 } }) // 嵌套 sub 行行首（'key:' 行止于 8，pos 9 在 fm 区间内）
    view.dispatch({ changes: { from: 9, insert: '^' }, userEvent: 'input.type' })
    await flushMicrotasks()
    expect(drives).toEqual([])
  })

  it('外部同步与 SDK 修饰事务不驱动（防第二写入口/递归）', async () => {
    const { instance, drives } = setup('word\n')
    const view = instance.getView()!
    view.dispatch({ changes: { from: 4, insert: 'E' }, annotations: externalSync.of(true) })
    view.dispatch({
      changes: { from: 5, insert: 'A' },
      annotations: addonEditOriginTag.of({ origins: [{ addonId: 'pub.x', opId: 'g1-op1', undo: 'atomic' }] }),
    })
    await flushMicrotasks()
    expect(drives).toEqual([])
  })

  it('白名单外 userEvent（paste/drop/程序化）不驱动——#400 起 delete 白名单内除外', async () => {
    const { instance, drives } = setup('word\n')
    const view = instance.getView()!
    view.dispatch({ changes: { from: 4, insert: 'P' }, userEvent: 'input.paste' })
    view.dispatch({ changes: { from: 5, insert: 'K' } }) // 无 userEvent（程序化）
    view.dispatch({ changes: { from: 0, to: 1 }, userEvent: 'input.drop' })
    await flushMicrotasks()
    expect(drives).toEqual([])
  })

  it('未设身份（setAddonBehaviorIdentity 未调）零驱动', async () => {
    const drives: DriveCall[] = []
    const sent: WebviewToHost[] = []
    const instance = mountInstance(makeDeps(sent, drives), 'word\n')
    cleanups.push(() => instance.destroy())
    const view = instance.getView()!
    view.dispatch({ changes: { from: 4, insert: '^' }, userEvent: 'input.type' })
    await flushMicrotasks()
    expect(drives).toEqual([])
  })

  it('deps 未装配 driveAddonBehaviors 时输入路径无异常', async () => {
    const sent: WebviewToHost[] = []
    const instance = mountInstance({
      send: (message) => sent.push(message),
      persistState: () => {},
      images: new ImageResourceManager({ isDirectSrc: () => false, requestHost: () => {} }),
      isLiveActive: () => true,
      initialDark: false,
    }, 'word\n')
    instance.setAddonBehaviorIdentity('main')
    cleanups.push(() => instance.destroy())
    const view = instance.getView()!
    expect(() => {
      view.dispatch({ changes: { from: 4, insert: '^' }, userEvent: 'input.type' })
    }).not.toThrow()
    await flushMicrotasks()
    expect(sent.filter((m) => m.kind === 'edit.request').length).toBe(1)
  })

  it('微任务时序：键入的 edit.request 先于修饰类后续事务（驱动不嵌套 dispatch）', async () => {
    const { instance, drives, sent } = setup('word\n')
    const view = instance.getView()!
    view.dispatch({ selection: { anchor: 4 } })
    view.dispatch({ changes: { from: 4, insert: '^' }, userEvent: 'input.type' })
    await flushMicrotasks()
    expect(drives.length).toBe(1)
    // 键入出站在驱动之前完成（updateListener 同步段先记账出站）
    expect(sent.filter((m) => m.kind === 'edit.request').length).toBeGreaterThanOrEqual(1)
  })

  it.each([
    { name: '跨组件独立并组被拒，后继从回滚后的快照继续', joinAddon: 'pub.b', cancels: false, merged: false },
    { name: '同组件但因净抵消拆笔，并组被拒后仍继续', joinAddon: 'pub.a', cancels: true, merged: false },
    { name: '实际合批不必等待历史回执，后继立即读到合批结果', joinAddon: 'pub.a', cancels: false, merged: true },
  ])('历史映射失配时：$name', async ({ joinAddon, cancels, merged }) => {
    let version = 2
    let hostText = ''
    const { edits, instance, runtime, chains } = setupBehaviorChain(hostText, version)
    const history = new AddonHistoryCoordinator({ originAt: () => undefined, runHistorySteps: vi.fn() }, { version: 0 })
    history.observeChange({ version }) // 制造版本缺口，用生产历史闸门裁决每笔请求

    const observed: string[] = []
    let op = 0
    for (const [addonId, id, insert, undo] of [
      ['pub.a', 'first', 'A', 'atomic'], [joinAddon, 'join', 'B', 'joinPrevious'], ['pub.c', 'last', 'C', 'atomic'],
    ] as const) {
      runtime.bindOpIdAllocator(addonId, () => `g1-op${++op}`)
      runtime.register(addonId, 1, {
        id, name: insert, history: undo,
        onInput: ({ snapshot }: AddonInputContext) => {
          if (insert === 'C') observed.push(snapshot.text)
          const end = snapshot.text.length
          return { changes: cancels && insert === 'B'
            ? [{ offset: end - 1, length: 1, text: '' }]
            : [{ offset: end, length: 0, text: insert }] }
        },
      })
    }

    const ack = (index: number) => {
      const { seq, baseVersion, changes, origin } = edits()[index]!
      expect(baseVersion).toBe(version)
      const head = Array.isArray(origin) ? origin[0] : origin
      if (head && !history.gateSubmit(head)) {
        instance.handleEditAck({ kind: 'edit.ack', seq, ok: false, reason: 'conflict', originRejection: 'history-boundary', version, text: hostText })
        return
      }
      expect(changes).toHaveLength(1)
      const { offset, length, text } = changes[0]!
      hostText = hostText.slice(0, offset) + text + hostText.slice(offset + length)
      instance.handleEditAck({ kind: 'edit.ack', seq, ok: true, version: ++version })
    }

    instance.getView()!.dispatch({ changes: { from: 0, insert: 'x' }, userEvent: 'input.type' })
    await flushMicrotasks()
    if (merged) expect(observed).toEqual(['xAB'])
    ack(0) // 用户键入
    const first = { addonId: 'pub.a', opId: 'g1-op1', undo: 'atomic' }
    const join = { addonId: joinAddon, opId: 'g1-op2', undo: 'joinPrevious' }
    if (merged) {
      expect(edits()[1]!.origin).toEqual([first, join])
      ack(1)
    } else {
      expect(edits()[1]!.origin).toEqual(first)
      ack(1)
      expect(edits()[2]!.origin).toEqual(join)
      ack(2)
      expect(instance.isSuspended).toBe(false)
      expect(instance.snapshotForAddon()!.text).toBe('xA')
    }

    const lastIndex = merged ? 2 : 3
    await vi.waitFor(() => expect(edits()).toHaveLength(lastIndex + 1), { interval: 1 })
    expect(observed).toEqual([merged ? 'xAB' : 'xA'])
    expect(edits()[lastIndex]!.origin).toMatchObject({ addonId: 'pub.c', undo: 'atomic' })
    ack(lastIndex)
    await Promise.all(chains)
    expect(runtime.stats().trace.map(({ outcome }) => outcome)).toEqual(['ok', merged ? 'ok' : 'history-boundary', 'ok'])
    expect(instance.isSuspended).toBe(false)
    expect(hostText).toBe(merged ? 'xABC' : 'xAC')
    expect(instance.snapshotForAddon()!.text).toBe(hostText)
  })

  it('独立并组回执延迟、后置规则不匹配时，第三个间隔号仍立即升级围栏', async () => {
    let hostText = '# title\n·'
    let version = 1
    const { edits, instance, runtime, chains } = setupBehaviorChain(hostText, version)
    let op = 0
    for (const addonId of ['pub.easy', 'pub.join', 'pub.trailing']) {
      runtime.bindOpIdAllocator(addonId, () => `g1-op${++op}`)
    }
    const fence = '# title!\n```\n```'
    runtime.register('pub.easy', 1, {
      id: 'fence', name: '转换代码围栏',
      onInput: ({ inputText, snapshot }: AddonInputContext) => {
        if (inputText !== '·') return null
        if (snapshot.text === '# title\n··') {
          return { changes: [{ offset: 8, length: 2, text: '``' }], selection: { anchor: 9, head: 9 } }
        }
        if (snapshot.text === '# title!\n`·`') {
          return { changes: [{ offset: 9, length: 3, text: '```\n```' }], selection: { anchor: 12, head: 12 } }
        }
        return null
      },
    })
    runtime.register('pub.join', 1, {
      id: 'title', name: '修改上一行', history: 'joinPrevious',
      onInput: ({ snapshot }: AddonInputContext) => snapshot.text === '# title\n``'
        ? { changes: [{ offset: 7, length: 0, text: '!' }] }
        : null,
    })
    const trailingSnapshots: string[] = []
    runtime.register('pub.trailing', 1, {
      id: 'unmatched', name: '后置规则',
      onInput: ({ snapshot }: AddonInputContext) => { trailingSnapshots.push(snapshot.text); return null },
    })

    const view = instance.getView()!
    const typeDot = () => {
      const pos = view.state.selection.main.head
      view.dispatch({ changes: { from: pos, insert: '·' }, selection: { anchor: pos + 1 }, userEvent: 'input.type' })
    }
    view.dispatch({ selection: { anchor: hostText.length } })
    typeDot() // 第二键：原子转换与独立并组已同步落地
    await flushMicrotasks()
    expect(view.state.doc.toString()).toBe('# title!\n``')
    expect(trailingSnapshots).toEqual([]) // 尚未确认并组，旧链不能提前运行后继

    typeDot() // 第三键：所有宿主回执仍未送达
    await flushMicrotasks()
    expect(view.state.doc.toString()).toBe(fence)
    expect(view.state.selection.main.head).toBe(12)
    expect(runtime.stats().counters.drivesSkippedWhileRunning).toBe(0)

    // 按实际出站顺序成功确认：用户输入与各组件修饰仍各自成笔。
    for (const [index, opId] of [undefined, 'g1-op1', 'g1-op2', undefined, 'g1-op3'].entries()) {
      const { seq, baseVersion, changes, origin } = edits()[index]!
      expect(baseVersion).toBe(version)
      expect(origin).toEqual(opId === undefined ? undefined : {
        addonId: opId === 'g1-op2' ? 'pub.join' : 'pub.easy', opId, undo: opId === 'g1-op2' ? 'joinPrevious' : 'atomic',
      })
      expect(changes).toHaveLength(1)
      const { offset, length, text } = changes[0]!
      hostText = hostText.slice(0, offset) + text + hostText.slice(offset + length)
      instance.handleEditAck({ kind: 'edit.ack', seq, ok: true, version: ++version })
    }
    await Promise.all(chains)
    expect(edits()).toHaveLength(5)
    expect(trailingSnapshots).toEqual([fence]) // 旧输入的后继不在第三键快照上补跑
    expect(instance.isSuspended).toBe(false)
    expect(hostText).toBe(fence)
    expect(view.state.doc.toString()).toBe(fence)
  })
})

void Transaction
