// 附加组件 API 参考生成一致性契约（#362 T13）：参考产物
// （docs/addons/api-reference.md）由 scripts/genAddonApiRef.mjs 从语义清单
// 与发行台账单一事实源（src/shared/addonApiCatalog.ts）+ 各事实源模块的
// TypeScript 声明生成，本测试以 --check 模式复跑生成器比对磁盘——手改产物、
// 改清单后未再生成、签名源符号缺失或生成器回归都会失败。
// 同时钉住台账诚实性（候选不带日期、已发布必有日期）与生成器纯函数
// （文档结构要素），防产物内容空洞化。
import { describe, expect, it } from 'vitest'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import path from 'node:path'
// @ts-expect-error mjs 无类型声明（运行时由 vitest ESM 加载；类型面不消费）
import { buildApiReferenceMarkdown, extractSymbolDeclarations } from '../../scripts/genAddonApiRef.mjs'
import {
  ADDON_API_ENTRIES,
  ADDON_API_EXPERIMENTS,
  ADDON_API_GROUPS,
  ADDON_API_RELEASES,
  validateAddonApiCatalog,
  type AddonApiEntry,
  type AddonApiGroup,
  type AddonApiReleaseRecord,
} from '../../src/shared/addonApiCatalog'

const root = path.resolve(process.cwd())

describe('addonApiRefGen 生成器与产物一致性', () => {
  it('--check 复跑与磁盘产物一致（清单 → 参考可复现）', () => {
    execFileSync('node', [path.join(root, 'scripts', 'genAddonApiRef.mjs'), '--check'], {
      cwd: root,
      stdio: 'pipe',
    })
  })

  it('产物在磁盘上存在且含生成器落款（防路径漂移）', () => {
    const doc = readFileSync(path.join(root, 'docs', 'addons', 'api-reference.md'), 'utf8')
    expect(doc).toContain('scripts/genAddonApiRef.mjs')
    expect(doc).toContain('src/shared/addonApiCatalog.ts')
  })

  it('跟踪表置于台账之前，不随查询时钟变化或把历史候选当稳定发行', () => {
    const doc = readFileSync(path.join(root, 'docs', 'addons', 'api-reference.md'), 'utf8')
    const table = doc.split('## 状态、版本与发行台账')[0]
    expect(table).toContain('## 实验入口跟踪')
    expect(table).toContain('| 实验版本 | 首次随包 | 复核日期 | 最近决定 | 实际稳定发行 |')
    expect(table).toContain('[`cm6`](#cm6-experimental) | 可用 | 1.1.0 | [Vsidian 1.0.0]')
    expect(table).not.toMatch(/(剩余|逾期)\s*\d+\s*天/)
    expect(doc).toContain('`suggestionPreview`——版本与随包状态见[实验入口跟踪](#实验入口跟踪)')
    expect(doc).toContain('`suggestionRender`——版本与随包状态见[实验入口跟踪](#实验入口跟踪)')
    expect(doc).toContain('`suggestionLayout`——版本与随包状态见[实验入口跟踪](#实验入口跟踪)')
  })

  it('参考明确显示生效边界，并公开两项旧声明的替代方案', () => {
    const doc = readFileSync(path.join(root, 'docs', 'addons', 'api-reference.md'), 'utf8')
    const policy = ADDON_API_RELEASES.find(record => record.removalPolicy === '5-days')
    expect(doc).toContain(policy ? `5 天规则自 API ${policy.version}` : '尚未正式公告，仍按 30 天执行')
    expect(doc).toContain('themes-register#CODEX_THEME_ID')
    expect(doc).toContain('themes-register#resolveThemePreferred.legacyMermaidValue')
    expect(doc).toContain('省略第二参')
  })

  it('实验入口跟踪表分列交付目标和实际版本，已退役入口不再链接已撤下的条目', () => {
    const receipt = { version: '2.0.0', releaseUrl: 'https://example.org/v2.0.0' }
    const row = { entry: 'syntax', apiId: 'syntax-experimental', runtimeAvailable: true, version: '1.0.0',
      firstShipment: { kind: 'unknown' }, decisions: [{ kind: 'promote', decidedAt: '2026-12-15', targetVersion: '1.11.0' }] }
    const render = (extra: object) => buildApiReferenceMarkdown({
      groups: [], entries: [], releases: [], experiments: [{ ...row, ...extra }], removalRule: '规则',
    }, new Map())
    expect(render({ pendingDelivery: true })).toContain('转正 → API 1.11.0（待发布） | — |')
    expect(render({ stableRelease: { version: '1.11.0' }, deliveryReceipt: receipt })).toContain('[API 1.11.0](https://example.org/v2.0.0)')
    const retired = render({ runtimeAvailable: false, decisions: [{ kind: 'retire', decidedAt: '2026-12-15', targetVersion: '2.0.0' }], deliveryReceipt: receipt })
    expect(retired).toContain('退役 → [Vsidian 2.0.0](https://example.org/v2.0.0)')
    expect(retired).not.toContain('(#syntax-experimental)')
  })
})

describe('addonApiCatalog 清单自洽与台账诚实性', () => {
  it('真实清单通过自洽校验', () => {
    expect(validateAddonApiCatalog(ADDON_API_GROUPS, ADDON_API_ENTRIES, ADDON_API_RELEASES)).toEqual([])
  })

  it('全部分组各有条目、条目分组全部合法', () => {
    // #362 首版六组；#541 起追加 paste-conversion（第七组）
    expect(ADDON_API_GROUPS).toHaveLength(7)
    for (const group of ADDON_API_GROUPS) {
      const count = ADDON_API_ENTRIES.filter((entry) => entry.group === group.id).length
      expect(count, `分组 ${group.id} 应有条目`).toBeGreaterThan(0)
    }
  })

  it('台账诚实性：已发行版本必有日期，未发行与实验入口恒为候选无日期（再次发行时显式更新本断言并人工落账）', () => {
    // 1.1.0（2026-10-16）为首个随本体发行的版本；1.2.0（2026-10-18）
    // 为首个兼容性修订发行；1.3.0（2026-10-20）为首个新增能力发行；
    // 1.4.0 为兼容性修订；1.5.0 / 1.6.0 新增公式粘贴槽，1.7.0 新增全文嵌入预览，
    // 1.8.0 新增通用 Markdown 导出转换器，1.9.0 新增图形渲染公共服务与设置控件能力，
    // 1.10.0 新增动态安装依赖登记并放宽实时预览围栏来源生命周期，
    // 1.11.0 含五项实验入口转正、输入联想与 Callout 类型登记，并首次正式公告 5 天移除规则；
    // 1.12.0 扩展输入联想键盘仲裁、会话信号与命令保护键，并新增实验入口 suggestionCell 1.0.0。
    // 1.0.0 与全部实验入口维持候选状态，不登记发行日期。
    const byVersion = new Map(ADDON_API_RELEASES.map((r) => [r.version, r]))
    expect(byVersion.get('1.0.0')?.status).toBe('candidate')
    expect(byVersion.get('1.0.0')?.releasedAt).toBeUndefined()
    expect(byVersion.get('1.1.0')?.status).toBe('released')
    expect(byVersion.get('1.1.0')?.releasedAt).toBe('2026-10-16')
    expect(byVersion.get('1.2.0')?.status).toBe('released')
    expect(byVersion.get('1.2.0')?.releasedAt).toBe('2026-10-18')
    expect(byVersion.get('1.3.0')?.status).toBe('released')
    expect(byVersion.get('1.3.0')?.releasedAt).toBe('2026-10-20')
    expect(byVersion.get('1.4.0')?.status).toBe('released')
    expect(byVersion.get('1.4.0')?.releasedAt).toBe('2026-10-29')
    expect(byVersion.get('1.5.0')?.status).toBe('released')
    expect(byVersion.get('1.5.0')?.releasedAt).toBe('2026-11-22')
    expect(byVersion.get('1.6.0')?.status).toBe('released')
    expect(byVersion.get('1.6.0')?.releasedAt).toBe('2026-11-23')
    expect(byVersion.get('1.7.0')).toMatchObject({
      status: 'released', releasedAt: '2026-11-26', experimental: [],
    })
    expect(byVersion.get('1.8.0')).toMatchObject({
      status: 'released', releasedAt: '2026-12-03', experimental: [],
    })
    expect(byVersion.get('1.9.0')).toMatchObject({
      status: 'released', releasedAt: '2026-12-13', experimental: [],
    })
    expect(byVersion.get('1.10.0')).toMatchObject({
      status: 'released', releasedAt: '2026-12-14', experimental: [],
    })
    expect(byVersion.get('1.11.0')).toMatchObject({
      status: 'released', releasedAt: '2026-12-16', removalPolicy: '5-days', experimental: [],
    })
    expect(byVersion.get('1.12.0')).toMatchObject({
      status: 'released', releasedAt: '2026-12-19', experimental: [],
    })
    expect(byVersion.get('1.13.0')).toMatchObject({
      status: 'released', releasedAt: '2026-12-20', experimental: [],
    })
    expect(ADDON_API_EXPERIMENTS.find(row => row.entry === 'suggestionCell')).toMatchObject({
      version: '1.0.0', firstShipment: { kind: 'published', version: '1.25.0' }, decisions: [],
    })
    for (const record of ADDON_API_RELEASES) {
      if (['released', 'deprecated', 'removed'].includes(record.status)) {
        expect(record.releasedAt, `已发行版本 ${record.version} 须携带日期`).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      } else {
        expect(record.releasedAt, `未发行版本 ${record.version} 不得携带日期`).toBeUndefined()
      }
      for (const exp of record.experimental) {
        expect(exp.status, `实验入口 ${exp.entry} 恒为候选`).toBe('candidate')
        expect(exp.releasedAt).toBeUndefined()
      }
    }
  })

  it('#792 设置跳转和目标页轻提示直接登记在稳定面，包含双端消费与宿主证据', () => {
    const entry = ADDON_API_ENTRIES.find((item) => item.id === 'page-settings-navigation')
    expect(entry).toMatchObject({
      group: 'page-sdk', layer: 'stable-candidate', endpoints: ['editor-page', 'settings-page'],
      signatures: [{ module: 'src/shared/addonSettingsContextApi.ts', symbols: ['AddonSettingsNavigationFacet', 'AddonSettingsToast'] }],
      introduced: '#792',
    })
    expect(entry?.verification).toEqual(expect.arrayContaining([
      'test/addonApi/publicApiConsumer.ts', 'test/browser/addonSettingsContext.mjs', 'test/integration/suite/addonT02Cases.ts',
    ]))
  })

  it('#799 自绘控件仅设置页提供，四个工厂、更新与释放都进入公开契约', () => {
    const entry = ADDON_API_ENTRIES.find(item => item.id === 'page-settings-controls')
    expect(entry).toMatchObject({
      group: 'page-sdk', layer: 'stable-candidate', endpoints: ['settings-page'], introduced: '#799',
      signatures: [{ module: 'src/shared/addonSettingsUi.ts', symbols: expect.arrayContaining([
        'AddonSettingsControlsFacet', 'AddonSettingsControl', 'AddonSettingStatus', 'AddonResourceItem',
        'AddonExpandableSetting', 'AddonExpandableControl', 'AddonPermissionItem',
      ]) }],
    })
    expect(entry?.verification).toEqual(expect.arrayContaining([
      'test/addonApi/publicApiConsumer.ts', 'test/browser/addonSettingsContext.mjs', 'test/integration/suite/addonT02Cases.ts',
    ]))
  })

  it('#801 外部工具只提供登记、状态与设置页配置，不暴露执行入口', () => {
    expect(ADDON_API_ENTRIES.find(entry => entry.id === 'tool-paths')).toMatchObject({
      group: 'settings', layer: 'stable-candidate', endpoints: ['host', 'settings-page'], introduced: '#801',
      signatures: [
        { module: 'src/shared/addonTools.ts', symbols: ['AddonToolManager', 'AddonToolState'] },
        { module: 'src/shared/addonSettingsUi.ts', symbols: ['AddonToolResourceItem'] },
      ],
    })
  })

  it('#582 页面语言已随 1.3.0 发行落账（双页面稳定面）', () => {
    const entry = ADDON_API_ENTRIES.find((item) => item.id === 'page-locale')
    expect(entry).toMatchObject({
      group: 'page-sdk', layer: 'stable-candidate',
      endpoints: ['editor-page', 'settings-page'],
      signatures: [{ module: 'src/shared/addonPage.ts', symbols: ['AddonLocaleFacet'] }],
      introduced: '#582',
    })
    expect(entry?.semantics.localization).toContain('general.language')
    expect(entry?.semantics.lifecycle).toContain('不立即回放')
    expect(entry?.verification).toEqual(expect.arrayContaining([
      'test/unit/addonPageLocale.test.ts', 'test/addonApi/publicApiConsumer.ts',
      'test/browser/addonSettingsContext.mjs', 'test/integration/suite/addonT02Cases.ts',
    ]))
    expect(ADDON_API_RELEASES.some((release) => release.version === '1.3.0' && release.summary.includes('#582'))).toBe(true)
  })

  it('实验入口 cm6 在案且与实验条目互相咬合', () => {
    const expEntries = ADDON_API_RELEASES.flatMap((r) => r.experimental.map((e) => e.entry))
    expect(expEntries).toEqual(expect.arrayContaining(['cm6', 'headingFold', 'viewIdentity', 'syntax', 'hostSettings']))
    const experimentalLayer = ADDON_API_ENTRIES.filter((entry) => entry.layer === 'experimental')
    expect(experimentalLayer.length).toBeGreaterThan(0)
    for (const entry of experimentalLayer) {
      const registration = ADDON_API_EXPERIMENTS.find(row => row.entry === entry.experimentalEntry)
      expect(registration?.apiId).toBe(entry.id)
      if (registration?.firstShipment.kind === 'pending') expect(expEntries).not.toContain(entry.experimentalEntry)
    }
    // 历史兼容表全部保留；新实验只登记生命周期，不向旧版本回填。
    for (const entry of expEntries) expect(ADDON_API_EXPERIMENTS.some(row => row.entry === entry)).toBe(true)
    expect(ADDON_API_EXPERIMENTS.find(row => row.entry === 'suggestionPreview')?.apiId)
      .toBe('suggestion-preview-experimental')
    expect(ADDON_API_EXPERIMENTS.find(row => row.entry === 'suggestionLayout')?.apiId)
      .toBe('suggestion-layout-experimental')
    expect(ADDON_API_EXPERIMENTS.find(row => row.entry === 'suggestionRender')?.apiId)
      .toBe('suggestion-render-experimental')
  })

  it('旧五项保留实验兼容条目，转正目标是各自的稳定签名；联想实验不跟着转正', () => {
    const facets = {
      cm6: 'AddonCm6Runtime', headingFold: 'AddonHeadingFoldFacet', viewIdentity: 'AddonViewIdentityFacet',
      syntax: 'AddonSyntaxFacet', hostSettings: 'AddonHostSettingsFacet',
    }
    for (const [entry, symbol] of Object.entries(facets)) {
      const row = ADDON_API_EXPERIMENTS.find(e => e.entry === entry)!
      const decision = row.decisions.at(-1)
      expect(decision).toMatchObject({
        kind: 'promote', decidedAt: '2026-12-16', targetHostVersion: '1.23.0', targetVersion: '1.11.0',
      })
      if (decision?.kind !== 'promote') throw new Error(entry)
      const stable = ADDON_API_ENTRIES.find(e => e.id === decision.stableApiId)
      expect(stable).toMatchObject({ group: 'page-sdk', layer: 'stable-candidate', endpoints: ['editor-page'] })
      expect(stable?.signatures.flatMap(s => s.symbols)).toContain(symbol)
      expect(row.apiId).not.toBe(stable?.id)
    }
    for (const name of ['suggestionPreview', 'suggestionRender', 'suggestionLayout']) {
      expect(ADDON_API_EXPERIMENTS.find(e => e.entry === name)?.decisions).toEqual([])
    }
  })

  it('候选携带发布日期被拒绝（未发行不伪造历史）', () => {
    const releases: AddonApiReleaseRecord[] = [
      { ...ADDON_API_RELEASES[0], releasedAt: '2026-10-08' },
    ]
    const problems = validateAddonApiCatalog(ADDON_API_GROUPS, ADDON_API_ENTRIES, releases)
    expect(problems.some((p) => p.includes('不得携带发布日期'))).toBe(true)
  })

  it('已发布状态缺日期或日期格式非法被拒绝', () => {
    const noDate: AddonApiReleaseRecord[] = [{ ...ADDON_API_RELEASES[0], status: 'released' }]
    expect(
      validateAddonApiCatalog(ADDON_API_GROUPS, ADDON_API_ENTRIES, noDate).some((p) => p.includes('必须携带实际发布日期')),
    ).toBe(true)
    const badDate: AddonApiReleaseRecord[] = [{ ...ADDON_API_RELEASES[0], status: 'released', releasedAt: '2026/10/08' }]
    expect(
      validateAddonApiCatalog(ADDON_API_GROUPS, ADDON_API_ENTRIES, badDate).some((p) => p.includes('YYYY-MM-DD')),
    ).toBe(true)
  })

  it('弃用对象只接受稳定条目，逐项校验替代方案、对象唯一及生效公告', () => {
    const candidate: AddonApiReleaseRecord = {
      status: 'candidate', version: '9.0.0', summary: '待发行', experimental: [],
      removalPolicy: '5-days',
      deprecations: [{ target: 'unknown', replacement: ' ' }, { target: 'cm6-experimental', replacement: '其他' }],
      removals: ['themes-register#CODEX_THEME_ID', 'themes-register#CODEX_THEME_ID'],
    }
    const errors = validateAddonApiCatalog(ADDON_API_GROUPS, ADDON_API_ENTRIES, [...ADDON_API_RELEASES, candidate])
    for (const expected of ['unknown', 'cm6-experimental', '替代方案', '重复', '生效公告']) {
      expect(errors.join('；')).toContain(expected)
    }
  })

  it('实验条目缺 experimentalEntry、稳定条目携带 experimentalEntry 均被拒绝', () => {
    const broken = ADDON_API_ENTRIES.map((entry) =>
      entry.layer === 'experimental' ? { ...entry, experimentalEntry: undefined } : entry,
    )
    expect(
      validateAddonApiCatalog(ADDON_API_GROUPS, broken, ADDON_API_RELEASES).some((p) => p.includes('缺 experimentalEntry')),
    ).toBe(true)
    const polluted = ADDON_API_ENTRIES.map((entry) =>
      entry.layer === 'stable-candidate' ? { ...entry, experimentalEntry: 'cm6' } : entry,
    )
    expect(
      validateAddonApiCatalog(ADDON_API_GROUPS, polluted, ADDON_API_RELEASES).some((p) => p.includes('不应携带 experimentalEntry')),
    ).toBe(true)
  })

  it('未知分组、重复条目 ID、越界签名源与空分组被拒绝', () => {
    // 故意构造运行时非法数据测校验器——经 unknown 断言绕过编译期类型约束
    const groups: AddonApiGroup[] = [
      ...ADDON_API_GROUPS,
      { id: 'extra', title: '越界组', scope: 'x', order: 99 } as unknown as AddonApiGroup,
    ]
    expect(
      validateAddonApiCatalog(groups, ADDON_API_ENTRIES, ADDON_API_RELEASES).some((p) => p.includes('没有条目')),
    ).toBe(true)

    const dupEntries: AddonApiEntry[] = [...ADDON_API_ENTRIES, { ...ADDON_API_ENTRIES[0] }]
    expect(
      validateAddonApiCatalog(ADDON_API_GROUPS, dupEntries, ADDON_API_RELEASES).some((p) => p.includes('条目 ID 重复')),
    ).toBe(true)

    const strayEntries: AddonApiEntry[] = ADDON_API_ENTRIES.map((entry, index) =>
      index === 0
        ? { ...entry, signatures: [{ module: 'src/webview/liveInstance.ts', symbols: ['LiveInstance'] }] }
        : entry,
    )
    expect(
      validateAddonApiCatalog(ADDON_API_GROUPS, strayEntries, ADDON_API_RELEASES).some((p) => p.includes('签名源模块越界')),
    ).toBe(true)
  })
})

describe('addonApiRefGen 生成器纯函数', () => {
  const signatures = new Map([
    ['src/shared/addonIdentity.ts', new Map([['ADDON_MANIFEST_FIELD', "export const ADDON_MANIFEST_FIELD = 'vsidianAddon'"]])],
  ])
  const sampleEntries: AddonApiEntry[] = [
    {
      id: 'manifest-declaration',
      group: 'discovery',
      title: '私有身份声明',
      layer: 'stable-candidate',
      endpoints: ['host'],
      signatures: [{ module: 'src/shared/addonIdentity.ts', symbols: ['ADDON_MANIFEST_FIELD'] }],
      purpose: '声明身份。',
      semantics: { errors: '四种拒绝' },
      verification: ['test/unit/addonIdentity.test.ts'],
      introduced: '#350（T01）',
    },
    {
      id: 'cm6-experimental',
      group: 'page-sdk',
      title: '实验入口',
      layer: 'experimental',
      experimentalEntry: 'cm6',
      endpoints: ['editor-page'],
      signatures: [{ module: 'src/shared/addonPage.ts', symbols: ['AddonCm6Runtime'] }],
      purpose: '共享运行时。',
      semantics: {},
      verification: ['test/unit/addonPageLoader.test.ts'],
      introduced: '#351（T02）',
    },
  ]
  const sampleGroups: AddonApiGroup[] = [
    { id: 'discovery', title: '发现与安装', scope: '宿主发现', order: 1 },
    { id: 'page-sdk', title: '页面 SDK', scope: '页面装载', order: 2 },
  ]
  const sampleReleases: AddonApiReleaseRecord[] = [
    {
      version: '1.0.0',
      status: 'candidate',
      summary: '首个候选。',
      experimental: [{ entry: 'cm6', version: '1.0.0', status: 'candidate', note: '共享运行时' }],
    },
  ]

  it('生成参考随台账公布稳定规则生效版、逐对象弃用与替代方案、移除记录', () => {
    const releases: AddonApiReleaseRecord[] = [
      { status: 'released', version: '1.11.0', releasedAt: '2026-01-01', summary: 'fixture', experimental: [],
        removalPolicy: '5-days', deprecations: [{ target: 'manifest-declaration', replacement: '改用新清单' }] },
      { status: 'removed', version: '2.0.0', releasedAt: '2026-01-31', summary: 'fixture', experimental: [],
        removals: ['manifest-declaration'] },
    ]
    const md = buildApiReferenceMarkdown(
      { groups: sampleGroups, entries: sampleEntries, releases, removalRule: '移除规则正文' }, signatures,
    )
    expect(md).toMatch(/1\.11\.0.*5 天.*弃用.*manifest-declaration.*改用新清单/)
    expect(md).toMatch(/2\.0\.0.*移除.*manifest-declaration/)
  })

  it('渲染含诚实声明、六组骨架、条目锚点、签名代码块与台账', () => {
    const md = buildApiReferenceMarkdown(
      { groups: sampleGroups, entries: sampleEntries, releases: sampleReleases, removalRule: '移除规则正文' },
      signatures,
    )
    expect(md).toContain('候选状态，尚未对外发布')
    expect(md).toContain('## 1. 发现与安装')
    expect(md).toContain('### `manifest-declaration` 私有身份声明')
    expect(md).toContain('(#manifest-declaration)')
    expect(md).toContain('```ts')
    expect(md).toContain("export const ADDON_MANIFEST_FIELD = 'vsidianAddon'")
    expect(md).toContain('| 1.0.0 | 候选（未发行） | —（未发行不携带日期）')
    expect(md).toContain('| `cm6` | 1.0.0 | 候选（未发行）')
    expect(md).toContain('移除规则正文')
    expect(md).toContain('实验入口兼容清单')
    expect(md).toContain('`test/unit/addonIdentity.test.ts`')
  })

  it('#582 已有发行记录时不把新条目误标为 1.0.0 来源或全部未发行', () => {
    const md = buildApiReferenceMarkdown({
      groups: sampleGroups, entries: sampleEntries, removalRule: '规则',
      releases: [...sampleReleases, {
        version: '1.2.0', status: 'released', releasedAt: '2026-10-18',
        summary: '已发行的能力。', experimental: [],
      }],
    }, signatures)
    expect(md).toContain('稳定 API 已有实际发行')
    expect(md).toContain('开发中的新增能力仍未发行')
    expect(md).toContain('稳定 API 面（发行状态见台账与条目说明）')
    expect(md).not.toContain('随 1.0.0 候选冻结')
    expect(md).not.toContain('尚未发行任何稳定 API')
    expect(md).not.toContain('当前所有条目与版本均为')
  })

  it('实验条目渲染清单声明名与兼容边界提示', () => {
    const md = buildApiReferenceMarkdown(
      { groups: sampleGroups, entries: sampleEntries, releases: sampleReleases, removalRule: '规则' },
      signatures,
    )
    expect(md).toContain('**实验入口**：清单 `experimental` 声明名 `cm6`')
    expect(md).toContain('实验入口（不随稳定 API 弃用期限承诺）')
  })

  it('声明提取：含紧邻前导注释、declare module 内缩进对齐、缺失符号不出现', () => {
    const dts = [
      "declare module 'vsidian-addon-sdk' {",
      '  /** 登记工厂 */',
      '  export function defineAddonPage(',
      '    addonId: string,',
      '    factory: () => void,',
      '  ): void',
      '  export function currentSdk(): unknown',
      '}',
    ].join('\n')
    const found = extractSymbolDeclarations(dts, 'x.d.ts', ['defineAddonPage', 'not-exist'])
    expect([...found.keys()].sort()).toEqual(['defineAddonPage'])
    expect([...found.values()][0]).toBe(
      ['/** 登记工厂 */', 'export function defineAddonPage(', '  addonId: string,', '  factory: () => void,', '): void'].join(
        '\n',
      ),
    )
  })
})
