// T08（#628）跨宿主协议纯逻辑单元测试：错误编解码（Error.code 跨端丢失——
// 机器码进 message 前缀）、资源去重键、marker 钩子解析、执行端挂起资源
// 队列（去重/回填/超时/终结收口）与失败分态映射的 remote 分支。

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ExtensionContext } from 'vscode'
import { encodePdfRemoteError, decodePdfRemoteError, pdfRemoteResourceKey, PDF_EXECUTOR_COMMANDS } from '../../src/shared/pdfRemote'
import { activate } from '../../src/pdfExecutor/extension'
import { createPdfRemoteAdapter } from '../../src/host/pdfExport/pdfRemoteAdapter'
import { RemoteResourceQueue } from '../../src/pdfExecutor/resourceQueue'
import { readPdfRemoteTestHooks } from '../../src/host/pdfExport/pdfRemoteTestHooks'
import { PdfExportRemoteChannelError, mapBrowserErrorToFailReason } from '../../src/host/pdfExport/pdfExportJob'

const { commands, writeFile, rename, launch, disposeBrowser } = vi.hoisted(() => ({
  commands: new Map<string, (arg: unknown) => Promise<unknown>>(),
  writeFile: vi.fn(async (_path: string, _bytes: Buffer) => undefined),
  rename: vi.fn(async () => undefined),
  launch: vi.fn(),
  disposeBrowser: vi.fn(),
}))

vi.mock('node:fs', () => ({
  existsSync: (file: string) => file !== 'missing.exe',
  readdirSync: (dir: string) => dir.endsWith('chunks') ? ['chunk.js'] : ['onegayi.vsidian-1.2.3'],
  readFileSync: () => '{"version":"1.2.3"}',
}))
vi.mock('../../src/host/pdfExport/pdfExportSession', () => ({ createBrowserExportSession: launch }))

vi.mock('vscode', () => ({
  extensions: { getExtension: () => ({ extensionPath: '/extensions/executor' }) },
  commands: {
    registerCommand(name: string, handler: (arg: unknown) => Promise<unknown>) {
      commands.set(name, handler)
      return { dispose: () => commands.delete(name) }
    },
  },
  Uri: { file: (path: string) => path, joinPath: (path: string, segment: string) => path + '/' + segment },
  workspace: { fs: { createDirectory: async () => undefined, writeFile, rename } },
}))

describe('本机执行端命令', () => {
  const subscriptions: ExtensionContext['subscriptions'] = []
  const deactivate = () => subscriptions.splice(0).forEach(d => d.dispose())
  beforeEach(() => {
    vi.useFakeTimers()
    launch.mockReturnValue({ renderPage: async () => ({ ready: true }), dispose: disposeBrowser })
    activate({ subscriptions } as ExtensionContext)
  })

  afterEach(() => {
    deactivate()
    vi.useRealTimers()
    vi.clearAllMocks()
  })

  const request = { taskId: 'r', browserPath: 'chrome.exe', payload: {}, options: {}, knownDocFsPaths: [] }

  it('显式路径解析期间同步到达的取消仍命中任务，解析返回后不再启动浏览器', async () => {
    // 不延长发现过程：即使路径存在，真实 resolveExportBrowser 也有一次 await 边界。
    const rendered = commands.get(PDF_EXECUTOR_COMMANDS.renderPage)!(request).catch(error => error)
    const cancelled = await commands.get(PDF_EXECUTOR_COMMANDS.cancelTask)!(request)
    const outcome = await rendered
    expect(launch).not.toHaveBeenCalled()
    expect(cancelled).toEqual({ cancelled: true })
    expect(outcome).toBeInstanceOf(Error)
    expect(await commands.get(PDF_EXECUTOR_COMMANDS.queryTask)!(request)).toMatchObject({ known: false })
  })

  it('浏览器解析失败后任务已从注册表移除', async () => {
    await expect(commands.get(PDF_EXECUTOR_COMMANDS.renderPage)!({ ...request, browserPath: 'missing.exe' }))
      .rejects.toThrow(/configured-path-missing/)
    expect(await commands.get(PDF_EXECUTOR_COMMANDS.queryTask)!(request)).toMatchObject({ known: false })
  })

  it('停用释放等待打印的浏览器、挂起资源和未集齐的分块', async () => {
    await commands.get(PDF_EXECUTOR_COMMANDS.renderPage)!(request)
    const pending = launch.mock.calls[0]![1].resourceResolve.requestBytes('img.png', undefined)
    await commands.get(PDF_EXECUTOR_COMMANDS.writeFileAtomic)!({
      writeId: 'w', targetPath: 'out.pdf', seq: 0, total: 2, base64: 'AQ==',
    })
    deactivate()
    expect(disposeBrowser).toHaveBeenCalledTimes(1)
    expect(vi.getTimerCount()).toBe(0)
    expect(await pending).toEqual({ ok: false, reason: 'inaccessible' })
    expect(writeFile).not.toHaveBeenCalled()
  })

  it('跨宿主传输累计超过 60 秒但持续有进展：三块完整后只落位一次', async () => {
    const adapter = createPdfRemoteAdapter({
      exec: async (command, arg) => {
        await new Promise(resolve => setTimeout(resolve, 35_000))
        return commands.get(command)!(arg)
      },
      resolveResource: async () => ({ ok: false, reason: 'blocked' }),
      readResourceBytes: async () => new Uint8Array(),
      knownDocFsPaths: () => new Set(),
      pageLabel: () => ({ pre: '', mid: '', post: '' }),
      testHooks: () => undefined,
    })
    const bytes = Buffer.alloc(10 * 1024 * 1024, 7)
    bytes[0] = 1
    bytes[bytes.length - 1] = 2
    const written = expect(adapter.writeFile('out.pdf', bytes, false)).resolves.toBeUndefined()
    await vi.advanceTimersByTimeAsync(70_000)
    expect(writeFile).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(35_000)
    await written
    expect(writeFile).toHaveBeenCalledTimes(1)
    const [tmp, assembled] = writeFile.mock.calls[0]!
    expect(assembled.equals(bytes)).toBe(true)
    expect(rename).toHaveBeenCalledExactlyOnceWith(tmp, 'out.pdf', { overwrite: false })
    expect(vi.getTimerCount()).toBe(0)
  })

  it('空闲超时后拒绝孤立续块，不重建残缺写入', async () => {
    const write = commands.get(PDF_EXECUTOR_COMMANDS.writeFileAtomic)!
    const first = { writeId: 'w', targetPath: 'out.pdf', seq: 0, total: 2, base64: 'AQ==' }
    expect(await write(first)).toEqual({ assembling: true, received: 1, total: 2 })
    await vi.advanceTimersByTimeAsync(61_000)
    await expect(write({ ...first, seq: 1 })).rejects.toThrow(/bad-request/)
    expect(writeFile).not.toHaveBeenCalled()
    expect(vi.getTimerCount()).toBe(0)
  })
})

describe('pdfRemote 错误编解码', () => {
  it('编码后 message 携带机器码前缀，解码还原 code 与原文', () => {
    const error = encodePdfRemoteError('not-ready', '导出页未就绪：细节')
    expect(error).toBeInstanceOf(Error)
    const decoded = decodePdfRemoteError(error)
    expect(decoded).toEqual({ code: 'not-ready', message: '导出页未就绪：细节' })
  })

  it('非协议形态（普通 Error）解码返回 undefined', () => {
    expect(decodePdfRemoteError(new Error('普通错误'))).toBeUndefined()
    expect(decodePdfRemoteError('字符串')).toBeUndefined()
    expect(decodePdfRemoteError(undefined)).toBeUndefined()
  })

  it('message 含多行/特殊字符时仍可还原', () => {
    const error = encodePdfRemoteError('write-failed', 'line1\nline2: [bracket]')
    expect(decodePdfRemoteError(error)).toEqual({ code: 'write-failed', message: 'line1\nline2: [bracket]' })
  })
})

describe('pdfRemote 资源去重键', () => {
  it('doc + src 组合；doc 缺省与空串同键（server 侧空串归一为无身份）', () => {
    expect(pdfRemoteResourceKey('a.png', '/d/x.md')).toBe(`/d/x.md\u0000a.png`)
    expect(pdfRemoteResourceKey('a.png', undefined)).toBe(`\u0000a.png`)
    expect(pdfRemoteResourceKey('a.png', undefined)).toBe(pdfRemoteResourceKey('a.png', ''))
    expect(pdfRemoteResourceKey('a.png', '/d/x.md')).not.toBe(pdfRemoteResourceKey('b.png', '/d/x.md'))
  })
})

describe('readPdfRemoteTestHooks（marker 文件）', () => {
  it('hooks=true 且路径合法时解析出注入面', () => {
    const hooks = readPdfRemoteTestHooks(
      () => JSON.stringify({ hooks: true, saveTarget: 'D:/out/a.pdf', targetDir: 'D:/out' }),
      '/ws',
    )
    expect(hooks).toEqual({ hooks: true, saveTarget: 'D:/out/a.pdf', targetDir: 'D:/out' })
  })

  it('缺席/损坏/hooks 非 true 返回 undefined（不静默扩大钩子面）', () => {
    const boom = (): string => {
      throw new Error('ENOENT')
    }
    expect(readPdfRemoteTestHooks(boom, '/ws')).toBeUndefined()
    expect(readPdfRemoteTestHooks(() => 'not json', '/ws')).toBeUndefined()
    expect(readPdfRemoteTestHooks(() => JSON.stringify({ hooks: false }), '/ws')).toBeUndefined()
    expect(readPdfRemoteTestHooks(() => JSON.stringify({ hooks: true }), undefined)).toBeUndefined()
  })

  it('空串路径字段被剔除', () => {
    expect(readPdfRemoteTestHooks(() => JSON.stringify({ hooks: true, saveTarget: '' }), '/ws'))
      .toEqual({ hooks: true })
  })
})

describe('RemoteResourceQueue（执行端挂起资源队列）', () => {
  it('同 key 并发请求共享一条目，回填一次唤醒全部等待者', async () => {
    const queue = new RemoteResourceQueue({ timeoutMs: 5_000 })
    const p1 = queue.request('img.png', '/d/a.md')
    const p2 = queue.request('img.png', '/d/a.md')
    expect(queue.pendingList()).toEqual([
      { key: pdfRemoteResourceKey('img.png', '/d/a.md'), src: 'img.png', doc: '/d/a.md' },
    ])
    queue.provide([{ key: pdfRemoteResourceKey('img.png', '/d/a.md'), ok: true, contentType: 'image/png', base64: Buffer.from([1, 2, 3]).toString('base64') }])
    expect(await p1).toEqual({ ok: true, contentType: 'image/png', bytes: Buffer.from([1, 2, 3]) })
    expect(await p2).toEqual({ ok: true, contentType: 'image/png', bytes: Buffer.from([1, 2, 3]) })
    expect(queue.pendingList()).toEqual([])
  })

  it('等待超时以 inaccessible 收口（远端不响应不悬挂）', async () => {
    const queue = new RemoteResourceQueue({ timeoutMs: 20 })
    const outcome = await queue.request('img.png', undefined)
    expect(outcome).toEqual({ ok: false, reason: 'inaccessible' })
  })

  it('失败回填按给定 reason 呈现；未知 key 迟到回填忽略', async () => {
    const queue = new RemoteResourceQueue({ timeoutMs: 5_000 })
    const p = queue.request('x.png', undefined)
    queue.provide([{ key: pdfRemoteResourceKey('x.png', undefined), ok: false, reason: 'not-found' }])
    expect(await p).toEqual({ ok: false, reason: 'not-found' })
    queue.provide([{ key: pdfRemoteResourceKey('x.png', undefined), ok: true, contentType: 'image/png', base64: '' }])
    expect(queue.pendingList()).toEqual([])
  })

  it('failAll 收口全部在途等待（任务终结路径）', async () => {
    const queue = new RemoteResourceQueue({ timeoutMs: 5_000 })
    const p1 = queue.request('a.png', undefined)
    const p2 = queue.request('b.png', undefined)
    queue.failAll({ ok: false, reason: 'blocked' })
    expect(await p1).toEqual({ ok: false, reason: 'blocked' })
    expect(await p2).toEqual({ ok: false, reason: 'blocked' })
    expect(queue.pendingList()).toEqual([])
  })

  it('dispose 后新请求直接 blocked', async () => {
    const queue = new RemoteResourceQueue({ timeoutMs: 5_000 })
    queue.dispose()
    expect(await queue.request('a.png', undefined)).toEqual({ ok: false, reason: 'blocked' })
  })

  it('空 src 直接 blocked（与 /res 守卫同口径）', async () => {
    const queue = new RemoteResourceQueue({ timeoutMs: 5_000 })
    expect(await queue.request('', undefined)).toEqual({ ok: false, reason: 'blocked' })
  })
})

describe('mapBrowserErrorToFailReason 的 remote 分支', () => {
  it('missing → executor-missing；unreachable → executor-unreachable', () => {
    expect(mapBrowserErrorToFailReason(new PdfExportRemoteChannelError('x', 'missing'))).toBe('executor-missing')
    expect(mapBrowserErrorToFailReason(new PdfExportRemoteChannelError('x', 'unreachable'))).toBe('executor-unreachable')
    expect(mapBrowserErrorToFailReason(new PdfExportRemoteChannelError('x'))).toBe('executor-unreachable')
  })
})
