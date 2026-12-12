import { basename, dirname, extname, isAbsolute, join, relative, sep } from 'node:path'
import { isMap, isScalar, parseDocument } from 'yaml'
import type { DiagramSessionContext, ExportDrawingStatus } from '../../../vendor/obsidian-export/cli-ts/dist/contracts'
import type { AddonExportEmbedTarget, AddonExportFormat, AddonExportTheme } from '../../shared/addonExportApi'
import { t } from '../../shared/i18n'
import type { AddonExportConverterService, AddonExportFaultHandler } from '../addons/addonExportConverters'
import { scanExportFences, type ExportBatch, type ExportFence } from '../exportPreflight'
import type { createExportPreflight } from '../exportPreflightWiring'
import type { MarkdownDiagramSession, MarkdownFence, MarkdownSnapshot } from './fenceSnapshots'

export class MarkdownPreflightCancelled extends Error {}

/** 会话清理后仍须复核已写入暂存区的图片，直到目录发布或回滚结束。 */
export interface MarkdownPublicationGuard {
  current(): boolean
  release(): Promise<void>
}

interface DiagramSettings {
  convertEmbeddedDrawings: boolean
  renderMermaid: boolean
  diagramFormat: AddonExportFormat
  diagramTheme: AddonExportTheme | 'follow'
}

interface HostDiagramSessionOptions {
  converters: AddonExportConverterService
  prepare?: ReturnType<typeof createExportPreflight>
  holdForPublication?(guard: MarkdownPublicationGuard): void
  settings: DiagramSettings
  resolveTheme: (theme: DiagramSettings['diagramTheme']) => AddonExportTheme
  vaultRoot: string
  readFileText: (path: string, signal?: AbortSignal) => Promise<string>
  writeBytes: (path: string, bytes: Uint8Array, signal?: AbortSignal) => Promise<void>
  reportAddonFault?: AddonExportFaultHandler
}

const stemOf = (path: string) => path.slice(0, path.length - extname(path).length)
const withExtension = (path: string, format: AddonExportFormat) => stemOf(path) + '.' + format
const assetKey = (path: string) => path.toLowerCase()
const inScope = (root: string, path: string) => {
  const suffix = relative(root, path)
  return suffix !== '..' && !suffix.startsWith('..' + sep) && !isAbsolute(suffix)
}
const errorText = (error: unknown) => error instanceof Error ? error.message : String(error)
const languageOf = (fence: MarkdownFence) => fence.info.trim().split(/\s+/u, 1)[0].toLowerCase()

/** 用原文件、原行号连接两种解析结果。同码可能重复，未闭合或来源不确定时不能触发授权。 */
function collectFences(
  occurrences: readonly MarkdownFence[], selected: (language: string) => boolean, indices: WeakMap<MarkdownFence, number>,
): ExportFence[] {
  const fences: ExportFence[] = []
  const scans = new Map<MarkdownSnapshot, Map<number, ExportFence>>()
  for (const fence of occurrences) {
    if (!selected(languageOf(fence)) || !fence.origin) continue
    const { snapshot, line } = fence.origin
    let byLine = scans.get(snapshot)
    if (!byLine) {
      byLine = new Map(scanExportFences(snapshot).map(item => [item.line, item]))
      scans.set(snapshot, byLine)
    }
    const item = byLine.get(line)
    if (!item || item.target.info.trim() !== fence.info.trim()) continue
    indices.set(fence, fences.length)
    fences.push(item)
  }
  return fences
}

function retainedCompanion(companions: ReadonlySet<string> | undefined, preferred: AddonExportFormat): string | undefined {
  if (!companions?.size) return undefined
  const paths = [...companions]
  for (const format of [preferred, preferred === 'svg' ? 'png' : 'svg']) {
    const matches = paths.filter(path => extname(path).toLowerCase() === '.' + format)
    if (matches.length) return matches.length === 1 ? matches[0] : undefined
  }
}

function hasExcalidrawFrontmatter(text: string): boolean {
  const opening = /^\uFEFF?---[ \t]*\r?\n/u.exec(text)
  if (!opening) return false
  const frontmatter = text.slice(opening[0].length)
  const closing = /(^|\n)(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/u.exec(frontmatter)
  if (!closing) return false
  try {
    const doc = parseDocument(frontmatter.slice(0, closing.index + closing[1].length))
    return doc.errors.length === 0 && isMap(doc.contents) && doc.contents.items.some(({ key }) =>
      isScalar(key) && key.value === 'excalidraw-plugin')
  } catch {
    return false
  }
}

type EmbeddedFile = Pick<AddonExportEmbedTarget, 'relPath' | 'ext' | 'detectedKind'> & { file: string }

function embedTarget({ file, ...metadata }: EmbeddedFile, text: string): AddonExportEmbedTarget {
  return { kind: 'embed-file', fsPath: file, ...metadata, text }
}

function indexDirectoryOutputs(root: string, files: readonly string[]) {
  const originals = new Map<string, string[]>()
  const directories = new Map<string, string>()
  const generated = new Set<string>()
  for (const file of files) {
    const path = relative(root, file)
    const key = assetKey(path)
    const group = originals.get(key)
    if (group) group.push(file)
    else originals.set(key, [file])
    for (let parent = dirname(path); parent !== '.'; parent = dirname(parent)) {
      const key = assetKey(parent)
      if (directories.has(key)) break
      directories.set(key, parent)
    }
  }

  function companions(file: string): Set<string> {
    const stem = stemOf(file)
    return new Set((['svg', 'png'] as const).flatMap(format =>
      (originals.get(assetKey(relative(root, withExtension(file, format)))) ?? []).filter(original => stemOf(original) === stem)))
  }

  function reserve(preferred: string, {
    alternative, suffixBase = basename(preferred), replace,
  }: { alternative?: string; suffixBase?: string; replace?: ReadonlySet<string> } = {}): string {
    let parent = ''
    const folder = dirname(preferred)
    if (folder !== '.') for (const segment of folder.split(sep)) {
      let candidate = join(parent, segment)
      const isFile = (path: string) => originals.has(assetKey(path)) || generated.has(assetKey(path))
      for (let n = 2; isFile(candidate); n++) candidate = join(parent, `${segment}-${n}`)
      const key = assetKey(candidate)
      // 同一个目录用已登记的拼写，避免在大小写敏感宿主上另建一份。
      parent = directories.get(key) ?? candidate
      directories.set(key, parent)
    }
    const isFree = (path: string, mayReplace = false) => {
      const key = assetKey(path)
      return !directories.has(key) && !generated.has(key) &&
        (originals.get(key)?.every(original => mayReplace && replace?.has(original)) ?? true)
    }
    let path = join(parent, basename(preferred))
    if (!isFree(path, true)) {
      if (alternative) path = join(parent, alternative)
      const stem = stemOf(suffixBase)
      const extension = extname(suffixBase)
      for (let n = 2; !isFree(path); n++) path = join(parent, `${stem}-${n}${extension}`)
    }
    generated.add(assetKey(path))
    return path
  }
  return { companions, reserve }
}

async function openSession(
  { converters, settings, resolveTheme, vaultRoot, readFileText, writeBytes, reportAddonFault, prepare,
    holdForPublication }: HostDiagramSessionOptions,
  context: DiagramSessionContext,
): Promise<MarkdownDiagramSession> {
  const signal = context.signal ?? new AbortController().signal
  signal.throwIfAborted()
  const pool = converters.createExecutionPool({ signal, onAddonFault: reportAddonFault })
  const languages = converters.preflightLanguages()
  const enabled = (language: string) => language === 'mermaid' || language === 'mmd'
    ? settings.renderMermaid : !languages.has(language) || settings.convertEmbeddedDrawings
  const indices = new WeakMap<MarkdownFence, number>()
  const delivered = new Set<number>()
  let batch: ExportBatch | undefined
  const covered = new Set<string>()
  const drawings = new Map<string, ExportDrawingStatus>()
  const fenceAssets = new Map<string, { path: string; writing: Promise<void> }>()
  const relPath = (path: string) => relative(vaultRoot, path).split(sep).join('/')
  const fallback = (file: string, from: AddonExportFormat, to: AddonExportFormat) => {
    context.warn(file, t('host.markdownExport.diagramFormatFallback', { path: relPath(file), from: from.toUpperCase(), to: to.toUpperCase() }))
  }

  async function readEmbed(file: string): Promise<{ text: string } | { readError: string }> {
    try {
      const text = await readFileText(file, signal)
      signal.throwIfAborted()
      return { text }
    } catch (error) {
      signal.throwIfAborted()
      if (error && typeof error === 'object' && 'code' in error && error.code === 'VSIDIAN_NOTE_OUTSIDE_VAULT') throw error
      return { readError: errorText(error) }
    }
  }

  async function identify(file: string): Promise<EmbeddedFile | undefined> {
    signal.throwIfAborted()
    const ext = extname(file).toLowerCase()
    const candidate = { file, relPath: relPath(file), ext }
    if (context.isExcalidrawPath(file)) return { ...candidate, detectedKind: 'excalidraw' }
    const mightMatch = converters.mightMatchEmbedPath(file)
    if (ext !== '.md' && !mightMatch) return undefined
    const read = await readEmbed(file)
    // 未识别文件的读取失败由引擎的正常文件处理报告。
    if ('readError' in read) return undefined
    if (ext === '.md' && hasExcalidrawFrontmatter(read.text)) return { ...candidate, detectedKind: 'excalidraw' }
    if (mightMatch && pool.matchesEmbed(embedTarget(candidate, read.text))) return candidate
  }

  try {
    const theme = context.singleFile ? undefined : resolveTheme(settings.diagramTheme)
    const files = context.singleFile ? [] : context.files.filter(file => inScope(context.startAt, file))
    const outputs = indexDirectoryOutputs(context.startAt, files)
    if (theme !== undefined) {
      const candidates = files.filter(file =>
        context.isExcalidrawPath(file) || extname(file).toLowerCase() === '.md' || converters.mightMatchEmbedPath(file))
      const identified = new Map<string, EmbeddedFile>()
      const stems = new Map<string, number>()
      // 先确定伴生图归属，只保留元数据。转换时逐个读取全文，不囤积图稿。
      for (const file of candidates) {
        const match = await identify(file)
        if (!match) continue
        identified.set(file, match)
        const stem = assetKey(stemOf(file))
        stems.set(stem, (stems.get(stem) ?? 0) + 1)
      }
      for (const [offset, file] of candidates.entries()) {
        const match = identified.get(file)
        if (!match) continue
        signal.throwIfAborted()
        covered.add(file)
        const { relPath: path, detectedKind, ext } = match
        context.emit?.({ type: 'diagram-render', language: detectedKind ?? ext.slice(1), index: offset + 1, total: candidates.length })
        const companions = stems.get(assetKey(stemOf(file))) === 1 ? outputs.companions(file) : undefined
        const companion = retainedCompanion(companions, settings.diagramFormat)
        let degradation:
          | { key: 'embedConversionDisabled' | 'embedConverterUnavailable'; reason?: never }
          | { key: 'embedConversionFailed'; reason: string }
        if (!settings.convertEmbeddedDrawings) {
          degradation = { key: 'embedConversionDisabled' }
        } else if (!converters.mightMatchEmbedPath(file)) {
          degradation = { key: 'embedConverterUnavailable' }
        } else {
          const read = await readEmbed(file)
          if ('readError' in read) {
            degradation = { key: 'embedConversionFailed', reason: read.readError }
          } else {
            const result = await pool.convert({ target: embedTarget(match, read.text), format: settings.diagramFormat, theme })
            signal.throwIfAborted()
            if (result?.ok) {
              const plain = withExtension(file, result.format)
              const qualified = `${file}.${result.format}`
              const asset = outputs.reserve(relative(context.startAt, companions ? plain : qualified), {
                alternative: companions ? basename(qualified) : undefined,
                suffixBase: basename(plain),
                replace: companions,
              })
              await writeBytes(join(context.destination, asset), result.bytes, signal)
              const converted = { kind: 'converted', assetPath: join(context.startAt, asset) } as const
              drawings.set(file, converted)
              for (const companion of companions ?? []) {
                covered.add(companion)
                drawings.set(companion, converted)
              }
              if (result.fellBackFrom) fallback(file, result.fellBackFrom, result.format)
              continue
            }
            degradation = result
              ? { key: 'embedConversionFailed', reason: result.reason }
              : { key: 'embedConverterUnavailable' }
          }
        }
        // 转换期间可能切换语言；确定结果后在同一个同步段取词。
        const warning = t(`host.markdownExport.${degradation.key}`, {
          path, reason: degradation.reason ?? '',
          fallback: companion
            ? t('host.markdownExport.embedFallbackCompanion', { companion: relPath(companion) })
            : t('host.markdownExport.embedFallbackText'),
        })
        // 画板可能未被任何笔记嵌入；日志仍需交代为什么没有产物。
        context.warn(file, warning)
        drawings.set(file, companion
          ? { kind: 'degraded-link', assetPath: companion, warning }
          : { kind: 'degraded-text', warning })
      }
    }

    return {
      prepareFences: theme !== undefined && prepare && [...languages].some(enabled) ? async occurrences => {
        const fences = collectFences(occurrences, language => languages.has(language) && enabled(language), indices)
        if (!fences.length) return
        batch = await prepare(fences, { pool, signal, purpose: 'markdown', format: settings.diagramFormat, theme })
        if (!batch) throw new MarkdownPreflightCancelled()
      } : undefined,
      covers: path => covered.has(path),
      assetPath: path => {
        const drawing = drawings.get(path)
        return drawing?.kind === 'converted' ? drawing.assetPath : undefined
      },
      drawing: path => drawings.get(path),
      async resolveEmbeddedFile({ path }) {
        if (!context.singleFile && inScope(context.startAt, path)) return undefined
        if (!await identify(path)) return undefined
        const params = { path: relPath(path) }
        return context.singleFile
          ? { kind: 'degraded-link', warning: t('host.markdownExport.singleNoteEmbedDegraded', params) }
          : { kind: 'degraded-text', warning: t('host.markdownExport.embedOutsideScope', params) }
      },
      async renderFence(fence: MarkdownFence, { source: outer, destination }) {
        if (theme === undefined) return undefined
        signal.throwIfAborted()
        const info = fence.info.trim()
        const language = languageOf(fence)
        const index = indices.get(fence)
        const source = fence.origin?.snapshot.fsPath ?? outer
        if (languages.has(language)) fence.preserve = true
        if (!language || !enabled(language)) return undefined
        const fail = (reason: string) => {
          let path: string
          if (!fence.origin) {
            path = relPath(source)
          } else {
            const sourceLoc = `${relPath(source)}:${fence.origin.line}`
            path = source === outer
              ? sourceLoc
              : t('host.markdownExport.fenceEmbedLocation', {
                  source: sourceLoc,
                  outer: relPath(outer),
                  ordinal: fence.ordinal ?? 1,
                })
          }
          context.warn(source, t('host.markdownExport.fenceConversionFailed', { path, language, reason }))
        }
        if (languages.has(language) && index === undefined) {
          fail(t('host.exportPreflight.required'))
          return undefined
        }
        const planned = index === undefined ? undefined : await batch?.render(index)
        const result = planned ?? await pool.convert({
          target: { kind: 'code-fence', language, info: fence.info, source: fence.source, notePath: source },
          format: settings.diagramFormat, theme,
        })
        signal.throwIfAborted()
        if (!result) return undefined
        if (!result.ok) {
          fail(result.reason)
          return undefined
        }
        if (planned && index !== undefined && !batch?.current(index)) {
          fail(t('host.exportPreflight.expired'))
          return undefined
        }
        // 预检提供者可以在同码的不同出现项使用不同依赖；只复用旧提供者在同一来源的写入。
        const key = JSON.stringify([destination, source, index, result.providerKey, language, info, fence.source, result.format])
        let asset = fenceAssets.get(key)
        if (!asset) {
          const stem = basename(destination, extname(destination))
          const hashSource = info === language ? fence.source : JSON.stringify([info, fence.source])
          const fileName = context.assetFilename(stem, result.converterId, language, hashSource, result.format)
          const preferred = relative(context.destination, join(dirname(destination), 'assets', fileName))
          const path = join(context.destination, outputs.reserve(preferred))
          asset = { path, writing: writeBytes(path, result.bytes, signal) }
          fenceAssets.set(key, asset)
        }
        await asset.writing
        if (planned && index !== undefined) delivered.add(index)
        if (result.fellBackFrom) fallback(source, result.fellBackFrom, result.format)
        return { url: context.imageUrl(asset.path, destination), alt: result.alt ?? t('host.markdownExport.diagramAlt', { language }) }
      },
      async close() {
        const release = async () => {
          batch?.dispose()
          await pool.dispose()
        }
        let retained = false
        try {
          if (!batch || !delivered.size) return
          // dispose 回调也可能导致撤权或组件停用。先结束转换，保留批次订阅与登记代次。
          await pool.finishSessions()
          const current = () => {
            for (const index of delivered) if (!batch?.current(index)) return false
            return true
          }
          if (!current()) throw Error(t('host.exportPreflight.expired'))
          if (holdForPublication) {
            holdForPublication({ current, release })
            retained = true
          }
        } finally {
          if (!retained) await release()
        }
      },
    }
  } catch (error) {
    // createDiagramSession 抛出时，上游尚未接管 close。
    await pool.dispose()
    throw error
  }
}

export function createHostDiagramSessionFactory(options: HostDiagramSessionOptions): (context: DiagramSessionContext) => Promise<MarkdownDiagramSession> {
  return context => openSession(options, context)
}
