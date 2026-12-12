// JiebaResourceService 下载/删除全链路单测。起因：线上 fatal 报告
// 「下载失败：无法删除不存在的文件 '…/jieba-wasm/.staging'」——首次下载
// 时 staging 从未存在，rmdir 的 ENOENT 把本该成功的下载误报为失败。
// 假端口复刻 vscode.workspace.fs 真实语义：对不存在路径的 delete 抛
// FileNotFound（消息与宿主报告同源），下载/提交/删除路径必须在该语义下
// 保持可用（幂等清理由服务层兑现）。
import { gzipSync } from 'node:zlib'
import { describe, expect, it, vi } from 'vitest'
import {
  JIEBA_LOCAL_READ_LIMIT_BYTES,
  JiebaResourceService,
  type JiebaResourcePort,
} from '../../src/host/jiebaResourceService'
import { extractTarEntries } from '../../src/host/jiebaTar'
import {
  RuntimeResourceService, fetchResourceBytes, sha256Hex, type RuntimeResourceManifest,
} from '../../src/host/runtimeResourceService'
import { planJiebaDownload, planJiebaLocalInstall, type JiebaManifestFile } from '../../src/shared/jiebaManifest'

// 存量路径不能从新实现派生，否则错误搬迁也会在测试中一同改道。
const JIEBA_INSTALL_DIR = 'jieba-wasm/2.4.0'
const STAGING_DIR = 'jieba-wasm/.staging'
const PAYLOAD_A = new TextEncoder().encode('jieba test payload a')

const MINIFEST_ONE_FILE: readonly JiebaManifestFile[] = [
  { name: 'a.js', npmPath: 'pkg/web/a.js', sha256: sha256Hex(PAYLOAD_A), size: PAYLOAD_A.length },
]

/** 复刻 vscode.workspace.fs 语义的内存文件系统：删除不存在路径抛
 *  FileNotFound 同义错误（消息复刻宿主报告形态），写文件要求父目录
 *  在场，rename 不允许覆盖已存在的目录。 */
class FakeVscodeFs implements JiebaResourcePort {
  readonly files = new Map<string, Uint8Array>()
  readonly dirs = new Set<string>()
  /** local 源外部路径面（绝对路径键，与 globalStorage 相对路径命名空间隔离） */
  readonly externalFiles = new Map<string, Uint8Array>()
  readonly externalDirs = new Set<string>()
  /** 评审 C1 测试钩子：按路径覆盖 statExternal 报告的 size（构造超限
   *  场景不必真的分配 64 MB 字节） */
  readonly externalSizeOverrides = new Map<string, number>()

  constructor(private readonly payload: Uint8Array) {}

  private static notFound(path: string): Error {
    return new Error(`无法删除不存在的文件 'vscode-userdata:/c:/fake/globalStorage/onegayi.vsidian/${path}'`)
  }

  private static exists(path: string, self: FakeVscodeFs): boolean {
    return self.files.has(path) || self.dirs.has(path)
  }

  readonly reveal = vi.fn(async (_path: string) => {})

  async fetchBytes(_url: string, _limit: number, _signal?: AbortSignal): Promise<Uint8Array> {
    return this.payload
  }

  async stat(path: string): Promise<boolean> {
    return FakeVscodeFs.exists(path, this)
  }

  async read(path: string): Promise<Uint8Array> {
    const bytes = this.files.get(path)
    if (!bytes) throw new Error(`无法读取不存在的文件 '${path}'`)
    return bytes
  }

  async write(path: string, bytes: Uint8Array): Promise<void> {
    const parent = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : ''
    if (parent && !this.dirs.has(parent)) {
      throw new Error(`无法写入：父目录不存在 '${parent}'`)
    }
    this.files.set(path, bytes)
  }

  async mkdirp(path: string): Promise<void> {
    this.dirs.add(path)
  }

  async rmdir(path: string): Promise<void> {
    if (!FakeVscodeFs.exists(path, this)) throw FakeVscodeFs.notFound(path)
    this.deleteSubtree(path)
  }

  async rename(from: string, to: string): Promise<void> {
    if (!FakeVscodeFs.exists(from, this)) throw FakeVscodeFs.notFound(from)
    if (FakeVscodeFs.exists(to, this)) throw new Error(`目标已存在 '${to}'`)
    const moved: [string, Uint8Array][] = []
    for (const [key, bytes] of this.files) {
      if (key === from || key.startsWith(`${from}/`)) moved.push([key, bytes])
    }
    for (const [key, bytes] of moved) {
      this.files.delete(key)
      this.files.set(key === from ? to : `${to}/${key.slice(from.length + 1)}`, bytes)
    }
    if (this.dirs.has(from)) {
      this.dirs.delete(from)
      this.dirs.add(to)
    }
  }

  /** 宿主装配层 Uri.file 语义近似：分隔符统一为 /（服务侧 `\` 拼接的
   *  Windows 路径经归一后命中同一键） */
  private static norm(path: string): string {
    return path.replace(/\\/g, '/')
  }

  async statExternal(path: string): Promise<{ kind: 'file' | 'directory'; size: number } | null> {
    const key = FakeVscodeFs.norm(path)
    if (this.externalDirs.has(key)) return { kind: 'directory', size: 0 }
    const bytes = this.externalFiles.get(key)
    if (bytes) {
      return { kind: 'file', size: this.externalSizeOverrides.get(key) ?? bytes.length }
    }
    return null
  }

  async readExternal(path: string): Promise<Uint8Array> {
    const bytes = this.externalFiles.get(FakeVscodeFs.norm(path))
    if (!bytes) throw new Error(`无法读取不存在的文件 '${path}'`)
    return bytes
  }

  private deleteSubtree(path: string): void {
    for (const key of [...this.files.keys()]) {
      if (key === path || key.startsWith(`${path}/`)) this.files.delete(key)
    }
    for (const dir of [...this.dirs]) {
      if (dir === path || dir.startsWith(`${path}/`)) this.dirs.delete(dir)
    }
  }
}

function createService(fs: FakeVscodeFs): JiebaResourceService {
  return new JiebaResourceService(fs, () => ({ mode: 'jsdelivr', customUrl: '', localPath: '' }), MINIFEST_ONE_FILE)
}

function createLocalService(fs: FakeVscodeFs, localPath: string): JiebaResourceService {
  return new JiebaResourceService(fs, () => ({ mode: 'local', customUrl: '', localPath }), MINIFEST_ONE_FILE)
}

/** 最小 ustar 构造（512 头 + 数据 512 对齐 + 全零收尾两块）——checksum
 *  按规范填充；提取器（extractTarEntries）不校验 checksum，此处仍按
 *  真实形态构造，保证离线 tarball 场景与生产同构 */
function buildTarball(entries: readonly [name: string, data: Uint8Array][]): Uint8Array {
  const encoder = new TextEncoder()
  const blocks: Uint8Array[] = []
  for (const [name, data] of entries) {
    const header = new Uint8Array(512)
    const nameBytes = encoder.encode(name)
    header.set(nameBytes.subarray(0, Math.min(100, nameBytes.length)), 0)
    header.set(encoder.encode(`${data.length.toString(8).padStart(11, '0')}\0`), 124)
    header[156] = 0x30 // typeflag '0'（普通文件）
    header.set(encoder.encode(' '.repeat(8)), 148)
    let sum = 0
    for (const byte of header) sum += byte
    header.set(encoder.encode(`${sum.toString(8).padStart(6, '0')}\0 `), 148)
    const padded = new Uint8Array(Math.ceil(data.length / 512) * 512)
    padded.set(data)
    blocks.push(Uint8Array.from([...header, ...padded]))
  }
  const end = new Uint8Array(1024)
  const total = blocks.reduce((size, block) => size + block.length, 0) + end.length
  const out = new Uint8Array(total)
  let offset = 0
  for (const block of blocks) {
    out.set(block, offset)
    offset += block.length
  }
  out.set(end, offset)
  return gzipSync(out)
}

describe('运行资源服务（#791）：受信清单与在线来源分离', () => {
  const payloadB = new Uint8Array([8, 13])
  const lock: RuntimeResourceManifest = {
    owner: { addonId: 'example.one' }, resource: 'engine', version: '1.0.0',
    platform: 'any', arch: 'any',
    files: [MINIFEST_ONE_FILE[0], { name: 'b.bin', size: 2, sha256: sha256Hex(payloadB) }],
  }
  const urls = new Map([['a.js', 'https://mirror.example/a.js'], ['b.bin', 'https://mirror.example/b.bin']])

  it('两文件都在暂存区校验后才整体提交；按使用方与版本隔离，打开实际版本目录', async () => {
    const fs = new FakeVscodeFs(PAYLOAD_A)
    const first = new RuntimeResourceService(fs, lock)
    const other = new RuntimeResourceService(fs, { ...lock, owner: { addonId: 'example.two' } })
    const next = new RuntimeResourceService(fs, { ...lock, version: '1.1.0' })
    const progress: number[] = []
    fs.fetchBytes = async (url, limit) => {
      const data = url.endsWith('.bin') ? payloadB : PAYLOAD_A
      expect(limit).toBe(data.length)
      expect(await fs.stat(first.directory)).toBe(false)
      return data
    }
    const version = await first.download({ kind: 'files', urls }, {
      onProgress({ completed, total }) {
        expect(total).toBe(2)
        progress.push(completed)
      },
    })
    expect(version).toBe('1.0.0')
    expect(progress).toEqual([1, 2])
    expect(await first.verify()).toBe(true)
    expect(await other.verify()).toBe(false)
    expect(await next.verify()).toBe(false)
    expect(await other.openDirectory()).toBe(false)
    expect(await first.openDirectory()).toBe(true)
    expect(fs.reveal).toHaveBeenCalledExactlyOnceWith(first.directory)
    expect([...fs.files]).toEqual([[`${first.directory}/a.js`, PAYLOAD_A], [`${first.directory}/b.bin`, payloadB]])
  })

  it('第二个文件中断时清理部分暂存，不碰其他版本', async () => {
    const fs = new FakeVscodeFs(PAYLOAD_A)
    const service = new RuntimeResourceService(fs, lock)
    const next = new RuntimeResourceService(fs, { ...lock, version: '2.0.0' })
    const fetch = vi.spyOn(fs, 'fetchBytes')
    fetch.mockResolvedValueOnce(PAYLOAD_A).mockResolvedValueOnce(payloadB)
    await service.download({ kind: 'files', urls })
    fetch.mockResolvedValueOnce(PAYLOAD_A).mockRejectedValueOnce(new Error('offline'))
    await expect(next.download({ kind: 'files', urls })).rejects.toThrow('offline')
    expect(await next.verify()).toBe(false)
    expect(await service.verify()).toBe(true)
    expect([...fs.files.keys()]).toEqual([`${service.directory}/a.js`, `${service.directory}/b.bin`])
  })

  it('越界、大小写冲突、错误宿主、非 HTTPS 或非清单文件均不写入', async () => {
    const fs = new FakeVscodeFs(PAYLOAD_A)
    const fetch = vi.spyOn(fs, 'fetchBytes')
    for (const patch of [
      { owner: { addonId: '../other' } }, { resource: '..' }, { version: 'C:/escape' }, { arch: 'wrong-cpu' },
      { files: [] }, { files: [{ ...lock.files[0], name: '..\\bad.js' }] },
      { files: [...lock.files, { ...lock.files[0], name: 'A.js' }] },
    ]) {
      expect(() => new RuntimeResourceService(fs, { ...lock, ...patch })).toThrow()
    }
    const service = new RuntimeResourceService(fs, lock)
    const insecure = new Map(urls).set('a.js', 'http://mirror.example/a.js')
    await expect(service.download({ kind: 'files', urls: insecure })).rejects.toThrow()
    const entries = new Map([['a.js', PAYLOAD_A], ['b.bin', payloadB]])
    await expect(service.install(entries.set('another.exe', payloadB))).rejects.toThrow()
    await expect(service.install(new Map([['b.bin', payloadB]]))).rejects.toThrow()
    expect(fetch).not.toHaveBeenCalled()
    expect([...fs.files]).toEqual([])
  })

  it('无 Content-Length 的响应按实际字节限流，取消继续读取', async () => {
    const cancel = vi.fn()
    const body = new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array([1]))
        controller.enqueue(new Uint8Array([2, 3]))
      },
      cancel,
    })
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(body))
    try {
      await expect(fetchResourceBytes('https://mirror.example/test', 2)).rejects.toThrow(/size/)
      expect(cancel).toHaveBeenCalledOnce()
    } finally {
      fetch.mockRestore()
    }
  })
})

describe('JiebaResourceService.download（真实 fs 语义下）', () => {
  it('首次下载：staging 与版本目录均不存在时下载成功且无 staging 残留', async () => {
    const fs = new FakeVscodeFs(PAYLOAD_A)
    const service = createService(fs)
    await service.download()
    const notice = service.getState().notice
    expect(notice?.kind).toBe('downloaded')
    expect(service.getState().installed).toBe(true)
    expect(fs.files.get(`${JIEBA_INSTALL_DIR}/a.js`)).toEqual(PAYLOAD_A)
    expect(fs.dirs.has(STAGING_DIR)).toBe(false)
    expect(fs.files.has(`${STAGING_DIR}/a.js`)).toBe(false)
  })

  it('staging 残留孤儿文件：下载前被清理，版本目录只含清单文件', async () => {
    const fs = new FakeVscodeFs(PAYLOAD_A)
    await fs.mkdirp(STAGING_DIR)
    await fs.write(`${STAGING_DIR}/orphan.tmp`, new TextEncoder().encode('stale'))
    const service = createService(fs)
    await service.download()
    expect(service.getState().notice?.kind).toBe('downloaded')
    expect([...fs.files.keys()]).toEqual([`${JIEBA_INSTALL_DIR}/a.js`])
  })

  it('重下已安装版本：旧版本目录被替换，内容为新字节', async () => {
    const fs = new FakeVscodeFs(PAYLOAD_A)
    const service = createService(fs)
    await service.download()
    const stale = new TextEncoder().encode('stale old bytes')
    await fs.write(`${JIEBA_INSTALL_DIR}/a.js`, stale)
    await service.download()
    expect(service.getState().notice?.kind).toBe('downloaded')
    expect(fs.files.get(`${JIEBA_INSTALL_DIR}/a.js`)).toEqual(PAYLOAD_A)
  })
})

describe('Jieba 在线安装与上次可用副本（#791）', () => {
  const installed = `${JIEBA_INSTALL_DIR}/a.js`

  it('失败的目录提交不会丢失原目录，损坏的旧包仍不冒充可用', async () => {
    const fs = new FakeVscodeFs(PAYLOAD_A)
    const stale = new Uint8Array([1, 2, 3])
    await fs.mkdirp(JIEBA_INSTALL_DIR)
    await fs.write(installed, stale)
    const rename = fs.rename.bind(fs)
    fs.rename = async (from, to) => {
      if (from.includes('.staging')) throw new Error('rename failed')
      await rename(from, to)
    }
    const service = createService(fs)
    await service.download()
    expect(fs.files.get(installed)).toEqual(stale)
    expect(service.getState()).toMatchObject({ installed: false, notice: { kind: 'download-failed' } })
  })

  it('在暂存目录读回验证，拒绝写盘后变质的文件', async () => {
    const fs = new FakeVscodeFs(PAYLOAD_A)
    const write = fs.write.bind(fs)
    fs.write = (path, data) => write(path, new Uint8Array(data.length))
    const service = createService(fs)
    await service.download()
    expect(service.getState()).toMatchObject({ installed: false, notice: { kind: 'download-failed' } })
    expect([...fs.files]).toEqual([])
  })

  it('重下在网络或暂存阶段取消：信号送到下载端，保留已验证文件且不误报失败', async () => {
    for (const when of ['fetch', 'stage']) {
      const fs = new FakeVscodeFs(PAYLOAD_A)
      const service = createService(fs)
      await service.download()
      const controller = new AbortController()
      const rename = vi.spyOn(fs, 'rename')
      const write = fs.write.bind(fs)
      let observed: AbortSignal | undefined
      fs.fetchBytes = async (_url, _limit, signal) => {
        observed = signal
        if (when === 'fetch') controller.abort()
        return PAYLOAD_A // 不配合取消的下载器也不得提交迟到的字节
      }
      fs.write = async (path, bytes) => {
        await write(path, bytes)
        if (when === 'stage') controller.abort()
      }
      await service.download({ signal: controller.signal })
      expect(observed).toBe(controller.signal)
      expect(controller.signal.aborted).toBe(true)
      expect(service.getState()).toMatchObject({ status: 'idle', installed: true, notice: null })
      expect(rename).not.toHaveBeenCalled()
      expect([...fs.files]).toEqual([[installed, PAYLOAD_A]])
    }
  })

  it('修复损坏目录时若已备份但尚未提交，取消会恢复原目录', async () => {
    const fs = new FakeVscodeFs(PAYLOAD_A)
    const stale = new Uint8Array([42])
    await fs.mkdirp(JIEBA_INSTALL_DIR)
    await fs.write(installed, stale)
    const controller = new AbortController()
    const rename = fs.rename.bind(fs)
    fs.rename = async (from, to) => {
      await rename(from, to)
      if (from === JIEBA_INSTALL_DIR) controller.abort()
    }
    const service = createService(fs)
    await service.download({ signal: controller.signal })
    expect(service.getState()).toMatchObject({ installed: false, notice: null })
    expect([...fs.files]).toEqual([[installed, stale]])
  })

  it('重启复用旧目录；打开前文件被破坏则撤回可用状态，不重复播报下载成功', async () => {
    const fs = new FakeVscodeFs(PAYLOAD_A)
    const service = createService(fs)
    await service.download()
    const fetch = vi.spyOn(fs, 'fetchBytes')
    expect(await createService(fs).verifyInstalled()).toBe(true)
    expect(fetch).not.toHaveBeenCalled()
    await fs.write(installed, new Uint8Array(PAYLOAD_A.length))
    await service.openInstallDirectory()
    expect(fs.reveal).not.toHaveBeenCalled()
    expect(service.getState()).toMatchObject({ installed: false, notice: null })
  })

  it('等长错误摘要、网络中断均保留已有安装；未安装时不打开目录', async () => {
    const fs = new FakeVscodeFs(PAYLOAD_A)
    const service = createService(fs)
    await service.openInstallDirectory()
    expect(fs.reveal).not.toHaveBeenCalled()
    await service.download()
    for (const reason of ['sha256 mismatch', 'connection reset']) {
      fs.fetchBytes = async () => {
        if (reason === 'connection reset') throw new Error(reason)
        return new Uint8Array(PAYLOAD_A.length)
      }
      await service.download()
      expect(service.getState()).toMatchObject({
        installed: true, notice: { kind: 'download-failed', detail: expect.stringContaining(reason) },
      })
      expect([...fs.files]).toEqual([[installed, PAYLOAD_A]])
    }
    await service.openInstallDirectory()
    expect(fs.reveal).toHaveBeenCalledWith(JIEBA_INSTALL_DIR)
  })

  it('自定义 HTTPS 直下与 npmmirror 单归档经相同文件级锁版检查', async () => {
    const fs = new FakeVscodeFs(PAYLOAD_A)
    const fetch = vi.spyOn(fs, 'fetchBytes')
    let mode: 'custom' | 'npmmirror' = 'custom'
    const service = new JiebaResourceService(fs,
      () => ({ mode, customUrl: 'https://mirror.example/jieba/', localPath: '' }), MINIFEST_ONE_FILE)
    await service.download()
    expect(fetch.mock.calls[0].slice(0, 2)).toEqual(['https://mirror.example/jieba/a.js', PAYLOAD_A.length])
    expect(service.getState().notice?.kind).toBe('downloaded')
    mode = 'npmmirror'
    fetch.mockResolvedValueOnce(buildTarball([['package/pkg/web/a.js', new Uint8Array(PAYLOAD_A.length)]]))
    await service.download()
    expect(fetch.mock.calls[1][0]).toBe('https://registry.npmmirror.com/jieba-wasm/-/jieba-wasm-2.4.0.tgz')
    expect(service.getState()).toMatchObject({
      installed: true, notice: { kind: 'download-failed', detail: expect.stringContaining('sha256 mismatch') },
    })
    fetch.mockResolvedValueOnce(buildTarball([['package/pkg/web/a.js', PAYLOAD_A]]))
    await service.download()
    expect(service.getState().notice?.kind).toBe('downloaded')
  })
})

describe('JiebaResourceService.delete（真实 fs 语义下）', () => {
  it('资源不存在时删除幂等成功（deleted 而非 delete-failed）', async () => {
    const fs = new FakeVscodeFs(PAYLOAD_A)
    const service = createService(fs)
    await service.delete()
    expect(service.getState().notice?.kind).toBe('deleted')
    expect(service.getState().installed).toBe(false)
  })
})

describe('Jieba 存量接管（#798）', () => {
  const directory = JIEBA_INSTALL_DIR
  const installed = directory + '/a.js'

  it('直接接管旧版只读目录，启动与打开不读下载源；离线重装失败仍能使用原件', async () => {
    const fs = new FakeVscodeFs(PAYLOAD_A)
    await fs.mkdirp(directory)
    await fs.write(installed, PAYLOAD_A)
    const readOnly = async (): Promise<never> => { throw new Error('read only') }
    const fetch = vi.spyOn(fs, 'fetchBytes')
    const mkdir = vi.spyOn(fs, 'mkdirp').mockImplementation(readOnly)
    const rename = vi.spyOn(fs, 'rename').mockImplementation(readOnly)
    const remove = vi.spyOn(fs, 'rmdir').mockImplementation(readOnly)
    const source = vi.fn(() => ({ mode: 'local' as const, localPath: 'D:/old.tgz', customUrl: '' }))
    fs.externalFiles.set('D:/old.tgz', buildTarball([['package/pkg/web/a.js', PAYLOAD_A]]))
    const service = new JiebaResourceService(fs, source, MINIFEST_ONE_FILE)
    expect(await service.verifyInstalled()).toBe(true)
    await service.openInstallDirectory()
    expect(source).not.toHaveBeenCalled()
    expect(mkdir).not.toHaveBeenCalled()
    expect(service.getState()).toMatchObject({ installed: true, notice: null })
    await service.download()
    expect(service.getState()).toMatchObject({ installed: true, notice: { kind: 'install-failed', detail: 'read only' } })
    await service.openInstallDirectory()
    expect(fs.reveal.mock.calls).toEqual([[directory], [directory]])
    expect(fetch).not.toHaveBeenCalled()
    expect(rename).not.toHaveBeenCalled()
    expect(remove).not.toHaveBeenCalled()
    expect(fs.files.get(installed)).toBe(PAYLOAD_A)
  })

  it('后一次复核发现损坏时，迟到的启动检查不能把资源重新标成可用', async () => {
    const fs = new FakeVscodeFs(PAYLOAD_A)
    const service = createService(fs)
    let release!: () => void
    const stale = new Promise<Uint8Array>(resolve => { release = () => resolve(PAYLOAD_A) })
    const read = vi.spyOn(fs, 'read').mockReturnValueOnce(stale)
    const startup = service.verifyInstalled()
    await vi.waitFor(() => expect(read).toHaveBeenCalledOnce())
    expect(await service.verifyInstalled()).toBe(false)
    release()
    expect(await startup).toBe(false)
    expect(service.getState().installed).toBe(false)
  })

  it('设置页确认删除后资源若已变动，不删除未通过复核的文件', async () => {
    const fs = new FakeVscodeFs(PAYLOAD_A)
    await fs.mkdirp(directory)
    await fs.write(installed, PAYLOAD_A)
    const service = createService(fs)
    expect(await service.verifyInstalled()).toBe(true)
    const modified = new Uint8Array(PAYLOAD_A.length)
    await fs.write(installed, modified)
    await service.delete()
    expect(service.getState()).toMatchObject({ installed: false, notice: { kind: 'delete-failed' } })
    expect(fs.files.get(installed)).toBe(modified)
  })

  it('装载失败回报经状态广播回流时只通知一次，不重试到死循环', async () => {
    const fs = new FakeVscodeFs(PAYLOAD_A)
    const service = createService(fs)
    await service.download()
    const notified = vi.fn()
    service.onStateChanged(notified)
    service.reportLoadFailed('wasm init')
    service.reportLoadFailed('wasm init')
    expect(notified).toHaveBeenCalledOnce()
    expect(service.getState().notice?.kind).toBe('load-failed')
  })

  it('从目录读取中取消后不再采集后续文件，保留原件且不报错', async () => {
    const fs = new FakeVscodeFs(PAYLOAD_A)
    const other = { ...MINIFEST_ONE_FILE[0], name: 'b.wasm', npmPath: 'pkg/web/b.wasm' }
    const manifest = [...MINIFEST_ONE_FILE, other]
    await fs.mkdirp(directory)
    fs.externalDirs.add('D:/offline')
    for (const file of manifest) {
      await fs.write(directory + '/' + file.name, PAYLOAD_A)
      fs.externalFiles.set('D:/offline/' + file.name, PAYLOAD_A)
    }
    const controller = new AbortController()
    const read = vi.spyOn(fs, 'readExternal').mockImplementationOnce(async () => {
      controller.abort()
      return PAYLOAD_A
    })
    const service = new JiebaResourceService(fs,
      () => ({ mode: 'local', localPath: 'D:/offline', customUrl: '' }), manifest)
    await service.download({ signal: controller.signal })
    expect(read).toHaveBeenCalledExactlyOnceWith('D:/offline/a.js')
    expect(service.getState()).toMatchObject({ installed: true, status: 'idle', notice: null })
    expect([...fs.dirs]).toEqual([directory])
  })
})

describe('planJiebaLocalInstall（local 源规划纯函数）', () => {
  it('空白路径拒绝（ok=false invalid-local-path）；常规路径 trim 后透传', () => {
    expect(planJiebaLocalInstall('')).toEqual({ ok: false, reason: 'invalid-local-path' })
    expect(planJiebaLocalInstall('   ')).toEqual({ ok: false, reason: 'invalid-local-path' })
    expect(planJiebaLocalInstall('  D:/pkg  ')).toEqual({ ok: true, kind: 'local', path: 'D:/pkg' })
  })

  it('planJiebaDownload 显式拒绝 local 档（评审 A3：不落入 custom 分支产出误导 reason）', () => {
    expect(planJiebaDownload('local', '')).toEqual({ ok: false, reason: 'local-mode' })
  })
})

describe('JiebaResourceService.download（local 源离线安装，#630）', () => {
  it('目录形态：目录内同名清单文件逐个校验后落盘，notice 为 installed', async () => {
    const fs = new FakeVscodeFs(PAYLOAD_A)
    fs.externalDirs.add('D:/offline/jieba-2.4.0')
    fs.externalFiles.set('D:/offline/jieba-2.4.0/a.js', PAYLOAD_A)
    const service = createLocalService(fs, 'D:/offline/jieba-2.4.0/')
    await service.download()
    expect(service.getState().notice?.kind).toBe('installed')
    expect(service.getState().installed).toBe(true)
    expect(fs.files.get(`${JIEBA_INSTALL_DIR}/a.js`)).toEqual(PAYLOAD_A)
    expect(fs.dirs.has(STAGING_DIR)).toBe(false)
  })

  it('Windows 风格路径（尾反斜杠、混合分隔符）：归一后命中同一目录（评审 A5）', async () => {
    const fs = new FakeVscodeFs(PAYLOAD_A)
    fs.externalDirs.add('D:/offline/pkg')
    fs.externalFiles.set('D:/offline/pkg/a.js', PAYLOAD_A)
    const service = createLocalService(fs, 'D:\\offline\\pkg\\')
    await service.download()
    expect(service.getState().notice?.kind).toBe('installed')
    expect(fs.files.get(`${JIEBA_INSTALL_DIR}/a.js`)).toEqual(PAYLOAD_A)
  })

  it('退化路径形态（`/` 与裸盘符 `C:\\`）：按无效路径拒绝而非读盘根（评审 C4）', async () => {
    for (const degenerate of ['/', 'C:\\']) {
      const fs = new FakeVscodeFs(PAYLOAD_A)
      const service = createLocalService(fs, degenerate)
      await service.download()
      const notice = service.getState().notice
      expect(notice?.kind).toBe('install-failed')
      expect((notice as { detail?: string }).detail).toContain('invalid local path')
    }
  })

  it('tgz 形态：npm tarball 解包提取 package/ 前缀条目并校验落盘', async () => {
    const fs = new FakeVscodeFs(PAYLOAD_A)
    fs.externalFiles.set('D:/offline/jieba-wasm-2.4.0.tgz',
      buildTarball([['package/pkg/web/a.js', PAYLOAD_A]]))
    const service = createLocalService(fs, 'D:/offline/jieba-wasm-2.4.0.tgz')
    await service.download()
    expect(service.getState().notice?.kind).toBe('installed')
    // tarball 提取产物是 Buffer 视图（gunzipSync 返回 Buffer），按字节内容断言
    expect(new Uint8Array(fs.files.get(`${JIEBA_INSTALL_DIR}/a.js`)!)).toEqual(PAYLOAD_A)
  })

  it('路径不可达：install-failed 且不留半成品', async () => {
    const fs = new FakeVscodeFs(PAYLOAD_A)
    const service = createLocalService(fs, 'E:/missing')
    await service.download()
    const notice = service.getState().notice
    expect(notice?.kind).toBe('install-failed')
    expect(service.getState().installed).toBe(false)
    expect(fs.dirs.has(STAGING_DIR)).toBe(false)
  })

  it('空路径：install-failed（invalid local path）', async () => {
    const fs = new FakeVscodeFs(PAYLOAD_A)
    const service = createLocalService(fs, '  ')
    await service.download()
    expect(service.getState().notice?.kind).toBe('install-failed')
    expect((service.getState().notice as { detail?: string }).detail).toContain('invalid local path')
  })

  it('目录缺清单文件：install-failed 且无 staging 残留', async () => {
    const fs = new FakeVscodeFs(PAYLOAD_A)
    fs.externalDirs.add('D:/offline/empty')
    const service = createLocalService(fs, 'D:/offline/empty')
    await service.download()
    expect(service.getState().notice?.kind).toBe('install-failed')
    expect(fs.dirs.has(STAGING_DIR)).toBe(false)
    expect(fs.files.has(`${JIEBA_INSTALL_DIR}/a.js`)).toBe(false)
  })

  it('哈希不符（等长篡改，真正触发 sha256 分支）：install-failed 且无半成品', async () => {
    const fs = new FakeVscodeFs(PAYLOAD_A)
    fs.externalDirs.add('D:/offline/tampered')
    // 与 PAYLOAD_A 等长（20 字节）不同内容——size 先行的校验不再拦截，
    // 断言落到 sha256 分支（评审 A1：原 14 字节用例实际走的是 size 分支）
    fs.externalFiles.set('D:/offline/tampered/a.js', new TextEncoder().encode('tampered payload !!!'))
    const service = createLocalService(fs, 'D:/offline/tampered')
    await service.download()
    const notice = service.getState().notice
    expect(notice?.kind).toBe('install-failed')
    expect((notice as { detail?: string }).detail).toContain('sha256 mismatch')
    expect(fs.files.has(`${JIEBA_INSTALL_DIR}/a.js`)).toBe(false)
  })

  it('已有安装时离线重装失败：notice install-failed 但 installed 保持 true、既有文件字节不变（评审 A1）', async () => {
    const fs = new FakeVscodeFs(PAYLOAD_A)
    fs.externalDirs.add('D:/offline/pkg')
    fs.externalFiles.set('D:/offline/pkg/a.js', PAYLOAD_A)
    const service = createLocalService(fs, 'D:/offline/pkg')
    await service.download()
    expect(service.getState().installed).toBe(true)
    // 改指向等长篡改目录重装：收集阶段即失败，未触碰既有安装
    fs.externalDirs.add('D:/offline/tampered')
    fs.externalFiles.set('D:/offline/tampered/a.js', new TextEncoder().encode('tampered payload !!!'))
    const service2 = new JiebaResourceService(
      fs, () => ({ mode: 'local', customUrl: '', localPath: 'D:/offline/tampered' }), MINIFEST_ONE_FILE)
    await service2.download()
    expect(service2.getState().notice?.kind).toBe('install-failed')
    expect(service2.getState().installed).toBe(true)
    expect(fs.files.get(`${JIEBA_INSTALL_DIR}/a.js`)).toEqual(PAYLOAD_A)
  })

  it('超上限的 tarball 文件：stat size 先行拒绝，不读入内存（评审 C1）', async () => {
    const fs = new FakeVscodeFs(PAYLOAD_A)
    fs.externalFiles.set('D:/offline/huge.tgz', buildTarball([['package/pkg/web/a.js', PAYLOAD_A]]))
    fs.externalSizeOverrides.set('D:/offline/huge.tgz', JIEBA_LOCAL_READ_LIMIT_BYTES + 1)
    const service = createLocalService(fs, 'D:/offline/huge.tgz')
    await service.download()
    const notice = service.getState().notice
    expect(notice?.kind).toBe('install-failed')
    expect((notice as { detail?: string }).detail).toContain('exceeds local read limit')
  })

  it('目录内单文件超上限：逐文件 stat 先行拒绝（评审 C1）', async () => {
    const fs = new FakeVscodeFs(PAYLOAD_A)
    fs.externalDirs.add('D:/offline/bigdir')
    fs.externalFiles.set('D:/offline/bigdir/a.js', PAYLOAD_A)
    fs.externalSizeOverrides.set('D:/offline/bigdir/a.js', JIEBA_LOCAL_READ_LIMIT_BYTES + 1)
    const service = createLocalService(fs, 'D:/offline/bigdir')
    await service.download()
    expect(service.getState().notice?.kind).toBe('install-failed')
    expect((service.getState().notice as { detail?: string }).detail).toContain('exceeds local read limit')
  })

  it('tarball 解压输出上限：超限 gzip 在 gunzip 阶段抛错（评审 C1 zip bomb 防御）', () => {
    const tgz = buildTarball([['package/pkg/web/a.js', PAYLOAD_A]])
    // 输出 2048 字节（512 头 + 512 数据 + 1024 收尾），注入 512 上限
    expect(() => extractTarEntries(tgz, 512)).toThrow()
  })

  it('采集中途切档：入口源快照决定采集路径与 notice 归类（评审 C2）', async () => {
    const fs = new FakeVscodeFs(PAYLOAD_A)
    let reads = 0
    const service = new JiebaResourceService(
      fs,
      () => {
        reads += 1
        // 第二次起模拟用户已把源切到 local——若采集器重新读设置即会走错路径
        return { mode: reads > 1 ? 'local' : 'jsdelivr', customUrl: '', localPath: '' }
      },
      MINIFEST_ONE_FILE)
    await service.download()
    expect(service.getState().notice?.kind).toBe('downloaded')
    expect(fs.files.get(`${JIEBA_INSTALL_DIR}/a.js`)).toEqual(PAYLOAD_A)
  })

  it('非 tar 普通文件：install-failed（gunzip 失败归入安装失败）', async () => {
    const fs = new FakeVscodeFs(PAYLOAD_A)
    fs.externalFiles.set('D:/offline/not-a-tarball.txt', new TextEncoder().encode('plain text'))
    const service = createLocalService(fs, 'D:/offline/not-a-tarball.txt')
    await service.download()
    expect(service.getState().notice?.kind).toBe('install-failed')
  })
})
