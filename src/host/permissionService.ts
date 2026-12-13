import * as path from 'node:path'
import { createHmac, randomUUID } from 'node:crypto'
import { isToolName } from '../shared/addonTools'
import { permissionGroupKey, permissionTargets, type PermissionExpansion, type PermissionOperation, type PermissionRow,
  type PermissionScope, type PermissionTarget } from '../shared/permissions'

/** 所有路径和使用方都从宿主绑定点取得。调用方在实际访问前仍须复核真实路径和来源租约。 */
export interface PermissionRequest {
  consumer: string
  operation: PermissionOperation
  source: string
  target: string
  /** 仅执行记录携带；多调用名、文件身份或固定参数变化均不继承旧授权。 */
  program?: string
}

interface CommittedGrant extends PermissionRequest {
  host: string
  kind: PermissionTarget
  /** 标记新增程序所属的一次确认。只用于回执隔离和失败回收，不作为授权匹配依据。 */
  batchId?: string
  tool?: string
  entryPath?: string
  /** 省略兼容 #794 的单篇图片记录；扩大后仍保留原始来源。 */
  scope?: PermissionScope
  workspace?: string
}

// 暂存项使用独立类型，旧版也会因 kind 不匹配而拒绝。
export type PermissionGrant = CommittedGrant | (Omit<CommittedGrant, 'kind'> & {
  kind: 'pending-program'
  batchId: string
})

export interface PermissionChange {
  id: number
  consumer: string
  operation: PermissionOperation
  revoked: boolean
  /** 供在途操作判断当前失效事件是否触及自己，避免取消无关任务。 */
  affects(request: PermissionRequest): boolean
}

interface PermissionStore {
  read(mode?: 'recovery'): PermissionGrant[]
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
    read(mode) {
      const value = state.get(key) as PermissionSnapshot | PermissionGrant[] | undefined
      // 首次写入前兼容旧版数组。升级后的空表也有版本，旧回显不能复活已撤销项。
      if (Array.isArray(value)) {
        if (!seen.size) current = value
      } else if (!value || typeof value.writer !== 'string' || !Number.isSafeInteger(value.revision) ||
          !Array.isArray(value.records)) {
        current = []
      } else if (mode === 'recovery' && value.writer === writer && value.revision === seen.get(writer)) {
        // 仅供失败回收检查本次 update 已改写的可读值。正常读取仍屏蔽失败回显。
        return value.records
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

function validRecord(r: PermissionGrant): r is CommittedGrant {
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

function recordKey(r: CommittedGrant): string {
  return JSON.stringify([r.consumer, r.operation, r.source, r.scope ?? 'note', r.workspace, r.kind, r.target, r.program])
}

// 同一扩展宿主内多个读取实例可能共享先更新、后回执的存储。未获成功回执前不接受该批次。
const unconfirmedBatches = new Set<string>()

/** 本机权限表。记录号在本次激活内不复用，晚到的 UI 操作无法指向一条新权限。
 * 读取和执行独立匹配；一次性操作从不经过持久化接口。 */
export class PermissionService {
  private readonly records = new Map<number, CommittedGrant>()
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
    private readonly onRecoveryFailure?: () => void,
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
    const fresh = new Map<string, CommittedGrant>()
    for (const r of Array.isArray(stored) ? stored : []) {
      if (r?.host !== this.host || !validRecord(r)) continue
      if (r.batchId && unconfirmedBatches.has(r.batchId)) {
        // 回执完成不一定更换数组对象，下次读取仍须重新判定。
        this.observed = undefined
        continue
      }
      fresh.set(recordKey(r), r)
    }
    const removed: [number, CommittedGrant][] = []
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

  private changed(id: number, record: CommittedGrant, revoked = false): void {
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

  private matches(r: CommittedGrant, request: PermissionRequest): boolean {
    if (r.operation !== request.operation || r.consumer !== request.consumer || r.program !== request.program) return false
    if (r.kind === 'directory' ? !inside(r.target, request.target) : r.target !== request.target) return false
    switch (r.scope) {
      case 'global': return true
      case 'workspace': return !!r.workspace && r.workspace === this.workspaceOf(request.source) && inside(r.workspace, request.source)
      case 'directory': return inside(path.dirname(r.source), request.source)
      default: return r.source === request.source
    }
  }

  private row(id: number, r: CommittedGrant): PermissionRow {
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
    const row: PermissionRow = { id, consumer, operation, source, scope, scopePath, target, kind, options }
    if (kind === 'program') {
      if (isToolName(r.tool)) row.tool = r.tool
      if (r.entryPath && validPath(r.entryPath)) row.entryPath = r.entryPath
    }
    return row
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

  private async commitPrograms(batchId: string, kept: PermissionGrant[], added: CommittedGrant[]): Promise<void> {
    for (const grant of added) grant.batchId = batchId
    unconfirmedBatches.add(batchId)
    try {
      await this.store.write([...kept, ...added])
    } catch (error) {
      // 拒绝不等于未修改存储。不要用提交前的 kept 覆盖并发变更，也不能按路径删除别人新批的许可。
      try {
        const latest = this.store.read('recovery')
        const clean = latest.filter(item => item?.host !== this.host || item.batchId !== batchId)
        if (clean.length !== latest.length) await this.store.write(clean)
      } catch {
        this.onRecoveryFailure?.()
      }
      // 即使回收成功，其他实例也可能晚收到失败快照。保留失败批号至本次宿主退出。
      throw error
    }
    unconfirmedBatches.delete(batchId)
  }

  private async save(changes: ReadonlyMap<number, CommittedGrant | undefined>,
    approve?: () => boolean): Promise<void> {
    const others = this.store.read().filter(item => item?.host !== this.host)
    const records = new Map(this.records)
    for (const [id, next] of changes) {
      if (next) records.set(id, next)
      else records.delete(id)
    }
    const snapshot = [...others, ...records.values()]
    this.saving = true
    try {
      if (approve) {
        const batchId = randomUUID()
        const added = [...changes.values()].filter((item): item is CommittedGrant => !!item)
        const pending: PermissionGrant[] = added.map(item => ({ ...item, kind: 'pending-program', batchId }))
        await this.store.write([...others, ...this.records.values(), ...pending])
        // 预存回执前，任何窗口都不能使用候选授权。回执后从最新快照移除本批暂存项，
        // 不恢复旧快照。取消或批次被替换时不提交，即使清理失败也只会留下不可用的暂存项。
        const latest = this.store.read()
        const kept = latest.filter(item => item?.host !== this.host || item.kind !== 'pending-program' || item.batchId !== batchId)
        if (latest.length - kept.length !== added.length || !approve()) {
          if (kept.length !== latest.length) await this.store.write(kept)
          return
        }
        // 复核通过后同步发起唯一一次整批生效写入。只提交本地已核实的程序，不信任回读的字段。
        await this.commitPrograms(batchId, kept, added)
      } else await this.store.write(snapshot)
      this.observed = snapshot
      this.records.clear()
      for (const [id, record] of records) this.records.set(id, record)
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
  async grant(request: PermissionRequest, kind: PermissionTarget, current = () => true,
    scope: 'note' | 'directory' | 'workspace' = 'note'): Promise<number | undefined> {
    return (await this.grantAll([request], kind, current, scope))?.[0]
  }

  /** 一次确认对应一次整批生效。全部记录可见后才逐项通知，仍按各自身份匹配和撤销。 */
  grantAll(requests: readonly (PermissionRequest & Pick<PermissionGrant, 'tool' | 'entryPath'>)[],
    kind: PermissionTarget, current: () => boolean,
    scope: 'note' | 'directory' | 'workspace'): Promise<number[] | undefined> {
    const pending = requests.map(request => {
      const { consumer, operation, source, target } = request
      const grant: CommittedGrant = { host: this.host, consumer, operation, source, kind,
        target: kind === 'directory' ? path.dirname(target) : target }
      if (kind === 'program') {
        grant.program = request.program
        if (request.tool) grant.tool = request.tool
        if (request.entryPath && request.entryPath !== target) grant.entryPath = request.entryPath
        grant.scope = scope
        if (scope === 'workspace') grant.workspace = this.workspace(source)
      }
      return { request, grant }
    })
    return this.write(async () => {
      const changes = new Map<number, CommittedGrant>()
      const ids: number[] = []
      for (const { request, grant } of pending) {
        if (!validRecord(grant) || !validPath(request.target)) return
        if (grant.workspace && grant.workspace !== this.workspace(grant.source)) return
        const existing = this.find(request)
        if (existing !== undefined) ids.push(existing)
        else {
          const id = ++this.seq
          changes.set(id, grant)
          ids.push(id)
        }
      }
      if (!current()) return
      if (changes.size) await this.save(changes, kind === 'program' ? current : undefined)
      for (const [id, grant] of changes) if (this.records.get(id) !== grant) return
      for (const [id, grant] of changes) this.changed(id, grant)
      return ids
    })
  }

  /** 不信任页面拼出的组，也不让一次操作触及页面快照之外的新记录。 */
  private selection(ids: number | readonly number[]) {
    this.refresh()
    const selected = new Map<number, CommittedGrant>()
    let key: string | undefined
    for (const id of typeof ids === 'number' ? [ids] : ids) {
      const record = this.records.get(id)
      if (!record || this.revoking.has(id) || selected.has(id)) return
      const group = permissionGroupKey(this.row(id, record))
      if (key !== undefined && group !== key) return
      key = group
      selected.set(id, record)
    }
    return selected.size ? selected : undefined
  }

  async expand(ids: number | readonly number[], scope: PermissionExpansion,
    confirm: (next: PermissionRow, targets: readonly string[]) => PromiseLike<boolean>): Promise<boolean> {
    const selected = this.selection(ids)
    if (!selected) return false
    const changes = new Map<number, CommittedGrant>()
    for (const [id, record] of selected) {
      if (!this.row(id, record).options.includes(scope)) return false
      const workspace = scope === 'workspace' ? this.workspaceOf(record.source) : undefined
      const next = { ...record, scope, workspace }
      delete next.batchId // 独立确认的新范围不属于原批次
      if (!validRecord(next)) return false
      changes.set(id, next)
    }
    const [first, next] = changes.entries().next().value!
    const targets = permissionTargets([...changes].map(([id, grant]) => this.row(id, grant)))
    if (!await confirm(this.row(first, next), targets)) return false
    return this.write(async () => {
      for (const [id, record] of selected) {
        if (this.records.get(id) !== record || this.revoking.has(id) ||
            (next.workspace && next.workspace !== this.workspaceOf(record.source))) return false
      }
      await this.save(changes)
      for (const [id, grant] of changes) if (this.records.get(id) !== grant) return false
      for (const [id, grant] of changes) if (!this.revoking.has(id)) this.changed(id, grant)
      return true
    })
  }

  async revoke(ids: number | readonly number[]): Promise<boolean> {
    const selected = this.selection(ids)
    if (!selected) return false
    // 先关读口、通知消费者清场，再等写盘；失败恢复权威态并由设置页提示。
    for (const id of selected.keys()) this.revoking.add(id)
    for (const [id, record] of selected) this.changed(id, record, true)
    try {
      await this.write(() => this.save(new Map([...selected.keys()].map(id => [id, undefined]))))
      return true
    } finally {
      for (const id of selected.keys()) this.revoking.delete(id)
      for (const id of selected.keys()) {
        const remaining = this.records.get(id)
        if (remaining) this.changed(id, remaining)
      }
    }
  }
}
