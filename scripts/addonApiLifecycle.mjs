// 实验入口的只读盘点。生成器只消费仓库中的声明和发行证据；兼容检查与查询还复验 Git 对象。
import { readFileSync } from 'node:fs'
import path from 'node:path'
import MarkdownIt from 'markdown-it'
import ts from 'typescript'
import { compareSemver, daysBetween } from './styleContractCheck.mjs'

const HOST = 'src/host/addons/addonRegistry.ts'
const LOADER = 'src/webview/addonPageLoader.ts'
const SDK = 'src/shared/addonPage.ts'
const EVIDENCE = 'test/addon-api/release-evidence.json'
const CATALOG = 'src/shared/addonApiCatalog.ts'
const IDENTITY = 'src/shared/addonIdentity.ts'
const BEFORE_TRACKING = '1.22.2'
const SEMVER = /^\d+\.\d+\.\d+$/
const nonBlank = (value) => typeof value === 'string' && value.trim().length > 0

// 登记字段与日历无关，生成参考和日常 PR 也必须校验。
function checkDecisionFields(decisions, problem) {
  if (!Array.isArray(decisions)) return problem('缺 decisions 决策历史，尚未复核请填空数组')
  const fields = {
    extend: ['reviewAt'],
    promote: ['targetVersion', 'targetHostVersion', 'stableApiId', 'migration'],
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
    if (decision.kind !== 'extend' && !SEMVER.test(decision.targetVersion)) problem(`decisions[${i}] 缺有效 targetVersion`)
    if (decision.kind === 'promote') {
      if (!SEMVER.test(decision.targetHostVersion)) problem(`decisions[${i}] 缺有效 targetHostVersion`)
      if (decision.stableProperty !== undefined && !nonBlank(decision.stableProperty)) problem(`decisions[${i}] 缺有效 stableProperty`)
    }
  }
}

export function validReviewDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value
}

/** D 按正式 Release 的 UTC 日期计算。静态检查不传 now，只派生固定复核日、校验决定历史。 */
function evaluateExperimentReview({ firstShipment, firstShipmentTarget, candidateVersion, decisions, now, problem }) {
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
    if (firstShipmentTarget) {
      const blocked = candidateVersion !== firstShipmentTarget
      return {
        ...base, status: '待首次发布', firstShipmentTarget, pendingDelivery: true, blocked,
        reason: `首发候选 ${firstShipmentTarget} 尚无正式随包记录`,
        nextAction: blocked ? `重试 ${firstShipmentTarget} 或补核该版 Release 和 VSIX 后登记首发` : '本版可重试，正式发行后登记 Release 和 VSIX',
      }
    }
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
function source(read, file) {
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

function readHost(read) {
  const host = source(read, HOST)
  const registry = host.statements.find((s) => ts.isFunctionDeclaration(s) && s.name?.text === 'createDefaultRegistryPorts')
  const defaults = registry?.body?.statements.find(ts.isReturnStatement)?.expression
  const versions = new Map(host.statements.filter(ts.isVariableStatement)
    .flatMap((s) => s.declarationList.declarations.map((d) => [d.name.text, d.initializer?.text])))
  const hostTable = defaults?.properties?.find((p) => p.name?.text === 'experimental')?.initializer
  const provided = properties(hostTable, HOST, (p) => {
    const value = p.initializer
    return value && ts.isStringLiteral(value) ? value.text : versions.get(value?.text)
  })

  const bound = defaults.properties.find(p => p.name?.text === 'apiVersion')?.initializer?.getText() === 'ADDON_API_VERSION'
  return { provided, bound }
}

// 只承认 SDK 所在块已定义的常量、同名环境注入、带实际方法的对象和条件装配。
// 同时用于实验入口、转正面和历史标签，不能凭一个属性名断定能力已提供。
function sdkMounts(sdk, loader) {
  const env = loader.statements.find(s => ts.isInterfaceDeclaration(s) && s.name.text === 'AddonPageLoaderEnv')
  const injected = node => ts.isPropertyAccessExpression(node) && node.expression.getText() === 'env' &&
    env?.members.some(m => m.name?.text === node.name.text)
  let block = sdk.parent
  while (block && !block.statements) block = block.parent
  const bindings = new Map(block.statements.filter(s => s.end < sdk.pos && ts.isVariableStatement(s) &&
    (s.declarationList.flags & ts.NodeFlags.Const))
    .flatMap(s => s.declarationList.declarations.map(d => [d.name.text, d.initializer])))
  function guard(node, key) {
    if (ts.isBinaryExpression(node)) {
      if (node.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) return guard(node.left, key) && guard(node.right, key)
      return node.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken &&
        node.left.getText() === 'page' && ['editor', 'settings'].includes(node.right.text)
    }
    return injected(node) || (ts.isIdentifier(node) && bindings.has(node.text)) ||
      (ts.isCallExpression(node) && node.expression.getText() === 'manifest.experimental?.includes' && node.arguments[0]?.text === key)
  }
  function mounted(value, key) {
    if (!value) return false
    if (ts.isParenthesizedExpression(value)) return mounted(value.expression, key)
    if (ts.isIdentifier(value)) {
      const init = bindings.get(value.text)
      return !!init && init.end < value.pos && mounted(init, key)
    }
    if (ts.isPropertyAccessExpression(value)) return injected(value) && value.name.text === key
    if (ts.isConditionalExpression(value)) {
      return guard(value.condition, key) && value.whenFalse.getText() === 'undefined' && mounted(value.whenTrue, key)
    }
    return ts.isObjectLiteralExpression(value) && value.properties.some(p => ts.isMethodDeclaration(p) ||
      (ts.isPropertyAssignment(p) && (ts.isArrowFunction(p.initializer) || ts.isFunctionExpression(p.initializer))))
  }
  return (p, condition) => (!condition || guard(condition, p.name?.text)) &&
    mounted(ts.isShorthandPropertyAssignment(p) ? p.name : p.initializer, p.name?.text)
}

function readSurfaces(read) {
  function findSdk(node) {
    if (ts.isVariableDeclaration(node) && node.name.text === 'sdk' && node.type?.getText() === 'VsidianAddonPageSdk') {
      return node.initializer
    }
    return ts.forEachChild(node, findSdk)
  }
  const loader = source(read, LOADER)
  const sdk = findSdk(loader)
  if (!sdk || !ts.isObjectLiteralExpression(sdk)) throw new Error(`${LOADER} 缺显式 SDK 装配`)
  const assigned = sdk.properties.find(p => p.name?.text === 'experimental')?.initializer
  const mounted = sdkMounts(sdk, loader)
  const runtime = properties(assigned, LOADER, mounted)
  const shape = source(read, SDK).statements.find((s) => ts.isInterfaceDeclaration(s) && s.name.text === 'VsidianAddonPageSdk')
  const declared = properties(shape?.members.find((m) => m.name?.text === 'experimental')?.type, SDK, () => true)
  // 顶层稳定入口包括常规字段和现有的条件展开 ...(facet ? { key: facet } : {})。
  const stable = new Map()
  for (const prop of sdk.properties) {
    const conditional = prop.expression?.expression
    for (const field of conditional?.whenTrue?.properties ?? [prop]) {
      if (mounted(field, conditional?.condition)) stable.set(field.name.text, shape.members.find(m => m.name?.text === field.name.text)?.type?.getText())
    }
  }
  return { ...readHost(read), runtime, declared, stable }
}

// 主线首次升本体版本时，按该提交实际提供的入口锁定候选；清单中无关的元数据修改不算。
// 这只跟踪交付义务，不能产生首发事实或启动 14 天计时。
function firstShipmentTargets(gitAccess, candidateVersion, registrations) {
  const targets = new Map()
  const ref = `refs/tags/v${BEFORE_TRACKING}`
  let previous = BEFORE_TRACKING
  for (const sha of gitAccess.packageCommitsSince(ref)) {
    const read = file => gitAccess.showCommitFile(sha, file)
    const version = JSON.parse(read('package.json'))?.version
    if (!SEMVER.test(version)) throw new Error(`${sha} 缺有效本体版本`)
    if (compareSemver(version, previous) <= 0) continue
    previous = version
    for (const key of readHost(read).provided.keys()) {
      if (!targets.has(key)) targets.set(key, version)
    }
  }
  // 本地预检有可能早于发布提交，当前未提交的首个升版也必须能通过。
  if (compareSemver(candidateVersion, BEFORE_TRACKING) > 0) {
    for (const { entry } of registrations) if (!targets.has(entry)) targets.set(entry, candidateVersion)
  }
  return targets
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
  const { stableApi } = record
  if (stableApi !== undefined && (!SEMVER.test(stableApi?.version) || !Array.isArray(stableApi.properties) ||
      stableApi.properties.some(key => !nonBlank(key) || key === 'experimental'))) {
    throw new Error(`${tagName} 缺 VSIX 稳定 API 版本或 SDK 属性`)
  }
  if (gitAccess) {
    if (gitAccess.resolveCommit(`refs/tags/${tagName}`) !== commit) throw new Error(`${tagName} 不可达或标签提交不符`)
    const read = (file) => gitAccess.showCommitFile(commit, file)
    if (JSON.parse(read('package.json'))?.version !== version) throw new Error(`${tagName} 本体版本与标签不符`)
    const { provided, runtime, declared, stable, bound } = readSurfaces(read)
    if (stableApi && (!bound || readApiVersion(read) !== stableApi.version || stableApi.properties.some(key => !stable.get(key)))) {
      throw new Error(`${tagName} 的稳定 API 版本或 SDK 装配与 VSIX 证据不符`)
    }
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

function readShipments(receipts, gitAccess, fail) {
  if (!Array.isArray(receipts)) throw new Error(`${EVIDENCE} 必须为发行证据数组`)
  const first = new Map()
  const issued = new Map()
  const tags = new Set()
  for (const record of receipts) {
    try {
      if (tags.has(record.tagName)) throw new Error(`重复的发行记录 ${record.tagName}`)
      tags.add(record.tagName)
      const proof = verifyReleaseEvidence(record, gitAccess)
      issued.set(proof.version, { proof, record })
      for (const entry of Object.keys(record.experimental)) {
        if (!first.has(entry) || proof.publishedAt < first.get(entry).publishedAt) first.set(entry, proof)
      }
    } catch (err) {
      fail(null, err.message, EVIDENCE)
    }
  }
  return { first, issued }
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

function readApiVersion(read) {
  return read(IDENTITY)?.match(/export const ADDON_API_VERSION = '([^']+)'/)?.[1]
}

function hasPublicType(read, file, type) {
  if (!file?.startsWith('src/shared/') || file.includes('..')) return false
  const text = read(file)
  if (!text) return false
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)
  return !source.parseDiagnostics.length && source.statements.some(s => s.name?.text === type && s.getText().startsWith('export '))
}

/** 只取标签中的字面记录，不执行历史代码，也不拿当前清单补齐历史发布面。 */
function verifyTaggedDecision(read, registration, decision) {
  const text = read(CATALOG)
  if (!text) throw new Error('目标标签缺 API 清单')
  const tree = ts.createSourceFile(CATALOG, text, ts.ScriptTarget.Latest, true)
  if (tree.parseDiagnostics.length) throw new Error('目标标签的 API 清单不可解析')
  const constants = new Map(tree.statements.filter(ts.isVariableStatement)
    .flatMap(s => s.declarationList.declarations.map(d => [d.name.text, d.initializer])))
  const field = (row, name) => row?.properties?.find(p => p.name?.text === name)?.initializer
  const rowFor = (table, fieldName, value) =>
    constants.get(table)?.elements?.find(row => field(row, fieldName)?.text === value)
  const experiment = rowFor('ADDON_API_EXPERIMENTS', 'entry', registration.entry)
  const shipment = field(experiment, 'firstShipment')
  const first = shipment && ts.isIdentifier(shipment) ? constants.get(shipment.text) : shipment
  const matches = (row, expected) => Object.entries(expected).every(([key, value]) => field(row, key)?.text === value)
  const history = field(experiment, 'decisions')?.elements
  const through = registration.decisions.indexOf(decision)
  if (field(experiment, 'apiId')?.text !== registration.apiId ||
      !matches(first?.expression ?? first, registration.firstShipment) ||
      !registration.decisions.slice(0, through + 1).every((d, i) => matches(history?.[i], d))) {
    throw new Error('目标标签缺对应的首发事实或复核决定，不能事后补写')
  }
  if (decision.kind === 'promote') {
    const entry = rowFor('ADDON_API_ENTRIES', 'id', decision.stableApiId)
    const release = rowFor('ADDON_API_RELEASES', 'version', decision.targetVersion)
    const type = readSurfaces(read).stable.get(decision.stableProperty ?? registration.entry)
    const signature = field(entry, 'signatures')?.elements?.find(s => field(s, 'symbols')?.elements?.some(v => v.text === type))
    if (field(entry, 'layer')?.text !== 'stable-candidate' ||
        !hasPublicType(read, field(signature, 'module')?.text, type) ||
        !['released', 'candidate'].includes(field(release, 'status')?.text)) {
      throw new Error('目标标签缺对应的稳定条目、签名或版本记录')
    }
  }
}

/** 转正须核对版本、稳定条目、具体 SDK 属性和其公开类型，不能仅凭版本号推断。 */
function promotionReady({ catalog, registration, decision, surfaces, read }) {
  const entry = catalog.ADDON_API_ENTRIES.find(e => e.id === decision.stableApiId)
  const key = decision.stableProperty ?? registration.entry
  const type = surfaces.stable.get(key)
  if (!surfaces.bound || key === 'experimental' || !type || entry?.layer !== 'stable-candidate') return false
  const signature = entry.signatures.find(s => s.symbols.includes(type))
  return hasPublicType(read, signature?.module, type)
}

// 公开公告本身就是候选意图。只接受对应版本段首条完整公告，不按关键词、日志日期或当前工作树推断。
const FIVE_DAY_NOTICE = '- 稳定 API 移除规则：自本版正式发行起，首次发布弃用声明及替代方案的能力须满 5 天；以前的声明仍须满 30 天，重新公告不改变起点。两者均须在移除前已发行至少两个后续 API 次版本。'
const changelogParser = new MarkdownIt({ html: true })

function hasPublicRemovalAnnouncement(log, version) {
  if (!log) return false
  // HTML 注释、围栏、引用等是各自的块，不能把里面的源码行当作顶层版本和列表。
  const lines = log.replace(/\r\n?/g, '\n').split('\n')
  const blocks = changelogParser.parse(log, {}).filter(token => token.level === 0 && token.map)
  const firstLine = block => lines[block.map[0]]
  const prefix = `## ${version} - `
  const sections = blocks.filter(block => block.type === 'heading_open' && block.tag === 'h2' &&
    firstLine(block).startsWith(prefix))
  if (sections.length !== 1 || !validReviewDate(firstLine(sections[0]).slice(prefix.length))) return false
  const first = blocks[blocks.indexOf(sections[0]) + 1]
  return first?.type === 'bullet_list_open' && firstLine(first) === FIVE_DAY_NOTICE
}

function verifyRemovalAnnouncement(gitAccess, commit, version, source) {
  const log = gitAccess.showCommitFile(commit, 'CHANGELOG-API.md')
  if (!hasPublicRemovalAnnouncement(log, version)) {
    throw new Error(`${source}的 CHANGELOG-API.md 缺 API ${version} 的 5 天规则公告，不能启用短期限`)
  }
}

/** 目标候选允许同版重试。下一次本体发行即使未升 API，也必须先对上目标回执。 */
export function evaluateExperimentDelivery(context) {
  const { registration, decision, catalog, candidateVersion, now, issued, withdrawn, gitAccess, problem } = context
  const read = file => {
    try {
      return context.read(file)
    } catch (error) {
      problem(`无法读取转正证据 ${file}：${error.message}`, file)
      return null
    }
  }
  const promote = decision.kind === 'promote'
  const target = promote ? decision.targetHostVersion : decision.targetVersion
  const api = decision.targetVersion
  const label = promote ? `API ${api} / Vsidian ${target}` : `Vsidian ${target}`
  const waiting = (blocked, reason, nextAction) => ({
    status: promote ? '已决定转正，待发布' : '已决定退役，待发布',
    pendingDelivery: true, blocked, reason, nextAction: `${label}：${nextAction}`, deliveryReceipt: null,
  })
  if (!SEMVER.test(target) || !SEMVER.test(api) || !SEMVER.test(candidateVersion)) {
    return waiting(true, '版本无效', '补齐有效的交付目标与候选版本')
  }
  const hostOrder = compareSemver(candidateVersion, target)
  const runtimeApi = promote ? readApiVersion(read) : null
  if (promote && !SEMVER.test(runtimeApi)) return waiting(true, '无法核实宿主 API 版本', '检查 ADDON_API_VERSION')
  const apiOrder = promote ? compareSemver(runtimeApi, api) : hostOrder
  if (hostOrder < 0 && apiOrder < 0) return waiting(false, '目标未到', '按计划准备公开面与迁移说明')
  const release = catalog.ADDON_API_RELEASES.find(r => r.version === api)
  if (promote && (apiOrder < 0 || hostOrder < 0 || !['released', 'candidate'].includes(release?.status) ||
      (release.status === 'released' && (!release.releasedAt || release.releasedAt < decision.decidedAt)) ||
      !promotionReady({ ...context, read }))) {
    return waiting(true, '转正交付准备不完整', `核对 ${decision.stableApiId} 的稳定条目、签名、SDK 装配和版本绑定`)
  }
  if (!promote && !withdrawn) return waiting(true, '仍提供实验入口', '撤下宿主承诺、SDK 声明和装配')
  const delivery = issued.get(target)
  if (!delivery && promote && release.status === 'released') {
    problem(`${label} 未核实正式 Release 和 VSIX，不能预填发行日期`, CATALOG)
    return waiting(true, '转正版本缺正式回执', '发布前登记为 candidate，不填 releasedAt；已发出则补核原版本回执')
  }
  if (!delivery) {
    const overdue = hostOrder > 0 || apiOrder > 0
    return waiting(overdue, overdue ? '已越过目标但缺正式发行证据' : '目标候选已就绪',
      overdue ? '补核原版本 Release 与 VSIX，不得跳过未交付版本' : '可发布或同版重试，成功后登记正式 Release 与 VSIX')
  }
  const { proof, record } = delivery
  let announcedPolicy
  const day = proof.publishedAt.slice(0, 10)
  if (now && day > now) return waiting(true, '回执日期晚于本次评估日', '核对评估日和正式发行日期')
  try {
    if (day < decision.decidedAt) throw new Error('发行早于决定')
    if (promote && (record.stableApi?.version !== api || !record.stableApi.properties.includes(decision.stableProperty ?? registration.entry) ||
        release.status !== 'released' || release.releasedAt !== day)) {
      throw new Error('目标 VSIX 未证实对应稳定属性或 API 发行版本与日期不匹配')
    }
    if (!promote && Object.hasOwn(record.experimental, registration.entry)) throw new Error('目标 VSIX 仍提供实验入口')
    if (gitAccess) {
      verifyTaggedDecision(file => gitAccess.showCommitFile(proof.commit, file), registration, decision)
      if (promote && release.removalPolicy === '5-days') {
        if (context.history?.candidates?.has(api)) {
          verifyRemovalAnnouncement(gitAccess, context.history.sha, api, '候选锚点')
        }
        verifyRemovalAnnouncement(gitAccess, proof.commit, api, '正式标签')
        announcedPolicy = release.removalPolicy
      }
    }
  } catch (error) {
    problem(`${label}：${error.message}`, EVIDENCE)
    return waiting(true, error.message, '核对目标标签、正式 Release 与 VSIX')
  }
  return {
    status: promote ? '稳定版已发布' : '已退役', blocked: false, pendingDelivery: false,
    reason: `${label} 已交付`, nextAction: decision.migration, deliveryReceipt: proof,
    ...(promote ? { stableRelease: {
      version: api, stableApiId: decision.stableApiId, releasedAt: day, releaseUrl: proof.releaseUrl,
      ...(announcedPolicy ? { removalPolicy: announcedPolicy } : {}),
    } } : {}),
  }
}

/** 按所有事实源的并集盘点，不能只遍历维护者填过的记录。now 不参与静态登记校验。 */
export function inspectAddonApiLifecycle({ root, catalog, gitAccess, now, candidateVersion, history }) {
  const read = (file) => readFileSync(path.join(root, file), 'utf8')
  const surfaces = readSurfaces(read)
  const { provided, runtime, declared } = surfaces
  candidateVersion ??= JSON.parse(read('package.json')).version
  const failures = []
  const fail = (entry, message, evidence = CATALOG) => {
    failures.push({ code: 'experimental-registration', entry, message: entry ? `${entry}：${message}` : message, evidence })
  }
  const receipts = JSON.parse(read(EVIDENCE))
  const { first, issued } = readShipments(receipts, gitAccess, fail)
  const registrations = catalog.ADDON_API_EXPERIMENTS
  if (!Array.isArray(registrations)) throw new Error('缺 ADDON_API_EXPERIMENTS 登记表')
  checkExperimentHistory(history, gitAccess, registrations, receipts, fail)
  const targets = now && gitAccess ? firstShipmentTargets(gitAccess, candidateVersion, registrations) : new Map()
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
    const decisions = Array.isArray(record?.decisions) ? record.decisions : []
    const plans = decisions.filter(d => d?.kind === 'promote' || d?.kind === 'retire')
    const plan = plans.at(-1)
    const target = plan?.kind === 'promote' ? plan.targetHostVersion : plan?.targetVersion
    const canWithdraw = SEMVER.test(target) && compareSemver(candidateVersion, target) >= 0
    const withdrawn = canWithdraw && !provided.has(entry) && !runtime.has(entry) && !declared.has(entry)
    if (!entry || matches.length !== 1) problem('须在 ADDON_API_EXPERIMENTS 中唯一登记')
    const detached = withdrawn && publicEntries.length === 0
    if (!record?.apiId || (!detached && (publicEntries.length !== 1 || publicEntries[0].id !== record.apiId))) {
      problem('apiId 须与唯一公开实验条目对应')
    }
    if (!withdrawn) {
      if (!SEMVER.test(version) || version !== record?.version) problem(`宿主版本 ${version ?? '缺失'} 与已登记版本 ${record?.version ?? '缺失'} 不匹配`, HOST)
      if (!declared.has(entry)) problem('VsidianAddonPageSdk 缺 experimental 声明', SDK)
      if (!runtime.get(entry)) problem('编辑器 SDK 缺 experimental 运行时装配', LOADER)
    }
    checkDecisionFields(record?.decisions, problem)
    const isLegacy = legacy.some(e => e.entry === entry)
    const firstShipment = validateFirstShipment(record, first.get(entry), isLegacy, problem)
    const firstShipmentTarget = targets.get(entry)
    if (!isLegacy && firstShipmentTarget && firstShipment.kind !== 'pending' && firstShipment.version !== firstShipmentTarget) {
      problem(`须补核首发候选 ${firstShipmentTarget} 的 Release 和 VSIX，不能跳过原版本`, EVIDENCE)
    }
    const review = evaluateExperimentReview({ firstShipment, firstShipmentTarget, candidateVersion, decisions, now, problem })
    let delivery
    for (const decision of plans) {
      delivery = { ...delivery, ...evaluateExperimentDelivery({
        registration: record, decision, catalog, candidateVersion, now, issued, withdrawn, surfaces, read, gitAccess, history, problem,
      }) }
      if (delivery.pendingDelivery) {
        if (decision !== decisions.at(-1)) problem('前一交付未完成，不能用后续决定跳过')
        break
      }
    }
    items.push({
      entry, apiId: record?.apiId, version: version ?? record?.version, runtimeAvailable: provided.has(entry) && !!runtime.get(entry) && declared.has(entry),
      firstShipment, decisions, stableRelease: null,
      ...review,
      ...delivery,
      // 交付准备就绪不能改写复核阻塞的原因（例如尚未生效的转正决定）。
      ...(review.blocked ? { status: review.status, reason: review.reason, nextAction: review.nextAction } : {}),
      blocked: review.blocked || !!delivery?.blocked || failures.some((f) => f.entry === entry),
    })
  }
  return { ok: failures.length === 0, now, candidateVersion, items, failures }
}
