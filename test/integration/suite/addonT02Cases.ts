// #351 T02 附加组件页面 SDK 与两生命周期——真宿主生产路径用例。
//
// 与 V02 探针（addonV02Probe，自带双面板验证件）不同：本组走**生产装配**
// ——真实 CustomTextEditorProvider 打开 .md（生产 main.js 装载器 + 生产
// Compartment 槽）与生产设置页面板（生产 settingsMain 装载器）；夹具组件
// vsidian-test-fixture.addon-t02 以附加 development path 装载（宿主 CJS 与
// 浏览器产物分开装配），其页面产物由 runTest.mjs 经 V02 构建桥生成后拷入
// 夹具安装目录（资源授权锚）。
//
// 断言面：
// - view.state.addonPage 探针（生产 webview 装载器观测：活跃代次/授权
//   样式表/释放历史/拒收计数——宿主经 _test.requestViewState 拉取）；
// - _test.addonPageEvents 面板桥事件（指令推送与出站结局留痕）；
// - 夹具 stats（setup/enable/通道计数）与 runtime 状态命令；
// - 绘制层证据：组件 ViewPlugin 在真宿主 Chromium 内读自己标记的计算
//   背景色（getComputedStyle）经通道上报——「用户看到的颜色」级断言。
//
// 用例边界（如实声明，不以集成冒充）：
// - 真实键盘/IME 输入不丢格由浏览器套件钉住（test:browser）；
// - 「重启后停用保持」的重启语义由单元测试「同 store 新实例」钉住
//   （addonRuntime.test.ts），此处钉住「偏好写入持久层」。
import { createPoll } from './poll'
import * as vscode from 'vscode'
import { LOCALE_MESSAGES } from '../../../src/shared/locales'
import type { AddonToolState } from '../../../src/shared/addonTools'
import { createMarkdownExportRunner } from '../../../src/host/markdownExport/engine'
import { exportSavedMarkdownNote } from '../../../src/host/markdownExport/workflow'

const VIEW_TYPE = 'onegayi.vsidian.editor'
const ADDON_ID = 'vsidian-test-fixture.addon-t02'
const wsDir = process.env['WORKSPACE_DIR'] ?? ''

interface FixtureReport {
  topic?: string
  ok?: boolean
  echoed?: unknown
  docLength?: number
  markColor?: string
  logoLoaded?: boolean
  locale?: string
  phase?: 'initial' | 'change' | 'added' | 'cleared'
  changeCount?: number
  instanceId?: string
  generation?: number
  titleText?: string
  titleColor?: string
  visible?: boolean
  resourceStatus?: string
  resourceText?: string
  tool?: string
  path?: string
  initial?: string
  options?: string[]
  feedback?: string
  detail?: string
  before?: AddonToolState
  after?: AddonToolState
  outline?: { style: string; cssWidth: string; color: string; dpr: number }
}

interface FixtureStats {
  activateCount: number
  setupCount: number
  enableCount: number
  disposeCount: number
  echoCalls: number
  settingsEchoCalls: number
  reportCalls: number
  docStateCalls: number
  lastReport: FixtureReport | null
  reportsLog: FixtureReport[]
  lastDocState: { docLength?: number; markColor?: string } | null
  lastRegisterResult: { ok: boolean; reason?: string } | null
}

interface AddonPageProbe {
  cm6Shared: boolean
  active: Array<{ addonId: string; generation: number }>
  cssLinksActive: number
  history: Array<{ addonId: string; generation: number; ended: string; reason?: string; disposals?: number }>
  counters: Record<string, number>
}

interface BridgeEvent {
  panel: 'editor' | 'settings'
  kind: string
  addonId: string
  generation?: number
  ok?: boolean
  reason?: string
  topic?: string
}

function wsUri(name: string): vscode.Uri {
  return vscode.Uri.file(`${wsDir}/${name}`)
}

const poll = createPoll(30000)

function assert(cond: unknown, message: string): asserts cond {
  if (!cond) {
    throw new Error(`断言失败：${message}`)
  }
}

async function fixtureStats(): Promise<FixtureStats> {
  return (await vscode.commands.executeCommand(`${ADDON_ID}.stats`)) as FixtureStats
}

/** 超时诊断快照：夹具计数 + 面板桥事件 + 运行态（定位「卡在哪个环节」） */
async function diagnose(): Promise<string> {
  const [stats, events, status] = await Promise.all([
    fixtureStats(),
    bridgeEvents(),
    vscode.commands.executeCommand('onegayi.vsidian._test.addonRuntimeStatus', { addonId: ADDON_ID }) as Promise<unknown>,
  ])
  return JSON.stringify({
    stats: {
      setupCount: stats.setupCount, enableCount: stats.enableCount, disposeCount: stats.disposeCount,
      echoCalls: stats.echoCalls, settingsEchoCalls: stats.settingsEchoCalls, reportCalls: stats.reportCalls,
      docStateCalls: stats.docStateCalls, lastReport: stats.lastReport, lastDocState: stats.lastDocState,
    },
    runtime: status,
    events: events.filter((e) => e.addonId === ADDON_ID).slice(-12),
  })
}

/** poll 包装：超时错误附带诊断快照 */
async function pollDiag<T>(label: string, fn: () => T | undefined | Promise<T | undefined>, timeoutMs = 30000): Promise<T> {
  try {
    return await poll(label, fn, timeoutMs)
  } catch (err) {
    throw new Error(`${(err as Error).message}；诊断：${await diagnose()}`)
  }
}

/** 组件激活与注册收敛（协调器异步唤醒——用例不假定先序用例已激活） */
async function ensureRegistered(): Promise<void> {
  await poll('夹具组件激活并注册', async () => {
    const stats = await fixtureStats()
    return stats.setupCount >= 1 && stats.lastRegisterResult?.ok === true ? stats : undefined
  })
}

/** 确保运行态为 enabled（自愈先序用例留下的停用/故障态；faulted 须经
 *  手动重新接入恢复——本函数按需驱动） */
async function ensureEnabled(): Promise<void> {
  await ensureRegistered()
  for (let attempt = 0; attempt < 3; attempt++) {
    const status = (await vscode.commands.executeCommand('onegayi.vsidian._test.addonRuntimeStatus', { addonId: ADDON_ID })) as
      | { runState: string; enabled: boolean } | null
    if (status === null) {
      throw new Error('runtime 状态缺失（组件未注册）')
    }
    if (status.runState === 'enabled') {
      return
    }
    if (status.runState === 'faulted') {
      // 手动重新接入：release 旧代次 + 组件重新注册（故障不自动重试）
      await vscode.commands.executeCommand('onegayi.vsidian._test.addonReleaseGeneration', { addonId: ADDON_ID })
      await vscode.commands.executeCommand(`${ADDON_ID}.releaseAndReRegister`)
    } else {
      // idle（停用偏好残留）或 disabled：打开用户开关
      await vscode.commands.executeCommand('onegayi.vsidian._test.addonSetEnabled', { addonId: ADDON_ID, enabled: true })
    }
    await poll('运行态收敛为 enabled', async () => {
      const next = (await vscode.commands.executeCommand('onegayi.vsidian._test.addonRuntimeStatus', { addonId: ADDON_ID })) as
        | { runState: string } | null
      return next?.runState === 'enabled' ? next : undefined
    })
  }
  throw new Error('运行态未能恢复 enabled（三次自愈尝试后）')
}

async function bridgeEvents(): Promise<BridgeEvent[]> {
  return (await vscode.commands.executeCommand('onegayi.vsidian._test.addonPageEvents')) as BridgeEvent[]
}

async function clearBridgeEvents(): Promise<void> {
  await vscode.commands.executeCommand('onegayi.vsidian._test.addonPageEvents', { clear: true })
}

/** 生产编辑器面板的装载器探针（view.state.addonPage；面板未开时 undefined） */
async function editorProbe(file: string): Promise<AddonPageProbe | undefined> {
  const state = (await vscode.commands.executeCommand('onegayi.vsidian._test.requestViewState', wsUri(file).toString(), 0)) as
    | { addonPage?: AddonPageProbe } | undefined
  return state?.addonPage
}

/** 打开生产编辑器并等待装载器观测到组件活跃装载 */
async function openEditorAndWaitLoad(file: string): Promise<{ generation: number; probe: AddonPageProbe }> {
  await vscode.commands.executeCommand('vscode.openWith', wsUri(file), VIEW_TYPE)
  await poll('编辑器面板就绪', async () => {
    const state = (await vscode.commands.executeCommand('onegayi.vsidian._test.getSessionState', wsUri(file).toString())) as
      | { found: boolean; panels: { ready: boolean }[] }
    return state.found && state.panels.some((panel) => panel.ready) ? state : undefined
  })
  const probe = await poll('装载器观测组件活跃装载', async () => {
    const next = await editorProbe(file)
    const active = next?.active.find((entry) => entry.addonId === ADDON_ID)
    return active ? { generation: active.generation, probe: next! } : undefined
  })
  return probe
}

async function closeEditor(file: string): Promise<void> {
  // 循环关闭该文档的全部编辑器 tab（跨用例面板残留清场——closeActiveEditor
  // 只关当前活动 tab；多面板残留会让装载指令对账跨面板不确定）
  for (let i = 0; i < 5; i++) {
    const state = (await vscode.commands.executeCommand('onegayi.vsidian._test.getSessionState', wsUri(file).toString())) as
      | { found: boolean }
    if (!state.found) {
      return
    }
    await vscode.commands.executeCommand('workbench.action.closeActiveEditor')
    await new Promise((r) => setTimeout(r, 150))
  }
}

export const addonT02Cases: Array<[string, () => Promise<void>]> = [
  ['附加组件 T01：替代双链委托文件、标题和跨文档块确认，拒绝目标旧版本（#882）', async () => {
    await ensureEnabled()
    const file = 'badgelinksource.md'
    const uri = wsUri(file)
    const target = await vscode.workspace.openTextDocument(wsUri('badgelinktarget.md'))
    const original = target.getText()
    await openEditorAndWaitLoad(file)
    const doc = await vscode.workspace.openTextDocument(uri)
    const post = (message: object) =>
      vscode.commands.executeCommand('onegayi.vsidian._test.postToPanel', uri.toString(), message)
    const key = (key: string) => post({ kind: 'table.test.key', key })
    const waitList = (text: string, label?: string, blockVersion?: number) => pollDiag('替代列表：' + text + ' / ' + label, async () => {
      const view = await vscode.commands.executeCommand<{ paint?: {
        suggestions?: { visible: boolean; itemCount: number; activeLabel: string | null; blockResultVersion?: number }
        wikilinkSuggest?: unknown
      } }>('onegayi.vsidian._test.requestViewState', uri.toString(), 0)
      const list = view?.paint?.suggestions
      return doc.getText() === text && list?.visible && list.itemCount > 0 && !view?.paint?.wikilinkSuggest &&
        (blockVersion === undefined || list.blockResultVersion === blockVersion) &&
        (label ? list.activeLabel?.includes(label) : !list.activeLabel) ? true : undefined
    })
    try {
      const source = doc.getText()
      assert(!doc.isDirty && source === '[[badgelinktar|alias]]', '从已保存的手写别名开始')
      await post({ kind: 'addon.suggestions.state', preferences: {
        order: [], disabled: [], sources: [{ purpose: 'wikilink', key: ADDON_ID + '#wikilink' }],
      } })
      await post({ kind: 'view.locate', offset: source.indexOf('|') })
      await post({ kind: 'ui.command', op: 'suggestionsInvoke' })
      await waitList(source, 'badgelinktarget.md')
      // CI 49732000186：已绘制候选后到达全库失效；第一次 # 必须在核验后完成转阶段。
      await post({ kind: 'wikilink.invalidate' })
      await key('#')
      const heading = '[[badgelinktarget.md#|alias]]'
      // # 是来源的首次编辑。等其覆盖层发布后再制造单次失效，否则索引广播
      // 落在 Enter 和核验回包之间会按约撤销确认。空标题尚无边，[] 也表示已发布。
      await poll('文件转标题的来源覆盖层已发布', async () =>
        vscode.commands.executeCommand('onegayi.vsidian._test.getRenameOverlay', uri.fsPath))
      await waitList(heading)
      await key('down')
      await waitList(heading, 'Badge heading')
      await post({ kind: 'wikilink.invalidate' })
      await key('enter')
      await poll('确认标题保留手写别名', () =>
        doc.getText() === '[[badgelinktarget.md#Badge heading|alias]]' ? true : undefined)
      await post({ kind: 'table.test.history', op: 'undo' })
      await poll('撤销标题确认', () => doc.getText() === heading ? true : undefined)
      await post({ kind: 'view.locate', offset: heading.indexOf('|') })
      await post({ kind: 'ui.command', op: 'suggestionsInvoke' })
      await waitList(heading)
      await key('^')
      const block = '[[badgelinktarget.md#^|alias]]'
      await waitList(block)
      await key('down')
      await waitList(block, 'badgeParagraph')
      assert(!target.isDirty, '查询不得补写目标')
      const edit = new vscode.WorkspaceEdit()
      edit.insert(target.uri, new vscode.Position(0, 0), 'edited-')
      assert(await vscode.workspace.applyEdit(edit), '模拟他方修改目标')
      await key('enter')
      await waitList(block, 'edited-badgeParagraph')
      assert(target.getText() === 'edited-' + original, '旧确认只能刷新，不能补写')
      // 块查询直读缓冲区，已显示 edited- 时索引仍可能没发布。与内置列表 T05 一样，
      // 等两份文档的本次版本都发布，再核对页面已处理失效，避免第二次失效撤销确认。
      for (const current of [doc, target]) {
        await poll(`索引覆盖层已发布：${current.uri.fsPath} v${current.version}`, async () =>
          vscode.commands.executeCommand('onegayi.vsidian._test.getRenameOverlay', current.uri.fsPath, current.version))
      }
      await waitList(block, 'edited-badgeParagraph', target.version)
      await key('enter')
      await poll('重新确认后目标和来源使用同一 ID', () => {
        const id = /^\[\[badgelinktarget\.md#\^([a-z0-9]{6})\|alias\]\]$/.exec(doc.getText())?.[1]
        return id && target.getText().includes('\n\n^' + id + '\n') ? true : undefined
      })
      await post({ kind: 'table.test.history', op: 'undo' })
      await poll('源文撤销仅撤回本次 ID', () =>
        doc.getText() === block && target.getText() === 'edited-' + original ? true : undefined)
      assert(Buffer.from(await vscode.workspace.fs.readFile(target.uri)).toString() === original, '目标不自动保存')
    } finally {
      await doc.save()
      await closeEditor(file)
      if (target.isDirty) {
        const restore = new vscode.WorkspaceEdit()
        restore.replace(target.uri, new vscode.Range(target.positionAt(0), target.positionAt(target.getText().length)), original)
        assert(await vscode.workspace.applyEdit(restore) && await target.save(), '还原夹具目标')
      }
    }
  }],
  ['附加组件 W04：只换双链列表，当前笔记补写块 ID 与引用一次撤销（#881）', async () => {
    await ensureEnabled()
    const file = 'wikilink-badges.md'
    const uri = wsUri(file)
    const source = 'badgeTarget\nsecond line\n\nsource:[[#^]]'
    await vscode.workspace.fs.writeFile(uri, Buffer.from(source))
    await openEditorAndWaitLoad(file)
    const doc = await vscode.workspace.openTextDocument(uri)
    const post = (message: object) =>
      vscode.commands.executeCommand('onegayi.vsidian._test.postToPanel', uri.toString(), message)
    try {
      await post({ kind: 'addon.suggestions.state', preferences: {
        order: [], disabled: [], sources: [{ purpose: 'wikilink', key: ADDON_ID + '#wikilink' }],
      } })
      // 在已保存的本篇链接上通用唤起，不把正在同步的输入误当成稳定的目标版本。
      await post({ kind: 'view.locate', offset: source.length - 2 })
      await post({ kind: 'ui.command', op: 'suggestionsInvoke' })
      const paint = async () => {
        const state = await vscode.commands.executeCommand<{ paint?: {
          suggestions?: { visible: boolean; activeLabel?: string; itemCount: number }; wikilinkSuggest?: unknown
        } }>('onegayi.vsidian._test.requestViewState', uri.toString(), 0)
        return state?.paint
      }
      await pollDiag('组件列表上屏，原紧凑列表不同时出现', async () => {
        const state = await paint()
        const list = state?.suggestions
        return list?.visible && list.itemCount >= 1 && !list.activeLabel &&
          !state?.wikilinkSuggest ? true : undefined
      })
      await post({ kind: 'table.test.key', key: 'down' })
      await pollDiag('高亮真实目标段落', async () =>
        (await paint())?.suggestions?.activeLabel?.includes('badgeTarget') ? true : undefined)
      const version = doc.version
      await post({ kind: 'table.test.key', key: 'enter' })
      await pollDiag('同一笔写入链接与目标块 ID', () => {
        const id = /\[\[#\^([a-z0-9]{6})\]\]$/.exec(doc.getText())?.[1]
        return id && doc.getText().includes('\n\n^' + id + '\n') ? true : undefined
      })
      assert(doc.version === version + 1, '仅一次宿主修订')
      await post({ kind: 'table.test.history', op: 'undo' })
      await pollDiag('一步撤销，不遗留块 ID', () => doc.getText() === source && !doc.isDirty ? true : undefined)
    } finally {
      await closeEditor(file)
    }
  }],
  ['附加组件 E03：联想正文预览不进文档、保存、导出或撤销历史（#876）', async () => {
    await ensureEnabled()
    const file = 'suggestion-preview.md'
    const uri = wsUri(file)
    const post = (message: object) =>
      vscode.commands.executeCommand('onegayi.vsidian._test.postToPanel', uri.toString(), message)
    const preview = (text: string) => pollDiag('实绘预览 ' + text, async () => {
      const state = await vscode.commands.executeCommand<{ paint?: { suggestions?: { preview?: string } } }>(
        'onegayi.vsidian._test.requestViewState', uri.toString(), 0)
      return state?.paint?.suggestions?.preview === text ? true : undefined
    })
    const source = '%%pva'
    await vscode.workspace.fs.writeFile(uri, Buffer.from(''))
    await openEditorAndWaitLoad(file)
    const doc = await vscode.workspace.openTextDocument(uri)
    await post({ kind: 'table.test.crossSelect', anchor: 0, head: 0 })
    await post({ kind: 'table.test.domType', text: source })
    await poll('查询词到达宿主', () => doc.getText() === source ? true : undefined)
    await preview('tip')
    const version = doc.version
    assert(await doc.save(), '预览期间仍可保存原文')
    await post({ kind: 'table.test.key', key: 'down' })
    await preview('warning')
    await post({ kind: 'table.test.key', key: 'down' })
    await preview('<b>example</b>')
    assert(!doc.isDirty && doc.version === version && doc.getText() === source, '浏览多项不产生宿主修订')
    assert(Buffer.from(await vscode.workspace.fs.readFile(uri)).toString() === source, '保存不含试看的文字')
    const destination = wsUri('suggestion-preview-export.md')
    const extension = vscode.extensions.getExtension('onegayi.vsidian')!
    await exportSavedMarkdownNote({ source: uri.fsPath, workspaceRoot: wsDir, destination: destination.fsPath },
      createMarkdownExportRunner(extension.extensionPath))
    const exported = Buffer.from(await vscode.workspace.fs.readFile(destination)).toString()
    assert(exported.trim() === source, '通用 Markdown 导出只读已保存原文：' + exported)
    await post({ kind: 'table.test.key', key: 'up' })
    await preview('warning')
    await post({ kind: 'table.test.key', key: 'enter' })
    await poll('只提交最后选中的候选', () => doc.getText() === '> [!warning]' ? true : undefined)
    assert(doc.version === version + 1, '仅确认生成一次修订')
    await post({ kind: 'table.test.history', op: 'undo' })
    await poll('一步回到保存的查询词', () => doc.getText() === source && !doc.isDirty ? true : undefined)
    await closeEditor(file)
  }],
  ['附加组件 T02：两生命周期注册与编辑器页生产装载（#351）', async () => {
    await ensureEnabled()
    const stats = await fixtureStats()
    assert(stats.setupCount >= 1 && stats.enableCount >= 1,
      `默认启用下 setup 与 enable 均应执行（setup ${stats.setupCount} / enable ${stats.enableCount}）`)
    // 实验能力声明兼容：夹具声明 experimental.cm6 ^1.0.0 且注册成功
    assert(stats.lastRegisterResult?.ok === true, '声明 cm6 实验入口的兼容组件注册应成功')

    await clearBridgeEvents()
    const { probe } = await openEditorAndWaitLoad('lf.md')
    // 装载器观测：cm6 共享运行时注入 + 授权样式表在场（组件自己的 CSS）
    assert(probe.cm6Shared === true, '编辑器页装载器应注入共享 CM6 运行时')
    assert(probe.cssLinksActive >= 1, `授权样式表应至少 1 条在场，实际 ${probe.cssLinksActive}`)

    // 面板桥事件：装载指令已推送且出站结局 ok（真实 webview 装载完成）
    await pollDiag('装载事件收敛', async () => {
      const events = await bridgeEvents()
      const load = events.find((e) => e.panel === 'editor' && e.kind === 'directive.load' && e.addonId === ADDON_ID)
      const loaded = events.find((e) => e.panel === 'editor' && e.kind === 'outbound.loaded' && e.addonId === ADDON_ID && e.ok === true)
      return load && loaded ? { load, loaded } : undefined
    })

    // 通道闭环：组件挂载即发 t02.echo（run scope）→ 宿主 handler 应答 →
    // 组件把回执结局经 t02.report 上报（宿主侧全链路可数）
    const echoReport = await pollDiag('run scope 通道回执确认上报', async () => {
      const s = await fixtureStats()
      const hit = s.reportsLog.find((r) => r.topic === 'echo' && r.ok === true)
      return s.echoCalls >= 1 && hit ? hit : undefined
    })
    const echoed = echoReport.echoed as { echoed?: { phase?: string }; scope?: string } | null
    assert(echoed?.scope === 'run' && echoed?.echoed?.phase === 'mounted',
      `回执应来自 run scope handler 且载荷往返完整，实际 ${JSON.stringify(echoed)}`)

    // 绘制层证据：组件标记的计算背景色（真宿主 Chromium 内组件授权样式
    // 实际生效——「用户看到的颜色」级断言，非 DOM 存在性）。组件在装饰
    // 绘制后的下一帧读计算色经 t02.docState 上报（夹具收件箱可数）
    const docState = await pollDiag('绘制层计算色上报', async () => {
      const s = await fixtureStats()
      return s.lastDocState?.markColor === 'rgb(0, 200, 120)' ? s.lastDocState : undefined
    })
    assert((docState?.docLength ?? 0) > 0, `docState 应携带装载时刻文档长度，实际 ${JSON.stringify(docState)}`)
    console.log('[#351] 两生命周期注册与编辑器页生产装载通过（通道闭环 + 绘制层计算色）')

    // #877：真实清单声明通过宿主兼容判定，平台控件按实验布局绘制。
    const uri = wsUri('lf.md').toString()
    const doc = await vscode.workspace.openTextDocument(wsUri('lf.md'))
    const original = doc.getText()
    const post = (payload: unknown) => vscode.commands.executeCommand('onegayi.vsidian._test.postToPanel', uri, payload)
    await post({ kind: 'table.test.crossSelect', anchor: 0, head: 0 })
    await post({ kind: 'table.test.domType', text: 'grid!' })
    await pollDiag('搜索框聚焦且首行至少两列实际可见', async () => {
      const state = await vscode.commands.executeCommand<{ paint?: { suggestions?: {
        visible: boolean; searchFocused?: boolean; gridColumns?: number; cellPainted?: boolean
      } } }>('onegayi.vsidian._test.requestViewState', uri, 0)
      const list = state?.paint?.suggestions
      return list?.visible && list.searchFocused && list.cellPainted && (list.gridColumns ?? 0) > 1 && doc.getText() === 'grid!' + original
        ? true : undefined
    })
    await post({ kind: 'table.test.history', op: 'undo' })
    await pollDiag('撤销只恢复触发串前原文', async () => doc.getText() === original ? true : undefined)
    console.log('[#877] 宿主清单到 webview 装载、网格命中绘制与独立焦点通过')

    for (const [text, slot, count] of [['swatch!', 'preview', 6], ['palette!', 'panel', 0]] as const) {
      await post({ kind: 'table.test.crossSelect', anchor: 0, head: 0 })
      await post({ kind: 'table.test.domType', text })
      await pollDiag('自绘槽实际命中：' + slot, async () => {
        const state = await vscode.commands.executeCommand<{ paint?: { suggestions?: {
          visible: boolean; customSlot?: string; itemCount: number
        } } }>('onegayi.vsidian._test.requestViewState', uri, 0)
        const list = state?.paint?.suggestions
        return list?.visible && list.customSlot === slot && list.itemCount === count &&
          doc.getText() === text + original ? true : undefined
      })
      await post({ kind: 'table.test.history', op: 'undo' })
      await pollDiag('自绘不修改文档，撤销恢复触发前原文', async () => doc.getText() === original ? true : undefined)
    }
    console.log('[#879] 局部与完全自绘的面板命中、稳定列表共存及撤销通过')
  }],

  ['附加组件 T02：手动停用释放运行贡献、设置能力保留（#351）', async () => {
    await ensureEnabled()
    // 清场：销毁先序用例留下的编辑器 tab（宿主侧路由随 onDidDispose 回收，
    // 面板装载器随 webview 消亡）——本用例开全新面板保证对账确定性
    await closeEditor('lf.md')
    await openEditorAndWaitLoad('lf.md')
    const before = await fixtureStats()
    await clearBridgeEvents()

    // 用户关闭功能开关：运行贡献释放（desired 清空 → unload 推送）
    await vscode.commands.executeCommand('onegayi.vsidian._test.addonSetEnabled', { addonId: ADDON_ID, enabled: false })
    // 事件面先行采样（#367 修复：共享会话多组件并存成为常态——T06–T11
    // 夹具与 T15 样例的通道短轮询会持续刷新 addonPageEvents 环形缓冲
    //（最近 200 条），迟到采样可能把 t02 的 unload/unloaded 记录挤出；
    // 停用后立即轮询，采到即固化到局部变量，后续断言不再依赖缓冲留存）
    const events = await pollDiag('卸载事件收敛', async () => {
      const all = await bridgeEvents()
      const unload = all.find((e) => e.panel === 'editor' && e.kind === 'directive.unload' && e.addonId === ADDON_ID)
      const unloaded = all.find((e) => e.panel === 'editor' && e.kind === 'outbound.unloaded' && e.addonId === ADDON_ID && e.ok === true)
      return unload && unloaded ? all : undefined
    })
    // 装载面清空（#367 修复：多组件常态下 cssLinksActive 汇总其他活跃
    // 组件的授权样式表、不再归零——断言收敛为按组件观测：t02 退出
    // active 且 history 留有 released 终结记录；样式表随 release 撤下
    // 由装载器释放路径承担（addonPageLoader 单测钉住））
    await pollDiag('停用后装载面清空', async () => {
      const probe = await editorProbe('lf.md')
      const released = probe?.history.some((h) => h.addonId === ADDON_ID && h.ended === 'released')
      return probe && !probe.active.some((entry) => entry.addonId === ADDON_ID) && released ? probe : undefined
    })
    assert(events.some((e) => e.panel === 'editor' && e.kind === 'directive.unload'), '停用应推送 unload 指令')

    // 清理回调执行（enable 作用域释放证据）；setup 贡献保留（不重跑）
    await pollDiag('enable 作用域清理回调执行', async () => {
      const s = await fixtureStats()
      return s.disposeCount === before.disposeCount + 1 ? s : undefined
    })
    const disabled = await fixtureStats()
    assert(disabled.setupCount === before.setupCount, '停用不得重跑 setup（设置生命周期独立）')

    // 设置能力保留：状态可观察 + setup scope 通道仍服务 + 设置页可打开
    const status = (await vscode.commands.executeCommand('onegayi.vsidian._test.addonRuntimeStatus', { addonId: ADDON_ID })) as
      | { enabled: boolean; runState: string; hasSettingsPage: boolean }
    assert(status?.enabled === false && status?.runState === 'disabled', `停用态应可观察，实际 ${JSON.stringify(status)}`)
    assert(status?.hasSettingsPage === true, '停用后设置页入口应保留')
    const outcome = (await vscode.commands.executeCommand('onegayi.vsidian._test.addonChannelRequest', {
      addonId: ADDON_ID, topic: 't02.settingsEcho', payload: { phase: 'probe' },
    })) as { ok: boolean; result?: { scope?: string } }
    assert(outcome.ok === true && outcome.result?.scope === 'setup', `停用后 setup 通道应仍服务，实际 ${JSON.stringify(outcome)}`)

    // 重新启用：enable 重跑、代次递增（新代次装载）
    await vscode.commands.executeCommand('onegayi.vsidian._test.addonSetEnabled', { addonId: ADDON_ID, enabled: true })
    const reloaded = await pollDiag('重新启用后新代次装载', async () => {
      const probe = await editorProbe('lf.md')
      const active = probe?.active.find((entry) => entry.addonId === ADDON_ID)
      return active ? { generation: active.generation, history: probe!.history } : undefined
    })
    const after = await fixtureStats()
    assert(after.enableCount === before.enableCount + 1, `重新启用应重跑 enable，实际 ${after.enableCount}（前 ${before.enableCount}）`)
    assert(reloaded.history.some((h) => h.addonId === ADDON_ID && h.ended === 'released'), '释放历史应留痕 released')
    console.log('[#351] 手动停用释放运行贡献、设置能力保留通过（新代次重新装载）')
  }],

  ['附加组件 T02：可归因回调异常暂停全部贡献与手动重新接入（#351）', async () => {
    await ensureEnabled()
    // 面板装载在场（故障后的 unload 与装载面清空断言需要活跃面板）
    await closeEditor('lf.md')
    await openEditorAndWaitLoad('lf.md')
    const before = await fixtureStats()
    await clearBridgeEvents()

    // 故障注入：通道 handler 抛错 → 可归因回调异常 → 全组件故障暂停
    await vscode.commands.executeCommand(`${ADDON_ID}.armEchoCrash`)
    const outcome = (await vscode.commands.executeCommand('onegayi.vsidian._test.addonChannelRequest', {
      addonId: ADDON_ID, topic: 't02.echo', payload: { phase: 'crash' },
    })) as { ok: boolean; reason?: string }
    assert(outcome.ok === false && outcome.reason === 'rejected', '失败请求不得虚报成功')

    const status = (await vscode.commands.executeCommand('onegayi.vsidian._test.addonRuntimeStatus', { addonId: ADDON_ID })) as
      | { runState: string; enabled: boolean; faultReason?: string } | null
    assert(status?.runState === 'faulted', `回调异常应触发故障暂停，实际 ${JSON.stringify(status)}`)
    assert((status?.faultReason ?? '').includes('armed crash'), `故障原因应可观察（含异常原文），实际 ${JSON.stringify(status?.faultReason)}`)
    assert(status?.enabled === true, '故障暂停不改写用户启用偏好')

    // 全部注册贡献暂停：运行装载面清空 + enable 作用域清理回调执行 +
    // setup 通道不可服务 + 设置页不可打开（页面代码撤下）
    await pollDiag('故障后装载面清空', async () => {
      const probe = await editorProbe('lf.md')
      return probe && !probe.active.some((entry) => entry.addonId === ADDON_ID) ? probe : undefined
    })
    await pollDiag('enable 作用域清理回调执行', async () => {
      const s = await fixtureStats()
      return s.disposeCount === before.disposeCount + 1 ? s : undefined
    })
    const setupOutcome = (await vscode.commands.executeCommand('onegayi.vsidian._test.addonChannelRequest', {
      addonId: ADDON_ID, topic: 't02.settingsEcho', payload: {},
    })) as { ok: boolean }
    assert(setupOutcome.ok === false, '故障暂停后 setup 通道不得继续服务')
    const openResult = (await vscode.commands.executeCommand('onegayi.vsidian._test.addonOpenSettingsPage', { addonId: ADDON_ID })) as string
    assert(openResult === 'faulted', `故障暂停时设置页应不可打开，实际 ${openResult}`)

    // addons.state 呈现：故障原因随载荷可观察（基础原因状态）
    const state = (await vscode.commands.executeCommand('onegayi.vsidian._test.getAddonsState')) as {
      addons: Array<{ id: string; fault?: { reason: string } }>
    }
    const entry = state.addons.find((item) => item.id === ADDON_ID)
    assert(entry?.fault?.reason !== undefined && entry.fault.reason.includes('armed crash'),
      `addons.state 应携带故障原因，实际 ${JSON.stringify(entry)}`)

    // 手动重新接入（故障不自动重试）：释放旧代次 + 组件重新注册 → 恢复
    await vscode.commands.executeCommand('onegayi.vsidian._test.addonReleaseGeneration', { addonId: ADDON_ID })
    const reRegister = (await vscode.commands.executeCommand(`${ADDON_ID}.releaseAndReRegister`)) as { ok: boolean }
    assert(reRegister.ok === true, '手动重新注册应成功')
    await poll('重新接入后恢复 enabled', async () => {
      const next = (await vscode.commands.executeCommand('onegayi.vsidian._test.addonRuntimeStatus', { addonId: ADDON_ID })) as
        | { runState: string } | null
      return next?.runState === 'enabled' ? next : undefined
    })
    // 重新注册后 setup 重跑（新代次）且编辑器装载面恢复（若面板在场）
    const after = await fixtureStats()
    assert(after.setupCount === before.setupCount + 1, '手动重新接入应重跑 setup（新代次）')
    console.log('[#351] 可归因回调异常暂停全部贡献与手动重新接入通过')
  }],

  ['附加组件 T02：组件设置页装载、JSON 通信与关闭释放（#351）', async () => {
    await ensureEnabled()
    await clearBridgeEvents()

    // 打开生产设置页面板（隐藏即销毁重开重载——装载器随面板重生）
    await vscode.commands.executeCommand('onegayi.vsidian.openSettings')
    await poll('设置页打开并就绪', async () => {
      const info = (await vscode.commands.executeCommand('onegayi.vsidian._test.settingsPageInfo')) as
        | { open: boolean; ready: boolean } | undefined
      return info?.open && info.ready ? true : undefined
    })

    // 打开组件自己的设置页：设置页面板装载组件页面产物（每页自己的 URI）
    const openResult = (await vscode.commands.executeCommand('onegayi.vsidian._test.addonOpenSettingsPage', { addonId: ADDON_ID })) as string
    assert(openResult === 'ok', `打开组件设置页应成功，实际 ${openResult}`)
    await pollDiag('设置页装载指令与结局收敛', async () => {
      const events = await bridgeEvents()
      const load = events.find((e) => e.panel === 'settings' && e.kind === 'directive.load' && e.addonId === ADDON_ID)
      const loaded = events.find((e) => e.panel === 'settings' && e.kind === 'outbound.loaded' && e.addonId === ADDON_ID && e.ok === true)
      return load && loaded ? events : undefined
    })

    // 设置页通道闭环：组件装载即发 t02.settingsEcho（setup scope）→ 宿主
    // handler 应答 → 回执结局经 t02.report 上报；授权图片装载结局随上报
    // 回执确认在 reportsLog 中查（lastReport 单值会被并发的 settingsLogo
    // 上报覆盖——图片 load 完成晚于通道回执是正常时序）
    await pollDiag('设置页通道回执确认上报', async () => {
      const s = await fixtureStats()
      return s.settingsEchoCalls >= 1 && s.reportsLog.some((r) => r.topic === 'settingsEcho' && r.ok === true) ? s : undefined
    })
    await pollDiag('授权资源（logo.png）装载结局上报', async () => {
      const s = await fixtureStats()
      return s.reportsLog.some((r) => r.topic === 'settingsLogo' && r.logoLoaded === true) ? s : undefined
    })

    // addons.state 呈现当前打开的组件设置页（设置页分页挂载区依据）
    const state = (await vscode.commands.executeCommand('onegayi.vsidian._test.getAddonsState')) as {
      openAddonSettingsPage?: string | null
    }
    assert(state.openAddonSettingsPage === ADDON_ID, `载荷应携带当前打开的组件设置页，实际 ${JSON.stringify(state.openAddonSettingsPage)}`)

    // 关闭组件设置页：装载意图终结 → unload 推送 → 装载器释放
    await vscode.commands.executeCommand('onegayi.vsidian._test.addonCloseSettingsPage')
    await pollDiag('设置页卸载事件收敛', async () => {
      const events = await bridgeEvents()
      const unload = events.find((e) => e.panel === 'settings' && e.kind === 'directive.unload' && e.addonId === ADDON_ID)
      const unloaded = events.find((e) => e.panel === 'settings' && e.kind === 'outbound.unloaded' && e.addonId === ADDON_ID && e.ok === true)
      return unload && unloaded ? true : undefined
    })
    const closed = (await vscode.commands.executeCommand('onegayi.vsidian._test.getAddonsState')) as {
      openAddonSettingsPage?: string | null
    }
    assert(closed.openAddonSettingsPage === null || closed.openAddonSettingsPage === undefined,
      `关闭后载荷不应再携带打开项，实际 ${JSON.stringify(closed.openAddonSettingsPage)}`)

    await vscode.commands.executeCommand('onegayi.vsidian._test.closeSettingsPage')
    console.log('[#351] 组件设置页装载、JSON 通信与关闭释放通过')
  }],

  ['附加组件 T02：页面生效语言热更与组件标题真实绘制（#582）', async () => {
    await ensureEnabled()
    const settings = (await vscode.commands.executeCommand('onegayi.vsidian._test.getSettings')) as Record<string, unknown>
    const originalLanguage = settings['general.language']
    // 独立新面板，避免其他用例的页面与旧回报满足首帧断言。
    await vscode.commands.executeCommand('onegayi.vsidian._test.closeSettingsPage')
    const before = await fixtureStats()
    const previousInstances = new Set(before.reportsLog.map((report) => report.instanceId))
    const setLanguage = async (lang: string): Promise<void> => {
      const saved = (await vscode.commands.executeCommand('onegayi.vsidian._test.setSettings', {
        'general.language': lang,
      })) as { ok: boolean }
      assert(saved.ok === true, `语言 ${lang} 应经真实设置服务保存成功`)
    }
    const assertPaint = (report: FixtureReport, lang: 'en' | 'zh-cn'): void => {
      const expected = lang === 'en' ? 'T02 test addon settings' : 'T02 测试组件设置'
      assert(report.titleText === expected, `组件标题应随 ${lang} 更新，实际 ${JSON.stringify(report)}`)
      assert(report.titleColor === 'rgb(0, 120, 200)' && report.visible === true,
        `组件标题应可见且授权 CSS 真正生效，实际 ${JSON.stringify(report)}`)
    }
    try {
      await setLanguage('en')
      await vscode.commands.executeCommand('onegayi.vsidian.openSettings')
      await poll('设置页打开并就绪', async () => {
        const info = (await vscode.commands.executeCommand('onegayi.vsidian._test.settingsPageInfo')) as
          | { open: boolean; ready: boolean } | undefined
        return info?.open && info.ready ? true : undefined
      })
      // 现有会话恢复入口选择真实组件设置分页；随后经正式消息打开详情，
      // 页面自行发 openAddonPage，确保组件是在可见详情里绘制而非离屏挂载。
      await vscode.commands.executeCommand('onegayi.vsidian._test.injectSettingsPageMessage', {
        kind: 'settings.uiState', section: 'addon-settings', scrollTop: 0,
      })
      await vscode.commands.executeCommand('onegayi.vsidian._test.injectSettingsPageMessage', { kind: 'settings.get' })
      await vscode.commands.executeCommand('onegayi.vsidian._test.injectSettingsPageMessage', {
        kind: 'addons.settingsOpen', addonId: ADDON_ID,
      })
      const initial = await pollDiag('英文首帧组件标题绘制', async () => {
        const stats = await fixtureStats()
        return stats.reportsLog.find((report) => report.topic === 'settingsLocale' &&
          report.phase === 'initial' && report.locale === 'en' && !previousInstances.has(report.instanceId))
      })
      assertPaint(initial, 'en')
      assert(initial.changeCount === 0, '订阅不回放，首帧文案由 locale.get() 渲染')
      await pollDiag('组件首帧挂载回执', async () => {
        const stats = await fixtureStats()
        return stats.settingsEchoCalls === before.settingsEchoCalls + 1 ? true : undefined
      })
      await clearBridgeEvents()
      for (const [lang, changeCount] of [['zh-cn', 1], ['en', 2]] as const) {
        await setLanguage(lang)
        const changed = await pollDiag(`组件标题切换为 ${lang}`, async () => {
          const stats = await fixtureStats()
          return stats.reportsLog.find((report) => report.topic === 'settingsLocale' &&
            report.instanceId === initial.instanceId && report.phase === 'change' &&
            report.locale === lang && report.changeCount === changeCount)
        })
        assertPaint(changed, lang)
        assert(changed.generation === initial.generation, '语言热更不得替换装载代次')
        await poll('平台设置标题同步切换', async () => {
          const info = (await vscode.commands.executeCommand('onegayi.vsidian._test.settingsPageInfo')) as
            | { title: string } | undefined
          return info?.title === LOCALE_MESSAGES[lang]['settings.pageTitle'] ? true : undefined
        })
        const stats = await fixtureStats()
        assert(stats.settingsEchoCalls === before.settingsEchoCalls + 1, '语言热更不得再次调用组件工厂')
        const events = await bridgeEvents()
        assert(!events.some((event) => event.panel === 'settings' && event.addonId === ADDON_ID &&
          (event.kind === 'directive.load' || event.kind === 'directive.unload')),
        '语言切换不得卸载/重新装载组件设置页')
      }
    } finally {
      await vscode.commands.executeCommand('onegayi.vsidian._test.addonSettingsCloseArea')
      await vscode.commands.executeCommand('onegayi.vsidian._test.addonCloseSettingsPage')
      await vscode.commands.executeCommand('onegayi.vsidian._test.closeSettingsPage')
      await setLanguage(typeof originalLanguage === 'string' ? originalLanguage : 'auto')
    }
    console.log('[#582] 组件设置页 en→zh→en 真宿主语言消费通过（标题/计算色/可见性/同实例热更）')
  }],

  ['附加组件 V08/V09/V11：从编辑器公开 SDK 打开设置并定位自绘控件（#792、#799、#801）', async () => {
    await ensureEnabled()
    await vscode.commands.executeCommand('onegayi.vsidian._test.closeSettingsPage')
    const previous = new Set((await fixtureStats()).reportsLog.map((report) => report.instanceId))
    const commandId = `${ADDON_ID}.locateFlag`
    try {
      await openEditorAndWaitLoad('lf.md')
      await pollDiag('定位命令注册', async () => {
        const state = await vscode.commands.executeCommand<{ catalog: Array<{ commandId: string }> }>(
          'onegayi.vsidian._test.addonCommands')
        return state?.catalog.some((entry) => entry.commandId === commandId) || undefined
      })
      assert(await vscode.commands.executeCommand(commandId), '真实组件命令应投递到活动编辑器')
      const paint = await pollDiag('设置控件展开与定位绘制', async () => (await fixtureStats()).reportsLog.find(
        (report) => report.topic === 'settingsNavigation' && !previous.has(report.instanceId)))
      // 非整数缩放会将 1 CSS px 取整为设备像素（150% 时读回 0.666667px）。
      const outline = paint.outline
      assert(paint.ok && paint.visible && outline?.style === 'solid' && outline.color !== 'rgba(0, 0, 0, 0)' &&
        Math.round(Number.parseFloat(outline.cssWidth) * outline.dpr) >= 1,
        `设置控件应展开、进入视口并有可见描边：${JSON.stringify(paint)}`)
      console.log('[#792] 自绘设置页实际绘制', JSON.stringify(paint))
      const pack = await pollDiag('设置控件消费真实宿主的资源状态', async () => (await fixtureStats()).reportsLog.find(
        report => report.topic === 'settingsResources' && report.instanceId === paint.instanceId))
      const copy = LOCALE_MESSAGES[pack.locale === 'zh-cn' ? 'zh-cn' : 'en']
      assert(pack.visible && pack.resourceStatus === 'missing' && pack.resourceText?.includes(copy['addons.control.missing']) &&
        pack.resourceText.includes(copy['addons.control.import']) && !pack.resourceText.includes(copy['addons.control.remove']),
        `未安装时绘制缺失状态和导入入口，不应显示移除：${JSON.stringify(pack)}`)
      console.log('[#799] 组件资源行实际绘制', JSON.stringify(pack))
      assert(pack.resourceText && !pack.resourceText.includes(copy['addons.control.download']), '清单未声明来源，不能自动显示下载')
      for (const phase of ['added', 'cleared']) {
        const row = await pollDiag('设置行随自定义下载源更新 ' + phase, async () => (await fixtureStats()).reportsLog.find(
          r => r.instanceId === paint.instanceId && (r.topic === 'toolError' || (r.topic === 'customSource' && r.phase === phase))))
        assert(row.ok && row.visible && row.resourceText?.includes(copy['addons.control.download']) === (phase === 'added'),
          '只在已登记且显式选中时提供下载：' + JSON.stringify(row))
        console.log('[#799] 自定义下载源实际绘制', JSON.stringify(row))
      }
      for (const tool of ['xelatex', 'xdvipdfmx', 'pdftocairo']) {
        const sample = await pollDiag('工具识别与复查 ' + tool, async () => (await fixtureStats()).reportsLog.find(
          r => r.instanceId === paint.instanceId && (r.topic === 'toolError' || r.tool === tool)))
        console.log('[#801] 设置页工具实际绘制', JSON.stringify(sample))
        assert(sample.visible && sample.before?.status === 'unconfigured' && sample.before.host &&
          sample.after?.tool === tool && sample.after.host === sample.before.host, '识别可见，未保存前无配置，复查使用同一执行宿主')
        if (sample.options?.length) {
          assert(!sample.initial && sample.options.length > 1 && sample.path && sample.options[0].includes(sample.path),
            '多候选应展示完整路径，默认不代选')
        }
        if (sample.path) {
          assert(sample.after.status === 'available' && sample.after.path === sample.path, '主动保存才生效，复查不替换路径')
        } else {
          assert(sample.after.status === 'unconfigured' && sample.feedback === copy['addons.tool.none'], '未命中可手填，取消无配置')
          assert(process.env.VSIDIAN_TEST_NATIVE_TOOLS !== '1', '已指定实机取证但未找到程序：' + tool)
        }
      }
      await vscode.commands.executeCommand('onegayi.vsidian._test.closeSettingsPage')
      const editorToast = await pollDiag('返回编辑器后读取 view.state.paint.toast', async () => {
        const view = await vscode.commands.executeCommand<{ paint?: { toast?: { visible: boolean; text: string } } }>(
          'onegayi.vsidian._test.requestViewState', wsUri('lf.md').toString(), 0)
        return view?.paint?.toast
      })
      assert(!editorToast.visible || !editorToast.text.includes('T02'), '仅在目标设置页提示，编辑器不残留组件气泡')
    } finally {
      await vscode.commands.executeCommand('onegayi.vsidian._test.addonSettingsCloseArea')
      await vscode.commands.executeCommand('onegayi.vsidian._test.closeSettingsPage')
      await closeEditor('lf.md')
    }
  }],

  ['附加组件 T02：停用偏好持久层写入（重启语义由单测钉住）（#351）', async () => {
    await ensureEnabled()
    await vscode.commands.executeCommand('onegayi.vsidian._test.addonSetEnabled', { addonId: ADDON_ID, enabled: false })
    await poll('停用生效', async () => {
      const status = (await vscode.commands.executeCommand('onegayi.vsidian._test.addonRuntimeStatus', { addonId: ADDON_ID })) as
        | { enabled: boolean } | null
      return status?.enabled === false ? status : undefined
    })
    // 偏好写入用户默认层（globalState）——「用户关闭选择持久保留」的落盘面；
    // 重启后新 runtime 读同层不再 enable 的语义由 addonRuntime.test.ts 的
    // 「同 store 新实例」用例钉住（真重启不在集成用例能力内，如实声明）
    const preferences = (await vscode.commands.executeCommand('onegayi.vsidian._test.addonPreferences')) as
      | { user: Record<string, boolean>; workspace: Record<string, boolean> | null }
    assert(preferences.user[ADDON_ID] === false, `停用偏好应写入用户默认层，实际 ${JSON.stringify(preferences)}`)

    // 恢复启用（不留污染给后续用例）
    await vscode.commands.executeCommand('onegayi.vsidian._test.addonSetEnabled', { addonId: ADDON_ID, enabled: true })
    await poll('恢复启用', async () => {
      const status = (await vscode.commands.executeCommand('onegayi.vsidian._test.addonRuntimeStatus', { addonId: ADDON_ID })) as
        | { runState: string } | null
      return status?.runState === 'enabled' ? status : undefined
    })
    await closeEditor('lf.md')
    console.log('[#351] 停用偏好持久层写入通过（重启语义见 addonRuntime.test.ts）')
  }],
]
