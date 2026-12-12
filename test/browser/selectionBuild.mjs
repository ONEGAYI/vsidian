import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { readFile } from 'node:fs/promises'
import { build, artifactPath } from './runtime.mjs'

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')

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

export async function buildSelectionFixture(name) {
  const bundle = artifactPath(root, name + '/fixture.js')
  await build({
    entryPoints: [path.join(root, 'test/browser/dragScrollSelectionFixture.ts')],
    bundle: true,
    outfile: bundle,
    format: 'iife',
    loader: { '.woff2': 'file', '.svg': 'file' },
    assetNames: 'assets/[name]',
    plugins: [katexFontStrip, katexMinJs],
  })
  return bundle
}
