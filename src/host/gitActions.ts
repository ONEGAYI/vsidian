import * as vscode from 'vscode'
import { basename, isAbsolute, relative, sep } from 'node:path'
import { t } from '../shared/i18n'
import type { ChangeRow, HistoryFile, RepoAction } from '../shared/sourceControl'
import { atStatusLimit, legacySeparateCount, stillUntracked, type GitApi, type Repository } from './workspaceFileGit'
import { readIndexVersions } from './gitHistory'

export function inside(root: vscode.Uri, file: vscode.Uri) {
  const path = relative(root.fsPath, file.fsPath)
  return root.scheme === file.scheme && root.authority === file.authority &&
    path !== '..' && !path.startsWith('..' + sep) && !isAbsolute(path)
}
export interface GitTarget { row: ChangeRow; uri: vscode.Uri; original: vscode.Uri; status: number }
export interface ActionContext {
  repo: Repository
  api: GitApi
  verify(allowAdvance?: boolean): void
  verifyScope(): void
  pending(uri: vscode.Uri): boolean
  canTrash(uri: vscode.Uri): boolean
}
const modal = { modal: true } as const
const show = (message: string) => vscode.window.showErrorMessage(message)
function confirm(message: string, label: string) {
  return vscode.window.showWarningMessage(message, modal, label).then(choice => choice === label)
}
export function changed(): never { throw new Error(t('scm.stale')) }

const EMPTY_SCHEME = 'vsidian-git-empty'
export function registerEmptyGitSide() {
  return vscode.workspace.registerTextDocumentContentProvider(EMPTY_SCHEME, { provideTextDocumentContent: () => '' })
}
function emptySide(uri: vscode.Uri) {
  return vscode.Uri.from({ scheme: EMPTY_SCHEME, path: uri.path })
}
function openDiff(name: string, left: vscode.Uri, right: vscode.Uri, beside: boolean) {
  return vscode.commands.executeCommand('vscode.diff', left, right, name, {
    preview: true, viewColumn: beside ? vscode.ViewColumn.Beside : vscode.ViewColumn.Active,
  })
}
export async function openChange(api: GitApi, target: GitTarget, beside: boolean, fileOnly: boolean) {
  const { row, uri, original, status } = target
  const column = beside ? vscode.ViewColumn.Beside : vscode.ViewColumn.Active
  if (fileOnly) {
    if (row.status !== 'D') await vscode.commands.executeCommand('vscode.open', uri, { viewColumn: column })
    return
  }
  if (row.group === 'merge') {
    // 删除冲突没有可供三方合并的输入，使用 Git 自己的冲突入口。
    await vscode.commands.executeCommand([14, 15, 17].includes(status) ? 'git.openChange' : 'git.openMergeEditor', uri)
    return
  }
  const staged = row.group === 'index'
  // 暂存改名后继续编辑时，索引里的基线在新路径。只有改名本身才从旧路径读取。
  const left = row.status === 'A' || row.status === 'U' ? emptySide(uri) :
    api.toGitUri(staged || row.status === 'R' ? original : uri, staged ? 'HEAD' : '')
  const right = row.status === 'D' ? emptySide(uri) : staged ? api.toGitUri(uri, '') : uri
  await openDiff(basename(row.path) + ' (' + t(staged ? 'scm.index' : 'scm.work') + ')', left, right, beside)
}
export async function openHistory(api: GitApi, root: vscode.Uri, file: HistoryFile, hash: string, parent: string | undefined, beside: boolean) {
  const toUri = (path: string, rev: string) => {
    const uri = vscode.Uri.joinPath(root, path)
    if (!inside(root, uri)) changed()
    return api.toGitUri(uri, rev)
  }
  const empty = emptySide(vscode.Uri.joinPath(root, file.path))
  const left = !parent || file.status === 'A' ? empty : toUri(file.oldPath ?? file.path, parent)
  const right = file.status === 'D' ? empty : toUri(file.path, hash)
  await openDiff(basename(file.path) + ' (' + hash.slice(0, 8) + ')', left, right, beside)
}

function dirty(uri: vscode.Uri) {
  return [...vscode.workspace.textDocuments, ...vscode.workspace.notebookDocuments]
    .some(doc => doc.isDirty && doc.uri.toString() === uri.toString())
}
async function stamp(uri: vscode.Uri) {
  try {
    const stat = await vscode.workspace.fs.stat(uri)
    return [stat.type, stat.mtime, stat.ctime, stat.size].join(':')
  } catch (err) {
    if (err instanceof vscode.FileSystemError && err.code === 'FileNotFound') return 'deleted'
    throw err
  }
}
// 老版 vscode.git 把路径直接传给 Git 的 pathspec。即使有 "--"，[]、?、* 仍可匹配旁边的文件。
function requireLiteral(paths: string[]) {
  for (const path of paths) {
    if (/[*?\[]/.test(path) || (sep === '/' && path.includes('\\'))) {
      throw new Error(t('scm.pathPattern', { path }))
    }
  }
  return paths
}

export async function changeFiles(ctx: ActionContext, action: 'stage' | 'unstage' | 'discard', targets: GitTarget[]) {
  const { repo, canTrash, verify, pending, verifyScope } = ctx
  const group = targets[0]?.row.group
  if (!group || targets.some(item => item.row.group !== group || !inside(repo.rootUri, item.uri) ||
    !inside(repo.rootUri, item.original)) || group === 'merge' || (action === 'unstage') !== (group === 'index')) changed()
  const paths = [...new Set(targets.flatMap(({ row, original, uri }) =>
    row.status === 'R' ? [original.fsPath, uri.fsPath] : [uri.fsPath]))]
  verifyScope()
  if (action === 'stage') return repo.add(requireLiteral(paths))
  if (action === 'unstage') return repo.revert(requireLiteral(paths))
  const untracked = targets.filter(f => f.row.status === 'U')
  const tracked = targets.filter(f => f.row.status !== 'U')
  const trackedPaths = requireLiteral(tracked.map(f => f.uri.fsPath))
  const check = (items: GitTarget[]) => {
    verify()
    // Git 事件批量刷新比确认回调晚。直接核对实时分组，不能仅看上一次发给页面的 revision。
    const live = new Map([...repo.state.workingTreeChanges, ...(repo.state.untrackedChanges ?? [])]
      .map(c => [(c.renameUri ?? c.uri).toString(), c.status]))
    for (const item of items) {
      const status = live.get(item.uri.toString())
      if (status !== item.status &&
          !(item.status === 7 && status === undefined && repo.state.untrackedChanges === undefined && group === 'untracked')) changed()
      if (item.status === 7 && repo.state.indexChanges.some(c => (c.renameUri ?? c.uri).toString() === item.uri.toString() &&
        c.status !== 2)) changed()
    }
    if (items.some(f => f.row.status === 'U' && !canTrash(f.uri))) throw new Error(t('scm.noTrash'))
    if (items.some(f => dirty(f.uri) || pending(f.uri))) throw new Error(t('scm.dirty'))
    // clean 对未跟踪文件有删除语义。只允许确知来自工作树的修改、删除与类型变化。
    if (tracked.some(f => ![5, 6, 11].includes(f.status))) throw new Error(t('scm.useNative'))
  }
  check(targets)
  const before = new Map(await Promise.all(targets.map(async f => [f, await stamp(f.uri)] as const)))
  const recheck = async (items: GitTarget[]) => {
    const after = await Promise.all(items.map(f => stamp(f.uri)))
    if (items.some((f,i) => before.get(f) !== after[i])) changed()
    check(items)
  }
  const summary = t('scm.confirmDiscard', { repo: repo.rootUri.fsPath, tracked: tracked.length, trash: untracked.length })
  if (!await confirm(summary + '\n\n' + targets.slice(0, 10).map(f => f.row.path).join('\n') +
      (targets.length > 10 ? '\n…' : ''), t('scm.discard'))) return
  await repo.status()
  verifyScope()
  await recheck(targets)
  let done = 0
  try {
    for (const item of untracked) {
      if (group === 'untracked' && repo.state.untrackedChanges === undefined &&
          !await stillUntracked(ctx.api, repo, item.row.path)) changed()
      await recheck([item])
      await vscode.workspace.fs.delete(item.uri, { useTrash: true, recursive: false })
      done++
    }
    if (tracked.length) {
      if (done) {
        await repo.status()
        await recheck(tracked)
      }
      await repo.clean(trackedPaths)
    }
  } catch (error) {
    if (!done) throw error
    throw new Error(t('scm.partial', { done, reason: String(error) }))
  }
}

/** 旧版内置 Git 可能漏报暂存类型变更，甚至返回空组。不能只比较两次索引是否
 * 一样，也不能逐一查询已知文件来证明没有额外路径。 */
async function indexedVersions(repo: Repository, api: GitApi) {
  if (!api.git?.path || repo.rootUri.scheme !== 'file' || !vscode.workspace.isTrusted) {
    throw new Error(t('scm.useNative'))
  }
  const expected = new Map<string, boolean>()
  for (const row of repo.state.indexChanges) {
    // --no-renames 将改名拆成删除和新增；复制只新增目标。
    if (row.status === 3) expected.set((row.originalUri ?? row.uri).fsPath, true)
    expected.set((row.renameUri ?? row.uri).fsPath, row.status === 2)
  }
  const versions = await readIndexVersions(api.git.path, repo.rootUri.fsPath)
  if (versions.size !== expected.size) throw new Error(t('scm.indexMismatch'))
  for (const [path, version] of versions) {
    if (expected.get(path) !== (version === 'deleted')) throw new Error(t('scm.indexMismatch'))
  }
  return versions
}

/** 对齐内置 Git 的保存选择，但不用原生消息框当作传参通道。 */
export async function commitChanges(ctx: ActionContext, message: string, amend: boolean, currentDraft: () => string) {
  const { repo, verify, pending, api } = ctx
  if (!message.trim() || currentDraft() !== message) changed()
  const head = repo.state.HEAD?.commit
  if (repo.state.mergeChanges.length || repo.state.rebaseCommit || (amend && !head)) throw new Error(t('scm.useNative'))
  const config = vscode.workspace.getConfiguration('git', repo.rootUri)
  const prompt = config.get<string | boolean>('promptToSaveFilesBeforeCommit', 'always')
  const index = () => repo.state.indexChanges
  // 原生保存、修改上次提交、智能提交都可能让出控制权。不能提交用户在另一个
  // 窗口随后加入的路径，也不能因暂存区被清空意外改成一次全部提交。
  const scope = (changes: ReturnType<typeof index>) => JSON.stringify(changes.map(change =>
    [(change.renameUri ?? change.uri).toString(), change.originalUri?.toString(), change.status]).sort())
  const original = scope(index())
  const versions = await indexedVersions(repo, api)
  const checkIndex = async (restaged: string[] = []) => {
    const [latest, separateCount] = await Promise.all([indexedVersions(repo, api), legacySeparateCount(api, repo)])
    if (latest.size !== versions.size) changed()
    for (const [path, version] of versions) {
      if (restaged.includes(path)) versions.set(path, latest.get(path) ?? changed())
      else if (latest.get(path) !== version) changed()
    }
    assertReady(separateCount)
  }
  const inRepo = (uri: vscode.Uri) => inside(repo.rootUri, uri) && api.getRepository(uri)?.rootUri.toString() === repo.rootUri.toString()
  const assertReady = (separateCount?: number) => {
    verify()
    if (head !== repo.state.HEAD?.commit || repo.state.mergeChanges.length || repo.state.rebaseCommit ||
        currentDraft() !== message || original !== scope(index())) changed()
    if (atStatusLimit(repo, separateCount)) throw new Error(t('scm.incomplete'))
    if (vscode.workspace.textDocuments.some(doc => inRepo(doc.uri) && pending(doc.uri))) throw new Error(t('scm.dirty'))
  }
  assertReady()
  ctx.verifyScope()
  if (amend && !await confirm(t('scm.confirmAmend', { hash: head!.slice(0, 8) }), t('scm.amend'))) return false
  const nativeDraft = repo.inputBox.value
  if (nativeDraft.trim() && !await confirm(t('scm.nativeDraft'), t('scm.continue'))) return false
  if (prompt !== 'never' && prompt !== false) {
    const staged = new Set(index().map(f => (f.renameUri ?? f.uri).toString()))
    const docs = vscode.workspace.textDocuments.filter(d => d.isDirty && !d.isUntitled && inRepo(d.uri) &&
      ((!staged.size && prompt !== 'staged') || staged.has(d.uri.toString())))
    if (docs.length) {
      const save = t('scm.saveCommit')
      const direct = t('scm.direct')
      const choice = await vscode.window.showWarningMessage(t('scm.unsaved', { count: docs.length }), modal, save, direct)
      if (choice !== save && choice !== direct) return false
      assertReady()
      if (choice === save) {
        await checkIndex()
        for (const doc of docs) {
          if (!await doc.save() || doc.isDirty) throw new Error(t('scm.dirty'))
        }
        const restage = docs.filter(d => staged.has(d.uri.toString())).map(d => d.uri.fsPath)
        await checkIndex()
        if (restage.length) await repo.add(requireLiteral(restage))
        await repo.status()
        await checkIndex(restage)
      }
    }
  }
  assertReady()
  const working = scope(repo.state.workingTreeChanges)
  let all: boolean | 'tracked' = false
  if (!amend && !index().length) {
    const mode = config.get<string>('untrackedChanges', 'mixed')
    all = config.get<string>('smartCommitChanges') === 'tracked' || mode !== 'mixed' ? 'tracked' : true
    if (!repo.state.workingTreeChanges.some(c => all === true || c.status !== 7)) throw new Error(t('scm.nothing'))
    if (!config.get<boolean>('enableSmartCommit', false)) {
      if (!config.get<boolean>('suggestSmartCommit', true)) throw new Error(t('scm.stageFirst'))
      if (!await confirm(t(all === true ? 'scm.smartAll' : 'scm.smartTracked'), t('scm.commit'))) return false
    }
  }
  await repo.status()
  await checkIndex()
  if (nativeDraft !== repo.inputBox.value || (all && working !== scope(repo.state.workingTreeChanges))) changed()
  await repo.commit(message, { amend, all, postCommitCommand: null,
    signoff: config.get<boolean>('alwaysSignOff') || undefined, signCommit: config.get<boolean>('enableCommitSigning') || undefined })
  const post = config.get<string>('postCommitCommand', 'none')
  if (post === 'push' || post === 'sync') {
    try {
      // 新提交改变 HEAD，但不会改变分支和上游。后续操作失败不撤销本地提交，不重复提交。
      verify(true)
      await repoAction({ ...ctx, verify: () => verify(true) }, post)
    } catch (error) {
      void show(t('scm.postFailed', { reason: error instanceof Error ? error.message : String(error) }))
    }
  }
  return true
}

export async function repoAction(ctx: ActionContext, action: RepoAction) {
  const { repo, verify } = ctx
  const head = repo.state.HEAD
  const name = head?.name
  if (action === 'refresh') return repo.status()
  if (action === 'fetch') return repo.fetch()
  if (action === 'createBranch') {
    const value = (await vscode.window.showInputBox({ prompt: t('scm.newBranch') }))?.trim()
    if (!value) return
    if (value.startsWith('-')) throw new Error(t('scm.invalidBranch'))
    verify()
    return repo.createBranch(value, true)
  }
  if (action === 'branch') {
    const branches = (await repo.getRefs({})).filter(r => r.type === 0 && r.name && r.name !== name)
    const choice = await vscode.window.showQuickPick([{ label: t('scm.createBranch'), branch: '' },
      ...branches.map(b => ({ label: b.name!, branch: b.name! }))], { placeHolder: t('scm.branch') })
    if (!choice) return
    verify()
    if (!choice.branch) return repoAction(ctx, 'createBranch')
    return repo.checkout(choice.branch)
  }
  if (!name) throw new Error(t('scm.detached'))
  if (action === 'publish') {
    const remotes = repo.state.remotes.map(r => r.name)
    if (!remotes.length) throw new Error(t('scm.noRemote'))
    const remote = remotes.length === 1 ? remotes[0] :
      await vscode.window.showQuickPick(remotes, { placeHolder: t('scm.publish') })
    if (!remote) return
    verify()
    return repo.push(remote, name, true)
  }
  if (!head?.upstream) throw new Error(t('scm.noUpstream'))
  const { remote, name: upstream } = head.upstream
  if (action === 'sync' && !await confirm(t('scm.confirmSync', { branch: name, target: remote + '/' + upstream }), t('scm.sync'))) return
  verify()
  if (action === 'pull' || action === 'sync') {
    await repo.pull()
    if (action === 'pull') return
    verify(true)
    if (repo.state.mergeChanges.length || repo.state.rebaseCommit || repo.state.HEAD?.name !== name ||
      repo.state.HEAD.upstream?.remote !== remote || repo.state.HEAD.upstream.name !== upstream) changed()
  }
  if (action === 'push' || action === 'sync') {
    try {
      await repo.push(remote, name === upstream ? name : name + ':' + upstream)
    } catch (error) {
      if (action === 'sync') { await show(t('scm.pushFailed', { reason: String(error) })); return }
      throw error
    }
  }
}
