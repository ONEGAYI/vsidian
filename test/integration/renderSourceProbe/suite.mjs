// #790 V00：独立观察探针。校验样本与各观察面真实到达；缺少来源、资产串用
// 等待修复的现象只写入报告，不能变成要求旧缺陷一直存在的回归断言。
import assert from 'node:assert/strict'
import { readFile, writeFile, copyFile, mkdir } from 'node:fs/promises'
import path from 'node:path'
import * as vscode from 'vscode'
import { createMarkdownExportDirectoryRunner, createMarkdownExportRunner } from '../../../src/host/markdownExport/engine'
import { AddonExportConverterService } from '../../../src/host/addons/addonExportConverters'
import { extractPdfEvidence, exportFailFastError } from '../suite/pdfExportEvidence'

const dir = process.env.V00_DIR
const references = process.env.V04_REFERENCES === '1'
const aliases = process.env.V10_ALIASES === '1'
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
      mode: v.viewMode, marks, graphic: v.paint?.graphic,
      ...(aliases && { builtin: v.paint?.renderers?.builtinSvg, cards: v.paint?.code?.labels,
        cardVisible: v.paint?.code?.visible }),
      embeds: v.readingEmbed.map(({ internalMode, state, note, liveBound, textLen }) =>
        ({ internalMode, state, note, liveBound, textLen })),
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
    await vscode.commands.executeCommand('vscode.openWith', uri, 'onegayi.vsidian.editor')
    if (references) assert.equal((await waitFor('references', () => calls.find(c => c.op === 'capability'))).available, true)
    for (const mode of ['live', 'reading']) {
      if (mode === 'reading') await post({ kind: 'view.mode.set', mode })
      const ready = v => v.mode === mode && v.images.length >= 2 && v.images.every(img => img.width) &&
        v.embeds.some(e => e.internalMode === mode && e.note.endsWith('B.md'))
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
          : v.embeds.some(e => e.internalMode === mode && e.note.endsWith('B.md') &&
              e.textLen === views.readingPreferred.embeds.find(before => before.note === e.note).textLen +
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
      if (mode === 'reading') {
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
    const hover = { kind: 'hover.test.pointer', index: 0, ctrlKey: true }
    await post({ ...hover, action: 'enter' })
    await observe('hover', v => v.hover?.endsWith('B.md') && v.hoverPaint?.imageWidth === 93 &&
      (!references || v.marks?.filter(m => m.color === 'rgb(22, 76, 185)').length >= 2))
    await post({ ...hover, action: 'leave' })
    await waitFor('悬停关闭', async () => !(await inspect())?.hover)
    if (references) {
      assert.ok(calls.some(c => c.op === 'invalidated' && c.status === 'expired'))
      for (const call of calls.filter(c => c.name)) {
        if (aliases) assert.equal(call.language, call.name === 'A-61' ? 'V00' : 'PiC')
        assert.equal(call.external, 'permission-required')
        assert.equal(call.silent, 'denied')
        assert.equal(call.forged, 'expired')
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
