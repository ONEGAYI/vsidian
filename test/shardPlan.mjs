// 浏览器 CLI 与真宿主共享分片编号（从 1 开始）；由调用方保留各自的默认选择语义。
export function parseShard(value, label) {
  const match = /^(\d+)\/(\d+)$/.exec(value)
  if (!match) throw new Error(`${label} 形如 k/N，收到 ${JSON.stringify(value)}`)
  const index = Number(match[1]), total = Number(match[2])
  if (!Number.isSafeInteger(total) || total < 1 || index < 1 || index > total) {
    throw new Error(`${label} 越界：${value}`)
  }
  return { index, total }
}

// 最长项先派给累计估时最低的分片。沿用登记顺序打破同权重并列，
// 没有历史样本的新项也参与分配；计划不依赖网络、当前机器或前序 job。
export function selectDurationShard(names, { defaultMs, byName }, { index, total }) {
  const bins = Array.from({ length: Math.min(total, names.length) }, () => ({ ms: 0, names: [] }))
  const ranked = names.map(name => ({ name, ms: Object.hasOwn(byName, name) ? byName[name] : defaultMs }))
    .sort((a, b) => b.ms - a.ms)
  for (const { name, ms } of ranked) {
    const lightest = bins.reduce((best, bin) => bin.ms < best.ms ? bin : best)
    lightest.names.push(name)
    lightest.ms += ms
  }
  return bins[index - 1]?.names ?? []
}
