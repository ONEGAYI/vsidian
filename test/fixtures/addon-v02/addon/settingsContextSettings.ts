// #553 测试组件设置页上下文消费夹具（模拟组件作者用 sdk.settingsContext
// 在自身设置页对齐作用域与搜索定位）。挂载行为：
// - mountRoot 渲染两行只读回显：作用域行（scope=…;hasWorkspace=…）与
//   定位行（locate=def:键 / locate=none）——初始值经 scopeState()/
//   locateTarget() 拉取，后续变化经 onScopeChange/onLocateTarget 订阅
//   更新（自绘控件的显示值与平台作用域一致性的消费样例）；
// - 定位目标到达时给定位行加 data-located 标记（页内定位消费的可观测
//   信号——浏览器断言锚点）；
// - #582 只经 sdk.locale 获取平台生效语言并订阅热更，自有字典更新文案，
//   不替换根或输入控件（未保存草稿在平台外壳重渲染后仍保留）。
import { defineAddonPage } from 'vsidian-addon-sdk'
import type { VsidianAddonPageSdk } from '../../../../src/shared/addonPage'
import type {
  AddonSettingsLocateTarget,
  AddonSettingsScopeSnapshot,
} from '../../../../src/shared/addonSettingsContextApi'

const ADDON_ID = 'vsidian-test-fixture.settings-context'
const COPY = {
  en: { language: 'Component language: English', draft: 'Unsaved draft', group: 'Runtime', source: 'Source path' },
  'zh-cn': { language: '组件语言：简体中文', draft: '未保存的草稿', group: '运行资源', source: '资源路径' },
}

defineAddonPage(ADDON_ID, (sdk: VsidianAddonPageSdk) => {
  const root = sdk.mountRoot()
  if (!root) {
    throw new Error('设置页 SDK 未提供挂载根')
  }
  root.className = 'scx-settings-root'
  const context = sdk.settingsContext
  if (!context) {
    throw new Error('设置页 SDK 未提供 settingsContext 面')
  }
  const locale = sdk.locale
  if (!locale) {
    throw new Error('设置页 SDK 未提供 locale 面')
  }

  const localeLine = document.createElement('p')
  // 复用本组件已授权的样式；绘制层断言同时证明样式与语言文案可见。
  localeLine.className = 'scx-locale scx-scope'
  const draft = document.createElement('input')
  draft.className = 'scx-draft'
  draft.type = 'text'
  const group = document.createElement('details')
  group.className = 'scx-resources'
  const summary = document.createElement('summary')
  const source = document.createElement('p')
  source.className = 'scx-source'
  group.append(summary, source)
  const renderLocale = (lang: string): void => {
    const copy = lang === 'zh-cn' ? COPY['zh-cn'] : COPY.en
    localeLine.textContent = copy.language
    localeLine.dataset.locale = lang
    draft.setAttribute('aria-label', copy.draft)
    draft.placeholder = copy.draft
    summary.textContent = copy.group
    source.textContent = copy.source
  }
  renderLocale(locale.get())
  locale.onChange(renderLocale)

  const scopeLine = document.createElement('p')
  scopeLine.className = 'scx-scope'
  const locateLine = document.createElement('p')
  locateLine.className = 'scx-locate'
  const render = (scope: AddonSettingsScopeSnapshot, target: AddonSettingsLocateTarget | null): void => {
    scopeLine.textContent = `scope=${scope.scope};hasWorkspace=${scope.hasWorkspace}`
    locateLine.textContent = target === null ? 'locate=none' : `locate=${target.kind}:${target.key}`
    if (target !== null) {
      locateLine.setAttribute('data-located', `${target.kind}:${target.key}`)
    } else {
      locateLine.removeAttribute('data-located')
    }
  }

  render(context.scopeState(), context.locateTarget())
  context.onScopeChange((scope) => render(scope, context.locateTarget()))
  context.onLocateTarget((target) => render(context.scopeState(), target))
  root.append(scopeLine, locateLine, localeLine, draft, group)
  // #799 既有自绘内容不改。另用可选标准控件组合一组；状态来自组件而非私有 DOM。
  const ui = sdk.settingsControls
  if (ui) {
    const title = { zh: '图表', en: 'Charts' }
    const model = (checked: boolean) => ({
      label: title,
      status: checked
        ? { tone: 'ready' as const, text: { zh: '已启用', en: 'Enabled' } }
        : { tone: 'neutral' as const, text: { zh: '已关闭', en: 'Off' } },
      toggle: { checked, onChange: (value: boolean) => {
        row.update(model(value))
        pack.update({ ...runtime, required: value })
      } },
    })
    const row = ui.expandable(model(false))
    row.element.className += ' scx-charts'
    const runtime = {
      kind: 'package' as const, resource: 'engine', label: { zh: '便携运行包', en: 'Portable runtime' },
      description: { zh: '引擎、字体和模板', en: 'Engine, fonts and templates' },
    }
    const pack = ui.resource({ ...runtime, required: false })
    const bundled = ui.resource({ kind: 'bundled', label: { zh: '语法解析器', en: 'Syntax parser' } })
    const scope = { operation: 'read' as const, source: 'notes/diagram.md', target: '../assets/series.csv' }
    // 浏览器示例用组件自己的状态模拟请求回执；控件本身无授权能力。
    const request = () => access.update({ ...scope, granted: true, revoke })
    const revoke = () => access.update({ ...scope, granted: false, request })
    const access = ui.permission({ ...scope, granted: false, request })
    row.content.append(pack.element, bundled.element, access.element)
    root.append(row.element)
    if (ui.toolPicker) {
      const tools = ui.expandable({ label: { zh: '系统工具', en: 'System tools' } })
      tools.element.classList.add('scx-tools')
      for (const [tool, label] of [['xelatex', 'XeLaTeX'], ['xdvipdfmx', 'xdvipdfmx'], ['pdftocairo', 'pdftocairo']]) {
        const item = ui.resource({ kind: 'tool', tool, label, required: false })
        item.element.dataset.tool = tool
        tools.content.append(item.element)
      }
      root.append(tools.element)
    }
  }
  // #792 等控件挂好再订阅。无须读平台 DOM，也不自行计时、弹气泡或猜滚动容器。
  context.onLocateTarget((target) => {
    if (target?.kind === 'def' && target.key === 'source') context.revealTarget?.(target, source)
    if (target?.kind === 'group' && target.key === 'runtime') context.revealTarget?.(target, group)
  })
})
