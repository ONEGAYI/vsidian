import { afterEach, expect, it, vi } from 'vitest'

const host = vi.hoisted(() => ({
  open: vi.fn(),
  session: vi.fn(),
  write: vi.fn(),
}))

vi.mock('vscode', () => {
  class TabInputCustom {
    constructor(readonly uri: unknown) {}
  }
  const activeTab = { input: new TabInputCustom(undefined) }
  const text = '跨文档目标段落行一'
  return {
    TabInputCustom, ViewColumn: { Beside: -2 },
    Uri: { file: (path: string) => ({ toString: () => path }) },
    window: { tabGroups: { activeTabGroup: { activeTab } } },
    workspace: {
      workspaceFolders: [{ uri: { fsPath: '/vault' } }],
      fs: { readFile: async () => Buffer.from(text) },
      openTextDocument: async (uri: unknown) => ({
        uri, getText: () => text, isDirty: false, positionAt: (offset: number) => offset,
      }),
      onDidChangeTextDocument: () => ({ dispose() {} }),
      applyEdit: host.write,
    },
    WorkspaceEdit: class { insert() {} },
    commands: {
      executeCommand(name: string, uri: unknown, _type: string, column?: number) {
        if (name === 'vscode.openWith') {
          activeTab.input = new TabInputCustom(uri)
          return host.open(column)
        }
        if (name === 'onegayi.vsidian._test.getSessionState') return host.session()
        throw new Error(name)
      },
    },
  }
})

import { probe278Cases } from '../integration/suite/probe278'
import { probe375Cases } from '../integration/suite/probe375'

const handoff = probe278Cases.find(([name]) => name.startsWith('P2-01 探针：A 关闭后'))![1]
const cross = probe375Cases.find(([name]) => name.startsWith('V01 跨文档'))![1]
const rejected = probe375Cases.find(([name]) => name.startsWith('V01 来源接受失败'))![1]

afterEach(() => {
  vi.useRealTimers()
  vi.resetAllMocks()
})

it('P2-01 交接用例不能在自定义标签只有外壳时编辑 B 并关闭 A', async () => {
  vi.useFakeTimers()
  const events: string[] = []
  const stop = new Error('STOP_AT_WRITE')
  host.session.mockImplementation(() => {
    const ready = events.length > 0
    events.push(ready ? 'ready' : 'cold')
    return { found: true, panels: [{ sessionId: 'source', ready }] }
  })
  host.write.mockImplementation(async () => { events.push('edit'); throw stop })
  await Promise.all([expect(handoff()).rejects.toBe(stop), vi.runAllTimersAsync()])
  expect(events).toEqual(['cold', 'ready', 'edit'])
})

it('V01 单面板未握手仍按原预算失败，并记录会话和活动标签', async () => {
  vi.useFakeTimers()
  const start = Date.now()
  host.session.mockResolvedValue({ found: true, panels: [{ sessionId: 'p1', ready: false, readyCount: 0 }] })
  const result = expect(rejected()).rejects.toThrow(
    /等待超时：会话就绪 v01-fail-a\.md.*"found":true.*"sessionId":"p1".*"ready":false.*"readyCount":0.*"active":true/,
  )
  await Promise.all([result, vi.runAllTimersAsync()])
  expect(Date.now() - start).toBeGreaterThanOrEqual(20000)
  expect(Date.now() - start).toBeLessThanOrEqual(20150)
  expect(host.write).not.toHaveBeenCalled()
})

it('V01 标签已激活但首栏还未 ready 时不能分栏，旁观栏 ready 后才能补 ID', async () => {
  vi.useFakeTimers()
  const events: string[] = []
  host.open.mockImplementation(column => events.push(column === -2 ? '分栏' : '打开'))
  const snapshots = [[false], [true], [true, false], [true, true]]
  host.session.mockImplementation(() => {
    const ready = snapshots.shift()!
    events.push(ready.join(','))
    return { found: true, panels: ready.map((value, i) => ({ sessionId: `panel-${i + 1}`, ready: value })) }
  })
  // 只跑真实探针的准备链；第一笔 WorkspaceEdit 之后的校验留给真宿主。
  const stop = new Error('STOP_AT_WRITE')
  host.write.mockRejectedValue(stop)
  const result = expect(cross()).rejects.toBe(stop)
  await vi.runAllTimersAsync()
  await result
  expect(events).toEqual(['打开', 'false', 'true', '分栏', 'true,false', 'true,true'])
})

it('V01 两栏共享原 20 秒预算；旁观栏未就绪仍超时并保留面板现场', async () => {
  vi.useFakeTimers()
  const start = Date.now()
  const log = vi.spyOn(console, 'log').mockImplementation(() => {})
  host.session.mockImplementation(() => ({
    found: true,
    panels: [
      { sessionId: 'left', ready: Date.now() - start >= 12000 },
      ...(host.open.mock.calls.length === 2 ? [{ sessionId: 'right', ready: false }] : []),
    ],
  }))
  try {
    const result = expect(cross()).rejects.toThrow('等待超时：A 双面板就绪')
    await vi.runAllTimersAsync()
    await result
    expect(Date.now() - start).toBeLessThanOrEqual(20150)
    expect(host.open).toHaveBeenCalledTimes(2)
    expect(host.write).not.toHaveBeenCalled()
    expect(log).toHaveBeenCalledWith(expect.stringContaining('"sessionId":"right","ready":false'))
  } finally {
    log.mockRestore()
  }
})
