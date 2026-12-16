// 实验入口的只读盘点。生成器只消费仓库中的声明和发行证据；兼容检查与查询还复验 Git 对象。
import { readFileSync } from 'node:fs'
import path from 'node:path'
import ts from 'typescript'
import { daysBetween } from './styleContractCheck.mjs'

const HOST = 'src/host/addons/addonRegistry.ts'
const LOADER = 'src/webview/addonPageLoader.ts'
const SDK = 'src/shared/addonPage.ts'
const EVIDENCE = 'test/addon-api/release-evidence.json'
const CATALOG = 'src/shared/addonApiCatalog.ts'
const SEMVER = /^\d+\.\d+\.\d+$/
const nonBlank = (value) => typeof value === 'string' && value.trim().length > 0

// 登记字段与日历无关，生成参考和日常 PR 也必须校验。
function checkDecisionFields(decisions, problem) {
  if (!Array.isArray(decisions)) return problem('缺 decisions 决策历史，尚未复核请填空数组')
  const fields = {
    extend: ['reviewAt'],
    promote: ['targetVersion', 'stableApiId', 'migration'],
    retire: ['targetVersion', 'scope', 'impact', 'migration'],
  }
  for (const [i, decision] of decisions.entries()) {
    const required = fields[decision?.kind]
    if (!Array.isArray(required)) {
      problem(`decisions[${i}] 缺有效决定类型`)
      continue
    }
    for (const field of ['decidedAt', 'reason', ...required]) {
      if (!nonBlank(decision[field])) problem(`decisions[${i}] 缺 ${field}`)
    }
  }
}

export function validReviewDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value
}

/** D 按正式 Release 的 UTC 日期计算。静态检查不传 now，只派生固定复核日、校验决定历史。 */
function evaluateExperimentReview({ firstShipment, decisions, now, problem }) {
  const firstDay = firstShipment.publishedAt?.slice(0, 10)
  const due = firstDay ? new Date(firstDay) : null
  if (due) due.setUTCDate(due.getUTCDate() + 14)
  let reviewAt = due?.toISOString().slice(0, 10) ?? null
  for (const [i, decision] of decisions.entries()) {
    const decidedAt = decision?.decidedAt
    if (!validReviewDate(decidedAt) || (firstDay && decidedAt < firstDay) || (i && decidedAt <= decisions[i - 1]?.decidedAt)) {
      problem(`decisions[${i}].decidedAt 须为有效日期，不早于首发并按时间递增`)
    }
    if (decision?.kind === 'extend') {
      if (!validReviewDate(decision.reviewAt) || decision.reviewAt <= decidedAt || (reviewAt && decision.reviewAt <= reviewAt)) {
        problem(`decisions[${i}].reviewAt 须为决定日和原复核日之后的有效日期`)
      } else {
        reviewAt = decision.reviewAt
      }
    }
  }
  const latest = decisions.at(-1)
  const base = { reviewAt, daysUntilReview: null, pendingDelivery: false, blocked: false }
  const action = '请维护者在 ADDON_API_EXPERIMENTS 追加转正、继续实验或退役决定'
  if (firstShipment.kind === 'pending') {
    if (decisions.length) problem('尚未首次随包，不能预填复核决定')
    return { ...base, status: '待首次发布', reason: '尚无正式随包记录', nextAction: '实际发行后登记首发证据' }
  }
  if (now && latest?.decidedAt > now) {
    return { ...base, status: '决定未生效', blocked: true, reason: `决定日期 ${latest.decidedAt} 晚于评估日`, nextAction: '核对实际决定日期，未来决定不能放行本次发布' }
  }
  if (latest?.kind === 'promote' || latest?.kind === 'retire') {
    const status = latest.kind === 'promote' ? '已决定转正，待发布' : '已决定退役，待发布'
    return { ...base, status, pendingDelivery: true, reason: latest.reason, nextAction: `核对目标版本 ${latest.targetVersion} 的交付证据` }
  }
  if (!reviewAt) {
    return { ...base, status: '待人工盘点', blocked: true, reason: firstShipment.reason, nextAction: `补齐发行证据（${firstShipment.reason}），或${action}` }
  }
  const daysUntilReview = now ? daysBetween(now, reviewAt) : null
  const blocked = daysUntilReview !== null && daysUntilReview <= 0
  return {
    ...base, blocked, daysUntilReview,
    status: blocked ? '待复核' : latest ? '继续实验' : '实验中',
    reason: blocked ? (latest ? '延期已到期，未追加决定' : '首次复核已到期，尚无决定') : latest?.reason ?? '首次随包后满 14 天须复核',
    nextAction: action,
  }
}

// 不执行历史版本或宿主代码。只接受可静态核对的显式表，无法识别时失败而非按空表放行。
function readSurfaces(read) {
  function source(file) {
    const text = read(file)
    if (!text) throw new Error(`无法读取 ${file}`)
    const tree = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)
    if (tree.parseDiagnostics.length) throw new Error(`${file} 语法错误：${tree.parseDiagnostics[0].messageText}`)
    return tree
  }
  function properties(container, file, project) {
    const fields = container?.properties ?? container?.members
    if (!fields) throw new Error(`${file} 缺显式 experimental 表`)
    const result = new Map()
    for (const prop of fields) {
      const entry = prop.name?.text
      if (!entry) throw new Error(`${file} 的 experimental 不支持展开或动态键：${prop.getText()}`)
      if (result.has(entry)) throw new Error(`${file} 的 experimental.${entry} 重复`)
      result.set(entry, project(prop))
    }
    return result
  }
  const host = source(HOST)
  const registry = host.statements.find((s) => ts.isFunctionDeclaration(s) && s.name?.text === 'createDefaultRegistryPorts')
  const defaults = registry?.body?.statements.find(ts.isReturnStatement)?.expression
  const versions = new Map(host.statements.filter(ts.isVariableStatement)
    .flatMap((s) => s.declarationList.declarations.map((d) => [d.name.text, d.initializer?.text])))
  const hostTable = defaults?.properties?.find((p) => p.name?.text === 'experimental')?.initializer
  const provided = properties(hostTable, HOST, (p) => {
    const value = p.initializer
    return value && ts.isStringLiteral(value) ? value.text : versions.get(value?.text)
  })

  function findSdk(node) {
    if (ts.isVariableDeclaration(node) && node.name.text === 'sdk' && node.type?.getText() === 'VsidianAddonPageSdk') {
      return node.initializer
    }
    return ts.forEachChild(node, findSdk)
  }
  const sdk = findSdk(source(LOADER))
  const assigned = sdk?.properties?.find((p) => p.name?.text === 'experimental')?.initializer
  const runtime = properties(assigned, LOADER, (p) =>
    ts.isShorthandPropertyAssignment(p) || (ts.isPropertyAssignment(p) && !['undefined', 'null'].includes(p.initializer.getText())))
  const shape = source(SDK).statements.find((s) => ts.isInterfaceDeclaration(s) && s.name.text === 'VsidianAddonPageSdk')
  const declared = properties(shape?.members.find((m) => m.name?.text === 'experimental')?.type, SDK, () => true)
  return { provided, runtime, declared }
}

function validTimestamp(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(value)) return false
  const date = new Date(value)
  return Number.isFinite(date.valueOf()) && date.toISOString().replace('.000Z', 'Z') === value
}

/** 发行证据只取正式发布和已上传产物；不能仅凭标签、候选台账或 CHANGELOG 判定已发行。 */
export function verifyReleaseEvidence(record, gitAccess) {
  const { tagName, databaseId, publishedAt, isDraft, isPrerelease, asset, commit, experimental } = record
  const version = tagName?.slice(1)
  if (tagName !== `v${version}` || !SEMVER.test(version) || !Number.isSafeInteger(databaseId) || databaseId <= 0 ||
    !validTimestamp(publishedAt) || isDraft !== false || isPrerelease !== false || !/^[a-f0-9]{40}$/.test(commit)) {
    throw new Error(`${tagName} 缺正式 Release、有效时间或提交记录`)
  }
  if (asset?.name !== `vsidian-${version}.vsix` || asset.state !== 'uploaded' || !Number.isSafeInteger(asset.id) ||
    asset.id <= 0 || !Number.isSafeInteger(asset.size) || asset.size <= 0) {
    throw new Error(`${tagName} 缺已上传的 VSIX 证据`)
  }
  if (!experimental || Array.isArray(experimental) || typeof experimental !== 'object' ||
    Object.values(experimental).some((v) => !SEMVER.test(v))) {
    throw new Error(`${tagName} 缺 VSIX 实验入口版本表`)
  }
  if (gitAccess) {
    if (gitAccess.resolveCommit(`refs/tags/${tagName}`) !== commit) throw new Error(`${tagName} 不可达或标签提交不符`)
    const read = (file) => gitAccess.showCommitFile(commit, file)
    if (JSON.parse(read('package.json'))?.version !== version) throw new Error(`${tagName} 本体版本与标签不符`)
    const { provided, runtime, declared } = readSurfaces(read)
    for (const key of new Set([...Object.keys(experimental), ...provided.keys(), ...runtime.keys(), ...declared.keys()])) {
      if (!Object.hasOwn(experimental, key) || provided.get(key) !== experimental[key] || !runtime.get(key) || !declared.has(key)) {
        throw new Error(`${tagName} 的 ${key} 宿主 / SDK 与 VSIX 证据不符`)
      }
    }
  }
  return {
    kind: 'published', version, publishedAt, commit, releaseId: databaseId, assetId: asset.id,
    releaseUrl: `https://github.com/ONEGAYI/vsidian/releases/tag/${tagName}`,
    assetUrl: `https://github.com/ONEGAYI/vsidian/releases/download/${tagName}/${asset.name}`,
  }
}

function firstShipments(receipts, gitAccess, fail) {
  if (!Array.isArray(receipts)) throw new Error(`${EVIDENCE} 必须为发行证据数组`)
  const first = new Map()
  const tags = new Set()
  for (const record of receipts) {
    try {
      if (tags.has(record.tagName)) throw new Error(`重复的发行记录 ${record.tagName}`)
      tags.add(record.tagName)
      const proof = verifyReleaseEvidence(record, gitAccess)
      for (const entry of Object.keys(record.experimental)) {
        if (!first.has(entry) || proof.publishedAt < first.get(entry).publishedAt) first.set(entry, proof)
      }
    } catch (err) {
      fail(null, err.message, EVIDENCE)
    }
  }
  return first
}

function validateFirstShipment(record, proof, legacy, problem) {
  const fact = record?.firstShipment
  if (proof) {
    if (fact?.kind !== 'published' || fact.version !== proof.version || Object.keys(fact).length !== 2) {
      problem(`首次随包须指向 ${proof.version} 的正式发行证据，不得重置日期`, EVIDENCE)
    }
    return proof
  }
  if (fact?.kind === 'unknown' && nonBlank(fact.reason) && Object.keys(fact).length === 2) return fact
  if (fact?.kind === 'pending' && !legacy && Object.keys(fact).length === 1) return fact
  problem('firstShipment 缺有效首发证据或历史缺证原因；新候选只能登记 pending，不填发布日期', EVIDENCE)
  return { kind: 'unknown', reason: '未能核实首次随包' }
}

function checkExperimentHistory(history, gitAccess, registrations, receipts, fail) {
  // 早于 G01 的锚点没有实验登记，仍由旧台账和对应发行标签复验提供保护。
  if (history?.experiments === undefined) return
  const previous = JSON.parse(gitAccess.showCommitFile(history.sha, EVIDENCE))
  if (!Array.isArray(previous) || JSON.stringify(receipts.slice(0, previous.length)) !== JSON.stringify(previous)) {
    fail(null, `发行证据与锚点 ${history.sha} 不符，仅允许追加`, EVIDENCE)
  }
  for (const experiment of history.experiments) {
    const current = registrations.find((record) => record.entry === experiment.entry)
    if (!current || !Array.isArray(current.decisions) ||
        JSON.stringify(current.decisions.slice(0, experiment.decisions.length)) !== JSON.stringify(experiment.decisions)) {
      fail(experiment.entry, `决定历史与锚点 ${history.sha} 不符，仅允许追加`)
    }
  }
}

/** 按所有事实源的并集盘点，不能只遍历维护者填过的记录。now 不参与静态登记校验。 */
export function inspectAddonApiLifecycle({ root, catalog, gitAccess, now, candidateVersion, history }) {
  const read = (file) => readFileSync(path.join(root, file), 'utf8')
  const { provided, runtime, declared } = readSurfaces(read)
  const failures = []
  const fail = (entry, message, evidence = CATALOG) => {
    failures.push({ code: 'experimental-registration', entry, message: entry ? `${entry}：${message}` : message, evidence })
  }
  const receipts = JSON.parse(read(EVIDENCE))
  const first = firstShipments(receipts, gitAccess, fail)
  const registrations = catalog.ADDON_API_EXPERIMENTS
  if (!Array.isArray(registrations)) throw new Error('缺 ADDON_API_EXPERIMENTS 登记表')
  checkExperimentHistory(history, gitAccess, registrations, receipts, fail)
  const entries = catalog.ADDON_API_ENTRIES.filter((e) => e.layer === 'experimental')
  const legacy = catalog.ADDON_API_RELEASES.flatMap((r) => r.experimental)
  const keys = new Set([...provided.keys(), ...runtime.keys(), ...declared.keys(), ...first.keys(),
    ...entries.map((e) => e.experimentalEntry), ...registrations.map((r) => r.entry), ...legacy.map((e) => e.entry)])
  const items = []
  for (const entry of keys) {
    const problem = (message, evidence) => fail(entry, message, evidence)
    const matches = registrations.filter((e) => e.entry === entry)
    const record = matches[0]
    const publicEntries = entries.filter((e) => e.experimentalEntry === entry)
    const version = provided.get(entry)
    if (!entry || matches.length !== 1) problem('须在 ADDON_API_EXPERIMENTS 中唯一登记')
    if (publicEntries.length !== 1 || !record?.apiId || publicEntries[0].id !== record.apiId) problem('apiId 须与唯一公开实验条目对应')
    if (!SEMVER.test(version) || version !== record?.version) problem(`宿主版本 ${version ?? '缺失'} 与已登记版本 ${record?.version ?? '缺失'} 不匹配`, HOST)
    if (!declared.has(entry)) problem('VsidianAddonPageSdk 缺 experimental 声明', SDK)
    if (!runtime.get(entry)) problem('编辑器 SDK 缺 experimental 运行时装配', LOADER)
    checkDecisionFields(record?.decisions, problem)
    const firstShipment = validateFirstShipment(record, first.get(entry), legacy.some((e) => e.entry === entry), problem)
    const decisions = Array.isArray(record?.decisions) ? record.decisions : []
    const review = evaluateExperimentReview({ firstShipment, decisions, now, problem })
    items.push({
      entry, apiId: record?.apiId, version, runtimeAvailable: provided.has(entry) && !!runtime.get(entry) && declared.has(entry),
      firstShipment, decisions, stableRelease: null, ...review,
      blocked: review.blocked || failures.some((f) => f.entry === entry),
    })
  }
  return { ok: failures.length === 0, now, candidateVersion, items, failures }
}
