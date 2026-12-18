// #342（P3-10）外链卡片元信息提取（htmlparser2@12.0.0，精确版本锁定）：
// 从 HTML 字节流提取 <title> 与 meta（description / og:title / og:
// description / og:image / twitter:image）与 link[rel~=icon]——纯文本级
// SAX 解析，**非执行**：不运行 script、不发任何
// 网络请求（img/iframe 子资源标记只是文本）、不产生 DOM 侧效应。
//
// 选型依据（相对 node-html-parser / cheerio）：
// - htmlparser2 为流式 SAX 解析器，依赖链只有 domhandler/domutils/
//   domelementtype/entities 四个同族小包；node-html-parser 9.x 额外引入
//   css-select 全家（boolbase/css-what/nth-check），cheerio 更重——元信息
//   提取只需两个标签族，DOM 树与选择器引擎都是多余体积（VSIX 红线考量）；
// - script/style 内容进入 CDATA text mode，不解析成标签——「script 内伪
//   title」天然不污染提取；
// - decodeEntities 内建（契约钉住 entity 解码行为）。
import { Parser } from 'htmlparser2'
import type { WebSiteIconTheme } from '../shared/webLink'

/** 标题/摘要长度上限（字符）：显示友好 + 缓存字节可控的折衷 */
export const MAX_WEB_TITLE_CHARS = 200
export const MAX_WEB_DESCRIPTION_CHARS = 500

/** 提取结果：title/description 缺席为空串（消费端以域名兜底显示） */
export interface WebMetaExtract {
  title: string
  description: string
  coverUrl?: string
  iconUrl?: string
}

/** 网站图标候选（按发现顺序分组；消费端按 SVG > PNG > ICO/其他声明 icon >
 *  `/favicon.svg` > `/favicon.ico` > apple-touch-icon 的优先级拉取）。 */
export interface WebIconCandidates {
  svg: string[]
  png: string[]
  other: string[]
  appleTouch: string[]
}

type StandardIconGroup = 'svg' | 'png' | 'other'
type MediaColorScheme = 'dark' | 'light' | 'any'

interface ParsedIconLink {
  href: string
  group: StandardIconGroup
  scheme: MediaColorScheme
  appleTouch: boolean
  baseHref?: string
}

function iconCandidateGroup(type: string, href: string): StandardIconGroup {
  const mime = type.split(';', 1)[0]!.trim().toLowerCase()
  const path = href.split('#', 1)[0]!.split('?', 1)[0]!.toLowerCase()
  if (mime === 'image/svg+xml' || path.endsWith('.svg')) return 'svg'
  if (mime === 'image/png' || path.endsWith('.png')) return 'png'
  return 'other'
}

/** 从 `<link media="...">` 解析明暗配色声明（同时含 dark 与 light 视为通用）。 */
function parseIconMediaScheme(media: string | undefined): MediaColorScheme {
  if (!media) return 'any'
  const hasDark = /prefers-color-scheme\s*:\s*dark\b/i.test(media)
  const hasLight = /prefers-color-scheme\s*:\s*light\b/i.test(media)
  if (hasDark && !hasLight) return 'dark'
  if (hasLight && !hasDark) return 'light'
  return 'any'
}

/** 从显式 `data-base-href`（如 GitHub `<link rel="icon" data-base-href=".../favicon">`）
 *  推导对应主题变体地址；仅对带明确扩展名且未设 `media` 的标准图标生效，
 *  不盲猜普通站点路径（零多余 404）。 */
function deriveThemedBaseHref(
  href: string,
  baseHref: string | undefined,
  group: StandardIconGroup,
  theme: WebSiteIconTheme,
): string | null {
  const base = baseHref?.trim() ?? ''
  if (base === '') return null
  const pathNoQuery = href.split('#', 1)[0]!.split('?', 1)[0]!
  const extMatch = /(\.[a-z0-9]+)$/i.exec(pathNoQuery)
  const ext = extMatch?.[1]?.toLowerCase() ?? (group === 'svg' ? '.svg' : group === 'png' ? '.png' : '')
  if (ext !== '.svg' && ext !== '.png' && ext !== '.ico') return null
  const baseNoDark = base.replace(/-dark$/i, '')
  if (theme === 'dark') {
    const derived = `${baseNoDark}-dark${ext}`
    return derived === href ? null : derived
  }
  if (/-dark\.[a-z0-9]+$/i.test(pathNoQuery)) {
    const derived = `${baseNoDark}${ext}`
    return derived === href ? null : derived
  }
  return null
}

function parseIconLinksFromHtml(html: string): ParsedIconLink[] {
  const links: ParsedIconLink[] = []
  let headClosed = false
  const parser = new Parser(
    {
      onopentag(name, attrs) {
        if (headClosed || name !== 'link') return
        const rel = attrs.rel ?? ''
        const isStandardIcon = /(?:^|\s)icon(?:\s|$)/i.test(rel)
        const isAppleTouch = !isStandardIcon && /(?:^|\s)apple-touch-icon(?:-precomposed)?(?:\s|$)/i.test(rel)
        if (!isStandardIcon && !isAppleTouch) return
        const href = attrs.href?.trim() ?? ''
        if (href === '') return
        const baseHref = attrs['data-base-href']?.trim()
        links.push({
          href,
          group: iconCandidateGroup(attrs.type ?? '', href),
          scheme: parseIconMediaScheme(attrs.media),
          appleTouch: isAppleTouch,
          ...(baseHref !== undefined && baseHref !== '' ? { baseHref } : {}),
        })
      },
      onclosetag(name) {
        if (name === 'head') headClosed = true
      },
    },
    { decodeEntities: true },
  )
  parser.write(html)
  parser.end()
  return links
}

/**
 * 从站点根页 HTML 头部提取 `<link rel~="icon">` 候选（非执行 SAX 解析，
 * 与 parseWebMetaFromHtml 同一 htmlparser2 依赖；不执行脚本、不请求子资源）。
 * 按声明类型/扩展名分入 svg/png/other/appleTouch 四组，组内保持文档顺序；
 * `</head>` 之后的标签不再消费。html 可含畸形标签，解析不抛异常。
 */
export function parseWebIconCandidatesFromHtml(html: string): WebIconCandidates {
  const out: WebIconCandidates = { svg: [], png: [], other: [], appleTouch: [] }
  for (const link of parseIconLinksFromHtml(html)) {
    if (link.appleTouch) {
      out.appleTouch.push(link.href)
    } else {
      out[link.group].push(link.href)
    }
  }
  return out
}

/**
 * 按目标明暗主题排序站点图标候选 URL（供宿主站点图标抓取使用）：
 * 1. 精确匹配当前主题（`<link media="(prefers-color-scheme: dark|light)">`
 *    与 `data-base-href` 推导的对应主题变体，组内 SVG > PNG > 其他）；
 * 2. 未限定明暗的通用声明图标（组内 SVG > PNG > 其他）；
 * 3. 标准矢量根路径探测（`/favicon.svg`）；
 * 4. 显式声明的 `apple-touch-icon`（匹配主题 > 通用）；
 * 5. 标准位图根路径兜底（`/favicon.ico`）；
 * 6. 相反主题声明图标（仅当前序全部不可用时兜底）。
 */
export function parseThemedWebIconCandidateUrls(html: string, theme: WebSiteIconTheme): string[] {
  const matched: Record<StandardIconGroup, string[]> = { svg: [], png: [], other: [] }
  const neutral: Record<StandardIconGroup, string[]> = { svg: [], png: [], other: [] }
  const opposite: Record<StandardIconGroup, string[]> = { svg: [], png: [], other: [] }
  const appleMatched: string[] = []
  const appleNeutral: string[] = []
  const appleOpposite: string[] = []

  for (const link of parseIconLinksFromHtml(html)) {
    if (link.appleTouch) {
      if (link.scheme === theme) appleMatched.push(link.href)
      else if (link.scheme === 'any') appleNeutral.push(link.href)
      else appleOpposite.push(link.href)
      continue
    }
    if (link.scheme === 'any') {
      const derived = deriveThemedBaseHref(link.href, link.baseHref, link.group, theme)
      if (derived !== null) {
        matched[link.group].push(derived)
      }
      neutral[link.group].push(link.href)
    } else if (link.scheme === theme) {
      matched[link.group].push(link.href)
    } else {
      opposite[link.group].push(link.href)
    }
  }

  return [
    ...matched.svg,
    ...matched.png,
    ...matched.other,
    ...neutral.svg,
    ...neutral.png,
    ...neutral.other,
    '/favicon.svg',
    ...appleMatched,
    ...appleNeutral,
    '/favicon.ico',
    ...opposite.svg,
    ...opposite.png,
    ...opposite.other,
    ...appleOpposite,
  ]
}

/** 非执行提取 <title> + meta 档案：og:title/og:description 优先，title/
 *  name=description 回落；空白折叠、entity 解码、长度截断 */
export function parseWebMetaFromHtml(html: string): WebMetaExtract {
  let inTitle = false
  let titleClosed = false
  let rawTitle = ''
  let tagTitle = ''
  let ogTitle = ''
  let nameDescription = ''
  let ogDescription = ''
  let ogImage = ''
  let twitterImage = ''
  let svgIcon = ''
  let otherIcon = ''

  const parser = new Parser(
    {
      onopentag(name, attrs) {
        if (name === 'title' && !titleClosed) {
          inTitle = true
        } else if (name === 'link' && /(?:^|\s)icon(?:\s|$)/i.test(attrs.rel ?? '')) {
          const href = attrs.href?.trim() ?? ''
          if (attrs.type?.toLowerCase() === 'image/svg+xml' || /\.svg(?:[?#]|$)/i.test(href)) {
            svgIcon ||= href
          } else {
            otherIcon ||= href
          }
        } else if (name === 'meta') {
          const key = (attrs['name'] ?? attrs['property'] ?? '').toLowerCase()
          const content = attrs['content'] ?? ''
          if (content === '') {
            return
          }
          if (key === 'og:title' && ogTitle === '') {
            ogTitle = content
          } else if (key === 'og:description' && ogDescription === '') {
            ogDescription = content
          } else if (key === 'description' && nameDescription === '') {
            nameDescription = content
          } else if (key === 'og:image' && ogImage === '') {
            ogImage = content.trim()
          } else if (key === 'twitter:image' && twitterImage === '') {
            twitterImage = content.trim()
          }
          // http-equiv（refresh 等）与其他 meta 一律不消费：meta URL 不执行
        }
      },
      ontext(text) {
        if (inTitle) {
          rawTitle += text
        }
      },
      onclosetag(name) {
        if (name === 'title' && inTitle) {
          inTitle = false
          titleClosed = true
          tagTitle = rawTitle
        }
      },
    },
    { decodeEntities: true },
  )
  parser.write(html)
  parser.end()

  const title = clean(ogTitle !== '' ? ogTitle : tagTitle, MAX_WEB_TITLE_CHARS)
  const description = clean(ogDescription !== '' ? ogDescription : nameDescription, MAX_WEB_DESCRIPTION_CHARS)
  const coverUrl = ogImage || twitterImage
  const iconUrl = svgIcon || otherIcon
  return { title, description, ...(coverUrl !== '' ? { coverUrl } : {}), ...(iconUrl !== '' ? { iconUrl } : {}) }
}

/** 空白折叠 + 首尾剥除 + 长度截断（按 UTF-16 字符） */
function clean(value: string, maxChars: number): string {
  const folded = value.replace(/\s+/g, ' ').trim()
  return folded.length > maxChars ? folded.slice(0, maxChars) : folded
}
