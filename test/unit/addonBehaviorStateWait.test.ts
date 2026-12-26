import { afterEach, expect, it, vi } from 'vitest'
import { addonBehaviorStateCases } from '../integration/suite/addonBehaviorStateCases'
import { addonT08Cases } from '../integration/suite/addonT08Cases'

const execute = vi.hoisted(() => vi.fn())
vi.mock('vscode', () => ({
  commands: { executeCommand: execute },
  Uri: { file: (path: string) => path },
  workspace: {
    openTextDocument: async () => ({ isDirty: false, getText: () => 'word\n' }),
    fs: { writeFile: async () => {} },
  },
}))

afterEach(() => {
  vi.useRealTimers()
  execute.mockReset()
})

it('T08 先开右侧空组，再打开设置页；握手完成前不移组、不注入调序消息', async () => {
  vi.useFakeTimers()
  const run = addonT08Cases.find(([name]) => name.includes('真实设置页通道调序'))![1]
  const order: string[] = []
  let reads = 0
  const inject = new Error('已到调序入口')
  execute.mockImplementation(async (id: string) => {
    switch (id) {
      case 'vsidian-test-fixture.addon-t07.stats': return { setupCount: 1 }
      case 'onegayi.vsidian._test.addonRuntimeStatus': return { runState: 'enabled' }
      case 'onegayi.vsidian._test.getSessionState': return { found: true, panels: [{ ready: true }] }
      case 'onegayi.vsidian._test.requestViewState': return { addonBehaviors: { registrations: [1, 2, 3] } }
      case 'workbench.action.newGroupRight': order.push('右侧空组'); return
      case 'onegayi.vsidian.openSettings': order.push('设置页'); return
      case 'workbench.action.moveEditorToNextGroup': order.push('移组'); return
      case 'onegayi.vsidian._test.settingsPageInfo':
        order.push('握手')
        return { open: true, ready: ++reads >= 2 }
      case 'onegayi.vsidian._test.injectSettingsPageMessage': throw inject
    }
  })
  const result = run().catch((error: Error) => error)
  await vi.runAllTimersAsync()
  expect(await result).toBe(inject)
  expect(order).toEqual(['右侧空组', '设置页', '握手', '握手'])
})

// 执行实际的 #476 设置页用例，停在组件装载入口。打开命令结束时面板已创建，
// Webview 尚未握手；在这一窗口移动未保活的页面可使握手一直无法到达。
it.each([true, false])('#476 在原组等设置页握手，未就绪不装载组件（最终就绪：%s）', async ready => {
  vi.useFakeTimers()
  const run = addonBehaviorStateCases.find(([name]) => name.includes('设置页挂面'))![1]
  let reads = 0
  let moved = false
  const mount = new Error('已到组件装载入口')
  execute.mockImplementation(async (id: string) => {
    switch (id) {
      case 'vsidian-test-fixture.addon-bstate.stats': return { setupCount: 1 }
      case 'onegayi.vsidian._test.addonRuntimeStatus': return { runState: 'enabled' }
      case 'workbench.action.moveEditorToNextGroup': moved = true; return
      case 'onegayi.vsidian._test.settingsPageInfo':
        return { open: true, ready: ++reads >= 2 && ready && !moved }
      case 'onegayi.vsidian._test.addonOpenSettingsPage': throw mount
    }
  })
  const result = run().catch((error: Error) => error)
  await vi.runAllTimersAsync()
  const error = await result
  expect(execute).toHaveBeenCalledWith('onegayi.vsidian.openSettings')
  expect(moved).toBe(false)
  if (ready) {
    expect(error).toBe(mount)
    expect(reads).toBe(2)
  } else {
    expect(error).toMatchObject({ message: expect.stringMatching(/设置页.*open=true.*ready=false/) })
    expect(execute).not.toHaveBeenCalledWith('onegayi.vsidian._test.addonOpenSettingsPage', expect.anything())
  }
})
