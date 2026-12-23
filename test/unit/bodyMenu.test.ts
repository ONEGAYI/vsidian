// @vitest-environment jsdom
import { afterEach, expect, it } from 'vitest'
import { WebviewSyncController } from '../../src/webview/syncController'
import { mountTestController } from './mountTestController'

afterEach(() => document.body.replaceChildren())

function mount(text: string) {
  const sent: unknown[] = []
  const c = new WebviewSyncController({
    postMessage: m => sent.push(m), getState: () => undefined, setState() {},
  })
  const app = document.body.appendChild(document.createElement('div'))
  mountTestController(c, app)
  c.handleHostMessage({ kind: 'init', docUri: 'file:///menu.md', sessionId: 'm', version: 1, text, viewMode: 'reading' })
  const root = app.querySelector<HTMLElement>('.vsidian-view-reading')!
  const open = (target: Element) => !target.dispatchEvent(new MouseEvent('contextmenu', {
    bubbles: true, cancelable: true, clientX: 30, clientY: 20, button: 2,
  }))
  return { c, root, sent, open }
}
const button = (command: string) =>
  document.querySelector<HTMLButtonElement>(`.vsidian-context-menu [data-vsidian-command="${command}"]`)

it('阅读链接右键沿用菜单；复制变体仅取显示文字，关闭还焦，不修改源文', () => {
  const { root, open, sent } = mount('A [[page|alias]] B')
  root.focus()
  const a = root.querySelector('a')!
  expect(open(a)).toBe(true)
  expect(button('moreCopy')?.getAttribute('aria-haspopup')).toBe('true')
  expect(button('paste')).toBeNull()
  expect(button('cut')).toBeNull()
  button('copyLinkText')!.click()
  expect(sent).toContainEqual({ kind: 'clipboard.write', text: 'alias' })
  expect(document.activeElement).toBe(root)
  expect(button('copyLinkText')).toBeNull()
  expect(open(a)).toBe(true)
  button('openLink')!.click()
  expect(sent).toContainEqual(expect.objectContaining({ kind: 'wikilink.activate', target: 'page' }))
  expect(sent).not.toContainEqual(expect.objectContaining({ kind: 'edit.request' }))
})

it('阅读菜单排除输入控件和嵌入卡；模式切换后旧菜单不再执行', () => {
  const { root, open, c, sent } = mount('[example](https://example.org)')
  const card = root.appendChild(document.createElement('div'))
  card.className = 'vsidian-embed-card'
  expect(open(card.appendChild(document.createElement('span')))).toBe(false)
  expect(open(root.appendChild(document.createElement('input')))).toBe(false)
  expect(open(root.querySelector('a')!)).toBe(true)
  const stale = button('copyLinkAddress')!
  c.handleHostMessage({ kind: 'view.mode.set', mode: 'live' })
  expect(stale.isConnected).toBe(false)
  stale.click()
  expect(sent).not.toContainEqual(expect.objectContaining({ kind: 'clipboard.write' }))
})

it('公式右键保留 TeX 和带定界符的 Markdown 两种格式', () => {
  const { root, open, sent } = mount('formula $x^2$')
  const math = root.querySelector('.vsidian-math')!
  expect(open(math)).toBe(true)
  button('copyLatex')!.click()
  expect(sent).toContainEqual({ kind: 'clipboard.write', text: 'x^2' })
  open(math)
  button('copyFormulaMarkdown')!.click()
  expect(sent).toContainEqual({ kind: 'clipboard.write', text: '$x^2$' })
})

it('靠右格子打开菜单时让出命中的格，给子面留出左侧空间', () => {
  const { root } = mount('| A | B |\n| --- | --- |\n| a | b |')
  const cell = root.querySelectorAll('td')[1]!
  cell.getBoundingClientRect = () => new DOMRect(790, 220, 200, 42)
  cell.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true,
    clientX: 915, clientY: 244, button: 2 }))
  const menu = document.querySelector<HTMLElement>('.vsidian-context-menu')!
  const left = Number.parseFloat(menu.style.left)
  expect(left + 220).toBeLessThanOrEqual(790)
  expect(left).toBeGreaterThan(220)
  window.dispatchEvent(new Event('resize'))
  expect(menu.isConnected).toBe(false)
  expect(document.querySelector('.vsidian-menu-preview')).toBeNull()
})

it.each(['reading', 'live'] as const)('%s 菜单打开时文档换版，立即清除过期菜单和范围框', async mode => {
  const source = 'before\n\n| A | B |\n| --- | --- |\n| a | b |'
  const { c, sent } = mount(source)
  if (mode === 'live') c.handleHostMessage({ kind: 'view.mode.set', mode })
  c.handleHostMessage({ kind: 'contextMenu.test.contextMenu', pos: source.indexOf('A') })
  const old = button('copyColumn')!
  expect(old.isConnected).toBe(true)
  c.handleHostMessage(mode === 'reading'
    ? { kind: 'doc.resync', version: 2, text: 'new' }
    : { kind: 'doc.changed', version: 2, origin: 'external', changes: [{ offset: 0, length: source.length, text: 'new' }] })
  await Promise.resolve()
  expect(old.isConnected).toBe(false)
  expect(document.querySelector('.vsidian-menu-preview')).toBeNull()
  old.click()
  expect(sent).not.toContainEqual(expect.objectContaining({ kind: 'clipboard.write' }))
})
