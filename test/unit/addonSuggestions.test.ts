// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { EditorState } from '@codemirror/state'
import { AddonSuggestionRegistry, snapshotSuggestionItems } from '../../src/webview/addonSuggestions'
import { matchSuggestion } from '../../src/webview/suggestionTrigger'

const spec = { id: 'emoji', purpose: 'emoji', name: { en: 'Emoji' }, trigger: ':', query: () => [] }
const owner = { addonId: 'example.emoji', generation: 1, apply: vi.fn(), command: vi.fn(), reportFault: vi.fn() }

describe('公开输入联想', () => {
  it('预览只绑定自身有效代次的已登记联想；单独释放不删除原联想，旧句柄不影响重绑', () => {
    const registry = new AddonSuggestionRegistry()
    const paint = () => ({ kind: 'text' as const })
    const attach = (id = owner.addonId, generation = owner.generation) =>
      registry.registerPreview(id, generation, spec.id, paint)
    expect(attach().ok).toBe(false)
    const entry = registry.register(owner, spec)
    if (!entry.ok) throw new Error(entry.reason)
    // 非 TypeScript 组件传来的对象不能通过字符串隐式转换绑定局部 ID。
    expect(registry.registerPreview(owner.addonId, owner.generation, ['emoji'] as unknown as string, paint))
      .toEqual({ ok: false, reason: 'invalid-registration' })
    expect(attach('other.id').ok).toBe(false)
    expect(attach(owner.addonId, 2).ok).toBe(false)
    const hook = attach()
    if (!hook.ok) throw new Error(hook.reason)
    const [provider] = registry.providers()
    const first = provider.preview!
    expect(first.render).toBe(paint)
    expect(attach()).toEqual({ ok: false, reason: 'duplicate-id' })
    hook.dispose()
    expect(first.signal.aborted).toBe(true)
    expect(provider.signal.aborted).toBe(false)
    expect(attach().ok).toBe(true)
    hook.dispose()
    const second = provider.preview!
    expect(second.signal.aborted).toBe(false)
    entry.dispose()
    expect(second.signal.aborted).toBe(true)
  })
  it('同一组件的局部 ID 唯一；换代和迟到释放不影响新的注册或其他组件', () => {
    const registry = new AddonSuggestionRegistry()
    const old = registry.register(owner, spec)
    if (!old.ok) throw new Error(old.reason)
    const [entry] = registry.providers()
    expect(registry.register(owner, spec)).toEqual({ ok: false, reason: 'duplicate-id' })
    expect(registry.register({ ...owner, addonId: 'example.other' }, spec).ok).toBe(true)
    old.dispose()
    expect(entry.signal.aborted).toBe(true)
    expect(registry.register({ ...owner, generation: 2 }, spec).ok).toBe(true)
    old.dispose()
    registry.releaseAddon(owner.addonId, 1)
    expect([...registry.providers()].map(p => p.key)).toEqual(['example.other#emoji', 'example.emoji#emoji'])
  })

  it.each([{ id: '#spoof' }, { name: ' ' }, { trigger: '' }, { trigger: 'a b' }, { purpose: '' }])(
    '拒绝非法登记 %j', patch => {
      const registry = new AddonSuggestionRegistry()
      expect(registry.register(owner, { ...spec, ...patch })).toEqual({ ok: false, reason: 'invalid-registration' })
      expect([...registry.providers()]).toHaveLength(0)
    })

  it('多行 LF 与代理对：目标字段取全词，查询只到光标', () => {
    const source = { instanceId: 'embed:1', docUri: 'file:///b.md', revision: 3, version: 2 }
    const state = EditorState.create({ doc: 'A\n😄 :微笑。', selection: { anchor: 7 } })
    expect(matchSuggestion(state, source, spec)).toEqual({ ...source, from: 5, head: 7, to: 8, query: '微' })
  })

  it('同名不同 ID 照常展示；拒绝重复 ID、越界高亮和光标；确认内容绑定已显示快照', () => {
    const item = { id: 'a', label: 'copy', insertText: '()', cursorOffset: 1, highlights: [{ from: 0, to: 2 }] }
    const items = snapshotSuggestionItems([item, { ...item, id: 'b' }])
    expect(items).toHaveLength(2)
    expect(() => snapshotSuggestionItems([item, item])).toThrow()
    expect(() => snapshotSuggestionItems([{ ...item, cursorOffset: 3 }])).toThrow()
    expect(() => snapshotSuggestionItems([{ ...item, highlights: [{ from: 1, to: 9 }] }])).toThrow()
    item.insertText = 'other'
    item.highlights[0].to = 4
    expect(items[0].insertText).toBe('()')
    expect(items[0].highlights).toEqual([{ from: 0, to: 2 }])
  })
})
