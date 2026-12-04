// 界面域公开样式契约浏览器回归（#133）：真实 Chromium 布局 + 生产控制器 +
// 产物 CSS + probe.css（chrome 探针规则按 vsidian 稳定类名书写）。覆盖：
// - chrome 探针双视图命中（live 作用域 + 大纲侧栏常驻；reading 作用域在
//   阅读模式采集）与 live↔reading 往返重挂载后复验；
// - 明暗主题（body.vscode-dark / vscode-light 切换）探针保持命中；
// - 片段注入（webview 内 <style>，真实片段等效）驱动 chrome 可见颜色
//   （公式 KaTeX / 卡片标签 / tok token / 大纲层级色——用户片段实际
//   改变目标可见属性的浏览器侧证据）。
import assert from 'node:assert/strict'
import path from 'node:path'
import { readFileSync } from 'node:fs'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { build, artifactPath, chromium } from './runtime.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

const output = artifactPath(root, 'chrome-contract/main.js')
await build({ entryPoints: [path.join(root, 'test/browser/chromeContractFixture.ts')],
  bundle: true, outfile: output, format: 'iife',
  loader: { '.svg': 'file' }, assetNames: 'assets/[name]' })
const tableOut = artifactPath(root, 'chrome-contract/contract.mjs')
await build({ entryPoints: [path.join(root, 'src/shared/chromeContract.ts')],
  bundle: true, outfile: tableOut, format: 'esm', platform: 'node' })
const { CHROME_CONTRACT_PROBES } = await import(pathToFileURL(tableOut).href)

async function checkStartupStyles(browser) {
  const entry = artifactPath(root, 'chrome-contract/editor-startup.js')
  await build({ entryPoints: [path.join(root, 'src/webview/main.ts')], bundle: true,
    outfile: entry, format: 'esm', target: 'chrome114',
    loader: { '.svg': 'file', '.woff2': 'file', '.woff': 'file', '.ttf': 'file' } })
  const assets = new Map([
    ['/main.css', ['text/css', readFileSync(entry.replace(/\.js$/, '.css'))]],
    ['/css-contract-probe.css', ['text/css', readFileSync(path.join(root, 'media/css-contract-probe.css'))]],
    ['/main.js', ['text/javascript', readFileSync(entry)]],
  ])
  const html = `<!doctype html><html><head><meta charset="utf-8">
    <style>body { color: rgb(204, 204, 204); --vscode-editorLineNumber-foreground: rgb(110, 118, 129); }</style>
    <link href="/main.css" rel="preload" as="style" data-vsidian-startup-style>
    <link href="/css-contract-probe.css" rel="preload" as="style" data-vsidian-startup-style></head>
    <body><div id="app"></div><script type="module" src="/main.js"></script></body></html>`
  const text = '# 样式启动\n\n| 列一 | 列二 |\n| --- | --- |\n| 乙\\|丙 | 数据 |\n'
  const probePath = '/css-contract-probe.css'
  const stylePaths = ['/main.css', probePath]
  const readPaint = (page) => page.evaluate(() => {
    const pipe = document.querySelector('.vsidian-table-pipe')
    const row = document.querySelector('.vsidian-table-grid-row:not(.vsidian-table-header-line)')
    const cell = row?.querySelectorAll('.vsidian-table-grid-cell')[1]
    return {
      pipeColor: getComputedStyle(pipe).textDecorationColor,
      grid: row ? getComputedStyle(row).display : null,
      cellVisible: !!cell?.getBoundingClientRect().height,
      cellText: cell?.textContent.trim(),
      styles: [...document.querySelectorAll('link[rel="stylesheet"]')].map(link => new URL(link.href).pathname),
    }
  })
  for (const { firstFailures, probeRetry = 'ok' } of [
    { firstFailures: [] },
    { firstFailures: stylePaths },
    { firstFailures: [probePath] },
    { firstFailures: [probePath], probeRetry: 'error' },
    { firstFailures: [probePath], probeRetry: 'held' },
  ]) {
    const page = await browser.newPage({ viewport: { width: 760, height: 620 } })
    try {
      const requests = new Map()
      let releaseProbe
      await page.route('https://startup.vsidian.test/**', async (route) => {
        const { pathname } = new URL(route.request().url())
        if (pathname === '/') return route.fulfill({ contentType: 'text/html', body: html })
        const count = (requests.get(pathname) ?? 0) + 1
        requests.set(pathname, count)
        if (count === 1 && firstFailures.includes(pathname)) return route.fulfill({ status: 404 })
        const asset = assets.get(pathname)
        if (pathname === probePath && count === 2) {
          if (probeRetry === 'error') return route.fulfill({ status: 404 })
          if (probeRetry === 'held') {
            // 在正文就绪之前不返回。用例不靠长时间 sleep 制造网络竞态。
            releaseProbe = () => route.fulfill({ contentType: asset[0], body: asset[1] })
            return
          }
        }
        return asset ? route.fulfill({ contentType: asset[0], body: asset[1] }) : route.fulfill({ status: 404 })
      })
      await page.addInitScript((docText) => {
        window.acquireVsCodeApi = () => ({
          getState: () => undefined,
          setState: () => {},
          postMessage(message) {
            if (message.kind === 'ready') {
              window.startupStylesAtReady = [...document.querySelectorAll('link[rel="stylesheet"]')]
                .filter(link => link.sheet?.cssRules.length > 0).map(link => new URL(link.href).pathname)
              window.postMessage({ kind: 'init', sessionId: 'startup', docUri: 'file:///startup.md', version: 1, text: docText }, '*')
            }
          },
        })
      }, text)
      await page.goto('https://startup.vsidian.test/', { waitUntil: 'commit' })
      await page.locator('.vsidian-table-pipe').first().waitFor({ state: 'attached', timeout: 4000 })
      const paint = await readPaint(page)
      const expectedStyles = probeRetry === 'ok' ? stylePaths : ['/main.css']
      const expectedColor = probeRetry === 'ok' ? 'rgb(19, 20, 21)' : 'rgb(110, 118, 129)'
      assert.equal(paint.pipeColor, expectedColor, `首个表格绘制色；首读失败 ${JSON.stringify(firstFailures)}，探针重试 ${probeRetry}`)
      assert.deepEqual(await page.evaluate(() => window.startupStylesAtReady), expectedStyles, '报告正文就绪时的有效样式与层叠顺序')
      assert.deepEqual(paint.styles, expectedStyles, '未装载的样式表不得留在页面上')
      assert.equal(paint.grid, 'grid', '启动样式必须让 Live 表格画成网格')
      assert(paint.cellVisible, 'Live 网格中的表格单元格必须可见')
      assert.equal(paint.cellText, '数据', '样式失败时正文仍须完成初始化')
      for (const stylesheet of stylePaths) {
        assert.equal(requests.get(stylesheet), firstFailures.includes(stylesheet) ? 2 : 1,
          `${stylesheet} 只在首次装载失败时重取一次`)
      }
      if (probeRetry === 'held') {
        assert(releaseProbe, '必须已发起探针重试才进入超时降级')
        await releaseProbe()
        await page.waitForLoadState('load', { timeout: 5000 })
        assert.deepEqual(await readPaint(page), paint, '迟到的样式响应不得改变已显示的正文')
      }
    } finally {
      await page.close()
    }
  }
}

const browser = await chromium.launch({ headless: true,
  channel: process.env.VSIDIAN_TEST_BROWSER_CHANNEL || undefined })
try {
  const page = await browser.newPage({ viewport: { width: 760, height: 620 } })
  await page.setContent('<div id="app"></div>')
  await page.addStyleTag({ path: output.replace(/\.js$/, '.css') })
  // 探针规则（按 vsidian 稳定类名书写）整份注入——与宿主 <link> 加载同形
  await page.addStyleTag({ content: readFileSync(path.join(root, 'media/css-contract-probe.css'), 'utf8') })
  await page.addScriptTag({ path: output })

  const DOC = [
    // frontmatter 成型头区（#140 探针：card-line/row/cell/add-entry）
    '---', 'title: 界面契约', 'tags:', '  - 契约', '---', '',
    '# 界面契约一级标题', '',
    '## 二级标题与 **加粗透传**', '',
    '行内公式 $E = mc^2$ 与块级公式：', '',
    '$$\\int_0^1 x^2 \\, dx = \\tfrac{1}{3}$$', '',
    '错误公式 $\\fauxcmd{x}$ 原文降级。', '',
    '```js', 'const keyword = true', '```', '',
    '```python', 'import sys', 'sys.path.insert(0, "src/llm")', 'load_encoded_csv("data", 12)', '# comment', '```', '',
    '结尾段落。', '',
  ].join('\n')
  await page.evaluate((text) => window.initChromeContract(text), DOC)
  await page.evaluate((table) => { window.__chromeProbeTable = table }, CHROME_CONTRACT_PROBES)

  const liveProbes = CHROME_CONTRACT_PROBES.filter((p) => p.selector.includes('.vsidian-view-live'))
  const readingProbes = CHROME_CONTRACT_PROBES.filter((p) => p.selector.includes('.vsidian-view-reading'))
  const alwaysProbes = CHROME_CONTRACT_PROBES.filter(
    (p) => !p.selector.includes('.vsidian-view-live') && !p.selector.includes('.vsidian-view-reading'),
  )
  // 浏览器 fixture 文档不含 mermaid 围栏（mermaid 渲染与按钮组/弹窗的
  // 浏览器路径由 mermaidPaint.mjs / graphicPopup.mjs 的 CSP 复刻页覆盖；
  // 集成用例在真实宿主断言其 chrome 探针）——此处排除 mermaid 依赖探针
  const notMermaid = (p) => !p.id.includes('mermaid') && p.id !== 'graphic-chrome'

  const checkProbes = async (probes, label) => {
    const bad = await page.evaluate((scope) => {
      const probe = window.chromeProbe()
      const bad = []
      const wanted = new Set(scope.map((s) => s.id))
      for (const item of window.__chromeProbeTable ?? []) {
        if (!wanted.has(item.id)) continue
        const actual = probe?.chromeSelectors?.[item.id]
        if (actual !== item.expected) bad.push(item.id + ': ' + String(actual) + ' != ' + item.expected)
      }
      return bad
    }, probes.map((p) => ({ id: p.id })))
    assert.deepEqual(bad, [], `${label}：chrome 探针应全命中（挂错节点即失败）`)
  }
  const pythonNameColors = (mode) => page.evaluate((root) => [
    getComputedStyle(document.querySelector(`${root} .tok-propertyName:not(.tok-function)`)).color,
    getComputedStyle(document.querySelector(`${root} .tok-propertyName.tok-function`)).color,
    getComputedStyle(document.querySelector(`${root} .tok-variableName.tok-function`)).color,
  ], `.vsidian-view-${mode}`)

  // live 视图（默认）：live 作用域 + 常驻探针
  await page.waitForTimeout(150)
  await checkProbes([...liveProbes, ...alwaysProbes].filter(notMermaid), '初始 live')
  await page.evaluate(() => { document.body.classList.add('vscode-light'); document.body.classList.remove('vscode-dark') })
  assert.equal(await page.evaluate(() => window.chromeProbe()?.chromePaint?.tokKeywordColor),
    'rgb(175, 0, 219)', 'live 浅色主题的代码关键词应绘制为共享色板颜色')
  assert.deepEqual(await page.evaluate(() => [
    getComputedStyle(document.querySelector('.vsidian-view-live .tok-string')).color,
    getComputedStyle(document.querySelector('.vsidian-view-live .tok-comment')).color,
  ]), ['rgb(10, 48, 105)', 'rgb(110, 119, 129)'], 'live Python 字符串与注释应绘制为浅色组颜色')
  assert.deepEqual(await pythonNameColors('live'), ['rgb(31, 35, 40)', 'rgb(128, 96, 0)', 'rgb(128, 96, 0)'],
    'live Python 普通属性保持正文色，方法与函数调用呈现浅色暖黄')
  await page.evaluate(() => { document.body.classList.add('vscode-dark'); document.body.classList.remove('vscode-light') })
  assert.equal(await page.evaluate(() => window.chromeProbe()?.chromePaint?.tokKeywordColor),
    'rgb(197, 134, 192)', 'live 深色主题的代码关键词应绘制为共享色板颜色')
  assert.deepEqual(await page.evaluate(() => [
    getComputedStyle(document.querySelector('.vsidian-view-live .tok-string')).color,
    getComputedStyle(document.querySelector('.vsidian-view-live .tok-comment')).color,
  ]), ['rgb(165, 214, 255)', 'rgb(139, 148, 158)'], 'live Python 字符串与注释应绘制为深色组颜色')
  assert.deepEqual(await pythonNameColors('live'), ['rgb(201, 209, 217)', 'rgb(220, 220, 170)', 'rgb(220, 220, 170)'],
    'live Python 深色组应区分普通属性与黄色函数调用')
  // HC 两档分别断言（评审 A-2）：浅色高对比（light + HC）函数色回落
  // 浅色组暖黄（白底可读）；深色高对比（dark + HC）保持深色淡黄
  await page.evaluate(() => { document.body.classList.add('vscode-high-contrast'); document.body.classList.remove('vscode-dark') })
  assert.equal((await pythonNameColors('live'))[1], 'rgb(128, 96, 0)',
    '浅色高对比主题（light+HC）函数色应回落浅色组暖黄（白底可读）')
  await page.evaluate(() => { document.body.classList.add('vscode-dark'); document.body.classList.remove('vscode-light') })
  assert.equal((await pythonNameColors('live'))[1], 'rgb(220, 220, 170)',
    '深色高对比主题（dark+HC）的函数色须保持可读的淡黄')
  await page.evaluate(() => { document.body.classList.remove('vscode-high-contrast') })

  // reading 视图：reading 作用域 + 常驻探针
  await page.evaluate(() => window.setChromeContractMode('reading'))
  await page.waitForTimeout(150)
  await checkProbes([...readingProbes, ...alwaysProbes].filter(notMermaid), '切阅读')

  // 明暗主题：body.vscode-light 切换后探针保持命中（chrome 域样式不随
  // 主题类漂移；探针规则无主题条件）
  await page.evaluate(() => { document.body.classList.add('vscode-light'); document.body.classList.remove('vscode-dark') })
  await checkProbes([...readingProbes, ...alwaysProbes].filter(notMermaid), '浅色主题')
  assert.equal(await page.evaluate(() => window.chromeProbe()?.chromePaint?.tokKeywordColor),
    'rgb(175, 0, 219)', '浅色主题的代码关键词应绘制为共享色板颜色')
  assert.deepEqual(await page.evaluate(() => [
    getComputedStyle(document.querySelector('.vsidian-view-reading .tok-string')).color,
    getComputedStyle(document.querySelector('.vsidian-view-reading .tok-comment')).color,
  ]), ['rgb(10, 48, 105)', 'rgb(110, 119, 129)'], '阅读侧 Python 字符串与注释应绘制为浅色组颜色')
  assert.deepEqual(await pythonNameColors('reading'), ['rgb(31, 35, 40)', 'rgb(128, 96, 0)', 'rgb(128, 96, 0)'],
    '阅读侧 Python 普通属性保持正文色，方法与函数调用呈现浅色暖黄')
  await page.evaluate(() => { document.body.classList.add('vscode-dark'); document.body.classList.remove('vscode-light') })
  await checkProbes([...readingProbes, ...alwaysProbes].filter(notMermaid), '回深色主题')
  assert.equal(await page.evaluate(() => window.chromeProbe()?.chromePaint?.tokKeywordColor),
    'rgb(197, 134, 192)', '深色主题的代码关键词应绘制为共享色板颜色')
  assert.deepEqual(await page.evaluate(() => [
    getComputedStyle(document.querySelector('.vsidian-view-reading .tok-string')).color,
    getComputedStyle(document.querySelector('.vsidian-view-reading .tok-comment')).color,
  ]), ['rgb(165, 214, 255)', 'rgb(139, 148, 158)'], '阅读侧 Python 字符串与注释应绘制为深色组颜色')
  assert.deepEqual(await pythonNameColors('reading'), ['rgb(201, 209, 217)', 'rgb(220, 220, 170)', 'rgb(220, 220, 170)'],
    '阅读侧 Python 深色组应区分普通属性与黄色函数调用')

  // 片段注入（真实片段等效——webview 内 <style> 注入）驱动 chrome 可见颜色：
  // 阅读侧四个区域（公式 KaTeX / 卡片标签 / tok token / 大纲层级色）
  const paintedReading = await page.evaluate(() => {
    const style = document.createElement('style')
    style.textContent = [
      '.vsidian-math .katex { color: rgb(61, 62, 63); }',
      '.vsidian-code-card-header-label { color: rgb(64, 65, 66); }',
      '.tok-keyword { color: rgb(67, 68, 69); }',
      '.vsidian-outline-level-1 { color: rgb(73, 74, 75); }',
    ].join('\n')
    document.head.append(style)
    const probe = window.chromeProbe()
    style.remove()
    return probe?.chromePaint ?? null
  })
  assert.equal(paintedReading?.mathKatexColor, 'rgb(61, 62, 63)',
    `片段应驱动阅读公式 KaTeX 可见色，实际 ${JSON.stringify(paintedReading)}`)
  assert.equal(paintedReading?.codeCardLabelColor, 'rgb(64, 65, 66)', '片段应驱动卡片标签可见色')
  assert.equal(paintedReading?.tokKeywordColor, 'rgb(67, 68, 69)', '片段应驱动 tok token 可见色')
  assert.equal(paintedReading?.outlineLevel1Color, 'rgb(73, 74, 75)', '片段应驱动大纲层级色')

  // 重挂载：live↔reading 往返（阅读块销毁重建、卡片/公式挂载钩子重增强）
  await page.evaluate(() => window.setChromeContractMode('live'))
  await page.waitForTimeout(150)
  await page.evaluate(() => window.setChromeContractMode('reading'))
  await page.waitForTimeout(150)
  await checkProbes([...readingProbes, ...alwaysProbes].filter(notMermaid), '重挂载后')

  // 弹窗不在场观测（浏览器侧弹窗全路径由 graphicPopup.mjs 覆盖；此处钉
  // 默认无浮层 DOM——在场性语义与集成用例对拍）
  const popupIdle = await page.evaluate(() => window.chromeProbe()?.chromePopup ?? null)
  assert.equal(popupIdle, null, '未打开图表弹窗时 chromePopup 应为 null（无浮层 DOM）')

  await checkStartupStyles(browser)
  console.log('chromeContract: 全部断言通过（双视图 × 明暗主题 × 重挂载 + 片段可见色 + 启动样式）')
} finally {
  await browser.close()
}
