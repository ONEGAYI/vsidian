// UI 元素形态色彩防回潮契约（对应 ui-patterns 技能：色彩一律主题变量优先，禁新增硬编码色值）：
// - 扫描 src/webview/*.css（排除内置主题调色板定义文件 src/webview/editorThemes.css）；
// - 忽略注释、选择器与 var(--..., fallback) 回退参数、以及消费 CSS 变量的 rgb(var(--...), alpha)；
// - 既有存量裸色值登记在 test/unit/uiColorWhitelist.ts；新增裸硬编码色值即失败，存量清除后白名单失效即报错防腐化。
//
// 白名单再生：
//   VSIDIAN_UI_TOKENS_DUMP_WHITELIST=1 npx vitest run test/unit/uiTokensGuard.test.ts
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { UI_COLOR_WHITELIST } from './uiColorWhitelist'

const REPO_ROOT = path.resolve(process.cwd())
const CSS_DIR = path.join(REPO_ROOT, 'src/webview')

/** 排除专门定义内置视觉主题调色板的样式文件 */
export const UI_COLOR_EXCLUDED_FILES = new Set(['src/webview/editorThemes.css'])

export interface RawColorHit {
  file: string
  line: number
  color: string
}

/** 剥离 CSS 注释（保留换行，保持行号准确） */
function stripCssComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
}

/** 剥离平衡括号的 var(...) 表达式（保留换行），放行主题变量 fallback 写法 */
function stripCssVarCalls(css: string): string {
  let out = ''
  let i = 0
  while (i < css.length) {
    if (
      (css[i] === 'v' || css[i] === 'V') &&
      css.slice(i, i + 4).toLowerCase() === 'var(' &&
      (i === 0 || !/[\w-]/.test(css[i - 1]!))
    ) {
      let depth = 0
      let j = i + 3
      while (j < css.length) {
        if (css[j] === '(') depth++
        else if (css[j] === ')') {
          depth--
          if (depth === 0) {
            j++
            break
          }
        }
        j++
      }
      out += css.slice(i, j).replace(/[^\n]/g, ' ')
      i = j
    } else {
      out += css[i++]
    }
  }
  return out
}

const RAW_COLOR_RE = /(?<![\w-])#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{4}|[0-9a-fA-F]{3})\b|\b(?:rgba?|hsla?)\s*\([^)]*\)/gi

/** 扫描单份 CSS 源码中声明值区域的硬编码裸色值 */
export function scanCssRawColors(relPath: string, css: string): RawColorHit[] {
  const noComments = stripCssComments(css.replace(/\r\n/g, '\n'))
  const stripped = stripCssVarCalls(noComments)
  const hits: RawColorHit[] = []

  // 按行扫描声明值（仅扫描每行冒号右侧或延续声明行，避开选择器里的 #id）
  const lines = stripped.split('\n')
  let inRuleBlock = false
  let braceDepth = 0
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    const trimmed = line.trim()
    // 跳过 @规则行头，更新大括号层级
    const openCount = (line.match(/\{/g) ?? []).length
    const closeCount = (line.match(/\}/g) ?? []).length

    let valuePart = ''
    if (trimmed.includes('{') && !trimmed.includes(':')) {
      valuePart = ''
    } else if (line.includes(':')) {
      // 只检查同一行中大括号之后的声明值，避免伪类选择器误入
      const afterOpen = line.includes('{') ? line.slice(line.lastIndexOf('{') + 1) : line
      const colonIdx = afterOpen.indexOf(':')
      if (colonIdx >= 0 && (inRuleBlock || openCount > 0)) {
        valuePart = afterOpen.slice(colonIdx + 1)
      }
    } else if (inRuleBlock && !trimmed.endsWith('{') && !trimmed.endsWith(',')) {
      valuePart = line
    }

    if (valuePart) {
      for (const m of valuePart.matchAll(RAW_COLOR_RE)) {
        const token = m[0]!.trim()
        // 放行 rgb( , 0.1) 这类原本是 rgb(var(--x), 0.1) 剥离 var() 后留下的半空壳
        if (/^(?:rgba?|hsla?)\s*\(\s*,/i.test(token) || /^(?:rgba?|hsla?)\s*\(\s*\)/i.test(token)) {
          continue
        }
        hits.push({
          file: relPath,
          line: i + 1,
          color: token.replace(/\s+/g, ' ').toLowerCase(),
        })
      }
    }

    braceDepth += openCount - closeCount
    inRuleBlock = braceDepth > 0
  }

  return hits
}

function scanRepoCssRawColors(): RawColorHit[] {
  const hits: RawColorHit[] = []
  for (const name of readdirSync(CSS_DIR).filter((f) => f.endsWith('.css')).sort()) {
    const rel = `src/webview/${name}`
    if (UI_COLOR_EXCLUDED_FILES.has(rel)) continue
    const raw = readFileSync(path.join(CSS_DIR, name), 'utf8')
    hits.push(...scanCssRawColors(rel, raw))
  }
  return hits
}

const repoHits = scanRepoCssRawColors()
const actualByFile = new Map<string, Set<string>>()
for (const h of repoHits) {
  const set = actualByFile.get(h.file) ?? new Set<string>()
  set.add(h.color)
  actualByFile.set(h.file, set)
}

describe('UI 色彩 Token 防回潮契约（src/webview/*.css）', () => {
  it('无未登记的新增硬编码色值（色彩须优先使用主题变量或 var(..., fallback)）', () => {
    const unlisted: string[] = []
    for (const h of repoHits) {
      if (!UI_COLOR_WHITELIST[h.file]?.includes(h.color)) {
        unlisted.push(`${h.file}:${h.line} ${h.color}`)
      }
    }
    expect(
      unlisted,
      '发现新增硬编码裸色值（请改用主题变量或 var(--..., fallback)；确需豁免请附理由登记 uiColorWhitelist.ts）：\n' +
        unlisted.join('\n'),
    ).toEqual([])
  })

  it('白名单无失效条目（存量清除后须同步移除登记）', () => {
    const stale: string[] = []
    for (const [file, colors] of Object.entries(UI_COLOR_WHITELIST)) {
      const actual = actualByFile.get(file)
      for (const color of colors) {
        if (!actual?.has(color)) {
          stale.push(`${file} ${color}`)
        }
      }
    }
    expect(stale, `白名单存在已失效条目，请删除：\n${stale.join('\n')}`).toEqual([])
  })
})

describe('CSS 硬编码色值扫描器自证', () => {
  it('拦截裸 #hex / rgba() / hsl()，同时放行 var() 回退色、var() 通道色、注释与 #id 选择器', () => {
    const css = [
      '/* #deadbe 注释色忽略 */',
      '#app .panel {',
      '  color: var(--vscode-foreground, #cccccc);',
      '  background: rgba(var(--callout-color), 0.12);',
      '  border-color: #ff00aa;',
      '  box-shadow: 0 2px 8px rgba(0, 0, 0, 0.25);',
      '  outline-color: hsl(210, 50%, 40%);',
      '}',
    ].join('\n')
    const hits = scanCssRawColors('src/webview/sample.css', css)
    expect(hits).toEqual([
      { file: 'src/webview/sample.css', line: 5, color: '#ff00aa' },
      { file: 'src/webview/sample.css', line: 6, color: 'rgba(0, 0, 0, 0.25)' },
      { file: 'src/webview/sample.css', line: 7, color: 'hsl(210, 50%, 40%)' },
    ])
  })
})

if (process.env.VSIDIAN_UI_TOKENS_DUMP_WHITELIST === '1') {
  const lines = [
    '// UI 色彩 Token 防回潮白名单（由 test/unit/uiTokensGuard.test.ts 契约钉住）。',
    '// 仅收录迁移前既有存量裸色值（排除 editorThemes.css 主题调色板与 var() 回退色）；',
    '// 新增 UI 样式须优先使用主题变量，清除存量后测试会提示移除对应条目。',
    '// 再生：VSIDIAN_UI_TOKENS_DUMP_WHITELIST=1 npx vitest run test/unit/uiTokensGuard.test.ts',
    'export const UI_COLOR_WHITELIST: Readonly<Record<string, readonly string[]>> = {',
  ]
  for (const file of [...actualByFile.keys()].sort()) {
    lines.push(`  '${file}': [`)
    for (const color of [...actualByFile.get(file)!].sort()) {
      lines.push(`    ${JSON.stringify(color)},`)
    }
    lines.push('  ],')
  }
  lines.push('}', '')
  console.info('==== UI_COLOR_WHITELIST BEGIN ====')
  console.info(lines.join('\n'))
  console.info('==== UI_COLOR_WHITELIST END ====')
}
