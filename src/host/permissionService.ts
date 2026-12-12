import * as path from 'node:path'
import { createHmac, randomUUID } from 'node:crypto'
import type { PermissionExpansion, PermissionOperation, PermissionRow, PermissionScope, PermissionTarget } from '../shared/permissions'

/** 所有路径和使用方都从宿主绑定点取得。调用方在实际访问前仍须复核真实路径和来源租约。 */
export interface PermissionRequest {
  consumer: string
  operation: PermissionOperation
  source: string
  target: string
  /** 仅执行记录携带；多调用名、文件身份或固定参数变化均不继承旧授权。 */
  program?: string
}

export interface PermissionGrant extends PermissionRequest {
  host: string
  kind: PermissionTarget
  /** 省略兼容 #794 的单篇图片记录；扩大后仍保留原始来源。 */
  scope?: PermissionScope
  workspace?: string
}

export interface PermissionChange {
  id: number
  consumer: string
  operation: PermissionOperation
  revoked: boolean
  /** 供在途操作判断当前失效事件是否触及自己，避免取消无关任务。 */
  affects(request: PermissionRequest): boolean
}

interface PermissionStore {
  read(): PermissionGrant[]
  write(records: PermissionGrant[]): PromiseLike<void>
}

interface PermissionSnapshot {
  writer: string
  revision: number
  records: PermissionGrant[]
}

/** VS Code 1.82 可能在第二次 update 已成功后才回送第一次的全量快照。
 * 只忽略已处理的写入，不按内容去重：另一窗口确实可以撤销回一模一样的列表。 */
export function permissionStore(state: {
  get(key: string): unknown
  update(key: string, value: unknown): PromiseLike<void>
}): PermissionStore {
  const key = 'vsidian.imageAccess.v1'
  const writer = randomUUID()
  const seen = new Map<string, number>()
  let current: PermissionGrant[] = []
  return {
    read() {
      const value = state.get(key) as PermissionSnapshot | PermissionGrant[] | undefined
      // 首次写入前兼容旧版数组。升级后的空表也有版本，旧回显不能复活已撤销项。
      if (Array.isArray(value)) {
        if (!seen.size) current = value
      } else if (!value || typeof value.writer !== 'string' || !Number.isSafeInteger(value.revision) ||
          !Array.isArray(value.records)) {
        current = []
      } else if (value.revision > (seen.get(value.writer) ?? 0)) {
        seen.set(value.writer, value.revision)
        current = value.records
      }
      return current
    },
    async write(records) {
      const revision = (seen.get(writer) ?? 0) + 1
      // update 可能先更新内存再报告失败；这次写入的回显不作为另一个窗口的授权。
      seen.set(writer, revision)
      await state.update(key, { writer, revision, records })
      current = records
    },
  }
}

// 防止控制/双向重排字符在确认框中伪装实际路径或使用方。
export const unsafePermissionText = /[\x00-\x1f\x7f\u2028-\u202e\u2066-\u2069]/
function validPath(file: string): boolean {
  return typeof file === 'string' && path.isAbsolute(file) && path.normalize(file) === file && !unsafePermissionText.test(file)
}

function inside(root: string, file: string): boolean {
  const rel = path.relative(root, file)
  return !!rel && !path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep)
}

function validRecord(r: PermissionGrant): boolean {
  if (!r || typeof r.consumer !== 'string' || !r.consumer || unsafePermissionText.test(r.consumer) ||
      !validPath(r.source) || !validPath(r.target)) return false
  if (r.operation === 'read' ? r.kind !== 'file' && r.kind !== 'directory'
      : r.operation !== 'execute' || r.kind !== 'program' || r.scope === 'global') return false
  switch (r.scope) {
    case undefined: case 'note': case 'global': case 'directory': return true
    case 'workspace': return !!r.workspace && validPath(r.workspace) && inside(r.workspace, r.source)
    default: return false
  }
}

function recordKey(r: PermissionGrant): string {
  return JSON.stringify([r.consumer, r.operation, r.source, r.scope ?? 'note', r.workspace, r.kind, r.target, r.program])
}

/** 本机权限表。记录号在本次激活内不复用，晚到的 UI 操作无法指向一条新权限。
 * 读取和执行独立匹配；一次性操作从不经过持久化接口。 */
export class PermissionService {
  private readonly records = new Map<number, PermissionGrant>()
  private readonly revoking = new Set<number>()
  private readonly listeners = new Set<(change: PermissionChange) => void>()
  private seq = 0
  private writes = Promise.resolve()
  private observed?: PermissionGrant[]
  private saving = false

  constructor(
    private readonly host: string,
    private readonly store: PermissionStore,
    private readonly workspaceOf: (source: string) => string | undefined,
  ) {
    this.refresh()
  }

  /** 对齐同机其他窗口已提交的记录。保留未变化项的本地编号，旧页不能扩大新记录。 */
  refresh(): void {
    // 读取会记下已消费的写入版本。保存尚未落定时不能先消费别的窗口的撤权。
    if (this.saving) return
    const stored = this.store.read()
    if (this.observed === stored) return
    this.observed = stored
    const fresh = new Map<string, PermissionGrant>()
    for (const r of Array.isArray(stored) ? stored : []) {
      if (r?.host === this.host && validRecord(r)) fresh.set(recordKey(r), r)
    }
    const removed: [number, PermissionGrant][] = []
    for (const [id, record] of this.records) {
      if (fresh.delete(recordKey(record))) continue
      this.records.delete(id)
      if (!this.revoking.has(id)) removed.push([id, record])
    }
    const added = [...fresh.values()].map(record => {
      const id = ++this.seq
      this.records.set(id, record)
      return { id, record }
    })
    for (const [id, record] of removed) this.changed(id, record, true)
    for (const { id, record } of added) this.changed(id, record)
  }

  onChange(listener: (change: PermissionChange) => void): () => void {
    this.listeners.add(listener)
    return () => this.listeners.delete(listener)
  }

  /** 使用与授权记录一致的执行宿主身份做分区；只输出不透明缓存键，不生成可用于访问的凭据。 */
  cachePartition(consumer: string, source: string, ...identity: string[]): string {
    return createHmac('sha256', this.host).update(JSON.stringify(['renderer.v1', consumer, path.normalize(source), ...identity])).digest('hex')
  }

  private changed(id: number, record: PermissionGrant, revoked = false): void {
    const { consumer, operation } = record
    for (const listener of this.listeners) listener({
      id, consumer, operation, revoked, affects: request => this.matches(record, request),
    })
  }

  find(request: PermissionRequest): number | undefined {
    if (!validPath(request.source) || !validPath(request.target)) return
    this.refresh()
    for (const [id, r] of this.records) {
      if (!this.revoking.has(id) && this.matches(r, request)) return id
    }
  }

  private matches(r: PermissionGrant, request: PermissionRequest): boolean {
    if (r.operation !== request.operation || r.consumer !== request.consumer || r.program !== request.program) return false
    if (r.kind === 'directory' ? !inside(r.target, request.target) : r.target !== request.target) return false
    switch (r.scope) {
      case 'global': return true
      case 'workspace': return !!r.workspace && r.workspace === this.workspaceOf(request.source) && inside(r.workspace, request.source)
      case 'directory': return inside(path.dirname(r.source), request.source)
      default: return r.source === request.source
    }
  }

  private row(id: number, r: PermissionGrant): PermissionRow {
    const { consumer, operation, source, target, kind, scope = 'note' } = r
    const scopePath = scope === 'note' ? source : scope === 'directory' ? path.dirname(source)
      : scope === 'workspace' ? r.workspace : undefined
    const options: PermissionExpansion[] = []
    if (scope === 'note') options.push('directory')
    if (scope === 'note' || scope === 'directory') {
      const folder = this.workspaceOf(source)
      if (folder && validPath(folder) && inside(folder, source)) options.push('workspace')
    }
    if (operation === 'read' && scope !== 'global') options.push('global')
    return { id, consumer, operation, source, scope, scopePath, target, kind, options }
  }

  list(): PermissionRow[] {
    this.refresh()
    return [...this.records].filter(([id]) => !this.revoking.has(id)).map(([id, r]) => this.row(id, r))
  }

  /** 串行化读改写；失败不阻塞下一次保存，不覆盖同一存储里的其他宿主。 */
  private write<T>(update: () => Promise<T>): Promise<T> {
    const result = this.writes.then(() => {
      this.refresh()
      return update()
    })
    this.writes = result.then(() => {}, () => {})
    return result
  }

  private async save(id: number, next?: PermissionGrant): Promise<void> {
    const others = this.store.read().filter(item => item?.host !== this.host)
    const records = new Map(this.records)
    if (next) records.set(id, next)
    else records.delete(id)
    const snapshot = [...others, ...records.values()]
    this.saving = true
    try {
      await this.store.write(snapshot)
      this.observed = snapshot
      if (next) this.records.set(id, next)
      else this.records.delete(id)
    } finally {
      this.saving = false
      this.refresh()
    }
  }

  workspace(source: string): string | undefined {
    const root = this.workspaceOf(source)
    return root && validPath(root) && inside(root, source) ? root : undefined
  }

  /** 只有明确选择来源目录或工作区的程序许可才带编译根；不授予普通引用读取。 */
  compilationRoot(request: PermissionRequest): string | undefined {
    if (request.operation !== 'execute') return
    const id = this.find(request)
    const grant = id === undefined ? undefined : this.records.get(id)
    return grant?.scope === 'directory' ? path.dirname(grant.source)
      : grant?.scope === 'workspace' ? grant.workspace : undefined
  }

  /** 默认单篇。执行确认一次展示真实作用范围，避免先记单篇、再异步扩大。 */
  grant(request: PermissionRequest, kind: PermissionTarget, current = () => true,
    scope: 'note' | 'directory' | 'workspace' = 'note'): Promise<number | undefined> {
    const { consumer, operation, source, target } = request
    const grant: PermissionGrant = { host: this.host, consumer, operation, source, kind,
      target: kind === 'directory' ? path.dirname(target) : target }
    if (kind === 'program') {
      grant.program = request.program
      grant.scope = scope
      if (scope === 'workspace') grant.workspace = this.workspace(source)
    }
    return this.write(async () => {
      if (!current() || !validRecord(grant) || !validPath(target)) return
      if (grant.workspace && grant.workspace !== this.workspace(source)) return
      const existing = this.find(request)
      if (existing !== undefined) return existing
      const id = ++this.seq
      await this.save(id, grant)
      if (this.records.get(id) !== grant) return
      this.changed(id, grant)
      return id
    })
  }

  async expand(id: number, scope: PermissionExpansion, confirm: (next: PermissionRow) => PromiseLike<boolean>): Promise<boolean> {
    this.refresh()
    const record = this.records.get(id)
    if (!record || this.revoking.has(id) || !this.row(id, record).options.includes(scope)) return false
    const workspace = scope === 'workspace' ? this.workspaceOf(record.source) : undefined
    const next = { ...record, scope, workspace }
    if (!validRecord(next) || !await confirm(this.row(id, next))) return false
    return this.write(async () => {
      if (this.records.get(id) !== record || this.revoking.has(id) ||
          (workspace && workspace !== this.workspaceOf(record.source))) return false
      await this.save(id, next)
      if (this.records.get(id) !== next) return false
      if (!this.revoking.has(id)) this.changed(id, next)
      return true
    })
  }

  async revoke(id: number): Promise<boolean> {
    this.refresh()
    const record = this.records.get(id)
    if (!record || this.revoking.has(id)) return false
    // 先关读口、通知消费者清场，再等写盘；失败恢复权威态并由设置页提示。
    this.revoking.add(id)
    this.changed(id, record, true)
    try {
      await this.write(() => this.save(id))
      return true
    } finally {
      this.revoking.delete(id)
      const remaining = this.records.get(id)
      if (remaining) this.changed(id, remaining)
    }
  }
}
