// 离线更新：node scripts/importGreatIcons.mjs <已解包的 emmanuelbeziat.vscode-great-icons 目录> [--svgo]
// SVG 默认以精简 UTF-8 文本写入（消除 +33% base64 膨胀并保留 viewBox）；PNG 保留原始 base64 Data URI。
// 运行时不读取其他扩展，结果作为按需加载的独立数据块。
import { spawnSync } from 'node:child_process'
import { realpathSync } from 'node:fs'
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path, { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const SVG_XMLNS_RE = /\bxmlns\s*=\s*["']http:\/\/www\.w3\.org\/2000\/svg["']/i
const ROOT_VIEWBOX_RE = /\bviewBox\s*=\s*["'][^"']+["']/i
const INTERNAL_FRAGMENT_RE = /^#[\w.-]+$/
const ALLOWED_NAMED_ENTITIES = new Set(['amp', 'lt', 'gt', 'quot', 'apos'])

const UNSAFE_SVG_CHECKS = [
  [/<script\b/i, '包含 <script> 标签'],
  [/\son[a-z]+\s*=/i, '包含事件处理器 on*'],
  [/<foreignObject\b/i, '包含 <foreignObject>'],
  [/<image\b/i, '包含内嵌位图 <image>（请先矢量化后再导入）'],
  [/<(?:iframe|embed|object)\b/i, '包含嵌入式外部载体标签'],
  [/(?:^|[\s<])(?:[\w-]+:)?src\s*=/i, '包含 src 属性'],
  [/\bdata\s*:/i, '包含 data: URI 负载'],
  [/\b(?:javascript|vbscript)\s*:/i, '包含脚本协议 URI'],
  [/@import\b/i, '包含 CSS @import 规则'],
]

function decodeForSecurityInspection(svg) {
  return svg
    // 移除 CSS 注释，避免 `/* */` 拆断 `@import` / `url(` 关键字
    .replace(/\/\*[\s\S]*?\*\//g, '')
    // 展开 CSS 反斜杠转义（如 `\75 rl(`、`@\69 mport`）
    .replace(/\\([0-9a-fA-F]{1,6})\s?/g, (_, hex) => {
      const code = Number.parseInt(hex, 16)
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ''
    })
    // 展开 XML 数字与命名实体，识别实体混淆载荷
    .replace(/&#x([0-9a-fA-F]+);?/gi, (_, hex) => {
      const code = Number.parseInt(hex, 16)
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ''
    })
    .replace(/&#(\d+);?/g, (_, dec) => {
      const code = Number.parseInt(dec, 10)
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ''
    })
    .replace(/&(quot|apos|amp|lt|gt|colon|tab|newline);/gi, (m, name) => {
      const map = { quot: '"', apos: "'", amp: '&', lt: '<', gt: '>', colon: ':', tab: '\t', newline: '\n' }
      return map[name.toLowerCase()] ?? m
    })
}

function assertSvgSecurity(svg, label) {
  // 禁止数值字符实体与非常规命名实体（杜绝 `&#106;avascript:` / `&colon;` 等实体混淆）
  if (/&#(?:x[0-9a-f]+|\d+);?/i.test(svg)) {
    throw new Error(`${label} 未通过安全/体积校验：包含数值字符实体（可能用于实体混淆）`)
  }
  for (const match of svg.matchAll(/&([a-z][a-z0-9]*);/gi)) {
    if (!ALLOWED_NAMED_ENTITIES.has(match[1].toLowerCase())) {
      throw new Error(`${label} 未通过安全/体积校验：包含非常规实体 &${match[1]};`)
    }
  }

  const decoded = decodeForSecurityInspection(svg)
  for (const target of [svg, decoded]) {
    for (const [pattern, reason] of UNSAFE_SVG_CHECKS) {
      if (pattern.test(target)) throw new Error(`${label} 未通过安全/体积校验：${reason}`)
    }
    // href / xlink:href 严格采用 `#id` 内部片段白名单
    for (const match of target.matchAll(/(?:^|[\s<])(?:[\w-]+:)?href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/gi)) {
      const val = (match[1] ?? match[2] ?? match[3] ?? '').trim()
      if (!INTERNAL_FRAGMENT_RE.test(val)) {
        throw new Error(`${label} 未通过安全/体积校验：href 仅允许 # 内部片段引用，实际为 ${val || '<empty>'}`)
      }
    }
    // CSS url(...) 严格采用 `#id` 内部片段白名单（拦截 url(//...)、url(https://...)、url(data:...) 等）
    for (const match of target.matchAll(/url\s*\(([^)]*)\)/gi)) {
      const val = match[1].trim().replace(/^["']|["']$/g, '').trim()
      if (!INTERNAL_FRAGMENT_RE.test(val)) {
        throw new Error(`${label} 未通过安全/体积校验：url() 仅允许 # 内部片段引用，实际为 ${val || '<empty>'}`)
      }
    }
  }
}

/**
 * 清洗并校验单个 SVG 图标，输出紧凑单行 UTF-8 `<svg...></svg>` 文本。
 * - 移除 XML 声明、DOCTYPE、注释与标签间多余空白
 * - 修正上游路径数据中命令字母前的孤立逗号（避免 SVGO/严格解析器截断路径）
 * - 缺 viewBox 且有数值宽高时补齐 viewBox，并仅在根 `<svg>` 开标签校验 viewBox 与 xmlns
 * - 严格按白名单校验 href/url()，拒绝实体混淆、脚本、事件处理器、外链、@import、data: 与内嵌位图
 */
export function normalizeSvgIcon(rawSvg, id = '') {
  const label = id || 'SVG'
  let svg = rawSvg
    .replace(/^\uFEFF/, '')
    .replace(/<\?xml[\s\S]*?\?>/gi, '')
    .replace(/<!DOCTYPE[\s\S]*?>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\r\n?/g, '\n')
    .trim()

  // 修正上游 SVG path 中形如 ", c" / ",H" 的非法逗号，防止严格解析器在逗号处截断。
  svg = svg.replace(/\bd="([^"]*)"/g, (_, d) => `d="${d.replace(/,\s*(?=[a-zA-Z])/g, ' ')}"`)

  // 补齐缺失的 viewBox（仅当根 <svg> 同时声明了数值 width/height 时）。
  const openTagMatch = svg.match(/^<svg\b[^>]*>/i)
  if (!openTagMatch) throw new Error(`${label} 缺少根 <svg> 标签`)
  const openTag = openTagMatch[0]
  if (!/\bviewBox\s*=/i.test(openTag)) {
    const wm = openTag.match(/\bwidth\s*=\s*["']\s*([0-9.]+)(?:px)?\s*["']/i)
    const hm = openTag.match(/\bheight\s*=\s*["']\s*([0-9.]+)(?:px)?\s*["']/i)
    if (wm && hm) {
      const patched = openTag.replace(/>$/, ` viewBox="0 0 ${wm[1]} ${hm[1]}">`)
      svg = patched + svg.slice(openTag.length)
    }
  }

  // 折叠标签间空白与标签属性中的多行缩进，不改动标签文本内容本身。
  svg = svg
    .replace(/>\s+</g, '><')
    .replace(/<[^>]+>/g, (tag) => tag.replace(/\s+/g, ' ').replace(/\s+(\/?>)/g, '$1'))
    .trim()

  const normalizedOpenTag = svg.match(/^<svg\b[^>]*>/i)?.[0]
  if (!normalizedOpenTag || !svg.endsWith('</svg>')) {
    throw new Error(`${label} 不是合法的独立 SVG 根节点`)
  }
  if (!SVG_XMLNS_RE.test(normalizedOpenTag)) {
    throw new Error(`${label} 根 <svg> 缺少 xmlns="http://www.w3.org/2000/svg"`)
  }
  if (!ROOT_VIEWBOX_RE.test(normalizedOpenTag)) {
    throw new Error(`${label} 根 <svg> 缺少 viewBox，无法保证缩放比例`)
  }
  assertSvgSecurity(svg, label)
  return svg
}

/** 将单个上游图标资源格式化为 theme.json iconDefinitions 条目值。 */
export function formatIconDefinition(iconPath, buffer, id = '') {
  if (iconPath.endsWith('.svg')) {
    return normalizeSvgIcon(buffer.toString('utf8'), id)
  }
  if (iconPath.endsWith('.png')) {
    return 'data:image/png;base64,' + buffer.toString('base64')
  }
  throw new Error(`不支持的图标格式：${iconPath}`)
}

/**
 * 构造 SVGO 调用参数：
 * - Windows 上 npx 是 .cmd，必须经 shell；按 scripts/release.mjs 惯例拼为带引号整条命令，避免 DEP0190 与空格路径断裂。
 * - 非 Windows 直接传 argv 数组且不经 shell。
 */
export function buildSvgoInvocation(configPath, inDir, outDir, platform = process.platform) {
  if (platform === 'win32') {
    const quote = (value) => `"${String(value).replace(/"/g, '""')}"`
    return {
      command: `npx --yes svgo@3.3.2 --config ${quote(configPath)} -f ${quote(inDir)} -o ${quote(outDir)} --quiet`,
      args: undefined,
      options: { encoding: 'utf8', shell: true },
    }
  }
  return {
    command: 'npx',
    args: ['--yes', 'svgo@3.3.2', '--config', configPath, '-f', inDir, '-o', outDir, '--quiet'],
    options: { encoding: 'utf8', shell: false },
  }
}

async function optimizeSvgsWithSvgo(svgMap) {
  const workDir = await mkdtemp(join(tmpdir(), 'vsidian-great-icons-svgo-'))
  const inDir = join(workDir, 'in')
  const outDir = join(workDir, 'out')
  const configPath = join(workDir, 'svgo.config.cjs')
  try {
    await mkdir(inDir, { recursive: true })
    await mkdir(outDir, { recursive: true })
    await writeFile(
      configPath,
      'module.exports = { multipass: true, plugins: [{ name: "preset-default", params: { overrides: { removeViewBox: false } } }] };\n',
      'utf8',
    )
    for (const [id, svg] of svgMap) {
      await writeFile(join(inDir, `${id}.svg`), svg, 'utf8')
    }
    const { command, args, options } = buildSvgoInvocation(configPath, inDir, outDir)
    const res = args ? spawnSync(command, args, options) : spawnSync(command, options)
    if (res.status !== 0) {
      throw new Error(`SVGO 压缩失败：${res.stderr || res.stdout || `exit ${res.status}`}`)
    }
    const optimized = new Map()
    for (const id of svgMap.keys()) {
      const text = await readFile(join(outDir, `${id}.svg`), 'utf8')
      optimized.set(id, normalizeSvgIcon(text, id))
    }
    return optimized
  } finally {
    await rm(workDir, { recursive: true, force: true })
  }
}

async function main() {
  const args = process.argv.slice(2)
  const useSvgo = args.includes('--svgo')
  const source = args.find((arg) => !arg.startsWith('--'))
  if (!source) throw new Error('请指定 Great Icons 源目录')
  const manifest = JSON.parse(await readFile(join(source, 'package.json'), 'utf8'))
  if (manifest.publisher !== 'emmanuelbeziat' || manifest.name !== 'vscode-great-icons' || manifest.license !== 'MIT') {
    throw new Error('请复核图标集来源和许可')
  }
  const theme = JSON.parse(await readFile(join(source, 'icons.json'), 'utf8'))
  const images = {}
  const pendingSvgs = new Map()
  for (const [id, { iconPath }] of Object.entries(theme.iconDefinitions)) {
    if (!/^\.\/icons\/(?:[\w-]+\/)*[\w.-]+\.(svg|png)$/.test(iconPath)) throw new Error(iconPath)
    const buf = await readFile(join(source, iconPath))
    const formatted = formatIconDefinition(iconPath, buf, id)
    images[id] = formatted
    if (useSvgo && iconPath.endsWith('.svg')) pendingSvgs.set(id, formatted)
  }
  if (useSvgo && pendingSvgs.size > 0) {
    const optimized = await optimizeSvgsWithSvgo(pendingSvgs)
    for (const [id, svg] of optimized) images[id] = svg
  }
  const dest = new URL('../media/great-icons/', import.meta.url)
  await mkdir(dest, { recursive: true })
  await copyFile(join(source, 'LICENSE.txt'), new URL('LICENSE.txt', dest))
  const pack = {
    source: 'https://github.com/EmmanuelBeziat/vscode-great-icons', version: manifest.version,
    ...theme, iconDefinitions: images,
  }
  await writeFile(new URL('theme.json', dest), JSON.stringify(pack, null, 2) + '\n')
}

if (process.argv[1] && path.resolve(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  await main()
}
