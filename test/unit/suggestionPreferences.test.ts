import { describe, expect, it } from 'vitest'
import { isHostToWebview, isWebviewToHost } from '../../src/shared/protocol'
import { defaultSuggestionPreferences, suggestionRows } from '../../src/shared/suggestionPreferences'
import { SuggestionService } from '../../src/host/addons/suggestionService'

const wiki = { addonId: 'demo.links', purpose: 'wikilink', id: 'links', name: 'Links' }
const emoji = { ...wiki, purpose: 'emoji', id: 'emoji' }
const source = { type: 'source', purpose: wiki.purpose, key: 'demo.links#links' } as const

describe('输入联想偏好与来源', () => {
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
