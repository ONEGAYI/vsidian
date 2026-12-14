// #553 组件设置详情自绘页优先——生产设置页入口的真实浏览器回归：
// 真实 defineAddonPage 工厂（settingsContextSettings.ts 夹具）经生产
// settingsMain 装载器装载进详情首屏；基础设置转次级页签；作用域切换与
// 全局搜索定位经 SDK settingsContext 面交付（消费夹具回显）；生命周期
// （故障撤下/重试恢复/切换组件）。绘制层断言：夹具回显行计算色（组件
// 样式经装载器 <link> 注入）与可见几何——非 DOM 存在性。宿主应答由页内
// mock 桥回灌（含 addonPage.directive 装载指令——与生产宿主推送同形）。
import assert from 'node:assert/strict'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { mkdir, readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { build, artifactPath, chromium } from './runtime.mjs'
import { buildZhLocaleIsland } from './localeIsland.mjs'
import { buildSettingsMain } from './settingsBundle.mjs'
import { buildTestAddons } from '../fixtures/addon-v02/sdk/buildAddon.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const output = await buildSettingsMain(root)
const artifacts = artifactPath(root, 'screenshots/addonSettingsContext')
await mkdir(artifacts, { recursive: true })
const { islandHtml, zhCnMessages: zhCn } = await buildZhLocaleIsland(root)
// 与 languageSwitch.mjs 同一产物/构建配置，避免 broker 同 outfile 配置冲突。
const dictOut = artifactPath(root, 'languageSwitchLocales.mjs')
await build({ entryPoints: [path.join(root, 'src/shared/locales/index.ts')], bundle: true, outfile: dictOut, format: 'esm' })
const { LOCALE_MESSAGES } = await import(pathToFileURL(dictOut).href)

// ---- 夹具组件产物（真实 defineAddonPage 工厂 + 组件样式）与 http 服务 ----
const layout = await buildTestAddons({ log: () => {} })
const MIME = { '.js': 'text/javascript', '.css': 'text/css' }
const assetServer = createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1')
    const filePath = path.join(layout.settingsContextAddon.distDir, path.normalize(url.pathname).replace(/^([/\\])+/, ''))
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
const scriptUrl = `${origin}/settings.js`
const cssUrl = `${origin}/settings.css`

const ADDON_ID = 'vsidian-test-fixture.settings-context'
const PLAIN_ID = 'fixture.plain-b'

const DEFINITIONS = [
  { key: 'flag', title: '开关项', description: '开关项描述', type: 'boolean', default: true },
  { key: 'source', title: '资源路径', group: 'runtime', type: 'string', default: '' },
]

/** 页内 mock 宿主状态（回灌应答的数据源——消息构造在 evaluate 内联） */
const hostState = {
  open: null,
  hasWorkspace: true,
  faulted: false,
  /** 当前挂载的自绘页（openAddonSettingsPage 的 mock 权威值） */
  mountedPage: null,
  values: {},
  enabled: { effective: true, userExplicit: null, workspaceExplicit: null, source: 'default' },
  notice: undefined,
}

const browser = await chromium.launch({ headless: true, channel: process.env.VSIDIAN_TEST_BROWSER_CHANNEL || undefined })
try {
  // 浏览器英文、平台数据岛中文：组件首帧不得误读 navigator.language。
  const page = await browser.newPage({ viewport: { width: 1100, height: 760 }, locale: 'en-US' })
  const errors = []
  page.on('pageerror', (err) => errors.push(err.message))
  await page.setContent(`<html lang="zh-CN"><body>${islandHtml}<div id="app"></div></body></html>`)
  await page.addStyleTag({ content: `:root { --vscode-font-family: "Segoe UI", "Microsoft YaHei", sans-serif; --vscode-editor-background:#ffffff; --vscode-editor-foreground:#30343b; --vscode-sideBar-background:#f5f6f8; --vscode-descriptionForeground:#59616d; --vscode-list-activeSelectionBackground:#e0e4eb; --vscode-list-activeSelectionForeground:#26313e; --vscode-input-background:#ffffff; --vscode-input-foreground:#30343b; --vscode-panel-border:#d7dce3; --vscode-focusBorder:#2687d4; --vscode-button-background:#0078d4; --vscode-button-foreground:#ffffff; --vscode-errorForeground:#f66; }` })
  await page.addStyleTag({ path: output.replace(/\.js$/, '.css') })
  await page.evaluate((state) => {
    window.sentMessages = []
    const post = (message) => window.dispatchEvent(new MessageEvent('message', { source: window, data: message }))
    window.acquireVsCodeApi = () => ({ postMessage(message) {
      window.sentMessages.push(message)
      setTimeout(() => {
        if (message.kind === 'addons.get') { post(window.__addonsState()); return }
        if (message.kind === 'addons.settingsGet') { post(window.__settingsState()); return }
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
        if (message.kind === 'addons.openAddonPage') {
          window.__hostState.mountedPage = message.addonId
          window.__loadGeneration += 1
          post(window.__addonsState())
          const load = { kind: 'addonPage.directive', directive: { type: 'addon.load', manifest: {
            addonId: message.addonId, generation: window.__loadGeneration, page: 'settings',
            scriptUri: window.__scriptUrl, cssUris: [window.__cssUrl],
          } } }
          if (window.__holdLoad) window.__releaseLoad = () => post(load)
          else post(load)
          return
        }
        if (message.kind === 'addons.closeAddonPage') {
          const had = window.__hostState.mountedPage
          window.__hostState.mountedPage = null
          post(window.__addonsState())
          if (had !== null) {
            post({ kind: 'addonPage.directive', directive: { type: 'addon.unload', addonId: had, generation: window.__loadGeneration } })
          }
          return
        }
        if (message.kind === 'addons.settingsUpdate') {
          for (const [key, value] of Object.entries(message.values)) {
            window.__hostState.values[key] = { [message.scope]: value, effective: value, source: message.scope }
          }
          window.__hostState.notice = { kind: 'saved', scope: message.scope, keys: Object.keys(message.values) }
          post(window.__settingsState())
          return
        }
        if (message.kind === 'settings.uiState') return
      }, 0)
    } })
    window.__hostState = state
  }, hostState)
  await page.evaluate(({ state, defs, script, css }) => {
    window.__hostState = state
    window.__defs = defs
    window.__scriptUrl = script
    window.__cssUrl = css
    window.__loadGeneration = 0
    window.__addonsState = () => ({
      kind: 'addons.state', apiVersion: '1.0.0', draft: false,
      openAddonSettingsPage: window.__hostState.mountedPage, openAddonSettings: window.__hostState.open,
      addons: [
        {
          id: 'vsidian-test-fixture.settings-context', label: 'SCX', official: false, status: 'registered',
          enabled: window.__hostState.enabled.effective,
          hasSettingsPage: !window.__hostState.faulted, hasSettingsDefinitions: true,
          settingsSearchIndex: { definitions: window.__defs.map((def) => ({ key: def.key, title: def.title })), groups: [] },
          ...(window.__hostState.faulted ? { fault: { reason: 'setup 异常：boom' } } : {}),
        },
        { id: 'fixture.plain-b', label: 'PlainB', official: false, status: 'registered', enabled: true, hasSettingsDefinitions: true },
      ],
    })
    window.__settingsState = () => {
      const values = {}
      for (const def of window.__defs) {
        values[def.key] = { effective: def.default, source: 'default', ...(window.__hostState.values[def.key] ?? {}) }
      }
      const open = window.__hostState.open
      return {
        kind: 'addons.settingsState', apiVersion: '1.0.0', draft: false,
        open, hasWorkspace: window.__hostState.hasWorkspace,
        addon: open === null ? null : {
          addonId: open, label: open === 'vsidian-test-fixture.settings-context' ? 'SCX' : 'PlainB',
          faulted: window.__hostState.faulted, hasCustomPage: open === 'vsidian-test-fixture.settings-context' && !window.__hostState.faulted,
          ...(window.__hostState.faulted ? { faultReason: 'setup 异常：boom' } : {}),
          enabled: window.__hostState.enabled, definitions: window.__defs, values,
          groups: [{ key: 'runtime', title: '运行资源' }],
        },
        openAddonSettingsPage: window.__hostState.mountedPage,
        ...(window.__hostState.notice !== undefined ? { notice: window.__hostState.notice } : {}),
      }
    }
  }, { state: hostState, defs: DEFINITIONS, script: scriptUrl, css: cssUrl })
  await page.addScriptTag({ path: output })

  // ---- 1. 打开 SCX 详情：首屏即自绘页（自动 openAddonPage → 装载指令 → 工厂） ----
  await page.getByRole('button', { name: zhCn['settings.addonsSection'], exact: true }).click()
  // 两组件各有一枚「设置」入口（SCX 居清单首行）
  await page.getByRole('button', { name: zhCn['addons.openSettingsArea'], exact: true }).first().click()
  await page.locator('.vsidian-addons-settings').waitFor()
  // 自动开页（无「打开自定义设置页」按钮可点——操作已消除）
  await page.waitForFunction((id) => window.sentMessages.some((m) => m.kind === 'addons.openAddonPage' && m.addonId === id), ADDON_ID)
  const area = page.locator('.vsidian-addons-settings')
  const fixtureRoot = area.locator('.vsidian-addons-addonpage .scx-settings-root')
  await fixtureRoot.waitFor()
  // 首屏绘制层：夹具回显行可见（几何非零）且计算色来自组件样式（<link> 授权装载同证）
  const scopePaint = await fixtureRoot.locator('.scx-scope:not(.scx-locale)').evaluate((el) => {
    const cs = getComputedStyle(el)
    const rect = el.getBoundingClientRect()
    return { color: cs.color, display: cs.display, height: rect.height, text: el.textContent }
  })
  assert.equal(scopePaint.display, 'block', '夹具作用域回显行可见（样式未注入即失败）')
  assert.ok(scopePaint.height > 0, '夹具回显行几何非零（真实绘制）')
  assert.equal(scopePaint.color, 'rgb(178, 74, 214)', '夹具回显行计算色来自组件样式（绘制层）')
  assert.equal(scopePaint.text, 'scope=user;hasWorkspace=true', '初始作用域快照经 facet 拉取回显')
  // 首屏无重复默认表单；基础设置在次级页签
  assert.equal(await area.locator('[data-addon-setting="flag"]').count(), 0, '首屏不呈现同批设置项的默认表单')
  const detailTabs = area.locator('.vsidian-addons-detail-tab')
  assert.equal(await detailTabs.first().getAttribute('aria-selected'), 'true', '自绘页页签默认选中')
  // 平台外壳保留：作用域标签 + 总开关
  assert.equal(await area.locator('.vsidian-addons-scope-tab').count(), 2, '作用域标签恒在场（平台外壳）')
  assert.equal(await area.locator('input[data-addon-setting="__enabled__"]').count(), 1, '总开关恒在场（平台外壳）')
  await page.screenshot({ path: path.join(artifacts, 'detail-custom-first.png') })

  // #799 真实 SDK 组合控件；资源确认与文件检查在 addonWiring.test.ts 用真实服务验证。
  const charts = fixtureRoot.locator('.scx-charts')
  await charts.waitFor({ timeout: 2000 })
  const summary = charts.locator('summary')
  const toggle = charts.getByRole('switch')
  await summary.press('Enter')
  assert.equal(await toggle.isChecked(), false)
  await toggle.press('Space')
  assert.equal(await toggle.isChecked(), true)
  assert.equal(await charts.evaluate(el => el.open), true)
  await toggle.press('Space')
  await summary.press('Space')
  assert.equal(await charts.evaluate(el => el.open), false)
  await summary.press('Enter')
  assert.equal(await toggle.isChecked(), false)
  const button = name => charts.getByRole('button', { name, exact: true })
  const snapshot = (status, task, error, previous) => page.evaluate(({ status, task, error, previous }) => {
    const state = { host: 'studio', remote: true, directory: '/home/user/engine',
      versions: [{ resource: 'engine', version: '2.0', status, selected: status === 'ready', sources: ['cdn'] }] }
    if (previous) state.versions.push({ ...state.versions[0], version: '1.0', selected: false })
    window.dispatchEvent(new MessageEvent('message', { source: window, data: {
      kind: 'addonSettings.resourceState', addonId: window.__hostState.mountedPage, generation: window.__loadGeneration,
      snapshot: { state, task, error },
    } }))
  }, { status, task, error, previous })
  const actions = () => page.evaluate(() => window.sentMessages.filter(m => m.kind === 'addonSettings.resources').map(m => m.action))
  await snapshot('missing')
  assert.equal(await charts.locator('[data-tone="warning"]').count(), 0, '关闭时未安装只提示状态')
  await toggle.press('Space')
  assert.equal(await charts.locator('[data-tone="warning"]').innerText(), '未安装')
  await toggle.press('Space')
  assert.deepEqual(await actions(), ['check'], '进入、展开、开关均不下载')
  await button('下载').press('Enter')
  await snapshot('missing', { resource: 'engine', version: '2.0', action: 'download', completed: 1, total: 3 })
  assert.equal(await charts.getByRole('progressbar').isVisible(), true)
  assert.equal(await button('取消').evaluate(b => b === document.activeElement), true, '切换操作保留键盘落点')
  await button('取消').press('Enter')
  await snapshot('missing', undefined, { reason: 'download-failed', resource: 'engine' })
  assert.ok((await charts.innerText()).includes('下载失败'))
  await button('导入').press('Space')
  await snapshot('ready', undefined, undefined, true)
  await charts.getByRole('combobox').selectOption('1.0')
  await button('使用此版本').press('Enter')
  assert.equal(await page.evaluate(() => window.sentMessages.find(m => m.action === 'select').version), '1.0')
  await charts.getByRole('combobox').selectOption('2.0')
  await button('打开目录').press('Enter')
  await button('移除').press('Enter')
  assert.ok((await charts.innerText()).includes('2.0'), '不在确认前移除')
  await snapshot('ready')
  await button('移除').press('Enter')
  await snapshot('missing')
  assert.deepEqual(await actions(), ['check', 'download', 'cancel', 'import', 'select', 'open', 'remove', 'remove'])
  assert.equal(await toggle.isChecked(), false, '资源变化不改启用偏好')
  await button('申请权限').press('Enter')
  await button('撤销').press('Space')
  assert.equal(await button('申请权限').isVisible(), true)

  // #801 夹具只用公开 resource。逐次回应真实页面请求，故意将旧弹窗的应答留到下一项。
  const tools = fixtureRoot.locator('.scx-tools')
  const toolRow = tool => tools.locator(`[data-tool="${tool}"]`)
  const requests = () => page.evaluate(() => window.sentMessages.filter(m => m.kind === 'addonSettings.tool'))
  const reply = (request, result) => page.evaluate(({ request, result }) => {
    window.dispatchEvent(new MessageEvent('message', { source: window, data: {
      kind: 'addonSettings.toolState', addonId: window.__hostState.mountedPage,
      generation: window.__loadGeneration, request, reply: result,
    } }))
  }, { request, result })
  const latest = async () => (await requests()).at(-1)
  const host = { host: 'studio', remote: true }
  const previousPath = '/usr/local/bin/xelatex'
  const old = { ...host, tool: 'xelatex', status: 'available', path: previousPath }
  const original = await requests()
  assert.deepEqual(original.map(m => m.command.tool), ['xelatex', 'xdvipdfmx', 'pdftocairo'])
  for (const { request, command } of original) {
    assert.equal(command.action, 'check')
    await reply(request, { state: command.tool === old.tool ? old : { ...host, tool: command.tool, status: 'unconfigured' } })
  }
  await tools.locator('summary').press('Enter')
  const dialog = page.getByRole('dialog')
  const config = tool => toolRow(tool).getByRole('button', { name: '配置', exact: true })
  const input = dialog.getByRole('textbox')
  const clickIn = name => dialog.getByRole('button', { name, exact: true }).press('Enter')
  const auto = () => clickIn('自动识别')
  await toolRow('xelatex').getByRole('button', { name: zhCn['addons.control.recheck'] }).click()
  const checking = await latest()
  await config('xelatex').click()
  await auto()
  await clickIn('取消')
  await reply(checking.request, { state: old })
  assert.ok((await toolRow('xelatex').innerText()).includes(zhCn['addons.tool.available']), '取消草稿不能丢弃较慢的检查结果')
  for (const tool of ['xelatex', 'xdvipdfmx', 'pdftocairo']) {
    assert.match(await toolRow(tool).innerText(), /远端：studio/)
    assert.doesNotMatch(await toolRow(tool).innerText(), /下载|移除/)
    await config(tool).press('Enter')
    assert.equal(await input.evaluate(el => el === document.activeElement), true)
    assert.match(await dialog.innerText(), /远端：studio/)
    await auto()
    assert.deepEqual((await latest()).command, { tool, action: 'detect' })
    await page.keyboard.press('Escape')
    assert.equal(await config(tool).evaluate(el => el === document.activeElement), true)
  }
  const late = await latest()
  await config('xelatex').click()
  await reply(late.request, { candidates: [{ path: '/late/program' }], state: old })
  assert.equal(await input.inputValue(), previousPath)
  const manual = '/opt/custom/bin/xelatex'
  const one = { path: '/opt/tex/2025/bin/xelatex', versionHint: '2025' }
  await input.fill(manual)
  await auto()
  await reply((await latest()).request, { candidates: [], state: old })
  assert.equal(await input.inputValue(), manual)
  assert.match(await dialog.innerText(), /未找到/)
  await auto()
  await reply((await latest()).request, { candidates: [one], state: old })
  assert.equal(await input.inputValue(), one.path)
  await clickIn('恢复原路径')
  assert.equal(await input.inputValue(), manual)
  await auto()
  await input.fill('/manual/change')
  await reply((await latest()).request, { candidates: [one], state: old })
  assert.equal(await input.inputValue(), '/manual/change', '识别晚于手填时不可覆盖')
  await clickIn('取消')
  assert.ok((await toolRow('xelatex').innerText()).includes(previousPath))
  assert.equal((await requests()).some(m => m.command.action === 'save'), false)
  await config('xelatex').click()
  await input.fill('/wrong')
  await clickIn('保存')
  await reply((await latest()).request, { error: 'invalid' })
  assert.equal(await input.inputValue(), '/wrong')
  await input.fill(manual)
  await clickIn('保存')
  assert.deepEqual((await latest()).command, { tool: 'xelatex', action: 'save', path: manual })
  await reply((await latest()).request, { state: { ...old, path: manual } })
  assert.equal(await dialog.count(), 0)
  await toolRow('xelatex').getByRole('button', { name: '重新检测' }).click()
  const earlier = await latest()
  await config('xelatex').click()
  assert.equal(await input.inputValue(), manual)
  await clickIn('保存')
  await reply((await latest()).request, { state: { ...old, path: manual } })
  await reply(earlier.request, { state: { ...old, path: manual, status: 'unavailable' } })
  assert.match(await toolRow('xelatex').innerText(), /路径可用/, '同路径保存也应淘汰旧复查')
  await toolRow('xelatex').getByRole('button', { name: '重新检测' }).click()
  assert.deepEqual((await latest()).command, { tool: 'xelatex', action: 'check' })
  await reply((await latest()).request, { state: { ...old, path: manual, status: 'unavailable' } })
  assert.ok((await toolRow('xelatex').innerText()).includes(manual))
  await toolRow('xelatex').getByRole('button', { name: '重新检测' }).click()
  await reply((await latest()).request, { state: { ...old, status: 'available', path: manual, missingRuntime: '../tex/draw.sty' } })
  const incomplete = await toolRow('xelatex').innerText()
  assert.match(incomplete, /缺少依赖文件/)
  assert.ok(incomplete.includes('../tex/draw.sty') && incomplete.includes(manual))
  await toolRow('xelatex').getByRole('button', { name: '重新检测' }).click()
  await reply((await latest()).request, { state: { ...old, status: 'available', path: manual } })
  assert.match(await toolRow('xelatex').innerText(), /路径可用/)
  assert.doesNotMatch(await toolRow('xelatex').innerText(), /draw\.sty/)
  await tools.locator('summary').press('Enter')

  // ---- #582 真实 SDK 语言消费：首帧与热切换，同一组件实例保留草稿 ----
  assert.equal(await page.evaluate(() => navigator.language), 'en-US', '对照浏览器语言固定为英文')
  const draft = fixtureRoot.locator('.scx-draft')
  await draft.fill('Keep this unsaved draft / 保留草稿')
  // 保存实际节点身份，而非只数工厂或装载次数（平台外壳会在换包时重建）。
  await fixtureRoot.evaluate((el) => {
    window.__localeFixtureRoot = el
    window.__localeFixtureDraft = el.querySelector('.scx-draft')
    window.__localeLoadGeneration = window.__loadGeneration
  })
  const expectLocalePaint = async (lang, text) => {
    await fixtureRoot.locator('.scx-locale').filter({ hasText: text }).waitFor()
    const paint = await fixtureRoot.locator('.scx-locale').evaluate((el) => {
      const cs = getComputedStyle(el)
      const rect = el.getBoundingClientRect()
      return { text: el.textContent, lang: el.dataset.locale, color: cs.color,
        visible: cs.display !== 'none' && cs.visibility === 'visible' && rect.width > 0 && rect.height > 0 }
    })
    assert.deepEqual(paint, { text, lang, color: 'rgb(178, 74, 214)', visible: true }, '组件文案及授权样式真实绘制')
    const title = page.locator('.vsidian-settings-title')
    await title.filter({ hasText: LOCALE_MESSAGES[lang]['settings.pageTitle'] }).waitFor()
    assert.equal(await title.isVisible(), true, '平台标题随同一语言源更新且可见')
    const customTab = area.getByRole('tab', { name: LOCALE_MESSAGES[lang]['addons.detailCustomViewTab'], exact: true })
    assert.equal(await customTab.isVisible(), true, '重建的详情外壳也使用新语言')
    assert.equal(await draft.inputValue(), 'Keep this unsaved draft / 保留草稿', '组件未保存输入跨语言切换保留')
    assert.equal(await fixtureRoot.evaluate((el) => el === window.__localeFixtureRoot &&
      el.querySelector('.scx-draft') === window.__localeFixtureDraft &&
      window.__loadGeneration === window.__localeLoadGeneration), true, '组件根与控件保持同一实例，未重新装载')
  }
  await expectLocalePaint('zh-cn', '组件语言：简体中文')
  for (const [lang, text] of [['en', 'Component language: English'], ['zh-cn', '组件语言：简体中文']]) {
    // 模拟真实宿主 general.language 保存后的两条广播；只走生产消息入口。
    await page.evaluate(({ lang, messages }) => {
      const post = (message) => window.dispatchEvent(new MessageEvent('message', { source: window, data: message }))
      post({ kind: 'settings.changed', values: { 'general.language': lang } })
      post({ kind: 'locale.changed', lang, messages })
    }, { lang, messages: LOCALE_MESSAGES[lang] })
    await expectLocalePaint(lang, text)
    await page.screenshot({ path: path.join(artifacts, `detail-locale-${lang}.png`) })
    // 与 settingsPage 相同的主题变量，核对图标墨迹、文字、焦点和窄窗折行。
    for (const [theme, width] of [['light', 1100], ['dark', 390]]) {
      const dark = theme === 'dark'
      const palette = await page.addStyleTag({ content: dark
        ? ':root { --vscode-editor-background:#1e1e1e; --vscode-editor-foreground:#ddd; --vscode-panel-border:#474750; --vscode-descriptionForeground:#aaa; --vscode-testing-iconPassed:#6a9955; --vscode-editorWarning-foreground:#cca700; --vscode-input-background:#333; --vscode-input-foreground:#ddd; --vscode-list-activeSelectionBackground:#094771; --vscode-list-activeSelectionForeground:#fff; }'
        : ':root { --vscode-testing-iconPassed:#247934; --vscode-editorWarning-foreground:#8b5a00; }' })
      await page.setViewportSize({ width, height: 760 })
      // 窄窗顶部导航会压缩主滚动区，逐个按键聚焦时必须可命中；整行留图使用更高的同宽视口。
      for (const action of [summary, toggle, button(LOCALE_MESSAGES[lang]['permissions.manage'])]) {
        await action.focus()
        assert.equal(await action.evaluate(el => {
          const r = el.getBoundingClientRect()
          const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
          return hit === el || el.contains(hit)
        }), true, '键盘聚焦控件不能被导航遮挡')
      }
      if (dark) await page.setViewportSize({ width, height: 1100 })
      await charts.scrollIntoViewIfNeeded()
      await button(LOCALE_MESSAGES[lang]['addons.control.download']).focus()
      await page.keyboard.press('Tab')
      const result = await charts.evaluate(el => {
        const statuses = Array.from(el.querySelectorAll('[role="status"]'))
        const buttons = [...el.querySelectorAll('button')]
        const cs = getComputedStyle(document.activeElement)
        const rect = el.getBoundingClientRect()
        return {
          ink: statuses.every(s => {
            const p = s.querySelector('path')
            const stroke = getComputedStyle(p).stroke
            return s.innerText.length > 0 && p.getBoundingClientRect().width > 0 &&
              stroke !== 'none' && stroke !== getComputedStyle(document.body).backgroundColor
          }),
          text: statuses.map(s => s.innerText), textColor: getComputedStyle(statuses[0]).color,
          fits: buttons.every(b => b.getBoundingClientRect().right <= rect.right + 1 && b.offsetHeight >= 26) &&
            rect.top >= el.closest('.vsidian-settings-main').getBoundingClientRect().top && rect.bottom <= innerHeight &&
            el.scrollWidth <= el.clientWidth + 1 && rect.left >= 0 && rect.right <= innerWidth,
          focus: [document.activeElement.innerText, cs.outlineStyle, cs.outlineWidth],
          toggle: el.querySelector('[role=switch]').offsetWidth,
        }
      })
      await charts.screenshot({ path: path.join(artifacts, `settings-controls-${theme}-${lang}.jpg`), quality: 78 })
      assert.deepEqual(result, { ink: true, fits: true, toggle: 36,
        text: lang === 'en' ? ['Off', 'Not installed', 'Built in', 'Not granted'] : ['已关闭', '未安装', '已内置', '未授权'],
        textColor: dark ? 'rgb(221, 221, 221)' : 'rgb(48, 52, 59)',
        focus: [LOCALE_MESSAGES[lang]['addons.control.import'], 'solid', '2px'] }, '状态与动作实际可见且有键盘焦点')
      const dict = LOCALE_MESSAGES[lang]
      await tools.locator('summary').press('Enter')
      await toolRow('pdftocairo').getByRole('button', { name: dict['addons.control.configure'] }).press('Enter')
      await clickIn(dict['addons.tool.detect'])
      const candidates = [
        { path: '/usr/local/2025/bin/pdftocairo', versionHint: '2025' },
        { path: '/opt/apps/Poppler-25.07.0/Library/bin/with-a-very-long-directory-name/pdftocairo', versionHint: '25.07.0' },
      ]
      await reply((await latest()).request, { state: { ...host, tool: 'pdftocairo', status: 'unconfigured' }, candidates })
      assert.equal(await input.inputValue(), '', '多项不能擅自代选')
      const options = dialog.getByRole('radio')
      assert.equal(await options.count(), 2)
      for (const { path, versionHint } of candidates) {
        assert.ok((await dialog.innerText()).includes(path))
        assert.ok((await dialog.innerText()).includes(versionHint))
      }
      await options.last().press('Space')
      assert.equal(await input.inputValue(), candidates[1].path)
      const paint = await dialog.evaluate(el => {
        const rect = el.getBoundingClientRect()
        const cs = getComputedStyle(el)
        return {
          visible: rect.left >= 0 && rect.top >= 0 && rect.right <= innerWidth && rect.bottom <= innerHeight &&
            el.scrollWidth <= el.clientWidth + 1 && cs.color !== cs.backgroundColor,
          ink: [...el.querySelectorAll('button, label')].every(item => {
            const box = item.getBoundingClientRect()
            return box.height >= 16 && box.left >= rect.left && box.right <= rect.right && getComputedStyle(item).visibility === 'visible'
          }),
          radius: cs.borderRadius,
        }
      })
      await dialog.screenshot({ path: path.join(artifacts, `tool-picker-${theme}-${lang}.jpg`), quality: 80 })
      assert.deepEqual(paint, { visible: true, ink: true, radius: '8px' })
      await page.keyboard.press('Escape')
      await tools.locator('summary').press('Enter')
      await palette.evaluate(el => el.remove())
    }
    await page.setViewportSize({ width: 1100, height: 760 })
  }

  // ---- 2. 作用域切换真实传至组件：工作区标签 → 夹具回显 workspace ----
  await page.getByRole('tab', { name: zhCn['addons.scopeWorkspace'], exact: true }).click()
  await fixtureRoot.locator('.scx-scope:not(.scx-locale)').filter({ hasText: 'scope=workspace' }).waitFor()
  // 次级「基础设置」页签：表单呈现且写入带 workspace scope（显示值与写入目标一致）
  await page.getByRole('tab', { name: zhCn['addons.detailBasicsViewTab'], exact: true }).click()
  const flagToggle = area.locator('input[data-addon-setting="flag"]')
  await flagToggle.waitFor()
  await flagToggle.click()
  await page.waitForFunction(() => window.sentMessages.some((m) => m.kind === 'addons.settingsUpdate' && m.scope === 'workspace' && m.values.flag === false))

  // ---- 3. 搜索定位交给自绘页：def 条目点击 → 夹具收到目标并切回自绘页视图 ----
  const search = page.locator('input.vsidian-settings-search')
  await search.fill('开关项')
  const defHit = page.locator('.vsidian-settings-result', { hasText: zhCn['settings.addonSettingsSection'] }).filter({ hasText: '开关项' }).first()
  await defHit.waitFor()
  await defHit.click()
  await area.waitFor()
  // 定位落点交给组件：夹具回显目标并标记；平台不描自己的表单、视图回自绘页
  await fixtureRoot.waitFor()
  const locatePaint = await fixtureRoot.locator('.scx-locate').evaluate((el) => ({
    text: el.textContent, located: el.getAttribute('data-located'), color: getComputedStyle(el).color,
  }))
  assert.equal(locatePaint.text, 'locate=def:flag', '定位目标经 settingsContext 交付（页内 Tab 与控件定位由组件承接）')
  assert.equal(locatePaint.located, 'def:flag', '夹具标记页内定位消费')
  assert.equal(locatePaint.color, 'rgb(178, 74, 214)', '定位回显行计算色（绘制层）')
  assert.equal(await area.locator('.vsidian-settings-item-located').count(), 0, '平台不描自己的表单（不是切回表单）')
  assert.equal(await area.locator('.vsidian-addons-detail-tab').first().getAttribute('aria-selected'), 'true', '定位后详情保持自绘页视图')
  await page.screenshot({ path: path.join(artifacts, 'detail-locate-delivered.png') })

  // ---- 4. 故障暂停：自绘代码撤下（卸载指令 → 夹具移除），基础控件 + 排障块呈现 ----
  await page.evaluate(() => {
    window.__hostState.faulted = true
    window.dispatchEvent(new MessageEvent('message', { source: window, data: {
      kind: 'addonPage.directive', directive: { type: 'addon.unload',
        addonId: window.__hostState.mountedPage, generation: window.__loadGeneration },
    } }))
    window.__hostState.mountedPage = null
    post0()
    function post0() {
      const post = (message) => window.dispatchEvent(new MessageEvent('message', { source: window, data: message }))
      post(window.__addonsState())
      post(window.__settingsState())
    }
  })
  await area.locator('.vsidian-addons-fault-troubleshoot').waitFor()
  assert.equal(await area.locator('.scx-settings-root').count(), 0, '故障后自绘内容撤下')
  assert.equal(await area.locator('.vsidian-addons-detail-tab').count(), 0, '故障后双视图页签退场（基础表单整页形态）')
  await area.locator('input[data-addon-setting="flag"]').waitFor()
  await page.screenshot({ path: path.join(artifacts, 'detail-faulted-basics.png') })

  // ---- 5. 重试恢复：faulted 复原 → 详情再次自动开页 → 夹具重新装载回显 ----
  await page.evaluate(() => {
    window.__hostState.faulted = false
    const post = (message) => window.dispatchEvent(new MessageEvent('message', { source: window, data: message }))
    post(window.__addonsState())
    post(window.__settingsState())
  })
  await page.waitForFunction((id) => window.sentMessages.filter((m) => m.kind === 'addons.openAddonPage' && m.addonId === id).length >= 2, ADDON_ID)
  await area.locator('.vsidian-addons-addonpage .scx-settings-root').waitFor()

  // ---- 6. 切换到无自绘页组件：详情为表单、自绘页卸载（残留挂载撤除） ----
  await page.evaluate(() => { window.sentMessages.length = 0 })
  await page.getByRole('button', { name: 'PlainB', exact: true }).click()
  await page.waitForFunction((id) => window.sentMessages.some((m) => m.kind === 'addons.settingsOpen' && m.addonId === id), PLAIN_ID)
  // 等原桥对账完成，提前把 mountedPage 置空会跳过旧代次的真实卸载。
  await page.waitForFunction(() => window.sentMessages.some((m) =>
    m.kind === 'addonPage.outbound' && m.outbound.type === 'addon.unloaded' && m.outbound.outcome.ok),
  undefined, { timeout: 5000 })
  await page.locator('.vsidian-addons-settings input[data-addon-setting="flag"]').waitFor()
  assert.equal(await area.locator('.scx-settings-root').count(), 0, '切换组件后他组件自绘内容让位')
  assert.equal(await area.locator('.vsidian-addons-detail-tab').count(), 0, '无自绘页组件为整页表单形态')
  await page.waitForFunction(() => window.sentMessages.some((m) => m.kind === 'addons.closeAddonPage'), undefined, { timeout: 3000 }).catch(() => {})
  const closedPage = await page.evaluate(() => window.sentMessages.some((m) => m.kind === 'addons.closeAddonPage'))
  assert.equal(closedPage, true, '切换到无自绘页组件时撤下残留挂载（单一组件身份）')

  // ---- 7. #792 真实装载器慢启动、重复跳转、重绘与跨组件反馈回收 ----
  await page.setViewportSize({ width: 1000, height: 480 })
  await page.evaluate(() => {
    window.__holdLoad = true
    window.__toastCount = 0
    new MutationObserver((changes) => {
      for (const change of changes) for (const node of change.addedNodes) {
        if (node.classList?.contains('vsidian-toast')) window.__toastCount++
      }
    }).observe(document.querySelector('.vsidian-toast-container'), { childList: true })
  })
  const navigate = async (addon, entry, text) => page.evaluate(({ addon, entry, text }) => {
    window.dispatchEvent(new MessageEvent('message', { source: window, data: {
      kind: 'settings.focusSection', section: 'addon-settings', entry: `addon:${addon}/${entry}`,
      addonToast: { severity: 'warning', text: { zh: text, en: 'Check the path' } },
    } }))
  }, { addon, entry, text })
  const toast = page.locator('.vsidian-toast')
  const paint = async (target, text, count) => {
    await toast.filter({ hasText: text }).waitFor({ timeout: 5000 })
    await page.waitForFunction(() => getComputedStyle(document.querySelector('.vsidian-toast')).opacity === '1')
    const state = await page.evaluate(() => {
      const located = document.querySelectorAll('.vsidian-settings-item-located')
      const row = located[0]
      const toast = document.querySelector('.vsidian-toast')
      const box = row?.getBoundingClientRect()
      const bubble = toast.getBoundingClientRect()
      return { count: located.length, outline: row && getComputedStyle(row).outlineColor,
        width: row && getComputedStyle(row).outlineWidth, inView: box?.height > 0 && box.top > 0 && box.bottom < bubble.top,
        background: getComputedStyle(toast).backgroundColor, toastCount: window.__toastCount,
        toastInView: bubble.height > 0 && bubble.bottom <= innerHeight, scrolled: document.querySelector('.vsidian-settings-main').scrollTop > 0 }
    })
    await page.screenshot({ path: path.join(artifacts, `settings-navigation-${count}.jpg`), quality: 82 })
    assert.deepEqual(state, { count: 1, outline: 'rgb(38, 135, 212)', width: '1px', inView: true,
      background: 'rgb(255, 247, 219)', toastCount: count, toastInView: true, scrolled: true }, '唯一落点已滚入视口、描边和提示均真实绘制')
    assert.equal(await target.count(), 1, '只高亮对应行或组')
    assert.equal(await toast.count(), 1)
  }
  await navigate(ADDON_ID, 'group:runtime', '旧目标')
  await page.waitForFunction(() => !!window.__releaseLoad, undefined, { timeout: 5000 })
  await navigate(ADDON_ID, 'def:source', '请先下载或导入运行资源')
  assert.equal(await toast.count(), 0, '装载未完成时不提前提示')
  await page.evaluate(() => window.__releaseLoad())
  await paint(fixtureRoot.locator('details[open] .scx-source.vsidian-settings-item-located'), '请先下载或导入运行资源', 1)
  await page.evaluate(() => {
    for (const data of [window.__addonsState(), window.__settingsState()]) {
      window.dispatchEvent(new MessageEvent('message', { source: window, data }))
    }
  })
  assert.equal(await page.evaluate(() => window.__toastCount), 1, '常规回显不重放提示')
  await navigate(ADDON_ID, 'group:runtime', '请选择运行资源')
  await paint(fixtureRoot.locator('details[open].vsidian-settings-item-located'), '请选择运行资源', 2)
  await navigate(ADDON_ID, 'group:runtime', '请选择运行资源')
  await paint(fixtureRoot.locator('details[open].vsidian-settings-item-located'), '请选择运行资源', 3)
  await area.locator('.vsidian-settings-item-located').waitFor({ state: 'detached', timeout: 3000 })
  await page.getByRole('button', { name: 'PlainB', exact: true }).click()
  await area.locator('input[data-addon-setting="flag"]').waitFor()
  assert.equal(await toast.count(), 0, '切到另一组件即撤下旧提示')
  await navigate(PLAIN_ID, 'def:source', '请填写路径')
  await paint(area.locator('.vsidian-settings-item-located [data-addon-setting="source"]'), '请填写路径', 4)

  // 从本组件权限行只定位本组件，即使另一条记录的来源和目标完全相同。
  await page.evaluate(() => { window.__holdLoad = false })
  await navigate(ADDON_ID, 'def:flag', '开关')
  await summary.press('Enter')
  await button('管理权限').press('Enter')
  await page.waitForFunction(() => window.sentMessages.some(m => m.kind === 'permissions.get'))
  await page.evaluate(id => {
    const record = { operation: 'read', source: 'a.md', scope: 'note', scopePath: 'a.md', target: '/assets/a', kind: 'file', options: [] }
    window.dispatchEvent(new MessageEvent('message', { source: window, data: { kind: 'permissions.state', host: 'local',
      records: [{ ...record, id: 1, consumer: 'addon:other' }, { ...record, id: 2, consumer: 'addon:' + id }] } }))
  }, ADDON_ID)
  const located = page.locator('.vsidian-permission.vsidian-settings-item-located')
  assert.ok((await located.innerText({ timeout: 3000 })).includes(ADDON_ID))

  assert.deepEqual(errors, [], '页面不得有未捕获异常')
  console.log('[#553/#582/#792/#799/#801] 组件设置详情浏览器回归通过（双语/明暗/窄窗/键盘/组合控件/工具识别与复查/权限定位/实例与草稿/作用域/故障恢复/慢装载与重复跳转/唯一高亮/目标页轻提示）')
} finally {
  assetServer.close()
  await browser.close()
}
