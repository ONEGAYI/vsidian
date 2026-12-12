// #805：只连接 testHost 启动的独立窗口站。系统剪贴板原生粘贴到空白接收区，
// 不替换 webview 的 navigator、写入函数或渲染回调。
import assert from 'node:assert/strict'
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { chromium } from 'playwright'

async function waitForClipboard(frame, predicate, arg) {
  const until = Date.now() + 8000
  while (Date.now() < until) {
    if (await frame.evaluate(predicate, arg)) return
    await new Promise(resolve => setTimeout(resolve, 80))
  }
  const note = await frame.locator('.vsidian-toast, .vsidian-diagram-note').allTextContents()
  throw Error('剪贴板超时：' + note.join(' / '))
}

export async function probeClipboard(port, dir) {
  const wait = async name => {
    const deadline = Date.now() + 45000
    while (await readFile(path.join(dir, name), 'utf8').catch(() => null) !== 'ok') {
      assert.ok(Date.now() < deadline, '等待超时：' + name)
      await new Promise(resolve => setTimeout(resolve, 150))
    }
  }
  await wait('workbench-ready')
  const browser = await chromium.connectOverCDP('http://127.0.0.1:' + port, { noDefaults: true })
  const page = browser.contexts()[0].pages().find(p => p.url().includes('workbench'))
  assert.ok(page, '未找到独立测试宿主')
  page.setDefaultTimeout(8000)
  await writeFile(path.join(dir, 'attached'), 'ok')
  await wait('clipboard-ready')
  let frame
  for (let i = 0; i < 30 && !frame; i++) {
    for (const f of page.frames()) {
      if (await f.locator('[data-vsidian-graphic-lang="v00"]').filter({ hasText: 'A-61' }).count()) frame = f
    }
    if (!frame) await new Promise(resolve => setTimeout(resolve, 100))
  }
  assert.ok(frame, '未找到公开夹具所在的 webview')
  const menu = frame.locator('.vsidian-context-menu')
  const overlay = frame.locator('.vsidian-diagram-overlay')
  const button = command => frame.locator(`button[data-vsidian-command="${command}"]`)
  const results = []
  const screenshot = (locator, name) => locator.screenshot({ path: path.join(dir, name + '.jpg'), quality: 80 })
  for (const [language, code, marker] of [['v00', './same.svg', 'A-61'], ['mermaid', 'graph LR; A-->B', 'flowchart']]) {
    const graphic = frame.locator(`[data-vsidian-graphic-lang="${language}"]:visible`).first()
    const open = async () => {
      await graphic.click({ button: 'right' })
      await menu.waitFor()
    }
    await open()
    await screenshot(menu, language + '-menu')
    await button('graphicCopySource').click()
    await waitForClipboard(frame, async code => (await navigator.clipboard.readText()) === code, code)
    await open()
    await button('graphicCopySvg').click()
    await waitForClipboard(frame, async () => (await navigator.clipboard.readText()).includes('<svg'))
    const svg = await frame.evaluate(() => navigator.clipboard.readText())
    assert.ok(svg.includes(marker))
    await writeFile(path.join(dir, language + '-clipboard.svg'), svg)
    await open()
    await button('graphicCopyImage').click()
    const image = await pasteImage(page, frame, dir, language)
    if (language === 'v00') assert.deepEqual(image.pixel, [223, 70, 9, 255])
    else assert.ok(image.width > 122 && image.ink > 100)
    results.push({ language, code, marker, ...image })
    await open()
    await button('graphicPopup').click()
    await overlay.locator('.vsidian-diagram-media svg').waitFor()
    await frame.waitForFunction(() => getComputedStyle(document.querySelector('.vsidian-diagram-overlay')).opacity === '1')
    await screenshot(overlay, language + '-popup')
    await overlay.locator('.vsidian-diagram-export-svg').click()
    await overlay.locator('.vsidian-diagram-export-png').click()
    await overlay.locator('[data-vsidian-command="graphicCopySvg"]').click()
    await overlay.locator('.vsidian-diagram-note').waitFor()
    assert.equal(await frame.evaluate(() => navigator.clipboard.readText()), svg)
    await overlay.locator('.vsidian-diagram-close').click()
  }
  // 阅读模式下的 B 和 A 围栏完全相同。弹窗复制必须沿 B 的来源取图。
  await frame.locator('.vsidian-view-toggle').click()
  const b = frame.locator('.vsidian-view-reading:visible .vsidian-graphic-frame:visible').filter({ hasText: 'B-93' }).last()
  await b.hover()
  await b.locator('.vsidian-graphic-chrome-popup').click()
  await overlay.locator('[data-vsidian-command="graphicCopyImage"]').click()
  const embedded = await pasteImage(page, frame, dir, 'B')
  assert.deepEqual(embedded.pixel, [22, 76, 185, 255])
  await overlay.locator('[data-vsidian-command="graphicCopySvg"]').click()
  await waitForClipboard(frame, async () => (await navigator.clipboard.readText()).includes('B-93'))
  results.push({ language: 'v00', mode: 'reading', marker: 'B-93', ...embedded })
  await writeFile(path.join(dir, 'clipboard.json'), JSON.stringify(results, null, 2))
  console.log('[V15]', results)
}

async function pasteImage(page, frame, dir, name) {
  await waitForClipboard(frame, async () => (await navigator.clipboard.read()).some(item => item.types.includes('image/png')))
  await frame.evaluate(() => {
    const sink = document.createElement('div')
    sink.contentEditable = 'true'
    document.body.appendChild(sink)
    sink.focus()
    window.pasted = new Promise(resolve => {
      const timer = setTimeout(() => { sink.remove(); resolve(null) }, 5000)
      sink.addEventListener('paste', event => {
        event.preventDefault()
        clearTimeout(timer)
        sink.remove()
        resolve(event.clipboardData.files[0])
      }, { once: true })
    })
  })
  await page.keyboard.press('Control+v')
  const { png, ...image } = await frame.evaluate(async () => {
    const file = await window.pasted
    if (file?.type !== 'image/png') throw new Error('Ctrl+V 未得到 PNG')
    const bitmap = await createImageBitmap(file)
    const { width, height } = bitmap
    const canvas = Object.assign(document.createElement('canvas'), { width, height })
    const ctx = canvas.getContext('2d')
    ctx.drawImage(bitmap, 0, 0)
    const ink = ctx.getImageData(0, 0, width, height).data.filter((n, i) => i % 4 === 3 && n > 0).length
    return { png: canvas.toDataURL(), pixel: [...ctx.getImageData(1, 1, 1, 1).data], width, height, ink }
  })
  await writeFile(path.join(dir, name + '-pasted.png'), Buffer.from(png.split(',')[1], 'base64'))
  return image
}
