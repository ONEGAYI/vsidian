// 统一右键菜单（#183/#184）的原生浏览器回归：真实布局（Chromium）下用真实右键、
// 真实键盘（Ctrl+Shift+C/Escape）与真实 hover 验证——Live 正文全域接管（空行
// 接管、头区不接管）、菜单浮层真实绘制与 fixed 定位、三簇分组线、安全降级
// 矩阵（表格/围栏区写操作置灰）、子菜单 hover 展开与右缘翻转、提示列小字
// 渲染、图标资产接线（#184：明暗两套真实加载 + mask 绘制 + 暗色主题切换）、
// 段落设置勾选（#184：按行结构点亮）、剪贴板四项桥链路（cut/copy/paste/
// selectAll）、块链接两项（自 blockMenu.mjs 迁移：标题链接/自动补写/既有
// id 复用）、链接场景三项（#439：四类链接渲染态与源码态右键、打开与真实
// Ctrl+单击消息同构对拍、复制两项桥载荷）。
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build, artifactPath, chromium, loadFixtureScript } from './runtime.mjs'
import { buildZhLocaleIsland } from './localeIsland.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const bundle = artifactPath(root, 'contextMenu/contextMenu.js')
await build({ entryPoints: [path.join(root, 'test/browser/contextMenuFixture.ts')],
  bundle: true, outfile: bundle, format: 'iife',
  loader: { '.svg': 'file' }, assetNames: 'assets/[name]' })
// #438 图形簇需要真实渲染成功态：mermaid 独立产物自建（入口与配置同
// esbuild.mjs 的 mermaid target——CI browser job 不跑 npm run compile，
// 引用 out/webview/mermaid.js 会因产物缺失而 404，套件须自包含）
const mermaidArtifact = artifactPath(root, 'mermaid.js')
await build({
  entryPoints: [path.join(root, 'src/webview/mermaidEntry.ts')],
  outfile: mermaidArtifact, bundle: true, platform: 'browser', format: 'iife',
  target: 'chrome118', minify: true, sourcemap: false, logLevel: 'silent',
})

// 行号（0 基）：0 `---` 1 头区行 2 `---` 3 空行 4 H1 5 空行 6 段落 7 空行
// 8 表格三行 11 空行 12 ```js 13 代码 14 ``` 15 空行 16 mermaid 三行
// 19 空行 20 已有 id 段（行尾 ^keep1——场景 N 块 id 双形态断言的在场形态）
const DOC = [
  '---',
  'title: 头区',
  '---',
  '',
  '# 标题甲',
  '',
  '普通段落一行',
  '',
  '| a | b |',
  '|---|---|',
  '| 1 | 2 |',
  '',
  '```js',
  'const a = 1',
  '```',
  '',
  '```mermaid',
  'graph TD; A-->B;',
  '```',
  '',
  '已有 id 的段落 ^keep1',
].join('\n')

// #94：菜单文案经 t() 取词（无岛回退键名会改变菜单测宽）——注入岛
const { islandHtml } = await buildZhLocaleIsland(root)
const browser = await chromium.launch({ headless: true,
  channel: process.env.VSIDIAN_TEST_BROWSER_CHANNEL || undefined })
let passed = 0
try {
  const page = await browser.newPage({ viewport: { width: 900, height: 560 } })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  // #184 图标接线：CSS 内资产 url 经 base href 走 route（esbuild 产物
  // assets/ 目录 fulfill）——统计真实加载并保证可解析
  const iconRequests = []
  await page.route('http://ctx.test/assets/*.svg', async (route) => {
    const name = path.basename(new URL(route.request().url()).pathname)
    iconRequests.push(name)
    await route.fulfill({ path: artifactPath(root, 'contextMenu/assets', name),
      contentType: 'image/svg+xml' })
  })
  // #438 mermaid 产物路由（懒加载 script.src → __vsidianMermaidUri 指向此处）
  await page.route('http://ctx.test/mermaid.js', async (route) => {
    await route.fulfill({ path: mermaidArtifact, contentType: 'text/javascript',
      headers: { 'Access-Control-Allow-Origin': '*' } })
  })
  await page.setContent(
    `<html><head><base href="http://ctx.test/"></head><body>${islandHtml}<div id="app"></div></body></html>`)
  await page.addStyleTag({ content: 'html, body { margin: 0; height: 100%; }' })
  await page.addStyleTag({ path: bundle.replace(/\.js$/, '.css') })
  await loadFixtureScript(page, bundle)
  await page.evaluate((text) => window.initContextMenu(text), DOC)
  await page.locator('.cm-line').first().waitFor()
  await page.waitForTimeout(120)
  const line = (n) => page.locator('.cm-line').nth(n)
  const menuButton = command => page.locator(`.vsidian-context-menu button[data-vsidian-command="${command}"]`)
  const childrenOf = command => menuButton(command).evaluate(btn =>
    [...btn.nextElementSibling.querySelectorAll('button')].map(child => child.dataset.vsidianCommand))
  const clickChild = async (parent, command) => {
    await menuButton(parent).hover()
    await menuButton(command).click()
  }

  // ---- 场景 A：真实右键普通段弹出统一菜单（绘制 + 三簇 + 分组线 + 取词） ----
  await line(6).click({ button: 'right', position: { x: 60, y: 6 } })
  let state = await page.evaluate(() => window.readMenu())
  assert.ok(state.menuRect && state.menuRect.width > 100, '右键后菜单应有布局盒（真实绘制）')
  assert.equal(state.menuPosition, 'fixed', '菜单应为视口系 fixed 定位')
  assert.notEqual(state.menuBackground, 'rgba(0, 0, 0, 0)', '菜单背景应真实绘制')
  assert.equal(state.separatorCount, 2, `三簇应恰两条分组线（实际 ${state.separatorCount}）`)
  assert.deepEqual(state.topCommands, [
    'copy', 'moreCopy', 'wikilink', 'link',
    'textFormat', 'paragraphStyle', 'insert',
    'cut', 'paste', 'pastePlain', 'selectAll',
  ], `普通段顶级命令序列（实际 ${JSON.stringify(state.topCommands)}）`)
  assert.deepEqual(await childrenOf('moreCopy'), ['copyPlain', 'copyRich', 'copyMarkdown', 'copyQuote', 'copyBlockLink'])
  assert.ok((await menuButton('copyBlockLink').textContent()).includes('复制块链接'))
  assert.ok(state.topTexts.includes('更多复制操作') && state.topTexts.includes('粘贴'),
    `菜单文案应取 zh 语言包（实际 ${JSON.stringify(state.topTexts)}）`)
  passed++
  console.log('[统一菜单回归][PASS] 真实右键普通段：绘制、三簇、分组线与取词')

  // ---- 场景 B：分组线真实绘制（computed 非零厚度）+ 提示列渲染 ----
  const sepPainted = await page.evaluate(() => {
    const sep = document.querySelector('.vsidian-context-menu-separator')
    if (!sep) return false
    const style = getComputedStyle(sep)
    return style.borderTopWidth !== '0px' && style.display !== 'none'
  })
  assert.ok(sepPainted, '分组线应真实绘制（边框厚度非零）')
  const hintState = await page.evaluate(() => ({
    cut: window.readMenu().hintOf('cut'),
    selectAll: window.readMenu().hintOf('selectAll'),
    wikilink: window.readMenu().hintOf('wikilink'),
    hintRight: (() => {
      // 取剪贴板簇顶级项（可见）的提示列——子菜单默认 display:none 几何为 0
      const hint = document.querySelector('button[data-vsidian-command="cut"] .vsidian-context-menu-hint')
      if (!hint) return null
      const item = hint.closest('button').getBoundingClientRect()
      const hintRect = hint.getBoundingClientRect()
      return hintRect.right > item.left + (item.right - item.left) / 2
    })(),
    hintSmall: (() => {
      const hint = document.querySelector('button[data-vsidian-command="cut"] .vsidian-context-menu-hint')
      const label = hint ? hint.closest('button').querySelector('.vsidian-context-menu-label') : null
      if (!hint || !label) return null
      return Number.parseFloat(getComputedStyle(hint).fontSize) <
        Number.parseFloat(getComputedStyle(label).fontSize)
    })(),
    hintDim: (() => {
      // 用户明确要求的「浅一点」：降低不透明度（review-loops 补断言——此前
      // opacity 只活在 CSS，删改规则无测试失败）
      const hint = document.querySelector('button[data-vsidian-command="cut"] .vsidian-context-menu-hint')
      if (!hint) return null
      return Number.parseFloat(getComputedStyle(hint).opacity) < 1
    })(),
  }))
  assert.equal(hintState.cut, 'Ctrl+X', '剪切提示列固定显示 Ctrl+X')
  assert.equal(hintState.selectAll, 'Ctrl+A', '全选提示列固定显示 Ctrl+A')
  assert.equal(hintState.wikilink, null, '未绑定项提示列不占位')
  assert.ok(hintState.hintRight, '提示列应右对齐（位于项右半区）')
  assert.ok(hintState.hintSmall, '提示列字号应小于菜单项文字（不抢戏）')
  assert.ok(hintState.hintDim, '提示列应降低不透明度（弱化不抢戏，用户明确要求）')
  passed++
  console.log('[统一菜单回归][PASS] 分组线绘制 + 提示列右对齐小字 + 未绑定不占位')

  // ---- 场景 C：图标资产接线（#184：29 枚 mask 有 url + 真实加载 + 真实绘制 + H1 徽标——含 Callout 与脚注） ----
  const iconState = await page.evaluate(() => {
    const icons = [...document.querySelectorAll('.vsidian-context-menu [data-icon]')]
    return {
      keys: icons.map((el) => el.dataset['icon']),
      noUrl: icons.filter((el) => !getComputedStyle(el).maskImage.includes('url(')).map((el) => el.dataset['icon']),
      notLight: icons.filter((el) => !getComputedStyle(el).maskImage.includes('light-')).map((el) => el.dataset['icon']),
      badge: window.readMenu().badgeOf('heading1'),
    }
  })
  assert.equal(new Set(iconState.keys).size, 29, `菜单应引用 29 枚接线图标（实际 ${JSON.stringify([...new Set(iconState.keys)])}）`)
  assert.ok(iconState.keys.includes('footnote'))
  assert.deepEqual(iconState.noUrl, [], `全部图标位 mask 应有资产 url（缺 ${JSON.stringify(iconState.noUrl)}）`)
  assert.deepEqual(iconState.notLight, [], `默认亮色页面应指向 light 资产（偏 ${JSON.stringify(iconState.notLight)}）`)
  assert.equal(iconState.badge, 'H1', '段落设置 H1 档用文字徽标（不经生图）')
  await page.waitForFunction(() =>
    performance.getEntriesByType('resource').filter((entry) =>
      entry.name.endsWith('.svg') && entry.name.includes('/light-')).length >= 29)
  assert.ok(iconRequests.filter((name) => name.startsWith('light-')).length >= 29,
    `亮色图标资产应真实网络加载（实际 ${iconRequests.length} 次）`)
  // 顶级项图标真实绘制（mask 遮罩后非纯背景——照 quickActions 像素分析先例）
  const iconPaint = async (selector) => {
    const png = await page.locator(selector).screenshot()
    return page.evaluate(async (base64) => {
      const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${base64}`)).blob())
      const canvas = document.createElement('canvas')
      canvas.width = bitmap.width
      canvas.height = bitmap.height
      const context = canvas.getContext('2d')
      context.drawImage(bitmap, 0, 0)
      const data = context.getImageData(0, 0, bitmap.width, bitmap.height).data
      const colors = new Set()
      const base = [...data.slice(0, 3)]
      let paintedPixels = 0
      for (let at = 0; at < data.length; at += 4) {
        const color = [data[at], data[at + 1], data[at + 2]]
        colors.add(color.join(','))
        if (color.some((channel, index) => Math.abs(channel - base[index]) > 30)) {
          paintedPixels++
        }
      }
      return { colors: colors.size, paintedPixels }
    }, png.toString('base64'))
  }
  const brush = await iconPaint(".vsidian-context-menu [data-icon='textFormat']")
  assert.ok(brush.colors > 2 && brush.paintedPixels > 4, `textFormat 笔刷图标应真实绘制（${JSON.stringify(brush)}）`)
  const clipboard = await iconPaint(".vsidian-context-menu [data-icon='paste']")
  assert.ok(clipboard.colors > 2 && clipboard.paintedPixels > 4, `paste 图标应真实绘制（${JSON.stringify(clipboard)}）`)
  passed++
  console.log('[统一菜单回归][PASS] 图标接线：29 枚 mask 资产、真实加载与绘制、H1 徽标')

  // #441：从真实右键菜单截图数墨迹像素；mask url 存在但资产未加载时也必须失败。
  const assertSceneIconPaint = async (entries) => {
    for (const theme of ['vscode-light', 'vscode-dark', 'vscode-high-contrast']) {
      await page.evaluate((value) => {
        document.body.classList.remove('vscode-light', 'vscode-dark', 'vscode-high-contrast')
        document.body.classList.add(value)
      }, theme)
      for (const [command, key] of entries) {
        const parent = await menuButton(command).evaluate(btn =>
          btn.closest('.vsidian-context-menu-submenu')?.previousElementSibling.dataset.vsidianCommand)
        if (parent) await menuButton(parent).hover()
        const mask = await page.evaluate((value) => window.readMenu().iconMaskOf(value), command)
        const prefix = theme === 'vscode-light' ? 'light' : 'dark'
        assert.ok(mask?.includes(`${prefix}-${key}.svg`), `${theme} ${command} 应接入 ${prefix}-${key}.svg（实际 ${mask}）`)
        const paint = await iconPaint(`.vsidian-context-menu button[data-vsidian-command='${command}'] [data-icon='${key}']`)
        assert.ok(paint.colors > 2 && paint.paintedPixels > 4,
          `${theme} ${command} 的 18px 图标应真实绘制（${JSON.stringify(paint)}）`)
      }
    }
    await page.evaluate(() => {
      document.body.classList.remove('vscode-dark', 'vscode-high-contrast')
      document.body.classList.add('vscode-light')
    })
  }

  // ---- 场景 C2：暗色主题图标切换（body.vscode-dark → dark 资产加载） ----
  const darkPage = await browser.newPage({ viewport: { width: 900, height: 560 } })
  const darkErrors = []
  darkPage.on('pageerror', (error) => darkErrors.push(error.message))
  const darkRequests = []
  await darkPage.route('http://ctx.test/assets/*.svg', async (route) => {
    const name = path.basename(new URL(route.request().url()).pathname)
    darkRequests.push(name)
    await route.fulfill({ path: artifactPath(root, 'contextMenu/assets', name),
      contentType: 'image/svg+xml' })
  })
  await darkPage.setContent(
    `<html><head><base href="http://ctx.test/"></head><body class="vscode-dark">${islandHtml}<div id="app"></div></body></html>`)
  await darkPage.addStyleTag({ content: 'html, body { margin: 0; height: 100%; }' })
  await darkPage.addStyleTag({ path: bundle.replace(/\.js$/, '.css') })
  await loadFixtureScript(darkPage, bundle)
  await darkPage.evaluate((text) => window.initContextMenu(text), DOC)
  await darkPage.locator('.cm-line').first().waitFor()
  await darkPage.waitForTimeout(120)
  await darkPage.locator('.cm-line').nth(6).click({ button: 'right', position: { x: 60, y: 6 } })
  const darkState = await darkPage.evaluate(() => {
    const icons = [...document.querySelectorAll('.vsidian-context-menu [data-icon]')]
    return {
      uniqueKeys: new Set(icons.map((el) => el.dataset['icon'])).size,
      notDark: icons.filter((el) => !getComputedStyle(el).maskImage.includes('dark-')).map((el) => el.dataset['icon']),
    }
  })
  assert.equal(darkState.uniqueKeys, 29, '暗色页应同样引用 29 枚接线图标')
  assert.deepEqual(darkState.notDark, [], `暗色主题应指向 dark 资产（偏 ${JSON.stringify(darkState.notDark)}）`)
  await darkPage.waitForFunction(() =>
    performance.getEntriesByType('resource').filter((entry) =>
      entry.name.endsWith('.svg') && entry.name.includes('/dark-')).length >= 29)
  assert.ok(darkRequests.filter((name) => name.startsWith('dark-')).length >= 29,
    `暗色图标资产应真实网络加载（实际 ${darkRequests.length} 次）`)
  assert.deepEqual(darkErrors, [], '暗色页无未捕获异常')
  await darkPage.close()
  passed++
  console.log('[统一菜单回归][PASS] 暗色主题：图标切换 dark 资产并真实加载')

  // ---- 场景 D：子菜单 hover 展开 + 翻转（视口右缘右键）----
  const submenu = page.locator('.vsidian-context-menu-host', { has: page.locator('button[data-vsidian-command="textFormat"]') })
  await submenu.hover()
  await page.waitForTimeout(80)
  state = await page.evaluate(() => window.readMenu())
  let opened = state.submenus.find((s) => s.display === 'block')
  assert.ok(opened, 'hover 父项宿主应展开子菜单（:hover 主通道）')
  // 右缘翻转发判定在装配期——菜单打开于 x=60 右侧空间充足，应向右不翻转
  assert.ok(!opened.flipped, '右侧空间充足时子菜单不翻转')
  passed++
  console.log('[统一菜单回归][PASS] 子菜单 hover 展开（右侧空间充足不翻转）')

  // 关菜单 → 正文右侧真实右键，避开右边的预览地图：子菜单应装配期翻左
  await page.evaluate(() => window.post({ kind: 'contextMenu.test.menuClose' }))
  await page.mouse.move(400, 300) // 挪走指针，解除上一场景的 hover 悬停态
  const lineBox = await line(6).boundingBox()
  assert.ok(lineBox, '前置：待右击的正文行可见')
  const x = Math.min(870, Math.floor(lineBox.x + lineBox.width - 8))
  const y = lineBox.y + 6
  assert.ok(await line(6).evaluate((el, { x, y }) => document.elementFromPoint(x, y)?.closest('.cm-line') === el,
    { x, y }), '前置：右键命中正文而不是预览地图')
  await page.mouse.click(x, y, { button: 'right' })
  state = await page.evaluate(() => window.readMenu())
  assert.ok(state.menuExists, '前置：视口右缘菜单已打开')
  assert.ok(state.menuRect && state.menuRect.x < x, '右键位置确实触发顶级菜单向左钳制')
  assert.ok(state.menuRect && state.menuRect.x + state.menuRect.width <= 900 + 1,
    `菜单右缘 clamp 不越出视口（实际 ${state.menuRect && state.menuRect.x + state.menuRect.width}）`)
  const flipped = state.submenus.filter((s) => s.flipped)
  // #656（T05）三级路径修订：三级菜单锚在（已翻左的）二级项宿主内，按
  // 自身锚位独立判定右/左——锚位在屏幕中部时右侧放得下即不翻（「全部
  // 翻左」是纯两级时代的断言）。翻转的实质验收 = 每条菜单面都不溢出
  // 视口：顶级 clamp 已断言，二级（顶级宿主的 submenu）全部翻左，三级
  // 独立判定（DOM 序前四个 = 顶级宿主的 submenu，末位 = 三级）
  assert.ok(flipped.length >= 4 && state.submenus.slice(0, 4).every((s) => s.flipped),
    `视口右缘打开时顶级宿主的全部子菜单应装配期翻左（实际 ${state.submenus.map((s) => s.flipped)}）`)
  // 翻转后子菜单真实展开（hover 父项宿主）不溢出视口左缘
  await page.locator('.vsidian-context-menu button[data-vsidian-command="textFormat"]').hover()
  await page.waitForTimeout(80)
  state = await page.evaluate(() => window.readMenu())
  const textFmtSub = state.submenus[1]
  assert.ok(textFmtSub.display === 'block', '翻转态子菜单仍可 hover 展开')
  assert.ok(textFmtSub.rect.left >= -1, `翻转后子菜单不得溢出视口左缘（实际 left=${textFmtSub.rect.left}）`)
  await page.mouse.move(400, 300)
  await page.evaluate(() => window.post({ kind: 'contextMenu.test.menuClose' }))
  passed++
  console.log('[统一菜单回归][PASS] 视口右缘：子菜单装配期左翻（不溢出屏幕）')

  // ---- 场景 E：子菜单叶命令真实点击（bold 写回一笔） ----
  // 选区经钩子开菜单保持（真实右键的 mousedown 会扰动既有选区——选区内
  // 右键保留选区是浏览器行为，测试以钩子通道隔离该变量；真实右键路径由
  // 场景 A/D/F/G/H 覆盖）
  await page.evaluate(({ from, to, pos }) => {
    window.setSelection(from, to)
    window.post({ kind: 'contextMenu.test.contextMenu', pos })
  }, { from: DOC.indexOf('普通'), to: DOC.indexOf('普通') + 2, pos: DOC.indexOf('普通') + 1 })
  // 子菜单默认 display:none：先 hover 父项展开（子菜单在宿主内，hover 保持）
  await page.locator('.vsidian-context-menu button[data-vsidian-command="textFormat"]').hover()
  await page.waitForTimeout(60)
  await page.locator('.vsidian-context-menu button[data-vsidian-command="bold"]').click()
  state = await page.evaluate(() => window.readMenu())
  assert.ok(!state.menuExists, '叶命令执行后菜单应关闭')
  assert.ok(state.text.includes('**普通**'), `子菜单 bold 应真实写回（实际片段 ${state.text.slice(20, 40)}）`)
  const sentAfterBold = await page.evaluate(() => window.sent())
  assert.equal(sentAfterBold.filter((m) => m.kind === 'edit.request').length, 1,
    'bold 走标准出站一笔')
  passed++
  console.log('[统一菜单回归][PASS] 子菜单叶命令真实点击：写回一笔')

  // ---- 场景 F：空行接管 + 头区不接管 ----
  await page.evaluate(() => window.clearSent())
  await line(3).click({ button: 'right', position: { x: 40, y: 6 } })
  state = await page.evaluate(() => window.readMenu())
  assert.ok(state.menuExists, '空行右键应接管（全域接管验收线）')
  assert.ok(!state.allCommands.includes('copyBlockLink'), '空行无块目标：复制块链接隐藏')
  await page.evaluate(() => window.post({ kind: 'contextMenu.test.menuClose' }))
  await line(1).click({ button: 'right', position: { x: 40, y: 6 } })
  state = await page.evaluate(() => window.readMenu())
  assert.ok(!state.menuExists, 'frontmatter 头区右键不接管（原生菜单照常）')
  passed++
  console.log('[统一菜单回归][PASS] 空行接管 + 头区不接管')

  // ---- 场景 G：安全降级矩阵（表格网格/围栏卡片/图形块上真实右键——
  // 各区的呈现层元素：grid 行、代码卡片行、mermaid 渲染容器） ----
  await page.locator('.vsidian-table-grid-row').first().click({ button: 'right', position: { x: 30, y: 8 } })
  state = await page.evaluate(() => window.readMenu())
  assert.ok(state.disabledCommands.includes('wikilink'), '表格行：新增链接（wikilink）置灰')
  assert.ok(state.disabledCommands.includes('link'), '表格行：新增外部链接置灰')
  assert.ok(state.disabledCommands.includes('textFormat'), '表格行：簇 2 父项置灰')
  assert.ok(state.disabledCommands.includes('bold'), '表格行：簇 2 子项置灰')
  assert.ok(!state.disabledCommands.includes('copyBlockLink'), '表格行：块链接可用（整块）')
  assert.ok(!state.disabledCommands.includes('selectAll'), '表格行：剪贴板可用')
  await page.evaluate(() => window.post({ kind: 'contextMenu.test.menuClose' }))
  await page.locator('.vsidian-code-card-line').first().click({ button: 'right', position: { x: 30, y: 8 } })
  state = await page.evaluate(() => window.readMenu())
  assert.ok(state.disabledCommands.includes('textFormat'), '围栏代码区：簇 2 整簇置灰')
  assert.ok(!state.disabledCommands.includes('copyBlockLink'), '围栏区：块链接可用（整块）')
  await page.evaluate(() => window.post({ kind: 'contextMenu.test.menuClose' }))
  await page.locator('.vsidian-mermaid').first().click({ button: 'right', position: { x: 40, y: 40 } })
  state = await page.evaluate(() => window.readMenu())
  assert.ok(state.disabledCommands.includes('textFormat'), '图形块（mermaid）：簇 2 整簇置灰')
  await page.evaluate(() => window.post({ kind: 'contextMenu.test.menuClose' }))
  passed++
  console.log('[统一菜单回归][PASS] 安全降级矩阵：表格/围栏/图形块逐区域置灰')

  // ---- 场景 T1（#437）：表格簇真实右键呈现——13 项分组、簇位与 3 条分组
  // 线、labelParams 序号取词（选择第 {n} 行）、默认未绑定不占位 ----
  await page.evaluate(() => window.clearSent())
  const TABLE_DOC = '正文一段\n\n| a | b |\n|---|---|\n| 1 | 2 |\n| 3 | 4 |\n'
  await page.evaluate((t) => window.initContextMenu(t), TABLE_DOC)
  await page.waitForTimeout(120)
  // 数据行 2（| 3 | 4 |）真实右键：网格行序 = 表头 + 数据行（分隔行非网格行）
  await page.locator('.vsidian-table-grid-row').nth(2).click({ button: 'right', position: { x: 30, y: 8 } })
  state = await page.evaluate(() => window.readMenu())
  const TABLE_CLUSTER = ['insertRowAbove', 'insertRowBelow', 'insertColumnLeft', 'insertColumnRight',
    'deleteRow', 'deleteColumn', 'deleteTable', 'selectTableRow', 'selectTableColumn',
    'selectWholeTable', 'copyTableMarkdown', 'tableQuoteRemove', 'tableQuoteAdd']
  assert.deepEqual(state.topCommands, [
    'copyCell', 'moreCopy', 'wikilink', 'link',
    'tableInsert', 'tableDelete', 'tableSelect', 'tableQuote', 'columnAlignment', 'exportTable',
    'textFormat', 'paragraphStyle', 'insert',
    'cut', 'paste', 'pastePlain', 'selectAll',
  ], `表格区顶级命令应以表格簇居第二簇（实际 ${JSON.stringify(state.topCommands)}）`)
  assert.deepEqual(await childrenOf('tableInsert'), TABLE_CLUSTER.slice(0, 4))
  assert.deepEqual(await childrenOf('tableDelete'), TABLE_CLUSTER.slice(4, 7))
  assert.deepEqual(await childrenOf('tableSelect'), TABLE_CLUSTER.slice(7, 10))
  assert.deepEqual(await childrenOf('tableQuote'), TABLE_CLUSTER.slice(11))
  assert.deepEqual(await childrenOf('columnAlignment'), [
    'alignColumnLeft', 'alignColumnCenter', 'alignColumnRight', 'alignColumnDefault',
  ])
  assert.deepEqual(await childrenOf('exportTable'), ['exportCsv', 'exportTsv', 'exportTableMarkdown'])
  assert.ok((await childrenOf('moreCopy')).includes('copyTableMarkdown'))
  assert.equal(state.separatorCount, 3, `四簇（链接/表格/块格式/剪贴板）应 3 条分组线（实际 ${state.separatorCount}）`)
  // labelParams 渲染：选择行/列显示 1 基序号（zh 语言包 {n} 插值——命中第 3 行）
  const rowLabel = await page.evaluate(() =>
    document.querySelector('button[data-vsidian-command="selectTableRow"] .vsidian-context-menu-label')?.textContent ?? null)
  assert.equal(rowLabel, '选择第 3 行', `选择行文案应参数化显示命中行序（实际 ${JSON.stringify(rowLabel)}）`)
  // 顶层表：移除引用块置灰（0 层不可减）、增一层亮
  assert.ok(state.disabledCommands.includes('tableQuoteRemove'), '顶层表：移除引用块置灰')
  assert.ok(!state.disabledCommands.includes('tableQuoteAdd'), '顶层表：增一层引用可用')
  const unboundHint = await page.evaluate(() => window.readMenu().hintOf('insertRowBelow'))
  assert.equal(unboundHint, null, '默认未绑定的结构项提示列不占位')
  await assertSceneIconPaint([
    ['insertRowAbove', 'insertRowAbove'], ['insertRowBelow', 'insertRowBelow'],
    ['insertColumnLeft', 'insertColumnLeft'], ['insertColumnRight', 'insertColumnRight'],
    ['deleteRow', 'deleteRow'], ['deleteColumn', 'deleteColumn'], ['deleteTable', 'deleteTable'],
    ['selectTableRow', 'selectRow'], ['selectTableColumn', 'selectColumn'],
  ])
  await page.evaluate(() => window.post({ kind: 'contextMenu.test.menuClose' }))
  // 用户自绑键位后重开菜单：提示列显示生效绑定（键位注册表派生）
  await page.evaluate(() => window.post({
    kind: 'keybindings.changed', overrides: { insertRowBelow: ['ctrl+alt+r'] },
  }))
  await page.locator('.vsidian-table-grid-row').nth(2).click({ button: 'right', position: { x: 30, y: 8 } })
  const boundHint = await page.evaluate(() => window.readMenu().hintOf('insertRowBelow'))
  assert.equal(boundHint, 'Ctrl+Alt+R', '用户自绑键位应在提示列显示（注册表派生）')
  await page.evaluate(() => window.post({ kind: 'keybindings.changed', overrides: {} }))
  await page.evaluate(() => window.post({ kind: 'contextMenu.test.menuClose' }))
  passed++
  console.log('[统一菜单回归][PASS] 表格簇呈现：13 项分组、簇位、序号取词、提示列绑定派生')

  // ---- 场景 T2（#437）：结构项真实点击——下方插入行后表格形状正确 ----
  await page.evaluate(() => window.clearSent())
  await page.evaluate((t) => window.initContextMenu(t), TABLE_DOC)
  await page.waitForTimeout(120)
  await page.locator('.vsidian-table-grid-row').nth(2).click({ button: 'right', position: { x: 30, y: 8 } })
  await clickChild('tableInsert', 'insertRowBelow')
  state = await page.evaluate(() => window.readMenu())
  assert.ok(!state.menuExists, '结构项执行后菜单关闭')
  assert.ok(state.text.includes('| 3 | 4 |\n| | |'), `下方插入行后表格形状正确（实际 ${JSON.stringify(state.text.split('\n').slice(1, 7))}）`)
  await page.waitForTimeout(300) // 出站去抖收敛
  const structSent = await page.evaluate(() => window.sent())
  assert.equal(structSent.filter((m) => m.kind === 'edit.request').length, 1, '插行走标准出站一笔')
  passed++
  console.log('[统一菜单回归][PASS] 表格结构项：真实点击插行、形状与出站粒度')

  // ---- 场景 T3（#437）：引用层级项真实点击——各行前缀统一 +1 层 ----
  await page.evaluate(() => window.clearSent())
  const QUOTE_DOC = '引用表\n\n> | a | b |\n> |---|---|\n> | 1 | 2 |\n'
  await page.evaluate((t) => window.initContextMenu(t), QUOTE_DOC)
  await page.waitForTimeout(120)
  // 引用表网格行真实右键（命中数据行）→ 增一层引用
  await page.locator('.vsidian-table-grid-row').nth(1).click({ button: 'right', position: { x: 30, y: 8 } })
  state = await page.evaluate(() => window.readMenu())
  assert.ok(!state.disabledCommands.includes('tableQuoteRemove'), '单层引用表：移除引用块可用')
  await assertSceneIconPaint([['tableQuoteRemove', 'removeQuote']])
  await clickChild('tableQuote', 'tableQuoteAdd')
  state = await page.evaluate(() => window.readMenu())
  assert.ok(!state.menuExists, '层级项执行后菜单关闭')
  const quotedLines = state.text.split('\n').slice(2, 5)
  assert.deepEqual(quotedLines, ['> > | a | b |', '> > |---|---|', '> > | 1 | 2 |'],
    `增一层后各行前缀正确（实际 ${JSON.stringify(quotedLines)}）`)
  await page.waitForTimeout(300)
  const quoteSent = await page.evaluate(() => window.sent())
  assert.equal(quoteSent.filter((m) => m.kind === 'edit.request').length, 1, '层级变换走标准出站一笔')
  passed++
  console.log('[统一菜单回归][PASS] 引用层级项：真实点击增层、各行前缀正确')

  // ---- 表格格区：普通「复制」从置灰变为可用，右键点在选区外仍只复制高亮格 ----
  await page.evaluate(doc => window.initContextMenu(doc), TABLE_DOC)
  const tableCell = (row, column) => page.locator('.vsidian-table-grid-row').nth(row)
    .locator('.vsidian-table-grid-cell').nth(column)
  const copyItem = menuButton('copy')
  await line(0).click({ button: 'right' })
  assert.ok(await copyItem.isDisabled())
  const disabledOpacity = Number(await copyItem.evaluate(button => getComputedStyle(button).opacity))
  await page.keyboard.press('Escape')
  await page.evaluate(() => window.clearSent())
  await tableCell(1, 1).click({ button: 'right', position: { x: 14, y: 8 } })
  await menuButton('copyCell').click()
  assert.deepEqual(await page.evaluate(() => window.sent().filter(m => m.kind === 'clipboard.write')),
    [{ kind: 'clipboard.write', text: '2' }])
  await tableCell(1, 1).click({ button: 'right', position: { x: 14, y: 8 } })
  await clickChild('tableSelect', 'selectTableColumn')
  await page.waitForFunction(() => document.querySelectorAll('.vsidian-table-region-cell').length === 3)
  await tableCell(0, 0).click({ button: 'right', position: { x: 14, y: 8 } })
  await copyItem.scrollIntoViewIfNeeded()
  const copyPaint = await copyItem.evaluate(button => {
    const style = getComputedStyle(button), rect = button.getBoundingClientRect()
    const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)
    return { opacity: Number(style.opacity), visible: style.visibility === 'visible' && !!hit && button.contains(hit) }
  })
  assert.ok(copyPaint.visible && copyPaint.opacity > disabledOpacity, '格区在场时「复制」应可见且不再发灰')
  assert.ok(await menuButton('cut').isDisabled(), '格区不改变菜单剪切的可用条件')
  await page.evaluate(() => window.clearSent())
  await copyItem.click()
  const regionSent = await page.evaluate(() => window.sent())
  assert.deepEqual(regionSent.filter(m => m.kind === 'clipboard.write'), [
    { kind: 'clipboard.write', text: '| b |\n| --- |\n| 2 |\n| 4 |' },
  ], '底部复制只写高亮列，不能按右键命中格改为复制整表')
  assert.equal((await page.evaluate(() => window.readMenu())).text, TABLE_DOC)
  assert.ok(!regionSent.some(m => m.kind === 'edit.request'), '格区复制不写入正文')
  passed++
  console.log('[统一菜单回归][PASS] 格区底部复制：启用绘制、只复制高亮列、剪切状态不变')

  // ---- 场景 G2：图形专属簇（#438——真实右键图形块、簇呈现、弹窗与错误降级）----
  // 前置：注入 mermaid 产物 URI 并重装载文档——本套件页面默认无 mermaid
  // （容器落 error 态），重装载触发新 widget 真实渲染（state=rendered 是
  // 渲染成功 gate 的 DOM 探针输入）
  await page.evaluate(() => {
    window.__vsidianMermaidUri = 'http://ctx.test/mermaid.js'
  })
  await page.evaluate((t) => window.initContextMenu(t), DOC)
  await page.waitForFunction(() =>
    document.querySelector('.vsidian-mermaid')?.getAttribute('data-vsidian-mermaid-state') === 'rendered',
    undefined, { timeout: 30000 })
  await page.locator('.vsidian-mermaid').first().click({ button: 'right', position: { x: 40, y: 40 } })
  state = await page.evaluate(() => window.readMenu())
  // 本页为非安全上下文，不具备 Web 剪贴板；保留既有四项并隐藏两种图形复制。
  assert.ok(!state.allCommands.includes('graphicCopyImage') && !state.allCommands.includes('graphicCopySvg'))
  assert.deepEqual(await childrenOf('moreCopy'), ['graphicCopySource', 'copyBlockLink'])
  assert.deepEqual(await childrenOf('graphicExport'), ['graphicExportSvg', 'graphicExportPng'])
  assert.deepEqual(state.topCommands.slice(0, 6), [
    'copy', 'moreCopy', 'wikilink', 'link',
    'graphicPopup', 'graphicExport',
  ], `图形块顶级命令序列（实际 ${JSON.stringify(state.topCommands)}）`)
  for (const command of ['graphicPopup', 'graphicExportSvg', 'graphicExportPng', 'graphicCopySource']) {
    assert.ok(!state.disabledCommands.includes(command), `${command} 渲染成功态应可用`)
  }
  await assertSceneIconPaint([
    ['graphicPopup', 'popupPreview'], ['graphicExportSvg', 'exportSvg'], ['graphicExportPng', 'exportPng'],
  ])
  // 弹窗预览：真实点击打开（快照语义与 popup 按钮同一 openGraphicPopup）
  await page.locator('.vsidian-context-menu button[data-vsidian-command="graphicPopup"]').click()
  const overlay = page.locator('.vsidian-diagram-overlay')
  await overlay.waitFor({ state: 'visible' })
  assert.equal(await overlay.getAttribute('role'), 'dialog', '弹窗应为模态对话框')
  await page.waitForFunction(() =>
    document.querySelector('.vsidian-diagram-media svg') !== null, undefined, { timeout: 10000 })
  state = await page.evaluate(() => window.readMenu())
  assert.ok(!state.menuExists, '弹窗命令执行后菜单应关闭')
  // Esc 关闭弹窗（弹窗内键盘局部生效，焦点在 stage）
  await page.keyboard.press('Escape')
  await overlay.waitFor({ state: 'detached' })
  // 复制源码：真实点击 → 桥写围栏源码（零写回）
  await page.evaluate(() => window.clearSent())
  await page.locator('.vsidian-mermaid').first().click({ button: 'right', position: { x: 40, y: 40 } })
  await clickChild('moreCopy', 'graphicCopySource')
  let graphicSent = await page.evaluate(() => window.sent())
  assert.ok(graphicSent.some((m) => m.kind === 'clipboard.write' && m.text === 'graph TD; A-->B;'),
    `复制源码应经桥写围栏源码（实际 ${JSON.stringify(graphicSent.filter((m) => m.kind === 'clipboard.write'))}）`)
  state = await page.evaluate(() => window.readMenu())
  assert.equal(state.text, DOC, '复制源码零写回')
  // 错误降级块：渲染失败 → 弹窗/导出三项置灰、复制源码仍亮（置灰不隐藏）
  // （无效源码文本沿用集成 fixture 已证伪语法——mermaid 对部分自由文本
  // 仍能解析成图，须用确定失败形态）
  const BAD_MERMAID = '```mermaid\nthis is not valid mermaid syntax\n```\n'
  await page.evaluate((t) => {
    // 光标挪文末：围栏在行 0，初始光标（文档首）触及围栏会源码显形不发射
    // widget——呈现态容器无从谈起
    window.initContextMenu(t)
    window.setSelection(t.length, t.length)
  }, BAD_MERMAID)
  await page.waitForFunction(() =>
    document.querySelector('.vsidian-mermaid')?.getAttribute('data-vsidian-mermaid-state') === 'error',
    undefined, { timeout: 30000 })
  await page.locator('.vsidian-mermaid').first().click({ button: 'right', position: { x: 40, y: 20 } })
  state = await page.evaluate(() => window.readMenu())
  assert.ok(state.topCommands.includes('graphicPopup'), '错误降级块：图形簇仍呈现（置灰不隐藏）')
  assert.ok(state.disabledCommands.includes('graphicPopup'), '错误降级块：弹窗预览置灰')
  assert.ok(state.disabledCommands.includes('graphicExportSvg'), '错误降级块：导出 SVG 置灰')
  assert.ok(state.disabledCommands.includes('graphicExportPng'), '错误降级块：导出 PNG 置灰')
  assert.ok(!state.disabledCommands.includes('graphicCopySource'), '错误降级块：复制源码仍可用（取源码恰是高价值操作）')
  await page.evaluate(() => window.post({ kind: 'contextMenu.test.menuClose' }))
  // 还原主 DOC 供后续场景
  await page.evaluate((t) => window.initContextMenu(t), DOC)
  await page.waitForTimeout(120)
  passed++
  console.log('[统一菜单回归][PASS] 图形专属簇：真实右键呈现、弹窗开合、复制源码与错误降级置灰')


  // ---- 场景 H：剪贴板四项（cut/copy/paste/selectAll 真实点击）----
  // 场景 E 的 bold 已改写文档——重装载原始 DOC，后续偏移按 DOC 对拍
  await page.evaluate((t) => window.initContextMenu(t), DOC)
  await page.waitForTimeout(80)
  // 选区内右键保留选区（浏览器行为）：右键点击点落在选区文字上
  await page.evaluate(() => window.clearSent())
  await page.evaluate(({ from, to }) => window.setSelection(from, to),
    { from: DOC.indexOf('普通'), to: DOC.indexOf('普通') + 2 })
  await line(6).click({ button: 'right', position: { x: 12, y: 6 } })
  state = await page.evaluate(() => window.readMenu())
  assert.ok(!state.disabledCommands.includes('cut'), '有选区：剪切点亮')
  await page.locator('.vsidian-context-menu button[data-vsidian-command="copy"]').click()
  let sent = await page.evaluate(() => window.sent())
  assert.ok(sent.some((m) => m.kind === 'clipboard.write' && m.text === '普通'),
    `复制应经桥写选区文本（实际 ${JSON.stringify(sent.filter((m) => m.kind === 'clipboard.write'))}）`)
  state = await page.evaluate(() => window.readMenu())
  assert.equal(state.text, DOC, '复制零写回')
  // 剪切：桥写 + 单笔删除
  await page.evaluate(({ from, to }) => window.setSelection(from, to),
    { from: DOC.indexOf('普通'), to: DOC.indexOf('普通') + 2 })
  await line(6).click({ button: 'right', position: { x: 12, y: 6 } })
  await page.locator('.vsidian-context-menu button[data-vsidian-command="cut"]').click()
  sent = await page.evaluate(() => window.sent())
  assert.ok(sent.some((m) => m.kind === 'clipboard.write' && m.text === '普通'),
    '剪切应先桥写选区文本')
  state = await page.evaluate(() => window.readMenu())
  assert.ok(state.text.includes('段落一行') && !state.text.includes('普通'),
    `剪切应删除选区（实际片段 ${state.text.slice(18, 30)}）`)
  // 全选：纯选区事务
  await line(6).click({ button: 'right', position: { x: 40, y: 6 } })
  const beforeSelectAll = (await page.evaluate(() => window.readMenu())).text
  await page.locator('.vsidian-context-menu button[data-vsidian-command="selectAll"]').click()
  state = await page.evaluate(() => window.readMenu())
  assert.ok(!state.selection.empty && state.selection.from === 0 && state.selection.to === state.text.length,
    `全选应为纯选区事务选全文（实际 ${JSON.stringify(state.selection)}）`)
  assert.equal(state.text, beforeSelectAll, '全选零写回')
  // 粘贴：桥往返（模拟宿主回包——与真实宿主同一消息通道）
  await page.evaluate(() => window.clearSent())
  await line(6).click({ button: 'right', position: { x: 40, y: 6 } })
  await page.locator('.vsidian-context-menu button[data-vsidian-command="paste"]').click()
  sent = await page.evaluate(() => window.sent())
  const readMsg = sent.findLast((m) => m.kind === 'clipboard.read')
  assert.ok(readMsg, '粘贴应经宿主剪贴板读桥出站 clipboard.read')
  await page.evaluate((reqId) => window.post(
    { kind: 'clipboard.read.result', reqId, ok: true, text: '桥回文本' }), readMsg.reqId)
  state = await page.evaluate(() => window.readMenu())
  assert.ok(state.text.includes('桥回文本'), `宿主回包后应光标处插入（实际片段 ${state.text.slice(18, 34)}）`)
  await page.waitForTimeout(900) // 撤销分段停顿（500ms）+ 出站去抖（250ms）收敛后再计笔数
  sent = await page.evaluate(() => window.sent())
  assert.equal(sent.filter((m) => m.kind === 'edit.request').length, 1,
    '粘贴插入走标准出站一笔')
  passed++
  console.log('[统一菜单回归][PASS] 剪贴板四项：桥写/桥读往返/纯选区事务/单笔删除')

  // ---- 场景 I：块链接两项（自 blockMenu.mjs 迁移，断言语义不变）----
  await page.evaluate(() => window.clearSent())
  // 场景 H 的 cut/paste 已改写文档——重装载原始 DOC（标题行/块链接偏移对拍）
  await page.evaluate((text) => window.initContextMenu(text), DOC)
  await page.waitForTimeout(80)
  // 标题行：复制标题链接 → linkHeading 出站、零写回
  await line(4).click({ button: 'right', position: { x: 40, y: 6 } })
  state = await page.evaluate(() => window.readMenu())
  assert.ok((await childrenOf('moreCopy')).includes('copyHeadingLink'), '标题行：复制标题链接在场')
  await clickChild('moreCopy', 'copyHeadingLink')
  state = await page.evaluate(() => window.readMenu())
  assert.ok(!state.menuExists, '命令执行后菜单应关闭')
  assert.equal(state.text, DOC, '复制标题链接零写回')
  let headingMsg = await page.evaluate(() => window.sent().findLast(
    (m) => m.kind === 'clipboard.write' && 'linkHeading' in m))
  assert.deepEqual(headingMsg?.linkHeading,
    { docUri: 'file:///d%3A/notes/ctx.md', heading: '标题甲' },
    `linkHeading 应携标题字面文本（实际 ${JSON.stringify(headingMsg)}）`)
  // 无 id 段：自动补写独立行 ^id + linkBlock
  await line(6).click({ button: 'right', position: { x: 60, y: 6 } })
  await clickChild('moreCopy', 'copyBlockLink')
  state = await page.evaluate(() => window.readMenu())
  assert.match(state.text, /普通段落一行\n\n\^[a-z0-9]{6}\n/,
    `块尾行后应空一行写独立行 id（实际片段 ${JSON.stringify(state.text.split('\n').slice(6, 9))}）`)
  const blockMsg = await page.evaluate(() => window.sent().findLast(
    (m) => m.kind === 'clipboard.write' && 'linkBlock' in m))
  assert.match(blockMsg.linkBlock.blockId, /^[a-z0-9]{6}$/, 'linkBlock 携 6 位随机 id')
  passed++
  console.log('[统一菜单回归][PASS] 块链接迁移：标题链接 linkHeading + 自动补写 linkBlock')

  // ---- 场景 J：快捷键入口（Ctrl+Shift+C）与 Esc 真实键盘关闭 ----
  await page.evaluate(() => window.clearSent())
  await line(6).click({ position: { x: 10, y: 6 } }) // 左键聚焦 + 光标入普通段
  await page.keyboard.press('Control+Shift+c')
  const execMsg = await page.evaluate(() => window.sent().findLast(
    (m) => m.kind === 'keybindings.execute'))
  assert.equal((execMsg).id, 'blockCopyLink', 'ctrl+shift+c 应出站 blockCopyLink')
  await line(6).click({ button: 'right', position: { x: 60, y: 6 } })
  state = await page.evaluate(() => window.readMenu())
  assert.ok(state.menuExists, '前置：菜单已打开')
  await page.keyboard.press('Escape')
  state = await page.evaluate(() => window.readMenu())
  assert.ok(!state.menuExists, 'Esc 后菜单应关闭')
  assert.deepEqual(errors, [], '页面无未捕获异常')
  passed++
  console.log('[统一菜单回归][PASS] 快捷键入口 + Esc 真实键盘关闭')

  // ---- 场景 K：菜单键盘可达（打开即聚焦容器（导航起点）+ button 原生可聚焦）----
  await line(6).click({ button: 'right', position: { x: 60, y: 6 } })
  const focusState = await page.evaluate(() => {
    // 打开即聚焦菜单容器（focusMenuDom，tabindex=-1 不进 Tab 序列）——
    // 方向键导航的事件起点；键盘可达的本质仍是 button 元素（Tab/Enter/Space）
    const menu = document.querySelector('.vsidian-context-menu')
    const btn = document.querySelector('.vsidian-context-menu button:not(:disabled)')
    if (!menu || !btn) return { containerFocused: false, tabindex: null, btnFocusable: false }
    const containerFocused = document.activeElement === menu
    const tabindex = menu.getAttribute('tabindex')
    btn.focus()
    return { containerFocused, tabindex, btnFocusable: document.activeElement === btn }
  })
  assert.ok(focusState.containerFocused, '打开菜单应聚焦容器（键盘导航起点）')
  assert.equal(focusState.tabindex, '-1', '容器 tabindex=-1（不进 Tab 序列）')
  assert.ok(focusState.btnFocusable, '菜单项应可聚焦（button 键盘可达）')
  await page.evaluate(() => window.post({ kind: 'contextMenu.test.menuClose' }))
  passed++
  console.log('[统一菜单回归][PASS] 打开即聚焦容器（tabindex=-1）+ 菜单项键盘可达')

  // ---- 场景 L：段落设置勾选（#184 真实右键按行结构点亮，hover 展开子菜单） ----
  const hoverParagraphStyle = async () => {
    await page.locator('.vsidian-context-menu button[data-vsidian-command="paragraphStyle"]').hover()
    await page.waitForTimeout(80)
  }
  // 标题行（真实右键）：H1 勾选、H2 不勾、勾选项 role=menuitemcheckbox
  await line(4).click({ button: 'right', position: { x: 40, y: 6 } })
  await hoverParagraphStyle()
  let checkState = await page.evaluate(() => ({
    h1: window.readMenu().checkedOf('heading1'),
    h2: window.readMenu().checkedOf('heading2'),
    h1Role: document.querySelector('button[data-vsidian-command="heading1"]')?.getAttribute('role') ?? null,
    h2Role: document.querySelector('button[data-vsidian-command="heading2"]')?.getAttribute('role') ?? null,
    // 子菜单分组线（#183 验收反馈）：正文+标题｜列表｜引用——两条真实绘制
    //（computed 非零厚度），且菜单容器无焦点圈（outline:none 修复接线）
    submenuSeps: (() => {
      const btn = document.querySelector('button[data-vsidian-command="paragraphStyle"]')
      const submenu = btn?.closest('.vsidian-context-menu-host')
        ?.querySelector('.vsidian-context-menu-submenu') ?? null
      if (!submenu) return null
      const seps = [...submenu.querySelectorAll(':scope > .vsidian-context-menu-separator')]
      return {
        count: seps.length,
        painted: seps.every((s) => {
          const style = getComputedStyle(s)
          return style.borderTopWidth !== '0px' && style.display !== 'none'
        }),
      }
    })(),
    menuOutline: (() => {
      const menu = document.querySelector('.vsidian-context-menu')
      return menu ? getComputedStyle(menu).outlineStyle : null
    })(),
  }))
  assert.equal(checkState.h1, 'true', '标题行右键：H1 应勾选')
  assert.equal(checkState.h2, null, 'H2 不应勾选')
  assert.equal(checkState.h1Role, 'menuitemcheckbox', '勾选项 role 应为 menuitemcheckbox')
  assert.equal(checkState.h2Role, 'menuitem', '未勾选项回落 menuitem')
  assert.ok(checkState.submenuSeps, '段落设置子菜单应在场')
  assert.equal(checkState.submenuSeps.count, 2, '子菜单应两条分组线（正文+标题｜列表｜引用）')
  assert.ok(checkState.submenuSeps.painted, '子菜单分组线应真实绘制（边框厚度非零）')
  assert.equal(checkState.menuOutline, 'none', '菜单容器不应画焦点圈（焦点圈修复）')
  await page.evaluate(() => window.post({ kind: 'contextMenu.test.menuClose' }))
  // 任务行（真实右键）：taskList 勾选、bulletList 不勾（族互斥）
  const TASK_DOC = '正文一段\n\n- [ ] 待办任务\n'
  await page.evaluate((t) => window.initContextMenu(t), TASK_DOC)
  await page.waitForTimeout(80)
  await page.locator('.cm-line').nth(2).click({ button: 'right', position: { x: 90, y: 6 } })
  await hoverParagraphStyle()
  checkState = await page.evaluate(() => ({
    task: window.readMenu().checkedOf('taskList'),
    bullet: window.readMenu().checkedOf('bulletList'),
  }))
  assert.equal(checkState.task, 'true', '任务行右键：taskList 应勾选')
  assert.equal(checkState.bullet, null, '任务行：bulletList 不勾（任务标记优先归 task）')
  await page.evaluate(() => window.post({ kind: 'contextMenu.test.menuClose' }))
  // 普通段（真实右键）：正文（headingNone）勾选
  await page.evaluate((t) => window.initContextMenu(t), DOC)
  await page.waitForTimeout(80)
  await line(6).click({ button: 'right', position: { x: 60, y: 6 } })
  await hoverParagraphStyle()
  checkState = await page.evaluate(() => ({
    none: window.readMenu().checkedOf('headingNone'),
    quote: window.readMenu().checkedOf('quote'),
  }))
  assert.equal(checkState.none, 'true', '普通段右键：正文应勾选')
  assert.equal(checkState.quote, null, '普通段：引用不勾')
  await page.evaluate(() => window.post({ kind: 'contextMenu.test.menuClose' }))

  // #518 列表族勾选选区感知：键盘 Shift 建选区（右键不清选区）后右键，
  // 勾选按「选区真实行全部同类」判定——与统一两态执行方向同向
  await page.evaluate(() => window.initContextMenu('- 甲\n- 乙\n'))
  await page.waitForTimeout(80)
  await page.click('.cm-content')
  await page.evaluate(() => window.locate(0))
  await page.keyboard.press('Shift+End')
  await page.keyboard.press('Shift+ArrowDown')
  await line(0).click({ button: 'right', position: { x: 4, y: 6 } })
  await hoverParagraphStyle()
  checkState = await page.evaluate(() => ({
    bullet: window.readMenu().checkedOf('bulletList'),
    selection: window.readMenu().selection,
  }))
  assert.equal(checkState.selection.empty, false, '右键时刻选区应存活（勾选与执行同数据面前提）')
  assert.equal(checkState.bullet, 'true', '全同类选区：bulletList 应勾选（点击将整体取消）')
  await page.evaluate(() => window.post({ kind: 'contextMenu.test.menuClose' }))
  // 混合选区：锚点行已是 bullet 也不点亮（点击将统一套用——旧模型此处误亮）；
  // 随后真实点击叶命令，端到端钉住「勾选与执行同数据面」：产物为统一套用
  await page.evaluate(() => window.initContextMenu('- 甲\n乙\n'))
  await page.waitForTimeout(80)
  await page.click('.cm-content')
  await page.evaluate(() => window.locate(0))
  await page.keyboard.press('Shift+End')
  await page.keyboard.press('Shift+ArrowDown')
  await line(0).click({ button: 'right', position: { x: 4, y: 6 } })
  await hoverParagraphStyle()
  checkState = await page.evaluate(() => window.readMenu().checkedOf('bulletList'))
  assert.equal(checkState, null, '混合选区：bulletList 不勾（点击将统一套用）')
  const sentBeforeMenuClick = await page.evaluate(() => window.sent().length)
  await page.locator('.vsidian-context-menu button[data-vsidian-command="bulletList"]').click()
  const mixedClickState = await page.evaluate(() => window.readMenu())
  assert.ok(!mixedClickState.menuExists, '叶命令执行后菜单应关闭')
  assert.equal(mixedClickState.text, '- 甲\n- 乙\n', '混合选区点击应统一套用（勾选承诺与执行一致，#518+#513）')
  const sentAfterMenuClick = await page.evaluate(() => window.sent())
  assert.equal(sentAfterMenuClick.slice(sentBeforeMenuClick).filter((m) => m.kind === 'edit.request').length, 1,
    '统一套用走标准出站一笔')
  await page.evaluate(() => window.post({ kind: 'contextMenu.test.menuClose' }))
  // 恢复多行 DOC：后续场景 M 沿用本用例链的文档前置（不自带 init）
  await page.evaluate((t) => window.initContextMenu(t), DOC)
  await page.waitForTimeout(80)
  passed++
  console.log('[统一菜单回归][PASS] 列表族勾选选区感知：全同类亮、混合不亮（#518）')

  // ---- 场景 M：键盘方向键导航（规格交互契约：Up/Down 移动、Right 进子级、
  // Left 退出；真实 page.keyboard——ArrowRight 进子级后子菜单须真实可见） ----
  const focusedCommand = () => page.evaluate(() => {
    const el = document.activeElement
    if (!el) return null
    if (el.tagName === 'BUTTON') return el.dataset['vsidianCommand'] ?? null
    return el.classList?.contains('vsidian-context-menu') ? '<container>' : null
  })
  await line(6).click({ button: 'right', position: { x: 60, y: 6 } })
  // Up/Down 在顶级面移动（真实键盘，事件经焦点元素冒泡到菜单容器）
  await page.keyboard.press('ArrowDown')
  assert.equal(await focusedCommand(), 'moreCopy', 'ArrowDown 从容器聚焦首个可用项')
  await page.keyboard.press('ArrowRight')
  assert.equal(await focusedCommand(), 'copyPlain')
  await page.keyboard.press('ArrowLeft')
  assert.equal(await focusedCommand(), 'moreCopy')
  assert.ok(await menuButton('copyPlain').isHidden(), '退出复制子菜单时应收起面板')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  assert.equal(await focusedCommand(), 'textFormat', 'ArrowDown 连击到簇 2 父项')
  // ArrowRight 进子级：焦点落子菜单首项 + 子菜单真实展开（:focus-within 协同）
  await page.keyboard.press('ArrowRight')
  assert.equal(await focusedCommand(), 'bold', 'ArrowRight 应聚焦子菜单首项')
  let navState = await page.evaluate(() => window.readMenu())
  const navSub = navState.submenus[1]
  assert.equal(navSub.display, 'block', 'ArrowRight 进子级后子菜单应真实可见')
  assert.equal(navSub.parentExpanded, 'true', '父项 aria-expanded 应镜像展开')
  // 子菜单面内 Down 移动；Left 退回父项
  await page.keyboard.press('ArrowDown')
  assert.equal(await focusedCommand(), 'italic', '子菜单面内 ArrowDown 移动')
  await page.keyboard.press('ArrowLeft')
  assert.equal(await focusedCommand(), 'textFormat', 'ArrowLeft 应退回父项')
  await page.keyboard.press('ArrowUp')
  assert.equal(await focusedCommand(), 'link', 'ArrowUp 反向移动')
  // Esc 关整个菜单 + 焦点还回编辑器（打开聚焦容器的对称收尾）
  await page.keyboard.press('Escape')
  navState = await page.evaluate(() => window.readMenu())
  assert.ok(!navState.menuExists, 'Esc 应关闭整个菜单')
  const editorFocused = await page.evaluate(() =>
    document.activeElement?.classList.contains('cm-content') === true)
  assert.ok(editorFocused, '关闭菜单后焦点应还回编辑器（Esc 后继续打字不失效）')
  // Enter 原生 button 承担：ArrowUp 从容器落末项 selectAll → Enter 全选
  await line(6).click({ button: 'right', position: { x: 60, y: 6 } })
  await page.keyboard.press('ArrowUp')
  assert.equal(await focusedCommand(), 'selectAll', 'ArrowUp 从容器聚焦末项')
  await page.keyboard.press('Enter')
  navState = await page.evaluate(() => window.readMenu())
  assert.ok(!navState.menuExists, 'Enter 执行后菜单应关闭')
  assert.ok(!navState.selection.empty && navState.selection.from === 0
    && navState.selection.to === navState.text.length,
    `Enter 应原生激活 button 执行全选（实际 ${JSON.stringify(navState.selection)}）`)
  await page.evaluate(() => window.post({ kind: 'contextMenu.test.menuClose' }))
  passed++
  console.log('[统一菜单回归][PASS] 键盘方向键导航：面内移动、进子级真实展开、退回、Enter 执行')

  // ---- 场景 N：块 id 标记淡化绘制（#163 验收线，双形态 computed——自
  // blockMenu.mjs 场景 I 迁回：右键菜单套件承载块 id 绘制证据） ----
  await page.evaluate((t) => window.initContextMenu(t), DOC)
  await page.waitForTimeout(80)
  // 经统一菜单真实链路补写独立行 id（DOC 自带行尾 ^keep1——补写后双形态在场）
  await line(6).click({ button: 'right', position: { x: 60, y: 6 } })
  await clickChild('moreCopy', 'copyBlockLink')
  state = await page.evaluate(() => window.readMenu())
  assert.ok(!state.menuExists, '前置：copyBlockLink 执行后菜单关闭')
  const paints = await page.evaluate(() => window.readBlockIdPaint())
  assert.ok(paints.length >= 2, `行尾与独立行双形态标记应各有淡化 span（实际 ${paints.length}）`)
  const hasTail = paints.some((p) => /keep1/.test(p.text))
  const hasStandalone = paints.some((p) => /^ \^[a-z0-9]{6}$|^\^[a-z0-9]{6}$/.test(p.text))
  assert.ok(hasTail, `行尾形态标记应淡化（实际 ${JSON.stringify(paints.map((p) => p.text))}）`)
  assert.ok(hasStandalone, `独立行形态标记应淡化（实际 ${JSON.stringify(paints.map((p) => p.text))}）`)
  const alphaOf = (color) => {
    const rgba = /rgba?\(([^)]+)\)/.exec(color)
    if (rgba) {
      const parts = rgba[1].split(',').map((p) => p.trim())
      return parts.length > 3 ? Number(parts[3]) : 1
    }
    const css = /color\(srgb[^/]*\/\s*([\d.]+)\)/.exec(color)
    return css ? Number(css[1]) : 1
  }
  const bodyColor = await page.evaluate(() =>
    getComputedStyle(document.querySelector('.cm-line')).color)
  for (const p of paints) {
    assert.equal(p.display, 'inline', `淡化不得隐藏（${p.text}）`)
    assert.ok(alphaOf(p.color) < alphaOf(bodyColor),
      `标记色 alpha 应低于正文（${p.text}: ${p.color} vs ${bodyColor}）`)
  }
  // 自定义字体色适配：改动正文前景变量后标记色跟随（相对变换而非锚定固定色）
  const beforeFg = paints[0].color
  await page.addStyleTag({ content: ':root { --vscode-editor-foreground: #c01c1c; }' })
  const repaints = await page.evaluate(() => window.readBlockIdPaint())
  assert.notEqual(repaints[0].color, beforeFg,
    `标记色应跟随正文前景变化（适配自定义字体色：${beforeFg} → ${repaints[0].color}）`)
  // 阅读侧隐藏：标记不进阅读渲染（剥离在 markdown-it 解析前）
  await page.evaluate(() => window.post({ kind: 'view.mode.set', mode: 'reading' }))
  await page.waitForTimeout(60)
  const readingText = await page.evaluate(() => window.readingText())
  assert.ok(readingText.includes('已有 id 的段落'), '阅读侧正文保留')
  assert.ok(!readingText.includes('keep1') && !readingText.includes('^'),
    `阅读侧不应出现块 id 标记（实际片段 ${JSON.stringify(readingText.slice(-80))}）`)
  passed++
  console.log('[统一菜单回归][PASS] 块 id 双形态淡化 + 自定义字体色适配 + 阅读隐藏（迁移回归）')
  // ---- 场景 O：链接场景三项（#439：真实右键四类链接逐类开菜单——渲染态
  // 与源码态两种命中形态；打开链接与真实 Ctrl+单击激活消息同构对拍（同
  // kind 同载荷）；复制两项经宿主剪贴板桥的载荷断言） ----
  const LINK_DOC_LINES = [
    '---',
    'title: 头区',
    '---',
    '',
    '看 [[双链 笔记|别名]] 尾',
    '看 [链接文字](https://example.com/a%20b?q=1) 尾',
    '见 <https://example.com/auto> 尾',
    '开 [宽文字](my note.md) 尾',
    '',
  ]
  await page.evaluate((t) => window.initContextMenu(t), LINK_DOC_LINES.join('\n'))
  // 场景 N 收尾切到了阅读模式：链接场景是 Live 菜单能力，先切回 live
  await page.evaluate(() => window.post({ kind: 'view.mode.set', mode: 'live' }))
  await page.waitForTimeout(120)
  await page.locator('.cm-content .cm-line').nth(4).waitFor()
  await page.evaluate(() => window.clearSent())
  /** 光标移出链接（Ctrl+单击后光标落入链接源区，渲染态按既有行为切源码
   *  形态——重置后等待装饰重建，恢复渲染态命中条件） */
  const resetCursorAway = async () => {
    await page.evaluate(() => window.setSelection(0, 0))
    await page.waitForTimeout(80)
  }
  /** 渲染态链接定位（wikilink 渲染 widget / 树驱动与宽松链接的渲染 mark） */
  const renderedLink = (p, n, attr) => p.locator('.cm-line').nth(n).locator(`[${attr}="true"]`)
  /** 真实 Ctrl+单击渲染链接中心点（与用户手势同一事件路径） */
  const ctrlClickRendered = async (p, locator) => {
    const box = await locator.boundingBox()
    assert.ok(box, '渲染链接应有布局盒')
    const selection = await p.evaluate(() => window.readMenu().selection)
    // 先等页面装好监听再发原生手势。跨进程发出的 evaluate 和输入没有这一顺序保证。
    const gesture = await p.evaluateHandle(() => {
      const observation = { event: null }
      document.addEventListener('mousedown', event => {
        observation.event = { button: event.button, ctrlKey: event.ctrlKey }
      }, { once: true, capture: true })
      return observation
    })
    try {
      await p.keyboard.down('Control')
      try {
        await p.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
      } finally { await p.keyboard.up('Control') }
      assert.deepEqual((await gesture.jsonValue()).event, { button: 0, ctrlKey: true },
        'Ctrl+单击必须由浏览器真实修饰键驱动')
    } finally { await gesture.dispose() }
    assert.deepEqual(await p.evaluate(() => window.readMenu().selection), selection,
      'Ctrl+单击激活不得按普通单击改变正文选区')
  }
  const LINK_LINES = LINK_DOC_LINES
  const LINK_CASES = [
    { line: 4, attr: 'data-vsidian-rendered-wikilink', kind: 'wikilink.activate',
      open: '[', close: ']]',
      activate: { target: '双链 笔记' }, address: '双链 笔记', text: '别名' },
    { line: 5, attr: 'data-vsidian-rendered-link', kind: 'link.activate',
      open: '[', close: ')',
      activate: { href: 'https://example.com/a%20b?q=1' }, address: 'https://example.com/a%20b?q=1', text: '链接文字' },
    { line: 6, attr: 'data-vsidian-rendered-link', kind: 'link.activate',
      open: '<', close: '>',
      activate: { href: 'https://example.com/auto' }, address: 'https://example.com/auto', text: 'https://example.com/auto' },
    { line: 7, attr: 'data-vsidian-rendered-link', kind: 'link.activate',
      open: '[', close: ')',
      activate: { href: 'my note.md' }, address: 'my note.md', text: '宽文字' },
  ]
  for (const c of LINK_CASES) {
    const lineText = LINK_LINES[c.line]
    const lineStart = LINK_LINES.slice(0, c.line).join('\n').length + 1
    const srcStart = lineStart + lineText.indexOf(c.open)
    const srcEnd = lineStart + lineText.indexOf(c.close) + c.close.length
    // 1) 渲染态真实右键：三项呈现于簇 1 顶部
    await renderedLink(page, c.line, c.attr).click({ button: 'right', position: { x: 4, y: 4 } })
    state = await page.evaluate(() => window.readMenu())
    assert.ok(state.menuExists, `第 ${c.line} 行右键应打开菜单`)
    assert.deepEqual(state.topCommands.slice(0, 3), ['openLink', 'copy', 'moreCopy'])
    assert.deepEqual((await childrenOf('moreCopy')).slice(0, 2), ['copyLinkAddress', 'copyLinkText'])
    await assertSceneIconPaint([
      ['openLink', 'externalLink'], ['copyLinkAddress', 'link'], ['copyLinkText', 'copy'],
    ])
    // 2) 打开链接：出站激活消息（target/href 原口径 + 完整链接源区间）
    await page.evaluate(() => window.clearSent())
    await page.locator('.vsidian-context-menu button[data-vsidian-command="openLink"]').click()
    let sent = await page.evaluate(() => window.sent())
    const menuActivate = sent.findLast((m) => m.kind === c.kind)
    assert.ok(menuActivate, `打开链接应出站 ${c.kind}（实际 ${JSON.stringify(sent.map((m) => m.kind))}）`)
    assert.deepEqual(
      c.kind === 'wikilink.activate'
        ? { target: menuActivate.target, srcStart: menuActivate.srcStart, srcEnd: menuActivate.srcEnd }
        : { href: menuActivate.href, srcStart: menuActivate.srcStart, srcEnd: menuActivate.srcEnd },
      { ...c.activate, srcStart, srcEnd },
      `激活载荷应为 target/href 原文与完整链接源区间（实际 ${JSON.stringify(menuActivate)}）`)
    // 3) 真实 Ctrl+单击同一链接：消息与菜单打开链接完全同构（同 kind 同载荷）
    await page.evaluate(() => window.clearSent())
    await ctrlClickRendered(page, renderedLink(page, c.line, c.attr))
    sent = await page.evaluate(() => window.sent())
    const ctrlActivate = sent.findLast((m) => m.kind === c.kind)
    assert.ok(ctrlActivate, `Ctrl+单击应出站 ${c.kind}（实际 ${JSON.stringify(sent.map((m) => m.kind))}）`)
    assert.deepEqual(menuActivate, ctrlActivate,
      `菜单打开链接与 Ctrl+单击应同构（菜单 ${JSON.stringify(menuActivate)} vs 单击 ${JSON.stringify(ctrlActivate)}）`)
    await resetCursorAway()
    // 4) 复制链接地址 / 复制显示文字：经宿主剪贴板桥的载荷
    await page.evaluate(() => window.clearSent())
    await renderedLink(page, c.line, c.attr).click({ button: 'right', position: { x: 4, y: 4 } })
    await clickChild('moreCopy', 'copyLinkAddress')
    sent = await page.evaluate(() => window.sent())
    assert.ok(sent.some((m) => m.kind === 'clipboard.write' && m.text === c.address),
      `复制链接地址应为 target/href 原样（实际 ${JSON.stringify(sent.filter((m) => m.kind === 'clipboard.write'))}）`)
    await renderedLink(page, c.line, c.attr).click({ button: 'right', position: { x: 4, y: 4 } })
    await clickChild('moreCopy', 'copyLinkText')
    sent = await page.evaluate(() => window.sent())
    assert.ok(sent.some((m) => m.kind === 'clipboard.write' && m.text === c.text),
      `复制显示文字应为 display 口径（实际 ${JSON.stringify(sent.filter((m) => m.kind === 'clipboard.write'))}）`)
  }
  passed++
  console.log('[统一菜单回归][PASS] 链接场景三项：四类链接渲染态右键、打开与 Ctrl+单击同构、复制载荷')

  // 5) 源码态命中形态：光标触及链接显形源码后右键，三项照常呈现（四类
  //    链接逐类——票面「渲染态与源码态两种命中形态」全矩阵；命中判定在
  //    源码坐标，渲染态装饰是否在场不影响）
  for (const c of LINK_CASES) {
    const lineText = LINK_LINES[c.line]
    const cursor = LINK_LINES.slice(0, c.line).join('\n').length + 1 + lineText.indexOf(c.open) + 1
    await page.evaluate((pos) => window.setSelection(pos, pos), cursor)
    await page.waitForTimeout(60)
    await page.locator('.cm-line').nth(c.line).click({ button: 'right', position: { x: 64, y: 6 } })
    state = await page.evaluate(() => window.readMenu())
    assert.ok(state.menuExists && state.topCommands.includes('openLink'),
      `第 ${c.line} 行源码态右键应呈现链接三项（实际 ${JSON.stringify(state.topCommands.slice(0, 6))}）`)
    await page.evaluate(() => window.post({ kind: 'contextMenu.test.menuClose' }))
  }
  // 6) 普通文本右键：三项不出现（无命中隐藏而非置灰——右键落在行首
  //    前缀「看 」上，不在任何链接区间内）
  await page.locator('.cm-line').nth(4).click({ button: 'right', position: { x: 6, y: 6 } })
  state = await page.evaluate(() => window.readMenu())
  assert.ok(state.menuExists, '前置：普通文字右键打开菜单')
  assert.ok(!state.topCommands.includes('openLink') && !state.disabledCommands.includes('openLink'),
    '非链接文字不显示三项（隐藏而非置灰）')
  await page.evaluate(() => window.post({ kind: 'contextMenu.test.menuClose' }))
  passed++
  console.log('[统一菜单回归][PASS] 链接场景：源码态命中与无命中隐藏')

  await page.evaluate(doc => window.initContextMenu(doc), TABLE_DOC)
  await tableCell(2, 1).click({ button: 'right', position: { x: 14, y: 8 } })
  for (const key of ['ArrowDown', 'ArrowDown', 'ArrowRight', 'ArrowDown']) await page.keyboard.press(key)
  assert.equal(await focusedCommand(), 'copyColumn')
  await menuButton('copyRow').hover()
  await page.locator('.vsidian-menu-preview[data-scope="row"]').waitFor({ state: 'visible' })
  assert.equal(await focusedCommand(), 'copyRow')
  await page.evaluate(() => window.clearSent())
  await page.keyboard.press('Enter')
  assert.deepEqual(await page.evaluate(() => window.sent().filter(m => m.kind === 'clipboard.write')),
    [{ kind: 'clipboard.write', text: '3\t4' }])
  passed++
  console.log('[统一菜单回归][PASS] 键盘选列后鼠标预览行，Enter 复制对应行')

  await tableCell(2, 1).click({ button: 'right', position: { x: 14, y: 8 } })
  await menuButton('columnAlignment').hover()
  await menuButton('alignColumnCenter').hover()
  await page.locator('.vsidian-menu-preview[data-scope="column"]').waitFor({ state: 'visible' })
  await page.evaluate(() => { window.clearSent(); window.holdNextEditAck() })
  await menuButton('alignColumnCenter').click()
  await page.waitForFunction(() => window.sent().some(m => m.kind === 'edit.request'))
  await page.evaluate(() => window.finishHeldEditAck())
  assert.match((await page.evaluate(() => window.readMenu())).text, /\n\|---\|:-+:\|\n/)
  passed++
  console.log('[统一菜单回归][PASS] 列对齐预览与命中列单独居中')

  // 窄分栏：父面左右均不足一张子面时，命令仍在视口内且能点击。
  await page.setViewportSize({ width: 360, height: 320 })
  await page.evaluate(() => {
    window.initContextMenu('**Bold** [link](https://example.com)')
    window.copyData = {}
    const set = DataTransfer.prototype.setData
    DataTransfer.prototype.setData = function (type, value) {
      window.copyData[type] = value
      return set.call(this, type, value)
    }
  })
  await line(0).click({ button: 'right', position: { x: 50, y: 6 } })
  await menuButton('moreCopy').hover()
  const narrow = await menuButton('copyRich').evaluate(btn => {
    const face = btn.closest('[role="menu"]')
    const { left, top, bottom, right } = face.getBoundingClientRect()
    const trigger = face.previousElementSibling.getBoundingClientRect()
    const rect = btn.getBoundingClientRect()
    return { fits: left >= 0 && right <= innerWidth && top >= 0 && bottom <= innerHeight,
      clear: left >= trigger.right || right <= trigger.left || top >= trigger.bottom || bottom <= trigger.top,
      hit: btn.contains(document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)) }
  })
  assert.deepEqual(narrow, { fits: true, clear: true, hit: true })
  await menuButton('copyRich').click()
  const rich = await page.evaluate(() => window.copyData)
  assert.equal(rich['text/plain'], 'Bold link')
  assert.match(rich['text/html'], /<strong>Bold<\/strong> <a href="https:\/\/example.com">link<\/a>/)
  assert.deepEqual(errors, [])
  passed++
  console.log('[统一菜单回归][PASS] 窄窗子面在视口内可命中，富文本复制写入纯文本与 HTML')
} finally {
  await browser.close()
}
console.log(`[统一菜单回归] 全部通过：${passed} 场景`)

