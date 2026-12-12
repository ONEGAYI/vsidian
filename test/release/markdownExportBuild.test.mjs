import assert from 'node:assert/strict'
import { mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, stat, symlink, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { markdownExportBuildTarget, prepareMarkdownExport } from '../../scripts/buildMarkdownExport.mjs'

const project = fileURLToPath(new URL('../../', import.meta.url))

async function fixture(t) {
  const parent = path.join(project, 'out', 'test')
  await mkdir(parent, { recursive: true })
  const root = await mkdtemp(path.join(parent, 'vsidian-md-export-build-'))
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
    'export { exportVault } from "./export/index.js"',
    'export const checkVault = () => "CHECK_ONLY_MARKER"',
  ].join('\n'))
  await writeFile(path.join(cli, 'dist', 'export', 'index.js'), [
    'import { format } from "@fixture/runtime"',
    'import { copyFile } from "node:fs/promises"',
    'import { loadNote } from "./transform.js"',
    'export const exportVault = async options => format(options.attachment',
    '  ? (await copyFile(options.attachment, options.destination), "copied") : await loadNote(options.startAt))',
  ].join('\n'))
  await writeFile(path.join(cli, 'dist', 'export', 'transform.js'), [
    'import { readFile as readNote } from "node:fs/promises"',
    'export const loadNote = async file => (await readNote(file)).toString()',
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

test('锁定引擎变更附件复制入口时，构建失败而不是丢失库边界', async (t) => {
  const root = await libraryFixture(t)
  const entry = path.join(root, 'vendor', 'obsidian-export', 'cli-ts', 'dist', 'export', 'index.js')
  await writeFile(entry, 'export { loadNote as run } from "./transform.js"')
  await assert.rejects(build(markdownExportBuildTarget(root, { production: true })), /引擎附件复制入口/)
})

test('笔记入口仅保留 promises.stat 而不绑定 readFile 时，构建失败', async t => {
  const root = await libraryFixture(t)
  const transform = path.join(root, 'vendor', 'obsidian-export', 'cli-ts', 'dist', 'export', 'transform.js')
  await writeFile(transform, [
    'import { stat } from "node:fs/promises"',
    'export const loadNote = async file => (await stat(file)).size.toString()',
  ].join('\n'))
  await assert.rejects(build(markdownExportBuildTarget(root, { production: true })), /引擎笔记读取入口/)
})

test('附件入口仅保留 promises.mkdir 而不绑定 copyFile 时，构建失败', async t => {
  const root = await libraryFixture(t)
  const entry = path.join(root, 'vendor', 'obsidian-export', 'cli-ts', 'dist', 'export', 'index.js')
  await writeFile(entry, [
    'import { mkdir } from "node:fs/promises"',
    'import { loadNote } from "./transform.js"',
    'export const run = async options => options.attachment ? mkdir(options.destination) : loadNote(options.startAt)',
  ].join('\n'))
  await assert.rejects(build(markdownExportBuildTarget(root, { production: true })), /引擎附件复制入口/)
})

test('未受保护的 node:fs 别名不能从受保护的 readFile 旁路读入', async t => {
  const root = await libraryFixture(t)
  const transform = path.join(root, 'vendor', 'obsidian-export', 'cli-ts', 'dist', 'export', 'transform.js')
  await writeFile(transform, [
    'import { readFile as boundRead } from "node:fs/promises"',
    'import { readFileSync as nativeRead } from "node:fs"',
    'export const loadNote = async file => (file ? nativeRead(file) : await boundRead(file)).toString()',
  ].join('\n'))
  await assert.rejects(build(markdownExportBuildTarget(root, { production: true })), /引擎笔记读取入口/)
})

test('即使死代码调用了受保护的 readFile，实际 loadNote 未调用时构建也失败', async t => {
  const root = await libraryFixture(t)
  const transform = path.join(root, 'vendor', 'obsidian-export', 'cli-ts', 'dist', 'export', 'transform.js')
  await writeFile(transform, [
    'import { readFile as boundRead } from "node:fs/promises"',
    'function unused(file) { return boundRead(file) }',
    'export const loadNote = async () => "sample"',
  ].join('\n'))
  await assert.rejects(build(markdownExportBuildTarget(root, { production: true })), /引擎笔记读取入口/)
})

for (const [library, helperPath, binding] of [
  ['node:fs/promises', './helper.js', 'readFile'],
  ['fs/promises', '../vault/helper.js', 'copyFile'],
]) {
  test(`保留真实边界调用也不能通过间接 ${helperPath} 的 ${binding} 绕过`, async t => {
    const root = await libraryFixture(t)
    const exportDir = path.join(root, 'vendor', 'obsidian-export', 'cli-ts', 'dist', 'export')
    const helper = path.join(exportDir, helperPath)
    await mkdir(path.dirname(helper), { recursive: true })
    await writeFile(helper, `import { ${binding} } from "${library}"; export const unguarded = ${binding}`)
    const transform = path.join(exportDir, 'transform.js')
    await writeFile(transform, [
      'import { readFile as boundRead } from "node:fs/promises"',
      'import { unguarded } from "./via.js"',
      'export const loadNote = async file => (await (file.endsWith(".md") ? boundRead(file) : unguarded(file))).toString()',
    ].join('\n'))
    await writeFile(path.join(exportDir, 'via.js'), `export { unguarded } from "${helperPath}"`)
    await assert.rejects(build(markdownExportBuildTarget(root, { production: true })), /helper\.js.*库边界/)
  })
}

for (const [scenario, declaration, extra] of [
  ['直接导出', 'export ', ''],
  ['通过导出列表换名', '', 'export { readOptional as readArbitraryFile }'],
  ['从非元数据 helper 调用', '', 'export const loadArbitraryFile = file => readOptional(file)'],
  ['把读取函数传给其他逻辑', '', 'export const loadArbitraryFile = file => [file].map(readOptional)'],
]) {
  test(`walker 不能${scenario}来复用 readOptional`, async t => {
    const root = await libraryFixture(t)
    const dist = path.join(root, 'vendor', 'obsidian-export', 'cli-ts', 'dist')
    await mkdir(path.join(dist, 'vault'))
    await writeFile(path.join(dist, 'vault', 'walker.js'), [
      'import { readFile as readMetadata } from "node:fs/promises"',
      declaration + 'async function readOptional(file) { return (await readMetadata(file)).toString() }',
      'async function readRules(file) { return (await readOptional(file)).split("\\n") }',
      'export const walkVault = path => readRules(path)',
      extra,
    ].join('\n'))
    const transform = path.join(dist, 'export', 'transform.js')
    await writeFile(transform, [
      'import { readFile as boundRead } from "node:fs/promises"',
      'import { walkVault } from "../vault/walker.js"',
      'export const loadNote = async file => (await boundRead(file)).toString() + await walkVault(".gitignore")',
    ].join('\n'))
    await assert.rejects(build(markdownExportBuildTarget(root, { production: true })), /walker\.js.*库边界/)
  })
}

async function linkFixtureNote(target, alias) {
  try {
    await symlink(target, alias, 'file')
  } catch (error) {
    if (process.platform !== 'win32' || error.code !== 'EPERM') throw error
    // 无文件符号链接权限时，仍可用以 .md 命名的 junction 验证读前拒绝。
    await symlink(path.dirname(target), alias, 'junction')
  }
}

test('真实锁定引擎检查笔记和附件库边界，不改变忽略规则', async (t) => {
  const { root } = await fixture(t)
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

  const exportNote = (startAt, destination, vaultIdentity, source = vault) => exportVault({
    source, startAt, destination, ignoreFile: '.export-ignore', hidden: false, noGit: true,
    frontmatter: 'auto', skipTags: [], onlyTags: [], noRecursiveEmbeds: false, preserveMtime: false,
    missingSection: 'skip', comments: 'keep', failFast: false, hardLinebreaks: false,
    renderers: [], diagramFormat: 'svg', diagramBins: new Map(),
  }, undefined, vaultIdentity)

  await t.test('真实 bundle 拒绝已预检但被同路径替换的库根', async () => {
    const source = path.join(root, 'pinned')
    const note = path.join(source, 'Note.md')
    const output = path.join(root, 'pinned.export.md')
    await mkdir(source)
    const canonicalRoot = await realpath(source)
    const { dev, ino } = await stat(source, { bigint: true })
    await rename(source, source + '-original')
    await mkdir(source)
    await writeFile(note, 'Unrelated replacement vault\n')
    await assert.rejects(exportNote(note, output, { canonicalRoot, dev, ino }, source), {
      code: 'VSIDIAN_NOTE_OUTSIDE_VAULT', relativePath: '.',
    })
    await assert.rejects(readFile(output), { code: 'ENOENT' })
  })

  await t.test('真实 bundle 拒绝中间目录跳出库，诊断仍使用库内相对路径', async () => {
    const parent = path.join(vault, 'Intermediate')
    const alias = path.join(parent, 'Linked')
    const note = path.join(alias, 'Sample.md')
    const output = path.join(root, 'intermediate.export.md')
    await mkdir(parent)
    await symlink(sibling, alias, process.platform === 'win32' ? 'junction' : 'dir')
    await assert.rejects(exportNote(note, output), {
      code: 'VSIDIAN_NOTE_OUTSIDE_VAULT', relativePath: path.relative(vault, note),
    })
    await assert.rejects(readFile(output), { code: 'ENOENT' })
  })

  await t.test('隐藏或明确排除的目录不阻断普通导出', async () => {
    const note = path.join(vault, 'Main.md')
    const output = path.join(root, 'main.export.md')
    await writeFile(path.join(vault, '.export-ignore'), 'excluded/\n!Attachments/Outside.png\n')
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

  await t.test('目录导出复制库内附件，但不泄漏指向库外的非 Markdown 附件', async () => {
    const source = path.join(vault, 'Attachments')
    const output = path.join(root, 'attachments.export')
    const alias = path.join(source, 'Outside.png')
    await mkdir(source)
    await mkdir(output)
    await writeFile(path.join(source, 'Local.png'), Buffer.from([137, 80, 78, 71]))
    await linkFixtureNote(sample, alias)
    await assert.rejects(exportNote(source, output), {
      code: 'VSIDIAN_NOTE_OUTSIDE_VAULT', relativePath: path.relative(vault, alias),
    })
    assert.deepEqual(await readFile(path.join(output, 'Local.png')), Buffer.from([137, 80, 78, 71]))
    await assert.rejects(readFile(path.join(output, 'Outside.png')), { code: 'ENOENT' })
  })

  await t.test('宿主会话与真实引擎联合：单篇保留干净图稿链接，目录只导出新图及范围内文件', async t => {
    const hostBundle = path.join(outDir, 'host-fixture.cjs')
    await build({
      absWorkingDir: project, bundle: true, platform: 'node', target: 'node18', format: 'cjs', outfile: hostBundle,
      stdin: { resolveDir: project, contents: [
        'export { createMarkdownExportRunner, createMarkdownExportDirectoryRunner, readMarkdownExportSettings } from "./src/host/markdownExport/engine.ts"',
        'export { exportSavedMarkdownNote, exportSavedMarkdownDirectory } from "./src/host/markdownExport/workflow.ts"',
        'export { AddonExportConverterService } from "./src/host/addons/addonExportConverters.ts"',
        'export { prepareExportBatch } from "./src/host/exportPreflight.ts"',
        'export { PermissionService } from "./src/host/permissionService.ts"',
        'export { RendererReferences } from "./src/host/rendererReferences.ts"',
        'export { installHostLocale } from "./src/shared/locales/index.ts"',
      ].join('\n') },
    })
    const { createMarkdownExportRunner, createMarkdownExportDirectoryRunner, exportSavedMarkdownNote, exportSavedMarkdownDirectory,
      readMarkdownExportSettings, AddonExportConverterService, installHostLocale } = createRequire(import.meta.url)(hostBundle)
    installHostLocale('en')
    const converters = new AddonExportConverterService()
    const services = { converters, resolveTheme: theme => theme }
    for (const when of ['dispose', 'destination-check', 'unrelated']) {
      await t.test(`#807 暂存到发布之间撤权：${when}`, async () => {
        const { prepareExportBatch, PermissionService, RendererReferences } = createRequire(import.meta.url)(hostBundle)
        const vault = path.join(root, 'revocation-' + when)
        const destinationDir = vault + '-out'
        const source = path.join(vault, 'A.md')
        const target = path.join(root, 'protected.svg')
        const svg = '<svg>private</svg>'
        await mkdir(path.join(vault, '.git'), { recursive: true })
        await mkdir(destinationDir)
        await writeFile(source, '~~~plot\n../protected.svg\n~~~')
        await writeFile(target, svg)
        let grants = []
        const permissions = new PermissionService('local', {
          read: () => grants, write: async rows => { grants = rows },
        }, () => undefined)
        const request = { operation: 'read', consumer: 'addon:fixture.plot', source, target }
        const used = await permissions.grant(request, 'file')
        const unrelated = await permissions.grant({ ...request, source: path.join(vault, 'B.md') }, 'file')
        assert.ok(used && unrelated)
        const registry = new AddonExportConverterService()
        let disposed = 0, reads = 0
        registry.registerAddonConverter('fixture.plot', {
          id: 'plot', kind: 'code-fence', title: 'Plot', languages: ['plot'], formats: ['svg'],
          preflight: ({ target }) => ({ reads: [target.source] }),
          createSession: () => ({
            async convert({ output, target, format }) {
              const result = await output.read(target.source)
              if (result.status !== 'allowed') return { ok: false, reason: result.status }
              reads++
              return { ok: true, format, bytes: result.bytes }
            },
            async dispose() {
              disposed++
              await Promise.resolve()
              if (when === 'dispose') await permissions.revoke(used)
              if (when === 'unrelated') await permissions.revoke(unrelated)
            },
          }),
        })
        const run = createMarkdownExportDirectoryRunner(root, {
          ...services, converters: registry,
          prepare: (fences, context) => prepareExportBatch({
            permissions, references: new RendererReferences(permissions, async () => assert.fail()),
            rootOf: () => vault, choose: async () => assert.fail(),
          }, fences, context),
        })
        let calls = 0
        const work = exportSavedMarkdownDirectory({
          workspaceRoot: vault, startAt: vault, destinationDir,
          beforeRun() {
            // 另一窗口修改共享记录，只能通过发布阶段的 refresh 发现。
            if (++calls === 2 && when === 'destination-check') grants = []
          },
        }, run)
        if (when === 'unrelated') {
          await work
          const markdown = await readFile(path.join(destinationDir, 'A.md'), 'utf8')
          const [, image] = markdown.match(/!\[.*?\]\((assets\/[^)]+)\)/)
          assert.equal(await readFile(path.join(destinationDir, image), 'utf8'), svg)
        } else {
          await assert.rejects(work, { code: 'failed', message: /permissions were revoked during export/ })
          assert.deepEqual(await readdir(destinationDir), [])
        }
        assert.equal(reads, 1)
        assert.equal(disposed, 1)
      })
    }
    await t.test('#807 只预检实际展开的围栏；同码嵌入按原笔记位置出图、拒绝或取消', async () => {
      const { prepareExportBatch, PermissionService, RendererReferences } = createRequire(import.meta.url)(hostBundle)
      const vault = path.join(root, 'fence-vault')
      const startAt = path.join(vault, 'a')
      const a = path.join(startAt, 'A.md')
      const b = path.join(vault, 'b', 'B.md')
      const fence = '~~~~~Plot  dark  \n./same.svg\n~~~~~'
      const before = '# 图形 🏁\n\n'
      const note = [before + fence, '![[../b/B#Inside]]', '![[../b/B#Inside]]', '~~~old\nx\n~~~',
        '~~~mermaid\ngraph TD; A-->B\n~~~'].join('\n\n')
      const header = ['---', 'title: B', '---', '~~~plot', 'unselected', '~~~', '# Inside', '%%',
        '~~~plot', 'hidden', '~~~', '%%', ''].join('\n')
      const embedded = header + fence + '\n\n# Outside\n\n' + fence
      await mkdir(path.join(vault, '.git'), { recursive: true })
      await mkdir(startAt)
      await mkdir(path.dirname(b))
      await writeFile(a, note)
      await writeFile(path.join(root, 'external.csv'), 'ok')
      for (const [file, label] of [[a, 'A-61'], [b, 'B-93']]) {
        await writeFile(path.join(path.dirname(file), 'same.svg'), '<svg>' + label + '</svg>')
      }
      const registry = new AddonExportConverterService()
      const planned = [], rendered = [], prompts = [], legacy = []
      const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aC1sAAAAASUVORK5CYII=', 'base64')
      const permissions = new PermissionService('local', { read: () => [], write: async () => assert.fail() }, () => undefined)
      const references = new RendererReferences(permissions, async () => assert.fail())
      let action
      const options = {
        ...services, converters: registry,
        prepare: (fences, context) => prepareExportBatch({
          permissions, references, rootOf: () => vault,
          async choose(rows) {
            prompts.push(rows.map(row => row.source))
            // 确认期间磁盘换版；本次旧的出现顺序、源码、行号和目标不能漂移。
            await writeFile(b, '# Changed\n\n~~~plot\nnew\n~~~')
            return action === 'cancel' ? undefined : rows.filter(row => action !== 'partial' || row.source === a)
          },
        }, fences, context),
      }
      registry.registerAddonConverter('fixture.plot', {
        id: 'plot', kind: 'code-fence', title: 'Plot', languages: ['plot'], formats: ['svg', 'png'],
        preflight(request) {
          planned.push(request)
          return { reads: [request.target.source, '../../external.csv'] }
        },
        createSession: () => ({
          async convert({ output, ...request }) {
            rendered.push(request)
            if (action === 'fail') return { ok: false, reason: 'declined' }
            const ref = await output.read(request.target.source)
            if (ref.status !== 'allowed') return { ok: false, reason: ref.status }
            return { ok: true, format: request.format, bytes: request.format === 'png' ? png : ref.bytes, alt: 'plot' }
          },
          dispose() {},
        }),
      })
      registry.registerAddonConverter('fixture.legacy', {
        id: 'old', kind: 'code-fence', title: 'Old', languages: ['old', 'mermaid'], formats: ['svg'],
        createSession: () => ({
          async convert(request) {
            legacy.push(request)
            return { ok: true, format: 'svg', bytes: Buffer.from('<svg>old</svg>'), alt: 'legacy' }
          },
          dispose() {},
        }),
      })
      const run = createMarkdownExportDirectoryRunner(root, options)
      await writeFile(b, embedded)
      const single = path.join(root, 'preflight-single.md')
      await createMarkdownExportRunner(root, options)({ vaultRoot: vault, source: a, destination: single })
      assert.equal((await readFile(single, 'utf8')).split('./same.svg').length - 1, 3)
      assert.equal(planned.length + prompts.length + rendered.length + legacy.length, 0)
      for (action of ['all', 'partial', 'fail', 'cancel', 'off', 'expired']) {
        await writeFile(b, embedded.replaceAll('\n', '\r\n'))
        planned.length = rendered.length = prompts.length = legacy.length = 0
        const output = path.join(root, 'preflight-' + action)
        await mkdir(output)
        const settings = { ...readMarkdownExportSettings(), comments: 'strip', diagramTheme: 'dark',
          diagramFormat: action === 'partial' ? 'png' : 'svg', convertEmbeddedDrawings: action !== 'off' }
        const work = exportSavedMarkdownDirectory({
          workspaceRoot: vault, startAt, destinationDir: output, settings,
          onProgress({ completed, total }) {
            if (action === 'expired' && total && completed === total) registry.clearAddon('fixture.plot')
          },
        }, run)
        if (action === 'expired') {
          await assert.rejects(work, { code: 'failed', message: /permissions were revoked during export/ })
          assert.deepEqual(await readdir(output), [])
          continue
        }
        if (action === 'cancel') {
          await assert.rejects(work, { code: 'cancelled' })
          assert.deepEqual(await readdir(output), [])
          assert.equal(rendered.length, 0)
          continue
        }
        const result = await work
        const text = await readFile(path.join(output, 'A.md'), 'utf8')
        assert.equal(result.failed, 0, JSON.stringify(result))
        assert.equal(legacy.length, 1)
        assert.equal(legacy[0].target.source, 'x\n')
        assert.equal('location' in legacy[0] || 'output' in legacy[0], false)
        assert.match(text, /!\[legacy\]/)
        assert.match(text, /graph TD; A-->B/)
        assert.doesNotMatch(text, /Changed|hidden|unselected|Outside|declined/)
        if (action === 'off') {
          assert.equal(planned.length + prompts.length + rendered.length, 0)
          assert.equal(text.split(fence).length - 1, 3)
          assert.deepEqual(result.warnings, [])
          continue
        }
        assert.deepEqual(prompts, [[a, b]])
        assert.deepEqual(planned.map(({ target, location }) => [target.notePath, location.from, target.source]), [
          [a, before.length, './same.svg'], [b, header.length, './same.svg'], [b, header.length, './same.svg'],
        ])
        assert.ok(planned.every(r => r.location.purpose === 'markdown' && r.theme === 'dark' && r.format === settings.diagramFormat))
        assert.equal(planned[1].location.version, planned[2].location.version)
        assert.deepEqual(rendered, action === 'partial' ? planned.slice(0, 1) : planned)
        const assets = [...text.matchAll(/!\[plot\]\(([^)]+)\)/g)].map(match => match[1])
        assert.ok(assets.every(file => file.endsWith('.' + settings.diagramFormat)))
        const expected = action === 'all' ? ['A-61', 'B-93', 'B-93'] : action === 'partial' ? ['A-61'] : []
        assert.deepEqual(await Promise.all(assets.map(file => readFile(path.join(output, file)))),
          expected.map(label => settings.diagramFormat === 'png' ? png : Buffer.from('<svg>' + label + '</svg>')))
        assert.equal(text.split(fence).length - 1, 3 - expected.length)
        assert.equal(result.warnings.filter(w => w.includes('b/B.md:13')).length, action === 'all' ? 0 : 2)
        if (action === 'fail') {
          assert.equal(result.warnings.filter(w => w.includes('declined')).length, 3)
          assert.ok(result.warnings.some(w => w.includes('a/A.md:3') && !w.includes('a/A.md#')))
          assert.equal(result.warnings.filter(w => w.includes('b/B.md:13 (embedded in a/A.md, #')).length, 2)
        }
      }
    })
    await t.test('#807 旧围栏转换器获得内层真实路径；同码不同来源不复用，预检型组件不执行未闭合围栏', async () => {
      const vaultRoot = path.join(root, 'legacy-vault')
      const destination = path.join(root, 'legacy-output')
      const startAt = path.join(vaultRoot, 'a')
      const a = path.join(startAt, 'A.md')
      const b = path.join(vaultRoot, 'b', 'B.md')
      await mkdir(path.join(vaultRoot, '.git'), { recursive: true })
      await mkdir(startAt)
      await mkdir(path.dirname(b))
      await mkdir(destination)
      const old = '~~~old\n./same.svg\n~~~'
      await writeFile(a, [old, '![[../b/B]]', '~~~plot\nexample'].join('\n\n'))
      await writeFile(b, old)
      const registry = new AddonExportConverterService()
      registry.registerAddonConverter('fixture.legacy', {
        id: 'old', kind: 'code-fence', title: 'Old', languages: ['old'], formats: ['svg'],
        createSession: () => ({
          async convert({ target, format }) {
            return { ok: true, format, bytes: Buffer.from(path.basename(target.notePath)), alt: 'old' }
          },
          dispose() {},
        }),
      })
      registry.registerAddonConverter('fixture.plot', {
        id: 'plot', kind: 'code-fence', title: 'Plot', languages: ['plot'], formats: ['svg'],
        preflight: () => ({}), createSession: () => assert.fail('未闭合围栏不可执行'),
      })
      const result = await createMarkdownExportDirectoryRunner(root, {
        ...services, converters: registry, prepare: () => assert.fail('预检不能根据未闭合围栏发起授权'),
      })({ vaultRoot, startAt, destination })
      const text = await readFile(path.join(destination, 'A.md'), 'utf8')
      const images = [...text.matchAll(/!\[old\]\(([^)]+)\)/g)].map(match => match[1])
      assert.deepEqual(await Promise.all(images.map(file => readFile(path.join(destination, file), 'utf8'))), ['A.md', 'B.md'])
      assert.ok(result.warnings.some(message => message.includes('a/A.md:7')))
      assert.match(text, /example/)
    })
    await t.test('宿主与预检使用同一个库根身份，不能改用临时换入的库', async () => {
      const workspaceRoot = path.join(root, 'drift-workspace')
      const vault = path.join(workspaceRoot, 'vault')
      const source = path.join(vault, 'Note.md')
      const destination = path.join(root, 'drift.export.md')
      await mkdir(path.join(vault, '.obsidian'), { recursive: true })
      await writeFile(source, 'Original vault note\n')
      await assert.rejects(exportSavedMarkdownNote({
        workspaceRoot, source, destination,
        beforeRun() {
          renameSync(vault, vault + '-original')
          mkdirSync(vault)
          writeFileSync(source, 'Unrelated vault note\n')
        },
      }, createMarkdownExportRunner(root, services)), { code: 'outside-vault', relativePath: '.' })
      await assert.rejects(readFile(destination), { code: 'ENOENT' })
    })
    const library = path.join(root, 'host-vault')
    const folder = path.join(library, 'Notes')
    const source = path.join(folder, 'Main.md')
    const record = '{"elements":[{"text":"RAW_DRAWING"}]}'
    const legacySvg = '<svg><!-- stale --></svg>'
    const legacyPng = Buffer.from([137, 80, 78, 71, 99])
    const regularSvg = '<svg><!-- independent --></svg>'
    const regularPng = Buffer.from([137, 80, 78, 71, 5])
    await mkdir(folder, { recursive: true })
    // 隔离测试库，使外层工作树的 Git 忽略规则不影响夹具清单。
    await mkdir(path.join(library, '.git'))
    await writeFile(source, [
      '---', 'title: Example', '---', '# Main', '%%secret%%', '',
      '![[Board.excalidraw|Custom label]]', '', '![[Plain|Other label]]', '',
      '![Inline suffix](Board.excalidraw.md)', '', '![Inline marker](Plain.md)', '',
      '![Reference suffix][board-ref]', '', '![Reference marker][plain-ref]', '',
      '![PNG image](Picture.png)', '', '![SVG image][picture-svg]', '',
      '![Raw twin](Twin.excalidraw)', '', '![Marked twin](Twin.md)', '',
      '![[../Outside.excalidraw|Outside]]', '', '![[Regular]]', '',
      '```mermaid', 'graph TD; A-->B', '```', '',
      '[board-ref]: Board.excalidraw.md', '[plain-ref]: Plain.md', '[picture-svg]: Picture.svg', '',
    ].join('\n'))
    await writeFile(path.join(folder, 'Board.excalidraw.md'), '```json\n' + record + '\n```\n')
    await writeFile(path.join(folder, 'Board.excalidraw.svg'), legacySvg)
    await writeFile(path.join(folder, 'Board.excalidraw.png'), legacyPng)
    await writeFile(path.join(folder, 'Plain.md'), '---\nexcalidraw-plugin: parsed\n---\n' + record)
    await writeFile(path.join(folder, 'Twin.excalidraw'), record)
    await writeFile(path.join(folder, 'Twin.md'), '---\n"excalidraw-plugin": parsed\n---\n' + record)
    await writeFile(path.join(folder, 'NestedKey.md'), '---\nmeta:\n  excalidraw-plugin: parsed\n---\n\nNested key is ordinary.\n')
    await writeFile(path.join(folder, 'BlockText.md'), '---\nmeta: |\n  excalidraw-plugin: parsed\n---\n\nBlock text is ordinary.\n')
    await writeFile(path.join(folder, 'Regular.md'), 'Regular note body.\n')
    await writeFile(path.join(folder, 'Attachment.txt'), 'Regular attachment.\n')
    await writeFile(path.join(folder, 'Picture.png'), regularPng)
    await writeFile(path.join(folder, 'Picture.svg'), regularSvg)
    await writeFile(path.join(library, 'Outside.excalidraw'), record)

    const settings = readMarkdownExportSettings({
      'markdownExport.comments': 'strip', 'markdownExport.frontmatter': 'never', 'markdownExport.renderMermaid': true,
    })
    const single = path.join(root, 'clean-single.md')
    const singleResult = await createMarkdownExportRunner(root, services)({
      vaultRoot: library, source, destination: single, settings,
    })
    const note = await readFile(single, 'utf8')
    assert.match(note, /\[Custom label\]\(Board\.excalidraw\.md\)/)
    assert.match(note, /\[Other label\]\(Plain\.md\)/)
    const nativeLinks = [
      ['Inline suffix', 'Board.excalidraw.md', 'Board.excalidraw.svg'],
      ['Reference suffix', 'Board.excalidraw.md', 'Board.excalidraw.svg'],
      ['Inline marker', 'Plain.md', 'Plain.svg'],
      ['Reference marker', 'Plain.md', 'Plain.svg'],
    ]
    for (const [alias, original] of nativeLinks) {
      assert.ok(note.includes(`[${alias}](${original})`), note)
      assert.ok(!note.includes(`![${alias}]`), note)
      assert.ok(singleResult.warnings.includes(`Embedded drawing kept as a link in the single-note export: Notes/${original}`))
    }
    assert.match(note, /!\[PNG image\]\(Picture\.png\)/)
    assert.match(note, /!\[SVG image\]\[picture-svg\]/)
    assert.match(note, /\[picture-svg\]: Picture\.svg/)
    assert.match(note, /Regular note body\./)
    assert.match(note, /graph TD; A-->B/)
    assert.doesNotMatch(note, /RAW_DRAWING|not rendered|secret|title: Example/)
    assert.equal(new Set(singleResult.warnings).size, 5)

    const registerDrawing = (service, ok) => service.registerAddonConverter('fixture.drawing', {
      id: 'drawing', title: 'Drawing', kind: 'embed-file', formats: ['svg'],
      matches: target => target.detectedKind === 'excalidraw',
      createSession: () => ({
        convert: async ({ target }) => ok
          ? { ok: true, format: 'svg', bytes: Buffer.from(`<svg><!-- converted ${path.basename(target.fsPath)} --></svg>`) }
          : { ok: false, reason: 'Drawing fixture declined to render' },
        dispose() {},
      }),
    })
    registerDrawing(converters, true)
    converters.registerBuiltinConverter({
      id: 'fixture.mermaid', title: 'Mermaid', kind: 'code-fence', languages: ['mermaid'], formats: ['svg'],
      createSession: () => ({
        convert: async () => ({ ok: false, reason: 'Renderer rejected source' }), dispose() {},
      }),
    })
    const directory = path.join(root, 'clean-directory')
    await mkdir(directory)
    const result = await createMarkdownExportDirectoryRunner(root, services)({
      vaultRoot: library, startAt: folder, destination: directory, settings,
    })
    assert.deepEqual({ total: result.total, written: result.written, skipped: result.skipped, failed: result.failed },
      { total: 13, written: 7, skipped: 6, failed: 0 })
    const convertedNote = await readFile(path.join(directory, 'Main.md'), 'utf8')
    assert.match(convertedNote, /!\[Custom label\]\(Board\.excalidraw\.svg\)/)
    assert.match(convertedNote, /!\[Other label\]\(Plain\.svg\)/)
    for (const [alias, original, asset] of nativeLinks) {
      assert.ok(convertedNote.includes(`![${alias}](${asset})`), convertedNote)
      assert.equal(await readFile(path.join(directory, asset), 'utf8'), `<svg><!-- converted ${original} --></svg>`)
    }
    const twinAssets = []
    for (const [alias, original] of [['Raw twin', 'Twin.excalidraw'], ['Marked twin', 'Twin.md']]) {
      const markup = convertedNote.match(new RegExp(`!\\[${alias}\\]\\(([^)]+\\.svg)\\)`))
      assert.ok(markup, convertedNote)
      twinAssets.push(markup[1])
      assert.equal(await readFile(path.join(directory, markup[1]), 'utf8'), `<svg><!-- converted ${original} --></svg>`)
    }
    assert.notEqual(twinAssets[0].toLowerCase(), twinAssets[1].toLowerCase())
    assert.match(convertedNote, /^Outside$/m)
    assert.match(convertedNote, /graph TD; A-->B/)
    assert.doesNotMatch(convertedNote, /RAW_DRAWING|not rendered|Renderer rejected source/)
    assert.ok(result.warnings.includes(
      'Embedded drawing "Outside.excalidraw" is outside the export folder; embeds keep display text only, without a link.',
    ), result.warnings.join('\n'))
    assert.ok(result.warnings.some(warning => warning.includes('Renderer rejected source')))
    assert.match(await readFile(path.join(directory, 'Board.excalidraw.svg'), 'utf8'), /converted/)
    assert.equal(await readFile(path.join(directory, 'Attachment.txt'), 'utf8'), 'Regular attachment.\n')
    assert.match(await readFile(path.join(directory, 'NestedKey.md'), 'utf8'), /Nested key is ordinary\./)
    assert.match(await readFile(path.join(directory, 'BlockText.md'), 'utf8'), /Block text is ordinary\./)
    assert.deepEqual(await readFile(path.join(directory, 'Picture.png')), regularPng)
    assert.equal(await readFile(path.join(directory, 'Picture.svg'), 'utf8'), regularSvg)
    for (const file of ['Board.excalidraw.md', 'Plain.md', 'Twin.excalidraw', 'Twin.md', 'Board.excalidraw.png', 'Outside.excalidraw']) {
      await assert.rejects(readFile(path.join(directory, file)), { code: 'ENOENT' })
    }

    await t.test('原生图片和 Wiki 嵌入直接引用旧伴生图时，指向真实发布的避让后 PNG', async () => {
      const vault = path.join(root, 'companion-vault')
      const output = path.join(root, 'companion-output')
      const old = 'Board.excalidraw.svg'
      const asset = 'Board.excalidraw.md.png'
      await mkdir(path.join(vault, '.git'), { recursive: true })
      await mkdir(path.join(vault, 'Board.excalidraw.png'))
      await mkdir(output)
      await writeFile(path.join(vault, 'Board.excalidraw.md'), '```json\n' + record + '\n```\n')
      await writeFile(path.join(vault, old), legacySvg)
      await writeFile(path.join(vault, 'Board.excalidraw.png', 'keep.txt'), 'Independent attachment')
      await writeFile(path.join(vault, 'Other.md'), [
        `![](${old})`, '', `![[${old}|Old diagram]]`, '',
      ].join('\n'))
      const converters = new AddonExportConverterService()
      converters.registerAddonConverter('fixture.png', {
        id: 'drawing', title: 'Drawing', kind: 'embed-file', formats: ['png'],
        matches: target => target.detectedKind === 'excalidraw',
        createSession: () => ({
          convert: async () => ({ ok: true, format: 'png', bytes: regularPng }), dispose() {},
        }),
      })
      const result = await exportSavedMarkdownDirectory({
        workspaceRoot: vault, startAt: vault, destinationDir: output, settings: { ...settings, diagramFormat: 'png' },
      }, createMarkdownExportDirectoryRunner(root, { ...services, converters }))
      assert.equal(result.failed, 0)
      const note = await readFile(path.join(output, 'Other.md'), 'utf8')
      assert.ok(note.includes(`![](${asset})`), note)
      assert.ok(note.includes(`![Old diagram](${asset})`), note)
      assert.ok(!note.includes(old), note)
      assert.deepEqual(await readFile(path.join(output, asset)), regularPng)
      await assert.rejects(readFile(path.join(output, old)), { code: 'ENOENT' })
      assert.equal(await readFile(path.join(output, 'Board.excalidraw.png', 'keep.txt'), 'utf8'), 'Independent attachment')
    })

    for (const [scenario, prefix, diagramFormat] of [
      ['disabled', 'Embedded drawing conversion is off: "Notes/Board.excalidraw.md".', 'png'],
      ['missing', 'No enabled add-on can convert "Notes/Board.excalidraw.md".', 'svg'],
      ['failed', 'Could not convert "Notes/Board.excalidraw.md": Drawing fixture declined to render.', 'svg'],
    ]) {
      await t.test(`图稿转换${scenario}时，落盘链接指向实际复制的 ${diagramFormat.toUpperCase()} 伴生图`, async () => {
        const service = new AddonExportConverterService()
        if (scenario !== 'missing') registerDrawing(service, false)
        const output = path.join(root, `degraded-${scenario}`)
        await mkdir(output)
        const result = await exportSavedMarkdownDirectory({
          workspaceRoot: library, startAt: folder, destinationDir: output,
          settings: { ...settings, diagramFormat, convertEmbeddedDrawings: scenario !== 'disabled' },
        }, createMarkdownExportDirectoryRunner(root, { ...services, converters: service }))
        assert.equal(result.failed, 0)
        assert.deepEqual((await readdir(output)).sort(), [
          'Attachment.txt', 'BlockText.md', 'Board.excalidraw.png', 'Board.excalidraw.svg', 'Main.md',
          'NestedKey.md', 'Picture.png', 'Picture.svg', 'Regular.md',
        ])
        const notePath = path.join(output, 'Main.md')
        const note = await readFile(notePath, 'utf8')
        const link = /^\[Reference suffix\]\(([^)]+)\)$/m.exec(note)
        const companion = `Board.excalidraw.${diagramFormat}`
        assert.ok(link, note)
        assert.equal(link[1], companion)
        assert.deepEqual(await readFile(path.resolve(path.dirname(notePath), decodeURIComponent(link[1]))),
          diagramFormat === 'svg' ? Buffer.from(legacySvg) : legacyPng)
        assert.doesNotMatch(note, /!\[Reference suffix\]|RAW_DRAWING/)
        const warning = `${prefix} Embeds and wikilinks fall back to the retained companion "Notes/${companion}".`
        assert.ok(result.warnings.includes(warning), result.warnings.join('\n'))
      })
    }

    await t.test('未被引用的图稿读取失败时，日志保留原因且不声称创建了链接', async () => {
      const vault = path.join(root, 'unreadable-drawing-vault')
      const output = path.join(root, 'unreadable-drawing-output')
      const drawing = path.join(vault, 'Unreferenced.excalidraw.md')
      const companion = 'Unreferenced.excalidraw.svg'
      await mkdir(path.join(vault, '.git'), { recursive: true })
      await mkdir(output)
      await writeFile(drawing, record)
      await writeFile(path.join(vault, companion), legacySvg)
      await writeFile(path.join(vault, 'Main.md'), '# Ordinary note\n')
      const result = await createMarkdownExportDirectoryRunner(root, services)({
        vaultRoot: vault, startAt: vault, destination: output, settings,
        onProgress({ diagram }) {
          if (diagram?.language !== 'excalidraw') return
          // 扫描已识别图稿，随后读取时以目录替代文件，避免依赖平台权限设置。
          renameSync(drawing, drawing + '.bak')
          mkdirSync(drawing)
        },
      })
      assert.equal(result.failed, 0)
      assert.deepEqual(result.warnings, [
        'Could not convert "Unreferenced.excalidraw.md": Export source is not a regular file. ' +
        'Embeds and wikilinks fall back to the retained companion "Unreferenced.excalidraw.svg".',
      ])
      assert.deepEqual((await readdir(output)).sort(), ['Main.md', companion])
      assert.equal((await readFile(path.join(output, 'Main.md'), 'utf8')).trim(), '# Ordinary note')
      assert.equal(await readFile(path.join(output, companion), 'utf8'), legacySvg)
    })

    await t.test('图稿降级时嵌入与双链只保留显示文本，原生链接不改写', async () => {
      const vault = path.join(root, 'text-fallback-vault')
      const startAt = path.join(vault, 'Notes')
      const output = path.join(root, 'text-fallback-output')
      await mkdir(path.join(vault, '.git'), { recursive: true })
      await mkdir(startAt)
      await mkdir(output)
      await writeFile(path.join(startAt, 'Main.md'), [
        '![[Unrendered.excalidraw.md|Drawing without a companion]]', '',
        '[[Unrendered.excalidraw.md|Wikilink without a companion]]', '',
        '[Link](Unrendered.excalidraw.md)', '',
        '![Drawing outside the folder](../Outside.excalidraw.md)', '',
      ].join('\n'))
      await writeFile(path.join(startAt, 'Unrendered.excalidraw.md'), record)
      await writeFile(path.join(vault, 'Outside.excalidraw.md'), record)
      await writeFile(path.join(vault, 'Outside.excalidraw.svg'), legacySvg)

      const result = await exportSavedMarkdownDirectory({
        workspaceRoot: vault, startAt, destinationDir: output, settings,
      }, createMarkdownExportDirectoryRunner(root, { ...services, converters: new AddonExportConverterService() }))
      assert.equal(result.failed, 0)
      assert.deepEqual(await readdir(output), ['Main.md'])
      const note = await readFile(path.join(output, 'Main.md'), 'utf8')
      assert.deepEqual(note.trim().split(/\n\n+/), [
        'Drawing without a companion', 'Wikilink without a companion', '[Link](Unrendered.excalidraw.md)', 'Drawing outside the folder',
      ])
      assert.ok(result.warnings.includes(
        'No enabled add-on can convert "Notes/Unrendered.excalidraw.md". Embeds and wikilinks keep display text only, without a link.',
      ), result.warnings.join('\n'))
      assert.ok(result.warnings.includes(
        'Embedded drawing "Outside.excalidraw.md" is outside the export folder; embeds keep display text only, without a link.',
      ), result.warnings.join('\n'))
    })

    await t.test('真实输出保留归属不明的伴生图，并分别避让目录和围栏同名附件', async () => {
      const vault = path.join(root, 'asset-vault')
      const output = path.join(root, 'asset-output')
      const source = path.join(vault, 'Main.md')
      const legacyFence = 'Main-dc323e87812ccdb1.svg' // pin 的 dot 默认命名：无附加 info
      const oldFence = '<svg><!-- saved attachment --></svg>'
      const dot = 'digraph { A -> B }'
      await mkdir(path.join(vault, '.git'), { recursive: true })
      await mkdir(path.join(vault, 'Collision.svg'))
      await mkdir(path.join(vault, 'assets'))
      await mkdir(output)
      await writeFile(source, [
        '![Raw Board](Board.excalidraw)', '', '![Marked Board](Board.md)', '',
        '![Directory collision](Collision.md)', '',
        '![Chart inline](chart.svg)', '', '![Chart reference][chart-ref]', '',
        '[![Linked drawing](Wrapped.excalidraw.md)](https://example.com)', '',
        ...['dot', 'dot theme=dark', 'dot theme=light'].flatMap(info => ['```' + info, dot, '```', '']),
        '[chart-ref]: chart.svg', '',
      ].join('\n'))
      await writeFile(path.join(vault, 'Board.excalidraw'), record)
      for (const file of ['Board.md', 'Collision.md']) {
        await writeFile(path.join(vault, file), '---\nexcalidraw-plugin: parsed\n---\n' + record)
      }
      await writeFile(path.join(vault, 'Board.svg'), legacySvg)
      await writeFile(path.join(vault, 'Board.png'), legacyPng)
      await writeFile(path.join(vault, 'Collision.svg', 'cover.png'), regularPng)
      await writeFile(path.join(vault, 'Wrapped.excalidraw.md'), '```json\n' + record + '\n```\n')
      await writeFile(path.join(vault, 'chart.svg'), regularSvg)
      await writeFile(path.join(vault, 'assets', legacyFence), oldFence)

      const converters = new AddonExportConverterService()
      converters.registerAddonConverter('fixture.mixed', {
        id: 'drawing', title: 'Drawing', kind: 'embed-file', formats: ['svg'],
        matches: target => target.detectedKind === 'excalidraw',
        createSession: () => ({
          convert: async ({ target }) => target.relPath === 'Board.md'
            ? { ok: false, reason: 'Marked drawing failed' }
            : { ok: true, format: 'svg', bytes: Buffer.from(`<svg><!-- ${target.relPath} --></svg>`) },
          dispose() {},
        }),
      })
      converters.registerAddonConverter('fixture.chart', {
        id: 'chart', title: 'Chart', kind: 'embed-file', formats: ['png'], extensions: ['.svg'],
        matches: target => target.relPath === 'chart.svg',
        createSession: () => ({
          convert: async () => ({ ok: true, format: 'png', bytes: regularPng }), dispose() {},
        }),
      })
      converters.registerBuiltinConverter({
        id: 'fixture.dot', title: 'Dot', kind: 'code-fence', languages: ['dot'], formats: ['svg'],
        createSession: () => ({
          convert: async ({ target }) => ({
            ok: true, format: 'svg', bytes: Buffer.from(`<svg><!-- ${target.info.trim()} --></svg>`),
          }),
          dispose() {},
        }),
      })
      const hostServices = { ...services, converters }
      const single = path.join(root, 'outer-link.export.md')
      await createMarkdownExportRunner(root, hostServices)({ vaultRoot: vault, source, destination: single, settings })
      const singleNote = await readFile(single, 'utf8')
      assert.match(singleNote, /\[Linked drawing\]\(https:\/\/example\.com\) \[Linked drawing\]\(Wrapped\.excalidraw\.md\)/)
      assert.doesNotMatch(singleNote, /\[\[Linked drawing\]|RAW_DRAWING/)

      const result = await createMarkdownExportDirectoryRunner(root, hostServices)({
        vaultRoot: vault, startAt: vault, destination: output, settings,
      })
      assert.equal(result.failed, 0, JSON.stringify(result))
      assert.ok(result.warnings.includes(
        'Could not convert "Board.md": Marked drawing failed. Embeds and wikilinks keep display text only, without a link.',
      ), result.warnings.join('\n'))
      const note = await readFile(path.join(output, 'Main.md'), 'utf8')
      assert.match(note, /!\[Raw Board\]\(Board\.excalidraw\.svg\)/)
      assert.match(note, /^Marked Board$/m)
      assert.doesNotMatch(note, /!\[Marked Board\]|RAW_DRAWING/)
      assert.match(note, /!\[Directory collision\]\(Collision\.md\.svg\)/)
      assert.match(note, /!\[Chart inline\]\(chart\.png\)/)
      assert.match(note, /!\[Chart reference\]\(chart\.png\)/)
      assert.match(note, /\[!\[Linked drawing\]\(Wrapped\.excalidraw\.svg\)\]\(https:\/\/example\.com\)/)
      for (const file of ['Board.excalidraw', 'Board.md', 'Collision.md', 'Wrapped.excalidraw.md', 'chart.svg']) {
        await assert.rejects(readFile(path.join(output, file)), { code: 'ENOENT' })
      }
      assert.equal(await readFile(path.join(output, 'Board.svg'), 'utf8'), legacySvg)
      assert.deepEqual(await readFile(path.join(output, 'Board.png')), legacyPng)
      assert.equal(await readFile(path.join(output, 'Board.excalidraw.svg'), 'utf8'), '<svg><!-- Board.excalidraw --></svg>')
      assert.deepEqual(await readFile(path.join(output, 'Collision.svg', 'cover.png')), regularPng)
      assert.deepEqual(await readFile(path.join(output, 'chart.png')), regularPng)
      const fences = [...note.matchAll(/!\[[^\]]*\]\(assets\/([^/)]+\.svg)\)/g)].map(match => match[1])
      assert.equal(fences.length, 3, note)
      assert.equal(new Set(fences).size, 3, note)
      assert.ok(!fences.includes(legacyFence), note)
      assert.equal(await readFile(path.join(output, 'assets', legacyFence), 'utf8'), oldFence)
      for (const [index, info] of ['dot', 'dot theme=dark', 'dot theme=light'].entries()) {
        assert.equal(await readFile(path.join(output, 'assets', fences[index]), 'utf8'), `<svg><!-- ${info} --></svg>`)
      }
    })

    // 宿主预先读取 .md 检查 frontmatter；上游会把其中的拒绝包装成文件失败，
    // 单篇和目录仍须还原同一库内相对路径，不能回退到“未知导出失败”。
    const escapedNote = path.join(library, 'Linked.md')
    await linkFixtureNote(sample, escapedNote)
    await writeFile(path.join(library, '.export-ignore'), '!Linked.md\n')
    await writeFile(source, '![[../Linked]]\n')
    const refused = { code: 'outside-vault', relativePath: 'Linked.md' }
    const rejectedOutput = path.join(root, 'refused-host.md')
    await assert.rejects(createMarkdownExportRunner(root, services)({
      vaultRoot: library, source, destination: rejectedOutput, settings,
    }), refused)
    await assert.rejects(readFile(rejectedOutput), { code: 'ENOENT' })
    const rejectedDirectory = path.join(root, 'refused-host-directory')
    await mkdir(rejectedDirectory)
    await assert.rejects(createMarkdownExportDirectoryRunner(root, services)({
      vaultRoot: library, startAt: folder, destination: rejectedDirectory, settings,
    }), refused)
  })
})
