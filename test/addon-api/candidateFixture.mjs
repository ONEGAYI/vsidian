// API 契约测试、负向演示和发布入口复用相同的隔离候选树，不复制构建产物或凭据。
import { execFileSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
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

// 复演五项尚未决定时的复核、延期和互斥的退役分支。只冻结当时的输入，
// 运行当前检查器；不从真实台账删除决定或跳过历史检查。
const beforePromotion = '366136cc5c5653717f425a94ff727057c9ae31c0'
const snapshot = new Map()
export function buildUndecidedTree(options) {
  const sim = buildSimTree(options)
  for (const file of [
    baselinePath, 'docs/addons/api-reference.md', 'test/addon-api/release-evidence.json',
    'src/shared/addonApiCatalog.ts', 'src/shared/addonIdentity.ts', 'src/shared/addonPage.ts',
    'src/shared/addonFoldApi.ts', 'src/shared/addonEditApi.ts', 'src/shared/addonSyntaxApi.ts',
    'src/shared/addonHostSettingsApi.ts', 'src/webview/addonPageLoader.ts',
  ]) {
    if (!snapshot.has(file)) {
      snapshot.set(file, execFileSync('git', ['show', `${beforePromotion}:${file}`], { cwd: root, maxBuffer: 4 * 1024 * 1024 }))
    }
    writeFileSync(path.join(sim, file), snapshot.get(file))
  }
  return sim
}
