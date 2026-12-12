// 设置消息 → 宿主通知的取消令牌 → 实际 fetch；取消不能冒充网络故障。
import { describe, expect, it, vi } from 'vitest'
import { createJiebaWiring } from '../../src/host/jiebaResourceWiring'
import { RuntimeResourceService } from '../../src/host/runtimeResourceService'
import { createSettingsPage } from '../../src/host/settingsPage'

const host = vi.hoisted(() => ({
  withProgress: vi.fn(), warn: vi.fn(), info: vi.fn(), rename: vi.fn(), command: vi.fn(),
}))

vi.mock('vscode', () => ({
  ProgressLocation: { Notification: 15 },
  commands: { executeCommand: host.command },
  Uri: { joinPath: (...parts: string[]) => parts.join('/') },
  window: { withProgress: host.withProgress, showWarningMessage: host.warn, showInformationMessage: host.info },
  workspace: {
    fs: {
      readFile: async () => { throw new Error('missing') },
      stat: async () => ({}),
      createDirectory: vi.fn(),
      delete: vi.fn(),
      rename: host.rename,
    },
  },
}))

describe('设置页的 Jieba 资源任务（#791）', () => {
  it('打开目录沿用已安装版本和实际执行宿主的 globalStorage 根', async () => {
    const verify = vi.spyOn(RuntimeResourceService.prototype, 'verify').mockResolvedValue(true)
    try {
      const context = { globalStorageUri: 'remote-storage' } as never
      const settings = { getSnapshot: () => ({}) } as never
      const wiring = createJiebaWiring(context, settings)
      const page = createSettingsPage(context, settings, {} as never, undefined, undefined, undefined, wiring)
      await wiring.service.verifyInstalled()
      page.injectMessage({ kind: 'wordSegment.openDirectory' })
      await vi.waitFor(() => expect(host.command).toHaveBeenCalledExactlyOnceWith(
        'revealFileInOS', 'remote-storage/jieba-wasm/2.4.0'))
    } finally {
      verify.mockRestore()
    }
  })

  it('仅主动下载时显示可取消的通知；取消后中止网络、恢复空闲并释放监听', async () => {
    const context = { globalStorageUri: 'storage' } as never
    const settings = { getSnapshot: () => ({}) } as never
    const wiring = createJiebaWiring(context, settings)
    const page = createSettingsPage(context, settings, {} as never, undefined, undefined, undefined, wiring)
    let cancel!: () => void
    const dispose = vi.fn()
    host.withProgress.mockImplementation((_options, work) => work({ report: vi.fn() }, {
      isCancellationRequested: false,
      onCancellationRequested: (listener: () => void) => { cancel = listener; return { dispose } },
    }))
    const request = vi.spyOn(globalThis, 'fetch').mockImplementation((_url, options) =>
      new Promise<Response>((_resolve, reject) => {
        options?.signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
      }))
    try {
      await wiring.service.verifyInstalled()
      expect(request).not.toHaveBeenCalled()
      page.injectMessage({ kind: 'wordSegment.download' })
      await vi.waitFor(() => expect(request).toHaveBeenCalledOnce())
      expect(host.withProgress).toHaveBeenCalledWith(
        expect.objectContaining({ cancellable: true, location: 15 }), expect.any(Function))
      expect(wiring.service.getState().status).toBe('downloading')
      cancel()
      await vi.waitFor(() => expect(dispose).toHaveBeenCalledOnce())
      expect(request.mock.calls[0][1]?.signal?.aborted).toBe(true)
      expect(wiring.service.getState()).toMatchObject({ installed: false, status: 'idle', notice: null })
      expect(host.rename).not.toHaveBeenCalled()
      expect(host.info).not.toHaveBeenCalled()
      expect(host.warn).not.toHaveBeenCalled()
    } finally {
      request.mockRestore()
    }
  })
})
