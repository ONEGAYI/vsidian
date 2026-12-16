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

/** 从一段 Markdown 文本中提取所有非代码块内的相对文件链接（含行号） */
export function scanMarkdownRelativeLinks(markdown) {
  const lines = String(markdown).replace(/\r\n/g, '\n').split('\n')
  const links = []
  let inFence = false
  let fenceChar = ''
  let fenceLen = 0
  let inHtmlComment = false

  for (let idx = 0; idx < lines.length; idx++) {
    const rawLine = lines[idx]
    const fenceMatch = rawLine.match(/^\s*(`{3,}|~{3,})/)
    if (fenceMatch) {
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

    const stripped = stripInlineCode(line)
    // 匹配 [label](target) 与 ![alt](target)，支持 <target> 包裹与可选标题
    const linkRe = /!?\[[^\]\n]*\]\(([^)\n]+)\)/g
    for (const m of stripped.matchAll(linkRe)) {
      const rawTarget = m[1].trim()
      if (!rawTarget) continue
      let target = rawTarget
      if (target.startsWith('<')) {
        const gt = target.indexOf('>')
        if (gt > 1) target = target.slice(1, gt).trim()
      } else {
        target = target.split(/\s+/)[0]
      }
      if (!target || target.startsWith('#') || EXTERNAL_SCHEME_RE.test(target)) continue
      const pathOnly = target.split('#')[0].split('?')[0]
      if (!pathOnly) continue
      links.push({
        line: idx + 1,
        raw: rawTarget,
        target: pathOnly,
      })
    }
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
