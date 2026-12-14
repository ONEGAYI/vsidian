import * as vscode from 'vscode'
import { randomUUID } from 'node:crypto'
import { basename, relative, sep } from 'node:path'
import { t } from '../shared/i18n'
import type { ChangeStatus, CommitPreviewReply, GitGraph, Group, RepoAction, RepoInfo, ScmRequest, ScmSnapshot } from '../shared/sourceControl'
import type { Change, GitApi, GitRef, Repository, WorkspaceFileGit } from './workspaceFileGit'
import { changed, changeFiles, commitChanges, inside, openChange, openHistory, repoAction, type GitTarget } from './gitActions'
import { readCommits, readCommitPreview, readDetails, type Cursor, type HistorySource } from './gitHistory'

const STORAGE = 'vsidian.sourceControl'
interface RepoMemory {
  draft: string
  draftVersion: number
  folded: string[]
  branch?: string
  anchor?: { hash: string; index: number; offset: number }
  conflict?: { token: string; copies: { owner: string; text: string; version: number }[] }
}

function draftState(mem: RepoMemory, owner: string) {
  const saved = mem.conflict?.copies.find(c => c.owner === owner)
  return {
    draft: saved?.text ?? mem.draft, draftVersion: saved?.version ?? mem.draftVersion,
    conflict: mem.conflict && { token: mem.conflict.token, texts: [mem.draft, ...mem.conflict.copies.map(c => c.text)] },
  }
}

function editDraft(mem: RepoMemory, owner: string, request: Extract<ScmRequest, { action: 'draft' }>) {
  const { base, previous, text } = request
  const copy = mem.conflict?.copies.find(c => c.owner === owner)
  if (copy && copy.version === base && copy.text === previous) {
    copy.text = text
    copy.version++
  } else if (!copy && mem.draftVersion === base && mem.draft === previous) {
    mem.draft = text
    mem.draftVersion++
  } else {
    // 保留并发输入，不把迟到的内容静默写回另一面板。恢复副本也跟随工作区保存。
    const conflict = mem.conflict ??= { token: '', copies: [] }
    if (copy) copy.owner = ''
    conflict.copies.push({ owner, text, version: base + 1 })
  }
  if (mem.conflict) mem.conflict.token = randomUUID()
}
interface Layout {
  active: boolean
  folded: string[]
  pinned?: string
  split?: number
  repos: Record<string, RepoMemory>
  scroll: [number, number]
}
interface SnapshotRepo {
  repo: Repository
  info: RepoInfo
  targets: Map<string, GitTarget>
  fingerprint: string
  identity: string
  revisionScope: string
}
interface History {
  key: string
  seek?: RepoMemory['anchor']
  abort: AbortController
  graph: GitGraph
  cursor?: Cursor
  source: HistorySource
  refs: GitRef[]
}
const codes: ChangeStatus[] = ['M','A','D','R','C','M','D','U','!','A','R','M']
const toggle = (list: string[], value: string) => list.includes(value) ? list.filter(v => v !== value) : [...list, value]
const idOf = (repo: Repository) => repo.rootUri.toString()
const reason = (e: unknown) => e instanceof Error ? e.message : String(e)
function upstreamOf(repo: Repository) {
  const upstream = repo.state.HEAD?.upstream
  return upstream && (upstream.remote === '.' ? upstream.name : upstream.remote + '/' + upstream.name)
}
/** 提交页跟随浏览范围。远程分支无法归属时，不借用当前检出分支的上游。 */
function previewRemote(repo: Repository, history: History) {
  const { HEAD, remotes } = repo.state
  const { branch } = history.graph
  if (branch) {
    const refs = history.refs.filter(ref => ref.name === branch && ref.type !== 2)
    if (refs.length !== 1) return
    const ref = refs[0]
    if (ref.type === 1) {
      if (ref.remote) return remotes.find(r => r.name === ref.remote)
      // API 的 remote 字段可缺省，仅接受唯一匹配的远程名前缀。
      const matches = remotes.filter(r => branch.startsWith(r.name + '/'))
      return matches.length === 1 ? matches[0] : undefined
    }
    if (branch !== HEAD?.name) return
  }
  const upstream = HEAD?.upstream?.remote
  if (upstream) return remotes.find(r => r.name === upstream)
  return remotes.find(r => r.name === 'origin') ??
    (remotes.length === 1 ? remotes[0] : undefined)
}
/** 只从可辨认的 GitHub 远程拼出网页地址，不把 Git 连接串发给 webview。 */
function githubCommit(repo: Repository, history: History, hash: string) {
  const remote = previewRemote(repo, history)
  const match = /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([\w-]+)\/([\w.-]+?)(?:\.git)?\/?$/i.exec(remote?.fetchUrl ?? '')
  if (match && match[2] !== '.' && match[2] !== '..') return 'https://github.com/' + match[1] + '/' + match[2] + '/commit/' + hash
}
/** 冻结值，不能持有 Git 扩展会就地更新的 HEAD / Change 引用。 */
function identity(repo: Repository, includeCommit: boolean) {
  const { HEAD, remotes } = repo.state
  return JSON.stringify([HEAD?.name, includeCommit && HEAD?.commit, HEAD?.upstream?.remote, HEAD?.upstream?.name,
    remotes?.map(remote => remote.name)])
}
function revisionScope(repo: Repository) {
  const state = repo.state
  const scope = (rows: readonly Change[]) => rows.map(c =>
    [c.status, c.uri.toString(), c.originalUri?.toString(), c.renameUri?.toString()])
  return JSON.stringify([identity(repo, true), scope(state.indexChanges), scope(state.workingTreeChanges),
    scope(state.untrackedChanges ?? []), scope(state.mergeChanges), !!state.rebaseCommit])
}
function targetRows(git: WorkspaceFileGit, repo: Repository, canTrash: (uri: vscode.Uri) => boolean) {
  const mode = vscode.workspace.getConfiguration('git', repo.rootUri).get<string>('untrackedChanges', 'mixed')
  const targets = new Map<string, GitTarget>()
  const pathOf = (uri: vscode.Uri) => relative(repo.rootUri.fsPath, uri.fsPath).split(sep).join('/')
  function add(change: Change, group: Group) {
    const { status } = change
    const uri = change.renameUri ?? change.uri
    if (status === 8 || !inside(repo.rootUri, uri)) return
    const original = change.originalUri ?? change.uri
    if (status === 7) {
      if (mode === 'hidden') return
      group = mode === 'separate' ? 'untracked' : 'work'
    }
    const id = group + ':' + uri.toString()
    const code = group === 'merge' ? '!' : codes[status] ?? 'M'
    targets.set(id, { uri, original, status, row: {
      id, group, path: pathOf(uri), status: code,
      oldPath: original.toString() !== uri.toString() ? pathOf(original) : undefined,
      noTrash: code === 'U' && !canTrash(uri),
    } })
  }
  for (const c of repo.state.mergeChanges) add(c, 'merge')
  for (const c of repo.state.indexChanges) add(c, 'index')
  for (const c of repo.state.workingTreeChanges) add(c, 'work')
  for (const c of git.separate(repo) ?? []) add(c, 'untracked')
  return { targets, incomplete: git.incomplete(repo) }
}

/** 每个工作区一份。只在有可见 Git 页的情况下读历史；旧查询的回执不能替换新的仓库。 */
export class SourceControl {
  private readonly layout: Layout
  private current = new Map<string, SnapshotRepo>()
  private readonly busy = new Set<string>()
  private history?: History
  private refs?: { repo: Repository; version: number; value?: GitRef[]; error?: string }
  private automatic?: string
  private document?: vscode.Uri
  private saveTimer?: NodeJS.Timeout
  private api?: GitApi

  constructor(private readonly store: vscode.Memento, private readonly refresh: () => void,
    private readonly canTrash: (uri: vscode.Uri) => boolean, private readonly pending: (uri: vscode.Uri) => boolean) {
    this.layout = store.get<Layout>(STORAGE) ?? { active: false, folded: [], repos: {}, scroll: [0, 0] }
  }

  get active() { return this.layout.active }
  select(git: boolean) {
    this.layout.active = git
    if (!git) this.cancelHistory()
    this.persist()
  }
  focus(document: vscode.Uri) {
    if (this.document?.toString() === document.toString()) return
    this.document = document
    this.automatic = undefined
  }
  private persist(defer = false) {
    clearTimeout(this.saveTimer)
    this.saveTimer = undefined
    if (defer) {
      this.saveTimer = setTimeout(() => this.persist(), 160)
      return
    }
    void Promise.resolve(this.store.update(STORAGE, this.layout)).catch(() =>
      vscode.window.showWarningMessage(t('workspaceFiles.storageFailed')))
  }
  private cancelHistory() {
    this.history?.abort.abort()
    this.history = undefined
  }
  stop() {
    this.cancelHistory()
    this.refs = undefined
    this.current.clear()
    this.api = undefined
    if (this.saveTimer) this.persist()
  }

  snapshot(git: WorkspaceFileGit, owner: string): ScmSnapshot {
    const { active, folded, split, scroll } = this.layout
    const api = this.api = git.source
    const status = !vscode.workspace.isTrusted ? 'untrusted' : git.loading ? 'loading' : !api ? 'unavailable'
      : git.repositories.length ? 'ready' : 'empty'
    const view: ScmSnapshot = { status, active, folded, scroll, split, repos: [] }
    if (status !== 'ready' || !api) {
      this.current.clear()
      this.cancelHistory()
      return view
    }
    view.count = git.changeCount
    if (!active) {
      this.current.clear()
      return view
    }
    const repos = git.repositories
    const selected = this.document && api.getRepository(this.document)
    if (!this.automatic || !repos.some(r => idOf(r) === this.automatic)) this.automatic = idOf(selected ?? repos[0])
    const next = new Map<string, SnapshotRepo>()
    for (const repo of repos) {
      const id = idOf(repo)
      const { targets, incomplete } = targetRows(git, repo, this.canTrash)
      const mem = this.layout.repos[id] ??= { draft: '', draftVersion: 0, folded: id === this.automatic ? [] : ['repo'] }
      const head = repo.state.HEAD
      const changes = [...targets.values()].map(f => f.row)
      const previous = this.current.get(id)
      const scope = revisionScope(repo)
      const fingerprint = JSON.stringify([scope, changes, incomplete])
      const revision = previous?.repo === repo && previous.fingerprint === fingerprint ? previous.info.revision : randomUUID()
      const info: RepoInfo = {
        id, revision, name: basename(repo.rootUri.fsPath), path: repo.rootUri.fsPath,
        branch: head?.name ?? head?.commit?.slice(0, 8) ?? '', upstream: upstreamOf(repo),
        ahead: head?.ahead ?? 0, behind: head?.behind ?? 0, busy: this.busy.has(id),
        ...draftState(mem, owner), folded: mem.folded, changes, incomplete,
      }
      next.set(id, { repo, info, targets, fingerprint, identity: identity(repo, false), revisionScope: scope })
      view.repos.push(info)
    }
    this.current = next
    if (this.layout.pinned && !next.has(this.layout.pinned)) {
      this.layout.pinned = undefined
      this.persist()
      void vscode.window.showWarningMessage(t('scm.repoGone'))
    }
    const chosen = next.get(this.layout.pinned ?? this.automatic) ?? next.values().next().value!
    view.graph = this.graphFor(chosen, git.version(chosen.repo), api.git?.path)
    return view
  }

  private graphFor({ repo, info }: SnapshotRepo, version: number, binary?: string): GitGraph {
    const { id } = info
    const mem = this.layout.repos[id]
    const tip = repo.state.HEAD?.commit ?? ''
    const folded = this.layout.folded.includes('graph')
    if (!folded && (repo !== this.refs?.repo || version !== this.refs.version)) {
      const lookup: NonNullable<typeof this.refs> = { repo, version }
      this.refs = lookup
      void repo.getRefs({}).then(refs => { lookup.value = refs }, e => { lookup.error = reason(e) })
        .finally(() => { if (this.refs === lookup && this.active) this.refresh() })
    }
    if (this.refs?.repo !== repo || !this.refs.value) {
      const error = this.refs?.repo === repo ? this.refs.error : undefined
      if (this.history?.graph.repo === id && !error) return this.history.graph
      this.cancelHistory()
      return { repo: id, pinned: !!this.layout.pinned, branch: mem.branch, commits: [], more: false, loading: !error, error }
    }
    const refs = this.refs.value
    const tracking = repo.state.HEAD?.upstream
    const upstream = tracking ? refs.find(r => r.name === info.upstream && r.type === (tracking.remote === '.' ? 0 : 1))?.commit : undefined
    const filter = mem.branch ? refs.find(r => r.name === mem.branch && r.type !== 2)?.commit : undefined
    const upstreamHash = !filter && tracking?.remote !== '.' ? upstream : undefined
    if (mem.branch && !filter) {
      mem.branch = undefined
      mem.anchor = undefined
      this.persist()
    }
    const key = JSON.stringify([id, tip, upstream, upstreamHash, mem.branch, filter, refs.map(r => [r.name, r.commit, r.type, r.remote]), binary])
    if (this.history?.key !== key) {
      this.cancelHistory()
      const abort = new AbortController()
      const graph: GitGraph = { repo: id, pinned: !!this.layout.pinned, branch: mem.branch, upstreamHash, commits: [], more: false }
      this.history = { key, graph, abort, refs, seek: mem.anchor, source: {
        cwd: repo.rootUri.fsPath, binary: binary ?? '', head: tip, filter, upstream, signal: abort.signal,
      } }
    }
    const history = this.history
    const graph = history.graph
    graph.pinned = !!this.layout.pinned
    if (!folded && !graph.loading && !history.cursor && !graph.error && (tip || filter)) {
      if (!binary || repo.rootUri.scheme !== 'file') graph.error = t('scm.useNative')
      else void this.page(history)
    }
    return graph
  }

  private async page(history: History) {
    const { graph, source } = history
    if (graph.loading) return
    graph.loading = true
    graph.error = undefined
    try {
      const labels = new Map<string, string[]>()
      for (const ref of history.refs) {
        if (!ref.commit || !ref.name) continue
        const values = labels.get(ref.commit) ?? []
        values.push(ref.name)
        labels.set(ref.commit, values)
      }
      // 恢复时按提交号跨页寻找；历史被改写时最多多探一页，再回退到邻近项。
      do {
        const page = await readCommits(source, 80, history.cursor)
        if (history !== this.history) return
        for (const commit of page.commits) commit.refs = labels.get(commit.hash) ?? []
        graph.commits.push(...page.commits)
        graph.more = page.more
        graph.nextCommit = page.nextCommit
        history.cursor = page.cursor
        const seek = history.seek
        if (!seek) break
        const found = graph.commits.find(c => c.hash === seek.hash)
        if (!found && page.more && graph.commits.length < seek.index + 81) continue
        const target = found ?? graph.commits[seek.index] ?? graph.commits.find(c => c.current) ?? graph.commits.at(-1)
        if (target) graph.restore = { token: randomUUID(), hash:target.hash, offset:found ? seek.offset : 0 }
        history.seek = undefined
      } while (history.seek)
    } catch (error) {
      graph.error = reason(error)
    } finally {
      graph.loading = false
      if (history === this.history) this.refresh()
    }
  }

  private async graphAction(item: SnapshotRepo, request: ScmRequest) {
    if (request.action === 'retry') { this.refs = undefined; this.cancelHistory(); return }
    const history = this.history
    if (!history || history.graph.repo !== item.info.id) changed()
    const { graph, source } = history
    const mem = this.layout.repos[graph.repo]
    switch (request.action) {
      case 'more': return this.page(history)
      case 'locate':
        mem.branch = undefined
        mem.anchor = { hash: source.head, index:item.info.behind, offset:0 }
        this.layout.scroll[1] = 0
        if (graph.branch) this.cancelHistory()
        else if (graph.commits.some(c => c.current)) {
          graph.restore = { token:randomUUID(), hash:source.head, offset:0 }
        } else if (source.head) {
          history.seek = mem.anchor
          if (graph.more) await this.page(history)
        }
        this.persist()
        return
      case 'pickBranch': {
        const refs = history.refs.filter(r => r.type !== 2 && r.name)
        const pick = await vscode.window.showQuickPick([{ label: t('scm.auto'), branch: '' },
          ...refs.map(r => ({ label: r.name!, branch: r.name! }))], { placeHolder: t('scm.filter') })
        if (pick && history === this.history) {
          mem.branch = pick.branch || undefined
          mem.anchor = undefined
          this.layout.scroll[1] = 0
          this.persist()
        }
        return
      }
      case 'details':
      case 'historyDiff': {
        const commit = graph.commits.find(c => c.hash === request.hash)
        if (!commit) changed()
        const parent = commit.parents[0]
        if (request.action === 'historyDiff') {
          const file = graph.details?.files[request.index]
          if (!file || graph.expanded !== commit.hash || !this.api) changed()
          return openHistory(this.api, item.repo.rootUri, file, commit.hash, parent, request.beside)
        }
        graph.details = undefined
        graph.expanded = graph.expanded === commit.hash ? undefined : commit.hash
        if (!graph.expanded) return
        this.refresh()
        try {
          const details = await readDetails(source, commit.hash, parent)
          if (history === this.history && graph.expanded === commit.hash) graph.details = details
        } catch (error) {
          if (history === this.history && graph.expanded === commit.hash) {
            graph.expanded = undefined
            throw error
          }
        }
      }
    }
  }

  async handle(request: ScmRequest, valid: () => boolean, owner: string, reply: (message: CommitPreviewReply) => void) {
    try {
      if (request.action === 'trust') return await vscode.commands.executeCommand('workbench.trust.manage')
      if (request.action === 'enable') return await vscode.commands.executeCommand('workbench.extensions.search', '@builtin git')
      if (request.action === 'native') return await vscode.commands.executeCommand('workbench.view.scm')
      const api = this.api
      if (!api || !vscode.workspace.isTrusted) return
      switch (request.action) {
        case 'clone': return await vscode.commands.executeCommand('git.clone')
        case 'init': {
          const folder = await vscode.window.showWorkspaceFolderPick({ placeHolder: t('scm.init') })
          if (folder && valid() && !api.getRepository(folder.uri) &&
              await vscode.window.showWarningMessage(t('scm.confirmInit', { path: folder.uri.fsPath }),
                { modal: true }, t('scm.init')) && valid()) await api.init(folder.uri)
          return
        }
        case 'split':
          this.layout.split = request.value || undefined
          this.persist()
          return
        case 'scroll': {
          this.layout.scroll = [request.top, request.bottom]
          const { anchor } = request
          const graph = this.history?.graph
          if (anchor && graph && !graph.loading && anchor.repo === graph.repo) {
            const index = graph.commits.findIndex(c => c.hash === anchor.hash)
            if (index >= 0) this.layout.repos[graph.repo].anchor = { hash:anchor.hash, index, offset:anchor.offset }
          }
          this.persist(true)
          return
        }
        case 'fold': {
          const target = request.repo ? this.layout.repos[request.repo] : this.layout
          if (!target || (request.repo && !this.current.has(request.repo))) return
          target.folded = toggle(target.folded, request.section)
          this.persist()
          return
        }
        case 'draft': {
          if (!this.current.has(request.repo)) return
          const mem = this.layout.repos[request.repo]
          editDraft(mem, owner, request)
          this.persist(true)
          if (mem.conflict) this.refresh()
          return
        }
        case 'resolveDraft': {
          const mem = this.layout.repos[request.repo]
          if (!this.current.has(request.repo) || !mem.conflict || mem.conflict.token !== request.token) changed()
          const copies = mem.conflict.copies
          const chosen = request.index === 0 ? mem.draft : copies[request.index - 1]?.text
          if (chosen === undefined) changed()
          mem.draft = chosen
          mem.draftVersion = Math.max(mem.draftVersion, ...copies.map(c => c.version)) + 1
          delete mem.conflict
          this.persist()
          return
        }
        case 'pickRepo': {
          const options = [...this.current.values()].map(({ info }) => ({
            label: '$(repo) ' + info.name, description: info.path, id: info.id,
          }))
          const pick = await vscode.window.showQuickPick([
            { label: t('scm.auto'), description: t('scm.follow'), id: '' }, ...options,
          ], { placeHolder: t('scm.selectRepo'), matchOnDescription: true })
          if (pick && valid() && (!pick.id || this.current.has(pick.id))) {
            this.layout.pinned = pick.id || undefined
            this.layout.scroll[1] = 0
            this.persist()
          }
          return
        }
        case 'refreshAll':
          this.refs = undefined
          this.cancelHistory()
          await Promise.all(api.repositories.map(repo => repo.status()))
          return
      }
      if (!('repo' in request) || !('revision' in request)) return
      const item = this.current.get(request.repo)
      if (!item || request.revision !== item.info.revision || !api.repositories.some(r => idOf(r) === item.info.id)) changed()
      const { repo, info, targets } = item
      const { id } = info
      const head = repo.state.HEAD
      const initialCommit = head?.commit
      const verify = (allowAdvance = false) => {
        if (!valid() || !vscode.workspace.isTrusted || this.api !== api || !api.repositories.some(r => idOf(r) === id) ||
            this.current.get(id)?.repo !== repo || item.identity !== identity(repo, false) ||
            (!allowAdvance && initialCommit !== repo.state.HEAD?.commit)) changed()
      }
      const verifyScope = () => {
        verify()
        if (item.revisionScope !== revisionScope(repo)) changed()
      }
      verifyScope()
      if (request.action === 'preview') {
        const history = this.history
        if (!history || history.graph.repo !== id || this.layout.folded.includes('graph')) return
        const { hash, reqId } = request
        const commit = history.graph.commits.find(c => c.hash === hash)
        if (!commit) return
        const preview = await readCommitPreview(history.source, hash, commit.parents[0])
        if (history !== this.history || !valid() || this.current.get(id)?.info.revision !== request.revision) return
        preview.github = githubCommit(repo, history, hash)
        reply({ kind: 'workspaceFiles.commitPreview', reqId, hash, preview })
        return
      }
      if (['pickBranch','more','details','locate','retry','historyDiff'].includes(request.action)) {
        return await this.graphAction(item, request)
      }
      this.automatic = id
      if (this.busy.has(id)) return
      const ctx = { repo, api, verify, verifyScope, pending: this.pending, canTrash: this.canTrash }
      const rows = 'ids' in request ? request.ids.map(key => targets.get(key) ?? changed()) : []
      if (request.action === 'diff' || request.action === 'open') {
        return await openChange(api, rows[0], !!request.beside, request.action === 'open')
      }
      this.busy.add(id)
      this.refresh()
      try {
        let action = request.action
        if (action === 'menu' || action === 'commitMenu') {
          const options: (RepoAction | 'native' | 'amend' | 'commit')[] = action === 'menu'
            ? ['refresh','fetch','pull','push','sync','publish','branch','createBranch','native']
            : head?.commit ? ['commit','amend'] : ['commit']
          const pick = await vscode.window.showQuickPick(options.map(key => ({
            label: t(`scm.${key}`), key,
          })), { placeHolder: info.path })
          if (!pick) return
          if (pick.key === 'native') return await vscode.commands.executeCommand('workbench.view.scm')
          verifyScope()
          action = pick.key
        }
        if (action !== 'refresh' && action !== 'fetch' && action !== 'discard') {
          await repo.status()
          verifyScope()
        }
        if (action === 'stage' || action === 'unstage' || action === 'discard') {
          await changeFiles(ctx, action, rows)
        } else if (action === 'commit' || action === 'amend') {
          if (info.incomplete) throw new Error(t('scm.incomplete'))
          if (info.changes.filter(row => row.group === 'index').length !== repo.state.indexChanges.length) {
            throw new Error(t('scm.indexMismatch'))
          }
          const mem = this.layout.repos[id]
          if (mem.conflict) throw new Error(t('scm.conflict'))
          const message = 'text' in request ? request.text : mem.draft
          const version = mem.draftVersion
          if (await commitChanges(ctx, message, action === 'amend',
            () => !mem.conflict && mem.draftVersion === version ? mem.draft : '') && mem.draftVersion === version && !mem.conflict) {
            mem.draft = ''
            mem.draftVersion++
            this.persist()
          }
        } else {
          await repoAction(ctx, action as RepoAction)
          if (action === 'refresh') this.cancelHistory()
        }
      } finally {
        this.busy.delete(id)
      }
    } catch (error) {
      if (request.action === 'preview') {
        if (valid()) reply({ kind: 'workspaceFiles.commitPreview', reqId: request.reqId, hash: request.hash })
      } else void vscode.window.showErrorMessage(t('scm.failed', { reason: reason(error) }))
    } finally {
      if (request.action !== 'scroll' && request.action !== 'draft' && request.action !== 'preview') this.refresh()
    }
  }
}
