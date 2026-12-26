// 大纲右键菜单的原生浏览器回归（#69）：真实布局（Chromium）下用真实右键、
// hover 与键盘验证——菜单浮层真实绘制与定位（不遮挡目标条目、右缘不越界）、
// 级联子菜单 :hover 展开、Esc 关闭、重命名 Enter 真实键盘链路、删除整控制
// 域后的文档文本对拍。与 outlineCollapse.mjs 同装配模式。
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build, artifactPath, chromium } from './runtime.mjs'
import { buildZhLocaleIsland } from './localeIsland.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const bundle = artifactPath(root, 'outlineMenu/outlineMenu.js')
await build({ entryPoints: [path.join(root, 'test/browser/outlineMenuFixture.ts')],
  bundle: true, outfile: bundle, format: 'iife',
  loader: { '.svg': 'dataurl' } })

// 样例：0 主(H1) 1 Alpha(H2) 2 Alpha子(H3) 3 Beta(H2) 4 Beta深(H4 跨级) 5 第二顶(H1)
const DOC = [
  '# 主标题',
  '主标题内容',
  '## Alpha',
  'Alpha 内容',
  '### Alpha 子',
  '子内容',
  '## Beta',
  'Beta 内容',
  '#### Beta 深',
  '深内容',
  '# 第二顶',
  '内容',
].join('\n')

// #94：菜单文案经 t() 取词（无岛回退键名会改变菜单测宽与定位）——注入岛
const { islandHtml } = await buildZhLocaleIsland(root)
const browser = await chromium.launch({ headless: true,
  channel: process.env.VSIDIAN_TEST_BROWSER_CHANNEL || undefined })
let passed = 0
try {
  const page = await browser.newPage({ viewport: { width: 1000, height: 560 } })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  await page.setContent(`${islandHtml}<div id="app"></div>`)
  await page.addStyleTag({ content: 'html, body { margin: 0; height: 100%; }' })
  await page.addStyleTag({ path: bundle.replace(/\.js$/, '.css') })
  await page.addScriptTag({ path: bundle })
  await page.evaluate((text) => window.initMenu(text), DOC)
  await page.evaluate(() => window.controller.handleHostMessage({ kind: 'sidebar.test.click' }))
  await page.locator('.vsidian-outline-item').first().waitFor()
  await page.waitForFunction(() => document.querySelector('.vsidian-sidebar').getBoundingClientRect().width >= 279)
  const item = (n) => page.locator('.vsidian-outline-item').nth(n)
  const action = command => page.locator(`.vsidian-outline-menu button[data-vsidian-command="${command}"]`)
  const hit = el => {
    const r = el.getBoundingClientRect()
    return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2))
  }

  // ---- 场景 A：真实右键弹出菜单 + 绘制与定位（不遮挡目标、右缘不越界） ----
  await item(1).click({ button: 'right', position: { x: 80, y: 8 } })
  let state = await page.evaluate(() => window.readMenu())
  assert.ok(state.menuRect, '右键后菜单应有布局盒（真实绘制）')
  assert.ok(state.menuRect.width > 100 && state.menuRect.height > 80,
    `菜单应有实质尺寸（实际 ${state.menuRect.width}x${state.menuRect.height}）`)
  assert.ok(state.commands.includes('delete') && state.commands.includes('copyLink') && state.commands.includes('rename'),
    `菜单应含全部命令（实际 ${JSON.stringify(state.commands)}）`)
  // 不遮挡目标：菜单顶边在目标条目底边之下（让位语义）
  const item1Box = await item(1).boundingBox()
  assert.ok(item1Box, '目标条目应有布局盒')
  assert.ok(state.menuRect.y >= item1Box.y + item1Box.height - 1,
    `菜单应让位到条目下方不遮挡目标（menu.y=${state.menuRect.y} 条目 bottom=${item1Box.y + item1Box.height}）`)
  // 右缘不越界：菜单右边缘不超过侧栏右缘
  assert.ok(state.menuRect.right <= state.sidebarRect.right,
    `菜单不得越出侧栏右缘（menu.right=${state.menuRect.x + state.menuRect.width} sidebar.right=${state.sidebarRect.x + state.sidebarRect.width}）`)
  // 浏览器原生菜单被拦截（preventDefault 后无默认上下文菜单——以默认动作取消为准）
  passed++
  console.log('[菜单回归][PASS] 真实右键弹出菜单：绘制、让位不遮挡、右缘 clamp')

  // ---- 场景 B：hover 级联子菜单展开（:hover 显隐唯一开关）+ 右置翻转矩阵
  // （侧栏恒在视口右缘：#53 右侧栏布局，父项宿主右缘贴侧栏右缘 = 屏幕右缘，
  // 子菜单右放必溢出 → 装配期应全部翻左，展开后右边界不溢出视口） ----
  const subBefore = await page.evaluate(() => window.readMenu().submenuDisplay)
  assert.ok(subBefore.every((d) => d === 'none'), `子菜单默认应隐藏（实际 ${JSON.stringify(subBefore)}）`)
  const flipBefore = await page.evaluate(() => window.readMenu().submenus)
  assert.ok(flipBefore.length > 0, '前置：大纲菜单应含级联子菜单（copy/level 两处）')
  assert.ok(flipBefore.every((s) => s.flipped),
    `侧栏右置时全部子菜单应装配期翻左（实际 ${JSON.stringify(flipBefore.map((s) => s.flipped))}）`)
  await page.locator('.vsidian-outline-menu button[data-vsidian-command="copy"]').hover()
  await page.waitForTimeout(80)
  state = await page.evaluate(() => window.readMenu())
  assert.ok(state.submenuDisplay.some((d) => d === 'block'),
    `hover 复制父项后子菜单应展开（实际 ${JSON.stringify(state.submenuDisplay)}）`)
  const openedSub = state.submenus.find((s) => s.display === 'block')
  assert.ok(openedSub, '翻转断言前置：应有展开的子菜单')
  const viewportWidth = 1000
  assert.ok(openedSub.rect.right <= viewportWidth + 1,
    `翻转后子菜单右边界不得溢出视口（实际 right=${openedSub.rect.right}）`)
  assert.ok(openedSub.rect.left >= -1,
    `翻转后子菜单不得溢出视口左缘（实际 left=${openedSub.rect.left}）`)
  assert.ok(openedSub.parentRect && openedSub.rect.right <= openedSub.parentRect.left + 2,
    `翻转子菜单应落在父项宿主左侧（实际 submenu.right=${openedSub.rect.right} parent.left=${openedSub.parentRect && openedSub.parentRect.left}）`)
  assert.ok(await action('copyHeading').evaluate(hit), '左翻的复制子菜单不能被侧栏裁掉')
  passed++
  console.log('[菜单回归][PASS] hover 级联子菜单：默认隐藏、悬停展开、右置全部翻左不溢出')

  // ---- 场景 C：子菜单真实点击复制标题（剪贴板桥出站 plainText） ----
  await page.locator('.vsidian-outline-menu button[data-vsidian-command="copyHeading"]').click()
  state = await page.evaluate(() => window.readMenu())
  assert.equal(state.menuExists, false, '命令执行后菜单应关闭')
  const sent = await page.evaluate(() => window.sent())
  const clip = sent.filter((m) => m.kind === 'clipboard.write').at(-1)
  assert.deepEqual(clip, { kind: 'clipboard.write', text: 'Alpha' }, `复制标题应出站 plainText（实际 ${JSON.stringify(clip)}）`)
  passed++
  console.log('[菜单回归][PASS] 子菜单真实点击：复制标题经剪贴板桥出站、菜单关闭')

  // 直接与同页的正文菜单对拍，侧栏自定义字号不应改动菜单的字号与图标列。
  const menuStyle = btn => {
    const menu = btn.closest('[role="menu"]')
    const face = getComputedStyle(menu)
    const style = getComputedStyle(btn)
    const icon = btn.querySelector('[data-icon]')
    const label = btn.querySelector('.vsidian-context-menu-label')
    return {
      background: face.backgroundColor, color: face.color, radius: face.borderRadius, shadow: face.boxShadow,
      fontSize: style.fontSize, padding: style.padding, gap: style.gap, height: btn.offsetHeight,
      iconWidth: icon?.offsetWidth, mask: icon && getComputedStyle(icon).maskImage,
      labelOffset: label.getBoundingClientRect().left - btn.getBoundingClientRect().left,
    }
  }
  for (const dark of [false, true]) {
    await page.evaluate(dark => {
      document.body.classList.toggle('vscode-dark', dark)
      document.body.style.setProperty('--vscode-font-size', '14px')
      document.body.style.setProperty('--vsidian-outline-font-size', '11px')
      document.body.style.setProperty('--vscode-menu-background', dark ? '#252526' : '#ffffff')
      document.body.style.setProperty('--vscode-menu-foreground', dark ? '#eeeeee' : '#252526')
    }, dark)
    await page.locator('.cm-line').nth(1).click({ button: 'right', position: { x: 34, y: 6 } })
    const reference = await page.locator('.vsidian-context-menu button[data-vsidian-command="copy"]').evaluate(menuStyle)
    await page.keyboard.press('Escape')
    await item(1).click({ button: 'right' })
    assert.deepEqual(await action('copy').evaluate(menuStyle), reference, '复制行应与正文菜单同款')
    const rows = await page.locator('.vsidian-outline-menu').evaluate(menu => {
      const buttons = [...menu.querySelectorAll('button')].filter(btn => btn.closest('[role="menu"]') === menu)
      return {
        lines: [...menu.querySelectorAll(':scope > .vsidian-context-menu-separator')].map(el => el.offsetHeight),
        icons: buttons.map(btn => {
          const icon = btn.querySelector('[data-icon]')
          return icon?.offsetWidth === 16 && icon.offsetHeight === 16 && getComputedStyle(icon).maskImage.startsWith('url(')
        }),
        cues: [...menu.querySelectorAll('.vsidian-outline-menu-cue')].map(el => el.getBoundingClientRect().right),
      }
    })
    assert.deepEqual(rows.lines, [1, 1])
    assert.deepEqual(rows.icons, Array(8).fill(true))
    assert.equal(rows.cues[0], rows.cues[1])
    await page.keyboard.press('Escape')
  }
  passed++
  console.log('[菜单回归][PASS] 明暗主题：与正文同款复制行、分组线、图标列和右对齐箭头')

  await item(0).click({ button: 'right' })
  await action('collapseRecursively').click()
  assert.equal(await page.locator('.vsidian-outline-item:visible').count(), 2)
  await item(0).click({ button: 'right' })
  await action('expandSiblings').click()
  assert.equal(await page.locator('.vsidian-outline-item:visible').count(), 4, '只展开一层，子标题仍折叠')
  await item(0).click({ button: 'right' })
  await action('expandRecursively').click()
  assert.equal(await page.locator('.vsidian-outline-item:visible').count(), 6)
  assert.equal(await page.evaluate(() => window.readMenu().text), DOC)
  passed++
  console.log('[菜单回归][PASS] 递归折叠后逐层恢复，不改正文')

  // ---- 场景 D：Esc 键盘关闭 + 键盘可达（菜单项为 button 可聚焦） ----
  await item(2).click({ button: 'right', position: { x: 80, y: 8 } })
  await page.keyboard.press('ArrowDown')
  assert.ok(await action('collapseSiblings').evaluate(btn => btn === document.activeElement), '叶节点跳过两项递归命令')
  await page.keyboard.press('Escape')
  state = await page.evaluate(() => window.readMenu())
  assert.equal(state.menuExists, false, 'Esc 应关闭菜单')
  passed++
  console.log('[菜单回归][PASS] Esc 键盘关闭菜单')

  // ---- 场景 E：重命名真实键盘链路（input + 键入 + Enter 写回） ----
  await item(3).click({ button: 'right', position: { x: 80, y: 8 } })
  await page.locator('.vsidian-outline-menu button[data-vsidian-command="rename"]').click()
  const input = page.locator('.vsidian-outline-rename-input')
  await input.waitFor()
  state = await page.evaluate(() => window.readMenu())
  assert.equal(state.inputValue, 'Beta', `重命名输入框初值应为原文（实际 ${state.inputValue}）`)
  await input.fill('Beta 改名')
  await input.press('Enter')
  state = await page.evaluate(() => window.readMenu())
  assert.ok(state.text.includes('## Beta 改名'), `Enter 提交应写回整行（实际片段缺失）`)
  assert.equal(state.inputExists, false, '提交后编辑态应退出')
  await page.waitForTimeout(400) // 250ms 去抖后大纲重建
  const itemTexts = await page.locator('.vsidian-outline-item').allTextContents()
  assert.ok(itemTexts.some((t) => t.includes('Beta 改名')), `大纲条目应更新（实际 ${JSON.stringify(itemTexts)}）`)
  passed++
  console.log('[菜单回归][PASS] 重命名：输入框原文初值、真实键入、Enter 写回、大纲更新')

  // ---- 场景 F：Esc 取消重命名（零写回） ----
  await item(3).click({ button: 'right', position: { x: 80, y: 8 } })
  await page.locator('.vsidian-outline-menu button[data-vsidian-command="rename"]').click()
  await page.locator('.vsidian-outline-rename-input').fill('不该出现')
  await page.locator('.vsidian-outline-rename-input').press('Escape')
  state = await page.evaluate(() => window.readMenu())
  assert.ok(!state.text.includes('不该出现'), 'Esc 取消不得写回')
  assert.ok(state.text.includes('## Beta 改名'), '原文应保持')
  passed++
  console.log('[菜单回归][PASS] 重命名 Esc 取消：零写回')

  // ---- 场景 G：删除整控制域（真实点击 + 文档对拍） ----
  await item(3).click({ button: 'right', position: { x: 80, y: 8 } })
  await page.locator('.vsidian-outline-menu button[data-vsidian-command="delete"]').click()
  state = await page.evaluate(() => window.readMenu())
  assert.ok(!state.text.includes('Beta'), `删除应移除整控制域（实际 ${JSON.stringify(state.text)}）`)
  assert.ok(state.text.endsWith('子内容\n# 第二顶\n内容'), '删除段与后段应直接相接且后段完整')
  assert.ok(state.text.includes('### Alpha 子'), '前段（Alpha 子树）完整保留')
  await page.waitForTimeout(400)
  const afterTexts = await page.locator('.vsidian-outline-item').allTextContents()
  assert.equal(afterTexts.length, 4, `删除后大纲应剩 4 条（实际 ${JSON.stringify(afterTexts)}）`)
  passed++
  console.log('[菜单回归][PASS] 删除整控制域：相邻段完整、大纲同步')

  // ---- 场景 H：结构命令真实点击（折叠同级）----
  await item(0).click({ button: 'right', position: { x: 80, y: 8 } })
  await page.locator('.vsidian-outline-menu button[data-vsidian-command="collapseSiblings"]').click()
  await page.waitForTimeout(60)
  const hiddenFlags = await page.evaluate(() =>
    [...document.querySelectorAll('.vsidian-outline-item')]
      .map((el) => getComputedStyle(el).display === 'none'))
  // 折叠同级作用顶层组（主标题、第二顶）：主标题折叠遮 Alpha 子树；
  // 第二顶是叶（无键可删、自身恒可见）
  assert.deepEqual(hiddenFlags, [false, true, true, false], `折叠同级后 Alpha 子树应隐藏（实际 ${JSON.stringify(hiddenFlags)}）`)
  passed++
  console.log('[菜单回归][PASS] 结构命令：折叠同级（真实点击链路）')

  await page.setViewportSize({ width: 650, height: 228 })
  await item(0).click({ button: 'right' })
  await page.keyboard.press('ArrowUp')
  assert.ok(await action('delete').evaluate(hit), '矮窗中键盘能滚到最后一项')
  await action('level').hover()
  assert.ok(await action('levelDownRecursive').evaluate(hit), '滚动后的调级子菜单末项不被裁切')
  await page.keyboard.press('Escape')
  passed++
  console.log('[菜单回归][PASS] 矮窗滚动后主菜单、子菜单末项可命中')

  // 200px 是右栏拖宽下限。覆盖旧片段选择器，跨模式重开后核对可见样式和实际边界。
  await page.setViewportSize({ width: 760, height: 480 })
  await page.addStyleTag({ content: `
    #app .vsidian-sidebar { --vsidian-sidebar-width: 200px; }
    .vsidian-sidebar .vsidian-outline-menu .vsidian-outline-menu-danger { color: rgb(194, 37, 44); }
  ` })
  await page.waitForFunction(() => document.querySelector('.vsidian-sidebar').offsetWidth === 200)
  for (const mode of ['reading', 'live']) {
    await page.evaluate(mode => window.post({ kind: 'view.mode.set', mode }), mode)
    await page.locator(`.vsidian-view-${mode}`).waitFor()
    await item(0).click({ button: 'right' })
    const { menuRect, sidebarRect } = await page.evaluate(() => window.readMenu())
    assert.ok(menuRect.left >= sidebarRect.left && menuRect.right <= sidebarRect.right, '窄栏不裁掉菜单边框')
    assert.equal(await action('delete').evaluate(btn => getComputedStyle(btn).color), 'rgb(194, 37, 44)')
    await page.keyboard.press('Escape')
  }
  passed++
  console.log('[菜单回归][PASS] 阅读与实时预览的最窄侧栏：菜单不越界、旧样式片段生效')

  assert.deepEqual(errors, [], '页面不得有未捕获异常')
  await page.close()
} finally {
  await browser.close()
}
console.log(`[菜单回归] ${passed} 项通过`)
