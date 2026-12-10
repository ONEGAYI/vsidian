import assert from 'node:assert/strict'
import * as vscode from 'vscode'
import type { RetentionBudgetConfig, RetentionBudgetStats, RetentionPanelSnapshot } from '../../../src/host/panelRetentionBudget'
import type { HostToWebview, WebviewToHost } from '../../../src/shared/protocol'
import {
  TAB_RETENTION_ENABLED_KEY,
  TAB_RETENTION_TTL_MINUTES_KEY,
  TAB_RETENTION_MAX_PANELS_KEY,
  TAB_RETENTION_MAX_MEMORY_MB_KEY,
} from '../../../src/shared/settings'

const VIEW_TYPE = 'onegayi.vsidian.editor'
const MIB = 1024 * 1024
type PanelState = { sessionId: string; ready: boolean; readyCount: number }
type ViewState = Extract<WebviewToHost, { kind: 'view.state' }>
type RefEmbedState = NonNullable<ViewState['readingEmbed']>[number] & {
  livePortId?: string | null
  liveSuspended?: boolean
  liveTextLen?: number
}

const test = <T = unknown>(command: string, ...args: unknown[]): Thenable<T> =>
  vscode.commands.executeCommand<T>(`onegayi.vsidian._test.${command}`, ...args)
const stats = () => test<RetentionBudgetStats>('retentionBudgetStats')
const override = (value: Partial<RetentionBudgetConfig> | null) => test('setRetentionBudgetOverride', value)

async function poll<T>(label: string, read: () => Promise<T | undefined>): Promise<T> {
  const deadline = Date.now() + 20_000
  do {
    const value = await read()
    if (value !== undefined) return value
    await new Promise((resolve) => setTimeout(resolve, 50))
  } while (Date.now() < deadline)
  throw new Error(`等待超时：${label}`)
}

async function fixture(name: string, text: string): Promise<vscode.Uri> {
  const uri = vscode.Uri.joinPath(vscode.workspace.workspaceFolders![0]!.uri, `retention-${name}`)
  await vscode.workspace.fs.writeFile(uri, Buffer.from(text))
  return uri
}

async function panelState(uri: vscode.Uri): Promise<PanelState | undefined> {
  return (await test<{ panels: PanelState[] }>('getSessionState', uri.toString())).panels[0]
}

async function openReady(uri: vscode.Uri): Promise<PanelState> {
  // 1.82.3 下先等当前真实面板的 ready/可见，再打开下一张 custom tab。
  await vscode.commands.executeCommand('vscode.openWith', uri, VIEW_TYPE, { preview: false })
  return poll(`${uri.path} 会话就绪`, async () => {
    const active = vscode.window.tabGroups.activeTabGroup.activeTab?.input
    const panel = await panelState(uri)
    if (active instanceof vscode.TabInputCustom && active.uri.toString() === uri.toString() && panel?.ready) return panel
  })
}

async function showNative(uri: vscode.Uri): Promise<void> {
  await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(uri), { preview: false })
}

function waitRetention(uri: vscode.Uri, panel: PanelState, state: RetentionPanelSnapshot['state'], deferred = false) {
  return poll(`${uri.path} ${state}（暂缓=${deferred}）`, async () => {
    const entry = (await stats()).panels.find((entry) => entry.id === `${uri.toString()}::${panel.sessionId}`)
    if (entry?.state === state && entry.deferredHibernate === deferred) return entry
  })
}

function waitView(uri: vscode.Uri, match: (state: ViewState) => boolean, stage = '页面已呈现') {
  return poll(`${uri.path} ${stage}`, async () => {
    const state = await test<ViewState | undefined>('requestViewState', uri.toString())
    if (state && match(state)) return state
  })
}

async function replaceText(doc: vscode.TextDocument, next: string): Promise<void> {
  const edit = new vscode.WorkspaceEdit()
  edit.replace(doc.uri, new vscode.Range(doc.positionAt(0), doc.positionAt(doc.getText().length)), next)
  assert.equal(await vscode.workspace.applyEdit(edit), true)
}

export const tabRetentionCases: Array<[string, () => Promise<void>]> = [
  ['后台标签页保活：默认开启零重载，关闭后即休眠且重显恢复正文和选区', async () => {
    const text = '# 默认保活与休眠\n\n恢复选区时正文也应可见。\n'
    const note = await fixture('default.md', text)
    const native = await fixture('default.txt', '原生文本标签')
    assert.deepEqual((await stats()).config, {
      enabled: true, ttlMs: 30 * 60_000, maxRetainedPanels: 8, maxRetainedBytes: 96 * MIB,
    })
    const first = await openReady(note)
    assert.equal(first.readyCount, 1)
    await test('postToPanel', note.toString(), { kind: 'view.locate', offset: 8, head: 11 })
    const hasSelection = (v: ViewState) => v.viewMode === 'live' && v.text === text &&
      v.selectionOffset === 8 && v.selectionHead === 11 && v.paint?.textVisible === true
    await waitView(note, hasSelection)

    await showNative(native)
    await waitRetention(note, first, 'retained')
    assert.deepEqual(await panelState(note), first)
    assert.deepEqual(await openReady(note), first, '默认开启下切回不应重建页面')
    await waitView(note, hasSelection)

    await test('setSettings', { [TAB_RETENTION_ENABLED_KEY]: false })
    await showNative(native)
    await waitRetention(note, first, 'hibernated')
    assert.deepEqual(await panelState(note), { ...first, ready: false })
    assert.equal((await stats()).totalRetainedBytes, 0)

    assert.deepEqual(await openReady(note), { ...first, readyCount: 2 })
    await waitView(note, hasSelection)
  }],

  ['后台标签页保活：热开零重载、TTL 休眠、唤醒同步外部修改、热关立即休眠', async () => {
    const text = '# 后台阅读\n\n保活前后的阅读内容。\n'
    const note = await fixture('ttl.md', text)
    const native = await fixture('ttl.txt', '保持在同一标签组')
    await test('setSettings', { [TAB_RETENTION_ENABLED_KEY]: true, [TAB_RETENTION_TTL_MINUTES_KEY]: 2 })
    assert.equal((await stats()).config.ttlMs, 120_000)
    const first = await openReady(note)
    assert.equal(first.readyCount, 1)
    await vscode.commands.executeCommand('onegayi.vsidian.mode.toReading', note)
    const isReading = (expected: string) => (v: ViewState) => v.viewMode === 'reading' &&
      v.text === expected && (v.readingMountedBlocks ?? 0) > 0
    await waitView(note, isReading(text))

    await showNative(native)
    await waitRetention(note, first, 'retained')
    assert.deepEqual(await panelState(note), first)
    assert.deepEqual(await openReady(note), first)
    await waitView(note, isReading(text))
    assert.deepEqual(await panelState(note), first, '重新绘制后也没有额外 ready')

    await override({ ttlMs: 800 })
    await showNative(native)
    const retained = await waitRetention(note, first, 'retained')
    await waitRetention(note, first, 'hibernated')
    assert.ok(Date.now() - retained.hiddenAt! >= 800, '未提前休眠')
    assert.deepEqual(await panelState(note), { ...first, ready: false })
    const document = await vscode.workspace.openTextDocument(note)
    const latest = `${text}\n后台写入的最后一段。\n`
    await replaceText(document, latest)
    assert.equal(document.getText(), latest)

    await override(null)
    const woke = await openReady(note)
    assert.deepEqual(woke, { ...first, readyCount: 2 })
    await waitView(note, isReading(latest))
    assert.equal(await document.save(), true)
    await showNative(native)
    await waitRetention(note, woke, 'retained')
    await test('setSettings', { [TAB_RETENTION_ENABLED_KEY]: false })
    await waitRetention(note, woke, 'hibernated')
    assert.deepEqual(await panelState(note), { ...woke, ready: false })
  }],

  ['后台标签页保活：数量 LRU、内存淘汰、引用冲突保护与恢复后补休眠', async () => {
    const a = await fixture('lru-a.md', '# 较早隐藏的标签\n\n![[retention-ref-target]]\n')
    const b = await fixture('lru-b.md', '# 较晚隐藏的标签\n\n保留最近使用的后台页。\n')
    const target = await fixture('ref-target.md', '# 引用目标\n\n原始段落。\n')
    const native = await fixture('lru.txt', '切走第二张标签')
    await test('setSettings', { [TAB_RETENTION_ENABLED_KEY]: true, [TAB_RETENTION_TTL_MINUTES_KEY]: 0,
      [TAB_RETENTION_MAX_PANELS_KEY]: 1, [TAB_RETENTION_MAX_MEMORY_MB_KEY]: 8 })
    assert.deepEqual((await stats()).config, { enabled: true, ttlMs: 0, maxRetainedPanels: 1, maxRetainedBytes: 8 * MIB })

    const firstA = await openReady(a)
    const firstB = await openReady(b)
    await waitRetention(a, firstA, 'retained')
    await showNative(native)
    await waitRetention(a, firstA, 'hibernated')
    const retainedB = await waitRetention(b, firstB, 'retained')
    assert.deepEqual(await panelState(a), { ...firstA, ready: false })
    assert.deepEqual(await panelState(b), firstB)
    assert.equal((await stats()).totalRetainedBytes, retainedB.estimatedBytes)

    await override({ maxRetainedBytes: retainedB.estimatedBytes - 1 })
    await waitRetention(b, firstB, 'hibernated')
    assert.equal((await stats()).totalRetainedBytes, 0)
    await override(null)

    const wokeA = await openReady(a)
    assert.deepEqual(wokeA, { ...firstA, readyCount: 2 })
    const cardOf = (v: ViewState): RefEmbedState | undefined => v.readingEmbed?.find((c) => c.inner === 'retention-ref-target')
    const bound = await waitView(a, (v) => cardOf(v)?.liveBound === true)
    const port = cardOf(bound)!.livePortId!
    const targetDoc = await vscode.workspace.openTextDocument(target)
    const baseVersion = targetDoc.version
    const externalText = '# 引用目标\n\n并发替换了原始段落。\n'
    const localInput = '未确认引用输入'
    await replaceText(targetDoc, externalText)
    await test('postToPanel', a.toString(), { kind: 'embed.test.portWrite', portId: port, fsPath: target.fsPath,
      seq: 9101, baseVersion, offset: '# 引用目标\n\n'.length, length: '原始段落'.length, text: localInput })
    // 直接注入没有对应的 Live 在途事务：确认真实宿主已暂停，再按重握手协议同步状态。
    await poll('引用目标宿主暂停并留存输入', async () => {
      const state = await test<{ suspended?: boolean; fragments?: string[] }>('getConflictState', target.toString())
      return state?.suspended === true && state.fragments?.includes(localInput) ? state : undefined
    })
    await test('postToPanel', a.toString(), {
      kind: 'refEdit.push', portId: port, fsPath: target.fsPath,
      message: { kind: 'session.suspended', version: targetDoc.version, reason: 'conflict' },
    } satisfies HostToWebview)
    await waitView(a, (v) => cardOf(v)?.liveSuspended === true)
    assert.equal(targetDoc.getText(), externalText)

    await showNative(native)
    const retainedA = await waitRetention(a, wokeA, 'retained')
    assert.ok(retainedA.estimatedBytes > MIB, '活跃引用端口计入估算')
    await test('setSettings', { [TAB_RETENTION_ENABLED_KEY]: false })
    await waitRetention(a, wokeA, 'retained', true)
    assert.deepEqual(await panelState(a), wokeA)
    assert.equal(await test('hibernatePanel', a.toString()), false, '手动休眠也不能绕过保护')

    assert.equal(await test('resumePanel', target.toString()), true)
    await waitRetention(a, wokeA, 'hibernated')
    assert.deepEqual(await panelState(a), { ...wokeA, ready: false })
    assert.ok(!(await test<{ portIds: string[] }>('refPortStats')).portIds.includes(port))
    assert.deepEqual(await openReady(a), { ...wokeA, readyCount: 3 })
    await waitView(a, (v) => {
      const card = cardOf(v)
      return card?.liveBound === true && card.livePortId !== port && card.liveSuspended === false &&
        card.liveTextLen === externalText.length
    })
    assert.equal(await targetDoc.save(), true)
  }],

  ['后台标签页保活：真实设置收紧已入池的数量与内存，按 LRU 淘汰', async () => {
    const body = ('保活内存'.repeat(84) + '\n').repeat(840)
    const a = await fixture('settings-old.md', '# 排在最旧\n')
    const b = await fixture('settings-first-large.md', '# 第一篇大文档\n\n' + body)
    const c = await fixture('settings-second-large.md', '# 第二篇大文档\n\n' + body)
    const native = await fixture('settings.txt', '同组切换')
    const set = async (values: Record<string, boolean | number>) =>
      assert.equal((await test<{ ok: boolean }>('setSettings', values)).ok, true)
    await set({ [TAB_RETENTION_ENABLED_KEY]: true, [TAB_RETENTION_TTL_MINUTES_KEY]: 0,
      [TAB_RETENTION_MAX_PANELS_KEY]: 4, [TAB_RETENTION_MAX_MEMORY_MB_KEY]: 24 })
    const first = await openReady(a)
    const second = await openReady(b)
    await showNative(native)
    await waitRetention(a, first, 'retained')
    const before = await waitRetention(b, second, 'retained')
    await set({ [TAB_RETENTION_MAX_PANELS_KEY]: 1 })
    assert.equal((await stats()).config.maxRetainedPanels, 1)
    await waitRetention(a, first, 'hibernated')
    await waitRetention(b, second, 'retained')

    await set({ [TAB_RETENTION_MAX_PANELS_KEY]: 4 })
    const third = await openReady(c)
    await showNative(native)
    const newest = await waitRetention(c, third, 'retained')
    assert.ok(newest.estimatedBytes < 8 * MIB && before.estimatedBytes + newest.estimatedBytes > 8 * MIB)
    await set({ [TAB_RETENTION_MAX_MEMORY_MB_KEY]: 8 })
    assert.equal((await stats()).config.maxRetainedBytes, 8 * MIB)
    await waitRetention(b, second, 'hibernated')
    await waitRetention(c, third, 'retained')
    assert.equal((await stats()).totalRetainedBytes, newest.estimatedBytes)
  }],

  ['后台标签页保活：休眠期间磁盘外改，唤醒绘制最新正文', async () => {
    const original = '# 初始正文\n\n磁盘中尚未更新。\n'
    const latest = '# 磁盘已更新\n\n这段由外部写入。\n'
    const note = await fixture('disk.md', original)
    const native = await fixture('disk.txt', '同组切换')
    await test('setSettings', { [TAB_RETENTION_ENABLED_KEY]: false })
    const first = await openReady(note)
    await waitView(note, (v) => v.text === original && v.paint?.textVisible === true)
    const doc = await vscode.workspace.openTextDocument(note)
    await showNative(native)
    await waitRetention(note, first, 'hibernated')
    assert.equal(doc.isDirty, false)
    await vscode.workspace.fs.writeFile(note, Buffer.from(latest))
    await poll('文件监听同步磁盘变化', async () => doc.getText() === latest ? true : undefined)
    assert.deepEqual(await panelState(note), { ...first, ready: false })
    assert.deepEqual(await openReady(note), { ...first, readyCount: 2 })
    await waitView(note, (v) => v.text === latest && v.paint?.textVisible === true)
    assert.equal(doc.isDirty, false)
  }],

  ['后台标签页保活：PDF 样式回包在途保护已隐藏的来源页，捕获完成后补休眠', async () => {
    const text = '# 选区导出\n\n选中的 PDF 正文。\n\n留在选区外。\n'
    const note = await fixture('pdf-style.md', text)
    const native = await fixture('pdf-style.txt', '再切换一次以确认来源页隐藏')
    await test('setSettings', { [TAB_RETENTION_ENABLED_KEY]: false })
    const first = await openReady(note)
    const from = text.indexOf('选中的')
    const to = text.indexOf('\n', from)
    await test('postToPanel', note.toString(), { kind: 'sync.test.setSelection', ranges: [{ anchor: from, head: to }] })
    await waitView(note, (v) => v.selectionOffset === from && v.selectionHead === to)
    await test('pdfStyleReplyGate', 'arm')
    try {
      assert.equal(await vscode.commands.executeCommand('onegayi.vsidian.pdfExport.selection'), true)
      await showNative(native)
      await poll('收到真实编辑器样式快照', async () => await test<boolean>('pdfStyleReplyGate', 'pending') ? true : undefined)
      await waitRetention(note, first, 'retained', true)
      assert.deepEqual(await panelState(note), first)
      await test('pdfStyleReplyGate', 'release')
      await waitRetention(note, first, 'hibernated')
      const modal = await poll('PDF 模态完成固定输入捕获', async () => {
        const info = await test<{ open: boolean; docName: string; capturedVersion: number; fragmentCount: number }>('getPdfExportModalState')
        if (info.open && info.docName === 'retention-pdf-style.md' && info.capturedVersion > 0) return info
      })
      assert.equal(modal.fragmentCount, 1)
    } finally {
      await test('pdfStyleReplyGate', 'release')
    }
  }],

  ['后台标签页保活：连续快速隐藏和重显不误休眠，重建后正文、视口和选区不漂移', async () => {
    const lines = Array.from({ length: 260 }, (_, i) => `段落 ${i + 1}：用于观察切页后的滚动位置。`)
    const text = lines.join('\n\n') + '\n'
    const note = await fixture('rapid.md', text)
    const native = await fixture('rapid.txt', '同组快速切页')
    await test('setSettings', { [TAB_RETENTION_ENABLED_KEY]: false })
    const first = await openReady(note)
    const from = text.indexOf(lines[126])
    const to = from + 7
    const hasSelection = (v: ViewState): boolean => v.viewMode === 'live' && v.text === text &&
      v.selectionOffset === from && v.selectionHead === to
    await waitView(note, (v) => v.text === text && v.paint?.textVisible === true, '初次全文绘制')
    await test('postToPanel', note.toString(), { kind: 'view.locate', offset: from, head: to })
    await waitView(note, hasSelection, '基线选区')
    // 把视口移离选区所在的第 253 行；仅恢复光标或跳转意图不能满足后续断言。
    // textVisible 只采样前 8 个渲染行；深滚使用屏幕中心的实际坐标反查源行。
    await test('postToPanel', note.toString(), { kind: 'viewport.test.position', scrollNearLine: 313 })
    let previousCenter: number | undefined
    const before = await waitView(note, (v) => {
      const center = v.liveViewportCenterLine
      const stable = center === previousCenter
      previousCenter = center
      return hasSelection(v) && stable && center !== undefined && center >= 283 && center <= 343
    }, '远离选区的基线视口稳定')

    for (let i = 0; i < 4; i++) {
      await test('hibernateAckGate', 'arm', note.toString())
      try {
        await showNative(native)
        await waitRetention(note, first, 'retained', true)
        await poll('旧页空闲 ACK 已到宿主并挂起', async () =>
          await test<boolean>('hibernateAckGate', 'pending') ? true : undefined)
        assert.deepEqual(await openReady(note), first, `第 ${i + 1} 次重显未重建`)
        await waitRetention(note, first, 'visible')
      } finally {
        await test('hibernateAckGate', 'release')
      }
      assert.deepEqual(await panelState(note), first, `第 ${i + 1} 次放行已作废的 ACK 后未重建`)
    }
    await test('postToPanel', note.toString(), { kind: 'viewport.test.position' })
    const restored = (v: ViewState): boolean => hasSelection(v) &&
      v.liveViewportCenterLine === before.liveViewportCenterLine
    const afterRapid = await waitView(note, restored, '连续切页后视口与选区恢复')
    assert.deepEqual(await panelState(note), first)

    await showNative(native)
    await waitRetention(note, first, 'hibernated')
    assert.deepEqual(await openReady(note), { ...first, readyCount: first.readyCount + 1 })
    await test('postToPanel', note.toString(), { kind: 'viewport.test.position' })
    const afterSleep = await waitView(note, restored, '休眠重建后视口与选区恢复')
    assert.deepEqual(await panelState(note), { ...first, readyCount: first.readyCount + 1 })
    console.log(`[保活] 中心源行：${before.liveViewportCenterLine} → ${afterRapid.liveViewportCenterLine} → ${afterSleep.liveViewportCenterLine}；选区：${from}–${to}`)
  }],

  ['后台标签页保活：未保存的 YAML 草稿阻止休眠，重显保留，放弃后恢复休眠', async () => {
    const original = '---\ntitle: before\n---\n\n正文。\n'
    const note = await fixture('fm-draft.md', original)
    const native = await fixture('fm-draft.txt', '切到同组原生标签')
    const setRetention = async (enabled: boolean) => {
      const result = await test<{ ok: boolean }>('setSettings', {
        [TAB_RETENTION_ENABLED_KEY]: enabled, [TAB_RETENTION_TTL_MINUTES_KEY]: 0,
      })
      assert.equal(result.ok, true)
    }
    const fmAction = (action: Extract<HostToWebview, { kind: 'fm.test.click' }>['action'], text?: string) =>
      test('postToPanel', note.toString(), { kind: 'fm.test.click', action, text })

    await setRetention(true)
    const first = await openReady(note)
    const doc = await vscode.workspace.openTextDocument(note)
    await waitView(note, (v) => v.viewMode === 'live' && v.paint?.fm?.editCount === 1, '属性卡片已绘制')
    await fmAction('edit-button')
    await waitView(note, (v) => v.paint?.fm?.popoverVisible === true, 'YAML 浮层已绘制')
    await fmAction('popover-set-source', 'title: retained')
    const draftVisible = (v: ViewState) => v.fmPopoverOpen === true &&
      v.paint?.fm?.popoverVisible === true && v.paint.fm.popoverSource === 'title: retained'
    await waitView(note, draftVisible, '草稿已绘制')
    assert.equal(doc.getText(), original)
    assert.equal(doc.isDirty, false)

    await showNative(native)
    await waitRetention(note, first, 'retained')
    await setRetention(false)
    await waitRetention(note, first, 'retained', true)
    assert.equal(await test('hibernatePanel', note.toString()), false, '手动休眠也不能绕过草稿保护')

    assert.deepEqual(await openReady(note), first, '重显不重建页面')
    await waitView(note, draftVisible, '重显后仍绘制原浮层和草稿')
    assert.deepEqual(await panelState(note), first)
    assert.equal(doc.getText(), original)
    assert.equal(doc.isDirty, false)

    await fmAction('popover-close')
    await fmAction('popover-confirm-discard')
    await waitView(note, (v) => v.fmPopoverOpen === false, '已放弃草稿')
    await showNative(native)
    await waitRetention(note, first, 'hibernated')
    assert.deepEqual(await panelState(note), { ...first, ready: false })
    assert.equal(doc.getText(), original)
    assert.equal(doc.isDirty, false)
  }],
]
