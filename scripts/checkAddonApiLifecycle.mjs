// npm run check:addonlifecycle：仅写盘点报告，不改清单、打包或上传。
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const SELF_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'))

export async function runAddonApiLifecycleCheck(options = {}) {
  const root = path.resolve(options.root ?? SELF_ROOT)
  const reportPath = options.reportPath ?? path.join(root, 'out/test/addon-api-lifecycle-report.json')
  const now = options.now ?? new Date().toISOString().slice(0, 10)
  const report = { now, candidateVersion: options.candidateVersion, items: [], failures: [], checks: [] }
  try {
    report.candidateVersion ??= readJson(path.join(root, 'package.json')).version
    if (!/^\d+\.\d+\.\d+$/.test(report.candidateVersion)) throw new Error('缺有效的本体候选版本')
    // 动态加载：检查器或其输入损坏时仍能保留可定位的失败报告。
    const { validReviewDate } = await import('./addonApiLifecycle.mjs')
    if (!validReviewDate(now)) throw new Error('评估日期必须为有效的 YYYY-MM-DD')
    const { runAddonApiCompatCheck, ADDON_RELEASE_CHECKS } = await import('./addonApiCompatCheck.mjs')
    const contract = await runAddonApiCompatCheck({
      root, now, releaseCandidate: report.candidateVersion, baselinePath: options.baselinePath, gitAccess: options.gitAccess,
      reportPath: options.compatReportPath,
    })
    report.failures.push(...contract.failures)
    if (!Array.isArray(contract.checks)) throw new Error('未返回 API 契约检查分项')
    report.checks = contract.checks
    if (Array.isArray(contract.experiments)) report.items = contract.experiments
    if (!report.failures.length) {
      const incomplete = ADDON_RELEASE_CHECKS.filter(id => !report.checks.some(check => check.id === id && check.status === 'pass'))
      if (incomplete.length || contract.ok !== true) throw new Error(`API 检查未完成：${incomplete.join('、')}`)
      if (!report.items.length) throw new Error('实验入口盘点未完成')
    }
    const rank = (item) => item.blocked ? 0 : item.pendingDelivery || item.firstShipment.kind === 'pending' ? 1 : 2
    report.items.sort((a, b) => rank(a) - rank(b))
  } catch (error) {
    report.failures.push({ code: 'lifecycle-unavailable', message: error.message })
  }
  const passed = (id) => report.checks.some(check => check.id === id && check.status === 'pass')
  report.registrationOk = ['candidate-catalog', 'catalog-selfcheck', 'release-history', 'experimental-registration'].every(passed)
  report.compatibilityOk = !report.failures.length
  report.releaseAllowed = report.registrationOk && report.compatibilityOk && !report.items.some((item) => item.blocked)
  report.ok = report.releaseAllowed
  mkdirSync(path.dirname(reportPath), { recursive: true })
  writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n', 'utf8')
  return report
}

export function printAddonApiLifecycle(report) {
  const verdict = !report.registrationOk ? '登记检查失败' : !report.compatibilityOk ? 'API 契约检查失败' : report.releaseAllowed ? '复核通过' : '复核阻塞发布'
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
