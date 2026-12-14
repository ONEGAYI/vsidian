import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { mermaidBuildTargets } from '../../scripts/mermaidBuildConfig.mjs'
import { artifactPath, build, chromium } from './runtime.mjs'

const root = fileURLToPath(new URL('../../', import.meta.url))
const outDir = artifactPath(root, 'mermaidExport')
for (const target of mermaidBuildTargets(root, { production: true, outDir })) await build(target)
assert.ok((await readFile(path.join(outDir, 'mermaidExportWorker.js'))).byteLength < 16 * 1024,
  'Worker 只打包桥接和序列化，不包含 Mermaid 库')
const hostFixture = path.join(outDir, 'mermaidExportHostFixture.cjs')
await build({
  stdin: { resolveDir: root, contents: [
    'export { createMermaidExportConverter } from "./src/host/markdownExport/mermaidConverter"',
    'export { installHostLocale } from "./src/shared/locales"',
  ].join('\n') },
  outfile: hostFixture, bundle: true, platform: 'node', target: 'node18', format: 'cjs',
  plugins: [{ name: 'fixture-worker-port', setup(builder) {
    // 浏览器测试通过真实 Chromium 页面使用 Worker 端口；不需要 VS Code 面板工厂。
    builder.onResolve({ filter: /^vscode$/ }, () => ({ path: 'vscode', namespace: 'fixture' }))
    builder.onLoad({ filter: /^vscode$/, namespace: 'fixture' }, () => ({ contents: 'export const Uri = {}, window = {}, ViewColumn = {}' }))
  } }],
})
const { createMermaidExportConverter, installHostLocale } = createRequire(import.meta.url)(hostFixture)

const origin = 'https://mermaid-export.test'
const browser = await chromium.launch({ headless: true,
  channel: process.env.VSIDIAN_TEST_BROWSER_CHANNEL || undefined })
try {
  const context = await browser.newContext()
  const page = await context.newPage()
  const external = []
  const loadedChunks = new Set()
  await context.route('**/*', async route => {
    const { origin: host, pathname } = new URL(route.request().url())
    if (host !== origin) {
      external.push(route.request().url())
      await route.abort()
    } else if (['/', '/unavailable', '/hang'].includes(pathname)) {
      const mermaidModule = pathname === '/' ? '/mermaid.js' : pathname === '/hang' ? '/hang.js' : undefined
      const nonce = randomUUID()
      await route.fulfill({
        contentType: 'text/html',
        body: '<!doctype html><meta charset="utf-8">' +
          `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${nonce}' ${origin}; style-src 'unsafe-inline'; img-src data:;">` +
          `<body class="vscode-light"><script nonce="${nonce}" src="/katex.min.js"></script>` +
          (mermaidModule ? `<script type="module" nonce="${nonce}" src="${mermaidModule}"></script>` : '') +
          `<script type="module" nonce="${nonce}" src="/mermaidExportWorker.js"></script></body>`,
      })
    } else if (pathname === '/katex.min.js') {
      await route.fulfill({ path: path.join(root, 'node_modules/katex/dist/katex.min.js'), contentType: 'text/javascript' })
    } else if (pathname === '/hang.js') {
      await route.fulfill({ contentType: 'text/javascript', body:
        'globalThis.mermaid = { initialize() {}, render() { window.renderHung = true; return new Promise(() => {}); } };' })
    } else if (/^\/(?:mermaid(?:ExportWorker)?|mermaid-chunks\/[\w.-]+)\.js$/.test(pathname)) {
      await route.fulfill({ path: path.join(outDir, pathname.slice(1)), contentType: 'text/javascript' })
      if (pathname.startsWith('/mermaid-chunks/')) loadedChunks.add(pathname)
    } else await route.fulfill({ status: 404 })
  })
  await context.addInitScript(() => {
    window.replies = []
    window.acquireVsCodeApi = () => ({ postMessage(message) {
      window.replies.push(message)
      window.receiveWorkerMessage?.(message)
    } })
  })
  await page.goto(origin)
  await page.waitForFunction(() => window.replies.some(message => message.type === 'ready'))
  const source = 'flowchart TD\nA[Alpha] --> B[Beta]'
  const render = async (id, format, theme, code = source) => {
    await page.evaluate(message => window.postMessage(message, '*'), { type: 'render', id, format, theme, source: code })
    await page.waitForFunction(n => window.replies.some(message => message.id === n), id)
    return page.evaluate(n => window.replies.find(message => message.id === n), id)
  }
  const svg = await render(1, 'svg', 'dark')
  assert.equal(svg.format, 'svg', svg.error)
  assert.ok(loadedChunks.size > 0, '带 nonce 的 CSP 允许加载离线 Mermaid 动态模块')
  assert.match(svg.svg, /<svg[^>]*\bxmlns="http:\/\/www\.w3\.org\/2000\/svg"/)
  assert.match(svg.svg, /<svg[^>]*\bwidth="\d+"[^>]*\bheight="\d+"|<svg[^>]*\bheight="\d+"[^>]*\bwidth="\d+"/)
  assert.match(svg.svg, /<text[\s\S]*Alpha/)
  assert.match(svg.svg, /#cccccc/i, '浅色窗口中明确选择深色使用独立暗色回退色板')
  assert.doesNotMatch(svg.svg, /foreignObject/)
  const png = await render(2, 'png', 'light')
  assert.equal(png.format, 'png', png.error)
  assert.equal(Buffer.from(png.base64, 'base64').subarray(1, 4).toString(), 'PNG')
  assert.equal(await page.evaluate(async base64 => {
    const image = new Image()
    image.src = 'data:image/png;base64,' + base64
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = image.width
    canvas.height = image.height
    const context = canvas.getContext('2d')
    context.drawImage(image, 0, 0)
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data
    return pixels.some((value, i) => i % 4 === 3 && value > 0)
  }, png.base64), true, 'PNG 不只是空画布')

  const broken = await render(3, 'svg', 'light', 'not a mermaid diagram')
  assert.equal(typeof broken.error, 'string')
  const media = await render(5, 'svg', 'dark', [
    'flowchart LR',
    '  A@{ img: "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7", w: 32, h: 32 }',
    '  A --> B["fa:fa-car"] --> C["$$\\frac{1}{2}$$"]',
  ].join('\n'))
  assert.equal(media.format, 'svg', media.error)
  assert.match(media.svg, /<image [^>]*href="data:image\/gif;base64,/)
  assert.match(media.svg, /pele-icon[\s\S]*?<path/)
  assert.match(media.svg, /pele-math[\s\S]*?<image [^>]*href="data:image\/png;base64,/)
  assert.doesNotMatch(media.svg, /foreignObject/)
  const large = await render(6, 'svg', 'light', [
    '---', 'config:', '  themeCSS: |', '    .nodeLabel { font-size: 42px }',
    '---', 'flowchart LR', 'A["A long enough label"] --> B',
  ].join('\n'))
  assert.equal(large.format, 'svg', large.error)
  assert.equal(await page.evaluate(xml => {
    const doc = new DOMParser().parseFromString(xml, 'image/svg+xml')
    const graph = document.importNode(doc.documentElement, true)
    document.body.append(graph)
    const label = graph.querySelector('[data-id="A"] .nodeLabel')
    const box = label.getBoundingClientRect()
    const frame = graph.getBoundingClientRect()
    const fits = getComputedStyle(label).fontSize === '42px' && box.width > 0 && box.height > 0 &&
      box.left >= frame.left && box.right <= frame.right && box.top >= frame.top && box.bottom <= frame.bottom
    graph.remove()
    return fits
  }, large.svg), true, '离线 SVG 导出完整包含按图内 CSS 放大的标签')
  await page.evaluate(() => { HTMLCanvasElement.prototype.getContext = () => null })
  const fallback = await render(4, 'png', 'light')
  assert.equal(fallback.format, 'svg', fallback.error)
  assert.match(fallback.svg, /Alpha/)
  assert.doesNotMatch(fallback.svg, /#cccccc/i, '同会话浅色请求不沿用上一张图的暗色配置')

  async function workerPort(route) {
    const workerPage = await context.newPage()
    const messages = new Set()
    const closes = new Set()
    await workerPage.exposeFunction('receiveWorkerMessage', message => { for (const listener of messages) listener(message) })
    workerPage.on('close', () => { for (const listener of closes) listener() })
    return {
      page: workerPage,
      port: {
        start() { void workerPage.goto(origin + route) },
        async postMessage(message) {
          await workerPage.evaluate(data => window.postMessage(data, '*'), message)
          return true
        },
        onDidReceiveMessage(listener) { messages.add(listener); return { dispose: () => messages.delete(listener) } },
        onDidDispose(listener) { closes.add(listener); return { dispose: () => closes.delete(listener) } },
        dispose() { void workerPage.close() },
      },
    }
  }

  const request = { format: 'svg', theme: 'light', target: { kind: 'code-fence', language: 'mermaid', source } }
  installHostLocale('zh-cn')
  const missing = await workerPort('/unavailable')
  const missingSession = await createMermaidExportConverter(() => missing.port).createSession(new AbortController().signal)
  assert.deepEqual(await missingSession.convert(request, AbortSignal.timeout(15_000)),
    { ok: false, reason: 'Mermaid 导出渲染器不可用。' })
  assert.deepEqual(await missing.page.evaluate(() => window.replies.find(reply => reply.type === 'render.result')),
    { type: 'render.result', id: 1, code: 'worker-unavailable' })
  missingSession.dispose()

  const old = await workerPort('/hang')
  const fresh = await workerPort('/')
  const ports = [old.port, fresh.port]
  let opened = 0
  const session = await createMermaidExportConverter(() => ports[opened++]).createSession(new AbortController().signal)
  const stopped = new AbortController()
  const hanging = session.convert(request, stopped.signal)
  await old.page.waitForURL(origin + '/hang')
  await old.page.waitForFunction(() => window.renderHung === true)
  const oldClosed = old.page.waitForEvent('close')
  stopped.abort()
  assert.equal((await hanging).ok, false)
  await oldClosed
  assert.equal(opened, 1, '超时后不提前打开替代 Worker')
  for (let i = 0; i < 2; i++) {
    const result = await session.convert(request, AbortSignal.timeout(15_000))
    assert.equal(result.ok, true, result.reason)
    assert.match(Buffer.from(result.bytes).toString(), /<text[\s\S]*Alpha/)
  }
  assert.equal(opened, 2, '同一替代 Worker 处理连续两张图')
  const tooLarge = { ...request, target: { ...request.target, source: 'A'.repeat(50_001) } }
  const limited = await session.convert(tooLarge, AbortSignal.timeout(15_000))
  assert.equal(limited.ok, false)
  assert.match(limited.reason, /图表源码超过/)
  session.dispose()
  assert.deepEqual(external, [])
  console.log('Mermaid 导出 Worker：离线出图、模块不可用本地化、挂起重建与复用，3 组场景通过')
} finally {
  await browser.close()
}
