// 官方 Agent Skills 同源生成脚本：从仓库既有单一事实源（TS 常量与样式契约清单）
// 自动投影两份只读参考产物，避免 Skill 与编辑器实现或既有文档发生手抄重复与漂移：
//
//   skills/vsidian-markdown/references/facts.generated.md
//     由 calloutSyntax.ts / codeLangs.ts / imageSize.ts / markdownDoc.ts /
//     styleContract.ts（content-limits）与 package.json 生成的枚举与边界速查表。
//   skills/vsidian-css/references/style-contract.generated.json
//     由 styleContract.ts / obsidianAlias.ts 生成的精简公开样式契约数据（剔除
//     历史已移除条目、内部测试验证定位与引入票号），供查表脚本按需检索。
//
//   node scripts/genSkills.mjs          # 生成并写盘（幂等）
//   node scripts/genSkills.mjs --check  # 不写盘：产物与磁盘不一致即退出 1
import * as esbuild from 'esbuild'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { SUPPORT_LEGEND } from './genStyleGuide.mjs'

export const GENERATED_FILES = {
  markdownFacts: 'skills/vsidian-markdown/references/facts.generated.md',
  cssContract: 'skills/vsidian-css/references/style-contract.generated.json',
}

/** 历史已解除的限制占位条目不纳入面向用户 Skill 的现行限制表 */
export function isResolvedHistoricalLimit(entry) {
  return Boolean(entry.removed) || String(entry.purpose ?? '').startsWith('历史限制（已解除）')
}

function escapeCodeCell(text) {
  return String(text ?? '')
    .replace(/\r?\n/g, ' ')
    .replace(/\|/g, '\\|')
    .replace(/`/g, "'")
    .trim()
}

function escapeProseCell(text) {
  return String(text ?? '')
    .replace(/\r?\n/g, ' ')
    .replace(/\|/g, '\\|')
    .replace(/<([a-z][a-z0-9-]*)>/gi, '`<$1>`')
    .trim()
}

function formatLimitPurpose(purpose) {
  return String(purpose ?? '').replace(/\s+/g, ' ').trim()
}

/** 生成 skills/vsidian-markdown/references/facts.generated.md */
export function buildMarkdownFactsMarkdown(sources) {
  const {
    version,
    calloutTypes,
    calloutAliasOverrides,
    calloutFallbackType,
    codeLanguages,
    plainTextLanguage,
    imageSizePercentMax,
    fmScanLimit,
    styleEntries,
  } = sources

  const calloutRows = calloutTypes.map((entry) => {
    const aliases = entry.aliases.length
      ? entry.aliases.map((a) => {
          const override = calloutAliasOverrides[a]
          return override ? `\`${a}\`（独立变量 \`${override}\`）` : `\`${a}\``
        }).join('、')
      : '—'
    return `| \`${entry.id}\` | ${aliases} | \`${entry.colorVariable}\` | \`${entry.icon}\` |`
  })

  const allLangs = [...codeLanguages, plainTextLanguage]
  const langRows = allLangs.map((entry) => {
    const aliases = entry.aliases.length ? entry.aliases.map((a) => `\`${a}\``).join('、') : '—'
    return `| \`${entry.id}\` | ${escapeProseCell(entry.displayName)} | ${aliases} |`
  })

  const activeLimits = styleEntries.filter(
    (entry) => entry.category === 'content-limits' && !isResolvedHistoricalLimit(entry),
  )
  const limitRows = activeLimits.map((entry) => {
    const views = entry.views.length ? entry.views.join(' / ') : '不支持'
    return `| \`${escapeCodeCell(entry.target)}\` | ${views} | ${escapeProseCell(formatLimitPurpose(entry.purpose))} |`
  })

  const lines = [
    '<!-- 由 scripts/genSkills.mjs 从仓库单一事实源自动生成，禁止手改；更新后运行 npm run gen:skills -->',
    '',
    '# Vsidian 语法事实速查表（自动同步）',
    '',
    `> 适配基线：**Vsidian v${version}** · 事实源：\`src/shared/calloutSyntax.ts\`、\`codeLangs.ts\`、\`imageSize.ts\`、\`markdownDoc.ts\`、\`styleContract.ts\`。`,
    '',
    '## 1. 数值与解析边界',
    '',
    '| 能力 | 现行契约边界 |',
    '| --- | --- |',
    `| 图片百分比缩放上限 | \`1%\`–\`${imageSizePercentMax}%\`（允许小数，按固有宽度等比；越界或 \`0%\` 降级为普通文本） |`,
    `| YAML Frontmatter 扫描上限 | 文档首行起最多 \`${fmScanLimit}\` 个 UTF-16 代码单元（JS 字符串长度）：闭合围栏落在窗口外时不识别为 Frontmatter，两视图按普通 Markdown 处理 |`,
    `| YAML Frontmatter 属性卡降级 | 闭合围栏在扫描窗口内且已识别为 Frontmatter，但含嵌套对象、多行标量、零缩进序列或非法 YAML 时降级为高亮 YAML 源码（不丢内容） |`,
    `| 未知 Callout 类型回落 | 视觉回落 \`${calloutFallbackType}\` 外观，同时保留原小写 \`data-callout\` 供自定义 CSS 命中 |`,
    '',
    `## 2. 内置 Callout 类型与别名（${calloutTypes.length} 类）`,
    '',
    '| 规范类型 | 别名 | 默认色变量 | 默认图标 |',
    '| --- | --- | --- | --- |',
    ...calloutRows,
    '',
    `## 3. 内置代码块语法高亮语言（${allLangs.length} 种）`,
    '',
    '普通围栏按首词匹配，不区分大小写；未知语言按纯文本显示并保留原标签。超过 4096 行的代码块自动回退纯文本。',
    '',
    '组合 Diff 围栏例外：`diff&cpp` 与 `cpp & diff` 等价，忽略 `&` 两侧空白，支持下表的高亮语言及别名。增删行保留语言高亮，只加红绿底色；未知语言回退到普通 `diff`。详见[差异行示例](blocks-and-html.md#6-用-diff-围栏展示代码改动)。',
    '',
    '| 规范标识 | 显示名 | 别名 |',
    '| --- | --- | --- |',
    ...langRows,
    '',
    `## 4. 当前不支持项与跨视图已知边界（${activeLimits.length} 项）`,
    '',
    '下表直接投影自 `src/shared/styleContract.ts` 的 `content-limits` 登记项；若某项在后续版本实现并解除限制，本表会随 `npm run gen:skills` 自动更新。',
    '',
    '| 语法 / 机制 | 涉及视图 | 现行边界 |',
    '| --- | --- | --- |',
    ...limitRows,
    '',
  ]
  return `${lines.join('\n')}`
}

/** 生成 skills/vsidian-css/references/style-contract.generated.json */
export function buildCssSkillContractJson(sources) {
  const { version, styleEntries, styleCategories, variableAliases } = sources
  const activeEntries = styleEntries
    .filter((entry) => !isResolvedHistoricalLimit(entry))
    .map((entry) => {
      const compact = {
        id: entry.id,
        domain: entry.domain,
        category: entry.category,
        kind: entry.kind,
        target: entry.target,
        views: entry.views,
        purpose: entry.purpose,
        obsidian: entry.obsidian,
      }
      if (entry.states) compact.states = entry.states
      if (entry.dom) compact.dom = entry.dom
      if (entry.example) compact.example = entry.example
      if (entry.aliasTargets?.length) compact.aliasTargets = entry.aliasTargets
      if (entry.deprecated) compact.deprecated = entry.deprecated
      return compact
    })

  const counts = new Map()
  for (const entry of activeEntries) {
    counts.set(entry.category, (counts.get(entry.category) ?? 0) + 1)
  }

  const categories = [...styleCategories]
    .sort((a, b) => (a.domain === b.domain
      ? a.order - b.order
      : (a.domain === 'content' ? -1 : 1) - (b.domain === 'content' ? -1 : 1)))
    .map((c) => ({
      id: c.id,
      domain: c.domain,
      title: c.title,
      count: counts.get(c.id) ?? 0,
    }))
    .filter((c) => c.count > 0)

  const doc = {
    meta: {
      schemaVersion: 1,
      vsidianVersion: version,
      generatedBy: 'scripts/genSkills.mjs',
      sourceOfTruth: 'src/shared/styleContract.ts',
      entryCount: activeEntries.length,
    },
    supportLegend: SUPPORT_LEGEND,
    categories,
    variableAliases,
    entries: activeEntries,
  }
  return `${JSON.stringify(doc)}\n`
}

/** 编译并加载全部 TS 事实源模块（esbuild 内存打包 + data URL import，同 genStyleGuide.mjs 模式） */
export async function loadSkillSources(root) {
  const result = await esbuild.build({
    stdin: {
      contents: [
        'export { CALLOUT_TYPES, CALLOUT_ALIAS_VARIABLE_OVERRIDES, CALLOUT_FALLBACK_TYPE } from "./src/shared/calloutSyntax.ts"',
        'export { CODE_LANGUAGES, PLAIN_TEXT_LANGUAGE } from "./src/shared/codeLangs.ts"',
        'export { IMAGE_SIZE_PERCENT_MAX } from "./src/shared/imageSize.ts"',
        'export { FM_SCAN_LIMIT } from "./src/shared/markdownDoc.ts"',
        'export { STYLE_CONTRACT_ENTRIES, STYLE_CONTRACT_CATEGORIES } from "./src/shared/styleContract.ts"',
        'export { OBSIDIAN_VARIABLE_ALIASES } from "./src/shared/obsidianAlias.ts"',
      ].join('\n'),
      resolveDir: root,
      sourcefile: 'skillSources.ts',
      loader: 'ts',
    },
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node18',
    write: false,
    logLevel: 'silent',
  })
  const code = result.outputFiles[0].text
  const mod = await import(`data:text/javascript;base64,${Buffer.from(code, 'utf8').toString('base64')}`)
  const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'))
  return {
    version: pkg.version,
    calloutTypes: mod.CALLOUT_TYPES,
    calloutAliasOverrides: mod.CALLOUT_ALIAS_VARIABLE_OVERRIDES,
    calloutFallbackType: mod.CALLOUT_FALLBACK_TYPE,
    codeLanguages: mod.CODE_LANGUAGES,
    plainTextLanguage: mod.PLAIN_TEXT_LANGUAGE,
    imageSizePercentMax: mod.IMAGE_SIZE_PERCENT_MAX,
    fmScanLimit: mod.FM_SCAN_LIMIT,
    styleEntries: mod.STYLE_CONTRACT_ENTRIES,
    styleCategories: mod.STYLE_CONTRACT_CATEGORIES,
    variableAliases: mod.OBSIDIAN_VARIABLE_ALIASES,
  }
}

async function main() {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
  const check = process.argv.includes('--check')
  const sources = await loadSkillSources(root)

  const outputs = [
    [GENERATED_FILES.markdownFacts, buildMarkdownFactsMarkdown(sources)],
    [GENERATED_FILES.cssContract, buildCssSkillContractJson(sources)],
  ]

  const changed = []
  for (const [name, content] of outputs) {
    let current = null
    try {
      current = readFileSync(path.join(root, name), 'utf8').replace(/\r\n/g, '\n')
    } catch {
      current = null
    }
    if (current !== content) changed.push(name)
  }

  if (check) {
    if (changed.length) {
      console.error(`官方 Skill 生成产物与事实源不一致：${changed.join('、')}（请运行 npm run gen:skills 并提交更新）`)
      process.exitCode = 1
      return
    }
    console.log(`官方 Skill 生成产物与事实源一致（v${sources.version}）`)
    return
  }

  for (const [name, content] of outputs) {
    if (!changed.includes(name)) {
      console.log(`产物无变化，跳过写盘 ${name}`)
      continue
    }
    const target = path.join(root, name)
    mkdirSync(path.dirname(target), { recursive: true })
    writeFileSync(target, content, 'utf8')
    console.log(`已生成 ${name}`)
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main()
}
