// 内置编辑器主题与外观按作用类型分页契约：
// 1. 共享纯逻辑与设置注册：appearance.editorTheme 独立键（不碰 appearance.theme），
//    保留默认、折光与十套排版主题，默认 default；
// 2. 设置页「编辑器主题」单选与「外观」两级选项卡的路由与恢复；
// 3. Mermaid 内置折光色板（亮暖纸 / 暗金）WCAG AA 对比度与热切换；
// 4. 控制器运行时属性切换、样式快照捕获、PDF 导出页透传与 editorThemes.css 零特异性契约。
// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest'
import { installLocale } from '../../src/shared/i18n'
import { zhCn } from '../../src/shared/locales/zh-cn'
import { en } from '../../src/shared/locales/en'
import {
  EDITOR_THEME_ATTR,
  EDITOR_THEME_DEFAULT,
  EDITOR_THEME_IDS,
  BUILTIN_EDITOR_THEMES,
  type EditorThemeId,
  editorThemeHtmlAttr,
  normalizeEditorTheme,
} from '../../src/shared/editorThemes'
import {
  APPEARANCE_EDITOR_THEME_DEFAULT,
  APPEARANCE_EDITOR_THEME_KEY,
  APPEARANCE_THEME_KEY,
  PRODUCTION_SETTING_DEFINITIONS,
  applySettingsPatch,
  isSettingDefinition,
  sanitizeStoredSettings,
  settingsDefaults,
} from '../../src/shared/settings'
import { EditorThemeSelectionSection } from '../../src/webview/editorThemeSettings'
import { applyEditorThemeToDocument, readEditorThemeFromDocument } from '../../src/webview/editorThemeDom'
import { AppearanceSection, routeAppearanceTab } from '../../src/webview/appearanceSettings'
import { CssSnippetSettingsSection } from '../../src/webview/cssSnippetSettings'
import { StyleReferenceSection } from '../../src/webview/styleReferenceSettings'
import { AddonThemesStore, ThemeSelectionSection } from '../../src/webview/themeSettings'
import {
  STYLE_GUIDE_CATEGORIES,
  STYLE_GUIDE_EN_OVERRIDES,
  STYLE_GUIDE_ENTRIES,
  STYLE_GUIDE_VARIABLE_ALIASES,
  STYLE_GUIDE_VERSION,
} from '../../src/webview/styleGuideData'
import {
  buildRefractionMermaidThemeVariables,
} from '../../src/webview/mermaidTheme'
import { isWebviewToHost } from '../../src/shared/protocol'
import {
  __resetMermaidRenderStateForTest,
  __setMermaidApiForTest,
  mermaidEditorTheme,
  renderMermaidInto,
  setMermaidDarkTheme,
  setMermaidEditorTheme,
} from '../../src/webview/mermaidRender'
import { buildPdfExportPageHtml } from '../../src/host/pdfExport/pdfExportPage'
import { PDF_EXPORT_OPTIONS_DEFAULTS } from '../../src/shared/pdfExportOptions'
import { WebviewSyncController, type VsCodeBridge } from '../../src/webview/syncController'
import type { StyleReferenceDataPayload } from '../../src/shared/protocol'
import { MERMAID_CLASS_NAMES, MERMAID_CODE_ATTR } from '../../src/shared/mermaid'

const TYPOGRAPHIC_THEMES = [
  'ricepaper', 'gazette', 'blueprint', 'herbarium', 'signal',
  'sonata', 'carbon', 'sorbet', 'transit', 'letterpress',
]
const EXPECTED_THEMES = ['default', 'refraction', ...TYPOGRAPHIC_THEMES]

const FIXTURE_STYLE_DATA: StyleReferenceDataPayload = {
  version: STYLE_GUIDE_VERSION,
  variableAliases: STYLE_GUIDE_VARIABLE_ALIASES,
  categories: STYLE_GUIDE_CATEGORIES,
  entries: STYLE_GUIDE_ENTRIES,
  enOverrides: STYLE_GUIDE_EN_OVERRIDES,
  hasEnOverrides: true,
}

function luminance(hex: string): number {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) throw new Error(`非 6 位十六进制色值: ${hex}`)
  const n = parseInt(m[1]!, 16)
  const chan = [(n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff].map((v) => {
    const s = v / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * chan[0]! + 0.7152 * chan[1]! + 0.0722 * chan[2]!
}

function contrast(a: string, b: string): number {
  const la = luminance(a)
  const lb = luminance(b)
  const [hi, lo] = la >= lb ? [la, lb] : [lb, la]
  return (hi + 0.05) / (lo + 0.05)
}

beforeEach(() => {
  installLocale('zh-cn', zhCn)
  document.documentElement.removeAttribute(EDITOR_THEME_ATTR)
  document.body.removeAttribute(EDITOR_THEME_ATTR)
  document.body.className = ''
  __resetMermaidRenderStateForTest()
})

afterEach(() => {
  document.documentElement.removeAttribute(EDITOR_THEME_ATTR)
  document.body.removeAttribute(EDITOR_THEME_ATTR)
  document.body.className = ''
  __resetMermaidRenderStateForTest()
})

describe('editorThemes 共享定义与设置注册', () => {
  it('内置和组件通过同一个注册面生成可用灯牌及预览，拒绝外部伪装内置身份', async () => {
    const { builtinEditorThemes, EditorThemeRegistry } = await import('../../src/shared/editorThemes')
    const registry = new EditorThemeRegistry()
    const builtin = builtinEditorThemes(key => zhCn[key])
    expect(builtin.map(entry => entry.themeRef)).toEqual(EXPECTED_THEMES)
    const facet = registry.forOwner('pub.pack')
    const result = facet.register(builtin)
    expect(result.ok).toBe(true)
    expect(registry.entries()).toEqual(builtin.map(theme => ({
      ...theme, themeRef: 'pub.pack/' + theme.themeId, addonId: 'pub.pack',
    })))
    result.dispose()
    expect(registry.entries()).toHaveLength(0)
  })
  it('导出稳定的主题 ID 列表、DOM 属性名与规范化函数', () => {
    expect(EDITOR_THEME_IDS).toEqual(EXPECTED_THEMES)
    expect(EDITOR_THEME_DEFAULT).toBe('default')
    expect(EDITOR_THEME_ATTR).toBe('data-vsidian-editor-theme')
    expect(BUILTIN_EDITOR_THEMES.map((item) => item.id)).toEqual(EXPECTED_THEMES)
    expect(normalizeEditorTheme('refraction')).toBe('refraction')
    expect(normalizeEditorTheme('default')).toBe('default')
    expect(normalizeEditorTheme('unknown')).toBe('default')
    expect(normalizeEditorTheme(123)).toBe('default')
  })

  it('生产设置注册表包含独立键 appearance.editorTheme，不干扰 appearance.theme', () => {
    expect(APPEARANCE_EDITOR_THEME_KEY).toBe('appearance.editorTheme')
    expect(APPEARANCE_EDITOR_THEME_DEFAULT).toBe('default')
    const def = PRODUCTION_SETTING_DEFINITIONS.find((d) => d.key === APPEARANCE_EDITOR_THEME_KEY)
    expect(def).toBeDefined()
    expect(isSettingDefinition(def)).toBe(true)
    expect(def?.type).toBe('string')
    expect(def).toMatchObject({ maxLength: 256 })
    expect(BUILTIN_EDITOR_THEMES.map(item => item.titleKey)).toEqual(EXPECTED_THEMES.map(id => `setting.editorTheme.${id}`))
    for (const invalid of ['x', 'pub.pack/', 'pub.pack/../x', 'pub.pack/"onload=', 'a'.repeat(257)]) {
      expect(applySettingsPatch(PRODUCTION_SETTING_DEFINITIONS, settingsDefaults(PRODUCTION_SETTING_DEFINITIONS),
        { [APPEARANCE_EDITOR_THEME_KEY]: invalid }).ok).toBe(false)
    }
    const defaults = settingsDefaults(PRODUCTION_SETTING_DEFINITIONS)
    expect(defaults[APPEARANCE_EDITOR_THEME_KEY]).toBe('default')
    expect(defaults[APPEARANCE_THEME_KEY]).toBe('default')
    for (const id of [...TYPOGRAPHIC_THEMES, 'pub.pack/dawn']) {
      const patch = { [APPEARANCE_EDITOR_THEME_KEY]: id }
      expect(applySettingsPatch(PRODUCTION_SETTING_DEFINITIONS, defaults, patch))
        .toMatchObject({ ok: true, merged: { ...patch, [APPEARANCE_THEME_KEY]: 'default' } })
      expect(sanitizeStoredSettings(PRODUCTION_SETTING_DEFINITIONS, patch)).toMatchObject(patch)
      if (!id.includes('/')) expect(editorThemeHtmlAttr(id)).toBe(` ${EDITOR_THEME_ATTR}="${id}"`)
    }
    expect(applySettingsPatch(PRODUCTION_SETTING_DEFINITIONS, defaults, { [APPEARANCE_EDITOR_THEME_KEY]: 'refraction' }))
      .toMatchObject({ ok: true, merged: { [APPEARANCE_EDITOR_THEME_KEY]: 'refraction', [APPEARANCE_THEME_KEY]: 'default' } })
    expect(applySettingsPatch(PRODUCTION_SETTING_DEFINITIONS, defaults, { [APPEARANCE_EDITOR_THEME_KEY]: 'bogus' }).ok).toBe(false)
    expect(sanitizeStoredSettings(PRODUCTION_SETTING_DEFINITIONS, { [APPEARANCE_EDITOR_THEME_KEY]: 'bogus' })[APPEARANCE_EDITOR_THEME_KEY])
      .toBe('default')
  })
})

describe('EditorThemeSelectionSection 与外观两级选项卡', () => {
  it('EditorThemeSelectionSection 渲染全部单选和排版字样，切换写入 appearance.editorTheme，换包重渲染', () => {
    const sent: unknown[] = []
    const section = new EditorThemeSelectionSection({ postMessage: (m) => sent.push(m) })
    const parent = document.createElement('div')
    document.body.append(parent)
    const dispose = section.mount(parent)
    const radios = [...parent.querySelectorAll<HTMLInputElement>('input[type=radio]')]
    expect(radios.map((r) => r.value)).toEqual(EXPECTED_THEMES)
    expect([...parent.querySelectorAll<HTMLElement>('[data-theme-sample]')].map(el => el.dataset['themeSample']))
      .toEqual(EXPECTED_THEMES)
    for (const radio of radios) {
      const tile = radio.closest('label')!
      expect(tile.querySelector('[data-theme-sample]')!.nextElementSibling?.textContent)
        .toContain(tile.querySelector('.vsidian-editor-theme-option-name')!.textContent)
    }
    expect(radios[0]!.checked).toBe(true)
    expect(parent.querySelector('[role=radiogroup]')).not.toBeNull()

    radios[1]!.checked = true
    radios[1]!.dispatchEvent(new Event('change'))
    expect(sent).toEqual([{ kind: 'settings.set', values: { [APPEARANCE_EDITOR_THEME_KEY]: 'refraction' } }])

    section.handleHostMessage({ kind: 'settings.changed', values: { [APPEARANCE_EDITOR_THEME_KEY]: 'refraction' } })
    expect(parent.querySelector<HTMLInputElement>('input[value=refraction]')!.checked).toBe(true)

    const entry = {
      kind: 'editor', addonId: 'pub.pack', themeId: 'dawn', themeRef: 'pub.pack/dawn', label: 'Dawn',
      style: { preset: 'herbarium', light: { paper: '#ffffff' } },
      badge: { heading: 'Aa', text: 'Sketch' }, preview: '# Dawn',
    }
    const snapshot = { kind: 'addons.editorThemes', themes: [entry] }
    section.handleHostMessage(snapshot)
    expect(parent.querySelector('[data-theme-sample="pub.pack/dawn"]')?.textContent).toContain('Sketch')
    parent.querySelector<HTMLInputElement>('input[value="pub.pack/dawn"]')!.click()
    expect(sent.at(-1)).toEqual({ kind: 'settings.set', values: { [APPEARANCE_EDITOR_THEME_KEY]: 'pub.pack/dawn' } })
    section.handleHostMessage({ kind: 'addons.editorThemes', themes: [] })
    expect(document.body.hasAttribute(EDITOR_THEME_ATTR)).toBe(false)
    expect(parent.querySelector('input[value="pub.pack/dawn"]:disabled')).not.toBeNull()
    section.handleHostMessage(snapshot)
    expect(parent.querySelector<HTMLInputElement>('input[value="pub.pack/dawn"]')!.checked).toBe(true)
    expect(document.body.getAttribute(EDITOR_THEME_ATTR)).toBe('herbarium')
    expect(sent).toHaveLength(2)

    installLocale('en', en)
    expect(parent.textContent).toContain(en['setting.editorTheme.refraction'])
    dispose()
    parent.remove()
  })

  it('外观页默认进入主题 → 编辑器，五个次级选项卡保留原定位标识', () => {
    const bridge = { postMessage: () => {} }
    const editorThemes = new EditorThemeSelectionSection(bridge)
    const snippets = new CssSnippetSettingsSection(bridge)
    const styleRef = new StyleReferenceSection(bridge, FIXTURE_STYLE_DATA)
    const diagramThemes = new ThemeSelectionSection(new AddonThemesStore(), bridge)
    const appearance = new AppearanceSection(editorThemes, diagramThemes, snippets, styleRef)
    const parent = document.createElement('div')
    const dispose = appearance.mount(parent)

    expect(parent.querySelector('[data-primary="themes"]')?.getAttribute('aria-selected')).toBe('true')
    const tabs = [...parent.querySelectorAll<HTMLButtonElement>('.vsidian-style-ref-tab')]
    expect(tabs.map((b) => b.dataset['tab'])).toEqual([
      'editorTheme', 'presets', 'cssSnippets', 'overview', 'detail',
    ])
    expect(tabs[0]!.getAttribute('aria-selected')).toBe('true')
    expect(parent.querySelector('.vsidian-appearance-editor-theme')!.hasAttribute('hidden')).toBe(false)
    expect(parent.querySelector('.vsidian-appearance-presets')!.hasAttribute('hidden')).toBe(true)

    expect(routeAppearanceTab(undefined)).toBe('editorTheme')
    expect(routeAppearanceTab('appearance.editorTheme')).toBe('editorTheme')
    expect(routeAppearanceTab('appearance.theme')).toBe('presets')
    expect(routeAppearanceTab('directory')).toBe('cssSnippets')
    expect(routeAppearanceTab('overview')).toBe('overview')
    expect(routeAppearanceTab('outline-search-hit')).toBe('detail')

    expect(appearance.entries.some((e) => e.id === 'appearance.editorTheme')).toBe(true)
    expect(appearance.entries.some((e) => e.id === 'appearance.theme')).toBe(true)
    dispose()
  })
})

describe('折光 Mermaid 主题配色与渲染联动', () => {
  it('折光暖纸（亮）与折光暗金（暗）色板均满足 WCAG AA 可读对比度', () => {
    const light = buildRefractionMermaidThemeVariables(false)
    const dark = buildRefractionMermaidThemeVariables(true)
    expect(contrast(light.primaryTextColor!, light.primaryColor!)).toBeGreaterThanOrEqual(4.5)
    expect(contrast(light.textColor!, light.background!)).toBeGreaterThanOrEqual(4.5)
    expect(contrast(dark.primaryTextColor!, dark.primaryColor!)).toBeGreaterThanOrEqual(4.5)
    expect(contrast(dark.textColor!, dark.background!)).toBeGreaterThanOrEqual(4.5)
    expect(light.background).toBe('#fdfbf7')
    expect(dark.background).toBe('#1e1c1a')
  })

  it('setMermaidEditorTheme 切换为 refraction 时以 base 主题初始化并重绘内置容器，跳过附加组件容器', async () => {
    const initCalls: Array<Record<string, unknown>> = []
    let renderCount = 0
    __setMermaidApiForTest({
      initialize: (cfg) => { initCalls.push(cfg) },
      render: async () => { renderCount += 1; return { svg: `<svg><g id="n${renderCount}"/></svg>` } },
    })

    const builtinEl = document.createElement('div')
    builtinEl.className = MERMAID_CLASS_NAMES.diagram
    builtinEl.setAttribute(MERMAID_CODE_ATTR, 'graph LR; A-->B')
    const addonEl = document.createElement('div')
    addonEl.className = MERMAID_CLASS_NAMES.diagram
    addonEl.setAttribute(MERMAID_CODE_ATTR, 'graph LR; C-->D')
    addonEl.setAttribute('data-vsidian-graphic-provider', 'ONEGAYI.vsidian-codex-bridge/codex-mermaid')
    document.body.append(builtinEl, addonEl)

    renderMermaidInto(builtinEl, 'graph LR; A-->B')
    await new Promise((r) => setTimeout(r, 0))
    expect(initCalls.at(-1)?.['theme']).toBe('default')

    setMermaidEditorTheme('refraction')
    await new Promise((r) => setTimeout(r, 0))
    expect(mermaidEditorTheme()).toBe('refraction')
    expect(initCalls.at(-1)?.['theme']).toBe('base')
    expect((initCalls.at(-1)?.['themeVariables'] as Record<string, string>)?.['primaryBorderColor']).toBe('#c8763a')
    expect(addonEl.innerHTML).toBe('')

    setMermaidDarkTheme(true)
    await new Promise((r) => setTimeout(r, 0))
    expect(initCalls.at(-1)?.['theme']).toBe('base')
    expect((initCalls.at(-1)?.['themeVariables'] as Record<string, string>)?.['primaryBorderColor']).toBe('#d5a673')

    builtinEl.remove()
    addonEl.remove()
  })
})

describe('控制器热应用、PDF 导出透传与 editorThemes.css 契约', () => {
  it('WebviewSyncController 收到 settings.snapshot/changed 时热切换文档根与 body 属性', () => {
    const bridge: VsCodeBridge = { postMessage: vi.fn(), getState: () => undefined, setState: () => undefined }
    const controller = new WebviewSyncController(bridge)
    const mountRoot = document.createElement('div')
    controller.mount(mountRoot)
    try {
      controller.handleHostMessage({ kind: 'settings.snapshot', values: { [APPEARANCE_EDITOR_THEME_KEY]: 'refraction' } })
      expect(document.documentElement.getAttribute(EDITOR_THEME_ATTR)).toBe('refraction')
      expect(document.body.getAttribute(EDITOR_THEME_ATTR)).toBe('refraction')
      expect(mermaidEditorTheme()).toBe('refraction')

      controller.handleHostMessage({ kind: 'settings.changed', values: { [APPEARANCE_EDITOR_THEME_KEY]: 'default' } })
      expect(document.documentElement.hasAttribute(EDITOR_THEME_ATTR)).toBe(false)
      expect(document.body.hasAttribute(EDITOR_THEME_ATTR)).toBe(false)
      expect(mermaidEditorTheme()).toBe('default')
    } finally {
      controller.dispose()
    }
  })

  it('经消息桥 pdfExport.styleSnapshot.request → report 透传 editorTheme，且强制暗色剔除暖纸标题色', () => {
    const sent: unknown[] = []
    const bridge: VsCodeBridge = { postMessage: (msg) => sent.push(msg), getState: () => undefined, setState: () => undefined }
    const controller = new WebviewSyncController(bridge)
    const mountRoot = document.createElement('div')
    controller.mount(mountRoot)
    try {
      document.body.classList.add('vscode-light')
      controller.handleHostMessage({ kind: 'settings.snapshot', values: { [APPEARANCE_EDITOR_THEME_KEY]: 'refraction' } })
      controller.handleHostMessage({ kind: 'pdfExport.styleSnapshot.request', requestId: 42 })
      const report = sent.find((m) => (m as { kind?: string }).kind === 'pdfExport.styleSnapshot.report') as {
        kind: 'pdfExport.styleSnapshot.report'
        requestId: number
        dark: boolean
        editorTheme?: EditorThemeId
        vars: Record<string, string>
        fontFamily?: string
        fontSize?: string
        lineHeight?: string
      } | undefined
      expect(report).toBeDefined()
      expect(isWebviewToHost(report)).toBe(true)
      expect(report?.editorTheme).toBe('refraction')
      expect(report?.dark).toBe(false)

      const snapshot = {
        dark: report!.dark,
        editorTheme: report!.editorTheme,
        vars: { ...report!.vars, '--h1-color': '#3a2416', '--vscode-editor-background': '#fdfbf7' },
        reading: { fontFamily: report!.fontFamily, fontSize: report!.fontSize, lineHeight: report!.lineHeight },
      }
      const followHtml = buildPdfExportPageHtml({
        payload: {
          docs: [{ fsPath: '/a.md', docName: 'a.md', text: '# Hi', version: 1 }],
          embeds: [], mediaEmbeds: [], embedFailures: [],
          style: snapshot,
          snippets: [],
          breaks: false,
          mermaidUri: '/m.js',
          resBase: '/res',
          locale: 'zh-cn',
        },
        options: { ...PDF_EXPORT_OPTIONS_DEFAULTS, theme: 'follow' },
        scriptSrc: '/s.js',
        styleHref: '/p.css',
        baseStyleHref: '/main.css',
      })
      expect(followHtml).toContain(`${EDITOR_THEME_ATTR}="refraction"`)
      expect(followHtml).toContain('--h1-color: #3a2416')

      // 强制暗色导出：须剥离浅色暖纸的 --h1-color 与 --vscode-*，避免暗底残留深棕 H1（对比度崩溃）
      const forcedDarkHtml = buildPdfExportPageHtml({
        payload: {
          docs: [{ fsPath: '/a.md', docName: 'a.md', text: '# Hi', version: 1 }],
          embeds: [], mediaEmbeds: [], embedFailures: [],
          style: snapshot,
          snippets: [],
          breaks: false,
          mermaidUri: '/m.js',
          resBase: '/res',
          locale: 'zh-cn',
        },
        options: { ...PDF_EXPORT_OPTIONS_DEFAULTS, theme: 'dark' },
        scriptSrc: '/s.js',
        styleHref: '/p.css',
        baseStyleHref: '/main.css',
      })
      expect(forcedDarkHtml).toContain(`class="vscode-dark" ${EDITOR_THEME_ATTR}="refraction"`)
      const forcedHead = forcedDarkHtml.split('</head>')[0] ?? ''
      expect(forcedHead).not.toContain('--h1-color')
      expect(forcedHead).not.toContain('#3a2416')
      expect(forcedHead).not.toContain('#fdfbf7')
    } finally {
      controller.dispose()
      document.body.classList.remove('vscode-light')
    }
  })

  it('editorThemes.css 守住公开变量语义（--code-background / --callout-border-width）、零附加几何改形与组件容器隔离', () => {
    const css = readFileSync(path.resolve(process.cwd(), 'src/webview/editorThemes.css'), 'utf8')
    expect(css).toContain("data-vsidian-editor-theme='refraction'")
    expect(css).toContain('#fdfbf7')
    expect(css).toContain('#ec682e')
    expect(css).toContain('#1e1c1a')
    expect(css).toContain('#f5c478')
    expect(css).toContain('--vscode-inputValidation-infoBackground')
    expect(css).toContain('--vscode-dropdown-background')
    expect(css).toContain('--callout-border-width: 1px 1px 1px 3px;')
    expect(css).not.toContain('box-shadow: inset 3px')
    expect(css).not.toContain('.vsidian-wikilink-suggest')
    expect(css).not.toContain('.vsidian-minimap-slider')
    expect(css).toContain(':not([data-vsidian-graphic-provider] *)')
    // 遵守 Callout Live wrapper 垂直 margin 禁令（T05）
    const wrapBlocks = css.match(/[^{}]*\.vsidian-callout-wrap[^{}]*\{[^}]*\}/g) ?? []
    for (const block of wrapBlocks) {
      expect(block).not.toMatch(/(?:^|[;\s])margin(?:-(?:top|bottom))?\s*:/)
    }
    // 校验明暗两态主/次按钮普通与悬停态均满足 WCAG 2.2 AA ≥ 4.5:1（vsidianPR812-001）
    const blocks = [
      { name: '暖纸（浅色）', match: css.match(/:where\(body\[data-vsidian-editor-theme='refraction'\]\)\s*\{([^}]*)\}/)?.[1] },
      { name: '暗金（深色）', match: css.match(/:where\(body\[data-vsidian-editor-theme='refraction'\]:is\([^\n]+\)\)\s*\{([^}]*)\}/)?.[1] },
    ]
    for (const { name, match } of blocks) {
      expect(match, `${name} body 变量块应存在`).toBeTruthy()
      const pick = (varName: string) => {
        const hit = match!.match(new RegExp(`${varName}:\\s*(#[0-9a-fA-F]{6})\\b`))?.[1]
        expect(hit, `${name} 应定义 ${varName}`).toBeTruthy()
        return hit!
      }
      const fg = pick('--vscode-button-foreground')
      const bg = pick('--vscode-button-background')
      const hoverBg = pick('--vscode-button-hoverBackground')
      const secFg = pick('--vscode-button-secondaryForeground')
      const secBg = pick('--vscode-button-secondaryBackground')
      const secHoverBg = pick('--vscode-button-secondaryHoverBackground')
      expect(contrast(fg, bg), `${name} 主按钮普通态`).toBeGreaterThanOrEqual(4.5)
      expect(contrast(fg, hoverBg), `${name} 主按钮悬停态`).toBeGreaterThanOrEqual(4.5)
      expect(contrast(secFg, secBg), `${name} 次按钮普通态`).toBeGreaterThanOrEqual(4.5)
      expect(contrast(secFg, secHoverBg), `${name} 次按钮悬停态`).toBeGreaterThanOrEqual(4.5)
    }
  })

  it('EditorThemeSelectionSection 支持按中英文主题名搜索并在定位后聚焦组容器', () => {
    installLocale('zh-cn', zhCn)
    const section = new EditorThemeSelectionSection({ postMessage: vi.fn() })
    expect(section.entries[0]?.description).toContain('折光')
    for (const spec of BUILTIN_EDITOR_THEMES.slice(2)) {
      expect(section.entries[0]?.description).toContain(zhCn[spec.titleKey])
    }
    installLocale('en', en)
    expect(section.entries[0]?.description).toContain('Refraction')
    for (const spec of BUILTIN_EDITOR_THEMES.slice(2)) {
      expect(section.entries[0]?.description).toContain(en[spec.titleKey])
    }

    installLocale('zh-cn', zhCn)
    const host = document.createElement('div')
    document.body.append(host)
    try {
      const dispose = section.mount(host, APPEARANCE_EDITOR_THEME_KEY)
      const group = host.querySelector<HTMLElement>('.vsidian-editor-theme-group')
      expect(group?.classList.contains('vsidian-theme-group-located')).toBe(true)
      expect(document.activeElement).toBe(group)
      dispose()
    } finally {
      host.remove()
    }
  })

  it('单源辅助：editorThemeHtmlAttr 与 applyEditorThemeToDocument / EditorThemeSelectionSection 同步设置页根属性', () => {
    expect(editorThemeHtmlAttr('default')).toBe('')
    expect(editorThemeHtmlAttr('unknown')).toBe('')
    expect(editorThemeHtmlAttr('refraction')).toBe(` ${EDITOR_THEME_ATTR}="refraction"`)

    expect(applyEditorThemeToDocument('refraction')).toBe('refraction')
    expect(readEditorThemeFromDocument()).toBe('refraction')
    expect(document.documentElement.getAttribute(EDITOR_THEME_ATTR)).toBe('refraction')
    expect(document.body.getAttribute(EDITOR_THEME_ATTR)).toBe('refraction')

    expect(applyEditorThemeToDocument('default')).toBe('default')
    expect(readEditorThemeFromDocument()).toBe('default')
    expect(document.documentElement.hasAttribute(EDITOR_THEME_ATTR)).toBe(false)
    expect(document.body.hasAttribute(EDITOR_THEME_ATTR)).toBe(false)

    // 设置页 EditorThemeSelectionSection 消费 settings.snapshot / settings.changed 时应同步热切换文档主题属性
    const section = new EditorThemeSelectionSection({ postMessage: vi.fn() })
    section.handleHostMessage({ kind: 'settings.snapshot', values: { [APPEARANCE_EDITOR_THEME_KEY]: 'refraction' } })
    expect(document.documentElement.getAttribute(EDITOR_THEME_ATTR)).toBe('refraction')
    expect(document.body.getAttribute(EDITOR_THEME_ATTR)).toBe('refraction')

    // 无关设置更新不误清除当前主题
    section.handleHostMessage({ kind: 'settings.changed', values: { 'editor.lineNumbers': true } })
    expect(document.body.getAttribute(EDITOR_THEME_ATTR)).toBe('refraction')

    // 切回 default 立即移除属性恢复宿主主题
    section.handleHostMessage({ kind: 'settings.changed', values: { [APPEARANCE_EDITOR_THEME_KEY]: 'default' } })
    expect(document.documentElement.hasAttribute(EDITOR_THEME_ATTR)).toBe(false)
    expect(document.body.hasAttribute(EDITOR_THEME_ATTR)).toBe(false)
  })
})
