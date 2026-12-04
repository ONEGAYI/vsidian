// 包体瘦身防回归契约：防止已解耦的大型依赖再次静默回流进错误产物。
// 依赖构建产物（CI 与本地 unit 门禁均在 npm run compile 之后运行）。
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const root = path.resolve(process.cwd())

function readArtifact(rel: string): string {
  const full = path.join(root, rel)
  if (!existsSync(full)) {
    throw new Error(`构建产物缺失：${rel}——先运行 npm run compile`)
  }
  return readFileSync(full, 'utf8')
}

describe('包体瘦身防回归契约', () => {
  it('Node 宿主产物 out/extension.js 不含 @codemirror/view DOM 视图库', () => {
    const ext = readArtifact('out/extension.js')
    expect(ext).not.toContain('@codemirror/view')
    expect(ext).not.toContain('cm-editor')
  })

  it('设置页产物 out/webview/settings.js 不含 @codemirror/state 与内联样式参考条目', () => {
    const settings = readArtifact('out/webview/settings.js')
    expect(settings).not.toContain('@codemirror/state')
    expect(settings).not.toContain('STYLE_GUIDE_ENTRIES')
    expect(settings).not.toContain('outline-search-hit')
  })

  it('PDF 导出页样式 out/webview/pdfExportPage.esm.css 仅保留导出增量样式，且不再残留旧 IIFE 入口名 pdfExportPage.js', () => {
    const size = statSync(path.join(root, 'out/webview/pdfExportPage.esm.css')).size
    expect(size).toBeLessThan(16 * 1024)
    expect(existsSync(path.join(root, 'out/webview/pdfExportPage.js'))).toBe(false)
    expect(existsSync(path.join(root, 'out/webview/pdfExportPage.css'))).toBe(false)
  })

  it('共享 KaTeX 与主编辑器/PDF 导出页 ESM chunks 产物在场，Mermaid 不再重复打包 KaTeX 本体', () => {
    expect(statSync(path.join(root, 'out/webview/katex.min.js')).size).toBeGreaterThan(100 * 1024)
    const chunks = readdirSync(path.join(root, 'out/webview/chunks')).filter((n) => n.endsWith('.js'))
    expect(chunks.length).toBeGreaterThan(0)
    const mermaidChunksDir = path.join(root, 'out/webview/mermaid-chunks')
    const mermaidKatexChunks = readdirSync(mermaidChunksDir).filter((n) => n.startsWith('katex-') && n.endsWith('.js'))
    for (const chunk of mermaidKatexChunks) {
      expect(statSync(path.join(mermaidChunksDir, chunk)).size, `${chunk} 应仅为 globalThis.katex 代理`).toBeLessThan(4 * 1024)
    }
  })
})
