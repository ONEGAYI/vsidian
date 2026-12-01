import { AsyncLocalStorage } from 'node:async_hooks'
import { readFile as readBytes, realpath } from 'node:fs/promises'
import { basename, isAbsolute, relative, sep } from 'node:path'

class OutsideVaultNoteError extends Error {
  readonly code = 'VSIDIAN_NOTE_OUTSIDE_VAULT'

  constructor(readonly relativePath: string) {
    super('Cannot read a note outside the export vault')
  }
}

type ReadScope = {
  root: string
  canonicalRoot: string
  refusal?: OutsideVaultNoteError
}

const noteReads = new AsyncLocalStorage<ReadScope>()

function isVaultRelative(path: string): boolean {
  return path !== '..' && !path.startsWith(`..${sep}`) && !isAbsolute(path)
}

/** 只在引擎 bundle 内使用；每次导出独立锁定真实库根。 */
export async function withVaultNoteReads<T>(root: string, run: () => Promise<T>): Promise<T> {
  const scope: ReadScope = { root, canonicalRoot: await realpath(root) }
  return noteReads.run(scope, async () => {
    try {
      return await run()
    } finally {
      // 引擎可能包装或降级读取失败；向宿主保留明确的拒绝原因。
      if (scope.refusal) throw scope.refusal
    }
  })
}

/** 由打包脚本仅重定向锁定引擎的 loadNote；其他文件读取不经过这里。 */
export async function readFile(file: string, options?: { signal?: AbortSignal }): Promise<Buffer> {
  const scope = noteReads.getStore()
  if (!scope) throw new Error('Markdown export note read outside its export scope')
  options?.signal?.throwIfAborted()
  const canonicalFile = await realpath(file)
  if (!isVaultRelative(relative(scope.canonicalRoot, canonicalFile))) {
    const alias = relative(scope.root, file)
    throw scope.refusal ??= new OutsideVaultNoteError(isVaultRelative(alias) ? alias : basename(file))
  }
  return readBytes(canonicalFile, options)
}
