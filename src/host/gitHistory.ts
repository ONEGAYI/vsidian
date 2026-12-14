import { execFile } from 'node:child_process'
import { join } from 'node:path'
import { t } from '../shared/i18n'
import type { CommitDetails, CommitPreview, GraphCommit, HistoryFile } from '../shared/sourceControl'
import { extractCommitReferenceDefinitions } from './commitReferenceDefinitions'

export { extractCommitReferenceDefinitions }

// 内置 API v1 在 1.82.3 没有 refNames/skip。仅用内置扩展选定的 Git 做有界只读查询。
// 只接受宿主解析好的对象 ID，分支名、文件名和消息均不拼入命令行。
export interface HistorySource {
  cwd: string
  binary: string
  head: string
  upstream?: string
  filter?: string
  signal: AbortSignal
}
function objectId(hash: string) {
  if (!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/i.test(hash)) throw new Error('Invalid Git object ID')
  return hash
}
function run(source: Pick<HistorySource, 'cwd' | 'binary' | 'signal'>, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(source.binary, args, {
      cwd: source.cwd, signal: source.signal, timeout: 10000, maxBuffer: 8 * 1024 * 1024,
      windowsHide: true, encoding: 'utf8', env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_OPTIONAL_LOCKS: '0' },
    }, (err, output, stderr) => err ? reject(new Error(stderr.trim() || err.message)) : resolve(output))
  })
}
export interface Cursor { skip: number; frontier: Map<string, number> }

/** 旧宿主会丢弃暂存的 T；只取这类路径，不重复遍历工作树或读取文件正文。 */
export async function readStagedTypeChanges(binary: string, cwd: string, signal: AbortSignal) {
  const raw = await run({ binary, cwd, signal },
    ['diff', '--cached', '--name-only', '--diff-filter=T', '--no-renames', '--no-ext-diff', '-z', '--'])
  return raw.split('\0').filter(Boolean).map(path => join(cwd, path))
}

/** 批量核对索引只取 Git 原有的模式和对象号，避免对每个暂存文件分别启动多次 Git。 */
export async function readIndexVersions(binary: string, cwd: string) {
  const raw = await run({ binary, cwd, signal: new AbortController().signal },
    ['diff', '--cached', '--raw', '--no-renames', '--no-abbrev', '--no-ext-diff', '-z', '--'])
  const fields = raw.split('\0')
  const versions = new Map<string, string>()
  for (let i = 0; i < fields.length - 1; i += 2) {
    const meta = /^:\d{6} (\d{6}) [a-f0-9]+ ([a-f0-9]+) ([ADMT])$/.exec(fields[i])
    if (!meta || !fields[i + 1]) throw new Error(t('scm.incomplete'))
    versions.set(join(cwd, fields[i + 1]), meta[3] === 'D' ? 'deleted' : meta[1] + ':' + objectId(meta[2]))
  }
  return versions
}

/** %s 没有正文中的引用定义。只对疑似引用式链接的摘要按页补查一次，不把整篇消息留在图表快照。 */
async function readSummaryReferences(source: HistorySource, commits: GraphCommit[]) {
  const candidates = new Map<string, GraphCommit>()
  for (const commit of commits) {
    if (commit.summary.includes('[') && /\](?!\()/.test(commit.summary)) candidates.set(commit.hash, commit)
  }
  if (!candidates.size) return
  const fields = (await run(source, ['show', '-s', '--no-show-signature', '--no-color', '-z',
    '--format=%H%x00%B', ...candidates.keys(), '--'])).split('\0')
  for (let i = 0; i + 1 < fields.length; i += 2) {
    const commit = candidates.get(fields[i])
    const message = fields[i + 1]
    if (!commit || !message.includes(']:')) continue
    // 必须保留引用块和列表等上下文，才能让多行定义和重名优先级与详情一致。
    const refs = extractCommitReferenceDefinitions(message)
    if (refs) commit.referenceDefinitions = refs
  }
}

/** 两个起点分别标 1、2，拓扑序中子节点先到，父节点同时收到两侧即共同历史。 */
export async function readCommits(source: HistorySource, size: number, cursor?: Cursor) {
  const { head, upstream, filter } = source
  const tips = filter ? [filter] : upstream && upstream !== head ? [head, upstream] : [head]
  const skip = cursor?.skip ?? 0
  const frontier = new Map(cursor?.frontier ?? tips.map((tip,i) => [tip, i + 1] as const))
  const raw = await run(source, ['log', '--topo-order', '--no-color', '--no-show-signature', '-z',
    '--format=%H%x00%P%x00%s', '--max-count=' + (size + 1), '--skip=' + skip, ...tips.map(objectId), '--'])
  const tokens = raw.split('\0')
  const commits: GraphCommit[] = []
  for (let i = 0; i + 2 < tokens.length && commits.length < size; i += 3) {
    const hash = objectId(tokens[i])
    const parents = tokens[i+1].split(' ').filter(Boolean).map(objectId)
    const side = frontier.get(hash) ?? 0
    frontier.delete(hash)
    for (const parent of parents) frontier.set(parent, side | (frontier.get(parent) ?? 0))
    commits.push({ hash, parents, summary: tokens[i+2], refs: [], current: hash === head,
      direction: tips.length < 2 ? undefined : side === 1 ? 'out' : side === 2 ? 'in' : undefined })
  }
  try {
    await readSummaryReferences(source, commits)
  } catch (error) {
    if (source.signal.aborted) throw error
    // 超长正文等原因导致补查失败时，保留已经读到的提交与分页，摘要显示引用原文。
    console.warn('[vsidian] Git summary reference lookup failed', error)
  }
  // 用已有的第 size + 1 条记录确定分页接缝，不消费它，也不下发消息正文。
  const nextHash = tokens[size * 3]
  const nextCommit = nextHash ? { hash: objectId(nextHash), current: nextHash === head } : undefined
  return { commits, more: !!nextCommit, ...(nextCommit && { nextCommit }), cursor: { skip: skip + commits.length, frontier } }
}

/** 两条路径共用第一父提交和浅克隆判断；浅边界不能当作根提交统计。 */
async function comparison(source: HistorySource, hash: string, parent?: string) {
  const id = objectId(hash)
  if (parent) return [objectId(parent), id]
  const header = (await run(source, ['cat-file', 'commit', id])).split('\n\n', 1)[0]
  return /^parent /m.test(header) ? undefined : [id]
}

/** 悬停只回送汇总，不把路径列表和整篇消息写入共享图表快照。 */
export async function readCommitPreview(source: HistorySource, hash: string, parent?: string): Promise<CommitPreview> {
  const [author, date, message] = (await run(source, ['show', '-s', '--no-show-signature', '--no-color',
    '--format=%an%x00%aI%x00%B', objectId(hash), '--'])).trimEnd().split('\0')
  const preview: CommitPreview = { author, date, message }
  try {
    const range = await comparison(source, hash, parent)
    if (!range) return preview
    const fields = (await run(source, ['diff-tree', '--no-commit-id', '--root', '--numstat', '-r', '-z',
      '--no-ext-diff', '--no-textconv', '-M', ...range, '--'])).split('\0')
    const stats = { files: 0, insertions: 0, deletions: 0 }
    for (let i = 0; i < fields.length - 1; i++) {
      const match = /^(\d+|-)\t(\d+|-)\t/.exec(fields[i])
      if (!match) return preview
      stats.files++
      // 二进制文件只有文件数；改名记录的两个路径各自占一个 NUL 字段。
      if (match[1] !== '-') stats.insertions += Number(match[1])
      if (match[2] !== '-') stats.deletions += Number(match[2])
      if (fields[i].length === match[0].length) i += 2
    }
    preview.stats = stats
  } catch (error) {
    if (source.signal.aborted) throw error
    // 大提交的差异可能超过有界查询预算。仍可阅读提交消息，不虚报零更改。
  }
  return preview
}

export async function readDetails(source: HistorySource, hash: string, parent?: string): Promise<CommitDetails> {
  const range = await comparison(source, hash, parent)
  if (!range) return { shallow: true, files: [] }
  const paths = (await run(source, ['diff-tree', '--no-commit-id', '--root', '--name-status', '-r', '-z',
    '-M', ...range, '--'])).split('\0')
  const files: HistoryFile[] = []
  for (let i = 0; i < paths.length && paths[i];) {
    const kind = paths[i++][0]
    const oldPath = kind === 'R' || kind === 'C' ? paths[i++] : undefined
    const status = kind === 'A' || kind === 'D' || kind === 'C' || kind === 'R' ? kind : 'M'
    files.push({ path: paths[i++], oldPath, status })
  }
  return { shallow: false, files }
}
