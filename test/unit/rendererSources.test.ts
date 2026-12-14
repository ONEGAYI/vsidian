// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import type { EditorView } from '@codemirror/view'
import { RendererSources, type RendererFrame } from '../../src/webview/rendererSources'
import { extractFenceSpansFromText } from '../../src/shared/markdownDoc'
import type { RendererRequest } from '../../src/shared/rendererReferences'

describe('#796 公开页面来源是绑定原对象、组件、代次与本次实例的能力', () => {
  function fixture() {
    const outbound: RendererRequest[] = []
    const bridge = new RendererSources(m => outbound.push(m))
    const container = document.body.appendChild(document.createElement('div'))
    let active = true
    const frame: RendererFrame = () => ({ current: () => active, text: () => '~~~chart\n./file\n~~~',
      target: { kind: 'reading', occurrence: 'B' }, version: 1 })
    const lease = bridge.create('foo/bar', 2, 'chart', './file', 'reading', frame, container, () => true, vi.fn())
    const sdk = bridge.forAddon('foo', 2, () => true)
    return { outbound, bridge, container, lease, sdk, expire: () => { active = false } }
  }

  it('定位只认本次 Live 的按钮手势和当前挂点，行号从围栏正文起算，不落到同码邻居或引用前缀', () => {
    const text = '~~~chart\nA\nBB\n~~~\n\n> ~~~chart\n> A\n> BB\n> ~~~'
    const element = document.body.appendChild(document.createElement('div'))
    const bridge = new RendererSources(vi.fn())
    const view = { dispatch: vi.fn(), focus: vi.fn() }
    let pos = text.indexOf('> ~~~chart')
    const frame: RendererFrame = () => ({ current: () => true, text: () => text, target: { kind: 'main' },
      version: 1, position: () => pos, view: view as unknown as EditorView })
    const lease = bridge.create('foo/bar', 2, 'chart', 'A\nBB', 'live', frame, element, () => true, vi.fn())
    const click = (target: HTMLElement = element) => {
      const event = { isTrusted: true, type: 'click', composedPath: () => [target] } as unknown as Event
      bridge.capture(event)
      return event
    }
    expect(lease.revealLine).toBeTypeOf('function')
    const reveal = lease.revealLine!
    for (const line of [0, -1, 1.5, 3, NaN]) expect(reveal(line, click())).toBe(false)
    expect(reveal(2, new MouseEvent('click'))).toBe(false)
    expect(reveal(2, click(document.body))).toBe(false)
    expect(view.dispatch).not.toHaveBeenCalled()
    const gesture = click()
    expect(reveal(2, gesture)).toBe(true)
    expect(view.dispatch).toHaveBeenCalledWith({ selection: { anchor: text.lastIndexOf('BB') }, scrollIntoView: true })
    expect(view.focus).toHaveBeenCalledOnce()
    expect(reveal(2, gesture)).toBe(false)
    pos++
    expect(reveal(1, click())).toBe(false)
    pos = 0
    lease.release()
    expect(reveal(1, click())).toBe(false)
    expect(view.dispatch).toHaveBeenCalledOnce()
    expect(fixture().lease.revealLine).toBeUndefined()
    element.remove()
  })

  it('空来源、形似对象、跨组件、过期、模拟授权均不出站', async () => {
    const { outbound, lease, sdk, bridge, expire } = fixture()
    const { source } = lease
    expect(await sdk.read(null!, './file')).toEqual({ status: 'no-source' })
    expect(await sdk.query({ ...source }, './file')).toEqual({ status: 'expired' })
    expect(await bridge.forAddon('evil', 2, () => true).read(source, './file')).toEqual({ status: 'expired' })
    expect(await bridge.forAddon('foo', 3, () => true).read(source, './file')).toEqual({ status: 'expired' })
    expect(await sdk.request(source, '../other', new MouseEvent('click'))).toEqual({ status: 'denied' })
    expire()
    expect(await sdk.read(source, './file')).toEqual({ status: 'expired' })
    expect(outbound).toHaveLength(0)
    lease.release()
  })
  it('Live 同码围栏按挂点跟随输入，复用读回和最新行映射；取图快照、改码和撤权不跟随', async () => {
    const out: RendererRequest[] = []
    const bridge = new RendererSources(m => out.push(m))
    const refs = bridge.forAddon('foo', 2, () => true)
    const el = document.body.appendChild(document.createElement('div'))
    const view = { dispatch: vi.fn(), focus: vi.fn() } as unknown as EditorView
    const block = '~~~chart\nabc\n~~~\n'
    let doc = block + block, pos = block.length, version = 1, pending = false
    const text = vi.fn(() => doc)
    const frame: RendererFrame = () => {
      const base = version
      return { view, version, text, position: () => pos, target: { kind: 'main' },
        current: () => base === version && !pending, liveFences: extractFenceSpansFromText(doc) }
    }
    const invalidate = vi.fn()
    const lease = bridge.create('foo/bar', 2, 'chart', 'abc', 'live', frame, el, () => true, invalidate)
    const snapshot = bridge.create('foo/bar', 2, 'chart', 'abc', 'live', frame, undefined, () => true, vi.fn())
    const id = lease.source.id
    const read = refs.read(lease.source, 'data')
    await vi.waitFor(() => expect(out[0]).toMatchObject({ kind: 'rendererSource.bind',
      binding: { liveMount: true, version: 1, from: pos } }))
    bridge.receive({ kind: 'rendererSource.bound', id, token: 'ok' })
    await vi.waitFor(() => expect(out[1]?.kind).toBe('rendererSource.access'))
    pending = true
    doc = '甲\n' + doc
    pos += 2
    bridge.receive({ kind: 'rendererSource.result', id, reqId: 1, result: { status: 'allowed', data: 'QQ==' } })
    expect(await read).toMatchObject({ status: 'allowed' })
    pending = false
    version++
    bridge.settled(view)
    await Promise.resolve()
    expect(invalidate).not.toHaveBeenCalled()
    expect(snapshot.current()).toBe(false)
    const click = { isTrusted: true, type: 'click', composedPath: () => [el] } as unknown as Event
    bridge.capture(click)
    expect(lease.revealLine!(1, click)).toBe(true)
    expect(view.dispatch).toHaveBeenCalledWith({ selection: { anchor: doc.lastIndexOf('abc') }, scrollIntoView: true })
    expect(text).not.toHaveBeenCalled()
    doc = doc.slice(0, pos) + block.replace('abc', 'def')
    version++
    expect(lease.current()).toBe(false)
    bridge.receive({ kind: 'rendererSource.invalidate', id })
    expect(invalidate).toHaveBeenCalledOnce()
    expect(out.map(m => m.kind)).toEqual(['rendererSource.bind', 'rendererSource.access', 'rendererSource.release'])
    snapshot.release()
    el.remove()
  })
  it.each(['输入中首次请求', '绑定回包晚于写回', '等待时释放'])('Live 首次取缓存：%s', async scenario => {
    const out: RendererRequest[] = []
    const bridge = new RendererSources(m => out.push(m))
    const refs = bridge.forAddon('foo', 2, () => true)
    const el = document.body.appendChild(document.createElement('div'))
    const view = {} as EditorView
    let prefix = '', version = 1, pending = false
    const frame: RendererFrame = () => {
      const base = version, doc = prefix + '~~~chart\nx\n~~~'
      return { view, version, current: () => version === base && !pending, text: () => doc,
        target: { kind: 'main' }, liveFences: extractFenceSpansFromText(doc), position: () => prefix.length }
    }
    const invalidate = vi.fn()
    const lease = bridge.create('foo/bar', 2, 'chart', 'x', 'live', frame, el, () => true, invalidate)
    const { id } = lease.source
    const late = scenario === '绑定回包晚于写回'
    pending = !late
    const result = Promise.all([refs.cachePartition!(lease.source), refs.cachePartition!(lease.source)])
    await Promise.resolve()
    expect(out).toHaveLength(late ? 1 : 0)
    if (scenario === '等待时释放') lease.release()
    prefix = '甲\n'
    version++
    pending = false
    bridge.settled(view)
    await Promise.resolve()
    expect(invalidate).not.toHaveBeenCalled()
    if (late) bridge.receive({ kind: 'rendererSource.bound', id, reason: 'expired' })
    if (scenario === '等待时释放') {
      expect(await result).toEqual([undefined, undefined])
      expect(out).toEqual([])
    } else {
      await vi.waitFor(() => expect(out.at(-1)).toMatchObject({ kind: 'rendererSource.bind', id,
        binding: { version: 2, from: 2 } }))
      expect(out).toHaveLength(late ? 2 : 1)
      bridge.receive({ kind: 'rendererSource.bound', id, token: 'ok', partition: 'B' })
      expect(await result).toEqual(['B', 'B'])
      lease.release()
    }
    el.remove()
  })
  it('首次绑定在滚出视口后收到同版过期回包，立即释放暂存项且不循环重试', async () => {
    const doc = '~~~chart\nx\n~~~'
    const view = { dom: document.body } as unknown as EditorView
    const el = document.body.appendChild(document.createElement('div'))
    const send = vi.fn()
    const bridge = new RendererSources(send)
    const invalidate = vi.fn()
    const lease = bridge.create('foo/bar', 2, 'chart', 'x', 'live', () => ({
      view, version: 1, current: () => true, text: () => doc, target: { kind: 'main' },
      liveFences: extractFenceSpansFromText(doc), position: () => el.isConnected ? 0 : -1,
      offscreenPosition: () => el.isConnected ? undefined : 0,
    }), el, () => true, invalidate)
    const result = bridge.forAddon('foo', 2, () => true).cachePartition!(lease.source)
    await Promise.resolve()
    el.remove()
    expect(lease.current()).toBe(true)
    bridge.receive({ kind: 'rendererSource.bound', id: lease.source.id, reason: 'expired' })
    expect(await result).toBeUndefined()
    expect(lease.current()).toBe(false)
    expect(invalidate).toHaveBeenCalledOnce()
    expect(send).toHaveBeenCalledOnce()
  })
  it('未保存笔记的本地图形可保留，首次绑定过期则在输入落定后重试', async () => {
    const view = {} as EditorView
    const el = document.body.appendChild(document.createElement('div'))
    const doc = '~~~chart\nx\n~~~'
    for (const reason of ['no-source', 'expired'] as const) {
      let version = 1
      const bridge = new RendererSources(m => {
        if (m.kind === 'rendererSource.bind') bridge.receive({ kind: 'rendererSource.bound', id: m.id, reason })
      })
      const frame: RendererFrame = () => {
        const base = version
        return { view, version, current: () => version === base, text: () => doc, target: { kind: 'main' },
          liveFences: extractFenceSpansFromText(doc), position: () => 0 }
      }
      const invalidate = vi.fn()
      const lease = bridge.create('foo/bar', 2, 'chart', 'x', 'live', frame, el, () => true, invalidate)
      const refs = bridge.forAddon('foo', 2, () => true)
      expect(await refs.cachePartition!(lease.source)).toBeUndefined()
      expect(lease.current(), '同版本绑定已过期的挂载不能继续暂存').toBe(reason === 'no-source')
      version++
      bridge.settled(view)
      await Promise.resolve()
      expect(invalidate).toHaveBeenCalledTimes(reason === 'no-source' ? 0 : 1)
      lease.release()
    }
    el.remove()
  })
  it('读和查询复用同一来源；迟到结果不能交付，释放通知一次且旧句柄不复活', async () => {
    const { outbound, bridge, lease, sdk, expire } = fixture()
    const { source } = lease
    const change = vi.fn()
    sdk.onDidInvalidate(source, change)
    const read = sdk.read(source, './file')
    const query = sdk.query(source, './file')
    await vi.waitFor(() => expect(outbound).toHaveLength(1))
    expect(outbound[0]).toMatchObject({ kind: 'rendererSource.bind', binding: { target: { kind: 'reading', occurrence: 'B' },
      addonId: 'foo', providerId: 'foo/bar', generation: 2, version: 1, from: 0, code: './file' } })
    const id = outbound[0]!.id
    bridge.receive({ kind: 'rendererSource.bound', id, token: 'opaque' })
    await vi.waitFor(() => expect(outbound).toHaveLength(3))
    const reply = (index: number) => {
      const request = outbound[index]!
      if (request.kind !== 'rendererSource.access') throw Error()
      bridge.receive({ kind: 'rendererSource.result', id, reqId: request.reqId, result: { status: 'allowed', data: 'Qg==' } })
    }
    reply(1)
    expect(await read).toEqual({ status: 'allowed', bytes: new Uint8Array([66]) })
    expire()
    reply(2)
    expect(await query).toEqual({ status: 'expired' })
    lease.release()
    lease.release()
    expect(change).toHaveBeenCalledTimes(1)
    expect(await sdk.read(source, './file')).toEqual({ status: 'expired' })
  })
  it('旧页的回包不能命中新页首次挂载', () => {
    const { lease } = fixture()
    const next = fixture()
    expect(next.lease.source.id).not.toEqual(lease.source.id)
    lease.release()
    next.lease.release()
  })
  it('#804 取分区先绑定实际围栏，拒绝伪造、已换代及无来源的请求', async () => {
    const { outbound, bridge, lease, sdk, expire } = fixture()
    const { source } = lease
    expect(await sdk.cachePartition!({ ...source })).toBeUndefined()
    expect(await bridge.forAddon('other', 2, () => true).cachePartition!(source)).toBeUndefined()
    expect(outbound).toHaveLength(0)
    const key = sdk.cachePartition!(source)
    await vi.waitFor(() => expect(outbound[0]?.kind).toBe('rendererSource.bind'))
    bridge.receive({ kind: 'rendererSource.bound', id: source.id, token: 'private', partition: 'opaque' })
    expect(await key).toBe('opaque')
    expire()
    expect(await sdk.cachePartition!(source)).toBeUndefined()
    lease.release()
    const next = fixture()
    const pending = next.sdk.cachePartition!(next.lease.source)
    await vi.waitFor(() => expect(next.outbound).toHaveLength(1))
    next.bridge.receive({ kind: 'rendererSource.bound', id: next.lease.source.id, reason: 'no-source' })
    expect(await pending).toBeUndefined()
    next.lease.release()
  })
  function mockVisibility() {
    let intersect!: (visible: boolean) => void
    const disconnect = vi.fn()
    vi.stubGlobal('IntersectionObserver', class {
      constructor(callback: IntersectionObserverCallback) {
        intersect = visible => callback([{ isIntersecting: visible } as IntersectionObserverEntry], this as unknown as IntersectionObserver)
      }
      observe() {}
      disconnect = disconnect
    })
    return { get intersect() { return intersect }, disconnect }
  }

  it('#804 屏外只通知失效，重新可见补最新状态；退订、换代及释放切断迟到事件', async () => {
    const observer = mockVisibility()
    const { outbound, bridge, lease, sdk, expire } = fixture()
    const { source } = lease
    const id = source.id
    try {
      const read = sdk.read(source, './file')
      await vi.waitFor(() => expect(outbound).toHaveLength(1))
      bridge.receive({ kind: 'rendererSource.bound', id, token: 'token' })
      await vi.waitFor(() => expect(outbound).toHaveLength(2))
      const req = outbound[1]!
      if (req.kind !== 'rendererSource.access') throw Error()
      bridge.receive({ kind: 'rendererSource.result', id, reqId: req.reqId, result: { status: 'allowed', data: 'Qg==' } })
      await read
      const change = vi.fn()
      sdk.watch!({ ...source }, './file', change)
      bridge.forAddon('other', 2, () => true).watch!(source, './file', change)
      expect(outbound).toHaveLength(2)
      const handle = sdk.watch!(source, './file', change)
      const watch = outbound.at(-1)!
      if (watch.kind !== 'rendererSource.watch') throw Error('no watch')
      const notice = { kind: 'rendererSource.dependency', id, watchId: watch.watchId, change: 'changed' } as const
      observer.intersect(true)
      bridge.receive(notice)
      expect(change).toHaveBeenLastCalledWith({ kind: 'changed', visible: true })
      observer.intersect(false)
      bridge.receive({ ...notice, change: 'inaccessible' })
      bridge.receive({ ...notice, change: 'deleted' })
      expect(change).toHaveBeenLastCalledWith({ kind: 'deleted', visible: false })
      observer.intersect(true)
      observer.intersect(true)
      expect(change.mock.calls).toEqual([
        [{ kind: 'changed', visible: true }], [{ kind: 'inaccessible', visible: false }],
        [{ kind: 'deleted', visible: false }], [{ kind: 'deleted', visible: true }],
      ])
      handle.dispose()
      handle.dispose()
      expect(outbound.at(-1)).toMatchObject({ kind: 'rendererSource.unwatch', id, watchId: watch.watchId })
      expect(observer.disconnect).toHaveBeenCalledOnce()
      const retiredIntersection = observer.intersect
      sdk.watch!(source, './file', change)
      const next = outbound.at(-1)!
      if (next.kind !== 'rendererSource.watch') throw Error()
      bridge.receive(notice)
      bridge.receive({ ...notice, watchId: next.watchId })
      expect(change).toHaveBeenLastCalledWith({ kind: 'changed', visible: false })
      retiredIntersection(true)
      expire()
      bridge.receive({ ...notice, watchId: next.watchId })
      lease.release()
      observer.intersect(true)
      bridge.receive({ ...notice, watchId: next.watchId })
      expect(change).toHaveBeenCalledTimes(5)
      expect(observer.disconnect).toHaveBeenCalledTimes(2)
    } finally {
      lease.release()
      vi.unstubAllGlobals()
    }
  })
  it('Live 暂存只维持原挂点，脱离 DOM 不接受手势，依赖变化等重新可见再补送', async () => {
    const observer = mockVisibility()
    const dom = document.body.appendChild(document.createElement('div'))
    const view = { dom } as unknown as EditorView
    const el = dom.appendChild(document.createElement('div'))
    const messages: RendererRequest[] = []
    const bridge = new RendererSources(message => {
      messages.push(message)
      if (message.kind === 'rendererSource.bind') {
        bridge.receive({ kind: 'rendererSource.bound', id: message.id, token: 'ok', partition: 'A' })
      }
    })
    const refs = bridge.forAddon('foo', 2, () => true)
    let saved = false
    const doc = '~~~chart\n./file\n~~~'
    const lease = bridge.create('foo/bar', 2, 'chart', './file', 'live', () => ({
      view, version: 1, current: () => true, text: () => doc, target: { kind: 'main' },
      liveFences: extractFenceSpansFromText(doc), position: () => el.isConnected ? 0 : -1,
      offscreenPosition: () => saved ? 0 : undefined,
    }), el, () => true, vi.fn())
    try {
      expect(await refs.cachePartition!(lease.source)).toBe('A')
      const change = vi.fn()
      refs.watch!(lease.source, './file', change)
      const watch = messages.at(-1)!
      if (watch.kind !== 'rendererSource.watch') throw Error('no watch')
      observer.intersect(true)
      saved = true
      el.remove()
      expect(lease.current()).toBe(true)
      const click = { isTrusted: true, type: 'click', composedPath: () => [el] } as unknown as Event
      bridge.capture(click)
      expect(await refs.request(lease.source, './file', click)).toEqual({ status: 'denied' })
      bridge.receive({ kind: 'rendererSource.dependency', id: lease.source.id, watchId: watch.watchId, change: 'changed' })
      expect(change).toHaveBeenLastCalledWith({ kind: 'changed', visible: false })
      expect(observer.disconnect).toHaveBeenCalledOnce()
      saved = false
      expect(lease.current()).toBe(false)
      dom.appendChild(el)
      observer.intersect(true)
      expect(change).toHaveBeenLastCalledWith({ kind: 'changed', visible: true })
      expect(change).toHaveBeenCalledTimes(2)
    } finally {
      lease.release()
      dom.remove()
      vi.unstubAllGlobals()
    }
  })
  it('#802 执行共用原始来源和手势，不信任仿造句柄；取消必须配对本轮调用', async () => {
    const { bridge, lease, outbound } = fixture()
    const sdk = bridge.executionFor('foo', 2, () => true)
    const { source } = lease
    const job = { inputs: [{ name: 'input', bytes: new Uint8Array([66]) }], steps: [{ tool: 'draw', outputs: ['a.svg'] }] }
    expect(await sdk.query({ ...source }, ['draw'])).toEqual({ status: 'expired' })
    expect(await sdk.run(source, job, { event: new MouseEvent('click') })).toMatchObject({ status: 'denied' })
    expect(outbound).toHaveLength(0)
    const waiting = sdk.query(source, ['draw'])
    await vi.waitFor(() => expect(outbound).toHaveLength(1))
    const { id } = outbound[0]
    bridge.receive({ kind: 'rendererSource.bound', id, token: 'opaque' })
    await vi.waitFor(() => expect(outbound).toHaveLength(2))
    const engineKey = 'f'.repeat(64)
    bridge.receive({ kind: 'rendererSource.executed', id, reqId: 1, result: { status: 'allowed', engineKey, diagnostics: [] } })
    expect(await waiting).toEqual({ status: 'allowed', engineKey })
    const result = sdk.run(source, job)
    await vi.waitFor(() => expect(outbound).toHaveLength(3))
    expect(outbound[2]).toMatchObject({ kind: 'rendererSource.execute', token: 'opaque', reqId: 2,
      command: { action: 'run', job: { inputs: [{ name: 'input', data: 'Qg==' }] } } })
    bridge.receive({ kind: 'rendererSource.executed', id, reqId: 2, result: { status: 'ok', diagnostics: [],
      outputs: [{ name: 'a.svg', data: 'Qw==' }] } })
    expect(await result).toMatchObject({ status: 'ok', outputs: [{ name: 'a.svg', bytes: new Uint8Array([67]) }] })
    const controller = new AbortController()
    const abort = sdk.run(source, job, { signal: controller.signal })
    await vi.waitFor(() => expect(outbound).toHaveLength(4))
    controller.abort()
    expect(outbound.at(-1)).toMatchObject({ kind: 'rendererSource.cancel', reqId: 3, token: 'opaque' })
    bridge.receive({ kind: 'rendererSource.executed', id, reqId: 3, result: { status: 'cancelled', diagnostics: [] } })
    expect(await abort).toMatchObject({ status: 'cancelled' })
    lease.release()
  })
  it('#803 远端失联时撤下已交付的图，待决调用只返回过期；重连不能交付旧消息', async () => {
    vi.useFakeTimers()
    const { bridge, lease, sdk: references, outbound } = fixture()
    const sdk = bridge.executionFor('foo', 2, () => true)
    const { source } = lease
    const { id } = source
    const change = vi.fn()
    references.onDidInvalidate(source, change)
    const job = { inputs: [], steps: [{ tool: 'draw', outputs: ['a.svg'] }] }
    try {
      const first = sdk.run(source, job)
      await vi.advanceTimersByTimeAsync(0)
      bridge.receive({ kind: 'rendererSource.bound', id, token: 'opaque', remote: true })
      await vi.advanceTimersByTimeAsync(0)
      const result = { status: 'ok' as const, diagnostics: [], outputs: [{ name: 'a.svg', data: 'Qw==' }] }
      bridge.receive({ kind: 'rendererSource.executed', id, reqId: 1, result })
      expect((await first).status).toBe('ok')
      for (let i = 0; i < 6; i++) {
        await vi.advanceTimersByTimeAsync(2000)
        bridge.receive({ kind: 'rendererSource.pulse', id })
      }
      expect(change).not.toHaveBeenCalled()
      const pending = sdk.run(source, job)
      await vi.advanceTimersByTimeAsync(9000)
      expect(change).toHaveBeenCalledOnce()
      expect(outbound.at(-1)).toEqual({ kind: 'rendererSource.release', id })
      bridge.receive({ kind: 'rendererSource.executed', id, reqId: 2, result })
      expect(await pending).toEqual({ status: 'expired', diagnostics: [] })
      expect(await sdk.query(source, ['draw'])).toEqual({ status: 'expired' })
      expect(vi.getTimerCount()).toBe(0)
    } finally { lease.release(); vi.useRealTimers() }
  })
  it('#803 隐藏中的页面交给宿主检查连接，本地与未授权的租约不维持定时器', async () => {
    vi.useFakeTimers()
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false)
    try {
      for (const state of ['local', 'denied', 'remote']) {
        const { bridge, lease } = fixture()
        const { id } = lease.source
        const query = bridge.executionFor('foo', 2, () => true).query(lease.source, ['draw'])
        await vi.advanceTimersByTimeAsync(0)
        bridge.receive({ kind: 'rendererSource.bound', id, token: 'opaque', remote: state === 'local' ? undefined : true })
        await vi.advanceTimersByTimeAsync(0)
        bridge.receive({ kind: 'rendererSource.executed', id, reqId: 1,
          result: { status: state === 'denied' ? 'permission-required' : 'allowed', diagnostics: [] } })
        await query
        if (state === 'remote') {
          hidden.mockReturnValue(true)
          document.dispatchEvent(new Event('visibilitychange'))
          await vi.advanceTimersByTimeAsync(12000)
          expect(lease.current()).toBe(true)
          hidden.mockReturnValue(false)
          document.dispatchEvent(new Event('visibilitychange'))
          expect(vi.getTimerCount()).toBe(1)
        } else expect(vi.getTimerCount()).toBe(0)
        lease.release()
        expect(vi.getTimerCount()).toBe(0)
      }
    } finally { hidden.mockRestore(); vi.useRealTimers() }
  })
  it('同版同码围栏复用位置表，凭据仍按实际围栏分开签发', async () => {
    const source = '~~~chart\nsame\n~~~\n'
    const text = vi.fn(() => source + source)
    const revision = {}
    const starts: number[] = []
    const runtime = new RendererSources(message => {
      if (message.kind !== 'rendererSource.bind') return
      starts.push(message.binding.from)
      runtime.receive({ kind: 'rendererSource.bound', id: message.id, reason: 'expired' })
    })
    const refs = runtime.forAddon('a', 1, () => true)
    for (const pos of [0, source.length]) {
      const lease = runtime.create('a/id', 1, 'chart', 'same', 'reading', () => ({
        target: { kind: 'main' }, version: 1, revision, text, current: () => true, position: () => pos,
      }), undefined, () => true, vi.fn())
      await refs.query(lease.source, 'file')
      lease.release()
    }
    expect(starts).toEqual([0, source.length])
    expect(text).toHaveBeenCalledTimes(1)
  })
})
