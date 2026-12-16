// npm run check:addonlifecycle：仅写盘点报告，不改清单、打包或上传。
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { BASELINE_PATH, compareReleases, loadCandidateCatalog, realGitAccess } from './addonApiCompatCheck.mjs'
import { inspectAddonApiLifecycle } from './addonApiLifecycle.mjs'

const SELF_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'))

export async function runAddonApiLifecycleCheck(options = {}) {
  const root = path.resolve(options.root ?? SELF_ROOT)
  const reportPath = options.reportPath ?? path.join(root, 'out/test/addon-api-lifecycle-report.json')
  const now = options.now ?? new Date().toISOString().slice(0, 10)
  let report = { now, ok: false, candidateVersion: options.candidateVersion, items: [], failures: [] }
  try {
    report.candidateVersion ??= readJson(path.join(root, 'package.json')).version
    if (!/^\d+\.\d+\.\d+$/.test(report.candidateVersion)) throw new Error('缺有效的本体候选版本')
    if (!/^\d{4}-\d{2}-\d{2}$/.test(now) || new Date(now).toISOString().slice(0, 10) !== now) throw new Error('评估日期必须为 YYYY-MM-DD')
    const catalog = await loadCandidateCatalog(root)
    const gitAccess = options.gitAccess ?? realGitAccess(root)
    report = inspectAddonApiLifecycle({ root, catalog, gitAccess, now, candidateVersion: report.candidateVersion })
    const baseline = readJson(options.baselinePath ?? BASELINE_PATH)
    report.failures.push(
      ...catalog.validateAddonApiCatalog(catalog.ADDON_API_GROUPS, catalog.ADDON_API_ENTRIES, catalog.ADDON_API_RELEASES)
        .map((message) => ({ code: 'catalog-selfcheck', message })),
      ...compareReleases(baseline.releases, catalog.ADDON_API_RELEASES, {
        baselineLabel: baseline.meta.baselineVersion, candidateVersion: report.candidateVersion,
      }),
    )
    const rank = (item) => item.blocked ? 0 : item.firstShipment.kind === 'pending' ? 1 : 2
    report.items.sort((a, b) => rank(a) - rank(b))
    report.ok = !report.failures.length && !report.items.some((item) => item.blocked)
  } catch (error) {
    report.ok = false
    report.failures.push({ code: 'lifecycle-unavailable', message: error.message })
  }
  mkdirSync(path.dirname(reportPath), { recursive: true })
  writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n', 'utf8')
  return report
}

export function printAddonApiLifecycle(report) {
  console.log(`实验入口盘点 · ${report.now} · Vsidian ${report.candidateVersion ?? '版本未知'}`)
  for (const item of report.items) {
    const first = item.firstShipment
    const date = first.kind === 'published' ? ` · 首发 ${first.version} / ${first.publishedAt.slice(0, 10)}` : ''
    console.log(`[${item.blocked ? '阻塞 · ' : ''}${item.status}] ${item.entry}@${item.version ?? '?'}${date} · ${item.nextAction}`)
  }
  for (const failure of report.failures) console.error(`[${failure.code}] ${failure.message}`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = (name) => process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : undefined
  const root = path.resolve(arg('--root') ?? SELF_ROOT)
  const reportPath = arg('--json') ?? path.join(root, 'out/test/addon-api-lifecycle-report.json')
  const report = await runAddonApiLifecycleCheck({ root, reportPath, now: arg('--now') })
  printAddonApiLifecycle(report)
  console.log(`JSON 报告：${reportPath}`)
  if (!report.ok) process.exitCode = 1
}
