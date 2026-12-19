// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import { Prec } from '@codemirror/state'
import { keymap } from '@codemirror/view'
import { WebviewSyncController } from '../../src/webview/syncController'
import type { AddonSuggestionRegistration } from '../../src/shared/addonSuggestions'
import { installHostLocale } from '../../src/shared/locales'

installHostLocale('zh-cn')
Element.prototype.scrollIntoView ??= () => {}
Range.prototype.getClientRects ??= () => [] as unknown as DOMRectList

let controller: WebviewSyncController
afterEach(() => {
  controller.dispose()
  document.body.replaceChildren()
})

function setup(options: Partial<AddonSuggestionRegistration> = {}, text = ':x', command = vi.fn(() => true)) {
  const hit = vi.fn(() => true)
  const accept = vi.fn(() => ({ kind: 'close' as const }))
  const postMessage = vi.fn()
  controller = new WebviewSyncController({ postMessage, getState: () => undefined, setState: () => {} })
  controller.mount(document.body.appendChild(document.createElement('div')), [])
  controller.handleHostMessage({ kind: 'init', sessionId: 'test', docUri: 'file:///a.md', version: 1, text })
  controller.reconfigureAddonExtensions([Prec.high(keymap.of(['Tab', 'Enter'].map(key => ({ key, run: hit }))))])
  const view = controller.getView()!
  view.dispatch({ selection: { anchor: text.length } })
  view.focus()
  const result = controller.addonSuggestions.register({
    addonId: 'test.keys', generation: 1, apply: vi.fn(), command, reportFault: vi.fn(),
  }, {
    id: 'keys', name: 'Keys', purpose: 'keys', trigger: ':', on: ['invoke'],
    query: () => [{ id: 'x', label: 'X', insertText: 'x' }], onAccept: accept, ...options,
  })
  expect(result.ok).toBe(true)
  const press = (key: string, init: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
    document.activeElement!.dispatchEvent(event)
    return event
  }
  press(' ', { ctrlKey: true })
  expect(document.querySelector('[role=option]')).toBeTruthy()
  return { hit, accept, press, view, postMessage }
}

it.each(['Tab', 'Enter'])('有真实高亮时 %s 先于组件 Prec.high', key => {
  const { hit, accept, press } = setup()
  press(key)
  expect(accept).toHaveBeenCalledOnce()
  expect(hit).not.toHaveBeenCalled()
})

it.each(['Tab', 'Enter'])('没有高亮时 %s 交还组件 Prec.high', key => {
  const { hit, accept, press } = setup({}, ':')
  press(key)
  expect(hit).toHaveBeenCalledOnce()
  expect(accept).not.toHaveBeenCalled()
})

it('1.11 提供者不新增组合键；保留上档字符原语义', () => {
  const onKey = vi.fn()
  const { press } = setup({ onKey })
  press('Enter', { shiftKey: true })
  press('m', { ctrlKey: true, altKey: true })
  press('#', { shiftKey: true })
  expect(onKey.mock.calls.map(([e]) => e.key)).toEqual(['#'])
})

it('显式订阅组合键，只仲裁一次；IME、历史和用户绑定优先', () => {
  const onKey = vi.fn(() => ({ kind: 'refresh' as const }))
  const { view, press, postMessage } = setup({ onKey, keyPolicy: { modified: true } })
  controller.handleHostMessage({ kind: 'keybindings.changed', overrides: { bold: ['alt+j'] } })
  press('j', { altKey: true })
  press('m', { keyCode: 229 })
  press('z', { ctrlKey: true })
  expect(postMessage).toHaveBeenCalledWith(expect.objectContaining({ kind: 'history.request', op: 'undo' }))
  const event = press('m', { code: 'KeyM', ctrlKey: true, altKey: true })
  view.contentDOM.dispatchEvent(event)
  expect(onKey).toHaveBeenCalledOnce()
  expect(onKey).toHaveBeenCalledWith(expect.objectContaining({ key: 'm',
    keyboard: expect.objectContaining({ ctrlKey: true, altKey: true, code: 'KeyM', chord: 'ctrl+alt+m', source: 'editor' }) }))
})

it('切签沿用冻结快照和搜索插入点，取消旧查询与确认，搜索不透传正文', () => {
  const filters = [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }]
  const onKey = vi.fn()
  const signals: AbortSignal[] = []
  const { view, press } = setup({
    controls: { search: { label: 'Search' }, filters }, keyPolicy: { search: true, modified: true }, onKey,
    query: (_, req) => {
      signals.push(req.signal)
      return [{ id: 'x', label: req.filter!, insertText: 'x' }]
    },
    onAccept: e => { signals.push(e.signal); return new Promise(() => {}) },
  })
  filters.pop()
  const input = document.querySelector<HTMLInputElement>('.vsidian-suggestion-search')!
  input.focus()
  input.setSelectionRange(0, 1)
  press('Enter')
  press(']', { altKey: true })
  expect(signals.map(s => s.aborted)).toEqual([true, true, false])
  expect(document.querySelector('.vsidian-suggestion-filters [aria-pressed=true]')?.textContent).toBe('B')
  expect(document.activeElement).toBe(input)
  expect([input.value, input.selectionStart, input.selectionEnd]).toEqual(['x', 0, 1])
  expect(press('z', { ctrlKey: true }).defaultPrevented).toBe(false)
  press('b', { ctrlKey: true })
  expect(onKey.mock.calls.map(([e]) => e.key)).toEqual(['Enter', 'b'])
  expect(view.state.doc.toString()).toBe(':x')
})

it('仅订阅 modified 不接收搜索组合键，切焦或 IME 开始废弃两段前缀', () => {
  const onKey = vi.fn()
  const { press, view } = setup({
    keyPolicy: { modified: true }, onKey,
    controls: { search: { label: 'Search' }, filters: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }] },
  })
  controller.handleHostMessage({ kind: 'keybindings.changed', overrides: { suggestionsFilterNext: ['alt+j alt+k'] } })
  const input = document.querySelector<HTMLInputElement>('.vsidian-suggestion-search')!
  press('j', { altKey: true })
  input.focus()
  press('k', { altKey: true })
  press('Enter', { ctrlKey: true })
  expect(onKey).not.toHaveBeenCalled()
  press('j', { altKey: true })
  input.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
  input.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }))
  press('k', { altKey: true })
  const selected = () => document.querySelector('.vsidian-suggestion-filters [aria-pressed=true]')?.textContent
  expect(selected()).toBe('A')
  view.focus()
  press('j', { altKey: true })
  press('k', { altKey: true })
  expect(selected()).toBe('B')
  expect(onKey).not.toHaveBeenCalled()
})

it('control 单独授权；无可轮换项时不消费切签键', () => {
  const onKey = vi.fn()
  const { press } = setup({ keyPolicy: { control: true }, onKey,
    controls: { filters: [{ id: 'a', label: 'A' }] } })
  document.querySelector<HTMLButtonElement>('.vsidian-suggestion-filters button')!.focus()
  expect(press(']', { altKey: true }).defaultPrevented).toBe(false)
  press('ArrowLeft')
  expect(onKey.mock.calls.map(([e]) => e.keyboard.source)).toEqual(['control'])
})

it('重查、转阶段和切签只终止查询，关闭才终止面板', () => {
  const queries: AbortSignal[] = []
  const sessions: (AbortSignal | undefined)[] = []
  const { press } = setup({
    controls: { filters: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }] },
    query: (_, req) => {
      sessions.push(req.sessionSignal)
      queries.push(req.signal)
      return [{ id: 'x', label: 'X', insertText: 'X' }]
    },
    onKey: ({ key }) => key === '#' ? { kind: 'stage', stage: 'next' } : { kind: 'refresh' },
  })
  press('r')
  press('#')
  press(']', { altKey: true })
  expect(queries.map(s => s.aborted)).toEqual([true, true, true, false])
  expect(new Set(sessions).size).toBe(1)
  expect(sessions[0]?.aborted).toBe(false)
  press('Escape')
  expect(sessions[0]?.aborted).toBe(true)
})

const disabled = { id: 'a', label: 'A', disabled: true, disabledReason: 'Unavailable', insertText: 'a' }
const enabled = { id: 'b', label: 'B', insertText: 'b' }

it('first 跳过禁用项；可浏览原因，但点击、按钮和键盘均不能确认', () => {
  const { press, accept, hit } = setup({ initialSelection: 'first', query: () => [disabled, enabled],
    controls: { buttons: [{ label: 'OK', action: { kind: 'accept' } }] } }, ':')
  const row = document.querySelector('[role=option]')!
  expect(document.querySelector('[aria-selected=true]')?.textContent).toBe('B')
  expect(row.getAttribute('aria-disabled')).toBe('true')
  expect(row.textContent).toContain('Unavailable')
  press('ArrowUp')
  expect(row.getAttribute('aria-selected')).toBe('true')
  row.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
  expect(document.querySelector<HTMLButtonElement>('.vsidian-suggestion-buttons button')!.disabled).toBe(true)
  press('Tab')
  press('Enter')
  expect(hit).toHaveBeenCalledTimes(2)
  expect(accept).not.toHaveBeenCalled()
})

it.each(['first', 'none'] as const)('无可确认项或显式 none 时不预选：%s', initialSelection => {
  const { press, hit } = setup({ initialSelection, query: () => initialSelection === 'none' ? [enabled] : [disabled] })
  press('Enter')
  expect(hit).toHaveBeenCalledOnce()
})

it.each([
  ['insert', { kind: 'insert' as const, text: 'injected' }],
  ['command', { kind: 'command' as const, id: 'run' }],
] as const)('高亮禁用项时 onKey 返回 %s 不能经 Enter/Tab 确认，可用项与非确认键不受影响', (label, action) => {
  const apply = vi.fn(async () => ({ ok: true as const, credential: { opId: '1', version: 2 } }))
  const command = vi.fn(() => true)
  const onKey = vi.fn(({ key }: { key: string }) => {
    if (key === 'Enter' || key === 'Tab' || key === 'x') return action
    if (key === 'c') return { kind: 'close' as const }
    return undefined
  })
  const hit = vi.fn(() => true)
  const accept = vi.fn(() => ({ kind: 'close' as const }))
  controller = new WebviewSyncController({ postMessage: vi.fn(), getState: () => undefined, setState: () => {} })
  controller.mount(document.body.appendChild(document.createElement('div')), [])
  controller.handleHostMessage({ kind: 'init', sessionId: 'test', docUri: 'file:///a.md', version: 1, text: ':' })
  controller.reconfigureAddonExtensions([Prec.high(keymap.of(['Tab', 'Enter'].map(key => ({ key, run: hit }))))])
  const view = controller.getView()!
  view.dispatch({ selection: { anchor: 1 } })
  view.focus()
  const reg = controller.addonSuggestions.register({
    addonId: 'test.keys', generation: 1, apply, command, reportFault: vi.fn(),
  }, {
    id: 'keys', name: 'Keys', purpose: 'keys', trigger: ':', on: ['invoke'],
    initialSelection: 'first', query: () => [disabled, enabled], onKey, onAccept: accept,
  })
  if (!reg.ok) throw new Error(reg.reason)
  const press = (key: string, init: KeyboardEventInit = {}) => {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init })
    document.activeElement!.dispatchEvent(event)
    return event
  }
  const invoke = () => {
    press(' ', { ctrlKey: true })
    expect(document.querySelector('[role=option]')).toBeTruthy()
  }

  // 1. 高亮禁用项：Enter / Tab 不触发 insert/command，按键落穿回 CM6，面板不误关
  invoke()
  press('ArrowUp')
  expect(document.querySelector('[aria-selected=true]')?.getAttribute('aria-disabled')).toBe('true')
  press('Enter')
  press('Tab')
  expect(hit).toHaveBeenCalledTimes(2)
  expect(apply).not.toHaveBeenCalled()
  expect(command).not.toHaveBeenCalled()
  expect(accept).not.toHaveBeenCalled()
  expect(document.querySelector('.vsidian-suggestion')).toBeTruthy()

  // 2. 高亮禁用项时，非确认动作（如 close，含经 Enter 返回）与其他键（如字符键 x）不受影响
  let closeOnEnter = false
  onKey.mockImplementation(({ key }: { key: string }) => {
    if (closeOnEnter && key === 'Enter') return { kind: 'close' as const }
    if (key === 'Enter' || key === 'Tab' || key === 'x') return action
    if (key === 'c') return { kind: 'close' as const }
    return undefined
  })
  expect(press('c').defaultPrevented).toBe(true)
  expect(document.querySelector('.vsidian-suggestion')).toBeNull()

  invoke()
  press('ArrowUp')
  hit.mockClear()
  closeOnEnter = true
  press('Enter')
  expect(hit).not.toHaveBeenCalled()
  expect(document.querySelector('.vsidian-suggestion')).toBeNull()
  closeOnEnter = false

  invoke()
  press('ArrowUp')
  expect(press('x').defaultPrevented).toBe(true)
  if (label === 'insert') expect(apply).toHaveBeenCalledTimes(1)
  else expect(command).toHaveBeenCalledTimes(1)

  // 3. 对照：高亮可用项时，Enter 经 onKey 返回的 insert / command 正常执行且不落穿
  apply.mockClear()
  command.mockClear()
  hit.mockClear()
  invoke()
  expect(document.querySelector('[aria-selected=true]')?.getAttribute('aria-disabled')).toBeNull()
  press('Enter')
  expect(hit).not.toHaveBeenCalled()
  if (label === 'insert') expect(apply).toHaveBeenCalledTimes(1)
  else expect(command).toHaveBeenCalledTimes(1)

  // 4. 对照：全部禁用（无高亮项）时，Enter / Tab 经 onKey 返回 insert / command 同样落穿
  apply.mockClear()
  command.mockClear()
  hit.mockClear()
  reg.dispose()
  expect(controller.addonSuggestions.register({
    addonId: 'test.keys', generation: 1, apply, command, reportFault: vi.fn(),
  }, {
    id: 'keys', name: 'Keys', purpose: 'keys', trigger: ':', on: ['invoke'],
    initialSelection: 'first', query: () => [disabled], onKey, onAccept: accept,
  }).ok).toBe(true)
  invoke()
  expect(document.querySelector('[aria-selected=true]')).toBeNull()
  press('Enter')
  press('Tab')
  expect(hit).toHaveBeenCalledTimes(2)
  expect(apply).not.toHaveBeenCalled()
  expect(command).not.toHaveBeenCalled()
})

it('确认命令拿到真实候选与存活意图，命令同步写回不重新触发', async () => {
  let intent: AbortSignal | undefined
  const command = vi.fn(() => true)
  const { view, press } = setup({ on: ['input', 'invoke'], onAccept: event => {
    intent = event.signal
    Object.assign(event.item, { label: 'fake' })
    return { kind: 'command', id: 'write' }
  } }, ':x', command)
  const during: boolean[] = []
  command.mockImplementation(() => {
    during.push(intent!.aborted)
    view.dispatch({ changes: { from: 2, insert: 'x' }, selection: { anchor: 3 }, userEvent: 'input.type' })
    return true
  })
  press('Enter')
  await Promise.resolve()
  expect(command).toHaveBeenCalledWith('main', 'write', expect.objectContaining({
    key: 'Enter', stage: 'main', item: expect.objectContaining({ label: 'X' }),
    context: expect.objectContaining({ query: 'x', instanceId: 'main' }),
  }))
  expect(during).toEqual([false])
  expect(intent?.aborted).toBe(true)
  expect(document.querySelector('.vsidian-suggestion')).toBeNull()
})

it('单元格与整列表/面板自绘双向互斥，与预览共存', () => {
  setup({ controls: { preview: { label: 'Preview' } } })
  const registry = controller.addonSuggestions
  const args = ['test.keys', 1, 'keys'] as const
  const cell = registry.registerCell(...args, () => {})
  expect(cell.ok).toBe(true)
  for (const slot of ['list', 'panel'] as const) expect(registry.registerRender(...args, slot, () => () => {}).ok).toBe(false)
  const preview = registry.registerRender(...args, 'preview', () => () => {})
  expect(preview.ok).toBe(true)
  if (preview.ok) preview.dispose()
  if (cell.ok) cell.dispose()
  expect(registry.registerRender(...args, 'list', () => () => {}).ok).toBe(true)
  expect(registry.registerCell(...args, () => {}).ok).toBe(false)
})
