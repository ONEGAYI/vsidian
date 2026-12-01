import { spawnSync } from 'node:child_process'
import { access, readdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

function paths(root) {
  const upstream = path.join(root, 'vendor', 'obsidian-export')
  return { upstream, cli: path.join(upstream, 'cli-ts') }
}

/** 调用子模块自己的锁与构建；默认编译不安装依赖，不接触主工作树的依赖目录。 */
export async function prepareMarkdownExport(root, { install = false } = {}) {
  const { cli } = paths(root)
  await Promise.all(['package.json', 'package-lock.json'].map(name => access(path.join(cli, name)))).catch(error => {
    throw new Error('缺少 Markdown 导出子模块。请先执行 git submodule update --init -- vendor/obsidian-export。', { cause: error })
  })
  if (!install) {
    await access(path.join(cli, 'node_modules', 'typescript', 'bin', 'tsc')).catch(error => {
      throw new Error('缺少 Markdown 导出子模块的构建依赖。请执行 npm run setup:markdown-export。', { cause: error })
    })
  }

  // 固定 local prefix，避免从根 npm script 继承的配置把 ci 指向根 junction。
  const args = ['--prefix', '.', ...(install ? ['ci', '--ignore-scripts'] : ['run', 'build'])]
  const options = { cwd: cli, stdio: 'inherit', windowsHide: true }
  // Windows 的 npm.cmd 需要 shell；命令只有上面的固定字面量，路径经 cwd 传入。
  const result = process.platform === 'win32'
    ? spawnSync(`npm ${args.join(' ')}`, { ...options, shell: true })
    : spawnSync('npm', args, options)
  if (result.status !== 0) {
    const action = install ? '安装依赖' : '构建库'
    throw new Error(`Markdown 导出子模块${action}失败：npm ${args.join(' ')}（${result.error?.message ?? result.signal ?? result.status}）。`, { cause: result.error })
  }
}

function bundledPackageDir(root, input) {
  // esbuild metafile 在 Windows 也使用 POSIX 分隔符；path.resolve 统一成本机形式。
  const parts = path.resolve(root, input).split(path.sep)
  const at = parts.lastIndexOf('node_modules')
  if (at < 0) return null
  const end = parts[at + 1].startsWith('@') ? at + 3 : at + 2
  return parts.slice(0, end).join(path.sep)
}

async function writeEngineLicense(root, vendor, outfile, outputs) {
  const output = Object.entries(outputs).find(([file]) => path.resolve(root, file) === outfile)?.[1]
  if (!output) throw new Error('未生成 Markdown 导出引擎，无法确认随包依赖的许可证。')
  const packages = new Set()
  for (const [input, { bytesInOutput }] of Object.entries(output.inputs)) {
    if (!bytesInOutput) continue
    const dir = bundledPackageDir(root, input)
    if (dir === null) continue
    if (!path.relative(vendor.cli, dir).startsWith(`node_modules${path.sep}`)) {
      throw new Error(`Markdown 导出引擎解析到子模块外的依赖：${input}。请执行 npm run setup:markdown-export。`)
    }
    packages.add(dir)
  }

  const sections = [(await readFile(path.join(vendor.upstream, 'LICENSE'), 'utf8')).trimEnd()]
  for (const dir of [...packages].sort()) {
    const { name, version, license } = JSON.parse(await readFile(path.join(dir, 'package.json'), 'utf8'))
    const files = (await readdir(dir, { withFileTypes: true }))
      .filter(entry => entry.isFile() && /^(license|licence|copying|notice)(?:[.-].+)?$/i.test(entry.name))
      .map(entry => entry.name).sort()
    if (files.length === 0) throw new Error(`Markdown 导出依赖 ${name}@${version} 缺少许可证文本。`)
    const terms = await Promise.all(files.map(file => readFile(path.join(dir, file), 'utf8')))
    sections.push(`${name}@${version} (${license})\n\n${terms.map(term => term.trimEnd()).join('\n\n')}`)
  }
  await writeFile(path.join(path.dirname(outfile), 'markdownExportEngine.LICENSE'), sections.join('\n\n---\n\n') + '\n')
}

/** 独立宿主 bundle；库的 CLI、链接检查入口和桌面、Rust 工件均不进包。 */
export function markdownExportBuildTarget(root, { production, outDir = path.join(root, 'out') }) {
  const vendor = paths(root)
  const outfile = path.join(outDir, 'markdownExportEngine.cjs')
  const transform = path.join(vendor.cli, 'dist', 'export', 'transform.js')
  const boundary = fileURLToPath(new URL('../src/host/markdownExport/bundleBoundary.ts', import.meta.url))
  return {
    absWorkingDir: root,
    stdin: {
      contents: [
        'import { exportVault as run } from "./dist/index.js"',
        `import { withVaultNoteReads } from ${JSON.stringify(boundary)}`,
        'export const exportVault = (options, runtime) => withVaultNoteReads(options.source, () => run(options, runtime))',
      ].join('\n'),
      resolveDir: vendor.cli,
    },
    outfile,
    bundle: true,
    platform: 'node',
    target: 'node18',
    format: 'cjs',
    minify: production,
    sourcemap: !production,
    legalComments: 'eof',
    metafile: true,
    plugins: [{
      name: 'markdown-export-engine',
      setup(build) {
        // 锁定版本没有注入读取策略的公开参数，只替换 loadNote 所用的导入。
        // 上游自己的遍历、忽略规则和 Markdown 转换仍原样执行。
        build.onResolve({ filter: /^node:fs\/promises$/ }, ({ importer }) => {
          if (importer === transform) return { path: boundary }
        })
        build.onEnd(result => {
          if (result.errors.length !== 0) return
          const inputs = Object.entries(result.metafile.inputs)
          const noteModule = inputs.find(([file]) => path.resolve(root, file) === transform)?.[1]
          if (!noteModule?.imports.some(entry => entry.original === 'node:fs/promises' && path.resolve(root, entry.path) === boundary)) {
            return { errors: [{ text: 'Markdown 导出引擎笔记读取入口已变更，须重新核对库边界接入。' }] }
          }
          return writeEngineLicense(root, vendor, outfile, result.metafile.outputs)
        })
      },
    }],
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2)
  if (args.length > 1 || (args.length === 1 && args[0] !== '--install')) {
    console.error('用法：node scripts/buildMarkdownExport.mjs [--install]')
    process.exitCode = 2
  } else {
    const root = fileURLToPath(new URL('../', import.meta.url))
    try {
      await prepareMarkdownExport(root, { install: args[0] === '--install' })
    } catch (error) {
      console.error(error.message)
      process.exitCode = 1
    }
  }
}
