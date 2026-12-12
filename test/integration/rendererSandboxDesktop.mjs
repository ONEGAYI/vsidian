// #802：只有非交互桌面能暴露启动时加载 user32.dll 的 LPAC 回归。不得回退到当前桌面。
import { build } from 'esbuild'
import { mkdir, mkdtemp } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { runTestHost } from './testHost.mjs'

if (process.platform !== 'win32') throw new Error('Requires Windows')
const root = resolve('out/test/renderer-sandbox')
await mkdir(root, { recursive: true })
const dir = await mkdtemp(join(root, 'run-'))
const outfile = join(dir, 'probe.mjs')
await build({ entryPoints: ['test/integration/rendererSandbox.mjs'], bundle: true, platform: 'node',
  format: 'esm', target: 'node18', outfile })
console.log('[#802]', dir)
process.exitCode = await runTestHost({ executable: process.execPath, args: [outfile], mode: 'desktop',
  env: process.env, timeoutMs: 60_000, reportPath: join(dir, 'host.log') })
