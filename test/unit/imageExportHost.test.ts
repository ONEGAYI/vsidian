// 宿主图片导出纯逻辑与执行壳分支矩阵（工单 #212，review-loops 轮 1 补）：
// 文件名清洗 / 载荷校验 / 保存过滤器纯函数直驱；runImageExport 经 vscode
// 替身覆盖全部失败分支（invalid / 非 workspace / not-found / 目录型 /
// 超限 / read-failed / cancelled / 成功）——图表导出的 validate 与执行壳
// 分层先例在此补齐图片侧（此前零覆盖）。
// @vitest-environment node
import { link, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { URI } from 'vscode-uri'

const { statMock, readFileMock, writeFileMock, showSaveDialogMock, errorMessageMock } = vi.hoisted(() => ({
  statMock: vi.fn(),
  readFileMock: vi.fn(),
  writeFileMock: vi.fn(),
  showSaveDialogMock: vi.fn(),
  errorMessageMock: vi.fn(),
}))

vi.mock('vscode', async () => {
  const { URI, Utils } = await import('vscode-uri')
  return {
    Uri: {
      file: (p: string) => ({ scheme: 'file', fsPath: p, path: p.replace(/\\/g, '/') }),
      parse: URI.parse,
      joinPath: Utils.joinPath,
    },
    workspace: {
      fs: { stat: statMock, readFile: readFileMock, writeFile: writeFileMock },
    },
    window: {
      showSaveDialog: showSaveDialogMock,
      showErrorMessage: errorMessageMock,
    },
    FileType: { File: 1, Directory: 2 },
  }
})

import {
  IMAGE_EXPORT_LIMITS,
  imageExportFilters,
  runImageExport,
  sanitizeImageExportFileName,
  validateImageExportPayload,
} from '../../src/host/imageExportHost'

const LINK_CTX = { docDir: 'D:/ws/notes', rootDir: 'D:/ws', isWindowsHost: false }
const DOC_URI = 'file:///d%3A/ws/notes/img.md'
const PAYLOAD = {
  kind: 'image.export', sessionId: 's1', docUri: DOC_URI,
  src: 'assets/pic a.png', fileName: 'pic a.png', reqId: 1,
} as const
type Outcome = { ok: boolean; reason?: string }

async function run(
  payload: unknown = PAYLOAD,
  resolveFile?: (id: string) => Promise<string | undefined>,
  dir?: string,
): Promise<Outcome> {
  const outcomes: Outcome[] = []
  await runImageExport(
    payload as never,
    dir ? { docDir: dir, rootDir: dir, isWindowsHost: process.platform === 'win32' } : LINK_CTX,
    dir ? URI.file(join(dir, 'note.md')).toString() : DOC_URI,
    (o) => {
      outcomes.push(o)
    },
    resolveFile,
  )
  expect(outcomes).toHaveLength(1)
  return outcomes[0]!
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('sanitizeImageExportFileName', () => {
  it('剥 Windows 非法字符与控制字符', () => {
    expect(sanitizeImageExportFileName('a:b*c?.png')).toBe('abc.png')
    expect(sanitizeImageExportFileName('a\u0000b.png')).toBe('ab.png')
  })
  it('空与纯点段回退默认名（.. 不再让预填退化为父目录）', () => {
    expect(sanitizeImageExportFileName('')).toBe('image.png')
    expect(sanitizeImageExportFileName('.')).toBe('image.png')
    expect(sanitizeImageExportFileName('..')).toBe('image.png')
    expect(sanitizeImageExportFileName('...')).toBe('image.png')
  })
  it('超长回退默认名（限长与粘贴 fileNameHint 同源）', () => {
    expect(sanitizeImageExportFileName(`${'a'.repeat(256)}.png`)).toBe('image.png')
    // 恰好 255 字符的名字不回退（限长边界）
    expect(sanitizeImageExportFileName(`${'a'.repeat(251)}.png`)).not.toBe('image.png')
    expect(IMAGE_EXPORT_LIMITS.fileNameMaxChars).toBe(255)
  })
})

describe('validateImageExportPayload', () => {
  it('缺字段 / 空 src / 超长 fileName 拒绝；合法通过', () => {
    expect(validateImageExportPayload(PAYLOAD)).toBe(true)
    expect(validateImageExportPayload({ ...PAYLOAD, src: '' })).toBe(false)
    expect(validateImageExportPayload({ ...PAYLOAD, fileName: '' })).toBe(false)
    expect(validateImageExportPayload({ ...PAYLOAD, fileName: 'a'.repeat(256) })).toBe(false)
    expect(validateImageExportPayload({ src: 'a.png' } as never)).toBe(false)
  })
})

describe('imageExportFilters', () => {
  it('png/svg 已知扩展名给过滤器，其余不限类型', () => {
    expect(Object.keys(imageExportFilters('a.png'))).toHaveLength(1)
    expect(Object.keys(imageExportFilters('a.svg'))).toHaveLength(1)
    expect(imageExportFilters('a.gif')).toEqual({})
    expect(imageExportFilters('noext')).toEqual({})
  })
})

describe('runImageExport 分支矩阵', () => {
  it.each([
    ['正文', 'photo.v1.png', 'photo.v1-1.png'],
    ['文件栏', 'photo.v1.png', 'photo.v1-1.png'],
    ['正文', `${'a'.repeat(251)}.svg`, 'image-1.svg'],
  ])('%s 同目录另存默认避开原图、保留扩展名和过滤器', async (entry, fileName, copyName) => {
    const dir = join(tmpdir(), 'vsidian-export-default')
    statMock.mockResolvedValue({ type: 1, size: 1 })
    readFileMock.mockResolvedValue(Uint8Array.of(1))
    showSaveDialogMock.mockResolvedValue(undefined)
    const msg = { ...PAYLOAD, src: fileName, fileName, ...(entry === '文件栏' ? { workspaceFileId: 'picture-row' } : {}) }
    expect(await run(msg, async () => join(dir, fileName), dir)).toEqual({ ok: false, reason: 'cancelled' })
    const dialog = showSaveDialogMock.mock.calls[0]![0]
    expect(dialog.defaultUri.fsPath).toBe(URI.file(join(dir, copyName)).fsPath)
    expect(dialog.filters).toEqual(imageExportFilters(fileName))
  })

  it('不同文件系统提供者即使路径同名也按所选 URI 另存', async () => {
    const original = 'D:/ws/notes/pic.png'
    const target = { scheme: 'vscode-remote', authority: 'ssh-remote+other', fsPath: original }
    const bytes = Uint8Array.of(1, 2)
    statMock.mockResolvedValue({ type: 1, size: bytes.length })
    readFileMock.mockResolvedValue(bytes)
    showSaveDialogMock.mockResolvedValue(target)
    expect(await run({ ...PAYLOAD, workspaceFileId: 'picture-row' }, async () => original)).toEqual({ ok: true })
    expect(writeFileMock).toHaveBeenCalledExactlyOnceWith(target, bytes)
  })

  it.each(['photo.png', 'alias.png'])('正文另存选中 %s 时不能把对话框打开前的旧字节写回原图', async name => {
    const dir = await mkdtemp(join(tmpdir(), 'vsidian-image-export-'))
    const original = join(dir, 'photo.png')
    try {
      await writeFile(original, 'v1')
      if (name !== 'photo.png') await link(original, join(dir, name))
      statMock.mockResolvedValue({ type: 1, size: 2 })
      readFileMock.mockImplementationOnce(uri => readFile(uri.fsPath))
      showSaveDialogMock.mockImplementationOnce(async () => {
        await writeFile(original, 'v2')
        return URI.file(join(dir, name))
      })
      const outcome = await run({ ...PAYLOAD, src: 'photo.png', fileName: 'photo.png' }, undefined, dir)
      expect(await readFile(original, 'utf8')).toBe('v2')
      expect(writeFileMock).not.toHaveBeenCalled()
      expect(outcome).toEqual({ ok: false, reason: 'invalid' })
      expect(errorMessageMock).toHaveBeenCalledTimes(1)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  it('以文件栏条目定位本地原图，而不是使用 HTTPS 显示 URL', async () => {
    const original = 'D:/other/image #.png'
    const copy = { scheme: 'file', fsPath: 'D:/copy.png' }
    const bytes = Uint8Array.of(1, 2, 3)
    const resolve = vi.fn().mockResolvedValue(original)
    statMock.mockResolvedValue({ type: 1, size: bytes.length })
    readFileMock.mockResolvedValue(bytes)
    showSaveDialogMock.mockResolvedValue(copy)
    const msg = { ...PAYLOAD, workspaceFileId: 'picture-row', src: 'https://local-resource.example/display.png' }
    expect(await run(msg, resolve)).toEqual({ ok: true })
    expect(resolve).toHaveBeenCalledWith('picture-row')
    expect(readFileMock).toHaveBeenCalledWith(expect.objectContaining({ fsPath: original }))
    expect(showSaveDialogMock.mock.calls[0]![0].defaultUri.path).toMatch(/image #\.png$/)
    expect(writeFileMock).toHaveBeenCalledExactlyOnceWith(copy, bytes)
    writeFileMock.mockClear()
    showSaveDialogMock.mockResolvedValue({ scheme: 'file', fsPath: original })
    expect(await run(msg, resolve)).toEqual({ ok: false, reason: 'invalid' })
    expect(writeFileMock).not.toHaveBeenCalled()
  })

  it('失效或非图片条目不能用显示 URL 回退导出', async () => {
    const msg = { ...PAYLOAD, workspaceFileId: 'missing-row' }
    expect(await run(msg, async () => undefined)).toEqual({ ok: false, reason: 'not-found' })
    expect(await run(msg, async () => '/notes/not-image.md')).toEqual({ ok: false, reason: 'not-found' })
    expect(readFileMock).not.toHaveBeenCalled()
    expect(showSaveDialogMock).not.toHaveBeenCalled()
  })

  it('非法载荷 → invalid', async () => {
    expect(await run({ src: '', fileName: 'x.png', reqId: 1 })).toEqual({ ok: false, reason: 'invalid' })
    expect(errorMessageMock).toHaveBeenCalledTimes(1)
  })

  it('外链图源 → invalid（webview 已禁用，防御旧 webview）', async () => {
    expect(await run({ ...PAYLOAD, src: 'https://example.com/a.png', fileName: 'a.png', reqId: 1 }))
      .toEqual({ ok: false, reason: 'invalid' })
    expect(errorMessageMock).toHaveBeenCalledTimes(1)
  })

  it('目标不存在（stat 抛错）→ not-found', async () => {
    statMock.mockRejectedValue(new Error('FileNotFound'))
    expect(await run()).toEqual({ ok: false, reason: 'not-found' })
    expect(errorMessageMock).toHaveBeenCalledTimes(1)
  })

  it('目录型目标（stat 非 File）→ not-found', async () => {
    statMock.mockResolvedValue({ type: 2, size: 10 })
    expect(await run()).toEqual({ ok: false, reason: 'not-found' })
  })

  it('超 64MB → not-found', async () => {
    statMock.mockResolvedValue({ type: 1, size: 64 * 1024 * 1024 + 1 })
    expect(await run()).toEqual({ ok: false, reason: 'not-found' })
  })

  it('stat 成功但读字节失败 → read-failed（与 not-found 区分的协议承诺）', async () => {
    statMock.mockResolvedValue({ type: 1, size: 100 })
    readFileMock.mockRejectedValue(new Error('EACCES'))
    expect(await run()).toEqual({ ok: false, reason: 'read-failed' })
  })

  it('对话框取消 → cancelled（无通知）', async () => {
    statMock.mockResolvedValue({ type: 1, size: 100 })
    readFileMock.mockResolvedValue(new Uint8Array([1, 2, 3]))
    showSaveDialogMock.mockResolvedValue(undefined)
    expect(await run()).toEqual({ ok: false, reason: 'cancelled' })
    expect(writeFileMock).not.toHaveBeenCalled()
  })

  it('成功：字节原样写盘、对话框预填文档目录', async () => {
    const bytes = new Uint8Array([1, 2, 3])
    statMock.mockResolvedValue({ type: 1, size: 100 })
    readFileMock.mockResolvedValue(bytes)
    showSaveDialogMock.mockResolvedValue(URI.file('D:/out/pic a.png'))
    expect(await run()).toEqual({ ok: true })
    expect(writeFileMock).toHaveBeenCalledTimes(1)
    expect(writeFileMock.mock.calls[0]![1]).toBe(bytes)
    const dialogArg = showSaveDialogMock.mock.calls[0]![0]
    expect(dialogArg.defaultUri.path).toContain('/notes/pic a.png')
  })

  it('写盘失败 → writeFailed', async () => {
    statMock.mockResolvedValue({ type: 1, size: 100 })
    readFileMock.mockResolvedValue(new Uint8Array([1]))
    showSaveDialogMock.mockResolvedValue(URI.file('D:/out/x.png'))
    writeFileMock.mockRejectedValue(new Error('EPERM'))
    expect(await run()).toEqual({ ok: false, reason: 'writeFailed' })
  })

  it('docUri 无目录（根路径）时 defaultUri 退为文件名本身（防御分支）', async () => {
    statMock.mockResolvedValue({ type: 1, size: 100 })
    readFileMock.mockResolvedValue(new Uint8Array([1]))
    writeFileMock.mockResolvedValue(undefined)
    showSaveDialogMock.mockResolvedValue(URI.file('D:/out/x.png'))
    const outcomes: Outcome[] = []
    await runImageExport(PAYLOAD, LINK_CTX as never, 'file:///img.md', (o) => {
      outcomes.push(o)
    })
    expect(outcomes).toEqual([{ ok: true }])
    expect(showSaveDialogMock.mock.calls[0]![0].defaultUri.path).toBe('pic a.png')
  })

  it('含 %XX 字面文件名不再被二次解码（与 image.request 同口径）', async () => {
    // 磁盘真名 a%20b.png（字面百分号）在显示链路的身份是 a%2520b.png
    // （webview 解码一次；classify 内部再容错解码得真名）。导出通道若
    // 多 decode 一次（修复前）会定位到 a b.png——错文件或 not-found
    statMock.mockResolvedValue({ type: 1, size: 100 })
    readFileMock.mockResolvedValue(new Uint8Array([9]))
    showSaveDialogMock.mockResolvedValue(URI.file('D:/o/x'))
    await run({ ...PAYLOAD, src: 'assets/a%2520b.png', fileName: 'a%20b.png' })
    const arg = statMock.mock.calls[0]![0] as { fsPath: string }
    expect(arg.fsPath.endsWith('a%20b.png')).toBe(true)
  })
})
