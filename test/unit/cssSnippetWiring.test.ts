// #128：宿主可能只投递片段目录本身的事件，不逐个投递被删除的 .css。
import { dirname, resolve } from 'node:path'
import { expect, it, vi } from 'vitest'
import { createSnippetFsPort } from '../../src/host/cssSnippetWiring'
import { CssSnippetService } from '../../src/host/cssSnippetService'

type Uri = { fsPath: string }
type Listener = (uri: Uri) => void
type Watcher = {
  pattern: { baseUri: Uri; pattern: string }
  create?: Listener
  remove?: Listener
}
const watchers = vi.hoisted(() => new Set<Watcher>())

vi.mock('vscode', () => ({
  Uri: { file: (fsPath: string) => ({ fsPath }) },
  RelativePattern: class {
    constructor(readonly baseUri: Uri, readonly pattern: string) {}
  },
  workspace: {
    createFileSystemWatcher(pattern: Watcher['pattern']) {
      const watcher: Watcher = { pattern }
      watchers.add(watcher)
      return {
        onDidChange: () => ({ dispose() {} }),
        onDidCreate: (fn: Listener) => { watcher.create = fn; return { dispose() { delete watcher.create } } },
        onDidDelete: (fn: Listener) => { watcher.remove = fn; return { dispose() { delete watcher.remove } } },
        dispose: () => watchers.delete(watcher),
      }
    },
  },
}))

const root = resolve('notes', '样式 [test]')
const find = (path: string) => [...watchers].find(w => w.pattern.baseUri.fsPath === path)

it('仅有目录删除和重建时仍收到通知，忽略同级目录，重挂子监听并成对释放', () => {
  const changed = vi.fn()
  const dispose = createSnippetFsPort().watchDirectory(root, changed)
  try {
    const parent = find(dirname(root))
    const files = find(root)
    expect(files?.pattern.pattern).toBe('**/*.css')
    expect(parent?.pattern.pattern).toBe('*')
    parent!.remove!({ fsPath: root + '-other' })
    parent!.create!({ fsPath: root + '-other' })
    expect(changed).not.toHaveBeenCalled()
    parent!.remove!({ fsPath: root })
    parent!.create!({ fsPath: root })
    expect(changed.mock.calls).toEqual([[root], [root]])
    expect(watchers.has(files!)).toBe(false)
    const css = resolve(root, 'keep.css')
    find(root)!.create!({ fsPath: css })
    expect(changed).toHaveBeenLastCalledWith(css)
  } finally {
    dispose()
  }
  expect(watchers.size).toBe(0)
})

it('整目录消失保留清单和版本，恢复同名文件也要刷新样式 URL', async () => {
  vi.useFakeTimers()
  let exists = true
  const service = new CssSnippetService({ get: () => undefined, update: async () => {} }, {
    ...createSnippetFsPort(),
    listCssFiles: async () => exists ? ['keep.css'] : null,
    realpath: async path => path,
    readFileText: async () => '',
  })
  try {
    await service.setDirectory(root)
    await service.setEnabled('keep.css', true)
    const before = service.getState()
    const links = service.getLinkItems()
    expect(links).toHaveLength(1)
    exists = false
    service.notifyFsEvent(root)
    await vi.runAllTimersAsync()
    expect(service.getState()).toEqual({ ...before, readError: true })
    expect(service.getLinkItems()).toEqual(links)
    exists = true
    service.notifyFsEvent(root)
    await vi.runAllTimersAsync()
    expect(service.getState()).toMatchObject({ entries: before.entries, readError: false })
    expect(service.getLinkItems()[0].v).toBeGreaterThan(links[0].v)
  } finally {
    service.dispose()
    vi.useRealTimers()
  }
})
