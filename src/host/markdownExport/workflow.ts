import { constants, copyFileSync } from 'node:fs'
import { lstat, mkdtemp, rm, stat } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { isMarkdownFilePath } from '../../shared/pdfExportBatch'
import type { MarkdownExportRunner } from './engine'

type WorkflowInput = Omit<Parameters<MarkdownExportRunner>[0], 'vaultRoot'> & {
  workspaceRoot: string
  beforeRun?(): void
  onCleanupError?(error: unknown): void
}

type WorkflowErrorCode = 'cancelled' | 'invalid-source' | 'invalid-destination' | 'output-exists'

export class MarkdownExportWorkflowError extends Error {
  constructor(readonly code: WorkflowErrorCode) {
    super(code)
    this.name = 'MarkdownExportWorkflowError'
  }
}

function hasCode(error: unknown, code: string): boolean {
  return error instanceof Error && 'code' in error && error.code === code
}

function throwIfCancelled(signal?: AbortSignal): void {
  if (signal?.aborted) throw new MarkdownExportWorkflowError('cancelled')
}

async function findVaultRoot(source: string, workspaceRoot: string): Promise<string> {
  for (let folder = dirname(source); ; folder = dirname(folder)) {
    try {
      if ((await stat(join(folder, '.obsidian'))).isDirectory()) return folder
    } catch (error) {
      if (!hasCode(error, 'ENOENT')) throw error
    }
    if (relative(workspaceRoot, folder) === '') return workspaceRoot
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
  if (!isAbsolute(input.source) || !isAbsolute(workspaceRoot) || !isMarkdownFilePath(source) ||
    !relativeSource || relativeSource === '..' || relativeSource.startsWith('..' + sep) ||
    isAbsolute(relativeSource)) throw new MarkdownExportWorkflowError('invalid-source')
  if (!isAbsolute(input.destination) || !isMarkdownFilePath(destination)) {
    throw new MarkdownExportWorkflowError('invalid-destination')
  }
  const sourceStat = await stat(source).catch(error => {
    if (hasCode(error, 'ENOENT') || hasCode(error, 'ENOTDIR')) throw new MarkdownExportWorkflowError('invalid-source')
    throw error
  })
  if (!sourceStat.isFile()) throw new MarkdownExportWorkflowError('invalid-source')

  await requireNewDestination(destination)
  const vaultRoot = await findVaultRoot(source, root)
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
