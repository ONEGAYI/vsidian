// 站点图标抓取契约（链接前置网络图标）：受控本地 HTTP 服务器驱动——
// origin 级抓取/缓存（同站点只抓一次、不暴露笔记路径/query）、SVG 优先与
// PNG/ICO/探测回退、HTML 误标 MIME 与 404 拒收、私网/重定向/凭据拦截、
// 流式头部读取上限、成功 TTL 与失败短时负缓存、开关关闭在途中止。
import http from 'node:http'
import { afterEach, describe, expect, it } from 'vitest'
import { WebLinkMetaService } from '../../src/host/webLinkMetaService'
import { checkWebLinkUrl, type WebLinkUrlCheck } from '../../src/shared/webLink'

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><circle cx="8" cy="8" r="6"/></svg>'
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aC1sAAAAASUVORK5CYII=', 'base64')
const ICO = Buffer.from([0, 0, 1, 0, 1, 0])
const svgUri = `data:image/svg+xml;base64,${Buffer.from(SVG).toString('base64')}`
const pngUri = `data:image/png;base64,${PNG.toString('base64')}`
const icoUri = `data:image/x-icon;base64,${ICO.toString('base64')}`

interface TestServer {
  port: number
  hits: string[]
  headers: http.IncomingHttpHeaders[]
  close(): Promise<void>
}

const servers: TestServer[] = []
afterEach(async () => {
  await Promise.all(servers.splice(0).map((s) => s.close()))
})

async function startServer(handler: (req: http.IncomingMessage, res: http.ServerResponse) => void): Promise<TestServer> {
  const hits: string[] = []
  const headers: http.IncomingHttpHeaders[] = []
  const server = http.createServer((req, res) => {
    hits.push(req.url ?? '')
    headers.push(req.headers)
    handler(req, res)
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const entry: TestServer = {
    port: (server.address() as { port: number }).port,
    hits,
    headers,
    close: () => new Promise<void>((resolve) => {
      server.close(() => resolve())
      server.closeAllConnections()
    }),
  }
  servers.push(entry)
  return entry
}

function permissiveLoopbackCheck(href: string): WebLinkUrlCheck {
  const result = checkWebLinkUrl(href)
  if (result.ok) return result
  try {
    const parsed = new URL(href)
    if ((parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      parsed.username === '' && parsed.password === '' &&
      (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost')) {
      return { ok: true, url: parsed.toString(), host: parsed.hostname }
    }
  } catch {
    // 畸形按原拒绝
  }
  return result
}

function makeService(overrides: ConstructorParameters<typeof WebLinkMetaService>[0] = {}): WebLinkMetaService {
  return new WebLinkMetaService({
    checkUrl: permissiveLoopbackCheck,
    isAddressAllowed: () => true,
    ...overrides,
  })
}

describe('WebLinkMetaService.fetchSiteIcon 发现与安全校验', () => {
  it('按 origin 抓取根页：SVG 候选优先于文档顺序在前的 PNG；不暴露笔记路径/query，请求无 cookie/referer', async () => {
    const server = await startServer((req, res) => {
      if (req.url === '/') {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
        res.end('<html><head><link rel="icon" type="image/png" href="/first.png"><link rel="icon" type="image/svg+xml" href="/site.svg"></head></html>')
      } else if (req.url === '/site.svg') {
        res.writeHead(200, { 'content-type': 'image/svg+xml' }).end(SVG)
      } else if (req.url === '/first.png') {
        res.writeHead(200, { 'content-type': 'image/png' }).end(PNG)
      } else {
        res.writeHead(404).end()
      }
    })
    const service = makeService()
    const origin = `http://127.0.0.1:${server.port}`
    const result = await service.fetchSiteIcon(`${origin}/notes/secret.md?token=abc#heading`)
    expect(result).toEqual({ ok: true, iconSrc: svgUri })
    expect(server.hits).toEqual(['/', '/site.svg'])
    for (const headers of server.headers) {
      expect(headers.cookie).toBeUndefined()
      expect(headers.referer).toBeUndefined()
      expect(headers.authorization).toBeUndefined()
      expect(headers['accept-encoding']).toBe('identity')
    }
    // 同 origin 另一路径命中缓存（零新请求）
    expect(await service.fetchSiteIcon(`${origin}/other?q=2`)).toEqual({ ok: true, iconSrc: svgUri })
    expect(server.hits).toEqual(['/', '/site.svg'])
  })

  it('SVG 候选失败回退 PNG：按 SVG > PNG > ICO/其他 顺序，内容魔数/标签不符（200 HTML 冒充）拒收', async () => {
    const server = await startServer((req, res) => {
      if (req.url === '/') {
        res.writeHead(200, { 'content-type': 'text/html' })
        res.end('<head><link rel="icon" type="image/png" href="/ok.png"><link rel="icon" type="image/svg+xml" href="/bad.svg"><link rel="icon" type="image/x-icon" href="/bad.ico"></head>')
      } else if (req.url === '/bad.svg') {
        res.writeHead(200, { 'content-type': 'image/svg+xml' }).end('<html><body>error</body></html>')
      } else if (req.url === '/bad.ico') {
        res.writeHead(200, { 'content-type': 'image/x-icon' }).end('<html>error</html>')
      } else if (req.url === '/ok.png') {
        res.writeHead(200, { 'content-type': 'image/png' }).end(PNG)
      } else {
        res.writeHead(404).end()
      }
    })
    const result = await makeService().fetchSiteIcon(`http://127.0.0.1:${server.port}/`)
    expect(result).toEqual({ ok: true, iconSrc: pngUri })
    expect(server.hits).toEqual(['/', '/bad.svg', '/ok.png'])
  })

  it('声明的 icon 失败后回退 /favicon.svg 探测与 /favicon.ico 兜底（ICO 头校验）', async () => {
    const server = await startServer((req, res) => {
      if (req.url === '/') {
        res.writeHead(200, { 'content-type': 'text/html' })
        res.end('<head><link rel="icon" href="/missing.svg"></head>')
      } else if (req.url === '/favicon.svg') {
        res.writeHead(404, { 'content-type': 'text/html' }).end('<html>404</html>')
      } else if (req.url === '/favicon.ico') {
        res.writeHead(200, { 'content-type': 'image/x-icon' }).end(ICO)
      } else {
        res.writeHead(404).end()
      }
    })
    const result = await makeService().fetchSiteIcon(`http://127.0.0.1:${server.port}/`)
    expect(result).toEqual({ ok: true, iconSrc: icoUri })
    expect(server.hits).toEqual(['/', '/missing.svg', '/favicon.svg', '/favicon.ico'])
  })

  it('无声明时先探测 /favicon.svg，再 /favicon.ico', async () => {
    const server = await startServer((req, res) => {
      if (req.url === '/') {
        res.writeHead(200, { 'content-type': 'text/html' }).end('<html><head></head><body></body></html>')
      } else if (req.url === '/favicon.svg') {
        res.writeHead(200, { 'content-type': 'image/svg+xml' }).end(SVG)
      } else {
        res.writeHead(404).end()
      }
    })
    expect(await makeService().fetchSiteIcon(`http://127.0.0.1:${server.port}/`)).toEqual({ ok: true, iconSrc: svgUri })
    expect(server.hits).toEqual(['/', '/favicon.svg'])
  })

  it('404 HTML 根页与图标全部失败 → ok:false；失败短时负缓存命中零新请求，过期后重试', async () => {
    const server = await startServer((req, res) => {
      if (req.url === '/') {
        res.writeHead(404, { 'content-type': 'text/html' }).end('<html><head><link rel="icon" href="/nope.svg"></head></html>')
      } else if (req.url === '/fallback.svg' || req.url === '/fallback.ico') {
        res.writeHead(404, { 'content-type': 'text/html' }).end('<html>missing</html>')
      } else {
        res.writeHead(404).end()
      }
    })
    let clock = 1000
    const service = makeService({
      now: () => clock,
      iconLimits: { cacheFailureTtlMs: 100, cacheTtlMs: 5000 },
    })
    const url = `http://127.0.0.1:${server.port}/`
    expect(await service.fetchSiteIcon(url)).toEqual({ ok: false, reason: 'web-unreachable' })
    expect(server.hits).toEqual(['/', '/favicon.svg', '/favicon.ico'])
    expect(await service.fetchSiteIcon(`${url}other?x=1`)).toEqual({ ok: false, reason: 'web-unreachable' })
    expect(server.hits).toHaveLength(3)
    clock += 101
    await service.fetchSiteIcon(url)
    expect(server.hits).toHaveLength(6)
  })

  it('私网字面地址/凭据 URL 宿主拒绝且零请求；重定向到私网被每跳准入拦截；DNS lookup 层拒绝回环域名', async () => {
    const server = await startServer((req, res) => {
      if (req.url === '/') {
        res.writeHead(302, { location: 'http://192.168.13.37/inner' }).end()
        return
      }
      res.writeHead(404).end()
    })
    const strict = new WebLinkMetaService()
    expect(await strict.fetchSiteIcon(`http://127.0.0.1:${server.port}/`))
      .toEqual({ ok: false, reason: 'web-invalid-address' })
    expect(await strict.fetchSiteIcon(`https://user:pw@127.0.0.1:${server.port}/`))
      .toEqual({ ok: false, reason: 'web-invalid-address' })
    expect(server.hits).toEqual([])

    const redirect = await makeService().fetchSiteIcon(`http://127.0.0.1:${server.port}/`)
    expect(redirect.ok).toBe(false)
    // 重定向到私网被文本层拦截（未连接目标）；同源 favicon 兜底探测仍限本公开 origin
    expect(server.hits).toEqual(['/', '/favicon.svg', '/favicon.ico'])

    const lookup = new WebLinkMetaService()
    const viaDomain = await lookup.fetchSiteIcon(`http://localhost:${server.port}/`)
    expect(viaDomain.ok).toBe(false)
    expect(server.hits).toEqual(['/', '/favicon.svg', '/favicon.ico'])
  })

  it('根页 HTML 流式读取在 </head> 后停止，不下载巨型正文（随后仍能取到图标）', async () => {
    let written = 0
    let closeResolve!: () => void
    const closed = new Promise<void>((resolve) => { closeResolve = resolve })
    const server = await startServer((req, res) => {
      if (req.url === '/') {
        res.writeHead(200, { 'content-type': 'text/html' })
        res.write('<html><head><link rel="icon" type="image/svg+xml" href="/i.svg"></head>')
        const chunk = 'x'.repeat(16 * 1024)
        const timer = setInterval(() => {
          if (res.destroyed || res.writableEnded) {
            clearInterval(timer)
            return
          }
          res.write(chunk)
          written += chunk.length
        }, 2)
        req.on('close', () => { clearInterval(timer); closeResolve() })
      } else if (req.url === '/i.svg') {
        res.writeHead(200, { 'content-type': 'image/svg+xml' }).end(SVG)
      } else {
        res.writeHead(404).end()
      }
    })
    const result = await makeService().fetchSiteIcon(`http://127.0.0.1:${server.port}/`)
    expect(result).toEqual({ ok: true, iconSrc: svgUri })
    await closed
    expect(written).toBeLessThan(512 * 1024)
    expect(server.hits).toEqual(['/', '/i.svg'])
  })

  it('根页无 </head> 时在 headMaxBytes 上限停止读取并继续 favicon 探测', async () => {
    const server = await startServer((req, res) => {
      if (req.url === '/') {
        res.writeHead(200, { 'content-type': 'text/html' })
        const chunk = ' '.repeat(8 * 1024)
        let sent = 0
        const timer = setInterval(() => {
          if (res.destroyed || res.writableEnded) {
            clearInterval(timer)
            return
          }
          res.write(chunk)
          sent += chunk.length
          if (sent > 1024 * 1024) {
            clearInterval(timer)
            res.end()
          }
        }, 2)
        req.on('close', () => clearInterval(timer))
      } else if (req.url === '/favicon.ico') {
        res.writeHead(200, { 'content-type': 'image/x-icon' }).end(ICO)
      } else {
        res.writeHead(404).end()
      }
    })
    const result = await makeService({ iconLimits: { headMaxBytes: 32 * 1024 } })
      .fetchSiteIcon(`http://127.0.0.1:${server.port}/`)
    expect(result).toEqual({ ok: true, iconSrc: icoUri })
    expect(server.hits).toEqual(['/', '/favicon.svg', '/favicon.ico'])
  })

  it('cancelSiteIcons / 信号中止在途并清空缓存；关闭在途不写负缓存', async () => {
    let started!: () => void
    const hitRoot = new Promise<void>((resolve) => { started = resolve })
    const server = await startServer((req, res) => {
      if (req.url === '/') {
        res.writeHead(200, { 'content-type': 'text/html' })
        res.write('<html><head>')
        started()
      } else {
        res.writeHead(200, { 'content-type': 'image/x-icon' }).end(ICO)
      }
    })
    const service = makeService()
    const pending = service.fetchSiteIcon(`http://127.0.0.1:${server.port}/`)
    await hitRoot
    await expect.poll(() => service.siteIconStats().activeFetches).toBe(1)
    service.cancelSiteIcons()
    expect(await pending).toMatchObject({ ok: false })
    await expect.poll(() => service.siteIconStats().activeFetches).toBe(0)
    expect(service.siteIconStats().cacheEntries).toBe(0)

    const ac = new AbortController()
    let started2!: () => void
    const abortHit = new Promise<void>((resolve) => { started2 = resolve })
    const server2 = await startServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'text/html' })
      res.write('<html><head>')
      started2()
    })
    const p2 = service.fetchSiteIcon(`http://127.0.0.1:${server2.port}/`, ac.signal)
    await abortHit
    ac.abort()
    await expect(p2).rejects.toMatchObject({ name: 'AbortError' })
    await expect.poll(() => service.siteIconStats().activeFetches).toBe(0)
    expect(service.siteIconStats().cacheEntries).toBe(0)
  })

  it('成功结果按成功 TTL 缓存，过期后重新抓取', async () => {
    const server = await startServer((req, res) => {
      if (req.url === '/') {
        res.writeHead(200, { 'content-type': 'text/html' })
        res.end('<head><link rel="icon" type="image/svg+xml" href="/i.svg"></head>')
      } else {
        res.writeHead(200, { 'content-type': 'image/svg+xml' }).end(SVG)
      }
    })
    let clock = 5000
    const service = makeService({ now: () => clock, iconLimits: { cacheTtlMs: 200 } })
    const url = `http://127.0.0.1:${server.port}/`
    expect(await service.fetchSiteIcon(url)).toEqual({ ok: true, iconSrc: svgUri })
    clock += 150
    expect(await service.fetchSiteIcon(url)).toEqual({ ok: true, iconSrc: svgUri })
    expect(server.hits).toEqual(['/', '/i.svg'])
    clock += 60
    expect(await service.fetchSiteIcon(url)).toEqual({ ok: true, iconSrc: svgUri })
    expect(server.hits).toEqual(['/', '/i.svg', '/', '/i.svg'])
  })

  it('无标准 icon 且 /favicon.* 均 404 时，回退 apple-touch-icon；clearSiteIconFailures 仅清负缓存', async () => {
    let failMode = true
    const server = await startServer((req, res) => {
      if (failMode) {
        res.writeHead(404).end()
        return
      }
      if (req.url === '/') {
        res.writeHead(200, { 'content-type': 'text/html' })
        res.end('<head><link rel="apple-touch-icon" href="/touch.png"></head>')
      } else if (req.url === '/touch.png') {
        res.writeHead(200, { 'content-type': 'image/png' }).end(PNG)
      } else {
        res.writeHead(404).end()
      }
    })
    const service = makeService()
    const url = `http://127.0.0.1:${server.port}/`
    expect(await service.fetchSiteIcon(url)).toMatchObject({ ok: false })
    expect(service.siteIconStats().cacheEntries).toBe(1)
    failMode = false
    // 负缓存命中仍返回失败
    expect(await service.fetchSiteIcon(url)).toMatchObject({ ok: false })
    // 手动刷新清除负缓存后重试成功并优先命中显式声明的 apple-touch-icon（免去 /favicon.ico 盲探）
    service.clearSiteIconFailures()
    expect(await service.fetchSiteIcon(url)).toEqual({ ok: true, iconSrc: pngUri })
    expect(server.hits.slice(-3)).toEqual(['/', '/favicon.svg', '/touch.png'])
    // clearSiteIconFailures 不清除已成功的缓存
    service.clearSiteIconFailures()
    expect(service.siteIconStats().cacheEntries).toBe(1)
  })

  it('PNG 字节以 image/x-icon 下发时按真实魔数归位为 data:image/png（HTML 仍拒收）', async () => {
    const server = await startServer((req, res) => {
      if (req.url === '/') {
        res.writeHead(200, { 'content-type': 'text/html' }).end('<head></head>')
      } else if (req.url === '/favicon.ico') {
        res.writeHead(200, { 'content-type': 'image/x-icon' }).end(PNG)
      } else {
        res.writeHead(404).end()
      }
    })
    const result = await makeService().fetchSiteIcon(`http://127.0.0.1:${server.port}/`)
    expect(result).toEqual({ ok: true, iconSrc: pngUri })
  })

  it('lookupAdapter 兼容 Node all:true 多地址返回：过滤私网后建连成功，全私网拒绝且字面 198.18 零 lookup', async () => {
    const server = await startServer((req, res) => {
      if (req.url === '/') {
        res.writeHead(200, { 'content-type': 'text/html' })
        res.end('<head><link rel="icon" type="image/svg+xml" href="/ok.svg"></head>')
      } else if (req.url === '/ok.svg') {
        res.writeHead(200, { 'content-type': 'image/svg+xml' }).end(SVG)
      } else {
        res.writeHead(404).end()
      }
    })
    let lookupCalls = 0
    // 真实域名走 lookupAdapter（Node 20+ autoSelectFamily 传入 all:true）：
    // 返回被拒私网 + 受控地址混合列表时，仅保留允许地址建连成功。
    const mixed = new WebLinkMetaService({
      isAddressAllowed: (addr) => addr === '127.0.0.1',
      lookupAll: (_hostname, _opts, cb) => {
        lookupCalls++
        cb(null, [
          { address: '192.168.1.10', family: 4 },
          { address: 'fc00::1', family: 6 },
          { address: '127.0.0.1', family: 4 },
        ])
      },
    })
    expect(await mixed.fetchSiteIcon(`http://domain-probe.example:${server.port}/`))
      .toEqual({ ok: true, iconSrc: svgUri })
    expect(lookupCalls).toBeGreaterThanOrEqual(1)

    // 生产默认准入：全私网/ULA 列表被 lookup 层拦截，零连接
    const hitsBefore = server.hits.length
    let blockedLookups = 0
    const strict = new WebLinkMetaService({
      lookupAll: (_hostname, _opts, cb) => {
        blockedLookups++
        cb(null, [
          { address: '192.168.1.10', family: 4 },
          { address: 'fc00::1', family: 6 },
        ])
      },
    })
    expect(await strict.fetchSiteIcon(`http://blocked-domain.example:${server.port}/`))
      .toMatchObject({ ok: false })
    expect(blockedLookups).toBeGreaterThanOrEqual(1)
    expect(server.hits.length).toBe(hitsBefore)

    // 字面 198.18.2.50 在 URL 文本层直接拦截，零 lookup
    const beforeLiteral = blockedLookups
    expect(await strict.fetchSiteIcon(`http://198.18.2.50:${server.port}/`))
      .toEqual({ ok: false, reason: 'web-invalid-address' })
    expect(blockedLookups).toBe(beforeLiteral)
  })

  it('按明暗主题智能拉取与独立缓存：media 双版与 data-base-href -dark 变体均准确命中并支持 404 回退', async () => {
    const darkSvg = '<svg xmlns="http://www.w3.org/2000/svg"><circle fill="#fff"/></svg>'
    const lightSvg = '<svg xmlns="http://www.w3.org/2000/svg"><circle fill="#000"/></svg>'
    const darkUri = `data:image/svg+xml;base64,${Buffer.from(darkSvg).toString('base64')}`
    const lightUri = `data:image/svg+xml;base64,${Buffer.from(lightSvg).toString('base64')}`

    // 1) 标准 media="(prefers-color-scheme: dark|light)"
    const mediaSrv = await startServer((req, res) => {
      if (req.url === '/') {
        res.writeHead(200, { 'content-type': 'text/html' }).end(
          '<head><link rel="icon" type="image/svg+xml" href="/light.svg" media="(prefers-color-scheme: light)"><link rel="icon" type="image/svg+xml" href="/dark.svg" media="(prefers-color-scheme: dark)"></head>',
        )
      } else if (req.url === '/dark.svg') {
        res.writeHead(200, { 'content-type': 'image/svg+xml' }).end(darkSvg)
      } else if (req.url === '/light.svg') {
        res.writeHead(200, { 'content-type': 'image/svg+xml' }).end(lightSvg)
      } else {
        res.writeHead(404).end()
      }
    })
    const service = makeService()
    const mediaOrigin = `http://127.0.0.1:${mediaSrv.port}`
    expect(await service.fetchSiteIcon(mediaOrigin, undefined, 'dark')).toEqual({ ok: true, iconSrc: darkUri })
    expect(await service.fetchSiteIcon(mediaOrigin, undefined, 'light')).toEqual({ ok: true, iconSrc: lightUri })
    // 再次切回 dark 命中独立主题缓存（零新增请求）
    const hitsAfterBoth = mediaSrv.hits.length
    expect(await service.fetchSiteIcon(mediaOrigin, undefined, 'dark')).toEqual({ ok: true, iconSrc: darkUri })
    expect(mediaSrv.hits.length).toBe(hitsAfterBoth)

    // 2) GitHub 式 data-base-href：深色优先 favicon-dark.svg，浅色用 favicon.svg；-dark 404 时平滑回退
    let allowDarkVariant = true
    const baseHrefSrv = await startServer((req, res) => {
      if (req.url === '/') {
        res.writeHead(200, { 'content-type': 'text/html' }).end(
          '<head><link rel="icon" type="image/svg+xml" href="/favicons/favicon.svg" data-base-href="/favicons/favicon"></head>',
        )
      } else if (req.url === '/favicons/favicon-dark.svg' && allowDarkVariant) {
        res.writeHead(200, { 'content-type': 'image/svg+xml' }).end(darkSvg)
      } else if (req.url === '/favicons/favicon.svg') {
        res.writeHead(200, { 'content-type': 'image/svg+xml' }).end(lightSvg)
      } else {
        res.writeHead(404).end()
      }
    })
    const ghOrigin = `http://127.0.0.1:${baseHrefSrv.port}`
    expect(await service.fetchSiteIcon(ghOrigin, undefined, 'dark')).toEqual({ ok: true, iconSrc: darkUri })
    expect(await service.fetchSiteIcon(ghOrigin, undefined, 'light')).toEqual({ ok: true, iconSrc: lightUri })

    // -dark.svg 404 回退到默认 favicon.svg
    allowDarkVariant = false
    const fallbackService = makeService()
    expect(await fallbackService.fetchSiteIcon(ghOrigin, undefined, 'dark')).toEqual({ ok: true, iconSrc: lightUri })
  })
})
