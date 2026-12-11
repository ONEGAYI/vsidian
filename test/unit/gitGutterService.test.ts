import { execFileSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import type { Uri } from 'vscode'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createGitBaselinePort, GitGutterService,
  type GitBaseline, type GitBaselinePort, type GitGutterUpdate,
} from '../../src/host/gitGutterService'

const vscode = vi.hoisted(() => ({
  extensions: { getExtension: vi.fn(), onDidChange: vi.fn() },
  workspace: { onDidSaveTextDocument: vi.fn() },
}))
vi.mock('vscode', () => vscode)

function event<T>() {
  const listeners = new Set<(value: T) => void>()
  return {
    subscribe: (listener: (value: T) => void) => {
      listeners.add(listener)
      return { dispose: () => { listeners.delete(listener) } }
    },
    fire: (value: T) => { for (const listener of [...listeners]) listener(value) },
    get size() { return listeners.size },
  }
}

const registry = event<void>()
const saves = event<{ uri: Uri }>()
const fakeRoot = resolve('git-gutter-test-root')
const fileUri = (fsPath: string, scheme = 'file') => ({
  fsPath, scheme, toString: () => scheme + ':' + fsPath,
}) as Uri
const uri = fileUri(join(fakeRoot, 'note.md'))
const snapshot = (text: string, version = 1, documentUri = uri) => ({ uri: documentUri, text, version })
const tracked = (headText: string | null, indexText = headText): GitBaseline => ({
  status: 'tracked', repositoryRoot: fakeRoot, headText, indexText,
})
const modified = (layer: 'unstaged' | 'staged') => ({ layer, kind: 'modified' as const })
const sink = () => vi.fn<(update: GitGutterUpdate) => void>()

function fakePort(initial = tracked('a\n')) {
  const changed = event<void>()
  const readBaseline = vi.fn<(signal: AbortSignal) => Promise<GitBaseline>>().mockResolvedValue(initial)
  const subscribe = vi.fn<GitBaselinePort['subscribe']>((_uri, listener) => ({
    ...changed.subscribe(listener), readBaseline,
  }))
  return { port: { subscribe }, subscribe, readBaseline, changed }
}

function deferred<T>() {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((done) => { resolve = done })
  return { resolve, promise }
}

beforeEach(() => {
  vscode.extensions.getExtension.mockReset()
  vscode.extensions.onDidChange.mockReset().mockImplementation(registry.subscribe)
  vscode.workspace.onDidSaveTextDocument.mockReset().mockImplementation(saves.subscribe)
})

describe('GitGutterService 协调', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('合并未保存编辑，只按最新版本重算缓存，不读 Git', async () => {
    const { port, readBaseline } = fakePort()
    const push = sink()
    const service = new GitGutterService(port, { enabled: true, debounceMs: 20 })
    try {
      service.watch(snapshot('a\n'), 'one', push)
      await vi.advanceTimersByTimeAsync(0)
      expect(push).toHaveBeenCalledExactlyOnceWith({ documentVersion: 1, generation: expect.any(Number), result: [] })

      service.updateDocumentContent(uri, 'b\n', 2)
      await vi.advanceTimersByTimeAsync(15)
      service.updateDocumentContent(uri, 'c\nd\n', 3)
      service.updateDocumentContent(uri, 'outdated\n', 2)
      await vi.advanceTimersByTimeAsync(19)
      expect(push).toHaveBeenCalledTimes(1)
      expect(readBaseline).toHaveBeenCalledTimes(1)
      await vi.advanceTimersByTimeAsync(1)
      expect(push).toHaveBeenLastCalledWith({
        documentVersion: 3, generation: expect.any(Number),
        result: [{ line: 1, bar: modified('unstaged') }, { line: 2, bar: { layer: 'unstaged', kind: 'added' } }],
      })
      expect(readBaseline).toHaveBeenCalledTimes(1)
    } finally {
      service.dispose()
    }
  })

  it('新一代基线先返回时丢弃旧回包，计算始终使用最新内存文本', async () => {
    const old = deferred<GitBaseline>()
    const fresh = deferred<GitBaseline>()
    const { port, readBaseline } = fakePort()
    readBaseline.mockReturnValueOnce(old.promise).mockReturnValueOnce(fresh.promise)
    const push = sink()
    const service = new GitGutterService(port, { enabled: true, debounceMs: 20 })
    try {
      service.watch(snapshot('a\n'), 'one', push)
      const refresh = service.refreshBaseline(uri)
      expect(readBaseline.mock.calls[0][0].aborted).toBe(true)
      service.updateDocumentContent(uri, 'draft\n', 2)

      fresh.resolve(tracked('old\n', 'new index\n'))
      await refresh
      expect(push).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(20)
      expect(push).toHaveBeenCalledExactlyOnceWith({
        documentVersion: 2, generation: expect.any(Number),
        result: [{ line: 1, bar: modified('unstaged'), stagedBar: modified('staged') }],
      })
      old.resolve(tracked('draft\n'))
      await vi.advanceTimersByTimeAsync(0)
      expect(push).toHaveBeenCalledTimes(1)
    } finally {
      service.dispose()
    }
  })

  it('同文档共享订阅；最后一个会话离开时清理监听、定时器和在途查询', async () => {
    const { port, subscribe, readBaseline, changed } = fakePort()
    const one = sink()
    const two = sink()
    const service = new GitGutterService(port, { enabled: true, debounceMs: 20 })
    try {
      service.watch(snapshot('a\n'), 'one', one)
      await vi.advanceTimersByTimeAsync(0)
      service.watch(snapshot('a\n'), 'two', two)
      expect(two).toHaveBeenCalledExactlyOnceWith(one.mock.calls[0][0])
      expect(subscribe).toHaveBeenCalledTimes(1)
      expect(readBaseline).toHaveBeenCalledTimes(1)
      expect(changed.size).toBe(1)

      service.unwatch(uri, 'one')
      service.updateDocumentContent(uri, 'b\n', 2)
      await vi.advanceTimersByTimeAsync(20)
      expect(one).toHaveBeenCalledTimes(1)
      expect(two).toHaveBeenCalledTimes(2)

      const pending = deferred<GitBaseline>()
      readBaseline.mockReturnValueOnce(pending.promise)
      const refresh = service.refreshBaseline(uri)
      service.updateDocumentContent(uri, 'c\n', 3)
      service.unwatch(uri, 'two')
      expect(changed.size).toBe(0)
      expect(vi.getTimerCount()).toBe(0)
      expect(readBaseline.mock.calls[1][0].aborted).toBe(true)
      changed.fire()
      pending.resolve(tracked('c\n'))
      await refresh
      await service.refreshBaseline(uri)
      await vi.runAllTimersAsync()
      expect(two).toHaveBeenCalledTimes(2)
      expect(readBaseline).toHaveBeenCalledTimes(2)
    } finally {
      service.dispose()
    }
  })

  it('默认关闭；关闭和 dispose 清掉防抖与监听，重开保持文档版本和单调代次', async () => {
    const { port, subscribe, readBaseline, changed } = fakePort()
    const push = sink()
    const service = new GitGutterService(port, { debounceMs: 20 })
    try {
      service.watch(snapshot('a\n'), 'one', push)
      service.updateDocumentContent(uri, 'b\n', 2)
      await service.refreshBaseline(uri)
      expect(subscribe).not.toHaveBeenCalled()
      expect(readBaseline).not.toHaveBeenCalled()
      expect(vi.getTimerCount()).toBe(0)

      service.setEnabled(true)
      await vi.advanceTimersByTimeAsync(0)
      expect(push.mock.calls[0][0].documentVersion).toBe(2)
      service.updateDocumentContent(uri, 'c\n', 3)
      changed.fire()
      changed.fire()
      expect(vi.getTimerCount()).toBeGreaterThan(0)
      service.setEnabled(false)
      expect(changed.size).toBe(0)
      expect(vi.getTimerCount()).toBe(0)
      await vi.runAllTimersAsync()
      expect(readBaseline).toHaveBeenCalledTimes(1)

      service.setEnabled(true)
      await vi.advanceTimersByTimeAsync(0)
      expect(push.mock.calls[1][0].documentVersion).toBe(3)
      expect(push.mock.calls[1][0].generation).toBeGreaterThan(push.mock.calls[0][0].generation)
      changed.fire()
      changed.fire()
      await vi.advanceTimersByTimeAsync(20)
      expect(readBaseline).toHaveBeenCalledTimes(3)

      service.updateDocumentContent(uri, 'd\n', 4)
      service.dispose()
      service.setEnabled(true)
      service.watch(snapshot('a\n'), 'other', sink())
      await service.refreshBaseline(uri)
      await vi.runAllTimersAsync()
      expect(changed.size).toBe(0)
      expect(vi.getTimerCount()).toBe(0)
      expect(readBaseline).toHaveBeenCalledTimes(3)
    } finally {
      service.dispose()
    }
  })

  it('监听换代后忽略旧租期事件，发布途中关闭时不再通知其余会话', async () => {
    const listeners: Array<() => void> = []
    const readBaseline = vi.fn(async () => tracked('a\n'))
    const port: GitBaselinePort = {
      subscribe: (_uri, onChange) => {
        listeners.push(onChange)
        return { readBaseline, dispose: () => {} }
      },
    }
    const service = new GitGutterService(port, { enabled: true, debounceMs: 20 })
    const push = sink()
    const second = sink()
    try {
      service.watch(snapshot('a\n'), 'one', push)
      await vi.advanceTimersByTimeAsync(0)
      service.setEnabled(false)
      service.setEnabled(true)
      await vi.advanceTimersByTimeAsync(0)
      listeners[0]()
      await vi.advanceTimersByTimeAsync(20)
      expect(readBaseline).toHaveBeenCalledTimes(2)

      service.watch(snapshot('a\n'), 'two', second)
      push.mockImplementationOnce(() => service.setEnabled(false))
      service.updateDocumentContent(uri, 'edit\n', 2)
      await vi.advanceTimersByTimeAsync(20)
      expect(second).toHaveBeenCalledTimes(1)
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      service.dispose()
    }
  })

  it('旧会话销毁后重用相同 URI，不让旧异步结果跨会话生效', async () => {
    const { port, readBaseline } = fakePort()
    const old = deferred<GitBaseline>()
    readBaseline.mockReturnValueOnce(old.promise)
    const one = sink()
    const two = sink()
    const service = new GitGutterService(port, { enabled: true })
    try {
      service.watch(snapshot('a\n'), 'one', one)
      service.unwatch(uri, 'one')
      service.watch(snapshot('b\n', 1), 'two', two)
      await vi.advanceTimersByTimeAsync(0)
      old.resolve(tracked('b\n'))
      await vi.advanceTimersByTimeAsync(0)
      expect(one).not.toHaveBeenCalled()
      expect(two).toHaveBeenCalledExactlyOnceWith({
        documentVersion: 1, generation: expect.any(Number),
        result: [{ line: 1, bar: modified('unstaged') }],
      })
    } finally {
      service.dispose()
    }
  })

  it('非仓库、忽略、未跟踪和读取失败都静默输出空状态', async () => {
    const { port, readBaseline } = fakePort()
    const service = new GitGutterService(port, { enabled: true })
    const push = sink()
    try {
      service.watch(snapshot('draft\n'), 'one', push)
      await vi.advanceTimersByTimeAsync(0)
      expect(push.mock.calls[0][0].result).toHaveLength(1)
      for (const status of ['non-repo', 'ignored', 'untracked'] as const) {
        readBaseline.mockResolvedValueOnce({
          status, repositoryRoot: status === 'non-repo' ? null : fakeRoot, headText: null, indexText: null,
        })
        await service.refreshBaseline(uri)
        expect(push.mock.calls.at(-1)?.[0].result).toEqual([])
      }
      readBaseline.mockRejectedValueOnce(new Error('git unavailable'))
      await service.refreshBaseline(uri)
      expect(push.mock.calls.at(-1)?.[0].result).toEqual([])
    } finally {
      service.dispose()
    }
  })
})

describe('默认端口优先使用 VS Code Git API', () => {
  it('只监听匹配仓库与文档保存，关闭时释放仓库和扩展事件', async () => {
    const opened = event<{ rootUri: Uri }>()
    const closed = event<{ rootUri: Uri }>()
    const state = event<void>()
    const baseline = { head: 'base\n', index: 'base\n' }
    const show = vi.fn(async (ref: string, _path: string) => ref === 'HEAD' ? baseline.head : baseline.index)
    const repo = { rootUri: fileUri(fakeRoot), state: { onDidChange: state.subscribe, mergeChanges: [] }, show }
    // 实际 API getRepository 每次返回新包装对象，监听应按仓库根复用。
    const getRepository = vi.fn(() => ({ ...repo }))
    const getAPI = vi.fn(() => ({
      getRepository, onDidOpenRepository: opened.subscribe, onDidCloseRepository: closed.subscribe,
    }))
    vscode.extensions.getExtension.mockReturnValue({ isActive: true, exports: { enabled: true, getAPI } })

    const service = new GitGutterService(createGitBaselinePort(), { enabled: true, debounceMs: 10 })
    const push = sink()
    try {
      expect(vscode.extensions.getExtension).not.toHaveBeenCalled()
      service.watch(snapshot('base\n'), 'one', push)
      await vi.waitFor(() => expect(push).toHaveBeenCalledTimes(1))
      expect(vscode.extensions.getExtension).toHaveBeenCalledWith('vscode.git')
      expect(getAPI).toHaveBeenCalledExactlyOnceWith(1)
      expect(show.mock.calls).toEqual([['HEAD', uri.fsPath], ['', uri.fsPath]])
      expect(state.size).toBe(1)
      expect(opened.size).toBe(1)
      expect(closed.size).toBe(1)
      expect(saves.size).toBe(1)
      expect(registry.size).toBe(1)

      baseline.head = 'previous\n'
      state.fire()
      await vi.waitFor(() => expect(push).toHaveBeenCalledTimes(2))
      expect(push.mock.calls[1][0].result).toEqual([{ line: 1, bar: modified('staged') }])
      expect(state.size).toBe(1)

      baseline.head = baseline.index
      saves.fire({ uri: fileUri(join(fakeRoot, 'other.md')) })
      opened.fire({ rootUri: fileUri(resolve('git-gutter-unrelated')) })
      expect(show).toHaveBeenCalledTimes(4)
      saves.fire({ uri })
      await vi.waitFor(() => expect(push).toHaveBeenCalledTimes(3))
      expect(push.mock.calls[2][0].result).toEqual([])

      service.setEnabled(false)
      expect([state.size, opened.size, closed.size, saves.size, registry.size]).toEqual([0, 0, 0, 0, 0])
      expect(show).toHaveBeenCalledTimes(6)
    } finally {
      service.dispose()
    }
  })

  it('内置 Git 将缺失对象、空 blob 和忽略文件分开，不吞掉暂存的新文件', async () => {
    const opened = event<{ rootUri: Uri }>()
    const closed = event<{ rootUri: Uri }>()
    const state = event<void>()
    const unknown = Object.assign(new Error('path missing'), { gitErrorCode: 'UnknownPath' })
    const show = vi.fn(async (ref: string) => {
      if (ref === 'HEAD') throw unknown
      return ''
    })
    const checkIgnore = vi.fn(async () => new Set([uri.fsPath]))
    const repo = { rootUri: fileUri(fakeRoot), state: { onDidChange: state.subscribe, mergeChanges: [] }, show, checkIgnore }
    const getAPI = () => ({ getRepository: () => repo, onDidOpenRepository: opened.subscribe, onDidCloseRepository: closed.subscribe })
    vscode.extensions.getExtension.mockReturnValue({ isActive: true, exports: { enabled: true, getAPI } })
    const subscription = createGitBaselinePort().subscribe(uri, () => {})
    try {
      expect(await subscription.readBaseline(new AbortController().signal)).toEqual(tracked(null, ''))
      expect(checkIgnore).not.toHaveBeenCalled()
      show.mockRejectedValue(unknown)
      expect(await subscription.readBaseline(new AbortController().signal)).toEqual({
        status: 'ignored', repositoryRoot: fakeRoot, headText: null, indexText: null,
      })
    } finally {
      subscription.dispose()
    }
  })
})

describe('真实 Git 仓库与 CLI 降级', () => {
  let sandbox: string
  let root: string
  const git = (args: string[], cwd = root) => execFileSync('git', ['-C', cwd, ...args], {
    encoding: 'utf8', timeout: 5000, windowsHide: true,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: join(sandbox, 'empty-config') },
  })

  beforeEach(() => {
    sandbox = mkdtempSync(join(resolve(tmpdir()), 'vsidian-t02-'))
    root = join(sandbox, 'repo')
    mkdirSync(root)
    git(['init', '--quiet'])
    git(['symbolic-ref', 'HEAD', 'refs/heads/test/base'])
    git(['config', 'user.name', 'Vsidian Test'])
    git(['config', 'user.email', 't02@example.test'])
    git(['config', 'core.autocrlf', 'false'])
    git(['config', 'commit.gpgsign', 'false'])
  })

  afterEach(() => {
    // 仅清理本用例 mkdtemp 创建并拥有的独立目录。
    rmSync(sandbox, { recursive: true, force: true, maxRetries: 3 })
  })

  async function read(documentUri: Uri) {
    const subscription = createGitBaselinePort().subscribe(documentUri, () => {})
    try {
      return await subscription.readBaseline(new AbortController().signal)
    } finally {
      subscription.dispose()
    }
  }

  it('未跟踪 → add → 未保存编辑 → 保存并暂存再 commit → 改删、暂存、取消暂存 → 忽略', async () => {
    const noteName = '中文 [笔记].md'
    const notePath = join(root, noteName)
    const note = fileUri(notePath)
    const original = '稿头\n中间\n尾行\n'
    const draft = '稿头\n修改\n尾行\n'
    const furtherEdit = '改过的稿头\n修改\n'
    writeFileSync(notePath, original)
    const push = sink()
    const service = new GitGutterService(createGitBaselinePort(), { enabled: true, debounceMs: 25 })
    const expectResult = (result: GitGutterUpdate['result'], documentVersion: number) =>
      vi.waitFor(() => {
        const latest = push.mock.calls.at(-1)?.[0]
        expect(latest?.documentVersion).toBe(documentVersion)
        expect(latest?.result).toEqual(result)
      }, { timeout: 4000 })

    try {
      service.watch(snapshot(original, 1, note), 'live', push)
      await expectResult([], 1)
      expect(await read(note)).toMatchObject({ status: 'untracked', headText: null, indexText: null })
      git(['add', '--', noteName])
      const allAdded = [1, 2, 3].map((line) => ({ line, bar: { layer: 'staged' as const, kind: 'added' as const } }))
      await expectResult(allAdded, 1)

      service.updateDocumentContent(note, draft, 2)
      await expectResult([
        allAdded[0], { line: 2, bar: modified('unstaged'), stagedBar: allAdded[1].bar }, allAdded[2],
      ], 2)
      expect(await read(note)).toMatchObject({ status: 'tracked', headText: null, indexText: original })
      writeFileSync(notePath, draft)
      saves.fire({ uri: note })
      git(['add', '--', noteName])
      await expectResult(allAdded, 2)
      git(['commit', '--quiet', '-m', 'initial'])
      await expectResult([], 2)

      writeFileSync(notePath, furtherEdit)
      service.updateDocumentContent(note, furtherEdit, 3)
      saves.fire({ uri: note })
      const changed = (layer: 'unstaged' | 'staged') => [
        { line: 1, bar: modified(layer) }, { line: 2, deletedBottom: { layer, deletedCount: 1 } },
      ]
      await expectResult(changed('unstaged'), 3)
      git(['add', '--', noteName])
      await expectResult(changed('staged'), 3)
      git(['reset', '--quiet', 'HEAD', '--', noteName])
      await expectResult(changed('unstaged'), 3)

      git(['rm', '--quiet', '--cached', '--', noteName])
      await expectResult([
        { line: 1, bar: { layer: 'unstaged', kind: 'added' }, deletedTop: { layer: 'staged', deletedCount: 3 } },
        { line: 2, bar: { layer: 'unstaged', kind: 'added' } },
      ], 3)

      const ignored = fileUri(join(root, '未纳管.md'))
      writeFileSync(join(root, '.gitignore'), '未纳管.md\n')
      writeFileSync(ignored.fsPath, 'ignored\n')
      expect(await read(ignored)).toMatchObject({ status: 'ignored', headText: null, indexText: null })
      const quiet = sink()
      service.watch(snapshot('ignored\n', 1, ignored), 'ignored', quiet)
      await vi.waitFor(() => expect(quiet.mock.calls[0]?.[0].result).toEqual([]), { timeout: 4000 })
      expect(await read(fileUri(join(sandbox, 'outside.md')))).toMatchObject({ status: 'non-repo', repositoryRoot: null })
    } finally {
      service.dispose()
    }
  }, 30_000)

  it('Git 扩展未激活时不主动激活，已激活但未纳管时仍由 CLI 读取非 ASCII 路径', async () => {
    const name = '预览 [二].md'
    const note = fileUri(join(root, name), 'vscode-remote')
    writeFileSync(note.fsPath, '中文\n')
    git(['add', '--', name])
    const activate = vi.fn()
    const getAPI = vi.fn()
    vscode.extensions.getExtension.mockReturnValue({ isActive: false, exports: undefined, activate })
    expect(await read(note)).toMatchObject({ status: 'tracked', headText: null, indexText: '中文\n' })
    expect(activate).not.toHaveBeenCalled()
    expect(getAPI).not.toHaveBeenCalled()

    const open = event<{ rootUri: Uri }>()
    const close = event<{ rootUri: Uri }>()
    const getRepository = vi.fn(() => null)
    getAPI.mockReturnValue({ getRepository, onDidOpenRepository: open.subscribe, onDidCloseRepository: close.subscribe })
    vscode.extensions.getExtension.mockReturnValue({ isActive: true, exports: { enabled: true, getAPI } })
    expect(await read(note)).toMatchObject({ status: 'tracked', indexText: '中文\n' })
    expect(getRepository).toHaveBeenCalledExactlyOnceWith(note)
    expect(open.size).toBe(0)
    expect(close.size).toBe(0)
  })

  it('CLI 观察中的文档在仓库纳管后切回内置 API，关闭仓库时恢复 CLI', async () => {
    const note = fileUri(join(root, 'note.md'))
    writeFileSync(note.fsPath, 'work\n')
    const open = event<{ rootUri: Uri }>()
    const close = event<{ rootUri: Uri }>()
    const change = event<void>()
    const repo = {
      rootUri: fileUri(root), state: { onDidChange: change.subscribe, mergeChanges: [] },
      show: vi.fn(async () => 'base\n'),
    }
    let managed = false
    vscode.extensions.getExtension.mockReturnValue({
      isActive: true, exports: { enabled: true, getAPI: () => ({
        getRepository: () => managed ? repo : null,
        onDidOpenRepository: open.subscribe, onDidCloseRepository: close.subscribe,
      }) },
    })
    const service = new GitGutterService(createGitBaselinePort(), { enabled: true, debounceMs: 25 })
    const push = sink()
    try {
      service.watch(snapshot('work\n', 1, note), 'live', push)
      await vi.waitFor(() => expect(push.mock.calls.at(-1)?.[0].result).toEqual([]), { timeout: 4000 })
      expect(repo.show).not.toHaveBeenCalled()

      managed = true
      open.fire(repo)
      await vi.waitFor(() => expect(push.mock.calls.at(-1)?.[0].result).toEqual([
        { line: 1, bar: modified('unstaged') },
      ]), { timeout: 4000 })
      expect(change.size).toBe(1)

      managed = false
      close.fire(repo)
      await vi.waitFor(() => expect(push.mock.calls.at(-1)?.[0].result).toEqual([]), { timeout: 4000 })
      expect(change.size).toBe(0)
    } finally {
      service.dispose()
    }
  })

  it('监听 linked worktree 的 Index 和分支引用，而不只查工作目录的 .git', async () => {
    writeFileSync(join(root, 'note.md'), 'base\n')
    git(['add', '--', 'note.md'])
    git(['commit', '--quiet', '-m', 'initial'])
    const linked = join(sandbox, 'linked')
    git(['worktree', 'add', '--quiet', '-b', 'test/linked', linked])
    const note = fileUri(join(linked, 'note.md'))
    const push = sink()
    const service = new GitGutterService(createGitBaselinePort(), { enabled: true, debounceMs: 25 })
    try {
      service.watch(snapshot('base\n', 1, note), 'linked', push)
      await vi.waitFor(() => expect(push.mock.calls.at(-1)?.[0].result).toEqual([]), { timeout: 4000 })
      writeFileSync(note.fsPath, 'new\n')
      service.updateDocumentContent(note, 'new\n', 2)
      git(['add', '--', 'note.md'], linked)
      await vi.waitFor(() => expect(push.mock.calls.at(-1)?.[0].result).toEqual([
        { line: 1, bar: modified('staged') },
      ]), { timeout: 4000 })
      git(['commit', '--quiet', '-m', 'linked change'], linked)
      await vi.waitFor(() => expect(push.mock.calls.at(-1)?.[0].result).toEqual([]), { timeout: 4000 })
    } finally {
      service.dispose()
    }
  }, 15_000)
})
