import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtemp, readFile, readdir, writeFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { build } from 'esbuild'
import { createBuildBroker } from './buildBroker.mjs'

async function fixture(t) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'vsidian-browser-build-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  return dir
}

test('JS 的 CSS 副产物冲突时保留原有 CSS 字节，且不写入同批其他文件', async t => {
  const dir = await fixture(t)
  const outdir = path.join(dir, 'dist')
  const css = path.join(outdir, 'bundle.css')
  const broker = createBuildBroker({ build })
  await writeFile(path.join(dir, 'original.css'), '.original { color: red }\n')
  await broker({
    outdir, entryNames: 'bundle', bundle: true,
    stdin: { resolveDir: dir, contents: 'import "./original.css"; console.log("original")' },
  })
  const original = await readFile(css)
  assert.match(original.toString(), /color: red/)

  await writeFile(path.join(dir, 'bundle.css'), '.replacement { color: blue }\n')
  await writeFile(path.join(dir, 'independent.js'), 'console.log("independent")\n')
  await assert.rejects(broker({
    absWorkingDir: dir, outdir: 'dist', entryPoints: ['independent.js', 'bundle.css'], bundle: true,
  }), { message: `构建配置冲突: ${css}` })
  assert.deepEqual(await readFile(css), original)
  assert.deepEqual((await readdir(outdir)).sort(), ['bundle.css', 'bundle.js'])
})

test('产物覆盖输入时整批不写盘，显式允许后可覆盖', async t => {
  const dir = await fixture(t)
  const entry = path.join(dir, 'entry.js')
  const original = Buffer.from('// original input\nconsole.log("original")\n')
  await writeFile(entry, original)
  await writeFile(path.join(dir, 'independent.js'), 'console.log("independent")\n')
  const broker = createBuildBroker({ build })
  const options = {
    absWorkingDir: dir, outdir: '.', minify: true, metafile: false,
    entryPoints: { 'extra/independent': './independent.js', entry: './entry.js' },
  }

  await assert.rejects(broker(options), { message: `构建禁止覆盖输入文件: ${entry}` })
  assert.deepEqual(await readFile(entry), original)
  assert.deepEqual((await readdir(dir)).sort(), ['entry.js', 'independent.js'])

  await broker({ ...options, allowOverwrite: true })
  assert.equal(await readFile(entry, 'utf8'), 'console.log("original");\n')
  assert.match(await readFile(path.join(dir, 'extra', 'independent.js'), 'utf8'), /independent/)
})

test('带查询后缀的导入覆盖输入时拒绝，且不登记产物或改写输入', async t => {
  const dir = await fixture(t)
  const input = path.join(dir, 'input.js')
  const original = Buffer.from('// original input\nconsole.log("original")\n')
  await writeFile(input, original)
  const broker = createBuildBroker({ build })
  const options = {
    absWorkingDir: dir, outfile: 'input.js', bundle: true,
    stdin: { resolveDir: dir, contents: 'import "./input.js?flag"' },
  }

  await assert.rejects(broker(options), { message: `构建禁止覆盖输入文件: ${input}` })
  assert.deepEqual(await readFile(input), original)

  // 同一目标的不同配置仍可构建，说明失败的构建未登记产物。
  await broker({ ...options, allowOverwrite: true, write: false })
})

test('未设置 resolveDir 的 stdin 可以输出到与 sourcefile 同名的文件', async t => {
  const dir = await fixture(t)
  const broker = createBuildBroker({ build })
  await broker({
    absWorkingDir: dir, outfile: 'bundle.js',
    stdin: { contents: 'console.log("stdin source")', sourcefile: 'bundle.js' },
  })
  assert.match(await readFile(path.join(dir, 'bundle.js'), 'utf8'), /"stdin source"/)
})

test('并发的相同构建只执行一次，配置差异与新一轮源码变更不误用缓存', async t => {
  const dir = await fixture(t)
  const entry = path.join(dir, 'entry.js'), outfile = path.join(dir, 'bundle.js')
  await writeFile(entry, 'console.log("original")')
  let calls = 0
  const countedBuild = async options => { calls++; return await build(options) }
  const broker = createBuildBroker({ build: countedBuild })
  const options = { entryPoints: [entry], outfile, bundle: true }
  const results = await Promise.all([broker(options), broker({ bundle: true, outfile, entryPoints: [entry] })])
  assert.equal(calls, 1)
  assert.deepEqual(results.map(r => r.cacheHit), [false, true])
  assert.match(await readFile(outfile, 'utf8'), /original/)
  await assert.rejects(broker({ ...options, minify: true }), { message: `构建配置冲突: ${outfile}` })
  assert.equal(calls, 1)
  await broker({ ...options, outfile: path.join(dir, 'min.js'), minify: true })
  assert.equal(calls, 2)
  await writeFile(entry, 'console.log("changed")')
  await createBuildBroker({ build: countedBuild })(options)
  assert.equal(calls, 3)
  assert.match(await readFile(outfile, 'utf8'), /changed/)
})

test('不同 outdir 并发构建同一入口，各自写出入口、拆包和 source map', async t => {
  const dir = await fixture(t)
  await writeFile(path.join(dir, 'mermaidEntry.js'), 'import("./diagram.js").then(({ label }) => console.log(label))')
  await writeFile(path.join(dir, 'diagram.js'), 'export const label = "diagram"')
  const broker = createBuildBroker({ build })
  const options = {
    absWorkingDir: dir, entryPoints: ['mermaidEntry.js'], entryNames: 'mermaid',
    chunkNames: 'chunks/[name]-[hash]', bundle: true, splitting: true, format: 'esm', sourcemap: true,
  }
  const folders = ['graphicPopup', 'mermaidExportWorker']
  await Promise.all(folders.map(outdir => broker({ ...options, outdir })))
  for (const folder of folders) {
    const outdir = path.join(dir, folder)
    const entry = await readFile(path.join(outdir, 'mermaid.js'), 'utf8')
    const chunk = entry.match(/import\("\.\/(chunks\/diagram-[^"]+\.js)"\)/)?.[1]
    assert.ok(chunk, entry)
    assert.match(await readFile(path.join(outdir, chunk), 'utf8'), /label = "diagram"/)
    for (const file of ['mermaid.js', chunk]) {
      const map = JSON.parse(await readFile(path.join(outdir, file + '.map'), 'utf8'))
      assert.equal(map.version, 3)
    }
  }
})

test('同一 outdir 下不同命名或子目录的目标互不冲突', async t => {
  const dir = await fixture(t)
  const broker = createBuildBroker({ build })
  const options = { absWorkingDir: dir, outdir: 'dist', entryNames: '[name]/[ext]' }
  const stdin = { contents: 'console.log("base")' }
  await Promise.all([
    broker({ ...options, stdin }),
    broker({ ...options, stdin, entryNames: '[name]/renamed' }),
    broker({ ...options, stdin, entryNames: 'other/[name]' }),
  ])
  for (const file of ['stdin/js.js', 'stdin/renamed.js', 'other/stdin.js']) {
    assert.match(await readFile(path.join(dir, 'dist', file), 'utf8'), /base/)
  }
})

test('同一 outdir 下不同 stdin 源码的 [hash] 产物可以并存', async t => {
  const dir = await fixture(t)
  const broker = createBuildBroker({ build })
  const options = { absWorkingDir: dir, outdir: 'dist', entryNames: '[name]-[hash]' }
  await Promise.all([
    broker({ ...options, stdin: { contents: 'console.log("first")' } }),
    broker({ ...options, stdin: { contents: 'console.log("second")' } }),
  ])
  const outdir = path.join(dir, 'dist')
  const files = await readdir(outdir)
  assert.equal(files.length, 2)
  for (const file of files) assert.match(file, /^stdin-[A-Z0-9]+\.js$/)
  const contents = await Promise.all(files.map(file => readFile(path.join(outdir, file), 'utf8')))
  assert.match(contents.join('\n'), /"first"/)
  assert.match(contents.join('\n'), /"second"/)
})

test('已有普通 outfile 时，同一 outfile 的 [hash] 产物仍可构建', async t => {
  const dir = await fixture(t)
  const broker = createBuildBroker({ build })
  const outfile = 'broker-probe.js'
  const options = { absWorkingDir: dir, outfile }
  await broker({ ...options, stdin: { contents: 'console.log("original")' } })
  await broker({ ...options, entryNames: '[name]-[hash]', stdin: { contents: 'console.log("hashed")' } })
  const files = await readdir(dir)
  assert.equal(files.length, 2)
  const hashed = files.find(file => /^broker-probe-[A-Z0-9]+\.js$/.test(file))
  assert.ok(hashed, files.join(', '))
  assert.match(await readFile(path.join(dir, outfile), 'utf8'), /"original"/)
  assert.match(await readFile(path.join(dir, hashed), 'utf8'), /"hashed"/)
})

test('已有普通 outfile 时，同一 outfile 可通过 entryNames 写出不同文件', async t => {
  const dir = await fixture(t)
  const broker = createBuildBroker({ build })
  const outfile = path.join(dir, 'bundle.js')
  await broker({ outfile, stdin: { contents: 'console.log("original")' } })
  const original = await readFile(outfile)
  await broker({ outfile, entryNames: 'renamed', stdin: { contents: 'console.log("renamed")' } })
  assert.deepEqual(await readFile(outfile), original)
  assert.match(await readFile(path.join(dir, 'renamed.js'), 'utf8'), /"renamed"/)
})

test('并发提交不同配置使用同一普通 outfile，第二项出队时拒绝构建', async t => {
  const dir = await fixture(t)
  const outfile = path.join(dir, 'bundle.js')
  let calls = 0
  const broker = createBuildBroker({ build: options => { calls++; return build(options) } })
  const options = { outfile, stdin: { contents: 'console.log("original")' } }
  await Promise.all([
    broker(options),
    assert.rejects(broker({ ...options, minify: true }), { message: `构建配置冲突: ${outfile}` }),
  ])
  assert.equal(calls, 1)
  assert.match(await readFile(outfile, 'utf8'), /"original"/)
})

test('同批或跨批产物的文件与目录路径重叠时直接拒绝，冲突批次不写盘', async t => {
  for (const [first, second] of [
    ['bundle', 'bundle.js/deeper'],
    ['bundle.js/deeper', 'bundle'],
  ]) {
    for (const crossBatch of [false, true]) {
      await t.test(`${crossBatch ? '跨批' : '同批'}：${first}.js 与 ${second}.js`, async t => {
        const dir = await fixture(t)
        const outdir = path.join(dir, 'dist')
        const originalPath = path.join(outdir, `${first}.js`)
        const conflictingPath = path.join(outdir, `${second}.js`)
        await writeFile(path.join(dir, 'original.js'), 'console.log("original")')
        await writeFile(path.join(dir, 'conflicting.js'), 'console.log("conflicting")')
        await writeFile(path.join(dir, 'independent.js'), 'console.log("independent")')
        const broker = createBuildBroker({ build })
        const options = { absWorkingDir: dir, outdir }
        const entryPoints = { independent: './independent.js' }
        let original
        if (crossBatch) {
          await broker({ ...options, entryPoints: { [first]: './original.js' } })
          original = await readFile(originalPath)
        } else {
          entryPoints[first] = './original.js'
        }
        entryPoints[second] = './conflicting.js'
        await assert.rejects(broker({ ...options, entryPoints }), { message: `构建配置冲突: ${conflictingPath}` })
        if (crossBatch) {
          assert.deepEqual(await readFile(originalPath), original)
          assert.deepEqual((await readdir(outdir, { recursive: true })).sort(), first === 'bundle'
            ? ['bundle.js']
            : ['bundle.js', path.join('bundle.js', 'deeper.js')])
        } else {
          await assert.rejects(readdir(outdir), { code: 'ENOENT' })
        }
      })
    }
  }
})

test('同批或跨批产物路径相同时直接拒绝，冲突批次不写盘', async t => {
  for (const crossBatch of [false, true]) {
    await t.test(crossBatch ? '跨批' : '同批', async t => {
      const outdir = path.join(await fixture(t), 'dist')
      const output = (name, contents) => ({ path: path.join(outdir, name), contents: Buffer.from(contents) })
      const original = output('bundle.js', 'original')
      const conflicting = output('bundle.js', 'conflicting')
      const independent = output('independent.js', 'independent')
      const batches = crossBatch ? [[original], [independent, conflicting]] : [[independent, original, conflicting]]
      const broker = createBuildBroker({ build: async () => ({ outputFiles: batches.shift() }) })
      if (crossBatch) await broker({ outdir })
      await assert.rejects(broker({ outdir, minify: true }), { message: `构建配置冲突: ${conflicting.path}` })
      if (crossBatch) {
        assert.deepEqual(await readdir(outdir), ['bundle.js'])
        assert.equal(await readFile(original.path, 'utf8'), 'original')
      } else {
        await assert.rejects(readdir(outdir), { code: 'ENOENT' })
      }
    })
  }
})

test('同一 outdir 的同名产物与 outfile 重叠均被拒绝，已登记的 outfile 不再构建', async t => {
  const dir = await fixture(t)
  let calls = 0
  const broker = createBuildBroker({ build: options => { calls++; return build(options) } })
  const common = { absWorkingDir: dir, stdin: { contents: 'console.log("shared")' } }
  const options = { ...common, outdir: 'dist', entryNames: 'bundle' }
  const outfile = path.join(dir, 'dist', 'bundle.js')
  const conflict = { message: `构建配置冲突: ${outfile}` }
  await broker(options)
  await assert.rejects(broker({ ...options, minify: true }), conflict)
  assert.equal(calls, 2)
  await assert.rejects(broker({ ...common, outfile: 'dist/bundle.js' }), conflict)
  assert.equal(calls, 2)
})

test('大小写不敏感平台拒绝仅大小写不同的输出路径', {
  skip: !['win32', 'darwin'].includes(process.platform),
}, async t => {
  const dir = await fixture(t)
  const broker = createBuildBroker({ build })
  const options = { absWorkingDir: dir, outdir: 'dist', stdin: { contents: 'console.log("shared")' } }
  await broker({ ...options, entryNames: 'bundle' })
  await assert.rejects(broker({ ...options, entryNames: 'Bundle' }),
    { message: `构建配置冲突: ${path.join(dir, 'dist', 'Bundle.js')}` })
  assert.deepEqual(await readdir(path.join(dir, 'dist')), ['bundle.js'])
})

test('显式 write: false 不写盘，但仍登记实际产物', async t => {
  const dir = await fixture(t)
  const broker = createBuildBroker({ build })
  const options = { absWorkingDir: dir, outdir: 'dist', stdin: { contents: 'console.log("memory only")' } }
  await broker({ ...options, write: false })
  await assert.rejects(readdir(path.join(dir, 'dist')), { code: 'ENOENT' })
  await assert.rejects(broker(options), { message: `构建配置冲突: ${path.join(dir, 'dist', 'stdin.js')}` })
})

test('关闭复用时每次构建；失败传播给全部等待者且不阻塞其他构建', async () => {
  let calls = 0
  const build = async options => { calls++; if (options.outfile === 'bad.js') throw new Error('build failed') }
  const uncached = createBuildBroker({ build, reuse: false })
  await Promise.all([uncached({ outfile: 'good.js' }), uncached({ outfile: 'good.js' })])
  assert.equal(calls, 2)
  const cached = createBuildBroker({ build })
  const results = await Promise.allSettled([cached({ outfile: 'bad.js' }), cached({ outfile: 'bad.js' }), cached({ outfile: 'good.js' })])
  assert.deepEqual(results.map(r => r.status), ['rejected', 'rejected', 'fulfilled'])
  assert.match(results[0].reason.message, /build failed/)
  assert.equal(calls, 4)
})
