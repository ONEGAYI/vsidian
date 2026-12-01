import { mkdir, mkdtemp, readFile, readdir, rm, rmdir, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { exportSavedMarkdownNote } from '../../src/host/markdownExport/workflow'

const tempRoots: string[] = []
const tempDirectory = resolve(tmpdir())
afterEach(async () => {
  for (const root of tempRoots.splice(0)) {
    if (dirname(root) !== tempDirectory) throw new Error('Unexpected export test directory')
    await rm(root, { recursive: true, force: true })
  }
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

async function linkWithMarkdownName(target: string, path: string): Promise<void> {
  try {
    await symlink(target, path, 'file')
  } catch (error) {
    if (process.platform !== 'win32' || (error as NodeJS.ErrnoException).code !== 'EPERM') throw error
    // A Windows runner without file-link privileges can still exercise the .md
    // entry's link resolution using an identical lexical name on a junction.
    await linkDirectory(dirname(target), path)
  }
}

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

  it('checks other Markdown link entries in the selected vault before creating staging', async () => {
    const input = await note()
    const other = join(input.workspaceRoot, 'Neighbor')
    await mkdir(other)
    const target = join(other, 'Note.md')
    await writeFile(target, '# Fixture')
    const relativePath = join('Topics', 'Alias.md')
    await linkWithMarkdownName(target, join(input.vaultRoot, relativePath))
    const destination = join(input.workspaceRoot, 'not-yet-created', 'Copy.md')
    const runner = vi.fn()

    await expect(exportSavedMarkdownNote({ ...input, destination }, runner))
      .rejects.toMatchObject({ code: 'outside-vault', relativePath })
    expect(runner).not.toHaveBeenCalled()
  })

  it('allows in-vault and dangling link entries, and does not recurse into linked directories', async () => {
    const input = await note()
    await linkWithMarkdownName(input.source, join(input.vaultRoot, 'In-vault.md'))
    const gone = join(input.vaultRoot, 'Removed')
    await mkdir(gone)
    await linkWithMarkdownName(join(gone, 'Missing.md'), join(input.vaultRoot, 'Dangling.md'))
    await rmdir(gone)
    const other = join(input.workspaceRoot, 'Neighbor')
    await mkdir(other)
    const otherNote = join(other, 'Note.md')
    await writeFile(otherNote, '# Fixture')
    await linkWithMarkdownName(otherNote, join(other, 'Alias.md'))
    await linkDirectory(other, join(input.vaultRoot, 'Linked directory'))

    const runner = vi.fn(writeStagedCopy)
    await expect(exportSavedMarkdownNote(input, runner)).resolves.toEqual({ warnings: [] })
    expect(runner).toHaveBeenCalledOnce()
    expect(await readFile(input.destination, 'utf8')).toBe('Export')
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
