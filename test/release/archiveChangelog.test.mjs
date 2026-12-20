// scripts/archiveChangelog.mjs 契约测试（node --test，与 release.test.mjs 同先例）。
// 覆盖：默认三门槛（最近 N=10 版 / 近 30 天 / 至少最近 2 个次版本）、正文与变更链接
// 原样迁移、归档入口行、幂等性与增量归档、跨文件/单文件重复与乱序拦截、以及 CLI 退出码。
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import fs, { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'

import {
  DEFAULT_KEEP_COUNT,
  DEFAULT_KEEP_DAYS,
  DEFAULT_KEEP_MINORS,
  HISTORY_POINTER_LINE,
  HISTORY_POINTER_MARKER,
  HISTORY_URL,
  applyChangelogArchiveAtRoot,
  inspectChangelogArchiveAtRoot,
  parseChangelogDocument,
  planChangelogArchive,
} from '../../scripts/archiveChangelog.mjs'

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..')
const SCRIPT_PATH = path.join(REPO_ROOT, 'scripts/archiveChangelog.mjs')

function makeSection(version, date, body = `- 版本 ${version} 的用户可见更新。`) {
  return `## ${version} - ${date}\n\n${body}`
}

function makeChangelog({
  header = '# Changelog\n\n顶部说明段落。',
  unreleased = '## Unreleased - 开发中',
  sections = [],
  includePointer = false,
  links = [],
} = {}) {
  const parts = [header]
  if (unreleased !== null) parts.push(unreleased)
  for (const s of sections) parts.push(s)
  if (includePointer) parts.push(`${HISTORY_POINTER_MARKER}\n${HISTORY_POINTER_LINE}`)
  if (links.length) parts.push(`<!-- 变更链接\n${links.join('\n')}\n-->`)
  return `${parts.join('\n\n')}\n`
}

function makeHistory({
  header = '# Changelog History\n\n历史归档说明。',
  sections = [],
  links = [],
} = {}) {
  const parts = [header]
  for (const s of sections) parts.push(s)
  if (links.length) parts.push(`<!-- 变更链接\n${links.join('\n')}\n-->`)
  return `${parts.join('\n\n')}\n`
}

function runCli(args) {
  return spawnSync(process.execPath, [SCRIPT_PATH, ...args], { encoding: 'utf8' })
}

// ---------------------------------------------------------------------------
// 1. 默认阈值常量与三门槛保留规则
// ---------------------------------------------------------------------------

test('默认阈值常量：10 版 / 30 天 / 2 个次版本', () => {
  assert.equal(DEFAULT_KEEP_COUNT, 10)
  assert.equal(DEFAULT_KEEP_DAYS, 30)
  assert.equal(DEFAULT_KEEP_MINORS, 2)
  assert.equal(HISTORY_URL, 'https://github.com/ONEGAYI/vsidian/blob/main/CHANGELOG-HISTORY.md')
})

test('数量门槛：即使日期跨度全部超过 30 天，主文件仍至少保留最近 N=10 个已发布版本', () => {
  // 12 个版本，每版相隔 60 天（全部超过 30 天）；前 10 个保留，最旧 2 个归档
  const specs = [
    ['1.12.0', '2026-12-01'],
    ['1.11.0', '2026-10-01'],
    ['1.10.0', '2026-08-01'],
    ['1.9.0', '2026-06-01'],
    ['1.8.0', '2026-04-01'],
    ['1.7.0', '2026-02-01'],
    ['1.6.0', '2025-12-01'],
    ['1.5.0', '2025-10-01'],
    ['1.4.0', '2025-08-01'],
    ['1.3.0', '2025-06-01'],
    ['1.2.0', '2025-04-01'],
    ['1.1.0', '2025-02-01'],
  ]
  const md = makeChangelog({
    sections: specs.map(([v, d]) => makeSection(v, d)),
    links: [...specs].reverse().map(([v]) => `${v}: https://example.com/${v}`),
  })
  const plan = planChangelogArchive({ primaryMd: md })
  assert.equal(plan.errors.length, 0)
  assert.equal(plan.ok, false)
  assert.equal(plan.refDate, '2026-12-01')
  assert.deepEqual(plan.kept.map((r) => r.version), specs.slice(0, 10).map(([v]) => v))
  assert.deepEqual(plan.toArchive.map((r) => r.version), ['1.2.0', '1.1.0'])
})

test('天数门槛（30/31 天精确边界）：参考日起近 30 天内全部保留，第 31 天超出即归档', () => {
  const specs = [
    ['1.6.0', '2026-12-14'], // 0 天
    ['1.5.0', '2026-12-01'], // 13 天
    ['1.4.0', '2026-11-20'], // 24 天
    ['1.3.0', '2026-11-14'], // 恰 30 天 → 保留
    ['1.2.0', '2026-11-13'], // 31 天 → 超出
    ['1.1.0', '2026-10-01'], // 74 天 → 超出
  ]
  const md = makeChangelog({ sections: specs.map(([v, d]) => makeSection(v, d)) })
  const plan = planChangelogArchive({
    primaryMd: md,
    keepCount: 2,
    keepDays: 30,
    keepMinors: 2,
  })
  assert.equal(plan.errors.length, 0)
  assert.deepEqual(plan.kept.map((r) => r.version), ['1.6.0', '1.5.0', '1.4.0', '1.3.0'])
  assert.deepEqual(plan.toArchive.map((r) => r.version), ['1.2.0', '1.1.0'])

  // 指定 --now 向前推移，使 1.3.0 变为 31 天
  const shifted = planChangelogArchive({
    primaryMd: md,
    keepCount: 2,
    keepDays: 30,
    keepMinors: 2,
    now: '2026-12-15',
  })
  assert.equal(shifted.refDate, '2026-12-15')
  assert.deepEqual(shifted.kept.map((r) => r.version), ['1.6.0', '1.5.0', '1.4.0'])
  assert.deepEqual(shifted.toArchive.map((r) => r.version), ['1.3.0', '1.2.0', '1.1.0'])
})

test('次版本门槛（与 style-contract 双门槛对齐）：patch 密集时仍保留至少最近 2 个次版本全量', () => {
  const specs = [
    ['1.2.3', '2026-12-01'],
    ['1.2.2', '2026-10-01'],
    ['1.2.1', '2026-08-01'],
    ['1.2.0', '2026-06-01'],
    ['1.1.1', '2026-04-01'],
    ['1.1.0', '2026-02-01'],
    ['1.0.1', '2025-12-01'],
    ['1.0.0', '2025-10-01'],
  ]
  const md = makeChangelog({ sections: specs.map(([v, d]) => makeSection(v, d)) })
  // keepCount=2 且间隔全部 >30 天，但最近 2 个次版本（1.2.* 与 1.1.*）须完整保留
  const plan = planChangelogArchive({
    primaryMd: md,
    keepCount: 2,
    keepDays: 30,
    keepMinors: 2,
  })
  assert.equal(plan.errors.length, 0)
  assert.deepEqual(plan.kept.map((r) => r.version), ['1.2.3', '1.2.2', '1.2.1', '1.2.0', '1.1.1', '1.1.0'])
  assert.deepEqual(plan.toArchive.map((r) => r.version), ['1.0.1', '1.0.0'])
})

// ---------------------------------------------------------------------------
// 2. 原文零改动迁移、Unreleased 保留、变更链接拆分与归档入口行
// ---------------------------------------------------------------------------

test('原文迁移：保留顶部说明、非空 Unreleased 段、原字正文、拆分变更链接并追加 GitHub 绝对入口', () => {
  const body100 = [
    '首个版本说明，含 `<!-- 内联示例 -->` 与多级列表：',
    '',
    '### 新增',
    '',
    '- **主项**：细节一。',
    '  - 子项二（原样缩进）。',
  ].join('\n')
  const md = makeChangelog({
    header: '# Changelog\n\n自定义顶部说明，不得被改写。',
    unreleased: '## Unreleased - 开发中\n\n### 新增\n\n- 尚未发布的条目',
    sections: [
      makeSection('1.3.0', '2026-12-14', '- 1.3.0 更新'),
      makeSection('1.2.0', '2026-10-01', '- 1.2.0 更新'),
      makeSection('1.1.0', '2026-08-01', '- 1.1.0 更新'),
      makeSection('1.0.0', '2026-06-01', body100),
    ],
    links: [
      '1.0.0: https://github.com/ONEGAYI/vsidian/commits/v1.0.0',
      '1.1.0: https://github.com/ONEGAYI/vsidian/compare/v1.0.0...v1.1.0',
      '1.2.0: https://github.com/ONEGAYI/vsidian/compare/v1.1.0...v1.2.0',
      '1.3.0: https://github.com/ONEGAYI/vsidian/compare/v1.2.0...v1.3.0',
    ],
  })

  const plan = planChangelogArchive({
    primaryMd: md,
    keepCount: 2,
    keepDays: 30,
    keepMinors: 2,
  })
  assert.equal(plan.errors.length, 0)
  assert.deepEqual(plan.kept.map((r) => r.version), ['1.3.0', '1.2.0'])
  assert.deepEqual(plan.toArchive.map((r) => r.version), ['1.1.0', '1.0.0'])

  // 主文件保留顶部说明、Unreleased 正文、归档入口、且仅含保留版链接
  assert.ok(plan.nextPrimaryMd.includes('自定义顶部说明，不得被改写。'))
  assert.ok(plan.nextPrimaryMd.includes('## Unreleased - 开发中\n\n### 新增\n\n- 尚未发布的条目'))
  assert.ok(plan.nextPrimaryMd.includes(`${HISTORY_POINTER_MARKER}\n${HISTORY_POINTER_LINE}`))
  assert.ok(plan.nextPrimaryMd.includes(HISTORY_URL))
  assert.ok(plan.nextPrimaryMd.indexOf(HISTORY_POINTER_MARKER) < plan.nextPrimaryMd.indexOf('<!-- 变更链接'))
  assert.ok(plan.nextPrimaryMd.includes('1.2.0: https://github.com/ONEGAYI/vsidian/compare/v1.1.0...v1.2.0'))
  assert.ok(plan.nextPrimaryMd.includes('1.3.0: https://github.com/ONEGAYI/vsidian/compare/v1.2.0...v1.3.0'))
  assert.ok(!plan.nextPrimaryMd.includes('1.1.0: https://github.com/ONEGAYI/vsidian/compare/v1.0.0...v1.1.0'))
  assert.ok(!plan.nextPrimaryMd.includes('## 1.0.0 - 2026-06-01'))

  // 归档文件包含 1.1.0 与 1.0.0 原文（逐字符无改动）与对应链接
  assert.ok(plan.nextHistoryMd.includes(`## 1.0.0 - 2026-06-01\n\n${body100}`))
  assert.ok(plan.nextHistoryMd.indexOf('## 1.1.0 - 2026-08-01') < plan.nextHistoryMd.indexOf('## 1.0.0 - 2026-06-01'))
  assert.ok(plan.nextHistoryMd.includes('1.0.0: https://github.com/ONEGAYI/vsidian/commits/v1.0.0'))
  assert.ok(plan.nextHistoryMd.includes('1.1.0: https://github.com/ONEGAYI/vsidian/compare/v1.0.0...v1.1.0'))
  assert.ok(!plan.nextHistoryMd.includes('1.2.0: https://github.com/ONEGAYI/vsidian/compare/v1.1.0...v1.2.0'))
})

test('幂等性与增量归档：二跑无改动；后续新版发布使旧版滑出窗口时降序衔接到历史顶部', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'vsidian-archive-idem-'))
  try {
    const initial = makeChangelog({
      sections: [
        makeSection('1.3.0', '2026-12-01'),
        makeSection('1.2.0', '2026-10-01'),
        makeSection('1.1.0', '2026-08-01'),
        makeSection('1.0.0', '2026-06-01'),
      ],
      links: [
        '1.0.0: https://example.com/1.0.0',
        '1.1.0: https://example.com/1.1.0',
        '1.2.0: https://example.com/1.2.0',
        '1.3.0: https://example.com/1.3.0',
      ],
    })
    writeFileSync(path.join(dir, 'CHANGELOG.md'), initial, 'utf8')

    const opts = { keepCount: 2, keepDays: 30, keepMinors: 2 }
    const first = applyChangelogArchiveAtRoot(dir, opts)
    assert.equal(first.errors.length, 0)
    assert.deepEqual(first.toArchive.map((r) => r.version), ['1.1.0', '1.0.0'])
    assert.equal(first.wrotePrimary, true)
    assert.equal(first.wroteHistory, true)

    const primaryAfter1 = readFileSync(path.join(dir, 'CHANGELOG.md'), 'utf8')
    const historyAfter1 = readFileSync(path.join(dir, 'CHANGELOG-HISTORY.md'), 'utf8')

    // 紧接二跑：零写入，且 check 通过
    const check1 = inspectChangelogArchiveAtRoot(dir, opts)
    assert.equal(check1.ok, true, JSON.stringify(check1.issues))
    const second = applyChangelogArchiveAtRoot(dir, opts)
    assert.equal(second.wrotePrimary, false)
    assert.equal(second.wroteHistory, false)
    assert.equal(readFileSync(path.join(dir, 'CHANGELOG.md'), 'utf8'), primaryAfter1)
    assert.equal(readFileSync(path.join(dir, 'CHANGELOG-HISTORY.md'), 'utf8'), historyAfter1)

    // 模拟后续发布 1.4.0（2027-02-01），使 1.2.0 滑出保留窗口
    const with140 = primaryAfter1.replace(
      '## 1.3.0 - 2026-12-01',
      `${makeSection('1.4.0', '2027-02-01')}\n\n## 1.3.0 - 2026-12-01`,
    ).replace(
      '1.3.0: https://example.com/1.3.0',
      '1.3.0: https://example.com/1.3.0\n1.4.0: https://example.com/1.4.0',
    )
    writeFileSync(path.join(dir, 'CHANGELOG.md'), with140, 'utf8')

    const checkBefore2 = inspectChangelogArchiveAtRoot(dir, opts)
    assert.equal(checkBefore2.ok, false)
    assert.deepEqual(checkBefore2.toArchive.map((r) => r.version), ['1.2.0'])

    const third = applyChangelogArchiveAtRoot(dir, opts)
    assert.equal(third.errors.length, 0)
    assert.deepEqual(third.kept.map((r) => r.version), ['1.4.0', '1.3.0'])
    assert.deepEqual(third.historyReleases.map((r) => r.version), ['1.2.0', '1.1.0', '1.0.0'])

    // 历史文件链接升序衔接
    const historyFinal = readFileSync(path.join(dir, 'CHANGELOG-HISTORY.md'), 'utf8')
    const parsedHistory = parseChangelogDocument(historyFinal, 'CHANGELOG-HISTORY.md')
    assert.deepEqual(parsedHistory.releases.map((r) => r.version), ['1.2.0', '1.1.0', '1.0.0'])
    assert.deepEqual(parsedHistory.links.map((l) => l.version), ['1.0.0', '1.1.0', '1.2.0'])

    const checkFinal = inspectChangelogArchiveAtRoot(dir, opts)
    assert.equal(checkFinal.ok, true)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

for (const [failedFile, hasHistory] of [
  ['CHANGELOG-HISTORY.md', true],
  ['CHANGELOG.md', true],
  ['CHANGELOG.md', false],
]) {
  test(`归档写入 ${failedFile} 失败时保留两份原文，可直接重试（已有归档：${hasHistory}）`, (t) => {
    const dir = mkdtempSync(path.join(tmpdir(), 'vsidian-archive-failure-'))
    t.after(() => rmSync(dir, { recursive: true, force: true }))
    const primaryPath = path.join(dir, 'CHANGELOG.md')
    const historyPath = path.join(dir, 'CHANGELOG-HISTORY.md')
    const primary = makeChangelog({
      sections: [makeSection('1.2.0', '2026-12-01'), makeSection('1.1.0', '2026-09-01')],
    })
    const history = makeHistory({ sections: [makeSection('1.0.0', '2026-06-01')] }).replaceAll('\n', '\r\n')
    writeFileSync(primaryPath, primary)
    if (hasHistory) writeFileSync(historyPath, history)
    const before = readdirSync(dir)
    const opts = { keepCount: 1, keepMinors: 1 }
    // 拒绝对目标的直接写入或替换，其余操作走真实临时目录。
    for (const [method, index] of [['writeFileSync', 0], ['renameSync', 1]]) {
      const original = fs[method]
      t.mock.method(fs, method, (...args) => {
        if (args[index] === path.join(dir, failedFile)) throw Error('模拟目标被占用')
        return original(...args)
      })
    }
    syncBuiltinESMExports()
    try {
      assert.throws(() => applyChangelogArchiveAtRoot(dir, opts), /模拟目标被占用/)
    } finally {
      t.mock.restoreAll()
      syncBuiltinESMExports()
    }
    assert.equal(readFileSync(primaryPath, 'utf8'), primary)
    if (hasHistory) assert.equal(readFileSync(historyPath, 'utf8'), history)
    assert.deepEqual(readdirSync(dir), before)
    assert.equal(applyChangelogArchiveAtRoot(dir, opts).wroteHistory, true)
    assert.equal(inspectChangelogArchiveAtRoot(dir, opts).ok, true)
  })
}

function concurrentSaveFixture(t, hasHistory = true) {
  const dir = mkdtempSync(path.join(tmpdir(), 'vsidian-archive-save-'))
  t.after(() => {
    t.mock.restoreAll()
    syncBuiltinESMExports()
    rmSync(dir, { recursive: true, force: true })
  })
  const primary = path.join(dir, 'CHANGELOG.md')
  const history = path.join(dir, 'CHANGELOG-HISTORY.md')
  const stage = path.join(dir, '.changelog-archive')
  const before = makeChangelog({
    sections: [makeSection('1.2.0', '2026-12-01'), makeSection('1.1.0', '2026-09-01')],
  })
  const previous = hasHistory ? makeHistory({ sections: [makeSection('1.0.0', '2026-06-01')] }) : ''
  writeFileSync(primary, before)
  if (hasHistory) writeFileSync(history, previous)
  const apply = () => {
    syncBuiltinESMExports()
    applyChangelogArchiveAtRoot(dir, { keepCount: 1, keepMinors: 1 })
  }
  return { primary, history, stage, before, previous, apply }
}

test('历史交付后主日志被编辑器保存：保留编辑、回滚未变的历史并提示暂存目录', (t) => {
  const { primary, history, stage, before, previous, apply } = concurrentSaveFixture(t)
  const rename = fs.renameSync
  t.mock.method(fs, 'renameSync', (from, to) => {
    rename(from, to)
    if (from === path.join(stage, 'history')) fs.appendFileSync(primary, '新修改')
  })
  assert.throws(apply, error => error.message.includes(primary) && error.message.includes(stage))
  assert.equal(readFileSync(primary, 'utf8'), before + '新修改')
  assert.equal(readFileSync(history, 'utf8'), previous)
  assert.ok(existsSync(path.join(stage, 'primary')))
})

for (const hasHistory of [true, false]) {
  test(`暂存时另存了历史，不覆盖也不缩短主日志（已有历史：${hasHistory}）`, (t) => {
    const { primary, history, stage, before, previous, apply } = concurrentSaveFixture(t, hasHistory)
    const write = fs.writeFileSync
    t.mock.method(fs, 'writeFileSync', (file, ...args) => {
      write(file, ...args)
      if (file === path.join(stage, 'history')) write(history, previous + '新修改')
    })
    assert.throws(apply, error => error.message.includes(history) && error.message.includes(stage))
    assert.equal(readFileSync(primary, 'utf8'), before)
    assert.equal(readFileSync(history, 'utf8'), previous + '新修改')
    assert.ok(existsSync(path.join(stage, 'history')))
  })

  test(`主日志失败后不回滚已被编辑的历史（已有历史：${hasHistory}）`, (t) => {
    const { primary, history, stage, before, previous, apply } = concurrentSaveFixture(t, hasHistory)
    const rename = fs.renameSync
    let saved
    t.mock.method(fs, 'renameSync', (from, to) => {
      if (to !== primary) return rename(from, to)
      saved = readFileSync(history, 'utf8') + '新修改'
      writeFileSync(history, saved)
      throw Error('模拟主日志占用')
    })
    assert.throws(apply, error => error instanceof AggregateError && error.message.includes(stage)
      && error.errors[0].message.includes('模拟主日志占用') && error.errors[1].message.includes(history))
    assert.equal(readFileSync(primary, 'utf8'), before)
    assert.equal(readFileSync(history, 'utf8'), saved)
    assert.ok(existsSync(path.join(stage, 'primary')))
    if (hasHistory) assert.equal(readFileSync(path.join(stage, 'previous'), 'utf8'), previous)
  })
}

test('历史在两次替换之间又被保存：不再缩短主日志，不覆盖新历史', (t) => {
  const { primary, history, stage, before, apply } = concurrentSaveFixture(t)
  const rename = fs.renameSync
  t.mock.method(fs, 'renameSync', (from, to) => {
    rename(from, to)
    if (from === path.join(stage, 'history')) writeFileSync(history, '新历史')
  })
  assert.throws(apply, error => error.message.includes(stage))
  assert.equal(readFileSync(primary, 'utf8'), before)
  assert.equal(readFileSync(history, 'utf8'), '新历史')
})

test('同一目录同时归档：第二次不能抢先交付后再被第一次回滚抹掉', (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'vsidian-archive-overlap-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const primary = path.join(dir, 'CHANGELOG.md')
  const history = path.join(dir, 'CHANGELOG-HISTORY.md')
  const before = makeChangelog({
    sections: [makeSection('1.2.0', '2026-12-01'), makeSection('1.1.0', '2026-09-01')],
  })
  writeFileSync(primary, before)
  const opts = { keepCount: 1, keepMinors: 1 }
  const rename = fs.renameSync
  let inside = false
  let conflict
  t.mock.method(fs, 'renameSync', (from, to) => {
    if (!inside && to === history) {
      inside = true
      try { applyChangelogArchiveAtRoot(dir, opts) } catch (error) { conflict = error }
      inside = false
    }
    if (!inside && to === primary) throw Error('主日志写入失败')
    rename(from, to)
  })
  syncBuiltinESMExports()
  try {
    assert.throws(() => applyChangelogArchiveAtRoot(dir, opts), /主日志写入失败/)
  } finally {
    t.mock.restoreAll()
    syncBuiltinESMExports()
  }
  assert.equal(readFileSync(primary, 'utf8'), before)
  assert.equal(existsSync(history), false)
  assert.match(conflict?.message ?? '', /正在归档/)
  assert.equal(applyChangelogArchiveAtRoot(dir, opts).wroteHistory, true)
})

test('主日志替换与历史回滚均失败时，报告并保留可恢复的归档原文', (t) => {
  const dir = mkdtempSync(path.join(tmpdir(), 'vsidian-archive-recovery-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const primary = makeChangelog({
    sections: [makeSection('1.2.0', '2026-12-01'), makeSection('1.1.0', '2026-09-01')],
  })
  const history = makeHistory({ sections: [makeSection('1.0.0', '2026-06-01')] })
  writeFileSync(path.join(dir, 'CHANGELOG.md'), primary)
  writeFileSync(path.join(dir, 'CHANGELOG-HISTORY.md'), history)
  const rename = fs.renameSync
  let calls = 0
  t.mock.method(fs, 'renameSync', (from, to) => {
    if (++calls > 1) throw Error('模拟占用 ' + to)
    rename(from, to)
  })
  syncBuiltinESMExports()
  try {
    assert.throws(() => applyChangelogArchiveAtRoot(dir, { keepCount: 1, keepMinors: 1 }), error => {
      assert.ok(error instanceof AggregateError)
      assert.equal(error.errors.length, 2)
      const backup = path.join(dir, readdirSync(dir).find(name => name.startsWith('.changelog-')), 'previous')
      assert.ok(error.message.includes(backup))
      assert.equal(readFileSync(backup, 'utf8'), history)
      return true
    })
  } finally {
    t.mock.restoreAll()
    syncBuiltinESMExports()
  }
  assert.equal(readFileSync(path.join(dir, 'CHANGELOG.md'), 'utf8'), primary)
})

test('无需归档时不创建空 CHANGELOG-HISTORY.md 且不改动主文件', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'vsidian-archive-noop-'))
  try {
    const md = makeChangelog({
      sections: [makeSection('1.1.0', '2026-12-14'), makeSection('1.0.0', '2026-12-10')],
    })
    writeFileSync(path.join(dir, 'CHANGELOG.md'), md, 'utf8')
    const check = inspectChangelogArchiveAtRoot(dir)
    assert.equal(check.ok, true)
    const applied = applyChangelogArchiveAtRoot(dir)
    assert.equal(applied.wrotePrimary, false)
    assert.equal(applied.wroteHistory, false)
    assert.equal(existsSync(path.join(dir, 'CHANGELOG-HISTORY.md')), false)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

// ---------------------------------------------------------------------------
// 3. 异常拦截：跨文件/单文件重复、乱序、缺失入口、链接错位
// ---------------------------------------------------------------------------

test('错误检测：跨文件重复版本被拦截（--check 与 --apply 均失败且不覆盖）', () => {
  const primaryMd = makeChangelog({
    sections: [makeSection('1.2.0', '2026-12-14'), makeSection('1.1.0', '2026-12-01')],
    includePointer: true,
  })
  const historyMd = makeHistory({
    sections: [makeSection('1.1.0', '2026-12-01'), makeSection('1.0.0', '2026-10-01')],
  })
  const plan = planChangelogArchive({ primaryMd, historyMd })
  assert.equal(plan.ok, false)
  assert.ok(plan.errors.some((e) => e.includes('1.1.0') && e.includes('同时出现')), JSON.stringify(plan.errors))
})

test('错误检测：单文件内部版本乱序与跨文件衔接乱序均被拦截', () => {
  // 主文件内部升序（乱序）
  const disorderedPrimary = makeChangelog({
    sections: [makeSection('1.1.0', '2026-12-01'), makeSection('1.2.0', '2026-12-14')],
  })
  const p1 = planChangelogArchive({ primaryMd: disorderedPrimary })
  assert.equal(p1.ok, false)
  assert.ok(p1.errors.some((e) => e.includes('顺序异常')), JSON.stringify(p1.errors))

  // 历史文件最新版本晚于主文件最旧版本
  const crossDisorder = planChangelogArchive({
    primaryMd: makeChangelog({
      sections: [makeSection('1.3.0', '2026-12-14'), makeSection('1.1.0', '2026-12-01')],
      includePointer: true,
    }),
    historyMd: makeHistory({
      sections: [makeSection('1.2.0', '2026-12-05'), makeSection('1.0.0', '2026-10-01')],
    }),
  })
  assert.equal(crossDisorder.ok, false)
  assert.ok(crossDisorder.errors.some((e) => e.includes('衔接乱序')), JSON.stringify(crossDisorder.errors))
})

test('错误检测：变更链接注释块闭合后存在尾随非空内容时报错，避免归档静默丢弃', () => {
  const primaryWithTrailing = `${makeChangelog({
    sections: [makeSection('1.2.0', '2026-12-14'), makeSection('1.1.0', '2026-12-10')],
    links: ['1.1.0: https://example.com/1.1.0', '1.2.0: https://example.com/1.2.0'],
  })}\n## 1.0.0 - 2026-10-01\n\n- 误写在变更链接注释之后的段落\n`
  const plan = planChangelogArchive({ primaryMd: primaryWithTrailing })
  assert.equal(plan.ok, false)
  assert.ok(plan.errors.some((e) => e.includes('尾随内容')), JSON.stringify(plan.errors))
})

test('归档入口后的额外正文不得被归档重写静默吞掉', () => {
  const primaryMd = makeChangelog({
    sections: [makeSection('1.2.0', '2026-12-01'), makeSection('1.1.0', '2026-09-01')],
    includePointer: true,
  }) + '\n- 手工补记，不属于归档入口。\n'
  const plan = planChangelogArchive({ primaryMd, keepCount: 1, keepMinors: 1 })
  assert.ok(plan.errors.some(e => e.includes('归档入口') && e.includes('手工补记')))
  assert.equal(plan.needsWrite, false)
})

test('检查检测：已存在历史归档但主文件缺少归档入口或残留归档版变更链接时报错', () => {
  const plan = planChangelogArchive({
    primaryMd: makeChangelog({
      sections: [makeSection('1.2.0', '2026-12-14'), makeSection('1.1.0', '2026-12-10')],
      includePointer: false,
      links: ['1.0.0: https://example.com/1.0.0', '1.1.0: https://example.com/1.1.0', '1.2.0: https://example.com/1.2.0'],
    }),
    historyMd: makeHistory({
      sections: [makeSection('1.0.0', '2026-10-01')],
    }),
  })
  assert.equal(plan.errors.length, 0)
  assert.equal(plan.ok, false)
  assert.ok(plan.issues.some((m) => m.includes('归档入口')), JSON.stringify(plan.issues))
  assert.ok(plan.issues.some((m) => m.includes('变更链接')), JSON.stringify(plan.issues))
})

// ---------------------------------------------------------------------------
// 4. CLI 端到端测试（--check / --apply / --keep-count / --keep-days / --now / --root）
// ---------------------------------------------------------------------------

test('CLI 端到端：--check 需归档时退出码 1 并提示 npm run changelog:archive，--apply 后退出码 0', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'vsidian-archive-cli-'))
  try {
    const md = makeChangelog({
      sections: [
        makeSection('1.3.0', '2026-12-14'),
        makeSection('1.2.0', '2026-10-01'),
        makeSection('1.1.0', '2026-08-01'),
      ],
      links: [
        '1.1.0: https://example.com/1.1.0',
        '1.2.0: https://example.com/1.2.0',
        '1.3.0: https://example.com/1.3.0',
      ],
    })
    writeFileSync(path.join(dir, 'CHANGELOG.md'), md, 'utf8')

    const common = ['--root', dir, '--keep-count', '2', '--keep-days', '30', '--now', '2026-12-14']
    const check1 = runCli(['--check', ...common])
    assert.equal(check1.status, 1, `应退出码 1，实际 ${check1.status}：${check1.stdout}${check1.stderr}`)
    assert.match(check1.stderr + check1.stdout, /npm run changelog:archive/)

    const apply1 = runCli(['--apply', ...common])
    assert.equal(apply1.status, 0, `apply 应退出码 0：${apply1.stderr}`)
    assert.equal(existsSync(path.join(dir, 'CHANGELOG-HISTORY.md')), true)

    const check2 = runCli(['--check', ...common])
    assert.equal(check2.status, 0, `归档后 --check 应退出码 0：${check2.stderr}`)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('CLI 参数校验：非法 --now 或 --keep-count 时非零退出', () => {
  const badDate = runCli(['--check', '--now', '2026-02-30'])
  assert.equal(badDate.status, 1)
  const badCount = runCli(['--check', '--keep-count', '0'])
  assert.equal(badCount.status, 1)
})
