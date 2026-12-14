// #358 T09 渲染提供者自动接管——真实浏览器绘制层回归（Chromium）：
// 安装测试渲染组件后无额外选择即替换内置 Mermaid 与普通语言显示、同批
// 多候选确定性默认序、用户按需调整与改回内置、停用后内置接管与恢复、
// 旧代次迟到异步结果不回潮、图形弹窗经生效提供者取图。
//
// 链路与生产同构：夹具（addonPageSdkFixture）装配生产 WebviewSyncController
// + 生产装载器 + 生产渲染桥（setAddonRenderersBridge / attachAddonRenderers
// ——与 main.ts 同款装配）；宿主角色经真实 AddonRendererService（内存持久
// 层）求生效表；组件产物（t09-addon/dist/editor.js）经本地 http 服务以真实
// URL 装载。绘制层断言落在计算色/几何/文本（t09-box 计算背景色
// rgb(9, 96, 246)）与内置 mermaid SVG 在场数——不是 DOM 存在性。
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { build as esbuild } from 'esbuild'
import { chromium } from 'playwright'
import { buildTestAddons } from '../fixtures/addon-v02/sdk/buildAddon.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const bundle = path.join(root, 'out/test/browser/addonRendererTakeover.js')

// ---- 组件产物构建（复用 V02 构建桥） ----
const layout = await buildTestAddons({ log: () => {} })

// ---- 夹具构建（katex 裸导入与字体裁剪同 addonHotSwitch 口径） ----
const katexFontStrip = {
  name: 'katex-font-fallback-strip',
  setup(b) {
    b.onLoad({ filter: /katex\.min\.css$/ }, async (args) => ({
      contents: (await readFile(args.path, 'utf8')).replace(
        /,\s*url\([^)]+\.(?:woff|ttf)\)\s*format\((["']?)(?:woff|truetype)\1\)/g, ''),
      loader: 'css',
    }))
  },
}
const katexMinJs = {
  name: 'katex-min-js',
  setup(b) {
    b.onResolve({ filter: /^katex$/ }, () => ({
      path: path.resolve(root, 'node_modules/katex/dist/katex.min.js'),
    }))
  },
}
await esbuild({ entryPoints: [path.join(root, 'test/browser/addonPageSdkFixture.ts')],
  bundle: true, outfile: bundle, format: 'iife',
  loader: { '.woff2': 'file', '.svg': 'file' }, assetNames: 'assets/[name]', plugins: [katexFontStrip, katexMinJs] })

// ---- 组件产物 http 服务 ----
const MIME = { '.js': 'text/javascript', '.css': 'text/css' }
const assetServer = createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    const filePath = path.join(layout.t09Addon.distDir, path.normalize(url.pathname).replace(/^([/\\])+/, ''))
    const data = await readFile(filePath)
    res.writeHead(200, { 'Content-Type': MIME[path.extname(filePath)] ?? 'application/octet-stream' })
    res.end(data)
  } catch {
    res.writeHead(404)
    res.end('not found')
  }
})
await new Promise((resolve) => assetServer.listen(0, '127.0.0.1', resolve))
const origin = `http://127.0.0.1:${assetServer.address().port}`
const addonScriptUrl = `${origin}/editor.js`
const addonCssUrl = `${origin}/editor.css`

const ADDON_ID = 'vsidian-test-fixture.addon-t09'
const DOC = ['# T09', '', '```mermaid', 'flowchart TD', '  A --> B', '```', '', '```t09draw', 'hello-draw', '```', ''].join('\n')

const browser = await chromium.launch({ headless: true, channel: process.env.VSIDIAN_TEST_BROWSER_CHANNEL || undefined })
let passed = 0
let failed = 0
async function scenario(name, run, doc = DOC) {
  const page = await browser.newPage({ viewport: { width: 900, height: 700 } })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  try {
    // setContent 不触发 init script（本机 Playwright 实证）：改为在夹具
    // 装配后、文档装载前注入内置 mermaid 管线 mock（真实异步路径 + 缓存/
    // 串行队列——SVG 标记可区分内置与组件接管）
    await page.setContent('<div id="app"></div>')
    await page.addStyleTag({ path: bundle.replace(/\.js$/, '.css') })
    await page.addScriptTag({ path: bundle })
    await page.evaluate(() => {
      window.mermaid = {
        initialize() {},
        render: async (_id, code) => ({ svg: '<svg data-builtin-mermaid="1" viewBox="0 0 100 30" width="100" height="30"><text x="2" y="18">' + code.slice(0, 6) + '</text></svg>' }),
      }
    })
    // 光标移出围栏（呈现态发射前提）
    await page.evaluate((doc) => {
      window.initDoc(doc)
      window.focusEditorAt(0)
    }, doc)
    await run(page)
    assert.deepEqual(errors, [], `${name} 页面错误`)
    passed++
    console.log(`[T09][PASS] ${name}`)
  } catch (error) {
    failed++
    console.log(`[T09][FAIL] ${name}`)
    console.log(String(error?.stack ?? error))
  } finally {
    await page.close()
  }
}

const waitForBoxCount = (page, count) =>
  page.waitForFunction(
    (count) => window.rendererPaintInfo().boxes.length === count,
    count,
    { timeout: 8000 },
  )

// ---- 场景 1：安装后无额外选择即接管内置 Mermaid 与普通语言（双模式） ----
await scenario('安装自动接管：内置 Mermaid 替换 + 普通语言渲染 + Live/阅读按模式', async (page) => {
  // 接入前：内置 mermaid 绘制（SVG 在场、state rendered）；t09draw 是普通代码块
  await page.waitForFunction(() => window.rendererPaintInfo().builtinSvg > 0 && window.rendererPaintInfo().mermaidStates.includes('rendered'))
  let info = await page.evaluate(() => window.rendererPaintInfo())
  assert.equal(info.boxes.length, 0, '接入前无组件渲染内容')

  // 装载组件 + 宿主求表（新安装批次 1 → 默认序末位生效）
  const loaded = await page.evaluate(([script, css]) => window.loadRendererAddon(script, css, 1), [addonScriptUrl, addonCssUrl])
  assert.equal(loaded.ok, true, '组件装载应成功')
  // 页面装载即询问候选放行（默认惰性）——宿主角色放行后注册候选
  const granted = await page.evaluate(() => window.grantRendererProviders())
  assert.equal(granted, 1, '页面应发出候选放行询问')
  const table = await page.evaluate((available) => window.hostRendererStep(available), [ADDON_ID])
  const mermaidRow = table.languages.find((row) => row.language === 'mermaid')
  const drawRow = table.languages.find((row) => row.language === 't09draw')
  assert.equal(mermaidRow?.effective, `${ADDON_ID}/mermaid-alt`, '新安装组件应自动接管内置 mermaid')
  assert.equal(drawRow?.effective, `${ADDON_ID}/draw-beta`, '同批多候选按稳定 ID 升序末位生效（draw-beta）')

  // Live 绘制层：t09-box 计算色/几何/文本 + 内置 SVG 消失
  await waitForBoxCount(page, 2)
  info = await page.evaluate(() => window.rendererPaintInfo())
  const mermaidBox = info.boxes.find((box) => box.language === 'mermaid')
  const drawBox = info.boxes.find((box) => box.language === 't09draw')
  assert.equal(mermaidBox?.renderer, 'mermaid-alt')
  assert.equal(mermaidBox?.mode, 'live', 'Live 模式挂载')
  assert.equal(mermaidBox?.color, 'rgb(9, 96, 246)', '组件样式表实际生效（计算色）')
  assert.ok((mermaidBox?.width ?? 0) > 0, '绘制层非零几何')
  assert.equal(drawBox?.renderer, 'draw-beta')
  assert.ok((drawBox?.text ?? "").includes('hello-draw'), '源码进组件挂载')
  assert.equal(info.builtinSvg, 0, '内置 mermaid SVG 已被替换')
})

// ---- 场景 2：阅读模式按支持模式执行（mode=reading 挂载） ----
await scenario('阅读视图：生效提供者按 reading 模式挂载', async (page) => {
  await page.evaluate(([script, css]) => window.loadRendererAddon(script, css, 1), [addonScriptUrl, addonCssUrl])
  await page.evaluate(() => window.grantRendererProviders())
  await page.evaluate((available) => window.hostRendererStep(available), [ADDON_ID])
  await waitForBoxCount(page, 2)
  // 切阅读模式（宿主 view.mode.set 同款消息路径；live 侧 CM6 隐藏但
  // widget DOM 仍在文档——按 mode 过滤断言阅读挂载）
  await page.evaluate(() => window.switchMode('reading'))
  await page.waitForFunction(() => {
    const reading = window.rendererPaintInfo().boxes.filter((box) => box.mode === 'reading')
    return reading.some((box) => box.language === 'mermaid' && box.renderer === 'mermaid-alt') &&
      reading.some((box) => box.language === 't09draw' && box.renderer === 'draw-beta')
  }, null, { timeout: 8000 })
  const info = await page.evaluate(() => window.rendererPaintInfo())
  const reading = info.boxes.filter((box) => box.mode === 'reading')
  assert.equal(reading.length, 2, '阅读侧恰好两块挂载')
})

// ---- 场景 3：用户按需调整与改回内置（热切换） ----
await scenario('用户调整：draw 切 alpha 再回默认；mermaid 改回内置', async (page) => {
  await page.evaluate(([script, css]) => window.loadRendererAddon(script, css, 1), [addonScriptUrl, addonCssUrl])
  await page.evaluate(() => window.grantRendererProviders())
  await page.evaluate((available) => window.hostRendererStep(available), [ADDON_ID])
  await waitForBoxCount(page, 2)

  // 首选 alpha：热切换生效
  await page.evaluate(({ available, preferred }) => window.hostRendererStep(available, preferred), {
    available: [ADDON_ID],
    preferred: [['t09draw', `${ADDON_ID}/draw-alpha`]],
  })
  await page.waitForFunction(() => window.rendererPaintInfo().boxes.some((box) => box.language === 't09draw' && box.renderer === 'draw-alpha'), null, { timeout: 8000 })

  // 清除首选：回确定性默认序（beta）
  await page.evaluate(({ available, preferred }) => window.hostRendererStep(available, preferred), {
    available: [ADDON_ID],
    preferred: [['t09draw', null]],
  })
  await page.waitForFunction(() => window.rendererPaintInfo().boxes.some((box) => box.language === 't09draw' && box.renderer === 'draw-beta'), null, { timeout: 8000 })

  // mermaid 改回内置：内置 SVG 恢复绘制
  await page.evaluate(({ available, preferred }) => window.hostRendererStep(available, preferred), {
    available: [ADDON_ID],
    preferred: [['mermaid', 'builtin']],
  })
  await page.waitForFunction(() => window.rendererPaintInfo().builtinSvg > 0, null, { timeout: 8000 })
  const info = await page.evaluate(() => window.rendererPaintInfo())
  assert.equal(info.boxes.filter((box) => box.language === 'mermaid').length, 0, 'mermaid 组件内容已退场')
  assert.equal(info.builtinSvg, 1, '内置管线接管绘制')
})

// ---- 场景 4：Q30① 正常停用 → 内置接管（普通语言回落代码块）；恢复 → 原选择 ----
await scenario('停用内置接管与恢复：mermaid 回内置、t09draw 回代码块、恢复按原选择', async (page) => {
  await page.evaluate(([script, css]) => window.loadRendererAddon(script, css, 1), [addonScriptUrl, addonCssUrl])
  await page.evaluate(() => window.grantRendererProviders())
  await page.evaluate((available) => window.hostRendererStep(available), [ADDON_ID])
  await waitForBoxCount(page, 2)
  // 用户显式首选 draw-alpha（恢复后应按原选择显示——首选保留语义）
  await page.evaluate(({ available, preferred }) => window.hostRendererStep(available, preferred), {
    available: [ADDON_ID],
    preferred: [['t09draw', `${ADDON_ID}/draw-alpha`]],
  })
  await page.waitForFunction(() => window.rendererPaintInfo().boxes.some((box) => box.renderer === 'draw-alpha'), null, { timeout: 8000 })

  // 停用（可用性 false = 用户停用或整组件故障降级停用）
  await page.evaluate(() => window.hostRendererStep([]))
  await page.waitForFunction(() => window.rendererPaintInfo().builtinSvg > 0, null, { timeout: 8000 })
  let info = await page.evaluate(() => window.rendererPaintInfo())
  assert.equal(info.boxes.length, 0, '停用后组件渲染内容全部退场')
  assert.equal(info.builtinSvg, 1, '内置 mermaid 接管（无图形内置的 t09draw 回普通代码块——boxes 为空即证）')

  // 恢复：首选保留——draw 按 alpha 显示，mermaid 回组件
  await page.evaluate((available) => window.hostRendererStep(available), [ADDON_ID])
  await waitForBoxCount(page, 2)
  info = await page.evaluate(() => window.rendererPaintInfo())
  assert.equal(info.boxes.find((box) => box.language === 't09draw')?.renderer, 'draw-alpha', '恢复后按原选择（首选保留）')
  assert.equal(info.boxes.find((box) => box.language === 'mermaid')?.renderer, 'mermaid-alt')
})

// ---- 场景 5：旧代次迟到异步结果不回潮（不覆盖恢复内容） ----
await scenario('迟到结果不回潮：接管后立即停用，延迟写入不进文档', async (page) => {
  await page.evaluate(([script, css]) => window.loadRendererAddon(script, css, 1), [addonScriptUrl, addonCssUrl])
  await page.evaluate(() => window.grantRendererProviders())
  await page.evaluate((available) => window.hostRendererStep(available), [ADDON_ID])
  await waitForBoxCount(page, 2)
  // mermaid-alt 的 mount 已调度 400ms 延迟写入（data-t09-late）——立即停用
  await page.evaluate(() => window.hostRendererStep([]))
  await page.waitForFunction(() => window.rendererPaintInfo().builtinSvg > 0, null, { timeout: 8000 })
  // 等待延迟写入到期：写入落在脱离文档的旧容器，正文不受影响
  await page.waitForTimeout(700)
  const info = await page.evaluate(() => window.rendererPaintInfo())
  assert.equal(info.lateMarks, 0, '迟到写入不得出现在文档中')
  assert.equal(info.builtinSvg, 1, '内置接管内容不被旧结果覆盖')
})

// ---- 场景 6：图形弹窗经生效提供者取图（导出能力链路） ----
await scenario('弹窗取图走生效提供者：draw-beta 的 svg 导出产物装载', async (page) => {
  await page.evaluate(([script, css]) => window.loadRendererAddon(script, css, 1), [addonScriptUrl, addonCssUrl])
  await page.evaluate(() => window.grantRendererProviders())
  await page.evaluate((available) => window.hostRendererStep(available), [ADDON_ID])
  await waitForBoxCount(page, 2)
  const frame = page.locator('.vsidian-graphic-frame').nth(1)
  await frame.hover()
  await page.locator('.vsidian-graphic-chrome-popup').nth(1).click()
  await page.waitForSelector('.vsidian-diagram-overlay', { timeout: 8000 })
  await page.waitForFunction(() => document.querySelector('.vsidian-diagram-overlay svg')?.getAttribute('data-t09-export') === 'draw-beta', null, { timeout: 8000 })
  await page.keyboard.press('Escape')
})

await scenario('#796 只有本次操作能申请：脚本点击和事件复用被拒，鼠标和键盘各申请一次', async page => {
  await page.evaluate(() => window.hostRendererStep([window.installReferenceProbe()]))
  const button = page.locator('#request-resource')
  await button.evaluate(el => el.click())
  await page.waitForFunction(() => document.querySelector('#request-resource')?.textContent === 'denied/denied', null, { timeout: 5000 })
  await button.click()
  await page.waitForFunction(() => document.querySelector('#request-resource')?.textContent === 'allowed/denied', null, { timeout: 5000 })
  await button.evaluate(el => { el.textContent = 'Request' })
  await button.press('Enter')
  await page.waitForFunction(() => document.querySelector('#request-resource')?.textContent === 'allowed/denied', null, { timeout: 5000 })
  const run = page.locator('#request-execution')
  await run.evaluate(el => el.click())
  await page.waitForFunction(() => document.querySelector('#request-execution')?.textContent === 'denied/denied')
  await run.click()
  await page.waitForFunction(() => document.querySelector('#request-execution')?.textContent === 'ok/denied')
})

await scenario('Live 在图前后连续输入：图片不退场，原挂载仍可请求资源；编辑围栏才释放', async page => {
  await page.evaluate(() => window.hostRendererStep([window.installReferenceProbe()]))
  const image = page.locator('img[alt="t09draw"]')
  await image.evaluate(el => el.decode())
  const original = await image.elementHandle()
  await page.locator('.cm-content').focus()
  let doc = DOC
  for (const [before, text] of [[true, '甲'], [true, '乙'], [false, '丙']]) {
    const offset = before ? doc.indexOf('\n') : doc.length
    await page.evaluate(pos => window.focusEditorAt(pos), offset)
    await page.keyboard.insertText(text)
    assert.ok(await page.evaluate(() => window.settleInputs()))
    doc = doc.slice(0, offset) + text + doc.slice(offset)
    assert.equal(await page.evaluate(() => window.readEditor().text), doc)
    assert.ok(await original.evaluate(el => el.isConnected && el.complete && el.naturalWidth === 96 &&
      el.getBoundingClientRect().height > 0 && getComputedStyle(el).visibility === 'visible'), '正文输入不应清除已绘制图片')
  }
  await page.locator('#request-resource').click()
  await page.waitForFunction(() => document.querySelector('#request-resource')?.textContent === 'allowed/denied')
  await page.evaluate(pos => window.focusEditorAt(pos), doc.indexOf('hello-draw'))
  assert.equal(await original.evaluate(el => el.isConnected), false)
})

// 上图越过挂载缓冲区后再回来，进入视口前只有空容器；下图始终可见。
async function checkReadingGraphic(page, output) {
  await page.addStyleTag({ content: `
    #app .vsidian-view-reading { padding-top: 0; }
    #app .vsidian-view-reading .vsidian-reading-block p { margin: 0; }
    #app .vsidian-view-reading .vsidian-reading-block:has(> p > strong) { height: 1260px; }
    #app .vsidian-view-reading .vsidian-reading-block:has(> p > em) { height: 1200px; }
  ` })
  await page.evaluate(async () => {
    await window.hostRendererStep([window.installReferenceProbe()])
    window.switchMode('reading')
  })
  const view = page.locator('.vsidian-view-reading')
  const images = view.locator('img[alt="t09draw"]')
  await images.first().evaluate(async img => {
    await img.decode()
    // decode 完成不代表阅读高度表已消费首图的新尺寸。等同一轮 RO 和随后的
    // 窗口测量，否则首次滚动补偿会把下面精确的 50px 起点推过回收线。
    await new Promise(resolve => {
      const observer = new ResizeObserver(() => {
        observer.disconnect()
        requestAnimationFrame(resolve)
      })
      observer.observe(img.closest('.vsidian-reading-mermaid'))
    })
  })
  await view.evaluate(el => {
    const gap = el.querySelector('strong').closest('.vsidian-reading-block')
    el.scrollTop += gap.getBoundingClientRect().top - el.getBoundingClientRect().top
      + el.clientHeight * 1.5 - 50
  })
  await images.nth(1).evaluate(img => img.decode(), undefined, { timeout: 5000 })
  const steps = await images.nth(1).evaluate(async img => {
    const view = img.closest('.vsidian-view-reading')
    const frame = () => new Promise(requestAnimationFrame)
    const results = []
    // 从回收线外 50px 返回线内 2px：此处图形自身的上边距大于这 2px，
    // 若挂载窗口与锚定使用不同的原点，停手后仍会每帧反复回收、重挂。
    for (const step of [100, -52, -48]) {
      const before = img.getBoundingClientRect().top
      view.scrollTop += step
      const settled = new Set()
      for (let f = 0; f < 7; f++) {
        await frame()
        if (f >= 3) settled.add(view.scrollTop)
      }
      const rect = img.getBoundingClientRect()
      results.push({
        error: rect.top - before + step,
        stable: settled.size === 1,
        blocks: view.querySelectorAll('.vsidian-reading-mermaid').length,
        painted: document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2) === img,
      })
    }
    return results
  })
  assert.deepEqual(steps.map(s => s.blocks), [1, 2, 2], '上图确实发生回收与预挂载')
  assert.ok(steps.every(s => s.stable && s.painted && Math.abs(s.error) <= 2), JSON.stringify(steps))
  // 上图从视口上缘进入时才调用组件。出图应向上展开，不把下方已读文字再推走。
  const marker = view.locator('strong')
  const releaseDraw = await page.evaluateHandle(kind => {
    if (!kind.startsWith('update-text')) return window.holdNextReferenceDraw()
    const label = document.createTextNode('Loading…')
    if (kind === 'update-text') return window.holdNextReferenceDraw(label)
    const wrapper = document.createElement('span')
    wrapper.append(label)
    return window.holdNextReferenceDraw(wrapper)
  }, output)
  const capture = await marker.evaluateHandle(el => {
    const view = el.closest('.vsidian-view-reading')
    const lead = view.querySelector('.vsidian-reading-mermaid')
    // 生产观察器在先；同一轮布局交付中取样，不能让下一帧的纠偏掩盖首帧跳动。
    const samples = []
    const observer = new ResizeObserver(() => {
      if (lead.offsetHeight > 0) samples.push({
        y: el.getBoundingClientRect().top,
        drawn: !!lead.querySelector('img[alt="t09draw"]')?.naturalWidth ||
          !!lead.querySelector('.css-chart') || lead.textContent.includes('A,B'),
      })
    })
    observer.observe(lead)
    view.scrollTop += lead.getBoundingClientRect().top - view.getBoundingClientRect().top - 20
    const expected = el.getBoundingClientRect().top
    return () => {
      observer.disconnect()
      return { expected, samples, actual: el.getBoundingClientRect().top }
    }
  })
  // 分两次真实布局：组件同步交付按钮，控件独立绘制后才放行渲染结果。
  const lead = view.locator('.vsidian-reading-mermaid').first()
  await lead.locator('#request-execution').waitFor({ state: 'visible', timeout: 5000 })
  const controls = await lead.locator('.vsidian-mermaid').evaluate(async host => {
    await new Promise(requestAnimationFrame)
    await new Promise(requestAnimationFrame)
    return [host.dataset.vsidianMermaidState, host.querySelectorAll('button').length, host.querySelectorAll('img').length]
  })
  assert.deepEqual(controls, ['rendered', 2, 0])
  await releaseDraw.evaluate((release, output) => {
    if (output === 'image') return release()
    release(host => {
      if (output.startsWith('update-text')) {
        const label = output === 'update-text' ? host.firstChild : host.firstChild.firstChild
        if (!(label instanceof Text) || label.data !== 'Loading…') throw new Error('缺少初始加载文字')
        host.style.whiteSpace = 'pre'
        label.data = 'A,B\n1,2\n3,4\n5,6\n7,8\n9,10'
      } else if (output === 'text') {
        host.style.whiteSpace = 'pre'
        host.textContent = 'A,B\n1,2\n3,4'
      } else {
        const chart = document.createElement('div')
        chart.className = 'css-chart'
        chart.style.cssText = 'height:48px;background:navy'
        host.appendChild(chart)
      }
    })
  }, output)
  await releaseDraw.dispose()
  if (output === 'image') {
    await lead.locator('img[alt="t09draw"]').evaluate(img => img.decode(), undefined, { timeout: 5000 })
  }
  const reveal = await capture.evaluate(async finish => {
    await new Promise(requestAnimationFrame)
    await new Promise(requestAnimationFrame)
    return finish()
  })
  await capture.dispose()
  assert.ok(reveal.samples.some(s => !s.drawn) && reveal.samples.some(s => s.drawn) &&
    [...reveal.samples.map(s => s.y), reveal.actual].every(y => Math.abs(y - reveal.expected) <= 2),
    JSON.stringify(reveal))
  // 已绘制的组件改变布局时，锚点应回到视口顶部，而不是继续追随图后正文。
  const resize = await lead.evaluate(async block => {
    const view = block.closest('.vsidian-view-reading')
    const result = block.querySelector('.css-chart') ?? block.querySelector('.vsidian-mermaid')
    view.scrollTop = 12
    await new Promise(requestAnimationFrame)
    await new Promise(requestAnimationFrame)
    const before = result.getBoundingClientRect()
    result.style.height = (before.height + 80) + 'px'
    for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame)
    const after = result.getBoundingClientRect()
    return { growth: after.height - before.height, shift: after.top - before.top, scrollTop: view.scrollTop }
  })
  assert.ok(resize.growth === 80 && Math.abs(resize.shift) <= 2 && resize.scrollTop === 12, JSON.stringify(resize))
}

for (const output of ['image', 'css', 'text', 'update-text', 'update-text-wrapped']) {
  await scenario(`Reading 图形回收、异步出图与调宽不回跳：${output}`, page => checkReadingGraphic(page, output),
    ['引言', '', '```t09draw', 'upstream\n'.repeat(10) + '```', '', '**间隔**', '',
      '```t09draw', 'visible', '```', '', '*尾段*'].join('\n'))
}

await scenario('Reading 回到文首和已出图后调宽：保留上方正文，不吸附到图后', async page => {
  await page.addStyleTag({ content: `
    #app .vsidian-view-reading .vsidian-reading-block:has(> p > strong) { height: 280px; }
  ` })
  await page.evaluate(async () => {
    await window.hostRendererStep([window.installReferenceProbe()])
    window.switchMode('reading')
  })
  const view = page.locator('.vsidian-view-reading')
  const image = view.locator('img[alt="t09draw"]')
  const scroll = top => view.evaluate(async (el, y) => {
    el.scrollTop = y
    for (let i = 0; i < 4; i++) await new Promise(requestAnimationFrame)
  }, top)
  await image.evaluate(img => img.decode())
  await scroll(1800)
  await scroll(700)
  assert.equal(await view.locator('.vsidian-reading-mermaid').count(), 1)
  assert.equal(await image.count(), 0, '首图尚在视口上方等候重绘')
  await scroll(0)
  await image.evaluate(img => img.decode())
  const home = await view.evaluate(async el => {
    await new Promise(requestAnimationFrame)
    await new Promise(requestAnimationFrame)
    return el.scrollTop
  })
  await scroll(700)
  await scroll(80)
  const resize = await image.evaluate(async img => {
    const view = img.closest('.vsidian-view-reading')
    const before = img.getBoundingClientRect()
    img.style.width = '360px'
    for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame)
    const after = img.getBoundingClientRect()
    return { growth: after.height - before.height, shift: after.top - before.top, top: view.scrollTop }
  })
  assert.equal(home, 0, '图形异步画出不能把文首标题挤出视口')
  assert.ok(resize.growth > 50 && Math.abs(resize.shift) <= 2 && resize.top === 80, JSON.stringify(resize))
}, '**引言**\n\n```t09draw\nhello\n```\n\n' + '正文\n\n'.repeat(140))

const longDoc = DOC + '\n正文\n'.repeat(300) + '\n**far-marker**\n'
await scenario('Live 屏外图形：在远处点击显露语法后滚回，直接显示原图', async page => {
  await page.evaluate(() => window.hostRendererStep([window.installReferenceProbe()]))
  const image = page.locator('img[alt="t09draw"]')
  await image.evaluate(el => el.decode())
  const original = await image.elementHandle()
  const scroller = page.locator('.cm-scroller')
  await scroller.evaluate(el => { el.scrollTop = el.scrollHeight })
  await image.waitFor({ state: 'detached', timeout: 5000 })
  await page.getByText('far-marker', { exact: true }).click({ timeout: 5000 })
  await page.locator('.cm-line').filter({ hasText: '**far-marker**' }).waitFor({ timeout: 5000 })
  assert.equal(await page.evaluate(() => window.readEditor().text), longDoc)
  await scroller.evaluate(el => { el.scrollTop = 0 })
  await image.waitFor({ state: 'visible', timeout: 5000 })
  assert.equal(await page.evaluate(() => window.referenceMounts()), 1, '滚回不应再次调用组件绘制')
  const paint = await page.evaluate(() => window.rendererPaint().paint.renderers.containers
    .find(item => item.mode === 'live' && item.language === 't09draw'))
  assert.equal(paint.imageWidth, 96)
  assert.ok(await original.evaluate(el => {
    if (!el.isConnected || !el.complete || !el.checkVisibility({ checkVisibilityCSS: true })) return false
    const box = el.getBoundingClientRect()
    if (document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2) !== el) return false
    const context = document.createElement('canvas').getContext('2d')
    context.drawImage(el, 0, 0)
    return context.getImageData(48, 16, 1, 1).data.join() === '0,0,128,255'
  }), '原图仍可见且实际绘制深蓝色')
  await page.locator('#request-resource').click()
  await page.waitForFunction(() => document.querySelector('#request-resource')?.textContent === 'allowed/denied')

  await scroller.evaluate(el => { el.scrollTop = el.scrollHeight })
  await image.waitFor({ state: 'detached', timeout: 5000 })
  await page.evaluate(() => window.invalidateReference(0))
  await scroller.evaluate(el => { el.scrollTop = 0 })
  await image.waitFor({ state: 'visible', timeout: 5000 })
  assert.equal(await original.evaluate(el => el.isConnected), false, '屏外已撤权的挂载不能复用')
  assert.equal(await page.evaluate(() => window.referenceMounts()), 2)
}, longDoc)

await scenario('折叠标题释放屏外与在场图形，包含引用子挂载的图形脱树后重新装配', async page => {
  await page.evaluate(() => window.hostRendererStep([window.installReferenceProbe()]))
  const image = page.locator('img[alt="t09draw"]')
  const scroller = page.locator('.cm-scroller')
  await image.waitFor({ state: 'visible' })
  await scroller.evaluate(el => { el.scrollTop = el.scrollHeight })
  await image.waitFor({ state: 'detached', timeout: 5000 })
  await page.evaluate(() => window.foldReference(0))
  assert.deepEqual(await page.evaluate(() => window.releasedReferences()), [0])
  await page.evaluate(() => window.foldReference())
  await scroller.evaluate(el => { el.scrollTop = 0 })
  await image.waitFor({ state: 'visible' })
  await page.evaluate(() => window.foldReference(0))
  assert.deepEqual(await page.evaluate(() => window.releasedReferences()), [0, 1])
  await page.evaluate(() => window.foldReference())
  assert.ok(await image.evaluate(el => window.mountReferenceChild(el.parentElement)))
  await scroller.evaluate(el => { el.scrollTop = el.scrollHeight })
  await image.waitFor({ state: 'detached', timeout: 5000 })
  assert.deepEqual(await page.evaluate(() => window.releasedReferences()), [0, 1, 2])
  await scroller.evaluate(el => { el.scrollTop = 0 })
  await image.waitFor({ state: 'visible' })
  assert.equal(await page.evaluate(() => window.referenceMounts()), 4)
}, longDoc)

const section = '# 图\n\n~~~t09draw\nhello-draw\n~~~\n\n说明\n' + '正文\n'.repeat(200)
await scenario('撤权立即让出屏外名额，超出上限只释放最早离开的有效图形', async page => {
  await page.evaluate(() => window.hostRendererStep([window.installReferenceProbe()]))
  const image = page.locator('img[alt="t09draw"]')
  async function jump(index) {
    await page.evaluate(pos => window.jumpToReference(pos), index * section.length + section.indexOf('说明'))
    await image.waitFor({ state: 'visible' })
  }
  const first = await image.elementHandle()
  for (let index = 1; index < 9; index++) await jump(index)
  assert.deepEqual(await page.evaluate(() => window.releasedReferences()), [])
  await page.evaluate(() => window.invalidateReference(4))
  await jump(9)
  assert.deepEqual(await page.evaluate(() => window.releasedReferences()), [4])
  await jump(0)
  assert.ok(await first.evaluate(el => el.isConnected))
  await jump(10)
  assert.deepEqual(await page.evaluate(() => window.releasedReferences()), [4, 1])
}, section.repeat(11))

await scenario('Live 同码图形：在屏外原图之前编辑，滚回仍保留各自的图片和编辑位置', async page => {
  await page.evaluate(() => window.hostRendererStep([window.installReferenceProbe()]))
  const scroller = page.locator('.cm-scroller')
  const image = page.locator('img[alt="t09draw"]')
  const first = await image.elementHandle()
  await scroller.evaluate(el => { el.scrollTop = el.scrollHeight })
  await page.waitForFunction(() => document.querySelector('img[alt="t09draw"]')?.complete)
  await page.waitForFunction(el => !el.isConnected, first, { timeout: 5000 })
  const last = await image.elementHandle()
  await scroller.evaluate(el => { el.scrollTop = 0 })
  await page.waitForFunction(el => el.isConnected, first, { timeout: 5000 })
  await page.locator('.cm-content').focus()
  await page.evaluate(() => window.focusEditorAt(2))
  await page.keyboard.insertText('甲')
  assert.ok(await page.evaluate(() => window.settleInputs()))
  await scroller.evaluate(el => { el.scrollTop = el.scrollHeight })
  await page.waitForFunction(el => el.isConnected && el.complete, last, { timeout: 5000 })
  assert.equal(await page.evaluate(() => window.referenceMounts()), 2)
  await image.hover()
  await page.locator('.vsidian-graphic-chrome-edit').click()
  const { text, from, to } = await page.evaluate(() => window.readEditor())
  assert.equal(from, text.lastIndexOf('```t09draw'))
  assert.equal(to, text.lastIndexOf('```') + 3)
  assert.equal(await last.evaluate(el => el.isConnected), false)
}, longDoc + '\n```t09draw\nhello-draw\n```\n')

await browser.close()
assetServer.close()
if (failed > 0) {
  console.error(`[T09] 失败 ${failed} / 通过 ${passed}`)
  process.exit(1)
}
console.log(`[T09] 全部通过：${passed}`)
