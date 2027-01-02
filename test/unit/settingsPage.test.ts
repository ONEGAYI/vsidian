// @vitest-environment jsdom
// 设置页 UI 契约（#33）：页面归属 Vsidian（标题）、空状态（无占位开关）、
// fixture 定义渲染、快照回显、变更上送（settings.set）与权威值恢复
// （宿主拒绝后以 settings.snapshot 回滚显示）。
// #93 起：框架标题经 t() 取词——本文件装配生产 zh-cn 语言包（装配三径之
// 单测注入），断言与字典同源（不再复制字面量）。#95 起设置项定义经
// titleKey/descriptionKey 取词，fixture 定义复用生产词条键。
import { describe, it, expect, afterEach, vi } from 'vitest'
import {
  SettingsPageView,
  SETTINGS_PAGE_CLASS_NAMES,
  type SettingsPageDelegateGroup,
  type SettingsPageSection,
} from '../../src/webview/settingsPageView'
import { PRODUCTION_SETTING_DEFINITIONS, type SettingDefinition } from '../../src/shared/settings'
import { installLocale } from '../../src/shared/i18n'
import { en } from '../../src/shared/locales/en'
import { zhCn } from '../../src/shared/locales/zh-cn'
import { AppearanceSection } from '../../src/webview/appearanceSettings'
import { EditorThemeSelectionSection } from '../../src/webview/editorThemeSettings'
import { AddonThemesStore, ThemeSelectionSection } from '../../src/webview/themeSettings'
import { CssSnippetSettingsSection } from '../../src/webview/cssSnippetSettings'
import { StyleReferenceSection } from '../../src/webview/styleReferenceSettings'
import { KeybindingSettingsSection } from '../../src/webview/keybindingSettings'
import { IndexMaintenanceSection } from '../../src/webview/indexMaintenanceSettings'
import { ExportSettingsSection } from '../../src/webview/exportSettings'
import { PermissionSection } from '../../src/webview/permissionSettings'
import { WordSegmentSection } from '../../src/webview/wordSegmentSettings'
import {
  STYLE_GUIDE_CATEGORIES,
  STYLE_GUIDE_EN_OVERRIDES,
  STYLE_GUIDE_ENTRIES,
  STYLE_GUIDE_VARIABLE_ALIASES,
  STYLE_GUIDE_VERSION,
} from '../../src/webview/styleGuideData'
import type { StyleReferenceDataPayload } from '../../src/shared/protocol'

const FIXTURE_STYLE_DATA: StyleReferenceDataPayload = {
  version: STYLE_GUIDE_VERSION,
  variableAliases: STYLE_GUIDE_VARIABLE_ALIASES,
  categories: STYLE_GUIDE_CATEGORIES,
  entries: STYLE_GUIDE_ENTRIES,
  enOverrides: STYLE_GUIDE_EN_OVERRIDES,
  hasEnOverrides: true,
}

installLocale('zh-cn', zhCn)

it('PDF 详情沿用标准分组，一级页和搜索不重复列出', () => {
  const section = new ExportSettingsSection()
  const { parent, view } = makeView(PRODUCTION_SETTING_DEFINITIONS, [], [section])
  view.selectSection(section.id)
  const link = parent.querySelector('[data-settings-detail="pdfExport.advanced"]')
  expect(link?.closest('.vsidian-settings-group')?.querySelector('[data-setting-key="pdfExport.paper"]')).toBeTruthy()
  expect(parent.querySelector('[data-setting-key="pdfExport.headerTitle"]')).toBeNull()
  const search = parent.querySelector<HTMLInputElement>('input[type=search]')!
  search.value = zhCn['setting.pdfExportHeaderTitle.title']
  search.dispatchEvent(new Event('input'))
  const hits = [...parent.querySelectorAll<HTMLButtonElement>('.vsidian-settings-result')]
    .filter(button => button.querySelector('strong')?.textContent === search.value)
  expect(hits).toHaveLength(1)
  hits[0]!.click()
  expect(parent.querySelector('.vsidian-settings-detail [data-setting-key="pdfExport.headerTitle"]')).toBeTruthy()
  view.dispose()
})

it('详情页按所属分页登记：独立于字体页，可恢复、定位、回退并释放监听', () => {
  const postMessage = vi.fn()
  const dispose = vi.fn()
  const section: SettingsPageSection = {
    id: 'fixture', title: 'Fixture', icon: 'editor', description: '', entries: [],
    mount(parent) { parent.append(document.createElement('article')) },
    details: [{
      id: 'nested', titleKey: 'settings.generalSection', target: 'article',
      keys: ['editor.lineNumbers'], summary: () => 'Custom',
      mount({ container, renderRows }) {
        renderRows(container, ['editor.lineNumbers'])
        return { dispose }
      },
    }],
  }
  const root = document.createElement('div')
  document.body.append(root)
  const view = new SettingsPageView({ postMessage }, PRODUCTION_SETTING_DEFINITIONS, [section])
  view.mount(root)
  view.selectSection('fixture')
  const link = () => root.querySelector<HTMLButtonElement>('[data-settings-detail="nested"]')
  const field = () => root.querySelector('[data-setting-key="editor.lineNumbers"]')
  expect(link()?.textContent).toContain('Custom')
  link()!.click()
  expect(field()).not.toBeNull()
  const { state } = postMessage.mock.calls.at(-1)![0]
  expect(state.detail).toBe('nested')
  view.selectSection('editor')
  expect(dispose).toHaveBeenCalledOnce()
  view.selectSection('fixture', undefined, 0, state)
  expect(field()).not.toBeNull()
  root.querySelector<HTMLButtonElement>('.vsidian-settings-breadcrumb button')!.click()
  expect(document.activeElement).toBe(link())
  view.selectSection('fixture', 'editor.lineNumbers')
  expect(document.activeElement).toBe(field())
  view.selectSection('fixture', undefined, 0, { detail: 'missing' })
  expect(link()).not.toBeNull()
  view.dispose()
  root.remove()
})

describe('#795 权限管理页', () => {
  it('按权限类型分组，明示执行宿主、目标、使用方与来源；只能上送记录号和显式范围，切换以宿主推送为准', () => {
    const postMessage = vi.fn()
    const section = new PermissionSection({ postMessage })
    const parent = document.createElement('div')
    const dispose = section.mount(parent)
    expect(postMessage).toHaveBeenCalledWith({ kind: 'permissions.get' })
    const row = { id: 1, source: '/notes/B.md', scope: 'note', scopePath: '/notes/B.md',
      consumer: 'builtin.image', operation: 'read', target: '/data', kind: 'directory', options: ['directory', 'global'] }
    const exec = { ...row, id: 2, kind: 'program', target: '/bin/run', operation: 'execute', consumer: 'example.tool',
      scope: 'workspace', scopePath: '/notes', options: [] }
    const update = (records: unknown[]) => section.handleHostMessage({ kind: 'permissions.state', host: 'ssh · lab-a', records })
    update([exec, row])
    expect(parent.textContent).toContain('ssh · lab-a')
    const groups = parent.querySelectorAll<HTMLElement>('.vsidian-settings-group')
    expect(groups).toHaveLength(2)
    expect(groups[0]?.textContent).toContain(zhCn['permissions.images'])
    expect(groups[0]?.textContent).toContain(row.target)
    expect(groups[0]?.textContent).toContain(row.source)
    expect(groups[1]?.textContent).toContain(exec.consumer)
    expect(groups[1]?.textContent).toContain(exec.target)
    expect(groups[1]?.textContent).toContain(exec.source)
    const select = groups[0]!.querySelector<HTMLSelectElement>('.vsidian-permission-actions select')!
    expect([...select.options].map(o => o.value)).toEqual(['', 'directory', 'global'])
    expect(postMessage).toHaveBeenCalledTimes(1)
    select.value = 'global'
    select.dispatchEvent(new Event('change'))
    expect(postMessage).toHaveBeenLastCalledWith({ kind: 'permissions.expand', id: 1, scope: 'global' })
    expect(select.value).toBe('')
    expect(groups[0]!.textContent).toContain(row.source)
    groups[1]!.querySelector('button')!.click()
    expect(postMessage).toHaveBeenLastCalledWith({ kind: 'permissions.revoke', id: 2 })
    update([row])
    expect(parent.textContent).toContain(zhCn['permissions.emptyExecute'])
    dispose()
  })

  it('旧版逐程序记录按使用方、来源和范围合并；筛选只影响当前组，更新保留选择，最后一项消失后复位', () => {
    const postMessage = vi.fn()
    const section = new PermissionSection({ postMessage })
    const parent = document.createElement('div')
    const dispose = section.mount(parent)
    const base = { source: '/notes/B.md', scope: 'note', scopePath: '/notes/B.md', options: ['directory'],
      kind: 'program', operation: 'execute', consumer: 'addon:diagram', consumerLabel: 'Diagram (diagram)' }
    const rows = [{ ...base, id: 1, target: '/tools/compile' },
      { ...base, id: 2, target: '/tools/convert' },
      { ...base, id: 3, target: '/tools/compile', consumer: 'addon:other', consumerLabel: 'Other (other)' },
      { ...base, id: 4, target: '/tools/convert', scope: 'directory', scopePath: '/notes', options: [] },
      { ...base, id: 5, target: '/tools/compile', source: '/notes/C.md', scopePath: '/notes/C.md' },
      { ...base, id: 6, target: '/data/table', operation: 'read', kind: 'file' }]
    const update = (records: unknown[]) => section.handleHostMessage({ kind: 'permissions.state', host: 'local', records })
    update(rows)
    const execute = () => parent.querySelectorAll('.vsidian-settings-group')[1]!
    const items = () => execute().querySelectorAll<HTMLElement>('.vsidian-permission')
    expect(items()).toHaveLength(4)
    const first = items()[0]!
    expect(first.textContent).toContain('/tools/compile')
    expect(first.textContent).toContain('/tools/convert')
    expect(first.querySelectorAll('.vsidian-settings-item-title')).toHaveLength(1)
    const expand = first.querySelector('select')!
    expand.value = 'directory'
    expand.dispatchEvent(new Event('change'))
    expect(postMessage).toHaveBeenLastCalledWith({ kind: 'permissions.expand', ids: [1, 2], scope: 'directory' })
    first.querySelector<HTMLButtonElement>('.vsidian-permission-actions button')!.click()
    expect(postMessage).toHaveBeenLastCalledWith({ kind: 'permissions.revoke', ids: [1, 2] })
    const filter = () => execute().querySelector<HTMLSelectElement>('.vsidian-permission-filter')!
    expect([...filter().options].map(o => o.value)).toEqual(['', 'addon:diagram', 'addon:other'])
    filter().value = 'addon:other'
    filter().dispatchEvent(new Event('change'))
    expect(items()).toHaveLength(1)
    expect(items()[0]!.textContent).toContain('Other (other)')
    expect(parent.textContent).toContain('/data/table')
    update(rows)
    expect(filter().value).toBe('addon:other')
    update(rows.filter(row => row.id !== 3))
    expect(filter().value).toBe('')
    expect(items()).toHaveLength(3)
    dispose()
  })

  it('同一路径的不同调用入口与旧身份可区分，单项撤销只提交该记录', () => {
    const postMessage = vi.fn()
    const section = new PermissionSection({ postMessage })
    const parent = document.createElement('div')
    const dispose = section.mount(parent)
    const row = { operation: 'execute', source: '/notes/b.md', scope: 'note', scopePath: '/notes/b.md',
      target: '/tools/multi', consumer: 'addon:example', kind: 'program', options: [] }
    section.handleHostMessage({ kind: 'permissions.state', host: 'local', records: [
      { ...row, id: 1 }, { ...row, id: 2, tool: 'draw', entryPath: '/bin/draw' },
      { ...row, id: 3, tool: 'convert', entryPath: '/bin/convert' }, { ...row, id: 4, tool: 'draw', entryPath: '/bin/draw' },
    ] })
    const buttons = [...parent.querySelectorAll<HTMLButtonElement>('.vsidian-permission-target button')]
    expect(new Set(buttons.map(b => b.getAttribute('aria-label'))).size).toBe(4)
    expect(buttons[2].getAttribute('aria-label')).toContain('/bin/convert')
    expect(parent.textContent).toContain('/tools/multi')
    expect(parent.textContent).toContain('/bin/draw')
    buttons[1].click()
    expect(postMessage).toHaveBeenLastCalledWith({ kind: 'permissions.revoke', id: 2 })
    dispose()
  })

  it('权限卡片展示可读使用方名、无重复词的适用范围与无空单元格的全局范围', () => {
    const postMessage = vi.fn()
    const section = new PermissionSection({ postMessage })
    const parent = document.createElement('div')
    const dispose = section.mount(parent)
    section.handleHostMessage({
      kind: 'permissions.state',
      host: '本机（dev）',
      records: [
        {
          id: 10, consumer: 'addon:onegayi.demo', consumerLabel: 'Demo Add-on (onegayi.demo)',
          operation: 'read', source: '/notes/a.md', scope: 'directory', scopePath: '/notes',
          target: '/shared/pic.png', kind: 'file', options: ['global'],
        },
        {
          id: 11, consumer: 'addon:onegayi.fallback',
          operation: 'read', source: '/notes/b.md', scope: 'global',
          target: '/shared', kind: 'directory', options: [],
        },
      ],
    })
    const items = parent.querySelectorAll<HTMLElement>('.vsidian-permission')
    expect(items).toHaveLength(2)
    expect(items[0]!.textContent).toContain('Demo Add-on (onegayi.demo)')
    expect(items[0]!.textContent).not.toContain('addon:onegayi.demo')
    expect(items[0]!.textContent).toContain('适用范围：当前目录及子目录')
    expect(items[0]!.textContent).not.toContain('来源：来源')
    expect(items[0]!.textContent).toContain(zhCn['permissions.original'])
    expect(items[1]!.textContent).toContain('onegayi.fallback')
    expect(items[1]!.textContent).not.toContain('addon:onegayi.fallback')
    const dds = [...items[1]!.querySelectorAll('dd')].map(el => el.textContent)
    expect(dds).toContain(zhCn['permissions.scope.global'])
    expect(dds.every(text => (text ?? '').length > 0)).toBe(true)
    dispose()
  })
})

const FIXTURE_DEFS: readonly SettingDefinition[] = [
  {
    key: 'editor.lineNumbers',
    type: 'boolean',
    default: false,
    titleKey: 'setting.editorLineNumbers.title',
    descriptionKey: 'setting.editorLineNumbers.description',
  },
  { key: 'editor.htmlFadedSource', type: 'boolean', default: true, titleKey: 'setting.testFlag.title' },
]

function makeView(
  defs: readonly SettingDefinition[],
  editorGroups: readonly SettingsPageDelegateGroup[] = [],
  /** 附加分页（#332 起「文件与链接」等用例需要真实分页注册进侧栏） */
  sections: readonly SettingsPageSection[] = [],
): {
  view: SettingsPageView
  sent: unknown[]
  parent: HTMLElement
} {
  const sent: unknown[] = []
  const view = new SettingsPageView({ postMessage: (m) => sent.push(m) }, defs, sections, editorGroups)
  const parent = document.createElement('div')
  view.mount(parent)
  return { view, sent, parent }
}

/** 带文件与链接分页（IndexMaintenanceSection，#332 改名后承接）的装配 */
function makeViewWithFilesPage(defs: readonly SettingDefinition[]): ReturnType<typeof makeView> {
  return makeView(defs, [], [new IndexMaintenanceSection({ postMessage() {} })])
}

/** 点击侧栏导航项（按显示文本定位，生产注册表口径） */
function clickNav(parent: HTMLElement, title: string): void {
  const nav = [...parent.querySelectorAll<HTMLButtonElement>('.vsidian-settings-nav-item')]
    .find((b) => b.textContent === title)
  expect(nav, `应有「${title}」侧栏分页`).toBeTruthy()
  nav!.click()
}

/** 通过组标题查找设置组卡片。 */
function sectionByTitle(parent: HTMLElement, title: string): HTMLElement {
  const group = [...parent.querySelectorAll('.vsidian-settings-group')]
    .find((g) => g.querySelector('.vsidian-settings-group-title')?.textContent === title)
  expect(group, `应渲染「${title}」小节`).toBeTruthy()
  return group as HTMLElement
}

describe('#871 按需呈现 Callout 类型来源', () => {
  const a = { id: 'review', aliases: ['rv'], icon: 'lucide-check', color: '#bd1843', nameZh: '审阅', addonId: 'a.demo' }
  const b = { ...a, icon: 'zap', color: '#1c3', addonId: 'b.demo', nameZh: '复核' }
  const state = (version: number, sources = [a, b], selected = a.addonId) => ({
    kind: 'addonCallouts.snapshot', snapshot: { version, sources, selected: { review: selected } },
  })

  it('首次定位早于组件快照；保存失败回读、热更新与冲突消失不留下空组', () => {
    const { parent, view, sent } = makeView(PRODUCTION_SETTING_DEFINITIONS)
    document.body.append(parent)
    try {
      view.selectSection('display', 'callout-source:review')
      const group = () => parent.querySelector('.vsidian-callout-sources')
      expect(group()).toBeNull()
      view.handleHostMessage(state(1))
      expect(group()).toBe(parent.querySelector('.vsidian-settings-list')!.lastElementChild)
      expect(group()!.querySelectorAll('.vsidian-settings-item')).toHaveLength(1)
      const trigger = () => group()!.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]')!
      const selected = () => trigger().value
      expect(trigger()).toBe(document.activeElement)
      expect(group()!.querySelectorAll('button')).toHaveLength(1)
      trigger().click()
      expect(group()!.querySelectorAll('[role=menuitemradio]')).toHaveLength(2)
      expect(group()!.querySelectorAll('svg')).toHaveLength(4)
      group()!.querySelector<HTMLButtonElement>('button[value="b.demo"]')!.click()
      expect(trigger().getAttribute('aria-expanded')).toBe('false')
      expect(group()!.querySelector('[role=menu]')).toBeNull()
      expect(sent.at(-1)).toEqual({ kind: 'addonCallouts.select', id: 'review', addonId: 'b.demo' })
      view.handleHostMessage({ ...state(1), saved: false })
      expect(selected()).toBe('a.demo')
      expect(parent.textContent).toContain(zhCn['settings.saveFailed'])
      view.handleHostMessage(state(2, [a, b], b.addonId))
      expect(selected()).toBe('b.demo')
      expect(group()!.textContent).toContain('复核')
      view.handleHostMessage(state(3, [a]))
      view.handleHostMessage(state(2))
      expect(group()).toBeNull()
      expect(parent.querySelectorAll('.vsidian-settings-group')).toHaveLength(3)
    } finally {
      view.dispose()
      parent.remove()
    }
  })

  it('按标识、未选中中文名或组件显示名搜索，每个类型一项；失去冲突时立即离开结果', () => {
    const { parent, view } = makeView(PRODUCTION_SETTING_DEFINITIONS)
    const search = parent.querySelector<HTMLInputElement>('input[type=search]')!
    const results = () => [...parent.querySelectorAll<HTMLButtonElement>('.vsidian-settings-result')]
    view.handleHostMessage(state(1))
    view.handleHostMessage({ kind: 'addons.state', apiVersion: '1.10.0', draft: false, addons: [
      { id: 'b.demo', label: 'Team Ink', official: false, status: 'registered' },
    ] })
    for (const query of ['revIEW', '审阅', '复核', 'team ink']) {
      search.value = query
      search.dispatchEvent(new Event('input'))
      expect(results(), query).toHaveLength(1)
      results()[0]!.click()
      expect(parent.querySelector('.vsidian-callout-sources .vsidian-settings-item-located')).not.toBeNull()
    }
    search.value = 'Team Ink'
    search.dispatchEvent(new Event('input'))
    view.handleHostMessage(state(2, [a]))
    expect(results()).toHaveLength(0)
    view.dispose()
  })
})

describe('导出设置分页', () => {
  const makeExportView = () => makeView(PRODUCTION_SETTING_DEFINITIONS, [], [
    new IndexMaintenanceSection({ postMessage() {} }),
    new ExportSettingsSection(),
  ])

  it.each([['export', 'pdfExport.advanced'], ['index', 'hover.advanced']])(
    '%s 无页签状态，面包屑返回后重开不能恢复成上次详情', (section, detail) => {
      const { parent, sent, view } = makeExportView()
      view.selectSection(section, detail)
      expect(sent.at(-1)).toMatchObject({ kind: 'settings.uiState', section, state: { detail } })
      parent.querySelector<HTMLButtonElement>('.vsidian-settings-breadcrumb button')!.click()
      // 同页不带 state 表示只更新滚动；按宿主规则合并，再重放最近一次有效状态。
      const saved = sent.filter((m): m is { kind: string; state: unknown } =>
        !!m && typeof m === 'object' && 'kind' in m && m.kind === 'settings.uiState' && 'state' in m).at(-1)!
      view.selectSection(section, undefined, 0, saved.state)
      expect(parent.querySelector(`[data-settings-detail="${detail}"]`)).not.toBeNull()
      expect(parent.querySelector('.vsidian-settings-detail')).toBeNull()
      view.dispose()
    })

  it('独立侧栏页依次呈现通用 Markdown 和 PDF 卡片，没有空内容容器', () => {
    const { parent, view } = makeExportView()
    clickNav(parent, zhCn['settings.exportSection'])
    expect(parent.querySelector('.vsidian-settings-heading')?.textContent).toBe(zhCn['settings.exportSection'])
    expect(parent.querySelector('.vsidian-settings-subtitle')?.textContent).toBe(zhCn['settings.exportSectionDescription'])
    expect([...parent.querySelectorAll('.vsidian-settings-group-title')].map((node) => node.textContent))
      .toEqual([zhCn['settings.groupMarkdownExport'], zhCn['settings.groupPdfExport']])
    expect(parent.querySelectorAll('.vsidian-settings-section-content, .vsidian-settings-section-bare')).toHaveLength(0)
    expect(sectionByTitle(parent, zhCn['settings.groupMarkdownExport']).querySelectorAll('[data-setting-key^="markdownExport."]'))
      .toHaveLength(6)
    const pdf = sectionByTitle(parent, zhCn['settings.groupPdfExport'])
    const keys = (scope: HTMLElement) => [...scope.querySelectorAll<HTMLElement>('[data-setting-key^="pdfExport."]')]
      .map(el => el.dataset.settingKey!)
    const common = keys(pdf)
    expect(common).toEqual(['pdfExport.paper', 'pdfExport.orientation'])
    const link = pdf.querySelector<HTMLButtonElement>('[data-settings-detail="pdfExport.advanced"]')!
    expect(link.textContent).toContain('100%')
    view.handleHostMessage({ kind: 'settings.snapshot', values: {
      'pdfExport.scale': 1.15, 'pdfExport.marginMm': 0, 'pdfExport.browserPath': 'custom.exe',
      'pdfExport.headerTitle': false, 'pdfExport.customWidthMm': 230,
    } })
    expect(link.textContent).toContain('115%')
    expect(link.textContent).toContain('0 mm')
    link.click()
    expect(parent.querySelectorAll('.vsidian-settings-detail .vsidian-settings-group')).toHaveLength(3)
    expect([...common, ...keys(parent)].sort()).toEqual(PRODUCTION_SETTING_DEFINITIONS.map(d => d.key)
      .filter(key => key.startsWith('pdfExport.')).sort())
    expect(parent.querySelector<HTMLInputElement>('[data-setting-key="pdfExport.browserPath"]')?.value).toBe('custom.exe')
    expect(parent.querySelector<HTMLInputElement>('[data-setting-key="pdfExport.headerTitle"]')?.checked).toBe(false)
    expect(parent.querySelector<HTMLInputElement>('[data-setting-key="pdfExport.customWidthMm"]')?.value).toBe('230')
    expect(parent.querySelector('[data-setting-key^="markdownExport."]')).toBeNull()
    view.dispose()
  })

  it('导出侧栏保留纸张箭头，两组标题分别绘制 MD 和 PDF 徽标', () => {
    const { parent, view } = makeExportView()
    clickNav(parent, zhCn['settings.exportSection'])
    const glyphs = [...parent.querySelectorAll('button[aria-current="page"] svg, .vsidian-settings-group-title svg')]
    const fileTop = 'M14 3v4a1 1 0 0 0 1 1h4 M5 12V5a2 2 0 0 1 2-2h7l5 5v4'
    expect(glyphs.map(glyph => glyph.getAttribute('viewBox'))).toEqual(Array(3).fill('0 0 24 24'))
    expect(glyphs.map(glyph => glyph.querySelector('path')?.getAttribute('d'))).toEqual([
      'M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7z M14 2v6h6 M12 12v6 M9 15l3 3 3-3',
      `${fileTop} M5 21v-6l3 3.5 3-3.5v6 M14.5 15v6H16a3 3 0 0 0 3-3 3 3 0 0 0-3-3h-1.5Z`,
      `${fileTop} M4 18h1.5a1.5 1.5 0 0 0 0-3H4v6 M10 15v6h1.5a2.5 2.5 0 0 0 2.5-2.5v-1A2.5 2.5 0 0 0 11.5 15H10Z M17 18h2.5 M20 15h-3v6`,
    ])
    view.dispose()
  })

  it('两项图形开关均关时灰化格式和主题，任一重开就地恢复并保留选值', () => {
    const { parent, sent, view } = makeExportView()
    clickNav(parent, zhCn['settings.exportSection'])
    const format = parent.querySelector<HTMLSelectElement>('[data-setting-key="markdownExport.diagramFormat"]')!
    const theme = parent.querySelector<HTMLSelectElement>('[data-setting-key="markdownExport.diagramTheme"]')!
    const disabled = (control: HTMLSelectElement) => control.closest('.vsidian-settings-item-disabled') !== null
    expect(format.disabled).toBe(false)
    expect(theme.disabled).toBe(false)
    const values = {
      'markdownExport.convertEmbeddedDrawings': false,
      'markdownExport.renderMermaid': false,
      'markdownExport.diagramFormat': 'png', 'markdownExport.diagramTheme': 'follow',
    }
    view.handleHostMessage({ kind: 'settings.snapshot', values })
    expect([format, theme].every((control) => control.disabled && disabled(control))).toBe(true)
    expect([format.value, theme.value]).toEqual(['png', 'follow'])
    for (const key of ['markdownExport.renderMermaid', 'markdownExport.convertEmbeddedDrawings']) {
      view.handleHostMessage({ kind: 'settings.changed', values: { ...values, [key]: true } })
      expect([format, theme].every((control) => !control.disabled && !disabled(control))).toBe(true)
    }
    expect([format.value, theme.value]).toEqual(['png', 'follow'])
    format.value = 'svg'
    format.dispatchEvent(new Event('change'))
    expect(sent).toContainEqual({ kind: 'settings.set', values: { 'markdownExport.diagramFormat': 'svg' } })
    view.dispose()
  })

  it('全局搜索的 Markdown 与 PDF 设置均只归属「导出」，点击命中能定位设置行', () => {
    const { parent, view } = makeExportView()
    const search = parent.querySelector<HTMLInputElement>('input[type=search]')!
    for (const [title, key] of [
      [zhCn['setting.markdownExportDiagramFormat.title'], 'markdownExport.diagramFormat'],
      [zhCn['setting.pdfExportBrowserPath.title'], 'pdfExport.browserPath'],
    ] as const) {
      search.value = title
      search.dispatchEvent(new Event('input'))
      const results = parent.querySelectorAll<HTMLButtonElement>('.vsidian-settings-result')
      expect(results).toHaveLength(1)
      expect(results[0]!.querySelector('.vsidian-settings-result-category')?.textContent).toBe(zhCn['settings.exportSection'])
      results[0]!.click()
      if (key === 'pdfExport.browserPath') {
        expect(parent.querySelector('.vsidian-settings-breadcrumb button')?.textContent).toBe(zhCn['settings.exportSection'])
        expect(parent.querySelector('.vsidian-settings-breadcrumb h2')?.textContent).toBe(zhCn['settings.pdfDetail'])
      } else expect(parent.querySelector('.vsidian-settings-heading')?.textContent).toBe(zhCn['settings.exportSection'])
      expect(parent.querySelector(`.vsidian-settings-item-located [data-setting-key="${key}"]`)).not.toBeNull()
    }
    view.dispose()
  })
})

describe('页面结构（#33 归属与空状态）', () => {
  it('标题经 t() 取词：与字典 settings.pageTitle 同源（#93）', () => {
    const { parent } = makeView(FIXTURE_DEFS)
    const title = parent.querySelector(`.${SETTINGS_PAGE_CLASS_NAMES.title}`)
    expect(title?.textContent).toBe(zhCn['settings.pageTitle'])
    expect(title?.textContent).toContain('Vsidian')
    expect(title?.textContent).toContain('设置')
  })

  it('空定义表渲染空状态，不出现任何开关（渲染层空状态路径）', () => {
    const { parent } = makeView([])
    const empty = parent.querySelector(`.${SETTINGS_PAGE_CLASS_NAMES.empty}`)
    expect(empty, '应渲染空状态元素').toBeTruthy()
    expect(empty!.textContent).toBe(zhCn['settings.empty'])
    expect(parent.querySelectorAll('input')).toHaveLength(0)
    expect(parent.querySelectorAll('button')).toHaveLength(0)
  })

  it('生产注册表（#34 起）渲染真实开关：显示行号在「显示 → 实时预览」且默认勾选', () => {
    const { parent } = makeView(PRODUCTION_SETTING_DEFINITIONS)
    expect(parent.querySelector(`select.${SETTINGS_PAGE_CLASS_NAMES.select}`)).toBeTruthy()
    clickNav(parent, zhCn['settings.displaySection'])
    const live = sectionByTitle(parent, zhCn['settings.groupLivePreview'])
    const box = live.querySelector<HTMLInputElement>('[data-setting-key="editor.lineNumbers"]')!
    expect(box.getAttribute('aria-label')).toBe(zhCn['setting.editorLineNumbers.title'])
    expect(box.checked).toBe(true)
  })

  it('符号选区包裹（#124）渲染于编辑器页符号输入小节：标题/说明经 t() 取词、默认勾选', () => {
    const { parent } = makeView(PRODUCTION_SETTING_DEFINITIONS)
    clickNav(parent, zhCn['settings.editorCategory'])
    const item = [...sectionByTitle(parent, zhCn['settings.groupSymbols'])
      .querySelectorAll<HTMLElement>(`.${SETTINGS_PAGE_CLASS_NAMES.item}`)]
      .find((el) => el.querySelector(`.${SETTINGS_PAGE_CLASS_NAMES.itemTitle}`)?.textContent ===
        zhCn['setting.symbolSelectionWrap.title'])
    expect(item, '应渲染「选区符号包裹」设置行').toBeTruthy()
    expect(item!.querySelector(`.${SETTINGS_PAGE_CLASS_NAMES.itemDescription}`)?.textContent)
      .toBe(zhCn['setting.symbolSelectionWrap.description'])
    expect(item!.querySelector<HTMLInputElement>(`input.${SETTINGS_PAGE_CLASS_NAMES.checkbox}`)!.checked)
      .toBe(true)
  })

  it('符号自动补全（#123）渲染于编辑器页符号输入小节：标题/说明经 t() 取词、默认勾选', () => {
    const { parent } = makeView(PRODUCTION_SETTING_DEFINITIONS)
    clickNav(parent, zhCn['settings.editorCategory'])
    const item = [...sectionByTitle(parent, zhCn['settings.groupSymbols'])
      .querySelectorAll<HTMLElement>(`.${SETTINGS_PAGE_CLASS_NAMES.item}`)]
      .find((el) => el.querySelector(`.${SETTINGS_PAGE_CLASS_NAMES.itemTitle}`)?.textContent ===
        zhCn['setting.symbolAutocomplete.title'])
    expect(item, '应渲染「符号自动补全」设置行').toBeTruthy()
    expect(item!.querySelector(`.${SETTINGS_PAGE_CLASS_NAMES.itemDescription}`)?.textContent)
      .toBe(zhCn['setting.symbolAutocomplete.description'])
    expect(item!.querySelector<HTMLInputElement>(`input.${SETTINGS_PAGE_CLASS_NAMES.checkbox}`)!.checked)
      .toBe(true)
  })

  it('符号 Tab 越界（#125）渲染于编辑器页符号输入小节：标题/说明经 t() 取词、默认勾选', () => {
    const { parent } = makeView(PRODUCTION_SETTING_DEFINITIONS)
    clickNav(parent, zhCn['settings.editorCategory'])
    const item = [...sectionByTitle(parent, zhCn['settings.groupSymbols'])
      .querySelectorAll<HTMLElement>(`.${SETTINGS_PAGE_CLASS_NAMES.item}`)]
      .find((el) => el.querySelector(`.${SETTINGS_PAGE_CLASS_NAMES.itemTitle}`)?.textContent ===
        zhCn['setting.symbolTabEscape.title'])
    expect(item, '应渲染「符号 Tab 越界」设置行').toBeTruthy()
    expect(item!.querySelector(`.${SETTINGS_PAGE_CLASS_NAMES.itemDescription}`)?.textContent)
      .toBe(zhCn['setting.symbolTabEscape.description'])
    expect(item!.querySelector<HTMLInputElement>(`input.${SETTINGS_PAGE_CLASS_NAMES.checkbox}`)!.checked)
      .toBe(true)
  })

  it('搜索定位打开提示（#318）是常规页首卡标准行：默认关闭，原键回显并保存', () => {
    const { parent, sent, view } = makeView(PRODUCTION_SETTING_DEFINITIONS)
    const firstCard = parent.querySelector('.vsidian-settings-list > .vsidian-settings-group')!
    const box = firstCard.querySelector<HTMLInputElement>('[data-setting-key="editor.searchRevealHint"]')!
    expect(box?.getAttribute('aria-label')).toBe(zhCn['setting.searchRevealHint.title'])
    expect(box.closest('.vsidian-settings-item')?.querySelector('.vsidian-settings-item-description')?.textContent)
      .toBe(zhCn['setting.searchRevealHint.description'])
    expect(box.checked).toBe(false)
    view.handleHostMessage({ kind: 'settings.snapshot', values: { 'editor.searchRevealHint': true } })
    expect(box.checked).toBe(true)
    box.checked = false
    box.dispatchEvent(new Event('change'))
    expect(sent).toContainEqual({ kind: 'settings.set', values: { 'editor.searchRevealHint': false } })
  })

  it('阅读宽松换行（#423）渲染于「显示 → 阅读模式」：标题/说明经 t() 取词、默认关闭、切换上送 settings.set', () => {
    const { parent, sent } = makeView(PRODUCTION_SETTING_DEFINITIONS)
    clickNav(parent, zhCn['settings.displaySection'])
    const item = [...sectionByTitle(parent, zhCn['settings.groupReadingMode'])
      .querySelectorAll<HTMLElement>(`.${SETTINGS_PAGE_CLASS_NAMES.item}`)]
      .find((el) => el.querySelector(`.${SETTINGS_PAGE_CLASS_NAMES.itemTitle}`)?.textContent ===
        zhCn['setting.readingBreaks.title'])
    expect(item, '应渲染「阅读宽松换行」设置行').toBeTruthy()
    expect(item!.querySelector(`.${SETTINGS_PAGE_CLASS_NAMES.itemDescription}`)?.textContent)
      .toBe(zhCn['setting.readingBreaks.description'])
    const box = item!.querySelector<HTMLInputElement>(`input.${SETTINGS_PAGE_CLASS_NAMES.checkbox}`)!
    expect(box.checked).toBe(false) // 默认关闭（严格软换行维持现状）
    box.checked = true
    box.dispatchEvent(new Event('change'))
    expect(sent).toContainEqual({ kind: 'settings.set', values: { 'editor.readingBreaks': true } })
  })

  it('HTML 源码淡显（#743）渲染于「显示 → 实时预览」：默认关闭、快照回显、切换上送 settings.set', () => {
    const { view, parent, sent } = makeView(PRODUCTION_SETTING_DEFINITIONS)
    clickNav(parent, zhCn['settings.displaySection'])
    const items = [...sectionByTitle(parent, zhCn['settings.groupLivePreview'])
      .querySelectorAll<HTMLElement>(`.${SETTINGS_PAGE_CLASS_NAMES.item}`)]
    const titles = items.map((el) => el.querySelector(`.${SETTINGS_PAGE_CLASS_NAMES.itemTitle}`)?.textContent)
    expect(titles.indexOf(zhCn['setting.htmlFadedSource.title']), '落「实时预览」组末位').toBe(titles.length - 1)
    const item = items[items.length - 1]
    expect(item.querySelector(`.${SETTINGS_PAGE_CLASS_NAMES.itemDescription}`)?.textContent)
      .toBe(zhCn['setting.htmlFadedSource.description'])
    const box = item.querySelector<HTMLInputElement>(`input.${SETTINGS_PAGE_CLASS_NAMES.checkbox}`)!
    expect(box.checked).toBe(false) // 默认关闭（与现状一致：隐身片段整行不可见）
    view.handleHostMessage({ kind: 'settings.snapshot', values: { 'editor.htmlFadedSource': true } })
    expect(box.checked, '回显宿主已保存的非默认值').toBe(true)
    box.checked = false
    box.dispatchEvent(new Event('change'))
    expect(sent).toContainEqual({ kind: 'settings.set', values: { 'editor.htmlFadedSource': false } })
  })
})

describe('定义渲染与快照回显', () => {
  it('fixture 定义渲染为带标题的复选行，默认值生效', () => {
    const { parent } = makeView(FIXTURE_DEFS)
    const items = parent.querySelectorAll(`.${SETTINGS_PAGE_CLASS_NAMES.item}`)
    expect(items).toHaveLength(2)
    const first = items[0]!
    expect(first.querySelector(`.${SETTINGS_PAGE_CLASS_NAMES.itemTitle}`)?.textContent)
      .toBe(zhCn['setting.editorLineNumbers.title'])
    expect(first.querySelector(`.${SETTINGS_PAGE_CLASS_NAMES.itemDescription}`)?.textContent)
      .toBe(zhCn['setting.editorLineNumbers.description'])
    const boxes = parent.querySelectorAll<HTMLInputElement>(`input.${SETTINGS_PAGE_CLASS_NAMES.checkbox}`)
    expect(boxes[0]!.checked).toBe(false) // 默认 false
    expect(boxes[1]!.checked).toBe(true) // 默认 true
  })

  it('settings.snapshot 回显当前值', () => {
    const { view, parent } = makeView(FIXTURE_DEFS)
    view.handleHostMessage({ kind: 'settings.snapshot', values: { 'editor.lineNumbers': true } })
    const boxes = parent.querySelectorAll<HTMLInputElement>(`input.${SETTINGS_PAGE_CLASS_NAMES.checkbox}`)
    expect(boxes[0]!.checked).toBe(true)
  })

  it('settings.changed 广播同样刷新回显', () => {
    const { view, parent } = makeView(FIXTURE_DEFS)
    view.handleHostMessage({ kind: 'settings.changed', values: { 'editor.htmlFadedSource': false } })
    const boxes = parent.querySelectorAll<HTMLInputElement>(`input.${SETTINGS_PAGE_CLASS_NAMES.checkbox}`)
    expect(boxes[1]!.checked).toBe(false)
  })

  it('非法宿主消息整体忽略（不崩溃、不清空已渲染内容）', () => {
    const { view, parent } = makeView(FIXTURE_DEFS)
    view.handleHostMessage({ kind: 'init', sessionId: 's', docUri: 'u', version: 1, text: 'x' })
    view.handleHostMessage({ kind: 'settings.snapshot' }) // 缺 values
    view.handleHostMessage(null)
    view.handleHostMessage('x')
    expect(parent.querySelectorAll(`.${SETTINGS_PAGE_CLASS_NAMES.item}`)).toHaveLength(2)
  })
})

describe('变更上送与权威值恢复', () => {
  it('切换复选框上送 settings.set（键值对）', () => {
    const { view, sent, parent } = makeView(FIXTURE_DEFS)
    view.handleHostMessage({ kind: 'settings.snapshot', values: { 'editor.lineNumbers': false } })
    const box = parent.querySelector<HTMLInputElement>(`input.${SETTINGS_PAGE_CLASS_NAMES.checkbox}`)!
    box.checked = true
    box.dispatchEvent(new Event('change'))
    expect(sent).toContainEqual({
      kind: 'settings.set',
      values: { 'editor.lineNumbers': true },
    })
  })

  it('宿主拒绝保存（回 settings.snapshot 权威值）后显示回滚', () => {
    const { view, sent, parent } = makeView(FIXTURE_DEFS)
    view.handleHostMessage({ kind: 'settings.snapshot', values: { 'editor.lineNumbers': false } })
    const box = parent.querySelector<HTMLInputElement>(`input.${SETTINGS_PAGE_CLASS_NAMES.checkbox}`)!
    box.checked = true
    box.dispatchEvent(new Event('change'))
    expect(sent.at(-1)).toEqual({ kind: 'settings.set', values: { 'editor.lineNumbers': true } })
    // 宿主以权威快照响应（保存被拒或另一窗口已改回）：render 重建后以
    // 权威值回滚显示
    view.handleHostMessage({ kind: 'settings.snapshot', values: { 'editor.lineNumbers': false } })
    const revived = parent.querySelector<HTMLInputElement>(`input.${SETTINGS_PAGE_CLASS_NAMES.checkbox}`)!
    expect(revived.checked).toBe(false)
  })
})

describe('分类与全局搜索（#90）', () => {
  it('按名称和说明搜索真实设置，标注分类并定位；清空与无结果反馈明确', () => {
    const { parent } = makeView(FIXTURE_DEFS)
    const search = parent.querySelector<HTMLInputElement>('input[type=search]')!
    expect(search).toBeTruthy()
    search.value = '左侧'
    search.dispatchEvent(new Event('input'))
    expect(parent.querySelectorAll('.vsidian-settings-result')).toHaveLength(1)
    const result = parent.querySelector<HTMLButtonElement>('.vsidian-settings-result')!
    expect(result.querySelector('.vsidian-settings-result-category')?.textContent).toBe(zhCn['settings.displaySection'])
    result.click()
    expect(search.value).toBe('')
    expect(parent.querySelectorAll(`.${SETTINGS_PAGE_CLASS_NAMES.item}`)).toHaveLength(2)
    search.value = '不存在'
    search.dispatchEvent(new Event('input'))
    expect(parent.textContent).toContain(zhCn['settings.searchEmpty'])
    search.value = ''
    search.dispatchEvent(new Event('input'))
    expect(parent.querySelectorAll(`.${SETTINGS_PAGE_CLASS_NAMES.item}`)).toHaveLength(2)
  })
})

it('保存拒绝恢复权威值并反馈，初始快照不报错，回包保持焦点', () => {
  const { view, parent } = makeView(FIXTURE_DEFS)
  document.body.append(parent)
  view.handleHostMessage({ kind: 'settings.snapshot', values: { 'editor.lineNumbers': false } })
  expect(parent.querySelector('.vsidian-settings-status')?.textContent).toBe('')
  const box = parent.querySelector<HTMLInputElement>('input[type=checkbox]')!
  box.focus()
  box.checked = true
  box.dispatchEvent(new Event('change'))
  view.handleHostMessage({ kind: 'settings.snapshot', values: { 'editor.lineNumbers': false } })
  expect(box.checked).toBe(false)
  expect(parent.querySelector('.vsidian-settings-status')?.textContent).toBe(zhCn['settings.saveFailed'])
  expect(document.activeElement).toBe(box)
  parent.remove()
})

it('扩展分页提供全局搜索入口，定位回调与清理独立于分页内部搜索', () => {
  let located: string | undefined
  let disposed = 0
  const parent = document.createElement('div')
  const view = new SettingsPageView({ postMessage() {} }, FIXTURE_DEFS, [{
    id: 'shortcuts', title: '快捷键', description: '管理操作绑定', icon: 'keyboard',
    entries: [{ id: 'bindings', title: '按键绑定', description: '修改操作组合键' }],
    mount(content, focusEntry) { located = focusEntry; content.textContent = '快捷键内容'; return () => { disposed++ } },
  }])
  view.mount(parent)
  const search = parent.querySelector<HTMLInputElement>('input[type=search]')!
  search.value = '组合键'
  search.dispatchEvent(new Event('input'))
  const result = parent.querySelector<HTMLButtonElement>('.vsidian-settings-result')!
  expect(result.textContent).toContain('快捷键')
  result.click()
  expect(located).toBe('bindings')
  expect(parent.textContent).toContain('快捷键内容')
  // #155 容器语言：附加分页内容住进统一容器；主区为独立滚动容器
  expect(parent.querySelector('.vsidian-settings-section-content')).toBeTruthy()
  expect(parent.querySelector('.vsidian-settings-main')).toBeTruthy()
  parent.querySelector<HTMLButtonElement>('.vsidian-settings-nav-item')!.click()
  expect(disposed).toBe(1)
})

it('分组容器（#155 容器语言）：内建分组条目包进容器，编辑器页按小节分容器', () => {
  const { parent } = makeView(PRODUCTION_SETTING_DEFINITIONS)
  // 默认「常规」分组：首卡为无标题常规条目容器，其后挂「后台标签页保活」组卡片
  const groups = parent.querySelectorAll('.vsidian-settings-group')
  expect(groups).toHaveLength(2)
  expect(groups[0]!.querySelectorAll(`.${SETTINGS_PAGE_CLASS_NAMES.item}`).length).toBeGreaterThan(0)
  expect(groups[0]!.querySelector('.vsidian-settings-group-title')).toBeNull()
  expect(groups[1]!.querySelector('.vsidian-settings-group-title')?.textContent)
    .toBe(zhCn['settings.groupExperimentalTabRetention'])
  // 「编辑器」分组：多个小节容器，各含组标题（编辑/符号输入/代码块）与条目
  clickNav(parent, zhCn['settings.editorCategory'])
  const editorGroups = parent.querySelectorAll('.vsidian-settings-group')
  expect(editorGroups.length).toBeGreaterThanOrEqual(2)
  expect(editorGroups[0]!.querySelector('.vsidian-settings-group-title')?.textContent)
    .toBe(zhCn['settings.groupEditing'])
  expect(editorGroups[0]!.querySelectorAll(`.${SETTINGS_PAGE_CLASS_NAMES.item}`).length).toBeGreaterThan(0)
})

it('样式契约：双栏独立滚动、分组容器、拨动开关、主题选中态、可见焦点及窄屏布局', async () => {
  const { readFileSync } = await import('node:fs')
  const css = readFileSync('src/webview/settingsPage.css', 'utf8')
  expect(css).toContain('grid-template-columns: 236px minmax(0, 1fr)')
  // #155 独立滚动骨架：侧栏与主区各自 overflow，外层锁定视口高度
  expect(css).toMatch(/\.vsidian-settings-sidebar\s*\{[^}]*overflow-y:\s*auto/)
  expect(css).toMatch(/\.vsidian-settings-main\s*\{[^}]*overflow-y:\s*auto/)
  expect(css).toMatch(/\.vsidian-settings\s*\{[^}]*height:\s*100%/)
  // #155 容器语言色差与拨动开关均为纯 CSS 契约
  expect(css).toContain('--vsidian-settings-container-bg')
  expect(css).toContain('color-mix(in srgb, var(--vsidian-settings-tint) 4%')
  // #163 二轮还原：编辑器页多小节容器，容器间留呼吸间距
  expect(css).toMatch(/\.vsidian-settings-group \+ \.vsidian-settings-group\s*\{[^}]*margin-top:\s*20px/)
  // #332 附加分页内嵌标准行组：组容器与分页自有内容容器之间同呼吸间距
  expect(css).toMatch(/\.vsidian-settings-group \+ \.vsidian-settings-section-content\s*\{[^}]*margin-top:\s*20px/)
  expect(css).toMatch(/\.vsidian-settings-checkbox\s*\{[^}]*appearance:\s*none/)
  // #155 跟进：依赖灰化（dependsOn 注册表驱动）为纯 CSS 契约
  expect(css).toMatch(/\.vsidian-settings-item-disabled[^{]*\{[^}]*opacity:\s*0\.55/)
  // 样式参考页签面板切换承载点：author display 规则不得压过 hidden 语义
  // （detail 面板常驻 display:flex，无此基线两面板会同屏叠加）
  expect(css).toMatch(/\[hidden\]\s*\{\s*display:\s*none\s*!important/)
  expect(css).toContain('.vsidian-settings-nav-item[aria-current="page"]')
  // #462 条目行定位描边：侧栏纯运行组件条目移除后，focusEntry 定位路径的
  // 绘制规则由本契约钉住（浏览器端到端断言随触发路径一并退役）
  expect(css).toMatch(/\.vsidian-settings-item-located\s*\{[^}]*outline:\s*1px solid var\(--vscode-focusBorder/)
  expect(css).toMatch(/\.vsidian-settings-item-located\s*\{[^}]*outline-offset:\s*8px/)
  expect(css).toContain('--vscode-list-activeSelectionBackground')
  expect(css).toContain(':focus-visible')
  expect(css).toContain('@media (max-width: 600px)')
})

it('样式契约：callout 形态与样式参考总分页签（#155 小改）', async () => {
  const { readFileSync } = await import('node:fs')
  const css = readFileSync('src/webview/settingsPage.css', 'utf8')
  // callout：左强调条 + 圆角色底承载说明性长文案（CSS 片段远程缓存说明、样式参考别名桥要点共用）
  expect(css).toMatch(/\.vsidian-settings-callout\s*\{[^}]*border-left/)
  expect(css).toMatch(/\.vsidian-settings-callout\s*\{[^}]*border-radius/)
  // 总分页签：pill 形态，aria-selected 单选激活态走主题选中色
  expect(css).toMatch(/\.vsidian-style-ref-tab\s*\{[^}]*border-radius:\s*999px/)
  expect(css).toContain('.vsidian-style-ref-tab[aria-selected="true"]')
})

it('样式契约：详细查询两列独立滚动（#155 跟进）', async () => {
  const { readFileSync } = await import('node:fs')
  const css = readFileSync('src/webview/settingsPage.css', 'utf8')
  // 详细查询页签可见时主区收起滚动（页签切回总表自动恢复）；滚动收敛到类目栏与条目列表
  expect(css).toContain('.vsidian-settings-main:has(.vsidian-style-ref-detail:not([hidden]))')
  expect(css).toMatch(/\.vsidian-style-ref-cats\s*\{[^}]*overflow-y:\s*auto/)
  expect(css).toMatch(/\.vsidian-style-ref-list\s*\{[^}]*overflow-y:\s*auto/)
})

describe('设置项依赖灰化（#155 跟进：dependsOn 注册表驱动联动）', () => {
  /** 切到编辑器分组并取生产定义控件（卡片/行号/复制）——#163 二轮还原后
   *  codeblock.* 是编辑器页内的「代码块」小节 */
  function editorControls(parent: HTMLElement) {
    clickNav(parent, zhCn['settings.editorCategory'])
    const byKey = (key: string) =>
      parent.querySelector<HTMLInputElement>(`input[data-setting-key="${key}"]`)!
    const itemOf = (key: string) =>
      parent.querySelector<HTMLInputElement>(`input[data-setting-key="${key}"]`)!
        .closest('.vsidian-settings-item')!
    return {
      card: byKey('codeblock.card'),
      lineNumbers: byKey('codeblock.lineNumbers'),
      copyButton: byKey('codeblock.copyButton'),
      highlight: byKey('codeblock.highlight'),
      itemOf,
    }
  }
  /** 宿主回推正式消息形态（经协议校验口径构造） */
  const hostMessage = (values: Record<string, boolean | string>, kind: 'settings.snapshot' | 'settings.changed' = 'settings.changed') =>
    ({ kind, values })

  it('依赖关闭：子项控件 disabled、条目带灰化类；独立项（语法高亮）不受影响', () => {
    const { view, parent } = makeView(PRODUCTION_SETTING_DEFINITIONS)
    view.handleHostMessage(hostMessage({
      'editor.lineNumbers': true, 'codeblock.card': false,
      'codeblock.lineNumbers': true, 'codeblock.copyButton': true, 'codeblock.highlight': true,
      'editor.symbolAutocomplete': true, 'editor.symbolSelectionWrap': true, 'editor.symbolTabEscape': true,
      'general.language': 'auto',
    }, 'settings.snapshot'))
    const c = editorControls(parent)
    expect(c.card.disabled).toBe(false)
    expect(c.lineNumbers.disabled).toBe(true)
    expect(c.copyButton.disabled).toBe(true)
    expect(c.highlight.disabled).toBe(false)
    expect(c.itemOf('codeblock.lineNumbers').classList.contains('vsidian-settings-item-disabled')).toBe(true)
    expect(c.itemOf('codeblock.copyButton').classList.contains('vsidian-settings-item-disabled')).toBe(true)
    expect(c.itemOf('codeblock.highlight').classList.contains('vsidian-settings-item-disabled')).toBe(false)
  })

  it('联动自动化：宿主回推 settings.changed 后依赖项就地解灰（无重渲染、值不清除）', () => {
    const { view, parent } = makeView(PRODUCTION_SETTING_DEFINITIONS)
    // 初始快照：卡片关，子项灰化但值保留 true
    view.handleHostMessage(hostMessage({
      'editor.lineNumbers': true, 'codeblock.card': false,
      'codeblock.lineNumbers': true, 'codeblock.copyButton': true, 'codeblock.highlight': true,
      'editor.symbolAutocomplete': true, 'editor.symbolSelectionWrap': true, 'editor.symbolTabEscape': true,
      'general.language': 'auto',
    }, 'settings.snapshot'))
    const c = editorControls(parent)
    expect(c.lineNumbers.disabled).toBe(true)
    // 用户打开卡片：设置页上送 settings.set，宿主合并后回推 changed
    c.card.click()
    view.handleHostMessage(hostMessage({
      'editor.lineNumbers': true, 'codeblock.card': true,
      'codeblock.lineNumbers': true, 'codeblock.copyButton': true, 'codeblock.highlight': true,
      'editor.symbolAutocomplete': true, 'editor.symbolSelectionWrap': true, 'editor.symbolTabEscape': true,
      'general.language': 'auto',
    }))
    expect(c.lineNumbers.disabled).toBe(false)
    expect(c.copyButton.disabled).toBe(false)
    // 子项值未被清除：依赖恢复后按原值生效
    expect(c.lineNumbers.checked).toBe(true)
    expect(c.itemOf('codeblock.lineNumbers').classList.contains('vsidian-settings-item-disabled')).toBe(false)
    // 再关卡片：就地复灰（同一控件实例，验证不重建分页）
    view.handleHostMessage(hostMessage({
      'editor.lineNumbers': true, 'codeblock.card': false,
      'codeblock.lineNumbers': true, 'codeblock.copyButton': true, 'codeblock.highlight': true,
      'editor.symbolAutocomplete': true, 'editor.symbolSelectionWrap': true, 'editor.symbolTabEscape': true,
      'general.language': 'auto',
    }))
    expect(c.lineNumbers.disabled).toBe(true)
  })
})

describe('侧栏组件条目唯一选中（#554：renderNav 判定契约）', () => {
  /** 轻量双分页装配：'addons' 贡献核心/第三方两组条目，'addon-settings'
   * 是 hideFromNavigation 的详情承载分页；provider 复刻生产接线语义——
   * 详情分页下报告当前组件条目 id，其余分页不选中 */
  function makeSidebarHarness(current: () => string | undefined): {
    view: SettingsPageView
    parent: HTMLElement
  } {
    const addonDetail: SettingsPageSection = {
      id: 'addon-settings', title: '组件设置', description: '详情承载分页', icon: 'sliders',
      hideFromNavigation: true, entries: [], mount() {},
    }
    const addonsList: SettingsPageSection = {
      id: 'addons', title: '附加组件', description: '管理页', icon: 'blocks',
      entries: [], mount() {},
      sidebarGroups: () => [
        { label: '核心组件', subgroups: [{ label: '已启用', entries: [
          { id: 'addon:core-a', title: 'Core A' }, { id: 'addon:core-b', title: 'Core B' },
        ] }] },
        { label: '第三方组件', subgroups: [{ label: '已启用', entries: [
          { id: 'addon:third-a', title: 'Third A' },
        ] }] },
      ],
    }
    const view = new SettingsPageView({ postMessage() {} }, FIXTURE_DEFS, [addonsList, addonDetail], [], [],
      (activeId) => (activeId === 'addon-settings' ? current() : undefined))
    const parent = document.createElement('div')
    view.mount(parent)
    return { view, parent }
  }
  const currentOf = (parent: HTMLElement, title: string): string | null =>
    [...parent.querySelectorAll<HTMLButtonElement>('.vsidian-settings-nav-item')]
      .find((b) => b.textContent === title)?.getAttribute('aria-current') ?? null

  it('详情分页（hideFromNavigation）下：provider 报告的条目唯一 aria-current=page，同组与跨组其余条目全 false', () => {
    const h = makeSidebarHarness(() => 'addon:core-b')
    h.view.selectSection('addon-settings')
    expect(currentOf(h.parent, 'Core B')).toBe('page')
    expect(currentOf(h.parent, 'Core A')).toBe('false')
    expect(currentOf(h.parent, 'Third A')).toBe('false')
    // 详情分页不在「选项」内，选项按钮不点亮
    expect(currentOf(h.parent, '附加组件')).toBe('false')
  })

  it('列表/选项分页：组件条目不整组点亮（provider 非详情态返回 undefined），选项按钮按 active 高亮', () => {
    const h = makeSidebarHarness(() => 'addon:core-a')
    h.view.selectSection('addons')
    expect(currentOf(h.parent, 'Core A')).toBe('false')
    expect(currentOf(h.parent, 'Core B')).toBe('false')
    expect(currentOf(h.parent, 'Third A')).toBe('false')
    expect(currentOf(h.parent, '附加组件')).toBe('page')
  })

  it('停留搜索结果列表：组件条目不标当前（沿用既有搜索态策略）', () => {
    const h = makeSidebarHarness(() => 'addon:core-a')
    h.view.selectSection('addon-settings')
    const search = h.parent.querySelector<HTMLInputElement>('input[type=search]')!
    search.value = '留白带'
    search.dispatchEvent(new Event('input'))
    expect(currentOf(h.parent, 'Core A')).toBe('false')
    expect(currentOf(h.parent, 'Core B')).toBe('false')
    expect(currentOf(h.parent, 'Third A')).toBe('false')
  })

  it('当前项切换经 refreshSidebar 同步：A 取消、B 高亮（宿主推送链路的视图侧半段）', () => {
    let current: string | undefined = 'addon:core-a'
    const h = makeSidebarHarness(() => current)
    h.view.selectSection('addon-settings')
    expect(currentOf(h.parent, 'Core A')).toBe('page')
    current = 'addon:core-b'
    h.view.refreshSidebar()
    expect(currentOf(h.parent, 'Core B')).toBe('page')
    expect(currentOf(h.parent, 'Core A')).toBe('false')
  })
})

describe('显示独立分页与设置归属', () => {
  const groupKeys = ['settings.groupLayoutAndMinimap', 'settings.groupLivePreview', 'settings.groupReadingMode'] as const
  const heading = (parent: HTMLElement) => parent.querySelector('.vsidian-settings-heading')?.textContent
  const groupTitles = (parent: HTMLElement) =>
    [...parent.querySelectorAll('.vsidian-settings-group-title')].map((el) => el.textContent)
  const keysIn = (group: HTMLElement) =>
    [...group.querySelectorAll<HTMLElement>('[data-setting-key]')].map((el) => el.dataset.settingKey)

  it('侧栏「选项」按常规、编辑器、显示、文件与链接、导出及其余分页排序', () => {
    const section = (id: string, title: string, icon: SettingsPageSection['icon']): SettingsPageSection =>
      ({ id, title, icon, description: '', entries: [], mount() {} })
    const { parent } = makeView(PRODUCTION_SETTING_DEFINITIONS, [], [
      new KeybindingSettingsSection({ postMessage() {} }),
      section('appearance', zhCn['appearance.title'], 'palette'),
      new IndexMaintenanceSection({ postMessage() {} }),
      new ExportSettingsSection(),
      section('addons', zhCn['settings.addonsSection'], 'blocks'),
      section('input-management', zhCn['settings.inputManagement'], 'inputCursor'),
    ])
    expect([...parent.querySelectorAll('.vsidian-settings-nav-items > button')].map((el) => el.textContent)).toEqual([
      zhCn['settings.generalSection'], zhCn['settings.editorCategory'], '显示',
      zhCn['settings.filesLinksSection'], zhCn['settings.exportSection'], zhCn['settings.experimentalSection'],
      zhCn['keybindingSettings.title'], zhCn['appearance.title'],
      zhCn['settings.addonsSection'], zhCn['settings.inputManagement'],
    ])
  })

  it('三张卡片直接挂在显示页，Git 开关紧随行号', () => {
    const { parent, view } = makeView(PRODUCTION_SETTING_DEFINITIONS)
    view.selectSection('display')
    expect(heading(parent)).toBe('显示')
    const cards = [...parent.querySelectorAll<HTMLElement>('.vsidian-settings-list > .vsidian-settings-group')]
    expect(groupTitles(parent)).toEqual(['版面与预览地图', '实时预览', '阅读模式'])
    expect(cards.map(keysIn)).toEqual([
      ['editor.readableLineWidth', 'editor.minimapLive', 'editor.minimapReading', 'editor.minimapWidth'],
      ['editor.lineNumbers', 'editor.gitGutter', 'editor.htmlFadedSource'],
      ['editor.readingBreaks', 'editor.readingTableLayout', 'editor.readingTableStickyHeader'],
    ])
    expect(PRODUCTION_SETTING_DEFINITIONS.find(({ key }) => key === 'editor.gitGutter'))
      .toMatchObject({ type: 'boolean', default: false })
    const git = parent.querySelector<HTMLInputElement>('[data-setting-key="editor.gitGutter"]')!
    const numbers = parent.querySelector<HTMLInputElement>('[data-setting-key="editor.lineNumbers"]')!
    expect(git.checked).toBe(false)
    for (const on of [false, true]) {
      view.handleHostMessage({ kind: 'settings.snapshot', values: { 'editor.lineNumbers': on, 'editor.gitGutter': !on } })
      expect([numbers.checked, git.checked]).toEqual([on, !on])
      expect([numbers.disabled, git.disabled]).toEqual([false, false])
    }
  })

  it('只渲染非空组；打乱定义注册顺序不影响 Live 卡片行序', () => {
    const gitGutter: SettingDefinition = {
      key: 'editor.gitGutter', type: 'boolean', default: false, titleKey: 'setting.testFlag.title',
    }
    const { parent, view } = makeView([gitGutter, ...[...FIXTURE_DEFS].reverse()])
    expect(heading(parent)).toBe('显示')
    expect(groupTitles(parent)).toEqual([zhCn['settings.groupLivePreview']])
    expect(keysIn(sectionByTitle(parent, zhCn['settings.groupLivePreview'])))
      .toEqual(['editor.lineNumbers', 'editor.gitGutter', 'editor.htmlFadedSource'])
    expect(parent.querySelectorAll('.vsidian-settings-nav-item')).toHaveLength(1)
    view.dispose()
  })

  it('各组设置的搜索结果无重复并按显示或常规分组，点击聚焦原键对应行', () => {
    const { parent, view } = makeView(PRODUCTION_SETTING_DEFINITIONS)
    document.body.append(parent)
    try {
      const search = parent.querySelector<HTMLInputElement>('input[type=search]')!
      for (const [key, title, pageTitle] of [
        ['editor.minimapWidth', zhCn['setting.minimapWidth.title'], '显示'],
        ['editor.htmlFadedSource', zhCn['setting.htmlFadedSource.title'], '显示'],
        ['editor.readingTableStickyHeader', zhCn['setting.readingTableStickyHeader.title'], '显示'],
        ['editor.searchRevealHint', zhCn['setting.searchRevealHint.title'], zhCn['settings.generalSection']],
      ] as const) {
        search.value = title
        search.dispatchEvent(new Event('input'))
        const matches = [...parent.querySelectorAll<HTMLButtonElement>('.vsidian-settings-result')]
          .filter((entry) => entry.querySelector('strong')?.textContent === title)
        expect(matches).toHaveLength(1)
        expect(matches[0]!.querySelector('.vsidian-settings-result-category')?.textContent).toBe(pageTitle)
        matches[0]!.click()
        expect(search.value).toBe('')
        expect(heading(parent)).toBe(pageTitle)
        const control = parent.querySelector(`.vsidian-settings-item-located [data-setting-key="${key}"]`)
        expect(control).not.toBeNull()
        expect(document.activeElement).toBe(control)
      }
    } finally {
      view.dispose()
      parent.remove()
    }
  })

  it('预览地图宽度仅在两个模式都关闭时灰化，任一重开就地解灰并保留宽度', () => {
    const { parent, view } = makeView(PRODUCTION_SETTING_DEFINITIONS)
    const minimapOff = { 'editor.minimapLive': false, 'editor.minimapReading': false, 'editor.minimapWidth': 150 }
    view.handleHostMessage({ kind: 'settings.snapshot', values: minimapOff })
    view.selectSection('display')
    const width = parent.querySelector<HTMLInputElement>('[data-setting-key="editor.minimapWidth"]')!
    const row = width?.closest('.vsidian-settings-item')
    expect(width?.disabled).toBe(true)
    expect(row?.classList.contains('vsidian-settings-item-disabled')).toBe(true)
    for (const key of ['editor.minimapLive', 'editor.minimapReading']) {
      view.handleHostMessage({ kind: 'settings.changed', values: { ...minimapOff, [key]: true } })
      expect(width.disabled).toBe(false)
      expect(row?.classList.contains('vsidian-settings-item-disabled')).toBe(false)
      expect(width.value).toBe('150')
    }
    expect(parent.querySelector('[data-setting-key="editor.minimapWidth"]')).toBe(width)
    view.dispose()
  })

  it('同一挂载切换中英文：侧栏、页标题、副题、卡片标题以及搜索分组即时重绘', () => {
    const { parent, view } = makeView(PRODUCTION_SETTING_DEFINITIONS)
    try {
      view.selectSection('display')
      const expectLocale = (messages: typeof en | typeof zhCn) => {
        const title = messages['settings.displaySection']
        expect(heading(parent)).toBe(title)
        expect(parent.querySelector('.vsidian-settings-nav-item[aria-current="page"]')?.textContent).toBe(title)
        expect(parent.querySelector('.vsidian-settings-subtitle')?.textContent)
          .toBe(messages['settings.displaySectionDescription'])
        expect(groupTitles(parent)).toEqual(groupKeys.map((key) => messages[key]))
      }
      expect(heading(parent)).toBe('显示')
      expectLocale(zhCn)
      installLocale('en', en)
      expect(heading(parent)).toBe('Display')
      expectLocale(en)
      const search = parent.querySelector<HTMLInputElement>('input[type=search]')!
      search.value = en['setting.htmlFadedSource.title']
      search.dispatchEvent(new Event('input'))
      const result = parent.querySelector('.vsidian-settings-result-category')
      expect(result?.textContent).toBe(en['settings.displaySection'])
      installLocale('zh-cn', zhCn)
      expect(parent.querySelector('.vsidian-settings-result')).toBeNull()
      search.value = ''
      search.dispatchEvent(new Event('input'))
      expectLocale(zhCn)
    } finally {
      view.dispose()
      installLocale('zh-cn', zhCn)
    }
  })
})

describe('常规、编辑器、实验性功能与文件链接分组', () => {
  const sectionTitles = (parent: HTMLElement): string[] =>
    [...parent.querySelectorAll('.vsidian-settings-group-title')].map((el) => el.textContent ?? '')
  const groupItemTitles = (parent: HTMLElement, title: string): string[] =>
    [...sectionByTitle(parent, title).querySelectorAll(`.${SETTINGS_PAGE_CLASS_NAMES.item}`)]
      .map((el) => el.querySelector(`.${SETTINGS_PAGE_CLASS_NAMES.itemTitle}`)?.textContent ?? '')

  it('实验性页仅呈表格行为，后台标签页保活迁至常规页且不在编辑器页呈现', () => {
    const { parent } = makeView(PRODUCTION_SETTING_DEFINITIONS)
    expect(sectionTitles(parent)).toEqual([zhCn['settings.groupExperimentalTabRetention']])
    expect(groupItemTitles(parent, zhCn['settings.groupExperimentalTabRetention'])).toEqual([
      zhCn['setting.experimentalTabRetentionEnabled.title'],
      zhCn['setting.experimentalTabRetentionTtl.title'],
      zhCn['setting.experimentalTabRetentionMaxPanels.title'],
      zhCn['setting.experimentalTabRetentionMaxMemory.title'],
    ])
    clickNav(parent, zhCn['settings.experimentalSection'])
    expect(parent.querySelector('.vsidian-settings-heading')?.textContent)
      .toBe(zhCn['settings.experimentalSection'])
    expect(sectionTitles(parent)).toEqual([zhCn['settings.groupExperimentalTable']])
    expect(groupItemTitles(parent, zhCn['settings.groupExperimentalTable']))
      .toEqual([zhCn['setting.experimentalTableRender.title']])
    clickNav(parent, zhCn['settings.editorCategory'])
    expect(parent.querySelector('[data-setting-key^="experimental."]')).toBeNull()
  })

  it('编辑器页仍保留编辑、符号输入、代码块与中文分词四组', () => {
    const wordSegment = new WordSegmentSection({ postMessage() {} })
    const { parent } = makeView(PRODUCTION_SETTING_DEFINITIONS, [wordSegment])
    clickNav(parent, zhCn['settings.editorCategory'])
    expect(sectionTitles(parent)).toEqual([
      zhCn['settings.groupEditing'],
      zhCn['settings.groupSymbols'],
      zhCn['settings.groupCodeblock'],
      zhCn['wordSegment.title'],
    ])
    // #237 多光标（editor.multicursor 域落编辑组）
    expect(groupItemTitles(parent, zhCn['settings.groupEditing']))
      .toEqual([
        zhCn['setting.pastePreserveFormatting.title'],
        zhCn['setting.pasteEmphasisBoundary.title'],
        zhCn['setting.pasteSplitUndo.title'],
        zhCn['setting.pasteAskBefore.title'],
        zhCn['setting.multicursor.title'],
      ])
    expect(groupItemTitles(parent, zhCn['settings.groupSymbols'])).toEqual([
      zhCn['setting.symbolAutocomplete.title'],
      zhCn['setting.symbolSelectionWrap.title'],
      zhCn['setting.symbolTabEscape.title'],
    ])
    expect(groupItemTitles(parent, zhCn['settings.groupCodeblock'])).toEqual([
      zhCn['setting.codeblockCard.title'],
      zhCn['setting.codeblockLineNumbers.title'],
      zhCn['setting.codeblockCopyButton.title'],
      zhCn['setting.codeblockHighlight.title'],
    ])
    // #332 迁出校验：图片粘贴与引用视图族条目不再出现于编辑器页任何小节
    const editorItemTitles = [...parent.querySelectorAll(`.${SETTINGS_PAGE_CLASS_NAMES.itemTitle}`)]
      .map((el) => el.textContent ?? '')
    expect(editorItemTitles).not.toContain(zhCn['setting.imagePaste.title'])
    expect(editorItemTitles).not.toContain(zhCn['setting.hoverEnabled.title'])
    expect(editorItemTitles).not.toContain(zhCn['setting.editorLineNumbers.title'])
    expect(editorItemTitles).not.toContain(zhCn['setting.searchRevealHint.title'])
  })

  it('预览与嵌入：父组只保留四个常用开关，详情按外链、嵌入分组', () => {
    const { parent } = makeViewWithFilesPage(PRODUCTION_SETTING_DEFINITIONS)
    clickNav(parent, zhCn['settings.filesLinksSection'])
    expect(groupItemTitles(parent, zhCn['settings.groupRefview'])).toEqual([
      zhCn['setting.hoverEnabled.title'],
      // #298 改名后标题经同一词条键取词（值见 settings.test 词条契约）
      zhCn['setting.hoverLiveDirect.title'],
      // #577 大纲面板 Ctrl 悬停预览（触发方式调节项与 liveDirect 相邻）
      zhCn['setting.hoverOutlinePreview.title'],
      // #299 跳转目标提示：独立于总开关不灰化（词条见 settings.test 注册契约）
      zhCn['setting.hoverTargetTip.title'],
    ])
    const link = sectionByTitle(parent, zhCn['settings.groupRefview'])
      .querySelector<HTMLButtonElement>('[data-settings-detail="hover.advanced"]')!
    expect(link.textContent).toContain('480 px')
    link.click()
    expect(groupItemTitles(parent, zhCn['settings.externalPreviews'])).toEqual([
      zhCn['setting.hoverExternalEnabled.title'],
      zhCn['setting.hoverExternalShape.title'],
      zhCn['setting.hoverExternalCover.title'],
    ])
    expect(groupItemTitles(parent, zhCn['settings.embeddedNotes'])).toEqual([
      zhCn['setting.embedMaxDepth.title'],
      zhCn['setting.embedMaxHeight.title'],
    ])
  })

  it('图片子路径依赖灰化（#163 验收反馈防呆）：同目录模式置灰禁改，后两种模式可用（#332 起在文件与链接页）', () => {
    const { view, parent } = makeViewWithFilesPage(PRODUCTION_SETTING_DEFINITIONS)
    clickNav(parent, zhCn['settings.filesLinksSection'])
    const subpathInput = parent.querySelector<HTMLInputElement>(
      'input[type="text"][data-setting-key="image.pasteSubpath"]')!
    // 默认 same-dir：子路径灰化禁改
    expect(subpathInput.disabled).toBe(true)
    expect(subpathInput.closest(`.${SETTINGS_PAGE_CLASS_NAMES.item}`)!.classList
      .contains('vsidian-settings-item-disabled')).toBe(true)
    // 切到相对工作区根：解灰可用
    view.handleHostMessage({ kind: 'settings.snapshot', values: {
      'general.language': 'auto',
      'image.paste': true,
      'image.pasteLocation': 'workspace-root',
      'image.pasteSubpath': 'assets',
    } } as never)
    expect(subpathInput.disabled).toBe(false)
    // 总开关关闭：整组级联灰化（依赖链传递）
    view.handleHostMessage({ kind: 'settings.snapshot', values: {
      'general.language': 'auto',
      'image.paste': false,
      'image.pasteLocation': 'workspace-root',
      'image.pasteSubpath': 'assets',
    } } as never)
    expect(subpathInput.disabled).toBe(true)
  })
})

describe('组标题图标机制（#263：编辑器页二级 h3 组字形；#265：生图资产两枚）', () => {
  /** 编辑器页二级组 h3 标题元素（editorSectionDefs 顺序即渲染顺序） */
  function groupTitleEls(parent: HTMLElement): HTMLElement[] {
    clickNav(parent, zhCn['settings.editorCategory'])
    return [...parent.querySelectorAll<HTMLElement>('.vsidian-settings-group-title')]
  }

  it('编辑器页四组各有图标：两枚内联字形与打字机、分词生图资产', () => {
    const wordSegment = new WordSegmentSection({ postMessage: () => {} })
    const { parent } = makeView(PRODUCTION_SETTING_DEFINITIONS, [wordSegment])
    const titles = groupTitleEls(parent)
    expect(titles).toHaveLength(4)
    // 内联两枚（编辑、代码块）
    for (const i of [0, 2]) {
      const svg = titles[i]!.querySelector('svg')
      expect(svg, `第 ${i} 组标题应带内联图标`).toBeTruthy()
      expect(titles[i]!.firstElementChild).toBe(svg)
      expect(svg!.getAttribute('aria-hidden')).toBe('true')
    }
    // 生图两枚走同一 generated-icon 槽（委托组经组对象 icon 槽登记）：
    // 符号输入 = 打字机、中文分词 = wordSegment，都在文字前、纯装饰
    const generatedKinds = [1, 3].map((i) => {
      const glyph = titles[i]!.querySelector<HTMLElement>('.vsidian-settings-generated-icon')
      expect(glyph, `第 ${i} 组标题应带生图资产图标`).toBeTruthy()
      expect(titles[i]!.firstElementChild).toBe(glyph)
      expect(glyph!.getAttribute('aria-hidden')).toBe('true')
      expect(titles[i]!.textContent).toBe(
        i === 1 ? zhCn['settings.groupSymbols'] : zhCn['wordSegment.title'])
      return glyph!.dataset.icon
    })
    expect(generatedKinds).toEqual(['typewriter', 'wordSegment'])
  })

  it('显示侧栏沿用显示器，编辑和代码块组继续使用双 I 光标与尖括号', () => {
    const { parent } = makeView(PRODUCTION_SETTING_DEFINITIONS)
    const titles = groupTitleEls(parent)
    const displayNav = [...parent.querySelectorAll('.vsidian-settings-nav-item')].find((el) => el.textContent === '显示')
    expect(displayNav?.querySelector('svg path')?.getAttribute('d'))
      .toBe('M4 3h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM8 21h8M12 17v4')
    expect(titles[0]!.querySelector('svg path')?.getAttribute('d'))
      .toBe('M7 4v16M5 4h4M5 20h4M17 4v16M15 4h4M15 20h4')
    expect(titles[2]!.querySelector('svg path')?.getAttribute('d')).toBe('M8 7l-5 5 5 5M16 7l5 5-5 5')
  })

  it('样式契约：h3 flex+gap 布局、图标 16px 覆盖、行级 margin/padding/border 规则不变', async () => {
    const { readFileSync } = await import('node:fs')
    const css = readFileSync('src/webview/settingsPage.css', 'utf8')
    // 布局机制：flex + gap（图标置左 padding 缘、文字右移；无图标组同规则、视觉不变）
    const title = css.match(/\.vsidian-settings-group-title\s*\{[^}]*\}/)![0]
    expect(title).toContain('display: flex')
    expect(title).toContain('align-items: center')
    expect(title).toMatch(/gap:\s*\d+px/)
    // 「对齐方式不变」验收口径：行级 margin、padding、border-bottom 视觉规则原样保留
    expect(title).toContain('margin: 0 -20px')
    expect(title).toContain('padding: 12px 20px')
    expect(title).toContain('border-bottom: 1px solid')
    // 图标视觉尺寸 16px（覆盖设置页统一 20px 规则）
    expect(css).toMatch(/\.vsidian-settings-group-title svg\s*\{[^}]*width:\s*16px[^}]*height:\s*16px/)
    expect(css).toMatch(/\.vsidian-settings-group-title \.vsidian-settings-generated-icon\s*\{[^}]*width:\s*16px[^}]*height:\s*16px/)
    expect(css).toContain('light-typewriter.svg')
    expect(css).toContain('dark-typewriter.svg')
    expect(css).toContain('light-wordSegment.svg')
    expect(css).toContain('dark-wordSegment.svg')
    // #332 二轮：引用视图/索引维护组标题生图资产的明暗映射
    expect(css).toContain('light-pointerLink.svg')
    expect(css).toContain('dark-pointerLink.svg')
    expect(css).toContain('light-dbLink.svg')
    expect(css).toContain('dark-dbLink.svg')
    // 统一渲染规则仍为字形族共本（fill:none、stroke:currentColor、1.7 圆角线帽）
    expect(css).toMatch(/\.vsidian-settings svg\s*\{[^}]*fill:\s*none[^}]*stroke:\s*currentColor[^}]*stroke-width:\s*1\.7/)
  })
})

describe('引用视图组（#298：总开关、改名呈现与开关回显/持久化；#332 迁入文件与链接页）', () => {
  /** 切到文件与链接分页后取「引用视图」组容器 */
  function refviewGroup(parent: HTMLElement): HTMLElement {
    clickNav(parent, zhCn['settings.filesLinksSection'])
    return sectionByTitle(parent, zhCn['settings.groupRefview'])
  }
  /** 组内设置行（按 data-setting-key 取） */
  function itemOf(scope: ParentNode, key: string): HTMLElement {
    const item = scope.querySelector(`[data-setting-key="${key}"]`)?.closest<HTMLElement>('.vsidian-settings-item')!
    expect(item, `引用视图组应含 ${key} 设置行`).toBeTruthy()
    return item
  }

  it('组标题图标一次接线：生图资产槽在文字前、aria-hidden 纯装饰（#332 二轮内联临时字形退役）', () => {
    const { parent } = makeViewWithFilesPage(PRODUCTION_SETTING_DEFINITIONS)
    const group = refviewGroup(parent)
    const title = group.querySelector<HTMLElement>('.vsidian-settings-group-title')!
    expect(title.textContent).toBe(zhCn['settings.groupRefview'])
    const glyph = title.querySelector<HTMLElement>('.vsidian-settings-generated-icon')
    expect(glyph, '引用视图组标题应带生图资产槽').toBeTruthy()
    expect(title.firstElementChild).toBe(glyph)
    expect(glyph!.getAttribute('aria-hidden')).toBe('true')
    expect(glyph!.dataset.icon).toBe('pointerLink')
  })

  it('总开关默认开启回显；切换上送 settings.set；快照回显关闭值并保持有效', () => {
    const { view, sent, parent } = makeViewWithFilesPage(PRODUCTION_SETTING_DEFINITIONS)
    const group = refviewGroup(parent)
    const box = itemOf(group, 'hover.enabled').querySelector<HTMLInputElement>(
      `input.${SETTINGS_PAGE_CLASS_NAMES.checkbox}`)!
    expect(box.checked, '总开关默认开启（升级零迁移）').toBe(true)
    // 切换上送
    box.checked = false
    box.dispatchEvent(new Event('change'))
    expect(sent.at(-1)).toEqual({ kind: 'settings.set', values: { 'hover.enabled': false } })
    // 宿主回推权威快照：就地回显（重开/另窗改值的呈现路径）
    view.handleHostMessage({ kind: 'settings.snapshot', values: { 'hover.enabled': false } })
    const revived = itemOf(group, 'hover.enabled').querySelector<HTMLInputElement>(
      `input.${SETTINGS_PAGE_CLASS_NAMES.checkbox}`)!
    expect(revived.checked).toBe(false)
    // 重新打开：再次上送 true
    revived.checked = true
    revived.dispatchEvent(new Event('change'))
    expect(sent.at(-1)).toEqual({ kind: 'settings.set', values: { 'hover.enabled': true } })
  })

  it('改名后的标题与重写后的描述在组内呈现（用户可见文字经词条取词）', () => {
    const { parent } = makeViewWithFilesPage(PRODUCTION_SETTING_DEFINITIONS)
    const group = refviewGroup(parent)
    const item = itemOf(group, 'hover.liveDirect')
    expect(item.querySelector(`.${SETTINGS_PAGE_CLASS_NAMES.itemTitle}`)?.textContent)
      .toBe(zhCn['setting.hoverLiveDirect.title'])
    expect(item.querySelector(`.${SETTINGS_PAGE_CLASS_NAMES.itemDescription}`)?.textContent)
      .toBe(zhCn['setting.hoverLiveDirect.description'])
  })
})

describe('可读行宽定义（#175）', () => {
  it('注册「可读行宽」：number 定义带 zeroLabelKey/unit（0 档显示词走注册表，渲染层无特判）', () => {
    const def = PRODUCTION_SETTING_DEFINITIONS.find((d) => d.key === 'editor.readableLineWidth')
    expect(def).toBeTruthy()
    if (def && def.type === 'number') {
      expect(def.zeroLabelKey).toBe('setting.readableLineWidthFill')
      expect(def.unit).toBe('px')
    } else {
      expect.unreachable('可读行宽应为 number 定义')
    }
  })
})

describe('后台标签页保活滑块', () => {
  const prefix = 'experimental.tabRetention.'
  const enabledKey = prefix + 'enabled'
  const ttlKey = prefix + 'ttlMinutes'
  const budgetKeys = [ttlKey, prefix + 'maxPanels', prefix + 'maxMemoryMB']
  const control = (parent: HTMLElement, key: string) =>
    parent.querySelector<HTMLInputElement>(`input[data-setting-key="${key}"]`)!

  it('总开关默认开，关闭后三项预算灰化；保存应答后就地联动和回显', () => {
    const { view, parent, sent } = makeView(PRODUCTION_SETTING_DEFINITIONS)
    try {
      clickNav(parent, zhCn['settings.generalSection'])
      const toggle = control(parent, enabledKey)
      const sliders = budgetKeys.map((key) => control(parent, key))
      expect(toggle.checked).toBe(true)
      expect(sliders.map((slider) => slider.value)).toEqual(['30', '8', '96'])
      for (const slider of sliders) {
        expect(slider.disabled).toBe(false)
        expect(slider.closest('.vsidian-settings-item-disabled')).toBeNull()
      }
      toggle.checked = false
      toggle.dispatchEvent(new Event('change'))
      expect(sent).toContainEqual({ kind: 'settings.set', values: { [enabledKey]: false } })
      view.handleHostMessage({ kind: 'settings.changed', values: { [enabledKey]: false, [ttlKey]: 0 } })
      for (const [i, slider] of sliders.entries()) {
        expect(control(parent, budgetKeys[i])).toBe(slider)
        expect(slider.disabled).toBe(true)
        expect(slider.closest('.vsidian-settings-item-disabled')).not.toBeNull()
      }
      expect(sliders[0].value).toBe('0')
      expect(sliders[0].getAttribute('aria-valuetext')).toBe('不限时')
      toggle.checked = true
      toggle.dispatchEvent(new Event('change'))
      view.handleHostMessage({ kind: 'settings.changed', values: { [enabledKey]: true, [ttlKey]: 0 } })
      for (const slider of sliders) {
        expect(slider.disabled).toBe(false)
        expect(slider.closest('.vsidian-settings-item-disabled')).toBeNull()
      }
    } finally {
      view.dispose()
    }
  })

  it('换包同步更新显示值和无障碍读数：零档词优先，其次本地化单位、静态单位', () => {
    const defs = PRODUCTION_SETTING_DEFINITIONS.map((def) =>
      def.key === ttlKey && def.type === 'number' ? { ...def, unit: ' px' } : def)
    const { view, parent } = makeView(defs)
    const expectReadout = (key: string, expected: string) => {
      const slider = control(parent, key)
      expect(slider.parentElement?.querySelector(`.${SETTINGS_PAGE_CLASS_NAMES.rangeValue}`)?.textContent).toBe(expected)
      expect(slider.getAttribute('aria-valuetext')).toBe(expected)
    }
    try {
      clickNav(parent, zhCn['settings.generalSection'])
      expectReadout(ttlKey, '30 分钟')
      expectReadout(budgetKeys[1], '8 个')
      expectReadout(budgetKeys[2], '96 MB')
      installLocale('en', en)
      expect(sectionByTitle(parent, 'Background tab retention')).toBeTruthy()
      expectReadout(ttlKey, '30 min')
      expectReadout(budgetKeys[1], '8 tabs')
      expectReadout(budgetKeys[2], '96 MB')
      view.handleHostMessage({ kind: 'settings.snapshot', values: { [ttlKey]: 0 } })
      expectReadout(ttlKey, 'No limit')
      installLocale('zh-cn', zhCn)
      expectReadout(ttlKey, '不限时')
    } finally {
      view.dispose()
      installLocale('zh-cn', zhCn)
    }
  })
})

describe('可读行宽滑块（#175：number 型渲染为 range 控件）', () => {
  /** 切到「显示」并取可读行宽滑块与本行值文本。 */
  function slider(parent: HTMLElement) {
    clickNav(parent, zhCn['settings.displaySection'])
    const input = parent.querySelector<HTMLInputElement>('input[type=range][data-setting-key="editor.readableLineWidth"]')!
    const readout = input.parentElement!.querySelector('.vsidian-settings-range-value')!
    return { input, readout }
  }

  it('渲染滑块：min/max/step 来自定义；默认 0 的值文本与 aria-valuetext 为「铺满」', () => {
    const { parent } = makeView(PRODUCTION_SETTING_DEFINITIONS)
    const { input, readout } = slider(parent)
    expect(input.min).toBe('0')
    expect(input.max).toBe('1600')
    expect(input.step).toBe('20')
    expect(input.value).toBe('0')
    expect(readout.textContent).toBe(zhCn['setting.readableLineWidthFill'])
    expect(input.getAttribute('aria-valuetext')).toBe(zhCn['setting.readableLineWidthFill'])
  })

  it('settings.snapshot 回显 900：input 值、值文本与 aria-valuetext 同步为 900px', () => {
    const { view, parent } = makeView(PRODUCTION_SETTING_DEFINITIONS)
    view.handleHostMessage({ kind: 'settings.snapshot', values: { 'editor.readableLineWidth': 900 } })
    const { input, readout } = slider(parent)
    expect(input.value).toBe('900')
    expect(readout.textContent).toBe('900px')
    expect(input.getAttribute('aria-valuetext')).toBe('900px')
  })

  it('拖动释放（change）上送 settings.set 数值', () => {
    const { sent, parent } = makeView(PRODUCTION_SETTING_DEFINITIONS)
    const { input } = slider(parent)
    input.value = '900'
    input.dispatchEvent(new Event('change'))
    expect(sent).toContainEqual({
      kind: 'settings.set',
      values: { 'editor.readableLineWidth': 900 },
    })
  })

  it('拖动中（input）即时刷新值文本但不立即上送（保存语义在释放）', () => {
    const { sent, parent } = makeView(PRODUCTION_SETTING_DEFINITIONS)
    const { input, readout } = slider(parent)
    // 切页动作自身的 uiState 上报不属于本用例语义，清零后断言全量外发为空
    sent.length = 0
    input.value = '1200'
    input.dispatchEvent(new Event('input'))
    expect(readout.textContent).toBe('1200px')
    expect(input.getAttribute('aria-valuetext')).toBe('1200px')
    expect(sent).toHaveLength(0)
    // 拖回 0：值文本回到铺满档
    input.value = '0'
    input.dispatchEvent(new Event('input'))
    expect(readout.textContent).toBe(zhCn['setting.readableLineWidthFill'])
  })

  it('滑块样式契约：range 控件与值文本规则存在于 settingsPage.css', async () => {
    const { readFileSync } = await import('node:fs')
    const css = readFileSync('src/webview/settingsPage.css', 'utf8')
    expect(css).toMatch(/\.vsidian-settings-range\s*\{[^}]*accent-color/)
    expect(css).toMatch(/\.vsidian-settings-range-value\s*\{[^}]*min-width/)
  })
})

describe('常规分组图标（#230：地球换双拨杆开关）', () => {
  /** 侧栏导航按钮内 svg path 的 d（经设置页真实渲染路径取用户所见字形） */
  function navPath(parent: HTMLElement, title: string): string {
    const nav = [...parent.querySelectorAll<HTMLButtonElement>('.vsidian-settings-nav-item')]
      .find((b) => b.textContent === title)!
    return nav.querySelector('svg path')!.getAttribute('d')!
  }

  it('「常规」图标为双拨杆开关：两枚横杆纵列、圆点一左一右（替换地球字形）', () => {
    const { parent } = makeView(PRODUCTION_SETTING_DEFINITIONS)
    const subs = navPath(parent, zhCn['settings.generalSection']).split(/(?=M)/)
    // 按子路径（M 起）切分：两枚开关主体胶囊 + 两枚圆点，共 4 段——
    // 地球字形为 3 段（外圆 + 赤道线 + 经线环），段数与形态断言据此暴露换形差异
    expect(subs).toHaveLength(4)
    // 两枚开关主体：同宽胶囊横杆（18 宽、两段半圆端）、纵向错位上下排列
    expect(subs[0]).toBe('M7 2h10a4 4 0 0 1 0 8H7a4 4 0 0 1 0-8Z')
    expect(subs[2]).toBe('M7 14h10a4 4 0 0 1 0 8H7a4 4 0 0 1 0-8Z')
    // 两枚圆点：r=2 描边小圆，上一枚偏左（圆心 x=8）、下一枚偏右（x=16），拨杆方向相反
    expect(subs[1]).toBe('M8 4a2 2 0 1 0 0 4 2 2 0 1 0 0-4')
    expect(subs[3]).toBe('M16 16a2 2 0 1 0 0 4 2 2 0 1 0 0-4')
  })

  it('其余条目图标不变：编辑器仍为铅笔起笔字形（与「常规」新字形可区分）', () => {
    const { parent } = makeView(PRODUCTION_SETTING_DEFINITIONS)
    const editor = navPath(parent, zhCn['settings.editorCategory'])
    expect(editor.startsWith('M14 4l6 6')).toBe(true)
    expect(editor).not.toBe(navPath(parent, zhCn['settings.generalSection']))
  })
})

describe('外观合并分页（#231）', () => {
  /** 完整装配（生产注册口径）：快捷键 + 外观（组合分页）+ 索引维护 */
  function makeFullView(): {
    view: SettingsPageView
    parent: HTMLElement
    snippets: CssSnippetSettingsSection
  } {
    const snippets = new CssSnippetSettingsSection({ postMessage() {} })
    const appearance = new AppearanceSection(
      new EditorThemeSelectionSection({ postMessage() {} }),
      new ThemeSelectionSection(new AddonThemesStore(), { postMessage: () => {} }),
      snippets,
      new StyleReferenceSection({ postMessage() {} }, FIXTURE_STYLE_DATA),
    )
    const view = new SettingsPageView({ postMessage() {} }, PRODUCTION_SETTING_DEFINITIONS, [
      new KeybindingSettingsSection({ postMessage() {} }),
      appearance,
      new IndexMaintenanceSection({ postMessage() {} }),
    ])
    const parent = document.createElement('div')
    view.mount(parent)
    return { view, parent, snippets }
  }

  function navItems(parent: HTMLElement): HTMLButtonElement[] {
    return [...parent.querySelectorAll<HTMLButtonElement>('.vsidian-settings-nav-item')]
  }
  function tabOf(parent: HTMLElement, id: string): HTMLButtonElement {
    const tab = parent.querySelector<HTMLButtonElement>(`.vsidian-style-ref-tab[data-tab="${id}"]`)
    expect(tab, `页签 ${id} 应已渲染`).toBeTruthy()
    return tab!
  }
  /** 点击全局搜索结果（外观分组、条目文本匹配） */
  function clickAppearanceResult(parent: HTMLElement, text: string): void {
    const result = [...parent.querySelectorAll<HTMLButtonElement>('.vsidian-settings-result')]
      .find((b) => b.querySelector('.vsidian-settings-result-category')?.textContent === zhCn['appearance.title']
        && (b.textContent ?? '').includes(text))
    expect(result, `外观分组应命中「${text}」`).toBeTruthy()
    result!.click()
  }

  it('侧栏中「外观」排在快捷键之后，并保留调色板图标', () => {
    const { parent } = makeFullView()
    expect(navItems(parent).map((b) => b.textContent)).toEqual([
      zhCn['settings.generalSection'],
      zhCn['settings.editorCategory'],
      zhCn['settings.displaySection'],
      zhCn['settings.filesLinksSection'],
      zhCn['settings.experimentalSection'],
      zhCn['keybindingSettings.title'],
      zhCn['appearance.title'],
    ])
    // 外观条目 icon 是调色板：主体轮廓（lucide palette 形）+ 颜料孔圆点子路径
    const appearanceNav = navItems(parent).find((b) => b.textContent === zhCn['appearance.title'])!
    const d = appearanceNav.querySelector('svg path')!.getAttribute('d')!
    expect(d).toContain('M12 2C6.5 2 2 6.5 2 12')
    expect(d).toContain('M17.5 10.5h.01')
    // book 字形随样式参考侧栏条目退役：全部侧栏条目不再出现书本轮廓
    expect(navItems(parent).some((b) =>
      b.querySelector('svg path')?.getAttribute('d')?.startsWith('M4 19.5A2.5'))).toBe(false)
  })

  it('focusSection 带 entry（#231）：宿主命令直达外观指定页签（overview → 样式参考）', () => {
    const { view, parent } = makeFullView()
    view.handleHostMessage({ kind: 'settings.focusSection', section: 'appearance', entry: 'overview' })
    expect(parent.querySelector('.vsidian-settings-heading')?.textContent).toBe(zhCn['appearance.title'])
    expect(tabOf(parent, 'overview').getAttribute('aria-selected')).toBe('true')
    expect(parent.querySelector('.vsidian-style-ref-overview')!.hasAttribute('hidden')).toBe(false)
    expect(parent.querySelector('.vsidian-style-ref-detail')!.hasAttribute('hidden')).toBe(true)
  })

  it('全局搜索路由：片段文件、契约条目与总表分别直达 CSS 片段的三个视图', () => {
    const { parent, snippets } = makeFullView()
    // 片段条目进搜索索引（宿主状态直连实例）
    snippets.handleHostMessage({
      kind: 'snippets.state', directory: 'D:/s', readError: false, paused: false, version: 1,
      entries: [{ name: 'github.css', enabled: false }],
    })
    const search = parent.querySelector<HTMLInputElement>('input[type=search]')!
    // 片段文件命中 → 落 CSS 片段页签（可见目录行）
    search.value = 'github.css'
    search.dispatchEvent(new Event('input'))
    clickAppearanceResult(parent, 'github.css')
    expect(search.value).toBe('')
    expect(parent.querySelector('[data-primary="css"]')?.getAttribute('aria-selected')).toBe('true')
    expect(tabOf(parent, 'cssSnippets').getAttribute('aria-selected')).toBe('true')
    expect(parent.querySelector('.vsidian-appearance-snippets')!.hasAttribute('hidden')).toBe(false)
    // 契约条目命中 → 落详细查询页签（条目卡片定位高亮）
    const wikilink = STYLE_GUIDE_ENTRIES.find((e) => e.id === 'live-wikilink')!
    search.value = wikilink.target
    search.dispatchEvent(new Event('input'))
    clickAppearanceResult(parent, wikilink.target)
    expect(tabOf(parent, 'detail').getAttribute('aria-selected')).toBe('true')
    expect(parent.querySelector('.vsidian-style-ref-detail')!.hasAttribute('hidden')).toBe(false)
    expect(parent.querySelector('[data-entry="live-wikilink"]')!.classList
      .contains('vsidian-settings-item-located')).toBe(true)
    // 总表命中 → 落样式参考页签（版本说明可见）
    search.value = zhCn['styleRef.title']
    search.dispatchEvent(new Event('input'))
    clickAppearanceResult(parent, zhCn['styleRef.title'])
    expect(tabOf(parent, 'overview').getAttribute('aria-selected')).toBe('true')
    expect(parent.querySelector('.vsidian-style-ref-overview')!.hasAttribute('hidden')).toBe(false)
  })
})

describe('分词组设置回显：就地同步不重建（定位态保持）', () => {
  /** 生产注册口径（含分词委托组）+ 外发消息捕获。单测无 settingsMain 的
   *  window 分发，组消息按生产分发语义直达组实例 */
  function makeWordsegView(): {
    view: SettingsPageView
    wordSegment: WordSegmentSection
    sent: unknown[]
    parent: HTMLElement
  } {
    const sent: unknown[] = []
    const wordSegment = new WordSegmentSection({ postMessage: (m) => sent.push(m) })
    const view = new SettingsPageView(
      { postMessage: (m) => sent.push(m) },
      PRODUCTION_SETTING_DEFINITIONS,
      [],
      [wordSegment],
    )
    const parent = document.createElement('div')
    view.mount(parent)
    return { view, wordSegment, sent, parent }
  }

  it('定位态收到 settings.snapshot 回显：组不重建、定位类保持，radio 选中态就地更新', () => {
    const { view, wordSegment, parent } = makeWordsegView()
    view.handleHostMessage({ kind: 'settings.focusSection', section: 'wordSegment', entry: 'engine' })
    const located = parent.querySelector('.vsidian-wordseg-block.vsidian-settings-item-located')
    expect(located, '定位类应已加上').toBeTruthy()
    // 权威回显到达（真实时序：定位后任一设置保存广播 / 快照应答）
    wordSegment.handleHostMessage({
      kind: 'settings.snapshot',
      values: { 'editor.wordSegmentEngine': 'jieba', 'editor.wordSegmentSource': 'npmmirror' },
    })
    // 无参重建会丢定位类（真浏览器套件时序敏感失败实证）——必须就地同步
    expect(parent.querySelector('.vsidian-wordseg-block.vsidian-settings-item-located')).toBe(located)
    expect(parent.querySelectorAll('.vsidian-wordseg-block')).toHaveLength(2)
    expect(parent.querySelector<HTMLInputElement>(
      'input[name="wordseg-editor.wordSegmentEngine"][value="jieba"]')!.checked).toBe(true)
    expect(parent.querySelector<HTMLInputElement>(
      'input[name="wordseg-editor.wordSegmentEngine"][value="builtin"]')!.checked).toBe(false)
    expect(parent.querySelector<HTMLInputElement>(
      'input[name="wordseg-editor.wordSegmentSource"][value="npmmirror"]')!.checked).toBe(true)
  })

  it('回显就地的灰化联动：engine 非 jieba 时下载源灰化、custom 输入禁用', () => {
    const { view, wordSegment, parent } = makeWordsegView()
    view.handleHostMessage({ kind: 'settings.focusSection', section: 'wordSegment', entry: 'engine' })
    wordSegment.handleHostMessage({
      kind: 'settings.changed',
      values: { 'editor.wordSegmentEngine': 'builtin', 'editor.wordSegmentSource': 'jsdelivr' },
    })
    expect(parent.querySelector<HTMLInputElement>(
      'input[name="wordseg-editor.wordSegmentSource"][value="jsdelivr"]')!.disabled).toBe(true)
    expect(parent.querySelector<HTMLInputElement>(
      'input[name="wordseg-editor.wordSegmentSource"][value="npmmirror"]')!.disabled).toBe(true)
    expect(parent.querySelector<HTMLInputElement>(
      'input.vsidian-wordseg-custom-url')!.disabled).toBe(true)
    // 定位态依旧保持（同一断言锚点防回归）
    expect(parent.querySelector('.vsidian-wordseg-block.vsidian-settings-item-located')).toBeTruthy()
  })
})

describe('会话内恢复：uiState 上报与 focusSection.scroll 应用（面板关闭/重载后分页与滚动还原）', () => {
  /** 生产注册口径 + 外发消息捕获（uiState 上报断言需要桥侧记录） */
  function makeTrackedFullView(): { view: SettingsPageView; sent: unknown[]; parent: HTMLElement } {
    const sent: unknown[] = []
    const snippets = new CssSnippetSettingsSection({ postMessage() {} })
    const appearance = new AppearanceSection(
      new EditorThemeSelectionSection({ postMessage() {} }),
      new ThemeSelectionSection(new AddonThemesStore(), { postMessage: () => {} }),
      snippets,
      new StyleReferenceSection({ postMessage() {} }, FIXTURE_STYLE_DATA),
    )
    const view = new SettingsPageView(
      { postMessage: (m) => sent.push(m) },
      PRODUCTION_SETTING_DEFINITIONS,
      [new KeybindingSettingsSection({ postMessage() {} }), appearance, new IndexMaintenanceSection({ postMessage() {} })],
    )
    const parent = document.createElement('div')
    view.mount(parent)
    return { view, sent, parent }
  }
  function mainEl(parent: HTMLElement): HTMLElement {
    const main = parent.querySelector<HTMLElement>('.vsidian-settings-main')
    expect(main, '主区滚动容器应已渲染').toBeTruthy()
    return main!
  }
  function uiStateMessages(sent: unknown[]): Array<{ kind: string; section: string; scrollTop: number }> {
    return sent.filter((m) => (m as { kind?: string }).kind === 'settings.uiState') as never
  }

  it.each(['Escape', 'invalid'])('前一次保存失败不会冲掉新草稿，%s 放弃后回到宿主确认值', action => {
    const { view, parent, sent } = makeTrackedFullView()
    document.body.append(parent)
    const key = 'appearance.scale.h1'
    const rollback = { kind: 'settings.snapshot', values: { [key]: 1.5 } }
    view.handleHostMessage(rollback)
    view.selectSection('appearance', key)
    const box = parent.querySelector<HTMLInputElement>(`[data-number-for="${key}"]`)!
    const range = parent.querySelector<HTMLInputElement>(`[data-setting-key="${key}"]`)!
    const edit = (value: string) => {
      box.focus()
      box.value = value
      box.dispatchEvent(new Event('input', { bubbles: true }))
    }
    edit('2')
    box.blur()
    edit('1.8')
    view.handleHostMessage(rollback)
    expect(box.value).toBe('1.8')
    expect(range.value).toBe('1.8')
    if (action === 'Escape') box.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    else { edit('4'); box.blur() }
    expect(box.value).toBe('1.50')
    expect(range.value).toBe('1.5')
    expect(sent.filter(m => (m as { kind: string }).kind === 'settings.set')).toEqual([
      { kind: 'settings.set', values: { [key]: 2 } },
    ])
    view.dispose()
    parent.remove()
  })

  it('切换分页上报 uiState：section 为目标分页，scrollTop 为复位后的 0；分页有输入态时携带 state 载荷', () => {
    const { sent, parent } = makeTrackedFullView()
    clickNav(parent, zhCn['appearance.title'])
    expect(uiStateMessages(sent).at(-1)).toEqual({
      kind: 'settings.uiState', section: 'appearance', scrollTop: 0,
      state: { tab: 'editorTheme' },
    })
  })

  it('装载首帧回落默认页不上报：重开时不得抢在握手前覆盖宿主记忆（真实时序缺陷回归）', () => {
    // 真实 webview 时序：mount 首帧 render 的上报先于 settings.get 到达
    // 宿主——若上报默认回落页，宿主记忆被覆盖成 general，重开恢复永远
    // 落回默认（集成用例「会话内恢复」超时实证）。首帧不报，记忆存活到
    // 握手；用户真实切页/滚动才产生上报
    const { sent } = makeTrackedFullView()
    expect(uiStateMessages(sent)).toEqual([])
  })

  it('主区滚动（scroll 事件）上报 uiState：携带当前分页与滚动位置', () => {
    const { sent, parent } = makeTrackedFullView()
    clickNav(parent, zhCn['appearance.title'])
    sent.length = 0
    const main = mainEl(parent)
    main.scrollTop = 200
    main.dispatchEvent(new Event('scroll'))
    expect(uiStateMessages(sent)).toEqual([
      { kind: 'settings.uiState', section: 'appearance', scrollTop: 200 },
    ])
    // 分页上下文未变时视图不得复位滚动（#155 既有契约），上报后滚动保持
    expect(main.scrollTop).toBe(200)
  })

  it('浮点滚动位置取整后上报：DOM scrollTop 为 double（zoom/分数缩放），守卫只收非负整数', () => {
    const { sent, parent } = makeTrackedFullView()
    clickNav(parent, zhCn['appearance.title'])
    sent.length = 0
    const main = mainEl(parent)
    main.scrollTop = 133.6
    main.dispatchEvent(new Event('scroll'))
    // 不取整的消息会在宿主 isWebviewToHost 整条被拒（静默丢弃），恢复失效
    expect(uiStateMessages(sent)).toEqual([
      { kind: 'settings.uiState', section: 'appearance', scrollTop: 134 },
    ])
  })

  it('默认分页内滚动：section 回落首个分类（general）——用户未点过侧栏也须可恢复', () => {
    const { sent, parent } = makeTrackedFullView()
    const main = mainEl(parent)
    main.scrollTop = 300
    main.dispatchEvent(new Event('scroll'))
    expect(uiStateMessages(sent).at(-1)).toEqual({
      kind: 'settings.uiState', section: 'general', scrollTop: 300,
    })
  })

  it('focusSection 带 scroll（恢复形态）：切到目标分页并恢复滚动位置', () => {
    const { view, parent } = makeTrackedFullView()
    view.handleHostMessage({ kind: 'settings.focusSection', section: 'appearance', scroll: 120 })
    expect(parent.querySelector('.vsidian-settings-heading')?.textContent).toBe(zhCn['appearance.title'])
    expect(mainEl(parent).scrollTop).toBe(120)
  })

  it('T01：上报 display id，重载恢复显示分页、侧栏高亮和主区滚动', () => {
    const first = makeTrackedFullView()
    first.view.selectSection('display')
    expect(uiStateMessages(first.sent).at(-1)).toEqual({ kind: 'settings.uiState', section: 'display', scrollTop: 0 })
    const main = mainEl(first.parent)
    main.scrollTop = 240
    main.dispatchEvent(new Event('scroll'))
    const saved = uiStateMessages(first.sent).at(-1)!
    expect(saved).toEqual({ kind: 'settings.uiState', section: 'display', scrollTop: 240 })
    first.view.dispose()

    const reopened = makeTrackedFullView()
    reopened.view.handleHostMessage({ kind: 'settings.focusSection', section: saved.section, scroll: saved.scrollTop })
    expect(reopened.parent.querySelector('.vsidian-settings-heading')?.textContent).toBe('显示')
    expect(reopened.parent.querySelector('.vsidian-settings-nav-item[aria-current="page"]')?.textContent).toBe('显示')
    expect(mainEl(reopened.parent).scrollTop).toBe(saved.scrollTop)
    reopened.view.dispose()
  })

  it('focusSection section=index（#332 改名后分页 id 不变）：打开文件与链接页', () => {
    const { view, parent } = makeTrackedFullView()
    view.handleHostMessage({ kind: 'settings.focusSection', section: 'index' })
    expect(parent.querySelector('.vsidian-settings-heading')?.textContent)
      .toBe(zhCn['settings.filesLinksSection'])
  })

  it('focusSection 不带 scroll（既有定位形态）：切页复位顶部，定位语义不回归', () => {
    const { view, sent, parent } = makeTrackedFullView()
    clickNav(parent, zhCn['appearance.title'])
    mainEl(parent).scrollTop = 200
    sent.length = 0
    view.handleHostMessage({ kind: 'settings.focusSection', section: 'general' })
    expect(parent.querySelector('.vsidian-settings-heading')?.textContent).toBe(zhCn['settings.generalSection'])
    expect(mainEl(parent).scrollTop).toBe(0)
  })
})

describe('会话内恢复：state 载荷（分页内输入态上报与恢复，方案 A）', () => {
  function makeTrackedFullView(): { view: SettingsPageView; sent: unknown[]; parent: HTMLElement } {
    const sent: unknown[] = []
    const snippets = new CssSnippetSettingsSection({ postMessage() {} })
    const appearance = new AppearanceSection(
      new EditorThemeSelectionSection({ postMessage() {} }),
      new ThemeSelectionSection(new AddonThemesStore(), { postMessage: () => {} }),
      snippets,
      new StyleReferenceSection({ postMessage() {} }, FIXTURE_STYLE_DATA),
    )
    const view = new SettingsPageView(
      { postMessage: (m) => sent.push(m) },
      PRODUCTION_SETTING_DEFINITIONS,
      [new KeybindingSettingsSection({ postMessage() {} }), appearance, new IndexMaintenanceSection({ postMessage() {} })],
    )
    const parent = document.createElement('div')
    view.mount(parent)
    return { view, sent, parent }
  }
  const uiStateMessages = (sent: unknown[]) =>
    sent.filter((m) => (m as { kind?: string }).kind === 'settings.uiState')
  const keySearch = (parent: HTMLElement) =>
    parent.querySelector<HTMLInputElement>('.vsidian-keybindings-search')!
  const keyChip = (parent: HTMLElement, kind: string) =>
    parent.querySelector<HTMLButtonElement>(`.vsidian-keybindings-filter[data-filter="${kind}"]`)!

  it('快捷键页输入态变化经 sink 即时上报：uiState 携带 captureState 载荷', () => {
    const { sent, parent } = makeTrackedFullView()
    clickNav(parent, zhCn['keybindingSettings.title'])
    sent.length = 0
    keySearch(parent).value = '粗体'
    keySearch(parent).dispatchEvent(new Event('input', { bubbles: true }))
    expect(uiStateMessages(sent).at(-1)).toMatchObject({
      kind: 'settings.uiState', section: 'keybindings',
      state: { query: '粗体', searchMode: 'text', filter: 'all' },
    })
    keyChip(parent, 'userAssigned').click()
    expect(uiStateMessages(sent).at(-1)).toMatchObject({
      state: { query: '粗体', filter: 'userAssigned' },
    })
  })

  it('滚动上报不携带 state（输入态未变省载荷）：同分页滚动不重复报 state', () => {
    const { sent, parent } = makeTrackedFullView()
    clickNav(parent, zhCn['keybindingSettings.title'])
    keySearch(parent).value = '粗体'
    keySearch(parent).dispatchEvent(new Event('input', { bubbles: true }))
    sent.length = 0
    const main = parent.querySelector<HTMLElement>('.vsidian-settings-main')!
    main.scrollTop = 120
    main.dispatchEvent(new Event('scroll'))
    const last = uiStateMessages(sent).at(-1) as { state?: unknown }
    expect(last).toMatchObject({ kind: 'settings.uiState', section: 'keybindings', scrollTop: 120 })
    expect('state' in last && last.state !== undefined).toBe(false)
  })

  it('focusSection 带 state（恢复形态）：分页内输入态还原（mount 前应用）', () => {
    const { view, parent } = makeTrackedFullView()
    view.handleHostMessage({
      kind: 'settings.focusSection', section: 'keybindings', scroll: 0,
      state: { query: '粗体', keyQuery: '', searchMode: 'text', filter: 'userAssigned' },
    })
    expect(keySearch(parent).value).toBe('粗体')
    expect(keyChip(parent, 'userAssigned').getAttribute('aria-pressed')).toBe('true')
  })

  it('focusSection 带 entry（显式定位）：不应用 state（定位优先，防御性跳过）', () => {
    const { view, parent } = makeTrackedFullView()
    view.handleHostMessage({
      kind: 'settings.focusSection', section: 'keybindings', entry: 'italic',
      state: { query: '粗体', keyQuery: '', searchMode: 'text', filter: 'userAssigned' },
    })
    // 显式定位语义：mount 的 focusEntry 清空分支生效，恢复载荷不得落地
    expect(keySearch(parent).value).toBe('')
    expect(keyChip(parent, 'all').getAttribute('aria-pressed')).toBe('true')
  })

  it('外观页签选择经 state 载荷上报与恢复', () => {
    const { view, sent, parent } = makeTrackedFullView()
    clickNav(parent, zhCn['appearance.title'])
    sent.length = 0
    parent.querySelector<HTMLButtonElement>('[data-primary="css"]')!.click()
    expect(uiStateMessages(sent).at(-1)).toMatchObject({ section: 'appearance', state: { tab: 'cssSnippets' } })
    parent.querySelector<HTMLButtonElement>('.vsidian-style-ref-tab[data-tab="overview"]')!.click()
    expect(uiStateMessages(sent).at(-1)).toMatchObject({
      kind: 'settings.uiState', section: 'appearance', state: { tab: 'overview' },
    })
    // 面板重载路径：宿主回放 state → 页签还原为样式参考
    view.handleHostMessage({
      kind: 'settings.focusSection', section: 'appearance', scroll: 0, state: { tab: 'detail' },
    })
    expect(parent.querySelector('.vsidian-style-ref-tab[data-tab="detail"]')!.getAttribute('aria-selected')).toBe('true')
    expect(parent.querySelector('.vsidian-style-ref-detail')!.hasAttribute('hidden')).toBe(false)
  })

  it('无输入态分页（general）上报不带 state 字段：旧消息形态保持', () => {
    const { sent, parent } = makeTrackedFullView()
    clickNav(parent, zhCn['settings.generalSection'])
    const last = uiStateMessages(sent).at(-1) as { state?: unknown }
    expect('state' in last && last.state !== undefined).toBe(false)
  })
})

describe('文件与链接分页（#332 设置重组：图片/引用视图迁入 + liveDirect 灰化联动补漏）', () => {
  /** 生产注册口径完整装配：侧栏含快捷键与文件与链接两条附加分页 */
  function makeFilesView(): { view: SettingsPageView; sent: unknown[]; parent: HTMLElement } {
    const sent: unknown[] = []
    const view = new SettingsPageView(
      { postMessage: (m) => sent.push(m) },
      PRODUCTION_SETTING_DEFINITIONS,
      [
        new KeybindingSettingsSection({ postMessage() {} }),
        new IndexMaintenanceSection({ postMessage: (m) => sent.push(m) }),
      ],
    )
    const parent = document.createElement('div')
    view.mount(parent)
    return { view, sent, parent }
  }
  const sectionTitlesOf = (parent: HTMLElement): string[] =>
    [...parent.querySelectorAll('.vsidian-settings-group-title')].map((el) => el.textContent ?? '')
  const itemTitlesOf = (parent: HTMLElement, title: string): string[] =>
    [...sectionByTitle(parent, title).querySelectorAll(`.${SETTINGS_PAGE_CLASS_NAMES.item}`)]
      .map((el) => el.querySelector(`.${SETTINGS_PAGE_CLASS_NAMES.itemTitle}`)?.textContent ?? '')

  it('页内四组：内部链接/图片/引用视图在前，索引维护收尾，不再呈现 PDF 导出', () => {
    const { parent } = makeFilesView()
    clickNav(parent, zhCn['settings.filesLinksSection'])
    expect(parent.querySelector('.vsidian-settings-heading')?.textContent)
      .toBe(zhCn['settings.filesLinksSection'])
    expect(sectionTitlesOf(parent)).toEqual([
      zhCn['settings.groupLink'],
      zhCn['settings.groupImage'],
      zhCn['settings.groupRefview'],
      zhCn['indexMaintenance.title'],
    ])
    expect(parent.querySelector('[data-setting-key^="pdfExport."]')).toBeNull()
    expect(itemTitlesOf(parent, zhCn['settings.groupImage'])).toEqual([
      zhCn['setting.imagePaste.title'],
      zhCn['setting.imagePasteLocation.title'],
      zhCn['setting.imagePasteSubpath.title'],
      zhCn['setting.imagePasteLinkFormat.title'],
    ])
    // 索引维护降为页内二级组：h3 组标题在分页自有内容容器内（原分页内容不回归）
    const content = parent.querySelector('.vsidian-settings-section-content')
    expect(content).toBeTruthy()
    expect(content!.querySelector('.vsidian-settings-group-title')?.textContent)
      .toBe(zhCn['indexMaintenance.title'])
    expect(content!.querySelector('.vsidian-index-patterns')).toBeTruthy()
  })

  it('内部链接组（#556 T5）：三档下拉逐字 zh 文案、默认 relative、变更上送与快照回显', () => {
    const { view, sent, parent } = makeFilesView()
    clickNav(parent, zhCn['settings.filesLinksSection'])
    const group = sectionByTitle(parent, zhCn['settings.groupLink'])
    const select = group.querySelector<HTMLSelectElement>(
      `select.${SETTINGS_PAGE_CLASS_NAMES.select}[data-setting-key="link.insertPathType"]`)!
    expect(select, '内部链接类型应渲染枚举下拉').toBeTruthy()
    expect([...select.options].map((o) => o.value)).toEqual(['shortest', 'relative', 'absolute'])
    expect([...select.options].map((o) => o.textContent)).toEqual([
      zhCn['setting.linkInsertPathTypeShortest'],
      zhCn['setting.linkInsertPathTypeRelative'],
      zhCn['setting.linkInsertPathTypeAbsolute'],
    ])
    expect(select.value).toBe('relative')
    // 变更上送 settings.set 携带所选档位
    select.value = 'shortest'
    select.dispatchEvent(new Event('change'))
    expect(sent).toContainEqual({
      kind: 'settings.set',
      values: { 'link.insertPathType': 'shortest' },
    })
    // 快照回显：宿主权威（重开/他窗口改值）更新下拉当前值
    view.handleHostMessage({ kind: 'settings.snapshot', values: { 'link.insertPathType': 'absolute' } })
    expect(select.value).toBe('absolute')
  })

  it('链接图标开关：文件与链接首组 link.*，webIcons 随 link.icons 灰化且值保留，变更上送与快照回显', () => {
    const { view, sent, parent } = makeViewWithFilesPage(PRODUCTION_SETTING_DEFINITIONS)
    clickNav(parent, zhCn['settings.filesLinksSection'])
    const group = sectionByTitle(parent, zhCn['settings.groupLink'])
    expect(itemTitlesOf(parent, zhCn['settings.groupLink'])).toEqual([
      zhCn['setting.linkIcons.title'],
      zhCn['setting.linkWebIcons.title'],
      zhCn['setting.linkInsertPathType.title'],
    ])
    const icons = group.querySelector<HTMLInputElement>('input[data-setting-key="link.icons"]')!
    const webIcons = group.querySelector<HTMLInputElement>('input[data-setting-key="link.webIcons"]')!
    expect(icons.checked).toBe(true)
    expect(webIcons.checked).toBe(true)
    expect(icons.disabled).toBe(false)
    expect(webIcons.disabled).toBe(false)
    // 关闭总开关：webIcons 灰化禁用但值保留（依赖关闭不清除值）
    view.handleHostMessage({ kind: 'settings.snapshot', values: { 'link.icons': false, 'link.webIcons': true } })
    expect(icons.checked).toBe(false)
    expect(webIcons.checked).toBe(true)
    expect(webIcons.disabled).toBe(true)
    expect(webIcons.closest(`.${SETTINGS_PAGE_CLASS_NAMES.item}`)!.classList
      .contains('vsidian-settings-item-disabled')).toBe(true)
    // 用户点击总开关上送 settings.set；宿主回推 settings.changed 就地解灰
    icons.checked = true
    icons.dispatchEvent(new Event('change'))
    expect(sent).toContainEqual({ kind: 'settings.set', values: { 'link.icons': true } })
    view.handleHostMessage({ kind: 'settings.changed', values: { 'link.icons': true, 'link.webIcons': true } })
    expect(webIcons.disabled).toBe(false)
    expect(webIcons.closest(`.${SETTINGS_PAGE_CLASS_NAMES.item}`)!.classList
      .contains('vsidian-settings-item-disabled')).toBe(false)
    webIcons.checked = false
    webIcons.dispatchEvent(new Event('change'))
    expect(sent).toContainEqual({ kind: 'settings.set', values: { 'link.webIcons': false } })
  })

  it('组标题图标：内部链接=内联链环字形、图片=内联山形相框、引用视图/索引维护=生图资产槽（#332 二轮 pointerLink/dbLink）', () => {
    const { parent } = makeFilesView()
    clickNav(parent, zhCn['settings.filesLinksSection'])
    // #556 T5 内部链接组：内联链环字形（ICON_PATHS 注册表登记的 link 字形）
    const linkTitle = sectionByTitle(parent, zhCn['settings.groupLink'])
      .querySelector('.vsidian-settings-group-title')!
    const linkSvg = linkTitle.querySelector('svg')!
    expect(linkSvg, '内部链接组标题应带内联字形').toBeTruthy()
    expect(linkTitle.firstElementChild).toBe(linkSvg)
    expect(linkSvg.getAttribute('aria-hidden')).toBe('true')
    expect(linkSvg.querySelector('path')!.getAttribute('d')).toBe(
      'M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71')
    // 图片组仍是内联字形（山形相框）
    const dOf = (title: string) =>
      sectionByTitle(parent, title).querySelector('.vsidian-settings-group-title svg path')!
        .getAttribute('d')!
    expect(dOf(zhCn['settings.groupImage'])).toBe(
      'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2ZM11 9a2 2 0 1 1-4 0 2 2 0 0 1 4 0M21 15l-3.09-3.09a2 2 0 0 0-2.82 0L6 21')
    // 引用视图组：生图资产槽（generated-icon span，CSS 按 data-icon 映射明暗背景）
    const refviewGlyph = sectionByTitle(parent, zhCn['settings.groupRefview'])
      .querySelector<HTMLElement>('.vsidian-settings-group-title .vsidian-settings-generated-icon')!
    expect(refviewGlyph.dataset.icon).toBe('pointerLink')
    expect(refviewGlyph.previousElementSibling).toBeNull() // 图标在文字前
    // 索引维护组（分页自有内容的 h3）：同为生图资产槽
    const indexGlyph = parent.querySelector<HTMLElement>(
      '.vsidian-settings-section-content .vsidian-settings-group-title .vsidian-settings-generated-icon')!
    expect(indexGlyph.dataset.icon).toBe('dbLink')
    expect(indexGlyph.parentElement!.textContent).toBe(zhCn['indexMaintenance.title'])
  })

  it('liveDirect 灰化联动：总开关关闭即禁用+灰化类，changed 回推就地解灰（值不清除）', () => {
    const { view, parent } = makeFilesView()
    clickNav(parent, zhCn['settings.filesLinksSection'])
    view.handleHostMessage({ kind: 'settings.snapshot', values: {
      'hover.enabled': false, 'hover.liveDirect': true, 'hover.targetTip': true, 'embed.maxDepth': 3,
    } })
    const liveDirect = parent.querySelector<HTMLInputElement>('input[data-setting-key="hover.liveDirect"]')!
    expect(liveDirect.disabled).toBe(true)
    expect(liveDirect.closest(`.${SETTINGS_PAGE_CLASS_NAMES.item}`)!.classList
      .contains('vsidian-settings-item-disabled')).toBe(true)
    expect(liveDirect.checked).toBe(true) // 依赖灰化不清除值：解灰后按原值生效
    // 跳转目标提示不随总开关灰化（#299）。
    const targetTip = parent.querySelector<HTMLInputElement>('input[data-setting-key="hover.targetTip"]')!
    expect(targetTip.disabled).toBe(false)
    // 用户打开总开关：changed 广播就地解灰（同一控件实例，无重渲染）
    view.handleHostMessage({ kind: 'settings.changed', values: {
      'hover.enabled': true, 'hover.liveDirect': true, 'hover.targetTip': true, 'embed.maxDepth': 3,
    } })
    expect(liveDirect.disabled).toBe(false)
    expect(liveDirect.closest(`.${SETTINGS_PAGE_CLASS_NAMES.item}`)!.classList
      .contains('vsidian-settings-item-disabled')).toBe(false)
    expect(liveDirect.checked).toBe(true)
    view.handleHostMessage({ kind: 'settings.changed', values: {
      'hover.enabled': false, 'hover.externalEnabled': false, 'hover.externalCover': true,
      'hover.externalShape': 'page', 'embed.maxDepth': 4,
    } })
    view.selectSection('index', 'embed.maxDepth')
    const embedDepth = parent.querySelector<HTMLInputElement>('input[data-setting-key="embed.maxDepth"]')!
    expect(embedDepth.disabled).toBe(false)
    expect(embedDepth.value).toBe('4')
    expect(embedDepth.closest('.vsidian-settings-item-located')).not.toBeNull()
    const cover = parent.querySelector<HTMLInputElement>('[data-setting-key="hover.externalCover"]')!
    const shape = parent.querySelector<HTMLSelectElement>('[data-setting-key="hover.externalShape"]')!
    expect([cover.disabled, cover.checked, shape.disabled, shape.value]).toEqual([true, true, true, 'page'])
    view.handleHostMessage({ kind: 'settings.changed', values: {
      'hover.enabled': false, 'hover.externalEnabled': true, 'hover.externalCover': true,
      'hover.externalShape': 'page', 'embed.maxDepth': 4,
    } })
    expect([cover.disabled, cover.checked, shape.disabled, shape.value]).toEqual([false, true, false, 'page'])
  })

  it('outlinePreview 灰化联动（#577）：随悬停总开关禁用/解灰，值不清除；呈现于引用视图组', () => {
    const { view, parent } = makeFilesView()
    clickNav(parent, zhCn['settings.filesLinksSection'])
    view.handleHostMessage({ kind: 'settings.snapshot', values: {
      'hover.enabled': false, 'hover.outlinePreview': true,
    } })
    const outlinePreview = parent.querySelector<HTMLInputElement>('input[data-setting-key="hover.outlinePreview"]')!
    expect(outlinePreview, '引用视图组应含大纲悬停开关').not.toBeNull()
    expect(outlinePreview.disabled).toBe(true)
    expect(outlinePreview.closest(`.${SETTINGS_PAGE_CLASS_NAMES.item}`)!.classList
      .contains('vsidian-settings-item-disabled')).toBe(true)
    expect(outlinePreview.checked).toBe(true) // 灰化不清除值
    // 总开关开启：changed 广播就地解灰
    view.handleHostMessage({ kind: 'settings.changed', values: {
      'hover.enabled': true, 'hover.outlinePreview': true,
    } })
    expect(outlinePreview.disabled).toBe(false)
    expect(outlinePreview.closest(`.${SETTINGS_PAGE_CLASS_NAMES.item}`)!.classList
      .contains('vsidian-settings-item-disabled')).toBe(false)
  })

  it('全局搜索路由：引用视图/图片条目落文件与链接分组并定位组内行', () => {
    const { parent } = makeFilesView()
    const search = parent.querySelector<HTMLInputElement>('input[type=search]')!
    search.value = zhCn['setting.hoverEnabled.title']
    search.dispatchEvent(new Event('input'))
    const result = [...parent.querySelectorAll<HTMLButtonElement>('.vsidian-settings-result')]
      .find((b) => b.querySelector('.vsidian-settings-result-category')?.textContent === zhCn['settings.filesLinksSection']
        && (b.textContent ?? '').includes(zhCn['setting.hoverEnabled.title']))
    expect(result, '引用视图条目应落文件与链接分组').toBeTruthy()
    result!.click()
    expect(parent.querySelector('[data-setting-key="hover.enabled"]')!.closest(`.${SETTINGS_PAGE_CLASS_NAMES.item}`)!.classList
      .contains('vsidian-settings-item-located')).toBe(true)
    // 图片条目同归属（编辑器页分组不再收录）
    search.value = zhCn['setting.imagePaste.title']
    search.dispatchEvent(new Event('input'))
    const imageResult = [...parent.querySelectorAll<HTMLButtonElement>('.vsidian-settings-result')]
      .find((b) => b.querySelector('.vsidian-settings-result-category')?.textContent === zhCn['settings.filesLinksSection'])
    expect(imageResult, '图片粘贴条目应落文件与链接分组').toBeTruthy()
    imageResult!.click()
    expect(parent.querySelector('[data-setting-key="image.paste"]')!.closest(`.${SETTINGS_PAGE_CLASS_NAMES.item}`)!.classList
      .contains('vsidian-settings-item-located')).toBe(true)
  })
})

describe('#596 恢复滚动补放：pending 状态机（异步内容未起高时的代报与三条件失效）', () => {
  /** 生产注册口径 + 外发消息捕获（与「会话内恢复」组同装配） */
  function makeTrackedFullView(): { view: SettingsPageView; sent: unknown[]; parent: HTMLElement } {
    const sent: unknown[] = []
    const snippets = new CssSnippetSettingsSection({ postMessage() {} })
    const appearance = new AppearanceSection(
      new EditorThemeSelectionSection({ postMessage() {} }),
      new ThemeSelectionSection(new AddonThemesStore(), { postMessage: () => {} }),
      snippets,
      new StyleReferenceSection({ postMessage() {} }, FIXTURE_STYLE_DATA),
    )
    const view = new SettingsPageView(
      { postMessage: (m) => sent.push(m) },
      PRODUCTION_SETTING_DEFINITIONS,
      [new KeybindingSettingsSection({ postMessage() {} }), appearance, new IndexMaintenanceSection({ postMessage() {} })],
    )
    const parent = document.createElement('div')
    view.mount(parent)
    return { view, sent, parent }
  }
  function mainEl(parent: HTMLElement): HTMLElement {
    const main = parent.querySelector<HTMLElement>('.vsidian-settings-main')
    expect(main, '主区滚动容器应已渲染').toBeTruthy()
    return main!
  }
  function uiStateMessages(sent: unknown[]): Array<{ kind: string; section: string; scrollTop: number; state?: unknown }> {
    return sent.filter((m) => (m as { kind?: string }).kind === 'settings.uiState') as never
  }
  /** 可滚动主区替身（jsdom 无布局）：scrollTop 赋值按 scrollHeight−clientHeight
   *  钳位。geometry 保持引用，测试中途改 scrollHeight 即模拟异步内容起高 */
  function stubScrollableMain(main: HTMLElement, geometry: { scrollHeight: number; clientHeight: number }): void {
    let top = 0
    Object.defineProperty(main, 'scrollTop', {
      configurable: true,
      get: () => top,
      set: (value: number) => {
        top = Math.max(0, Math.min(value, geometry.scrollHeight - geometry.clientHeight))
      },
    })
    Object.defineProperty(main, 'scrollHeight', { configurable: true, get: () => geometry.scrollHeight })
    Object.defineProperty(main, 'clientHeight', { configurable: true, get: () => geometry.clientHeight })
  }
  /** ResizeObserver 替身（jsdom 无实现，addonRefViewsEmbedCard 先例）：记录
   *  observe 目标与 disconnect 状态，fire 手动触发回调（模拟内容起高的通知） */
  function installResizeObserverStub(): {
    observers: Array<{ observed: Element[]; disconnected: boolean; fire: () => void }>
  } {
    const observers: Array<{ observed: Element[]; disconnected: boolean; fire: () => void }> = []
    vi.stubGlobal('ResizeObserver', class {
      private readonly record: { observed: Element[]; disconnected: boolean; fire: () => void }
      constructor(callback: ResizeObserverCallback) {
        const record = {
          observed: [] as Element[],
          disconnected: false,
          fire: () => callback([], this as unknown as ResizeObserver),
        }
        this.record = record
        observers.push(record)
      }
      observe(target: Element): void { this.record.observed.push(target) }
      disconnect(): void { this.record.disconnected = true }
    })
    return { observers }
  }
  afterEach(() => { vi.unstubAllGlobals() })

  it('恢复应用被钳（异步内容未起高）：uiState 代报恢复值而非复位/钳位实测值，state 载荷照常携带', () => {
    const { view, sent, parent } = makeTrackedFullView()
    const main = mainEl(parent)
    stubScrollableMain(main, { scrollHeight: 300, clientHeight: 250 }) // 最大可滚 50 < 120
    view.handleHostMessage({ kind: 'settings.focusSection', section: 'appearance', scroll: 120 })
    expect(main.scrollTop).toBe(50) // 应用被钳：内容未起高
    expect(uiStateMessages(sent).at(-1)).toMatchObject({
      kind: 'settings.uiState', section: 'appearance', scrollTop: 120, state: { tab: 'editorTheme' },
    })
    // 钳位之后没有任何 0/50 实测值上报（render 尾上报先于补放完成，是记忆污染点）
    expect(uiStateMessages(sent).every((m) => m.scrollTop === 120)).toBe(true)
  })

  it('条件①：内容起高至足以容纳即补放——观察挂内容容器 listEl，补放后卸载并上报真实值自愈', () => {
    const { observers } = installResizeObserverStub()
    const { view, sent, parent } = makeTrackedFullView()
    const main = mainEl(parent)
    const geometry = { scrollHeight: 300, clientHeight: 250 }
    stubScrollableMain(main, geometry)
    view.handleHostMessage({ kind: 'settings.focusSection', section: 'appearance', scroll: 120 })
    expect(main.scrollTop).toBe(50)
    const observer = observers.at(-1)!
    // 观察面含内容容器 listEl（起高/收缩）与 mainEl（窗口缩放钳位）——
    // 布局变化信号两端都在（scroll 归因的布局静默判定，见 onMainScroll）
    expect(observer.observed).toEqual([
      parent.querySelector('.vsidian-settings-list'), parent.querySelector('.vsidian-settings-main'),
    ])
    // 渐进起高：首拍仍不足（最大可滚 70 < 120）→ 继续观察
    geometry.scrollHeight = 320
    observer.fire()
    expect(main.scrollTop).toBe(50)
    expect(observer.disconnected).toBe(false)
    // 足够高：补放到位、卸载观察
    geometry.scrollHeight = 2000
    observer.fire()
    expect(main.scrollTop).toBe(120)
    expect(observer.disconnected).toBe(true)
    // 补放引发的 scroll 事件上报真实值（宿主记忆接管自愈，同值无副作用）
    main.dispatchEvent(new Event('scroll'))
    expect(uiStateMessages(sent).at(-1)).toMatchObject({ section: 'appearance', scrollTop: 120 })
  })

  it('条件②：用户滚动接管 = 输入信号（武装）+ 非锚点滚动事实——wheel 后主区滚动即作废，上报用户位置', () => {
    const { observers } = installResizeObserverStub()
    const { view, sent, parent } = makeTrackedFullView()
    const main = mainEl(parent)
    const geometry = { scrollHeight: 300, clientHeight: 250 }
    stubScrollableMain(main, geometry)
    view.handleHostMessage({ kind: 'settings.focusSection', section: 'appearance', scroll: 120 })
    const observer = observers.at(-1)!
    // 用户滚轮：wheel 信号只武装接管判定，信号本身不作废（评审 VsidianPR598-001
    // R3 收窄：无滚动事实的输入不接管）
    main.dispatchEvent(new Event('wheel'))
    expect(observer.disconnected).toBe(false)
    main.scrollTop = 30 // 用户滚到 30（钳位上限 50 内）——滚动事实到达
    main.dispatchEvent(new Event('scroll'))
    expect(observer.disconnected).toBe(true)
    expect(uiStateMessages(sent).at(-1)).toMatchObject({ section: 'appearance', scrollTop: 30 })
    // 其后内容起高也不补放：不覆盖用户滚动位置
    geometry.scrollHeight = 2000
    observer.fire()
    expect(main.scrollTop).toBe(30)
  })

  it('输入信号无滚动事实不作废（R3：已取消输入/触摸点击不产生主区滚动）：pending 存续，代报持续，起高照常补放', () => {
    const { observers } = installResizeObserverStub()
    const { view, sent, parent } = makeTrackedFullView()
    const main = mainEl(parent)
    const geometry = { scrollHeight: 300, clientHeight: 250 }
    stubScrollableMain(main, geometry)
    view.handleHostMessage({ kind: 'settings.focusSection', section: 'appearance', scroll: 120 })
    const observer = observers.at(-1)!
    // 三类「有输入信号、无滚动事实」：已取消（preventDefault）的滚轮与空格、
    // 触摸点击（tap）——主区未滚动，不得丢恢复目标或洗掉宿主记忆
    main.addEventListener('wheel', (e) => e.preventDefault(), { once: true, capture: true })
    main.dispatchEvent(new WheelEvent('wheel', { cancelable: true }))
    main.dispatchEvent(new Event('touchstart'))
    main.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }))
    expect(observer.disconnected).toBe(false)
    expect(uiStateMessages(sent).at(-1)).toMatchObject({ section: 'appearance', scrollTop: 120 })
    // 再起高：照常补放恢复值
    geometry.scrollHeight = 2000
    observer.fire()
    expect(main.scrollTop).toBe(120)
  })

  it('armed 输入 + 布局静默窗内的收缩钳位不作废（R5：取消输入/tap 后的布局滚动不丢恢复目标）', () => {
    const { observers } = installResizeObserverStub()
    const { view, sent, parent } = makeTrackedFullView()
    const main = mainEl(parent)
    const geometry = { scrollHeight: 300, clientHeight: 250 }
    stubScrollableMain(main, geometry)
    view.handleHostMessage({ kind: 'settings.focusSection', section: 'appearance', scroll: 120 })
    const observer = observers.at(-1)!
    observer.fire() // 初次观察通知（布局快照，不算布局变化）
    // 取消的滚轮与触摸点击（tap）武装了接管，但随后内容收缩钳位（RO 先行
    // 通知布局变化）——scroll 处于布局静默窗内，归因布局不作废
    main.addEventListener('wheel', (e) => e.preventDefault(), { once: true, capture: true })
    main.dispatchEvent(new WheelEvent('wheel', { cancelable: true }))
    main.dispatchEvent(new Event('touchstart'))
    geometry.scrollHeight = 270 // 收缩（max 塌到 20）：布局变化通知 → 钳位 scroll
    observer.fire()
    main.scrollTop = 20
    main.dispatchEvent(new Event('scroll'))
    expect(observer.disconnected).toBe(false) // 钳位不接管：pending 保留
    expect(uiStateMessages(sent).at(-1)).toMatchObject({ section: 'appearance', scrollTop: 120 }) // 代报持续
    // 再起高：照常补放恢复值
    geometry.scrollHeight = 2000
    observer.fire()
    expect(main.scrollTop).toBe(120)
  })

  it('武装不因时间流逝失效（R5：长按滚动条/触摸 600ms 后才移动仍接管）：armed 持续到滚动事实到达', () => {
    vi.useFakeTimers({ toFake: ['performance'] }) // setup 起统一 mock 时钟（R7 建议）
    try {
      const { observers } = installResizeObserverStub()
      const { view, sent, parent } = makeTrackedFullView()
      const main = mainEl(parent)
      const geometry = { scrollHeight: 300, clientHeight: 250 }
      stubScrollableMain(main, geometry)
      view.handleHostMessage({ kind: 'settings.focusSection', section: 'appearance', scroll: 120 })
      const observer = observers.at(-1)!
      observer.fire() // 初次观察通知
      // 按住滚动条（mousedown target=main）后停顿 600ms 再拖动：期间无布局
      // 变化，滚动到达时布局安静——armed 不设过期窗口，照常接管
      main.dispatchEvent(new MouseEvent('mousedown'))
      vi.advanceTimersByTime(600)
      main.scrollTop = 40 // 用户拖动到 40
      main.dispatchEvent(new Event('scroll'))
      expect(observer.disconnected).toBe(true)
      expect(uiStateMessages(sent).at(-1)).toMatchObject({ section: 'appearance', scrollTop: 40 })
      // 其后内容起高也不补放：不覆盖用户滚动位置
      geometry.scrollHeight = 2000
      observer.fire()
      expect(main.scrollTop).toBe(40)
    } finally {
      vi.useRealTimers()
    }
  })

  it('部分起高（max 变大）后静默窗内的真实滚动照常接管（R6：起高不产生布局性 scroll，不设防）', () => {
    const { observers } = installResizeObserverStub()
    const { view, sent, parent } = makeTrackedFullView()
    const main = mainEl(parent)
    const geometry = { scrollHeight: 300, clientHeight: 250 }
    stubScrollableMain(main, geometry)
    view.handleHostMessage({ kind: 'settings.focusSection', section: 'appearance', scroll: 120 })
    const observer = observers.at(-1)!
    observer.fire() // 初次观察通知
    // 部分起高（max 50→80，仍不足恢复 120，pending 继续）：只有收缩
    // （max 变小）才可能引发 clamp scroll——起高方向不进入布局静默防区
    geometry.scrollHeight = 330
    observer.fire()
    // 其后用户真实滚轮滚到 30：必须接管
    main.dispatchEvent(new Event('wheel'))
    main.scrollTop = 30
    main.dispatchEvent(new Event('scroll'))
    expect(observer.disconnected).toBe(true) // 接管：pending 作废
    expect(uiStateMessages(sent).at(-1)).toMatchObject({ section: 'appearance', scrollTop: 30 }) // 上报用户位置
    // 其后内容继续起高也不补放：不覆盖用户位置
    geometry.scrollHeight = 2000
    observer.fire()
    expect(main.scrollTop).toBe(30)
  })

  it('收缩钳位完成后的用户真实滚动照常接管（R7）：clamp 防区只拦压降本身，不拦其后的滚动', () => {
    const { observers } = installResizeObserverStub()
    const { view, sent, parent } = makeTrackedFullView()
    const main = mainEl(parent)
    const geometry = { scrollHeight: 300, clientHeight: 250 }
    stubScrollableMain(main, geometry)
    view.handleHostMessage({ kind: 'settings.focusSection', section: 'appearance', scroll: 120 })
    const observer = observers.at(-1)!
    observer.fire() // 初次观察通知
    // 取消的滚轮武装 + 内容收缩钳位（50→20，压降到新下边界）：归因布局
    main.addEventListener('wheel', (e) => e.preventDefault(), { once: true, capture: true })
    main.dispatchEvent(new WheelEvent('wheel', { cancelable: true }))
    geometry.scrollHeight = 270
    observer.fire()
    main.scrollTop = 20
    main.dispatchEvent(new Event('scroll'))
    expect(observer.disconnected).toBe(false) // clamp 不接管：pending 保留
    expect(uiStateMessages(sent).at(-1)).toMatchObject({ section: 'appearance', scrollTop: 120 }) // 代报持续
    // clamp 完成后（模拟 100ms，同步表达）用户真实向上滚到 10：值已离开
    // 边界（≠ max），是新的滚动事实——照常接管
    main.dispatchEvent(new Event('wheel'))
    main.scrollTop = 10
    main.dispatchEvent(new Event('scroll'))
    expect(observer.disconnected).toBe(true) // 接管：pending 作废
    expect(uiStateMessages(sent).at(-1)).toMatchObject({ section: 'appearance', scrollTop: 10 }) // 上报用户位置
    // 其后内容起高也不补放：不覆盖用户位置
    geometry.scrollHeight = 2000
    observer.fire()
    expect(main.scrollTop).toBe(10)
  })

  it('用户滚到底部（上升到边界）不算 clamp：方向区分，armed 下照常接管', () => {
    const { observers } = installResizeObserverStub()
    const { view, sent, parent } = makeTrackedFullView()
    const main = mainEl(parent)
    const geometry = { scrollHeight: 300, clientHeight: 250 }
    stubScrollableMain(main, geometry)
    view.handleHostMessage({ kind: 'settings.focusSection', section: 'appearance', scroll: 120 })
    const observer = observers.at(-1)!
    observer.fire() // 初次观察通知
    // 部分起高（max 80）后用户向下滚到底：值到达边界但是上升（lastKnown 50
    // < 80），与收缩压降（上次值 > 当前边界值）方向相反——接管
    geometry.scrollHeight = 330
    observer.fire()
    main.dispatchEvent(new Event('wheel'))
    main.scrollTop = 80 // 滚到底 = max
    main.dispatchEvent(new Event('scroll'))
    expect(observer.disconnected).toBe(true)
    expect(uiStateMessages(sent).at(-1)).toMatchObject({ section: 'appearance', scrollTop: 80 })
    geometry.scrollHeight = 2000
    observer.fire()
    expect(main.scrollTop).toBe(80) // 不被补放覆盖
  })

  it('布局钳位（无用户输入的内容收缩）不作废 pending：代报持续防洗，再起高后照常补放（评审 VsidianPR598-001）', () => {
    const { observers } = installResizeObserverStub()
    const { view, sent, parent } = makeTrackedFullView()
    const main = mainEl(parent)
    const geometry = { scrollHeight: 300, clientHeight: 250 }
    stubScrollableMain(main, geometry)
    view.handleHostMessage({ kind: 'settings.focusSection', section: 'appearance', scroll: 120 })
    const observer = observers.at(-1)!
    expect(main.scrollTop).toBe(50) // 应用被钳（最大可滚 50）
    // 消费程序锚点（应用被钳引发的 scroll 事件，值=赋值读回值 50）
    main.dispatchEvent(new Event('scroll'))
    expect(observer.disconnected).toBe(false)
    // 加载过程收缩内容（max 塌缩到 20）：浏览器钳位下调并派发 scroll——
    // 全程无用户输入事件，不得当作用户接管
    geometry.scrollHeight = 270
    main.scrollTop = 20
    main.dispatchEvent(new Event('scroll'))
    expect(observer.disconnected).toBe(false) // 钳位不作废 pending
    expect(uiStateMessages(sent).at(-1)).toMatchObject({ section: 'appearance', scrollTop: 120 }) // 代报持续
    // 再起高：照常补放恢复值
    geometry.scrollHeight = 2000
    observer.fire()
    expect(main.scrollTop).toBe(120)
  })

  it('滚动接管信号面精度（R3）：控件键盘/子元素 mousedown/非滚动键不武装，滚动键武装后随滚动事实作废', () => {
    const { observers } = installResizeObserverStub()
    const { view, sent, parent } = makeTrackedFullView()
    const main = mainEl(parent)
    const geometry = { scrollHeight: 300, clientHeight: 250 }
    stubScrollableMain(main, geometry)
    view.handleHostMessage({ kind: 'settings.focusSection', section: 'appearance', scroll: 120 })
    const observer = observers.at(-1)!
    // 控件键盘（R3 点名：搜索框空格/Home、下拉框方向键）：冒泡到主区但
    // target 是表单控件，不武装——即便随后布局钳位滚动也不作废
    const input = document.createElement('input')
    main.append(input)
    input.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }))
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Home', bubbles: true }))
    const select = document.createElement('select')
    main.append(select)
    select.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
    main.scrollTop = 20 // 收缩钳位下调（全程无接管武装）
    main.dispatchEvent(new Event('scroll'))
    expect(observer.disconnected).toBe(false)
    expect(uiStateMessages(sent).at(-1)).toMatchObject({ section: 'appearance', scrollTop: 120 }) // 代报持续
    // 子元素 mousedown（点击设置项/侧栏条目）：target 非 main 自身，不武装
    parent.querySelector('.vsidian-settings-nav-item')!.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))
    main.scrollTop = 30
    main.dispatchEvent(new Event('scroll'))
    expect(observer.disconnected).toBe(false)
    // 非滚动键 keydown（如字母键）：不武装
    main.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }))
    main.scrollTop = 40
    main.dispatchEvent(new Event('scroll'))
    expect(observer.disconnected).toBe(false)
    // 滚动键 keydown（PageDown）：武装 + 滚动事实 → 作废
    main.dispatchEvent(new KeyboardEvent('keydown', { key: 'PageDown', bubbles: true }))
    main.scrollTop = 50
    main.dispatchEvent(new Event('scroll'))
    expect(observer.disconnected).toBe(true)
    expect(uiStateMessages(sent).at(-1)).toMatchObject({ section: 'appearance', scrollTop: 50 })
  })

  it('标记窗口：应用被钳引发的 scroll 事件（值=钳位实测）不算用户滚动，pending 存续照常补放', () => {
    const { observers } = installResizeObserverStub()
    const { view, sent, parent } = makeTrackedFullView()
    const main = mainEl(parent)
    const geometry = { scrollHeight: 300, clientHeight: 250 }
    stubScrollableMain(main, geometry)
    view.handleHostMessage({ kind: 'settings.focusSection', section: 'appearance', scroll: 120 })
    const observer = observers.at(-1)!
    // 真实浏览器中应用赋值被钳引发的 scroll 事件：scrollTop=50=赋值读回值
    main.dispatchEvent(new Event('scroll'))
    expect(observer.disconnected).toBe(false) // 未被误判为用户滚动
    expect(uiStateMessages(sent).at(-1)).toMatchObject({ section: 'appearance', scrollTop: 120 }) // 仍代报
    // 窗口消费后 pending 继续生效：起高补放照常
    geometry.scrollHeight = 2000
    observer.fire()
    expect(main.scrollTop).toBe(120)
  })

  it('条件③：切换分页清除 pending 并复位顶部——代报不跨上下文污染新分页，旧观察回调不再补放', () => {
    const { observers } = installResizeObserverStub()
    const { view, sent, parent } = makeTrackedFullView()
    const main = mainEl(parent)
    const geometry = { scrollHeight: 300, clientHeight: 250 }
    stubScrollableMain(main, geometry)
    view.handleHostMessage({ kind: 'settings.focusSection', section: 'appearance', scroll: 120 })
    const observer = observers.at(-1)!
    sent.length = 0
    clickNav(parent, zhCn['settings.generalSection'])
    expect(observer.disconnected).toBe(true)
    expect(main.scrollTop).toBe(0) // 「切分页主区滚动重置顶部」语义（#155）不破坏
    expect(uiStateMessages(sent).at(-1)).toMatchObject({ section: 'general', scrollTop: 0 })
    geometry.scrollHeight = 2000
    observer.fire()
    expect(main.scrollTop).toBe(0)
  })

  it('应用成功（同步内容已够高）不挂补放：无观察实例（平台自有分页幂等，无行为差异）', () => {
    const { observers } = installResizeObserverStub()
    const { view, sent, parent } = makeTrackedFullView()
    const main = mainEl(parent)
    stubScrollableMain(main, { scrollHeight: 2000, clientHeight: 250 }) // 最大可滚 1750 ≥ 120
    view.handleHostMessage({ kind: 'settings.focusSection', section: 'appearance', scroll: 120 })
    expect(main.scrollTop).toBe(120)
    expect(observers, '内容足够高时不得挂 ResizeObserver').toEqual([])
    expect(uiStateMessages(sent).at(-1)).toMatchObject({ section: 'appearance', scrollTop: 120 })
  })

  it('无 ResizeObserver 环境（特性检测回退）：挂 pending 不崩溃，代报持续防洗，用户滚动（wheel + 滚动事实）仍可作废', () => {
    const { view, sent, parent } = makeTrackedFullView()
    const main = mainEl(parent)
    stubScrollableMain(main, { scrollHeight: 300, clientHeight: 250 })
    expect(typeof ResizeObserver === 'function', '前提：jsdom 无 ResizeObserver').toBe(false)
    view.handleHostMessage({ kind: 'settings.focusSection', section: 'appearance', scroll: 120 })
    expect(main.scrollTop).toBe(50)
    expect(uiStateMessages(sent).at(-1)).toMatchObject({ section: 'appearance', scrollTop: 120 })
    // 条件②路径不依赖 RO：wheel 武装 + 滚动事实作废并上报真实位置
    main.dispatchEvent(new Event('wheel'))
    main.scrollTop = 30
    main.dispatchEvent(new Event('scroll'))
    expect(uiStateMessages(sent).at(-1)).toMatchObject({ section: 'appearance', scrollTop: 30 })
  })

  it('二次重开不污染：pending 期间宿主按代报值记忆，回放恢复值不退化（代报净效果闭环）', () => {
    const geometry = { scrollHeight: 300, clientHeight: 250 }
    const first = makeTrackedFullView()
    stubScrollableMain(mainEl(first.parent), geometry)
    first.view.handleHostMessage({ kind: 'settings.focusSection', section: 'appearance', scroll: 120 })
    const memorized = uiStateMessages(first.sent).at(-1)!.scrollTop
    expect(memorized).toBe(120)
    // 重开（新视图实例 = webview 重建）：宿主按记忆回放——恢复值不得是 0/50
    const second = makeTrackedFullView()
    stubScrollableMain(mainEl(second.parent), { ...geometry }) // 同样的异步未起高形态
    second.view.handleHostMessage({ kind: 'settings.focusSection', section: 'appearance', scroll: memorized })
    expect(uiStateMessages(second.sent).at(-1)!.scrollTop).toBe(120)
    expect(mainEl(second.parent).scrollTop).toBe(50) // 仍被钳，补放待命
  })

  it('同上下文重渲染（同分页重复点开）保留 pending：render 头卸载旧观察后重挂续放', () => {
    const { observers } = installResizeObserverStub()
    const { view, parent } = makeTrackedFullView()
    const main = mainEl(parent)
    const geometry = { scrollHeight: 300, clientHeight: 250 }
    stubScrollableMain(main, geometry)
    view.handleHostMessage({ kind: 'settings.focusSection', section: 'appearance', scroll: 120 })
    const firstObserver = observers.at(-1)!
    expect(firstObserver.disconnected).toBe(false)
    clickNav(parent, zhCn['appearance.title']) // 同分页再次点开：上下文未变
    expect(firstObserver.disconnected).toBe(true) // 旧观察显式卸载（render 头统一清理）
    const rearmed = observers.at(-1)!
    expect(rearmed).not.toBe(firstObserver)
    expect(rearmed.disconnected).toBe(false)
    geometry.scrollHeight = 2000
    rearmed.fire()
    expect(main.scrollTop).toBe(120)
  })
})

describe('外链路径分工与 Tab 两步跳出说明的双语设置页回归（#723）', () => {
  function itemDescByKey(parent: HTMLElement, settingKey: string): string {
    const control = parent.querySelector<HTMLElement>(`[data-setting-key="${settingKey}"]`)
    const item = control?.closest(`.${SETTINGS_PAGE_CLASS_NAMES.item}`)
    return item?.querySelector(`.${SETTINGS_PAGE_CLASS_NAMES.itemDescription}`)?.textContent ?? ''
  }

  it('中英文设置页均明确区分外链摘要（远端请求）与原网页（本机加载＋第三方），且说明 Tab 先到闭合前再跳出', () => {
    try {
      const { parent } = makeViewWithFilesPage(PRODUCTION_SETTING_DEFINITIONS)

      // 中文视图：文件与链接页（外链三项）+ 编辑器页（Tab 越界）
      clickNav(parent, zhCn['settings.filesLinksSection'])
      parent.querySelector<HTMLButtonElement>('[data-settings-detail="hover.advanced"]')!.click()
      const zhEnabled = itemDescByKey(parent, 'hover.externalEnabled')
      const zhShape = itemDescByKey(parent, 'hover.externalShape')
      const zhCover = itemDescByKey(parent, 'hover.externalCover')
      expect(zhEnabled).toBe(zhCn['setting.hoverExternalEnabled.description'])
      expect(zhEnabled).toContain('其他站点')
      expect(zhEnabled).toContain('远程主机')
      expect(zhShape).toBe(zhCn['setting.hoverExternalShape.description'])
      expect(zhShape).toContain('远程主机')
      expect(zhShape).toContain('本机')
      expect(zhShape).toContain('第三方服务')
      expect(zhCover).toBe(zhCn['setting.hoverExternalCover.description'])
      expect(zhCover).toContain('其他站点')

      clickNav(parent, zhCn['settings.editorCategory'])
      const zhTab = itemDescByKey(parent, 'editor.symbolTabEscape')
      expect(zhTab).toBe(zhCn['setting.symbolTabEscape.description'])
      expect(zhTab).toContain('闭合符号前')
      expect(zhTab).toContain('再按一次跳出')

      // 切换英文视图并检查相同设置项实际展示
      installLocale('en', en)
      clickNav(parent, en['settings.filesLinksSection'])
      parent.querySelector<HTMLButtonElement>('[data-settings-detail="hover.advanced"]')!.click()
      const enEnabled = itemDescByKey(parent, 'hover.externalEnabled')
      const enShape = itemDescByKey(parent, 'hover.externalShape')
      const enCover = itemDescByKey(parent, 'hover.externalCover')
      expect(enEnabled).toBe(en['setting.hoverExternalEnabled.description'])
      expect(enEnabled).toContain('another site')
      expect(enEnabled).toContain('remote machine')
      expect(enShape).toBe(en['setting.hoverExternalShape.description'])
      expect(enShape).toContain('remote machine')
      expect(enShape).toContain('locally')
      expect(enShape).toContain('third-party')
      expect(enCover).toBe(en['setting.hoverExternalCover.description'])
      expect(enCover).toContain('another site')

      clickNav(parent, en['settings.editorCategory'])
      const enTab = itemDescByKey(parent, 'editor.symbolTabEscape')
      expect(enTab).toBe(en['setting.symbolTabEscape.description'])
      expect(enTab).toContain('before the closing symbol')
      expect(enTab).toContain('again jumps outside')
    } finally {
      installLocale('zh-cn', zhCn)
    }
  })
})
