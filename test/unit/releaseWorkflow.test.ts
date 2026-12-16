// Release 工作流 marketplace gate 契约测试（#615）：钉住
// .github/workflows/release.yml 中 marketplace job 的 if 条件三处回归
// 锚点，均对应主仓 git 历史实证过的踩坑先例：
// - gate 在场（ccf285b0 重写 if 支持 dispatch 补跑时 `vars.MARKETPLACE_PUBLISH`
//   == 'true'` 丢失，推 tag 绕过双开关直发市场——本票修复的缺陷）；
// - 表达式以 ${{ }} 整体包裹（2f972f7f：裸 ! 开头被 YAML 解释为标签锚点，
//   工作流解析失败）；
// - !cancelled() 豁免位于 gate 之前（86535e71：gate 放在前面会被 job 级
//   if 隐式 success() && 前缀在 dispatch 场景判 false，补跑入口失效）。
// 发布开关的事实源：release 技能「CI 自动发布」节与本 yml 头注释——
// 未开启 MARKETPLACE_PUBLISH variable 时，推 tag 只产出
// GitHub Release。文本断言模式对齐 chromeContract.test.ts（无 YAML 解析
// 依赖）；断言粒度对齐 easy-typing 的 release-workflow.test.ts，只钉 gate
// 相关锚点，不钉场景区分等其他细节。
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const workflowPath = path.resolve(process.cwd(), '.github/workflows/release.yml')
const workflowText = existsSync(workflowPath)
  ? readFileSync(workflowPath, 'utf8').replace(/\r\n/g, '\n')
  : ''

/** marketplace job 的 job 级 if 条件值（release job 也有 if，不能全文取第一个） */
function marketplaceIfValue(): string {
  const jobHeader = workflowText.match(/^ {2}marketplace:\s*$/m)
  expect(jobHeader, '未找到 marketplace job').not.toBeNull()
  const tail = workflowText.slice(jobHeader!.index! + jobHeader![0].length)
  const ifLine = tail.match(/^\s*if:\s*(.+)$/m)
  expect(ifLine, 'marketplace job 缺少 job 级 if 条件').not.toBeNull()
  return ifLine![1]!.trim()
}

describe('Release 工作流 marketplace gate 契约（#615）', () => {
  it('gate 在场：if 条件含 MARKETPLACE_PUBLISH 双开关', () => {
    const ifValue = marketplaceIfValue()
    expect(
      ifValue,
      'marketplace 的 if 缺少 vars.MARKETPLACE_PUBLISH gate——发布开关语义丢失，'
        + '已配 Trusted Publishing 未设 variable 时推 tag 会直发 Marketplace',
    ).toContain("vars.MARKETPLACE_PUBLISH == 'true'")
  })

  it('if 表达式以 ${{ }} 整体包裹（裸 ! 被 YAML 解释为标签锚点）', () => {
    const ifValue = marketplaceIfValue()
    expect(ifValue.startsWith('${{'), 'if 值应以 ${{ 开头').toBe(true)
    expect(ifValue.endsWith('}}'), 'if 值应以 }} 结尾').toBe(true)
  })

  it('!cancelled() 豁免位于 gate 之前（隐式 success() 前缀会否决 dispatch 补跑）', () => {
    const ifValue = marketplaceIfValue()
    const exempt = ifValue.indexOf('!cancelled()')
    const gate = ifValue.indexOf('vars.MARKETPLACE_PUBLISH')
    expect(exempt, 'if 条件缺少 !cancelled() 豁免').toBeGreaterThanOrEqual(0)
    expect(gate, 'if 条件缺少 MARKETPLACE_PUBLISH gate').toBeGreaterThanOrEqual(0)
    expect(gate, 'gate 须位于 !cancelled() 之后').toBeGreaterThan(exempt)
  })
})

describe('Release 工作流 Trusted Publishing 契约', () => {
  it('标签发布与本地预检进入同一脚本，失败也归档报告；补发不重新评估', () => {
    const [releaseJob, marketplaceJob] = workflowText.split(/^  marketplace:\s*$/m)
    const { scripts } = JSON.parse(readFileSync(path.resolve('package.json'), 'utf8'))
    expect(scripts['release:check']).toMatch(/node scripts\/release\.mjs$/)
    expect(scripts.release).toBe('node scripts/release.mjs --upload')
    expect(releaseJob).toContain("if: github.event_name == 'push'")
    const afterRelease = releaseJob.split('run: npm run release\n')[1]
    expect(afterRelease).toMatch(/always\(\)[\s\S]+actions\/upload-artifact@[\s\S]+out\/test\/addon-api-lifecycle-report\.json/)
    expect(marketplaceJob).not.toMatch(/npm run release|check:addonlifecycle|scripts\/release\.mjs/)
  })

  it('只在 Marketplace job 申请 OIDC，并沿用 Release 资产', () => {
    const [releaseJob, marketplaceJob] = workflowText.split(/^  marketplace:\s*$/m)
    expect(releaseJob).not.toContain('id-token: write')
    expect(marketplaceJob).toContain('environment: marketplace')
    expect(marketplaceJob).toContain('id-token: write')
    expect(marketplaceJob).toContain('gh release download')
    expect(marketplaceJob).toContain('@vscode/vsce@4.1.1 publish --oidc')
    expect(marketplaceJob).toContain('--packagePath ./*.vsix')
    expect(marketplaceJob).not.toContain('secrets.VSCE_PAT')
    expect(marketplaceIfValue()).toContain("(github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/main')")
  })

  it('标签和本地先检查样式；API 链只能在统一发布预检内执行，不能提前失败而没有报告', () => {
    const [releaseJob] = workflowText.split(/^  marketplace:\s*$/m)
    const [before, after] = releaseJob.split('run: npm run release\n')
    const { scripts } = JSON.parse(readFileSync(path.resolve('package.json'), 'utf8'))
    const [local] = scripts['release:check'].split('node scripts/release.mjs')
    for (const preflight of [before, local]) {
      expect(preflight).toContain('npm run check:stylecontract:baseline')
      expect(preflight).toMatch(/npm run check:stylecontract(?:\s|$)/)
      expect(preflight).not.toMatch(/npm run check:addon(?:api|compat|lifecycle)/)
    }
    expect(after).toContain('addon-api-compat-report-release')
    for (const name of ['compat', 'lifecycle']) {
      const step = after.split('      - name: ').find(block => block.includes(`out/test/addon-api-${name}-report.json`))
      expect(step).toContain('always()')
      expect(step).toContain('actions/upload-artifact@')
    }
  })
})
