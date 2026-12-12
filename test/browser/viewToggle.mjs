// 工具栏双态视图切换按钮浏览器回归（#141）：绘制层可见性（boundingBox +
// elementFromPoint）、DOM 序、图标随态（CSS 模式类驱动 computed display）、
// 点击出站与宿主回环、真实 Ctrl+Q 快捷键出站、mousedown 焦点保持。
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { readFile } from 'node:fs/promises'
import { build, artifactPath, chromium } from './runtime.mjs'
import { buildZhLocaleIsland } from './localeIsland.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const output = artifactPath(root, 'viewtoggle/main.js')
// 与 symbolInput.mjs 同口径：katex css 裁掉 woff/ttf 字体引用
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
await build({ entryPoints: [path.join(root, 'test/browser/viewToggleFixture.ts')],
  bundle: true, outfile: output, format: 'iife',
  loader: { '.woff2': 'file', '.svg': 'file' }, assetNames: 'assets/[name]', plugins: [katexFontStrip] })
const { islandHtml, zhCnMessages: zhCn } = await buildZhLocaleIsland(root)

const browser = await chromium.launch({ headless: true,
  channel: process.env.VSIDIAN_TEST_BROWSER_CHANNEL || undefined })
try {
  for (const theme of ['light', 'dark']) {
    const page = await browser.newPage({ viewport: { width: 900, height: 640 } })
    const errors = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.setContent(`<html lang="zh-CN"><body class="vscode-${theme}">${islandHtml}<div id="app"></div></body></html>`)
    await page.addStyleTag({ content: `:root { --vscode-font-family: sans-serif; --vscode-editor-background: ${theme === 'light' ? '#ffffff' : '#1e1e1e'}; --vscode-editor-foreground: ${theme === 'light' ? '#222222' : '#dddddd'}; }` })
    await page.addStyleTag({ path: output.replace(/\.js$/, '.css') })
    await page.addScriptTag({ path: output })
    await page.evaluate(() => window.initDoc('# 标题\n\n正文段。'))
    const liveScroller = page.locator('.vsidian-view-live .cm-scroller')
    await page.waitForFunction(() => {
      const scroller = document.querySelector('.vsidian-view-live .cm-scroller')
      return parseFloat(scroller?.style.getPropertyValue('--_vsidian-live-end-space') ?? '') > 0
    })
    assert.equal(await liveScroller.evaluate((el) => el.scrollTop), 0, '短文留白测量后仍应停在文首')

    // ---- 双侧栏开关分居首尾，原有工具栏按钮相对顺序不变 ----
    assert.deepEqual(await page.evaluate(() => window.toolbarOrder()), [
      'vsidian-file-sidebar-toggle',
      'vsidian-settings-toggle',
      'vsidian-quick-toggle',
      'vsidian-addon-toolbar-slot',
      'vsidian-refresh-toggle',
      'vsidian-pdf-export-toggle',
      'vsidian-view-toggle',
      'vsidian-sidebar-toggle',
      'vsidian-pdf-export-menu',
    ], '按钮序应为 左侧栏、齿轮、快速操作、附加组件槽、刷新、PDF 导出、双态切换、右侧栏（+导出菜单浮层）')

    // ---- 导出菜单绘制层：默认不占位，展开后不超出工具栏水平范围，七项均可命中 ----
    const menuClosed = await page.evaluate(() => {
      const menu = document.querySelector('.vsidian-pdf-export-menu')
      return { hidden: menu.hasAttribute('hidden'), box: menu.getBoundingClientRect().width }
    })
    assert.equal(menuClosed.hidden, true, '导出菜单默认应收起')
    assert.equal(menuClosed.box, 0, '收起态菜单不应占据布局宽度')
    const menuOpen = await page.evaluate(() => {
      document.querySelector('.vsidian-pdf-export-toggle').click()
      const menu = document.querySelector('.vsidian-pdf-export-menu')
      const bar = document.querySelector('.vsidian-toolbar')
      const mr = menu.getBoundingClientRect()
      const br = bar.getBoundingClientRect()
      const items = [...menu.querySelectorAll('.vsidian-pdf-export-menu-item')]
      const sep = menu.querySelector('[role="separator"]')
      const sr = sep ? sep.getBoundingClientRect() : null
      return {
        width: mr.width, height: mr.height,
        withinBar: mr.right <= br.right + 1 && mr.left >= br.left - 1 && mr.top >= br.top - 1,
        itemCount: items.length,
        hasSeparator: !!sr && sr.width > 0 && sr.height >= 1 && sr.top >= items[3].getBoundingClientRect().bottom - 1 && sr.bottom <= items[4].getBoundingClientRect().top + 1,
        hitAll: items.every((el) => {
          const r = el.getBoundingClientRect()
          const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
          return hit === el || el.contains(hit)
        }),
      }
    })
    assert.ok(menuOpen.width > 100 && menuOpen.height > 100, `菜单展开后应有实际尺寸（${menuOpen.width}×${menuOpen.height}）`)
    assert.equal(menuOpen.withinBar, true, '菜单应完整落在工具栏水平范围内（右缘对齐按钮、不越界）')
    assert.equal(menuOpen.itemCount, 7, '菜单应含四个 PDF 入口与三个通用 Markdown 导出入口')
    assert.equal(menuOpen.hasSeparator, true, 'PDF 入口与通用 Markdown 导出之间应有可见分隔线')
    assert.equal(menuOpen.hitAll, true, '七个菜单项均应在绘制层可命中（未被遮挡）')
    const beforeMdClick = await page.evaluate(() => window.readHostMessages().length)
    await page.locator('[data-export-kind="markdown"]').click()
    const mdMessages = await page.evaluate((from) => window.readHostMessages().slice(from), beforeMdClick)
    assert.ok(mdMessages.some((m) => m.kind === 'markdownExport.currentDocument'),
      '点击通用 Markdown 导出应出站 markdownExport.currentDocument')
    assert.equal(await page.evaluate(() => document.querySelector('.vsidian-pdf-export-menu').hasAttribute('hidden')), true,
      '点击通用 Markdown 导出后菜单应收起')
    await page.locator('.vsidian-pdf-export-toggle').click()
    const workspaceItem = page.getByRole('menuitem', { name: zhCn['markdownExport.menu.workspace'] })
    assert.equal(await workspaceItem.isVisible(), true)
    const beforeWorkspaceClick = await page.evaluate(() => window.readHostMessages().length)
    await workspaceItem.click()
    assert.deepEqual(await page.evaluate(from => window.readHostMessages().slice(from).at(-1), beforeWorkspaceClick),
      { kind: 'markdownExport.workspace' })

    const exportToggle = page.locator('.vsidian-pdf-export-toggle')
    await exportToggle.press('Enter')
    const folderItem = page.getByRole('menuitem', { name: zhCn['markdownExport.menu.folder'], exact: true })
    assert.equal(await folderItem.isVisible(), true, '展开后应显示文件夹导出项')
    assert.equal(await page.evaluate(() => window.requestViewState().paint.exportMenuFolderPainted), true)
    await page.keyboard.press('End')
    assert.equal(await folderItem.evaluate(el => el === document.activeElement), true, 'End 应到达末项文件夹导出')
    await page.keyboard.press('ArrowUp')
    assert.equal(await workspaceItem.evaluate(el => el === document.activeElement), true, '工作区项应在文件夹项之前')
    await page.keyboard.press('ArrowDown')
    assert.equal(await folderItem.evaluate(el => el === document.activeElement), true)
    const beforeFolderClick = await page.evaluate(() => window.readHostMessages().length)
    await folderItem.click()
    assert.deepEqual(await page.evaluate(from => window.readHostMessages().slice(from).at(-1), beforeFolderClick),
      { kind: 'markdownExport.folder' })
    assert.equal(await exportToggle.getAttribute('aria-expanded'), 'false')
    assert.equal(await page.evaluate(() => window.requestViewState().paint.exportMenuFolderPainted), false)

    // ---- 绘制层可见性与图标随态（live：edit 可见、book 隐藏）----
    await page.waitForSelector('.vsidian-view-toggle')
    let paint = await page.evaluate(() => window.readTogglePaint())
    assert.ok(paint.visible, '双态按钮应有绘制尺寸')
    assert.ok(paint.hitIsButton, true, '按钮中心点元素命中应为按钮自身（未被遮挡）')
    assert.notEqual(paint.editDisplay, 'none', 'live 态应显示编辑类图标（SVG path 默认 inline）')
    assert.equal(paint.bookDisplay, 'none', 'live 态应隐藏书本图标')
    assert.equal(paint.aria, zhCn['toolbar.switchToReading'], 'live 态 aria 表目标动作（切换到阅读）')
    assert.equal(paint.title, zhCn['toolbar.switchToReading'], 'title 与 aria 同词')

    // ---- #158/#208 右端组几何（绘制层）：刷新嵌入资源按钮（#208 起持有
    //      margin-left:auto）与双态切换均位于工具栏水平中点右侧。PDF 导出
    //      按钮插在两者之间，右端组现为「刷新 → 导出 → 双态 → 侧栏」四件，
    //      相邻两件之间均以工具栏 gap（4px）紧邻 ----
    assert.ok(paint.refreshCenterX !== null && paint.refreshCenterX > paint.toolbarCenterX,
      `刷新按钮中心应位于工具栏水平中点右侧（#208 右端组首按钮）：refreshCenterX=${paint.refreshCenterX}, toolbarCenterX=${paint.toolbarCenterX}`)
    assert.ok(paint.refreshGapToView !== null && Math.abs(paint.refreshGapToView - 4) < 1,
      `刷新按钮与导出按钮应以工具栏 gap 紧邻（实测间距 ${paint.refreshGapToView}px）`)
    assert.ok(paint.centerX > paint.toolbarCenterX,
      `双态按钮中心应位于工具栏水平中点右侧（#158 右端组）：centerX=${paint.centerX}, toolbarCenterX=${paint.toolbarCenterX}`)
    assert.ok(paint.gapToSidebar !== null && Math.abs(paint.gapToSidebar - 4) < 1,
      `双态切换与侧栏开关应以工具栏 gap 紧邻组成右端组（实测间距 ${paint.gapToSidebar}px）`)
    // 导出按钮与双态切换同样属于右端组且以 gap 紧邻（50px = 26px 按钮 + ...；
    // 用相邻几何直接核对，不依赖夹具新增字段：导出按钮右缘到双态左缘）
    const exportGap = await page.evaluate(() => {
      const exp = document.querySelector('.vsidian-pdf-export-toggle').getBoundingClientRect()
      const view = document.querySelector('.vsidian-view-toggle').getBoundingClientRect()
      return view.left - exp.right
    })
    assert.ok(Math.abs(exportGap - 4) < 1, `导出按钮与双态切换应以工具栏 gap 紧邻（实测间距 ${exportGap}px）`)

    // ---- 点击出站 + 宿主回环后图标随态翻转（reading：book 可见）----
    const beforeClick = await page.evaluate(() => window.readHostMessages().length)
    await page.locator('.vsidian-view-toggle').click()
    await page.waitForFunction(() =>
      document.querySelector('.vsidian-body')?.classList.contains('vsidian-mode-reading'))
    const messages = await page.evaluate((from) =>
      window.readHostMessages().slice(from), beforeClick)
    assert.ok(messages.some((m) => m.kind === 'view.switch.request' && m.target === 'reading'),
      '点击应出站 view.switch.request target=reading')
    paint = await page.evaluate(() => window.readTogglePaint())
    assert.notEqual(paint.bookDisplay, 'none', 'reading 态应显示书本图标')
    assert.equal(paint.editDisplay, 'none', 'reading 态应隐藏编辑图标')
    assert.equal(paint.aria, zhCn['toolbar.switchToLive'], 'reading 态 aria 随态换词')
    await exportToggle.click()
    assert.equal(await page.evaluate(() => window.requestViewState().paint.exportMenuFolderPainted), true,
      '阅读态也应绘制文件夹导出项')
    await page.keyboard.press('Escape')

    // ---- Ctrl+Q 真实按键（reading 视图聚焦）→ keybindings.execute 出站 ----
    await page.evaluate(() => window.focusReading())
    const beforeKey = await page.evaluate(() => window.readHostMessages().length)
    await page.keyboard.press('Control+q')
    let keyMessages = await page.evaluate((from) =>
      window.readHostMessages().slice(from), beforeKey)
    assert.ok(keyMessages.some((m) => m.kind === 'keybindings.execute' && m.id === 'toggleDualView'),
      'reading 聚焦下 Ctrl+Q 应出站 keybindings.execute toggleDualView')
    // 回环（宿主 executeCommand → 双态切换 → view.mode.set live）
    await page.evaluate(() => window.readHostMessages()
      .filter((m) => m.kind === 'view.switch.request').length)
    await page.waitForFunction(() =>
      document.querySelector('.vsidian-body')?.classList.contains('vsidian-mode-live'))

    // ---- live 正文聚焦下 Ctrl+Q 同样触发 ----
    await page.evaluate(() => { window.locate(0); window.focusEditor() })
    const beforeKey2 = await page.evaluate(() => window.readHostMessages().length)
    await page.keyboard.press('Control+q')
    keyMessages = await page.evaluate((from) =>
      window.readHostMessages().slice(from), beforeKey2)
    assert.ok(keyMessages.some((m) => m.kind === 'keybindings.execute' && m.id === 'toggleDualView'),
      'live 正文聚焦下 Ctrl+Q 应出站 keybindings.execute')
    await page.waitForFunction(() =>
      document.querySelector('.vsidian-body')?.classList.contains('vsidian-mode-reading'))

    // ---- 焦点环不出现（验收修复：键盘切换后的程序化聚焦命中
    //      :focus-visible，UA 默认焦点环会围住整个阅读容器且点击正文
    //      不消除）——阅读容器聚焦态 computed outline 须为 none ----
    const ring = await page.evaluate(() => {
      const el = document.querySelector('.vsidian-view-reading')
      return { focused: document.activeElement === el, style: getComputedStyle(el).outlineStyle }
    })
    // 焦点接管是行为语义（键盘滚动依赖容器聚焦）。焦点环本身在 headless
    // 不可复现：真机黄线来自 Chromium UA 规则 :focus-visible{outline:auto}
    // （键盘序列后的程序化聚焦触发启发式），CDP 合成键盘不触发——回归
    // 防线是 CSS 契约测试钉住 #app .vsidian-view-reading:focus{outline:none}
    assert.equal(ring.focused, true, '编辑器有焦点时切入阅读，容器应接管焦点（键盘滚动依赖）')

    // ---- mousedown 不抢正文焦点（回到 live 后验证）----
    await page.evaluate(() => window.readHostMessages())
    // 切回 live（经按钮点击回环）
    await page.locator('.vsidian-view-toggle').click()
    await page.waitForFunction(() =>
      document.querySelector('.vsidian-body')?.classList.contains('vsidian-mode-live'))
    await page.evaluate(() => window.focusEditor())
    await page.locator('.vsidian-view-toggle').dispatchEvent('mousedown')
    assert.equal(await page.evaluate(() => window.editorHasFocus()), true,
      'mousedown 按钮后正文应保持焦点')

    // ---- 标签页隐藏即销毁的等价重建：纯滚动视口跨 controller 保留 ----
    const longDoc = Array.from({ length: 240 }, (_, i) =>
      `## 段落 ${i}\n\n这是足够长的正文，用于验证滚动进度。\n`).join('\n')
    await page.evaluate((text) => window.resetViewportDoc(text), longDoc)
    await page.waitForFunction(() => {
      const el = document.querySelector('.cm-scroller')
      return el && el.scrollHeight > el.clientHeight + 1000
    })
    await page.evaluate(() => {
      const el = document.querySelector('.cm-scroller')
      el.scrollTop = 640
      el.dispatchEvent(new Event('scroll'))
    })
    const liveTop = await page.evaluate(() => document.querySelector('.cm-scroller').scrollTop)
    assert.ok(liveTop > 100, 'live 前置条件：视口已滚离文首')
    await page.waitForTimeout(80)
    const liveCenter = await page.evaluate(() => window.liveCenterLine())
    assert.ok(liveCenter > 1, 'live 前置条件：视口中心已离开文首')
    await page.evaluate((text) => window.reloadViewportDoc(text), longDoc)
    await page.waitForFunction((line) =>
      window.liveCenterLine() !== null && Math.abs(window.liveCenterLine() - line) <= 1, liveCenter)
    await page.waitForTimeout(100)
    assert.ok(Math.abs((await page.evaluate(() => window.liveCenterLine())) - liveCenter) <= 1,
      'live 重建后视口中心应保持同一源码行')

    // 已保存过源码中心后再滚动：新像素位置不能携带上一次视口的旧中心点。
    await page.waitForTimeout(300)
    await page.evaluate(() => {
      const el = document.querySelector('.cm-scroller')
      el.scrollTop += 400
      el.dispatchEvent(new Event('scroll'))
    })
    await page.waitForTimeout(80)
    const nextLiveCenter = await page.evaluate(() => window.liveCenterLine())
    assert.ok(nextLiveCenter > liveCenter + 2, '第二次滚动应抵达不同源码区域')
    await page.evaluate((text) => window.reloadViewportDoc(text), longDoc)
    await page.waitForFunction((line) =>
      window.liveCenterLine() !== null && Math.abs(window.liveCenterLine() - line) <= 1, nextLiveCenter)

    await page.evaluate((text) => window.resetViewportDoc(text), longDoc)
    await page.evaluate(() => window.setViewportMode('reading'))
    await page.waitForFunction(() => {
      const el = document.querySelector('.vsidian-view-reading')
      return el && el.scrollHeight > el.clientHeight + 1000
    })
    await page.evaluate(() => {
      const el = document.querySelector('.vsidian-view-reading')
      el.scrollTop = 720
      el.dispatchEvent(new Event('scroll'))
    })
    await page.waitForTimeout(100)
    const readingTop = await page.evaluate(() => document.querySelector('.vsidian-view-reading').scrollTop)
    assert.ok(readingTop > 100, 'reading 前置条件：视口已滚离文首')
    await page.evaluate((text) => window.reloadViewportDoc(text), longDoc)
    await page.waitForTimeout(120)
    assert.ok(Math.abs((await page.evaluate(() => document.querySelector('.vsidian-view-reading').scrollTop)) - readingTop) <= 2,
      'reading 重建后视口应稳定在离开时位置')

    // 滚轮抵达 Live 正文的滚动末端时，末行仍可读，下方留白不算正文。
    for (const [scenario, height, tail, scrollBack] of [
      ['普通行', 640, '这是文档的最后一行。', 0],
      ['Callout', 480, '> [!note] 文末提示\n> 这是文档的最后一行。', 0],
      ['表格', 480, '| 项目 | 值 |\n| --- | --- |\n| 这是文档的最后一行。 | 完成 |', 0],
      ['标题', 480, '# 这是文档的最后一行。', 120],
      ['折行', 560, '这是文档的最后一行。'.repeat(18), 0],
      ['末尾空行', 560, '> [!note] 文末提示\n> 这是文档的最后一行。\n', 0],
    ]) {
      // 先固定滚动口，再挂新文档。否则紧接 resize 的单次大滚轮
      // 可能仍按旧滚动范围被截断；末行虽已挂载，视口却没有触底。
      await page.setViewportSize({ width: 900, height })
      await page.evaluate((text) => window.resetViewportDoc(text), longDoc + tail)
      await page.waitForFunction(() => {
        const scroller = document.querySelector('.vsidian-view-live .cm-scroller')
        return scroller && scroller.scrollHeight > scroller.clientHeight + 1000 &&
          parseFloat(scroller.style.getPropertyValue('--_vsidian-live-end-space')) > 0
      })
      // 第一帧提交包含文末留白的布局，再送真实滚轮；不重发输入来掩盖未触底。
      await page.evaluate(() => new Promise((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(resolve))))
      const lastLine = scenario === '末尾空行'
        ? liveScroller.locator('.cm-content > .cm-line:last-child')
        : liveScroller.locator('.cm-line').filter({ hasText: '这是文档的最后一行。' })
      const box = await liveScroller.boundingBox()
      await page.mouse.move(box.x + 60, box.y + 100)
      await page.mouse.wheel(0, 100_000)
      await lastLine.waitFor()
      await page.waitForFunction(() => {
        const scroller = document.querySelector('.vsidian-view-live .cm-scroller')
        return scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop <= 1
      }).catch(async (cause) => {
        const scroll = await liveScroller.evaluate((el) => ({
          top: el.scrollTop, height: el.clientHeight, fullHeight: el.scrollHeight,
          endSpace: el.style.getPropertyValue('--_vsidian-live-end-space'),
        }))
        throw new Error(`Live 滚轮未触底（${theme} / ${scenario}）：${JSON.stringify(scroll)}`, { cause })
      })
      const readTailPaint = () => lastLine.evaluate((line) => {
        const scroller = line.closest('.cm-scroller')
        const viewport = scroller.getBoundingClientRect()
        const rect = line.getBoundingClientRect()
        const text = document.createRange()
        text.selectNodeContents(line)
        const glyphs = text.getClientRects()[0] ?? rect
        const painted = document.elementFromPoint(glyphs.left + 2, (glyphs.top + glyphs.bottom) / 2)
        const blank = document.elementFromPoint(glyphs.left + 2, viewport.bottom - 10)
        return {
          top: rect.top - viewport.top,
          textVisible: glyphs.top >= viewport.top && glyphs.bottom < viewport.bottom && line.contains(painted),
          blankBelow: scroller.contains(blank) && !blank.closest('.cm-line'),
        }
      })
      const paintAtEnd = await readTailPaint()
      assert.ok(Math.abs(paintAtEnd.top) <= 5 && paintAtEnd.textVisible && paintAtEnd.blankBelow,
        `Live 滚动到底时末行应显示在视口首行，下方是空白（${scenario}）：${JSON.stringify(paintAtEnd)}`)
      let savedTop = paintAtEnd.top
      if (scrollBack > 0) {
        await page.mouse.wheel(0, -scrollBack)
        await page.waitForFunction((gap) => {
          const scroller = document.querySelector('.vsidian-view-live .cm-scroller')
          return scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop >= gap - 1
        }, scrollBack)
        savedTop = await lastLine.evaluate((line) =>
          line.getBoundingClientRect().top - line.closest('.cm-scroller').getBoundingClientRect().top)
      }
      await page.evaluate((text) => window.reloadViewportDoc(text), longDoc + tail)
      await lastLine.waitFor()
      await page.evaluate(async () => {
        // 重挂期间表格、折行等布局会再测量；等待该轮绘制，而非假定两帧内固定。
        for (let i = 0; i < 4; i++) await new Promise((resolve) => requestAnimationFrame(resolve))
      })
      const restoredTop = await lastLine.evaluate((line) =>
        line.getBoundingClientRect().top - line.closest('.cm-scroller').getBoundingClientRect().top)
      assert.ok(Math.abs(restoredTop - savedTop) <= 2,
        `隐藏并重建 Live 后应保留末行的可见位置（${scenario}：${savedTop} → ${restoredTop}）`)
      if (scenario === '表格') {
        // 重挂后再到底，不能被尚未校准的行号列高度拉出多余行程。
        await page.mouse.wheel(0, 100_000)
        await page.waitForFunction(() => {
          const scroller = document.querySelector('.vsidian-view-live .cm-scroller')
          return scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop <= 1
        })
        const top = await lastLine.evaluate((line) =>
          line.getBoundingClientRect().top - line.closest('.cm-scroller').getBoundingClientRect().top)
        assert.ok(Math.abs(top - savedTop) <= 2, `文末表格重挂后再次触底应对齐（${savedTop} → ${top}）`)
      }
      if (scenario === '折行') {
        for (const gapBeforeReflow of [0, 120]) {
          const before = await liveScroller.evaluate((el) => {
            const height = el.clientHeight
            const maxHeight = el.style.maxHeight
            const space = parseFloat(el.style.getPropertyValue('--_vsidian-live-end-space'))
            el.style.maxHeight = (height - 80) + 'px'
            return { height, maxHeight, space }
          })
          await page.waitForFunction(({ height, space }) => {
            const el = document.querySelector('.vsidian-view-live .cm-scroller')
            return el.clientHeight < height && parseFloat(el.style.getPropertyValue('--_vsidian-live-end-space')) < space
          }, before)
          // 在同一个任务里扩大滚动口，并按仍未重测的滚动范围定位；对应滚轮先于
          // CodeMirror 布局写回抵达旧末端的次序。后续测量和绘制继续走真实控制器。
          const oldLayout = await liveScroller.evaluate((el, { maxHeight, gap }) => {
            const space = parseFloat(el.style.getPropertyValue('--_vsidian-live-end-space'))
            el.style.maxHeight = maxHeight
            const height = el.clientHeight
            el.scrollTop = el.scrollHeight - height - gap
            return { space, height, gap: el.scrollHeight - height - el.scrollTop }
          }, { maxHeight: before.maxHeight, gap: gapBeforeReflow })
          assert.equal(oldLayout.height, before.height, '前置条件：滚动口已扩大')
          assert.ok(Math.abs(oldLayout.gap - gapBeforeReflow) <= 1, '前置条件：留白重测前的位置有效')
          await page.waitForFunction((space) => {
            const el = document.querySelector('.vsidian-view-live .cm-scroller')
            return parseFloat(el.style.getPropertyValue('--_vsidian-live-end-space')) > space
          }, oldLayout.space)
          const gap = await liveScroller.evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop)
          if (gapBeforeReflow === 0) {
            assert.ok(gap <= 1, `留白重测后应停在新末端，实际距底 ${gap}px`)
            const paint = await readTailPaint()
            assert.ok(Math.abs(paint.top) <= 5 && paint.textVisible && paint.blankBelow,
              `留白重测后末行仍应绘在视口首行：${JSON.stringify(paint)}`)
          } else {
            assert.ok(gap > 1, '原先不在滚动末端时，留白重测不得把视口拉到底')
          }
        }
      }
    }
    assert.ok(!(await page.evaluate(() => window.readHostMessages())).some(({ kind }) => kind === 'edit.request'),
      '滚过末行和调整窗口大小不应写回源文')

    assert.deepEqual(errors, [], `页面不应有脚本错误: ${errors.join('; ')}`)
    await page.close()
  }
  console.log('viewToggle: 全部场景通过（明暗主题）')
} finally {
  await browser.close()
}
