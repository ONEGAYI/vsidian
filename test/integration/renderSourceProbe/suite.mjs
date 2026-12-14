// #790 V00：独立观察探针。校验样本与各观察面真实到达；缺少来源、资产串用
// 等待修复的现象只写入报告，不能变成要求旧缺陷一直存在的回归断言。
import assert from 'node:assert/strict'
import { readFile, writeFile, copyFile, mkdir, rmdir, unlink, readdir } from 'node:fs/promises'
import path from 'node:path'
import * as vscode from 'vscode'
import { createMarkdownExportDirectoryRunner, createMarkdownExportRunner } from '../../../src/host/markdownExport/engine'
import { AddonExportConverterService } from '../../../src/host/addons/addonExportConverters'
import { extractPdfEvidence, exportFailFastError } from '../suite/pdfExportEvidence'
import { withClipboardLock } from '../suite/clipboardLock'
import { runPdfProbe } from './pdfProbe.mjs'

const dir = process.env.V00_DIR
const references = process.env.V04_REFERENCES === '1'
const aliases = process.env.V10_ALIASES === '1'
const dependencies = process.env.V14_DEPENDENCIES === '1'
const preflight = process.env.V16_PREFLIGHT === '1'
const markdownBatch = process.env.V17_MARKDOWN === '1'
const vaultRoot = path.join(dir, 'vault')
const A = path.join(vaultRoot, 'a', 'A.md')
const B = path.join(vaultRoot, 'b', 'B.md')
const uri = vscode.Uri.file(A)
const command = (name, ...args) => vscode.commands.executeCommand('onegayi.vsidian._test.' + name, ...args)
const post = message => command('postToPanel', uri.toString(), message)

async function waitFor(label, check, timeout = 30000) {
  const end = Date.now() + timeout
  while (Date.now() < end) {
    const value = await check()
    if (value) return value
    await new Promise(resolve => setTimeout(resolve, 150))
  }
  throw new Error('等待超时：' + label)
}

async function markdown(root) {
  const converters = new AddonExportConverterService()
  const calls = []
  // 仅在隔离样例中按引擎给的 notePath 选取已知对照图，不解析或读取任意输入路径。
  const fixtures = new Map([[A, 'a'], [B, 'b']])
  converters.registerAddonConverter('vsidian-test-fixture.source-probe', {
    id: 'v00', title: 'V00', kind: 'code-fence', languages: ['v00'], formats: ['svg'],
    createSession: () => ({
      async convert({ target, theme, format }) {
        const name = fixtures.get(path.normalize(target.notePath))
        assert.ok(name)
        assert.equal(target.source.trim(), './same.svg')
        calls.push({ name, theme, format, code: target.source })
        return { ok: true, bytes: await readFile(path.join(vaultRoot, name, 'same.svg')), format: 'svg', alt: 'probe-' + name }
      },
      dispose() {},
    }),
  })
  const services = { converters, resolveTheme: () => 'light' }
  const single = path.join(dir, 'single.md')
  await createMarkdownExportRunner(root, services)({ vaultRoot, source: A, destination: single })
  const singleText = await readFile(single, 'utf8')
  assert.equal(calls.length, 0)
  assert.equal(singleText.split('```v00').length - 1, 2)
  const destination = path.join(dir, 'markdown')
  await mkdir(destination)
  const result = await createMarkdownExportDirectoryRunner(root, services)({ vaultRoot, startAt: vaultRoot, destination })
  assert.equal(result.failed, 0)
  assert.equal(calls.length, 3)
  const output = {}
  for (const [file, name] of fixtures) {
    const folder = path.join(destination, name)
    const text = await readFile(path.join(folder, path.basename(file)), 'utf8')
    const assets = [...text.matchAll(/!\[probe-[ab]\]\(([^)]+)\)/g)].map(match => match[1])
    assert.equal(assets.length, name === 'a' ? 2 : 1)
    output[name] = { text, assets }
  }
  return { singleText, result, calls, output }
}

async function pdf() {
  await vscode.commands.executeCommand('onegayi.vsidian.pdfExport.currentDocument')
  const state = () => command('getPdfExportModalState')
  const snapshot = await waitFor('PDF 固定输入', async () => {
    const info = await state()
    return info.docName === 'A.md' && info.embedStats && info
  })
  assert.equal(snapshot.embedStats.embeds, 1)
  await command('injectPdfExportModalMessage', {
    kind: 'pdfExportModal.run', params: { paper: 'a4', orientation: 'portrait', marginMm: 18, scale: 1 },
  })
  const done = await waitFor('PDF 写入', async () => {
    const info = await state()
    const error = exportFailFastError(info)
    if (error) throw error
    if (info.phase === 'awaiting-resources') throw new Error(JSON.stringify(info.resourceIssues))
    return info.phase === 'done' && info.savedPath && info
  }, 120000)
  await copyFile(done.savedPath, path.join(dir, 'result.pdf'))
  await writeFile(path.join(dir, 'page.png'), Buffer.from(done.lastSnapshot, 'base64'))
  const { pages } = await extractPdfEvidence(await readFile(done.savedPath))
  assert.ok(pages.length > 0)
  assert.ok(pages.join('').includes('B-UNSAVED'))
  const payload = JSON.parse(done.lastHtml.match(/window\.__vsidianPdfExportInput = (.*);<\/script>/)[1])
  const inputs = payload.docs.map(({ fsPath, version }) => ({ file: path.relative(vaultRoot, fsPath), version }))
  return { version: done.capturedVersion, inputs, embeds: done.embedStats, pages }
}

// #807 走公开宿主命令、组件注册与真实目录发布；从产物链接反查每个围栏使用了哪份图片。
async function markdownPreflight(calls) {
  assert.equal(vscode.workspace.getConfiguration('files').get('simpleDialog.enable'), true)
  const results = []
  for (const index of [0, 1, 2]) {
    await waitFor('目录导出第 ' + index + ' 轮', () => readFile(path.join(dir, 'request-' + index)).catch(() => null))
    const start = calls.length
    const ok = await vscode.commands.executeCommand('onegayi.vsidian.markdownExport.workspace', uri)
    const output = path.join(dir, 'markdown-' + index)
    const round = calls.slice(start)
    const plans = round.filter(c => c.op === 'preflight')
    const converted = round.filter(c => c.op === 'converted')
    assert.equal(ok, index !== 0)
    assert.equal(plans.length, 3)
    assert.ok(plans.every(c => c.location.purpose === 'markdown' && c.location.from === 5 && c.code === './same.svg'))
    assert.equal(converted.length, [0, 1, 3][index])
    for (const c of converted) assert.ok(plans.some(plan =>
      plan.note === c.note && plan.code === c.code && plan.format === c.format && plan.theme === c.theme &&
      plan.location.from === c.location.from && plan.location.version === c.location.version))
    assert.equal(round.filter(c => c.op === 'closed').length, Number(ok))
    if (!ok) {
      assert.deepEqual(await readdir(output), [])
      results.push({ cancelled: true })
      continue
    }
    const notes = {}
    for (const name of ['A', 'B']) {
      const folder = path.join(output, name.toLowerCase())
      const text = await readFile(path.join(folder, name + '.md'), 'utf8')
      const images = []
      for (const match of text.matchAll(/!\[.*?\]\((assets\/[^)]+)\)/g)) {
        const svg = await readFile(path.join(folder, match[1]), 'utf8')
        images.push(svg.match(/A-61|B-93/)?.[0])
      }
      assert.deepEqual(images, [...(name === 'A' ? ['A-61'] : []), ...(index === 2 ? ['B-93'] : [])])
      assert.equal(text.split('```v00\n./same.svg\n```').length - 1, Number(index === 1))
      notes[name] = { text, images }
    }
    results.push({ notes })
  }
  assert.deepEqual(await command('permissions'), [])
  return results
}

// #804 同名的 A / B 分别验证目标、真实绘制与视口生命周期。
async function dependencyProbe(calls, observe, update) {
  const a = path.join(vaultRoot, 'a', 'same.svg')
  const b = path.join(vaultRoot, 'b', 'same.svg')
  const [originalA, originalB] = await Promise.all([readFile(a, 'utf8'), readFile(b, 'utf8')])
  const paint = (mode, ...colors) => v => v.mode === mode && colors.every(color =>
    v.marks?.some(m => m.mode === mode && m.color === color))
  const orange = 'rgb(223, 70, 9)'
  const blue = 'rgb(22, 76, 185)'
  const green = 'rgb(47, 148, 75)'
  const purple = 'rgb(140, 54, 170)'
  const changes = from => calls.slice(from).filter(c => c.op === 'dependency')
  const before = calls.length
  const released = new Set(calls.filter(c => c.op === 'release').map(c => c.id))
  await writeFile(b, originalB.replace('B-93', 'B-94'))
  await observe('changedB', paint('reading', orange, green))
  assert.ok(changes(before).every(c => !released.has(c.id)), '撤下别名时释放的旧挂载不得继续收到依赖通知')
  const affected = changes(before).filter(c => c.mode === 'reading')
  // 预挂载的内部阅读槽可能仍在视口外；只有可见的 B 实例重绘。
  assert.ok(affected.some(c => c.visible))
  for (const c of affected) {
    assert.equal(c.kind, 'changed')
    assert.ok(calls.some(r => r.op === 'mount' && r.id === c.id && r.name === 'B-93'))
    assert.equal(calls.slice(before).some(r => r.op === 'redraw' && r.id === c.id), c.visible)
  }
  await post({ kind: 'viewport.test.position', scrollNearLine: 1, scrollBiasPx: 240 })
  await observe('offscreen', v => v.readingAnchorStart > 8 && paint('reading', orange)(v))
  const away = calls.length
  await writeFile(a, originalA.replace('A-61', 'A-62'))
  const invalid = await waitFor('屏外标记过期', () => changes(away).find(c => c.mode === 'reading' && !c.visible))
  assert.equal(invalid.kind, 'changed')
  assert.ok(!calls.slice(away).some(c => c.id === invalid.id && c.op === 'redraw'))
  await post({ kind: 'viewport.test.position', scrollNearLine: 1 })
  await observe('restoredA', paint('reading', purple, green))
  assert.ok(changes(away).some(c => c.id === invalid.id && c.visible))
  assert.ok(calls.some(c => c.id === invalid.id && c.op === 'redraw' && c.name === 'A-62'))
  await unlink(a)
  await waitFor('依赖删除', () => changes(away).find(c => c.id === invalid.id && c.kind === 'deleted'))
  await observe('deletedA', v => !paint('reading', purple)(v) && paint('reading', green)(v))
  await mkdir(a)
  await waitFor('同名目录不是可读依赖', () => changes(away).find(c => c.id === invalid.id && c.kind === 'inaccessible'))
  await observe('inaccessibleA', v => !paint('reading', purple)(v) && paint('reading', green)(v))
  await rmdir(a)
  await writeFile(a, originalA)
  await observe('recreatedA', paint('reading', orange, green))
  await post({ kind: 'view.mode.set', mode: 'live' })
  await observe('beforeEditing', paint('live', orange, green))
  const current = calls.filter(c => c.op === 'mount' && c.mode === 'live' && c.name === 'A-61').at(-1)
  assert.ok(current)
  // 正文输入移动原围栏，不重挂、不丢失原订阅；依赖变化仍在同一挂载更新绘制。
  const doc = await vscode.workspace.openTextDocument(uri)
  const typing = calls.length
  for (const text of ['甲', '乙']) {
    await post({ kind: 'sync.test.edit', offset: 3, text })
    await waitFor('图前正文写回 ' + text, () => doc.getText().startsWith('# A' + text))
    await observe('typing' + text, paint('live', orange, green))
  }
  await writeFile(a, originalA.replace('A-61', 'A-62'))
  await observe('typingDependency', paint('live', purple, green))
  assert.ok(calls.slice(typing).some(c => c.op === 'redraw' && c.id === current.id && c.name === 'A-62'))
  assert.ok(!calls.slice(typing).some(c => c.op === 'mountStart' && c.mode === 'live' ||
    c.op === 'invalidated' && c.id === current.id))
  await post({ kind: 'viewport.test.position', cursorLine: 4 })
  await observe('editing', v => !paint('live', purple)(v) && paint('live', green)(v))
  await waitFor('源码显形释放旧实例', () => calls.find(c => c.op === 'invalidated' && c.id === current.id))
  const editing = calls.length
  const fileAt = doc.getText().indexOf('./same.svg')
  assert.ok(fileAt > 0)
  // 真实 CM6 编辑 → 权威版本更新。保留引用语义，不能靠无效路径阻止组件启动。
  for (let index = 1; index <= 2; index++) {
    await post({ kind: 'sync.test.edit', offset: fileAt, text: './' })
    await waitFor('围栏编辑写回第 ' + index + ' 笔', () => doc.getText().startsWith('./'.repeat(index + 1) + 'same.svg', fileAt))
  }
  assert.ok(await doc.save())
  await writeFile(a, originalA.replace('A-61', 'A-63'))
  await writeFile(b, originalB)
  await observe('editedDependency', v => paint('live', blue)(v) && !paint('live', purple)(v))
  const starts = from => calls.slice(from).filter(c => c.op === 'mountStart')
  assert.deepEqual(starts(editing), [], '围栏编辑中不能重挂隐藏阅读容器或启动新图')
  assert.ok(calls.slice(0, editing).some(c => c.op === 'invalidated' && c.id === invalid.id),
    '切离阅读时该挂载应已释放')
  assert.ok(!calls.slice(editing).some(c => c.id === current.id || (c.mode === 'live' && c.name === 'A-63')))
  await post({ kind: 'viewport.test.position', cursorLine: 1 })
  await observe('exitEditing', paint('live', purple, blue))
  assert.ok(calls.slice(editing).some(c => c.op === 'mount' && c.mode === 'live' && c.name === 'A-63'))
  assert.deepEqual(starts(editing).map(c => [c.mode, c.code]), [['live', './././same.svg']])
  const returning = calls.length
  await post({ kind: 'view.mode.set', mode: 'reading' })
  await observe('readingAgain', paint('reading', purple, blue))
  assert.deepEqual(starts(returning).filter(c => c.code === './././same.svg').map(c => c.mode), ['reading'])
  const anchor = doc.getText().indexOf('row 45\n')
  assert.ok(anchor > fileAt)
  await post({ kind: 'viewport.test.position', scrollNearLine: doc.positionAt(anchor).line + 1 })
  await observe('readingAway', v => v.mode === 'reading' && v.readingAnchorStart === anchor)
  await post({ kind: 'view.mode.set', mode: 'live' })
  await observe('liveAtAnchor', v => v.mode === 'live' && v.selectionHead === anchor)
  const awayAgain = calls.length
  await post({ kind: 'view.mode.set', mode: 'reading' })
  await observe('restoredAnchor', v => v.mode === 'reading' && v.readingAnchorStart === anchor)
  assert.ok(!starts(awayAgain).some(c => c.code === './././same.svg' && c.mode === 'reading'),
    '从远处切回阅读不应先绘制文首的旧图')
  await post({ kind: 'viewport.test.position', scrollNearLine: 1 })
  await observe('readingBack', paint('reading', purple, blue))
  await post({ kind: 'view.mode.set', mode: 'live' })
  await observe('liveBack', paint('live', purple, blue))
  const partitions = prefix => new Set(calls.filter(c => c.name?.startsWith(prefix)).map(c => c.partition))
  const keys = [partitions('A-'), partitions('B-')]
  assert.ok(keys.every(set => set.size === 1 && !set.has(undefined)))
  assert.notEqual([...keys[0]][0], [...keys[1]][0])
  const reopen = calls.length
  await vscode.commands.executeCommand('workbench.action.closeActiveEditor')
  await vscode.commands.executeCommand('vscode.openWith', uri, 'onegayi.vsidian.editor')
  // 夹具不持久化别名；重开后给新装载的提供者补发同一份配置。
  if (aliases) await update(['pic'])
  await observe('reopened', paint('live', purple, blue))
  for (const name of ['A-63', 'B-93']) {
    assert.ok(calls.slice(reopen).some(c => c.op === 'mount' && c.mode === 'live' && c.name === name))
    assert.equal(partitions(name.slice(0, 2)).size, 1)
  }
}

export async function run() {
  const host = vscode.extensions.getExtension('onegayi.vsidian')
  await host.activate()
  const { calls, control } = await vscode.extensions.getExtension('vsidian-test-fixture.source-probe').activate()
  const report = { version: host.packageJSON.version, vscode: vscode.version, node: process.version, calls }
  const views = report.views = {}
  const inspect = async () => {
    const v = await command('requestViewState', uri.toString())
    if (!v) return
    const marks = v.paint?.renderers?.containers.filter(c => c.width > 0 &&
      (aliases || c.language === 'v00'))
    return {
      mode: v.viewMode, marks, graphic: v.paint?.graphic, readingAnchorStart: v.readingAnchorStart,
      selectionHead: v.selectionHead,
      ...(aliases && { builtin: v.paint?.renderers?.builtinSvg, cards: v.paint?.code?.labels,
        cardVisible: v.paint?.code?.visible }),
      embeds: v.readingEmbed.map(({ rootHost, internalMode, state, note, liveBound, textLen }) =>
        ({ rootHost, internalMode, state, note, liveBound, textLen })),
      images: v.imageProbe.map(img => ({
        path: img.src?.split('?')[0].split('/').slice(-2).join('/'), width: img.naturalWidth,
      })),
      hover: v.hoverPreview?.note, hoverPaint: v.paint?.hoverPopup,
    }
  }
  const observe = async (key, accept) => {
    views[key] = await waitFor(key, async () => {
      const v = report.last = await inspect()
      return v && accept(v) && v
    })
    console.log('[V00]', key, JSON.stringify(views[key]))
  }
  const update = async list => {
    const next = await waitFor('组件就绪', () => control.update)
    const before = calls.length
    next(list)
    const result = await waitFor('组件更新别名', () => calls.slice(before).find(c => c.op === 'aliases'))
    assert.equal(result.accepted, true)
  }
  try {
    if (!references) {
      report.markdown = await markdown(host.extensionPath)
      console.log('[V00] Markdown', JSON.stringify(report.markdown))
    }
    await command('resetLastMode')
    if (process.env.V15_CLIPBOARD === '1') {
      await writeFile(path.join(dir, 'workbench-ready'), 'ok')
      await waitFor('驱动器接入', () => readFile(path.join(dir, 'attached')).catch(() => null))
    }
    await vscode.commands.executeCommand('vscode.openWith', uri, 'onegayi.vsidian.editor')
    if (references) assert.equal((await waitFor('references', () => calls.find(c => c.op === 'capability'))).available, true)
    if (dependencies) assert.equal(calls.find(c => c.op === 'capability').watch, true)
    if (process.env.V15_CLIPBOARD === '1') {
      // 驱动器只在本宿主确认独立窗口站、三张图均已就绪且取得跨工作树互斥量后操作。
      await observe('live', v => v.graphic?.popupButtons >= 3 && v.marks?.some(m => m.color === 'rgb(223, 70, 9)') &&
        v.marks.some(m => m.color === 'rgb(22, 76, 185)'))
      const original = await readFile(A, 'utf8')
      await withClipboardLock(async () => {
        const log = await readFile(path.join(dir, 'host.log'), 'utf8')
        assert.match(log, /desktop verified: (?!WinSta0\\)[^\\\s]+\\VsidianTest-[a-f0-9]+/i)
        await writeFile(path.join(dir, 'clipboard-ready'), 'ok')
        const result = await waitFor('单图复制', () =>
          readFile(path.join(dir, 'clipboard-done'), 'utf8').catch(() => null), 90000)
        assert.equal(result, 'ok')
      })
      const exports = []
      await waitFor('SVG 与 PNG 出站', async () => {
        exports.push(...await command('takeDiagramExportLog', uri.toString()))
        return exports.length >= 4
      })
      report.exports = []
      for (const { format, fileName, content } of exports) {
        assert.ok(['v00-diagram', 'mermaid-diagram'].some(name => fileName === name + '.' + format))
        const bytes = Buffer.from(content, format === 'svg' ? 'utf8' : 'base64')
        if (format === 'png') assert.equal(bytes.subarray(1, 4).toString(), 'PNG')
        else assert.ok(content.includes(fileName.startsWith('v00-') ? 'A-61' : 'flowchart'))
        await writeFile(path.join(dir, fileName), bytes)
        report.exports.push(fileName)
      }
      assert.deepEqual(report.exports.sort(), ['mermaid-diagram.png', 'mermaid-diagram.svg', 'v00-diagram.png', 'v00-diagram.svg'])
      assert.ok(calls.some(call => call.op === 'exportSvg' && call.mode === 'reading' && call.name === 'B-93'))
      assert.equal((await vscode.workspace.openTextDocument(uri)).getText(), original)
      return
    }
    for (const mode of ['live', 'reading']) {
      if (mode === 'reading') await post({ kind: 'view.mode.set', mode })
      const ready = v => v.mode === mode && v.images.length >= 2 && v.images.every(img => img.width) &&
        v.embeds.some(e => e.rootHost === mode && e.internalMode === mode && e.note.endsWith('B.md'))
      const drawn = v => v.marks?.filter(m => m.mode === mode && m.state === 'rendered' &&
        (references ? ['rgb(223, 70, 9)', 'rgb(22, 76, 185)'].includes(m.color) : m.color === 'rgb(9, 96, 246)')).length
      if (aliases) {
        // 不编辑 A 或 B。A 的旧精确提供者和新提供者竞争，B 只通过新增别名接入。
        const id = 'vsidian-test-fixture.source-probe/'
        const paints = (v, lang, renderer, color) => v.marks.some(m => m.language === lang && m.mode === mode &&
          m.provider === id + renderer && m.state === 'rendered' && m.color === color)
        const primary = v => paints(v, 'V00', 'reference', 'rgb(223, 70, 9)')
        const legacy = v => paints(v, 'V00', 'legacy', 'rgb(216, 170, 20)')
        const alias = v => paints(v, 'PiC', 'reference', 'rgb(22, 76, 185)')
        // 引用阅读按 #220 只绘制普通 pre/code，不装卡头。嵌入正文应从 B-93 恢复为 ./same.svg。
        const ordinary = v => !v.marks.some(m => m.language === 'PiC') && (mode === 'live'
          ? v.cardVisible && v.cards.some(label => label.toLowerCase() === 'pic')
          : v.embeds.some(e => e.rootHost === mode && e.internalMode === mode && e.note.endsWith('B.md') &&
              e.textLen === views.readingPreferred.embeds.find(before => before.rootHost === mode && before.note === e.note).textLen +
                './same.svg'.length - 'B-93'.length))
        const base = v => ready(v) && v.builtin > 0 && v.marks.some(m => m.language === 'mermaid' &&
          m.mode === mode && m.state === 'rendered' && m.provider === 'builtin')
        if (mode === 'live') {
          await observe('beforeAlias', v => base(v) && primary(v) && ordinary(v))
          await update(['pic'])
        }
        await observe(mode + 'Added', v => base(v) && primary(v) && alias(v))
        const prefer = async provider => {
          const result = await command('addonRendererPrefer', { language: 'V00', provider })
          assert.equal(result.result, 'ok')
        }
        await prefer(id + 'legacy')
        await observe(mode + 'Preferred', v => base(v) && legacy(v) && alias(v))
        assert.equal(views[mode + 'Preferred'].graphic.popupButtons, views[mode + 'Added'].graphic.popupButtons - 1)
        const before = calls.length
        await update([])
        await observe(mode + 'Removed', v => base(v) && legacy(v) && ordinary(v))
        await waitFor('撤下别名后释放旧来源', () => calls.slice(before).some(c => c.op === 'release' &&
          c.language === 'PiC' && calls.some(invalidation => invalidation.op === 'invalidated' &&
            invalidation.id === c.id && invalidation.status === 'expired')))
        await update(['pic'])
        await observe(mode + 'Restored', v => base(v) && legacy(v) && alias(v))
        await prefer(null)
        await observe(mode + 'Cleared', v => base(v) && primary(v) && alias(v))
        assert.equal(views[mode + 'Cleared'].graphic.popupButtons, views[mode + 'Added'].graphic.popupButtons)
      }
      if (mode === 'reading' && !markdownBatch) {
        // 注册晚于引用块首次切分时，先记录原状。仅修改 B（保留围栏），触发新版本重切块。
        await observe('firstReading', v => ready(v) && drawn(v) >= (references ? 2 : 1))
        const before = calls.length
        const target = await vscode.workspace.openTextDocument(vscode.Uri.file(B))
        const edit = new vscode.WorkspaceEdit()
        edit.insert(target.uri, target.positionAt(target.getText().length), '\nB-UNSAVED\n')
        assert.ok(await vscode.workspace.applyEdit(edit))
        assert.ok(target.isDirty)
        if (references) await waitFor('B 换版并重新挂载', () => calls.slice(before)
          .some(c => c.op === 'mount' && c.mode === 'reading' && c.name === 'B-93'))
      }
      await observe(mode, v => ready(v) && drawn(v) >= 2)
      if (references) {
        for (const color of ['rgb(223, 70, 9)', 'rgb(22, 76, 185)']) assert.ok(views[mode].marks.some(m => m.color === color))
      }
      // 内部编辑器挂载时可能仍有同目标的阅读图槽；按路径核对所有已解码槽位。
      assert.deepEqual([...new Set(views[mode].images.map(i => i.path + ':' + i.width))].sort(),
        ['a/same.svg:61', 'b/same.svg:93'])
      views[mode].ports = (await command('refPortStats')).size
      if (process.env.V18_PDF === '1') {
        report.pdf = {}
        await runPdfProbe({ A, B, calls, control, dir, command, post, waitFor, results: report.pdf })
        return
      }
      if (preflight) continue
      if (references && mode === 'live') {
        const pos = (await readFile(A, 'utf8')).indexOf('./same.svg')
        await post({ kind: 'contextMenu.test.contextMenu', pos })
        await post({ kind: 'contextMenu.test.menuClick', command: 'graphicExportSvg' })
        const single = await waitFor('主文单图直出', async () => (await command('takeDiagramExportLog', uri.toString()))[0])
        assert.equal(single.format, 'svg')
        assert.ok(single.content.includes('A-61'))
        report.direct = single.content
      }
      // 按钮顺序包含图片。夹具将每篇的围栏排在本篇图片之前。
      for (const index of mode === 'live' || references ? [0, 2] : [0]) {
        const popup = { kind: 'graphic.test.popup', view: mode, index, visibleOnly: true }
        const before = calls.filter(c => c.op === 'exportSvg').length
        await post(popup)
        await observe(mode + index, v => v.graphic?.overlaySvg && v.graphic.overlayVisible)
        await post({ ...popup, action: 'refresh' })
        await waitFor('弹窗刷新回调', () => calls.filter(c => c.op === 'exportSvg').length >= before + 2)
        if (references) {
          const name = index === 0 ? 'A-61' : 'B-93'
          assert.deepEqual(calls.filter(c => c.op === 'exportSvg').slice(before).map(c => [c.name, c.mode]), [[name, mode], [name, mode]])
        }
        await post({ ...popup, action: 'close' })
      }
    }
    if (markdownBatch) {
      report.markdown = await markdownPreflight(calls)
      return
    }
    if (preflight) {
      assert.ok(calls.some(c => c.op === 'ready'))
      const [sourceA, sourceB] = [A, B].map(file => vscode.Uri.file(file).fsPath)
      const execute = async index => {
        await waitFor('预检第 ' + index + ' 轮', () => readFile(path.join(dir, 'request-' + index)).catch(() => null), 10000)
        return command('exportPreflight', [sourceA, sourceB, sourceB])
      }
      report.cancelled = await execute(0) === undefined
      assert.equal(report.cancelled, true)
      assert.equal(calls.filter(c => c.op === 'open').length, 0)
      report.partial = await execute(1)
      assert.deepEqual(report.partial.warnings.map(w => [w.index, w.source, w.line]), [[1, sourceB, 3], [2, sourceB, 3]])
      assert.deepEqual(report.partial.results.map(r => r.ok), [true, false, false])
      const svg = Buffer.from(report.partial.results[0].bytes).toString()
      assert.ok(svg.includes('A-61'))
      assert.equal(calls.find(c => c.op === 'preflight' && c.note === sourceB).location.version,
        (await vscode.workspace.openTextDocument(vscode.Uri.file(B))).version)
      assert.deepEqual(calls.filter(c => c.op === 'output'), [{ op: 'output', note: sourceA, file: 'allowed', svg: 'allowed' }])
      assert.equal(calls.filter(c => c.op === 'closed').length, 1)
      report.denied = await execute(2)
      assert.deepEqual(report.denied.warnings.map(w => w.index), [0, 1, 2])
      assert.equal(calls.filter(c => c.op === 'open').length, 1)
      assert.deepEqual(await command('permissions'), [])
      return
    }
    const hover = { kind: 'hover.test.pointer', index: 0, ctrlKey: true }
    await post({ ...hover, action: 'enter' })
    await observe('hover', v => v.hover?.endsWith('B.md') && v.hoverPaint?.imageWidth === 93 &&
      (!references || v.marks?.filter(m => m.color === 'rgb(22, 76, 185)').length >= 2))
    await post({ ...hover, action: 'leave' })
    await waitFor('悬停关闭', async () => !(await inspect())?.hover)
    if (dependencies) {
      // 在关闭旧页面前结束它的别名请求，避免重开时把配置发给旧代次。
      if (aliases) control.update?.(null)
      await dependencyProbe(calls, observe, update)
    }
    if (references) {
      assert.ok(calls.some(c => c.op === 'invalidated' && c.status === 'expired'))
      for (const call of calls.filter(c => c.name)) {
        if (aliases) assert.equal(call.language, call.name.startsWith('A-') ? 'V00' : 'PiC')
        assert.equal(call.external, 'permission-required')
        assert.equal(call.silent, 'denied')
        assert.equal(call.forged, 'expired')
        assert.equal(call.checked, 'unconfigured')
        assert.equal(call.simulated, 'denied')
      }
      if (aliases) control.update?.(null)
    } else {
      report.pdf = await pdf()
      console.log('[V00] PDF', JSON.stringify(report.pdf))
    }
    delete report.last
  } finally {
    await writeFile(path.join(dir, 'report.json'), JSON.stringify(report, null, 2))
    console.log('[V00] SDK', JSON.stringify(calls))
  }
}
