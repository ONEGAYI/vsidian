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
    // 主题登记新增的签名源和验证文件尚不在 bootstrap 基线中，候选树仍须按实复制。
    'src/shared/editorThemes.ts', 'test/unit/editorThemes.test.ts',
    'test/unit/themeSettings.test.ts', 'test/browser/addonThemeSettingsHost.mjs',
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
// 复演五项已决定转正、尚未升版 1.23.0 / API 1.11.0 时的候选组装、跨日重试与落账。
const beforePromotionRelease = 'c67752fbc3bbd3aac5a19b6369c44eaddcdfdda4'
const snapshot = new Map()
// 历史实验盘点必须同时还原当时的公开声明和宿主/页面装配，不能混入新入口。
const suggestionSources = [
  'src/shared/addonCommands.ts', 'src/shared/addonSuggestions.ts', 'src/shared/addonSuggestionLayout.ts',
  'src/shared/addonPage.ts', 'src/host/addons/addonRegistry.ts', 'src/webview/addonPageLoader.ts',
]
function restoreSnapshot(sim, commit, files) {
  for (const file of files) {
    const key = `${commit}:${file}`
    if (!snapshot.has(key)) {
      snapshot.set(key, execFileSync('git', ['show', `${commit}:${file}`], { cwd: root, maxBuffer: 4 * 1024 * 1024 }))
    }
    writeFileSync(path.join(sim, file), snapshot.get(key))
  }
  return sim
}
export function buildUndecidedTree(options) {
  return restoreSnapshot(buildSimTree(options), beforePromotion, [
    baselinePath, 'docs/addons/api-reference.md', 'test/addon-api/release-evidence.json',
    'src/shared/addonApiCatalog.ts', 'src/shared/addonIdentity.ts', ...suggestionSources,
    'src/shared/addonFoldApi.ts', 'src/shared/addonEditApi.ts', 'src/shared/addonSyntaxApi.ts',
    'src/shared/addonHostSettingsApi.ts',
  ])
}
export function buildPrePromotionReleaseTree(options) {
  return restoreSnapshot(buildSimTree(options), beforePromotionRelease, [
    baselinePath, 'package.json', 'docs/addons/api-reference.md', 'test/addon-api/release-evidence.json',
    'src/shared/addonApiCatalog.ts', 'src/shared/addonIdentity.ts', ...suggestionSources,
  ])
}
