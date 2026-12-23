// 链接前置图标真实浏览器回归：生产控制器 + 真实 main.css，明暗主题下
// 校验绘制层（像素墨迹/几何/计算色）、Live 渲染态与源码态切换、本地图标
// （尾斜杠目录/宿主 stat 目录与文件/未命中 .md 兜底）、网络图标兜底地球
// 与安全 data URI 替换、设置热切换、点击图标/文字跳转、右键菜单，以及
// 阅读模式划选复制（虚拟化回收后）跳过图标节点。
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build, artifactPath, chromium, loadFixtureScript } from './runtime.mjs'
import { buildZhLocaleIsland } from './localeIsland.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const bundle = artifactPath(root, 'linkIcons/linkIcons.js')
await build({
  entryPoints: [path.join(root, 'test/browser/linkIconsFixture.ts')],
  bundle: true, outfile: bundle, format: 'iife',
  loader: { '.woff2': 'file', '.svg': 'file' }, assetNames: 'assets/[name]',
})

const DOC = [
  '# 链接图标',
  '',
  '本地 [文件](./说明.md) 与 [源码](./src/) 与 [第二关](./第二关) 与 [目录二](./目录二) 与 [待查](./待查) 与 [未命中](./未命中)。',
  '',
  '双链 [[笔记|别名]] 与自动 <https://example.com/auto> 与外链 [站点一](https://example.com/a?token=1) 与 [站点二](https://example.com/b) 与 [其他站](https://other.test/x) 与 [本机](http://127.0.0.1:8080/a)。',
  '',
  '页内 [跳转](#标题) 与图片链接 [![替代](图.png)](https://example.com/pic) 与 [[#标题]] 与邮箱 <user@example.com> 与协议 <ftp://example.com/x>。',
  '',
  '行内代码 `[代码](./x.md)` 不应出现图标。',
].join('\n')

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" fill="#2a7"/></svg>'
const SVG_DATA = `data:image/svg+xml;base64,${Buffer.from(SVG).toString('base64')}`
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aC1sAAAAASUVORK5CYII=', 'base64')
const PNG_DATA = `data:image/png;base64,${PNG.toString('base64')}`
const DOC_URI = 'file:///d%3A/notes/%E9%93%BE%E6%8E%A5.md'
const THEMES = {
  light: {
    link: 'rgb(53, 97, 139)',
    vars: '--vscode-editor-background:#fff; --vscode-editor-foreground:#202428; --vscode-descriptionForeground:#686f78; --vscode-textLink-foreground:#35618b;',
  },
  dark: {
    link: 'rgb(146, 188, 235)',
    vars: '--vscode-editor-background:#21252a; --vscode-editor-foreground:#e7edf3; --vscode-descriptionForeground:#aeb9c4; --vscode-textLink-foreground:#92bceb;',
  },
}

const { islandHtml } = await buildZhLocaleIsland(root)
const browser = await chromium.launch({
  headless: true, channel: process.env.VSIDIAN_TEST_BROWSER_CHANNEL || undefined,
})
let passed = 0
try {
  for (const [theme, palette] of Object.entries(THEMES)) {
    const page = await browser.newPage({
      viewport: { width: 1000, height: 700 },
      permissions: ['clipboard-read', 'clipboard-write'],
    })
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.setContent(`<html lang="zh-CN"><body class="${theme === 'dark' ? 'vscode-dark' : ''}">${islandHtml}<div id="app"></div></body></html>`)
    await page.addStyleTag({ content: `html, body { margin: 0; height: 100%; } body { ${palette.vars} --vscode-editor-font-family: "Segoe UI", sans-serif; --vscode-editor-font-size: 16px; --vscode-editor-line-height: 1.6; --vscode-font-family: "Segoe UI", sans-serif; }` })
    await page.addStyleTag({ path: bundle.replace(/\.js$/, '.css') })
    await loadFixtureScript(page, bundle)
    const countInk = async (locator, threshold = 24) => page.evaluate(async ({ base64, threshold }) => {
      const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${base64}`)).blob())
      const canvas = document.createElement('canvas')
      canvas.width = bitmap.width
      canvas.height = bitmap.height
      const context = canvas.getContext('2d')
      context.drawImage(bitmap, 0, 0)
      const data = context.getImageData(0, 0, bitmap.width, bitmap.height).data
      const background = [data[0], data[1], data[2]]
      let painted = 0
      for (let at = 0; at < data.length; at += 4) {
        if ([0, 1, 2].some((channel) => Math.abs(data[at + channel] - background[channel]) > threshold)) painted++
      }
      return painted
    }, { base64: (await locator.screenshot()).toString('base64'), threshold })
    const sent = () => page.evaluate(() => window.linkIconSent())
    const setting = (values) => page.evaluate((v) => window.setLinkIconSettings(v), values)
    const webRequests = async () => (await sent()).filter((m) => m.kind === 'linkIcon.web.resolve')

    // ---- Live：本地分类 + 宿主 stat + 网络 origin 去重 ----
    await page.evaluate((text) => {
      window.setLocalIconResponses({
        './第二关': { ok: true, targetKind: 'dir', name: '第二关' },
        './目录二': { ok: true, targetKind: 'dir', name: 'src' },
        './待查': { ok: true, targetKind: 'file', name: '待查.excalidraw.md' },
        './未命中': { ok: false },
        '笔记': { ok: true, targetKind: 'file', name: '笔记.md' },
      })
      window.initLinkIconDoc(text)
    }, DOC)
    await page.waitForFunction(() =>
      document.querySelectorAll('.vsidian-link-icon').length >= 12 &&
      document.querySelectorAll('.vsidian-link-icon img[data-icon]').length >= 7 &&
      document.querySelectorAll('img[data-icon="_fd_src"]').length >= 2 &&
      document.querySelector('img[data-icon="_f_excalidraw"]'))
    await page.waitForFunction(() =>
      window.linkIconSent().filter((m) => m.kind === 'linkIcon.web.resolve').length >= 2)
    const liveInfo = await page.evaluate(() => {
      const icons = [...document.querySelectorAll('.vsidian-link-icon')]
      const local = [...document.querySelectorAll('.vsidian-link-icon img[data-icon]')]
      const idCounts = {}
      for (const img of local) idCounts[img.dataset.icon] = (idCounts[img.dataset.icon] ?? 0) + 1
      return {
        total: icons.length,
        hidden: icons.filter((icon) => icon.hidden || getComputedStyle(icon).display === 'none').length,
        renderedIcons: document.querySelectorAll('[data-vsidian-rendered-link-icon="true"]').length,
        iconInsideLinkClass: document.querySelectorAll('.vsidian-link .vsidian-link-icon').length,
        wikilink: document.querySelectorAll('.vsidian-wikilink > .vsidian-link-icon').length,
        idCounts,
        svgFallback: document.querySelectorAll('.vsidian-link-icon svg').length,
        textContents: [...document.querySelectorAll('.vsidian-wikilink')].map((el) => el.textContent),
        anchorCount: document.querySelectorAll('.vsidian-view-reading a').length,
      }
    })
    assert.equal(liveInfo.total, 12, `Live 图标总数应为 12（实际 ${JSON.stringify(liveInfo)}）`)
    assert.equal(liveInfo.hidden, 0, '默认设置图标应可见')
    assert.equal(liveInfo.renderedIcons, 11, '普通/宽松/自动链接图标 widget 带独立 data 标记')
    assert.equal(liveInfo.iconInsideLinkClass, 0, '图标从不挂 .vsidian-link 类（链接选择器唯一）')
    assert.equal(liveInfo.wikilink, 1, '双链图标位于 vsidian-wikilink span 首位')
    assert.equal(liveInfo.textContents[0], '别名', '双链图标不得改变显示文字 textContent')
    assert.deepEqual(liveInfo.idCounts, {
      _f_markdown: 3, _fd_src: 2, _fd_default: 1, _f_excalidraw: 1,
    }, '本地文件/目录/待 stat/未命中兜底图标匹配')
    assert.equal(liveInfo.svgFallback, 5, '网络链接（含私网回环零请求兜底）加载中保持地球 SVG 兜底')
    const messages = await sent()
    const localRequests = messages.filter((m) => m.kind === 'linkIcon.local.resolve')
    assert.deepEqual(localRequests.map((m) => m.href).sort(), ['./第二关', './目录二', './待查', './未命中', '笔记'].sort(),
      '仅无后缀路径发宿主 stat（尾斜杠目录/显式扩展名零 stat）')
    assert.ok(localRequests.every((m) => m.sessionId === 'link-icon' && m.docUri === DOC_URI && m.sourceDocUri === undefined))
    const requests = await webRequests()
    assert.deepEqual(requests.map((m) => m.url).sort(), ['https://example.com', 'https://other.test'],
      '网络图标按 origin 去重/只发 origin（不暴露 path/query），纯图片链接不请求')
    assert.ok(requests.every((m) => m.theme === theme), `站点图标请求须携带当前主题极性（期望 ${theme}）`)
    assert.ok(requests.every((m) => !m.url.includes('token') && !m.url.includes('/a') && !m.url.includes('/auto')))
    passed++; console.log(`[${theme}] Live 分类/stat/origin 去重 ✓`)

    // ---- 绘制层：几何、颜色、墨迹（本地 SVG 图标与地球兜底）----
    const localIcon = page.locator('.vsidian-link-icon').first()
    const geometry = await localIcon.evaluate((el) => {
      const style = getComputedStyle(el)
      const rect = el.getBoundingClientRect()
      return {
        display: style.display, width: rect.width, height: rect.height,
        marginInlineEnd: style.marginInlineEnd, verticalAlign: style.verticalAlign,
        color: style.color, textDecoration: style.textDecorationLine, cursor: style.cursor,
        child: el.firstElementChild?.tagName.toLowerCase(),
      }
    })
    assert.equal(geometry.display, 'inline-block')
    assert.equal(geometry.child, 'img')
    assert.equal(geometry.cursor, 'pointer', 'Live 链接图标悬停应保持手型指针')
    assert.ok(Math.abs(geometry.width - geometry.height) < 0.5 && geometry.width >= 10 && geometry.width <= 24,
      `图标应为紧凑 1em 方块: ${JSON.stringify(geometry)}`)
    assert.equal(geometry.marginInlineEnd, '4px', '右间距 .25em（16px 字号）')
    assert.ok(geometry.verticalAlign.startsWith('-'), `基线对齐负偏移: ${geometry.verticalAlign}`)
    assert.equal(geometry.textDecoration, 'none', '下划线不穿过图标')
    assert.equal(geometry.color, palette.link, `图标颜色跟随链接色（${theme}）`)
    assert.ok(await countInk(localIcon) > 5, `${theme} 本地图标应有真实墨迹`)
    const webIcon = page.locator('.vsidian-link-icon:has(svg)').first()
    const webStyle = await webIcon.evaluate((el) => ({
      color: getComputedStyle(el).color,
      stroke: getComputedStyle(el.querySelector('svg')).color,
      svg: el.querySelector('svg') !== null,
      img: el.querySelector('img') !== null,
    }))
    assert.equal(webStyle.svg, true)
    assert.equal(webStyle.img, false)
    assert.equal(webStyle.color, palette.link, `地球兜底颜色跟随链接色（${theme}）`)
    assert.equal(webStyle.stroke, palette.link)
    assert.ok(await countInk(webIcon) > 3, `${theme} 地球 SVG 兜底应有真实墨迹`)
    passed++; console.log(`[${theme}] 绘制层几何/颜色/墨迹 ✓`)

    // ---- 收到安全 data URI：预加载后替换地球；失败保持兜底 ----
    const [exampleReq, otherReq] = [requests.find((m) => m.url === 'https://example.com'), requests.find((m) => m.url === 'https://other.test')]
    await page.evaluate(({ reqId, iconSrc }) => window.respondLinkIconWeb(reqId, { ok: true, iconSrc }), { reqId: exampleReq.reqId, iconSrc: SVG_DATA })
    await page.waitForFunction(() => document.querySelectorAll('.vsidian-link-icon img:not([data-icon])[src^="data:image/svg+xml"]').length >= 3)
    await page.evaluate((reqId) => window.respondLinkIconWeb(reqId, { ok: false }), otherReq.reqId)
    const afterWeb = await page.evaluate(() => ({
      siteImages: document.querySelectorAll('.vsidian-link-icon img:not([data-icon])[src^="data:image/svg+xml"]').length,
      fallback: document.querySelectorAll('.vsidian-link-icon svg').length,
      broken: [...document.querySelectorAll('.vsidian-link-icon img:not([data-icon])[src^="data:image/svg+xml"]')]
        .some((img) => !img.complete || img.naturalWidth === 0),
    }))
    assert.deepEqual(afterWeb, { siteImages: 3, fallback: 2, broken: false }, '站点 SVG data URI 预加载替换，失败与私网回环保持兜底')
    assert.ok(await countInk(page.locator('.vsidian-link-icon img:not([data-icon])[src^="data:image/svg+xml"]').first()) > 3,
      `${theme} 站点图标替换后应有真实墨迹`)
    assert.deepEqual(await page.evaluate(() => window.probeLinkIconPaint()), {
      visible: 12, localImages: 7, webImages: 3, webFallbacks: 2,
    }, `Live 视图 view.state.paint.linkIcons 应精确反映当前可见图标构成（${theme}）`)
    passed++; console.log(`[${theme}] 站点图标 SVG data URI 平滑替换/失败兜底 + paint 探针 ✓`)

    // ---- Live 光标进入源码态隐藏图标；点击图标/文字跳转；右键菜单 ----
    await page.evaluate((pos) => window.setLiveCursor(pos), DOC.indexOf('文件') + 1)
    await page.waitForFunction((expected) => document.querySelectorAll('.vsidian-link-icon').length === expected, 11)
    const sourceShown = await page.evaluate(() => document.querySelector('.cm-content')?.textContent ?? '')
    assert.ok(sourceShown.includes('[文件](./说明.md)'), '光标进入链接范围应显源码')
    await page.evaluate(() => window.setLiveCursor(0))
    await page.waitForFunction(() => document.querySelectorAll('.vsidian-link-icon').length === 12)
    const firstIcon = page.locator('.vsidian-link-icon[data-vsidian-rendered-link-icon="true"]').first()
    await page.evaluate(() => window.resetLinkIconSent())
    await firstIcon.click()
    await page.waitForFunction(() => window.linkIconSent().some((m) => m.kind === 'link.activate'))
    let activations = (await sent()).filter((m) => m.kind === 'link.activate')
    assert.equal(activations.length, 1)
    assert.equal(activations[0].href, './说明.md', '点击图标上报链接跳转意图')
    await page.evaluate(() => window.setLiveCursor(0))
    await page.waitForFunction(() => document.querySelectorAll('.vsidian-link-icon').length === 12)
    await page.evaluate(() => window.resetLinkIconSent())
    await page.locator('.vsidian-link', { hasText: '目录二' }).click()
    await page.waitForFunction(() => window.linkIconSent().some((m) => m.kind === 'link.activate'))
    activations = (await sent()).filter((m) => m.kind === 'link.activate')
    assert.equal(activations.at(-1).href, './目录二', '点击文字仍上报链接跳转意图')
    await page.evaluate(() => window.setLiveCursor(0))
    await page.waitForFunction(() => document.querySelectorAll('.vsidian-link-icon').length === 12)
    await page.locator('.vsidian-link-icon[data-vsidian-rendered-link-icon="true"]').first().click({ button: 'right' })
    await page.locator('.vsidian-context-menu').waitFor()
    assert.ok(await page.locator('.vsidian-context-menu').isVisible(), '右键点击图标打开链接右键菜单')
    const menuCommands = await page.evaluate(() =>
      [...document.querySelectorAll('.vsidian-context-menu button[data-vsidian-command]')]
        .map((btn) => btn.getAttribute('data-vsidian-command')))
    assert.deepEqual(menuCommands.slice(0, 5), ['openLink', 'copy', 'moreCopy', 'copyLinkAddress', 'copyLinkText'],
      '右键点击图标先显示打开链接，更多复制操作中优先展示地址和显示文字')
    await page.keyboard.press('Escape')
    await page.evaluate(() => window.setLiveCursor(0))
    passed++; console.log(`[${theme}] 源码态隐藏/点击图标与文字/右键菜单 ✓`)

    // ---- Reading：锚点注入、排除项、像素/颜色、设置热切换 ----
    await page.evaluate(() => window.setLinkIconMode('reading'))
    await page.waitForFunction(() =>
      document.querySelectorAll('.vsidian-view-reading .vsidian-link-icon').length === 12 &&
      document.querySelectorAll('.vsidian-view-reading .vsidian-link-icon img[data-icon]').length === 7 &&
      document.querySelectorAll('.vsidian-view-reading img[data-icon="_fd_src"]').length === 2 &&
      document.querySelector('.vsidian-view-reading img[data-icon="_f_excalidraw"]') &&
      document.querySelector('.vsidian-view-reading img[data-icon="_fd_default"]'))
    const readingInfo = await page.evaluate(() => {
      const view = document.querySelector('.vsidian-view-reading')
      const anchors = [...view.querySelectorAll('a')]
      const withIcon = anchors.filter((a) => a.querySelector(':scope > .vsidian-link-icon'))
      const map = Object.fromEntries(anchors.map((a) => [a.textContent.trim(), a.querySelector(':scope > .vsidian-link-icon')?.firstElementChild?.dataset.icon ?? null]))
      return {
        anchorCount: anchors.length,
        withIcon: withIcon.length,
        map,
        hidden: [...view.querySelectorAll('.vsidian-link-icon')].filter((i) => i.hidden || getComputedStyle(i).display === 'none').length,
        siteImages: view.querySelectorAll('.vsidian-link-icon img:not([data-icon])[src^="data:image/svg+xml"]').length,
        fallback: view.querySelectorAll('.vsidian-link-icon svg').length,
        firstIconFirstChild: anchors.find((a) => a.textContent.trim() === '文件')?.firstElementChild?.classList.contains('vsidian-link-icon'),
        linkText: anchors.find((a) => a.textContent.trim() === '文件')?.textContent,
        inPageIcon: anchors.find((a) => a.getAttribute('href') === '#标题')?.querySelector('.vsidian-link-icon') !== null,
        imageLinkIcon: anchors.find((a) => a.querySelector('img') && a.textContent.trim() === '')?.querySelector('.vsidian-link-icon') !== null,
      }
    })
    assert.equal(readingInfo.withIcon, 12, `Reading 图标数（实际 ${JSON.stringify(readingInfo)}）`)
    assert.equal(readingInfo.hidden, 0)
    assert.equal(readingInfo.firstIconFirstChild, true, 'Reading 图标位于锚点首位')
    assert.equal(readingInfo.linkText, '文件', 'Reading 图标无文本，锚点 textContent 不变')
    assert.equal(readingInfo.inPageIcon, false, '页内锚点无图标')
    assert.equal(readingInfo.imageLinkIcon, false, '纯图片链接无图标')
    assert.deepEqual({
      '文件': readingInfo.map['文件'], '源码': readingInfo.map['源码'], '第二关': readingInfo.map['第二关'],
      '目录二': readingInfo.map['目录二'], '待查': readingInfo.map['待查'], '未命中': readingInfo.map['未命中'],
    }, {
      '文件': '_f_markdown', '源码': '_fd_src', '第二关': '_fd_default',
      '目录二': '_fd_src', '待查': '_f_excalidraw', '未命中': '_f_markdown',
    })
    assert.equal(readingInfo.siteImages, 3)
    assert.equal(readingInfo.fallback, 2)
    const readingLocal = page.locator('.vsidian-view-reading a', { hasText: '文件' }).locator('.vsidian-link-icon')
    const readingStyle = await readingLocal.evaluate((el) => {
      const s = getComputedStyle(el)
      const r = el.getBoundingClientRect()
      return { color: s.color, width: r.width, height: r.height, display: s.display, margin: s.marginInlineEnd }
    })
    assert.equal(readingStyle.color, palette.link, 'Reading 图标继承链接色')
    assert.ok(Math.abs(readingStyle.width - readingStyle.height) < 0.5 && readingStyle.width >= 10 && readingStyle.width <= 24)
    assert.equal(readingStyle.display, 'inline-block')
    assert.equal(readingStyle.margin, '4px')
    assert.ok(await countInk(readingLocal) > 5, `${theme} Reading 本地图标应有真实墨迹`)
    const readingWeb = page.locator('.vsidian-view-reading a', { hasText: '其他站' }).locator('.vsidian-link-icon')
    assert.ok(await countInk(readingWeb) > 3, `${theme} Reading 地球兜底应有真实墨迹`)
    assert.deepEqual(await page.evaluate(() => window.probeLinkIconPaint()), {
      visible: 12, localImages: 7, webImages: 3, webFallbacks: 2,
    }, `Reading 视图 view.state.paint.linkIcons 应精确反映当前可见图标构成（${theme}）`)
    passed++; console.log(`[${theme}] Reading 图标注入/几何/颜色/墨迹 + paint 探针 ✓`)

    // ---- 设置热切换：link.icons 显隐、link.webIcons 回退且零请求 ----
    await setting({ 'link.icons': false })
    await page.waitForFunction(() => [...document.querySelectorAll('.vsidian-link-icon')].every((icon) => icon.hidden || getComputedStyle(icon).display === 'none'), null, { timeout: 3000 })
    assert.equal(await page.locator('.vsidian-view-reading .vsidian-link-icon:visible').count(), 0, '关闭总开关后图标立即隐藏')
    assert.deepEqual(await page.evaluate(() => window.probeLinkIconPaint()), {
      visible: 0, localImages: 0, webImages: 0, webFallbacks: 0,
    }, '关闭总开关后 view.state.paint.linkIcons 归零')
    await setting({ 'link.icons': true })
    await page.waitForFunction(() => document.querySelectorAll('.vsidian-view-reading .vsidian-link-icon:not([hidden])').length === 12)
    assert.equal(await page.locator('.vsidian-view-reading .vsidian-link-icon img:not([data-icon])[src^="data:image/svg+xml"]').count(), 3,
      '恢复总开关后已缓存站点图标立即重现')
    const beforeWebToggle = await webRequests()
    await setting({ 'link.webIcons': false })
    await page.waitForFunction(() => document.querySelectorAll('.vsidian-view-reading .vsidian-link-icon svg').length === 5)
    assert.deepEqual(await page.evaluate(() => window.probeLinkIconPaint()), {
      visible: 12, localImages: 7, webImages: 0, webFallbacks: 5,
    }, '关闭站点图标后 view.state.paint.linkIcons 应全部回退为地球')
    assert.equal(await page.locator('.vsidian-view-reading .vsidian-link-icon img[data-icon]').count(), 7,
      '关闭获取站点图标后本地图标保持显示')
    assert.equal((await webRequests()).length, beforeWebToggle.length, '关闭站点图标零新请求')
    await setting({ 'link.webIcons': true })
    await page.waitForFunction((count) => window.linkIconSent().filter((m) => m.kind === 'linkIcon.web.resolve').length > count,
      beforeWebToggle.length)
    const reopened = (await webRequests()).slice(beforeWebToggle.length)
    assert.deepEqual(reopened.map((m) => m.url).sort(), ['https://example.com', 'https://other.test'])
    const example2 = reopened.find((m) => m.url === 'https://example.com')
    const other2 = reopened.find((m) => m.url === 'https://other.test')
    await page.evaluate(({ reqId, iconSrc }) => window.respondLinkIconWeb(reqId, { ok: true, iconSrc }), { reqId: example2.reqId, iconSrc: PNG_DATA })
    await page.evaluate((reqId) => window.respondLinkIconWeb(reqId, { ok: false }), other2.reqId)
    await page.waitForFunction(() => document.querySelectorAll('.vsidian-view-reading .vsidian-link-icon img:not([data-icon])[src^="data:image/png"]').length === 3)
    assert.equal(await page.locator('.vsidian-view-reading .vsidian-link-icon svg').count(), 2)
    const imgColorScheme = await page.locator('.vsidian-view-reading .vsidian-link-icon img:not([data-icon])').first()
      .evaluate((el) => getComputedStyle(el).colorScheme)
    assert.equal(imgColorScheme, theme, `外链站点图 color-scheme 应匹配当前主题（${theme}）`)
    passed++; console.log(`[${theme}] 设置热切换显隐/站点回退/零请求 ✓`)

    // ---- 明暗主题热切换：自动按新主题重拉站点图标，切回命中缓存零新请求 ----
    const oppositeTheme = theme === 'dark' ? 'light' : 'dark'
    const beforeThemeSwitch = await webRequests()
    await page.evaluate((nextDark) => {
      document.body.className = nextDark ? 'vscode-dark' : 'vscode-light'
    }, oppositeTheme === 'dark')
    await page.waitForFunction((count) =>
      window.linkIconSent().filter((m) => m.kind === 'linkIcon.web.resolve').length >= count + 2,
    beforeThemeSwitch.length)
    const themeSwitched = (await webRequests()).slice(beforeThemeSwitch.length)
    assert.deepEqual(themeSwitched.map((m) => m.url).sort(), ['https://example.com', 'https://other.test'])
    assert.ok(themeSwitched.every((m) => m.theme === oppositeTheme),
      `切换至 ${oppositeTheme} 后应按新主题重新请求站点图标`)
    const swappedExample = themeSwitched.find((m) => m.url === 'https://example.com')
    const swappedOther = themeSwitched.find((m) => m.url === 'https://other.test')
    await page.evaluate(({ reqId, iconSrc }) => window.respondLinkIconWeb(reqId, { ok: true, iconSrc }),
      { reqId: swappedExample.reqId, iconSrc: SVG_DATA })
    await page.evaluate((reqId) => window.respondLinkIconWeb(reqId, { ok: false }), swappedOther.reqId)
    await page.waitForFunction(() => document.querySelectorAll('.vsidian-view-reading .vsidian-link-icon img:not([data-icon])[src^="data:image/svg+xml"]').length === 3)
    const afterSwapCount = (await webRequests()).length
    // 切回原主题应直接命中 webview 缓存，零新增网络请求并恢复原主题 PNG
    await page.evaluate((origDark) => {
      document.body.className = origDark ? 'vscode-dark' : ''
    }, theme === 'dark')
    await page.waitForFunction(() => document.querySelectorAll('.vsidian-view-reading .vsidian-link-icon img:not([data-icon])[src^="data:image/png"]').length === 3)
    assert.equal((await webRequests()).length, afterSwapCount, '切回已缓存主题应零新请求')
    passed++; console.log(`[${theme}] 明暗主题热切换与双主题缓存 ✓`)

    // ---- 紧邻前驱行内节点（**粗**[紧邻](./说明.md)）：点/右键图标左半区精准命中本链接 ----
    await page.evaluate(() => {
      window.setLinkIconMode('live')
      window.initLinkIconDoc('**粗**[紧邻](./说明.md) 与 <user@example.com>', 'live')
      window.resetLinkIconSent()
    })
    await page.waitForFunction(() => document.querySelectorAll('.vsidian-link-icon[data-vsidian-rendered-link-icon="true"]').length === 1)
    const adjIcon = page.locator('.vsidian-link-icon[data-vsidian-rendered-link-icon="true"]').first()
    await adjIcon.click({ position: { x: 2, y: 6 } })
    await page.waitForFunction(() => window.linkIconSent().some((m) => m.kind === 'link.activate'))
    assert.equal((await sent()).filter((m) => m.kind === 'link.activate').at(-1).href, './说明.md',
      '紧邻前驱节点时单击图标左半区仍须激活该链接')
    await page.evaluate(() => window.setLiveCursor(0))
    await page.waitForFunction(() => document.querySelectorAll('.vsidian-link-icon[data-vsidian-rendered-link-icon="true"]').length === 1)
    await adjIcon.click({ button: 'right', position: { x: 2, y: 6 } })
    await page.locator('.vsidian-context-menu').waitFor()
    const adjMenu = await page.evaluate(() =>
      [...document.querySelectorAll('.vsidian-context-menu button[data-vsidian-command]')]
        .map((btn) => btn.getAttribute('data-vsidian-command')))
    assert.deepEqual(adjMenu.slice(0, 5), ['openLink', 'copy', 'moreCopy', 'copyLinkAddress', 'copyLinkText'],
      '紧邻前驱节点时右键图标左半区仍须打开链接菜单')
    await page.keyboard.press('Escape')
    passed++; console.log(`[${theme}] 紧邻前驱节点图标左半区点击/右键 + 邮箱自动链零图标 ✓`)

    // ---- 阅读划选复制（真实剪贴板；长文虚拟化回收后逻辑序列化）----
    const copyPage = await browser.newPage({
      viewport: { width: 820, height: 420 },
      permissions: ['clipboard-read', 'clipboard-write'],
    })
    try {
      const copyErrors = []
      copyPage.on('pageerror', (error) => copyErrors.push(error.message))
      await copyPage.route('http://localhost/**', (route) => route.fulfill({
        contentType: 'text/html',
        body: `<!doctype html><html lang="zh-CN"><body class="${theme === 'dark' ? 'vscode-dark' : ''}">${islandHtml}<div id="app"></div></body></html>`,
      }))
      await copyPage.goto('http://localhost/')
      await copyPage.addStyleTag({ content: `html, body { margin: 0; height: 100%; } body { ${palette.vars} --vscode-editor-font-family: "Segoe UI", sans-serif; --vscode-editor-font-size: 16px; --vscode-editor-line-height: 1.6; --vscode-font-family: "Segoe UI", sans-serif; }` })
      await copyPage.addStyleTag({ path: bundle.replace(/\.js$/, '.css') })
      await copyPage.addScriptTag({ path: bundle })
      const firstParagraph = '前缀 [链接文字](./目标.md) 后缀。'
      const longDoc = [firstParagraph, ...Array.from({ length: 140 }, (_, i) => `第 ${i + 1} 段填充正文，保持阅读视图虚拟化回收窗口。`)].join('\n\n')
      await copyPage.evaluate((text) => window.initLinkIconDoc(text, 'reading'), longDoc)
      await copyPage.waitForFunction(() => document.querySelectorAll('.vsidian-view-reading .vsidian-link-icon').length >= 1)
      await copyPage.waitForFunction(() => {
        const view = document.querySelector('.vsidian-view-reading')
        return view && view.scrollHeight > view.clientHeight + 200
      })
      await copyPage.evaluate(() => {
        const view = document.querySelector('.vsidian-view-reading')
        const p = view.querySelector('p')
        const range = document.createRange()
        range.selectNodeContents(p)
        const selection = getSelection()
        selection.removeAllRanges()
        selection.addRange(range)
      })
      await copyPage.evaluate(() => {
        const view = document.querySelector('.vsidian-view-reading')
        view.scrollTop = view.scrollHeight
      })
      await copyPage.waitForFunction(() => document.querySelector('.vsidian-view-reading p')?.textContent !== '前缀 链接文字 后缀。' ||
        document.querySelectorAll('.vsidian-view-reading .vsidian-link-icon').length === 0)
      await copyPage.evaluate(() => navigator.clipboard.writeText('sentinel'))
      await copyPage.keyboard.press('Control+C')
      const copied = await copyPage.evaluate(async () => {
        const [item] = await navigator.clipboard.read()
        return {
          text: await (await item.getType('text/plain')).text(),
          html: item.types.includes('text/html') ? await (await item.getType('text/html')).text() : '',
        }
      })
      assert.equal(copied.text, '前缀 链接文字 后缀。', '阅读划选复制文本精确、无图标占位符')
      assert.ok(!copied.html.includes('vsidian-link-icon'), '复制 HTML 不得包含图标节点')
      assert.ok(!copied.html.includes('data:image'), '复制 HTML 不得包含图标图片数据')
      assert.ok(copied.html.includes('链接文字'))
      assert.deepEqual(copyErrors, [])
    } finally {
      await copyPage.close()
    }
    passed++; console.log(`[${theme}] 阅读划选复制跳过图标 ✓`)

    // ---- 通用图片相框 CSS 片段隔离：链接图标无白底/边框/圆角/阴影/内外边距，正文图保留相框 ----
    await page.evaluate((src) => {
      window.setImageResponseSrc(src)
      window.setLinkIconMode('live')
      window.initLinkIconDoc('合并 [合并后的查找逻辑（第 614-722 行）](./search.py) 与 [站点](https://example.com/py)。\n\n![正文对照](./body.png)', 'live')
      window.resetLinkIconSent()
    }, PNG_DATA)
    await page.waitForFunction(() =>
      document.querySelectorAll('.cm-content .vsidian-link-icon img[data-icon="_f_python"]').length === 1 &&
      document.querySelectorAll('.cm-content .vsidian-link-icon img:not([data-icon])[src^="data:image/png"]').length === 1 &&
      document.querySelector('.cm-content .vsidian-image[data-vsidian-img-state="loaded"] > img') !== null)
    const frameSelectors = [
      'img',
      '#app img',
      '#app .cm-content img',
      '#app .vsidian-view-reading img',
      '#app .cm-editor .cm-scroller img',
      '#app .cm-editor .cm-scroller .cm-content img',
      '#app .cm-editor .cm-scroller img:not(.cm-widgetBuffer)',
    ]
    const assertUnframedWidgetBuffers = async (selector) => {
      const buffers = await page.locator('.cm-content img.cm-widgetBuffer').evaluateAll((images) => images.map((img) => {
        const s = getComputedStyle(img)
        return {
          bgColor: s.backgroundColor,
          bgImage: s.backgroundImage,
          borderWidth: s.borderWidth,
          borderRadius: s.borderRadius,
          boxShadow: s.boxShadow,
          padding: s.padding,
          margin: s.margin,
        }
      }))
      assert.ok(buffers.length > 0, 'Live 视图应存在 cm-widgetBuffer 缓冲节点')
      for (const buffer of buffers) {
        assert.deepEqual(buffer, {
          bgColor: 'rgba(0, 0, 0, 0)',
          bgImage: 'none',
          borderWidth: '0px',
          borderRadius: '0px',
          boxShadow: 'none',
          padding: '0px',
          margin: '0px',
        }, `${selector} 不应给 cm-widgetBuffer 加相框`)
      }
    }
    const assertUnframedLinkIcons = async (scopeSelector, selector) => {
      const items = await page.locator(`${scopeSelector} .vsidian-link-icon > img:visible`).evaluateAll((images) => images.map((img) => {
        const s = getComputedStyle(img)
        const r = img.getBoundingClientRect()
        const slot = img.parentElement.getBoundingClientRect()
        return {
          icon: img.dataset.icon ?? 'web',
          bgColor: s.backgroundColor,
          bgImage: s.backgroundImage,
          borderWidth: s.borderWidth,
          borderRadius: s.borderRadius,
          boxShadow: s.boxShadow,
          padding: s.padding,
          margin: s.margin,
          fillSlot: Math.abs(r.width - slot.width) < 0.5 && Math.abs(r.height - slot.height) < 0.5,
        }
      }))
      assert.ok(items.length >= 2, `${scopeSelector} 下应有可见的本地 Python 与站点图标`)
      for (const item of items) {
        assert.deepEqual(item, {
          icon: item.icon,
          bgColor: 'rgba(0, 0, 0, 0)',
          bgImage: 'none',
          borderWidth: '0px',
          borderRadius: '0px',
          boxShadow: 'none',
          padding: '0px',
          margin: '0px',
          fillSlot: true,
        }, `${selector} 不应给 ${scopeSelector} 链接图标(${item.icon})加相框`)
      }
    }
    const checkContentImageFramed = async (imgSelector, selector) => {
      const state = await page.locator(imgSelector).evaluate((img) => {
        const s = getComputedStyle(img)
        return [s.backgroundColor, s.borderWidth, s.borderRadius, s.boxShadow !== 'none', s.padding, s.margin]
      })
      assert.deepEqual(state, ['rgb(255, 255, 255)', '1px', '4px', true, '4px', '2px'], `${selector} 仍应为正文图片保留相框`)
    }
    for (const selector of frameSelectors) {
      const frameStyle = await page.addStyleTag({ content: `
        ${selector} {
          background: white !important;
          border: 1px solid #0001 !important;
          border-radius: 4px !important;
          box-shadow: 0 2px 4px #0005 !important;
          padding: 4px !important;
          margin: 2px !important;
        }
      ` })
      if (selector !== '#app .vsidian-view-reading img') {
        await checkContentImageFramed('.cm-content .vsidian-image[data-vsidian-img-state="loaded"] > img', selector)
      }
      await assertUnframedLinkIcons('.cm-content', selector)
      await assertUnframedWidgetBuffers(selector)
      if (selector === '#app img') {
        await page.locator('.cm-content .cm-line').first().screenshot({
          path: artifactPath(root, `linkIcons/py-link-framed-snippet-live-${theme}.jpg`),
          type: 'jpeg', quality: 88,
        })
      }
      await frameStyle.evaluate((el) => el.remove())
    }
    await page.evaluate(() => window.setLinkIconMode('reading'))
    await page.waitForFunction(() =>
      document.querySelectorAll('.vsidian-view-reading .vsidian-link-icon img[data-icon="_f_python"]').length === 1 &&
      document.querySelectorAll('.vsidian-view-reading .vsidian-link-icon img:not([data-icon])[src^="data:image/png"]').length === 1 &&
      document.querySelector('.vsidian-view-reading img.vsidian-image[data-vsidian-img-state="loaded"]') !== null)
    for (const selector of ['img', '#app img', '#app .vsidian-view-reading img']) {
      const frameStyle = await page.addStyleTag({ content: `
        ${selector} {
          background: white !important;
          border: 1px solid #0001 !important;
          border-radius: 4px !important;
          box-shadow: 0 2px 4px #0005 !important;
          padding: 4px !important;
          margin: 2px !important;
        }
      ` })
      await checkContentImageFramed('.vsidian-view-reading img.vsidian-image[data-vsidian-img-state="loaded"]', selector)
      await assertUnframedLinkIcons('.vsidian-view-reading', selector)
      if (selector === '#app .vsidian-view-reading img') {
        await page.locator('.vsidian-view-reading p').first().screenshot({
          path: artifactPath(root, `linkIcons/py-link-framed-snippet-reading-${theme}.jpg`),
          type: 'jpeg', quality: 88,
        })
      }
      await frameStyle.evaluate((el) => el.remove())
    }
    await page.evaluate(() => window.setImageResponseSrc(undefined))
    passed++; console.log(`[${theme}] 通用图片相框 CSS 片段隔离（Live + Reading，正文图保留相框） ✓`)

    assert.deepEqual(errors, [], `${theme} 页面零未捕获异常`)
    await page.close()
  }
  console.log(`linkIcons: ${passed} 场景通过`)
} finally {
  await browser.close()
}
