import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { build } from 'esbuild'
import { markdownExportBuildTarget, prepareMarkdownExport } from '../../scripts/buildMarkdownExport.mjs'

async function fixture(t) {
  const root = await mkdtemp(path.join(tmpdir(), 'vsidian-md-export-build-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  return { root, upstream: path.join(root, 'vendor', 'obsidian-export') }
}

test('开发表明如何初始化缺失子模块与安装子模块依赖，不在编译时自动联网', async (t) => {
  const { root, upstream } = await fixture(t)
  await assert.rejects(prepareMarkdownExport(root), /git submodule update --init -- vendor\/obsidian-export/)
  const cli = path.join(upstream, 'cli-ts')
  await mkdir(cli, { recursive: true })
  await writeFile(path.join(cli, 'package.json'), '{}')
  await writeFile(path.join(cli, 'package-lock.json'), '{}')
  await assert.rejects(prepareMarkdownExport(root), /npm run setup:markdown-export/)
})

async function libraryFixture(t, installedInVendor = true) {
  const { root, upstream } = await fixture(t)
  const cli = path.join(upstream, 'cli-ts')
  const dep = path.join(installedInVendor ? cli : root, 'node_modules', '@fixture', 'runtime')
  await mkdir(path.join(cli, 'dist'), { recursive: true })
  await mkdir(dep, { recursive: true })
  await writeFile(path.join(upstream, 'LICENSE'), 'Upstream BSD-2-Clause-Patent terms\n')
  await writeFile(path.join(cli, 'package.json'), JSON.stringify({ type: 'module' }))
  await writeFile(path.join(cli, 'dist', 'index.js'), [
    'import { format } from "@fixture/runtime"',
    'export const exportVault = value => format(value)',
    'export const checkVault = () => "CHECK_ONLY_MARKER"',
  ].join('\n'))
  await writeFile(path.join(dep, 'package.json'), JSON.stringify({
    name: '@fixture/runtime', type: 'module', version: '1.0.0', license: 'MIT', main: 'index.js',
  }))
  await writeFile(path.join(dep, 'index.js'), '/*! @license runtime legal comment */\nexport function format(value) { return "note " + value.toUpperCase() }')
  await writeFile(path.join(dep, 'LICENSE'), 'Fixture runtime MIT terms\n')
  await writeFile(path.join(dep, 'NOTICE'), 'Fixture runtime attribution\n')
  return root
}

test('生产引擎是独立 CommonJS，只导出 exportVault 并附上游和实际打包依赖许可', async (t) => {
  const root = await libraryFixture(t)
  await build(markdownExportBuildTarget(root, { production: true }))
  const loader = createRequire(import.meta.url)
  const executable = path.join(root, 'out', 'markdownExportEngine.cjs')
  const engine = loader(executable)
  assert.deepEqual(Object.keys(engine), ['exportVault'])
  assert.equal(engine.exportVault('hello'), 'note HELLO')
  const bundle = await readFile(executable, 'utf8')
  assert.doesNotMatch(bundle, /CHECK_ONLY_MARKER/)
  assert.match(bundle, /runtime legal comment/)
  const license = await readFile(path.join(root, 'out', 'markdownExportEngine.LICENSE'), 'utf8')
  assert.match(license, /Upstream BSD-2-Clause-Patent terms/)
  assert.match(license, /@fixture\/runtime@1\.0\.0/)
  assert.match(license, /Fixture runtime MIT terms/)
  assert.match(license, /Fixture runtime attribution/)
})

test('引擎打包不接受从主扩展 node_modules 偶然解析到的同名依赖', async (t) => {
  const root = await libraryFixture(t, false)
  await assert.rejects(build(markdownExportBuildTarget(root, { production: true })), /子模块.*依赖|依赖.*子模块/)
})
