import { expect, it, vi } from 'vitest'

const host = vi.hoisted(() => ({ command: vi.fn(), open: vi.fn(), read: vi.fn() }))
vi.mock('vscode', () => ({
  Uri: { file: (path: string) => ({ fsPath: path, toString: () => path }) },
  workspace: {
    workspaceFolders: [{ uri: { fsPath: '/vault' } }],
    fs: { readFile: host.read }, openTextDocument: host.open,
  },
  commands: { executeCommand: host.command },
}))

import { wikilinkBlockCases } from '../integration/suite/wikilinkBlock'

it('W03：补写正文先到、同版本 dirty 后到，看到两者后才查盘和取消', async () => {
  const run = wikilinkBlockCases.find(([name]) => name.includes('#880 W03'))![1]
  const before = 't05 跨文档目标段落行一\n\n已有 id 段落 ^t05keep\n'
  const input = '[[t05-b.md#^]]'
  const events: string[] = []
  let text = before, dirty = false
  const target = { getText: () => text, get isDirty() { return dirty } }
  host.open.mockResolvedValueOnce({ getText: () => input, isDirty: false }).mockResolvedValueOnce(target)
  host.read.mockImplementation(({ fsPath }) => {
    if (!fsPath.endsWith('t05-b.md')) return Buffer.from(input)
    if (text !== before) events.push('disk')
    return Buffer.from(before)
  })
  host.command.mockImplementation((name, uri, message) => {
    if (name.endsWith('.getSessionState')) return { found: true, panels: [{ ready: true }] }
    if (name.endsWith('.requestViewState')) {
      const item = { visible: true, names: ['t05 跨文档目标段落行一'] }
      return { paint: { wikilinkSuggest: events.includes('esc') ? undefined : item } }
    }
    if (message?.key === 'enter') {
      text = before.replace('\n\n', '\n\n^abc123\n\n')
      events.push('content')
      setTimeout(() => { dirty = true; events.push('dirty') }, 1)
    }
    if (message?.key === 'escape') events.push('esc')
    if (message?.key === 'escape' || (name.endsWith('.holdBlockRegistration') && !uri)) {
      text = before
      dirty = false
    }
  })
  vi.useFakeTimers()
  try {
    await Promise.all([run(), vi.runAllTimersAsync()])
    expect(events).toEqual(['content', 'dirty', 'disk', 'esc'])
  } finally {
    vi.useRealTimers()
  }
})
