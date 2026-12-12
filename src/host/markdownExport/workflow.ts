import {
  closeSync, constants, copyFileSync, fstatSync, linkSync, lstatSync, mkdirSync, openSync, readSync, rmdirSync, unlinkSync,
  writeSync, type BigIntStats,
} from 'node:fs'
import { lstat, mkdtemp, readdir, realpath, rm, stat } from 'node:fs/promises'
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { isMarkdownFilePath } from '../../shared/pdfExportBatch'
import { t } from '../../shared/i18n'
import type { MarkdownPublicationGuard } from './converterSession'
import { MarkdownExportEngineError, type MarkdownExportDirectoryResult, type MarkdownExportDirectoryRunner, type MarkdownExportRunner } from './engine'

type WorkflowInput = Omit<Parameters<MarkdownExportRunner>[0], 'vaultRoot' | 'vaultIdentity' | 'stagingWrites'> & {
  workspaceRoot: string
  beforeRun?(): void
  onCleanupError?(error: unknown): void
}

type WorkflowErrorCode = 'cancelled' | 'invalid-source' | 'unsupported-source' | 'outside-vault' |
  'invalid-destination' | 'destination-inside-source' | 'output-exists'

export class MarkdownExportWorkflowError extends Error {
  constructor(readonly code: WorkflowErrorCode, readonly relativePath?: string) {
    super(code)
    this.name = 'MarkdownExportWorkflowError'
  }
}

type DirectoryResult = MarkdownExportDirectoryResult & { destination: string }
type DirectoryRunnerInput = Parameters<MarkdownExportDirectoryRunner>[0]
type DirectoryWorkflowInput = Omit<DirectoryRunnerInput, 'vaultRoot' | 'vaultIdentity' | 'destination' | 'stagingWrites'> & {
  workspaceRoot: string
  resolvedVaultRoot?: string
  destinationDir: string
  beforeRun?(): void
  onCleanupError?(error: unknown): void
  confirmSubdirectory?(subdirName: string): boolean | PromiseLike<boolean>
  runWithProgress?(execute: (onProgress?: DirectoryRunnerInput['onProgress']) => Promise<DirectoryResult>): PromiseLike<DirectoryResult>
}

export class MarkdownExportDirectoryFailure extends MarkdownExportEngineError {
  constructor(readonly result: MarkdownExportDirectoryResult) {
    super('failed', 'Directory export had ' + result.failed + ' failing file(s); output was not published')
  }
}

/** 当前引擎只转换小写 .md 源文件；另存为仍支持 .md 和 .markdown。 */
export function isMarkdownExportSource(path: string): boolean {
  return extname(path) === '.md'
}

function hasCode(error: unknown, code: string): boolean {
  return error instanceof Error && 'code' in error && error.code === code
}

function isMissingPath(error: unknown): boolean {
  return hasCode(error, 'ENOENT') || hasCode(error, 'ENOTDIR')
}

function invalidSourceIfMissing(error: unknown): never {
  if (isMissingPath(error)) throw new MarkdownExportWorkflowError('invalid-source')
  throw error
}

function isWithinRoot(relativePath: string): boolean {
  return relativePath !== '..' && !relativePath.startsWith('..' + sep) && !isAbsolute(relativePath)
}

function throwIfCancelled(signal?: AbortSignal): void {
  if (signal?.aborted) throw new MarkdownExportWorkflowError('cancelled')
}

export async function findVaultRoot(startFolder: string, workspaceRoot: string, signal?: AbortSignal): Promise<string> {
  const root = resolve(workspaceRoot)
  if (!isWithinRoot(relative(root, startFolder))) throw new MarkdownExportWorkflowError('invalid-source')
  for (let folder = resolve(startFolder); ; folder = dirname(folder)) {
    throwIfCancelled(signal)
    try {
      if ((await stat(join(folder, '.obsidian'))).isDirectory()) return folder
    } catch (error) {
      if (!isMissingPath(error)) throw error
    }
    if (relative(root, folder) === '') return root
  }
}

async function requireNewDestination(destination: string): Promise<void> {
  try {
    await lstat(destination)
  } catch (error) {
    if (hasCode(error, 'ENOENT')) return
    throw error
  }
  throw new MarkdownExportWorkflowError('output-exists')
}

/** 解析当前笔记的库根。引擎只写临时副本；验证成功后才发布，绝不覆盖目的路径。 */
export async function exportSavedMarkdownNote(input: WorkflowInput, run: MarkdownExportRunner) {
  const { workspaceRoot, beforeRun, onCleanupError, ...processInput } = input
  throwIfCancelled(input.signal)
  const source = resolve(input.source)
  const root = resolve(workspaceRoot)
  const destination = resolve(input.destination)
  const relativeSource = relative(root, source)
  if (!isAbsolute(input.source) || !isAbsolute(workspaceRoot) ||
    !relativeSource || !isWithinRoot(relativeSource)) throw new MarkdownExportWorkflowError('invalid-source')
  if (!isMarkdownExportSource(source)) throw new MarkdownExportWorkflowError('unsupported-source')
  if (!isAbsolute(input.destination) || !isMarkdownFilePath(destination)) {
    throw new MarkdownExportWorkflowError('invalid-destination')
  }
  const canonicalRoot = await realpath(root).catch(invalidSourceIfMissing)
  const canonicalSource = await realpath(source).catch(invalidSourceIfMissing)
  throwIfCancelled(input.signal)
  if (!isWithinRoot(relative(canonicalRoot, canonicalSource))) {
    throw new MarkdownExportWorkflowError('outside-vault', relativeSource)
  }
  const vaultRoot = await findVaultRoot(dirname(source), root, input.signal)
  const { canonical: canonicalVaultRoot, info: vaultInfo } = await requireDirectory(vaultRoot, 'invalid-source')
  throwIfCancelled(input.signal)
  if (!isWithinRoot(relative(canonicalRoot, canonicalVaultRoot))) {
    throw new MarkdownExportWorkflowError('outside-vault', relative(root, vaultRoot))
  }
  if (!isWithinRoot(relative(canonicalVaultRoot, canonicalSource))) {
    throw new MarkdownExportWorkflowError('outside-vault', relative(vaultRoot, source))
  }
  const sourceStat = await stat(canonicalSource).catch(invalidSourceIfMissing)
  if (!sourceStat.isFile()) throw new MarkdownExportWorkflowError('invalid-source')

  await requireNewDestination(destination)
  throwIfCancelled(input.signal)
  const parent = dirname(destination)
  const staging = await mkdtemp(join(parent, '.vsidian-markdown-export-'))
  if (dirname(staging) !== parent) throw new Error('The temporary export directory escaped its destination parent.')
  try {
    throwIfCancelled(input.signal)
    beforeRun?.()
    const stagedFile = join(staging, basename(destination))
    const result = await run({
      ...processInput, source, vaultRoot, destination: stagedFile,
      vaultIdentity: { canonicalRoot: canonicalVaultRoot, dev: vaultInfo.dev, ino: vaultInfo.ino },
      stagingWrites: { exclusiveOutput: true },
    })
    throwIfCancelled(input.signal)
    try {
      // 在同一同步段检查取消、独占发布，避免用户取消后才写入正式路径。
      // COPYFILE_EXCL 也保护了转换过程中由其他进程新建的同名文件。
      copyFileSync(stagedFile, destination, constants.COPYFILE_EXCL)
    } catch (error) {
      if (hasCode(error, 'EEXIST')) throw new MarkdownExportWorkflowError('output-exists')
      throw error
    }
    return result
  } finally {
    await rm(staging, { recursive: true, force: true }).catch(error => onCleanupError?.(error))
  }
}

const TEMP_PREFIX = '.vsidian-markdown-export-'

async function requireDirectory(path: string, errorCode: 'invalid-source' | 'invalid-destination'): Promise<{
  canonical: string; info: BigIntStats
}> {
  try {
    const canonical = await realpath(path)
    const info = await lstat(canonical, { bigint: true })
    if (isPlainDirectory(info)) return { canonical, info }
  } catch (error) {
    if (!isMissingPath(error)) throw error
  }
  throw new MarkdownExportWorkflowError(errorCode)
}

function sameEntry(first: BigIntStats, second: BigIntStats): boolean {
  return first.dev === second.dev && first.ino === second.ino
}

function isPlainDirectory(info: BigIntStats): boolean {
  return info.isDirectory() && !info.isSymbolicLink()
}

type PublishedEntry = { path: string; info: BigIntStats; parent?: PublishedEntry }

function changedDestination(path: string) {
  return Object.assign(new MarkdownExportWorkflowError('invalid-destination'), {
    path, message: 'Cannot verify the identity of the export path: ' + path,
  })
}

class StagedEntryChanged extends MarkdownExportWorkflowError {
  constructor(readonly path: string) {
    super('invalid-source')
    this.message = 'Cannot verify the identity of the staged export path: ' + path
  }
}

const changedStaging = (path: string) => new StagedEntryChanged(path)

function assertDirectoryChain(directory?: PublishedEntry, changed = changedDestination): void {
  // 从已复验的根开始，不能只看末段（它可能经被换绑的祖先解析到同名目录）。
  if (!directory) return
  assertDirectoryChain(directory.parent, changed)
  const current = lstatSync(directory.path, { bigint: true, throwIfNoEntry: false })
  if (!current || !isPlainDirectory(current) || !sameEntry(directory.info, current)) {
    throw changed(directory.path)
  }
}

function directoryIdentity(path: string, parent?: PublishedEntry): PublishedEntry {
  const info = lstatSync(path, { bigint: true })
  if (!isPlainDirectory(info)) throw changedDestination(path)
  return { path, info, parent }
}

async function stageDirectory(
  target: PublishedEntry, direct: boolean, onCleanupError?: (error: unknown) => void,
): Promise<PublishedEntry> {
  // 优先与空目标做相邻目录；根盘符或不可写的父目录可在目标内暂存。
  const adjacent = dirname(target.path)
  let parent = target
  let staging: string | undefined
  if (direct && adjacent !== target.path) {
    try {
      const entry = directoryIdentity(adjacent)
      staging = await mkdtemp(join(entry.path, TEMP_PREFIX))
      parent = entry
    } catch (error) {
      if (!['EACCES', 'EPERM', 'EROFS'].some(code => hasCode(error, code))) throw error
    }
  }
  if (staging === undefined) {
    assertDirectoryChain(parent)
    staging = await mkdtemp(join(parent.path, TEMP_PREFIX))
  }
  try {
    assertDirectoryChain(parent)
    return directoryIdentity(staging, parent)
  } catch (error) {
    onCleanupError?.(error)
    throw error
  }
}

const LINK_UNAVAILABLE = ['EXDEV', 'EPERM', 'ENOTSUP', 'EOPNOTSUPP', 'ENOSYS']
const STAGED_FILE_FLAGS = constants.O_RDONLY | (process.platform === 'win32' ? 0 :
  (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0))

function copyIntoHandle(source: number, target: number): void {
  const buffer = Buffer.allocUnsafe(64 * 1024)
  for (let size; (size = readSync(source, buffer)) !== 0;) {
    for (let offset = 0; offset < size;) offset += writeSync(target, buffer, offset, size - offset)
  }
}

async function publishDirectory(
  staging: PublishedEntry, target: PublishedEntry, subdirName?: string, signal?: AbortSignal, onCleanupError?: (error: unknown) => void,
  guard?: MarkdownPublicationGuard,
): Promise<void> {
  const published: PublishedEntry[] = []
  function checkPublication(): void {
    throwIfCancelled(signal)
    if (guard && !guard.current()) throw new MarkdownExportEngineError('failed', t('host.exportPreflight.expired'))
  }
  function createDirectory(parent: PublishedEntry, name: string): PublishedEntry {
    const path = join(parent.path, name)
    assertDirectoryChain(parent)
    mkdirSync(path)
    try {
      assertDirectoryChain(parent)
      const entry = directoryIdentity(path, parent)
      published.push(entry)
      return entry
    } catch (error) {
      onCleanupError?.(error) // 创建后无法证明身份，不登记为可撤销条目。
      throw error
    }
  }
  function copyFile(sourceDir: PublishedEntry, source: string, { path, info, parent }: PublishedEntry): BigIntStats {
    assertDirectoryChain(sourceDir, changedStaging)
    const sourceFd = openSync(source, STAGED_FILE_FLAGS)
    try {
      const opened = fstatSync(sourceFd, { bigint: true })
      assertDirectoryChain(sourceDir, changedStaging)
      if (!opened.isFile() || !sameEntry(info, opened)) throw changedStaging(source)
      assertDirectoryChain(parent)
      const destFd = openSync(path, 'wx')
      let copied: BigIntStats
      try {
        copyIntoHandle(sourceFd, destFd)
      } finally {
        try {
          // 失败的部分写入也从同一目标句柄登记；关闭后才进入回滚。
          copied = fstatSync(destFd, { bigint: true })
          published.push({ path, info: copied, parent })
        } catch (identityError) {
          onCleanupError?.(identityError)
          throw identityError
        } finally {
          closeSync(destFd)
        }
      }
      return copied
    } finally {
      closeSync(sourceFd)
    }
  }
  function publishFile(sourceDir: PublishedEntry, source: string, entry: PublishedEntry): void {
    const { path, info, parent } = entry
    assertDirectoryChain(parent)
    try {
      linkSync(source, path)
    } catch (error) {
      if (!LINK_UNAVAILABLE.some(code => hasCode(error, code))) throw error
      const copied = copyFile(sourceDir, source, entry)
      assertDirectoryChain(parent)
      assertDirectoryChain(sourceDir, changedStaging)
      const named = lstatSync(source, { bigint: true, throwIfNoEntry: false })
      if (!named?.isFile() || !sameEntry(info, named)) throw changedStaging(source)
      const target = lstatSync(path, { bigint: true, throwIfNoEntry: false })
      if (!target?.isFile() || !sameEntry(copied, target)) throw changedDestination(path)
      return
    }
    // 回滚只使用链接前登记的身份，不能认领期间换绑的文件。
    published.push(entry)
    assertDirectoryChain(parent)
    const linked = lstatSync(path, { bigint: true, throwIfNoEntry: false })
    const named = lstatSync(source, { bigint: true, throwIfNoEntry: false })
    assertDirectoryChain(sourceDir, changedStaging)
    if (!named?.isFile() || !sameEntry(info, named)) throw changedStaging(source)
    if (!linked?.isFile() || !sameEntry(info, linked)) throw changedDestination(path)
  }
  async function publishEntries(sourceDir: PublishedEntry, parent: PublishedEntry): Promise<void> {
    const names = await readdir(sourceDir.path)
    const checkParents = () => {
      // 异步返回后先核验路径，不能让同时发生的撤权掩盖暂存目录被替换、误删他人文件。
      assertDirectoryChain(parent)
      assertDirectoryChain(sourceDir, changedStaging)
      checkPublication()
    }
    checkParents()
    for (const name of names) {
      throwIfCancelled(signal)
      const source = join(sourceDir.path, name)
      const staged = lstatSync(source, { bigint: true })
      if (isPlainDirectory(staged)) {
        await publishEntries({ path: source, info: staged, parent: sourceDir }, createDirectory(parent, name))
        checkParents()
      } else if (staged.isFile()) {
        publishFile(sourceDir, source, { path: join(parent.path, name), info: staged, parent })
      } else {
        throw new Error('Unexpected staged export entry: ' + source)
      }
    }
  }
  try {
    checkPublication()
    await publishEntries(staging, subdirName === undefined ? target : createDirectory(target, subdirName))
    checkPublication()
  } catch (error) {
    // Node 18 无相对目录句柄的 *at 操作；逐级核验与删除放在同一同步段。
    for (const { path, info, parent } of published.reverse()) {
      try {
        assertDirectoryChain(parent)
        const current = lstatSync(path, { bigint: true, throwIfNoEntry: false })
        if (!current || !sameEntry(info, current) || (info.isDirectory() ? !isPlainDirectory(current) : current.isDirectory())) {
          throw changedDestination(path)
        }
        if (info.isDirectory()) rmdirSync(path)
        else unlinkSync(path)
      } catch (rollbackError) {
        if (!hasCode(rollbackError, 'ENOTEMPTY')) onCleanupError?.(rollbackError)
      }
    }
    if (hasCode(error, 'EEXIST')) throw new MarkdownExportWorkflowError('output-exists')
    throw error
  }
}

/** 同宿主目录导出的预检、暂存和发布。部分文件失败时只保留诊断，不发布不完整目录。 */
export async function exportSavedMarkdownDirectory(input: DirectoryWorkflowInput, run: MarkdownExportDirectoryRunner): Promise<DirectoryResult> {
  const { workspaceRoot, resolvedVaultRoot, startAt, destinationDir, beforeRun, confirmSubdirectory, runWithProgress,
    onCleanupError, onProgress, ...processInput } = input
  const { signal } = processInput
  throwIfCancelled(signal)
  if (!isAbsolute(workspaceRoot) || !isAbsolute(startAt) || !isWithinRoot(relative(workspaceRoot, startAt))) {
    throw new MarkdownExportWorkflowError('invalid-source')
  }
  if (!isAbsolute(destinationDir)) throw new MarkdownExportWorkflowError('invalid-destination')
  const { canonical: canonicalWorkspace } = await requireDirectory(workspaceRoot, 'invalid-source')
  const { canonical: canonicalStart } = await requireDirectory(startAt, 'invalid-source')
  throwIfCancelled(signal)
  if (!isWithinRoot(relative(canonicalWorkspace, canonicalStart))) {
    throw new MarkdownExportWorkflowError('outside-vault', relative(workspaceRoot, startAt))
  }
  // 命令在确认脏文档前已锁定导出范围，不能在目的地选择之后另选一个库。
  const vault = resolvedVaultRoot ?? await findVaultRoot(startAt, workspaceRoot, signal)
  if (!isAbsolute(vault) || !isWithinRoot(relative(workspaceRoot, vault)) || !isWithinRoot(relative(vault, startAt))) {
    throw new MarkdownExportWorkflowError('invalid-source')
  }
  const { canonical: canonicalVault, info: vaultInfo } = await requireDirectory(vault, 'invalid-source')
  if (!isWithinRoot(relative(canonicalWorkspace, canonicalVault)) || !isWithinRoot(relative(canonicalVault, canonicalStart))) {
    throw new MarkdownExportWorkflowError('outside-vault', relative(vault, startAt) || relative(workspaceRoot, startAt))
  }
  const { canonical: canonicalDestination, info: destinationInfo } = await requireDirectory(destinationDir, 'invalid-destination')
  const target = { path: canonicalDestination, info: destinationInfo }
  if (isWithinRoot(relative(canonicalStart, canonicalDestination)) || isWithinRoot(relative(canonicalVault, canonicalDestination))) {
    throw new MarkdownExportWorkflowError('destination-inside-source')
  }
  const direct = (await readdir(canonicalDestination)).length === 0
  const subdirName = direct ? undefined : basename(resolve(startAt)) + '.export'
  const destination = subdirName ? join(canonicalDestination, subdirName) : canonicalDestination
  if (subdirName) {
    await requireNewDestination(destination)
    throwIfCancelled(signal)
    if (!await confirmSubdirectory?.(subdirName)) throw new MarkdownExportWorkflowError('cancelled')
  }

  async function execute(progress = onProgress): Promise<DirectoryResult> {
    throwIfCancelled(signal)
    const stage = await stageDirectory(target, direct, onCleanupError)
    const staging = stage.path
    let discardStage = true
    let publication: MarkdownPublicationGuard | undefined
    function preserveStage(error: unknown): void {
      discardStage = false
      onCleanupError?.(error)
    }
    try {
      throwIfCancelled(signal)
      beforeRun?.()
      const result = await run({
        ...processInput, vaultRoot: canonicalVault, startAt: canonicalStart, destination: staging, onProgress: progress,
        vaultIdentity: { canonicalRoot: canonicalVault, dev: vaultInfo.dev, ino: vaultInfo.ino },
        stagingWrites: { exclusiveOutput: true, onOutputChanged: preserveStage, holdForPublication: guard => { publication = guard } },
      })
      throwIfCancelled(signal)
      if (result.failed) throw new MarkdownExportDirectoryFailure(result)
      beforeRun?.()
      const current = await requireDirectory(destinationDir, 'invalid-destination')
      if (relative(canonicalDestination, current.canonical) || !sameEntry(destinationInfo, current.info)) {
        throw new MarkdownExportWorkflowError('invalid-destination')
      }
      if (direct) {
        const names = await readdir(destination)
        const ownStage = dirname(staging) === destination ? basename(staging) : undefined
        if (names.some(name => name !== ownStage)) throw new MarkdownExportWorkflowError('output-exists')
      }
      assertDirectoryChain(stage, changedStaging)
      await publishDirectory(stage, target, subdirName, signal, onCleanupError, publication)
      return { ...result, destination: subdirName ? join(destinationDir, subdirName) : destinationDir }
    } catch (error) {
      if (error instanceof StagedEntryChanged) preserveStage(error)
      throw error
    } finally {
      try { await publication?.release() } catch (error) { onCleanupError?.(error) }
      if (discardStage) {
        try {
          assertDirectoryChain(stage)
          await rm(staging, { recursive: true, force: true })
        } catch (error) {
          onCleanupError?.(error)
        }
      }
    }
  }
  return runWithProgress ? runWithProgress(execute) : execute()
}
