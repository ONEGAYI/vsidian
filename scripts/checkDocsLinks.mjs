// Markdown 内部相对链接完整性检查器：
//
//   node scripts/checkDocsLinks.mjs            # 扫描仓库内受控 Markdown 文档
//   node scripts/checkDocsLinks.mjs --root <d> # 指定根目录（供单测夹具使用）
//
// 范围：git tracked 的根 *.md（排除历史归档 CHANGELOG-HISTORY.md）、
// .agents/skills/**/*.md、docs/**/*.md（以及 test/examples/README.md 等文档）。
// 跳过围栏代码块与行内代码，校验所有相对文件路径目标在磁盘真实存在，防止搬迁/重构留断链。
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, realpathSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const SELF_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

const EXTERNAL_SCHEME_RE = /^(?:https?:|mailto:|vscode:|command:|file:|data:|tel:|sidecar:|conversation:)/i

/** 判断是否是仓库受控 Markdown 文档路径（相对于仓库根，正斜杠） */
export function isCheckedMarkdownPath(relPath) {
  const norm = relPath.replace(/\\/g, '/')
  if (!norm.endsWith('.md')) return false
  if (norm === 'CHANGELOG-HISTORY.md') return false
  // 排除测试夹具与测试输入文档（如 test/integration/viewport-mermaid.md）
  if (norm.startsWith('test/integration/') || norm.startsWith('test/fixtures/') || norm.startsWith('test/browser/fixtures/')) {
    return false
  }
  return !norm.includes('/') ||
    norm.startsWith('docs/') ||
    norm.startsWith('.agents/skills/') ||
    norm.startsWith('media/') ||
    norm === 'test/examples/README.md'
}

/** 剥离一行 Markdown 中的行内代码 span（支持多反引号 `` `...` `` / `` ``...`` ``） */
export function stripInlineCode(line) {
  let out = ''
  let i = 0
  while (i < line.length) {
    if (line[i] === '`') {
      let tickEnd = i
      while (tickEnd < line.length && line[tickEnd] === '`') tickEnd++
      const ticks = line.slice(i, tickEnd)
      const close = line.indexOf(ticks, tickEnd)
      if (close >= 0) {
        out += ' '
        i = close + ticks.length
        continue
      }
      out += ticks
      i = tickEnd
      continue
    }
    out += line[i++]
  }
  return out
}

/** 跳过起始空白并解析可选的 Markdown 链接标题（"..." / '...' / (...)），返回标题结束后的位置或 -1 */
function skipOptionalTitle(text, start) {
  let i = start
  while (i < text.length && (text[i] === ' ' || text[i] === '\t')) i++
  if (i >= text.length) return i
  const ch = text[i]
  if (ch === '"' || ch === "'") {
    i++
    while (i < text.length) {
      if (text[i] === '\\' && i + 1 < text.length) {
        i += 2
        continue
      }
      if (text[i] === ch) return i + 1
      i++
    }
    return -1
  }
  if (ch === '(') {
    let depth = 1
    i++
    while (i < text.length && depth > 0) {
      if (text[i] === '\\' && i + 1 < text.length) {
        i += 2
        continue
      }
      if (text[i] === '(') depth++
      else if (text[i] === ')') depth--
      i++
    }
    return depth === 0 ? i : -1
  }
  return start
}

/**
 * 解析 Markdown 链接目标（支持 <...> 尖括号包裹与裸目标中的成对括号），
 * 返回 { destination, nextIndex } 或 null。
 */
function parseLinkDestination(text, start, stopAtOuterCloseParen) {
  let i = start
  while (i < text.length && (text[i] === ' ' || text[i] === '\t')) i++
  if (i >= text.length) return null

  if (text[i] === '<') {
    i++
    const destStart = i
    while (i < text.length) {
      if (text[i] === '\\' && i + 1 < text.length) {
        i += 2
        continue
      }
      if (text[i] === '<') return null
      if (text[i] === '>') {
        const destination = text.slice(destStart, i).trim()
        return destination ? { destination, nextIndex: i + 1 } : null
      }
      i++
    }
    return null
  }

  const destStart = i
  let parenDepth = 0
  while (i < text.length) {
    const ch = text[i]
    if (ch === '\\' && i + 1 < text.length) {
      i += 2
      continue
    }
    if (ch === ' ' || ch === '\t') break
    if (ch === '(') {
      parenDepth++
      i++
      continue
    }
    if (ch === ')') {
      if (parenDepth === 0) {
        if (stopAtOuterCloseParen) break
        return null
      }
      parenDepth--
      i++
      continue
    }
    i++
  }
  if (parenDepth !== 0 || i === destStart) return null
  const destination = text.slice(destStart, i).replace(/\\([()])/g, '$1')
  return { destination, nextIndex: i }
}

/** 将解析出的目标归一化为待校验相对文件路径（跳过外链、纯锚点与空目标） */
function toRelativeLinkRecord(lineNum, raw, destination) {
  if (!destination || destination.startsWith('#') || EXTERNAL_SCHEME_RE.test(destination)) return null
  const pathOnly = destination.split('#')[0].split('?')[0]
  if (!pathOnly) return null
  return {
    line: lineNum,
    raw: raw.trim(),
    target: pathOnly,
  }
}

/** 从一行已剥离行内代码的 Markdown 中提取所有内联链接（支持成对括号文件名与嵌套图链） */
function extractInlineLinks(stripped, lineNum) {
  const results = []
  let i = 0
  while (i < stripped.length) {
    if (stripped[i] === '\\' && i + 1 < stripped.length) {
      i += 2
      continue
    }
    if (stripped[i] === ']' && stripped[i + 1] === '(') {
      // 从当前 ']' 向左配平寻找对应的未转义 '['（允许内层平衡的 [![alt](img)](url)，排除 \[ 转义与孤立 ]）
      let bracketDepth = 1
      let matchedOpen = -1
      for (let k = i - 1; k >= 0; k--) {
        const ch = stripped[k]
        if (ch !== '[' && ch !== ']') continue
        let bs = 0
        for (let b = k - 1; b >= 0 && stripped[b] === '\\'; b--) bs++
        if (bs % 2 === 1) continue
        if (ch === ']') bracketDepth++
        else if (ch === '[') {
          bracketDepth--
          if (bracketDepth === 0) {
            matchedOpen = k
            break
          }
        }
      }
      if (matchedOpen < 0) {
        i += 2
        continue
      }

      const openParen = i + 1
      const parsed = parseLinkDestination(stripped, openParen + 1, true)
      if (!parsed) {
        i += 2
        continue
      }

      let cursor = parsed.nextIndex
      while (cursor < stripped.length && (stripped[cursor] === ' ' || stripped[cursor] === '\t')) cursor++
      if (cursor < stripped.length && stripped[cursor] !== ')') {
        const afterTitle = skipOptionalTitle(stripped, cursor)
        if (afterTitle < 0 || afterTitle === cursor) {
          i += 2
          continue
        }
        cursor = afterTitle
        while (cursor < stripped.length && (stripped[cursor] === ' ' || stripped[cursor] === '\t')) cursor++
      }

      if (cursor < stripped.length && stripped[cursor] === ')') {
        const raw = stripped.slice(openParen + 1, cursor)
        const rec = toRelativeLinkRecord(lineNum, raw, parsed.destination)
        if (rec) results.push(rec)
        i = cursor + 1
        continue
      }
      i += 2
      continue
    }
    i++
  }
  return results
}

/** 解析引用式链接定义右侧的 destination [+ 可选 title]（要求到行尾无多余正文） */
function parseReferenceDefTarget(rest, lineNum) {
  const trimmed = rest.trim()
  if (!trimmed || /^\[[^\]\n]+\]\(/.test(trimmed)) return null
  const parsed = parseLinkDestination(rest, 0, false)
  if (!parsed) return null
  let cursor = parsed.nextIndex
  while (cursor < rest.length && (rest[cursor] === ' ' || rest[cursor] === '\t')) cursor++
  if (cursor < rest.length) {
    const afterTitle = skipOptionalTitle(rest, cursor)
    if (afterTitle < 0 || afterTitle === cursor) return null
    cursor = afterTitle
    while (cursor < rest.length && (rest[cursor] === ' ' || rest[cursor] === '\t')) cursor++
    if (cursor < rest.length) return null
  }
  return toRelativeLinkRecord(lineNum, rest, parsed.destination)
}

/** 从一段 Markdown 文本中提取所有非代码块内的相对文件链接（含内联链接与引用式链接定义） */
export function scanMarkdownRelativeLinks(markdown) {
  const lines = String(markdown).replace(/\r\n/g, '\n').split('\n')
  const links = []
  let inFence = false
  let fenceChar = ''
  let fenceLen = 0
  let inHtmlComment = false
  let pendingRefDef = false

  for (let idx = 0; idx < lines.length; idx++) {
    const rawLine = lines[idx]
    const fenceMatch = rawLine.match(/^\s*(`{3,}|~{3,})/)
    if (fenceMatch) {
      pendingRefDef = false
      const marker = fenceMatch[1]
      if (!inFence) {
        inFence = true
        fenceChar = marker[0]
        fenceLen = marker.length
        continue
      }
      if (marker[0] === fenceChar && marker.length >= fenceLen && rawLine.trim().replace(new RegExp(`^${fenceChar}+`), '') === '') {
        inFence = false
        continue
      }
    }
    if (inFence) continue

    // 跳过多行 HTML 注释块（如 CHANGELOG 底部链接注释）
    let line = rawLine
    if (inHtmlComment) {
      const end = line.indexOf('-->')
      if (end < 0) continue
      line = line.slice(end + 3)
      inHtmlComment = false
    }
    line = line.replace(/<!--[\s\S]*?-->/g, ' ')
    const openComment = line.indexOf('<!--')
    if (openComment >= 0) {
      line = line.slice(0, openComment)
      inHtmlComment = true
    }

    // 处理上一行 `[label]:` 折行到本行的引用式链接定义
    if (pendingRefDef) {
      pendingRefDef = false
      if (line.trim()) {
        const refRec = parseReferenceDefTarget(line, idx + 1)
        if (refRec) {
          links.push(refRec)
          continue
        }
      }
    }

    // 匹配行首引用式链接定义 `[label]: destination ["title"]`（排除 GFM 脚注 `[^id]:`）
    const refDefMatch = line.match(/^[ ]{0,3}\[([^\]\n]+)\]:[ \t]*(.*)$/)
    if (refDefMatch && !refDefMatch[1].startsWith('^')) {
      const rest = refDefMatch[2]
      if (!rest.trim()) {
        pendingRefDef = true
        continue
      }
      const refRec = parseReferenceDefTarget(rest, idx + 1)
      if (refRec) {
        links.push(refRec)
        continue
      }
      // 若定义是合法外链/纯锚点引用（如 `[1.0.0]: https://...`），仍作为引用定义消费
      if (parseLinkDestination(rest, 0, false)) continue
    }

    const stripped = stripInlineCode(line)
    links.push(...extractInlineLinks(stripped, idx + 1))
  }
  return links
}

/** 校验指定文件列表中的所有相对链接是否指向磁盘真实存在的目标 */
export function checkDocsLinks(root, relFiles) {
  const absRoot = path.resolve(root)
  const broken = []
  let scannedFiles = 0
  let scannedLinks = 0

  for (const rel of relFiles) {
    const absFile = path.join(absRoot, rel)
    if (!existsSync(absFile)) continue
    scannedFiles++
    const content = readFileSync(absFile, 'utf8')
    const links = scanMarkdownRelativeLinks(content)
    const dir = path.dirname(absFile)
    for (const link of links) {
      scannedLinks++
      let decoded = link.target
      try {
        decoded = decodeURIComponent(link.target)
      } catch {
        // 保留原始字符串由磁盘校验拦截
      }
      const resolved = path.resolve(dir, decoded)
      if (!existsSync(resolved)) {
        broken.push({
          file: rel.replace(/\\/g, '/'),
          line: link.line,
          target: link.target,
          raw: link.raw,
        })
      }
    }
  }

  return {
    ok: broken.length === 0,
    scannedFiles,
    scannedLinks,
    broken,
  }
}

export function listTrackedMarkdownFiles(root) {
  const out = execFileSync('git', ['ls-files', '-z', '*.md'], {
    cwd: root,
    encoding: 'utf8',
  })
  return out.split('\0').filter((f) => f && isCheckedMarkdownPath(f)).sort()
}

function main() {
  const idx = process.argv.indexOf('--root')
  const root = idx >= 0 && process.argv[idx + 1] ? path.resolve(process.argv[idx + 1]) : SELF_ROOT
  const files = listTrackedMarkdownFiles(root)
  const result = checkDocsLinks(root, files)
  if (!result.ok) {
    console.error(`文档相对链接检查失败：发现 ${result.broken.length} 处断链（共扫描 ${result.scannedFiles} 个文件、${result.scannedLinks} 条相对链接）：`)
    for (const item of result.broken) {
      console.error(`  ${item.file}:${item.line} -> ${item.target}`)
    }
    process.exitCode = 1
    return
  }
  console.log(`文档相对链接检查通过：共扫描 ${result.scannedFiles} 个文件、${result.scannedLinks} 条相对链接，零断链`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  main()
}
