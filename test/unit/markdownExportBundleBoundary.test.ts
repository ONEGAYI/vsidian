import { constants, renameSync, writeFileSync } from 'node:fs'
import fs, { type FileHandle } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { Readable } from 'node:stream'
import { afterEach, expect, it, vi } from 'vitest'
import { copyFile, readFile, withVaultNoteReads, writeFile } from '../../src/host/markdownExport/bundleBoundary'

const io = vi.hoisted(() => ({
  opened: [] as FileHandle[],
  beforeOpen: undefined as ((file: string) => void | Promise<void>) | undefined,
  afterOpen: undefined as ((file: string, handle: FileHandle) => void | Promise<void>) | undefined,
}))
vi.mock('node:fs/promises', async importOriginal => {
  const actual = await importOriginal<typeof import('node:fs/promises')>()
  return {
    ...actual,
    async open(file: string, flags: number | string) {
      await io.beforeOpen?.(file)
      const handle = await actual.open(file, flags)
      io.opened.push(handle)
      try {
        await io.afterOpen?.(file, handle)
        return handle
      } catch (error) {
        await handle.close()
        throw error
      }
    },
  }
})

const temporaryRoots: string[] = []
const temp = resolve(tmpdir())
afterEach(async () => {
  io.opened.length = 0
  io.beforeOpen = undefined
  io.afterOpen = undefined
  for (const root of temporaryRoots.splice(0)) await fs.rm(root, { recursive: true, force: true })
})

async function fixture() {
  const parent = await fs.mkdtemp(join(temp, 'vsidian-export-boundary-'))
  temporaryRoots.push(parent)
  const vault = join(parent, 'vault')
  const source = join(vault, 'Note.md')
  const output = join(parent, 'output.bin')
  const original = Buffer.concat([Buffer.alloc(144 * 1024, 0x88), Buffer.from('End')])
  await fs.mkdir(vault)
  await fs.writeFile(source, original)
  return { parent, vault, source, output, original }
}

it('rejects a new directory at the same path as the preflight vault', async () => {
  const { vault, source } = await fixture()
  const canonicalRoot = await fs.realpath(vault)
  const { dev, ino } = await fs.stat(vault, { bigint: true })
  await fs.rename(vault, vault + '-old')
  await fs.mkdir(vault)
  await fs.writeFile(source, 'Replacement vault')
  const run = vi.fn(() => readFile(source))
  await expect(withVaultNoteReads(vault, run, { canonicalRoot, dev, ino }))
    .rejects.toMatchObject({ code: 'VSIDIAN_NOTE_OUTSIDE_VAULT', relativePath: '.' })
  expect(run).not.toHaveBeenCalled()
})

it.each(['outside', 'inside'])('refuses a linked intermediate directory (%s the vault) before opening the file', async location => {
  const { parent, vault } = await fixture()
  const alias = join(vault, 'a', 'Linked')
  const target = join(location === 'inside' ? vault : parent, 'Target')
  await fs.mkdir(join(vault, 'a'))
  await fs.mkdir(target)
  await fs.writeFile(join(target, 'Note.md'), 'Do not read through this alias')
  await fs.symlink(target, alias, process.platform === 'win32' ? 'junction' : 'dir')
  await expect(withVaultNoteReads(vault, () => readFile(join(alias, 'Note.md'))))
    .rejects.toMatchObject({ code: 'VSIDIAN_NOTE_OUTSIDE_VAULT', relativePath: join('a', 'Linked', 'Note.md') })
  expect(io.opened).toEqual([])
})

it('detects a replaced ancestor even if the opened file and the final path still identify the same inode', async () => {
  const { vault, source } = await fixture()
  const ancestor = join(vault, 'Directory')
  const child = join(ancestor, 'Child')
  const note = join(child, 'Note.md')
  await fs.mkdir(child, { recursive: true })
  await fs.writeFile(source, 'Original file')
  await fs.link(source, note)
  io.beforeOpen = async () => {
    await fs.rename(ancestor, join(vault, 'Parked'))
    await fs.mkdir(child, { recursive: true })
    await fs.link(source, note)
  }
  await expect(withVaultNoteReads(vault, () => readFile(note)))
    .rejects.toMatchObject({ code: 'VSIDIAN_NOTE_OUTSIDE_VAULT', relativePath: join('Directory', 'Child', 'Note.md') })
  expect(io.opened.map(handle => handle.fd)).toEqual([-1])
})

it('reads through the validated handle even if the name changes after validation', async () => {
  const { vault, source, original } = await fixture()
  const replaced = vi.fn()
  const signal = new AbortController().signal
  io.afterOpen = (_file, handle) => {
    const read = handle.readFile.bind(handle)
    vi.spyOn(handle, 'readFile').mockImplementation(async options => {
      replaced(options)
      await fs.rename(source, source + '.original')
      await fs.writeFile(source, 'Replacement')
      return read(options)
    })
  }
  await expect(withVaultNoteReads(vault, () => readFile(source, { signal }))).resolves.toEqual(original)
  expect(replaced).toHaveBeenCalledExactlyOnceWith({ signal })
  expect(io.opened.map(handle => handle.fd)).toEqual([-1])
})

it('copies binary data from the validated handle instead of reopening the source path', async () => {
  const { vault, source, output, original } = await fixture()
  const streamed = vi.fn()
  io.afterOpen = (file, handle) => {
    if (file !== source) return
    const createReadStream = handle.createReadStream.bind(handle)
    vi.spyOn(handle, 'createReadStream').mockImplementation(options => {
      streamed()
      renameSync(source, source + '.original')
      writeFileSync(source, 'Unexpected replacement')
      return createReadStream(options)
    })
  }
  await withVaultNoteReads(vault, () => copyFile(source, output, constants.COPYFILE_EXCL))
  expect(streamed).toHaveBeenCalledTimes(1)
  expect(await fs.readFile(output)).toEqual(original)
  expect(io.opened.map(handle => handle.fd)).toEqual([-1, -1])
  await expect(withVaultNoteReads(vault, () => copyFile(source, output, constants.COPYFILE_EXCL)))
    .rejects.toMatchObject({ code: 'EEXIST' })
  expect(await fs.readFile(output)).toEqual(original)
  expect(io.opened.at(-1)?.fd).toBe(-1)
})

it('rejects an opened file whose path or identity no longer matches', async () => {
  const { parent, vault, source } = await fixture()
  const outside = join(parent, 'outside')
  const child = join(vault, 'child')
  const selected = join(child, 'Note.md')
  await fs.mkdir(outside)
  await fs.mkdir(child)
  await fs.rename(source, selected)
  await fs.writeFile(join(outside, 'Note.md'), 'Outside vault')
  io.beforeOpen = async () => {
    await fs.rename(child, join(vault, 'saved'))
    await fs.symlink(outside, child, process.platform === 'win32' ? 'junction' : 'dir')
  }
  await expect(withVaultNoteReads(vault, async () => {
    await readFile(selected).catch(() => undefined) // 上游可能包装或吞掉读取错误
  })).rejects.toMatchObject({ code: 'VSIDIAN_NOTE_OUTSIDE_VAULT', relativePath: join('child', 'Note.md') })
  expect(io.opened.map(handle => handle.fd)).toEqual([-1])

  const saved = join(vault, 'saved', 'Note.md')
  io.beforeOpen = undefined
  io.afterOpen = async () => {
    await fs.rename(saved, saved + '.original')
    await fs.writeFile(saved, 'Another in-vault inode')
  }
  await expect(withVaultNoteReads(vault, () => readFile(saved))).rejects.toMatchObject({ code: 'ESTALE' })
  expect(io.opened.at(-1)?.fd).toBe(-1)
})

it('rejects directories and non-regular handles without creating an output file', async () => {
  const { vault, source, output } = await fixture()
  await expect(withVaultNoteReads(vault, () => readFile(vault))).rejects.toMatchObject({ code: 'EISDIR' })
  io.afterOpen = async (_file, handle) => {
    const info = await handle.stat({ bigint: true })
    info.isFile = () => false
    vi.spyOn(handle, 'stat').mockResolvedValue(info)
  }
  await expect(withVaultNoteReads(vault, () => copyFile(source, output))).rejects.toMatchObject({ code: 'EINVAL' })
  await expect(fs.stat(output)).rejects.toMatchObject({ code: 'ENOENT' })
  expect(io.opened.map(handle => handle.fd)).toEqual([-1])
})

it('removes a partial copy on stream failure and closes both handles', async () => {
  const { vault, source, output } = await fixture()
  const failure = new Error('Test read stream failed')
  io.afterOpen = (file, handle) => {
    if (file !== source) return
    vi.spyOn(handle, 'createReadStream').mockReturnValue(Readable.from((async function* () {
      yield Buffer.from('partial')
      throw failure
    })()) as ReturnType<FileHandle['createReadStream']>)
  }
  await expect(withVaultNoteReads(vault, () => copyFile(source, output, constants.COPYFILE_EXCL))).rejects.toBe(failure)
  await expect(fs.stat(output)).rejects.toMatchObject({ code: 'ENOENT' })
  expect(io.opened.map(handle => handle.fd)).toEqual([-1, -1])
})

it.each(['file', 'parent'] as const)('preserves a replacement %s on stream failure', async changed => {
  const { parent, vault, source } = await fixture()
  const dir = join(parent, 'assets')
  const output = join(dir, 'output.bin')
  await fs.mkdir(dir)
  const failure = new Error('Test read stream failed after replacement')
  const onOutputChanged = vi.fn()
  let replaced = false
  io.afterOpen = (file, handle) => {
    if (file === source) {
      vi.spyOn(handle, 'createReadStream').mockReturnValue(Readable.from((async function* () {
        throw failure
      })()) as ReturnType<FileHandle['createReadStream']>)
    }
    if (file !== output) return
    const close = handle.close.bind(handle)
    vi.spyOn(handle, 'close').mockImplementation(async () => {
      await close()
      if (replaced) return
      replaced = true
      if (changed === 'file') {
        await fs.rename(output, output + '.partial')
        await fs.writeFile(output, 'Replacement')
      } else {
        const parked = dir + '.parked'
        await fs.rename(dir, parked)
        await fs.mkdir(dir)
        // 即使末段仍是同一 inode，也不能通过被换绑的父目录删除。
        await fs.link(join(parked, 'output.bin'), output)
      }
    })
  }
  await expect(withVaultNoteReads(vault, () => copyFile(source, output), undefined, { exclusiveOutput: true, onOutputChanged }))
    .rejects.toMatchObject({ code: 'ESTALE', cause: failure })
  expect(onOutputChanged).toHaveBeenCalledOnce()
  expect(await fs.readFile(output, 'utf8')).toBe(changed === 'file' ? 'Replacement' : '')
  expect(io.opened.map(handle => handle.fd)).toEqual([-1, -1])
})

it.each(['attachment', 'note'] as const)('does not overwrite an existing %s destination in exclusive staging', async kind => {
  const { parent, vault, source, output } = await fixture()
  await fs.writeFile(output, 'First original')
  // 在不区分大小写的卷上，直接验证仅拼写大小写不同的两个原件。
  const uppercase = join(parent, 'OUTPUT.BIN')
  const conflicting = await fs.realpath(uppercase).then(() => uppercase, () => output)
  const write = () => kind === 'attachment' ? copyFile(source, conflicting) : writeFile(conflicting, 'Second original', {})
  await expect(withVaultNoteReads(vault, write, undefined, { exclusiveOutput: true }))
    .rejects.toMatchObject({ code: 'EEXIST' })
  expect(await fs.readFile(output, 'utf8')).toBe('First original')
})
