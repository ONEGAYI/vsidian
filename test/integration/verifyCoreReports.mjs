// integration 必需检查：只读本次运行的独立产物目录，不依赖 VS Code 或 npm 安装。
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { verifyHostShard } from './testHost.mjs'

const root = process.argv[2]
const batches = 6
const slots = 2

// 重跑失败的 job 时，其余批次仍是旧 attempt。每批独立选最新一份，
// 新报告缺项或损坏直接失败，不拼接同批不同轮的文件。
const latest = new Map()
for (const dir of readdirSync(root)) {
  const match = /^integration-core-s([1-9]\d*)-a([1-9]\d*)$/.exec(dir)
  if (!match || Number(match[1]) > batches) throw Error('非预期的集成批次：' + dir)
  const batch = Number(match[1])
  const attempt = Number(match[2])
  if (!latest.has(batch) || latest.get(batch).attempt < attempt) latest.set(batch, { dir, attempt })
}

const seen = new Map()
let expected
for (let batch = 1; batch <= batches; batch++) {
  const artifact = latest.get(batch)
  if (!artifact) throw Error('缺少批次 ' + batch)
  const read = file => readFileSync(join(root, artifact.dir, file), 'utf8')
  const { total, names } = JSON.parse(read('integration-core-plan.json'))
  if (!Array.isArray(names) || !names.length || !Number.isSafeInteger(total) || names.length > total ||
      names.some(name => typeof name !== 'string' || !name) || new Set(names).size !== names.length) {
    throw Error(artifact.dir + ' 的 core 应跑清单无效')
  }
  if (!expected) expected = { total, names }
  if (total !== expected.total || names.length !== expected.names.length ||
      names.some((name, i) => name !== expected.names[i])) throw Error(artifact.dir + ' 的 core 应跑清单不一致')

  for (let slot = 1; slot <= slots; slot++) {
    const shard = `${(batch - 1) * slots + slot}/${batches * slots}`
    const report = verifyHostShard(read(`integration-dev-s${slot}.log`), 'core', shard)
    if (report.total !== total) throw Error(`分片 ${shard} 的登记总数不一致`)
    for (const name of report.names) {
      if (seen.has(name)) throw Error(`跨片重复执行：${name}（${seen.get(name)} 与 ${shard}）`)
      seen.set(name, shard)
    }
  }
  console.log(artifact.dir + ' 两片终态已核对')
}

const core = new Set(expected.names)
const missing = expected.names.filter(name => !seen.has(name))
const extra = [...seen.keys()].filter(name => !core.has(name))
if (missing.length || extra.length) throw Error(`core 缺少：${missing.join('、')}；清单外：${extra.join('、')}`)
console.log(`core ${batches * slots} 片共 ${seen.size} 条，逐名核对通过`)
