// #808：公开组件 + 实际导出命令 + 独立宿主里的系统多选。只有保存位置使用项目临时目录钩子。
import assert from 'node:assert/strict'
import { copyFile, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import * as vscode from 'vscode'
import { extractPdfEvidence, exportFailFastError } from '../suite/pdfExportEvidence'

export async function runPdfProbe({ A, B, calls, control, dir, command, post, waitFor, results }) {
  const state = () => command('getPdfExportModalState')
  const enter = mode => vscode.commands.executeCommand('onegayi.vsidian.pdfExport.' + mode)
  const inject = (kind, args) => command('injectPdfExportModalMessage', { kind: 'pdfExportModal.' + kind, ...args })
  const until = (label, done) => waitFor(label, async () => {
    const info = await state()
    const err = exportFailFastError(info.batch ?? info)
    if (err) throw err
    return done(info) && info
  }, 60000)
  const evidence = async (name, file, markers, raw, absent = []) => {
    const out = path.join(dir, name + '.pdf')
    await copyFile(file, out)
    const { pages, pageCount } = await extractPdfEvidence(await readFile(out))
    results[name] = { pages, pageCount }
    console.log('[V18]', name, pages)
    const text = pages.join('').replace(/\s/g, '')
    for (const marker of markers) assert.ok(text.includes(marker), name + ' missing ' + marker)
    for (const marker of absent) assert.ok(!text.includes(marker), name + ' included ' + marker)
    assert.equal(text.split('./same.svg').length - 1, raw)
    return text
  }
  const [a, b] = await Promise.all([A, B].map(file => vscode.workspace.openTextDocument(vscode.Uri.file(file))))
  const chart = '~~~v00\n./same.svg\n~~~'
  const currentA = '# A-DRAFT\n\n  ' + chart + '\n\n![[../b/B]]\n'
  const currentB = '# B-DRAFT\n\n' + chart + '\n'
  const editBoth = async (first, second) => {
    const change = new vscode.WorkspaceEdit()
    for (const [doc, text] of [[a, first], [b, second]]) {
      change.replace(doc.uri, new vscode.Range(doc.positionAt(0), doc.positionAt(doc.getText().length)), text)
    }
    assert.ok(await vscode.workspace.applyEdit(change))
    assert.ok(a.isDirty && b.isDirty)
  }
  // 删除两处对照图片，以下实物中 A-61 / B-93 只能来自组件围栏。
  await editBoth(currentA, currentB)
  const frozen = [a.version, b.version]
  assert.ok(await enter('currentDocument'))
  const preview = await until('缺权限的自动预览应不弹框并保留源码', info => info.preview.phase === 'ready')
  assert.equal(preview.preview.failures.length, 2)
  assert.ok(!calls.some(c => c.op === 'open'))
  await editBoth(currentA + '\nA-AFTER\n', currentB + '\nB-AFTER\n')
  const run = async (phase, extra = {}) => {
    const generation = (await state()).generation
    await inject('run', { params: { theme: 'dark', ...extra } })
    return until('单份 ' + phase, info => {
      if (info.generation <= generation) return false
      if (info.phase === 'awaiting-resources' && phase !== info.phase) throw Error(JSON.stringify(info.resourceIssues))
      return info.phase === phase
    })
  }
  for (const [i, name] of ['cancel', 'partial', 'denied'].entries()) {
    await waitFor('多选就绪', () => readFile(path.join(dir, 'request-' + i)).catch(() => null))
    if (i === 0) {
      const cancelled = await run('cancelled')
      assert.equal(cancelled.savedPath, undefined)
      assert.ok(!calls.some(c => c.op === 'open'))
      results.cancelled = true
      continue
    }
    const info = await run('awaiting-resources')
    assert.equal(info.resourceIssues.length, i)
    assert.ok(info.resourceIssues.every(issue => issue.kind === 'graphic' && issue.reason === 'source-preserved'))
    assert.ok(info.resourceIssues.some(issue => issue.item.includes('B.md:3')))
    await inject('resume')
    const done = await until('写入 ' + name, s => s.phase === 'done')
    await evidence(name, done.savedPath, i === 1 ? ['A-61'] : [], i, i === 1 ? ['B-93'] : ['A-61', 'B-93'])
    results[name].issues = info.resourceIssues
    if (i === 1) {
      const painted = await until('仅本次许可的输出已绘制', s => s.preview.generation > preview.preview.generation &&
        s.lastPaint?.previewArtifactGeneration === s.preview.generation && s.lastPaint.previewPdf?.nonWhiteRatio > 0)
      await inject('get')
      const cleared = await until('重挂不复用临时许可，释放已绘画布', s => !s.preview.byteLength &&
        s.lastPaint?.previewCanvasCount === 0 && s.lastPaint?.previewBlobUrlsAlive === 0)
      assert.equal(cleared.lastHtml, undefined)
      assert.equal(cleared.lastSnapshot, undefined)
      results.partial.preview = { before: painted.lastPaint.previewCanvasCount, after: cleared.lastPaint.previewCanvasCount }
    }
  }
  assert.deepEqual(await command('permissions'), [])

  control.restricted = false
  const start = calls.length
  const done = await run('done')
  await evidence('current', done.savedPath, ['A-DRAFT', 'B-DRAFT', 'A-61', 'B-93'], 0, ['AFTER'])
  await writeFile(path.join(dir, 'current.png'), Buffer.from(done.lastSnapshot, 'base64'))
  const actual = calls.slice(start).filter(c => c.op === 'convert')
  assert.deepEqual(actual.map(c => c.note), [a.uri.fsPath, b.uri.fsPath])
  assert.deepEqual(actual.map(c => c.location.version), frozen)
  assert.ok(actual.every(c => c.format === 'svg' && c.theme === 'dark' && c.location.purpose === 'pdf'))
  assert.equal(done.preview.lastExportReused, false)

  control.hold = true
  const before = calls.length
  await inject('run')
  await waitFor('图形执行中', () => calls.slice(before).some(c => c.op === 'convert'))
  await inject('cancel')
  const stopped = await until('取消图形生成', s => s.phase === 'cancelled')
  assert.equal(stopped.savedPath, undefined)
  await waitFor('终止信号', () => calls.slice(before).some(c => c.op === 'aborted'))
  control.hold = false
  await vscode.commands.executeCommand('workbench.action.closeActiveEditor')
  await until('关闭导出页', s => !s.open)
  // 编辑过的嵌入 B 可能被 VS Code 延后打开。先等其建页，再确定选区来自当前活动的 A。
  const activate = async doc => {
    await vscode.commands.executeCommand('vscode.openWith', doc.uri, 'onegayi.vsidian.editor')
    await waitFor('激活 ' + doc.uri.fsPath, async () =>
      (await command('requestViewState', doc.uri.toString()))?.viewMode === 'live' &&
      vscode.window.tabGroups.activeTabGroup.activeTab?.input?.uri?.fsPath === doc.uri.fsPath)
  }
  await activate(b)
  await activate(a)

  const ranges = [chart, 'A-AFTER'].map(needle => {
    const anchor = a.getText().replace(/\r\n/g, '\n').indexOf(needle)
    assert.ok(anchor >= 0)
    return { anchor, head: anchor + needle.length }
  })
  await post({ kind: 'sync.test.setSelection', ranges })
  await waitFor('多选区就绪', async () => {
    const view = await command('requestViewState', a.uri.toString())
    return view?.selectionHead === ranges[0].head && view.selectionOffset === ranges[0].anchor &&
      vscode.window.tabGroups.activeTabGroup.activeTab?.input?.uri?.fsPath === a.uri.fsPath
  })
  assert.ok(await enter('selection'))
  await until('选区预览', s => s.fragmentCount === 2 && s.preview.phase === 'ready')
  const selected = await run('done', { theme: 'follow' })
  assert.equal(selected.preview.lastExportReused, false)
  await evidence('selection', selected.savedPath, ['A-61', 'A-AFTER'], 0, ['DRAFT', 'B-93'])
  // 选区从第一个 ~ 开始；图片在片段起点，转换器收到的仍是原文行首。
  assert.equal(calls.filter(c => c.op === 'convert').at(-1).location.from, ranges[0].anchor - 2)

  const list = async (mode, paths) => {
    await enter(mode)
    await inject('batch.addFiles', { paths: paths.map(file => file.replaceAll('\\', '/')) })
    await until(mode + ' 清单', s => s.batch?.items.length === 2)
  }
  await list('batch', [A, B])
  await inject('batch.run')
  await until('批量输出路径', s => s.batch.phase === 'confirm')
  const batchStart = calls.length
  await inject('batch.confirm', { params: { theme: 'light' } })
  const batch = (await until('批量', s => s.batch.phase === 'done')).batch
  assert.deepEqual(batch.results.map(row => row.status), ['success', 'success'])
  const operations = calls.slice(batchStart).filter(c => ['preflight', 'convert', 'open', 'closed'].includes(c.op))
  assert.deepEqual(operations.map(c => c.op), ['preflight', 'preflight', 'preflight', 'open', 'convert', 'convert', 'convert', 'closed'])
  assert.ok(operations.filter(c => c.op === 'convert').every(c => c.theme === 'light'))
  await evidence('batch-A', batch.results[0].targetPath, ['A-61', 'B-93', 'A-AFTER', 'B-AFTER'], 0)
  await evidence('batch-B', batch.results[1].targetPath, ['B-93', 'B-AFTER'], 0, ['A-61'])

  await editBoth(currentA, currentB + '\n~~~v00\nASYNC-FAIL\n~~~\n\n~~~v00\nBAD-SVG\n~~~\n')
  await inject('batch.cancel')
  await inject('batch.run')
  await until('带降级的批次输出路径', s => s.batch.phase === 'confirm')
  await inject('batch.confirm', { params: { theme: 'light' } })
  await until('首份文件降级', s => s.batch.phase === 'awaiting-resources')
  await inject('batch.resume', { all: true })
  const warned = await until('继续全部后逐份保留警告', s => s.batch.phase === 'done' && s.lastPaint?.issueItems?.length === 4)
  assert.match(warned.lastPaint.batchSummaryText, /4 条警告|Warnings: 4/)
  results.batchWarningSummary = warned.lastPaint.batchSummaryText
  results.batchWarnings = warned.batch.results.map(row => row.resourceIssues)
  for (const row of warned.batch.results) {
    assert.equal(row.status, 'success')
    assert.equal(row.resourceIssues.length, 2)
    assert.ok(row.resourceIssues.some(issue => issue.item.includes('B.md:7') && issue.item.includes('rejected fixture')))
    assert.ok(row.resourceIssues.some(issue => issue.item.includes('B.md:11') && issue.reason === 'load-failed'))
  }

  await list('merge', [B, A])
  await inject('merge.run', { params: { theme: 'light', bookmarksEnabled: true }, pageBreak: true })
  const issues = (await until('合并降级', s => s.batch.phase === 'awaiting-resources')).batch.resourceIssues
  assert.equal(issues.filter(i => i.item.includes('rejected fixture')).length, 2)
  assert.equal(issues.filter(i => i.reason === 'load-failed').length, 2)
  await inject('batch.resume', { all: true })
  const merged = (await until('合并', s => s.batch.phase === 'done')).batch
  const text = await evidence('merged', merged.savedPath, ['A-61', 'B-93', 'ASYNC-FAIL', 'BAD-SVG'], 0)
  assert.equal(text.split('B-93').length - 1, 2)
  assert.ok(text.indexOf('B-93') < text.indexOf('A-61'))
  assert.equal(results.merged.pageCount, 2)
  assert.equal(merged.bookmarks.written, true)
  results.merged.issues = issues
  results.merged.bookmarks = merged.bookmarks
  assert.ok(a.isDirty && b.isDirty)
  for (const file of [A, B]) assert.ok((await readFile(file, 'utf8')).includes('![control]'))
}
