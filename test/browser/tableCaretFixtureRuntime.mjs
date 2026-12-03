import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { readFile } from 'node:fs/promises'
import { build, artifactPath, startFixtureScriptServer as serveScript } from './runtime.mjs'

import { TABLE_CARET_PARTS } from './groups.mjs'

const partArgument = process.argv.slice(2).find(arg => arg.startsWith('--part='))
export const tableCaretPart = partArgument?.slice('--part='.length)
if (tableCaretPart !== undefined && !TABLE_CARET_PARTS.includes(tableCaretPart)) {
  throw new Error('--part 须为 ' + TABLE_CARET_PARTS.join(' / ') + '，收到 ' + JSON.stringify(tableCaretPart))
}

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
// 带函数的 esbuild 插件绕过 broker；同一 runner 的不同阶段须写入独立目录。
export const bundle = artifactPath(root, 'tableCaret', ...(tableCaretPart ? [tableCaretPart] : []), 'tableCaret.js')
// #59 公式依赖（与 esbuild.mjs 生产构建同口径）：
// - 裸导入 `katex` 重定向到官方预压缩 UMD（dist/katex.min.js，约 272 KB），
//   与 esbuild 的 ESM 源打包相比省 500 KB+；
// - fixture 经 `import 'katex/dist/katex.min.css'` 引入 KaTeX 样式，本插件
//   裁掉 css 里的 woff/ttf 字体回退引用（只留 woff2，chrome/chromium 足够），
//   字体文件由 loader 产物化到本轮 tableCaret/assets/。
const katexFontStrip = {
  name: 'katex-font-fallback-strip',
  setup(b) {
    b.onLoad({ filter: /katex\.min\.css$/ }, async (args) => ({
      contents: (await readFile(args.path, 'utf8')).replace(
        /,\s*url\([^)]+\.(?:woff|ttf)\)\s*format\((["']?)(?:woff|truetype)\1\)/g, ''),
      loader: 'css',
    }))
  },
}
const katexMinJs = {
  name: 'katex-min-js',
  setup(b) {
    b.onResolve({ filter: /^katex$/ }, () => ({
      path: path.resolve(root, 'node_modules/katex/dist/katex.min.js'),
    }))
  },
}
await build({ entryPoints: [path.join(root, 'test/browser/tableCaretFixture.ts')],
  bundle: true, outfile: bundle, format: 'iife',
  loader: { '.woff2': 'file', '.svg': 'file' }, assetNames: 'assets/[name]', plugins: [katexFontStrip, katexMinJs] })

export const startFixtureScriptServer = () => serveScript(bundle)
