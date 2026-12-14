// 历史 CSS 契约兼容检查器契约测试（#134，node --test，与 release.test.mjs 同
// 先例）：钉住「独立历史基线 vs 候选清单」比较、弃用期限校验、发布数据解析
// 与**反规避负向场景**——模拟候选树剥离（删实现/清单/旧测试）后检查器仍须
// 失败。这是 #134 的标志性要求：候选分支删掉自身测试不能消除历史约束。
import assert from 'node:assert/strict'
import test from 'node:test'
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import {
  parseChangelogReleases,
  parseCombinedChangelogReleases,
  readCandidateChangelogs,
  readTagChangelogs,
  assembleTrustedReleases,
  parseSelectorMapRows,
  normalizeRowKey,
  compareSemver,
  releasedMinorsAfter,
  daysBetween,
  extractLifecycleVersion,
  compareEntries,
  extractClassTokens,
  targetCompatible,
  validateLifecycle,
  checkAliasBridge,
  verifyBaselineRows,
  checkGuardManifest,
  runStyleContractCheck,
  parseGitTagLines,
  readGitTags,
  GIT_TAG_REF_FORMAT,
} from '../../scripts/styleContractCheck.mjs'

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const BASELINE_PATH = path.join(REPO_ROOT, 'test/style-contract/baseline-v0.4.0.json')
const BASELINE = JSON.parse(readFileSync(BASELINE_PATH, 'utf8'))

const CTX = { candidateVersion: '0.4.0', baselineLabel: 'v0.4.0 (75c3df7)' }

function failureCodes(failures) {
  return failures.map((f) => f.code)
}

function byId(entries, id) {
  return entries.find((e) => e.id === id)
}

// ---------------------------------------------------------------------------
// 1. 发布数据解析（CHANGELOG 版本段 / git tag 快照交叉）
// ---------------------------------------------------------------------------

test('parseChangelogReleases：版本段日期解析，Unreleased 跳过', () => {
  const md = [
    '# Changelog',
    '',
    '## Unreleased',
    '',
    '- 内部条目',
    '',
    '## 0.4.0 - 2026-09-27',
    '',
    '## 0.3.0 - 2026-09-26',
    '',
    '## 0.2.0 - 2026-09-26',
    '',
    '## 0.1.0 - 2026-09-25',
    '',
  ].join('\n')
  const releases = parseChangelogReleases(md)
  assert.deepEqual(Object.keys(releases), ['0.4.0', '0.3.0', '0.2.0', '0.1.0'])
  assert.equal(releases['0.4.0'].date, '2026-09-27')
  assert.equal(releases['0.1.0'].date, '2026-09-25')
  assert.equal('Unreleased' in releases, false)
})

test('parseChangelogReleases：日期格式非法时失败（不静默通过）', () => {
  const md = '## 0.2.0 - 不存在的日期\n'
  assert.throws(() => parseChangelogReleases(md), /0\.2\.0/)
})

test('真实 CHANGELOG（含可选 CHANGELOG-HISTORY.md 联合解析）与基线固化快照一致', () => {
  const { primary, history } = readCandidateChangelogs(REPO_ROOT)
  const { releases, duplicates } = parseCombinedChangelogReleases(primary, history)
  assert.deepEqual(duplicates, [], '主日志与历史归档不得存在重复版本')
  for (const [version, snap] of Object.entries(BASELINE.releases)) {
    assert.equal(releases[version]?.date, snap.date, `${version} 的 CHANGELOG 日期应与基线固化快照一致`)
  }
})

test('parseCombinedChangelogReleases：双文件联合解析并拦截跨文件/单文件重复版本', () => {
  const primary = [
    '# Changelog',
    '',
    '## Unreleased - 开发中',
    '',
    '## 0.4.0 - 2026-09-27',
    '',
    '- 0.4.0 正文',
    '',
    '## 0.3.0 - 2026-09-26',
    '',
    '- 0.3.0 正文',
  ].join('\n')
  const history = [
    '# Changelog History',
    '',
    '## 0.2.0 - 2026-09-26',
    '',
    '- 0.2.0 正文',
    '',
    '## 0.1.0 - 2026-09-25',
    '',
    '- 0.1.0 正文',
  ].join('\n')
  const ok = parseCombinedChangelogReleases(primary, history)
  assert.deepEqual(ok.duplicates, [])
  assert.deepEqual(Object.keys(ok.releases).sort(compareSemver), ['0.1.0', '0.2.0', '0.3.0', '0.4.0'])
  assert.equal(ok.primaryCount, 2)
  assert.equal(ok.historyCount, 2)

  // 跨文件重复 0.3.0
  const crossDup = parseCombinedChangelogReleases(primary, `## 0.3.0 - 2026-09-26\n\n- 重复\n\n${history}`)
  assert.ok(crossDup.duplicates.some((d) => d.version === '0.3.0' && d.files.includes('CHANGELOG.md') && d.files.includes('CHANGELOG-HISTORY.md')))

  // 单文件内部重复 0.2.0
  const intraDup = parseCombinedChangelogReleases(primary, `${history}\n\n## 0.2.0 - 2026-09-26\n\n- 再来一遍`)
  assert.ok(intraDup.duplicates.some((d) => d.version === '0.2.0'))
})

test('assembleTrustedReleases：双文件联合校验覆盖归档通过、归档篡改、跨文件重复、删除归档与 tag 时点已归档回退', () => {
  const miniBaseline = {
    meta: { baselineVersion: '0.2.0', sourceSha: '75c3df79074bdeaec0f02a38d40124f0cd66f857' },
    releases: {
      '0.2.0': { date: '2026-09-26', tag: 'v0.2.0', sha: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' },
      '0.1.0': { date: '2026-09-25', tag: 'v0.1.0', sha: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' },
    },
  }
  const gitTags = {
    'v0.2.0': 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    'v0.1.0': 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
  }
  const snapV020 = '# Changelog\n\n## 0.2.0 - 2026-09-26\n\n- 初始 0.2.0 特性\n\n## 0.1.0 - 2026-09-25\n\n- 首个公开版本\n'
  const snapV010 = '# Changelog\n\n## 0.1.0 - 2026-09-25\n\n- 首个公开版本\n'

  const primary = [
    '# Changelog',
    '',
    '## Unreleased - 开发中',
    '',
    '## 0.2.0 - 2026-09-26',
    '',
    '- 初始 0.2.0 特性',
    '',
    '<!-- 历史版本归档入口 -->',
    '更早版本的完整变更记录已归档至 [CHANGELOG-HISTORY.md](https://github.com/ONEGAYI/vsidian/blob/main/CHANGELOG-HISTORY.md)。',
  ].join('\n')
  const history = '# Changelog History\n\n## 0.1.0 - 2026-09-25\n\n- 首个公开版本\n'

  // 1) 正向：0.1.0 原样搬入 CHANGELOG-HISTORY.md，对比 tag 快照零失败
  const ok = assembleTrustedReleases(miniBaseline, primary, gitTags, { 'v0.2.0': snapV020, 'v0.1.0': snapV010 }, history)
  assert.deepEqual(ok.failures, [], JSON.stringify(ok.failures))
  assert.equal(ok.trusted['0.1.0']?.date, '2026-09-25')

  // 2) 正向：tag 时点该版本已位于 CHANGELOG-HISTORY.md（双文件快照回退）
  const tagArchivedSnap = { primary: '# Changelog\n\n## 0.3.0 - 2026-10-01\n\n- 0.3.0\n', history }
  const okFallback = assembleTrustedReleases(miniBaseline, primary, gitTags, { 'v0.2.0': snapV020, 'v0.1.0': tagArchivedSnap }, history)
  assert.deepEqual(okFallback.failures, [], JSON.stringify(okFallback.failures))

  // 3) 负向：搬入 CHANGELOG-HISTORY.md 后哪怕仅改动一个非空白字符也报 changelog-section-mutated
  const mutatedHistory = history.replace('首个公开版本', '首个正式版本')
  const mutated = assembleTrustedReleases(miniBaseline, primary, gitTags, { 'v0.2.0': snapV020, 'v0.1.0': snapV010 }, mutatedHistory)
  assert.ok(mutated.failures.some((f) => f.code === 'changelog-section-mutated' && f.entry === '0.1.0'), JSON.stringify(failureCodes(mutated.failures)))

  // 4) 负向：同一版本同时出现在两文件中报 changelog-duplicate-version
  const dupPrimary = `${primary}\n\n## 0.1.0 - 2026-09-25\n\n- 首个公开版本\n`
  const dup = assembleTrustedReleases(miniBaseline, dupPrimary, gitTags, { 'v0.2.0': snapV020, 'v0.1.0': snapV010 }, history)
  assert.ok(dup.failures.some((f) => f.code === 'changelog-duplicate-version' && f.entry === '0.1.0'), JSON.stringify(failureCodes(dup.failures)))

  // 5) 负向：从归档文件删除基线固化版本（两文件均消失）报 changelog-release-missing
  const missing = assembleTrustedReleases(miniBaseline, primary, gitTags, { 'v0.2.0': snapV020, 'v0.1.0': snapV010 }, '# Changelog History\n')
  assert.ok(missing.failures.some((f) => f.code === 'changelog-release-missing' && f.entry === '0.1.0'), JSON.stringify(failureCodes(missing.failures)))

  // 6) 负向：篡改归档文件日期报 changelog-date-mismatch
  const wrongDateHistory = history.replace('2026-09-25', '2026-08-01')
  const wrongDate = assembleTrustedReleases(miniBaseline, primary, gitTags, { 'v0.2.0': snapV020, 'v0.1.0': snapV010 }, wrongDateHistory)
  assert.ok(wrongDate.failures.some((f) => f.code === 'changelog-date-mismatch' && f.entry === '0.1.0'), JSON.stringify(failureCodes(wrongDate.failures)))
})

test('readTagChangelogs：真实临时仓库按 tag 读取 CHANGELOG.md 与可选 CHANGELOG-HISTORY.md', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'vsidian-tag-cl-'))
  try {
    const git = (args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
    git(['init', '--quiet'])
    writeFileSync(path.join(dir, 'CHANGELOG.md'), '# Changelog\n\n## 0.1.0 - 2026-09-25\n\n- init\n')
    git(['add', '.'])
    git(['-c', 'user.email=t@t.local', '-c', 'user.name=t', 'commit', '--quiet', '-m', 'v0.1.0'])
    git(['tag', 'v0.1.0'])

    writeFileSync(path.join(dir, 'CHANGELOG.md'), '# Changelog\n\n## 0.2.0 - 2026-10-01\n\n- next\n')
    writeFileSync(path.join(dir, 'CHANGELOG-HISTORY.md'), '# Changelog History\n\n## 0.1.0 - 2026-09-25\n\n- init\n')
    git(['add', '.'])
    git(['-c', 'user.email=t@t.local', '-c', 'user.name=t', 'commit', '--quiet', '-m', 'v0.2.0'])
    git(['tag', 'v0.2.0'])

    const s1 = readTagChangelogs(dir, 'v0.1.0')
    assert.ok(s1 && s1.primary.includes('0.1.0') && s1.history === null)
    const s2 = readTagChangelogs(dir, 'v0.2.0')
    assert.ok(s2 && s2.primary.includes('0.2.0') && s2.history.includes('0.1.0'))
    assert.equal(readTagChangelogs(dir, 'v9.9.9'), null)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

// ---------------------------------------------------------------------------
// 2. v0.4.0 映射表主键提取（--verify-baseline 的解析器）
// ---------------------------------------------------------------------------

test('normalizeRowKey：去反引号/删除线/括号注释', () => {
  assert.equal(normalizeRowKey('`.vsidian-heading-line-{1..6}`（挂在 `.cm-line` 行元素上）'), '.vsidian-heading-line-{1..6}')
  assert.equal(normalizeRowKey('~~`--vsidian-heading-accent`~~'), '--vsidian-heading-accent')
  assert.equal(normalizeRowKey('| `.vsidian-view-live` '), '.vsidian-view-live')
})

test('parseSelectorMapRows：跳过表头与分隔行，只取主键列', () => {
  const md = [
    '## 容器与视图入口',
    '',
    '| 本项目稳定类名 | 本项目用途 |',
    '| --- | --- | --- |',
    '| `.vsidian-view-live` | 容器 |',
    '| `.vsidian-view-reading` | 容器 |',
    '',
    '## 公开 CSS 变量',
    '',
    '| 变量 | 默认值 |',
    '| --- | --- |',
    '| `--vsidian-table-background` | 值 |',
  ].join('\n')
  const rows = parseSelectorMapRows(md)
  assert.deepEqual(rows.map((r) => r.key), [
    '.vsidian-view-live',
    '.vsidian-view-reading',
    '--vsidian-table-background',
  ])
})

test('parseSelectorMapRows：v0.4.0 真实映射表提取 89 个主键且与基线 sourceRow 集合一致', () => {
  const mapMd = execFileSync('git', ['show', `${BASELINE.meta.sourceSha}:docs/design/obsidian-selector-map.md`], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  })
  const rows = parseSelectorMapRows(mapMd)
  assert.equal(rows.length, 89, 'v0.4.0 映射表主键数应为 89（生成基线时的冻结值）')
  const failures = verifyBaselineRows(BASELINE, rows)
  assert.deepEqual(failures, [], '基线 sourceRow 集合应与 v0.4.0 tag 内容逐项一致')
})

test('verifyBaselineRows：候选改动基线（删一条 sourceRow）被 git 锚定复验抓住', () => {
  const mapMd = execFileSync('git', ['show', `${BASELINE.meta.sourceSha}:docs/design/obsidian-selector-map.md`], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  })
  const rows = parseSelectorMapRows(mapMd)
  // 模拟候选分支改基线文件：抹去一条 sourceRow 对照（假装该入口从未承诺）
  const tampered = JSON.parse(JSON.stringify(BASELINE))
  const victim = tampered.sourceRows.findIndex((r) => r.key.includes('vsidian-heading-line'))
  tampered.sourceRows.splice(victim, 1)
  const failures = verifyBaselineRows(tampered, rows)
  assert.ok(failures.some((f) => f.code === 'baseline-row-extra'), '应报 baseline-row-extra（历史表有行而基线丢项）：' + JSON.stringify(failureCodes(failures)))
})

test('G02：保留历史行 key 不能掩盖条目、字段、映射或保护清单的删改', () => {
  const md = execFileSync('git', ['show', `${BASELINE.meta.sourceSha}:docs/design/obsidian-selector-map.md`], { cwd: REPO_ROOT, encoding: 'utf8' })
  const rows = parseSelectorMapRows(md)
  const mutations = [
    (b) => {
      b.entries = b.entries.filter((e) => e.id !== 'live-heading-line')
      for (const row of b.sourceRows) row.ids = row.ids?.filter((id) => id !== 'live-heading-line')
    },
    (b) => { b.entries.find((e) => e.id === 'live-heading-line').views = [] },
    (b) => { b.entryComparisonExemptions.push('live-heading-line') },
    (b) => { b.guardManifest.requiredFiles = [] },
    (b) => { b.legacySnippetCases = [] },
  ]
  for (const mutate of mutations) {
    const tampered = structuredClone(BASELINE)
    mutate(tampered)
    assert.ok(verifyBaselineRows(tampered, rows).some((f) => f.code === 'baseline-structure-mismatch'))
  }
})

test('G02：结构冻结不禁止合法追加发布记录与来源说明', () => {
  const md = execFileSync('git', ['show', `${BASELINE.meta.sourceSha}:docs/design/obsidian-selector-map.md`], { cwd: REPO_ROOT, encoding: 'utf8' })
  const appended = structuredClone(BASELINE)
  appended.releases['9.9.9'] = { date: '2026-11-16', tag: 'fixture/v9.9.9', sha: 'fixture-only' }
  appended.meta.provenance.push('测试追加说明；发布记录仍由独立发布记录检查核对')
  assert.deepEqual(verifyBaselineRows(appended, parseSelectorMapRows(md)), [])
})

// ---------------------------------------------------------------------------
// 3. 版本跨度与天数计算
// ---------------------------------------------------------------------------

test('compareSemver：次版本排序', () => {
  assert.equal(compareSemver('0.2.0', '0.3.0') < 0, true)
  assert.equal(compareSemver('0.10.0', '0.9.0') > 0, true)
  assert.equal(compareSemver('0.2.1', '0.2.1'), 0)
})

test('releasedMinorsAfter：补丁不计次版本、未发布版本不算', () => {
  const releases = {
    '0.2.0': { date: '2026-08-01' },
    '0.2.1': { date: '2026-08-02' },
    '0.2.2': { date: '2026-08-03' },
    '0.3.0': { date: '2026-08-15' },
    '0.4.0': { date: '2026-09-01' },
  }
  // 0.2.x 弃用：后续已发布次版本 = 0.3.0、0.4.0（0.2.1/0.2.2 是补丁，不计）
  assert.deepEqual(releasedMinorsAfter(releases, '0.2.0'), ['0.3.0', '0.4.0'])
  // 跳版本伪造：弃用后只有 0.3.0 一个次版本
  assert.deepEqual(releasedMinorsAfter({ '0.2.0': { date: '2026-08-01' }, '0.3.0': { date: '2026-08-15' } }, '0.2.0'), ['0.3.0'])
})

test('daysBetween：29/30 天边界', () => {
  assert.equal(daysBetween('2026-08-01', '2026-08-31'), 30)
  assert.equal(daysBetween('2026-08-01', '2026-08-30'), 29)
  assert.equal(daysBetween('2026-08-01', '2026-08-01'), 0)
})

test('extractLifecycleVersion：自由文本提取 semver', () => {
  assert.equal(extractLifecycleVersion('v0.2.0 起弃用；替代写法见 X'), '0.2.0')
  assert.equal(extractLifecycleVersion('0.2.1（2026-09-01 发布）'), '0.2.1')
  assert.equal(extractLifecycleVersion('v0.4.x 周期内移除'), '0.4.0')
  assert.equal(extractLifecycleVersion('无版本号的弃用声明'), null)
})

// ---------------------------------------------------------------------------
// 4. 契约比较（compareEntries）
// ---------------------------------------------------------------------------

function baselineEntry(overrides = {}) {
  return {
    id: 'live-heading-line',
    sourceKey: '.vsidian-heading-line-{1..6}',
    domain: 'content',
    kind: 'selector',
    target: '.vsidian-heading-line-{1..6}',
    views: ['live'],
    obsidianSupport: 'direct',
    aliasTargets: ['HyperMD-header-{1..6}'],
    introduced: '#5（2026-09-23）',
    ...overrides,
  }
}

test('compareEntries：候选删除清单条目即失败（独立于候选自身测试）', () => {
  const candidate = [baselineEntry()] // 基线两条，候选只剩一条
  const failures = compareEntries([baselineEntry(), baselineEntry({ id: 'inline-strong', sourceKey: '.vsidian-strong', target: '.vsidian-strong', aliasTargets: ['cm-strong'] })], candidate, CTX)
  assert.deepEqual(failureCodes(failures), ['entry-missing'])
  const f = failures[0]
  assert.equal(f.entry, 'inline-strong')
  // 工单要求的失败四元组：入口、历史来源、候选版本、证据
  assert.ok(f.source.includes('v0.4.0'), '失败报告须含历史来源')
  assert.equal(f.candidateVersion, '0.4.0')
  assert.ok(f.evidence.length > 0, '失败报告须含证据')
})

test('compareEntries：已移除（removed）的基线条目同样不得从清单消失', () => {
  const removed = baselineEntry({ id: 'var-heading-accent', kind: 'variable', target: '--vsidian-heading-accent（已移除）', views: [], obsidianSupport: 'none', aliasTargets: undefined, removed: 'v0.2.x 周期内随 #55（2026-09-25）移除' })
  const failures = compareEntries([removed], [], CTX)
  assert.deepEqual(failureCodes(failures), ['entry-missing'])
})

test('compareEntries：target 改名视同删除', () => {
  const candidate = [baselineEntry({ target: '.vsidian-heading-row-{1..6}' })]
  const failures = compareEntries([baselineEntry()], candidate, CTX)
  assert.deepEqual(failureCodes(failures), ['entry-target-changed'])
})

test('compareEntries：support 降级失败，升级通过', () => {
  // 隔离测 support：降级候选保留 aliasTargets（否则同时触发 alias-retracted）
  const downgraded = [baselineEntry({ obsidianSupport: 'semantic' })]
  assert.deepEqual(failureCodes(compareEntries([baselineEntry()], downgraded, CTX)), ['support-downgraded'])
  const upgraded = [baselineEntry({ obsidianSupport: 'direct' })]
  assert.deepEqual(compareEntries([baselineEntry({ obsidianSupport: 'semantic', aliasTargets: undefined })], upgraded, CTX), [])
})

test('compareEntries：views 收回失败，扩展通过', () => {
  const shrunk = [baselineEntry({ views: [] })]
  assert.deepEqual(failureCodes(compareEntries([baselineEntry()], shrunk, CTX)), ['views-shrunk'])
  const extended = [baselineEntry({ views: ['live', 'reading'] })]
  assert.deepEqual(compareEntries([baselineEntry()], extended, CTX), [])
})

test('compareEntries：aliasTargets 收回 Obsidian 原名承诺即失败', () => {
  const retracted = [baselineEntry({ aliasTargets: undefined })]
  const failures = compareEntries([baselineEntry()], retracted, CTX)
  // 族形态 {1..6} 展开为 6 个实名，逐个报告收回
  assert.ok(failures.length >= 6 && failures.every((f) => f.code === 'alias-retracted'), JSON.stringify(failureCodes(failures)))
})

test('compareEntries：kind/domain 变化失败；候选新增条目不受限', () => {
  const changed = [baselineEntry({ kind: 'variable' })]
  assert.deepEqual(failureCodes(compareEntries([baselineEntry()], changed, CTX)), ['kind-changed'])
  const added = [baselineEntry(), baselineEntry({ id: 'new-entry', sourceKey: null, target: '.vsidian-new' })]
  assert.deepEqual(compareEntries([baselineEntry()], added, CTX), [])
})

test('compareEntries：chrome 域条目（#133 界面域清单）自动纳入同一规则，不写死 content 域', () => {
  const chromeEntry = baselineEntry({
    id: 'chrome-toolbar', sourceKey: '.vsidian-toolbar', domain: 'chrome', target: '.vsidian-toolbar', views: [], aliasTargets: undefined,
  })
  // 基线含 chrome 条目而候选删除 → 同样 entry-missing（#133 落地后自动受保护）
  assert.deepEqual(failureCodes(compareEntries([chromeEntry], [], CTX)), ['entry-missing'])
  // 候选保留则通过
  assert.deepEqual(compareEntries([chromeEntry], [{ ...chromeEntry }], CTX), [])
})

// ---------------------------------------------------------------------------
// 4b. target 类名 token 兼容判定（#133 数据修正形态；合并 #133 时引入）
// ---------------------------------------------------------------------------

test('extractClassTokens：只提点前缀完整词，无点简写与中文注释不参与', () => {
  assert.deepEqual([...extractClassTokens('.vsidian-outline-slider-dot（+ .vsidian-outline-slider-active / -filled）')].sort(),
    ['.vsidian-outline-slider-active', '.vsidian-outline-slider-dot'])
  assert.deepEqual([...extractClassTokens('.vsidian-mode-toggle（已移除）')], ['.vsidian-mode-toggle'])
  assert.deepEqual([...extractClassTokens('--vsidian-heading-color-1')], [])
})

test('targetCompatible：基线类名 token 只增不减的括注扩展放行，消失/替换仍拦', () => {
  // #133 真实修正形态（合并树候选清单 vs 基线快照）
  assert.equal(targetCompatible(
    '.vsidian-outline-slider-dot（+ .vsidian-outline-slider-active）',
    '.vsidian-outline-slider-dot（+ .vsidian-outline-slider-active / -filled）'), true)
  assert.equal(targetCompatible(
    '.vsidian-reading-code-card',
    '.vsidian-reading-code-card（+ .vsidian-reading-code-line 行结构 / .vsidian-code-card-folded 收起态）'), true)
  assert.equal(targetCompatible(
    '.vsidian-suspend-banner',
    '.vsidian-suspend-banner（内含 .vsidian-suspend-banner-text）'), true)
  assert.equal(targetCompatible(
    '.vsidian-mode-toggle',
    '.vsidian-mode-toggle（已移除）'), true)
  // 收缩：基线承诺的第二个类被删 → 拦
  assert.equal(targetCompatible('.vsidian-a / .vsidian-b', '.vsidian-a'), false)
  // 改名：token 替换 → 拦
  assert.equal(targetCompatible('.vsidian-heading-line-{1..6}', '.vsidian-heading-row-{1..6}'), false)
  // 候选丢失全部类名（改成纯文字）→ 拦
  assert.equal(targetCompatible('.vsidian-a', '无'), false)
  // 变量 target（无类名 token）回退全等：追加任何文本都按改名报告
  assert.equal(targetCompatible('--vsidian-x', '--vsidian-x（.vsidian-y）'), false)
  assert.equal(targetCompatible('--vsidian-x', '--vsidian-x'), true)
})

test('compareEntries：target 括注扩展（类名 token 只增不减）通过，token 消失仍报', () => {
  const base = baselineEntry({ target: '.vsidian-suspend-banner', views: [], aliasTargets: undefined })
  const expanded = [baselineEntry({ target: '.vsidian-suspend-banner（内含 .vsidian-suspend-banner-text）', views: [], aliasTargets: undefined })]
  assert.deepEqual(compareEntries([base], expanded, CTX), [])
  const shrunk = [baselineEntry({ target: '.vsidian-a', views: [], aliasTargets: undefined })]
  assert.deepEqual(failureCodes(compareEntries(
    [baselineEntry({ target: '.vsidian-a / .vsidian-b', views: [], aliasTargets: undefined })], shrunk, CTX)), ['entry-target-changed'])
})

// ---------------------------------------------------------------------------
// 4c. 条目比较豁免（基线 entryComparisonExemptions；mode-toggle 纠错补登）
// ---------------------------------------------------------------------------

test('compareEntries：豁免条目跳过字段比较，但 entry-missing 仍拦', () => {
  const base = baselineEntry({ id: 'mode-toggle', target: '.vsidian-mode-toggle', views: ['live', 'reading'], aliasTargets: undefined })
  // 未豁免：views 收缩 + target 变化即失败
  const rewritten = [baselineEntry({ id: 'mode-toggle', target: '.vsidian-mode-toggle（已移除）', views: [], aliasTargets: undefined })]
  assert.ok(compareEntries([base], rewritten, CTX).length >= 2, '未豁免时 target/views 变化应报失败')
  // 豁免：同形态通过
  assert.deepEqual(compareEntries([base], rewritten, CTX, new Set(['mode-toggle'])), [])
  // 豁免不豁免物理删除
  assert.deepEqual(failureCodes(compareEntries([base], [], CTX, new Set(['mode-toggle']))), ['entry-missing'])
})

test('基线补登（#133 合并）：mode-toggle 的双层豁免与 provenance 理由在册', () => {
  assert.ok(BASELINE.lifecycleExemptions?.includes('mode-toggle'),
    'lifecycleExemptions 应登记 mode-toggle（removed 无弃用先行的期限校验豁免）')
  assert.deepEqual(BASELINE.entryComparisonExemptions, ['mode-toggle'],
    'entryComparisonExemptions 应恰登记 mode-toggle（基线快照承诺经 git 证据核实为陈旧数据的纠错豁免）')
  const note = BASELINE.meta.provenance.find((p) => p.includes('entryComparisonExemptions'))
  assert.ok(note && note.includes('零命中') && note.includes('entry-missing 仍拦'),
    'provenance 应记录豁免理由（git 证据）与保护边界（entry-missing 不豁免）')
  // 豁免与真实基线/候选形态对拍：基线条目存在且候选清单（合并树）确有移除记录条目
  assert.equal(byId(BASELINE.entries, 'mode-toggle').views.join('/'), 'live/reading')
})

// ---------------------------------------------------------------------------
// 5. 弃用期限校验（validateLifecycle）
// ---------------------------------------------------------------------------

const RELEASES_FIXTURE = {
  '0.1.0': { date: '2026-07-01' },
  '0.2.0': { date: '2026-08-01' },
  '0.2.1': { date: '2026-08-05' },
  '0.3.0': { date: '2026-08-15' },
  '0.4.0': { date: '2026-09-05' },
}

test('validateLifecycle：弃用声明缺实际发布版本（资料不可取得）不降级通过', () => {
  const entries = [baselineEntry({ deprecated: 'v0.9.9 起弃用；替代：X' })]
  const failures = validateLifecycle(entries, RELEASES_FIXTURE, '2026-09-27')
  assert.ok(failures.some((f) => f.code === 'deprecated-version-unverifiable'), JSON.stringify(failureCodes(failures)))
})

test('validateLifecycle：弃用声明缺替代写法失败', () => {
  const entries = [baselineEntry({ deprecated: 'v0.2.0 起弃用' })]
  const failures = validateLifecycle(entries, RELEASES_FIXTURE, '2026-09-27')
  assert.ok(failures.some((f) => f.code === 'deprecated-no-replacement'), JSON.stringify(failureCodes(failures)))
})

test('validateLifecycle：removed 必须有弃用声明先行', () => {
  const entries = [baselineEntry({ removed: 'v0.4.0 移除' })]
  const failures = validateLifecycle(entries, RELEASES_FIXTURE, '2026-09-27')
  assert.ok(failures.some((f) => f.code === 'removed-without-deprecation'), JSON.stringify(failureCodes(failures)))
})

test('validateLifecycle：29 天边界——弃用未满 30 天禁止移除', () => {
  // 0.2.0 发布于 2026-08-01；now = 2026-08-30 恰 29 天：不允许移除
  const entries = [baselineEntry({ deprecated: 'v0.2.0 起弃用；替代：X', removed: 'v0.4.0 移除' })]
  const failures = validateLifecycle(entries, RELEASES_FIXTURE, '2026-08-30')
  assert.ok(failures.some((f) => f.code === 'removal-too-early'), JSON.stringify(failureCodes(failures)))
})

test('validateLifecycle：满 30 天整（2026-08-31 = 第 30 天）且跨度足够则通过', () => {
  const entries = [baselineEntry({ deprecated: 'v0.2.0 起弃用；替代：X', removed: 'v0.4.0 移除' })]
  const failures = validateLifecycle(entries, RELEASES_FIXTURE, '2026-08-31')
  assert.deepEqual(failures, [])
})

test('validateLifecycle：版本跨度不足（仅一个后续次版本）禁止移除', () => {
  // 0.3.0 弃用（2026-08-15），now 已满 30 天，但后续次版本只有 0.4.0 一个
  const entries = [baselineEntry({ deprecated: 'v0.3.0 起弃用；替代：X', removed: 'v0.4.0 移除' })]
  const failures = validateLifecycle(entries, RELEASES_FIXTURE, '2026-09-27')
  assert.ok(failures.some((f) => f.code === 'removal-minor-span-insufficient'), JSON.stringify(failureCodes(failures)))
})

test('validateLifecycle：跳版本号不能伪造发布历程（移除版本未实际发布）', () => {
  // 声明 v0.6.0 移除，但 0.6.0 不在已发布集合
  const entries = [baselineEntry({ deprecated: 'v0.2.0 起弃用；替代：X', removed: 'v0.6.0 移除' })]
  const failures = validateLifecycle(entries, RELEASES_FIXTURE, '2026-09-27')
  assert.ok(failures.some((f) => f.code === 'removal-version-unverifiable'), JSON.stringify(failureCodes(failures)))
})

test('validateLifecycle：正常到期迁移通过（两后续次版本 + 满 30 天）', () => {
  const entries = [baselineEntry({ deprecated: 'v0.2.0 起弃用；替代：用 .vsidian-heading-active', removed: 'v0.4.0 移除' })]
  const failures = validateLifecycle(entries, RELEASES_FIXTURE, '2026-09-27')
  assert.deepEqual(failures, [])
})

test('validateLifecycle：弃用未到期不产生失败（到期不自动移除——无 removed 即无校验）', () => {
  const entries = [baselineEntry({ deprecated: 'v0.4.0 起弃用；替代：X' })]
  const failures = validateLifecycle(entries, RELEASES_FIXTURE, '2026-09-06')
  assert.deepEqual(failures, [])
})

test('validateLifecycle：真实先例 var-heading-accent（移除早于本工单、已记录于基线）不再重复校验', () => {
  // 基线时点已是 removed 状态的历史条目：期限校验只针对基线 active 而候选新标
  // 弃用/移除的场景（compareEntries 已保证条目本体不丢）
  const entry = byId(BASELINE.entries, 'var-heading-accent')
  assert.ok(entry, '基线应含 var-heading-accent 历史条目')
  const candidate = [{ ...entry }]
  const failures = validateLifecycle(candidate, BASELINE.releases, '2026-09-27', BASELINE.lifecycleExemptions ?? [])
  // 该条目在基线 lifecycleExemptions 登记（历史先例的弃用声明早于工具建立，
  // 结构化记录不完整属既成事实）——豁免须来自基线（受保护数据），非候选自定
  assert.ok(BASELINE.lifecycleExemptions?.includes('var-heading-accent'), '基线应登记该豁免')
  assert.deepEqual(failures, [])
})

// ---------------------------------------------------------------------------
// 6. 别名桥实现一致性（删实现被抓）
// ---------------------------------------------------------------------------

test('checkAliasBridge：direct 条目的 Obsidian 原名不被候选别名表承接即失败', () => {
  const candidateAliases = {
    dom: new Set(['markdown-source-view', 'mod-cm6', 'cm-s-obsidian', 'markdown-preview-view']),
    variables: new Set(['--h1-color']),
  }
  const failures = checkAliasBridge([baselineEntry()], candidateAliases, CTX)
  assert.ok(failures.some((f) => f.code === 'alias-implementation-missing'), JSON.stringify(failureCodes(failures)))
  assert.equal(failures[0].entry, 'live-heading-line')
})

test('checkAliasBridge：变量别名桥丢失同名承诺失败', () => {
  const varEntry = baselineEntry({ id: 'var-heading-color', kind: 'variable', target: '--vsidian-heading-color-{1..6}', aliasTargets: ['--h1-color'] })
  const failures = checkAliasBridge([varEntry], { dom: new Set(), variables: new Set() }, CTX)
  assert.ok(failures.some((f) => f.code === 'alias-implementation-missing'))
})

test('checkAliasBridge：全部承接时通过', () => {
  const dom = new Set()
  for (const lv of [1, 2, 3, 4, 5, 6]) dom.add(`HyperMD-header-${lv}`)
  const failures = checkAliasBridge([baselineEntry()], { dom, variables: new Set() }, CTX)
  assert.deepEqual(failures, [])
})

// ---------------------------------------------------------------------------
// 7. 完整性自检（guardManifest）
// ---------------------------------------------------------------------------

test('checkGuardManifest：必需文件缺失或锚点丢失失败', () => {
  const manifest = { requiredFiles: [{ path: 'src/shared/styleContract.ts', anchor: 'STYLE_CONTRACT_ENTRIES' }] }
  const dir = mkdtempSync(path.join(tmpdir(), 'guard-'))
  try {
    // 文件不存在
    let failures = checkGuardManifest(dir, manifest)
    assert.ok(failures.some((f) => f.code === 'guard-file-missing'))
    // 文件存在但锚点被删（模拟候选弱化测试）
    mkdirSync(path.join(dir, 'src/shared'), { recursive: true })
    writeFileSync(path.join(dir, 'src/shared/styleContract.ts'), 'export const X = 1\n')
    failures = checkGuardManifest(dir, manifest)
    assert.ok(failures.some((f) => f.code === 'guard-anchor-missing'))
    // 完整形态通过
    writeFileSync(path.join(dir, 'src/shared/styleContract.ts'), 'export const STYLE_CONTRACT_ENTRIES = []\n')
    failures = checkGuardManifest(dir, manifest)
    assert.deepEqual(failures, [])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

// ---------------------------------------------------------------------------
// 8. 真实仓库当前态：完整检查通过
// ---------------------------------------------------------------------------

test('runStyleContractCheck：真实仓库当前态（清单=基线迁移态）全检查通过', async () => {
  const report = await runStyleContractCheck({ root: REPO_ROOT, baselinePath: BASELINE_PATH })
  assert.equal(report.ok, true, '当前树应通过全部检查：' + JSON.stringify(report.failures, null, 2))
  assert.equal(report.failures.length, 0)
  assert.ok(report.checks.length >= 5, '报告应含分项检查明细')
})

test('runStyleContractCheck：git tag 指向与基线固化 SHA 一致（真实仓库）', async () => {
  const report = await runStyleContractCheck({ root: REPO_ROOT, baselinePath: BASELINE_PATH })
  const tagCheck = report.checks.find((c) => c.id === 'git-tag-consistency')
  assert.ok(tagCheck, '报告应含 git tag 一致性分项')
  assert.equal(tagCheck.status, 'pass', JSON.stringify(tagCheck))
})

// ---------------------------------------------------------------------------
// 8b. git tag 读取对 annotated tag 的健壮性（R4 回归）
// ---------------------------------------------------------------------------

test('GIT_TAG_REF_FORMAT 钉住星号解引用形态（annotated tag 回归）', () => {
  // annotated tag 的裸 %(objectname) 返回 tag 对象 SHA 而非 commit SHA——
  // 与基线固化的 commit SHA 比对会误报 tag-sha-mismatch（fail-closed 阻塞
  // 发布）。%(*objectname)（星号前缀）解引用 tag 指向的 commit；
  // lightweight tag 无解引用对象，%(else) 分支取 %(objectname)（本就是
  // commit SHA，行为不变）。注：review 建议的 %(objectname:commit) 后缀
  // 语法在 for-each-ref 中不存在（git 2.53 实测 unrecognized），此为惯用
  // 等价实现；行为由下方端到端用例真实验证。
  assert.ok(
    GIT_TAG_REF_FORMAT.includes('%(*objectname)'),
    '格式串须含 %(*objectname) 星号解引用（裸 %(objectname) 对 annotated tag 返回 tag 对象 SHA）',
  )
  assert.ok(
    GIT_TAG_REF_FORMAT.includes('%(if)') && GIT_TAG_REF_FORMAT.includes('%(else)'),
    'lightweight tag 须有 %(else) 回退分支（%(*objectname) 对其输出为空）',
  )
})

test('parseGitTagLines：表驱动行解析（tag → 40 位 commit SHA；畸形行跳过）', () => {
  const sha = (n) => String(n).padStart(40, 'a1b2c3')
  const tags = parseGitTagLines(
    [
      `v0.4.0 ${sha(1)}`,
      `v1.2.3 ${sha(2)}`,
      '', // 空行
      'bogus line', // 非 SHA 行
      `weird tag ${sha(3)}`, // tag 名含空格（for-each-ref 不会产出，防御跳过）
    ].join('\n'),
  )
  assert.deepEqual(tags, { 'v0.4.0': sha(1), 'v1.2.3': sha(2) })
})

test('readGitTags：真实临时仓库的 annotated tag 解引用到 commit SHA（端到端）', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'vsidian-tags-'))
  try {
    const git = (args) =>
      execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
    git(['init', '--quiet'])
    writeFileSync(path.join(dir, 'f.txt'), 'x')
    git(['add', '.'])
    git(['-c', 'user.email=t@t.local', '-c', 'user.name=t', 'commit', '--quiet', '-m', 'init'])
    git(['-c', 'user.email=t@t.local', '-c', 'user.name=t', 'tag', '-a', 'v9.9.9', '-m', 'annotated'])
    git(['tag', 'light-only']) // 对照：lightweight tag
    const tags = readGitTags(dir)
    const commit = git(['rev-parse', 'HEAD']).trim()
    const tagObject = git(['rev-parse', 'v9.9.9']).trim()
    assert.notEqual(commit, tagObject, '前置：annotated tag 对象 SHA 应异于 commit SHA（否则用例无鉴别力）')
    assert.equal(tags['v9.9.9'], commit, 'annotated tag 须解引用到 commit SHA（而非 tag 对象 SHA）')
    assert.equal(tags['light-only'], commit, 'lightweight tag 行为不变（objectname 即 commit SHA）')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

// ---------------------------------------------------------------------------
// 8c. skip 门禁语义（隐藏检查不能伪装通过，R5 回归）
// ---------------------------------------------------------------------------

test('skip candidate：被跳过的检查显式记录且 report.ok 不为 true（不伪装通过）', async () => {
  const report = await runStyleContractCheck({ root: REPO_ROOT, baselinePath: BASELINE_PATH, skip: ['candidate'] })
  assert.equal(report.ok, false, '跳过候选面检查（entry-comparison 等四项整块略过）时 ok 不得为 true')
  assert.deepEqual(report.skipped, ['candidate'], '报告应显式记录 skip 集')
  const skippedIds = report.checks.filter((c) => c.status === 'skip').map((c) => c.id)
  for (const id of ['candidate-contract', 'entry-comparison', 'lifecycle', 'alias-bridge', 'guide-consistency']) {
    assert.ok(skippedIds.includes(id), `${id} 应在 checks 中显式记为 skip（不得静默消失）`)
  }
})

test('skip guide：单项显式跳过同样不完整（ok 不为 true）', async () => {
  const report = await runStyleContractCheck({ root: REPO_ROOT, baselinePath: BASELINE_PATH, skip: ['guide'] })
  assert.equal(report.ok, false)
  assert.deepEqual(report.skipped, ['guide'])
  assert.ok(report.checks.find((c) => c.id === 'guide-consistency')?.status === 'skip')
})

// ---------------------------------------------------------------------------
// 9. 反规避负向：模拟候选树剥离（#134 标志性要求）
// ---------------------------------------------------------------------------

/** 构造模拟候选树：复制检查器消费的候选面文件，再施加剥离变换 */
async function buildSimTree(transforms = []) {
  const sim = mkdtempSync(path.join(tmpdir(), 'vsidian-css134-sim-'))
  const files = [
    'package.json',
    'CHANGELOG.md',
    ...(existsSync(path.join(REPO_ROOT, 'CHANGELOG-HISTORY.md')) ? ['CHANGELOG-HISTORY.md'] : []),
    'src/shared/styleContract.ts',
    'src/shared/obsidianAlias.ts',
    // #133 起 styleContract.ts 转发导出 chromeContract 的探针表——sim 树
    // 须一并复制，否则候选清单 esbuild 编译即失败（candidate-contract-error）
    'src/shared/chromeContract.ts',
    // #178 起候选加载同源携带条目英文覆盖（guide 复算口径），sim 树同复制
    'src/shared/styleContractEn.ts',
    'src/webview/styleGuideData.ts',
    'media/style-reference/style-reference.html',
    ...BASELINE.guardManifest.requiredFiles.map((f) => f.path),
  ]
  const seen = new Set()
  for (const rel of files) {
    if (seen.has(rel)) continue
    seen.add(rel)
    const from = path.join(REPO_ROOT, rel)
    const to = path.join(sim, rel)
    mkdirSync(path.dirname(to), { recursive: true })
    cpSync(from, to)
  }
  for (const t of transforms) {
    const err = t(sim)
    if (err) throw err
  }
  return sim
}

/** 对模拟树内文本文件做「删匹配行」变换 */
function dropLines(rel, matcher) {
  return (sim) => {
    const file = path.join(sim, rel)
    const lines = readFileSync(file, 'utf8').split('\n')
    const kept = lines.filter((l) => !matcher(l))
    if (kept.length === lines.length) return new Error(`变换未命中任何行：${rel}`)
    writeFileSync(file, kept.join('\n'))
  }
}

function rewrite(rel, fn) {
  return (sim) => {
    const file = path.join(sim, rel)
    writeFileSync(file, fn(readFileSync(file, 'utf8')))
  }
}

const SIM_OPTS = () => ({
  root: undefined, // 由调用方填
  baselinePath: BASELINE_PATH,
  // 模拟树无 .git：注入与真实 tag 一致的固化数据（复刻 CI 缓存场景）
  gitTagData: Object.fromEntries(Object.entries(BASELINE.releases).map(([v, r]) => [r.tag, r.sha])),
  // 期限校验时点固定为 0.2.0 发布次日——「至今 1 天期限不满」类断言
  // 不随日历漂移（2026-10-26 起真实今天距 09-26 恰满 30 天曾翻红）
  now: '2026-09-27',
})

/** 删除清单条目对象整块（合法 TS：吞掉对象字面量与尾逗号行） */
const deleteEntry = (id) =>
  rewrite('src/shared/styleContract.ts', (text) => {
    const lines = text.split('\n')
    const start = lines.findIndex((l) => l.includes(`id: '${id}'`))
    assert.ok(start >= 0, `模拟树应含条目 ${id}`)
    // 回溯到对象开头 {
    let objStart = start
    while (!lines[objStart].includes('{')) objStart--
    // 前进到对象收尾 },
    let objEnd = start
    let depth = 0
    for (let i = objStart; i < lines.length; i++) {
      for (const ch of lines[i]) {
        if (ch === '{') depth++
        else if (ch === '}') depth--
      }
      if (depth === 0) {
        objEnd = i
        break
      }
    }
    // 连同可能的尾逗号行与行注释一起吞掉
    let removeEnd = objEnd
    while (removeEnd + 1 < lines.length && /^[),\s]*$/.test(lines[removeEnd + 1])) removeEnd++
    return lines.slice(0, objStart - 1 >= 0 ? objStart - 1 : objStart).concat(lines.slice(removeEnd + 1)).join('\n')
  })

test('负向 a：候选删除清单条目整块 → 独立基线仍报 entry-missing', async () => {
  const sim = await buildSimTree([deleteEntry('live-heading-line')])
  try {
    const report = await runStyleContractCheck({ ...SIM_OPTS(), root: sim })
    assert.equal(report.ok, false, '候选删除清单条目必须失败')
    assert.ok(report.failures.some((f) => f.code === 'entry-missing' && f.entry === 'live-heading-line'), JSON.stringify(report.failures.map((f) => f.code + ':' + f.entry)))
  } finally {
    rmSync(sim, { recursive: true, force: true })
  }
})

test('负向 b：同时删清单条目 + 删旧迁移测试（MIGRATION_PARITY 行与守恒断言）→ 仍失败', async () => {
  const sim = await buildSimTree([
    deleteEntry('live-heading-line'),
    // 候选顺手删掉 #132 的迁移守恒断言与 parity 行，消除候选侧测试的阻力
    dropLines('test/unit/styleContract.test.ts', (l) => l.includes("['.vsidian-heading-line-{1..6}', 'live-heading-line']")),
    dropLines('test/unit/styleContract.test.ts', (l) => l.includes('MIGRATION_PARITY.length).toBe(111)')),
    dropLines('test/unit/styleContract.test.ts', (l) => l.includes('旧条目「${oldKey}」→ 清单 ${id} 缺失')),
  ])
  try {
    const report = await runStyleContractCheck({ ...SIM_OPTS(), root: sim })
    assert.equal(report.ok, false)
    // 独立历史基线（非候选 MIGRATION_PARITY）仍拦住
    assert.ok(report.failures.some((f) => f.code === 'entry-missing' && f.entry === 'live-heading-line'), JSON.stringify(report.failures.map((f) => f.code)))
  } finally {
    rmSync(sim, { recursive: true, force: true })
  }
})

test('负向 c：候选删除别名桥实现表项（实现剥离）→ alias-implementation-missing', async () => {
  const sim = await buildSimTree([
    rewrite('src/shared/obsidianAlias.ts', (text) =>
      text.replace("headingLine: (lv: number) => [`HyperMD-header-${lv}`] as const,", 'headingLine: (lv: number) => [] as const,'),
    ),
  ])
  try {
    const report = await runStyleContractCheck({ ...SIM_OPTS(), root: sim })
    assert.equal(report.ok, false)
    assert.ok(report.failures.some((f) => f.code === 'alias-implementation-missing'), JSON.stringify(report.failures.map((f) => f.code + ':' + f.entry)))
  } finally {
    rmSync(sim, { recursive: true, force: true })
  }
})

test('负向 d：候选把 direct 降级 semantic（收回原名承诺）→ support-downgraded', async () => {
  const sim = await buildSimTree([
    rewrite('src/shared/styleContract.ts', (text) => {
      // 定位 live-heading-line 条目内的 support 字段并降级
      const marker = "id: 'live-heading-line'"
      const idx = text.indexOf(marker)
      assert.ok(idx >= 0)
      const segment = text.slice(idx, idx + 1200)
      const patched = segment.replace("support: 'direct'", "support: 'semantic'")
      assert.notEqual(patched, segment, '条目内应存在 support: direct 字段')
      return text.slice(0, idx) + patched + text.slice(idx + 1200)
    }),
  ])
  try {
    const report = await runStyleContractCheck({ ...SIM_OPTS(), root: sim })
    assert.equal(report.ok, false)
    assert.ok(report.failures.some((f) => f.code === 'support-downgraded'), JSON.stringify(report.failures.map((f) => f.code)))
  } finally {
    rmSync(sim, { recursive: true, force: true })
  }
})

/** 对包含指定版本标题的 CHANGELOG 文件（主日志或历史归档）施加改写 */
function rewriteChangelogWithVersion(version, fn) {
  return (sim) => {
    const marker = `## ${version} - `
    for (const rel of ['CHANGELOG.md', 'CHANGELOG-HISTORY.md']) {
      const file = path.join(sim, rel)
      if (!existsSync(file)) continue
      const text = readFileSync(file, 'utf8')
      if (text.includes(marker)) {
        writeFileSync(file, fn(text))
        return
      }
    }
    return new Error(`模拟树未在 CHANGELOG.md / CHANGELOG-HISTORY.md 找到版本 ${version}`)
  }
}

test('负向 e：候选改 CHANGELOG 历史日期伪造弃用期限 → changelog-date-mismatch', async () => {
  const sim = await buildSimTree([
    rewriteChangelogWithVersion('0.2.0', (text) => text.replace('## 0.2.0 - 2026-09-26', '## 0.2.0 - 2026-08-01')),
    // 候选声明一个「看似满足期限」的移除（按伪造日期已满 30 天）
    rewrite('src/shared/styleContract.ts', (text) =>
      text.replace(/introduced: '#8（2026-09-24）',\r?\n  },/, "introduced: '#8（2026-09-24）',\n    deprecated: 'v0.2.0 起弃用；替代：用 vsidian 名',\n    removed: 'v0.4.0 移除',\n  },"),
    ),
  ])
  try {
    const report = await runStyleContractCheck({ ...SIM_OPTS(), root: sim })
    assert.equal(report.ok, false)
    assert.ok(report.failures.some((f) => f.code === 'changelog-date-mismatch'), JSON.stringify(report.failures.map((f) => f.code)))
    // 伪造日期不能换来移除资格：期限按基线固化的真实日期计算仍不满
    assert.ok(report.failures.some((f) => f.code === 'removal-too-early'), '按真实发布日期（0.2.0=2026-09-26 至今 1 天）期限必须不满：' + JSON.stringify(report.failures.map((f) => f.code)))
  } finally {
    rmSync(sim, { recursive: true, force: true })
  }
})

test('负向 e2：候选向已发布版本段回填条目（tag 后追加，含已归档版本）→ changelog-section-mutated', async () => {
  // v0.5.0 实证过的回填形态：tag 后批次落地把「用户可见变更」追加进已定案
  // 版本段——日期没改、段没删，既有 date-mismatch / release-missing 均不拦。
  // tag 时点快照取真实 git show（与实际运行一致），篡改模拟树中 0.2.0 所在文件。
  const snapshot = readTagChangelogs(REPO_ROOT, BASELINE.releases['0.2.0'].tag)
  const sim = await buildSimTree([
    rewriteChangelogWithVersion('0.2.0', (text) => text.replace('## 0.2.0 - 2026-09-26', '## 0.2.0 - 2026-09-26\n\n- 回填条目（发布后补写进已定案段落）')),
  ])
  try {
    const report = await runStyleContractCheck({
      ...SIM_OPTS(),
      root: sim,
      tagChangelogs: { [BASELINE.releases['0.2.0'].tag]: snapshot },
    })
    assert.equal(report.ok, false, '向已发布版本段回填条目必须失败')
    assert.ok(
      report.failures.some((f) => f.code === 'changelog-section-mutated'),
      JSON.stringify(report.failures.map((f) => f.code)),
    )
  } finally {
    rmSync(sim, { recursive: true, force: true })
  }
})

test('正向 e3：注入 tag 快照时段落未动（含归档后正常演进）不误报 changelog-section-mutated', async () => {
  const snapshot = readTagChangelogs(REPO_ROOT, BASELINE.releases['0.2.0'].tag)
  const sim = await buildSimTree()
  try {
    const report = await runStyleContractCheck({
      ...SIM_OPTS(),
      root: sim,
      tagChangelogs: { [BASELINE.releases['0.2.0'].tag]: snapshot },
    })
    assert.ok(
      !report.failures.some((f) => f.code === 'changelog-section-mutated'),
      '段落与 tag 快照一致时不得报回填：' + JSON.stringify(report.failures.map((f) => f.code)),
    )
  } finally {
    rmSync(sim, { recursive: true, force: true })
  }
})

test('负向 e4：主日志与历史归档同时出现同一版本 → changelog-duplicate-version', async () => {
  const sim = await buildSimTree([
    (dir) => {
      const historyPath = path.join(dir, 'CHANGELOG-HISTORY.md')
      const dupBlock = '\n## 1.7.0 - 2026-11-18\n\n- 重复版本段\n'
      if (existsSync(historyPath)) {
        writeFileSync(historyPath, readFileSync(historyPath, 'utf8') + dupBlock)
      } else {
        writeFileSync(historyPath, `# Changelog History\n${dupBlock}`)
      }
    },
  ])
  try {
    const report = await runStyleContractCheck({ ...SIM_OPTS(), root: sim })
    assert.equal(report.ok, false)
    assert.ok(
      report.failures.some((f) => f.code === 'changelog-duplicate-version' && f.entry === '1.7.0'),
      JSON.stringify(report.failures.map((f) => `${f.code}:${f.entry}`)),
    )
  } finally {
    rmSync(sim, { recursive: true, force: true })
  }
})

test('负向 f：跳版本号（声明未发布版本移除）→ removal-version-unverifiable', async () => {
  // 0.99.0 是永不发布的占位版本（0.1.0–1.0.1 均已固化进基线 releases，占位号须选发布记录之外的值）
  const sim = await buildSimTree([
    rewrite('src/shared/styleContract.ts', (text) =>
      text.replace(/introduced: '#8（2026-09-24）',\r?\n  },/, "introduced: '#8（2026-09-24）',\n    deprecated: 'v0.4.0 起弃用；替代：用 vsidian 名',\n    removed: 'v0.99.0 移除',\n  },"),
    ),
  ])
  try {
    const report = await runStyleContractCheck({ ...SIM_OPTS(), root: sim })
    assert.equal(report.ok, false)
    assert.ok(report.failures.some((f) => f.code === 'removal-version-unverifiable'), JSON.stringify(report.failures.map((f) => f.code)))
  } finally {
    rmSync(sim, { recursive: true, force: true })
  }
})

test('负向 g：候选删除检查器消费的旧测试文件 → guard-file-missing', async () => {
  const sim = await buildSimTree([
    (dir) => rmSync(path.join(dir, 'test/unit/styleContract.test.ts'), { force: true }),
  ])
  try {
    const report = await runStyleContractCheck({ ...SIM_OPTS(), root: sim })
    assert.equal(report.ok, false)
    assert.ok(report.failures.some((f) => f.code === 'guard-file-missing'), JSON.stringify(report.failures.map((f) => f.code)))
  } finally {
    rmSync(sim, { recursive: true, force: true })
  }
})

test('负向 h：候选改弱探针资产（删原名探针规则）→ guard-anchor-missing', async () => {
  const sim = await buildSimTree([
    dropLines('media/css-contract-probe.css', (l) => l.includes('HyperMD-header-1')),
  ])
  try {
    const report = await runStyleContractCheck({ ...SIM_OPTS(), root: sim })
    assert.equal(report.ok, false)
    assert.ok(report.failures.some((f) => f.code === 'guard-anchor-missing'), JSON.stringify(report.failures.map((f) => f.code)))
  } finally {
    rmSync(sim, { recursive: true, force: true })
  }
})

test('负向 i：候选清单与指南产物脱钩（改清单不重新生成指南）→ guide-stale', async () => {
  // 在清单尾部追加一个新条目但指南产物保持旧内容
  const sim = await buildSimTree([
    rewrite('src/shared/styleContract.ts', (text) =>
      text.replace(
        /^]\s*$/m,
        [
          '  {',
          "    id: 'sim-extra-entry',",
          "    domain: 'content',",
          "    kind: 'selector',",
          "    target: '.vsidian-sim-extra',",
          "    purpose: '模拟新增条目（负向测试注入）。',",
          "    views: ['live'],",
          "    dom: '无。',",
          "    example: '',",
          "    obsidian: { counterpart: '无', support: 'none' },",
          "    verification: ['模拟'],",
          "    introduced: '#134（模拟）',",
          '  },',
          ']',
        ].join('\n'),
      ),
    ),
  ])
  try {
    const report = await runStyleContractCheck({ ...SIM_OPTS(), root: sim })
    assert.equal(report.ok, false)
    assert.ok(report.failures.some((f) => f.code === 'guide-stale'), JSON.stringify(report.failures.map((f) => f.code)))
  } finally {
    rmSync(sim, { recursive: true, force: true })
  }
})

test('负向 j：候选伪造版本号（package.json 抬高但无发布记录）不产生虚假通过', async () => {
  const sim = await buildSimTree([
    rewrite('package.json', (text) => text.replace('"version": "0.4.0"', '"version": "0.99.0"')),
    rewrite('src/shared/styleContract.ts', (text) =>
      text.replace(/introduced: '#8（2026-09-24）',\r?\n  },/, "introduced: '#8（2026-09-24）',\n    deprecated: 'v0.4.0 起弃用；替代：用 vsidian 名',\n    removed: 'v0.99.0 移除',\n  },"),
    ),
  ])
  try {
    const report = await runStyleContractCheck({ ...SIM_OPTS(), root: sim })
    assert.equal(report.ok, false)
    // 0.99.0 不在基线固化发布记录（发布记录固化至 1.0.1）：移除版本不可核实（单纯抬高版本号不算发布）
    assert.ok(report.failures.some((f) => f.code === 'removal-version-unverifiable'), JSON.stringify(report.failures.map((f) => f.code)))
  } finally {
    rmSync(sim, { recursive: true, force: true })
  }
})

// ---------------------------------------------------------------------------
// 10. 工具形态约束（#135 接口与网络无关性）
// ---------------------------------------------------------------------------

test('报告结构：失败四元组（入口/历史来源/候选版本/证据）与稳定路径约定', async () => {
  const sim = await buildSimTree([
    (dir) => rmSync(path.join(dir, 'test/unit/styleContract.test.ts'), { force: true }),
  ])
  try {
    const report = await runStyleContractCheck({ ...SIM_OPTS(), root: sim, reportPath: path.join(sim, 'report.json') })
    assert.equal(report.ok, false)
    assert.ok(report.tool === 'checkStyleContract')
    assert.ok(report.baseline.version === BASELINE.meta.baselineVersion)
    for (const f of report.failures) {
      assert.ok(f.source, '失败项须含历史来源')
      assert.ok(f.candidateVersion, '失败项须含候选版本')
      assert.ok(typeof f.evidence === 'string' && f.evidence.length > 0, '失败项须含证据')
    }
    assert.ok(existsSync(path.join(sim, 'report.json')), 'reportPath 指定时应写 JSON 报告')
  } finally {
    rmSync(sim, { recursive: true, force: true })
  }
})
