// CHANGELOG 自动分级与历史归档工具：
//
//   node scripts/archiveChangelog.mjs --check   # 仅检查：需归档或两文件重复/乱序时退出 1
//   node scripts/archiveChangelog.mjs --apply   # 幂等迁移超出阈值的历史版本到 CHANGELOG-HISTORY.md
//   node scripts/archiveChangelog.mjs --apply --keep-count 10 --keep-days 30 --now 2026-12-14 --root <dir>
//
// 默认保留门槛（取并集并保持连续降序前缀，避免两文件版本交错）：
// - 至少最近 N = 10 个已发布版本（--keep-count）
// - 参考日期（默认最新版本日期或 --now）起近 30 天内全部版本（--keep-days）
// - 至少最近 2 个次版本（minor，与 style-contract 弃用双门槛自然对齐，--keep-minors）
//
// 超出阈值的历史版本段落按原文迁移到仓库根 CHANGELOG-HISTORY.md（降序衔接、幂等输出），
// 同步拆分底部 `<!-- 变更链接 ... -->` 中对应版本的比较链接，并在主 CHANGELOG.md 末尾
// （变更链接注释前）保留指向 GitHub CHANGELOG-HISTORY.md 绝对 URL 的归档入口。
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { compareSemver, daysBetween } from './styleContractCheck.mjs'

export const DEFAULT_KEEP_COUNT = 10
export const DEFAULT_KEEP_DAYS = 30
export const DEFAULT_KEEP_MINORS = 2

export const HISTORY_URL = 'https://github.com/ONEGAYI/vsidian/blob/main/CHANGELOG-HISTORY.md'
export const HISTORY_POINTER_MARKER = '<!-- 历史版本归档入口 -->'
export const HISTORY_POINTER_LINE = `更早版本的完整变更记录已归档至 [CHANGELOG-HISTORY.md](${HISTORY_URL})。`

export const HISTORY_HEADER = [
  '# Changelog History',
  '',
  '本文件归档 Vsidian 较早版本的面向用户变更记录；近期版本见仓库根 [CHANGELOG.md](https://github.com/ONEGAYI/vsidian/blob/main/CHANGELOG.md)。',
  '',
  '本文件由 `scripts/archiveChangelog.mjs` 从 `CHANGELOG.md` 原文迁移生成，已发布版本段落随对应 git tag 定案，**不得回填或删改**（契约检查器 `npm run check:stylecontract` 联合校验 `CHANGELOG.md` 与本文件并比对 tag 快照，改动即报 `changelog-section-mutated`）。',
].join('\n')

const SELF_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

function normalizeLf(text) {
  return String(text).replace(/\r\n/g, '\n')
}

function trimTrailingBlankLines(lines) {
  let end = lines.length
  while (end > 0 && lines[end - 1].trim() === '') end--
  return lines.slice(0, end)
}

export function isValidIsoDate(str) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(str))) return false
  const d = new Date(`${str}T00:00:00Z`)
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === str
}

function minorKey(version) {
  const [major, minor] = version.split('.')
  return `${major}.${minor}`
}

/**
 * 解析单个 CHANGELOG 文档（CHANGELOG.md 或 CHANGELOG-HISTORY.md）。
 * 严格保留顶部说明、Unreleased 段落、各版本段原文及底部 `<!-- 变更链接` 区块。
 */
export function parseChangelogDocument(md, filename = 'CHANGELOG.md') {
  const lines = normalizeLf(md).split('\n')
  const errors = []

  // 1. 提取底部 `<!-- 变更链接 ... -->` 区块（可选）
  let linksStart = -1
  let linksEnd = -1
  for (let i = 0; i < lines.length; i++) {
    if (/^<!-- 变更链接\s*$/.test(lines[i])) {
      linksStart = i
      linksEnd = lines.findIndex((l, idx) => idx > i && /^-->\s*$/.test(l))
      break
    }
  }

  const links = []
  const otherLinkLines = []
  let contentLines = lines
  if (linksStart >= 0) {
    if (linksEnd < 0) {
      errors.push(`${filename} 的变更链接注释块未闭合（缺少 -->）`)
      linksEnd = lines.length - 1
    } else {
      for (const rawLine of lines.slice(linksStart + 1, linksEnd)) {
        const trimmed = rawLine.trim()
        if (!trimmed) continue
        const m = trimmed.match(/^(\d+\.\d+\.\d+):\s*(\S.*)$/)
        if (m) {
          links.push({ version: m[1], url: m[2].trim(), rawLine: trimmed })
        } else {
          otherLinkLines.push(rawLine)
        }
      }
      const trailing = lines.slice(linksEnd + 1).filter((l) => l.trim() !== '')
      if (trailing.length > 0) {
        errors.push(`${filename} 的变更链接注释块之后存在未归属的尾随内容：${trailing[0].trim()}`)
      }
    }
    contentLines = lines.slice(0, linksStart)
  }

  // 2. 扫描顶层边界（`## ` 标题与归档入口注释标记）
  const boundaries = []
  for (let i = 0; i < contentLines.length; i++) {
    const line = contentLines[i]
    if (/^## /.test(line)) {
      boundaries.push({ index: i, kind: 'heading' })
    } else if (line.trim() === HISTORY_POINTER_MARKER) {
      boundaries.push({ index: i, kind: 'pointer' })
    }
  }

  const headerEnd = boundaries.length > 0 ? boundaries[0].index : contentLines.length
  const header = trimTrailingBlankLines(contentLines.slice(0, headerEnd)).join('\n')

  let unreleased = null
  const releases = []
  let hasHistoryPointer = false

  for (let b = 0; b < boundaries.length; b++) {
    const start = boundaries[b].index
    const end = b + 1 < boundaries.length ? boundaries[b + 1].index : contentLines.length
    const slice = trimTrailingBlankLines(contentLines.slice(start, end))
    if (boundaries[b].kind === 'pointer') {
      // 渲染器只会写回标准入口，不能把手工补记当作可丢弃的入口内容。
      for (const line of slice.slice(1)) {
        if (line.trim() === HISTORY_POINTER_LINE) hasHistoryPointer = true
        else if (line.trim()) errors.push(`${filename} 的归档入口存在未归属的内容：${line.trim()}`)
      }
      continue
    }

    const heading = slice[0]
    if (/^## Unreleased(?:\s*-.*|\s*)$/.test(heading)) {
      if (unreleased !== null) {
        errors.push(`${filename} 包含多个 Unreleased 段落`)
      }
      unreleased = { heading, raw: slice.join('\n') }
      continue
    }

    const m = heading.match(/^## (\d+\.\d+\.\d+) - ([^\n]*)$/)
    if (!m) {
      errors.push(`${filename} 存在无法识别的二级标题：${heading}`)
      continue
    }
    const version = m[1]
    const date = m[2].trim()
    if (!isValidIsoDate(date)) {
      errors.push(`${filename} 版本 ${version} 的日期格式非法：${date}（须为有效的 YYYY-MM-DD）`)
    }
    releases.push({
      version,
      date,
      heading,
      body: slice.slice(1).join('\n').trim(),
      raw: slice.join('\n'),
    })
  }

  return {
    filename,
    header,
    unreleased,
    releases,
    hasHistoryPointer,
    links,
    otherLinkLines,
    errors,
  }
}

function renderLinksBlock(links, otherLines) {
  if (links.length === 0 && otherLines.length === 0) return null
  const sorted = [...links].sort((a, b) => compareSemver(a.version, b.version))
  return ['<!-- 变更链接', ...sorted.map((l) => l.rawLine), ...otherLines, '-->'].join('\n')
}

function renderPrimaryDocument(doc, keptReleases, keptLinks, includeHistoryPointer) {
  const parts = []
  if (doc.header) parts.push(doc.header)
  if (doc.unreleased) parts.push(doc.unreleased.raw)
  for (const r of keptReleases) parts.push(r.raw)
  if (includeHistoryPointer) parts.push(`${HISTORY_POINTER_MARKER}\n${HISTORY_POINTER_LINE}`)
  const linksBlock = renderLinksBlock(keptLinks, doc.otherLinkLines)
  if (linksBlock) parts.push(linksBlock)
  return `${parts.join('\n\n')}\n`
}

function renderHistoryDocument(existingHistoryDoc, historyReleases, historyLinks) {
  const parts = [existingHistoryDoc?.header || HISTORY_HEADER]
  for (const r of historyReleases) parts.push(r.raw)
  const linksBlock = renderLinksBlock(historyLinks, existingHistoryDoc?.otherLinkLines ?? [])
  if (linksBlock) parts.push(linksBlock)
  return `${parts.join('\n\n')}\n`
}

/**
 * 纯逻辑规划与检查 CHANGELOG 分级归档。
 * 返回结构化的错误（阻断 --check 与 --apply）、待归档问题、保留/归档集合及目标渲染文本。
 */
export function planChangelogArchive({
  primaryMd,
  historyMd = null,
  keepCount = DEFAULT_KEEP_COUNT,
  keepDays = DEFAULT_KEEP_DAYS,
  keepMinors = DEFAULT_KEEP_MINORS,
  now = null,
}) {
  const errors = []
  const issues = []

  if (!Number.isInteger(keepCount) || keepCount < 1) {
    errors.push(`--keep-count 须为正整数，收到：${keepCount}`)
  }
  if (!Number.isInteger(keepDays) || keepDays < 0) {
    errors.push(`--keep-days 须为非负整数，收到：${keepDays}`)
  }
  if (!Number.isInteger(keepMinors) || keepMinors < 0) {
    errors.push(`--keep-minors 须为非负整数，收到：${keepMinors}`)
  }
  if (now !== null && now !== undefined && !isValidIsoDate(now)) {
    errors.push(`--now 日期格式非法：${now}（须为有效的 YYYY-MM-DD）`)
  }

  const primaryDoc = parseChangelogDocument(primaryMd, 'CHANGELOG.md')
  const historyDoc = historyMd !== null && historyMd !== undefined
    ? parseChangelogDocument(historyMd, 'CHANGELOG-HISTORY.md')
    : null

  errors.push(...primaryDoc.errors)
  if (historyDoc) {
    errors.push(...historyDoc.errors)
    if (historyDoc.unreleased) {
      errors.push('CHANGELOG-HISTORY.md 不应包含 Unreleased 段落')
    }
  }

  // 1. 单文件重复检查
  const checkFileOrderAndDup = (doc) => {
    const seen = new Set()
    for (let i = 0; i < doc.releases.length; i++) {
      const curr = doc.releases[i]
      if (seen.has(curr.version)) {
        errors.push(`${doc.filename} 中存在重复版本：${curr.version}`)
      }
      seen.add(curr.version)
      if (i > 0) {
        const prev = doc.releases[i - 1]
        if (compareSemver(prev.version, curr.version) <= 0) {
          errors.push(`${doc.filename} 版本顺序异常：${prev.version} 排在 ${curr.version} 之前（须严格降序）`)
        }
      }
    }
    return seen
  }

  const primarySet = checkFileOrderAndDup(primaryDoc)
  const historySet = historyDoc ? checkFileOrderAndDup(historyDoc) : new Set()

  // 2. 跨文件重复检查
  for (const v of primarySet) {
    if (historySet.has(v)) {
      errors.push(`版本 ${v} 同时出现在 CHANGELOG.md 与 CHANGELOG-HISTORY.md`)
    }
  }

  // 3. 跨文件衔接顺序检查
  if (primaryDoc.releases.length > 0 && historyDoc && historyDoc.releases.length > 0) {
    const oldestMain = primaryDoc.releases[primaryDoc.releases.length - 1]
    const newestHistory = historyDoc.releases[0]
    if (compareSemver(oldestMain.version, newestHistory.version) <= 0) {
      errors.push(`两文件版本衔接乱序：CHANGELOG.md 最旧版本 ${oldestMain.version} 不晚于 CHANGELOG-HISTORY.md 最新版本 ${newestHistory.version}`)
    }
  }

  if (errors.length > 0) {
    return {
      ok: false,
      errors,
      issues,
      refDate: null,
      kept: primaryDoc.releases,
      toArchive: [],
      historyReleases: historyDoc?.releases ?? [],
      nextPrimaryMd: null,
      nextHistoryMd: null,
      needsWrite: false,
    }
  }

  // 4. 计算保留边界（数量 / 天数 / 次版本三门槛取并集，保持连续降序前缀）
  const releases = primaryDoc.releases
  const refDate = now ?? (releases[0]?.date ?? null)

  let kept = releases
  let toArchive = []
  if (releases.length > 0) {
    const recentMinors = new Set()
    for (const r of releases) {
      if (recentMinors.size >= keepMinors) break
      recentMinors.add(minorKey(r.version))
    }

    let keepEndIndex = -1
    for (let i = 0; i < releases.length; i++) {
      const r = releases[i]
      const withinCount = i < keepCount
      const withinDays = refDate !== null && daysBetween(r.date, refDate) <= keepDays
      const withinMinors = recentMinors.has(minorKey(r.version))
      if (withinCount || withinDays || withinMinors) {
        keepEndIndex = i
      }
    }
    if (keepEndIndex < 0) keepEndIndex = 0
    kept = releases.slice(0, keepEndIndex + 1)
    toArchive = releases.slice(keepEndIndex + 1)
  }

  const historyReleases = [...toArchive, ...(historyDoc?.releases ?? [])]
  const keptVersions = new Set(kept.map((r) => r.version))
  const historyVersions = new Set(historyReleases.map((r) => r.version))

  // 5. 拆分/合并底部变更链接（按版本归属，去重并升序排列）
  const primaryLinksMap = new Map()
  const historyLinksMap = new Map()
  const misplacedLinks = []

  for (const link of primaryDoc.links) {
    if (keptVersions.has(link.version)) {
      primaryLinksMap.set(link.version, link)
    } else if (historyVersions.has(link.version)) {
      historyLinksMap.set(link.version, link)
      if (historySet.has(link.version)) {
        misplacedLinks.push(`CHANGELOG.md 残留已归档版本 ${link.version} 的变更链接`)
      }
    } else {
      primaryLinksMap.set(link.version, link)
    }
  }
  for (const link of historyDoc?.links ?? []) {
    if (keptVersions.has(link.version)) {
      primaryLinksMap.set(link.version, link)
      misplacedLinks.push(`CHANGELOG-HISTORY.md 含有主日志版本 ${link.version} 的变更链接`)
    } else if (!historyLinksMap.has(link.version)) {
      historyLinksMap.set(link.version, link)
    }
  }

  const includeHistoryPointer = historyReleases.length > 0
  if (toArchive.length > 0) {
    const first = toArchive[0].version
    const last = toArchive[toArchive.length - 1].version
    const rangeLabel = first === last ? first : `${first}..${last}`
    issues.push(`CHANGELOG.md 有 ${toArchive.length} 个历史版本（${rangeLabel}）超出保留阈值（最近 ${keepCount} 版 / 近 ${keepDays} 天 / 最近 ${keepMinors} 个次版本，参考日 ${refDate}），需归档至 CHANGELOG-HISTORY.md`)
  }
  if (includeHistoryPointer && !primaryDoc.hasHistoryPointer) {
    issues.push(`CHANGELOG.md 末尾缺少指向 ${HISTORY_URL} 的历史归档入口`)
  }
  if (misplacedLinks.length > 0) {
    issues.push(`变更链接归属不一致：${misplacedLinks.join('；')}`)
  }

  const nextPrimaryMd = renderPrimaryDocument(
    primaryDoc,
    kept,
    [...primaryLinksMap.values()],
    includeHistoryPointer,
  )
  const nextHistoryMd = historyReleases.length > 0
    ? renderHistoryDocument(historyDoc, historyReleases, [...historyLinksMap.values()])
    : null

  const needsWrite = issues.length > 0

  return {
    ok: issues.length === 0,
    errors,
    issues,
    refDate,
    kept,
    toArchive,
    historyReleases,
    nextPrimaryMd,
    nextHistoryMd,
    needsWrite,
  }
}

function readChangelogArchive(root, opts) {
  const absRoot = path.resolve(root ?? SELF_ROOT)
  const primaryPath = path.join(absRoot, 'CHANGELOG.md')
  const historyPath = path.join(absRoot, 'CHANGELOG-HISTORY.md')
  const primaryExists = existsSync(primaryPath)
  const historyExists = existsSync(historyPath)
  if (!primaryExists) {
    return {
      ok: false,
      errors: [`未找到 ${primaryPath}`],
      issues: [],
      refDate: null,
      kept: [],
      toArchive: [],
      historyReleases: [],
      nextPrimaryMd: null,
      nextHistoryMd: null,
      needsWrite: false,
      primaryPath,
      historyPath,
      primaryExists,
      historyExists,
    }
  }
  const primaryMd = readFileSync(primaryPath, 'utf8')
  const historyMd = historyExists ? readFileSync(historyPath, 'utf8') : null
  const plan = planChangelogArchive({
    primaryMd,
    historyMd,
    keepCount: opts.keepCount ?? DEFAULT_KEEP_COUNT,
    keepDays: opts.keepDays ?? DEFAULT_KEEP_DAYS,
    keepMinors: opts.keepMinors ?? DEFAULT_KEEP_MINORS,
    now: opts.now ?? null,
  })
  return {
    ...plan,
    primaryMd,
    historyMd,
    primaryPath,
    historyPath,
    primaryExists,
    historyExists,
  }
}

export function inspectChangelogArchiveAtRoot(root, opts = {}) {
  const { primaryMd, historyMd, ...result } = readChangelogArchive(root, opts)
  return result
}

export function applyChangelogArchiveAtRoot(root, opts = {}) {
  const { primaryMd, historyMd, ...result } = readChangelogArchive(root, opts)
  let wrotePrimary = false
  let wroteHistory = false
  if (result.errors.length > 0 || !result.needsWrite) {
    return { ...result, wrotePrimary, wroteHistory }
  }

  const changePrimary = normalizeLf(primaryMd) !== result.nextPrimaryMd
  const changeHistory = result.nextHistoryMd !== null &&
    (historyMd === null || normalizeLf(historyMd) !== result.nextHistoryMd)

  // 同卷暂存目录兼作独占锁；无写入的检查不必申请写权限。绝不接管上次中断的目录。
  const stage = path.join(path.dirname(result.primaryPath), '.changelog-archive')
  try {
    mkdirSync(stage)
  } catch (error) {
    if (error.code !== 'EEXIST') throw error
    throw new Error(`正在归档或上次归档中断，请先核对暂存目录：${stage}`, { cause: error })
  }
  const primary = path.join(stage, 'primary')
  const history = path.join(stage, 'history')
  const backup = path.join(stage, 'previous')
  let keepStage = false
  // 目录锁只串行化归档脚本。普通编辑器不取锁，逐次贴近替换/回滚复核原文；
  // 最后一次读取与 rename/rm 之间仍非原子，归档时应避免同时编辑这两份文件。
  function requireUnchanged(file, expected) {
    let actual
    try {
      actual = readFileSync(file, 'utf8')
    } catch (error) {
      if (error.code !== 'ENOENT') throw error
      actual = null
    }
    if (actual !== expected) {
      keepStage = true
      throw new Error(`归档期间 ${file} 已变动，已停止写入。请核对暂存目录：${stage}`)
    }
  }
  try {
    // 先让历史接住旧版本，再缩短主日志。第二次替换失败时恢复原始换行。
    if (changePrimary) writeFileSync(primary, result.nextPrimaryMd)
    if (changeHistory) {
      writeFileSync(history, result.nextHistoryMd)
      if (changePrimary && historyMd !== null) writeFileSync(backup, historyMd)
      requireUnchanged(result.primaryPath, primaryMd)
      requireUnchanged(result.historyPath, historyMd)
      renameSync(history, result.historyPath)
      wroteHistory = true
    }
    if (changePrimary) {
      requireUnchanged(result.historyPath, wroteHistory ? result.nextHistoryMd : historyMd)
      requireUnchanged(result.primaryPath, primaryMd)
      renameSync(primary, result.primaryPath)
      wrotePrimary = true
    }
  } catch (error) {
    if (wroteHistory) {
      try {
        requireUnchanged(result.historyPath, result.nextHistoryMd)
        if (historyMd === null) rmSync(result.historyPath)
        else renameSync(backup, result.historyPath)
      } catch (rollbackError) {
        keepStage = true
        const recovery = historyMd !== null ? `原归档保留在 ${backup}` : `请核对新建的 ${result.historyPath} 与暂存目录 ${stage}`
        throw new AggregateError([error, rollbackError], `主日志未写入，历史回滚失败：${recovery}`)
      }
    }
    throw error
  } finally {
    if (!keepStage) rmSync(stage, { recursive: true, force: true })
  }

  return { ...result, wrotePrimary, wroteHistory }
}

function parseCliArgs(argv) {
  let mode = null
  let keepCount = DEFAULT_KEEP_COUNT
  let keepDays = DEFAULT_KEEP_DAYS
  let keepMinors = DEFAULT_KEEP_MINORS
  let now = null
  let root = SELF_ROOT

  const requireValue = (flag, idx) => {
    if (idx + 1 >= argv.length || argv[idx + 1].startsWith('--')) {
      throw new Error(`参数 ${flag} 缺少取值`)
    }
    return argv[idx + 1]
  }

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--check') {
      if (mode === 'apply') throw new Error('--check 与 --apply 不能同时指定')
      mode = 'check'
    } else if (arg === '--apply') {
      if (mode === 'check') throw new Error('--check 与 --apply 不能同时指定')
      mode = 'apply'
    } else if (arg === '--keep-count') {
      const raw = requireValue(arg, i++)
      if (!/^\d+$/.test(raw)) throw new Error(`--keep-count 须为正整数，收到：${raw}`)
      keepCount = Number(raw)
    } else if (arg === '--keep-days') {
      const raw = requireValue(arg, i++)
      if (!/^\d+$/.test(raw)) throw new Error(`--keep-days 须为非负整数，收到：${raw}`)
      keepDays = Number(raw)
    } else if (arg === '--keep-minors') {
      const raw = requireValue(arg, i++)
      if (!/^\d+$/.test(raw)) throw new Error(`--keep-minors 须为非负整数，收到：${raw}`)
      keepMinors = Number(raw)
    } else if (arg === '--now') {
      now = requireValue(arg, i++)
    } else if (arg === '--root') {
      root = requireValue(arg, i++)
    } else {
      throw new Error(`未知参数：${arg}`)
    }
  }

  return { mode: mode ?? 'check', keepCount, keepDays, keepMinors, now, root }
}

function main() {
  let args
  try {
    args = parseCliArgs(process.argv.slice(2))
  } catch (err) {
    console.error(`参数错误：${err.message}`)
    console.error('用法：node scripts/archiveChangelog.mjs [--check|--apply] [--keep-count <N>] [--keep-days <D>] [--keep-minors <M>] [--now <YYYY-MM-DD>] [--root <dir>]')
    process.exitCode = 1
    return
  }

  if (args.mode === 'check') {
    const res = inspectChangelogArchiveAtRoot(args.root, args)
    if (res.errors.length > 0) {
      for (const e of res.errors) console.error(`FAIL ${e}`)
      process.exitCode = 1
      return
    }
    if (res.issues.length > 0) {
      for (const issue of res.issues) console.error(`FAIL ${issue}`)
      console.error('请运行 `npm run changelog:archive` 完成自动分级归档。')
      process.exitCode = 1
      return
    }
    console.log(`CHANGELOG 归档检查通过：主日志保留 ${res.kept.length} 版，历史归档 ${res.historyReleases.length} 版（参考日 ${res.refDate ?? '无'}）`)
    return
  }

  const res = applyChangelogArchiveAtRoot(args.root, args)
  if (res.errors.length > 0) {
    for (const e of res.errors) console.error(`FAIL ${e}`)
    process.exitCode = 1
    return
  }
  if (!res.wrotePrimary && !res.wroteHistory) {
    console.log(`无需归档：主日志保留 ${res.kept.length} 版，历史归档 ${res.historyReleases.length} 版（参考日 ${res.refDate ?? '无'}）`)
    return
  }
  const movedMsg = res.toArchive.length > 0 ? `本次迁移 ${res.toArchive.length} 版` : '已补齐归档入口/链接归属'
  console.log(`CHANGELOG 归档完成（${movedMsg}）：主日志保留 ${res.kept.length} 版，历史归档共 ${res.historyReleases.length} 版（参考日 ${res.refDate ?? '无'}）`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  main()
}
