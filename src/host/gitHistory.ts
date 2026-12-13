import { execFile } from 'node:child_process'
import { join } from 'node:path'
import { t } from '../shared/i18n'
import type { Env } from 'markdown-it'
import { COMMIT_MARKDOWN_OPTIONS, type CommitDetails, type GraphCommit, type HistoryFile } from '../shared/sourceControl'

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
  const { default: MarkdownIt } = await import('markdown-it')
  const md = new MarkdownIt(COMMIT_MARKDOWN_OPTIONS)
  for (let i = 0; i + 1 < fields.length; i += 2) {
    const commit = candidates.get(fields[i])
    const message = fields[i + 1]
    if (!commit || !message.includes(']:')) continue
    // 必须保留引用块和列表等上下文，才能让多行定义和重名优先级与详情一致。
    const env: Env = {}
    md.parse(message, env)
    if (env.references) commit.referenceDefinitions = env.references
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
  return { commits, more: tokens.length > size * 3 + 1, cursor: { skip: skip + commits.length, frontier } }
}

export async function readDetails(source: HistorySource, hash: string, parent?: string): Promise<CommitDetails> {
  const id = objectId(hash)
  const [author, date, message] = (await run(source, ['show', '-s', '--no-show-signature',
    '--format=%an%x00%ai%x00%B', id, '--'])).trimEnd().split('\0')
  if (!parent) {
    const header = (await run(source, ['cat-file', 'commit', id])).split('\n\n', 1)[0]
    if (/^parent /m.test(header)) return { author, date, message, shallow: true, files: [] }
  }
  const paths = (await run(source, ['diff-tree', '--no-commit-id', '--root', '--name-status', '-r', '-z',
    '-M', ...(parent ? [objectId(parent)] : []), id, '--'])).split('\0')
  const files: HistoryFile[] = []
  for (let i = 0; i < paths.length && paths[i];) {
    const kind = paths[i++][0]
    const oldPath = kind === 'R' || kind === 'C' ? paths[i++] : undefined
    const status = kind === 'A' || kind === 'D' || kind === 'C' || kind === 'R' ? kind : 'M'
    files.push({ path: paths[i++], oldPath, status })
  }
  return { author, date, message, shallow: false, files }
}
