import { mkdir, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { basename, dirname, extname, isAbsolute, relative, resolve, sep } from 'node:path'
import {
  MARKDOWN_EXPORT_COMMENTS_KEY, MARKDOWN_EXPORT_CONVERT_EMBEDDED_DRAWINGS_KEY, MARKDOWN_EXPORT_DIAGRAM_FORMAT_KEY,
  MARKDOWN_EXPORT_DIAGRAM_THEME_KEY, MARKDOWN_EXPORT_FRONTMATTER_KEY, MARKDOWN_EXPORT_RENDER_MERMAID_KEY,
  type SettingsPayload,
} from '../../shared/settings'
import { resolveVaultLinkFile } from '../../shared/vaultLink'
import type { ExportEvent, ExportOptions, ExportRuntime, WikiTargetResolver, exportVault as linkedExportVault } from '../../../vendor/obsidian-export/cli-ts/dist/index.js'
import { readVaultText, withVaultNoteReads, type StagingWrites, type VaultIdentity } from './bundleBoundary'
import { createHostDiagramSessionFactory, MarkdownPreflightCancelled } from './converterSession'

type ExportVault = (options: ExportOptions, runtime?: ExportRuntime, vaultIdentity?: VaultIdentity, stagingWrites?: StagingWrites) =>
  ReturnType<typeof linkedExportVault>
type DiagramEvent = Extract<ExportEvent, { type: 'diagram-render' }>
type FileFailure = Extract<ExportEvent, { type: 'file-failed' }>
export type MarkdownExportProgress = { completed: number; total: number; diagram?: Omit<DiagramEvent, 'type'> }
type ExportBase = {
  vaultRoot: string
  vaultIdentity?: VaultIdentity
  stagingWrites?: StagingWrites & Pick<HostSessionOptions, 'holdForPublication'>
  destination: string
  settings?: MarkdownExportSettings
  signal?: AbortSignal
  onProgress?: (progress: MarkdownExportProgress) => void
  createDiagramSession?: ExportRuntime['createDiagramSession']
}

type ExportInput = ExportBase & { source: string }
type DirectoryInput = ExportBase & { startAt: string; onFileFailure?: (event: FileFailure) => void }

export type MarkdownExportRunner = (input: ExportInput) => Promise<{ warnings: readonly string[] }>
export type MarkdownExportDirectoryRunner = (input: DirectoryInput) => Promise<MarkdownExportDirectoryResult>
export type MarkdownExportDirectoryResult = {
  total: number; written: number; skipped: number; failed: number; warnings: readonly string[]
}

type HostSessionOptions = Parameters<typeof createHostDiagramSessionFactory>[0]
type DiagramServices = Pick<HostSessionOptions, 'converters' | 'resolveTheme' | 'reportAddonFault' | 'prepare'>
export type MarkdownExportSettings = HostSessionOptions['settings'] & Pick<ExportOptions, 'comments' | 'frontmatter'>

export function readMarkdownExportSettings(snapshot: Readonly<SettingsPayload> = {}): MarkdownExportSettings {
  const comments = snapshot[MARKDOWN_EXPORT_COMMENTS_KEY]
  const frontmatter = snapshot[MARKDOWN_EXPORT_FRONTMATTER_KEY]
  const theme = snapshot[MARKDOWN_EXPORT_DIAGRAM_THEME_KEY]
  return {
    convertEmbeddedDrawings: snapshot[MARKDOWN_EXPORT_CONVERT_EMBEDDED_DRAWINGS_KEY] !== false,
    renderMermaid: snapshot[MARKDOWN_EXPORT_RENDER_MERMAID_KEY] === true,
    diagramFormat: snapshot[MARKDOWN_EXPORT_DIAGRAM_FORMAT_KEY] === 'png' ? 'png' : 'svg',
    diagramTheme: theme === 'dark' || theme === 'follow' ? theme : 'light',
    comments: comments === 'convert' || comments === 'strip' ? comments : 'keep',
    frontmatter: frontmatter === 'always' || frontmatter === 'never' ? frontmatter : 'auto',
  }
}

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

function exportOptions(input: ExportBase, startAt: string): ExportOptions {
  // 对齐该 pin 的 arguments.ts：库的 ExportOptions 不补 CLI 缺省值。
  const settings = input.settings ?? readMarkdownExportSettings()
  return {
    source: input.vaultRoot,
    startAt,
    destination: input.destination,
    ignoreFile: '.export-ignore',
    hidden: false,
    noGit: false,
    frontmatter: settings.frontmatter,
    skipTags: [],
    onlyTags: [],
    noRecursiveEmbeds: false,
    preserveMtime: false,
    missingSection: 'skip',
    comments: settings.comments,
    failFast: false,
    hardLinebreaks: false,
    renderers: [],
    diagramFormat: settings.diagramFormat,
    diagramBins: new Map(),
  }
}

function runtime(input: ExportBase, emit: (event: ExportEvent) => void): ExportRuntime {
  return {
    emit, signal: input.signal, createDiagramSession: input.createDiagramSession,
    createWikiTargetResolver: files => wikiResolverForVault(input.vaultRoot, files),
  }
}

function propagateSourceFailure(error: unknown, signal?: AbortSignal): void {
  checkCancelled(signal)
  if (error instanceof MarkdownPreflightCancelled) {
    throw new MarkdownExportEngineError('cancelled', 'Markdown export was cancelled', { cause: error })
  }
  const relativePath = outsideVaultAlias(error)
  if (relativePath !== undefined) {
    throw new MarkdownExportEngineError('outside-vault', 'Bundled engine refused a file outside the vault', {
      cause: error, relativePath,
    })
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
    await exportVault(exportOptions(input, input.source), runtime(input, observe), input.vaultIdentity, input.stagingWrites)
  } catch (error) {
    propagateSourceFailure(error, input.signal)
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

export async function exportStagedDirectory(exportVault: ExportVault, input: DirectoryInput): Promise<MarkdownExportDirectoryResult> {
  checkCancelled(input.signal)
  let total: number | undefined
  let written = 0
  let skipped = 0
  let ended = false
  let inconsistent = false
  const warnings = new Set<string>()
  const processed = new Set<string>()
  const failed = new Set<string>()

  function observe(event: ExportEvent): void {
    if (input.signal?.aborted || inconsistent) return
    if (ended) {
      inconsistent = true
      return
    }
    switch (event.type) {
      case 'warning':
        // 同一个图稿可能被多篇笔记嵌入，只保留同一诊断一次。
        warnings.add(event.message)
        return
      case 'diagram-render':
        input.onProgress?.({ completed: processed.size, total: total ?? 0,
          diagram: { language: event.language, index: event.index, total: event.total } })
        return
      case 'start':
        if (total !== undefined || !Number.isSafeInteger(event.total) || event.total < 0) inconsistent = true
        else {
          total = event.total
          input.onProgress?.({ completed: 0, total })
        }
        return
      case 'file-done':
      case 'file-skipped':
      case 'file-failed': {
        const suffix = relative(input.startAt, event.path)
        if (total === undefined || processed.size >= total || processed.has(event.path) || !suffix ||
          suffix === '..' || suffix.startsWith('..' + sep) || isAbsolute(suffix)) {
          inconsistent = true
          return
        }
        processed.add(event.path)
        if (event.type === 'file-done') written++
        if (event.type === 'file-skipped') skipped++
        if (event.type === 'file-failed') {
          failed.add(event.path)
          input.onFileFailure?.(event)
        }
        input.onProgress?.({ completed: processed.size, total })
        return
      }
      case 'end':
        if (total === undefined || processed.size !== total || failed.size !== event.failed.length ||
          new Set(event.failed).size !== failed.size || event.failed.some(path => !failed.has(path))) inconsistent = true
        else ended = true
    }
  }

  try {
    await exportVault(exportOptions(input, input.startAt), runtime(input, observe), input.vaultIdentity, input.stagingWrites)
  } catch (error) {
    propagateSourceFailure(error, input.signal)
    // 上游先发 end，再为普通文件失败抛出聚合错误。完整事件仍能给出准确汇总。
    if (!ended || inconsistent || failed.size === 0) {
      throw new MarkdownExportEngineError('failed', errorMessage(error), { cause: error })
    }
  }
  checkCancelled(input.signal)
  if (inconsistent || !ended || total === undefined) {
    throw new MarkdownExportEngineError('failed', 'Bundled engine did not confirm the directory export')
  }
  return { total, written, skipped, failed: failed.size, warnings: [...warnings] }
}

function createRunner<T extends ExportBase, R>(
  extensionPath: string, exportStaged: (engine: ExportVault, input: T) => Promise<R>, services?: DiagramServices,
): (input: T) => Promise<R> {
  const path = resolve(extensionPath, 'out', 'markdownExportEngine.cjs')
  let exportVault: ExportVault | undefined
  return async (input) => {
    checkCancelled(input.signal)
    const engine = exportVault ??= loadExportVault(path)
    // 没有宿主读取且没有预检身份的调用，由 bundle 自己锁定库根。
    if (!input.vaultIdentity && (!services || input.createDiagramSession)) return exportStaged(engine, input)
    const createDiagramSession = input.createDiagramSession ?? (services && createHostDiagramSessionFactory({
      ...services, vaultRoot: input.vaultRoot, settings: input.settings ?? readMarkdownExportSettings(), readFileText: readVaultText,
      holdForPublication: input.stagingWrites?.holdForPublication,
      async writeBytes(file, bytes, signal) {
        signal?.throwIfAborted()
        await mkdir(dirname(file), { recursive: true })
        await writeFile(file, bytes, { flag: 'wx', signal })
      },
    }))
    try {
      // 宿主转换器和独立引擎的 AsyncLocalStorage 不共享；两边分别记录拒绝原因。
      return await withVaultNoteReads(input.vaultRoot, vaultIdentity =>
        exportStaged(engine, { ...input, createDiagramSession, vaultIdentity }), input.vaultIdentity)
    } catch (error) {
      propagateSourceFailure(error, input.signal)
      throw error
    }
  }
}

/** 只在开始导出时载入宿主构建产物；写入目标是调用方未发布的暂存文件。 */
export function createMarkdownExportRunner(extensionPath: string, services?: DiagramServices): MarkdownExportRunner {
  return createRunner(extensionPath, exportStagedNote, services)
}

export function createMarkdownExportDirectoryRunner(extensionPath: string, services?: DiagramServices): MarkdownExportDirectoryRunner {
  return createRunner(extensionPath, exportStagedDirectory, services)
}
