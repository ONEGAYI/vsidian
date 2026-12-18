import { beforeEach, expect, it, vi } from 'vitest'

const { files, writeFile, stat, createDirectory, applyEdit } = vi.hoisted(() => ({
  files: new Map<string, string>(),
  writeFile: vi.fn(),
  stat: vi.fn(),
  createDirectory: vi.fn(),
  applyEdit: vi.fn(),
}))

type Creation = { path: string; contents: Uint8Array; overwrite: boolean }

vi.mock('vscode', () => {
  const uri = (path: string): object => ({ path, with: ({ path: next }: { path: string }) => uri(next), toString: () => `file://${path}` })
  return {
    Uri: { file: uri, joinPath: (base: { path: string }, name: string) => uri(`${base.path}/${name}`) },
    WorkspaceEdit: class {
      creations: Creation[] = []
      createFile({ path }: { path: string }, options: Omit<Creation, 'path'>) {
        this.creations.push({ path, ...options })
      }
    },
    workspace: { applyEdit, fs: { stat, writeFile, createDirectory } },
    window: { showErrorMessage: vi.fn(), showWarningMessage: vi.fn() },
  }
})

import * as vscode from 'vscode'
import { runImagePaste, type ImagePasteOutcome } from '../../src/host/imagePasteHost'

beforeEach(() => {
  files.clear()
  vi.clearAllMocks()
  createDirectory.mockResolvedValue(undefined)
  writeFile.mockImplementation(async ({ path }: { path: string }, bytes: Uint8Array) => {
    files.set(path, Buffer.from(bytes).toString())
  })
  stat.mockImplementation(async ({ path }: { path: string }) => {
    if (!files.has(path)) throw Object.assign(new Error('missing'), { code: 'FileNotFound' })
    return { type: 1 }
  })
  applyEdit.mockImplementation(async ({ creations }: { creations: Creation[] }) => {
    for (const { path, contents, overwrite } of creations) {
      if (!overwrite && files.has(path)) return false
      files.set(path, Buffer.from(contents).toString())
    }
    return true
  })
})

it('以不覆盖的原生创建操作一次提交完整图片，不再直接写盘', async () => {
  const bytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0xff])
  const report = vi.fn()
  await runImagePaste({
    kind: 'image.paste', sessionId: 'panel', docUri: 'file:///notes/a.md', reqId: 1,
    mime: 'image/png', dataBase64: bytes.toString('base64'), fileNameHint: 'photo.png',
  }, { settings: {}, docUri: vscode.Uri.file('/notes/a.md'), workspaceRootPath: '/notes' }, report)
  expect(applyEdit).toHaveBeenCalledTimes(1)
  expect(applyEdit.mock.calls[0]![0].creations).toEqual([
    { path: '/notes/photo.png', contents: bytes, overwrite: false },
  ])
  expect(writeFile).not.toHaveBeenCalled()
  expect(report).toHaveBeenCalledWith({ ok: true, markdown: '![photo](photo.png)' })
})

it.each([
  ['same-dir', 'photo.png'],
  ['workspace-root', 'photo.png'],
  ['relative-to-file', 'assets/photo.png'],
] as const)('无所属工作区的单文件按 %s 直接写盘并插入相对引用', async (mode, relative) => {
  const report = vi.fn()
  await runImagePaste({
    kind: 'image.paste', sessionId: 'panel', docUri: 'file:///notes/a.md', reqId: 1,
    mime: 'image/png', dataBase64: Buffer.from('png').toString('base64'), fileNameHint: 'photo.png',
  }, {
    settings: { 'image.pasteLocation': mode, 'image.pasteSubpath': 'assets' },
    docUri: vscode.Uri.file('/notes/a.md'), workspaceRootPath: null,
  }, report)
  expect(applyEdit).not.toHaveBeenCalled()
  expect([...files]).toEqual([[`/notes/${relative}`, 'png']])
  expect(vscode.window.showWarningMessage).toHaveBeenCalledTimes(mode === 'workspace-root' ? 1 : 0)
  expect(report).toHaveBeenCalledWith({ ok: true, markdown: `![photo](${relative})` })
})

it('R01 同一目录跨面板并发粘贴同名图片，编号分配与写入不覆盖前一笔', async () => {
  const outcomes: ImagePasteOutcome[] = []
  await Promise.all(['first', 'second'].map((value, index) => runImagePaste({
    kind: 'image.paste', sessionId: `panel-${index}`, docUri: `file:///notes/${index}.md`, reqId: 1,
    mime: 'image/png', dataBase64: Buffer.from(value).toString('base64'), fileNameHint: 'photo.png',
  }, {
    settings: {}, docUri: vscode.Uri.file(`/notes/${index}.md`), workspaceRootPath: '/notes',
  }, (outcome) => outcomes.push(outcome))))
  expect([...files]).toEqual([['/notes/photo.png', 'first'], ['/notes/photo-1.png', 'second']])
  expect(outcomes).toEqual([
    { ok: true, markdown: '![photo](photo.png)' },
    { ok: true, markdown: '![photo-1](photo-1.png)' },
  ])
})

it.each(['拒绝', '抛错'])('R01 原生创建%s时不插入引用，仍释放目录队列供下一笔保存', async (failure) => {
  if (failure === '拒绝') applyEdit.mockResolvedValueOnce(false)
  else applyEdit.mockRejectedValueOnce(new Error('create failed'))
  const outcomes: ImagePasteOutcome[] = []
  const payload = { kind: 'image.paste' as const, sessionId: 'panel', docUri: 'file:///notes/a.md', reqId: 1,
    mime: 'image/png', dataBase64: Buffer.from('kept').toString('base64'), fileNameHint: 'photo.png' }
  const options = { settings: {}, docUri: vscode.Uri.file('/notes/a.md'), workspaceRootPath: '/notes' }
  await Promise.all([
    runImagePaste(payload, options, (outcome) => outcomes.push(outcome)),
    runImagePaste({ ...payload, reqId: 2 }, options, (outcome) => outcomes.push(outcome)),
  ])
  expect(outcomes).toEqual([{ ok: false, reason: 'write-failed' }, { ok: true, markdown: '![photo](photo.png)' }])
  expect([...files]).toEqual([['/notes/photo.png', 'kept']])
})
