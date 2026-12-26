import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import ts from 'typescript'
import { parse } from 'yaml'

const fixture = vi.hoisted(() => {
  const cssImportRefresh = 'CSS 片段：被导入文件修改自动刷新、删除降级与缺失恢复（#129）'
  // 与 caseSelection.ts 的 SENSITIVE_CASES 实名单逐字对齐（T01/#621、
  // T02/#622、T03/#623、T04/#624、T05/#625、T06/#626 与 T07/#627 的 PDF
  // 导出真实浏览器用例入组；改名/增删两侧须同步——顺序逐字对齐
  // caseSelection 实际登记序）
  const sensitive = [
    'PDF 导出（#621 T01）：固定输入、真实浏览器生成与本机保存（多页中文 PDF）',
    'PDF 导出（#622 T02）：完整装配、嵌入展开、缺资源选择与绘制证据',
    'PDF 导出（#622 T02）：生成中取消释放与重复执行健康',
    'PDF 导出（#624 T04）：批量执行、相对结构、同名更名与已打开未保存内容（真浏览器）',
    'PDF 导出（#624 T04）：skip 保护已有文件与单项失败继续（真浏览器）',
    'PDF 导出（#624 T04）：缺资源 resume-all 与中途取消保留已完成（真浏览器）',
    'PDF 导出（#623 T03）：多选区严格切片、顺序与资源同源的真浏览器产物',
    'PDF 导出（#623 T03）：选区导出取消释放与选区/源文不变式',
    'PDF 导出（#625 T05）：横纵向/自定义纸张几何、页眉页脚与页码产物断言',
    'PDF 导出（#625 T05）：标题书签结构、重复标题页码与中文标题',
    'PDF 导出（#625 T05）：书签失败不给伪造（无标题文档零 outline）',
    'PDF 导出（#625 T05）：持久默认参数回显（自有设置页键 → 模态预选）',
    'PDF 导出（#626 T06）：三篇合并、分篇书签与页码总页数（真浏览器）',
    'PDF 导出（#626 T06）：每篇另起一页关闭连续排版与样式不跨篇（真浏览器）',
    'PDF 导出（#626 T06）：合并失败/取消无伪成功与缺资源继续（真浏览器）',
    'PDF 导出（#627 T07）：单文档预览、过期刷新与导出同源（真浏览器）',
    'PDF 导出（#627 T07）：批量清单点击选中与自动加载预览（真浏览器）',
    'PDF 导出（#627 T07）：合并预览书签观测与关闭后迟到丢弃（真浏览器）',
  ]
  const restored = [
    '索引维护：批量文件增删的队列收敛与索引守恒（Git 切换量级 100 文件，#202）',
    '附加组件 T07：调序与单项关闭即时生效、joinPrevious 并组撤回与重载恢复，#356',
    '附加组件 T15：渲染样例停用降级、故障恢复与自处理缺陷对照（#364）',
  ]
  const names = [
    '普通甲', sensitive[0]!, '普通乙', sensitive[1]!, '普通丙', sensitive[2]!,
    '普通丁', sensitive[3]!, '普通戊', sensitive[4]!, '普通己', sensitive[5]!, '普通庚', sensitive[6]!,
    '普通辛', sensitive[7]!, '普通壬', sensitive[8]!, '普通癸', sensitive[9]!, '普通子', sensitive[10]!,
    '普通丑', sensitive[11]!, '普通午', sensitive[12]!, '普通未', sensitive[13]!, '普通申', sensitive[14]!,
    '普通寅', sensitive[15]!, '普通卯', sensitive[16]!, '普通辰', sensitive[17]!, '普通巳', cssImportRefresh,
    '普通酉', restored[0]!, '普通戌', restored[1]!, '普通亥', restored[2]!,
  ]
  const executed: string[] = []
  const cases: Array<[string, () => Promise<void>]> = names.map((name) => [name, async () => { executed.push(name) }])
  const modeReset = vi.fn()
  const modeRead = vi.fn()
  const overrides = vi.fn()
  const cleanupReads = vi.fn()
  const cleanupWrites = vi.fn()
  const store: Record<string, unknown> = {}
  const pdfWrite = vi.fn()
  const reset = { write: true, staleReads: 0, finishing: false }
  return { cssImportRefresh, sensitive, restored, names, cases, executed, modeReset, modeRead, overrides, cleanupReads, cleanupWrites, store, reset, pdfWrite }
})

vi.mock('../integration/suite/cases', () => ({ cases: fixture.cases }))
vi.mock('vscode', () => ({
  extensions: { getExtension: () => ({ isActive: true }) },
  commands: {
    // #365 T16：suite 入口以 getCommands 探测 _test 钩子在场（发行态会话
    // 跳过测试前置重置）——mock 与开发会话同判（钩子在场）
    getCommands: async () => ['onegayi.vsidian._test.resetLastMode', 'onegayi.vsidian._test.setRetentionBudgetOverride'],
    executeCommand: async (command: string, arg?: Record<string, unknown>) => {
      if (command.endsWith('.resetLastMode')) return fixture.modeReset(arg)
      if (command.endsWith('.getLastMode')) return fixture.modeRead()
      if (command.endsWith('.setRetentionBudgetOverride')) return fixture.overrides(arg)
      if (command.endsWith('.retentionBudgetStats')) return {
        config: { enabled: true, ttlMs: 1_800_000, maxRetainedPanels: 8, maxRetainedBytes: 96 * 1024 * 1024 },
      }
      if (command.endsWith('.setSettings')) {
        if (arg?.['pdfExport.browserPath']) {
          const outcome = fixture.pdfWrite(arg['pdfExport.browserPath'])
          if (outcome === 'rejected') return { ok: false, reason: 'storage' }
          if (outcome === 'lost') {
            Object.assign(fixture.store, arg, { 'pdfExport.browserPath': '' })
            return { ok: true }
          }
        }
        if (fixture.reset.finishing) fixture.cleanupWrites(arg)
        if (fixture.reset.finishing && !fixture.reset.write) return { ok: false }
        Object.assign(fixture.store, arg)
        return { ok: true }
      }
      if (command.endsWith('.getSettings')) {
        if (fixture.reset.finishing) fixture.cleanupReads()
        if (fixture.reset.finishing && fixture.cleanupWrites.mock.calls.length > 0 && fixture.reset.staleReads-- > 0) {
          return { ...fixture.store, 'experimental.tabRetention.maxPanels': 9 }
        }
        return { ...fixture.store }
      }
      if (command.endsWith('.getSnippetState')) return { directory: null, entries: [] }
      // #322 守护面重置（suite/index.ts 每用例前读回校验）：mock 已清空态
      if (command.endsWith('.getEditorGuardState')) return { versionLock: null, rejections: [] }
      return undefined
    },
  },
  window: { tabGroups: { all: [], close: async () => {} } },
  TabInputCustom: class {},
}))

import { run } from '../integration/suite/index'
import { selectIntegrationCases, SENSITIVE_CASES } from '../integration/suite/caseSelection'
import { CLIPBOARD_CASE_NAMES } from '../integration/suite/clipboardLock'

beforeEach(() => {
  fixture.executed.length = 0
  fixture.modeReset.mockReset().mockReturnValue(true)
  fixture.modeRead.mockReset().mockReturnValue('live')
  fixture.overrides.mockClear()
  fixture.cleanupReads.mockClear()
  fixture.cleanupWrites.mockClear()
  fixture.pdfWrite.mockReset()
  vi.stubEnv('VSIDIAN_TEST_PDF_BROWSER', undefined)
  Object.assign(fixture.reset, { write: true, staleReads: 0, finishing: false })
  vi.useFakeTimers()
  vi.stubEnv('VSIDIAN_TEST_GROUP', '')
  vi.stubEnv('VSIDIAN_TEST_CASES', '')
  vi.stubEnv('VSIDIAN_TEST_SHARD', '')
  vi.spyOn(console, 'log').mockImplementation(() => {})
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

async function runSuite(): Promise<void> {
  // 立即挂拒绝处理器，配置校验失败时不产生暂时的 unhandled rejection。
  const running = run().then(() => undefined, (error: unknown) => error)
  await vi.runAllTimersAsync()
  const error = await running
  if (error) throw error
}

it('分片前留存未筛选的 core 名单，既不抄本片结果也不包含敏感项', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'core-plan-'))
  try {
    const file = join(dir, 'integration-core-plan.json')
    vi.stubEnv('VSIDIAN_TEST_CORE_PLAN', file)
    vi.stubEnv('VSIDIAN_TEST_GROUP', 'core')
    vi.stubEnv('VSIDIAN_TEST_SHARD', '1/12')
    vi.stubEnv('VSIDIAN_TEST_SHARD_STRATEGY', 'duration')
    await runSuite()
    const names = fixture.names.filter(name => !fixture.sensitive.includes(name))
    expect(fixture.executed.length).toBeLessThan(names.length)
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ total: fixture.names.length, names })
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

it('模式记忆仅复用已双读稳定的同一写入代次；新写入须重新验证 250ms', async () => {
  vi.stubEnv('VSIDIAN_TEST_CASES', '普通甲,普通乙,普通丙')
  fixture.modeReset.mockReturnValueOnce(5).mockReturnValueOnce(5).mockReturnValueOnce(8)
  const start = Date.now()
  await runSuite()
  expect(fixture.modeReset.mock.calls).toEqual([[{ confirmed: -1 }], [{ confirmed: 5 }], [{ confirmed: 5 }]])
  expect(fixture.modeRead).toHaveBeenCalledTimes(6)
  expect(Date.now() - start).toBe(500)
})

it('旧宿主布尔回执不能冒充写入代次，读回翻转后强制重置并复验', async () => {
  vi.stubEnv('VSIDIAN_TEST_CASES', '普通甲,普通乙')
  fixture.modeRead.mockReturnValueOnce('live').mockReturnValueOnce('reading')
  const start = Date.now()
  await runSuite()
  expect(fixture.modeReset.mock.calls).toEqual(Array(3).fill([{ confirmed: -1 }]))
  expect(fixture.modeRead).toHaveBeenCalledTimes(6)
  expect(Date.now() - start).toBe(800)
})

it('只还原宿主传输丢失的空 Git 配置，不覆盖已有值或无关变量', async () => {
  vi.stubEnv('VSIDIAN_TEST_EMPTY_GIT_VALUES', 'GIT_CONFIG_VALUE_50,GIT_CONFIG_VALUE_51,OTHER_TEST_VALUE')
  vi.stubEnv('GIT_CONFIG_VALUE_50', undefined)
  vi.stubEnv('GIT_CONFIG_VALUE_51', 'kept')
  vi.stubEnv('OTHER_TEST_VALUE', undefined)
  vi.stubEnv('VSIDIAN_TEST_CASES', '普通甲')
  await runSuite()
  expect(process.env.GIT_CONFIG_VALUE_50).toBe('')
  expect(process.env.GIT_CONFIG_VALUE_51).toBe('kept')
  expect(process.env.OTHER_TEST_VALUE).toBeUndefined()
})

it('真实套件入口的 core 组排除敏感用例，普通用例仍执行', async () => {
  vi.stubEnv('VSIDIAN_TEST_GROUP', 'core')
  await runSuite()
  expect(fixture.executed).toEqual([
    '普通甲', '普通乙', '普通丙', '普通丁', '普通戊', '普通己', '普通庚', '普通辛', '普通壬', '普通癸', '普通子',
    '普通丑', '普通午', '普通未', '普通申', '普通寅', '普通卯', '普通辰', '普通巳', fixture.cssImportRefresh,
    '普通酉', fixture.restored[0], '普通戌', fixture.restored[1], '普通亥', fixture.restored[2],
  ])
})

it('第五组只执行敏感名单中的用例，默认运行仍覆盖全部用例', async () => {
  vi.stubEnv('VSIDIAN_TEST_GROUP', 'sensitive')
  await runSuite()
  expect(fixture.executed).toEqual(fixture.sensitive)
  fixture.executed.length = 0
  vi.stubEnv('VSIDIAN_TEST_GROUP', '')
  await runSuite()
  expect(fixture.executed).toEqual(fixture.names)
})

it('分组不压缩切片位置，回流用例在原分片执行', async () => {
  vi.stubEnv('VSIDIAN_TEST_GROUP', 'core')
  vi.stubEnv('VSIDIAN_TEST_SHARD', '1/4')
  await runSuite()
  // 1/4 仍取全量索引 0、4、…、40；CSS 和 T07 在索引 37、41，由 2/4 执行。
  expect(fixture.executed).toEqual(['普通甲', '普通丙', '普通戊', '普通庚', '普通壬', '普通子', '普通午', '普通申', '普通卯', '普通巳', '普通戌'])
  fixture.executed.length = 0
  vi.stubEnv('VSIDIAN_TEST_SHARD', '2/4')
  await runSuite()
  expect(fixture.executed).toEqual([fixture.cssImportRefresh, fixture.restored[1]])
})

it('明确指定的用例不属于当前组时拒绝空通过', async () => {
  vi.stubEnv('VSIDIAN_TEST_GROUP', 'core')
  vi.stubEnv('VSIDIAN_TEST_CASES', fixture.sensitive[0])
  await expect(runSuite()).rejects.toThrow(/未命中.*core/)
  expect(fixture.executed).toEqual([])
})

it('定向筛选保留多子串语义，默认模式先筛选再切片', async () => {
  vi.stubEnv('VSIDIAN_TEST_CASES', '普通甲, 普通乙, #244')
  vi.stubEnv('VSIDIAN_TEST_SHARD', '2/2')
  await runSuite()
  expect(fixture.executed).toEqual(['普通乙'])
})

it('未知组、错误分片和未命中的定向筛选都拒绝执行', () => {
  expect(() => selectIntegrationCases(fixture.cases, { group: 'cor' })).toThrow(/VSIDIAN_TEST_GROUP/)
  for (const shard of ['bad', '0/4', '5/4', '1/0']) {
    expect(() => selectIntegrationCases(fixture.cases, { shard })).toThrow(/VSIDIAN_TEST_SHARD/)
  }
  expect(() => selectIntegrationCases(fixture.cases, { filter: '无此用例' })).toThrow(/未命中/)
  expect(() => selectIntegrationCases(fixture.cases, { filter: ', , ' })).toThrow(/未命中/)
})

it('敏感名单成员改名、消失或重复时立即失败，不静默缩减第五组', () => {
  const absent = fixture.cases.filter(([name]) => name !== fixture.sensitive[0])
  expect(() => selectIntegrationCases(absent)).toThrow(/须存在且唯一/)
  const duplicate = [...fixture.cases, fixture.cases[1]!]
  expect(() => selectIntegrationCases(duplicate)).toThrow(/须存在且唯一/)
  expect(SENSITIVE_CASES.map((entry) => entry.name)).toEqual(fixture.sensitive)
  for (const entry of SENSITIVE_CASES) {
    expect(entry.issue).not.toBe('')
    expect(entry.reason).not.toBe('')
    expect(entry.evidence).toMatch(/^(https:\/\/github\.com\/ONEGAYI\/vsidian\/|docs\/specs\/)/)
  }
})

it('第五组用例失败仍记录 FAIL、继续收集其余结果并返回失败', async () => {
  vi.stubEnv('VSIDIAN_TEST_GROUP', 'sensitive')
  const body = fixture.cases[1]![1]
  fixture.cases[1]![1] = async () => { throw new Error('模拟敏感用例失败') }
  const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    await expect(runSuite()).rejects.toThrow(/集成测试失败 1 项/)
    expect(fixture.executed).toEqual(fixture.sensitive.slice(1))
    expect(errorLog).toHaveBeenCalledWith(`[集成测试][FAIL] ${fixture.sensitive[0]}`, expect.any(Error))
  } finally {
    fixture.cases[1]![1] = body
  }
})

it('R4-5：保活设置未变时清掉预算 override、照常校验，但不写设置', async () => {
  vi.stubEnv('VSIDIAN_TEST_CASES', '普通甲')
  const original = fixture.cases[0]![1]
  fixture.cases[0]![1] = async () => {
    fixture.reset.finishing = true
    fixture.overrides.mockClear()
  }
  try {
    await runSuite()
    expect(fixture.overrides.mock.calls).toEqual([[null]])
    expect(fixture.cleanupReads).toHaveBeenCalledOnce()
    expect(fixture.cleanupWrites).not.toHaveBeenCalled()
    expect(console.log).toHaveBeenCalledWith('[集成测试][PASS] 普通甲')
  } finally { fixture.cases[0]![1] = original }
})

it.each([false, true])('定向只跑一例时最后也复位保活、校验并重试（正文失败=%s）', async (failBody) => {
  vi.stubEnv('VSIDIAN_TEST_CASES', '普通甲')
  const original = fixture.cases[0]![1]
  fixture.cases[0]![1] = async () => {
    fixture.reset.finishing = true
    fixture.reset.staleReads = 1
    fixture.overrides.mockClear()
    Object.assign(fixture.store, {
      'experimental.tabRetention.enabled': true, 'experimental.tabRetention.ttlMinutes': 10,
      'experimental.tabRetention.maxPanels': 9, 'experimental.tabRetention.maxMemoryMB': 88,
    })
    if (failBody) throw new Error('正文失败')
  }
  vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    if (failBody) await expect(runSuite()).rejects.toThrow(/集成测试失败 1 项.*普通甲/)
    else await runSuite()
    expect(fixture.overrides.mock.calls).toEqual([[null], [null]])
    expect(fixture.cleanupWrites).toHaveBeenCalledOnce()
    expect(fixture.store).toMatchObject({
      'experimental.tabRetention.enabled': true, 'experimental.tabRetention.ttlMinutes': 30,
      'experimental.tabRetention.maxPanels': 8, 'experimental.tabRetention.maxMemoryMB': 96,
    })
  } finally { fixture.cases[0]![1] = original }
})

it('保活复位不能持久化或读回时，这一例不记 PASS', async () => {
  vi.stubEnv('VSIDIAN_TEST_CASES', '普通甲')
  const original = fixture.cases[0]![1]
  fixture.cases[0]![1] = async () => {
    fixture.reset.finishing = true
    fixture.reset.write = false
    fixture.store['experimental.tabRetention.maxPanels'] = 9
  }
  const errorLog = vi.spyOn(console, 'error').mockImplementation(() => {})
  try {
    await expect(runSuite()).rejects.toThrow(/集成测试失败 1 项.*普通甲/)
    expect(errorLog).toHaveBeenCalledWith('[集成测试][FAIL] 普通甲', expect.any(Error))
    expect(console.log).not.toHaveBeenCalledWith('[集成测试][PASS] 普通甲')
  } finally { fixture.cases[0]![1] = original }
})

/** 只读真实 cases 声明的名称；不加载 vscode，也不执行任何用例正文。 */
function parseCaseArray(fileName: string, varName: string): Array<[string, null]> {
  const source = ts.createSourceFile(fileName,
    readFileSync(`test/integration/suite/${fileName}`, 'utf8'),
    ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  const names: Array<[string, null]> = []
  for (const statement of source.statements) {
    if (!ts.isVariableStatement(statement)) continue
    for (const declaration of statement.declarationList.declarations) {
      if (!ts.isIdentifier(declaration.name) || declaration.name.text !== varName) continue
      const array = declaration.initializer
      if (!array || !ts.isArrayLiteralExpression(array)) throw new Error(`${varName} 须为明确的用例数组`)
      for (const entry of array.elements) {
        if (!ts.isArrayLiteralExpression(entry) || !ts.isStringLiteral(entry.elements[0]!)) {
          throw new Error('用例须登记唯一的字面量名称')
        }
        names.push([entry.elements[0].text, null])
      }
    }
  }
  if (!names.length) throw new Error(`未读取到 ${fileName} 的 ${varName} 清单`)
  return names
}

function productionCases(): Array<[string, null]> {
  // 探针清单独立成文件，经 cases.ts 数组内展开合入——解析器允许**登记过**
  // 的探针展开（#278 probe278、#375 probe375）并按运行时顺序内联其字面量
  // 名；其余展开形态仍立即失败
  const probeSpreads = new Map<string, Array<[string, null]>>([
    ['probe278Cases', parseCaseArray('probe278.ts', 'probe278Cases')],
    ['probe375Cases', parseCaseArray('probe375.ts', 'probe375Cases')],
    ['wikilinkBlockCases', parseCaseArray('wikilinkBlock.ts', 'wikilinkBlockCases')],
    ['wikilinkEmbedCases', parseCaseArray('wikilinkEmbed.ts', 'wikilinkEmbedCases')],
    ['pdfExportT01Cases', parseCaseArray('pdfExportT01Cases.ts', 'pdfExportT01Cases')],
    ['pdfExportT02Cases', parseCaseArray('pdfExportT02Cases.ts', 'pdfExportT02Cases')],
    ['pdfExportT03Cases', parseCaseArray('pdfExportT03Cases.ts', 'pdfExportT03Cases')],
    ['pdfExportT04Cases', parseCaseArray('pdfExportT04Cases.ts', 'pdfExportT04Cases')],
    ['pdfExportT05Cases', parseCaseArray('pdfExportT05Cases.ts', 'pdfExportT05Cases')],
    ['pdfExportT06Cases', parseCaseArray('pdfExportT06Cases.ts', 'pdfExportT06Cases')],
    ['pdfExportT07Cases', parseCaseArray('pdfExportT07Cases.ts', 'pdfExportT07Cases')],
    ['addonHistoryCases', parseCaseArray('addonHistoryCases.ts', 'addonHistoryCases')],
    ['addonT02Cases', parseCaseArray('addonT02Cases.ts', 'addonT02Cases')],
    ['addonT04Cases', parseCaseArray('addonT04Cases.ts', 'addonT04Cases')],
    ['addonT05Cases', parseCaseArray('addonT05Cases.ts', 'addonT05Cases')],
    ['addonStorageCases', parseCaseArray('addonStorageCases.ts', 'addonStorageCases')],
    ['addonT06Cases', parseCaseArray('addonT06Cases.ts', 'addonT06Cases')],
    ['addonDocNavCases', parseCaseArray('addonDocNavCases.ts', 'addonDocNavCases')],
    ['addonT07Cases', parseCaseArray('addonT07Cases.ts', 'addonT07Cases')],
    ['addonT08Cases', parseCaseArray('addonT08Cases.ts', 'addonT08Cases')],
    ['addonBehaviorStateCases', parseCaseArray('addonBehaviorStateCases.ts', 'addonBehaviorStateCases')],
    ['addonT09Cases', parseCaseArray('addonT09Cases.ts', 'addonT09Cases')],
    ['addonThemeCases', parseCaseArray('addonThemeCases.ts', 'addonThemeCases')],
    ['addonT10Cases', parseCaseArray('addonT10Cases.ts', 'addonT10Cases')],
    ['addonT11Cases', parseCaseArray('addonT11Cases.ts', 'addonT11Cases')],
    ['addonRefViewsCases', parseCaseArray('addonRefViewsCases.ts', 'addonRefViewsCases')],
    ['addonT12Cases', parseCaseArray('addonT12Cases.ts', 'addonT12Cases')],
    ['addonT15InputCases', parseCaseArray('addonT15Cases.ts', 'addonT15InputCases')],
    ['addonT15RendererCases', parseCaseArray('addonT15Cases.ts', 'addonT15RendererCases')],
    ['addonT15UiCases', parseCaseArray('addonT15Cases.ts', 'addonT15UiCases')],
    ['addonT16InstalledCases', parseCaseArray('addonT16InstalledCases.ts', 'addonT16InstalledCases')],
    ['addonT17RemoteSshCases', parseCaseArray('addonT17RemoteSshCases.ts', 'addonT17RemoteSshCases')],
    ['tabRetentionCases', parseCaseArray('tabRetentionCases.ts', 'tabRetentionCases')],
  ])
  const source = ts.createSourceFile('cases.ts', readFileSync('test/integration/suite/cases.ts', 'utf8'),
    ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  const names: Array<[string, null]> = []
  for (const statement of source.statements) {
    if (!ts.isVariableStatement(statement)) continue
    for (const declaration of statement.declarationList.declarations) {
      if (!ts.isIdentifier(declaration.name) || declaration.name.text !== 'cases') continue
      const array = declaration.initializer
      if (!array || !ts.isArrayLiteralExpression(array)) throw new Error('cases 须为明确的用例数组')
      for (const entry of array.elements) {
        if (ts.isSpreadElement(entry)) {
          const inlined = ts.isIdentifier(entry.expression) ? probeSpreads.get(entry.expression.text) : undefined
          if (inlined) {
            names.push(...inlined)
            continue
          }
          throw new Error('用例数组不支持未知展开')
        }
        if (!ts.isArrayLiteralExpression(entry) || !ts.isStringLiteral(entry.elements[0]!)) {
          throw new Error('用例须登记唯一的字面量名称')
        }
        names.push([entry.elements[0].text, null])
      }
    }
  }
  if (!names.length) throw new Error('未读取到生产用例清单')
  return names
}

it('保活用例只追加到总表末尾，不移动存量四分片索引', () => {
  const retention = parseCaseArray('tabRetentionCases.ts', 'tabRetentionCases')
  expect(productionCases().slice(-retention.length)).toEqual(retention)
})

it('Git 装订线真实仓库用例进入 core（#782）', () => {
  const cases = productionCases()
  const name = 'Git 装订线（#782 T03）：真实暂存、未保存编辑与设置持久化'
  expect(cases.filter(([title]) => title === name)).toHaveLength(1)
  expect(selectIntegrationCases(cases, { group: 'core' }).selected.map(([title]) => title)).toContain(name)
})

it('剪贴板互斥清单登记真实用例且全部保持 core 归属', () => {
  const cases = productionCases()
  const core = selectIntegrationCases(cases, { group: 'core' }).selected.map(([name]) => name)
  for (const name of CLIPBOARD_CASE_NAMES) {
    expect(cases.filter(([caseName]) => caseName === name)).toHaveLength(1)
    expect(core).toContain(name)
  }
})

it('直接调用宿主剪贴板的集成用例全部进入互斥清单', () => {
  const source = ts.createSourceFile('cases.ts', readFileSync('test/integration/suite/cases.ts', 'utf8'),
    ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  const declaration = source.statements.filter(ts.isVariableStatement)
    .flatMap((statement) => [...statement.declarationList.declarations])
    .find((entry) => ts.isIdentifier(entry.name) && entry.name.text === 'cases')!
  const array = declaration.initializer as ts.ArrayLiteralExpression
  const missing: string[] = []
  for (const entry of array.elements) {
    if (!ts.isArrayLiteralExpression(entry)) continue
    let usesClipboard = false
    const visit = (node: ts.Node): void => {
      if (ts.isCallExpression(node) && /^vscode\.env\.clipboard\.(readText|writeText)$/.test(node.expression.getText(source))) {
        usesClipboard = true
      }
      ts.forEachChild(node, visit)
    }
    visit(entry.elements[1]!)
    const name = (entry.elements[0] as ts.StringLiteral).text
    if (usesClipboard && !CLIPBOARD_CASE_NAMES.has(name)) missing.push(name)
  }
  expect(missing).toEqual([])
})

it('四个 core 分片与第五组无交集、无漏项，其他同领域用例仍保留强制检查', () => {
  const all = productionCases()
  const core = [1, 2, 3, 4].flatMap((shard) =>
    selectIntegrationCases(all, { group: 'core', shard: `${shard}/4` }).selected.map(([name]) => name))
  const sensitive = selectIntegrationCases(all, { group: 'sensitive' }).selected.map(([name]) => name)
  const names = all.map(([name]) => name)
  expect(sensitive).toEqual(fixture.sensitive)
  expect(new Set([...core, ...sensitive]).size).toBe(all.length)
  expect([...core, ...sensitive].sort()).toEqual([...names].sort())
  expect(core.filter((name) => sensitive.includes(name))).toEqual([])
  expect(selectIntegrationCases(all).selected).toEqual(all)
  expect(core).toContain('CSS 片段：@import 子目录依赖生效与共享依赖隔离（#129）')
  expect(core).toContain(fixture.cssImportRefresh)
  for (const name of fixture.restored) {
    expect(core.filter(entry => entry === name)).toHaveLength(1)
  }
  expect(core).toContain('嵌入：限高设置持久化、回显与卡片热更（#222）')
  expect(core).toContain('Live 视口源锚点：Mermaid 围栏附近切标签页后中心行与光标保持')
  expect(core).toContain('搜索定位恢复（#318）：显式命令矩阵——首次/重复/多匹配/CRLF/剪贴板恢复')
  expect(core).toContain('搜索定位打开提示（#318）：首次激活提示/会话去重/设置门控')
  // 2026-10-08 调组：#223/#244 采样修复落地 + sensitive 25 次 CI 全过，移回 core
  expect(core).toContain('嵌入：Live 挂载与源码显隐——IME 编辑撤销闭环与双零 dirty（#223）')
  expect(core).toContain('递归：真宿主直接来源、三层、设置热更与未保存刷新（#244）')
  for (let shard = 1; shard <= 4; shard++) {
    const legacy = selectIntegrationCases(all, { shard: `${shard}/4` }).selected.map(([name]) => name)
    const actual = selectIntegrationCases(all, { group: 'core', shard: `${shard}/4` }).selected.map(([name]) => name)
    expect(actual).toEqual(legacy.filter((name) => !sensitive.includes(name)))
  }
})

it('本地独占输入耗时与真实 CDN 下载，其他用例不换片、不重复、不缺项', () => {
  const all = productionCases()
  const isolated = selectIntegrationCases(all, { fullPhase: 'isolated' }).selected
  expect(isolated.map(([name]) => name.split('：')[0]).sort()).toEqual(['滚动回收与输入路径', 'jieba 端到端'].sort())
  const rest = Array.from({ length: 6 }, (_, i) => {
    const shard = { shard: (i + 1) + '/6', shardStrategy: 'duration' }
    const normal = selectIntegrationCases(all, shard).selected
    const parallel = selectIntegrationCases(all, { ...shard, fullPhase: 'parallel' }).selected
    expect(parallel).toEqual(normal.filter(entry => !isolated.includes(entry)))
    return parallel
  }).flat()
  expect([...isolated, ...rest].map(([n]) => n).sort()).toEqual(all.map(([n]) => n).sort())
  expect(() => selectIntegrationCases(all, { fullPhase: 'wrong' })).toThrow(/FULL_PHASE/)
})

it.each([4, 6, 7, 8, 12])('按耗时分 %i 片恰好覆盖 core，片内仍按登记顺序执行', (total) => {
  const all = productionCases()
  const core = selectIntegrationCases(all, { group: 'core' }).selected
  const slices = Array.from({ length: total }, (_, index) =>
    selectIntegrationCases(all, { group: 'core', shard: `${index + 1}/${total}`, shardStrategy: 'duration' }))
  expect(slices.flatMap(({ selected }) => selected.map(([name]) => name)).sort())
    .toEqual(core.map(([name]) => name).sort())
  for (const slice of slices) {
    const members = new Set(slice.selected.map(([name]) => name))
    expect(slice.selected).toEqual(core.filter(([name]) => members.has(name)))
    expect(slice.shardLabel).toContain('按耗时')
  }
  expect(slices[0]!.selected).not.toEqual(selectIntegrationCases(all, { group: 'core', shard: `1/${total}` }).selected)
  expect(() => selectIntegrationCases(all, { shardStrategy: 'typo' })).toThrow(/VSIDIAN_TEST_SHARD_STRATEGY/)
})

it.runIf(process.platform === 'linux')('真宿主 CI 刷新和安装都只读 Ubuntu 源，不依赖 runner 的第三方源', () => {
  const { jobs } = parse(readFileSync('.github/workflows/ci.yml', 'utf8'))
  const source = '/etc/apt/sources.list.d/ubuntu.sources'
  for (const job of [jobs.integration_shard, jobs['integration-sensitive'], jobs['text-appearance']]) {
    expect(job['runs-on']).toBe('ubuntu-24.04')
    const step = job.steps.find((s: { run?: string }) => s.run?.includes('apt-get'))
    // 在 Bash 中展开真实命令；用现有文件代替 runner 的源清单，只记录 sudo 参数。
    const simulate = (probe: string) => execFileSync('bash', ['-ec', `
      sudo() { echo "$@"; }
      xvfb-run() { :; }
      xauth() { :; }
      dpkg-query() { shift 2; ${probe}; }
      ${step.run.replaceAll(source, 'package.json')}
    `], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim()
    const present = 'for lib in "$@"; do echo "install ok installed"; done'
    expect(simulate(present)).toBe('')
    const commands = simulate('return 1').split('\n')
    expect(simulate('echo "deinstall ok config-files"')).toBe(commands.join('\n'))
    expect(commands).toHaveLength(2)
    expect(commands[0]).toMatch(/\bupdate\b/)
    expect(commands[1]).toMatch(/\binstall\b.*\bxvfb\b/)
    const packages = 'xvfb xauth libnss3 libatk-bridge2.0-0t64 libdrm2 libxkbcommon0 libgbm1 libasound2t64 libgtk-3-0t64 libsecret-1-0 libxkbfile1'
    expect(commands[1].endsWith(packages)).toBe(true)
    expect(simulate('test "$*" = "' + packages + '" || return 1; ' + present)).toBe('')
    for (const command of commands) {
      expect(command).toContain('-o Dir::Etc::sourcelist=package.json')
      expect(command).toContain('-o Dir::Etc::sourceparts=-')
    }
  }
})

it('#621 首笔浏览器路径回读丢失时，重新写入并确认后才进入导出', async () => {
  vi.stubEnv('VSIDIAN_TEST_CASES', '#621')
  vi.stubEnv('VSIDIAN_TEST_PDF_BROWSER', '/usr/bin/google-chrome')
  fixture.pdfWrite.mockReturnValueOnce('lost')
  const warnings = vi.spyOn(console, 'warn').mockImplementation(() => {})
  await runSuite()
  expect(fixture.pdfWrite.mock.calls).toEqual([['/usr/bin/google-chrome'], ['/usr/bin/google-chrome']])
  expect(fixture.executed).toEqual([fixture.sensitive[0]])
  expect(warnings.mock.calls).toEqual([
    [`[集成测试][WARN] PDF 浏览器路径回读不一致 attempt=1：${fixture.sensitive[0]}`],
    [`[集成测试][WARN] PDF 浏览器路径 recovered attempt=2：${fixture.sensitive[0]}`],
  ])
})

it.each(['lost', 'rejected'])('#621 路径持续异常（%s）时不得放行或跳过', async outcome => {
  vi.stubEnv('VSIDIAN_TEST_CASES', '#621')
  vi.stubEnv('VSIDIAN_TEST_PDF_BROWSER', '/usr/bin/google-chrome')
  fixture.store['pdfExport.browserPath'] = '/usr/bin/google-chrome'
  fixture.pdfWrite.mockReturnValue(outcome)
  const warnings = vi.spyOn(console, 'warn').mockImplementation(() => {})
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
  await expect(runSuite()).rejects.toThrow(/#621/)
  expect(fixture.executed).toEqual([])
  expect(errors.mock.calls.flat().map(String).join(' ')).toContain('PDF 浏览器路径')
  expect(warnings).toHaveBeenCalledTimes(outcome === 'lost' ? 1 : 0)
  expect(warnings.mock.calls.flat().join(' ')).not.toContain('recovered')
})

it.runIf(process.platform === 'linux')('中文字体缓存必须校验，冷启动换源，下载或安装失败不能放行', () => {
  const { steps } = parse(readFileSync('.github/workflows/ci.yml', 'utf8')).jobs['integration-sensitive']
  const install = steps.find((s: { id?: string }) => s.id === 'cjk-install')
  const dir = mkdtempSync(join(tmpdir(), 'cjk-'))
  // 使用内容为 abc 的测试包和已知摘要，执行工作流原文；只模拟网络与特权安装。
  const simulate = (cache: string, first = 0, second = 0, installStatus = 0) => execFileSync('bash', ['-ec', `
    printf '%s' "$CACHE" > "$RUNNER_TEMP/fonts-noto-cjk.deb"
    curl() {
      local url="\${!#}"
      echo "$url"
      if [[ "$url" == https://archive.ubuntu.com/* ]]; then
        (( FIRST == 0 )) || return "$FIRST"
      else
        (( SECOND == 0 )) || return "$SECOND"
      fi
      printf abc > "$RUNNER_TEMP/fonts-noto-cjk.deb.part"
    }
    sudo() { echo install; return "$INSTALL_STATUS"; }
    ${install.run}
  `], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: {
    ...process.env, RUNNER_TEMP: dir, CACHE: cache, FIRST: String(first), SECOND: String(second),
    INSTALL_STATUS: String(installStatus), CJK_FILE: 'pool/test.deb',
    CJK_SHA256: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
  } }).trim()
  try {
    const primary = 'https://archive.ubuntu.com/ubuntu/pool/test.deb'
    const alternate = 'https://security.ubuntu.com/ubuntu/pool/test.deb'
    expect(simulate('abc')).toBe('install')
    expect(simulate('corrupt')).toBe(primary + '\ninstall')
    expect(simulate('', 28)).toBe([primary, alternate, 'install'].join('\n'))
    expect(() => simulate('', 28, 28)).toThrow()
    expect(() => simulate('abc', 0, 0, 1)).toThrow()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

it('CI 必须在敏感组真实执行 PDF 导出，显式浏览器路径同时交给预检和产品', () => {
  const jobs = parse(readFileSync('.github/workflows/ci.yml', 'utf8')).jobs
  const steps = jobs['integration-sensitive'].steps
  const step = steps.find((s: { env?: Record<string, string> }) =>
    s.env?.VSIDIAN_TEST_GROUP === 'sensitive')
  const meta = steps.find((s: { id?: string }) => s.id === 'cjk')
  const restore = steps.find((s: { id?: string }) => s.id === 'cjk-cache')
  const install = steps.find((s: { id?: string }) => s.id === 'cjk-install')
  const save = steps.find((s: { uses?: string }) => s.uses === 'actions/cache/save@v4')
  expect(meta?.run).toContain('Dir::Etc::sourceparts=-')
  expect(meta.run).toContain('fonts-noto-cjk')
  expect(restore.uses).toBe('actions/cache/restore@v4')
  expect(restore.with).toEqual({ path: '${{ runner.temp }}/fonts-noto-cjk.deb',
    key: 'ubuntu-24.04-fonts-noto-cjk-${{ steps.cjk.outputs.version }}-${{ steps.cjk.outputs.sha256 }}' })
  expect(save.with).toEqual(restore.with)
  expect(save.if).toContain("steps.cjk-cache.outputs.cache-hit != 'true'")
  const order = [meta, restore, install, save, step].map(s => steps.indexOf(s))
  expect(order).toEqual([...order].sort((a, b) => a - b))
  expect(install['continue-on-error']).toBeUndefined()
  expect(install.run).toContain('sha256sum')
  expect(install.run).toContain('--max-time 120')
  expect(step['timeout-minutes']).toBe(10)
  expect(step.run).toContain('fc-list :lang=zh')
  expect(step.run).toContain('command -v google-chrome')
  expect(step.run).toContain('export VSIDIAN_TEST_PDF_BROWSER')
  const suite = (name: string) => readFileSync('test/integration/suite/' + name + '.ts', 'utf8')
  const cases = Array.from({ length: 7 }, (_, i) => suite('pdfExportT0' + (i + 1) + 'Cases')).join('\n')
  expect(cases.match(/resolveExportBrowser\(process\.env\['VSIDIAN_TEST_PDF_BROWSER'\]\)/g)).toHaveLength(18)
  expect(suite('index')).toContain("'pdfExport.browserPath': pdfBrowser")
  expect(readFileSync('test/integration/runTest.mjs', 'utf8')).toContain("group === 'sensitive' && process.env.CI")
})

it('CI 分开运行六组双宿主强制分片和敏感组，敏感失败不被汇总或吞掉，双方留报告', () => {
  const workflow = parse(readFileSync('.github/workflows/ci.yml', 'utf8'))
  const jobs = workflow.jobs
  expect(jobs.integration_shard.strategy.matrix.shard).toEqual([1, 2, 3, 4, 5, 6])
  const coreRun = jobs.integration_shard.steps.find((step: { run?: string }) => step.run === 'npm run test:integration')
  expect(coreRun.env.VSIDIAN_ITEST_BATCH).toBe('${{ matrix.shard }}/6')
  expect(coreRun.env.VSIDIAN_ITEST_SHARDS).toBe('2')
  expect(coreRun.env.VSIDIAN_TEST_SHARD).toBeUndefined()
  const report = jobs.integration_shard.steps.find((s: { uses?: string }) => s.uses === 'actions/upload-artifact@v4')
  expect(report.with.path.trim().split('\n')).toEqual([
    '.vscode-test/integration-dev-s1.log', '.vscode-test/integration-dev-s2.log',
    '.vscode-test/integration-core-plan.json',
  ])
  expect(report.with['include-hidden-files']).toBe(true)
  expect(report.with['if-no-files-found']).toBe('error')
  expect(coreRun.env.VSIDIAN_TEST_GROUP).toBe('core')
  expect(coreRun.env.VSIDIAN_TEST_SHARD_STRATEGY).toBe('duration')
  // 步骤还包括构建与宿主下载：既不能抢在宿主 15 分钟预算之前，也不能耗尽作业的上传窗口。
  expect(coreRun['timeout-minutes']).toBeGreaterThan(15)
  expect(coreRun['timeout-minutes']).toBeLessThan(jobs.integration_shard['timeout-minutes'])
  expect(coreRun['continue-on-error']).toBeUndefined()
  expect(jobs.integration.needs).toEqual(['changes', 'integration_shard'])
  expect(jobs.integration.name).toBe('integration')
  expect(jobs.integration.steps[0].env.SHARD_RESULT).toBe('${{ needs.integration_shard.result }}')
  expect(jobs.integration.steps[0].run).toBe('test "$SHARD_RESULT" = success')
  const [, checkout, download, verify] = jobs.integration.steps
  expect(checkout.uses).toBe('actions/checkout@v5')
  expect(download.uses).toBe('actions/download-artifact@v5')
  expect(download.with.pattern).toBe('integration-core-s*-a*')
  expect(download.with['merge-multiple']).toBe(false)
  expect(download.with.path).toBe('${{ runner.temp }}/integration-core')
  expect(verify.run).toBe('node test/integration/verifyCoreReports.mjs "$RUNNER_TEMP/integration-core"')
  expect(verify['continue-on-error']).toBeUndefined()
  const missing = Object.keys(jobs.changes.outputs).map(key => "needs.changes.outputs." + key + " == ''").join(' || ')
  expect(jobs.integration.if).toBe("${{ !cancelled() && (needs.changes.result != 'success' || "
    + missing + " || needs.changes.outputs.run-integration != 'false') }}")
  const sensitive = jobs['integration-sensitive']
  expect(sensitive).toBeDefined()
  const sensitiveRun = sensitive.steps.find((step: { run?: string }) => step.run?.trim().endsWith('xvfb-run -a npm run test:integration'))
  expect(sensitiveRun.env.VSIDIAN_TEST_GROUP).toBe('sensitive')
  expect(sensitiveRun.env.VSIDIAN_TEST_SHARD).toBeUndefined()
  expect(sensitiveRun.env.VSIDIAN_TEST_SHARD_STRATEGY).toBeUndefined()
  expect(sensitive['continue-on-error']).toBeUndefined()
  expect(sensitiveRun['continue-on-error']).toBeUndefined()
  for (const job of [jobs.integration_shard, sensitive]) {
    expect(job.needs).toBe('changes')
    expect(job.if).toBe(jobs.integration.if)
    const upload = job.steps.find((step: { uses?: string }) => step.uses === 'actions/upload-artifact@v4')
    expect(upload.if).toBe('${{ always() }}')
    expect(upload.with.name).toContain('github.run_attempt')
    expect(upload.with.path).toMatch(/\.vscode-test\/integration-/)
  }
})
