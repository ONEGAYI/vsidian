import type { AddonProgramProfile } from './rendererExecution'

/** #801 只报告路径状态，不是程序的执行许可。 */
export interface AddonToolState {
  readonly tool: string
  readonly host: string
  readonly remote: boolean
  readonly status: 'unconfigured' | 'available' | 'unavailable' | 'changed'
  /** 保存过的完整路径。程序不再可用时保留，方便更正。 */
  readonly path?: string
  /** 路径已核验，但登记的某项运行文件缺失或不可用；只报告清单中的相对名称。 */
  readonly missingRuntime?: string
}

/** 宿主的 setup 代次内有效。手动停用不影响配置；不接受工作区路径、参数或命令行。 */
export interface AddonToolManager {
  /** 不带目录和扩展名的程序名；重复、非法或代次已释放时拒绝。 */
  register(tool: string, profile?: AddonProgramProfile): boolean
  /** 按已核验的执行机程序路径补充相对安装文件。保存、检查时 refresh 为 true。
   * 与固定项合并后共用路径、数量和大小限制；结果以及文件身份参与授权。 */
  registerDynamic?(tool: string, profile: AddonProgramProfile,
    resolveRuntime: (path: string, refresh: boolean) => Promise<readonly string[]>): boolean
  /** 复核本宿主已保存的路径和登记的运行文件。未登记或已释放时返回 undefined。 */
  check(tool: string): Promise<AddonToolState | undefined>
  /** 设置页保存或重新检测后通知。 */
  onChanged(listener: (state: AddonToolState) => void): { dispose(): void }
}

// 以下为设置页内部协议。仅 save 接收路径；绝不按 Webview 指定的搜索目录探测。
export type ToolCommand =
  | { action: 'check' | 'detect' | 'open'; tool: string }
  | { action: 'save'; tool: string; path: string }

export interface ToolCandidate {
  path: string
  /** 只能确定安装目录中的版本线索，不能作为实际程序版本或用于授权。 */
  versionHint?: string
}

export interface ToolReply {
  state?: AddonToolState
  candidates?: ToolCandidate[]
  error?: 'unknown' | 'invalid' | 'failed'
}

export function isToolName(value: unknown): value is string {
  return typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_+-]{0,79}$/.test(value)
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

export function isToolCommand(value: unknown): value is ToolCommand {
  if (!record(value) || !isToolName(value.tool)) return false
  return value.action === 'save'
    ? typeof value.path === 'string' && value.path.length <= 32767
    : value.path === undefined && (value.action === 'check' || value.action === 'detect' || value.action === 'open')
}

export function isToolReply(value: unknown): value is ToolReply {
  if (!record(value)) return false
  const { state, candidates, error } = value
  return (error === undefined || error === 'unknown' || error === 'invalid' || error === 'failed') &&
    (state === undefined ? error !== undefined : record(state) && isToolName(state.tool) &&
      typeof state.host === 'string' && typeof state.remote === 'boolean' &&
      ['unconfigured', 'available', 'unavailable', 'changed'].some(status => state.status === status) &&
      (state.path === undefined || typeof state.path === 'string') &&
      (state.missingRuntime === undefined ||
        (state.status === 'available' && typeof state.missingRuntime === 'string' && state.missingRuntime.length > 0))) &&
    (candidates === undefined || (Array.isArray(candidates) && candidates.every(c => record(c) &&
      typeof c.path === 'string' && (c.versionHint === undefined || typeof c.versionHint === 'string'))))
}
