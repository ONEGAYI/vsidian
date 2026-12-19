// 浏览器按完整套件名分组。回流依据与重新隔离条件见 docs/specs/integration-test-groups.md。
// 空名单不启动独立作业；显式请求空组仍报错，不能以零套件冒充通过。

import { selectDurationShard } from '../shardPlan.mjs'
import timings from '../ciShardTimings.json' with { type: 'json' }

export const BROWSER_SENSITIVE_SUITES = []

export const TABLE_CARET_PARTS = ['input', 'mermaid', 'selection', 'code-card']

/**
 * 解析分组环境变量：缺省（未设或空串）为 'all'；只接受 all/core/sensitive，
 * 非法值立即抛错（对齐集成侧 runTest.mjs 的 VSIDIAN_TEST_GROUP 口径）。
 */
export function parseBrowserGroupEnv(value) {
  if (value === undefined || value === '') return 'all'
  if (value === 'all' || value === 'core' || value === 'sensitive') return value
  throw new Error(`[run] VSIDIAN_TEST_BROWSER_GROUP 须为 all/core/sensitive，收到 ${JSON.stringify(value)}`)
}

/**
 * 组别过滤：`allNames` 是 run.mjs 的全量清单（用于校验名单不漂移），
 * `requested` 是 `--suite` 已选定的子集（缺省即全量），`group` 为组别。
 * 不分片时保持原定向顺序。显式分片先取同一交集，再把表格回归的独立
 * 阶段分发给 runner；不改变 tableCaret 的本地单脚本入口。
 */
export function selectBrowserSuites(allNames, requested, group, shard) {
  const missing = BROWSER_SENSITIVE_SUITES.filter((name) => !allNames.includes(name))
  if (missing.length > 0) {
    throw new Error(`[run] 敏感名单引用了未知套件: ${missing.join(',')}（名单与 run.mjs 的 names 失配，须显式维护）`)
  }
  let base
  if (group === 'sensitive') base = allNames.filter((name) => BROWSER_SENSITIVE_SUITES.includes(name))
  else if (group === 'core') base = allNames.filter((name) => !BROWSER_SENSITIVE_SUITES.includes(name))
  else base = allNames
  const selected = requested.filter((name) => base.includes(name))
  if (selected.length === 0) {
    throw new Error(`[run] 当前组 ${group} 与定向套件的交集为空（${JSON.stringify(requested)}）`)
  }
  if (!shard) return selected
  const tasks = selected.flatMap(name => name === 'tableCaret'
    ? TABLE_CARET_PARTS.map(part => `tableCaret-${part}`)
    : [name])
  return selectDurationShard(tasks, timings.browser, shard)
}
