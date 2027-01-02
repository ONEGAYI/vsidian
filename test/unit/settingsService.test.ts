// 宿主设置服务契约（#33）：定义注册、快照读取、补丁保存（原子校验 +
// 持久化 overlay）、变更通知。存储抽象为 SettingsStorage（vscode 层用
// context.globalState 实现；globalState 按用户 profile 持久、重启保留，
// 「重启后回读」在单测层以同一 storage 重建服务等价验证，真实重启见
// 人工验证条目）。#95 i18n：注册拒绝原因经 t() 取词——装配 zh-cn 包，
// 断言与字典同源。
import { describe, it, expect } from 'vitest'
import { SettingsService, SETTINGS_STORAGE_KEY, type SettingsStorage } from '../../src/host/settingsService'
import {
  PRODUCTION_SETTING_DEFINITIONS,
  type SettingDefinition,
} from '../../src/shared/settings'
import { installLocale } from '../../src/shared/i18n'
import { zhCn } from '../../src/shared/locales/zh-cn'

installLocale('zh-cn', zhCn)

const FIXTURE_DEFS: readonly SettingDefinition[] = [
  { key: 'editor.lineNumbers', type: 'boolean', default: false, titleKey: 'setting.editorLineNumbers.title' },
  { key: 'editor.spellcheck', type: 'boolean', default: true, titleKey: 'setting.testFlag.title' },
]

/** 假持久层：记录写入，模拟 globalState 语义（update 完成后 get 可见新值） */
function makeStorage(writes: Array<{ key: string; value: unknown }> = []): SettingsStorage & {
  writes: Array<{ key: string; value: unknown }>
  failNext: boolean
} {
  const store = new Map<string, unknown>()
  const storage: SettingsStorage & { writes: typeof writes; failNext: boolean } = {
    writes,
    failNext: false,
    get: <T>(key: string) => store.get(key) as T | undefined,
    update: async (key, value) => {
      if (storage.failNext) {
        storage.failNext = false
        throw new Error('storage unavailable')
      }
      store.set(key, value)
      writes.push({ key, value })
    },
  }
  return storage
}

describe('快照读取', () => {
  it('预览地图的两个模式独立持久化、回显与广播，宽度保持共用', async () => {
    const storage = makeStorage()
    const open = () => new SettingsService(storage, PRODUCTION_SETTING_DEFINITIONS)
    const svc = open()
    const events: Record<string, unknown>[] = []
    svc.onChange(snapshot => events.push(snapshot))
    expect((await svc.apply({ 'editor.minimapLive': false, 'editor.minimapWidth': 150 })).ok).toBe(true)
    expect(open().getSnapshot()).toMatchObject({
      'editor.minimapLive': false, 'editor.minimapReading': true, 'editor.minimapWidth': 150,
    })
    expect((await svc.apply({ 'editor.minimapReading': false })).ok).toBe(true)
    expect((await svc.apply({ 'editor.minimapLive': true })).ok).toBe(true)
    expect(events.map(snapshot => [snapshot['editor.minimapLive'], snapshot['editor.minimapReading'], snapshot['editor.minimapWidth']]))
      .toEqual([[false, true, 150], [false, false, 150], [true, false, 150]])
    expect(open().getSnapshot()).toMatchObject({
      'editor.minimapLive': true, 'editor.minimapReading': false, 'editor.minimapWidth': 150,
    })
  })

  it('外观：字体、间距与配色各自保存优先级，非法输入不能覆盖已保存的值', async () => {
    const storage = makeStorage()
    const open = () => new SettingsService(storage, PRODUCTION_SETTING_DEFINITIONS)
    const svc = open()
    const settings = {
      'appearance.font.family': '"Microsoft YaHei", sans-serif', 'appearance.font.size': 16,
      'appearance.font.headingFamily': 'Georgia, serif', 'appearance.font.codeFamily': 'Consolas, monospace',
      'appearance.spacing.priority': 'fallback', 'appearance.spacing.lineHeight': 1.75,
      'appearance.spacing.letterSpacing': 0.5, 'appearance.colors.primary': '#0055cc',
      'appearance.colors.secondary': '#a04070',
    }
    expect((await svc.apply(settings)).ok).toBe(true)
    for (const patch of [
      { 'appearance.font.priority': 'bad' }, { 'appearance.colors.primary': 'red; color: blue' },
      { 'appearance.spacing.lineHeight': 0 }, { 'appearance.font.size': 100 },
      { 'appearance.font.family': 'Arial; } body { display: none' },
      { 'appearance.font.headingFamily': 'bad; value' }, { 'appearance.font.codeFamily': 'url(x)' },
    ]) expect((await svc.apply(patch)).ok).toBe(false)
    expect(open().getSnapshot()).toMatchObject(settings)
  })

  it('字号倍率：自动与 1 倍分开保存，越界和非百分位输入不覆盖已保存的值', async () => {
    const storage = makeStorage()
    const open = () => new SettingsService(storage, PRODUCTION_SETTING_DEFINITIONS)
    const svc = open()
    const scales = { 'appearance.scale.h1': 1, 'appearance.scale.codeBlock': 0.83, 'appearance.scale.table': 1.19 }
    expect((await svc.apply(scales)).ok).toBe(true)
    for (const value of [0.3, 3.01, 1.234, '1', NaN]) {
      expect((await svc.apply({ 'appearance.scale.table': value })).ok).toBe(false)
    }
    expect(open().getSnapshot()).toMatchObject(scales)
    expect((await svc.apply({ 'appearance.scale.h1': 0.49 })).ok).toBe(true)
    expect(open().getSnapshot()).toMatchObject({ ...scales, 'appearance.scale.h1': 0.49 })
  })

  it('生产注册表：返回完整的默认设置快照', () => {
    const svc = new SettingsService(makeStorage(), PRODUCTION_SETTING_DEFINITIONS)
    expect(svc.getSnapshot()).toEqual({
      'general.language': 'auto',
      'editor.lineNumbers': true,
      'editor.gitGutter': false,
      'codeblock.card': true,
      'codeblock.lineNumbers': true,
      'codeblock.copyButton': true,
      'codeblock.highlight': true,
      // #535 T08：旧 Mermaid 预设键定义已删除，快照不再含该键；统一主题
      // 首选默认 default（新键唯一权威）
      'appearance.theme': 'default',
      'appearance.editorTheme': 'default',
      'appearance.font.priority': 'override',
      'appearance.font.family': '',
      'appearance.font.headingFamily': '',
      'appearance.font.codeFamily': '',
      'appearance.font.size': 9,
      'appearance.scale.h1': 0.49,
      'appearance.scale.h2': 0.49,
      'appearance.scale.h3': 0.49,
      'appearance.scale.h4': 0.49,
      'appearance.scale.h5': 0.49,
      'appearance.scale.h6': 0.49,
      'appearance.scale.inlineCode': 0.49,
      'appearance.scale.codeBlock': 0.49,
      'appearance.scale.quote': 0.49,
      'appearance.scale.table': 0.49,
      'appearance.scale.list': 0.49,
      'appearance.scale.footnote': 0.49,
      'appearance.spacing.priority': 'override',
      'appearance.spacing.lineHeight': 1,
      'appearance.spacing.letterSpacing': -0.1,
      'appearance.colors.priority': 'override',
      'appearance.colors.primary': '',
      'appearance.colors.secondary': '',
      'editor.symbolAutocomplete': true,
      'editor.symbolSelectionWrap': true,
      'editor.symbolTabEscape': true,
      // #237 多光标（默认开 = alt+click / Ctrl+Alt+方向键可用）
      'editor.multicursor': true,
      'editor.pastePreserveFormatting': true,
      'editor.pasteAskBefore': true,
      'editor.pasteEmphasisBoundary': 'entity',
      'editor.pasteSplitUndo': true,
      // #161 图片粘贴四件：总开关 / 存放模式枚举 / 子路径自由文本 / 链接格式
      'image.paste': true,
      'image.pasteLocation': 'same-dir',
      'image.pasteSubpath': 'assets',
      'image.pasteLinkFormat': 'markdown',
      // #556 内部链接类型（默认 relative = 既有插入风格零变化）
      'link.icons': true,
      'link.webIcons': true,
      'link.insertPathType': 'relative',
      'markdownExport.convertEmbeddedDrawings': true,
      'markdownExport.renderMermaid': false,
      'markdownExport.diagramFormat': 'svg',
      'markdownExport.diagramTheme': 'light',
      'markdownExport.comments': 'keep',
      'markdownExport.frontmatter': 'auto',
    // T01（#621）PDF 导出默认参数（设置页持久值——浏览器路径与四项默认）
    'pdfExport.browserPath': '',
    'pdfExport.marginMm': 20,
    'pdfExport.orientation': 'portrait',
    'pdfExport.paper': 'a4',
    'pdfExport.scale': 1,
    // T05（#625）默认参数补全：自定义宽高回落 A4 + 页眉/页码/书签默认关
    'pdfExport.customWidthMm': 210,
    'pdfExport.customHeightMm': 297,
    'pdfExport.headerEnabled': false,
    'pdfExport.headerTitle': true,
    'pdfExport.headerDate': false,
    'pdfExport.pageNumberEnabled': false,
    'pdfExport.pageNumberPosition': 'footer-center',
    'pdfExport.bookmarksEnabled': false,
      'editor.readableLineWidth': 0,
      'editor.minimapLive': true,
      'editor.minimapReading': true,
      'editor.minimapWidth': 100,
      // #222 嵌入限高（Reading 嵌入卡片内容滚动区上限）
      'embed.maxHeight': 480,
      'embed.maxDepth': 3,
      // #298 悬停预览总开关（默认开 = 升级后既有悬停预览行为不变）
      'hover.enabled': true,
      // #221 Live 直接悬停（默认关 = Ctrl+悬停）
      'hover.liveDirect': false,
      // #577 大纲面板 Ctrl 悬停预览（默认开 = 升级后直接可用）
      'hover.outlinePreview': true,
      // #299 跳转目标提示（默认开 = 升级后新提示直接可用）
      'hover.targetTip': true,
      // #342（P3-10）外链预览两件：总开关默认关（关闭态零请求）、形态默认卡片
      'hover.externalEnabled': false,
      'hover.externalShape': 'card',
      'hover.externalCover': false,
      // #239 中文分词三件：引擎默认内置（Intl.Segmenter）、下载源默认
      // jsdelivr、自定义源基址默认空；#630 local 源路径默认空
      'editor.wordSegmentEngine': 'builtin',
      'editor.wordSegmentSource': 'jsdelivr',
      'editor.wordSegmentJiebaUrl': '',
      'editor.wordSegmentJiebaLocalPath': '',
      // #296 三轮 块内表格渲染（实验性，默认开 = 容器内表格网格化）
      'experimental.table.blockRender': true,
      'experimental.tabRetention.enabled': true,
      'experimental.tabRetention.ttlMinutes': 30,
      'experimental.tabRetention.maxPanels': 8,
      'experimental.tabRetention.maxMemoryMB': 96,
      // #322 默认编辑器守护（默认开 = 抢占提示可用；呈现归 #323 委托组）
      'general.defaultEditorGuard': true,
      // #318 搜索定位打开提示（默认关 = 2026-10-04 用户裁定，需在设置页显式开启）
      'editor.searchRevealHint': false,
      // #423 阅读宽松换行（默认关 = CommonMark 严格软换行维持现状，对齐
      // VSCode markdown.preview.breaks 默认）
      'editor.readingBreaks': false,
      'editor.readingTableLayout': 'wrap',
      'editor.readingTableStickyHeader': true,
      // #743 HTML 源码淡显（默认关 = 隐身片段整行不可见的现状）
      'editor.htmlFadedSource': false,
    })
  })

  it('导出选项持久化后重建服务仍回显，关闭图形转换不会清除格式和主题', async () => {
    const storage = makeStorage()
    const service = new SettingsService(storage, PRODUCTION_SETTING_DEFINITIONS)
    const patch = {
      'markdownExport.convertEmbeddedDrawings': false,
      'markdownExport.renderMermaid': false,
      'markdownExport.diagramFormat': 'png',
      'markdownExport.diagramTheme': 'follow',
      'markdownExport.comments': 'convert',
      'markdownExport.frontmatter': 'never',
    }
    expect(await service.apply(patch)).toMatchObject({ ok: true, values: patch })
    expect(new SettingsService(storage, PRODUCTION_SETTING_DEFINITIONS).getSnapshot()).toMatchObject(patch)
  })

  it('fixture 定义下按默认值产出快照', () => {
    const svc = new SettingsService(makeStorage(), FIXTURE_DEFS)
    expect(svc.getSnapshot()).toEqual({
      'editor.lineNumbers': false,
      'editor.spellcheck': true,
    })
  })
})

describe('补丁保存（apply）', () => {
  it('持久化阅读表头冻结开关，重建服务后回读保存值', async () => {
    const key = 'editor.readingTableStickyHeader'
    const storage = makeStorage()
    const first = new SettingsService(storage, PRODUCTION_SETTING_DEFINITIONS)
    expect((await first.apply({ [key]: false })).ok).toBe(true)
    const reopened = new SettingsService(storage, PRODUCTION_SETTING_DEFINITIONS)
    expect(reopened.getSnapshot()[key]).toBe(false)
    expect((await reopened.apply({ [key]: true })).ok).toBe(true)
    expect(new SettingsService(storage, PRODUCTION_SETTING_DEFINITIONS).getSnapshot()[key]).toBe(true)
  })

  it('#743 持久化 HTML 源码淡显开关，重建服务后回读保存值', async () => {
    const key = 'editor.htmlFadedSource'
    const storage = makeStorage()
    expect(new SettingsService(storage, PRODUCTION_SETTING_DEFINITIONS).getSnapshot()[key], '默认关闭').toBe(false)
    expect((await new SettingsService(storage, PRODUCTION_SETTING_DEFINITIONS).apply({ [key]: true })).ok).toBe(true)
    expect(new SettingsService(storage, PRODUCTION_SETTING_DEFINITIONS).getSnapshot()[key], '重建服务回读保存值').toBe(true)
    expect((await new SettingsService(storage, PRODUCTION_SETTING_DEFINITIONS).apply({ [key]: false })).ok).toBe(true)
    expect(new SettingsService(storage, PRODUCTION_SETTING_DEFINITIONS).getSnapshot()[key]).toBe(false)
  })

  it('#535 后旧 Mermaid 主题键定义已删除：未知键被拒（任意值），新主题键走受限自由文本', async () => {
    const storage = makeStorage()
    const first = new SettingsService(storage, PRODUCTION_SETTING_DEFINITIONS)
    // 旧键不再是已定义设置：任何写入（值不限）都按未知键整批拒绝
    const rejected = await first.apply({ 'appearance.mermaidTheme': 'anything-unknown' })
    expect(rejected.ok).toBe(false)
    expect(rejected.ok === false && rejected.rejected).toContain('appearance.mermaidTheme')
    // 快照也不再有该键（sanitize 忽略未知键——定义删除的键不进快照）
    expect(first.getSnapshot()).not.toHaveProperty('appearance.mermaidTheme')
    // 新主题键（受限自由文本）不受影响
    expect((await first.apply({ 'appearance.theme': 'pub.two/aqua' })).ok).toBe(true)
  })
  it('#244 引用深度在自有设置中保存 1/3 并重开回显，越界值拒绝', async () => {
    const storage = makeStorage()
    const first = new SettingsService(storage, PRODUCTION_SETTING_DEFINITIONS)
    expect((await first.apply({ 'embed.maxDepth': 1 })).ok).toBe(true)
    const reopened = new SettingsService(storage, PRODUCTION_SETTING_DEFINITIONS)
    expect(reopened.getSnapshot()['embed.maxDepth']).toBe(1)
    expect((await reopened.apply({ 'embed.maxDepth': 3 })).ok).toBe(true)
    expect(reopened.getSnapshot()['embed.maxDepth']).toBe(3)
    expect((await reopened.apply({ 'embed.maxDepth': 7 })).ok).toBe(false)
  })
  it('有效值保存成功并可回读；持久层收到 overlay 写入', async () => {
    const storage = makeStorage()
    const svc = new SettingsService(storage, FIXTURE_DEFS)
    const result = await svc.apply({ 'editor.lineNumbers': true })
    expect(result).toEqual({
      ok: true,
      values: { 'editor.lineNumbers': true, 'editor.spellcheck': true },
    })
    expect(svc.getSnapshot()['editor.lineNumbers']).toBe(true)
    expect(storage.writes).toEqual([
      { key: 'vsidian.settings', value: { 'editor.lineNumbers': true } },
    ])
  })

  it('第二批保存保留第一批的显式值（overlay 合并）', async () => {
    const storage = makeStorage()
    const svc = new SettingsService(storage, FIXTURE_DEFS)
    await svc.apply({ 'editor.lineNumbers': true })
    await svc.apply({ 'editor.spellcheck': false })
    expect(svc.getSnapshot()).toEqual({
      'editor.lineNumbers': true,
      'editor.spellcheck': false,
    })
    expect(storage.writes.at(-1)).toEqual({
      key: 'vsidian.settings',
      value: { 'editor.lineNumbers': true, 'editor.spellcheck': false },
    })
  })

  it('宿主确认后仍读到旧主题：只在最新 overlay 上补写本次选择，成功后通知一次', async () => {
    const storage = makeStorage()
    const svc = new SettingsService(storage, PRODUCTION_SETTING_DEFINITIONS)
    const original = { 'appearance.theme': 'default', 'appearance.editorTheme': 'pub.theme/lagoon' }
    await svc.apply(original)
    const update = storage.update
    const previous = { ...original, 'editor.lineNumbers': false }
    let writes = 0
    storage.update = (key, value) => update(key, ++writes === 1 ? previous : value)
    const seen: unknown[] = []
    svc.onChange(values => seen.push(values))
    const patch = { 'appearance.theme': 'pub.theme/aqua' }
    const saved = { ...previous, ...patch }
    expect(await svc.apply(patch)).toMatchObject({ ok: true, values: saved })
    expect(storage.get(SETTINGS_STORAGE_KEY)).toEqual(saved)
    expect(writes).toBe(2)
    expect(seen).toEqual([expect.objectContaining(saved)])
  })

  it.each(['写前', '补写前'])('连续选主题：%s回放缺少编辑器键的旧整表，图表不能抹掉已确认的编辑器选择', async phase => {
    const storage = makeStorage()
    const svc = new SettingsService(storage, PRODUCTION_SETTING_DEFINITIONS)
    const older = { 'appearance.theme': 'default' }
    const editor = { 'appearance.editorTheme': 'pub.theme/lagoon' }
    const diagram = { 'appearance.theme': 'pub.theme/aqua' }
    await svc.apply(older)
    expect(await svc.apply(editor)).toMatchObject({ ok: true, values: editor })
    const update = storage.update
    if (phase === '写前') await update(SETTINGS_STORAGE_KEY, older)
    else storage.update = async (key, value) => {
      storage.update = update
      await update(key, value)
      await update(key, older)
    }
    expect(await svc.apply(diagram)).toMatchObject({ ok: true, values: { ...editor, ...diagram } })
    expect(storage.get(SETTINGS_STORAGE_KEY)).toEqual({ ...editor, ...diagram })
    // 其他窗口显式选择默认主题时，有值的键不得由本窗口旧选择填回。
    await update(SETTINGS_STORAGE_KEY, { ...diagram, 'appearance.editorTheme': 'default' })
    expect(await svc.apply(older)).toMatchObject({ ok: true, values: { ...older, 'appearance.editorTheme': 'default' } })
  })

  it('连续改同一主题：写前和首次回读均缺键时补写一次，显式第三值则不覆盖', async () => {
    for (const missing of [true, false]) {
      const storage = makeStorage()
      const svc = new SettingsService(storage, PRODUCTION_SETTING_DEFINITIONS)
      const key = 'appearance.editorTheme'
      expect((await svc.apply({ [key]: 'pub.theme/lagoon' })).ok).toBe(true)
      const update = storage.update
      await update(SETTINGS_STORAGE_KEY, {})
      let writes = 0
      storage.update = (id, value) => update(id, ++writes === 1 ? (missing ? {} : { [key]: 'default' }) : value)
      const seen: unknown[] = []
      svc.onChange(values => seen.push(values))
      const patch = { [key]: missing ? 'default' : 'blueprint' }
      const result = await svc.apply(patch)
      expect(writes).toBe(missing ? 2 : 1)
      expect(storage.get(SETTINGS_STORAGE_KEY)).toEqual({ [key]: 'default' })
      if (missing) {
        expect(result).toMatchObject({ ok: true, values: patch })
        expect(seen).toEqual([expect.objectContaining(patch)])
      } else {
        expect(result).toEqual({ ok: false, reason: 'storage', rejected: [] })
        expect(seen).toEqual([])
      }
    }
  })

  it('连续回读旧值只补写一次；同键已被改为其他选择时不覆盖，两者均不广播成功', async () => {
    for (const actual of ['default', 'pub.other/other']) {
      const storage = makeStorage()
      const svc = new SettingsService(storage, PRODUCTION_SETTING_DEFINITIONS)
      await svc.apply({ 'appearance.theme': 'default' })
      const update = storage.update
      let writes = 0
      storage.update = (key) => {
        writes++
        return update(key, { 'appearance.theme': actual })
      }
      const seen: unknown[] = []
      svc.onChange(values => seen.push(values))
      expect(await svc.apply({ 'appearance.theme': 'pub.theme/aqua' })).toEqual({ ok: false, reason: 'storage', rejected: [] })
      expect(writes).toBe(actual === 'default' ? 2 : 1)
      expect(seen).toEqual([])
      expect(svc.getSnapshot()['appearance.theme']).toBe(actual)
    }
  })

  it('无效值整批拒绝：持久层零写入、快照不变', async () => {
    const storage = makeStorage()
    const svc = new SettingsService(storage, FIXTURE_DEFS)
    const result = await svc.apply({ 'editor.lineNumbers': true, 'editor.spellcheck': 'yes' as never })
    expect(result.ok).toBe(false)
    expect(svc.getSnapshot()).toEqual({
      'editor.lineNumbers': false,
      'editor.spellcheck': true,
    })
    expect(storage.writes).toHaveLength(0)
  })

  it('未知键拒绝', async () => {
    const svc = new SettingsService(makeStorage(), FIXTURE_DEFS)
    const result = await svc.apply({ 'unknown.key': true })
    expect(result.ok).toBe(false)
  })

  it('持久层写入失败：返回失败、不通知变更', async () => {
    const storage = makeStorage()
    const svc = new SettingsService(storage, FIXTURE_DEFS)
    storage.failNext = true
    const notified: unknown[] = []
    svc.onChange((values) => notified.push(values))
    const result = await svc.apply({ 'editor.lineNumbers': true })
    expect(result.ok).toBe(false)
    expect(notified).toHaveLength(0)
    expect(svc.getSnapshot()['editor.lineNumbers']).toBe(false)
  })
})

describe('变更通知（onChange）', () => {
  it('保存成功后以新快照通知全部监听者；取消订阅后不再收到', async () => {
    const svc = new SettingsService(makeStorage(), FIXTURE_DEFS)
    const a: unknown[] = []
    const b: unknown[] = []
    const off = svc.onChange((values) => a.push(values))
    svc.onChange((values) => b.push(values))
    await svc.apply({ 'editor.lineNumbers': true })
    expect(a).toEqual([{ 'editor.lineNumbers': true, 'editor.spellcheck': true }])
    expect(b).toHaveLength(1)
    off()
    await svc.apply({ 'editor.lineNumbers': false })
    expect(a).toHaveLength(1)
    expect(b).toHaveLength(2)
  })

  it('拒绝的保存不通知', async () => {
    const svc = new SettingsService(makeStorage(), FIXTURE_DEFS)
    const seen: unknown[] = []
    svc.onChange((values) => seen.push(values))
    await svc.apply({ 'editor.lineNumbers': 1 as never })
    expect(seen).toHaveLength(0)
  })
})

describe('运行时定义注册（addDefinitions）', () => {
  it('合法定义并入：快照随后含其默认值', () => {
    const svc = new SettingsService(makeStorage(), [])
    const result = svc.addDefinitions(FIXTURE_DEFS)
    expect(result.ok).toBe(true)
    expect(svc.getSnapshot()).toEqual({
      'editor.lineNumbers': false,
      'editor.spellcheck': true,
    })
  })

  it('重复键拒绝且整批不并入（原子）', () => {
    const svc = new SettingsService(makeStorage(), [FIXTURE_DEFS[0]])
    const result = svc.addDefinitions([FIXTURE_DEFS[0], FIXTURE_DEFS[1]])
    expect(result.ok).toBe(false)
    if (!result.ok) {
      // 拒绝原因经 t() 取词：与字典 host.duplicateSettingKey 同源
      expect(result.error).toBe(zhCn['host.duplicateSettingKey'].replace('{key}', FIXTURE_DEFS[0].key))
    }
    // 原子：第二批整体未并入
    expect(svc.getSnapshot()).toEqual({ 'editor.lineNumbers': false })
  })

  it('非法定义拒绝（缺字段/类型错误），快照不受影响', () => {
    const svc = new SettingsService(makeStorage(), [])
    expect(svc.addDefinitions([{ key: '', type: 'boolean', default: false, titleKey: 'x' }]).ok).toBe(false)
    expect(svc.addDefinitions([{ key: 'a', type: 'number', default: 1, titleKey: 'x' } as never]).ok).toBe(false)
    expect(svc.getSnapshot()).toEqual({})
  })
})

describe('重启回读等价验证（同一 storage 重建服务）', () => {
  it('R4-6：内存预算 19 写成 16，原始 overlay 不固化未提交的默认值', async () => {
    const storage = makeStorage()
    const previous = { 'editor.lineNumbers': false, 'experimental.tabRetention.ttlMinutes': 10 }
    await storage.update(SETTINGS_STORAGE_KEY, previous)
    const svc = new SettingsService(storage, PRODUCTION_SETTING_DEFINITIONS)
    const normalized = { 'experimental.tabRetention.maxMemoryMB': 16 }
    expect(await svc.apply({ 'experimental.tabRetention.maxMemoryMB': 19 }))
      .toMatchObject({ ok: true, values: normalized })
    expect(storage.get(SETTINGS_STORAGE_KEY)).toEqual({ ...previous, ...normalized })
    expect(new SettingsService(storage, PRODUCTION_SETTING_DEFINITIONS).getSnapshot()).toMatchObject(normalized)
  })

  it('后台保活四项保存后重开回显，关闭不清预算，越界补丁整批拒绝', async () => {
    const storage = makeStorage()
    const first = new SettingsService(storage, PRODUCTION_SETTING_DEFINITIONS)
    const saved = {
      'experimental.tabRetention.enabled': true,
      'experimental.tabRetention.ttlMinutes': 0,
      'experimental.tabRetention.maxPanels': 7,
      'experimental.tabRetention.maxMemoryMB': 40,
    }
    expect(await first.apply(saved)).toMatchObject({ ok: true, values: saved })

    const reopened = new SettingsService(storage, PRODUCTION_SETTING_DEFINITIONS)
    expect(reopened.getSnapshot()).toMatchObject(saved)
    const invalid = {
      'experimental.tabRetention.ttlMinutes': 61,
      'experimental.tabRetention.maxPanels': 0,
      'experimental.tabRetention.maxMemoryMB': 264,
    }
    expect(await reopened.apply({ 'experimental.tabRetention.enabled': false, ...invalid }))
      .toEqual({ ok: false, reason: 'invalid', rejected: Object.keys(invalid) })
    expect(storage.writes).toHaveLength(1)
    expect(reopened.getSnapshot()).toMatchObject(saved)

    expect((await reopened.apply({ 'experimental.tabRetention.enabled': false })).ok).toBe(true)
    expect(new SettingsService(storage, PRODUCTION_SETTING_DEFINITIONS).getSnapshot())
      .toMatchObject({ ...saved, 'experimental.tabRetention.enabled': false })
  })

  it('保存后以同一 storage 构造新服务：显式值恢复、未设置的键回默认', async () => {
    const storage = makeStorage()
    const first = new SettingsService(storage, FIXTURE_DEFS)
    await first.apply({ 'editor.lineNumbers': true })
    const revived = new SettingsService(storage, FIXTURE_DEFS)
    expect(revived.getSnapshot()).toEqual({
      'editor.lineNumbers': true,
      'editor.spellcheck': true,
    })
  })

  it('存量被外部污染（非法值/未知键）时清洗恢复', async () => {
    const storage = makeStorage()
    await storage.update('vsidian.settings', { 'editor.lineNumbers': 'on', 'legacy.key': true })
    const svc = new SettingsService(storage, FIXTURE_DEFS)
    expect(svc.getSnapshot()).toEqual({
      'editor.lineNumbers': false,
      'editor.spellcheck': true,
    })
  })
})
