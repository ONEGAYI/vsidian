// #790 V00：先在已备好锁定子模块及依赖的工作树执行 node esbuild.mjs。
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'node:net'
import { build } from 'esbuild'
import { downloadAndUnzipVSCode } from '@vscode/test-electron'
import { createSdkBridgePlugin } from '../../fixtures/addon-v02/sdk/sdkBridge.mjs'
import { buildTestHostArgs, cleanupTestDirs, createPortableShardHost, runTestHost } from '../testHost.mjs'

const fixture = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(fixture, '../../..')
const aliases = process.argv.includes('--aliases')
const dependencies = process.argv.includes('--dependencies')
const clipboard = process.argv.includes('--clipboard')
const markdown = process.argv.includes('--markdown')
const pdf = process.argv.includes('--pdf')
const preflight = pdf || markdown || process.argv.includes('--preflight')
const references = clipboard || aliases || dependencies || preflight || process.argv.includes('--references')
if (clipboard) {
  assert.equal(process.platform, 'win32', '剪贴板实测只在 Windows 独立窗口站运行')
  assert.ok(!aliases && !dependencies && !preflight, '--clipboard 单独运行')
}
const out = path.join(root, 'out/test/render-source-probe')
await mkdir(out, { recursive: true })
const dir = await mkdtemp(path.join(out, 'run-'))
console.log('[V00]', dir)
const workspaceDir = path.join(dir, 'vault')
if (references) await writeFile(path.join(dir, 'outside.csv'), 'private')
for (const [name, width, color] of [['A', 61, '#df4609'], ['B', 93, '#164cb9']]) {
  const folder = path.join(workspaceDir, name.toLowerCase())
  const viewBox = clipboard ? ` viewBox="0 0 ${width} 24"` : ''
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="24"${viewBox}><rect width="100%" height="100%" fill="${color}"/><text x="6" y="17" fill="white">${name}-${width}</text></svg>`
  const language = aliases ? (name === 'A' ? 'V00' : 'PiC') : 'v00'
  const lines = ['# ' + name, '', '```' + language, './same.svg', '```', '', '![control](./same.svg)', '']
  if (name === 'A') lines.push('[[../b/B]]', '', '![[../b/B]]', '')
  if ((aliases || clipboard) && name === 'A') lines.push('```mermaid', 'graph LR; A-->B', '```', '')
  if (name === 'A' && dependencies) lines.push(...Array.from({ length: 100 }, (_, i) => 'row ' + i + '\n'))
  await mkdir(folder, { recursive: true })
  await writeFile(path.join(folder, name + '.md'), lines.join('\n'))
  await writeFile(path.join(folder, 'same.svg'), svg)
}

const testsPath = path.join(dir, 'suite.js')
await build({ entryPoints: [path.join(fixture, 'suite.mjs')], bundle: true, platform: 'node', format: 'cjs',
  target: 'node18', external: ['vscode'], outfile: testsPath })
await build({ entryPoints: [path.join(fixture, references ? 'referenceEditor.mjs' : 'editor.mjs')], bundle: true, format: 'iife', target: 'chrome114',
  plugins: [createSdkBridgePlugin()], outfile: path.join(fixture, 'dist/editor.js') })

const executable = process.env.VSIDIAN_TEST_VSCODE_PATH || await downloadAndUnzipVSCode({ version: '1.82.3' })
const portable = createPortableShardHost(dir, 1)
try {
  if (markdown) {
    // 隔离配置里的内置路径选择器；不调用操作系统的文件对话框。
    const user = path.join(portable.userDataDir, 'User')
    await mkdir(user, { recursive: true })
    await writeFile(path.join(user, 'settings.json'), JSON.stringify({ 'files.simpleDialog.enable': true }))
    for (const index of [0, 1, 2]) await mkdir(path.join(dir, 'markdown-' + index))
  }
  const args = buildTestHostArgs({
    // 全新独立扩展目录。复制实测不传 --disable-extensions，避免工作台常驻通知遮住工具条。
    workspaceDir, testsPath, extensionPath: root, disableExtensions: !clipboard, extraExtensionPaths: [fixture],
    extensionsDir: portable.extensionsDir, userDataDir: portable.userDataDir,
  })
  let port
  if (preflight || clipboard) {
    const server = createServer()
    await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
    port = server.address().port
    await new Promise(resolve => server.close(resolve))
    args.push('--remote-debugging-port=' + port, '--remote-debugging-address=127.0.0.1')
  }
  const host = runTestHost({ executable, args, reportPath: path.join(dir, 'host.log'),
    ...(clipboard && { mode: 'desktop' }),
    env: { ...portable.env, V00_DIR: dir, V04_REFERENCES: references ? '1' : '0',
      V10_ALIASES: aliases ? '1' : '0', V14_DEPENDENCIES: dependencies ? '1' : '0',
      V15_CLIPBOARD: clipboard ? '1' : '0',
      V16_PREFLIGHT: preflight && !pdf ? '1' : '0',
      V17_MARKDOWN: markdown ? '1' : '0',
      V18_PDF: pdf ? '1' : '0',
      VSIDIAN_TEST_HOOKS: '1' }, timeoutMs: preflight && !pdf ? 60000 : 210000 })
  if (clipboard) {
    try {
      const { probeClipboard } = await import('./clipboard.mjs')
      await probeClipboard(port, dir)
      await writeFile(path.join(dir, 'clipboard-done'), 'ok')
    } catch (error) {
      await writeFile(path.join(dir, 'clipboard-done'), 'failed')
      throw error
    } finally { await host }
  } else if (preflight) {
    try { await choosePermissions(port) } finally { await host }
  }
  const code = await host
  assert.equal(code, 0, '见 host.log 与 report.json')
} finally {
  for (const error of cleanupTestDirs([portable.portableDir], dir)) console.warn(error)
}

// #806：操作独立测试宿主的真实多选框，不替换授权回调。Esc、部分选择、空选三轮。
async function choosePermissions(port) {
  const { chromium } = await import('playwright')
  const url = 'http://127.0.0.1:' + port
  const deadline = Date.now() + 30000
  while (Date.now() < deadline) {
    const targets = await fetch(url + '/json/list').then(r => r.json()).catch(() => [])
    if (targets.some(item => item.type === 'page' && item.url.includes('workbench'))) break
    await new Promise(resolve => setTimeout(resolve, 150))
  }
  const browser = await chromium.connectOverCDP(url, { noDefaults: true })
  const page = browser.contexts()[0].pages().find(p => p.url().includes('workbench'))
  assert.ok(page, '未找到独立测试宿主')
  const picker = page.locator('.quick-input-widget:visible')
  const rows = picker.locator('.monaco-list-row').filter({ hasText: 'outside.csv' })
  for (const [i, action] of ['Escape', 'partial', markdown ? 'all' : 'Enter'].entries()) {
    await writeFile(path.join(dir, 'request-' + i), action)
    if (markdown) {
      const input = picker.locator('input[type="text"]')
      await input.waitFor({ state: 'visible', timeout: 20000 })
      const folder = path.join(dir, 'markdown-' + i)
      await input.fill(folder + path.sep)
      await picker.locator('.quick-input-list .monaco-list-row').filter({ hasText: '..' }).first().waitFor({ timeout: 5000 })
      await page.keyboard.press('Enter')
    }
    await rows.nth(1).waitFor({ state: 'visible', timeout: 30000 })
    await picker.screenshot({ path: path.join(dir, 'picker-' + i + '.jpg'), quality: 80 })
    const shown = await rows.allTextContents()
    console.log('[V16]', action, shown)
    assert.equal(shown.length, 2)
    for (const [index, note] of ['A.md', 'B.md'].entries()) {
      assert.ok(shown[index].includes(note) && shown[index].includes('outside.csv') && shown[index].includes('source-probe'))
    }
    const boxes = rows.locator('input[type="checkbox"]')
    assert.equal(await boxes.count(), 2)
    assert.equal(await rows.locator('input:checked').count(), 0)
    if (action === 'all') {
      await boxes.nth(0).check()
      await boxes.nth(1).check()
      assert.equal(await rows.locator('input:checked').count(), 2)
    } else if (action === 'partial') {
      await boxes.first().check()
      assert.equal(await rows.locator('input:checked').count(), 1)
    }
    if (action === 'partial') await picker.screenshot({ path: path.join(dir, 'picked.jpg'), quality: 80 })
    await page.keyboard.press(action === 'Escape' ? 'Escape' : 'Enter')
    await picker.waitFor({ state: 'hidden', timeout: 5000 })
  }
}
