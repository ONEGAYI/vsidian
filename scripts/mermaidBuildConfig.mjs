import path from 'node:path'
import { katexGlobalShimPlugin } from './katexBuildConfig.mjs'

/** 通用编辑器与导出 Worker 共享 Mermaid ESM 库；独立 Worker 不打入 Mermaid。 */
export function mermaidBuildTargets(root, { production, outDir = path.join(root, 'out', 'webview') }) {
  /** @type {import('esbuild').BuildOptions} */
  const common = { absWorkingDir: root, bundle: true, platform: 'browser', target: 'chrome118',
    sourcemap: !production, minify: production, logLevel: 'info' }
  return [
    {
      ...common,
      entryPoints: ['src/webview/mermaidEntry.ts'],
      outdir: outDir,
      entryNames: 'mermaid',
      format: 'esm',
      splitting: true,
      chunkNames: 'mermaid-chunks/[name]-[hash]',
      plugins: [katexGlobalShimPlugin],
    },
    {
      ...common,
      entryPoints: ['src/webview/mermaidExportWorker.ts'],
      outfile: path.join(outDir, 'mermaidExportWorker.js'),
      format: 'iife',
    },
  ]
}
