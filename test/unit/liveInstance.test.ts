// @vitest-environment jsdom
// P2-02（#279）Live 实例上下文契约：主正文提炼出的最小可复用入口。
// - 两个实例并存：选区、滚动、编辑派发目标与释放互不影响；销毁一个
//   不释放另一份编辑器（票据验收第 2 条）。
// - 实例依赖经构造注入（出站 / 持久化时机 / 资源来源 / 模式门控），
//   不默认读取 this.view 或唯一全局编辑器/桥状态（验收第 4 条的失败
//   契约：改造前不存在该入口，本文件导入即红）。
// - 主正文走新入口后：根面板只创建一套 chrome 与单份编辑器，一次输入
//   只派发一笔 edit.request（不重复注册监听/双重消费，验收第 3 条）。
import { afterEach, describe, expect, it } from 'vitest'
import { EditorSelection } from '@codemirror/state'
import { LiveEditorInstance, type LiveEditorInstanceDeps } from '../../src/webview/liveInstance'
import { addonInstanceIdField } from '../../src/webview/addonViewIdentity'
import { WebviewSyncController, type VsCodeBridge } from '../../src/webview/syncController'
import { ImageResourceManager } from '../../src/webview/imageResource'
import type { WebviewToHost } from '../../src/shared/protocol'

if (typeof Range !== 'undefined' && Range.prototype.getClientRects === undefined) {
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList
}

function makeDeps(sent: WebviewToHost[], persistCount: { n: number } = { n: 0 }): LiveEditorInstanceDeps {
  return {
    send: (message) => sent.push(message),
    persistState: () => {
      persistCount.n += 1
    },
    images: new ImageResourceManager({
      isDirectSrc: () => false,
      requestHost: () => {},
    }),
    isLiveActive: () => true,
    initialDark: false,
  }
}

/** 挂一个实例到独立容器并完成会话绑定 + 全文装载（init 等价路径） */
function mountInstance(
  sent: WebviewToHost[],
  sessionId: string,
  text: string,
  persistCount?: { n: number },
): { instance: LiveEditorInstance; host: HTMLElement } {
  const host = document.createElement('div')
  document.body.appendChild(host)
  const instance = new LiveEditorInstance(host, makeDeps(sent, persistCount))
  instance.setSession(sessionId, `file:///${sessionId}.md`)
  instance.handleFullSync(1, text, {})
  return { instance, host }
}

function editRequests(sent: readonly WebviewToHost[]) {
  return sent.filter((m) => m.kind === 'edit.request') as Extract<WebviewToHost, { kind: 'edit.request' }>[]
}

afterEach(() => {
  document.body.innerHTML = ''
})

describe('图片落盘回包只能替换粘贴时的目标', () => {
  it.each(['选区', '文本', '会话', '文档 URI', 'IME'])('等待宿主时%s变化：保留当前输入且释放在途请求', (change) => {
    const sent: WebviewToHost[] = []
    const { instance } = mountInstance(sent, 'a', 'hello')
    try {
      const view = instance.view!
      view.dispatch({ selection: { anchor: 5 } })
      expect(instance.pasteImageFromTest({ mime: 'image/png', dataBase64: 'AAAA' })).toBe(true)
      expect(instance.hasHibernateInput()).toBe(true)
      if (change === '选区') view.dispatch({ selection: { anchor: 1, head: 4 } })
      if (change === '文本') instance.handleDocChanged({ kind: 'doc.changed', version: 2, origin: 'external',
        changes: [{ offset: 0, length: 1, text: 'H' }] })
      if (change === '会话') instance.setSession('b', 'file:///a.md')
      if (change === '文档 URI') instance.setSession('a', 'file:///b.md')
      if (change === 'IME') view.contentDOM.dispatchEvent(new CompositionEvent('compositionstart'))
      const { doc, selection } = view.state
      instance.handleImagePasteResult({ kind: 'image.paste.result', reqId: 1, ok: true, markdown: '![a](a.png)' })
      expect(view.state.doc.toString()).toBe(doc.toString())
      expect(view.state.selection.eq(selection)).toBe(true)
      expect(editRequests(sent)).toHaveLength(0)
      if (change !== 'IME') expect(instance.hasHibernateInput()).toBe(false)
    } finally { instance.destroy() }
  })
})

describe('Live 实例上下文：两实例并存互不影响（#279 验收 2）', () => {
  it('编辑意图只派发给所属实例的目标会话，另一实例文本不动', () => {
    const sentA: WebviewToHost[] = []
    const sentB: WebviewToHost[] = []
    const persistA = { n: 0 }
    const a = mountInstance(sentA, 'sess-a', 'alpha', persistA).instance
    const b = mountInstance(sentB, 'sess-b', 'beta').instance

    a.view!.dispatch({ changes: { from: 5, insert: 'X' } })

    const reqs = editRequests(sentA)
    expect(reqs).toHaveLength(1)
    expect(reqs[0]!.sessionId).toBe('sess-a')
    expect(reqs[0]!.changes).toEqual([{ offset: 5, length: 0, text: 'X' }])
    expect(editRequests(sentB)).toHaveLength(0)
    expect(b.view!.state.doc.toString()).toBe('beta')
    // 实例不落全局桥状态：seq 推进经 deps.persistState 透出时机
    expect(persistA.n).toBeGreaterThan(0)
  })

  it('外部增量只应用到所属实例文档', () => {
    const sentA: WebviewToHost[] = []
    const sentB: WebviewToHost[] = []
    const a = mountInstance(sentA, 'sess-a', 'alpha').instance
    const b = mountInstance(sentB, 'sess-b', 'beta').instance

    b.handleDocChanged({ kind: 'doc.changed', version: 2, origin: 'external', changes: [{ offset: 4, length: 0, text: '!' }] })

    expect(b.view!.state.doc.toString()).toBe('beta!')
    expect(a.view!.state.doc.toString()).toBe('alpha')
    // 外部同步零回发：不因应用增量产生新的 edit.request
    expect(editRequests(sentA)).toHaveLength(0)
    expect(editRequests(sentB)).toHaveLength(0)
  })

  it('选区与滚动互不影响', () => {
    const sentA: WebviewToHost[] = []
    const sentB: WebviewToHost[] = []
    const a = mountInstance(sentA, 'sess-a', 'alpha').instance
    const b = mountInstance(sentB, 'sess-b', 'beta').instance

    a.view!.dispatch({ selection: { anchor: 3 } })
    a.view!.scrollDOM.scrollTop = 42

    expect(a.view!.state.selection.main.head).toBe(3)
    expect(b.view!.state.selection.main.head).toBe(0)
    expect(b.view!.scrollDOM.scrollTop).toBe(0)
  })

  it('销毁一个实例不释放另一份编辑器', () => {
    const sentA: WebviewToHost[] = []
    const sentB: WebviewToHost[] = []
    const a = mountInstance(sentA, 'sess-a', 'alpha')
    const b = mountInstance(sentB, 'sess-b', 'beta')

    a.instance.destroy()

    expect(a.host.querySelector('.cm-editor')).toBeNull()
    expect(b.host.querySelector('.cm-editor')).not.toBeNull()
    // 幸存实例的编辑链路完整：dispatch → 出站仍按其会话派发
    b.instance.view!.dispatch({ changes: { from: 4, insert: 'Y' } })
    const reqs = editRequests(sentB)
    expect(reqs).toHaveLength(1)
    expect(reqs[0]!.sessionId).toBe('sess-b')
  })
})

describe('主正文走新入口：根 chrome 单份、输入不双重消费（#279 验收 1/3）', () => {
  it('控制器挂载后单套 chrome 与单份编辑器，一次输入只出一笔 edit.request', () => {
    const sent: WebviewToHost[] = []
    const bridge: VsCodeBridge = {
      postMessage: (m) => sent.push(m as WebviewToHost),
      getState: () => undefined,
      setState: () => {},
    }
    const host = document.createElement('div')
    document.body.appendChild(host)
    const c = new WebviewSyncController(bridge)
    c.mount(host)
    c.handleHostMessage({
      kind: 'init', sessionId: 's1', docUri: 'file:///main.md', version: 1, text: '正文内容',
    })

    expect(document.querySelectorAll('.cm-editor')).toHaveLength(1)
    expect(document.querySelectorAll('.vsidian-body')).toHaveLength(1)
    expect(document.querySelectorAll('.vsidian-toolbar')).toHaveLength(1)

    const before = sent.length
    c.getView()!.dispatch({ changes: { from: 2, insert: '字' } })
    const reqs = editRequests(sent.slice(before))
    expect(reqs).toHaveLength(1)
    expect(reqs[0]!.changes).toEqual([{ offset: 2, length: 0, text: '字' }])
    c.dispose()
  })
})


describe('T06 SDK 编辑面（#355）：快照/applyEdits/凭据结算', () => {
  it('快照含文本/多选区/版本/修订标记；输入与外部同步都推进修订', () => {
    const sent: WebviewToHost[] = []
    const { instance } = mountInstance(sent, 'sess-a', 'alpha')
    const snap0 = instance.snapshotForAddon()!
    expect(snap0.text).toBe('alpha')
    expect(snap0.version).toBe(1)
    expect(snap0.revision).toBeGreaterThan(0)

    instance.view!.dispatch({ selection: { anchor: 1, head: 3 } })
    instance.view!.dispatch({ changes: { from: 5, insert: 'X' } })
    const snap1 = instance.snapshotForAddon()!
    expect(snap1.text).toBe('alphaX')
    expect(snap1.revision).toBe(snap0.revision + 1)
    expect(snap1.selections[0]).toEqual({ anchor: 1, head: 3 })

    instance.handleDocChanged({ kind: 'doc.changed', version: 2, origin: 'external', changes: [{ offset: 0, length: 0, text: 'Z' }] })
    const snap2 = instance.snapshotForAddon()!
    expect(snap2.text).toBe('ZalphaX')
    expect(snap2.revision).toBe(snap1.revision + 1)
  })

  it('applyEdits 原子事务：出站携带 origin、ack ok 结算凭据（version 对位）', async () => {
    const sent: WebviewToHost[] = []
    const { instance } = mountInstance(sent, 'sess-a', 'alpha')
    const revision = instance.snapshotForAddon()!.revision
    const promise = instance.applyAddonEdit({
      request: { revision, changes: [{ offset: 0, length: 0, text: 'Hi ' }], selection: { anchor: 3, head: 3 } },
      origins: [{ addonId: 'pub.addon', opId: 'op-1', undo: 'atomic' }],
    })
    const reqs = editRequests(sent)
    expect(reqs).toHaveLength(1)
    expect(reqs[0]!.origin).toEqual({ addonId: 'pub.addon', opId: 'op-1', undo: 'atomic' })
    expect(instance.view!.state.doc.toString()).toBe('Hi alpha')
    expect(instance.view!.state.selection.main.head).toBe(3)
    instance.handleEditAck({ kind: 'edit.ack', seq: reqs[0]!.seq, ok: true, version: 2 })
    const result = await promise
    expect(result).toEqual({ ok: true, credential: { opId: 'op-1', version: 2 } })
  })

  it('多范围一笔 = 一笔 edit.request（一个 origin）', async () => {
    const sent: WebviewToHost[] = []
    const { instance } = mountInstance(sent, 'sess-a', 'abcdef')
    const revision = instance.snapshotForAddon()!.revision
    const promise = instance.applyAddonEdit({
      request: { revision, changes: [{ offset: 0, length: 1, text: 'X' }, { offset: 5, length: 1, text: 'Y' }] },
      origins: [{ addonId: 'pub.addon', opId: 'op-m', undo: 'atomic' }],
    })
    const reqs = editRequests(sent)
    expect(reqs).toHaveLength(1)
    expect(reqs[0]!.changes).toHaveLength(2)
    instance.handleEditAck({ kind: 'edit.ack', seq: reqs[0]!.seq, ok: true, version: 2 })
    expect((await promise).ok).toBe(true)
  })

  it('applyEdits selection 数组形态：多 ranges 同事务回设不坍缩（#498）', async () => {
    const sent: WebviewToHost[] = []
    const { instance } = mountInstance(sent, 'sess-a', 'abcdef')
    const revision = instance.snapshotForAddon()!.revision
    const promise = instance.applyAddonEdit({
      request: {
        revision,
        changes: [{ offset: 0, length: 0, text: 'X' }, { offset: 6, length: 0, text: 'Y' }],
        selection: [{ anchor: 1, head: 1 }, { anchor: 8, head: 8 }],
      },
      origins: [{ addonId: 'pub.addon', opId: 'op-mr', undo: 'atomic' }],
    })
    const reqs = editRequests(sent)
    expect(reqs).toHaveLength(1)
    expect(instance.view!.state.doc.toString()).toBe('XabcdefY')
    // 多 ranges 各就各位（文本事务与选区同笔原子生效，不坍缩为单光标）
    expect(instance.view!.state.selection.ranges.map((r) => [r.anchor, r.head])).toEqual([[1, 1], [8, 8]])
    // mainIndex 对齐 setSelectionForAddon 的 0 起始语义
    expect(instance.view!.state.selection.mainIndex).toBe(0)
    instance.handleEditAck({ kind: 'edit.ack', seq: reqs[0]!.seq, ok: true, version: 2 })
    expect((await promise).ok).toBe(true)
  })

  it('applyEdits selection 数组形态逐 range 边界校验：越界拒绝 invalid-request（#498）', async () => {
    const sent: WebviewToHost[] = []
    const { instance } = mountInstance(sent, 'sess-a', 'abcdef')
    const revision = instance.snapshotForAddon()!.revision
    // growth=2：offset 8 合法（6+2），offset 9 越界
    const bad = await instance.applyAddonEdit({
      request: {
        revision,
        changes: [{ offset: 0, length: 0, text: 'X' }, { offset: 6, length: 0, text: 'Y' }],
        selection: [{ anchor: 1, head: 1 }, { anchor: 9, head: 9 }],
      },
      origins: [{ addonId: 'pub.addon', opId: 'op-mb', undo: 'atomic' }],
    })
    expect(bad).toEqual({ ok: false, reason: 'invalid-request' })
    // 空数组同样拒绝（EditorSelection.create 要求非空，对齐 setSelection）
    const empty = await instance.applyAddonEdit({
      request: { revision, changes: [{ offset: 0, length: 0, text: 'X' }], selection: [] },
      origins: [{ addonId: 'pub.addon', opId: 'op-me', undo: 'atomic' }],
    })
    expect(empty).toEqual({ ok: false, reason: 'invalid-request' })
    expect(editRequests(sent)).toHaveLength(0)
  })

  it('applyEdits 零文本变更 + 数组 selection：本地原子应用、不出站（#498）', async () => {
    const sent: WebviewToHost[] = []
    const { instance } = mountInstance(sent, 'sess-a', 'abcdef')
    const revision = instance.snapshotForAddon()!.revision
    const zero = await instance.applyAddonEdit({
      request: { revision, changes: [], selection: [{ anchor: 1, head: 1 }, { anchor: 3, head: 4 }] },
      origins: [{ addonId: 'pub.addon', opId: 'op-za', undo: 'atomic' }],
    })
    expect(zero.ok).toBe(true)
    expect(editRequests(sent)).toHaveLength(0) // 零文本变更不出站
    expect(instance.view!.state.selection.ranges.map((r) => [r.anchor, r.head])).toEqual([[1, 1], [3, 4]])
  })

  it('旧快照拒绝 stale-snapshot；非法边界拒绝 invalid-request；零变更直接凭据', async () => {
    const sent: WebviewToHost[] = []
    const { instance } = mountInstance(sent, 'sess-a', 'alpha')
    const stale = instance.snapshotForAddon()!.revision
    instance.view!.dispatch({ changes: { from: 0, insert: 'u' } })
    const req0 = editRequests(sent)[0]!
    instance.handleEditAck({ kind: 'edit.ack', seq: req0.seq, ok: true, version: 2 })
    const staleResult = await instance.applyAddonEdit({
      request: { revision: stale, changes: [{ offset: 0, length: 0, text: 'x' }] },
      origins: [{ addonId: 'pub.addon', opId: 'op-s', undo: 'atomic' }],
    })
    expect(staleResult).toEqual({ ok: false, reason: 'stale-snapshot' })

    const revision = instance.snapshotForAddon()!.revision
    const bad = await instance.applyAddonEdit({
      request: { revision, changes: [{ offset: 99, length: 0, text: 'x' }] },
      origins: [{ addonId: 'pub.addon', opId: 'op-b', undo: 'atomic' }],
    })
    expect(bad).toEqual({ ok: false, reason: 'invalid-request' })
    expect(editRequests(sent)).toHaveLength(1)

    const zero = await instance.applyAddonEdit({
      request: { revision, changes: [], selection: { anchor: 1, head: 1 } },
      origins: [{ addonId: 'pub.addon', opId: 'op-z', undo: 'atomic' }],
    })
    expect(zero.ok).toBe(true)
    expect(editRequests(sent)).toHaveLength(1) // 零文本变更不出站
    expect(instance.view!.state.selection.main.head).toBe(1)
  })

  it('业务拒绝（history-boundary）：凭据拒绝、本地回滚、不进暂停', async () => {
    const sent: WebviewToHost[] = []
    const { instance } = mountInstance(sent, 'sess-a', 'alpha')
    const revision = instance.snapshotForAddon()!.revision
    const promise = instance.applyAddonEdit({
      request: { revision, changes: [{ offset: 0, length: 0, text: 'X' }] },
      origins: [{ addonId: 'pub.addon', opId: 'op-h', undo: 'joinPrevious' }],
    })
    const req = editRequests(sent)[0]!
    instance.handleEditAck({
      kind: 'edit.ack', seq: req.seq, ok: false, reason: 'conflict', version: 1, text: 'alpha',
      originRejection: 'history-boundary',
    })
    expect(await promise).toEqual({ ok: false, reason: 'history-boundary' })
    expect(instance.view!.state.doc.toString()).toBe('alpha')
    instance.view!.dispatch({ changes: { from: 5, insert: '!' } })
    expect(editRequests(sent)).toHaveLength(2)
  })

  it('暂停拒绝 applyEdits（suspended）', async () => {
    const sent: WebviewToHost[] = []
    const { instance } = mountInstance(sent, 'sess-a', 'alpha')
    instance.view!.dispatch({ changes: { from: 5, insert: 'X' } })
    const req0 = editRequests(sent)[0]!
    instance.handleEditAck({ kind: 'edit.ack', seq: req0.seq, ok: false, reason: 'conflict', version: 1, text: 'alphaX' })
    const revision = instance.snapshotForAddon()!.revision
    const rejected = await instance.applyAddonEdit({
      request: { revision, changes: [{ offset: 0, length: 0, text: 'Y' }] },
      origins: [{ addonId: 'pub.addon', opId: 'op-p', undo: 'atomic' }],
    })
    expect(rejected).toEqual({ ok: false, reason: 'suspended' })
    instance.destroy()
    expect(instance.snapshotForAddon()).toBeNull()
  })

  it('destroy 终结在途凭据；setSelection/reveal 零出站', async () => {
    const sent: WebviewToHost[] = []
    const { instance } = mountInstance(sent, 'sess-a', 'alpha')
    const revision = instance.snapshotForAddon()!.revision
    const promise = instance.applyAddonEdit({
      request: { revision, changes: [{ offset: 0, length: 0, text: 'X' }] },
      origins: [{ addonId: 'pub.addon', opId: 'op-d', undo: 'atomic' }],
    })
    instance.destroy()
    expect(await promise).toEqual({ ok: false, reason: 'view-disposed' })

    const { instance: alive } = mountInstance(sent, 'sess-b', 'beta')
    expect(alive.setSelectionForAddon([{ anchor: 2, head: 2 }])).toBe(true)
    expect(alive.setSelectionForAddon([{ anchor: 99, head: 99 }])).toBe(false)
    expect(alive.revealForAddon(2)).toBe(true)
    expect(alive.revealForAddon(-1)).toBe(false)
    expect(editRequests(sent).filter((r) => r.sessionId === 'sess-b')).toHaveLength(0)
  })

  it('暂缓窗口的同组未提交合并：atomic 开新段、joinPrevious 并入同段成一笔数组 origin', async () => {
    const sent: WebviewToHost[] = []
    const { instance } = mountInstance(sent, 'sess-a', 'alpha')
    // 制造暂缓窗口：组合中输入（暂缓集非空、deferredLocal 在场）
    instance.view!.contentDOM.dispatchEvent(new CompositionEvent('compositionstart'))
    instance.view!.dispatch({ changes: { from: 5, insert: 'U' } })
    // SDK atomic 提交落在暂缓段（不并入用户输入段）
    const revA = instance.snapshotForAddon()!.revision
    const promiseA = instance.applyAddonEdit({
      request: { revision: revA, changes: [{ offset: 0, length: 0, text: 'A' }] },
      origins: [{ addonId: 'pub.addon', opId: 'op-a', undo: 'atomic' }],
    })
    // SDK joinPrevious 提交：并入同组段（合并笔）
    const revB = instance.snapshotForAddon()!.revision
    const promiseB = instance.applyAddonEdit({
      request: { revision: revB, changes: [{ offset: 1, length: 0, text: 'B' }] },
      origins: [{ addonId: 'pub.addon', opId: 'op-b', undo: 'joinPrevious' }],
    })
    expect(editRequests(sent)).toHaveLength(0) // 暂缓窗口：都未出站
    // 组合结束 → flush：段序出站（队首用户段先出，ack 后合并段出站）
    instance.view!.contentDOM.dispatchEvent(new CompositionEvent('compositionend'))
    await new Promise((r) => setTimeout(r, 60))
    const reqs = editRequests(sent)
    expect(reqs.length).toBeGreaterThanOrEqual(1)
    expect(reqs[0]!.origin).toBeUndefined() // 组合期用户输入段（无来源）
    instance.handleEditAck({ kind: 'edit.ack', seq: reqs[0]!.seq, ok: true, version: 2 })
    await new Promise((r) => setTimeout(r, 30))
    const merged = editRequests(sent).find((r) => Array.isArray(r.origin))
    expect(merged).toBeDefined()
    expect(merged!.origin).toEqual([
      { addonId: 'pub.addon', opId: 'op-a', undo: 'atomic' },
      { addonId: 'pub.addon', opId: 'op-b', undo: 'joinPrevious' },
    ])
    instance.handleEditAck({ kind: 'edit.ack', seq: merged!.seq, ok: true, version: 3 })
    expect((await promiseA).ok).toBe(true)
    expect((await promiseB).ok).toBe(true)
  })

  it('合并笔会净抵消时拆笔写回，保留各自来源并按同组结算', async () => {
    const sent: WebviewToHost[] = []
    const { instance } = mountInstance(sent, 'sess-a', 'a')
    try {
      instance.view!.dispatch({ changes: { from: 1, insert: 'xy' } })
      const rawEdit = editRequests(sent)[0]!
      const added = instance.applyAddonEdit({
        request: { revision: instance.snapshotForAddon()!.revision, changes: [{ offset: 2, length: 0, text: '-' }] },
        origins: [{ addonId: 'pub.addon', opId: 'op-add', undo: 'atomic' }],
      })
      const removed = instance.applyAddonEdit({
        request: { revision: instance.snapshotForAddon()!.revision, changes: [{ offset: 2, length: 1, text: '' }] },
        origins: [{ addonId: 'pub.addon', opId: 'op-remove', undo: 'joinPrevious' }],
      })
      expect(editRequests(sent)).toHaveLength(1)
      instance.handleEditAck({ kind: 'edit.ack', seq: rawEdit.seq, ok: true, version: 2 })
      expect(editRequests(sent)).toHaveLength(2)
      const add = editRequests(sent)[1]!
      expect(add).toMatchObject({
        changes: [{ offset: 2, length: 0, text: '-' }],
        origin: { addonId: 'pub.addon', opId: 'op-add', undo: 'atomic' },
      })
      instance.handleEditAck({ kind: 'edit.ack', seq: add.seq, ok: true, version: 3 })
      const remove = editRequests(sent)[2]!
      expect(remove).toMatchObject({
        changes: [{ offset: 2, length: 1, text: '' }],
        origin: { addonId: 'pub.addon', opId: 'op-remove', undo: 'joinPrevious' },
      })
      instance.handleEditAck({ kind: 'edit.ack', seq: remove.seq, ok: true, version: 4 })
      expect(instance.snapshotForAddon()).toMatchObject({ text: 'axy', version: 4 })
      expect(await Promise.all([added, removed])).toEqual([
        { ok: true, credential: { opId: 'op-add', version: 3 } },
        { ok: true, credential: { opId: 'op-remove', version: 4 } },
      ])
    } finally {
      instance.destroy()
    }
  })

  it('跨组件 joinPrevious 不并入他组段：逐段独立出站（同组件约束）', async () => {
    const sent: WebviewToHost[] = []
    const { instance } = mountInstance(sent, 'sess-a', 'alpha')
    instance.view!.contentDOM.dispatchEvent(new CompositionEvent('compositionstart'))
    instance.view!.dispatch({ changes: { from: 5, insert: 'U' } })
    const revA = instance.snapshotForAddon()!.revision
    const promiseA = instance.applyAddonEdit({
      request: { revision: revA, changes: [{ offset: 0, length: 0, text: 'A' }] },
      origins: [{ addonId: 'pub.addon', opId: 'op-a', undo: 'atomic' }],
    })
    // 他组件 joinPrevious：不得并入 pub.addon 组首段
    const revB = instance.snapshotForAddon()!.revision
    const promiseB = instance.applyAddonEdit({
      request: { revision: revB, changes: [{ offset: 1, length: 0, text: 'B' }] },
      origins: [{ addonId: 'pub.other', opId: 'op-b', undo: 'joinPrevious' }],
    })
    const promiseC = instance.applyAddonEdit({
      request: { revision: instance.snapshotForAddon()!.revision, changes: [{ offset: 2, length: 0, text: 'C' }] },
      origins: [{ addonId: 'pub.other', opId: 'op-c', undo: 'joinPrevious' }],
    })
    instance.view!.contentDOM.dispatchEvent(new CompositionEvent('compositionend'))
    await new Promise((r) => setTimeout(r, 60))
    const reqs = editRequests(sent)
    expect(reqs[0]!.origin).toBeUndefined()
    instance.handleEditAck({ kind: 'edit.ack', seq: reqs[0]!.seq, ok: true, version: 2 })
    await new Promise((r) => setTimeout(r, 30))
    // 段序串行：atomic 段先出站，ack 后 joinPrevious 段再出（两笔独立）
    const first = editRequests(sent).filter((r) => r.origin !== undefined)
    expect(first).toHaveLength(1)
    expect(first[0]!.origin).toEqual({ addonId: 'pub.addon', opId: 'op-a', undo: 'atomic' })
    instance.handleEditAck({ kind: 'edit.ack', seq: first[0]!.seq, ok: true, version: 3 })
    await new Promise((r) => setTimeout(r, 30))
    const second = editRequests(sent).filter((r) => r.origin !== undefined)
    expect(second).toHaveLength(2)
    expect(second[1]!.origin).toEqual({ addonId: 'pub.other', opId: 'op-b', undo: 'joinPrevious' })
    instance.handleEditAck({ kind: 'edit.ack', seq: second[1]!.seq, ok: true, version: 4 })
    // B 是跨组件的独立并组请求，不是可带数组 origin 的原子组首。
    const third = editRequests(sent)[3]!
    expect(third.origin).toEqual({ addonId: 'pub.other', opId: 'op-c', undo: 'joinPrevious' })
    instance.handleEditAck({ kind: 'edit.ack', seq: third.seq, ok: true, version: 5 })
    expect((await promiseA).ok).toBe(true)
    expect((await promiseB).ok).toBe(true)
    expect((await promiseC).ok).toBe(true)
  })

  it.each(['确认', '拒绝'] as const)('暂缓的原子修饰与随后键入分开写回：宿主%s首笔修饰', async (result) => {
    const sent: WebviewToHost[] = []
    const { instance } = mountInstance(sent, 'sess-a', '·')
    const typeDot = () => instance.view!.dispatch({
      changes: { from: 1, insert: '·' }, selection: { anchor: 2 }, userEvent: 'input.type',
    })
    const convert = (opId: string, length: number, text: string, head: number) => instance.applyAddonEdit({
      request: {
        revision: instance.snapshotForAddon()!.revision,
        changes: [{ offset: 0, length, text }], selection: { anchor: head, head },
      },
      origins: [{ addonId: 'pub.addon', opId, undo: 'atomic' }],
    })

    typeDot()
    const first = editRequests(sent)[0]!
    const inline = convert('op-inline', 2, '``', 1)
    typeDot()
    const block = convert('op-block', 3, '```\n```', 3)
    try {
      expect(editRequests(sent)).toHaveLength(1)
      instance.handleEditAck({ kind: 'edit.ack', seq: first.seq, ok: true, version: 2 })
      const inlineEdit = editRequests(sent)[1]!
      expect(inlineEdit.changes).toEqual([{ offset: 0, length: 2, text: '``' }])
      expect(inlineEdit.origin).toMatchObject({ opId: 'op-inline', undo: 'atomic' })
      if (result === '拒绝') {
        instance.handleEditAck({ kind: 'edit.ack', seq: inlineEdit.seq, ok: false, reason: 'error', version: 2, text: '··' })
        expect(await inline).toEqual({ ok: false, reason: 'error' })
        expect(await block).toEqual({ ok: false, reason: 'suspended' })
        expect(editRequests(sent)).toHaveLength(2)
        expect(instance.snapshotForAddon()?.text).toBe('```\n```')
        expect(sent.filter((m) => m.kind === 'conflict.report').at(-1)).toMatchObject({ text: '```\n```' })
        return
      }
      instance.handleEditAck({ kind: 'edit.ack', seq: inlineEdit.seq, ok: true, version: 3 })
      const rawDot = editRequests(sent)[2]!
      expect(rawDot.changes).toEqual([{ offset: 1, length: 0, text: '·' }])
      expect(rawDot.origin).toBeUndefined()
      instance.handleEditAck({ kind: 'edit.ack', seq: rawDot.seq, ok: true, version: 4 })
      const blockEdit = editRequests(sent)[3]!
      expect(blockEdit.changes).toEqual([{ offset: 0, length: 3, text: '```\n```' }])
      expect(blockEdit.origin).toMatchObject({ opId: 'op-block', undo: 'atomic' })
      instance.handleEditAck({ kind: 'edit.ack', seq: blockEdit.seq, ok: true, version: 5 })
      expect(await inline).toMatchObject({ ok: true, credential: { opId: 'op-inline', version: 3 } })
      expect(await block).toMatchObject({ ok: true, credential: { opId: 'op-block', version: 5 } })
    } finally {
      instance.destroy()
    }
  })
})

describe('#426 实例身份 field（view → instanceId 反查基座）', () => {
  it('setAddonBehaviorIdentity 把实例 ID 写进 view state；注册前为 null', () => {
    const sent: WebviewToHost[] = []
    const { instance } = mountInstance(sent, 'sess-identity', '# 标题\n\n正文')
    // 注册前：身份未知（null——SDK 反查面据此判「非平台实例或未注册」）
    expect(instance.view!.state.field(addonInstanceIdField, false)).toBeNull()
    instance.setAddonBehaviorIdentity('main')
    expect(instance.view!.state.field(addonInstanceIdField, false)).toBe('main')
    // 重复告知以新代旧（实例重建场景的注册方口径）
    instance.setAddonBehaviorIdentity('embed:h1')
    expect(instance.view!.state.field(addonInstanceIdField, false)).toBe('embed:h1')
  })

  it('实例销毁后再告知身份不抛错（view 不在场只写内存字段，不 dispatch）', () => {
    const sent: WebviewToHost[] = []
    const { instance } = mountInstance(sent, 'sess-identity-destroy', '# T\n')
    instance.destroy()
    expect(() => instance.setAddonBehaviorIdentity('main')).not.toThrow()
  })
})

describe('#495 多选区 IME 定稿光标补偿', () => {
  /** 模拟一次 IME 组合定稿（jsdom 手法对齐 CM6 官方 domchange 组合用例与
   *  easy-typing #47 探针）：组合开始 → DOM 在主光标处插入定稿文本 → DOM
   *  selection 停组合起点（真实 IME 后续键形态——applyDOMChange 的
   *  sameSelPos 检查命中、mainSel 缺席，主副光标都不前进）→ 组合结束。
   *  等待窗覆盖 MutationObserver flush 与 CM6 观察轮询 */
  async function simulateImeCommit(instance: LiveEditorInstance, text: string): Promise<void> {
    const view = instance.view!
    const dom = view.contentDOM
    const mainPos = view.state.selection.main.to
    const { node, offset } = view.domAtPos(mainPos)
    const sel = document.getSelection()!
    if (node.nodeType !== 3) throw new Error(`domAtPos -> 非 ${mainPos} 文本节点`)
    const textNode = node as Text
    sel.collapse(textNode, offset)
    dom.dispatchEvent(new CompositionEvent('compositionstart', { data: '' }))
    textNode.textContent = textNode.textContent!.slice(0, offset) + text + textNode.textContent!.slice(offset)
    sel.collapse(textNode, offset)
    await new Promise((r) => setTimeout(r, 30))
    dom.dispatchEvent(new CompositionEvent('compositionend', { data: text }))
    await new Promise((r) => setTimeout(r, 30))
  }

  it('双光标连续三次组合定稿：各光标随输入前进、文本广播两行各自累积', async () => {
    const sent: WebviewToHost[] = []
    const { instance } = mountInstance(sent, 'sess-mc', '- 句一：今天天气很好\n- 句二：他问了一')
    // 双光标：句一末（11）与句二末（21）
    instance.view!.dispatch({ selection: EditorSelection.create([
      EditorSelection.range(11, 11),
      EditorSelection.range(21, 21),
    ], 0) })
    for (let round = 0; round < 3; round++) {
      await simulateImeCommit(instance, '。')
    }
    const state = instance.view!.state
    // 修复语义：广播插入两行各自累积 3 枚句号，双光标各随最后一枚前进。
    // 句二末坐标含句一三轮插入的累计平移（24 + 3）
    expect(state.doc.toString()).toBe('- 句一：今天天气很好。。。\n- 句二：他问了一。。。')
    expect(state.selection.ranges.map((r) => r.head)).toEqual([14, 27])
  })

  it('单光标组合定稿不介入：行为保持（补偿面收窄到多选区广播分支）', async () => {
    const sent: WebviewToHost[] = []
    const { instance } = mountInstance(sent, 'sess-sc', '今天天气很好')
    instance.view!.dispatch({ selection: { anchor: 6 } }) // '好' 后
    for (let round = 0; round < 2; round++) {
      await simulateImeCommit(instance, '。')
    }
    // 单光标路径不经广播分支（jsdom 下 view 未聚焦 → DOM 选区读回缺席 →
    // CM6 以默认选区的 map 映射落位）：本用例钉住「不因补偿引入异常」，
    // 光标精确落点不钉（单光标无补偿介入，行为归属 CM6 既有语义）
    const text = instance.view!.state.doc.toString()
    expect(text).toBe('今天天气很好。。')
    expect(instance.view!.state.selection.ranges).toHaveLength(1)
  })
})

describe('全文替换的选区归一：CM6 反向映射 Range 不滞留', () => {
  it('跨行选区被全文替换吞没后，handleFullSync 不留下 from > to 的反向 Range', () => {
    const sent: WebviewToHost[] = []
    // 长文档上跨行选区 → 全文替换为更短文档：CM6 自动映射把 anchor/head
    // 贴到新文本两缘（anchor 贴右缘、head 贴左缘），产出 from > to 的
    // 反向 Range；反向 Range 滞留 selection 会让后续纯选区事务的增量
    // 重扫拿到倒置行区间（liveDecorations 崩溃链）。replaceDoc 显式带
    // 归一后的映射选区，杜绝滞留。
    const { instance } = mountInstance(sent, 'sess-reversed', 'a'.repeat(80))
    instance.view!.dispatch({ selection: { anchor: 4, head: 60 } })
    instance.handleFullSync(2, 'b\n\nc\n', {})
    const ranges = instance.view!.state.selection.ranges
    expect(ranges.length).toBeGreaterThan(0)
    expect(ranges.every((r) => r.from <= r.to), JSON.stringify(ranges.map((r) => [r.from, r.to])))
      .toBe(true)
  })
})

describe('隐藏态视口防膨胀：!inView 下全文替换与大范围外部变更不整篇挂载', () => {
  function makeLines(count: number, prefix: string): string {
    return Array.from({ length: count }, (_, i) => `${prefix} ${i + 1}`).join('\n')
  }

  function enterHiddenState(instance: LiveEditorInstance, host: HTMLElement): void {
    host.style.display = 'none'
    // 驱动一次同步测量：jsdom 下 display:none / 0×0 布局会把 CM6 viewState.inView 置为 false
    const view = instance.view! as unknown as {
      measure(force?: boolean): void
      inView: boolean
    }
    view.measure(true)
    expect(view.inView).toBe(false)
  }

  it('!inView 下 handleFullSync 替换为 4097 行长围栏时，隐藏 Live 视口与挂载 DOM 保持有界', () => {
    const sent: WebviewToHost[] = []
    const doc4096 = ['```tcl', makeLines(4096, '# filler'), '```'].join('\n')
    const doc4097 = ['```tcl', makeLines(4097, '# filler'), '```'].join('\n')
    const { instance, host } = mountInstance(sent, 'sess-hidden-full', doc4096)

    enterHiddenState(instance, host)
    instance.handleFullSync(2, doc4097, {})

    const view = instance.view!
    expect(view.state.doc.lines).toBe(4099)
    expect(view.viewport.to - view.viewport.from).toBeLessThan(view.state.doc.length)
    expect(host.querySelectorAll('.cm-line').length).toBeLessThan(300)
  })

  it('!inView 下大范围外部 doc.changed 替换为 4000 行时，挂载 DOM 同样保持有界', () => {
    const sent: WebviewToHost[] = []
    const { instance, host } = mountInstance(sent, 'sess-hidden-delta', 'seed line 1\nseed line 2')

    enterHiddenState(instance, host)
    const hugeInsert = makeLines(4000, 'external line')
    instance.handleDocChanged({
      kind: 'doc.changed',
      version: 2,
      origin: 'external',
      changes: [{ offset: 0, length: instance.view!.state.doc.length, text: hugeInsert }],
    })

    const view = instance.view!
    expect(view.state.doc.lines).toBe(4000)
    expect(view.viewport.to - view.viewport.from).toBeLessThan(view.state.doc.length)
    expect(host.querySelectorAll('.cm-line').length).toBeLessThan(300)
  })

  it('!inView 下短文档常规小改不破坏全文同步与视口范围', () => {
    const sent: WebviewToHost[] = []
    const { instance, host } = mountInstance(sent, 'sess-hidden-small', 'line 1\nline 2\nline 3')

    enterHiddenState(instance, host)
    instance.handleDocChanged({
      kind: 'doc.changed',
      version: 2,
      origin: 'external',
      changes: [{ offset: 7, length: 6, text: 'line two' }],
    })

    const view = instance.view!
    expect(view.state.doc.toString()).toBe('line 1\nline two\nline 3')
    expect(host.querySelectorAll('.cm-line').length).toBe(3)
  })
})
