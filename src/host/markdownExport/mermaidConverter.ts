import { randomUUID } from 'node:crypto'
import * as vscode from 'vscode'
import type { AddonExportConverterDeclaration, AddonExportConverterSession, AddonExportConvertResult } from '../../shared/addonExportApi'
import { escapeHtml } from '../../shared/frontmatterTable'
import { t } from '../../shared/i18n'
import { mermaidErrorDetail, type MermaidExportRender } from '../../shared/mermaidExportProtocol'

export interface MermaidExportWorkerPort {
  start(): void
  postMessage(message: MermaidExportRender): PromiseLike<boolean>
  onDidReceiveMessage(listener: (message: unknown) => void): { dispose(): void }
  onDidDispose(listener: () => void): { dispose(): void }
  dispose(): void
}

interface PendingRender {
  message: MermaidExportRender
  signal: AbortSignal
  abort: () => void
  resolve: (result: AddonExportConvertResult) => void
  state: 'queued' | 'sending' | 'sent'
  sentGeneration?: number
}

interface ActiveWorker {
  port: MermaidExportWorkerPort
  generation: number
  ready: boolean
  subscriptions: { dispose(): void }[]
}

function failure(key: string, params?: { reason: string }): AddonExportConvertResult {
  return { ok: false, reason: t(key, params) }
}

function createSession(openWorker: () => MermaidExportWorkerPort, lifetime: AbortSignal): AddonExportConverterSession {
  const pending = new Map<number, PendingRender>()
  const unavailable = () => failure('host.markdownExport.mermaidWorkerUnavailable')
  const cancelled = () => failure('host.addonExportConverterCancelled')
  let nextId = 0
  let nextGeneration = 0
  let worker: ActiveWorker | undefined
  let disposed = false

  function finish(id: number, result: AddonExportConvertResult): void {
    const job = pending.get(id)
    if (!job) return
    pending.delete(id)
    job.signal.removeEventListener('abort', job.abort)
    job.resolve(result)
  }
  function finishAll(result: AddonExportConvertResult): void {
    for (const id of pending.keys()) finish(id, result)
  }
  function send(run: ActiveWorker, job: PendingRender): void {
    const { message } = job
    const isCurrent = () => run === worker && pending.get(message.id) === job
    const sendFailed = () => { if (isCurrent()) finish(message.id, unavailable()) }
    void Promise.resolve().then(() => {
      if (!isCurrent()) return
      job.state = 'sending'
      return run.port.postMessage(message)
    }).then(sent => {
      if (!isCurrent()) return
      if (sent !== true) return sendFailed()
      job.state = 'sent'
      job.sentGeneration = run.generation
    }, sendFailed)
  }
  function resetWorker(disposePort: boolean): void {
    const run = worker
    worker = undefined
    if (!run) return
    for (const job of pending.values()) {
      job.state = 'queued'
      job.sentGeneration = undefined
    }
    for (const subscription of run.subscriptions) subscription.dispose()
    if (disposePort) run.port.dispose()
  }
  function close(): void {
    if (disposed) return
    disposed = true
    lifetime.removeEventListener('abort', close)
    finishAll(cancelled())
    resetWorker(true)
  }
  function receive(run: ActiveWorker, message: unknown): void {
    if (run !== worker || !message || typeof message !== 'object') return
    const payload = message as Record<string, unknown>
    if (payload.type === 'ready' && !run.ready) {
      run.ready = true
      for (const job of pending.values()) send(run, job)
    } else if (payload.type === 'render.result' && typeof payload.id === 'number') {
      const job = pending.get(payload.id)
      // 当前 Worker 的回复可早于发送确认；它能结束任务，但不把请求标成 sent。
      if (job?.state !== 'sending' && !(job?.state === 'sent' && job.sentGeneration === run.generation)) return
      let result: AddonExportConvertResult
      if (payload.code === 'worker-unavailable') {
        result = unavailable()
      } else if (payload.format === 'svg' && typeof payload.svg === 'string' && payload.svg) {
        result = { ok: true, format: 'svg', bytes: new TextEncoder().encode(payload.svg) }
      } else if (payload.format === 'png' && typeof payload.base64 === 'string') {
        const bytes = Buffer.from(payload.base64, 'base64')
        result = bytes.length ? { ok: true, format: 'png', bytes } : unavailable()
      } else if (typeof payload.error === 'string') {
        result = failure('host.markdownExport.mermaidRenderFailed', { reason: mermaidErrorDetail(payload.error) })
      } else {
        result = unavailable()
      }
      finish(payload.id, result)
    }
  }
  function ensureWorker(): void {
    if (worker || disposed || lifetime.aborted || !pending.size) return
    try {
      const port = openWorker()
      const run: ActiveWorker = { port, generation: ++nextGeneration, ready: false, subscriptions: [] }
      worker = run
      run.subscriptions.push(port.onDidReceiveMessage(message => receive(run, message)))
      run.subscriptions.push(port.onDidDispose(() => {
        if (run !== worker) return
        resetWorker(false)
        finishAll(unavailable())
      }))
      port.start()
    } catch {
      finishAll(unavailable())
      resetWorker(true)
    }
  }
  lifetime.addEventListener('abort', close, { once: true })

  return {
    async convert({ target, format, theme }, signal) {
      if (lifetime.aborted || signal.aborted) return cancelled()
      if (disposed || target.kind !== 'code-fence') return unavailable()
      const id = ++nextId
      return new Promise(resolve => {
        const abort = () => {
          finish(id, cancelled())
          if (disposed || lifetime.aborted || !worker || job.state !== 'sent' || job.sentGeneration !== worker.generation) return
          // 只有投递到当前代次的请求可能卡住该 Worker；旧代/等待投递的请求只结束自己。
          resetWorker(true)
          ensureWorker()
        }
        const job: PendingRender = {
          message: { type: 'render', id, source: target.source, format, theme }, signal, abort, resolve, state: 'queued',
        }
        pending.set(id, job)
        signal.addEventListener('abort', abort, { once: true })
        if (worker?.ready) send(worker, job)
        else ensureWorker()
      })
    },
    dispose: close,
  }
}

export function createMermaidExportConverter(openWorker: () => MermaidExportWorkerPort): AddonExportConverterDeclaration {
  return {
    id: 'builtin.mermaid', title: 'Mermaid', kind: 'code-fence',
    languages: ['mermaid', 'mmd'], formats: ['svg', 'png'],
    createSession(signal) {
      signal.throwIfAborted()
      return createSession(openWorker, signal)
    },
  }
}

export function openMermaidExportWorker(extensionUri: vscode.Uri): MermaidExportWorkerPort {
  const root = vscode.Uri.joinPath(extensionUri, 'out', 'webview')
  const panel = vscode.window.createWebviewPanel(
    'onegayi.vsidian.mermaidExportWorker',
    t('host.markdownExport.mermaidTitle'),
    { viewColumn: vscode.ViewColumn.Active, preserveFocus: true },
    { enableScripts: true, retainContextWhenHidden: true, localResourceRoots: [root] },
  )
  const { webview } = panel
  return {
    start() {
      const asset = (name: string) => escapeHtml(webview.asWebviewUri(vscode.Uri.joinPath(root, name)).toString())
      const nonce = randomUUID()
      // Mermaid 用内联样式装配 SVG；PNG 用 data: 传给 Image。脚本及动态块均随包，无外联。
      const csp = `default-src 'none'; script-src 'nonce-${nonce}' ${webview.cspSource}; style-src 'unsafe-inline'; img-src data:;`
      webview.html = '<!DOCTYPE html><html><head><meta charset="utf-8">' +
        '<meta http-equiv="Content-Security-Policy" content="' + escapeHtml(csp) + '">' +
        '</head><body><p role="status">' + escapeHtml(t('host.markdownExport.mermaidRendering')) + '</p>' +
        `<script nonce="${nonce}" src="${asset('katex.min.js')}"></script>` +
        `<script type="module" nonce="${nonce}" src="${asset('mermaid.js')}"></script>` +
        `<script type="module" nonce="${nonce}" src="${asset('mermaidExportWorker.js')}"></script></body></html>`
    },
    postMessage: message => webview.postMessage(message),
    onDidReceiveMessage: listener => webview.onDidReceiveMessage(listener),
    onDidDispose: listener => panel.onDidDispose(listener),
    dispose: () => panel.dispose(),
  }
}
