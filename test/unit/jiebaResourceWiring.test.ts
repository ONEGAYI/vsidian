// 设置消息 → 宿主通知的取消令牌 → 实际 fetch；取消不能冒充网络故障。
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createJiebaWiring } from '../../src/host/jiebaResourceWiring'
import { RuntimeResourceService } from '../../src/host/runtimeResourceService'
import { createSettingsPage } from '../../src/host/settingsPage'
import { SettingsService } from '../../src/host/settingsService'
import { PRODUCTION_SETTING_DEFINITIONS } from '../../src/shared/settings'
import { formatJiebaErrorDetail } from '../../src/shared/jiebaManifest'
import { installLocale } from '../../src/shared/i18n'
import { zhCn } from '../../src/shared/locales/zh-cn'
import { en } from '../../src/shared/locales/en'

const host = vi.hoisted(() => ({
  withProgress: vi.fn(), warn: vi.fn(), info: vi.fn(), rename: vi.fn(), command: vi.fn(),
  watch: vi.fn(), remove: vi.fn(), create: vi.fn(),
}))

vi.mock('vscode', () => ({
  ProgressLocation: { Notification: 15 },
  commands: { executeCommand: host.command },
  Uri: {
    joinPath: (root: { fsPath: string }, ...parts: string[]) => {
      const fsPath = [root.fsPath, ...parts].join('/')
      return { fsPath, toString: () => 'vscode-userdata:' + fsPath }
    },
    file: (fsPath: string) => ({ fsPath }),
  },
  RelativePattern: class { constructor(public base: unknown, public pattern: string) {} },
  window: { withProgress: host.withProgress, showWarningMessage: host.warn, showInformationMessage: host.info },
  workspace: {
    createFileSystemWatcher: host.watch,
    fs: {
      readFile: async () => { throw new Error('missing') },
      stat: async () => ({}),
      createDirectory: host.create,
      delete: host.remove,
      rename: host.rename,
    },
  },
}))

const subscriptions: Array<{ dispose(): void }> = []
const context = { globalStorageUri: { fsPath: '/remote-storage' }, subscriptions } as never
const dispose = vi.fn()
let notify: () => void

beforeEach(() => {
  vi.clearAllMocks()
  host.watch.mockReturnValue({
    onDidChange: (listener: () => void) => { notify = listener },
    onDidCreate: vi.fn(), onDidDelete: vi.fn(), dispose,
  })
})

afterEach(() => {
  for (const sub of subscriptions.splice(0)) sub.dispose()
  vi.restoreAllMocks()
})

describe('Jieba 旧设置与原位接管（#798）', () => {
  it('监听失败不阻止复核已装版；原四键、路径、面板 URI 不改写', async () => {
    host.watch.mockImplementationOnce(() => { throw new Error('watch unavailable') })
    vi.spyOn(RuntimeResourceService.prototype, 'verify').mockResolvedValue(true)
    const fetch = vi.spyOn(globalThis, 'fetch')
    const overlay = {
      'editor.wordSegmentEngine': 'jieba', 'editor.wordSegmentSource': 'local',
      'editor.wordSegmentJiebaUrl': 'https://mirror.example/pkg', 'editor.wordSegmentJiebaLocalPath': 'D:/old.tgz',
    }
    const update = vi.fn()
    const settings = new SettingsService({
      get: <T>(key: string) => key === 'vsidian.settings' ? overlay as T : undefined,
      update,
    }, PRODUCTION_SETTING_DEFINITIONS)
    const wiring = createJiebaWiring(context, settings)
    await vi.waitFor(() => expect(wiring.service.getState().installed).toBe(true))
    expect(host.watch).toHaveBeenCalledOnce()
    expect(settings.getSnapshot()).toMatchObject(overlay)
    expect(wiring.stateFor({ asWebviewUri: uri => uri }).resources).toEqual({
      js: 'vscode-userdata:/remote-storage/jieba-wasm/2.4.0/jieba_rs_wasm.js',
      wasm: 'vscode-userdata:/remote-storage/jieba-wasm/2.4.0/jieba_rs_wasm_bg.wasm',
    })
    for (const operation of [update, host.create, host.rename, host.remove, fetch]) expect(operation).not.toHaveBeenCalled()
  })

  it('监听覆盖旧目录的复制和失效；撤销后不再复核，外部变更不播报安装成功', async () => {
    const verify = vi.spyOn(RuntimeResourceService.prototype, 'verify').mockResolvedValue(false)
    const wiring = createJiebaWiring(context, {} as never)
    await vi.waitFor(() => expect(host.watch).toHaveBeenCalledOnce())
    await vi.waitFor(() => expect(verify).toHaveBeenCalledOnce())
    verify.mockResolvedValue(true)
    notify()
    await vi.waitFor(() => expect(wiring.service.getState().installed).toBe(true))
    verify.mockResolvedValue(false)
    notify()
    await vi.waitFor(() => expect(wiring.service.getState().installed).toBe(false))
    expect(host.info).not.toHaveBeenCalled()
    expect(host.warn).not.toHaveBeenCalled()
    for (const sub of subscriptions.splice(0)) sub.dispose()
    expect(dispose).toHaveBeenCalledOnce()
  })

  it('点击删除先确认，只移除旧目录中通过复核的当前版本，取消保留原件', async () => {
    vi.spyOn(RuntimeResourceService.prototype, 'verify').mockResolvedValue(true)
    const settings = { getSnapshot: () => ({}) } as never
    const wiring = createJiebaWiring(context, settings)
    const page = createSettingsPage(context, settings, {} as never, undefined, undefined, undefined, wiring)
    await vi.waitFor(() => expect(wiring.service.getState().installed).toBe(true))
    host.warn.mockResolvedValueOnce(undefined)
    page.injectMessage({ kind: 'wordSegment.delete' })
    await vi.waitFor(() => expect(host.warn).toHaveBeenCalledWith(
      expect.any(String), { modal: true }, expect.any(String)))
    expect(host.remove).not.toHaveBeenCalled()
    expect(wiring.service.getState().installed).toBe(true)
    host.warn.mockImplementationOnce(async (_message, _options, confirm) => confirm)
    page.injectMessage({ kind: 'wordSegment.delete' })
    await vi.waitFor(() => expect(wiring.service.getState().installed).toBe(false))
    expect(host.remove).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ fsPath: '/remote-storage/jieba-wasm/2.4.0' }),
      { recursive: true, useTrash: false })
  })
})

describe('设置页的 Jieba 资源任务（#791）', () => {
  it('打开目录沿用已安装版本和实际执行宿主的 globalStorage 根', async () => {
    const verify = vi.spyOn(RuntimeResourceService.prototype, 'verify').mockResolvedValue(true)
    try {
      const settings = { getSnapshot: () => ({}) } as never
      const wiring = createJiebaWiring(context, settings)
      const page = createSettingsPage(context, settings, {} as never, undefined, undefined, undefined, wiring)
      await vi.waitFor(() => expect(wiring.service.getState().installed).toBe(true))
      page.injectMessage({ kind: 'wordSegment.openDirectory' })
      await vi.waitFor(() => expect(host.command).toHaveBeenCalledExactlyOnceWith(
        'revealFileInOS', expect.objectContaining({ fsPath: '/remote-storage/jieba-wasm/2.4.0' })))
    } finally {
      verify.mockRestore()
    }
  })

  it('仅主动下载时显示可取消的通知；取消后中止网络、恢复空闲并释放监听', async () => {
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

  it('将常见技术报错映射为本地化可读说明，并去掉前导 Error: 前缀', () => {
    installLocale('zh-cn', zhCn)
    expect(formatJiebaErrorDetail('jieba_rs_wasm.js: sha256 mismatch')).toBe('文件校验未通过（jieba_rs_wasm.js）')
    expect(formatJiebaErrorDetail('Error: resource directory does not match manifest')).toBe('资源目录内容与清单不符')
    expect(formatJiebaErrorDetail('Error: EACCES permission denied')).toBe('EACCES permission denied')
    installLocale('en', en)
    expect(formatJiebaErrorDetail('jieba_rs_wasm.js: sha256 mismatch')).toBe('Checksum mismatch (jieba_rs_wasm.js)')
    expect(formatJiebaErrorDetail('Error: resource directory does not match manifest')).toBe('Resource folder contents do not match manifest')
    installLocale('zh-cn', zhCn)
  })
})
