import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'

function stable(value) {
  if (Array.isArray(value)) return value.map(stable)
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(k => [k, stable(value[k])]))
  return value
}

function outputKey(file) {
  const resolved = path.resolve(file)
  return process.platform === 'win32' || process.platform === 'darwin' ? resolved.toLowerCase() : resolved
}

function pathsOverlap(a, b) {
  return a === b || b.startsWith(a + path.sep) || a.startsWith(b + path.sep)
}

// 生命周期 = 一次 runSuites；不将缓存持久化到下一轮，源码变化必重建。
// 写入串行化；相同输出路径必须使用同一配置，防止后写覆盖已在使用的产物。
export function createBuildBroker({ build, reuse = true }) {
  const cache = new Map(), outputs = new Map()
  let queue = Promise.resolve()
  const conflicts = (fileKey, key) => {
    for (const [registered, owner] of outputs) {
      if (pathsOverlap(fileKey, registered) && (fileKey !== registered || owner !== key)) return true
    }
    return false
  }
  return async options => {
    const start = performance.now()
    const key = JSON.stringify(stable(options))
    const cwd = options.absWorkingDir ?? process.cwd()
    const cacheHit = reuse && cache.has(key)
    let pending = cacheHit ? cache.get(key) : undefined
    if (!pending) {
      pending = queue.then(async () => {
        if (options.outfile !== undefined && options.entryNames === undefined &&
            options.chunkNames === undefined && options.assetNames === undefined) {
          const explicitOutfile = path.resolve(cwd, options.outfile)
          if (conflicts(outputKey(explicitOutfile), key)) throw new Error(`构建配置冲突: ${explicitOutfile}`)
        }
        const started = performance.now()
        // 用 esbuild 的真实产物（含 CSS、映射与拆包）检查整批路径，再允许写盘。
        const result = await build({ ...options, write: false, metafile: options.allowOverwrite ? options.metafile : true })
        const outputFiles = result?.outputFiles
        const mockOutput = options.outfile ?? options.outdir
        const paths = outputFiles?.map(file => file.path) ??
          (mockOutput === undefined ? [] : [path.resolve(cwd, mockOutput)])
        const batch = []
        for (const file of paths) {
          const fileKey = outputKey(file)
          if (conflicts(fileKey, key) || batch.some(other => pathsOverlap(fileKey, other))) {
            throw new Error(`构建配置冲突: ${file}`)
          }
          batch.push(fileKey)
        }
        // write: false 跳过 esbuild 的输入覆写保护，须在登记和写盘前补做校验。
        if (!options.allowOverwrite && outputFiles) {
          const virtualStdin = options.stdin && !options.stdin.resolveDir
            ? (options.stdin.sourcefile ?? '<stdin>').replaceAll('\\', '/')
            : undefined
          const inputKeys = Object.keys(result.metafile?.inputs ?? {})
            // 方案名至少两个字符，避免把 Windows 盘符误判为虚拟模块。
            .filter(input => input !== '<stdin>' && input.replaceAll('\\', '/') !== virtualStdin &&
              !/^[a-z][a-z\d+.-]+:/i.test(input))
            .map(input => outputKey(path.resolve(cwd, input.replace(/[?#].*$/, ''))))
          for (const file of outputFiles) {
            const fileKey = outputKey(file.path)
            if (inputKeys.some(inputKey => pathsOverlap(fileKey, inputKey))) {
              throw new Error(`构建禁止覆盖输入文件: ${file.path}`)
            }
          }
        }
        for (const fileKey of batch) outputs.set(fileKey, key)
        if (outputFiles && options.write !== false) {
          for (const file of outputFiles) {
            await mkdir(path.dirname(file.path), { recursive: true })
            await writeFile(file.path, file.contents)
          }
        }
        return performance.now() - started
      })
      queue = pending.catch(() => {})
      if (reuse) cache.set(key, pending)
    }
    const actualMs = await pending
    const durationMs = performance.now() - start
    return { cacheHit, durationMs, buildMs: cacheHit ? 0 : actualMs,
      waitMs: Math.max(0, durationMs - (cacheHit ? 0 : actualMs)) }
  }
}
