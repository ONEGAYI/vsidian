import { AsyncLocalStorage } from 'node:async_hooks'
import { constants, lstatSync, statSync, unlinkSync, type BigIntStats } from 'node:fs'
import { lstat, open, realpath, stat, writeFile as fsWriteFile, type FileHandle } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { pipeline } from 'node:stream/promises'

export { mkdir, stat, utimes } from 'node:fs/promises'

class OutsideVaultNoteError extends Error {
  readonly code = 'VSIDIAN_NOTE_OUTSIDE_VAULT'

  constructor(readonly relativePath: string) {
    super('Cannot read or copy a file outside the export vault')
  }
}

export type VaultIdentity = {
  canonicalRoot: string
  dev: bigint
  ino: bigint
}

export type StagingWrites = {
  exclusiveOutput?: boolean
  onOutputChanged?(error: Error): void
}

type ReadScope = VaultIdentity & {
  root: string
  refusal?: OutsideVaultNoteError
  stagingWrites?: StagingWrites
}

const noteReads = new AsyncLocalStorage<ReadScope>()

function isVaultRelative(path: string): boolean {
  return path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path)
}

function refuse(scope: ReadScope, file: string): never {
  const alias = relative(scope.root, file)
  const canonicalAlias = relative(scope.canonicalRoot, file)
  const diagnostic = isVaultRelative(alias) ? alias || '.' :
    isVaultRelative(canonicalAlias) ? canonicalAlias || '.' : basename(file)
  throw scope.refusal ??= new OutsideVaultNoteError(diagnostic)
}

function requireVaultPath(scope: ReadScope, file: string, canonicalFile: string): void {
  if (!isVaultRelative(relative(scope.canonicalRoot, canonicalFile))) refuse(scope, file)
}

const SOURCE_FLAGS = constants.O_RDONLY | (process.platform === 'win32' ? 0 :
  (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))
const sameEntry = (left: Pick<BigIntStats, 'dev' | 'ino'>, right: BigIntStats) => left.dev === right.dev && left.ino === right.ino

async function plainDirectory(scope: ReadScope, directory: string, file: string): Promise<BigIntStats> {
  const info = await lstat(directory, { bigint: true }).catch(() => refuse(scope, file))
  if (!info.isDirectory() || info.isSymbolicLink()) refuse(scope, file)
  return info
}

async function checkVaultRoot(scope: ReadScope, file: string): Promise<void> {
  if (!sameEntry(scope, await plainDirectory(scope, scope.canonicalRoot, file))) refuse(scope, file)
  // 单篇可从别名工作区发起；别名只能指向已锁定的真实库根。
  if (relative(scope.root, scope.canonicalRoot)) {
    const current = await realpath(scope.root).catch(() => refuse(scope, file))
    if (relative(scope.canonicalRoot, current)) refuse(scope, file)
  }
}

function requireRegularFile(info: BigIntStats): void {
  if (info.isFile()) return
  throw Object.assign(new Error('Export source is not a regular file'), { code: info.isDirectory() ? 'EISDIR' : 'EINVAL' })
}

async function openValidatedFile(scope: ReadScope, file: string, signal?: AbortSignal): Promise<FileHandle> {
  signal?.throwIfAborted()
  await checkVaultRoot(scope, file)
  const alias = relative(scope.root, file)
  const requested = isVaultRelative(alias) ? join(scope.canonicalRoot, alias) : file
  requireVaultPath(scope, file, requested)
  const parents = new Map<string, BigIntStats>()
  async function recordParents(path: string): Promise<void> {
    let directory = scope.canonicalRoot
    for (const name of relative(directory, path).split(sep).slice(0, -1)) {
      directory = join(directory, name)
      if (!parents.has(directory)) parents.set(directory, await plainDirectory(scope, directory, file))
    }
  }
  async function checkParents(): Promise<void> {
    await checkVaultRoot(scope, file)
    for (const [directory, info] of parents) {
      if (!sameEntry(info, await plainDirectory(scope, directory, file))) refuse(scope, file)
    }
  }

  // 先走请求路径的父链，不能靠 realpath 擦除其中的符号链接或 junction。
  await recordParents(requested)
  const canonicalFile = await realpath(file)
  requireVaultPath(scope, file, canonicalFile)
  await recordParents(canonicalFile)
  let handle: FileHandle | undefined
  try {
    // 先拒绝目录/特殊文件；POSIX 下即使末段被换成 FIFO，O_NONBLOCK 也不会卡住 open。
    const before = await lstat(canonicalFile, { bigint: true })
    requireRegularFile(before)
    signal?.throwIfAborted()
    handle = await open(canonicalFile, SOURCE_FLAGS)
    const opened = await handle.stat({ bigint: true })
    await checkParents()
    const named = await lstat(canonicalFile, { bigint: true })
    const currentPath = await realpath(file)
    requireVaultPath(scope, file, currentPath)
    requireRegularFile(opened)
    if (!named.isFile() || !sameEntry(before, opened) || !sameEntry(opened, named) || relative(canonicalFile, currentPath)) {
      throw Object.assign(new Error('Export source changed while opening'), { code: 'ESTALE' })
    }
    signal?.throwIfAborted()
    return handle
  } catch (error) {
    await handle?.close().catch(() => {})
    // O_NOFOLLOW 拒绝打开等情况也要保留库外错误，不能被上游降级成普通读失败。
    if (!(error instanceof OutsideVaultNoteError) && !signal?.aborted) {
      await checkParents()
      const currentPath = await realpath(file).catch(() => undefined)
      if (currentPath !== undefined) requireVaultPath(scope, file, currentPath)
    }
    throw error
  }
}

/** 宿主与 bundle 分别保存读取作用域，但不得重选已经预检的库根。 */
export async function withVaultNoteReads<T>(
  root: string, run: (identity: VaultIdentity) => Promise<T>, expectedIdentity?: VaultIdentity, stagingWrites?: StagingWrites,
): Promise<T> {
  const canonicalRoot = await realpath(root).catch(error => {
    if (expectedIdentity) throw new OutsideVaultNoteError('.')
    throw error
  })
  const info = await stat(root, { bigint: true }).catch(error => {
    if (expectedIdentity) throw new OutsideVaultNoteError('.')
    throw error
  })
  const identity = expectedIdentity ?? { canonicalRoot, dev: info.dev, ino: info.ino }
  if (!info.isDirectory() || relative(identity.canonicalRoot, canonicalRoot) || !sameEntry(identity, info)) {
    throw new OutsideVaultNoteError('.')
  }
  const scope: ReadScope = { root, ...identity, stagingWrites }
  await checkVaultRoot(scope, root)
  return noteReads.run(scope, async () => {
    try {
      return await run(identity)
    } finally {
      // 引擎可能包装或降级读取失败；向宿主保留明确的拒绝原因。
      if (scope.refusal) throw scope.refusal
    }
  })
}

function activeScope(): ReadScope {
  const scope = noteReads.getStore()
  if (!scope) throw new Error('Markdown export source access outside its export scope')
  return scope
}

/** 仅接在锁定引擎的笔记读写和附件复制入口，不改变扫描与忽略规则。 */
export async function readFile(file: string, options?: { signal?: AbortSignal }): Promise<Buffer> {
  const handle = await openValidatedFile(activeScope(), file, options?.signal)
  try {
    return await handle.readFile(options)
  } finally {
    await handle.close()
  }
}

export function writeFile(...[file, data, options]: Parameters<typeof fsWriteFile>): Promise<void> {
  if (!noteReads.getStore()?.stagingWrites?.exclusiveOutput) return fsWriteFile(file, data, options)
  const writeOptions = typeof options === 'string' ? { encoding: options } : options
  return fsWriteFile(file, data, { ...writeOptions, flag: 'wx' })
}

function recordOutputParents(dest: string) {
  const paths: string[] = []
  for (let path = dirname(resolve(dest)); ; path = dirname(path)) {
    paths.push(path)
    if (dirname(path) === path) break
  }
  return paths.reverse().map(path => [path, statSync(path, { bigint: true })] as const)
}

function ownsPartialCopy(dest: string, info: BigIntStats | undefined, parents: ReturnType<typeof recordOutputParents>): boolean {
  if (!info) return false
  try {
    for (const [path, original] of parents) {
      const current = statSync(path, { bigint: true })
      if (!current.isDirectory() || !sameEntry(original, current)) return false
    }
    const named = lstatSync(dest, { bigint: true, throwIfNoEntry: false })
    return !!named?.isFile() && sameEntry(info, named)
  } catch {
    return false
  }
}

export async function copyFile(src: string, dest: string, mode = 0): Promise<void> {
  const scope = activeScope()
  const source = await openValidatedFile(scope, src)
  try {
    // FICLONE 可回退到普通复制；强制克隆不能通过已打开的句柄实现。
    if (mode & constants.COPYFILE_FICLONE_FORCE) {
      throw Object.assign(new Error('Cloning through a validated export handle is unsupported'), { code: 'ENOTSUP' })
    }
    const parents = recordOutputParents(dest)
    const exclusive = scope.stagingWrites?.exclusiveOutput || (mode & constants.COPYFILE_EXCL)
    const output = await open(dest, exclusive ? 'wx' : 'w')
    let info: BigIntStats | undefined
    try {
      try {
        info = await output.stat({ bigint: true })
        await pipeline(source.createReadStream(), output.createWriteStream())
      } finally {
        await output.close()
      }
    } catch (error) {
      // 独占打开失败在此块之外，不可删除已存在的目标。
      if (!ownsPartialCopy(dest, info, parents)) {
        const changed = Object.assign(new Error('Cannot verify the identity of the partial export copy: ' + dest, { cause: error }), {
          code: 'ESTALE',
        })
        scope.stagingWrites?.onOutputChanged?.(changed)
        throw changed
      }
      // 复验与删除在同一同步段，中间不再让出执行权。
      unlinkSync(dest)
      throw error
    }
  } finally {
    await source.close()
  }
}

export async function readVaultText(file: string, signal?: AbortSignal): Promise<string> {
  return (await readFile(file, { signal })).toString('utf8')
}
