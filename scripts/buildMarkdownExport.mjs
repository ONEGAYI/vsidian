import { spawnSync } from 'node:child_process'
import { access, readdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import ts from 'typescript'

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

const FS_PROMISES = 'node:fs/promises'
const FS_MODULE = /^(?:node:)?fs(?:\/promises)?$/

// 324a89b3 只把最外层笔记传给 renderFence。保留其解析、节选、展开和并发写入，
// 在解析事件上携带来源，抽出原有展开步骤用于全批预检。升级时任一接点漂移均须人工复核。
const snapshots = fileURLToPath(new URL('../src/host/markdownExport/fenceSnapshots.ts', import.meta.url))

function adaptFences(file, original) {
  let code = original.replaceAll('\r\n', '\n')
  function replace(pattern, replacement) {
    const matches = code.split(pattern)
    if (matches.length !== 2) throw Error(`Markdown 导出引擎 ${file} 围栏入口已变更：${pattern}`)
    code = matches.join(replacement)
  }
  switch (file) {
    case 'note-analysis.js':
      code = `import { originalFence } from ${JSON.stringify(snapshots)};\n` + code
      replace("kind: 'codeBlock', ...(info !== undefined ? { info } : {})",
        "kind: 'codeBlock', ...(info !== undefined ? { info, sourceLine: node.position.start.line, original: originalFence(raw, value, parent, node.position.start.column) } : {})")
      break
    case 'transform.js':
      replace('export async function loadNote(source, signal) {', `
        import { locateFences, loadSnapshot } from ${JSON.stringify(snapshots)};
        async function readContent(source, signal) {`)
      replace('try {\n        return parseNote(content);', `return content;
        }
        export async function loadNote(source, signal) {
          const snapshot = await loadSnapshot(source, signal, readContent);
          try { return locateFences(parseNote(snapshot.text), snapshot);`)
      break
    case 'index.js': {
      replace('fence: { info: opening.info, source: content }',
        'fence: { info: opening.info, source: content, origin: events[opening.from].tag.origin, ordinal: blocks.length + 1 }')
      replace('function replaceDiagrams(events, session, source, destination)', 'function replaceDiagrams(events, session, source, destination, blocks)')
      replace('of fencedBlocks(events))', 'of blocks)')
      replace('if (!asset)\n            continue;', 'if (!asset && !(fence.preserve && fence.origin?.raw)) continue;')
      replace("result.push(...wrap({ kind: 'image', url: asset.url }",
        "if (!asset) result.push({ type: 'originalFence', value: fence.origin.raw }); else result.push(...wrap({ kind: 'image', url: asset.url }")
      const start = code.indexOf('const note = await loadNote(source, signal);')
      const end = code.indexOf('if (tagSkipped(note.frontmatter, options))', start)
      if (start < 0 || end < start) throw Error('Markdown 导出引擎的展开入口已变更')
      const expand = code.slice(start, end)
      replace(expand + 'if (tagSkipped(note.frontmatter, options))\n                    return false;',
        'const note = await takeNote(source); if (!note) return false; let visible = note.visible;')
      replace('if (diagrams)\n                    visible = await replaceDiagrams(visible, diagrams, source, destination);',
        'if (note.blocks.length) visible = await replaceDiagrams(visible, diagrams, source, destination, note.blocks);')
      replace('+ renderMarkdown(visible);', '+ (note.blocks.length ? renderMarkdown(visible) : visible);')
      replace('async function run(source, destination) {', `
        const takeNote = await prepareNotes(hostDiagrams, jobs, markdownFile, async source => {
          ${expand}
          if (tagSkipped(note.frontmatter, options)) return;
          const blocks = diagrams ? fencedBlocks(visible) : [];
          return { frontmatter: note.frontmatter, visible: blocks.length ? visible : renderMarkdown(visible), blocks };
        }, signal);
        async function run(source, destination) {`)
      code = `import { prepareNotes } from ${JSON.stringify(snapshots)};\n` + code
      break
    }
    case 'serializer.js':
      // 上游把所有围栏统一为四个反引号。预检拒绝或转换失败的原始围栏必须逐字写回。
      replace('switch (event.type) {', `switch (event.type) {
            case 'originalFence':
                if (!takeSeparator()) newline();
                paddedText(event.value);
                schedule(2);
                break;`)
      break
  }
  return code
}

const parseModule = (filename, contents) =>
  ts.createSourceFile(filename.replaceAll('\\', '/'), contents, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS)
const importsFrom = (source, from) => source.statements.filter(statement => ts.isImportDeclaration(statement) &&
  ts.isStringLiteral(statement.moduleSpecifier) && statement.moduleSpecifier.text === from)

function localSymbols(source) {
  // 只绑定交给 esbuild 的这份 JS，区分真实导入与同名局部变量。
  const options = { allowJs: true, noLib: true, noResolve: true, types: [] }
  const host = ts.createCompilerHost(options)
  host.getSourceFile = file => file === source.fileName ? source : undefined
  return ts.createProgram([source.fileName], options, host).getTypeChecker()
}

function callsImportedBinding(source, checker, entrypoint, from, expected) {
  const symbols = new Set()
  for (const statement of importsFrom(source, from)) {
    const named = statement.importClause?.namedBindings
    if (!named || !ts.isNamedImports(named)) continue
    for (const binding of named.elements) {
      if ((binding.propertyName ?? binding.name).text === expected) symbols.add(checker.getSymbolAtLocation(binding.name))
    }
  }
  symbols.delete(undefined)
  if (symbols.size === 0) return false
  const visited = new Set()
  function follow(declaration) {
    if (!declaration) return false
    const fn = ts.isVariableDeclaration(declaration) ? declaration.initializer : declaration
    if (!fn || !ts.isFunctionLike(fn) || !fn.body || visited.has(fn)) return false
    visited.add(fn)
    return visit(fn.body) === true
  }
  function visit(node) {
    if (ts.isFunctionLike(node)) return // 不扫描尚未被实际调用的声明
    if (ts.isCallExpression(node)) {
      const callee = node.expression
      if (ts.isIdentifier(callee)) {
        const symbol = checker.getSymbolAtLocation(callee)
        if (symbols.has(symbol) || follow(symbol?.valueDeclaration)) return true
      }
      // 上游通过 Array.from 的 mapper 启动并发文件任务，继续追踪其本地函数。
      if (ts.isPropertyAccessExpression(callee) && callee.expression.getText(source) === 'Array' && callee.name.text === 'from') {
        const mapper = node.arguments[1]
        if (mapper && follow(ts.isIdentifier(mapper) ? checker.getSymbolAtLocation(mapper)?.valueDeclaration : mapper)) return true
      }
    }
    return ts.forEachChild(node, visit)
  }
  const entry = checker.getSymbolsInScope(source, ts.SymbolFlags.Value).find(symbol => symbol.name === entrypoint)
  return follow(entry?.declarations?.[0])
}

async function isVaultWalkerMetadata(file, imports) {
  // 保留 walkVault 原有的 .gitignore / .export-ignore 和 Git 配置优先级。
  // 只有锁定 walker 的 readOptional 可直接读取这些规则，不能把绑定挪给笔记/附件路径。
  if (imports.length !== 1 || imports[0].kind !== 'import-statement' ||
      (imports[0].original ?? imports[0].path) !== FS_PROMISES) return false
  const source = parseModule(file, await readFile(file, 'utf8'))
  const [statement] = importsFrom(source, FS_PROMISES)
  const clause = statement?.importClause
  if (clause?.name || !clause?.namedBindings || !ts.isNamedImports(clause.namedBindings)) return false
  const bindings = clause.namedBindings.elements
  const allowed = new Set(['readFile', 'readdir', 'realpath', 'stat'])
  if (bindings.some(binding => !allowed.has((binding.propertyName ?? binding.name).text))) return false
  const checker = localSymbols(source)
  const readers = new Set(bindings.filter(binding => (binding.propertyName ?? binding.name).text === 'readFile')
    .map(binding => checker.getSymbolAtLocation(binding.name)))
  readers.delete(undefined)
  const functions = source.statements.filter(ts.isFunctionDeclaration)
  const optional = functions.find(fn => fn.name?.text === 'readOptional')
  if (!optional) return readers.size === 0
  const optionalSymbol = checker.getSymbolAtLocation(optional.name)
  const moduleSymbol = checker.getSymbolAtLocation(source)
  if (!optionalSymbol || !moduleSymbol || checker.getExportsOfModule(moduleSymbol).some(symbol =>
    (symbol.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(symbol) : symbol) === optionalSymbol)) return false
  const metadataOwners = new Set(functions.filter(fn => ['readRules', 'gitInfo', 'globalGitRules'].includes(fn.name?.text)))
  return ts.forEachChild(source, function hasOtherRead(node) {
    if (ts.isImportDeclaration(node)) return
    if (ts.isIdentifier(node) && node !== optional.name) {
      const parent = node.parent
      const binding = ts.isShorthandPropertyAssignment(parent) && parent.name === node
        ? checker.getShorthandAssignmentValueSymbol(parent)
        : checker.getSymbolAtLocation(node)
      if (readers.has(binding) || binding === optionalSymbol) {
        if (!ts.isCallExpression(parent) || parent.expression !== node) return true
        let owner = parent.parent
        while (owner && !ts.isFunctionLike(owner)) owner = owner.parent
        if (binding === optionalSymbol ? !metadataOwners.has(owner) : owner !== optional) return true
      }
    }
    return ts.forEachChild(node, hasOtherRead)
  }) !== true
}

/** 独立宿主 bundle；库的 CLI、链接检查入口和桌面、Rust 工件均不进包。 */
export function markdownExportBuildTarget(root, { production, outDir = path.join(root, 'out') }) {
  const vendor = paths(root)
  const outfile = path.join(outDir, 'markdownExportEngine.cjs')
  const exportDir = path.join(vendor.cli, 'dist', 'export')
  const exportEntry = path.join(exportDir, 'index.js')
  const walker = path.join(vendor.cli, 'dist', 'vault', 'walker.js')
  const entries = new Map([
    [path.join(exportDir, 'transform.js'), { entrypoint: 'loadNote', binding: 'readFile', label: '笔记读取' }],
    [exportEntry, { entrypoint: 'exportVault', binding: 'copyFile', label: '附件复制' }],
  ])
  const boundaryError = label => ({ errors: [{ text: `Markdown 导出引擎${label}入口已变更，须重新核对库边界接入。` }] })
  const boundary = fileURLToPath(new URL('../src/host/markdownExport/bundleBoundary.ts', import.meta.url))
  return {
    absWorkingDir: root,
    stdin: {
      contents: [
        'import { exportVault as run } from "./dist/export/index.js"',
        `import { withVaultNoteReads } from ${JSON.stringify(boundary)}`,
        'export const exportVault = (options, runtime, vaultIdentity, stagingWrites) => withVaultNoteReads(options.source, () => run(options, runtime), vaultIdentity, stagingWrites)',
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
        // 锁定版本没有注入文件访问策略的参数，只替换笔记读写和附件复制所用的导入。
        // 上游自己的遍历、忽略规则和 Markdown 转换仍原样执行。
        build.onResolve({ filter: /^node:fs\/promises$/ }, ({ importer }) => {
          if (entries.has(importer)) return { path: boundary }
        })
        // Vsidian 只走宿主图表会话，不能把会另行读文件和启动外部程序的 CLI 渲染路径留进 bundle。
        build.onResolve({ filter: /^\.\.\/diagrams\/index\.js$/ }, ({ importer }) => {
          if (importer === exportEntry) return { path: 'cli-renderers', namespace: 'vsidian-export' }
        })
        build.onLoad({ filter: /^cli-renderers$/, namespace: 'vsidian-export' }, () => ({
          contents: 'export function prepareDiagrams() { throw new Error("Use the host diagram session for Markdown export") }',
          loader: 'js',
        }))
        build.onLoad({ filter: /(?:transform|index|note-analysis|serializer)\.js$/ }, async ({ path: filename }) => {
          if (path.dirname(filename) !== exportDir) return
          const entry = entries.get(filename)
          const contents = await readFile(filename, 'utf8')
          const file = path.basename(filename)
          if (!entry) return { contents: adaptFences(file, contents), loader: 'js' }
          const source = parseModule(filename, contents)
          const checker = localSymbols(source)
          if (!callsImportedBinding(source, checker, entry.entrypoint, FS_PROMISES, entry.binding)) return boundaryError(entry.label)
          if (filename === exportEntry && !callsImportedBinding(source, checker, entry.entrypoint, './transform.js', 'loadNote')) {
            return boundaryError('笔记读取')
          }
          return { contents: importsFrom(source, './note-analysis.js').length ? adaptFences(file, contents) : contents, loader: 'js' }
        })
        build.onEnd(async result => {
          if (result.errors.length !== 0) return
          const inputs = new Map(Object.entries(result.metafile.inputs).map(([file, info]) => [path.resolve(root, file), info]))
          if (inputs.has(snapshots)) {
            for (const name of ['index.js', 'transform.js', 'note-analysis.js']) {
              const imports = inputs.get(path.join(exportDir, name))?.imports
              if (!imports?.some(entry => path.resolve(root, entry.path) === snapshots)) return boundaryError('围栏来源')
            }
            if (!inputs.has(path.join(exportDir, 'serializer.js'))) return boundaryError('围栏回退')
          }
          const redirected = entry => entry.original === FS_PROMISES && path.resolve(root, entry.path) === boundary
          for (const [modulePath, { label }] of entries) {
            const imports = inputs.get(modulePath)?.imports ?? []
            if (!imports.some(redirected) || imports.some(entry =>
              FS_MODULE.test(entry.original ?? entry.path) && !redirected(entry))) {
              return boundaryError(label)
            }
          }
          const modules = new Set(entries.keys())
          for (const file of inputs.keys()) {
            if (file.startsWith(exportDir + path.sep)) modules.add(file)
          }
          // Set 迭代会继续遍历新加入的依赖，包含 export/ 之外的本地间接模块。
          for (const file of modules) {
            const imports = inputs.get(file)?.imports ?? []
            const rawFs = imports.filter(item => FS_MODULE.test(item.original ?? item.path) && !redirected(item))
            if (rawFs.length && !(file === walker && await isVaultWalkerMetadata(file, rawFs))) {
              return { errors: [{ text: `Markdown 导出引擎 ${path.relative(vendor.cli, file)} 的文件操作绕过库边界。` }] }
            }
            for (const item of imports) {
              if (!item.external && !redirected(item) && bundledPackageDir(root, item.path) === null) {
                const dependency = path.resolve(root, item.path)
                if (inputs.has(dependency)) modules.add(dependency)
              }
            }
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
