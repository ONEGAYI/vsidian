import fs from 'node:fs'
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { exportSavedMarkdownDirectory, exportSavedMarkdownNote } from '../../src/host/markdownExport/workflow'

const publish = vi.hoisted(() => ({
  beforeFile: undefined as ((destination: string, reserved: boolean) => void) | undefined,
  afterFile: undefined as ((destination: string) => void) | undefined,
  beforeDirectory: undefined as ((destination: string) => void) | undefined,
  afterWrite: undefined as (() => void) | undefined,
  afterReadDirectory: undefined as ((path: string) => void) | undefined,
  unwritableStagePrefix: undefined as string | undefined,
}))
vi.mock('node:fs', async importOriginal => {
  const fs = await importOriginal<typeof import('node:fs')>()
  return {
    ...fs,
    linkSync(source: string, destination: string) {
      publish.beforeFile?.(destination, false)
      fs.linkSync(source, destination)
      publish.afterFile?.(destination)
    },
    writeSync(fd: number, bytes: Buffer, offset: number, length: number) {
      const written = fs.writeSync(fd, bytes, offset, length)
      publish.afterWrite?.()
      return written
    },
    mkdirSync(destination: string) {
      publish.beforeDirectory?.(destination)
      return fs.mkdirSync(destination)
    },
    renameSync(source: string, destination: string) {
      if (fs.lstatSync(source).isFile()) publish.beforeFile?.(destination, true)
      else publish.beforeDirectory?.(destination)
      fs.renameSync(source, destination)
    },
  }
})
vi.mock('node:fs/promises', async importOriginal => {
  const fs = await importOriginal<typeof import('node:fs/promises')>()
  return {
    ...fs,
    async readdir(path: string) {
      const names = await fs.readdir(path)
      publish.afterReadDirectory?.(path)
      return names
    },
    async mkdtemp(prefix: string) {
      if (prefix === publish.unwritableStagePrefix) {
        throw Object.assign(new Error('Cannot write to target parent'), { code: 'EACCES' })
      }
      return fs.mkdtemp(prefix)
    },
  }
})

const tempRoots: string[] = []
const tempDirectory = resolve(tmpdir())
afterEach(async () => {
  publish.beforeFile = publish.afterFile = publish.beforeDirectory = publish.afterWrite = undefined
  publish.afterReadDirectory = undefined
  publish.unwritableStagePrefix = undefined
  for (const root of tempRoots.splice(0)) {
    if (dirname(root) !== tempDirectory) throw new Error('Unexpected export test directory')
    await rm(root, { recursive: true, force: true })
  }
})

async function directory() {
  const input = await note()
  const outside = await createTempRoot()
  const destinationDir = join(outside, 'Export')
  await mkdir(destinationDir)
  return { ...input, outside, startAt: dirname(input.source), destinationDir }
}

const summary = { total: 2, written: 2, skipped: 0, failed: 0, warnings: [] }
async function writeDirectory({ destination }: { destination: string }) {
  await mkdir(join(destination, 'assets'))
  await writeFile(join(destination, 'assets', 'attachment.png'), 'Picture')
  await writeFile(join(destination, 'Start.md'), 'Export')
  return summary
}

describe('exportSavedMarkdownDirectory', () => {
  it.each(['readdir', 'last-file'] as const)('#807 发布期间失效（%s）回滚本轮写入且保留无关文件', async point => {
    const input = await directory()
    const keep = join(input.destinationDir, 'keep.txt')
    await writeFile(keep, 'Keep')
    let valid = true
    const release = vi.fn(async () => {})
    const files: string[] = []
    await expect(exportSavedMarkdownDirectory({ ...input, confirmSubdirectory: () => true }, async stage => {
      const result = await writeDirectory(stage)
      stage.stagingWrites?.holdForPublication?.({ current: () => valid, release })
      publish.afterReadDirectory = path => {
        if (point === 'readdir' && basename(path) === 'assets') valid = false
      }
      publish.afterFile = path => {
        files.push(path)
        if (point === 'last-file' && files.length === 2) valid = false
      }
      return result
    })).rejects.toMatchObject({ code: 'failed' })
    expect(valid).toBe(false)
    if (point === 'readdir') expect(files.some(file => file.endsWith('attachment.png'))).toBe(false)
    expect(await readdir(input.destinationDir)).toEqual(['keep.txt'])
    expect(await readFile(keep, 'utf8')).toBe('Keep')
    expect(release).toHaveBeenCalledOnce()
  })
  it('uses the nearest vault and publishes directly into an empty destination, without temp directories', async () => {
    const input = await directory()
    const confirmSubdirectory = vi.fn()
    const run = vi.fn(writeDirectory)
    expect(await exportSavedMarkdownDirectory({ ...input, confirmSubdirectory }, run)).toEqual({
      ...summary, destination: input.destinationDir,
    })
    expect(run).toHaveBeenCalledWith(expect.objectContaining({
      vaultRoot: input.vaultRoot, startAt: input.startAt, destination: expect.stringContaining('.vsidian-markdown-export-'),
    }))
    expect(confirmSubdirectory).not.toHaveBeenCalled()
    expect(await readFile(join(input.destinationDir, 'Start.md'), 'utf8')).toBe('Export')
    expect(await readFile(join(input.destinationDir, 'assets', 'attachment.png'), 'utf8')).toBe('Picture')
    expect(await readdir(input.outside)).toEqual(['Export'])
    expect(await readFile(input.source, 'utf8')).toBe('[[Reference]]')
  })

  it.each(['vault', 'alias'] as const)('rejects a destination into the vault even outside startAt (%s)', async where => {
    const input = await directory()
    const destinationDir = where === 'vault' ? input.vaultRoot : join(input.outside, 'Linked')
    if (where === 'alias') await linkDirectory(input.startAt, destinationDir)
    const run = vi.fn()
    await expect(exportSavedMarkdownDirectory({ ...input, destinationDir }, run))
      .rejects.toMatchObject({ code: 'destination-inside-source' })
    expect(run).not.toHaveBeenCalled()
  })

  it('refuses a source folder whose real path escaped the workspace or its nearest vault', async () => {
    const input = await directory()
    for (const other of [input.outside, join(input.workspaceRoot, 'Neighbor')]) {
      await mkdir(other, { recursive: true })
      const startAt = join(input.vaultRoot, basename(other))
      await linkDirectory(other, startAt)
      await expect(exportSavedMarkdownDirectory({ ...input, startAt }, vi.fn()))
        .rejects.toMatchObject({ code: 'outside-vault' })
    }
  })

  it('creates Topics.export only after confirmation; never replaces an existing directory', async () => {
    const input = await directory()
    await writeFile(join(input.destinationDir, 'keep.txt'), 'Keep me')
    const confirmSubdirectory = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true)
    const run = vi.fn(writeDirectory)
    await expect(exportSavedMarkdownDirectory({ ...input, confirmSubdirectory }, run)).rejects.toMatchObject({ code: 'cancelled' })
    expect(run).not.toHaveBeenCalled()
    const result = await exportSavedMarkdownDirectory({ ...input, confirmSubdirectory }, run)
    expect(confirmSubdirectory).toHaveBeenLastCalledWith('Topics.export')
    expect(result.destination).toBe(join(input.destinationDir, 'Topics.export'))
    expect((await readdir(input.destinationDir)).sort()).toEqual(['Topics.export', 'keep.txt'])
    expect(await readFile(join(result.destination, 'Start.md'), 'utf8')).toBe('Export')
    await expect(exportSavedMarkdownDirectory({ ...input, confirmSubdirectory }, run)).rejects.toMatchObject({ code: 'output-exists' })
    expect(confirmSubdirectory).toHaveBeenCalledTimes(2)
    expect(run).toHaveBeenCalledTimes(1)
  })

  it.each(['empty', 'nonempty'] as const)('detects a concurrent output in a previously %s destination', async mode => {
    const input = await directory()
    if (mode === 'nonempty') await writeFile(join(input.destinationDir, 'keep.txt'), 'Keep')
    const competingPath = join(input.destinationDir, mode === 'empty' ? 'Start.md' : 'Topics.export')
    await expect(exportSavedMarkdownDirectory({ ...input, confirmSubdirectory: () => true }, async stage => {
      await writeDirectory(stage)
      if (mode === 'empty') await writeFile(competingPath, 'Concurrent writer')
      else await mkdir(competingPath)
      return summary
    })).rejects.toMatchObject({ code: 'output-exists' })
    if (mode === 'nonempty') expect(await readdir(competingPath)).toEqual([])
    else expect(await readFile(competingPath, 'utf8')).toBe('Concurrent writer')
    expect(await readdir(input.outside)).toEqual(['Export'])
    expect((await readdir(input.destinationDir)).sort()).toEqual(mode === 'empty' ? ['Start.md'] : ['Topics.export', 'keep.txt'])
  })

  it.each(['direct', 'subdirectory'] as const)('never replaces a file appearing at the final publish call (%s)', async mode => {
    const input = await directory()
    const destination = mode === 'direct' ? input.destinationDir : join(input.destinationDir, 'Topics.export')
    if (mode === 'subdirectory') await writeFile(join(input.destinationDir, 'Keep.txt'), 'Keep')
    const onCleanupError = vi.fn()
    let first: string | undefined
    let conflict: string | undefined
    publish.beforeFile = (path, reserved) => {
      if (!first) { first = path; return }
      conflict = path
      if (reserved) fs.unlinkSync(path)
      fs.writeFileSync(path, 'Concurrent file', { flag: 'wx' })
      fs.writeFileSync(join(dirname(path), 'independent.txt'), 'Concurrent sibling', { flag: 'wx' })
    }

    await expect(exportSavedMarkdownDirectory({ ...input, confirmSubdirectory: () => true, onCleanupError }, async stage => {
      const assets = join(stage.destination, 'assets')
      await mkdir(assets)
      await writeFile(join(assets, 'a.md'), 'Own A')
      await writeFile(join(assets, 'b.md'), 'Own B')
      return summary
    })).rejects.toMatchObject({ code: 'output-exists' })
    expect(conflict).toBeDefined()
    await expect(readFile(conflict!, 'utf8')).resolves.toBe('Concurrent file')
    await expect(readFile(first!)).rejects.toMatchObject({ code: 'ENOENT' })
    expect((await readdir(join(destination, 'assets'))).sort()).toEqual([basename(conflict!), 'independent.txt'].sort())
    expect(onCleanupError).not.toHaveBeenCalled()
    expect(await readdir(input.outside)).toEqual(['Export'])
  })

  it.each(['direct', 'subdirectory'] as const)('rolls back owned ancestors without removing a competing directory (%s)', async mode => {
    const input = await directory()
    const destination = mode === 'direct' ? input.destinationDir : join(input.destinationDir, 'Topics.export')
    if (mode === 'subdirectory') await writeFile(join(input.destinationDir, 'Keep.txt'), 'Keep')
    publish.beforeDirectory = path => {
      if (path !== join(destination, 'assets', 'nested')) return
      fs.mkdirSync(path)
      fs.writeFileSync(join(path, 'keep.txt'), 'Concurrent directory')
    }

    await expect(exportSavedMarkdownDirectory({ ...input, confirmSubdirectory: () => true }, async stage => {
      const nested = join(stage.destination, 'assets', 'nested')
      await mkdir(nested, { recursive: true })
      await writeFile(join(nested, 'own.png'), 'Own file')
      return summary
    })).rejects.toMatchObject({ code: 'output-exists' })
    const nested = join(destination, 'assets', 'nested')
    expect(await readdir(nested)).toEqual(['keep.txt'])
    await expect(readFile(join(nested, 'keep.txt'), 'utf8')).resolves.toBe('Concurrent directory')
  })

  it('uses exclusive copy when the staging volume cannot hard-link files', async () => {
    const input = await directory()
    publish.beforeFile = (_path, reserved) => {
      if (reserved) return
      throw Object.assign(new Error('Cross-device link'), { code: 'EXDEV' })
    }
    await exportSavedMarkdownDirectory(input, writeDirectory)
    expect(await readFile(join(input.destinationDir, 'assets', 'attachment.png'), 'utf8')).toBe('Picture')
  })

  it.each(['root', 'nested', 'nested with revoked permission'])('rolls back if readdir returns from a replaced staging %s', async level => {
    const input = await directory()
    const onCleanupError = vi.fn()
    let changed!: string
    const replacement = level === 'root' ? 'Start.md' : 'attachment.png'
    await expect(exportSavedMarkdownDirectory({ ...input, onCleanupError }, async stage => {
      await writeDirectory(stage)
      changed = level === 'root' ? stage.destination : join(stage.destination, 'assets')
      let valid = true
      if (level === 'nested with revoked permission') {
        stage.stagingWrites?.holdForPublication?.({ current: () => valid, async release() {} })
      }
      publish.afterReadDirectory = path => {
        if (path !== changed) return
        valid = false
        fs.renameSync(changed, join(input.outside, 'Parked'))
        fs.mkdirSync(changed)
        if (level === 'root') fs.mkdirSync(join(changed, 'assets'))
        fs.writeFileSync(join(changed, replacement), 'Replacement')
      }
      return summary
    })).rejects.toMatchObject({ code: 'invalid-source' })
    expect(await readdir(input.destinationDir)).toEqual([])
    expect(await readFile(join(changed, replacement), 'utf8')).toBe('Replacement')
    expect(onCleanupError).toHaveBeenCalledWith(expect.objectContaining({ path: changed }))
  })

  it.each(['hard link', 'fallback copy'])('refuses a staged file replaced before %s without deleting the replacement', async method => {
    const input = await directory()
    const onCleanupError = vi.fn()
    let target!: string
    await expect(exportSavedMarkdownDirectory({ ...input, onCleanupError }, async stage => {
      await writeDirectory(stage)
      publish.beforeFile = path => {
        if (basename(path) !== 'attachment.png') return
        target = path
        const file = join(stage.destination, 'assets', 'attachment.png')
        fs.renameSync(file, join(input.outside, 'Parked.png'))
        fs.writeFileSync(file, 'Replacement attachment')
        if (method === 'fallback copy') {
          throw Object.assign(new Error('Cross-device link'), { code: 'EXDEV' })
        }
      }
      return summary
    })).rejects.toMatchObject({ code: 'invalid-source' })
    if (method === 'hard link') {
      expect(await readFile(target, 'utf8')).toBe('Replacement attachment')
      expect(await readdir(input.destinationDir)).toEqual(['assets'])
      expect(onCleanupError).toHaveBeenCalledWith(expect.objectContaining({ code: 'invalid-destination', path: target }))
    } else {
      expect(await readdir(input.destinationDir)).toEqual([])
    }
  })

  it.each(['root junction', 'nested junction', 'nested directory'] as const)(
    'stops publishing if a verified parent is replaced by a %s', async replacement => {
      const input = await directory()
      const other = join(input.outside, 'Unrelated')
      const parked = join(input.outside, 'Parked')
      await mkdir(join(other, 'assets', 'nested'), { recursive: true })
      const changed = replacement === 'root junction' ? input.destinationDir : join(input.destinationDir, 'assets')
      const conflictParent = replacement === 'root junction' ? join(other, 'assets', 'nested') : join(other, 'nested')
      await mkdir(conflictParent, { recursive: true })
      const keep = join(conflictParent, 'keep.txt')
      await writeFile(keep, 'Unrelated')
      const onCleanupError = vi.fn()
      publish.afterFile = () => {
        publish.afterFile = undefined
        fs.renameSync(changed, parked)
        if (replacement === 'nested directory') fs.renameSync(other, changed)
        else fs.symlinkSync(other, changed, process.platform === 'win32' ? 'junction' : 'dir')
      }

      await expect(exportSavedMarkdownDirectory({ ...input, onCleanupError }, async stage => {
        const nested = join(stage.destination, 'assets', 'nested')
        await mkdir(nested, { recursive: true })
        for (const name of ['first.png', 'second.png']) await writeFile(join(nested, name), 'Own file')
        return summary
      })).rejects.toMatchObject({ code: 'invalid-destination' })
      const untouched = replacement === 'nested directory' ? join(changed, 'nested') : conflictParent
      expect(await readdir(untouched)).toEqual(['keep.txt'])
      expect(await readFile(join(untouched, 'keep.txt'), 'utf8')).toBe('Unrelated')
      expect(onCleanupError).toHaveBeenCalled()
    },
  )

  it('preserves a concurrent file in place of a published file and reports the skipped rollback', async () => {
    const input = await directory()
    const onCleanupError = vi.fn()
    let first: string | undefined
    publish.beforeFile = path => {
      if (!first) { first = path; return }
      fs.renameSync(first, join(input.outside, 'Parked.md'))
      fs.writeFileSync(first, 'Concurrent replacement', { flag: 'wx' })
      fs.writeFileSync(path, 'Concurrent conflict', { flag: 'wx' })
    }
    await expect(exportSavedMarkdownDirectory({ ...input, onCleanupError }, writeDirectory))
      .rejects.toMatchObject({ code: 'output-exists' })
    expect(await readFile(first!, 'utf8')).toBe('Concurrent replacement')
    expect(onCleanupError).toHaveBeenCalledWith(expect.objectContaining({ path: first }))
  })

  it('does not clean a same-named staging tree through a replaced destination', async () => {
    const input = await directory()
    publish.unwritableStagePrefix = join(input.outside, '.vsidian-markdown-export-')
    const other = join(input.outside, 'Unrelated')
    const onCleanupError = vi.fn()
    let unrelatedFile: string
    publish.afterFile = () => {
      publish.afterFile = undefined
      fs.renameSync(input.destinationDir, join(input.outside, 'Parked'))
      fs.symlinkSync(other, input.destinationDir, process.platform === 'win32' ? 'junction' : 'dir')
    }
    await expect(exportSavedMarkdownDirectory({ ...input, onCleanupError }, async stage => {
      expect(dirname(stage.destination)).toBe(input.destinationDir)
      const unrelatedStage = join(other, basename(stage.destination))
      await mkdir(unrelatedStage, { recursive: true })
      unrelatedFile = join(unrelatedStage, 'keep.txt')
      await writeFile(unrelatedFile, 'Unrelated file')
      return writeDirectory(stage)
    })).rejects.toMatchObject({ code: 'invalid-destination' })
    expect(await readFile(unrelatedFile!, 'utf8')).toBe('Unrelated file')
    expect(onCleanupError).toHaveBeenCalled()
  })

  it('closes a partially written exclusive handle and never rolls back a replacement at its path', async () => {
    const input = await directory()
    const onCleanupError = vi.fn()
    const writeError = new Error('Test fallback write failed')
    let first: string
    publish.beforeFile = path => {
      first = path
      throw Object.assign(new Error('Cross-device link'), { code: 'EXDEV' })
    }
    publish.afterWrite = () => {
      fs.renameSync(first, join(input.outside, 'Parked.md'))
      fs.writeFileSync(first, 'Concurrent replacement', { flag: 'wx' })
      throw writeError
    }
    await expect(exportSavedMarkdownDirectory({ ...input, onCleanupError }, writeDirectory)).rejects.toBe(writeError)
    expect(await readFile(first!, 'utf8')).toBe('Concurrent replacement')
    expect(onCleanupError).toHaveBeenCalledWith(expect.objectContaining({ path: first! }))
  })

  it('rejects a replaced target after a successful fallback copy and reports the skipped rollback', async () => {
    const input = await directory()
    const onCleanupError = vi.fn()
    const parked = join(input.outside, 'Parked.md')
    let target!: string
    publish.beforeFile = path => {
      target = path
      throw Object.assign(new Error('Cross-device link'), { code: 'EXDEV' })
    }
    publish.afterWrite = () => {
      publish.afterWrite = undefined
      fs.renameSync(target, parked)
      fs.writeFileSync(target, 'Concurrent replacement', { flag: 'wx' })
    }
    await expect(exportSavedMarkdownDirectory({ ...input, onCleanupError }, async ({ destination }) => {
      await writeFile(join(destination, 'Start.md'), 'Export')
      return { ...summary, total: 1, written: 1 }
    })).rejects.toMatchObject({ code: 'invalid-destination' })
    expect(await readFile(parked, 'utf8')).toBe('Export')
    expect(await readFile(target, 'utf8')).toBe('Concurrent replacement')
    expect(onCleanupError).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ code: 'invalid-destination', path: target }))
  })

  it.each(['cancelled', 'failed'] as const)('cleans staging and does not publish on %s', async mode => {
    const input = await directory()
    const controller = new AbortController()
    await expect(exportSavedMarkdownDirectory({ ...input, signal: controller.signal }, async stage => {
      await writeDirectory(stage)
      if (mode === 'cancelled') controller.abort()
      return mode === 'failed' ? { ...summary, failed: 1, written: 1 } : summary
    })).rejects.toMatchObject({ code: mode })
    expect(await readdir(input.destinationDir)).toEqual([])
    expect(await readdir(input.outside)).toEqual(['Export'])
  })
})

async function createTempRoot() {
  const root = await mkdtemp(join(tempDirectory, 'vsidian-markdown-export-workflow-'))
  tempRoots.push(root)
  return root
}

async function note() {
  const workspaceRoot = await createTempRoot()
  const vaultRoot = join(workspaceRoot, '笔记库')
  const source = join(vaultRoot, 'Topics', 'Start.md')
  const destination = join(dirname(source), 'Start.export.md')
  await mkdir(join(workspaceRoot, '.obsidian'))
  await mkdir(join(vaultRoot, '.obsidian'), { recursive: true })
  await mkdir(dirname(source))
  await writeFile(source, '[[Reference]]')
  return { workspaceRoot, vaultRoot, source, destination }
}

const linkDirectory = (target: string, path: string) =>
  symlink(target, path, process.platform === 'win32' ? 'junction' : 'dir')

async function writeStagedCopy(input: { destination: string }) {
  await writeFile(input.destination, 'Export')
  return { warnings: [] }
}

describe('exportSavedMarkdownNote', () => {
  it.each(['Other.markdown', '.md'])('rejects unsupported source %s before staging or calling the engine', async (name) => {
    const input = await note()
    const source = join(dirname(input.source), name)
    await writeFile(source, '[[Reference]]')
    const runner = vi.fn()
    await expect(exportSavedMarkdownNote({ ...input, source }, runner))
      .rejects.toMatchObject({ code: 'unsupported-source' })
    expect(runner).not.toHaveBeenCalled()
    expect((await readdir(dirname(input.source))).sort()).toEqual([name, 'Start.md'].sort())
  })


  it('passes the nearest vault root and captured source; writes only an independent Markdown copy', async () => {
    const input = await note()
    const result = await exportSavedMarkdownNote(input, async engineInput => {
      expect(engineInput.vaultRoot).toBe(input.vaultRoot)
      expect(engineInput.source).toBe(input.source)
      expect(engineInput.destination).not.toBe(input.destination)
      await writeFile(engineInput.destination, '[Reference](Reference.md)')
      return { warnings: ['first warning'] }
    })
    expect(result.warnings).toEqual(['first warning'])
    expect(await readFile(input.source, 'utf8')).toBe('[[Reference]]')
    expect(await readFile(input.destination, 'utf8')).toBe('[Reference](Reference.md)')
    expect((await readdir(dirname(input.source))).sort()).toEqual(['Start.export.md', 'Start.md'])
  })

  it('stops looking for .obsidian at the workspace root', async () => {
    const input = await note()
    const workspaceRoot = dirname(input.source)
    await exportSavedMarkdownNote({ ...input, workspaceRoot }, async engineInput => {
      expect(engineInput.vaultRoot).toBe(workspaceRoot)
      await writeFile(engineInput.destination, 'Export')
      return { warnings: [] }
    })
  })

  it.each(['vault', 'workspace'] as const)('refuses a source that resolves outside the %s through a directory link', async (boundary) => {
    const input = await note()
    const other = boundary === 'vault' ? join(input.workspaceRoot, 'Neighbor') : await createTempRoot()
    await mkdir(other, { recursive: true })
    await writeFile(join(other, 'Note.md'), '# Fixture')
    const alias = join(input.vaultRoot, 'Linked')
    await linkDirectory(other, alias)
    const source = join(alias, 'Note.md')
    const destination = join(input.workspaceRoot, 'not-yet-created', 'Copy.md')
    const runner = vi.fn()
    const aliasPath = join('Linked', 'Note.md')

    await expect(exportSavedMarkdownNote({ ...input, source, destination }, runner))
      .rejects.toMatchObject({
        code: 'outside-vault',
        relativePath: boundary === 'vault' ? aliasPath : join(basename(input.vaultRoot), aliasPath),
      })
    expect(runner).not.toHaveBeenCalled()
  })

  it('supports an explicitly opened linked workspace and preserves its lexical paths', async () => {
    const input = await note()
    const workspaceRoot = join(await createTempRoot(), 'Opened vault workspace')
    await linkDirectory(input.workspaceRoot, workspaceRoot)
    const vaultRoot = join(workspaceRoot, basename(input.vaultRoot))
    const source = join(vaultRoot, 'Topics', 'Start.md')
    const destination = join(dirname(source), 'Start.export.md')
    const runner = vi.fn(writeStagedCopy)

    await expect(exportSavedMarkdownNote({ workspaceRoot, source, destination }, runner))
      .resolves.toEqual({ warnings: [] })
    expect(runner).toHaveBeenCalledWith(expect.objectContaining({ vaultRoot, source }))
    expect(await readFile(input.destination, 'utf8')).toBe('Export')
  })

  it('refuses to call the engine if the destination already exists (including the source itself)', async () => {
    const input = await note()
    const runner = vi.fn()
    await writeFile(input.destination, 'Untouched')
    await expect(exportSavedMarkdownNote(input, runner)).rejects.toMatchObject({ code: 'output-exists' })
    await expect(exportSavedMarkdownNote({ ...input, destination: input.source }, runner))
      .rejects.toMatchObject({ code: 'output-exists' })
    expect(runner).not.toHaveBeenCalled()
    expect(await readFile(input.destination, 'utf8')).toBe('Untouched')
    expect(await readFile(input.source, 'utf8')).toBe('[[Reference]]')
  })

  it('does not overwrite a destination that is created during conversion', async () => {
    const input = await note()
    await expect(exportSavedMarkdownNote(input, async engineInput => {
      await writeFile(input.destination, 'Concurrent writer')
      await writeFile(engineInput.destination, 'Export')
      return { warnings: [] }
    })).rejects.toMatchObject({ code: 'output-exists' })
    expect(await readFile(input.destination, 'utf8')).toBe('Concurrent writer')
    expect((await readdir(dirname(input.source))).sort()).toEqual(['Start.export.md', 'Start.md'])
  })

  it('cleans up staged output on late cancellation or engine failure without creating a final file', async () => {
    const input = await note()
    const controller = new AbortController()
    await expect(exportSavedMarkdownNote({ ...input, signal: controller.signal }, async engineInput => {
      await writeFile(engineInput.destination, 'Incomplete')
      controller.abort()
      return { warnings: [] }
    })).rejects.toMatchObject({ code: 'cancelled' })
    const failed = new Error('conversion failed')
    await expect(exportSavedMarkdownNote(input, async engineInput => {
      await writeFile(engineInput.destination, 'Incomplete')
      throw failed
    })).rejects.toBe(failed)
    expect(await readdir(dirname(input.source))).toEqual(['Start.md'])
  })
})
