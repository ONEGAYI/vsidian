import { access, constants, mkdir, readFile, realpath, rename, stat, unlink, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import type { BigIntStats } from 'node:fs'
import { basename, delimiter, dirname, isAbsolute, join, normalize, relative, resolve, sep } from 'node:path'
import { isProgramProfile, type AddonProgramProfile } from '../../shared/rendererExecution'
import {
  isToolName, type AddonToolManager, type AddonToolState, type ToolCandidate, type ToolCommand, type ToolReply,
} from '../../shared/addonTools'

interface ToolPorts {
  readonly host: string
  readonly remote: boolean
  readonly identity: string
  path(): string
  blockedRoots(): string[]
  get(key: string): unknown
  update(key: string, value: unknown): PromiseLike<void>
  reveal(path: string): PromiseLike<void>
}

/** 供宿主执行服务复核；不是授权。保留原路径的程序名（多调用名程序）与真实授权目标。 */
interface ToolLocation {
  path: string
  realPath: string
  identity: string
}

/** VS Code 1.82 的 globalState 在连续保存后会回放旧的整表快照。程序路径按执行机、
 * 组件、工具分别原子落盘，避免丢失先前选择；未迁移的旧配置仍从原键读取。 */
export function toolLocationStore(root: string, legacy: { get(key: string): unknown }): Pick<ToolPorts, 'get' | 'update'> {
  // 用定长分段的十六进制编码，避免大小写碰撞、保留名和路径字符。
  const file = (key: string) => join(root, 'tool-paths', ...Buffer.from(key).toString('hex').match(/.{1,120}/g)!, 'path.json')
  return {
    async get(key) {
      try { return JSON.parse(await readFile(file(key), 'utf8')) }
      catch (error) {
        return (error as NodeJS.ErrnoException).code === 'ENOENT' ? legacy.get(key) : undefined
      }
    },
    async update(key, value) {
      const target = file(key)
      const temp = join(dirname(target), randomUUID() + '.tmp')
      await mkdir(dirname(target), { recursive: true })
      try {
        await writeFile(temp, JSON.stringify(value), { flag: 'wx', mode: 0o600 })
        await rename(temp, target)
      } catch (error) {
        await unlink(temp).catch(() => {})
        throw error
      }
    },
  }
}

export interface RendererProgram extends ToolLocation {
  readonly profile: AddonProgramProfile
  readonly runtimeIdentity: readonly string[]
  readonly runtimeRoot: string
}

export const toolFileIdentity = (info: BigIntStats) => [info.dev, info.ino, info.size, info.mtimeNs, info.ctimeNs].join(':')

const windows = process.platform === 'win32'
const filename = (tool: string) => windows ? tool + '.exe' : tool
const canonical = (name: string) => windows ? name.toLowerCase() : name

function absolute(path: string) {
  // Windows 禁止设备、UNC、盘符相对路径和备用数据流。绝不把空 PATH 段解释为当前目录。
  return !/[\x00-\x1f]/.test(path) && (windows ? /^[a-z]:[\\/][^:]*$/i.test(path) : isAbsolute(path))
}

function excluded(path: string, roots: string[]) {
  return roots.some(root => {
    const rel = relative(root, path)
    return !isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + sep)
  })
}

function candidate({ path }: ToolLocation): ToolCandidate {
  for (const part of dirname(path).split(sep).reverse()) {
    const match = /(?:^|[-_])v?(\d+(?:\.\d+){1,3}|20\d\d)$/i.exec(part)
    if (match) return { path, versionHint: match[1] }
  }
  return { path }
}

/** 一次组件注册一份。只找文件，不启动候选（包括 --version），不写授权和工作区设置。 */
export class AddonToolSession {
  private readonly tools = new Map<string, AddonProgramProfile | undefined>()
  private readonly resolvers = new Map<string, Parameters<NonNullable<AddonToolManager['registerDynamic']>>[2]>()
  private readonly listeners = new Set<(state: AddonToolState) => void>()
  private readonly saveEpoch = new Map<string, number>()
  private disposed = false

  constructor(private readonly addonId: string, private readonly ports: ToolPorts,
    private readonly fault: (error: unknown) => void) {}

  readonly manager: AddonToolManager = {
    register: (tool, profile) => {
      if (this.disposed || !isToolName(tool) || this.tools.has(tool)) return false
      if (profile !== undefined && !isProgramProfile(profile)) return false
      this.tools.set(tool, profile && {
        args: [...profile.args], runtime: [...(profile.runtime ?? [])],
        runtimePaths: Object.fromEntries(Object.entries(profile.runtimePaths ?? {}).map(([key, paths]) => [key, [...paths]])),
        windowsRuntimeAlias: profile.windowsRuntimeAlias,
      })
      return true
    },
    registerDynamic: (tool, profile, resolveRuntime) => {
      if (typeof resolveRuntime !== 'function' || !profile || !this.manager.register(tool, profile)) return false
      this.resolvers.set(tool, resolveRuntime)
      return true
    },
    check: async tool => (await this.installation(tool, true))?.state,
    onChanged: listener => {
      if (!this.disposed) this.listeners.add(listener)
      return { dispose: () => this.listeners.delete(listener) }
    },
  }

  dispose() {
    this.disposed = true
    this.tools.clear()
    this.resolvers.clear()
    this.saveEpoch.clear()
    this.listeners.clear()
  }

  private key(tool: string) {
    return 'vsidian.tools.v1.' + JSON.stringify([this.ports.identity, this.addonId, tool])
  }

  private async blockedRoots() {
    const roots = this.ports.blockedRoots()
    return roots.concat(await Promise.all(roots.map(path => realpath(path).catch(() => path))))
  }

  private async inspect(tool: string, path: string, roots: string[]): Promise<ToolLocation | undefined> {
    if (!absolute(path) || canonical(basename(path)) !== canonical(filename(tool)) || excluded(path, roots)) return
    try {
      const realPath = await realpath(path)
      if (!absolute(realPath) || excluded(realPath, roots) || (windows && !/\.exe$/i.test(realPath))) return
      const info = await stat(realPath, { bigint: true })
      if (!info.isFile()) return
      await access(realPath, constants.X_OK)
      const identity = toolFileIdentity(info)
      return { path, realPath, identity }
    } catch { return undefined }
  }

  private async detect(tool: string): Promise<ToolCandidate[]> {
    const roots = await this.blockedRoots()
    const dirs = this.ports.path().split(delimiter).map(dir => dir.replace(/^"(.+)"$/, '$1')).filter(absolute)
    const found = await Promise.all([...new Set(dirs)].map(dir => this.inspect(tool, join(dir, filename(tool)), roots)))
    const seen = new Set<string>()
    const candidates: ToolCandidate[] = []
    for (const item of found) {
      if (!item || seen.has(canonical(item.realPath))) continue
      seen.add(canonical(item.realPath))
      candidates.push(candidate(item))
    }
    return candidates
  }

  private async check(tool: string): Promise<{ state: AddonToolState; location?: ToolLocation } | undefined> {
    if (!this.tools.has(tool)) return
    const { host, remote } = this.ports
    const key = this.key(tool)
    const saved = await this.ports.get(key) as ToolLocation | undefined
    if (!saved || typeof saved.path !== 'string') return { state: { tool, host, remote, status: 'unconfigured' } }
    const path = saved.path
    const live = await this.inspect(tool, path, await this.blockedRoots())
    if (!this.tools.has(tool)) return
    // 另一窗口可能在文件复核期间换掉配置，旧路径即使完好也不再交给执行方。
    const latest = await this.ports.get(key) as ToolLocation | undefined
    if (!latest || latest.path !== path || latest.realPath !== saved.realPath || latest.identity !== saved.identity) {
      return { state: { tool, host, remote, path: latest?.path, status: latest ? 'changed' : 'unconfigured' } }
    }
    const status = !live ? 'unavailable'
      : live.realPath !== saved.realPath || live.identity !== saved.identity ? 'changed' : 'available'
    return { state: { tool, host, remote, path, status }, location: status === 'available' ? live : undefined }
  }

  /** V12 只传本组件登记的名称。调用前后仍须核对来源、执行权限、文件身份与运行代次。 */
  async resolve(tool: string): Promise<ToolLocation | undefined> {
    return (await this.check(tool))?.location
  }

  /** 只接受组件宿主声明、用户已保存的组合。安装清单最多从 bin/<平台> 回到安装根。 */
  async program(tool: string): Promise<RendererProgram | undefined> {
    return (await this.installation(tool))?.program
  }

  private async expanded(tool: string, path: string, base: AddonProgramProfile, refresh: boolean) {
    const resolveRuntime = this.resolvers.get(tool)
    if (!resolveRuntime) return base
    try {
      const extra = await resolveRuntime(path, refresh)
      if (!Array.isArray(extra) || extra.length > 4096) return
      const profile = { ...base, runtime: [...(base.runtime ?? []), ...extra] }
      return isProgramProfile(profile) ? profile : undefined
    } catch { return undefined }
  }

  private async installation(tool: string, refresh = false): Promise<{
    state: AddonToolState; location?: ToolLocation; program?: RendererProgram
  } | undefined> {
    const checked = await this.check(tool)
    const registered = this.tools.get(tool)
    if (!checked?.location || !registered) return checked
    const { location } = checked
    const profile = await this.expanded(tool, location.path, registered, refresh)
    if (this.disposed) return
    const runtime = profile && await this.runtimeFiles(location, profile)
    if (this.tools.get(tool) !== registered) return
    // 发现失败也要复核，不能把旧安装的不可用状态通知给已经换路径的组件。
    if (this.resolvers.has(tool)) {
      const now = await this.check(tool)
      if (now?.location?.path !== location.path || now.location.realPath !== location.realPath ||
          now.location.identity !== location.identity) return
    }
    if (!profile || !runtime) return { state: { ...checked.state, status: 'unavailable' } }
    if ('missingRuntime' in runtime) return { ...checked, state: { ...checked.state, ...runtime } }
    return { ...checked, program: { ...location, profile, ...runtime } }
  }

  private async runtimeFiles(location: ToolLocation, profile: AddonProgramProfile) {
    const bin = dirname(location.path)
    const depth = canonical(basename(bin)) === 'bin' ? 1 : canonical(basename(dirname(bin))) === 'bin' ? 2 : 0
    const roots = await this.blockedRoots()
    const files = profile.runtime ?? []
    let runtimeRoot = bin
    const runtimeIdentity: string[] = []
    let size = 0n
    for (const file of files) {
      try {
        const target = resolve(bin, file)
        if (file.startsWith('../'.repeat(depth + 1)) || excluded(target, roots) ||
          relative(target, await realpath(target))) return { missingRuntime: file }
        const folder = resolve(bin, file.startsWith('../../') ? '../..' : file.startsWith('../') ? '..' : '.')
        if (dirname(folder) === folder) return { missingRuntime: file }
        if (folder.length < runtimeRoot.length) runtimeRoot = folder
        const info = await stat(target, { bigint: true })
        if (!info.isFile() || info.nlink !== 1n || (size += info.size) > 256_000_000n) return { missingRuntime: file }
        runtimeIdentity.push(toolFileIdentity(info))
      } catch { return { missingRuntime: file } }
    }
    return { runtimeRoot, runtimeIdentity }
  }

  async run(command: ToolCommand, current: () => boolean): Promise<ToolReply> {
    const { tool, action } = command
    const active = () => this.tools.has(tool) && current()
    if (!active()) return { error: 'unknown' }
    try {
      if (action === 'save') {
        const location = await this.inspect(tool, normalize(command.path), await this.blockedRoots())
        if (!location) return { error: 'invalid' }
        if (!active()) return { error: 'unknown' }
        await this.ports.update(this.key(tool), location)
        if (this.disposed) return { error: 'unknown' }
        // 同一路径重存也会刷新依赖。仅写入成功后淘汰在途复查，取消和写入失败不影响它。
        this.saveEpoch.set(tool, (this.saveEpoch.get(tool) ?? 0) + 1)
      }
      const epoch = this.saveEpoch.get(tool)
      const checked = await this.installation(tool, action === 'save' || action === 'check')
      if (!checked || !active() || this.saveEpoch.get(tool) !== epoch) return { error: 'unknown' }
      const { state, location } = checked
      if (action === 'detect') return { state, candidates: await this.detect(tool) }
      if (action === 'open') {
        if (!location) return { state, error: 'invalid' }
        await this.ports.reveal(location.path)
      } else {
        for (const listener of this.listeners) {
          try { void Promise.resolve(listener({ ...state })).catch(this.fault) } catch (error) { this.fault(error) }
        }
      }
      return { state }
    } catch { return { error: 'failed' } }
  }
}
