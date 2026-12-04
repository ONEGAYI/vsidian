// 共享 KaTeX 运行时构建配置：
// - 生产 webview（main / pdfExportPage / mermaid）不再各自打包一份 ~262 KB 的
//   katex.min.js；改为随包分发一份 out/webview/katex.min.js（官方预压缩 UMD，
//   在全局挂载 globalThis.katex），三处经本 shim 插件动态读取。
// - Vitest 单测与 test/browser/* 自建夹具不启用本 shim，继续按原方式解析
//   node_modules/katex，零破坏。
import { copyFile, mkdir } from 'node:fs/promises'
import path from 'node:path'

/** 将裸导入 `katex` 转为动态转发到 globalThis.katex 的 ESM 代理：
 *  兼容 ESM default import（mathRenderCache）、动态 import（mermaid）、
 *  以及 CJS __importDefault(require('katex'))（@vscode/markdown-it-katex）。 */
export const katexGlobalShimPlugin = {
  name: 'katex-global-shim',
  setup(build) {
    build.onResolve({ filter: /^katex$/ }, () => ({
      path: 'katex',
      namespace: 'katex-global',
    }))
    build.onLoad({ filter: /.*/, namespace: 'katex-global' }, () => ({
      contents: [
        'const katexProxy = new Proxy({}, {',
        '  get(_target, prop) {',
        '    const runtime = globalThis.katex',
        '    if (!runtime) return undefined',
        '    const value = runtime[prop]',
        '    return typeof value === "function" ? value.bind(runtime) : value',
        '  },',
        '})',
        'export default katexProxy',
      ].join('\n'),
      loader: 'js',
    }))
  },
}

/** 复制官方预压缩 KaTeX UMD 到 out/webview/katex.min.js（幂等）。 */
export async function copyKatexRuntime(root, outDir = path.join(root, 'out', 'webview')) {
  await mkdir(outDir, { recursive: true })
  await copyFile(
    path.join(root, 'node_modules', 'katex', 'dist', 'katex.min.js'),
    path.join(outDir, 'katex.min.js'),
  )
}
