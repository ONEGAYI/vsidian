// @vitest-environment jsdom
// 中文分词并入编辑器页二级组（#264）：分词分页退役后的组形态契约——
// 侧栏五项无分词入口、编辑器页尾组「中文分词」（委托装配，内容与改版前
// 分词分页一致）、全局搜索分词条目归编辑器分组并定位组内块、宿主按旧
// section id 的 focusSection 兼容路由、引擎/下载源切换与资源状态回显。
// 装配口径与生产 settingsMain.ts 同源（sections 三分页 + editorGroups 一组）。
import { describe, it, expect } from 'vitest'
import { SettingsPageView } from '../../src/webview/settingsPageView'
import { PRODUCTION_SETTING_DEFINITIONS, type SettingsPayload } from '../../src/shared/settings'
import { installLocale } from '../../src/shared/i18n'
import { zhCn } from '../../src/shared/locales/zh-cn'
import { isHostToWebview, isWebviewToHost, type HostToWebview } from '../../src/shared/protocol'
import { KeybindingSettingsSection } from '../../src/webview/keybindingSettings'
import { CssSnippetSettingsSection } from '../../src/webview/cssSnippetSettings'
import { StyleReferenceSection } from '../../src/webview/styleReferenceSettings'
import { AppearanceSection } from '../../src/webview/appearanceSettings'
import { EditorThemeSelectionSection } from '../../src/webview/editorThemeSettings'
import { AddonThemesStore, ThemeSelectionSection } from '../../src/webview/themeSettings'
import { IndexMaintenanceSection } from '../../src/webview/indexMaintenanceSettings'
import {
  WordSegmentSection,
  WORD_SEGMENT_SECTION_ENGINE_ENTRY,
  WORD_SEGMENT_SECTION_RESOURCE_ENTRY,
} from '../../src/webview/wordSegmentSettings'

installLocale('zh-cn', zhCn)

/** 生产装配口径（settingsMain.ts 同构）：分词不再进侧栏 sections，改挂编辑器组委托；
 *  dispatch 模拟 settingsMain 的 message listener——view 与分词组各自消费同一条宿主消息 */
function makeProductionView(): {
  view: SettingsPageView
  wordSegment: WordSegmentSection
  dispatch(message: unknown): void
  sent: unknown[]
  parent: HTMLElement
} {
  const sent: unknown[] = []
  const bridge = { postMessage: (m: unknown) => sent.push(m) }
  const appearance = new AppearanceSection(
    new EditorThemeSelectionSection(bridge),
    new ThemeSelectionSection(new AddonThemesStore(), { postMessage: () => {} }),
    new CssSnippetSettingsSection(bridge),
    new StyleReferenceSection(bridge),
  )
  const wordSegment = new WordSegmentSection(bridge)
  const view = new SettingsPageView(bridge, PRODUCTION_SETTING_DEFINITIONS,
    [new KeybindingSettingsSection(bridge), appearance, new IndexMaintenanceSection(bridge)],
    [wordSegment])
  const parent = document.createElement('div')
  view.mount(parent)
  return {
    view, wordSegment, sent, parent,
    dispatch: (message: unknown) => {
      view.handleHostMessage(message)
      wordSegment.handleHostMessage(message)
    },
  }
}

const navTitles = (parent: HTMLElement): string[] =>
  [...parent.querySelectorAll<HTMLButtonElement>('.vsidian-settings-nav-item')]
    .map((b) => b.textContent ?? '')

const groupTitles = (parent: HTMLElement): string[] =>
  [...parent.querySelectorAll('.vsidian-settings-group-title')].map((el) => el.textContent ?? '')

/** 点击侧栏导航项（按显示文本定位，生产注册表口径） */
function clickNav(parent: HTMLElement, title: string): void {
  const nav = [...parent.querySelectorAll<HTMLButtonElement>('.vsidian-settings-nav-item')]
    .find((b) => b.textContent === title)!
  nav.click()
}

/** 当前页正文里的分词组容器（编辑器页尾组） */
function wordSegmentGroup(parent: HTMLElement): HTMLElement {
  const group = [...parent.querySelectorAll('.vsidian-settings-group')]
    .find((g) => g.querySelector('.vsidian-settings-group-title')?.textContent ===
      zhCn['wordSegment.title'])
  expect(group, '编辑器页应渲染「中文分词」二级组').toBeTruthy()
  return group as HTMLElement
}

const radiosOf = (parent: HTMLElement, key: string): HTMLInputElement[] =>
  [...parent.querySelectorAll<HTMLInputElement>(`input[name="wordseg-${key}"]`)]

/** 模拟宿主下发 wordSegment.state（经协议校验的正式形态） */
function pushState(
  section: WordSegmentSection,
  state: Partial<Extract<HostToWebview, { kind: 'wordSegment.state' }>> = {},
): void {
  const message: Extract<HostToWebview, { kind: 'wordSegment.state' }> = {
    kind: 'wordSegment.state',
    installed: false,
    version: '',
    status: 'idle',
    notice: null,
    resources: null,
    ...state,
  }
  expect(isHostToWebview(message)).toBe(true)
  section.handleHostMessage(message)
}

const hostValues = (values: Partial<SettingsPayload>): HostToWebview =>
  ({ kind: 'settings.snapshot', values }) as HostToWebview

describe('侧栏与编辑器页组结构（#264）', () => {
  it('「显示」排在「编辑器」后，「中文分词」不占侧栏入口', () => {
    const { parent } = makeProductionView()
    expect(navTitles(parent)).toEqual([
      zhCn['settings.generalSection'],
      zhCn['settings.editorCategory'],
      zhCn['settings.displaySection'],
      zhCn['settings.filesLinksSection'],
      zhCn['settings.experimentalSection'],
      zhCn['keybindingSettings.title'],
      zhCn['appearance.title'],
    ])
  })

  it('编辑器页含四个二级组，尾组为「中文分词」', () => {
    const { parent } = makeProductionView()
    clickNav(parent, zhCn['settings.editorCategory'])
    expect(groupTitles(parent)).toEqual([
      zhCn['settings.groupEditing'],
      zhCn['settings.groupSymbols'],
      zhCn['settings.groupCodeblock'],
      zhCn['wordSegment.title'],
    ])
  })

  it('分词组形态：引擎/下载源 radio、源参数输入与资源管理按钮', () => {
    const { parent } = makeProductionView()
    clickNav(parent, zhCn['settings.editorCategory'])
    const group = wordSegmentGroup(parent)
    expect(radiosOf(group, 'editor.wordSegmentEngine')).toHaveLength(2)
    // #630 起源档位四选一（jsdelivr/npmmirror/custom/local）
    expect(radiosOf(group, 'editor.wordSegmentSource')).toHaveLength(4)
    expect(group.querySelector<HTMLInputElement>('.vsidian-wordseg-custom-url')).toBeTruthy()
    expect(group.querySelector<HTMLInputElement>('.vsidian-wordseg-local-path')).toBeTruthy()
    const buttons = [...group.querySelectorAll<HTMLButtonElement>('button')]
      .map((b) => b.textContent)
    expect(buttons).toContain(zhCn['wordSegment.download'])
    expect(buttons).toContain(zhCn['wordSegment.deleteResource'])
    // #631 打开资源目录按钮
    expect(buttons).toContain(zhCn['wordSegment.openDirectory'])
    // 四键不以标准设置行重复呈现（呈现归分词组，排除保留）
    expect(group.querySelectorAll('[data-setting-key]')).toHaveLength(0)
  })

  it('分词组标题接 #265 生图资产：generated-icon 槽在文字前且纯装饰（无内联 svg）', () => {
    const { parent } = makeProductionView()
    clickNav(parent, zhCn['settings.editorCategory'])
    const title = wordSegmentGroup(parent).querySelector('.vsidian-settings-group-title')!
    const glyph = title.querySelector<HTMLElement>('.vsidian-settings-generated-icon')
    expect(glyph, '分词组标题应带生图资产图标槽').toBeTruthy()
    // 图标在前、纯装饰（aria-hidden），文字节点随后
    expect(title.firstElementChild).toBe(glyph)
    expect(glyph!.dataset.icon).toBe('wordSegment')
    expect(glyph!.getAttribute('aria-hidden')).toBe('true')
    expect(title.textContent).toBe(zhCn['wordSegment.title'])
    // 分词资产不走内联字形路径（svg 为空），由 CSS 按明暗主题加载
    expect(title.querySelector('svg')).toBeNull()
  })
})

describe('快照回显与操作上送（路径保持现状）', () => {
  it('settings.snapshot 回显引擎与下载源选中态；builtin 时下载源三行禁用', () => {
    const { dispatch, parent } = makeProductionView()
    clickNav(parent, zhCn['settings.editorCategory'])
    dispatch(hostValues({
      'editor.wordSegmentEngine': 'builtin',
      'editor.wordSegmentSource': 'jsdelivr',
    }))
    let group = wordSegmentGroup(parent)
    expect(radiosOf(group, 'editor.wordSegmentEngine').find((r) => r.value === 'builtin')!.checked).toBe(true)
    expect(radiosOf(group, 'editor.wordSegmentSource').every((r) => r.disabled)).toBe(true)
    dispatch(hostValues({
      'editor.wordSegmentEngine': 'jieba',
      'editor.wordSegmentSource': 'npmmirror',
    }))
    group = wordSegmentGroup(parent)
    expect(radiosOf(group, 'editor.wordSegmentEngine').find((r) => r.value === 'jieba')!.checked).toBe(true)
    const npmmirror = radiosOf(group, 'editor.wordSegmentSource').find((r) => r.value === 'npmmirror')!
    expect(npmmirror.checked).toBe(true)
    expect(radiosOf(group, 'editor.wordSegmentSource').every((r) => !r.disabled)).toBe(true)
  })

  it('切换引擎上送 settings.set（键名零迁移）；切换下载源同链路', () => {
    const { sent, parent } = makeProductionView()
    clickNav(parent, zhCn['settings.editorCategory'])
    // jsdom 的 radio click 翻转 checked 但不派发 change：按仓库先例
    // （settingsPage.test.ts 变更上送）显式置态后派发 change
    const radios = (key: string) => radiosOf(wordSegmentGroup(parent), key)
    const fire = (radio: HTMLInputElement) => {
      radio.checked = true
      radio.dispatchEvent(new Event('change'))
    }
    fire(radios('editor.wordSegmentEngine').find((r) => r.value === 'jieba')!)
    expect(sent).toContainEqual({
      kind: 'settings.set',
      values: { 'editor.wordSegmentEngine': 'jieba' },
    })
    fire(radios('editor.wordSegmentSource').find((r) => r.value === 'custom')!)
    expect(sent).toContainEqual({
      kind: 'settings.set',
      values: { 'editor.wordSegmentSource': 'custom' },
    })
  })

  it('下载/删除按钮点击上送 wordSegment.download / wordSegment.delete（禁用态不点送）', () => {
    const { sent, wordSegment, parent } = makeProductionView()
    clickNav(parent, zhCn['settings.editorCategory'])
    const buttonOf = (label: string) =>
      [...wordSegmentGroup(parent).querySelectorAll<HTMLButtonElement>('button')]
        .find((b) => b.textContent === label)!
    // 未安装初始态：下载可用并上送；删除禁用，jsdom 对 disabled 按钮不派发 click
    expect(buttonOf(zhCn['wordSegment.download']).disabled).toBe(false)
    expect(buttonOf(zhCn['wordSegment.deleteResource']).disabled).toBe(true)
    buttonOf(zhCn['wordSegment.deleteResource']).click()
    expect(sent).not.toContainEqual({ kind: 'wordSegment.delete' })
    buttonOf(zhCn['wordSegment.download']).click()
    expect(sent).toContainEqual({ kind: 'wordSegment.download' })
    // 下载中（busy）：下载禁用，点击不新增任何上送
    pushState(wordSegment, { status: 'downloading' })
    const downloading = buttonOf(zhCn['wordSegment.download'])
    expect(downloading.disabled).toBe(true)
    const sentCount = sent.length
    downloading.click()
    expect(sent).toHaveLength(sentCount)
    // 已安装：删除可用并上送
    pushState(wordSegment, { installed: true, version: '0.1.0' })
    expect(buttonOf(zhCn['wordSegment.deleteResource']).disabled).toBe(false)
    buttonOf(zhCn['wordSegment.deleteResource']).click()
    expect(sent).toContainEqual({ kind: 'wordSegment.delete' })
  })

  it('wordSegment.state 回显：已安装状态文本与按钮态、下载中禁用、notice 基调', () => {
    const { wordSegment, parent } = makeProductionView()
    clickNav(parent, zhCn['settings.editorCategory'])
    pushState(wordSegment, { installed: true, version: '0.1.0' })
    let group = wordSegmentGroup(parent)
    expect(group.querySelector('.vsidian-wordseg-status')?.textContent)
      .toBe(zhCn['wordSegment.installed'].replace('{version}', '0.1.0'))
    const buttonOf = (label: string) =>
      [...group.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === label)!
    expect(buttonOf(zhCn['wordSegment.download']).disabled).toBe(false)
    expect(buttonOf(zhCn['wordSegment.deleteResource']).disabled).toBe(false)
    pushState(wordSegment, { installed: true, version: '0.1.0', status: 'downloading' })
    group = wordSegmentGroup(parent)
    expect(group.querySelector('.vsidian-wordseg-status')?.textContent)
      .toBe(zhCn['wordSegment.downloading'])
    const downloading = [...group.querySelectorAll<HTMLButtonElement>('button')]
      .find((b) => b.textContent === zhCn['wordSegment.download'])!
    expect(downloading.disabled).toBe(true)
    pushState(wordSegment, { notice: { kind: 'download-failed', detail: 'offline' } })
    group = wordSegmentGroup(parent)
    const notice = group.querySelector('.vsidian-wordseg-status ~ .vsidian-index-notice')!
    expect(notice.textContent).toBe(zhCn['wordSegment.noticeDownloadFailed'].replace('{detail}', 'offline'))
    expect(notice.className).toContain('vsidian-index-notice-warn')
  })

  it('分页切走后 wordSegment.state 推送不再重渲染（组已卸载、无悬挂写入）', () => {
    const { wordSegment, parent } = makeProductionView()
    clickNav(parent, zhCn['settings.editorCategory'])
    clickNav(parent, zhCn['settings.generalSection'])
    expect(() => pushState(wordSegment)).not.toThrow()
    expect(parent.querySelectorAll('.vsidian-wordseg-block')).toHaveLength(0)
  })
})

describe('全局搜索与兼容路由（#264）', () => {
  it('搜索「分词」命中分词条目归编辑器分组，点击进编辑器页并定位分词块', () => {
    const { parent } = makeProductionView()
    const search = parent.querySelector<HTMLInputElement>('input[type=search]')!
    search.value = zhCn['wordSegment.engineLabel'].slice(0, 2)
    search.dispatchEvent(new Event('input'))
    const result = [...parent.querySelectorAll<HTMLButtonElement>('.vsidian-settings-result')]
      .find((b) => (b.textContent ?? '').includes(zhCn['wordSegment.engineLabel']))
    expect(result, '分词条目应命中搜索').toBeTruthy()
    expect(result!.querySelector('.vsidian-settings-result-category')?.textContent)
      .toBe(zhCn['settings.editorCategory'])
    result!.click()
    expect(groupTitles(parent)).toContain(zhCn['wordSegment.title'])
    const group = wordSegmentGroup(parent)
    const engineBlock = group.querySelector('.vsidian-wordseg-block')!
    expect(engineBlock.classList.contains('vsidian-settings-item-located')).toBe(true)
  })

  it('兼容路由（entry: engine / resource）：正文落编辑器页且对应块带定位类', () => {
    for (const entry of [WORD_SEGMENT_SECTION_ENGINE_ENTRY, WORD_SEGMENT_SECTION_RESOURCE_ENTRY]) {
      const { dispatch, parent } = makeProductionView()
      dispatch({ kind: 'settings.focusSection', section: 'wordSegment', entry })
      expect(parent.querySelector('.vsidian-settings-heading')?.textContent)
        .toBe(zhCn['settings.editorCategory'])
      const blocks = wordSegmentGroup(parent).querySelectorAll('.vsidian-wordseg-block')
      expect(blocks).toHaveLength(2)
      const target = entry === WORD_SEGMENT_SECTION_ENGINE_ENTRY ? blocks[0]! : blocks[1]!
      const other = entry === WORD_SEGMENT_SECTION_ENGINE_ENTRY ? blocks[1]! : blocks[0]!
      expect(target.classList.contains('vsidian-settings-item-located')).toBe(true)
      expect(other.classList.contains('vsidian-settings-item-located')).toBe(false)
    }
  })

  it('未知 section id 仍忽略；entries/legacySectionId 契约字段就位', () => {
    const { dispatch, wordSegment, parent } = makeProductionView()
    dispatch({ kind: 'settings.focusSection', section: 'noSuchSection' })
    expect(parent.querySelector('.vsidian-settings-heading')?.textContent)
      .toBe(zhCn['settings.generalSection'])
    expect(wordSegment.legacySectionId).toBe('wordSegment')
    expect(wordSegment.entries.map((e) => e.id))
      .toEqual([WORD_SEGMENT_SECTION_ENGINE_ENTRY, WORD_SEGMENT_SECTION_RESOURCE_ENTRY])
    expect(wordSegment.entries.every((e) => e.title.length > 0)).toBe(true)
  })
})

describe('local 源离线安装与打开资源目录（#630/#631）', () => {
  it('源档位含 local；local 路径框随档位/引擎灰化与回显（不清值）', () => {
    const { dispatch, parent } = makeProductionView()
    clickNav(parent, zhCn['settings.editorCategory'])
    const group = () => wordSegmentGroup(parent)
    expect(radiosOf(group(), 'editor.wordSegmentSource').some((r) => r.value === 'local')).toBe(true)
    dispatch(hostValues({
      'editor.wordSegmentEngine': 'jieba',
      'editor.wordSegmentSource': 'local',
      'editor.wordSegmentJiebaLocalPath': 'D:/offline/jieba-2.4.0',
    }))
    const input = group().querySelector<HTMLInputElement>('.vsidian-wordseg-local-path')!
    expect(input.value).toBe('D:/offline/jieba-2.4.0')
    expect(input.disabled).toBe(false)
    // 切回 custom：路径框禁用但值保留（宿主快照为全量，切换源档不清值）
    dispatch(hostValues({
      'editor.wordSegmentEngine': 'jieba',
      'editor.wordSegmentSource': 'custom',
      'editor.wordSegmentJiebaLocalPath': 'D:/offline/jieba-2.4.0',
    }))
    expect(group().querySelector<HTMLInputElement>('.vsidian-wordseg-local-path')!.disabled).toBe(true)
    expect(group().querySelector<HTMLInputElement>('.vsidian-wordseg-local-path')!.value)
      .toBe('D:/offline/jieba-2.4.0')
    // 引擎 builtin：与 custom URL 同款链式灰化
    dispatch(hostValues({
      'editor.wordSegmentEngine': 'builtin',
      'editor.wordSegmentSource': 'local',
      'editor.wordSegmentJiebaLocalPath': 'D:/offline/jieba-2.4.0',
    }))
    expect(group().querySelector<HTMLInputElement>('.vsidian-wordseg-local-path')!.disabled).toBe(true)
  })

  it('local 路径框 change 上送 settings.set（trim 后提交）', () => {
    const { dispatch, sent, parent } = makeProductionView()
    clickNav(parent, zhCn['settings.editorCategory'])
    dispatch(hostValues({ 'editor.wordSegmentEngine': 'jieba', 'editor.wordSegmentSource': 'local' }))
    const input = wordSegmentGroup(parent).querySelector<HTMLInputElement>('.vsidian-wordseg-local-path')!
    input.value = '  D:/offline/jieba-2.4.0  '
    input.dispatchEvent(new Event('change'))
    expect(sent).toContainEqual({
      kind: 'settings.set',
      values: { 'editor.wordSegmentJiebaLocalPath': 'D:/offline/jieba-2.4.0' },
    })
  })

  it('源切 local 后下载按钮文案就地切换「从本地安装」，切回网络档恢复（节点 identity 不变——资源块不重建）', () => {
    const { dispatch, parent } = makeProductionView()
    clickNav(parent, zhCn['settings.editorCategory'])
    const buttonOf = (label: string) =>
      [...wordSegmentGroup(parent).querySelectorAll<HTMLButtonElement>('button')]
        .find((b) => b.textContent === label)!
    const before = buttonOf(zhCn['wordSegment.download'])
    dispatch(hostValues({ 'editor.wordSegmentEngine': 'jieba', 'editor.wordSegmentSource': 'local' }))
    const afterLocal = buttonOf(zhCn['wordSegment.installLocal'])
    // 同一节点就地更新而非重建（评审 A6：identity 断言）
    expect(afterLocal).toBe(before)
    dispatch(hostValues({ 'editor.wordSegmentEngine': 'jieba', 'editor.wordSegmentSource': 'jsdelivr' }))
    expect(buttonOf(zhCn['wordSegment.download'])).toBe(before)
  })

  it('local 源进行中文案为「读取并校验中…」（wordSegment.state 整渲染路径）', () => {
    const { dispatch, wordSegment, parent } = makeProductionView()
    clickNav(parent, zhCn['settings.editorCategory'])
    dispatch(hostValues({ 'editor.wordSegmentEngine': 'jieba', 'editor.wordSegmentSource': 'local' }))
    pushState(wordSegment, { status: 'downloading' })
    expect(wordSegmentGroup(parent).querySelector('.vsidian-wordseg-status')?.textContent)
      .toBe(zhCn['wordSegment.installing'])
  })

  it('打开资源目录按钮：未安装禁用不点送；已安装可点并上送 wordSegment.openDirectory；下载中禁用', () => {
    // 协议 guard 对新消息种类的放行钉住（无载荷开关类，与 snippets 族同款）
    expect(isWebviewToHost({ kind: 'wordSegment.openDirectory' })).toBe(true)
    const { sent, wordSegment, parent } = makeProductionView()
    clickNav(parent, zhCn['settings.editorCategory'])
    const openDir = () =>
      [...wordSegmentGroup(parent).querySelectorAll<HTMLButtonElement>('button')]
        .find((b) => b.textContent === zhCn['wordSegment.openDirectory'])!
    expect(openDir().disabled).toBe(true)
    openDir().click()
    expect(sent).not.toContainEqual({ kind: 'wordSegment.openDirectory' })
    pushState(wordSegment, { installed: true, version: '0.1.0' })
    expect(openDir().disabled).toBe(false)
    openDir().click()
    expect(sent).toContainEqual({ kind: 'wordSegment.openDirectory' })
    pushState(wordSegment, { installed: true, version: '0.1.0', status: 'downloading' })
    expect(openDir().disabled).toBe(true)
  })

  it('notice 取词：installed 基调 ok、install-failed 基调 warn 且携带 detail', () => {
    const { wordSegment, parent } = makeProductionView()
    clickNav(parent, zhCn['settings.editorCategory'])
    pushState(wordSegment, { notice: { kind: 'installed' } })
    let notice = wordSegmentGroup(parent).querySelector('.vsidian-index-notice')!
    expect(notice.textContent).toBe(zhCn['wordSegment.noticeInstalled'])
    expect(notice.className).toContain('vsidian-index-notice-ok')
    pushState(wordSegment, { notice: { kind: 'install-failed', detail: 'no entry' } })
    notice = wordSegmentGroup(parent).querySelector('.vsidian-index-notice')!
    expect(notice.textContent).toBe(zhCn['wordSegment.noticeInstallFailed'].replace('{detail}', 'no entry'))
    expect(notice.className).toContain('vsidian-index-notice-warn')
  })
})
