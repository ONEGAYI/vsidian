import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { describe, expect, it, vi } from 'vitest'
import { parse } from 'yaml'
// @ts-expect-error 变更探测在安装依赖前运行，直接测试同一份无声明 ESM
import { classifyChanges, probeChanges } from '../../scripts/ciChanges.mjs'

const docs = 'run-docs-guard'
const unit = 'run-unit'
const style = 'run-style-contract'
const addon = 'run-addon-api-contract'
const integration = 'run-integration'
const browser = 'run-browser'
const appearance = 'run-text-appearance'
const all = [docs, unit, style, addon, integration, browser, appearance]
const checks = [docs, unit, style, addon]

function expected(...enabled: string[]) {
  return Object.fromEntries(all.map(key => [key, enabled.includes(key)]))
}

describe('变更分层：只豁免确证不受影响的检查', () => {
  it('普通文档和非构建资产仅跑轻量 docs-guard 并豁免重任务，目录和扩展名按完整边界匹配', () => {
    expect(classifyChanges([
      'README.md', 'notes/中文 说明.txt', 'test/unit/README.md',
      'docs/images/sub/shot.png', 'docs/perf/data/run.json',
    ])).toEqual(expected(docs))
    for (const path of ['.agents2/task.py', 'docs/images2/icon.png', 'docs/perf/database/x', 'a.md.js', 'a.MD']) {
      expect(classifyChanges([path]), path).toEqual(expected(...all))
    }
  })

  it('技能目录仅豁免文件树数据及普通文档（仍跑 docs-guard），工具和查看器代码全跑', () => {
    expect(classifyChanges(['.agents/skills/file-tree/tree.json'])).toEqual(expected(docs))
    expect(classifyChanges(['.agents/skills/release/SKILL.md'])).toEqual(expected(docs))
    for (const path of ['scripts/tree_tool.py', 'viewer/assets/index.js', 'other.json']) {
      expect(classifyChanges(['.agents/skills/file-tree/' + path]), path).toEqual(expected(...all))
    }
  })

  it('官方公开 skills/ 目录变动触发单测与契约检查（含生成一致性与活样本断言）', () => {
    for (const path of [
      'skills/vsidian-markdown/SKILL.md',
      'skills/vsidian-markdown/references/facts.generated.md',
      'skills/vsidian-css/scripts/query_style_contract.mjs',
    ]) {
      expect(classifyChanges([path]), path).toEqual(expected(...checks))
    }
  })

  it('浏览器夹具也被集成宿主读取，优先于测试域和普通文档豁免', () => {
    for (const path of ['https/localhost-cert.pem', 'https/localhost-key.pem', 'note.md']) {
      expect(classifyChanges(['test/browser/fixtures/' + path]), path).toEqual(expected(...all))
    }
    expect(classifyChanges(['test/browser/fixtures2/a.js'])).toEqual(expected(...checks, browser))
  })

  it('视口回归笔记是集成宿主输入，不因 Markdown 后缀豁免集成测试', () => {
    const fixture = 'test/integration/viewport-mermaid.md'
    expect(classifyChanges([fixture])).toEqual(expected(...checks, integration, appearance))
    expect(classifyChanges([fixture, 'test/browser/groups.mjs'])).toEqual(expected(...all))
    expect(classifyChanges(['test/integration/README.md'])).toEqual(expected(docs))
  })

  it('契约文档只触发 docs-guard 与所属门禁；基线 guardManifest 的文档也必须覆盖', () => {
    for (const path of ['CHANGELOG.md', 'CHANGELOG-HISTORY.md']) {
      expect(classifyChanges([path])).toEqual(expected(docs, style))
    }
    for (const path of ['CHANGELOG-API.md', 'docs/addons/api-reference.md', 'docs/addons/examples/data.json']) {
      expect(classifyChanges([path])).toEqual(expected(docs, addon))
    }
    for (const [file, gate] of [
      ['test/style-contract/baseline-v0.4.0.json', style],
      ['test/addon-api/baseline-bootstrap-1.json', addon],
    ]) {
      const { guardManifest } = JSON.parse(readFileSync(file, 'utf8'))
      for (const { path } of guardManifest.requiredFiles) {
        if (/\.(md|txt)$/.test(path)) expect(classifyChanges([path]), path).toEqual(expected(docs, gate))
      }
    }
    expect(classifyChanges(['CHANGELOG.md', 'docs/addons/guide.md', 'README.md'])).toEqual(expected(docs, style, addon))
  })

  it('按测试域分配重任务，取并集而非按第一项或最后一项决定', () => {
    const u = 'test/unit/a.test.ts'
    const b = 'test/browser/groups.test.mjs'
    const i = 'test/integration/suite/cases.ts'
    expect(classifyChanges([u])).toEqual(expected(...checks))
    expect(classifyChanges([b])).toEqual(expected(...checks, browser))
    expect(classifyChanges([i])).toEqual(expected(...checks, integration, appearance))
    expect(classifyChanges([b, u, 'README.md'])).toEqual(expected(...checks, browser))
    expect(classifyChanges([u, i, 'CHANGELOG-API.md'])).toEqual(expected(...checks, integration, appearance))
    expect(classifyChanges([i, b])).toEqual(expected(...all))
  })

  it('共享宿主、未识别路径、源码改名为文档均全跑', () => {
    for (const path of [
      'test/integration/testHost.mjs', 'test/fixtures/f.js', 'test/examples/t.js', 'test/browser2/a.mjs',
      'scripts/ciChanges.mjs', '.github/workflows/ci.yml', 'package-lock.json', 'package.json',
      'media/x.svg', 'vendor/obsidian-export', 'unknown', 'src/old.ts',
    ]) {
      expect(classifyChanges(['test/unit/a.ts', path, 'new.md']), path).toEqual(expected(...all))
    }
    const git = vi.fn(() => 'src/old.ts\0new.md\0')
    const env = { GITHUB_EVENT_NAME: 'pull_request', GITHUB_BASE_REF: 'main' }
    expect(probeChanges(env, git)).toEqual(expected(...all))
    expect(git).toHaveBeenCalledWith('git', [
      'diff', '--no-renames', '--name-only', '-z', 'origin/main...HEAD',
    ], expect.anything())
  })

  it('按 NUL 拆分文件名；制表符、空格、引号和换行都是路径内容', () => {
    const env = { GITHUB_EVENT_NAME: 'pull_request', GITHUB_BASE_REF: 'main' }
    const docsList = '说明\t文件 名.md\0docs/"引号"\n下一行.md\0'
    expect(probeChanges(env, () => docsList)).toEqual(expected(docs))
    expect(probeChanges(env, () => docsList + 'CHANGELOG.md\0')).toEqual(expected(docs, style))
  })

  it('手动、无基点、全零、空差异及 git 故障均全跑；正常 push 用前后两点', () => {
    const git = vi.fn(() => 'README.md\0')
    const push = { GITHUB_EVENT_NAME: 'push', BEFORE: 'a'.repeat(40) }
    for (const env of [
      { GITHUB_EVENT_NAME: 'workflow_dispatch' }, { GITHUB_EVENT_NAME: 'pull_request' },
      { ...push, BEFORE: '0'.repeat(40) }, { ...push, BEFORE: '' },
    ]) expect(probeChanges(env, git)).toEqual(expected(...all))
    expect(git).not.toHaveBeenCalled()
    expect(probeChanges(push, git)).toEqual(expected(docs))
    expect(git.mock.calls[0]).toEqual(['git', expect.arrayContaining([push.BEFORE + '..HEAD']), expect.anything()])
    expect(classifyChanges([])).toEqual(expected(...all))
    expect(probeChanges(push, () => '')).toEqual(expected(...all))
    expect(probeChanges(push, () => { throw Error('no base') })).toEqual(expected(...all))
  })
})

function workflow(name: string) {
  return parse(readFileSync('.github/workflows/' + name + '.yml', 'utf8'))
}
const ci = workflow('ci')
const { jobs } = ci
type Step = { run?: string; uses?: string; if?: string }

describe('CI 触发、缓存和必需检查', () => {
  it('main 推送与 PR 均不按路径过滤；手动全量独立于同分支自动运行', () => {
    expect(ci.on.push).toEqual({ branches: ['main'] })
    expect(ci.on.pull_request).toBeNull()
    expect(ci.on.workflow_dispatch).toBeNull()
    expect(ci.concurrency).toEqual({
      group: "${{ github.workflow }}-${{ github.event_name == 'workflow_dispatch' && format('dispatch-{0}', github.run_id) || github.ref }}",
      'cancel-in-progress': true,
    })
  })

  it('同标签的正式发布与手动补发共用队列，不取消运行中或等待中的正式发布', () => {
    expect(workflow('release').concurrency).toEqual({
      group: 'release-${{ inputs.tag || github.ref_name }}',
      'cancel-in-progress': false,
      queue: 'max',
    })
  })

  it('已有补发运行时，第二次补发不能挤掉已排队的 tag push（vsidianPR844-001）', () => {
    // 按进入同一并发组的顺序模拟；未指定 queue 时，single 只保留最新等待项。
    function executionOrder(queue: 'single' | 'max' = 'single') {
      const running = 'dispatch-1'
      const pending: string[] = []
      for (const next of ['tag-push', 'dispatch-2']) {
        if (queue === 'single') pending.length = 0
        pending.push(next)
      }
      return [running, ...pending]
    }
    expect(executionOrder('single')).toEqual(['dispatch-1', 'dispatch-2'])
    expect(executionOrder(workflow('release').concurrency.queue)).toEqual(['dispatch-1', 'tag-push', 'dispatch-2'])
  })

  it('Marketplace 只在成功下载指定 Release 的 VSIX 后发布', () => {
    const { steps } = workflow('release').jobs.marketplace
    const download = steps.findIndex((step: Step) => step.run?.startsWith('gh release download'))
    const publish = steps.findIndex((step: Step) => step.run?.includes(' publish --oidc'))
    expect(download).toBeGreaterThanOrEqual(0)
    expect(steps[download].run).toBe("gh release download --pattern '*.vsix' -R \"$GITHUB_REPOSITORY\" -- \"$RELEASE_TAG\"")
    expect(steps[download].if).toBeUndefined()
    expect(steps[download]['continue-on-error']).toBeUndefined()
    expect(publish).toBeGreaterThan(download)
    expect(steps[publish].if).toBeUndefined()
  })

  it('关闭 PR 时清理任务与该 PR 的 CI 使用同一并发组，取消未结束的 CI', () => {
    const cleanup = workflow('cleanup-cache')
    expect(ci.name).toBe('CI')
    expect(cleanup.concurrency).toEqual({
      group: ci.name + '-refs/pull/${{ github.event.number }}/merge',
      'cancel-in-progress': true,
    })
  })

  it('门禁审查统计保留分流脚本，不把 CHANGELOG 归入检查器和基线改动', () => {
    for (const id of ['style-contract', 'addon-api-contract']) {
      const summary = jobs[id].steps.find((s: Step) => s.run?.includes('git diff --stat'))
      expect(summary.run).toContain('scripts/ciChanges.mjs')
      expect(summary.run).not.toContain('CHANGELOG')
    }
  })

  it('探测完整历史，七路输出接到对应 job；失败或缺失输出不能豁免', () => {
    expect(jobs.changes.steps[0].with['fetch-depth']).toBe(0)
    expect(jobs.changes.steps).toContainEqual(expect.objectContaining({
      id: 'probe', run: 'node scripts/ciChanges.mjs', env: { BEFORE: '${{ github.event.before }}' },
    }))
    expect(jobs.changes.outputs).toEqual(Object.fromEntries(all.map(key => [key, '${{ steps.probe.outputs.' + key + ' }}'])))
    const missing = all.map(key => "needs.changes.outputs." + key + " == ''").join(' || ')
    const groups = {
      [docs]: ['docs-guard'],
      [unit]: ['unit_shard', 'unit'], [style]: ['style-contract'], [addon]: ['addon-api-contract'],
      [integration]: ['integration_shard', 'integration-sensitive', 'integration'],
      [browser]: ['browser_shard', 'browser_minimap_perf', 'browser'],
      [appearance]: ['text-appearance'],
    }
    expect(Object.keys(jobs).sort()).toEqual(['changes', ...Object.values(groups).flat()].sort())
    for (const [flag, ids] of Object.entries(groups)) {
      for (const id of ids) {
        expect([jobs[id].needs].flat(), id).toContain('changes')
        expect(jobs[id].if, id).toBe("${{ !cancelled() && (needs.changes.result != 'success' || "
          + missing + " || needs.changes.outputs." + flag + " != 'false') }}")
      }
    }
    for (const id of ['text-appearance', 'browser_minimap_perf']) {
      expect(jobs[id].needs).toEqual(['changes', 'docs-guard'])
    }
    const docsGuardSteps: Step[] = jobs['docs-guard'].steps
    expect(docsGuardSteps.some((s) => s.run?.includes('tree_tool.py check --strict'))).toBe(true)
    expect(docsGuardSteps.some((s) => s.run?.includes('scripts/checkDocsLinks.mjs'))).toBe(true)
  })

  it('逐一缺失任一输出时全部下游运行；取消优先于失败和缺失输出', () => {
    const disabled = Object.fromEntries(all.map(key => [key, 'false']))
    for (const id of Object.keys(jobs).filter(id => id !== 'changes')) {
      // 按实读表达式求值：Actions 支持带连字符的属性名，缺失属性求值为空串。
      const expression = jobs[id].if.slice(3, -2).replace(
        /needs\.changes\.outputs\.(run-[a-z-]+)/g, '(needs.changes.outputs["$1"] ?? "")',
      )
      const evaluate = (outputs: Record<string, string>, cancelled: boolean, result = 'success') =>
        runInNewContext(expression, { needs: { changes: { outputs, result } }, always: () => true, cancelled: () => cancelled })
      expect(evaluate(disabled, false), id).toBe(false)
      for (const key of all) {
        const partial = { ...disabled }
        delete partial[key]
        expect(evaluate(partial, false), id + ': ' + key).toBe(true)
        expect(evaluate(partial, true), id + ': ' + key).toBe(false)
      }
      expect(evaluate(disabled, false, 'failure'), id).toBe(true)
      expect(evaluate(disabled, true, 'failure'), id).toBe(false)
    }
  })

  it('六个 core 作业、敏感组和外观测试只在启动前缓存固定版本的宿主目录', () => {
    expect(jobs.integration_shard.strategy.matrix.shard).toEqual([1, 2, 3, 4, 5, 6])
    for (const id of ['integration_shard', 'integration-sensitive', 'text-appearance']) {
      const steps = jobs[id].steps
      const caches = steps.filter((s: Step) => s.uses === 'actions/cache@v4')
      expect(caches).toHaveLength(1)
      expect(caches[0].with).toEqual({
        path: '.vscode-test/vscode-linux-x64-1.82.3', key: 'vscode-host-linux-x64-1.82.3',
      })
      expect(steps.indexOf(caches[0])).toBeLessThan(steps.findIndex((s: Step) => s.run?.includes(
        id === 'text-appearance' ? 'npm run test:text-appearance' : 'npm run test:integration',
      )))
    }
  })

  it('unit 四片都先构建再跑 Vitest，仅第一片增量检查类型，第二片复用本地 Node 清单', () => {
    const shard = jobs.unit_shard
    expect(shard.needs).toBe('changes')
    expect(shard['runs-on']).toBe('ubuntu-latest')
    expect(shard.strategy).toEqual({ 'fail-fast': false, matrix: { shard: [1, 2, 3, 4] } })
    expect(shard.steps[0].with).toMatchObject({ 'fetch-depth': 0, 'fetch-tags': true, submodules: true })
    const { scripts } = JSON.parse(readFileSync('package.json', 'utf8'))
    expect(scripts.compile).toBe('npm run compile:build && tsc --noEmit')
    expect(scripts['compile:build']).toBe([
      'node scripts/genNls.mjs', 'node scripts/genStyleGuide.mjs', 'node scripts/genAddonApiRef.mjs', 'node esbuild.mjs',
    ].join(' && '))
    const build = shard.steps.find((s: Step) => s.run === 'npm run compile:build')
    expect(build.if).toBeUndefined()
    const cache = shard.steps.find((s: Step) => s.uses === 'actions/cache@v4')
    const prefix = "tsc-${{ runner.os }}-${{ hashFiles('tsconfig.json', 'package-lock.json') }}-"
    expect(cache.if).toBe('matrix.shard == 1')
    expect(cache.with.path).toBe('out/.tsc.tsbuildinfo')
    expect(cache.with.key).toBe(prefix + '${{ github.sha }}')
    expect(cache.with['restore-keys'].trim()).toBe(prefix)
    const typecheck = shard.steps.find((s: Step) => s.run?.includes('--tsBuildInfoFile'))
    expect(typecheck.if).toBe('matrix.shard == 1')
    expect(typecheck.run).toBe('npx --no-install tsc --noEmit --incremental --tsBuildInfoFile out/.tsc.tsbuildinfo')
    const vitest = shard.steps.find((s: Step) => s.run?.includes('vitest run --shard=${{ matrix.shard }}/4'))
    expect(vitest.if).toBeUndefined()
    expect(shard.steps.indexOf(build)).toBeLessThan(shard.steps.indexOf(cache))
    expect(shard.steps.indexOf(cache)).toBeLessThan(shard.steps.indexOf(typecheck))
    expect(shard.steps.indexOf(typecheck)).toBeLessThan(shard.steps.indexOf(vitest))
    expect(shard.steps.find((s: Step) => s.run === 'npm run test:unit:node').if).toBe('matrix.shard == 2')
    expect(scripts['test:unit']).toBe('vitest run && npm run test:unit:node')
    expect(scripts['test:unit:vitest']).toBe('vitest run')
    expect(scripts['test:full']).toBe('node scripts/testFull.mjs')
    expect(jobs.unit.name).toBe('unit')
    expect(jobs.unit.needs).toEqual(['changes', 'unit_shard'])
    expect(jobs.unit.steps[0].env.SHARD_RESULT).toBe('${{ needs.unit_shard.result }}')
    expect(jobs.unit.steps[0].run).toBe('test "$SHARD_RESULT" = success')
    expect(jobs.unit['continue-on-error']).toBeUndefined()
  })

  it('本地和 CI 共用的 node --test 命令包含完整的 13 个契约文件', () => {
    const { scripts } = JSON.parse(readFileSync('package.json', 'utf8'))
    const [node, flag, ...files] = scripts['test:unit:node'].split(/\s+/)
    expect([node, flag]).toEqual(['node', '--test'])
    expect(files.sort()).toEqual([
      'test/full.test.mjs',
      'test/fixtures/addon-v02/sdk/buildAddon.test.mjs',
      'test/integration/testHost.test.mjs',
      'test/integration/installSupport.test.mjs',
      'test/integration/t17RemoteSsh.test.mjs',
      'test/release/archiveChangelog.test.mjs',
      'test/release/release.test.mjs',
      'test/release/markdownExportBuild.test.mjs',
      'test/browser/runner.test.mjs',
      'test/browser/groups.test.mjs',
      'test/browser/buildBroker.test.mjs',
      'test/style-contract/checkStyleContract.test.mjs',
      'test/addon-api/checkAddonApiCompat.test.mjs',
    ].sort())
  })
})

it('仅同仓 PR 关闭时清理对应 merge ref，空列表和已删除可重入，权限错误仍失败', async () => {
  const cleanup = workflow('cleanup-cache')
  expect(cleanup.on).toEqual({ pull_request: { types: ['closed'] } })
  expect(cleanup.permissions).toEqual({ actions: 'write' })
  expect(cleanup.jobs.cleanup.if).toBe('${{ github.event.pull_request.head.repo.full_name == github.repository }}')
  const { steps } = cleanup.jobs.cleanup
  expect(steps).toHaveLength(1)
  expect(steps[0].uses).toMatch(/^actions\/github-script@/)
  expect(steps[0].env.PR_REF).toBe('refs/pull/${{ github.event.number }}/merge')
  const ref = 'refs/pull/42/merge'
  const repo = { owner: 'owner', repo: 'repo' }
  const paginate = vi.fn().mockResolvedValueOnce([]).mockResolvedValue([
    { id: 1, ref }, { id: 2, ref: 'refs/heads/main' }, { id: 3, ref },
  ])
  const request = vi.fn().mockRejectedValueOnce({ status: 404 })
  const run = () => runInNewContext('(async () => {\n' + steps[0].with.script + '\n})()', {
    github: { paginate, request }, context: { repo }, process: { env: { PR_REF: ref } },
  })
  await run()
  expect(request).not.toHaveBeenCalled()
  await run()
  expect(paginate).toHaveBeenCalledWith('GET /repos/{owner}/{repo}/actions/caches', { ...repo, ref, per_page: 100 })
  expect(request.mock.calls).toEqual([1, 3].map(cache_id => [
    'DELETE /repos/{owner}/{repo}/actions/caches/{cache_id}', { ...repo, cache_id },
  ]))
  request.mockRejectedValueOnce({ status: 403 })
  await expect(run()).rejects.toEqual({ status: 403 })
})
