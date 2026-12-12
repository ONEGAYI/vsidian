import * as fs from 'node:fs/promises'
import * as path from 'node:path'
import { isFileNotFound, isImageFileExtension, type ImageAccess } from '../shared/imageRefresh'
import { frontmatterRange, markdownTreeParser } from '../shared/markdownDoc'
import { IMAGE_PASTE_LIMITS } from '../shared/protocol'
import { normalizeReferenceLabel } from '../shared/wikilink'
import { classifyImageTarget, planPathTextOf, type LinkContext, type ImageResolution } from './linkTarget'
import { extractVaultEdges } from './vaultLinkExtract'

/** escape 还包含 ADS、尾点、空路径等无效形态；只有明确的相对越根图片才可申请。 */
export function externalImagePath(src: string, ctx: LinkContext): string | undefined {
  const target = classifyImageTarget(src, ctx)
  if (target.kind !== 'blocked' || target.reason !== 'escape') return
  const raw = planPathTextOf(src)
  if (!raw || raw.trim() !== raw || /^[\\/]|^[a-z]:/i.test(raw) || unsafeText.test(raw)) return
  const ops = ctx.isWindowsHost ? path.win32 : path.posix
  if (!ops.isAbsolute(ctx.docDir) || !ops.isAbsolute(ctx.rootDir) || !isImageFileExtension(raw)) return
  if (ctx.isWindowsHost && raw.split(/[\\/]/).some(part => part !== '..' && part !== '.' &&
    (/[<>:"|?*]|[.\s]$/.test(part) || /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(part)))) return
  const file = ops.resolve(ctx.docDir, raw)
  const rel = ops.relative(ctx.rootDir, file)
  if (rel.startsWith('..' + ops.sep)) return file
}

// 控制字符/双向重排字符会让系统确认框显示与访问对象不同的路径。
const unsafeText = /[\x00-\x1f\x7f\u2028-\u202e\u2066-\u2069]/

/** 仅按当前版本实际的图片引用授予资格。普通 refdef 必须由图片语法使用。 */
export function sourceImageTargets(text: string, source: string, ctx: LinkContext): ReadonlySet<string> {
  const targets = new Set<string>()
  const edges = extractVaultEdges(source, text, ctx, () => null)
  const add = (src: string) => {
    const target = externalImagePath(src, ctx)
    if (target) targets.add(target)
  }
  for (const edge of edges) {
    if (edge.kind === 'image' || edge.kind === 'embed') add(edge.target)
  }
  if (edges.some(edge => edge.kind === 'refdef')) {
    const labels = new Set<string>()
    const definitions = new Map<string, string>()
    const start = frontmatterRange(text)?.end ?? 0
    markdownTreeParser.parse(text).iterate({ from: start, enter(node) {
      if (node.from < start || (node.name !== 'Image' && node.name !== 'LinkReference')) return
      const label = node.node.getChild('LinkLabel')
      const url = node.node.getChild('URL')
      if (node.name === 'LinkReference') {
        if (!label || !url) return
        const key = normalizeReferenceLabel(text.slice(label.from + 1, label.to - 1))
        if (!definitions.has(key)) definitions.set(key, text.slice(url.from, url.to))
      } else if (!url) {
        const [open, close] = node.node.getChildren('LinkMark')
        if (!open || !close) return
        const key = label && label.to - label.from > 2 ? text.slice(label.from + 1, label.to - 1) : text.slice(open.to, close.from)
        labels.add(normalizeReferenceLabel(key))
      }
    } })
    for (const key of labels) {
      const src = definitions.get(key)
      if (src) add(src)
    }
  }
  return targets
}

export interface ImageGrant {
  host: string
  consumer: 'builtin.image'
  operation: 'read'
  source: string
  kind: 'file' | 'directory'
  target: string
}

export type ImageGrantChoice = 'once' | ImageGrant['kind']
export type ImageAccessResult = ImageResolution & { access?: ImageAccess }
export interface ImageAccessRequest {
  source: string
  target: string
  action: 'check' | 'request'
  /** 面板、来源租约、文档版本任一失效即终止本轮。 */
  current(): boolean
}

const blocked: ImageAccessResult = { ok: false, reason: 'blocked' }
const unsafe: ImageAccessResult = { ...blocked, access: { kind: 'unsafe' } }
const snapshotMaxBytes = IMAGE_PASTE_LIMITS.dataBase64MaxChars * 3 / 4

/** 只交付受限图片快照。既不扩大 localResourceRoots，也不让可复用的磁盘 URI 脱离此次授权。 */
export class ImageAccessService {
  constructor(
    private readonly host: string,
    private readonly store: { read(): ImageGrant[]; write(records: ImageGrant[]): PromiseLike<void> },
    private readonly choose: (paths: { source: string; target: string; directory: string }) => PromiseLike<ImageGrantChoice | undefined>,
  ) {}

  private matches(source: string, target: string): boolean {
    const records = this.store.read()
    return Array.isArray(records) && records.some(item => {
      if (item?.host !== this.host || item.consumer !== 'builtin.image' || item.operation !== 'read' ||
          item.source !== source || typeof item.target !== 'string' || !path.isAbsolute(item.target)) return false
      if (item.kind === 'file') return item.target === target
      const rel = path.relative(item.target, target)
      return item.kind === 'directory' && !!rel && !path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep)
    })
  }

  async resolve(request: ImageAccessRequest): Promise<ImageAccessResult> {
    const { source, target, current } = request
    if (!current() || unsafeText.test(source) || unsafeText.test(target) || !path.isAbsolute(source) ||
        !path.isAbsolute(target) || !isImageFileExtension(target)) return blocked
    const directory = path.dirname(target)
    let choice: ImageGrantChoice | undefined
    if (!this.matches(source, target)) {
      if (request.action === 'request') choice = await this.choose({ source, target, directory })
      if (!choice) return { ok: false, reason: 'outside-workspace', access: { kind: 'required', source, target } }
    }
    const allowed = () => current() && (choice !== undefined || this.matches(source, target))
    if (!allowed()) return blocked
    const snapshot = await readImageSnapshot(source, target, allowed)
    if (!allowed()) return blocked
    if (!snapshot.ok || !choice) return snapshot
    const scope = choice === 'directory' ? directory : target
    if (choice !== 'once' && !this.matches(source, target)) {
      const grant: ImageGrant = { host: this.host, consumer: 'builtin.image', operation: 'read', source, kind: choice, target: scope }
      await this.store.write([...this.store.read(), grant])
      if (!current() || !this.matches(source, target)) return blocked
    }
    return { ...snapshot, access: { kind: choice, source, target: scope } }
  }
}

/** 提示中的规范路径必须就是磁盘真实对象。遇到链接/别名时失败关闭，不把授权延伸到链接目标。 */
async function readImageSnapshot(source: string, target: string, allowed: () => boolean): Promise<ImageAccessResult> {
  const direct = async (file: string) => path.relative(file, await fs.realpath(file)) === ''
  try {
    if (!await direct(source) || !allowed() || !await direct(target)) return unsafe
    const stat = await fs.stat(target, { bigint: true })
    if (!stat.isFile() || !allowed()) return unsafe
    if (stat.size > snapshotMaxBytes) return { ...blocked, access: { kind: 'large' } }
    const file = await fs.open(target, 'r')
    try {
      const same = async () => {
        const entry = await file.stat({ bigint: true })
        const actual = await fs.stat(target, { bigint: true })
        return actual.dev === stat.dev && actual.ino === stat.ino &&
          entry.dev === stat.dev && entry.ino === stat.ino && entry.size === stat.size &&
          entry.mtimeNs === stat.mtimeNs && await direct(target) && await direct(source) && allowed()
      }
      if (!await same()) return unsafe
      const bytes = Buffer.alloc(Number(stat.size))
      let offset = 0
      while (offset < bytes.length) {
        const { bytesRead } = await file.read(bytes, offset, bytes.length - offset, offset)
        if (!bytesRead || !allowed()) return unsafe
        offset += bytesRead
      }
      if (!await same()) return unsafe
      const mime = imageMime(bytes, path.extname(target).toLowerCase())
      if (!mime) return unsafe
      return { ok: true, src: 'data:' + mime + ';base64,' + bytes.toString('base64'), fsPath: target }
    } finally {
      await file.close()
    }
  } catch (error) {
    return { ok: false, reason: isFileNotFound(error) ? 'not-found' : 'inaccessible' }
  }
}

/** 不把改了后缀的任意文件作为 data: 内容交给页面。解码仍交给 img。 */
function imageMime(bytes: Buffer, ext: string): string | undefined {
  const head = bytes.toString('latin1', 0, 16)
  switch (ext) {
    case '.png':
    case '.apng': return head.startsWith('\x89PNG\r\n\x1a\n') ? 'image/png' : undefined
    case '.jpeg':
    case '.jpg': return head.startsWith('\xff\xd8\xff') ? 'image/jpeg' : undefined
    case '.gif': return /^GIF8[79]a/.test(head) ? 'image/gif' : undefined
    case '.webp': return head.startsWith('RIFF') && head.slice(8, 12) === 'WEBP' ? 'image/webp' : undefined
    case '.avif': return /^ftypavi[fs]/.test(head.slice(4)) ? 'image/avif' : undefined
    case '.bmp': return head.startsWith('BM') ? 'image/bmp' : undefined
    case '.ico': return head.startsWith('\x00\x00\x01\x00') ? 'image/x-icon' : undefined
    case '.svg': {
      const prefix = bytes.toString('utf8', 0, 8192).replace(/<!--[\s\S]*?-->|<\?[^>]*\?>|<!DOCTYPE\s+svg[^>]*>/gi, '')
      return /^\s*<svg(?:\s|\/?>)/.test(prefix) ? 'image/svg+xml' : undefined
    }
  }
}
