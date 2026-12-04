import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Uri } from 'vscode'
import { AddonExportConverterService } from '../../src/host/addons/addonExportConverters'
import { createMermaidExportConverter, openMermaidExportWorker, type MermaidExportWorkerPort } from '../../src/host/markdownExport/mermaidConverter'
import type { AddonExportConvertRequest } from '../../src/shared/addonExportApi'
import { installHostLocale } from '../../src/shared/locales'

const vscode = vi.hoisted(() => ({ createWebviewPanel: vi.fn() }))
vi.mock('vscode', () => ({
  window: { createWebviewPanel: vscode.createWebviewPanel },
  Uri: { joinPath: (base: string, ...parts: string[]) => [base, ...parts].join('/') },
  ViewColumn: { Active: 1 },
}))

installHostLocale('en')
afterEach(() => { vi.useRealTimers(); installHostLocale('en') })

const request = {
  format: 'svg', theme: 'dark', target: {
    kind: 'code-fence', language: 'mmd', info: 'mmd test', source: 'graph TD; A-->B', notePath: '/vault/note.md',
  },
} satisfies AddonExportConvertRequest
const svg = '<svg xmlns="http://www.w3.org/2000/svg"></svg>'
const png = 'iVBORw0KGgo='

function workerFixture() {
  const dataListeners = new Set<(message: unknown) => void>()
  const closeListeners = new Set<() => void>()
  const emit = (data: unknown) => { for (const listener of dataListeners) listener(data) }
  const userClosesPanel = () => { for (const listener of closeListeners) listener() }
  const port = {
    start: vi.fn(),
    postMessage: vi.fn<MermaidExportWorkerPort['postMessage']>(async () => true),
    onDidReceiveMessage: (listener: (message: unknown) => void) => {
      dataListeners.add(listener)
      return { dispose: () => dataListeners.delete(listener) }
    },
    onDidDispose: (listener: () => void) => {
      closeListeners.add(listener)
      return { dispose: () => closeListeners.delete(listener) }
    },
    dispose: vi.fn(userClosesPanel),
  } satisfies MermaidExportWorkerPort
  return { port, emit, userClosesPanel, dataListeners, closeListeners }
}

function fixture(timeoutMs?: number) {
  const worker = workerFixture()
  const openWorker = vi.fn(() => worker.port)
  const service = new AddonExportConverterService()
  service.registerBuiltinConverter(createMermaidExportConverter(openWorker))
  const controller = new AbortController()
  const pool = service.createExecutionPool({ signal: controller.signal, timeoutMs })
  return { ...worker, pool, controller, openWorker }
}

describe('built-in Mermaid export converter', () => {
  it('opens the webview lazily, waits for ready, and correlates SVG and PNG responses on the same panel', async () => {
    const f = fixture()
    expect(f.openWorker).not.toHaveBeenCalled()
    const a = f.pool.convert(request)
    const b = f.pool.convert({ ...request, format: 'png' })
    await vi.waitFor(() => expect(f.port.start).toHaveBeenCalledTimes(1))
    expect(f.port.postMessage).not.toHaveBeenCalled()
    f.emit({ type: 'ready' })
    await vi.waitFor(() => expect(f.port.postMessage).toHaveBeenCalledTimes(2))
    const [one, two] = f.port.postMessage.mock.calls.map(([message]) => message)
    expect(one).toMatchObject({ type: 'render', format: 'svg', theme: 'dark', source: request.target.source })
    expect(two).toMatchObject({ type: 'render', format: 'png' })
    f.emit({ type: 'render.result', id: two.id, format: 'png', base64: png })
    f.emit({ type: 'render.result', id: one.id, format: 'svg', svg })
    expect(await a).toMatchObject({ ok: true, converterId: 'builtin.mermaid', format: 'svg', bytes: new TextEncoder().encode(svg) })
    expect(await b).toMatchObject({ ok: true, format: 'png', bytes: Buffer.from(png, 'base64') })
    expect(f.openWorker).toHaveBeenCalledTimes(1)
    await f.pool.dispose()
    expect(f.port.dispose).toHaveBeenCalledTimes(1)
    expect(f.dataListeners.size + f.closeListeners.size).toBe(0)
  })

  it('exposes trusted PNG→SVG fallback with the actual format', async () => {
    const f = fixture()
    const result = f.pool.convert({ ...request, format: 'png' })
    await vi.waitFor(() => expect(f.port.start).toHaveBeenCalled())
    f.emit({ type: 'ready' })
    await vi.waitFor(() => expect(f.port.postMessage).toHaveBeenCalled())
    f.emit({ type: 'render.result', id: f.port.postMessage.mock.calls[0][0].id, format: 'svg', svg })
    expect(await result).toMatchObject({ ok: true, format: 'svg', fellBackFrom: 'png' })
    await f.pool.dispose()
  })

  it.each(['abort', 'close'] as const)('ends pending work when the export is cancelled or the user closes the panel (%s)', async scenario => {
    const f = fixture()
    const result = f.pool.convert(request)
    await vi.waitFor(() => expect(f.port.start).toHaveBeenCalled())
    if (scenario === 'abort') f.controller.abort()
    else f.userClosesPanel()
    expect(await result).toMatchObject({ ok: false })
    f.emit({ type: 'ready' })
    expect(f.port.postMessage).not.toHaveBeenCalled()
    await f.pool.dispose()
    expect(f.port.dispose).toHaveBeenCalledTimes(scenario === 'abort' ? 1 : 0)
    expect(f.dataListeners.size + f.closeListeners.size).toBe(0)
  })

  it('reports a render error without throwing and ignores replies for unknown requests', async () => {
    const f = fixture()
    const result = f.pool.convert(request)
    await vi.waitFor(() => expect(f.port.start).toHaveBeenCalled())
    f.emit({ type: 'ready' })
    await vi.waitFor(() => expect(f.port.postMessage).toHaveBeenCalled())
    const { id } = f.port.postMessage.mock.calls[0][0]
    f.emit({ type: 'render.result', id: id + 1, format: 'svg', svg })
    f.emit({ type: 'render.result', id, error: 'invalid syntax' })
    expect(await result).toMatchObject({ ok: false, reason: expect.stringContaining('invalid syntax') })
    await f.pool.dispose()
  })

  it('discards a hung worker after the per-render timeout, then lazily opens and reuses a fresh one', async () => {
    vi.useFakeTimers()
    const f = fixture(25)
    const fresh = workerFixture()
    f.openWorker.mockReturnValueOnce(f.port).mockReturnValue(fresh.port)
    const hung = f.pool.convert(request)
    await vi.advanceTimersByTimeAsync(0)
    f.emit({ type: 'ready' })
    await vi.advanceTimersByTimeAsync(0)
    expect(f.port.postMessage).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(25)
    await expect(hung).resolves.toMatchObject({ ok: false, reason: 'Diagram conversion timed out.' })
    expect(f.port.dispose).toHaveBeenCalledTimes(1)
    expect(f.dataListeners.size + f.closeListeners.size).toBe(0)
    expect(f.openWorker).toHaveBeenCalledTimes(1)

    for (let n = 0; n < 2; n++) {
      const pending = f.pool.convert(request)
      await vi.advanceTimersByTimeAsync(0)
      if (n === 0) fresh.emit({ type: 'ready' })
      await vi.advanceTimersByTimeAsync(0)
      const { id } = fresh.port.postMessage.mock.calls[n][0]
      f.emit({ type: 'render.result', id, error: 'late reply from disposed worker' })
      fresh.emit({ type: 'render.result', id, format: 'svg', svg })
      await expect(pending).resolves.toMatchObject({ ok: true, bytes: new TextEncoder().encode(svg) })
    }
    expect(f.openWorker).toHaveBeenCalledTimes(2)
    await f.pool.dispose()
    expect(fresh.port.dispose).toHaveBeenCalledTimes(1)
    await expect(f.pool.convert(request)).resolves.toMatchObject({ ok: false })
    expect(f.openWorker).toHaveBeenCalledTimes(2)
  })

  it('does not discard an independently queued render when another request is cancelled', async () => {
    const old = workerFixture()
    const fresh = workerFixture()
    const open = vi.fn().mockReturnValueOnce(old.port).mockReturnValueOnce(fresh.port)
    const lifetime = new AbortController()
    const controller = new AbortController()
    const session = await createMermaidExportConverter(open).createSession(lifetime.signal)
    const hung = session.convert(request, controller.signal)
    const queued = session.convert(request, new AbortController().signal)
    old.emit({ type: 'ready' })
    await vi.waitFor(() => expect(old.port.postMessage).toHaveBeenCalledTimes(2))
    controller.abort()
    await expect(hung).resolves.toMatchObject({ ok: false })
    expect(old.port.dispose).toHaveBeenCalledTimes(1)
    fresh.emit({ type: 'ready' })
    await vi.waitFor(() => expect(fresh.port.postMessage).toHaveBeenCalledTimes(1))
    const { id } = fresh.port.postMessage.mock.calls[0][0]
    fresh.emit({ type: 'render.result', id, format: 'svg', svg })
    await expect(queued).resolves.toMatchObject({ ok: true })
    lifetime.abort()
    await expect(session.convert(request, new AbortController().signal)).resolves.toMatchObject({ ok: false })
    expect(open).toHaveBeenCalledTimes(2)
    expect(fresh.port.dispose).toHaveBeenCalledTimes(1)
  })

  it('keeps the next generation alive when an older render times out before it can be resent', async () => {
    vi.useFakeTimers()
    const f = fixture(25)
    const fresh = workerFixture()
    f.openWorker.mockReturnValueOnce(f.port).mockReturnValueOnce(fresh.port)
    const first = f.pool.convert(request)
    await vi.advanceTimersByTimeAsync(0)
    f.emit({ type: 'ready' })
    await vi.advanceTimersByTimeAsync(10)
    const second = f.pool.convert({ ...request, format: 'png' })
    await vi.advanceTimersByTimeAsync(15)
    await expect(first).resolves.toMatchObject({ ok: false, reason: 'Diagram conversion timed out.' })
    expect(f.port.postMessage).toHaveBeenCalledTimes(2)
    expect(f.port.dispose).toHaveBeenCalledTimes(1)
    expect(fresh.port.start).toHaveBeenCalledTimes(1)
    expect(fresh.port.postMessage).not.toHaveBeenCalled()

    const third = f.pool.convert(request)
    await vi.advanceTimersByTimeAsync(10)
    await expect(second).resolves.toMatchObject({ ok: false, reason: 'Diagram conversion timed out.' })
    expect(fresh.port.dispose).not.toHaveBeenCalled()
    expect(f.openWorker).toHaveBeenCalledTimes(2)
    fresh.emit({ type: 'ready' })
    await vi.advanceTimersByTimeAsync(0)
    expect(fresh.port.postMessage).toHaveBeenCalledTimes(1)
    const { id } = fresh.port.postMessage.mock.calls[0][0]
    fresh.emit({ type: 'render.result', id, format: 'svg', svg })
    await expect(third).resolves.toMatchObject({ ok: true, format: 'svg' })
    await f.pool.dispose()
  })

  it.each(['pending', 'false'] as const)(
    'keeps the new Worker alive when an older request times out while its resend acknowledgement is %s', async mode => {
      vi.useFakeTimers()
      const f = fixture(25)
      const fresh = workerFixture()
      f.openWorker.mockReturnValueOnce(f.port).mockReturnValue(fresh.port)
      let acknowledge!: (posted: boolean) => void
      fresh.port.postMessage.mockImplementationOnce(() => new Promise(resolve => { acknowledge = resolve }))
      const first = f.pool.convert(request)
      await vi.advanceTimersByTimeAsync(0)
      f.emit({ type: 'ready' })
      await vi.advanceTimersByTimeAsync(10)
      const older = f.pool.convert(request)
      await vi.advanceTimersByTimeAsync(15)
      await expect(first).resolves.toMatchObject({ ok: false, reason: 'Diagram conversion timed out.' })
      expect(f.port.dispose).toHaveBeenCalledOnce()

      fresh.emit({ type: 'ready' })
      await vi.advanceTimersByTimeAsync(0)
      expect(fresh.port.postMessage).toHaveBeenCalledOnce()
      const current = f.pool.convert(request)
      await vi.advanceTimersByTimeAsync(0)
      const { id } = fresh.port.postMessage.mock.calls[1][0]
      if (mode === 'false') acknowledge(false)
      // 在处理 Thenable 结算之前触发旧请求的超时。
      vi.advanceTimersByTime(10)
      await expect(older).resolves.toMatchObject({ ok: false, reason: 'Diagram conversion timed out.' })
      if (mode === 'pending') acknowledge(false)
      expect(fresh.port.dispose).not.toHaveBeenCalled()
      expect(f.openWorker).toHaveBeenCalledTimes(2)

      fresh.emit({ type: 'render.result', id, format: 'svg', svg })
      await expect(current).resolves.toMatchObject({ ok: true, format: 'svg' })
      await f.pool.dispose()
    },
  )

  it('does not dispose a starting Worker when a request that was never sent is aborted', async () => {
    const { port, emit } = workerFixture()
    const session = await createMermaidExportConverter(() => port).createSession(new AbortController().signal)
    const controller = new AbortController()
    const waiting = session.convert(request, controller.signal)
    const other = session.convert(request, new AbortController().signal)
    controller.abort()
    await expect(waiting).resolves.toMatchObject({ ok: false })
    expect(port.dispose).not.toHaveBeenCalled()
    emit({ type: 'ready' })
    await vi.waitFor(() => expect(port.postMessage).toHaveBeenCalledTimes(1))
    const { id } = port.postMessage.mock.calls[0][0]
    emit({ type: 'render.result', id, format: 'svg', svg })
    await expect(other).resolves.toMatchObject({ ok: true })
    await session.dispose()
  })

  it('uses the localized unavailable result for the structured Worker error code', async () => {
    installHostLocale('zh-cn')
    const f = fixture()
    const result = f.pool.convert(request)
    await vi.waitFor(() => expect(f.port.start).toHaveBeenCalled())
    f.emit({ type: 'ready' })
    await vi.waitFor(() => expect(f.port.postMessage).toHaveBeenCalled())
    const { id } = f.port.postMessage.mock.calls[0][0]
    f.emit({ type: 'render.result', id, code: 'worker-unavailable', error: 'stale English diagnostic' })
    await expect(result).resolves.toEqual({ ok: false, reason: 'Mermaid 导出渲染器不可用。' })
    await f.pool.dispose()
  })
})

it('uses one fresh nonce per Worker HTML, shared by CSP and both module scripts', () => {
  const cspSource = 'https://fixture.vscode-cdn.net'
  function startPanel() {
    const webview = { cspSource, html: '', asWebviewUri: (uri: string) => cspSource + uri }
    vscode.createWebviewPanel.mockReturnValueOnce({ webview })
    openMermaidExportWorker('/extension' as unknown as Uri).start()
    const scripts = [...webview.html.matchAll(/<script type="module" nonce="([^"]+)" src="([^"]+)">/g)]
    expect(scripts.map(match => match[2])).toEqual([
      cspSource + '/extension/out/webview/mermaid.js',
      cspSource + '/extension/out/webview/mermaidExportWorker.js',
    ])
    const nonce = scripts[0][1]
    expect(scripts[1][1]).toBe(nonce)
    expect(webview.html).toContain(
      `<script nonce="${nonce}" src="${cspSource}/extension/out/webview/katex.min.js"></script>`,
    )
    const html = webview.html.replace(/&#(?:39|x27);|&apos;/g, "'")
    expect(html).toContain(`default-src 'none'; script-src 'nonce-${nonce}' ${cspSource}; style-src 'unsafe-inline'; img-src data:;`)
    return nonce
  }
  expect(startPanel()).not.toBe(startPanel())
})
