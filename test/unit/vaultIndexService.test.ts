// #197 宿主索引服务契约测试：扫描 / 持久化恢复 / 覆盖层 / 反链查询 /
// 多根边界 / 生命周期。端口全注入（fake 内存文件系统），不依赖 vscode。
import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest'
import { VaultIndexService, normalizeSeparators, vaultIdentityToFsPath, type VaultIndexScanPort, type VaultIndexStoragePort, type VaultTargetChangeEvent } from '../../src/host/vaultIndexService'
import { loadSnapshot, rootKeyOf } from '../../src/shared/vaultIndexSnapshot'
import { shortnameLookupResolution } from '../../src/shared/vaultLink'

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.useRealTimers()
})

const ROOT_KEY = rootKeyOf('file:///c%3A/vault')
const STORE_BASE = `C:/store/vsidian-index/${ROOT_KEY}`

/** 根形态：win32 语义（与本地宿主一致）；路径用 / 书写由服务归一 */
// 测试钉住 win32 语义：fixture 路径与断言全按 win32 形态书写（C:/、大小写折叠），
// isWindowsHost 注入即为此可测性服务——不随运行平台漂移（CI Linux 同样按 win32 语义断言）
const IS_WIN = true

type WatchEvent = (fsPath: string, kind?: 'create' | 'change' | 'delete') => void

interface FakeFs {
  files: Map<string, string>       // 绝对路径（/ 形态）→ 内容（原样，可含 \r\n）
  stats: Map<string, { mtimeMs: number; size: number; birthtimeMs?: number }>
}

function makeFs(initial: Record<string, string> = {}): FakeFs {
  const files = new Map(Object.entries(initial))
  const stats = new Map<string, { mtimeMs: number; size: number; birthtimeMs?: number }>()
  for (const [p, c] of files) {
    stats.set(p, { mtimeMs: 1_700_000_000_000, size: c.length })
  }
  return { files, stats }
}

/** 扫描端口：listMarkdownFiles 按扩展名过滤 .md（磁盘真实形态，/ 分隔）；
 *  inaccessible 集合模拟 SSH 断连/权限错误（accessOf 返回 inaccessible）；
 *  #377 T02 起 listAllFiles 支持全文件列举（目录推导 + skipDir 剪枝 +
 *  failedDirs 三态）与 watcher 事件手动发射（emit） */
function scanPortOf(fs: FakeFs, events: string[] = []): VaultIndexScanPort & {
  yields: number
  inaccessible: Set<string>
  inaccessibleDirs: Set<string>
  emit: WatchEvent
  listAllCalls: number
} {
  const watchers: WatchEvent[] = []
  const isDir = (key: string) => [...fs.files.keys()].some((p) => p.startsWith(key + '/'))
  return {
    yields: 0,
    inaccessible: new Set<string>(),
    inaccessibleDirs: new Set<string>(),
    listAllCalls: 0,
    emit(fsPath, kind) {
      for (const w of watchers) w(fsPath, kind)
    },
    async listMarkdownFiles(rootFsPath: string) {
      const prefix = rootFsPath.replace(/\\/g, '/').replace(/\/$/, '') + '/'
      return [...fs.files.keys()].filter((p) => p.startsWith(prefix) && /\.md$/i.test(p))
    },
    async listAllFiles(rootFsPath: string, opts?: { skipDir?: (fsPath: string) => boolean }) {
      this.listAllCalls += 1
      const prefix = rootFsPath.replace(/\\/g, '/').replace(/\/$/, '') + '/'
      const all = [...fs.files.keys()].filter((p) => p.startsWith(prefix))
      // 根内祖先目录推导（含根自身）
      const dirs = new Set<string>([prefix.slice(0, -1)])
      for (const p of all) {
        let d = p.slice(0, p.lastIndexOf('/'))
        while (d.length >= prefix.length - 1 && !dirs.has(d)) {
          dirs.add(d)
          if (d.length <= prefix.length) break
          d = d.slice(0, d.lastIndexOf('/'))
        }
      }
      // 不可访问目录（三态：子树不列举且记 failedDirs——不冒充删除）
      const failedDirs = [...dirs].filter((d) => this.inaccessibleDirs.has(d))
      // 剪枝目录（skipDir 判定；剪掉的子树不进 failedDirs）
      const prunedDirs = new Set<string>()
      if (opts?.skipDir) {
        for (const d of dirs) {
          if (opts.skipDir(d.replace(/\\/g, '/'))) {
            prunedDirs.add(d)
          }
        }
      }
      const blocked = (p: string) =>
        failedDirs.some((d) => p.startsWith(`${d}/`)) || [...prunedDirs].some((d) => p.startsWith(`${d}/`))
      return { files: all.filter((p) => !blocked(p)), failedDirs }
    },
    async readFileText(fsPath: string) {
      const key = fsPath.replace(/\\/g, '/')
      if (this.inaccessible.has(key)) {
        return null // 不可访问：读失败（与真实 EACCES/断连一致）
      }
      return fs.files.get(key) ?? null
    },
    async statFile(fsPath: string) {
      const key = fsPath.replace(/\\/g, '/')
      if (this.inaccessible.has(key)) {
        return null // 不可访问：stat 失败
      }
      return fs.stats.get(key) ?? (isDir(key) ? { type: 'dir' as const, mtimeMs: 1, size: 0 } : null)
    },
    async accessOf(fsPath: string) {
      const key = fsPath.replace(/\\/g, '/')
      if (this.inaccessible.has(key)) {
        return 'inaccessible' as const
      }
      return fs.files.has(key) || isDir(key) ? ('ok' as const) : ('missing' as const)
    },
    watchRoot(_rootFsPath, onEvent) {
      events.push('watch')
      watchers.push(onEvent)
      return () => events.push('unwatch')
    },
    async yieldToEventLoop() {
      this.yields += 1
      await Promise.resolve()
    },
  } as VaultIndexScanPort & {
    yields: number
    inaccessible: Set<string>
    inaccessibleDirs: Set<string>
    emit: WatchEvent
    listAllCalls: number
  }
}

/** 存储端口：内存目录树（沿用 snapshot 的 `/` 拼接路径） */
function storagePortOf(): VaultIndexStoragePort & { files: Map<string, string>; writes: string[] } {
  const files = new Map<string, string>()
  const writes: string[] = []
  return {
    files,
    writes,
    async listDirs(baseDir: string) {
      const names = new Set<string>()
      for (const key of files.keys()) {
        if (!key.startsWith(baseDir + '/')) continue
        const rest = key.slice(baseDir.length + 1)
        if (rest.includes('/')) names.add(rest.split('/')[0])
      }
      return [...names]
    },
    async listFiles(baseDir: string) {
      const names = new Set<string>()
      for (const key of files.keys()) {
        if (!key.startsWith(baseDir + '/')) continue
        const rest = key.slice(baseDir.length + 1)
        if (!rest.includes('/')) names.add(rest)
      }
      return [...names]
    },
    async readFile(path: string) {
      const content = files.get(path)
      if (content === undefined) throw new Error(`ENOENT ${path}`)
      return content
    },
    async writeFile(path: string, content: string) {
      writes.push(path)
      files.set(path, content)
    },
    async removeDir(path: string) {
      for (const key of [...files.keys()]) {
        if (key === path || key.startsWith(path + '/')) files.delete(key)
      }
    },
    async ensureDir() {},
  }
}

function makeService(fs: FakeFs, opts: { storageRoot?: string; isWindowsHost?: boolean; excludePatterns?: readonly string[] } = {}) {
  const scan = scanPortOf(fs)
  const storage = storagePortOf()
  const service = new VaultIndexService(scan, storage, {
    storageRoot: opts.storageRoot ?? 'C:/store',
    isWindowsHost: opts.isWindowsHost ?? IS_WIN,
    scanBatchFiles: 2,
    ...(opts.excludePatterns ? { excludePatterns: opts.excludePatterns } : {}),
  })
  return { service, scan, storage, fs }
}


/** 类型收窄：非 ready 直接失败（用例语义即期望 ready） */
function itemsOf(r: Awaited<ReturnType<VaultIndexService['backlinksOf']>>) {
  if (r.status !== 'ready') {
    throw new Error(`期望 ready 状态，实际 ${r.status}`)
  }
  return r.items
}

describe('VaultIndexService：初始化与持久化', () => {
  it('R15 二遍按来源替换边且沿扫描批大小让出，不保留旧边或串到其他来源', async () => {
    const fs = makeFs({
      'C:/vault/a.md': '[old](./old.png)',
      'C:/vault/b.md': '[old](./old.png)',
      'C:/vault/c.md': '[old](./old.png)',
      'C:/vault/d.md': '[old](./old.png)',
      'C:/vault/keep.md': '[keep](./new.png)',
      'C:/vault/old.png': 'old',
      'C:/vault/new.png': 'new',
    })
    const { service, scan } = makeService(fs)
    const reads = new Map<string, number>()
    const read = scan.readFileText.bind(scan)
    let batch = 0
    let maxBatch = 0
    scan.readFileText = async (path) => {
      const key = normalizeSeparators(path)
      const count = (reads.get(key) ?? 0) + 1
      reads.set(key, count)
      if (count === 2) {
        maxBatch = Math.max(maxBatch, ++batch)
        if (key.endsWith('/a.md') || key.endsWith('/d.md')) return '[new](./new.png)'
        if (key.endsWith('/c.md')) return 'no links'
      }
      return read(path)
    }
    const yieldOriginal = scan.yieldToEventLoop.bind(scan)
    scan.yieldToEventLoop = async () => { batch = 0; await yieldOriginal() }
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    expect([...reads.values()]).toEqual([2, 2, 2, 2, 2])
    expect(itemsOf(await service.backlinksOf('C:/vault/old.png')).map((item) => item.sourceRelPath)).toEqual(['b.md'])
    expect(itemsOf(await service.backlinksOf('C:/vault/new.png')).map((item) => item.sourceRelPath)).toEqual(['a.md', 'd.md', 'keep.md'])
    expect(service.maintenanceInfo().roots[0]!.edgeCount).toBe(4)
    expect(maxBatch).toBeLessThanOrEqual(2)
    service.dispose()
  })

  it('无快照时全量扫描建索引并提交快照（CURRENT 指向新代）', async () => {
    const { service, storage } = makeService(makeFs({
      'C:/vault/a.md': '# A\n\n见 [[b]]。\n',
      'C:/vault/b.md': '# B\n',
    }))
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    // 片落在代目录下（baseDir/gen-xxxxxx-writer/shard-NNN.json）
    const shardKeys = [...storage.files.keys()].filter((k) => k.endsWith('/shard-000.json'))
    expect(shardKeys.length).toBeGreaterThan(0)
    expect(shardKeys[0]!.startsWith(`${STORE_BASE}/gen-`)).toBe(true)
    // CURRENT 存在且指向完整代
    const current = storage.files.get(`${STORE_BASE}/CURRENT`)!
    expect(current).toMatch(/^gen-000001-/)
  })

  it('有健康快照时直接恢复、不重扫正文（readFileText 不被调用）', async () => {
    const fs = makeFs({
      'C:/vault/a.md': '# A\n\n见 [[b]]。\n',
      'C:/vault/b.md': '# B\n',
    })
    const first = makeService(fs)
    await first.service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    // 第二实例：同存储目录 + 换一份正文磁盘内容（快照恢复不读正文，
    // 恢复期间正文变化由 watcher/保存重扫兜底——此处验证不读）
    const readSpy = vi.spyOn(first.scan, 'readFileText')
    const second = new VaultIndexService(first.scan, first.storage, {
      storageRoot: 'C:/store', isWindowsHost: IS_WIN,
    })
    await second.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    expect(readSpy).not.toHaveBeenCalled()
    const result = await second.backlinksOf('C:/vault/b.md')
    expect(result.status).toBe('ready')
    expect(itemsOf(result).map((i) => i.sourceRelPath)).toEqual(['a.md'])
    readSpy.mockRestore()
  })

  it('快照损坏时回退重建（loadSnapshot null → 全量扫描）', async () => {
    const fs = makeFs({
      'C:/vault/a.md': '# A\n\n见 [[b]]。\n',
      'C:/vault/b.md': '# B\n',
    })
    const first = makeService(fs)
    await first.service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    // 损坏：清空全部片文件
    for (const key of [...first.storage.files.keys()]) {
      if (key.includes('/shard-')) first.storage.files.set(key, '{corrupted')
    }
    const second = new VaultIndexService(first.scan, first.storage, {
      storageRoot: 'C:/store', isWindowsHost: IS_WIN,
    })
    await second.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    const result = await second.backlinksOf('C:/vault/b.md')
    expect(result.status).toBe('ready')
    expect(itemsOf(result)).toHaveLength(1)
  })

  it('扫描分批让出事件循环（batch=2 时 2 文件至少 2 次 yield）', async () => {
    const { service, scan } = makeService(makeFs({
      'C:/vault/a.md': '# A\n',
      'C:/vault/b.md': '# B\n',
      'C:/vault/c.md': '# C\n',
    }))
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    expect((scan as { yields: number }).yields).toBeGreaterThanOrEqual(2)
  })
})

describe('VaultIndexService：反链查询', () => {
  const BASE_FS = {
    'C:/vault/a.md': '# A\n\n引用 [[目标]] 与 [文字](./目标.md)。\n',
    'C:/vault/sub/c.md': '# C\n\n上行 [[../目标]]。\n',
    'C:/vault/目标.md': '# 目标\n',
    'C:/vault/孤岛.md': '# 孤岛\n',
  }

  it('多来源聚合：来源文件、行号与片段定位，按来源路径/位置稳定排序', async () => {
    const { service } = makeService(makeFs(BASE_FS))
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    const result = await service.backlinksOf('C:/vault/目标.md')
    expect(result.status).toBe('ready')
    expect(itemsOf(result).map((i) => [i.sourceRelPath, i.kind])).toEqual([
      ['a.md', 'wikilink'],
      ['a.md', 'mdlink'],
      ['sub/c.md', 'wikilink'],
    ])
    // 行号 1 基、片段含引用文字
    expect(itemsOf(result)[0]!.line).toBe(3)
    expect(itemsOf(result)[0]!.snippet).toContain('引用 [[目标]]')
  })

  it('无引用返回 ready + 空列表；无工作区文档返回 no-workspace 失败态', async () => {
    const { service } = makeService(makeFs(BASE_FS))
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    expect(await service.backlinksOf('C:/vault/孤岛.md')).toMatchObject({ status: 'ready', items: [] })
    expect(await service.backlinksOf('D:/other/x.md')).toMatchObject({ status: 'error', reason: 'no-workspace' })
  })

  it('未就绪（扫描中）返回 loading 状态', async () => {
    let releaseScan: (() => void) | undefined
    const gate = new Promise<void>((r) => {
      releaseScan = r
    })
    const fs = makeFs(BASE_FS)
    const scan = scanPortOf(fs)
    const origList = scan.listMarkdownFiles.bind(scan)
    scan.listMarkdownFiles = async (root: string) => {
      await gate
      return origList(root)
    }
    const service = new VaultIndexService(scan, storagePortOf(), { storageRoot: 'C:/store', isWindowsHost: IS_WIN })
    const init = service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    await Promise.resolve()
    const during = await service.backlinksOf('C:/vault/目标.md')
    expect(during.status).toBe('loading')
    releaseScan!()
    await init
  })
})

describe('VaultIndexService：覆盖层与保存', () => {
  it('R6-S1：D 的反链片段读盘期间，同步查到 C 刚写入覆盖层的块引用并排除来源自身', async () => {
    const target = 'C:/vault/B.md'
    const origin = 'C:/vault/A.md'
    const other = 'C:/vault/C.md'
    const plain = 'C:/vault/D.md'
    const { service, scan } = makeService(makeFs({
      [target]: 'Block\n\n^abc123',
      [origin]: '',
      [other]: '',
      [plain]: '[[B]]',
    }))
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    service.applyUnsaved(origin, 2, '[[B#^abc123]]')
    await vi.advanceTimersByTimeAsync(700)

    let releaseRead!: () => void
    const reading = new Promise<void>((resolve) => { releaseRead = resolve })
    const read = scan.readFileText.bind(scan)
    const snippetReads = vi.spyOn(scan, 'readFileText').mockImplementation(async (fsPath) => {
      await reading
      return read(fsPath)
    })
    const queriedTarget = 'c:\\VAULT\\b.md'
    const excludedOrigin = 'c:/VAULT/a.MD'
    expect(service.hasOtherBlockBacklink(queriedTarget, 'abc123')).toBe(true)
    expect(service.hasOtherBlockBacklink(queriedTarget, 'abc123', excludedOrigin)).toBe(false)
    expect(snippetReads).not.toHaveBeenCalled()

    const panel = service.backlinksOf(queriedTarget)
    try {
      expect(snippetReads.mock.calls.map(([p]) => normalizeSeparators(p))).toEqual([plain])
      service.applyUnsaved(other, 2, '[[B#^abc123]]')
      await vi.advanceTimersByTimeAsync(700)

      expect(service.hasOtherBlockBacklink(queriedTarget, ' abc123 ', excludedOrigin)).toBe(true)
      expect(service.hasOtherBlockBacklink(queriedTarget, 'ABC123', excludedOrigin)).toBe(false)
      expect(snippetReads).toHaveBeenCalledTimes(1)
    } finally {
      releaseRead()
      await panel
      service.dispose()
    }
  })

  it('未保存内容即时反映（去抖窗口内的最新版本胜出），不写磁盘基线', async () => {
    const { service, fs, storage } = makeService(makeFs({
      'C:/vault/a.md': '# A\n\n引用 [[目标]]。\n',
      'C:/vault/目标.md': '# 目标\n',
    }))
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    const before = await storage.readFile([...storage.files.keys()].find((k) => k.endsWith('CURRENT'))!)
    // 未保存编辑：a.md 删除引用
    service.applyUnsaved('C:/vault/a.md', 3, '# A\n\n引用消失。\n')
    await vi.advanceTimersByTimeAsync(700)
    const result = await service.backlinksOf('C:/vault/目标.md')
    expect(itemsOf(result)).toHaveLength(0)
    // 磁盘基线未变（快照不因覆盖层重写）
    expect(storage.files.get([...storage.files.keys()].find((k) => k.endsWith('CURRENT'))!)).toBe(before)
    expect(fs.files.get('C:/vault/a.md')).toContain('引用 [[目标]]')
  })

  it('T05：旧空覆盖层仍在、目标先发布时，不能把来源新版本判为已发布', async () => {
    const a = 'C:/vault/a.md', b = 'C:/vault/b.md'
    const { service } = makeService(makeFs({ [a]: '来源', [b]: '目标' }))
    try {
      await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
      service.applyUnsaved(a, 2, '[[]]')
      await vi.advanceTimersByTimeAsync(500)
      service.applyUnsaved(b, 2, '他方修改 目标')
      await vi.advanceTimersByTimeAsync(100)
      service.applyUnsaved(a, 3, '[[b.md#^]]')
      await vi.advanceTimersByTimeAsync(400)
      expect(service.overlayEdgesOf(a)).toEqual([])
      expect(service.overlayEdgesOf(b, 2)).toEqual([])
      expect(service.overlayEdgesOf(a, 3)).toBeUndefined()
      await vi.advanceTimersByTimeAsync(100)
      expect(service.overlayEdgesOf(a, 3)).toBeDefined()
      expect(service.overlayEdgesOf(a, 2)).toBeUndefined()
    } finally { service.dispose() }
  })

  it('旧版本扫描结果不覆盖新版本（版本仲裁在服务层同样生效）', async () => {
    const { service } = makeService(makeFs({
      'C:/vault/a.md': '# A\n\n引用 [[目标]]。\n',
      'C:/vault/目标.md': '# 目标\n',
    }))
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    service.applyUnsaved('C:/vault/a.md', 8, '# A\n\n新文 [[目标]]。\n')
    service.applyUnsaved('C:/vault/a.md', 5, '# A\n\n旧文 [[其他]]。\n') // 迟到旧扫描
    await vi.advanceTimersByTimeAsync(700)
    const result = await service.backlinksOf('C:/vault/目标.md')
    expect(itemsOf(result)).toHaveLength(1)
    expect(itemsOf(result)[0]!.snippet).toContain('新文')
  })

  it('保存后覆盖层退役、磁盘基线重扫并提交新快照', async () => {
    const fs = makeFs({
      'C:/vault/a.md': '# A\n\n引用 [[目标]]。\n',
      'C:/vault/目标.md': '# 目标\n',
    })
    const { service, storage } = makeService(fs)
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    const gen1 = storage.files.get([...storage.files.keys()].find((k) => k.endsWith('CURRENT'))!)
    service.applyUnsaved('C:/vault/a.md', 2, '# A\n\n引用消失。\n')
    await vi.advanceTimersByTimeAsync(700)
    expect(itemsOf(await service.backlinksOf('C:/vault/目标.md'))).toHaveLength(0)
    // 保存：磁盘内容更新 + 通知服务
    fs.files.set('C:/vault/a.md', '# A\n\n引用消失。\n')
    fs.stats.set('C:/vault/a.md', { mtimeMs: 1_700_000_010_000, size: 16 })
    await service.documentSaved('C:/vault/a.md')
    await vi.advanceTimersByTimeAsync(2000) // 合并提交去抖落定
    const result = await service.backlinksOf('C:/vault/目标.md')
    expect(itemsOf(result)).toHaveLength(0) // 基线同内容，仍无引用
    const currentOf = (): string | undefined =>
      storage.files.get([...storage.files.keys()].find((k) => k.endsWith('CURRENT'))!)
    const gen2 = currentOf()
    expect(gen2).not.toBe(gen1) // 新代提交
  })

  it('外部写回流的覆盖层在盘面一致时退役，断链快照不永久遮蔽基线（#256）', async () => {
    // 复刻跨根用例的微观时序：rename 期间目标退场基线 → 打开文档被外部
    // 写盘（宿主回流把盘面内容灌进未保存暂存）→ flush 抽边时目标不在基线
    // → 覆盖层持断链边；随后目标归位、盘面重扫——盘=暂存时覆盖层须退役
    // （基线即真相），否则断链边永久遮蔽已自愈的基线（外部写无保存/关闭
    // 事件，没有其他退场路径）
    const fs = makeFs({
      'C:/vault/a.md': '# A\n\n引用 [[目标]]。\n',
      'C:/vault/目标.md': '# 目标\n',
    })
    let notify: ((p: string | null) => void) | undefined
    const scan = scanPortOf(fs)
    scan.watchRoot = (_root, onEvent) => {
      notify = onEvent
      return () => {}
    }
    const service = new VaultIndexService(scan, storagePortOf(), { storageRoot: 'C:/store', isWindowsHost: IS_WIN })
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    expect(itemsOf(await service.backlinksOf('C:/vault/目标.md'))).toHaveLength(1)
    // rename 中间态：目标退场（watcher 重扫 missing → 基线条目移除）
    fs.files.delete('C:/vault/目标.md')
    fs.stats.delete('C:/vault/目标.md')
    notify!('C:/vault/目标.md')
    await vi.advanceTimersByTimeAsync(1200)
    // 外部写回 a 原文：磁盘已落新内容，宿主回流把盘面内容登记为「未保存」
    const restored = '# A\n\n引用 [[目标]]。\n'
    fs.files.set('C:/vault/a.md', restored)
    fs.stats.set('C:/vault/a.md', { mtimeMs: 1_700_000_020_000, size: restored.length })
    service.applyUnsaved('C:/vault/a.md', 9, restored)
    await vi.advanceTimersByTimeAsync(700) // flush：目标不在基线 → 断链边落覆盖层
    // 目标归位 + a 的盘面变更经 watcher 重扫（盘=暂存 → 覆盖层退役）
    fs.files.set('C:/vault/目标.md', '# 目标\n')
    fs.stats.set('C:/vault/目标.md', { mtimeMs: 1_700_000_021_000, size: 7 })
    notify!('C:/vault/目标.md')
    notify!('C:/vault/a.md')
    await vi.advanceTimersByTimeAsync(1200)
    // 基线接管：目标反链恢复（覆盖层断链残渣不再遮蔽）
    expect(itemsOf(await service.backlinksOf('C:/vault/目标.md'))).toHaveLength(1)
  })

  it('真实未保存编辑不受回流收敛影响（盘≠暂存时覆盖层继续接管）', async () => {
    const fs = makeFs({
      'C:/vault/a.md': '# A\n\n引用 [[目标]]。\n',
      'C:/vault/目标.md': '# 目标\n',
    })
    let notify: ((p: string | null) => void) | undefined
    const scan = scanPortOf(fs)
    scan.watchRoot = (_root, onEvent) => {
      notify = onEvent
      return () => {}
    }
    // 刻意不注入 isDocOpen：钉住端口缺省=视为在场的历史语义（生产 wiring
    // 恒注入；此处覆盖 rescanFile 在缺省分支下的行为）
    const service = new VaultIndexService(scan, storagePortOf(), { storageRoot: 'C:/store', isWindowsHost: IS_WIN })
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    // 用户编辑（未保存，盘面未变）：覆盖层必须继续遮蔽旧盘面基线
    service.applyUnsaved('C:/vault/a.md', 2, '# A\n\n引用消失。\n')
    await vi.advanceTimersByTimeAsync(700)
    expect(itemsOf(await service.backlinksOf('C:/vault/目标.md'))).toHaveLength(0)
    // 其他文件事件触发的本文件重扫（盘≠暂存且端口缺省视为在场）不得退役
    fs.stats.set('C:/vault/a.md', { mtimeMs: 1_700_000_030_000, size: 14 })
    notify!('C:/vault/a.md')
    await vi.advanceTimersByTimeAsync(1200)
    expect(itemsOf(await service.backlinksOf('C:/vault/目标.md'))).toHaveLength(0)
  })

  it('文档不在场的关闭残渣经重扫兜底退役（isDocOpen=false，#256）', async () => {
    // onDidCloseTextDocument 漏触发时覆盖层滞留（面板文档关闭竞态）——
    // watcher 重扫时文档已不在 textDocuments → 覆盖层必为残渣，兜底退役
    const fs = makeFs({
      'C:/vault/a.md': '# A\n\n引用 [[目标]]。\n',
      'C:/vault/目标.md': '# 目标\n',
    })
    let notify: ((p: string | null) => void) | undefined
    const scan = scanPortOf(fs)
    scan.watchRoot = (_root, onEvent) => {
      notify = onEvent
      return () => {}
    }
    const service = new VaultIndexService(scan, storagePortOf(), {
      storageRoot: 'C:/store', isWindowsHost: IS_WIN,
      isDocOpen: () => false, // 文档从不在场（模拟关闭后残留）
    })
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    // 面板期幽灵登记：未保存文本指向别处（盘≠暂存，回流收敛不命中）
    service.applyUnsaved('C:/vault/a.md', 5, '# A\n\n引用 [[其他]]。\n')
    await vi.advanceTimersByTimeAsync(700)
    expect(itemsOf(await service.backlinksOf('C:/vault/目标.md'))).toHaveLength(0)
    // 磁盘变更触发重扫：文档不在场 → 覆盖层兜底退役 → 基线接管
    fs.files.set('C:/vault/a.md', '# A\n\n引用 [[目标]] 与新文 [[目标]]。\n')
    fs.stats.set('C:/vault/a.md', { mtimeMs: 1_700_000_030_000, size: 30 })
    notify!('C:/vault/a.md')
    await vi.advanceTimersByTimeAsync(1200)
    expect(itemsOf(await service.backlinksOf('C:/vault/目标.md'))).toHaveLength(2)
  })

  it('文档在场时不触发关闭残渣兜底（isDocOpen=true，覆盖层继续接管）', async () => {
    const fs = makeFs({
      'C:/vault/a.md': '# A\n\n引用 [[目标]]。\n',
      'C:/vault/目标.md': '# 目标\n',
    })
    let notify: ((p: string | null) => void) | undefined
    const scan = scanPortOf(fs)
    scan.watchRoot = (_root, onEvent) => {
      notify = onEvent
      return () => {}
    }
    const service = new VaultIndexService(scan, storagePortOf(), {
      storageRoot: 'C:/store', isWindowsHost: IS_WIN,
      isDocOpen: () => true, // 文档始终在场（打开编辑中）
    })
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    service.applyUnsaved('C:/vault/a.md', 2, '# A\n\n引用消失。\n')
    await vi.advanceTimersByTimeAsync(700)
    // 其他文件事件引起的本文件重扫（盘≠暂存且文档在场）不得退役覆盖层
    fs.stats.set('C:/vault/a.md', { mtimeMs: 1_700_000_030_000, size: 14 })
    notify!('C:/vault/a.md')
    await vi.advanceTimersByTimeAsync(1200)
    expect(itemsOf(await service.backlinksOf('C:/vault/目标.md'))).toHaveLength(0)
  })

  it('外部删除时文档不在场的残渣兜底退役，幽灵边不再贡献反链（#256 review 轮）', async () => {
    // 文件被外部删除且其覆盖层残渣滞留（onDidClose 漏触发同发）：missing
    // 分支只移除基线条目，来源的覆盖层幽灵边会继续出现在反链查询里
    // （queryBacklinks 迭代全部覆盖条目）——文档不在场时必为残渣，须与
    // 基线移除同拍退役
    const fs = makeFs({
      'C:/vault/a.md': '# A\n\n引用 [[目标]]。\n',
      'C:/vault/目标.md': '# 目标\n',
    })
    let notify: ((p: string | null) => void) | undefined
    const scan = scanPortOf(fs)
    scan.watchRoot = (_root, onEvent) => {
      notify = onEvent
      return () => {}
    }
    const service = new VaultIndexService(scan, storagePortOf(), {
      storageRoot: 'C:/store', isWindowsHost: IS_WIN,
      isDocOpen: () => false, // 删除时文档已不在场（关闭残渣滞留）
    })
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    // 面板期幽灵登记：未保存文本指向目标（盘≠暂存，回流收敛不命中）
    service.applyUnsaved('C:/vault/a.md', 5, '# A\n\n引用 [[目标]] 与私文 [[目标]]。\n')
    await vi.advanceTimersByTimeAsync(700)
    expect(itemsOf(await service.backlinksOf('C:/vault/目标.md'))).toHaveLength(2)
    // 外部删除 a：missing 分支移除基线；文档不在场 → 覆盖层残渣一并退役
    fs.files.delete('C:/vault/a.md')
    fs.stats.delete('C:/vault/a.md')
    notify!('C:/vault/a.md')
    await vi.advanceTimersByTimeAsync(1200)
    expect(itemsOf(await service.backlinksOf('C:/vault/目标.md'))).toHaveLength(0)
  })

  it('外部删除时文档在场的覆盖层保留（编辑器内未保存内容仍接管查询）', async () => {
    const fs = makeFs({
      'C:/vault/a.md': '# A\n\n引用 [[目标]]。\n',
      'C:/vault/目标.md': '# 目标\n',
    })
    let notify: ((p: string | null) => void) | undefined
    const scan = scanPortOf(fs)
    scan.watchRoot = (_root, onEvent) => {
      notify = onEvent
      return () => {}
    }
    const service = new VaultIndexService(scan, storagePortOf(), {
      storageRoot: 'C:/store', isWindowsHost: IS_WIN,
      isDocOpen: () => true, // 文档始终在场（编辑器打开中，文件被外部删除）
    })
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    service.applyUnsaved('C:/vault/a.md', 5, '# A\n\n引用 [[目标]] 与私文 [[目标]]。\n')
    await vi.advanceTimersByTimeAsync(700)
    fs.files.delete('C:/vault/a.md')
    fs.stats.delete('C:/vault/a.md')
    notify!('C:/vault/a.md')
    await vi.advanceTimersByTimeAsync(1200)
    // 基线条目已移除，但编辑器内未保存内容（2 边）继续接管反链查询
    expect(itemsOf(await service.backlinksOf('C:/vault/目标.md'))).toHaveLength(2)
  })
})

describe('VaultIndexService：多根与附件', () => {
  it('多根各自独立资源边界：跨根目标不解析（断链保留），嵌套根归最具体根', async () => {
    const { service } = makeService(makeFs({
      'C:/r1/a.md': '# A\n\n越根 [[../../r2/b]] 与本根 [[b]]。\n',
      'C:/r1/b.md': '# B(r1)\n',
      'C:/r2/b.md': '# B(r2)\n',
      'C:/r1/sub/s.md': '# S\n\n上级 [[../b]]。\n',
    }))
    await service.initialize([
      { fsPath: 'C:/r1', uri: 'file:///c%3A/r1' },
      { fsPath: 'C:/r1/sub', uri: 'file:///c%3A/r1/sub' },
      { fsPath: 'C:/r2', uri: 'file:///c%3A/r2' },
    ])
    // s.md 属最具体根 sub：[[../b]] 从 sub 出发是 r1/b——r1/b 属父根不属 sub。
    // 各根独立边界：sub 根内无 b.md → 断链（保留边）
    const forSubB = await service.backlinksOf('C:/r1/b.md')
    // r1/b.md 的反链只来自 r1 根（a.md 的 [[b]]）；sub 根的 [[../b]] 越出 sub
    // 不得跨根解析（不产生指向 r1/b 的边）
    expect(itemsOf(forSubB).map((i) => i.sourceRelPath)).toEqual(['a.md'])
    // （跨根断链保留为边由 model 内部保证：resolvedTarget=null 的边仍在
    // 边表——r1/b.md 的反链集合不含 sub 根来源即其外部表现）
  })

  it('被引用的附件登记为 asset 条目；图片边解析命中', async () => {
    const { service } = makeService(makeFs({
      'C:/vault/a.md': '# A\n\n![图](./assets/pic.png)\n',
      'C:/vault/assets/pic.png': '\u0000png',
      'C:/vault/目标.md': '# 目标\n',
    }))
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    const result = await service.backlinksOf('C:/vault/assets/pic.png')
    expect(result.status).toBe('ready')
    expect(itemsOf(result).map((i) => [i.sourceRelPath, i.kind])).toEqual([['a.md', 'image']])
  })
})

describe('VaultIndexService：watcher 与生命周期', () => {
  it('外部变更经 watch 端口触发单文件重扫（去抖合并）', async () => {
    const fs = makeFs({
      'C:/vault/a.md': '# A\n\n见 [[b]]。\n',
      'C:/vault/b.md': '# B\n',
    })
    let notify: ((p: string | null) => void) | undefined
    const scan = scanPortOf(fs)
    scan.watchRoot = (_root, onEvent) => {
      notify = onEvent
      return () => {}
    }
    const service = new VaultIndexService(scan, storagePortOf(), { storageRoot: 'C:/store', isWindowsHost: IS_WIN })
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    expect(itemsOf(await service.backlinksOf('C:/vault/b.md')).map).toHaveLength(1)
    // 外部改写：a.md 删除引用
    fs.files.set('C:/vault/a.md', '# A\n\n引用消失。\n')
    fs.stats.set('C:/vault/a.md', { mtimeMs: 1_700_000_020_000, size: 16 })
    notify!('C:/vault/a.md')
    await vi.advanceTimersByTimeAsync(1200)
    expect(itemsOf(await service.backlinksOf('C:/vault/b.md'))).toHaveLength(0)
  })

  it('dispose 清理 watcher 与未决定时器（不再产生扫描或提交）', async () => {
    const events: string[] = []
    const fs = makeFs({
      'C:/vault/a.md': '# A\n\n见 [[b]]。\n',
      'C:/vault/b.md': '# B\n',
    })
    const scan = scanPortOf(fs, events)
    const storage = storagePortOf()
    const service = new VaultIndexService(scan, storage, { storageRoot: 'C:/store', isWindowsHost: IS_WIN })
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    service.applyUnsaved('C:/vault/a.md', 2, '# A\n\n变更。\n')
    service.dispose()
    await vi.advanceTimersByTimeAsync(3000)
    expect(events).toContain('unwatch')
    const current = storage.files.get([...storage.files.keys()].find((k) => k.endsWith('CURRENT'))!)
    expect(current).toMatch(/^gen-000001-/) // 覆盖层去抖未触发新提交
  })

  it('变更通知 listener 面板可订阅（广播链路测试面）', async () => {
    const { service } = makeService(makeFs({
      'C:/vault/a.md': '# A\n\n见 [[b]]。\n',
      'C:/vault/b.md': '# B\n',
    }))
    const seen: string[] = []
    service.onChange(() => seen.push('changed'))
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    expect(seen.length).toBeGreaterThanOrEqual(1)
  })
})

describe('VaultIndexService：#198 编辑调度（防抖 + 2s 强制合并）', () => {
  it('连续输入不超过 2s 强制合并一次（无静默期也冲刷覆盖层）', async () => {
    const { service } = makeService(makeFs({
      'C:/vault/a.md': '# A\n\n引用 [[目标]]。\n',
      'C:/vault/目标.md': '# 目标\n',
    }))
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    // 连续键入：t=0..1800 每 400ms 一版（防抖不断重置、永不静默 500ms）
    service.applyUnsaved('C:/vault/a.md', 2, '# A\n\nv2 [[目标]]。\n')
    await vi.advanceTimersByTimeAsync(400)
    service.applyUnsaved('C:/vault/a.md', 3, '# A\n\nv3 [[目标]]。\n')
    await vi.advanceTimersByTimeAsync(400)
    service.applyUnsaved('C:/vault/a.md', 4, '# A\n\nv4 [[目标]]。\n')
    await vi.advanceTimersByTimeAsync(400)
    service.applyUnsaved('C:/vault/a.md', 5, '# A\n\nv5 [[目标]]。\n')
    await vi.advanceTimersByTimeAsync(400)
    service.applyUnsaved('C:/vault/a.md', 6, '# A\n\nv6 引用消失。\n')
    // t=1600：防抖点 2100 晚于强制合并点 2000，尚无冲刷
    await vi.advanceTimersByTimeAsync(0)
    expect(itemsOf(await service.backlinksOf('C:/vault/目标.md'))).toHaveLength(1)
    // t=2000：首事件起 2s 封顶强制合并
    await vi.advanceTimersByTimeAsync(400)
    expect(itemsOf(await service.backlinksOf('C:/vault/目标.md'))).toHaveLength(0)
  })
})

describe('VaultIndexService：#198 增量队列（有界、合并提交、溢出降级）', () => {
  it('批量外部事件（模拟 Git 切换）合并为一次快照提交', async () => {
    const initial: Record<string, string> = { 'C:/vault/b.md': '# B\n' }
    for (let i = 0; i < 6; i++) initial[`C:/vault/a${i}.md`] = `# A${i}\n\n见 [[b]]。\n`
    const fs = makeFs(initial)
    let notify: ((p: string | null) => void) | undefined
    const scan = scanPortOf(fs)
    scan.watchRoot = (_r, onEvent) => { notify = onEvent; return () => {} }
    const storage = storagePortOf()
    const service = new VaultIndexService(scan, storage, {
      storageRoot: 'C:/store', isWindowsHost: IS_WIN, scanBatchFiles: 2,
    })
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    const commitsBefore = storage.writes.filter((w) => w.endsWith('/CURRENT')).length
    for (let i = 0; i < 6; i++) {
      fs.files.set(`C:/vault/a${i}.md`, `# A${i}\n\n引用消失。\n`)
      fs.stats.set(`C:/vault/a${i}.md`, { mtimeMs: 1_700_000_050_000 + i, size: 10 })
      notify!(`C:/vault/a${i}.md`)
    }
    await vi.advanceTimersByTimeAsync(1200) // 去抖 + 队列泵落定
    await vi.advanceTimersByTimeAsync(2000) // 合并提交去抖落定
    // 六文件一批 → 恰一次 CURRENT 提交（合并磁盘写）
    expect(storage.writes.filter((w) => w.endsWith('/CURRENT')).length - commitsBefore).toBe(1)
    expect(itemsOf(await service.backlinksOf('C:/vault/b.md'))).toHaveLength(0)
  })

  it('队列溢出降级为清单核验（不产生无界任务；核验检出删除）', async () => {
    const fs = makeFs({ 'C:/vault/a.md': '# A\n\n见 [[b]]。\n', 'C:/vault/b.md': '# B\n' })
    let notify: ((p: string | null) => void) | undefined
    const scan = scanPortOf(fs)
    scan.watchRoot = (_r, onEvent) => { notify = onEvent; return () => {} }
    // 泵滞留门：首个增量任务挂在 accessOf 上，制造队列积压窗口
    const origAccess = scan.accessOf.bind(scan)
    let releasePump!: () => void
    const pumpGate = new Promise<void>((r) => { releasePump = r })
    let stalled = false
    scan.accessOf = async (fsPath: string) => {
      if (!stalled && fsPath.replace(/\\/g, '/').endsWith('x1.md')) {
        stalled = true
        await pumpGate
      }
      return origAccess(fsPath)
    }
    const service = new VaultIndexService(scan, storagePortOf(), {
      storageRoot: 'C:/store', isWindowsHost: IS_WIN, scanBatchFiles: 2,
      rescanQueueCapacity: 1,
    })
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    // 磁盘上 a.md 已删除；x1 先入队并滞留泵，随后 x2/x3 到达（容量 1 → 溢出）
    fs.files.delete('C:/vault/a.md')
    fs.stats.delete('C:/vault/a.md')
    notify!('C:/vault/x1.md')
    await vi.advanceTimersByTimeAsync(1000) // 泵启动并滞留于 x1
    notify!('C:/vault/x2.md')
    notify!('C:/vault/x3.md')
    await vi.advanceTimersByTimeAsync(1000) // x2 入队、x3 溢出 → 降级核验挂起
    releasePump()
    await vi.advanceTimersByTimeAsync(2000) // 泵收尾 → 接力核验检出删除 → 合并提交
    const result = await service.backlinksOf('C:/vault/b.md')
    expect(itemsOf(result)).toHaveLength(0) // a.md 删除被核验兜底移除
  })
})

describe('VaultIndexService：#198 排除语义', () => {
  const EXCLUDED_FS = {
    'C:/vault/a.md': '# A\n\n见 [[ex/秘密]] 与 ![图](ex/图.png)。\n',
    'C:/vault/ex/秘密.md': '# 秘密\n\n见 [[../b]]。\n',
    'C:/vault/b.md': '# B\n',
  }

  it('排除的 Markdown 不入索引域（无出链贡献），但被显式引用仍登记为目标', async () => {
    const { service } = makeService(makeFs(EXCLUDED_FS))
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    // 排除前：ex/秘密.md 在 md 域内、贡献指向 b.md 的反链
    expect(itemsOf(await service.backlinksOf('C:/vault/b.md')).map((i) => i.sourceRelPath)).toEqual(['ex/秘密.md'])
    await service.setExcludePatterns(['ex/**'])
    // 排除后：无出链贡献（b.md 反链为空）
    expect(itemsOf(await service.backlinksOf('C:/vault/b.md'))).toHaveLength(0)
    // 被显式引用的排除目标仍登记：a.md 的 [[ex/秘密]] 反链可达
    const toSecret = await service.backlinksOf('C:/vault/ex/秘密.md')
    expect(itemsOf(toSecret).map((i) => i.sourceRelPath)).toEqual(['a.md'])
    // files 计入登记条目：a.md、b.md（md 域）+ ex/秘密.md（显式引用登记的
    // asset 目标——排除不递归扫描但保留可解析性）
    expect(service.maintenanceInfo().roots[0]!.fileCount).toBe(3)
  })

  it('排除变更触发覆盖范围重算（先前纳入的文件被移出）', async () => {
    const { service, fs } = makeService(makeFs(EXCLUDED_FS))
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    expect(itemsOf(await service.backlinksOf('C:/vault/b.md')).map((i) => i.sourceRelPath)).toContain('ex/秘密.md')
    await service.setExcludePatterns(['ex/**'])
    expect(itemsOf(await service.backlinksOf('C:/vault/b.md'))).toHaveLength(0)
    // 恢复空排除 → 重算后重新纳入
    await service.setExcludePatterns([])
    expect(itemsOf(await service.backlinksOf('C:/vault/b.md')).map((i) => i.sourceRelPath)).toContain('ex/秘密.md')
    void fs
  })

  it('排除文件的未保存编辑不入覆盖层；watcher 事件被忽略', async () => {
    const fs = makeFs(EXCLUDED_FS)
    let notify: ((p: string | null) => void) | undefined
    const scan = scanPortOf(fs)
    scan.watchRoot = (_r, onEvent) => { notify = onEvent; return () => {} }
    const service = new VaultIndexService(scan, storagePortOf(), {
      storageRoot: 'C:/store', isWindowsHost: IS_WIN,
    })
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    await service.setExcludePatterns(['ex/**'])
    // 排除文档的未保存编辑不产生覆盖层边
    service.applyUnsaved('C:/vault/ex/秘密.md', 2, '# 秘密\n\n又见 [[b]]。\n')
    await vi.advanceTimersByTimeAsync(2500)
    expect(itemsOf(await service.backlinksOf('C:/vault/b.md'))).toHaveLength(0)
    // 排除文件的外部变更不触发重扫（条目 stat 不变）
    fs.files.set('C:/vault/ex/秘密.md', '# 改\n')
    fs.stats.set('C:/vault/ex/秘密.md', { mtimeMs: 9_999, size: 2 })
    notify!('C:/vault/ex/秘密.md')
    await vi.advanceTimersByTimeAsync(2000)
    expect(itemsOf(await service.backlinksOf('C:/vault/ex/秘密.md')).map((i) => i.sourceRelPath)).toEqual(['a.md'])
  })

  it('排除变更后已登记的未保存暂存不得经冲刷或 rename 批末重算复活（#269 review 轮）', async () => {
    const fs = makeFs(EXCLUDED_FS)
    const { service } = makeService(fs)
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    // 未排除时编辑 ex/秘密.md：pending 登记 + 布防冲刷（在途定时器）
    service.applyUnsaved('C:/vault/ex/秘密.md', 3, '# 秘密\n\n见 [[../b]] 再见 [[b]]。\n')
    // 排除命中该文档：setExcludePatterns 清覆盖层条目但 pending 与在途
    // 定时器残留——冲刷/批末重算通道须自行复检排除，不得复活
    await service.setExcludePatterns(['ex/**'])
    expect(itemsOf(await service.backlinksOf('C:/vault/b.md'))).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(600) // 在途冲刷定时器到期（flush 通道）
    expect(itemsOf(await service.backlinksOf('C:/vault/b.md'))).toHaveLength(0)
    // rename 批末世界重算通道（批末遍历 unsaved 现存条目）同口径不复活
    fs.files.delete('C:/vault/b.md')
    fs.stats.delete('C:/vault/b.md')
    fs.files.set('C:/vault/b2.md', '# B\n')
    fs.stats.set('C:/vault/b2.md', { mtimeMs: 1_700_000_011_000, size: 4 })
    await service.refreshRenamedBatch([
      { oldFsPath: 'C:/vault/b.md', newFsPath: 'C:/vault/b2.md' },
    ])
    expect(itemsOf(await service.backlinksOf('C:/vault/b2.md'))).toHaveLength(0)
    expect(itemsOf(await service.backlinksOf('C:/vault/b.md'))).toHaveLength(0)
  })

  it('getExcludePatterns / maintenanceInfo 回读当前模式与正常扫描完成态', async () => {
    const { service } = makeService(makeFs(EXCLUDED_FS))
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    await service.setExcludePatterns(['**/.git/**'])
    expect(service.getExcludePatterns()).toEqual(['**/.git/**'])
    expect(service.maintenanceInfo().excludePatterns).toEqual(['**/.git/**'])
    expect(service.maintenanceInfo().roots).toMatchObject([
      { hasData: true, scanning: false, verifying: false, queued: 0 },
    ])
  })

  it('排除域变更后，旧的 Markdown 监听防抖回调不能把文件重新加入索引', async () => {
    const hidden = 'C:/vault/ex-zone/隐藏甲.md'
    const other = 'C:/vault/ex-zone/隐藏乙.md'
    const fs = makeFs({ 'C:/vault/base.md': '# 基线\n', [hidden]: '[[../base]]', [other]: '[[../base]]' })
    let notify!: (path: string) => void
    const scan = scanPortOf(fs)
    scan.watchRoot = (_root, onEvent) => { notify = onEvent; return () => {} }
    const service = new VaultIndexService(scan, storagePortOf(), {
      storageRoot: 'C:/store', isWindowsHost: IS_WIN,
    })
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    notify(hidden)
    notify(other)
    await service.setExcludePatterns(['ex-zone/**'])
    expect(service.maintenanceInfo().roots[0]!.fileCount).toBe(1)
    await vi.advanceTimersByTimeAsync(2000)
    expect(service.maintenanceInfo().roots[0]!.fileCount).toBe(1)
    expect(itemsOf(await service.backlinksOf('C:/vault/base.md'))).toEqual([])
    await service.setExcludePatterns([])
    expect(service.maintenanceInfo().roots[0]!.fileCount).toBe(3)
  })

  it('旧增量读盘晚于排除全扫返回时，不得将已排除的来源和出链写回新模型', async () => {
    const hidden = 'C:/vault/ex-zone/隐藏.md'
    const { service, scan } = makeService(makeFs({ 'C:/vault/base.md': '# 基线\n', [hidden]: '[[../base]]' }))
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    let release!: () => void
    let duringRead!: () => void
    const gate = new Promise<void>(resolve => { release = resolve })
    const entered = new Promise<void>(resolve => { duringRead = resolve })
    const read = scan.readFileText.bind(scan)
    scan.readFileText = async path => {
      const result = await read(path)
      if (path.toLowerCase() === hidden.toLowerCase()) {
        duringRead()
        await gate
      }
      return result
    }
    const pending = service.documentSaved(hidden)
    try {
      await entered
      await service.setExcludePatterns(['ex-zone/**'])
    } finally {
      release()
    }
    await pending
    expect(service.maintenanceInfo().roots[0]!.fileCount).toBe(1)
    expect(itemsOf(await service.backlinksOf('C:/vault/base.md'))).toEqual([])
  })

  it('旧来源等外部目标 stat 时被排除，不得把目标或来源补进新覆盖域', async () => {
    const hidden = 'C:/vault/ex-zone/隐藏.md'
    const asset = 'E:/外部/旧来源.md'
    const { service, scan, fs } = makeService(makeFs({ 'C:/vault/base.md': '# 基线\n', [hidden]: '原文', [asset]: '# 外部文件' }))
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    let release!: () => void
    let duringStat!: () => void
    const gate = new Promise<void>(resolve => { release = resolve })
    const entered = new Promise<void>(resolve => { duringStat = resolve })
    const stat = scan.statFile.bind(scan)
    const observed: string[] = []
    scan.statFile = async path => {
      const result = await stat(path)
      observed.push(path)
      if (path.replace(/\\/g, '/').toLowerCase() === asset.toLowerCase()) {
        duringStat()
        await gate
      }
      return result
    }
    fs.files.set(hidden, '新链接 [[E:/外部/旧来源.md]]')
    const pending = service.documentSaved(hidden)
    try {
      await Promise.race([entered, pending.then(() => { throw new Error('未读取外部目标：' + observed) })])
      await service.setExcludePatterns(['ex-zone/**'])
    } finally {
      release()
    }
    await pending
    expect(service.maintenanceInfo().roots[0]!.fileCount).toBe(1)
  })

  it('旧扫描提交结束不得放行新扫描期间的删除队列（#198）', async () => {
    const firstTemp = 'C:/vault/ex-zone/a.md'
    const lastTemp = 'C:/vault/ex-zone/b.md'
    const fs = makeFs({
      'C:/vault/base.md': '# 基线\n',
      [firstTemp]: '# 临时甲\n',
      [lastTemp]: '# 临时乙\n',
    })
    let notify: ((p: string | null) => void) | undefined
    const scan = scanPortOf(fs)
    scan.watchRoot = (_root, onEvent) => { notify = onEvent; return () => {} }
    const storage = storagePortOf()
    const service = new VaultIndexService(scan, storage, {
      storageRoot: 'C:/store', isWindowsHost: IS_WIN,
    })
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])

    let releaseOldCommit!: () => void
    let enteredOldCommit!: () => void
    const oldCommitGate = new Promise<void>((resolve) => { releaseOldCommit = resolve })
    const oldCommitEntered = new Promise<void>((resolve) => { enteredOldCommit = resolve })
    const writeFile = storage.writeFile.bind(storage)
    let holdOldCommit = true
    storage.writeFile = async (path, content) => {
      await writeFile(path, content)
      if (holdOldCommit && path.endsWith('/CURRENT')) {
        holdOldCommit = false
        enteredOldCommit()
        await oldCommitGate
      }
    }

    let releaseNewRead!: () => void
    let enteredNewRead!: () => void
    const newReadGate = new Promise<void>((resolve) => { releaseNewRead = resolve })
    const newReadEntered = new Promise<void>((resolve) => { enteredNewRead = resolve })
    const readFileText = scan.readFileText.bind(scan)
    let holdNewRead = false
    scan.readFileText = async (path) => {
      const raw = await readFileText(path)
      if (holdNewRead && path.replace(/\\/g, '/') === lastTemp) {
        enteredNewRead()
        await newReadGate
      }
      return raw
    }

    let oldScan: Promise<void> | undefined
    let newScan: Promise<void> | undefined
    try {
      // 设置页可以在旧扫描已发布模型、但 CURRENT 提交尚未返回时发送下一次设置。
      oldScan = service.setExcludePatterns(['**/.git/**'])
      await oldCommitEntered
      holdNewRead = true
      newScan = service.setExcludePatterns(['**/.git/**', '**/node_modules/**'])
      await newReadEntered

      releaseOldCommit()
      await oldScan
      const scanningWhileNewRead = service.maintenanceInfo().roots[0]!.scanning
      for (const path of [firstTemp, lastTemp]) {
        fs.files.delete(path)
        fs.stats.delete(path)
        notify!(path)
      }
      await vi.advanceTimersByTimeAsync(1200)
      const countWhileNewRead = service.maintenanceInfo().roots[0]!.fileCount

      // 新扫描读到了删除前的正文；删除事件须等该模型发布后再重扫，不能被覆盖。
      releaseNewRead()
      await newScan
      await vi.advanceTimersByTimeAsync(1200)
      const finalRoot = service.maintenanceInfo().roots[0]!
      expect({
        scanningWhileNewRead,
        countWhileNewRead,
        finalCount: finalRoot.fileCount,
        finalScanning: finalRoot.scanning,
        finalQueued: finalRoot.queued,
      }).toEqual({
        scanningWhileNewRead: true, countWhileNewRead: 3,
        finalCount: 1, finalScanning: false, finalQueued: 0,
      })
    } finally {
      releaseOldCommit()
      releaseNewRead()
      await Promise.allSettled([oldScan, newScan])
      service.dispose()
    }
  })

  it('旧扫描最后一次读取结束不得覆盖新排除域（#198）', async () => {
    const lastTemp = 'C:/vault/ex-zone/b.md'
    const fs = makeFs({ 'C:/vault/base.md': '# 基线\n', [lastTemp]: '# 临时\n' })
    const { service, scan } = makeService(fs)
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    let release!: () => void
    let entered!: () => void
    const gate = new Promise<void>((resolve) => { release = resolve })
    const readEntered = new Promise<void>((resolve) => { entered = resolve })
    const readFileText = scan.readFileText.bind(scan)
    scan.readFileText = async (path) => {
      const raw = await readFileText(path)
      if (path.replace(/\\/g, '/') === lastTemp) {
        entered()
        await gate
      }
      return raw
    }
    const oldScan = service.setExcludePatterns([])
    try {
      await readEntered
      await service.setExcludePatterns(['ex-zone/**'])
      expect(service.maintenanceInfo().roots[0]!.fileCount).toBe(1)
      release()
      await oldScan
      // 旧列表已读到正文，取消检查仍须阻止它发布到新覆盖域与快照。
      expect(service.maintenanceInfo().roots[0]!.fileCount).toBe(1)
    } finally {
      release()
      await oldScan
      service.dispose()
    }
  })
})

describe('VaultIndexService：#198 核验（启动/清单比对/stale 语义）', () => {
  it('启动核验：快照恢复后磁盘已变的文件被重扫、已删文件被移除', async () => {
    const fs = makeFs({
      'C:/vault/a.md': '# A\n\n见 [[b]]。\n',
      'C:/vault/b.md': '# B\n',
    })
    const first = makeService(fs)
    await first.service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    // 停机窗口内：a.md 改写（引删除用）、c.md 新增、b.md 保持
    fs.files.set('C:/vault/a.md', '# A\n\n引用消失。\n')
    fs.stats.set('C:/vault/a.md', { mtimeMs: 1_700_000_100_000, size: 12 })
    fs.files.set('C:/vault/c.md', '# C\n\n见 [[b]]。\n')
    fs.stats.set('C:/vault/c.md', { mtimeMs: 1_700_000_100_000, size: 12 })
    const second = new VaultIndexService(first.scan, first.storage, {
      storageRoot: 'C:/store', isWindowsHost: IS_WIN,
    })
    const events: string[] = []
    second.onTargetChange((e) => events.push(`${e.relPath}:${e.status}`))
    await second.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    // 恢复后自动核验（异步）：等待微任务与批间让出落定
    await vi.advanceTimersByTimeAsync(0)
    const items = itemsOf(await second.backlinksOf('C:/vault/b.md'))
    expect(items.map((i) => i.sourceRelPath).sort()).toEqual(['c.md'])
    expect(events.some((e) => e === 'a.md:changed')).toBe(true)
  })

  it('verifyNow：mtime+size 清单比对筛出变化（含不可访问不误删）', async () => {
    const fs = makeFs({
      'C:/vault/a.md': '# A\n\n见 [[b]]。\n',
      'C:/vault/b.md': '# B\n',
    })
    const ctx = makeService(fs)
    await ctx.service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    // 磁盘变化：a.md 引用消失（mtime/size 变）；d.md 删除场景用「不可访问」模拟
    fs.files.set('C:/vault/a.md', '# A\n\n引用消失。\n')
    fs.stats.set('C:/vault/a.md', { mtimeMs: 1_700_000_200_000, size: 12 })
    fs.files.set('C:/vault/d.md', '# D\n\n见 [[b]]。\n')
    fs.stats.set('C:/vault/d.md', { mtimeMs: 1_700_000_200_000, size: 12 })
    await ctx.service.verifyNow()
    expect(itemsOf(await ctx.service.backlinksOf('C:/vault/b.md')).map((i) => i.sourceRelPath)).toEqual(['d.md'])
    // 不可访问（SSH 断连/权限）：不得等同删除
    fs.files.delete('C:/vault/d.md')
    fs.stats.delete('C:/vault/d.md')
    ;(ctx.scan as unknown as { inaccessible: Set<string> }).inaccessible.add('C:/vault/d.md')
    await ctx.service.verifyNow()
    expect(itemsOf(await ctx.service.backlinksOf('C:/vault/b.md')).map((i) => i.sourceRelPath)).toEqual(['d.md'])
  })

  it('焦点回归触发核验（长时间离开恢复；间隔保护）', async () => {
    const fs = makeFs({ 'C:/vault/a.md': '# A\n\n见 [[b]]。\n', 'C:/vault/b.md': '# B\n' })
    const ctx = makeService(fs)
    await ctx.service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    fs.files.set('C:/vault/a.md', '# A\n\n引用消失。\n')
    fs.stats.set('C:/vault/a.md', { mtimeMs: 1_700_000_300_000, size: 12 })
    ctx.service.setActive(false)
    ctx.service.setActive(true) // 回归即核验
    await vi.advanceTimersByTimeAsync(0)
    expect(itemsOf(await ctx.service.backlinksOf('C:/vault/b.md'))).toHaveLength(0)
  })
})

describe('VaultIndexService：#198 变化发布通道（generation per target）', () => {
  it('单文件重扫发布 changed/deleted，代次单调递增；断链来源保留', async () => {
    const fs = makeFs({
      'C:/vault/a.md': '# A\n\n见 [[b]]。\n',
      'C:/vault/b.md': '# B\n',
    })
    let notify: ((p: string | null) => void) | undefined
    const scan = scanPortOf(fs)
    scan.watchRoot = (_r, onEvent) => { notify = onEvent; return () => {} }
    const service = new VaultIndexService(scan, storagePortOf(), {
      storageRoot: 'C:/store', isWindowsHost: IS_WIN,
    })
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    const seen: Array<{ relPath: string; status: string; generation: number }> = []
    service.onTargetChange((e) => seen.push({ relPath: e.relPath, status: e.status, generation: e.generation }))
    // 变更
    fs.files.set('C:/vault/a.md', '# A2\n\n见 [[b]]。\n')
    fs.stats.set('C:/vault/a.md', { mtimeMs: 1_700_000_400_000, size: 12 })
    notify!('C:/vault/a.md')
    await vi.advanceTimersByTimeAsync(1000)
    expect(seen.filter((e) => e.relPath === 'a.md').map((e) => e.status)).toEqual(['changed'])
    // 删除
    fs.files.delete('C:/vault/b.md')
    fs.stats.delete('C:/vault/b.md')
    notify!('C:/vault/b.md')
    await vi.advanceTimersByTimeAsync(1000)
    const bEvents = seen.filter((e) => e.relPath === 'b.md')
    expect(bEvents.map((e) => e.status)).toEqual(['deleted'])
    // 来源断链保留：a.md 的边仍在（指向已删除目标）
    expect(itemsOf(await service.backlinksOf('C:/vault/b.md')).map((i) => i.sourceRelPath)).toEqual(['a.md'])
  })

  it('不可访问发布 stale 且不移除条目；恢复后发布 changed 并清 stale 标记', async () => {
    const fs = makeFs({
      'C:/vault/a.md': '# A\n\n见 [[b]]。\n',
      'C:/vault/b.md': '# B\n',
    })
    const ctx = makeService(fs)
    await ctx.service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    const seen: Array<{ relPath: string; status: string; generation: number }> = []
    ctx.service.onTargetChange((e) => seen.push({ relPath: e.relPath, status: e.status, generation: e.generation }))
    ;(ctx.scan as unknown as { inaccessible: Set<string> }).inaccessible.add('C:/vault/a.md')
    await ctx.service.verifyNow()
    expect(seen.filter((e) => e.relPath === 'a.md').map((e) => e.status)).toEqual(['stale'])
    // 再次核验仍不可访问：不重复广播 stale
    await ctx.service.verifyNow()
    expect(seen.filter((e) => e.status === 'stale')).toHaveLength(1)
    // 恢复可访问 + 内容变化
    fs.files.set('C:/vault/a.md', '# A2\n\n见 [[b]]。\n')
    fs.stats.set('C:/vault/a.md', { mtimeMs: 1_700_000_500_000, size: 12 })
    ;(ctx.scan as unknown as { inaccessible: Set<string> }).inaccessible.delete('C:/vault/a.md')
    await ctx.service.verifyNow()
    expect(seen.filter((e) => e.relPath === 'a.md').map((e) => e.status)).toEqual(['stale', 'changed'])
    const gens = seen.filter((e) => e.relPath === 'a.md').map((e) => e.generation)
    expect(gens[1]!).toBeGreaterThan(gens[0]!)
  })

  it('完整重建对磁盘删除发布 deleted、对索引条目消失但磁盘仍在不发布', async () => {
    const fs = makeFs({
      'C:/vault/a.md': '# A\n\n见 [[b]]。\n',
      'C:/vault/b.md': '# B\n',
    })
    const ctx = makeService(fs)
    await ctx.service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    const seen: Array<{ relPath: string; status: string }> = []
    ctx.service.onTargetChange((e) => seen.push({ relPath: e.relPath, status: e.status }))
    // b.md 磁盘删除；a.md 磁盘在但将被排除（条目消失≠磁盘删除，不得广播）
    fs.files.delete('C:/vault/b.md')
    fs.stats.delete('C:/vault/b.md')
    await ctx.service.setExcludePatterns(['a.md'])
    await ctx.service.rebuildAll()
    expect(seen.filter((e) => e.relPath === 'b.md').map((e) => e.status)).toEqual(['deleted'])
    expect(seen.some((e) => e.relPath === 'a.md')).toBe(false)
  })
})

describe('VaultIndexService：#198 清理与完整重建', () => {
  it('cleanupCache 回收旧代与残留、保留 CURRENT 与继承源（不删活跃文件）', async () => {
    const fs = makeFs({ 'C:/vault/a.md': '# A\n\n见 [[b]]。\n', 'C:/vault/b.md': '# B\n' })
    const ctx = makeService(fs)
    await ctx.service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    // 再提交一代（gen2 继承 gen1 片）+ 模拟残留
    fs.files.set('C:/vault/a.md', '# A2\n')
    fs.stats.set('C:/vault/a.md', { mtimeMs: 1_700_000_600_000, size: 6 })
    await ctx.service.verifyNow()
    await vi.advanceTimersByTimeAsync(2000)
    ctx.storage.files.set(`${STORE_BASE}/gen-000001-dead/shard-000.json`, 'x')
    ctx.storage.files.set(`${STORE_BASE}/tmp-write-1/f.txt`, 'x')
    const current = ctx.storage.files.get(`${STORE_BASE}/CURRENT`)!
    const manifest = JSON.parse(ctx.storage.files.get(`${STORE_BASE}/${current}/manifest.json`)!) as {
      shards: Array<{ inheritedFrom: string | null }>
    }
    const inherit = manifest.shards.find((s) => s.inheritedFrom)?.inheritedFrom ?? null
    const result = await ctx.service.cleanupCache()
    expect(result.removedDirs).toBeGreaterThanOrEqual(2) // 残留代 + tmp（至少）
    const dirs = new Set(await ctx.storage.listDirs(STORE_BASE))
    expect(dirs.has(current)).toBe(true)
    if (inherit) expect(dirs.has(inherit)).toBe(true)
    expect(dirs.has('gen-000001-dead')).toBe(false)
    expect(dirs.has('tmp-write-1')).toBe(false)
    // 清理后索引仍可读（活跃代未动）
    expect(itemsOf(await ctx.service.backlinksOf('C:/vault/b.md')).length).toBeGreaterThanOrEqual(0)
  })

  it('rebuildAll 重新解析正文（快照旧内容被磁盘新内容取代）并回报进度', async () => {
    const fs = makeFs({ 'C:/vault/a.md': '# A\n\n见 [[b]]。\n', 'C:/vault/b.md': '# B\n' })
    const first = makeService(fs)
    await first.service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    // 第二实例恢复旧快照后磁盘已变：重建应读盘
    fs.files.set('C:/vault/a.md', '# A\n\n引用消失。\n')
    fs.stats.set('C:/vault/a.md', { mtimeMs: 1_700_000_700_000, size: 12 })
    const second = new VaultIndexService(first.scan, first.storage, {
      storageRoot: 'C:/store', isWindowsHost: IS_WIN,
    })
    // 跳过恢复期自动核验干扰：直接重建（initialize 的后台核验与本断言并存）
    await second.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    const progress: Array<{ done: number; total: number }> = []
    const result = await second.rebuildAll((p) => progress.push({ ...p }))
    expect(result).toBe('done')
    expect(itemsOf(await second.backlinksOf('C:/vault/b.md'))).toHaveLength(0)
    expect(progress.length).toBeGreaterThan(0)
    expect(progress.at(-1)!.done).toBe(progress.at(-1)!.total)
  })

  it('cancelMaintenance 中止重建（返回 cancelled；中断点在批间检查）', async () => {
    const files: Record<string, string> = { 'C:/vault/b.md': '# B\n' }
    for (let i = 0; i < 4; i++) files[`C:/vault/a${i}.md`] = `# A${i}\n\n见 [[b]]。\n`
    const fs = makeFs(files)
    const scan = scanPortOf(fs)
    const origList = scan.listMarkdownFiles.bind(scan)
    let release!: () => void
    const gate = new Promise<void>((r) => { release = r })
    let calls = 0
    // 只拦第二次列举（首次 = initialize 全量扫描，第二次 = 重建）
    scan.listMarkdownFiles = async (root: string) => {
      calls += 1
      if (calls === 2) {
        await gate
      }
      return origList(root)
    }
    const service = new VaultIndexService(scan, storagePortOf(), {
      storageRoot: 'C:/store', isWindowsHost: IS_WIN, scanBatchFiles: 1,
    })
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    const rebuild = service.rebuildAll()
    await Promise.resolve() // 重建进入列举、挂于 gate
    service.cancelMaintenance()
    release()
    expect(await rebuild).toBe('cancelled')
    // 模型保持上次完整数据（重建中止不清空基线）
    expect(itemsOf(await service.backlinksOf('C:/vault/b.md')).length).toBeGreaterThan(0)
  })
})

describe('VaultIndexService：#198 根增删（onDidChangeWorkspaceFolders 域）', () => {
  it('setRoots 新增根被扫描、移除根停监听且退出索引域', async () => {
    const events: string[] = []
    const fs = makeFs({
      'C:/r1/a.md': '# A\n\n见 [[b]]。\n',
      'C:/r1/b.md': '# B\n',
      'C:/r2/c.md': '# C\n\n见 [[d]]。\n',
      'C:/r2/d.md': '# D\n',
    })
    const scan = scanPortOf(fs, events)
    const service = new VaultIndexService(scan, storagePortOf(), { storageRoot: 'C:/store', isWindowsHost: IS_WIN })
    await service.initialize([{ fsPath: 'C:/r1', uri: 'file:///c%3A/r1' }])
    expect(itemsOf(await service.backlinksOf('C:/r1/b.md'))).toHaveLength(1)
    expect(await service.backlinksOf('C:/r2/d.md')).toMatchObject({ status: 'error', reason: 'no-workspace' })
    // 新增 r2
    await service.setRoots([
      { fsPath: 'C:/r1', uri: 'file:///c%3A/r1' },
      { fsPath: 'C:/r2', uri: 'file:///c%3A/r2' },
    ])
    expect(itemsOf(await service.backlinksOf('C:/r2/d.md'))).toHaveLength(1)
    // 移除 r1
    await service.setRoots([{ fsPath: 'C:/r2', uri: 'file:///c%3A/r2' }])
    expect(await service.backlinksOf('C:/r1/b.md')).toMatchObject({ status: 'error', reason: 'no-workspace' })
    expect(itemsOf(await service.backlinksOf('C:/r2/d.md'))).toHaveLength(1)
    expect(events.filter((e) => e === 'watch').length).toBeGreaterThanOrEqual(2)
  })

  it('新增嵌套根后覆盖范围重算：父根已索引的嵌套文件重新归属（不重复）', async () => {
    const fs = makeFs({
      'C:/r1/a.md': '# A\n\n见 [[sub/s]]。\n',
      'C:/r1/sub/s.md': '# S\n\n见 [[../a]]。\n',
    })
    const { service } = makeService(fs)
    await service.initialize([{ fsPath: 'C:/r1', uri: 'file:///c%3A/r1' }])
    // 初始：sub 非根，两文件都属 r1（2 条目）
    expect(service.maintenanceInfo().roots[0]!.fileCount).toBe(2)
    expect(itemsOf(await service.backlinksOf('C:/r1/sub/s.md'))).toHaveLength(1)
    // 新增嵌套根 sub：s.md 归属重划到 sub 根，父根不再持有（不重复归属）
    await service.setRoots([
      { fsPath: 'C:/r1', uri: 'file:///c%3A/r1' },
      { fsPath: 'C:/r1/sub', uri: 'file:///c%3A/r1/sub' },
    ])
    const roots = service.maintenanceInfo().roots
    expect(roots.length).toBe(2)
    const parent = roots.find((r) => r.fsPath === 'C:/r1')!
    const nested = roots.find((r) => r.fsPath === 'C:/r1/sub')!
    expect(parent.fileCount).toBe(1) // 仅 a.md
    expect(nested.fileCount).toBe(1) // s.md
    // 跨根不解析：sub 根内 [[../a]] 越出 sub 边界（r1/a 属父根）→ 断链；
    // a.md 的 [[sub/s]] 对 r1 而言是子目录文件（现属 sub 根）→ 也断链
    expect(itemsOf(await service.backlinksOf('C:/r1/a.md'))).toHaveLength(0)
    expect(itemsOf(await service.backlinksOf('C:/r1/sub/s.md'))).toHaveLength(0)
    // 移除嵌套根：归属还原（覆盖范围再次重算）
    await service.setRoots([{ fsPath: 'C:/r1', uri: 'file:///c%3A/r1' }])
    expect(service.maintenanceInfo().roots[0]!.fileCount).toBe(2)
    expect(itemsOf(await service.backlinksOf('C:/r1/sub/s.md'))).toHaveLength(1)
  })
})

describe('VaultIndexService：#199 rename 候选查询', () => {
  it('renameCandidatesOf：ready 态返回引用者分组与被移动文档出链（磁盘真实形态匹配）', async () => {
    const fs = makeFs({
      'C:/vault/target.md': '# T\n\n出链 [[other]]。\n',
      'C:/vault/ref-a.md': '# A\n\n见 [[target]]。\n',
      'C:/vault/ref-b.md': '# B\n\n见 [x](target.md)。\n',
      'C:/vault/other.md': '# O\n',
    })
    const { service } = makeService(fs)
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    const c = service.renameCandidatesOf('C:/vault/target.md')
    expect(c.status).toBe('ready')
    expect(c.incoming.map((g) => g.fsPath)).toEqual(['C:\\vault\\ref-a.md', 'C:\\vault\\ref-b.md'])
    expect(c.incoming[0]!.edges).toHaveLength(1)
    expect(c.incoming[0]!.edges[0]).toMatchObject({ kind: 'wikilink', target: 'target', resolvedTarget: 'C:/vault/target.md' })
    expect(c.incoming[1]!.edges[0]).toMatchObject({ kind: 'mdlink' })
    expect(c.outgoing).toHaveLength(1)
    expect(c.outgoing[0]).toMatchObject({ target: 'other', resolvedTarget: 'C:/vault/other.md' })
  })

  it('无引用时 incoming 为空、outgoing 仍返回；附件目标只含 incoming', async () => {
    const fs = makeFs({
      'C:/vault/lonely.md': '# L\n',
      'C:/vault/a.md': '# A\n\n![图](pic.png)。\n',
      'C:/vault/pic.png': '\u0000png',
    })
    const { service } = makeService(fs)
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    const lonely = service.renameCandidatesOf('C:/vault/lonely.md')
    expect(lonely.status).toBe('ready')
    expect(lonely.incoming).toEqual([])
    expect(lonely.outgoing).toEqual([])
    const pic = service.renameCandidatesOf('C:/vault/pic.png')
    expect(pic.status).toBe('ready')
    expect(pic.incoming.map((g) => g.fsPath)).toEqual(['C:\\vault\\a.md'])
    expect(pic.outgoing).toEqual([])
  })

  it('覆盖层接管：未保存编辑的引用者用覆盖层边（区间对齐未保存文本）', async () => {
    const fs = makeFs({
      'C:/vault/target.md': '# T\n',
      'C:/vault/ref.md': '# R\n\n见 [[target]]。\n',
    })
    const { service } = makeService(fs)
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    // 未保存编辑：链接前插一行（区间整体后移）+ 新增一处引用
    const edited = '# R\n\n前置行\n见 [[target]] 与 [[target]]。\n'
    service.applyUnsaved('C:/vault/ref.md', 3, edited)
    await vi.advanceTimersByTimeAsync(600) // 冲刷防抖（500ms）
    const c = service.renameCandidatesOf('C:/vault/target.md')
    expect(c.status).toBe('ready')
    expect(c.incoming).toHaveLength(1)
    expect(c.incoming[0]!.edges).toHaveLength(2) // 覆盖层边接管基线（1 → 2）
    expect(c.incoming[0]!.edges[0]!.start).toBe(edited.indexOf('[[target]]'))
  })

  it('扫描未完成时 not-ready；工作区外路径 outside', async () => {
    const fs = makeFs({ 'C:/vault/a.md': '# A\n' })
    const { service } = makeService(fs)
    const init = service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    const scanning = service.renameCandidatesOf('C:/vault/a.md')
    expect(scanning.status).toBe('not-ready')
    expect(scanning.incoming).toEqual([])
    await init
    const outside = service.renameCandidatesOf('D:/elsewhere/x.md')
    expect(outside.status).toBe('outside')
  })
})

describe('VaultIndexService：#199 rename 后索引刷新（refreshRenamed）', () => {
  it('md 移动：旧条目移除（deleted 正证据）、新路径登记且出链重算', async () => {
    const fs = makeFs({
      'C:/vault/target.md': '# T\n\n出链 [[other]]。\n',
      'C:/vault/ref.md': '# R\n\n见 [[target]]。\n',
      'C:/vault/other.md': '# O\n',
    })
    const { service } = makeService(fs)
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    const before = service.maintenanceInfo().roots[0]!.fileCount
    // 磁盘完成移动（rename 已发生）
    fs.files.delete('C:/vault/target.md')
    fs.stats.delete('C:/vault/target.md')
    fs.files.set('C:/vault/renamed.md', '# T\n\n出链 [[other]]。\n')
    fs.stats.set('C:/vault/renamed.md', { mtimeMs: 1_700_000_001_000, size: 20 })
    const events: VaultTargetChangeEvent[] = []
    service.onTargetChange((e) => events.push(e))
    await service.refreshRenamed('C:/vault/target.md', 'C:/vault/renamed.md')
    // 条目数守恒：旧移除、新登记
    expect(service.maintenanceInfo().roots[0]!.fileCount).toBe(before)
    // 新路径出链登记：other.md 的反链含 renamed.md
    expect(itemsOf(await service.backlinksOf('C:/vault/other.md')).map((i) => i.sourceRelPath))
      .toContain('renamed.md')
    // 旧路径正证据删除广播
    expect(events.some((e) => e.relPath === 'target.md' && e.status === 'deleted')).toBe(true)
  })

  it('附件移动：旧 asset 移除、新 asset 登记（事件驱动窄登记）且引用解析延续', async () => {
    const fs = makeFs({
      'C:/vault/a.md': '# A\n\n![图](pic.png)。\n',
      'C:/vault/pic.png': '\u0000png',
    })
    const { service } = makeService(fs)
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    expect(service.maintenanceInfo().roots[0]!.fileCount).toBe(2)
    fs.files.delete('C:/vault/pic.png')
    fs.stats.delete('C:/vault/pic.png')
    fs.files.set('C:/vault/pic2.png', '\u0000png')
    fs.stats.set('C:/vault/pic2.png', { mtimeMs: 1_700_000_002_000, size: 4 })
    await service.refreshRenamed('C:/vault/pic.png', 'C:/vault/pic2.png')
    expect(service.maintenanceInfo().roots[0]!.fileCount).toBe(2) // 旧移除 + 新登记
    // 引用者重扫后解析延续（改写链路的后续：applyUnsaved 模拟已改写文本）
    service.applyUnsaved('C:/vault/a.md', 2, '# A\n\n![图](pic2.png)。\n')
    await vi.advanceTimersByTimeAsync(600)
    const back = await service.backlinksOf('C:/vault/pic2.png')
    expect(back.status).toBe('ready')
    expect(itemsOf(back).map((i) => i.sourceRelPath)).toEqual(['a.md'])
  })

  it('排除的 md 不入索引域（rename 刷新跳过）；未排除照常', async () => {
    const fs = makeFs({
      'C:/vault/keep.md': '# K\n',
      'C:/vault/ignored/x.md': '# X\n',
      'C:/vault/ignored/y.md': '# Y\n',
    })
    const { service } = makeService(fs)
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    await service.setExcludePatterns(['**/.git/**', '**/node_modules/**', 'ignored/**'])
    const before = service.maintenanceInfo().roots[0]!.fileCount
    fs.files.delete('C:/vault/ignored/x.md')
    fs.stats.delete('C:/vault/ignored/x.md')
    fs.files.set('C:/vault/ignored/x2.md', '# X2\n')
    fs.stats.set('C:/vault/ignored/x2.md', { mtimeMs: 1, size: 4 })
    await service.refreshRenamed('C:/vault/ignored/x.md', 'C:/vault/ignored/x2.md')
    expect(service.maintenanceInfo().roots[0]!.fileCount).toBe(before) // 排除域不进不出
  })

  it('新路径在索引域外（根外）只移除旧条目', async () => {
    const fs = makeFs({
      'C:/vault/target.md': '# T\n',
    })
    const { service } = makeService(fs)
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    fs.files.delete('C:/vault/target.md')
    fs.stats.delete('C:/vault/target.md')
    await service.refreshRenamed('C:/vault/target.md', 'D:/outside/target.md')
    expect(service.maintenanceInfo().roots[0]!.fileCount).toBe(0)
  })
})

// ---- #269 rename 后新目标反链桶空窗：连续 rename 静默漏改写的契约 ----
// 通道时序基线（见 vaultRenameWiring 模块头与本票落档）：引用者的 will edit
// 只作用 buffer 不落盘（1.86 实测），其可见性走 dirty 豁免 + 覆盖层冲刷
// （冲刷晚于 did 登记时边即解析）；断链边入基线的真实可达时序是「引用者
// 落盘（用户保存）+ watcher 重扫早于本批登记」的泵竞态。第一例复刻后者
// 钉遍 3 的结构性契约，第二例复刻 buffer-only 改写钉桶外兜底，第三例钉
// 冲刷早于登记的慢时序（大批量/慢盘 rename）下覆盖层的批末重算。

describe('VaultIndexService：#269 目标归位重抽依赖者与桶兜底', () => {
  function makeWatcherService(fs: FakeFs) {
    let notify: ((p: string | null) => void) | undefined
    const scan = scanPortOf(fs)
    scan.watchRoot = (_root, onEvent) => {
      notify = onEvent
      return () => {}
    }
    const service = new VaultIndexService(scan, storagePortOf(), { storageRoot: 'C:/store', isWindowsHost: IS_WIN })
    return {
      service,
      fire: (p: string) => notify!(p),
    }
  }

  it('rename 后新目标 incoming 含已落盘引用者（依赖者重抽、桶随归位重建，#269）', async () => {
    const fs = makeFs({
      'C:/vault/改名目标.md': '# 目标\n',
      'C:/vault/rename-ref-a.md': '# 引用甲\n\n见 [[改名目标]]。\n',
      'C:/vault/notes/rename-ref-b.md': '# 引用乙\n\n上行 [[../改名目标]]。\n',
    })
    const { service, fire } = makeWatcherService(fs)
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    const before = service.renameCandidatesOf('C:/vault/改名目标.md')
    expect(before.incoming).toHaveLength(2) // 基线：旧目标桶含两个引用者
    // 1. will edit 落盘（引用者文本改写为新名；新目标此刻尚不存在）
    fs.files.set('C:/vault/rename-ref-a.md', '# 引用甲\n\n见 [[改名目标2]]。\n')
    fs.stats.set('C:/vault/rename-ref-a.md', { mtimeMs: 1_700_000_010_000, size: 20 })
    fs.files.set('C:/vault/notes/rename-ref-b.md', '# 引用乙\n\n上行 [[../改名目标2]]。\n')
    fs.stats.set('C:/vault/notes/rename-ref-b.md', { mtimeMs: 1_700_000_010_000, size: 22 })
    fire('C:/vault/rename-ref-a.md')
    fire('C:/vault/notes/rename-ref-b.md')
    await vi.advanceTimersByTimeAsync(1200) // watcher 去抖 800ms + 增量泵
    // 2. rename 应用（磁盘旧名消失、新名就位）+ did 通道刷新登记新路径
    fs.files.delete('C:/vault/改名目标.md')
    fs.stats.delete('C:/vault/改名目标.md')
    fs.files.set('C:/vault/改名目标2.md', '# 目标\n')
    fs.stats.set('C:/vault/改名目标2.md', { mtimeMs: 1_700_000_011_000, size: 7 })
    await service.refreshRenamedBatch([
      { oldFsPath: 'C:/vault/改名目标.md', newFsPath: 'C:/vault/改名目标2.md' },
    ])
    // 断言：新目标 incoming 含两个已落盘引用者（连续 rename 的改写依据）
    const after = service.renameCandidatesOf('C:/vault/改名目标2.md')
    expect(after.status).toBe('ready')
    expect(after.incoming.map((g) => g.fsPath).sort()).toEqual([
      'C:\\vault\\notes\\rename-ref-b.md',
      'C:\\vault\\rename-ref-a.md',
    ])
  })

  it('rename 后新目标 incoming 含面板打开引用者（覆盖层边桶外兜底，#269）', async () => {
    const fs = makeFs({
      'C:/vault/改名目标.md': '# 目标\n',
      'C:/vault/rename-ref-a.md': '# 引用甲\n\n见 [[改名目标]]。\n',
    })
    const { service } = makeWatcherService(fs)
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    expect(service.renameCandidatesOf('C:/vault/改名目标.md').incoming).toHaveLength(1)
    // 1. will edit 只作用面板 buffer（盘面保持旧名文本，不落盘、无 watcher）
    service.applyUnsaved('C:/vault/rename-ref-a.md', 2, '# 引用甲\n\n见 [[改名目标2]]。\n')
    // 2. rename 应用 + did 通道登记新路径（真实时序：防抖冲刷晚于 did）
    fs.files.delete('C:/vault/改名目标.md')
    fs.stats.delete('C:/vault/改名目标.md')
    fs.files.set('C:/vault/改名目标2.md', '# 目标\n')
    fs.stats.set('C:/vault/改名目标2.md', { mtimeMs: 1_700_000_011_000, size: 7 })
    await service.refreshRenamedBatch([
      { oldFsPath: 'C:/vault/改名目标.md', newFsPath: 'C:/vault/改名目标2.md' },
    ])
    // 3. 覆盖层防抖冲刷（新名已登记，buffer 边解析命中新目标）
    await vi.advanceTimersByTimeAsync(600)
    // 断言：盘面基线仍指旧名（依赖者重抽无从接通），唯一来源是覆盖层——
    // 桶缺失时 renameCandidatesOf 不得整段跳过（桶外覆盖层兜底）
    const after = service.renameCandidatesOf('C:/vault/改名目标2.md')
    expect(after.status).toBe('ready')
    expect(after.incoming.map((g) => g.fsPath)).toEqual(['C:\\vault\\rename-ref-a.md'])
    expect(after.incoming[0]!.edges[0]).toMatchObject({ kind: 'wikilink', target: '改名目标2', resolvedTarget: 'C:/vault/改名目标2.md' })
  })

  it('覆盖层冲刷早于新路径登记时，批末按新清单重算接通断链边（#269 慢时序兜底）', async () => {
    const fs = makeFs({
      'C:/vault/改名目标.md': '# 目标\n',
      'C:/vault/rename-ref-a.md': '# 引用甲\n\n见 [[改名目标]]。\n',
    })
    const { service } = makeWatcherService(fs)
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    expect(service.renameCandidatesOf('C:/vault/改名目标.md').incoming).toHaveLength(1)
    // 1. will edit 只作用面板 buffer；大批量/慢盘 rename 时 did 的登记晚于
    //    500ms 防抖冲刷——冲刷时刻新路径未登记，覆盖层边按断链落层
    service.applyUnsaved('C:/vault/rename-ref-a.md', 2, '# 引用甲\n\n见 [[改名目标2]]。\n')
    await vi.advanceTimersByTimeAsync(600)
    expect(service.renameCandidatesOf('C:/vault/改名目标.md').incoming).toHaveLength(0) // 旧目标已查不到（buffer 改走，覆盖层接管）
    // 2. rename 应用 + did 通道登记新路径——冲刷定时器已消费、无后续冲刷
    //    时机，批末须对现存未保存条目按完整新清单重算，否则断链边滞留、
    //    连续 rename 静默漏改（省扩展名双链的断链 target 与 rel 不同形，
    //    桶外兜底的 fold 匹配救不回）
    fs.files.delete('C:/vault/改名目标.md')
    fs.stats.delete('C:/vault/改名目标.md')
    fs.files.set('C:/vault/改名目标2.md', '# 目标\n')
    fs.stats.set('C:/vault/改名目标2.md', { mtimeMs: 1_700_000_011_000, size: 7 })
    await service.refreshRenamedBatch([
      { oldFsPath: 'C:/vault/改名目标.md', newFsPath: 'C:/vault/改名目标2.md' },
    ])
    const after = service.renameCandidatesOf('C:/vault/改名目标2.md')
    expect(after.status).toBe('ready')
    expect(after.incoming.map((g) => g.fsPath)).toEqual(['C:\\vault\\rename-ref-a.md'])
    expect(after.incoming[0]!.edges[0]).toMatchObject({ kind: 'wikilink', target: '改名目标2', resolvedTarget: 'C:/vault/改名目标2.md' })
  })
})

// ---- #200 目录/批量移动：索引清单查询与批量刷新 ----

describe('VaultIndexService：#200 目录前缀清单（indexedFilesUnder）', () => {
  it('返回前缀下全部登记文件（.md 与被引用 asset）；域外无登记返回空数组（复审：登记域即引用域）', async () => {
    const fs = makeFs({
      // pic.png 被 a.md 引用才登记（asset 只在被引用时入索引——#197 语义）
      'C:/vault/dir/a.md': '# A\n\n![图](pic.png)。\n',
      'C:/vault/dir/deep/b.md': '# B\n',
      'C:/vault/dir/pic.png': '\u0000png',
      'C:/vault/dir/unreferenced.png': '\u0000png2',
      'C:/vault/outside.md': '# O\n',
    })
    const { service } = makeService(fs)
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    const listed = service.indexedFilesUnder('C:/vault/dir')
    expect(listed).not.toBeNull()
    expect(listed!.map((p) => p.replace(/\\/g, '/')).sort()).toEqual([
      'C:/vault/dir/a.md',
      'C:/vault/dir/deep/b.md',
      'C:/vault/dir/pic.png',
    ])
    // 域外（根外）无任何引用登记：空数组是合法答案（目录 rename 的映射
    // 展开照常进行、无引用边可改），不再整段放弃——#556 绝对身份域起外部
    // 目录可能有登记（见外部目录更名用例），null 仅保留给「索引未就绪」
    expect(service.indexedFilesUnder('D:/elsewhere/dir')).toEqual([])
  })

  it('根未就绪（无数据）返回 null', async () => {
    const fs = makeFs({ 'C:/vault/dir/a.md': '# A\n' })
    const { service } = makeService(fs)
    // 未 initialize：无快照无数据
    expect(service.indexedFilesUnder('C:/vault/dir')).toBeNull()
  })
})

describe('VaultIndexService：#200 批量 rename 刷新（refreshRenamedBatch）', () => {
  it('目录批移除与登记：条目守恒、反链新键命中、旧键退场、deleted 正证据广播', async () => {
    const fs = makeFs({
      'C:/vault/dir-old/a.md': '# A\n\n见 [[b]]。\n',
      'C:/vault/dir-old/b.md': '# B\n',
      'C:/vault/dir-old/deep/c.md': '# C\n',
      'C:/vault/dir-old/pic.png': '\u0000png',
      'C:/vault/dir-ref.md': '# R\n\n![图](dir-old/pic.png)。\n',
      'C:/vault/keep.md': '# K\n',
    })
    const { service } = makeService(fs)
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    const before = service.maintenanceInfo().roots[0]!.fileCount
    // 磁盘完成目录移动（rename 已发生——外部 fs 通道语义）
    for (const rel of ['a.md', 'b.md', 'deep/c.md', 'pic.png']) {
      const oldKey = `C:/vault/dir-old/${rel}`
      const newKey = `C:/vault/dir-new/${rel}`
      const content = fs.files.get(oldKey)!
      fs.files.delete(oldKey)
      fs.stats.delete(oldKey)
      fs.files.set(newKey, content)
      fs.stats.set(newKey, { mtimeMs: 1_700_000_009_000, size: content.length })
    }
    const moves = [
      { oldFsPath: 'C:/vault/dir-old/a.md', newFsPath: 'C:/vault/dir-new/a.md' },
      { oldFsPath: 'C:/vault/dir-old/b.md', newFsPath: 'C:/vault/dir-new/b.md' },
      { oldFsPath: 'C:/vault/dir-old/deep/c.md', newFsPath: 'C:/vault/dir-new/deep/c.md' },
      { oldFsPath: 'C:/vault/dir-old/pic.png', newFsPath: 'C:/vault/dir-new/pic.png' },
    ]
    const events: VaultTargetChangeEvent[] = []
    service.onTargetChange((e) => events.push(e))
    await service.refreshRenamedBatch(moves)
    // 条目守恒（旧移除 + 新登记）
    expect(service.maintenanceInfo().roots[0]!.fileCount).toBe(before)
    // 批内互链不断链：a 的 [[b]] 在新目录下仍解析（两遍登记的 resolver 可见性）
    const backOfB = itemsOf(await service.backlinksOf('C:/vault/dir-new/b.md'))
    expect(backOfB.map((i) => i.sourceRelPath)).toEqual(['dir-new/a.md'])
    // asset 新键可查反链（引用者 dir-ref 重扫后——applyUnsaved 模拟改写后文本）
    service.applyUnsaved('C:/vault/dir-ref.md', 2, '# R\n\n![图](dir-new/pic.png)。\n')
    await vi.advanceTimersByTimeAsync(600)
    const backOfPic = itemsOf(await service.backlinksOf('C:/vault/dir-new/pic.png'))
    expect(backOfPic.map((i) => i.sourceRelPath)).toEqual(['dir-ref.md'])
    // 旧键正证据删除广播
    expect(events.some((e) => e.relPath === 'dir-old/a.md' && e.status === 'deleted')).toBe(true)
  })

  it('批量合并通知与快照提交：整批一次 onChange 广播、一次 CURRENT 提交', async () => {
    const fs = makeFs({
      'C:/vault/dir-old/a.md': '# A\n',
      'C:/vault/dir-old/b.md': '# B\n',
      'C:/vault/dir-old/c.md': '# C\n',
    })
    const { service, storage } = makeService(fs)
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    for (const name of ['a.md', 'b.md', 'c.md']) {
      const oldKey = `C:/vault/dir-old/${name}`
      const newKey = `C:/vault/dir-new/${name}`
      fs.files.delete(oldKey)
      fs.stats.delete(oldKey)
      fs.files.set(newKey, `# ${name.toUpperCase()}\n`)
      fs.stats.set(newKey, { mtimeMs: 1_700_000_010_000, size: 6 })
    }
    let notifyCount = 0
    service.onChange(() => { notifyCount += 1 })
    const writesBefore = storage.writes.length
    await service.refreshRenamedBatch([
      { oldFsPath: 'C:/vault/dir-old/a.md', newFsPath: 'C:/vault/dir-new/a.md' },
      { oldFsPath: 'C:/vault/dir-old/b.md', newFsPath: 'C:/vault/dir-new/b.md' },
      { oldFsPath: 'C:/vault/dir-old/c.md', newFsPath: 'C:/vault/dir-new/c.md' },
    ])
    // 整批一次广播（旧侧+新侧合并；逐文件循环会按文件数广播）
    expect(notifyCount).toBe(1)
    // 快照提交一次（去抖后一次 CURRENT/分片写——advanceTimers 触发提交）
    await vi.advanceTimersByTimeAsync(2000)
    const commitWrites = storage.writes.slice(writesBefore).filter((w) => w.endsWith('/CURRENT'))
    expect(commitWrites.length).toBeLessThanOrEqual(1)
    expect(commitWrites.length).toBe(1)
  })

  it('大目录分批让出（yield 计数增长）', async () => {
    const initial: Record<string, string> = {}
    const moves: Array<{ oldFsPath: string; newFsPath: string }> = []
    for (let i = 0; i < 40; i++) {
      initial[`C:/vault/dir-old/f${i}.md`] = `# F${i}\n`
      moves.push({ oldFsPath: `C:/vault/dir-old/f${i}.md`, newFsPath: `C:/vault/dir-new/f${i}.md` })
    }
    const fs = makeFs(initial)
    const { service, scan } = makeService(fs)
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    for (let i = 0; i < 40; i++) {
      fs.files.delete(`C:/vault/dir-old/f${i}.md`)
      fs.stats.delete(`C:/vault/dir-old/f${i}.md`)
      fs.files.set(`C:/vault/dir-new/f${i}.md`, `# F${i}\n`)
      fs.stats.set(`C:/vault/dir-new/f${i}.md`, { mtimeMs: 1, size: 6 })
    }
    const yieldsBefore = scan.yields
    await service.refreshRenamedBatch(moves)
    expect(scan.yields).toBeGreaterThan(yieldsBefore)
    expect(service.maintenanceInfo().roots[0]!.fileCount).toBe(40)
  })

  it('跨根批移动：两根各自更新且互不串扰', async () => {
    const fs = makeFs({
      'C:/vault/dir/a.md': '# A\n',
      'D:/other/dir/b.md': '# B\n',
    })
    const { service } = makeService(fs)
    await service.initialize([
      { fsPath: 'C:/vault', uri: 'file:///c%3A/vault' },
      { fsPath: 'D:/other', uri: 'file:///d%3A/other' },
    ])
    // C 根目录移到 D 根（跨根目录移动）
    fs.files.delete('C:/vault/dir/a.md')
    fs.stats.delete('C:/vault/dir/a.md')
    fs.files.set('D:/other/dir-x/a.md', '# A\n')
    fs.stats.set('D:/other/dir-x/a.md', { mtimeMs: 1, size: 5 })
    await service.refreshRenamedBatch([
      { oldFsPath: 'C:/vault/dir/a.md', newFsPath: 'D:/other/dir-x/a.md' },
    ])
    const roots = service.maintenanceInfo().roots
    expect(roots[0]!.fileCount).toBe(0) // C 根旧条目退场
    expect(roots[1]!.fileCount).toBe(2) // D 根新增（b.md + a.md）
  })

  it('排除语义：排除区内 rename 不进不出；移出排除区被登记（位置 glob）', async () => {
    const fs = makeFs({
      'C:/vault/keep.md': '# K\n',
      'C:/vault/ignored/x.md': '# X\n',
      'C:/vault/ignored/y.md': '# Y\n',
    })
    const { service } = makeService(fs)
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    await service.setExcludePatterns(['ignored/**'])
    const before = service.maintenanceInfo().roots[0]!.fileCount // = 1（keep.md）
    // 排除区内 rename（ignored/x.md → ignored/x2.md，模式仍匹配）：不进不出
    fs.files.delete('C:/vault/ignored/x.md')
    fs.stats.delete('C:/vault/ignored/x.md')
    fs.files.set('C:/vault/ignored/x2.md', '# X\n')
    fs.stats.set('C:/vault/ignored/x2.md', { mtimeMs: 1, size: 4 })
    // 排除区 → 根（移出排除区）：按新位置登记
    fs.files.delete('C:/vault/ignored/y.md')
    fs.stats.delete('C:/vault/ignored/y.md')
    fs.files.set('C:/vault/y-out.md', '# Y\n')
    fs.stats.set('C:/vault/y-out.md', { mtimeMs: 1, size: 4 })
    await service.refreshRenamedBatch([
      { oldFsPath: 'C:/vault/ignored/x.md', newFsPath: 'C:/vault/ignored/x2.md' },
      { oldFsPath: 'C:/vault/ignored/y.md', newFsPath: 'C:/vault/y-out.md' },
    ])
    // 排除是位置 glob：区内不进不出；移出者在新位置入索引域
    expect(service.maintenanceInfo().roots[0]!.fileCount).toBe(before + 1)
  })
})

describe('VaultIndexService：review-loops 批量刷新 asset 登记次序（#9）', () => {
  it('目录恒等平移时批内 md 指向同批附件的边不断链（asset 先登记再抽边）', async () => {
    const fs = makeFs({
      'C:/vault/dir/a.md': '# A\n\n![图](pic.png)。\n',
      'C:/vault/dir/pic.png': '\u0000png',
      'C:/vault/keep.md': '# K\n',
    })
    const { service } = makeService(fs)
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    expect(itemsOf(await service.backlinksOf('C:/vault/dir/pic.png')).map((i) => i.sourceRelPath)).toEqual(['dir/a.md'])
    // 磁盘完成目录平移 dir → dir2（a.md 对 pic.png 的相对路径恒等不变）
    for (const rel of ['a.md', 'pic.png']) {
      const oldKey = `C:/vault/dir/${rel}`
      const content = fs.files.get(oldKey)!
      fs.files.delete(oldKey)
      fs.stats.delete(oldKey)
      fs.files.set(`C:/vault/dir2/${rel}`, content)
      fs.stats.set(`C:/vault/dir2/${rel}`, { mtimeMs: 1_700_000_011_000, size: content.length })
    }
    await service.refreshRenamedBatch([
      { oldFsPath: 'C:/vault/dir/a.md', newFsPath: 'C:/vault/dir2/a.md' },
      { oldFsPath: 'C:/vault/dir/pic.png', newFsPath: 'C:/vault/dir2/pic.png' },
    ])
    // 批内 md 的图片边解析到新位置附件（resolvedTarget 非空 → 反链命中）
    expect(itemsOf(await service.backlinksOf('C:/vault/dir2/pic.png')).map((i) => i.sourceRelPath)).toEqual(['dir2/a.md'])
  })
})

describe('VaultIndexService：review-loops 保存排除检查（#10）', () => {
  it('排除域 .md 保存后不进 model.files（与 watcher 同款排除）', async () => {
    const fs = makeFs({
      'C:/vault/a.md': '# A\n',
      'C:/vault/excluded/x.md': '# X\n',
    })
    const { service } = makeService(fs, { excludePatterns: ['excluded/**'] })
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    expect(service.maintenanceInfo().roots[0]!.fileCount).toBe(1)
    // 保存事件（documentSaved）对排除域文件不得把条目带进索引
    await service.documentSaved('C:/vault/excluded/x.md')
    await vi.advanceTimersByTimeAsync(2000)
    expect(service.maintenanceInfo().roots[0]!.fileCount).toBe(1)
  })
})

describe('VaultIndexService：review-loops relOf 上行判定（#22）', () => {
  it('POSIX 宿主下 .. 前缀文件名（..drafts.md）不误判越根', async () => {
    const fs = makeFs({
      '/vault/..drafts.md': '# D\n',
      '/vault/ok.md': '# O\n',
    })
    const { service } = makeService(fs, { isWindowsHost: false, storageRoot: '/store' })
    await service.initialize([{ fsPath: '/vault', uri: 'file:///vault' }])
    expect(service.maintenanceInfo().roots[0]!.fileCount).toBe(2)
    // 真正的上行越根仍被拒绝
    await service.documentSaved('/vault/../outside.md')
    await vi.advanceTimersByTimeAsync(2000)
    expect(service.maintenanceInfo().roots[0]!.fileCount).toBe(2)
  })

  /** relOf 是 private 纵深防御内层（公开入口均被 rootOf 前置拦截，越根
   *  行为差异不可经公开面观察）——按平台分隔符直接钉契约：win32 的
   *  path.relative 产出 `..\` 形态，越根判定必须跟随 ops.sep（与
   *  vaultLink.isInsideRoot 同口径），硬编码 '../' 会漏拦 */
  function relOfProbe(service: VaultIndexService, fsPath: string): string | null {
    const internal = service as unknown as {
      relOf(state: unknown, p: string): string | null
      roots: Map<string, unknown>
    }
    const state = internal.roots.values().next().value
    return internal.relOf(state, fsPath)
  }

  it('Windows 宿主下多段越根（..\\ 形态）判 null，根内路径与 .. 前缀文件名不受影响', async () => {
    const fs = makeFs({
      'C:/vault/..drafts.md': '# D\n',
      'C:/vault/sub/a.md': '# A\n',
    })
    const { service } = makeService(fs, { isWindowsHost: true, storageRoot: 'C:/store' })
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    // 多段越根：win32.relative 产出 '..\outside.md'，旧实现 startsWith('../') 漏拦
    expect(relOfProbe(service, 'C:/outside.md')).toBeNull()
    // 纯上行到盘根（rel === '..'）两平台一致拒绝
    expect(relOfProbe(service, 'C:/')).toBeNull()
    // 根内路径与 .. 前缀文件名照常
    expect(relOfProbe(service, 'C:/vault/sub/a.md')).toBe('sub/a.md')
    expect(relOfProbe(service, 'C:/vault/..drafts.md')).toBe('..drafts.md')
  })

  it('POSIX 宿主越根判定语义保持（分隔符跟随不影响）', async () => {
    const fs = makeFs({
      '/vault/sub/a.md': '# A\n',
      '/vault/..drafts.md': '# D\n',
    })
    const { service } = makeService(fs, { isWindowsHost: false, storageRoot: '/store' })
    await service.initialize([{ fsPath: '/vault', uri: 'file:///vault' }])
    expect(relOfProbe(service, '/outside.md')).toBeNull()
    expect(relOfProbe(service, '/')).toBeNull()
    expect(relOfProbe(service, '/vault/sub/a.md')).toBe('sub/a.md')
    expect(relOfProbe(service, '/vault/..drafts.md')).toBe('..drafts.md')
  })
})

describe('VaultIndexService：review-loops 快照写失败与 tmp 回收（#13/#15）', () => {
  it('快照写入失败不中断初始化：失败根跳过持久化，后续根照常索引', async () => {
    const fs = makeFs({
      'C:/vault/a.md': '# A\n',
      'D:/other/b.md': '# B\n',
    })
    const { service, storage } = makeService(fs)
    const failingRootBase = `C:/store/vsidian-index/${rootKeyOf('file:///c%3A/vault')}`
    const originalWriteFile = storage.writeFile.bind(storage)
    storage.writeFile = async (path: string, content: string) => {
      if (path.startsWith(failingRootBase)) {
        throw new Error('EACCES: disk full (simulated)')
      }
      return originalWriteFile(path, content)
    }
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    try {
      // 不再 reject：写失败仅影响持久化（内存索引与 notify 照常）
      await expect(service.initialize([
        { fsPath: 'C:/vault', uri: 'file:///c%3A/vault' },
        { fsPath: 'D:/other', uri: 'file:///d%3A/other' },
      ])).resolves.toBeUndefined()
      // 第一根内存索引照常可用
      expect((await service.backlinksOf('C:/vault/a.md')).status).toBe('ready')
      // 后续根照常初始化并持久化
      expect((await service.backlinksOf('D:/other/b.md')).status).toBe('ready')
      expect(warnSpy).toHaveBeenCalled()
    } finally {
      warnSpy.mockRestore()
    }
  })

  it('提交后回收 baseDir 直下的原子写 tmp 文件残留', async () => {
    const fs = makeFs({ 'C:/vault/a.md': '# A\n\n见 [[b]]。\n', 'C:/vault/b.md': '# B\n' })
    const { service, storage } = makeService(fs)
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    // 模拟原子写崩溃残留（writeFile 的 <target>.tmp-<hex> 中缀形态）
    const tmpKey = `${STORE_BASE}/shard-000.json.tmp-deadbeef`
    storage.files.set(tmpKey, 'half-written')
    // 变更触发一次增量提交 → 回收清单带上 tmp 文件
    fs.files.set('C:/vault/a.md', '# A2\n\n见 [[b]]。\n')
    fs.stats.set('C:/vault/a.md', { mtimeMs: 1_700_000_020_000, size: 16 })
    await service.documentSaved('C:/vault/a.md')
    await vi.advanceTimersByTimeAsync(2000)
    expect(storage.files.has(tmpKey)).toBe(false)
  })
})

describe('VaultIndexService：review-loops 反链查询 fold 匹配（#11）', () => {
  it('Windows 宿主下查询路径大小写漂移不产生假空反链（与 renameCandidatesOf 同口径）', async () => {
    // 磁盘真实形态 Pic.png（扫描侧 rel 原样登记，resolvedTarget 同形态）
    const fs = makeFs({
      'C:/vault/dir/Pic.png': '\u0000png',
      'C:/vault/dir/a.md': '# A\n\n![图](Pic.png)。\n',
    })
    const { service } = makeService(fs)
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    // 大小写漂移的查询路径（用户/宿主传入形态）：fold 桶匹配命中
    expect(itemsOf(await service.backlinksOf('C:/vault/dir/pic.png')).map((i) => i.sourceRelPath)).toEqual(['dir/a.md'])
    // 原形态查询照常
    expect(itemsOf(await service.backlinksOf('C:/vault/dir/Pic.png')).map((i) => i.sourceRelPath)).toEqual(['dir/a.md'])
  })
})

describe('VaultIndexService：review-loops 文档关闭退役（#18）', () => {
  it('documentClosed 退役未保存覆盖层：幽灵反链退场、基线接管查询', async () => {
    const fs = makeFs({
      'C:/vault/a.md': '# A\n',
      'C:/vault/b.md': '# B\n',
    })
    const { service } = makeService(fs)
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    // 编辑 a.md 加引用（未保存）→ 覆盖层接管，b 出现反链
    service.applyUnsaved('C:/vault/a.md', 2, '# A\n\n见 [[b]]。\n')
    await vi.advanceTimersByTimeAsync(600)
    expect(itemsOf(await service.backlinksOf('C:/vault/b.md')).map((i) => i.sourceRelPath)).toEqual(['a.md'])
    // 编辑后不保存关闭面板 → 覆盖层退役，反链回到磁盘基线（无引用）
    service.documentClosed('C:/vault/a.md')
    expect(itemsOf(await service.backlinksOf('C:/vault/b.md'))).toHaveLength(0)
    // 再次编辑仍正常（退役不破坏后续覆盖层登记）
    service.applyUnsaved('C:/vault/a.md', 3, '# A\n\n再见 [[b]]。\n')
    await vi.advanceTimersByTimeAsync(600)
    expect(itemsOf(await service.backlinksOf('C:/vault/b.md')).map((i) => i.sourceRelPath)).toEqual(['a.md'])
  })
})

describe('VaultIndexService：review-loops 三连代增量快照可恢复（#17 服务层）', () => {
  it('两轮增量提交后新实例恢复最新代内容（继承链跨两代不断裂）', async () => {
    const initial: Record<string, string> = {}
    for (let i = 0; i < 24; i++) initial[`C:/vault/d${i % 4}/n${i}.md`] = `# N${i}\n`
    const fs = makeFs(initial)
    const first = makeService(fs)
    await first.service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    // 第一轮增量：改一组文件（其余片继承 gen1）——n0 正文带 gen1 没有的
    // 引用边（n0→n1，恢复代特征 A）
    fs.files.set('C:/vault/d0/n0.md', '# N0-v2 见 [[../d1/n1]]\n')
    fs.stats.set('C:/vault/d0/n0.md', { mtimeMs: 1_700_000_030_000, size: 22 })
    await first.service.documentSaved('C:/vault/d0/n0.md')
    await vi.advanceTimersByTimeAsync(2000)
    // 第二轮增量：再改另一组（继承上一代的继承片——实体在 gen1）——n1
    // 正文带 gen2 也没有的引用边（n1→n2，恢复代特征 B）
    fs.files.set('C:/vault/d1/n1.md', '# N1-v3 见 [[../d2/n2]]\n')
    fs.stats.set('C:/vault/d1/n1.md', { mtimeMs: 1_700_000_040_000, size: 22 })
    await first.service.documentSaved('C:/vault/d1/n1.md')
    await vi.advanceTimersByTimeAsync(2000)
    // 新实例（同存储）恢复：直接拿到最新代（gen3）——若继承链断裂会回退旧代。
    // 恢复代区分断言（review-loops R6 加强）：两条代特征边都在场——
    //   特征 A（n0→n1）：回退 gen1 时缺失（n1 反链为空）
    //   特征 B（n1→n2）：回退 gen1 或 gen2 时缺失（n2 反链无 d1/n1.md）
    // 旧实现的「空 items」断言在新旧代都无引用时两可，无法区分代
    const second = new VaultIndexService(first.scan, first.storage, {
      storageRoot: 'C:/store', isWindowsHost: IS_WIN,
    })
    await second.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    const n1Result = await second.backlinksOf('C:/vault/d1/n1.md')
    expect(n1Result.status).toBe('ready')
    expect(itemsOf(n1Result).map((i) => i.sourceRelPath)).toEqual(['d0/n0.md'])
    expect(itemsOf(await second.backlinksOf('C:/vault/d2/n2.md')).map((i) => i.sourceRelPath))
      .toEqual(['d1/n1.md'])
    // 恢复后的实例可继续增量提交（原尾段语义保留）：n0 改指向 n2 后，
    // n2 的反链按来源路径序含两个引用者
    fs.files.set('C:/vault/d0/n0.md', '# N0-v2 见 [[../d2/n2]]\n')
    fs.stats.set('C:/vault/d0/n0.md', { mtimeMs: 1_700_000_050_000, size: 22 })
    await second.documentSaved('C:/vault/d0/n0.md')
    await vi.advanceTimersByTimeAsync(2000)
    expect(itemsOf(await second.backlinksOf('C:/vault/d2/n2.md')).map((i) => i.sourceRelPath)).toEqual(['d0/n0.md', 'd1/n1.md'])
  })
})

describe('VaultIndexService：出链查询（出链面板批次）', () => {
  const OUT_FS = {
    'C:/vault/cur.md': [
      '# 当前笔记',
      '',
      '见 [[设计笔记#标题一]] 与 [外部](https://example.com)。',
      '还有 [文档](./docs/参考.md) 与 ![图](./assets/pic.png)。',
      '断链 [[不存在的目标]] 与 [危险](javascript:alert(1))。',
      '',
    ].join('\n'),
    'C:/vault/设计笔记.md': '# 设计\n\n## 标题一\n',
    'C:/vault/docs/参考.md': '# 参考\n',
    'C:/vault/assets/pic.png': '(binary)',
  }

  /** 类型收窄：非 ready 直接失败 */
  function outItemsOf(r: Awaited<ReturnType<VaultIndexService['outlinksOf']>>) {
    if (r.status !== 'ready') {
      throw new Error(`期望 ready 状态，实际 ${r.status}`)
    }
    return r.items
  }

  it('命中/断链载荷形态与外链排除；stable 排序（resolved → 目标 → 区间）', async () => {
    const { service } = makeService(makeFs(OUT_FS))
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    const items = outItemsOf(await service.outlinksOf('C:/vault/cur.md'))
    expect(items.map((i) => [i.targetDisplay, i.resolved])).toEqual([
      ['pic', true],
      ['参考', true],
      ['设计笔记', true],
      ['不存在的目标', false],
    ])
    const design = items.find((i) => i.targetDisplay === '设计笔记')!
    expect(design.anchor).toBe('标题一')
    expect(design.targetRelPath).toBe('设计笔记.md')
    // fsPath 为宿主平台分隔符形态（win32 \ / posix /）
    expect(design.targetFsPath!.endsWith('设计笔记.md')).toBe(true)
    expect(design.kind).toBe('wikilink')
    // 外部 scheme 与危险 scheme 边不进面板
    expect(items.some((i) => i.targetDisplay.includes('example.com'))).toBe(false)
    expect(items.some((i) => i.targetDisplay.includes('javascript'))).toBe(false)
    // 断链：rel/fsPath 为 null、display 用 target 原文
    const broken = items.find((i) => !i.resolved)!
    expect(broken.targetRelPath).toBeNull()
    expect(broken.targetFsPath).toBeNull()
  })

  it('覆盖层即时性：未保存新增出链立即可查（与 queryBacklinks 同源 overlay 语义）', async () => {
    const fs = makeFs({ 'C:/vault/cur.md': '# 无出链\n', 'C:/vault/b.md': '# B\n' })
    const { service } = makeService(fs)
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    expect(outItemsOf(await service.outlinksOf('C:/vault/cur.md'))).toHaveLength(0)
    service.applyUnsaved('C:/vault/cur.md', 2, '# 新出链\n\n见 [[b]]。\n')
    await vi.advanceTimersByTimeAsync(700)
    const items = outItemsOf(await service.outlinksOf('C:/vault/cur.md'))
    expect(items).toHaveLength(1)
    expect(items[0]!.targetDisplay).toBe('b')
    expect(items[0]!.targetFsPath!.endsWith('b.md')).toBe(true)
  })

  it('四态：无工作区 error；扫描中 loading；无出链 ready + 空', async () => {
    expect(await makeService(makeFs(OUT_FS)).service.outlinksOf('D:/other/x.md'))
      .toMatchObject({ status: 'error', reason: 'no-workspace' })
    const { service } = makeService(makeFs({ 'C:/vault/孤岛.md': '# 孤岛\n' }))
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    expect(await service.outlinksOf('C:/vault/孤岛.md')).toMatchObject({ status: 'ready', items: [] })
    // loading：门闩挂起首扫（反链 loading 用例同手法）
    let releaseScan: (() => void) | undefined
    const gate = new Promise<void>((r) => { releaseScan = r })
    const fs = makeFs(OUT_FS)
    const scan = scanPortOf(fs)
    const origList = scan.listMarkdownFiles.bind(scan)
    scan.listMarkdownFiles = async (root: string) => {
      await gate
      return origList(root)
    }
    const gated = new VaultIndexService(scan, storagePortOf(), { storageRoot: 'C:/store', isWindowsHost: IS_WIN })
    const init = gated.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    await Promise.resolve()
    expect((await gated.outlinksOf('C:/vault/cur.md')).status).toBe('loading')
    releaseScan!()
    await init
  })
})

describe('VaultIndexService：birthtime 与长片段（形态改版批次）', () => {
  it('birthtimeMs 采集进文件条目并随快照往返（恢复后组排序键可用）', async () => {
    const fs = makeFs({ 'C:/vault/a.md': '# A\n\n引用 [[目标]]。\n', 'C:/vault/目标.md': '# 目标\n' })
    fs.stats.set('C:/vault/a.md', { mtimeMs: 1_700_000_000_000, size: 20, birthtimeMs: 1_600_000_000_000 })
    const first = makeService(fs)
    await first.service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    await vi.advanceTimersByTimeAsync(2000) // 快照合并提交落定
    const items = itemsOf(await first.service.backlinksOf('C:/vault/目标.md'))
    expect(items[0]!.sourceBirthtimeMs).toBe(1_600_000_000_000)
    expect(items[0]!.sourceMtimeMs).toBe(1_700_000_000_000)
    // 新实例同存储恢复：birthtime 经片序列化/反序列化往返
    const second = new VaultIndexService(first.scan, first.storage, { storageRoot: 'C:/store', isWindowsHost: IS_WIN })
    await second.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    const restored = itemsOf(await second.backlinksOf('C:/vault/目标.md'))
    expect(restored[0]!.sourceBirthtimeMs).toBe(1_600_000_000_000)
  })

  it('旧快照缺 birthtime 列容忍（恢复后按 0 语义沉底）', async () => {
    // 第一实例的 stat 无 birthtime（POSIX 语义）→ 快照行无第 6 列 → 恢复后 0
    const fs = makeFs({ 'C:/vault/a.md': '# A\n\n引用 [[目标]]。\n', 'C:/vault/目标.md': '# 目标\n' })
    const first = makeService(fs)
    await first.service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    await vi.advanceTimersByTimeAsync(2000)
    const second = new VaultIndexService(first.scan, first.storage, { storageRoot: 'C:/store', isWindowsHost: IS_WIN })
    await second.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    const restored = itemsOf(await second.backlinksOf('C:/vault/目标.md'))
    expect(restored[0]!.sourceBirthtimeMs).toBe(0)
  })

  it('backlinksOf 长片段：±2 行窗口与片段起点（snippetStart / snippetLongStart）', async () => {
    const text = [
      '前0',
      '前1',
      '前2',
      '引用 [[目标]] 行',
      '后1',
      '后2',
      '后3',
    ].join('\n')
    const { service } = makeService(makeFs({ 'C:/vault/a.md': `${text}\n`, 'C:/vault/目标.md': '# 目标\n' }))
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    const item = itemsOf(await service.backlinksOf('C:/vault/目标.md'))[0]!
    // 短片段 = 引用行整行，起点 = 行 3 行首
    expect(item.snippet).toBe('引用 [[目标]] 行')
    expect(item.snippetStart).toBe('前0\n前1\n前2\n'.length)
    // 长片段 = 行 1..5（引用行 ±2），头部截断（前 0 行被裁）加「…」
    expect(item.snippetLong).toBe(`…前1\n前2\n引用 [[目标]] 行\n后1\n后2`)
    expect(item.snippetLongStart).toBe('前0\n'.length)
  })

  it('backlinksOf 长片段：总长上限 300 字符，超限尾截断加「…」', async () => {
    const long = '长'.repeat(400)
    const text = `上\n${long} [[目标]]\n下`
    const { service } = makeService(makeFs({ 'C:/vault/a.md': `${text}\n`, 'C:/vault/目标.md': '# 目标\n' }))
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    const item = itemsOf(await service.backlinksOf('C:/vault/目标.md'))[0]!
    expect(item.snippetLong.length).toBe(301) // 300 + 「…」
    expect(item.snippetLong.endsWith('…')).toBe(true)
  })
})

// ---- #377 T02 全文件清单：登记 / 排除 / 持久化 / 事件 / 代次 / 核验 / 查询 ----

/** 服务级候选查询收窄：非 ready 直接失败 */
function candidatesOf(r: ReturnType<VaultIndexService['queryWikilinkFileCandidates']>) {
  if (r.status !== 'ready') {
    throw new Error(`期望 ready 状态，实际 ${r.status}`)
  }
  return r
}

describe('VaultIndexService：全文件清单（#377 T02）', () => {
  it('独立来源根：其他根 watcher 重排不改变本根候选身份/顺序与来源相对路径（#376 fixture 边界）', async () => {
    const fs = makeFs({
      'C:/vault/a.md': '# A\n',
      'C:/vault/b.md': '# B\n',
      'C:/vault/c.pdf': 'pdf',
      'C:/t01/联想目录/联想来源.md': '来源正文\n',
      'C:/t01/联想目录/同目录目标.md': '# 同目录标题\n',
      'C:/t01/子目录目标.md': '子目录目标正文\n',
    })
    fs.stats.set('C:/vault/a.md', { mtimeMs: 300, size: 4 })
    fs.stats.set('C:/vault/b.md', { mtimeMs: 200, size: 4 })
    fs.stats.set('C:/vault/c.pdf', { mtimeMs: 100, size: 3 })
    const { service, scan } = makeService(fs)
    try {
      await service.initialize([
        { fsPath: 'C:/vault', uri: 'file:///c%3A/vault' },
        { fsPath: 'C:/t01', uri: 'file:///c%3A/t01' },
      ])
      const source = 'C:/t01/联想目录/联想来源.md'
      const isolatedBefore = candidatesOf(service.queryWikilinkFileCandidates(source, ''))
      expect(isolatedBefore.items.map((item) => item.name).sort()).toEqual(
        ['同目录目标.md', '子目录目标.md', '联想来源.md'])
      expect(candidatesOf(service.queryWikilinkFileCandidates('C:/vault/a.md', '')).items
        .map((item) => item.name)).toEqual(['a.md', 'b.md', 'c.pdf'])

      // 对应其他宿主用例留下的资源 watcher 更新：外根排序真实变化，
      // 不是禁用失效广播或把刷新假装成静态数据。
      fs.stats.set('C:/vault/c.pdf', { mtimeMs: 400, size: 3 })
      scan.emit('C:/vault/c.pdf')
      await vi.advanceTimersByTimeAsync(800)
      expect(candidatesOf(service.queryWikilinkFileCandidates('C:/vault/a.md', '')).items
        .map((item) => item.name)).toEqual(['c.pdf', 'a.md', 'b.md'])
      expect(candidatesOf(service.queryWikilinkFileCandidates(source, ''))).toEqual(isolatedBefore)
      expect(candidatesOf(service.queryWikilinkFileCandidates(source, '同目')).items
        .map((item) => item.insertPath)).toEqual(['同目录目标.md'])
      expect(candidatesOf(service.queryWikilinkFileCandidates(source, '子目')).items
        .map((item) => item.insertPath)).toEqual(['../子目录目标.md'])
    } finally {
      service.dispose()
    }
  })

  it('#556 T5 三档插入路径：档位逐查询传入（即时生效），shortest 经 catalog 唯一短名（零 IO）', async () => {
    const fs = makeFs({
      'C:/vault/项目/来源.md': '来源\n',
      'C:/vault/资料/方案.md': '# 方案\n',
      'C:/vault/项目/内嵌.md': '# 内嵌\n',
      'C:/vault/素材/图.png': 'png',
    })
    const { service } = makeService(fs)
    try {
      await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
      const source = 'C:/vault/项目/来源.md'
      const insertOf = (name: string, opts?: { insertPathType?: 'shortest' | 'relative' | 'absolute' }): string => {
        const r = candidatesOf(service.queryWikilinkFileCandidates(source, name, 0, undefined, opts))
        return r.items.find((i) => i.name === (name === '图' ? '图.png' : `${name}.md`))!.insertPath
      }
      // 默认（未传档位）与 relative：来源相对路径（显式扩展名，现状风格）
      expect(insertOf('方案')).toBe('../资料/方案.md')
      expect(insertOf('方案', { insertPathType: 'relative' })).toBe('../资料/方案.md')
      // absolute：宿主完整路径（Windows 盘符 / 分隔形态）
      expect(insertOf('方案', { insertPathType: 'absolute' })).toBe('C:/vault/资料/方案.md')
      // shortest：跨目录唯一短名（catalog 完整）→ 省略 .md；同目录 → 文件名；
      // 非 Markdown 跨目录 → 相对（不产生短名）
      expect(insertOf('方案', { insertPathType: 'shortest' })).toBe('方案')
      expect(insertOf('内嵌', { insertPathType: 'shortest' })).toBe('内嵌')
      expect(insertOf('图', { insertPathType: 'shortest' })).toBe('../素材/图.png')
      // 档位即时生效：同一服务实例上相邻查询按各自档位产出（设置读取在
      // 调用点逐次传入，无缓存）
      expect(insertOf('方案')).toBe('../资料/方案.md')
    } finally {
      service.dispose()
    }
  })

  it('全文件登记：所有未排除文件入清单并落盘 catalog.json；常用资源取真实 mtime，未知类型仅记名 mtime=0', async () => {
    const fs = makeFs({
      'C:/vault/a.md': '# A\n',
      'C:/vault/素材/配图.png': 'png',
      'C:/vault/手册.pdf': 'pdf',
      'C:/vault/歌曲.mp3': 'mp3',
      'C:/vault/片段.mp4': 'mp4',
      'C:/vault/说明.txt': 'txt',
      'C:/vault/cache.pyc': 'pyc',
      'C:/vault/lib.so': 'so',
      'C:/vault/Makefile': 'mk',
    })
    fs.stats.set('C:/vault/a.md', { mtimeMs: 1_000, size: 4 })
    fs.stats.set('C:/vault/素材/配图.png', { mtimeMs: 2_000, size: 3 })
    fs.stats.set('C:/vault/cache.pyc', { mtimeMs: 9_000, size: 99 }) // 即使磁盘可 stat，other 类不取
    for (const p of ['C:/vault/手册.pdf', 'C:/vault/歌曲.mp3', 'C:/vault/片段.mp4', 'C:/vault/说明.txt', 'C:/vault/lib.so', 'C:/vault/Makefile']) {
      fs.stats.set(p, { mtimeMs: 500, size: 1 }) // 同 mtime：稳定路径破同分
    }
    const { service, storage } = makeService(fs)
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    expect(service.maintenanceInfo().roots[0]!.catalogFileCount).toBe(9)
    const persisted = storage.files.get(`${STORE_BASE}/catalog.json`)
    expect(persisted).toBeDefined()
    const empty = candidatesOf(service.queryWikilinkFileCandidates('C:/vault/a.md', ''))
    expect(empty.total).toBe(6) // md/图片/PDF/音频/视频/文本——other 三项不进空查询
    expect(empty.items.map((i) => i.name)).toEqual([
      '配图.png', 'a.md', '手册.pdf', '歌曲.mp3', '片段.mp4', '说明.txt',
    ]) // mtime 已知者按新→旧（2000 → 1000 → 其余默认 1.7e12 同值走稳定路径）
    const withQuery = candidatesOf(service.queryWikilinkFileCandidates('C:/vault/a.md', 'pyc'))
    expect(withQuery.items.map((i) => i.name)).toEqual(['cache.pyc']) // 有查询允许未知/编译类型
    expect(withQuery.items[0]!.mtimeMs).toBe(0) // 仅记名：未知不伪装为磁盘时间
  })

  it('来源无路径/不属于任何根：候选返回 no-workspace，不猜根不产候选（T07 补钉）', async () => {
    const fs = makeFs({
      'C:/vault/a.md': '# A\n',
    })
    const { service } = makeService(fs)
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    // 未保存无路径文档（untitled）或根外路径：rootOf 无匹配 → no-workspace
    const r = service.queryWikilinkFileCandidates('C:/别处/来源.md', 'a')
    expect(r).toEqual({ status: 'unavailable', reason: 'no-workspace' })
  })

  it('排除语义：.git / node_modules 与用户排除不入清单；排除变更触发覆盖范围重算', async () => {
    const fs = makeFs({
      'C:/vault/a.md': '# A\n',
      'C:/vault/.git/objects/pack.png': 'x',
      'C:/vault/node_modules/pkg/res.png': 'x',
      'C:/vault/草稿/draft.png': 'x',
    })
    const { service } = makeService(fs, {
      excludePatterns: ['**/.git/**', '**/node_modules/**', '草稿'],
    })
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    expect(service.maintenanceInfo().roots[0]!.catalogFileCount).toBe(1)
    // 用户排除移除（保留默认排除）：draft.png 随覆盖范围重算入清单
    await service.setExcludePatterns(['**/.git/**', '**/node_modules/**'])
    expect(service.maintenanceInfo().roots[0]!.catalogFileCount).toBe(2)
    const hit = candidatesOf(service.queryWikilinkFileCandidates('C:/vault/a.md', 'draft'))
    expect(hit.items.map((i) => i.relPath)).toEqual(['草稿/draft.png'])
    // 排除恢复：重算后再次退出清单（排除域不进不出）
    await service.setExcludePatterns(['**/.git/**', '**/node_modules/**', '草稿'])
    expect(candidatesOf(service.queryWikilinkFileCandidates('C:/vault/a.md', 'draft')).total).toBe(0)
  })

  it('持久化恢复：健康 catalog.json 重开不重新列举；损坏 catalog.json 走全量重建', async () => {
    const fs = makeFs({ 'C:/vault/a.md': '# A\n', 'C:/vault/配图.png': 'png' })
    const first = makeService(fs)
    await first.service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    expect(first.storage.files.get(`${STORE_BASE}/catalog.json`)).toBeDefined()
    // 第二实例：健康快照 → 直接恢复，不再列举
    const second = new VaultIndexService(first.scan, first.storage, {
      storageRoot: 'C:/store', isWindowsHost: IS_WIN,
    })
    await second.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    const callsAfterRestore = first.scan.listAllCalls
    expect(second.maintenanceInfo().roots[0]!.catalogFileCount).toBe(2)
    // 第三实例：损坏 catalog.json → 重建（重新列举）
    first.storage.files.set(`${STORE_BASE}/catalog.json`, '{corrupted')
    const third = new VaultIndexService(first.scan, first.storage, {
      storageRoot: 'C:/store', isWindowsHost: IS_WIN,
    })
    await third.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    expect(first.scan.listAllCalls).toBeGreaterThan(callsAfterRestore)
    expect(third.maintenanceInfo().roots[0]!.catalogFileCount).toBe(2)
    expect(candidatesOf(third.queryWikilinkFileCandidates('C:/vault/a.md', '配图')).total).toBe(1)
  })

  it.each([
    { label: '同一根实例', readdRoot: false, failOldWrite: false },
    { label: '移除再加回同一根', readdRoot: true, failOldWrite: false },
    { label: '旧清单写入失败', readdRoot: false, failOldWrite: true },
  ])('旧清单迟写不阻塞新候选，重开仍恢复新清单（$label）', async ({ readdRoot, failOldWrite }) => {
    const root = { fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }
    const other = { fsPath: 'C:/second', uri: 'file:///c%3A/second' }
    const anchor = 'C:/vault/a.md'
    const late = 'C:/vault/data/late.md'
    const fs = makeFs({ [anchor]: '# A\n' })
    const { service, scan, storage } = makeService(fs)
    await service.initialize([root])

    const oldWriteStarted = makeGate4Test()
    const allowOldWrite = makeGate4Test()
    const writeFile = storage.writeFile.bind(storage)
    let holdOldWrite = true
    storage.writeFile = async (path, content) => {
      if (holdOldWrite && path === `${STORE_BASE}/catalog.json`) {
        holdOldWrite = false
        oldWriteStarted.resolve()
        await allowOldWrite.promise // 卡在实际发布前，不是写完后延迟返回
        if (failOldWrite) throw new Error('旧写入失败')
      }
      await writeFile(path, content)
    }
    const oldScan = service.setRoots([root, other])
    await oldWriteStarted.promise

    if (readdRoot) await service.setRoots([other])
    fs.files.set(late, '# Late\n')
    fs.stats.set(late, { mtimeMs: 2_000, size: 7 })
    const newScan = service.setRoots(readdRoot ? [other, root] : [root])
    const warn = failOldWrite ? vi.spyOn(console, 'warn').mockImplementation(() => {}) : undefined
    try {
      await vi.advanceTimersByTimeAsync(0)
      expect(service.shortnameLookup(anchor, 'late.md')?.candidates).toEqual([late])
      const recent = 'C:/vault/data/recent.png'
      fs.files.set(recent, 'png')
      fs.stats.set(recent, { mtimeMs: 3_000, size: 3 })
      scan.emit(recent)
      await vi.advanceTimersByTimeAsync(1_000)
      // 旧盘写仍未放行，已到达的 watcher 事件也必须进入当前候选。
      expect(candidatesOf(service.queryWikilinkFileCandidates(anchor, 'recent')).items.map((item) => item.relPath))
        .toEqual(['data/recent.png'])
    } finally {
      allowOldWrite.resolve()
      await Promise.all([oldScan, newScan])
      service.dispose()
      warn?.mockRestore()
    }

    const scanOnReopen = scanPortOf(fs)
    const allowVerify = makeGate4Test()
    const listMarkdownFiles = scanOnReopen.listMarkdownFiles.bind(scanOnReopen)
    scanOnReopen.listMarkdownFiles = async (path) => {
      await allowVerify.promise // 只观察恢复结果，不让启动核验先把盘面修回来
      return listMarkdownFiles(path)
    }
    const reopened = new VaultIndexService(scanOnReopen, storage, { storageRoot: 'C:/store', isWindowsHost: IS_WIN })
    try {
      await reopened.initialize([root])
      expect(reopened.shortnameLookup(anchor, 'late.md')).toEqual({ candidates: [late], complete: true })
    } finally {
      reopened.dispose()
      allowVerify.resolve()
    }
  })

  it('移除并加回根后，旧实例迟到的文件事件不能提交清单', async () => {
    const root = { fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }
    const other = { fsPath: 'C:/second', uri: 'file:///c%3A/second' }
    const picture = 'C:/vault/picture.png'
    const late = 'C:/vault/data/late.md'
    const fs = makeFs({ 'C:/vault/a.md': '# A\n', [picture]: 'png' })
    const { service, scan, storage } = makeService(fs)
    await service.initialize([root])

    const oldStatStarted = makeGate4Test()
    const allowOldStat = makeGate4Test()
    const statFile = scan.statFile.bind(scan)
    let holdOldStat = true
    scan.statFile = async (path) => {
      const stat = await statFile(path)
      if (holdOldStat && path === picture) {
        holdOldStat = false
        oldStatStarted.resolve()
        await allowOldStat.promise
      }
      return stat
    }
    fs.stats.set(picture, { mtimeMs: 2_000, size: 3 })
    scan.emit(picture)
    await vi.advanceTimersByTimeAsync(1_000)
    await oldStatStarted.promise

    try {
      await service.setRoots([other])
      fs.files.set(late, '# Late\n')
      fs.stats.set(late, { mtimeMs: 3_000, size: 7 })
      await service.setRoots([root])
      await vi.advanceTimersByTimeAsync(2_000)
      const path = `${STORE_BASE}/catalog.json`
      const current = storage.files.get(path)
      expect(current).toContain('data/late.md')

      allowOldStat.resolve()
      await vi.advanceTimersByTimeAsync(2_000)
      expect(storage.files.get(path)).toBe(current)
    } finally {
      allowOldStat.resolve()
      service.dispose()
    }
  })

  it('watcher 事件维护：非 md 文件创建/删除更新清单并递增清单代次；不可访问不冒充删除', async () => {
    const fs = makeFs({ 'C:/vault/a.md': '# A\n' })
    const { service, scan } = makeService(fs)
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    const gen0 = candidatesOf(service.queryWikilinkFileCandidates('C:/vault/a.md', '')).catalogGen
    // 创建：新 png 落盘 + 事件
    fs.files.set('C:/vault/新图.png', 'png')
    fs.stats.set('C:/vault/新图.png', { mtimeMs: 5_000, size: 3 })
    scan.emit('C:/vault/新图.png')
    await vi.advanceTimersByTimeAsync(1_000)
    expect(service.maintenanceInfo().roots[0]!.catalogFileCount).toBe(2)
    const afterCreate = candidatesOf(service.queryWikilinkFileCandidates('C:/vault/a.md', '新图'))
    expect(afterCreate.items[0]!.mtimeMs).toBe(5_000)
    expect(afterCreate.catalogGen).toBeGreaterThan(gen0)
    // 不可访问（SSH 断连）：条目保留
    scan.inaccessible.add('C:/vault/新图.png')
    scan.emit('C:/vault/新图.png')
    await vi.advanceTimersByTimeAsync(1_000)
    expect(service.maintenanceInfo().roots[0]!.catalogFileCount).toBe(2)
    // 删除（missing 正证据）：条目移除
    scan.inaccessible.delete('C:/vault/新图.png')
    fs.files.delete('C:/vault/新图.png')
    fs.stats.delete('C:/vault/新图.png')
    scan.emit('C:/vault/新图.png')
    await vi.advanceTimersByTimeAsync(1_000)
    expect(service.maintenanceInfo().roots[0]!.catalogFileCount).toBe(1)
    expect(candidatesOf(service.queryWikilinkFileCandidates('C:/vault/a.md', '新图')).total).toBe(0)
  })

  it('md 保存路径与 rename 批刷新同步维护清单条目', async () => {
    const fs = makeFs({
      'C:/vault/a.md': '# A\n\n![[配图.png]]\n',
      'C:/vault/配图.png': 'png',
      'C:/vault/未引用图.png': 'png',
    })
    fs.stats.set('C:/vault/a.md', { mtimeMs: 100, size: 10 })
    const { service } = makeService(fs)
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    // md 保存（mtime 更新）：清单条目跟随磁盘 stat
    fs.stats.set('C:/vault/a.md', { mtimeMs: 200, size: 14 })
    fs.files.set('C:/vault/a.md', '# A\n\n![[配图.png]]\n更多\n')
    await service.documentSaved('C:/vault/a.md')
    await vi.advanceTimersByTimeAsync(2_000)
    expect(candidatesOf(service.queryWikilinkFileCandidates('C:/vault/a.md', 'a.md')).items[0]!.mtimeMs).toBe(200)
    // rename：旧路径退场、新路径登记（含未被引用附件）
    fs.files.delete('C:/vault/未引用图.png')
    fs.stats.delete('C:/vault/未引用图.png')
    fs.files.set('C:/vault/改名图.png', 'png')
    fs.stats.set('C:/vault/改名图.png', { mtimeMs: 300, size: 3 })
    await service.refreshRenamedBatch([{ oldFsPath: 'C:/vault/未引用图.png', newFsPath: 'C:/vault/改名图.png' }])
    const hit = candidatesOf(service.queryWikilinkFileCandidates('C:/vault/a.md', '图'))
    expect(hit.items.map((i) => i.name).sort()).toEqual(['改名图.png', '配图.png'])
  })

  it('周期核验：外部增删（无事件漂移）由清单核验兜底；失败目录下不移除、清单标记不完整', async () => {
    const fs = makeFs({
      'C:/vault/a.md': '# A\n',
      'C:/vault/sub/漂移.png': 'png',
      'C:/vault/外部删.txt': 'txt',
    })
    const { service, scan } = makeService(fs)
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    expect(service.maintenanceInfo().roots[0]!.catalogFileCount).toBe(3)
    // 外部新增（无事件）+ 外部删除（无事件）
    fs.files.set('C:/vault/漂入.pdf', 'pdf')
    fs.stats.set('C:/vault/漂入.pdf', { mtimeMs: 1, size: 1 })
    fs.files.delete('C:/vault/外部删.txt')
    fs.stats.delete('C:/vault/外部删.txt')
    await service.verifyNow()
    const info = service.maintenanceInfo().roots[0]!
    expect(info.catalogFileCount).toBe(3) // +漂入.pdf -外部删.txt
    expect(info.catalogComplete).toBe(true)
    // 子目录不可访问：其下文件不被移除；complete=false（部分就绪不冒充完整）
    scan.inaccessibleDirs.add('C:/vault/sub')
    await service.verifyNow()
    const partial = service.maintenanceInfo().roots[0]!
    expect(partial.catalogComplete).toBe(false)
    expect(candidatesOf(service.queryWikilinkFileCandidates('C:/vault/a.md', '漂移')).total).toBe(1)
    expect(candidatesOf(service.queryWikilinkFileCandidates('C:/vault/a.md', '')).updating).toBe(true)
  })

  it('代次守卫：取消（epoch 递增）后旧清单枚举不得发布', async () => {
    const fs = makeFs({ 'C:/vault/a.md': '# A\n', 'C:/vault/旧图.png': 'png' })
    const { service, scan } = makeService(fs)
    // 挂起首轮枚举：listAllFiles 返回手动受控 promise
    let release!: (v: { files: string[]; failedDirs: string[] }) => void
    const original = scan.listAllFiles.bind(scan)
    scan.listAllFiles = async () => await new Promise((resolve) => { release = resolve }) as { files: string[]; failedDirs: string[] }
    const init = service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    await vi.advanceTimersByTimeAsync(0) // 推进至 listAllFiles 挂起点
    scan.listAllFiles = original
    service.cancelMaintenance() // 旧枚举在途时取消
    release({ files: ['C:/vault/旧图.png'], failedDirs: [] })
    await init
    expect(service.maintenanceInfo().roots[0]!.catalogFileCount).toBe(0) // 旧枚举未发布
    // 重触发（排除重算同路径）后正常建立
    await service.setExcludePatterns([])
    expect(service.maintenanceInfo().roots[0]!.catalogFileCount).toBe(2)
  })

  it('清单未就绪回退：构建中退回现有索引 Markdown/附件候选并明确 updating；部分结果不冒充完整空结果', async () => {
    const fs = makeFs({
      'C:/vault/a.md': '# A\n\n![[被引图.png]]\n',
      'C:/vault/被引图.png': 'png',
      'C:/vault/未引图.png': 'png',
    })
    const { service, scan } = makeService(fs)
    let release!: (v: { files: string[]; failedDirs: string[] }) => void
    scan.listAllFiles = async () => await new Promise((resolve) => { release = resolve }) as { files: string[]; failedDirs: string[] }
    const init = service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    await vi.advanceTimersByTimeAsync(0) // 推进：md 索引建完、清单挂起
    // 引用索引（md）已就绪、清单仍在构建：可用项继续候选 + updating 标注
    const during = candidatesOf(service.queryWikilinkFileCandidates('C:/vault/a.md', ''))
    expect(during.updating).toBe(true)
    expect(during.items.map((i) => i.name).sort()).toEqual(['a.md', '被引图.png'])
    release({ files: [], failedDirs: [] })
    await init
  })

  it('分页与总量：offset 越过首屏继续取页，total 为命中总数', async () => {
    const files: Record<string, string> = { 'C:/vault/a.md': '# A\n' }
    for (let i = 0; i < 8; i++) {
      files[`C:/vault/分页图${i}.png`] = 'png'
    }
    const { service } = makeService(makeFs(files))
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    const page1 = candidatesOf(service.queryWikilinkFileCandidates('C:/vault/a.md', '分页图', 0, 3))
    const page2 = candidatesOf(service.queryWikilinkFileCandidates('C:/vault/a.md', '分页图', 3, 3))
    const page3 = candidatesOf(service.queryWikilinkFileCandidates('C:/vault/a.md', '分页图', 6, 3))
    expect(page1.total).toBe(8)
    expect(page1.items).toHaveLength(3)
    expect(page2.items).toHaveLength(3)
    expect(page3.items).toHaveLength(2)
    const all = [...page1.items, ...page2.items, ...page3.items].map((i) => i.relPath)
    expect(new Set(all).size).toBe(8) // 无重复无遗漏
  })

  it('未保存编辑不冒充磁盘修改时间：applyUnsaved 后候选 mtime 仍为磁盘 stat', async () => {
    const fs = makeFs({ 'C:/vault/a.md': '# A\n', 'C:/vault/b.md': '# B\n' })
    fs.stats.set('C:/vault/b.md', { mtimeMs: 4_000, size: 5 })
    const { service } = makeService(fs)
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    service.applyUnsaved('C:/vault/b.md', 7, '# B 改\n')
    await vi.advanceTimersByTimeAsync(1_000)
    const hit = candidatesOf(service.queryWikilinkFileCandidates('C:/vault/a.md', 'b.md'))
    expect(hit.items[0]!.mtimeMs).toBe(4_000) // 磁盘 mtime，未保存内容不参与
  })

  it('清单就绪与引用关系就绪分别标记：清单完成不改变 rename not-ready 语义', async () => {
    const fs = makeFs({ 'C:/vault/a.md': '# A\n', 'C:/vault/x.png': 'png' })
    let release!: (v: { files: string[]; failedDirs: string[] }) => void
    const { service, scan } = makeService(fs)
    scan.readFileText = async () => await new Promise<string | null>(() => {}) // md 正文读取挂起 → 引用索引未就绪
    scan.listAllFiles = async () => await new Promise((resolve) => { release = resolve }) as { files: string[]; failedDirs: string[] }
    const init = service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    await vi.advanceTimersByTimeAsync(0) // 推进至 listAllFiles 挂起点
    release({ files: ['C:/vault/a.md', 'C:/vault/x.png'], failedDirs: [] }) // 清单先行完成
    await vi.advanceTimersByTimeAsync(1_000)
    // 清单已发布（count=2）而引用关系未就绪：rename 候选仍 not-ready（不因名称枚举完成放行）
    expect(service.maintenanceInfo().roots[0]!.catalogFileCount).toBe(2)
    expect(service.renameCandidatesOf('C:/vault/a.md').status).toBe('not-ready')
    void init
  })
})

// ---- code-review 修复批次：F5/F6/F10/F14/F15（候选语法往返与分页、空查询
// 口径、核验零变化、扫描窗口直写） ----

describe('VaultIndexService：code-review 修复（F5/F6/F10/F14/F15）', () => {
  it('F5+F6：文件名含语法字符的候选写回即损坏——不入列表且不占页位（补位）', async () => {
    // POSIX 形态病态名在桩文件系统合法登记；mtime 控制排序（a|b.md 最前）
    const fs = makeFs({
      'C:/vault/a.md': '# A\n',
      'C:/vault/a|b.md': '# 病态\n',
      'C:/vault/c1.md': '# C1\n',
      'C:/vault/c2.md': '# C2\n',
    })
    fs.stats.set('C:/vault/a|b.md', { mtimeMs: 20_000, size: 5 })
    fs.stats.set('C:/vault/c1.md', { mtimeMs: 5_000, size: 4 })
    fs.stats.set('C:/vault/c2.md', { mtimeMs: 4_000, size: 4 })
    fs.stats.set('C:/vault/a.md', { mtimeMs: 3_000, size: 4 })
    const { service } = makeService(fs)
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    // 病态占位补位：首页（limit 1）跳过 a|b.md 投递 c1.md
    const page1 = candidatesOf(service.queryWikilinkFileCandidates('C:/vault/a.md', '', 0, 1))
    expect(page1.items.map((i) => i.relPath)).toEqual(['c1.md'])
    // 续页 offset=1（已投递数）：投递 c2（旧实现的排名偏移会重复投递 c1）
    const page2 = candidatesOf(service.queryWikilinkFileCandidates('C:/vault/a.md', '', 1, 1))
    expect(page2.items.map((i) => i.relPath)).toEqual(['c2.md'])
    // 病态全局不可达：无论怎么翻页都选不到（候选侧静默排除，不产出损坏引用）
    const full = candidatesOf(service.queryWikilinkFileCandidates('C:/vault/a.md', '', 0, 50))
    expect(full.items.map((i) => i.relPath)).toEqual(['c1.md', 'c2.md', 'a.md'])
  })

  it('F6：尾部病态——items.length < limit 即穷尽信号（webview 终态判据的宿主侧语义）', async () => {
    const fs = makeFs({
      'C:/vault/a.md': '# A\n',
      'C:/vault/c1.md': '# C1\n',
      'C:/vault/z|尾病.md': '# 病态\n',
    })
    fs.stats.set('C:/vault/c1.md', { mtimeMs: 5_000, size: 4 })
    fs.stats.set('C:/vault/z|尾病.md', { mtimeMs: 1_000, size: 4 })
    fs.stats.set('C:/vault/a.md', { mtimeMs: 3_000, size: 4 })
    const { service } = makeService(fs)
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    const r = candidatesOf(service.queryWikilinkFileCandidates('C:/vault/a.md', '', 0, 3))
    expect(r.items).toHaveLength(2) // 3 < limit=3 的窗口内只投递 2 个（穷尽）
    expect(r.items.map((i) => i.relPath)).toEqual(['c1.md', 'a.md'])
  })

  it('F10：全符号查询（单 *）与评分侧同源判空——按空查询口径只列常用资源', async () => {
    const fs = makeFs({
      'C:/vault/a.md': '# A\n',
      'C:/vault/图.png': 'png',
      'C:/vault/cache.pyc': 'pyc',
    })
    fs.stats.set('C:/vault/图.png', { mtimeMs: 2_000, size: 3 })
    fs.stats.set('C:/vault/cache.pyc', { mtimeMs: 9_000, size: 99 })
    fs.stats.set('C:/vault/a.md', { mtimeMs: 1_000, size: 4 })
    const { service } = makeService(fs)
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    // 单 `*`：prepare 的 normalized 为空（通配符剥除）——空查询口径只列
    // 常用资源（旧 trim 口径会把 other 类 cache.pyc 混入首位）
    const r = candidatesOf(service.queryWikilinkFileCandidates('C:/vault/a.md', '*'))
    expect(r.items.map((i) => i.relPath)).toEqual(['图.png', 'a.md'])
    expect(r.total).toBe(2)
  })

  it('F14：verifyNow 零变化不触发任何提交写盘（不为周期核验空转全模型序列化）', async () => {
    const fs = makeFs({ 'C:/vault/a.md': '# A\n\n见 [[b]]。\n', 'C:/vault/b.md': '# B\n' })
    const { service, storage } = makeService(fs)
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    await vi.advanceTimersByTimeAsync(2_000) // 初始快照/清单提交落定
    const writesBefore = storage.writes.length
    await service.verifyNow()
    await vi.advanceTimersByTimeAsync(2_000) // 若误排提交，防抖定时器在此落盘
    expect(storage.writes.length).toBe(writesBefore) // 零变化 → 零写入
    // 确有变化时行为不变：磁盘新增文件 → 清单 diff 非空 → 提交发生
    fs.files.set('C:/vault/新图.png', 'png')
    fs.stats.set('C:/vault/新图.png', { mtimeMs: 7_000, size: 3 })
    await service.verifyNow()
    await vi.advanceTimersByTimeAsync(2_000)
    expect(storage.writes.length).toBeGreaterThan(writesBefore)
    expect(candidatesOf(service.queryWikilinkFileCandidates('C:/vault/a.md', '新图')).items)
      .toHaveLength(1)
  })

  it('F15：清单枚举窗口内 verifyRoot 的直写转 pending 重放——不被完成时的整体覆盖吞掉', async () => {
    const fs = makeFs({ 'C:/vault/a.md': '# A\n', 'C:/vault/x.png': 'png' })
    const { service, scan } = makeService(fs)
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    // 受控挂起：setExcludePatterns 触发重扫（fullScan → scanCatalog），
    // scanCatalog 的逐文件 stat 挂在 gate 上（模拟大目录扫描窗口）
    const gate = makeGate4Test()
    const originalStat = scan.statFile.bind(scan)
    let armed = true
    scan.statFile = (async (p: string) => {
      if (armed && p.endsWith('a.md')) {
        armed = false
        await gate.promise
      }
      return originalStat(p)
    }) as typeof scan.statFile
    const reapply = service.setExcludePatterns(['**/.git/**', '**/node_modules/**'])
    await vi.advanceTimersByTimeAsync(0) // 推进至 scanCatalog 的 stat 挂起点
    // 窗口内：新文件落盘（无 watcher 事件），verifyRoot 直写通道到达
    //（verifyRoot 不检查 catalogScanning——F15 场景本体）
    fs.files.set('C:/vault/窗口直写.png', 'png')
    fs.stats.set('C:/vault/窗口直写.png', { mtimeMs: 8_000, size: 3 })
    await service.verifyNow()
    // 放行重扫：scanCatalog 收尾整体覆盖（旧枚举不含新文件）+ pending 重放
    gate.resolve()
    await reapply
    await vi.advanceTimersByTimeAsync(1_000)
    const r = candidatesOf(service.queryWikilinkFileCandidates('C:/vault/a.md', '窗口直写'))
    expect(r.items).toHaveLength(1) // 旧实现：直写被覆盖吞掉，候选查不到
    expect(r.items[0]!.relPath).toBe('窗口直写.png')
  })
})

/** 手动放行闸门（F15 用例） */
function makeGate4Test(): { promise: Promise<void>; resolve(): void } {
  let resolve!: () => void
  const promise = new Promise<void>((r) => {
    resolve = r
  })
  return { promise, resolve }
}

describe('VaultIndexService：F15 回归（CI s3 T02/#198 扫描窗口重放）', () => {
  it('扫描窗口内 watcher 事件经 pending 重放真正入清单且收敛（不死循环）', async () => {
    let notify: ((p: string | null) => void) | undefined
    const fs = makeFs({ 'C:/vault/a.md': '# A\n', 'C:/vault/x.png': 'png' })
    const scan = scanPortOf(fs)
    scan.watchRoot = (_r, onEvent) => { notify = onEvent; return () => {} }
    const service = new VaultIndexService(scan, storagePortOf(), { storageRoot: 'C:/store', isWindowsHost: IS_WIN })
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    // 重扫：statFile 挂 gate 模拟大目录扫描窗口（catalogScanning=true 期间）
    const gate = makeGate4Test()
    const originalStat = scan.statFile.bind(scan)
    let armed = true
    // armed 目标选非 md（x.png）：fullScan 只 stat md，重扫的 scanCatalog 才
    // 会 stat 它——gate 精确挂在 catalogScanning=true 的窗口内
    scan.statFile = (async (p: string) => {
      if (armed && p.endsWith('x.png')) {
        armed = false
        await gate.promise
      }
      return originalStat(p)
    }) as typeof scan.statFile
    const reapply = service.setExcludePatterns(['**/.git/**', '**/node_modules/**'])
    await vi.advanceTimersByTimeAsync(50) // 链推进至 scanCatalog 挂 gate（scanning=true）
    // 窗口内注册去抖：到期必落在 scanCatalog 挂起中
    fs.files.set('C:/vault/事件图.png', 'png')
    fs.stats.set('C:/vault/事件图.png', { mtimeMs: 9_000, size: 3 })
    notify!('C:/vault/事件图.png')
    await vi.advanceTimersByTimeAsync(1_000) // 去抖到期 → pending（scanning=true）
    // 放行：整体覆盖 + pending 重放——若重放登记被 applyCatalogUpsert 的
    // F15 拦截回填 pending，重放循环永不收敛（reapply 永挂，用例超时红）
    gate.resolve()
    await reapply
    await vi.advanceTimersByTimeAsync(1_000)
    const r = candidatesOf(service.queryWikilinkFileCandidates('C:/vault/a.md', '事件图'))
    expect(r.items).toHaveLength(1)
    expect(r.items[0]!.relPath).toBe('事件图.png')
  })
})

it('扫描端口：Directory | SymbolicLink 仍是目录；补扫不跟随 junction，工作区根仍可经链接访问', async () => {
  const { mkdtemp, mkdir, symlink, rm } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const base = await mkdtemp(join(tmpdir(), 'vsidian-watcher-'))
  const link = join(base, 'link')
  const readDirectory = vi.fn(async () => [['a.md', 1]])
  vi.doMock('vscode', () => ({
    FileType: { Directory: 2, File: 1, SymbolicLink: 64 },
    Uri: { file: (fsPath: string) => ({ fsPath }), joinPath: (dir: { fsPath: string }, name: string) => ({ fsPath: join(dir.fsPath, name) }) },
    workspace: { fs: { stat: async () => ({ type: 2 | 64, mtime: 1, size: 0 }), readDirectory } },
  }))
  try {
    vi.useRealTimers()
    await mkdir(join(base, 'real'))
    await symlink(join(base, 'real'), link, 'junction')
    const { createScanPort } = await import('../../src/host/vaultIndexWiring')
    const scan = createScanPort()
    expect((await scan.statFile(link))?.type).toBe('dir')
    expect(await scan.listAllFiles(link, { checkRootSymlink: true })).toEqual({ files: [], failedDirs: [] })
    expect(readDirectory).not.toHaveBeenCalled()
    expect((await scan.listAllFiles(link)).files).toEqual([join(link, 'a.md')])
  } finally {
    vi.doUnmock('vscode')
    await rm(base, { recursive: true, force: true })
  }
})

describe('VaultIndexService：新目录 watcher 补扫（#684 条目 39）', () => {
  const root = { fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }
  const second = { fsPath: 'C:/second', uri: 'file:///c%3A/second' }
  const dir = 'C:/vault/data'
  const target = dir + '/r4-target.md'
  const source = 'C:/vault/notes/r4-source.md'

  function put(fs: FakeFs, file: string, text = '# 新文件') {
    fs.files.set(file, text)
    fs.stats.set(file, { mtimeMs: 2_000, size: text.length })
  }

  function expectLinked(service: VaultIndexService) {
    expect(service.indexedFilesUnder(dir)?.map(normalizeSeparators)).toContain(target)
    expect(service.shortnameLookup(source, 'r4-target.md')?.candidates).toEqual([target])
    expect(service.resolvedOutlinkTargetsOf(source)).toEqual([target])
    expect(service.renameCandidatesOf(target).incoming.map((e) => normalizeSeparators(e.fsPath))).toEqual([source])
  }

  describe('vsidianPR887-003：.md 后缀目录', () => {
    const box = 'C:/vault/newbox.md'
    const doc = box + '/target.md'
    const pic = box + '/pic.png'

    it('仅目录 create 即补全正文、短名边和附件，不把目录当作读失败的文档', async () => {
      const { service, scan, fs } = makeService(makeFs({ [source]: '[[target]]' }))
      await service.initialize([root])
      const events: VaultTargetChangeEvent[] = []
      service.onTargetChange((e) => events.push(e))
      put(fs, doc)
      put(fs, pic)
      scan.emit(box, 'create')
      await vi.advanceTimersByTimeAsync(1000)

      expect(service.indexedFilesUnder(box)?.map(normalizeSeparators)).toEqual([doc])
      expect(service.shortnameLookup(source, 'target.md')?.candidates).toEqual([doc])
      expect(service.resolvedOutlinkTargetsOf(source)).toEqual([doc])
      expect(service.catalogHasFile(pic)).toBe(true)
      expect(service.catalogHasFile(box)).toBe(false)
      expect(service.maintenanceInfo().roots[0]).toMatchObject({ fileCount: 2, catalogFileCount: 3 })
      expect(events.filter((e) => e.status === 'stale')).toEqual([])
    })

    it('存量目录 change 和排除子树 create 不列举、不发 stale', async () => {
      const { service, scan, fs } = makeService(makeFs({ [doc]: '# 已有' }), { excludePatterns: ['ignored.md/**'] })
      await service.initialize([root])
      const calls = scan.listAllCalls
      const stale: string[] = []
      service.onTargetChange((e) => { if (e.status === 'stale') stale.push(e.relPath) })
      put(fs, 'C:/vault/ignored.md/other.md')
      scan.emit(box, 'change')
      scan.emit('C:/vault/ignored.md', 'create')
      await vi.advanceTimersByTimeAsync(1000)
      expect(scan.listAllCalls).toBe(calls)
      expect(service.maintenanceInfo().roots[0]).toMatchObject({ fileCount: 1, catalogFileCount: 1 })
      expect(stale).toEqual([])
    })

    it('同名文件被目录替换，移除旧文件、旧短名边并补扫子树', async () => {
      const { service, scan, fs } = makeService(makeFs({ [box]: '旧文件', [source]: '[[newbox]]' }))
      await service.initialize([root])
      expect(service.resolvedOutlinkTargetsOf(source)).toEqual([box])
      const events: string[] = []
      service.onTargetChange((e) => { if (e.relPath === 'newbox.md') events.push(e.status) })
      fs.files.delete(box)
      fs.stats.delete(box)
      scan.emit(box, 'delete')
      put(fs, doc)
      scan.emit(box, 'create')
      await vi.advanceTimersByTimeAsync(1000)
      expect(events).toEqual(['deleted'])
      expect(service.catalogHasFile(box)).toBe(false)
      expect(service.resolvedOutlinkTargetsOf(source)).toEqual([])
      expect(service.indexedFilesUnder(box)?.map(normalizeSeparators)).toEqual([doc])
      expect(service.maintenanceInfo().roots[0]).toMatchObject({ fileCount: 2, catalogFileCount: 2 })

      // 同目录仍有旧链接时，重建也不能把 newbox.md 作为引用附件重新登记。
      put(fs, 'C:/vault/ref.md', '[[newbox.md]]')
      await service.rebuildAll()
      expect(service.indexedFilesUnder(root.fsPath)?.map(normalizeSeparators)).not.toContain(box)
    })

    it('替换事件溢出降级时，核验能区分同名目录和仍然在场的文件', async () => {
      const fs = makeFs({ [box]: '旧文件' })
      const scan = scanPortOf(fs)
      const service = new VaultIndexService(scan, storagePortOf(), {
        storageRoot: 'C:/store', isWindowsHost: IS_WIN, rescanQueueCapacity: 0,
      })
      await service.initialize([root])
      fs.files.delete(box)
      fs.stats.delete(box)
      put(fs, doc)
      scan.emit(box, 'create')
      await vi.advanceTimersByTimeAsync(1000)
      expect(service.indexedFilesUnder(root.fsPath)?.map(normalizeSeparators)).toEqual([doc])
      expect(service.catalogHasFile(box)).toBe(false)
    })

    it.each(['消费', '溢出'])('去抖与排队保留 create，%s 后的 change 不继承创建语义', async (mode) => {
      const fs = makeFs({ [pic]: '已登记' })
      const scan = scanPortOf(fs)
      const service = new VaultIndexService(scan, storagePortOf(), {
        storageRoot: 'C:/store', isWindowsHost: IS_WIN, rescanQueueCapacity: 1,
      })
      await service.initialize([root])
      const list = vi.spyOn(scan, 'listAllFiles')
      const gate = makeGate4Test()
      const access = scan.accessOf.bind(scan)
      scan.accessOf = async (p) => {
        if (p.endsWith('busy.md')) await gate.promise
        return access(p)
      }
      scan.emit('C:/vault/busy.md', 'change')
      await vi.advanceTimersByTimeAsync(1000)
      put(fs, doc)
      scan.emit(box, 'create')
      scan.emit(box, 'change')
      await vi.advanceTimersByTimeAsync(1000)
      scan.emit(box, 'change')
      await vi.advanceTimersByTimeAsync(1000)
      expect(service.maintenanceInfo().roots[0]?.queued).toBe(1)
      if (mode === '溢出') {
        scan.emit('C:/vault/overflow.md', 'create')
        await vi.advanceTimersByTimeAsync(1000)
        expect(service.maintenanceInfo().roots[0]?.queued).toBe(0)
      }
      gate.resolve()
      await vi.advanceTimersByTimeAsync(1)
      expect(service.indexedFilesUnder(box)?.map(normalizeSeparators)).toEqual([doc])
      scan.emit(box, 'change')
      await vi.advanceTimersByTimeAsync(1000)
      // 正常消费仅补扫子目录；队满则只走一次根核验。
      expect(list.mock.calls.map(([p]) => p)).toEqual([mode === '溢出' ? root.fsPath : box])
    })

    it.each([pic, box])('清单快照已有 %s，窗口内的 create 重放后只保留子文件', async (existing) => {
      const { service, scan, fs } = makeService(makeFs({ [existing]: '已登记' }))
      await service.initialize([root, second])
      const captured = makeGate4Test()
      const release = makeGate4Test()
      const list = scan.listAllFiles.bind(scan)
      scan.listAllFiles = async (path, opts) => {
        const snapshot = await list(path, opts)
        if (path === root.fsPath) {
          captured.resolve()
          await release.promise
        }
        return snapshot
      }
      const removing = service.setRoots([root])
      await captured.promise
      if (existing === box) {
        fs.files.delete(box)
        fs.stats.delete(box)
        put(fs, pic)
      }
      put(fs, doc)
      scan.emit(box, 'create')
      await vi.advanceTimersByTimeAsync(1000)
      expect(service.indexedFilesUnder(box)).toEqual([])
      release.resolve()
      await removing
      await vi.advanceTimersByTimeAsync(1)
      expect(service.indexedFilesUnder(box)?.map(normalizeSeparators)).toEqual([doc])
      expect(service.catalogHasFile(box)).toBe(false)
      expect(service.maintenanceInfo().roots[0]).toMatchObject({ fileCount: 1, catalogFileCount: 2 })
    })

    it('普通 .md 文件仍只去抖重扫一次，不预探测类型', async () => {
      const { service, scan, fs } = makeService(makeFs())
      await service.initialize([root])
      const stat = vi.spyOn(scan, 'statFile')
      const read = vi.spyOn(scan, 'readFileText')
      const access = vi.spyOn(scan, 'accessOf')
      put(fs, box)
      scan.emit(box, 'create')
      scan.emit(box, 'change')
      await vi.advanceTimersByTimeAsync(1000)
      expect(stat).toHaveBeenCalledTimes(1)
      expect(read).toHaveBeenCalledTimes(1)
      expect(access).toHaveBeenCalledTimes(1)
      expect(service.maintenanceInfo().roots[0]).toMatchObject({ fileCount: 1, catalogFileCount: 1 })
    })
  })

  it.each(['create', 'change', undefined] as const)('只收到未知目录事件 %s，既有短名出链与 rename 入链接通', async (kind) => {
    const { service, scan, fs } = makeService(makeFs({ [source]: '见 [[r4-target]]。' }))
    await service.initialize([root])
    expect(service.resolvedOutlinkTargetsOf(source)).toEqual([])
    put(fs, target)
    const list = vi.spyOn(scan, 'listAllFiles')
    scan.emit(dir, kind)
    await vi.advanceTimersByTimeAsync(1000)
    expectLinked(service)
    expect(list).toHaveBeenCalledWith(dir, expect.objectContaining({ checkRootSymlink: true }))
  })

  it('只补本目录本根的未排除后代，目录不入清单，已登记文件不重读', async () => {
    const existing = dir + '/old.md'
    const nested = { fsPath: dir + '/nested', uri: root.uri + '/data/nested' }
    const { service, scan, fs } = makeService(makeFs({ [existing]: '# 原有' }), {
      excludePatterns: ['data/skip/**', '**/*.tmp'],
    })
    await service.initialize([root, nested])
    for (const file of [target, dir + '/sub/a.md', dir + '/sub/a.png', dir + '/other', dir + '/sub/b.tmp',
      dir + '/skip/hide.md', dir + '/nested/x.md', 'C:/vault/database/wrong.md']) {
      put(fs, file)
    }
    const list = scan.listAllFiles.bind(scan)
    scan.listAllFiles = async (path, options) => {
      const result = await list(path, options)
      // 端口乱入相邻目录，且列举到 stat 之间文件变成目录。
      result.files.push('C:/vault/database/wrong.md', dir + '/sub')
      return result
    }
    const read = vi.spyOn(scan, 'readFileText')
    scan.emit(dir, 'create')
    scan.emit(dir, 'change')
    await vi.advanceTimersByTimeAsync(1000)
    expect(read.mock.calls.map(([p]) => normalizeSeparators(p)).sort()).toEqual([target, dir + '/sub/a.md'])
    expect(service.maintenanceInfo().roots.map((r) => r.catalogFileCount)).toEqual([5, 0])
    expect(service.catalogHasFile(dir + '/sub/a.png')).toBe(true)
    expect(service.catalogHasFile(dir + '/other')).toBe(true)
    expect(service.catalogHasFile(dir)).toBe(false)
    expect(service.catalogHasFile(dir + '/sub')).toBe(false)
  })

  it('已知目录 change、排除子树、delete 均不列举', async () => {
    const { service, scan, fs } = makeService(makeFs({ [target]: '# 已知' }), { excludePatterns: ['hidden/**'] })
    await service.initialize([root])
    const calls = scan.listAllCalls
    put(fs, 'C:/vault/hidden/x.md')
    put(fs, 'C:/vault/gone/y.md')
    scan.emit(dir, 'change')
    scan.emit('C:/vault/hidden', 'create')
    scan.emit('C:/vault/gone', 'delete')
    await vi.advanceTimersByTimeAsync(1000)
    expect(scan.listAllCalls).toBe(calls)
    expect(service.maintenanceInfo().roots[0]).toMatchObject({ fileCount: 1, catalogFileCount: 1 })
  })

  it('setRoots 清单快照已含同前缀附件，窗口内 create 与后续 change 分别去抖后仍按创建重放', async () => {
    const { service, scan, fs } = makeService(makeFs({ [source]: '[[r4-target]]', [dir + '/old.png']: 'png' }))
    await service.initialize([root, second])
    const list = scan.listAllFiles.bind(scan)
    const gate = makeGate4Test()
    const captured = makeGate4Test()
    scan.listAllFiles = async (path, options) => {
      const result = await list(path, options)
      if (path === root.fsPath) {
        captured.resolve()
        await gate.promise
      }
      return result
    }
    const removing = service.setRoots([root])
    await captured.promise
    put(fs, target)
    scan.emit(dir, 'create')
    await vi.advanceTimersByTimeAsync(1000)
    scan.emit(dir, 'change')
    await vi.advanceTimersByTimeAsync(1000)
    expect(service.indexedFilesUnder(dir)).toEqual([])
    gate.resolve()
    await removing
    await vi.advanceTimersByTimeAsync(1)
    expectLinked(service)
  })

  it('setRoots 两次列举之间新建：清单先看到 Markdown 也不能漏掉正文', async () => {
    const { service, scan, fs } = makeService(makeFs({ [source]: '[[r4-target]]' }))
    await service.initialize([root, second])
    const list = scan.listMarkdownFiles.bind(scan)
    scan.listMarkdownFiles = async (path) => {
      const files = await list(path)
      put(fs, target, '[[../notes/r4-source]]')
      scan.emit(dir, 'create')
      return files
    }
    await service.setRoots([root])
    await vi.advanceTimersByTimeAsync(1000)
    expectLinked(service)
    expect(service.resolvedOutlinkTargetsOf(target)).toEqual([source])
  })

  it('旧泵退出时新一轮 fullScan 仍忙，新增文件不得滞留队列', async () => {
    const { service, scan, fs } = makeService(makeFs({ [source]: '[[r4-target]]' }))
    await service.initialize([root, second])
    const pump = makeGate4Test()
    const full = makeGate4Test()
    const access = scan.accessOf.bind(scan)
    scan.accessOf = async (p) => {
      if (p.endsWith('busy.md')) await pump.promise
      return access(p)
    }
    scan.emit('C:/vault/busy.md')
    await vi.advanceTimersByTimeAsync(1000)
    const list = scan.listMarkdownFiles.bind(scan)
    scan.listMarkdownFiles = async (p) => {
      const files = await list(p)
      await full.promise
      return files
    }
    const removing = service.setRoots([root])
    put(fs, target)
    scan.emit(target, 'create')
    await vi.advanceTimersByTimeAsync(1000)
    pump.resolve()
    await vi.advanceTimersByTimeAsync(1)
    full.resolve()
    await removing
    await vi.advanceTimersByTimeAsync(1)
    expect(service.maintenanceInfo().roots[0]?.queued).toBe(0)
    expectLinked(service)
  })

  it('旧 setRoots 的 fullScan 迟退，不得抢走新扫描的清单发布权和 pending 事件', async () => {
    const { service, scan, fs } = makeService(makeFs({ [source]: '[[r4-target]]' }))
    await service.initialize([root])
    const old = makeGate4Test()
    const started = makeGate4Test()
    const current = makeGate4Test()
    const captured = makeGate4Test()
    const listMd = scan.listMarkdownFiles.bind(scan)
    scan.listMarkdownFiles = async (path) => {
      if (path === root.fsPath) {
        scan.listMarkdownFiles = listMd
        started.resolve()
        await old.promise
      }
      return listMd(path)
    }
    const adding = service.setRoots([root, second])
    await started.promise
    const list = scan.listAllFiles.bind(scan)
    scan.listAllFiles = async (path, options) => {
      const files = await list(path, options)
      scan.listAllFiles = list
      captured.resolve()
      await current.promise
      return files
    }
    const removing = service.setRoots([root])
    await captured.promise
    put(fs, target)
    scan.emit(target, 'create')
    await vi.advanceTimersByTimeAsync(1000)
    old.resolve()
    await adding
    expect(service.maintenanceInfo().roots[0]?.catalogScanning).toBe(true)
    current.resolve()
    await removing
    expectLinked(service)
  })

  it('首扫清单早于正文就绪，不额外重读已按完整清单解析的来源', async () => {
    const { service, scan } = makeService(makeFs({ [source]: '[[r4-target]]', [target]: '# 目标' }))
    const gate = makeGate4Test()
    const list = scan.listMarkdownFiles.bind(scan)
    scan.listMarkdownFiles = async (path) => {
      await gate.promise
      return list(path)
    }
    const read = vi.spyOn(scan, 'readFileText')
    const init = service.initialize([root])
    await vi.advanceTimersByTimeAsync(1)
    expect(service.maintenanceInfo().roots[0]?.catalogComplete).toBe(true)
    gate.resolve()
    await init
    await vi.advanceTimersByTimeAsync(1)
    expectLinked(service)
    expect(read.mock.calls.filter(([p]) => normalizeSeparators(p) === source)).toHaveLength(1)
  })

  it('首扫第二遍抽边后、模型发布前清单就绪，短名重判须接力', async () => {
    const last = 'C:/vault/z.md'
    const { service, scan } = makeService(makeFs({ [source]: '[[r4-target]]', [target]: '# 目标', [last]: '[[断链]]' }))
    const catalog = makeGate4Test()
    const model = makeGate4Test()
    const list = scan.listAllFiles.bind(scan)
    scan.listAllFiles = async (path, options) => {
      await catalog.promise
      return list(path, options)
    }
    const read = scan.readFileText.bind(scan)
    let reads = 0
    scan.readFileText = async (path) => {
      if (path === last && ++reads === 2) {
        catalog.resolve()
        await model.promise
      }
      return read(path)
    }
    const init = service.initialize([root])
    await vi.advanceTimersByTimeAsync(1)
    expect(service.maintenanceInfo().roots[0]).toMatchObject({ hasData: false, catalogComplete: true })
    model.resolve()
    await init
    await vi.advanceTimersByTimeAsync(1)
    expectLinked(service)
  })

  it('大目录超过队列上限，由一次核验补齐全部 Markdown', async () => {
    const fs = makeFs()
    const scan = scanPortOf(fs)
    const service = new VaultIndexService(scan, storagePortOf(), {
      storageRoot: 'C:/store', isWindowsHost: IS_WIN, rescanQueueCapacity: 2,
    })
    await service.initialize([root])
    const verify = vi.spyOn(scan, 'listMarkdownFiles')
    for (let i = 0; i < 16; i++) put(fs, dir + '/' + i + '.md')
    scan.emit(dir, 'create')
    await vi.advanceTimersByTimeAsync(1000)
    expect(verify).toHaveBeenCalledTimes(1)
    expect(service.maintenanceInfo().roots[0]).toMatchObject({ queued: 0, fileCount: 16, catalogFileCount: 16 })
  })
})

describe('VaultIndexService：显式相对链接的增量重判', () => {
  const root = { fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }
  const source = 'C:/vault/notes/p2-ref-b.md'
  const target = 'C:/vault/p2-批目标.md'
  const text = '[[../p2-批目标]] 和 [链接](../P2-批目标.md#标题) 和 ![[../p2-批目标]]'

  it('批量更名混合精确文件与 Markdown，未保存引用者也只在批末重建一次派生表', async () => {
    const docs: Record<string, string> = {}
    const moves = Array.from({ length: 20 }, (_, i) => {
      const suffix = i % 2 ? '.md' : ''
      const oldFsPath = 'C:/vault/old' + i + suffix
      const newFsPath = 'C:/vault/new' + i + suffix
      docs[oldFsPath] = 'T'
      // 一部分短名在盘面被 dirty 覆盖隐藏，关文档后仍须可用。
      docs['C:/vault/notes/ref' + i + '.md'] = i % 4 === 1
        ? '[[old' + i + ']] [[new' + i + ']]'
        : '[[../old' + i + ']] [[../new' + i + ']]'
      return { oldFsPath, newFsPath }
    })
    const { service, fs, scan } = makeService(makeFs(docs))
    await service.initialize([root])
    for (let i = 0; i < moves.length; i++) {
      const { oldFsPath, newFsPath } = moves[i]!
      if (i < 10) service.applyUnsaved('C:/vault/notes/ref' + i + '.md', 2, '未保存 [[../new' + i + ']]')
      fs.files.delete(oldFsPath)
      fs.stats.delete(oldFsPath)
      fs.files.set(newFsPath, 'T')
      fs.stats.set(newFsPath, { mtimeMs: 3000, size: 1 })
    }
    await vi.advanceTimersByTimeAsync(700)
    const refresh = vi.spyOn(service as unknown as { refreshDerived(): void }, 'refreshDerived')
    const read = vi.spyOn(scan, 'readFileText')
    await service.refreshRenamedBatch(moves)
    for (const [i, { newFsPath }] of moves.entries()) {
      const ref = 'C:/vault/notes/ref' + i + '.md'
      expect(service.resolvedOutlinkTargetsOf(ref)).toEqual([newFsPath])
      service.documentClosed(ref)
      expect(service.resolvedOutlinkTargetsOf(ref)).toEqual([newFsPath])
    }
    expect(refresh).toHaveBeenCalledTimes(1)
    expect(read).toHaveBeenCalledTimes(10) // 仅本批移动的 Markdown 正文
  })

  it('覆盖层显式相对自引用不依赖基线已登记', async () => {
    const { service } = makeService(makeFs())
    await service.initialize([root])
    service.applyUnsaved(source, 1, '[[./p2-ref-b]]')
    await vi.advanceTimersByTimeAsync(700)
    expect(service.resolvedOutlinkTargetsOf(source)).toEqual([source])
  })

  it.each(['来源先到', '来源后到', '无扩展文件后到', '初始扫描'])('%s：精确文件优先于补 .md，更名不可误改', async (order) => {
    const bare = 'C:/vault/foo'
    const md = bare + '.md'
    const documents = {
      [source]: '[[../foo]] [url](../foo) ![[../foo]] [[../foo.md]]',
      [bare]: 'bare',
      [md]: '# Markdown',
    }
    const { service, fs, scan } = makeService(makeFs(order === '初始扫描' ? documents : {}))
    await service.initialize([root])
    const paths = order === '来源先到' ? [source, bare, md] : order === '来源后到' ? [bare, md, source]
      : order === '无扩展文件后到' ? [source, md, bare] : []
    for (const path of paths) {
      fs.files.set(path, documents[path]!)
      fs.stats.set(path, { mtimeMs: 2000, size: documents[path]!.length })
      scan.emit(path, 'create')
      await vi.advanceTimersByTimeAsync(1000)
    }
    expect(service.resolvedOutlinkTargetsOf(source)).toEqual([bare, bare, bare, md])
    expect(service.renameCandidatesOf(md).incoming.flatMap((group) => group.edges.map((e) => e.target))).toEqual(['../foo.md'])
    fs.files.delete(bare)
    fs.stats.delete(bare)
    scan.emit(bare, 'delete')
    await vi.advanceTimersByTimeAsync(1000)
    expect(service.resolvedOutlinkTargetsOf(source)).toEqual([md, md, md, md])
  })

  it('核验新增及删除同根绝对目标，绝对边同步接通和撤销', async () => {
    const { service, fs } = makeService(makeFs({ [source]: '[[C:/vault/Test.md]] [a](C:/vault/Test.md)' }))
    const path = 'C:/vault/Test.md'
    await service.initialize([root])
    fs.files.set(path, '# T')
    fs.stats.set(path, { mtimeMs: 2000, size: 3 })
    await service.verifyNow()
    expect(service.resolvedOutlinkTargetsOf(source)).toEqual([path, path])
    fs.files.delete(path)
    fs.stats.delete(path)
    await service.verifyNow()
    expect(service.resolvedOutlinkTargetsOf(source)).toEqual([])
  })

  it('批量更名撤销被覆盖的盘面相对边，关闭未保存文档后不再指向旧位置', async () => {
    const { service, fs, scan } = makeService(makeFs({ [source]: text, [target]: '# T' }))
    await service.initialize([root])
    service.applyUnsaved(source, 2, '已去掉引用')
    await vi.advanceTimersByTimeAsync(700)
    const moved = 'C:/vault/new.md'
    fs.files.delete(target)
    fs.stats.delete(target)
    fs.files.set(moved, '# T')
    fs.stats.set(moved, { mtimeMs: 3000, size: 3 })
    scan.emit(target, 'delete')
    scan.emit(moved, 'create')
    await service.refreshRenamedBatch([{ oldFsPath: target, newFsPath: moved }])
    await vi.advanceTimersByTimeAsync(1000)
    service.documentClosed(source)
    expect(service.resolvedOutlinkTargetsOf(source)).toEqual([])
    expect(service.renameCandidatesOf(target).incoming).toEqual([])
  })

  it('清单变化重判被覆盖的盘面短名，关闭覆盖层后可直接使用基线', async () => {
    const { service, fs } = makeService(makeFs({ [source]: '[[p2-批目标]] [[p2-批目标.md]]' }))
    await service.initialize([root])
    service.applyUnsaved(source, 2, '已去掉引用')
    await vi.advanceTimersByTimeAsync(700)
    fs.files.set(target, '# T')
    fs.stats.set(target, { mtimeMs: 3000, size: 3 })
    await service.verifyNow()
    expect(service.resolvedOutlinkTargetsOf(source)).toEqual([])
    service.documentClosed(source)
    expect(service.resolvedOutlinkTargetsOf(source)).toEqual([target, target])
    service.applyUnsaved(source, 3, '已去掉引用')
    await vi.advanceTimersByTimeAsync(700)
    fs.files.delete(target)
    fs.stats.delete(target)
    await service.verifyNow()
    service.documentClosed(source)
    expect(service.resolvedOutlinkTargetsOf(source)).toEqual([])
  })

  it.each(['目标先到', '目标后到'])('%s：rename 候选与出链一致，其他目录同名文件不参与', async (order) => {
    const other = 'C:/vault/other/p2-批目标.md'
    const { service, fs, scan } = makeService(makeFs({ 'C:/vault/other/ref.md': '[[./p2-批目标]]' }))
    await service.initialize([root])
    const read = vi.spyOn(scan, 'readFileText')
    const listed = vi.spyOn(scan, 'listMarkdownFiles')
    for (const path of order === '目标先到' ? [target, source] : [source, target]) {
      const content = path === source ? text : '# T'
      fs.files.set(path, content)
      fs.stats.set(path, { mtimeMs: 2000, size: content.length })
      scan.emit(path, 'create')
    }
    await vi.advanceTimersByTimeAsync(1000)
    expect(service.renameCandidatesOf(target).incoming.map((g) => normalizeSeparators(g.fsPath))).toEqual([source])
    expect(service.resolvedOutlinkTargetsOf(source)).toEqual([target, target, target])
    expect(service.renameCandidatesOf(other).incoming).toEqual([])
    expect(read.mock.calls.map(([p]) => normalizeSeparators(p)).sort()).toEqual([source, target].sort())
    expect(listed).not.toHaveBeenCalled()
  })

  it('目标删除时清除解析身份，重新创建后接通；未保存覆盖与被遮住的基线各自更新', async () => {
    const dirtyOnly = 'C:/vault/notes/dirty.md'
    const { service, fs, scan, storage } = makeService(makeFs({ [source]: text, [target]: '# T', [dirtyOnly]: '# S' }))
    await service.initialize([root])
    service.applyUnsaved(source, 2, '未保存，已去掉链接')
    service.applyUnsaved(dirtyOnly, 2, '未保存 [[../p2-批目标]]')
    await vi.advanceTimersByTimeAsync(700)
    expect(service.overlayEdgesOf(dirtyOnly, 2)).toEqual([target])
    fs.files.delete(target)
    fs.stats.delete(target)
    scan.emit(target, 'delete')
    await vi.advanceTimersByTimeAsync(2500) // watcher 与快照提交均已冲刷
    expect(service.overlayEdgesOf(dirtyOnly, 2)).toEqual([null])
    expect(service.renameCandidatesOf(target).incoming).toEqual([])
    const deleted = await loadSnapshot(storage, STORE_BASE)
    expect(deleted?.model.edges.map((e) => e.resolvedTarget)).toEqual([null, null, null])
    fs.files.set(target, '# T')
    fs.stats.set(target, { mtimeMs: 3000, size: 3 })
    scan.emit(target, 'create')
    await vi.advanceTimersByTimeAsync(2500)
    expect(service.overlayEdgesOf(dirtyOnly, 2)).toEqual([target])
    expect(service.resolvedOutlinkTargetsOf(source)).toEqual([])
    expect(service.renameCandidatesOf(target).incoming.map((g) => normalizeSeparators(g.fsPath))).toEqual([dirtyOnly])
    const restored = await loadSnapshot(storage, STORE_BASE)
    expect(restored?.model.edges.map((e) => e.resolvedTarget)).toEqual([target, target, target])
    service.documentClosed(source)
    service.documentClosed(dirtyOnly)
    expect(service.resolvedOutlinkTargetsOf(source)).toEqual([target, target, target])
    expect(service.resolvedOutlinkTargetsOf(dirtyOnly)).toEqual([])
  })
})

describe('VaultIndexService：#556 T2 短名补查与目标身份（索引接线）', () => {
  it('连续变更工作区根时，旧清单写回结束不能让新扫描丢掉短名目标的创建事件', async () => {
    const root = { fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }
    const second = { fsPath: 'C:/second', uri: 'file:///c%3A/second' }
    const fs = makeFs({ 'C:/vault/anchor.md': '# Anchor\n' })
    const { service, scan, storage } = makeService(fs)
    await service.initialize([root])

    const oldWriteStarted = makeGate4Test()
    const finishOldWrite = makeGate4Test()
    const writeFile = storage.writeFile.bind(storage)
    let holdOldWrite = true
    storage.writeFile = async (path, content) => {
      await writeFile(path, content)
      if (holdOldWrite && path === `${STORE_BASE}/catalog.json`) {
        holdOldWrite = false
        oldWriteStarted.resolve()
        await finishOldWrite.promise
      }
    }
    const adding = service.setRoots([root, second])
    await oldWriteStarted.promise

    const newListCaptured = makeGate4Test()
    const finishNewList = makeGate4Test()
    const listAllFiles = scan.listAllFiles.bind(scan)
    scan.listAllFiles = async (path, options) => {
      const listed = await listAllFiles(path, options)
      if (path === root.fsPath) {
        newListCaptured.resolve()
        await finishNewList.promise
      }
      return listed
    }
    const removing = service.setRoots([root])
    await newListCaptured.promise
    finishOldWrite.resolve()
    await adding

    const target = 'C:/vault/data/r4-target.md'
    const source = 'C:/vault/notes/r4-source.md'
    for (const [path, text] of [[target, '# Target\n'], [source, '见 [[r4-target]]。\n']] as const) {
      fs.files.set(path, text)
      fs.stats.set(path, { mtimeMs: 2_000, size: text.length })
      scan.emit(path)
    }
    await vi.advanceTimersByTimeAsync(1_000)
    expect(service.renameCandidatesOf(source).outgoing).toHaveLength(1) // 正文重扫已消费通知
    finishNewList.resolve()
    await removing

    const incoming = service.renameCandidatesOf(target).incoming.map((entry) => normalizeSeparators(entry.fsPath))
    expect(incoming).toEqual([source])
  })

  it('初始扫描后跨目录短名边经补查接通（清单就绪驱动重判），反链按绝对身份聚合', async () => {
    const fs = makeFs({
      'C:/vault/项目/来源.md': '# 源\n\n见 [[目标]]。\n',
      'C:/vault/资料/目标.md': '# 标\n',
    })
    const ctx = makeService(fs)
    await ctx.service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    await vi.advanceTimersByTimeAsync(1) // 清单转完整的重判接力（fire-and-forget 微任务收敛）
    const result = await ctx.service.backlinksOf('C:/vault/资料/目标.md')
    expect(itemsOf(result).map((i) => i.sourceRelPath)).toEqual(['项目/来源.md'])
    // 出链侧：目标 fsPath 为规范绝对身份
    const out = await ctx.service.outlinksOf('C:/vault/项目/来源.md')
    expect(out.status).toBe('ready')
    if (out.status === 'ready') {
      expect(out.items[0]).toMatchObject({
        targetFsPath: 'C:/vault/资料/目标.md',
        targetRelPath: '资料/目标.md',
        resolved: true,
      })
    }
  })

  it('相对候选新增抢占：同目录出现同名文件后短名边转向相对候选', async () => {
    const fs = makeFs({
      'C:/vault/项目/来源.md': '# 源\n\n见 [[目标]]。\n',
      'C:/vault/资料/目标.md': '# 标\n',
    })
    const { service, scan } = makeService(fs)
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    await vi.advanceTimersByTimeAsync(1)
    // 新增来源目录同名文件：相对候选优先
    fs.files.set('C:/vault/项目/目标.md', '# 近\n')
    fs.stats.set('C:/vault/项目/目标.md', { mtimeMs: 1_700_000_100_000, size: 4 })
    scan.emit('C:/vault/项目/目标.md')
    await vi.advanceTimersByTimeAsync(2_000)
    const near = await service.backlinksOf('C:/vault/项目/目标.md')
    expect(itemsOf(near).map((i) => i.sourceRelPath)).toEqual(['项目/来源.md'])
    const far = await service.backlinksOf('C:/vault/资料/目标.md')
    expect(itemsOf(far)).toHaveLength(0)
  })

  it('评审 F2：dirty 来源的短名关系随文件集合变化重判（未保存正文不退回盘面）', async () => {
    // 盘面来源无链接——[[目标]] 只存在于未保存正文（评审复现的最小化）
    const fs = makeFs({
      'C:/vault/project/source.md': '# S\n',
      'C:/vault/data/target.md': '# T\n',
    })
    const { service, scan } = makeService(fs)
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    await vi.advanceTimersByTimeAsync(1)
    // 未保存正文加入短名链接：补查命中 data/target.md（根内唯一）
    service.applyUnsaved('C:/vault/project/source.md', 2, '# S\n\n[[target]]\n')
    await vi.advanceTimersByTimeAsync(700)
    const before = await service.backlinksOf('C:/vault/data/target.md')
    expect(itemsOf(before).map((i) => i.sourceRelPath)).toEqual(['project/source.md'])
    // 新增来源目录同名文件：相对候选抢占须作用到 dirty 来源——重判按
    // 未保存正文重算覆盖层，而不是读盘（盘面无链接会把边判没）或保留
    // 旧覆盖层（继续指向远端目标）
    fs.files.set('C:/vault/project/target.md', '# 近\n')
    fs.stats.set('C:/vault/project/target.md', { mtimeMs: 1_700_000_100_000, size: 4 })
    scan.emit('C:/vault/project/target.md')
    await vi.advanceTimersByTimeAsync(2_000)
    const near = await service.backlinksOf('C:/vault/project/target.md')
    expect(itemsOf(near).map((i) => i.sourceRelPath)).toEqual(['project/source.md'])
    const far = await service.backlinksOf('C:/vault/data/target.md')
    expect(itemsOf(far)).toHaveLength(0)
  })

  it('唯一变歧义：新增第二同名后短名边不归任一候选（断链保留）', async () => {
    const fs = makeFs({
      'C:/vault/项目/来源.md': '# 源\n\n见 [[目标]]。\n',
      'C:/vault/资料/目标.md': '# 标\n',
    })
    const { service, scan } = makeService(fs)
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    await vi.advanceTimersByTimeAsync(1)
    fs.files.set('C:/vault/归档/目标.md', '# 二\n')
    fs.stats.set('C:/vault/归档/目标.md', { mtimeMs: 1_700_000_100_000, size: 4 })
    scan.emit('C:/vault/归档/目标.md')
    await vi.advanceTimersByTimeAsync(2_000)
    // 歧义：不归任一候选——出链面板 resolved=false（无目标身份）；断链边
    // 按名（stem 桶）在两个同名目标下都可见（「谁断链指向这个名」）
    const out = await service.outlinksOf('C:/vault/项目/来源.md')
    if (out.status === 'ready') {
      expect(out.items[0]).toMatchObject({ resolved: false, targetFsPath: null, targetDisplay: '目标' })
    }
    const overlay = service.overlayEdgesOf('C:/vault/项目/来源.md')
    expect(overlay).toBeUndefined() // 无未保存内容：覆盖层不在场
    for (const target of ['C:/vault/资料/目标.md', 'C:/vault/归档/目标.md']) {
      const back = await service.backlinksOf(target)
      expect(itemsOf(back).map((i) => i.sourceRelPath)).toEqual(['项目/来源.md'])
    }
  })

  it('歧义恢复唯一：删除第二同名后短名边恢复解析', async () => {
    const fs = makeFs({
      'C:/vault/项目/来源.md': '# 源\n\n见 [[目标]]。\n',
      'C:/vault/资料/目标.md': '# 标\n',
      'C:/vault/归档/目标.md': '# 二\n',
    })
    const { service, scan } = makeService(fs)
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    await vi.advanceTimersByTimeAsync(1)
    // 初始即歧义（扫描期两个候选）：不归任一候选
    const before = await service.outlinksOf('C:/vault/项目/来源.md')
    if (before.status === 'ready') {
      expect(before.items[0]).toMatchObject({ resolved: false })
    }
    // 删除其一 → 删除后重判恢复唯一
    fs.files.delete('C:/vault/归档/目标.md')
    fs.stats.delete('C:/vault/归档/目标.md')
    scan.emit('C:/vault/归档/目标.md')
    await vi.advanceTimersByTimeAsync(2_000)
    const result = await service.backlinksOf('C:/vault/资料/目标.md')
    expect(itemsOf(result).map((i) => i.sourceRelPath)).toEqual(['项目/来源.md'])
  })

  it('删除后恢复：唯一目标删除边转断链（stem 桶保留可见性），重建后恢复', async () => {
    const fs = makeFs({
      'C:/vault/a.md': '# A\n\n见 [[目标]]。\n',
      'C:/vault/资料/目标.md': '# 标\n',
    })
    const { service, scan } = makeService(fs)
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    await vi.advanceTimersByTimeAsync(1)
    expect(itemsOf(await service.backlinksOf('C:/vault/资料/目标.md')).map((i) => i.sourceRelPath)).toEqual(['a.md'])
    // 删除唯一目标：边转断链（resolvedTarget=null），stem 桶兜底保留「谁断链指向它」
    fs.files.delete('C:/vault/资料/目标.md')
    fs.stats.delete('C:/vault/资料/目标.md')
    scan.emit('C:/vault/资料/目标.md')
    await vi.advanceTimersByTimeAsync(2_000)
    const broken = await service.backlinksOf('C:/vault/资料/目标.md')
    expect(itemsOf(broken).map((i) => i.sourceRelPath)).toEqual(['a.md'])
    // 重建：恢复解析
    fs.files.set('C:/vault/资料/目标.md', '# 标\n')
    fs.stats.set('C:/vault/资料/目标.md', { mtimeMs: 1_700_000_200_000, size: 4 })
    scan.emit('C:/vault/资料/目标.md')
    await vi.advanceTimersByTimeAsync(2_000)
    const restored = await service.backlinksOf('C:/vault/资料/目标.md')
    expect(itemsOf(restored).map((i) => i.sourceRelPath)).toEqual(['a.md'])
  })

  it('清单不完整（pending）不声明唯一：failedDirs 场景短名边保持断链，恢复完整后接通', async () => {
    const fs = makeFs({
      'C:/vault/项目/来源.md': '# 源\n\n见 [[目标]]。\n',
      'C:/vault/资料/目标.md': '# 标\n',
      'C:/vault/私密/占位.md': '# 私\n',
    })
    const ctx = makeService(fs)
    ;(ctx.scan as unknown as { inaccessibleDirs: Set<string> }).inaccessibleDirs.add('C:/vault/私密')
    await ctx.service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    await vi.advanceTimersByTimeAsync(1)
    // failedDirs 非空 → catalogComplete=false：清单未完整，唯一候选不声明唯一
    const info = ctx.service.maintenanceInfo().roots[0]!
    expect(info.catalogComplete).toBe(false)
    const pending = await ctx.service.outlinksOf('C:/vault/项目/来源.md')
    if (pending.status === 'ready') {
      expect(pending.items[0]).toMatchObject({ resolved: false }) // 不声明唯一
    }
    // 恢复可访问：清单转完整触发全域重判 → 接通
    ;(ctx.scan as unknown as { inaccessibleDirs: Set<string> }).inaccessibleDirs.delete('C:/vault/私密')
    await ctx.service.verifyNow()
    const result = await ctx.service.backlinksOf('C:/vault/资料/目标.md')
    expect(itemsOf(result).map((i) => i.sourceRelPath)).toEqual(['项目/来源.md'])
  })

  it('评审 F3：核验使清单恢复完整但无 Markdown 条目变化时，pending 边同样重判接通', async () => {
    // 不可访问目录下只有非 Markdown 资产——恢复完整不带来任何 md 增量，
    // 现有「added md → rescanFile → 新增重判」路径不触发，完整性翻转
    // 本身必须共享全域重判入口（评审复现：仍 resolved=false）
    const fs = makeFs({
      'C:/vault/项目/来源.md': '# 源\n\n见 [[目标]]。\n',
      'C:/vault/资料/目标.md': '# 标\n',
      'C:/vault/空档/图.png': 'png',
    })
    const ctx = makeService(fs)
    ;(ctx.scan as unknown as { inaccessibleDirs: Set<string> }).inaccessibleDirs.add('C:/vault/空档')
    await ctx.service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    await vi.advanceTimersByTimeAsync(1)
    expect(ctx.service.maintenanceInfo().roots[0]!.catalogComplete).toBe(false)
    const pending = await ctx.service.outlinksOf('C:/vault/项目/来源.md')
    if (pending.status === 'ready') {
      expect(pending.items[0]).toMatchObject({ resolved: false })
    }
    // 恢复（目录可访问、无 md 变化）→ verifyNow → complete 翻转 true
    ;(ctx.scan as unknown as { inaccessibleDirs: Set<string> }).inaccessibleDirs.delete('C:/vault/空档')
    await ctx.service.verifyNow()
    // 挂起重判经 resumeAfterBusy fire-and-forget 接力（微任务收敛）
    await vi.advanceTimersByTimeAsync(1)
    // 观测面用出链 resolved（反链查询有断链 stem 桶兜底，区分不了
    // pending 断链与真解析——评审复现即出链仍 resolved=false）
    const result = await ctx.service.outlinksOf('C:/vault/项目/来源.md')
    expect(result.status).toBe('ready')
    if (result.status === 'ready') {
      expect(result.items[0]).toMatchObject({ resolved: true, targetFsPath: 'C:/vault/资料/目标.md' })
    }
  })

  it('评审 F4：排除取消后同名候选成员增减触发重判（唯一变歧义不漏）', async () => {
    const fs = makeFs({
      'C:/vault/项目/来源.md': '# 源\n\n见 [[目标]]。\n',
      'C:/vault/资料/目标.md': '# 标\n',
      'C:/vault/hidden/目标.md': '# 隐\n',
    })
    const { service } = makeService(fs, { excludePatterns: ['hidden/**'] })
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    await vi.advanceTimersByTimeAsync(1)
    // 排除期：唯一候选 → 解析到 资料/目标
    const before = await service.backlinksOf('C:/vault/资料/目标.md')
    expect(itemsOf(before).map((i) => i.sourceRelPath)).toEqual(['项目/来源.md'])
    // 取消排除：重扫后 lookup 有两个候选——basename 集合前后不变（都是
    // 目标.md），但成员身份 1→2，须重判为歧义（不归任一候选）
    await service.setExcludePatterns([])
    await vi.advanceTimersByTimeAsync(2_000)
    const out = await service.outlinksOf('C:/vault/项目/来源.md')
    if (out.status === 'ready') {
      expect(out.items[0]).toMatchObject({ resolved: false, targetFsPath: null })
    }
  })

  it('评审 F6：短名 retarget 后消失的旧解析身份收到失效事件（挂载预览不陈旧）', async () => {
    const fs = makeFs({
      'C:/vault/项目/来源.md': '# 源\n\n见 [[目标]]。\n',
      'C:/vault/资料/目标.md': '# 标\n',
    })
    const { service, scan } = makeService(fs)
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    await vi.advanceTimersByTimeAsync(1)
    const events: string[] = []
    service.onTargetChange((e) => events.push(`${e.relPath}:${e.status}`))
    // 相对候选抢占：新增来源目录同名文件，边从 资料/目标 retarget 到
    // 项目/目标——旧身份（资料/目标）必须收到事件（订阅旧目标的悬停/
    // 嵌入据此重发解析），仅有新身份的 changed 不刷新旧订阅
    fs.files.set('C:/vault/项目/目标.md', '# 近\n')
    fs.stats.set('C:/vault/项目/目标.md', { mtimeMs: 1_700_000_100_000, size: 4 })
    scan.emit('C:/vault/项目/目标.md')
    await vi.advanceTimersByTimeAsync(2_000)
    expect(events).toContain('C:/vault/资料/目标.md:changed')
  })

  it('复审 F6：同源仍有旧目标时挂载视图同样失效（边级身份变化，非来源整体消失）', async () => {
    // 来源同时持有短链与显式相对链接，起初都解析到 资料/目标；同目录新增
    // 同名文件后短边 retarget、显式边不变——旧身份仍在来源边集中，但指向
    // 它的边减少了：订阅旧目标的挂载会话（短边 occurrence）必须收到失效
    const fs = makeFs({
      'C:/vault/项目/来源.md': '# 源\n\n![[目标]] 与 ![[../资料/目标.md]]。\n',
      'C:/vault/资料/目标.md': '# 标\n',
    })
    const { service, scan } = makeService(fs)
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    await vi.advanceTimersByTimeAsync(1)
    const events: string[] = []
    service.onTargetChange((e) => events.push(`${e.relPath}:${e.status}`))
    fs.files.set('C:/vault/项目/目标.md', '# 近\n')
    fs.stats.set('C:/vault/项目/目标.md', { mtimeMs: 1_700_000_100_000, size: 4 })
    scan.emit('C:/vault/项目/目标.md')
    await vi.advanceTimersByTimeAsync(2_000)
    expect(events).toContain('C:/vault/资料/目标.md:changed')
  })

  it('复审 F2：dirty-only 新短名纳入依赖表——清单恢复完整后覆盖层 pending 边重判接通', async () => {
    // 盘面来源无任何链接，[[target]] 只存在于未保存正文；首次清单因不可
    // 访问目录不完整 → 补查 pending（resolvedTarget=null）。覆盖层登记后
    // 依赖表若不重建，完整性恢复的全域重判找不到该来源（评审复现最小化）
    const fs = makeFs({
      'C:/vault/project/source.md': '# S\n',
      'C:/vault/data/target.md': '# T\n',
      'C:/vault/空档/图.png': 'png',
    })
    const ctx = makeService(fs)
    ;(ctx.scan as unknown as { inaccessibleDirs: Set<string> }).inaccessibleDirs.add('C:/vault/空档')
    await ctx.service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    await vi.advanceTimersByTimeAsync(1)
    expect(ctx.service.maintenanceInfo().roots[0]!.catalogComplete).toBe(false)
    // 未保存正文新增短名链接：唯一候选但清单不完整 → pending 断链
    ctx.service.applyUnsaved('C:/vault/project/source.md', 2, '# S\n\n[[target]]\n')
    await vi.advanceTimersByTimeAsync(700)
    expect(ctx.service.overlayEdgesOf('C:/vault/project/source.md')).toEqual([null])
    // 恢复完整 + 核验 → 完整性翻转全域重判：dirty 来源在依赖表中 →
    // 按未保存正文重算覆盖层 → 接通
    ;(ctx.scan as unknown as { inaccessibleDirs: Set<string> }).inaccessibleDirs.delete('C:/vault/空档')
    await ctx.service.verifyNow()
    await vi.advanceTimersByTimeAsync(1)
    const result = await ctx.service.outlinksOf('C:/vault/project/source.md')
    expect(result.status).toBe('ready')
    if (result.status === 'ready') {
      expect(result.items[0]).toMatchObject({ resolved: true, targetFsPath: 'C:/vault/data/target.md' })
    }
  })

  it('复审 F3：清单失去完整性后已解析短名边回退 pending（未完整不得声明唯一，双向维护）', async () => {
    const fs = makeFs({
      'C:/vault/项目/来源.md': '# 源\n\n见 [[目标]]。\n',
      'C:/vault/资料/目标.md': '# 标\n',
      'C:/vault/空档/图.png': 'png',
    })
    const ctx = makeService(fs)
    await ctx.service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    await vi.advanceTimersByTimeAsync(1)
    const ok = await ctx.service.outlinksOf('C:/vault/项目/来源.md')
    if (ok.status === 'ready') {
      expect(ok.items[0]).toMatchObject({ resolved: true })
    }
    // 目录转不可访问 → 核验 → complete=false：已解析短名边须重判回退
    // pending（不冒充唯一命中）
    ;(ctx.scan as unknown as { inaccessibleDirs: Set<string> }).inaccessibleDirs.add('C:/vault/空档')
    await ctx.service.verifyNow()
    await vi.advanceTimersByTimeAsync(1)
    expect(ctx.service.maintenanceInfo().roots[0]!.catalogComplete).toBe(false)
    const degraded = await ctx.service.outlinksOf('C:/vault/项目/来源.md')
    expect(degraded.status).toBe('ready')
    if (degraded.status === 'ready') {
      expect(degraded.items[0]).toMatchObject({ resolved: false, targetFsPath: null })
    }
    // 恢复 → 再核验：双向翻转接通回归
    ;(ctx.scan as unknown as { inaccessibleDirs: Set<string> }).inaccessibleDirs.delete('C:/vault/空档')
    await ctx.service.verifyNow()
    await vi.advanceTimersByTimeAsync(1)
    const restored = await ctx.service.outlinksOf('C:/vault/项目/来源.md')
    if (restored.status === 'ready') {
      expect(restored.items[0]).toMatchObject({ resolved: true, targetFsPath: 'C:/vault/资料/目标.md' })
    }
  })

  it('复审 F4：重新排除移除同名候选成员后歧义恢复唯一（成员减少同样触发重判）', async () => {
    // 初始两候选歧义；排除 hidden/** 后 lookup 唯一——basename 集合前后
    // 不变（都是 目标.md），成员身份 2→1，单向差分（只测新增）会漏判
    const fs = makeFs({
      'C:/vault/项目/来源.md': '# 源\n\n见 [[目标]]。\n',
      'C:/vault/资料/目标.md': '# 标\n',
      'C:/vault/hidden/目标.md': '# 隐\n',
    })
    const { service } = makeService(fs)
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    await vi.advanceTimersByTimeAsync(1)
    const ambiguous = await service.outlinksOf('C:/vault/项目/来源.md')
    if (ambiguous.status === 'ready') {
      expect(ambiguous.items[0]).toMatchObject({ resolved: false })
    }
    // 重新排除：同名成员减少 → 歧义恢复唯一，边接通 资料/目标
    await service.setExcludePatterns(['hidden/**'])
    await vi.advanceTimersByTimeAsync(2_000)
    const out = await service.outlinksOf('C:/vault/项目/来源.md')
    expect(out.status).toBe('ready')
    if (out.status === 'ready') {
      expect(out.items[0]).toMatchObject({ resolved: true, targetFsPath: 'C:/vault/资料/目标.md' })
    }
  })

  it('复审 S1 数据面：catalogHasFile 覆盖全文件清单（无扩展遮蔽物）与外部绝对登记', async () => {
    const fs = makeFs({
      'C:/vault/项目/来源.md': '# 源\n\n见 [[E:/ext/old/target.md]]。\n',
      'C:/vault/项目/note': '无扩展文件',
      'E:/ext/old/target.md': '# T\n',
    })
    const { service } = makeService(fs)
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    await vi.advanceTimersByTimeAsync(1)
    // 根内 Markdown（model.files rel 键域）与全文件清单（无扩展未引用文件
    // 只在清单域）都能查到；反斜杠宿主形态经 normKey 归一（大小写漂移容错
    // 由 fold 通道承担，此处钉规范形态）
    expect(service.catalogHasFile('C:/vault/项目/来源.md')).toBe(true)
    expect(service.catalogHasFile('C:\\vault\\项目\\note')).toBe(true)
    expect(service.catalogHasFile('C:/vault/不存在.md')).toBe(false)
    // 外部被引用目标的绝对身份登记（files 绝对键域）
    expect(service.catalogHasFile('E:/ext/old/target.md')).toBe(true)
  })

  it('三审 P2：scanCatalog 完整性下降（Markdown 成员不变）同样全域重判——短名边回退 pending', async () => {
    // 排除变更触发 fullScan + scanCatalog 重扫：重扫时附件目录不可访问而
    // Markdown 候选集合完全不变（成员差分不触发）——完整性 true→false
    // 本身须重判（旧实现只检测 false→true，出链保持 resolved=true 违反
    // 「未完整不得声明唯一」）
    const fs = makeFs({
      'C:/vault/项目/来源.md': '# 源\n\n见 [[目标]]。\n',
      'C:/vault/资料/目标.md': '# 标\n',
      'C:/vault/空档/图.png': 'png',
    })
    const ctx = makeService(fs)
    await ctx.service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    await vi.advanceTimersByTimeAsync(1)
    const ok = await ctx.service.outlinksOf('C:/vault/项目/来源.md')
    if (ok.status === 'ready') {
      expect(ok.items[0]).toMatchObject({ resolved: true })
    }
    // 附件目录转不可访问 + 排除变更（重扫入口）→ scanCatalog 见 complete=false
    // 且 Markdown 成员集合不变 → 完整性下降须触发全域重判
    ;(ctx.scan as unknown as { inaccessibleDirs: Set<string> }).inaccessibleDirs.add('C:/vault/空档')
    await ctx.service.setExcludePatterns(['nothing/**'])
    await vi.advanceTimersByTimeAsync(2_000)
    expect(ctx.service.maintenanceInfo().roots[0]!.catalogComplete).toBe(false)
    const degraded = await ctx.service.outlinksOf('C:/vault/项目/来源.md')
    expect(degraded.status).toBe('ready')
    if (degraded.status === 'ready') {
      expect(degraded.items[0]).toMatchObject({ resolved: false, targetFsPath: null })
    }
  })

  it('三审 P2：外部目录映射不做 fs 递归列举（登记域即引用域，无登记子目录空数组）', async () => {
    const fs = makeFs({
      'C:/vault/来源.md': '# 源\n\n见 [[E:/ext/old/target.md]]。\n',
      'E:/ext/old/target.md': '# T\n',
    })
    const { service } = makeService(fs)
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    await vi.advanceTimersByTimeAsync(1)
    // 外部目录（工作区外）：绝对身份条目前缀收集——目录 rename 的映射
    // 展开据此生成逐文件映射（复审复现：返回 null 导致整目录跳过）
    const hits = service.indexedFilesUnder('E:/ext/old')
    expect(hits).not.toBeNull()
    expect(hits!.map((p) => p.toLowerCase())).toEqual(['e:/ext/old/target.md'])
    // 无登记子目录：空数组是合法答案（无引用边可改），非未就绪
    expect(service.indexedFilesUnder('E:/ext/无登记')).toEqual([])
  })
})

describe('VaultIndexService：#556 T2 外部与跨根目标（绝对身份登记与失效）', () => {
  it('工作区外绝对路径目标登记入 files 表（asset 绝对键）且边解析到绝对身份', async () => {
    const fs = makeFs({
      'C:/vault/源.md': '# 源\n\n见 [[D:/outside/笔记.md]] 与 ![外图](D:/outside/图.png)。\n',
      'D:/outside/笔记.md': '# 外\n',
      'D:/outside/图.png': 'png',
    })
    const ctx = makeService(fs)
    await ctx.service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    // 外部目标登记（不扫描其目录——仅被明确引用者）
    const info = ctx.service.maintenanceInfo().roots[0]!
    expect(info.fileCount).toBe(3) // 源.md + 两个外部绝对条目
    const out = await ctx.service.outlinksOf('C:/vault/源.md')
    expect(out.status).toBe('ready')
    if (out.status === 'ready') {
      expect(out.items.map((i) => [i.targetFsPath, i.targetRelPath, i.resolved])).toEqual([
        ['D:/outside/图.png', null, true], // 排序按显示名（图 < 笔记）
        ['D:/outside/笔记.md', null, true],
      ])
    }
    // 反链可查（绝对身份桶）：外部文档身份的反链来自已索引来源
    const back = await ctx.service.backlinksOf('D:/outside/笔记.md')
    expect(itemsOf(back).map((i) => i.sourceRelPath)).toEqual(['源.md'])
  })

  it('增量重扫（watcher 事件）后写入的文档：外部目标登记后重抽须接通（重建 resolver）', async () => {
    // #556 收口回归钉：重扫路径的重抽若复用登记前的 resolver 闭包（foldIndex
    // 快照不含新登记的外部目标），重抽 lookup 仍 miss——外部目标边在增量
    // 重扫中恒断链（出链绝对身份快照/授权面读到空，集成「收口三面」用例
    // 暴露）。首扫无此问题（用例 1）；本用例钉增量路径
    const fs = makeFs({ 'C:/vault/占位.md': '# 占\n' })
    const { service, scan } = makeService(fs)
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    await vi.advanceTimersByTimeAsync(1)
    // 后写入：外部目标 + 引用文档（watcher 事件驱动增量重扫）
    fs.files.set('D:/outside/笔记.md', '# 外\n')
    fs.stats.set('D:/outside/笔记.md', { mtimeMs: 1_700_000_100_000, size: 4 })
    fs.files.set('C:/vault/后写源.md', '# 源\n\n见 [[D:/outside/笔记.md]]。\n')
    fs.stats.set('C:/vault/后写源.md', { mtimeMs: 1_700_000_100_000, size: 30 })
    scan.emit('C:/vault/后写源.md')
    await vi.advanceTimersByTimeAsync(2_000)
    const out = await service.outlinksOf('C:/vault/后写源.md')
    expect(out.status).toBe('ready')
    if (out.status === 'ready') {
      // 登记后重抽接通：resolvedTarget 为外部绝对身份（而非断链 null）
      expect(out.items.map((i) => [i.targetFsPath, i.resolved])).toEqual([
        ['D:/outside/笔记.md', true],
      ])
    }
    // 绝对身份快照（授权面数据源）可见
    expect(service.resolvedOutlinkTargetsOf('C:/vault/后写源.md')).toEqual(['D:/outside/笔记.md'])
  })

  it('外部目标删除/不可达沿三态发布：deleted 有正证据、inaccessible 只 stale', async () => {
    const fs = makeFs({
      'C:/vault/源.md': '# 源\n\n见 [[D:/outside/笔记.md]]。\n',
      'D:/outside/笔记.md': '# 外\n',
    })
    const ctx = makeService(fs)
    await ctx.service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    const seen: Array<{ fsPath: string; status: string }> = []
    ctx.service.onTargetChange((e) => seen.push({ fsPath: e.fsPath, status: e.status }))
    // 不可达：只广播 stale，条目保留
    ;(ctx.scan as unknown as { inaccessible: Set<string> }).inaccessible.add('D:/outside/笔记.md')
    await ctx.service.verifyNow()
    expect(seen.filter((e) => e.fsPath === 'D:/outside/笔记.md').map((e) => e.status)).toEqual(['stale'])
    // 删除：正证据广播 deleted，条目移除且引用边失效（断链）
    ;(ctx.scan as unknown as { inaccessible: Set<string> }).inaccessible.delete('D:/outside/笔记.md')
    fs.files.delete('D:/outside/笔记.md')
    fs.stats.delete('D:/outside/笔记.md')
    await ctx.service.verifyNow()
    const events = seen.filter((e) => e.fsPath === 'D:/outside/笔记.md').map((e) => e.status)
    expect(events).toEqual(['stale', 'deleted'])
    const out = await ctx.service.outlinksOf('C:/vault/源.md')
    if (out.status === 'ready') {
      expect(out.items[0]).toMatchObject({ resolved: false, targetFsPath: null })
    }
    expect(ctx.service.maintenanceInfo().roots[0]!.fileCount).toBe(1)
  })

  it('不同根同名相对路径不串反链（身份含根前缀，各根分区独立）', async () => {
    const fs = makeFs({
      'C:/vaultA/笔记.md': '# A\n\n见 [[目标]]。\n',
      'C:/vaultA/资料/目标.md': '# 标\n',
      'C:/vaultB/笔记.md': '# B\n',
      'C:/vaultB/资料/目标.md': '# 标\n',
    })
    const { service } = makeService(fs)
    await service.initialize([
      { fsPath: 'C:/vaultA', uri: 'file:///c%3A/vaultA' },
      { fsPath: 'C:/vaultB', uri: 'file:///c%3A/vaultB' },
    ])
    await vi.advanceTimersByTimeAsync(1)
    // 根 A 的短名边只命中根 A 的目标（补查限来源所属根），根 B 无引用边
    const aBack = await service.backlinksOf('C:/vaultA/资料/目标.md')
    expect(itemsOf(aBack).map((i) => i.sourceRelPath)).toEqual(['笔记.md'])
    const bBack = await service.backlinksOf('C:/vaultB/资料/目标.md')
    expect(itemsOf(bBack)).toHaveLength(0)
  })

  it('跨根绝对路径目标在来源根登记（引用关系以绝对身份承接）', async () => {
    const fs = makeFs({
      'C:/vaultA/源.md': '# 源\n\n见 [[C:/vaultB/笔记.md]]。\n',
      'C:/vaultB/笔记.md': '# B\n',
    })
    const { service } = makeService(fs)
    await service.initialize([
      { fsPath: 'C:/vaultA', uri: 'file:///c%3A/vaultA' },
      { fsPath: 'C:/vaultB', uri: 'file:///c%3A/vaultB' },
    ])
    const out = await service.outlinksOf('C:/vaultA/源.md')
    expect(out.status).toBe('ready')
    if (out.status === 'ready') {
      expect(out.items[0]).toMatchObject({
        targetFsPath: 'C:/vaultB/笔记.md',
        resolved: true,
      })
    }
  })

  it('外部目标登记键随链接文本大写、事件路径小写：rename 候选与反链跨形态命中（#562）', async () => {
    const fs = makeFs({
      'C:/vault/源.md': '# 源\n\n见 [[E:/外部/资料.md]]。\n',
      'E:/外部/资料.md': '# 外\n',
    })
    const { service } = makeService(fs)
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    await vi.advanceTimersByTimeAsync(1)
    // 登记身份键随链接文本（大写盘符——资源管理器复制形态）；rename 事件
    // 路径由宿主 URI 派生（盘符小写）——身份门跨形态命中（outside 即
    // #562 的静默跳过形态）
    const cands = service.renameCandidatesOf('e:/外部/资料.md')
    expect(cands.status).toBe('ready')
    if (cands.status === 'ready') {
      expect(cands.incoming.map((g) => g.fsPath)).toEqual(['C:\\vault\\源.md'])
    }
    // 反链同款（外部目标 no-workspace 判定的身份门）：漂移查询可查
    const back = await service.backlinksOf('e:/外部/资料.md')
    expect(itemsOf(back).map((i) => i.sourceRelPath)).toEqual(['源.md'])
  })

  it('catalogHasFile：登记键与查询盘符形态漂移仍判存在（rename 规划端口数据面，#562）', async () => {
    const fs = makeFs({
      'C:/vault/源.md': '# 源\n\n见 [[E:/外部/资料.md]]。\n',
      'E:/外部/资料.md': '# 外\n',
    })
    const { service } = makeService(fs)
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    await vi.advanceTimersByTimeAsync(1)
    expect(service.catalogHasFile('e:/外部/资料.md')).toBe(true)
    // 同形态查询与未登记路径保持原语义
    expect(service.catalogHasFile('E:/外部/资料.md')).toBe(true)
    expect(service.catalogHasFile('E:/外部/其他.md')).toBe(false)
  })

  it('登记去重折叠：同一外部目标的两种盘符形态链接不双登记（#562）', async () => {
    const fs = makeFs({
      'C:/vault/源.md': '# 源\n\n见 [[E:/外部/资料.md]]。\n',
      'C:/vault/源2.md': '# 源二\n\n见 [[e:/外部/资料.md]]。\n',
      'E:/外部/资料.md': '# 外\n',
      'e:/外部/资料.md': '# 外', // FakeFs 键精确匹配：两种形态都可 stat 命中
    })
    const { service } = makeService(fs)
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    await vi.advanceTimersByTimeAsync(1)
    // 2 个 md 源 + 1 个外部条目（两种链接形态折叠为同一身份，不双登记）
    expect(service.maintenanceInfo().roots[0]!.fileCount).toBe(3)
  })

  it('rootOf：查询盘符大小写与根键漂移仍定位（根内查询不退 no-workspace，#562）', async () => {
    // 根键按 vscode fsPath 形态（盘符小写）注册；查询携带大写盘符
    // （链接文本派生路径形态）
    const fs = makeFs({
      'c:/vault/a.md': '# A\n\n见 [[b]]。\n',
      'c:/vault/b.md': '# B\n',
    })
    const { service } = makeService(fs)
    await service.initialize([{ fsPath: 'c:/vault', uri: 'file:///c%3A/vault' }])
    await vi.advanceTimersByTimeAsync(1)
    const back = await service.backlinksOf('C:/vault/b.md')
    expect(itemsOf(back).map((i) => i.sourceRelPath)).toEqual(['a.md'])
  })

  it('POSIX 宿主：大小写恒区分（身份门不折叠，精确语义保持，#562）', async () => {
    const fs = makeFs({
      '/vault/源.md': '# 源\n\n见 [[/Ext/X.md]]。\n',
      '/Ext/X.md': '# 外\n',
    })
    const { service } = makeService(fs, { isWindowsHost: false })
    await service.initialize([{ fsPath: '/vault', uri: 'file:///vault' }])
    await vi.advanceTimersByTimeAsync(1)
    // 登记形态精确命中
    const same = service.renameCandidatesOf('/Ext/X.md')
    expect(same.status).toBe('ready')
    // 大小写不同在 POSIX 是不同文件：不得折叠命中
    const drifted = service.renameCandidatesOf('/ext/x.md')
    expect(drifted.status).toBe('outside')
  })

  it('折叠缓存失效：增量登记的外部新形态立即可漂移命中（#562）', async () => {
    const fs = makeFs({ 'C:/vault/占位.md': '# 占\n' })
    const { service, scan } = makeService(fs)
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    await vi.advanceTimersByTimeAsync(1)
    // 先触发一次折叠慢路径（此刻无外部登记，绝对键缓存以空集建立）
    expect(service.renameCandidatesOf('e:/外部/新目标.md').status).toBe('outside')
    // 后写入：外部目标 + 大写盘符引用（watcher 增量通道 → registerExternalTargets
    // 登记新绝对键——登记点必须失效缓存，否则漂移查询恒 outside）
    fs.files.set('E:/外部/新目标.md', '# 外\n')
    fs.stats.set('E:/外部/新目标.md', { mtimeMs: 1_700_000_100_000, size: 4 })
    fs.files.set('C:/vault/后写源.md', '# 源\n\n见 [[E:/外部/新目标.md]]。\n')
    fs.stats.set('C:/vault/后写源.md', { mtimeMs: 1_700_000_100_000, size: 30 })
    scan.emit('C:/vault/后写源.md')
    await vi.advanceTimersByTimeAsync(2_000)
    const cands = service.renameCandidatesOf('e:/外部/新目标.md')
    expect(cands.status).toBe('ready')
    if (cands.status === 'ready') {
      expect(cands.incoming.map((g) => g.fsPath)).toEqual(['C:\\vault\\后写源.md'])
    }
  })

  it('折叠缓存失效：核验删除的外部条目立即退 outside（陈旧键集不得假阳性，#562）', async () => {
    const fs = makeFs({
      'C:/vault/源.md': '# 源\n\n见 [[E:/外部/资料.md]]。\n',
      'E:/外部/资料.md': '# 外\n',
    })
    const { service } = makeService(fs)
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    await vi.advanceTimersByTimeAsync(1)
    // 先触发缓存构建（键集含 e:/外部/资料.md 的 fold 形态）
    expect(service.renameCandidatesOf('e:/外部/资料.md').status).toBe('ready')
    // 外部删除：verifyRoot externals 段移除绝对条目（删除点必须失效缓存，
    // 否则身份门仍命中陈旧键集 → 假阳性 ready）
    fs.files.delete('E:/外部/资料.md')
    fs.stats.delete('E:/外部/资料.md')
    await service.verifyNow()
    expect(service.renameCandidatesOf('e:/外部/资料.md').status).toBe('outside')
  })

  it('评审 F1：跨根与外部目标的更名引用者跨根分区收集（rename 候选含他根来源）', async () => {
    const fs = makeFs({
      'C:/vaultA/源.md': '# 源\n\n见 [[C:/vaultB/笔记.md]] 与 [[E:/外部/资料.md]]。\n',
      'C:/vaultB/笔记.md': '# B\n',
      'E:/外部/资料.md': '# 外\n',
    })
    const { service } = makeService(fs)
    await service.initialize([
      { fsPath: 'C:/vaultA', uri: 'file:///c%3A/vaultA' },
      { fsPath: 'C:/vaultB', uri: 'file:///c%3A/vaultB' },
    ])
    await vi.advanceTimersByTimeAsync(1)
    // 跨根目标：引用边在根 A 分区（来源根），rename 候选须收集到根 A 来源
    const cross = service.renameCandidatesOf('C:/vaultB/笔记.md')
    expect(cross.status).toBe('ready')
    if (cross.status === 'ready') {
      expect(cross.incoming.map((g) => g.fsPath)).toEqual(['C:\\vaultA\\源.md'])
      expect(cross.incoming[0]!.edgeRootFsPath).toBe('C:/vaultA')
    }
    // 工作区外目标（仅被根 A 绝对引用登记）：不再整段 outside——仅有
    // 入链的外部目标参与更名更新
    const external = service.renameCandidatesOf('E:/外部/资料.md')
    expect(external.status).toBe('ready')
    if (external.status === 'ready') {
      expect(external.incoming.map((g) => g.fsPath)).toEqual(['C:\\vaultA\\源.md'])
    }
  })
})

describe('VaultIndexService：#556 T2 快照 v2 恢复迁移（轻量重建绝对身份）', () => {
  it('v2 快照恢复：相对 resolvedTarget 按根重建为绝对，旧规则断链短名边重判接通', async () => {
    // 第一轮：v3 服务建库，随后手工降级快照为 v2 形态（resolvedTarget 去
    // 根前缀）——模拟旧版本产物
    const fs = makeFs({
      'C:/vault/a.md': '# A\n\n见 [[b]] 与 [[目标]]。\n',
      'C:/vault/b.md': '# B\n',
      'C:/vault/资料/目标.md': '# 标\n',
    })
    const first = makeService(fs)
    await first.service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    await vi.advanceTimersByTimeAsync(1)
    // 手工把 CURRENT 代降级为 v2：manifest.formatVersion=2、片 v:2、
    // resolvedTarget 换回相对形态（重建 v2 语义产物）
    const base = STORE_BASE
    const current = first.storage.files.get(`${base}/CURRENT`)!
    const manifest = JSON.parse(first.storage.files.get(`${base}/${current}/manifest.json`)!)
    for (const shard of manifest.shards as Array<{ i: number }>) {
      const key = `${base}/${current}/shard-${String(shard.i).padStart(3, '0')}.json`
      const raw = JSON.parse(first.storage.files.get(key)!)
      raw.v = 2
      for (const row of raw.edges as number[][]) {
        if (row[6]! >= 0) {
          const identity = raw.names[row[6]!] as string
          row[6] = raw.names.indexOf(identity.slice('C:/vault/'.length))
        }
      }
      first.storage.files.set(key, JSON.stringify(raw))
    }
    manifest.formatVersion = 2
    first.storage.files.set(`${base}/${current}/manifest.json`, JSON.stringify(manifest))
    // 第二实例：v2 恢复 → 迁移 + 重判
    const second = new VaultIndexService(first.scan, first.storage, {
      storageRoot: 'C:/store', isWindowsHost: IS_WIN,
    })
    await second.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    await vi.advanceTimersByTimeAsync(1)
    // [[b]]（v2 已解析的相对身份）迁移为绝对身份
    const bBack = await second.backlinksOf('C:/vault/b.md')
    expect(itemsOf(bBack).map((i) => i.sourceRelPath)).toEqual(['a.md'])
    // [[目标]]（v2 旧规则下断链）经迁移重判后补查接通
    const tBack = await second.backlinksOf('C:/vault/资料/目标.md')
    expect(itemsOf(tBack).map((i) => i.sourceRelPath)).toEqual(['a.md'])
    // 迁移后下一次提交演进为 v3（commit 去抖后落盘）
    await vi.advanceTimersByTimeAsync(2_000)
    const currentAfter = first.storage.files.get(`${base}/CURRENT`)!
    const manifestAfter = JSON.parse(first.storage.files.get(`${base}/${currentAfter}/manifest.json`)!)
    expect(manifestAfter.formatVersion).toBe(3)
  })
})

describe('VaultIndexService：#556 T3 跳转侧补查查询与跨根反链合并', () => {
  it.each([true, false])('嵌套根大小写漂移：冷启动和就绪后均按最具体根查短名（Windows=%s）', async (isWindowsHost) => {
    const parent = isWindowsHost ? 'C:/vault' : '/vault'
    const child = parent + '/team'
    const inParent = { candidates: [parent + '/Test.md'], complete: true }
    const inChild = { candidates: [child + '/Test.md'], complete: true }
    const { service, scan } = makeService(makeFs({
      [parent + '/Test.md']: '# Parent',
      [child + '/Test.md']: '# Child',
    }), { isWindowsHost })
    const gate = makeGate4Test()
    const read = scan.readFileText.bind(scan)
    scan.readFileText = async (path) => {
      await gate.promise
      return read(path)
    }
    const init = service.initialize([parent, child].map((fsPath) => ({
      fsPath, uri: isWindowsHost ? 'file:///' + fsPath : 'file://' + fsPath,
    })))
    const lookup = (dir: string) => service.shortnameLookup(parent + '/' + dir + '/B.md', 'Test.md')
    await vi.advanceTimersByTimeAsync(0)
    const parentState = service.maintenanceInfo().roots[0]
    const cold = [lookup('team'), lookup('TEAM'), lookup('TEAM-other')]
    gate.resolve()
    await init
    const ready = [lookup('team'), lookup('TEAM'), lookup('TEAM-other')]
    service.dispose()
    expect(parentState).toMatchObject({ hasData: false, catalogComplete: true })
    expect(cold).toEqual([null, isWindowsHost ? null : inParent, inParent])
    expect(ready).toEqual([inChild, isWindowsHost ? inChild : inParent, inParent])
  })

  it.each([true, false])('冷启动正文读取挂起时短名按已发布清单裁决（完整=%s），更名仍未就绪', async (complete) => {
    const source = 'C:/vault/项目/来源.md'
    const target = 'C:/vault/目标笔记.md'
    const { service, scan } = makeService(makeFs({ [source]: '[[目标笔记]]', [target]: '# 目标', 'C:/vault/私密/x.md': '' }))
    if (!complete) scan.inaccessibleDirs.add('C:/vault/私密')
    const gate = makeGate4Test()
    const read = scan.readFileText.bind(scan)
    scan.readFileText = async (path) => {
      await gate.promise
      return read(path)
    }
    const init = service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    try {
      expect(service.shortnameLookup(source, '目标笔记.md')).toBeNull() // 已登记根，尚未发布清单
      await vi.advanceTimersByTimeAsync(0)
      expect(service.maintenanceInfo().roots[0]).toMatchObject({
        hasData: false, scanning: true, catalogScanning: false, catalogComplete: complete,
      })
      expect(service.renameCandidatesOf(target).status).toBe('not-ready')
      const found = service.shortnameLookup(source, '目标笔记.md')
      expect(found).toEqual({ candidates: [target], complete })
      expect(shortnameLookupResolution(found!)).toEqual(complete ? { kind: 'target', fsPath: target } : { kind: 'pending' })
    } finally {
      gate.resolve()
      await init
      service.dispose()
    }
  })

  it('shortnameLookup：按来源根分区查 catalog 倒排；索引未建/来源无根返回 null（不作 fs 补查）', async () => {
    const fs = makeFs({
      'C:/vault/项目/来源.md': '# 源\n',
      'C:/vault/资料/目标.md': '# 标\n',
    })
    const { service } = makeService(fs)
    // 索引未建立（未 initialize）：无补查数据面——null（消费方不注入补查）
    expect(service.shortnameLookup('C:/vault/项目/来源.md', '目标.md')).toBeNull()
    await service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    await vi.advanceTimersByTimeAsync(1)
    expect(service.shortnameLookup('C:/vault/项目/来源.md', '目标.md')).toEqual({
      candidates: ['C:/vault/资料/目标.md'],
      complete: true,
    })
    // 查询键为完整 basename：带扩展名直查
    expect(service.shortnameLookup('C:/vault/项目/来源.md', '目标')).toEqual({
      candidates: [],
      complete: true,
    })
    // 来源不在任何根分区：null（不猜其他根）
    expect(service.shortnameLookup('D:/elsewhere/a.md', '目标.md')).toBeNull()
  })

  it('shortnameLookup：多候选与不完整清单如实透传（歧义/pending 分态由消费方经 vaultLink 映射）', async () => {
    const fs = makeFs({
      'C:/vault/项目/来源.md': '# 源\n',
      'C:/vault/资料/目标.md': '# 标\n',
      'C:/vault/归档/目标.md': '# 二\n',
    })
    const ctx = makeService(fs)
    await ctx.service.initialize([{ fsPath: 'C:/vault', uri: 'file:///c%3A/vault' }])
    await vi.advanceTimersByTimeAsync(1)
    const ambiguous = ctx.service.shortnameLookup('C:/vault/项目/来源.md', '目标.md')!
    expect(ambiguous.candidates.sort()).toEqual(['C:/vault/归档/目标.md', 'C:/vault/资料/目标.md'])
    expect(ambiguous.complete).toBe(true)
    // 清单不完整：complete=false 如实透传（唯一候选不声明唯一）
    ;(ctx.scan as unknown as { inaccessibleDirs: Set<string> }).inaccessibleDirs.add('C:/vault/私密')
    fs.files.set('C:/vault/私密/占位.md', '# 私\n')
    fs.stats.set('C:/vault/私密/占位.md', { mtimeMs: 1_700_000_300_000, size: 4 })
    await ctx.service.verifyNow()
    expect(ctx.service.shortnameLookup('C:/vault/项目/来源.md', '目标.md')!.complete).toBe(false)
  })

  // ---- #556 收口：身份域 → 宿主 fsPath 转换契约（集成 s4 补查命中形态
  // 断裂的根因钉住——跳转日志期望宿主反斜杠形态，索引身份是 `/` 抽象域，
  // 宿主接线层转换；既有 `/` 形态 fixture 与真实宿主形态脱节曾掩盖断裂） ----

  it('vaultIdentityToFsPath：`/` 身份域转宿主形态（Windows 反斜杠/POSIX 原样），与索引归一互逆', () => {
    expect(vaultIdentityToFsPath('c:/Users/64487/目标笔记.md', true)).toBe('c:\\Users\\64487\\目标笔记.md')
    expect(vaultIdentityToFsPath('c:/vault/子 目录/目标 二.md', true)).toBe('c:\\vault\\子 目录\\目标 二.md')
    // POSIX：身份域即宿主域，恒等
    expect(vaultIdentityToFsPath('/home/u/vault/目标.md', false)).toBe('/home/u/vault/目标.md')
    // 互逆：转换结果再经索引归一回到同一身份（往返无损）
    expect(normalizeSeparators(vaultIdentityToFsPath('c:/a/b.md', true))).toBe('c:/a/b.md')
  })

  it('shortnameLookup：真实 Windows 反斜杠根注册下候选仍为 `/` 身份域（转换责任在宿主接线层）', async () => {
    // FakeFs 键域为 `/` 形态（NTFS 对两种分隔符形态同样接受——真实宿主
    // 扫描端口返回磁盘真实形态，此处以 `/` 键 + 反斜杠根注册/查询模拟
    // 「宿主反斜杠输入 × 索引身份域」的真实混布）
    const fs = makeFs({
      'c:/vault/子 目录/来源.md': '# 源\n',
      'c:/vault/目标笔记.md': '# 标\n',
    })
    const { service } = makeService(fs, { isWindowsHost: true })
    await service.initialize([{ fsPath: 'c:\\vault', uri: 'file:///c%3A/vault' }])
    await vi.advanceTimersByTimeAsync(1)
    const found = service.shortnameLookup('c:\\vault\\子 目录\\来源.md', '目标笔记.md')!
    // 内部 API 契约：恒为身份域（`/` 分隔）——宿主接线层消费时转换
    expect(found).toEqual({ candidates: ['c:/vault/目标笔记.md'], complete: true })
    // 接线层转换后即跳转日志期望的宿主形态
    expect(found.candidates.map((id) => vaultIdentityToFsPath(id, true))).toEqual(['c:\\vault\\目标笔记.md'])
  })

  it('跨根绝对目标反链：目标根分区外的来源根身份桶并入（#556 T2 移交）', async () => {
    const fs = makeFs({
      'C:/vaultA/源.md': '# 源\n\n见 [[C:/vaultB/笔记.md]]。\n',
      'C:/vaultB/笔记.md': '# B\n',
      'C:/vaultB/本地.md': '# 本\n\n也见 [[笔记]]。\n',
    })
    const { service } = makeService(fs)
    await service.initialize([
      { fsPath: 'C:/vaultA', uri: 'file:///c%3A/vaultA' },
      { fsPath: 'C:/vaultB', uri: 'file:///c%3A/vaultB' },
    ])
    await vi.advanceTimersByTimeAsync(1)
    // 目标在 B 根：B 根自身短名边（本地.md）+ A 根绝对身份边（源.md）都计入
    const back = await service.backlinksOf('C:/vaultB/笔记.md')
    expect(itemsOf(back).map((i) => i.sourceFsPath).sort()).toEqual([
      'C:\\vaultA\\源.md',
      'C:\\vaultB\\本地.md',
    ])
  })

  it('跨根同名不串：他根 basename 断链兜底不并入（补查限来源所属根）', async () => {
    const fs = makeFs({
      // A 根：断链 [[断名]]（A 根无同名文件）+ 绝对链到 B 根
      'C:/vaultA/源.md': '# 源\n\n见 [[C:/vaultB/笔记.md]] 与 [[断名]]。\n',
      // B 根：笔记.md（绝对目标）与 断名.md（B 根内 [[断名]] 解析命中）
      'C:/vaultB/笔记.md': '# 笔\n',
      'C:/vaultB/断名.md': '# 占\n',
      'C:/vaultB/他文.md': '# 他\n\n见 [[断名]]。\n',
    })
    const { service } = makeService(fs)
    await service.initialize([
      { fsPath: 'C:/vaultA', uri: 'file:///c%3A/vaultA' },
      { fsPath: 'C:/vaultB', uri: 'file:///c%3A/vaultB' },
    ])
    await vi.advanceTimersByTimeAsync(1)
    // B 根 断名.md 的反链：只有 B 根内解析边（他文.md）；A 根断链 [[断名]]
    // 不跨根串入（A 根短名补查永远不可能命中 B 根文件）
    const back = await service.backlinksOf('C:/vaultB/断名.md')
    expect(itemsOf(back).map((i) => i.sourceFsPath)).toEqual(['C:\\vaultB\\他文.md'])
    // 绝对目标合并查询不受影响：A 根身份桶照常并入
    const abs = await service.backlinksOf('C:/vaultB/笔记.md')
    expect(itemsOf(abs).map((i) => i.sourceFsPath)).toEqual(['C:\\vaultA\\源.md'])
  })

  it('外部目标（无根分区）：贡献根只按身份桶并入，根内 basename 断链兜底不跨边界串', async () => {
    const fs = makeFs({
      // A 根：绝对链到工作区外 + 断链 [[笔记]]（A 根无同名文件）
      'C:/vaultA/源.md': '# 源\n\n见 [[D:/outside/笔记.md]] 与 [[笔记]]。\n',
      'D:/outside/笔记.md': '# 外\n',
    })
    const { service } = makeService(fs)
    await service.initialize([{ fsPath: 'C:/vaultA', uri: 'file:///c%3A/vaultA' }])
    await vi.advanceTimersByTimeAsync(1)
    // 外部目标的反链：只有绝对身份边；A 根断链 [[笔记]] 按 basename 兜底
    // 不串入（根内短名不可能解析到工作区外目标）
    const back = await service.backlinksOf('D:/outside/笔记.md')
    expect(itemsOf(back).map((i) => i.sourceFsPath)).toEqual(['C:\\vaultA\\源.md'])
  })
})
