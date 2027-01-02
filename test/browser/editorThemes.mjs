// 内置编辑器主题真实 Chromium 绘制层回归：
// 1. default 基线使用宿主变量，不激活 data-vsidian-editor-theme
// 2. 切 appearance.editorTheme='refraction'（浅色 vscode-light）：
//    暖纸底色 #fdfbf7、暖褐正文 #2b1d14、H1 #3a2416、Callout 12px 圆角与左彩条、
//    折光炽橙光标 #ec682e，且 view.state.paint.editorTheme 实测一致
// 3. 切 body.vscode-dark 热翻转「折光 · 暗金」：
//    暖炭底色 #1e1c1a、米白正文 #e8dfd4、鎏金 H1 #f5c478、阅读模式同源呈现
// 4. 用户 CSS 片段（加载在内置样式表之后）优先级严格高于「折光」内置主题
// 5. 切回 default 完整恢复宿主默认变量与视觉呈现
// 6. 排版主题的两视图及浮窗 Live 同源性、明暗对比度、字号跟随与用户覆盖
// 7. 所有主题的主按钮普通态、悬停态对比度
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build, artifactPath, chromium } from './runtime.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const outdir = artifactPath(root, 'editorThemes')
await build({
  entryPoints: {
    editorThemes: path.join(root, 'test/browser/editorThemesFixture.ts'),
    hoverLive: path.join(root, 'test/browser/hoverLiveFixture.ts'),
  },
  bundle: true,
  outdir,
  format: 'iife',
  loader: { '.svg': 'file', '.woff2': 'file' },
  assetNames: 'assets/[name]',
})

const HOST_LIGHT_VARS = `
  html {
    --vscode-editor-font-size: 14px;
    --vscode-editor-background: rgb(255, 255, 255);
    --vscode-editor-foreground: rgb(31, 31, 31);
    --vscode-editorCursor-foreground: rgb(0, 0, 0);
    --vscode-textLink-foreground: rgb(0, 106, 177);
    --vscode-button-background: rgb(0, 90, 158);
    --vscode-button-foreground: rgb(255, 255, 255);
    --vscode-button-hoverBackground: rgb(0, 69, 120);
  }
`

const DOC = [
  '---',
  'title: 折光笔记',
  '---',
  '',
  '# 折光主题主标题',
  '',
  '正文段落含 **粗体**、*斜体*、`inlineCode` 与 [外链](https://example.com)。==[航海日志](https://example.com)==',
  '',
  '## 第二章',
  '### 第三节',
  '',
  '```js',
  'const sunrise = "06:30"',
  '```',
  '',
  '> [!tip] 排版提示',
  '> 左侧应绘制暖色 3px 杂志彩条与 12px 圆角。',
  '',
  '| 列一 | 列二 |',
  '| --- | --- |',
  '| 值 A | 值 B |',
  '',
  '> 引用含 `nested`。',
  '',
  '- 列表',
  '  - 嵌套列表',
  '',
  '结尾段落。[^1]',
  '',
  '[^1]: 脚注正文',
  '  第二行',
].join('\n')

const browser = await chromium.launch({
  headless: true,
  channel: process.env.VSIDIAN_TEST_BROWSER_CHANNEL || undefined,
})

try {
  const page = await browser.newPage({ viewport: { width: 960, height: 720 } })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))

  await page.setContent('<html lang="zh-CN"><body class="vscode-light"><div id="app"></div></body></html>')
  await page.addStyleTag({ content: HOST_LIGHT_VARS })
  await page.addStyleTag({ path: path.join(outdir, 'editorThemes.css') })
  await page.addScriptTag({ path: path.join(outdir, 'editorThemes.js') })

  await page.evaluate((text) => {
    window.initThemeDoc(text)
    window.pushSettings({ 'appearance.editorTheme': 'default' })
  }, DOC)
  await page.locator('.vsidian-header-1').first().waitFor()

  // ---- 1. default 基线：不启用折光变量 ----
  const defaultPaint = await page.evaluate(() => window.collectThemePaint())
  assert.equal(defaultPaint?.editorTheme?.id, 'default', '默认态探针 id 应为 default')
  assert.equal(defaultPaint?.editorTheme?.backgroundColor, 'rgb(255, 255, 255)', '默认态背景应沿用宿主变量')
  assert.equal(defaultPaint?.editorTheme?.color, 'rgb(31, 31, 31)', '默认态正文应沿用宿主变量')
  assert.equal(defaultPaint?.editorTheme?.heading1Color, 'rgb(31, 31, 31)', '默认态 H1 应沿用宿主前景')

  // ---- 2. 切「折光 · 暖纸」（浅色模式）----
  await page.evaluate(() => window.pushSettings({ 'appearance.editorTheme': 'refraction' }, true))
  await page.waitForFunction(() => document.body.getAttribute('data-vsidian-editor-theme') === 'refraction')
  // 聚焦编辑器并落光标到正文行，触发 CM6 绘制 .cm-cursor
  await page.click('.cm-content')
  await page.evaluate(() => window.locateTheme(window.controller.getView().state.doc.toString().indexOf('结尾段落')))
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))

  const lightPaint = await page.evaluate(() => {
    const paint = window.collectThemePaint()
    const callout = document.querySelector('.vsidian-callout-wrap.callout')
    const cursor = document.querySelector('.cm-cursorLayer .cm-cursor')
    const inlineCode = document.querySelector('.vsidian-inline-code')
    return {
      probe: paint?.editorTheme,
      htmlAttr: document.documentElement.getAttribute('data-vsidian-editor-theme'),
      calloutRadius: callout ? getComputedStyle(callout).borderTopLeftRadius : null,
      calloutBorderLeft: callout ? getComputedStyle(callout).borderLeftWidth : null,
      calloutBorderTop: callout ? getComputedStyle(callout).borderTopWidth : null,
      cursorColor: cursor ? getComputedStyle(cursor).borderLeftColor : null,
      inlineCodeColor: inlineCode ? getComputedStyle(inlineCode).color : null,
      inlineCodeBg: inlineCode ? getComputedStyle(inlineCode).backgroundColor : null,
    }
  })
  assert.equal(lightPaint.htmlAttr, 'refraction', 'html 同步挂折光属性供零特异性别名变量生效')
  assert.equal(lightPaint.probe?.id, 'refraction', '浅色折光探针 id 应为 refraction')
  assert.equal(lightPaint.probe?.backgroundColor, 'rgb(253, 251, 247)', '折光浅色底色应为暖纸 #fdfbf7')
  assert.equal(lightPaint.probe?.color, 'rgb(43, 29, 20)', '折光浅色正文应为 #2b1d14')
  assert.equal(lightPaint.probe?.heading1Color, 'rgb(58, 36, 22)', '折光浅色 H1 应为 #3a2416')
  assert.equal(lightPaint.calloutRadius, '12px', '折光 Callout 圆角应为 12px')
  assert.equal(lightPaint.calloutBorderLeft, '3px', '折光 Callout 应经 --callout-border-width 绘制 3px 左彩条')
  assert.equal(lightPaint.calloutBorderTop, '1px', '折光 Callout 上边框应为 1px')
  assert.equal(lightPaint.cursorColor, 'rgb(236, 104, 46)', '折光光标应为炽橙 #ec682e')
  assert.equal(lightPaint.inlineCodeColor, 'rgb(154, 90, 44)', '折光浅色行内代码应为暖棕 #9a5a2c')
  assert.equal(lightPaint.inlineCodeBg, 'rgb(243, 235, 225)', '折光浅色行内代码底色应经 --code-background 生效')

  // ---- 3. 切 body.vscode-dark 自动翻转「折光 · 暗金」----
  await page.evaluate(() => {
    document.body.classList.remove('vscode-light')
    document.body.classList.add('vscode-dark')
  })
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))

  const darkPaint = await page.evaluate(() => {
    const paint = window.collectThemePaint()
    const inlineCode = document.querySelector('.vsidian-inline-code')
    return {
      probe: paint?.editorTheme,
      inlineCodeColor: inlineCode ? getComputedStyle(inlineCode).color : null,
    }
  })
  assert.equal(darkPaint.probe?.id, 'refraction')
  assert.equal(darkPaint.probe?.backgroundColor, 'rgb(30, 28, 26)', '折光深色底色应为暖炭 #1e1c1a')
  assert.equal(darkPaint.probe?.color, 'rgb(232, 223, 212)', '折光深色正文应为米白 #e8dfd4')
  assert.equal(darkPaint.probe?.heading1Color, 'rgb(245, 196, 120)', '折光深色 H1 应为鎏金 #f5c478')
  assert.equal(darkPaint.inlineCodeColor, 'rgb(240, 182, 120)', '折光深色行内代码应为 #f0b678')

  // 阅读模式同源绘制（暗金）
  await page.evaluate(() => window.setThemeMode('reading'))
  await page.locator('.vsidian-reading-heading-1').first().waitFor()
  const readingDark = await page.evaluate(() => {
    const h1 = document.querySelector('.vsidian-reading-heading-1')
    const callout = document.querySelector('.vsidian-view-reading div.callout')
    return {
      h1Color: h1 ? getComputedStyle(h1).color : null,
      calloutRadius: callout ? getComputedStyle(callout).borderTopLeftRadius : null,
      calloutBorderLeft: callout ? getComputedStyle(callout).borderLeftWidth : null,
    }
  })
  assert.equal(readingDark.h1Color, 'rgb(245, 196, 120)', '阅读模式暗金 H1 应为 #f5c478')
  assert.equal(readingDark.calloutRadius, '12px', '阅读模式 Callout 圆角应为 12px')
  assert.equal(readingDark.calloutBorderLeft, '3px', '阅读模式 Callout 左彩条应经 --callout-border-width 呈 3px')

  // ---- 4. 用户 CSS 片段、文档裸 <style> 与组件容器隔离优先序 ----
  // 4a. 阅读模式下裸文档选择器（table th / code）须胜过内置折光零特异性精修规则
  const readingStyleTag = await page.addStyleTag({
    content: `
      table th { color: rgb(200, 10, 20); }
      code { color: rgb(10, 120, 40); }
    `,
  })
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  const readingOverride = await page.evaluate(() => {
    const th = document.querySelector('.vsidian-view-reading table th')
    const code = document.querySelector('.vsidian-view-reading :not(pre) > code')
    return {
      thColor: th ? getComputedStyle(th).color : null,
      codeColor: code ? getComputedStyle(code).color : null,
    }
  })
  assert.equal(readingOverride.thColor, 'rgb(200, 10, 20)', '裸 table th 文档样式须覆盖内置折光表头色')
  assert.equal(readingOverride.codeColor, 'rgb(10, 120, 40)', '裸 code 文档样式须覆盖内置折光行内代码前景色')
  await readingStyleTag.evaluate((el) => el.remove())

  // 4b. Live 模式下用户片段 :root 与 #app 公开变量（--h1-color / --code-background / --callout-radius / --callout-border-width）全胜
  await page.evaluate(() => window.setThemeMode('live'))
  await page.locator('.vsidian-header-1').first().waitFor()
  const snippetTag = await page.addStyleTag({
    content: `
      :root { --h1-color: rgb(12, 34, 56); --code-background: rgb(220, 230, 240); }
      #app { --callout-radius: 3px; --callout-border-width: 0px; }
    `,
  })
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
  const snippetOverride = await page.evaluate(() => {
    const paint = window.collectThemePaint()
    const callout = document.querySelector('.vsidian-callout-wrap.callout')
    const inlineCode = document.querySelector('.vsidian-inline-code')
    // 4c. 附加组件渲染容器 [data-vsidian-graphic-provider] 内的 .tok-keyword 不被折光染色
    const addonHost = document.createElement('div')
    addonHost.setAttribute('data-vsidian-graphic-provider', 'test.addon/custom')
    const tok = document.createElement('span')
    tok.className = 'tok-keyword'
    tok.textContent = 'const'
    addonHost.append(tok)
    document.body.append(addonHost)
    const addonTokColor = getComputedStyle(tok).color
    addonHost.remove()
    return {
      h1Color: paint?.editorTheme?.heading1Color,
      inlineCodeBg: inlineCode ? getComputedStyle(inlineCode).backgroundColor : null,
      calloutRadius: callout ? getComputedStyle(callout).borderTopLeftRadius : null,
      calloutBorderLeft: callout ? getComputedStyle(callout).borderLeftWidth : null,
      addonTokColor,
    }
  })
  assert.equal(snippetOverride.h1Color, 'rgb(12, 34, 56)', '用户片段 :root { --h1-color } 必须覆盖内置折光 H1 色')
  assert.equal(snippetOverride.inlineCodeBg, 'rgb(220, 230, 240)', '用户片段 :root { --code-background } 必须覆盖行内代码底色')
  assert.equal(snippetOverride.calloutRadius, '3px', '用户片段 #app { --callout-radius } 必须覆盖内置折光圆角')
  assert.equal(snippetOverride.calloutBorderLeft, '0px', '用户片段 #app { --callout-border-width: 0px } 必须完全关闭 Callout 左彩条与边框')
  assert.notEqual(snippetOverride.addonTokColor, 'rgb(232, 156, 107)', '折光 .tok-* 不得串染附加组件渲染容器内部')
  await snippetTag.evaluate((el) => el.remove())

  // ---- 5. 切回 default 恢复宿主基线 ----
  await page.evaluate(() => {
    document.body.classList.remove('vscode-dark')
    document.body.classList.add('vscode-light')
    window.pushSettings({ 'appearance.editorTheme': 'default' }, true)
  })
  await page.waitForFunction(() => document.body.getAttribute('data-vsidian-editor-theme') === null)
  const restored = await page.evaluate(() => window.collectThemePaint())
  assert.equal(restored?.editorTheme?.id, 'default')
  assert.equal(restored?.editorTheme?.backgroundColor, 'rgb(255, 255, 255)', '切回 default 后背景应恢复宿主白底')
  assert.equal(restored?.editorTheme?.heading1Color, 'rgb(31, 31, 31)', '切回 default 后 H1 应恢复宿主前景')

  // 字体、间距、配色独立层叠：根变量、阅读别名、局部规则和主题分别冲突。
  const customStyles = {
    'appearance.font.family': 'Georgia, serif', 'appearance.font.size': 20,
    'appearance.spacing.lineHeight': 1.8, 'appearance.spacing.letterSpacing': 1.2,
    'appearance.colors.primary': '#126789', 'appearance.colors.secondary': '#854392',
  }
  const setStyles = async values => page.evaluate(v => window.pushSettings(v, true), values)
  const typographyPaint = async mode => {
    await page.evaluate(m => window.setThemeMode(m), mode)
    await page.locator(mode === 'live' ? '.vsidian-header-3' : '.vsidian-reading-heading-3').first().waitFor()
    return page.evaluate(m => {
      const live = m === 'live'
      const style = selector => getComputedStyle(document.querySelector(selector))
      const body = style(live ? '.cm-scroller' : '.vsidian-view-reading')
      return {
        family: body.fontFamily, size: body.fontSize, height: body.lineHeight, tracking: body.letterSpacing,
        h1: window.collectThemePaint().editorTheme.heading1Color,
        h3: style(live ? '.vsidian-header-3' : '.vsidian-reading-heading-3').color,
        link: style(live ? '.vsidian-link' : '.vsidian-view-reading a').color,
      }
    }, mode)
  }
  const scaleSettings = {
    'appearance.font.size': 20, 'appearance.scale.h1': 1, 'appearance.scale.h3': 1.67,
    'appearance.scale.inlineCode': 0.8, 'appearance.scale.codeBlock': 0.93,
    'appearance.scale.quote': 1.2, 'appearance.scale.table': 0.9,
    'appearance.scale.list': 1.15, 'appearance.scale.footnote': 0.7,
  }
  for (const mode of ['live', 'reading']) {
    await setStyles(scaleSettings)
    await typographyPaint(mode)
    const selectors = mode === 'live'
      ? ['.vsidian-header-1', '.vsidian-header-3', '.vsidian-inline-code', '.vsidian-code-line',
        '.vsidian-quote-line:has(.vsidian-inline-code)', '.vsidian-quote-line .vsidian-inline-code',
        '.vsidian-table-line', '.vsidian-list-line', '.vsidian-footnote-definition']
      : ['.vsidian-reading-heading-1 h1', '.vsidian-reading-heading-3 h3', '.vsidian-reading-block p code',
        '.vsidian-reading-code-block pre code', 'blockquote:has(code)', 'blockquote code',
        '.vsidian-reading-block table td', '.vsidian-reading-block ul li', '.vsidian-footnotes li']
    const pixels = async () => page.evaluate(list => list.map(selector => {
      const elements = [...document.querySelectorAll(selector)].filter(el => el.getClientRects().length)
      return [...new Set(elements.map(el => Number.parseFloat(getComputedStyle(el).fontSize)))]
    }), selectors)
    assert.deepEqual(await pixels(), [[20], [33.4], [16], [18.6], [24], [16], [18], [23], [14]], mode)
    await setStyles({ ...scaleSettings, 'appearance.font.size': 16 })
    assert.deepEqual(await pixels(), [[16], [26.72], [12.8], [14.88], [19.2], [12.8], [14.4], [18.4], [11.2]], mode)
    await setStyles({ 'appearance.font.size': 20 })
    assert.deepEqual((await pixels())[0], [31], '自动恢复原始标题级差')
    assert.deepEqual((await pixels()).at(-1), [18], '自动脚注正文两态统一为 0.9 倍')
    const low = { ...scaleSettings, 'appearance.font.priority': 'fallback' }
    await setStyles(low)
    assert.deepEqual(await pixels(), [[20], [33.4], [16], [18.6], [24], [16], [18], [23], [14]], '无主题覆盖时低优先级也要生效')
    await setStyles({ ...low, 'appearance.editorTheme': 'ricepaper' })
    assert.deepEqual((await pixels())[0], [32.4], '主题优先时取宣纸主题的 18px × 1.8')
    await setStyles({ ...scaleSettings, 'appearance.editorTheme': 'ricepaper' })
    assert.deepEqual((await pixels())[0], [20], '自定义优先：显式 1 倍覆盖主题标题')
    await setStyles({ 'appearance.editorTheme': 'default' })
  }
  // 相对单位只能在正文根上解析一次，既不能重放在嵌套元素上，也不能改坏自动脚注。
  for (const mode of ['live', 'reading']) {
    for (const relative of ['125%', '1.25em']) {
      const snippet = await page.addStyleTag({ content: mode === 'live'
        ? `#app { --vsidian-content-font-size: ${relative} }` : `:root { --font-text-size: ${relative} }` })
      await setStyles({})
      const { size } = await typographyPaint(mode)
      const rootSize = parseFloat(size)
      const actual = css => page.locator(css).first().evaluate(el => parseFloat(getComputedStyle(el).fontSize))
      const footnote = mode === 'live' ? '.vsidian-footnote-definition' : '.vsidian-footnotes li'
      assert.equal(await actual(footnote), rootSize * 0.9, mode + ' 自动脚注 ' + relative)
      await setStyles({ 'appearance.scale.quote': 1.2, 'appearance.scale.inlineCode': 0.8 })
      assert.equal(await actual(mode === 'live' ? '.vsidian-quote-line .vsidian-inline-code' : 'blockquote code'),
        rootSize * 0.8, mode + ' 引用内代码 ' + relative)
      await snippet.evaluate(el => el.remove())
    }
  }
  // 同一 Live 行会同时带外层容器和内层语法类；阅读嵌套围栏关卡片后不再有卡片外壳。
  const nested = await browser.newPage({ viewport: { width: 960, height: 1000 } })
  nested.on('pageerror', error => errors.push(error.message))
  await nested.setContent('<body class="vscode-light"><div id="app"></div></body>')
  await nested.addStyleTag({ content: HOST_LIGHT_VARS })
  await nested.addStyleTag({ path: path.join(outdir, 'editorThemes.css') })
  await nested.addScriptTag({ path: path.join(outdir, 'editorThemes.js') })
  await nested.evaluate(() => window.initThemeDoc([
    'Intro', '', '> ## Quote heading', '>', '> ~~~js', '> quoteCode', '> ~~~', '',
    '- ## List heading', '', '  ~~~js', '  listCode', '  ~~~', '',
    '- List parent', '  > Quote inside list', '  > - Deep list', '  >   > Deep quote', '',
    '> - List inside quote',
  ].join('\n')))
  const nestedSizes = {}
  for (const priority of ['override', 'fallback']) for (const card of [true, false]) {
    const values = { ...scaleSettings, 'appearance.font.priority': priority, 'appearance.scale.h2': 1.6,
      'appearance.scale.codeBlock': 0.8, 'codeblock.card': card }
    await nested.evaluate(v => window.pushSettings(v, true), values)
    for (const mode of ['live', 'reading']) {
      await nested.evaluate(m => window.setThemeMode(m), mode)
      const selector = mode === 'live' ? '.vsidian-code-line' : '.vsidian-reading-block pre code'
      await nested.locator(selector).filter({ hasText: 'listCode' }).first().waitFor()
      nestedSizes[`${priority}/${mode}/${card}`] = await nested.evaluate(({ selector, mode }) => {
        const px = (css, text) => {
          const el = [...document.querySelectorAll(css)].find(node => node.getClientRects().length && node.textContent.includes(text))
          return el && parseFloat(getComputedStyle(el).fontSize)
        }
        const heading = mode === 'live' ? '.vsidian-header-2' : '.vsidian-reading-block h2'
        return [px(selector, 'quoteCode'), px(selector, 'listCode'), px(heading, 'Quote heading'), px(heading, 'List heading')]
      }, { selector, mode })
    }
  }
  const containerCases = [
    [{ 'appearance.scale.list': 0.7, 'appearance.scale.quote': 1.5 }, [30, 14, 30, 14]],
    [{ 'appearance.scale.list': 0.7 }, [14, 14, 14, 14]],
    [{ 'appearance.scale.quote': 1.5 }, [30, 30, 30, 30]],
  ]
  for (const priority of ['override', 'fallback']) for (const [scales, expected] of containerCases) {
    await nested.evaluate(v => window.pushSettings(v, true), {
      'appearance.font.size': 20, 'appearance.font.priority': priority, ...scales,
    })
    for (const mode of ['live', 'reading']) {
      await nested.evaluate(m => window.setThemeMode(m), mode)
      const root = nested.locator(mode === 'live' ? '.vsidian-view-live .cm-content' : '.vsidian-view-reading')
      await root.getByText('List inside quote', { exact: false }).first().waitFor()
      const actual = await root.evaluate(el => {
        const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
        const nodes = []
        while (walker.nextNode()) nodes.push(walker.currentNode)
        return ['Quote inside list', 'Deep list', 'Deep quote', 'List inside quote'].map(text => {
          const hit = nodes.find(node => node.textContent.includes(text))
          return hit && parseFloat(getComputedStyle(hit.parentElement).fontSize)
        })
      })
      assert.deepEqual(actual, expected, `${mode} / ${priority}：嵌套列表和引用采用最内层已设置的倍率`)
    }
  }
  await nested.close()
  assert.deepEqual(nestedSizes, Object.fromEntries(Object.keys(nestedSizes).map(key => [key, [16, 16, 32, 32]])),
    '嵌套围栏与标题的字号按正文基准计算，不受外层倍率或代码卡片开关影响')
  const chosen = {
    family: 'Georgia, serif', size: '20px', height: '36px', tracking: '1.2px',
    h1: 'rgb(18, 103, 137)', h3: 'rgb(133, 67, 146)', link: 'rgb(18, 103, 137)',
  }
  const fallback = {
    ...customStyles, 'appearance.font.priority': 'fallback', 'appearance.spacing.priority': 'fallback',
    'appearance.colors.priority': 'fallback',
  }
  await setStyles(fallback)
  assert.deepEqual(await typographyPaint('live'), chosen, '主题与片段未指定时使用自定义值')
  const conflict = await page.addStyleTag({ content: `
    #app { --vsidian-content-font-family: monospace; --vsidian-content-font-size: 15px;
      --vsidian-content-line-height: 2; --vsidian-heading-color-3: #112233; }
    :root { --font-text-size: 18px; --line-height-normal: 2.5; }
    #app .cm-editor .cm-scroller, #app .vsidian-view-reading { letter-spacing: 2px; }
    #app .cm-editor .cm-scroller .vsidian-link, #app .vsidian-view-reading .vsidian-reading-block a { color: #abcdef; }
  ` })
  for (const mode of ['reading', 'live']) {
    const theme = { 'appearance.editorTheme': 'refraction' }
    await setStyles({ ...customStyles, ...theme })
    assert.deepEqual(await typographyPaint(mode), chosen)
    await setStyles({ ...customStyles, ...theme, 'appearance.spacing.priority': 'fallback' })
    assert.deepEqual(await typographyPaint(mode), { ...chosen, height: mode === 'live' ? '40px' : '50px', tracking: '2px' })
    await setStyles({ ...fallback, ...theme })
    assert.deepEqual(await typographyPaint(mode), {
      family: 'monospace', size: mode === 'live' ? '15px' : '18px',
      height: mode === 'live' ? '30px' : '45px', tracking: '2px',
      h1: 'rgb(58, 36, 22)', h3: 'rgb(17, 34, 51)', link: 'rgb(171, 205, 239)',
    })
  }
  await conflict.evaluate(el => el.remove())
  const localCss = await page.addStyleTag({ content: `
    .cm-content, .cm-line, .markdown-preview-view p {
      font-family: monospace !important; font-size: 12px !important;
      line-height: 2 !important; letter-spacing: 3px !important;
    }` })
  for (const mode of ['live', 'reading']) {
    const textPaint = async values => {
      await setStyles(values)
      await typographyPaint(mode)
      return page.locator(mode === 'live' ? '.cm-line:has(.vsidian-link)' : '.vsidian-view-reading p:has(a)').first()
        .evaluate(el => {
          const style = getComputedStyle(el)
          return [style.fontFamily, style.fontSize, style.lineHeight, style.letterSpacing]
        })
    }
    assert.deepEqual(await textPaint(fallback), ['monospace', '12px', '24px', '3px'])
    assert.deepEqual(await textPaint(customStyles), ['Georgia, serif', '20px', '36px', '1.2px'])
  }
  await localCss.evaluate(el => el.remove())
  // 标题与代码不串色、不串字体；实测最终文字而非根变量。
  const faceSettings = { 'appearance.font.family': 'Georgia, serif',
    'appearance.font.headingFamily': 'Arial', 'appearance.font.codeFamily': 'Consolas, monospace' }
  const fonts = async (mode, settings) => {
    await setStyles(settings)
    await typographyPaint(mode)
    const selectors = mode === 'live'
      ? ['.cm-line:has(.vsidian-link)', '.vsidian-header-1', '.vsidian-header-3', '.vsidian-inline-code', '.vsidian-code-line']
      : ['.vsidian-reading-block p:has(a)', '.vsidian-reading-heading-1 h1', '.vsidian-reading-heading-3 h3',
        '.vsidian-reading-block p code', '.vsidian-reading-code-block pre code']
    return Promise.all(selectors.map(selector => page.locator(selector).first().evaluate(el => getComputedStyle(el).fontFamily)))
  }
  for (const mode of ['live', 'reading']) {
    const original = await fonts(mode, { 'appearance.font.family': 'Georgia, serif' })
    assert.deepEqual(original.slice(0, 3), ['Georgia, serif', 'Georgia, serif', 'Georgia, serif'])
    const applied = ['Georgia, serif', 'Arial', 'Arial', 'Consolas, monospace', 'Consolas, monospace']
    assert.deepEqual(await fonts(mode, faceSettings), applied)
    const preferCss = { ...faceSettings, 'appearance.font.priority': 'fallback' }
    assert.deepEqual(await fonts(mode, preferCss), applied)
    const fontConflict = await page.addStyleTag({ content: `
      .vsidian-header-1, .vsidian-reading-heading-1 h1 { font-family: Verdana !important }
      .vsidian-inline-code, .vsidian-code-line, .vsidian-reading-block code { font-family: Courier !important }
    ` })
    assert.deepEqual(await fonts(mode, preferCss), ['Georgia, serif', 'Verdana', 'Arial', 'Courier', 'Courier'])
    assert.deepEqual(await fonts(mode, faceSettings), applied)
    await fontConflict.evaluate(el => el.remove())
    assert.deepEqual(await fonts(mode, { ...faceSettings, 'appearance.font.headingFamily': '', 'appearance.font.codeFamily': '' }), original)
  }
  await setStyles({})
  const reset = await typographyPaint('live')
  assert.equal(reset.h1, restored.editorTheme.heading1Color)
  assert.equal(reset.tracking, 'normal')
  assert.notEqual(reset.family, chosen.family)

  // ---- 6. 真实 YAML 属性浮层主按钮（保存 + 确认保存）WCAG 2.2 对比度回归（vsidianPR812-001）----
  // 覆盖：暖纸 / 暗金 / 高对比浅色 / 高对比深色 / Default 控制组，实测普通态与悬停态 ≥ 4.5:1
  // color-mix(in srgb, …) 的计算色以 0–1 小数返回，计算前不取整。
  const parseRgb = (cssColor) => {
    const srgb = /^color\(srgb ([^ ]+) ([^ ]+) ([^ ]+)\)$/.exec(cssColor)
    if (srgb) {
      const channels = srgb.slice(1).map(Number)
      assert.ok(channels.every(c => c >= 0 && c <= 1), `无效 sRGB 色值: ${cssColor}`)
      return channels.map(c => c * 255)
    }
    const m = /^rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(cssColor)
    assert.ok(m, `无法解析计算色值: ${cssColor}`)
    return [Number(m[1]), Number(m[2]), Number(m[3])]
  }
  const contrastRatio = (fgCss, bgCss) => {
    const lum = (css) => {
      const [r, g, b] = parseRgb(css).map((v) => {
        const c = v / 255
        return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    const l1 = lum(fgCss)
    const l2 = lum(bgCss)
    return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05)
  }
  const measureButtonContrast = async (selector) => {
    const locator = page.locator(selector)
    await locator.waitFor({ state: 'visible' })
    assert.equal(await locator.isEnabled(), true, `${selector} 应处于可用态`)
    // 先移开指针采样普通态
    await page.mouse.move(4, 4)
    const normal = await locator.evaluate((el) => {
      const s = getComputedStyle(el)
      return { color: s.color, bg: s.backgroundColor }
    })
    await locator.hover()
    const hovered = await locator.evaluate((el) => {
      const s = getComputedStyle(el)
      return { color: s.color, bg: s.backgroundColor }
    })
    return {
      normal,
      hovered,
      normalRatio: contrastRatio(normal.color, normal.bg),
      hoverRatio: contrastRatio(hovered.color, hovered.bg),
    }
  }

  // ---- 6. 排版主题的两视图与用户片段优先级 ----
  // 浮窗直接挂在 #app，不能依赖主 Live 容器继承字重和字距。
  const hover = await browser.newPage()
  hover.on('pageerror', (error) => errors.push(error.message))
  await hover.setContent('<html lang="zh-CN"><body class="vscode-light"><div id="app"></div></body></html>')
  await hover.addStyleTag({ content: HOST_LIGHT_VARS })
  await hover.addStyleTag({ path: path.join(outdir, 'editorThemes.css') })
  await hover.addScriptTag({ path: path.join(outdir, 'hoverLive.js') })
  await hover.evaluate(() => {
    window.initHoverLiveDoc('参阅 [[目标笔记]]。', 'live')
    window.applyHoverLiveSettings({ 'hover.liveDirect': true, 'appearance.editorTheme': 'signal' })
  })
  await hover.locator('.vsidian-wikilink').first().waitFor()
  await hover.evaluate(() => window.hoverPtr('live-wikilink', 'enter'))
  await hover.click('.vsidian-hover-popup-mode')
  const popup = hover.locator('.vsidian-hover-popup-live .cm-content')
  await popup.waitFor()
  const typography = el => {
    const { fontFamily, fontSize, fontWeight, lineHeight, letterSpacing } = getComputedStyle(el)
    return { fontFamily, fontSize, fontWeight, lineHeight, letterSpacing }
  }
  const parentText = await hover.locator('.vsidian-view-live .cm-content').evaluate(typography)
  assert.equal(parentText.fontWeight, '550', '信号主文应取得主题字重')
  assert.deepEqual(await popup.evaluate(typography), parentText, '悬停笔记内的 Live 排版应与主文一致')
  await hover.close()

  // 观察段落、语义标题和行内内容本身，而非只检查根节点是否声明了变量。
  const readTypesetting = (mode) => page.evaluate((mode) => {
    const live = mode === 'live'
    const root = document.querySelector('.vsidian-view-' + mode)
    const strong = root.querySelector(live ? '.vsidian-strong' : '.vsidian-reading-paragraph strong')
    const line = strong.closest(live ? '.cm-line' : 'p')
    const font = (el) => {
      const s = getComputedStyle(el)
      return {
        family: s.fontFamily, size: parseFloat(s.fontSize), weight: Number(s.fontWeight),
        line: parseFloat(s.lineHeight), tracking: s.letterSpacing, ink: s.color,
      }
    }
    const heading = (lv) => root.querySelector(live ? '.vsidian-header-' + lv : '.vsidian-reading-heading-' + lv + ' h' + lv)
    const h1 = heading(1)
    const h1Block = h1.closest(live ? '.cm-line' : '.vsidian-reading-block')
    const code = line.querySelector(live ? '.vsidian-inline-code' : 'code')
    const mark = line.querySelector(live ? '.vsidian-highlight' : 'mark')
    const markedLink = mark.querySelector(live ? '.vsidian-link' : 'a')
    // 用浏览器将半透明高亮叠到实际纸色上，不能把未混合的荧光笔颜色当作底色。
    const ctx = document.createElement('canvas').getContext('2d')
    for (const layer of [document.body, mark, markedLink]) {
      ctx.fillStyle = getComputedStyle(layer).backgroundColor
      ctx.fillRect(0, 0, 1, 1)
    }
    const [r, g, b] = ctx.getImageData(0, 0, 1, 1).data
    return {
      id: document.body.dataset.vsidianEditorTheme,
      paper: getComputedStyle(document.body).backgroundColor,
      body: font(line), headings: [1, 2, 3].map(lv => font(heading(lv))),
      ornament: getComputedStyle(h1Block).backgroundImage,
      strong: font(strong).weight,
      strongMark: getComputedStyle(strong).backgroundImage,
      emphasis: getComputedStyle(line.querySelector(live ? '.vsidian-emphasis' : 'em')).fontStyle,
      mono: font(code).family, codeBg: getComputedStyle(code).backgroundColor,
      link: font(line.querySelector(live ? '.vsidian-link' : 'a')).ink,
      markedLink: font(markedLink).ink, markedPaper: `rgb(${r}, ${g}, ${b})`,
      visible: line.getBoundingClientRect().height > 0 && h1.getBoundingClientRect().width > 0,
    }
  }, mode)
  const sizes = {
    ricepaper: 18, gazette: 16, blueprint: 15, herbarium: 17, signal: 16,
    sonata: 18, carbon: 16, sorbet: 17, transit: 15, letterpress: 19,
  }
  // 内置排版主题明确指定了三类字体、字号和行距。两种优先级都要测实际文字。
  for (const mode of ['live', 'reading']) {
    const blueprint = { 'appearance.editorTheme': 'blueprint' }
    await setStyles(blueprint)
    await typographyPaint(mode)
    const themed = await readTypesetting(mode)
    await setStyles({ ...fallback, ...faceSettings, ...blueprint })
    assert.deepEqual(await readTypesetting(mode), themed, mode + ' CSS / 主题优先应保留蓝晒排版与配色')
    await setStyles({ ...customStyles, ...faceSettings, ...blueprint })
    const manual = await readTypesetting(mode)
    assert.equal(manual.body.family, 'Georgia, serif')
    assert.equal(manual.body.size, 20)
    assert.equal(manual.body.line, 36)
    assert.equal(manual.body.tracking, '1.2px')
    assert.equal(manual.headings[0].family, 'Arial')
    assert.equal(manual.headings[0].ink, chosen.h1)
    assert.equal(manual.headings[2].ink, chosen.h3)
    assert.equal(manual.mono, 'Consolas, monospace')
    assert.equal(manual.link, chosen.link)
  }
  await setStyles({})
  await typographyPaint('live')
  const baseline = await readTypesetting('live')
  const bodyStyles = new Set()
  const bodyFamilies = new Set()
  const bodyWeights = new Set()
  const bodyTracking = new Set()
  for (const [theme, size] of Object.entries(sizes)) {
    let light
    for (const polarity of ['vscode-light', 'vscode-dark']) {
      await page.evaluate(({ theme, polarity }) => {
        document.body.className = polarity
        window.pushSettings({ 'appearance.editorTheme': theme }, true)
      }, { theme, polarity })
      const label = theme + ' ' + polarity
      const live = await readTypesetting('live')
      assert.equal(live.id, theme, label)
      assert.equal(live.body.size, size, label)
      assert.ok(live.visible && live.body.line >= size * 1.4, label)
      assert.ok(contrastRatio(live.body.ink, live.paper) >= 7, label + ' 正文对比度')
      assert.ok(contrastRatio(live.link, live.paper) >= 4.5, label + ' 链接对比度')
      assert.notEqual(live.markedPaper, live.paper, label + ' 高亮底色应可见')
      const markedRatio = contrastRatio(live.markedLink, live.markedPaper)
      assert.ok(markedRatio >= 4.5, `${label} 高亮内链接对比度 ${markedRatio.toFixed(2)}:1`)
      const [h1, h2, h3] = live.headings
      assert.ok(h1.size > h2.size && h2.size > h3.size && h3.size > size, label + ' 标题级差')
      assert.notEqual(live.ornament, 'none', label + ' 章题签名')
      assert.ok(h1.weight >= live.body.weight && live.strong > live.body.weight, label + ' 字重')
      if (theme === 'signal') {
        // 中文字体没有中间字重时，正文和粗体可能映射到同一字面。
        assert.notEqual(live.strongMark, 'none', label + ' 粗体须保留独立的信号标记')
      }
      assert.equal(live.emphasis, 'italic', label)
      assert.match(live.mono, /monospace/, label)
      assert.notEqual(live.codeBg, live.paper, label)
      if (polarity === 'vscode-light') {
        light = live
        bodyStyles.add([live.body.family, live.body.size, live.body.weight, live.body.line, live.body.tracking].join('|'))
        bodyFamilies.add(live.body.family)
        bodyWeights.add(live.body.weight)
        bodyTracking.add(live.body.tracking)
        await page.evaluate(() => document.body.classList.add('vscode-high-contrast'))
        assert.equal((await readTypesetting('live')).paper, live.paper, label + ' 高对比浅色')
        await page.evaluate(() => document.body.classList.remove('vscode-high-contrast'))
      } else {
        assert.notEqual(live.paper, light.paper, label + ' 底纸须翻转')
      }
      await page.evaluate(() => window.setThemeMode('reading'))
      await page.locator('.vsidian-reading-heading-1').first().waitFor()
      assert.deepEqual(await readTypesetting('reading'), live, label + ' 两模式正文、标题和富文本应一致')
      await page.evaluate(() => window.setThemeMode('live'))
      await page.locator('.vsidian-header-1').first().waitFor()
    }
  }
  assert.equal(bodyStyles.size, 10, '十种不同的正文排版（不含颜色）')
  assert.equal(bodyFamilies.size, 10, '每款主题均有独立的中英文字体栈')
  assert.ok(bodyWeights.size >= 3 && bodyTracking.size >= 3, '不同主题须应用不同字重与字距')
  await page.evaluate(() => document.documentElement.style.setProperty('--vscode-editor-font-size', '20px'))
  assert.equal((await readTypesetting('live')).body.size, sizes.letterpress + 6)
  const typographySnippet = await page.addStyleTag({
    content: '#app { --vsidian-content-font-family: serif; --vsidian-content-font-size: 22px; --vsidian-content-line-height: 2; }',
  })
  const custom = (await readTypesetting('live')).body
  assert.deepEqual([custom.family, custom.size, custom.line], ['serif', 22, 44])
  await typographySnippet.evaluate(el => el.remove())
  await page.evaluate(() => {
    document.documentElement.style.removeProperty('--vscode-editor-font-size')
    document.body.className = 'vscode-light'
    window.pushSettings({ 'appearance.editorTheme': 'default' }, true)
  })
  assert.deepEqual(await readTypesetting('live'), baseline, '停用排版主题后完整恢复基线')

  // ---- 7. YAML 属性浮层的保存与确认保存按钮（vsidianPR812-001）：普通态和悬停态 ≥ 4.5:1 ----
  // 打开 YAML 属性浮层并修改草稿使「保存」按钮启用（不保存回文档）
  await page.locator('button.vsidian-fm-edit').click()
  const fmPopover = page.locator('.vsidian-fm-popover')
  await fmPopover.waitFor({ state: 'visible' })
  await fmPopover.locator('.vsidian-fm-pop-source .cm-content').click()
  await page.keyboard.type('x')
  await page.waitForFunction(() => {
    const btn = document.querySelector('.vsidian-fm-pop-save')
    return btn !== null && !btn.disabled
  })

  const matrix = [
    { label: 'Default 控制组（浅色宿主蓝）', theme: 'default', classes: ['vscode-light'], expectBg: 'rgb(0, 90, 158)', expectHoverBg: 'rgb(0, 69, 120)' },
    { label: '折光 · 暖纸（vscode-light）', theme: 'refraction', classes: ['vscode-light'] },
    { label: '折光 · 高对比浅色（vscode-light + vscode-high-contrast）', theme: 'refraction', classes: ['vscode-light', 'vscode-high-contrast'] },
    { label: '折光 · 暗金（vscode-dark）', theme: 'refraction', classes: ['vscode-dark'] },
    { label: '折光 · 高对比深色（vscode-high-contrast）', theme: 'refraction', classes: ['vscode-high-contrast'] },
    ...Object.keys(sizes).flatMap(theme => ['vscode-light', 'vscode-dark'].map(polarity => ({
      label: theme + ' ' + polarity, theme, classes: [polarity],
    }))),
  ]
  for (const row of matrix) {
    await page.evaluate(({ theme, classes }) => {
      document.body.className = classes.join(' ')
      window.pushSettings({ 'appearance.editorTheme': theme }, true)
    }, row)
    await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))))
    const saveMetrics = await measureButtonContrast('.vsidian-fm-pop-footer .vsidian-fm-pop-save')
    assert.ok(saveMetrics.normalRatio >= 4.5,
      `${row.label} YAML 保存按钮普通态对比度不足 4.5:1：${saveMetrics.normalRatio.toFixed(2)}:1（${saveMetrics.normal.color} on ${saveMetrics.normal.bg}）`)
    assert.ok(saveMetrics.hoverRatio >= 4.5,
      `${row.label} YAML 保存按钮悬停态对比度不足 4.5:1：${saveMetrics.hoverRatio.toFixed(2)}:1（${saveMetrics.hovered.color} on ${saveMetrics.hovered.bg}）`)
    if (row.expectBg) {
      assert.equal(saveMetrics.normal.bg, row.expectBg, `${row.label} 应由宿主接管按钮底色`)
      assert.equal(saveMetrics.hovered.bg, row.expectHoverBg, `${row.label} 应由宿主接管悬停底色`)
    }
    // 弹出确认关闭保护，同测确认框主按钮（.vsidian-fm-pop-confirm-save）
    await page.keyboard.press('Escape')
    const confirmMetrics = await measureButtonContrast('.vsidian-fm-pop-confirm .vsidian-fm-pop-confirm-save')
    assert.ok(confirmMetrics.normalRatio >= 4.5,
      `${row.label} 确认保存按钮普通态对比度不足 4.5:1：${confirmMetrics.normalRatio.toFixed(2)}:1`)
    assert.ok(confirmMetrics.hoverRatio >= 4.5,
      `${row.label} 确认保存按钮悬停态对比度不足 4.5:1：${confirmMetrics.hoverRatio.toFixed(2)}:1`)
    await page.keyboard.press('Escape')
    await page.locator('.vsidian-fm-pop-confirm').waitFor({ state: 'hidden' })
  }

  assert.deepEqual(errors, [], '无页面运行时错误')
  console.log('[editorThemes][PASS] 折光与 10 套排版主题明暗双态、两视图、正文与主按钮对比度、片段优先级与基线恢复')
} finally {
  await browser.close()
}
