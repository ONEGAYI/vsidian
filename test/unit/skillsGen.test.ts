// 官方 Agent Skills 生成一致性、查表工具与提示词同源契约测试：
// 1. node scripts/genSkills.mjs --check 必须通过（任何代码事实源变更未重跑即红灯）；
// 2. skills/vsidian-css/scripts/query_style_contract.mjs 的查询与 --file 覆盖可用；
// 3. 两个 SKILL.md 具备标准 frontmatter 与稀疏拉取自更新指引；
// 4. README.md / README.en.md 中的安装提示词与设置页字典词条逐字一致（零漂移）。
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
// @ts-expect-error ESM 工具脚本无独立声明文件
import { buildCssSkillContractJson, buildMarkdownFactsMarkdown, GENERATED_FILES } from '../../scripts/genSkills.mjs'
// @ts-expect-error ESM 工具脚本无独立声明文件
import { getEntriesById, loadContractData, lookupObsidian, searchEntries } from '../../skills/vsidian-css/scripts/query_style_contract.mjs'
import { en } from '../../src/shared/locales/en'
import { zhCn } from '../../src/shared/locales/zh-cn'

const root = path.resolve(process.cwd())
const queryCli = path.join(root, 'skills/vsidian-css/scripts/query_style_contract.mjs')

function runNode(scriptPath: string, args: string[]): { code: number; stdout: string; stderr: string } {
  try {
    const stdout = execFileSync('node', [scriptPath, ...args], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    return { code: 0, stdout, stderr: '' }
  } catch (error) {
    const err = error as { status?: number; stdout?: string; stderr?: string }
    return {
      code: err.status ?? 1,
      stdout: String(err.stdout ?? ''),
      stderr: String(err.stderr ?? ''),
    }
  }
}

describe('官方 Agent Skills 生成一致性（--check）', () => {
  it('磁盘产物与代码事实源再生成结果完全一致', () => {
    const res = runNode(path.join(root, 'scripts/genSkills.mjs'), ['--check'])
    expect(res.code, `genSkills --check 失败: ${res.stderr || res.stdout}`).toBe(0)
  })

  it('生成器纯函数剔除已解除历史限制与测试验证字段，产出自描述紧凑 JSON', () => {
    const sample = {
      version: '1.23.0',
      calloutTypes: [{ id: 'tip', aliases: ['important'], colorVariable: '--callout-tip', icon: 'lucide-flame' }],
      calloutAliasOverrides: { important: '--callout-important' },
      calloutFallbackType: 'note',
      codeLanguages: [{ id: 'spice', displayName: 'SPICE', aliases: ['sp'] }],
      plainTextLanguage: { id: 'text', displayName: 'Plain text', aliases: ['txt'] },
      imageSizePercentMax: 1000,
      fmScanLimit: 8192,
      styleCategories: [
        { id: 'heading', domain: 'content', title: '标题', order: 1 },
        { id: 'content-limits', domain: 'content', title: '限制', order: 2 },
      ],
      variableAliases: [{ obsidian: '--h1-color', vsidian: '--vsidian-heading-color-1', fallback: 'inherit' }],
      styleEntries: [
        {
          id: 'h1', domain: 'content', category: 'heading', kind: 'selector', target: '.vsidian-h1',
          views: ['live'], purpose: '一级标题', obsidian: { counterpart: '.cm-header-1', support: 'direct' },
          verification: ['内部单测'], introduced: '#1',
        },
        {
          id: 'removed-old', domain: 'content', category: 'heading', kind: 'variable', target: '--old',
          views: [], purpose: '已移除', obsidian: { counterpart: '无', support: 'none' },
          removed: 'v0.2.0',
        },
        {
          id: 'limit-old', domain: 'content', category: 'content-limits', kind: 'limitation', target: '.old',
          views: ['live'], purpose: '历史限制（已解除）：已支持。', obsidian: { counterpart: '.old', support: 'direct' },
        },
        {
          id: 'limit-doc-style', domain: 'content', category: 'content-limits', kind: 'limitation', target: '文档内 <style>',
          views: ['live', 'reading'], purpose: '文档内 <style> 自动隔离。', obsidian: { counterpart: '全局', support: 'none' },
        },
      ],
    }

    const md = buildMarkdownFactsMarkdown(sample)
    expect(md).toContain('Vsidian v1.23.0')
    expect(md).toContain('`important`（独立变量 `--callout-important`）')
    expect(md).toContain('`spice`')
    expect(md).toContain('`1%`–`1000%`')
    expect(md).toContain('`8192` 个 UTF-16 代码单元')
    expect(md).toContain('不识别为 Frontmatter，两视图按普通 Markdown 处理')
    expect(md).toContain('降级为高亮 YAML 源码')
    expect(md).toContain('文档内 `<style>` 自动隔离')
    expect(md).not.toContain('历史限制（已解除）')

    const jsonText = buildCssSkillContractJson(sample)
    expect(jsonText.endsWith('\n')).toBe(true)
    expect(jsonText.slice(0, -1).includes('\n')).toBe(false)
    const doc = JSON.parse(jsonText)
    expect(doc.meta.entryCount).toBe(2)
    expect(doc.entries.map((e: { id: string }) => e.id)).toEqual(['h1', 'limit-doc-style'])
    expect(doc.entries[0].verification).toBeUndefined()
    expect(doc.entries[0].introduced).toBeUndefined()
  })

  it('磁盘精简契约 JSON 体积明显小于全量 style-reference.json 且条目完整可用', () => {
    const fullRaw = readFileSync(path.join(root, 'media/style-reference/style-reference.json'), 'utf8')
    const slimRaw = readFileSync(path.join(root, GENERATED_FILES.cssContract), 'utf8')
    expect(slimRaw.length).toBeLessThan(fullRaw.length)
    const data = loadContractData(path.join(root, GENERATED_FILES.cssContract))
    expect(data.entries.length).toBeGreaterThanOrEqual(200)
    expect(data.variableAliases.length).toBeGreaterThan(0)
  })
})

describe('vsidian-css 离线查表工具（query_style_contract.mjs）', () => {
  it('纯函数与 CLI 均支持按类目、关键词、Obsidian 原名、ID、限制项查询及外部 --file 覆盖', () => {
    const data = loadContractData()
    expect(searchEntries(data, 'callout').entries.length).toBeGreaterThan(0)
    expect(lookupObsidian(data, '--h1-color').variableAliases.length).toBeGreaterThan(0)
    expect(getEntriesById(data, ['limit-hashtag'])).toHaveLength(1)

    const cats = runNode(queryCli, ['--categories'])
    expect(cats.code).toBe(0)
    expect(cats.stdout).toContain('content/content-limits')

    const obs = runNode(queryCli, ['--obsidian', '--h1-color'])
    expect(obs.code).toBe(0)
    expect(obs.stdout).toContain('--vsidian-heading-color-1')

    const byId = runNode(queryCli, ['--id', 'limit-hashtag'])
    expect(byId.code).toBe(0)
    expect(byId.stdout).toContain('### limit-hashtag')

    const limits = runNode(queryCli, ['--limits'])
    expect(limits.code).toBe(0)
    expect(limits.stdout).toContain('limit-hashtag')

    // --file 覆盖：模拟用户从设置页导出的自定义 style-reference.json
    const dir = mkdtempSync(path.join(tmpdir(), 'vsidian-skill-query-'))
    try {
      const customPath = path.join(dir, 'custom.json')
      writeFileSync(customPath, JSON.stringify({
        meta: { vsidianVersion: '9.9.9' },
        categories: [{ id: 'demo', domain: 'content', title: '样例', count: 1 }],
        variableAliases: [],
        entries: [{
          id: 'custom-entry', domain: 'content', category: 'demo', kind: 'selector',
          target: '.vsidian-custom', views: ['live'], purpose: '自定义测试条目',
          obsidian: { counterpart: '.cm-custom', support: 'direct' },
        }],
      }), 'utf8')
      const customRes = runNode(queryCli, ['--file', customPath, '--id', 'custom-entry'])
      expect(customRes.code).toBe(0)
      expect(customRes.stdout).toContain('.vsidian-custom')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('官方技能结构、自更新协议与 README 提示词同源性', () => {
  it('两个 SKILL.md 均含规范 frontmatter 与稀疏拉取自更新段落', () => {
    for (const name of ['vsidian-markdown', 'vsidian-css']) {
      const content = readFileSync(path.join(root, 'skills', name, 'SKILL.md'), 'utf8')
      expect(content).toMatch(new RegExp(`^---\\r?\\nname: ${name}\\r?\\ndescription: .+`, 'm'))
      expect(content).toContain('https://github.com/ONEGAYI/vsidian.git')
      expect(content).toContain(`sparse-checkout set skills/${name}`)
    }
  })

  it('README.md 与 README.en.md 的 Agent 安装提示词与设置页字典逐字一致（零漂移）', () => {
    const readmeZh = readFileSync(path.join(root, 'README.md'), 'utf8').replace(/\r\n/g, '\n')
    const readmeEn = readFileSync(path.join(root, 'README.en.md'), 'utf8').replace(/\r\n/g, '\n')
    expect(readmeZh).toContain(zhCn['about.agentSkillPrompt'])
    expect(readmeEn).toContain(en['about.agentSkillPrompt'])
  })
})
