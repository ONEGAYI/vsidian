// #790 V00：先在已备好锁定子模块及依赖的工作树执行 node esbuild.mjs。
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { downloadAndUnzipVSCode } from '@vscode/test-electron'
import { createSdkBridgePlugin } from '../../fixtures/addon-v02/sdk/sdkBridge.mjs'
import { buildTestHostArgs, cleanupTestDirs, createPortableShardHost, runTestHost } from '../testHost.mjs'

const fixture = path.dirname(fileURLToPath(import.meta.url))
const root = path.resolve(fixture, '../../..')
const aliases = process.argv.includes('--aliases')
const dependencies = process.argv.includes('--dependencies')
const references = aliases || dependencies || process.argv.includes('--references')
const out = path.join(root, 'out/test/render-source-probe')
await mkdir(out, { recursive: true })
const dir = await mkdtemp(path.join(out, 'run-'))
console.log('[V00]', dir)
const workspaceDir = path.join(dir, 'vault')
if (references) await writeFile(path.join(dir, 'outside.csv'), 'private')
for (const [name, width, color] of [['A', 61, '#df4609'], ['B', 93, '#164cb9']]) {
  const folder = path.join(workspaceDir, name.toLowerCase())
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="24"><rect width="100%" height="100%" fill="${color}"/><text x="6" y="17" fill="white">${name}-${width}</text></svg>`
  const language = aliases ? (name === 'A' ? 'V00' : 'PiC') : 'v00'
  const lines = ['# ' + name, '', '```' + language, './same.svg', '```', '', '![control](./same.svg)', '']
  if (name === 'A') lines.push('[[../b/B]]', '', '![[../b/B]]', '')
  if (aliases && name === 'A') lines.push('```mermaid', 'graph LR; A-->B', '```', '')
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
  const args = buildTestHostArgs({
    workspaceDir, testsPath, extensionPath: root, disableExtensions: true, extraExtensionPaths: [fixture],
    extensionsDir: portable.extensionsDir, userDataDir: portable.userDataDir,
  })
  const code = await runTestHost({ executable, args, reportPath: path.join(dir, 'host.log'),
    env: { ...portable.env, V00_DIR: dir, V04_REFERENCES: references ? '1' : '0',
      V10_ALIASES: aliases ? '1' : '0', V14_DEPENDENCIES: dependencies ? '1' : '0',
      VSIDIAN_TEST_HOOKS: '1' }, timeoutMs: 210000 })
  assert.equal(code, 0, '见 host.log 与 report.json')
} finally {
  for (const error of cleanupTestDirs([portable.portableDir], dir)) console.warn(error)
}
