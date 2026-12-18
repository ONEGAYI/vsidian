// 链接前置图标分类（两端共享纯逻辑）：把 Markdown 普通/宽松链接、自动链接与
// 双链目标归为「无图标 / 本地文件或目录 / 网络站点来源」三类。视觉与请求边界
// 都从这一份判定出发：
// - 页内锚点（`#…`、双链 path 为空）不显示图标；
// - 危险/不支持协议（mailto/javascript/file/ftp/data/协议相对等）不显示图标；
// - 纯图片链接由调用方给出 imageOnly = true（标签点内只有图片时不加图标）；
// - 本地路径：尾斜杠、`.`/`..` 直接判目录；显式扩展名判文件；无扩展名先按
//   `.md` 兜底并交给宿主 stat 区分真实目录/文件；
// - 网络链接只保留归一 origin（`webLinkOriginOf` 同源准入），请求与缓存不
//   携带笔记内 path/query。
import { webLinkOriginOf } from './webLink'
import { parseWikilinkInner } from './wikilink'

export const LINK_ICON_CLASS = 'vsidian-link-icon'
export const LINK_ICON_RENDERED_ATTR = 'data-vsidian-rendered-link-icon'

export type LinkIconLocalMode = 'file' | 'dir' | 'pending'

export type LinkIconSpec =
  | { kind: 'none' }
  | { kind: 'web'; /** 经安全准入归一后的站点 origin；私网/回环/凭据 URL 为 null（仅显示兜底地球，不发起请求） */ origin: string | null; href: string }
  | {
      kind: 'local'
      /** 原始目标文本（宿主按既有链接/双链语义解析） */
      href: string
      mode: LinkIconLocalMode
      /** 解析后的 basename（用于文件/目录图标匹配） */
      name: string
      /** 路径部分文本（已剥 fragment/query/行号，普通链接已容错解码） */
      path: string
      /** 双链目标（宿主按双链语义解析） */
      wikilink?: true
    }

export interface LinkIconClassifyOptions {
  /** 链接标签内只有图片（`[![alt](img.png)](url)`）：不加前置图标 */
  imageOnly?: boolean
  /** 目标是双链原始目标/内部文本（按双链形态学解析 path） */
  wikilink?: boolean
}

const NONE: LinkIconSpec = { kind: 'none' }
const SCHEME_RE = /^[a-zA-Z][a-zA-Z0-9+.-]*:/
const WINDOWS_DRIVE_RE = /^[a-zA-Z]:[\\/]/
const LINE_SUFFIX_RE = /:(\d+)\s*$/

function tolerantDecode(text: string): string {
  try {
    return decodeURIComponent(text)
  } catch {
    return text
  }
}

function stripNormalLinkDecorations(href: string): string {
  let text = href.trim()
  const hash = text.indexOf('#')
  if (hash >= 0) {
    text = text.slice(0, hash)
  }
  const query = text.indexOf('?')
  if (query >= 0) {
    text = text.slice(0, query)
  }
  const m = LINE_SUFFIX_RE.exec(text.trimEnd())
  if (m && Number(m[1]) > 0) {
    text = text.slice(0, text.trimEnd().length - m[0].length)
  }
  return text
}

/**
 * 分类链接目标。`wikilink` 时 `target` 可为 `[[` 与 `]]` 之间的原文或
 * href 的 target 原文；非双链时 `target` 为 markdown-it / Live 的 href 原文。
 */
export function classifyLinkIcon(target: string, options: LinkIconClassifyOptions = {}): LinkIconSpec {
  if (options.imageOnly === true) {
    return NONE
  }
  const raw = target.trim()
  if (raw === '') {
    return NONE
  }

  let pathText: string
  let localHref: string = raw
  if (options.wikilink === true) {
    const parsed = parseWikilinkInner(raw)
    if (!parsed || parsed.path === '') {
      return NONE
    }
    pathText = parsed.path
    // 只保留 path 目标（不含别名/标题/块锚点）：宿主按双链语义解析时无需
    // 重复剥别名，也不把别名原文带入 stat 请求。
    localHref = parsed.path
  } else {
    if (raw.startsWith('#')) {
      return NONE
    }
    if (raw.startsWith('//')) {
      return NONE // 协议相对地址：归宿主分类拦截，不显示图标
    }
    if (/^https?:\/\//i.test(raw)) {
      try {
        const parsed = new URL(raw)
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
          return NONE
        }
      } catch {
        return NONE
      }
      const origin = webLinkOriginOf(raw)
      return { kind: 'web', origin, href: raw }
    }
    // 显式盘符路径（Windows 语义）是本地路径；但其 icon 分类与普通路径一致。
    const scheme = SCHEME_RE.exec(raw)
    if (scheme && !WINDOWS_DRIVE_RE.test(raw)) {
      const name = scheme[0].slice(0, -1)
      // 单字母或含点「scheme」按文件名形态处理（与宿主 linkTarget 同口径）
      if (name.length > 1 && !name.includes('.')) {
        return NONE
      }
    }
    const path = stripNormalLinkDecorations(raw)
    // 保留路径原文用于展示；分类用容错解码后文本（%20 空格等）。
    localHref = raw
    pathText = tolerantDecode(path)
  }

  const normalized = pathText.replace(/\\/g, '/')
  const trailingSlash = /\/$/.test(normalized)
  const trimmed = normalized.replace(/\/+$/, '')
  const segments = trimmed.split('/').filter((segment) => segment !== '')
  const last = segments.at(-1) ?? ''
  const isDotDir = last === '.' || last === '..'
  if (trailingSlash || isDotDir) {
    return {
      kind: 'local',
      href: localHref,
      mode: 'dir',
      name: last,
      path: pathText,
      ...(options.wikilink === true ? { wikilink: true as const } : {}),
    }
  }
  if (last === '') {
    return NONE
  }
  const name = last
  const dot = name.lastIndexOf('.')
  const hasExtension = dot > 0 && dot < name.length - 1
  return {
    kind: 'local',
    href: localHref,
    mode: hasExtension ? 'file' : 'pending',
    name,
    path: pathText,
    ...(options.wikilink === true ? { wikilink: true as const } : {}),
  }
}

/** 无扩展名本地链接的即时兜底文件名（按 `.md` 图标呈现，待宿主 stat 覆盖） */
export function pendingMarkdownIconName(name: string): string {
  return /\.[^./\\]+$/.test(name) ? name : `${name}.md`
}

/** 稳定比较键（装饰/widget 缓存与 eq）：覆盖目标形态与图标分类字段。 */
export function linkIconSpecKey(spec: LinkIconSpec): string {
  if (spec.kind === 'none') return 'none'
  if (spec.kind === 'web') return `web\u0000${spec.origin ?? ''}\u0000${spec.href}`
  return `local\u0000${spec.mode}\u0000${spec.wikilink === true ? 'w' : 'l'}\u0000${spec.href}\u0000${spec.name}`
}
