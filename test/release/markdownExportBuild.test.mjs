import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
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
  await mkdir(path.join(cli, 'dist', 'export'), { recursive: true })
  await mkdir(dep, { recursive: true })
  await writeFile(path.join(upstream, 'LICENSE'), 'Upstream BSD-2-Clause-Patent terms\n')
  await writeFile(path.join(cli, 'package.json'), JSON.stringify({ type: 'module' }))
  await writeFile(path.join(cli, 'dist', 'index.js'), [
    'import { format } from "@fixture/runtime"',
    'import { loadNote } from "./export/transform.js"',
    'export const exportVault = async options => format(await loadNote(options.startAt))',
    'export const checkVault = () => "CHECK_ONLY_MARKER"',
  ].join('\n'))
  await writeFile(path.join(cli, 'dist', 'export', 'transform.js'), [
    'import { readFile } from "node:fs/promises"',
    'export const loadNote = async file => (await readFile(file)).toString()',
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
  const note = path.join(root, 'sample.md')
  await writeFile(note, 'hello')
  assert.equal(await engine.exportVault({ source: root, startAt: note }), 'note HELLO')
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

test('锁定引擎变更笔记读取入口时，构建失败而不是丢失库边界', async (t) => {
  const root = await libraryFixture(t)
  const transform = path.join(root, 'vendor', 'obsidian-export', 'cli-ts', 'dist', 'export', 'transform.js')
  await writeFile(transform, 'export const loadNote = async () => "sample"')
  await assert.rejects(build(markdownExportBuildTarget(root, { production: true })), /引擎笔记读取入口/)
})

async function linkFixtureNote(target, alias) {
  try {
    await symlink(target, alias, 'file')
  } catch (error) {
    if (process.platform !== 'win32' || error.code !== 'EPERM') throw error
    // 无文件符号链接权限时，仍可用以 .md 命名的 junction 验证读前拒绝。
    await symlink(path.dirname(target), alias, 'junction')
  }
}

test('真实锁定引擎只在读取笔记时检查库边界，不改变忽略规则', async (t) => {
  const { root } = await fixture(t)
  const project = fileURLToPath(new URL('../../', import.meta.url))
  const outDir = path.join(root, 'out')
  // 独立运行此测试只需完成 setup；不能依赖上次 compile 留下的 dist。
  await prepareMarkdownExport(project)
  await build(markdownExportBuildTarget(project, { production: true, outDir }))
  const { exportVault } = createRequire(import.meta.url)(path.join(outDir, 'markdownExportEngine.cjs'))
  const vault = path.join(root, 'vault')
  const sibling = path.join(root, 'vault-neighbor')
  const sample = path.join(sibling, 'Sample.md')
  await mkdir(vault)
  await mkdir(sibling)
  await writeFile(sample, '# Neighbor fixture\n')

  const exportNote = (startAt, destination) => exportVault({
    source: vault, startAt, destination, ignoreFile: '.export-ignore', hidden: false, noGit: true,
    frontmatter: 'auto', skipTags: [], onlyTags: [], noRecursiveEmbeds: false, preserveMtime: false,
    missingSection: 'skip', comments: 'keep', failFast: false, hardLinebreaks: false,
    renderers: [], diagramFormat: 'svg', diagramBins: new Map(),
  })

  await t.test('隐藏或明确排除的目录不阻断普通导出', async () => {
    const note = path.join(vault, 'Main.md')
    const output = path.join(root, 'main.export.md')
    await writeFile(path.join(vault, '.export-ignore'), 'excluded/\n')
    for (const ignored of ['.hidden', 'excluded']) {
      const folder = path.join(vault, ignored)
      await mkdir(folder)
      await linkFixtureNote(sample, path.join(folder, 'Unused alias.md'))
    }
    await writeFile(path.join(vault, 'Local.md'), 'Local fixture content.\n')
    await writeFile(note, '# Main\n\n![[Local]]\n')
    await exportNote(note, output)
    assert.match(await readFile(output, 'utf8'), /Local fixture content\./)
  })

  await t.test('拒绝实际解析的库外笔记嵌入，只返回库内相对路径', async () => {
    const note = path.join(vault, 'Nested.md')
    const folder = path.join(vault, 'Links')
    const alias = path.join(folder, 'Neighbor alias.md')
    const output = path.join(root, 'nested.export.md')
    await mkdir(folder)
    await linkFixtureNote(sample, alias)
    await writeFile(note, '# Nested\n\n![[Neighbor alias]]\n')
    await assert.rejects(exportNote(note, output), {
      code: 'VSIDIAN_NOTE_OUTSIDE_VAULT',
      relativePath: path.relative(vault, alias),
    })
    await assert.rejects(readFile(output), { code: 'ENOENT' })
  })
})
