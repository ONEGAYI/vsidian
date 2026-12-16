import { describe, expect, it } from 'vitest'
import { isHostToWebview, isWebviewToHost } from '../../src/shared/protocol'
import { defaultSuggestionPreferences, suggestionRows } from '../../src/shared/suggestionPreferences'
import { SuggestionService } from '../../src/host/addons/suggestionService'

const wiki = { addonId: 'demo.links', purpose: 'wikilink', id: 'links', name: 'Links' }
const emoji = { ...wiki, purpose: 'emoji', id: 'emoji' }
const source = { type: 'source', purpose: wiki.purpose, key: 'demo.links#links' } as const

describe('输入联想偏好与来源', () => {
  it('自定义用途安装新来源不接管，逆序重启、临时回退和显式选择不改默认来源', async () => {
    let saved: unknown
    const restart = () => new SuggestionService(saved, async state => { saved = state })
    let service = restart()
    const report = (addonId: string) => service.report(addonId, 1, [{ ...emoji, addonId }])
    const row = () => suggestionRows(service.catalog(), service.preferences).find(r => r.purpose === 'emoji')!
    await report('z.demo')
    expect(row().key).toBe('z.demo#emoji')
    const first = saved
    await report('a.demo')
    expect(row().key).toBe('z.demo#emoji')
    expect(row().providers.map(p => p.key)).toEqual(['a.demo#emoji', 'z.demo#emoji'])

    // 只带第一次安装后的快照，模拟在重启前安装替代实现。
    saved = first
    service = restart()
    await report('a.demo')
    expect(row().key).toBe('a.demo#emoji')
    await report('z.demo')
    expect(row().key).toBe('z.demo#emoji')
    expect(await service.update({ type: 'source', purpose: 'emoji', key: 'a.demo#emoji' })).toBe(true)
    service = restart()
    await report('z.demo')
    await report('a.demo')
    expect(row().key).toBe('a.demo#emoji')
    service.releaseStale(id => id !== 'a.demo')
    await report('b.demo')
    expect(row().key).toBe('z.demo#emoji')
    await report('a.demo')
    expect(row().key).toBe('a.demo#emoji')
  })

  it('用户写入在途时新发现的来源不会被旧快照覆盖', async () => {
    let unblock!: () => void
    const barrier = new Promise<void>(resolve => { unblock = resolve })
    let saved: unknown
    const service = new SuggestionService(undefined, async state => { await barrier; saved = state })
    const toggle = service.update({ type: 'toggle', purpose: 'callout', enabled: false })
    await Promise.resolve()
    const report = service.report('z.demo', 1, [{ ...emoji, addonId: 'z.demo' }])
    unblock()
    await Promise.all([toggle, report])
    const restored = new SuggestionService(saved, async () => {})
    expect(restored.preferences.disabled).toEqual(['callout'])
    const entries = ['a.demo', 'z.demo'].map(addonId => ({ ...emoji, addonId }))
    expect(suggestionRows(entries, restored.preferences).at(-1)?.key).toBe('z.demo#emoji')
  })

  it('每用途一行，替代项默认不接管；显式停用不回退，来源恢复才沿用首选', async () => {
    let saved: unknown
    const service = new SuggestionService(undefined, async state => { saved = state })
    service.report('demo.links', 1, [wiki, emoji])
    const rows = () => suggestionRows(service.catalog(), service.preferences)
    expect(rows().map(r => [r.purpose, r.key, r.providers.length])).toEqual([
      ['wikilink', '@builtin#wikilink', 2], ['callout', '@builtin#callout', 1], ['emoji', 'demo.links#emoji', 1],
    ])
    expect(await service.update({ ...source, purpose: 'emoji' })).toBe(false)
    expect(await service.update(source)).toBe(true)
    expect(rows()[0].key).toBe(source.key)
    service.releaseStale(() => false)
    expect(rows()[0].key).toBe('@builtin#wikilink')
    const restored = new SuggestionService(saved, async () => {})
    restored.report(wiki.addonId, 2, [wiki])
    expect(suggestionRows(restored.catalog(), restored.preferences)[0].key).toBe(source.key)
    expect(await service.update({ type: 'toggle', purpose: 'wikilink', enabled: false })).toBe(true)
    expect(rows()[0].enabled).toBe(false)
    service.report(wiki.addonId, 3, [wiki])
    expect(rows()[0]).toMatchObject({ enabled: false, key: source.key })
  })

  it('写入按提交顺序合成，失败不假成功；变动过程中保留暂不可见的顺序项', async () => {
    let fail = false
    const service = new SuggestionService(undefined, async () => { if (fail) throw Error('storage') })
    service.report(wiki.addonId, 1, [wiki, emoji])
    await Promise.all([service.update(source),
      service.update({ type: 'order', order: ['emoji', 'callout', 'wikilink'] })])
    service.report(wiki.addonId, 1, [])
    await service.update({ type: 'order', order: ['wikilink', 'callout'] })
    expect(service.preferences).toEqual({ order: ['emoji', 'wikilink', 'callout'], disabled: [],
      discovered: [{ purpose: 'emoji', key: 'demo.links#emoji' }],
      sources: [{ purpose: 'wikilink', key: source.key }] })
    fail = true
    expect(await service.update({ type: 'toggle', purpose: 'wikilink', enabled: false })).toBe(false)
    expect(service.preferences.disabled).toEqual([])
  })

  it('协议拒绝伪造归属、内置身份和重复顺序；双向快照不携带代码', () => {
    const report = { kind: 'addon.suggestions.report', addonId: wiki.addonId, generation: 1, entries: [wiki] }
    expect(isWebviewToHost(report)).toBe(true)
    expect(isWebviewToHost({ ...report, addonId: 'another.author' })).toBe(false)
    expect(isWebviewToHost({ ...report, addonId: '@builtin', entries: [{ ...wiki, addonId: '@builtin' }] })).toBe(false)
    expect(isWebviewToHost({ kind: 'addons.suggestionsUpdate', change: { type: 'order', order: ['x', 'x'] } })).toBe(false)
    expect(isHostToWebview({ kind: 'addons.suggestions', entries: [wiki], preferences: defaultSuggestionPreferences })).toBe(true)
    expect(isHostToWebview({ kind: 'addon.suggestions.state', preferences: { order: ['x'] } })).toBe(false)
  })
})
