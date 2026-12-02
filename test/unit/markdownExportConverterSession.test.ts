import { dirname, join, relative, resolve, sep } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DiagramSessionContext } from '../../vendor/obsidian-export/cli-ts/dist/contracts'
import type { AddonExportConverterDeclaration } from '../../src/shared/addonExportApi'
import { t } from '../../src/shared/i18n'
import { installHostLocale } from '../../src/shared/locales'
import { AddonExportConverterService } from '../../src/host/addons/addonExportConverters'
import { createHostDiagramSessionFactory } from '../../src/host/markdownExport/converterSession'

const vaultRoot = resolve('fixture-vault')
const startAt = join(vaultRoot, 'in')
const destination = resolve('fixture-output')
const board = join(startAt, 'Board.excalidraw.md')
const boardCompanions = ['Board.excalidraw.svg', 'Board.excalidraw.png'].map(name => join(startAt, name))
const frontmatterBoard = join(startAt, 'Plain.md')
const custom = join(startAt, 'Custom.model')
const note = join(startAt, 'Note.md')
const outside = join(vaultRoot, 'inside-other', 'Other.excalidraw')
const noteDestination = join(destination, 'Note.md')
const scene = '{"elements":[]}'
const png = new Uint8Array([137, 80, 78, 71])
const svg = new TextEncoder().encode('<svg/>')
const drawingConversionOff = 'Embedded drawing conversion is off: "in/Board.excalidraw.md".'
const displayTextFallback = 'Embeds and wikilinks keep display text only, without a link.'

beforeEach(() => installHostLocale('en'))

function fixture({ singleFile = false, convertEmbeddedDrawings = true, renderMermaid = true,
  diagramFormat = 'svg', files = [board, frontmatterBoard, custom, note, outside] }:
  { singleFile?: boolean; convertEmbeddedDrawings?: boolean; renderMermaid?: boolean; diagramFormat?: 'svg' | 'png'; files?: string[] } = {}) {
  const controller = new AbortController()
  const converters = new AddonExportConverterService()
  const emit = vi.fn<NonNullable<DiagramSessionContext['emit']>>()
  const warn = vi.fn<DiagramSessionContext['warn']>()
  const readFileText = vi.fn(async (file: string) => file === frontmatterBoard ? '---\nexcalidraw-plugin: parsed\n---\n' + scene : file === custom ? 'model content' : scene)
  const writeBytes = vi.fn(async (_file: string, _bytes: Uint8Array) => {})
  const resolveTheme = vi.fn(() => 'dark' as const)
  const assetFilename = vi.fn<DiagramSessionContext['assetFilename']>((stem, converterId, language, _text, format) =>
    [stem, converterId, language, format].join('.'))
  const factory = createHostDiagramSessionFactory({
    converters, settings: { convertEmbeddedDrawings, renderMermaid, diagramFormat, diagramTheme: 'follow' },
    resolveTheme, vaultRoot, readFileText, writeBytes, reportAddonFault: vi.fn(),
  })
  const context: DiagramSessionContext = {
    files, startAt, destination, format: diagramFormat, singleFile, signal: controller.signal,
    warn, emit, scanFences: () => [], isExcalidrawPath: file => /\.excalidraw(?:\.md)?$/.test(file),
    markdownHasExcalidrawFrontmatter: text => text.includes('excalidraw-plugin:'),
    assetFilename,
    imageUrl: (file, note) => relative(dirname(note), file).split(sep).join('/'),
  }
  return { start: () => factory(context), converters, controller, emit, warn, readFileText, writeBytes, resolveTheme, assetFilename }
}

function embedConverter() {
  const dispose = vi.fn()
  const convert = vi.fn<Awaited<ReturnType<AddonExportConverterDeclaration['createSession']>>['convert']>(
    async ({ format }) => ({ ok: true, format, bytes: format === 'svg' ? svg : png }),
  )
  const createSession = vi.fn(() => ({ convert, dispose }))
  const declaration: AddonExportConverterDeclaration = {
    id: 'drawing', title: 'Drawing', kind: 'embed-file', formats: ['svg'],
    matches: target => target.detectedKind === 'excalidraw' || target.text === 'model content', createSession,
  }
  return { declaration, createSession, convert, dispose }
}

const target = (path: string) => ({ path, source: note, origin: note })
const render = { info: '  MMD extra', source: 'graph TD; A-->B' }
const paths = { source: note, destination: noteDestination }

describe('Markdown export diagram session', () => {
  it('single note identifies both Excalidraw spellings without the addon and does not render fences', async () => {
    const f = fixture({ singleFile: true, files: [board, frontmatterBoard, note, ...boardCompanions] })
    const session = await f.start()
    expect(f.readFileText).not.toHaveBeenCalled()
    for (const [file, path] of [[board, 'in/Board.excalidraw.md'], [frontmatterBoard, 'in/Plain.md']]) {
      expect(session.drawing(file)).toBeUndefined()
      expect(await session.resolveEmbeddedFile?.(target(file))).toStrictEqual({
        kind: 'degraded-link', warning: t('host.markdownExport.singleNoteEmbedDegraded', { path }),
      })
    }
    expect(await session.resolveEmbeddedFile?.(target(note))).toBeUndefined()
    expect(await session.renderFence(render, paths)).toBeUndefined()
    expect(f.writeBytes).not.toHaveBeenCalled()
    await session.close()
  })

  it('recognizes an addon-matched custom embed without opening a conversion session for a single note', async () => {
    const f = fixture({ singleFile: true })
    const m = embedConverter()
    f.converters.registerAddonConverter('test.draw', m.declaration)
    const session = await f.start()
    expect(await session.resolveEmbeddedFile?.(target(custom))).toMatchObject({ kind: 'degraded-link' })
    expect(m.createSession).not.toHaveBeenCalled()
    await session.close()
  })

  it.each([
    ['plain key', '---\nexcalidraw-plugin: parsed\n---\n', true],
    ['single-quoted key', "---\n'excalidraw-plugin': parsed\n---\n", true],
    ['double-quoted key', '---\n"excalidraw-plugin": parsed\n...\n', true],
    ['BOM, CRLF and trailing whitespace', '\ufeff--- \t\r\nexcalidraw-plugin: parsed\r\n--- \t\r\n', true],
    ['long frontmatter', '---\ndescription: ' + 'x'.repeat(10_000) + '\nexcalidraw-plugin: parsed\n---', true],
    ['nested key', '---\nparent:\n  excalidraw-plugin: parsed\n---\n', false],
    ['block scalar', '---\ndescription: |\n  excalidraw-plugin: parsed\n---\n', false],
    ['body text', '---\ntitle: Ordinary\n---\n\nexcalidraw-plugin: parsed\n', false],
    ['similar key', '---\narchived-excalidraw-plugin: parsed\n---\n', false],
    ['first-line requirement', '\n---\nexcalidraw-plugin: parsed\n---\n', false],
    ['unclosed frontmatter', '---\nexcalidraw-plugin: parsed\n', false],
    ['invalid YAML', '---\nexcalidraw-plugin: [unclosed\n---\n', false],
    ['top-level sequence', '---\n- excalidraw-plugin: parsed\n---\n', false],
  ] as const)('uses only a valid top-level Excalidraw frontmatter map entry (%s)', async (_name, text, recognized) => {
    const f = fixture({ singleFile: true })
    f.readFileText.mockResolvedValue(text)
    const session = await f.start()
    try {
      const drawing = await session.resolveEmbeddedFile?.(target(note))
      expect(drawing?.kind).toBe(recognized ? 'degraded-link' : undefined)
    } finally {
      await session.close()
    }
  })

  it('does not cover directory notes with a nested or block-text Excalidraw key', async () => {
    const f = fixture({ files: [note, frontmatterBoard] })
    f.readFileText.mockResolvedValueOnce('---\nmetadata:\n  excalidraw-plugin: parsed\n---\n# Nested')
      .mockResolvedValueOnce('---\ndesc: |\n  excalidraw-plugin: parsed\n---\n# Block text')
    const session = await f.start()
    expect(session.covers(note)).toBe(false)
    expect(session.covers(frontmatterBoard)).toBe(false)
    expect(f.writeBytes).not.toHaveBeenCalled()
    expect(f.warn).not.toHaveBeenCalled()
    await session.close()
  })

  it.each(['declared', 'legacy'] as const)('identifies candidates first and rereads only one drawing at a time for conversion (%s)', async kind => {
    const first = join(startAt, 'First.EXAMPLE.MODEL')
    const second = join(startAt, 'Second.example.model')
    const ordinary = ['media.png', 'movie.MP4', 'doc.pdf', 'payload.bin'].map(name => join(startAt, name))
    const f = fixture({ files: [first, ...ordinary, second] })
    const calls: string[] = []
    f.readFileText.mockImplementation(async file => {
      calls.push('read:' + file)
      return 'model content'
    })
    const m = embedConverter()
    m.convert.mockImplementation(async ({ target }) => {
      if (target.kind !== 'embed-file') throw new Error('Expected an embed')
      calls.push('convert:' + target.fsPath)
      return { ok: true, format: 'svg', bytes: svg }
    })
    f.converters.registerAddonConverter('test.draw', { ...m.declaration, ...(kind === 'declared' ? { extensions: ['.example.model'] } : {}) })
    const session = await f.start()
    expect(calls).toEqual(['read:' + first, 'read:' + second, 'read:' + first, 'convert:' + first, 'read:' + second, 'convert:' + second])
    expect(ordinary.some(file => session.covers(file))).toBe(false)
    await session.close()

    const single = fixture({ singleFile: true })
    single.converters.registerAddonConverter('test.draw', { ...m.declaration, ...(kind === 'declared' ? { extensions: ['.example.model'] } : {}) })
    const singleSession = await single.start()
    for (const file of ordinary) expect(await singleSession.resolveEmbeddedFile?.(target(file))).toBeUndefined()
    expect(single.readFileText).not.toHaveBeenCalled()
    await singleSession.close()
  })

  it.each(['svg', 'png', 'fallback'] as const)('writes only the converted assets (%s), sharing one addon session', async variant => {
    const f = fixture({ diagramFormat: variant === 'svg' ? 'svg' : 'png', files: [board, frontmatterBoard, custom, note, outside, ...boardCompanions] })
    const m = embedConverter()
    f.converters.registerAddonConverter('test.draw', { ...m.declaration, formats: variant === 'png' ? ['svg', 'png'] : ['svg'] })
    const session = await f.start()
    const format = variant === 'png' ? 'png' : 'svg'
    expect(f.resolveTheme).toHaveBeenCalledWith('follow')
    expect(m.createSession).toHaveBeenCalledTimes(1)
    expect(m.convert).toHaveBeenCalledTimes(3)
    expect(m.convert.mock.calls[0][0]).toMatchObject({ format, theme: 'dark', target: {
      kind: 'embed-file', fsPath: board, relPath: 'in/Board.excalidraw.md', detectedKind: 'excalidraw', text: scene,
    } })
    expect(f.writeBytes).toHaveBeenCalledWith(join(destination, 'Board.excalidraw.' + format), variant === 'png' ? png : svg, f.controller.signal)
    expect(session.assetPath(board)).toBe(join(startAt, 'Board.excalidraw.' + format))
    expect(session.drawing(custom)).toEqual({ kind: 'converted', assetPath: join(startAt, 'Custom.' + format) })
    for (const file of [board, ...boardCompanions, frontmatterBoard, custom]) {
      expect(session.covers(file)).toBe(true)
    }
    for (const companion of boardCompanions) {
      const assetPath = join(startAt, 'Board.excalidraw.' + format)
      expect(session.drawing(companion)).toEqual({ kind: 'converted', assetPath })
      expect(session.assetPath(companion)).toBe(assetPath)
    }
    expect(session.covers(note)).toBe(false)
    expect(f.emit.mock.calls.map(([event]) => event)).toEqual([1, 2, 3].map(index => ({
      type: 'diagram-render', index, total: 4, language: index === 3 ? 'model' : 'excalidraw',
    })))
    expect(f.warn).toHaveBeenCalledTimes(variant === 'fallback' ? 3 : 0)
    expect(await session.resolveEmbeddedFile?.(target(outside))).toEqual({
      kind: 'degraded-text',
      warning: 'Embedded drawing "inside-other/Other.excalidraw" is outside the export folder; embeds keep display text only, without a link.',
    })
    expect(session.covers(outside)).toBe(false)
    await session.close()
    expect(m.dispose).toHaveBeenCalledTimes(1)
  })

  it.each([
    ['disabled', drawingConversionOff, ''],
    ['missing', 'No enabled add-on can convert "in/Board.excalidraw.md".', ''],
    ['unreadable', 'Could not convert "in/Board.excalidraw.md": drawing could not be read.', 'drawing could not be read'],
    ['failed', 'Could not convert "in/Board.excalidraw.md": invalid drawing.', 'invalid drawing'],
  ] as const)('keeps only the display text when drawing conversion is %s and no companion exists', async (scenario, prefix, reason) => {
    const f = fixture({ convertEmbeddedDrawings: scenario !== 'disabled', files: [board] })
    const m = embedConverter()
    if (scenario !== 'missing') f.converters.registerAddonConverter('test.draw', m.declaration)
    if (scenario === 'unreadable') f.readFileText.mockRejectedValueOnce(new Error(reason))
    m.convert.mockResolvedValue({ ok: false, reason })
    const session = await f.start()
    const warning = `${prefix} ${displayTextFallback}`
    expect(session.drawing(board)).toStrictEqual({ kind: 'degraded-text', warning })
    expect(session.covers(board)).toBe(true)
    expect(f.writeBytes).not.toHaveBeenCalled()
    expect(f.warn).toHaveBeenCalledWith(board, warning)
    if (scenario === 'disabled') expect(m.createSession).not.toHaveBeenCalled()
    await session.close()
  })

  it.each([
    [false, '嵌入或双链引用仅保留显示文本，不生成链接。'],
    [true, '嵌入或双链引用将改指保留的伴生图「in/Board.excalidraw.svg」。'],
  ] as const)('formats the entire warning after the locale changes during a failing conversion (companion=%s)', async (hasCompanion, fallback) => {
    const f = fixture({ files: hasCompanion ? [board, ...boardCompanions] : [board] })
    const m = embedConverter()
    let entered!: () => void
    let finish!: () => void
    const started = new Promise<void>(resolve => { entered = resolve })
    const waitForFinish = new Promise<void>(resolve => { finish = resolve })
    m.convert.mockImplementationOnce(async () => {
      entered()
      await waitForFinish
      return { ok: false, reason: '图稿数据无效' }
    })
    f.converters.registerAddonConverter('test.draw', m.declaration)
    const pending = f.start()
    await started
    installHostLocale('zh-cn')
    finish()
    const session = await pending
    try {
      const warning = '无法转换嵌入图稿「in/Board.excalidraw.md」：图稿数据无效。' + fallback
      expect(f.warn).toHaveBeenCalledExactlyOnceWith(board, warning)
      expect(session.drawing(board)).toMatchObject({ warning })
    } finally {
      await session.close()
    }
  })

  it.each([
    ['svg', boardCompanions, 'Board.excalidraw.svg'],
    ['png', boardCompanions, 'Board.excalidraw.png'],
    ['svg', [join(startAt, 'Board.excalidraw.PNG')], 'Board.excalidraw.PNG'],
  ] as const)('links a retained companion with %s preferred and %s available', async (diagramFormat, companions, linkedFile) => {
    const f = fixture({ diagramFormat, files: [board, ...companions], convertEmbeddedDrawings: false })
    const session = await f.start()
    const warning = `${drawingConversionOff} Embeds and wikilinks fall back to the retained companion "in/${linkedFile}".`
    expect(session.drawing(board)).toStrictEqual({ kind: 'degraded-link', assetPath: join(startAt, linkedFile), warning })
    expect(session.covers(board)).toBe(true)
    for (const companion of companions) expect(session.covers(companion)).toBe(false)
    expect(f.writeBytes).not.toHaveBeenCalled()
    expect(f.warn).toHaveBeenCalledWith(board, warning)
    await session.close()
  })

  it('does not select an arbitrary companion when files differ only by extension case', async () => {
    const companions = [...boardCompanions, join(startAt, 'Board.excalidraw.SVG')]
    const f = fixture({ files: [board, ...companions], convertEmbeddedDrawings: false })
    const session = await f.start()
    expect(session.drawing(board)).toStrictEqual({
      kind: 'degraded-text', warning: `${drawingConversionOff} ${displayTextFallback}`,
    })
    expect(session.covers(board)).toBe(true)
    for (const companion of companions) expect(session.covers(companion)).toBe(false)
    await session.close()
  })

  it('assigns independent drawing paths without taking unrelated names, including case-folded collisions', async () => {
    const marked = join(startAt, 'Board.md')
    const raw = join(startAt, 'Board.excalidraw')
    const old = join(startAt, 'Board.svg')
    const other = [join(startAt, 'BOARD.EXCALIDRAW.SVG'), join(startAt, 'board-2.svg')]
    const f = fixture({ files: [marked, raw, old, ...other] })
    const m = embedConverter()
    f.readFileText.mockImplementation(async file => file === marked ? '---\nexcalidraw-plugin: parsed\n---\n' : scene)
    const markedBytes = new TextEncoder().encode('<svg><!-- marked --></svg>')
    const rawBytes = new TextEncoder().encode('<svg><!-- raw --></svg>')
    m.convert.mockResolvedValueOnce({ ok: true, format: 'svg', bytes: markedBytes })
      .mockResolvedValueOnce({ ok: true, format: 'svg', bytes: rawBytes })
    f.converters.registerAddonConverter('test.draw', m.declaration)
    const session = await f.start()
    expect(session.drawing(marked)).toEqual({ kind: 'converted', assetPath: join(startAt, 'Board.md.svg') })
    expect(session.drawing(raw)).toEqual({ kind: 'converted', assetPath: join(startAt, 'Board-3.svg') })
    expect(f.writeBytes.mock.calls.map(([path, bytes]) => [path, bytes])).toEqual([
      [join(destination, 'Board.md.svg'), markedBytes], [join(destination, 'Board-3.svg'), rawBytes],
    ])
    expect(session.covers(old)).toBe(false)
    for (const ordinary of other) expect(session.covers(ordinary)).toBe(false)
    await session.close()
  })

  it('keeps both old companion files when one of two same-stem drawings fails', async () => {
    const raw = join(startAt, 'Board.excalidraw')
    const marked = join(startAt, 'Board.md')
    const old = ['Board.svg', 'Board.png'].map(name => join(startAt, name))
    const f = fixture({ files: [raw, marked, ...old] })
    const m = embedConverter()
    f.readFileText.mockImplementation(async file => file === marked ? '---\nexcalidraw-plugin: parsed\n---\n' : scene)
    m.convert.mockResolvedValueOnce({ ok: true, format: 'svg', bytes: svg })
      .mockResolvedValueOnce({ ok: false, reason: 'Fixture marked drawing failed' })
    f.converters.registerAddonConverter('test.draw', m.declaration)
    const session = await f.start()
    expect(session.drawing(raw)).toEqual({ kind: 'converted', assetPath: join(startAt, 'Board.excalidraw.svg') })
    const warning = `Could not convert "in/Board.md": Fixture marked drawing failed. ${displayTextFallback}`
    expect(session.drawing(marked)).toStrictEqual({ kind: 'degraded-text', warning })
    expect(session.covers(marked)).toBe(true)
    expect(old.map(file => session.covers(file))).toEqual([false, false])
    expect(f.writeBytes).toHaveBeenCalledExactlyOnceWith(join(destination, 'Board.excalidraw.svg'), svg, f.controller.signal)
    await session.close()
  })

  it('never allocates a drawing over an existing directory prefix', async () => {
    const marked = join(startAt, 'Board.md')
    const cover = join(startAt, 'BOARD.SVG', 'cover.png')
    const f = fixture({ files: [marked, cover] })
    const m = embedConverter()
    f.readFileText.mockImplementation(async file => file === marked ? '---\nexcalidraw-plugin: parsed\n---\n' : scene)
    f.converters.registerAddonConverter('test.draw', m.declaration)
    const session = await f.start()
    expect(f.writeBytes).toHaveBeenCalledExactlyOnceWith(join(destination, 'Board.md.svg'), svg, f.controller.signal)
    expect(session.covers(cover)).toBe(false)
    await session.close()
  })

  it.each([
    ['existing asset', [join(startAt, 'Assets', 'NOTE.BUILTIN.MERMAID.MMD.SVG')], 'Assets/Note.builtin.mermaid.mmd-2.svg'],
    ['file named assets', [join(startAt, 'assets')], 'assets-2/Note.builtin.mermaid.mmd.svg'],
  ] as const)('allocates fence images around %s', async (_name, files, url) => {
    const f = fixture({ files: [...files] })
    f.converters.registerBuiltinConverter({
      id: 'builtin.mermaid', title: 'Mermaid', kind: 'code-fence', languages: ['mmd'], formats: ['svg'],
      createSession: () => ({ convert: async () => ({ ok: true, format: 'svg', bytes: svg }), dispose() {} }),
    })
    const session = await f.start()
    expect(await session.renderFence(render, paths)).toMatchObject({ url })
    expect(f.writeBytes).toHaveBeenCalledExactlyOnceWith(join(destination, url), svg, f.controller.signal)
    expect(files.map(file => session.covers(file))).toEqual([false])
    await session.close()
  })

  it('keeps different fence info distinct even when the source and preferred output name match', async () => {
    const f = fixture({ files: [] })
    f.converters.registerBuiltinConverter({
      id: 'builtin.mermaid', title: 'Mermaid', kind: 'code-fence', languages: ['mmd'], formats: ['svg'],
      createSession: () => ({
        convert: async ({ target }) => ({ ok: true, format: 'svg', bytes: new TextEncoder().encode(
          target.kind === 'code-fence' ? target.info.trim() : '',
        ) }),
        dispose() {},
      }),
    })
    const session = await f.start()
    const [plain, special, sameSpecial] = await Promise.all([
      session.renderFence({ ...render, info: 'mmd' }, paths),
      session.renderFence(render, paths),
      session.renderFence({ ...render, info: render.info.trim() }, paths),
    ])
    expect(plain?.url).not.toBe(special?.url)
    expect(sameSpecial).toEqual(special)
    expect(f.writeBytes).toHaveBeenCalledTimes(2)
    expect(f.writeBytes.mock.calls.map(([, bytes]) => new TextDecoder().decode(bytes))).toEqual(['mmd', 'MMD extra'])
    expect(f.assetFilename.mock.calls[0][3]).toBe(render.source)
    expect(f.assetFilename.mock.calls[1][3]).toContain('MMD extra')
    await session.close()
  })

  it('renders enabled fences with normalized language, dedupes concurrent writes, and preserves source on failure', async () => {
    const f = fixture({ files: [] })
    const convert = vi.fn()
      .mockResolvedValueOnce({ ok: true, format: 'svg', bytes: svg, alt: 'Flow' })
      .mockResolvedValueOnce({ ok: true, format: 'svg', bytes: svg, alt: 'Flow' })
      .mockResolvedValueOnce({ ok: false, reason: 'parse failure' })
    f.converters.registerBuiltinConverter({
      id: 'builtin.mermaid', title: 'Mermaid', kind: 'code-fence', languages: ['mermaid', 'mmd'],
      formats: ['svg'], createSession: () => ({ convert, dispose() {} }),
    })
    const session = await f.start()
    const asset = { url: 'assets/Note.builtin.mermaid.mmd.svg', alt: 'Flow' }
    expect(await Promise.all([session.renderFence(render, paths), session.renderFence(render, paths)])).toEqual([asset, asset])
    expect(convert.mock.calls[0][0]).toMatchObject({ target: { kind: 'code-fence', language: 'mmd',
      info: render.info, source: render.source, notePath: note } })
    expect(f.writeBytes).toHaveBeenCalledTimes(1)
    expect(await session.renderFence(render, paths)).toBeUndefined()
    expect(await session.renderFence({ ...render, info: 'javascript' }, paths)).toBeUndefined()
    expect(f.warn).toHaveBeenCalledWith(note, expect.stringContaining('parse failure'))
    await session.close()
  })

  it('writes a fresh fence asset when the replacement addon uses the same local converter id', async () => {
    const f = fixture({ files: [] })
    const a = new TextEncoder().encode('<svg><!-- provider A --></svg>')
    const b = new TextEncoder().encode('<svg><!-- provider B --></svg>')
    const register = (addonId: string, bytes: Uint8Array) => f.converters.registerAddonConverter(addonId, {
      id: 'mermaid', title: 'Mermaid', kind: 'code-fence', languages: ['mermaid'], formats: ['svg'],
      createSession: () => ({ convert: async () => ({ ok: true, format: 'svg', bytes }), dispose() {} }),
    })
    register('test.b', b)
    const preferred = register('test.a', a)
    const session = await f.start()
    const fence = { ...render, info: 'mermaid' }
    try {
      expect(await session.renderFence(fence, paths)).toMatchObject({ url: 'assets/Note.mermaid.mermaid.svg' })
      preferred.dispose()
      expect(await session.renderFence(fence, paths)).toMatchObject({ url: 'assets/Note.mermaid.mermaid-2.svg' })
      expect(f.writeBytes.mock.calls).toEqual([
        [join(destination, 'assets', 'Note.mermaid.mermaid.svg'), a, f.controller.signal],
        [join(destination, 'assets', 'Note.mermaid.mermaid-2.svg'), b, f.controller.signal],
      ])
    } finally {
      await session.close()
    }
  })

  it.each(['throws', 'disabled', 'local-failure', 'cancelled'] as const)(
    'handles one Mermaid fence when the preferred converter %s', async scenario => {
      const f = fixture({ files: [] })
      const builtin = vi.fn(async () => ({ ok: true as const, format: 'svg' as const, bytes: svg, alt: 'Built-in flow' }))
      f.converters.registerBuiltinConverter({
        id: 'builtin.mermaid', title: 'Mermaid', kind: 'code-fence', languages: ['mermaid'], formats: ['svg'],
        createSession: () => ({ convert: builtin, dispose() {} }),
      })
      const disposer = vi.fn()
      let entered!: () => void
      const started = new Promise<void>(resolve => { entered = resolve })
      f.converters.registerAddonConverter('test.mermaid', {
        id: 'preferred', title: 'Preferred', kind: 'code-fence', languages: ['mermaid'], formats: ['svg'],
        createSession: () => ({
          async convert() {
            entered()
            if (scenario === 'throws') throw new Error('converter crashed')
            if (scenario === 'local-failure') return { ok: false, reason: 'unsupported input' }
            return new Promise(() => {})
          },
          dispose: disposer,
        }),
      })
      const session = await f.start()
      try {
        const pending = session.renderFence({ ...render, info: 'mermaid' }, paths)
        await started
        if (scenario === 'disabled') f.converters.clearAddon('test.mermaid')
        if (scenario === 'cancelled') f.controller.abort()
        if (scenario === 'throws' || scenario === 'disabled') {
          await expect(pending).resolves.toEqual({ url: 'assets/Note.builtin.mermaid.mermaid.svg', alt: 'Built-in flow' })
          expect(f.writeBytes).toHaveBeenCalledExactlyOnceWith(join(destination, 'assets', 'Note.builtin.mermaid.mermaid.svg'), svg, f.controller.signal)
          expect(builtin).toHaveBeenCalledTimes(1)
          expect(disposer).toHaveBeenCalledTimes(1)
          expect(f.warn).not.toHaveBeenCalled()
        } else {
          if (scenario === 'cancelled') await expect(pending).rejects.toMatchObject({ name: 'AbortError' })
          else await expect(pending).resolves.toBeUndefined()
          expect(builtin).not.toHaveBeenCalled()
          expect(f.writeBytes).not.toHaveBeenCalled()
        }
      } finally {
        await session.close()
      }
    },
  )

  it('does not invoke Mermaid when disabled, but keeps other registered fence languages available', async () => {
    const f = fixture({ renderMermaid: false, files: [] })
    const createSession = vi.fn(() => ({
      convert: async () => ({ ok: true as const, format: 'svg' as const, bytes: svg }), dispose() {},
    }))
    f.converters.registerAddonConverter('test.mermaid', {
      id: 'fence', title: 'Fences', kind: 'code-fence', languages: ['mermaid', 'mmd', 'dot'], formats: ['svg'], createSession,
    })
    const session = await f.start()
    expect(await session.renderFence(render, paths)).toBeUndefined()
    expect(createSession).not.toHaveBeenCalled()
    expect(f.warn).not.toHaveBeenCalled()
    expect(await session.renderFence({ ...render, info: 'dot' }, paths)).toMatchObject({ url: 'assets/Note.fence.dot.svg' })
    await session.close()
  })

  it('releases the pool if cancellation interrupts prescan conversion before a session can be returned', async () => {
    const f = fixture({ files: [board] })
    const m = embedConverter()
    f.converters.registerAddonConverter('test.draw', m.declaration)
    m.convert.mockImplementationOnce(async () => {
      f.controller.abort()
      return { ok: true, format: 'svg', bytes: svg }
    })
    await expect(f.start()).rejects.toMatchObject({ name: 'AbortError' })
    expect(m.dispose).toHaveBeenCalledTimes(1)
    expect(f.writeBytes).not.toHaveBeenCalled()
  })
})
