// 双产物构建脚本：
// - extension host 端：src/extension.ts -> out/extension.js（node18 / cjs / external vscode）
// - webview 端：src/webview/main.ts -> out/webview/main.js（chrome118 / iife，css 随 import 打包为同名 .css）
// - 设置页 webview 端（#33）：src/webview/settingsMain.ts -> out/webview/settings.js（同 browser/iife 形态）
// - Mermaid 独立产物（#60）：src/webview/mermaidEntry.ts -> out/webview/mermaid.js
//   与 mermaid-chunks/（browser/esm）。mermaid 不进主 bundle（会让每个 webview
//   启动都付出解析成本），宿主在 webview HTML 注入资源 URI、webview 存在
//   mermaid 围栏时按需 <script> 加载。
// - PDF 双产物（#337 / P3-05，装配结论来自 #334 探针）：
//   src/webview/pdfMainEntry.ts -> out/webview/pdfMain.js（pdfjs-dist@6.4.299
//   legacy 主库，约 480KB minified——不进主 bundle，悬停 PDF 时动态 <script>
//   按需装载，pdfjsLib 挂全局）；src/webview/pdfWorkerEntry.ts ->
//   out/webview/pdfWorker.js（legacy worker 单文件 iife，运行时经 fetch 文本
//   -> Blob -> objectURL 装配，CSP worker-src blob: 放行）。
//   target chrome114（对齐下界宿主 Electron 25 / Chromium 114——比
//   webviewBase 的 chrome118 更保守：PDF.js 6.x 官方 legacy 下界为
//   Chrome 125，1.82.3 靠 banner 双 polyfill 补齐 Promise.withResolvers 与
//   ReadableStream async iteration；升级 pdfjs-dist 必须重跑
//   test/integration/pdfProbe 回归门禁）。
// - PDF 资产复制：node_modules/pdfjs-dist 的 cmaps / standard_fonts / wasm /
//   iccs -> out/webview/pdfjs/<同名目录>（构建产物目录，gitignore 天然排除、
//   .vscodeignore 保留 out/webview 进包）。wasm 裁掉 quickjs-eval（sandbox
//   产物专用——不随包即天然拒绝 PDF JavaScript）与 *_nowasm_fallback.js
//   （#334 探针口径：wasm 失败降级路径未随包，属待验降级面）；分许可
//   文件随包（Apache-2.0 的 Foxit/Liberation/OpenJPEG/QCMS/JBIG2 条款）。
// - Markdown 导出引擎：子模块 TS 库的独立 node18/cjs 产物；宿主仅在导出时加载。
// - 集成测试入口（仅开发构建）：test/integration/suite/index.ts -> out/test/integration/suite/index.js
// 类型检查由 `tsc --noEmit`（npm run typecheck / compile）负责，esbuild 只做转译打包。
//
// #59 KaTeX 字体裁剪：webview 构建经 katexFontPlugin 在加载 katex.min.css 时
// 移除 woff/ttf 回退条目（chrome118 目标只需 woff2），并以 assetNames 固定
// 产物名为 out/webview/assets/<原名>（无 hash，供发布检查的必需清单逐文件登记）。
import * as esbuild from 'esbuild'
import { cp, mkdir, readdir, readFile, rm } from 'node:fs/promises'
import path from 'node:path'
import { markdownExportBuildTarget, prepareMarkdownExport } from './scripts/buildMarkdownExport.mjs'
import { copyKatexRuntime, katexGlobalShimPlugin } from './scripts/katexBuildConfig.mjs'
import { mermaidBuildTargets } from './scripts/mermaidBuildConfig.mjs'
import { pdfBuildTargets } from './scripts/pdfBuildConfig.mjs'

const production = process.argv.includes('--production')
const watch = process.argv.includes('--watch')

/** 裁剪 katex.min.css 的 woff/ttf src 条目（保留首个 woff2 源）：
 *  esbuild 按引用复制资产，去掉引用后 woff/ttf 不再进产物（体积约省一半） */
const katexFontPlugin = {
  name: 'katex-font-fallback-strip',
  setup(build) {
    build.onLoad({ filter: /katex[\\/]dist[\\/]katex\.min\.css$/ }, async (args) => ({
      contents: (await readFile(args.path, 'utf8')).replace(
        /,\s*url\([^)]+\.(?:woff|ttf)\)\s*format\((["']?)(?:woff|truetype)\1\)/g,
        '',
      ),
      loader: 'css',
    }))
  },
}

/** #340（P3-08）oniguruma WASM 复制：vscode-oniguruma 的 onig.wasm 是
 *  运行时按路径读取的二进制资产（vscode-textmate 引擎初始化 loadWASM
 *  需要），不能进 JS bundle——复制到 out/onig.wasm（VSIX 打包 out/ 目录
 *  随包；运行时经 extensionUri/out/onig.wasm 定位）。release.mjs 的
 *  REQUIRED 清单已登记该文件。 */
const onigWasmCopyPlugin = {
  name: 'onig-wasm-copy',
  setup(build) {
    build.onEnd(() => import('node:fs').then((fs) =>
      fs.promises.copyFile(
        path.resolve('node_modules/vscode-oniguruma/release/onig.wasm'),
        path.resolve('out/onig.wasm'),
      )))
  },
}

/** webview 产物共用基础配置（browser/chrome118 + KaTeX 字体裁剪与全局 shim） */
const webviewCommon = {
  bundle: true,
  platform: 'browser',
  target: 'chrome118',
  sourcemap: !production,
  minify: production,
  logLevel: 'info',
  loader: { '.woff2': 'file', '.svg': 'file' },
  // 无哈希稳定命名：release.mjs 的 REQUIRED 按文件名逐个登记（哈希名不可
  // 预知）。代价是同名资产会互相覆盖——引入新 file-loader 资产时须确认
  // 文件名全局唯一（评审 C6 记录的约束）。
  assetNames: 'assets/[name]',
  plugins: [katexFontPlugin, katexGlobalShimPlugin],
}

/** 独立 IIFE webview 产物共用配置（settings / pdfExport 模态） */
const webviewBase = {
  ...webviewCommon,
  format: 'iife',
}

/** #337 PDF 资产复制（pdfjs-dist 运行时必要集，#334 探针生产候选布局）：
 *  cmaps 全量 + standard_fonts 全量（含 LiberationSans .ttf——PDF.js 内建
 *  文件名，禁止改名/转格式，release 白名单按路径例外）+ wasm 三件（裁掉
 *  quickjs-eval 与 *_nowasm_fallback）+ iccs；分许可文件随包。幂等：先清
 *  旧目录再复制（依赖升级后无残留） */
async function copyPdfjsAssets() {
  const srcRoot = 'node_modules/pdfjs-dist'
  const destRoot = 'out/webview/pdfjs'
  await rm(destRoot, { recursive: true, force: true })
  await mkdir(destRoot, { recursive: true })
  await cp(path.join(srcRoot, 'cmaps'), path.join(destRoot, 'cmaps'), { recursive: true })
  await cp(path.join(srcRoot, 'standard_fonts'), path.join(destRoot, 'standard_fonts'), { recursive: true })
  await cp(path.join(srcRoot, 'iccs'), path.join(destRoot, 'iccs'), { recursive: true })
  // wasm：排除 sandbox 专用 quickjs-eval 与未随包的 nowasm 降级回退
  await mkdir(path.join(destRoot, 'wasm'), { recursive: true })
  const wasmFiles = await readdir(path.join(srcRoot, 'wasm'))
  for (const name of wasmFiles) {
    if (name.startsWith('quickjs-eval') || name.includes('_nowasm_')) {
      continue
    }
    await cp(path.join(srcRoot, 'wasm', name), path.join(destRoot, 'wasm', name))
  }
}

/** @type {Array<import('esbuild').BuildOptions>} */
const targets = [
  {
    entryPoints: ['src/extension.ts'],
    outfile: 'out/extension.js',
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node18',
    // 优先解析 ESM 入口，使 pdf-lib 等支持 tree-shaking 的依赖可裁去未用代码
    mainFields: ['module', 'main'],
    external: ['vscode'],
    sourcemap: !production,
    minify: production,
    logLevel: 'info',
    plugins: [onigWasmCopyPlugin],
  },
  {
    // 主编辑器与 PDF 导出页共用 ESM 拆包：语法高亮表（Lezer + legacy-modes）、
    // markdown-it、DOMPurify、YAML 与阅读渲染管线抽出到 out/webview/chunks/
    // 共享块，消除两入口间 ~1.5 MB 重复代码；KaTeX 经 katexGlobalShimPlugin
    // 共享单一 out/webview/katex.min.js；导出页产物命名为 pdfExportPage.esm.js/css
    // 以与旧版 IIFE 形态（v1.15.0 pdfExportPage.js/css）显式隔离，避免旧版
    // Remote SSH PDF 执行端误把 ESM 产物当作经典 <script> 加载。
    entryPoints: {
      main: 'src/webview/main.ts',
      editorThemePreview: 'src/webview/editorThemePreview.ts',
      'pdfExportPage.esm': 'src/webview/pdfExportPageMain.ts',
    },
    outdir: 'out/webview',
    format: 'esm',
    splitting: true,
    chunkNames: 'chunks/[name]-[hash]',
    ...webviewCommon,
  },
  {
    // 设置页 webview 产物（#33）：独立入口，样式经 import 产出 settings.css
    entryPoints: ['src/webview/settingsMain.ts'],
    outfile: 'out/webview/settings.js',
    ...webviewBase,
  },
  {
    // PDF 导出模态 webview 产物（#621 T01）：独立入口（主区预览占位 +
    // 侧区参数），样式经 import 产出 pdfExport.css
    entryPoints: ['src/webview/pdfExportMain.ts'],
    outfile: 'out/webview/pdfExport.js',
    ...webviewBase,
  },
  ...mermaidBuildTargets(process.cwd(), { production }),
  {
    // T08（#628）PDF 导出本机执行端扩展（双 VSIX 分发的第二个包）：
    // ui kind——remote 窗口跑在本机 ext host；浏览器发现/CDP 生成/书签
    // 后处理（pdf-lib）整体复用 src/host/pdfExport 既有模块，打进本包
    // bundle（两包各自自包含）。产物 out/pdfExecutor/extension.js 由
    // scripts/packageExecutor.mjs 组装执行端 VSIX（不进主包 .vscodeignore 面）
    entryPoints: ['src/pdfExecutor/extension.ts'],
    outfile: 'out/pdfExecutor/extension.js',
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node18',
    external: ['vscode'],
    sourcemap: !production,
    minify: production,
    logLevel: 'info',
  },
  markdownExportBuildTarget(process.cwd(), { production }),
  // PDF.js 双产物（#337）：配置单一事实源在 scripts/pdfBuildConfig.mjs
  //（#346 修复轮 2 提取——浏览器测试侧 ensurePdfArtifacts 消费同一工厂，
  // 相同 outfile 逐字段一致；banner/iife/chrome114 语义注释在彼处）
  ...pdfBuildTargets(process.cwd(), { production }),
]

if (!production) {
  targets.push({
    entryPoints: ['test/integration/suite/index.ts'],
    outfile: 'out/test/integration/suite/index.js',
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node18',
    external: ['vscode'],
    sourcemap: true,
    logLevel: 'info',
  })
  targets.push({
    // #340（P3-08）真宿主高亮对照套件（生产外观服务的颜色对照断言）
    entryPoints: ['test/integration/textAppearance/suite.ts'],
    outfile: 'out/test/integration/textAppearance/suite.js',
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node18',
    external: ['vscode'],
    sourcemap: true,
    logLevel: 'info',
  })
  // #334（P3-02）PDF 兼容性探针三产物（研究票，不进 VSIX）：
  // - suite：宿主侧套件（node18/cjs，复用生产 editorCsp 纯逻辑）
  // - main：webview 主线程（browser/iife，target chrome114 对齐下界宿主
  //   Electron 25/Chromium 114 —— 比生产 webviewBase 的 chrome118 更保守，
  //   探明下界语法面后生产 target 是否调整由 P3-05 决策）
  // - worker：PDF.js legacy worker 单文件 iife（blob 装配候选）
  // banner 的 Promise.withResolvers polyfill：pdfjs-dist 6.x 的 legacy 产物
  // 不 polyfill 该 API（Chromium 119+），1.82.3 宿主（Chromium 114）缺它；
  // 主线程与 worker 全局作用域独立，两侧都要注入（存在性检测，无副作用）。
  const pdfProbeBanner = {
    js: `if (typeof Promise.withResolvers !== "function") { Promise.withResolvers = function () { let resolve, reject; const promise = new Promise((res, rej) => { resolve = res; reject = rej; }); return { promise, resolve, reject }; } }if (!ReadableStream.prototype[Symbol.asyncIterator]) { ReadableStream.prototype[Symbol.asyncIterator] = async function* () { const reader = this.getReader(); try { for (;;) { const { done, value } = await reader.read(); if (done) return; yield value; } } finally { reader.releaseLock(); } }; }`,
  }
  targets.push({
    entryPoints: ['test/integration/pdfProbe/suite.ts'],
    outfile: 'out/test/integration/pdfProbe/suite.js',
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node18',
    external: ['vscode'],
    sourcemap: true,
    logLevel: 'info',
  })
  targets.push({
    entryPoints: ['test/integration/pdfProbe/webviewMain.ts'],
    outfile: 'out/test/integration/pdfProbe/main.js',
    bundle: true,
    platform: 'browser',
    format: 'iife',
    target: 'chrome114',
    sourcemap: true,
    banner: pdfProbeBanner,
    logLevel: 'info',
  })
  targets.push({
    entryPoints: ['test/integration/pdfProbe/workerEntry.ts'],
    outfile: 'out/test/integration/pdfProbe/worker.js',
    bundle: true,
    platform: 'browser',
    format: 'iife',
    target: 'chrome114',
    sourcemap: true,
    banner: pdfProbeBanner,
    logLevel: 'info',
  })
  // #619（V01）PDF 导出浏览器后端探针三产物（研究票，不进 VSIX）：
  // - suite：宿主侧套件（node18/cjs；宿主 Node 18 spawn Chrome/Edge + 零依赖
  //   CDP 直连 + pdf-lib 书签后处理）；
  // - verify：跑在被测浏览器页面内的 pdf.js 验证引擎（browser/iife；跑在
  //   本机 Chrome/Edge 155，chrome114 target 沿用 pdfProbe 的保守口径）；
  // - verifyWorker：pdf.js legacy worker 单文件 iife（宿主读文本经 Blob URL
  //   装配，与 P3-02 验证过的形态一致）
  targets.push({
    entryPoints: ['test/integration/pdfExportProbe/suite.ts'],
    outfile: 'out/test/integration/pdfExportProbe/suite.js',
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node18',
    external: ['vscode'],
    sourcemap: true,
    logLevel: 'info',
  })
  targets.push({
    entryPoints: ['test/integration/pdfExportProbe/verifyEntry.ts'],
    outfile: 'out/test/integration/pdfExportProbe/verify.js',
    bundle: true,
    platform: 'browser',
    format: 'iife',
    target: 'chrome114',
    sourcemap: true,
    logLevel: 'info',
  })
  targets.push({
    entryPoints: ['test/integration/pdfExportProbe/verifyWorker.ts'],
    outfile: 'out/test/integration/pdfExportProbe/verifyWorker.js',
    bundle: true,
    platform: 'browser',
    format: 'iife',
    target: 'chrome114',
    sourcemap: true,
    logLevel: 'info',
  })
  // T08（#628）Remote SSH PDF 导出 e2e 套件（本地 ext host runner——被测
  // 命令经 executeCommand 跨 ext host 路由到远端主扩展；由
  // test/integration/runPdfRemoteE2E.mjs 驱动）
  targets.push({
    entryPoints: ['test/integration/pdfRemoteE2E/suite.ts'],
    outfile: 'out/test/integration/pdfRemoteE2E/suite.js',
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node18',
    external: ['vscode'],
    sourcemap: true,
    logLevel: 'info',
  })
  targets.push({
    // 性能测量套件（#5）：由 test/perf/runPerf.mjs 以 extensionTestsPath 启动
    entryPoints: ['test/perf/suite.ts'],
    outfile: 'out/test/perf/suite.js',
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node18',
    external: ['vscode'],
    sourcemap: true,
    logLevel: 'info',
  })
  // #566（T01）文档内 CSS 作用域探针双产物（研究票，不进 VSIX）：
  // - suite：宿主侧套件（node18/cjs，复用生产 editorCsp 纯逻辑，由
  //   test/integration/htmlCssScopeProbe/runProbe.mjs 以 1.82.3 宿主启动）
  // - main：webview 侧探针核心桥（browser/iife，target chrome114 对齐下界
  //   宿主 Electron 25/Chromium 114；本机浏览器由 runBrowserProbe.mjs 注入
  //   同一 bundle 双环境对照）
  targets.push({
    entryPoints: ['test/integration/htmlCssScopeProbe/suite.ts'],
    outfile: 'out/test/integration/htmlCssScopeProbe/suite.js',
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node18',
    external: ['vscode'],
    sourcemap: true,
    logLevel: 'info',
  })
  targets.push({
    entryPoints: ['test/integration/htmlCssScopeProbe/webviewMain.ts'],
    outfile: 'out/test/integration/htmlCssScopeProbe/main.js',
    bundle: true,
    platform: 'browser',
    format: 'iife',
    target: 'chrome114',
    sourcemap: true,
    logLevel: 'info',
  })
  targets.push({
    // 空窗口命令激活实测套件（#33）：由 test/integration/runSettingsActivation.mjs
    // 以空启动参数运行（套件内不得显式 activate 扩展）
    entryPoints: ['test/integration/settingsActivation/index.ts'],
    outfile: 'out/test/integration/settingsActivation/index.js',
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node18',
    external: ['vscode'],
    sourcemap: true,
    logLevel: 'info',
  })
  targets.push({
    // #335 原生文字外观探针套件（研究票，不进 VSIX）：由
    // test/integration/runAppearanceProbe.mjs 启动；依赖
    // vscode-textmate/vscode-oniguruma（探针专属 devDependencies）
    entryPoints: ['test/integration/appearanceProbe/index.ts'],
    outfile: 'out/test/integration/appearanceProbe/index.js',
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node18',
    external: ['vscode'],
    sourcemap: true,
    logLevel: 'info',
  })
  // V02（#349）附加组件页面 SDK 探针三产物（研究票，不进 VSIX）：
  // - suite：宿主侧套件（node18/cjs，复用生产 editorCsp 纯逻辑与
  //   探针登记校验）
  // - editor：编辑器型 webview 主（生产 WebviewSyncController + 装载器
  //   原型；chrome114 对齐下界宿主 Electron 25/Chromium 114）
  // - settings：设置页型 webview 主（装载器原型的设置页形态，无 CM6）
  targets.push({
    entryPoints: ['test/integration/addonV02Probe/suite.ts'],
    outfile: 'out/test/integration/addonV02/suite.js',
    bundle: true,
    platform: 'node',
    format: 'cjs',
    target: 'node18',
    external: ['vscode'],
    sourcemap: true,
    logLevel: 'info',
  })
  targets.push({
    entryPoints: ['test/integration/addonV02Probe/editorMain.ts'],
    outfile: 'out/test/integration/addonV02/editor.js',
    bundle: true,
    platform: 'browser',
    format: 'iife',
    target: 'chrome114',
    // main.css 链引用 quick-actions 的 svg 资产（与生产 webviewBase 同 loader）
    loader: { '.woff2': 'file', '.svg': 'file' },
    assetNames: 'assets/[name]',
    sourcemap: true,
    logLevel: 'info',
  })
  targets.push({
    entryPoints: ['test/integration/addonV02Probe/settingsMain.ts'],
    outfile: 'out/test/integration/addonV02/settings.js',
    bundle: true,
    platform: 'browser',
    format: 'iife',
    target: 'chrome114',
    sourcemap: true,
    logLevel: 'info',
  })
}

async function main() {
  await prepareMarkdownExport(process.cwd())
  // 仅清理本构建负责的生成目录与已退役的旧导出页文件名，避免切换残留进入 VSIX。
  await rm(path.resolve('out/webview/chunks'), { recursive: true, force: true })
  await rm(path.resolve('out/webview/mermaid-chunks'), { recursive: true, force: true })
  await rm(path.resolve('out/webview/pdfExportPage.js'), { force: true })
  await rm(path.resolve('out/webview/pdfExportPage.js.map'), { force: true })
  await rm(path.resolve('out/webview/pdfExportPage.css'), { force: true })
  await rm(path.resolve('out/webview/pdfExportPage.css.map'), { force: true })
  await copyKatexRuntime(process.cwd())
  const contexts = await Promise.all(targets.map((t) => esbuild.context(t)))
  if (watch) {
    await Promise.all(contexts.map((ctx) => ctx.watch()))
    console.log('[esbuild] watching...')
  } else {
    await Promise.all(contexts.map((ctx) => ctx.rebuild()))
    await Promise.all(contexts.map((ctx) => ctx.dispose()))
    // #337 PDF 资产复制（一次性收尾步骤——不进 watch 循环；依赖变更后
    // 重跑构建刷新）
    await copyPdfjsAssets()
  }
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
