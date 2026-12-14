// 宿主侧样式契约 JSON 导出契约（#145）：文件名形态、默认目录回退链
// （上次目录 > Downloads > 家目录）与导出 JSON 缩进美化/兜底写盘。
import { describe, expect, it, vi } from 'vitest'

const fsMock = vi.hoisted(() => ({
  readFile: vi.fn(),
  writeFile: vi.fn(),
}))
const windowMock = vi.hoisted(() => ({
  showSaveDialog: vi.fn(),
  showErrorMessage: vi.fn(),
  showInformationMessage: vi.fn(),
}))

vi.mock('vscode', () => ({
  Uri: {
    file: (fsPath: string) => ({ fsPath }),
    joinPath: (base: { fsPath: string }, ...segments: string[]) => ({
      fsPath: [base.fsPath, ...segments].join('/'),
    }),
  },
  workspace: { fs: fsMock },
  window: windowMock,
}))

import {
  STYLE_REFERENCE_JSON_RELATIVE,
  resolveStyleReferenceExportDefaultDir,
  styleReferenceExportFileName,
} from '../../src/host/styleReferenceExportPlan'
import {
  formatStyleReferenceExportBytes,
  runStyleReferenceExport,
} from '../../src/host/styleReferenceExport'

describe('styleReferenceExport 纯函数（#145）', () => {
  it('导出文件名携带扩展版本', () => {
    expect(styleReferenceExportFileName('0.4.0')).toBe('vsidian-style-reference-0.4.0.json')
    expect(styleReferenceExportFileName('1.23.4')).toBe('vsidian-style-reference-1.23.4.json')
  })

  it('契约 JSON 相对路径指向随 VSIX 分发的生成资产', () => {
    const parts = STYLE_REFERENCE_JSON_RELATIVE.replace(/\\/g, '/').split('/')
    expect(parts).toEqual(['media', 'style-reference', 'style-reference.json'])
  })

  it('默认目录回退链：上次目录 > Downloads（存在时）> 家目录', () => {
    expect(resolveStyleReferenceExportDefaultDir('/tmp/last', '/home/suian', '/home/suian/Downloads', true)).toBe('/tmp/last')
    expect(resolveStyleReferenceExportDefaultDir(undefined, '/home/suian', '/home/suian/Downloads', true)).toBe('/home/suian/Downloads')
    expect(resolveStyleReferenceExportDefaultDir(undefined, '/home/suian', '/home/suian/Downloads', false)).toBe('/home/suian')
    expect(resolveStyleReferenceExportDefaultDir('', '/home/suian', '/home/suian/Downloads', true)).toBe('/home/suian/Downloads')
  })

  it('formatStyleReferenceExportBytes：紧凑 JSON 美化为 2 空格缩进，非法 JSON 原样兜底', () => {
    const compact = Buffer.from('{"meta":{"schemaVersion":1},"entries":[{"id":"a"}]}\n', 'utf8')
    const formatted = Buffer.from(formatStyleReferenceExportBytes(compact)).toString('utf8')
    expect(formatted).toBe(
      '{\n  "meta": {\n    "schemaVersion": 1\n  },\n  "entries": [\n    {\n      "id": "a"\n    }\n  ]\n}\n',
    )

    const malformed = Buffer.from('{not valid json', 'utf8')
    expect(formatStyleReferenceExportBytes(malformed)).toBe(malformed)
  })

  it('runStyleReferenceExport 落盘时自动美化随包紧凑 JSON', async () => {
    fsMock.readFile.mockReset()
    fsMock.writeFile.mockReset()
    windowMock.showSaveDialog.mockReset()
    windowMock.showInformationMessage.mockReset()

    const compact = Buffer.from('{"meta":{"vsidianVersion":"1.0.0"},"entries":[]}\n', 'utf8')
    fsMock.readFile.mockResolvedValue(compact)
    windowMock.showSaveDialog.mockResolvedValue({ fsPath: '/tmp/out/ref.json' })
    fsMock.writeFile.mockResolvedValue(undefined)

    const update = vi.fn().mockResolvedValue(undefined)
    await runStyleReferenceExport({
      extension: { packageJSON: { version: '1.0.0' } },
      asAbsolutePath: (rel: string) => `/ext/${rel}`,
      globalState: { get: () => '/tmp/out', update },
    } as never)

    expect(fsMock.writeFile).toHaveBeenCalledTimes(1)
    const written = Buffer.from(fsMock.writeFile.mock.calls[0][1] as Uint8Array).toString('utf8')
    expect(written).toBe('{\n  "meta": {\n    "vsidianVersion": "1.0.0"\n  },\n  "entries": []\n}\n')
    expect(update).toHaveBeenCalledWith('vsidian.styleRefExport.dir', '/tmp/out')
  })
})
