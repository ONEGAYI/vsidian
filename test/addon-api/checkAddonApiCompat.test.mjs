// 附加组件 API 契约门禁检查器契约测试（#363 T14，node --test，与
// checkStyleContract.test.mjs 同先例）：钉住「独立历史基线 vs 候选清单」的
// 类型 + 语义双检查、发行台账双门槛弃用期限、可信基线验证（bootstrap 与
// release 两条路径，后者经隔离 Git fixture——测试标签一律 fixture/ 前缀，
// 不把测试标签当真实 SDK 发行）与反规避负向场景。
//
// 负向矩阵（票面口径）：
//   删除接口 / 收窄参数与结果（签名文本）/ 改变只读目标或故障语义 /
//   篡改基线 / 遗漏指南 / 提前移除 / 无基线或锚点不可达不被静默接受 /
//   未发布候选冒充发行 / 台账历史被当前树改写。
import assert from 'node:assert/strict'
import test from 'node:test'
import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { buildPrePromotionReleaseTree, buildSimTree, buildUndecidedTree } from './candidateFixture.mjs'
import { inspectAddonApiLifecycle } from '../../scripts/addonApiLifecycle.mjs'
import { runAddonApiLifecycleCheck } from '../../scripts/checkAddonApiLifecycle.mjs'

import {
  TOOL_ID,
  compareEntries,
  compareReleases,
  validateRemovalDeadlines,
  checkSignatureTexts,
  checkVerificationFiles,
  checkApiVersionBinding,
  verifyAddonApiBaseline,
  emitAddonApiBaseline,
  runAddonApiCompatCheck,
  loadCandidateCatalog,
  realGitAccess,
  BASELINE_PATH,
} from '../../scripts/addonApiCompatCheck.mjs'

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const BASELINE = JSON.parse(readFileSync(BASELINE_PATH, 'utf8'))
// 宿主版本从台账末条派生（台账按版本演进追加）：夹具不随真实升版漂移；
// 合成"超前/追加"版本一律用 9.9.9，避免与真实台账版本撞名。
const HOST_API_VERSION = BASELINE.releases.at(-1).version
const CTX = { baselineLabel: `${BASELINE.meta.baselineVersion} (${BASELINE.meta.anchor.sha.slice(0, 7)})`, apiVersion: HOST_API_VERSION }

// 同一测试进程的候选树反复比对相同历史。只缓存完整提交号读到的原文；
// 不缓存失败、标签解析、HEAD、候选文件、检查结论或变异夹具的覆盖层。
function cacheCommitFiles(git) {
  const files = new Map()
  return {
    ...git,
    showCommitFile(ref, file) {
      if (!/^[0-9a-f]{40}$/.test(ref)) return git.showCommitFile(ref, file)
      const key = `${ref}:${file}`
      if (files.has(key)) return files.get(key)
      const text = git.showCommitFile(ref, file)
      if (typeof text === 'string') files.set(key, text)
      return text
    },
  }
}
const repoHistory = cacheCommitFiles(realGitAccess(REPO_ROOT))

test('候选树只复用同仓同提交同路径的原文，缺失、标签和历史查询始终重读', () => {
  let reads = 0
  const access = {
    showCommitFile: () => ++reads === 1 ? null : String(reads),
    resolveCommit: () => ++reads,
    packageCommitsSince: () => [++reads],
  }
  const git = cacheCommitFiles(access)
  const sha = 'a'.repeat(40)
  assert.equal(git.showCommitFile(sha, 'file'), null)
  assert.equal(git.showCommitFile(sha, 'file'), '2')
  assert.equal(git.showCommitFile(sha, 'file'), '2')
  assert.equal(git.showCommitFile(sha, 'other'), '3')
  assert.equal(git.showCommitFile('b'.repeat(40), 'file'), '4')
  assert.equal(cacheCommitFiles(access).showCommitFile(sha, 'file'), '5')
  assert.equal(git.showCommitFile('HEAD', 'file'), '6')
  assert.equal(git.showCommitFile('HEAD', 'file'), '7')
  assert.notEqual(git.resolveCommit('refs/tags/v1'), git.resolveCommit('refs/tags/v1'))
  assert.notDeepEqual(git.packageCommitsSince(sha), git.packageCommitsSince(sha))
})

function failureCodes(failures) {
  return failures.map((f) => f.code)
}

function byId(entries, id) {
  return entries.find((e) => e.id === id)
}

/** 深拷贝基线条目集合，按 id 施加变更（构造候选形态） */
function mutateEntry(id, mutate) {
  const entries = structuredClone(BASELINE.entries)
  const entry = byId(entries, id)
  assert.ok(entry, `测试基线应含条目 ${id}`)
  mutate(entry)
  return entries
}

// ---------------------------------------------------------------------------
// 1. 条目比较：类型 + 语义双检查（纯逻辑负向矩阵）
// ---------------------------------------------------------------------------

test('基线自检：真实基线条目与候选一致时零失败（正向基准）', () => {
  assert.deepEqual(compareEntries(BASELINE.entries, structuredClone(BASELINE.entries), CTX), [])
})

test('删除接口被拒：entry-missing（条目永不物理删除）', () => {
  const candidate = BASELINE.entries.filter((e) => e.id !== 'manifest-declaration')
  const failures = compareEntries(BASELINE.entries, candidate, CTX)
  assert.ok(failures.some((f) => f.code === 'entry-missing' && f.entry === 'manifest-declaration'))
})

test('收窄执行端被拒：endpoints-shrunk；扩展端点放行', () => {
  const shrunk = mutateEntry('page-sdk', (e) => {
    e.endpoints = e.endpoints.filter((x) => x !== 'settings-page')
  })
  assert.ok(
    compareEntries(BASELINE.entries, shrunk, CTX).some((f) => f.code === 'endpoints-shrunk' && f.entry === 'page-sdk'),
  )
  const extended = mutateEntry('page-sdk', (e) => {
    e.endpoints = ['editor-page', 'settings-page', 'host']
  })
  assert.deepEqual(compareEntries(BASELINE.entries, extended, CTX), [])
})

test('实验分层降级被拒：layer-downgraded（experimental 不随弃用期限承诺）', () => {
  const downgraded = mutateEntry('views-editor', (e) => {
    e.layer = 'experimental'
    e.experimentalEntry = 'cm6'
  })
  assert.ok(compareEntries(BASELINE.entries, downgraded, CTX).some((f) => f.code === 'layer-downgraded' && f.entry === 'views-editor'))
})

test('改变目标语义被拒：purpose-changed（目标文本冻结，改写走显式重锚定）', () => {
  const changed = mutateEntry('manifest-declaration', (e) => {
    e.purpose = e.purpose + '（收窄：不再保留状态）'
  })
  assert.ok(compareEntries(BASELINE.entries, changed, CTX).some((f) => f.code === 'purpose-changed' && f.entry === 'manifest-declaration'))
})

test('改变故障语义被拒：semantics-text-changed（errors 文本改写）', () => {
  const changed = mutateEntry('manifest-declaration', (e) => {
    e.semantics.errors = '一种拒绝（收窄）'
  })
  assert.ok(
    compareEntries(BASELINE.entries, changed, CTX).some((f) => f.code === 'semantics-text-changed' && f.entry === 'manifest-declaration'),
  )
})

test('收回语义字段被拒：semantics-field-retracted；新增语义字段放行', () => {
  const retracted = mutateEntry('views-editor', (e) => {
    delete e.semantics.history
  })
  assert.ok(
    compareEntries(BASELINE.entries, retracted, CTX).some((f) => f.code === 'semantics-field-retracted' && f.entry === 'views-editor'),
  )
  const extended = mutateEntry('manifest-declaration', (e) => {
    e.semantics.coordinates = 'LF 全文偏移'
  })
  assert.deepEqual(compareEntries(BASELINE.entries, extended, CTX), [])
})

test('收回签名源被拒：signature-source-retracted（删符号或换模块均为收窄）', () => {
  const removed = mutateEntry('compatibility', (e) => {
    e.signatures[0].symbols = e.signatures[0].symbols.filter((s) => s !== 'checkAddonCompatibility')
  })
  assert.ok(
    compareEntries(BASELINE.entries, removed, CTX).some((f) => f.code === 'signature-source-retracted' && f.entry === 'compatibility'),
  )
  const moved = mutateEntry('compatibility', (e) => {
    e.signatures[0].module = 'src/shared/otherModule.ts'
  })
  assert.ok(
    compareEntries(BASELINE.entries, moved, CTX).some((f) => f.code === 'signature-source-retracted' && f.entry === 'compatibility'),
  )
})

test('收回测试关联被拒：verification-retracted（类型通过不代替行为验证）', () => {
  const shrunk = mutateEntry('behaviors-register', (e) => {
    e.verification = e.verification.filter((v) => !v.includes('T07'))
  })
  assert.ok(
    compareEntries(BASELINE.entries, shrunk, CTX).some((f) => f.code === 'verification-retracted' && f.entry === 'behaviors-register'),
  )
})

test('条目跨组迁移被拒：group-changed（重划须核对历史归属）', () => {
  const moved = mutateEntry('official-registry', (e) => {
    e.group = 'settings'
  })
  assert.ok(compareEntries(BASELINE.entries, moved, CTX).some((f) => f.code === 'group-changed' && f.entry === 'official-registry'))
})

// ---------------------------------------------------------------------------
// 2. 发行台账：历史不可改写 + 双门槛弃用期限
// ---------------------------------------------------------------------------

test('台账历史被当前树改写被拒：release-history-mutated（改状态/改日期/删版本）', () => {
  const statusRewritten = structuredClone(BASELINE.releases)
  statusRewritten[0].status = 'released'
  assert.ok(compareReleases(BASELINE.releases, statusRewritten, CTX).some((f) => f.code === 'release-history-mutated'))

  const dated = structuredClone(BASELINE.releases)
  dated[0].releasedAt = '2026-01-01'
  assert.ok(compareReleases(BASELINE.releases, dated, CTX).some((f) => f.code === 'release-history-mutated'))

  const deleted = BASELINE.releases.slice(1)
  assert.ok(compareReleases(BASELINE.releases, deleted, CTX).some((f) => f.code === 'release-history-mutated'))
})

test('台账追加新版本放行（正常演进；新版本自身受自洽与期限校验约束）', () => {
  const grown = [
    ...structuredClone(BASELINE.releases),
    { version: '9.9.9', status: 'candidate', summary: '新增', experimental: [] },
  ]
  assert.deepEqual(compareReleases(BASELINE.releases, grown, CTX), [])
})

const FIRST = 'themes-register#CODEX_THEME_ID'
const SECOND = 'themes-register#resolveThemePreferred.legacyMermaidValue'
const notice = (target) => ({ target, replacement: '改用主题首选值' })

test('提前移除被拒：removed-without-deprecation（无弃用先行）', () => {
  const releases = [
    { version: '1.0.0', status: 'released', releasedAt: '2026-01-01', summary: 'a', experimental: [] },
    { version: '1.3.0', status: 'removed', removals: [FIRST], releasedAt: '2026-06-01', summary: 'b', experimental: [] },
  ]
  assert.ok(
    validateRemovalDeadlines(releases, '2026-06-01', CTX).some((f) => f.code === 'removed-without-deprecation'),
  )
})

test('提前移除被拒：removal-too-early（次版本足够但天数不足——两项须同时满足）', () => {
  const releases = [
    { version: '1.0.0', status: 'released', releasedAt: '2026-01-01', summary: 'a', experimental: [] },
    { version: '1.1.0', status: 'deprecated', deprecations: [notice(FIRST)], releasedAt: '2026-05-01', summary: '弃用', experimental: [] },
    { version: '1.2.0', status: 'released', releasedAt: '2026-05-15', summary: 'b', experimental: [] },
    { version: '1.3.0', status: 'released', releasedAt: '2026-05-28', summary: 'c', experimental: [] },
    { version: '1.4.0', status: 'removed', removals: [FIRST], releasedAt: '2026-05-29', summary: 'd', experimental: [] },
  ]
  const failures = validateRemovalDeadlines(releases, '2026-05-29', CTX)
  assert.ok(failures.some((f) => f.code === 'removal-too-early'))
  assert.ok(!failures.some((f) => f.code === 'removal-minor-span-insufficient'))
})

test('提前移除被拒：removal-minor-span-insufficient（天数足够但次版本不足）', () => {
  const releases = [
    { version: '1.0.0', status: 'released', releasedAt: '2026-01-01', summary: 'a', experimental: [] },
    { version: '1.1.0', status: 'deprecated', deprecations: [notice(FIRST)], releasedAt: '2026-01-02', summary: '弃用', experimental: [] },
    { version: '1.1.1', status: 'released', releasedAt: '2026-02-01', summary: '补丁', experimental: [] },
    { version: '1.2.0', status: 'removed', removals: [FIRST], releasedAt: '2026-03-01', summary: 'd', experimental: [] },
  ]
  const failures = validateRemovalDeadlines(releases, '2026-03-01', CTX)
  assert.ok(failures.some((f) => f.code === 'removal-minor-span-insufficient'))
  assert.ok(!failures.some((f) => f.code === 'removal-too-early'), '补丁版本不计入次版本跨度，但天数门槛单独满足')
})

test('候选版本不计入次版本跨度（未发行不伪造历程）', () => {
  const releases = [
    { version: '1.0.0', status: 'released', releasedAt: '2026-01-01', summary: 'a', experimental: [] },
    { version: '1.1.0', status: 'deprecated', deprecations: [notice(FIRST)], releasedAt: '2026-01-02', summary: '弃用', experimental: [] },
    { version: '1.2.0', status: 'candidate', summary: '候选不算已发行', experimental: [] },
    { version: '1.3.0', status: 'candidate', summary: '候选不算已发行', experimental: [] },
    { version: '1.4.0', status: 'removed', removals: [FIRST], releasedAt: '2026-03-01', summary: 'd', experimental: [] },
  ]
  assert.ok(
    validateRemovalDeadlines(releases, '2026-03-01', CTX).some((f) => f.code === 'removal-minor-span-insufficient'),
  )
})

test('移除版本自身不计入次版本跨度（等待期不能由执行移除的版本自己充当）', () => {
  const releases = [
    { version: '1.0.0', status: 'released', releasedAt: '2026-01-01', summary: 'a', experimental: [] },
    { version: '1.1.0', status: 'deprecated', deprecations: [notice(FIRST)], releasedAt: '2026-01-02', summary: '弃用', experimental: [] },
    { version: '1.2.0', status: 'released', releasedAt: '2026-01-15', summary: 'b', experimental: [] },
    { version: '1.3.0', status: 'removed', removals: [FIRST], releasedAt: '2026-02-20', summary: 'c', experimental: [] },
  ]
  const failures = validateRemovalDeadlines(releases, '2026-02-20', CTX)
  assert.ok(!failures.some((f) => f.code === 'removal-too-early'), '天数 49 已满足')
  assert.ok(
    failures.some((f) => f.code === 'removal-minor-span-insufficient'),
    '弃用后仅 1.2.0 一个后续次版本（1.3.0 是移除版本自身，不计入）',
  )
})

test('双门槛同时满足时移除放行（>= 30 天且 >= 2 个后续已发行次版本）', () => {
  const releases = [
    { version: '1.0.0', status: 'released', releasedAt: '2026-01-01', summary: 'a', experimental: [] },
    { version: '1.1.0', status: 'deprecated', deprecations: [notice(FIRST)], releasedAt: '2026-01-02', summary: '弃用并给出替代', experimental: [] },
    { version: '1.2.0', status: 'released', releasedAt: '2026-02-01', summary: 'b', experimental: [] },
    { version: '1.3.0', status: 'released', releasedAt: '2026-03-01', summary: 'c', experimental: [] },
    { version: '1.4.0', status: 'removed', removals: [FIRST], releasedAt: '2026-04-01', summary: 'd', experimental: [] },
  ]
  assert.deepEqual(validateRemovalDeadlines(releases, '2026-04-01', CTX), [])
})

function issued(version, day, changes = {}) {
  return { version, status: 'released', releasedAt: '2026-01-' + day, summary: 'fixture', experimental: [], ...changes }
}
const announcement = issued('1.12.0', '02', { removalPolicy: '5-days', deprecations: [notice(SECOND)] })
const nextMinors = [issued('1.13.0', '03'), issued('1.14.0', '04')]
const removed = (day, ...removals) => issued('2.0.0', day, { status: 'removed', removals })
const deadlines = (...rows) => validateRemovalDeadlines(rows, '2026-02-01', CTX)

test('新规从首次正式公告版本（含）起：4 天拒绝，满 5 天还须两个后续次版本', () => {
  const early = deadlines(announcement, ...nextMinors, removed('06', SECOND))
  assert.deepEqual(failureCodes(early), ['removal-too-early'])
  assert.equal(early[0].target, SECOND)
  assert.match(early[0].message, /4 天.*5 天/)
  assert.deepEqual(failureCodes(deadlines(announcement, nextMinors[0], removed('07', SECOND))), ['removal-minor-span-insufficient'])
  assert.deepEqual(deadlines(announcement, ...nextMinors, removed('07', SECOND)), [])
})

test('无正式公告的升版不触发 5 天规则；旧声明满 30 天仍须足够跨度', () => {
  const older = issued('1.11.0', '01', { deprecations: [notice(FIRST)] })
  const draft = { version: '1.10.0', status: 'candidate', removalPolicy: '5-days', experimental: [] }
  for (const initial of [[], [draft]]) {
    const early = deadlines(...initial, older, ...nextMinors, removed('30', FIRST))
    assert.ok(early.some(f => f.code === 'removal-too-early' && /29 天.*30 天/.test(f.message)))
  }
  assert.deepEqual(failureCodes(deadlines(older, nextMinors[0], removed('31', FIRST))), ['removal-minor-span-insufficient'])
  assert.deepEqual(deadlines(older, ...nextMinors, removed('31', FIRST)), [])
})

test('同版移除逐能力判定：旧承诺不被新规或重复公告缩短，后来的声明也不重置起点', () => {
  const old = issued('1.11.0', '01', { deprecations: [notice(FIRST)] })
  const repeated = issued('1.15.0', '05', { deprecations: [notice(FIRST), notice(SECOND)] })
  const rows = [repeated, old, announcement, ...nextMinors]
  const early = deadlines(...rows, removed('07', FIRST, SECOND))
  assert.deepEqual(early.map(f => [f.code, f.target]), [['removal-too-early', FIRST]])
  assert.match(early[0].evidence, /1\.11\.0.*2026-01-01/)
  assert.deepEqual(deadlines(...rows, removed('31', FIRST, SECOND)), [])
})

test('未知起点、其他能力、候选声明、无替代方案和只有状态无对象均不可移除', () => {
  const candidate = { version: '1.11.0', status: 'candidate', deprecations: [notice(FIRST)], experimental: [] }
  assert.deepEqual(failureCodes(deadlines(candidate, announcement, ...nextMinors, removed('31', FIRST))), ['removed-without-deprecation'])
  const invalid = { ...announcement, deprecations: [{ target: FIRST, replacement: ' ' }] }
  assert.ok(deadlines(invalid, ...nextMinors, removed('07', FIRST)).some(f => f.code === 'deprecation-invalid'))
  assert.ok(deadlines(announcement, ...nextMinors, removed('07')).some(f => f.code === 'removal-target-missing'))
  assert.ok(deadlines(issued('1.11.0', '01', { status: 'deprecated' })).some(f => f.code === 'deprecation-invalid'))
})

test('次版本计数排除补丁、候选、重复、日期倒置、移除版本及移除后版本', () => {
  const rows = [
    announcement, nextMinors[0], nextMinors[0], issued('1.14.1', '04'),
    { version: '1.15.0', status: 'candidate', experimental: [] },
    issued('1.16.0', '08'), issued('1.17.0', '01'),
    issued('1.18.0', '07', { removals: [SECOND] }), issued('1.19.0', '07'),
  ]
  assert.ok(deadlines(...rows).some(f => f.code === 'removal-minor-span-insufficient' && /仅经过 1 个/.test(f.message)))
})

test('不可借未来日期、无效日期或补填发行记录伪造时间与跨度', () => {
  const rows = [announcement, ...nextMinors, removed('07', SECOND)]
  assert.ok(validateRemovalDeadlines(rows, '2026-01-06', CTX).some(f => f.code === 'removal-too-early'))
  const invalid = { ...announcement, releasedAt: '2025-02-29' }
  assert.ok(deadlines(invalid, ...nextMinors, removed('07', SECOND)).length > 0)
  assert.ok(compareReleases(nextMinors, [announcement, ...nextMinors], CTX).some(f => f.code === 'release-history-mutated'))
})

test('候选移除只预检，采用本次评估日；已发行的历史移除不能靠时间流逝转绿', () => {
  const before = [announcement, ...nextMinors]
  const candidate = { version: '2.0.0', status: 'candidate', removals: [SECOND], experimental: [] }
  assert.deepEqual(failureCodes(validateRemovalDeadlines([...before, candidate], '2026-01-06', CTX)), ['removal-too-early'])
  assert.deepEqual(validateRemovalDeadlines([...before, candidate], '2026-01-07', CTX), [])
  assert.deepEqual(failureCodes(validateRemovalDeadlines([...before, removed('06', SECOND)], '2026-06-01', CTX)), ['removal-too-early'])
})

test('API 1.2.0 两项历史弃用仍关联原发行，重发声明不改变版本或起点', async () => {
  const catalog = await loadCandidateCatalog(REPO_ROOT)
  const history = catalog.ADDON_API_LEGACY_DEPRECATIONS
  assert.deepEqual(history.map(x => [x.target, x.version]), [[FIRST, '1.2.0'], [SECOND, '1.2.0']])
  const releases = catalog.ADDON_API_RELEASES.filter(r => ['1.2.0', '1.3.0', '1.4.0'].includes(r.version))
  assert.equal(releases[0].deprecations, undefined, '既有发行台账不回填')
  const repeat = { ...announcement, releasedAt: '2026-11-11', deprecations: [notice(FIRST)] }
  const evaluate = releasedAt => validateRemovalDeadlines(
    [...releases, repeat, { ...removed('01', FIRST, SECOND), releasedAt }], '2026-11-17', CTX, history,
  )
  assert.deepEqual(failureCodes(evaluate('2026-11-16')), ['removal-too-early', 'removal-too-early'])
  assert.deepEqual(evaluate('2026-11-17'), [])
})

test('台账版本号非法被拒：ledger-version-malformed（不把 Vsidian 本体版本当 API 跨度）', () => {
  const releases = [{ version: '0.11.0-vscode', status: 'candidate', summary: 'a', experimental: [] }]
  assert.ok(validateRemovalDeadlines(releases, '2026-04-01', CTX).some((f) => f.code === 'ledger-version-malformed'))
})

// ---------------------------------------------------------------------------
// 3. 签名文本与验证关联
// ---------------------------------------------------------------------------

test('签名声明文本收窄被拒：signature-declaration-changed', () => {
  const module = 'src/shared/addonIdentity.ts'
  const symbol = 'ADDON_IDENTITY_MANIFEST_VERSION'
  const original = BASELINE.declarations[module][symbol]
  const extracted = new Map([[module, new Map([[symbol, original.replace('= 1', '= 2')]])]])
  assert.ok(
    checkSignatureTexts(BASELINE, extracted, CTX).some((f) => f.code === 'signature-declaration-changed' && f.entry !== null),
  )
})

test('签名符号消失被拒：signature-symbol-missing（模块或符号不可得）', () => {
  const module = 'src/shared/addonSettings.ts'
  const symbol = 'AddonSettingValue'
  const extracted = new Map([[module, new Map()]])
  const failures = checkSignatureTexts(BASELINE, extracted, CTX)
  assert.ok(failures.some((f) => f.code === 'signature-symbol-missing' && f.target === symbol))
})

test('验证关联文件缺失被拒：verification-file-missing（删测试不能消除语义关联）', () => {
  const failures = checkVerificationFiles('/definitely/not/a/real/root', BASELINE.entries, CTX)
  assert.ok(failures.length > 0)
  assert.ok(failures.every((f) => f.code === 'verification-file-missing'))
})

test('真实仓库树的验证关联文件全部在场（正向基准）', () => {
  assert.deepEqual(checkVerificationFiles(REPO_ROOT, BASELINE.entries, CTX), [])
})

// ---------------------------------------------------------------------------
// 4. API 版本绑定（独立 API 版本，不按 Vsidian 本体版本计算）
// ---------------------------------------------------------------------------

test('宿主 API 版本不在台账被拒：api-version-not-in-ledger', () => {
  assert.ok(checkApiVersionBinding('2.5.0', BASELINE.releases, CTX).some((f) => f.code === 'api-version-not-in-ledger'))
})

test('台账超前宿主实现被拒：ledger-ahead-of-host（文档不得声称宿主未提供的面）', () => {
  const releases = [
    ...structuredClone(BASELINE.releases),
    { version: '9.9.9', status: 'candidate', summary: '超前', experimental: [] },
  ]
  assert.ok(checkApiVersionBinding(HOST_API_VERSION, releases, CTX).some((f) => f.code === 'ledger-ahead-of-host'))
})

test('宿主版本与台账一致时零失败（正向基准）', () => {
  assert.deepEqual(checkApiVersionBinding(HOST_API_VERSION, BASELINE.releases, CTX), [])
})

// ---------------------------------------------------------------------------
// 5. 可信基线验证：bootstrap（真实仓库 git 锚定）
// ---------------------------------------------------------------------------

test('真实 bootstrap 基线经 git 对象复验一致（锚定内容零差异）', async () => {
  const failures = await verifyAddonApiBaseline(BASELINE, repoHistory, CTX)
  assert.deepEqual(failures, [])
})

test('篡改基线条目被拒：baseline-entry-extra / baseline-entry-missing / 字段漂移', async () => {
  const extra = structuredClone(BASELINE)
  const ghost = structuredClone(extra.entries[0])
  ghost.id = 'ghost-entry-not-in-anchor'
  extra.entries.push(ghost)
  assert.ok((await verifyAddonApiBaseline(extra, repoHistory, CTX)).some((f) => f.code === 'baseline-entry-extra'))

  const missing = structuredClone(BASELINE)
  missing.entries = missing.entries.slice(1)
  assert.ok((await verifyAddonApiBaseline(missing, repoHistory, CTX)).some((f) => f.code === 'baseline-entry-missing'))

  const drifted = structuredClone(BASELINE)
  drifted.entries[0].purpose = '被当前树改写的基线'
  assert.ok((await verifyAddonApiBaseline(drifted, repoHistory, CTX)).some((f) => f.code === 'baseline-entry-field-mismatch'))
})

test('篡改基线声明文本被拒：baseline-declaration-mismatch', async () => {
  const tampered = structuredClone(BASELINE)
  const module = 'src/shared/addonIdentity.ts'
  tampered.declarations[module][Object.keys(tampered.declarations[module])[0]] = 'export const __tampered = 1'
  assert.ok(
    (await verifyAddonApiBaseline(tampered, repoHistory, CTX)).some((f) => f.code === 'baseline-declaration-mismatch'),
  )
})

test('G01：删签名快照（单符号、整模块、整表）均不能通过 Git 基线复验', async () => {
  for (const scope of ['symbol', 'module', 'table']) {
    const tampered = structuredClone(BASELINE)
    if (scope === 'symbol') delete tampered.declarations['src/shared/addonIdentity.ts'].AddonIdentityDeclaration
    else if (scope === 'module') delete tampered.declarations['src/shared/addonIdentity.ts']
    else delete tampered.declarations
    const failures = await verifyAddonApiBaseline(tampered, repoHistory, CTX)
    assert.ok(failures.some((f) => f.code === 'baseline-declaration-missing'), scope)
  }
})

test('G01：签名比较遇到缺失的历史声明必须失败，不能接受收窄候选', () => {
  const tampered = structuredClone(BASELINE)
  const module = 'src/shared/addonIdentity.ts'
  const symbol = 'AddonIdentityDeclaration'
  const extracted = new Map(Object.entries(BASELINE.declarations).map(([m, declarations]) => [m, new Map(Object.entries(declarations))]))
  extracted.get(module).set(symbol, BASELINE.declarations[module][symbol].replace('api: string', "api: '^9.0.0'"))
  delete tampered.declarations[module][symbol]
  assert.ok(checkSignatureTexts(tampered, extracted, CTX).some((f) => f.code === 'signature-baseline-missing' && f.target === symbol))
})

test('篡改基线台账快照被拒：baseline-release-mismatch（含日期伪造）', async () => {
  const tampered = structuredClone(BASELINE)
  tampered.releases[0].releasedAt = '2026-01-01'
  assert.ok((await verifyAddonApiBaseline(tampered, repoHistory, CTX)).some((f) => f.code === 'baseline-release-mismatch'))
})

test('锚点不可达不被静默接受：baseline-anchor-unreachable（无 git / 浅克隆 / 伪造 SHA）', async () => {
  const broken = {
    showCommitFile: () => null,
    resolveCommit: () => null,
  }
  const failures = await verifyAddonApiBaseline(BASELINE, broken, CTX)
  assert.ok(failures.some((f) => f.code === 'baseline-anchor-unreachable'))
  assert.ok(failures.length > 0, 'git 数据不可用必须失败，不得降级通过')
})

test('伪造发行锚点被拒：bootstrap 基线声称 release 模式须有真实 tag 与台账发行记录', async () => {
  const fake = structuredClone(BASELINE)
  fake.meta.mode = 'release'
  fake.meta.anchor = {
    kind: 'tag',
    tag: 'api-1.0.0',
    sha: BASELINE.meta.anchor.sha,
    apiVersion: '1.0.0',
    releasedAt: '2026-01-01',
  }
  const failures = await verifyAddonApiBaseline(fake, repoHistory, CTX)
  assert.ok(failures.length > 0, '未真实发行的版本不得伪造 release 锚点（tag 不存在或台账非 released）')
})

// ---------------------------------------------------------------------------
// 6. 隔离 Git fixture：bootstrap 与 release 两条路径的独立证据
//    （fixture 仓库内的标签一律 fixture/ 前缀——不把测试标签当真实 SDK 发行）
// ---------------------------------------------------------------------------

const FIXTURE_TAG = 'fixture/api-1.0.0'

/** 最小可编译清单 fixture（运行时值即可——快照派生不依赖类型层） */
function fixtureCatalogText(released) {
  const releases = released
    ? `[{ version: '1.0.0', status: 'released', releasedAt: '2026-01-01', summary: 'fixture 发行', experimental: [] }]`
    : `[{ version: '1.0.0', status: 'candidate', summary: 'fixture 候选', experimental: [] }]`
  return `
export const ADDON_API_GROUPS = [
  { id: 'discovery', title: '发现与安装', scope: 'fixture', order: 1 },
]
export const ADDON_API_ENTRIES = [
  {
    id: 'fixture-demo-api',
    group: 'discovery',
    title: 'fixture 演示接口',
    layer: 'stable-candidate',
    endpoints: ['host'],
    signatures: [{ module: 'src/shared/fixtureDemo.ts', symbols: ['fixtureDemoApi'] }],
    purpose: 'fixture 演示用途。',
    semantics: { errors: '一种拒绝' },
    verification: ['test/unit/fixtureDemo.test.ts'],
    introduced: '#fixture',
  },
]
export const ADDON_API_RELEASES = ${releases}
export const ADDON_API_REMOVAL_RULE = 'fixture 移除规则'
export function validateAddonApiCatalog() {
  return []
}
`
}

function initFixtureRepo(catalogText, extraFiles = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'vsidian-t14-fixture-'))
  const git = (args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
  git(['init', '-q'])
  const files = {
    'src/shared/addonApiCatalog.ts': catalogText,
    'src/shared/fixtureDemo.ts': 'export function fixtureDemoApi(): void {}\n',
    'test/unit/fixtureDemo.test.ts': '// fixture 验证文件\n',
    ...extraFiles,
  }
  for (const [rel, content] of Object.entries(files)) {
    const to = path.join(dir, rel)
    mkdirSync(path.dirname(to), { recursive: true })
    writeFileSync(to, content, 'utf8')
  }
  git(['add', '.'])
  git(['-c', 'user.name=t14-fixture', '-c', 'user.email=t14@fixture.invalid', 'commit', '-q', '-m', 'fixture baseline anchor'])
  return { dir, sha: git(['rev-parse', 'HEAD']).trim() }
}

test('隔离 Git 锚点冻结策略生效公告、弃用对象、替代方案及移除对象', async () => {
  const releases = [announcement, ...nextMinors, removed('07', SECOND)]
  const source = fixtureCatalogText(true).replace(/^export const ADDON_API_RELEASES = .*$/m,
    'export const ADDON_API_RELEASES = ' + JSON.stringify(releases))
  const { dir, sha } = initFixtureRepo(source)
  try {
    const gitAccess = realGitAccess(dir)
    const baseline = await emitAddonApiBaseline({ gitAccess, anchorRef: sha })
    assert.deepEqual(await verifyAddonApiBaseline(baseline, gitAccess, CTX), [])
    assert.deepEqual(compareReleases(baseline.releases, releases, CTX), [])
    for (const change of [
      rows => delete rows[0].removalPolicy,
      rows => { rows[0].deprecations[0].target = FIRST },
      rows => { rows[0].deprecations[0].replacement = '篡改' },
      rows => { rows[3].removals[0] = FIRST },
    ]) {
      const altered = structuredClone(releases)
      change(altered)
      assert.deepEqual(failureCodes(compareReleases(baseline.releases, altered, CTX)), ['release-history-mutated'])
    }
    delete baseline.releases[0].deprecations
    assert.deepEqual(failureCodes(await verifyAddonApiBaseline(baseline, gitAccess, CTX)), ['baseline-release-mismatch'])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('bootstrap 路径（隔离 git 仓库）：从提交锚点发射基线并复验通过；基线被改则失败', async () => {
  const { dir, sha } = initFixtureRepo(fixtureCatalogText(false))
  try {
    const access = realGitAccess(dir)
    const baseline = await emitAddonApiBaseline({
      gitAccess: access,
      mode: 'bootstrap',
      anchorRef: sha,
      baselineVersion: 'fixture-bootstrap-1',
      guardManifest: { requiredFiles: [] },
    })
    assert.equal(baseline.meta.mode, 'bootstrap')
    assert.equal(baseline.meta.anchor.kind, 'commit')
    assert.equal(baseline.meta.anchor.sha, sha)
    assert.deepEqual(await verifyAddonApiBaseline(baseline, access, CTX), [])

    const tampered = structuredClone(baseline)
    tampered.entries[0].purpose = '篡改后的目标'
    assert.ok(
      (await verifyAddonApiBaseline(tampered, access, CTX)).some((f) => f.code === 'baseline-entry-field-mismatch'),
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('release 路径（隔离 git 仓库，fixture/ 前缀标签）：tag 锚点发行基线复验通过；tag 重打或日期伪造则失败', async () => {
  const { dir, sha } = initFixtureRepo(fixtureCatalogText(true))
  try {
    const git = (args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    git(['tag', FIXTURE_TAG])
    const access = realGitAccess(dir)
    const baseline = await emitAddonApiBaseline({
      gitAccess: access,
      mode: 'release',
      anchorRef: FIXTURE_TAG,
      apiVersion: '1.0.0',
      baselineVersion: 'fixture-api-1.0.0',
      guardManifest: { requiredFiles: [] },
    })
    assert.equal(baseline.meta.mode, 'release')
    assert.equal(baseline.meta.anchor.kind, 'tag')
    assert.equal(baseline.meta.anchor.sha, sha)
    assert.equal(baseline.meta.anchor.releasedAt, '2026-01-01')
    assert.deepEqual(await verifyAddonApiBaseline(baseline, access, CTX), [])

    // 基线日期被改（伪造发行时间）→ 与锚点台账不一致
    const dateFaked = structuredClone(baseline)
    dateFaked.meta.anchor.releasedAt = '2025-01-01'
    assert.ok(
      (await verifyAddonApiBaseline(dateFaked, access, CTX)).some((f) => f.code === 'baseline-release-date-mismatch'),
    )

    // tag 被删（锚点不可达）→ 不静默接受
    git(['tag', '-d', FIXTURE_TAG])
    assert.ok(
      (await verifyAddonApiBaseline(baseline, access, CTX)).some((f) => f.code === 'baseline-tag-unreachable'),
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('release 锚点指向的台账版本未真实发行被拒：baseline-release-not-released', async () => {
  const { dir } = initFixtureRepo(fixtureCatalogText(false))
  try {
    const git = (args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    git(['tag', FIXTURE_TAG])
    const access = realGitAccess(dir)
    const baseline = await emitAddonApiBaseline({
      gitAccess: access,
      mode: 'release',
      anchorRef: FIXTURE_TAG,
      apiVersion: '1.0.0',
      baselineVersion: 'fixture-api-1.0.0',
      guardManifest: { requiredFiles: [] },
    })
    assert.ok(
      (await verifyAddonApiBaseline(baseline, access, CTX)).some((f) => f.code === 'baseline-release-not-released'),
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

// ---------------------------------------------------------------------------
// 7. 候选树编排（sim tree 集成：端到端负向矩阵）
// ---------------------------------------------------------------------------

/** 删除清单条目对象整块（括号配平；目录内条目间的独立注释行保留，语法不破坏） */
function deleteCatalogEntry(id) {
  const file = path.join(deleteCatalogEntry.root, 'src/shared/addonApiCatalog.ts')
  const lines = readFileSync(file, 'utf8').split('\n')
  const start = lines.findIndex((l) => l.includes(`id: '${id}'`))
  if (start < 0) throw new Error(`候选树应含条目 ${id}`)
  let objStart = start
  while (!lines[objStart].includes('{')) objStart--
  let depth = 0
  let objEnd = objStart
  for (let i = objStart; i < lines.length; i++) {
    for (const ch of lines[i]) {
      if (ch === '{') depth++
      else if (ch === '}') depth--
    }
    if (depth === 0 && i > objStart) {
      objEnd = i
      break
    }
  }
  let removeEnd = objEnd
  while (removeEnd + 1 < lines.length && /^[),\s]*$/.test(lines[removeEnd + 1])) removeEnd++
  writeFileSync(file, [...lines.slice(0, objStart), ...lines.slice(removeEnd + 1)].join('\n'))
}

async function runOnSimTree(sim, extra = {}) {
  const reportPath = path.join(sim, '.t14-report.json')
  const report = await runAddonApiCompatCheck({
    root: sim,
    baselinePath: path.join(sim, path.relative(REPO_ROOT, BASELINE_PATH)),
    gitAccess: repoHistory,
    reportPath,
    ...extra,
  })
  return { report, reportPath, written: existsSync(reportPath) }
}

/** sim 树文本变异辅助：归一 CRLF 后读写（磁盘 Windows 检出为 CRLF，基线与提取器字节为 LF） */
function readSimText(sim, rel) {
  return readFileSync(path.join(sim, rel), 'utf8').replace(/\r\n/g, '\n')
}

function writeSimText(sim, rel, text) {
  writeFileSync(path.join(sim, rel), text, 'utf8')
}

test('恢复态（候选树与真实仓库同源）→ 全检查通过且报告落盘', async () => {
  const sim = buildSimTree()
  try {
    const { report, written } = await runOnSimTree(sim)
    assert.equal(report.ok, true, JSON.stringify(report.failures, null, 2))
    assert.ok(written)
    assert.ok(report.checks.length >= 8, '检查分项应覆盖自洽/条目/台账/期限/签名/关联/版本/参考/完整性')
  } finally {
    rmSync(sim, { recursive: true, force: true })
  }
})

test('候选树抹掉 1.2.0 历史索引不能让旧对象重新适用新策略', async () => {
  const sim = buildSimTree()
  try {
    const file = 'src/shared/addonApiCatalog.ts'
    const original = readSimText(sim, file)
    writeSimText(sim, file, original.replace(/^  \{ version: '1\.2\.0', target: 'themes-register#CODEX_THEME_ID', .*$/m, ''))
    const { report } = await runOnSimTree(sim)
    assert.ok(report.failures.some(f => f.code === 'release-history-mutated' && f.target === FIRST))
    writeSimText(sim, file, original + "\nADDON_API_LEGACY_DEPRECATIONS.push({ version: '1.2.0', target: 'views-editor', replacement: '伪造' })")
    const fabricated = await runOnSimTree(sim)
    assert.ok(fabricated.report.failures.some(f => f.code === 'release-history-mutated' && f.target === 'views-editor'))
  } finally {
    rmSync(sim, { recursive: true, force: true })
  }
})

test('删除接口 → 端到端拦截（entry-missing；报告 ok=false）', async () => {
  const sim = buildSimTree()
  try {
    deleteCatalogEntry.root = sim
    deleteCatalogEntry('manifest-declaration')
    const { report } = await runOnSimTree(sim)
    assert.equal(report.ok, false)
    assert.ok(report.failures.some((f) => f.code === 'entry-missing' && f.entry === 'manifest-declaration'))
  } finally {
    rmSync(sim, { recursive: true, force: true })
  }
})

test('收窄签名声明文本 → 端到端拦截（signature-declaration-changed）', async () => {
  const sim = buildSimTree()
  try {
    const module = 'src/shared/addonIdentity.ts'
    const text = readSimText(sim, module)
    const decl = BASELINE.declarations[module]['ADDON_IDENTITY_MANIFEST_VERSION']
    assert.ok(decl.includes('= 1'))
    writeSimText(sim, module, text.replace(decl, decl.replace('= 1', '= 2')))
    const { report } = await runOnSimTree(sim)
    assert.ok(report.failures.some((f) => f.code === 'signature-declaration-changed'))
    assert.equal(report.ok, false)
  } finally {
    rmSync(sim, { recursive: true, force: true })
  }
})

test('改变目标语义 → 端到端拦截（purpose-changed 经 esbuild 加载真实清单）', async () => {
  const sim = buildSimTree()
  try {
    const text = readSimText(sim, 'src/shared/addonApiCatalog.ts')
    const purpose = byId(BASELINE.entries, 'manifest-declaration').purpose
    assert.ok(text.includes(purpose))
    writeSimText(sim, 'src/shared/addonApiCatalog.ts', text.replace(purpose, `${purpose}（收窄）`))
    const { report } = await runOnSimTree(sim)
    assert.ok(report.failures.some((f) => f.code === 'purpose-changed' && f.entry === 'manifest-declaration'))
    assert.equal(report.ok, false)
  } finally {
    rmSync(sim, { recursive: true, force: true })
  }
})

test('未发布候选在候选树冒充发行 → 拦截（catalog-selfcheck：候选携带日期）', async () => {
  const sim = buildSimTree()
  try {
    const text = readSimText(sim, 'src/shared/addonApiCatalog.ts')
    writeSimText(
      sim,
      'src/shared/addonApiCatalog.ts',
      text.replace("version: '1.0.0',\n    status: 'candidate',", "version: '1.0.0',\n    status: 'candidate',\n    releasedAt: '2026-01-01',"),
    )
    const { report } = await runOnSimTree(sim)
    assert.ok(report.failures.some((f) => f.code === 'catalog-selfcheck'))
    assert.equal(report.ok, false)
  } finally {
    rmSync(sim, { recursive: true, force: true })
  }
})

test('删除验证关联测试文件 → 端到端拦截（verification-file-missing）', async () => {
  const sim = buildSimTree()
  try {
    rmSync(path.join(sim, 'test/unit/addonIdentity.test.ts'))
    const { report } = await runOnSimTree(sim)
    assert.ok(report.failures.some((f) => f.code === 'verification-file-missing'))
    assert.equal(report.ok, false)
  } finally {
    rmSync(sim, { recursive: true, force: true })
  }
})

test('遗漏开发指南 → 端到端拦截（guard-file-missing）', async () => {
  const sim = buildSimTree()
  try {
    rmSync(path.join(sim, 'docs/addons/developer-guide.md'))
    const { report } = await runOnSimTree(sim)
    assert.ok(report.failures.some((f) => f.code === 'guard-file-missing'))
    assert.equal(report.ok, false)
  } finally {
    rmSync(sim, { recursive: true, force: true })
  }
})

test('参考文档漂移 → 端到端拦截（reference-stale）', async () => {
  const sim = buildSimTree()
  try {
    const file = path.join(sim, 'docs/addons/api-reference.md')
    writeFileSync(file, readFileSync(file, 'utf8') + '\n手改的漂移内容\n')
    const { report } = await runOnSimTree(sim)
    assert.ok(report.failures.some((f) => f.code === 'reference-stale'))
    assert.equal(report.ok, false)
  } finally {
    rmSync(sim, { recursive: true, force: true })
  }
})

test('签名符号从事实源消失 → 端到端拦截（signature-symbol-missing）', async () => {
  const sim = buildSimTree()
  try {
    const module = 'src/shared/addonSettings.ts'
    const text = readSimText(sim, module)
    const decl = BASELINE.declarations[module]['AddonSettingValue']
    writeSimText(sim, module, text.replace(decl, ''))
    const { report } = await runOnSimTree(sim)
    assert.ok(report.failures.some((f) => f.code === 'signature-symbol-missing' && f.target === 'AddonSettingValue'))
    assert.equal(report.ok, false)
  } finally {
    rmSync(sim, { recursive: true, force: true })
  }
})

// ---------------------------------------------------------------------------
// 8. 实验入口登记与首发证据（#859）
// ---------------------------------------------------------------------------

const lifecycleScript = path.join(REPO_ROOT, 'scripts/checkAddonApiLifecycle.mjs')
const catalogPath = 'src/shared/addonApiCatalog.ts'
const hostPath = 'src/host/addons/addonRegistry.ts'
const sdkPath = 'src/webview/addonPageLoader.ts'
// 模拟回执必须来自所复演版本的清单，不能把后续新增实验记到过去的 VSIX。
const fixtureExperiments = async root => (await loadCandidateCatalog(root)).ADDON_API_EXPERIMENTS

test('只读盘点从正式 Release + VSIX 追溯首发与转正交付，真实回执与台账一致', (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'vsidian-lifecycle-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const reportPath = path.join(dir, 'report.json')
  const result = spawnSync(process.execPath, [lifecycleScript, '--json', reportPath, '--now', '2026-12-19'], { encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr)
  const report = JSON.parse(readFileSync(reportPath, 'utf8'))
  assert.equal(report.now, '2026-12-19')
  assert.equal(report.candidateVersion, JSON.parse(readSimText(REPO_ROOT, 'package.json')).version)
  for (const entry of ['cm6', 'headingFold', 'viewIdentity', 'syntax', 'hostSettings']) {
    const item = report.items.find((row) => row.entry === entry)
    assert.ok(item.runtimeAvailable)
    assert.equal(item.version, entry === 'cm6' ? '1.1.0' : '1.0.0')
    assert.equal(item.firstShipment.version, '1.0.0')
    assert.equal(item.firstShipment.publishedAt, '2026-10-14T04:59:13Z')
    assert.equal(item.firstShipment.assetId, 639277601)
    assert.equal(item.stableRelease?.version, '1.11.0')
    assert.equal(item.stableRelease?.releasedAt, '2026-12-16')
    assert.equal(item.stableRelease?.removalPolicy, '5-days')
    assert.equal(item.deliveryReceipt?.version, '1.23.0')
    assert.equal(item.deliveryReceipt?.assetId, 890780900)
    assert.equal(item.status, '稳定版已发布')
    assert.equal(item.blocked, false)
    assert.ok(result.stdout.includes(entry))
  }
  const cell = report.items.find(row => row.entry === 'suggestionCell')
  assert.equal(cell.runtimeAvailable, true)
  assert.equal(cell.version, '1.0.0')
  assert.equal(cell.firstShipment.version, '1.25.0')
  assert.equal(cell.firstShipment.publishedAt, '2026-12-19T03:29:41Z')
  assert.equal(cell.firstShipment.assetId, 904234063)
  assert.equal(cell.reviewAt, '2027-01-02')
  assert.equal(cell.daysUntilReview, 14)
  assert.equal(cell.status, '实验中')
  assert.equal(cell.blocked, false)
  for (const entry of ['suggestionPreview', 'suggestionLayout', 'suggestionRender']) {
    const item = report.items.find(row => row.entry === entry)
    assert.equal(item.runtimeAvailable, true)
    assert.equal(item.firstShipment.version, '1.23.0')
    assert.equal(item.firstShipment.publishedAt, '2026-12-16T14:11:40Z')
    assert.equal(item.firstShipment.assetId, 890780900)
    assert.equal(item.reviewAt, '2026-12-30')
    assert.equal(item.daysUntilReview, 11)
    assert.equal(item.status, '实验中')
    assert.equal(item.blocked, false)
  }
})

test('盘点输入无法读取仍留下失败报告，不能显示零项通过', (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'vsidian-lifecycle-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const result = spawnSync(process.execPath, [lifecycleScript, '--root', dir], { encoding: 'utf8' })
  assert.equal(result.status, 1)
  const report = JSON.parse(readSimText(dir, 'out/test/addon-api-lifecycle-report.json'))
  assert.equal(report.ok, false)
  assert.equal(report.registrationOk, false)
  assert.equal(report.releaseAllowed, false)
  assert.ok(report.failures.length)
})

for (const [title, file, from, to, entry] of [
  ['宿主多出漏登入口', hostPath, 'cm6: ADDON_EXPERIMENTAL', "extra: '1.0.0', cm6: ADDON_EXPERIMENTAL", 'extra'],
  ['实际版本与登记错配', hostPath, "CM6_VERSION = '1.1.0'", "CM6_VERSION = '1.2.0'", 'cm6'],
  ['SDK 装配缺失', sdkPath, 'syntax: syntaxFacet,', '', 'syntax'],
  ['SDK 入口为空值', sdkPath, 'syntax: syntaxFacet,', 'syntax: undefined,', 'syntax'],
  ['SDK 入口为无值表达式', sdkPath, 'syntax: syntaxFacet,', 'syntax: void 0,', 'syntax'],
  ['SDK 条件装配为空对象', sdkPath, 'syntax: syntaxFacet,', "syntax: page === 'editor' ? {} : undefined,", 'syntax'],
  ['SDK 引用的局部变量为空', sdkPath, 'syntax: syntaxFacet,', 'syntax: missingFacet,', 'syntax'],
  ['SDK 引用未声明的环境注入', sdkPath, 'syntax: syntaxFacet,', 'syntax: env.syntax,', 'syntax'],
  ['SDK 条件常假', sdkPath, 'syntax: syntaxFacet,', 'syntax: false ? syntaxFacet : undefined,', 'syntax'],
  ['SDK 声明缺失', 'src/shared/addonPage.ts', 'readonly viewIdentity?: AddonViewIdentityFacet', '', 'viewIdentity'],
  ['公开条目与登记错配', catalogPath, "apiId: 'host-settings-experimental'", "apiId: 'missing'", 'hostSettings'],
  ['缺决定历史', catalogPath, 'decisions: [{', 'removed: [{', 'cm6'],
  ['决定缺字段', catalogPath, "stableApiId: 'page-cm6'", "stableApiId: ''", 'cm6'],
  ['首发改回候选', catalogPath, 'firstShipment: INITIAL_SHIPMENT', "firstShipment: { kind: 'pending' }", 'cm6'],
  ['候选冒充发行', catalogPath, 'firstShipment: INITIAL_SHIPMENT', "firstShipment: { kind: 'pending', publishedAt: '2026-01-01' }", 'cm6'],
  ['回执是草稿', 'test/addon-api/release-evidence.json', '"isDraft": false', '"isDraft": true', 'cm6'],
]) {
  test(`实验登记：${title}，兼容门禁指向 ${entry}`, async (t) => {
    const sim = buildSimTree()
    t.after(() => rmSync(sim, { recursive: true, force: true }))
    const text = readSimText(sim, file)
    assert.ok(text.includes(from))
    writeSimText(sim, file, text.replace(from, to))
    const { report } = await runOnSimTree(sim)
    assert.ok(report.failures.some((f) => f.code === 'experimental-registration' && f.entry === entry), JSON.stringify(report.failures))
  })
}

test('联想实验：保留声明、仅把装配改成 void 0 不能通过', async (t) => {
  const sim = buildSimTree()
  t.after(() => rmSync(sim, { recursive: true, force: true }))
  const loader = readSimText(sim, sdkPath)
  const broken = loader.replace(/suggestionPreview: page === 'editor'[\s\S]*?: undefined,/, 'suggestionPreview: void 0,')
  assert.notEqual(broken, loader)
  writeSimText(sim, sdkPath, broken)
  const { report } = await runOnSimTree(sim)
  assert.ok(report.failures.some(f => f.entry === 'suggestionPreview' && f.message.includes('装配')))
})

test('新候选待首发，旧缺证项保留原因；两者都不生成日期、决定或稳定发行记录', async (t) => {
  const sim = buildSimTree()
  t.after(() => rmSync(sim, { recursive: true, force: true }))
  const mod = await loadCandidateCatalog(sim)
  const catalog = { ...mod, ADDON_API_EXPERIMENTS: structuredClone(mod.ADDON_API_EXPERIMENTS) }
  const experiment = catalog.ADDON_API_EXPERIMENTS.find((e) => e.entry === 'cm6')
  const inspect = () => inspectAddonApiLifecycle({ root: sim, catalog, now: '2026-12-16', candidateVersion: '2.0.0' })
  // 隔离出无历史证据的存量入口，不把本测试树的假设混入真实发行记录。
  const receipts = JSON.parse(readSimText(sim, 'test/addon-api/release-evidence.json'))
  for (const receipt of receipts) delete receipt.experimental.cm6
  writeSimText(sim, 'test/addon-api/release-evidence.json', JSON.stringify(receipts))
  experiment.decisions = []
  experiment.firstShipment = { kind: 'unknown', reason: '原始产物缺失' }
  const unknown = inspect().items.find((i) => i.entry === 'cm6')
  assert.equal(unknown.status, '待人工盘点')
  assert.match(unknown.nextAction, /原始产物缺失/)
  assert.equal(unknown.blocked, true)
  experiment.decisions = [{ kind: 'extend', reason: '按现存证据继续验证', decidedAt: '2026-12-16', reviewAt: '2026-12-18' }]
  const reviewed = inspect().items.find((i) => i.entry === 'cm6')
  assert.equal(reviewed.blocked, false)
  assert.equal(reviewed.daysUntilReview, 2)
  assert.equal(reviewed.firstShipment.publishedAt, undefined)
  experiment.decisions = []
  // 将同一夹具变成从未进过台账的全新实验，不给候选制造正式日期。
  catalog.ADDON_API_RELEASES = mod.ADDON_API_RELEASES.map((r) => ({ ...r, experimental: r.experimental.filter((e) => e.entry !== 'cm6') }))
  experiment.firstShipment = { kind: 'pending' }
  const candidate = inspect().items.find((i) => i.entry === 'cm6')
  assert.equal(candidate.status, '待首次发布')
  assert.equal(candidate.blocked, false)
  for (const row of [unknown, candidate]) {
    assert.equal(row.firstShipment.publishedAt, undefined)
    assert.deepEqual(row.decisions, [])
    assert.equal(row.stableRelease, null)
  }
})

test('隔离 Git 仓库没有正式发布标签，不能把候选中的发行证据当作已核实', async (t) => {
  const { dir } = initFixtureRepo(fixtureCatalogText(false))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const report = inspectAddonApiLifecycle({
    root: REPO_ROOT, catalog: await loadCandidateCatalog(REPO_ROOT), gitAccess: realGitAccess(dir),
  })
  assert.equal(report.ok, false)
  assert.match(report.failures[0].message, /v1\.0\.0 不可达/)
  assert.equal(report.items.find((row) => row.entry === 'cm6').firstShipment.kind, 'unknown')
})

// ---------------------------------------------------------------------------
// 9. 首次复核与显式延期（#863）
// ---------------------------------------------------------------------------

test('实验复核：D+13 提醒，D+14 和 D+15 阻止补丁发行；日常门禁不随日期变化', async (t) => {
  const sim = buildUndecidedTree()
  t.after(() => rmSync(sim, { recursive: true, force: true }))
  const candidateVersion = '1.0.1'
  const reportPath = path.join(sim, 'report.json')
  const gitAccess = { ...repoHistory, packageCommitsSince: () => [] }
  for (const [now, days] of [['2026-10-27', 1], ['2026-10-28', 0], ['2026-10-29', -1], ['2027-01-01', -65]]) {
    const report = await runAddonApiLifecycleCheck({
      root: sim, gitAccess, now, candidateVersion, reportPath,
      baselinePath: path.join(sim, path.relative(REPO_ROOT, BASELINE_PATH)),
    })
    assert.equal(report.registrationOk, true, JSON.stringify(report.failures))
    assert.deepEqual(report.failures, [])
    assert.equal(report.candidateVersion, candidateVersion)
    assert.equal(report.releaseAllowed, days > 0)
    const item = report.items.find((i) => i.entry === 'headingFold')
    assert.equal(item.reviewAt, '2026-10-28')
    assert.equal(item.daysUntilReview, days)
    assert.equal(item.blocked, days <= 0)
    assert.ok(item.reason && item.nextAction.includes('ADDON_API_EXPERIMENTS'))
    assert.deepEqual(JSON.parse(readFileSync(reportPath, 'utf8')), report)
  }
  for (const now of ['2026-10-27', '2026-10-29']) {
    const { report } = await runOnSimTree(sim, { now })
    assert.equal(report.ok, true, JSON.stringify(report.failures))
  }
})

test('实验复核：升级实验版本不重置首发，延期后按明示日期再次到期，不随查询自动顺延', async (t) => {
  const sim = buildUndecidedTree()
  t.after(() => rmSync(sim, { recursive: true, force: true }))
  const mod = await loadCandidateCatalog(sim)
  const catalog = { ...mod, ADDON_API_EXPERIMENTS: structuredClone(mod.ADDON_API_EXPERIMENTS) }
  const record = catalog.ADDON_API_EXPERIMENTS.find((e) => e.entry === 'cm6')
  const inspect = (now) => inspectAddonApiLifecycle({ root: sim, catalog, now, candidateVersion: '1.0.1' })
  const item = (now) => inspect(now).items.find((i) => i.entry === 'cm6')
  writeSimText(sim, hostPath, readSimText(sim, hostPath).replace("CM6_VERSION = '1.1.0'", "CM6_VERSION = '1.2.0'"))
  record.version = '1.2.0'
  assert.deepEqual(inspect('2026-10-28').failures, [])
  assert.equal(item('2026-10-28').blocked, true)
  record.decisions.push({ kind: 'extend', decidedAt: '2026-10-29', reason: '等待兼容验证', reviewAt: '2026-11-02' })
  assert.equal(item('2026-10-28').blocked, true, '未来决定不能放行')
  assert.equal(item('2026-10-29').blocked, false)
  assert.equal(item('2026-11-01').daysUntilReview, 1)
  assert.equal(item('2026-11-02').blocked, true)
  assert.equal(item('2026-12-02').reviewAt, '2026-11-02')
  record.decisions.push({ kind: 'extend', decidedAt: '2026-12-02', reason: '追加交叉验证', reviewAt: '2026-12-05' })
  assert.equal(item('2026-12-02').blocked, false)
  assert.equal(item('2026-12-05').blocked, true)
  assert.equal(record.decisions.length, 2)
})

test('实验复核：空理由、非日历日期、倒序和无效延长期不能被后续决定掩盖', async () => {
  const mod = await loadCandidateCatalog(REPO_ROOT)
  const catalog = { ...mod, ADDON_API_EXPERIMENTS: structuredClone(mod.ADDON_API_EXPERIMENTS) }
  const record = catalog.ADDON_API_EXPERIMENTS.find((e) => e.entry === 'cm6')
  const valid = { kind: 'extend', decidedAt: '2026-10-28', reason: '等待验证', reviewAt: '2026-11-02' }
  for (const [invalid, field] of [
    [{ reason: '  ' }, 'reason'], [{ decidedAt: '2026-10-13' }, 'decidedAt'],
    [{ decidedAt: '2026-10-32' }, 'decidedAt'], [{ reviewAt: '2026-11-31' }, 'reviewAt'],
    [{ reviewAt: '2026-10-28' }, 'reviewAt'], [{ reviewAt: '明天' }, 'reviewAt'],
    [{ decidedAt: '2026-11-04', reviewAt: '2026-11-05' }, 'decidedAt'],
  ]) {
    record.decisions = [{ ...valid, ...invalid }, { ...valid, decidedAt: '2026-11-03', reviewAt: '2026-12-01' }]
    const report = inspectAddonApiLifecycle({ root: REPO_ROOT, catalog, now: '2026-11-04' })
    assert.ok(report.failures.some((f) => f.entry === 'cm6' && f.message.includes(field)), JSON.stringify(invalid))
    assert.equal(report.items.find((i) => i.entry === 'cm6').blocked, true)
  }
})

test('实验复核：到期命令保留报告并明确给出日期、阻塞原因与处理入口', (t) => {
  const dir = buildUndecidedTree({
    parent: path.join(REPO_ROOT, 'out/test'),
    extra: ['scripts/checkAddonApiLifecycle.mjs', 'scripts/addonApiLifecycle.mjs', 'scripts/styleContractCheck.mjs'],
  })
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const reportPath = path.join(dir, 'report.json')
  const result = spawnSync(process.execPath, [path.join(dir, 'scripts/checkAddonApiLifecycle.mjs'), '--json', reportPath, '--now', '2026-10-29'], { encoding: 'utf8' })
  assert.equal(result.status, 1)
  assert.match(result.stdout, /阻塞.*cm6.*2026-10-28.*逾期 1 天.*ADDON_API_EXPERIMENTS/)
  const report = JSON.parse(readFileSync(reportPath, 'utf8'))
  assert.equal(report.registrationOk, true)
  assert.equal(report.releaseAllowed, false)
})

// ---------------------------------------------------------------------------
// 10. 历史决定只能追加（#863）
// ---------------------------------------------------------------------------

test('实验复核：按隔离 Git 锚点保护既有决定与随包证据，不冻结后续追加', async (t) => {
  const evidence = 'test/addon-api/release-evidence.json'
  const sim = buildUndecidedTree()
  t.after(() => rmSync(sim, { recursive: true, force: true }))
  const decision = { kind: 'extend', decidedAt: '2026-10-28', reason: '交叉验证', reviewAt: '2026-11-02' }
  const second = { kind: 'extend', decidedAt: '2026-11-02', reason: '验证修订', reviewAt: '2026-11-05' }
  const catalog = readSimText(sim, catalogPath)
  const withDecisions = (...records) => catalog.replace('decisions: []', `decisions: ${JSON.stringify(records)}`)
  const before = JSON.parse(readSimText(sim, path.relative(REPO_ROOT, BASELINE_PATH)))
  const real = repoHistory
  // 只替换决定历史。签名源必须来自原基线锚点，不能借用当前工作树的声明。
  const declarations = Object.keys(before.declarations).map(file => [file, real.showCommitFile(before.meta.anchor.sha, file)])
  const { dir, sha } = initFixtureRepo(withDecisions(decision), {
    ...Object.fromEntries(declarations),
    [evidence]: readSimText(sim, evidence),
  })
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const fixture = realGitAccess(dir)
  const gitAccess = {
    ...real,
    showCommitFile: (ref, file) => (ref === sha ? fixture : real).showCommitFile(ref, file),
  }
  const baselinePath = path.join(sim, 'baseline.json')
  writeFileSync(baselinePath, JSON.stringify({ ...before, meta: { ...before.meta, anchor: { ...before.meta.anchor, sha, ref: sha } } }))
  const query = () => runAddonApiLifecycleCheck({ root: sim, baselinePath, gitAccess, now: '2026-11-03' })
  writeSimText(sim, catalogPath, withDecisions(decision, second))
  const appended = await query()
  assert.equal(appended.checks.find(check => check.id === 'baseline-verification')?.status, 'pass', JSON.stringify(appended.failures))
  assert.equal(appended.registrationOk, true)
  writeSimText(sim, catalogPath, withDecisions({ ...decision, reason: '换理由' }, second))
  assert.equal((await query()).registrationOk, false)
  const { report } = await runOnSimTree(sim, { baselinePath, gitAccess })
  assert.ok(report.failures.some((f) => f.entry === 'cm6' && f.message.includes('决定历史')))
  writeSimText(sim, catalogPath, withDecisions(decision))
  writeSimText(sim, evidence, readSimText(sim, evidence).replace('2026-10-14', '2026-10-15'))
  assert.ok((await query()).failures.some((f) => f.message.includes('发行证据')))
})

// ---------------------------------------------------------------------------
// 11. 转正和退役（#864）：仅操作隔离目录，标签与回执都是夹具。
// ---------------------------------------------------------------------------

const deliveryEvidence = 'test/addon-api/release-evidence.json'
const sdkShape = 'src/shared/addonPage.ts'
const identityPath = 'src/shared/addonIdentity.ts'
const promotion = {
  kind: 'promote', decidedAt: '2026-12-15', reason: '演示', migration: '改用 sdk.syntax',
  targetVersion: '1.11.0', targetHostVersion: '2.0.0', stableApiId: 'syntax-stable',
}
const retirement = {
  kind: 'retire', decidedAt: '2026-12-15', reason: '演示', migration: '停止调用',
  targetVersion: '2.0.0', scope: 'syntax', impact: '需移除旧版兼容声明',
}

function deliveryTree(t, decision) {
  const root = buildUndecidedTree()
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const replace = (file, from, to) => {
    const source = readSimText(root, file)
    assert.ok(source.includes(from), from)
    writeSimText(root, file, source.replace(from, to))
  }
  replace(catalogPath, "apiId: 'syntax-experimental', version: '1.0.0', firstShipment: INITIAL_SHIPMENT, decisions: []",
    `apiId: 'syntax-experimental', version: '1.0.0', firstShipment: INITIAL_SHIPMENT, decisions: [${JSON.stringify(decision)}]`)
  writeSimText(root, 'package.json', JSON.stringify({ version: '2.0.0' }))
  const inspect = async (candidateVersion = '2.0.0', gitAccess, now = '2027-02-03') => {
    const catalog = await loadCandidateCatalog(root)
    const report = inspectAddonApiLifecycle({ root, catalog, gitAccess, now, candidateVersion })
    return { ...report, item: report.items.find(row => row.entry === 'syntax') }
  }
  function preparePromotion() {
    replace(identityPath, "ADDON_API_VERSION = '1.10.0'", "ADDON_API_VERSION = '1.11.0'")
    replace(catalogPath, "version: '1.10.0',", `version: '1.11.0', status: 'candidate', experimental: [], summary: 'fixture' }, { version: '1.10.0',`)
    replace(catalogPath, "id: 'syntax-experimental',", `id: 'syntax-stable', layer: 'stable-candidate',
      group: 'page-sdk', endpoints: ['editor-page'], verification: ['test/unit/addonSyntaxApi.test.ts'],
      signatures: [{ module: 'src/shared/addonSyntaxApi.ts', symbols: ['AddonSyntaxFacet'] }] }, { id: 'syntax-experimental',`)
    replace(sdkShape, 'readonly experimental: {', 'readonly syntax?: AddonSyntaxFacet\n  readonly experimental: {')
    replace(sdkPath, 'experimental: { cm6: env.cm6', 'syntax: syntaxFacet, experimental: { cm6: env.cm6')
  }
  function withdraw() {
    replace(hostPath, 'syntax: ADDON_EXPERIMENTAL_SYNTAX_VERSION,', '')
    replace(sdkShape, 'readonly syntax?: AddonSyntaxFacet', '')
    replace(sdkPath, 'syntax: syntaxFacet,', '')
  }
  async function tag() {
    const git = args => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: 'pipe' }).trim()
    git(['init', '-q'])
    const commitFixture = () => git(['-c', 'user.name=fixture', '-c', 'user.email=fixture@example.invalid', 'commit', '-qm', 'fixture delivery'])
    writeSimText(root, 'package.json', JSON.stringify({ version: '1.22.2' }))
    git(['add', 'package.json'])
    commitFixture()
    const boundary = git(['rev-parse', 'HEAD'])
    writeSimText(root, 'package.json', JSON.stringify({ version: '2.0.0' }))
    git(['add', 'package.json', catalogPath, hostPath, sdkPath, sdkShape, identityPath, 'src/shared/addonSyntaxApi.ts'])
    commitFixture()
    git(['tag', 'fixture/v2.0.0'])
    const commit = git(['rev-parse', 'HEAD'])
    const local = realGitAccess(root)
    const history = repoHistory
    const gitAccess = {
      packageCommitsSince: ref => {
        assert.equal(ref, 'refs/tags/v1.22.2')
        return local.packageCommitsSince(boundary)
      },
      resolveCommit: ref => ref === 'refs/tags/v2.0.0' ? local.resolveCommit('refs/tags/fixture/v2.0.0') : history.resolveCommit(ref),
      showCommitFile: (sha, file) => (sha === commit ? local : history).showCommitFile(sha, file),
    }
    const previous = JSON.parse(readSimText(root, deliveryEvidence))
    // 模拟的是当前实现随 2.0.0 发行，不是重发 1.0.0。新实验也在这份夹具 VSIX 中。
    const experimental = Object.fromEntries((await fixtureExperiments(root)).map(({ entry, version }) => [entry, version]))
    if (decision.kind === 'retire') delete experimental.syntax
    const receipt = {
      tagName: 'v2.0.0', commit, databaseId: 123, publishedAt: '2027-02-01T09:00:00Z', isDraft: false, isPrerelease: false,
      asset: { name: 'vsidian-2.0.0.vsix', state: 'uploaded', size: 1024, id: 456 }, experimental,
      ...(decision.kind === 'promote' ? { stableApi: { version: '1.11.0', properties: ['syntax'] } } : {}),
    }
    const publish = (overrides = {}) => {
      const shipment = { ...receipt, ...overrides }
      writeSimText(root, deliveryEvidence, JSON.stringify([...previous, shipment]))
      if (shipment.asset.state === 'uploaded') {
        if (decision.kind === 'promote') {
          writeSimText(root, catalogPath, readSimText(root, catalogPath).replace(
            "version: '1.11.0', status: 'candidate'", `version: '1.11.0', status: 'released', releasedAt: '${shipment.publishedAt.slice(0, 10)}'`))
        }
        // 仅在隔离的回执树中补记新入口首发，原标签和历史回执不变。
        writeSimText(root, catalogPath, readSimText(root, catalogPath).replaceAll(
          /firstShipment:\s*\{\s*kind:\s*'pending'\s*\}/g, "firstShipment: { kind: 'published', version: '2.0.0' }"))
      }
    }
    return { gitAccess, publish }
  }
  return { root, inspect, preparePromotion, withdraw, replace, tag }
}

test('首发交付：Git 中首次候选允许同版重试，漏回执拦截补丁，实际回执才起算复核日', async t => {
  const { inspect, withdraw, tag } = deliveryTree(t, retirement)
  withdraw()
  const { gitAccess, publish } = await tag()
  const preview = async version => (await inspect(version, gitAccess)).items.find(i => i.entry === 'suggestionPreview')
  const retry = await preview('2.0.0')
  assert.equal(retry.blocked, false)
  assert.equal(retry.firstShipmentTarget, '2.0.0')
  assert.equal(retry.reviewAt, null)
  assert.deepEqual(retry.firstShipment, { kind: 'pending' })
  const next = await preview('2.0.1')
  assert.equal(next.blocked, true)
  assert.match(next.nextAction, /2\.0\.0.*Release.*VSIX/)
  assert.equal(next.reviewAt, null)
  publish()
  const received = await preview('2.0.1')
  assert.equal(received.blocked, false)
  assert.equal(received.reviewAt, '2027-02-15')
})

test('首发交付：发布时首发历史不可读就停止，不影响无时钟的日常检查', async t => {
  const sim = buildSimTree()
  t.after(() => rmSync(sim, { recursive: true, force: true }))
  const gitAccess = { ...repoHistory, packageCommitsSince() { throw Error('缺少首发历史') } }
  const check = await runAddonApiLifecycleCheck({ root: sim, gitAccess, now: '2026-10-27', candidateVersion: '2.0.0' })
  assert.equal(check.releaseAllowed, false)
  assert.match(JSON.stringify(check.failures), /缺少首发历史/)
  assert.equal((await runOnSimTree(sim, { gitAccess })).report.ok, true)
})

test('五项转正：候选须有实际稳定装配，未登记正式回执不得越过目标', async t => {
  const root = buildPrePromotionReleaseTree()
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const mod = await loadCandidateCatalog(root)
  const catalog = {
    ...mod,
    ADDON_API_RELEASES: [...mod.ADDON_API_RELEASES, { version: '1.11.0', status: 'candidate', experimental: [] }],
  }
  writeSimText(root, identityPath, readSimText(root, identityPath).replace("ADDON_API_VERSION = '1.10.0'", "ADDON_API_VERSION = '1.11.0'"))
  for (const candidateVersion of ['1.23.0', '1.23.1']) {
    const { failures, items } = inspectAddonApiLifecycle({ root, catalog, now: '2026-12-16', candidateVersion })
    assert.deepEqual(failures, [])
    for (const entry of ['cm6', 'headingFold', 'viewIdentity', 'syntax', 'hostSettings']) {
      const row = items.find(item => item.entry === entry)
      assert.equal(row.reason, candidateVersion === '1.23.0' ? '目标候选已就绪' : '已越过目标但缺正式发行证据', entry)
      assert.equal(row.blocked, candidateVersion !== '1.23.0', entry)
      assert.equal(row.stableRelease, null)
    }
  }
})

test('转正交付：候选已就绪也不能覆盖尚未生效的决定及阻塞原因', async t => {
  const { inspect, preparePromotion } = deliveryTree(t, promotion)
  preparePromotion()
  const { item, failures } = await inspect('2.0.0', undefined, '2026-12-14')
  assert.deepEqual(failures, [])
  assert.equal(item.blocked, true)
  assert.equal(item.status, '决定未生效')
  assert.match(item.reason, /晚于评估日/)
  assert.equal(item.stableRelease, null)
})

test('转正交付：目标未到只跟踪；目标到达要有版本绑定、公开签名与 SDK 装配', async t => {
  const { inspect, preparePromotion, replace } = deliveryTree(t, promotion)
  const future = (await inspect('1.22.0')).item
  assert.equal(future.pendingDelivery, true)
  assert.equal(future.blocked, false)
  assert.equal(future.stableRelease, null)
  const missing = (await inspect()).item
  assert.equal(missing.blocked, true)
  assert.match(missing.nextAction, /1\.11\.0/)
  preparePromotion()
  assert.equal((await inspect()).item.blocked, false)
  replace(sdkPath, 'syntax: syntaxFacet, experimental:', 'syntax: undefined, experimental:')
  assert.equal((await inspect()).item.blocked, true)
  replace(sdkPath, 'syntax: undefined, experimental:', 'syntax: void 0, experimental:')
  assert.equal((await inspect()).item.blocked, true)
  replace(sdkPath, 'syntax: void 0, experimental:', 'syntax: syntaxFacet, experimental:')
  replace(catalogPath, "symbols: ['AddonSyntaxFacet']", "symbols: ['MissingFacet']")
  assert.equal((await inspect()).item.blocked, true)
})

test('转正交付：无回执的目标版本不得预填正式日期', async t => {
  const { inspect, preparePromotion, replace } = deliveryTree(t, promotion)
  preparePromotion()
  replace(catalogPath, "version: '1.11.0', status: 'candidate'", "version: '1.11.0', status: 'released', releasedAt: '2027-02-01'")
  const { item } = await inspect()
  assert.equal(item.blocked, true)
  assert.match(item.nextAction, /candidate/)
})

test('转正交付：五项同标签跨 UTC 日重试，实际回执只允许落账一次，补丁可发', async t => {
  const root = buildPrePromotionReleaseTree({
    parent: path.join(REPO_ROOT, 'out/test'),
    extra: ['scripts/addonApiLifecycle.mjs', 'scripts/styleContractCheck.mjs'],
  })
  t.after(() => rmSync(root, { recursive: true, force: true }))
  writeSimText(root, 'package.json', JSON.stringify({ version: '1.23.0' }))
  const pending = "version: '1.11.0', status: 'candidate'"
  const text = readSimText(root, catalogPath).trimEnd()
  const candidate = text.slice(0, -1) + `  { ${pending}, experimental: [], summary: '五项转正' },\n]\n`
  writeSimText(root, catalogPath, candidate)
  writeSimText(root, identityPath, readSimText(root, identityPath).replace("ADDON_API_VERSION = '1.10.0'", "ADDON_API_VERSION = '1.11.0'"))
  // 候选、正式标签和运行检查时的工作树分开，不能用事后补写的公告代替原版。
  const policyNotice = '- 稳定 API 移除规则：自本版正式发行起，首次发布弃用声明及替代方案的能力须满 5 天；以前的声明仍须满 30 天，重新公告不改变起点。两者均须在移除前已发行至少两个后续 API 次版本。'
  const versionHeading = '## 1.11.0 - 2026-12-16'
  const withNotice = `${versionHeading}\n\n${policyNotice}\n- 五项转正\n`
  const withoutNotice = `${versionHeading}\n\n- 五项转正\n`
  writeSimText(root, 'CHANGELOG-API.md', withNotice)
  const files = [...Object.keys(BASELINE.declarations), deliveryEvidence, identityPath, sdkPath, hostPath, 'CHANGELOG-API.md']
  const { dir, sha } = initFixtureRepo(candidate, {
    ...Object.fromEntries(files.map(file => [file, readSimText(root, file)])),
    'package.json': readSimText(root, 'package.json'),
  })
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  // 发布标签在基线提交上，与候选锚点不是同一提交。
  execFileSync('git', ['-c', 'user.name=fixture', '-c', 'user.email=fixture@example.invalid',
    'commit', '--allow-empty', '-qm', 'fixture baseline'], { cwd: dir })
  execFileSync('git', ['tag', 'fixture/v1.23.0'], { cwd: dir })
  const tagSha = realGitAccess(dir).resolveCommit('refs/tags/fixture/v1.23.0')
  const local = cacheCommitFiles(realGitAccess(dir))
  const history = repoHistory
  const gitAccess = {
    packageCommitsSince: () => [sha],
    resolveCommit: ref => ref === 'refs/tags/v1.23.0' ? local.resolveCommit('refs/tags/fixture/v1.23.0')
      : ref === sha ? local.resolveCommit(ref) : history.resolveCommit(ref),
    showCommitFile: (ref, file) => (ref === sha || ref === tagSha ? local : history).showCommitFile(ref, file),
  }
  const baseline = await emitAddonApiBaseline({ anchorRef: sha, gitAccess })
  const baselinePath = path.join(root, 'baseline.json')
  writeFileSync(baselinePath, JSON.stringify(baseline))
  const generate = () => execFileSync(process.execPath, [path.join(root, 'scripts/genAddonApiRef.mjs')], { cwd: root })
  const check = (candidateVersion, now) => runAddonApiLifecycleCheck({ root, baselinePath, gitAccess, candidateVersion, now })
  generate()
  for (const now of ['2026-12-16', '2026-12-17']) {
    const retry = await check('1.23.0', now)
    assert.equal(retry.releaseAllowed, true, JSON.stringify(retry.failures))
    assert.equal(retry.items.find(row => row.entry === 'syntax').stableRelease, null)
  }
  const properties = ['cm6', 'headingFold', 'viewIdentity', 'syntax', 'hostSettings']
  const receipt = {
    tagName: 'v1.23.0', commit: tagSha, databaseId: 123, publishedAt: '2026-12-17T00:00:01Z', isDraft: false, isPrerelease: false,
    asset: { name: 'vsidian-1.23.0.vsix', state: 'uploaded', size: 1024, id: 456 },
    experimental: Object.fromEntries((await fixtureExperiments(root)).map(({ entry, version }) => [entry, version])),
    stableApi: { version: '1.11.0', properties },
  }
  const previous = JSON.parse(readSimText(root, deliveryEvidence))
  writeSimText(root, deliveryEvidence, JSON.stringify([...previous, receipt]))
  writeSimText(root, catalogPath, candidate
    .replace(pending, "version: '1.11.0', status: 'released', releasedAt: '2026-12-17', removalPolicy: '5-days'")
    .replaceAll("firstShipment: { kind: 'pending' }", "firstShipment: { kind: 'published', version: '1.23.0' }"))
  generate()
  writeSimText(root, 'package.json', JSON.stringify({ version: '1.23.1' }))
  const patch = await check('1.23.1', '2026-12-18')
  assert.equal(patch.releaseAllowed, true, JSON.stringify(patch.failures))
  for (const entry of properties) {
    assert.equal(patch.items.find(row => row.entry === entry).stableRelease.releasedAt, '2026-12-17')
  }
  // 只改变历史变更日志，当前树、签名、回执与两个锚点的其他文件不动。
  const withHistoricalLog = (log, ...commits) => ({
    ...gitAccess,
    showCommitFile: (ref, file) => commits.includes(ref) && file === 'CHANGELOG-API.md' ? log : gitAccess.showCommitFile(ref, file),
  })
  const commented = `## Unreleased - 开发中\n\n<!--\n${withNotice}-->\n`
  const hidden = await runAddonApiLifecycleCheck({
    root, baselinePath, gitAccess: withHistoricalLog(commented, sha, tagSha), candidateVersion: '1.23.1', now: '2026-12-18',
  })
  assert.equal(hidden.releaseAllowed, false, '候选与正式标签中仅存在于注释里的公告不能开启短期限')
  assert.ok(hidden.failures.some(f => f.message.includes('5 天规则公告')))
  for (const access of [
    withHistoricalLog(withoutNotice, sha), withHistoricalLog(withoutNotice, tagSha),
    withHistoricalLog(`## Unreleased - 开发中\n\n${policyNotice}\n${withoutNotice}`, tagSha),
    withHistoricalLog(withNotice.replace('1.11.0', '1.10.0'), tagSha),
    withHistoricalLog('~~~md\n' + withNotice + '~~~\n', sha),
    withHistoricalLog('```markdown\n' + withNotice + '```\n', tagSha),
    withHistoricalLog(withNotice.replace(/^/gm, '> '), tagSha),
  ]) {
    const denied = await runOnSimTree(root, { baselinePath, gitAccess: access })
    assert.equal(denied.report.ok, false)
    assert.ok(denied.report.failures.some(f => f.message.includes('5 天规则公告')))
  }
  const released = (await loadCandidateCatalog(root)).ADDON_API_RELEASES
  const altered = structuredClone(released)
  altered.at(-1).releasedAt = '2026-12-16'
  const refused = (before, after, items) => assert.ok(compareReleases(before, after, CTX, items)
    .some(f => f.code === 'release-history-mutated'))
  refused(baseline.releases, released, []) // 没有回执
  refused(baseline.releases, altered, patch.items) // 与 UTC 回执不符
  refused(released, altered, patch.items) // 已发行的日期不可改写
  altered.at(-1).releasedAt = '2026-12-17'
  altered.at(-1).removals = ['views-editor']
  refused(baseline.releases, altered, patch.items) // 不能夹带其他变更

  // 未公告不影响五项本身转正，但只能沿用旧期限。
  writeSimText(root, catalogPath, readSimText(root, catalogPath).replace(", removalPolicy: '5-days'", ''))
  generate()
  const ordinary = await runAddonApiLifecycleCheck({
    root, baselinePath, gitAccess: withHistoricalLog(withoutNotice, tagSha), candidateVersion: '1.23.1', now: '2026-12-18',
  })
  assert.equal(ordinary.releaseAllowed, true, JSON.stringify(ordinary.failures))
  refused(baseline.releases, released, ordinary.items) // 单凭转正回执不能激活新规
  const ordinaryVersion = (await loadCandidateCatalog(root)).ADDON_API_RELEASES.at(-1)
  const later = [issued('1.12.0', '02', { deprecations: [notice(SECOND)] }), ...nextMinors, removed('07', SECOND)]
    .map(r => ({ ...r, releasedAt: r.releasedAt.replace('2026-', '2027-') }))
  const evaluate = version => validateRemovalDeadlines([version, ...later], '2027-02-01', CTX)
  assert.ok(evaluate(ordinaryVersion).some(f => f.code === 'removal-too-early' && /须满 30 天/.test(f.message)))
  assert.deepEqual(evaluate(released.at(-1)), [])
})

test('转正交付：目标候选和打标构建不结案，上传失败可同版重试，缺回执不能换版', async t => {
  const { root, inspect, preparePromotion, tag } = deliveryTree(t, promotion)
  preparePromotion()
  const { gitAccess, publish } = await tag()
  writeSimText(root, 'vsidian-2.0.0.vsix', '仅本地构建')
  const retry = (await inspect('2.0.0', gitAccess)).item
  assert.equal(retry.blocked, false)
  assert.equal(retry.status, '已决定转正，待发布')
  assert.equal(retry.stableRelease, null)
  assert.equal((await inspect('2.0.1')).item.blocked, true)
  publish({ stableApi: { version: '1.11.0', properties: [] } })
  assert.equal((await inspect('2.0.1', gitAccess)).item.stableRelease, null)
  publish({ asset: { state: 'failed' } })
  assert.equal((await inspect('2.0.1', gitAccess)).item.blocked, true)
  publish()
  const future = await inspect('2.0.0', gitAccess, '2027-01-31')
  assert.equal(future.item.stableRelease, null, '不能用评估日之后的回执结案')
  assert.equal(future.item.blocked, true)
  const done = await inspect('2.0.1', gitAccess)
  assert.deepEqual(done.failures, [])
  assert.equal(done.item.runtimeAvailable, true, '仍提供兼容入口，不能从盘点消失')
  assert.equal(done.item.stableRelease.version, '1.11.0')
  assert.equal(done.item.deliveryReceipt.assetId, 456)
  assert.equal(done.item.pendingDelivery, false)
  assert.equal(done.item.blocked, false)
})

test('转正交付：当前树事后补出的稳定面不能代替标签里的发布事实', async t => {
  const { inspect, preparePromotion, tag } = deliveryTree(t, promotion)
  const { gitAccess, publish } = await tag()
  preparePromotion()
  publish()
  const invalid = await inspect('2.0.1', gitAccess)
  assert.equal(invalid.item.blocked, true)
  assert.equal(invalid.item.stableRelease, null)
  assert.ok(invalid.failures.length)
})

test('转正交付：不得借用决定前已发行的 API，后补类型也不能掩盖发布标签缺声明', async t => {
  const { inspect, preparePromotion, tag, replace } = deliveryTree(t, promotion)
  preparePromotion()
  const unissued = "version: '1.11.0', status: 'candidate'"
  const issued = "version: '1.11.0', status: 'released', releasedAt: '2026-11-01'"
  replace(catalogPath, unissued, issued)
  assert.equal((await inspect()).item.blocked, true)
  replace(catalogPath, issued, unissued)
  const module = 'src/shared/addonSyntaxApi.ts'
  replace(module, 'export interface AddonSyntaxFacet', 'export interface AbsentSyntaxFacet')
  const { gitAccess, publish } = await tag()
  replace(module, 'export interface AbsentSyntaxFacet', 'export interface AddonSyntaxFacet')
  publish()
  const report = await inspect('2.0.1', gitAccess)
  assert.equal(report.item.stableRelease, null)
  assert.match(report.item.reason, /签名/)
})

test('转正交付：不能追加延期决定掩盖未履行的转正或以空迁移说明放行', async t => {
  const { inspect, preparePromotion, replace } = deliveryTree(t, { ...promotion, migration: ' ' })
  preparePromotion()
  assert.ok((await inspect()).failures.some(f => f.entry === 'syntax' && f.message.includes('migration')))
  replace(catalogPath, JSON.stringify({ ...promotion, migration: ' ' }),
    JSON.stringify(promotion) + ", { kind: 'extend', decidedAt: '2027-01-01', reviewAt: '2027-03-01', reason: '改期' }")
  const report = await inspect('2.0.1')
  assert.ok(report.failures.some(f => f.message.includes('前一交付未完成')))
  assert.equal(report.item.blocked, true)
})

test('转正交付：兼容检查拒绝无本体目标的决定；缺签名源时报告保留逐项结论', async t => {
  const { targetHostVersion, ...incomplete } = promotion
  const { root, inspect, preparePromotion, replace } = deliveryTree(t, incomplete)
  const { report } = await runOnSimTree(root)
  assert.ok(report.failures.some(f => f.code === 'experimental-registration' && f.message.includes('targetHostVersion')))
  replace(catalogPath, JSON.stringify(incomplete), JSON.stringify({ ...incomplete, targetHostVersion }))
  preparePromotion()
  rmSync(path.join(root, 'src/shared/addonSyntaxApi.ts'))
  const missing = await inspect()
  assert.deepEqual(missing.items.map(row => row.entry).sort(), (await fixtureExperiments(root)).map(row => row.entry).sort())
  assert.equal(missing.item.blocked, true)
  assert.ok(missing.failures.some(f => f.entry === 'syntax' && f.message.includes('addonSyntaxApi.ts')))
})

for (const plan of [retirement, promotion]) {
  test(`未来交付：${plan.kind} 目标未到仍须提供全部实验面`, async t => {
    const { inspect, withdraw } = deliveryTree(t, plan)
    withdraw()
    const report = await inspect('1.22.3')
    assert.equal(report.item.blocked, true)
    assert.ok(report.failures.some(f => f.entry === 'syntax' && f.message.includes('装配')))
  })
}

test('退役交付：真实撤下宿主与两处 SDK 后仅允许同一候选；正式版本确实撤下才结案', async t => {
  const { inspect, withdraw, tag, replace } = deliveryTree(t, retirement)
  assert.equal((await inspect('1.22.0')).item.blocked, false)
  assert.equal((await inspect()).item.blocked, true)
  withdraw()
  const ready = await inspect()
  assert.deepEqual(ready.failures, [])
  assert.equal(ready.item.runtimeAvailable, false)
  assert.equal(ready.item.blocked, false)
  assert.equal(ready.item.pendingDelivery, true)
  assert.equal((await inspect('2.0.1')).item.blocked, true)
  const { gitAccess, publish } = await tag()
  publish()
  const done = await inspect('2.0.1', gitAccess)
  assert.deepEqual(done.failures, [])
  assert.equal(done.item.status, '已退役')
  assert.equal(done.item.pendingDelivery, false)
  assert.equal(done.item.deliveryReceipt.version, '2.0.0')
  assert.equal(done.item.stableRelease, null)
  replace(hostPath, 'cm6: ADDON_EXPERIMENTAL', "syntax: '1.0.0', cm6: ADDON_EXPERIMENTAL")
  assert.equal((await inspect('2.0.1', gitAccess)).item.blocked, true)
})

// ---------------------------------------------------------------------------
// 12. 工具标识
// ---------------------------------------------------------------------------

test('工具标识稳定（CI job 与报告消费的契约）', () => {
  assert.equal(TOOL_ID, 'checkAddonApiCompat')
})
