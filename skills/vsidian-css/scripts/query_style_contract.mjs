#!/usr/bin/env node
// Vsidian 公开样式契约离线查表工具（零第三方依赖，Node 18+）。
// 默认读取同技能包内由 scripts/genSkills.mjs 投影的 style-contract.generated.json，
// 也可通过 --file <路径> 指定用户从 Vsidian 设置页导出的 style-reference.json。
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const DEFAULT_CONTRACT_PATH = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'references',
  'style-contract.generated.json',
)

export function loadContractData(filePath = DEFAULT_CONTRACT_PATH) {
  const raw = readFileSync(filePath, 'utf8')
  const doc = JSON.parse(raw)
  if (!doc || !Array.isArray(doc.entries) || !Array.isArray(doc.categories)) {
    throw new Error(`样式契约 JSON 结构无效：${filePath}`)
  }
  return {
    meta: doc.meta ?? {},
    supportLegend: Array.isArray(doc.supportLegend) ? doc.supportLegend : [],
    categories: doc.categories,
    variableAliases: Array.isArray(doc.variableAliases) ? doc.variableAliases : [],
    entries: doc.entries,
  }
}

function toHaystack(entry) {
  return [
    entry.id,
    entry.domain,
    entry.category,
    entry.kind,
    entry.target,
    entry.purpose,
    entry.dom ?? '',
    entry.states ?? '',
    entry.obsidian?.counterpart ?? '',
    entry.obsidian?.support ?? '',
    ...(entry.aliasTargets ?? []),
  ].join('\n').toLowerCase()
}

export function searchEntries(data, query) {
  const tokens = String(query ?? '').trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (!tokens.length) return { entries: [], variableAliases: [] }
  const entries = data.entries.filter((entry) => {
    const hay = toHaystack(entry)
    return tokens.every((tok) => hay.includes(tok))
  })
  const variableAliases = data.variableAliases.filter((item) => {
    const hay = `${item.obsidian} ${item.vsidian} ${item.fallback ?? ''}`.toLowerCase()
    return tokens.every((tok) => hay.includes(tok))
  })
  return { entries, variableAliases }
}

export function lookupObsidian(data, needle) {
  const q = String(needle ?? '').trim().toLowerCase()
  if (!q) return { entries: [], variableAliases: [] }
  const variableAliases = data.variableAliases.filter((item) =>
    item.obsidian.toLowerCase().includes(q) || item.vsidian.toLowerCase().includes(q),
  )
  const entries = data.entries.filter((entry) => {
    const counterpart = String(entry.obsidian?.counterpart ?? '').toLowerCase()
    const aliases = (entry.aliasTargets ?? []).map((a) => a.toLowerCase())
    return counterpart.includes(q) || aliases.some((a) => a.includes(q)) || entry.target.toLowerCase().includes(q)
  })
  return { entries, variableAliases }
}

export function getEntriesById(data, ids) {
  const wanted = new Set(ids.map((s) => s.trim()).filter(Boolean))
  return data.entries.filter((entry) => wanted.has(entry.id))
}

function formatSummaryLine(entry) {
  const views = entry.views?.length ? entry.views.join('/') : 'none'
  const support = entry.obsidian?.support ?? 'none'
  const dep = entry.deprecated ? ' [已弃用]' : ''
  const obs = entry.obsidian?.counterpart ? ` | Obsidian: ${entry.obsidian.counterpart}` : ''
  return `- [${entry.id}] \`${entry.target}\` (${views}, ${support}${dep})${obs}`
}

function formatDetail(entry) {
  const lines = [
    `### ${entry.id}`,
    `- 目标: \`${entry.target}\``,
    `- 域/类目/类型: ${entry.domain} / ${entry.category} / ${entry.kind}`,
    `- 适用视图: ${entry.views?.length ? entry.views.join(', ') : '无（不适用或限制项）'}`,
    `- 兼容等级: ${entry.obsidian?.support ?? 'none'}（Obsidian 对应: ${entry.obsidian?.counterpart ?? '无'}）`,
  ]
  if (entry.aliasTargets?.length) lines.push(`- 别名桥承接: ${entry.aliasTargets.map((a) => `\`${a}\``).join(', ')}`)
  if (entry.deprecated) lines.push(`- 弃用说明: ${entry.deprecated}`)
  lines.push(`- 用途: ${entry.purpose}`)
  if (entry.states) lines.push(`- 状态: ${entry.states}`)
  if (entry.dom) lines.push(`- DOM 关系: ${entry.dom}`)
  if (entry.example) {
    lines.push('- 示例:')
    lines.push('```css')
    lines.push(entry.example)
    lines.push('```')
  }
  return lines.join('\n')
}

function printUsage() {
  console.log([
    '用法: node query_style_contract.mjs [选项]',
    '',
    '选项:',
    '  --categories            列出所有契约类目与条目数',
    '  --category <id>         列出指定类目下的全部条目摘要',
    '  --search <关键词>       按空格分词 AND 检索选择器、变量、用途与 DOM 关系',
    '  --obsidian <名称>       按 Obsidian 原名选择器或 CSS 变量反查兼容方案',
    '  --id <id1,id2>          查看指定条目完整定义（含 DOM 关系与示例 CSS）',
    '  --vars                  列出全部 Obsidian → Vsidian CSS 变量别名桥',
    '  --limits                列出全部已知限制与不支持项',
    '  --file <json路径>       改用用户导出的 style-reference.json 覆盖内置契约',
    '  --json                  以 JSON 格式输出匹配结果',
    '  --help                  显示本帮助',
  ].join('\n'))
}

function parseArgs(argv) {
  const opts = {
    file: DEFAULT_CONTRACT_PATH,
    json: false,
    categories: false,
    vars: false,
    limits: false,
    help: false,
    category: null,
    search: null,
    obsidian: null,
    ids: null,
  }
  const positional = []
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--help' || arg === '-h') opts.help = true
    else if (arg === '--json') opts.json = true
    else if (arg === '--categories' || arg === '-c') opts.categories = true
    else if (arg === '--vars') opts.vars = true
    else if (arg === '--limits') opts.limits = true
    else if (arg === '--file' && argv[i + 1]) opts.file = path.resolve(argv[++i])
    else if (arg === '--category' && argv[i + 1]) opts.category = argv[++i]
    else if ((arg === '--search' || arg === '-q') && argv[i + 1]) opts.search = argv[++i]
    else if (arg === '--obsidian' && argv[i + 1]) opts.obsidian = argv[++i]
    else if (arg === '--id' && argv[i + 1]) opts.ids = argv[++i].split(',')
    else positional.push(arg)
  }
  if (!opts.search && positional.length) opts.search = positional.join(' ')
  return opts
}

function main() {
  const opts = parseArgs(process.argv.slice(2))
  if (opts.help || (!opts.categories && !opts.category && !opts.search && !opts.obsidian && !opts.ids && !opts.vars && !opts.limits)) {
    printUsage()
    return
  }
  const data = loadContractData(opts.file)

  if (opts.categories) {
    if (opts.json) return console.log(JSON.stringify({ meta: data.meta, categories: data.categories }, null, 2))
    console.log(`Vsidian 样式契约 v${data.meta.vsidianVersion ?? 'unknown'}（共 ${data.entries.length} 条）`)
    for (const c of data.categories) {
      console.log(`- ${c.domain}/${c.id}: ${c.title} (${c.count})`)
    }
    return
  }

  if (opts.vars) {
    if (opts.json) return console.log(JSON.stringify(data.variableAliases, null, 2))
    for (const v of data.variableAliases) {
      console.log(`- ${v.obsidian} -> ${v.vsidian} (fallback: ${v.fallback ?? '—'})`)
    }
    return
  }

  if (opts.limits) {
    const entries = data.entries.filter((e) => e.kind === 'limitation' || e.category === 'content-limits')
    if (opts.json) return console.log(JSON.stringify(entries, null, 2))
    for (const e of entries) console.log(formatDetail(e) + '\n')
    return
  }

  if (opts.category) {
    const entries = data.entries.filter((e) => e.category === opts.category)
    if (opts.json) return console.log(JSON.stringify(entries, null, 2))
    if (!entries.length) {
      console.error(`未找到类目：${opts.category}`)
      process.exitCode = 1
      return
    }
    for (const e of entries) console.log(formatSummaryLine(e))
    return
  }

  if (opts.ids) {
    const entries = getEntriesById(data, opts.ids)
    if (opts.json) return console.log(JSON.stringify(entries, null, 2))
    if (!entries.length) {
      console.error(`未找到条目：${opts.ids.join(', ')}`)
      process.exitCode = 1
      return
    }
    for (const e of entries) console.log(formatDetail(e) + '\n')
    return
  }

  if (opts.obsidian) {
    const res = lookupObsidian(data, opts.obsidian)
    if (opts.json) return console.log(JSON.stringify(res, null, 2))
    if (!res.variableAliases.length && !res.entries.length) {
      console.log(`未命中与 "${opts.obsidian}" 相关的 Obsidian 对应项。`)
      return
    }
    if (res.variableAliases.length) {
      console.log('## 变量别名桥')
      for (const v of res.variableAliases) {
        console.log(`- ${v.obsidian} -> ${v.vsidian} (fallback: ${v.fallback ?? '—'})`)
      }
      console.log('')
    }
    if (res.entries.length) {
      console.log(`## 匹配条目（${res.entries.length}）`)
      for (const e of res.entries) console.log(formatSummaryLine(e))
    }
    return
  }

  if (opts.search) {
    const res = searchEntries(data, opts.search)
    if (opts.json) return console.log(JSON.stringify(res, null, 2))
    if (!res.variableAliases.length && !res.entries.length) {
      console.log(`未命中与 "${opts.search}" 相关的样式契约条目。`)
      return
    }
    if (res.variableAliases.length) {
      console.log('## 变量别名桥')
      for (const v of res.variableAliases) {
        console.log(`- ${v.obsidian} -> ${v.vsidian} (fallback: ${v.fallback ?? '—'})`)
      }
      console.log('')
    }
    if (res.entries.length) {
      console.log(`## 匹配条目（${res.entries.length}，用 --id <id> 查看完整 DOM 关系与示例）`)
      for (const e of res.entries) console.log(formatSummaryLine(e))
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main()
}
