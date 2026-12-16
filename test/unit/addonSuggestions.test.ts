// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'
import { EditorSelection, EditorState } from '@codemirror/state'
import { liveDecorationsField } from '../../src/webview/liveDecorations'
import { mathBlocksField } from '../../src/webview/liveMath'
import type { AddonSuggestionRegistration } from '../../src/shared/addonSuggestions'
import { AddonSuggestionRegistry, snapshotSuggestionItems } from '../../src/webview/addonSuggestions'
import { AddonCommandsRuntime } from '../../src/webview/addonCommands'
import { matchSuggestion, suggestionSnapshot } from '../../src/webview/suggestionTrigger'

const spec = { id: 'emoji', purpose: 'emoji', name: { en: 'Emoji' }, trigger: ':', query: () => [] }
const owner = { addonId: 'example.emoji', generation: 1, apply: vi.fn(), command: vi.fn(), reportFault: vi.fn() }
const source = { instanceId: 'embed:1', docUri: 'file:///b.md', revision: 3, version: 2 }

function at(text: string) {
  return EditorState.create({ doc: text.replace('¦', ''), selection: { anchor: text.indexOf('¦') },
    extensions: [liveDecorationsField, mathBlocksField] })
}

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

  it('直达只走统一快捷键：普通命令无法绕过；非法登记和释放都不遗留键位', () => {
    const registry = new AddonSuggestionRegistry()
    const commands = new AddonCommandsRuntime({ report: vi.fn() })
    const provider = { ...owner, commands }
    const shortcut = { id: 'symbols', defaultBindings: ['Ctrl+Alt+m'] }
    const manual = { ...spec, on: [], shortcut }
    const commandId = owner.addonId + '.symbols'
    expect(registry.register(provider, { ...spec, on: [] }).ok).toBe(false)
    expect(registry.register(provider, { ...spec, on: ['direct' as 'invoke'] }).ok).toBe(false)
    expect(registry.register(provider, { ...manual, shortcut: { ...shortcut, defaultBindings: ['tab'] } }).ok).toBe(false)
    expect(commands.reports()).toEqual([])
    const result = registry.register(provider, manual)
    if (!result.ok) throw new Error(result.reason)
    expect(commands.reports()).toMatchObject([{ commandId, mode: 'live', defaults: ['ctrl+alt+m'] }])
    expect(commands.execute(commandId)).toBe('unknown')
    expect(commands.suggestionKey(commandId)).toBe('example.emoji#emoji')
    expect(registry.register(provider, { ...manual, id: 'other' }).ok).toBe(false)
    result.dispose()
    expect(commands.reports()).toEqual([])
  })

  it.each([{ id: '#spoof' }, { name: ' ' }, { trigger: '' }, { trigger: 'a b' }, { purpose: '' }])(
    '拒绝非法登记 %j', patch => {
      const registry = new AddonSuggestionRegistry()
      expect(registry.register(owner, { ...spec, ...patch })).toEqual({ ok: false, reason: 'invalid-registration' })
      expect([...registry.providers()]).toHaveLength(0)
    })

  it.each([
    { search: { label: ' ' } },
    { filters: [{ id: 'x', label: 'A' }, { id: 'x', label: 'B' }] },
    { hints: [''] },
    { preview: { label: '' } },
    { buttons: [{ label: 'Insert', action: { kind: 'insert' as const, text: 'a', cursorOffset: 3 } }] },
    { buttons: [{ label: 'Run', action: { kind: 'command' as const, id: 'other.addon.command' } }] },
  ])('拒绝无名称或身份冲突的控件 %j', controls => {
    expect(new AddonSuggestionRegistry().register(owner, { ...spec, controls }))
      .toEqual({ ok: false, reason: 'invalid-registration' })
  })

  it('多行 LF 与代理对：目标字段取全词，查询只到光标', () => {
    const state = EditorState.create({ doc: 'A\n😄 :微笑。', selection: { anchor: 7 } })
    expect(matchSuggestion(suggestionSnapshot(state, source, 'delete'), spec)).toMatchObject({
      ...source, from: 5, head: 7, anchor: 7, to: 8, query: '微', cause: 'delete', line: { from: 2, to: 9, text: '😄 :微笑。' },
    })
  })

  it('按光标位置识别外层列表、Callout 正文和双链字段，不把显示文字当目标', () => {
    for (const [body, kind, name] of [['[[B#首¦节|A]]', 'wikilink-heading', '首节'],
      ['![[B#^a¦b]]', 'wikilink-block', 'ab'], ['[[B¦#C]]', 'wikilink-file', 'B'],
      ['[[B#C|显¦示]]', 'wikilink-alias', '显示']]) {
      const state = at('😄\n\n- > [!tip] 题\n  > ' + body)
      const context = suggestionSnapshot(state, source, 'invoke')
      expect(context.containers.map(c => c.kind)).toEqual(['list', 'callout-body', 'wikilink'])
      const from = state.doc.toString().indexOf(name)
      expect(context.field).toEqual({ kind, from, to: from + name.length })
    }
  })

  it.each(['> [!¦', '> [!¦]', '- > > [!c¦au]- 标题', '> [!警¦]', '> [!war¦ning]+'])(
    '仅对合法引用首段开放待输入类型范围 %s', text => {
      const state = at(text)
      const { field } = suggestionSnapshot(state, source, 'commit')
      const from = text.indexOf('!') + 1
      const to = text.includes(']') ? text.indexOf(']') - 1 : state.doc.length
      expect(field).toEqual({ kind: 'callout-type', from, to })
    })

  it.each(['> x\n> [!¦]', '> x\n>\n> [!¦]', '> \\[!¦]', '> [!tip] [!¦]', '    > [!¦]', '> [!¦]word'])(
    '不将字面量提升为 Callout %s', text => {
      expect(suggestionSnapshot(at(text), source, 'input').field).toBeNull()
    })

  it('公式专用键：输入、通用唤起与错误语法都不执行匹配；识别多行与行内公式边界', () => {
    const direct: AddonSuggestionRegistration = { ...spec, on: [], shortcut: { id: 'formula' },
      trigger: c => c.containers.some(item => item.kind === 'formula') }
    for (const text of ['$x¦$', '$$\nx¦\n$$', '> $x¦$']) {
      const state = at(text)
      for (const cause of ['input', 'delete', 'commit', 'enter', 'invoke'] as const) {
        expect(matchSuggestion(suggestionSnapshot(state, source, cause), direct)).toBeNull()
      }
      const before = suggestionSnapshot(state, source, 'direct')
      expect(matchSuggestion(before, direct)).toMatchObject({ from: before.head, to: before.head, field: { kind: 'formula' } })
      expect(matchSuggestion(before, spec)).toBeNull()
    }
    for (const text of ['$x$¦', '¦$x$', '\u0060$x¦$\u0060', '~~~\n$x¦$\n~~~', '---\nx: $x¦$\n---']) {
      expect(matchSuggestion(suggestionSnapshot(at(text), source, 'direct'), direct)).toBeNull()
    }
  })

  it('局部正则只匹配到光标，支持捕获组；多次执行不受 lastIndex 干扰', () => {
    const ctx = suggestionSnapshot(at('😄\n !a !bc¦ tail'), source, 'input')
    const re = /!(\w+)/g
    re.lastIndex = 99
    for (let i = 0; i < 2; i++) {
      expect(matchSuggestion(ctx, { ...spec, trigger: re })).toMatchObject({ query: 'bc', from: 7, to: 10 })
    }
    expect(re.lastIndex).toBe(99)
    expect(matchSuggestion(ctx, { ...spec, trigger: /!a/ })).toBeNull()
  })

  it('选区需显式允许；倒选全文 LF 位置、拒绝回调越界范围', () => {
    const state = EditorState.create({ doc: 'A\n😄abc', selection: EditorSelection.range(7, 4) })
    const ctx = suggestionSnapshot(state, source, 'invoke')
    const trigger = () => true
    expect(matchSuggestion(ctx, { ...spec, trigger })).toBeNull()
    expect(matchSuggestion(ctx, { ...spec, trigger: /$/, allowSelection: true })).toBeNull()
    expect(matchSuggestion(ctx, { ...spec, trigger, allowSelection: true })).toMatchObject({
      head: 4, anchor: 7, selectionText: 'abc', from: 4, to: 7, query: 'abc',
    })
    expect(() => matchSuggestion(ctx, { ...spec, allowSelection: true,
      trigger: () => ({ from: 4, to: 8, query: 'x' }) })).toThrow()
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
