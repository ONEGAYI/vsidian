/** 左栏 Git 协议。路径只用于展示，操作必须凭当前仓库快照的标识回到宿主解析。 */
export type Group = 'merge' | 'index' | 'work' | 'untracked'
export type ChangeStatus = 'M' | 'A' | 'D' | 'R' | 'C' | 'U' | '!'
export interface ChangeRow {
  id: string
  group: Group
  path: string
  status: ChangeStatus
  oldPath?: string
  noTrash?: boolean
}
export interface RepoInfo {
  id: string
  revision: string
  name: string
  path: string
  branch: string
  upstream?: string
  ahead: number
  behind: number
  draft: string
  draftVersion: number
  conflict?: { token: string; texts: string[] }
  folded: string[]
  changes: ChangeRow[]
  busy: boolean
  incomplete?: boolean
}
export interface HistoryFile {
  path: string
  oldPath?: string
  status: ChangeStatus
}
export interface CommitPreview {
  author: string
  date: string
  message: string
  stats?: { files: number; insertions: number; deletions: number }
  github?: string
}
export interface CommitPreviewReply {
  kind: 'workspaceFiles.commitPreview'
  reqId: number
  hash: string
  preview?: CommitPreview
}
export interface CommitDetails {
  files: HistoryFile[]
  shallow: boolean
}
export const COMMIT_MARKDOWN_OPTIONS = { html: false, breaks: true } as const
export interface GraphCommit {
  hash: string
  parents: string[]
  summary: string
  /** 按 Markdown 规范化标签索引的首个有效定义，不能脱离原容器重解析源码片段。 */
  referenceDefinitions?: Record<string, { href: string; title: string }>
  refs: string[]
  current: boolean
  direction?: 'in' | 'out'
}
export interface GitGraph {
  restore?: { token: string; hash: string; offset: number }
  repo: string
  pinned: boolean
  branch?: string
  commits: GraphCommit[]
  more: boolean
  loading?: boolean
  error?: string
  expanded?: string
  details?: CommitDetails
}
export interface ScmSnapshot {
  active: boolean
  count?: number
  status: 'loading' | 'unavailable' | 'untrusted' | 'empty' | 'ready'
  repos: RepoInfo[]
  graph?: GitGraph
  folded: string[]
  split?: number
  scroll: [number, number]
}
export const REPO_ACTIONS = ['menu','branch','createBranch','fetch','pull','push','publish','sync','refresh','commitMenu'] as const
export type RepoAction = typeof REPO_ACTIONS[number]
type Target = { repo: string; revision: string }
export type ScmAction =
  | { action: 'git' | 'files' | 'init' | 'clone' | 'enable' | 'trust' | 'native' | 'pickRepo' | 'refreshAll' }
  | { action: 'split'; value: number }
  | { action: 'scroll'; top: number; bottom: number; anchor?: { repo: string; hash: string; offset: number } }
  | { action: 'fold'; section: string; repo?: string }
  | { action: 'draft'; repo: string; text: string; previous: string; base: number }
  | { action: 'resolveDraft'; repo: string; token: string; index: number }
  | ({ action: RepoAction | 'pickBranch' | 'more' | 'locate' | 'retry' } & Target)
  | ({ action: 'commit' | 'amend'; text: string } & Target)
  | ({ action: 'diff' | 'open' | 'stage' | 'unstage' | 'discard'; ids: string[]; beside?: boolean } & Target)
  | ({ action: 'details'; hash: string } & Target)
  | ({ action: 'preview'; hash: string; reqId: number } & Target)
  | ({ action: 'historyDiff'; hash: string; index: number; beside: boolean } & Target)
export type ScmRequest = { kind: 'workspaceFiles.scm' } & ScmAction

const record = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)
const str = (v: unknown): v is string => typeof v === 'string'
const strings = (v: unknown): v is string[] => Array.isArray(v) && v.every(str)
const optional = (v: unknown) => v === undefined || str(v)
const bool = (v: unknown) => typeof v === 'boolean'
const natural = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0
const section = (v: unknown) => str(v) && ['changes','graph','repo','merge','index','work','untracked'].includes(v)
export function isScmRequest(v: Record<string, unknown>): boolean {
  switch (v.action) {
    case 'git': case 'files': case 'init': case 'clone': case 'enable': case 'trust':
    case 'native': case 'pickRepo': case 'refreshAll': return true
    case 'split': return natural(v.value) && v.value <= 100
    case 'scroll': return natural(v.top) && natural(v.bottom) && (v.anchor === undefined ||
      (record(v.anchor) && str(v.anchor.repo) && str(v.anchor.hash) && natural(v.anchor.offset)))
    case 'fold': return section(v.section) && (['changes','graph'].includes(String(v.section)) ? v.repo === undefined : str(v.repo))
    case 'draft': return str(v.repo) && str(v.text) && str(v.previous) && natural(v.base)
    case 'resolveDraft': return str(v.repo) && str(v.token) && natural(v.index)
  }
  if (!str(v.repo) || !str(v.revision)) return false
  switch (v.action) {
    case 'pickBranch': case 'more': case 'locate': case 'retry': return true
    case 'commit': case 'amend': return str(v.text)
    case 'stage': case 'unstage': case 'discard': case 'diff': case 'open':
      return strings(v.ids) && v.ids.length > 0 && new Set(v.ids).size === v.ids.length &&
        (v.beside === undefined || bool(v.beside))
    case 'details': return str(v.hash)
    case 'preview': return str(v.hash) && natural(v.reqId)
    case 'historyDiff': return str(v.hash) && natural(v.index) && bool(v.beside)
    default: return REPO_ACTIONS.some(action => action === v.action)
  }
}
export function isCommitPreviewReply(v: Record<string, unknown>) {
  if (!natural(v.reqId) || !str(v.hash)) return false
  const p = v.preview
  return p === undefined || (record(p) && str(p.author) && str(p.date) && str(p.message) &&
    (p.github === undefined || (str(p.github) && p.github.startsWith('https://github.com/'))) &&
    (p.stats === undefined || (record(p.stats) && natural(p.stats.files) &&
      natural(p.stats.insertions) && natural(p.stats.deletions))))
}
function validFile(v: unknown): v is Record<string, unknown> {
  return record(v) && str(v.path) && optional(v.oldPath) && str(v.status) && /^[MADRCU!]$/.test(v.status)
}
function validReferences(v: unknown) {
  return v === undefined || (record(v) && !Array.isArray(v) &&
    Object.values(v).every(ref => record(ref) && str(ref.href) && str(ref.title)))
}
function validGraph(v: unknown) {
  return record(v) && str(v.repo) && bool(v.pinned) && optional(v.branch) && bool(v.more) &&
    (v.restore === undefined || (record(v.restore) && str(v.restore.token) && str(v.restore.hash) && natural(v.restore.offset))) &&
    (v.loading === undefined || bool(v.loading)) && optional(v.error) && optional(v.expanded) &&
    Array.isArray(v.commits) && v.commits.every((c: unknown) => record(c) && str(c.hash) && strings(c.parents) &&
      str(c.summary) && validReferences(c.referenceDefinitions) && strings(c.refs) && bool(c.current) &&
      (c.direction === undefined || c.direction === 'in' || c.direction === 'out')) &&
    (v.details === undefined || (record(v.details) &&
      bool(v.details.shallow) && Array.isArray(v.details.files) && v.details.files.every(validFile)))
}
export function isScmSnapshot(v: unknown): v is ScmSnapshot {
  return record(v) && bool(v.active) && (v.count === undefined || natural(v.count)) && str(v.status) &&
    ['loading','unavailable','untrusted','empty','ready'].includes(v.status) && strings(v.folded) &&
    Array.isArray(v.scroll) && v.scroll.length === 2 && v.scroll.every(natural) &&
    (v.split === undefined || (natural(v.split) && v.split <= 100)) && (v.graph === undefined || validGraph(v.graph)) &&
    Array.isArray(v.repos) && v.repos.every((r: unknown) => record(r) && str(r.id) && str(r.name) && str(r.path) &&
      str(r.revision) && str(r.draft) && natural(r.draftVersion) && str(r.branch) && optional(r.upstream) && natural(r.ahead) && natural(r.behind) &&
      bool(r.busy) && (r.incomplete === undefined || bool(r.incomplete)) && strings(r.folded) &&
      (r.conflict === undefined || (record(r.conflict) && str(r.conflict.token) && strings(r.conflict.texts))) &&
      Array.isArray(r.changes) && r.changes.every((f: unknown) => validFile(f) && str(f.id) &&
        (f.noTrash === undefined || bool(f.noTrash)) && ['merge','index','work','untracked'].some(g => g === f.group)))
}

/** 拓扑序遍历：列槽保留到对应父提交出现。后续页只追加，既有节点不会换列。 */
export function graphLanes(commits: readonly GraphCommit[]) {
  const lanes: (string | null)[] = []
  const vacant = () => {
    const i = lanes.indexOf(null)
    return i < 0 ? lanes.length : i
  }
  return commits.map(commit => {
    const slot = lanes.indexOf(commit.hash)
    const column = slot < 0 ? vacant() : slot
    const edges: { from: number; to: number; color: number }[] = []
    lanes.forEach((hash, i) => {
      if (hash && i !== column) edges.push({ from: i, to: i, color: i })
    })
    lanes[column] = null
    for (const [i, parent] of commit.parents.entries()) {
      const existing = lanes.indexOf(parent)
      const to = existing >= 0 ? existing : i === 0 ? column : vacant()
      lanes[to] = parent
      edges.push({ from: column, to, color: i ? to : column })
    }
    return { column, connected: slot >= 0, edges }
  })
}
