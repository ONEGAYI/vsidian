// 设置页生产入口的真实浏览器集成：原生输入、绘制属性、主题与窄屏。
// #95 i18n：页面注入 zh-cn 数据岛首帧装配语言包，文案断言与字典同源
// （不再复制字面量）。#96 起导航默认选中「常规」分组。
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { mkdir, readFile } from 'node:fs/promises'
import { artifactPath, build, chromium, loadFixtureScript } from './runtime.mjs'
import { buildZhLocaleIsland } from './localeIsland.mjs'
import { buildSettingsMain } from './settingsBundle.mjs'
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const output = await buildSettingsMain(root)
await build({
  entryPoints: [path.join(root, 'src/webview/editorThemePreview.ts')], bundle: true, format: 'esm',
  outfile: artifactPath(root, 'settings/preview.js'), loader: { '.svg': 'dataurl', '.woff2': 'dataurl' },
})
const previewJs = await readFile(artifactPath(root, 'settings/preview.js'), 'utf8')
// 同生产打包处理 @import 与资源路径，不能把含相对导入的 CSS 直接塞进 blob。
await build({
  entryPoints: [path.join(root, 'test/browser/editorThemesFixture.ts')], bundle: true,
  outfile: artifactPath(root, 'settings/previewEditor.js'), loader: { '.svg': 'dataurl', '.woff2': 'dataurl' },
})
const previewCss = await readFile(artifactPath(root, 'settings/previewEditor.css'), 'utf8')
const artifacts = artifactPath(root, 'screenshots/settingsPage')
await mkdir(artifacts, { recursive: true })
// 数据岛与宿主生成点同源；zhCn / en 为断言取词别名
const { islandHtml, zhCnMessages: zhCn, enMessages: en } = await buildZhLocaleIsland(root)
// 样式参考按需数据与生产宿主同源：从随包的 style-reference.json / style-reference-en.json 读取
const styleRefBaseDoc = JSON.parse(await readFile(path.join(root, 'media/style-reference/style-reference.json'), 'utf8'))
const styleRefEnDoc = JSON.parse(await readFile(path.join(root, 'media/style-reference/style-reference-en.json'), 'utf8'))
const styleRefPayload = (includeEn) => ({
  version: styleRefBaseDoc.meta.vsidianVersion,
  variableAliases: styleRefBaseDoc.variableAliases,
  categories: styleRefBaseDoc.categories,
  entries: styleRefBaseDoc.entries,
  enOverrides: includeEn ? styleRefEnDoc : {},
  hasEnOverrides: Boolean(includeEn),
})
const displayGroupKeys = ['settings.groupLayoutAndMinimap', 'settings.groupLivePreview', 'settings.groupReadingMode']
const browser = await chromium.launch({ headless: true, ignoreDefaultArgs: ['--hide-scrollbars'], channel: process.env.VSIDIAN_TEST_BROWSER_CHANNEL || undefined })
try {
  for (const theme of ['light', 'dark']) {
    const page = await browser.newPage({ viewport: { width: 1100, height: 720 } })
    const errors = []
    page.on('console', event => { if (event.type() === 'error') console.error(event.text().slice(0, 400)) })
    page.on('pageerror', (err) => errors.push(err.message))
    await page.setContent(`<html lang="zh-CN"><body class="${theme === 'dark' ? 'vscode-dark' : ''}">${islandHtml}<div id="app"></div></body></html>`)
    const palette = theme === 'light' ? ['#ffffff','#30343b','#f5f6f8','#59616d','#e0e4eb','#26313e','#ffffff','#d7dce3'] : ['#1e1e1e','#dddddd','#252526','#aaaaaa','#373d49','#ffffff','#313136','#474750']
    await page.addStyleTag({ content: `:root { --vscode-font-family: "Segoe UI", "Microsoft YaHei", sans-serif; --vscode-editor-background:${palette[0]}; --vscode-editor-foreground:${palette[1]}; --vscode-sideBar-background:${palette[2]}; --vscode-descriptionForeground:${palette[3]}; --vscode-list-activeSelectionBackground:${palette[4]}; --vscode-list-activeSelectionForeground:${palette[5]}; --vscode-input-background:${palette[6]}; --vscode-input-foreground:${palette[1]}; --vscode-panel-border:${palette[7]}; --vscode-focusBorder:#2687d4; }` })
    await page.addStyleTag({ path: output.replace(/\.js$/, '.css') })
    await page.evaluate(({ js, css }) => {
      const app = document.getElementById('app')
      app.dataset.themePreview = URL.createObjectURL(new Blob([js], { type: 'text/javascript' }))
      app.dataset.themeStyles = URL.createObjectURL(new Blob([css], { type: 'text/css' }))
    }, { js: previewJs, css: previewCss })
    await page.evaluate((payloads) => {
      window.savedSettings = { 'editor.lineNumbers': true }
      window.sentMessages = []
      window.styleRefRequests = 0
      window.acquireVsCodeApi = () => ({ postMessage(message) {
        window.sentMessages.push(message)
        setTimeout(() => {
          if (message.kind === 'settings.set') Object.assign(window.savedSettings, message.values)
          if (message.kind === 'settings.fonts.get') {
            window.dispatchEvent(new MessageEvent('message', { source: window, data: {
              kind: 'settings.fonts', families: window.fontFixture,
            } }))
            return
          }
          // 样式参考按需数据应答：仅在 webview 显式发起 styleRef.get 后由 stub 按同源 JSON 回发
          if (message.kind === 'styleRef.get') {
            window.styleRefRequests += 1
            window.dispatchEvent(new MessageEvent('message', { source: window, data: {
              kind: 'styleRef.data',
              data: message.includeEn ? payloads.en : payloads.zh,
            } }))
            return
          }
          // #602 分层口径：浏览器层没有真宿主，stub 模拟宿主应答本身必要；
          // 但 themesState 应答只允许发生在「请求已先经 postMessage 记入
          // sentMessages」之后（上方 push 先于本 setTimeout），并由装载后
          // 的 sentMessages 断言显性钉住 webview 确实发起过请求——不是
          // 静默自答。宿主转发→应答链路不由本套件覆盖：由单元测试
          // settingsPageHost（转发断言）与真宿主集成 addonThemeSettingsHost
          // （设置页「外观→主题」候选 DOM 断言）钉住。
          if (message.kind === 'addons.themesGet' || (message.kind === 'settings.set' && 'appearance.theme' in message.values)) {
            window.dispatchEvent(new MessageEvent('message', { source: window, data: {
              kind: 'addons.themesState', version: 0, themes: [],
              preferred: window.savedSettings['appearance.theme'] ?? window.savedSettings['appearance.mermaidTheme'] ?? 'default', preferredAvailable: true,
            } }))
            if (message.kind === 'addons.themesGet') return
          }
          if (message.kind === 'about.get') {
            window.dispatchEvent(new MessageEvent('message', { source: window, data: {
              kind: 'about.state', version: payloads.zh.version, apiVersion: '1.11.0',
            } }))
            return
          }
          if (message.kind === 'about.copySkillPrompt') {
            window.dispatchEvent(new MessageEvent('message', { source: window, data: {
              kind: 'about.copySkillPromptResult', ok: true,
            } }))
            return
          }
          // 通知型消息（uiState 等宿主不回执）不产生回包——真实宿主对
          // uiState 无应答；对请求/保存类回 snapshot/changed
          if (message.kind === 'settings.uiState') return
          // source: window 走允许清单身份层（#344 起设置页消息桥同款守卫）
          window.dispatchEvent(new MessageEvent('message', { source: window, data: { kind: message.kind === 'settings.set' ? 'settings.changed' : 'settings.snapshot', values: window.savedSettings } }))
        }, 0)
      } })
    }, { zh: styleRefPayload(false), en: styleRefPayload(true) })
    await loadFixtureScript(page, output)
    // #96 默认选中分组为「常规」（首个分类）——选中态绘制断言取第一个
    // 导航按钮；「编辑器」按钮仍存在（下一行 exact 匹配保证）
    const nav = page.locator('.vsidian-settings-nav-item').first()
    await nav.waitFor()
    const displayNav = page.getByRole('button', { name: zhCn['settings.displaySection'], exact: true })
    const expectedFg = theme === 'light' ? 'rgb(48, 52, 59)' : 'rgb(221, 221, 221)'
    const countInk = async (png, fromRow = 0) => page.evaluate(async ({ base64, fromRow }) => {
      const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${base64}`)).blob())
      const canvas = document.createElement('canvas')
      canvas.width = bitmap.width
      canvas.height = bitmap.height
      const context = canvas.getContext('2d')
      context.drawImage(bitmap, 0, 0)
      const data = context.getImageData(0, 0, bitmap.width, bitmap.height).data
      const background = [data[0], data[1], data[2]]
      let painted = 0
      for (let at = fromRow * bitmap.width * 4; at < data.length; at += 4) {
        if ([0, 1, 2].some((channel) => Math.abs(data[at + channel] - background[channel]) > 40)) painted++
      }
      return painted
    }, { base64: png.toString('base64'), fromRow })
    // #602 显性契约：设置页装载即发 addons.themesGet（settingsMain 装载
    // 即拉取）——stub 的 themesState 应答必须对应真实发出的请求，而非
    // 静默自答（宿主转发缺陷曾在浏览器层被 stub 应答掩盖，#602）
    await page.waitForFunction(() => window.sentMessages.some((m) => m.kind === 'addons.themesGet'), null, { timeout: 8000 })
    assert.ok(await page.evaluate(() => window.sentMessages.some(m => m.kind === 'addons.suggestionsGet')))
    await page.getByRole('button', { name: zhCn['settings.editorCategory'], exact: true }).waitFor()
    const paint = await nav.evaluate(el => {
      const cs = getComputedStyle(el)
      const svg = getComputedStyle(el.querySelector('svg'))
      return { bg: cs.backgroundColor, fg: cs.color, radius: cs.borderRadius, display: cs.display, iconStroke: svg.stroke, iconFill: svg.fill }
    })
    assert.equal(paint.bg, theme === 'light' ? 'rgb(224, 228, 235)' : 'rgb(55, 61, 73)')
    assert.notEqual(paint.fg, paint.bg)
    assert.equal(paint.radius, '9px')
    assert.equal(paint.display, 'flex')
    assert.notEqual(paint.iconStroke, 'none')
    assert.equal(paint.iconFill, 'none')
    await page.screenshot({ path: path.join(artifacts, `settings-${theme}.png`) })
    const search = page.getByRole('searchbox', { name: zhCn['settings.searchAriaLabel'] })
    await search.focus()
    await page.keyboard.type('not found')
    assert.match(await page.locator('.vsidian-settings-list').innerText(), new RegExp(escapeRegExp(zhCn['settings.searchEmpty'].slice(0, 5))))
    await page.keyboard.press('Escape')
    await page.keyboard.insertText('编辑区左侧')
    const result = page.locator('.vsidian-settings-result')
    assert.equal(await result.count(), 1)
    assert.equal(await result.locator('.vsidian-settings-result-category').innerText(), zhCn['settings.displaySection'])
    await result.click()
    const box = page.getByRole('checkbox', { name: zhCn['setting.editorLineNumbers.title'], exact: true })
    assert.equal(await box.evaluate(el => document.activeElement === el), true)
    // #155 拨动开关（绘制层）：appearance none 纯 CSS 自绘，选中态为强调色
    const switchPaint = await box.evaluate(el => {
      const cs = getComputedStyle(el)
      return { appearance: cs.appearance, radius: cs.borderRadius, width: cs.width,
        checkedBg: cs.backgroundColor }
    })
    assert.equal(switchPaint.appearance, 'none')
    assert.equal(switchPaint.radius, '999px')
    assert.equal(switchPaint.width, '36px')
    assert.equal(switchPaint.checkedBg, 'rgb(38, 135, 212)', '开态轨道应为主题强调色')
    await page.keyboard.press('Space')
    await page.getByRole('status').filter({ hasText: zhCn['settings.saveDone'] }).waitFor()
    assert.equal(await box.isChecked(), false)
    assert.equal(await displayNav.getAttribute('aria-current'), 'page', '搜索定位后侧栏选中显示页')
    const displayCards = page.locator('.vsidian-settings-list > .vsidian-settings-group')
    await assertDisplayLabels(page, zhCn)
    assert.deepEqual(await displayCards.evaluateAll((cards) => cards.map((card) =>
      [...card.querySelectorAll('[data-setting-key]')].map((control) => control.dataset.settingKey))), [
      ['editor.readableLineWidth', 'editor.minimapLive', 'editor.minimapReading', 'editor.minimapWidth'],
      ['editor.lineNumbers', 'editor.gitGutter', 'editor.htmlFadedSource'],
      ['editor.readingBreaks', 'editor.readingTableLayout', 'editor.readingTableStickyHeader'],
    ], '三张卡片各自收纳对应设置，Git 开关紧随行号')
    const gitBox = page.getByRole('checkbox', { name: zhCn['setting.gitGutter.title'], exact: true })
    assert.equal(await gitBox.isChecked(), false, '默认关闭 Git')
    assert.equal(await gitBox.isDisabled(), false, '行号关闭不禁用 Git')
    await gitBox.check()
    await page.waitForFunction(() => window.savedSettings['editor.gitGutter'] === true)
    assert.equal(await box.isDisabled(), false, '开启 Git 不禁用行号')

    const sidebarPaths = await page.locator('.vsidian-settings-sidebar svg path').evaluateAll(
      (paths) => paths.map((path) => path.getAttribute('d')))
    const displayPaths = []
    for (const [label, glyph] of [
      [zhCn['settings.displaySection'], displayNav.locator('svg')],
      ...displayGroupKeys.map((key) => [zhCn[key], page.getByRole('heading', {
        level: 3, name: zhCn[key], exact: true,
      }).locator('svg')]),
    ]) {
      assert.ok(await glyph.isVisible(), `${label}应显示 SVG 字形`)
      assert.equal(await glyph.getAttribute('aria-hidden'), 'true')
      assert.equal(await glyph.getAttribute('viewBox'), '0 0 24 24')
      const strokePath = glyph.locator(':scope > path')
      assert.equal(await glyph.locator(':scope > *').count(), 1, `${label}应只有一条内联 path`)
      const { d, stroke, color, fill, strokeWidth } = await strokePath.evaluate((path) => {
        const { stroke, color, fill, strokeWidth } = getComputedStyle(path)
        return { d: path.getAttribute('d'), stroke, color, fill, strokeWidth }
      })
      assert.ok(d, `${label}应有可绘制路径`)
      assert.notEqual(stroke, 'none')
      assert.equal(stroke, color, `${label}的描边应跟随主题前景`)
      assert.equal(fill, 'none')
      assert.equal(strokeWidth, '1.7px')
      const ink = await countInk(await glyph.screenshot())
      assert.ok(ink > 5, `${label}在${theme}主题下应有真实墨迹（命中 ${ink} 像素）`)
      displayPaths.push(d)
    }
    assert.equal(new Set(displayPaths).size, 4, '显示器与三枚组头图标使用互异路径')
    for (const [i, key] of displayGroupKeys.entries()) {
      assert.ok(!sidebarPaths.includes(displayPaths[i + 1]), `${zhCn[key]}不能复用侧栏字形`)
      const glyph = page.getByRole('heading', { level: 3, name: zhCn[key], exact: true }).locator('svg')
      await assertInlineCardHeader(glyph, expectedFg, zhCn[key])
    }
    await page.setViewportSize({ width: 1100, height: 1180 })
    await page.locator('.vsidian-settings-main').evaluate((el) => { el.scrollTop = 0 })
    await page.screenshot({ path: path.join(artifacts, `settings-${theme}-display.jpg`), quality: 78 })
    await page.setViewportSize({ width: 1100, height: 720 })
    const tableLayout = page.getByRole('combobox', { name: zhCn['setting.readingTableLayout.title'], exact: true })
    assert.equal(await tableLayout.inputValue(), 'wrap', '新安装默认折行')
    assert.deepEqual(await tableLayout.locator('option').allInnerTexts(),
      [zhCn['setting.readingTableLayout.wrap'], zhCn['setting.readingTableLayout.singleLine']])
    await tableLayout.selectOption('single-line')
    await page.waitForFunction(() => window.savedSettings['editor.readingTableLayout'] === 'single-line')
    const stickyHeader = page.getByRole('checkbox', { name: zhCn['setting.readingTableStickyHeader.title'], exact: true })
    assert.equal(await stickyHeader.isChecked(), true, '新安装默认冻结表头')
    await stickyHeader.uncheck()
    await page.waitForFunction(() => window.savedSettings['editor.readingTableStickyHeader'] === false)
    await search.fill(zhCn['setting.searchRevealHint.title'])
    assert.equal(await result.count(), 1)
    assert.equal(await result.locator('.vsidian-settings-result-category').innerText(), zhCn['settings.generalSection'])
    await result.click()
    const firstGeneralCard = page.locator('.vsidian-settings-list > .vsidian-settings-group').first()
    const hint = firstGeneralCard.getByRole('checkbox', { name: zhCn['setting.searchRevealHint.title'], exact: true })
    assert.ok(await hint.isVisible(), '搜索定位提示应出现在常规首卡')
    assert.ok(await hint.evaluate((el) => document.activeElement === el &&
      getComputedStyle(el.closest('.vsidian-settings-item')).outlineStyle === 'solid'), '跳转后聚焦并描边定位')
    await hint.check()
    await page.waitForFunction(() => window.savedSettings['editor.searchRevealHint'] === true)
    await displayNav.click()
    assert.equal(await tableLayout.inputValue(), 'single-line', '重新进入设置页分组时回显保存档位')
    assert.equal(await stickyHeader.isChecked(), false, '重新进入设置页分组时回显关闭状态')
    await stickyHeader.check()
    await page.waitForFunction(() => window.savedSettings['editor.readingTableStickyHeader'] === true)
    const liveMinimap = page.getByRole('checkbox', { name: zhCn['setting.minimapLive.title'], exact: true })
    const readingMinimap = page.getByRole('checkbox', { name: zhCn['setting.minimapReading.title'], exact: true })
    const minimapWidth = page.getByRole('slider', { name: zhCn['setting.minimapWidth.title'], exact: true })
    const layoutHeading = page.getByRole('heading', { level: 3, name: zhCn['settings.groupLayoutAndMinimap'], exact: true })
    for (const toggle of [liveMinimap, readingMinimap]) {
      assert.ok(await toggle.isChecked(), '两个模式默认开启')
      assert.equal(await toggle.evaluate(el => el.closest('.vsidian-settings-group').querySelector('h3').textContent),
        await layoutHeading.textContent(), '模式开关落在版面与预览地图组')
    }
    assert.equal(await minimapWidth.inputValue(), '100')
    assert.deepEqual(await minimapWidth.evaluate(el => [el.min, el.max, el.step]), ['60', '200', '10'])
    await minimapWidth.press('ArrowRight')
    await page.waitForFunction(() => window.savedSettings['editor.minimapWidth'] === 110)

    const waitModes = (live, reading) => page.waitForFunction(({ live, reading }) =>
      (window.savedSettings['editor.minimapLive'] ?? true) === live &&
      (window.savedSettings['editor.minimapReading'] ?? true) === reading, { live, reading })
    await liveMinimap.uncheck()
    await waitModes(false, true)
    assert.ok(await readingMinimap.isChecked())
    assert.ok(await minimapWidth.isEnabled(), '只有阅读模式开启仍可调宽')
    await readingMinimap.uncheck()
    await waitModes(false, false)
    assert.ok(await minimapWidth.isDisabled(), '两项都关闭才灰化')
    assert.equal(await minimapWidth.evaluate((el) => getComputedStyle(el.closest('label')).opacity), '0.55')
    assert.equal(await minimapWidth.inputValue(), '110')

    await readingMinimap.check()
    await waitModes(false, true)
    assert.ok(await minimapWidth.isEnabled(), '从都关闭恢复阅读模式即解禁')
    await readingMinimap.uncheck()
    await waitModes(false, false)
    await liveMinimap.check()
    await waitModes(true, false)
    assert.equal(await readingMinimap.isChecked(), false)
    assert.ok(await minimapWidth.isEnabled(), '从都关闭恢复实时预览即解禁')
    assert.equal(await minimapWidth.evaluate((el) => getComputedStyle(el.closest('label')).opacity), '1')

    // 编辑器拖宽与切换命令的外部变更推送，不必重开设置页。
    await page.evaluate(() => {
      Object.assign(window.savedSettings, { 'editor.minimapLive': false, 'editor.minimapReading': true, 'editor.minimapWidth': 150 })
      window.dispatchEvent(new MessageEvent('message', { source: window, data: {
        kind: 'settings.changed', external: true, values: window.savedSettings,
      } }))
    })
    assert.equal(await liveMinimap.isChecked(), false)
    assert.ok(await readingMinimap.isChecked())
    assert.ok(await minimapWidth.isEnabled())
    assert.equal(await minimapWidth.inputValue(), '150')
    assert.match(await minimapWidth.getAttribute('aria-valuetext'), /150\s*px/i)

    // 编辑器页保留编辑、符号输入、代码块、中文分词四组，共用 16px 图标槽。
    await page.getByRole('button', { name: zhCn['settings.editorCategory'], exact: true }).click()
    assert.deepEqual(await page.getByRole('heading', { level: 3 }).allInnerTexts(), [
      zhCn['settings.groupEditing'], zhCn['settings.groupSymbols'], zhCn['settings.groupCodeblock'], zhCn['wordSegment.title'],
    ])
    assert.equal(await page.locator('[data-setting-key="editor.lineNumbers"], [data-setting-key="editor.searchRevealHint"]').count(), 0)
    const iconPaint = await page.evaluate(() => {
      const textStart = (h3) => {
        for (const node of h3.childNodes) {
          if (node.nodeType === Node.TEXT_NODE && node.textContent.trim()) {
            const range = document.createRange()
            range.selectNodeContents(node)
            return range.getBoundingClientRect().left
          }
        }
        return NaN
      }
      return [...document.querySelectorAll('.vsidian-settings-group-title')].map((h3) => {
        const box = h3.getBoundingClientRect()
        const svg = h3.querySelector('svg')
        const glyph = svg ?? h3.querySelector('.vsidian-settings-generated-icon')
        const r = glyph?.getBoundingClientRect()
        return {
          icon: !!glyph,
          generated: !!glyph && glyph !== svg,
          dataIcon: glyph && glyph !== svg ? glyph.getAttribute('data-icon') : '',
          width: r?.width ?? 0,
          height: r?.height ?? 0,
          iconLeft: r ? r.left - box.left : NaN,
          textLeft: textStart(h3) - box.left,
          stroke: svg ? getComputedStyle(svg).stroke : '',
          fill: svg ? getComputedStyle(svg).fill : '',
          backgroundImage: glyph ? getComputedStyle(glyph).backgroundImage : '',
          rowHeight: box.height,
        }
      })
    })
    assert.equal(iconPaint.length, 4, '编辑器页应有四个二级组标题')
    const withIcon = iconPaint.filter((g) => g.icon)
    assert.equal(withIcon.length, 4, '编辑器四组均应有图标')
    for (const g of withIcon) {
      assert.equal(g.width, 16, '图标渲染盒应为 16px（绘制层：样式未注入时退默认尺寸即失败）')
      assert.equal(g.height, 16)
      assert.equal(Math.round(g.iconLeft), 20, '图标应贴左 padding 缘')
      assert.equal(Math.round(g.textLeft), 44, '标题文字应右移（20 padding + 16 图标 + 8 gap）')
      if (!g.generated) {
        assert.equal(g.stroke, expectedFg, '内联图标描边应随主题前景色（currentColor）')
        assert.equal(g.fill, 'none')
      }
    }
    assert.equal(iconPaint[1].generated, true, '符号输入组应显示打字机生图资产')
    assert.equal(iconPaint[1].dataIcon, 'typewriter')
    assert.match(iconPaint[1].backgroundImage, /data:image\/svg\+xml/u, '打字机 SVG 应由样式真实加载')
    assert.equal(iconPaint[3].generated, true, '中文分词组（尾组）应显示分词生图资产')
    assert.equal(iconPaint[3].dataIcon, 'wordSegment')
    assert.match(iconPaint[3].backgroundImage, /data:image\/svg\+xml/u, '分词 SVG 应由样式真实加载')
    assert.equal(new Set(iconPaint.map((g) => g.rowHeight)).size, 1, '各组标题行高应一致（图标不撑行）')
    const typewriterPng = await page.locator(".vsidian-settings-group-title .vsidian-settings-generated-icon[data-icon='typewriter']").screenshot()
    const typewriterInk = await countInk(typewriterPng)
    assert.ok(typewriterInk > 5, `打字机在${theme}主题下应真实绘制（命中${typewriterInk}像素）`)
    // #265 接线：分词二级组（#264）标题已登记 wordSegment 资产，真实组内
    // 图标直接做主题选择与绘制核验（不再临时挂载探针后移除）。
    const segment = page.locator(".vsidian-settings-group-title .vsidian-settings-generated-icon[data-icon='wordSegment']")
    assert.equal(await segment.count(), 1, '分词生图图标应恰为真实组标题上的一枚')
    assert.match(await segment.evaluate(el => getComputedStyle(el).backgroundImage), /data:image\/svg\+xml/u)
    const segmentInk = await countInk(await segment.screenshot())
    assert.ok(segmentInk > 5, `分词图标在${theme}主题下应真实绘制（命中${segmentInk}像素）`)
    // 代码块卡片关闭后子项就地禁用、灰化，独立的语法高亮不受影响。
    const cardBox = page.getByRole('checkbox', { name: zhCn['setting.codeblockCard.title'], exact: true })
    const lineNumbersBox = page.getByRole('checkbox', { name: zhCn['setting.codeblockLineNumbers.title'], exact: true })
    const copyButtonBox = page.getByRole('checkbox', { name: zhCn['setting.codeblockCopyButton.title'], exact: true })
    const highlightBox = page.getByRole('checkbox', { name: zhCn['setting.codeblockHighlight.title'], exact: true })
    assert.equal(await lineNumbersBox.isDisabled(), false, '卡片开（默认）时卡内行号应可用')
    await cardBox.click()
    await page.getByRole('status').filter({ hasText: zhCn['settings.saveDone'] }).waitFor()
    assert.equal(await lineNumbersBox.isDisabled(), true, '卡片关闭后卡内行号应禁用')
    assert.equal(await copyButtonBox.isDisabled(), true, '卡片关闭后复制按钮应禁用')
    assert.equal(await highlightBox.isDisabled(), false, '语法高亮独立于卡片，不应受影响')
    const dimPaint = await lineNumbersBox.evaluate(el => {
      const label = el.closest('.vsidian-settings-item')?.querySelector('.vsidian-settings-item-label')
      return { opacity: getComputedStyle(label).opacity, disabled: el.disabled }
    })
    assert.equal(dimPaint.opacity, '0.55', '依赖禁用条目应降不透明度（灰化可见）')
    await page.screenshot({ path: path.join(artifacts, `settings-${theme}-deps-disabled.png`) })
    await cardBox.click()
    await page.getByRole('status').filter({ hasText: zhCn['settings.saveDone'] }).waitFor()
    assert.equal(await lineNumbersBox.isDisabled(), false, '重新开卡后子项自动解灰')
    assert.equal(await lineNumbersBox.isChecked(), true, '依赖关闭期间子项值不被清除')
    const restorePaint = await lineNumbersBox.evaluate(el =>
      getComputedStyle(el.closest('.vsidian-settings-item')?.querySelector('.vsidian-settings-item-label')).opacity)
    assert.equal(restorePaint, '1', '解灰后不透明度恢复')
    // #155 独立滚动骨架（绘制层，编辑器分组内容超一屏）：主区滚动时侧栏静止；
    // 切过分页后主区滚动复位、根元素不整体滚动。编辑器四组内容承载本探针。
    // 侧栏「选项」组包含输入行为管理、输入联想管理与关于；核心/第三方分组也占据垂直空间，
    // 侧栏本就是设计上的独立滚动容器，
    // 探针段临时抬高视口使「内容不超一屏」前提成立，量完还原
    await page.setViewportSize({ width: 1100, height: 1040 })
    const scrollProbe = await page.evaluate(() => {
      const main = document.querySelector('.vsidian-settings-main')
      const sidebar = document.querySelector('.vsidian-settings-sidebar')
      const heading = document.querySelector('.vsidian-settings-heading')
      // 先回顶再量基线：前置交互（依赖灰化的勾选点击）可能已把主区滚到
      // 最大位，滚底对照将成空操作（#465 探针段抬高视口后暴露）
      main.scrollTop = 0
      const sidebarTop = sidebar.getBoundingClientRect().top
      const headingTop = heading.getBoundingClientRect().top
      main.scrollTop = main.scrollHeight
      const probe = {
        mainOverflow: getComputedStyle(main).overflowY,
        sidebarOverflow: getComputedStyle(sidebar).overflowY,
        mainScrollable: main.scrollHeight > main.clientHeight,
        scrolled: main.scrollTop > 0,
        sidebarStatic: sidebar.getBoundingClientRect().top === sidebarTop,
        headingMovedUp: heading.getBoundingClientRect().top < headingTop,
        sidebarNotScrollable: sidebar.scrollHeight <= sidebar.clientHeight,
        docNotScrollable: document.documentElement.scrollHeight <= innerHeight,
      }
      main.scrollTop = 0
      return probe
    })
    assert.equal(scrollProbe.mainOverflow, 'auto')
    assert.equal(scrollProbe.sidebarOverflow, 'auto')
    assert.equal(scrollProbe.mainScrollable, true, '编辑器条目应超出主区视口高度（可滚）')
    assert.equal(scrollProbe.scrolled, true)
    assert.equal(scrollProbe.sidebarStatic, true, '主区滚动时侧栏应保持静止（独立滚动容器）')
    assert.equal(scrollProbe.headingMovedUp, true, '主区内容应随滚动移动')
    assert.equal(scrollProbe.sidebarNotScrollable, true, '侧栏内容不超一屏时应无滚动')
    assert.equal(scrollProbe.docNotScrollable, true, '页面根不应再整体滚动')
    // 观察原生伪元素的实际像素。宿主的标准 scrollbar-color 不能让滚条常亮。
    const hostScroll = await page.addStyleTag({ content: 'html { scrollbar-color: red blue }' })
    const edge = () => page.screenshot({ clip: { x: 1091, y: 8, width: 9, height: 80 } })
    const waitReveal = value => page.waitForFunction(expected => getComputedStyle(document.querySelector('.vsidian-settings-main'))
      .getPropertyValue('--_vsidian-reveal').trim() === expected, value, { timeout: 2000 })
    await page.mouse.move(100, 100)
    await waitReveal('0%')
    const hiddenEdge = await edge()
    await page.mouse.move(700, 300)
    await waitReveal('100%')
    assert.ok(!(await edge()).equals(hiddenEdge), '进入主区时在右边距内实际绘制滑块')
    await page.mouse.move(100, 100)
    await waitReveal('0%')
    assert.ok((await edge()).equals(hiddenEdge), '移入设置侧栏时主区滑块消失')
    await hostScroll.evaluate(el => el.remove())
    // 还原探针段抬高的视口（后续断言沿用套件开头的 720px 基线）
    await page.setViewportSize({ width: 1100, height: 720 })
    // #155 分组容器色差（绘制层）：容器底色 = 前景 4% 叠加正文背景，
    // 且与正文底色确有色差（色值序列化随内核以页面内同公式探针比对）。
    // 当前「编辑器」页首个容器为「编辑」组。
    const groupPaint = await page.evaluate(() => {
      const group = document.querySelector('.vsidian-settings-group')
      const probe = document.createElement('div')
      probe.style.background = 'color-mix(in srgb, var(--vscode-editor-foreground) 4%, var(--vscode-editor-background))'
      document.body.append(probe)
      const expected = getComputedStyle(probe).backgroundColor
      probe.remove()
      const cs = getComputedStyle(group)
      return { bg: cs.backgroundColor, expected, radius: cs.borderRadius,
        borderWidth: cs.borderWidth, bodyBg: getComputedStyle(document.body).backgroundColor }
    })
    assert.equal(groupPaint.bg, groupPaint.expected, '容器底色应为前景 4% 叠加正文背景')
    assert.notEqual(groupPaint.bg, groupPaint.bodyBg, '容器与正文应有可辨色差')
    assert.equal(groupPaint.radius, '10px')
    assert.equal(groupPaint.borderWidth, '1px')
    // #332 设置重组：引用视图组迁至「文件与链接」分页——组内用户可见
    // 文案与顺序（总开关 → 直接悬停显示 → 大纲悬停（#577）→ 跳转目标
    // 提示，外链预览与嵌入限制移入详情），总开关与跳转目标提示各自
    // 走真实保存链路；两枚组标题生图资产（pointerLink/dbLink）在真实组
    // 标题上做主题与绘制核验（typewriter/wordSegment 同款口径）
    await page.getByRole('button', { name: zhCn['settings.filesLinksSection'], exact: true }).click()
    const refviewGroup = page.locator('.vsidian-settings-group').filter({
      has: page.locator('.vsidian-settings-group-title', { hasText: zhCn['settings.groupRefview'] }) })
    await refviewGroup.waitFor()
    const refviewTitles = await refviewGroup.locator('.vsidian-settings-item-title').allInnerTexts()
    assert.deepEqual(refviewTitles.map((t) => t.trim()), [
      zhCn['setting.hoverEnabled.title'],
      zhCn['setting.hoverLiveDirect.title'],
      // #577 大纲面板 Ctrl 悬停预览（触发方式调节项与 liveDirect 相邻）
      zhCn['setting.hoverOutlinePreview.title'],
      zhCn['setting.hoverTargetTip.title'],
    ], '预览与嵌入一级只保留四个常用开关')
    assert.equal(await refviewGroup.getByRole('checkbox', { name: zhCn['setting.hoverLiveDirect.title'], exact: true })
      .isVisible(), true, '改名后的「实时预览中直接悬停显示」条目在组内呈现')
    const hoverEnabledBox = refviewGroup.getByRole('checkbox', { name: zhCn['setting.hoverEnabled.title'], exact: true })
    assert.equal(await hoverEnabledBox.isChecked(), true, '总开关默认开启（升级零迁移）')
    await hoverEnabledBox.click()
    await page.getByRole('status').filter({ hasText: zhCn['settings.saveDone'] }).waitFor()
    assert.equal(await page.evaluate(() => window.savedSettings['hover.enabled']), false,
      '总开关经消息桥持久化（settings.set → 宿主侧合并）')
    assert.equal(await hoverEnabledBox.isChecked(), false, '保存回推后就地回显关闭值')
    await hoverEnabledBox.click()
    await page.getByRole('status').filter({ hasText: zhCn['settings.saveDone'] }).waitFor()
    assert.equal(await hoverEnabledBox.isChecked(), true, '再次切回开')
    // #299 审查修复：跳转目标提示（hover.targetTip）同走真实保存链路专项
    // 断言（与总开关用例各自独立）：click → saveDone → 持久化值落
    // savedSettings → 保存回推后就地回显，再切回开值随链路更新
    const targetTipBox = refviewGroup.getByRole('checkbox', { name: zhCn['setting.hoverTargetTip.title'], exact: true })
    assert.equal(await targetTipBox.isChecked(), true, '跳转目标提示默认开启（缺省视为开）')
    await targetTipBox.click()
    await page.getByRole('status').filter({ hasText: zhCn['settings.saveDone'] }).waitFor()
    assert.equal(await page.evaluate(() => window.savedSettings['hover.targetTip']), false,
      '跳转目标提示经消息桥持久化（settings.set → 宿主侧合并）')
    assert.equal(await targetTipBox.isChecked(), false, '保存回推后就地回显关闭值')
    await targetTipBox.click()
    await page.getByRole('status').filter({ hasText: zhCn['settings.saveDone'] }).waitFor()
    assert.equal(await targetTipBox.isChecked(), true, '再次切回开')
    assert.equal(await page.evaluate(() => window.savedSettings['hover.targetTip']), true,
      '切回开的持久化值随保存链路更新')
    const refDetailLink = page.locator('[data-settings-detail="hover.advanced"]')
    const detailContent = page.locator('.vsidian-settings-detail')
    const detailBack = page.locator('.vsidian-settings-breadcrumb button')
    await refDetailLink.click()
    assert.equal(await detailBack.textContent(), zhCn['settings.filesLinksSection'])
    assert.deepEqual(await detailContent.locator('.vsidian-settings-item-title').allInnerTexts(), [
      zhCn['setting.hoverExternalEnabled.title'], zhCn['setting.hoverExternalShape.title'],
      zhCn['setting.hoverExternalCover.title'], zhCn['setting.embedMaxDepth.title'], zhCn['setting.embedMaxHeight.title'],
    ])
    const externalBox = detailContent.getByRole('checkbox', { name: zhCn['setting.hoverExternalEnabled.title'], exact: true })
    const coverBox = detailContent.getByRole('checkbox', { name: zhCn['setting.hoverExternalCover.title'], exact: true })
    const rightEdges = await detailContent.locator('.vsidian-settings-item-label > :last-child').evaluateAll(
      controls => controls.map(el => el.getBoundingClientRect().right))
    assert.ok(Math.max(...rightEdges) - Math.min(...rightEdges) <= 4, '长说明不应把宽窗右侧控件挤到下一行')
    assert.equal(await coverBox.isDisabled(), true, '外链预览关闭时封面开关不可用')
    assert.equal(await coverBox.isChecked(), false, '封面默认关闭')
    await externalBox.check()
    await coverBox.check()
    await page.getByRole('status').filter({ hasText: zhCn['settings.saveDone'] }).waitFor()
    assert.equal(await page.evaluate(() => window.savedSettings['hover.externalCover']), true, '封面开关写入设置')
    await detailContent.locator('[data-setting-key="embed.maxDepth"]').fill('4')
    await page.waitForFunction(() => window.savedSettings['embed.maxDepth'] === 4)
    await page.screenshot({ path: path.join(artifacts, `preview-detail-${theme}.jpg`), quality: 78 })
    await detailBack.click()
    assert.ok(await refDetailLink.evaluate(el => document.activeElement === el))
    assert.match(await refDetailLink.innerText(), /4 层/)
    await page.getByRole('button', { name: zhCn['settings.generalSection'], exact: true }).click()
    await page.getByRole('button', { name: zhCn['settings.filesLinksSection'], exact: true }).click()
    await refDetailLink.click()
    assert.equal(await coverBox.isChecked(), true, '重新打开文件与链接分页时回显封面开关')
    const shapeDescText = await settingDescText(detailContent, 'hover.externalShape')
    assert.equal(shapeDescText, zhCn['setting.hoverExternalShape.description'], '设置页中文应展示完整外链预览路径说明')
    assert.ok(shapeDescText.includes('远程主机') && shapeDescText.includes('本机') && shapeDescText.includes('第三方服务'),
      '设置页中文外链说明应区分远程获取摘要与本机加载原网页/第三方范围')
    await detailBack.click()
    const pointerGlyph = page.locator(".vsidian-settings-group-title .vsidian-settings-generated-icon[data-icon='pointerLink']")
    assert.equal(await pointerGlyph.count(), 1, '引用视图组标题应挂 pointerLink 生图资产')
    assert.match(await pointerGlyph.evaluate(el => getComputedStyle(el).backgroundImage), /data:image\/svg\+xml/u)
    const pointerInk = await countInk(await pointerGlyph.screenshot())
    assert.ok(pointerInk > 5, `指针图标在${theme}主题下应真实绘制（命中${pointerInk}像素）`)
    const dbGlyph = page.locator(".vsidian-settings-section-content .vsidian-settings-group-title .vsidian-settings-generated-icon[data-icon='dbLink']")
    assert.equal(await dbGlyph.count(), 1, '索引维护组标题应挂 dbLink 生图资产')
    const dbInk = await countInk(await dbGlyph.screenshot())
    assert.ok(dbInk > 5, `数据库图标在${theme}主题下应真实绘制（命中${dbInk}像素）`)
    // #556 T5 内部链接类型（分页首组「内部链接」）：三档枚举走真实保存
    // 链路（select → settings.set → 宿主合并 → 回推回显）；组标题链环为
    // 内联字形——绘制层核验（currentColor 解析 + 16px 槽位 + 文字 44px 起点）
    const linkGroup = page.locator('.vsidian-settings-group').filter({
      has: page.locator('.vsidian-settings-group-title', { hasText: zhCn['settings.groupLink'] }) })
    await linkGroup.waitFor()
    const linkSelect = linkGroup.getByRole('combobox', { name: zhCn['setting.linkInsertPathType.title'], exact: true })
    assert.equal(await linkSelect.isVisible(), true, '内部链接类型应渲染枚举下拉')
    assert.equal(await linkSelect.inputValue(), 'relative', '默认第二档（相对路径）')
    const linkOptionTexts = await linkGroup.locator('select[data-setting-key="link.insertPathType"] option').allInnerTexts()
    assert.deepEqual(linkOptionTexts.map((t) => t.trim()), [
      zhCn['setting.linkInsertPathTypeShortest'],
      zhCn['setting.linkInsertPathTypeRelative'],
      zhCn['setting.linkInsertPathTypeAbsolute'],
    ], '三档选项文案与 zh 字典同源（用户给定文案）')
    await linkSelect.selectOption('absolute')
    await page.getByRole('status').filter({ hasText: zhCn['settings.saveDone'] }).waitFor()
    assert.equal(await page.evaluate(() => window.savedSettings['link.insertPathType']), 'absolute',
      '内部链接类型经消息桥持久化（settings.set → 宿主侧合并）')
    assert.equal(await linkSelect.inputValue(), 'absolute', '保存回推后就地回显')
    await linkSelect.selectOption('relative')
    await page.getByRole('status').filter({ hasText: zhCn['settings.saveDone'] }).waitFor()
    assert.equal(await page.evaluate(() => window.savedSettings['link.insertPathType']), 'relative',
      '切回默认档，持久化值随保存链路更新')
    // 链接前置图标两开关：首组 link.* 呈现；关闭总开关灰化站点图标开关并保留值
    const linkIconsBox = linkGroup.getByRole('checkbox', { name: zhCn['setting.linkIcons.title'], exact: true })
    const linkWebIconsBox = linkGroup.getByRole('checkbox', { name: zhCn['setting.linkWebIcons.title'], exact: true })
    assert.equal(await linkIconsBox.isVisible(), true, '「显示链接图标」应渲染标准开关行')
    assert.equal(await linkWebIconsBox.isVisible(), true, '「获取网络链接站点图标」应渲染标准开关行')
    assert.equal(await linkIconsBox.isChecked(), true, '默认显示链接图标')
    assert.equal(await linkWebIconsBox.isChecked(), true, '默认获取网络链接站点图标')
    assert.equal(await settingDescText(page, 'link.icons'), zhCn['setting.linkIcons.description'])
    assert.equal(await settingDescText(page, 'link.webIcons'), zhCn['setting.linkWebIcons.description'])
    await linkIconsBox.uncheck()
    await page.getByRole('status').filter({ hasText: zhCn['settings.saveDone'] }).waitFor()
    assert.equal(await page.evaluate(() => window.savedSettings['link.icons']), false, '总开关经消息桥持久化')
    assert.equal(await linkWebIconsBox.isDisabled(), true, '总开关关闭后站点图标开关灰化')
    const linkWebItem = linkWebIconsBox.locator('xpath=ancestor::label')
    assert.equal(await linkWebItem.evaluate((el) => getComputedStyle(el).opacity), '0.55', '依赖项灰化绘制层')
    assert.equal(await linkWebIconsBox.isChecked(), true, '灰化不清除已保存值')
    await linkIconsBox.check()
    await page.getByRole('status').filter({ hasText: zhCn['settings.saveDone'] }).waitFor()
    assert.equal(await linkWebIconsBox.isEnabled(), true, '总开关恢复后就地解灰')
    assert.equal(await linkWebItem.evaluate((el) => getComputedStyle(el).opacity), '1')
    await linkWebIconsBox.uncheck()
    await page.getByRole('status').filter({ hasText: zhCn['settings.saveDone'] }).waitFor()
    assert.equal(await page.evaluate(() => window.savedSettings['link.webIcons']), false, '站点图标开关独立持久化')
    await linkWebIconsBox.check()
    await page.getByRole('status').filter({ hasText: zhCn['settings.saveDone'] }).waitFor()
    assert.equal(await page.evaluate(() => window.savedSettings['link.webIcons']), true)
    assert.equal(await page.getByRole('heading', { level: 3, name: zhCn['settings.groupPdfExport'], exact: true }).count(), 0)
    const exportPaths = []
    for (const key of ['settings.groupLink', 'settings.groupMarkdownExport', 'settings.groupPdfExport']) {
      if (key === 'settings.groupMarkdownExport') {
        const exportNav = page.getByRole('button', { name: zhCn['settings.exportSection'], exact: true })
        await exportNav.click()
        const navGlyph = exportNav.locator('svg')
        exportPaths.push(await navGlyph.locator('path').getAttribute('d'))
        const navInk = await countInk(await navGlyph.screenshot())
        assert.ok(navInk > 5, `导出侧栏图标在${theme}主题下应真实绘制（命中${navInk}像素）`)
        assert.deepEqual(await page.getByRole('heading', { level: 3 }).allInnerTexts(),
          [zhCn['settings.groupMarkdownExport'], zhCn['settings.groupPdfExport']])
        assert.equal(await page.locator('.vsidian-settings-section-content').count(), 0, '导出页不绘制空大卡片')
        await page.screenshot({ path: path.join(artifacts, `settings-${theme}-export.png`) })
      }
      const heading = page.getByRole('heading', { level: 3, name: zhCn[key], exact: true })
      const glyph = heading.locator('svg')
      assert.ok(await glyph.isVisible(), `${zhCn[key]}组在${theme}主题下应显示图标`)
      const glyphPaint = await glyph.evaluate((svg) => {
        const h3 = svg.parentElement
        const headingBox = h3.getBoundingClientRect()
        const iconBox = svg.getBoundingClientRect()
        const range = document.createRange()
        range.selectNodeContents([...h3.childNodes].find((node) => node.nodeType === Node.TEXT_NODE && node.textContent.trim()))
        const path = svg.querySelector('path')
        const { stroke, fill, strokeWidth, strokeLinecap, strokeLinejoin } = getComputedStyle(path)
        const { marginLeft, marginRight, borderBottomWidth } = getComputedStyle(h3)
        return { pathData: path.getAttribute('d'), viewBox: svg.getAttribute('viewBox'),
          stroke, fill, strokeWidth, strokeLinecap, strokeLinejoin, marginLeft, marginRight, borderBottomWidth,
          iconWidth: iconBox.width, iconHeight: iconBox.height,
          iconLeft: iconBox.left - headingBox.left,
          textLeft: range.getBoundingClientRect().left - headingBox.left }
      })
      const { pathData, ...style } = glyphPaint
      assert.deepEqual(style, {
        viewBox: '0 0 24 24', stroke: expectedFg, fill: 'none', strokeWidth: '1.7px', strokeLinecap: 'round', strokeLinejoin: 'round',
        marginLeft: '-20px', marginRight: '-20px', borderBottomWidth: '1px',
        iconWidth: 16, iconHeight: 16, iconLeft: 20, textLeft: 44,
      }, `${zhCn[key]}组图标应使用主题色和标准组标题布局`)
      if (key !== 'settings.groupLink') {
        exportPaths.push(pathData)
        // 16px 槽内第 10 行起是字母区；仅折角画出来不能算文件徽标绘制成功。
        const letterInk = await countInk(await glyph.screenshot(), 10)
        assert.ok(letterInk > 5, `${zhCn[key]}徽标字母在${theme}主题下应真实绘制（命中${letterInk}像素）`)
        const format = key === 'settings.groupPdfExport' ? 'pdf' : 'markdown'
        await heading.screenshot({ path: path.join(artifacts, `settings-${theme}-${format}-export.png`) })
      }
    }
    assert.equal(new Set(exportPaths).size, 3, '侧栏、MD 组头、PDF 组头应各用不同的 SVG 路径')
    const pdfLink = page.locator('[data-settings-detail="pdfExport.advanced"]')
    const pdfField = key => page.locator('[data-setting-key="pdfExport.' + key + '"]')
    assert.equal(await page.locator('[data-setting-key^="pdfExport."]').count(), 2)
    await pdfField('paper').selectOption('custom')
    await page.waitForFunction(() => window.savedSettings['pdfExport.paper'] === 'custom')
    assert.match(await pdfLink.innerText(), /210 × 297 mm/)
    await pdfLink.click()
    assert.equal(await detailBack.textContent(), zhCn['settings.exportSection'])
    assert.equal(await detailContent.locator('[data-setting-key^="pdfExport."]').count(), 11)
    await pdfField('customWidthMm').fill('240')
    await page.waitForFunction(() => window.savedSettings['pdfExport.customWidthMm'] === 240)
    await pdfField('headerEnabled').check()
    await page.waitForFunction(() => window.savedSettings['pdfExport.headerEnabled'])
    await page.screenshot({ path: path.join(artifacts, `pdf-detail-${theme}.jpg`), quality: 78 })
    await detailBack.click()
    assert.match(await pdfLink.innerText(), /240 × 297 mm/)
    assert.equal(await pdfField('paper').inputValue(), 'custom')
    await search.fill(zhCn['setting.pdfExportBrowserPath.title'])
    await page.locator('.vsidian-settings-result').getByText(zhCn['setting.pdfExportBrowserPath.title'], { exact: true }).click()
    assert.ok(await pdfField('browserPath').evaluate(el => el === document.activeElement && el.getBoundingClientRect().bottom <= innerHeight))
    assert.equal(await pdfField('headerEnabled').isChecked(), true)
    await page.setViewportSize({ width: 360, height: 740 })
    assert.ok(await detailContent.evaluate(el => el.scrollWidth <= el.clientWidth))
    await page.setViewportSize({ width: 1100, height: 720 })
    await detailBack.click()
    const drawings = page.getByRole('checkbox', { name: zhCn['setting.markdownExportConvertEmbeddedDrawings.title'], exact: true })
    const mermaid = page.getByRole('checkbox', { name: zhCn['setting.markdownExportRenderMermaid.title'], exact: true })
    const format = page.getByRole('combobox', { name: zhCn['setting.markdownExportDiagramFormat.title'], exact: true })
    const diagramTheme = page.getByRole('combobox', { name: zhCn['setting.markdownExportDiagramTheme.title'], exact: true })
    await format.selectOption('png')
    await page.waitForFunction(() => window.savedSettings['markdownExport.diagramFormat'] === 'png')
    await drawings.uncheck()
    for (const control of [format, diagramTheme]) {
      await control.locator('xpath=ancestor::div[contains(@class,"vsidian-settings-item-disabled")]').waitFor()
      assert.equal(await control.isDisabled(), true)
      assert.equal(await control.evaluate((el) => getComputedStyle(el.closest('label')).opacity), '0.55')
    }
    await mermaid.check()
    await format.locator('xpath=ancestor::div[contains(@class,"vsidian-settings-item-disabled")]').waitFor({ state: 'detached' })
    assert.equal(await diagramTheme.isEnabled(), true)
    assert.equal(await diagramTheme.evaluate((el) => getComputedStyle(el.closest('label')).opacity), '1')
    assert.equal(await format.inputValue(), 'png', '灰化时保留已保存的图形格式')
    await search.focus()
    // 等待此前页面交互（页签滚动、切页复位）的在途 scroll handler 落地，
    // 避免其延迟上报污染清零后的全长断言
    await page.waitForTimeout(50)
    // 先清空外发记录（此前切页/回显产生的 uiState 属恢复契约，与本断言无关）
    await page.evaluate(() => { window.sentMessages.length = 0 })
    await page.keyboard.press('Control+b')
    // 快捷键在搜索框不生效：拖动/按键期间不得产生任何外发（全长断言）
    assert.equal(await page.evaluate(() => window.sentMessages.length), 0)
    const focus = await search.evaluate(el => ({ style: getComputedStyle(el).outlineStyle, width: getComputedStyle(el).outlineWidth }))
    assert.equal(focus.style, 'solid')
    assert.equal(focus.width, '2px')
    // 外观：主选项卡在分组容器外，容器内只显示当前分类的次级选项卡。
    await page.getByRole('button', { name: zhCn['appearance.title'], exact: true }).click()
    const primaryTabs = page.locator('.vsidian-settings-primary-tab')
    const refTabs = page.locator('.vsidian-style-ref-tab')
    const visibleSecondary = page.locator('.vsidian-style-ref-tab:visible')
    assert.deepEqual(await primaryTabs.allTextContents(), [zhCn['appearance.tabThemes'], zhCn['appearance.typography'], zhCn['cssSnippets.title']])
    assert.deepEqual(await visibleSecondary.allTextContents(), [zhCn['appearance.tabEditor'], zhCn['appearance.tabDiagrams']])
    const primaryPaint = () => primaryTabs.evaluateAll(buttons => buttons.map(button => {
      const card = document.querySelector('.vsidian-settings-section-content:not([hidden])')
      const style = getComputedStyle(button)
      return {
        aboveCard: button.getBoundingClientRect().bottom < card.getBoundingClientRect().top,
        insideCard: card.contains(button),
        underline: style.borderBottomWidth, color: style.borderBottomColor,
        background: style.backgroundColor,
      }
    }))
    const activePrimary = { aboveCard: true, insideCard: false, underline: '2px', color: 'rgb(38, 135, 212)', background: 'rgba(0, 0, 0, 0)' }
    const inactivePrimary = { ...activePrimary, color: 'rgba(0, 0, 0, 0)' }
    assert.deepEqual(await primaryPaint(), [activePrimary, inactivePrimary, inactivePrimary])
    assert.equal(await page.locator('.vsidian-settings-section-content:visible .vsidian-style-ref-tab').count(), 2)
    assert.equal(await refTabs.nth(0).getAttribute('aria-selected'), 'true')
    // 默认首签「编辑器主题」绘制层与交互：组头 palette 图标、主题字样、切换持久化回显
    const editorDefaultRadio = page.locator('.vsidian-appearance-editor-theme input[value=default]')
    const editorRefractionRadio = page.locator('.vsidian-appearance-editor-theme input[value=refraction]')
    assert.equal(await editorDefaultRadio.isVisible(), true)
    assert.equal(await editorRefractionRadio.isVisible(), true)
    assert.equal(await editorDefaultRadio.isChecked(), true)
    const editorThemePaint = await editorDefaultRadio.evaluate(el => {
      const h3 = el.closest('[role="tabpanel"]').querySelector('h3')
      const headingBox = h3.getBoundingClientRect()
      const icon = h3.querySelector('svg')
      const iconBox = icon.getBoundingClientRect()
      const range = document.createRange()
      range.selectNodeContents([...h3.childNodes].find(node => node.nodeType === Node.TEXT_NODE && node.textContent.trim()))
      const headingStyle = getComputedStyle(h3)
      return { width: el.getBoundingClientRect().width, height: el.getBoundingClientRect().height, fg: getComputedStyle(el).color,
        bg: getComputedStyle(el).backgroundColor, heading: h3.textContent,
        headingBorder: headingStyle.borderBottomWidth,
        marginLeft: headingStyle.marginLeft, marginRight: headingStyle.marginRight,
        iconWidth: iconBox.width, iconHeight: iconBox.height,
        iconLeft: iconBox.left - headingBox.left,
        textLeft: range.getBoundingClientRect().left - headingBox.left,
        iconStroke: getComputedStyle(icon).stroke, iconFill: getComputedStyle(icon).fill }
    })
    assert.equal(editorThemePaint.width, 16)
    assert.equal(editorThemePaint.height, 16)
    assert.notEqual(editorThemePaint.fg, editorThemePaint.bg)
    assert.equal(editorThemePaint.heading, zhCn['appearance.editorTheme'])
    assert.equal(editorThemePaint.headingBorder, '1px')
    assert.equal(editorThemePaint.marginLeft, '-20px')
    assert.equal(editorThemePaint.marginRight, '-20px')
    assert.equal(editorThemePaint.iconWidth, 16)
    assert.equal(editorThemePaint.iconHeight, 16)
    assert.equal(Math.round(editorThemePaint.iconLeft), 20)
    assert.equal(Math.round(editorThemePaint.textLeft), 44)
    assert.equal(editorThemePaint.iconStroke, expectedFg)
    assert.equal(editorThemePaint.iconFill, 'none')
    await editorRefractionRadio.check()
    await page.waitForFunction(() => window.savedSettings['appearance.editorTheme'] === 'refraction', null, { timeout: 8000 })
    assert.equal(await editorRefractionRadio.isChecked(), true)
    // 设置页自身同步应用内置折光主题（绘制层：暖纸 / 暗金底色与侧栏色即时切换）
    const settingsRefractionPaint = await page.evaluate(() => ({
      attr: document.body.getAttribute('data-vsidian-editor-theme'),
      bodyBg: getComputedStyle(document.body).backgroundColor,
      sidebarBg: getComputedStyle(document.querySelector('.vsidian-settings-sidebar')).backgroundColor,
    }))
    assert.equal(settingsRefractionPaint.attr, 'refraction')
    assert.equal(settingsRefractionPaint.bodyBg, theme === 'light' ? 'rgb(253, 251, 247)' : 'rgb(30, 28, 26)')
    assert.equal(settingsRefractionPaint.sidebarBg, theme === 'light' ? 'rgb(248, 242, 234)' : 'rgb(24, 22, 20)')
    await page.screenshot({ path: path.join(artifacts, `editor-theme-${theme}.png`) })
    await page.locator('.vsidian-editor-theme-group').screenshot({ path: path.join(artifacts, `theme-grid-${theme}.jpg`), quality: 88 })
    // 在折光下查看各款真实字样；切换后不得继承当前主题的墨色、纸色或字形。
    const tiles = page.locator('.vsidian-editor-theme-option')
    assert.equal(await tiles.count(), 12)
    const rects = await tiles.evaluateAll(els => els.map(el => {
      const tile = el.querySelector('[data-theme-sample]').getBoundingClientRect()
      const label = el.querySelector('.vsidian-editor-theme-option-name').getBoundingClientRect()
      return { x: tile.left, y: tile.top, width: tile.width, height: tile.height, label: label.top }
    }))
    assert.ok(rects.every(r => r.width > r.height && r.label > r.y + r.height))
    assert.equal(rects[0].y, rects[1].y)
    const samples = page.locator('[data-theme-sample]:not([data-theme-sample="default"],[data-theme-sample="refraction"])')
    const readSamples = () => samples.evaluateAll(els => els.map(el => {
      const style = getComputedStyle(el)
      return {
        id: el.dataset.themeSample, paper: style.backgroundColor, ink: style.color,
        font: style.fontFamily, size: style.fontSize, weight: style.fontWeight,
        visible: el.clientWidth > 0 && el.clientHeight > 0 && el.scrollWidth <= el.clientWidth,
      }
    }))
    const preview = await readSamples()
    assert.equal(preview.length, 10)
    assert.equal(new Set(preview.map(item => item.paper)).size, 10)
    assert.deepEqual(preview.map(item => item.size), ['18px', '16px', '15px', '17px', '16px', '18px', '16px', '17px', '15px', '19px'])
    for (const item of preview) {
      assert.ok(item.visible, item.id)
      assert.notEqual(item.ink, item.paper)
      assert.notEqual(item.paper, 'rgba(0, 0, 0, 0)')
    }
    const board = page.locator('[data-theme-sample="blueprint"]')
    const hover = page.locator('.vsidian-editor-theme-preview')
    await board.hover()
    await hover.locator('.vsidian-reading-heading-1 h1').waitFor({ timeout: 5000 }).catch(async err => {
      console.error(await page.evaluate(() => ({
        assets: document.getElementById('app')?.dataset,
        current: document.querySelector('[data-theme-sample]:hover')?.outerHTML,
        popup: document.querySelector('.vsidian-editor-theme-preview')?.outerHTML,
        shadow: document.querySelector('.vsidian-editor-theme-preview')?.shadowRoot?.innerHTML.slice(0, 450),
      })), errors)
      throw err
    })
    assert.equal(await hover.locator('.vsidian-view-reading').evaluate(el => getComputedStyle(el).fontSize), '15px')
    assert.equal(await hover.locator('body').evaluate(el => getComputedStyle(el).backgroundColor), preview[2].paper)
    await page.screenshot({ path: path.join(artifacts, `theme-preview-${theme}.jpg`), quality: 78 })
    // 不需滚动的示例不能吃掉相邻灯牌的悬停与点击。
    const adjacent = page.locator('[data-theme-sample="herbarium"]')
    await adjacent.hover({ timeout: 2000 })
    await page.locator('.vsidian-editor-theme-preview[aria-label="' + zhCn['setting.editorTheme.herbarium'] + '"] h1').waitFor({ timeout: 4000 })
    assert.equal(await hover.locator('.vsidian-view-reading').evaluate(el => getComputedStyle(el).fontSize), '17px')
    assert.equal(await page.evaluate(() => window.savedSettings['appearance.editorTheme']), 'refraction')
    assert.equal(await editorRefractionRadio.isChecked(), true)
    await page.keyboard.press('Escape')
    await hover.waitFor({ state: 'detached' })
    await page.evaluate(messages => window.dispatchEvent(new MessageEvent('message', {
      source: window, data: { kind: 'locale.changed', lang: 'en', messages },
    })), en)
    await page.locator('[data-theme-sample="ricepaper"]').hover()
    await hover.locator('h1').waitFor({ timeout: 5000 })
    assert.equal(await hover.locator('h1').textContent(), 'Sea Breeze  /  Field Notes')
    assert.equal(await page.evaluate(() => document.documentElement.lang), 'en')
    await page.evaluate(messages => window.dispatchEvent(new MessageEvent('message', {
      source: window, data: { kind: 'locale.changed', lang: 'zh-cn', messages },
    })), zhCn)
    await hover.waitFor({ state: 'detached' })
    await page.evaluate(() => window.dispatchEvent(new MessageEvent('message', { source: window, data: {
      kind: 'addons.editorThemes', themes: [{
        kind: 'editor', themeRef: 'demo.pack/ink', addonId: 'demo.pack', themeId: 'ink', label: 'Ink',
        badge: { path: 'M20 4H140V44H20Z' }, preview: '# Only Ink\n\n**Ink** notes\n\n<script>alert(1)</script>',
        style: { preset: 'herbarium', typography: { sizeOffset: 6 }, light: { paper: '#eefafa' }, dark: { paper: '#122122' } },
      }],
    } })))
    const custom = page.locator('[data-theme-sample="demo.pack/ink"]')
    await custom.locator('svg path').waitFor()
    await custom.hover()
    await hover.getByText('Only Ink', { exact: true }).waitFor({ timeout: 4000 }).catch(async error => {
      console.error(await page.evaluate(() => ({
        current: document.querySelector('[data-theme-sample]:hover')?.outerHTML,
        popup: document.querySelector('.vsidian-editor-theme-preview')?.shadowRoot?.innerHTML.slice(0, 1100),
      })), errors)
      throw error
    })
    assert.equal(await hover.locator('strong').textContent(), 'Ink')
    assert.equal(await hover.locator('script, iframe').count(), 0)
    assert.equal(await hover.locator('.vsidian-view-reading').evaluate(el => getComputedStyle(el).fontSize), '20px')
    await custom.click()
    await page.waitForFunction(() => window.savedSettings['appearance.editorTheme'] === 'demo.pack/ink')
    assert.equal(await page.evaluate(() => getComputedStyle(document.body).backgroundColor), theme === 'light' ? 'rgb(238, 250, 250)' : 'rgb(18, 33, 34)')
    await page.evaluate(() => window.dispatchEvent(new MessageEvent('message', { source: window, data: { kind: 'addons.editorThemes', themes: [] } })))
    await hover.waitFor({ state: 'detached' })
    await page.locator('[data-theme-sample="transit"]').click()
    await page.waitForFunction(() => window.savedSettings['appearance.editorTheme'] === 'transit')
    const transit = page.locator('.vsidian-editor-theme-option input[value=transit]')
    assert.equal(await transit.isChecked(), true)
    assert.deepEqual(await readSamples(), preview)
    await transit.focus()
    await page.keyboard.press('ArrowDown')
    await page.waitForFunction(() => window.savedSettings['appearance.editorTheme'] === 'letterpress')
    await hover.locator('.vsidian-reading-heading-1').waitFor({ timeout: 5000 })
    assert.equal(await hover.locator('.vsidian-view-reading').evaluate(el => getComputedStyle(el).fontSize), '19px')
    await page.keyboard.press('Escape')
    assert.equal(await page.evaluate(() => getComputedStyle(document.body).backgroundColor), preview.at(-1).paper)
    await page.setViewportSize({ width: 360, height: 720 })
    assert.ok((await readSamples()).every(item => item.visible))
    await page.setViewportSize({ width: 1100, height: 720 })
    await editorDefaultRadio.check()
    await page.waitForFunction(() => window.savedSettings['appearance.editorTheme'] === 'default', null, { timeout: 8000 })
    const settingsRestoredPaint = await page.evaluate(() => ({
      attr: document.body.getAttribute('data-vsidian-editor-theme'),
      bodyBg: getComputedStyle(document.body).backgroundColor,
    }))
    assert.equal(settingsRestoredPaint.attr, null)
    assert.equal(settingsRestoredPaint.bodyBg, theme === 'light' ? 'rgb(255, 255, 255)' : 'rgb(30, 30, 30)')
    await refTabs.nth(1).click()
    // #535 T08：图表主题页签内置单选只剩 default（旧预设已随内核退役）
    const defaultRadio = page.locator('.vsidian-appearance-presets input[value=default]')
    const retiredRadio = page.locator('.vsidian-appearance-presets input[value=retired-preset]')
    assert.equal(await defaultRadio.isVisible(), true)
    assert.equal(await retiredRadio.count(), 0, '退役预设不应出现内置单选项')
    assert.equal(await defaultRadio.isChecked(), true)
    const presetPaint = await defaultRadio.evaluate(el => {
      const h3 = el.closest('[role="tabpanel"]').querySelector('h3')
      const headingBox = h3.getBoundingClientRect()
      const icon = h3.querySelector('svg')
      const iconBox = icon.getBoundingClientRect()
      const range = document.createRange()
      range.selectNodeContents([...h3.childNodes].find(node => node.nodeType === Node.TEXT_NODE && node.textContent.trim()))
      const headingStyle = getComputedStyle(h3)
      return { width: el.getBoundingClientRect().width, height: el.getBoundingClientRect().height, fg: getComputedStyle(el).color,
        bg: getComputedStyle(el).backgroundColor, heading: h3.textContent,
        headingBorder: headingStyle.borderBottomWidth,
        marginLeft: headingStyle.marginLeft, marginRight: headingStyle.marginRight,
        iconWidth: iconBox.width, iconHeight: iconBox.height,
        iconLeft: iconBox.left - headingBox.left,
        textLeft: range.getBoundingClientRect().left - headingBox.left,
        iconStroke: getComputedStyle(icon).stroke, iconFill: getComputedStyle(icon).fill }
    })
    assert.equal(presetPaint.width, 16)
    assert.equal(presetPaint.height, 16)
    assert.notEqual(presetPaint.fg, presetPaint.bg)
    assert.equal(presetPaint.heading, zhCn['appearance.themes'])
    assert.equal(presetPaint.headingBorder, '1px')
    assert.equal(presetPaint.marginLeft, '-20px')
    assert.equal(presetPaint.marginRight, '-20px')
    assert.equal(presetPaint.iconWidth, 16)
    assert.equal(presetPaint.iconHeight, 16)
    assert.equal(Math.round(presetPaint.iconLeft), 20)
    assert.equal(Math.round(presetPaint.textLeft), 44)
    assert.equal(presetPaint.iconStroke, expectedFg)
    assert.equal(presetPaint.iconFill, 'none')
    await page.screenshot({ path: path.join(artifacts, `presets-${theme}.png`) })
    await page.getByRole('button', { name: zhCn['settings.editorCategory'], exact: true }).click()
    assert.equal(await page.locator('[data-setting-key="appearance.mermaidTheme"]').count(), 0)
    await page.getByRole('button', { name: zhCn['appearance.title'], exact: true }).click()
    assert.equal(await defaultRadio.isChecked(), true, '重开外观页应回显已保存的 default')
    await search.fill(zhCn['setting.editorTheme.title'])
    const editorThemeResult = page.locator('.vsidian-settings-result').filter({ has: page.locator('strong', { hasText: zhCn['setting.editorTheme.title'] }) })
    assert.equal(await editorThemeResult.count(), 1)
    assert.match(await editorThemeResult.innerText(), new RegExp(escapeRegExp(zhCn['appearance.title'])))
    await search.fill(zhCn['setting.editorTheme.letterpress'])
    assert.equal(await editorThemeResult.count(), 1)
    await editorThemeResult.click()
    assert.equal(await refTabs.nth(0).getAttribute('aria-selected'), 'true')
    assert.equal(await editorDefaultRadio.isVisible(), true, '搜索定位应进入编辑器主题页签')
    await search.fill(zhCn['setting.theme.title'])
    const presetResult = page.locator('.vsidian-settings-result').filter({ hasText: zhCn['setting.theme.title'] })
    assert.equal(await presetResult.count(), 1)
    assert.match(await presetResult.innerText(), new RegExp(escapeRegExp(zhCn['appearance.title'])))
    await presetResult.click()
    assert.equal(await refTabs.nth(1).getAttribute('aria-selected'), 'true')
    assert.equal(await defaultRadio.isVisible(), true, '搜索定位应进入图表主题页签')
    // 标准设置回显与自定义预览共用当前值：拖动中只预览，释放保存。
    await primaryTabs.first().press('ArrowRight')
    assert.deepEqual(await primaryPaint(), [inactivePrimary, activePrimary, inactivePrimary])
    assert.equal(await visibleSecondary.count(), 0)
    const typePanel = page.locator('.vsidian-appearance-typography')
    const field = name => typePanel.locator(`[data-setting-key="appearance.${name}"]`)
    const sample = typePanel.locator('.vsidian-type-sample')
    assert.equal(await typePanel.locator('h3 select').count(), 3)
    assert.equal(await field('font.size').getAttribute('aria-valuetext'), zhCn['typography.auto'])
    await field('font.family').fill('Georgia, serif')
    await field('font.family').press('Tab')
    await page.waitForFunction(() => window.savedSettings['appearance.font.family'] === 'Georgia, serif')
    const fontsRequested = () => page.evaluate(() => window.sentMessages.filter(m => m.kind === 'settings.fonts.get').length)
    assert.equal(await fontsRequested(), 0)
    const fontButton = key => field(key).locator('..').getByRole('button')
    const chooseFont = fontButton('font.family')
    assert.equal(await typePanel.locator('.vsidian-type-font input[type=text]').count(), 3)
    const fontSearch = typePanel.getByRole('combobox', { name: zhCn['typography.searchFonts'] })
    const options = typePanel.getByRole('listbox').getByRole('option')
    const typeface = () => sample.evaluate(el => getComputedStyle(el).fontFamily)
    assert.equal(await chooseFont.isVisible(), true, '手动输入旁有字体下拉入口')
    await page.evaluate(() => { window.fontFixture = [] })
    await chooseFont.click()
    await typePanel.getByText(zhCn['typography.fontsUnavailable'], { exact: true }).waitFor()
    await fontSearch.press('Escape')
    assert.equal(await field('font.family').inputValue(), 'Georgia, serif')
    await page.evaluate(() => {
      window.fontFixture = [['Arial'], ['Georgia'], ['Microsoft YaHei', '微软雅黑'], ['Calibri'],
        ['Courier New'], ['Consolas'], ['Cambria'], ['Cascadia Mono'], ['Times New Roman']]
    })
    await chooseFont.click()
    await fontSearch.fill('微软雅黑')
    await typePanel.getByRole('listbox').getByRole('option', { name: /Microsoft YaHei/ }).waitFor()
    assert.equal(await options.count(), 1)
    await fontSearch.fill('yaHEI')
    assert.equal(await options.count(), 1)
    await fontSearch.fill('')
    await typePanel.getByRole('option', { name: 'Consolas' }).hover()
    assert.equal(await typeface(), 'Consolas, serif')
    assert.equal(await field('font.family').inputValue(), 'Georgia, serif')
    await fontSearch.fill('unavailable family')
    assert.equal(await options.count(), 0)
    await fontSearch.fill('C')
    await fontSearch.press('ArrowDown')
    const selectedFont = await typePanel.locator('[role=option][aria-selected=true]').evaluate(el => {
      const preview = el.querySelector('.vsidian-font-preview')
      return { name: preview.dataset.family, width: preview.getBoundingClientRect().width,
        family: getComputedStyle(preview).fontFamily, bg: getComputedStyle(el).backgroundColor }
    })
    assert.ok(selectedFont.width > 0 && selectedFont.family.includes(selectedFont.name))
    assert.notEqual(selectedFont.bg, 'rgba(0, 0, 0, 0)')
    assert.ok((await typeface()).includes(selectedFont.name))
    await page.screenshot({ path: path.join(artifacts, `font-picker-${theme}.jpg`), quality: 82 })
    await fontSearch.press('Escape')
    assert.ok(await chooseFont.evaluate(el => el === document.activeElement))
    assert.equal(await typeface(), 'Georgia, serif')
    assert.equal(await page.evaluate(() => window.savedSettings['appearance.font.family']), 'Georgia, serif')
    await field('font.family').press('ArrowDown')
    await fontSearch.fill('arial')
    await fontSearch.press('Escape')
    assert.ok(await field('font.family').evaluate(el => el === document.activeElement))
    assert.equal(await field('font.family').inputValue(), 'Georgia, serif')
    await page.keyboard.press('ArrowDown')
    await fontSearch.fill('arial')
    await fontSearch.press('Enter')
    assert.equal(await field('font.family').inputValue(), 'Arial, serif', errors.join('; '))
    await page.waitForFunction(() => window.savedSettings['appearance.font.family'] === 'Arial, serif')
    assert.equal(await typeface(), 'Arial, serif')
    await chooseFont.click()
    await fontSearch.fill('Georgia')
    await options.first().click()
    await page.waitForFunction(() => window.savedSettings['appearance.font.family'] === 'Georgia, serif')
    assert.equal(await fontsRequested(), 2, '空结果可重试，成功后在当前页面复用')
    const sampleFamily = selector => sample.locator(selector).evaluate(el => getComputedStyle(el).fontFamily)
    for (const [key, selector, manual, chosen, fallback] of [
      ['font.headingFamily', 'strong', 'Cambria', 'Arial', 'serif'],
      ['font.codeFamily', 'code', 'Courier', 'Consolas', 'monospace'],
    ]) {
      const manualText = manual + ', ' + fallback
      await field(key).fill(manualText)
      assert.equal(await sampleFamily(selector), manualText)
      await field(key).press('Enter')
      await page.waitForFunction(([k, v]) => window.savedSettings['appearance.' + k] === v, [key, manualText])
      await fontButton(key).click()
      await fontSearch.fill(chosen.toLowerCase())
      assert.equal(await sampleFamily(selector), chosen + ', ' + fallback)
      assert.equal(await typeface(), 'Georgia, serif')
      await fontSearch.press('Escape')
      assert.equal(await sampleFamily(selector), manualText)
      await field(key).press('ArrowDown')
      await fontSearch.fill(chosen)
      await fontSearch.press('Enter')
      await page.waitForFunction(([k, v]) => window.savedSettings['appearance.' + k] === v, [key, chosen + ', ' + fallback])
    }
    assert.equal(await fontsRequested(), 2, '三行复用一次成功的字体请求')
    assert.equal(await sampleFamily('strong'), 'Arial, serif')
    assert.equal(await sampleFamily('code'), 'Consolas, monospace')
    const drag = await field('font.size').evaluate(el => {
      el.value = '18'
      el.dispatchEvent(new Event('input', { bubbles: true }))
      const preview = () => getComputedStyle(document.querySelector('.vsidian-type-sample')).fontSize
      const before = preview()
      // 前一项的异步回显可能落在拖动中间，不能将滑条和样张冲回旧值。
      window.dispatchEvent(new MessageEvent('message', { source: window,
        data: { kind: 'settings.changed', values: window.savedSettings } }))
      return { before, after: preview(), value: el.value }
    })
    assert.deepEqual(drag, { before: '18px', after: '18px', value: '18' })
    assert.equal(await page.evaluate(() => window.savedSettings['appearance.font.size']), undefined)
    await field('font.size').dispatchEvent('change')
    await field('spacing.lineHeight').press('ArrowRight')
    await page.waitForFunction(() => window.savedSettings['appearance.spacing.lineHeight'] === 1.05)
    await field('spacing.lineHeight').fill('1.65')
    await field('spacing.letterSpacing').press('ArrowRight')
    await page.waitForFunction(() => window.savedSettings['appearance.spacing.letterSpacing'] === 0)
    await field('spacing.letterSpacing').press('ArrowRight')
    await field('spacing.priority').selectOption('fallback')
    await field('colors.primary').fill('#126789')
    await field('colors.primary').press('Tab')
    await page.waitForFunction(() => window.savedSettings['appearance.colors.primary'] === '#126789')
    const pickers = typePanel.locator('input[type=color]')
    assert.equal(await pickers.first().inputValue(), '#126789')
    await pickers.last().fill('#854392')
    await page.waitForFunction(() => window.savedSettings['appearance.colors.secondary'] === '#854392')
    assert.equal(await field('colors.secondary').inputValue(), '#854392')
    assert.equal(await sample.locator('strong').evaluate(el => getComputedStyle(el).color), 'rgb(18, 103, 137)')
    assert.equal(await sample.evaluate(el => getComputedStyle(el).letterSpacing), '0.1px')
    assert.equal(await page.evaluate(() => window.savedSettings['appearance.spacing.priority']), 'fallback')
    await page.setViewportSize({ width: 1100, height: 1200 })
    await typePanel.evaluate(el => el.closest('.vsidian-settings-main').scrollTop = 0)
    await page.screenshot({ path: path.join(artifacts, `typography-${theme}.jpg`), quality: 80 })
    await page.setViewportSize({ width: 390, height: 800 })
    // 输入框靠近主区底边时上翻菜单会挡住行标题；外点选主区之外的设置搜索框。
    await chooseFont.evaluate(el => el.scrollIntoView({ block: 'end' }))
    await chooseFont.click()
    await options.first().waitFor()
    const menuBounds = await typePanel.locator('.vsidian-searchable-menu').boundingBox()
    assert.ok(menuBounds.width > 0 && menuBounds.x >= 0 && menuBounds.x + menuBounds.width <= 390)
    await search.click()
    assert.ok(await search.evaluate(el => el === document.activeElement))
    assert.equal(await fontSearch.isVisible(), false)
    assert.equal(await field('font.family').inputValue(), 'Georgia, serif')
    assert.equal(await page.evaluate(() => window.savedSettings['appearance.font.family']), 'Georgia, serif')
    // 全幅组头负边距使用卡片的左右内边距；交互控件须在面板内，卡片整体不得溢出。
    const narrow = await typePanel.evaluate(el => {
      const card = el.closest('.vsidian-settings-section-content')
      const box = el.getBoundingClientRect()
      return {
        overflow: card.scrollWidth - card.clientWidth,
        clipped: [...el.querySelectorAll('input,select,button')].filter(control => {
          const rect = control.getBoundingClientRect()
          return rect.left < box.left || rect.right > box.right
        }).map(control => control.outerHTML),
      }
    })
    assert.deepEqual(narrow, { overflow: 0, clipped: [] })
    await page.setViewportSize({ width: 1100, height: 720 })
    await search.fill(zhCn['typography.secondary'])
    await page.locator('.vsidian-settings-result').getByText(zhCn['typography.secondary'], { exact: true }).first().click()
    assert.equal(await primaryTabs.nth(1).getAttribute('aria-selected'), 'true')
    assert.equal(await field('colors.secondary').inputValue(), '#854392')
    assert.equal(await field('font.headingFamily').inputValue(), 'Arial, serif')
    assert.equal(await field('font.codeFamily').inputValue(), 'Consolas, monospace')
    const scalesLink = page.locator('[data-settings-detail="appearance.scale"]')
    assert.equal(await scalesLink.count(), 1)
    assert.match(await scalesLink.innerText(), new RegExp(zhCn['typography.auto']))
    assert.equal(await page.locator('[data-setting-key^="appearance.scale."]').count(), 0)
    await scalesLink.scrollIntoViewIfNeeded()
    const parentScroll = await scalesLink.evaluate(el => el.closest('main').scrollTop)
    await scalesLink.click()
    const scalePage = page.locator('.vsidian-settings-detail')
    const slider = key => scalePage.locator('[data-setting-key="appearance.' + key + '"]')
    const precise = key => scalePage.locator('[data-number-for="appearance.' + key + '"]')
    const backToType = page.locator('.vsidian-settings-breadcrumb button').last()
    assert.equal(await slider('font.size').inputValue(), '18')
    assert.equal(await scalePage.locator('input[type=range]').count(), 13)
    const firstRowTop = await slider('scale.h1').evaluate(el => el.getBoundingClientRect().top)
    await precise('scale.h1').fill('1.75')
    const sampleSize = () => scalePage.locator('[data-scale-sample="h1"]').evaluate(el => getComputedStyle(el).fontSize)
    assert.equal(await sampleSize(), '31.5px')
    assert.equal(await slider('scale.h1').evaluate(el => el.getBoundingClientRect().top), firstRowTop,
      '样张字号变化不应把正在调整的控件推离指针')
    assert.equal(await page.evaluate(() => window.savedSettings['appearance.scale.h1']), undefined)
    await precise('scale.h1').press('Enter')
    await page.waitForFunction(() => window.savedSettings['appearance.scale.h1'] === 1.75)
    await slider('font.size').fill('16')
    await page.waitForFunction(() => window.savedSettings['appearance.font.size'] === 16)
    assert.equal(await sampleSize(), '28px')
    const draft = await precise('scale.h3').evaluate(el => {
      el.focus()
      el.value = '1.23'
      el.dispatchEvent(new Event('input', { bubbles: true }))
      window.dispatchEvent(new MessageEvent('message', { source: window,
        data: { kind: 'settings.changed', values: window.savedSettings, external: true } }))
      return el.value
    })
    assert.equal(draft, '1.23')
    await precise('scale.h3').press('Escape')
    assert.equal(await precise('scale.h3').inputValue(), '')
    assert.equal(await page.evaluate(() => window.savedSettings['appearance.scale.h3']), undefined)
    await slider('scale.h2').fill('1.34')
    await page.waitForFunction(() => window.savedSettings['appearance.scale.h2'] === 1.34)
    await page.screenshot({ path: path.join(artifacts, 'scales-' + theme + '.jpg'), quality: 78 })
    await backToType.click()
    assert.equal(await scalesLink.evaluate(el => document.activeElement === el), true)
    assert.equal(await scalesLink.evaluate(el => el.closest('main').scrollTop), parentScroll)
    assert.match(await scalesLink.innerText(), /2/)
    assert.equal(await field('font.size').inputValue(), '16')
    const scaleState = await page.evaluate(() => window.sentMessages.findLast(m => m.kind === 'settings.uiState' && m.state?.detail)?.state)
    assert.equal(scaleState.detail, 'appearance.scale')
    await page.evaluate(state => window.dispatchEvent(new MessageEvent('message', { source: window,
      data: { kind: 'settings.focusSection', section: 'appearance', state, scroll: 120 } })), scaleState)
    assert.equal(await scalePage.evaluate(el => el.closest('main').scrollTop), 120)
    await backToType.click()
    assert.equal(await scalesLink.evaluate(el => el.closest('main').scrollTop), parentScroll)
    await search.fill('H2')
    await page.locator('.vsidian-settings-result').getByText(zhCn['scale.h2'], { exact: true }).click()
    assert.ok(await slider('scale.h2').evaluate(el => document.activeElement === el))
    assert.ok(await slider('scale.h2').evaluate(el => el.getBoundingClientRect().top >=
      document.querySelector('.vsidian-scale-preview').getBoundingClientRect().bottom))
    await precise('scale.h2').fill('7')
    await precise('scale.h2').press('Tab')
    assert.equal(await precise('scale.h2').inputValue(), '1.34')
    await scalePage.locator('[data-reset-key="appearance.scale.h2"]').click()
    await page.waitForFunction(() => window.savedSettings['appearance.scale.h2'] === 0.49)
    assert.equal(await precise('scale.h2').inputValue(), '')
    await slider('scale.table').fill('0.95')
    await scalePage.getByText(zhCn['scale.resetGroup'], { exact: true }).first().click()
    await page.waitForFunction(() => window.savedSettings['appearance.scale.h1'] === 0.49)
    assert.equal(await slider('scale.table').inputValue(), '0.95')
    await page.setViewportSize({ width: 390, height: 800 })
    await slider('scale.footnote').focus()
    assert.ok(await scalePage.evaluate(el => el.scrollWidth <= el.clientWidth))
    await page.screenshot({ path: path.join(artifacts, 'scales-narrow-' + theme + '.jpg'), quality: 78 })
    await scalePage.getByText(zhCn['scale.resetAll'], { exact: true }).click()
    await page.waitForFunction(() => window.savedSettings['appearance.scale.table'] === 0.49)
    assert.equal(await slider('font.size').inputValue(), '16')
    await backToType.click()
    await page.setViewportSize({ width: 1100, height: 720 })
    await typePanel.getByRole('button', { name: zhCn['typography.reset'] }).click()
    await page.waitForFunction(() => window.savedSettings['appearance.colors.primary'] === '')
    assert.equal(await field('colors.primary').inputValue(), '')
    assert.equal(await field('font.headingFamily').inputValue(), '')
    assert.equal(await field('font.codeFamily').inputValue(), '')
    assert.equal(await field('font.size').getAttribute('aria-valuetext'), zhCn['typography.auto'])
    assert.equal(await field('spacing.priority').inputValue(), 'override')
    // 同一主题、字体优先级和自定义值：父页、详情页与编辑器都按主题的 18px × 1.8 排版。
    const previewTheme = overrides => page.evaluate(patch => {
      window.dispatchEvent(new MessageEvent('message', { source: window, data: { kind: 'settings.changed', external: true,
        values: { ...window.savedSettings, ...patch } } }))
    }, overrides)
    await previewTheme({ 'appearance.editorTheme': 'ricepaper', 'appearance.font.size': 20,
      'appearance.font.priority': 'fallback', 'appearance.scale.h1': 1.5 })
    const parentHeading = await sample.locator('strong').evaluate(el => getComputedStyle(el).fontSize)
    await scalesLink.click()
    assert.deepEqual([parentHeading, await sampleSize()], ['32.4px', '32.4px'])
    await backToType.click()
    await previewTheme({})
    await primaryTabs.nth(1).press('ArrowRight')
    assert.deepEqual(await primaryPaint(), [inactivePrimary, inactivePrimary, activePrimary])
    assert.deepEqual(await visibleSecondary.allTextContents(), [
      zhCn['appearance.tabManage'], zhCn['styleRef.tabOverview'], zhCn['styleRef.tabDetail'],
    ])
    assert.equal(await refTabs.nth(2).getAttribute('aria-selected'), 'true')
    assert.equal(await page.locator('.vsidian-appearance-snippets').isVisible(), true)
    // 进入 CSS 片段 → 片段管理；Tab 只停在选中的胶囊，方向键在同层切换。
    await page.keyboard.press('Tab')
    assert.equal(await refTabs.nth(2).evaluate(el => el === document.activeElement), true)
    assert.equal(await page.locator('.vsidian-style-ref-overview').isVisible(), false)
    assert.equal(await page.locator('.vsidian-style-ref-detail').isVisible(), false)
    const tabPaint = await refTabs.nth(3).evaluate(el => ({ radius: getComputedStyle(el).borderRadius }))
    assert.equal(tabPaint.radius, '999px')
    await page.keyboard.press('ArrowRight')
    await page.waitForFunction(() => window.styleRefRequests >= 1, null, { timeout: 8000 })
    await page.locator('.vsidian-style-ref-vars').waitFor()
    assert.equal(await refTabs.nth(3).getAttribute('aria-selected'), 'true')
    assert.equal(await refTabs.nth(2).getAttribute('aria-selected'), 'false')
    assert.equal(await page.locator('.vsidian-style-ref-overview').isVisible(), true)
    assert.equal(await page.locator('.vsidian-style-ref-detail').isVisible(), false)
    await refTabs.nth(4).click()
    assert.equal(await refTabs.nth(4).getAttribute('aria-selected'), 'true')
    assert.equal(await refTabs.nth(3).getAttribute('aria-selected'), 'false')
    assert.equal(await page.locator('.vsidian-style-ref-overview').isVisible(), false)
    const activeTabPaint = await refTabs.nth(4).evaluate(el => getComputedStyle(el).backgroundColor)
    assert.equal(activeTabPaint, theme === 'light' ? 'rgb(224, 228, 235)' : 'rgb(55, 61, 73)')
    // #155 跟进（绘制层）：详细查询页签下主区收起滚动，类目栏与条目列表各自
    // 独立 overflow；过滤/搜索/导出工具行固定在列表滚动区之外
    const refScrollProbe = await page.evaluate(() => {
      const mainEl = document.querySelector('.vsidian-settings-main')
      const cats = document.querySelector('.vsidian-style-ref-cats')
      const list = document.querySelector('.vsidian-style-ref-list')
      const bar = document.querySelector('.vsidian-style-ref-bar')
      return {
        mainOverflow: getComputedStyle(mainEl).overflowY,
        listInViewport: list.clientHeight > 0 && list.getBoundingClientRect().bottom <= mainEl.getBoundingClientRect().bottom,
        catsOverflow: getComputedStyle(cats).overflowY,
        listOverflow: getComputedStyle(list).overflowY,
        barAboveList: bar.getBoundingClientRect().bottom <= list.getBoundingClientRect().top + 1,
      }
    })
    assert.equal(refScrollProbe.mainOverflow, 'hidden', '详细查询页签下主区应收起滚动')
    assert.ok(refScrollProbe.listInViewport, '新增主选项卡后查询列表仍应收敛在主区内')
    assert.equal(refScrollProbe.catsOverflow, 'auto')
    assert.equal(refScrollProbe.listOverflow, 'auto')
    assert.equal(refScrollProbe.barAboveList, true, '工具行应固定在列表滚动区之外')
    await primaryTabs.first().click()
    assert.equal(await defaultRadio.isVisible(), true, '回到主题时记住图表视图')
    assert.equal(await page.locator('.vsidian-settings-main').evaluate(el => getComputedStyle(el).overflowY), 'auto')
    await primaryTabs.last().click()
    assert.equal(await page.locator('.vsidian-style-ref-detail').isVisible(), true)
    // 页签往返：切回总表主区恢复整块滚动，再进详细查询恢复内部滚动
    await refTabs.nth(3).click()
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.vsidian-settings-main')).overflowY), 'auto')
    assert.equal(await page.locator('.vsidian-style-ref-overview').isVisible(), true)
    await refTabs.nth(4).click()
    assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('.vsidian-settings-main')).overflowY), 'hidden')
    const catsNav = page.locator('.vsidian-style-ref-cats')
    await catsNav.waitFor()
    await page.locator('.vsidian-style-ref-cats-domain').first().waitFor()
    // 类目栏可见且带计数（大纲面板 19 条）；默认选中首个类目（绘制层断言）
    const outlineCat = page.locator('.vsidian-style-ref-cat[data-category="outline"]')
    assert.match(await outlineCat.textContent(), /19/)
    const activeCat = page.locator('.vsidian-style-ref-cat[aria-current="true"]')
    assert.equal(await activeCat.count(), 1)
    const catPaint = await activeCat.evaluate(el => ({ bg: getComputedStyle(el).backgroundColor, fg: getComputedStyle(el).color }))
    assert.equal(catPaint.bg, theme === 'light' ? 'rgb(224, 228, 235)' : 'rgb(55, 61, 73)')
    assert.notEqual(catPaint.fg, catPaint.bg)
    // 类目切换 + 分页：大纲 19 条 → 2 页，翻页后内容与页码变化
    await outlineCat.click()
    const pagerIndicator = page.locator('.vsidian-style-ref-page-indicator')
    await pagerIndicator.waitFor()
    // 切到大类目后列表内容超出视口：滚动发生在列表内部（独立 overflow 的可见效果）
    assert.equal(await page.evaluate(() => {
      const list = document.querySelector('.vsidian-style-ref-list')
      return list.scrollHeight > list.clientHeight
    }), true, '大纲类目应超出列表视口（列表独立可滚）')
    assert.equal(await pagerIndicator.textContent(), zhCn['styleRef.pageIndicator'].replace('{page}', '1').replace('{pages}', '2'))
    const firstPageIds = await page.locator('.vsidian-style-ref-entry').evaluateAll(els => els.map(el => el.dataset.entry))
    assert.equal(firstPageIds.length, 15)
    await page.getByRole('button', { name: zhCn['styleRef.nextPage'] }).click()
    assert.equal(await pagerIndicator.textContent(), zhCn['styleRef.pageIndicator'].replace('{page}', '2').replace('{pages}', '2'))
    const secondPageIds = await page.locator('.vsidian-style-ref-entry').evaluateAll(els => els.map(el => el.dataset.entry))
    assert.equal(secondPageIds.length, 4)
    assert.notDeepEqual(secondPageIds, firstPageIds)
    // 跨类目聚合搜索：命中计数 + 来源类目标注可见
    const refSearch = page.locator('.vsidian-style-ref-search')
    await refSearch.fill('wikilink')
    const chip = page.locator('[data-entry="live-wikilink"] .vsidian-style-ref-cat-chip')
    await chip.waitFor()
    assert.equal(await chip.textContent(), zhCn['styleRef.category.linkImageWikilink'])
    assert.ok(await page.locator('[data-entry="reading-wikilink"]').isVisible())
    // 导出按钮：点击经消息桥请求宿主（真实按钮路径）
    await page.getByRole('button', { name: zhCn['styleRef.exportJson'], exact: true }).click()
    assert.equal(await page.evaluate(() => window.sentMessages.some(m => m.kind === 'styleRef.export')), true)
    await page.screenshot({ path: path.join(artifacts, `settings-${theme}-style-ref.png`) })
    // 侧栏重入后保持「CSS 片段 → 样式查询」，再进入片段管理检查远程缓存说明。
    await page.getByRole('button', { name: zhCn['appearance.title'], exact: true }).click()
    assert.equal(await page.locator('.vsidian-style-ref-detail').isVisible(), true)
    await refTabs.nth(2).click()
    const remoteNote = page.locator('.vsidian-css-snippets-remote-note')
    await remoteNote.waitFor()
    const calloutPaint = await remoteNote.evaluate(el => {
      const cs = getComputedStyle(el)
      return { borderLeftWidth: cs.borderLeftWidth, radius: cs.borderRadius, bg: cs.backgroundColor }
    })
    assert.equal(calloutPaint.borderLeftWidth, '3px')
    assert.equal(calloutPaint.radius, '8px')
    assert.notEqual(calloutPaint.bg, 'rgba(0, 0, 0, 0)', 'callout 应有可辨色底')
    await page.screenshot({ path: path.join(artifacts, `settings-${theme}-css-snippets.png`) })
    assert.deepEqual(await page.locator('.vsidian-settings-nav-items > button').allInnerTexts(),
      [zhCn['settings.generalSection'], zhCn['settings.editorCategory'], zhCn['settings.displaySection'],
        zhCn['settings.filesLinksSection'], zhCn['settings.exportSection'], zhCn['settings.experimentalSection'],
        zhCn['keybindingSettings.title'], zhCn['appearance.title'], zhCn['permissions.title'],
        zhCn['settings.addonsSection'], zhCn['settings.inputManagement'],
        zhCn['settings.aboutSection']],
      '选项顺序固定；不重复提供组件设置总入口，也无中文分词入口')
    await page.getByRole('button', { name: zhCn['keybindingSettings.title'], exact: true }).click()
    const shortcut = page.locator('[data-operation-id="inlineMath"]')
    await shortcut.locator('.vsidian-keybindings-add').click()
    await page.keyboard.press('Control+Enter')
    await page.keyboard.press('Shift+Backspace')
    assert.equal(await shortcut.locator('input').inputValue(), 'Ctrl+Enter Shift+Backspace')
    await page.keyboard.press('Escape')
    await checkInputSuggestions(page, theme)
    await checkAboutSection(page, theme, expectedFg, countInk)
    await page.getByRole('button', { name: zhCn['settings.editorCategory'], exact: true }).click()
    const wordsegGroup = page.locator('.vsidian-settings-group').filter({
      has: page.locator('.vsidian-settings-group-title', { hasText: zhCn['wordSegment.title'] }) })
    await wordsegGroup.waitFor()
    assert.equal(await wordsegGroup.count(), 1, '编辑器页应有唯一「中文分词」二级组')
    assert.equal(await wordsegGroup
      .locator('input[name="wordseg-editor.wordSegmentEngine"][value="jieba"]').isVisible(), true,
      '分词组内 jieba 引擎选项应可见')
    assert.equal(await wordsegGroup.getByRole('button', { name: zhCn['wordSegment.download'] }).isVisible(), true,
      '分词组内下载按钮应可见')
    // #296 三轮「实验性功能」分组：独立侧栏页，首个小节「表格行为」内
    // 「块内表格渲染」开关真实可见可交互（绘制层断言，非 DOM 存在性）
    await page.getByRole('button', { name: zhCn['settings.experimentalSection'], exact: true }).click()
    const tableGroup = page.locator('.vsidian-settings-group').filter({
      has: page.locator('.vsidian-settings-group-title', { hasText: zhCn['settings.groupExperimentalTable'] }) })
    await tableGroup.waitFor()
    const blockRenderToggle = tableGroup.locator('input[type="checkbox"]')
    assert.equal(await blockRenderToggle.count(), 1, '实验性页应有唯一「块内表格渲染」开关')
    assert.equal(await blockRenderToggle.isVisible(), true, '块内表格渲染开关应可见')
    assert.equal(await blockRenderToggle.isChecked(), true, '块内表格渲染默认开启')
    assert.equal(await tableGroup.locator(`text=${zhCn['setting.experimentalTableRender.title']}`).isVisible(),
      true, '开关行标题应可见')
    await page.getByRole('button', { name: zhCn['settings.generalSection'], exact: true }).click()
    const retentionHeading = page.getByRole('heading', { level: 3, name: '后台标签页保活', exact: true })
    const layers = retentionHeading.locator('svg')
    assert.ok(await layers.isVisible(), '后台保活组应绘制叠层图标')
    await assertInlineCardHeader(layers, expectedFg, '后台标签页保活')
    const layersInk = await countInk(await layers.screenshot())
    assert.ok(layersInk > 5, `叠层图标在${theme}主题下应真实绘制（命中${layersInk}像素）`)

    const retentionToggle = page.getByRole('checkbox', { name: zhCn['setting.experimentalTabRetentionEnabled.title'], exact: true })
    const retentionSliders = (locale) => ['Ttl', 'MaxPanels', 'MaxMemory'].map((name) =>
      page.getByRole('slider', { name: locale[`setting.experimentalTabRetention${name}.title`], exact: true }))
    const zhSliders = retentionSliders(zhCn)
    assert.ok(await retentionToggle.isVisible())
    assert.equal(await retentionToggle.isChecked(), true, '后台保活默认开启')
    for (const [i, expected] of ['30 分钟', '8 个', '96 MB'].entries()) {
      const slider = zhSliders[i]
      await assertSliderReadout(slider, expected)
      assert.deepEqual(await retentionSliderPaint(slider), { disabled: false, opacity: 1 }, '总开关默认开启时滑块应可用')
    }
    await retentionToggle.uncheck()
    await page.getByRole('status').filter({ hasText: zhCn['settings.saveDone'] }).waitFor()
    for (const slider of zhSliders) {
      const { disabled, opacity } = await retentionSliderPaint(slider)
      assert.equal(disabled, true)
      assert.ok(opacity > 0 && opacity < 1, '总开关关闭时滑块行应可见但灰化')
    }
    await retentionHeading.locator('..').screenshot({ path: path.join(artifacts, `settings-${theme}-retention-off.png`) })

    await retentionToggle.check()
    await page.getByRole('status').filter({ hasText: zhCn['settings.saveDone'] }).waitFor()
    for (const slider of zhSliders) {
      assert.deepEqual(await retentionSliderPaint(slider), { disabled: false, opacity: 1 }, '保存应答后应立即解灰')
    }
    await zhSliders[0].press('Home')
    await zhSliders[1].press('ArrowRight')
    await zhSliders[2].press('ArrowRight')
    await page.waitForFunction(() => window.savedSettings['experimental.tabRetention.enabled'] === true &&
      window.savedSettings['experimental.tabRetention.ttlMinutes'] === 0 &&
      window.savedSettings['experimental.tabRetention.maxPanels'] === 9 &&
      window.savedSettings['experimental.tabRetention.maxMemoryMB'] === 104)
    await page.getByRole('button', { name: zhCn['settings.experimentalSection'], exact: true }).click()
    await page.getByRole('button', { name: zhCn['settings.generalSection'], exact: true }).click()
    assert.equal(await retentionToggle.isChecked(), true, '重进分页后应回显保存的总开关')
    for (const [i, expected] of ['不限时', '9 个', '104 MB'].entries()) {
      await assertSliderReadout(zhSliders[i], expected)
    }
    // 兼容路由：宿主按退役分页 id 定位（focusSection wordSegment）打开编辑器
    // 页分词组：外框只容忍原生滚动的亚像素取整，文字/控件必须完整可见。
    await page.evaluate(() => window.dispatchEvent(new MessageEvent('message', {
      source: window,
      data: { kind: 'settings.focusSection', section: 'wordSegment', entry: 'engine' } })))
    const wordsegLocated = wordsegGroup.locator('.vsidian-wordseg-block.vsidian-settings-item-located')
    await wordsegLocated.waitFor()
    const wordsegViewport = await wordsegLocationPaint(wordsegLocated)
    if (!wordsegViewport.visible) await page.screenshot({ path: path.join(artifacts, `settings-${theme}-wordseg-locate-failure.png`) })
    assert.equal(wordsegViewport.visible, true, `兼容路由定位块应滚动进主区可视范围：${JSON.stringify(wordsegViewport)}`)
    // 全局搜索「分词」：分词条目归编辑器分组命中，点击定位到组内对应块
    await search.focus()
    await page.keyboard.insertText('分词')
    const wordsegResult = page.locator('.vsidian-settings-result')
      .filter({ hasText: zhCn['wordSegment.engineLabel'] })
    await wordsegResult.waitFor()
    assert.equal(await wordsegResult.count(), 1, '搜索「分词」应命中分词引擎条目')
    assert.match(await wordsegResult.innerText(), new RegExp(escapeRegExp(zhCn['settings.editorCategory'])),
      '分词条目的搜索结果应标注编辑器分组')
    await wordsegResult.click()
    const searchLocated = wordsegGroup.locator('.vsidian-wordseg-block.vsidian-settings-item-located')
    await searchLocated.waitFor()
    const searchViewport = await wordsegLocationPaint(searchLocated)
    assert.equal(searchViewport.visible, true, `搜索定位块应滚动进主区可视范围：${JSON.stringify(searchViewport)}`)
    // 显示页切到窄屏仍能看到行号开关。
    await displayNav.click()
    await page.setViewportSize({ width: 360, height: 740 })
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    assert.equal(await box.isVisible(), true)
    // #155 跟进（窄屏退化契约）：侧栏恢复整页滚动（不再独立 overflow）；
    // 详细查询页签在窄屏下不做内部双列滚动，主区回到整块滚动
    assert.deepEqual(await page.evaluate(() => ({
      sidebar: getComputedStyle(document.querySelector('.vsidian-settings-sidebar')).overflowY,
      main: getComputedStyle(document.querySelector('.vsidian-settings-main')).overflowY,
    })), { sidebar: 'visible', main: 'auto' })
    await page.getByRole('button', { name: zhCn['appearance.title'], exact: true }).click()
    await primaryTabs.last().click()
    await refTabs.nth(4).click()
    assert.equal(await visibleSecondary.evaluateAll(els => els.every(el => {
      const box = el.getBoundingClientRect()
      const card = el.closest('.vsidian-settings-section-content').getBoundingClientRect()
      return box.left >= card.left && box.right <= card.right && box.right <= innerWidth
    })), true, '窄窗下次级选项卡应在容器内折行')
    assert.equal(await page.evaluate(() =>
      getComputedStyle(document.querySelector('.vsidian-settings-main')).overflowY), 'auto',
    '窄屏下详细查询页签应恢复整页滚动')
    await page.screenshot({ path: path.join(artifacts, `settings-${theme}-narrow.png`) })
    await page.setViewportSize({ width: 1100, height: 720 })
    await page.getByRole('button', { name: zhCn['settings.editorCategory'], exact: true }).click()
    const zhTabDesc = await settingDescText(page, 'editor.symbolTabEscape')
    assert.equal(zhTabDesc, zhCn['setting.symbolTabEscape.description'])
    assert.ok(zhTabDesc.includes('闭合符号前') && zhTabDesc.includes('再按一次跳出'), '中文设置页 Tab 说明应明确两步跳出')
    await page.getByRole('button', { name: zhCn['settings.generalSection'], exact: true }).click()
    await page.evaluate((messages) => window.dispatchEvent(new MessageEvent('message', {
      source: window, data: { kind: 'locale.changed', lang: 'en', messages } })), en)
    const enRetentionHeading = page.getByRole('heading', { level: 3, name: 'Background tab retention', exact: true })
    assert.ok(await enRetentionHeading.isVisible(), '换包时当前组标题应就地切换为英文')
    assert.ok(await page.getByRole('checkbox', { name: en['setting.experimentalTabRetentionEnabled.title'], exact: true }).isChecked())
    assert.equal(await settingDescText(page, 'experimental.tabRetention.enabled'), en['setting.experimentalTabRetentionEnabled.description'])
    const enSliders = retentionSliders(en)
    for (const [i, expected] of ['No limit', '9 tabs', '104 MB'].entries()) {
      await assertSliderReadout(enSliders[i], expected)
    }
    await enSliders[0].press('ArrowRight')
    await page.waitForFunction(() => window.savedSettings['experimental.tabRetention.ttlMinutes'] === 1)
    await assertSliderReadout(enSliders[0], '1 min')
    await enRetentionHeading.locator('..')
      .screenshot({ path: path.join(artifacts, `settings-${theme}-retention-en.png`) })
    await page.getByRole('button', { name: en['settings.filesLinksSection'], exact: true }).click()
    await refDetailLink.click()
    assert.equal(await page.locator('.vsidian-settings-breadcrumb h2').textContent(), en['settings.previewDetail'])
    await page.setViewportSize({ width: 360, height: 760 })
    assert.ok(await detailContent.evaluate(el => el.scrollWidth <= el.clientWidth))
    await page.setViewportSize({ width: 1100, height: 720 })
    const enShapeDesc = await settingDescText(page, 'hover.externalShape')
    assert.equal(enShapeDesc, en['setting.hoverExternalShape.description'])
    assert.ok(enShapeDesc.includes('remote machine') && enShapeDesc.includes('locally') && enShapeDesc.includes('third-party'),
      '英文设置页外链说明应区分远程获取摘要与本机加载原网页/第三方范围')
    await detailBack.click()
    assert.equal(await settingDescText(page, 'link.icons'), en['setting.linkIcons.description'])
    assert.equal(await settingDescText(page, 'link.webIcons'), en['setting.linkWebIcons.description'])
    await page.getByRole('button', { name: en['settings.editorCategory'], exact: true }).click()
    const enTabDesc = await settingDescText(page, 'editor.symbolTabEscape')
    assert.equal(enTabDesc, en['setting.symbolTabEscape.description'])
    assert.ok(enTabDesc.includes('before the closing symbol') && enTabDesc.includes('again jumps outside'),
      '英文设置页 Tab 说明应明确两步跳出')
    await page.getByRole('button', { name: en['settings.displaySection'], exact: true }).click()
    await assertDisplayLabels(page, en)
    await page.evaluate((messages) => window.dispatchEvent(new MessageEvent('message', {
      source: window, data: { kind: 'locale.changed', lang: 'zh-cn', messages } })), zhCn)
    await assertDisplayLabels(page, zhCn)
    // #795 两组按真实设置页装配；宿主裁决和撤权联动另由同号集成用例验证。
    await page.getByRole('button', { name: zhCn['permissions.title'], exact: true }).click()
    await page.waitForFunction(() => window.sentMessages.some(m => m.kind === 'permissions.get'))
    const records = [
      { id: 1, consumer: 'builtin.image', operation: 'read', source: '/notes/实验记录.md', scope: 'note',
        scopePath: '/notes/实验记录.md', kind: 'directory', target: '/assets/示意图', options: ['directory', 'workspace', 'global'] },
      { id: 2, consumer: 'example.tool', operation: 'execute', source: '/reports/B.md', scope: 'workspace',
        scopePath: '/reports', kind: 'program', target: '/opt/graphics/bin/diagram-compiler', options: [] },
    ]
    const sendRecords = () => page.evaluate(records => window.dispatchEvent(new MessageEvent('message', {
      source: window, data: { kind: 'permissions.state', host: 'ssh-remote · lab-01', records },
    })), records)
    await sendRecords()
    const rows = page.locator('.vsidian-permission')
    assert.equal(await rows.count(), 2)
    assert.ok((await page.locator('.vsidian-permissions-host').innerText()).includes('lab-01'))
    for (const [index, row] of records.entries()) {
      const item = rows.nth(index)
      const text = await item.innerText()
      assert.ok(text.includes(row.target) && text.includes(row.scopePath))
      const head = item.locator('..').locator('.vsidian-settings-group-title')
      assert.equal(await head.locator('h3').innerText(), zhCn['permissions.' + row.operation])
      assert.ok(await countInk(await head.locator('svg').screenshot()) > 10)
      const shape = await head.evaluate(el => {
        const icon = el.querySelector('svg').getBoundingClientRect()
        const cs = getComputedStyle(el)
        const range = document.createRange()
        range.selectNodeContents(el.querySelector('h3'))
        const left = el.getBoundingClientRect().left
        return [icon.width, Math.round(icon.left - left), Math.round(range.getBoundingClientRect().left - left), cs.marginLeft, cs.borderBottomWidth]
      })
      assert.deepEqual(shape, [16, 20, 44, '-20px', '1px'])
    }
    const choose = rows.first().locator('select')
    await choose.selectOption('directory')
    await rows.nth(1).locator('button').press('Enter')
    assert.deepEqual(await page.evaluate(() => window.sentMessages.filter(m =>
      m.kind === 'permissions.expand' || m.kind === 'permissions.revoke')), [
      { kind: 'permissions.expand', id: 1, scope: 'directory' }, { kind: 'permissions.revoke', id: 2 },
    ])
    assert.equal(await choose.inputValue(), '')
    records.push({ ...records[1], id: 3, target: '/opt/graphics/bin/diagram-converter' },
      { ...records[1], id: 4, consumer: 'addon:other.graph', consumerLabel: 'Different graph (other.graph)', target: '/bin/other' })
    await sendRecords()
    const filter = page.locator('.vsidian-permission-filter').last()
    assert.equal(await rows.count(), 3)
    assert.ok(await filter.isVisible())
    assert.ok(await filter.evaluate(el => {
      const rect = el.getBoundingClientRect(), title = el.parentElement.querySelector('h3').getBoundingClientRect()
      const head = el.parentElement.getBoundingClientRect()
      return rect.left > title.right && Math.round(head.right - rect.right) === 20 &&
        rect.height >= 26 && getComputedStyle(el).borderRadius === '2px'
    }))
    await filter.selectOption('example.tool')
    assert.equal(await rows.count(), 2)
    assert.match(await rows.nth(1).innerText(), /diagram-compiler[\s\S]*diagram-converter/)
    assert.equal(await rows.nth(1).locator('.vsidian-permission-actions button').count(), 1)
    const revokeOne = page.getByRole('button', {
      name: zhCn['permissions.revokeProgram'].replace('{target}', records[2].target), exact: true,
    })
    await revokeOne.scrollIntoViewIfNeeded()
    assert.ok(await revokeOne.evaluate(el => {
      const r = el.getBoundingClientRect()
      return r.height >= 26 && el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))
    }))
    await revokeOne.click()
    assert.deepEqual(await page.evaluate(() => window.sentMessages.filter(m => m.kind === 'permissions.revoke').at(-1)),
      { kind: 'permissions.revoke', id: 3 })
    const [removed] = records.splice(2, 1)
    await sendRecords()
    assert.equal(await filter.inputValue(), 'example.tool')
    assert.match(await rows.nth(1).innerText(), /diagram-compiler/)
    assert.doesNotMatch(await rows.nth(1).innerText(), /diagram-converter/)
    records.splice(2, 0, removed)
    await sendRecords()
    await filter.selectOption('addon:other.graph')
    assert.match(await rows.nth(1).innerText(), /Different graph/)
    await filter.selectOption('')
    await page.screenshot({ path: path.join(artifacts, `settings-${theme}-permissions.jpg`), quality: 78 })
    await page.evaluate(messages => window.dispatchEvent(new MessageEvent('message', {
      source: window, data: { kind: 'locale.changed', lang: 'en', messages },
    })), en)
    await sendRecords()
    await page.setViewportSize({ width: 360, height: 760 })
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    assert.equal(await filter.locator('option').first().innerText(), en['permissions.allConsumers'])
    assert.ok(await filter.evaluate(el => el.getBoundingClientRect().right <= innerWidth && el.clientWidth > 60))
    assert.ok(await page.getByRole('button', { name: en['permissions.revoke'], exact: true }).first().isVisible())
    await rows.nth(1).locator('..').screenshot({
      path: path.join(artifacts, `settings-${theme}-programs-en.jpg`), quality: 78,
    })
    await rows.first().locator('..').screenshot({
      path: path.join(artifacts, `settings-${theme}-permissions-en.jpg`), quality: 78,
    })
    // #871 宿主先发定位，再回填可用来源；同一类型多个来源不能重复铺行。
    const notify = data => page.evaluate(data => window.dispatchEvent(new MessageEvent('message', { source: window, data })), data)
    await notify({ kind: 'locale.changed', lang: 'zh-cn', messages: zhCn })
    await notify({ kind: 'settings.focusSection', section: 'display', entry: 'callout-source:review' })
    await notify({ kind: 'addons.state', apiVersion: '1.10.0', draft: false, addons: [
      { id: 'team.review', label: '团队审阅', status: 'registered', official: false },
      { id: 'quick.notes', label: 'Quick Notes', status: 'registered', official: false },
    ] })
    const sourceA = { id: 'review', icon: 'check', color: '#bf4864', nameZh: '审阅', aliases: [], addonId: 'team.review' }
    const sourceB = { ...sourceA, icon: 'zap', color: '#148a85', nameZh: '复核', addonId: 'quick.notes' }
    const sendSources = (version, active, both = true) => notify({
      kind: 'addonCallouts.snapshot', snapshot: {
        version, sources: both ? [sourceA, sourceB] : [active], selected: { review: active.addonId },
      },
    })
    const sourceGroup = page.locator('.vsidian-callout-sources')
    assert.equal(await sourceGroup.count(), 0)
    await page.setViewportSize({ width: 1080, height: 720 })
    await sendSources(1, sourceA)
    assert.equal(await sourceGroup.locator('.vsidian-settings-item').count(), 1)
    assert.equal(await displayCards.count(), 4)
    const sourceTitle = sourceGroup.locator('.vsidian-settings-group-title')
    assert.equal(await sourceTitle.innerText(), zhCn['settings.groupCalloutSources'])
    await assertInlineCardHeader(sourceTitle.locator('svg'), expectedFg, 'Callout 来源')
    const reviewTitle = sourceGroup.locator('.vsidian-settings-item-title')
    const currentIcon = reviewTitle.locator('svg')
    assert.ok(await countInk(await currentIcon.screenshot()) > 8, '真实图标须有可见墨迹')
    const sourceButton = sourceGroup.getByRole('button')
    assert.equal(await sourceButton.count(), 1, '收起时每种类型只有一个来源入口')
    assert.ok(await sourceButton.evaluate(el => el === document.activeElement))
    for (const term of ['review', '复核', 'Quick Notes']) {
      await search.fill(term)
      const found = page.locator('.vsidian-settings-result').filter({ has: page.locator('strong', { hasText: /^review$/ }) })
      assert.equal(await found.count(), 1)
      assert.equal(await found.locator('.vsidian-settings-result-category').innerText(), zhCn['settings.displaySection'])
      await found.click()
      assert.equal(await sourceGroup.locator('.vsidian-settings-item-located').count(), 1)
    }
    const quick = sourceGroup.getByRole('menuitemradio', { name: /Quick Notes/ })
    const rowHeight = await sourceGroup.evaluate(el => el.offsetHeight)
    await sourceButton.press('ArrowDown')
    assert.equal(await sourceGroup.getByRole('menuitemradio').count(), 2)
    assert.equal(await sourceGroup.evaluate(el => el.offsetHeight), rowHeight, '展开不增加卡片高度')
    assert.ok((await quick.innerText()).includes('复核'))
    await page.keyboard.press('ArrowDown')
    assert.ok(await quick.evaluate(el => el === document.activeElement))
    await page.keyboard.press('Escape')
    assert.equal(await sourceGroup.getByRole('menu').count(), 0)
    assert.ok(await sourceButton.evaluate(el => el === document.activeElement))
    await sourceButton.click()
    await reviewTitle.click()
    assert.equal(await sourceGroup.getByRole('menu').count(), 0, '外点收起')
    assert.ok(await page.evaluate(() => !window.sentMessages.some(m => m.kind === 'addonCallouts.select')))
    await sourceButton.press('Enter')
    await page.keyboard.press('End')
    await page.keyboard.press('Enter')
    assert.deepEqual(await page.evaluate(() => window.sentMessages.find(message => message.kind === 'addonCallouts.select')),
      { kind: 'addonCallouts.select', id: 'review', addonId: 'quick.notes' })
    await sendSources(2, sourceB)
    assert.equal(await sourceButton.innerText(), 'Quick Notes')
    assert.ok((await reviewTitle.innerText()).includes('复核'))
    assert.equal(await currentIcon.evaluate(icon => getComputedStyle(icon).color), 'rgb(20, 138, 133)')
    await displayNav.click()
    await sourceGroup.scrollIntoViewIfNeeded()
    await page.screenshot({ path: path.join(artifacts, `settings-${theme}-callout-sources.jpg`), quality: 78 })
    await sourceButton.click()
    assert.equal(await quick.getAttribute('aria-checked'), 'true')
    await page.screenshot({ path: path.join(artifacts, `settings-${theme}-callout-open.jpg`), quality: 78 })
    await page.keyboard.press('Escape')
    await page.setViewportSize({ width: 360, height: 720 })
    await sourceGroup.scrollIntoViewIfNeeded()
    assert.ok(await sourceGroup.evaluate(el => el.scrollWidth <= el.clientWidth))
    await sourceGroup.screenshot({ path: path.join(artifacts, `settings-${theme}-callout-narrow.jpg`), quality: 78 })
    await sourceButton.click()
    assert.ok(await quick.evaluate(el => {
      const r = el.getBoundingClientRect()
      return r.width > 0 && r.right <= innerWidth && r.left >= 0 && r.top >= 0 && r.bottom <= innerHeight &&
        el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
    }), '窄屏展开时来源必须在可见视口内且可点选')
    await page.screenshot({ path: path.join(artifacts, `settings-${theme}-callout-narrow-open.jpg`), quality: 78 })
    await page.keyboard.press('Escape')
    const many = Array.from({ length: 7 }, (_, i) => ({ ...sourceA, addonId: 'addon.' + i }))
    await notify({ kind: 'addonCallouts.snapshot', snapshot: {
      version: 3, sources: many, selected: { review: 'addon.1' },
    } })
    const narrowMenu = sourceGroup.getByRole('menu')
    await sourceButton.press('Enter')
    const bounds = await narrowMenu.evaluate(menu => {
      const host = menu.closest('.vsidian-settings-main').getBoundingClientRect()
      const rect = menu.getBoundingClientRect()
      return { top: rect.top, bottom: rect.bottom, min: host.top, max: host.bottom, scroll: menu.scrollHeight > menu.clientHeight }
    })
    assert.ok(bounds.scroll && bounds.top >= bounds.min && bounds.bottom <= bounds.max, JSON.stringify(bounds))
    for (const [key, id] of [['End', 'addon.6'], ['Home', 'addon.0']]) {
      await page.keyboard.press(key)
      assert.ok(await page.evaluate(id => {
        const item = document.activeElement, r = item.getBoundingClientRect()
        return item.value === id && item.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
      }, id), '长来源列表的键盘首末项均可命中')
    }
    await page.keyboard.press('Tab')
    assert.equal(await narrowMenu.count(), 0)
    await sendSources(4, sourceA, false)
    assert.equal(await sourceGroup.count(), 0)
    assert.equal(await displayCards.count(), 3)
    assert.deepEqual(errors, [])
    console.log(`[设置页][PASS] ${theme}：主题绘制、图标、原生搜索、定位、保存、焦点与 360px 窄屏`)
    await page.close()
  }
} finally { await browser.close() }

async function assertDisplayLabels(page, messages) {
  const title = messages['settings.displaySection']
  await page.getByRole('heading', { level: 2, name: title, exact: true }).waitFor()
  const displayNav = page.getByRole('button', { name: title, exact: true })
  assert.equal(await displayNav.getAttribute('aria-current'), 'page')
  assert.equal(await page.locator('.vsidian-settings-subtitle').innerText(), messages['settings.displaySectionDescription'])
  assert.deepEqual(await page.getByRole('heading', { level: 3 }).allInnerTexts(), displayGroupKeys.map((key) => messages[key]))
}

async function assertInlineCardHeader(glyph, expectedFg, label) {
  const paint = await glyph.evaluate((svg) => {
    const h3 = svg.parentElement
    const headingBox = h3.getBoundingClientRect()
    const iconBox = svg.getBoundingClientRect()
    const range = document.createRange()
    range.selectNodeContents([...h3.childNodes].find((node) => node.nodeType === Node.TEXT_NODE && node.textContent.trim()))
    const { stroke, fill } = getComputedStyle(svg.querySelector('path'))
    const { marginLeft, marginRight, borderBottomWidth, borderBottomStyle, borderBottomColor } = getComputedStyle(h3)
    const card = h3.parentElement.getBoundingClientRect()
    return { stroke, fill, marginLeft, marginRight, borderBottomWidth, borderBottomStyle,
      visibleLine: borderBottomColor !== 'rgba(0, 0, 0, 0)',
      leftInset: headingBox.left - card.left, rightInset: card.right - headingBox.right,
      iconWidth: iconBox.width, iconHeight: iconBox.height,
      iconLeft: iconBox.left - headingBox.left,
      textLeft: range.getBoundingClientRect().left - headingBox.left }
  })
  assert.deepEqual(paint, {
    stroke: expectedFg, fill: 'none', marginLeft: '-20px', marginRight: '-20px', borderBottomWidth: '1px',
    borderBottomStyle: 'solid', visibleLine: true, leftInset: 1, rightInset: 1,
    iconWidth: 16, iconHeight: 16, iconLeft: 20, textLeft: 44,
  }, `${label}组应沿用标准组头，通栏下边线两侧仅留卡片描边`)
}

async function retentionSliderPaint(slider) {
  return slider.evaluate(el => ({
    disabled: el.disabled,
    opacity: Number(getComputedStyle(el.closest('.vsidian-settings-item-label')).opacity),
  }))
}

async function assertSliderReadout(slider, expected) {
  assert.ok(await slider.isVisible(), `滑块应可见：${expected}`)
  const valueText = slider.locator('..').locator('.vsidian-settings-range-value')
  assert.ok(await valueText.isVisible(), `值文本应可见：${expected}`)
  assert.equal(await valueText.innerText(), expected)
  assert.equal(await slider.getAttribute('aria-valuetext'), expected)
}

/** 断言用的最简正则转义（词条含（）等全角标点，仅 () 需转义） */
function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

async function settingDescText(container, settingKey) {
  const desc = container.locator(`[id="description-${settingKey}"]`)
  assert.equal(await desc.isVisible(), true, `${settingKey} 说明应可见`)
  return desc.innerText()
}

async function wordsegLocationPaint(locator) {
  return locator.evaluate((el) => {
    const main = document.querySelector('.vsidian-settings-main')
    const box = el.getBoundingClientRect(), view = main.getBoundingClientRect()
    // scrollIntoView 按设备像素取整，不能把不足一像素的外框差异当作内容被裁切。
    const tolerance = 1 / devicePixelRatio
    const content = [...el.querySelectorAll('.vsidian-wordseg-caption, input, button')]
    const contentsVisible = content.length > 0 && content.every((item) => {
      const rect = item.getBoundingClientRect(), cs = getComputedStyle(item)
      return rect.height > 0 && rect.top >= view.top && rect.bottom <= view.bottom &&
        cs.display !== 'none' && cs.visibility === 'visible' && Number(cs.opacity) > 0
    })
    const caption = el.querySelector('.vsidian-wordseg-caption')
    const captionStyle = getComputedStyle(caption), captionBox = caption.getBoundingClientRect()
    const painted = el.contains(document.elementFromPoint(captionBox.left + 2, captionBox.top + captionBox.height / 2)) &&
      captionStyle.color !== 'rgba(0, 0, 0, 0)' && captionStyle.color !== getComputedStyle(main).backgroundColor
    return { visible: box.height > 0 && box.top >= view.top - tolerance && box.bottom <= view.bottom + tolerance &&
        contentsVisible && painted,
      top: box.top, bottom: box.bottom, viewTop: view.top, viewBottom: view.bottom,
      tolerance, contentsVisible, painted, captionColor: captionStyle.color }
  })
}

async function checkInputSuggestions(page, theme) {
  const entries = [
    { addonId: 'note.links', name: '笔记导航', id: 'link', purpose: 'wikilink' },
    { addonId: 'note.emoji', name: '表情符号', id: 'emoji', purpose: 'emoji' },
    { addonId: 'note.symbols', name: '公式符号', id: 'symbols', purpose: 'symbols' },
  ]
  const send = (prefs = {}, response = {}) => page.evaluate(({ entries, prefs, response }) => window.dispatchEvent(
    new MessageEvent('message', { source: window, data: {
      kind: 'addons.suggestions', entries, preferences: { order: [], disabled: [], sources: [], ...prefs }, ...response,
    } })), { entries, prefs, response })
  const orderReply = () => page.evaluate(() => ({
    orderRequestId: window.sentMessages.filter(m => m.kind === 'addons.suggestionsUpdate').at(-1).orderRequestId,
  }))
  const change = () => page.evaluate(() => window.sentMessages.filter(m => m.kind === 'addons.suggestionsUpdate').at(-1)?.change)
  await send()
  const inputNav = page.getByRole('button', { name: zhCn['settings.inputManagement'], exact: true })
  await inputNav.click()
  const behaviors = page.getByRole('tab', { name: '输入行为', exact: true })
  const suggestions = page.getByRole('tab', { name: '输入联想', exact: true })
  assert.equal(await behaviors.getAttribute('aria-selected'), 'true')
  await behaviors.press('ArrowRight')
  assert.equal(await suggestions.getAttribute('aria-selected'), 'true')
  assert.equal(await inputNav.getAttribute('aria-current'), 'page')
  assert.equal(await page.getByRole('tablist').count(), 1, '只有主选项卡')
  assert.equal(await page.locator('.vsidian-addons-behaviors').isVisible(), false)
  assert.deepEqual(await suggestions.evaluate(tab => {
    const card = document.querySelector('.vsidian-suggestion-row').closest('.vsidian-settings-group')
    const style = getComputedStyle(tab)
    return { above: tab.getBoundingClientRect().bottom < card.getBoundingClientRect().top,
      underline: style.borderBottomWidth, color: style.borderBottomColor, background: style.backgroundColor }
  }), { above: true, underline: '2px', color: 'rgb(38, 135, 212)', background: 'rgba(0, 0, 0, 0)' })
  const rows = page.locator('[data-suggestion-purpose]')
  assert.equal(await rows.count(), 4)
  assert.equal(await rows.locator('select').count(), 1)
  const first = rows.first()
  const paint = await first.evaluate(row => {
    const toggle = row.querySelector('input')
    const grip = row.querySelector('button')
    const r = grip.getBoundingClientRect()
    const section = row.closest('.vsidian-settings-group')
    const icon = section.querySelector('h3 svg').getBoundingClientRect()
    return { color: getComputedStyle(toggle).backgroundColor, width: toggle.offsetWidth,
      grip: grip.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)),
      icon: icon.width, inset: Math.round(icon.x - section.getBoundingClientRect().x) }
  })
  assert.deepEqual(paint, { color: 'rgb(38, 135, 212)', width: 36, grip: true, icon: 16, inset: 21 })
  await first.locator('select').selectOption('note.links#link')
  assert.deepEqual(await change(), { type: 'source', purpose: 'wikilink', key: 'note.links#link' })
  const sources = [{ purpose: 'wikilink', key: 'note.links#link' }]
  await send({ sources })
  assert.equal(await first.locator('select').inputValue(), 'note.links#link')
  await rows.last().locator('input').click()
  assert.deepEqual(await change(), { type: 'toggle', purpose: 'symbols', enabled: false })
  const disabled = ['symbols']
  await send({ sources, disabled })
  assert.equal(await rows.last().locator('input').isChecked(), false)
  await behaviors.click()
  assert.equal(await rows.count(), 0, '另一选项卡不保留可交互的联想行')
  await suggestions.click()
  assert.equal(await first.locator('select').inputValue(), 'note.links#link')
  assert.equal(await rows.last().locator('input').isChecked(), false)
  await page.mouse.move(0, 0)
  await page.screenshot({ path: path.join(artifacts, 'input-suggestions-' + theme + '.jpg'), quality: 80 })
  const handle = await rows.nth(2).locator('button').boundingBox()
  const target = await first.boundingBox()
  await page.mouse.move(handle.x + 10, handle.y + 10)
  await page.mouse.down()
  await page.mouse.move(handle.x + 10, target.y + 10, { steps: 10 })
  await page.mouse.up()
  const order = ['emoji', 'wikilink', 'callout', 'symbols']
  assert.deepEqual(await change(), { type: 'order', order })
  await send({ sources, disabled, order }, await orderReply())
  assert.equal(await first.getAttribute('data-suggestion-purpose'), 'emoji')
  entries.push({ addonId: 'a.demo', name: '另一种表情', id: 'emoji', purpose: 'emoji' })
  await send({ sources, disabled, order, discovered: [{ purpose: 'emoji', key: 'note.emoji#emoji' }] })
  assert.equal(await first.locator('select').inputValue(), 'note.emoji#emoji')
  assert.equal(await first.locator('.vsidian-settings-item-title').textContent(), '表情符号')
  await first.locator('button').press('ArrowDown')
  await page.keyboard.press('ArrowDown')
  assert.deepEqual(await change(), { type: 'order', order: ['wikilink', 'emoji', 'callout', 'symbols'] })
  await send({ sources, disabled, order }, { failed: true })
  await send({ sources, disabled, order: ['wikilink', 'emoji', 'callout', 'symbols'] }, await orderReply())
  const twice = ['wikilink', 'callout', 'emoji', 'symbols']
  assert.deepEqual(await change(), { type: 'order', order: twice })
  await send({ sources, disabled, order: twice }, await orderReply())
  assert.equal(await rows.nth(2).getAttribute('data-suggestion-purpose'), 'emoji')
  assert.equal(await rows.nth(2).locator('button').evaluate(el => el === document.activeElement), true)
  await page.setViewportSize({ width: 360, height: 740 })
  assert.ok(await rows.nth(2).evaluate(row => row.scrollWidth <= row.clientWidth + 1), '窄窗下来源选择不横向溢出')
  await page.setViewportSize({ width: 1100, height: 720 })
  console.log('[设置页][PASS] ' + theme + '：联想按用途聚合、来源切换、启停、拖动和键盘调序')
}

async function checkAboutSection(page, theme, expectedFg, countInk) {
  const aboutNav = page.getByRole('button', { name: zhCn['settings.aboutSection'], exact: true })
  await aboutNav.click()
  const groups = page.locator('.vsidian-settings-group')
  assert.equal(await groups.count(), 2, '关于页应渲染 Agent Skill 与版本信息两组卡片')
  assert.equal(await page.locator('.vsidian-settings-section-content').count(), 0, '关于页为 bare 布局，不套外层大卡')

  const skillGlyph = groups.nth(0).locator('.vsidian-settings-group-title svg')
  const versionGlyph = groups.nth(1).locator('.vsidian-settings-group-title svg')
  await assertInlineCardHeader(skillGlyph, expectedFg, 'Agent Skill ')
  await assertInlineCardHeader(versionGlyph, expectedFg, '版本信息')
  const paths = await Promise.all([
    aboutNav.locator('svg path').getAttribute('d'),
    skillGlyph.locator('path').getAttribute('d'),
    versionGlyph.locator('path').getAttribute('d'),
  ])
  assert.equal(paths[0], paths[2], '关于侧栏图标与版本信息组头共用 info 字形')
  assert.notEqual(paths[1], paths[2], 'Agent Skill 组头 sparkles 与 info 字形应互异')
  assert.ok(await countInk(await skillGlyph.screenshot()) > 10, 'sparkles 组头图标应有可见墨迹')
  assert.ok(await countInk(await versionGlyph.screenshot()) > 10, 'info 组头图标应有可见墨迹')

  const copyBtn = page.getByRole('button', { name: zhCn['about.copySkillPromptButton'], exact: true })
  assert.equal(await copyBtn.isVisible(), true)
  const btnPaint = await copyBtn.evaluate((el) => {
    const cs = getComputedStyle(el)
    return { bg: cs.backgroundColor, fg: cs.color, radius: cs.borderRadius }
  })
  assert.notEqual(btnPaint.bg, 'rgba(0, 0, 0, 0)', '主按钮应有明确可见底色')
  assert.notEqual(btnPaint.fg, btnPaint.bg, '主按钮文字与底色应有对比度')
  assert.equal(btnPaint.radius, '6px', '主按钮应沿用 6px 圆角档位')
  await copyBtn.click()
  assert.ok(await page.evaluate(() => window.sentMessages.some((m) => m.kind === 'about.copySkillPrompt')))
  const toast = page.locator('.vsidian-toast')
  await toast.waitFor({ state: 'visible' })
  await page.waitForFunction(() => {
    const el = document.querySelector('.vsidian-toast')
    return Boolean(el && Number(getComputedStyle(el).opacity) >= 0.99)
  }, null, { timeout: 2000 })
  assert.equal(await toast.getAttribute('data-severity'), 'neutral')
  assert.ok((await toast.innerText()).includes(zhCn['about.copySkillPromptSuccess']))
  const toastBox = await toast.boundingBox()
  assert.ok(toastBox && toastBox.width > 120 && toastBox.height >= 24, '复制成功气泡应具备有效绘制尺寸')
  await page.screenshot({ path: path.join(artifacts, `about-${theme}.jpg`), quality: 80 })

  await page.setViewportSize({ width: 360, height: 740 })
  assert.ok(await groups.first().evaluate((el) => el.scrollWidth <= el.clientWidth + 1), '窄窗下关于页不横向溢出')
  await page.setViewportSize({ width: 1100, height: 720 })
  console.log('[设置页][PASS] ' + theme + '：关于分页双组卡、组头图标对齐与复制提示词气泡反馈')
}
