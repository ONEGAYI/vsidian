import * as path from 'node:path'
import { addonPermissionConsumer } from '../shared/permissions'
import { REFERENCE_MAX_BYTES, type ReferenceAction, type ReferenceResult } from '../shared/rendererReferences'
import { type PermissionRequest, type PermissionService, unsafePermissionText } from './permissionService'
import { readResourceSnapshot } from './resourceSnapshot'
import type { RendererDependency } from './rendererDependencies'

/** 由编辑器或导出会话核实的来源。current 覆盖当前页面、使用方、来源和内容版本。 */
export interface RendererOrigin {
  addonId: string
  source: string
  root: string
  current(): boolean
  /** 仅编辑器里的引用可尝试重新取得被宿主回收的文档，不能代替 current 和权限复查。 */
  reopen?(): Promise<void>
  /** 仅由宿主导出快照签发，限本次操作中已确认的精确请求。 */
  allowsOnce?(request: PermissionRequest): boolean
  track?(request: PermissionRequest): void
  readDependency?(reference: string, dependency: RendererDependency): void
}

export type ReferenceChoice = 'once' | 'file' | 'directory'

function resourcePath(source: string, reference: string): string | undefined {
  if (!reference || reference.trim() !== reference || unsafePermissionText.test(reference) ||
      /^[\\/]{2}/.test(reference)) return
  if (process.platform === 'win32') {
    if (/^[\\/]/.test(reference) || /^[a-z]:[^\\/]/i.test(reference)) return
    const rest = reference.replace(/^[a-z]:[\\/]/i, '')
    if (rest.split(/[\\/]/).some(s => s !== '.' && s !== '..' &&
      (/[<>:"|?*]|[.\s]$/.test(s) || /^(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(s)))) return
  } else if (/^[a-z][a-z0-9+.-]*:/i.test(reference)) return
  return path.resolve(path.dirname(source), reference)
}

function inside(root: string, file: string): boolean {
  const rel = path.relative(root, file)
  return !!rel && !path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep)
}

/** 宿主唯一读取口。越界只按使用方、来源、目标和 read 匹配；未确认前不访问磁盘。 */
export class RendererReferences {
  constructor(
    private readonly permissions: PermissionService,
    private readonly choose: (paths: { consumer: string; source: string; target: string; directory: string }) =>
      PromiseLike<ReferenceChoice | undefined>,
  ) {}

  /** 预检只解析路径，不探测文件。真正读取仍会复核来源、目标和当前授权。 */
  plan(origin: RendererOrigin, reference: string):
    { request: PermissionRequest; external: boolean } | { status: 'expired' | 'no-source' | 'denied' } {
    const { source, root, addonId } = origin
    if (!origin.current()) return { status: 'expired' }
    if (!source || !path.isAbsolute(source) || !path.isAbsolute(root)) return { status: 'no-source' }
    const target = resourcePath(source, reference)
    if (!target || !addonId || unsafePermissionText.test(addonId + source + root) ||
        !inside(root, source) || target === root) return { status: 'denied' }
    const consumer = addonPermissionConsumer(addonId)
    const request: PermissionRequest = { consumer, source, operation: 'read', target }
    return { request, external: !inside(root, target) }
  }

  async access(origin: RendererOrigin, reference: string, action: ReferenceAction): Promise<ReferenceResult> {
    const plan = this.plan(origin, reference)
    if ('status' in plan) return plan
    const { request, external } = plan
    const { source, target, consumer } = request
    origin.track?.(request)
    let revoked = false
    const stop = this.permissions.onChange(change => {
      if (change.revoked && change.affects(request)) revoked = true
    })
    const current = () => !revoked && origin.current()
    try {
      let grant = external ? this.permissions.find(request) : undefined
      if (!current()) return { status: 'expired' }
      const once = external && grant === undefined && origin.allowsOnce?.(request)
      let choice: ReferenceChoice | undefined = once ? 'once' : undefined
      if (external && grant === undefined && !once) {
        if (action !== 'request') return { status: 'permission-required' }
        choice = await this.choose({ consumer, source, target, directory: path.dirname(target) })
        if (!current()) return { status: 'expired' }
        if (!choice) return { status: 'denied' }
      }
      const allowed = () => current() && (once ? origin.allowsOnce?.(request) === true :
        !external || choice !== undefined || this.permissions.find(request) === grant)
      const result = await readResourceSnapshot(source, target, allowed, REFERENCE_MAX_BYTES, {
        rejectHardLinks: true, query: action === 'query',
      })
      if (!allowed()) return { status: 'expired' }
      if (result.status !== 'allowed') return { status: result.status === 'large' ? 'too-large' : result.status }
      if (choice && choice !== 'once') {
        grant = await this.permissions.grant(request, choice, current)
        if (!current() || grant === undefined || this.permissions.find(request) !== grant) return { status: 'expired' }
      }
      if (action === 'query') return { status: 'allowed' }
      // 请求表还包括未获准的引用。只有已交付字节且仍能独立复查授权的依赖可订阅。
      if (choice !== 'once') origin.readDependency?.(reference, {
        source, target, version: result.version, reopen: origin.reopen,
        current: () => origin.current() && (!external || this.permissions.find(request) === grant),
      })
      return { status: 'allowed', data: result.bytes.toString('base64') }
    } catch {
      return { status: 'inaccessible' }
    } finally {
      stop()
    }
  }
}
