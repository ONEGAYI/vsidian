// 实验入口的只读盘点。生成器只消费仓库中的声明和发行证据；兼容检查与查询还复验 Git 对象。
import { readFileSync } from 'node:fs'
import path from 'node:path'
import ts from 'typescript'
import { compareSemver } from './styleContractCheck.mjs'

const HOST = 'src/host/addons/addonRegistry.ts'
const LOADER = 'src/webview/addonPageLoader.ts'
const SDK = 'src/shared/addonPage.ts'
const EVIDENCE = 'test/addon-api/release-evidence.json'
const CATALOG = 'src/shared/addonApiCatalog.ts'
const IDENTITY = 'src/shared/addonIdentity.ts'
const SEMVER = /^\d+\.\d+\.\d+$/
const nonBlank = (value) => typeof value === 'string' && value.trim().length > 0

// 这里仅检查登记结构；版本是否到达、能否交付单独判定。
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
  const mounted = (p) => ts.isShorthandPropertyAssignment(p) ||
    (ts.isPropertyAssignment(p) && !['undefined', 'null'].includes(p.initializer.getText()))
  const runtime = properties(assigned, LOADER, mounted)
  const shape = source(SDK).statements.find((s) => ts.isInterfaceDeclaration(s) && s.name.text === 'VsidianAddonPageSdk')
  const declared = properties(shape?.members.find((m) => m.name?.text === 'experimental')?.type, SDK, () => true)
  // 顶层稳定入口包括常规字段和现有的条件展开 ...(facet ? { key: facet } : {})。
  const stable = new Map()
  for (const prop of sdk.properties) {
    for (const field of prop.expression?.expression?.whenTrue?.properties ?? [prop]) {
      if (mounted(field)) stable.set(field.name.text, shape.members.find(m => m.name?.text === field.name.text)?.type?.getText())
    }
  }
  const bound = defaults.properties.find(p => p.name?.text === 'apiVersion')?.initializer?.getText() === 'ADDON_API_VERSION'
  return { provided, runtime, declared, stable, bound }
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
  if (!delivery) {
    const overdue = hostOrder > 0 || apiOrder > 0
    return waiting(overdue, overdue ? '已越过目标但缺正式发行证据' : '目标候选已就绪',
      overdue ? '补核原版本 Release 与 VSIX，不得跳过未交付版本' : '可发布或同版重试，成功后登记正式 Release 与 VSIX')
  }
  const { proof, record } = delivery
  const day = proof.publishedAt.slice(0, 10)
  if (now && day > now) return waiting(true, '回执日期晚于本次评估日', '核对评估日和正式发行日期')
  try {
    if (day < decision.decidedAt) throw new Error('发行早于决定')
    if (promote && (record.stableApi?.version !== api || !record.stableApi.properties.includes(decision.stableProperty ?? registration.entry) ||
        release.status !== 'released' || release.releasedAt !== day)) {
      throw new Error('目标 VSIX 未证实对应稳定属性或 API 发行版本与日期不匹配')
    }
    if (!promote && Object.hasOwn(record.experimental, registration.entry)) throw new Error('目标 VSIX 仍提供实验入口')
    if (gitAccess) verifyTaggedDecision(file => gitAccess.showCommitFile(proof.commit, file), registration, decision)
  } catch (error) {
    problem(`${label}：${error.message}`, EVIDENCE)
    return waiting(true, error.message, '核对目标标签、正式 Release 与 VSIX')
  }
  return {
    status: promote ? '稳定版已发布' : '已退役', blocked: false, pendingDelivery: false,
    reason: `${label} 已交付`, nextAction: decision.migration, deliveryReceipt: proof,
    ...(promote ? { stableRelease: { version: api, stableApiId: decision.stableApiId, releasedAt: day, releaseUrl: proof.releaseUrl } } : {}),
  }
}

/** 按所有事实源的并集盘点，不能只遍历维护者填过的记录。now 不参与静态登记校验。 */
export function inspectAddonApiLifecycle({ root, catalog, gitAccess, now, candidateVersion }) {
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
    const withdrawn = plans.length > 0 && !provided.has(entry) && !runtime.has(entry) && !declared.has(entry)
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
    const firstShipment = validateFirstShipment(record, first.get(entry), legacy.some((e) => e.entry === entry), problem)
    const unknown = firstShipment.kind === 'unknown'
    const pending = firstShipment.kind === 'pending'
    let delivery
    for (const decision of plans) {
      delivery = { ...delivery, ...evaluateExperimentDelivery({
        registration: record, decision, catalog, candidateVersion, now, issued, withdrawn, surfaces, read, gitAccess, problem,
      }) }
      if (delivery.pendingDelivery) {
        if (decision !== decisions.at(-1)) problem('前一交付未完成，不能用后续决定跳过')
        break
      }
    }
    items.push({
      entry, apiId: record?.apiId, version: version ?? record?.version, runtimeAvailable: provided.has(entry) && !!runtime.get(entry) && declared.has(entry),
      firstShipment, decisions, reviewAt: null, stableRelease: null,
      status: unknown ? '待人工盘点' : pending ? '待首次发布' : '已随包实验',
      nextAction: unknown ? `补齐发行证据：${firstShipment.reason}` : pending ? '实际发行后登记首发证据' : '在 ADDON_API_EXPERIMENTS 记录复核决定',
      ...delivery,
      blocked: (delivery?.blocked ?? unknown) || failures.some((f) => f.entry === entry),
    })
  }
  return { ok: failures.length === 0, now, candidateVersion, items, failures }
}
