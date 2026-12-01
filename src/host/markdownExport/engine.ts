import { createRequire } from 'node:module'
import { basename, dirname, extname, resolve } from 'node:path'
import { resolveVaultLinkFile } from '../../shared/vaultLink'
import type { ExportEvent, ExportOptions, WikiTargetResolver, exportVault as linkedExportVault } from '../../../vendor/obsidian-export/cli-ts/dist/index.js'

type ExportVault = typeof linkedExportVault
type Progress = { completed: number; total: number }
type ExportInput = {
  vaultRoot: string
  source: string
  destination: string
  signal?: AbortSignal
  onProgress?: (progress: Progress) => void
}

export type MarkdownExportRunner = (input: ExportInput) => Promise<{ warnings: readonly string[] }>

type ErrorCode = 'cancelled' | 'failed' | 'skipped' | 'engine-unavailable' | 'outside-vault'

export class MarkdownExportEngineError extends Error {
  readonly code: ErrorCode
  readonly relativePath?: string

  constructor(code: ErrorCode, message: string, options?: ErrorOptions & { relativePath?: string }) {
    super(message, options)
    this.name = 'MarkdownExportEngineError'
    this.code = code
    this.relativePath = options?.relativePath
  }
}

const errorMessage = (error: unknown): string => error instanceof Error ? error.message : String(error)

function outsideVaultAlias(error: unknown): string | undefined {
  // 宿主和引擎分别打包，不依赖对方的 Error 子类。
  if (error && typeof error === 'object' && 'code' in error &&
    error.code === 'VSIDIAN_NOTE_OUTSIDE_VAULT' && 'relativePath' in error && typeof error.relativePath === 'string') {
    return error.relativePath
  }
}

function checkCancelled(signal: AbortSignal | undefined): void {
  if (signal?.aborted) throw new MarkdownExportEngineError('cancelled', 'Markdown export was cancelled', { cause: signal.reason })
}

function loadExportVault(path: string): ExportVault {
  try {
    const asset: unknown = createRequire(path)(path)
    if (!asset || typeof asset !== 'object' || !('exportVault' in asset) || typeof asset.exportVault !== 'function') {
      throw new Error('Missing exportVault from the bundled library')
    }
    return asset.exportVault as ExportVault
  } catch (error) {
    throw new MarkdownExportEngineError('engine-unavailable', 'Unable to load ' + path + ': ' + errorMessage(error), { cause: error })
  }
}

function singleNoteOptions(input: ExportInput): ExportOptions {
  // 对齐该 pin 的 arguments.ts：库的 ExportOptions 不补 CLI 缺省值。
  return {
    source: input.vaultRoot,
    startAt: input.source,
    destination: input.destination,
    ignoreFile: '.export-ignore',
    hidden: false,
    noGit: false,
    frontmatter: 'auto',
    skipTags: [],
    onlyTags: [],
    noRecursiveEmbeds: false,
    preserveMtime: false,
    missingSection: 'skip',
    comments: 'keep',
    failFast: false,
    hardLinebreaks: false,
    renderers: [],
    diagramFormat: 'svg',
    diagramBins: new Map(),
  }
}

function wikiResolverForVault(rootDir: string, files: readonly string[]): WikiTargetResolver {
  const isWindowsHost = process.platform === 'win32'
  const fold = (text: string) => isWindowsHost ? text.toLowerCase() : text
  const pathKey = (file: string) => fold(resolve(file))
  const paths = new Map<string, string | null>()
  const noteNames = new Map<string, string[]>()
  // 使用导出引擎已经筛选的清单，只注入查找端口；不重复扫描，也不把
  // 编辑器允许打开的库外绝对路径纳入导出。
  for (const file of files) {
    const key = pathKey(file)
    paths.set(key, paths.has(key) ? null : file)
    if (fold(extname(file)) !== '.md') continue
    const name = fold(basename(file))
    const matches = noteNames.get(name)
    if (matches) matches.push(file)
    else noteNames.set(name, [file])
  }
  return async (source, file) => {
    const result = await resolveVaultLinkFile(
      file, { docDir: dirname(source), rootDir, isWindowsHost, hasWorkspace: true },
      candidate => paths.get(pathKey(candidate)) ?? null,
      undefined,
      name => ({ candidates: noteNames.get(fold(name)) ?? [], complete: true }),
    )
    if (result.kind === 'target') return { type: 'found', path: result.fsPath }
    return { type: result.kind === 'ambiguous' ? 'ambiguous' : 'missing' }
  }
}

type FileEvent = Extract<ExportEvent, { type: 'file-done' | 'file-skipped' | 'file-failed' }>

async function exportStagedNote(exportVault: ExportVault, input: ExportInput) {
  const warnings: string[] = []
  const state: { started: boolean; ended: boolean; file?: FileEvent; inconsistent?: string } = {
    started: false,
    ended: false,
  }

  function observe(event: ExportEvent): void {
    if (input.signal?.aborted || state.inconsistent) return
    if (state.ended) {
      state.inconsistent = 'Bundled engine emitted an event after completing the export'
      return
    }
    switch (event.type) {
      case 'start':
        if (state.started || event.total !== 1) {
          state.inconsistent = 'Bundled engine did not start a single-note export'
          return
        }
        state.started = true
        input.onProgress?.({ completed: 0, total: 1 })
        return
      case 'warning':
        warnings.push(event.message)
        return
      case 'file-done':
      case 'file-skipped':
      case 'file-failed':
        if (!state.started || state.file || event.path !== input.source) {
          state.inconsistent = 'Bundled engine file result did not match the requested note'
          return
        }
        state.file = event
        input.onProgress?.({ completed: 1, total: 1 })
        return
      case 'end':
        if (!state.file || (state.file.type === 'file-failed'
          ? event.failed.length !== 1 || event.failed[0] !== input.source
          : event.failed.length !== 0)) {
          state.inconsistent = 'Bundled engine completion did not match its file result'
          return
        }
        state.ended = true
        return
    }
  }

  try {
    await exportVault(singleNoteOptions(input), {
      emit: observe, signal: input.signal,
      createWikiTargetResolver: files => wikiResolverForVault(input.vaultRoot, files),
    })
  } catch (error) {
    checkCancelled(input.signal)
    const relativePath = outsideVaultAlias(error)
    if (relativePath !== undefined) {
      throw new MarkdownExportEngineError('outside-vault', 'Bundled engine refused a note outside the vault', {
        cause: error, relativePath,
      })
    }
    throw new MarkdownExportEngineError('failed', errorMessage(error), { cause: error })
  }
  checkCancelled(input.signal)
  if (state.inconsistent || !state.ended || !state.file) {
    throw new MarkdownExportEngineError('failed', state.inconsistent ?? 'Bundled engine did not confirm the exported note')
  }
  if (state.file.type === 'file-failed') throw new MarkdownExportEngineError('failed', state.file.message)
  if (state.file.type === 'file-skipped') throw new MarkdownExportEngineError('skipped', 'Bundled engine skipped the requested note')
  return { warnings }
}

/** 只在开始导出时载入宿主构建产物；写入目标是调用方未发布的暂存文件。 */
export function createMarkdownExportRunner(extensionPath: string): MarkdownExportRunner {
  const path = resolve(extensionPath, 'out', 'markdownExportEngine.cjs')
  let exportVault: ExportVault | undefined
  return async (input) => {
    checkCancelled(input.signal)
    exportVault ??= loadExportVault(path)
    return exportStagedNote(exportVault, input)
  }
}
