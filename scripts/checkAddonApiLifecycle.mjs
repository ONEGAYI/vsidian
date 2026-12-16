// npm run check:addonlifecycle：仅写盘点报告，不改清单、打包或上传。
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { BASELINE_PATH, compareReleases, inspectAnchoredLifecycle, loadCandidateCatalog } from './addonApiCompatCheck.mjs'
import { validReviewDate } from './addonApiLifecycle.mjs'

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
    if (!validReviewDate(now)) throw new Error('评估日期必须为有效的 YYYY-MM-DD')
    const catalog = await loadCandidateCatalog(root)
    const baseline = readJson(options.baselinePath ?? BASELINE_PATH)
    report = await inspectAnchoredLifecycle({ root, catalog, baseline, gitAccess: options.gitAccess, now, candidateVersion: report.candidateVersion })
    report.failures.push(
      ...catalog.validateAddonApiCatalog(catalog.ADDON_API_GROUPS, catalog.ADDON_API_ENTRIES, catalog.ADDON_API_RELEASES)
        .map((message) => ({ code: 'catalog-selfcheck', message })),
      ...compareReleases(baseline.releases, catalog.ADDON_API_RELEASES, {
        baselineLabel: baseline.meta.baselineVersion, candidateVersion: report.candidateVersion,
      }),
    )
    const rank = (item) => item.blocked ? 0 : item.pendingDelivery || item.firstShipment.kind === 'pending' ? 1 : 2
    report.items.sort((a, b) => rank(a) - rank(b))
  } catch (error) {
    report.ok = false
    report.failures.push({ code: 'lifecycle-unavailable', message: error.message })
  }
  report.registrationOk = report.failures.length === 0
  report.releaseAllowed = report.registrationOk && !report.items.some((item) => item.blocked)
  report.ok = report.releaseAllowed
  mkdirSync(path.dirname(reportPath), { recursive: true })
  writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n', 'utf8')
  return report
}

export function printAddonApiLifecycle(report) {
  const verdict = !report.registrationOk ? '登记检查失败' : report.releaseAllowed ? '复核通过' : '复核阻塞发布'
  console.log(`实验入口盘点 · ${report.now} · Vsidian ${report.candidateVersion ?? '版本未知'} · ${verdict}`)
  for (const item of report.items) {
    const first = item.firstShipment
    const date = first.kind === 'published' ? ` · 首发 ${first.version} / ${first.publishedAt.slice(0, 10)}` : ''
    const days = item.daysUntilReview
    const countdown = days === null ? '' : days < 0 ? `逾期 ${-days} 天` : days === 0 ? '今天到期' : `剩余 ${days} 天`
    const review = item.reviewAt ? ` · 复核 ${item.reviewAt} ${countdown}`.trimEnd() : ''
    console.log(`[${item.blocked ? '阻塞 · ' : ''}${item.status}] ${item.entry}@${item.version ?? '?'}${date}${review} · ${item.reason} · ${item.nextAction}`)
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
