import * as fs from 'node:fs/promises'
import * as path from 'node:path'
import { isFileNotFound } from '../shared/imageRefresh'

/** 先逐段拒绝链接，再查真实路径。链接后即使是不存在的名字，也不能用来探测根外目标。 */
async function hasLink(file: string, allowed: () => boolean): Promise<boolean> {
  let current = path.parse(file).root
  for (const component of file.slice(current.length).split(path.sep)) {
    current = path.join(current, component)
    if (!allowed() || (await fs.lstat(current)).isSymbolicLink()) return true
  }
  return false
}

/** 只读已核准的规范路径。读取前后同时复核已打开的句柄、路径指向及授权。
 * 组件资源不继承图片例外；额外拒绝多重硬链接。 */
export async function readResourceSnapshot(
  source: string, target: string, allowed: () => boolean, limit: number,
  options: { rejectHardLinks?: boolean; query?: boolean } = {},
): Promise<{ status: 'allowed'; bytes: Buffer } | { status: 'denied' | 'large' | 'not-found' | 'inaccessible' }> {
  const denied = { status: 'denied' } as const
  const direct = async (file: string) => path.relative(file, await fs.realpath(file)) === ''
  try {
    if (options.rejectHardLinks && (await hasLink(source, allowed) || await hasLink(target, allowed))) return denied
    if (!allowed() || !await direct(source) || !allowed() || !await direct(target) || !allowed()) return denied
    const stat = await fs.stat(target, { bigint: true })
    if (!stat.isFile() || (options.rejectHardLinks && stat.nlink !== 1n) || !allowed()) return denied
    if (stat.size > limit) return { status: 'large' }
    if (options.query) return { status: 'allowed', bytes: Buffer.alloc(0) }
    const file = await fs.open(target, 'r')
    try {
      const same = async () => {
        const entry = await file.stat({ bigint: true })
        const actual = await fs.stat(target, { bigint: true })
        return actual.dev === stat.dev && actual.ino === stat.ino &&
          entry.dev === stat.dev && entry.ino === stat.ino && entry.size === stat.size &&
          (!options.rejectHardLinks || entry.nlink === 1n) &&
          entry.mtimeNs === stat.mtimeNs && await direct(target) && await direct(source) && allowed()
      }
      if (!await same()) return denied
      const bytes = Buffer.alloc(Number(stat.size))
      let offset = 0
      while (offset < bytes.length) {
        const { bytesRead } = await file.read(bytes, offset, bytes.length - offset, offset)
        if (!bytesRead || !allowed()) return denied
        offset += bytesRead
      }
      return await same() ? { status: 'allowed', bytes } : denied
    } finally {
      await file.close()
    }
  } catch (error) {
    return { status: isFileNotFound(error) ? 'not-found' : 'inaccessible' }
  }
}
