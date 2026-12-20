// Phase 1: production controller, real scrolling and raster readback (no canvas or layout mocks).
import assert from 'node:assert/strict'
import path from 'node:path'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { build, artifactPath, chromium, recordBrowserScenario, startFixtureScriptServer } from './runtime.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const bundle = artifactPath(root, 'minimap/minimap.js')
const evidence = process.env.VSIDIAN_MINIMAP_EVIDENCE ?? path.join(root, 'out/test/minimap-verify')
const isolatedTyping = process.env.VSIDIAN_TEST_MINIMAP_TYPING_PERF === '1'
const isolatedScrollbars = process.env.VSIDIAN_TEST_MINIMAP_SCROLLBARS === '1'
const isolatedSlowDense = process.env.VSIDIAN_TEST_MINIMAP_DENSE_SLOW === '1'
await build({ entryPoints: [path.join(root, 'test/browser/minimapFixture.ts')], outfile: bundle,
  bundle: true, format: 'iife', loader: { '.svg': 'file', '.woff2': 'file', '.woff': 'file', '.ttf': 'file' },
  assetNames: 'assets/[name]' })
await build({
  entryPoints: [path.join(root, 'src/webview/mermaidEntry.ts')],
  outdir: path.dirname(bundle), entryNames: 'mermaid', chunkNames: 'mermaid-chunks/[name]-[hash]',
  bundle: true, platform: 'browser', format: 'esm', splitting: true, target: 'chrome118', minify: true,
})
await mkdir(evidence, { recursive: true })

const DOC = [
  '# Field atlas · 潮汐图谱',
  '',
  'A working notebook for the northern shore. The overview helps you keep your place while the notes get longer.',
  '',
  '> [!note]+ First light',
  '> The tideline moved past the chalk marker at dawn.',
  '> Record the next reading after the wind drops.',
  '',
  '## A short baseline',
  '',
  'Start at the old stone steps and trace the low-water line.',
  '',
  'The first three markers are visible ==from the path==.',
  '',
  '## Observation log',
  '',
  '| Station | Elevation | Notes |',
  '| --- | ---: | --- |',
  '| North steps | 2.4 m | Flat slate |',
  '| Shingle shelf | 1.8 m | Wet after dawn |',
  '| Salt grass | 2.1 m | Sheltered transect |',
  '',
  '> Keep each new reading on its own line. The map should show the rhythm of the note, not a second copy of it.',
  '',
  '~~~ts',
  'type Station = { name: string; elevation: number }',
  '',
  'const first: Station = { name: "North steps", elevation: 2.4 }',
  'function reading({ name, elevation }: Station) {',
  '  return { station: name, exposed: elevation > 2 }',
  '}',
  '~~~',
  '',
  '$$',
  'h(t) = h_0 + A \\cos(\\omega t)',
  '$$',
  '',
  '### The next pass',
  '',
  ...Array.from({ length: 176 }, (_, index) => [
    ...(index % 24 === 0 ? ['#### Transect ' + (index / 24 + 1), ''] : []),
    'Station ' + (index + 1) + ': ' + (index % 11 === 0 ? 'tideline ' : '') +
      ['Check the sheltered bend after the wind has dropped.', 'Two ridges run down to the water.',
        'The chalk mark is still visible. Walk back along the lower path before sunset.',
        'At high water, use the footbridge above the reeds.'][index % 4],
    '',
  ]).flat(),
].join('\n')
const lines = DOC.split('\n')
const target = lines.findIndex(line => line.startsWith('Station 21:')) + 1
const totalLines = lines.length

const theme = {
  light: {
    'editor-background': '#faf9f6', 'editor-foreground': '#282c34', 'minimap-background': '#f4f3ef',
    'panel-border': '#dddcd6', 'minimapSlider-background': '#6d737c66', 'minimapSlider-hoverBackground': '#56627492',
    'scrollbarSlider-background': '#75809466', 'scrollbarSlider-hoverBackground': '#63718499',
    'scrollbarSlider-activeBackground': '#536276bb', 'editorCursor-foreground': '#226aa1',
    'editorLineNumber-foreground': '#747e8b', 'focusBorder': '#0873b1', 'charts-orange': '#cb7524',
    'charts-yellow': '#ca962b', 'descriptionForeground': '#69707a', 'textCodeBlock-background': '#f1efec',
    'symbolIcon-keywordForeground': '#7b4f9e', 'symbolIcon-classForeground': '#476f91',
    'symbolIcon-structForeground': '#487e6d', 'symbolIcon-numberForeground': '#8b6091',
    'debugTokenExpression-string': '#437960', 'debugTokenExpression-number': '#8a5c91',
    'editorWidget-background': '#fffefc', 'input-background': '#ffffff', 'input-foreground': '#252932',
  },
  dark: {
    'editor-background': '#1e2127', 'editor-foreground': '#d8dce3', 'minimap-background': '#22262d',
    'panel-border': '#353b46', 'minimapSlider-background': '#bec6d55c', 'minimapSlider-hoverBackground': '#c2ccde9c',
    'scrollbarSlider-background': '#abb7ca62', 'scrollbarSlider-hoverBackground': '#bac8de91',
    'scrollbarSlider-activeBackground': '#c5d1e7bb', 'editorCursor-foreground': '#82bce9',
    'editorLineNumber-foreground': '#788596', 'focusBorder': '#70a8e2', 'charts-orange': '#df983b',
    'charts-yellow': '#e4b65b', 'descriptionForeground': '#9ca7b6', 'textCodeBlock-background': '#272c35',
    'symbolIcon-keywordForeground': '#c79fdd', 'symbolIcon-classForeground': '#92b9d4',
    'symbolIcon-structForeground': '#83b8a6', 'symbolIcon-numberForeground': '#c49dc8',
    'debugTokenExpression-string': '#9cc89e', 'debugTokenExpression-number': '#caa3ce',
    'editorWidget-background': '#2c313a', 'input-background': '#22262f', 'input-foreground': '#d8dce3',
  },
}
const themeCss = (name) => Object.entries(theme[name]).map(([key, value]) => '--vscode-' + key + ':' + value).join(';')
// 先用同一页壳装好主题和样式；样式保持内联，离屏舞台复制后无需重新等待加载。
const fixtureCss = await readFile(bundle.replace(/\.js$/, '.css'), 'utf8')
const fixtureHtml = `<!doctype html><html><head><meta charset="utf-8"><style>${fixtureCss}</style><style>
  body{--vscode-font-family:"Segoe UI",sans-serif;--vscode-editor-font-family:Consolas,monospace;--vscode-editor-font-size:14px}
  .cm-scroller::-webkit-scrollbar,.vsidian-view-reading::-webkit-scrollbar{width:13px;height:12px}
</style></head><body class="vscode-light" style="${themeCss('light')}"><div id="app"></div>
<script>window.__vsidianMermaidUri = new URL('/mermaid.js', location.href).href</script>`
const mapSelector = '.vsidian-minimap'
const canvasSelector = '.vsidian-minimap-canvas'
const liveSelector = '.vsidian-editor-row > .vsidian-view-live .cm-scroller'
const readingSelector = '.vsidian-editor-row > .vsidian-view-reading'
const browser = await chromium.launch({ headless: true, ignoreDefaultArgs: ['--hide-scrollbars'],
  channel: process.env.VSIDIAN_TEST_BROWSER_CHANNEL || undefined })
let fixture
const fixtureUrl = pathname => new URL(pathname, fixture.url).href
const errors = []
let passed = 0
let scenarioStarted = performance.now()
function finishScenario(name, status) {
  // 场景串行执行，耗时包含从前一条结果到本场景结束的装配与等待。
  const now = performance.now()
  const durationMs = now - scenarioStarted
  scenarioStarted = now
  recordBrowserScenario(name, durationMs, status)
  return `${name} (${(durationMs / 1000).toFixed(2)}s)`
}
const pass = name => { passed++; console.log('[PASS] ' + finishScenario(name, 'passed')) }
const within = (actual, expected, epsilon = 1) => assert.ok(Math.abs(actual - expected) <= epsilon, actual + ' ≠ ' + expected + ' ± ' + epsilon)
const settle = page => page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(resolve)))))
const scrollAndSample = (surface, top) => surface.evaluate((el, top) => new Promise(resolve => {
  el.scrollTop = top
  // 滚动入帧后让先入队的采样拿到真实空闲片，再读负缓存计数。
  requestAnimationFrame(() => requestAnimationFrame(() => requestIdleCallback(() => resolve(), { timeout: 150 })))
}), top)
const probe = page => page.evaluate(() => window.minimapFixture.paint())
const mapYFor = (geometry, source, fraction = 0.5) => {
  let y = (source - 1 + fraction) * geometry.rowPitch - geometry.offset
  for (const span of geometry.renderedSpans) {
    if (source < span.fromLine) break
    const lines = span.toLine - span.fromLine + 1
    if (source <= span.toLine) return span.y + span.height * (source - span.fromLine + fraction) / lines
    y += span.height - lines * geometry.rowPitch
  }
  return y
}
const set = (page, patch) => page.evaluate(patch => window.minimapFixture.settings(patch), patch)
const mode = async (page, next) => {
  await page.evaluate(next => window.minimapFixture.mode(next), next)
  await page.locator(next === 'reading' ? readingSelector : liveSelector).waitFor()
  await settle(page)
}
const switchTheme = (page, name) => page.evaluate(({ name, css }) => {
  document.body.classList.remove('vscode-dark', 'vscode-light')
  document.body.classList.add('vscode-' + name)
  document.body.setAttribute('style', css)
}, { name, css: themeCss(name) })

async function capture(page, name) {
  const png = await page.screenshot({ path: path.join(evidence, 'final-' + name + '.png') })
  const b64 = await page.evaluate(async (source) => {
    const bitmap = new Image()
    bitmap.src = 'data:image/png;base64,' + source
    await bitmap.decode()
    const canvas = document.createElement('canvas')
    canvas.width = 1000
    canvas.height = Math.round(canvas.width * bitmap.height / bitmap.width)
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/jpeg', 0.8).split(',')[1]
  }, png.toString('base64'))
  await writeFile(path.join(evidence, 'final-' + name + '-preview.jpg'), Buffer.from(b64, 'base64'))
}

async function captureMapTop(page, map) {
  const { x, y, width } = await map.boundingBox()
  const png = await page.screenshot({ clip: { x, y, width, height: 176 } })
  return png.toString('base64')
}

async function captureZoomComparison(page, shots, zoomRatio) {
  const b64 = await page.evaluate(async ({ shots, zoomRatio }) => {
    const images = await Promise.all(shots.map(async source => {
      const bitmap = new Image()
      bitmap.src = 'data:image/png;base64,' + source
      await bitmap.decode()
      return bitmap
    }))
    const canvas = document.createElement('canvas')
    canvas.width = 1000
    canvas.height = 550
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#191c22'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.fillStyle = '#edf0f4'
    ctx.font = '600 28px "Segoe UI", sans-serif'
    ctx.fillText('预览地图｜等比调宽', 28, 50)
    ctx.fillStyle = '#acb5c3'
    ctx.font = '16px "Segoe UI", sans-serif'
    ctx.fillText('同一篇笔记 · 阅读模式 · 两张实绘原尺寸呈现', 28, 78)
    for (const [i, bitmap] of images.entries()) {
      const x = 28 + i * 482
      ctx.fillStyle = '#262a32'
      ctx.fillRect(x, 104, 462, 418)
      ctx.fillStyle = '#edf0f4'
      ctx.font = '600 18px "Segoe UI", sans-serif'
      ctx.fillText(i === 0 ? '100 px · 1.00×' : '200 px · ' + zoomRatio.toFixed(2) + '×', x + 20, 136)
      const imageX = x + Math.floor((462 - bitmap.width) / 2)
      ctx.drawImage(bitmap, imageX, 150)
      ctx.strokeStyle = '#424955'
      ctx.strokeRect(imageX - 0.5, 149.5, bitmap.width + 1, bitmap.height + 1)
    }
    return canvas.toDataURL('image/jpeg', 0.8).split(',')[1]
  }, { shots, zoomRatio })
  await writeFile(path.join(evidence, 'compare-zoom-100-vs-200.jpg'), Buffer.from(b64, 'base64'))
}

async function measureZoomPaint(page) {
  const { sampleInk } = await probe(page)
  assert.notEqual(sampleInk, 0, 'the minimap must report a real body-ink sample')
  return page.locator(canvasSelector).evaluate((el, ink) => {
    const { width, height } = el
    const pixels = new Uint32Array(el.getContext('2d').getImageData(0, 0, width, Math.min(height, 80)).data.buffer)
    // The first prose line is preceded by a differently colored H1 and a blank row.
    let left = width, right = -1, firstY = -1, lastY = -1
    for (let y = 0; y < pixels.length / width; y++) {
      let found = false
      for (let x = 0; x < width; x++) {
        if (pixels[y * width + x] !== ink) continue
        found = true
        left = Math.min(left, x)
        right = Math.max(right, x)
      }
      if (!found && firstY >= 0) break
      if (found) {
        if (firstY < 0) firstY = y
        lastY = y
      }
    }
    return {
      canvasWidth: el.getBoundingClientRect().width,
      sliderHeight: el.parentElement.querySelector('.vsidian-minimap-slider').getBoundingClientRect().height,
      inkWidth: right - left + 1,
      inkHeight: lastY - firstY + 1,
    }
  }, sampleInk)
}

async function editorPage(doc, viewport = { width: 1320, height: 830 }, deviceScaleFactor = 2, setup) {
  const page = await browser.newPage({ viewport, deviceScaleFactor })
  page.setDefaultTimeout(8500)
  page.on('pageerror', error => errors.push(error.message))
  await page.route(url => url.origin === new URL(fixture.url).origin && url.href !== fixture.url, async route => {
    const resource = new URL(route.request().url()).pathname
    if (resource === '/') {
      await route.fulfill({ contentType: 'text/html', body: `${fixtureHtml}<script src="${fixture.url}"></script></body></html>` })
    } else if (resource === '/picture.svg') {
      await route.fulfill({ contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="64"><rect width="256" height="64" fill="#196dbe"/><path d="M10 50Q40 6 76 33T145 31T237 18" stroke="#9debbb" stroke-width="5" fill="none"/></svg>' })
    } else if (/^\/(?:mermaid\.js|mermaid-chunks\/[\w.-]+\.js|assets\/[\w.-]+\.(?:woff2?|ttf|svg))$/.test(resource)) {
      await route.fulfill({ path: path.join(path.dirname(bundle), resource.slice(1)) })
    } else await route.fulfill({ status: 404 })
  })
  await page.goto(fixtureUrl('/'), { waitUntil: 'domcontentloaded' })
  await setup?.(page)
  await page.evaluate(doc => window.minimapFixture.init(doc), doc)
  return page
}

const GRAPH = [
  '~~~mermaid', 'flowchart LR', '  A[Source] --> B[Layout]', '  A --> C[Overview]', '  B --> D[Editor]', '  C --> D',
  '  style A fill:#287f61,stroke:#56edaa,stroke-width:3px,color:#ffffff',
  '  style D fill:#287f61,stroke:#56edaa,stroke-width:3px,color:#ffffff',
  '~~~',
]
const EQUATION = '$$ y_{\\text{slider}} = \\text{progress} \\cdot (H_{\\text{map}} - H_{\\text{slider}}) $$'
const FRACTION = ['$$', '\\frac{1+x^2}{3} = \\int_0^1 t^2\\,dt', '$$']

async function spanAt(page, line, origin) {
  try {
    const hit = await page.waitForFunction(({ line, origin }) => window.minimapFixture.paint()?.renderedSpans?.find(s =>
      s.fromLine <= line && line <= s.toLine && (!origin || s.origin === origin)), { line, origin })
    return await hit.jsonValue()
  } catch (error) {
    console.log('[span missing]', line, origin, JSON.stringify(await probe(page)))
    throw error
  }
}

async function sampleBands(page, bands, minimumInk = 0) {
  const sample = await page.waitForFunction(({ selector, bands, minimumInk }) => {
    const el = document.querySelector(selector)
    if (!el) return false
    // 源码区间和像素必须取同一帧；字体、主题或后续快照可在两次浏览器调用之间换掉画布。
    const paint = bands.some(({ area }) => 'line' in area) ? window.minimapFixture.paint() : undefined
    const spans = bands.map(({ area }) => 'line' in area
      ? paint?.renderedSpans.find(s => (!area.origin || s.origin === area.origin) && s.fromLine <= area.line && area.line <= s.toLine)
      : area)
    if (spans.some(span => !span)) return false
    const scale = el.width / el.getBoundingClientRect().width
    const ctx = el.getContext('2d')
    const samples = spans.map((span, index) => {
      const { color } = bands[index]
      const top = Math.max(0, Math.ceil(span.y * scale))
      const height = Math.min(el.height - top, Math.floor((span.y + span.height) * scale) - top)
      if (height <= 0) return { span, width: el.width, count: 0, x0: el.width, x1: -1, inkHeight: 0, scanlines: [] }
      const rgba = ctx.getImageData(0, top, el.width, height).data
      let count = 0, x0 = el.width, x1 = -1, y0 = height, y1 = -1
      const scanlines = Array.from({ length: height }, () => 0)
      for (let i = 0; i < rgba.length; i += 4) {
        const r = rgba[i], g = rgba[i + 1], b = rgba[i + 2]
        const matches = color === 'diagram' ? Math.abs(r - 40) < 22 && Math.abs(g - 127) < 22 && Math.abs(b - 97) < 22
          // 毛边与图像缩采样会混入地图底色；只统计相对背景有清楚亮度差的像素。
          : color === 'dark-text' ? r > 90 && g > 90 && b > 90
          : color === 'light-text' ? r < 212 && g < 212 && b < 212
          : color.every((v, k) => Math.abs(v - rgba[i + k]) <= 5)
        if (!matches) continue
        const x = i / 4 % el.width, y = Math.floor(i / 4 / el.width)
        if (x < 5 || x > el.width - 6) continue
        count++; scanlines[y]++; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y)
      }
      return { span, width: el.width, count, x0, x1, inkHeight: count ? y1 - y0 + 1 : 0, scanlines }
    })
    return samples.every(ink => ink.count >= minimumInk) && samples
  }, { selector: canvasSelector, bands, minimumInk })
  try {
    return await sample.jsonValue()
  } finally {
    await sample.dispose()
  }
}

async function sampleBand(page, area, color) {
  const [ink] = await sampleBands(page, [{ area, color }])
  return ink
}

const mountedBand = (line, color) => ({ area: { line, origin: 'mounted' }, color })

function checkFormula(ink) {
  assert.ok(ink.count > 12 && ink.inkHeight >= 3, JSON.stringify(ink))
  within((ink.x0 + ink.x1) / 2, ink.width / 2, Math.max(6, ink.width * 0.09))
  assert.ok(ink.x0 > ink.width * 0.10, 'math ink must be centered, not indented like source')
}

async function verifyModifierKeepsSnapshots() {
  const code = ['~~~text', 'Snapshot specimen', '~~~']
  const rows = ['[Reference](https://example.test)', '', ...code, '',
    ...Array.from({ length: 79 }, () => 'An ordinary note line.'), '']
  const remote = rows.length + 1
  const color = [43, 74, 70]
  const page = await editorPage([...rows, ...code].join('\n'), { width: 1000, height: 590 }, 2, page =>
    page.addStyleTag({ content: '#app { --vsidian-code-card-background: rgb(43, 74, 70); }' }))
  try {
    await page.evaluate(() => window.minimapFixture.focus())
    const bands = [{ line: 3, origin: 'mounted' }, { line: remote, origin: 'preview' }]
    const ink = await sampleBands(page, bands.map(area => ({ area, color })))
    assert.ok(ink.every(sample => sample.count > 60), 'both snapshots paint before Ctrl')
    const read = () => page.locator(canvasSelector).evaluate((el, bands) => {
      const { renderedSpans, previewMounts, mountedCaptures } = window.minimapFixture.paint()
      const ctx = el.getContext('2d')
      const scale = el.width / el.getBoundingClientRect().width
      const pixels = bands.map(({ line, origin }) => {
        const span = renderedSpans.find(s => s.origin === origin && s.fromLine <= line && line <= s.toLine)
        if (!span) return null
        return Array.from(ctx.getImageData(el.width * 0.8, (span.y + span.height / 2) * scale, 1, 1).data)
      })
      return { pixels, previewMounts, mountedCaptures }
    }, bands)
    await settle(page)
    const before = await read()
    await page.keyboard.down('Control')
    await settle(page)
    const held = await read()
    await spanAt(page, remote, 'preview') // 若错误地清空过，先让缓存补齐再测松键。
    const beforeRelease = await read()
    await page.keyboard.up('Control')
    await settle(page)
    const released = await read()
    assert.deepEqual({ held, released }, { held: before, released: beforeRelease },
      'pressing or releasing Ctrl must neither drop painted snapshots nor redo capture work')
  } finally {
    await page.close()
  }
}

const noteParagraphs = count => Array.from({ length: count }, () => ['An ordinary note paragraph.', '']).flat()
const tipInk = [39, 56, 63] // 内置 Tip 的 #53dfdd 以 10% 透明度绘在地图底色 #22262d 上。

async function verifyEditsKeepOtherSnapshots() {
  const near = [43, 74, 70], far = [120, 61, 130], edited = [193, 87, 42], restyled = [123, 148, 44]
  const noteStyle = color => `.callout[data-callout="note"] { background: rgb(${color}) !important; }`
  const rows = ['Ordinary introduction', '', '> [!tip] Near marker', '> Near body.', '', ...noteParagraphs(75)]
  const remote = rows.length + 1
  rows.push('> [!note]- Folded remote marker', '> This body stays hidden.', '', '<style>', noteStyle(far), '</style>')
  const page = await editorPage(rows.join('\n'), { width: 1000, height: 590 }, 2, page => page.addStyleTag({ content: [
    ['tip', near], ['warning', edited],
  ].map(([kind, color]) => `#app .callout[data-callout="${kind}"] { background: rgb(${color}) !important; }`).join('\n') }))
  const sample = (shift, nearColor = near, farColor = far) => sampleBands(page, [
    { area: { line: 3 + shift, origin: 'mounted' }, color: nearColor },
    { area: { line: remote + shift, origin: 'preview' }, color: farColor },
  ], 60)
  const counters = async () => {
    const { mountedCaptures, previewMounts } = await probe(page)
    return { mountedCaptures, previewMounts }
  }
  const typeAndReadFrames = async key => {
    await page.locator(canvasSelector).evaluate((el, colors) => {
      const frames = window.minimapEditFrames = []
      const ctx = el.getContext('2d')
      const swatches = colors.map(([r, g, b]) => (255 << 24 | b << 16 | g << 8 | r) >>> 0)
      function read() {
        const pixels = new Uint32Array(ctx.getImageData(0, 0, el.width, el.height).data.buffer)
        frames.push(swatches.map(swatch => pixels.reduce((n, pixel) => n + (pixel === swatch), 0)))
        if (frames.length < 6) requestAnimationFrame(read)
      }
      document.addEventListener('keydown', () => requestAnimationFrame(read), { capture: true, once: true })
    }, [near, far])
    await key()
    const result = await page.waitForFunction(() => window.minimapEditFrames.length === 6 && window.minimapEditFrames)
    try {
      const frames = await result.jsonValue()
      assert.ok(frames.every(counts => counts.every(count => count > 60)), 'unchanged picture pixels must survive every edit frame: ' + JSON.stringify(frames))
    } finally {
      await result.dispose()
    }
  }
  try {
    await page.evaluate(() => window.minimapFixture.cursor(1))
    await sample(0)
    const before = await counters()
    await typeAndReadFrames(() => page.keyboard.type('z'))
    assert.deepEqual(await counters(), before, 'typing outside both snapshots does not recapture them')
    await typeAndReadFrames(() => page.keyboard.press('Enter'))
    await sample(1)
    assert.deepEqual(await counters(), before, 'inserting a line remaps even folded offscreen snapshots without recapture')
    const spans = (await probe(page)).renderedSpans
    assert.ok(spans.some(s => s.fromLine === 4 && s.toLine === 5) && spans.some(s => s.fromLine === remote + 1 && s.toLine === remote + 2),
      'the painted regions now use current source coordinates')

    await page.evaluate(() => window.minimapFixture.replaceLine(4, '> [!warning] Revised marker'))
    await sample(1, edited)
    assert.deepEqual(await counters(), { ...before, mountedCaptures: before.mountedCaptures + 1 },
      'the edited body block has new ink without rebuilding the unrelated offscreen snapshot')

    await page.evaluate(({ line, css }) => window.minimapFixture.replaceLine(line, css),
      { line: remote + 5, css: noteStyle(restyled) })
    await sample(1, edited, restyled)

    await page.evaluate(() => window.minimapFixture.replaceLine(1, '~~~text'))
    await settle(page)
    const fence = await probe(page)
    assert.ok(!fence.renderedSpans.some(s => s.fromLine === remote + 1 && s.origin === 'preview'),
      'literal Callout syntax inside an unclosed fence must not keep or rebuild an offscreen Callout')
    const visibleInk = await sampleBands(page, [edited, restyled].map(color => ({ area: { y: 0, height: 590 }, color })))
    assert.ok(visibleInk.every(s => s.count === 0), 'the old Callout ink must disappear when its structure changes')
  } finally {
    await page.close()
  }
}

async function verifyDefaultCalloutPaint(shape = 'standalone') {
  const quote = ['> [!tip] Signal atlas', '> ' + 'Check the chalk mark past the low-water line. '.repeat(5)]
  const callout = shape === 'loose' ? ['10. Before the Callout', '', ...quote.map(line => '    ' + line)]
    : shape === 'tight' ? ['- Before the Callout', ...quote.map(line => '  ' + line), '- After the Callout'] : quote
  const rows = ['# Observation notes', '', ...callout, '', ...noteParagraphs(79)]
  const bodyOffset = callout.findIndex(line => line.trimStart() === quote[1])
  const remote = rows.length + 1 + bodyOffset
  const page = await editorPage([...rows, ...callout].join('\n'), { width: 1000, height: 590 }, 2,
    page => switchTheme(page, 'dark'))
  try {
    for (const current of ['live', 'reading']) {
      if (current === 'reading') await mode(page, current)
      const [mounted, preview] = await sampleBands(page, [
        { area: { line: 3 + bodyOffset, origin: 'mounted' }, color: tipInk },
        { area: { line: remote, origin: 'preview' }, color: tipInk },
      ])
      assert.ok(mounted.count > 60 && preview.count > 60,
        `${current} default Callout fills must paint both in and outside the body (mounted: ${mounted.count}, preview: ${preview.count})`)
    }
  } finally {
    await page.close()
  }
}

async function verifyOffscreenCalloutFold() {
  const callout = marker => ['> [!tip]' + marker + ' Signal atlas', '> ' + 'Check the chalk mark. '.repeat(24)]
  const rows = ['# Observation notes', '', ...noteParagraphs(79)]
  const closed = rows.length + 1
  rows.push(...callout('-'), '')
  const open = rows.length + 1
  rows.push(...callout('+'))
  const color = [220, 141, 57]
  const page = await editorPage(rows.join('\n'), { width: 1000, height: 590 }, 2, async page => {
    await switchTheme(page, 'dark')
    await page.addStyleTag({ content: `#app { --callout-content-background: rgb(${color}); }` })
  })
  try {
    const [closedTitle, closedBody, openBody] = await sampleBands(page, [
      { area: { line: closed, origin: 'preview' }, color: tipInk },
      { area: { line: closed, origin: 'preview' }, color },
      { area: { line: open, origin: 'preview' }, color },
    ])
    assert.ok(closedTitle.count > 60 && openBody.count > 60,
      `both Callouts paint, with body pixels in the open one (closed title: ${closedTitle.count}, open body: ${openBody.count})`)
    assert.equal(closedBody.count, 0, 'the offscreen folded Callout does not paint hidden body ink')
  } finally {
    await page.close()
  }
}

async function verifyCachedCalloutFold() {
  const rows = ['# Observation notes', '', ...Array.from({ length: 37 }, () => 'An ordinary note line.'), '']
  const far = rows.length + 1
  rows.push('> [!tip]+ Signal atlas', '> Record the first observation.', '> Record the second observation.', '', ...noteParagraphs(30))
  const page = await editorPage(rows.join('\n'), { width: 1000, height: 590 }, 2, page => switchTheme(page, 'dark'))
  try {
    const open = await spanAt(page, far, 'preview')
    const visible = (await probe(page)).visibleLines
    const live = page.locator(liveSelector)
    const arrow = live.locator('.callout-fold').first()
    // 按缓冲区已挂载的真实箭头走生产事件，不让 Playwright 先把块滚进正文。
    await arrow.evaluate(el => el.click())
    await page.waitForFunction(n => window.minimapFixture.paint()?.visibleLines === n - 2, visible)
    assert.equal(await live.evaluate(el => el.scrollTop), 0)
    const closed = await spanAt(page, far, 'preview')
    assert.ok(closed.naturalHeight < open.naturalHeight, 'cached expanded bitmap must be replaced after folding')
    const ink = await sampleBand(page, { line: far, origin: 'preview' }, tipInk)
    assert.ok(ink.count > 60, 'the folded title still paints in the offscreen map window')
    await arrow.evaluate(el => el.click())
    await page.waitForFunction(n => window.minimapFixture.paint()?.visibleLines === n, visible)
    const reopened = await spanAt(page, far, 'preview')
    within(reopened.naturalHeight, open.naturalHeight)
  } finally {
    await page.close()
  }
}

async function verifyPartialCalloutBackground() {
  const color = [200, 50, 150]
  const page = await editorPage('# Observation notes\n\n> [!tip] Narrow edge\n> Short body', { width: 1000, height: 590 }, 2,
    page => page.addStyleTag({ content: `#app .cm-editor .cm-scroller .vsidian-callout-wrap.callout {
      background-image: linear-gradient(rgb(${color}), rgb(${color}));
      background-size: 8px 100%; background-repeat: no-repeat;
    }` }))
  try {
    const ink = await sampleBand(page, { line: 3, origin: 'mounted' }, color)
    assert.ok(ink.x1 < ink.width / 4, 'a narrow, non-repeating color strip must not be expanded into a full-bleed fill')
  } finally {
    await page.close()
  }
}

async function verifyResponsivePalette(scrolled = false) {
  const callout = ['> [!tip] Signal atlas', '> Take another observation.']
  const rows = ['# Observation notes', '', ...callout, '', ...noteParagraphs(79)]
  const far = rows.length + 1
  const areas = [{ line: 3, origin: 'mounted' }, { line: far, origin: 'preview' }]
  const page = await editorPage([...rows, ...callout].join('\n'), { width: 1000, height: 590 }, 2)
  const read = () => page.locator(canvasSelector).evaluate(el => ({
    shell: getComputedStyle(el.parentElement).backgroundColor,
    raster: Array.from(el.getContext('2d').getImageData(el.width - 4, el.height - 4, 1, 1).data),
  }))
  try {
    await page.evaluate(() => window.minimapFixture.snippet(`#app { --vsidian-minimap-background: rgb(11, 24, 33); }
      #app .callout { background: rgb(25, 120, 85) !important; }
      @media (max-width: 999px) {
        #app { --vsidian-minimap-background: rgb(42, 77, 123); }
        #app .callout { background: rgb(192, 55, 139) !important; }
      }`))
    await page.waitForFunction(selector => {
      const el = document.querySelector(selector)
      return el.getContext('2d').getImageData(el.width - 4, el.height - 4, 1, 1).data.join() === '11,24,33,255'
    }, canvasSelector)
    await sampleBands(page, areas.map(area => ({ area, color: [25, 120, 85] })), 60)
    if (scrolled) {
      await page.locator(liveSelector).evaluate(el => { el.scrollTop = 740 })
      await settle(page)
      const paint = await probe(page)
      assert.ok(paint.renderedSpans.some(span => span.fromLine === 3 && span.origin === 'mounted'),
        'the earlier body snapshot is still visible on the map after scrolling away')
      assert.ok(await page.locator(liveSelector).evaluate(el => el.scrollTop > 600))
    }
    assert.deepEqual(await read(), { shell: 'rgb(11, 24, 33)', raster: [11, 24, 33, 255] })
    await page.setViewportSize({ width: 999, height: 590 }) // 跨媒体查询但仍在同一 32px 宽度档。
    await settle(page)
    assert.deepEqual(await read(), { shell: 'rgb(42, 77, 123)', raster: [42, 77, 123, 255] })
    const paint = await probe(page)
    assert.ok(areas.every(({ line }) => paint.renderedSpans.some(span => span.fromLine === line)),
      'old snapshots remain visible while being replaced')
    await sampleBands(page, areas.map(({ line }) => ({ area: { line }, color: [192, 55, 139] })), 60)
  } finally {
    await page.close()
  }
}

async function verifyReadingRelativeColumnWidth() {
  const measure = async (limit, narrowTitle = false) => {
    const page = await editorPage('# Intro\n\n> [!tip] Signal atlas\n> ' + 'Check the chalk mark past the low-water line. '.repeat(10),
      { width: 1100, height: 590 }, 2, async page => {
        await switchTheme(page, 'dark')
        await page.addStyleTag({ content: `:root { font-size: 16px; --file-line-width: ${limit}; }
          ${narrowTitle ? '#app .vsidian-reading-heading-1 { width: 160px; }' : ''}` })
      })
    try {
      await mode(page, 'reading')
      const blockWidth = await page.locator(readingSelector + ' .callout').first()
        .evaluate(el => el.getBoundingClientRect().width)
      const { columnWidth, height: mapHeight } = await spanAt(page, 3, 'mounted')
      const { inkHeight, scanlines } = await sampleBand(page, { line: 3, origin: 'mounted' }, tipInk)
      return { blockWidth, columnWidth, mapHeight, inkHeight, firstInk: scanlines.findIndex(Boolean) }
    } finally {
      await page.close()
    }
  }
  const px = await measure('640px')
  const rem = await measure('40rem')
  within(px.blockWidth, 640)
  within(rem.blockWidth, 640)
  assert.ok(px.inkHeight > 5, 'the px reference paints a real Callout fill')
  assert.deepEqual(rem, px, 'equivalent layout widths must yield the same rendered Callout scale')
  assert.deepEqual(await measure('640px', true), px, 'a narrow title must not set the width of other Callout snapshots')
}

async function verifySnapshotAfterDocumentShrink() {
  const before = ['Old lead', '', 'Old body', '', '', 'Literal `<!-- old hint -->`'].join('\n')
  const after = ['New lead', '', '~~~js', 'const fresh = true', '~~~'].join('\n')
  const errorStart = errors.length
  const page = await editorPage(before, { width: 980, height: 580 }, 2,
    page => set(page, { 'editor.minimapLive': false }))
  try {
    const codeColor = [51, 68, 101]
    await page.addStyleTag({ content: `#app { --vsidian-code-card-background: rgb(${codeColor}); }` })
    await page.evaluate(text => {
      // 先规划旧窗口，同一任务中替换全文，再执行它的第一个空闲回调。
      const requestIdle = window.requestIdleCallback
      window.requestIdleCallback = (callback, options) => requestIdle.call(window, () => {
        window.requestIdleCallback = requestIdle
        window.minimapFixture.init(text)
        callback({ didTimeout: false, timeRemaining: () => 8 })
      }, options)
      window.minimapFixture.settings({ 'editor.minimapLive': true })
    }, after)
    await page.waitForFunction(() => {
      const paint = window.minimapFixture.paint()
      return paint?.lastSourceLine === 5 && paint.inkPixels > 0
    })
    assert.deepEqual(errors.slice(errorStart), [], '旧窗口不得读取新文档的第 6 行')
    const ink = await sampleBand(page, { line: 4, origin: 'mounted' }, codeColor)
    assert.ok(ink.count > 80, '新文档的代码块应在地图上实际绘制')
  } finally {
    await page.close()
  }
}

async function verifyClickDuringDocumentShrink() {
  const body = count => Array.from({ length: count }, (_, i) => 'An ordinary note line ' + (i + 1))
  const before = [...body(60), '', '> [!tip] Old marker', '> An old Callout.', '', ...body(100)].join('\n')
  const errorStart = errors.length
  const page = await editorPage(before, { width: 1000, height: 590 }, 2)
  try {
    const canvas = page.locator(canvasSelector)
    const span = await spanAt(page, 62, 'preview')
    const box = await canvas.boundingBox()
    await page.evaluate(text => document.addEventListener('pointerdown', () => window.minimapFixture.init(text),
      { capture: true, once: true }), body(40).join('\n'))
    await page.mouse.click(box.x + box.width / 2, box.y + span.y + span.height / 2)
    await settle(page)
    assert.deepEqual(errors.slice(errorStart), [], 'clicking the old bitmap during replacement must not read old line 62')
    const paint = await probe(page)
    assert.equal(paint.lastSourceLine, 40)
    await page.mouse.click(box.x + box.width / 2, box.y + mapYFor(paint, 36))
    await page.waitForFunction(selector => document.querySelector(selector).scrollTop > 0, liveSelector)
  } finally {
    await page.close()
  }
}

async function verifyClickDuringFold() {
  const body = count => Array.from({ length: count }, (_, i) => 'An ordinary note line ' + (i + 1))
  const page = await editorPage(['# Top', '', ...body(80), '', '# Next', '', ...body(120)].join('\n'),
    { width: 1000, height: 590 }, 2)
  try {
    await page.evaluate(() => window.minimapFixture.cursor(1))
    await settle(page)
    const before = await probe(page)
    const box = await page.locator(canvasSelector).boundingBox()
    await page.evaluate(() => document.addEventListener('pointerdown', () => window.minimapFixture.foldTitle(),
      { capture: true, once: true }))
    await page.mouse.click(box.x + box.width / 2, box.y + mapYFor(before, 45))
    await page.waitForFunction(n => window.minimapFixture.paint()?.visibleLines < n - 70, before.visibleLines)
    await settle(page)
    assert.equal(await page.locator(liveSelector).evaluate(el => el.scrollTop), 0,
      'the old click must not jump to a different source line after the fold')
  } finally {
    await page.close()
  }
}

async function verifyScrollSteps(page, scroll, next, overviewEnabled) {
  await scroll.evaluate(el => { el.scrollTop = 0 })
  if (next === 'live') await page.evaluate(() => window.minimapFixture.cursor(1))
  else await scroll.focus()
  await settle(page)
  const focus = await page.evaluate(() => document.activeElement.id || document.activeElement.className)
  const selection = await page.evaluate(() => window.minimapFixture.selection())
  const up = page.locator('.vsidian-minimap-scroll-step[data-direction="up"]')
  const down = page.locator('.vsidian-minimap-scroll-step[data-direction="down"]')
  assert.equal(await up.getAttribute('aria-disabled'), 'true', 'up arrow is inactive at the document start')
  assert.equal(await down.getAttribute('aria-disabled'), 'false')
  for (let i = 0; i < 3; i++) await down.click()
  await settle(page)
  const stepped = await scroll.evaluate(el => el.scrollTop)
  assert.ok(stepped > 20 && stepped < 150, 'down arrows step the body rather than paging')
  await up.click()
  assert.ok(await scroll.evaluate(el => el.scrollTop) < stepped, 'up arrow scrolls upward')
  assert.equal(await page.evaluate(() => document.activeElement.id || document.activeElement.className), focus,
    'pointer arrow clicks keep text focus')
  assert.deepEqual(await page.evaluate(() => window.minimapFixture.selection()), selection)
  assert.equal(await page.locator(canvasSelector).isVisible(), overviewEnabled)
  const thumb = page.locator('.vsidian-minimap-scrollbar-thumb')
  assert.equal(await thumb.evaluate(el => getComputedStyle(el).borderTopLeftRadius), '999px')
  const image = await thumb.screenshot()
  const rounded = await page.evaluate(async source => {
    const img = new Image(); img.src = 'data:image/png;base64,' + source; await img.decode()
    const canvas = document.createElement('canvas'); canvas.width = img.width; canvas.height = img.height
    const ctx = canvas.getContext('2d'); ctx.drawImage(img, 0, 0)
    const rgb = (x, y) => [...ctx.getImageData(x, y, 1, 1).data].slice(0, 3)
    return { corner: rgb(0, 0), center: rgb(Math.floor(img.width / 2), 1),
      bottomCorner: rgb(0, img.height - 1), bottomCenter: rgb(Math.floor(img.width / 2), img.height - 2) }
  }, image.toString('base64'))
  assert.notDeepEqual(rounded.corner, rounded.center, 'top rounded cap actually paints')
  assert.notDeepEqual(rounded.bottomCorner, rounded.bottomCenter, 'bottom rounded cap actually paints')
  const beforeWheel = await scroll.evaluate(el => el.scrollTop)
  const rail = await page.locator('.vsidian-minimap-scrollbar').boundingBox()
  await page.mouse.move(rail.x + rail.width / 2, rail.y + rail.height / 2)
  await page.mouse.wheel(0, 150)
  await page.waitForFunction(({ selector, before }) => document.querySelector(selector).scrollTop > before,
    { selector: next === 'live' ? liveSelector : readingSelector, before: beforeWheel })
  const beforeDrag = await scroll.evaluate(el => el.scrollTop)
  const grip = await thumb.boundingBox()
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2)
  await page.mouse.down()
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2 + 35, { steps: 4 })
  await page.mouse.up()
  assert.ok(await scroll.evaluate(el => el.scrollTop) > beforeDrag, 'thumb drag works with map open or closed')
  await down.focus()
  const beforeKeyboard = await scroll.evaluate(el => el.scrollTop)
  await page.keyboard.press('Enter')
  await settle(page)
  assert.ok(await scroll.evaluate(el => el.scrollTop) > beforeKeyboard, 'focused arrow supports keyboard activation')
  const beforeSpace = await scroll.evaluate(el => el.scrollTop)
  await page.keyboard.press('Space')
  await settle(page)
  assert.ok(await scroll.evaluate(el => el.scrollTop) > beforeSpace, 'arrow supports Space activation')
  await page.keyboard.press('End')
  await settle(page)
  assert.equal(await down.getAttribute('aria-disabled'), 'true', 'down arrow is inactive at the document end')
  await down.click({ force: true })
  assert.ok(await scroll.evaluate(el => el.scrollHeight - el.clientHeight - el.scrollTop) <= 2)
  await page.screenshot({ path: path.join(evidence, 'controls-' + next + '-' + overviewEnabled + '.png') })
  await page.keyboard.press('Home')
  await settle(page)
  assert.equal(await scroll.evaluate(el => el.scrollTop), 0)
}

// VS Code 1.150.0 pre/index.html (_defaultStyles, @layer vscode-default) sets
// inherited scrollbar-color on html. Non-auto standard colors override WebKit
// scrollbar pseudo-elements in Chromium; the older fixture only supplied width.
async function verifyNativeScrollbars() {
  for (const profile of ['webkit', 'standard']) {
    const page = await editorPage(DOC, { width: 980, height: 580 }, 1)
    try {
      await switchTheme(page, 'dark')
      await page.addStyleTag({ content: `@layer vscode-default {
        html { scrollbar-color: ${profile === 'standard' ? '#abb7ca #1e2127' : 'auto'}; }
        ::-webkit-scrollbar { width: 10px; height: 10px; }
        ::-webkit-scrollbar-thumb { background: #abb7ca; }
      }` })
      for (const next of ['live', 'reading']) {
        await mode(page, next)
        const key = next === 'live' ? 'editor.minimapLive' : 'editor.minimapReading'
        const scroll = page.locator(next === 'live' ? liveSelector : readingSelector)
        const nativeBar = () => scroll.evaluate(el => el.offsetWidth - el.clientWidth)
        await set(page, { [key]: false })
        await settle(page)
        const normal = await nativeBar()
        // Read actual screenshot pixels in the native gutter, independently of layout.
        const nativePixels = async () => {
          const box = await scroll.boundingBox()
          const png = await page.screenshot({ clip: { x: box.x + box.width - 13,
            y: box.y + 20, width: 13, height: 80 } })
          return page.evaluate(async source => {
            const img = new Image()
            img.src = 'data:image/png;base64,' + source
            await img.decode()
            const canvas = document.createElement('canvas')
            canvas.width = img.width; canvas.height = img.height
            const ctx = canvas.getContext('2d')
            ctx.drawImage(img, 0, 0)
            const { data } = ctx.getImageData(0, 0, canvas.width, canvas.height)
            let count = 0
            for (let i = 0; i < data.length; i += 4) {
              if (data[i] === 171 && data[i + 1] === 183 && data[i + 2] === 202) count++
            }
            return count
          }, png.toString('base64'))
        }
        assert.equal(await nativePixels(), 0, 'native thumb stays hidden with the map closed')
        assert.equal(normal, 0, profile + ' native scrollbar stays hidden with the map closed in ' + next)
        const rail = page.locator('.vsidian-minimap-scrollbar')
        await page.evaluate(() => document.activeElement?.blur())
        await page.mouse.move(4, 2)
        await page.waitForFunction(() => getComputedStyle(document.querySelector('.vsidian-minimap-scrollbar')).opacity === '0', undefined, { timeout: 2000 })
        assert.equal((await probe(page)).scrollbarPainted, false, '移出正文不画竖条')
        await page.mouse.move(120, 125)
        await page.waitForFunction(() => getComputedStyle(document.querySelector('.vsidian-minimap-scrollbar')).opacity === '1')
        assert.ok(await rail.isVisible() && (await probe(page)).scrollbarPainted, '关闭地图仍可移入正文唤起滚条')
        await set(page, { [key]: true })
        await settle(page)
        const dom = await scroll.evaluate(el => ({
          path: el.parentElement.className + ' > ' + el.className,
          scrollbarColor: getComputedStyle(el).scrollbarColor,
          gutter: el.offsetWidth - el.clientWidth,
          overflowY: getComputedStyle(el).overflowY,
          mapRail: document.querySelector('.vsidian-minimap-scrollbar').getBoundingClientRect().toJSON(),
          mapThumb: document.querySelector('.vsidian-minimap-scrollbar-thumb').getBoundingClientRect().toJSON(),
        }))
        await writeFile(path.join(evidence, 'native-' + profile + '-' + next + '.json'), JSON.stringify(dom, null, 2))
        await page.screenshot({ path: path.join(evidence, 'native-' + profile + '-' + next + '.png') })
        assert.equal(await nativeBar(), 0, profile + ' host: only the main vertical scrollbar hides in ' + next)
        assert.equal(await nativePixels(), 0, 'native thumb and arrow pixels disappear')
        assert.ok((await probe(page)).sliderPainted, 'map viewport marker still paints')
        await verifyScrollSteps(page, scroll, next, true)

        // Ordinary nested controls (including nested CM / Reading selectors) retain
        // both scrollbars. They deliberately sit below the main scrollport.
        const nested = await scroll.evaluateHandle(el => {
          const wrapper = document.createElement('div')
          wrapper.className = 'vsidian-view-live'
          wrapper.style.cssText = 'display:block!important;position:absolute;left:20px;top:90px;width:140px;height:80px;z-index:10'
          wrapper.innerHTML = '<div class="cm-editor"><div class="cm-scroller vsidian-view-reading" style="display:block!important;width:140px;height:80px;padding:0;overflow:auto;border:0"><div style="width:300px;height:300px">Nested scroll control</div></div></div>'
          el.append(wrapper)
          return wrapper
        })
        const nestedBars = () => nested.evaluate(el => {
          const control = el.querySelector('.cm-scroller')
          return { x: control.offsetHeight - control.clientHeight, y: control.offsetWidth - control.clientWidth }
        })
        let bars = await nestedBars()
        assert.ok(bars.x > 0 && bars.y > 0, 'map must not hide nested scrollbars: ' + JSON.stringify(bars))
        await set(page, { [key]: false })
        bars = await nestedBars()
        assert.ok(bars.x > 0 && bars.y > 0, 'nested scrollbars remain when map closes')
        await set(page, { [key]: true })
        await nested.evaluate(el => el.remove())
        if (next === 'live') {
          const wide = await page.addStyleTag({ content: '#app .vsidian-editor-row > .vsidian-view-live > .cm-editor > .cm-scroller > .cm-content { min-width:1400px; }' })
          assert.equal(await scroll.evaluate(el => el.offsetHeight - el.clientHeight), 12,
            'native horizontal scrollbar keeps its height under standard host colors')
          assert.ok(await scroll.evaluate(el => { el.scrollLeft = 60; return el.scrollLeft >= 59 }))
          await wide.evaluate(el => el.remove())
          await page.evaluate(() => window.minimapFixture.cursor(1))
        } else await scroll.focus()
        const focus = await page.evaluate(() => document.activeElement.id || document.activeElement.className)
        const selection = await page.evaluate(() => window.minimapFixture.selection())
        const box = await page.locator(canvasSelector).boundingBox()
        await page.mouse.move(box.x + 20, box.y + box.height / 2)
        await page.mouse.wheel(0, 180)
        await page.waitForFunction(selector => document.querySelector(selector).scrollTop > 100,
          next === 'live' ? liveSelector : readingSelector)
        const beforeDrag = await scroll.evaluate(el => el.scrollTop)
        const thumb = await page.locator('.vsidian-minimap-scrollbar-thumb').boundingBox()
        await page.mouse.move(thumb.x + thumb.width / 2, thumb.y + thumb.height / 2)
        await page.mouse.down()
        await page.mouse.move(thumb.x + thumb.width / 2, thumb.y + thumb.height / 2 + 60, { steps: 5 })
        await page.mouse.up()
        assert.ok(await scroll.evaluate(el => el.scrollTop) > beforeDrag, 'map rail drag scrolls real body')
        assert.deepEqual(await page.evaluate(() => window.minimapFixture.selection()), selection, 'map scrolling keeps text selection')
        assert.equal(await page.evaluate(() => document.activeElement.id || document.activeElement.className), focus,
          'map wheel and drag keep body focus')
        const bodyBox = await scroll.boundingBox()
        await page.mouse.move(bodyBox.x + bodyBox.width / 2, bodyBox.y + bodyBox.height / 2)
        for (let i = 0; i < 4; i++) { await page.mouse.wheel(0, 100000); await settle(page) }
        assert.ok(await scroll.evaluate(el => el.scrollHeight - el.clientHeight - el.scrollTop) <= 2,
          'body wheel still reaches the document end')
        await page.setViewportSize({ width: 350, height: 580 })
        await page.locator(canvasSelector).waitFor({ state: 'hidden' })
        assert.equal(await nativeBar(), normal, 'narrow viewport keeps the native scrollbar hidden')
        await page.setViewportSize({ width: 980, height: 580 })
        await page.locator(mapSelector).waitFor()
        assert.equal(await nativeBar(), 0, 'restoring width hides the native vertical scrollbar again')
        await set(page, { [key]: false })
        await settle(page)
        assert.equal(await nativeBar(), normal, 'native scrollbar stays hidden on close')
        await verifyScrollSteps(page, scroll, next, false)
        const closedPaint = await probe(page)
        assert.equal(closedPaint.visible, false)
        assert.equal(closedPaint.scrollbarPainted, true, 'host paint seam sees the persistent scrollbar')
        assert.equal(closedPaint.nativeVerticalGutter, 0)
        assert.equal(await page.locator('[data-vsidian-minimap-stage]').count(), 0,
          'closed map keeps scrollbar without mounting offscreen content')
      }
      // Separate switches still govern the active mode when inherited colors exist.
      for (const disabled of ['live', 'reading']) {
        await set(page, { 'editor.minimapLive': disabled !== 'live', 'editor.minimapReading': disabled !== 'reading' })
        for (const next of ['live', 'reading', 'live']) {
          await mode(page, next)
          const bar = await page.locator(next === 'live' ? liveSelector : readingSelector)
            .evaluate(el => el.offsetWidth - el.clientWidth)
          assert.equal(bar, 0, 'mode switching never restores native vertical scrollbar')
          assert.equal(await page.locator(canvasSelector).isVisible(), next !== disabled, 'mode switch uses its own map preference')
        }
      }
      await page.evaluate(() => window.minimapFixture.init('Short note'))
      for (const next of ['live', 'reading']) {
        await mode(page, next)
        for (const enabled of [true, false]) {
          await set(page, { 'editor.minimapLive': enabled, 'editor.minimapReading': enabled })
          await settle(page)
          const scroll = page.locator(next === 'live' ? liveSelector : readingSelector)
          assert.equal(await scroll.evaluate(el => el.offsetWidth - el.clientWidth), 0)
          const geometry = await page.locator('.vsidian-minimap-scrollbar').evaluate(el => ({
            height: el.clientHeight, thumb: el.firstElementChild.getBoundingClientRect().height,
          }))
          within(geometry.height, geometry.thumb)
          for (const direction of ['up', 'down']) {
            const button = page.locator('.vsidian-minimap-scroll-step[data-direction="' + direction + '"]')
            assert.equal(await button.getAttribute('aria-disabled'), 'true', 'non-scrolling short note disables both arrows')
            await button.click({ force: true })
          }
          assert.equal(await scroll.evaluate(el => el.scrollTop), 0)
        }
      }
      pass(profile + ' 宿主滚条：双模式开关/切换、窄窗恢复、像素、横条/嵌套、滚轮/拖动、文末/焦点')
    } finally { await page.close() }
  }
}

// Inspect compositor pixels: distinct author colors can still map to the same
// system color when Chromium paints a forced-colors page.
async function verifyForcedColorScrollbars() {
  for (const scheme of ['light', 'dark']) {
    const page = await editorPage(DOC, { width: 980, height: 580 }, 1)
    try {
      await switchTheme(page, scheme)
      await page.emulateMedia({ forcedColors: 'active', colorScheme: scheme })
      const palette = await page.evaluate(scheme => {
        if (!matchMedia('(forced-colors: active)').matches ||
            !matchMedia('(prefers-color-scheme: ' + scheme + ')').matches) return null
        const chip = document.createElement('span')
        document.body.append(chip)
        const ctx = document.createElement('canvas').getContext('2d')
        chip.style.backgroundColor = 'Canvas'
        const background = getComputedStyle(chip).backgroundColor
        const colors = Object.fromEntries(['Canvas', 'CanvasText', 'Highlight', 'GrayText'].map(name => {
          chip.style.backgroundColor = name
          ctx.fillStyle = background
          ctx.fillRect(0, 0, 1, 1)
          ctx.fillStyle = getComputedStyle(chip).backgroundColor
          ctx.fillRect(0, 0, 1, 1)
          return [name, [...ctx.getImageData(0, 0, 1, 1).data].slice(0, 3)]
        }))
        chip.remove()
        return colors
      }, scheme)
      assert.ok(palette, scheme + ': forced-colors emulation is active')
      const brightness = palette.Canvas.reduce((sum, channel) => sum + channel, 0)
      assert.equal(brightness > 3 * 127, scheme === 'light', 'the emulated palette uses the requested Canvas')
      const rail = page.locator('.vsidian-minimap-scrollbar')
      const thumb = rail.locator('.vsidian-minimap-scrollbar-thumb')
      const up = page.locator('.vsidian-minimap-scroll-step[data-direction="up"]')
      const down = page.locator('.vsidian-minimap-scroll-step[data-direction="down"]')

      async function paint(file) {
        const [track, handle, top, bottom] = await Promise.all([rail, thumb, up, down].map(el => el.boundingBox()))
        const clip = { x: track.x, y: top.y, width: track.width, height: bottom.y + bottom.height - top.y }
        const png = await page.screenshot({ clip, path: file && path.join(evidence, file + '.png') })
        const xy = (box, atEdge = false) => [
          Math.floor(box.x - clip.x + (atEdge ? 0 : box.width / 2)),
          Math.floor(box.y - clip.y + box.height / 2),
        ]
        return page.evaluate(async ({ source, points }) => {
          const img = new Image()
          img.src = 'data:image/png;base64,' + source
          await img.decode()
          const canvas = document.createElement('canvas')
          canvas.width = img.width
          canvas.height = img.height
          const ctx = canvas.getContext('2d')
          ctx.drawImage(img, 0, 0)
          return Object.fromEntries(Object.entries(points).map(([key, [x, y]]) =>
            [key, [...ctx.getImageData(x, y, 1, 1).data].slice(0, 3)]))
        }, { source: png.toString('base64'), points: {
          track: xy(track, true), thumb: xy(handle), up: xy(top), down: xy(bottom), upRim: xy(top, true),
        } })
      }

      for (const next of ['live', 'reading']) {
        await mode(page, next)
        const scroll = page.locator(next === 'live' ? liveSelector : readingSelector)
        for (const enabled of [false, true]) {
          const label = 'forced-' + scheme + '-' + next + '-' + (enabled ? 'open' : 'closed')
          await set(page, { 'editor.minimapLive': enabled, 'editor.minimapReading': enabled })
          await scroll.evaluate(el => { el.scrollTop = 0; document.activeElement?.blur() })
          await page.mouse.move(100, 100)
          await settle(page)
          assert.equal(await page.locator(canvasSelector).isVisible(), enabled, label)
          const native = await scroll.evaluate(el => ({
            gutter: el.offsetWidth - el.clientWidth, scrollable: el.scrollHeight > el.clientHeight,
          }))
          assert.deepEqual(native, { gutter: 0, scrollable: true }, label + ': native vertical gutter')
          await page.waitForFunction(() => getComputedStyle(document.querySelector('.vsidian-minimap-scrollbar')).opacity === '1')
          const start = await paint(label)
          await writeFile(path.join(evidence, label + '.json'), JSON.stringify({ palette, native, start }, null, 2))
          assert.notDeepEqual(start.thumb, start.track, label + ': thumb must paint against the rail')
          assert.deepEqual(start.track, palette.Canvas, label + ': track uses Canvas')
          assert.deepEqual(start.thumb, palette.CanvasText, label + ': thumb uses CanvasText')
          assert.equal(await up.getAttribute('aria-disabled'), 'true', label + ': up disabled at start')
          assert.deepEqual(start.up, palette.GrayText, label + ': disabled up glyph paints')
          assert.deepEqual(start.down, palette.CanvasText, label + ': down glyph paints')
          await thumb.hover()
          assert.deepEqual((await paint()).thumb, palette.Highlight, label + ': the hovered thumb paints')
          await up.click({ force: true })
          assert.equal(await scroll.evaluate(el => el.scrollTop), 0, label + ': disabled up arrow does not move')
          await down.click()
          assert.ok(await scroll.evaluate(el => el.scrollTop) > 0, label + ': down arrow scrolls')
          await page.mouse.move(100, 100)
          await down.focus()
          await page.keyboard.press('Shift+Tab')
          assert.equal(await up.evaluate(el => el.matches(':focus-visible')), true, label + ': arrow keyboard focus')
          assert.deepEqual((await paint(label + '-arrow-focus')).upRim, palette.Highlight, label + ': arrow focus paints')
          await page.keyboard.press('Shift+Tab')
          assert.equal(await rail.evaluate(el => el.matches(':focus-visible')), true, label + ': rail keyboard focus')
          assert.deepEqual((await paint(label + '-rail-focus')).track, palette.Highlight, label + ': rail focus paints')
          await page.keyboard.press('End')
          await settle(page)
          assert.equal(await down.getAttribute('aria-disabled'), 'true', label + ': down disabled at end')
          const end = await paint()
          assert.deepEqual(end.down, palette.GrayText, label + ': disabled down glyph paints')
          assert.deepEqual(end.up, palette.CanvasText, label + ': enabled up glyph paints')
        }
      }

      await page.evaluate(() => window.minimapFixture.init('Short note'))
      for (const next of ['live', 'reading']) {
        await mode(page, next)
        for (const enabled of [false, true]) {
          await set(page, { 'editor.minimapLive': enabled, 'editor.minimapReading': enabled })
          await settle(page)
          assert.equal(await rail.getAttribute('aria-disabled'), 'true', 'short note disables the rail')
          const disabled = await paint()
          assert.deepEqual([disabled.thumb, disabled.up, disabled.down], Array(3).fill(palette.GrayText),
            scheme + ' ' + next + ': disabled controls paint with GrayText')
        }
      }
      pass('强制颜色 ' + scheme + '：双模式开关地图时，滚条、箭头、焦点和禁用态实绘')
    } finally { await page.close() }
  }
}

async function verifySplitMinimapModes() {
  const prefix = Array.from({ length: 72 }, (_, i) => 'Survey entry ' + i + '\n').join('\n')
  const codeLine = prefix.split('\n').length + 1
  const text = prefix + '\n~~~js\nconst overview = "offscreen"\n~~~\n\n' +
    Array.from({ length: 80 }, (_, i) => 'Later reading ' + i + '\n').join('\n')

  for (const disabled of ['live', 'reading']) {
    const enabled = disabled === 'live' ? 'reading' : 'live'
    const page = await editorPage(text, { width: 980, height: 580 }, 2, page => page.evaluate(disabled => {
      window.minimapFixture.settings({
        'editor.minimapLive': disabled !== 'live', 'editor.minimapReading': disabled !== 'reading',
        'editor.readableLineWidth': 0,
      })
      window.minimapFixture.mode(disabled)
    }, disabled))
    try {
      await settle(page)
      if (disabled === 'live') await page.evaluate(() => window.minimapFixture.cursor(1))
      else await page.locator(readingSelector).focus()
      await page.keyboard.press('Control+f')
      await page.locator('.vsidian-find-open').waitFor()

      // 在模式消息返回的同一任务里读布局：首帧即应更新占位、原生竖条与查找锚点。
      const geometry = (next, change = false) => page.evaluate(({ next, change, mapSelector, readingSelector, liveSelector }) => {
        if (change) window.minimapFixture.mode(next)
        const overview = document.querySelector(mapSelector)
        const scroll = document.querySelector(next === 'reading' ? readingSelector : liveSelector)
        const content = scroll.querySelector(next === 'reading' ? '.vsidian-reading-block' : '.cm-content') ?? scroll
        const visible = !overview.classList.contains('vsidian-minimap-scrollbar-only')
        const appRight = document.querySelector('#app').getBoundingClientRect().right
        return { visible, nativeBar: scroll.offsetWidth - scroll.clientWidth,
          overlayRight: document.querySelector('.vsidian-find-open').getBoundingClientRect().right,
          expectedRight: Math.min(appRight - 14, content.getBoundingClientRect().right,
            visible ? overview.getBoundingClientRect().left : Infinity) }
      }, { next, change, mapSelector, readingSelector, liveSelector })
      const assertLayout = (value, visible, mode) => {
        assert.equal(value.visible, visible, mode + ' uses its own minimap switch')
        assert.equal(value.nativeBar, 0, 'native scrollbar stays hidden in ' + mode)
        within(value.overlayRight, value.expectedRight, 2)
      }

      const off = await geometry(disabled)
      assertLayout(off, false, disabled)
      assert.equal((await probe(page)).previewMounts, 0)
      assert.equal((await probe(page)).mountedCaptures, 0)
      const on = await geometry(enabled, true)
      assertLayout(on, true, enabled)
      assert.ok(off.overlayRight - on.overlayRight > 70, 'find panel moves left to clear the minimap')
      await spanAt(page, codeLine, 'preview')
      const painted = await probe(page)
      assert.ok(painted.inkPixels > 0 && painted.sliderPainted && painted.previewMounts > 0)

      assertLayout(await geometry(disabled, true), false, disabled)
      const paused = await probe(page)
      // 给异步采样空闲片，关闭模式不能启用舞台或提交新快照。
      await page.evaluate(async () => {
        for (let i = 0; i < 3; i++) await new Promise(resolve => requestIdleCallback(resolve, { timeout: 150 }))
      })
      const stopped = await probe(page)
      assert.equal(stopped.visible, false)
      assert.equal(stopped.previewMounts, paused.previewMounts)
      assert.equal(stopped.mountedCaptures, paused.mountedCaptures)
      assert.equal(await page.locator('[data-vsidian-minimap-stage]').count(), 0)
    } finally {
      await page.close()
    }
  }
}

async function verifyDistantLiveJump(wrap) {
  const targetLine = 215
  const text = ['Start of document', '',
    ...Array.from({ length: 106 }, (_, i) => [
      'Opening paragraph ' + i + (wrap && i % 3 === 0 ? ' with extra text to wrap across lines'.repeat(24) : ''), '',
    ]).flat(),
    'Exact jump target', '', ...Array.from({ length: 100 }, (_, i) => ['Paragraph ' + i, '']).flat(),
  ].join('\n')
  assert.equal(text.split('\n')[targetLine - 1], 'Exact jump target')
  const page = await editorPage(text, { width: 980, height: 730 })
  try {
    await page.evaluate(() => window.minimapFixture.cursor(1))
    const selection = await page.evaluate(() => window.minimapFixture.selection())
    const surface = page.locator(liveSelector)
    const target = surface.locator('.cm-line').filter({ hasText: /^Exact jump target$/ })
    assert.equal(await surface.evaluate(el => el.scrollTop), 0)
    assert.equal(await target.count(), 0, 'jump target must start outside the CM6 DOM')
    await page.waitForFunction(line => window.minimapFixture.paint()?.lastSourceLine >= line, targetLine)
    const canvas = await page.locator(canvasSelector).boundingBox()
    const y = mapYFor(await probe(page), targetLine)
    assert.ok(y > 0 && y < canvas.height, 'exact source row is on the painted map')
    await page.mouse.click(canvas.x + 30, canvas.y + y)
    await page.waitForTimeout(430)
    assert.deepEqual(await page.evaluate(() => window.minimapFixture.selection()), selection, 'a map click never moves the text cursor')
    const position = await surface.evaluate(el => {
      const viewTop = el.getBoundingClientRect().top + el.clientTop
      const center = viewTop + el.clientHeight / 2
      const line = [...el.querySelectorAll('.cm-line')].find(el => el.textContent === 'Exact jump target')
      const bounds = line?.getBoundingClientRect()
      const at = bounds && (bounds.top + bounds.bottom) / 2
      const hit = bounds && document.elementFromPoint(bounds.left + 8, at)
      return { scrollTop: el.scrollTop, center, at, visible: !!(hit && line.contains(hit)) }
    })
    console.log('[distant jump]', wrap ? 'wrapped' : 'short', JSON.stringify(position))
    assert.ok(position.visible, 'exact source line must actually be visible: ' + JSON.stringify(position))
    within(position.at, position.center, 2)
  } finally {
    await page.close()
  }
}

async function verifyRenderedLiveJump() {
  const line = 161
  const page = await editorPage(Array.from({ length: 310 }, (_, i) => 'Survey line ' + (i + 1)).join('\n'),
    { width: 980, height: 730 })
  try {
    const live = page.locator(liveSelector)
    const widget = live.locator('[data-specimen]')
    await page.evaluate(n => window.minimapFixture.specimen(n), line)
    const offset = await page.evaluate(n => window.minimapFixture.lineTop(n), line)
    await live.evaluate((el, top) => { el.scrollTop = top - 250 }, offset)
    const first = await spanAt(page, line, 'mounted')
    within(first.naturalHeight, 216, 1)

    const atHead = async () => {
      await live.evaluate(el => { el.scrollTop = 0 })
      await widget.waitFor({ state: 'detached' })
      await settle(page)
    }
    const aim = async () => {
      const span = await spanAt(page, line, 'mounted')
      const canvas = await page.locator(canvasSelector).boundingBox()
      const y = Math.round(canvas.y + span.y + span.height * 0.8)
      assert.ok(y > canvas.y && y < canvas.y + canvas.height)
      return { x: canvas.x + 30, y, fraction: (y - canvas.y - span.y) / span.height }
    }
    await atHead()
    await page.addStyleTag({ content: '#app [data-specimen] { height: 432px !important }' })
    const selection = await page.evaluate(() => window.minimapFixture.selection())
    const { x, y, fraction } = await aim()
    await page.mouse.click(x, y)
    await page.waitForFunction(({ selector, fraction }) => {
      const surface = document.querySelector(selector)
      const box = surface.querySelector('[data-specimen]')?.getBoundingClientRect()
      if (!box || Math.abs(box.height - 432) > 1) return false
      const viewport = surface.getBoundingClientRect()
      return Math.abs(box.y + box.height * fraction - viewport.y - viewport.height / 2) <= 2
    }, { selector: liveSelector, fraction })
    await settle(page)
    const box = await widget.boundingBox()
    const viewport = await live.boundingBox()
    assert.ok(box, 'the cached target must be mounted again')
    within(box.height, 432)
    within(box.y + box.height * fraction, viewport.y + viewport.height / 2, 2)

    await atHead()
    const again = await aim()
    // 与真实点击放在同一事件轮，确保滚轮早于第一次补偿；转发走地图的生产监听器。
    await page.locator(mapSelector).evaluate((map, selector) => {
      const surface = document.querySelector(selector)
      map.addEventListener('pointerdown', () => {
        const before = surface.scrollTop
        map.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 240 }))
        window.minimapWheelTakeover = { before, after: surface.scrollTop }
      }, { once: true })
    }, liveSelector)
    await page.mouse.click(again.x, again.y)
    const wheel = await page.evaluate(() => window.minimapWheelTakeover)
    within(wheel.after - wheel.before, 240)
    const maxDrift = await live.evaluate(async (el, top) => {
      // 生产补偿最多六次，每次跨 rAF 与 CM 测量；连过这些机会，禁止任何一帧抢回滚动。
      let drift = Math.abs(el.scrollTop - top)
      for (let i = 0; i < 12; i++) {
        await new Promise(resolve => requestAnimationFrame(resolve))
        drift = Math.max(drift, Math.abs(el.scrollTop - top))
      }
      return drift
    }, wheel.after)
    within(maxDrift, 0, 2)
    assert.deepEqual(await page.evaluate(() => window.minimapFixture.selection()), selection)
  } finally {
    await page.close()
  }
}

async function verifySnapshotBudget(rowCount) {
  const green = [20, 199, 74]
  const cell = text => '<td><span><b>' + text + '</b></span></td>'
  const rows = ['<table id="budget-table"><tbody>',
    '<tr>' + Array.from({ length: 12 }, (_, i) => cell('Head ' + i)).join('') + '</tr>',
    ...Array.from({ length: rowCount }, (_, r) =>
      (r === rowCount - 1 ? '<tr style="background:#14c74a">' : '<tr>') +
      Array.from({ length: 12 }, (_, c) => cell(r === 0 && c === 0 ? 'Budget' : 'Cell ' + r + ':' + c)).join('') + '</tr>'),
    '</tbody></table>',
  ]
  const page = await editorPage([...rows, '', ...Array.from({ length: 70 }, (_, i) => ['After table ' + i, '']).flat()]
    .join('\n'), { width: 980, height: 730 }, 2, page => set(page, { 'editor.minimapLive': false, 'editor.minimapReading': false }))
  const budget = () => page.evaluate(() => window.minimapTableSamples)
  try {
    await mode(page, 'reading')
    const surface = page.locator(readingSelector)
    const table = surface.locator('#budget-table')
    assert.equal(await table.locator('tr').count(), rowCount + 1, 'the entire HTML table is mounted')
    assert.equal(await table.locator('tr').last().evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(20, 199, 74)')
    await page.evaluate(async () => {
      await document.fonts.ready
      // 观察真实 Range 的首次取样和收尾；不替换测量结果，也不干预 Canvas。
      const sampled = new WeakSet()
      const { getClientRects, detach } = Range.prototype
      const counts = window.minimapTableSamples = { started: 0, finished: 0 }
      Range.prototype.getClientRects = function () {
        if (this.startContainer.nodeValue === 'Budget' && !sampled.has(this)) {
          sampled.add(this)
          counts.started++
        }
        return getClientRects.call(this)
      }
      Range.prototype.detach = function () {
        if (sampled.has(this)) counts.finished++
        return detach.call(this)
      }
    })
    await set(page, { 'editor.minimapReading': true })
    await page.waitForFunction(() => window.minimapTableSamples.finished >= 1)
    await settle(page)
    if (rowCount === 3) {
      const sample = await spanAt(page, 1, 'mounted')
      const ink = await sampleBand(page, sample, green)
      assert.ok(ink.count > 200, 'complete snapshot paints the green last row: ' + ink.count)
      const { finished } = await budget()
      await table.evaluate(el => {
        const body = el.tBodies[0]
        const tail = body.rows[body.rows.length - 1]
        for (let i = 0; i < 43; i++) body.insertBefore(body.rows[2].cloneNode(true), tail)
      })
      await page.waitForFunction(previous => window.minimapTableSamples.finished > previous, finished)
      await settle(page)
      const retained = (await probe(page)).renderedSpans.find(s => s.fromLine === 1)
      assert.equal(retained?.naturalHeight, sample.naturalHeight, 'a truncated resample cannot replace the earlier complete bitmap')
      assert.ok((await sampleBand(page, retained, green)).count > 200, 'the previous green tail survives the failed resample')
    } else {
      const p = await probe(page)
      const cover = p.renderedSpans.find(s => s.fromLine <= rows.length && s.toLine >= 1)
      console.log('[budget table]', JSON.stringify({ rows: rows.length, cover, attempts: await budget() }))
      assert.equal(cover, undefined, 'a truncated snapshot must not replace any part of the table')
      assert.notEqual(p.sampleInk, 0)
      const tailStart = Math.floor(rows.length / 2) + 1
      const tail = { y: (tailStart - 1) * p.rowPitch - p.offset, height: (rows.length - tailStart) * p.rowPitch }
      const ink = await sampleBand(page, tail, [p.sampleInk & 255, (p.sampleInk >>> 8) & 255, (p.sampleInk >>> 16) & 255])
      assert.ok(ink.count > 150 && ink.scanlines.filter(n => n > 0).length >= 20,
        'the tail must retain real source glyphs, not blank space: ' + JSON.stringify(ink))
      // 同一挂载签名下改变采样窗口，验证负缓存不是偶然隔开一帧。
      for (const top of [125, 260, 380]) await scrollAndSample(surface, top)
      assert.deepEqual(await budget(), { started: 1, finished: 1 }, 'do not resample the same over-budget DOM')
    }
  } finally {
    await page.close()
  }
}

async function verifySnapshotWhileBlockMoves() {
  const doc = ['Above the formulas', '', EQUATION, '', ...FRACTION].join('\n')
  const page = await editorPage(doc, { width: 1320, height: 830 }, 2, page => set(page, {
    'editor.minimapLive': false, 'editor.minimapReading': false, 'editor.readableLineWidth': 690,
  }))
  try {
    await mode(page, 'reading')
    const reader = page.locator(readingSelector)
    await reader.locator('.katex-html').nth(1).waitFor()
    const fraction = reader.locator('.vsidian-reading-math').nth(1)
    const before = await fraction.evaluate(async el => {
      await document.fonts.ready
      const above = el.parentElement.querySelector('.vsidian-reading-paragraph')
      const expanded = above.getBoundingClientRect().height + 158
      const { getClientRects } = Range.prototype
      Range.prototype.getClientRects = function () {
        const rects = getClientRects.call(this)
        if (el.contains(this.startContainer) && rects.length) {
          Range.prototype.getClientRects = getClientRects
          // 模拟前置图表在分式采样让出执行权时撑高。公式本身无 DOM 变更，也不改尺寸。
          queueMicrotask(() => { above.style.height = expanded + 'px' })
        }
        return rects
      }
      return el.getBoundingClientRect().toJSON()
    })
    await set(page, { 'editor.minimapReading': true })
    const [formulaInk, fractionInk] = await sampleBands(page, [3, 5].map(line => mountedBand(line, 'light-text')))
    const after = await fraction.boundingBox()
    within(after.y - before.y, 158)
    within(after.height, before.height)
    checkFormula(formulaInk)
    checkFormula(fractionInk)
    assert.ok(fractionInk.inkHeight >= 5, JSON.stringify(fractionInk))
  } finally {
    await page.close()
  }
}

async function verifySnapshotWhileTextShrinks() {
  const green = [20, 199, 74]
  const doc = '<div id="capture-shrink" style="width:21.25ch; font:20px/20px monospace; ' +
    'overflow-wrap:anywhere; background:#14c74a">' + '0'.repeat(63) + '</div>'
  const page = await editorPage(doc, { width: 980, height: 730 }, 2,
    page => set(page, { 'editor.minimapLive': false, 'editor.minimapReading': false }))
  const pageErrors = []
  page.on('pageerror', error => pageErrors.push(error.stack ?? error.message))
  try {
    await mode(page, 'reading')
    const block = page.locator(readingSelector).locator('#capture-shrink')
    const before = await block.evaluate(el => {
      const text = el.firstChild
      const getClientRects = Range.prototype.getClientRects
      let queued = false
      Range.prototype.getClientRects = function () {
        const rects = getClientRects.call(this)
        if (!queued && this.startContainer === text && this.startOffset === 0 && rects.length > 1) {
          queued = true
          // 让第一行的真实量测和绘制走完，在捕获器下一次 await 恢复前复用同一文字节点。
          queueMicrotask(() => { text.data = 'part' })
        }
        return rects
      }
      return el.getBoundingClientRect().height
    })
    await set(page, { 'editor.minimapReading': true })
    await page.waitForFunction(() => document.querySelector('#capture-shrink')?.textContent === 'part')
    const sample = await spanAt(page, 1, 'mounted')
    assert.deepEqual(pageErrors, [], '文字缩短不得让后台快照抛出 Range 越界')
    const after = await block.evaluate(el => el.getBoundingClientRect().height)
    assert.ok(after < before, '复用的文字节点应从多行缩到一行')
    within(sample.naturalHeight, after)
    assert.ok((await sampleBand(page, sample, green)).count > 20, 'DOM 变动后重新捕获完整实绘')
  } finally {
    await page.close()
  }
}

async function verifySnapshotTextBudget(length) {
  const green = [20, 199, 74]
  const text = '<div id="budget-text">\n' +
    '<div style="white-space:nowrap;overflow:hidden"><span>Lead</span>' + 'x'.repeat(length - 4) + '</div>\n' +
    '<div id="budget-footer" style="color:#14c74a;font-size:40px;font-weight:800">' +
    (length === 12_000 ? ' <span style="display:none">Not painted</span> ' : 'FOOTER') + '</div>\n</div>'
  const page = await editorPage(text + '\n\n' + Array.from({ length: 40 }, (_, i) => 'After ' + i + '\n').join('\n'),
    { width: 980, height: 730 }, 2, page => set(page, {
      'editor.minimapLive': false, 'editor.minimapReading': false, 'editor.minimapWidth': 200,
    }))
  try {
    await mode(page, 'reading')
    const surface = page.locator(readingSelector)
    const lead = surface.locator('#budget-text > div').first()
    const footer = surface.locator('#budget-footer')
    assert.equal(await lead.evaluate(el => el.textContent.length), length)
    assert.equal(await footer.evaluate(el => getComputedStyle(el).color), 'rgb(20, 199, 74)')
    await page.evaluate(async () => {
      await document.fonts.ready
      // 记录真实文字 Range，Lead 一定早于可能耗尽字符预算的节点。
      const seen = new WeakSet()
      const { getClientRects, detach } = Range.prototype
      const counts = window.minimapTextSamples = { started: 0, finished: 0 }
      Range.prototype.getClientRects = function () {
        if (this.startContainer.nodeValue === 'Lead' && !seen.has(this)) {
          seen.add(this)
          counts.started++
        }
        return getClientRects.call(this)
      }
      Range.prototype.detach = function () {
        if (seen.has(this)) counts.finished++
        return detach.call(this)
      }
    })
    const count = () => page.evaluate(() => window.minimapTextSamples)
    const finishedAfter = async previous => {
      await page.waitForFunction(n => window.minimapTextSamples.finished > n, previous)
      await settle(page)
    }
    await set(page, { 'editor.minimapReading': true })
    await finishedAfter(0)
    if (length === 12_100) {
      const p = await probe(page)
      const cover = p.renderedSpans.find(s => s.fromLine <= 4 && s.toLine >= 1)
      if (cover) console.log('[snapshot text budget] incomplete cached sample', JSON.stringify({
        cover, footerPixels: (await sampleBand(page, cover, green)).count,
      }))
      assert.equal(cover, undefined, 'no truncated text snapshot may cover the HTML block')
      assert.notEqual(p.sampleInk, 0)
      const tail = { y: mapYFor(p, 3, 0), height: p.rowPitch * 2 }
      const ink = await sampleBand(page, tail, [p.sampleInk & 255, p.sampleInk >>> 8 & 255, p.sampleInk >>> 16 & 255])
      assert.ok(ink.count > 40, 'footer source ink survives the rejected bitmap')
      for (const y of [16, 30, 48]) {
        // 推进正文采样窗口，块保持挂载且签名不变。
        await scrollAndSample(surface, y)
      }
      assert.deepEqual(await count(), { started: 1, finished: 1 }, 'no resampling this over-budget DOM signature')
    } else {
      const sample = await spanAt(page, 1, 'mounted')
      assert.equal(sample.toLine, 4)
      if (length === 100) {
        const ink = await sampleBand(page, sample, green)
        assert.ok(ink.count > 10, 'complete control paints green footer letters: ' + ink.count)
        const previous = (await count()).finished
        await lead.evaluate(el => { el.lastChild.nodeValue = 'x'.repeat(12_096) })
        await finishedAfter(previous)
        const retained = (await probe(page)).renderedSpans.find(s => s.fromLine === 1)
        assert.ok(retained && (await sampleBand(page, retained, green)).count === ink.count,
          'over-budget resampling must preserve the previously complete bitmap and its footer')
        console.log('[snapshot text budget] 100 characters, footer pixels:', ink.count)
      } else {
        // The following whitespace and hidden text don't spend budget. But showing the footer does.
        const previous = (await count()).finished
        const captures = (await probe(page)).mountedCaptures
        await footer.evaluate(el => { el.textContent = 'FOOTER' })
        await finishedAfter(previous)
        assert.equal((await probe(page)).mountedCaptures, captures,
          'one further visible text node after the exact budget rejects the resample')
      }
    }
  } finally {
    await page.close()
  }
}

const OFFSCREEN_INK = { code: [51, 68, 101], table: [36, 91, 85] }

function denseMinimapDocument() {
  const lines = ['---', 'station: Field telemetry', 'batch: 7', '---', '',
    '# Field telemetry', '', 'Acquisition, calibration, and validation of the station signal.', '']
  const code = []
  const tables = []
  let held
  const add = body => {
    const fromLine = lines.length + 1
    lines.push(...body, '')
    return { fromLine, toLine: fromLine + body.length - 1 }
  }
  const table = (name, rows) => tables.push(add([
    '| ' + name + ' | Value | Status |', '| --- | ---: | --- |', ...rows,
  ]))
  for (let i = 1; i <= 21; i++) {
    if (i === 2) {
      table('Baseline stage', ['| Aperture | 12 | Ready |', '| Offset | 8 | Nominal |',
        '| Gain | 4 | Calibrated |', '| Signal | 22 | Tracking |', '| Noise | 2 | Below limit |',
        '| Saturation | 0 | Clear |'])
    }
    if (i === 5) {
      add(['## Validation sequence'])
      add(GRAPH)
      add(FRACTION)
      add(['> [!note] Sampling', '> Keep the original frame during scroll.', '> Read the downstream flux after calibration.'])
    }
    if (i === 7) {
      add(['### Plain checklists'])
      for (let n = 1; n <= 8; n++) {
        add(['- Survey marker ' + n, '- Note the reading'])
        lines.push('')
      }
    }
    if (i === 12 || i === 18) {
      table('Station matrix ' + i, ['| Alpha | 42 | Stable |', '| Beta | 39 | Stable |',
        '| Gamma | 53 | Check drift |', '| Delta | 17 | Pending |'])
    }
    if (i === 19) held = add([
      '<div id="minimap-offscreen-only"><input value="private form">',
      `<img src="${fixtureUrl('/offscreen-width.svg')}" width="256" height="56" alt="Held width probe">`,
      `<iframe src="${fixtureUrl('/stage-forbidden-frame')}" title="offscreen iframe"></iframe>`,
      `<video src="${fixtureUrl('/stage-forbidden-video')}" preload="auto" autoplay muted></video></div>`,
    ])
    const program = i === 1
      ? ['def baseline(frame):', '    # retained block top', '    gain = 4', '    offset = 8', '    raw = frame[0]',
        '    quiet = frame[1]', '    signal = (raw - quiet) * gain', '    corrected = signal + offset',
        '    return max(corrected, 0)  # retained block tail']
      : ['def station_' + i + '(frame):', '    corrected = frame * ' + i + ' / 8',
        '    return round(corrected, 2)']
    code.push(add(['~~~python', ...program, '~~~']))
  }
  return { lines, code, tables, held }
}

const exactSpan = (p, range) => p.renderedSpans.find(s => s.fromLine === range.fromLine && s.toLine === range.toLine)

async function offscreenEvidence(page, upper, lower) {
  const whole = (await page.screenshot()).toString('base64')
  const { x, y, width, height } = await page.locator(mapSelector).boundingBox()
  const crop = async ([first, last]) => {
    const top = Math.max(0, Math.floor(first.y) - 4)
    const bottom = Math.min(height, Math.ceil(last.y + last.height) + 4)
    return (await page.screenshot({ clip: { x, y: y + top, width, height: bottom - top } })).toString('base64')
  }
  const parts = [whole, await crop(upper), await crop(lower)]
  const encoded = await page.evaluate(async parts => {
    const [body, kept, ahead] = await Promise.all(parts.map(async png => {
      const img = new Image()
      img.src = 'data:image/png;base64,' + png
      await img.decode()
      return img
    }))
    const canvas = document.createElement('canvas')
    canvas.width = 1000
    const bodyW = 676
    const bodyH = Math.round(bodyW * body.height / body.width)
    const mapW = 216
    const keptH = Math.round(mapW * kept.height / kept.width)
    const aheadH = Math.round(mapW * ahead.height / ahead.width)
    canvas.height = Math.max(96 + bodyH, 180 + keptH + aheadH) + 26
    const ctx = canvas.getContext('2d')
    ctx.fillStyle = '#191d24'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.fillStyle = '#edf5f8'
    ctx.font = '600 28px "Segoe UI", sans-serif'
    ctx.fillText('滚出正文，地图仍保留完整渲染', 24, 43)
    ctx.fillStyle = '#a8b7c8'
    ctx.font = '16px "Segoe UI", sans-serif'
    ctx.fillText('实时预览 · 滚动经过第 100 行后，截取同一时刻的正文与地图', 24, 71)
    ctx.drawImage(body, 24, 96, bodyW, bodyH)
    ctx.fillStyle = '#262d38'
    ctx.fillRect(722, 96, 254, canvas.height - 122)
    ctx.fillStyle = '#e7eef5'
    ctx.font = '600 16px "Segoe UI", sans-serif'
    ctx.fillText('已滚出正文 · 保留整块', 741, 123)
    ctx.drawImage(kept, 741, 134, mapW, keptH)
    ctx.fillText('尚未进入正文 · 已预渲染', 741, 161 + keptH)
    ctx.drawImage(ahead, 741, 173 + keptH, mapW, aheadH)
    return canvas.toDataURL('image/jpeg', 0.8).split(',')[1]
  }, parts)
  await writeFile(path.join(evidence, 'offscreen-blocks-check.jpg'), Buffer.from(encoded, 'base64'))
}

async function verifyDenseOffscreen() {
  const { lines, code, tables, held } = denseMinimapDocument()
  let releaseImage
  let markImageRequested
  const networkGate = new Promise(resolve => { releaseImage = resolve })
  const imageRequested = new Promise(resolve => { markImageRequested = resolve })
  const mediaRequests = []
  const dense = await editorPage(lines.join('\n'), { width: 1160, height: 665 }, 2, async page => {
    if (isolatedSlowDense) {
      // 单跑密集场景，复现慢 CPU 下绘制探针与离屏采样争抢主线程，不干扰键入计时。
      const cdp = await page.context().newCDPSession(page)
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 3 })
    }
    await page.route(fixtureUrl('/stage-forbidden-*'), route => {
      mediaRequests.push(route.request().url())
      return route.abort()
    })
    await page.route(fixtureUrl('/offscreen-width.svg'), async route => {
      markImageRequested()
      await networkGate
      if (!page.isClosed()) await route.fulfill({ contentType: 'image/svg+xml',
        body: '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="56"><rect width="256" height="56" fill="#55968e"/></svg>' })
    })
  })
  try {
    await switchTheme(dense, 'dark')
    await dense.addStyleTag({ content: [
      '#app { --vsidian-code-card-background: rgb(51,68,101); }',
      '#app .cm-editor .vsidian-table-grid-row > .vsidian-table-grid-cell,',
      '#app .vsidian-view-reading td, #app .vsidian-view-reading th { background-color: rgb(36,91,85); }',
    ].join('\n') })
    await set(dense, { 'editor.lineNumbers': true, 'editor.readableLineWidth': 0 })
    await dense.mouse.move(22, 55)
    await settle(dense)

    const body = dense.locator(liveSelector)
    const canvas = dense.locator(canvasSelector)
    const errors = []
    const check = async (name, action) => {
      try { await action() } catch (error) { errors.push(name + ': ' + error.message) }
    }
    const expected = [...code.slice(11, 15), ...tables.slice(1)]
    assert.ok(lines.length > 150 && code.length > 15)
    assert.ok(tables[1].fromLine > 100)
    assert.ok((await probe(dense)).lastSourceLine >= expected.at(-1).toLine)
    const frontmatter = await spanAt(dense, 1, 'mounted')
    assert.equal(frontmatter.toLine, 4)
    const onScreen = async needle => body.evaluate((el, needle) => {
      const bounds = el.getBoundingClientRect()
      return Array.from(el.querySelectorAll('.cm-line')).some(line => {
        const r = line.getBoundingClientRect()
        return line.textContent.includes(needle) && r.bottom > bounds.top && r.top < bounds.bottom
      })
    }, needle)
    assert.equal(await onScreen('def station_12'), false)
    assert.equal(await onScreen('Station matrix 12'), false)
    await check('offscreen complete previews', async () => {
      // paint() 同步采集 view.state 并读回整张画布。默认逐帧轮询在慢机上会
      // 挤掉队列挂载和捕获所需的空闲片；两次探针之间留出多个无读回的帧。
      try {
        await dense.waitForFunction(expected => {
          const p = window.minimapFixture.paint()
          return expected.every(r => p.renderedSpans.some(s => s.fromLine === r.fromLine &&
            s.toLine === r.toLine && s.origin === 'preview'))
        }, expected, { polling: 100, timeout: 6200 })
      } catch (error) {
        if (error.name !== 'TimeoutError') throw error
        const p = await probe(dense)
        const missing = expected.filter(r => exactSpan(p, r)?.origin !== 'preview')
        const last = p.renderedSpans.filter(s => s.origin === 'preview').at(-1)
        throw new Error('short/missing ranges ' + JSON.stringify(missing) + '; mounts=' + p.previewMounts +
          '; last preview=' + last?.toLine + '; window=' + p.firstSourceLine + '–' + p.lastSourceLine)
      }
      const p = await probe(dense)
      assert.ok(p.previewMounts > 10, 'a fixed ten-element cutoff must not stop the rest of the map')
      await sampleBands(dense, expected.map(r => ({ area: { line: r.fromLine, origin: 'preview' },
        color: tables.includes(r) ? OFFSCREEN_INK.table : OFFSCREEN_INK.code })), 81)
      for (let n = 1; n <= 8; n++) {
        const line = lines.indexOf('- Survey marker ' + n) + 1
        assert.ok(!p.renderedSpans.some(s => s.fromLine <= line && line <= s.toLine && s.origin === 'preview'),
          'plain checklist stole a preview slot')
      }
    })

    const earlier = [code[0], tables[0]]
    const lineBox = needle => body.locator('.cm-line').filter({ hasText: needle }).first().boundingBox()
    const scroller = await body.boundingBox()
    const codeHead = await lineBox('retained block top')
    const codeTail = await lineBox('retained block tail')
    const tableHead = await lineBox('Baseline stage')
    const tableTail = await lineBox('Saturation')
    assert.ok(codeHead && codeTail && tableHead && tableTail)
    const gutter = body.locator('.cm-lineNumbers')
    const initialGutter = (await gutter.boundingBox()).width
    const column = body.locator('.cm-content')
    const initialColumn = (await column.boundingBox()).width
    const missingAt = []
    const kept = async label => {
      const p = await probe(dense)
      const bad = earlier.filter(range => !exactSpan(p, range) || exactSpan(p, range).origin !== 'mounted')
      if (bad.length) missingAt.push({ label, bad, early: p.renderedSpans.filter(r => r.fromLine < 30)
        .map(({ fromLine, toLine, origin }) => [fromLine, toLine, origin]) })
    }
    await kept('initial')
    const scroll = async y => {
      await body.evaluate((el, py) => { el.scrollTop = py }, y)
      await settle(dense)
    }
    const positions = [
      ['code halfway out', (codeHead.y + codeTail.y) / 2 - scroller.y],
      ['code out, table halfway out', (tableHead.y + tableTail.y) / 2 - scroller.y],
      ['both out', tableTail.y + tableTail.height + 16 - scroller.y],
    ]
    for (const [label, y] of positions) {
      await scroll(y)
      await kept(label)
      if (label === 'code halfway out') {
        assert.equal(await onScreen('retained block top'), false)
        assert.equal(await onScreen('retained block tail'), true)
      }
      if (label === 'code out, table halfway out') {
        assert.equal(await onScreen('Baseline stage'), false)
        assert.equal(await onScreen('Saturation'), true)
      }
    }
    assert.equal(await onScreen('retained block tail'), false)
    assert.equal(await onScreen('Saturation'), false)

    // 标准行号预留全文位宽。模拟主题在三位数入场时增宽真实 gutter，不改文档或地图设置。
    const go = await dense.evaluate(line => window.minimapFixture.lineTop(line), 104)
    assert.ok(Number.isFinite(go))
    await scroll(go)
    assert.ok(await gutter.locator('.cm-gutterElement').evaluateAll((nodes, y) =>
      nodes.some(node => /^\d{3}$/.test(node.textContent.trim()) && node.getBoundingClientRect().y >= y), scroller.y))
    let imageRequestTimeout
    try {
      await Promise.race([imageRequested, new Promise((_, reject) => {
        imageRequestTimeout = setTimeout(() => reject(new Error('offscreen image never requested')), 4500)
      })])
    } finally {
      clearTimeout(imageRequestTimeout)
    }
    const stage = await dense.locator('[data-vsidian-minimap-stage]').elementHandle()
    assert.ok(stage)
    assert.equal(await dense.locator('.vsidian-view-reading').count(), 1, 'the pending stage is not a second editor reader')
    assert.equal(await dense.locator('#minimap-offscreen-only').count(), 0, 'private HTML IDs never leak to business locators')
    assert.equal(await dense.evaluate(() => document.getElementById('minimap-offscreen-only')), null)
    assert.deepEqual(mediaRequests, [], 'images are read-only; the stage never opens a frame or starts media')
    const stagedMounts = (await probe(dense)).previewMounts
    await gutter.evaluate((el, w) => { el.style.minWidth = (w + 7) + 'px' }, initialGutter)
    await settle(dense)
    assert.equal(await stage.evaluate(el => el.isConnected), true,
      'gutter-only width changes must not abort a still-loading preview')
    assert.ok(await stage.evaluate(el => el.shadowRoot !== null), 'the stage owns a shadow boundary')
    assert.equal((await probe(dense)).previewMounts, stagedMounts)
    releaseImage()
    const imageSpan = await spanAt(dense, held.fromLine, 'preview')
    const imageInk = await sampleBand(dense, imageSpan, [85, 150, 142])
    assert.ok(imageInk.count > 20, 'loaded offscreen asset must paint: ' + JSON.stringify({ imageSpan, imageInk }))
    await spanAt(dense, code.at(-1).fromLine, 'preview')
    const completed = await probe(dense)
    const tailRanges = [...code.slice(11), ...tables.slice(1)]
    for (const range of tailRanges) {
      const span = exactSpan(completed, range)
      assert.ok(span?.origin === 'preview', 'the resumed queue must retain the full offscreen range ' + JSON.stringify(range))
    }
    await sampleBands(dense, tailRanges.map(r => ({ area: { line: r.fromLine, origin: 'preview' },
      color: tables.includes(r) ? OFFSCREEN_INK.table : OFFSCREEN_INK.code })), 81)
    const widened = (await gutter.boundingBox()).width - initialGutter
    const narrowed = initialColumn - (await column.boundingBox()).width
    assert.ok(widened >= 6 && narrowed >= 6, 'the actual editor gutter/column must move')
    await kept('after real gutter width change')
    await check('mounted ranges remain intact', async () => {
      assert.deepEqual(missingAt, [], 'partial scroll frames must not replace the original ranges')
      const p = await probe(dense)
      const mapHeight = (await canvas.boundingBox()).height
      for (const [i, range] of earlier.entries()) {
        const span = exactSpan(p, range)
        assert.ok(span.y >= 0 && span.y + span.height <= mapHeight, 'retained block remains in the visible map')
        assert.ok((await sampleBand(dense, span, i === 0 ? OFFSCREEN_INK.code : OFFSCREEN_INK.table)).count > 80)
      }
      const ahead = exactSpan(p, tables[2])
      assert.ok(ahead && ahead.origin === 'preview')
      assert.equal(await onScreen('Station matrix 18'), false)
      assert.ok((await sampleBand(dense, ahead, OFFSCREEN_INK.table)).count > 80)
      assert.equal(await onScreen('Station matrix 12'), false)
      assert.equal(await onScreen('def station_15'), false)
      await offscreenEvidence(dense, earlier.map(r => exactSpan(p, r)),
        [exactSpan(p, tables[1]), exactSpan(p, code[14])])
    })
    assert.deepEqual(errors, [], 'dense offscreen minimap regression')
    assert.deepEqual(mediaRequests, [], 'capturing a visual sample never loads iframe or video resources')
    console.log('[offscreen]', JSON.stringify({ lines: lines.length, codeBlocks: code.length, previewMounts: stagedMounts,
      kept: earlier, far: tailRanges, gutterIncrease: widened, columnDecrease: narrowed }))
  } finally {
    releaseImage()
    await dense.close()
  }
}

async function gallery(page, name, shots) {
  const jpeg = await page.evaluate(async ({ name, shots }) => {
    const images = await Promise.all(shots.map(async src => {
      const img = new Image()
      img.src = 'data:image/png;base64,' + src
      await img.decode()
      return img
    }))
    const dark = name === 'dark'
    const out = document.createElement('canvas')
    const mainHeight = Math.round(944 * images[0].height / images[0].width)
    const stripTop = 144 + mainHeight
    out.width = 1000
    out.height = stripTop + 30 + images[2].height + 22
    const ctx = out.getContext('2d')
    ctx.fillStyle = dark ? '#191c22' : '#eceee9'
    ctx.fillRect(0, 0, out.width, out.height)
    ctx.fillStyle = dark ? '#edf0f4' : '#232824'
    ctx.font = '600 27px "Segoe UI", sans-serif'
    ctx.fillText('预览地图｜从正文采集真实画面', 28, 45)
    ctx.font = '16px "Segoe UI", sans-serif'
    ctx.fillText('编辑器实绘 · 下方为正文地图的同尺度设备像素裁剪', 28, 71)
    ctx.drawImage(images[0], 28, 88, 944, mainHeight)
    for (let i = 1; i <= 2; i++) {
      const x = 28 + (i - 1) * 480
      ctx.fillStyle = dark ? '#292e37' : '#f9faf6'
      ctx.fillRect(x, stripTop - 30, 464, out.height - stripTop + 16)
      ctx.fillStyle = dark ? '#edf0f4' : '#232824'
      ctx.font = '600 17px "Segoe UI", sans-serif'
      ctx.fillText(i === 1 ? '100 px · 默认宽度' : '200 px · 等比放大', x + 18, stripTop - 7)
      const img = images[i]
      ctx.drawImage(img, x + (464 - img.width) / 2, stripTop, img.width, img.height)
    }
    return out.toDataURL('image/jpeg', 0.8).split(',')[1]
  }, { name, shots })
  await writeFile(path.join(evidence, 'universal-' + name + '-preview.jpg'), Buffer.from(jpeg, 'base64'))
}

async function verifyPlainInputPaint(page) {
  await page.evaluate(() => window.minimapFixture.cursor(1))
  await settle(page)
  const geometry = await probe(page)
  assert.equal(geometry.offset, 0)
  const before = await page.locator(canvasSelector).evaluate((el, rowPitch) => {
    const ctx = el.getContext('2d')
    const rowHeight = Math.round(rowPitch * el.width / el.getBoundingClientRect().width)
    const read = (y, h) => [...ctx.getImageData(0, y, el.width, h).data]
    const writes = []
    const put = ctx.putImageData
    ctx.putImageData = function (image, x, y, ...dirty) {
      writes.push(dirty.length ? { y: dirty[1], height: dirty[3] } : { y: 0, height: image.height })
      put.call(this, image, x, y, ...dirty)
    }
    window.minimapInputPaint = () => {
      ctx.putImageData = put
      return { writes, rowHeight, edited: read(0, rowHeight), neighbors: read(rowHeight, 4 * rowHeight) }
    }
    return { edited: read(0, rowHeight), neighbors: read(rowHeight, 4 * rowHeight) }
  }, geometry.rowPitch)
  const length = await page.evaluate(() => window.minimapFixture.docLength())
  await page.keyboard.type('x')
  await settle(page)
  assert.equal(await page.evaluate(() => window.minimapFixture.docLength()), length + 1)
  const after = await page.evaluate(() => window.minimapInputPaint())
  assert.notDeepEqual(after.edited, before.edited, 'the modified source row paints new ink')
  assert.deepEqual(after.neighbors, before.neighbors, 'unmodified source rows keep their ink')
  assert.deepEqual(after.writes, [{ y: 0, height: after.rowHeight }],
    'a character edit must write only the changed row, not reblit the whole map')
  console.log('[minimap input paint] dirty device-pixel rows:', after.rowHeight)
}

// 同一页面 ABBA/BAAB 交错测量，开关和布局稳定的等待不计入；每组首样本预热。
async function inputLatency(page) {
  const order = [false, true, true, false, true, false, false, true]
  const samples = []
  await page.evaluate(() => window.minimapFixture.cursor(1))
  const before = await page.evaluate(() => window.minimapFixture.docLength())
  for (const [index, enabled] of order.entries()) {
    await set(page, { 'editor.minimapLive': enabled })
    await settle(page)
    assert.equal(await page.locator(canvasSelector).isVisible(), enabled)
    await page.evaluate(({ enabled, canvasSelector }) => {
      window.minimapInputSample = null
      const content = document.querySelector('.cm-content')
      content.addEventListener('beforeinput', () => {
        const start = performance.now()
        const now = () => performance.now() - start
        const stages = { inputMs: null, inputEndMs: null, firstFrameMs: null, canvasWrites: [] }
        content.addEventListener('input', () => { stages.inputMs = now() }, { once: true, capture: true })
        content.addEventListener('input', () => { stages.inputEndMs = now() }, { once: true })
        // 只观测本样本的实际像素提交，不读回画布或改变生产绘制。
        const ctx = enabled ? document.querySelector(canvasSelector).getContext('2d') : null
        const put = ctx?.putImageData
        if (ctx) {
          ctx.putImageData = function (image, x, y, ...dirty) {
            const atMs = now()
            put.call(this, image, x, y, ...dirty)
            stages.canvasWrites.push({ atMs, durationMs: now() - atMs, rows: dirty[3] ?? image.height })
          }
        }
        requestAnimationFrame(() => {
          stages.firstFrameMs = now()
          requestAnimationFrame(() => {
            const latencyMs = now()
            if (ctx) ctx.putImageData = put
            window.minimapInputSample = { latencyMs, ...stages }
          })
        })
      }, { once: true })
    }, { enabled, canvasSelector })
    await page.keyboard.type('x')
    const sample = await page.waitForFunction(() => window.minimapInputSample)
    samples.push({ index, enabled, warmup: index < 2, ...await sample.jsonValue() })
    await sample.dispose()
  }
  assert.equal(await page.evaluate(() => window.minimapFixture.docLength()), before + order.length)
  const median = enabled => samples.filter(sample => sample.enabled === enabled).slice(1)
    .map(sample => sample.latencyMs).sort((a, b) => a - b)[1]
  return { off: median(false), on: median(true), samples }
}

const plainLines = count => Array.from({ length: count }, (_, i) => 'A plain line at station ' + i).join('\n')

async function verifyPlainTyping(measureLatency) {
  const inputScenario = measureLatency ? '一万行真实键入：脏行实绘与开关地图交错对照' : '一万行真实键入：脏行与标题色实绘'
  console.log('[START] ' + inputScenario)
  const typingPage = await editorPage(plainLines(10_000), { width: 1160, height: 720 }, 1)
  try {
    await typingPage.waitForFunction(() => window.minimapFixture.paint()?.inkPixels > 0)
    await verifyPlainInputPaint(typingPage)
    if (measureLatency) {
      const { off, on, samples } = await inputLatency(typingPage)
      const budget = Math.max(34, off * 0.35)
      const withinBudget = on <= off + budget
      if (!withinBudget) console.error('[minimap typing samples]', JSON.stringify(samples))
      assert.ok(withinBudget, 'typing median stays bounded relative to baseline: ' + JSON.stringify({ off, on, budget }))
      console.log('[minimap perf] 10k-lines interleaved typing p50 off/on (ms)', off.toFixed(2), on.toFixed(2))
    }
    assert.equal((await probe(typingPage)).previewMounts, 0)

    // Setext 标题没有 # 前缀；原普通段落改成标题后，必须重新读取语法结构并画标题色。
    await typingPage.evaluate(() => window.minimapFixture.snippet(`.vsidian-minimap {
      --vsidian-heading-color-2: rgb(186, 40, 128);
      --vsidian-minimap-background: rgb(230, 235, 240);
    }`))
    await typingPage.waitForFunction(selector => {
      const el = document.querySelector(selector)
      return el.getContext('2d').getImageData(el.width - 4, el.height - 4, 1, 1).data.join() === '230,235,240,255'
    }, canvasSelector)
    // 标题笔迹为 88% 标题色与 12% 底色的混合。
    const headingInk = [191, 63, 141]
    const firstRow = { y: 0, height: (await probe(typingPage)).rowPitch }
    assert.equal((await sampleBand(typingPage, firstRow, headingInk)).count, 0, 'ordinary paragraph has no heading ink')
    await typingPage.evaluate(() => window.minimapFixture.replaceLine(2, '---'))
    await sampleBands(typingPage, [{ area: firstRow, color: headingInk }], 4)
  } finally {
    await typingPage.close()
  }
  pass(inputScenario)
}

// 直接采窄画布的像素，位置预期来自同帧地图窗口，不从 Git 标记计划回读。
async function gitSample(page, previewLine) {
  // 字体或主题变化可能暂时清空缩印。只等目标预览，取同一帧的几何与像素，不等颜色断言成立。
  const read = line => {
    const paint = window.minimapFixture.paint()
    const span = line === undefined ? undefined : paint?.renderedSpans.find(s =>
      s.origin === 'preview' && s.fromLine <= line && line <= s.toLine)
    if (line !== undefined && !span) return false
    const el = document.querySelector('.vsidian-minimap-git')
    const colors = {}
    if (el) {
      const ctx = el.getContext('2d')
      const rgba = ctx.getImageData(0, 0, el.width, el.height).data
      for (let i = 0; i < rgba.length; i += 4) {
        if (!rgba[i + 3]) continue
        const name = rgba.slice(i, i + 3).join(',')
        const color = colors[name] ??= { first: el.height, last: -1, count: 0 }
        const y = Math.floor(i / 4 / el.width)
        color.first = Math.min(color.first, y)
        color.last = Math.max(color.last, y)
        color.count++
      }
    }
    return { paint, colors, span }
  }
  if (previewLine === undefined) return page.evaluate(read)
  const sample = await page.waitForFunction(read, previewLine)
  try {
    return await sample.jsonValue()
  } finally {
    await sample.dispose()
  }
}

const added = '18,155,79', modified = '32,131,224', deleted = '219,53,67'
const gitTheme = {
  'editorGutter-addedBackground': 'rgb(' + added + ')',
  'editorGutter-modifiedBackground': 'rgb(' + modified + ')',
  'editorGutter-deletedBackground': 'rgb(' + deleted + ')',
}
const applyGitTheme = page => page.evaluate(colors => {
  for (const [key, value] of Object.entries(colors)) document.body.style.setProperty('--vscode-' + key, value)
}, gitTheme)

async function verifyGitMarkers() {
  const rows = plainLines(170).split('\n')
  const baseline = ['removed first', ...rows.flatMap((line, i) =>
    i === 5 ? ['before edit'] : i === 23 ? [] : i === 55 ? [line, 'removed here'] : [line]), 'removed last'].join('\n')
  const page = await editorPage(rows.join('\n'), { width: 980, height: 610 }, 2)
  const map = page.locator(mapSelector)
  const publish = () => page.evaluate(text => window.minimapFixture.gitDiff(text), baseline)
  const clear = async () => {
    await settle(page)
    assert.equal((await probe(page)).gitPixels, 0)
    assert.equal(await page.locator('.vsidian-minimap-git').count(), 0)
  }
  try {
    await applyGitTheme(page)
    await page.mouse.move(125, 125)
    await publish()
    await clear()
    const before = await page.locator(liveSelector).boundingBox()
    await set(page, { 'editor.gitGutter': true })
    await publish()
    await settle(page)
    const { paint, colors } = await gitSample(page)
    assert.deepEqual(await page.locator(liveSelector).boundingBox(), before)
    assert.equal(paint.gitPixels, 6 * (4 + 4 + 3 * 2))
    assert.equal(colors[added].first, 23 * 4)
    assert.equal(colors[modified].first, 5 * 4)
    assert.deepEqual(colors[deleted], { first: 0, last: 170 * 4 - 1, count: 36 })
    assert.ok(paint.cursorPixels > 0 && paint.scrollbarPainted)
    const rect = await map.boundingBox()
    const point = await page.evaluate(() => {
      const el = document.querySelector('.vsidian-minimap-git')
      const box = el.getBoundingClientRect()
      return { x: box.x, width: box.width,
        grip: document.elementFromPoint(box.x + 1, box.y + 47).matches('.vsidian-minimap-resizer') }
    })
    assert.deepEqual(point, { x: rect.x, width: 3, grip: true })
    // 截图左边第一列还能看见颜色，防止分隔线/滑块覆盖实际墨迹。
    for (const forcedColors of ['none', 'active']) {
      await page.emulateMedia({ forcedColors })
      await settle(page)
      const png = await page.screenshot({ clip: rect, path: path.join(evidence, 'git-' + forcedColors + '.png') })
      const samples = await page.evaluate(async source => {
        const img = new Image()
        img.src = 'data:image/png;base64,' + source
        await img.decode()
        const canvas = document.createElement('canvas')
        canvas.width = img.width
        canvas.height = img.height
        const ctx = canvas.getContext('2d')
        ctx.drawImage(img, 0, 0)
        return [0, 21, 93, 223, 679].map(y => ctx.getImageData(0, y, 1, 1).data.slice(0, 3).join(','))
      }, png.toString('base64'))
      assert.deepEqual(samples, [deleted, modified, added, deleted, deleted], forcedColors)
    }
    await page.emulateMedia({ forcedColors: 'none' })
    await capture(page, 'git-live')
    console.log('[minimap Git] left edge, DPR 2:', JSON.stringify(colors))
    pass('Git 实绘：行号关闭，首行前删、改、增、中段删除与文末锚点，强制颜色和正文零位移')

    await page.mouse.move(rect.x + 1, rect.y + 47)
    await page.mouse.down()
    await page.mouse.move(rect.x - 59, rect.y + 47)
    await settle(page)
    const resized = await gitSample(page)
    assert.equal((await map.boundingBox()).width, 160)
    within(resized.colors[added].first, 2 * mapYFor(resized.paint, 24, 0))
    await page.mouse.up()
    await page.mouse.move(40, 40)
    await set(page, { 'editor.minimapWidth': 100, 'editor.lineNumbers': true })
    await page.evaluate(() => window.minimapFixture.git([{ line: 9, bar: { kind: 'added', layer: 'unstaged' },
      stagedBar: { kind: 'modified', layer: 'staged' } }]))
    await settle(page)
    const dual = await gitSample(page)
    assert.equal(dual.colors[added].first, Math.round(2 * mapYFor(dual.paint, 9, 0)))
    assert.ok(dual.colors[modified].count > 0 && dual.colors[modified].count < dual.colors[added].count)
    assert.ok(!dual.colors[deleted], 'Git-only updates clear old deletions and preserve both layers')
    await switchTheme(page, 'dark')
    await set(page, { 'appearance.editorTheme': 'refraction' })
    await settle(page)
    const themed = await gitSample(page)
    for (const layer of ['unstaged', 'staged']) {
      const selector = '.vsidian-git-gutter-marker[data-line="9"] .vsidian-git-gutter-bar[data-layer="' + layer + '"]'
      const color = await page.locator(selector).evaluate(el => getComputedStyle(el).color.match(/\d+/g).join(','))
      assert.ok(themed.colors[color]?.count > 0, 'Refraction matches the Live ' + layer + ' gutter: ' + color)
    }
    await capture(page, 'git-refraction')
    await page.evaluate(() => window.minimapFixture.snippet('#app { --vsidian-git-gutter-modified-staged: rgb(115,72,197) }'))
    await page.waitForFunction(() => getComputedStyle(document.querySelector('#app')).getPropertyValue('--vsidian-git-gutter-modified-staged').includes('197'))
    await settle(page)
    assert.ok((await gitSample(page)).colors['115,72,197']?.count > 0, 'staged color responds to a live snippet')
    await set(page, { 'editor.minimapLive': false })
    await clear()
    assert.equal((await map.boundingBox()).width, 9)
    await set(page, { 'editor.minimapLive': true })
    await settle(page)
    assert.ok((await probe(page)).gitPixels > 0)
    await page.setViewportSize({ width: 330, height: 610 })
    await clear()
    await page.setViewportSize({ width: 980, height: 610 })
    await settle(page)
    assert.ok((await probe(page)).gitPixels > 0)
    await mode(page, 'reading')
    await publish()
    await clear()
    assert.ok((await probe(page)).visible)
    await mode(page, 'live')
    await clear()
    await publish()
    await settle(page)
    assert.ok((await probe(page)).gitPixels > 0)
    await set(page, { 'editor.gitGutter': false })
    await clear()
    await set(page, { 'editor.gitGutter': true })
    await publish()
    await settle(page)
    assert.ok((await probe(page)).gitPixels > 0)
    await page.evaluate(doc => window.minimapFixture.init(doc, 'other'), rows.join('\n'))
    await publish()
    await clear()
    await page.evaluate(() => {
      window.minimapFixture.git([{ line: 2, bar: { kind: 'added', layer: 'unstaged' } }], 'other')
      window.minimapFixture.cursor(1)
    })
    await settle(page)
    assert.ok((await probe(page)).gitPixels > 0)
    await page.keyboard.press('Enter')
    await clear()
    pass('Git 变更条：分隔条拖动、双层更新、片段换色、开关、窄窗、阅读模式、切文档与换行清理')
  } finally { await page.close() }
}

async function verifyGitWindow() {
  const text = ['# Section', 'hidden', 'another hidden line', '# Next', '', plainLines(9_995)].join('\n')
  const page = await editorPage(text, { width: 980, height: 580 }, 1)
  try {
    await applyGitTheme(page)
    await set(page, { 'editor.gitGutter': true })
    await page.evaluate(() => window.minimapFixture.git([
      { line: 3, bar: { kind: 'modified', layer: 'unstaged' } },
      { line: 108, bar: { kind: 'added', layer: 'unstaged' } },
      { line: 10_000, deletedBottom: { layer: 'unstaged', deletedCount: 2 } },
    ]))
    await settle(page)
    const start = await gitSample(page)
    // 已拍摄的标题可能比普通行高。折叠后其快照也可能跨越隐藏行，以下用最后一个
    // 完整缩印的实测底边作参照，只对它与第 108 行之间仍可见的普通行乘行距。
    const checkAfterFold = ({ paint, colors }) => {
      const span = paint.renderedSpans.filter(s => s.toLine < 108).at(-1)
      const after = span ? span.y + span.height : -paint.offset
      const first = (span?.toLine ?? 0) + 1
      const hidden = Math.max(0, 4 - Math.max(2, first))
      within(colors[added].first, 2 * (after + (108 - first - hidden) * paint.rowPitch))
    }
    within(start.colors[modified].first, 2 * mapYFor(start.paint, 3, 0))
    within(start.colors[added].first, 2 * mapYFor(start.paint, 108, 0))
    assert.ok(!start.colors[deleted])
    await page.evaluate(() => { window.minimapFixture.cursor(1); window.minimapFixture.foldTitle() })
    await settle(page)
    const folded = await gitSample(page)
    assert.equal(folded.paint.visibleLines, 9_998)
    assert.equal(folded.colors[modified].first, 0)
    checkAfterFold(folded)
    assert.ok(folded.paint.cursorPixels > 0)
    await page.evaluate(() => window.minimapFixture.specimen(6))
    await spanAt(page, 6, 'mounted')
    const rich = await gitSample(page)
    assert.ok(rich.colors[added].first > folded.colors[added].first)
    checkAfterFold(rich)
    await page.locator('[data-specimen]').evaluate(el => { el.style.height = '360px' })
    await page.waitForFunction(() => window.minimapFixture.paint().renderedSpans.some(s => s.fromLine === 6 && s.naturalHeight >= 360))
    const reflow = await gitSample(page)
    assert.ok(reflow.colors[added].first > rich.colors[added].first)
    checkAfterFold(reflow)
    await page.locator(liveSelector).evaluate(el => { el.scrollTop = el.scrollHeight })
    await page.waitForFunction(() => window.minimapFixture.paint().lastSourceLine === 10_000)
    const end = await gitSample(page)
    assert.ok(!end.colors[modified] && !end.colors[added])
    const h = await page.locator(canvasSelector).evaluate(el => el.height)
    assert.equal(end.colors[deleted].last, h - 1)
    console.log('[minimap Git] folded/reflow/EOF (raster pixels):', folded.colors[added].first,
      rich.colors[added].first, reflow.colors[added].first, end.colors[deleted].last, 'of', h)
    pass('Git 万行窗口：折叠聚合、正文屏外、富块重排、窗口裁切与文末删除')
  } finally { await page.close() }
}

async function verifyGitCompression() {
  // 富块来自生产离屏采集：200 行源码只渲染一行公式。
  const formula = ['$$', ...Array(197).fill(' '), 'x^2', '$$']
  const page = await editorPage([plainLines(78), '', ...formula, '', plainLines(400)].join('\n'),
    { width: 980, height: 580 }, 2)
  try {
    await switchTheme(page, 'dark')
    await applyGitTheme(page)
    await set(page, { 'editor.gitGutter': true })
    await page.evaluate(() => {
      window.minimapFixture.git([
        { line: 80, bar: { kind: 'added', layer: 'unstaged' } },
        { line: 81, bar: { kind: 'modified', layer: 'unstaged' } },
        { line: 82, deletedBottom: { layer: 'unstaged', deletedCount: 2 } },
        { line: 279, bar: { kind: 'added', layer: 'unstaged' } },
      ])
    })
    await spanAt(page, 150, 'preview')
    // 让一次真实的字体加载落在首次预览与 Git 取样之间，覆盖缩印失效后重建的窗口。
    const loaded = await page.evaluate(async () => {
      const faces = await document.fonts.load('16px KaTeX_Fraktur')
      await document.fonts.ready
      await new Promise(requestAnimationFrame)
      return faces.length
    })
    assert.ok(loaded > 0, '加载用于触发缩印重建的 KaTeX 字体')
    const ink = await gitSample(page, 150)
    const { span } = ink
    assert.ok(span, '采集像素时公式缩印仍在场')
    assert.deepEqual([span.fromLine, span.toLine], [80, 279])
    assert.ok(span.height > 1 && span.height * 2 * 3 / 200 < 0.5)
    assert.equal(ink.colors[deleted].first, Math.round(span.y * 2))
    assert.ok(!ink.colors[modified], 'compressed deletion takes priority on the same pixel')
    assert.equal(ink.colors[added].first, Math.floor((span.y + span.height * 199.5 / 200) * 2))
    await page.evaluate(() => window.minimapFixture.git([]))
    await settle(page)
    const clean = await probe(page)
    assert.equal(clean.gitPixels, 0)
    assert.ok(clean.inkPixels > 0 && clean.renderedSpans.some(s => s.toLine === 279))
    pass('Git 暗色地图：200 行源码压缩到单行公式缩印，同像素删除优先，清空变更保留缩印')
  } finally { await page.close() }
}

async function verifyGitMinimap() {
  await verifyGitMarkers()
  await verifyGitWindow()
  await verifyGitCompression()
}

async function verifyFunctionalMinimap() {
  const failures = []
  for (const [name, test] of [
    ['普通键入与插行保留未改缩印，只重拍受编辑或结构影响的块', verifyEditsKeepOtherSnapshots],
    ['按下和松开 Ctrl 均保留已绘制的正文快照与离屏缩印', verifyModifierKeepsSnapshots],
    ['Live 与 Reading 中内置 Callout 的底色在正文快照和离屏缩印内可见', verifyDefaultCalloutPaint],
    ['列表内 Callout 正文及离屏缩印实绘，保留完整源区间', () => verifyDefaultCalloutPaint('tight')],
    ['松列表内 Callout 跨段落空行保留列表上下文', () => verifyDefaultCalloutPaint('loose')],
    ['Live 离屏 Callout 沿用折叠态，不绘制收起的正文', verifyOffscreenCalloutFold],
    ['缓存的离屏 Callout 切换折叠后重拍，标题继续可见', verifyCachedCalloutFold],
    ['Callout 的不重复窄色条不被铺成满幅底色', verifyPartialCalloutBackground],
    ['跨 CSS 媒体查询时画布底色与富块快照都更新，期间保留旧图', verifyResponsivePalette],
    ['滚出正文的 Callout 保留离屏重拍资格，跨媒体查询仍跟随颜色', () => verifyResponsivePalette(true)],
    ['等价 px / rem 的缩印比例一致，不受首块自定义宽度影响', verifyReadingRelativeColumnWidth],
    ['正文在空闲采样前缩短：旧窗口失效，新代码块正常绘制', verifySnapshotAfterDocumentShrink],
    ['正文文字在折行采样中缩短：中止旧快照，重拍新布局', verifySnapshotWhileTextShrinks],
    ['前块撑高使采样中的分式平移：同帧核验两条公式的完整墨迹', verifySnapshotWhileBlockMoves],
    ['点击缩印期间替换正文不读取旧行号，下一帧仍可跳转', verifyClickDuringDocumentShrink],
    ['点击缩印期间折叠目标不消费旧动画帧的行位置', verifyClickDuringFold],
    ['Live 跳到未挂载的第 215 行：短段落，实测居中且光标不动', () => verifyDistantLiveJump(false)],
    ['Live 跳到未挂载的第 215 行：长折行，实测居中且光标不动', () => verifyDistantLiveJump(true)],
    ['Live 富块以重挂后的实测块内比例居中；滚轮优先于补偿', verifyRenderedLiveJump],
    ['Reading 小表格实绘尾行；超预算重拍不能覆盖旧快照', () => verifySnapshotBudget(3)],
    ['Reading 超预算表格保留尾部底图，不缓存残图、不重复采样', () => verifySnapshotBudget(46)],
    ['Reading 字符预算：100 字符的尾行实绘，超限重拍保留完整快照', () => verifySnapshotTextBudget(100)],
    ['Reading 字符预算：恰好 12,000 字符仍完整，追加可见文字才拒绝', () => verifySnapshotTextBudget(12_000)],
    ['Reading 字符预算：12,100 字符不覆盖尾部底图，相同签名不重拍', () => verifySnapshotTextBudget(12_100)],
  ]) {
    try {
      await test()
      pass(name)
    } catch (error) {
      console.error('[FAIL]', finishScenario(name, 'failed'), error)
      failures.push(error)
    }
  }
  if (failures.length) throw new AggregateError(failures, 'Minimap regressions')
  await verifySplitMinimapModes()
  pass('双开关跨模式立即改变地图、正文竖条和查找锚点；关闭模式暂停采样')
  const page = await editorPage(DOC)
  const map = page.locator(mapSelector)
  const canvas = page.locator(canvasSelector)
  const resizer = page.locator('.vsidian-minimap-resizer')
  const slider = page.locator('.vsidian-minimap-slider')
  const thumb = page.locator('.vsidian-minimap-scrollbar-thumb')
  const live = page.locator(liveSelector)
  const reading = page.locator(readingSelector)
  const layout = (isReading = false) => page.evaluate(({ selector, isReading }) => {
    const scroll = document.querySelector(selector)
    const column = isReading ? scroll.querySelector('.vsidian-reading-paragraph') : scroll.querySelector('.cm-content')
    const rect = sel => document.querySelector(sel).getBoundingClientRect().toJSON()
    const box = scroll.getBoundingClientRect()
    return { map: rect('.vsidian-minimap'), main: rect('.vsidian-main'), body: box.toJSON(), column: column.getBoundingClientRect().toJSON(),
      vertical: scroll.offsetWidth - scroll.clientWidth, horizontal: scroll.offsetHeight - scroll.clientHeight,
      bodyInterior: scroll.clientWidth - parseFloat(getComputedStyle(scroll).paddingLeft) - parseFloat(getComputedStyle(scroll).paddingRight) }
  }, { selector: isReading ? readingSelector : liveSelector, isReading })
  const scrollTop = surface => surface.evaluate(el => el.scrollTop)
  const scrollToHead = async (surface) => {
    await surface.evaluate(el => { el.scrollTop = 0 })
    await settle(page)
  }

  const wheelOverMap = async (surface, dy) => {
    await page.evaluate(selector => {
      window.minimapWheelDelta = null
      document.querySelector(selector).addEventListener('wheel', event => {
        window.minimapWheelDelta = event.deltaY
      }, { once: true, capture: true, passive: true })
    }, mapSelector)
    const before = await scrollTop(surface)
    await page.mouse.wheel(0, dy)
    await page.waitForFunction(() => window.minimapWheelDelta > 0)
    await settle(page)
    const actualWheel = await page.evaluate(() => window.minimapWheelDelta)
    const scrolled = (await scrollTop(surface)) - before
    // Chromium 在 DPR=2 可将注入的物理增量折为 CSS px；验证正文收到实际事件增量。
    assert.ok(scrolled > 0)
    within(scrolled, actualWheel, 3)
  }

  await canvas.waitFor()
  await settle(page)
  const original = await layout()
  const initial = await probe(page)
  within(original.map.width, 100)
  within(original.body.width, original.main.width - original.map.width)
  within(original.column.width, original.bodyInterior)
  within(original.map.left, original.body.right)
  assert.equal(original.vertical, 0)
  assert.ok(initial.visible && initial.inkPixels > 1000 && initial.sliderPainted && initial.sampleInk !== 0)
  assert.ok(initial.lastSourceLine - initial.firstSourceLine + 1 <= 449)
  assert.equal(await map.locator('*').count() + 1, 9)
  assert.deepEqual(await canvas.evaluate(el => [el.width, el.height]),
    await canvas.evaluate(el => [el.clientWidth * devicePixelRatio, el.clientHeight * devicePixelRatio]))
  pass('默认占位、铺满正文、低 DOM、DPR 与绘制层探针')

  await set(page, { 'editor.readableLineWidth': 600 })
  await settle(page)
  let geometry = await layout()
  within(geometry.column.width, 600)
  within((geometry.column.left + geometry.column.right) / 2, (geometry.body.left + geometry.body.right) / 2, 2)
  await mode(page, 'reading')
  geometry = await layout(true)
  within(geometry.column.width, 600)
  within((geometry.column.left + geometry.column.right) / 2, (geometry.body.left + geometry.body.right) / 2, 2)
  assert.equal(geometry.vertical, 0)
  assert.equal((await probe(page)).cursorPixels, 0)
  await set(page, { 'editor.minimapLive': false, 'editor.minimapReading': false, 'editor.readableLineWidth': 0 })
  await canvas.waitFor({ state: 'hidden' })
  geometry = await layout(true)
  within(geometry.body.width, geometry.main.width - 9)
  within(geometry.column.width, geometry.bodyInterior, 2)
  assert.equal(geometry.vertical, 0)
  await mode(page, 'live')
  geometry = await layout()
  assert.equal(geometry.vertical, 0)
  within(geometry.body.width, geometry.main.width - 9)
  await set(page, { 'editor.minimapLive': true, 'editor.minimapReading': true })
  await canvas.waitFor()
  pass('双模式限宽居中、关闭地图后保留 9px 自绘滚条')

  const wide = await page.addStyleTag({ content: '#app .vsidian-view-live .cm-content { min-width: 1400px; }' })
  await settle(page)
  assert.equal((await layout()).vertical, 0)
  assert.equal((await layout()).horizontal, 12)
  assert.ok(await live.evaluate(el => { el.scrollLeft = 60; return el.scrollLeft >= 59 }))
  await wide.evaluate(el => el.remove())
  await settle(page)
  pass('Live 原生横条保留高度且可滚')

  await page.locator('.vsidian-sidebar-toggle').click()
  await page.waitForFunction(() => document.querySelector('.vsidian-sidebar').getBoundingClientRect().width >= 279)
  geometry = await layout()
  assert.ok(geometry.map.right < original.map.right - 250)
  within(geometry.map.right, geometry.main.right)
  await page.setViewportSize({ width: 609, height: 830 })
  await canvas.waitFor({ state: 'hidden' })
  assert.equal((await layout()).vertical, 0)
  await page.locator('.vsidian-sidebar-toggle').click()
  await canvas.waitFor()
  await page.waitForFunction(() => document.querySelector('.vsidian-sidebar').getBoundingClientRect().width === 0)
  await page.setViewportSize({ width: 359, height: 830 })
  await canvas.waitFor({ state: 'hidden' })
  await page.setViewportSize({ width: 360, height: 830 })
  await canvas.waitFor()
  within((await layout()).body.width, 260)
  await page.setViewportSize({ width: 1320, height: 830 })
  await settle(page)
  pass('大纲栏动画及 259/260px 剩余宽度边界')

  await set(page, { 'editor.readableLineWidth': 760 })
  await page.evaluate(() => window.minimapFixture.cursor(3))
  await scrollToHead(live)
  await page.mouse.move(50, 110)
  await settle(page)
  const light = await probe(page)
  assert.ok(light.inkPixels > 1000 && light.cursorPixels > 0)
  await capture(page, 'light')
  await switchTheme(page, 'dark')
  await settle(page)
  const dark = await probe(page)
  assert.ok(dark.inkPixels > 1000 && dark.sampleInk !== 0)
  assert.notEqual(light.sampleInk, dark.sampleInk, 'ordinary ink really changes RGB across themes')
  assert.notEqual(light.sliderColor, dark.sliderColor)
  await capture(page, 'dark')
  const sliderPoint = await slider.boundingBox()
  await page.mouse.move(sliderPoint.x + 30, sliderPoint.y + sliderPoint.height / 2)
  const hovered = await probe(page)
  assert.ok(hovered.sliderPainted)
  assert.notEqual(hovered.sliderColor, dark.sliderColor)
  const parseAlpha = color => +(color.match(/\/\s*([\d.]+)\s*\)/)?.[1] ?? color.match(/^rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)/)?.[1] ?? 1)
  assert.ok(parseAlpha(hovered.sliderColor) > parseAlpha(dark.sliderColor))
  pass('明暗实际像素、常驻滑块和悬停加深；产出四张截图')

  await page.evaluate(() => window.minimapFixture.snippet(
    '.vsidian-minimap { --vsidian-minimap-width: 130px; --vsidian-minimap-background: rgb(60, 65, 72); ' +
    '--vsidian-minimap-border: rgb(20, 153, 136); --vsidian-heading-color-1: rgb(238, 154, 100); }'))
  await page.waitForFunction(() => document.querySelector('.vsidian-minimap').getBoundingClientRect().width === 130)
  await settle(page)
  assert.equal(await resizer.evaluate(el => getComputedStyle(el).borderLeftColor), 'rgb(20, 153, 136)')
  assert.equal(await canvas.evaluate(el => [...el.getContext('2d').getImageData(0, 0, 1, 1).data].join(',')), '60,65,72,255')
  assert.ok(await canvas.evaluate((el, y) => {
    const scale = el.width / el.getBoundingClientRect().width
    const data = el.getContext('2d').getImageData(0, Math.max(0, Math.floor(y * scale)), el.width, 8).data
    for (let i = 0; i < data.length; i += 4) if (data[i] > 200 && data[i + 1] > 130 && data[i + 2] < 120) return true
    return false
  }, (await probe(page)).renderedSpans.find(span => span.fromLine === 1)?.y ?? 0), 'heading accent comes from the scoped heading variable')
  await page.evaluate(() => window.minimapFixture.snippet(null))
  await page.waitForFunction(() => document.querySelector('.vsidian-minimap').getBoundingClientRect().width === 100)
  await settle(page)
  pass('CSS 片段播种地图宽度、边线色、背景和同源 H1 色，撤链恢复')

  await page.evaluate(() => window.minimapFixture.cursor(3))
  await page.keyboard.press('Control+f')
  const input = page.locator('.vsidian-find-input')
  await input.fill('tideline')
  await settle(page)
  const find = page.locator('.vsidian-find-open')
  const findRect = await find.boundingBox()
  geometry = await layout()
  within(findRect.x + findRect.width, geometry.column.right, 2)
  assert.ok(findRect.x + findRect.width < geometry.map.left)
  const found = await probe(page)
  assert.ok(found.findPixels > 0 && found.cursorPixels > 0)
  assert.ok(await canvas.evaluate(el => {
    const data = el.getContext('2d').getImageData(el.width - 5, 0, 4, el.height).data
    for (let i = 0; i < data.length; i += 4) {
      if (data[i] > data[i + 1] && data[i + 1] > data[i + 2] && data[i] - data[i + 2] > 80) return true
    }
    return false
  }), 'find indicator must paint actual orange/gold pixels near the outer edge')
  await mode(page, 'reading')
  assert.ok((await probe(page)).findPixels > 0 && (await probe(page)).cursorPixels === 0)
  await page.locator('.vsidian-find-input').focus()
  await page.keyboard.press('Escape')
  await settle(page)
  assert.equal((await probe(page)).findPixels, 0)
  await mode(page, 'live')
  await page.evaluate(() => window.minimapFixture.cursor(13))
  await settle(page)
  const caretRow = await canvas.evaluate(el => {
    const data = el.getContext('2d').getImageData(2, 0, 1, el.height).data
    for (let i = 0; i < data.length; i += 4) if (data[i + 2] - data[i] > 50 && data[i + 2] > 180) return i / 4 / 2
    return -1
  })
  within(caretRow, mapYFor(await probe(page), 13, 0), 1.5)
  pass('查找面板贴正文、命中实绘与退场、双模式查找和光标行重新绘制')

  await scrollToHead(live)
  const mapBox = await canvas.boundingBox()
  await page.mouse.click(mapBox.x + 30, mapBox.y + mapYFor(await probe(page), target))
  await settle(page)
  const lineRect = await page.evaluate(n => window.minimapFixture.lineRect(n), target)
  const liveBox = await live.boundingBox()
  assert.ok(lineRect)
  within((lineRect.top + lineRect.bottom) / 2, liveBox.y + liveBox.height / 2, 2)
  const sb = await slider.boundingBox()
  const before = await scrollTop(live)
  await page.mouse.move(sb.x + 30, sb.y + sb.height / 2)
  await page.mouse.down()
  await page.mouse.move(sb.x + 30, Math.min(sb.y + sb.height / 2 + 180, 795), { steps: 5 })
  assert.ok(await scrollTop(live) > before + 80, 'body scrolls before releasing the viewport slider')
  await page.mouse.up()
  await scrollToHead(live)
  await page.mouse.move(mapBox.x + 35, mapBox.y + 320)
  await wheelOverMap(live, 160)
  await scrollToHead(live)
  const rail = await thumb.boundingBox()
  await page.mouse.move(rail.x + rail.width / 2, rail.y + rail.height / 2)
  await page.mouse.down()
  await page.mouse.move(rail.x + rail.width / 2, 400, { steps: 6 })
  assert.ok(await scrollTop(live) > 500, 'body scrolls while right scrollbar thumb is held')
  await page.mouse.up()
  await page.locator('.vsidian-minimap-scrollbar').click({ position: { x: 5, y: 680 } })
  assert.ok(await scrollTop(live) > 1400, 'scroll track click scrolls the body')
  pass('Live 跳转居中、视口滑块实时拖动、竖轨拖动与点击、滚轮')

  await mode(page, 'reading')
  await scrollToHead(reading)
  await page.mouse.click(mapBox.x + 30, mapBox.y + mapYFor(await probe(page), target))
  await settle(page)
  const paragraph = reading.locator('.vsidian-reading-paragraph').filter({ hasText: /^Station 21:/ })
  const hitRect = await paragraph.boundingBox()
  const readingBox = await reading.boundingBox()
  assert.ok(hitRect)
  within(hitRect.y + hitRect.height / 2, readingBox.y + readingBox.height / 2, 35)
  await page.mouse.move(mapBox.x + 35, mapBox.y + 300)
  await wheelOverMap(reading, 120)
  await scrollToHead(reading)
  await page.mouse.move(mapBox.x + 35, mapBox.y + 300)
  await page.mouse.down()
  const grabbed = await scrollTop(reading)
  await page.mouse.move(mapBox.x + 35, mapBox.y + 500, { steps: 6 })
  assert.ok(await scrollTop(reading) > grabbed + 40, 'drag can start outside the viewport slider')
  await page.mouse.up()
  assert.ok((await probe(page)).visible)
  pass('Reading 真实块居中、滚轮、任意位置起拖与切模式同步')

  const widthMessages = () => page.evaluate(() => window.minimapFixture.sent().filter(m => m.kind === 'minimap.width.set').map(m => m.width))
  await page.mouse.move(50, 110)
  await scrollToHead(reading)
  const zoom100 = await measureZoomPaint(page)
  const shot100 = await captureMapTop(page, map)
  const resizeBox = await resizer.boundingBox()
  assert.equal(await resizer.getAttribute('role'), 'separator')
  assert.equal(await resizer.getAttribute('aria-orientation'), 'vertical')
  assert.equal(await resizer.getAttribute('aria-valuemin'), '60')
  assert.equal(await resizer.getAttribute('aria-valuemax'), '200')
  assert.equal(await resizer.getAttribute('title'), null)
  assert.ok(await resizer.getAttribute('data-tooltip'))
  await page.mouse.move(resizeBox.x + 4, 220)
  await page.mouse.down()
  await page.mouse.move(resizeBox.x - 160, 220, { steps: 5 })
  await settle(page)
  within((await map.boundingBox()).width, 200)
  assert.deepEqual(await widthMessages(), [])
  const zoom200 = await measureZoomPaint(page)
  assert.ok(zoom100.inkWidth > 0 && zoom100.inkHeight > 1)
  assert.ok(zoom200.inkWidth > 0 && zoom200.inkHeight > 1)
  const zoomRatio = zoom200.canvasWidth / zoom100.canvasWidth
  console.log('[zoom] ' + JSON.stringify({ zoom100, zoom200, zoomRatio }))
  within(zoom200.sliderHeight, zoom100.sliderHeight * zoomRatio)
  within(zoom200.inkWidth, zoom100.inkWidth * zoomRatio, 2)
  within(zoom200.inkHeight, zoom100.inkHeight * zoomRatio)
  assert.equal(zoom100.canvasWidth, 91)
  assert.equal(zoom200.canvasWidth, 191)
  await page.mouse.up()
  assert.deepEqual(await widthMessages(), [200])
  await page.mouse.move(50, 110)
  await settle(page)
  const shot200 = await captureMapTop(page, map)
  await captureZoomComparison(page, [shot100, shot200], zoomRatio)

  const wideBox = await canvas.boundingBox()
  await page.mouse.click(wideBox.x + 30, wideBox.y + mapYFor(await probe(page), target))
  await settle(page)
  const zoomedHit = await paragraph.boundingBox()
  assert.ok(zoomedHit)
  within(zoomedHit.y + zoomedHit.height / 2, readingBox.y + readingBox.height / 2, 35)
  pass('从 100px 拖至 200px：滑块与单行像素等比放大，缩放后点击仍准确居中')

  const wider = await resizer.boundingBox()
  await page.mouse.move(wider.x + 4, 220)
  await page.mouse.down()
  await page.mouse.move(wider.x + 165, 220, { steps: 6 })
  await settle(page)
  within((await map.boundingBox()).width, 60)
  await page.mouse.up()
  await resizer.dblclick({ position: { x: 4, y: 200 } })
  await settle(page)
  assert.deepEqual(await widthMessages(), [200, 60, 100])
  assert.equal(await resizer.getAttribute('aria-valuenow'), '100')
  await resizer.press('ArrowLeft')
  await resizer.press('ArrowRight')
  await settle(page)
  assert.deepEqual(await widthMessages(), [200, 60, 100, 110, 100])
  assert.equal(await resizer.getAttribute('aria-valuenow'), '100')
  await set(page, { 'editor.minimapWidth': 150 })
  await settle(page)
  within((await map.boundingBox()).width, 150)
  await set(page, { 'editor.minimapWidth': 100 })
  await mode(page, 'live')
  await page.evaluate(() => { window.minimapFixture.bindToggle(); window.minimapFixture.focus() })
  await page.keyboard.press('Control+Alt+m')
  assert.ok(await page.evaluate(() => window.minimapFixture.sent().some(m => m.kind === 'keybindings.execute' && m.id === 'toggleMinimap')))
  pass('分隔条双边钳制、释放单次出站、双击复位、方向键、外部回推与命令键路由')

  await scrollToHead(live)
  assert.equal((await probe(page)).visibleLines, totalLines)
  await live.locator('.callout-fold[data-callout-fold="+"]').first().click()
  await settle(page)
  assert.equal((await probe(page)).visibleLines, totalLines - 2)
  const title = lines.indexOf('## A short baseline') + 1
  const afterTitle = lines.indexOf('## Observation log') + 1
  await page.evaluate(n => { window.minimapFixture.cursor(n); window.minimapFixture.foldTitle() }, title)
  await settle(page)
  const hiddenByTitle = afterTitle - title - 1
  assert.equal((await probe(page)).visibleLines, totalLines - 2 - hiddenByTitle)
  await mode(page, 'reading')
  assert.equal((await probe(page)).visibleLines, totalLines - 2 - hiddenByTitle)
  await reading.locator('.callout-fold[data-callout-fold="+"]').first().click()
  await settle(page)
  assert.equal((await probe(page)).visibleLines, totalLines - hiddenByTitle)
  const foldedTitle = reading.locator('.vsidian-reading-fold-collapsed').filter({ hasText: 'A short baseline' })
  await foldedTitle.locator('.vsidian-reading-fold-arrow').click()
  await settle(page)
  assert.equal((await probe(page)).visibleLines, totalLines)
  assert.ok((await probe(page)).inkPixels > 1000)
  pass('标题与 Callout 折叠投影、跨模式共享、阅读端真实点击展开')

  await mode(page, 'live')
  await scrollToHead(live)
  await page.evaluate(() => window.minimapFixture.specimen(3))
  await page.locator('[data-specimen]').waitFor()
  await page.waitForFunction(selector => {
    const c = document.querySelector(selector)
    const rgba = c.getContext('2d').getImageData(0, 0, c.width, c.height).data
    const colors = [[25, 111, 103], [247, 125, 53], [182, 97, 223]]
    const counts = [0, 0, 0]
    for (let i = 0; i < rgba.length; i += 4) {
      for (let j = 0; j < colors.length; j++) {
        if (colors[j].every((v, k) => Math.abs(v - rgba[i + k]) <= 3)) counts[j]++
      }
    }
    return counts.every(n => n > 20)
  }, canvasSelector, { timeout: 2500 })
  await page.locator('[data-specimen] rect').evaluate(el => el.setAttribute('fill', 'rgb(243,49,138)'))
  const snippetSpan = await spanAt(page, 3, 'mounted')
  await page.waitForFunction(({ y, height }) => {
    const c = document.querySelector('.vsidian-minimap-canvas')
    const scale = c.width / c.getBoundingClientRect().width
    const data = c.getContext('2d').getImageData(0, Math.max(0, Math.floor(y * scale)), c.width, Math.ceil(height * scale)).data
    for (let i = 0; i < data.length; i += 4) if (data[i] === 243 && data[i + 1] === 49 && data[i + 2] === 138) return true
    return false
  }, snippetSpan)
  await page.evaluate(() => window.minimapFixture.cursor(3))
  await page.keyboard.press('Control+f')
  await page.locator('.vsidian-find-input').fill('northern shore')
  await settle(page)
  const snapshotMarks = await probe(page)
  assert.ok(snapshotMarks.findPixels > 0 && snapshotMarks.cursorPixels > 0)
  await page.keyboard.press('Escape')
  pass('未知 CM6 块的实绘与异步重拍，查找和光标标记覆盖位图')

  const richLines = [
    '# Signal notebook', '', 'A rendered map of the same page, including blocks you can build yourself.', '',
    ...GRAPH, '', EQUATION, '', ...FRACTION, '',
    '> [!note]- Observation', '> The overview follows this physical height.', '> Hidden details return when expanded.', '',
    '| Phase | State |', '| --- | --- |', '| Paint | Ready |', '| Capture | Active |', '',
    `<img src="${fixtureUrl('/picture.svg')}" width="256" height="64" alt="Wave chart">`, '',
    '~~~ts', 'const state = { source: "document", scale: 0.14 }', '~~~', '',
    'Custom view anchor', '',
  ]
  const rich = await editorPage(richLines.join('\n'), { width: 1320, height: 1010 })
  const richLine = (match) => richLines.findIndex(s => s.startsWith(match)) + 1
  await set(rich, { 'editor.readableLineWidth': 690 })
  await mode(rich, 'reading')
  const textView = rich.locator(readingSelector)
  await textView.locator('.vsidian-mermaid svg').waitFor()
  await textView.locator('.katex-html').nth(1).waitFor()
  await rich.evaluate(async () => { await document.fonts.ready })
  await rich.waitForFunction(() => document.querySelector('.vsidian-editor-row img[alt="Wave chart"]')?.naturalWidth > 0)
  assert.equal(await rich.evaluate(line => window.minimapFixture.readingSpecimen(line), richLine('Custom view')), true)
  await rich.mouse.move(20, 40)
  const graphicLine = richLine('~~~mermaid')
  const equationLine = richLine('$$ y_')
  const realFractionLine = richLines.indexOf(FRACTION[0]) + 1
  const callLine = richLine('> [!note]')
  const folded = await spanAt(rich, callLine, 'mounted')
  const table = await spanAt(rich, richLine('| Phase'), 'mounted')
  await spanAt(rich, richLine('~~~ts'), 'mounted')
  // 前块补图会改变后续所有 y。按源码行同帧读取位置与像素，不等墨迹达标才返回。
  const diagramBand = mountedBand(graphicLine, 'diagram')
  const equationBand = name => mountedBand(equationLine, name === 'dark' ? 'dark-text' : 'light-text')
  const [diagramInk, imageInk, formulaInk, fractionInk, customInk] = await sampleBands(rich, [
    diagramBand, mountedBand(richLine('<img'), [25, 109, 190]), equationBand('light'),
    mountedBand(realFractionLine, 'light-text'), mountedBand(richLine('Custom view'), [247, 125, 53]),
  ])
  const diagram = diagramInk.span
  const mapCss = (await rich.locator(canvasSelector).boundingBox()).width
  const renderedBody = await textView.locator('.vsidian-reading-block').filter({ has: rich.locator('.vsidian-mermaid svg') }).boundingBox()
  within(diagram.naturalHeight, renderedBody.height, 1)
  within(diagram.height, renderedBody.height * mapCss / diagram.columnWidth, 0.25)
  assert.ok(diagram.height > 12 && table.height > 8 && folded.height < table.height)
  assert.ok(diagramInk.count > 30 && diagramInk.inkHeight > 3, JSON.stringify(diagramInk))
  assert.ok(imageInk.count > 30, JSON.stringify(imageInk))
  assert.equal(formulaInk.span.toLine, equationLine)
  assert.equal(fractionInk.span.toLine, realFractionLine + 2)
  console.log('[formula ink]', JSON.stringify({ formulaInk, fractionInk }))
  checkFormula(formulaInk)
  checkFormula(fractionInk)
  assert.ok(fractionInk.inkHeight >= 5, 'fraction has separate vertically stacked ink')
  assert.ok(customInk.count > 30)
  const foldedCount = (await probe(rich)).visibleLines
  await textView.locator('.callout-fold').first().click()
  await rich.waitForFunction(({ line, height }) => window.minimapFixture.paint().renderedSpans.some(
    s => s.fromLine === line && s.height > height * 1.3), { line: callLine, height: folded.height })
  assert.equal((await probe(rich)).visibleLines, foldedCount + 2)
  await textView.locator('.callout-fold').first().click()
  await rich.waitForFunction(({ line, height }) => window.minimapFixture.paint().renderedSpans.some(
    s => s.fromLine === line && Math.abs(s.height - height) < 0.25), { line: callLine, height: folded.height })
  pass('真实 SVG 流程图、单行公式与分式、图片、表格、代码和 Callout 物理高度')

  for (const name of ['light', 'dark']) {
    await set(rich, { 'editor.minimapWidth': 100 })
    await switchTheme(rich, name)
    await rich.evaluate(async () => { await document.fonts.ready })
    await settle(rich)
    await spanAt(rich, richLine('Custom view'), 'mounted')
    const [ink100, math100] = await sampleBands(rich, [diagramBand, equationBand(name)])
    checkFormula(math100)
    assert.ok(ink100.count > 30)
    const richMap = rich.locator(mapSelector)
    const full = (await rich.screenshot()).toString('base64')
    const crop = async () => {
      const { x, y, width } = await richMap.boundingBox()
      return (await rich.screenshot({ clip: { x, y, width, height: 236 } })).toString('base64')
    }
    const small = await crop()
    const grip = await rich.locator('.vsidian-minimap-resizer').boundingBox()
    await rich.mouse.move(grip.x + 4, 150)
    await rich.mouse.down()
    await rich.mouse.move(grip.x - 104, 150)
    await settle(rich)
    const [ink200, math200] = await sampleBands(rich, [diagramBand, equationBand(name)])
    within(ink200.span.height / ink100.span.height, 191 / 91, 0.05)
    within(math200.span.height / math100.span.height, 191 / 91, 0.05)
    assert.ok(ink200.count > 3 * ink100.count && ink200.inkHeight > 1.6 * ink100.inkHeight)
    checkFormula(math200)
    await rich.mouse.up()
    await rich.mouse.move(20, 40)
    await settle(rich)
    await gallery(rich, name, [full, small, await crop()])
  }
  pass('宽度 100→200px 的渲染位图实绘等比放大，明暗对照图')

  const remoteLines = [...Array.from({ length: 79 }, (_, i) => 'Plain survey entry ' + i),
    ...GRAPH, '', ...FRACTION, '',
    '~~~python', 'def estimate(signal):', '    return signal / 3', '~~~', '',
    '| Sensor | Reading |', '| --- | ---: |', '| Flux | 42 |', '',
    '> [!note] Distant checkpoint', '> Record the baseline.', '',
    '<picture><source srcset="./stage-picture.svg 1x"><img src="./stage-picture.svg" width="256" height="64" alt="Wave chart"></picture>',
    '', ...Array.from({ length: 765 }, () => 'An ordinary note line.'),
    ...GRAPH.map(s => s.replaceAll('Source', 'Do not pre-render'))]
  const remoteLine = prefix => remoteLines.findIndex(line => line.startsWith(prefix)) + 1
  const stageInk = {
    light: { code: [225, 216, 235], table: [201, 224, 216], callout: [233, 219, 204] },
    dark: { code: [49, 58, 80], table: [43, 74, 70], callout: [73, 59, 51] },
  }
  const themeRules = name => {
    const { code, table, callout } = stageInk[name]
    const body = 'body.vscode-' + name + ' #app'
    return [
      body + ' { --vsidian-code-card-background: var(--stage-code-' + name + '); }',
      body + ' .vsidian-editor-row :is(th,td) { background-color: rgb(' + table + '); }',
      body + ' .vsidian-editor-row .callout { background: rgb(' + callout + '); }',
    ].join('\n')
  }
  const distant = await editorPage(remoteLines.join('\n'), { width: 1000, height: 590 }, 2, async page => {
    const css = Object.keys(stageInk).map(themeRules).join('\n')
    await page.route(fixtureUrl('/stage.css'), route => route.fulfill({ contentType: 'text/css', body: css }))
    await page.addStyleTag({ url: fixtureUrl('/stage.css') })
    await page.addStyleTag({ content: ':root{' + Object.entries(stageInk).map(([name, { code }]) =>
      '--stage-code-' + name + ':rgb(' + code + ')').join(';') + '}' })
    await set(page, { 'editor.readableLineWidth': 730, 'editor.minimapWidth': 200 })
  })
  let mounts = 0
  for (const name of ['light', 'dark']) {
    await switchTheme(distant, name)
    await settle(distant)
    const [diagramInk, formulaInk] = await sampleBands(distant, [
      { area: { line: 80, origin: 'preview' }, color: 'diagram' },
      { area: { line: 90, origin: 'preview' }, color: name + '-text' },
    ])
    assert.ok(diagramInk.count > 20, name + ' offscreen Mermaid diagram pixels: ' + diagramInk.count)
    assert.ok(formulaInk.count > 10 && formulaInk.x0 > formulaInk.width * 0.15 &&
      formulaInk.x1 < formulaInk.width * 0.85, 'typeset ink is centered in the offscreen bitmap: ' + JSON.stringify(formulaInk))
    for (const [kind, prefix] of [['code', '~~~python'], ['table', '| Sensor'], ['callout', '> [!note]']]) {
      const line = remoteLine(prefix)
      const ink = await sampleBand(distant, { line, origin: 'preview' }, stageInk[name][kind])
      assert.ok(ink.count > 70, name + ' linked stylesheet reaches the isolated ' + kind + ' bitmap: ' + JSON.stringify(ink))
    }
    const image = await sampleBand(distant, { line: remoteLine('<picture>'), origin: 'preview' }, [25, 109, 190])
    assert.ok(image.count > 50, 'resolved relative picture paints')
    assert.equal(await distant.locator('.cm-content .vsidian-mermaid svg').count(), 0, 'not mounted in the body')
    await distant.waitForFunction(() => !document.querySelector('[data-vsidian-minimap-stage]'))
    const distantPaint = await probe(distant)
    assert.ok(distantPaint.previewMounts - mounts <= 10)
    mounts = distantPaint.previewMounts
    assert.ok(distantPaint.renderedSpans.every(span => span.fromLine < 800))
    await distant.screenshot({ scale: 'css', quality: 80, type: 'jpeg',
      path: path.join(evidence, 'stage-isolation-' + name + '-preview.jpg') })
  }
  const assets = await distant.evaluate(() => window.minimapFixture.sent())
  assert.ok(assets.some(m => m.kind === 'htmlResource.request' && m.url === './stage-picture.svg'))
  assert.ok(!assets.some(m => m.kind === 'image.request'), 'stage must not register main image slots')
  pass('源行 80 屏外图形与公式、明暗片段下的代码卡/表格/Callout 实绘、只读图片与舞台释放')

  await verifyPlainTyping(process.env.VSIDIAN_TEST_BROWSER_GROUP !== 'core')

  // 极端样本只验证窗口绘制边界，不把正文全文编辑和 CPU 人工限速叠进这项回归。
  for (const [name, label, plain] of [
    ['100k-lines', '十万行', plainLines(100_000)],
    ['120k-single-line', '十二万字单行', 'notebook'.repeat(15_000)],
  ]) {
    console.log('[START] ' + label + '画布首绘')
    const perf = await editorPage(plain, { width: 1160, height: 720 }, 1)
    try {
      await perf.waitForFunction(() => window.minimapFixture.paint()?.inkPixels > 0)
      const first = await probe(perf)
      assert.ok(first.rasterMs < 30, 'bounded first frame paint: ' + first.rasterMs)
      pass(label + '画布首绘')

      const times = []
      for (const top of [2000, 10000, 800000, 3000000]) {
        await perf.locator(liveSelector).evaluate((el, y) => { el.scrollTop = y }, top)
        await settle(perf)
        const p = await probe(perf)
        assert.ok(p.inkPixels > 0 && p.lastSourceLine - p.firstSourceLine < 449)
        assert.equal(p.previewMounts, 0)
        assert.equal(p.mountedCaptures, 0, name + ' must not capture layout-only placeholders: ' + JSON.stringify(p.renderedSpans))
        times.push(p.rasterMs)
      }
      assert.ok(times.every(ms => ms < 30), 'bounded scroll frame paint: ' + times)
      console.log('[minimap perf]', name, 'raster first / scroll (ms)', first.rasterMs.toFixed(2), times.map(ms => ms.toFixed(2)).join(', '))
    } finally {
      await perf.close()
    }
    pass(label + '滚动：绘制窗口有界，零缩印采样')
  }

  await verifyDenseOffscreen()
  pass('密集富块持续预渲染、跨行号宽度变化保留整块并核验实绘')
}

try {
  fixture = await startFixtureScriptServer(bundle)
  if (process.env.VSIDIAN_TEST_MINIMAP_GIT === '1') await verifyGitMinimap()
  else if (isolatedSlowDense) {
    await verifyDenseOffscreen()
    pass('慢 CPU 下密集富块持续预渲染、保留整块并核验实绘')
  } else if (isolatedTyping) await verifyPlainTyping(true)
  else {
    await verifyForcedColorScrollbars()
    await verifyNativeScrollbars()
    if (!isolatedScrollbars) {
      await verifyGitMinimap()
      await verifyFunctionalMinimap()
    }
  }
  assert.deepEqual(errors, [])
  pass('零页面异常')
} finally {
  try { await browser.close() } finally { await fixture?.close() }
}
console.log('minimap: ' + passed + ' groups passed, 0 failed')
