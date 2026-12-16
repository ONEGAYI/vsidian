// API 契约测试、负向演示和发布入口复用相同的隔离候选树，不复制构建产物或凭据。
import { cpSync, mkdirSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../', import.meta.url))
const baselinePath = 'test/addon-api/baseline-bootstrap-1.json'

export function buildSimTree({ parent = tmpdir(), extra = [] } = {}) {
  const baseline = JSON.parse(readFileSync(path.join(root, baselinePath), 'utf8'))
  const files = new Set([
    baselinePath, 'package.json', 'docs/addons/api-reference.md', 'test/addon-api/release-evidence.json',
    'src/host/addons/addonRegistry.ts', 'src/webview/addonPageLoader.ts', 'src/shared/addonPage.ts',
    ...extra,
  ])
  for (const file of baseline.guardManifest.requiredFiles) files.add(file.path)
  for (const module of Object.keys(baseline.declarations)) files.add(module)
  for (const entry of baseline.entries) for (const file of entry.verification) files.add(file)
  mkdirSync(parent, { recursive: true })
  const sim = mkdtempSync(path.join(parent, 'vsidian-api-sim-'))
  for (const rel of files) {
    const to = path.join(sim, rel)
    mkdirSync(path.dirname(to), { recursive: true })
    cpSync(path.join(root, rel), to)
  }
  return sim
}
