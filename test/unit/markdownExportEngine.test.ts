import { mkdir, mkdtemp, readFile, rm, rmdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { createMarkdownExportDirectoryRunner, createMarkdownExportRunner, MarkdownExportEngineError, readMarkdownExportSettings } from '../../src/host/markdownExport/engine'

const cleanups: (() => Promise<void>)[] = []

async function sandbox() {
  const root = await mkdtemp(join(tmpdir(), 'vsidian-md-export-engine-'))
  const out = join(root, 'out')
  const engine = join(out, 'markdownExportEngine.cjs')
  const destination = join(root, 'staged.md')
  await mkdir(out)
  cleanups.push(async () => {
    for (const file of [engine, destination]) await rm(file, { force: true })
    await rmdir(out)
    await rmdir(root)
  })
  return {
    root,
    input: { vaultRoot: join(root, '笔记 库'), source: join(root, '笔记 库', '单篇.md'), destination },
    install: (code: string) => writeFile(engine, code),
  }
}

afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) await cleanup()
})

describe('内置 Markdown 导出引擎', () => {
  it('把单篇快照的注释、frontmatter 和自定义图表会话交给引擎', async () => {
    const box = await sandbox()
    await box.install([
      "const { writeFile } = require('node:fs/promises');",
      "exports.exportVault = async (options, { emit, createDiagramSession }) => {",
      "  emit({ type: 'start', total: 1 });",
      "  await createDiagramSession({ singleFile: true });",
      "  await writeFile(options.destination, options.comments + ' ' + options.frontmatter);",
      "  emit({ type: 'file-done', path: options.startAt });",
      "  emit({ type: 'end', failed: [] });",
      "};",
    ].join('\n'))
    const sessions: boolean[] = []
    await createMarkdownExportRunner(box.root)({
      ...box.input, settings: readMarkdownExportSettings({
        'markdownExport.comments': 'convert', 'markdownExport.frontmatter': 'never',
      }),
      createDiagramSession: context => { sessions.push(context.singleFile); return undefined },
    })
    expect(sessions).toEqual([true])
    expect(await readFile(box.input.destination, 'utf8')).toBe('convert never')
  })
  it('按需加载构建产物，以 CLI 缺省设置导出一篇并转发进度与警告', async () => {
    const box = await sandbox()
    const run = createMarkdownExportRunner(box.root)
    await box.install(
      "const { writeFile } = require('node:fs/promises');\n" +
      "exports.exportVault = async (options, { emit }) => {\n" +
      "  emit({ type: 'start', total: 1 });\n" +
      "  await writeFile(options.destination, JSON.stringify({ ...options, diagramBins: [...options.diagramBins] }));\n" +
      "  emit({ type: 'warning', path: options.startAt, message: '无法解析的链接' });\n" +
      "  emit({ type: 'file-done', path: options.startAt });\n" +
      "  emit({ type: 'end', failed: [] });\n" +
      "};\n",
    )
    const progress: { completed: number; total: number }[] = []
    const result = await run({ ...box.input, onProgress: event => progress.push(event) })

    expect(JSON.parse(await readFile(box.input.destination, 'utf8'))).toEqual({
      source: box.input.vaultRoot,
      startAt: box.input.source,
      destination: box.input.destination,
      ignoreFile: '.export-ignore',
      hidden: false,
      noGit: false,
      frontmatter: 'auto',
      skipTags: [],
      onlyTags: [],
      noRecursiveEmbeds: false,
      preserveMtime: false,
      missingSection: 'skip',
      comments: 'keep',
      failFast: false,
      hardLinebreaks: false,
      renderers: [],
      diagramFormat: 'svg',
      diagramBins: [],
    })
    expect(result).toEqual({ warnings: ['无法解析的链接'] })
    expect(progress).toEqual([{ completed: 0, total: 1 }, { completed: 1, total: 1 }])
  })

  it('按来源目录解析双链，仅在没有相对命中时补查唯一库内 Markdown 短名', async () => {
    const box = await sandbox()
    const root = box.input.vaultRoot
    const source = join(root, 'notes', 'Start.md')
    const sameFolder = join(root, 'notes', 'Details.md')
    const unique = join(root, 'reference', 'Unique.md')
    const image = join(root, 'notes', 'assets', 'logo.png')
    const rootImage = join(root, 'root-logo.png')
    const drawing = join(root, 'notes', 'Drawing.excalidraw.md')
    const indexedFiles = [
      source, sameFolder, unique, image, rootImage, drawing, join(root, 'Details.md'),
      join(root, 'a', 'Duplicate.md'), join(root, 'b', 'Duplicate.md'),
      join(root, 'reference', 'archive', 'Other.md'),
    ]
    const queries = ['Details.md', 'Details', 'Unique', 'Duplicate', 'archive/Other.md',
      './assets/logo.png', '../root-logo.png', 'logo.png', 'Drawing.excalidraw', join(box.root, 'Outside.md')]
    await box.install([
      "const { writeFile } = require('node:fs/promises');",
      "exports.exportVault = async ({ startAt, destination }, { emit, createWikiTargetResolver }) => {",
      "  emit({ type: 'start', total: 1 });",
      "  const locate = createWikiTargetResolver(" + JSON.stringify(indexedFiles) + ");",
      "  const results = await Promise.all(" + JSON.stringify(queries) + ".map(file => locate(startAt, file)));",
      "  await writeFile(destination, JSON.stringify(results));",
      "  emit({ type: 'file-done', path: startAt });",
      "  emit({ type: 'end', failed: [] });",
      "};",
    ].join('\n'))
    await createMarkdownExportRunner(box.root)({ ...box.input, source })
    expect(JSON.parse(await readFile(box.input.destination, 'utf8'))).toEqual([
      { type: 'found', path: sameFolder }, { type: 'found', path: sameFolder },
      { type: 'found', path: unique }, { type: 'ambiguous' }, { type: 'missing' },
      { type: 'found', path: image }, { type: 'found', path: rootImage },
      { type: 'missing' }, { type: 'found', path: drawing }, { type: 'missing' },
    ])
  })

  it('缺失产物只在运行时报告，并保留载入失败的路径诊断', async () => {
    const box = await sandbox()
    const run = createMarkdownExportRunner(box.root)
    const failure = run(box.input)
    await expect(failure).rejects.toBeInstanceOf(MarkdownExportEngineError)
    await expect(failure).rejects.toMatchObject({
      code: 'engine-unavailable',
      message: expect.stringContaining(join('out', 'markdownExportEngine.cjs')),
    })
  })

  it('构建产物缺少库入口时提供可诊断错误', async () => {
    const box = await sandbox()
    await box.install('exports.checkVault = async () => {}')
    await expect(createMarkdownExportRunner(box.root)(box.input)).rejects.toMatchObject({
      code: 'engine-unavailable',
      message: expect.stringContaining('Missing exportVault'),
    })
  })

  it('文件跳过不算导出成功', async () => {
    const box = await sandbox()
    await box.install(
      "exports.exportVault = async ({ startAt }, { emit }) => {\n" +
      "  emit({ type: 'start', total: 1 });\n" +
      "  emit({ type: 'file-skipped', path: startAt });\n" +
      "  emit({ type: 'end', failed: [] });\n" +
      "};\n",
    )
    await expect(createMarkdownExportRunner(box.root)(box.input)).rejects.toMatchObject({ code: 'skipped' })
  })

  it('库抛出的失败保留根因，预检错误也不依赖开始事件', async () => {
    const box = await sandbox()
    await box.install("exports.exportVault = async () => { throw new Error('找不到笔记库'); };")
    await expect(createMarkdownExportRunner(box.root)(box.input)).rejects.toMatchObject({
      code: 'failed',
      message: '找不到笔记库',
      cause: { message: '找不到笔记库' },
    })
  })

  it('识别引擎的结构化库边界拒绝，只带出库内相对路径和原始错误', async () => {
    const box = await sandbox()
    const refusal = { code: 'VSIDIAN_NOTE_OUTSIDE_VAULT', relativePath: join('笔记', '别名.md') }
    await box.install('exports.exportVault = async () => { throw ' + JSON.stringify(refusal) + '; };')
    const failed = createMarkdownExportRunner(box.root)(box.input)

    await expect(failed).rejects.toBeInstanceOf(MarkdownExportEngineError)
    await expect(failed).rejects.toMatchObject({
      code: 'outside-vault',
      relativePath: refusal.relativePath,
      cause: refusal,
    })
  })

  it('取消优先于迟到的库边界拒绝', async () => {
    const box = await sandbox()
    await box.install(
      "exports.exportVault = async (_options, { emit }) => {\n" +
      "  emit({ type: 'start', total: 1 });\n" +
      "  throw { code: 'VSIDIAN_NOTE_OUTSIDE_VAULT', relativePath: 'note.md' };\n" +
      "};\n",
    )
    const controller = new AbortController()
    await expect(createMarkdownExportRunner(box.root)({
      ...box.input, signal: controller.signal, onProgress: () => controller.abort(),
    })).rejects.toMatchObject({ code: 'cancelled' })
  })

  it('库报告文件失败时，即使 Promise 正常结束也不发布成功', async () => {
    const box = await sandbox()
    await box.install(
      "exports.exportVault = async ({ startAt }, { emit }) => {\n" +
      "  emit({ type: 'start', total: 1 });\n" +
      "  emit({ type: 'file-failed', path: startAt, message: '无法解析 frontmatter' });\n" +
      "  emit({ type: 'end', failed: [startAt] });\n" +
      "};\n",
    )
    await expect(createMarkdownExportRunner(box.root)(box.input)).rejects.toMatchObject({
      code: 'failed',
      message: '无法解析 frontmatter',
    })
  })

  it.each([
    ["emit({ type: 'start', total: 2 });", 'single-note export'],
    ["emit({ type: 'start', total: 1 }); emit({ type: 'file-done', path: startAt + '.other' });", 'requested note'],
    ["emit({ type: 'start', total: 1 }); emit({ type: 'file-done', path: startAt });", 'did not confirm'],
    ["emit({ type: 'start', total: 1 }); emit({ type: 'file-done', path: startAt }); emit({ type: 'end', failed: [startAt] });", 'completion did not match'],
  ])('不将不完整或矛盾的导出事件报告成成功（%s）', async (events, message) => {
    const box = await sandbox()
    await box.install('exports.exportVault = async ({ startAt }, { emit }) => { ' + events + ' };')
    await expect(createMarkdownExportRunner(box.root)(box.input)).rejects.toMatchObject({
      code: 'failed',
      message: expect.stringContaining(message),
    })
  })

  it('提前取消不尝试加载引擎', async () => {
    const box = await sandbox()
    const controller = new AbortController()
    controller.abort()
    await expect(createMarkdownExportRunner(box.root)({ ...box.input, signal: controller.signal }))
      .rejects.toMatchObject({ code: 'cancelled' })
  })

  it('把 AbortSignal 交给引擎，忽略取消后的结果和进度，并等待库返回', async () => {
    const box = await sandbox()
    await box.install(
      "const { writeFile } = require('node:fs/promises');\n" +
      "exports.exportVault = async ({ startAt, destination }, { emit, signal }) => {\n" +
      "  emit({ type: 'start', total: 1 });\n" +
      "  await writeFile(destination, String(signal?.aborted));\n" +
      "  emit({ type: 'file-done', path: startAt });\n" +
      "  emit({ type: 'end', failed: [] });\n" +
      "};\n",
    )
    const controller = new AbortController()
    const progress: number[] = []
    await expect(createMarkdownExportRunner(box.root)({
      ...box.input,
      signal: controller.signal,
      onProgress: event => {
        progress.push(event.completed)
        controller.abort()
      },
    })).rejects.toMatchObject({ code: 'cancelled' })
    expect(progress).toEqual([0])
    expect(await readFile(box.input.destination, 'utf8')).toBe('true')
  })
})

describe('Markdown 目录导出事件', () => {
  it('正常汇总渲染前置事件、单文件失败、跳过和警告，保留真实失败诊断', async () => {
    const box = await sandbox()
    await box.install([
      "const { join } = require('node:path');",
      "exports.exportVault = async ({ startAt }, { emit }) => {",
      "  emit({ type: 'diagram-render', index: 1, total: 1, language: 'excalidraw' });",
      "  emit({ type: 'warning', path: null, message: 'Used SVG' });",
      "  emit({ type: 'start', total: 3 });",
      "  emit({ type: 'file-done', path: join(startAt, 'A.md') });",
      "  emit({ type: 'file-skipped', path: join(startAt, 'Board.excalidraw.md') });",
      "  emit({ type: 'file-failed', path: join(startAt, 'B.md'), message: 'Bad YAML' });",
      "  emit({ type: 'end', failed: [join(startAt, 'B.md')] });",
      "  throw new Error('Aggregate failure from engine');",
      "};",
    ].join('\n'))
    const progress: unknown[] = []
    const errors: string[] = []
    const result = await createMarkdownExportDirectoryRunner(box.root)({
      vaultRoot: box.input.vaultRoot, startAt: join(box.input.vaultRoot, 'Folder'),
      destination: box.input.destination, onProgress: item => progress.push(item), onFileFailure: item => errors.push(item.message),
    })
    expect(result).toEqual({ total: 3, written: 1, skipped: 1, failed: 1, warnings: ['Used SVG'] })
    expect(errors).toEqual(['Bad YAML'])
    expect(progress).toEqual([
      { completed: 0, total: 0, diagram: { language: 'excalidraw', index: 1, total: 1 } },
      ...[0, 1, 2, 3].map(completed => ({ completed, total: 3 })),
    ])
  })

  it.each([
    "emit({ type: 'end', failed: [] });",
    "emit({ type: 'start', total: 2 }); emit({ type: 'end', failed: [] });",
    "emit({ type: 'start', total: 0 }); emit({ type: 'end', failed: ['bad'] });",
  ])('拒绝不一致的目录事件（%s）', async events => {
    const box = await sandbox()
    await box.install("exports.exportVault = async (_options, { emit }) => { " + events + " };")
    await expect(createMarkdownExportDirectoryRunner(box.root)({
      vaultRoot: box.input.vaultRoot, startAt: box.input.vaultRoot, destination: box.input.destination,
    })).rejects.toMatchObject({ code: 'failed' })
  })
})
