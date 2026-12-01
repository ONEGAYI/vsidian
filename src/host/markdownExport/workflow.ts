import { constants, copyFileSync } from 'node:fs'
import { lstat, mkdtemp, readdir, realpath, rm, stat } from 'node:fs/promises'
import { basename, dirname, extname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { isMarkdownFilePath } from '../../shared/pdfExportBatch'
import type { MarkdownExportRunner } from './engine'

type WorkflowInput = Omit<Parameters<MarkdownExportRunner>[0], 'vaultRoot'> & {
  workspaceRoot: string
  beforeRun?(): void
  onCleanupError?(error: unknown): void
}

type WorkflowErrorCode = 'cancelled' | 'invalid-source' | 'unsupported-source' | 'outside-vault' |
  'invalid-destination' | 'output-exists'

export class MarkdownExportWorkflowError extends Error {
  constructor(readonly code: WorkflowErrorCode, readonly relativePath?: string) {
    super(code)
    this.name = 'MarkdownExportWorkflowError'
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

async function findVaultRoot(source: string, workspaceRoot: string, signal?: AbortSignal): Promise<string> {
  for (let folder = dirname(source); ; folder = dirname(folder)) {
    throwIfCancelled(signal)
    try {
      if ((await stat(join(folder, '.obsidian'))).isDirectory()) return folder
    } catch (error) {
      if (!hasCode(error, 'ENOENT')) throw error
    }
    if (relative(workspaceRoot, folder) === '') return workspaceRoot
  }
}

/** 引擎不递归目录链接，但会索引链接到笔记的路径。先核对这些链接的真实归属，
 * 不复制引擎的忽略规则，也不读取任何笔记内容。 */
async function verifyVaultLinks(vaultRoot: string, signal?: AbortSignal): Promise<void> {
  const directories = [vaultRoot]
  while (directories.length) {
    throwIfCancelled(signal)
    const directory = directories.pop()!
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      throwIfCancelled(signal)
      const path = join(directory, entry.name)
      if (entry.isSymbolicLink()) {
        if (!isMarkdownExportSource(entry.name)) continue
        const target = await realpath(path).catch(error => {
          if (isMissingPath(error)) return undefined // 悬空链接没有可读取的目标。
          throw error
        })
        throwIfCancelled(signal)
        if (target !== undefined && !isWithinRoot(relative(vaultRoot, target))) {
          throw new MarkdownExportWorkflowError('outside-vault', relative(vaultRoot, path))
        }
      } else if (entry.isDirectory()) {
        directories.push(path)
      }
    }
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
  const vaultRoot = await findVaultRoot(source, root, input.signal)
  const canonicalVaultRoot = await realpath(vaultRoot).catch(invalidSourceIfMissing)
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
  await verifyVaultLinks(canonicalVaultRoot, input.signal)
  throwIfCancelled(input.signal)
  const parent = dirname(destination)
  const staging = await mkdtemp(join(parent, '.vsidian-markdown-export-'))
  if (dirname(staging) !== parent) throw new Error('The temporary export directory escaped its destination parent.')
  try {
    throwIfCancelled(input.signal)
    beforeRun?.()
    const stagedFile = join(staging, basename(destination))
    const result = await run({ ...processInput, source, vaultRoot, destination: stagedFile })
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
