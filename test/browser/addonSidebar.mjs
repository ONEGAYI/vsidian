// #354 T05 附加组件侧栏三组与故障排障——生产设置页入口的真实浏览器回归：
// 真实点击驱动侧栏大组/子组/组件条目路由与故障排障块；绘制层断言（大组
// 分隔线可见描边、故障徽章错误底色——非 DOM 存在性）。宿主应答由页面内
// mock 桥回灌（addons.state / addons.settingsState），消息断言以 webview →
// 宿主的上送形态为准。
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { mkdir, readFile } from 'node:fs/promises'
import { artifactPath, chromium } from './runtime.mjs'
import { buildZhLocaleIsland } from './localeIsland.mjs'
import { buildSettingsMain } from './settingsBundle.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const output = await buildSettingsMain(root)
const artifacts = artifactPath(root, 'screenshots/addonSidebar')
await mkdir(artifacts, { recursive: true })
const { islandHtml, zhCnMessages: zhCn } = await buildZhLocaleIsland(root)

/** 页内 mock 宿主状态（回灌应答的数据源） */
const hostState = {
  addons: [],
  open: null,
  faultedOpen: false,
}

const browser = await chromium.launch({ headless: true, channel: process.env.VSIDIAN_TEST_BROWSER_CHANNEL || undefined })
try {
  const page = await browser.newPage({ viewport: { width: 1100, height: 760 } })
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  await page.setContent(`<html lang="zh-CN"><body>${islandHtml}<div id="app"></div></body></html>`)
  await page.addStyleTag({ content: `:root { --vscode-font-family: "Segoe UI", "Microsoft YaHei", sans-serif; --vscode-editor-background:#ffffff; --vscode-editor-foreground:#30343b; --vscode-sideBar-background:#f5f6f8; --vscode-descriptionForeground:#59616d; --vscode-list-activeSelectionBackground:#e0e4eb; --vscode-list-activeSelectionForeground:#26313e; --vscode-input-background:#ffffff; --vscode-input-foreground:#30343b; --vscode-panel-border:#d7dce3; --vscode-focusBorder:#2687d4; --vscode-button-background:#0078d4; --vscode-button-foreground:#ffffff; --vscode-errorForeground:#f66; --vscode-statusBarItem-errorBackground:#b8111b; --vscode-statusBarItem-errorForeground:#ffffff; }` })
  await page.addStyleTag({ path: output.replace(/\.js$/, '.css') })
  await page.evaluate((state) => {
    window.sentMessages = []
    const post = (message) => window.dispatchEvent(new MessageEvent('message', { source: window, data: message }))
    window.acquireVsCodeApi = () => ({ postMessage(message) {
      window.sentMessages.push(message)
      setTimeout(() => {
        if (message.kind === 'addons.get' || message.kind === 'addons.settingsGet') {
          post(window.__addonsState())
          post(window.__settingsState())
          return
        }
        if (message.kind === 'addons.settingsOpen') {
          window.__hostState.open = message.addonId
          post(window.__addonsState())
          post(window.__settingsState())
          return
        }
        if (message.kind === 'addons.settingsClose') {
          window.__hostState.open = null
          post(window.__settingsState())
          return
        }
        if (message.kind === 'settings.uiState') return
      }, 0)
    } })
    window.__hostState = state
    window.__pushState = () => {
      post(window.__addonsState())
      post(window.__settingsState())
    }
    window.__addonsState = () => ({
      kind: 'addons.state', apiVersion: '1.0.0', draft: false,
      openAddonSettingsPage: null, openAddonSettings: window.__hostState.open,
      addons: window.__hostState.addons,
    })
    window.__settingsState = () => ({
      kind: 'addons.settingsState', apiVersion: '1.0.0', draft: false,
      open: window.__hostState.open, hasWorkspace: false,
      addon: window.__hostState.open === null ? null : {
        addonId: window.__hostState.open,
        label: window.__hostState.addons.find((a) => a.id === window.__hostState.open)?.label ?? window.__hostState.open,
        faulted: window.__hostState.faultedOpen,
        ...(window.__hostState.faultedOpen ? { faultReason: 'enable 异常：demo crash' } : {}),
        hasCustomPage: false,
        enabled: { effective: true, userExplicit: true, workspaceExplicit: null, source: 'user' },
        definitions: [],
        values: {},
      },
      openAddonSettingsPage: null,
    })
  }, hostState)
  await page.addScriptTag({ path: output })

  // 初始空清单 → 空态（两大组结构在场）
  await page.evaluate(() => {
    window.__hostState.addons = [
      // 官方：一启用（含故障暂停）一停用（均有设置能力，侧栏可见）
      { id: 'onegayi.core', label: 'Core A', official: true, status: 'registered', enabled: true, fault: { reason: 'enable 异常：demo crash' }, hasSettingsDefinitions: true },
      { id: 'onegayi.core-off', label: 'Core B', official: true, status: 'registered', enabled: false, hasSettingsDefinitions: true },
      // 第三方：一启用一停用；未注册（不兼容）与无设置能力的纯运行组件不进侧栏分组
      { id: 'a.third-on', label: 'Third On', official: false, status: 'registered', enabled: true, hasSettingsDefinitions: true },
      { id: 'a.third-off', label: 'Third Off', official: false, status: 'registered', enabled: false, hasSettingsPage: true },
      { id: 'a.plain', label: 'Plain', official: false, status: 'registered', enabled: true },
      // 故障暂停的仅自绘页组件：宿主撤下设置页（hasSettingsPage: false），
      // 仍保留侧栏条目并标注故障（ADR-0012：故障不改变分组）
      { id: 'a.fault-page', label: 'FaultPage', official: false, status: 'registered', enabled: true, hasSettingsPage: false, fault: { reason: 'enable 异常：page crash' } },
      { id: 'a.future', label: 'Future', official: false, status: 'incompatible', apiRange: '^2.0.0' },
    ]
  })
  // 触发一次 addons.state 回灌（侧栏大组重建）
  await page.evaluate(() => window.__pushState())

  // ---- 1. 三组结构与子组归属（用户可见文本） ----
  const nav = page.locator('.vsidian-settings-nav')
  assert.equal(await nav.getByRole('button', { name: zhCn['settings.addonSettingsSection'], exact: true }).count(), 0, '不重复提供组件设置总入口')
  const groupLabels = nav.locator('.vsidian-settings-nav-group-label')
  assert.deepEqual(await groupLabels.allInnerTexts(), [zhCn['settings.sidebarOptions'], zhCn['addons.sidebarCoreAddons'], zhCn['addons.sidebarThirdPartyAddons']], '侧栏三大组标题按约定呈现')

  // 官方组：已启用（Core A 带故障徽章）/已停用（Core B）
  const coreGroup = nav.locator('.vsidian-settings-nav-section').nth(1)
  const coreSubgroups = coreGroup.locator('.vsidian-settings-nav-subgroup')
  assert.match(await coreSubgroups.first().innerText(), new RegExp(zhCn['addons.sidebarEnabledGroup']))
  assert.ok((await coreSubgroups.first().innerText()).includes('Core A'), '故障暂停者留在已启用组')
  assert.ok((await coreSubgroups.first().innerText()).includes(zhCn['addons.sidebarFaultBadge']), '故障暂停条目带标注')
  assert.ok((await coreSubgroups.nth(1).innerText()).includes('Core B'), '开关停用者归已停用子组')
  const navText = await nav.innerText()
  assert.ok(!navText.includes('Future'), '未注册组件不进侧栏分组')
  assert.ok(!navText.includes('Plain'), '无设置能力的纯运行组件不进侧栏（只在附加组件页列表呈现）')
  const thirdGroup = nav.locator('.vsidian-settings-nav-section').nth(2)
  assert.ok((await thirdGroup.innerText()).includes('FaultPage'), '故障暂停的仅自绘页组件保留侧栏条目（故障不改变分组）')
  assert.ok((await thirdGroup.innerText()).includes(zhCn['addons.sidebarFaultBadge']), '该条目带故障标注')

  // ---- 2. 大组分隔绘制层：divider 有可见描边（非 display:none） ----
  const dividerPaint = await nav.locator('.vsidian-settings-nav-divider').first().evaluate((el) => {
    const cs = getComputedStyle(el)
    return { display: cs.display, borderTop: cs.borderTopWidth + ' ' + cs.borderTopStyle }
  })
  assert.equal(dividerPaint.display, 'block')
  assert.match(dividerPaint.borderTop, /^1px solid/, '大组间分隔线应有可见描边（样式未注入即失败）')

  // 故障徽章绘制层：错误底色
  const badgePaint = await coreGroup.locator('.vsidian-settings-nav-item-badge').first().evaluate((el) => getComputedStyle(el).backgroundColor)
  assert.equal(badgePaint, 'rgb(184, 17, 27)', '故障徽章应为错误底色（绘制层）')

  // ---- 3. 侧栏组件条目点击：可配置组件直达「组件设置」分页（#465）；
  //      无设置能力的纯运行组件不占侧栏条目 ----
  await nav.getByRole('button', { name: /Third On/ }).click()
  await page.waitForFunction(() => window.sentMessages.some((m) => m.kind === 'addons.settingsOpen' && m.addonId === 'a.third-on'))
  // #465 通道堵死：可配置组件条目导航到「组件设置」分页，附加组件页不
  // 承载任何组件设置内容
  const detail = page.locator('.vsidian-addons-settings')
  await detail.waitFor()
  assert.equal(await detail.isVisible(), true, '点击组件条目后直接显示该组件设置')
  const detailPaint = await detail.evaluate((el) => {
    const style = getComputedStyle(el)
    return { display: style.display, visibility: style.visibility, color: style.color, background: getComputedStyle(document.body).backgroundColor }
  })
  assert.notEqual(detailPaint.display, 'none')
  assert.equal(detailPaint.visibility, 'visible')
  assert.notEqual(detailPaint.color, detailPaint.background, '组件设置文字与背景应有可见色差')
  assert.match(await detail.innerText(), new RegExp(zhCn['addons.settingsAreaTitle'].replace('{label}', 'Third On')))
  assert.equal(await page.locator('.vsidian-addons-list').count(), 0, '组件设置分页不混装管理列表（#465 通道堵死）')

  // ---- 3a. #554 侧栏组件条目唯一选中（宿主 settingsState.open 权威驱动）：
  //      点击 Third On 应答到达后仅其条目 aria-current=page；跨组切到
  //      Core A 后 Third On 熄灭。绘制层断言（选中底色/未选中透明——非
  //      DOM 存在性）。鼠标移开再取样式，避免 hover 底色干扰 ----
  const pageItems = page.locator('.vsidian-settings-nav-item[aria-current="page"]')
  const navItemPaints = async () => {
    await page.mouse.move(2, 2)
    return page.evaluate(() => [...document.querySelectorAll('.vsidian-settings-nav-item')].map((el) => ({
      text: el.textContent ?? '',
      current: el.getAttribute('aria-current'),
      bg: getComputedStyle(el).backgroundColor,
    })))
  }
  await page.locator('.vsidian-settings-nav-item[aria-current="page"]', { hasText: 'Third On' }).waitFor()
  assert.equal(await pageItems.count(), 1, '#554 同一时刻仅一个导航条目 aria-current=page')
  let paints = await navItemPaints()
  assert.equal(paints.filter((p) => p.current === 'page').length, 1)
  assert.ok(paints.find((p) => p.current === 'page')?.text.includes('Third On'), '当前项是刚打开的组件')
  assert.equal(paints.find((p) => p.current === 'page')?.bg, 'rgb(224, 228, 235)', '选中条目应绘制主题选中底色（绘制层）')
  for (const p of paints.filter((x) => x.current === 'false' && x.text !== '')) {
    assert.equal(p.bg, 'rgba(0, 0, 0, 0)', `未选中条目「${p.text}」应保持透明底（不整组点亮）`)
  }
  // 跨核心/第三方分组切换：Core A（核心组）点亮、Third On（第三方组）熄灭
  await nav.getByRole('button', { name: /Core A/ }).click()
  await page.locator('.vsidian-settings-nav-item[aria-current="page"]', { hasText: 'Core A' }).waitFor()
  assert.equal(await pageItems.count(), 1, '切换后仍仅一个条目选中')
  paints = await navItemPaints()
  const selected = paints.find((p) => p.current === 'page')
  assert.ok(selected?.text.includes('Core A'), '切换后当前项落 Core A')
  assert.equal(selected?.bg, 'rgb(224, 228, 235)', '切换后选中条目绘制主题选中底色')
  const thirdAfter = paints.find((p) => p.text.includes('Third On'))
  assert.equal(thirdAfter?.current, 'false', '被切走的组件取消高亮')
  assert.equal(thirdAfter?.bg, 'rgba(0, 0, 0, 0)', '被切走的组件恢复透明底（无旧组件残留）')

  // 「返回组件列表」回本页组件清单（hub 形态）
  await page.getByRole('button', { name: zhCn['addons.closeSettingsArea'], exact: true }).click()
  await page.waitForFunction(() => window.sentMessages.some((m) => m.kind === 'addons.settingsClose'))
  await page.locator('.vsidian-addons-settings-hub').waitFor()
  // #554 关闭设置区（open=null 推送）：高亮摘除，无旧组件残留
  assert.equal(await pageItems.count(), 0, '关闭设置区后侧栏不得残留组件条目高亮')
  // 无设置能力的纯运行组件不占侧栏条目；状态列表仍呈现（2026-10-20 口径修订）
  assert.equal(await nav.getByRole('button', { name: /Plain/ }).count(), 0, '无设置能力的纯运行组件不进侧栏')
  await nav.getByRole('button', { name: zhCn['settings.addonsSection'], exact: true }).click()
  const addonsList = page.locator('.vsidian-addons-list')
  await addonsList.waitFor()
  assert.match(await addonsList.innerText(), /Plain/, '纯运行组件仍在「附加组件」页列表呈现')
  // 图标按组件 ID 回填，不依赖官方分组或启停状态；坏图和缺图保持同一占位。
  const icons = addonsList.locator('.vsidian-addon-icon')
  assert.equal(await icons.count(), 7)
  const src = 'data:image/png;base64,' + await readFile(path.join(root, 'media/vsidian-icon-256.png'), 'base64')
  await page.evaluate(src => {
    window.dispatchEvent(new MessageEvent('message', { source: window, data: {
      kind: 'addons.icons', icons: [
        { id: 'a.third-off', src }, { id: 'onegayi.core', src: 'data:image/png;base64,AAAA' },
      ],
    } }))
  }, src)
  const loaded = icons.nth(3).locator('img')
  await loaded.waitFor()
  await loaded.evaluate(img => img.decode())
  await icons.first().locator('img').waitFor({ state: 'detached' })
  assert.equal(await icons.locator('img').count(), 1)
  assert.equal(await loaded.evaluate(img => img.naturalWidth), 256)
  for (const index of [0, 1, 3]) {
    const geometry = await icons.nth(index).evaluate(el => {
      const box = el.getBoundingClientRect()
      const art = el.querySelector('img, svg')
      const title = el.closest('.vsidian-settings-item').querySelector('.vsidian-settings-item-title')
      return [box.width, box.height, art.getBoundingClientRect().width, title.getBoundingClientRect().left - box.right]
    })
    assert.deepEqual(geometry, [40, 40, index === 3 ? 40 : 20, 12])
  }
  await page.screenshot({ path: path.join(artifacts, 'addon-icons.jpg'), quality: 80 })
  // 组标题按规范负边距通栏，检查实际滚动容器和每行内容是否越界。
  await page.setViewportSize({ width: 650, height: 760 })
  assert.equal(await page.locator('.vsidian-settings-main').evaluate(el => el.scrollWidth <= el.clientWidth), true)
  assert.equal(await addonsList.locator('.vsidian-settings-item-label').evaluateAll(rows => rows.every(row => {
    const text = row.querySelector('.vsidian-settings-item-copy').getBoundingClientRect()
    const actions = row.querySelector('.vsidian-addons-entry-actions').getBoundingClientRect()
    return row.scrollWidth <= row.clientWidth && actions.top >= text.bottom && actions.left === text.left
  })), true)
  await page.setViewportSize({ width: 1100, height: 760 })
  // #554 附加组件页：组件条目不整组点亮——「附加组件」选项按钮按当前页
  // 高亮（绘制层：选中底色），全部组件条目保持透明底
  assert.equal(await pageItems.count(), 1, '附加组件页唯一选中是「附加组件」选项按钮')
  paints = await navItemPaints()
  {
    const addonsOption = paints.find((p) => p.text === zhCn['settings.addonsSection'])
    assert.equal(addonsOption?.current, 'page', '「附加组件」选项按钮按当前页标记')
    assert.equal(addonsOption?.bg, 'rgb(224, 228, 235)', '「附加组件」选项按钮绘制主题选中底色（绘制层）')
  }
  for (const p of paints.filter((x) => x.current === 'false')) {
    if (/Core A|Core B|Third On|Third Off/.test(p.text)) {
      assert.equal(p.bg, 'rgba(0, 0, 0, 0)', `组件条目「${p.text}」不得整组点亮`)
    }
  }
  // ---- 3b. 故障条目（FaultPage：仅自绘页已被撤下）点击——fault 例外下
  //      定位路径仍真实可达（vsidianPR603-001）：不开设置区、仍在本管理
  //      页，落点为状态行定位（描边绘制/层级互斥/约 1.5s 一次性退场） ----
  await page.evaluate(() => { window.sentMessages = [] })
  await nav.getByRole('button', { name: /FaultPage/ }).click()
  const locatedRow = page.locator('.vsidian-addons-list .vsidian-settings-item-located')
  await locatedRow.waitFor()
  assert.match(await locatedRow.first().innerText(), /FaultPage/, '故障条目点击定位组件状态行')
  assert.equal(
    await page.evaluate(() => window.sentMessages.filter((m) => m.kind === 'addons.settingsOpen').length),
    0,
    '故障条目点击不开设置区（自绘页已撤下，无落点）',
  )
  const locatedPaint = await page.evaluate(() => {
    const list = document.querySelector('.vsidian-addons-list')
    const row = list?.querySelector('.vsidian-settings-item-located')
    if (!list || !row) return null
    const rowCs = getComputedStyle(row)
    const listCs = getComputedStyle(list)
    return {
      rowOutline: `${rowCs.outlineWidth} ${rowCs.outlineStyle} ${rowCs.outlineColor}`,
      rowOffset: rowCs.outlineOffset,
      rowRadius: rowCs.borderRadius,
      listOutlineStyle: listCs.outlineStyle,
      listLocated: list.classList.contains('vsidian-settings-item-located'),
    }
  })
  assert.ok(locatedPaint, '定位条目行应在场')
  assert.equal(locatedPaint.rowOutline, '1px solid rgb(38, 135, 212)', '条目行定位描边应绘制（focusBorder 1px）')
  assert.equal(locatedPaint.rowOffset, '8px', '条目行定位描边外扩 8px（跳转落点档位）')
  assert.equal(locatedPaint.rowRadius, '3px', '定位高亮圆角 3px（跳转落点档位）')
  assert.equal(locatedPaint.listOutlineStyle, 'none', '列表容器不得再套区块级描边（层级互斥）')
  assert.equal(locatedPaint.listLocated, false, '列表容器不带定位高亮类')
  assert.equal(await pageItems.count(), 1, '故障条目点击后唯一选中仍是「附加组件」选项按钮')
  // #462 一次性退场：约 1.5s 后高亮摘除（跳转落点是一次性导航反馈）
  await page.waitForTimeout(1700)
  assert.equal(
    await page.locator('.vsidian-addons-list .vsidian-settings-item-located').count()
      + (await page.locator('.vsidian-addons-list.vsidian-settings-item-located').count()),
    0,
    '定位高亮应在约 1.5s 后一次性退场',
  )
  // 本段新增的 Core A 切换点击会遗留 settingsOpen 记录——清空后续段落
  // 的消息等待基准（第 4 段按「点击后新到达」等待 onegayi.core）
  await page.evaluate(() => { window.sentMessages = [] })

  // ---- 4. 故障组件设置区排障块（状态 + 日志入口 + 重试入口） ----
  await nav.getByRole('button', { name: /Core A/ }).click()
  await page.waitForFunction(() => window.sentMessages.some((m) => m.kind === 'addons.settingsOpen' && m.addonId === 'onegayi.core'))
  await page.evaluate(() => { window.__hostState.faultedOpen = true; window.__pushState() })
  const troubleshoot = page.locator('.vsidian-addons-fault-troubleshoot')
  await troubleshoot.waitFor()
  assert.match(await troubleshoot.innerText(), new RegExp(zhCn['addons.faultTroubleshootTitle']))
  assert.ok((await troubleshoot.innerText()).includes('enable 异常：demo crash'), '故障原因原文可见')
  await troubleshoot.getByRole('button', { name: zhCn['addons.openLogs'] }).click()
  await page.waitForFunction(() => window.sentMessages.some((m) => m.kind === 'addons.openLogs'))
  await troubleshoot.getByRole('button', { name: zhCn['addons.retryFaulted'] }).click()
  await page.waitForFunction(() => window.sentMessages.some((m) => m.kind === 'addons.retry' && m.addonId === 'onegayi.core'))
  await page.screenshot({ path: path.join(artifacts, 'sidebar-groups.png') })

  // ---- 5. 空清单空态：结构不消失 ----
  await page.evaluate(() => { window.__hostState.addons = []; window.__pushState() })
  await page.locator('.vsidian-settings-nav-empty').first().waitFor()
  assert.equal(await page.locator('.vsidian-settings-nav-group-label').count(), 3, '空清单时三大组结构仍在场')
  assert.match(await page.locator('.vsidian-settings-nav-empty').first().innerText(), new RegExp(zhCn['addons.sidebarEmptyGroup']))

  assert.deepEqual(errors, [], '页面不得有未捕获异常')
  console.log('[#354] 附加组件侧栏三组与故障排障浏览器回归通过（三组结构/子组归属/分隔绘制/条目路由/排障块/空态）')
  console.log('[#465] 通道堵死与组件设置分页浏览器契约通过（可配置条目直达设置分页/返回 hub/纯运行组件不进侧栏）')
} finally {
  await browser.close()
}
