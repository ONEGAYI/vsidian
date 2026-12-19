// push 和 PR 共用此处的路径规则；changes 在安装依赖前运行。
import { execFileSync } from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'

const docs = 'run-docs-guard'
const checks = [docs, 'run-unit', 'run-style-contract', 'run-addon-api-contract']
const all = [...checks, 'run-integration', 'run-browser', 'run-text-appearance']

function jobsFor(file) {
  // 集成套件读取浏览器 HTTPS 夹具，浏览器宿主复用集成入口，优先于文档和测试域豁免。
  if (file.startsWith('test/browser/fixtures/') || file === 'test/integration/testHost.mjs') return all
  if (file === 'CHANGELOG.md' || file === 'CHANGELOG-HISTORY.md') return [docs, 'run-style-contract']
  if (file === 'CHANGELOG-API.md' || file.startsWith('docs/addons/')) return [docs, 'run-addon-api-contract']
  if (file.startsWith('skills/')) return checks
  // fixtures.mjs 直接读取此笔记，按下方集成测试域分配任务。
  if (file !== 'test/integration/viewport-mermaid.md' && (file.endsWith('.md') || file.endsWith('.txt'))) return [docs]
  if (file === '.agents/skills/file-tree/tree.json' || file.startsWith('docs/images/') || file.startsWith('docs/perf/data/')) return [docs]

  if (file.startsWith('test/unit/')) return checks
  if (file.startsWith('test/browser/')) return [...checks, 'run-browser']
  if (file.startsWith('test/integration/')) {
    return [...checks, 'run-integration', 'run-text-appearance']
  }
  return all
}

export function classifyChanges(files) {
  const enabled = new Set(files.length ? files.flatMap(jobsFor) : all)
  return Object.fromEntries(all.map(key => [key, enabled.has(key)]))
}

export function probeChanges({ GITHUB_EVENT_NAME, GITHUB_BASE_REF, BEFORE }, exec = execFileSync) {
  let range
  if (GITHUB_EVENT_NAME === 'pull_request' && GITHUB_BASE_REF) {
    range = 'origin/' + GITHUB_BASE_REF + '...HEAD'
  } else if (GITHUB_EVENT_NAME === 'push' && /^[0-9a-f]{40}$/i.test(BEFORE) && !/^0+$/.test(BEFORE)) {
    range = BEFORE + '..HEAD'
  } else {
    return classifyChanges([])
  }

  try {
    // 禁止改名折叠：源码改名为 .md 时必须同时检查被删除的旧路径。
    // -z 原样输出路径，文件名中的制表符、引号和换行不参与分隔。
    const diff = exec('git', ['diff', '--no-renames', '--name-only', '-z', range], {
      encoding: 'utf8',
    })
    return classifyChanges(diff.split('\0').filter(Boolean))
  } catch (error) {
    console.warn('无法探测变更，运行全部检查：', error.message)
    return classifyChanges([])
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const outputs = Object.entries(probeChanges(process.env)).map(([key, value]) => key + '=' + value)
  appendFileSync(process.env.GITHUB_OUTPUT, outputs.join('\n') + '\n')
}
