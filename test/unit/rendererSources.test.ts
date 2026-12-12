// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { RendererSources, type RendererFrame } from '../../src/webview/rendererSources'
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
