// scripts/release.mjs 隔离 CLI 与纯函数契约测试（node --test，与 testHost.test.mjs 同
// 先例：mjs 工具用 node --test 钉契约，不进 vitest 扫描范围）。
import assert from 'node:assert/strict'
import test from 'node:test'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { buildUndecidedTree } from '../addon-api/candidateFixture.mjs'
import {
  extractLatestChangelog,
  inspectApiChangelogUnreleased,
  inspectPrimaryChangelogUnreleasedHeader,
  inspectVsixEntries,
  mergeSoftWraps,
  parseUnzipListing,
  scanChangelogInternalJargon,
  SIZE_LIMITS,
} from '../../scripts/release.mjs'

// KaTeX 字体条目（#59）：体积取 woff2 实际产物的代表值（最大 28KB）
function katexFontEntries() {
  return ['AMS-Regular', 'Caligraphic-Bold', 'Caligraphic-Regular', 'Fraktur-Bold',
    'Fraktur-Regular', 'Main-Bold', 'Main-BoldItalic', 'Main-Italic', 'Main-Regular',
    'Math-BoldItalic', 'Math-Italic', 'SansSerif-Bold', 'SansSerif-Italic',
    'SansSerif-Regular', 'Script-Regular', 'Size1-Regular', 'Size2-Regular',
    'Size3-Regular', 'Size4-Regular', 'Typewriter-Regular'].map((family) => ({
    size: 14000,
    name: `extension/out/webview/assets/KaTeX_${family}.woff2`,
  }))
}

// 快速操作条与右键菜单共用的图标集：测试基线独立列出预期键，防止发布清单漏项。
// #105/#106 起新增 highlight 与 horizontalRule 两键，fixture 当时未同步
// （基线即失败），此处与 scripts/release.mjs 的清单对齐；#185 起右键菜单
// 新增十键（normalText 等）同规则登记；#236 查找面板六键与 2026-10
// chevronRight 同规则补齐（5ac90d3 只登记了 release.mjs 侧、fixture 漏同步）；
// #305–#308 粘贴纯文本 pastePlain 同规则登记。
const QUICK_ICON_KEYS = [
  'bold', 'italic', 'strikethrough', 'inlineCode', 'heading',
  'bulletList', 'orderedList', 'taskList', 'quote', 'codeBlock',
  'link', 'clearInline', 'table', 'inlineMath', 'blockMath', 'footnote',
  'highlight', 'horizontalRule',
  'normalText', 'textFormat', 'paragraphStyle', 'comment',
  'externalLink', 'cut', 'copy', 'paste', 'selectAll', 'insertPlus',
  'findPrev', 'findNext', 'findClose', 'replaceOne', 'replaceAll', 'findInSelection',
  'chevronRight',
  'typewriter', 'wordSegment',
  'pastePlain',
  // #337 顺带补登记（main 既有缺口：引用视图设置组跳转目标提示两枚）
  'pointerLink', 'dbLink',
  // #441 菜单场景图标必须随运行时产物分发。
  'insertRowAbove', 'insertRowBelow', 'insertColumnLeft', 'insertColumnRight',
  'deleteRow', 'deleteColumn', 'deleteTable', 'selectRow', 'selectColumn', 'removeQuote',
  'popupPreview', 'exportSvg', 'exportPng',
  // Callout 批次（#656/T05）：插入 Callout 菜单图标（与 release.mjs 清单同步）
  'callout',
]
const TITLEBAR_ICON_KEYS = ['mode-reading', 'mode-source', 'mode-live', 'markdown-export']
function titlebarIconEntries() {
  return ['light', 'dark'].flatMap((theme) => TITLEBAR_ICON_KEYS.map((key) => ({
    size: 700,
    name: `extension/media/titlebar/${theme}/${key}.svg`,
  })))
}

function quickActionIconEntries() {
  return ['light', 'dark'].flatMap((theme) => QUICK_ICON_KEYS.map((key) => ({
    size: 2600,
    name: `extension/out/webview/assets/${theme}-${key}.svg`,
  })))
}

// 与真实 VSIX 内容对应的合法基线（体积取包体检查阈值内的代表值）。
function makeEntries() {
  return [
    { size: 2477, name: 'extension.vsixmanifest' },
    { size: 511, name: '[Content_Types].xml' },
    { size: 4881, name: 'extension/package.json' },
    { size: 56, name: 'extension/package.nls.json' },
    { size: 54, name: 'extension/package.nls.zh-cn.json' },
    { size: 10688, name: 'extension/readme.md' },
    { size: 3000, name: 'extension/CHANGELOG.md' },
    { size: 1100, name: 'extension/LICENSE.txt' },
    { size: 101482, name: 'extension/out/extension.js' },
    { size: 230_000, name: 'extension/out/markdownExportEngine.cjs' },
    { size: 80_000, name: 'extension/out/markdownExportEngine.LICENSE' },
    // #340 oniguruma WASM（vscode-textmate 引擎运行时资产，esbuild 复制到
    // out/；实测约 456KB，远低于 3MB 单文件警告线）
    { size: 466_610, name: 'extension/out/onig.wasm' },
    { size: 829024, name: 'extension/out/webview/main.js' },
    { size: 41308, name: 'extension/out/webview/main.css' },
    { size: 272484, name: 'extension/out/webview/katex.min.js' },
    { size: 1756000, name: 'extension/out/webview/chunks/chunk-ABCD1234.js' },
    { size: 5683, name: 'extension/out/webview/settings.js' },
    { size: 902, name: 'extension/out/webview/settings.css' },
    { size: 698, name: 'extension/out/webview/editorThemePreview.js' },
    // #60 Mermaid 独立产物（minify 后实测 2,727,077 B 的代表值；低于 3MB
    // 单文件警告线与 4MB 上限）
    { size: 2727077, name: 'extension/out/webview/mermaid.js' },
    { size: 3500, name: 'extension/out/webview/mermaidExportWorker.js' },
    { size: 12000, name: 'extension/out/webview/mermaid-chunks/flowDiagram-ABCD1234.js' },
    // #337 PDF 双产物（#334 探针 minified 实测代表值：主库约 480KB、
    // worker 约 1.23MB；均低于 3MB 单文件警告线）
    { size: 491520, name: 'extension/out/webview/pdfMain.js' },
    { size: 1287168, name: 'extension/out/webview/pdfWorker.js' },
    // #621/#622 PDF 导出模态与导出页产物（拆包后 pdfexportpage.esm.js 仅保留导出壳、
    // pdfexportpage.esm.css 仅保留导出增量样式，公共阅读与语法高亮在 chunks/ 共享）
    { size: 245805, name: 'extension/out/webview/pdfexport.js' },
    { size: 16333, name: 'extension/out/webview/pdfexport.css' },
    { size: 9200, name: 'extension/out/webview/pdfexportpage.esm.js' },
    { size: 1200, name: 'extension/out/webview/pdfexportpage.esm.css' },
    { size: 3898, name: 'extension/media/css-contract-probe.css' },
    { size: 1100, name: 'extension/media/great-icons/LICENSE.txt' },
    // #145 契约 JSON 与英文覆盖按需数据（设置页按需读取 + 导出 JSON 同源）
    { size: 113123, name: 'extension/media/style-reference/style-reference.json' },
    { size: 204800, name: 'extension/media/style-reference/style-reference-en.json' },
    { size: 35761, name: 'extension/media/vsidian-icon-256.png' },
    ...katexFontEntries(),
    ...quickActionIconEntries(),
    ...titlebarIconEntries(),
  ]
}

// 仅本次 node --test 进程、同一工作树下的发布夹具共享不可变 Git 原文。
const historyDir = mkdtempSync(path.join(tmpdir(), 'vsidian-release-history-'))
test.after(() => rmSync(historyDir, { recursive: true, force: true }))

// 通过真实 CLI 测试退出码与调用顺序。子进程只允许只读 Git 访问；打包、解压和上传均由预加载夹具拦截。
function releaseFixture(t, historyFile = path.join(historyDir, 'repo.jsonl')) {
  const root = buildUndecidedTree({
    parent: fileURLToPath(new URL('../../out/test/', import.meta.url)),
    extra: [
      'scripts/release.mjs', 'scripts/archiveChangelog.mjs', 'scripts/styleContractCheck.mjs',
      'scripts/addonApiLifecycle.mjs', 'scripts/checkAddonApiLifecycle.mjs',
    ],
  })
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const file = (name) => path.join(root, name)
  const report = file('out/test/addon-api-lifecycle-report.json')
  const { version } = JSON.parse(readFileSync(file('package.json'), 'utf8'))
  // 故意回填一个早于实际评估日的候选日志日期，不能作为复核时钟。
  writeFileSync(file('CHANGELOG-API.md'), '# API Changelog\n\n## Unreleased\n\n## 1.10.0 - 2026-10-01\n\n- 隔离 API 记录\n')
  writeFileSync(file('CHANGELOG.md'), `# Changelog\n\n## Unreleased - 开发中\n\n## ${version} - 2026-10-01\n\n- 隔离发布演示\n`)
  writeFileSync(file('listing.txt'), makeEntries().map(e => `${e.size} 2026-10-01 00:00 ${e.name}`).join('\n'))
  writeFileSync(file('isolate.cjs'), `
    const fs = require('node:fs')
    const pkg = require('./package.json')
    // 父进程串行 spawnSync。按行追加原文，不缓存失败、可变引用或门禁结果。
    const historyFile = ${JSON.stringify(historyFile)}
    const history = new Map(fs.existsSync(historyFile)
      ? fs.readFileSync(historyFile, 'utf8').trimEnd().split('\\n').map(line => JSON.parse(line)) : [])
    const processApi = require('node:child_process')
    const execute = processApi.execFileSync
    processApi.execFileSync = (cmd, args, options) => {
      if (cmd !== 'git' || args?.length !== 2 || args[0] !== 'show' || !/^[a-f0-9]{40}:/.test(args[1]) ||
          options?.cwd !== __dirname || options.encoding !== 'utf8') return execute(cmd, args, options)
      const key = args[1]
      if (history.has(key)) return history.get(key)
      const text = execute(cmd, args, options)
      if (typeof text === 'string') {
        history.set(key, text)
        fs.appendFileSync(historyFile, JSON.stringify([key, text]) + '\\n')
      }
      return text
    }
    global.Date = class extends Date {
      constructor(...args) { super(...(args.length ? args : [process.env.FIXED_UTC + 'T00:00:00Z'])) }
    }
    require('node:child_process').spawnSync = (cmd, args) => {
      const ok = (stdout = '') => ({ status: 0, stdout, stderr: '' })
      if (cmd === 'git') return ok({ status: '', describe: 'v' + pkg.version, 'rev-parse': 'fixture', config: 'fixture' }[args[0]])
      if (cmd === 'unzip') return ok(fs.readFileSync('listing.txt', 'utf8'))
      if (cmd.startsWith('npx @vscode/vsce package')) {
        fs.appendFileSync('calls', 'package;')
        fs.writeFileSync(pkg.name + '-' + pkg.version + '.vsix', 'fixture')
        return ok()
      }
      if (cmd.startsWith('gh release create')) {
        fs.appendFileSync('calls', 'upload;')
        return ok()
      }
      throw Error('隔离夹具拒绝外部命令：' + cmd)
    }
    require('node:module').syncBuiltinESMExports()
  `)
  function invoke(day, args = [], script = 'release.mjs') {
    rmSync(report, { force: true })
    writeFileSync(file('calls'), '')
    const result = spawnSync(process.execPath, ['--require', file('isolate.cjs'), file('scripts/' + script), ...args], {
      cwd: root, encoding: 'utf8', env: { ...process.env, FIXED_UTC: day },
    })
    return {
      code: result.status, text: result.stdout + result.stderr,
      calls: readFileSync(file('calls'), 'utf8'),
      report: existsSync(report) ? JSON.parse(readFileSync(report, 'utf8')) : null,
    }
  }
  return { invoke, file }
}

test('隔离 CLI 仅跨进程复用同仓同完整提交的成功文本，不能缓存失败、标签与候选', t => {
  const { file } = releaseFixture(t, path.join(historyDir, 'fake.jsonl'))
  writeFileSync(file('observe.cjs'), `
    const fs = require('node:fs')
    require('node:child_process').execFileSync = (_cmd, args) => {
      if (args[1].endsWith(':fail') && process.env.ROUND === 'first') throw Error('missing')
      return process.env.ROUND
    }
  `)
  const run = round => {
    const result = spawnSync(process.execPath, [
      '--require', file('observe.cjs'), '--require', file('isolate.cjs'), '-e', `
      const read = (ref, cwd = process.cwd()) =>
        require('node:child_process').execFileSync('git', ['show', ref], { cwd, encoding: 'utf8' })
      const sha = 'a'.repeat(40)
      let missing
      try { missing = read(sha + ':fail') } catch { missing = null }
      console.log(JSON.stringify([read(sha + ':file'), missing, read('HEAD:file'),
        read('refs/tags/v1:file'), read(sha + ':file', '..'), read(sha + ':' + process.env.ROUND)]))
    `], { cwd: file('.'), encoding: 'utf8', env: { ...process.env, ROUND: round } })
    assert.equal(result.status, 0, result.stderr)
    return JSON.parse(result.stdout)
  }
  assert.deepEqual(run('first'), ['first', null, 'first', 'first', 'first', 'first'])
  assert.deepEqual(run('second'), ['first', 'second', 'second', 'second', 'second', 'second'])
})

test('发布门禁：查询、预检和标签上传同日同判定，--allow-dirty 与日志日期不能绕过', (t) => {
  const { invoke } = releaseFixture(t)
  const query = invoke('2026-10-28', [], 'checkAddonApiLifecycle.mjs')
  assert.equal(query.code, 1)
  assert.equal(query.report.registrationOk, true, query.text)
  for (const args of [[], ['--upload'], ['--allow-dirty', '--upload', '--now', '2026-10-01']]) {
    const result = invoke('2026-10-28', args)
    assert.equal(result.calls, '', result.text)
    assert.equal(result.code, 1)
    assert.deepEqual(result.report, query.report)
    assert.match(result.text, /阻塞.*cm6.*今天到期/)
  }
  const before = invoke('2026-10-27', ['--upload'])
  assert.equal(before.code, 0, before.text)
  assert.equal(before.report.releaseAllowed, true)
  assert.equal(before.calls, 'package;upload;')
})

test('发布门禁：失效基线阻止预检和标签发布，兼容与生命周期都保留失败报告', t => {
  const { invoke, file } = releaseFixture(t)
  const path = file('test/addon-api/baseline-bootstrap-1.json')
  const baseline = JSON.parse(readFileSync(path, 'utf8'))
  baseline.meta.anchor.sha = '0'.repeat(40)
  writeFileSync(path, JSON.stringify(baseline))
  const compatibility = file('out/test/addon-api-compat-report.json')
  for (const args of [[], ['--upload']]) {
    rmSync(compatibility, { force: true })
    const result = invoke('2026-10-27', args)
    assert.equal(result.code, 1, result.text)
    assert.equal(result.calls, '')
    assert.equal(result.report.releaseAllowed, false)
    assert.ok(result.report.failures.some(f => f.code === 'baseline-anchor-unreachable'))
    const contract = JSON.parse(readFileSync(compatibility, 'utf8'))
    assert.equal(contract.ok, false)
    assert.deepEqual(contract.failures, result.report.failures)
    assert.equal(contract.checks[0].id, 'baseline-verification')
    assert.equal(contract.checks[0].status, 'fail')
    assert.equal(contract.checks.length, 1, '基线不可信时不得继续检查候选')
  }
})

test('发布门禁：统一预检覆盖基线、参考新鲜度与兼容检查，参考过期不进入打包', t => {
  const { invoke, file } = releaseFixture(t)
  writeFileSync(file('docs/addons/api-reference.md'), '过期参考（禁止手改）')
  const result = invoke('2026-10-27', ['--upload'])
  assert.equal(result.code, 1, result.text)
  assert.equal(result.calls, '')
  assert.equal(result.report.releaseAllowed, false)
  const checks = Object.fromEntries(result.report.checks.map(c => [c.id, c.status]))
  assert.equal(checks['baseline-verification'], 'pass')
  assert.equal(checks['reference-freshness'], 'fail')
  assert.equal(checks['entry-comparison'], 'pass')
  assert.ok(result.report.failures.some(f => f.code === 'reference-stale'))
})

test('发布门禁：首发候选缺回执不能升级补丁，预检和上传均止于打包前', (t) => {
  const { invoke, file } = releaseFixture(t)
  // 隔离 Git 对象：复用仓库锚点与历史标签，只替换首次升版快照。
  const preload = file('isolate.cjs')
  writeFileSync(preload, readFileSync(preload, 'utf8') + `
    const child = require('node:child_process')
    const exec = child.execFileSync
    child.execFileSync = (cmd, args, opts) => {
      if (cmd === 'git' && args[0] === 'log' && args.at(-1) === 'package.json') return 'fixture-first'
      if (cmd === 'git' && args[0] === 'show' && args[1].startsWith('fixture-first:')) {
        const name = args[1].split(':')[1]
        return name === 'package.json' ? '{"version":"2.0.0"}' : fs.readFileSync(name, 'utf8')
      }
      return exec(cmd, args, opts)
    }
    require('node:module').syncBuiltinESMExports()
  `)
  const pkg = JSON.parse(readFileSync(file('package.json'), 'utf8'))
  writeFileSync(file('package.json'), JSON.stringify({ ...pkg, version: '2.0.1' }))
  for (const args of [[], ['--upload']]) {
    const result = invoke('2026-10-27', args)
    assert.equal(result.code, 1, result.text)
    assert.equal(result.calls, '')
    assert.equal(result.report.registrationOk, true, result.text)
    assert.equal(result.report.releaseAllowed, false)
    const preview = result.report.items.find(i => i.entry === 'suggestionPreview')
    assert.equal(preview.firstShipmentTarget, '2.0.0')
    assert.equal(preview.blocked, true)
  }
})

test('发布门禁：证据不可读或检查器未完成时保留失败报告，零打包零上传', (t) => {
  const { invoke, file } = releaseFixture(t)
  const evidence = file('test/addon-api/release-evidence.json')
  const source = readFileSync(evidence)
  writeFileSync(evidence, '不可解析')
  const invalid = invoke('2026-10-27', ['--upload', '--allow-dirty'])
  assert.equal(invalid.calls, '', invalid.text)
  assert.equal(invalid.code, 1)
  assert.equal(invalid.report.releaseAllowed, false)
  assert.ok(invalid.report.failures.length)
  writeFileSync(evidence, source)
  writeFileSync(file('scripts/checkAddonApiLifecycle.mjs'), 'export async function runAddonApiLifecycleCheck() { return {} }')
  const incomplete = invoke('2026-10-27', ['--allow-dirty'])
  assert.equal(incomplete.calls, '', incomplete.text)
  assert.equal(incomplete.code, 1)
  assert.equal(incomplete.report.releaseAllowed, false)
  assert.ok(incomplete.report.failures.length)
  writeFileSync(file('scripts/checkAddonApiLifecycle.mjs'), `
    export async function runAddonApiLifecycleCheck({ now, candidateVersion }) {
      return { now, candidateVersion, releaseAllowed: true, items: [], checks: [] }
    }
    export function printAddonApiLifecycle() {}
  `)
  const empty = invoke('2026-10-27', ['--upload'])
  assert.equal(empty.calls, '', empty.text)
  assert.equal(empty.code, 1)
  assert.equal(empty.report.releaseAllowed, false)
})

test('发布门禁：实验未到复核日，单独违反稳定移除期限也不能打包', (t) => {
  const { invoke, file } = releaseFixture(t)
  const catalog = file('src/shared/addonApiCatalog.ts')
  const candidate = {
    version: '1.4.1', status: 'candidate', experimental: [], summary: 'fixture',
    removals: ['themes-register#CODEX_THEME_ID'],
  }
  writeFileSync(catalog, readFileSync(catalog, 'utf8') + `\nADDON_API_RELEASES.push(${JSON.stringify(candidate)})\n`)
  const generated = invoke('2026-10-27', [], 'genAddonApiRef.mjs')
  assert.equal(generated.code, 0, generated.text)
  const result = invoke('2026-10-27', ['--upload'])
  assert.equal(result.code, 1, result.text)
  assert.equal(result.calls, '')
  assert.equal(result.report.registrationOk, true)
  assert.equal(result.report.compatibilityOk, false)
  assert.ok(result.report.items.every(item => !item.blocked))
  assert.deepEqual(result.report.failures.map(f => f.code), ['removal-too-early', 'removal-minor-span-insufficient'])
})

test('发布门禁：新旧声明按各自对象比较，未到期的稳定移除同样拦截预检与上传', (t) => {
  const { invoke, file } = releaseFixture(t)
  const catalog = file('src/shared/addonApiCatalog.ts')
  const oldTarget = 'themes-register#CODEX_THEME_ID'
  const newTarget = 'themes-register#fixture'
  const records = [
    { version: '1.11.0', status: 'released', releasedAt: '2026-10-23', removalPolicy: '5-days',
      deprecations: [{ target: newTarget, replacement: 'fixture replacement' }] },
    { version: '1.12.0', status: 'released', releasedAt: '2026-10-24' },
    { version: '1.13.0', status: 'released', releasedAt: '2026-10-25' },
    { version: '1.14.0', status: 'candidate', removals: [oldTarget, newTarget] },
  ].map(r => ({ ...r, experimental: [], summary: 'fixture' }))
  writeFileSync(catalog, readFileSync(catalog, 'utf8') + `\nADDON_API_RELEASES.push(...${JSON.stringify(records)})\n`)
  for (const [script, args] of [['checkAddonApiLifecycle.mjs', []], ['release.mjs', []], ['release.mjs', ['--upload']]]) {
    const result = invoke('2026-10-27', args, script)
    assert.equal(result.code, 1, result.text)
    assert.equal(result.calls, '')
    const early = result.report.failures.filter(f => f.code === 'removal-too-early')
    assert.deepEqual(early.map(f => f.target), [oldTarget, newTarget])
    assert.match(early[0].message, /须满 30 天/)
    assert.match(early[1].message, /须满 5 天/)
  }
})

test('CHANGELOG 提取：最新段落的版本、日期与正文（含 ### 子标题）', () => {
  const content = [
    '# Changelog',
    '',
    '## 0.2.0 - 2026-10-01',
    '',
    '### 新增',
    '',
    '- B 功能',
    '',
    '## 0.1.0 - 2026-09-25',
    '',
    '- 首个版本',
  ].join('\n')
  const notes = extractLatestChangelog(content, '0.2.0')
  assert.equal(notes.version, '0.2.0')
  assert.equal(notes.date, '2026-10-01')
  assert.match(notes.body, /### 新增/)
  assert.match(notes.body, /- B 功能/)
  assert.doesNotMatch(notes.body, /0\.1\.0/)
})

test('CHANGELOG 提取：最新版本与 package.json 不一致时报错', () => {
  const content = '# Changelog\n\n## 0.0.9 - 2026-01-01\n\n- 旧版本'
  assert.throws(() => extractLatestChangelog(content, '0.1.0'), /0\.0\.9.*0\.1\.0/)
})

test('CHANGELOG 提取：没有任何版本段落时报错', () => {
  assert.throws(() => extractLatestChangelog('# Changelog\n\n只有开头'), /未找到/)
})

test('CHANGELOG 提取：顶部常驻 Unreleased 段时跳过，取首个版本段', () => {
  const content = [
    '# Changelog',
    '',
    '## Unreleased - 开发中',
    '',
    '### 新增',
    '',
    '- 开发中条目（尚未发布）',
    '',
    '## 0.2.0 - 2026-10-01',
    '',
    '### 新增',
    '',
    '- B 功能',
    '',
    '## 0.1.0 - 2026-09-25',
    '',
    '- 首个版本',
  ].join('\n')
  const notes = extractLatestChangelog(content, '0.2.0')
  assert.equal(notes.version, '0.2.0')
  assert.equal(notes.date, '2026-10-01')
  assert.doesNotMatch(notes.body, /Unreleased/, '发布说明不得混入 Unreleased 段内容')
  assert.match(notes.body, /- B 功能/)
})

test('CHANGELOG 提取：仅剩单版本段落紧接归档入口与变更链接注释时不混入注释块，且不误截常规注释', () => {
  const content = [
    '# Changelog',
    '',
    '## Unreleased - 开发中',
    '',
    '## 1.0.0 - 2026-12-14',
    '',
    '### 新增',
    '',
    '<!-- 内部备注 -->',
    '- 首个版本',
    '',
    '<!-- 历史版本归档入口 -->',
    '更早版本的完整变更记录已归档至 [CHANGELOG-HISTORY.md](https://github.com/ONEGAYI/vsidian/blob/main/CHANGELOG-HISTORY.md)。',
    '',
    '<!-- 变更链接',
    '1.0.0: https://github.com/ONEGAYI/vsidian/commits/v1.0.0',
    '-->',
  ].join('\n')
  const notes = extractLatestChangelog(content, '1.0.0')
  assert.equal(notes.version, '1.0.0')
  assert.equal(notes.date, '2026-12-14')
  assert.match(notes.body, /- 首个版本/)
  assert.doesNotMatch(notes.body, /CHANGELOG-HISTORY\.md/)
  assert.doesNotMatch(notes.body, /变更链接/)
})

test('CHANGELOG 提取：只有 Unreleased 段而无版本段落时报错', () => {
  const content = '# Changelog\n\n## Unreleased - 开发中\n\n- 开发中条目'
  assert.throws(() => extractLatestChangelog(content, '0.1.0'), /未找到/)
})

test('折行合并：中文行间直接拼接不留空格，结构换行保留', () => {
  const body = [
    '本版本围绕编辑效率：新增功能条与快捷键管理，',
    '并优化大纲视效。',
    '',
    '### 新增',
    '',
    '- **快速操作条**：顶栏按钮展开格式工具条，按组呈现常用',
    '  格式与标题菜单；展开状态',
    '  会记住。（PR #92）',
  ].join('\n')
  assert.equal(
    mergeSoftWraps(body),
    [
      '本版本围绕编辑效率：新增功能条与快捷键管理，并优化大纲视效。',
      '',
      '### 新增',
      '',
      '- **快速操作条**：顶栏按钮展开格式工具条，按组呈现常用格式与标题菜单；展开状态会记住。（PR #92）',
    ].join('\n'),
  )
})

test('折行合并：ASCII 词界补一个空格，HTML 注释块原样保留', () => {
  const body = [
    '- English text wrapping',
    '  across word',
    '  boundaries keeps one space.',
    '',
    '<!-- 变更链接',
    '0.1.0: https://example.com/commits/v0.1.0',
    '-->',
  ].join('\n')
  assert.equal(
    mergeSoftWraps(body),
    [
      '- English text wrapping across word boundaries keeps one space.',
      '',
      '<!-- 变更链接',
      '0.1.0: https://example.com/commits/v0.1.0',
      '-->',
    ].join('\n'),
  )
})

test('折行合并：中英混排的拼接点补盘古之白（0.1.0 段落实测盲区）', () => {
  const body = [
    '- **双视图编辑器**：基于源文本的「实时预览 + 阅读」双视图；实时预览由',
    '  CodeMirror 6 全文承载（视口外不建 DOM），阅读模式由 markdown-it 分块渲染',
    '  并按需挂载。',
    '- **独立设置页**：「Vsidian: 打开设置」进入扩展自带设置页，不占用 VSCode',
    '  统一设置中心。',
    '- 未支持 Obsidian 的',
    '  Canvas、白板。',
  ].join('\n')
  assert.equal(
    mergeSoftWraps(body),
    [
      '- **双视图编辑器**：基于源文本的「实时预览 + 阅读」双视图；实时预览由 CodeMirror 6 全文承载（视口外不建 DOM），阅读模式由 markdown-it 分块渲染并按需挂载。',
      '- **独立设置页**：「Vsidian: 打开设置」进入扩展自带设置页，不占用 VSCode 统一设置中心。',
      '- 未支持 Obsidian 的 Canvas、白板。',
    ].join('\n'),
  )
})

test('CHANGELOG 提取：返回的发布说明正文已合并段内折行', () => {
  const content = [
    '# Changelog',
    '',
    '## 0.2.0 - 2026-10-01',
    '',
    '### 新增',
    '',
    '- B 功能',
    '',
    '## 0.1.0 - 2026-09-25',
    '',
    '- 首个版本',
  ].join('\n')
  const notes = extractLatestChangelog(content, '0.2.0')
  assert.match(notes.body, /### 新增/)
  assert.match(notes.body, /- B 功能/)
  assert.doesNotMatch(notes.body, /0\.1\.0/)
})

test('unzip -l 解析：只提取"长度 日期 时间 路径"形态的文件行', () => {
  const listing = [
    'Archive:  vsidian-0.1.0.vsix',
    '  Length      Date    Time    Name',
    '---------  ---------- -----   ----',
    '     2477  2026-09-25 15:20   extension.vsixmanifest',
    '    10688  2026-09-25 15:20   extension/readme.md',
    '---------  ---------- -----   ----',
    '                    2 files',
  ].join('\n')
  const entries = parseUnzipListing(listing)
  assert.equal(entries.length, 2)
  assert.deepEqual(entries[0], { size: 2477, name: 'extension.vsixmanifest' })
  assert.equal(entries[1].name, 'extension/readme.md')
})

test('VSIX 检查：完整合法集合通过且零警告（#60 后单文件警告线 3MB，main.js 829KB 与 mermaid.js 2.62MB 均在线内）', () => {
  const result = inspectVsixEntries(makeEntries(), { iconPath: 'media/vsidian-icon-256.png' })
  assert.equal(result.ok, true)
  // #85 后总量两线上调 1MB：fixture 基线约 3.86MB 远低于警告线，全部
  // 单文件 < 3MB——合法基线不再有预期警告（#59 期 main.js 超 700KB
  // 警告线的口径作废）
  assert.deepEqual(result.warnings, [])
})

test('VSIX 检查：主题预览必需独立脚本，样式复用 main.css', () => {
  const script = 'extension/out/webview/editorThemePreview.js'
  const missing = inspectVsixEntries(makeEntries().filter(entry => entry.name !== script))
  assert.ok(missing.errors.some(error => error === `缺少运行时资产 ${script}`))
  const extra = inspectVsixEntries([...makeEntries(), { size: 1650, name: 'extension/out/webview/editorThemePreview.css' }])
  assert.ok(extra.errors.some(error => error.includes('未登记产物 extension/out/webview/editorThemePreview.css')))
})

test('包体预算：瘦身后实测 14,051 KB 在警告线以下，总量两线 15.0/15.5 MiB、单文件红线 4 MiB', () => {
  const entries = makeEntries()
  // v1.15.0 后包体瘦身批次实测基线：解压总量 14,051 KB ≈ 13.72 MiB（425 文件，
  // 2026-12-04 实测）；用户裁决将总量两线回调至警告 15.0 MiB / 失败 15.5 MiB
  // （前值 16.5/17.0 MiB 为 v1.4.0 发布轮裁决所设）；单文件 3/4 MiB 与图标线不动。
  const targetBytes = 14051 * 1024
  let remaining = targetBytes - entries.reduce((total, entry) => total + entry.size, 0)
  for (let i = 0; remaining > 0; i++) {
    const size = Math.min(remaining, 2 * 1024 * 1024)
    entries.push({ size, name: `extension/out/webview/pdfjs/cmaps/budget-${i}.bcmap` })
    remaining -= size
  }
  const result = inspectVsixEntries(entries)
  assert.equal(result.ok, true)
  assert.deepEqual(result.warnings, [])
  assert.equal(SIZE_LIMITS.totalWarnBytes, 15.0 * 1024 * 1024)
  assert.equal(SIZE_LIMITS.totalMaxBytes, 15.5 * 1024 * 1024)
  assert.equal(SIZE_LIMITS.fileMaxBytes, 4 * 1024 * 1024)
})

test('VSIX 检查：Mermaid 分块允许散列 JS，缺少整组或混入调试文件仍拒绝', () => {
  const entries = makeEntries()
  assert.equal(inspectVsixEntries(entries).ok, true)
  const missing = entries.filter(e => !e.name.includes('/mermaid-chunks/'))
  assert.ok(inspectVsixEntries(missing).errors.some(e => e.includes('mermaid-chunks')))
  const debug = [...entries, { size: 10, name: 'extension/out/webview/mermaid-chunks/debug.log' }]
  assert.ok(inspectVsixEntries(debug).errors.some(e => e.includes('debug.log')))
})

test('VSIX 检查：#337 pdfjs 资产目录按前缀放行（cmaps/字体/wasm/iccs 内建文件名不逐个登记）', () => {
  const withAssets = [
    ...makeEntries(),
    { size: 1300, name: 'extension/out/webview/pdfjs/cmaps/UniGB-UCS2-H.bcmap' },
    { size: 300148, name: 'extension/out/webview/pdfjs/standard_fonts/LiberationSans-Regular.ttf' },
    { size: 96000, name: 'extension/out/webview/pdfjs/wasm/openjpeg.wasm' },
    { size: 20480, name: 'extension/out/webview/pdfjs/iccs/CGATS001Compat-v2-micro.icc' },
  ]
  const result = inspectVsixEntries(withAssets, { iconPath: 'media/vsidian-icon-256.png' })
  assert.equal(result.ok, true, JSON.stringify(result.errors))
})

test('VSIX 检查：#337 .ttf 禁止模式例外仅限 pdfjs 资产目录（KaTeX 侧 ttf 回潮照拦）', () => {
  const katexTtf = [
    ...makeEntries(),
    { size: 1000, name: 'extension/out/webview/assets/KaTeX_Main-Regular.ttf' },
  ]
  const result = inspectVsixEntries(katexTtf, { iconPath: 'media/vsidian-icon-256.png' })
  assert.equal(result.ok, false)
  assert.ok(result.errors.some((e) => e.includes('KaTeX_Main-Regular.ttf')))
})

test('VSIX 检查：#337 pdfjs 目录外的未登记 out/ 产物仍拒绝（前缀白名单不外溢）', () => {
  const stray = [
    ...makeEntries(),
    { size: 500, name: 'extension/out/webview/pdfjs/stray.js' },
    { size: 500, name: 'extension/out/webview/pdfMain.js.map' },
  ]
  const result = inspectVsixEntries(stray, { iconPath: 'media/vsidian-icon-256.png' })
  assert.equal(result.ok, false)
  assert.ok(result.errors.some((e) => e.includes('stray.js')))
  assert.ok(result.errors.some((e) => e.includes('pdfMain.js.map')))
})

test('VSIX 检查：缺少任一 KaTeX 字体报错（公式回落系统字体的防线）', () => {
  const missing = makeEntries().filter(
    (e) => e.name !== 'extension/out/webview/assets/KaTeX_Size1-Regular.woff2',
  )
  const result = inspectVsixEntries(missing, { iconPath: 'media/vsidian-icon-256.png' })
  assert.equal(result.ok, false)
  assert.ok(result.errors.some((e) => e.includes('KaTeX_Size1-Regular.woff2')))
})

test('VSIX 检查：缺少任一快速操作 SVG 报错', () => {
  for (const key of ['blockMath', 'footnote', ...QUICK_ICON_KEYS.slice(-13)]) {
    for (const theme of ['light', 'dark']) {
      const name = `${theme}-${key}.svg`
      const missing = makeEntries().filter((entry) => entry.name !== `extension/out/webview/assets/${name}`)
      const result = inspectVsixEntries(missing, { iconPath: 'media/vsidian-icon-256.png' })
      assert.equal(result.ok, false, `${name} 缺失应失败`)
      assert.ok(result.errors.some((error) => error.includes('缺少') && error.includes(name)),
        `${name} 应被登记为必需资产`)
    }
  }
})

test('VSIX 检查：缺少任一原生顶栏拼色 SVG 报错', () => {
  for (const key of TITLEBAR_ICON_KEYS) {
    for (const theme of ['light', 'dark']) {
      const rel = `media/titlebar/${theme}/${key}.svg`
      const missing = makeEntries().filter((entry) => entry.name !== `extension/${rel}`)
      const result = inspectVsixEntries(missing, { iconPath: 'media/vsidian-icon-256.png' })
      assert.equal(result.ok, false, `${rel} 缺失应失败`)
      assert.ok(result.errors.some((error) => error.includes('缺少') && error.includes(rel)),
        `${rel} 应被登记为必需资产`)
    }
  }
})

test('VSIX 检查：官方 Agent Skills 不得混入 VSIX', () => {
  for (const name of [
    'extension/skills/vsidian-markdown/SKILL.md',
    'extension/skills/vsidian-css/references/style-contract.generated.json',
  ]) {
    const result = inspectVsixEntries([...makeEntries(), { size: 100, name }])
    assert.equal(result.ok, false, `${name} 应被拒绝`)
    assert.ok(result.errors.some((e) => e.includes('Agent Skills')), `${name} 应命中 Agent Skills 禁止模式`)
  }
})

test('VSIX 检查：快速操作制作源不得混入 VSIX', () => {
  for (const name of [
    'extension/media/quick-actions/contact-sheet.png',
    'extension/media/quick-actions/light/light-bold.png',
    'extension/media/quick-actions/light/light-bold.svg',
  ]) {
    const result = inspectVsixEntries([...makeEntries(), { size: 100, name }])
    assert.equal(result.ok, false, `${name} 应被拒绝`)
    assert.ok(result.errors.some((e) => e.includes('制作源')), `${name} 应指出制作源`)
  }
})

test('VSIX 检查：未知顶层条目报错（本地工具/日志混入防线——2026-10 实证本地工具产物目录与历史发布日志混入且黑名单拦不住）', () => {
  for (const name of [
    'extension/.zcode/plans/plan.md',
    'extension/.zcodeignore',
    'extension/.tool-remote-attachments/01a0e708/attachment.bin',
    'extension/release-ci-watch-0.4.0.log',
    'extension/未知新目录/asset.png',
  ]) {
    const result = inspectVsixEntries([...makeEntries(), { size: 500, name }])
    assert.equal(result.ok, false, `${name} 应被拒绝`)
    assert.ok(result.errors.some((e) => e.includes('未知顶层条目')), `${name} 应报未知顶层条目`)
  }
})

test('VSIX 检查：顶层白名单目录内的资产不误伤（out/ 与 media/ 各有专项检查）', () => {
  const result = inspectVsixEntries([...makeEntries(), { size: 500, name: 'extension/media/style-reference/style-reference.json' }])
  assert.ok(!result.errors.some((e) => e.includes('未知顶层条目')), 'media/ 顶层不应误报')
})

test('VSIX 检查：Markdown 导出引擎及许可证都必须随包', () => {
  for (const name of ['markdownExportEngine.cjs', 'markdownExportEngine.LICENSE']) {
    const result = inspectVsixEntries(makeEntries().filter(entry => !entry.name.endsWith(name)))
    assert.equal(result.ok, false)
    assert.ok(result.errors.some(error => error.includes('缺少运行时资产') &&
      error.toLowerCase().includes(name.toLowerCase())))
  }
})

test('VSIX 检查：缺少必需运行时资产报错（大小写不敏感匹配）', () => {
  const entries = makeEntries().map((e) =>
    e.name === 'extension/package.nls.json' ? { ...e, name: 'extension/other.json' } : e,
  )
  const result = inspectVsixEntries(entries, { iconPath: 'media/vsidian-icon-256.png' })
  assert.equal(result.ok, false)
  assert.ok(result.errors.some((e) => e.includes('package.nls.json')))
})

test('VSIX 检查：文件图标许可必须随包分发', () => {
  const entries = makeEntries().filter(e => !e.name.includes('great-icons/'))
  const result = inspectVsixEntries(entries, { iconPath: 'media/vsidian-icon-256.png' })
  assert.ok(result.errors.some(e => e.toLowerCase().includes('great-icons/license.txt')))
})

test('VSIX 检查：README 大小写形态变化仍被接受', () => {
  const entries = makeEntries().map((e) => (e.name === 'extension/readme.md' ? { ...e, name: 'extension/README.MD' } : e))
  const result = inspectVsixEntries(entries, { iconPath: 'media/vsidian-icon-256.png' })
  assert.equal(result.ok, true)
})

test('VSIX 检查：仓库管理与开发文件一律拒绝', () => {
  for (const [name, label] of [
    ['extension/.github/workflows/ci.yml', 'GitHub 平台配置'],
    ['extension/.gitmodules', '子模块'],
    ['extension/vendor/obsidian-export/cli-ts/dist/index.js', '子模块'],
    ['extension/out/webview/main.js.map', 'sourcemap'],
    ['extension/README.en.md', '英文 README'],
    ['extension/CHANGELOG-HISTORY.md', '历史变更归档'],
    ['extension/changelog-history.md', '历史变更归档'],
    ['extension/scripts/release.mjs', '构建脚本'],
    ['extension/package-lock.json', 'lockfile'],
  ]) {
    const result = inspectVsixEntries([...makeEntries(), { size: 100, name }])
    assert.equal(result.ok, false, `${name} 应被拒绝`)
    assert.ok(result.errors.some((e) => e.includes(label)), `${name} 的错误应标注 ${label}`)
  }
})

test('VSIX 检查：out/ 未登记产物拒绝（白名单拦「多」，评审 C1）', () => {
  for (const name of [
    'extension/out/webview/zz_analyze.css', // 调试遗留（v0.1.0 后实测发生过）
    'extension/out/webview/assets/KaTeX_Main-Regular.woff', // 裁剪失效的多余格式（同时被 C7 拦）
    'extension/out/webview/vendor.js', // 未登记的新产物
  ]) {
    const result = inspectVsixEntries([...makeEntries(), { size: 100, name }])
    assert.equal(result.ok, false, `${name} 应被拒绝`)
    assert.ok(result.errors.some((e) => e.includes('未登记产物')), `${name} 的错误应标注未登记产物`)
  }
})

test('VSIX 检查：woff/ttf 字体拒绝（字体裁剪失效防线，评审 C7）', () => {
  for (const name of [
    'extension/out/webview/assets/KaTeX_Main-Regular.woff',
    'extension/out/webview/assets/KaTeX_Main-Regular.ttf',
    'extension/media/fonts/some.ttf',
  ]) {
    const result = inspectVsixEntries([...makeEntries(), { size: 100, name }])
    assert.equal(result.ok, false, `${name} 应被拒绝`)
    assert.ok(
      result.errors.some((e) => e.includes('woff2')),
      `${name} 的错误应指向仅 woff2 约定`,
    )
  }
})

test('VSIX 检查：icon 缺失或超限报错（原图不得混入包内）', () => {
  const missing = inspectVsixEntries(makeEntries().filter((e) => !e.name.endsWith('vsidian-icon-256.png')), { iconPath: 'media/vsidian-icon-256.png' })
  assert.equal(missing.ok, false)
  assert.ok(missing.errors.some((e) => e.includes('缺少图标')))

  // 原图体积（约 598 KB > 100 KB 上限）即使混入也会被体积闸拦下
  const oversized = inspectVsixEntries(
    makeEntries().map((e) => (e.name.endsWith('vsidian-icon-256.png') ? { ...e, size: 598260 } : e)),
    { iconPath: 'media/vsidian-icon-256.png' },
  )
  assert.equal(oversized.ok, false)
  assert.ok(oversized.errors.some((e) => e.includes('图标')))
})

test('VSIX 检查：缺少 mermaid.js 报错（#60 图表渲染器懒加载产物的防线）', () => {
  const missing = makeEntries().filter((e) => e.name !== 'extension/out/webview/mermaid.js')
  const result = inspectVsixEntries(missing, { iconPath: 'media/vsidian-icon-256.png' })
  assert.equal(result.ok, false)
  assert.ok(result.errors.some((e) => e.includes('out/webview/mermaid.js')))
})

test('VSIX 检查：缺少共享 KaTeX、共享 webview chunks 或样式参考英文覆盖均报错', () => {
  const missingKatex = makeEntries().filter((e) => e.name !== 'extension/out/webview/katex.min.js')
  assert.ok(inspectVsixEntries(missingKatex).errors.some((e) => e.includes('out/webview/katex.min.js')))

  const missingChunks = makeEntries().filter((e) => !e.name.startsWith('extension/out/webview/chunks/'))
  assert.ok(inspectVsixEntries(missingChunks).errors.some((e) => e.includes('out/webview/chunks/*.js')))

  const missingEnRef = makeEntries().filter((e) => e.name !== 'extension/media/style-reference/style-reference-en.json')
  assert.ok(inspectVsixEntries(missingEnRef).errors.some((e) => e.includes('media/style-reference/style-reference-en.json')))
})

test('VSIX 检查：缺少 Mermaid 导出 Worker 报错', () => {
  const missing = makeEntries().filter((e) => e.name !== 'extension/out/webview/mermaidExportWorker.js')
  assert.ok(inspectVsixEntries(missing).errors.some((e) => e.includes('out/webview/mermaidExportWorker.js')))
})

test('VSIX 检查：解压总体积与单文件双阈值（警告线与失败线）', () => {
  // 总量恰过警告线：增量均摊到全部条目。#85 后单次上调 1MB 时摊两条
  // 够用；0.8.0 起两线各上调 2MB，溢出增量的一半已超过 mermaid.js 距
  // 4MB 单文件上限的余量（约 1.4MB）——摊两条会先触发单文件失败，
  // 断言语义就变了，故改为全条目均摊（每条约 +30KB，无一超单文件线）。
  const base = makeEntries()
  const baseTotal = base.reduce((sum, e) => sum + e.size, 0)
  const overflow = Math.floor(SIZE_LIMITS.totalWarnBytes) - baseTotal + 1
  const per = Math.floor(overflow / base.length)
  const rem = overflow - per * base.length
  const warnEntries = base.map((e, i) => ({ ...e, size: e.size + per + (i < rem ? 1 : 0) }))
  const warn = inspectVsixEntries(warnEntries)
  assert.equal(warn.ok, true)
  assert.ok(warn.warnings.some((w) => w.includes('警告线')), '总量过警告线应有警告不失败')

  const fail = makeEntries().map((e) => ({ ...e, size: 1000 }))
  fail.push({ size: Math.floor(SIZE_LIMITS.totalMaxBytes), name: 'extension/out/webview/bloat.js' })
  const result = inspectVsixEntries(fail)
  assert.equal(result.ok, false)
  assert.ok(result.errors.some((e) => e.includes('上限')))
})

test('发布前 CHANGELOG 结构检查：顶部存在 Unreleased 段通过，缺失时阻断', () => {
  const okMd = '# Changelog\n\n## Unreleased - 开发中\n\n## 1.22.2 - 2026-12-16\n\n- 更新'
  assert.equal(inspectPrimaryChangelogUnreleasedHeader(okMd).ok, true)

  const missingMd = '# Changelog\n\n## 1.22.2 - 2026-12-16\n\n- 更新'
  const bad = inspectPrimaryChangelogUnreleasedHeader(missingMd)
  assert.equal(bad.ok, false)
  assert.match(bad.error, /Unreleased/)
})

test('发布前 API CHANGELOG 检查：Unreleased 为空或仅含注释通过，非空时阻断', () => {
  const emptyApi = '# API Changelog\n\n## Unreleased - 开发中\n\n<!-- 暂无 -->\n\n## 1.10.0 - 2026-12-14\n\n- 新增接口'
  assert.equal(inspectApiChangelogUnreleased(emptyApi).ok, true)

  const pendingApi = '# API Changelog\n\n## Unreleased - 开发中\n\n- 新增 registerFoo 接口\n\n## 1.10.0 - 2026-12-14\n\n- 旧接口'
  const blocked = inspectApiChangelogUnreleased(pendingApi)
  assert.equal(blocked.ok, false)
  assert.match(blocked.error, /未转正/)
  assert.equal(blocked.entries.length, 1)

  const noSection = '# API Changelog\n\n## 1.10.0 - 2026-12-14\n\n- 旧接口'
  assert.equal(inspectApiChangelogUnreleased(noSection).ok, false)
})

test('发布前 CHANGELOG 内部黑话扫描：检出内部词汇与行号，用户可见表达零命中', () => {
  const clean = '### 新增\n\n- 新增脚注跳转与悬停预览。\n- 修复表格滚动错位。'
  assert.deepEqual(scanChangelogInternalJargon(clean), [])

  const noisy = [
    '### 修复',
    '',
    '- 修复扩展宿主同步链路问题，经用户裁决通过验收。',
    '- 优化图表显示。',
  ].join('\n')
  const hits = scanChangelogInternalJargon(noisy)
  assert.equal(hits.length, 1)
  assert.equal(hits[0].line, 3)
  assert.deepEqual(hits[0].terms, ['宿主', '链路', '验收', '裁决'])
})
