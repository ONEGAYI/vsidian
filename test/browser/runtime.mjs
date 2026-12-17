import { build as esbuild } from 'esbuild'
import { chromium as playwrightChromium } from 'playwright'
import { appendFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import http from 'node:http'
import path from 'node:path'
import { pdfBuildTargets } from '../../scripts/pdfBuildConfig.mjs'

export function artifactPath(root, ...parts) {
  return path.join(process.env.VSIDIAN_BROWSER_ARTIFACTS || path.join(root, 'out/test/browser'), ...parts)
}

// 每个场景仍有独立页面和上下文；通过本机 HTTP 读取同一份构建产物，
// 省去逐页读盘和经 Playwright 协议搬运整段内联 JS。只开放单一固定路径。
export async function startFixtureScriptServer(file) {
  const data = await readFile(file)
  const route = '/fixture.js'
  const server = http.createServer((req, res) => {
    if (req.method !== 'GET' || req.url !== route) {
      res.writeHead(404).end()
      return
    }
    res.writeHead(200, { 'content-type': 'text/javascript', 'cache-control': 'no-store' }).end(data)
  })
  let closing
  const close = () => closing ??= new Promise((resolve) => {
    server.close(() => resolve())
    server.closeAllConnections()
  })
  try {
    await new Promise((resolve, reject) => {
      server.once('error', reject)
      server.listen(0, '127.0.0.1', () => {
        server.off('error', reject)
        resolve()
      })
    })
  } catch (error) {
    await close()
    throw error
  }
  return { url: `http://127.0.0.1:${server.address().port}${route}`, close }
}

// 只共享同一浏览器同一构建文件的只读传输端点，不共享页面、上下文、DOM 或存储。
// 先登记 Promise，多个页面并发打开也只读一次；浏览器断开时连同监听端口一起释放。
const fixtureSources = new WeakMap()
export async function loadFixtureScript(page, file) {
  const browser = page.context().browser()
  let sources = fixtureSources.get(browser)
  if (!sources) {
    sources = new Map()
    fixtureSources.set(browser, sources)
    browser.once('disconnected', () => {
      fixtureSources.delete(browser)
      for (const source of sources.values()) void source.then(server => server.close(), () => {})
    })
  }
  if (!sources.has(file)) sources.set(file, startFixtureScriptServer(file))
  const { url } = await sources.get(file)
  return page.addScriptTag({ url })
}

function record(phase) {
  if (process.env.VSIDIAN_BROWSER_PHASES) appendFileSync(process.env.VSIDIAN_BROWSER_PHASES, JSON.stringify(phase) + '\n')
}

export function recordBrowserScenario(name, durationMs, status) {
  record({ kind: 'scenario', name, durationMs, status })
}

let requestId = 0
async function requestBuild(options) {
  const id = ++requestId
  return await new Promise((resolve, reject) => {
    const cleanup = () => { process.off('message', receive); process.off('disconnect', disconnected) }
    const disconnected = () => { cleanup(); reject(new Error('构建调度进程已断开')) }
    const receive = message => {
      if (message?.kind !== 'build.result' || message.id !== id) return
      cleanup()
      if (message.error) reject(new Error(message.error))
      else resolve(message.timing)
    }
    process.on('message', receive)
    process.once('disconnect', disconnected)
    process.send({ kind: 'build', id, options }, error => {
      if (error) { cleanup(); reject(error) }
    })
  })
}

// 当前脚本只消费写出的文件，不消费 esbuild BuildResult。
// 含函数的插件配置不能经 IPC 序列化，保留本进程构建并计时。
export async function build(options) {
  const start = performance.now()
  const output = options.outfile ?? options.outdir
  try {
    let timing
    if (process.env.VSIDIAN_BROWSER_BROKER === '1' && process.send && !options.plugins?.length) {
      timing = await requestBuild(options)
    } else {
      await esbuild(options)
      timing = { cacheHit: false, buildMs: performance.now() - start, waitMs: 0 }
    }
    record({ kind: 'build', output, ...timing, durationMs: performance.now() - start, status: 'passed' })
  } catch (error) {
    record({ kind: 'build', output, durationMs: performance.now() - start, status: 'failed' })
    throw error
  }
}

export const chromium = {
  async launch(options) {
    const start = performance.now()
    try {
      const browser = await playwrightChromium.launch(options)
      record({ kind: 'launch', durationMs: performance.now() - start, status: 'passed' })
      return browser
    } catch (error) {
      record({ kind: 'launch', durationMs: performance.now() - start, status: 'failed' })
      throw error
    }
  },
}

/** 与宿主共用构建配置，但只写入本次浏览器报告的产物目录。
 * 四个 PDF 套件经 broker 共用构建，不依赖预编译，也不会覆盖正在加载的 webview。 */
export async function ensurePdfArtifacts(root) {
  const files = {}
  for (const target of pdfBuildTargets(root)) {
    const outfile = artifactPath(root, 'pdfjs', path.basename(target.outfile))
    await build({ ...target, outfile })
    files[path.basename(outfile, '.js') + 'Js'] = await readFile(outfile)
  }
  return files
}
