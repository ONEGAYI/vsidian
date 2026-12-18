// 集成测试套件入口：在真实 VSCode 宿主内运行（默认宿主与 engines
// 承诺下界同版，见 test/integration/runTest.mjs 与 testHost 契约测试）。
// 组织方式为极简自研 runner（不引入 mocha 依赖），失败汇总后抛错使
// @vscode/test-electron 以非零码退出。
//
// 与扩展的交互全部走公开入口（vscode.openWith）与扩展注册的 _test 辅助命令
// （onegayi.vsidian._test.*）：webview 真实键盘输入无法在
// @vscode/test-electron 中模拟，"webview -> 宿主"链路经 injectWebviewMessage
// 注入（与真实 webview.onDidReceiveMessage 同一入口），宿主侧行为全部真实。
import * as vscode from 'vscode'
import { writeFileSync } from 'node:fs'
import { retentionBudgetFromSettings, type RetentionBudgetStats } from '../../../src/host/panelRetentionBudget'
import {
  READABLE_LINE_WIDTH_DEFAULT, READABLE_LINE_WIDTH_KEY,
  READING_TABLE_LAYOUT_DEFAULT, READING_TABLE_LAYOUT_KEY,
  READING_TABLE_STICKY_HEADER_DEFAULT, READING_TABLE_STICKY_HEADER_KEY,
  HTML_FADED_SOURCE_DEFAULT, HTML_FADED_SOURCE_KEY,
  TAB_RETENTION_ENABLED_DEFAULT, TAB_RETENTION_ENABLED_KEY,
  TAB_RETENTION_TTL_MINUTES_DEFAULT, TAB_RETENTION_TTL_MINUTES_KEY,
  TAB_RETENTION_MAX_PANELS_DEFAULT, TAB_RETENTION_MAX_PANELS_KEY,
  TAB_RETENTION_MAX_MEMORY_MB_DEFAULT, TAB_RETENTION_MAX_MEMORY_MB_KEY,
} from '../../../src/shared/settings'
import { cases } from './cases'
import { selectIntegrationCases, SENSITIVE_CASES, sshMarkerCaseFilter } from './caseSelection'
import { CLIPBOARD_CASE_NAMES, withClipboardLock } from './clipboardLock'

const RETENTION_DEFAULTS = {
  [TAB_RETENTION_ENABLED_KEY]: TAB_RETENTION_ENABLED_DEFAULT,
  [TAB_RETENTION_TTL_MINUTES_KEY]: TAB_RETENTION_TTL_MINUTES_DEFAULT,
  [TAB_RETENTION_MAX_PANELS_KEY]: TAB_RETENTION_MAX_PANELS_DEFAULT,
  [TAB_RETENTION_MAX_MEMORY_MB_KEY]: TAB_RETENTION_MAX_MEMORY_MB_DEFAULT,
}
const RETENTION_OVERRIDE = 'onegayi.vsidian._test.setRetentionBudgetOverride'

async function resetRetention(hasOverride: boolean): Promise<void> {
  const expected = retentionBudgetFromSettings(RETENTION_DEFAULTS)
  const defaults = Object.entries(RETENTION_DEFAULTS)
  const matchesDefaults = (values: Record<string, unknown> | undefined): boolean =>
    defaults.every(([key, value]) => values?.[key] === value)
  const getSettings = () => vscode.commands.executeCommand<Record<string, unknown>>('onegayi.vsidian._test.getSettings')
  let error: unknown
  for (let attempt = 0; attempt <= 10; attempt++) {
    try {
      let values: Record<string, unknown> | undefined
      let writeOk = true
      try {
        if (hasOverride) await vscode.commands.executeCommand(RETENTION_OVERRIDE, null)
      } finally {
        values = await getSettings()
        if (!matchesDefaults(values)) {
          const result = await vscode.commands.executeCommand<{ ok: boolean }>('onegayi.vsidian._test.setSettings', RETENTION_DEFAULTS)
          writeOk = result?.ok === true
          values = await getSettings()
        }
      }
      const effective = hasOverride
        ? (await vscode.commands.executeCommand<RetentionBudgetStats>('onegayi.vsidian._test.retentionBudgetStats'))?.config
        : expected
      if (writeOk && matchesDefaults(values) &&
        Object.entries(expected).every(([key, value]) => effective?.[key as keyof typeof expected] === value)) return
      const readBack = Object.fromEntries(defaults.map(([key]) => [key, values?.[key]]))
      error = new Error(`保活设置复位未生效：写入成功或无需写入=${writeOk}，设置=${JSON.stringify(readBack)}，预算=${JSON.stringify(effective)}`)
    } catch (failure) {
      error = failure
    }
    if (attempt < 10) await new Promise((resolve) => setTimeout(resolve, 100))
  }
  throw error
}

export async function run(): Promise<void> {
  // 补回启动器确认过的空值，否则宿主内所有 git 命令都会报 missing config value。
  for (const key of (process.env.VSIDIAN_TEST_EMPTY_GIT_VALUES ?? '').split(',')) {
    if (/^GIT_CONFIG_VALUE_\d+$/.test(key)) process.env[key] ??= ''
  }
  const failures: string[] = []
  // #366 T17：本地 env 优先；SSH 远端会话读不到本地 env（远端 ext host
  // 不继承），经工作区标记文件兜底（见 sshMarkerCaseFilter 注释）
  const filter = process.env['VSIDIAN_TEST_CASES'] ?? sshMarkerCaseFilter()
  // 每个 CI 批次的首个宿主独立导出应跑清单，不能从筛选/分片结果反推。
  const planPath = process.env['VSIDIAN_TEST_CORE_PLAN']
  if (planPath) {
    const sensitive = new Set<string>(SENSITIVE_CASES.map(entry => entry.name))
    const names = cases.map(([name]) => name).filter(name => !sensitive.has(name))
    writeFileSync(planPath, JSON.stringify({ total: cases.length, names }), { flag: 'wx' })
  }
  const { selected: sharded, group, shardLabel } = selectIntegrationCases(cases, {
    group: process.env['VSIDIAN_TEST_GROUP'],
    filter,
    shard: process.env['VSIDIAN_TEST_SHARD'],
    shardStrategy: process.env['VSIDIAN_TEST_SHARD_STRATEGY'],
    fullPhase: process.env['VSIDIAN_TEST_FULL_PHASE'],
  })
  // _test 钩子命令随扩展 activate 注册：runner 每用例前要调 resetLastMode，
  // 须先显式激活（首个用例自身的 activate 断言在其后执行）
  const ext = vscode.extensions.getExtension('onegayi.vsidian')
  if (ext && !ext.isActive) {
    await ext.activate()
  }
  // #365 T16：钩子在场景测（发行态会话不设 VSIDIAN_TEST_HOOKS——钩子缺席
  // 本身是用例断言面；依赖缺失阶段主扩展干脆缺席）。探测一次而非逐条
  // try/catch：缺席会话跳过全部 _test.* 前置重置（这些重置只在测试会话
  // 有意义），finally 的 closeAllEditors 是宿主内置命令，不受影响。
  const availableCommands = ext !== undefined ? await vscode.commands.getCommands() : []
  const hooksReady = availableCommands.includes('onegayi.vsidian._test.resetLastMode')
  const hasRetentionOverride = availableCommands.includes(RETENTION_OVERRIDE)
  console.log(`[集成测试] 执行 ${sharded.length}/${cases.length} 项（分组 ${group}）${filter ? `（筛选 ${JSON.stringify(filter)}）` : ''}${shardLabel}${hooksReady ? '' : '（_test 钩子缺席——跳过测试前置重置）'}`)
  // Linux 没有 Windows 注册表探测；测试宿主使用与预检相同的显式产品配置。
  const pdfBrowser = process.env['VSIDIAN_TEST_PDF_BROWSER']
  let confirmed = -1
  let done = 0
  for (const [name, fn] of sharded) {
    const diagnose = SENSITIVE_CASES.some((entry) => entry.name === name)
    // 用例开始即留痕（[START] 与 [PASS]/[FAIL]/[TIME] 成对）：宿主在两项
    // 之间异常退出时（2026-10 批次实测：53/59 项处 ext host 干净退出、
    // 无 FAIL 无汇总），无 START 行即可把截断点定界到「上一项 finally 之后、
    // 本项进入之前」，不再靠数 TIME 行倒推
    console.log(`[集成测试][START] ${name}`)
    const caseStarted = Date.now()
    done++
    let failed = false
    try {
      if (hooksReady) {
        // #38：全局模式记忆（globalState）在同一集成进程内跨用例共享——
        // reading 记忆会让后续用例的新面板被恢复成阅读模式、source 记忆会
        // 把默认/显式打开弹回原生编辑器。每用例前重置为无历史基线。
        // 1.86.2 的 globalStorage 写入存在迟到回翻（前序用例的旧值广播滞后
        // 到达会把刚校验过的新值翻回，resetLastMode 注释记录过同类现象；
        // 实测残留 source 会让下一用例的 openWith 被弹回成原生编辑器、残留
        // reading 会让依赖 live 视图的断言等不到）：读回校验后加稳定窗复查，
        // 两轮都为 live 才放行
        for (let attempt = 0; ; attempt++) {
          const revision = await vscode.commands.executeCommand<unknown>(
            'onegayi.vsidian._test.resetLastMode', { confirmed })
          const unchanged = confirmed >= 0 && revision === confirmed
          confirmed = -1
          const settled = async (): Promise<boolean> => {
            const first = (await vscode.commands.executeCommand(
              'onegayi.vsidian._test.getLastMode')) as string | undefined
            if (first !== 'live') {
              return false
            }
            // 对没有写入且跨用例仍为 live 的同一代次，前例已完成 250ms 稳定窗。
            // 首次、旧宿主布尔回执和任何重写均不能走快捷路径。
            if (!unchanged) await new Promise((r) => setTimeout(r, 250))
            const second = (await vscode.commands.executeCommand(
              'onegayi.vsidian._test.getLastMode')) as string | undefined
            if (second === 'live' && typeof revision === 'number') confirmed = revision
            return second === 'live'
          }
          if (await settled() || attempt >= 10) {
            if (attempt >= 10) {
              // 放弃时不静默：真实回归（某路径反复写回非 live 值）会被吞成
              // 后续用例的莫名失败，留痕把归因窗口缩短到本用例
              const final = (await vscode.commands.executeCommand(
                'onegayi.vsidian._test.getLastMode')) as string | undefined
              console.warn(
                `[集成测试][WARN] 记忆重置 10 次未稳定为 live（最终读值 ${String(final)}），放行用例「${name}」`,
              )
            }
            break
          }
          await new Promise((r) => setTimeout(r, 50))
        }
      }
      if (hooksReady) {
        if (hasRetentionOverride) await vscode.commands.executeCommand(RETENTION_OVERRIDE, null)
        // #38 合并 main 后新增：每用例前重置设置键到默认（lineNumbers 开、
        // fixture 键清理）。设置 globalState 与模式记忆同层，同样存在 1.86.2
        // storage 迟到回翻（见 cases.ts 的 waitSettings 注释）——用例中断会在
        // "行号已关"状态留下残留，跨用例污染后续行号断言，读回校验后放行。
        // #96 起语言偏好并入重置面：显式语言残留会污染后续用例的标题断言
        // （settings.pageTitle 随生效语言）与宿主装配
        let pdfPathMismatch = false
        for (let attempt = 0; ; attempt++) {
          const saved = await vscode.commands.executeCommand<{ ok: boolean; reason?: string }>('onegayi.vsidian._test.setSettings', {
            'editor.lineNumbers': true,
            'general.language': 'auto',
            // #322 默认编辑器守护开关（残留 false 会让后续守护用例的提示
            // 语义被关闭）
            'general.defaultEditorGuard': true,
            // #318 搜索定位打开提示（默认关，2026-10-04 用户裁定——重置面
            // 跟随默认值；提示用例自行显式开启，残留 true 不外溢）
            'editor.searchRevealHint': false,
            // #423 阅读宽松换行（默认关 = 严格软换行；用例自行显式开启，
            // 残留 true 会改变后续阅读渲染用例的段落呈现断言）
            'editor.readingBreaks': false,
            // 表格用例更改的窄行宽、单行布局和表头冻结不能外溢。
            [READABLE_LINE_WIDTH_KEY]: READABLE_LINE_WIDTH_DEFAULT,
            [READING_TABLE_LAYOUT_KEY]: READING_TABLE_LAYOUT_DEFAULT,
            [READING_TABLE_STICKY_HEADER_KEY]: READING_TABLE_STICKY_HEADER_DEFAULT,
            // #743 HTML 源码淡显：淡显用例自行显式开启，残留 true 会让后续
            // Live HTML 用例多出淡显副本
            [HTML_FADED_SOURCE_KEY]: HTML_FADED_SOURCE_DEFAULT,
            ...RETENTION_DEFAULTS,
            ...(pdfBrowser ? { 'pdfExport.browserPath': pdfBrowser } : {}),
            // #161 图片粘贴三键并入重置面：pasteLocation/pasteSubpath 残留会
            // 让后续粘贴用例落盘到错误位置（paste 总开关残留 false 则整链
            // 静默失效）
            'image.paste': true,
            'image.pasteLocation': 'same-dir',
            'image.pasteSubpath': 'assets',
          })
          if (pdfBrowser && !saved?.ok) {
            throw new Error(`PDF 浏览器路径写入失败：${saved?.reason ?? '无成功回执'}`)
          }
          const readBack = (await vscode.commands.executeCommand(
            'onegayi.vsidian._test.getSettings')) as Record<string, unknown>
          // 与其他设置共用有界重置，但路径不一致不能降级为警告或跳过 PDF 验证。
          if (pdfBrowser && readBack['pdfExport.browserPath'] !== pdfBrowser) {
            if (!pdfPathMismatch) {
              pdfPathMismatch = true
              console.warn(`[集成测试][WARN] PDF 浏览器路径回读不一致 attempt=${attempt + 1}：${name}`)
            }
            if (attempt >= 10) throw new Error(`PDF 浏览器路径未生效：${attempt + 1} 次设置后回读仍不一致`)
          } else if ((readBack['editor.lineNumbers'] === true && readBack['general.language'] === 'auto' &&
            readBack[READABLE_LINE_WIDTH_KEY] === READABLE_LINE_WIDTH_DEFAULT &&
            readBack[READING_TABLE_LAYOUT_KEY] === READING_TABLE_LAYOUT_DEFAULT &&
            readBack[READING_TABLE_STICKY_HEADER_KEY] === READING_TABLE_STICKY_HEADER_DEFAULT &&
            readBack[HTML_FADED_SOURCE_KEY] === HTML_FADED_SOURCE_DEFAULT &&
            Object.entries(RETENTION_DEFAULTS).every(([key, value]) => readBack[key] === value) &&
            readBack['image.pasteLocation'] === 'same-dir' && readBack['image.pasteSubpath'] === 'assets') || attempt >= 10) {
            if (pdfPathMismatch) {
              console.warn(`[集成测试][WARN] PDF 浏览器路径 recovered attempt=${attempt + 1}：${name}`)
            }
            if (attempt >= 10) {
              console.warn(
                `[集成测试][WARN] 设置重置未稳定（最终 lineNumbers=${String(readBack['editor.lineNumbers'])} / language=${String(readBack['general.language'])} / readableLineWidth=${String(readBack[READABLE_LINE_WIDTH_KEY])} / readingTableLayout=${String(readBack[READING_TABLE_LAYOUT_KEY])} / readingTableStickyHeader=${String(readBack[READING_TABLE_STICKY_HEADER_KEY])}），放行用例「${name}」`,
              )
            }
            break
          }
          await new Promise((r) => setTimeout(r, 100))
        }
      }
      if (hooksReady) {
        // #128 CSS 片段状态重置（与设置同层的 globalState 迟到回翻风险面）：用例
        // 间残留目录会让后续用例的样式面板装载无关片段、污染 cssProbe 断言
        for (let attempt = 0; ; attempt++) {
          await vscode.commands.executeCommand('onegayi.vsidian._test.setSnippetDirectory', null)
          const snippet = (await vscode.commands.executeCommand(
            'onegayi.vsidian._test.getSnippetState')) as { directory?: string | null; entries?: unknown[] }
          if ((snippet.directory == null && (snippet.entries?.length ?? 0) === 0) || attempt >= 10) {
            if (attempt >= 10) {
              console.warn(
                `[集成测试][WARN] 片段状态重置未稳定（directory=${String(snippet.directory)}），放行用例「${name}」`,
              )
            }
            break
          }
          await new Promise((r) => setTimeout(r, 100))
        }
      }
      if (hooksReady) {
        // #322 守护面重置（globalState 与设置同层）：版本锁与拒绝记录跨用例
        // 共享会让「首装检测」类断言被前序写锁污染——每用例前清空（读回校验
        // + 重试，与设置重置同一防护口径）
        for (let attempt = 0; ; attempt++) {
          await vscode.commands.executeCommand('onegayi.vsidian._test.resetEditorGuardState')
          const guard = (await vscode.commands.executeCommand(
            'onegayi.vsidian._test.getEditorGuardState')) as { versionLock?: string | null; rejections?: string[] }
          if ((guard.versionLock == null && (guard.rejections?.length ?? 0) === 0) || attempt >= 10) {
            if (attempt >= 10) {
              console.warn(
                `[集成测试][WARN] 守护状态重置未稳定（versionLock=${String(guard.versionLock)}），放行用例「${name}」`,
              )
            }
            break
          }
          await new Promise((r) => setTimeout(r, 100))
        }
        await vscode.commands.executeCommand('onegayi.vsidian._test.setDiagnostics', diagnose)
      }
      if (process.platform === 'win32' && CLIPBOARD_CASE_NAMES.has(name)) {
        await withClipboardLock(fn)
      } else {
        await fn()
      }
    } catch (err) {
      failed = true
      failures.push(name)
      console.error(`[集成测试][FAIL] ${name}`, err)
      if (diagnose) {
        try {
          const snapshot = await vscode.commands.executeCommand('onegayi.vsidian._test.getDiagnostics')
          console.error(`[集成测试][DIAGNOSTICS] ${name} ${JSON.stringify(snapshot)}`)
        } catch (diagnosticError) {
          console.error('[集成测试][DIAGNOSTICS-ERROR]', diagnosticError)
        }
      }
    } finally {
      try {
        if (hooksReady) {
          await vscode.commands.executeCommand('onegayi.vsidian._test.setDiagnostics', false)
        }
        // closeAllEditors 偶发遗留 custom tab（webview 销毁时序）：残留的
        // 死面板会被后续用例的 openWith 重显成永不就绪状态（用例注记录过
        // 该陷阱），显式逐个关闭并复核，最多重试 5 轮
        for (let attempt = 0; attempt < 5; attempt++) {
          await vscode.commands.executeCommand('workbench.action.closeAllEditors')
          const leftovers = vscode.window.tabGroups.all
            .flatMap((g) => g.tabs)
            .filter((t) => t.input instanceof vscode.TabInputCustom)
          if (leftovers.length === 0) {
            break
          }
          for (const tab of leftovers) {
            try {
              await vscode.window.tabGroups.close(tab)
            } catch {
              // 留给下一轮重试
            }
          }
        }
      } catch {
        // 忽略清理失败
      }
      if (hooksReady) {
        try {
          await resetRetention(hasRetentionOverride)
        } catch (error) {
          if (!failed) failures.push(name)
          console.error(`[集成测试][${failed ? 'CLEANUP-FAIL' : 'FAIL'}] ${name}`,
            new Error('保活设置复位或读回校验失败', { cause: error }))
          failed = true
        }
      }
      if (!failed) console.log(`[集成测试][PASS] ${name}`)
      console.log(`[集成测试][TIME] ${Date.now() - caseStarted}ms ${name}`)
    }
  }
  if (failures.length > 0) {
    throw new Error(`集成测试失败 ${failures.length} 项${shardLabel ? ` ${shardLabel}` : ''}：${failures.join('；')}`)
  }
}
